package com.mytvflix.tv.discovery

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Keeps the last Server (its id, name and last address) in the TV App's private preferences. */
class SharedPreferencesLastServerStore(context: Context) : LastServerStore {
    private val prefs = context.applicationContext.getSharedPreferences("server", Context.MODE_PRIVATE)

    override suspend fun load(): RememberedServer? = withContext(Dispatchers.IO) {
        prefs.getString(KEY_ADDRESS, null)?.let { address ->
            RememberedServer(id = prefs.getString(KEY_ID, null), name = prefs.getString(KEY_NAME, null), address = address)
        }
    }

    override suspend fun save(server: RememberedServer) = withContext(Dispatchers.IO) {
        prefs.edit {
            putString(KEY_ADDRESS, server.address)
            putString(KEY_ID, server.id)
            putString(KEY_NAME, server.name)
        }
    }

    private companion object {
        // "address" is the key the typed-address-only TV App used, so its remembered address carries over.
        const val KEY_ADDRESS = "address"
        const val KEY_ID = "id"
        const val KEY_NAME = "name"
    }
}
