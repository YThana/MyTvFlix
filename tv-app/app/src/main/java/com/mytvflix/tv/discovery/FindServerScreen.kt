package com.mytvflix.tv.discovery

import android.content.ActivityNotFoundException
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import com.mytvflix.tv.R
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.CantFindServer
import com.mytvflix.tv.ui.CenteredLogo
import com.mytvflix.tv.ui.CinemaAmbientBackground
import com.mytvflix.tv.ui.CinemaTopBar
import com.mytvflix.tv.ui.ConnectedGreen
import com.mytvflix.tv.ui.EditIcon
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.FocusBorder
import com.mytvflix.tv.ui.GlassBorder
import com.mytvflix.tv.ui.GlassFill
import com.mytvflix.tv.ui.GlassRaised
import com.mytvflix.tv.ui.GlassSurface
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.NavDestination
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.RefreshIcon
import com.mytvflix.tv.ui.ScreenEdge
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.ServerIcon
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.StatusBadge
import com.mytvflix.tv.ui.TopNavActions
import com.mytvflix.tv.ui.Wordmark
import com.mytvflix.tv.update.TvAppUpdateState
import com.mytvflix.tv.update.UpdateActions
import com.mytvflix.tv.update.UpdateBanner
import com.mytvflix.tv.update.rememberInstallSettingsOpener

/**
 * Finds the Server on start-up ([switching] = false), or renders the Sleek Dark Cinema Settings
 * screen ([switching] = true) with the floating top navigation bar, version & Check for updates,
 * inline amber Update banner, Servers on Wi-Fi glass cards, This TV info card, and TMDB footer.
 */
@Composable
fun FindServerScreen(
    viewModel: FindServerViewModel,
    switching: Boolean,
    onConnected: (ServerClient) -> Unit,
    onTypeAddress: () -> Unit,
    appVersion: String? = null,
    deviceName: String? = null,
    navActions: TopNavActions? = null,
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
    if (!switching && (s == FindServerState.Searching || s is FindServerState.Connected)) {
        Box(Modifier.fillMaxSize()) {
            CinemaAmbientBackground()
            CenteredLogo(hint = "Looking for your Server on the Wi-Fi…")
        }
        return
    }

    val showTopNav = switching && navActions != null

    Box(Modifier.fillMaxSize()) {
        CinemaAmbientBackground()
        Column(Modifier.fillMaxSize()) {
            if (showTopNav) {
                CinemaTopBar(active = NavDestination.Settings, actions = navActions)
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(
                        horizontal = if (showTopNav) ScreenEdge else 80.dp,
                        vertical = if (showTopNav) 16.dp else 36.dp,
                    ),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    if (switching) {
                        Text("Settings", style = MaterialTheme.typography.headlineMedium, color = OnBackground)
                    } else {
                        Wordmark()
                    }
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
                if (switching && viewModel.canCheckUpdates) {
                    UpdateBanner(updateState, updateActions)
                }

                when (s) {
                    FindServerState.Searching, is FindServerState.Connected ->
                        Text("Looking for your Server on the Wi-Fi…", style = MaterialTheme.typography.titleLarge, color = Muted)

                    is FindServerState.ChooseServer -> {
                        if (switching) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(28.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(
                                    verticalArrangement = Arrangement.spacedBy(14.dp),
                                    modifier = Modifier.weight(1.45f),
                                ) {
                                    ServerPicker(s, switching = true, viewModel::choose, viewModel::tryAgain, onTypeAddress)
                                }
                                DeviceInfoCard(
                                    deviceName = deviceName,
                                    connectedServer = s.servers.firstOrNull { it.id != null && it.id == s.currentId }?.name,
                                    modifier = Modifier.weight(1f).padding(top = 34.dp),
                                )
                            }
                        } else {
                            ServerPicker(s, switching = false, viewModel::choose, viewModel::tryAgain, onTypeAddress)
                        }
                    }
                    FindServerState.ServerNotFound -> CantFindServer(viewModel::tryAgain, otherAction = "Type address" to onTypeAddress)
                }
                if (switching) {
                    Spacer(Modifier.weight(1f))
                    TmdbNotice()
                }
            }
        }
    }
}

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
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val statusText = when {
            checkMessage != null -> checkMessage
            appVersion != null -> "TV App v$appVersion"
            else -> null
        }
        statusText?.let {
            val shape = RoundedCornerShape(50)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .background(GlassSurface, shape)
                    .border(BorderStroke(1.dp, GlassBorder), shape)
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Box(Modifier.size(7.dp).background(ConnectedGreen, CircleShape))
                Text(it, style = MaterialTheme.typography.labelLarge, color = Soft)
            }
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

@Composable
private fun DeviceInfoCard(deviceName: String?, connectedServer: String?, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(18.dp)
    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier
            .background(GlassSurface, shape)
            .border(BorderStroke(1.dp, GlassBorder), shape)
            .padding(22.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("THIS TV", style = EyebrowStyle, color = Accent)
            if (connectedServer != null) {
                StatusBadge("Connected", accent = ConnectedGreen)
            }
        }
        Text(
            deviceName ?: "This TV",
            style = MaterialTheme.typography.headlineSmall,
            color = OnBackground,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            if (connectedServer != null) {
                "Already connected to $connectedServer on your home Wi-Fi."
            } else {
                "Pick a Server on the left or type its address to browse your Library."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = Soft,
        )
        Text(
            "A 4-digit pairing code only appears if Only approved TVs is turned on at the Server and this TV isn't approved yet.",
            style = MaterialTheme.typography.bodySmall,
            color = Muted,
        )
    }
}

@Composable
private fun TmdbNotice() {
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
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
        if (switching) "Servers on Wi-Fi" else "Which Server?",
        style = if (switching) MaterialTheme.typography.titleLarge else MaterialTheme.typography.headlineMedium,
        color = OnBackground,
    )
    if (state.servers.isEmpty()) {
        Text("No Servers found on the Wi-Fi.", style = MaterialTheme.typography.titleMedium, color = Muted)
    }
    LazyColumn(
        contentPadding = PaddingValues(vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier
            .then(if (switching) Modifier.fillMaxWidth() else Modifier.width(680.dp))
            .heightIn(max = 240.dp),
    ) {
        itemsIndexed(state.servers, key = { _, s -> s.id ?: s.address }) { index, server ->
            val current = server.id != null && server.id == state.currentId
            val connecting = state.connectingTo == server
            ServerCard(
                server = server,
                current = current,
                connecting = connecting,
                onClick = { onChoose(server) },
                modifier = if (index == 0) Modifier.focusRequester(firstFocus) else Modifier,
            )
        }
    }
    state.error?.let {
        Text(it, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        val searchAgain = if (state.servers.isEmpty()) Modifier.focusRequester(firstFocus) else Modifier
        SecondaryButton(
            "Search again",
            onClick = onSearchAgain,
            modifier = searchAgain,
            leadingIcon = { RefreshIcon(it, size = 15.dp) },
        )
        SecondaryButton(
            "Type address",
            onClick = onTypeAddress,
            leadingIcon = { EditIcon(it, size = 15.dp) },
        )
    }
}

@Composable
private fun ServerCard(
    server: DiscoveredServer,
    current: Boolean,
    connecting: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(16.dp)
    val address = server.address.removePrefix("http://")
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = ClickableSurfaceDefaults.shape(shape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = GlassSurface,
            contentColor = OnBackground,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = FocusBorder,
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(44.dp)
                    .background(if (current) Accent.copy(alpha = 0.16f) else GlassFill, RoundedCornerShape(12.dp))
                    .border(BorderStroke(1.dp, if (current) Accent.copy(alpha = 0.45f) else GlassBorder), RoundedCornerShape(12.dp)),
            ) {
                ServerIcon(if (current) Accent else Muted, size = 20.dp)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    server.name,
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = OnBackground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (current && !connecting) {
                        Box(Modifier.size(7.dp).background(ConnectedGreen, CircleShape))
                    }
                    Text(
                        when {
                            connecting -> "Connecting…"
                            current -> "Current Server · $address"
                            else -> address
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = Muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (current && !connecting) {
                StatusBadge("Connected", accent = ConnectedGreen)
            }
        }
    }
}
