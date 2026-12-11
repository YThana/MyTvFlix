package com.mytvflix.tv.library

import android.content.Intent
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.player.playback
import com.mytvflix.tv.server.ApprovalNeededException
import com.mytvflix.tv.server.ContinueWatchingItem
import com.mytvflix.tv.server.FeaturedTitle
import com.mytvflix.tv.server.HomeRow
import com.mytvflix.tv.server.MovieDetail
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.server.TitleSummary
import com.mytvflix.tv.server.TvAppDownloadException
import com.mytvflix.tv.server.VersionStatus
import com.mytvflix.tv.server.checkVersion
import com.mytvflix.tv.update.InstallResult
import com.mytvflix.tv.update.TvAppInstaller
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.IOException

sealed interface HomeState {
    data object Loading : HomeState

    /**
     * The featured Title, Continue Watching (shown as the first row; empty when there is nothing to
     * continue), and the rows that have Titles in them, in the order the Server gives them.
     * An empty Library has no featured Title and no rows.
     */
    data class Loaded(
        val featured: FeaturedTitle?,
        val rows: List<HomeRow>,
        val continueWatching: List<ContinueWatchingItem> = emptyList(),
    ) : HomeState {
        val isEmptyLibrary: Boolean get() = featured == null && rows.isEmpty()
    }

    /** The Server at [address] did not answer: it may be off, asleep or off the Wi-Fi. */
    data class ServerNotFound(val address: String) : HomeState
}

/** Where this TV App's version stands against the Server's, and any self-update in progress. */
sealed interface TvAppUpdateState {
    /** Same version as the Server (or not checked yet). Nothing shown on Home. */
    data object UpToDate : TvAppUpdateState

    /** This TV App is newer than the Server: MyTvFlix on the computer needs updating. */
    data class ServerOutOfDate(val message: String) : TvAppUpdateState

    /** The Server has a newer version ([version]): Home offers Update. */
    data class Available(val version: String) : TvAppUpdateState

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

/** What the Home screen should do after the viewer picks something. */
sealed interface HomeAction {
    data class Play(val playback: Playback) : HomeAction
    data class OpenMovie(val movieId: String) : HomeAction
    data class OpenSeries(val seriesId: String) : HomeAction
    data class ConfirmUpdate(val intent: Intent) : HomeAction
}

/**
 * Screen logic for the Home screen: the featured banner and the rows from the Server's Home endpoint.
 * Given this TV App's [appVersion], it also checks the Server's version and, with [installer], lets
 * the viewer download, verify and install a matching update from Home.
 */
class HomeViewModel(
    private val client: ServerClient,
    private val appVersion: String? = null,
    private val installer: TvAppInstaller? = null,
) : ViewModel() {
    private val _state = MutableStateFlow<HomeState>(HomeState.Loading)
    val state: StateFlow<HomeState> = _state.asStateFlow()

    private val _updateState = MutableStateFlow<TvAppUpdateState>(TvAppUpdateState.UpToDate)

    /** Shown under the top bar when this TV App and the Server have different versions, or during an update. */
    val updateState: StateFlow<TvAppUpdateState> = _updateState.asStateFlow()

    private val _action = MutableStateFlow<HomeAction?>(null)
    val action: StateFlow<HomeAction?> = _action.asStateFlow()

    private var loading: Job? = null
    private var updating: Job? = null

    init {
        load()
        checkServerVersion()
        installer?.let { tvInstaller ->
            viewModelScope.launch {
                tvInstaller.results.collect { result -> onInstallResult(result) }
            }
        }
    }

    fun tryAgain() {
        load()
        checkServerVersion()
    }

    /**
     * Call whenever the viewer comes back to the Home screen: the Library updates by itself
     * on the Server, so Home is fetched again. The current rows stay on screen meanwhile.
     */
    fun refresh() {
        if (loading?.isActive == true) return
        loading = fetchHome()
        if (_updateState.value is TvAppUpdateState.UpToDate || _updateState.value is TvAppUpdateState.ServerOutOfDate) {
            checkServerVersion()
        }
    }

    /** Starts updating the TV App from the Server (or asks for "Install unknown apps" permission first). */
    fun startUpdate() {
        val tvInstaller = installer ?: return
        val version = when (val s = _updateState.value) {
            is TvAppUpdateState.Available -> s.version
            is TvAppUpdateState.Failed -> s.version
            is TvAppUpdateState.NeedsPermission -> s.version
            else -> return
        }
        if (!tvInstaller.canInstall()) {
            _updateState.value = TvAppUpdateState.NeedsPermission(version, stillOff = false)
            return
        }
        downloadAndInstall(version, tvInstaller)
    }

    /** Called when the viewer returns from TV Settings ("Install unknown apps"). */
    fun onInstallPermissionReturned() {
        val current = _updateState.value as? TvAppUpdateState.NeedsPermission ?: return
        val tvInstaller = installer ?: return
        if (tvInstaller.canInstall()) {
            downloadAndInstall(current.version, tvInstaller)
        } else {
            _updateState.value = TvAppUpdateState.NeedsPermission(current.version, stillOff = true)
        }
    }

    /** Called if the TV has no Settings screen matching "Install unknown apps". */
    fun onSettingsUnavailable() {
        val current = _updateState.value as? TvAppUpdateState.NeedsPermission ?: return
        _updateState.value = TvAppUpdateState.Failed(
            current.version,
            "Couldn't open TV Settings here. Open Settings → Apps → Security & restrictions → Unknown sources, allow MyTvFlix, then try again.",
        )
    }

    /** Called if the TV couldn't launch Android's package confirmation dialog. */
    fun onConfirmUpdateUnavailable() {
        val current = _updateState.value as? TvAppUpdateState.Installing ?: return
        _updateState.value = TvAppUpdateState.Failed(current.version, "Couldn't open the TV's install prompt. Try again.")
    }

    /** Dismisses a permission prompt or update error, keeping the Update button on Home. */
    fun cancelUpdate() {
        val version = when (val s = _updateState.value) {
            is TvAppUpdateState.NeedsPermission -> s.version
            is TvAppUpdateState.Failed -> s.version
            else -> return
        }
        _updateState.value = TvAppUpdateState.Available(version)
    }

    /** A Movie opens its Movie page; a Series opens its Series page. */
    fun select(title: TitleSummary) {
        _action.value = when (title.kind) {
            TitleKind.Movie -> HomeAction.OpenMovie(title.id)
            TitleKind.Series -> HomeAction.OpenSeries(title.id)
        }
    }

    /** Play straight from the featured banner: a Movie's best Version plays (from its Watch Progress); a Series opens instead. */
    fun play(title: TitleSummary) {
        if (title.kind == TitleKind.Series) return select(title)
        viewModelScope.launch {
            try {
                val movie = client.title(title.id) as? MovieDetail
                movie?.playback()?.let { _action.value = HomeAction.Play(it) }
            } catch (e: ServerUnreachableException) {
                _state.value = HomeState.ServerNotFound(client.address)
            }
        }
    }

    /**
     * Picked in Continue Watching: an Episode plays from its Watch Progress (a next Episode not started
     * yet, from the beginning); a Movie's best Version plays from its Watch Progress.
     */
    fun resume(item: ContinueWatchingItem) {
        item.episode?.let {
            _action.value = HomeAction.Play(it.playback(seriesId = item.title.id))
            return
        }
        play(item.title)
    }

    /** Call once the screen has acted on [action]. */
    fun onActionHandled() {
        _action.value = null
    }

    private fun checkServerVersion() {
        val currentAppVersion = appVersion ?: return
        viewModelScope.launch {
            try {
                val version = client.serverInfo().version
                val next = when (val status = checkVersion(currentAppVersion, version)) {
                    VersionStatus.Match -> TvAppUpdateState.UpToDate
                    is VersionStatus.UpdateAvailable -> TvAppUpdateState.Available(status.serverVersion)
                    is VersionStatus.ServerOutOfDate -> TvAppUpdateState.ServerOutOfDate(status.message)
                }
                // Don't clobber an active update flow if one started meanwhile.
                if (_updateState.value is TvAppUpdateState.UpToDate || _updateState.value is TvAppUpdateState.ServerOutOfDate) {
                    _updateState.value = next
                }
            } catch (e: ServerUnreachableException) {
                // Home itself says when the Server can't be reached.
            }
        }
    }

    private fun downloadAndInstall(version: String, tvInstaller: TvAppInstaller) {
        updating?.cancel()
        updating = viewModelScope.launch {
            _updateState.value = TvAppUpdateState.Downloading(version, progress = null)
            try {
                client.downloadTvApp(tvInstaller.downloadFile) { downloaded, total ->
                    val progress = total?.takeIf { it > 0 }?.let { (downloaded.toFloat() / it).coerceIn(0f, 1f) }
                    _updateState.value = TvAppUpdateState.Downloading(version, progress)
                }
            } catch (e: ApprovalNeededException) {
                _updateState.value = TvAppUpdateState.Available(version)
                return@launch
            } catch (e: TvAppDownloadException) {
                _updateState.value = TvAppUpdateState.Failed(version, e.message ?: "Couldn't download the update. Try again.")
                return@launch
            } catch (e: ServerUnreachableException) {
                _updateState.value = TvAppUpdateState.Failed(
                    version,
                    "Couldn't reach the Server to download the update. Check that the computer is on and try again.",
                )
                return@launch
            } catch (e: IOException) {
                _updateState.value = TvAppUpdateState.Failed(
                    version,
                    "Couldn't save the update on this TV. Check free space on the TV and try again.",
                )
                return@launch
            }
            _updateState.value = TvAppUpdateState.Installing(version)
            tvInstaller.install(tvInstaller.downloadFile)
        }
    }

    private fun onInstallResult(result: InstallResult) {
        val current = _updateState.value as? TvAppUpdateState.Installing ?: return
        when (result) {
            is InstallResult.NeedsConfirmation -> _action.value = HomeAction.ConfirmUpdate(result.confirmIntent)
            InstallResult.Succeeded -> Unit
            InstallResult.Cancelled -> _updateState.value = TvAppUpdateState.Available(current.version)
            is InstallResult.Failed -> _updateState.value = TvAppUpdateState.Failed(current.version, result.message)
        }
    }

    private fun load() {
        _state.value = HomeState.Loading
        loading?.cancel()
        loading = fetchHome()
    }

    private fun fetchHome(): Job =
        viewModelScope.launch {
            _state.value = try {
                val home = client.home()
                HomeState.Loaded(home.featured, home.rows.filter { it.items.isNotEmpty() }, home.continueWatching)
            } catch (e: ServerUnreachableException) {
                HomeState.ServerNotFound(client.address)
            }
        }
}
