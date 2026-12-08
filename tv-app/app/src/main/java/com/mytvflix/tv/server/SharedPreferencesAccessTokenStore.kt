package com.mytvflix.tv.server

import android.content.Context
import androidx.core.content.edit

/** Keeps each Server's approval token in the TV App's private preferences, by Server id. */
class SharedPreferencesAccessTokenStore(context: Context) : AccessTokenStore {
    private val prefs = context.applicationContext.getSharedPreferences("server-access", Context.MODE_PRIVATE)

    override fun token(serverId: String): String? = prefs.getString(serverId, null)

    override fun save(serverId: String, token: String) = prefs.edit { putString(serverId, token) }

    override fun forget(serverId: String) = prefs.edit { remove(serverId) }
}
