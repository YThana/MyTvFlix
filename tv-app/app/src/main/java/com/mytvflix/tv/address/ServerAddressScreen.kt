package com.mytvflix.tv.address

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.GlassBorder
import com.mytvflix.tv.ui.GlassSurface
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.Inter
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.Wordmark
import com.mytvflix.tv.ui.SurfaceColor

/** Asks for the Server's address, typed with the remote and the on-screen keyboard. */
@Composable
fun ServerAddressScreen(viewModel: ServerAddressViewModel, onConnected: (ServerClient) -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val fieldFocus = remember { FocusRequester() }
    var fieldFocused by remember { mutableStateOf(false) }

    LaunchedEffect(state.connectedTo) {
        state.connectedTo?.let {
            viewModel.onConnectedHandled()
            onConnected(it)
        }
    }
    LaunchedEffect(Unit) { fieldFocus.requestFocus() }

    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground()
        Column(
            modifier = Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 64.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            Wordmark()
            Text("Type address", style = MaterialTheme.typography.headlineMedium, color = OnBackground)
            Text(
                "Type your Server's address. The Server prints it when it starts, for example 192.168.1.8:8801.",
                style = MaterialTheme.typography.titleMedium,
                color = Muted,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(24.dp), verticalAlignment = Alignment.CenterVertically) {
                BasicTextField(
                    value = state.address,
                    onValueChange = viewModel::onAddressChange,
                    singleLine = true,
                    enabled = !state.connecting,
                    textStyle = TextStyle(color = OnBackground, fontSize = 26.sp, fontFamily = Inter),
                    cursorBrush = SolidColor(Accent),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { viewModel.connect() }),
                    modifier = Modifier
                        .width(560.dp)
                        .focusRequester(fieldFocus)
                        .onFocusChanged { fieldFocused = it.isFocused }
                        .background(GlassSurface, RoundedCornerShape(16.dp))
                        .border(
                            width = if (fieldFocused) 2.5.dp else 1.dp,
                            color = if (fieldFocused) Accent else GlassBorder,
                            shape = RoundedCornerShape(16.dp),
                        )
                        .padding(horizontal = 20.dp, vertical = 16.dp),
                )
                PrimaryButton(onClick = viewModel::connect, enabled = !state.connecting) {
                    Text(if (state.connecting) "Connecting…" else "Connect", style = MaterialTheme.typography.titleSmall)
                }
            }
            state.error?.let {
                Text(it, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error)
            }
        }
    }
}
