package com.mytvflix.tv.server

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import java.util.concurrent.ConcurrentHashMap

/** The tokens Servers with "Only approved TVs" on gave this TV, by Server id. */
interface AccessTokenStore {
    fun token(serverId: String): String?
    fun save(serverId: String, token: String)
    fun forget(serverId: String)
}

/**
 * This TV's access to Servers that only answer approved TVs (the Server's "Only approved TVs" switch).
 *
 * Each Server's token is kept by Server id, learnt when the Server says who it is ([learn], from
 * `GET /v1/server`), and sent as `Authorization: Bearer <token>` on every request to that Server:
 * the API ([HttpServerClient]), Artwork (the image loader's [interceptor]) and playback (the
 * player's [ServerClient.requestHeaders]). A Server that refuses this TV ([approvalNeeded]) has its
 * token forgotten, and the TV App shows its pairing screen.
 */
class ServerAccess(private val tokens: AccessTokenStore) {
    /** Server id by the origin ("http://192.168.1.8:8801") it answers at. */
    private val serverIds = ConcurrentHashMap<String, String>()
    private val _approvalNeeded = MutableSharedFlow<ServerClient>(extraBufferCapacity = 8)

    /** Clients whose Server refused this TV: the TV App then asks to be approved. */
    val approvalNeeded: SharedFlow<ServerClient> = _approvalNeeded.asSharedFlow()

    /** The Server at [address] is [serverId]: requests there carry its token. */
    fun learn(address: String, serverId: String?) {
        val origin = originOf(address) ?: return
        serverIds[origin] = serverId ?: origin
    }

    /** The `Authorization` header for a request to [url], or null when this TV has no token for its Server. */
    fun authorization(url: HttpUrl): String? =
        serverIds[originOf(url)]?.let(tokens::token)?.let { "Bearer $it" }

    fun authorization(address: String): String? = address.toHttpUrlOrNull()?.let(::authorization)

    /** The Server at [address] approved this TV with [token]. */
    fun approved(address: String, token: String) {
        serverIdOf(address)?.let { tokens.save(it, token) }
    }

    /** The Server refused [client]'s request: its token (if any) no longer works. */
    fun approvalNeeded(client: ServerClient) {
        serverIdOf(client.address)?.let(tokens::forget)
        _approvalNeeded.tryEmit(client)
    }

    /** Adds the token to requests to a Server this TV is approved by (for the image loader's own client). */
    val interceptor = Interceptor { chain ->
        val request = chain.request()
        val authorization = authorization(request.url)
        chain.proceed(if (authorization == null) request else request.newBuilder().header("Authorization", authorization).build())
    }

    private fun serverIdOf(address: String): String? = originOf(address)?.let { serverIds[it] }

    private fun originOf(address: String): String? = address.toHttpUrlOrNull()?.let(::originOf)

    private fun originOf(url: HttpUrl): String = "${url.scheme}://${url.host}:${url.port}"
}

