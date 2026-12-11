package com.mytvflix.tv

import com.mytvflix.tv.library.HomeAction
import com.mytvflix.tv.library.HomeState
import com.mytvflix.tv.library.HomeViewModel
import com.mytvflix.tv.library.TvAppUpdateState
import com.mytvflix.tv.player.EpisodeOf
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
class HomeViewModelTest {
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

    private fun client(baseUrl: String = server.url("/").toString()) =
        HttpServerClient(baseUrl, ioDispatcher = dispatcher)

    private val blackGold = """{"id":"m1","kind":"movie","title":"Black Gold","year":2026,"posterUrl":"/v1/artwork/p1"}"""
    private val homeVideo = """{"id":"m2","kind":"movie","title":"Home Video Birthday","year":null,"posterUrl":null}"""
    private val breakingBad = """{"id":"s1","kind":"series","title":"Breaking Bad","year":2008,"posterUrl":"/v1/artwork/p2"}"""
    private val featuredBlackGold = """
        {"id":"m1","kind":"movie","title":"Black Gold","year":2026,"posterUrl":"/v1/artwork/p1",
         "backgroundUrl":"/v1/artwork/b1","description":"An oil-field drama.","rating":7.4,
         "runtimeMinutes":142,"genres":["Drama","Thriller"]}
    """

    private fun home(featured: String?, vararg rows: Pair<String, String>) {
        val rowsJson = rows.joinToString(",") { (id, items) ->
            // "recently-added" -> "Recently Added"
            val title = id.split("-").joinToString(" ") { it.replaceFirstChar(Char::uppercase) }
            """{"id":"$id","title":"$title","items":[$items]}"""
        }
        routes.json("/v1/home", """{"featured":${featured ?: "null"},"rows":[$rowsJson]}""")
    }

    private fun movie(id: String, title: String) = routes.json(
        "/v1/titles/$id",
        """
        {"id":"$id","kind":"movie","title":"$title","year":2026,"versions":[
          {"id":"v1","fileName":"$title (2026).mkv","path":"$title (2026).mkv","size":1500,
           "durationSeconds":7200.5,"width":1920,"height":1080,"audioTracks":[],"subtitleTracks":[],
           "streamUrl":"/v1/versions/v1/stream"}
        ]}
        """,
    )

    private val HomeViewModel.loaded get() = state.value as HomeState.Loaded

    @Test
    fun `Home shows the featured Title and the Server's rows in order`() = runTest(dispatcher) {
        home(
            featuredBlackGold,
            "recently-added" to "$blackGold,$breakingBad",
            "movies" to "$blackGold,$homeVideo",
            "series" to breakingBad,
        )

        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        val rows = viewModel.loaded.rows
        assertEquals(listOf("recently-added", "movies", "series"), rows.map { it.id })
        assertEquals(listOf("Recently Added", "Movies", "Series"), rows.map { it.title })
        assertEquals(listOf("Black Gold (2026)", "Breaking Bad (2008)"), rows[0].items.map { it.displayName })
        assertEquals(listOf("Black Gold (2026)", "Home Video Birthday"), rows[1].items.map { it.displayName })
        assertEquals(listOf("Breaking Bad (2008)"), rows[2].items.map { it.displayName })
        assertEquals(listOf(server.url("/v1/artwork/p1").toString(), null), rows[1].items.map { it.posterUrl })

        val featured = viewModel.loaded.featured!!
        assertEquals("Black Gold (2026)", featured.title.displayName)
        assertEquals(server.url("/v1/artwork/b1").toString(), featured.backgroundUrl)
        assertEquals("An oil-field drama.", featured.description)
        assertEquals(7.4, featured.rating!!, 0.0)
        assertEquals(142, featured.runtimeMinutes)
        assertEquals(listOf("Drama", "Thriller"), featured.genres)
        assertEquals("/v1/home", server.takeRequest().url.encodedPath)
    }

    @Test
    fun `offers to update when the Server has a newer version than this TV App (#13, #16)`() = runTest(dispatcher) {
        home(featuredBlackGold, "movies" to blackGold)
        routes.json("/v1/server", """{"id":"mac","name":"Mac mini","version":"0.3.0"}""")

        val behind = HomeViewModel(client(), appVersion = "0.2.0")
        val same = HomeViewModel(client(), appVersion = "0.3.0")
        val ahead = HomeViewModel(client(), appVersion = "0.4.0")
        advanceUntilIdle()

        assertEquals(TvAppUpdateState.Available("0.3.0"), behind.updateState.value)
        assertEquals(TvAppUpdateState.UpToDate, same.updateState.value)
        assertEquals(
            TvAppUpdateState.ServerOutOfDate("This TV App is newer than MyTvFlix on the computer: update MyTvFlix there."),
            ahead.updateState.value,
        )
    }

    @Test
    fun `an empty Library has no featured Title and no rows`() = runTest(dispatcher) {
        home(featured = null)

        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        assertNull(viewModel.loaded.featured)
        assertEquals(emptyList<Any>(), viewModel.loaded.rows)
    }

    @Test
    fun `picking a Movie opens its Movie page`() = runTest(dispatcher) {
        home(featuredBlackGold, "movies" to blackGold)
        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        viewModel.select(viewModel.loaded.rows[0].items.single())

        assertEquals(HomeAction.OpenMovie("m1"), viewModel.action.value)
        viewModel.onActionHandled()
        assertNull(viewModel.action.value)
    }

    @Test
    fun `picking a Series opens it`() = runTest(dispatcher) {
        home(featuredBlackGold, "series" to breakingBad)
        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        viewModel.select(viewModel.loaded.rows[0].items.single())

        assertEquals(HomeAction.OpenSeries("s1"), viewModel.action.value)
    }

    @Test
    fun `Play on the featured Movie plays its best Version`() = runTest(dispatcher) {
        home(featuredBlackGold, "movies" to blackGold)
        movie("m1", "Black Gold")
        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        viewModel.play(viewModel.loaded.featured!!.title)
        advanceUntilIdle()

        val play = viewModel.action.value as HomeAction.Play
        assertEquals(server.url("/v1/versions/v1/stream").toString(), play.playback.version.streamUrl)
    }

    @Test
    fun `returning to Home shows Titles added to the Library meanwhile, without a Loading flash`() = runTest(dispatcher) {
        home(featuredBlackGold, "movies" to blackGold)
        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        home(featuredBlackGold, "movies" to "$blackGold,$homeVideo", "series" to breakingBad)
        viewModel.refresh()

        // The old rows stay on screen while the new ones load.
        assertEquals(listOf("movies"), viewModel.loaded.rows.map { it.id })
        advanceUntilIdle()
        assertEquals(listOf("movies", "series"), viewModel.loaded.rows.map { it.id })
        assertEquals(listOf("Black Gold (2026)", "Home Video Birthday"), viewModel.loaded.rows[0].items.map { it.displayName })
    }

    @Test
    fun `returning to Home while it is still loading does not ask the Server twice`() = runTest(dispatcher) {
        home(featuredBlackGold, "movies" to blackGold)
        val viewModel = HomeViewModel(client())

        viewModel.refresh()
        advanceUntilIdle()

        assertEquals(1, server.requestCount)
        assertEquals(listOf("movies"), viewModel.loaded.rows.map { it.id })
    }

    // ---- Continue Watching ----

    private val continueBlackGold =
        """{"id":"m1","kind":"movie","title":"Black Gold","year":2026,"posterUrl":"/v1/artwork/p1",
            "progress":{"positionSeconds":1830,"durationSeconds":7200},"episode":null}"""

    private fun continueDark(episodeId: String, season: Int, episode: Int, progress: String) =
        """{"id":"s2","kind":"series","title":"Dark","year":2017,"posterUrl":"/v1/artwork/p3","progress":$progress,
            "episode":{"id":"$episodeId","season":$season,"episode":$episode,"name":"Secrets","thumbnailUrl":"/v1/artwork/t1",
              "watched":false,"progress":$progress,"streamUrl":"/v1/episodes/$episodeId/stream","versions":[
                {"id":"v-$episodeId","fileName":"Dark S0${season}E0$episode.mkv","path":"Dark/S0${season}E0$episode.mkv",
                 "size":100,"streamUrl":"/v1/versions/v-$episodeId/stream"}]}}"""

    @Test
    fun `Continue Watching is the first row, with the Episode to play and where to resume`() = runTest(dispatcher) {
        home(
            featuredBlackGold,
            "continue-watching" to "${continueDark("e4", 2, 1, "null")},$continueBlackGold",
            "movies" to blackGold,
        )

        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        val items = viewModel.loaded.continueWatching
        assertEquals(listOf("Dark", "Black Gold"), items.map { it.title.title })
        assertEquals("Secrets", items[0].episode!!.displayName)
        assertEquals(2 to 1, items[0].episode!!.season to items[0].episode!!.episode)
        assertEquals(server.url("/v1/artwork/t1").toString(), items[0].episode!!.thumbnailUrl)
        assertNull(items[0].progress)
        assertNull(items[1].episode)
        assertEquals(0.254f, items[1].progress!!.fraction, 0.001f)
        // The other rows follow as before.
        assertEquals(listOf("movies"), viewModel.loaded.rows.map { it.id })
    }

    @Test
    fun `picking a Movie in Continue Watching resumes it from its Watch Progress`() = runTest(dispatcher) {
        home(featuredBlackGold, "continue-watching" to continueBlackGold)
        routes.json(
            "/v1/titles/m1",
            """{"id":"m1","kind":"movie","title":"Black Gold","year":2026,
                "progress":{"positionSeconds":1830,"durationSeconds":7200},"versions":[
                {"id":"v1","fileName":"Black Gold (2026).mkv","path":"Black Gold (2026).mkv","size":1500,
                 "streamUrl":"/v1/versions/v1/stream"}]}""",
        )
        val viewModel = HomeViewModel(client())
        advanceUntilIdle()

        viewModel.resume(viewModel.loaded.continueWatching.single())
        advanceUntilIdle()

        val play = (viewModel.action.value as HomeAction.Play).playback
        assertEquals(Watchable.Movie("m1"), play.item)
        assertEquals(1830.0, play.startAtSeconds, 0.0)
        assertEquals(server.url("/v1/versions/v1/stream").toString(), play.version.streamUrl)
    }

    @Test
    fun `picking an Episode in Continue Watching resumes it, or starts the next Episode from the beginning`() =
        runTest(dispatcher) {
            home(
                featuredBlackGold,
                "continue-watching" to continueDark("e2", 1, 2, """{"positionSeconds":300,"durationSeconds":3000}"""),
            )
            val viewModel = HomeViewModel(client())
            advanceUntilIdle()

            viewModel.resume(viewModel.loaded.continueWatching.single())
            advanceUntilIdle()
            val resumed = (viewModel.action.value as HomeAction.Play).playback
            assertEquals(Watchable.Episode("e2"), resumed.item)
            assertEquals(300.0, resumed.startAtSeconds, 0.0)
            assertEquals(server.url("/v1/versions/v-e2/stream").toString(), resumed.version.streamUrl)
            viewModel.onActionHandled()

            home(featuredBlackGold, "continue-watching" to continueDark("e4", 2, 1, "null"))
            viewModel.refresh()
            advanceUntilIdle()
            viewModel.resume(viewModel.loaded.continueWatching.single())
            advanceUntilIdle()
            val next = (viewModel.action.value as HomeAction.Play).playback
            assertEquals(Watchable.Episode("e4"), next.item)
            assertEquals(0.0, next.startAtSeconds, 0.0)
            assertEquals(EpisodeOf("s2", season = 2), next.episodeOf)
        }

    @Test
    fun `an unreachable Server shows the Server can't be found, and trying again loads Home`() = runTest(dispatcher) {
        routes.status("/v1/home", 503)
        val viewModel = HomeViewModel(client())
        advanceUntilIdle()
        assertTrue(viewModel.state.value is HomeState.ServerNotFound)

        home(featuredBlackGold, "movies" to blackGold)
        viewModel.tryAgain()
        advanceUntilIdle()

        assertEquals(listOf("movies"), viewModel.loaded.rows.map { it.id })
    }
}
