package com.mytvflix.tv.player

import com.mytvflix.tv.server.Episode
import com.mytvflix.tv.server.MovieDetail
import com.mytvflix.tv.server.Version
import com.mytvflix.tv.server.Watchable

/**
 * What the player plays: a Version of [item] (the Movie or Episode its Watch Progress is reported for),
 * starting [startAtSeconds] in (0 plays from the beginning; Resume starts at the Watch Progress).
 * An Episode also says which Series and Season it is in ([episodeOf]), so the player can list the
 * Series' Episodes. [audioLanguage] is the audio language the viewer picked in the Episode before,
 * kept when the player moves on to another Episode.
 */
data class Playback(
    val item: Watchable,
    val version: Version,
    val startAtSeconds: Double = 0.0,
    val episodeOf: EpisodeOf? = null,
    val audioLanguage: String? = null,
    /** Movie or Series title shown in the cinema player header. */
    val title: String? = null,
    /** Secondary line in the player header (e.g. "S1 · E2  The Man From Mars" or the Movie's year). */
    val subtitle: String? = null,
)

/** Where an Episode sits: its Series and the number of its Season. */
data class EpisodeOf(val seriesId: String, val season: Int)

/** Plays the Movie's best Version, from its Watch Progress if it has one. */
fun MovieDetail.playback(): Playback? =
    versionToPlay?.let {
        Playback(
            item = Watchable.Movie(id),
            version = it,
            startAtSeconds = progress?.positionSeconds ?: 0.0,
            title = title,
            subtitle = year?.toString(),
        )
    }

/** Plays the Episode (of Series [seriesId]) in its best Version, from its Watch Progress if it has one. */
fun Episode.playback(seriesId: String, seriesTitle: String? = null): Playback = Playback(
    item = Watchable.Episode(id),
    version = versionToPlay,
    startAtSeconds = progress?.positionSeconds ?: 0.0,
    episodeOf = EpisodeOf(seriesId, season),
    title = seriesTitle ?: displayName,
    subtitle = "S$season · E$episode  $displayName",
)
