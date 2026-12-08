package com.mytvflix.tv

import com.mytvflix.tv.pairing.PairingState
import com.mytvflix.tv.pairing.PairingViewModel
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.ServerAccess
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Ticket #35: the pairing screen ("Allow this TV on <Server>") of a Server with "Only approved TVs" on. */
@OptIn(ExperimentalCoroutinesApi::class)
class PairingViewModelTest {
    private val server = MockWebServer()
    private val dispatcher = StandardTestDispatcher()
    private val tokens = InMemoryAccessTokenStore()
    private lateinit var routes: FakeServerRoutes

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        routes = server.routes()
        server.start()
        routes.json("/v1/server", """{"id":"mac-id","name":"Mac mini","version":"0.2.0"}""")
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
        server.close()
    }

    private val client by lazy { HttpServerClient(server.url("/").toString(), ioDispatcher = dispatcher, access = ServerAccess(tokens)) }

    private fun asks(id: String, code: String) =
        routes.json("/v1/pairing", """{"id":"$id","code":"$code","name":"Living room TV","expiresInSeconds":300}""", code = 201)

    private fun answers(id: String, status: String, token: String? = null) =
        routes.json("/v1/pairing/$id", """{"status":"$status"${token?.let { ""","token":"$it"""" } ?: ""}}""")

    private fun TestScope.pairing() = PairingViewModel(client, pollMs = 2_000).also { runCurrent() }

    /** A screen left waiting checks forever: deny [id] so the check ends with the test. */
    private fun TestScope.stopWaiting(id: String) {
        answers(id, "denied")
        advanceTimeBy(2_001)
    }

    @Test
    fun `shows the code and goes on to the Library once allowed on the Server`() = runTest(dispatcher) {
        asks("r1", "4821")
        answers("r1", "waiting")
        val viewModel = pairing()
        assertEquals(PairingState.Waiting(serverName = "Mac mini", code = "4821", tvName = "Living room TV"), viewModel.state.value)

        advanceTimeBy(4_001)
        assertTrue(viewModel.state.value is PairingState.Waiting)

        answers("r1", "allowed", token = "the-token")
        advanceTimeBy(2_001)
        assertEquals(PairingState.Approved(client), viewModel.state.value)
        assertEquals(mapOf("mac-id" to "the-token"), tokens.tokens)
    }

    @Test
    fun `a denied TV says so, and Try again asks with a new code`() = runTest(dispatcher) {
        asks("r1", "4821")
        answers("r1", "denied")
        val viewModel = pairing()
        advanceTimeBy(2_001)
        assertEquals(PairingState.Denied("Mac mini"), viewModel.state.value)

        asks("r2", "1357")
        answers("r2", "waiting")
        viewModel.tryAgain()
        runCurrent()
        assertEquals(PairingState.Waiting("Mac mini", "1357", "Living room TV"), viewModel.state.value)
        stopWaiting("r2")
    }

    @Test
    fun `a request that runs out is replaced by a new one, with a new code`() = runTest(dispatcher) {
        asks("r1", "4821")
        routes.status("/v1/pairing/r1", 404)
        val viewModel = pairing()

        asks("r2", "1357")
        answers("r2", "waiting")
        advanceTimeBy(2_001)
        assertEquals(PairingState.Waiting("Mac mini", "1357", "Living room TV"), viewModel.state.value)
        stopWaiting("r2")
    }

    @Test
    fun `goes straight on when the Server answers every TV again`() = runTest(dispatcher) {
        routes.json("/v1/pairing", """{"status":"not-needed"}""")
        assertEquals(PairingState.Approved(client), pairing().state.value)
    }

    @Test
    fun `too many TVs waiting, and a Server that stops answering`() = runTest(dispatcher) {
        routes.json("/v1/pairing", """{"error":"too-many-requests"}""", code = 429)
        assertEquals(PairingState.Busy("Mac mini"), pairing().state.value)

        asks("r1", "4821")
        routes.status("/v1/pairing/r1", 500)
        val viewModel = pairing()
        advanceUntilIdle()
        assertEquals(PairingState.ServerNotFound, viewModel.state.value)
    }
}
