package com.mytvflix.tv.player

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Keeps the last subtitle choice ("off", "on" with no language, or a language code) and the subtitle
 * style in the TV App's private preferences.
 */
class SharedPreferencesSubtitleChoiceStore(context: Context) : SubtitleChoiceStore {
    private val prefs = context.applicationContext.getSharedPreferences("player", Context.MODE_PRIVATE)

    override suspend fun load(): SubtitleChoice = withContext(Dispatchers.IO) {
        when (val value = prefs.getString(KEY_SUBTITLES, null)) {
            null, OFF -> SubtitleChoice.Off
            ON_WITHOUT_LANGUAGE -> SubtitleChoice.OnWithoutLanguage
            else -> SubtitleChoice.Language(value)
        }
    }

    override suspend fun save(choice: SubtitleChoice) = withContext(Dispatchers.IO) {
        prefs.edit {
            putString(
                KEY_SUBTITLES,
                when (choice) {
                    SubtitleChoice.Off -> OFF
                    SubtitleChoice.OnWithoutLanguage -> ON_WITHOUT_LANGUAGE
                    is SubtitleChoice.Language -> choice.code
                },
            )
        }
    }

    override suspend fun loadStyle(): SubtitleStyle = withContext(Dispatchers.IO) {
        val default = SubtitleStyle()
        SubtitleStyle(
            size = SubtitleSize.entries.find { it.name == prefs.getString(KEY_SIZE, null) } ?: default.size,
            color = SubtitleColor.entries.find { it.name == prefs.getString(KEY_COLOR, null) } ?: default.color,
            background = SubtitleBackground.entries.find { it.name == prefs.getString(KEY_BACKGROUND, null) } ?: default.background,
        )
    }

    override suspend fun saveStyle(style: SubtitleStyle) = withContext(Dispatchers.IO) {
        prefs.edit {
            putString(KEY_SIZE, style.size.name)
            putString(KEY_COLOR, style.color.name)
            putString(KEY_BACKGROUND, style.background.name)
        }
    }

    private companion object {
        const val KEY_SUBTITLES = "subtitles"
        const val KEY_SIZE = "subtitle-size"
        const val KEY_COLOR = "subtitle-color"
        const val KEY_BACKGROUND = "subtitle-background"
        const val OFF = "off"

        /** Not a language code: "*" can never be one. */
        const val ON_WITHOUT_LANGUAGE = "*"
    }
}
