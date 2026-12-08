package com.mytvflix.tv

import com.mytvflix.tv.server.ApprovalNeededException
import com.mytvflix.tv.server.ApprovalRequest
import com.mytvflix.tv.server.ApprovalStatus
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.ServerAccess
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.TooManyWaitingException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.async
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/** Ticket #35: the TV App's side of "Only approved TVs" — asking to be approved, and its token on every request. */
@OptIn(ExperimentalCoroutinesApi::class)
class ServerAccessTest {
    private val server = MockWebServer()
    private val other = MockWebServer()
    private val dispatcher = StandardTestDispatcher()
    private val tokens = InMemoryAccessTokenStore()
    private val access = ServerAccess(tokens)
    private lateinit var routes: FakeServerRoutes

    @Before
    fun setUp() {
        routes = server.routes()
        other.routes().json("/v1/artwork/a1", "{}")
        server.start()
        other.start()
        routes.json("/v1/server", """{"id":"mac-id","name":"Mac mini","version":"0.2.0"}""")
        routes.json("/v1/genres", """{"items":[]}""")
    }

    @After
    fun tearDown() {
        server.close()
        other.close()
    }

    private fun client() = HttpServerClient(server.url("/").toString(), ioDispatcher = dispatcher, access = access)

    @Test
    fun `a TV allowed by the Server keeps its token by Server id and sends it on every request`() = runTest(dispatcher) {
        routes.json("/v1/pairing", """{"id":"secret-request","code":"4821","name":"Living room TV","expiresInSeconds":300}""", code = 201)
        routes.json("/v1/pairing/secret-request", """{"status":"allowed","token":"the-token"}""")
        val client = client()
        client.serverInfo()

        assertEquals(ApprovalRequest("secret-request", "4821", "Living room TV", 300), client.requestApproval())
        assertEquals(ApprovalStatus.Allowed, client.approvalStatus("secret-request"))
        assertEquals(mapOf("mac-id" to "the-token"), tokens.tokens)

        client.genres()
        val requests = List(server.requestCount) { server.takeRequest() }
        assertEquals("Bearer the-token", requests.last { it.url.encodedPath == "/v1/genres" }.headers["Authorization"])
        // The player's requests carry it too.
        assertEquals(mapOf("Authorization" to "Bearer the-token"), client.requestHeaders())
    }

    @Test
    fun `Artwork requests get the token of their own Server only`() = runTest(dispatcher) {
        tokens.save("mac-id", "the-token")
        client().serverInfo()
        val images = OkHttpClient.Builder().addInterceptor(access.interceptor).build()

        images.newCall(Request.Builder().url(server.url("/v1/artwork/a1")).build()).execute().close()
        images.newCall(Request.Builder().url(other.url("/v1/artwork/a1")).build()).execute().close()

        val toServer = List(server.requestCount) { server.takeRequest() }.last()
        assertEquals("Bearer the-token", toServer.headers["Authorization"])
        assertNull(other.takeRequest().headers["Authorization"])
    }

    @Test
    fun `a Server that refuses the TV has its token forgotten, and the TV App is told to pair`() = runTest(dispatcher) {
        tokens.save("mac-id", "a-removed-token")
        routes.json("/v1/home", """{"error":"approval-needed"}""", code = 401)
        val client = client()
        client.serverInfo()
        val told = async(UnconfinedTestDispatcher(testScheduler)) { access.approvalNeeded.first() }

        try {
            client.home()
            fail("expected ApprovalNeededException")
        } catch (e: ApprovalNeededException) {
            // Screens that only know ServerUnreachableException still catch it.
        }

        assertSame(client, told.await())
        assertTrue(tokens.tokens.isEmpty())
        assertEquals(emptyMap<String, String>(), client.requestHeaders())
    }

    @Test
    fun `playback refused by the Server also sends the TV App to pairing`() = runTest(dispatcher) {
        val client: ServerClient = client()
        val told = async(UnconfinedTestDispatcher(testScheduler)) { access.approvalNeeded.first() }
        client.approvalLost()
        assertSame(client, told.await())
    }

    @Test
    fun `the other answers to a request to be approved`() = runTest(dispatcher) {
        val client = client()
        client.serverInfo()
        routes.json("/v1/pairing/r", """{"status":"waiting"}""")
        assertEquals(ApprovalStatus.Waiting, client.approvalStatus("r"))
        routes.json("/v1/pairing/r", """{"status":"denied"}""")
        assertEquals(ApprovalStatus.Denied, client.approvalStatus("r"))
        routes.json("/v1/pairing/r", """{"status":"not-needed"}""")
        assertEquals(ApprovalStatus.NotNeeded, client.approvalStatus("r"))
        routes.status("/v1/pairing/r", 404)
        assertEquals(ApprovalStatus.Expired, client.approvalStatus("r"))
        assertTrue(tokens.tokens.isEmpty())

        routes.json("/v1/pairing", """{"status":"not-needed"}""")
        assertNull(client.requestApproval())
        routes.json("/v1/pairing", """{"error":"too-many-requests"}""", code = 429)
        try {
            client.requestApproval()
            fail("expected TooManyWaitingException")
        } catch (e: TooManyWaitingException) {
            // asked again later
        }
    }
}
