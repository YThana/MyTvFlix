package com.mytvflix.tv.library

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInHorizontally
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.server.MovieDetail
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Backdrop
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.DetailPoster
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.GenreTags
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PlayLabel
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.SkeletonBlock
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.StatusBadge
import com.mytvflix.tv.ui.WatchProgressBar
import com.mytvflix.tv.ui.WatchedTag
import com.mytvflix.tv.ui.metaLine
import com.mytvflix.tv.ui.remainingTimeLabel
import com.mytvflix.tv.ui.requestFocusIfShown

/**
 * The Movie page: full-bleed cinema backdrop, frosted-framed poster, metadata, glass genre chips,
 * Watch Progress bar, and glowing amber Play / Resume (+ Start over) buttons. Back returns to Home.
 */
@Composable
fun MovieScreen(viewModel: MovieViewModel, onPlay: (Playback) -> Unit, onSwitchServer: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val toPlay by viewModel.toPlay.collectAsStateWithLifecycle()

    LifecycleResumeEffect(viewModel) {
        viewModel.refresh()
        onPauseOrDispose {}
    }

    LaunchedEffect(toPlay) {
        toPlay?.let {
            onPlay(it)
            viewModel.onPlayHandled()
        }
    }

    when (val s = state) {
        MovieState.Loading -> MovieSkeleton()
        is MovieState.Loaded -> MoviePage(s, onPlay = viewModel::play, onStartOver = viewModel::playFromStart)
        is MovieState.ServerNotFound -> Box(Modifier.fillMaxSize()) {
            CinemaAmbientBackground()
            Column(Modifier.fillMaxSize().padding(horizontal = ScreenEdge, vertical = 28.dp)) {
                ServerNotFoundPanel(s.address, viewModel::tryAgain, onSwitchServer)
            }
        }
    }
}

@Composable
private fun MoviePage(page: MovieState.Loaded, onPlay: () -> Unit, onStartOver: () -> Unit) {
    val movie = page.movie
    val shown = remember { MutableTransitionState(false).apply { targetState = true } }

    Box(Modifier.fillMaxSize()) {
        Backdrop(movie.info.backgroundUrl)
        AnimatedVisibility(
            visibleState = shown,
            enter = fadeIn(tween(300)) + slideInHorizontally(tween(300)) { -it / 12 },
            modifier = Modifier.align(Alignment.BottomStart),
        ) {
            MovieDetails(movie, page.canPlay, page.resumeAt, onPlay, onStartOver)
        }
    }
}

@Composable
private fun MovieDetails(
    movie: MovieDetail,
    canPlay: Boolean,
    resumeAt: Double?,
    onPlay: () -> Unit,
    onStartOver: () -> Unit,
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(32.dp),
        verticalAlignment = Alignment.Bottom,
        modifier = Modifier.padding(start = ScreenEdge, end = ScreenEdge, bottom = 52.dp),
    ) {
        if (movie.posterUrl != null) DetailPoster(movie.posterUrl, movie.title)
        Column(modifier = Modifier.widthIn(max = 620.dp)) {
            Text("MOVIE", style = EyebrowStyle, color = Accent)
            Spacer(Modifier.height(10.dp))
            Text(
                movie.title,
                style = MaterialTheme.typography.displayMedium,
                color = OnBackground,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            val meta = metaLine(movie.year, movie.info)
            if (meta.isNotEmpty() || movie.watched || movie.progress != null) {
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (meta.isNotEmpty()) {
                        Text(meta, style = MaterialTheme.typography.titleMedium, color = Soft)
                    }
                    when {
                        movie.watched -> WatchedTag()
                        movie.progress != null -> StatusBadge("In Progress", accent = Accent)
                    }
                }
            }
            if (movie.info.genres.isNotEmpty()) {
                Spacer(Modifier.height(12.dp))
                GenreTags(movie.info.genres)
            }
            movie.info.description?.let {
                Spacer(Modifier.height(14.dp))
                Text(
                    it,
                    style = MaterialTheme.typography.bodyLarge,
                    color = Soft.copy(alpha = 0.86f),
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.height(22.dp))
            movie.progress?.let { progress ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    WatchProgressBar(progress, Modifier.width(300.dp), height = 5.dp)
                    remainingTimeLabel(progress)?.let {
                        Text(it, style = MaterialTheme.typography.labelMedium, color = Accent)
                    }
                }
                Spacer(Modifier.height(14.dp))
            }
            MovieActions(canPlay, resumeAt, onPlay, onStartOver)
        }
    }
}

@Composable
private fun MovieActions(canPlay: Boolean, resumeAt: Double?, onPlay: () -> Unit, onStartOver: () -> Unit) {
    val play = remember { FocusRequester() }
    LaunchedEffect(canPlay) { if (canPlay) play.requestFocusIfShown() }
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
        if (canPlay) {
            PrimaryButton(onClick = onPlay, modifier = Modifier.focusRequester(play)) {
                PlayLabel(resumeAt?.let(::resumeLabel) ?: "Play")
            }
            if (resumeAt != null) {
                SecondaryButton("Start over", onClick = onStartOver)
            }
        } else {
            Text(
                "This Movie is no longer in the Library.",
                style = MaterialTheme.typography.titleSmall,
                color = Muted,
            )
        }
    }
}

@Composable
private fun MovieSkeleton() {
    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground()
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.align(Alignment.BottomStart).padding(start = ScreenEdge, bottom = 56.dp),
        ) {
            SkeletonBlock(Modifier.size(width = 380.dp, height = 40.dp))
            SkeletonBlock(Modifier.size(width = 220.dp, height = 14.dp))
            SkeletonBlock(Modifier.size(width = 480.dp, height = 14.dp))
            SkeletonBlock(Modifier.size(width = 440.dp, height = 14.dp))
            Spacer(Modifier.height(10.dp))
            SkeletonBlock(Modifier.size(width = 120.dp, height = 40.dp), RoundedCornerShape(50))
        }
    }
}
