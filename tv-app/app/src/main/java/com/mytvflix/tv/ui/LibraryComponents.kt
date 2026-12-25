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
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.max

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
 * Subtle warm cinema radial glow over the deep charcoal background, used on non-backdrop screens
 * (Search, Browse, Settings, Pairing, Empty Library) so the entire app shares one dark-cinema atmosphere.
 */
@Composable
fun CinemaAmbientBackground(
    modifier: Modifier = Modifier,
    glowCenter: Offset = Offset(0.85f, 0.08f),
    glowAlpha: Float = 0.10f,
) {
    Box(modifier.fillMaxSize().background(Background)) {
        Canvas(Modifier.fillMaxSize()) {
            val center = Offset(size.width * glowCenter.x, size.height * glowCenter.y)
            val radius = max(size.width, size.height) * 0.72f
            drawRect(
                Brush.radialGradient(
                    colors = listOf(Accent.copy(alpha = glowAlpha), Color.Transparent),
                    center = center,
                    radius = radius,
                ),
            )
        }
    }
}

/**
 * A Title's background image filling the screen, faded into the deep charcoal cinema background on
 * the left (where the text sits) and at the bottom (where rows or episodes sit), so text stays
 * effortlessly readable over any still frame.
 *
 * Drawn once into its own layer and reused while focus moves and rows scroll.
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
                    0.34f to Background.copy(alpha = 0.90f),
                    0.66f to Background.copy(alpha = 0.25f),
                    1f to Background.copy(alpha = 0.06f),
                ),
            ),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(
                    0f to Background.copy(alpha = 0.48f),
                    0.22f to Color.Transparent,
                    0.56f to Background.copy(alpha = 0.22f),
                    0.82f to Background.copy(alpha = 0.88f),
                    1f to Background,
                ),
            ),
        )
    }
}

/** "2026 · ★ 7.4 · 2 h 22 min", leaving out what is unknown. */
fun metaLine(year: Int?, info: TitleInfo): String = listOfNotNull(
    year?.toString(),
    info.rating?.takeIf { it > 0 }?.let { "★ " + String.format(Locale.ROOT, "%.1f", it) },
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

/** "18 min left" or "1 h 12 min left" from a Watch Progress, or null if duration is unknown. */
fun remainingTimeLabel(progress: Progress): String? {
    val leftSeconds = (progress.durationSeconds - progress.positionSeconds).coerceAtLeast(0.0)
    if (progress.durationSeconds <= 0) return null
    val minutes = max(1, ceil(leftSeconds / 60.0).toInt())
    return "${runningTime(minutes)} left"
}

/** "14:20 / 35:00" formatted from [progress]. */
fun progressTimestampLabel(progress: Progress): String =
    "${formatClock(progress.positionSeconds)} / ${formatClock(progress.durationSeconds)}"

fun formatClock(seconds: Double): String {
    val total = seconds.toLong().coerceAtLeast(0L)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) String.format(Locale.ROOT, "%d:%02d:%02d", h, m, s)
    else String.format(Locale.ROOT, "%02d:%02d", m, s)
}

/** Small frosted-glass metadata badge pill (e.g. "2010", "★ 6.8", "35 min", "Sci-Fi · Drama"). */
@Composable
fun GlassMetaPill(text: String, modifier: Modifier = Modifier, textColor: Color = Soft, accentStar: Boolean = false) {
    val shape = RoundedCornerShape(8.dp)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        modifier = modifier
            .background(GlassSurface, shape)
            .border(BorderStroke(1.dp, GlassBorder), shape)
            .padding(horizontal = 10.dp, vertical = 4.dp),
    ) {
        if (accentStar) {
            Text("★", style = MaterialTheme.typography.labelLarge, color = Accent)
        }
        Text(text, style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Medium), color = textColor)
    }
}

/** Small tinted status badge ("In Progress", "✓ Watched", "Connected"). */
@Composable
fun StatusBadge(
    text: String,
    accent: Color,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(50)
    Text(
        text,
        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
        color = accent,
        modifier = modifier
            .background(accent.copy(alpha = 0.14f), shape)
            .border(BorderStroke(1.dp, accent.copy(alpha = 0.42f)), shape)
            .padding(horizontal = 12.dp, vertical = 4.dp),
    )
}

/** The Title's poster beside its details on the Movie page (2:3, frosted border, not focusable). */
@Composable
fun DetailPoster(url: String, title: String) {
    val shape = RoundedCornerShape(14.dp)
    AsyncImage(
        model = ImageRequest.Builder(LocalPlatformContext.current).data(url).crossfade(250).build(),
        contentDescription = title,
        contentScale = ContentScale.Crop,
        modifier = Modifier
            .size(width = 160.dp, height = 240.dp)
            .clip(shape)
            .background(SurfaceColor, shape)
            .border(BorderStroke(1.dp, GlassBorderStrong), shape),
    )
}

/** Genres as frosted dark-glass pill chips. */
@Composable
fun GenreTags(genres: List<String>, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(50)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = modifier) {
        genres.take(4).forEach { genre ->
            Text(
                genre,
                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Medium),
                color = Soft,
                modifier = Modifier
                    .background(GlassSurface, shape)
                    .border(BorderStroke(1.dp, GlassBorder), shape)
                    .padding(horizontal = 13.dp, vertical = 5.dp),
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
 * The page's main action (Play / Resume / Update): warm amber pill with dark text that brightens
 * and scales smoothly with a crisp outer ring when focused, matching the Sleek Dark Cinema look.
 */
@Composable
fun PrimaryButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) {
    val shape = RoundedCornerShape(50)
    Button(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = Accent.copy(alpha = 0.90f),
            contentColor = Background,
            focusedContainerColor = Accent,
            focusedContentColor = Background,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
            disabledContainerColor = Accent.copy(alpha = 0.35f),
            disabledContentColor = Background.copy(alpha = 0.7f),
        ),
        border = ButtonDefaults.border(
            focusedBorder = Border(BorderStroke(2.5.dp, OnBackground.copy(alpha = 0.85f)), shape = shape),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.06f),
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 11.dp),
        content = content,
    )
}

/** A secondary action next to [PrimaryButton]: frosted dark-glass pill with amber focus ring. */
@Composable
fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leadingIcon: (@Composable (Color) -> Unit)? = null,
) {
    val shape = RoundedCornerShape(50)
    Button(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = GlassSurface,
            contentColor = OnBackground,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
            disabledContainerColor = GlassSurface.copy(alpha = 0.5f),
            disabledContentColor = Muted,
        ),
        border = ButtonDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorderStrong), shape = shape),
            focusedBorder = Border(BorderStroke(2.5.dp, Accent), shape = shape),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.06f),
        contentPadding = PaddingValues(horizontal = 22.dp, vertical = 11.dp),
    ) {
        leadingIcon?.let {
            it(LocalContentColor.current)
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Medium))
    }
}

/**
 * A compact frosted-glass button for header status pills (Update ready, Server name, Check for updates).
 */
@Composable
fun TopBarButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    dotColor: Color? = null,
    icon: (@Composable (Color) -> Unit)? = null,
) {
    val shape = RoundedCornerShape(50)
    Button(
        onClick = onClick,
        modifier = modifier,
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = GlassSurface,
            contentColor = Soft,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = Border(BorderStroke(2.dp, Accent), shape = shape),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.05f),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
    ) {
        dotColor?.let {
            Box(Modifier.size(7.dp).background(it, CircleShape))
            Spacer(Modifier.width(8.dp))
        }
        icon?.let {
            it(LocalContentColor.current)
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Medium))
    }
}

/** A magnifying glass, drawn in outline. */
@Composable
fun SearchIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2.2f * u, cap = StrokeCap.Round)
        drawCircle(color, radius = 6.8f * u, center = Offset(10.8f * u, 10.8f * u), style = stroke)
        drawLine(color, Offset(15.8f * u, 15.8f * u), Offset(20.5f * u, 20.5f * u), strokeWidth = 2.2f * u, cap = StrokeCap.Round)
    }
}

/** A server tower icon, drawn in outline, for header pills and server cards. */
@Composable
fun ServerIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 1.9f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawRoundRect(color, Offset(4f * u, 3.5f * u), Size(16f * u, 7f * u), CornerRadius(2f * u), style = stroke)
        drawRoundRect(color, Offset(4f * u, 13.5f * u), Size(16f * u, 7f * u), CornerRadius(2f * u), style = stroke)
        drawCircle(color, radius = 1.1f * u, center = Offset(8f * u, 7f * u))
        drawCircle(color, radius = 1.1f * u, center = Offset(8f * u, 17f * u))
        drawLine(color, Offset(12f * u, 7f * u), Offset(16.5f * u, 7f * u), strokeWidth = 1.8f * u, cap = StrokeCap.Round)
        drawLine(color, Offset(12f * u, 17f * u), Offset(16.5f * u, 17f * u), strokeWidth = 1.8f * u, cap = StrokeCap.Round)
    }
}

/** A circular refresh arrow icon for "Search again". */
@Composable
fun RefreshIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2.0f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawArc(color, startAngle = -35f, sweepAngle = 295f, useCenter = false, topLeft = Offset(4f * u, 4f * u), size = Size(16f * u, 16f * u), style = stroke)
        val arrow = Path().apply {
            moveTo(15.5f * u, 3.5f * u)
            lineTo(19.5f * u, 6.2f * u)
            lineTo(16.2f * u, 9.2f * u)
        }
        drawPath(arrow, color, style = stroke)
    }
}

/** A subtle edit / pencil-in-box icon for "Type address". */
@Composable
fun EditIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 1.9f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawRoundRect(color, Offset(3.5f * u, 5f * u), Size(15.5f * u, 15.5f * u), CornerRadius(2.5f * u), style = stroke)
        drawLine(color, Offset(10.5f * u, 13.5f * u), Offset(20.5f * u, 3.5f * u), strokeWidth = 2.0f * u, cap = StrokeCap.Round)
    }
}

/** A small four-point sparkle icon for the intro/credits detection status pill. */
@Composable
fun SparkleIcon(color: Color, size: Dp = 14.dp) {
    Canvas(Modifier.size(size)) {
        val cx = this.size.width / 2f
        val cy = this.size.height / 2f
        val r = this.size.width * 0.46f
        val inner = r * 0.28f
        val star = Path().apply {
            moveTo(cx, cy - r)
            lineTo(cx + inner, cy - inner)
            lineTo(cx + r, cy)
            lineTo(cx + inner, cy + inner)
            lineTo(cx, cy + r)
            lineTo(cx - inner, cy + inner)
            lineTo(cx - r, cy)
            lineTo(cx - inner, cy - inner)
            close()
        }
        drawPath(star, color)
    }
}

/** Play icon and label, for [PrimaryButton]. */
@Composable
fun RowScope.PlayLabel(text: String = "Play") {
    PlayIcon(color = LocalContentColor.current, size = 14.dp)
    Spacer(Modifier.width(10.dp))
    Text(text, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
}

/** A placeholder block that gently pulses while the real content loads. */
@Composable
fun SkeletonBlock(modifier: Modifier = Modifier, shape: RoundedCornerShape = RoundedCornerShape(10.dp)) {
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
    StatusBadge("✓ Watched", accent = Accent, modifier = modifier)
}

/** A small round tick in a poster's corner: the Movie (or every Episode of the Series) is Watched. */
@Composable
fun WatchedBadge(modifier: Modifier = Modifier) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(24.dp)
            .background(Accent, CircleShape),
    ) {
        Text("✓", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold, fontSize = 13.sp), color = Background)
    }
}

/** A thin cinema progress bar (crimson-to-amber gradient) showing Watch Progress. */
@Composable
fun WatchProgressBar(progress: Progress, modifier: Modifier = Modifier, height: Dp = 4.dp) {
    val shape = RoundedCornerShape(50)
    Box(modifier.height(height).clip(shape).background(OnBackground.copy(alpha = 0.22f))) {
        Box(
            Modifier
                .fillMaxWidth(progress.fraction)
                .fillMaxHeight()
                .background(Brush.horizontalGradient(listOf(Crimson, Accent)), shape),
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
            color = OnBackground.copy(alpha = 0.55f),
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
