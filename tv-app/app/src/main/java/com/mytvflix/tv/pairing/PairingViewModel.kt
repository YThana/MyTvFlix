package com.mytvflix.tv.pairing

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.server.ApprovalStatus
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.TooManyWaitingException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

sealed interface PairingState {
    /** Asking the Server for a code. */
    data object Asking : PairingState

    /** "Allow this TV on <Server>": the code to match on the Server's settings page, next to [tvName]. */
    data class Waiting(val serverName: String, val code: String, val tvName: String) : PairingState

    /** The owner selected Deny on the settings page. */
    data class Denied(val serverName: String) : PairingState

    /** The Server has too many TVs waiting already. */
    data class Busy(val serverName: String) : PairingState

    /** The Server stopped answering. */
    data object ServerNotFound : PairingState

    /** Allowed (or the Server answers every TV again): the TV App moves on to the Library. */
    data class Approved(val client: ServerClient) : PairingState
}

/**
 * Screen logic for a Server with "Only approved TVs" on that hasn't approved this TV: asks to be
 * approved, shows the code, and checks every [pollMs] whether the owner has allowed it on the
 * Server's settings page. A request that runs out (5 minutes) is replaced by a new one, with a new code.
 */
class PairingViewModel(
    private val client: ServerClient,
    private val pollMs: Long = DEFAULT_POLL_MS,
) : ViewModel() {
    private val _state = MutableStateFlow<PairingState>(PairingState.Asking)
    val state: StateFlow<PairingState> = _state.asStateFlow()

    private var pairing: Job? = null

    init {
        start()
    }

    /** Asks again: after a Deny, a busy Server, or the Server not answering. */
    fun tryAgain() = start()

    private fun start() {
        pairing?.cancel()
        _state.value = PairingState.Asking
        pairing = viewModelScope.launch {
            val serverName = try {
                client.serverInfo().name
            } catch (e: ServerUnreachableException) {
                _state.value = PairingState.ServerNotFound
                return@launch
            }
            while (true) {
                val request = try {
                    client.requestApproval()
                } catch (e: TooManyWaitingException) {
                    _state.value = PairingState.Busy(serverName)
                    return@launch
                } catch (e: ServerUnreachableException) {
                    _state.value = PairingState.ServerNotFound
                    return@launch
                }
                if (request == null) {
                    _state.value = PairingState.Approved(client)
                    return@launch
                }
                _state.value = PairingState.Waiting(serverName, request.code, request.tvName)
                when (waitForAnswer(request.id)) {
                    ApprovalStatus.Allowed, ApprovalStatus.NotNeeded -> {
                        _state.value = PairingState.Approved(client)
                        return@launch
                    }
                    ApprovalStatus.Denied -> {
                        _state.value = PairingState.Denied(serverName)
                        return@launch
                    }
                    null -> {
                        _state.value = PairingState.ServerNotFound
                        return@launch
                    }
                    ApprovalStatus.Expired, ApprovalStatus.Waiting -> Unit // ask again, with a new code
                }
            }
        }
    }

    /** The answer to request [id]: null once the Server has failed to answer [MAX_FAILED_CHECKS] times in a row. */
    private suspend fun waitForAnswer(id: String): ApprovalStatus? {
        var failed = 0
        while (true) {
            delay(pollMs)
            val status = try {
                client.approvalStatus(id).also { failed = 0 }
            } catch (e: ServerUnreachableException) {
                if (++failed >= MAX_FAILED_CHECKS) return null
                continue
            }
            if (status != ApprovalStatus.Waiting) return status
        }
    }

    companion object {
        const val DEFAULT_POLL_MS = 2_000L
        private const val MAX_FAILED_CHECKS = 3
    }
}
