package com.mytvflix.tv

import com.mytvflix.tv.server.AccessTokenStore

/** Tokens in memory only. */
class InMemoryAccessTokenStore : AccessTokenStore {
    val tokens = mutableMapOf<String, String>()
    override fun token(serverId: String) = tokens[serverId]
    override fun save(serverId: String, token: String) {
        tokens[serverId] = token
    }
    override fun forget(serverId: String) {
        tokens.remove(serverId)
    }
}
