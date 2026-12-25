package com.mytvflix.tv

import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.mytvflix.tv.address.ServerAddressScreen
import com.mytvflix.tv.address.ServerAddressViewModel
import com.mytvflix.tv.discovery.FindServerScreen
import com.mytvflix.tv.discovery.FindServerViewModel
import com.mytvflix.tv.discovery.LastServerStore
import com.mytvflix.tv.discovery.NsdServerDiscovery
import com.mytvflix.tv.discovery.ServerDiscovery
import com.mytvflix.tv.discovery.SharedPreferencesLastServerStore
import com.mytvflix.tv.library.BrowseScreen
import com.mytvflix.tv.library.BrowseViewModel
import com.mytvflix.tv.library.HomeScreen
import com.mytvflix.tv.library.HomeViewModel
import com.mytvflix.tv.library.MovieScreen
import com.mytvflix.tv.library.MovieViewModel
import com.mytvflix.tv.library.SearchScreen
import com.mytvflix.tv.library.SearchViewModel
import com.mytvflix.tv.library.SeriesScreen
import com.mytvflix.tv.library.SeriesViewModel
import com.mytvflix.tv.pairing.PairingScreen
import com.mytvflix.tv.pairing.PairingViewModel
import com.mytvflix.tv.player.Playback
import com.mytvflix.tv.player.PlayerScreen
import com.mytvflix.tv.player.PlayerViewModel
import com.mytvflix.tv.player.SharedPreferencesSubtitleChoiceStore
import com.mytvflix.tv.player.SubtitleChoiceStore
import com.mytvflix.tv.server.HttpServerClient
import com.mytvflix.tv.server.ServerAccess
import com.mytvflix.tv.server.ServerClient
import com.mytvflix.tv.server.SharedPreferencesAccessTokenStore
import com.mytvflix.tv.server.TitleKind
import com.mytvflix.tv.server.tvAppUserAgent
import com.mytvflix.tv.update.AndroidTvAppInstaller
import com.mytvflix.tv.update.TvAppInstaller
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.LaunchOverlay
import com.mytvflix.tv.ui.TopNavActions
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import com.mytvflix.tv.ui.MyTvFlixTheme
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import okhttp3.OkHttpClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** Watch Progress reported as the player closes is sent here, so leaving the player does not cancel it. */
private val watchProgressReports = CoroutineScope(SupervisorJob() + Dispatchers.Main)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val lastServer = SharedPreferencesLastServerStore(this)
        val discovery = NsdServerDiscovery(this)
        val subtitleChoice = SharedPreferencesSubtitleChoiceStore(this)
        val installer = AndroidTvAppInstaller(this)
        // Names this TV (as set in its settings) and the TV App's version to the Server's dashboard.
        val appVersion = packageManager.getPackageInfo(packageName, 0).versionName ?: "?"
        val deviceName = Settings.Global.getString(contentResolver, Settings.Global.DEVICE_NAME) ?: Build.MODEL
        val userAgent = tvAppUserAgent(
            appVersion = appVersion,
            deviceName = deviceName,
        )
        // A Server with "Only approved TVs" on gets this TV's token with every request: the API, Artwork and playback.
        val access = ServerAccess(SharedPreferencesAccessTokenStore(this))
        val clientFor: (String) -> ServerClient = { address -> HttpServerClient(address, userAgent = userAgent, access = access) }
        val images = OkHttpClient.Builder().addInterceptor(access.interceptor).build()
        SingletonImageLoader.setSafe { context ->
            ImageLoader.Builder(context).components { add(OkHttpNetworkFetcherFactory(callFactory = { images })) }.build()
        }
        setContent {
            MyTvFlixTheme {
                // The launch animation plays over the first screen once per start; any key skips it.
                var launching by rememberSaveable { mutableStateOf(savedInstanceState == null) }
                var skipKeyUp by remember { mutableStateOf(false) }
                Box(
                    modifier = Modifier.fillMaxSize().background(Background).onPreviewKeyEvent {
                        when {
                            launching && it.type == KeyEventType.KeyDown -> {
                                launching = false
                                skipKeyUp = true
                                true
                            }
                            // The skipping key's release must not press whatever has focus underneath.
                            skipKeyUp && it.type == KeyEventType.KeyUp -> {
                                skipKeyUp = false
                                true
                            }
                            else -> false
                        }
                    },
                ) {
                    TvApp(lastServer, discovery, subtitleChoice, clientFor, access, appVersion, deviceName, installer)
                    if (launching) LaunchOverlay(onDone = { launching = false })
                }
            }
        }
    }
}

private sealed interface Screen {
    /**
     * Key of the screen's saved UI state (scroll positions, what had focus), kept while the screen
     * is in the back stack so that Back returns to the same spot.
     */
    val stateKey: String get() = toString()

    /** Finding the Server when the TV App starts. */
    data object FindServer : Screen

    /** The TV App's settings: switch Server and check for updates. [visit] gives each visit a fresh search. */
    data class SwitchServer(val currentClient: ServerClient? = null, val visit: Long = System.nanoTime()) : Screen

    /** Typing the Server's address by hand: the backup when discovery finds nothing. */
    data object ServerAddress : Screen

    /**
     * "Allow this TV on <Server>": the Server only answers approved TVs, and hasn't approved this one.
     * [visit] gives each time its own request: a screen left approved must not count for the next time.
     */
    data class Pairing(val client: ServerClient, val visit: Long = System.nanoTime()) : Screen {
        override val stateKey: String get() = "pairing:${client.address}:$visit"
    }

    /** The featured banner and the Library's rows. */
    data class Home(val client: ServerClient) : Screen {
        override val stateKey: String get() = "home:${client.address}"
    }

    /** Browse all: a grid of every Movie or every Series. [visit] gives each opening its own sort, genre and scroll. */
    data class Browse(val client: ServerClient, val kind: TitleKind, val visit: Long = System.nanoTime()) : Screen {
        override val stateKey: String get() = "browse:${client.address}:$kind:$visit"
    }

    /** Search with the on-screen keyboard. [visit] gives each opening an empty query. */
    data class Search(val client: ServerClient, val visit: Long = System.nanoTime()) : Screen {
        override val stateKey: String get() = "search:${client.address}:$visit"
    }

    /** A Movie's page: details and Play. [visit] gives each opening its own page state. */
    data class Movie(val client: ServerClient, val movieId: String, val visit: Long = System.nanoTime()) : Screen {
        override val stateKey: String get() = "movie:${client.address}:$movieId:$visit"
    }

    /** A Series' page: details, Season picker and Episodes. [visit] gives each opening its own page state. */
    data class Series(val client: ServerClient, val seriesId: String, val visit: Long = System.nanoTime()) : Screen {
        override val stateKey: String get() = "series:${client.address}:$seriesId:$visit"
    }

    /** Playing a Movie or Episode full screen. [visit] gives each play its own player state. */
    data class Player(val client: ServerClient, val playback: Playback, val visit: Long = System.nanoTime()) : Screen {
        override val stateKey: String get() = "player:${playback.version.id}:$visit"
    }
}

@Composable
private fun TvApp(
    lastServer: LastServerStore,
    discovery: ServerDiscovery,
    subtitleChoice: SubtitleChoiceStore,
    clientFor: (String) -> ServerClient,
    access: ServerAccess,
    appVersion: String,
    deviceName: String,
    installer: TvAppInstaller,
) {
    val backStack = remember { mutableStateListOf<Screen>(Screen.FindServer) }
    val savedStates = rememberSaveableStateHolder()
    BackHandler(enabled = backStack.size > 1) {
        val left = backStack.removeAt(backStack.lastIndex)
        if (backStack.none { it.stateKey == left.stateKey }) savedStates.removeState(left.stateKey)
    }

    // Once connected, the Server's Library is the first screen: Back from it leaves the TV App.
    val openLibrary: (ServerClient) -> Unit = { client ->
        backStack.forEach { savedStates.removeState(it.stateKey) }
        backStack.clear()
        backStack += Screen.Home(client)
    }

    // Switching top-level tabs from the left rail keeps Home as the root so Back always returns to Home.
    val navigateTopLevel: (Screen) -> Unit = { destination ->
        while (backStack.size > 1) {
            val removed = backStack.removeAt(backStack.lastIndex)
            savedStates.removeState(removed.stateKey)
        }
        if (destination !is Screen.Home) backStack += destination
    }

    // The Server refused this TV (not approved, or removed on its settings page): ask to be approved.
    LaunchedEffect(access) {
        access.approvalNeeded.collect { client ->
            // Several requests are refused at once (say Home and its Artwork): one pairing screen is enough.
            if ((backStack.lastOrNull() as? Screen.Pairing)?.client?.address == client.address) return@collect
            backStack.forEach { savedStates.removeState(it.stateKey) }
            backStack.clear()
            backStack += Screen.Pairing(client)
        }
    }

    val screen = backStack.last()
    savedStates.SaveableStateProvider(screen.stateKey) {
        ScreenContent(screen, backStack, openLibrary, navigateTopLevel, lastServer, discovery, subtitleChoice, clientFor, appVersion, deviceName, installer)
    }
}

@Composable
private fun ScreenContent(
    screen: Screen,
    backStack: MutableList<Screen>,
    openLibrary: (ServerClient) -> Unit,
    navigateTopLevel: (Screen) -> Unit,
    lastServer: LastServerStore,
    discovery: ServerDiscovery,
    subtitleChoice: SubtitleChoiceStore,
    clientFor: (String) -> ServerClient,
    appVersion: String,
    deviceName: String,
    installer: TvAppInstaller,
) {
    fun navActionsFor(client: ServerClient) = TopNavActions(
        onHome = { navigateTopLevel(Screen.Home(client)) },
        onSearch = { navigateTopLevel(Screen.Search(client)) },
        onMovies = { navigateTopLevel(Screen.Browse(client, TitleKind.Movie)) },
        onSeries = { navigateTopLevel(Screen.Browse(client, TitleKind.Series)) },
        onSettings = { navigateTopLevel(Screen.SwitchServer(client)) },
    )

    when (screen) {
        Screen.FindServer, is Screen.SwitchServer -> {
            val switching = screen is Screen.SwitchServer
            val currentClient = (screen as? Screen.SwitchServer)?.currentClient
            val viewModel: FindServerViewModel = viewModel(
                key = "find-server:$screen",
                factory = viewModelFactory {
                    initializer {
                        FindServerViewModel(
                            discovery = discovery,
                            store = lastServer,
                            clientFor = clientFor,
                            switching = switching,
                            currentClient = currentClient,
                            appVersion = appVersion,
                            installer = installer,
                        )
                    }
                },
            )
            FindServerScreen(
                viewModel,
                switching = switching,
                onConnected = openLibrary,
                onTypeAddress = { backStack += Screen.ServerAddress },
                appVersion = appVersion,
                deviceName = deviceName,
                navActions = currentClient?.let(::navActionsFor),
            )
        }

        Screen.ServerAddress -> {
            val viewModel: ServerAddressViewModel = viewModel(
                factory = viewModelFactory {
                    initializer { ServerAddressViewModel(lastServer, clientFor) }
                },
            )
            ServerAddressScreen(viewModel, onConnected = openLibrary)
        }

        is Screen.Pairing -> {
            val viewModel: PairingViewModel = viewModel(
                key = screen.stateKey,
                factory = viewModelFactory { initializer { PairingViewModel(screen.client) } },
            )
            PairingScreen(viewModel, onApproved = openLibrary, onSwitchServer = { backStack += Screen.SwitchServer(screen.client) })
        }

        is Screen.Home -> {
            val viewModel: HomeViewModel = viewModel(
                key = "home:${screen.client.address}",
                factory = viewModelFactory { initializer { HomeViewModel(screen.client, appVersion, installer) } },
            )
            HomeScreen(
                viewModel,
                onPlay = { backStack += Screen.Player(screen.client, it) },
                onOpenMovie = { backStack += Screen.Movie(screen.client, it) },
                onOpenSeries = { backStack += Screen.Series(screen.client, it) },
                onSearch = { backStack += Screen.Search(screen.client) },
                onBrowseAll = { backStack += Screen.Browse(screen.client, it) },
                onSwitchServer = { backStack += Screen.SwitchServer(screen.client) },
            )
        }

        is Screen.Browse -> {
            val viewModel: BrowseViewModel = viewModel(
                key = screen.stateKey,
                factory = viewModelFactory { initializer { BrowseViewModel(screen.client, screen.kind) } },
            )
            BrowseScreen(
                viewModel,
                navActions = navActionsFor(screen.client),
                onOpenMovie = { backStack += Screen.Movie(screen.client, it) },
                onOpenSeries = { backStack += Screen.Series(screen.client, it) },
                onSwitchServer = { backStack += Screen.SwitchServer(screen.client) },
            )
        }

        is Screen.Search -> {
            val viewModel: SearchViewModel = viewModel(
                key = screen.stateKey,
                factory = viewModelFactory { initializer { SearchViewModel(screen.client) } },
            )
            SearchScreen(
                viewModel,
                navActions = navActionsFor(screen.client),
                onOpenMovie = { backStack += Screen.Movie(screen.client, it) },
                onOpenSeries = { backStack += Screen.Series(screen.client, it) },
                onSwitchServer = { backStack += Screen.SwitchServer(screen.client) },
            )
        }

        is Screen.Movie -> {
            val viewModel: MovieViewModel = viewModel(
                key = screen.stateKey,
                factory = viewModelFactory { initializer { MovieViewModel(screen.client, screen.movieId) } },
            )
            MovieScreen(
                viewModel,
                onPlay = { backStack += Screen.Player(screen.client, it) },
                onSwitchServer = { backStack += Screen.SwitchServer(screen.client) },
            )
        }

        is Screen.Series -> {
            val viewModel: SeriesViewModel = viewModel(
                key = screen.stateKey,
                factory = viewModelFactory { initializer { SeriesViewModel(screen.client, screen.seriesId) } },
            )
            SeriesScreen(
                viewModel,
                onPlay = { backStack += Screen.Player(screen.client, it) },
                onSwitchServer = { backStack += Screen.SwitchServer(screen.client) },
            )
        }

        is Screen.Player -> {
            val viewModel: PlayerViewModel = viewModel(
                key = screen.stateKey,
                factory = viewModelFactory {
                    initializer { PlayerViewModel(screen.playback, subtitleChoice, screen.client, watchProgressReports) }
                },
            )
            // The next Episode plays in place of this one, so Back still returns to the page it was started from.
            PlayerScreen(viewModel, onPlayNext = { backStack[backStack.lastIndex] = Screen.Player(screen.client, it) })
        }
    }
}
