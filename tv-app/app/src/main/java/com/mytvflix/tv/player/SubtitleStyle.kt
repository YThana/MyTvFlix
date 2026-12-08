package com.mytvflix.tv.player

/**
 * How subtitles look, chosen in the Subtitles panel and remembered on the TV for every Movie and
 * Episode. The defaults are how subtitles have always looked: medium white text on a dark box.
 */
data class SubtitleStyle(
    val size: SubtitleSize = SubtitleSize.Medium,
    val color: SubtitleColor = SubtitleColor.White,
    val background: SubtitleBackground = SubtitleBackground.Box,
)

/** Text size, as a multiple of the player's usual subtitle size. */
enum class SubtitleSize(val label: String, val scale: Float) {
    Small("Small", 0.8f),
    Medium("Medium", 1f),
    Large("Large", 1.25f),
    ExtraLarge("Extra large", 1.5f),
    ;

    /** The next size, round to the smallest after the largest (OK in the panel steps through them). */
    fun next(): SubtitleSize = entries[(ordinal + 1) % entries.size]
}

enum class SubtitleColor(val label: String, val argb: Int) {
    White("White", 0xFFFFFFFF.toInt()),
    Yellow("Yellow", 0xFFFFE14D.toInt()),
    ;

    fun next(): SubtitleColor = entries[(ordinal + 1) % entries.size]
}

/** Behind the text: a dark box (easiest to read over bright pictures), or only a shadow round the letters. */
enum class SubtitleBackground(val label: String) {
    Box("Box"),
    Shadow("Shadow"),
    ;

    fun next(): SubtitleBackground = entries[(ordinal + 1) % entries.size]
}
