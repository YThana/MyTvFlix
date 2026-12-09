package com.mytvflix.tv.server

/**
 * Compares two versions such as 0.2.0, 0.10.1 and 0.3.0-rc.1, by number: negative when [a] is older,
 * 0 when they are the same, positive when [a] is newer. A pre-release comes before its release.
 * The Server compares versions the same way (server/src/updates.ts).
 */
fun compareVersions(a: String, b: String): Int {
    fun parse(version: String): Pair<List<Int>, List<String>> {
        val withoutBuild = version.trim().removePrefix("v").substringBefore('+')
        val core = withoutBuild.substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
        val pre = if ('-' in withoutBuild) withoutBuild.substringAfter('-').split('.') else emptyList()
        return core to pre
    }
    val (xCore, xPre) = parse(a)
    val (yCore, yPre) = parse(b)
    for (i in 0 until maxOf(xCore.size, yCore.size, 3)) {
        val diff = xCore.getOrElse(i) { 0 }.compareTo(yCore.getOrElse(i) { 0 })
        if (diff != 0) return diff
    }
    if (xPre.isEmpty() || yPre.isEmpty()) return yPre.size.coerceAtMost(1) - xPre.size.coerceAtMost(1)
    for (i in 0 until maxOf(xPre.size, yPre.size)) {
        val p = xPre.getOrNull(i) ?: return -1
        val q = yPre.getOrNull(i) ?: return 1
        val (pn, qn) = p.toIntOrNull() to q.toIntOrNull()
        val diff = when {
            pn != null && qn != null -> pn.compareTo(qn)
            pn != null -> -1
            qn != null -> 1
            else -> p.compareTo(q)
        }
        if (diff != 0) return diff.coerceIn(-1, 1)
    }
    return 0
}

/**
 * What Home says when this TV App and the Server it uses have different versions (they must be the
 * same to work together), or null when they match.
 */
fun versionNotice(appVersion: String, serverVersion: String): String? = when {
    compareVersions(serverVersion, appVersion) > 0 -> "A newer TV App is ready: update it from the computer's settings page."
    compareVersions(serverVersion, appVersion) < 0 -> "This TV App is newer than MyTvFlix on the computer: update MyTvFlix there."
    else -> null
}
