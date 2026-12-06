package com.charlespikachu.musicsquare;

final class OverlayLyricClock {
    private static final long RESYNC_THRESHOLD_MS = 90L;

    private long anchorFrameNanos;
    private long anchorPositionMs;
    private long lastPositionMs = -1L;

    long positionAt(long frameTimeNanos, long actualPositionMs, long durationMs) {
        long safeActualPositionMs = Math.max(0L, actualPositionMs);
        if (anchorFrameNanos <= 0L || lastPositionMs < 0L) {
            anchorFrameNanos = frameTimeNanos;
            anchorPositionMs = safeActualPositionMs;
            lastPositionMs = safeActualPositionMs;
        } else {
            long elapsedMs = Math.max(0L, (frameTimeNanos - anchorFrameNanos) / 1_000_000L);
            long predictedPositionMs = anchorPositionMs + elapsedMs;
            if (Math.abs(predictedPositionMs - safeActualPositionMs) > RESYNC_THRESHOLD_MS) {
                anchorFrameNanos = frameTimeNanos;
                anchorPositionMs = safeActualPositionMs;
                predictedPositionMs = safeActualPositionMs;
            }
            // Media position samples can jitter by a frame or more. Never let
            // the lyric clock run backwards during normal playback.
            lastPositionMs = Math.max(lastPositionMs, predictedPositionMs);
        }
        long safeDurationMs = Math.max(0L, durationMs);
        return safeDurationMs > 0L
            ? Math.min(lastPositionMs, safeDurationMs)
            : lastPositionMs;
    }

    void reset() {
        anchorFrameNanos = 0L;
        anchorPositionMs = 0L;
        lastPositionMs = -1L;
    }
}
