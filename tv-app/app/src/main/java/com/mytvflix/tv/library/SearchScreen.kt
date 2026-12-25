package com.mytvflix.tv.library

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.CinemaTopBar
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.GlassBorder
import com.mytvflix.tv.ui.GlassFill
import com.mytvflix.tv.ui.GlassRaised
import com.mytvflix.tv.ui.GlassSurface
import com.mytvflix.tv.ui.Inter
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.NavDestination
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PosterCard
import com.mytvflix.tv.ui.PosterWidth
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.SearchIcon
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.TopNavActions

/**
 * Search: floating frosted-glass top navigation bar, frosted-glass D-pad keyboard & voice search
 * card on the left, and live poster results with All/Movies/Series and Best/A–Z filters on the right.
 */
@Composable
fun SearchScreen(
    viewModel: SearchViewModel,
    navActions: TopNavActions,
    onOpenMovie: (movieId: String) -> Unit,
    onOpenSeries: (seriesId: String) -> Unit,
    onSwitchServer: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val action by viewModel.action.collectAsStateWithLifecycle()

    LaunchedEffect(action) {
        when (val a = action) {
            is SearchAction.OpenMovie -> onOpenMovie(a.movieId)
            is SearchAction.OpenSeries -> onOpenSeries(a.seriesId)
            null -> return@LaunchedEffect
        }
        viewModel.onActionHandled()
    }

    var focusedKey by rememberSaveable { mutableStateOf<String?>(null) }
    val onFocused: (String) -> Unit = { focusedKey = it }

    val voice = rememberVoiceSearch(onSpoke = viewModel::spoke)
    LaunchedEffect(state.query) { voice.clearMessage() }

    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground(glowCenter = Offset(0.18f, 0.12f), glowAlpha = 0.09f)
        Column(Modifier.fillMaxSize()) {
            CinemaTopBar(active = NavDestination.Search, actions = navActions)
            Row(
                horizontalArrangement = Arrangement.spacedBy(30.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(start = ScreenEdge, top = 12.dp, bottom = 22.dp),
            ) {
                val panelShape = RoundedCornerShape(22.dp)
                Column(
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier
                        .width(KeyboardPanelWidth)
                        .background(GlassSurface, panelShape)
                        .border(BorderStroke(1.dp, GlassBorder), panelShape)
                        .padding(18.dp),
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(KeyGap), verticalAlignment = Alignment.CenterVertically) {
                        QueryLine(state.query, voice.state, Modifier.weight(1f))
                        if (voice.available) {
                            VoiceSearchKey(
                                listening = voice.state is VoiceState.Listening,
                                onClick = voice::toggle,
                                modifier = Modifier.restoreFocus("key:voice", focusedKey, onFocused),
                            )
                        }
                    }
                    Keyboard(viewModel, focusedKey, onFocused)
                }

                Box(Modifier.weight(1f).fillMaxSize()) {
                    when (val results = state.results) {
                        SearchResults.Idle -> Hint(
                            if (voice.available) {
                                "Type a few letters of a title, or select the microphone and say it, to find Movies and Series."
                            } else {
                                "Type a few letters of a title to find Movies and Series."
                            },
                        )
                        is SearchResults.ServerNotFound -> ServerNotFoundPanel(results.address, viewModel::tryAgain, onSwitchServer)
                        is SearchResults.Found -> Results(state, results, viewModel, focusedKey, onFocused)
                    }
                }
            }
        }
    }
}

private val KeyboardWidth = 288.dp
private val KeyboardPanelWidth = KeyboardWidth + 36.dp
private val KeyGap = 6.dp
private val KeyWidth = (KeyboardWidth - KeyGap * 5) / 6
private val KeyHeight = 36.dp
private val WideKeyWidth = (KeyboardWidth - KeyGap * 2) / 3
private val FieldHeight = 42.dp

private val Keys = listOf("abcdef", "ghijkl", "mnopqr", "stuvwx", "yz0123", "456789")

private fun keyRing(corner: Dp) = Border(BorderStroke(2.dp, Accent), shape = RoundedCornerShape(corner))

@Composable
private fun QueryLine(query: String, voice: VoiceState, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(10.dp)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
        modifier = modifier
            .height(FieldHeight)
            .background(GlassFill, shape)
            .border(BorderStroke(1.dp, GlassBorder), shape)
            .padding(horizontal = 14.dp),
    ) {
        SearchIcon(Muted, size = 15.dp)
        val small = MaterialTheme.typography.bodyMedium
        when {
            voice is VoiceState.Listening && voice.heard.isEmpty() ->
                Text("Listening…", style = QueryStyle, color = Accent, maxLines = 1)
            voice is VoiceState.Listening ->
                Text(voice.heard, style = QueryStyle, color = Soft, maxLines = 1, overflow = TextOverflow.StartEllipsis)
            voice is VoiceState.Missed && query.isEmpty() ->
                Text(voice.message, style = small, color = Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            query.isEmpty() ->
                Text("Type or say a title", style = small.copy(fontSize = 14.sp), color = Muted, maxLines = 1)
            else -> Row(verticalAlignment = Alignment.CenterVertically) {
                Text(query, style = QueryStyle, color = OnBackground, maxLines = 1, overflow = TextOverflow.StartEllipsis, modifier = Modifier.weight(1f, fill = false))
                Box(Modifier.padding(start = 2.dp).size(width = 2.dp, height = 18.dp).background(Accent))
            }
        }
    }
}

private val QueryStyle = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 17.sp)

@Composable
private fun VoiceSearchKey(listening: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(10.dp)
    Button(
        onClick = onClick,
        modifier = modifier.size(FieldHeight).semantics { contentDescription = if (listening) "Stop voice search" else "Voice search" },
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = if (listening) Accent else GlassFill,
            contentColor = if (listening) Background else OnBackground,
            focusedContainerColor = if (listening) Accent else GlassRaised,
            focusedContentColor = if (listening) Background else OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = keyRing(10.dp),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1f),
        contentPadding = PaddingValues(0.dp),
    ) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { MicIcon(LocalContentColor.current) }
    }
}

@Composable
private fun MicIcon(color: Color, size: Dp = 18.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2.1f * u, cap = StrokeCap.Round)
        drawRoundRect(color, Offset(9 * u, 3 * u), Size(6 * u, 11 * u), CornerRadius(3 * u), style = stroke)
        drawArc(color, 0f, 180f, false, Offset(5 * u, 5.5f * u), Size(14 * u, 12 * u), style = stroke)
        drawLine(color, Offset(12 * u, 17.5f * u), Offset(12 * u, 21 * u), strokeWidth = 2.1f * u, cap = StrokeCap.Round)
    }
}

@Composable
private fun Keyboard(viewModel: SearchViewModel, focusedKey: String?, onFocused: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(KeyGap)) {
        Keys.forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(KeyGap)) {
                row.forEach { char ->
                    Key(
                        char.toString(),
                        onClick = { viewModel.type(char) },
                        modifier = Modifier.restoreFocus("key:$char", focusedKey, onFocused, takeFirstFocus = char == 'a'),
                    )
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(KeyGap), modifier = Modifier.padding(top = 4.dp)) {
            Key("Space", width = WideKeyWidth, onClick = { viewModel.type(' ') },
                modifier = Modifier.restoreFocus("key:space", focusedKey, onFocused))
            Key("Delete", width = WideKeyWidth, onClick = viewModel::backspace,
                modifier = Modifier.restoreFocus("key:delete", focusedKey, onFocused))
            Key("Clear", width = WideKeyWidth, onClick = viewModel::clear,
                modifier = Modifier.restoreFocus("key:clear", focusedKey, onFocused))
        }
    }
}

@Composable
private fun Key(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, width: Dp = KeyWidth) {
    val letter = label.length == 1
    val shape = RoundedCornerShape(8.dp)
    Button(
        onClick = onClick,
        modifier = modifier.size(width = width, height = KeyHeight),
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = GlassFill,
            contentColor = if (letter) OnBackground else Soft,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = keyRing(8.dp),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1f),
        contentPadding = PaddingValues(0.dp),
    ) {
        Text(
            label,
            style = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = if (letter) 15.sp else 13.sp),
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun Results(
    state: SearchState,
    results: SearchResults.Found,
    viewModel: SearchViewModel,
    focusedKey: String?,
    onFocused: (String) -> Unit,
) {
    val visible = state.visibleTitles(results)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp, end = ScreenEdge),
        ) {
            val count = when {
                state.kindFilter != null -> "${visible.size} ${if (visible.size == 1) "result" else "results"} for “${results.query}”"
                results.total > results.titles.size -> "First ${results.titles.size} of ${results.total} results for “${results.query}”"
                results.total == 1 -> "1 result for “${results.query}”"
                else -> "${results.total} results for “${results.query}”"
            }
            Text(
                count.uppercase(),
                style = EyebrowStyle,
                color = Muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            SegmentedGlassRow {
                SearchFilterChip("All", selected = state.kindFilter == null, onClick = { viewModel.filterByKind(null) },
                    modifier = Modifier.restoreFocus("filter:all", focusedKey, onFocused))
                SearchFilterChip("Movies", selected = state.kindFilter == TitleKind.Movie, onClick = { viewModel.filterByKind(TitleKind.Movie) },
                    modifier = Modifier.restoreFocus("filter:movies", focusedKey, onFocused))
                SearchFilterChip("Series", selected = state.kindFilter == TitleKind.Series, onClick = { viewModel.filterByKind(TitleKind.Series) },
                    modifier = Modifier.restoreFocus("filter:series", focusedKey, onFocused))
            }
            SegmentedGlassRow {
                SearchFilterChip("Best", selected = state.sort == SearchSort.BestMatch, onClick = { viewModel.sortBy(SearchSort.BestMatch) },
                    modifier = Modifier.restoreFocus("sort:best", focusedKey, onFocused))
                SearchFilterChip("A–Z", selected = state.sort == SearchSort.Title, onClick = { viewModel.sortBy(SearchSort.Title) },
                    modifier = Modifier.restoreFocus("sort:az", focusedKey, onFocused))
            }
        }
        if (visible.isEmpty()) {
            Hint("Nothing in your Library matches “${results.query}”.")
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(PosterWidth + 14.dp),
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = PaddingValues(top = 14.dp, bottom = 24.dp, end = ScreenEdge),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(visible, key = { it.id }, contentType = { "poster" }) { title ->
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                        PosterCard(
                            title,
                            onClick = { viewModel.select(title) },
                            modifier = Modifier.restoreFocus("title:${title.id}", focusedKey, onFocused),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SegmentedGlassRow(content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(50)
    Row(
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .background(GlassSurface, shape)
            .border(BorderStroke(1.dp, GlassBorder), shape)
            .padding(3.dp),
    ) { content() }
}

@Composable
private fun SearchFilterChip(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(50)
    Button(
        onClick = onClick,
        modifier = modifier.height(30.dp),
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = if (selected) Accent else Color.Transparent,
            contentColor = if (selected) Background else Soft,
            focusedContainerColor = if (selected) Accent else GlassRaised,
            focusedContentColor = if (selected) Background else OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(
            focusedBorder = Border(BorderStroke(2.dp, if (selected) OnBackground else Accent), shape = shape),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.03f),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
    ) {
        Text(text, style = MaterialTheme.typography.labelMedium.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium))
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, color = Muted, modifier = Modifier.padding(top = 48.dp, end = ScreenEdge))
}
