package com.mytvflix.tv.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text

/** The mark's size in the centred logo (launch animation, Looking for your Server). */
private val LockupMark = 88.dp
private val LockupGap = 24.dp
private val LockupText = 64.sp

/** How long the launch animation lasts in all, in milliseconds. */
const val LAUNCH_ANIMATION_MS = 1200

/**
 * The logo in the middle of the screen, as the launch animation ends: shown while the TV App looks
 * for its Server, with [hint] underneath, so the animation hands over to it without a jump.
 */
@Composable
fun CenteredLogo(hint: String?, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            LogoMark(LockupMark)
            Box(Modifier.width(LockupGap))
            WordmarkText(LockupText)
        }
        if (hint != null) {
            Text(
                hint,
                style = MaterialTheme.typography.titleMedium,
                color = Muted,
                textAlign = TextAlign.Center,
                modifier = Modifier.offset(y = 96.dp),
            )
        }
    }
}

/**
 * The launch animation, over the first screen while the TV App finds its Server (that starts at once,
 * underneath, so the animation never makes the app slower):
 *
 * - 0 ms: the mark alone, where Android's own splash screen left it.
 * - 0–450 ms: it grows a little with a soft glow; the play button fills in, then the stand.
 * - 450–850 ms: it moves aside as the name slides in beside it, and the glow settles.
 * - 850–1200 ms: the whole thing fades into the screen underneath (Home, Which Server?, or the same
 *   logo with "Looking for your Server…" when the Server is still not found).
 *
 * Only transforms and alpha change from frame to frame, which the TV's graphics chip does cheaply.
 * Any key skips it ([onDone] at once).
 */
@Composable
fun LaunchOverlay(onDone: () -> Unit) {
    val time = remember { Animatable(0f) }
    val focus = remember { FocusRequester() }
    var rowWidth by remember { mutableIntStateOf(0) }
    var markWidth by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        focus.requestFocusIfShown()
        time.animateTo(LAUNCH_ANIMATION_MS.toFloat(), tween(LAUNCH_ANIMATION_MS, easing = LinearEasing))
        onDone()
    }
    // Progress (0..1) through [from, to] ms, eased.
    fun phase(from: Float, to: Float) = EaseOut.transform(((time.value - from) / (to - from)).coerceIn(0f, 1f))

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .graphicsLayer { alpha = 1f - phase(850f, 1200f) }
            .background(Background)
            .focusRequester(focus)
            .focusable(),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.onSizeChanged { rowWidth = it.width }) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .onSizeChanged { markWidth = it.width }
                    .graphicsLayer {
                        // Starts centred on the screen (as the splash screen left it), ends beside the name.
                        val slide = phase(450f, 850f)
                        translationX = (rowWidth - markWidth) / 2f * (1f - slide)
                        val grow = phase(0f, 450f)
                        val s = lerp(lerp(1.36f, 1.5f, grow), 1f, slide)
                        scaleX = s
                        scaleY = s
                    },
            ) {
                Box(
                    Modifier
                        .size(LockupMark * 2.2f)
                        .graphicsLayer { alpha = 0.45f * phase(0f, 450f) * (1f - 0.6f * phase(450f, 850f)) }
                        .background(Brush.radialGradient(listOf(Accent.copy(alpha = 0.55f), Accent.copy(alpha = 0f))), CircleShape),
                )
                LogoMark(LockupMark, playAlpha = 0.35f + 0.65f * phase(0f, 300f), standAlpha = phase(200f, 450f))
            }
            Box(Modifier.width(LockupGap))
            WordmarkText(
                LockupText,
                modifier = Modifier.graphicsLayer {
                    val p = phase(450f, 850f)
                    alpha = p
                    translationX = -24.dp.toPx() * (1f - p)
                },
            )
        }
    }
}

private val EaseOut = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
