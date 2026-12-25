package com.mytvflix.tv.update

import android.content.Intent
import com.mytvflix.tv.server.ApprovalNeededException
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.TvAppDownloadException
import com.mytvflix.tv.server.VersionStatus
import com.mytvflix.tv.server.checkVersion
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.IOException

/** State of the TV App's version check and self-update flow (shared by Home and Settings). */
sealed interface TvAppUpdateState {
    /** Same version as the Server, or not checked yet. */
    data object UpToDate : TvAppUpdateState

    /** The Server is newer ([version]): the viewer can select Update to download and install it. */
    data class Available(val version: String) : TvAppUpdateState

    /** This TV App is newer than the Server: MyTvFlix on the computer needs updating. */
    data class ServerOutOfDate(val message: String) : TvAppUpdateState

    /**
     * Android needs the one-time "Install unknown apps" permission before this TV App can install
     * updates. [stillOff] is true when the viewer came back from TV Settings without turning it on.
     */
    data class NeedsPermission(val version: String, val stillOff: Boolean = false) : TvAppUpdateState

    /** Downloading the checked APK from the Server ([progress] 0..1 when size is known). */
    data class Downloading(val version: String, val progress: Float? = null) : TvAppUpdateState

    /** Handing the verified APK to Android's PackageInstaller (confirm dialog / installing). */
    data class Installing(val version: String) : TvAppUpdateState

    /** Downloading or installing failed: [message] explains why, with Try again / Dismiss. */
    data class Failed(val version: String, val message: String) : TvAppUpdateState
}

/**
 * Checks whether the connected Server has a newer TV App version and drives the self-update flow:
 * permission check, download with SHA-256 verification, and Android's PackageInstaller.
 */
class TvAppUpdateController(
    private val scope: CoroutineScope,
    private val client: ServerClient,
    private val appVersion: String?,
    private val installer: TvAppInstaller?,
    private val onConfirmUpdate: (Intent) -> Unit,
) {
    private val _state = MutableStateFlow<TvAppUpdateState>(TvAppUpdateState.UpToDate)
    val state: StateFlow<TvAppUpdateState> = _state.asStateFlow()

    private val _checking = MutableStateFlow(false)
    val checking: StateFlow<Boolean> = _checking.asStateFlow()

    private val _checkMessage = MutableStateFlow<String?>(null)
    val checkMessage: StateFlow<String?> = _checkMessage.asStateFlow()

    private val _serverName = MutableStateFlow<String?>(null)
    val serverName: StateFlow<String?> = _serverName.asStateFlow()

    private var checkingJob: Job? = null
    private var updatingJob: Job? = null

    init {
        installer?.let { tvInstaller ->
            scope.launch {
                tvInstaller.results.collect { result -> onInstallResult(result) }
            }
        }
    }

    /** Quietly checks the Server's version (e.g. when Home opens or refreshes). */
    fun checkInBackground() {
        val currentAppVersion = appVersion ?: return
        if (_state.value !is TvAppUpdateState.UpToDate && _state.value !is TvAppUpdateState.ServerOutOfDate) return
        scope.launch {
            try {
                val info = client.serverInfo()
                _serverName.value = info.name
                val next = versionState(currentAppVersion, info.version)
                if (_state.value is TvAppUpdateState.UpToDate || _state.value is TvAppUpdateState.ServerOutOfDate) {
                    _state.value = next
                }
            } catch (_: ServerUnreachableException) {
                // The screen itself says when the Server can't be reached.
            }
        }
    }

    /** Explicitly checks the Server's version on demand (Settings → Check for updates). */
    fun checkNow() {
        val currentAppVersion = appVersion ?: return
        if (_state.value is TvAppUpdateState.Downloading || _state.value is TvAppUpdateState.Installing) return
        checkingJob?.cancel()
        _checking.value = true
        _checkMessage.value = null
        checkingJob = scope.launch {
            try {
                val info = client.serverInfo()
                _serverName.value = info.name
                val next = versionState(currentAppVersion, info.version)
                _state.value = next
                _checkMessage.value = if (next is TvAppUpdateState.UpToDate) {
                    "Up to date (MyTvFlix $currentAppVersion)."
                } else {
                    null
                }
            } catch (_: ServerUnreachableException) {
                _checkMessage.value = "Can't reach the Server to check for updates."
            } finally {
                _checking.value = false
            }
        }
    }

    /** Starts updating the TV App from the Server (or asks for "Install unknown apps" permission first). */
    fun startUpdate() {
        val tvInstaller = installer ?: return
        val version = when (val s = _state.value) {
            is TvAppUpdateState.Available -> s.version
            is TvAppUpdateState.Failed -> s.version
            is TvAppUpdateState.NeedsPermission -> s.version
            else -> return
        }
        if (!tvInstaller.canInstall()) {
            _state.value = TvAppUpdateState.NeedsPermission(version, stillOff = false)
            return
        }
        downloadAndInstall(version, tvInstaller)
    }

    /** Called when the viewer returns from TV Settings ("Install unknown apps"). */
    fun onInstallPermissionReturned() {
        val current = _state.value as? TvAppUpdateState.NeedsPermission ?: return
        val tvInstaller = installer ?: return
        if (tvInstaller.canInstall()) {
            downloadAndInstall(current.version, tvInstaller)
        } else {
            _state.value = TvAppUpdateState.NeedsPermission(current.version, stillOff = true)
        }
    }

    /** Called if the TV has no Settings screen matching "Install unknown apps". */
    fun onSettingsUnavailable() {
        val current = _state.value as? TvAppUpdateState.NeedsPermission ?: return
        _state.value = TvAppUpdateState.Failed(
            current.version,
            "Couldn't open TV Settings here. Open Settings → Apps → Security & restrictions → Unknown sources, allow MyTvFlix, then try again.",
        )
    }

    /** Called if the TV couldn't launch Android's package confirmation dialog. */
    fun onConfirmUpdateUnavailable() {
        val current = _state.value as? TvAppUpdateState.Installing ?: return
        _state.value = TvAppUpdateState.Failed(current.version, "Couldn't open the TV's install prompt. Try again.")
    }

    /** Dismisses a permission prompt or update error, keeping the Update button available. */
    fun cancelUpdate() {
        val version = when (val s = _state.value) {
            is TvAppUpdateState.NeedsPermission -> s.version
            is TvAppUpdateState.Failed -> s.version
            else -> return
        }
        _state.value = TvAppUpdateState.Available(version)
    }

    private fun versionState(currentAppVersion: String, serverVersion: String): TvAppUpdateState =
        when (val status = checkVersion(currentAppVersion, serverVersion)) {
            VersionStatus.Match -> TvAppUpdateState.UpToDate
            is VersionStatus.UpdateAvailable -> TvAppUpdateState.Available(status.serverVersion)
            is VersionStatus.ServerOutOfDate -> TvAppUpdateState.ServerOutOfDate(status.message)
        }

    private fun downloadAndInstall(version: String, tvInstaller: TvAppInstaller) {
        updatingJob?.cancel()
        updatingJob = scope.launch {
            _state.value = TvAppUpdateState.Downloading(version, progress = null)
            try {
                client.downloadTvApp(tvInstaller.downloadFile) { downloaded, total ->
                    val progress = total?.takeIf { it > 0 }?.let { (downloaded.toFloat() / it).coerceIn(0f, 1f) }
                    _state.value = TvAppUpdateState.Downloading(version, progress)
                }
            } catch (_: ApprovalNeededException) {
                _state.value = TvAppUpdateState.Available(version)
                return@launch
            } catch (e: TvAppDownloadException) {
                _state.value = TvAppUpdateState.Failed(version, e.message ?: "Couldn't download the update. Try again.")
                return@launch
            } catch (_: ServerUnreachableException) {
                _state.value = TvAppUpdateState.Failed(
                    version,
                    "Couldn't reach the Server to download the update. Check that the computer is on and try again.",
                )
                return@launch
            } catch (_: IOException) {
                _state.value = TvAppUpdateState.Failed(
                    version,
                    "Couldn't save the update on this TV. Check free space on the TV and try again.",
                )
                return@launch
            }
            _state.value = TvAppUpdateState.Installing(version)
            tvInstaller.install(tvInstaller.downloadFile)
        }
    }

    private fun onInstallResult(result: InstallResult) {
        val current = _state.value as? TvAppUpdateState.Installing ?: return
        when (result) {
            is InstallResult.NeedsConfirmation -> onConfirmUpdate(result.confirmIntent)
            InstallResult.Succeeded -> Unit
            InstallResult.Cancelled -> _state.value = TvAppUpdateState.Available(current.version)
            is InstallResult.Failed -> _state.value = TvAppUpdateState.Failed(current.version, result.message)
        }
    }
}
