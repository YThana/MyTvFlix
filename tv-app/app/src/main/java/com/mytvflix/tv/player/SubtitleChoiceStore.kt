package com.mytvflix.tv.player

/** The viewer's last subtitle choice, applied to the next Movie or Episode. */
sealed interface SubtitleChoice {
    data object Off : SubtitleChoice

    /** Subtitles on, in this language (a BCP 47 code such as "en"). */
    data class Language(val code: String) : SubtitleChoice

    /** Subtitles on, with a track that doesn't say its language (such as a plain `Movie.srt`). */
    data object OnWithoutLanguage : SubtitleChoice
}

/** Keeps the viewer's subtitle choices on the TV (not on the Server): the last track choice, and the style. */
interface SubtitleChoiceStore {
    /** [SubtitleChoice.Off] until the viewer has chosen. */
    suspend fun load(): SubtitleChoice
    suspend fun save(choice: SubtitleChoice)

    /** The default [SubtitleStyle] until the viewer has changed it. */
    suspend fun loadStyle(): SubtitleStyle
    suspend fun saveStyle(style: SubtitleStyle)
}
