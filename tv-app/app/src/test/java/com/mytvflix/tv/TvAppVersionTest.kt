package com.mytvflix.tv

import com.mytvflix.tv.server.compareVersions
import com.mytvflix.tv.server.versionNotice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** #13: the TV App and the Server must have the same version; Home says which one to update. */
class TvAppVersionTest {
    @Test
    fun `versions compare by number, not as text`() {
        assertEquals(1, compareVersions("0.10.0", "0.9.2"))
        assertEquals(-1, compareVersions("0.2.0", "0.2.1"))
        assertEquals(1, compareVersions("1.0.0", "0.99.99"))
        assertEquals(0, compareVersions("0.2.0", "v0.2.0"))
    }

    @Test
    fun `a pre-release comes before its release, and after the release before it`() {
        assertEquals(-1, compareVersions("0.3.0-rc.1", "0.3.0"))
        assertEquals(1, compareVersions("0.3.0-rc.1", "0.2.9"))
        assertEquals(-1, compareVersions("0.3.0-rc.2", "0.3.0-rc.10"))
        assertEquals(0, compareVersions("0.3.0-rc.1", "0.3.0-rc.1"))
    }

    @Test
    fun `says to update the TV App when the Server is newer, and the Server when the TV App is`() {
        assertEquals("A newer TV App is ready: update it from the computer's settings page.", versionNotice("0.2.0", "0.3.0"))
        assertEquals("This TV App is newer than MyTvFlix on the computer: update MyTvFlix there.", versionNotice("0.3.0", "0.2.0"))
        assertNull(versionNotice("0.2.0", "0.2.0"))
    }
}
