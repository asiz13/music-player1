package com.charlespikachu.musicsquare;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class RingtoneUriAccessTest {
    private static class GrantContext extends ContextWrapper {
        final List<String> packages = new ArrayList<>();
        final List<Uri> uris = new ArrayList<>();
        final List<Uri> revoked = new ArrayList<>();
        final String prefs = "ringtone-grant-test-" + java.util.UUID.randomUUID();
        boolean deny;

        GrantContext() {
            super(InstrumentationRegistry.getInstrumentation().getTargetContext());
        }

        @Override
        public SharedPreferences getSharedPreferences(String name, int mode) {
            return super.getSharedPreferences(prefs, mode);
        }

        @Override
        public void grantUriPermission(String target, Uri uri, int flags) {
            assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION, flags);
            packages.add(target);
            uris.add(uri);
            if (deny) throw new SecurityException("OEM grant denied");
        }

        @Override
        public void revokeUriPermission(Uri uri, int flags) {
            assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION, flags);
            revoked.add(uri);
        }

        @Override
        public int checkUriPermission(Uri uri, int pid, int uid, int flags) {
            assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION, flags);
            return deny ? android.content.pm.PackageManager.PERMISSION_DENIED
                : android.content.pm.PackageManager.PERMISSION_GRANTED;
        }

        void cleanup() {
            getBaseContext().deleteSharedPreferences(prefs);
        }
    }

    @Test
    public void recipientsAreSystemComponentsAndGrantsSurviveRestore() throws Exception {
        GrantContext context = new GrantContext();
        Uri copy = Uri.parse(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? "content://media/external_primary/audio/media/101"
            : "content://media/external/audio/media/101");
        try {
            Set<String> recipients = RingtoneUriAccess.systemRecipients(context);
            assertFalse("The platform host is available", recipients.isEmpty());
            for (String name : recipients) {
                ApplicationInfo info = context.getPackageManager().getApplicationInfo(name, 0);
                assertTrue((info.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0);
            }
            RingtoneUriAccess.rememberAndGrant(context, copy);
            assertEquals(recipients, new java.util.LinkedHashSet<>(context.packages));
            assertTrue(context.uris.contains(copy));
            context.packages.clear();
            context.uris.clear();
            RingtoneUriAccess.restore(context);
            assertEquals(recipients, new java.util.LinkedHashSet<>(context.packages));
            assertTrue(context.uris.contains(copy));

            RingtoneUriAccess.forget(context, Uri.parse("content://media/external/audio/media/101"));
            assertTrue(context.revoked.contains(copy));
            context.packages.clear();
            RingtoneUriAccess.restore(context);
            assertTrue("Deleted copies are not re-granted after restart", context.packages.isEmpty());
        } finally {
            context.cleanup();
        }
    }

    @Test
    public void deniedReadGrantsNeverAbortPublicationAndCanBeRetried() {
        GrantContext context = new GrantContext();
        Uri copy = Uri.parse("content://media/external/audio/media/102");
        try {
            context.deny = true;
            RingtoneUriAccess.rememberAndGrant(context, copy);
            assertFalse(context.packages.isEmpty());
            context.deny = false;
            context.packages.clear();
            RingtoneUriAccess.restore(context);
            assertFalse(context.packages.isEmpty());
        } finally {
            context.cleanup();
        }
    }

    @Test
    public void unrelatedDownloadsProvidersVolumesAndUsersAreNeverGranted() {
        GrantContext context = new GrantContext();
        try {
            String[] unrelated = {
                "file:///sdcard/Download/song.mp3",
                "content://downloads/public_downloads/101",
                "content://other.app.provider/audio/media/101",
                "content://media/internal/audio/media/101",
                "content://media/1234-5678/audio/media/101",
                "content://media/external/video/media/101",
                "content://10@media/external/audio/media/101"
            };
            for (String uri : unrelated) RingtoneUriAccess.rememberAndGrant(context, Uri.parse(uri));
            RingtoneUriAccess.restore(context);
            assertTrue(context.packages.isEmpty());
            assertTrue(context.uris.isEmpty());
        } finally {
            context.cleanup();
        }
    }
}
