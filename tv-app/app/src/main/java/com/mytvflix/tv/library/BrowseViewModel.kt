package com.mytvflix.tv.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.server.BrowseSort
import com.mytvflix.tv.server.Page
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.server.TitleSummary
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** The Browse-all grid's contents. */
sealed interface BrowseGrid {
    data object Loading : BrowseGrid

    /** The Titles loaded so far, in order; [total] is how many match the sort and genre in all. */
    data class Loaded(val titles: List<TitleSummary>, val total: Int) : BrowseGrid {
        val hasMore: Boolean get() = titles.size < total
    }

    /** The Server at [address] did not answer: it may be off, asleep or off the Wi-Fi. */
    data class ServerNotFound(val address: String) : BrowseGrid
}

/**
 * Browse all Movies or all Series. [genres] are the ones at least one Title of this [kind] has;
 * [genre] null means every genre.
 */
data class BrowseState(
    val kind: TitleKind,
    val sort: BrowseSort = BrowseSort.Title,
    val genre: String? = null,
    val genres: List<String> = emptyList(),
    val grid: BrowseGrid = BrowseGrid.Loading,
)

/** What the Browse-all screen should do after the viewer picks a Title. */
sealed interface BrowseAction {
    data class OpenMovie(val movieId: String) : BrowseAction
    data class OpenSeries(val seriesId: String) : BrowseAction
}

/**
 * Screen logic for Browse all: a grid of every Movie (or every Series), A–Z or newest first,
 * optionally of one genre. The grid loads a page at a time as the viewer scrolls down.
 */
class BrowseViewModel(private val client: ServerClient, kind: TitleKind) : ViewModel() {
    private val _state = MutableStateFlow(BrowseState(kind))
    val state: StateFlow<BrowseState> = _state.asStateFlow()

    private val _action = MutableStateFlow<BrowseAction?>(null)
    val action: StateFlow<BrowseAction?> = _action.asStateFlow()

    private var loading: Job? = null

    init {
        loadGenres()
        reload()
    }

    /** A–Z or newest first: the grid starts again from the top. */
    fun sortBy(sort: BrowseSort) {
        if (sort == _state.value.sort) return
        _state.update { it.copy(sort = sort) }
        reload()
    }

    /** Only Titles of [genre], or every Title when null: the grid starts again from the top. */
    fun filterBy(genre: String?) {
        if (genre == _state.value.genre) return
        _state.update { it.copy(genre = genre) }
        reload()
    }

    /** Call as the viewer nears the end of the grid: fetches the next page, if there is one. */
    fun loadMore() {
        val s = _state.value
        val grid = s.grid as? BrowseGrid.Loaded ?: return
        if (!grid.hasMore || loading?.isActive == true) return
        loading = viewModelScope.launch {
            try {
                val page = fetch(s, offset = grid.titles.size)
                _state.update {
                    // Only onto the grid it was asked for (the sort or genre may have changed meanwhile).
                    if (it.sort != s.sort || it.genre != s.genre || it.grid != grid) it
                    else it.copy(grid = BrowseGrid.Loaded(grid.titles + page.items, page.total))
                }
            } catch (e: ServerUnreachableException) {
                _state.update { it.copy(grid = BrowseGrid.ServerNotFound(client.address)) }
            }
        }
    }

    fun tryAgain() {
        if (_state.value.genres.isEmpty()) loadGenres()
        reload()
    }

    /** A Movie opens its Movie page; a Series opens its Series page. */
    fun select(title: TitleSummary) {
        _action.value = when (title.kind) {
            TitleKind.Movie -> BrowseAction.OpenMovie(title.id)
            TitleKind.Series -> BrowseAction.OpenSeries(title.id)
        }
    }

    /** Call once the screen has acted on [action]. */
    fun onActionHandled() {
        _action.value = null
    }

    private fun loadGenres() {
        viewModelScope.launch {
            try {
                val kind = _state.value.kind
                val genres = client.genres().filter { it.countOf(kind) > 0 }.map { it.name }
                _state.update { it.copy(genres = genres) }
            } catch (e: ServerUnreachableException) {
                // The grid reports the Server is gone; the genre choice just stays empty.
            }
        }
    }

    /** Starts the grid again from the top for the current sort and genre. */
    private fun reload() {
        loading?.cancel()
        _state.update { it.copy(grid = BrowseGrid.Loading) }
        loading = viewModelScope.launch {
            // Fetched outside update(): its lambda runs again whenever the state changed meanwhile.
            val grid = try {
                val page = fetch(_state.value, offset = 0)
                BrowseGrid.Loaded(page.items, page.total)
            } catch (e: ServerUnreachableException) {
                BrowseGrid.ServerNotFound(client.address)
            }
            _state.update { it.copy(grid = grid) }
        }
    }

    private suspend fun fetch(s: BrowseState, offset: Int): Page<TitleSummary> = when (s.kind) {
        TitleKind.Movie -> client.movies(offset, PAGE_SIZE, s.sort, s.genre)
        TitleKind.Series -> client.series(offset, PAGE_SIZE, s.sort, s.genre)
    }

    companion object {
        /** Titles fetched at a time: a few screens of posters. */
        const val PAGE_SIZE = 60
    }
}
