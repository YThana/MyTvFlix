package com.mytvflix.tv.library

import android.content.Intent
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.player.playback
import com.mytvflix.tv.server.ContinueWatchingItem
import com.mytvflix.tv.server.FeaturedTitle
import com.mytvflix.tv.server.HomeRow
import com.mytvflix.tv.server.MovieDetail
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.server.TitleSummary
import com.mytvflix.tv.update.TvAppInstaller
import com.mytvflix.tv.update.TvAppUpdateController
import com.mytvflix.tv.update.TvAppUpdateState
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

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
    appVersion: String? = null,
    installer: TvAppInstaller? = null,
) : ViewModel() {
    private val _state = MutableStateFlow<HomeState>(HomeState.Loading)
    val state: StateFlow<HomeState> = _state.asStateFlow()

    private val _action = MutableStateFlow<HomeAction?>(null)
    val action: StateFlow<HomeAction?> = _action.asStateFlow()

    private val updater = TvAppUpdateController(
        scope = viewModelScope,
        client = client,
        appVersion = appVersion,
        installer = installer,
        onConfirmUpdate = { _action.value = HomeAction.ConfirmUpdate(it) },
    )

    /** Shown under the top bar when this TV App and the Server have different versions, or during an update. */
    val updateState: StateFlow<TvAppUpdateState> = updater.state

    /** Connected Server's name once learned from its server info (shown in the top-right status pill). */
    val serverName: StateFlow<String?> = updater.serverName

    private var loading: Job? = null

    init {
        load()
        updater.checkInBackground()
    }

    fun tryAgain() {
        load()
        updater.checkInBackground()
    }

    /**
     * Call whenever the viewer comes back to the Home screen: the Library updates by itself
     * on the Server, so Home is fetched again. The current rows stay on screen meanwhile.
     */
    fun refresh() {
        if (loading?.isActive == true) return
        loading = fetchHome()
        updater.checkInBackground()
    }

    fun startUpdate() = updater.startUpdate()
    fun onInstallPermissionReturned() = updater.onInstallPermissionReturned()
    fun onSettingsUnavailable() = updater.onSettingsUnavailable()
    fun onConfirmUpdateUnavailable() = updater.onConfirmUpdateUnavailable()
    fun cancelUpdate() = updater.cancelUpdate()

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
            _action.value = HomeAction.Play(it.playback(seriesId = item.title.id, seriesTitle = item.title.title))
            return
        }
        play(item.title)
    }

    /** Call once the screen has acted on [action]. */
    fun onActionHandled() {
        _action.value = null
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
