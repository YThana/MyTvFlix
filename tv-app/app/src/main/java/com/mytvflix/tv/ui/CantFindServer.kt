package com.mytvflix.tv.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.player.SERVER_LOST_MESSAGE

/**
 * "Can't find your Server: check that the computer is on and connected to Wi-Fi" with **Try again**
 * focused: shown at start-up when no Server is found, and when the Server goes away during playback.
 * [otherAction] adds a second button (such as Type address); [checking] shows that Try again is running.
 */
@Composable
fun CantFindServer(
    onTryAgain: () -> Unit,
    checking: Boolean = false,
    otherAction: Pair<String, () -> Unit>? = null,
) {
    ServerProblem(
        heading = SERVER_LOST_MESSAGE,
        message = if (checking) "Looking for your Server…" else "The Server must be running, on the same Wi-Fi as this TV.",
        onTryAgain = onTryAgain,
        otherAction = otherAction,
    )
}

/** A Server problem: the no-Wi-Fi sign, [heading], [message], then Try again (focused) and [otherAction]. */
@Composable
fun ServerProblem(heading: String, message: String, onTryAgain: () -> Unit, otherAction: Pair<String, () -> Unit>?) {
    val tryAgain = remember { FocusRequester() }
    LaunchedEffect(Unit) { tryAgain.requestFocusIfShown() }
    Column(verticalArrangement = Arrangement.spacedBy(20.dp), modifier = Modifier.widthIn(max = 720.dp)) {
        NoWifiIcon(40.dp)
        Text(heading, style = MaterialTheme.typography.headlineMedium, color = OnBackground)
        Text(message, style = MaterialTheme.typography.titleMedium, color = Muted)
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            PrimaryButton(onClick = onTryAgain, modifier = Modifier.focusRequester(tryAgain)) {
                Text("Try again", style = MaterialTheme.typography.titleSmall)
            }
            otherAction?.let { (label, onClick) -> SecondaryButton(label, onClick = onClick) }
        }
    }
}

/** Wi-Fi waves with a line through them, drawn in outline. */
@Composable
private fun NoWifiIcon(size: Dp) {
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 24f
        val stroke = Stroke(width = 2f * u, cap = StrokeCap.Round)
        listOf(10f to 15f, 6.5f to 11.5f, 3f to 8f).forEach { (r, cy) ->
            drawArc(Muted, 225f, 90f, false, Offset(12 * u - r * 1.4f * u, cy * u), Size(r * 2.8f * u, r * 2.8f * u), style = stroke)
        }
        drawLine(Muted, Offset(3 * u, 3 * u), Offset(21 * u, 21 * u), strokeWidth = 2f * u, cap = StrokeCap.Round)
    }
}
