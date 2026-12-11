package com.mytvflix.tv.ui

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import coil3.request.ImageRequest
import coil3.request.crossfade
import com.mytvflix.tv.server.Episode
import com.mytvflix.tv.server.Progress
import com.mytvflix.tv.server.TitleInfo

/** Space kept clear at the screen edges: TVs may crop the outer few percent (overscan). */
val ScreenPadding = PaddingValues(horizontal = 48.dp, vertical = 28.dp)
val ScreenEdge = 48.dp

/** Asks for focus, doing nothing when the element is not on screen (yet). */
fun FocusRequester.requestFocusIfShown() {
    try {
        requestFocus()
    } catch (_: IllegalStateException) {
        // Not laid out: nothing to focus.
    }
}

/**
 * A Title's background image filling the screen, faded into the page colour on the left
 * (where the text sits) and at the bottom (where rows scroll in), so text stays readable on any picture.
 *
 * Drawn once into its own layer and reused while focus moves and rows scroll: redrawing a
 * full-screen picture and two full-screen fades every frame is more than a TV's graphics chip
 * can do smoothly. [dim] fades that layer as a whole, which needs no redraw either.
 */
@Composable
fun Backdrop(imageUrl: String?, modifier: Modifier = Modifier, dim: Float = 0f) {
    Box(
        modifier = modifier.fillMaxSize().graphicsLayer {
            alpha = 1f - dim
            compositingStrategy = CompositingStrategy.Offscreen
        },
    ) {
        if (imageUrl != null) {
            AsyncImage(
                model = ImageRequest.Builder(LocalPlatformContext.current).data(imageUrl).crossfade(400).build(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                alignment = Alignment.TopEnd,
                modifier = Modifier.fillMaxSize(),
            )
        }
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(
                    0f to Background,
                    0.30f to Background.copy(alpha = 0.85f),
                    0.65f to Background.copy(alpha = 0.15f),
                    1f to Color.Transparent,
                ),
            ),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(0f to Background.copy(alpha = 0.35f), 0.25f to Color.Transparent, 0.6f to Color.Transparent, 1f to Background),
            ),
        )
    }
}

/** "2026 · ★ 7.4 · 2 h 22 min", leaving out what is unknown. */
fun metaLine(year: Int?, info: TitleInfo): String = listOfNotNull(
    year?.toString(),
    info.rating?.takeIf { it > 0 }?.let { "★ " + String.format(java.util.Locale.ROOT, "%.1f", it) },
    info.runtimeMinutes?.takeIf { it > 0 }?.let(::runningTime),
).joinToString("  ·  ")

/** 142 → "2 h 22 min"; 48 → "48 min". */
fun runningTime(minutes: Int): String {
    val h = minutes / 60
    val m = minutes % 60
    return when {
        h == 0 -> "$m min"
        m == 0 -> "$h h"
        else -> "$h h $m min"
    }
}

/** The Title's poster beside its details on the Movie and Series pages (2:3, not focusable). */
@Composable
fun DetailPoster(url: String, title: String) {
    AsyncImage(
        model = ImageRequest.Builder(LocalPlatformContext.current).data(url).crossfade(250).build(),
        contentDescription = title,
        contentScale = ContentScale.Crop,
        modifier = Modifier
            .size(width = 160.dp, height = 240.dp)
            .background(SurfaceColor, RoundedCornerShape(14.dp))
            .clip(RoundedCornerShape(14.dp)),
    )
}

/** Genres as small outlined tags. */
@Composable
fun GenreTags(genres: List<String>, modifier: Modifier = Modifier) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = modifier) {
        genres.take(4).forEach { genre ->
            Text(
                genre,
                style = MaterialTheme.typography.labelLarge,
                color = OnBackground,
                modifier = Modifier
                    .background(OnBackground.copy(alpha = 0.12f), RoundedCornerShape(50))
                    .padding(horizontal = 12.dp, vertical = 4.dp),
            )
        }
    }
}

/** A solid play triangle, drawn rather than taken from a font so it looks the same on every TV. */
@Composable
fun PlayIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val path = Path().apply {
            moveTo(this@Canvas.size.width * 0.15f, 0f)
            lineTo(this@Canvas.size.width, this@Canvas.size.height / 2f)
            lineTo(this@Canvas.size.width * 0.15f, this@Canvas.size.height)
            close()
        }
        drawPath(path, color)
    }
}

/**
 * The page's main action (Play): white text on a translucent pill, turning amber with dark text
 * and growing slightly when focused, so the focused button is obvious from across the room.
 */
@Composable
fun PrimaryButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) {
    Button(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        colors = ButtonDefaults.colors(
            containerColor = OnBackground.copy(alpha = 0.16f),
            contentColor = OnBackground,
            focusedContainerColor = Accent,
            focusedContentColor = Background,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.08f),
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 10.dp),
        content = content,
    )
}

/** A secondary action next to [PrimaryButton]: same focus treatment, quieter when not focused. */
@Composable
fun SecondaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    Button(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        colors = ButtonDefaults.colors(
            containerColor = Color.Transparent,
            contentColor = OnBackground,
            focusedContainerColor = OnBackground,
            focusedContentColor = Background,
            pressedContainerColor = OnBackground,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(
            border = Border(
                BorderStroke(1.5.dp, OnBackground.copy(alpha = 0.5f)),
                shape = RoundedCornerShape(50),
            ),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.08f),
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 10.dp),
    ) { Text(text, style = MaterialTheme.typography.titleSmall) }
}

/**
 * A button in a screen's top bar (Search, All Movies, Settings): a quiet filled pill that turns
 * white with dark text when focused. [icon] goes before the label.
 */
@Composable
fun TopBarButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: (@Composable (Color) -> Unit)? = null,
) {
    Button(
        onClick = onClick,
        modifier = modifier,
        colors = ButtonDefaults.colors(
            containerColor = OnBackground.copy(alpha = 0.08f),
            contentColor = OnBackground,
            focusedContainerColor = OnBackground,
            focusedContentColor = Background,
            pressedContainerColor = OnBackground,
            pressedContentColor = Background,
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.06f),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 8.dp),
    ) {
        icon?.let {
            it(LocalContentColor.current)
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Medium))
    }
}

/** A magnifying glass, drawn in outline. */
@Composable
fun SearchIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = androidx.compose.ui.graphics.drawscope.Stroke(width = 2.4f * u, cap = androidx.compose.ui.graphics.StrokeCap.Round)
        drawCircle(color, radius = 7 * u, center = androidx.compose.ui.geometry.Offset(11 * u, 11 * u), style = stroke)
        drawLine(color, androidx.compose.ui.geometry.Offset(16 * u, 16 * u), androidx.compose.ui.geometry.Offset(20.5f * u, 20.5f * u), strokeWidth = 2.4f * u, cap = androidx.compose.ui.graphics.StrokeCap.Round)
    }
}

/** Play icon and label, for [PrimaryButton]. */
@Composable
fun RowScope.PlayLabel(text: String = "Play") {
    PlayIcon(color = LocalContentColor.current, size = 14.dp)
    Spacer(Modifier.width(10.dp))
    Text(text, style = MaterialTheme.typography.titleSmall)
}

/** A placeholder block that gently pulses while the real content loads. */
@Composable
fun SkeletonBlock(modifier: Modifier = Modifier, shape: RoundedCornerShape = RoundedCornerShape(8.dp)) {
    val pulse by rememberInfiniteTransition(label = "skeleton").animateFloat(
        initialValue = 0.05f,
        targetValue = 0.12f,
        animationSpec = infiniteRepeatable(tween(900, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "skeleton-alpha",
    )
    Box(modifier.background(OnBackground.copy(alpha = pulse), shape))
}

/** "✓ Watched": marks a Watched Movie or Episode on its page and in Episode lists. */
@Composable
fun WatchedTag(modifier: Modifier = Modifier) {
    Text(
        "✓ Watched",
        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
        color = Accent,
        modifier = modifier,
    )
}

/** A small round tick in a poster's corner: the Movie (or every Episode of the Series) is Watched. */
@Composable
fun WatchedBadge(modifier: Modifier = Modifier) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier.size(26.dp).background(Accent, RoundedCornerShape(50)),
    ) {
        Text("✓", style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold), color = Background)
    }
}

/** A thin bar showing how far into a Movie or Episode the household stopped. */
@Composable
fun WatchProgressBar(progress: Progress, modifier: Modifier = Modifier) {
    Box(modifier.height(4.dp).background(OnBackground.copy(alpha = 0.25f), RoundedCornerShape(2.dp))) {
        Box(
            Modifier
                .fillMaxWidth(progress.fraction)
                .fillMaxHeight()
                .background(Accent, RoundedCornerShape(2.dp)),
        )
    }
}

/**
 * The empty-Library message, on Home and in Browse: [heading], then how to fill the Library with
 * [what] ("Movies or Series", "Movies", "Series"). [centered] for a whole empty screen.
 */
@Composable
fun EmptyLibraryMessage(heading: String, what: String, centered: Boolean = false) {
    Column(
        horizontalAlignment = if (centered) Alignment.CenterHorizontally else Alignment.Start,
        verticalArrangement = Arrangement.spacedBy(if (centered) 14.dp else 8.dp),
    ) {
        Text(
            heading,
            style = if (centered) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.headlineSmall,
            color = OnBackground,
        )
        Text(
            "Copy $what into a Media Folder on the Server. They show up here by themselves within a minute.",
            style = MaterialTheme.typography.bodyLarge,
            color = Muted,
            textAlign = if (centered) TextAlign.Center else TextAlign.Start,
        )
    }
}

/** The Episode's thumbnail (the Match's, or a frame from its video), over a tinted panel with its number until it loads. */
@Composable
fun EpisodeThumbnail(episode: Episode) {
    Box(
        Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(SurfaceColor, Accent.copy(alpha = 0.18f)))),
    ) {
        Text(
            "${episode.episode}",
            style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold),
            color = OnBackground.copy(alpha = 0.6f),
            modifier = Modifier.align(Alignment.Center),
        )
    }
    if (episode.thumbnailUrl != null) {
        AsyncImage(
            model = ImageRequest.Builder(LocalPlatformContext.current).data(episode.thumbnailUrl).crossfade(250).build(),
            contentDescription = episode.displayName,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
    }
}
