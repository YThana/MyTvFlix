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
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Tab
import androidx.tv.material3.TabDefaults
import androidx.tv.material3.TabRow
import androidx.tv.material3.TabRowDefaults
import androidx.tv.material3.Text
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.server.Episode
import com.mytvflix.tv.server.SeasonSummary
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Backdrop
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.EpisodeThumbnail
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.FocusBorder
import com.mytvflix.tv.ui.GenreTags
import com.mytvflix.tv.ui.GlassBorder
import com.mytvflix.tv.ui.GlassRaised
import com.mytvflix.tv.ui.GlassSurface
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PlayLabel
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.SkeletonBlock
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.SparkleIcon
import com.mytvflix.tv.ui.StatusBadge
import com.mytvflix.tv.ui.WatchProgressBar
import com.mytvflix.tv.ui.WatchedBadge
import com.mytvflix.tv.ui.WatchedTag
import com.mytvflix.tv.ui.metaLine
import com.mytvflix.tv.ui.progressTimestampLabel
import com.mytvflix.tv.ui.remainingTimeLabel
import com.mytvflix.tv.ui.requestFocusIfShown
import com.mytvflix.tv.ui.runningTime

/**
 * The Series page: full-bleed cinema backdrop, amber eyebrow, metadata + status pill, frosted
 * genre chips, quick-action Resume / Start over buttons, frosted Season tabs alongside the live
 * intro & credits detection pill, and wide frosted-glass Episode cards.
 */
@Composable
fun SeriesScreen(viewModel: SeriesViewModel, onPlay: (Playback) -> Unit, onSwitchServer: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val toPlay by viewModel.toPlay.collectAsStateWithLifecycle()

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
        is SeriesState.Loaded -> SeriesPage(
            s,
            onSelectSeason = viewModel::selectSeason,
            onPlay = viewModel::play,
            onPlayFromStart = viewModel::playFromStart,
        )
        is SeriesState.ServerNotFound -> Box(Modifier.fillMaxSize()) {
            CinemaAmbientBackground()
            Column(Modifier.fillMaxSize().padding(horizontal = ScreenEdge, vertical = 28.dp)) {
                ServerNotFoundPanel(s.address, viewModel::tryAgain, onSwitchServer)
            }
        }
    }
}

@Composable
private fun SeriesPage(
    page: SeriesState.Loaded,
    onSelectSeason: (Int) -> Unit,
    onPlay: (Episode) -> Unit,
    onPlayFromStart: (Episode) -> Unit,
) {
    val shown = remember { MutableTransitionState(false).apply { targetState = true } }
    val focusedEpisode = rememberSaveable { mutableStateOf<String?>(null) }
    val arrived = remember { mutableStateOf(false) }
    var inEpisodes by remember { mutableStateOf(false) }
    val compact = inEpisodes && page.episodes.isNotEmpty() && focusedEpisode.value != page.episodes.first().id

    Box(Modifier.fillMaxSize()) {
        Backdrop(page.series.info.backgroundUrl)
        Column(Modifier.fillMaxSize().padding(top = 28.dp)) {
            AnimatedVisibility(
                visibleState = shown,
                enter = fadeIn(tween(300)) + slideInHorizontally(tween(300)) { -it / 12 },
            ) {
                SeriesDetails(page, compact, onPlay, onPlayFromStart)
            }
            Spacer(Modifier.height(14.dp))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                modifier = Modifier.fillMaxWidth().padding(end = ScreenEdge),
            ) {
                Box(Modifier.weight(1f, fill = false)) {
                    SeasonPicker(page.series.seasons, page.selectedSeason, onSelectSeason)
                }
                Spacer(Modifier.weight(1f))
                page.introProgress?.let { IntroStatusPill(it) }
            }
            if (page.season == null) {
                EpisodesSkeleton()
            } else {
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

@Composable
private fun SeriesDetails(
    page: SeriesState.Loaded,
    compact: Boolean,
    onPlay: (Episode) -> Unit,
    onPlayFromStart: (Episode) -> Unit,
) {
    val series = page.series
    Column(Modifier.padding(horizontal = ScreenEdge).widthIn(max = 660.dp)) {
        Text("SERIES", style = EyebrowStyle, color = Accent)
        Spacer(Modifier.height(8.dp))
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
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(meta, style = MaterialTheme.typography.titleMedium, color = Soft)
            when {
                page.seasonWatched -> WatchedTag()
                page.seasonInProgress -> StatusBadge("In Progress", accent = Accent)
            }
        }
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
                    Spacer(Modifier.height(10.dp))
                    Text(
                        it,
                        style = MaterialTheme.typography.bodyLarge,
                        color = Soft.copy(alpha = 0.86f),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                page.primaryEpisode?.let { ep ->
                    Spacer(Modifier.height(16.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        val actionLabel = if (ep.progress != null) {
                            "Resume S${ep.season} · E${ep.episode}"
                        } else {
                            "Play S${ep.season} · E${ep.episode}"
                        }
                        PrimaryButton(onClick = { onPlay(ep) }) { PlayLabel(actionLabel) }
                        if (ep.progress != null) {
                            SecondaryButton("Start over", onClick = { onPlayFromStart(ep) })
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun IntroStatusPill(text: String) {
    val shape = RoundedCornerShape(50)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .background(GlassSurface, shape)
            .border(BorderStroke(1.dp, GlassBorder), shape)
            .padding(horizontal = 14.dp, vertical = 7.dp),
    ) {
        SparkleIcon(Accent, size = 14.dp)
        Text(text, style = MaterialTheme.typography.labelMedium, color = Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

private fun seasonCount(count: Int) = if (count == 1) "1 Season" else "$count Seasons"

@Composable
private fun SeasonPicker(seasons: List<SeasonSummary>, selected: Int, onSelect: (Int) -> Unit) {
    val selectedIndex = seasons.indexOfFirst { it.number == selected }.coerceAtLeast(0)
    TabRow(
        selectedTabIndex = selectedIndex,
        modifier = Modifier.padding(start = ScreenEdge - 4.dp).focusRestorer(),
        separator = { Spacer(Modifier.size(8.dp)) },
        indicator = { positions, rowHasFocus ->
            positions.getOrNull(selectedIndex)?.let {
                TabRowDefaults.PillIndicator(
                    currentTabPosition = it,
                    doesTabRowHaveFocus = rowHasFocus,
                    activeColor = Accent,
                    inactiveColor = GlassRaised,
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
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Medium),
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 7.dp),
                )
            }
        }
    }
}

private val TopFade = 44.dp

@Composable
private fun EpisodeList(
    episodes: List<Episode>,
    focusedEpisode: MutableState<String?>,
    arrived: MutableState<Boolean>,
    onPlay: (Episode) -> Unit,
    modifier: Modifier = Modifier,
) {
    val target = episodes.firstOrNull { it.id == focusedEpisode.value }
        ?: episodes.lastOrNull { it.progress != null }
        ?: episodes.firstOrNull()
    val targetRequester = remember { FocusRequester() }
    LaunchedEffect(target?.id) {
        if (!arrived.value && target != null) {
            targetRequester.requestFocusIfShown()
            arrived.value = true
        }
    }

    val listState = rememberLazyListState(initialFirstVisibleItemIndex = episodes.indexOf(target).coerceAtLeast(0))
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
        contentPadding = PaddingValues(start = ScreenEdge, end = ScreenEdge, top = 16.dp, bottom = 28.dp),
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
                if (episode.watched) WatchedBadge(Modifier.align(Alignment.TopEnd).padding(8.dp))
                episode.progress?.let { progress ->
                    Text(
                        progressTimestampLabel(progress),
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, fontFeatureSettings = "tnum"),
                        color = OnBackground,
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(end = 8.dp, bottom = 14.dp)
                            .background(Background.copy(alpha = 0.78f), RoundedCornerShape(6.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                    WatchProgressBar(
                        progress,
                        Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun EpisodeItem(
    episode: Episode,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    marks: @Composable BoxScope.() -> Unit = {},
) {
    val shape = RoundedCornerShape(16.dp)
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = ClickableSurfaceDefaults.shape(shape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = GlassSurface,
            contentColor = OnBackground,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = FocusBorder,
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
    ) {
        Row(
            Modifier.padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(width = ThumbnailWidth, height = ThumbnailHeight).clip(RoundedCornerShape(10.dp))) {
                EpisodeThumbnail(episode)
                marks()
            }
            Column(Modifier.weight(1f)) {
                Text(
                    if (episode.name != null) "${episode.episode}. ${episode.name}" else episode.displayName,
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(4.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    episode.runtimeMinutes?.takeIf { it > 0 }?.let {
                        Text(runningTime(it), style = MaterialTheme.typography.labelMedium, color = Muted)
                    }
                    when {
                        episode.watched -> {
                            Text("·", style = MaterialTheme.typography.labelMedium, color = Muted)
                            Text("✓ Watched", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = Accent)
                        }
                        episode.progress != null -> remainingTimeLabel(episode.progress)?.let { left ->
                            Text("·", style = MaterialTheme.typography.labelMedium, color = Muted)
                            Text(left, style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = Accent)
                        }
                    }
                }
                episode.introNote?.let {
                    Spacer(Modifier.height(3.dp))
                    Text(it, style = MaterialTheme.typography.labelMedium, color = Muted)
                }
                episode.description?.let {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        it,
                        style = MaterialTheme.typography.bodyMedium,
                        color = Soft.copy(alpha = 0.80f),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

private val ThumbnailWidth = 196.dp
private val ThumbnailHeight = 110.dp

@Composable
private fun SeriesSkeleton() {
    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground()
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize().padding(top = 32.dp),
        ) {
            Column(Modifier.padding(horizontal = ScreenEdge), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SkeletonBlock(Modifier.size(width = 380.dp, height = 40.dp))
                SkeletonBlock(Modifier.size(width = 220.dp, height = 14.dp))
                SkeletonBlock(Modifier.size(width = 480.dp, height = 14.dp))
                Spacer(Modifier.height(8.dp))
                SkeletonBlock(Modifier.size(width = 260.dp, height = 34.dp), RoundedCornerShape(50))
            }
            EpisodesSkeleton()
        }
    }
}

@Composable
private fun EpisodesSkeleton() {
    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.padding(start = ScreenEdge, end = ScreenEdge, top = 20.dp),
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
