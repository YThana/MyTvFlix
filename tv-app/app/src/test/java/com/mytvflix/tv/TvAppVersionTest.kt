package com.mytvflix.tv

import com.mytvflix.tv.server.VersionStatus
import com.mytvflix.tv.server.checkVersion
import com.mytvflix.tv.server.compareVersions
import org.junit.Assert.assertEquals
import org.junit.Test

/** #13 / #16: the TV App and the Server must have the same version; Home offers to update when the Server is newer. */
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
    fun `offers to update the TV App when the Server is newer, and to update the Server when the TV App is`() {
        assertEquals(VersionStatus.UpdateAvailable("0.3.0"), checkVersion("0.2.0", "0.3.0"))
        assertEquals(
            VersionStatus.ServerOutOfDate("This TV App is newer than MyTvFlix on the computer: update MyTvFlix there."),
            checkVersion("0.3.0", "0.2.0"),
        )
        assertEquals(VersionStatus.Match, checkVersion("0.2.0", "0.2.0"))
    }
}
