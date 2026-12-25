package com.mytvflix.tv.server

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * The User-Agent the TV App sends, `MyTvFlix/<version> (<device name>)`, so that the Server's
 * dashboard can name the TV and spot a TV App older than the Server. A header can only hold plain
 * ASCII, so any other character (and a bracket) becomes "?".
 */
fun tvAppUserAgent(appVersion: String, deviceName: String): String {
    fun plain(text: String) = text.map { if (it in ' '..'~' && it != '(' && it != ')') it else '?' }.joinToString("").trim()
    return "MyTvFlix/${plain(appVersion).replace(' ', '-').ifEmpty { "?" }} (${plain(deviceName).ifEmpty { "TV" }})"
}

/**
 * [ServerClient] over the Server's v1 HTTP API, sending [userAgent] (see [tvAppUserAgent]) when given,
 * and this TV's approval token from [access] to a Server that only answers approved TVs.
 */
class HttpServerClient(
    address: String,
    http: OkHttpClient = defaultHttpClient,
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
    userAgent: String? = null,
    private val access: ServerAccess? = null,
) : ServerClient {
    private val baseUrl: HttpUrl = address.toHttpUrl()

    private val http: OkHttpClient = http.newBuilder()
        .apply {
            if (userAgent != null) addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("User-Agent", userAgent).build()) }
            if (access != null) addInterceptor(access.interceptor)
        }
        .build()

    override val address: String = baseUrl.toString().removeSuffix("/")

    override suspend fun serverInfo(): ServerInfo {
        val body = get("v1/server")
        val info = decode<ServerInfoJson>(body)
        access?.learn(address, info.id)
        return ServerInfo(name = info.name, version = info.version, id = info.id)
    }

    override suspend fun requestApproval(): ApprovalRequest? {
        val answer = decode<PairingRequestJson>(post("v1/pairing", "{}"))
        if (answer.status == "not-needed") return null
        return ApprovalRequest(
            id = answer.id ?: throw ServerUnreachableException("The Server sent no pairing request"),
            code = answer.code.orEmpty(),
            tvName = answer.name.orEmpty(),
            expiresInSeconds = answer.expiresInSeconds ?: 300,
        )
    }

    override suspend fun approvalStatus(requestId: String): ApprovalStatus {
        val body = try {
            get("v1/pairing/${segment(requestId)}")
        } catch (e: NotFoundException) {
            return ApprovalStatus.Expired
        }
        val answer = decode<PairingStatusJson>(body)
        return when (answer.status) {
            "waiting" -> ApprovalStatus.Waiting
            "denied" -> ApprovalStatus.Denied
            "not-needed" -> ApprovalStatus.NotNeeded
            "allowed" -> {
                val token = answer.token ?: throw ServerUnreachableException("The Server allowed this TV without a token")
                access?.approved(address, token)
                ApprovalStatus.Allowed
            }
            else -> throw ServerUnreachableException("The Server sent a pairing status the TV App doesn't understand: ${answer.status}")
        }
    }

    override fun requestHeaders(): Map<String, String> =
        access?.authorization(address)?.let { mapOf("Authorization" to it) } ?: emptyMap()

    override fun approvalLost() {
        access?.approvalNeeded(this)
    }

    override suspend fun downloadTvApp(
        destination: File,
        onProgress: (downloadedBytes: Long, totalBytes: Long?) -> Unit,
    ) = withContext(ioDispatcher) {
        val url = baseUrl.resolve("v1/tv-app") ?: throw ServerUnreachableException("Bad address: $address")
        // The first TV to update may wait while the Server downloads the APK from GitHub Releases.
        val downloadClient = http.newBuilder().readTimeout(5, TimeUnit.MINUTES).build()
        destination.parentFile?.mkdirs()
        val part = File(destination.parentFile, "${destination.name}.part")
        part.delete()
        try {
            downloadClient.newCall(Request.Builder().url(url).build()).execute().use { response ->
                if (!response.isSuccessful) {
                    val bodyText = response.body.string()
                    if (response.code == 401 && "approval-needed" in bodyText) {
                        access?.approvalNeeded(this@HttpServerClient)
                        throw ApprovalNeededException("The Server at $address only answers approved TVs")
                    }
                    val serverError = runCatching { decode<ErrorJson>(bodyText).error }.getOrNull()
                    throw TvAppDownloadException(
                        serverError ?: "Couldn't download the update (the Server answered ${response.code}).",
                    )
                }
                val expectedSha256 = response.header("X-MyTvFlix-SHA256")?.trim()?.lowercase()
                if (expectedSha256 == null || !SHA256_HEX.matches(expectedSha256)) {
                    throw TvAppDownloadException("The Server sent no checksum for the TV App, so it was not installed.")
                }
                val contentLength = response.body.contentLength().takeIf { it >= 0 }
                if (contentLength != null && contentLength > MAX_APK_BYTES) {
                    throw TvAppDownloadException("What the Server sent isn't a TV App file.")
                }
                val digest = MessageDigest.getInstance("SHA-256")
                val header = ByteArray(4)
                var headerBytes = 0
                var downloaded = 0L
                response.body.byteStream().use { input ->
                    part.outputStream().use { output ->
                        val buffer = ByteArray(32 * 1024)
                        while (true) {
                            currentCoroutineContext().ensureActive()
                            val read = input.read(buffer)
                            if (read < 0) break
                            if (headerBytes < 4) {
                                val take = minOf(4 - headerBytes, read)
                                System.arraycopy(buffer, 0, header, headerBytes, take)
                                headerBytes += take
                            }
                            downloaded += read
                            if (downloaded > MAX_APK_BYTES) {
                                throw TvAppDownloadException("What the Server sent is far too big to be a TV App.")
                            }
                            digest.update(buffer, 0, read)
                            output.write(buffer, 0, read)
                            onProgress(downloaded, contentLength)
                        }
                    }
                }
                if (headerBytes < 4 || !header.contentEquals(APK_MAGIC)) {
                    throw TvAppDownloadException("What the Server sent isn't an Android app file, so it was not installed.")
                }
                if (contentLength != null && downloaded != contentLength) {
                    throw TvAppDownloadException("The TV App download stopped early. Try again.")
                }
                val actualSha256 = digest.digest().joinToString("") { "%02x".format(it) }
                if (actualSha256 != expectedSha256) {
                    throw TvAppDownloadException("The downloaded TV App doesn't match its checksum, so it was not installed. Try again.")
                }
            }
            if (destination.exists()) destination.delete()
            if (!part.renameTo(destination)) {
                part.copyTo(destination, overwrite = true)
            }
        } catch (e: TvAppDownloadException) {
            destination.delete()
            throw e
        } catch (e: ServerUnreachableException) {
            destination.delete()
            throw e
        } catch (e: IOException) {
            destination.delete()
            throw ServerUnreachableException("Can't reach the Server at $address", e)
        } finally {
            part.delete()
        }
    }

    override suspend fun home(): Home {
        val home = decode<HomeJson>(get("v1/home"))
        val (continueWatching, rows) = home.rows.partition { it.id == CONTINUE_WATCHING_ROW }
        return Home(
            featured = home.featured?.let { FeaturedTitle(it.toSummary(), it.toInfo()) },
            rows = rows.map { row -> HomeRow(row.id, row.title, row.items.map { it.summary.toSummary() }) },
            continueWatching = continueWatching.flatMap { it.items }.map { item ->
                ContinueWatchingItem(item.summary.toSummary(), item.episode?.toEpisode(), item.progress?.toProgress())
            },
        )
    }

    override suspend fun movies(offset: Int, limit: Int, sort: BrowseSort, genre: String?): Page<TitleSummary> =
        browse("v1/movies", offset, limit, sort, genre)

    override suspend fun series(offset: Int, limit: Int, sort: BrowseSort, genre: String?): Page<TitleSummary> =
        browse("v1/series", offset, limit, sort, genre)

    private suspend fun browse(path: String, offset: Int, limit: Int, sort: BrowseSort, genre: String?): Page<TitleSummary> {
        val sortName = if (sort == BrowseSort.Added) "added" else "title"
        val query = query("sort" to sortName, "genre" to genre, "offset" to "$offset", "limit" to "$limit")
        return decode<PageJson>(get("$path?$query")).toPage()
    }

    override suspend fun search(query: String, offset: Int, limit: Int): Page<TitleSummary> =
        decode<PageJson>(get("v1/search?" + query("q" to query, "offset" to "$offset", "limit" to "$limit"))).toPage()

    override suspend fun genres(): List<Genre> =
        decode<GenresJson>(get("v1/genres")).items.map { Genre(it.name, it.movieCount, it.seriesCount) }

    override suspend fun title(id: String): TitleDetail {
        val detail = decode<TitleDetailJson>(get("v1/titles/${segment(id)}"))
        return when (detail.kind) {
            "movie" -> MovieDetail(
                detail.id,
                detail.title,
                detail.year,
                detail.versions.map { it.toVersion() },
                posterUrl = absolute(detail.posterUrl),
                info = detail.toInfo(),
                watched = detail.watched,
                progress = detail.progress?.toProgress(),
            )
            "series" -> SeriesDetail(
                detail.id,
                detail.title,
                detail.year,
                detail.seasons.map { SeasonSummary(it.number, it.episodeCount, it.name, absolute(it.posterUrl)) },
                posterUrl = absolute(detail.posterUrl),
                info = detail.toInfo(),
            )
            else -> throw ServerUnreachableException("The Server sent a Title of an unknown kind: ${detail.kind}")
        }
    }

    override suspend fun season(seriesId: String, number: Int): SeasonDetail {
        val season = decode<SeasonDetailJson>(get("v1/titles/${segment(seriesId)}/seasons/$number"))
        return SeasonDetail(
            seriesId = season.seriesId,
            number = season.number,
            episodes = season.episodes.map { it.toEpisode() },
            name = season.name,
            description = season.description,
            posterUrl = absolute(season.posterUrl),
        )
    }

    override suspend fun reportProgress(item: Watchable, positionSeconds: Double, durationSeconds: Double?) {
        val path = when (item) {
            is Watchable.Movie -> "v1/titles/${segment(item.id)}/progress"
            is Watchable.Episode -> "v1/episodes/${segment(item.id)}/progress"
        }
        put(path, json.encodeToString(ProgressReportJson(positionSeconds, durationSeconds)))
    }

    override suspend fun saveSubtitleTiming(versionId: String, offsetMs: Int) {
        put("v1/versions/${segment(versionId)}/subtitle-timing", json.encodeToString(SubtitleTimingJson(offsetMs)))
    }

    override suspend fun nextEpisode(episodeId: String): Episode? =
        decode<NextEpisodeJson>(get("v1/episodes/${segment(episodeId)}/next")).next?.toEpisode()

    private fun EpisodeJson.toEpisode() = Episode(
        id,
        season,
        episode,
        versions.map { it.toVersion() },
        name = name,
        description = description,
        runtimeMinutes = runtimeMinutes,
        thumbnailUrl = absolute(thumbnailUrl),
        watched = watched,
        progress = progress?.toProgress(),
    )

    private fun segment(id: String) = java.net.URLEncoder.encode(id, "UTF-8") /* the Charset overload is Android 13+ */.replace("+", "%20")

    /** "a=1&b=x%20y" from the parameters that have a value. */
    private fun query(vararg params: Pair<String, String?>) =
        params.filter { it.second != null }.joinToString("&") { (name, value) -> "$name=${segment(value!!)}" }

    /** A Server path such as /v1/artwork/a1 as an absolute URL. */
    private fun absolute(path: String?): String? = path?.let { baseUrl.resolve(it)?.toString() }

    private fun TitleSummaryJson.toSummary() = TitleSummary(
        id = id,
        kind = if (kind == "series") TitleKind.Series else TitleKind.Movie,
        title = title,
        year = year,
        posterUrl = absolute(posterUrl),
        watched = watched,
    )

    private fun TitleDetailJson.toSummary() =
        TitleSummaryJson(id, kind, title, year, posterUrl, watched).toSummary()

    private fun ProgressJson.toProgress() = Progress(positionSeconds, durationSeconds)

    private fun TitleDetailJson.toInfo() = TitleInfo(
        backgroundUrl = absolute(backgroundUrl),
        description = description,
        rating = rating,
        runtimeMinutes = runtimeMinutes,
        genres = genres,
    )

    private fun PageJson.toPage() = Page(
        items = items.map { it.toSummary() },
        offset = offset,
        limit = limit,
        total = total,
    )

    private fun VersionJson.toVersion() = Version(
        id = id,
        fileName = fileName,
        path = path,
        size = size,
        streamUrl = baseUrl.resolve(streamUrl).toString(),
        sidecarSubtitles = sidecarSubtitles.mapNotNull { s ->
            baseUrl.resolve(s.url)?.let { SidecarSubtitle(s.language, s.fileName, it.toString()) }
        },
        subtitleOffsetMs = subtitleOffsetMs,
        intro = intro?.let { Intro(it.startSeconds, it.endSeconds) },
        introStatus = introStatus.toIntroStatus(),
        credits = credits?.let { Credits(it.startSeconds, it.endSeconds) },
        creditsStatus = creditsStatus.toIntroStatus(),
        postCreditsScene = postCreditsScene,
        width = width,
        height = height,
    )

    private fun String?.toIntroStatus(): IntroStatus? = when (this) {
        "found" -> IntroStatus.Found
        "none" -> IntroStatus.None
        "checking" -> IntroStatus.Checking
        "queued" -> IntroStatus.Queued
        "waiting" -> IntroStatus.Waiting
        else -> null
    }

    private suspend fun get(path: String): String = send(path) { it }

    private suspend fun put(path: String, jsonBody: String): String =
        send(path) { it.put(jsonBody.toRequestBody(JSON_MEDIA_TYPE)) }

    private suspend fun post(path: String, jsonBody: String): String =
        send(path) { it.post(jsonBody.toRequestBody(JSON_MEDIA_TYPE)) }

    private suspend fun send(path: String, method: (Request.Builder) -> Request.Builder): String = withContext(ioDispatcher) {
        val url = baseUrl.resolve(path) ?: throw ServerUnreachableException("Bad address: $address")
        try {
            http.newCall(method(Request.Builder().url(url)).build()).execute().use { response ->
                if (response.code == 401 && "approval-needed" in response.body.string()) {
                    access?.approvalNeeded(this@HttpServerClient)
                    throw ApprovalNeededException("The Server at $address only answers approved TVs")
                }
                if (response.code == 404) throw NotFoundException("The Server answered 404 for $url")
                if (response.code == 429) throw TooManyWaitingException("The Server has too many TVs waiting to be approved")
                if (!response.isSuccessful) {
                    throw ServerUnreachableException("The Server answered ${response.code} for $url")
                }
                response.body.string()
            }
        } catch (e: ServerUnreachableException) {
            throw e
        } catch (e: IOException) {
            throw ServerUnreachableException("Can't reach the Server at $address", e)
        }
    }

    private inline fun <reified T> decode(body: String): T = try {
        json.decodeFromString<T>(body)
    } catch (e: SerializationException) {
        throw ServerUnreachableException("The Server sent an answer the TV App doesn't understand", e)
    } catch (e: IllegalArgumentException) {
        throw ServerUnreachableException("The Server sent an answer the TV App doesn't understand", e)
    }

    /** Only for [approvalStatus]: an expired request is not found. */
    private class NotFoundException(message: String) : ServerUnreachableException(message)

    @Serializable
    private data class PairingRequestJson(
        val status: String? = null,
        val id: String? = null,
        val code: String? = null,
        val name: String? = null,
        val expiresInSeconds: Int? = null,
    )

    @Serializable
    private data class PairingStatusJson(val status: String, val token: String? = null)

    @Serializable
    private data class ErrorJson(val error: String? = null)

    @Serializable
    private data class ServerInfoJson(val name: String, val version: String, val id: String? = null)

    @Serializable
    private data class TitleSummaryJson(
        val id: String,
        val kind: String,
        val title: String,
        val year: Int? = null,
        val posterUrl: String? = null,
        val watched: Boolean = false,
    )

    @Serializable
    private data class ProgressJson(val positionSeconds: Double, val durationSeconds: Double)

    @Serializable
    private data class ProgressReportJson(val positionSeconds: Double, val durationSeconds: Double?)

    @Serializable
    private data class SubtitleTimingJson(val offsetMs: Int)

    @Serializable
    private data class PageJson(
        val items: List<TitleSummaryJson>,
        val offset: Int,
        val limit: Int,
        val total: Int,
    )

    @Serializable
    private data class GenreJson(val name: String, val movieCount: Int = 0, val seriesCount: Int = 0)

    @Serializable
    private data class GenresJson(val items: List<GenreJson>)

    @Serializable
    private data class HomeJson(val featured: TitleDetailJson? = null, val rows: List<HomeRowJson> = emptyList())

    @Serializable
    private data class HomeRowJson(val id: String, val title: String, val items: List<HomeItemJson>)

    /** A Title in a Home row; in the Continue Watching row it also has [progress] and (for a Series) [episode]. */
    @Serializable
    private data class HomeItemJson(
        val id: String,
        val kind: String,
        val title: String,
        val year: Int? = null,
        val posterUrl: String? = null,
        val watched: Boolean = false,
        val progress: ProgressJson? = null,
        val episode: EpisodeJson? = null,
    ) {
        val summary get() = TitleSummaryJson(id, kind, title, year, posterUrl, watched)
    }

    @Serializable
    private data class TitleDetailJson(
        val id: String,
        val kind: String,
        val title: String,
        val year: Int? = null,
        val posterUrl: String? = null,
        val backgroundUrl: String? = null,
        val description: String? = null,
        val rating: Double? = null,
        val runtimeMinutes: Int? = null,
        val genres: List<String> = emptyList(),
        val watched: Boolean = false,
        val progress: ProgressJson? = null,
        val versions: List<VersionJson> = emptyList(),
        val seasons: List<SeasonSummaryJson> = emptyList(),
    )

    @Serializable
    private data class SeasonSummaryJson(
        val number: Int,
        val episodeCount: Int,
        val name: String? = null,
        val posterUrl: String? = null,
    )

    @Serializable
    private data class SeasonDetailJson(
        val seriesId: String,
        val number: Int,
        val episodes: List<EpisodeJson>,
        val name: String? = null,
        val description: String? = null,
        val posterUrl: String? = null,
    )

    @Serializable
    private data class EpisodeJson(
        val id: String,
        val season: Int,
        val episode: Int,
        val versions: List<VersionJson>,
        val name: String? = null,
        val description: String? = null,
        val runtimeMinutes: Int? = null,
        val thumbnailUrl: String? = null,
        val watched: Boolean = false,
        val progress: ProgressJson? = null,
    )

    @Serializable
    private data class NextEpisodeJson(val next: EpisodeJson? = null)

    @Serializable
    private data class VersionJson(
        val id: String,
        val fileName: String,
        val path: String,
        val size: Long,
        val streamUrl: String,
        val sidecarSubtitles: List<SidecarSubtitleJson> = emptyList(),
        val subtitleOffsetMs: Int = 0,
        val intro: IntroJson? = null,
        val introStatus: String? = null,
        val credits: IntroJson? = null,
        val creditsStatus: String? = null,
        val postCreditsScene: Boolean = false,
        val width: Int? = null,
        val height: Int? = null,
    )

    @Serializable
    private data class IntroJson(val startSeconds: Double, val endSeconds: Double)

    @Serializable
    private data class SidecarSubtitleJson(val language: String? = null, val fileName: String, val url: String)

    private companion object {
        val json = Json { ignoreUnknownKeys = true }
        const val CONTINUE_WATCHING_ROW = "continue-watching"
        val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
        const val MAX_APK_BYTES = 300L * 1024 * 1024
        val SHA256_HEX = Regex("^[0-9a-f]{64}$")
        /** Every Android APK starts with the ZIP local file header (`PK\x03\x04`). */
        val APK_MAGIC = byteArrayOf(0x50, 0x4B, 0x03, 0x04)

        /** Short timeouts so a sleeping or switched-off Server is reported quickly. */
        val defaultHttpClient: OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .build()
    }
}
