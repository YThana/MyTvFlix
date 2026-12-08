package com.mytvflix.tv

import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.tvAppUserAgent
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

/** Ticket #26: the TV App names itself to the Server, so its dashboard can list the TV and its TV App version. */
class UserAgentTest {
    private val server = MockWebServer()

    @Before
    fun setUp() = server.start()

    @After
    fun tearDown() = server.close()

    @Test
    fun `every request to the Server says which TV App and TV it comes from`() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).addHeader("Content-Type", "application/json")
                .body("""{"id":"mac-id","name":"Mac mini","version":"0.1.0"}""").build(),
        )
        val client = HttpServerClient(server.url("/").toString(), userAgent = tvAppUserAgent("0.1.0", "Living room TV"))

        client.serverInfo()

        assertEquals("MyTvFlix/0.1.0 (Living room TV)", server.takeRequest().headers["User-Agent"])
    }

    @Test
    fun `a TV name that a header can't carry is made plain`() {
        assertEquals("MyTvFlix/0.1.0 (Amma?s TV ?4K?)", tvAppUserAgent("0.1.0", "Amma’s TV (4K)"))
        assertEquals("MyTvFlix/0.1.0 (TV)", tvAppUserAgent("0.1.0", "  "))
    }
}
