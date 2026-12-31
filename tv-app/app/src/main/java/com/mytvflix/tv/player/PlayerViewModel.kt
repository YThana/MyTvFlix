package com.mytvflix.tv.player

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.mytvflix.tv.server.Credits
import com.mytvflix.tv.server.Episode
import com.mytvflix.tv.server.Intro
import com.mytvflix.tv.server.SeasonSummary
import com.mytvflix.tv.server.SeriesDetail
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.ServerUnreachableException
import com.mytvflix.tv.server.Version
import com.mytvflix.tv.server.Watchable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.util.Locale
import kotlin.math.abs

enum class TrackType { Video, Audio, Text }

/** Where a track sits in the player's track list (its group and its index in that group). */
data class TrackId(val group: Int, val index: Int)

/** One track of the playing file as the player reports it, free of Media3 types. */
data class PlayerTrack(
    val id: TrackId,
    val type: TrackType,
    /** BCP 47 code such as "en", or null when the file does not say. */
    val language: String?,
    val label: String?,
    /** Whether this TV can decode the track. */
    val supported: Boolean,
    val selected: Boolean = false,
    /** MIME type of the samples, such as "audio/eac3". */
    val codec: String? = null,
    /** Audio channels (6 for 5.1), or null. */
    val channels: Int? = null,
)

/** What the player should show as subtitles. */
sealed interface SubtitleRequest {
    data object Off : SubtitleRequest

    /** Whichever track is in this language (the remembered choice). */
    data class Language(val code: String) : SubtitleRequest

    /** Exactly this track (picked from the menu). */
    data class Track(val id: TrackId) : SubtitleRequest
}

/** A `.srt` file for the player to load next to the video; Media3 then reports it as a text track with [label]. */
data class SideloadedSubtitle(val url: String, val language: String?, val label: String)

/** One entry of the Subtitles menu: Off, or a track. */
data class SubtitleOption(val label: String, val track: TrackId?, val selected: Boolean)

/** One entry of the Audio menu. A track this TV can't decode is listed but not [playable]. */
data class AudioOption(val label: String, val track: TrackId, val selected: Boolean, val playable: Boolean)

/** Why playback stopped. */
enum class PlayerError {
    /** The TV can't decode the Version (or it is damaged): it is the Version, not the TV App. */
    Unplayable,

    /** The Server answered that the Version is gone (deleted or moved since the page was opened). */
    VersionGone,

    /** The Server can't be reached: the computer may be off, asleep or off the Wi-Fi. */
    ServerLost;

    /** The message the viewer sees, naming the Movie or Episode that was playing. */
    fun messageFor(item: Watchable): String {
        val what = if (item is Watchable.Episode) "Episode" else "Movie"
        return when (this) {
            Unplayable -> "This $what can't be played on this TV"
            VersionGone -> "This $what is no longer in the Library"
            ServerLost -> SERVER_LOST_MESSAGE
        }
    }
}

/** The start-up message, shown too when the Server goes away during playback. */
const val SERVER_LOST_MESSAGE = "Can't find your Server: check that the computer is on and connected to Wi-Fi"

data class PlayerState(
    val subtitleRequest: SubtitleRequest = SubtitleRequest.Off,
    /** "Off" first, then every subtitle track: built into the file or a .srt next to it. */
    val subtitleMenu: List<SubtitleOption> = listOf(SubtitleOption(OFF, null, selected = true)),
    /** The audio track the viewer picked; null leaves it to the player, which picks one this TV can play. */
    val audioRequest: TrackId? = null,
    val audioMenu: List<AudioOption> = emptyList(),
    /** Set when playback can't go on; the player shows its message and Back returns to the page. */
    val error: PlayerError? = null,
    /** After an Episode ends: the countdown to the next Episode, shown with Play now and Cancel. */
    val nextEpisode: NextEpisodeCountdown? = null,
    /** When an Episode's Credits start: Next episode (counting down, or with Skip to scene when a Post-credits scene follows). */
    val creditsPrompt: CreditsPrompt? = null,
    /** The countdown has run out: the screen should play this (then call [PlayerViewModel.onPlayNextHandled]). */
    val playNext: Playback? = null,
    /** The Episode's Intro is playing: Skip intro shows ([PlayerViewModel.skipIntro]). */
    val skipIntro: Boolean = false,
    /** Try again found the Server: the screen should play again from here (then call [PlayerViewModel.onResumeHandled]). */
    val resumeAtSeconds: Double? = null,
    /** Try again is checking whether the Server answers. */
    val checkingServer: Boolean = false,
    /** What the Episodes panel shows, once opened ([PlayerViewModel.openEpisodes]); null until then, and for a Movie. */
    val episodeList: EpisodeList? = null,
    /**
     * Subtitle timing as the Subtitles panel shows it: the subtitles show this many milliseconds later
     * (negative: earlier) than the file says. It follows each Earlier and Later at once.
     */
    val subtitleOffsetMs: Int = 0,
    /**
     * The subtitle timing the player should use: [subtitleOffsetMs] once the viewer stops pressing Earlier
     * or Later (applying it reloads the subtitles, so not at every press).
     */
    val appliedSubtitleOffsetMs: Int = 0,
    /** How subtitles look: the viewer's remembered style, applied at once when they change it. */
    val subtitleStyle: SubtitleStyle = SubtitleStyle(),
) {
    /** Whether a subtitle track is on: only then does the Subtitles panel offer Timing. */
    val subtitlesOn: Boolean get() = subtitleMenu.any { it.track != null && it.selected }

    /** "Subtitles 0.8 s later", "Subtitles 1.2 s earlier", or "As in the file". */
    val subtitleTimingLabel: String get() = when {
        subtitleOffsetMs == 0 -> "As in the file"
        else -> "Subtitles ${String.format(Locale.ROOT, "%.1f", abs(subtitleOffsetMs) / 1000.0)} s " +
            if (subtitleOffsetMs > 0) "later" else "earlier"
    }

    /** The same timing, short, between Earlier and Later: "+0.8 s" (later), "−0.3 s" (earlier) or "0.0 s". */
    val subtitleTimingValue: String get() {
        val sign = when { subtitleOffsetMs > 0 -> "+"; subtitleOffsetMs < 0 -> "−"; else -> "" }
        return sign + String.format(Locale.ROOT, "%.1f", abs(subtitleOffsetMs) / 1000.0) + " s"
    }
}

/** How much each Earlier or Later moves the subtitles. */
const val SUBTITLE_TIMING_STEP_MS = 100

/** Subtitle timing goes up to 10 seconds either way. */
const val MAX_SUBTITLE_OFFSET_MS = 10_000

/** How long after the last Earlier or Later the timing is applied (and saved on the Server). */
const val SUBTITLE_TIMING_SETTLE_MS = 800L

/**
 * The player's Episodes panel: the Series' [seasons] for the Season picker, the Season shown ([season])
 * and its [episodes] in episode order (null while they load), and which Episode is playing ([playingId]).
 * [unreachable] is set when the Server didn't answer.
 */
data class EpisodeList(
    val seasons: List<SeasonSummary>,
    val season: Int,
    val episodes: List<Episode>?,
    val playingId: String,
    val unreachable: Boolean = false,
)

/** "Next episode in 10 seconds", counting down to [episode]. */
data class NextEpisodeCountdown(val episode: Episode, val secondsLeft: Int) {
    val message: String get() = "Next episode in $secondsLeft ${if (secondsLeft == 1) "second" else "seconds"}"
}

/**
 * Shown in the corner when an Episode's Credits start:
 * - Without a Post-credits scene: [episode] is the next Episode and [secondsLeft] counts down 10 → 1.
 * - With a Post-credits scene: [secondsLeft] is null (never counts down), [episode] is the next
 *   Episode (or null after the last Episode), and Skip to scene jumps past the Credits.
 */
data class CreditsPrompt(
    val episode: Episode?,
    val postCreditsScene: Boolean,
    val secondsLeft: Int? = null,
) {
    val message: String get() = when {
        postCreditsScene -> "There's a scene after the credits"
        secondsLeft != null -> "Next episode in $secondsLeft ${if (secondsLeft == 1) "second" else "seconds"}"
        else -> "Next episode"
    }
}

/** How often, while playing, the player checks whether the Intro is playing. */
const val INTRO_CHECK_INTERVAL_MS = 500L

/** While the Server is still finding the playing Episode's Intro: how often the player asks again, and until how far in. */
const val INTRO_LOOKUP_INTERVAL_MS = 30_000L
const val INTRO_LOOKUP_UNTIL_SECONDS = 600.0

/** How long the next-Episode countdown runs once an Episode ends. */
const val NEXT_EPISODE_COUNTDOWN_SECONDS = 10

private const val OFF = "Off"

/** How often Watch Progress is reported while playing. */
const val PROGRESS_REPORT_INTERVAL_MS = 10_000L

/** Where the player is: seconds in, of how long (null while the player does not know). */
data class PlaybackPosition(val positionSeconds: Double, val durationSeconds: Double?)

/**
 * Player state for one Movie or Episode: the subtitle and audio menus, which tracks the player
 * should use, the message when the file can't be played or the Server is lost, and Watch Progress.
 * Media3 reports tracks, errors and play/pause in; the player screen applies [PlayerState.subtitleRequest]
 * to Media3 and starts at [startPositionMs].
 *
 * Watch Progress is reported to the Server about every 10 seconds while playing, and on pause and on
 * leaving the player ([onExit]). Once the Server is lost nothing more is reported, so the Server keeps
 * the last Watch Progress it received, and [tryAgain] resumes from there once the Server answers.
 * Reports made on leaving run in [reportScope] (default: this ViewModel's scope), which outlives the
 * player screen.
 */
class PlayerViewModel(
    val playback: Playback,
    private val subtitleChoice: SubtitleChoiceStore,
    private val client: ServerClient,
    private val reportScope: CoroutineScope? = null,
) : ViewModel() {
    val version: Version get() = playback.version

    /** Where the player starts: the Watch Progress when resuming, else the beginning. */
    val startPositionMs: Long = (playback.startAtSeconds * 1000).toLong()

    /** Headers the player's own requests (stream, subtitles) need: the approval token, for a Server that only answers approved TVs. */
    val requestHeaders: Map<String, String> get() = client.requestHeaders()

    private val _state = MutableStateFlow(
        PlayerState(subtitleOffsetMs = playback.version.subtitleOffsetMs, appliedSubtitleOffsetMs = playback.version.subtitleOffsetMs),
    )
    val state: StateFlow<PlayerState> = _state.asStateFlow()

    /** What the viewer is told when playback has stopped, or null while it can go on. */
    val errorMessage: String? get() = _state.value.error?.messageFor(playback.item)

    /** The `.srt` files next to the Version, for the player to load alongside the video. */
    val sideloadedSubtitles: List<SideloadedSubtitle> = version.sidecarSubtitles.map {
        SideloadedSubtitle(
            url = it.url,
            language = it.language,
            label = "${it.language?.let(::languageName) ?: "Subtitles"} (.srt)",
        )
    }

    private var tracks: List<PlayerTrack> = emptyList()
    private var chosenHere = false
    private var audioChosenHere = false
    private var remembered: SubtitleChoice = SubtitleChoice.Off

    private var position: () -> PlaybackPosition? = { null }
    private var ticker: Job? = null
    /** While playing an Episode whose Intro is known: watches for the Intro, to show Skip intro. */
    private var introWatch: Job? = null
    /** Only a Movie or Episode that has really played gets Watch Progress (not a Version that failed to start). */
    private var hasPlayed = false
    /** The last position the Server took as Watch Progress: where Try again resumes. */
    private var lastReportedSeconds: Double = playback.startAtSeconds

    /** Whether the viewer changed the subtitle style here (before the remembered one had loaded). */
    private var styledHere = false

    init {
        // Subtitles start off; once the viewer has chosen, their last choice applies.
        viewModelScope.launch {
            remembered = subtitleChoice.load()
            if (!chosenHere) _state.update { it.copy(subtitleRequest = rememberedRequest()) }
        }
        viewModelScope.launch {
            val style = subtitleChoice.loadStyle()
            if (!styledHere) _state.update { it.copy(subtitleStyle = style) }
        }
    }

    /** A new subtitle style (Size, Colour or Background in the Subtitles panel): shown at once, and remembered. */
    fun changeSubtitleStyle(style: SubtitleStyle) {
        styledHere = true
        _state.update { it.copy(subtitleStyle = style) }
        viewModelScope.launch { subtitleChoice.saveStyle(style) }
    }

    /**
     * The remembered choice as a request. Subtitles on with no language need the tracks: the first
     * track with no language, or else the first track; until the tracks are known they stay off.
     */
    private fun rememberedRequest(): SubtitleRequest = when (val choice = remembered) {
        SubtitleChoice.Off -> SubtitleRequest.Off
        is SubtitleChoice.Language -> SubtitleRequest.Language(choice.code)
        SubtitleChoice.OnWithoutLanguage -> {
            val text = tracks.filter { it.type == TrackType.Text }
            (text.firstOrNull { it.language == null } ?: text.firstOrNull())
                ?.let { SubtitleRequest.Track(it.id) } ?: SubtitleRequest.Off
        }
    }

    /** The viewer picked Off or a track in the Subtitles menu; the choice is remembered for next time. */
    fun chooseSubtitle(option: SubtitleOption) {
        chosenHere = true
        val track = tracks.find { it.id == option.track }
        _state.update { it.copy(subtitleRequest = track?.let { t -> SubtitleRequest.Track(t.id) } ?: SubtitleRequest.Off) }
        val choice = when {
            track == null -> SubtitleChoice.Off
            // A track that doesn't say its language: next time, subtitles are on with a track like it.
            track.language == null -> SubtitleChoice.OnWithoutLanguage
            else -> SubtitleChoice.Language(track.language)
        }
        remembered = choice
        viewModelScope.launch { subtitleChoice.save(choice) }
    }

    /** The player found the Version's tracks, or changed which ones are selected. */
    fun onTracksChanged(tracks: List<PlayerTrack>) {
        // While the player reloads (to apply subtitle timing) it briefly has no tracks: the menus stay.
        if (tracks.isEmpty() && this.tracks.isNotEmpty()) return
        this.tracks = tracks
        // Media3 does not fail when no video (or audio) track is decodable: it plays sound over
        // a black screen (or a silent picture). That is a Version this TV can't play.
        val undecodable = listOf(TrackType.Video, TrackType.Audio).any { type ->
            tracks.any { it.type == type } && tracks.none { it.type == type && it.supported }
        }
        val pickTrack = !chosenHere && remembered == SubtitleChoice.OnWithoutLanguage
        // The audio language picked in the Episode before, when this file has a track in it.
        val keptAudio = playback.audioLanguage?.takeUnless { audioChosenHere }?.let { language ->
            tracks.firstOrNull { it.type == TrackType.Audio && it.supported && it.language == language }?.id
        }
        _state.update {
            it.copy(
                subtitleRequest = if (pickTrack && it.subtitleRequest !is SubtitleRequest.Track) rememberedRequest() else it.subtitleRequest,
                subtitleMenu = subtitleMenu(),
                audioMenu = audioMenu(),
                audioRequest = it.audioRequest ?: keptAudio,
                error = it.error ?: PlayerError.Unplayable.takeIf { undecodable },
            )
        }
    }

    /**
     * The viewer picked a track in the Audio menu. It is for this Movie or Episode only, except that its
     * language is kept when the player moves on to another Episode of the Series.
     */
    fun chooseAudio(option: AudioOption) {
        if (!option.playable) return
        audioChosenHere = true
        _state.update { it.copy(audioRequest = option.track) }
    }

    /** The audio language to keep in the next Episode: the one picked here, or else the one kept from before. */
    private fun audioLanguageToKeep(): String? {
        val picked = _state.value.audioRequest ?: return playback.audioLanguage
        return tracks.find { it.id == picked }?.language ?: playback.audioLanguage
    }

    private fun audioMenu(): List<AudioOption> = tracks.filter { it.type == TrackType.Audio }.map { track ->
        val name = listOfNotNull(
            track.label ?: track.language?.let(::languageName),
            listOfNotNull(track.codec?.let(::codecName), track.channels?.let(::channelLayout)).joinToString(" ").ifEmpty { null },
        ).joinToString(" · ").ifEmpty { "Audio" }
        AudioOption(
            label = if (track.supported) name else "$name (can't play on this TV)",
            track = track.id,
            selected = track.selected,
            playable = track.supported,
        )
    }

    /**
     * The player stopped with Media3's `PlaybackException.errorCode`, and the HTTP status when the
     * Server answered the stream request with an error.
     */
    fun onPlaybackError(errorCode: Int, httpStatus: Int? = null) {
        ticker?.cancel()
        creditsWatch?.cancel()
        creditsJob?.cancel()
        // The Server no longer approves this TV (removed on its settings page): the TV App shows its pairing screen.
        if (httpStatus == 401) client.approvalLost()
        _state.update { it.copy(error = playerErrorFor(errorCode, httpStatus), creditsPrompt = null) }
    }

    /**
     * Try again, after the Server was lost: once the Server answers, playback resumes from the last
     * Watch Progress the Server received ([PlayerState.resumeAtSeconds]); otherwise the message stays.
     */
    fun tryAgain() {
        if (_state.value.error != PlayerError.ServerLost || _state.value.checkingServer) return
        _state.update { it.copy(checkingServer = true) }
        viewModelScope.launch {
            val back = try {
                client.serverInfo()
                true
            } catch (e: ServerUnreachableException) {
                false
            }
            _state.update {
                if (back) it.copy(error = null, checkingServer = false, resumeAtSeconds = lastReportedSeconds)
                else it.copy(checkingServer = false)
            }
        }
    }

    /** Call once the screen has started playing again from [PlayerState.resumeAtSeconds]. */
    fun onResumeHandled() {
        _state.update { it.copy(resumeAtSeconds = null) }
    }

    /** Gives the ViewModel the player's position, read whenever Watch Progress is reported. */
    fun attach(position: () -> PlaybackPosition?) {
        this.position = position
    }

    /** Media3's `onIsPlayingChanged`: while playing, report every 10 s; on pause (or stop), report now. */
    fun onPlayingChanged(playing: Boolean) {
        watchForIntro(playing)
        watchForCredits(playing)
        ticker?.cancel()
        if (playing && _state.value.error == null) {
            hasPlayed = true
            endedBeforeAway = false
            ticker = viewModelScope.launch {
                while (isActive) {
                    delay(PROGRESS_REPORT_INTERVAL_MS)
                    reportProgress(viewModelScope)
                }
            }
        } else if (!playing) {
            reportProgress(viewModelScope)
        }
    }

    /** The viewer is leaving the player (Back, or the TV App going away): report where playback got to. */
    fun onExit() {
        ticker?.cancel()
        introWatch?.cancel()
        introLookup?.cancel()
        creditsWatch?.cancel()
        creditsLookup?.cancel()
        creditsJob?.cancel()
        countdown?.cancel()
        reportProgress(reportScope ?: viewModelScope)
    }

    // ---- Leaving the TV App with the player open, and coming back ----

    private var away = false
    /** The file had ended when the viewer left: loading it again on return makes Media3 say so once more. */
    private var endedBeforeAway = false

    /**
     * The TV App left the screen with the player open (Home button, TV off), maybe until tomorrow. The
     * screen stops the player, giving up its decoders, sound output and connection to the Server: held
     * through the TV's standby and a Server restart, they can come back with sound and picture out of step.
     */
    fun onAway(ended: Boolean) {
        away = true
        endedBeforeAway = ended
    }

    /** The TV App is on screen: whether the player was stopped by [onAway] and should load the video again, where it was. */
    fun onReturn(): Boolean {
        val wasAway = away
        away = false
        return wasAway && _state.value.error == null
    }

    // ---- Skip intro ----

    /** Where the Intro is: the Version's, or found by the Server since playback started ([lookForIntro]). */
    private var intro: Intro? = version.intro
    private var playing = false
    /** While the Server is still finding this Episode's Intro: asks it again now and then. */
    private var introLookup: Job? = null

    /**
     * While playing, checks twice a second whether the Intro is playing; Skip intro shows from its start
     * until a second before its end (there is nothing left to skip then). On pause it stays as it is.
     */
    private fun watchForIntro(playing: Boolean) {
        this.playing = playing
        introWatch?.cancel()
        if (playing) lookForIntro()
        val intro = intro ?: return
        if (!playing || _state.value.error != null) return
        introWatch = viewModelScope.launch {
            while (isActive) {
                val seconds = position()?.positionSeconds
                val inIntro = seconds != null && seconds >= intro.startSeconds && seconds < intro.endSeconds - 1
                if (_state.value.skipIntro != inIntro) _state.update { it.copy(skipIntro = inIntro) }
                delay(INTRO_CHECK_INTERVAL_MS)
            }
        }
    }

    /**
     * The Episode started before the Server found its Intro (it is queued or being checked): ask the
     * Server again every [INTRO_LOOKUP_INTERVAL_MS] while still in the first [INTRO_LOOKUP_UNTIL_SECONDS]
     * of the Episode, and offer Skip intro as soon as the Intro is known.
     */
    private fun lookForIntro() {
        val of = playback.episodeOf ?: return
        if (intro != null || version.introStatus?.pending != true || introLookup?.isActive == true) return
        introLookup = viewModelScope.launch {
            while (isActive) {
                delay(INTRO_LOOKUP_INTERVAL_MS)
                val seconds = position()?.positionSeconds ?: continue
                if (seconds > INTRO_LOOKUP_UNTIL_SECONDS) return@launch
                val now = try {
                    client.season(of.seriesId, of.season).episodes
                        .firstOrNull { it.id == playback.item.id }?.versions?.firstOrNull { it.id == version.id }
                } catch (e: ServerUnreachableException) {
                    null
                } ?: continue
                now.intro?.let { found ->
                    intro = found
                    watchForIntro(playing)
                    return@launch
                }
                if (now.introStatus?.pending != true) return@launch
            }
        }
    }

    /** The viewer pressed Skip intro: Skip intro goes, and this is where to play from (the Intro's end), in milliseconds. */
    fun skipIntro(): Long? {
        val intro = intro ?: return null
        _state.update { it.copy(skipIntro = false) }
        return (intro.endSeconds * 1000).toLong()
    }

    // ---- Credits & Post-credits scene ----

    /** Where the Credits are: the Version's, or found by the Server since playback started ([lookForCredits]). */
    private var credits: Credits? = version.credits
    private var postCreditsScene: Boolean = version.postCreditsScene
    private var creditsWatch: Job? = null
    private var creditsLookup: Job? = null
    private var creditsJob: Job? = null
    /** The viewer chose Watch credits (or there is no next Episode): stay quiet until they seek back before the Credits. */
    private var creditsDismissed = false

    private fun watchForCredits(playing: Boolean) {
        creditsWatch?.cancel()
        if (playback.item !is Watchable.Episode || playback.episodeOf == null) return
        if (playing) lookForCredits()
        val credits = credits ?: return
        if (!playing || _state.value.error != null) return
        creditsWatch = viewModelScope.launch {
            while (isActive) {
                val seconds = position()?.positionSeconds
                if (seconds != null) {
                    val inCredits = seconds >= credits.startSeconds && (!postCreditsScene || seconds < credits.endSeconds - 1)
                    when {
                        seconds < credits.startSeconds -> {
                            if (_state.value.creditsPrompt != null || creditsJob?.isActive == true) {
                                creditsJob?.cancel()
                                _state.update { it.copy(creditsPrompt = null) }
                            }
                            creditsDismissed = false
                        }
                        postCreditsScene && seconds >= credits.endSeconds - 1 -> {
                            if (_state.value.creditsPrompt != null) {
                                creditsJob?.cancel()
                                _state.update { it.copy(creditsPrompt = null) }
                            }
                        }
                        inCredits && !creditsDismissed && _state.value.creditsPrompt == null && creditsJob?.isActive != true -> {
                            startCreditsPrompt()
                        }
                    }
                }
                delay(INTRO_CHECK_INTERVAL_MS)
            }
        }
    }

    /**
     * The Episode started before the Server found its Credits (it is queued or being checked): ask the
     * Server again every [INTRO_LOOKUP_INTERVAL_MS] until found or none.
     */
    private fun lookForCredits() {
        val of = playback.episodeOf ?: return
        if (credits != null || version.creditsStatus?.pending != true || creditsLookup?.isActive == true) return
        creditsLookup = viewModelScope.launch {
            while (isActive) {
                delay(INTRO_LOOKUP_INTERVAL_MS)
                val now = try {
                    client.season(of.seriesId, of.season).episodes
                        .firstOrNull { it.id == playback.item.id }?.versions?.firstOrNull { it.id == version.id }
                } catch (e: ServerUnreachableException) {
                    null
                } ?: continue
                now.credits?.let { found ->
                    credits = found
                    postCreditsScene = now.postCreditsScene
                    watchForCredits(playing)
                    return@launch
                }
                if (now.creditsStatus?.pending != true) return@launch
            }
        }
    }

    private fun startCreditsPrompt() {
        val item = playback.item as? Watchable.Episode ?: return
        val seriesId = playback.episodeOf?.seriesId ?: return
        val hasPostCredits = postCreditsScene
        creditsJob = viewModelScope.launch {
            val next = try {
                client.nextEpisode(item.id)
            } catch (e: ServerUnreachableException) {
                null
            }
            if (hasPostCredits) {
                _state.update { it.copy(creditsPrompt = CreditsPrompt(next, postCreditsScene = true, secondsLeft = null)) }
                return@launch
            }
            if (next == null) {
                creditsDismissed = true
                return@launch
            }
            for (secondsLeft in NEXT_EPISODE_COUNTDOWN_SECONDS downTo 1) {
                _state.update { it.copy(creditsPrompt = CreditsPrompt(next, postCreditsScene = false, secondsLeft = secondsLeft)) }
                delay(1_000)
            }
            creditsDismissed = true
            _state.update {
                it.copy(
                    creditsPrompt = null,
                    playNext = next.playback(seriesId, playback.title).copy(audioLanguage = audioLanguageToKeep()),
                )
            }
        }
    }

    /** The viewer pressed Watch credits (or Back): dismiss the panel and let playback go on. */
    fun watchCredits() {
        creditsDismissed = true
        creditsJob?.cancel()
        _state.update { it.copy(creditsPrompt = null) }
    }

    /** The viewer pressed Skip to scene: dismiss the panel and jump to the Post-credits scene, in milliseconds. */
    fun skipToPostCreditsScene(): Long? {
        val credits = credits ?: return null
        creditsDismissed = true
        creditsJob?.cancel()
        _state.update { it.copy(creditsPrompt = null) }
        return (credits.endSeconds * 1000).toLong()
    }

    private var countdown: Job? = null

    /**
     * Media3 reached the end of the file. After an Episode, the Server is asked for the next one (in
     * Season and Episode order, across Seasons) and "Next episode in 10 seconds" counts down, then
     * [PlayerState.playNext] is set. There is no countdown after a Movie or after the last Episode.
     * The countdown runs on the ViewModel's dispatcher, so tests drive it in virtual time.
     */
    fun onEnded() {
        if (endedBeforeAway) {
            endedBeforeAway = false
            return
        }
        val item = playback.item as? Watchable.Episode ?: return
        val seriesId = playback.episodeOf?.seriesId ?: return
        if (countdown?.isActive == true || creditsJob?.isActive == true) return
        _state.update { it.copy(creditsPrompt = null) }
        countdown = viewModelScope.launch {
            val next = try {
                client.nextEpisode(item.id)
            } catch (e: ServerUnreachableException) {
                null
            } ?: return@launch
            for (secondsLeft in NEXT_EPISODE_COUNTDOWN_SECONDS downTo 1) {
                _state.update { it.copy(nextEpisode = NextEpisodeCountdown(next, secondsLeft)) }
                delay(1_000)
            }
            _state.update {
                it.copy(
                    nextEpisode = null,
                    playNext = next.playback(seriesId, playback.title).copy(audioLanguage = audioLanguageToKeep()),
                )
            }
        }
    }

    /** The viewer pressed Cancel: the next Episode does not play. */
    fun cancelNextEpisode() {
        countdown?.cancel()
        _state.update { it.copy(nextEpisode = null) }
    }

    /** The viewer pressed Play now / Next episode: the next Episode plays at once, without waiting for the countdown. */
    fun playNextEpisodeNow() {
        (_state.value.nextEpisode?.episode ?: _state.value.creditsPrompt?.episode)?.let(::playEpisode)
    }

    /** Call once the screen has started playing [PlayerState.playNext]. */
    fun onPlayNextHandled() {
        _state.update { it.copy(playNext = null) }
    }

    // ---- Episodes panel ----

    /** Whether the player offers the Episodes panel: only while an Episode plays. */
    val hasEpisodes: Boolean get() = playback.episodeOf != null

    private var loadingEpisodes: Job? = null

    /**
     * The viewer opened the Episodes panel: it shows the Season playing, fetched afresh each time for
     * its Watched marks and Watch Progress. Playback carries on meanwhile.
     */
    fun openEpisodes() {
        val of = playback.episodeOf ?: return
        showSeason(of.season, _state.value.episodeList?.seasons.orEmpty())
    }

    /** The viewer picked Season [season] in the panel's Season picker. */
    fun showEpisodesOf(season: Int) {
        val list = _state.value.episodeList ?: return
        if (list.season == season && list.episodes != null) return
        showSeason(season, list.seasons)
    }

    private fun showSeason(season: Int, seasons: List<SeasonSummary>) {
        val seriesId = playback.episodeOf?.seriesId ?: return
        loadingEpisodes?.cancel()
        // The Season on screen stays there while it is fetched again; another Season shows as loading.
        val shown = _state.value.episodeList?.takeIf { it.season == season && !it.unreachable }?.episodes
        _state.update { it.copy(episodeList = EpisodeList(seasons, season, shown, playingId = playback.item.id)) }
        loadingEpisodes = viewModelScope.launch {
            try {
                val all = seasons.ifEmpty { (client.title(seriesId) as? SeriesDetail)?.seasons.orEmpty() }
                val episodes = client.season(seriesId, season).episodes
                _state.update { it.copy(episodeList = EpisodeList(all, season, episodes, playback.item.id)) }
            } catch (e: ServerUnreachableException) {
                // Episodes already on screen stay; with none, the panel says the Server didn't answer.
                _state.update { state ->
                    state.copy(episodeList = state.episodeList?.let { if (it.episodes == null) it.copy(unreachable = true) else it })
                }
            }
        }
    }

    /**
     * The viewer picked [episode] in the Episodes panel. Another Episode plays in place of this one, from
     * its Watch Progress ([PlayerState.playNext]); this one's Watch Progress is reported as the player
     * moves on ([onExit]). Picking the Episode that is playing does nothing: the panel just closes.
     */
    fun playEpisode(episode: Episode) {
        val seriesId = playback.episodeOf?.seriesId ?: return
        if (episode.id == playback.item.id) return
        countdown?.cancel()
        creditsJob?.cancel()
        creditsDismissed = true
        _state.update {
            it.copy(
                nextEpisode = null,
                creditsPrompt = null,
                playNext = episode.playback(seriesId, playback.title).copy(audioLanguage = audioLanguageToKeep()),
            )
        }
    }

    // ---- Subtitle timing ----

    private var settling: Job? = null

    /** Earlier: the subtitles show 0.1 s earlier than now. */
    fun subtitlesEarlier() = setSubtitleOffset(_state.value.subtitleOffsetMs - SUBTITLE_TIMING_STEP_MS)

    /** Later: the subtitles show 0.1 s later than now (for subtitles that come before the words are said). */
    fun subtitlesLater() = setSubtitleOffset(_state.value.subtitleOffsetMs + SUBTITLE_TIMING_STEP_MS)

    /** Reset: the subtitles show when the file says. */
    fun resetSubtitleTiming() = setSubtitleOffset(0)

    /**
     * The panel shows the new timing at once; once the viewer stops pressing, the player applies it
     * ([PlayerState.appliedSubtitleOffsetMs]) and it is saved on the Server for this Version, so it is
     * already right next time, on every TV. Not reaching the Server keeps it for this time only.
     */
    private fun setSubtitleOffset(offsetMs: Int) {
        val offset = offsetMs.coerceIn(-MAX_SUBTITLE_OFFSET_MS, MAX_SUBTITLE_OFFSET_MS)
        _state.update { it.copy(subtitleOffsetMs = offset) }
        settling?.cancel()
        settling = viewModelScope.launch {
            delay(SUBTITLE_TIMING_SETTLE_MS)
            if (_state.value.appliedSubtitleOffsetMs == offset) return@launch
            _state.update { it.copy(appliedSubtitleOffsetMs = offset) }
            try {
                client.saveSubtitleTiming(version.id, offset)
            } catch (e: ServerUnreachableException) {
                // Kept for this time; the Server keeps the timing it had.
            }
        }
    }

    private fun reportProgress(scope: CoroutineScope) {
        if (!hasPlayed || _state.value.error != null) return
        val now = position() ?: return
        scope.launch {
            try {
                client.reportProgress(playback.item, now.positionSeconds, now.durationSeconds)
                lastReportedSeconds = now.positionSeconds
            } catch (e: ServerUnreachableException) {
                // The Server keeps the last Watch Progress it received; a lost stream shows the message.
            }
        }
    }

    private fun subtitleMenu(): List<SubtitleOption> {
        val text = tracks.filter { it.type == TrackType.Text }
        return listOf(SubtitleOption(OFF, null, selected = text.none { it.selected })) +
            text.map { SubtitleOption(labelOf(it), it.id, it.selected) }
    }

    private fun labelOf(track: PlayerTrack): String =
        track.label ?: track.language?.let(::languageName) ?: "Unknown language"
}

// Media3 `PlaybackException` error codes.
private const val IO_NETWORK_CONNECTION_FAILED = 2001
private const val IO_NETWORK_CONNECTION_TIMEOUT = 2002
private const val IO_BAD_HTTP_STATUS = 2004
private const val IO_FILE_NOT_FOUND = 2005

/**
 * Only a failed connection or a timeout means the Server is lost. A Server that answers "not found"
 * (404 or 410) no longer has the Version. Everything else (another HTTP error, parsing 3xxx,
 * decoding 4xxx, audio output 5xxx, …) means this TV can't play it.
 */
private fun playerErrorFor(errorCode: Int, httpStatus: Int?): PlayerError = when {
    errorCode == IO_NETWORK_CONNECTION_FAILED || errorCode == IO_NETWORK_CONNECTION_TIMEOUT -> PlayerError.ServerLost
    errorCode == IO_FILE_NOT_FOUND -> PlayerError.VersionGone
    errorCode == IO_BAD_HTTP_STATUS && (httpStatus == 404 || httpStatus == 410) -> PlayerError.VersionGone
    else -> PlayerError.Unplayable
}

private fun codecName(mimeType: String): String? = when (mimeType) {
    "audio/eac3" -> "Dolby Digital Plus"
    "audio/eac3-joc" -> "Dolby Atmos"
    "audio/ac3" -> "Dolby Digital"
    "audio/true-hd" -> "Dolby TrueHD"
    "audio/ac4" -> "Dolby AC-4"
    "audio/mp4a-latm" -> "AAC"
    "audio/vnd.dts", "audio/vnd.dts.hd", "audio/vnd.dts.uhd;profile=p2" -> "DTS"
    "audio/mpeg" -> "MP3"
    "audio/opus" -> "Opus"
    "audio/vorbis" -> "Vorbis"
    "audio/flac" -> "FLAC"
    else -> null
}

private fun channelLayout(channels: Int): String = when (channels) {
    1 -> "Mono"
    2 -> "Stereo"
    6 -> "5.1"
    8 -> "7.1"
    else -> "$channels channels"
}

/** "English" for "en" or "eng"; the code itself when Java does not know it. */
internal fun languageName(code: String): String =
    Locale.forLanguageTag(code).getDisplayLanguage(Locale.ENGLISH).ifEmpty { code }
