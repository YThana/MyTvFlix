package com.mytvflix.tv.player

import android.text.Layout
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import androidx.media3.common.text.Cue

/**
 * Prepares Media3 cues for `SubtitleView`:
 * - strips the subtitle file's own colours (an ASS file's style, an SRT's `<font color>`), so the
 *   viewer's colour and background show while italics, bold and placing stay;
 * - joins simultaneous text cues that land on the same spot on screen into one multi-line cue
 *   (separated by `\n`), because Media3's `CanvasSubtitleOutput` draws each cue independently and
 *   would otherwise paint them right on top of each other on one line (common in MKVs where each
 *   line of a two-line SubRip subtitle is stored as its own packet with the same timestamp, and
 *   in ASS/SSA tracks with simultaneous dialogue).
 *
 * Picture subtitles (DVD, Blu-ray) have no text and are left as they are.
 */
fun List<Cue>.prepareForDisplay(): List<Cue> {
    if (isEmpty()) return this

    val slots = ArrayList<CueSlot>(size)
    val textGroups = HashMap<CuePlacement, CueSlot.TextGroup>()

    for (cue in this) {
        val text = cue.text
        if (cue.bitmap != null || text == null) {
            slots += CueSlot.Verbatim(cue)
            continue
        }
        if (text.isEmpty()) continue

        val placement = cue.placement()
        val existing = textGroups[placement]
        if (existing != null) {
            existing.cues += cue
        } else {
            val group = CueSlot.TextGroup(mutableListOf(cue))
            textGroups[placement] = group
            slots += group
        }
    }

    return slots.map { slot ->
        when (slot) {
            is CueSlot.Verbatim -> slot.cue
            is CueSlot.TextGroup -> {
                val merged = mergeCueTexts(slot.cues.map { it.text!! })
                slot.cues.first().buildUpon().setText(merged).clearWindowColor().build()
            }
        }
    }
}

private sealed interface CueSlot {
    data class Verbatim(val cue: Cue) : CueSlot
    data class TextGroup(val cues: MutableList<Cue>) : CueSlot
}

/**
 * Everything Media3's `SubtitlePainter` uses to decide where a text cue lands on screen. Two text
 * cues with the same placement would be painted at the exact same coordinates.
 */
private data class CuePlacement(
    val line: Float,
    val lineType: Int,
    val lineAnchor: Int,
    val position: Float,
    val positionAnchor: Int,
    val size: Float,
    val textAlignment: Layout.Alignment?,
    val verticalType: Int,
)

private fun Cue.placement(): CuePlacement {
    val hasLine = line != Cue.DIMEN_UNSET
    val hasPosition = position != Cue.DIMEN_UNSET
    return CuePlacement(
        line = line,
        lineType = if (hasLine) lineType else Cue.TYPE_UNSET,
        lineAnchor = if (hasLine) lineAnchor else Cue.TYPE_UNSET,
        position = position,
        positionAnchor = if (hasPosition) positionAnchor else Cue.TYPE_UNSET,
        size = size,
        textAlignment = textAlignment ?: Layout.Alignment.ALIGN_CENTER,
        verticalType = verticalType,
    )
}

/**
 * Joins one or more cue texts with `\n`, removing embedded foreground/background colour spans
 * while preserving every other span (italics, bold, underline, ...) strictly on its own line.
 */
internal fun mergeCueTexts(
    texts: List<CharSequence>,
    newSpannable: (String) -> Spannable = ::SpannableStringBuilder,
): CharSequence {
    val joined = if (texts.size == 1) texts[0].toString() else texts.joinToString("\n") { it.toString() }
    val hasKeptSpans = texts.any { it is Spanned && it.keptSpans().isNotEmpty() }
    if (!hasKeptSpans) return joined

    val result = newSpannable(joined)
    var offset = 0
    for (part in texts) {
        if (part is Spanned) {
            for (span in part.keptSpans()) {
                val start = part.getSpanStart(span)
                val end = part.getSpanEnd(span)
                if (start < 0 || end < 0) continue
                val flags = part.getSpanFlags(span)
                val destStart = offset + start
                var destEnd = offset + end
                if ((flags and Spanned.SPAN_POINT_MARK_MASK) == Spanned.SPAN_PARAGRAPH) {
                    if (destStart > 0 && joined[destStart - 1] != '\n') continue
                    if (destEnd < joined.length && (destEnd == 0 || joined[destEnd - 1] != '\n')) {
                        if (joined[destEnd] == '\n') destEnd++ else continue
                    }
                }
                result.setSpan(span, destStart, destEnd, flags)
            }
        }
        offset += part.length + 1
    }
    return result
}

private fun Spanned.keptSpans(): List<Any> =
    getSpans(0, length, Any::class.java).filterNot { it is ForegroundColorSpan || it is BackgroundColorSpan }
