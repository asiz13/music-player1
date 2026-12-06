package com.charlespikachu.musicsquare;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.widget.TextView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.lang.reflect.Field;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PlaybackRegressionTest {
    private Object serviceField(String name) throws Exception {
        Field active = MusicPlaybackService.class.getDeclaredField("activeInstance");
        active.setAccessible(true);
        Object service = active.get(null);
        assertNotNull("The media service remains alive", service);
        Field field = MusicPlaybackService.class.getDeclaredField(name);
        field.setAccessible(true);
        return field.get(service);
    }

    private void assertScheduled(String name, boolean expected) throws Exception {
        Handler handler = (Handler) serviceField("handler");
        Runnable task = (Runnable) serviceField(name);
        assertEquals(name + " scheduled", expected, task != null && handler.hasCallbacks(task));
    }

    private PluginCall call(String json) throws Exception {
        return new PluginCall(null, "MusicSquare", "test", "seekTo", new JSObject(json));
    }

    @Test
    public void javascriptNumbersPreserveMilliseconds() throws Exception {
        assertEquals(Long.valueOf(65321), MusicSquarePlugin.readPositionMs(call("{\"positionMs\":65321}"), "positionMs"));
        assertEquals(Long.valueOf(65322), MusicSquarePlugin.readPositionMs(call("{\"positionMs\":65321.75}"), "positionMs"));
        assertEquals(Long.valueOf(1795670400000L), MusicSquarePlugin.readPositionMs(call("{\"endsAt\":1795670400000}"), "endsAt"));
        assertEquals(Long.valueOf(0), MusicSquarePlugin.readPositionMs(call("{\"positionMs\":0}"), "positionMs"));
        assertEquals(Long.valueOf(15000), MusicSquarePlugin.readPositionMs(call("{\"startMs\":15000}"), "startMs"));
        assertEquals(Long.valueOf(45001), MusicSquarePlugin.readPositionMs(call("{\"endMs\":45000.75}"), "endMs"));
        assertNull(MusicSquarePlugin.readPositionMs(call("{\"positionMs\":-1}"), "positionMs"));
        assertNull(MusicSquarePlugin.readPositionMs(call("{\"positionMs\":\"invalid\"}"), "positionMs"));
    }

    private Intent waitForPosition(Context context, long position, boolean playing) {
        long deadline = SystemClock.elapsedRealtime() + 15000;
        Intent state;
        do {
            state = MusicPlaybackService.getStateIntent(context);
            if (Math.abs(state.getLongExtra("position", 0) - position) < 1800
                && state.getBooleanExtra("playing", false) == playing) return state;
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail("Expected position=" + position + " playing=" + playing
            + "; actual position=" + state.getLongExtra("position", 0)
            + " playing=" + state.getBooleanExtra("playing", false));
        return state;
    }

    @Test
    public void serviceSeeksWhilePlayingAndPausedAndKeepsBackgroundSession() throws Exception {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        Context context = instrumentation.getTargetContext();
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        instrumentation.startActivitySync(launch);
        SystemClock.sleep(1000);

        int dataLength = 8000 * 2 * 90;
        ByteBuffer wav = ByteBuffer.allocate(44 + dataLength).order(ByteOrder.LITTLE_ENDIAN);
        wav.put(new byte[]{'R','I','F','F'}).putInt(36 + dataLength).put(new byte[]{'W','A','V','E'});
        wav.put(new byte[]{'f','m','t',' '}).putInt(16).putShort((short) 1).putShort((short) 1);
        wav.putInt(8000).putInt(16000).putShort((short) 2).putShort((short) 16);
        wav.put(new byte[]{'d','a','t','a'}).putInt(dataLength);
        File audio = new File(context.getCacheDir(), "seek-regression.wav");
        try (FileOutputStream output = new FileOutputStream(audio)) {
            output.write(wav.array());
        }
        try {
            context.startForegroundService(MusicPlaybackService.serviceIntent(context, MusicPlaybackService.ACTION_PLAY)
                .putExtra("url", audio.toURI().toString()).putExtra("title", "Seek regression"));
            waitForPosition(context, 0, true);
            long target = MusicSquarePlugin.readPositionMs(call("{\"positionMs\":45000}"), "positionMs");
            context.startService(MusicPlaybackService.serviceIntent(context, MusicPlaybackService.ACTION_SEEK)
                .putExtra("position", target).putExtra("seekId", "regression-playing"));
            waitForPosition(context, 45000, true);
            context.startService(MusicPlaybackService.serviceIntent(context, MusicPlaybackService.ACTION_PAUSE));
            SystemClock.sleep(250);
            assertScheduled("stateTicker", false);
            context.startService(MusicPlaybackService.serviceIntent(context, MusicPlaybackService.ACTION_SEEK)
                .putExtra("position", 20000L).putExtra("seekId", "regression-paused"));
            waitForPosition(context, 20000, false);

            context.startService(MusicPlaybackService.serviceIntent(context, MusicPlaybackService.ACTION_RESUME));
            waitForPosition(context, 21000, true);

            MusicPlaybackService.setActivityVisible(false);
            SystemClock.sleep(350);
            assertScheduled("stateTicker", false);
            assertNotNull("The background session remains registered", serviceField("mediaSession"));
            MusicPlaybackService.setActivityVisible(true);
            instrumentation.runOnMainSync(() -> {
                try {
                    Field active = MusicPlaybackService.class.getDeclaredField("activeInstance");
                    active.setAccessible(true);
                    Object service = active.get(null);
                    ((MusicPlaybackService) service).onTaskRemoved(null);
                    var factory = MusicPlaybackService.class.getDeclaredMethod("createOverlayLyricView", boolean.class);
                    factory.setAccessible(true);
                    TextView lyric = (TextView) factory.invoke(service, true);
                    assertEquals(Gravity.CENTER, lyric.getGravity());
                    assertEquals(View.TEXT_ALIGNMENT_CENTER, lyric.getTextAlignment());
                } catch (Exception error) {
                    throw new AssertionError(error);
                }
            });
            assertNotNull("Dismissing the task preserves the requested background session", serviceField("mediaSession"));
        } finally {
            context.startService(MusicPlaybackService.serviceIntent(context, MusicPlaybackService.ACTION_STOP));
            audio.delete();
        }
    }
}
