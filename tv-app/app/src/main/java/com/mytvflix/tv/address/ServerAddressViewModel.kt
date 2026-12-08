package com.mytvflix.tv.address

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.discovery.LastServerStore
import com.mytvflix.tv.discovery.RememberedServer
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

data class ServerAddressState(
    /** The address as typed, or the remembered one. */
    val address: String = "",
    val connecting: Boolean = false,
    /** Shown under the address when connecting failed. */
    val error: String? = null,
    /** Set once the Server answered: the TV App moves on to its file list. */
    val connectedTo: ServerClient? = null,
)

/** Screen logic for typing the Server's address with the remote: the backup when discovery finds nothing. */
class ServerAddressViewModel(
    private val store: LastServerStore,
    private val clientFor: (address: String) -> ServerClient,
) : ViewModel() {
    private val _state = MutableStateFlow(ServerAddressState())
    val state: StateFlow<ServerAddressState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            val remembered = store.load()
            if (remembered != null) _state.update { it.copy(address = remembered.address) }
        }
    }

    fun onAddressChange(address: String) {
        _state.update { it.copy(address = address, error = null) }
    }

    fun connect() {
        val typed = _state.value.address
        val address = normalizeServerAddress(typed)
        if (address == null) {
            _state.update { it.copy(error = "\"$typed\" is not a Server address. Type it like 192.168.1.8:$DEFAULT_PORT") }
            return
        }
        _state.update { it.copy(connecting = true, error = null) }
        viewModelScope.launch {
            val client = clientFor(address)
            try {
                val info = client.serverInfo()
                store.save(RememberedServer(id = info.id, name = info.name, address = client.address))
                _state.update { it.copy(connecting = false, connectedTo = client) }
            } catch (e: ServerUnreachableException) {
                _state.update {
                    it.copy(
                        connecting = false,
                        error = "Can't find your Server at $address. Check that the computer is on, " +
                            "the Server is running and both are on the same Wi-Fi.",
                    )
                }
            }
        }
    }

    /** Call after moving to the file list, so Back returns to an editable address. */
    fun onConnectedHandled() {
        _state.update { it.copy(connectedTo = null) }
    }
}

/** The port the Server listens on unless it was started with another one. */
const val DEFAULT_PORT = 8801

/**
 * Turns what was typed ("192.168.1.8", "192.168.1.8:8801" or "http://192.168.1.8:8801/")
 * into a base URL such as "http://192.168.1.8:8801", or null if it isn't an address.
 */
internal fun normalizeServerAddress(typed: String): String? {
    val text = typed.trim()
    if (text.isEmpty() || text.any { it.isWhitespace() }) return null
    val withScheme = if ("://" in text) text else "http://$text"
    val url = withScheme.toHttpUrlOrNull() ?: return null
    val authority = withScheme.substringAfter("://").substringBefore('/')
    val hasPort = authority.substringAfterLast(']').contains(':')
    return url.newBuilder()
        .port(if (hasPort) url.port else DEFAULT_PORT)
        .encodedPath("/")
        .query(null)
        .fragment(null)
        .build()
        .toString()
        .removeSuffix("/")
}
