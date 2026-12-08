package com.mytvflix.tv.library

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Tab
import androidx.tv.material3.TabDefaults
import androidx.tv.material3.TabRow
import androidx.tv.material3.TabRowDefaults
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import coil3.request.ImageRequest
import coil3.request.crossfade
import com.mytvflix.tv.server.Episode
import com.mytvflix.tv.server.SeasonSummary
import com.mytvflix.tv.server.SeriesDetail
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.ui.WatchProgressBar
import com.mytvflix.tv.ui.WatchedBadge
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Backdrop
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.EpisodeThumbnail
import com.mytvflix.tv.ui.FocusBorder
import com.mytvflix.tv.ui.GenreTags
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.SkeletonBlock
import com.mytvflix.tv.ui.SurfaceColor
import com.mytvflix.tv.ui.metaLine
import com.mytvflix.tv.ui.requestFocusIfShown
import com.mytvflix.tv.ui.runningTime

/**
 * The Series page: the Series' background image filling the screen, its title, year, rating,
 * genres and description, the Season picker, and the picked Season's Episodes. Focus starts on the
 * first Episode (or, coming back from the player, on the Episode that was playing); Up reaches the
 * Season picker, where moving across picks a Season. Back returns to Home.
 */
@Composable
fun SeriesScreen(viewModel: SeriesViewModel, onPlay: (Playback) -> Unit, onSwitchServer: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val toPlay by viewModel.toPlay.collectAsStateWithLifecycle()

    // Back from the player: show the new Watch Progress and Watched marks.
    LifecycleResumeEffect(viewModel) {
        viewModel.refresh()
        onPauseOrDispose { viewModel.onLeave() }
    }

    LaunchedEffect(toPlay) {
        toPlay?.let {
            onPlay(it)
            viewModel.onPlayHandled()
        }
    }

    when (val s = state) {
        SeriesState.Loading -> SeriesSkeleton()
        is SeriesState.Loaded -> SeriesPage(s, onSelectSeason = viewModel::selectSeason, onPlay = viewModel::play)
        is SeriesState.ServerNotFound -> Column(Modifier.fillMaxSize().padding(horizontal = ScreenEdge, vertical = 28.dp)) {
            ServerNotFoundPanel(s.address, viewModel::tryAgain, onSwitchServer)
        }
    }
}

@Composable
private fun SeriesPage(page: SeriesState.Loaded, onSelectSeason: (Int) -> Unit, onPlay: (Episode) -> Unit) {
    // The details slide in gently over the background image as the page opens, like the Movie page.
    val shown = remember { MutableTransitionState(false).apply { targetState = true } }
    // The Episode that had focus, kept while the page is in the back stack (e.g. during playback).
    val focusedEpisode = rememberSaveable { mutableStateOf<String?>(null) }
    // False until an Episode has been given focus on arriving; then picking a Season leaves focus alone.
    val arrived = remember { mutableStateOf(false) }
    // Whether focus is in the Episodes. Once it moves past the first one, the genres and description fold
    // away, so more Episodes fit; back on the first Episode or the Season picker, they come back.
    var inEpisodes by remember { mutableStateOf(false) }
    val compact = inEpisodes && page.episodes.isNotEmpty() && focusedEpisode.value != page.episodes.first().id

    Box(Modifier.fillMaxSize()) {
        Backdrop(page.series.info.backgroundUrl)
        Column(Modifier.fillMaxSize().padding(top = 32.dp)) {
            AnimatedVisibility(
                visibleState = shown,
                enter = fadeIn(tween(300)) + slideInHorizontally(tween(300)) { -it / 12 },
            ) {
                SeriesDetails(page.series, compact)
            }
            Spacer(Modifier.height(18.dp))
            SeasonPicker(page.series.seasons, page.selectedSeason, onSelectSeason)
            page.introProgress?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.labelMedium,
                    color = Muted,
                    modifier = Modifier.padding(start = ScreenEdge, top = 8.dp),
                )
            }
            if (page.season == null) {
                EpisodesSkeleton()
            } else {
                // A new list per Season, so each Season starts scrolled to its first Episode.
                key(page.selectedSeason) {
                    EpisodeList(
                        page.episodes,
                        focusedEpisode,
                        arrived,
                        onPlay,
                        Modifier.weight(1f).onFocusChanged { inEpisodes = it.hasFocus },
                    )
                }
            }
        }
    }
}

/**
 * Title, "2017 · ★ 8.4 · 3 Seasons", genres and description, on the left over the background. When
 * [compact] (browsing down the Episodes), the genres and description fold away to leave the Episodes room.
 */
@Composable
private fun SeriesDetails(series: SeriesDetail, compact: Boolean) {
    Column(Modifier.padding(horizontal = ScreenEdge).widthIn(max = 640.dp)) {
        Text("SERIES", style = EyebrowStyle, color = Muted)
        Spacer(Modifier.height(10.dp))
        Text(
            series.title,
            style = MaterialTheme.typography.displayMedium,
            color = OnBackground,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        val meta = listOf(metaLine(series.year, series.info), seasonCount(series.seasons.size))
            .filter { it.isNotEmpty() }
            .joinToString("  ·  ")
        Spacer(Modifier.height(8.dp))
        Text(meta, style = MaterialTheme.typography.titleMedium, color = Soft)
        AnimatedVisibility(
            visible = !compact,
            enter = expandVertically(tween(250)) + fadeIn(tween(250)),
            exit = shrinkVertically(tween(250)) + fadeOut(tween(200)),
        ) {
            Column {
                if (series.info.genres.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    GenreTags(series.info.genres)
                }
                series.info.description?.let {
                    Spacer(Modifier.height(12.dp))
                    Text(it, style = MaterialTheme.typography.bodyLarge, color = Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

private fun seasonCount(count: Int) = if (count == 1) "1 Season" else "$count Seasons"

/**
 * One tab per Season. Moving across the tabs with the D-pad picks a Season straight away; coming
 * back up from the Episodes lands on the picked Season's tab.
 */
@Composable
private fun SeasonPicker(seasons: List<SeasonSummary>, selected: Int, onSelect: (Int) -> Unit) {
    val selectedIndex = seasons.indexOfFirst { it.number == selected }.coerceAtLeast(0)
    TabRow(
        selectedTabIndex = selectedIndex,
        modifier = Modifier.padding(horizontal = ScreenEdge - 8.dp).focusRestorer(),
        separator = { Spacer(Modifier.size(6.dp)) },
        indicator = { positions, rowHasFocus ->
            positions.getOrNull(selectedIndex)?.let {
                TabRowDefaults.PillIndicator(
                    currentTabPosition = it,
                    doesTabRowHaveFocus = rowHasFocus,
                    activeColor = Accent,
                    inactiveColor = OnBackground.copy(alpha = 0.16f),
                )
            }
        },
    ) {
        seasons.forEachIndexed { index, season ->
            Tab(
                selected = index == selectedIndex,
                onFocus = { onSelect(season.number) },
                onClick = { onSelect(season.number) },
                colors = TabDefaults.pillIndicatorTabColors(
                    contentColor = Muted,
                    selectedContentColor = OnBackground,
                    focusedContentColor = Background,
                    focusedSelectedContentColor = Background,
                ),
            ) {
                Text(
                    season.displayName,
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
            }
        }
    }
}

/** How far down from the Season picker scrolled Episodes fade in. */
private val TopFade = 56.dp

/**
 * The picked Season's Episodes in episode order. On arriving (or coming back from the player) focus
 * goes to the Episode that last had focus, else the first; picking another Season leaves focus on
 * the Season picker.
 */
@Composable
private fun EpisodeList(
    episodes: List<Episode>,
    focusedEpisode: MutableState<String?>,
    arrived: MutableState<Boolean>,
    onPlay: (Episode) -> Unit,
    modifier: Modifier = Modifier,
) {
    val target = episodes.firstOrNull { it.id == focusedEpisode.value } ?: episodes.firstOrNull()
    val targetRequester = remember { FocusRequester() }
    LaunchedEffect(target?.id) {
        if (!arrived.value && target != null) {
            targetRequester.requestFocusIfShown()
            arrived.value = true
        }
    }

    val listState = rememberLazyListState(initialFirstVisibleItemIndex = episodes.indexOf(target).coerceAtLeast(0))
    // Once scrolled, the Episodes fade out towards the Season picker instead of being cut off under it.
    val fade by animateFloatAsState(if (listState.canScrollBackward) 1f else 0f, tween(200), label = "top fade")
    LazyColumn(
        state = listState,
        modifier = modifier
            .fillMaxWidth()
            .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
            .drawWithContent {
                drawContent()
                if (fade > 0f) {
                    val edge = TopFade.toPx()
                    drawRect(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 1f - fade),
                            1f to Color.Black,
                            startY = 0f,
                            endY = edge,
                        ),
                        size = Size(size.width, edge),
                        blendMode = BlendMode.DstIn,
                    )
                }
            },
        // Room around the Episodes for the focused one to grow without being clipped.
        contentPadding = PaddingValues(start = ScreenEdge, end = ScreenEdge, top = 20.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(episodes, key = { it.id }) { episode ->
            EpisodeItem(
                episode,
                onClick = { onPlay(episode) },
                modifier = Modifier
                    .then(if (episode == target) Modifier.focusRequester(targetRequester) else Modifier)
                    .onFocusChanged { if (it.isFocused) focusedEpisode.value = episode.id },
            ) {
                // Watched in the corner; Watch Progress along the bottom edge.
                if (episode.watched) WatchedBadge(Modifier.align(Alignment.TopEnd).padding(6.dp))
                episode.progress?.let {
                    WatchProgressBar(it, Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp))
                }
            }
        }
    }
}

/**
 * One Episode: its thumbnail, then its number and name, running time and description.
 * [marks] is drawn over the thumbnail: Watch Progress puts its progress bar along the bottom edge and
 * the Watched mark in the top-right corner there.
 */
@Composable
private fun EpisodeItem(
    episode: Episode,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    marks: @Composable BoxScope.() -> Unit = {},
) {
    Surface(
        onClick = onClick,
        modifier = modifier.widthIn(max = 820.dp).fillMaxWidth(),
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(16.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = Background.copy(alpha = 0.55f),
            contentColor = OnBackground,
            focusedContainerColor = SurfaceColor,
            focusedContentColor = OnBackground,
        ),
        border = ClickableSurfaceDefaults.border(focusedBorder = FocusBorder),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.03f),
    ) {
        Row(Modifier.padding(10.dp), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
            Box(Modifier.size(width = ThumbnailWidth, height = ThumbnailHeight).clip(RoundedCornerShape(10.dp))) {
                EpisodeThumbnail(episode)
                marks()
            }
            Column(Modifier.padding(top = 2.dp)) {
                Text(
                    if (episode.name != null) "${episode.episode}.  ${episode.name}" else episode.displayName,
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                episode.runtimeMinutes?.takeIf { it > 0 }?.let {
                    Spacer(Modifier.height(2.dp))
                    Text(runningTime(it), style = MaterialTheme.typography.labelMedium, color = Muted)
                }
                episode.introNote?.let {
                    Spacer(Modifier.height(2.dp))
                    Text(it, style = MaterialTheme.typography.labelMedium, color = Muted)
                }
                episode.description?.let {
                    Spacer(Modifier.height(6.dp))
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = Muted, maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** Thumbnails are 16:9. */
private val ThumbnailWidth = 192.dp
private val ThumbnailHeight = 108.dp

// ---- Loading ----

/** The Series page's shape while it loads. */
@Composable
private fun SeriesSkeleton() {
    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize().padding(top = 32.dp),
    ) {
        Column(Modifier.padding(horizontal = ScreenEdge), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SkeletonBlock(Modifier.size(width = 380.dp, height = 40.dp))
            SkeletonBlock(Modifier.size(width = 220.dp, height = 14.dp))
            SkeletonBlock(Modifier.size(width = 480.dp, height = 14.dp))
            Spacer(Modifier.height(8.dp))
            SkeletonBlock(Modifier.size(width = 260.dp, height = 32.dp), RoundedCornerShape(50))
        }
        EpisodesSkeleton()
    }
}

/** Placeholder Episodes while a Season loads. */
@Composable
private fun EpisodesSkeleton() {
    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.padding(start = ScreenEdge, end = ScreenEdge, top = 24.dp),
    ) {
        repeat(3) {
            Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                SkeletonBlock(Modifier.size(width = ThumbnailWidth, height = ThumbnailHeight))
                Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 4.dp)) {
                    SkeletonBlock(Modifier.size(width = 260.dp, height = 18.dp))
                    SkeletonBlock(Modifier.size(width = 420.dp, height = 12.dp))
                    SkeletonBlock(Modifier.size(width = 380.dp, height = 12.dp))
                }
            }
        }
    }
}
