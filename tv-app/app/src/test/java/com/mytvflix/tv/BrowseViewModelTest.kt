package com.mytvflix.tv

import com.mytvflix.tv.library.BrowseAction
import com.mytvflix.tv.library.BrowseGrid
import com.mytvflix.tv.library.BrowseViewModel
import com.mytvflix.tv.server.BrowseSort
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.TitleKind
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class BrowseViewModelTest {
    private val server = MockWebServer()
    private val dispatcher = StandardTestDispatcher()
    private lateinit var routes: FakeServerRoutes

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        routes = server.routes()
        server.start()
        routes.json(
            "/v1/genres",
            """{"items":[
              {"name":"Action","movieCount":2,"seriesCount":0},
              {"name":"Drama","movieCount":1,"seriesCount":1},
              {"name":"Mystery","movieCount":0,"seriesCount":1}
            ]}""",
        )
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
        server.close()
    }

    private fun client() = HttpServerClient(server.url("/").toString(), ioDispatcher = dispatcher)

    private fun summary(id: String, kind: String, title: String) =
        """{"id":"$id","kind":"$kind","title":"$title","year":null,"posterUrl":"/v1/artwork/$id"}"""

    /** The Server's answer for one page of a Browse list. */
    private fun page(
        path: String,
        titles: List<String>,
        sort: String = "title",
        genre: String? = null,
        offset: Int = 0,
        total: Int = titles.size,
    ) {
        val kind = if (path == "/v1/series") "series" else "movie"
        val query = buildMap {
            put("sort", sort)
            genre?.let { put("genre", it) }
            put("offset", "$offset")
            put("limit", "${BrowseViewModel.PAGE_SIZE}")
        }
        val items = titles.joinToString(",") { summary(it.lowercase().replace(" ", "-"), kind, it) }
        routes.json(path, query, """{"items":[$items],"offset":$offset,"limit":${BrowseViewModel.PAGE_SIZE},"total":$total}""")
    }

    private val BrowseViewModel.grid get() = state.value.grid as BrowseGrid.Loaded
    private val BrowseViewModel.names get() = grid.titles.map { it.title }

    @Test
    fun `Browse all Movies shows every Movie A–Z, and the genres Movies have`() = runTest(dispatcher) {
        page("/v1/movies", listOf("Amaran", "Black Gold", "Coolie"))

        val viewModel = BrowseViewModel(client(), TitleKind.Movie)
        assertTrue(viewModel.state.value.grid is BrowseGrid.Loading)
        advanceUntilIdle()

        assertEquals(listOf("Amaran", "Black Gold", "Coolie"), viewModel.names)
        assertEquals(server.url("/v1/artwork/amaran").toString(), viewModel.grid.titles[0].posterUrl)
        assertEquals(BrowseSort.Title, viewModel.state.value.sort)
        assertNull(viewModel.state.value.genre)
        assertEquals(listOf("Action", "Drama"), viewModel.state.value.genres)
    }

    @Test
    fun `changing the sort order reloads the grid newest first`() = runTest(dispatcher) {
        page("/v1/movies", listOf("Amaran", "Black Gold", "Coolie"))
        page("/v1/movies", listOf("Black Gold", "Coolie", "Amaran"), sort = "added")
        val viewModel = BrowseViewModel(client(), TitleKind.Movie)
        advanceUntilIdle()

        viewModel.sortBy(BrowseSort.Added)

        assertEquals(BrowseSort.Added, viewModel.state.value.sort)
        assertTrue(viewModel.state.value.grid is BrowseGrid.Loading)
        advanceUntilIdle()
        assertEquals(listOf("Black Gold", "Coolie", "Amaran"), viewModel.names)

        viewModel.sortBy(BrowseSort.Title)
        advanceUntilIdle()
        assertEquals(listOf("Amaran", "Black Gold", "Coolie"), viewModel.names)
    }

    @Test
    fun `choosing a genre reloads the grid with only that genre, keeping the sort order`() = runTest(dispatcher) {
        page("/v1/movies", listOf("Amaran", "Black Gold", "Coolie"))
        page("/v1/movies", listOf("Black Gold", "Coolie", "Amaran"), sort = "added")
        page("/v1/movies", listOf("Coolie", "Amaran"), sort = "added", genre = "Action")
        val viewModel = BrowseViewModel(client(), TitleKind.Movie)
        viewModel.sortBy(BrowseSort.Added)
        advanceUntilIdle()

        viewModel.filterBy("Action")
        advanceUntilIdle()

        assertEquals("Action", viewModel.state.value.genre)
        assertEquals(BrowseSort.Added, viewModel.state.value.sort)
        assertEquals(listOf("Coolie", "Amaran"), viewModel.names)

        viewModel.filterBy(null)
        advanceUntilIdle()
        assertNull(viewModel.state.value.genre)
        assertEquals(listOf("Black Gold", "Coolie", "Amaran"), viewModel.names)
    }

    @Test
    fun `a genre with spaces and an ampersand reaches the Server intact`() = runTest(dispatcher) {
        page("/v1/series", listOf("Dark"))
        page("/v1/series", listOf("Andor"), genre = "Sci-Fi & Fantasy")
        val viewModel = BrowseViewModel(client(), TitleKind.Series)

        viewModel.filterBy("Sci-Fi & Fantasy")
        advanceUntilIdle()

        assertEquals(listOf("Andor"), viewModel.names)
    }

    @Test
    fun `Browse all Series lists Series and the genres Series have`() = runTest(dispatcher) {
        page("/v1/series", listOf("Dark", "Vikings"))

        val viewModel = BrowseViewModel(client(), TitleKind.Series)
        advanceUntilIdle()

        assertEquals(listOf("Dark", "Vikings"), viewModel.names)
        assertEquals(listOf("Drama", "Mystery"), viewModel.state.value.genres)
    }

    @Test
    fun `scrolling to the end of the grid loads the next page, once`() = runTest(dispatcher) {
        val first = (1..BrowseViewModel.PAGE_SIZE).map { "Movie %03d".format(it) }
        val second = listOf("Movie 061", "Movie 062")
        page("/v1/movies", first, total = 62)
        page("/v1/movies", second, offset = BrowseViewModel.PAGE_SIZE, total = 62)
        val viewModel = BrowseViewModel(client(), TitleKind.Movie)
        advanceUntilIdle()
        assertTrue(viewModel.grid.hasMore)

        viewModel.loadMore()
        viewModel.loadMore()
        advanceUntilIdle()

        assertEquals(first + second, viewModel.names)
        assertFalse(viewModel.grid.hasMore)
        viewModel.loadMore()
        advanceUntilIdle()
        assertEquals(62, viewModel.names.size)
        // Genres, the first page and the second page: nothing asked twice.
        assertEquals(3, server.requestCount)
    }

    @Test
    fun `a page still loading for the old sort order is not added to the new grid`() = runTest(dispatcher) {
        page("/v1/movies", (1..BrowseViewModel.PAGE_SIZE).map { "Movie %03d".format(it) }, total = 61)
        page("/v1/movies", listOf("Movie 061"), offset = BrowseViewModel.PAGE_SIZE, total = 61)
        page("/v1/movies", listOf("Newest"), sort = "added")
        val viewModel = BrowseViewModel(client(), TitleKind.Movie)
        advanceUntilIdle()

        viewModel.loadMore()
        viewModel.sortBy(BrowseSort.Added)
        advanceUntilIdle()

        assertEquals(listOf("Newest"), viewModel.names)
    }

    @Test
    fun `picking a Movie opens its Movie page, and a Series its Series page`() = runTest(dispatcher) {
        page("/v1/movies", listOf("Amaran"))
        page("/v1/series", listOf("Dark"))
        val movies = BrowseViewModel(client(), TitleKind.Movie)
        val series = BrowseViewModel(client(), TitleKind.Series)
        advanceUntilIdle()

        movies.select(movies.grid.titles[0])
        series.select(series.grid.titles[0])

        assertEquals(BrowseAction.OpenMovie("amaran"), movies.action.value)
        assertEquals(BrowseAction.OpenSeries("dark"), series.action.value)
        movies.onActionHandled()
        assertNull(movies.action.value)
    }

    @Test
    fun `an unreachable Server shows the Server can't be found, and trying again loads the grid`() = runTest(dispatcher) {
        routes.status("/v1/movies", 503)
        routes.status("/v1/genres", 503)
        val viewModel = BrowseViewModel(client(), TitleKind.Movie)
        advanceUntilIdle()
        assertEquals(BrowseGrid.ServerNotFound(client().address), viewModel.state.value.grid)

        page("/v1/movies", listOf("Amaran"))
        routes.json("/v1/genres", """{"items":[{"name":"Action","movieCount":1,"seriesCount":0}]}""")
        viewModel.tryAgain()
        advanceUntilIdle()

        assertEquals(listOf("Amaran"), viewModel.names)
        assertEquals(listOf("Action"), viewModel.state.value.genres)
    }
}
