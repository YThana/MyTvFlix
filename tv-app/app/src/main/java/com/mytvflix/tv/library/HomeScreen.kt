package com.mytvflix.tv.library

import android.content.ActivityNotFoundException
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.server.ContinueWatchingItem
import com.mytvflix.tv.server.FeaturedTitle
import com.mytvflix.tv.server.HomeRow
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.server.TitleSummary
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Backdrop
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.CinemaTopBar
import com.mytvflix.tv.ui.ContinueCardHeight
import com.mytvflix.tv.ui.ContinueCardWidth
import com.mytvflix.tv.ui.ContinueWatchingCard
import com.mytvflix.tv.ui.EmptyLibraryMessage
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.GlassMetaPill
import com.mytvflix.tv.ui.NavDestination
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PlayLabel
import com.mytvflix.tv.ui.PosterCard
import com.mytvflix.tv.ui.PosterHeight
import com.mytvflix.tv.ui.PosterWidth
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.RowTitleStyle
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.SkeletonBlock
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.TopNavActions
import com.mytvflix.tv.ui.Wordmark
import com.mytvflix.tv.ui.requestFocusIfShown
import com.mytvflix.tv.ui.runningTime
import com.mytvflix.tv.update.TvAppUpdateState
import com.mytvflix.tv.update.UpdateActions
import com.mytvflix.tv.update.UpdateBanner
import com.mytvflix.tv.update.rememberInstallSettingsOpener
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * The Home screen: floating frosted-glass top navigation bar, full-bleed hero showcase with
 * frosted metadata badges and glowing amber Play CTA, wide 16:9 Continue Watching cards, and 2:3
 * poster rows below.
 *
 * Home is fetched again whenever the viewer comes back to it, so Library changes show up, and
 * focus returns to the poster (or button) the viewer left from.
 */
@Composable
fun HomeScreen(
    viewModel: HomeViewModel,
    onPlay: (Playback) -> Unit,
    onOpenMovie: (movieId: String) -> Unit,
    onOpenSeries: (seriesId: String) -> Unit,
    onSearch: () -> Unit,
    onBrowseAll: (TitleKind) -> Unit,
    onSwitchServer: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val action by viewModel.action.collectAsStateWithLifecycle()
    val updateState by viewModel.updateState.collectAsStateWithLifecycle()
    val serverName by viewModel.serverName.collectAsStateWithLifecycle()
    val context = LocalContext.current

    val openInstallSettings = rememberInstallSettingsOpener(
        onPermissionReturned = viewModel::onInstallPermissionReturned,
        onSettingsUnavailable = viewModel::onSettingsUnavailable,
    )
    val updateActions = UpdateActions(
        onStartUpdate = viewModel::startUpdate,
        onOpenSettings = openInstallSettings,
        onCancel = viewModel::cancelUpdate,
    )

    LifecycleResumeEffect(viewModel) {
        viewModel.refresh()
        onPauseOrDispose {}
    }

    LaunchedEffect(action) {
        when (val a = action) {
            is HomeAction.Play -> onPlay(a.playback)
            is HomeAction.OpenMovie -> onOpenMovie(a.movieId)
            is HomeAction.OpenSeries -> onOpenSeries(a.seriesId)
            is HomeAction.ConfirmUpdate -> {
                try {
                    context.startActivity(a.intent)
                } catch (_: ActivityNotFoundException) {
                    viewModel.onConfirmUpdateUnavailable()
                }
            }
            null -> return@LaunchedEffect
        }
        viewModel.onActionHandled()
    }

    val navActions = TopNavActions(
        onHome = {},
        onSearch = onSearch,
        onMovies = { onBrowseAll(TitleKind.Movie) },
        onSeries = { onBrowseAll(TitleKind.Series) },
        onSettings = onSwitchServer,
    )

    when (val s = state) {
        HomeState.Loading -> HomeSkeleton(navActions)
        is HomeState.Loaded ->
            if (s.isEmptyLibrary) {
                EmptyLibrary(
                    navActions = navActions,
                    serverName = serverName,
                    onCheckAgain = viewModel::tryAgain,
                    onSwitchServer = onSwitchServer,
                    updateState = updateState,
                    updateActions = updateActions,
                )
            } else {
                HomeContent(
                    s,
                    HomePicks(viewModel::select, viewModel::play, viewModel::resume),
                    navActions,
                    serverName,
                    updateState,
                    updateActions,
                )
            }
        is HomeState.ServerNotFound -> Box(Modifier.fillMaxSize()) {
            CinemaAmbientBackground()
            Column(Modifier.fillMaxSize().padding(horizontal = ScreenEdge, vertical = 28.dp)) {
                Wordmark()
                ServerNotFoundPanel(s.address, viewModel::tryAgain, onSwitchServer)
            }
        }
    }
}

private class HomePicks(
    val select: (TitleSummary) -> Unit,
    val play: (TitleSummary) -> Unit,
    val resume: (ContinueWatchingItem) -> Unit,
)

private const val FEATURED_PRIMARY = "featured:primary"
private const val FEATURED_SECONDARY = "featured:secondary"
private const val UPDATE = "update"
private const val CONTINUE_WATCHING = "continue-watching"

private fun navKey(destination: NavDestination) = "nav:${destination.name}"
private fun posterKey(row: HomeRow, title: TitleSummary) = "${row.id}/${title.id}"
private fun continueKey(item: ContinueWatchingItem) = "$CONTINUE_WATCHING/${item.episode?.id ?: item.title.id}"

@Stable
private class HomeFocus(private val saved: MutableState<String?>, var defaultKey: String) {
    var target by mutableStateOf(saved.value ?: defaultKey)
        private set
    private var done = false

    fun onFocused(key: String) {
        saved.value = key
        done = true
    }

    fun shouldTakeFocus(key: String) = !done && target == key

    fun fallBack() {
        if (!done) target = defaultKey
    }

    val isDone get() = done
}

@Composable
private fun Modifier.rememberedFocus(focus: HomeFocus, key: String): Modifier {
    val requester = remember { FocusRequester() }
    LaunchedEffect(focus.target) {
        if (focus.shouldTakeFocus(key)) requester.requestFocusIfShown()
    }
    return this.focusRequester(requester).onFocusChanged { if (it.isFocused) focus.onFocused(key) }
}

@Composable
private fun HomeContent(
    home: HomeState.Loaded,
    picks: HomePicks,
    navActions: TopNavActions,
    serverName: String?,
    updateState: TvAppUpdateState,
    updateActions: UpdateActions,
) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val savedFocus = rememberSaveable { mutableStateOf<String?>(null) }
    val defaultKey = when {
        home.featured != null -> FEATURED_PRIMARY
        home.continueWatching.isNotEmpty() -> continueKey(home.continueWatching.first())
        else -> home.rows.first().let { posterKey(it, it.items.first()) }
    }
    val focus = remember { HomeFocus(savedFocus, defaultKey) }
    focus.defaultKey = defaultKey

    LaunchedEffect(Unit) {
        repeat(3) { withFrameNanos { } }
        if (!focus.isDone) {
            listState.scrollToItem(0)
            focus.fallBack()
        }
    }

    val bannerShown by remember { derivedStateOf { listState.firstVisibleItemIndex == 0 } }
    val dim by animateFloatAsState(if (bannerShown) 0f else 0.72f, tween(400), label = "backdrop-dim")
    val showExpandedUpdateBanner = updateState !is TvAppUpdateState.UpToDate && updateState !is TvAppUpdateState.Available

    BoxWithConstraints(Modifier.fillMaxSize().background(Background)) {
        val bannerHeight = maxHeight * 0.63f
        Backdrop(home.featured?.backgroundUrl, dim = dim)
        LazyColumn(
            state = listState,
            contentPadding = PaddingValues(bottom = 48.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.fillMaxSize(),
        ) {
            item(key = "banner", contentType = "banner") {
                Column(
                    Modifier.onFocusChanged { if (it.hasFocus) scope.launch { listState.animateScrollToItem(0) } },
                ) {
                    CinemaTopBar(
                        active = NavDestination.Home,
                        actions = navActions,
                        serverName = serverName,
                        updateReadyVersion = (updateState as? TvAppUpdateState.Available)?.version,
                        onStartUpdate = updateActions.onStartUpdate,
                        updateButtonModifier = Modifier.rememberedFocus(focus, UPDATE),
                        itemModifier = { dest -> Modifier.rememberedFocus(focus, navKey(dest)) },
                    )
                    if (showExpandedUpdateBanner) {
                        UpdateBanner(
                            updateState,
                            updateActions,
                            modifier = Modifier.padding(horizontal = ScreenEdge).padding(top = 10.dp),
                            updateButtonModifier = Modifier.rememberedFocus(focus, UPDATE),
                        )
                    }
                    if (home.featured != null) {
                        val headerAllowance = when {
                            !showExpandedUpdateBanner -> 68.dp
                            updateState is TvAppUpdateState.ServerOutOfDate -> 96.dp
                            else -> 140.dp
                        }
                        FeaturedBanner(
                            home.featured,
                            focus,
                            picks.select,
                            picks.play,
                            Modifier.height((bannerHeight - headerAllowance).coerceAtLeast(210.dp)),
                        )
                    } else {
                        Spacer(Modifier.height(24.dp))
                    }
                }
            }
            val scrollHere = { index: Int ->
                Modifier.onFocusChanged { if (it.hasFocus) scope.launch { listState.animateScrollToItem(index) } }
            }
            val continueRows = if (home.continueWatching.isNotEmpty()) 1 else 0
            if (continueRows == 1) {
                item(key = CONTINUE_WATCHING, contentType = "row") {
                    ContinueWatchingRow(home.continueWatching, focus, picks.resume, scrollHere(1))
                }
            }
            itemsIndexed(home.rows, key = { _, row -> row.id }, contentType = { _, _ -> "row" }) { index, row ->
                TitleRow(row, focus, picks.select, scrollHere(index + 1 + continueRows))
            }
        }
    }
}

@Composable
private fun FeaturedBanner(
    featured: FeaturedTitle,
    focus: HomeFocus,
    onSelect: (TitleSummary) -> Unit,
    onPlay: (TitleSummary) -> Unit,
    modifier: Modifier = Modifier,
) {
    val title = featured.title
    Column(
        verticalArrangement = Arrangement.Bottom,
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = ScreenEdge)
            .padding(bottom = 6.dp),
    ) {
        Text(
            "NEW IN YOUR LIBRARY",
            style = EyebrowStyle,
            color = Accent,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            title.title,
            style = MaterialTheme.typography.displayMedium,
            color = OnBackground,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.widthIn(max = 640.dp),
        )
        val hasMeta = title.year != null || (featured.rating ?: 0.0) > 0.0 ||
            (featured.runtimeMinutes ?: 0) > 0 || featured.genres.isNotEmpty()
        if (hasMeta) {
            Spacer(Modifier.height(10.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                title.year?.let { GlassMetaPill("$it") }
                featured.rating?.takeIf { it > 0 }?.let {
                    GlassMetaPill(String.format(Locale.ROOT, "%.1f", it), textColor = OnBackground, accentStar = true)
                }
                featured.runtimeMinutes?.takeIf { it > 0 }?.let { GlassMetaPill(runningTime(it)) }
                if (featured.genres.isNotEmpty()) {
                    GlassMetaPill(featured.genres.take(2).joinToString(" · "))
                }
            }
        }
        featured.description?.let {
            Spacer(Modifier.height(10.dp))
            Text(
                it,
                style = MaterialTheme.typography.bodyLarge,
                color = Soft.copy(alpha = 0.86f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = 540.dp),
            )
        }
        Spacer(Modifier.height(18.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            when (title.kind) {
                TitleKind.Movie -> {
                    PrimaryButton(
                        onClick = { onPlay(title) },
                        modifier = Modifier.rememberedFocus(focus, FEATURED_PRIMARY),
                    ) { PlayLabel() }
                    SecondaryButton(
                        "More info",
                        onClick = { onSelect(title) },
                        modifier = Modifier.rememberedFocus(focus, FEATURED_SECONDARY),
                    )
                }
                TitleKind.Series -> PrimaryButton(
                    onClick = { onSelect(title) },
                    modifier = Modifier.rememberedFocus(focus, FEATURED_PRIMARY),
                ) { PlayLabel("See episodes") }
            }
        }
    }
}

@Composable
private fun TitleRow(row: HomeRow, focus: HomeFocus, onSelect: (TitleSummary) -> Unit, modifier: Modifier = Modifier) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            row.title,
            style = RowTitleStyle,
            color = OnBackground,
            modifier = Modifier.padding(start = ScreenEdge, top = 6.dp),
        )
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            contentPadding = PaddingValues(horizontal = ScreenEdge, vertical = 12.dp),
        ) {
            itemsIndexed(row.items, key = { _, t -> t.id }, contentType = { _, _ -> "poster" }) { _, title ->
                PosterCard(
                    title,
                    onClick = { onSelect(title) },
                    modifier = Modifier.rememberedFocus(focus, posterKey(row, title)),
                )
            }
        }
    }
}

@Composable
private fun ContinueWatchingRow(
    items: List<ContinueWatchingItem>,
    focus: HomeFocus,
    onResume: (ContinueWatchingItem) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            "Continue Watching",
            style = RowTitleStyle,
            color = OnBackground,
            modifier = Modifier.padding(start = ScreenEdge, top = 6.dp),
        )
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            contentPadding = PaddingValues(start = ScreenEdge, end = ScreenEdge, top = 12.dp, bottom = 10.dp),
        ) {
            itemsIndexed(items, key = { _, item -> continueKey(item) }, contentType = { _, _ -> "continue" }) { _, item ->
                ContinueWatchingCard(
                    item,
                    onClick = { onResume(item) },
                    modifier = Modifier.rememberedFocus(focus, continueKey(item)),
                )
            }
        }
    }
}

@Composable
private fun HomeSkeleton(navActions: TopNavActions) {
    Column(Modifier.fillMaxSize().background(Background)) {
        CinemaTopBar(active = NavDestination.Home, actions = navActions)
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.padding(start = ScreenEdge, top = 96.dp),
        ) {
            SkeletonBlock(Modifier.size(width = 140.dp, height = 12.dp))
            SkeletonBlock(Modifier.size(width = 360.dp, height = 38.dp))
            SkeletonBlock(Modifier.size(width = 280.dp, height = 22.dp))
            SkeletonBlock(Modifier.size(width = 120.dp, height = 40.dp), RoundedCornerShape(50))
        }
        Spacer(Modifier.height(34.dp))
        SkeletonBlock(Modifier.padding(start = ScreenEdge).size(width = 160.dp, height = 18.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.padding(start = ScreenEdge, top = 16.dp),
        ) {
            repeat(4) { SkeletonBlock(Modifier.size(width = ContinueCardWidth, height = ContinueCardHeight), RoundedCornerShape(14.dp)) }
        }
        Spacer(Modifier.height(22.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.padding(start = ScreenEdge),
        ) {
            repeat(7) { SkeletonBlock(Modifier.size(width = PosterWidth, height = PosterHeight), RoundedCornerShape(12.dp)) }
        }
    }
}

@Composable
private fun EmptyLibrary(
    navActions: TopNavActions,
    serverName: String?,
    onCheckAgain: () -> Unit,
    onSwitchServer: () -> Unit,
    updateState: TvAppUpdateState,
    updateActions: UpdateActions,
) {
    val checkAgain = remember { FocusRequester() }
    LaunchedEffect(Unit) { checkAgain.requestFocusIfShown() }
    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground()
        Column(Modifier.fillMaxWidth()) {
            CinemaTopBar(active = NavDestination.Home, actions = navActions, serverName = serverName)
            UpdateBanner(
                updateState,
                updateActions,
                modifier = Modifier.padding(horizontal = ScreenEdge).padding(top = 12.dp),
            )
        }
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.align(Alignment.Center).widthIn(max = 560.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                repeat(3) { i ->
                    Box(
                        Modifier.size(width = 54.dp, height = 81.dp)
                            .background(OnBackground.copy(alpha = 0.06f + i * 0.04f), RoundedCornerShape(8.dp)),
                    )
                }
            }
            Spacer(Modifier.height(6.dp))
            EmptyLibraryMessage("Your Library is empty", what = "Movies or Series", centered = true)
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                PrimaryButton(onClick = onCheckAgain, modifier = Modifier.focusRequester(checkAgain)) {
                    Text("Check again", style = MaterialTheme.typography.titleSmall)
                }
                SecondaryButton("Switch Server", onClick = onSwitchServer)
            }
        }
    }
}
