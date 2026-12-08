@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package com.mytvflix.tv.player

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.util.Consumer
import androidx.media3.extractor.text.CuesWithTiming
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleParser

/**
 * Subtitle timing for Media3, which has no subtitle delay of its own: every subtitle is shown [offsetUs]
 * later (negative: earlier) than the file says, by shifting its cues as they are read. This covers every
 * kind of subtitle Media3 reads, built into the file (SubRip, ASS/SSA, WebVTT, PGS, …) or a `.srt` next to it.
 *
 * Cues are read ahead of playback, so a new [offsetUs] applies to what is read from then on: the player
 * reloads the item at its position to apply it everywhere.
 */
class SubtitleTiming(private val delegate: SubtitleParser.Factory = DefaultSubtitleParserFactory()) : SubtitleParser.Factory {
    @Volatile
    var offsetUs: Long = 0

    override fun supportsFormat(format: Format): Boolean = delegate.supportsFormat(format)

    override fun getCueReplacementBehavior(format: Format): Int = delegate.getCueReplacementBehavior(format)

    override fun create(format: Format): SubtitleParser {
        val parser = delegate.create(format)
        val shift = offsetUs
        return if (shift == 0L) parser else ShiftedParser(parser, shift)
    }
}

private class ShiftedParser(private val parser: SubtitleParser, private val shiftUs: Long) : SubtitleParser {
    override fun parse(
        data: ByteArray,
        offset: Int,
        length: Int,
        outputOptions: SubtitleParser.OutputOptions,
        output: Consumer<CuesWithTiming>,
    ) = parser.parse(data, offset, length, outputOptions.unshifted()) { output.accept(it.shifted()) }

    override fun getCueReplacementBehavior(): Int = parser.cueReplacementBehavior

    override fun reset() = parser.reset()

    /**
     * Cues with no start time of their own start at their sample's time: a start of [shiftUs] (relative
     * to the sample) moves them all the same.
     */
    private fun CuesWithTiming.shifted() =
        CuesWithTiming(cues, if (startTimeUs == C.TIME_UNSET) shiftUs else startTimeUs + shiftUs, durationUs)

    /** "Cues from 10 s on" means, in the file's own times, from 10 s minus the shift. */
    private fun SubtitleParser.OutputOptions.unshifted(): SubtitleParser.OutputOptions = when {
        startTimeUs == C.TIME_UNSET -> this
        outputAllCues -> SubtitleParser.OutputOptions.cuesAfterThenRemainingCuesBefore(startTimeUs - shiftUs)
        else -> SubtitleParser.OutputOptions.onlyCuesAfter(startTimeUs - shiftUs)
    }
}
