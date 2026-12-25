package com.mytvflix.tv.server

import java.io.File
import java.io.IOException

/** One video file of a Movie or Episode, ready to play from [streamUrl]. */
data class Version(
    val id: String,
    val fileName: String,
    /** Path inside the Media Folder, with "/" separators. */
    val path: String,
    val size: Long,
    /** Absolute URL that streams the file, with byte ranges so the player can seek. */
    val streamUrl: String,
    /** `.srt` files next to the video with the same base name. */
    val sidecarSubtitles: List<SidecarSubtitle> = emptyList(),
    /** Subtitle timing set for this file: its subtitles show this many milliseconds later (negative: earlier). */
    val subtitleOffsetMs: Int = 0,
    /** Where an Episode's Intro is in this file, for Skip intro; null for a Movie, or while the Server doesn't know. */
    val intro: Intro? = null,
    /** How far the Server has got finding [intro]; null for a Movie (or a Server that doesn't say). */
    val introStatus: IntroStatus? = null,
    /** Where an Episode's Credits are in this file; null for a Movie, or while the Server doesn't know. */
    val credits: Credits? = null,
    /** How far the Server has got finding [credits]; null for a Movie (or a Server that doesn't say). */
    val creditsStatus: IntroStatus? = null,
    /** Whether a unique Post-credits scene plays after [credits]. */
    val postCreditsScene: Boolean = false,
    /** Video resolution from the Server's probe (null when unknown). */
    val width: Int? = null,
    val height: Int? = null,
) {
    /** Compact quality label for the player header, e.g. "4K · HEVC" or "1080p". */
    val qualityBadge: String? get() {
        val res = when {
            height == null && width == null -> null
            (height ?: 0) >= 2100 || (width ?: 0) >= 3800 -> "4K"
            (height ?: 0) >= 1040 || (width ?: 0) >= 1900 -> "1080p"
            (height ?: 0) >= 700 || (width ?: 0) >= 1260 -> "720p"
            (height ?: 0) > 0 -> "${height}p"
            else -> null
        }
        val lower = fileName.lowercase()
        val codec = when {
            "hevc" in lower || "x265" in lower || "h265" in lower || "h.265" in lower -> "HEVC"
            "av1" in lower -> "AV1"
            else -> null
        }
        return listOfNotNull(res, codec).joinToString(" · ").ifEmpty { null }
    }
}

/** Where an Episode Version is in the Server finding its Intro. */
enum class IntroStatus {
    /** The Intro is known: Skip intro is offered. */
    Found,
    /** Checked; no Intro could be found. */
    None,
    /** Being looked at right now. */
    Checking,
    /** Not checked yet: the Server will reach it. */
    Queued,
    /** Alone in its Season: checked once another Episode of the Season arrives. */
    Waiting,
    ;

    /** Not known yet, but will be before long. */
    val pending: Boolean get() = this == Checking || this == Queued
}

/** The opening titles of an Episode, in seconds into its file. */
data class Intro(val startSeconds: Double, val endSeconds: Double)

/** The closing credits of an Episode, in seconds into its file. */
data class Credits(val startSeconds: Double, val endSeconds: Double)

/** A `.srt` file next to a Version, served by the Server as UTF-8 SubRip. */
data class SidecarSubtitle(
    /** BCP 47 or ISO 639 code from the file name ("en", "eng"), or null when the name has none. */
    val language: String?,
    val fileName: String,
    /** Absolute URL of the subtitle file. */
    val url: String,
)

data class ServerInfo(
    val name: String,
    val version: String,
    /** The Server's stable id, which the TV App remembers instead of its IP address. */
    val id: String? = null,
)

enum class TitleKind { Movie, Series }

/**
 * A Movie or Series as one entry of a row or list. [posterUrl] is the absolute URL of its
 * poster (or, with no Match, a frame from its video), or null while the Server has none.
 */
data class TitleSummary(
    val id: String,
    val kind: TitleKind,
    val title: String,
    val year: Int?,
    val posterUrl: String? = null,
    /** A Watched Movie, or a Series whose every Episode is Watched: marked on its poster. */
    val watched: Boolean = false,
) {
    /** "Black Gold (2026)", or just the title when the year is unknown. */
    val displayName: String get() = withYear(title, year)
}

/** One page of a Browse list. */
data class Page<T>(val items: List<T>, val offset: Int, val limit: Int, val total: Int)

/** Browse-all order: A–Z, or by date added (newest first). */
enum class BrowseSort { Title, Added }

/** A genre from the Titles' Matches, with how many Movies and Series have it. */
data class Genre(val name: String, val movieCount: Int, val seriesCount: Int) {
    fun countOf(kind: TitleKind): Int = if (kind == TitleKind.Movie) movieCount else seriesCount
}

sealed interface TitleDetail {
    val id: String
    val title: String
    val year: Int?
    val displayName: String get() = withYear(title, year)
}

/**
 * What a Title's Match says about it. Every field is null (and [genres] empty) for a Title with no
 * Match, except [backgroundUrl], which is then a frame from its video. URLs are absolute.
 */
data class TitleInfo(
    val backgroundUrl: String? = null,
    val description: String? = null,
    /** Catalogue rating out of 10, e.g. 7.4. */
    val rating: Double? = null,
    val runtimeMinutes: Int? = null,
    val genres: List<String> = emptyList(),
)

/** The Title at the top of the Home screen, shown large with its background image. */
data class FeaturedTitle(val title: TitleSummary, val info: TitleInfo) {
    val backgroundUrl: String? get() = info.backgroundUrl
    val description: String? get() = info.description
    val rating: Double? get() = info.rating
    val runtimeMinutes: Int? get() = info.runtimeMinutes
    val genres: List<String> get() = info.genres
}

/** One sideways-scrolling row of the Home screen. [id] is stable ("recently-added", "movies", "series", …). */
data class HomeRow(val id: String, val title: String, val items: List<TitleSummary>)

/**
 * The Home screen as the Server puts it together: [featured] is null for an empty Library, whose [rows]
 * are empty too. [continueWatching] is the Continue Watching row, shown first (empty when there is nothing to continue).
 */
data class Home(
    val featured: FeaturedTitle?,
    val rows: List<HomeRow>,
    val continueWatching: List<ContinueWatchingItem> = emptyList(),
)

/**
 * One entry of Continue Watching, as the Server's Watch Progress rules chose it: a Movie to resume,
 * or the Episode of a Series to resume or (the next unwatched one) to start.
 */
data class ContinueWatchingItem(
    /** The Movie, or the Series the [episode] belongs to. */
    val title: TitleSummary,
    /** The Episode to play; null for a Movie. */
    val episode: Episode?,
    /** Where to resume; null for a next Episode not started yet. */
    val progress: Progress?,
)

data class MovieDetail(
    override val id: String,
    override val title: String,
    override val year: Int?,
    /** Best first, as the Server orders them: highest resolution, then highest bitrate. */
    val versions: List<Version>,
    val posterUrl: String? = null,
    val info: TitleInfo = TitleInfo(),
    val watched: Boolean = false,
    /** Where the household stopped, or null when there is no unfinished Watch Progress. */
    val progress: Progress? = null,
) : TitleDetail {
    /** The best Version: the one that plays when the Movie is picked. */
    val versionToPlay: Version? get() = versions.firstOrNull()
}

data class SeriesDetail(
    override val id: String,
    override val title: String,
    override val year: Int?,
    /** In order of their numbers. */
    val seasons: List<SeasonSummary>,
    val posterUrl: String? = null,
    val info: TitleInfo = TitleInfo(),
) : TitleDetail

/** [name] is the Match's ("Season 1", "Specials"), or null with no Match. */
data class SeasonSummary(
    val number: Int,
    val episodeCount: Int,
    val name: String? = null,
    val posterUrl: String? = null,
) {
    /** The Match's name, or "Season 2". */
    val displayName: String get() = name ?: "Season $number"
}

/** [episodes] are in episode order. [name], [description] and [posterUrl] come from the Match (null with none). */
data class SeasonDetail(
    val seriesId: String,
    val number: Int,
    val episodes: List<Episode>,
    val name: String? = null,
    val description: String? = null,
    val posterUrl: String? = null,
)

/**
 * [versions] are best first, as the Server orders them: highest resolution, then highest bitrate.
 * [name], [description] and [runtimeMinutes] come from the Match (null with none). [thumbnailUrl] is
 * the Match's thumbnail or else a frame from the Episode's video (null until the Server has one).
 */
data class Episode(
    val id: String,
    val season: Int,
    val episode: Int,
    val versions: List<Version>,
    val name: String? = null,
    val description: String? = null,
    val runtimeMinutes: Int? = null,
    val thumbnailUrl: String? = null,
    val watched: Boolean = false,
    /** Where the household stopped, or null when there is no unfinished Watch Progress. */
    val progress: Progress? = null,
) {
    /** The Match's name, or "Episode 3" from the parsed number. */
    val displayName: String get() = name ?: "Episode $episode"

    /** The best Version: the one that plays when the Episode is picked. */
    val versionToPlay: Version get() = versions.first()

    /** Where the Server is in finding the Intro of the Version that plays. */
    val introStatus: IntroStatus? get() = versions.firstOrNull()?.introStatus

    /** Where the Server is in finding the Credits of the Version that plays. */
    val creditsStatus: IntroStatus? get() = versions.firstOrNull()?.creditsStatus

    /** Combined finding status of the Version's Intro and Credits (whichever still has work to do). */
    val markerStatus: IntroStatus? get() {
        val statuses = listOfNotNull(introStatus, creditsStatus)
        if (statuses.isEmpty()) return null
        return when {
            IntroStatus.Checking in statuses -> IntroStatus.Checking
            IntroStatus.Queued in statuses -> IntroStatus.Queued
            IntroStatus.Waiting in statuses -> IntroStatus.Waiting
            IntroStatus.Found in statuses -> IntroStatus.Found
            else -> IntroStatus.None
        }
    }

    /** A short note on finding the Episode's Intro and/or Credits for its row, while there is something to say; null otherwise. */
    val introNote: String? get() {
        val checkingIntro = introStatus == IntroStatus.Checking
        val checkingCredits = creditsStatus == IntroStatus.Checking
        if (checkingIntro && checkingCredits) return "Finding intro and credits…"
        if (checkingIntro) return "Finding intro…"
        if (checkingCredits) return "Finding credits…"
        val waitingIntro = introStatus == IntroStatus.Waiting
        val waitingCredits = creditsStatus == IntroStatus.Waiting
        if (waitingIntro && waitingCredits) return "Intro and credits need another Episode of this Season"
        if (waitingIntro) return "Intro needs another Episode of this Season"
        if (waitingCredits) return "Credits need another Episode of this Season"
        return null
    }
}

/**
 * Progress while the Server is finding Intros and/or Credits of [episodes]
 * (e.g. "Finding intros and credits… 12 of 24 Episodes"); null once nothing is left to find.
 */
fun introProgress(episodes: List<Episode>): String? {
    val statuses = episodes.mapNotNull { it.markerStatus }
    if (statuses.none { it.pending }) return null
    val done = statuses.count { it == IntroStatus.Found || it == IntroStatus.None }
    val total = statuses.count { it != IntroStatus.Waiting }
    val findingIntros = episodes.any { it.introStatus?.pending == true }
    val findingCredits = episodes.any { it.creditsStatus?.pending == true }
    val what = when {
        findingIntros && findingCredits -> "intros and credits"
        findingCredits -> "credits"
        else -> "intros"
    }
    return "Finding $what… $done of $total Episodes"
}

/** How far into a Movie or Episode the household stopped (Watch Progress), of how long it is. */
data class Progress(val positionSeconds: Double, val durationSeconds: Double) {
    val fraction: Float get() = if (durationSeconds > 0) (positionSeconds / durationSeconds).toFloat().coerceIn(0f, 1f) else 0f
}

/** What Watch Progress belongs to: a Movie or an Episode, never a Version or file. */
sealed interface Watchable {
    val id: String

    data class Movie(override val id: String) : Watchable

    data class Episode(override val id: String) : Watchable
}

/** The TV App's only way to talk to the Server. All screen logic depends on this interface. */
interface ServerClient {
    /** Base URL of the Server's HTTP API, e.g. http://192.168.1.8:8801 */
    val address: String

    // Every call throws ServerUnreachableException when the Server cannot be reached or answers badly.

    suspend fun serverInfo(): ServerInfo

    /** The Home screen: the featured Title and the rows, in screen order. */
    suspend fun home(): Home

    /** Browse Movies: A–Z or newest first, optionally only those of one [genre]. */
    suspend fun movies(
        offset: Int = 0,
        limit: Int = DEFAULT_PAGE_SIZE,
        sort: BrowseSort = BrowseSort.Title,
        genre: String? = null,
    ): Page<TitleSummary>

    /** Browse Series: A–Z or newest first (by their newest Episode), optionally only those of one [genre]. */
    suspend fun series(
        offset: Int = 0,
        limit: Int = DEFAULT_PAGE_SIZE,
        sort: BrowseSort = BrowseSort.Title,
        genre: String? = null,
    ): Page<TitleSummary>

    /** The genres of the Library's Titles, A–Z. */
    suspend fun genres(): List<Genre>

    /**
     * Movies and Series whose title contains [query], ignoring case, accents and punctuation;
     * those starting with it first.
     */
    suspend fun search(query: String, offset: Int = 0, limit: Int = DEFAULT_PAGE_SIZE): Page<TitleSummary>

    /** A Movie with its Versions, or a Series with its Seasons. */
    suspend fun title(id: String): TitleDetail

    /** A Season's Episodes with their Versions. */
    suspend fun season(seriesId: String, number: Int): SeasonDetail

    /**
     * Reports Watch Progress: playback of [item] is at [positionSeconds] of [durationSeconds] (null when
     * the player does not know it yet; the Server then uses the Version's). At 90% the Server marks it Watched.
     */
    suspend fun reportProgress(item: Watchable, positionSeconds: Double, durationSeconds: Double?)

    /**
     * The Episode that plays when Episode [episodeId] ends, in Season and Episode order (the first
     * Episode of the next Season after a Season's last); null after the last Episode of the last Season.
     */
    suspend fun nextEpisode(episodeId: String): Episode?

    /**
     * Saves Version [versionId]'s subtitle timing on the Server, for every TV: its subtitles show
     * [offsetMs] later (negative: earlier); 0 resets it.
     */
    suspend fun saveSubtitleTiming(versionId: String, offsetMs: Int)

    // Only approved TVs (the Server's switch): asking to be approved works without a token.

    /** Asks the Server to approve this TV; null when it answers every TV (no approval needed). */
    suspend fun requestApproval(): ApprovalRequest?

    /** Where the request [requestId] stands. Once [ApprovalStatus.Allowed], the token is kept and sent from then on. */
    suspend fun approvalStatus(requestId: String): ApprovalStatus

    /** Headers every request to this Server needs (the approval token), for the player's own requests. */
    fun requestHeaders(): Map<String, String> = emptyMap()

    /** The Server refused a request made outside this client (playback): this TV must be approved again. */
    fun approvalLost() {}

    /**
     * Downloads the TV App APK of the Server's version into [destination], checking its SHA-256
     * against the checksum the Server sends (`X-MyTvFlix-SHA256`) and its APK header. Never leaves
     * an unverified or partial file at [destination].
     */
    suspend fun downloadTvApp(
        destination: File,
        onProgress: (downloadedBytes: Long, totalBytes: Long?) -> Unit = { _, _ -> },
    )

    companion object {
        const val DEFAULT_PAGE_SIZE = 50
    }
}

open class ServerUnreachableException(message: String, cause: Throwable? = null) : IOException(message, cause)

/**
 * The Server only answers approved TVs, and hasn't approved this one (or no longer does). The TV App
 * then shows its pairing screen; screens that catch [ServerUnreachableException] need nothing more.
 */
class ApprovalNeededException(message: String) : ServerUnreachableException(message)

/** A request to be approved: the TV shows [code], which the Server's settings page shows next to [tvName]. */
data class ApprovalRequest(val id: String, val code: String, val tvName: String, val expiresInSeconds: Int)

/** Where a request to be approved stands. */
sealed interface ApprovalStatus {
    data object Waiting : ApprovalStatus
    /** Allowed: the token is kept, and sent on every request from now on. */
    data object Allowed : ApprovalStatus
    data object Denied : ApprovalStatus
    /** Not answered in time (or unknown to the Server): ask again, with a new code. */
    data object Expired : ApprovalStatus
    /** The Server answers every TV again (its owner turned "Only approved TVs" off). */
    data object NotNeeded : ApprovalStatus
}

/** The Server has too many TVs waiting to be approved: ask again in a while. */
class TooManyWaitingException(message: String) : ServerUnreachableException(message)

/** Downloading or verifying the TV App update failed (bad checksum, unreleased version, GitHub error…). */
class TvAppDownloadException(message: String, cause: Throwable? = null) : IOException(message, cause)

private fun withYear(title: String, year: Int?) = if (year != null) "$title ($year)" else title
