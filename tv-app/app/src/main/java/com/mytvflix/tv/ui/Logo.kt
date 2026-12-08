package com.mytvflix.tv.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text

/**
 * The MyTvFlix mark: an amber screen with a play button cut out of it, on a small stand. Three plain
 * shapes on a 120-unit grid (the same as the launcher icon, banner and settings page), so it is cheap
 * to draw and to animate: [playAlpha] and [standAlpha] let the launch animation build it up.
 */
@Composable
fun LogoMark(size: Dp, modifier: Modifier = Modifier, playAlpha: Float = 1f, standAlpha: Float = 1f) {
    Canvas(modifier.size(size)) {
        val u = this.size.width / 120f
        drawRoundRect(Accent, Offset(8 * u, 16 * u), Size(104 * u, 72 * u), CornerRadius(18 * u))
        drawPath(
            Path().apply {
                moveTo(50 * u, 37 * u)
                lineTo(50 * u, 67 * u)
                lineTo(76 * u, 52 * u)
                close()
            },
            Background,
            alpha = playAlpha,
        )
        drawRoundRect(Accent, Offset(40 * u, 98 * u), Size(40 * u, 8 * u), CornerRadius(4 * u), alpha = standAlpha)
    }
}

/** "MyTv" in white and "Flix" in amber, in Sora Bold. */
@Composable
fun WordmarkText(fontSize: TextUnit, modifier: Modifier = Modifier, color: Color = OnBackground) {
    Text(
        buildAnnotatedString {
            withStyle(SpanStyle(color = color)) { append("MyTv") }
            withStyle(SpanStyle(color = Accent)) { append("Flix") }
        },
        style = TextStyle(fontFamily = Sora, fontWeight = FontWeight.Bold, fontSize = fontSize, letterSpacing = fontSize * -0.03f),
        modifier = modifier,
    )
}

/** The logo: the mark beside the name. [height] is the mark's size; the name is sized to match. */
@Composable
fun Wordmark(modifier: Modifier = Modifier, height: Dp = 28.dp) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(height * 0.28f),
        modifier = modifier.semantics(mergeDescendants = true) { contentDescription = "MyTvFlix" },
    ) {
        LogoMark(height)
        WordmarkText((height.value * 0.72f).sp)
    }
}
