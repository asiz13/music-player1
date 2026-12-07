package com.charlespikachu.musicsquare;

import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import android.content.pm.ResolveInfo;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.telecom.InCallService;
import android.telecom.TelecomManager;
import android.util.Log;
import java.util.LinkedHashSet;
import java.util.Set;

final class RingtoneUriAccess {
    private static final String TAG = "RingtoneUriAccess";
    private static final String PREFS = "musicsquare-ringtone-access";
    private static final String COPIES = "copies";

    private RingtoneUriAccess() {}

    static Set<String> systemRecipients(Context context) {
        Set<String> packages = new LinkedHashSet<>();
        PackageManager manager = context.getPackageManager();
        for (String authority : new String[] {ContactsContract.AUTHORITY, MediaStore.AUTHORITY}) {
            try {
                ProviderInfo provider = manager.resolveContentProvider(authority, 0);
                if (provider != null) packages.add(provider.packageName);
            } catch (RuntimeException error) {
                Log.w(TAG, "Cannot resolve system provider " + authority, error);
            }
        }
        Intent[] activities = {
            new Intent(Intent.ACTION_DIAL, Uri.parse("tel:")),
            new Intent(Intent.ACTION_VIEW, ContactsContract.Contacts.CONTENT_URI),
            new Intent(RingtoneManager.ACTION_RINGTONE_PICKER),
            new Intent(Settings.ACTION_SOUND_SETTINGS)
        };
        for (Intent intent : activities) {
            try {
                for (ResolveInfo resolved : manager.queryIntentActivities(intent, PackageManager.MATCH_SYSTEM_ONLY)) {
                    if (resolved.activityInfo != null) packages.add(resolved.activityInfo.packageName);
                }
            } catch (RuntimeException error) {
                Log.w(TAG, "Cannot resolve system ringtone activity", error);
            }
        }
        try {
            for (ResolveInfo resolved : manager.queryIntentServices(
                new Intent(InCallService.SERVICE_INTERFACE), PackageManager.MATCH_SYSTEM_ONLY
            )) {
                if (resolved.serviceInfo != null) packages.add(resolved.serviceInfo.packageName);
            }
            TelecomManager telecom = context.getSystemService(TelecomManager.class);
            if (telecom != null) {
                packages.add(telecom.getDefaultDialerPackage());
                packages.add(telecom.getSystemDialerPackage());
            }
        } catch (RuntimeException error) {
            Log.w(TAG, "Cannot resolve system telecom components", error);
        }
        // These hosts do not all advertise public intent filters.
        packages.add("android");
        packages.add("com.android.phone");
        packages.add("com.android.server.telecom");
        packages.add("com.android.systemui");
        packages.removeIf(name -> !isSystemPackage(manager, name));
        return packages;
    }

    private static boolean isSystemPackage(PackageManager manager, String name) {
        if (name == null || name.isEmpty()) return false;
        try {
            ApplicationInfo app = manager.getApplicationInfo(name, 0);
            return (app.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0;
        } catch (PackageManager.NameNotFoundException | RuntimeException error) {
            return false;
        }
    }

    static Set<Uri> readUris(Uri uri) {
        Set<Uri> uris = new LinkedHashSet<>();
        if (uri == null || !"content".equals(uri.getScheme()) || !"media".equals(uri.getAuthority())) return uris;
        java.util.List<String> path = uri.getPathSegments();
        if (path.size() != 4 || !"audio".equals(path.get(1)) || !"media".equals(path.get(2))) return uris;
        if (!"external".equals(path.get(0)) && !"external_primary".equals(path.get(0))) return uris;
        try {
            long id = ContentUris.parseId(uri);
            if (id < 0L) return uris;
            uris.add(uri);
            if ("external_primary".equals(path.get(0))) {
                uris.add(ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id));
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                uris.add(ContentUris.withAppendedId(
                    MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), id
                ));
            }
        } catch (NumberFormatException ignored) {
        }
        return uris;
    }

    static void rememberAndGrant(Context context, Uri uri) {
        if (readUris(uri).isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        synchronized (RingtoneUriAccess.class) {
            Set<String> copies = new LinkedHashSet<>(prefs.getStringSet(COPIES, java.util.Collections.emptySet()));
            copies.add(uri.toString());
            prefs.edit().putStringSet(COPIES, copies).apply();
        }
        grant(context, uri, systemRecipients(context));
    }

    private static void grant(Context context, Uri uri, Set<String> packages) {
        for (Uri readable : readUris(uri)) {
            for (String name : packages) {
                try {
                    context.grantUriPermission(name, readable, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    int uid = context.getPackageManager().getApplicationInfo(name, 0).uid;
                    if (context.checkUriPermission(readable, -1, uid, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        != PackageManager.PERMISSION_GRANTED) {
                        Log.w(TAG, "System component did not retain ringtone read grant: " + name);
                    }
                } catch (PackageManager.NameNotFoundException | RuntimeException error) {
                    // Grants supplement public MediaStore publication; an OEM denial must not lose the clip.
                    Log.w(TAG, "System component refused ringtone read grant: " + name, error);
                }
            }
        }
    }

    static void restore(Context context) {
        Set<String> copies;
        synchronized (RingtoneUriAccess.class) {
            copies = new LinkedHashSet<>(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getStringSet(COPIES, java.util.Collections.emptySet()));
        }
        if (copies.isEmpty()) return;
        Set<String> packages = systemRecipients(context);
        for (String copy : copies) grant(context, Uri.parse(copy), packages);
    }

    static void forget(Context context, Uri uri) {
        if (readUris(uri).isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        synchronized (RingtoneUriAccess.class) {
            Set<String> copies = new LinkedHashSet<>(prefs.getStringSet(COPIES, java.util.Collections.emptySet()));
            copies.removeIf(copy -> MusicSquarePlugin.sameRingtoneUri(Uri.parse(copy), uri));
            prefs.edit().putStringSet(COPIES, copies).apply();
        }
        for (Uri readable : readUris(uri)) {
            try {
                context.revokeUriPermission(readable, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (RuntimeException error) {
                Log.w(TAG, "Cannot revoke deleted ringtone read grant", error);
            }
        }
    }
}
