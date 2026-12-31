package com.mytvflix.tv

import org.junit.Assert.assertSame
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.async
import com.mytvflix.tv.server.ServerAccess
import com.mytvflix.tv.player.EpisodeOf
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.player.PlaybackPosition
import com.mytvflix.tv.player.PlayerError
import com.mytvflix.tv.player.PlayerTrack
import com.mytvflix.tv.player.PlayerViewModel
import com.mytvflix.tv.player.SubtitleBackground
import com.mytvflix.tv.player.SubtitleChoice
import com.mytvflix.tv.player.SubtitleColor
import com.mytvflix.tv.player.SubtitleSize
import com.mytvflix.tv.player.SubtitleStyle
import com.mytvflix.tv.player.SubtitleRequest
import com.mytvflix.tv.player.TrackId
import com.mytvflix.tv.player.TrackType
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.MovieDetail
import com.mytvflix.tv.player.INTRO_CHECK_INTERVAL_MS
import com.mytvflix.tv.player.INTRO_LOOKUP_INTERVAL_MS
import com.mytvflix.tv.server.Credits
import com.mytvflix.tv.server.Intro
import com.mytvflix.tv.server.IntroStatus
import com.mytvflix.tv.server.Version
import com.mytvflix.tv.server.Watchable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.double
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class PlayerViewModelTest {
    private val server = MockWebServer()
    private val dispatcher = StandardTestDispatcher()
    private val subtitleChoice = InMemorySubtitleChoiceStore()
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

    /** A Movie on the fake Server whose one Version has [sidecars] (.srt files next to it). */
    private suspend fun TestScope.versionOf(
        movieId: String,
        sidecars: String = "",
        subtitleOffsetMs: Int = 0,
        intro: String = "null",
        credits: String = "null",
        postCreditsScene: Boolean = false,
    ): Version {
        routes.json(
            "/v1/titles/$movieId",
            """{"id":"$movieId","kind":"movie","title":"Black Gold","year":2026,"versions":[
                 {"id":"v-$movieId","fileName":"Black Gold (2026).mkv","path":"Black Gold (2026).mkv","size":100,
                  "durationSeconds":7200,"width":1920,"height":1080,"audioTracks":[],"subtitleTracks":[],
                  "sidecarSubtitles":[$sidecars],"streamUrl":"/v1/versions/v-$movieId/stream",
                  "subtitleOffsetMs":$subtitleOffsetMs,"intro":$intro,
                  "credits":$credits,"postCreditsScene":$postCreditsScene}]}""",
        )
        val movie = client().title(movieId) as MovieDetail
        advanceUntilIdle()
        return movie.versions.single()
    }

    private fun TestScope.player(version: Version) =
        PlayerViewModel(Playback(Watchable.Movie("m"), version), subtitleChoice, client()).also { advanceUntilIdle() }

    private val englishBuiltIn = PlayerTrack(TrackId(1, 0), TrackType.Text, language = "en", label = null, supported = true)
    private val tamilBuiltIn = PlayerTrack(TrackId(2, 0), TrackType.Text, language = "ta", label = null, supported = true)

    @Test
    fun `subtitles start off`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))
        player.onTracksChanged(listOf(englishBuiltIn, tamilBuiltIn))

        val state = player.state.value
        assertEquals(SubtitleRequest.Off, state.subtitleRequest)
        assertEquals(listOf("Off", "English", "Tamil"), state.subtitleMenu.map { it.label })
        assertEquals("Off", state.subtitleMenu.single { it.selected }.label)
    }

    @Test
    fun `English subtitles picked in one Movie are on in the next one`() = runTest(dispatcher) {
        val first = player(versionOf("m1"))
        first.onTracksChanged(listOf(englishBuiltIn, tamilBuiltIn))
        first.chooseSubtitle(first.state.value.subtitleMenu.single { it.label == "English" })
        advanceUntilIdle()
        assertEquals(SubtitleRequest.Track(englishBuiltIn.id), first.state.value.subtitleRequest)

        val next = player(versionOf("m2"))
        assertEquals(SubtitleRequest.Language("en"), next.state.value.subtitleRequest)
        next.onTracksChanged(listOf(tamilBuiltIn, englishBuiltIn.copy(selected = true)))
        assertEquals("English", next.state.value.subtitleMenu.single { it.selected }.label)
    }

    @Test
    fun `the srt files next to a Version are side-loaded and listed with the built-in subtitles`() = runTest(dispatcher) {
        val version = versionOf(
            "m1",
            sidecars = """
                {"number":0,"language":"en","fileName":"Black Gold (2026).en.srt","url":"/v1/versions/v-m1/subtitles/0"},
                {"number":1,"language":null,"fileName":"Black Gold (2026).srt","url":"/v1/versions/v-m1/subtitles/1"}""",
        )
        val player = player(version)

        val sideloads = player.sideloadedSubtitles
        assertEquals(
            listOf(server.url("/v1/versions/v-m1/subtitles/0").toString(), server.url("/v1/versions/v-m1/subtitles/1").toString()),
            sideloads.map { it.url },
        )
        assertEquals(listOf("en", null), sideloads.map { it.language })
        assertEquals(listOf("English (.srt)", "Subtitles (.srt)"), sideloads.map { it.label })

        // Media3 reports a side-loaded file as a text track carrying the label it was given.
        player.onTracksChanged(
            listOf(englishBuiltIn) + sideloads.mapIndexed { i, s ->
                PlayerTrack(TrackId(3 + i, 0), TrackType.Text, s.language, s.label, supported = true)
            },
        )
        assertEquals(
            listOf("Off", "English", "English (.srt)", "Subtitles (.srt)"),
            player.state.value.subtitleMenu.map { it.label },
        )
    }

    @Test
    fun `a decoder error shows that the Movie can't be played on this TV`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))
        assertEquals(null, player.state.value.error)

        player.onPlaybackError(errorCode = 4003) // Media3 DECODING_FAILED

        assertEquals(PlayerError.Unplayable, player.state.value.error)
        assertEquals("This Movie can't be played on this TV", player.errorMessage)
    }

    @Test
    fun `a decoder error in an Episode says the Episode can't be played on this TV`() = runTest(dispatcher) {
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))

        player.onPlaybackError(errorCode = 4003)

        assertEquals("This Episode can't be played on this TV", player.errorMessage)
    }

    @Test
    fun `a file whose video this TV can't decode shows the message instead of a black screen`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))

        player.onTracksChanged(
            listOf(
                PlayerTrack(TrackId(0, 0), TrackType.Video, null, null, supported = false),
                PlayerTrack(TrackId(1, 0), TrackType.Audio, "ta", null, supported = true, selected = true),
            ),
        )

        assertEquals(PlayerError.Unplayable, player.state.value.error)
    }

    @Test
    fun `losing the stream from the Server is not blamed on the file`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))

        player.onPlaybackError(errorCode = 2001) // Media3 IO_NETWORK_CONNECTION_FAILED

        assertEquals(PlayerError.ServerLost, player.state.value.error)
    }

    @Test
    fun `a Version the Server no longer has (HTTP 404) says the Movie is no longer in the Library`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))

        player.onPlaybackError(errorCode = 2004, httpStatus = 404) // Media3 IO_BAD_HTTP_STATUS

        assertEquals(PlayerError.VersionGone, player.state.value.error)
        assertEquals("This Movie is no longer in the Library", player.errorMessage)
    }

    @Test
    fun `a stream the Server refuses (HTTP 401, the TV was removed) sends the TV App to pairing, with the token for playback until then`() =
        runTest(dispatcher) {
            val tokens = InMemoryAccessTokenStore().apply { save("mac-id", "the-token") }
            val access = ServerAccess(tokens)
            routes.json("/v1/server", """{"id":"mac-id","name":"Mac mini","version":"0.2.0"}""")
            val client = HttpServerClient(server.url("/").toString(), ioDispatcher = dispatcher, access = access)
            client.serverInfo()
            val player = PlayerViewModel(Playback(Watchable.Movie("m"), versionOf("m1")), subtitleChoice, client).also { advanceUntilIdle() }
            assertEquals(mapOf("Authorization" to "Bearer the-token"), player.requestHeaders)
            val told = async(UnconfinedTestDispatcher(testScheduler)) { access.approvalNeeded.first() }

            player.onPlaybackError(errorCode = 2004, httpStatus = 401) // Media3 IO_BAD_HTTP_STATUS

            assertSame(client, told.await())
            assertTrue(tokens.tokens.isEmpty())
        }

    @Test
    fun `an Episode whose Version is gone (HTTP 410, or file not found) says the Episode is no longer in the Library`() =
        runTest(dispatcher) {
            val gone = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
            gone.onPlaybackError(errorCode = 2004, httpStatus = 410)
            assertEquals("This Episode is no longer in the Library", gone.errorMessage)

            val notFound = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
            notFound.onPlaybackError(errorCode = 2005) // Media3 IO_FILE_NOT_FOUND
            assertEquals(PlayerError.VersionGone, notFound.state.value.error)
        }

    @Test
    fun `only a failed connection or a timeout means the Server is lost`() = runTest(dispatcher) {
        for ((code, expected) in listOf(
            2001 to PlayerError.ServerLost, // IO_NETWORK_CONNECTION_FAILED
            2002 to PlayerError.ServerLost, // IO_NETWORK_CONNECTION_TIMEOUT
            2004 to PlayerError.Unplayable, // IO_BAD_HTTP_STATUS, a 500: the Server answered
            2003 to PlayerError.Unplayable, // IO_INVALID_HTTP_CONTENT_TYPE
        )) {
            val player = player(versionOf("m1"))
            player.onPlaybackError(errorCode = code, httpStatus = if (code == 2004) 500 else null)
            assertEquals("error $code", expected, player.state.value.error)
        }
    }

    @Test
    fun `the audio menu lists every audio track, keeps the one the TV picked, and switches on request`() = runTest(dispatcher) {
        val ddPlus = PlayerTrack(TrackId(1, 0), TrackType.Audio, "ta", null, supported = true, codec = "audio/eac3", channels = 6)
        val aac = PlayerTrack(TrackId(2, 0), TrackType.Audio, "ta", null, supported = true, codec = "audio/mp4a-latm", channels = 2)
        val player = player(versionOf("m1"))

        // The player chose automatically, among the tracks this TV can play.
        player.onTracksChanged(listOf(ddPlus.copy(selected = true), aac))
        assertEquals(null, player.state.value.audioRequest)
        assertEquals(
            listOf("Tamil · Dolby Digital Plus 5.1" to true, "Tamil · AAC Stereo" to false),
            player.state.value.audioMenu.map { it.label to it.selected },
        )

        player.chooseAudio(player.state.value.audioMenu[1])
        assertEquals(aac.id, player.state.value.audioRequest)
    }

    @Test
    fun `an audio track this TV can't decode is marked and can't be picked`() = runTest(dispatcher) {
        val ddPlus = PlayerTrack(TrackId(1, 0), TrackType.Audio, "ta", null, supported = false, codec = "audio/eac3", channels = 6)
        val aac = PlayerTrack(TrackId(2, 0), TrackType.Audio, "ta", null, supported = true, selected = true, codec = "audio/mp4a-latm", channels = 6)
        val player = player(versionOf("m1"))
        player.onTracksChanged(listOf(ddPlus, aac))

        val menu = player.state.value.audioMenu
        assertEquals(listOf("Tamil · Dolby Digital Plus 5.1 (can't play on this TV)", "Tamil · AAC 5.1"), menu.map { it.label })
        assertEquals(listOf(false, true), menu.map { it.playable })

        player.chooseAudio(menu[0])
        assertEquals(null, player.state.value.audioRequest)
        assertEquals(null, player.state.value.error)
    }

    @Test
    fun `a subtitle track with no language is remembered, and next time the first one with no language is on`() =
        runTest(dispatcher) {
            val plainSrt = PlayerTrack(TrackId(3, 0), TrackType.Text, language = null, label = "Subtitles (.srt)", supported = true)
            val first = player(versionOf("m1"))
            first.onTracksChanged(listOf(englishBuiltIn, plainSrt))
            first.chooseSubtitle(first.state.value.subtitleMenu.single { it.label == "Subtitles (.srt)" })
            advanceUntilIdle()
            assertEquals(SubtitleRequest.Track(plainSrt.id), first.state.value.subtitleRequest)

            val next = player(versionOf("m2"))
            next.onTracksChanged(
                listOf(
                    tamilBuiltIn,
                    PlayerTrack(TrackId(4, 0), TrackType.Text, language = null, label = null, supported = true),
                    PlayerTrack(TrackId(5, 0), TrackType.Text, language = null, label = "Subtitles (.srt)", supported = true),
                ),
            )
            assertEquals(SubtitleRequest.Track(TrackId(4, 0)), next.state.value.subtitleRequest)
        }

    @Test
    fun `subtitles on with no language pick the first track when every track has a language`() = runTest(dispatcher) {
        subtitleChoice.choice = SubtitleChoice.OnWithoutLanguage
        val player = player(versionOf("m1"))
        assertEquals(SubtitleRequest.Off, player.state.value.subtitleRequest) // nothing to show until tracks are known

        player.onTracksChanged(listOf(tamilBuiltIn, englishBuiltIn))

        assertEquals(SubtitleRequest.Track(tamilBuiltIn.id), player.state.value.subtitleRequest)
    }

    @Test
    fun `turning subtitles off is remembered too`() = runTest(dispatcher) {
        subtitleChoice.choice = SubtitleChoice.Language("en")
        val first = player(versionOf("m1"))
        first.onTracksChanged(listOf(englishBuiltIn.copy(selected = true)))
        first.chooseSubtitle(first.state.value.subtitleMenu.first())
        advanceUntilIdle()
        assertEquals(SubtitleRequest.Off, first.state.value.subtitleRequest)

        val next = player(versionOf("m2"))
        assertEquals(SubtitleRequest.Off, next.state.value.subtitleRequest)
    }

    // ---- Subtitle style ----

    @Test
    fun `subtitles look as they always have until the viewer picks a style`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))
        assertEquals(SubtitleStyle(SubtitleSize.Medium, SubtitleColor.White, SubtitleBackground.Box), player.state.value.subtitleStyle)
    }

    @Test
    fun `a subtitle style picked in one Movie applies at once and in the next one`() = runTest(dispatcher) {
        val first = player(versionOf("m1"))
        val style = first.state.value.subtitleStyle
        first.changeSubtitleStyle(style.copy(size = style.size.next()))
        first.changeSubtitleStyle(first.state.value.subtitleStyle.copy(color = SubtitleColor.Yellow))
        assertEquals(SubtitleSize.Large, first.state.value.subtitleStyle.size)
        advanceUntilIdle()

        val next = player(versionOf("m2"))
        assertEquals(SubtitleStyle(SubtitleSize.Large, SubtitleColor.Yellow, SubtitleBackground.Box), next.state.value.subtitleStyle)
    }

    @Test
    fun `each style choice goes round its options`() {
        assertEquals(
            listOf(SubtitleSize.Large, SubtitleSize.ExtraLarge, SubtitleSize.Small, SubtitleSize.Medium),
            generateSequence(SubtitleSize.Medium.next()) { it.next() }.take(4).toList(),
        )
        assertEquals(SubtitleColor.White, SubtitleColor.Yellow.next())
        assertEquals(SubtitleBackground.Shadow, SubtitleBackground.Box.next())
    }

    // ---- Watch Progress, Resume, and the Server going away ----

    private val blackGold = Version(
        id = "v1",
        fileName = "Black Gold (2026).mkv",
        path = "Black Gold (2026).mkv",
        size = 100,
        streamUrl = "http://unused/v1/versions/v1/stream",
    )

    /** An Episode of Season 1 of the fake Server's Series "s1". */
    private val inDark = EpisodeOf("s1", season = 1)

    /** The player's position, as Media3 would report it. */
    private var position = PlaybackPosition(positionSeconds = 0.0, durationSeconds = 7200.0)

    private fun TestScope.playing(playback: Playback): PlayerViewModel =
        PlayerViewModel(playback, subtitleChoice, client(), reportScope = this)
            .also { it.attach { position } }
            .also { advanceUntilIdle() }

    /** The Watch Progress reports the fake Server received, in order: path to (position, duration). */
    private fun progressReports(): List<Pair<String, Pair<Double, Double?>>> =
        generateSequence { server.takeRequest(0, TimeUnit.MILLISECONDS) }
            .filter { it.method == "PUT" }
            .map { request ->
                val body = Json.parseToJsonElement(request.body!!.utf8()).jsonObject
                request.url.encodedPath to
                    (body["positionSeconds"]!!.jsonPrimitive.double to body["durationSeconds"]?.jsonPrimitive?.doubleOrNull)
            }
            .toList()

    private fun progressAnswer(path: String) =
        routes.json(path, """{"watched":false,"progress":null}""")

    @Test
    fun `Resume starts the player at the Watch Progress, Play at the beginning`() = runTest(dispatcher) {
        assertEquals(1_830_000L, playing(Playback(Watchable.Movie("m1"), blackGold, startAtSeconds = 1830.0)).startPositionMs)
        assertEquals(0L, playing(Playback(Watchable.Movie("m1"), blackGold)).startPositionMs)
    }

    @Test
    fun `while playing, Watch Progress is reported about every 10 seconds`() = runTest(dispatcher) {
        progressAnswer("/v1/titles/m1/progress")
        val player = playing(Playback(Watchable.Movie("m1"), blackGold, startAtSeconds = 1830.0))

        position = PlaybackPosition(1830.0, 7200.0)
        player.onPlayingChanged(true)
        position = PlaybackPosition(1840.0, 7200.0)
        advanceTimeBy(10_001)
        position = PlaybackPosition(1850.0, 7200.0)
        advanceTimeBy(10_000)

        assertEquals(
            listOf(
                "/v1/titles/m1/progress" to (1840.0 to 7200.0),
                "/v1/titles/m1/progress" to (1850.0 to 7200.0),
            ),
            progressReports(),
        )
        player.onExit() // stops the 10-second reports, which would otherwise run on forever in virtual time
    }

    @Test
    fun `Watch Progress is reported on pause, and on leaving the player`() = runTest(dispatcher) {
        progressAnswer("/v1/episodes/e1/progress")
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        player.onPlayingChanged(true)

        position = PlaybackPosition(312.5, 3000.0)
        player.onPlayingChanged(false)
        advanceUntilIdle()
        position = PlaybackPosition(400.0, null)
        player.onExit()
        advanceUntilIdle()

        assertEquals(
            listOf(
                "/v1/episodes/e1/progress" to (312.5 to 3000.0),
                "/v1/episodes/e1/progress" to (400.0 to null),
            ),
            progressReports(),
        )
        // Paused: no more reports until playing again.
        advanceTimeBy(60_000)
        assertEquals(emptyList<Any>(), progressReports())
    }

    @Test
    fun `a file that never started playing reports no Watch Progress`() = runTest(dispatcher) {
        val player = playing(Playback(Watchable.Movie("m1"), blackGold, startAtSeconds = 1830.0))
        player.onPlaybackError(errorCode = 4003)
        player.onPlayingChanged(false)
        player.onExit()
        advanceUntilIdle()

        assertEquals(emptyList<Any>(), progressReports())
    }

    // ---- Leaving the TV App with the player open (Home button, TV off) and coming back ----

    @Test
    fun `coming back to the TV App loads the video afresh, once`() = runTest(dispatcher) {
        val player = playing(Playback(Watchable.Movie("m1"), blackGold))
        assertFalse(player.onReturn()) // The screen showing for the first time is not a return.

        player.onAway(ended = false)
        assertTrue(player.onReturn())
        assertFalse(player.onReturn())
    }

    @Test
    fun `coming back to a message that playback has stopped loads nothing`() = runTest(dispatcher) {
        val player = playing(Playback(Watchable.Movie("m1"), blackGold))
        player.onPlaybackError(errorCode = 2001)

        player.onAway(ended = false)
        assertFalse(player.onReturn())
        assertEquals(PlayerError.ServerLost, player.state.value.error)
    }

    @Test
    fun `coming back to an Episode that had ended doesn't offer the next Episode again, until it ends again`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        player.onEnded()
        advanceTimeBy(1)
        player.cancelNextEpisode()

        player.onAway(ended = true)
        assertTrue(player.onReturn())
        player.onEnded() // Loaded again at its end, Media3 says once more that it has ended.
        advanceTimeBy(1)
        assertNull(player.state.value.nextEpisode)

        player.onEnded() // Played again to the end.
        advanceTimeBy(1)
        assertEquals("Lies", player.state.value.nextEpisode!!.episode.displayName)
        player.cancelNextEpisode()
    }

    // ---- Skip intro ----

    @Test
    fun `Skip intro shows while the Intro plays, and skipping it plays on from its end`() = runTest(dispatcher) {
        val version = versionOf("m1", intro = """{"startSeconds":44.3,"endSeconds":76.4}""")
        assertEquals(Intro(44.3, 76.4), version.intro)
        val player = playing(Playback(Watchable.Episode("e1"), version, episodeOf = inDark))

        position = PlaybackPosition(30.0, 1350.0)
        player.onPlayingChanged(true)
        advanceTimeBy(1)
        assertFalse(player.state.value.skipIntro)

        position = PlaybackPosition(44.5, 1350.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        assertTrue(player.state.value.skipIntro)

        assertEquals(76_400L, player.skipIntro())
        assertFalse(player.state.value.skipIntro)
        position = PlaybackPosition(76.4, 1350.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        assertFalse(player.state.value.skipIntro)
        player.onExit()
    }

    @Test
    fun `Skip intro goes once the Intro has played, and comes back on going back into it`() = runTest(dispatcher) {
        val version = blackGold.copy(intro = Intro(44.3, 76.4))
        val player = playing(Playback(Watchable.Episode("e1"), version, episodeOf = inDark))
        position = PlaybackPosition(70.0, 1350.0)
        player.onPlayingChanged(true)
        advanceTimeBy(1)
        assertTrue(player.state.value.skipIntro)

        // In its last second there is nothing left to skip.
        position = PlaybackPosition(75.6, 1350.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        assertFalse(player.state.value.skipIntro)

        position = PlaybackPosition(50.0, 1350.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        assertTrue(player.state.value.skipIntro)
        player.onExit()
    }

    @Test
    fun `an Episode that starts before the Server has found its Intro gets Skip intro once it is found`() = runTest(dispatcher) {
        val version = blackGold.copy(introStatus = IntroStatus.Queued)
        val season = { intro: String, status: String ->
            routes.json(
                "/v1/titles/s1/seasons/1",
                """{"seriesId":"s1","number":1,"episodes":[{"id":"e1","season":1,"episode":1,"streamUrl":"/v1/episodes/e1/stream",
                    "versions":[{"id":"v1","fileName":"Black Gold (2026).mkv","path":"Black Gold (2026).mkv","size":100,
                    "streamUrl":"/v1/versions/v1/stream","intro":$intro,"introStatus":"$status"}]}]}""",
            )
        }
        season("null", "checking")
        val player = playing(Playback(Watchable.Episode("e1"), version, episodeOf = inDark))
        position = PlaybackPosition(20.0, 1350.0)
        player.onPlayingChanged(true)
        advanceTimeBy(INTRO_LOOKUP_INTERVAL_MS + 1)
        assertFalse(player.state.value.skipIntro)

        season("""{"startSeconds":44.3,"endSeconds":76.4}""", "found")
        position = PlaybackPosition(50.0, 1350.0)
        advanceTimeBy(INTRO_LOOKUP_INTERVAL_MS + INTRO_CHECK_INTERVAL_MS)

        val shown = player.state.value.skipIntro
        val skipTo = player.skipIntro()
        player.onExit()
        assertTrue(shown)
        assertEquals(76_400L, skipTo)
    }

    @Test
    fun `the player stops asking for the Intro once the Server has none`() = runTest(dispatcher) {
        val season = { intro: String, status: String ->
            routes.json(
                "/v1/titles/s1/seasons/1",
                """{"seriesId":"s1","number":1,"episodes":[{"id":"e1","season":1,"episode":1,"streamUrl":"/v1/episodes/e1/stream",
                    "versions":[{"id":"v1","fileName":"x.mkv","path":"x.mkv","size":100,"streamUrl":"/v1/versions/v1/stream",
                    "intro":$intro,"introStatus":"$status"}]}]}""",
            )
        }
        season("null", "none")
        val player = playing(Playback(Watchable.Episode("e1"), blackGold.copy(introStatus = IntroStatus.Queued), episodeOf = inDark))
        position = PlaybackPosition(20.0, 1350.0)
        player.onPlayingChanged(true)
        advanceTimeBy(INTRO_LOOKUP_INTERVAL_MS + 1)

        // Asked once more, the Server would have one now: but the player no longer asks.
        season("""{"startSeconds":44.3,"endSeconds":76.4}""", "found")
        position = PlaybackPosition(50.0, 1350.0)
        advanceTimeBy(INTRO_LOOKUP_INTERVAL_MS * 3)

        player.onExit()
        assertFalse(player.state.value.skipIntro)
    }

    @Test
    fun `the player stops asking for the Intro after the first ten minutes`() = runTest(dispatcher) {
        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","number":1,"episodes":[{"id":"e1","season":1,"episode":1,"streamUrl":"/v1/episodes/e1/stream",
                "versions":[{"id":"v1","fileName":"x.mkv","path":"x.mkv","size":100,"streamUrl":"/v1/versions/v1/stream",
                "intro":{"startSeconds":44.3,"endSeconds":76.4},"introStatus":"found"}]}]}""",
        )
        val player = playing(Playback(Watchable.Episode("e1"), blackGold.copy(introStatus = IntroStatus.Queued), episodeOf = inDark))
        position = PlaybackPosition(700.0, 1350.0)
        player.onPlayingChanged(true)
        advanceTimeBy(INTRO_LOOKUP_INTERVAL_MS + 1)

        // Gone back into the Intro: the Intro was never fetched, so there is nothing to offer.
        position = PlaybackPosition(50.0, 1350.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS * 2)

        player.onExit()
        assertFalse(player.state.value.skipIntro)
    }

    @Test
    fun `there is no Skip intro when the Intro is not known`() = runTest(dispatcher) {
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        position = PlaybackPosition(60.0, 1350.0)
        player.onPlayingChanged(true)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS * 4)

        assertFalse(player.state.value.skipIntro)
        assertNull(player.skipIntro())
        player.onExit()
    }

    // ---- Next Episode ----

    /** The fake Server's answer to "what comes after Episode [episodeId]": [next] is null after the last one. */
    private fun nextEpisode(episodeId: String, next: String?) =
        routes.json("/v1/episodes/$episodeId/next", """{"next":${next ?: "null"}}""")

    private fun episodeJson(id: String, season: Int, episode: Int, name: String, progress: String = "null") = """
        {"seriesId":"s1","id":"$id","season":$season,"episode":$episode,"name":"$name","watched":false,"progress":$progress,
         "streamUrl":"/v1/episodes/$id/stream","versions":[
          {"id":"v-$id","fileName":"Dark S0${season}E0$episode.mkv","path":"Dark/S0${season}E0$episode.mkv","size":100,
           "streamUrl":"/v1/versions/v-$id/stream"}]}"""

    @Test
    fun `when an Episode ends, Next episode counts down from 10 seconds, then the next Episode plays`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))

        player.onEnded()
        advanceTimeBy(1)
        assertEquals(10, player.state.value.nextEpisode!!.secondsLeft)
        assertEquals("Lies", player.state.value.nextEpisode!!.episode.displayName)
        assertEquals("Next episode in 10 seconds", player.state.value.nextEpisode!!.message)

        advanceTimeBy(1_000)
        assertEquals(9, player.state.value.nextEpisode!!.secondsLeft)
        advanceTimeBy(8_000)
        assertEquals("Next episode in 1 second", player.state.value.nextEpisode!!.message)
        assertNull(player.state.value.playNext)

        advanceTimeBy(1_000)
        val next = player.state.value.playNext!!
        assertEquals(Watchable.Episode("e2"), next.item)
        assertEquals(server.url("/v1/versions/v-e2/stream").toString(), next.version.streamUrl)
        assertEquals(0.0, next.startAtSeconds, 0.0)
        assertNull(player.state.value.nextEpisode)

        player.onPlayNextHandled()
        assertNull(player.state.value.playNext)
    }

    @Test
    fun `after the last Episode of a Season, the first Episode of the next Season plays, from its Watch Progress`() =
        runTest(dispatcher) {
            nextEpisode(
                "e3",
                episodeJson("e4", season = 2, episode = 1, name = "Secrets", progress = """{"positionSeconds":120,"durationSeconds":3000}"""),
            )
            val player = playing(Playback(Watchable.Episode("e3"), blackGold, episodeOf = inDark))

            player.onEnded()
            advanceTimeBy(10_001)

            val next = player.state.value.playNext!!
            assertEquals(Watchable.Episode("e4"), next.item)
            assertEquals(120.0, next.startAtSeconds, 0.0)
        }

    @Test
    fun `Cancel stops the countdown and the next Episode does not play`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        player.onEnded()
        advanceTimeBy(3_001)
        assertEquals(7, player.state.value.nextEpisode!!.secondsLeft)

        player.cancelNextEpisode()

        assertNull(player.state.value.nextEpisode)
        advanceTimeBy(60_000)
        assertNull(player.state.value.nextEpisode)
        assertNull(player.state.value.playNext)
    }

    @Test
    fun `Play now plays the next Episode at once, and the countdown stops`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        player.onEnded()
        advanceTimeBy(2_001)
        assertEquals(8, player.state.value.nextEpisode!!.secondsLeft)

        player.playNextEpisodeNow()

        assertNull(player.state.value.nextEpisode)
        assertEquals(Watchable.Episode("e2"), player.state.value.playNext!!.item)
        player.onPlayNextHandled()
        advanceTimeBy(60_000)
        assertNull(player.state.value.nextEpisode)
        assertNull(player.state.value.playNext)
    }

    @Test
    fun `there is no countdown after the last Episode of the last Season`() = runTest(dispatcher) {
        nextEpisode("e9", next = null)
        val player = playing(Playback(Watchable.Episode("e9"), blackGold, episodeOf = inDark))

        player.onEnded()
        advanceTimeBy(60_000)

        assertNull(player.state.value.nextEpisode)
        assertNull(player.state.value.playNext)
    }

    @Test
    fun `there is no countdown after a Movie`() = runTest(dispatcher) {
        val player = playing(Playback(Watchable.Movie("m1"), blackGold))

        player.onEnded()
        advanceTimeBy(60_000)

        assertNull(player.state.value.nextEpisode)
        assertNull(player.state.value.playNext)
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `the Server not answering at the end of an Episode means no countdown`() = runTest(dispatcher) {
        routes.status("/v1/episodes/e1/next", 503)
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))

        player.onEnded()
        advanceTimeBy(60_000)

        assertNull(player.state.value.nextEpisode)
        assertNull(player.state.value.playNext)
    }

    // ---- Credits & Post-credits scene ----

    @Test
    fun `when Credits start with no Post-credits scene, Next episode counts down and plays the next Episode`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        val version = versionOf("m1", credits = """{"startSeconds":1200.0,"endSeconds":1260.0}""", postCreditsScene = false)
        assertEquals(Credits(1200.0, 1260.0), version.credits)
        assertFalse(version.postCreditsScene)
        val player = playing(Playback(Watchable.Episode("e1"), version, episodeOf = inDark))

        position = PlaybackPosition(1190.0, 1260.0)
        player.onPlayingChanged(true)
        advanceTimeBy(1)
        assertNull(player.state.value.creditsPrompt)

        position = PlaybackPosition(1200.5, 1260.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        val prompt = player.state.value.creditsPrompt!!
        assertFalse(prompt.postCreditsScene)
        assertEquals("Lies", prompt.episode!!.displayName)
        assertEquals(10, prompt.secondsLeft)
        assertEquals("Next episode in 10 seconds", prompt.message)

        advanceTimeBy(9_000)
        assertEquals("Next episode in 1 second", player.state.value.creditsPrompt!!.message)
        assertNull(player.state.value.playNext)

        advanceTimeBy(1_000)
        assertEquals(Watchable.Episode("e2"), player.state.value.playNext!!.item)
        assertNull(player.state.value.creditsPrompt)
        player.onExit()
    }

    @Test
    fun `Watch credits dismisses the Credits panel and stops the countdown so playback goes on`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        val version = blackGold.copy(credits = Credits(1200.0, 1260.0), postCreditsScene = false)
        val player = playing(Playback(Watchable.Episode("e1"), version, episodeOf = inDark))

        position = PlaybackPosition(1201.0, 1260.0)
        player.onPlayingChanged(true)
        advanceTimeBy(1)
        assertEquals(10, player.state.value.creditsPrompt!!.secondsLeft)

        player.watchCredits()
        assertNull(player.state.value.creditsPrompt)

        // Playback stays in Credits: the panel does not pop back up and the next Episode does not play.
        position = PlaybackPosition(1220.0, 1260.0)
        advanceTimeBy(30_000)
        assertNull(player.state.value.creditsPrompt)
        assertNull(player.state.value.playNext)

        // Seeking back before the Credits and reaching them again offers the panel again.
        position = PlaybackPosition(1100.0, 1260.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        position = PlaybackPosition(1201.0, 1260.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        assertEquals(10, player.state.value.creditsPrompt!!.secondsLeft)

        // Choosing Next episode plays it at once.
        player.playNextEpisodeNow()
        assertNull(player.state.value.creditsPrompt)
        assertEquals(Watchable.Episode("e2"), player.state.value.playNext!!.item)
        player.onExit()
    }

    @Test
    fun `with a Post-credits scene, the panel never counts down, offers Skip to scene, and keeps the end-of-file countdown after`() =
        runTest(dispatcher) {
            nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
            val version = versionOf("m1", credits = """{"startSeconds":1200.0,"endSeconds":1260.0}""", postCreditsScene = true)
            assertTrue(version.postCreditsScene)
            val player = playing(Playback(Watchable.Episode("e1"), version, episodeOf = inDark))

            position = PlaybackPosition(1201.0, 1320.0)
            player.onPlayingChanged(true)
            advanceTimeBy(1)
            val prompt = player.state.value.creditsPrompt!!
            assertTrue(prompt.postCreditsScene)
            assertNull(prompt.secondsLeft)
            assertEquals("There's a scene after the credits", prompt.message)
            assertEquals("Lies", prompt.episode!!.displayName)

            // Wait well past 10 s: never auto-plays over the Post-credits scene.
            advanceTimeBy(60_000)
            assertNull(player.state.value.playNext)
            assertTrue(player.state.value.creditsPrompt!!.postCreditsScene)

            // Skip to scene jumps to the end of the Credits and dismisses the panel.
            assertEquals(1_260_000L, player.skipToPostCreditsScene())
            assertNull(player.state.value.creditsPrompt)

            // After the Post-credits scene ends, the normal end-of-file countdown runs.
            position = PlaybackPosition(1320.0, 1320.0)
            player.onEnded()
            advanceTimeBy(1)
            assertEquals("Next episode in 10 seconds", player.state.value.nextEpisode!!.message)
            advanceTimeBy(10_000)
            assertEquals(Watchable.Episode("e2"), player.state.value.playNext!!.item)
            player.onExit()
        }

    @Test
    fun `the Post-credits scene panel hides once the scene begins, and still shows on the last Episode`() = runTest(dispatcher) {
        nextEpisode("e9", next = null)
        val version = blackGold.copy(credits = Credits(1200.0, 1260.0), postCreditsScene = true)
        val player = playing(Playback(Watchable.Episode("e9"), version, episodeOf = inDark))

        position = PlaybackPosition(1205.0, 1320.0)
        player.onPlayingChanged(true)
        advanceTimeBy(1)
        val prompt = player.state.value.creditsPrompt!!
        assertTrue(prompt.postCreditsScene)
        assertNull(prompt.episode)

        position = PlaybackPosition(1260.0, 1320.0)
        advanceTimeBy(INTRO_CHECK_INTERVAL_MS)
        assertNull(player.state.value.creditsPrompt)
        player.onExit()
    }

    @Test
    fun `without Credits found, nothing shows during playback and the end-of-file countdown behaves as before`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))

        position = PlaybackPosition(1250.0, 1260.0)
        player.onPlayingChanged(true)
        advanceTimeBy(15_000)
        assertNull(player.state.value.creditsPrompt)
        assertNull(player.state.value.playNext)

        player.onEnded()
        advanceTimeBy(1)
        assertEquals(10, player.state.value.nextEpisode!!.secondsLeft)
        player.onExit()
    }

    @Test
    fun `an Episode that starts before the Server has found its Credits gets the panel once found`() = runTest(dispatcher) {
        nextEpisode("e1", episodeJson("e2", season = 1, episode = 2, name = "Lies"))
        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","number":1,"episodes":[{"id":"e1","season":1,"episode":1,"streamUrl":"/v1/episodes/e1/stream",
                "versions":[{"id":"v1","fileName":"x.mkv","path":"x.mkv","size":100,"streamUrl":"/v1/versions/v1/stream",
                "credits":{"startSeconds":1200.0,"endSeconds":1260.0},"creditsStatus":"found","postCreditsScene":false}]}]}""",
        )
        val player = playing(Playback(Watchable.Episode("e1"), blackGold.copy(creditsStatus = IntroStatus.Queued), episodeOf = inDark))
        position = PlaybackPosition(1205.0, 1260.0)
        player.onPlayingChanged(true)
        advanceTimeBy(INTRO_LOOKUP_INTERVAL_MS + INTRO_CHECK_INTERVAL_MS)

        assertEquals(10, player.state.value.creditsPrompt!!.secondsLeft)
        player.onExit()
    }

    @Test
    fun `the Server going away mid-playback shows Can't find your Server, keeping the last reported Watch Progress`() =
        runTest(dispatcher) {
            progressAnswer("/v1/titles/m1/progress")
            val player = playing(Playback(Watchable.Movie("m1"), blackGold))
            player.onPlayingChanged(true)
            position = PlaybackPosition(600.0, 7200.0)
            advanceTimeBy(10_001)
            assertEquals(listOf("/v1/titles/m1/progress" to (600.0 to 7200.0)), progressReports())

            // The computer goes to sleep: reports fail quietly, then the stream breaks off.
            routes.status("/v1/titles/m1/progress", 503)
            position = PlaybackPosition(610.0, 7200.0)
            advanceTimeBy(10_000)
            player.onPlaybackError(errorCode = 2001) // Media3 IO_NETWORK_CONNECTION_FAILED
            player.onPlayingChanged(false)
            player.onExit()
            advanceUntilIdle()

            assertEquals(PlayerError.ServerLost, player.state.value.error)
            assertEquals("Can't find your Server: check that the computer is on and connected to Wi-Fi", player.errorMessage)
            // One failed report at 610 s; nothing more is sent once the Server is lost, so 600 s stays saved.
            assertEquals(listOf("/v1/titles/m1/progress" to (610.0 to 7200.0)), progressReports())
            advanceTimeBy(60_000)
            assertEquals(emptyList<Any>(), progressReports())
        }

    @Test
    fun `Try again once the Server is back resumes at the last reported Watch Progress`() = runTest(dispatcher) {
        progressAnswer("/v1/titles/m1/progress")
        val player = playing(Playback(Watchable.Movie("m1"), blackGold, startAtSeconds = 300.0))
        player.onPlayingChanged(true)
        position = PlaybackPosition(600.0, 7200.0)
        advanceTimeBy(10_001)
        routes.status("/v1/titles/m1/progress", 503)
        position = PlaybackPosition(610.0, 7200.0)
        advanceTimeBy(10_000)
        player.onPlaybackError(errorCode = 2001)
        player.onPlayingChanged(false)
        advanceUntilIdle()
        progressReports()

        // Still gone: the message stays.
        routes.status("/v1/server", 503)
        player.tryAgain()
        advanceUntilIdle()
        assertEquals(PlayerError.ServerLost, player.state.value.error)
        assertNull(player.state.value.resumeAtSeconds)

        // Back: playback picks up where the Server's Watch Progress is (610 s never reached it).
        routes.json("/v1/server", """{"id":"s1","name":"Mac","version":"0.1.0"}""")
        progressAnswer("/v1/titles/m1/progress")
        player.tryAgain()
        advanceUntilIdle()
        assertNull(player.state.value.error)
        assertEquals(600.0, player.state.value.resumeAtSeconds!!, 0.0)
        player.onResumeHandled()
        assertNull(player.state.value.resumeAtSeconds)

        // Watch Progress is reported again as playback goes on.
        player.onPlayingChanged(true)
        position = PlaybackPosition(620.0, 7200.0)
        advanceTimeBy(10_001)
        assertEquals(listOf("/v1/titles/m1/progress" to (620.0 to 7200.0)), progressReports())
        player.onExit()
    }

    @Test
    fun `Try again with nothing reported yet resumes where playback started`() = runTest(dispatcher) {
        routes.json("/v1/server", """{"id":"s1","name":"Mac","version":"0.1.0"}""")
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark, startAtSeconds = 120.0))
        player.onPlayingChanged(true)
        player.onPlaybackError(errorCode = 2002)

        player.tryAgain()
        advanceUntilIdle()

        assertEquals(120.0, player.state.value.resumeAtSeconds!!, 0.0)
    }

    // ---- Episodes panel ----

    private val e2Progress = """{"positionSeconds":600,"durationSeconds":3000}"""

    private fun darkEpisode(id: String, season: Int, episode: Int, name: String, watched: Boolean = false, progress: String = "null") =
        episodeJson(id, season, episode, name, progress).replace("\"watched\":false", "\"watched\":$watched")

    /** The fake Server's Series "s1": Season 1 with e1 (Watched) and e2 (stopped at 600 s), Season 2 with e21. */
    private fun darkOnServer() {
        routes.json(
            "/v1/titles/s1",
            """{"id":"s1","kind":"series","title":"Dark","year":2017,"posterUrl":null,
                "seasons":[{"number":1,"episodeCount":2,"name":"Season 1","posterUrl":null},
                           {"number":2,"episodeCount":1,"name":null,"posterUrl":null}]}""",
        )
        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","seriesTitle":"Dark","number":1,"name":"Season 1","description":null,"posterUrl":null,
                "episodes":[${darkEpisode("e1", 1, 1, "Secrets", watched = true)},
                            ${darkEpisode("e2", 1, 2, "Lies", progress = e2Progress)}]}""",
        )
        routes.json(
            "/v1/titles/s1/seasons/2",
            """{"seriesId":"s1","seriesTitle":"Dark","number":2,"name":null,"description":null,"posterUrl":null,
                "episodes":[${darkEpisode("e21", 2, 1, "Beginnings and Endings")}]}""",
        )
    }

    private val PlayerViewModel.episodeList get() = state.value.episodeList!!

    @Test
    fun `the Episodes panel opens on the playing Season, marking the playing Episode, Watched and Watch Progress`() =
        runTest(dispatcher) {
            darkOnServer()
            val player = playing(Playback(Watchable.Episode("e2"), blackGold, episodeOf = inDark))
            assertTrue(player.hasEpisodes)

            player.openEpisodes()
            assertNull(player.episodeList.episodes)
            advanceUntilIdle()

            val list = player.episodeList
            assertEquals(listOf("Season 1", "Season 2"), list.seasons.map { it.displayName })
            assertEquals(1, list.season)
            assertEquals("e2", list.playingId)
            assertEquals(listOf("Secrets", "Lies"), list.episodes!!.map { it.displayName })
            assertTrue(list.episodes!![0].watched)
            assertEquals(600.0, list.episodes!![1].progress!!.positionSeconds, 0.0)
        }

    @Test
    fun `picking another Season in the panel lists its Episodes`() = runTest(dispatcher) {
        darkOnServer()
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        player.openEpisodes()
        advanceUntilIdle()

        player.showEpisodesOf(2)
        assertEquals(2, player.episodeList.season)
        assertNull(player.episodeList.episodes)
        advanceUntilIdle()

        assertEquals(listOf("Beginnings and Endings"), player.episodeList.episodes!!.map { it.displayName })
        assertEquals(listOf(1, 2), player.episodeList.seasons.map { it.number })
        assertEquals("e1", player.episodeList.playingId)
    }

    @Test
    fun `opening the panel again shows the Episodes at once while they are fetched again`() = runTest(dispatcher) {
        darkOnServer()
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        player.openEpisodes()
        advanceUntilIdle()

        routes.json(
            "/v1/titles/s1/seasons/1",
            """{"seriesId":"s1","seriesTitle":"Dark","number":1,"name":"Season 1","description":null,"posterUrl":null,
                "episodes":[${darkEpisode("e1", 1, 1, "Secrets", watched = true)},
                            ${darkEpisode("e2", 1, 2, "Lies", watched = true)}]}""",
        )
        player.openEpisodes()
        assertEquals(listOf(true, false), player.episodeList.episodes!!.map { it.watched })
        advanceUntilIdle()
        assertEquals(listOf(true, true), player.episodeList.episodes!!.map { it.watched })
    }

    @Test
    fun `picking another Episode plays it from its Watch Progress, and this one's Watch Progress is reported on leaving`() =
        runTest(dispatcher) {
            darkOnServer()
            progressAnswer("/v1/episodes/e21/progress")
            val player = playing(Playback(Watchable.Episode("e21"), blackGold, episodeOf = EpisodeOf("s1", season = 2)))
            player.openEpisodes()
            advanceUntilIdle()
            player.showEpisodesOf(1)
            advanceUntilIdle()
            player.onPlayingChanged(true)
            position = PlaybackPosition(1200.0, 3000.0)

            player.playEpisode(player.episodeList.episodes!!.single { it.id == "e2" })

            val next = player.state.value.playNext!!
            assertEquals(Watchable.Episode("e2"), next.item)
            assertEquals(600.0, next.startAtSeconds, 0.0)
            assertEquals(EpisodeOf("s1", season = 1), next.episodeOf)
            assertEquals(server.url("/v1/versions/v-e2/stream").toString(), next.version.streamUrl)

            // The screen plays e2 in place of this player, which reports where e21 got to as it goes.
            player.onPlayNextHandled()
            player.onExit()
            advanceUntilIdle()
            assertEquals(listOf("/v1/episodes/e21/progress" to (1200.0 to 3000.0)), progressReports())
        }

    @Test
    fun `picking the Episode that is playing changes nothing`() = runTest(dispatcher) {
        darkOnServer()
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        player.openEpisodes()
        advanceUntilIdle()

        player.playEpisode(player.episodeList.episodes!!.single { it.id == "e1" })

        assertNull(player.state.value.playNext)
    }

    @Test
    fun `a Movie has no Episodes panel`() = runTest(dispatcher) {
        val player = playing(Playback(Watchable.Movie("m1"), blackGold))

        player.openEpisodes()
        advanceUntilIdle()

        assertFalse(player.hasEpisodes)
        assertNull(player.state.value.episodeList)
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `after a jump, the next-Episode countdown follows the Episode now playing`() = runTest(dispatcher) {
        darkOnServer()
        nextEpisode("e1", darkEpisode("e2", 1, 2, "Lies", progress = e2Progress))
        val first = playing(Playback(Watchable.Episode("e21"), blackGold, episodeOf = EpisodeOf("s1", season = 2)))
        first.openEpisodes()
        advanceUntilIdle()
        first.showEpisodesOf(1)
        advanceUntilIdle()
        first.playEpisode(first.episodeList.episodes!!.single { it.id == "e1" })

        val jumped = playing(first.state.value.playNext!!)
        jumped.onEnded()
        advanceTimeBy(1)
        assertEquals("Lies", jumped.state.value.nextEpisode!!.episode.displayName)
        advanceTimeBy(10_000)

        val next = jumped.state.value.playNext!!
        assertEquals(Watchable.Episode("e2"), next.item)
        assertEquals(EpisodeOf("s1", season = 1), next.episodeOf)
        assertEquals(600.0, next.startAtSeconds, 0.0)
    }

    @Test
    fun `the audio language picked in one Episode is kept in the next one, when it has a track in it`() = runTest(dispatcher) {
        darkOnServer()
        val english = PlayerTrack(TrackId(1, 0), TrackType.Audio, "en", null, supported = true, selected = true)
        val tamil = PlayerTrack(TrackId(2, 0), TrackType.Audio, "ta", null, supported = true)
        val first = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))
        first.onTracksChanged(listOf(english, tamil))
        first.chooseAudio(first.state.value.audioMenu.single { it.label == "Tamil" })
        first.openEpisodes()
        advanceUntilIdle()

        first.playEpisode(first.episodeList.episodes!!.single { it.id == "e2" })
        val next = first.state.value.playNext!!
        assertEquals("ta", next.audioLanguage)

        // The next file lists its tracks in another order, with English as its default.
        val second = playing(next)
        second.onTracksChanged(listOf(tamil.copy(id = TrackId(1, 0)), english.copy(id = TrackId(2, 0))))
        assertEquals(TrackId(1, 0), second.state.value.audioRequest)

        // A file with no Tamil track plays the track the player picks.
        val third = playing(next)
        third.onTracksChanged(listOf(english))
        assertNull(third.state.value.audioRequest)
    }

    @Test
    fun `the panel says so when the Server doesn't answer, and trying again loads the Episodes`() = runTest(dispatcher) {
        routes.status("/v1/titles/s1", 503)
        val player = playing(Playback(Watchable.Episode("e1"), blackGold, episodeOf = inDark))

        player.openEpisodes()
        advanceUntilIdle()
        assertTrue(player.episodeList.unreachable)
        assertNull(player.episodeList.episodes)

        darkOnServer()
        player.showEpisodesOf(player.episodeList.season)
        advanceUntilIdle()
        assertFalse(player.episodeList.unreachable)
        assertEquals(listOf("e1", "e2"), player.episodeList.episodes!!.map { it.id })
    }

    // ---- Subtitle timing ----

    /** The subtitle timings the fake Server was asked to save, in order: path to offsetMs. */
    private fun savedTimings(): List<Pair<String, Int>> =
        generateSequence { server.takeRequest(0, TimeUnit.MILLISECONDS) }
            .filter { it.method == "PUT" && it.url.encodedPath.endsWith("/subtitle-timing") }
            .map { it.url.encodedPath to Json.parseToJsonElement(it.body!!.utf8()).jsonObject["offsetMs"]!!.jsonPrimitive.int }
            .toList()

    @Test
    fun `Timing is offered only while a subtitle track is on`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))
        player.onTracksChanged(listOf(englishBuiltIn, tamilBuiltIn))
        assertFalse(player.state.value.subtitlesOn)

        player.chooseSubtitle(player.state.value.subtitleMenu.single { it.label == "English" })
        player.onTracksChanged(listOf(englishBuiltIn.copy(selected = true), tamilBuiltIn))
        assertTrue(player.state.value.subtitlesOn)
    }

    @Test
    fun `Later shows the new timing at once, then the player applies it and the Server saves it once the viewer stops`() =
        runTest(dispatcher) {
            routes.json("/v1/versions/v-m1/subtitle-timing", """{"offsetMs":800}""")
            val player = player(versionOf("m1"))
            assertEquals("As in the file", player.state.value.subtitleTimingLabel)
            assertEquals("0.0 s", player.state.value.subtitleTimingValue)

            repeat(8) {
                player.subtitlesLater()
                advanceTimeBy(300)
            }
            assertEquals(800, player.state.value.subtitleOffsetMs)
            assertEquals("Subtitles 0.8 s later", player.state.value.subtitleTimingLabel)
            assertEquals("+0.8 s", player.state.value.subtitleTimingValue)
            assertEquals(0, player.state.value.appliedSubtitleOffsetMs)

            advanceUntilIdle()
            assertEquals(800, player.state.value.appliedSubtitleOffsetMs)
            assertEquals(listOf("/v1/versions/v-m1/subtitle-timing" to 800), savedTimings())
        }

    @Test
    fun `a Version's saved timing applies from the start, and Reset then Earlier move the subtitles before it`() =
        runTest(dispatcher) {
            val player = player(versionOf("m1", subtitleOffsetMs = 800))
            assertEquals(800, player.state.value.appliedSubtitleOffsetMs)
            assertEquals("Subtitles 0.8 s later", player.state.value.subtitleTimingLabel)

            player.resetSubtitleTiming()
            assertEquals("As in the file", player.state.value.subtitleTimingLabel)
            repeat(3) { player.subtitlesEarlier() }
            assertEquals("Subtitles 0.3 s earlier", player.state.value.subtitleTimingLabel)
            assertEquals("−0.3 s", player.state.value.subtitleTimingValue)
            advanceUntilIdle()
            assertEquals(-300, player.state.value.appliedSubtitleOffsetMs)
            assertEquals(listOf("/v1/versions/v-m1/subtitle-timing" to -300), savedTimings())
        }

    @Test
    fun `timing stops at 10 seconds either way, and pressing back to the applied timing changes nothing`() = runTest(dispatcher) {
        val player = player(versionOf("m1", subtitleOffsetMs = 9_900))
        repeat(3) { player.subtitlesLater() }
        assertEquals(10_000, player.state.value.subtitleOffsetMs)
        advanceUntilIdle()
        assertEquals(10_000, player.state.value.appliedSubtitleOffsetMs)

        player.subtitlesEarlier()
        player.subtitlesLater()
        advanceUntilIdle()
        assertEquals(listOf("/v1/versions/v-m1/subtitle-timing" to 10_000), savedTimings())
    }

    @Test
    fun `the timing still applies when the Server can't save it`() = runTest(dispatcher) {
        routes.status("/v1/versions/v-m1/subtitle-timing", 500)
        val player = player(versionOf("m1"))
        player.subtitlesLater()
        advanceUntilIdle()
        assertEquals(100, player.state.value.appliedSubtitleOffsetMs)
        assertNull(player.state.value.error)
    }

    @Test
    fun `while the player reloads to apply the timing it has no tracks, and the menus stay as they were`() = runTest(dispatcher) {
        val player = player(versionOf("m1"))
        player.onTracksChanged(listOf(englishBuiltIn.copy(selected = true), tamilBuiltIn))
        val menu = player.state.value.subtitleMenu

        player.onTracksChanged(emptyList())
        assertEquals(menu, player.state.value.subtitleMenu)
        assertTrue(player.state.value.subtitlesOn)
    }
}
