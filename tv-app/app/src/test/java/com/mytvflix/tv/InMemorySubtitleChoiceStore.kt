package com.mytvflix.tv

import com.mytvflix.tv.player.SubtitleChoice
import com.mytvflix.tv.player.SubtitleChoiceStore
import com.mytvflix.tv.player.SubtitleStyle

/** The TV's remembered subtitle choices, kept in memory for tests. */
class InMemorySubtitleChoiceStore(
    var choice: SubtitleChoice = SubtitleChoice.Off,
    var style: SubtitleStyle = SubtitleStyle(),
) : SubtitleChoiceStore {
    override suspend fun load(): SubtitleChoice = choice
    override suspend fun save(choice: SubtitleChoice) {
        this.choice = choice
    }
    override suspend fun loadStyle(): SubtitleStyle = style
    override suspend fun saveStyle(style: SubtitleStyle) {
        this.style = style
    }
}
