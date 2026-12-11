package com.mytvflix.tv.discovery

import android.content.ActivityNotFoundException
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.ListItem
import androidx.tv.material3.ListItemDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.R
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.ui.CantFindServer
import com.mytvflix.tv.ui.CenteredLogo
import com.mytvflix.tv.ui.FocusBorder
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.RaisedColor
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.SurfaceColor
import com.mytvflix.tv.ui.Wordmark
import com.mytvflix.tv.update.TvAppUpdateState
import com.mytvflix.tv.update.UpdateActions
import com.mytvflix.tv.update.UpdateBanner
import com.mytvflix.tv.update.rememberInstallSettingsOpener

/**
 * Finds the Server: a short search, then the Server Picker ("Which Server?") or the Server Not Found
 * screen. With [switching], it is the TV App's settings page for switching Server and checking for updates.
 */
@Composable
fun FindServerScreen(
    viewModel: FindServerViewModel,
    switching: Boolean,
    onConnected: (ServerClient) -> Unit,
    onTypeAddress: () -> Unit,
    appVersion: String? = null,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val updateState by viewModel.updateState.collectAsStateWithLifecycle()
    val checkingUpdates by viewModel.checkingUpdates.collectAsStateWithLifecycle()
    val updateCheckMessage by viewModel.updateCheckMessage.collectAsStateWithLifecycle()
    val confirmUpdate by viewModel.confirmUpdate.collectAsStateWithLifecycle()
    val context = LocalContext.current

    val openInstallSettings = rememberInstallSettingsOpener(
        onPermissionReturned = viewModel::onInstallPermissionReturned,
        onSettingsUnavailable = viewModel::onSettingsUnavailable,
    )
    val updateActions = UpdateActions(
        onStartUpdate = viewModel::startUpdate,
        onOpenSettings = openInstallSettings,
        onCancel = viewModel::cancelUpdate,
    )

    LaunchedEffect(confirmUpdate) {
        val intent = confirmUpdate ?: return@LaunchedEffect
        try {
            context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            viewModel.onConfirmUpdateUnavailable()
        }
        viewModel.onConfirmUpdateHandled()
    }

    LaunchedEffect(state) {
        (state as? FindServerState.Connected)?.let { onConnected(it.client) }
    }

    val s = state
    // While it looks, the logo stays in the middle of the screen, where the launch animation leaves it.
    if (!switching && (s == FindServerState.Searching || s is FindServerState.Connected)) {
        CenteredLogo(hint = "Looking for your Server on the Wi-Fi…")
        return
    }
    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 48.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Wordmark()
            if (switching && viewModel.canCheckUpdates) {
                Spacer(Modifier.weight(1f))
                UpdatesTopRight(
                    appVersion = appVersion,
                    updateState = updateState,
                    checking = checkingUpdates,
                    checkMessage = updateCheckMessage,
                    onCheckNow = viewModel::checkForUpdates,
                )
            }
        }
        if (switching) {
            Text("Settings", style = MaterialTheme.typography.displaySmall, color = OnBackground)
            if (viewModel.canCheckUpdates) {
                UpdateBanner(updateState, updateActions)
            }
        }
        when (s) {
            FindServerState.Searching, is FindServerState.Connected ->
                Text("Looking for your Server on the Wi-Fi…", style = MaterialTheme.typography.titleLarge, color = Muted)

            is FindServerState.ChooseServer -> ServerPicker(s, switching, viewModel::choose, viewModel::tryAgain, onTypeAddress)
            FindServerState.ServerNotFound -> CantFindServer(viewModel::tryAgain, otherAction = "Type address" to onTypeAddress)
        }
        if (switching) {
            Spacer(Modifier.weight(1f))
            TmdbNotice()
        }
    }
}

/** Version number (or latest check status) and Check for updates button at the top right of Settings. */
@Composable
private fun UpdatesTopRight(
    appVersion: String?,
    updateState: TvAppUpdateState,
    checking: Boolean,
    checkMessage: String?,
    onCheckNow: () -> Unit,
) {
    val activeInstall = updateState is TvAppUpdateState.NeedsPermission ||
        updateState is TvAppUpdateState.Downloading ||
        updateState is TvAppUpdateState.Installing
    Row(
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val statusText = when {
            checkMessage != null -> checkMessage
            appVersion != null -> "v$appVersion"
            else -> null
        }
        statusText?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = Muted)
        }
        if (!activeInstall) {
            SecondaryButton(
                text = if (checking) "Checking…" else "Check for updates",
                onClick = onCheckNow,
                enabled = !checking,
            )
        }
    }
}

/** The attribution TMDB's terms ask for, wherever its details and Artwork are used: its logo and notice. */
@Composable
private fun TmdbNotice() {
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Image(painterResource(R.drawable.tmdb_logo), contentDescription = "TMDB", modifier = Modifier.height(14.dp))
        Text(
            "This product uses the TMDB API but is not endorsed or certified by TMDB.",
            style = MaterialTheme.typography.bodySmall,
            color = Muted,
        )
    }
}

@Composable
private fun ServerPicker(
    state: FindServerState.ChooseServer,
    switching: Boolean,
    onChoose: (DiscoveredServer) -> Unit,
    onSearchAgain: () -> Unit,
    onTypeAddress: () -> Unit,
) {
    val firstFocus = remember { FocusRequester() }
    LaunchedEffect(state.servers) { firstFocus.requestFocus() }

    Text(
        if (switching) "Switch Server: choose which Server's Library to watch." else "Which Server?",
        style = if (switching) MaterialTheme.typography.titleMedium else MaterialTheme.typography.headlineMedium,
        color = if (switching) Muted else OnBackground,
    )
    if (state.servers.isEmpty()) {
        Text("No Servers found on the Wi-Fi.", style = MaterialTheme.typography.titleMedium, color = Muted)
    }
    LazyColumn(
        contentPadding = PaddingValues(vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.width(720.dp).heightIn(max = 220.dp),
    ) {
        itemsIndexed(state.servers, key = { _, s -> s.id ?: s.address }) { index, server ->
            val current = server.id != null && server.id == state.currentId
            val connecting = state.connectingTo == server
            ListItem(
                selected = current,
                onClick = { onChoose(server) },
                headlineContent = { Text(server.name, maxLines = 1) },
                supportingContent = {
                    Text(
                        when {
                            connecting -> "Connecting…"
                            current -> "Current Server · ${server.address.removePrefix("http://")}"
                            else -> server.address.removePrefix("http://")
                        },
                        maxLines = 1,
                    )
                },
                colors = ListItemDefaults.colors(
                    containerColor = SurfaceColor,
                    contentColor = OnBackground,
                    selectedContainerColor = SurfaceColor,
                    selectedContentColor = OnBackground,
                    focusedContainerColor = RaisedColor,
                    focusedContentColor = OnBackground,
                ),
                shape = ListItemDefaults.shape(RoundedCornerShape(16.dp)),
                scale = ListItemDefaults.scale(focusedScale = 1.02f),
                border = ListItemDefaults.border(focusedBorder = FocusBorder),
                modifier = if (index == 0) Modifier.focusRequester(firstFocus) else Modifier,
            )
        }
    }
    state.error?.let {
        Text(it, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        val searchAgain = if (state.servers.isEmpty()) Modifier.focusRequester(firstFocus) else Modifier
        SecondaryButton("Search again", onClick = onSearchAgain, modifier = searchAgain)
        SecondaryButton("Type address", onClick = onTypeAddress)
    }
}
