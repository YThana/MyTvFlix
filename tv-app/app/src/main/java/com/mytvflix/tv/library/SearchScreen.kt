package com.mytvflix.tv.library

import androidx.compose.foundation.BorderStroke
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.Inter
import com.mytvflix.tv.ui.SearchIcon
import com.mytvflix.tv.ui.Soft
import androidx.compose.foundation.Canvas
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.tv.material3.LocalContentColor
import androidx.compose.foundation.background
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PosterCard
import com.mytvflix.tv.ui.PosterWidth
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.ServerNotFoundPanel
import com.mytvflix.tv.ui.SurfaceColor

/**
 * Search: an on-screen keyboard on the left, worked with the D-pad, and the matching Movies and
 * Series on the right, updating as the viewer types. OK on a result opens its Movie or Series page;
 * Back returns focus to that result (or to the key last pressed).
 */
@Composable
fun SearchScreen(
    viewModel: SearchViewModel,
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

    Row(
        horizontalArrangement = Arrangement.spacedBy(36.dp),
        modifier = Modifier.fillMaxSize().padding(start = ScreenEdge, top = 32.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.width(KeyboardWidth)) {
            Text("Search", style = MaterialTheme.typography.displaySmall.copy(fontSize = 28.sp, lineHeight = 34.sp), color = OnBackground)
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
                is SearchResults.Found ->
                    if (results.titles.isEmpty()) {
                        Hint("Nothing in your Library matches “${results.query}”.")
                    } else {
                        Results(results, viewModel, focusedKey, onFocused)
                    }
            }
        }
    }
}

/** Six keys across: letters, then digits, then Space, Delete and Clear. Sized as designed (a 300 dp column). */
private val KeyboardWidth = 300.dp
private val KeyGap = 6.dp
private val KeyWidth = (KeyboardWidth - KeyGap * 5) / 6
private val KeyHeight = 38.dp
private val WideKeyWidth = (KeyboardWidth - KeyGap * 2) / 3
private val FieldHeight = 44.dp

private val Keys = listOf("abcdef", "ghijkl", "mnopqr", "stuvwx", "yz1234", "567890")

/** A focused key: a little lighter, with the amber ring. */
private val FocusedKeyColor = Color(0xFF2A313B)
private fun keyRing(corner: Dp) = Border(BorderStroke(2.5.dp, Accent), shape = RoundedCornerShape(corner))

/**
 * The search box: a magnifier, then what has been typed with an amber caret. While voice search
 * listens it shows "Listening…" and then the words as they are heard; if it caught nothing, why.
 */
@Composable
private fun QueryLine(query: String, voice: VoiceState, modifier: Modifier = Modifier) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
        modifier = modifier.height(FieldHeight).background(SurfaceColor, RoundedCornerShape(10.dp)).padding(horizontal = 14.dp),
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
                Text("Type or say a title", style = small.copy(fontSize = 15.sp), color = Muted, maxLines = 1)
            else -> Row(verticalAlignment = Alignment.CenterVertically) {
                Text(query, style = QueryStyle, color = OnBackground, maxLines = 1, overflow = TextOverflow.StartEllipsis, modifier = Modifier.weight(1f, fill = false))
                Box(Modifier.padding(start = 2.dp).size(width = 1.5.dp, height = 19.dp).background(Accent))
            }
        }
    }
}

private val QueryStyle = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 18.sp)

/** The microphone beside the search box: select it and say a title. Amber while listening; again to stop. */
@Composable
private fun VoiceSearchKey(listening: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Button(
        onClick = onClick,
        modifier = modifier.size(FieldHeight).semantics { contentDescription = if (listening) "Stop voice search" else "Voice search" },
        shape = ButtonDefaults.shape(RoundedCornerShape(10.dp)),
        colors = ButtonDefaults.colors(
            containerColor = if (listening) Accent else SurfaceColor,
            contentColor = if (listening) Background else OnBackground,
            focusedContainerColor = if (listening) Accent else FocusedKeyColor,
            focusedContentColor = if (listening) Background else OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(focusedBorder = keyRing(10.dp)),
        scale = ButtonDefaults.scale(focusedScale = 1f),
        contentPadding = PaddingValues(0.dp),
    ) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { MicIcon(LocalContentColor.current) }
    }
}

/** A microphone, drawn in outline. */
@Composable
private fun MicIcon(color: Color, size: Dp = 20.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2.2f * u, cap = StrokeCap.Round)
        drawRoundRect(color, Offset(9 * u, 3 * u), Size(6 * u, 11 * u), CornerRadius(3 * u), style = stroke)
        drawArc(color, 0f, 180f, false, Offset(5 * u, 5.5f * u), Size(14 * u, 12 * u), style = stroke)
        drawLine(color, Offset(12 * u, 17.5f * u), Offset(12 * u, 21 * u), strokeWidth = 2.2f * u, cap = StrokeCap.Round)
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
        Row(horizontalArrangement = Arrangement.spacedBy(KeyGap), modifier = Modifier.padding(top = KeyGap)) {
            Key("Space", width = WideKeyWidth, onClick = { viewModel.type(' ') },
                modifier = Modifier.restoreFocus("key:space", focusedKey, onFocused))
            Key("Delete", width = WideKeyWidth, onClick = viewModel::backspace,
                modifier = Modifier.restoreFocus("key:delete", focusedKey, onFocused))
            Key("Clear", width = WideKeyWidth, onClick = viewModel::clear,
                modifier = Modifier.restoreFocus("key:clear", focusedKey, onFocused))
        }
    }
}

/** A key: dark, then lighter with the amber ring when focused. Letters in white, the word keys softer. */
@Composable
private fun Key(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, width: Dp = KeyWidth) {
    val letter = label.length == 1
    Button(
        onClick = onClick,
        modifier = modifier.size(width = width, height = KeyHeight),
        shape = ButtonDefaults.shape(RoundedCornerShape(7.dp)),
        colors = ButtonDefaults.colors(
            containerColor = SurfaceColor,
            contentColor = if (letter) OnBackground else Soft,
            focusedContainerColor = FocusedKeyColor,
            focusedContentColor = OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(focusedBorder = keyRing(7.dp)),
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
private fun Results(results: SearchResults.Found, viewModel: SearchViewModel, focusedKey: String?, onFocused: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        val count = when {
            results.total > results.titles.size -> "First ${results.titles.size} of ${results.total} results for “${results.query}”"
            results.total == 1 -> "1 result for “${results.query}”"
            else -> "${results.total} results for “${results.query}”"
        }
        Text(count.uppercase(), style = EyebrowStyle, color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp, end = ScreenEdge))
        LazyVerticalGrid(
            columns = GridCells.Adaptive(PosterWidth + 8.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = PaddingValues(top = 14.dp, bottom = 28.dp, end = ScreenEdge),
            modifier = Modifier.fillMaxSize(),
        ) {
            items(results.titles, key = { it.id }, contentType = { "poster" }) { title ->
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

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, color = Muted, modifier = Modifier.padding(top = 64.dp, end = ScreenEdge))
}
