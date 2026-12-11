package com.mytvflix.tv.library

import android.content.ActivityNotFoundException
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.server.ContinueWatchingItem
import com.mytvflix.tv.server.FeaturedTitle
import com.mytvflix.tv.server.HomeRow
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.server.TitleSummary
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.update.unknownSourcesIntents
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Backdrop
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.EmptyLibraryMessage
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PlayLabel
import com.mytvflix.tv.ui.PosterCard
import com.mytvflix.tv.ui.PosterHeight
import com.mytvflix.tv.ui.PosterWidth
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.SkeletonBlock
import com.mytvflix.tv.ui.SurfaceColor
import com.mytvflix.tv.ui.Wordmark
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.RowTitleStyle
import com.mytvflix.tv.ui.SearchIcon
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.TopBarButton
import com.mytvflix.tv.ui.metaLine
import com.mytvflix.tv.ui.requestFocusIfShown
import kotlinx.coroutines.launch

/**
 * The Home screen: a featured banner with the newest Title's background image, then the
 * sideways-scrolling rows the Server's Home endpoint gives (Continue Watching, Recently Added,
 * Movies, Series). OK on a Movie opens its Movie page; on a Series, its Series page; in Continue
 * Watching, it resumes the Movie or Episode straight away.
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
    val context = LocalContext.current

    val openUnknownSources = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        viewModel.onInstallPermissionReturned()
    }
    val openInstallSettings = {
        val launched = unknownSourcesIntents(context.packageName).any { intent ->
            try {
                openUnknownSources.launch(intent)
                true
            } catch (_: ActivityNotFoundException) {
                false
            }
        }
        if (!launched) viewModel.onSettingsUnavailable()
    }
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

    when (val s = state) {
        HomeState.Loading -> HomeSkeleton()
        is HomeState.Loaded ->
            if (s.isEmptyLibrary) {
                EmptyLibrary(
                    onCheckAgain = viewModel::tryAgain,
                    onSwitchServer = onSwitchServer,
                    updateState = updateState,
                    updateActions = updateActions,
                )
            } else {
                HomeContent(
                    s,
                    HomePicks(viewModel::select, viewModel::play, viewModel::resume),
                    TopBarActions(onSearch, onBrowseAll, onSwitchServer),
                    updateState,
                    updateActions,
                )
            }
        is HomeState.ServerNotFound -> Column(Modifier.fillMaxSize().padding(horizontal = ScreenEdge, vertical = 28.dp)) {
            Wordmark()
            ServerNotFoundPanel(s.address, viewModel::tryAgain, onSwitchServer)
        }
    }
}

/** What picking something on Home does. */
private class HomePicks(
    val select: (TitleSummary) -> Unit,
    val play: (TitleSummary) -> Unit,
    val resume: (ContinueWatchingItem) -> Unit,
)

/** What the buttons at the top of Home open. */
private class TopBarActions(
    val onSearch: () -> Unit,
    val onBrowseAll: (TitleKind) -> Unit,
    val onSwitchServer: () -> Unit,
)

/**
 * The top of every Home layout: the wordmark and the TV App's own controls: Search, Browse all
 * Movies or Series, and Settings (switch Server).
 */
@Composable
private fun HomeTopBar(actions: TopBarActions, focus: HomeFocus) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = ScreenEdge).padding(top = 24.dp),
    ) {
        Wordmark(height = 30.dp)
        Spacer(Modifier.weight(1f))
        TopBarButton(
            "Search",
            onClick = actions.onSearch,
            modifier = Modifier.rememberedFocus(focus, SEARCH),
            icon = { SearchIcon(it) },
        )
        TopBarButton(
            "All Movies",
            onClick = { actions.onBrowseAll(TitleKind.Movie) },
            modifier = Modifier.rememberedFocus(focus, ALL_MOVIES),
        )
        TopBarButton(
            "All Series",
            onClick = { actions.onBrowseAll(TitleKind.Series) },
            modifier = Modifier.rememberedFocus(focus, ALL_SERIES),
        )
        TopBarButton("Settings", onClick = actions.onSwitchServer, modifier = Modifier.rememberedFocus(focus, SETTINGS))
    }
}

/** What the update banner's buttons do. */
private class UpdateActions(
    val onStartUpdate: () -> Unit,
    val onOpenSettings: () -> Unit,
    val onCancel: () -> Unit,
)

/**
 * Shown under the top bar while this TV App and the Server have different versions, or while the
 * TV App is updating itself. Never steals focus on launch so normal browsing is untouched; pressing
 * Up from the featured banner reaches Update.
 */
@Composable
private fun UpdateBanner(
    updateState: TvAppUpdateState,
    actions: UpdateActions,
    updateButtonModifier: Modifier = Modifier,
) {
    when (updateState) {
        TvAppUpdateState.UpToDate -> return
        is TvAppUpdateState.ServerOutOfDate -> {
            Text(
                updateState.message,
                style = MaterialTheme.typography.bodyMedium,
                color = Accent,
                modifier = Modifier.padding(horizontal = ScreenEdge).padding(top = 10.dp),
            )
            return
        }
        else -> Unit
    }

    val shape = RoundedCornerShape(12.dp)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = ScreenEdge)
            .padding(top = 12.dp)
            .background(SurfaceColor.copy(alpha = 0.92f), shape)
            .border(BorderStroke(1.dp, Accent.copy(alpha = 0.45f)), shape)
            .padding(horizontal = 20.dp, vertical = 12.dp),
    ) {
        when (updateState) {
            is TvAppUpdateState.Available -> {
                Column(Modifier.weight(1f)) {
                    Text(
                        "TV App ${updateState.version} is ready",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = OnBackground,
                    )
                    Text(
                        "Updates right here from your Server, keeping your settings.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Soft,
                    )
                }
                PrimaryButton(onClick = actions.onStartUpdate, modifier = updateButtonModifier) {
                    Text("Update", style = MaterialTheme.typography.titleSmall)
                }
            }

            is TvAppUpdateState.NeedsPermission -> {
                val openSettingsFocus = remember { FocusRequester() }
                LaunchedEffect(updateState.stillOff) { openSettingsFocus.requestFocusIfShown() }
                Column(Modifier.weight(1f)) {
                    Text(
                        if (updateState.stillOff) "\"Install unknown apps\" is still off for MyTvFlix"
                        else "Allow MyTvFlix to install updates once",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = Accent,
                    )
                    Text(
                        "Turn on \"Install unknown apps\" for MyTvFlix in TV Settings, then press Back.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Soft,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    PrimaryButton(onClick = actions.onOpenSettings, modifier = Modifier.focusRequester(openSettingsFocus)) {
                        Text("Open TV Settings", style = MaterialTheme.typography.titleSmall)
                    }
                    SecondaryButton("Cancel", onClick = actions.onCancel)
                }
            }

            is TvAppUpdateState.Downloading -> {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val percent = updateState.progress?.let { "  ${(it * 100).toInt()}%" }.orEmpty()
                    Text(
                        "Downloading TV App ${updateState.version}…$percent",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = OnBackground,
                    )
                    val progress = updateState.progress
                    if (progress != null) {
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(4.dp)
                                .background(OnBackground.copy(alpha = 0.2f), RoundedCornerShape(2.dp)),
                        ) {
                            Box(
                                Modifier
                                    .fillMaxWidth(progress)
                                    .fillMaxHeight()
                                    .background(Accent, RoundedCornerShape(2.dp)),
                            )
                        }
                    }
                }
            }

            is TvAppUpdateState.Installing -> {
                Text(
                    "Installing TV App ${updateState.version}…",
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                    color = OnBackground,
                    modifier = Modifier.weight(1f),
                )
            }

            is TvAppUpdateState.Failed -> {
                val retryFocus = remember { FocusRequester() }
                LaunchedEffect(updateState.message) { retryFocus.requestFocusIfShown() }
                Column(Modifier.weight(1f)) {
                    Text(
                        "Couldn't update to TV App ${updateState.version}",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = Accent,
                    )
                    Text(
                        updateState.message,
                        style = MaterialTheme.typography.bodySmall,
                        color = Soft,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    PrimaryButton(onClick = actions.onStartUpdate, modifier = Modifier.focusRequester(retryFocus)) {
                        Text("Try again", style = MaterialTheme.typography.titleSmall)
                    }
                    SecondaryButton("Dismiss", onClick = actions.onCancel)
                }
            }

            TvAppUpdateState.UpToDate, is TvAppUpdateState.ServerOutOfDate -> Unit
        }
    }
}

// ---- Loaded Home ----

/** Focus keys: the banner's buttons, and "rowId/titleId" for posters (a Title can be in several rows). */
private const val FEATURED_PRIMARY = "featured:primary"
private const val FEATURED_SECONDARY = "featured:secondary"
private const val UPDATE = "update"
private const val SETTINGS = "settings"
private const val SEARCH = "search"
private const val ALL_MOVIES = "all-movies"
private const val ALL_SERIES = "all-series"

private fun posterKey(row: HomeRow, title: TitleSummary) = "${row.id}/${title.id}"

private const val CONTINUE_WATCHING = "continue-watching"

private fun continueKey(item: ContinueWatchingItem) = "$CONTINUE_WATCHING/${item.episode?.id ?: item.title.id}"

/**
 * Remembers what had focus on Home, so that coming back (from a Movie page, the player…) puts focus
 * back on the same poster. [saved] survives leaving Home; [target] is the element to focus when Home
 * appears, until something has focus.
 */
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

    /** The saved element has gone (e.g. its Title left the Library): focus the default one instead. */
    fun fallBack() {
        if (!done) target = defaultKey
    }

    val isDone get() = done
}

/** Gives this element focus when Home (re)appears and it is what had focus; records when it gets focus. */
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
    topBar: TopBarActions,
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

    // If the remembered element is gone (or off screen), focus the banner (or first poster) instead.
    LaunchedEffect(Unit) {
        repeat(3) { withFrameNanos { } }
        if (!focus.isDone) {
            listState.scrollToItem(0)
            focus.fallBack()
        }
    }

    // Behind everything: the featured Title's background image, dimmed once the rows scroll up over it.
    val bannerShown by remember { derivedStateOf { listState.firstVisibleItemIndex == 0 } }
    val dim by animateFloatAsState(if (bannerShown) 0f else 0.7f, tween(400), label = "backdrop-dim")

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val bannerHeight = maxHeight * 0.74f
        Backdrop(home.featured?.backgroundUrl, dim = dim)
        LazyColumn(
            state = listState,
            contentPadding = PaddingValues(bottom = 48.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
            modifier = Modifier.fillMaxSize(),
        ) {
            item(key = "banner", contentType = "banner") {
                Column(
                    Modifier.onFocusChanged { if (it.hasFocus) scope.launch { listState.animateScrollToItem(0) } },
                ) {
                    HomeTopBar(topBar, focus)
                    UpdateBanner(
                        updateState,
                        updateActions,
                        updateButtonModifier = Modifier.rememberedFocus(focus, UPDATE),
                    )
                    if (home.featured != null) {
                        val headerAllowance = when (updateState) {
                            TvAppUpdateState.UpToDate -> 72.dp
                            is TvAppUpdateState.ServerOutOfDate -> 100.dp
                            else -> 148.dp
                        }
                        FeaturedBanner(home.featured, focus, picks.select, picks.play, Modifier.height(bannerHeight - headerAllowance))
                    } else {
                        Spacer(Modifier.height(24.dp))
                    }
                }
            }
            // Bring the row the viewer moves into to the top, so the row below peeks in under it.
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
        modifier = modifier.fillMaxWidth().padding(horizontal = ScreenEdge).padding(bottom = 8.dp),
    ) {
        Text(
            "NEW IN YOUR LIBRARY",
            style = EyebrowStyle,
            color = Accent,
        )
        Spacer(Modifier.height(10.dp))
        Text(
            title.title,
            style = MaterialTheme.typography.displayMedium,
            color = OnBackground,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.widthIn(max = 640.dp),
        )
        val meta = listOf(metaLine(title.year, featured.info), featured.genres.take(3).joinToString(", "))
            .filter { it.isNotEmpty() }
            .joinToString("  ·  ")
        if (meta.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            Text(meta, style = MaterialTheme.typography.titleMedium, color = Soft)
        }
        featured.description?.let {
            Spacer(Modifier.height(10.dp))
            Text(
                it,
                style = MaterialTheme.typography.bodyLarge,
                color = Muted,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = 520.dp),
            )
        }
        Spacer(Modifier.height(22.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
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
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            row.title,
            style = RowTitleStyle,
            color = OnBackground,
            modifier = Modifier.padding(start = ScreenEdge, top = 8.dp),
        )
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            // Room around the posters for the focused one to grow without being clipped.
            contentPadding = PaddingValues(horizontal = ScreenEdge, vertical = 14.dp),
        ) {
            itemsIndexed(row.items, key = { _, t -> t.id }, contentType = { _, _ -> "poster" }) { _, title ->
                PosterCard(title, onClick = { onSelect(title) }, modifier = Modifier.rememberedFocus(focus, posterKey(row, title)))
            }
        }
    }
}

/**
 * Continue Watching: posters with how far in the household is. An Episode is named under its Series'
 * poster ("S2 · E1 Secrets"). OK resumes it.
 */
@Composable
private fun ContinueWatchingRow(
    items: List<ContinueWatchingItem>,
    focus: HomeFocus,
    onResume: (ContinueWatchingItem) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            "Continue Watching",
            style = RowTitleStyle,
            color = OnBackground,
            modifier = Modifier.padding(start = ScreenEdge, top = 8.dp),
        )
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            contentPadding = PaddingValues(horizontal = ScreenEdge, vertical = 14.dp),
        ) {
            itemsIndexed(items, key = { _, item -> continueKey(item) }, contentType = { _, _ -> "poster" }) { _, item ->
                PosterCard(
                    item.title,
                    onClick = { onResume(item) },
                    caption = item.episode?.let { "S${it.season} · E${it.episode}  ${it.displayName}" } ?: item.title.displayName,
                    progress = item.progress,
                    modifier = Modifier.rememberedFocus(focus, continueKey(item)),
                )
            }
        }
    }
}

// ---- Loading and empty Library ----

/** The shape of Home while it loads: banner text and two rows of poster placeholders. */
@Composable
private fun HomeSkeleton() {
    Column(Modifier.fillMaxSize().background(Background)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = ScreenEdge).padding(top = 24.dp)) { Wordmark(height = 30.dp) }
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.padding(start = ScreenEdge, top = 140.dp),
        ) {
            SkeletonBlock(Modifier.size(width = 140.dp, height = 12.dp))
            SkeletonBlock(Modifier.size(width = 360.dp, height = 36.dp))
            SkeletonBlock(Modifier.size(width = 260.dp, height = 14.dp))
            SkeletonBlock(Modifier.size(width = 110.dp, height = 38.dp), RoundedCornerShape(50))
        }
        Spacer(Modifier.height(36.dp))
        SkeletonBlock(Modifier.padding(start = ScreenEdge).size(width = 150.dp, height = 16.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.padding(start = ScreenEdge, top = 18.dp),
        ) {
            repeat(8) { SkeletonBlock(Modifier.size(width = PosterWidth, height = PosterHeight), RoundedCornerShape(10.dp)) }
        }
    }
}

/** An empty Library: say what to do on the Server, and offer to look again or switch Server. */
@Composable
private fun EmptyLibrary(
    onCheckAgain: () -> Unit,
    onSwitchServer: () -> Unit,
    updateState: TvAppUpdateState,
    updateActions: UpdateActions,
) {
    val checkAgain = remember { FocusRequester() }
    LaunchedEffect(Unit) { checkAgain.requestFocusIfShown() }
    Box(Modifier.fillMaxSize()) {
        // A faint amber glow so the empty screen still feels like MyTvFlix.
        Box(
            Modifier.fillMaxSize().background(
                Brush.radialGradient(listOf(Accent.copy(alpha = 0.12f), Background), radius = 900f),
            ),
        )
        Column(Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = ScreenEdge).padding(top = 24.dp)) { Wordmark(height = 30.dp) }
            UpdateBanner(updateState, updateActions)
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
