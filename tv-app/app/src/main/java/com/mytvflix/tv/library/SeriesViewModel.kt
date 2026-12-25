package com.mytvflix.tv.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.player.playback
import com.mytvflix.tv.server.Episode
import com.mytvflix.tv.server.SeasonDetail
import com.mytvflix.tv.server.SeriesDetail
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.introProgress
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

sealed interface SeriesState {
    data object Loading : SeriesState

    /**
     * The Series page: its details and Seasons, the Season picked in the Season picker, and that
     * Season's Episodes once they have loaded ([season] is null while they load).
     */
    data class Loaded(val series: SeriesDetail, val selectedSeason: Int, val season: SeasonDetail?) : SeriesState {
        /** The picked Season's Episodes in episode order; empty while they load. */
        val episodes: List<Episode> get() = season?.episodes.orEmpty()

        /** "Finding intros… 12 of 24 Episodes" while the Server is still finding this Season's Intros. */
        val introProgress: String? get() = introProgress(episodes)

        /** Best Episode in this Season to Resume or Play next from the quick-action CTA button. */
        val primaryEpisode: Episode? get() =
            episodes.lastOrNull { it.progress != null }
                ?: episodes.firstOrNull { !it.watched }
                ?: episodes.firstOrNull()

        /** True when every Episode in the shown Season is Watched. */
        val seasonWatched: Boolean get() = episodes.isNotEmpty() && episodes.all { it.watched }

        /** True when the viewer is partway through the shown Season. */
        val seasonInProgress: Boolean get() =
            !seasonWatched && episodes.any { it.progress != null || it.watched }
    }

    /** The Server at [address] did not answer: it may be off, asleep or off the Wi-Fi. */
    data class ServerNotFound(val address: String) : SeriesState
}

/** Screen logic for the Series page: background image, details, Season picker and Episode list. */
class SeriesViewModel(private val client: ServerClient, private val seriesId: String) : ViewModel() {
    private val _state = MutableStateFlow<SeriesState>(SeriesState.Loading)
    val state: StateFlow<SeriesState> = _state.asStateFlow()

    /** Seasons already loaded, so going back to one in the picker shows it at once. */
    private val seasons = mutableMapOf<Int, SeasonDetail>()
    private var loadingSeries: Job? = null
    private var loadingSeason: Job? = null
    /** While the Server is finding the shown Season's Intros: fetches the Season again after a while. */
    private var followingIntros: Job? = null

    private val _toPlay = MutableStateFlow<Playback?>(null)

    /** What the screen should start playing, once the viewer selected an Episode. */
    val toPlay: StateFlow<Playback?> = _toPlay.asStateFlow()

    init {
        load()
    }

    fun tryAgain() = load()

    /** Plays [episode]'s best Version, resuming from its Watch Progress if it has one. */
    fun play(episode: Episode) {
        val seriesTitle = (_state.value as? SeriesState.Loaded)?.series?.title
        _toPlay.value = episode.playback(seriesId, seriesTitle)
    }

    /** Plays [episode]'s best Version from the beginning, ignoring Watch Progress. */
    fun playFromStart(episode: Episode) {
        val seriesTitle = (_state.value as? SeriesState.Loaded)?.series?.title
        _toPlay.value = episode.playback(seriesId, seriesTitle).copy(startAtSeconds = 0.0)
    }

    /**
     * Call whenever the viewer comes back to the Series page (e.g. after playing an Episode): the picked
     * Season is fetched again for its Watch Progress and Watched marks. The page stays on screen meanwhile.
     */
    fun refresh() {
        val page = _state.value as? SeriesState.Loaded ?: return
        if (page.season == null || loadingSeason?.isActive == true) return
        seasons.clear()
        loadingSeason = viewModelScope.launch {
            try {
                val season = client.season(page.series.id, page.selectedSeason)
                seasons[season.number] = season
                val now = _state.value as? SeriesState.Loaded
                if (now?.selectedSeason == season.number) _state.value = now.copy(season = season)
                followIntros()
            } catch (e: ServerUnreachableException) {
                // Keep the page as it was; picking a Season or playing shows the Server is gone.
            }
        }
    }

    /** Call when the Series page is left or covered (e.g. by the player): it stops following the Intros. */
    fun onLeave() {
        followingIntros?.cancel()
    }

    /**
     * While the Server is still finding the shown Season's Intros, fetch it again every
     * [INTRO_PROGRESS_REFRESH_MS], so "Finding intros…" counts up and goes once they are all found.
     */
    private fun followIntros() {
        followingIntros?.cancel()
        val page = _state.value as? SeriesState.Loaded ?: return
        if (page.introProgress == null) return
        followingIntros = viewModelScope.launch {
            delay(INTRO_PROGRESS_REFRESH_MS)
            refresh()
        }
    }

    /** Call once the screen has started playing [toPlay]. */
    fun onPlayHandled() {
        _toPlay.value = null
    }

    /** Shows Season [number]'s Episodes, loading them first if needed. */
    fun selectSeason(number: Int) {
        val page = _state.value as? SeriesState.Loaded ?: return
        if (page.selectedSeason == number && page.season != null) return
        showSeason(page.series, number)
    }

    private fun load() {
        loadingSeries?.cancel()
        loadingSeason?.cancel()
        seasons.clear()
        _state.value = SeriesState.Loading
        loadingSeries = viewModelScope.launch {
            val series = try {
                client.title(seriesId) as? SeriesDetail
                    ?: throw ServerUnreachableException("$seriesId is not a Series")
            } catch (e: ServerUnreachableException) {
                _state.value = SeriesState.ServerNotFound(client.address)
                return@launch
            }
            showSeason(series, series.seasons.first().number)
        }
    }

    private fun showSeason(series: SeriesDetail, number: Int) {
        loadingSeason?.cancel()
        followingIntros?.cancel()
        _state.value = SeriesState.Loaded(series, number, seasons[number])
        if (seasons[number] != null) return
        loadingSeason = viewModelScope.launch {
            try {
                val season = client.season(series.id, number)
                seasons[number] = season
                _state.value = SeriesState.Loaded(series, number, season)
                followIntros()
            } catch (e: ServerUnreachableException) {
                _state.value = SeriesState.ServerNotFound(client.address)
            }
        }
    }
}

/** How often the Series page asks again while the Server is still finding the shown Season's Intros. */
const val INTRO_PROGRESS_REFRESH_MS = 10_000L
