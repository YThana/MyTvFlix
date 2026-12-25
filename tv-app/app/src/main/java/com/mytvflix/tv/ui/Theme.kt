package com.mytvflix.tv.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Typography
import androidx.tv.material3.darkColorScheme
import com.mytvflix.tv.R

val Background = Color(0xFF0B0D12)
val SurfaceColor = Color(0xFF141821)
/** Panels and keys that sit on [SurfaceColor], and focused list rows. */
val RaisedColor = Color(0xFF1E2430)
/** Translucent dark-glass surfaces used across cards, rails, drawers and pills. */
val GlassSurface = Color(0xCC151A24)
val GlassSurfaceDense = Color(0xEB131822)
val GlassRaised = Color(0xE0232B3A)
val GlassFill = Color(0x14FFFFFF)
val GlassBorder = Color(0x1EFFFFFF)
val GlassBorderStrong = Color(0x33FFFFFF)
val Accent = Color(0xFFE8A33D)
/** Warm crimson-red accent paired with [Accent] for watch progress bars and active markers. */
val Crimson = Color(0xFFE5484D)
/** Connected / healthy status green for Server connection badges. */
val ConnectedGreen = Color(0xFF3DDC84)
val OnBackground = Color(0xFFF5F6F8)
/** Secondary text on dark panels: between [OnBackground] and [Muted]. */
val Soft = Color(0xFFC9D0D9)
val Muted = Color(0xFF9AA3B2)

/** The warm amber outline every focusable element gets, so focus is easy to see from the sofa. */
val FocusBorder = Border(border = BorderStroke(2.5.dp, Accent))

/**
 * Sora, for the wordmark, page titles and row titles; Inter, for everything read rather than glanced
 * at (descriptions, buttons, settings). Both ship in the app (Latin letters only, so they stay small;
 * other scripts fall back to the TV's own fonts).
 */
val Sora = FontFamily(Font(R.font.sora_semibold, FontWeight.SemiBold), Font(R.font.sora_bold, FontWeight.Bold))
val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_semibold, FontWeight.Bold),
)

/** One type scale for 10-foot viewing: Sora for display, headline and large titles; Inter for the rest. */
private val MyTvFlixTypography = Typography().let { t ->
    fun TextStyle.sora(weight: FontWeight = FontWeight.Bold) = copy(fontFamily = Sora, fontWeight = weight)
    fun TextStyle.inter() = copy(fontFamily = Inter)
    Typography(
        displayLarge = t.displayLarge.sora(),
        displayMedium = t.displayMedium.sora().copy(letterSpacing = (-1).sp),
        displaySmall = t.displaySmall.sora().copy(letterSpacing = (-0.5).sp),
        headlineLarge = t.headlineLarge.sora(),
        headlineMedium = t.headlineMedium.sora(),
        headlineSmall = t.headlineSmall.sora(),
        titleLarge = t.titleLarge.sora(FontWeight.SemiBold),
        titleMedium = t.titleMedium.inter(),
        titleSmall = t.titleSmall.inter(),
        bodyLarge = t.bodyLarge.inter(),
        bodyMedium = t.bodyMedium.inter(),
        bodySmall = t.bodySmall.inter(),
        labelLarge = t.labelLarge.inter(),
        labelMedium = t.labelMedium.inter(),
        labelSmall = t.labelSmall.inter(),
    )
}

/** Row titles on Home and section titles ("Continue Watching", "Season 2"). */
val RowTitleStyle = TextStyle(fontFamily = Sora, fontWeight = FontWeight.SemiBold, fontSize = 20.sp, lineHeight = 26.sp)

/** Small capitals over a page's title ("NEW IN YOUR LIBRARY", "MOVIE"). */
val EyebrowStyle = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, letterSpacing = 1.5.sp)

@Composable
fun MyTvFlixTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Accent,
            onPrimary = Background,
            background = Background,
            onBackground = OnBackground,
            surface = SurfaceColor,
            onSurface = OnBackground,
            onSurfaceVariant = Muted,
        ),
        typography = MyTvFlixTypography,
        content = content,
    )
}
