package com.mytvflix.tv.discovery

import android.content.Intent
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.update.TvAppInstaller
import com.mytvflix.tv.update.TvAppUpdateController
import com.mytvflix.tv.update.TvAppUpdateState
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

sealed interface FindServerState {
    /** Looking for Servers on the home Wi-Fi. */
    data object Searching : FindServerState

    /** Server Picker: "Which Server?" */
    data class ChooseServer(
        /** Servers found, by name. */
        val servers: List<DiscoveredServer>,
        /** Id of the Server the TV App uses now, if any (shown as current when switching). */
        val currentId: String? = null,
        /** Set while connecting to the chosen Server. */
        val connectingTo: DiscoveredServer? = null,
        /** Shown when the chosen Server did not answer. */
        val error: String? = null,
    ) : FindServerState

    /** "Can't find your Server": nothing was found and the remembered Server did not answer. */
    data object ServerNotFound : FindServerState

    /** The Server answered: the TV App moves on to its Library. */
    data class Connected(val client: ServerClient) : FindServerState
}

/**
 * Screen logic for finding the Server: when the TV App starts ([switching] false), and when
 * opening the TV App's Settings ([switching] true, which always shows the Server Picker and, when
 * connected to a [currentClient], lets the viewer check for and install TV App updates).
 *
 * On start it searches the home Wi-Fi for [searchWindowMs]. The remembered Server is used as soon
 * as it is found, at its new address. Otherwise, after the search: the remembered Server at its last
 * address, then the only Server found, then the Server Picker when several are found, else Server Not Found.
 */
class FindServerViewModel(
    private val discovery: ServerDiscovery,
    private val store: LastServerStore,
    private val clientFor: (address: String) -> ServerClient,
    private val switching: Boolean = false,
    private val searchWindowMs: Long = DEFAULT_SEARCH_WINDOW_MS,
    currentClient: ServerClient? = null,
    appVersion: String? = null,
    installer: TvAppInstaller? = null,
) : ViewModel() {
    private val _state = MutableStateFlow<FindServerState>(FindServerState.Searching)
    val state: StateFlow<FindServerState> = _state.asStateFlow()

    private val _confirmUpdate = MutableStateFlow<Intent?>(null)
    val confirmUpdate: StateFlow<Intent?> = _confirmUpdate.asStateFlow()

    private val updater = currentClient?.let {
        TvAppUpdateController(
            scope = viewModelScope,
            client = it,
            appVersion = appVersion,
            installer = installer,
            onConfirmUpdate = { intent -> _confirmUpdate.value = intent },
        )
    }

    val canCheckUpdates: Boolean = updater != null && appVersion != null
    val updateState: StateFlow<TvAppUpdateState> = updater?.state ?: MutableStateFlow(TvAppUpdateState.UpToDate)
    val checkingUpdates: StateFlow<Boolean> = updater?.checking ?: MutableStateFlow(false)
    val updateCheckMessage: StateFlow<String?> = updater?.checkMessage ?: MutableStateFlow(null)

    private var search: Job? = null

    init {
        find()
    }

    /** Searches again, e.g. after the computer has been switched on. */
    fun tryAgain() = find()

    /** Checks the connected Server right now for a newer TV App version. */
    fun checkForUpdates() {
        updater?.checkNow()
    }

    fun startUpdate() {
        updater?.startUpdate()
    }

    fun onInstallPermissionReturned() {
        updater?.onInstallPermissionReturned()
    }

    fun onSettingsUnavailable() {
        updater?.onSettingsUnavailable()
    }

    fun onConfirmUpdateUnavailable() {
        updater?.onConfirmUpdateUnavailable()
    }

    fun cancelUpdate() {
        updater?.cancelUpdate()
    }

    fun onConfirmUpdateHandled() {
        _confirmUpdate.value = null
    }

    /** Connects to the Server picked in the Server Picker. */
    fun choose(server: DiscoveredServer) {
        val picker = _state.value as? FindServerState.ChooseServer ?: return
        if (picker.connectingTo != null) return
        _state.value = picker.copy(connectingTo = server, error = null)
        viewModelScope.launch {
            val client = connectTo(server.address, server.id)
            _state.value = if (client != null) {
                FindServerState.Connected(client)
            } else {
                picker.copy(
                    connectingTo = null,
                    error = "Can't reach ${server.name}. Check that the computer is on and connected to Wi-Fi.",
                )
            }
        }
    }

    private fun find() {
        search?.cancel()
        _state.value = FindServerState.Searching
        search = viewModelScope.launch {
            val remembered = store.load()
            var found = emptyList<DiscoveredServer>()
            withTimeoutOrNull(searchWindowMs) {
                discovery.servers()
                    .onEach { found = it }
                    .firstOrNull { servers -> !switching && remembered != null && servers.any { it.isSameAs(remembered) } }
            }
            val servers = found.distinctBy { it.id ?: it.address }.sortedBy { it.name.lowercase() }

            if (switching) {
                _state.value = FindServerState.ChooseServer(servers, currentId = remembered?.id)
                return@launch
            }
            if (remembered != null) {
                val rediscovered = servers.firstOrNull { it.isSameAs(remembered) }
                val client = if (rediscovered != null) {
                    connectTo(rediscovered.address, rediscovered.id)
                } else {
                    connectTo(remembered.address, remembered.id, mustBe = remembered.id)
                }
                if (client != null) {
                    _state.value = FindServerState.Connected(client)
                    return@launch
                }
            }
            _state.value = when (servers.size) {
                0 -> FindServerState.ServerNotFound
                1 -> connectTo(servers.single().address, servers.single().id)
                    ?.let { FindServerState.Connected(it) }
                    ?: FindServerState.ServerNotFound
                else -> FindServerState.ChooseServer(servers, currentId = remembered?.id)
            }
        }
    }

    /**
     * Asks the Server at [address] who it is and remembers it if it answers.
     * With [mustBe], a different Server now answering at that address is not used.
     */
    private suspend fun connectTo(address: String, knownId: String?, mustBe: String? = null): ServerClient? {
        val client = clientFor(address)
        val info = try {
            client.serverInfo()
        } catch (e: ServerUnreachableException) {
            return null
        }
        if (mustBe != null && info.id != null && info.id != mustBe) return null
        store.save(RememberedServer(id = info.id ?: knownId, name = info.name, address = client.address))
        return client
    }

    private fun DiscoveredServer.isSameAs(remembered: RememberedServer): Boolean =
        if (id != null && remembered.id != null) id == remembered.id else address == remembered.address

    companion object {
        /** How long to look for Servers before deciding: mDNS answers usually arrive within a second or two. */
        const val DEFAULT_SEARCH_WINDOW_MS = 4_000L
    }
}
