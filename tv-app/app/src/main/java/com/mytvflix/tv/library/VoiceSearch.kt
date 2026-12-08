package com.mytvflix.tv.library

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat

/** What voice search is doing, for the Search screen to show in its search box. */
sealed interface VoiceState {
    data object Idle : VoiceState

    /** Listening: [heard] is what has been recognised so far, shown as the viewer speaks. */
    data class Listening(val heard: String) : VoiceState

    /** It stopped without words; [message] says why, until the viewer tries again or types. */
    data class Missed(val message: String) : VoiceState
}

/**
 * Voice search on the Search screen. The TV App listens itself, through the TV's speech recognizer and
 * the remote's microphone, and shows the words as they come. (Google TV's voice-input screen was tried
 * first: it kept the words in its own box rather than handing them back.) The first time, Android asks
 * the viewer to allow the microphone.
 */
@Stable
class VoiceSearch internal constructor(val available: Boolean) {
    var state: VoiceState by mutableStateOf(VoiceState.Idle)
        internal set

    internal var onToggle: () -> Unit = {}

    /** Starts listening, or stops if already listening. */
    fun toggle() = onToggle()

    /** Takes away a "didn't catch that" message (the viewer has typed instead). */
    fun clearMessage() {
        if (state is VoiceState.Missed) state = VoiceState.Idle
    }
}

/** Voice search for as long as the Search screen shows; what the viewer said goes to [onSpoke]. */
@Composable
fun rememberVoiceSearch(onSpoke: (String) -> Unit): VoiceSearch {
    val context = LocalContext.current
    val spoke by rememberUpdatedState(onSpoke)
    val recognizer = remember {
        if (SpeechRecognizer.isRecognitionAvailable(context)) SpeechRecognizer.createSpeechRecognizer(context) else null
    }
    val voice = remember { VoiceSearch(available = recognizer != null) }
    DisposableEffect(recognizer) { onDispose { recognizer?.destroy() } }

    fun listen() {
        val r = recognizer ?: return
        r.setRecognitionListener(object : RecognitionListener {
            override fun onPartialResults(partialResults: Bundle?) {
                val heard = partialResults.firstResult() ?: return
                if (voice.state is VoiceState.Listening) voice.state = VoiceState.Listening(heard)
            }

            override fun onResults(results: Bundle?) {
                if (voice.state !is VoiceState.Listening) return
                val text = results.firstResult()
                if (text.isNullOrBlank()) {
                    voice.state = VoiceState.Missed(NOT_CAUGHT)
                } else {
                    voice.state = VoiceState.Idle
                    spoke(text)
                }
            }

            override fun onError(error: Int) {
                // Stopping it ourselves (the microphone key again) is not a failure.
                if (voice.state !is VoiceState.Listening) return
                voice.state = VoiceState.Missed(
                    when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> NOT_CAUGHT
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> MICROPHONE_NOT_ALLOWED
                        else -> "Voice search didn't work. Try again"
                    },
                )
            }

            override fun onReadyForSpeech(params: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onRmsChanged(rmsdB: Float) = Unit
            override fun onBufferReceived(buffer: ByteArray?) = Unit
            override fun onEndOfSpeech() = Unit
            override fun onEvent(eventType: Int, params: Bundle?) = Unit
        })
        voice.state = VoiceState.Listening("")
        r.startListening(
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName),
        )
    }

    val askForMicrophone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        if (allowed) listen() else voice.state = VoiceState.Missed(MICROPHONE_NOT_ALLOWED)
    }

    voice.onToggle = {
        when {
            voice.state is VoiceState.Listening -> {
                voice.state = VoiceState.Idle
                recognizer?.cancel()
            }
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED -> listen()
            else -> askForMicrophone.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    return voice
}

private fun Bundle?.firstResult(): String? =
    this?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()?.takeIf { it.isNotEmpty() }

private const val NOT_CAUGHT = "Didn't catch that. Try again"
private const val MICROPHONE_NOT_ALLOWED = "Allow the microphone to search by voice"
