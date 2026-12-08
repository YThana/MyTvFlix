package com.mytvflix.tv

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.util.Consumer
import androidx.media3.extractor.text.CuesWithTiming
import androidx.media3.extractor.text.SubtitleParser
import com.mytvflix.tv.player.SubtitleTiming
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class SubtitleTimingTest {
    /** A parser that gives back fixed cue times, and records what it was asked for. */
    private class FakeParser(private val starts: List<Long>) : SubtitleParser {
        var askedFrom: SubtitleParser.OutputOptions? = null

        override fun parse(
            data: ByteArray,
            offset: Int,
            length: Int,
            outputOptions: SubtitleParser.OutputOptions,
            output: Consumer<CuesWithTiming>,
        ) {
            askedFrom = outputOptions
            starts.forEach { output.accept(CuesWithTiming(emptyList(), it, 2_000_000)) }
        }

        override fun getCueReplacementBehavior() = Format.CUE_REPLACEMENT_BEHAVIOR_MERGE
    }

    private class FakeFactory(val parser: FakeParser) : SubtitleParser.Factory {
        override fun supportsFormat(format: Format) = true
        override fun getCueReplacementBehavior(format: Format) = Format.CUE_REPLACEMENT_BEHAVIOR_MERGE
        override fun create(format: Format): SubtitleParser = parser
    }

    private val format = Format.Builder().build()

    private fun SubtitleParser.cueTimes(options: SubtitleParser.OutputOptions = SubtitleParser.OutputOptions.allCues()) =
        mutableListOf<Pair<Long, Long>>().also { out -> parse(ByteArray(0), options) { out += it.startTimeUs to it.durationUs } }

    @Test
    fun `with no timing set, the file's own parser is used as it is`() {
        val fake = FakeParser(listOf(1_000_000))
        assertSame(fake, SubtitleTiming(FakeFactory(fake)).create(format))
    }

    @Test
    fun `later moves every cue later, earlier moves it earlier, keeping how long it shows`() {
        val later = SubtitleTiming(FakeFactory(FakeParser(listOf(1_000_000, 5_000_000)))).apply { offsetUs = 800_000 }
        assertEquals(listOf(1_800_000L to 2_000_000L, 5_800_000L to 2_000_000L), later.create(format).cueTimes())

        val earlier = SubtitleTiming(FakeFactory(FakeParser(listOf(1_000_000)))).apply { offsetUs = -300_000 }
        assertEquals(listOf(700_000L to 2_000_000L), earlier.create(format).cueTimes())
    }

    @Test
    fun `a cue timed by its sample (no start of its own) is moved from the sample's time`() {
        val timing = SubtitleTiming(FakeFactory(FakeParser(listOf(C.TIME_UNSET)))).apply { offsetUs = 800_000 }
        assertEquals(listOf(800_000L to 2_000_000L), timing.create(format).cueTimes())
    }

    @Test
    fun `cues asked for from a position are looked up at the file's own time for that position`() {
        val fake = FakeParser(listOf(10_000_000))
        val parser = SubtitleTiming(FakeFactory(fake)).apply { offsetUs = 800_000 }.create(format)

        parser.cueTimes(SubtitleParser.OutputOptions.onlyCuesAfter(10_000_000))
        assertEquals(9_200_000L, fake.askedFrom!!.startTimeUs)
        assertEquals(false, fake.askedFrom!!.outputAllCues)

        parser.cueTimes(SubtitleParser.OutputOptions.cuesAfterThenRemainingCuesBefore(10_000_000))
        assertEquals(9_200_000L, fake.askedFrom!!.startTimeUs)
        assertEquals(true, fake.askedFrom!!.outputAllCues)
    }

    @Test
    fun `a new timing applies to the subtitles read from then on`() {
        val timing = SubtitleTiming(FakeFactory(FakeParser(listOf(1_000_000)))).apply { offsetUs = 800_000 }
        val before = timing.create(format)
        timing.offsetUs = 500_000
        assertEquals(listOf(1_800_000L to 2_000_000L), before.cueTimes())
        assertEquals(listOf(1_500_000L to 2_000_000L), timing.create(format).cueTimes())
    }
}
