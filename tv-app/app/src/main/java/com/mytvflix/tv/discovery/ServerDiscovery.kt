package com.mytvflix.tv.discovery

import kotlinx.coroutines.flow.Flow

/** A Server announcing itself on the home Wi-Fi as a `_mytvflix._tcp` service. */
data class DiscoveredServer(
    /** The Server's stable id (TXT record `id`); null if the Server did not send one. */
    val id: String?,
    /** The Server's name, e.g. the computer's name. */
    val name: String,
    /** Base URL of its HTTP API, e.g. http://192.168.1.8:8801 */
    val address: String,
)

/** Finds Servers on the home Wi-Fi. */
interface ServerDiscovery {
    /** Every Server found so far, updated as Servers appear and go away. Searching stops when collection stops. */
    fun servers(): Flow<List<DiscoveredServer>>
}

/** The last Server the TV App used, remembered on the TV. */
data class RememberedServer(
    val id: String?,
    val name: String?,
    /** Its last known address: used when discovery doesn't find it. */
    val address: String,
)

/** Remembers the last Server on the TV, so the TV App goes straight to it next time. */
interface LastServerStore {
    suspend fun load(): RememberedServer?
    suspend fun save(server: RememberedServer)
}
