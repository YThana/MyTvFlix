package com.mytvflix.tv

import android.content.Intent
import android.content.pm.PackageInstaller
import com.mytvflix.tv.discovery.DiscoveredServer
import com.mytvflix.tv.discovery.FindServerViewModel
import com.mytvflix.tv.discovery.ServerDiscovery
import com.mytvflix.tv.library.HomeAction
import com.mytvflix.tv.library.HomeViewModel
import com.mytvflix.tv.update.TvAppUpdateState
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.ServerAccess
import com.mytvflix.tv.update.InstallResult
import com.mytvflix.tv.update.TvAppInstaller
import com.mytvflix.tv.update.installResultFrom
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.security.MessageDigest

/** #16: TV App updates itself from its Server without Wireless debugging, checking SHA-256 first. */
@OptIn(ExperimentalCoroutinesApi::class)
class TvAppUpdateTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    private val server = MockWebServer()
    private val dispatcher = StandardTestDispatcher()
    private lateinit var routes: FakeServerRoutes

    /** Starts with the ZIP/APK header (`PK\x03\x04`), then some bytes. */
    private val apkBytes = byteArrayOf(0x50, 0x4B, 0x03, 0x04) + "MyTvFlix-0.3.0.apk".toByteArray()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        routes = server.routes()
        routes.json("/v1/home", """{"featured":null,"rows":[]}""")
        routes.json("/v1/server", """{"id":"mac","name":"Mac mini","version":"0.3.0"}""")
        server.start()
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
        server.close()
    }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun serveApk(bytes: ByteArray = apkBytes, checksum: String? = sha256(bytes)) {
        val headers = buildMap {
            put("Content-Type", "application/vnd.android.package-archive")
            put("X-MyTvFlix-Version", "0.3.0")
            if (checksum != null) put("X-MyTvFlix-SHA256", checksum)
        }
        routes.bytes("/v1/tv-app", bytes, headers)
    }

    private class FakeInstaller(
        override val downloadFile: File,
        var allowed: Boolean = true,
    ) : TvAppInstaller {
        val installedBytes = mutableListOf<ByteArray>()
        val events = MutableSharedFlow<InstallResult>(extraBufferCapacity = 8)

        override fun canInstall(): Boolean = allowed
        override val results: Flow<InstallResult> = events

        override suspend fun install(apkFile: File) {
            installedBytes += apkFile.readBytes()
        }
    }

    private fun installer(allowed: Boolean = true) =
        FakeInstaller(File(tempFolder.root, "mytvflix-update.apk"), allowed)

    private fun client(access: ServerAccess? = null) =
        HttpServerClient(server.url("/").toString(), ioDispatcher = dispatcher, access = access)

    @Test
    fun `downloads the APK from the Server, checks its SHA-256, and hands it to PackageInstaller`() = runTest(dispatcher) {
        serveApk()
        val fakeInstaller = installer(allowed = true)
        val viewModel = HomeViewModel(client(), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()
        assertEquals(TvAppUpdateState.Available("0.3.0"), viewModel.updateState.value)

        viewModel.startUpdate()
        advanceUntilIdle()

        assertEquals(TvAppUpdateState.Installing("0.3.0"), viewModel.updateState.value)
        assertEquals(1, fakeInstaller.installedBytes.size)
        assertArrayEquals(apkBytes, fakeInstaller.installedBytes.single())

        // Android asks the viewer to confirm installing the update.
        val confirmIntent = Intent()
        fakeInstaller.events.tryEmit(InstallResult.NeedsConfirmation(confirmIntent))
        advanceUntilIdle()
        assertEquals(HomeAction.ConfirmUpdate(confirmIntent), viewModel.action.value)
        viewModel.onActionHandled()

        // Pressing Cancel in Android's dialog returns cleanly to Available.
        fakeInstaller.events.tryEmit(InstallResult.Cancelled)
        advanceUntilIdle()
        assertEquals(TvAppUpdateState.Available("0.3.0"), viewModel.updateState.value)
    }

    @Test
    fun `asks for Install unknown apps once, then downloads and installs automatically when granted`() = runTest(dispatcher) {
        serveApk()
        val fakeInstaller = installer(allowed = false)
        val viewModel = HomeViewModel(client(), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        viewModel.startUpdate()
        advanceUntilIdle()
        assertEquals(TvAppUpdateState.NeedsPermission("0.3.0", stillOff = false), viewModel.updateState.value)
        assertTrue(fakeInstaller.installedBytes.isEmpty())

        // Returning from TV Settings without turning it on stays on the permission prompt.
        viewModel.onInstallPermissionReturned()
        advanceUntilIdle()
        assertEquals(TvAppUpdateState.NeedsPermission("0.3.0", stillOff = true), viewModel.updateState.value)
        assertTrue(fakeInstaller.installedBytes.isEmpty())

        // Turning it on and pressing Back proceeds automatically.
        fakeInstaller.allowed = true
        viewModel.onInstallPermissionReturned()
        advanceUntilIdle()
        assertEquals(TvAppUpdateState.Installing("0.3.0"), viewModel.updateState.value)
        assertEquals(1, fakeInstaller.installedBytes.size)
        assertArrayEquals(apkBytes, fakeInstaller.installedBytes.single())
    }

    @Test
    fun `a file that doesn't match the checksum is deleted and never installed`() = runTest(dispatcher) {
        serveApk(apkBytes, checksum = "0".repeat(64))
        val fakeInstaller = installer()
        val viewModel = HomeViewModel(client(), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        viewModel.startUpdate()
        advanceUntilIdle()

        val failed = viewModel.updateState.value as TvAppUpdateState.Failed
        assertTrue(failed.message, "checksum" in failed.message)
        assertTrue(fakeInstaller.installedBytes.isEmpty())
        assertFalse(fakeInstaller.downloadFile.exists())
    }

    @Test
    fun `a response with no checksum header is refused and never installed`() = runTest(dispatcher) {
        serveApk(apkBytes, checksum = null)
        val fakeInstaller = installer()
        val viewModel = HomeViewModel(client(), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        viewModel.startUpdate()
        advanceUntilIdle()

        val failed = viewModel.updateState.value as TvAppUpdateState.Failed
        assertTrue(failed.message, "no checksum" in failed.message)
        assertTrue(fakeInstaller.installedBytes.isEmpty())
        assertFalse(fakeInstaller.downloadFile.exists())
    }

    @Test
    fun `a file that isn't an APK is refused even if its checksum matches`() = runTest(dispatcher) {
        val notAnApk = "<html>oops</html>".toByteArray()
        serveApk(notAnApk, checksum = sha256(notAnApk))
        val fakeInstaller = installer()
        val viewModel = HomeViewModel(client(), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        viewModel.startUpdate()
        advanceUntilIdle()

        val failed = viewModel.updateState.value as TvAppUpdateState.Failed
        assertTrue(failed.message, "Android app" in failed.message)
        assertTrue(fakeInstaller.installedBytes.isEmpty())
        assertFalse(fakeInstaller.downloadFile.exists())
    }

    @Test
    fun `shows the Server's error when the release isn't on GitHub, and Dismiss returns to Available`() = runTest(dispatcher) {
        routes.json("/v1/tv-app", """{"error":"There is no TV App 0.3.0 on GitHub Releases."}""", code = 404)
        val fakeInstaller = installer()
        val viewModel = HomeViewModel(client(), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        viewModel.startUpdate()
        advanceUntilIdle()

        val failed = viewModel.updateState.value as TvAppUpdateState.Failed
        assertEquals("There is no TV App 0.3.0 on GitHub Releases.", failed.message)
        assertTrue(fakeInstaller.installedBytes.isEmpty())

        viewModel.cancelUpdate()
        assertEquals(TvAppUpdateState.Available("0.3.0"), viewModel.updateState.value)
    }

    @Test
    fun `an unapproved TV triggers pairing when downloading the update`() = runTest(dispatcher) {
        routes.json("/v1/tv-app", """{"error":"approval-needed"}""", code = 401)
        val access = ServerAccess(InMemoryAccessTokenStore())
        val fakeInstaller = installer()
        val viewModel = HomeViewModel(client(access), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        var pairingAsked = false
        val listener = launch {
            access.approvalNeeded.first()
            pairingAsked = true
        }
        viewModel.startUpdate()
        advanceUntilIdle()
        listener.cancel()

        assertTrue(pairingAsked)
        assertEquals(TvAppUpdateState.Available("0.3.0"), viewModel.updateState.value)
        assertTrue(fakeInstaller.installedBytes.isEmpty())
    }

    @Test
    fun `surfaces PackageInstaller errors clearly`() = runTest(dispatcher) {
        serveApk()
        val fakeInstaller = installer()
        val viewModel = HomeViewModel(client(), appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        viewModel.startUpdate()
        advanceUntilIdle()
        fakeInstaller.events.tryEmit(InstallResult.Failed("Not enough space"))
        advanceUntilIdle()

        assertEquals(TvAppUpdateState.Failed("0.3.0", "Not enough space"), viewModel.updateState.value)
    }

    @Test
    fun `maps Android PackageInstaller status codes to clear messages`() {
        val intent = Intent()
        assertEquals(InstallResult.NeedsConfirmation(intent), installResultFrom(PackageInstaller.STATUS_PENDING_USER_ACTION, null, intent))
        assertEquals(InstallResult.Succeeded, installResultFrom(PackageInstaller.STATUS_SUCCESS, null, null))
        assertEquals(InstallResult.Cancelled, installResultFrom(PackageInstaller.STATUS_FAILURE_ABORTED, null, null))

        val incompatible = installResultFrom(PackageInstaller.STATUS_FAILURE_INCOMPATIBLE, "signatures do not match", null) as InstallResult.Failed
        assertTrue(incompatible.message, "signed somewhere else" in incompatible.message)

        val storage = installResultFrom(PackageInstaller.STATUS_FAILURE_STORAGE, null, null) as InstallResult.Failed
        assertTrue(storage.message, "free space" in storage.message)

        val blocked = installResultFrom(PackageInstaller.STATUS_FAILURE_BLOCKED, null, null) as InstallResult.Failed
        assertTrue(blocked.message, "Install unknown apps" in blocked.message)

        val generic = installResultFrom(PackageInstaller.STATUS_FAILURE, "some error", null) as InstallResult.Failed
        assertTrue(generic.message, "some error" in generic.message)
        assertNull(
            (installResultFrom(PackageInstaller.STATUS_PENDING_USER_ACTION, null, null) as? InstallResult.NeedsConfirmation),
        )
    }

    private fun settingsViewModel(
        appVersion: String = "0.2.0",
        installer: TvAppInstaller = installer(),
        currentClient: HttpServerClient = client(),
    ) = FindServerViewModel(
        discovery = object : ServerDiscovery {
            override fun servers(): Flow<List<DiscoveredServer>> = emptyFlow()
        },
        store = InMemoryLastServerStore(),
        clientFor = { HttpServerClient(it, ioDispatcher = dispatcher) },
        switching = true,
        searchWindowMs = 0L,
        currentClient = currentClient,
        appVersion = appVersion,
        installer = installer,
    )

    @Test
    fun `settings Check for updates finds a newer version on demand and installs it`() = runTest(dispatcher) {
        routes.json("/v1/server", """{"id":"mac","name":"Mac mini","version":"0.2.0"}""")
        serveApk()
        val fakeInstaller = installer()
        val viewModel = settingsViewModel(appVersion = "0.2.0", installer = fakeInstaller)
        advanceUntilIdle()

        // First check: Server is on the same version.
        viewModel.checkForUpdates()
        advanceUntilIdle()
        assertFalse(viewModel.checkingUpdates.value)
        assertEquals(TvAppUpdateState.UpToDate, viewModel.updateState.value)
        assertEquals("Up to date (MyTvFlix 0.2.0).", viewModel.updateCheckMessage.value)

        // Server updates to 0.3.0; checking again picks it up immediately.
        routes.json("/v1/server", """{"id":"mac","name":"Mac mini","version":"0.3.0"}""")
        viewModel.checkForUpdates()
        advanceUntilIdle()
        assertEquals(TvAppUpdateState.Available("0.3.0"), viewModel.updateState.value)
        assertNull(viewModel.updateCheckMessage.value)

        viewModel.startUpdate()
        advanceUntilIdle()
        assertEquals(TvAppUpdateState.Installing("0.3.0"), viewModel.updateState.value)
        assertArrayEquals(apkBytes, fakeInstaller.installedBytes.single())
    }

    @Test
    fun `settings Check for updates says when the Server is older or unreachable`() = runTest(dispatcher) {
        routes.json("/v1/server", """{"id":"mac","name":"Mac mini","version":"0.1.0"}""")
        val viewModel = settingsViewModel(appVersion = "0.2.0")
        advanceUntilIdle()

        viewModel.checkForUpdates()
        advanceUntilIdle()
        assertTrue(viewModel.updateState.value is TvAppUpdateState.ServerOutOfDate)
        assertNull(viewModel.updateCheckMessage.value)

        // Server goes away: checking reports that cleanly.
        val gone = MockWebServer().apply { start() }
        val goneClient = HttpServerClient(gone.url("/").toString(), ioDispatcher = dispatcher)
        gone.close()
        val unreachableVm = settingsViewModel(appVersion = "0.2.0", currentClient = goneClient)
        advanceUntilIdle()

        unreachableVm.checkForUpdates()
        advanceUntilIdle()
        assertFalse(unreachableVm.checkingUpdates.value)
        assertEquals("Can't reach the Server to check for updates.", unreachableVm.updateCheckMessage.value)
    }
}
