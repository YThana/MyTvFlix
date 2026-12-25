package com.mytvflix.tv.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.player.playback
import com.mytvflix.tv.server.MovieDetail
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

sealed interface MovieState {
    data object Loading : MovieState

    /** The Movie page: its details, Artwork, Watched mark and the Version Play (or Resume) starts. */
    data class Loaded(val movie: MovieDetail) : MovieState {
        /** False when the Movie's files have all gone from the Library since Home was shown. */
        val canPlay: Boolean get() = movie.versionToPlay != null

        /** Seconds in where Resume starts; null when there is no Watch Progress, so the page offers Play. */
        val resumeAt: Double? get() = movie.progress?.positionSeconds
    }

    /** The Server at [address] did not answer: it may be off, asleep or off the Wi-Fi. */
    data class ServerNotFound(val address: String) : MovieState
}

/** Screen logic for the Movie page: background image, details, and Play or Resume. */
class MovieViewModel(private val client: ServerClient, private val movieId: String) : ViewModel() {
    private val _state = MutableStateFlow<MovieState>(MovieState.Loading)
    val state: StateFlow<MovieState> = _state.asStateFlow()

    private val _toPlay = MutableStateFlow<Playback?>(null)

    /** What the screen should start playing, once the viewer pressed Play or Resume. */
    val toPlay: StateFlow<Playback?> = _toPlay.asStateFlow()

    private var loading: Job? = null

    init {
        load()
    }

    fun tryAgain() = load()

    /**
     * Call whenever the viewer comes back to the Movie page (e.g. after playing): its Watch Progress
     * and Watched mark are fetched again. The page stays on screen meanwhile.
     */
    fun refresh() {
        if (_state.value !is MovieState.Loaded || loading?.isActive == true) return
        loading = fetch()
    }

    /** Play (or, with Watch Progress, Resume): the Movie's best Version, from where the household stopped. */
    fun play() {
        val movie = (_state.value as? MovieState.Loaded)?.movie ?: return
        _toPlay.value = movie.playback()
    }

    /** Play the Movie's best Version from the very beginning, ignoring Watch Progress. */
    fun playFromStart() {
        val movie = (_state.value as? MovieState.Loaded)?.movie ?: return
        _toPlay.value = movie.playback()?.copy(startAtSeconds = 0.0)
    }

    /** Call once the screen has started playing [toPlay]. */
    fun onPlayHandled() {
        _toPlay.value = null
    }

    private fun load() {
        _state.value = MovieState.Loading
        loading?.cancel()
        loading = fetch()
    }

    private fun fetch(): Job =
        viewModelScope.launch {
            _state.value = try {
                val movie = client.title(movieId) as? MovieDetail
                    ?: throw ServerUnreachableException("$movieId is not a Movie")
                MovieState.Loaded(movie)
            } catch (e: ServerUnreachableException) {
                MovieState.ServerNotFound(client.address)
            }
        }
}

/** "Resume from 30:30", or "Resume from 1:02:03" past the hour. */
fun resumeLabel(positionSeconds: Double): String {
    val total = positionSeconds.toLong()
    val hours = total / 3600
    val minutes = total % 3600 / 60
    val seconds = total % 60
    val time = if (hours > 0) "%d:%02d:%02d".format(hours, minutes, seconds) else "%d:%02d".format(minutes, seconds)
    return "Resume from $time"
}
