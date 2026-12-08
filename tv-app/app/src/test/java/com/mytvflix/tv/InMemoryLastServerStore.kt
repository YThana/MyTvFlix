package com.mytvflix.tv

import com.mytvflix.tv.discovery.LastServerStore
import com.mytvflix.tv.discovery.RememberedServer

/** The TV's remembered Server, kept in memory for tests. */
class InMemoryLastServerStore : LastServerStore {
    var server: RememberedServer? = null
    override suspend fun load(): RememberedServer? = server
    override suspend fun save(server: RememberedServer) {
        this.server = server
    }
}
