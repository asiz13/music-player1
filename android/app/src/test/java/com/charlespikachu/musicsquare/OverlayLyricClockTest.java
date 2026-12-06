package com.charlespikachu.musicsquare;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class OverlayLyricClockTest {
    private static final long MS = 1_000_000L;

    @Test
    public void normalSamplesNeverMoveLyricsBackwards() {
        OverlayLyricClock clock = new OverlayLyricClock();
        assertEquals(10_000L, clock.positionAt(10 * MS, 10_000L, 120_000L));
        long afterFrame = clock.positionAt(10 * MS + 16 * MS, 10_000L, 120_000L);
        long behindSample = clock.positionAt(10 * MS + 32 * MS, 10_005L, 120_000L);
        long recoveringSample = clock.positionAt(10 * MS + 48 * MS, 10_032L, 120_000L);

        assertTrue(afterFrame >= 10_016L);
        assertTrue(behindSample >= afterFrame);
        assertTrue(recoveringSample >= behindSample);
    }

    @Test
    public void resetAllowsIntentionalBackwardSeek() {
        OverlayLyricClock clock = new OverlayLyricClock();
        clock.positionAt(0L, 45_000L, 120_000L);
        clock.positionAt(16 * MS, 45_016L, 120_000L);

        clock.reset();

        assertEquals(12_000L, clock.positionAt(100 * MS, 12_000L, 120_000L));
    }
}
