package com.mytvflix.tv

import android.text.Layout
import android.text.Spannable
import android.text.Spanned
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import android.text.style.StyleSpan
import androidx.media3.common.text.Cue
import com.mytvflix.tv.player.mergeCueTexts
import com.mytvflix.tv.player.prepareForDisplay
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SubtitleCuesTest {
    private data class SpanRecord(val span: Any, val start: Int, val end: Int, val flags: Int)

    /** A minimal JVM-safe Spannable for verifying colour stripping and span preservation without Robolectric. */
    private class FakeSpannable(private val text: String) : Spannable {
        val records = mutableListOf<SpanRecord>()

        override val length: Int get() = text.length
        override fun get(index: Int): Char = text[index]
        override fun subSequence(startIndex: Int, endIndex: Int): CharSequence = text.subSequence(startIndex, endIndex)
        override fun toString(): String = text

        override fun setSpan(what: Any?, start: Int, end: Int, flags: Int) {
            if (what == null) return
            if ((flags and Spanned.SPAN_POINT_MARK_MASK) == Spanned.SPAN_PARAGRAPH) {
                require(start == 0 || text[start - 1] == '\n') { "PARAGRAPH span must start at paragraph boundary" }
                require(end == text.length || text[end - 1] == '\n') { "PARAGRAPH span must end at paragraph boundary" }
            }
            records.removeAll { it.span === what }
            records += SpanRecord(what, start, end, flags)
        }

        override fun removeSpan(what: Any?) {
            records.removeAll { it.span === what }
        }

        @Suppress("UNCHECKED_CAST")
        override fun <T : Any?> getSpans(start: Int, end: Int, type: Class<T>?): Array<T> {
            val matching = records.filter { r ->
                (type == null || type.isInstance(r.span)) && r.start <= end && r.end >= start
            }.map { it.span }
            val result = java.lang.reflect.Array.newInstance(type ?: Any::class.java, matching.size) as Array<T>
            matching.forEachIndexed { i, item -> result[i] = item as T }
            return result
        }

        override fun getSpanStart(tag: Any?): Int = records.firstOrNull { it.span === tag }?.start ?: -1
        override fun getSpanEnd(tag: Any?): Int = records.firstOrNull { it.span === tag }?.end ?: -1
        override fun getSpanFlags(tag: Any?): Int = records.firstOrNull { it.span === tag }?.flags ?: 0
        override fun nextSpanTransition(start: Int, limit: Int, type: Class<*>?): Int = limit
    }

    private fun plainCue(text: CharSequence): Cue = Cue.Builder().setText(text).build()

    @Test
    fun `two simultaneous default-positioned SubRip cues stack onto two lines in order`() {
        val cues = listOf(
            plainCue("Okay, here's the thing"),
            plainCue("about my family:"),
        )

        val shown = cues.prepareForDisplay()

        assertEquals(1, shown.size)
        assertEquals("Okay, here's the thing\nabout my family:", shown.single().text.toString())
        assertEquals(Cue.DIMEN_UNSET, shown.single().line)
    }

    @Test
    fun `three simultaneous cues stack onto three lines in order`() {
        val cues = listOf(
            plainCue("Nothing! I'm just"),
            plainCue("going for a walk!"),
            plainCue("What the hell's going on?!"),
        )

        val shown = cues.prepareForDisplay()

        assertEquals(1, shown.size)
        assertEquals(
            "Nothing! I'm just\ngoing for a walk!\nWhat the hell's going on?!",
            shown.single().text.toString(),
        )
    }

    @Test
    fun `simultaneous cues anchored to the same fractional line (ASS or aligned SRT) stack together`() {
        val cues = listOf(
            Cue.Builder()
                .setText("First speaker")
                .setLine(0.95f, Cue.LINE_TYPE_FRACTION)
                .setLineAnchor(Cue.ANCHOR_TYPE_END)
                .setPosition(0.5f)
                .setPositionAnchor(Cue.ANCHOR_TYPE_MIDDLE)
                .setTextAlignment(Layout.Alignment.ALIGN_CENTER)
                .build(),
            Cue.Builder()
                .setText("Second speaker")
                .setLine(0.95f, Cue.LINE_TYPE_FRACTION)
                .setLineAnchor(Cue.ANCHOR_TYPE_END)
                .setPosition(0.5f)
                .setPositionAnchor(Cue.ANCHOR_TYPE_MIDDLE)
                .setTextAlignment(Layout.Alignment.ALIGN_CENTER)
                .build(),
        )

        val shown = cues.prepareForDisplay()

        assertEquals(1, shown.size)
        assertEquals("First speaker\nSecond speaker", shown.single().text.toString())
        assertEquals(0.95f, shown.single().line)
        assertEquals(Cue.LINE_TYPE_FRACTION, shown.single().lineType)
        assertEquals(Cue.ANCHOR_TYPE_END, shown.single().lineAnchor)
    }

    @Test
    fun `cues at different screen positions stay separate`() {
        val top = Cue.Builder()
            .setText("[Sign at top]")
            .setLine(0.08f, Cue.LINE_TYPE_FRACTION)
            .setLineAnchor(Cue.ANCHOR_TYPE_START)
            .setPosition(0.5f)
            .setPositionAnchor(Cue.ANCHOR_TYPE_MIDDLE)
            .build()
        val bottom1 = plainCue("Line one")
        val bottom2 = plainCue("Line two")

        val shown = listOf(top, bottom1, bottom2).prepareForDisplay()

        assertEquals(2, shown.size)
        assertEquals("[Sign at top]", shown[0].text.toString())
        assertEquals(0.08f, shown[0].line)
        assertEquals("Line one\nLine two", shown[1].text.toString())
        assertEquals(Cue.DIMEN_UNSET, shown[1].line)
    }

    @Test
    fun `cues at different horizontal positions stay separate`() {
        val left = Cue.Builder()
            .setText("Left speaker")
            .setLine(0.92f, Cue.LINE_TYPE_FRACTION)
            .setLineAnchor(Cue.ANCHOR_TYPE_END)
            .setPosition(0.08f)
            .setPositionAnchor(Cue.ANCHOR_TYPE_START)
            .build()
        val right = Cue.Builder()
            .setText("Right speaker")
            .setLine(0.92f, Cue.LINE_TYPE_FRACTION)
            .setLineAnchor(Cue.ANCHOR_TYPE_END)
            .setPosition(0.92f)
            .setPositionAnchor(Cue.ANCHOR_TYPE_END)
            .build()

        val shown = listOf(left, right).prepareForDisplay()

        assertEquals(2, shown.size)
        assertEquals("Left speaker", shown[0].text.toString())
        assertEquals("Right speaker", shown[1].text.toString())
    }

    @Test
    fun `empty text cues do not add blank lines`() {
        val shown = listOf(plainCue(""), plainCue("Only real line"), plainCue("")).prepareForDisplay()

        assertEquals(1, shown.size)
        assertEquals("Only real line", shown.single().text.toString())
    }

    @Test
    fun `window colour is cleared on prepared text cues`() {
        val cue = Cue.Builder().setText("Coloured box").setWindowColor(0xFF0000FF.toInt()).build()

        val shown = listOf(cue).prepareForDisplay()

        assertEquals(1, shown.size)
        assertFalse(shown.single().windowColorSet)
        assertEquals("Coloured box", shown.single().text.toString())
    }

    @Test
    fun `colour spans are stripped while italics and bold stay on their own lines`() {
        val italic = StyleSpan(android.graphics.Typeface.ITALIC)
        val bold = StyleSpan(android.graphics.Typeface.BOLD)
        val line1 = FakeSpannable("Whispered line").apply {
            setSpan(ForegroundColorSpan(0xFFFF0000.toInt()), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            setSpan(italic, 0, length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
        }
        val line2 = FakeSpannable("Shouted line").apply {
            setSpan(BackgroundColorSpan(0xFF00FF00.toInt()), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            setSpan(bold, 0, 7, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }

        val merged = mergeCueTexts(listOf(line1, line2), ::FakeSpannable) as FakeSpannable

        assertEquals("Whispered line\nShouted line", merged.toString())
        assertEquals(
            listOf(
                SpanRecord(italic, 0, "Whispered line".length, Spanned.SPAN_INCLUSIVE_INCLUSIVE),
                SpanRecord(bold, "Whispered line\n".length, "Whispered line\nShouted".length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE),
            ),
            merged.records,
        )
    }

    @Test
    fun `spanned text with only colour spans becomes plain text`() {
        val coloured = FakeSpannable("Plain after stripping").apply {
            setSpan(ForegroundColorSpan(0xFFFFFF00.toInt()), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }

        val result = mergeCueTexts(listOf(coloured), ::FakeSpannable)

        assertTrue(result is String)
        assertEquals("Plain after stripping", result)
    }

    @Test
    fun `paragraph spans keep valid paragraph boundaries when cues are merged`() {
        val paragraphSpan = Any()
        val line1 = FakeSpannable("First paragraph").apply {
            setSpan(paragraphSpan, 0, length, Spanned.SPAN_PARAGRAPH)
        }
        val line2 = FakeSpannable("Second paragraph")

        val merged = mergeCueTexts(listOf(line1, line2), ::FakeSpannable) as FakeSpannable

        assertEquals("First paragraph\nSecond paragraph", merged.toString())
        assertEquals(
            listOf(SpanRecord(paragraphSpan, 0, "First paragraph\n".length, Spanned.SPAN_PARAGRAPH)),
            merged.records,
        )
    }

    @Test
    fun `internal paragraph spans ending at an existing newline do not expand past it`() {
        val paragraphSpan = Any()
        val line1 = FakeSpannable("First\n\nSecond").apply {
            setSpan(paragraphSpan, 0, "First\n".length, Spanned.SPAN_PARAGRAPH)
        }
        val line2 = FakeSpannable("Third")

        val merged = mergeCueTexts(listOf(line1, line2), ::FakeSpannable) as FakeSpannable

        assertEquals("First\n\nSecond\nThird", merged.toString())
        assertEquals(
            listOf(SpanRecord(paragraphSpan, 0, "First\n".length, Spanned.SPAN_PARAGRAPH)),
            merged.records,
        )
    }
}
