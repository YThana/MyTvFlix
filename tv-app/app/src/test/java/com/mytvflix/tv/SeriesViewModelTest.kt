package com.mytvflix.tv

import com.mytvflix.tv.library.SeriesState
import com.mytvflix.tv.library.INTRO_PROGRESS_REFRESH_MS
import com.mytvflix.tv.library.SeriesViewModel
import com.mytvflix.tv.player.EpisodeOf
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.Watchable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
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
class SeriesViewModelTest {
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

    private fun url(path: String) = server.url(path).toString()

    private fun version(id: String, height: Int) = """
        {"id":"$id","fileName":"$id.mkv","path":"Dark/$id.mkv","size":100,"durationSeconds":3000,
         "width":${height * 16 / 9},"height":$height,"audioTracks":[],"subtitleTracks":[],"streamUrl":"/v1/versions/$id/stream"}
    """

    private fun episode(
        id: String,
        season: Int,
        episode: Int,
        name: String?,
        description: String?,
        versions: String = version("v-$id", 1080),
    ) = """
        {"id":"$id","season":$season,"episode":$episode,"streamUrl":"/v1/episodes/$id/stream",
         "name":${name?.let { "\"$it\"" }},"description":${description?.let { "\"$it\"" }},
         "runtimeMinutes":${if (name != null) 51 else null},"thumbnailUrl":"/v1/artwork/t-$id","versions":[$versions]}
    """

    private fun dark() {
        routes.json(
            "/v1/titles/s1",
            """{"id":"s1","kind":"series","title":"Dark","year":2017,"posterUrl":"/v1/artwork/p1",
                "backgroundUrl":"/v1/artwork/b1","description":"A missing child sets four families on a frantic hunt.",
                "rating":8.4,"runtimeMinutes":null,"genres":["Drama","Mystery"],
                "seasons":[{"number":1,"episodeCount":2,"name":"Season 1","posterUrl":"/v1/artwork/sp1"},
                           {"number":2,"episodeCount":1,"name":"Season 2","posterUrl":null}]}""",
        )
        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","seriesTitle":"Dark","number":1,"name":"Season 1","description":"Winden, 2019.",
                "posterUrl":"/v1/artwork/sp1",
                "episodes":[${episode("e1", 1, 1, "Secrets", "A boy disappears.")},
                            ${episode("e2", 1, 2, "Lies", "Jonas finds a cave.",
                versions = "${version("e2-1080", 1080)},${version("e2-720", 720)}")}]}""",
        )
        routes.json(
            "/v1/titles/s1/seasons/2",
            """{"seriesId":"s1","seriesTitle":"Dark","number":2,"name":"Season 2","description":null,"posterUrl":null,
                "episodes":[${episode("e21", 2, 1, "Beginnings and Endings", "Six months later.")}]}""",
        )
    }

    private val SeriesViewModel.loaded get() = state.value as SeriesState.Loaded

    // ---- Finding Intros ----

    private fun versionWithIntro(id: String, status: String) = """
        {"id":"$id","fileName":"$id.mkv","path":"Dark/$id.mkv","size":100,"streamUrl":"/v1/versions/$id/stream",
         "intro":${if (status == "found") """{"startSeconds":40,"endSeconds":72}""" else "null"},"introStatus":"$status"}
    """

    /** Dark's Season 1, whose Episodes' Intros are at [statuses] (one per Episode). */
    private fun darkSeasonWithIntros(vararg statuses: String) = routes.json(
        "/v1/titles/s1/seasons/1",
        """{"seriesId":"s1","seriesTitle":"Dark","number":1,
            "episodes":[${statuses.mapIndexed { i, status ->
            episode("e${i + 1}", 1, i + 1, "Episode ${i + 1}", null, versions = versionWithIntro("v${i + 1}", status))
        }.joinToString(",")}]}""",
    )

    @Test
    fun `while the Server is finding a Season's Intros, the page says how far it has got, and follows it until done`() =
        runTest(dispatcher) {
            dark()
            darkSeasonWithIntros("found", "checking", "queued", "queued")
            val viewModel = SeriesViewModel(client(), seriesId = "s1")
            advanceTimeBy(1_000) // not until idle: the page keeps following the Intros

            assertEquals("Finding intros… 1 of 4 Episodes", viewModel.loaded.introProgress)
            assertEquals(listOf(null, "Finding intro…", null, null), viewModel.loaded.episodes.map { it.introNote })

            darkSeasonWithIntros("found", "found", "none", "checking")
            advanceTimeBy(INTRO_PROGRESS_REFRESH_MS + 1)
            assertEquals("Finding intros… 3 of 4 Episodes", viewModel.loaded.introProgress)

            darkSeasonWithIntros("found", "found", "none", "found")
            advanceTimeBy(INTRO_PROGRESS_REFRESH_MS + 1)
            assertNull(viewModel.loaded.introProgress)
            assertEquals(listOf(null, null, null, null), viewModel.loaded.episodes.map { it.introNote })

            // Nothing left to find: the page stops asking.
            val asked = server.requestCount
            advanceTimeBy(INTRO_PROGRESS_REFRESH_MS * 5)
            assertEquals(asked, server.requestCount)
        }

    @Test
    fun `an Episode alone in its Season says its Intro needs another Episode, and nothing is being found`() = runTest(dispatcher) {
        dark()
        darkSeasonWithIntros("waiting")
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceTimeBy(1_000) // not until idle: the page keeps following the Intros

        assertNull(viewModel.loaded.introProgress)
        assertEquals("Intro needs another Episode of this Season", viewModel.loaded.episodes.single().introNote)
    }

    @Test
    fun `a page left for the player stops following the Intros`() = runTest(dispatcher) {
        dark()
        darkSeasonWithIntros("found", "queued")
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceTimeBy(1_000) // not until idle: the page keeps following the Intros

        viewModel.onLeave()
        val asked = server.requestCount
        advanceTimeBy(INTRO_PROGRESS_REFRESH_MS * 3)
        assertEquals(asked, server.requestCount)
    }

    private fun versionWithMarkers(id: String, introStatus: String, creditsStatus: String) = """
        {"id":"$id","fileName":"$id.mkv","path":"Dark/$id.mkv","size":100,"streamUrl":"/v1/versions/$id/stream",
         "intro":${if (introStatus == "found") """{"startSeconds":40,"endSeconds":72}""" else "null"},"introStatus":"$introStatus",
         "credits":${if (creditsStatus == "found") """{"startSeconds":1200,"endSeconds":1260}""" else "null"},"creditsStatus":"$creditsStatus"}
    """

    @Test
    fun `the Series page shows progress for Intros and Credits together, and for Credits alone when backfilling`() = runTest(dispatcher) {
        dark()
        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","seriesTitle":"Dark","number":1,
                "episodes":[
                    ${episode("e1", 1, 1, "Episode 1", null, versions = versionWithMarkers("v1", "found", "found"))},
                    ${episode("e2", 1, 2, "Episode 2", null, versions = versionWithMarkers("v2", "checking", "checking"))},
                    ${episode("e3", 1, 3, "Episode 3", null, versions = versionWithMarkers("v3", "queued", "queued"))}]}""",
        )
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceTimeBy(1_000)
        assertEquals("Finding intros and credits… 1 of 3 Episodes", viewModel.loaded.introProgress)
        assertEquals(listOf(null, "Finding intro and credits…", null), viewModel.loaded.episodes.map { it.introNote })

        // Upgraded Server: Intros are already done, only Credits are being backfilled.
        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","seriesTitle":"Dark","number":1,
                "episodes":[
                    ${episode("e1", 1, 1, "Episode 1", null, versions = versionWithMarkers("v1", "found", "found"))},
                    ${episode("e2", 1, 2, "Episode 2", null, versions = versionWithMarkers("v2", "found", "checking"))},
                    ${episode("e3", 1, 3, "Episode 3", null, versions = versionWithMarkers("v3", "none", "queued"))}]}""",
        )
        advanceTimeBy(INTRO_PROGRESS_REFRESH_MS + 1)
        assertEquals("Finding credits… 1 of 3 Episodes", viewModel.loaded.introProgress)
        assertEquals(listOf(null, "Finding credits…", null), viewModel.loaded.episodes.map { it.introNote })

        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","seriesTitle":"Dark","number":1,
                "episodes":[
                    ${episode("e1", 1, 1, "Episode 1", null, versions = versionWithMarkers("v1", "found", "found"))},
                    ${episode("e2", 1, 2, "Episode 2", null, versions = versionWithMarkers("v2", "found", "found"))},
                    ${episode("e3", 1, 3, "Episode 3", null, versions = versionWithMarkers("v3", "none", "none"))}]}""",
        )
        advanceTimeBy(INTRO_PROGRESS_REFRESH_MS + 1)
        assertNull(viewModel.loaded.introProgress)
        assertEquals(listOf(null, null, null), viewModel.loaded.episodes.map { it.introNote })
    }

    @Test
    fun `opening a Series shows its details, its Seasons and the first Season's Episodes in order`() = runTest(dispatcher) {
        dark()

        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        val page = viewModel.loaded
        val series = page.series
        assertEquals("Dark", series.title)
        assertEquals(2017, series.year)
        assertEquals(url("/v1/artwork/b1"), series.info.backgroundUrl)
        assertEquals("A missing child sets four families on a frantic hunt.", series.info.description)
        assertEquals(8.4, series.info.rating!!, 0.0)
        assertEquals(listOf("Drama", "Mystery"), series.info.genres)
        assertEquals(listOf(1 to "Season 1", 2 to "Season 2"), series.seasons.map { it.number to it.name })

        assertEquals(1, page.selectedSeason)
        assertEquals(
            listOf(
                listOf(1, "Secrets", "A boy disappears.", url("/v1/artwork/t-e1")),
                listOf(2, "Lies", "Jonas finds a cave.", url("/v1/artwork/t-e2")),
            ),
            page.episodes.map { listOf(it.episode, it.name, it.description, it.thumbnailUrl) },
        )
        assertEquals(51, page.episodes.first().runtimeMinutes)
    }

    @Test
    fun `picking another Season in the Season picker loads its Episodes`() = runTest(dispatcher) {
        dark()
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        viewModel.selectSeason(2)
        advanceUntilIdle()

        assertEquals(2, viewModel.loaded.selectedSeason)
        assertEquals(listOf("Beginnings and Endings"), viewModel.loaded.episodes.map { it.name })
        assertEquals(listOf(2), viewModel.loaded.episodes.map { it.season }.distinct())

        viewModel.selectSeason(1)
        advanceUntilIdle()

        assertEquals(1, viewModel.loaded.selectedSeason)
        assertEquals(listOf("Secrets", "Lies"), viewModel.loaded.episodes.map { it.name })
    }

    @Test
    fun `while a picked Season loads, the picker shows it and no Episodes of the other Season`() = runTest(dispatcher) {
        dark()
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        viewModel.selectSeason(2)

        assertEquals(2, viewModel.loaded.selectedSeason)
        assertEquals(emptyList<Any>(), viewModel.loaded.episodes)
    }

    @Test
    fun `selecting an Episode plays its best Version`() = runTest(dispatcher) {
        dark()
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        viewModel.play(viewModel.loaded.episodes[1])

        assertEquals(url("/v1/versions/e2-1080/stream"), viewModel.toPlay.value?.version?.streamUrl)
        viewModel.onPlayHandled()
        assertNull(viewModel.toPlay.value)
    }

    @Test
    fun `a Series with no Match shows frames from its videos and its parsed Season and Episode numbers`() = runTest(dispatcher) {
        routes.json(
            "/v1/titles/s9",
            """{"id":"s9","kind":"series","title":"Our Trip","year":null,"posterUrl":"/v1/artwork/f9",
                "backgroundUrl":"/v1/artwork/f9","description":null,"rating":null,"runtimeMinutes":null,"genres":[],
                "seasons":[{"number":1,"episodeCount":2,"name":null,"posterUrl":null}]}""",
        )
        routes.json(
            "/v1/titles/s9/seasons/1",
            """{"seriesId":"s9","seriesTitle":"Our Trip","number":1,"name":null,"description":null,"posterUrl":null,
                "episodes":[${episode("t1", 1, 1, null, null)},${episode("t2", 1, 2, null, null)}]}""",
        )

        val viewModel = SeriesViewModel(client(), seriesId = "s9")
        advanceUntilIdle()

        val page = viewModel.loaded
        assertEquals("Our Trip", page.series.displayName)
        assertEquals(url("/v1/artwork/f9"), page.series.info.backgroundUrl)
        assertNull(page.series.info.description)
        assertEquals(listOf("Season 1"), page.series.seasons.map { it.displayName })
        assertEquals(
            listOf(
                listOf(1, "Episode 1", null, url("/v1/artwork/t-t1")),
                listOf(2, "Episode 2", null, url("/v1/artwork/t-t2")),
            ),
            page.episodes.map { listOf(it.episode, it.displayName, it.description, it.thumbnailUrl) },
        )
        viewModel.play(page.episodes[0])
        assertEquals(url("/v1/versions/v-t1/stream"), viewModel.toPlay.value?.version?.streamUrl)
    }

    @Test
    fun `an unreachable Server shows the Server can't be found, and trying again loads the Series`() = runTest(dispatcher) {
        routes.status("/v1/titles/s1", 503)
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()
        assertTrue(viewModel.state.value is SeriesState.ServerNotFound)

        dark()
        viewModel.tryAgain()
        advanceUntilIdle()

        assertEquals(listOf("Secrets", "Lies"), viewModel.loaded.episodes.map { it.name })
    }

    @Test
    fun `losing the Server while picking a Season shows the Server can't be found`() = runTest(dispatcher) {
        dark()
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        routes.status("/v1/titles/s1/seasons/2", 503)
        viewModel.selectSeason(2)
        advanceUntilIdle()
        assertTrue(viewModel.state.value is SeriesState.ServerNotFound)

        dark()
        viewModel.tryAgain()
        advanceUntilIdle()
        assertEquals(1, viewModel.loaded.selectedSeason)
        assertEquals(2, viewModel.loaded.episodes.size)
    }

    // ---- Watch Progress and Watched ----

    /** Season 1 of Dark with e1 Watched and e2 stopped [e2Position] seconds in. */
    private fun darkSeason1WithProgress(e2Position: Int) {
        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","seriesTitle":"Dark","number":1,"name":"Season 1","description":null,"posterUrl":null,
                "episodes":[${episode("e1", 1, 1, "Secrets", null).trimEnd().removeSuffix("}")},"watched":true,"progress":null},
                            ${episode("e2", 1, 2, "Lies", null).trimEnd().removeSuffix("}")},"watched":false,
                              "progress":{"positionSeconds":$e2Position,"durationSeconds":3000}}]}""",
        )
    }

    @Test
    fun `the Episode list shows which Episodes are Watched and how far into the others the household got`() = runTest(dispatcher) {
        dark()
        darkSeason1WithProgress(e2Position = 750)
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        val (secrets, lies) = viewModel.loaded.episodes
        assertTrue(secrets.watched)
        assertNull(secrets.progress)
        assertEquals(false, lies.watched)
        assertEquals(0.25f, lies.progress!!.fraction, 0.001f)
    }

    @Test
    fun `selecting an Episode with Watch Progress resumes it there`() = runTest(dispatcher) {
        dark()
        darkSeason1WithProgress(e2Position = 750)
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        viewModel.play(viewModel.loaded.episodes[1])

        val playback = viewModel.toPlay.value!!
        assertEquals(Watchable.Episode("e2"), playback.item)
        assertEquals(750.0, playback.startAtSeconds, 0.0)
        assertEquals(EpisodeOf("s1", season = 1), playback.episodeOf)
        viewModel.play(viewModel.loaded.episodes[0])
        assertEquals(0.0, viewModel.toPlay.value!!.startAtSeconds, 0.0)
    }

    @Test
    fun `coming back to the Series after playing shows the new Watch Progress`() = runTest(dispatcher) {
        dark()
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()
        assertNull(viewModel.loaded.episodes[1].progress)

        darkSeason1WithProgress(e2Position = 1500)
        viewModel.refresh()
        advanceUntilIdle()

        assertEquals(1, viewModel.loaded.selectedSeason)
        assertEquals(1500.0, viewModel.loaded.episodes[1].progress!!.positionSeconds, 0.0)
    }

    @Test
    fun `primaryEpisode picks the in-progress Episode and Start over plays it from the beginning`() = runTest(dispatcher) {
        dark()
        darkSeason1WithProgress(e2Position = 750)
        val viewModel = SeriesViewModel(client(), seriesId = "s1")
        advanceUntilIdle()

        assertTrue(viewModel.loaded.seasonInProgress)
        val primary = viewModel.loaded.primaryEpisode!!
        assertEquals("e2", primary.id)

        viewModel.playFromStart(primary)
        val playback = viewModel.toPlay.value!!
        assertEquals(Watchable.Episode("e2"), playback.item)
        assertEquals(0.0, playback.startAtSeconds, 0.0)
        assertEquals("Dark", playback.title)
        assertEquals("S1 · E2  Lies", playback.subtitle)
    }
}
