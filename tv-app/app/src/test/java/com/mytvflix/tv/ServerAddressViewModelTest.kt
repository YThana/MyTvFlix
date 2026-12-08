package com.mytvflix.tv

import com.mytvflix.tv.address.ServerAddressViewModel
import com.mytvflix.tv.discovery.RememberedServer
import com.mytvflix.tv.server.HttpServerClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ServerAddressViewModelTest {
    private val server = MockWebServer()
    private val dispatcher = StandardTestDispatcher()
    private val store = InMemoryLastServerStore()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        server.start()
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
        server.close()
    }

    private fun viewModel() = ServerAddressViewModel(store) { address ->
        HttpServerClient(address, ioDispatcher = dispatcher)
    }

    /** What the owner types with the remote: host and port, no "http://". */
    private fun typedAddress() = "${server.hostName}:${server.port}"

    private fun serverInfoResponse() = MockResponse.Builder()
        .code(200)
        .addHeader("Content-Type", "application/json; charset=utf-8")
        .body("""{"id":"mac-id","name":"Mac mini","version":"0.1.0"}""")
        .build()

    @Test
    fun `the remembered Server address is filled in`() = runTest(dispatcher) {
        store.server = RememberedServer(id = "mac-id", name = "Mac mini", address = "http://192.168.1.8:8801")

        val viewModel = viewModel()
        advanceUntilIdle()

        assertEquals("http://192.168.1.8:8801", viewModel.state.value.address)
    }

    @Test
    fun `connecting to a typed address that answers opens it and remembers it`() = runTest(dispatcher) {
        server.enqueue(serverInfoResponse())
        val viewModel = viewModel()
        advanceUntilIdle()

        viewModel.onAddressChange(typedAddress())
        viewModel.connect()
        advanceUntilIdle()

        val expected = "http://${typedAddress()}"
        assertEquals(expected, viewModel.state.value.connectedTo?.address)
        assertEquals(RememberedServer(id = "mac-id", name = "Mac mini", address = expected), store.server)
        assertEquals("/v1/server", server.takeRequest().url.encodedPath)
    }

    @Test
    fun `an unreachable typed address shows an error and is not remembered`() = runTest(dispatcher) {
        store.server = RememberedServer(id = "mac-id", name = "Mac mini", address = "http://192.168.1.8:8801")
        val gone = MockWebServer().apply { start() }
        val goneAddress = "${gone.hostName}:${gone.port}"
        gone.close()
        val viewModel = viewModel()
        advanceUntilIdle()

        viewModel.onAddressChange(goneAddress)
        viewModel.connect()
        advanceUntilIdle()

        val state = viewModel.state.value
        assertNull(state.connectedTo)
        assertNotNull(state.error)
        assertEquals("http://192.168.1.8:8801", store.server?.address)
    }

    @Test
    fun `typing only the computer's IP uses the Server's usual port 8801`() = runTest(dispatcher) {
        server.enqueue(serverInfoResponse())
        val asked = mutableListOf<String>()
        val viewModel = ServerAddressViewModel(store) { address ->
            asked += address
            HttpServerClient(server.url("/").toString(), ioDispatcher = dispatcher)
        }
        advanceUntilIdle()

        viewModel.onAddressChange(" 192.168.1.8 ")
        viewModel.connect()
        advanceUntilIdle()

        assertEquals(listOf("http://192.168.1.8:8801"), asked)
    }

    @Test
    fun `typing a new address clears the last error`() = runTest(dispatcher) {
        val viewModel = viewModel()
        advanceUntilIdle()
        viewModel.onAddressChange("not an address ::")
        viewModel.connect()
        advanceUntilIdle()
        assertNotNull(viewModel.state.value.error)

        viewModel.onAddressChange(typedAddress())

        assertNull(viewModel.state.value.error)
    }
}
