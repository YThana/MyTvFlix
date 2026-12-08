package com.mytvflix.tv.player

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.TrackSelectionParameters
import androidx.media3.common.Tracks

// The thin layer between PlayerViewModel and Media3: Media3 can't run in JVM unit tests, so
// every decision lives in the ViewModel and this file only translates.

/** The Version's stream with its `.srt` files side-loaded. */
fun mediaItemFor(viewModel: PlayerViewModel): MediaItem =
    MediaItem.Builder()
        .setUri(viewModel.version.streamUrl)
        .setMediaId(viewModel.version.id)
        .setSubtitleConfigurations(
            viewModel.sideloadedSubtitles.mapIndexed { i, subtitle ->
                MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitle.url))
                    .setMimeType(MimeTypes.APPLICATION_SUBRIP)
                    .setLanguage(subtitle.language)
                    .setLabel(subtitle.label)
                    .setId("sidecar-$i")
                    .build()
            },
        )
        .build()

/** Media3's tracks as the ViewModel sees them. A [TrackId] is (group index, track index). */
fun Tracks.toPlayerTracks(): List<PlayerTrack> = groups.flatMapIndexed { g, group ->
    val type = when (group.type) {
        C.TRACK_TYPE_VIDEO -> TrackType.Video
        C.TRACK_TYPE_AUDIO -> TrackType.Audio
        C.TRACK_TYPE_TEXT -> TrackType.Text
        else -> return@flatMapIndexed emptyList()
    }
    (0 until group.length).map { i ->
        val format = group.getTrackFormat(i)
        PlayerTrack(
            id = TrackId(g, i),
            type = type,
            language = format.language?.takeIf { it != C.LANGUAGE_UNDETERMINED },
            label = format.label,
            // A track a little beyond the decoder's advertised limits often still plays.
            supported = group.isTrackSupported(i, /* allowExceedsCapabilities = */ true),
            selected = group.isTrackSelected(i),
            codec = format.sampleMimeType,
            channels = format.channelCount.takeIf { it != androidx.media3.common.Format.NO_VALUE },
        )
    }
}

/** Applies the ViewModel's subtitle and audio requests to Media3's track selection. */
fun TrackSelectionParameters.withRequests(state: PlayerState, tracks: Tracks): TrackSelectionParameters {
    val builder = buildUpon().clearOverridesOfType(C.TRACK_TYPE_TEXT).clearOverridesOfType(C.TRACK_TYPE_AUDIO)
    when (val request = state.subtitleRequest) {
        SubtitleRequest.Off -> builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        is SubtitleRequest.Language -> builder
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            .setPreferredTextLanguage(request.code)
        is SubtitleRequest.Track -> {
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            overrideFor(tracks, request.id)?.let(builder::setOverrideForType)
        }
    }
    state.audioRequest?.let { id -> overrideFor(tracks, id)?.let(builder::setOverrideForType) }
    return builder.build()
}

private fun overrideFor(tracks: Tracks, id: TrackId): TrackSelectionOverride? =
    tracks.groups.getOrNull(id.group)?.let { TrackSelectionOverride(it.mediaTrackGroup, id.index) }
