package com.mytvflix.tv

import com.mytvflix.tv.library.MovieState
import com.mytvflix.tv.library.MovieViewModel
import com.mytvflix.tv.library.resumeLabel
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.Watchable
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class MovieViewModelTest {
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

    private fun version(id: String, height: Int) = """
        {"id":"$id","fileName":"Black Gold ${height}p.mkv","path":"Black Gold ${height}p.mkv","size":1500,
         "durationSeconds":8520,"width":${height * 16 / 9},"height":$height,"audioTracks":[],"subtitleTracks":[],
         "streamUrl":"/v1/versions/$id/stream"}
    """

    private val blackGold = """
        {"id":"m1","kind":"movie","title":"Black Gold","year":2026,"posterUrl":"/v1/artwork/p1",
         "backgroundUrl":"/v1/artwork/b1","description":"An oil-field drama.","rating":7.4,
         "runtimeMinutes":142,"genres":["Drama","Thriller"],"streamUrl":"/v1/titles/m1/stream",
         "versions":[${version("v1080", 1080)},${version("v720", 720)}]}
    """

    private val MovieViewModel.loaded get() = state.value as MovieState.Loaded

    @Test
    fun `the Movie page shows the Movie's details from the Server`() = runTest(dispatcher) {
        routes.json("/v1/titles/m1", blackGold)

        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()

        val movie = viewModel.loaded.movie
        assertEquals("Black Gold", movie.title)
        assertEquals(2026, movie.year)
        assertEquals(server.url("/v1/artwork/b1").toString(), movie.info.backgroundUrl)
        assertEquals(server.url("/v1/artwork/p1").toString(), movie.posterUrl)
        assertEquals("An oil-field drama.", movie.info.description)
        assertEquals(7.4, movie.info.rating!!, 0.0)
        assertEquals(142, movie.info.runtimeMinutes)
        assertEquals(listOf("Drama", "Thriller"), movie.info.genres)
        assertEquals("/v1/titles/m1", server.takeRequest().url.encodedPath)
    }

    @Test
    fun `Play plays the Movie's best Version`() = runTest(dispatcher) {
        routes.json("/v1/titles/m1", blackGold)
        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()

        assertTrue(viewModel.loaded.canPlay)
        viewModel.play()

        assertEquals(server.url("/v1/versions/v1080/stream").toString(), viewModel.toPlay.value?.version?.streamUrl)
        viewModel.onPlayHandled()
        assertNull(viewModel.toPlay.value)
    }

    @Test
    fun `a Movie with no Match still shows its name and Play`() = runTest(dispatcher) {
        routes.json(
            "/v1/titles/m2",
            """
            {"id":"m2","kind":"movie","title":"Home Video Birthday","year":null,"posterUrl":"/v1/artwork/f1",
             "backgroundUrl":"/v1/artwork/f1","description":null,"rating":null,"runtimeMinutes":null,"genres":[],
             "versions":[${version("v1", 720)}]}
            """,
        )

        val viewModel = MovieViewModel(client(), "m2")
        advanceUntilIdle()

        val movie = viewModel.loaded.movie
        assertEquals("Home Video Birthday", movie.displayName)
        assertNull(movie.info.description)
        assertNull(movie.info.rating)
        assertEquals(emptyList<String>(), movie.info.genres)
        assertTrue(viewModel.loaded.canPlay)
    }

    @Test
    fun `an unreachable Server shows the Server can't be found, and trying again loads the Movie`() = runTest(dispatcher) {
        routes.status("/v1/titles/m1", 503)
        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()
        assertTrue(viewModel.state.value is MovieState.ServerNotFound)

        routes.json("/v1/titles/m1", blackGold)
        viewModel.tryAgain()
        advanceUntilIdle()

        assertEquals("Black Gold", viewModel.loaded.movie.title)
    }

    private fun blackGoldWith(watchState: String) = blackGold.trimEnd().removeSuffix("}") + ",$watchState}"

    @Test
    fun `with no Watch Progress the Movie page offers Play, which starts at the beginning`() = runTest(dispatcher) {
        routes.json("/v1/titles/m1", blackGoldWith(""""watched":false,"progress":null"""))
        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()

        assertNull(viewModel.loaded.resumeAt)
        viewModel.play()

        val playback = viewModel.toPlay.value!!
        assertEquals(Watchable.Movie("m1"), playback.item)
        assertEquals(0.0, playback.startAtSeconds, 0.0)
    }

    @Test
    fun `with Watch Progress the Movie page offers Resume, which starts where the household stopped`() = runTest(dispatcher) {
        routes.json(
            "/v1/titles/m1",
            blackGoldWith(""""watched":false,"progress":{"positionSeconds":1830,"durationSeconds":8520}"""),
        )
        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()

        assertEquals(1830.0, viewModel.loaded.resumeAt!!, 0.0)
        assertEquals("Resume from 30:30", resumeLabel(viewModel.loaded.resumeAt!!))
        viewModel.play()

        val playback = viewModel.toPlay.value!!
        assertEquals(Watchable.Movie("m1"), playback.item)
        assertEquals(server.url("/v1/versions/v1080/stream").toString(), playback.version.streamUrl)
        assertEquals(1830.0, playback.startAtSeconds, 0.0)
    }

    @Test
    fun `a Watched Movie is marked Watched on its page`() = runTest(dispatcher) {
        routes.json("/v1/titles/m1", blackGoldWith(""""watched":true,"progress":null"""))
        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()

        assertTrue(viewModel.loaded.movie.watched)
        assertNull(viewModel.loaded.resumeAt)
    }

    @Test
    fun `coming back to the Movie page after playing shows the new Watch Progress`() = runTest(dispatcher) {
        routes.json("/v1/titles/m1", blackGoldWith(""""watched":false,"progress":null"""))
        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()

        routes.json(
            "/v1/titles/m1",
            blackGoldWith(""""watched":false,"progress":{"positionSeconds":600,"durationSeconds":8520}"""),
        )
        viewModel.refresh()
        advanceUntilIdle()

        assertEquals(600.0, viewModel.loaded.resumeAt!!, 0.0)
    }

    @Test
    fun `Start over plays from the beginning even when Watch Progress exists, with header metadata`() = runTest(dispatcher) {
        routes.json(
            "/v1/titles/m1",
            blackGoldWith(""""watched":false,"progress":{"positionSeconds":1830,"durationSeconds":8520}"""),
        )
        val viewModel = MovieViewModel(client(), "m1")
        advanceUntilIdle()

        viewModel.playFromStart()

        val playback = viewModel.toPlay.value!!
        assertEquals(0.0, playback.startAtSeconds, 0.0)
        assertEquals("Black Gold", playback.title)
        assertEquals("2026", playback.subtitle)
        assertEquals("1080p", playback.version.qualityBadge)
    }
}
