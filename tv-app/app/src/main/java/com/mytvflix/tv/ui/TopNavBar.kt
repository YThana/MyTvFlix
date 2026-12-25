package com.mytvflix.tv.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** Top-level destinations reachable from the floating frosted-glass top navigation bar. */
enum class NavDestination { Home, Search, Movies, Series, Settings }

/** Actions wired to the top navigation bar across top-level screens. */
class TopNavActions(
    val onHome: () -> Unit,
    val onSearch: () -> Unit,
    val onMovies: () -> Unit,
    val onSeries: () -> Unit,
    val onSettings: () -> Unit,
)

/**
 * Floating frosted-glass top navigation bar for all top-level screens (Home, Search, All Movies,
 * All Series, Settings). Keeping navigation at the top prevents horizontal focus in poster rows,
 * grids, or the Search keyboard from accidentally jumping into a side rail.
 *
 * Layout: MyTvFlix wordmark on the left, frosted-glass pill cluster (Home, Search, Movies, Series)
 * in the center, and optional update pill + Settings / Server pill on the right.
 */
@Composable
fun CinemaTopBar(
    active: NavDestination,
    actions: TopNavActions,
    modifier: Modifier = Modifier,
    serverName: String? = null,
    updateReadyVersion: String? = null,
    onStartUpdate: (() -> Unit)? = null,
    updateButtonModifier: Modifier = Modifier,
    itemModifier: @Composable (NavDestination) -> Modifier = { Modifier },
) {
    val navPillShape = RoundedCornerShape(50)
    val activeRequester = remember(active) { FocusRequester() }
    val modifierFor: @Composable (NavDestination) -> Modifier = { dest ->
        val extra = itemModifier(dest)
        if (dest == active) Modifier.focusRequester(activeRequester).then(extra) else extra
    }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = ScreenEdge)
            .padding(top = 22.dp, bottom = 6.dp)
            .focusProperties {
                onEnter = {
                    if (requestedFocusDirection == FocusDirection.Up || requestedFocusDirection == FocusDirection.Down) {
                        activeRequester.requestFocus()
                    }
                }
            }
            .focusGroup(),
    ) {
        Wordmark(height = 28.dp)
        Spacer(Modifier.weight(1f))

        // Centered frosted-glass navigation capsule.
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier
                .background(GlassSurfaceDense, navPillShape)
                .border(BorderStroke(1.dp, GlassBorder), navPillShape)
                .padding(4.dp),
        ) {
            TopNavTab(
                label = "Home",
                active = active == NavDestination.Home,
                onClick = actions.onHome,
                modifier = modifierFor(NavDestination.Home),
                icon = { HomeNavIcon(it, size = 15.dp) },
            )
            TopNavTab(
                label = "Search",
                active = active == NavDestination.Search,
                onClick = actions.onSearch,
                modifier = modifierFor(NavDestination.Search),
                icon = { SearchIcon(it, size = 15.dp) },
            )
            TopNavTab(
                label = "Movies",
                active = active == NavDestination.Movies,
                onClick = actions.onMovies,
                modifier = modifierFor(NavDestination.Movies),
                icon = { MoviesNavIcon(it, size = 15.dp) },
            )
            TopNavTab(
                label = "Series",
                active = active == NavDestination.Series,
                onClick = actions.onSeries,
                modifier = modifierFor(NavDestination.Series),
                icon = { SeriesNavIcon(it, size = 15.dp) },
            )
        }

        Spacer(Modifier.weight(1f))

        if (updateReadyVersion != null && onStartUpdate != null) {
            TopBarButton(
                text = "Update v$updateReadyVersion",
                onClick = onStartUpdate,
                dotColor = Accent,
                modifier = updateButtonModifier,
            )
        }

        val settingsActive = active == NavDestination.Settings
        val settingsShape = RoundedCornerShape(50)
        Button(
            onClick = actions.onSettings,
            modifier = modifierFor(NavDestination.Settings).height(38.dp),
            shape = ButtonDefaults.shape(settingsShape),
            colors = ButtonDefaults.colors(
                containerColor = if (settingsActive) Accent.copy(alpha = 0.20f) else GlassSurfaceDense,
                contentColor = if (settingsActive) Accent else Soft,
                focusedContainerColor = if (settingsActive) Accent else GlassRaised,
                focusedContentColor = if (settingsActive) Background else OnBackground,
                pressedContainerColor = Accent,
                pressedContentColor = Background,
            ),
            border = ButtonDefaults.border(
                border = Border(
                    BorderStroke(1.dp, if (settingsActive) Accent.copy(alpha = 0.55f) else GlassBorder),
                    shape = settingsShape,
                ),
                focusedBorder = Border(BorderStroke(2.dp, Accent), shape = settingsShape),
            ),
            scale = ButtonDefaults.scale(focusedScale = 1.05f),
            contentPadding = PaddingValues(horizontal = 15.dp, vertical = 0.dp),
        ) {
            if (serverName != null && !settingsActive) {
                Box(Modifier.size(6.dp).background(ConnectedGreen, CircleShape))
                Spacer(Modifier.width(7.dp))
                Text(serverName, style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Medium))
                Spacer(Modifier.width(8.dp))
                SettingsNavIcon(LocalContentColor.current, size = 15.dp)
            } else {
                SettingsNavIcon(LocalContentColor.current, size = 15.dp)
                Spacer(Modifier.width(7.dp))
                Text("Settings", style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Medium))
            }
        }
    }
}

@Composable
private fun TopNavTab(
    label: String,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: @Composable (Color) -> Unit,
) {
    val shape = RoundedCornerShape(50)
    Button(
        onClick = onClick,
        modifier = modifier.height(34.dp),
        shape = ButtonDefaults.shape(shape),
        colors = ButtonDefaults.colors(
            containerColor = if (active) Accent.copy(alpha = 0.20f) else Color.Transparent,
            contentColor = if (active) Accent else Soft,
            focusedContainerColor = Accent,
            focusedContentColor = Background,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ButtonDefaults.border(
            border = if (active) Border(BorderStroke(1.dp, Accent.copy(alpha = 0.45f)), shape = shape) else Border.None,
            focusedBorder = Border(BorderStroke(2.dp, OnBackground.copy(alpha = 0.85f)), shape = shape),
        ),
        scale = ButtonDefaults.scale(focusedScale = 1.04f),
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 0.dp),
    ) {
        icon(LocalContentColor.current)
        Spacer(Modifier.width(7.dp))
        Text(
            label,
            style = MaterialTheme.typography.labelLarge.copy(
                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
            ),
        )
    }
}

@Composable
private fun HomeNavIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2.1f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val roof = Path().apply {
            moveTo(3.5f * u, 11f * u)
            lineTo(12f * u, 3.8f * u)
            lineTo(20.5f * u, 11f * u)
        }
        drawPath(roof, color, style = stroke)
        val body = Path().apply {
            moveTo(5.8f * u, 9.6f * u)
            lineTo(5.8f * u, 19.8f * u)
            lineTo(18.2f * u, 19.8f * u)
            lineTo(18.2f * u, 9.6f * u)
        }
        drawPath(body, color, style = stroke)
        drawRoundRect(
            color,
            Offset(9.8f * u, 13.8f * u),
            Size(4.4f * u, 6f * u),
            CornerRadius(1.2f * u),
            style = stroke,
        )
    }
}

@Composable
private fun MoviesNavIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2.0f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawRoundRect(
            color,
            Offset(3.5f * u, 4.5f * u),
            Size(17f * u, 15f * u),
            CornerRadius(2.5f * u),
            style = stroke,
        )
        drawLine(color, Offset(3.5f * u, 9.5f * u), Offset(20.5f * u, 9.5f * u), strokeWidth = 1.9f * u)
        drawLine(color, Offset(8.5f * u, 4.5f * u), Offset(6.5f * u, 9.5f * u), strokeWidth = 1.9f * u)
        drawLine(color, Offset(13.5f * u, 4.5f * u), Offset(11.5f * u, 9.5f * u), strokeWidth = 1.9f * u)
        drawLine(color, Offset(18.5f * u, 4.5f * u), Offset(16.5f * u, 9.5f * u), strokeWidth = 1.9f * u)
    }
}

@Composable
private fun SeriesNavIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2.0f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawRoundRect(
            color,
            Offset(3f * u, 5f * u),
            Size(18f * u, 12.5f * u),
            CornerRadius(2.5f * u),
            style = stroke,
        )
        drawLine(color, Offset(8.5f * u, 20.5f * u), Offset(15.5f * u, 20.5f * u), strokeWidth = 2.0f * u, cap = StrokeCap.Round)
        drawLine(color, Offset(12f * u, 17.5f * u), Offset(12f * u, 20.5f * u), strokeWidth = 2.0f * u, cap = StrokeCap.Round)
    }
}

@Composable
private fun SettingsNavIcon(color: Color, size: Dp = 16.dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val cx = 12f * u
        val cy = 12f * u
        val stroke = Stroke(width = 2.0f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawCircle(color, radius = 3.2f * u, center = Offset(cx, cy), style = stroke)
        drawCircle(color, radius = 6.6f * u, center = Offset(cx, cy), style = stroke)
        for (i in 0 until 8) {
            val angle = i * PI / 4.0
            val x1 = cx + (6.6f * u * cos(angle)).toFloat()
            val y1 = cy + (6.6f * u * sin(angle)).toFloat()
            val x2 = cx + (9.2f * u * cos(angle)).toFloat()
            val y2 = cy + (9.2f * u * sin(angle)).toFloat()
            drawLine(color, Offset(x1, y1), Offset(x2, y2), strokeWidth = 2.2f * u, cap = StrokeCap.Round)
        }
    }
}
