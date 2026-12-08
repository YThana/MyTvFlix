package com.mytvflix.tv.player

/** A press of Left or Right moves this far, whatever the length of the Movie or Episode. */
const val SKIP_MS = 10_000L

/** Longest gap between two repeats of a held key that counts in full, so a stalled remote can't make a big jump. */
private const val MAX_REPEAT_GAP_MS = 250L

/**
 * How far the player's timeline moves for one Left/Right key event from the remote, like YouTube on
 * a TV: a press moves [SKIP_MS]; holding the key scrubs, faster the longer it is held.
 *
 * [repeatCount] is 0 for the press itself and counts the TV's key repeats while it is held, [heldMs]
 * is how long the key has been down, and [sinceLastKeyMs] the time since the previous key event. A
 * held key moves by speed × time, so the result doesn't depend on how often the TV repeats keys.
 */
fun seekStepMs(repeatCount: Int, heldMs: Long, sinceLastKeyMs: Long): Long {
    if (repeatCount == 0) return SKIP_MS
    return scrubSpeed(heldMs) * sinceLastKeyMs.coerceIn(0, MAX_REPEAT_GAP_MS)
}

/** Seconds of video per second held: half a minute per second at first, eight minutes per second after 9 s. */
private fun scrubSpeed(heldMs: Long): Long = when {
    heldMs < 2_000 -> 30
    heldMs < 4_000 -> 60
    heldMs < 6_000 -> 120
    heldMs < 9_000 -> 240
    else -> 480
}
