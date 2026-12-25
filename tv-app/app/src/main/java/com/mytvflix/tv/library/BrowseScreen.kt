package com.mytvflix.tv.library

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.server.BrowseSort
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.CinemaTopBar
import com.mytvflix.tv.ui.EmptyLibraryMessage
import com.mytvflix.tv.ui.GlassBorder
import com.mytvflix.tv.ui.GlassMetaPill
import com.mytvflix.tv.ui.GlassRaised
import com.mytvflix.tv.ui.GlassSurface
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.NavDestination
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PosterCard
import com.mytvflix.tv.ui.PosterHeight
import com.mytvflix.tv.ui.PosterWidth
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.SkeletonBlock
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.TopNavActions
import com.mytvflix.tv.ui.requestFocusIfShown

/**
 * Browse all: floating frosted-glass top navigation bar + every Movie (or every Series) as a grid
 * of posters, with frosted-glass sort and genre filter chips above it.
 */
@Composable
fun BrowseScreen(
    viewModel: BrowseViewModel,
    navActions: TopNavActions,
    onOpenMovie: (movieId: String) -> Unit,
    onOpenSeries: (seriesId: String) -> Unit,
    onSwitchServer: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val action by viewModel.action.collectAsStateWithLifecycle()

    LaunchedEffect(action) {
        when (val a = action) {
            is BrowseAction.OpenMovie -> onOpenMovie(a.movieId)
            is BrowseAction.OpenSeries -> onOpenSeries(a.seriesId)
            null -> return@LaunchedEffect
        }
        viewModel.onActionHandled()
    }

    var focusedKey by rememberSaveable { mutableStateOf<String?>(null) }
    val gridState = rememberLazyGridState()

    var shownFor by rememberSaveable { mutableStateOf("${state.sort}/${state.genre}") }
    LaunchedEffect(state.sort, state.genre) {
        val now = "${state.sort}/${state.genre}"
        if (now != shownFor) {
            shownFor = now
            gridState.scrollToItem(0)
        }
    }

    val grid = state.grid
    if (grid is BrowseGrid.Loaded && grid.hasMore) {
        LaunchedEffect(grid) {
            snapshotFlow { gridState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
                .collect { last -> if (last >= grid.titles.size - LOAD_AHEAD) viewModel.loadMore() }
        }
    }

    val activeDestination = if (state.kind == TitleKind.Movie) NavDestination.Movies else NavDestination.Series

    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground()
        Column(Modifier.fillMaxSize()) {
            CinemaTopBar(active = activeDestination, actions = navActions)
            BrowseHeader(state, focusedKey, onFocused = { focusedKey = it }, viewModel::sortBy, viewModel::filterBy)
            when (grid) {
                BrowseGrid.Loading -> GridSkeleton()
                is BrowseGrid.ServerNotFound -> Box(Modifier.padding(horizontal = ScreenEdge)) {
                    ServerNotFoundPanel(grid.address, viewModel::tryAgain, onSwitchServer)
                }
                is BrowseGrid.Loaded ->
                    if (grid.titles.isEmpty()) {
                        EmptyGrid(state)
                    } else {
                        LazyVerticalGrid(
                            state = gridState,
                            columns = GridCells.Adaptive(PosterWidth + 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                            contentPadding = PaddingValues(horizontal = ScreenEdge, vertical = 16.dp),
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            items(grid.titles, key = { it.id }, contentType = { "poster" }) { title ->
                                val key = "title:${title.id}"
                                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                                    PosterCard(
                                        title,
                                        onClick = { viewModel.select(title) },
                                        modifier = Modifier.restoreFocus(key, focusedKey, onFocused = { focusedKey = it }),
                                    )
                                }
                            }
                        }
                    }
            }
        }
    }
}

private const val LOAD_AHEAD = 21

@Composable
private fun BrowseHeader(
    state: BrowseState,
    focusedKey: String?,
    onFocused: (String) -> Unit,
    onSort: (BrowseSort) -> Unit,
    onGenre: (String?) -> Unit,
) {
    val noun = if (state.kind == TitleKind.Movie) "Movies" else "Series"
    Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 10.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = ScreenEdge),
        ) {
            Text(
                "All $noun",
                style = MaterialTheme.typography.headlineMedium,
                color = OnBackground,
            )
            (state.grid as? BrowseGrid.Loaded)?.let {
                GlassMetaPill("${it.total}", textColor = Muted)
            }
            Spacer(Modifier.weight(1f))
            val pillShape = RoundedCornerShape(50)
            Row(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier
                    .background(GlassSurface, pillShape)
                    .border(BorderStroke(1.dp, GlassBorder), pillShape)
                    .padding(4.dp),
            ) {
                ChoiceChip(
                    "A–Z",
                    selected = state.sort == BrowseSort.Title,
                    onClick = { onSort(BrowseSort.Title) },
                    modifier = Modifier.restoreFocus("sort:title", focusedKey, onFocused, takeFirstFocus = true),
                )
                ChoiceChip(
                    "Recently added",
                    selected = state.sort == BrowseSort.Added,
                    onClick = { onSort(BrowseSort.Added) },
                    modifier = Modifier.restoreFocus("sort:added", focusedKey, onFocused),
                )
            }
        }
        if (state.genres.isNotEmpty()) {
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(horizontal = ScreenEdge, vertical = 2.dp),
            ) {
                item(key = "all") {
                    ChoiceChip(
                        "All genres",
                        selected = state.genre == null,
                        onClick = { onGenre(null) },
                        modifier = Modifier.restoreFocus("genre:", focusedKey, onFocused),
                    )
                }
                items(state.genres, key = { it }) { genre ->
                    ChoiceChip(
                        genre,
                        selected = state.genre == genre,
                        onClick = { onGenre(genre) },
                        modifier = Modifier.restoreFocus("genre:$genre", focusedKey, onFocused),
                    )
                }
            }
        }
    }
}

@Composable
internal fun Modifier.restoreFocus(
    key: String,
    focusedKey: String?,
    onFocused: (String) -> Unit,
    takeFirstFocus: Boolean = false,
): Modifier {
    val requester = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        if (focusedKey == key || (focusedKey == null && takeFirstFocus)) requester.requestFocusIfShown()
    }
    return this.focusRequester(requester).onFocusChanged { if (it.isFocused) onFocused(key) }
}

@Composable
private fun ChoiceChip(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(50)
    Button(
        onClick = onClick,
        modifier = modifier,
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = if (selected) Accent else GlassSurface,
            contentColor = if (selected) Background else Soft,
            focusedContainerColor = if (selected) Accent else GlassRaised,
            focusedContentColor = if (selected) Background else OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(
            border = if (selected) Border.None else Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = Border(BorderStroke(2.dp, if (selected) OnBackground else Accent), shape = shape),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.05f),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
    ) {
        Text(text, style = MaterialTheme.typography.labelLarge.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium))
    }
}

@Composable
private fun GridSkeleton() {
    Row(
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier.padding(start = ScreenEdge, top = 24.dp),
    ) {
        repeat(7) { SkeletonBlock(Modifier.size(width = PosterWidth, height = PosterHeight), RoundedCornerShape(12.dp)) }
    }
}

@Composable
private fun EmptyGrid(state: BrowseState) {
    val noun = if (state.kind == TitleKind.Movie) "Movies" else "Series"
    Column(modifier = Modifier.padding(horizontal = ScreenEdge, vertical = 48.dp).width(560.dp)) {
        if (state.genre != null) {
            Text("No ${state.genre} $noun", style = MaterialTheme.typography.headlineSmall, color = OnBackground)
            Text(
                "Pick another genre, or All genres.",
                style = MaterialTheme.typography.bodyLarge,
                color = Muted,
                modifier = Modifier.padding(top = 8.dp),
            )
        } else {
            EmptyLibraryMessage("No $noun yet", what = noun)
        }
    }
}
