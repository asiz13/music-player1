package com.charlespikachu.musicsquare;

import static org.junit.Assert.*;

import android.app.Activity;
import android.content.ContentProvider;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import androidx.appcompat.app.AppCompatActivity;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class RingtoneRegressionTest {
    private static class ReadOnlyAudioProvider extends ContentProvider {
        final File output;
        final boolean throwOnMetadata;
        final int updateRows;
        final boolean publish;
        ContentValues inserted;
        boolean pending = true;
        boolean deleted;
        int metadataUpdates;

        ReadOnlyAudioProvider(File output, boolean throwOnMetadata, int updateRows, boolean publish) {
            this.output = output;
            this.throwOnMetadata = throwOnMetadata;
            this.updateRows = updateRows;
            this.publish = publish;
        }

        @Override
        public boolean onCreate() {
            return true;
        }

        @Override
        public Uri insert(Uri uri, ContentValues values) {
            inserted = new ContentValues(values);
            return Uri.parse("content://media/external_primary/audio/media/101");
        }

        @Override
        public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
            if (values.containsKey(MediaStore.Audio.Media.TITLE)
                || values.containsKey(MediaStore.Audio.Media.IS_RINGTONE)
                || values.containsKey(MediaStore.Audio.Media.IS_MUSIC)) {
                metadataUpdates++;
                if (throwOnMetadata) throw new IllegalArgumentException("Read-only scanned audio metadata");
                return 0;
            }
            if (publish && Integer.valueOf(0).equals(values.getAsInteger(MediaStore.MediaColumns.IS_PENDING))) {
                pending = false;
            }
            return updateRows;
        }

        @Override
        public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
            if (projection == null || projection.length != 1
                || !MediaStore.MediaColumns.IS_PENDING.equals(projection[0])) {
                throw new IllegalArgumentException("Unsupported test query");
            }
            MatrixCursor cursor = new MatrixCursor(projection);
            cursor.addRow(new Object[] {pending ? 1 : 0});
            return cursor;
        }

        @Override
        public String getType(Uri uri) {
            return "audio/wav";
        }

        @Override
        public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            return ParcelFileDescriptor.open(output, ParcelFileDescriptor.parseMode(mode));
        }

        @Override
        public int delete(Uri uri, String selection, String[] selectionArgs) {
            deleted = true;
            return output.delete() ? 1 : 0;
        }
    }

    private static class CapturedCall extends PluginCall {
        final CountDownLatch completed = new CountDownLatch(1);
        JSObject result;
        String error;

        CapturedCall(JSObject data) {
            super(null, "MusicSquare", "ringtone-regression", "setAsRingtone", data);
        }

        @Override
        public void resolve(JSObject result) {
            this.result = result;
            completed.countDown();
        }

        @Override
        public void reject(String message, String code, Exception error, JSObject data) {
            this.error = message;
            completed.countDown();
        }

        JSObject await() throws Exception {
            assertTrue("The native ringtone call finishes", completed.await(30, TimeUnit.SECONDS));
            assertNull(error, error);
            assertNotNull(result);
            return result;
        }
    }

    private MusicSquarePlugin plugin() {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        Context context = instrumentation.getTargetContext();
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(launch);
        instrumentation.waitForIdleSync();
        return (MusicSquarePlugin) activity.getBridge().getPlugin("MusicSquare").getInstance();
    }

    private File audioFixture(Context context) throws Exception {
        int dataLength = 8000 * 2 * 4;
        ByteBuffer wav = ByteBuffer.allocate(44 + dataLength).order(ByteOrder.LITTLE_ENDIAN);
        wav.put(new byte[] {'R', 'I', 'F', 'F'}).putInt(36 + dataLength);
        wav.put(new byte[] {'W', 'A', 'V', 'E', 'f', 'm', 't', ' '}).putInt(16);
        wav.putShort((short) 1).putShort((short) 1).putInt(8000).putInt(16000);
        wav.putShort((short) 2).putShort((short) 16);
        wav.put(new byte[] {'d', 'a', 't', 'a'}).putInt(dataLength);
        File file = File.createTempFile("ringtone-regression-", ".wav", context.getCacheDir());
        try (FileOutputStream stream = new FileOutputStream(file)) {
            stream.write(wav.array());
        }
        return file;
    }

    private JSObject export(MusicSquarePlugin plugin, File audio, String previous) throws Exception {
        CapturedCall call = new CapturedCall(new JSObject()
            .put("uri", Uri.fromFile(audio).toString())
            .put("title", "Ringtone regression")
            .put("replaceRingtoneUri", previous == null ? "" : previous));
        plugin.setAsRingtone(call);
        JSObject result = call.await();
        assertTrue("The default URI is applied and decodable", result.getBoolean("applied"));
        assertTrue(result.getBoolean("verified"));
        return result;
    }

    @Test
    public void mediaIdentityKeepsVolumesCollectionsAndUsersSeparate() {
        Uri primary = Uri.parse("content://media/external_primary/audio/media/42");
        assertTrue(MusicSquarePlugin.sameRingtoneUri(
            primary, Uri.parse("content://media/external/audio/media/42?title=clip")));
        assertFalse(MusicSquarePlugin.sameRingtoneUri(
            primary, Uri.parse("content://media/internal/audio/media/42")));
        assertFalse(MusicSquarePlugin.sameRingtoneUri(
            primary, Uri.parse("content://media/1234-5678/audio/media/42")));
        assertFalse(MusicSquarePlugin.sameRingtoneUri(
            primary, Uri.parse("content://media/external_primary/video/media/42")));
        assertFalse(MusicSquarePlugin.sameRingtoneUri(
            primary, Uri.parse("content://10@media/external_primary/audio/media/42")));
        assertFalse(MusicSquarePlugin.sameRingtoneUri(
            primary, Uri.parse("content://another.provider/external/audio/media/42")));
        assertFalse(MusicSquarePlugin.sameRingtoneUri(primary, null));
    }

    private void assertReadOnlyProviderExport(boolean throwOnMetadata, int updateRows, boolean publish) throws Exception {
        org.junit.Assume.assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File audio = audioFixture(context);
        File output = File.createTempFile("ringtone-provider-", ".wav", context.getCacheDir());
        ReadOnlyAudioProvider provider = new ReadOnlyAudioProvider(output, throwOnMetadata, updateRows, publish);
        ProviderInfo info = new ProviderInfo();
        info.authority = "media";
        provider.attachInfo(context, info);
        ContentResolver resolver = ContentResolver.wrap(provider);
        Context isolated = new ContextWrapper(context) {
            @Override
            public SharedPreferences getSharedPreferences(String name, int mode) {
                return super.getSharedPreferences("ringtone-provider-regression", mode);
            }

            @Override
            public void grantUriPermission(String target, Uri uri, int flags) {}

            @Override
            public void revokeUriPermission(Uri uri, int flags) {}

            @Override
            public ContentResolver getContentResolver() {
                return resolver;
            }
        };
        MusicSquarePlugin plugin = new MusicSquarePlugin() {
            @Override
            public Context getContext() {
                return isolated;
            }

            @Override
            public AppCompatActivity getActivity() {
                return null;
            }
        };
        CapturedCall call = new CapturedCall(new JSObject());
        Method copy = MusicSquarePlugin.class.getDeclaredMethod(
            "copyRingtoneToSystem", PluginCall.class, Uri.class, String.class, String.class
        );
        copy.setAccessible(true);
        try {
            copy.invoke(plugin, call, Uri.fromFile(audio), "Local ringtone clip", null);
            assertTrue(call.completed.await(5, TimeUnit.SECONDS));
            if (!publish) {
                assertNotNull("A genuinely pending clip must not be offered as a ringtone", call.error);
                assertTrue(provider.deleted);
                return;
            }
            assertNull(call.error, call.error);
            assertNotNull(call.result);
            assertTrue(call.result.getBoolean("contentVerified"));
            assertEquals("content://media/external_primary/audio/media/101", call.result.getString("uri"));
            assertFalse("A readable exported clip is retained for system selection", provider.deleted);
            assertEquals(0, provider.metadataUpdates);
            assertFalse(provider.inserted.containsKey(MediaStore.Audio.Media.TITLE));
            assertFalse(provider.inserted.containsKey(MediaStore.Audio.Media.IS_RINGTONE));
            assertFalse(provider.inserted.containsKey(MediaStore.Audio.Media.IS_MUSIC));
            assertEquals("Ringtones", provider.inserted.getAsString(MediaStore.MediaColumns.RELATIVE_PATH));
            assertEquals(audio.length(), output.length());
        } finally {
            RingtoneUriAccess.forget(isolated, Uri.parse("content://media/external_primary/audio/media/101"));
            audio.delete();
            output.delete();
        }
    }

    @Test
    public void readOnlyMetadataReturningZeroDoesNotRejectTheClip() throws Exception {
        assertReadOnlyProviderExport(false, 1, true);
    }

    @Test
    public void readOnlyMetadataThrowingDoesNotRejectTheClip() throws Exception {
        assertReadOnlyProviderExport(true, 1, true);
    }

    @Test
    public void zeroUpdateCountUsesTheActualPublishedState() throws Exception {
        assertReadOnlyProviderExport(false, 0, true);
    }

    @Test
    public void positiveUpdateCountStillRejectsAnUnpublishedClip() throws Exception {
        assertReadOnlyProviderExport(false, 1, false);
    }

    @Test
    public void publishedRingtoneIsReadableAndReplacesOldCopyOnlyAfterVerification() throws Exception {
        MusicSquarePlugin plugin = plugin();
        Context context = plugin.getContext();
        Uri original = RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_RINGTONE);
        File audio = audioFixture(context);
        Uri first = null;
        Uri second = null;
        try {
            first = Uri.parse(export(plugin, audio, null).getString("uri"));
            JSObject replaced = export(plugin, audio, first.toString());
            second = Uri.parse(replaced.getString("uri"));
            assertEquals("external_primary", second.getPathSegments().get(0));
            assertTrue(replaced.getBoolean("replacedExisting"));
            assertEquals(0, replaced.getJSONArray("retainedRingtoneUris").length());
            try (Cursor cursor = context.getContentResolver().query(
                second,
                new String[] {MediaStore.MediaColumns.IS_PENDING, MediaStore.Audio.Media.IS_RINGTONE},
                null, null, null
            )) {
                assertNotNull(cursor);
                assertTrue(cursor.moveToFirst());
                assertEquals(0, cursor.getInt(0));
                assertEquals(1, cursor.getInt(1));
            }
            try (var input = context.getContentResolver().openInputStream(second)) {
                assertNotNull(input);
                assertEquals('R', input.read());
            }
            try (Cursor cursor = context.getContentResolver().query(first, null, null, null, null)) {
                assertNotNull(cursor);
                assertEquals(0, cursor.getCount());
            }

            CapturedCall aliasCall = new CapturedCall(new JSObject().put(
                "replaceRingtoneUri", second.toString().replace("/external_primary/", "/external/")
            ));
            Method complete = MusicSquarePlugin.class.getDeclaredMethod(
                "completeRingtoneApply", PluginCall.class, Uri.class, String.class
            );
            complete.setAccessible(true);
            complete.invoke(plugin, aliasCall, second, "test");
            assertTrue(aliasCall.await().getBoolean("applied"));
            try (var input = context.getContentResolver().openInputStream(second)) {
                assertNotNull("Cleaning an alias never deletes the active ringtone", input);
            }
        } finally {
            RingtoneManager.setActualDefaultRingtoneUri(context, RingtoneManager.TYPE_RINGTONE, original);
            if (first != null) {
                context.getContentResolver().delete(first, null, null);
                RingtoneUriAccess.forget(context, first);
            }
            if (second != null) {
                context.getContentResolver().delete(second, null, null);
                RingtoneUriAccess.forget(context, second);
            }
            audio.delete();
        }
    }

    @Test
    public void cancelledPickerDoesNotApplyItsReturnedUriOrDropOldCopies() throws Exception {
        MusicSquarePlugin plugin = plugin();
        Context context = plugin.getContext();
        Uri original = RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_RINGTONE);
        Uri pending = Uri.parse("content://media/external_primary/audio/media/987654321");
        CapturedCall call = new CapturedCall(new JSObject()
            .put("pendingRingtoneUri", pending.toString())
            .put("replaceRingtoneUris", new JSArray("[\"content://media/external/audio/media/999\"]")));
        Intent data = new Intent().putExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, pending);
        Method callback = MusicSquarePlugin.class.getDeclaredMethod(
            "ringtonePickerResult", PluginCall.class, ActivityResult.class
        );
        callback.setAccessible(true);
        callback.invoke(plugin, call, new ActivityResult(Activity.RESULT_CANCELED, data));
        JSObject result = call.await();
        assertFalse(result.getBoolean("applied"));
        assertTrue(result.getBoolean("pickerCancelled"));
        assertEquals(1, result.getJSONArray("retainedRingtoneUris").length());
        assertEquals(original, RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_RINGTONE));
    }
}
