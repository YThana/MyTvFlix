package com.mytvflix.tv.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.server.TitleSummary
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

sealed interface SearchResults {
    /** Nothing typed yet (or only spaces): nothing to show. */
    data object Idle : SearchResults

    /** The Movies and Series matching [query], best first; [total] counts them all, [titles] the first ones. */
    data class Found(val query: String, val titles: List<TitleSummary>, val total: Int) : SearchResults

    /** The Server at [address] did not answer: it may be off, asleep or off the Wi-Fi. */
    data class ServerNotFound(val address: String) : SearchResults
}

/** What has been typed, and the results. Results for an earlier query stay on screen until the new ones arrive. */
data class SearchState(val query: String = "", val results: SearchResults = SearchResults.Idle)

/** What the Search screen should do after the viewer picks a result. */
sealed interface SearchAction {
    data class OpenMovie(val movieId: String) : SearchAction
    data class OpenSeries(val seriesId: String) : SearchAction
}

/**
 * Screen logic for Search: the viewer types on the on-screen keyboard and the matching Movies
 * and Series update as they type. The Server is asked once typing pauses briefly, so a quick
 * word costs one request; an answer for an older query never replaces a newer one.
 */
class SearchViewModel(private val client: ServerClient) : ViewModel() {
    private val _state = MutableStateFlow(SearchState())
    val state: StateFlow<SearchState> = _state.asStateFlow()

    private val _action = MutableStateFlow<SearchAction?>(null)
    val action: StateFlow<SearchAction?> = _action.asStateFlow()

    private var searching: Job? = null

    /** One key of the on-screen keyboard: a letter, digit or space. */
    fun type(char: Char) = changeQuery(_state.value.query + char)

    fun backspace() = changeQuery(_state.value.query.dropLast(1))

    fun clear() = changeQuery("")

    /**
     * What the viewer said into voice search: it replaces the query and is searched at once (no typing
     * pause: the whole query arrives together). Saying nothing changes nothing.
     */
    fun spoke(text: String) {
        val query = text.trim()
        if (query.isEmpty() || query == _state.value.query) return
        _state.update { it.copy(query = query) }
        search(query, pause = 0)
    }

    fun tryAgain() = search(_state.value.query, pause = 0)

    /** A Movie opens its Movie page; a Series opens its Series page. */
    fun select(title: TitleSummary) {
        _action.value = when (title.kind) {
            TitleKind.Movie -> SearchAction.OpenMovie(title.id)
            TitleKind.Series -> SearchAction.OpenSeries(title.id)
        }
    }

    /** Call once the screen has acted on [action]. */
    fun onActionHandled() {
        _action.value = null
    }

    private fun changeQuery(query: String) {
        if (query == _state.value.query) return
        _state.update { it.copy(query = query) }
        search(query, pause = TYPING_PAUSE_MS)
    }

    private fun search(query: String, pause: Long) {
        searching?.cancel()
        if (query.isBlank()) {
            _state.update { it.copy(results = SearchResults.Idle) }
            return
        }
        searching = viewModelScope.launch {
            delay(pause)
            val results = try {
                val page = client.search(query.trim(), offset = 0, limit = RESULT_LIMIT)
                SearchResults.Found(query.trim(), page.items, page.total)
            } catch (e: ServerUnreachableException) {
                SearchResults.ServerNotFound(client.address)
            }
            _state.update { it.copy(results = results) }
        }
    }

    companion object {
        /** Results shown at most: typing more narrows them down. */
        const val RESULT_LIMIT = 60

        /** How long typing must pause before the Server is asked. */
        const val TYPING_PAUSE_MS = 250L
    }
}
