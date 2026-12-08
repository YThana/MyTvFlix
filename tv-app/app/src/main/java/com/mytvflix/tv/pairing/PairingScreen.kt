package com.mytvflix.tv.pairing

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.ui.CantFindServer
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.SurfaceColor
import com.mytvflix.tv.ui.Wordmark
import com.mytvflix.tv.ui.requestFocusIfShown

/**
 * "Allow this TV on <Server>": shown when the Server only answers approved TVs and hasn't approved
 * this one. The code shown here is also shown on the Server's settings page, next to this TV's name,
 * with Allow; once allowed, the TV App goes on to the Library by itself.
 */
@Composable
fun PairingScreen(viewModel: PairingViewModel, onApproved: (ServerClient) -> Unit, onSwitchServer: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    LaunchedEffect(state) {
        (state as? PairingState.Approved)?.let { onApproved(it.client) }
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 48.dp),
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        Wordmark()
        when (val s = state) {
            PairingState.Asking, is PairingState.Approved ->
                Text("Asking your Server to let this TV watch…", style = MaterialTheme.typography.titleLarge, color = Muted)

            is PairingState.Waiting -> {
                Text("Allow this TV on ${s.serverName}", style = MaterialTheme.typography.headlineMedium, color = OnBackground)
                Text(
                    "On the computer running MyTvFlix, open its settings page (mytvflix open). " +
                        "Under Only approved TVs, check that “${s.tvName}” shows this code, and select Allow:",
                    style = MaterialTheme.typography.titleMedium,
                    color = Muted,
                    modifier = Modifier.widthIn(max = 720.dp),
                )
                PairingCode(s.code)
                Text("Waiting for you to allow it…", style = MaterialTheme.typography.titleMedium, color = Muted)
                Actions(primary = null, onSwitchServer = onSwitchServer)
            }

            is PairingState.Denied -> {
                Text("${s.serverName} didn't allow this TV", style = MaterialTheme.typography.headlineMedium, color = OnBackground)
                Text(
                    "Ask whoever runs MyTvFlix on ${s.serverName} to allow it, then select Try again for a new code.",
                    style = MaterialTheme.typography.titleMedium,
                    color = Muted,
                )
                Actions(primary = "Try again" to viewModel::tryAgain, onSwitchServer = onSwitchServer)
            }

            is PairingState.Busy -> {
                Text("Too many TVs are waiting on ${s.serverName}", style = MaterialTheme.typography.headlineMedium, color = OnBackground)
                Text(
                    "Allow or deny them on its settings page (mytvflix open), or wait 5 minutes, then select Try again.",
                    style = MaterialTheme.typography.titleMedium,
                    color = Muted,
                )
                Actions(primary = "Try again" to viewModel::tryAgain, onSwitchServer = onSwitchServer)
            }

            PairingState.ServerNotFound -> CantFindServer(viewModel::tryAgain, otherAction = "Switch Server" to onSwitchServer)
        }
    }
}

/** [primary] (focused) and Switch Server; with no [primary], Switch Server has focus. */
@Composable
private fun Actions(primary: Pair<String, () -> Unit>?, onSwitchServer: () -> Unit) {
    val first = remember { FocusRequester() }
    LaunchedEffect(primary == null) { first.requestFocusIfShown() }
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        primary?.let { (label, onClick) ->
            PrimaryButton(onClick = onClick, modifier = Modifier.focusRequester(first)) {
                Text(label, style = MaterialTheme.typography.titleSmall)
            }
        }
        SecondaryButton(
            "Switch Server",
            onClick = onSwitchServer,
            modifier = if (primary == null) Modifier.focusRequester(first) else Modifier,
        )
    }
}

/** The 4-digit code, one digit to a tile, big enough to read from the sofa. */
@Composable
private fun PairingCode(code: String) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = "Code $code" },
    ) {
        code.forEach { digit ->
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier.size(width = 72.dp, height = 88.dp).background(SurfaceColor, RoundedCornerShape(14.dp)),
            ) {
                Text("$digit", style = MaterialTheme.typography.displayMedium, color = OnBackground)
            }
        }
    }
}
