package com.mytvflix.tv

import com.mytvflix.tv.discovery.DiscoveredServer
import com.mytvflix.tv.discovery.FindServerState
import com.mytvflix.tv.discovery.FindServerViewModel
import com.mytvflix.tv.discovery.RememberedServer
import com.mytvflix.tv.discovery.ServerDiscovery
import com.mytvflix.tv.server.HttpServerClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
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
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Finding the Server when the TV App starts, and switching Server from the TV App's settings.
 * Discovery (Android's network service discovery) is faked; the Servers it finds are fake
 * Servers on MockWebServer, reached through the real HTTP Server Client.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class FindServerViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val mac = MockWebServer()
    private val laptop = MockWebServer()
    private val discovery = FakeServerDiscovery()
    private val store = InMemoryLastServerStore()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        mac.start()
        laptop.start()
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
        mac.close()
        laptop.close()
    }

    private fun viewModel(switching: Boolean = false) = FindServerViewModel(
        discovery = discovery,
        store = store,
        clientFor = { HttpServerClient(it, ioDispatcher = dispatcher) },
        switching = switching,
    )

    private fun MockWebServer.address() = url("/").toString().removeSuffix("/")

    private fun MockWebServer.answersAs(id: String, name: String) = enqueue(
        MockResponse.Builder()
            .code(200)
            .addHeader("Content-Type", "application/json; charset=utf-8")
            .body("""{"id":"$id","name":"$name","version":"0.1.0"}""")
            .build(),
    )

    private fun goneAddress(): String {
        val gone = MockWebServer().apply { start() }
        return gone.url("/").toString().removeSuffix("/").also { gone.close() }
    }

    private val macFound get() = DiscoveredServer(id = "mac-id", name = "Mac mini", address = mac.address())
    private val laptopFound get() = DiscoveredServer(id = "laptop-id", name = "Laptop", address = laptop.address())

    @Test
    fun `one Server found connects to it automatically and remembers it`() = runTest(dispatcher) {
        discovery.found.value = listOf(macFound)
        mac.answersAs("mac-id", "Mac mini")

        val viewModel = viewModel()
        advanceUntilIdle()

        val state = viewModel.state.value as FindServerState.Connected
        assertEquals(mac.address(), state.client.address)
        assertEquals("/v1/server", mac.takeRequest().url.encodedPath)
        assertEquals(RememberedServer(id = "mac-id", name = "Mac mini", address = mac.address()), store.server)
    }

    @Test
    fun `two Servers found asks which Server to use`() = runTest(dispatcher) {
        discovery.found.value = listOf(macFound, laptopFound)

        val viewModel = viewModel()
        advanceUntilIdle()

        val picker = viewModel.state.value as FindServerState.ChooseServer
        assertEquals(listOf("Laptop", "Mac mini"), picker.servers.map { it.name })
    }

    @Test
    fun `choosing a Server in the Server Picker connects to it and remembers it`() = runTest(dispatcher) {
        discovery.found.value = listOf(macFound, laptopFound)
        laptop.answersAs("laptop-id", "Laptop")
        val viewModel = viewModel()
        advanceUntilIdle()

        viewModel.choose(laptopFound)
        advanceUntilIdle()

        val state = viewModel.state.value as FindServerState.Connected
        assertEquals(laptop.address(), state.client.address)
        assertEquals("laptop-id", store.server?.id)
    }

    @Test
    fun `no Server found shows Server Not Found`() = runTest(dispatcher) {
        val viewModel = viewModel()
        advanceUntilIdle()

        assertEquals(FindServerState.ServerNotFound, viewModel.state.value)
    }

    @Test
    fun `trying again after the computer is switched on finds the Server`() = runTest(dispatcher) {
        val viewModel = viewModel()
        advanceUntilIdle()
        assertEquals(FindServerState.ServerNotFound, viewModel.state.value)

        discovery.found.value = listOf(macFound)
        mac.answersAs("mac-id", "Mac mini")
        viewModel.tryAgain()
        advanceUntilIdle()

        assertTrue(viewModel.state.value is FindServerState.Connected)
    }

    @Test
    fun `the remembered Server is reused at its new address even when several are found`() = runTest(dispatcher) {
        store.server = RememberedServer(id = "mac-id", name = "Mac mini", address = goneAddress())
        discovery.found.value = listOf(laptopFound, macFound)
        mac.answersAs("mac-id", "Mac mini")

        val viewModel = viewModel()
        advanceUntilIdle()

        val state = viewModel.state.value as FindServerState.Connected
        assertEquals(mac.address(), state.client.address)
        assertEquals(mac.address(), store.server?.address)
    }

    @Test
    fun `the remembered Server is reused at its last address when discovery finds nothing`() = runTest(dispatcher) {
        store.server = RememberedServer(id = "mac-id", name = "Mac mini", address = mac.address())
        mac.answersAs("mac-id", "Mac mini")

        val viewModel = viewModel()
        advanceUntilIdle()

        val state = viewModel.state.value as FindServerState.Connected
        assertEquals(mac.address(), state.client.address)
    }

    @Test
    fun `a remembered Server that is off shows Server Not Found when nothing else is found`() = runTest(dispatcher) {
        store.server = RememberedServer(id = "mac-id", name = "Mac mini", address = goneAddress())

        val viewModel = viewModel()
        advanceUntilIdle()

        assertEquals(FindServerState.ServerNotFound, viewModel.state.value)
    }

    @Test
    fun `a found Server that does not answer shows Server Not Found`() = runTest(dispatcher) {
        discovery.found.value = listOf(DiscoveredServer(id = "mac-id", name = "Mac mini", address = goneAddress()))

        val viewModel = viewModel()
        advanceUntilIdle()

        assertEquals(FindServerState.ServerNotFound, viewModel.state.value)
    }

    @Test
    fun `switching Server in settings lists every Server found and marks the current one`() = runTest(dispatcher) {
        store.server = RememberedServer(id = "mac-id", name = "Mac mini", address = mac.address())
        discovery.found.value = listOf(macFound)

        val viewModel = viewModel(switching = true)
        advanceUntilIdle()

        val picker = viewModel.state.value as FindServerState.ChooseServer
        assertEquals(listOf("Mac mini"), picker.servers.map { it.name })
        assertEquals("mac-id", picker.currentId)
    }

    @Test
    fun `a chosen Server that does not answer keeps the Server Picker open with a message`() = runTest(dispatcher) {
        val goneLaptop = DiscoveredServer(id = "laptop-id", name = "Laptop", address = goneAddress())
        discovery.found.value = listOf(macFound, goneLaptop)
        val viewModel = viewModel()
        advanceUntilIdle()

        viewModel.choose(goneLaptop)
        advanceUntilIdle()

        val picker = viewModel.state.value as FindServerState.ChooseServer
        assertNotNull(picker.error)
        assertEquals(null, store.server)
    }
}

private class FakeServerDiscovery : ServerDiscovery {
    val found = MutableStateFlow<List<DiscoveredServer>>(emptyList())
    override fun servers(): Flow<List<DiscoveredServer>> = found
}
