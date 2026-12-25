package com.mytvflix.tv

import com.mytvflix.tv.library.SearchAction
import com.mytvflix.tv.library.SearchResults
import com.mytvflix.tv.library.SearchSort
import com.mytvflix.tv.library.SearchViewModel
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.TitleKind
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SearchViewModelTest {
    private val server = MockWebServer()
    private val dispatcher = StandardTestDispatcher()
    private lateinit var routes: FakeServerRoutes

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        routes = server.routes()
        server.start()
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
        server.close()
    }

    private fun client() = HttpServerClient(server.url("/").toString(), ioDispatcher = dispatcher)

    /** The Server's search results for [query]: "Title/kind" pairs, e.g. "Dark/series". */
    private fun results(query: String, vararg titles: String) {
        val items = titles.joinToString(",") {
            val (title, kind) = it.split("/")
            """{"id":"${title.lowercase().replace(" ", "-")}","kind":"$kind","title":"$title","year":null,"posterUrl":null}"""
        }
        routes.json(
            "/v1/search",
            mapOf("q" to query, "offset" to "0", "limit" to "${SearchViewModel.RESULT_LIMIT}"),
            """{"query":"$query","items":[$items],"offset":0,"limit":${SearchViewModel.RESULT_LIMIT},"total":${titles.size}}""",
        )
    }

    private fun SearchViewModel.type(text: String) = text.forEach { type(it) }

    private val SearchViewModel.found get() = (state.value.results as SearchResults.Found).titles.map { it.title }

    @Test
    fun `results update as you type, with Movies and Series together`() = runTest(dispatcher) {
        results("g", "Gold Rush/series", "Black Gold/movie", "Amaran Gangs/movie")
        results("gold", "Gold Rush/series", "Black Gold/movie")
        val viewModel = SearchViewModel(client())
        assertEquals(SearchResults.Idle, viewModel.state.value.results)

        viewModel.type("g")
        advanceUntilIdle()
        assertEquals("g", viewModel.state.value.query)
        assertEquals(listOf("Gold Rush", "Black Gold", "Amaran Gangs"), viewModel.found)

        viewModel.type("old")
        advanceUntilIdle()
        assertEquals("gold", viewModel.state.value.query)
        assertEquals(listOf("Gold Rush", "Black Gold"), viewModel.found)
    }

    @Test
    fun `typing quickly asks the Server once, for what has been typed`() = runTest(dispatcher) {
        results("gold", "Black Gold/movie")
        val viewModel = SearchViewModel(client())

        viewModel.type("gold")
        advanceUntilIdle()

        assertEquals(listOf("Black Gold"), viewModel.found)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `deleting a letter searches again, and clearing the query shows no results without asking the Server`() =
        runTest(dispatcher) {
            results("dark", "Dark/series")
            results("dar", "Dark/series", "Daredevil/series")
            val viewModel = SearchViewModel(client())
            viewModel.type("dark")
            advanceUntilIdle()

            viewModel.backspace()
            advanceUntilIdle()
            assertEquals("dar", viewModel.state.value.query)
            assertEquals(listOf("Dark", "Daredevil"), viewModel.found)

            viewModel.clear()
            advanceUntilIdle()
            assertEquals("", viewModel.state.value.query)
            assertEquals(SearchResults.Idle, viewModel.state.value.results)
            assertEquals(2, server.requestCount)
        }

    @Test
    fun `spaces alone search for nothing`() = runTest(dispatcher) {
        val viewModel = SearchViewModel(client())

        viewModel.type("  ")
        advanceUntilIdle()

        assertEquals(SearchResults.Idle, viewModel.state.value.results)
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `a title not in the Library finds nothing`() = runTest(dispatcher) {
        results("interstellar")
        val viewModel = SearchViewModel(client())

        viewModel.type("interstellar")
        advanceUntilIdle()

        assertEquals(SearchResults.Found("interstellar", emptyList(), total = 0), viewModel.state.value.results)
    }

    @Test
    fun `a query with spaces and accents reaches the Server intact`() = runTest(dispatcher) {
        results("amélie & co", "Amélie/movie")
        val viewModel = SearchViewModel(client())

        viewModel.type("amélie & co")
        advanceUntilIdle()

        assertEquals(listOf("Amélie"), viewModel.found)
    }

    @Test
    fun `picking a result opens its Movie or Series page`() = runTest(dispatcher) {
        results("d", "Dark/series", "Devara/movie")
        val viewModel = SearchViewModel(client())
        viewModel.type("d")
        advanceUntilIdle()
        val (dark, devara) = (viewModel.state.value.results as SearchResults.Found).titles

        viewModel.select(dark)
        assertEquals(SearchAction.OpenSeries("dark"), viewModel.action.value)
        viewModel.onActionHandled()
        viewModel.select(devara)
        assertEquals(SearchAction.OpenMovie("devara"), viewModel.action.value)
        viewModel.onActionHandled()
        assertNull(viewModel.action.value)
    }

    @Test
    fun `an unreachable Server shows the Server can't be found, and trying again searches again`() = runTest(dispatcher) {
        routes.status("/v1/search", 503)
        val viewModel = SearchViewModel(client())
        viewModel.type("dark")
        advanceUntilIdle()
        assertEquals(SearchResults.ServerNotFound(client().address), viewModel.state.value.results)

        results("dark", "Dark/series")
        viewModel.tryAgain()
        advanceUntilIdle()

        assertEquals(listOf("Dark"), viewModel.found)
    }

    @Test
    fun `voice search replaces what was typed and searches straight away`() = runTest(dispatcher) {
        results("xy")
        results("Black Gold", "Black Gold/movie")
        val viewModel = SearchViewModel(client())
        viewModel.type("xy")
        advanceUntilIdle()

        viewModel.spoke("  Black Gold ")
        runCurrent() // no typing pause

        assertEquals("Black Gold", viewModel.state.value.query)
        assertEquals(listOf("Black Gold"), viewModel.found)
    }

    @Test
    fun `saying nothing leaves the query as it was`() = runTest(dispatcher) {
        results("xy")
        val viewModel = SearchViewModel(client())
        viewModel.type("xy")
        advanceUntilIdle()

        viewModel.spoke("   ")
        advanceUntilIdle()

        assertEquals("xy", viewModel.state.value.query)
    }

    @Test
    fun `search results can be filtered by Movies or Series and sorted A to Z`() = runTest(dispatcher) {
        results("d", "The Dark/series", "Devara/movie", "Arrival Dawn/movie")
        val viewModel = SearchViewModel(client())
        viewModel.type("d")
        advanceUntilIdle()

        val found = viewModel.state.value.results as SearchResults.Found
        assertEquals(listOf("The Dark", "Devara", "Arrival Dawn"), viewModel.state.value.visibleTitles(found).map { it.title })

        viewModel.filterByKind(TitleKind.Movie)
        assertEquals(listOf("Devara", "Arrival Dawn"), viewModel.state.value.visibleTitles(found).map { it.title })

        viewModel.sortBy(SearchSort.Title)
        assertEquals(listOf("Arrival Dawn", "Devara"), viewModel.state.value.visibleTitles(found).map { it.title })

        viewModel.filterByKind(null)
        assertEquals(listOf("Arrival Dawn", "The Dark", "Devara"), viewModel.state.value.visibleTitles(found).map { it.title })
    }
}
