@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package com.mytvflix.tv.player

import android.annotation.SuppressLint
import android.content.Context
import android.view.KeyEvent
import android.widget.FrameLayout
import androidx.media3.ui.DefaultTimeBar
import androidx.media3.ui.PlayerView

/**
 * Puts Left and Right on the remote onto the timeline, like YouTube on a TV. A press moves 10 s;
 * holding scrubs faster the longer it is held ([seekStepMs]). Playback jumps to the new spot as soon
 * as the key is let go. With the controls hidden, Left or Right brings
 * them up with the timeline focused and already moves it, so a single press skips 10 s.
 *
 * Media3's own timeline moves a twentieth of the video per press (about 10 minutes in a long Movie)
 * however long the key is held; this sets how far each press or key repeat moves it instead.
 */
@SuppressLint("ViewConstructor")
class SeekKeysLayout(context: Context, private val playerView: PlayerView) : FrameLayout(context) {
    private val timeBar: DefaultTimeBar = playerView.findViewById(androidx.media3.ui.R.id.exo_progress)
    private var lastKeyTime = 0L

    /**
     * Called when OK is pressed with the controls hidden (where it would otherwise bring them up);
     * returns true when it has used the press, as Skip intro does.
     */
    var onOkWithControlsHidden: (() -> Boolean)? = null
    /** The OK press being held was used by [onOkWithControlsHidden]: its release is swallowed too. */
    private var okUsed = false

    init {
        addView(playerView)
        timeBar.setKeyTimeIncrement(SKIP_MS)
        timeBar.setOnKeyListener { _, keyCode, event ->
            if (isLeftOrRight(keyCode) && event.action == KeyEvent.ACTION_DOWN) {
                val step = seekStepMs(event.repeatCount, event.eventTime - event.downTime, event.eventTime - lastKeyTime)
                timeBar.setKeyTimeIncrement(step.coerceAtLeast(1))
                lastKeyTime = event.eventTime
            }
            if (isLeftOrRight(keyCode) && event.action == KeyEvent.ACTION_UP) {
                // Let go: jump there now. OK on a scrubbing timeline is how it ends the scrub straight away.
                timeBar.onKeyDown(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER))
            }
            false // The timeline itself moves by that much.
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (isOk(event.keyCode)) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && !playerView.isControllerFullyVisible &&
                onOkWithControlsHidden?.invoke() == true
            ) {
                okUsed = true
                return true
            }
            if (okUsed) {
                if (event.action == KeyEvent.ACTION_UP) okUsed = false
                return true
            }
        }
        // Straight to the timeline: PlayerView would swallow keys while the controls fade in,
        // including the key release that makes the timeline jump.
        if (isLeftOrRight(event.keyCode) && timeBar.isEnabled && (timeBar.isFocused || !playerView.isControllerFullyVisible)) {
            playerView.showController()
            timeBar.requestFocus()
            return timeBar.dispatchKeyEvent(event)
        }
        return super.dispatchKeyEvent(event)
    }

    private fun isOk(keyCode: Int) =
        keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER

    private fun isLeftOrRight(keyCode: Int) =
        keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT
}
