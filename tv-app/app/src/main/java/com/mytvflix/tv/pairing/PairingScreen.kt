package com.mytvflix.tv.pairing

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.CantFindServer
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.GlassBorder
import com.mytvflix.tv.ui.GlassBorderStrong
import com.mytvflix.tv.ui.GlassRaised
import com.mytvflix.tv.ui.GlassSurface
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.Wordmark
import com.mytvflix.tv.ui.requestFocusIfShown

/**
 * "Allow this TV on <Server>": shown when the Server only answers approved TVs and hasn't approved
 * this one. Displays the 4-digit pairing code in elevated dark-glass digit tiles.
 */
@Composable
fun PairingScreen(viewModel: PairingViewModel, onApproved: (ServerClient) -> Unit, onSwitchServer: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    LaunchedEffect(state) {
        (state as? PairingState.Approved)?.let { onApproved(it.client) }
    }

    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground()
        Column(
            modifier = Modifier.fillMaxSize().padding(horizontal = 88.dp, vertical = 44.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            Wordmark()
            when (val s = state) {
                PairingState.Asking, is PairingState.Approved ->
                    Text("Asking your Server to let this TV watch…", style = MaterialTheme.typography.titleLarge, color = Muted)

                is PairingState.Waiting -> {
                    val cardShape = RoundedCornerShape(20.dp)
                    Column(
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                        modifier = Modifier
                            .widthIn(max = 740.dp)
                            .background(GlassSurface, cardShape)
                            .border(BorderStroke(1.dp, GlassBorder), cardShape)
                            .padding(28.dp),
                    ) {
                        Text("APPROVED TV ACCESS", style = EyebrowStyle, color = Accent)
                        Text("Allow this TV on ${s.serverName}", style = MaterialTheme.typography.headlineMedium, color = OnBackground)
                        Text(
                            "On the computer running MyTvFlix, open its settings page (mytvflix open). " +
                                "Under Only approved TVs, check that “${s.tvName}” shows this code, and select Allow:",
                            style = MaterialTheme.typography.bodyLarge,
                            color = Soft,
                        )
                        PairingCode(s.code)
                        Text("Waiting for you to allow it…", style = MaterialTheme.typography.titleSmall, color = Muted)
                    }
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
}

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

/** The 4-digit code in elevated frosted-glass digit tiles, big enough to read from the sofa. */
@Composable
private fun PairingCode(code: String) {
    val tileShape = RoundedCornerShape(14.dp)
    Row(
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = "Code $code" },
    ) {
        code.forEach { digit ->
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(width = 76.dp, height = 92.dp)
                    .background(GlassRaised, tileShape)
                    .border(BorderStroke(1.dp, GlassBorderStrong), tileShape),
            ) {
                Text("$digit", style = MaterialTheme.typography.displayMedium, color = OnBackground)
            }
        }
    }
}
