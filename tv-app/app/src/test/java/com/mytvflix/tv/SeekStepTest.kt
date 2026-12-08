package com.mytvflix.tv

import com.mytvflix.tv.player.seekStepMs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Left/Right on the remote in the player: a press skips 10 s; holding scrubs, faster the longer it is held. */
class SeekStepTest {
    /** Total distance for holding the key [heldMs], with the TV repeating the key every [repeatEveryMs] after [firstRepeatMs]. */
    private fun hold(heldMs: Long, repeatEveryMs: Long = 50, firstRepeatMs: Long = 400): Long {
        var total = seekStepMs(repeatCount = 0, heldMs = 0, sinceLastKeyMs = 0)
        var last = 0L
        var t = firstRepeatMs
        var repeat = 1
        while (t <= heldMs) {
            total += seekStepMs(repeat++, heldMs = t, sinceLastKeyMs = t - last)
            last = t
            t += repeatEveryMs
        }
        return total
    }

    @Test
    fun `a press moves 10 seconds, whatever the length of the Movie`() {
        assertEquals(10_000L, seekStepMs(repeatCount = 0, heldMs = 0, sinceLastKeyMs = 0))
    }

    @Test
    fun `holding for 2 seconds moves about a minute`() {
        val moved = hold(2_000)
        assertTrue("moved $moved ms", moved in 45_000L..75_000L)
    }

    @Test
    fun `holding for 10 seconds moves through a large part of a Movie`() {
        val moved = hold(10_000)
        assertTrue("moved $moved ms", moved in 15 * 60_000L..40 * 60_000L)
    }

    @Test
    fun `the longer the key is held, the faster it moves`() {
        val perSecond = (1..12).map { s -> hold(s * 1_000L + 1_000) - hold(s * 1_000L) }
        perSecond.zipWithNext().forEach { (before, after) -> assertTrue("$perSecond", after >= before) }
        assertTrue("$perSecond", perSecond.last() > perSecond.first() * 4)
    }

    @Test
    fun `the speed does not depend on how quickly the TV repeats the key`() {
        val fast = hold(6_000, repeatEveryMs = 50).toDouble()
        assertEquals(fast, hold(6_000, repeatEveryMs = 100).toDouble(), fast * 0.05)
    }

    @Test
    fun `a stalled key repeat does not make a big jump`() {
        assertTrue(seekStepMs(repeatCount = 5, heldMs = 20_000, sinceLastKeyMs = 3_000) <= 120_000L)
    }
}
