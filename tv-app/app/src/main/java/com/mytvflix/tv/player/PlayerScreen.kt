@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package com.mytvflix.tv.player

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.border
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import androidx.media3.common.text.CueGroup
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import com.mytvflix.tv.ui.Inter
import com.mytvflix.tv.ui.GlassBorder
import com.mytvflix.tv.ui.GlassFill
import com.mytvflix.tv.ui.GlassMetaPill
import com.mytvflix.tv.ui.GlassRaised
import com.mytvflix.tv.ui.GlassSurface
import com.mytvflix.tv.ui.GlassSurfaceDense
import com.mytvflix.tv.ui.PlayIcon
import com.mytvflix.tv.ui.RaisedColor
import com.mytvflix.tv.ui.Soft
import android.view.LayoutInflater
import android.view.View
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.R
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.key
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusRestorer
import androidx.tv.material3.Tab
import androidx.tv.material3.TabDefaults
import androidx.tv.material3.TabRow
import androidx.tv.material3.TabRowDefaults
import com.mytvflix.tv.server.Episode
import com.mytvflix.tv.server.SeasonSummary
import com.mytvflix.tv.ui.EpisodeThumbnail
import com.mytvflix.tv.ui.SkeletonBlock
import com.mytvflix.tv.ui.WatchProgressBar
import com.mytvflix.tv.ui.WatchedBadge
import com.mytvflix.tv.ui.runningTime
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Background
import com.mytvflix.tv.ui.EyebrowStyle
import com.mytvflix.tv.ui.CantFindServer
import com.mytvflix.tv.ui.FocusBorder
import com.mytvflix.tv.ui.Muted
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PlayLabel
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.SurfaceColor
import com.mytvflix.tv.ui.requestFocusIfShown


private enum class PlayerMenu(val title: String) { Episodes("Episodes"), Subtitles("Subtitles"), Audio("Audio") }

/**
 * Plays a Movie or Episode full screen by streaming its Version from the Server, as the file is (no
 * converting), from the start or (Resume) from its Watch Progress, reporting Watch Progress as it goes.
 * The remote's OK and media keys drive play/pause; Left/Right skip 10 s, or scrub when held
 * ([SeekKeysLayout]). The controls' Start over button plays from the beginning; Episodes (for an
 * Episode) lists the Series' Episodes to jump to; Subtitles and Audio open the track menus. All choices go through
 * [PlayerViewModel]; this screen only shows its state and applies it to Media3.
 */
@Composable
fun PlayerScreen(viewModel: PlayerViewModel, onPlayNext: (Playback) -> Unit) {
    val context = LocalContext.current
    val state by viewModel.state.collectAsStateWithLifecycle()
    var menu by remember { mutableStateOf<PlayerMenu?>(null) }
    var playerView by remember { mutableStateOf<PlayerView?>(null) }
    /** The controls' button that opened the panel showing (Episodes, Subtitles or Audio): it has focus again once the panel closes. */
    var panelButton by remember { mutableStateOf<View?>(null) }
    /** Whether the player controls are on screen (Media3 shows and hides them). */
    var controlsShown by remember { mutableStateOf(false) }
    /** Skip intro shows while the Intro plays, unless a panel, message or the next-Episode overlay is up. */
    val skipIntroShown = { state.skipIntro && menu == null && state.error == null && state.nextEpisode == null && state.creditsPrompt == null }
    /** OK with the controls hidden, during the Intro: play on from its end. */
    val skipIntro = {
        skipIntroShown().also { shown -> if (shown) viewModel.skipIntro()?.let { playerView?.player?.seekTo(it) } }
    }

    // The Version's subtitle timing, applied as the player reads the subtitles.
    val subtitleTiming = remember(viewModel) { SubtitleTiming().apply { offsetUs = state.appliedSubtitleOffsetMs * 1000L } }
    val player = remember(viewModel) {
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(
                // The stream and subtitle requests carry the approval token, for a Server with "Only approved TVs" on.
                DefaultMediaSourceFactory(
                    DefaultDataSource.Factory(context, DefaultHttpDataSource.Factory().setDefaultRequestProperties(viewModel.requestHeaders)),
                ).setSubtitleParserFactory(subtitleTiming),
            )
            .setSeekBackIncrementMs(SKIP_MS)
            .setSeekForwardIncrementMs(SKIP_MS)
            .build()
            .apply {
                // Subtitles stay off until the ViewModel has loaded the remembered choice.
                trackSelectionParameters = trackSelectionParameters.buildUpon()
                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                    .build()
                // Resume starts at the Watch Progress; Play at the beginning.
                setMediaItem(mediaItemFor(viewModel), viewModel.startPositionMs)
                playWhenReady = true
                prepare()
            }
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) = viewModel.onTracksChanged(tracks.toPlayerTracks())
            override fun onPlayerError(error: PlaybackException) =
                viewModel.onPlaybackError(error.errorCode, (error.cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode)
            override fun onIsPlayingChanged(isPlaying: Boolean) = viewModel.onPlayingChanged(isPlaying)
            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED) viewModel.onEnded()
            }
        }
        viewModel.attach {
            PlaybackPosition(
                positionSeconds = player.currentPosition / 1000.0,
                durationSeconds = player.duration.takeIf { it != C.TIME_UNSET && it > 0 }?.let { it / 1000.0 },
            )
        }
        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            // Report where playback got to before the player (and its position) goes away.
            viewModel.onExit()
            viewModel.attach { null }
            player.release()
        }
    }

    // The TV App leaving the screen (Home button, TV off) pauses, which reports Watch Progress, and stops
    // the player. Coming back loads the video afresh at the same position, paused.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        viewModel.onAway(ended = player.playbackState == Player.STATE_ENDED)
        player.pause()
        player.stop()
    }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { if (viewModel.onReturn()) player.prepare() }

    LaunchedEffect(player, state.subtitleRequest, state.audioRequest) {
        player.trackSelectionParameters = player.trackSelectionParameters.withRequests(state, player.currentTracks)
    }

    // The viewer's subtitle style, on the subtitles as soon as the player's view is there and at each change.
    // Cues are prepared before reaching the view (stripping embedded colours and stacking simultaneous cues).
    // (Added after the player's view has its player, this listener runs after the view's own and has the last word.)
    DisposableEffect(playerView, state.subtitleStyle) {
        val subtitles = playerView?.subtitleView
        subtitles?.show(state.subtitleStyle)
        subtitles?.setCues(player.currentCues.cues.prepareForDisplay())
        val listener = object : Player.Listener {
            override fun onCues(cueGroup: CueGroup) {
                subtitles?.setCues(cueGroup.cues.prepareForDisplay())
            }
        }
        if (subtitles != null) player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }

    // A Version this TV can't play, or the Server gone: stop rather than play sound over a black screen.
    LaunchedEffect(state.error) {
        if (state.error != null) {
            player.stop()
            menu = null
        }
    }

    // The viewer changed the subtitle timing: subtitles are read ahead, so reload them all at the current
    // position. The picture stays (keep_content_on_player_reset) and playback carries on after a short pause.
    LaunchedEffect(state.appliedSubtitleOffsetMs) {
        val offsetUs = state.appliedSubtitleOffsetMs * 1000L
        if (subtitleTiming.offsetUs == offsetUs) return@LaunchedEffect
        subtitleTiming.offsetUs = offsetUs
        if (state.error == null) {
            player.setMediaItem(mediaItemFor(viewModel), player.currentPosition)
            player.prepare()
        }
    }

    // Try again found the Server: play again from the last Watch Progress it received.
    LaunchedEffect(state.resumeAtSeconds) {
        state.resumeAtSeconds?.let { seconds ->
            viewModel.onResumeHandled()
            player.setMediaItem(mediaItemFor(viewModel), (seconds * 1000).toLong())
            player.playWhenReady = true
            player.prepare()
            playerView?.requestFocus()
        }
    }

    // The next-Episode countdown ran out: play the next Episode in place of this one.
    LaunchedEffect(state.playNext) {
        state.playNext?.let {
            viewModel.onPlayNextHandled()
            onPlayNext(it)
        }
    }

    val closeMenu = {
        menu = null
        playerView?.apply {
            showController()
            val button = panelButton?.takeIf { it.visibility == View.VISIBLE }
            if (button == null) {
                requestFocus()
            } else {
                button.requestFocus()
                // Showing the controls may move focus to them once more: the button keeps it.
                post { button.requestFocus() }
            }
        }
        Unit
    }
    // Back with the controls on screen only hides them; with them hidden, Back leaves the player.
    BackHandler(enabled = controlsShown && menu == null) { playerView?.hideController() }
    BackHandler(enabled = menu != null, onBack = closeMenu)

    Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                (LayoutInflater.from(ctx).inflate(R.layout.player_view, null) as PlayerView).apply {
                    this.player = player
                    setShowRewindButton(true)
                    setShowFastForwardButton(true)
                    findViewById<View>(R.id.player_start_over).setOnClickListener {
                        player.seekTo(0)
                        player.play()
                    }
                    findViewById<View>(R.id.player_episodes).apply {
                        visibility = if (viewModel.hasEpisodes) View.VISIBLE else View.GONE
                        setOnClickListener {
                            panelButton = it
                            hideController()
                            viewModel.openEpisodes()
                            menu = PlayerMenu.Episodes
                        }
                    }
                    findViewById<View>(R.id.player_subtitles).setOnClickListener {
                        panelButton = it
                        hideController()
                        menu = PlayerMenu.Subtitles
                    }
                    findViewById<View>(R.id.player_audio).setOnClickListener {
                        panelButton = it
                        hideController()
                        menu = PlayerMenu.Audio
                    }
                    // Controls hiding take focus with them, which would make the next key press only
                    // bring focus back. Keep it on the player, unless a menu or message has it.
                    setControllerVisibilityListener(
                        PlayerView.ControllerVisibilityListener { visibility ->
                            controlsShown = visibility == View.VISIBLE
                            // Smooth fade-in when the floating HUD appears; disabling Media3's built-in
                            // two-stage slide animation prevents the card from being cut in half on hide.
                            if (visibility == View.VISIBLE) {
                                findViewById<View>(androidx.media3.ui.R.id.exo_controller)?.let { ctrl ->
                                    ctrl.animate().cancel()
                                    ctrl.alpha = 0f
                                    ctrl.animate().alpha(1f).setDuration(180L).start()
                                }
                            }
                            val overlayShown = menu != null || state.error != null || state.nextEpisode != null || state.creditsPrompt != null
                            if (visibility != View.VISIBLE && !overlayShown && !hasFocus()) requestFocus()
                        },
                    )
                    // Once the video's shape is known the picture area shrinks to fit it (black bars),
                    // but the TV only applies the new size to the video when the screen is next
                    // drawn: until then the picture stays stretched to the old, full-screen size.
                    // Draw again as soon as the picture area changes size.
                    videoSurfaceView?.addOnLayoutChangeListener { v, l, t, r, b, oldL, oldT, oldR, oldB ->
                        if (r - l != oldR - oldL || b - t != oldB - oldT) v.post { v.invalidate(); invalidate() }
                    }
                    isFocusableInTouchMode = true
                    requestFocus()
                    playerView = this
                }.let { SeekKeysLayout(ctx, it).apply { onOkWithControlsHidden = skipIntro } }
            },
        )

        AnimatedVisibility(
            visible = controlsShown && menu == null && state.error == null,
            enter = fadeIn(tween(180)),
            exit = fadeOut(tween(120)),
        ) {
            CinemaPlayerHeader(
                title = viewModel.playback.title,
                subtitle = viewModel.playback.subtitle,
                quality = viewModel.version.qualityBadge,
            )
        }

        when (menu) {
            PlayerMenu.Episodes -> EpisodesPanel(
                state.episodeList,
                onSeason = viewModel::showEpisodesOf,
                onPick = { episode ->
                    // Another Episode then plays in place of this one (state.playNext).
                    viewModel.playEpisode(episode)
                    closeMenu()
                },
                onTryAgain = { state.episodeList?.let { viewModel.showEpisodesOf(it.season) } },
            )
            PlayerMenu.Subtitles -> TrackMenuPanel(
                PlayerMenu.Subtitles,
                options = state.subtitleMenu.map { MenuEntry(it.label, it.selected, enabled = true) },
                onPick = { i ->
                    viewModel.chooseSubtitle(state.subtitleMenu[i])
                    closeMenu()
                },
                footer = if (state.subtitlesOn) {
                    {
                        Column {
                            SubtitleTimingControls(
                                value = state.subtitleTimingValue,
                                label = state.subtitleTimingLabel,
                                onEarlier = viewModel::subtitlesEarlier,
                                onLater = viewModel::subtitlesLater,
                                onReset = viewModel::resetSubtitleTiming,
                            )
                            SubtitleStyleControls(state.subtitleStyle, viewModel::changeSubtitleStyle)
                        }
                    }
                } else {
                    null
                },
            )
            PlayerMenu.Audio -> TrackMenuPanel(
                PlayerMenu.Audio,
                options = state.audioMenu.map { MenuEntry(it.label, it.selected, it.playable) },
                onPick = { i ->
                    viewModel.chooseAudio(state.audioMenu[i])
                    closeMenu()
                },
            )
            null -> Unit
        }

        when (val error = state.error) {
            null -> Unit
            // The same screen as at start-up; Try again resumes from the last Watch Progress.
            PlayerError.ServerLost -> Box(
                modifier = Modifier.fillMaxSize().background(Background).padding(horizontal = 96.dp, vertical = 48.dp),
            ) {
                CantFindServer(onTryAgain = viewModel::tryAgain, checking = state.checkingServer)
            }
            else -> PlaybackError(error.messageFor(viewModel.playback.item), viewModel.version.fileName)
        }

        if (skipIntroShown()) SkipIntroButton(okSkips = !controlsShown, controlsShown = controlsShown)

        state.creditsPrompt?.takeIf { menu == null && state.error == null && state.nextEpisode == null }?.let { prompt ->
            CreditsOverlay(
                prompt,
                onNextEpisode = viewModel::playNextEpisodeNow,
                onSkipToScene = {
                    viewModel.skipToPostCreditsScene()?.let { playerView?.player?.seekTo(it) }
                    playerView?.requestFocus()
                },
                onWatchCredits = {
                    viewModel.watchCredits()
                    playerView?.requestFocus()
                },
            )
        }

        state.nextEpisode?.let { countdown ->
            NextEpisodeOverlay(
                countdown,
                // The next Episode then plays in place of this one (state.playNext).
                onPlayNow = viewModel::playNextEpisodeNow,
                onCancel = {
                    viewModel.cancelNextEpisode()
                    playerView?.apply {
                        showController()
                        requestFocus()
                    }
                },
            )
        }
    }
}

/**
 * Top-left cinema header over a gentle top scrim while controls are shown: Title, Episode/Year
 * subtitle, and frosted quality badge ("1080p · HEVC").
 */
@Composable
private fun CinemaPlayerHeader(title: String?, subtitle: String?, quality: String?) {
    if (title == null && subtitle == null && quality == null) return
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(
                Brush.verticalGradient(
                    0f to Background.copy(alpha = 0.78f),
                    0.7f to Background.copy(alpha = 0.25f),
                    1f to Color.Transparent,
                ),
            )
            .padding(start = 36.dp, end = 36.dp, top = 28.dp, bottom = 28.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            title?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.headlineMedium,
                    color = OnBackground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (subtitle != null || quality != null) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    subtitle?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.titleSmall,
                            color = Soft,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    quality?.let { GlassMetaPill(it, textColor = Soft) }
                }
            }
        }
    }
}

/**
 * Skip intro in the bottom corner while the Intro plays. With the controls hidden it is glowing
 * amber and OK skips the Intro; with them shown it floats cleanly above the transport card.
 */
@Composable
private fun SkipIntroButton(okSkips: Boolean, controlsShown: Boolean) {
    val shape = RoundedCornerShape(50)
    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(end = 36.dp, bottom = if (controlsShown) 168.dp else 44.dp),
        contentAlignment = Alignment.BottomEnd,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier
                .background(if (okSkips) Accent else GlassSurfaceDense, shape)
                .border(BorderStroke(1.5.dp, if (okSkips) Accent else GlassBorder), shape)
                .padding(horizontal = 24.dp, vertical = 12.dp),
        ) {
            PlayIcon(color = if (okSkips) Background else Accent, size = 13.dp)
            Text(
                "Skip intro",
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                color = if (okSkips) Background else OnBackground,
            )
        }
    }
}

/**
 * "Next episode in 10 seconds" in the bottom corner: frosted dark-glass card with Play now focused.
 */
@Composable
private fun NextEpisodeOverlay(countdown: NextEpisodeCountdown, onPlayNow: () -> Unit, onCancel: () -> Unit) {
    val playNow = remember { FocusRequester() }
    LaunchedEffect(Unit) { playNow.requestFocusIfShown() }
    BackHandler(onBack = onCancel)
    val shape = RoundedCornerShape(18.dp)
    Box(modifier = Modifier.fillMaxSize().padding(36.dp), contentAlignment = Alignment.BottomEnd) {
        Column(
            modifier = Modifier
                .width(420.dp)
                .background(GlassSurfaceDense, shape)
                .border(BorderStroke(1.dp, GlassBorder), shape)
                .padding(24.dp),
        ) {
            Text(countdown.message, style = MaterialTheme.typography.titleLarge, color = OnBackground)
            Text(
                "S${countdown.episode.season} · E${countdown.episode.episode}  ${countdown.episode.displayName}",
                style = MaterialTheme.typography.bodyMedium,
                color = Soft,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 6.dp, bottom = 18.dp),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.keepDpadFocusInside()) {
                PrimaryButton(onClick = onPlayNow, modifier = Modifier.focusRequester(playNow)) { PlayLabel("Play now") }
                SecondaryButton("Cancel", onClick = onCancel)
            }
        }
    }
}

/**
 * Corner frosted-glass panel shown when an Episode's Credits start (with or without Post-credits scene).
 */
@Composable
private fun CreditsOverlay(
    prompt: CreditsPrompt,
    onNextEpisode: () -> Unit,
    onSkipToScene: () -> Unit,
    onWatchCredits: () -> Unit,
) {
    val primaryFocus = remember { FocusRequester() }
    LaunchedEffect(prompt.postCreditsScene) { primaryFocus.requestFocusIfShown() }
    BackHandler(onBack = onWatchCredits)
    val shape = RoundedCornerShape(18.dp)
    Box(modifier = Modifier.fillMaxSize().padding(36.dp), contentAlignment = Alignment.BottomEnd) {
        Column(
            modifier = Modifier
                .widthIn(min = 420.dp)
                .background(GlassSurfaceDense, shape)
                .border(BorderStroke(1.dp, GlassBorder), shape)
                .padding(24.dp),
        ) {
            Text(prompt.message, style = MaterialTheme.typography.titleLarge, color = OnBackground)
            prompt.episode?.let { episode ->
                val label = "S${episode.season} · E${episode.episode}  ${episode.displayName}"
                Text(
                    if (prompt.postCreditsScene) "Next: $label" else label,
                    style = MaterialTheme.typography.bodyMedium,
                    color = Soft,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 6.dp, bottom = 18.dp),
                )
            } ?: Spacer(Modifier.height(18.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.keepDpadFocusInside()) {
                if (prompt.postCreditsScene) {
                    PrimaryButton(onClick = onSkipToScene, modifier = Modifier.focusRequester(primaryFocus)) {
                        Text("Skip to scene", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                    }
                    if (prompt.episode != null) {
                        SecondaryButton("Next episode", onClick = onNextEpisode)
                    }
                    SecondaryButton("Watch credits", onClick = onWatchCredits)
                } else {
                    PrimaryButton(onClick = onNextEpisode, modifier = Modifier.focusRequester(primaryFocus)) {
                        PlayLabel("Next episode")
                    }
                    SecondaryButton("Watch credits", onClick = onWatchCredits)
                }
            }
        }
    }
}

private data class MenuEntry(val label: String, val selected: Boolean, val enabled: Boolean)

/** Floating frosted-glass right-hand drawer for Subtitles and Audio, inset cleanly from screen edges. */
private val TrackPanelWidth = 308.dp

@Composable
private fun TrackMenuPanel(
    menu: PlayerMenu,
    options: List<MenuEntry>,
    onPick: (Int) -> Unit,
    footer: (@Composable () -> Unit)? = null,
) {
    val focus = remember { FocusRequester() }
    val focusIndex = options.indexOfFirst { it.selected }.coerceAtLeast(0)
    LaunchedEffect(menu) { if (options.isNotEmpty()) focus.requestFocus() }
    val drawerShape = RoundedCornerShape(20.dp)

    Box(
        modifier = Modifier.fillMaxSize().padding(top = 22.dp, bottom = 22.dp, end = 22.dp),
        contentAlignment = Alignment.CenterEnd,
    ) {
        Column(
            modifier = Modifier
                .keepDpadFocusInside()
                .fillMaxHeight()
                .width(TrackPanelWidth)
                .background(GlassSurfaceDense, drawerShape)
                .border(BorderStroke(1.dp, GlassBorder), drawerShape)
                .padding(top = 26.dp, start = 18.dp, end = 18.dp),
        ) {
            Text(
                menu.title,
                style = MaterialTheme.typography.headlineSmall.copy(fontSize = 21.sp, lineHeight = 26.sp),
                color = OnBackground,
                modifier = Modifier.padding(start = 6.dp),
            )
            if (options.isEmpty()) {
                Text(
                    if (menu == PlayerMenu.Subtitles) "No subtitles to choose from." else "No audio tracks to choose from.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                    modifier = Modifier.padding(start = 6.dp, top = 12.dp),
                )
            }
            LazyColumn(
                contentPadding = PaddingValues(start = 4.dp, end = 4.dp, top = 14.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                itemsIndexed(options) { i, option ->
                    PanelRow(
                        option.label,
                        onClick = { onPick(i) },
                        enabled = option.enabled,
                        trailing = if (option.selected) {
                            { CheckIcon(Accent) }
                        } else {
                            null
                        },
                        modifier = if (i == focusIndex) Modifier.focusRequester(focus) else Modifier,
                    )
                }
                if (footer != null) item { footer() }
            }
        }
    }
}

/**
 * One rounded dark-glass tile inside a track drawer: subtle glass fill unfocused, raised glass
 * with warm amber ring when focused.
 */
@Composable
private fun PanelRow(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    trailing: (@Composable () -> Unit)? = null,
) {
    val shape = RoundedCornerShape(10.dp)
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.fillMaxWidth().height(42.dp),
        shape = ClickableSurfaceDefaults.shape(shape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = GlassFill,
            contentColor = OnBackground,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
            pressedContainerColor = GlassRaised,
            pressedContentColor = OnBackground,
            disabledContainerColor = Color.Transparent,
            disabledContentColor = Muted,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = PanelFocusRing,
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp),
        ) {
            Text(
                label,
                style = PanelTextStyle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            trailing?.invoke()
        }
    }
}

/** A frosted-glass pill button in a track drawer (Earlier, Later, Reset). */
@Composable
private fun PanelButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = OnBackground) {
    val shape = RoundedCornerShape(50)
    Surface(
        onClick = onClick,
        modifier = modifier.height(34.dp),
        shape = ClickableSurfaceDefaults.shape(shape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = GlassFill,
            contentColor = color,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
            pressedContainerColor = Accent,
            pressedContentColor = Background,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = Border(BorderStroke(2.dp, Accent), shape = shape),
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
    ) {
        Box(Modifier.fillMaxSize().padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
            Text(text, style = MaterialTheme.typography.labelLarge.copy(fontSize = 13.sp))
        }
    }
}

private val PanelFocusRing = Border(BorderStroke(2.dp, Accent), shape = RoundedCornerShape(10.dp))
private val PanelTextStyle = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 14.sp)

/** The tick beside the chosen track. */
@Composable
private fun CheckIcon(color: Color) {
    Canvas(Modifier.size(15.dp)) {
        val u = size.width / 24f
        val tick = Path().apply {
            moveTo(5 * u, 12.5f * u)
            lineTo(9.5f * u, 17 * u)
            lineTo(19 * u, 7.5f * u)
        }
        drawPath(tick, color, style = Stroke(width = 3 * u, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

/** A small grey heading inside a track drawer (TIMING, STYLE). */
@Composable
private fun PanelHeading(text: String) {
    Text(text, style = EyebrowStyle.copy(fontSize = 11.sp), color = Muted, modifier = Modifier.padding(start = 4.dp, top = 16.dp, bottom = 6.dp))
}

@Composable
private fun SubtitleTimingControls(value: String, label: String, onEarlier: () -> Unit, onLater: () -> Unit, onReset: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.fillMaxWidth()) { PanelHeading("TIMING") }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            PanelButton("Earlier", onClick = onEarlier, modifier = Modifier.weight(1f))
            Text(
                value,
                style = PanelTextStyle.copy(fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
                color = OnBackground,
                textAlign = TextAlign.Center,
                modifier = Modifier.width(62.dp).semantics { contentDescription = label },
            )
            PanelButton("Later", onClick = onLater, modifier = Modifier.weight(1f))
        }
        PanelButton("Reset", onClick = onReset, color = Soft, modifier = Modifier.width(96.dp))
    }
}

/**
 * Style, under Timing: how the subtitles look. OK on a row moves it to its next option, shown on the
 * subtitles straight away and remembered for every Movie and Episode.
 */
@Composable
private fun SubtitleStyleControls(style: SubtitleStyle, onChange: (SubtitleStyle) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        PanelHeading("STYLE")
        StyleRow("Size", style.size.label) { onChange(style.copy(size = style.size.next())) }
        StyleRow("Colour", style.color.label) { onChange(style.copy(color = style.color.next())) }
        StyleRow("Background", style.background.label) { onChange(style.copy(background = style.background.next())) }
    }
}

@Composable
private fun StyleRow(label: String, value: String, onClick: () -> Unit) {
    PanelRow(
        label,
        onClick = onClick,
        trailing = { Text(value, style = PanelTextStyle.copy(fontSize = 13.sp), color = Muted) },
        modifier = Modifier.semantics { contentDescription = "$label: $value" },
    )
}

/** Puts [style] on the player's subtitles: the viewer's size, colour and background, over the file's own sizes. */
private fun SubtitleView.show(style: SubtitleStyle) {
    setApplyEmbeddedFontSizes(false)
    setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * style.size.scale)
    setStyle(
        when (style.background) {
            SubtitleBackground.Box -> CaptionStyleCompat(
                style.color.argb, 0xCC000000.toInt(), android.graphics.Color.TRANSPARENT,
                CaptionStyleCompat.EDGE_TYPE_NONE, android.graphics.Color.TRANSPARENT, null,
            )
            SubtitleBackground.Shadow -> CaptionStyleCompat(
                style.color.argb, android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT,
                CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, android.graphics.Color.BLACK, null,
            )
        },
    )
}

/**
 * The Series' Episodes beside the picture, which plays on: the Season picker (moving across it picks a
 * Season), then the shown Season's Episodes with the playing one marked. On opening, focus goes to the
 * playing Episode (or the first) as soon as the Episodes are there; picking another Season leaves focus
 * on the Season picker.
 */
@Composable
private fun EpisodesPanel(list: EpisodeList?, onSeason: (Int) -> Unit, onPick: (Episode) -> Unit, onTryAgain: () -> Unit) {
    val episodes = list?.episodes
    val target = episodes?.let { all -> all.firstOrNull { it.id == list.playingId } ?: all.firstOrNull() }
    val targetFocus = remember { FocusRequester() }
    var arrived by remember { mutableStateOf(false) }
    LaunchedEffect(target?.id) {
        if (!arrived && target != null) {
            targetFocus.requestFocusIfShown()
            arrived = true
        }
    }
    val tryAgainFocus = remember { FocusRequester() }
    LaunchedEffect(list?.unreachable) { if (list?.unreachable == true) tryAgainFocus.requestFocusIfShown() }

    val drawerShape = RoundedCornerShape(20.dp)
    Box(
        modifier = Modifier.fillMaxSize().padding(top = 22.dp, bottom = 22.dp, end = 22.dp),
        contentAlignment = Alignment.CenterEnd,
    ) {
        Column(
            modifier = Modifier
                .keepDpadFocusInside()
                .fillMaxHeight()
                .width(580.dp)
                .background(GlassSurfaceDense, drawerShape)
                .border(BorderStroke(1.dp, GlassBorder), drawerShape)
                .padding(top = 26.dp),
        ) {
            Text(
                PlayerMenu.Episodes.title,
                style = MaterialTheme.typography.headlineSmall,
                color = OnBackground,
                modifier = Modifier.padding(start = 32.dp, bottom = 12.dp),
            )
            if (list != null && list.seasons.size > 1) PanelSeasonPicker(list.seasons, list.season, onSeason)
            when {
                list?.unreachable == true -> Column(Modifier.padding(horizontal = 32.dp, vertical = 16.dp)) {
                    Text("Can't load the Episodes: the Server didn't answer.", color = Muted)
                    SecondaryButton(
                        "Try again",
                        onClick = onTryAgain,
                        modifier = Modifier.padding(top = 16.dp).focusRequester(tryAgainFocus),
                    )
                }
                episodes == null -> Column(
                    modifier = Modifier.padding(horizontal = 32.dp, vertical = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    repeat(3) { SkeletonBlock(Modifier.fillMaxWidth().height(PanelThumbnailHeight + 16.dp)) }
                }
                // A new list per Season, so each starts scrolled to the playing (or first) Episode.
                else -> key(list.season) {
                    LazyColumn(
                        state = rememberLazyListState(initialFirstVisibleItemIndex = episodes.indexOf(target).coerceAtLeast(0)),
                        // Room around the Episodes for the focused one to grow without being clipped.
                        contentPadding = PaddingValues(start = 24.dp, end = 24.dp, top = 12.dp, bottom = 32.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(episodes, key = { it.id }) { episode ->
                            PanelEpisode(
                                episode,
                                playing = episode.id == list.playingId,
                                onClick = { onPick(episode) },
                                modifier = if (episode == target) Modifier.focusRequester(targetFocus) else Modifier,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** One tab per Season, as on the Series page; coming up from the Episodes lands on the shown Season's tab. */
@Composable
private fun PanelSeasonPicker(seasons: List<SeasonSummary>, selected: Int, onSelect: (Int) -> Unit) {
    val selectedIndex = seasons.indexOfFirst { it.number == selected }.coerceAtLeast(0)
    val selectedTab = remember { FocusRequester() }
    TabRow(
        selectedTabIndex = selectedIndex,
        modifier = Modifier.padding(horizontal = 24.dp).focusRestorer(selectedTab),
        separator = { Spacer(Modifier.width(6.dp)) },
        indicator = { positions, rowHasFocus ->
            positions.getOrNull(selectedIndex)?.let {
                TabRowDefaults.PillIndicator(
                    currentTabPosition = it,
                    doesTabRowHaveFocus = rowHasFocus,
                    activeColor = Accent,
                    inactiveColor = OnBackground.copy(alpha = 0.16f),
                )
            }
        },
    ) {
        seasons.forEachIndexed { index, season ->
            Tab(
                selected = index == selectedIndex,
                onFocus = { onSelect(season.number) },
                onClick = { onSelect(season.number) },
                colors = TabDefaults.pillIndicatorTabColors(
                    contentColor = Muted,
                    selectedContentColor = OnBackground,
                    focusedContentColor = Background,
                    focusedSelectedContentColor = Background,
                ),
                modifier = if (index == selectedIndex) Modifier.focusRequester(selectedTab) else Modifier,
            ) {
                Text(
                    season.displayName,
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                )
            }
        }
    }
}

/** One Episode in the panel: thumbnail (with ✓ and Watch Progress), number and name, and "Playing" or its running time. */
@Composable
private fun PanelEpisode(episode: Episode, playing: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(12.dp)
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = ClickableSurfaceDefaults.shape(shape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (playing) Accent.copy(alpha = 0.14f) else GlassFill,
            contentColor = OnBackground,
            focusedContainerColor = GlassRaised,
            focusedContentColor = OnBackground,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, if (playing) Accent.copy(alpha = 0.45f) else GlassBorder), shape = shape),
            focusedBorder = FocusBorder,
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
    ) {
        Row(Modifier.padding(8.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(width = PanelThumbnailWidth, height = PanelThumbnailHeight).clip(RoundedCornerShape(6.dp))) {
                EpisodeThumbnail(episode)
                if (episode.watched) WatchedBadge(Modifier.align(Alignment.TopEnd).padding(4.dp))
                episode.progress?.let {
                    WatchProgressBar(it, Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 6.dp, vertical = 5.dp))
                }
            }
            Column {
                Text(
                    if (episode.name != null) "${episode.episode}.  ${episode.name}" else episode.displayName,
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                val detail = if (playing) "▶  Playing" else episode.runtimeMinutes?.takeIf { it > 0 }?.let(::runningTime)
                episode.introNote?.let {
                    Text(it, style = MaterialTheme.typography.labelMedium, color = Muted, modifier = Modifier.padding(top = 4.dp))
                }
                detail?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.labelMedium,
                        color = if (playing) Accent else Muted,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
            }
        }
    }
}

/** The remote's arrow keys, and where each moves focus. */
private val ArrowMoves = mapOf(
    Key.DirectionUp to FocusDirection.Up,
    Key.DirectionDown to FocusDirection.Down,
    Key.DirectionLeft to FocusDirection.Left,
    Key.DirectionRight to FocusDirection.Right,
)

/**
 * Keeps the remote's arrows inside a side panel: past its first or last item (or sideways) focus stays
 * where it is, rather than landing on the player controls behind, from where it can't come back.
 * The panel moves focus itself and keeps every arrow press, because an arrow it let through would
 * reach Android's own focus search, which finds the player's controls. Back still closes the panel,
 * and focus handed to the player in code (as the panel closes) still goes.
 */
@Composable
private fun Modifier.keepDpadFocusInside(): Modifier {
    val focusManager = LocalFocusManager.current
    return onPreviewKeyEvent { event ->
        val direction = ArrowMoves[event.key] ?: return@onPreviewKeyEvent false
        if (event.type == KeyEventType.KeyDown) focusManager.moveFocus(direction)
        true
    }
        .focusProperties { onExit = { if (requestedFocusDirection in ArrowMoves.values) cancelFocusChange() } }
        .focusGroup()
}

/** Panel thumbnails are 16:9. */
private val PanelThumbnailWidth = 160.dp
private val PanelThumbnailHeight = 90.dp

@Composable
private fun PlaybackError(message: String, fileName: String) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.85f))
            .padding(96.dp),
        horizontalAlignment = Alignment.Start,
    ) {
        Text(message, style = MaterialTheme.typography.headlineSmall, color = OnBackground)
        Text(
            "$fileName. Press Back to return.",
            style = MaterialTheme.typography.titleMedium,
            color = Muted,
            modifier = Modifier.padding(top = 16.dp),
        )
    }
}
