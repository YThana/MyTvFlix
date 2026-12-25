package com.mytvflix.tv.update

import android.content.ActivityNotFoundException
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.mytvflix.tv.ui.Accent
import com.mytvflix.tv.ui.Crimson
import com.mytvflix.tv.ui.GlassSurfaceDense
import com.mytvflix.tv.ui.OnBackground
import com.mytvflix.tv.ui.PrimaryButton
import com.mytvflix.tv.ui.SecondaryButton
import com.mytvflix.tv.ui.Soft
import com.mytvflix.tv.ui.requestFocusIfShown
import androidx.compose.ui.graphics.Brush

/** What the update banner's buttons do. */
class UpdateActions(
    val onStartUpdate: () -> Unit,
    val onOpenSettings: () -> Unit,
    val onCancel: () -> Unit,
)

/** Returns a callback that opens Android's "Install unknown apps" setting for this TV App. */
@Composable
fun rememberInstallSettingsOpener(
    onPermissionReturned: () -> Unit,
    onSettingsUnavailable: () -> Unit,
): () -> Unit {
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        onPermissionReturned()
    }
    return {
        val launched = unknownSourcesIntents(context.packageName).any { intent ->
            try {
                launcher.launch(intent)
                true
            } catch (_: ActivityNotFoundException) {
                false
            }
        }
        if (!launched) onSettingsUnavailable()
    }
}

/**
 * Shown while this TV App and the Server have different versions, or while the TV App is updating
 * itself. Used on Home and on the Settings screen.
 */
@Composable
fun UpdateBanner(
    updateState: TvAppUpdateState,
    actions: UpdateActions,
    modifier: Modifier = Modifier,
    updateButtonModifier: Modifier = Modifier,
) {
    when (updateState) {
        TvAppUpdateState.UpToDate -> return
        is TvAppUpdateState.ServerOutOfDate -> {
            Text(
                updateState.message,
                style = MaterialTheme.typography.bodyMedium,
                color = Accent,
                modifier = modifier,
            )
            return
        }
        else -> Unit
    }

    val shape = RoundedCornerShape(16.dp)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        modifier = modifier
            .fillMaxWidth()
            .background(GlassSurfaceDense, shape)
            .border(BorderStroke(1.2.dp, Accent.copy(alpha = 0.55f)), shape)
            .padding(horizontal = 22.dp, vertical = 14.dp),
    ) {
        when (updateState) {
            is TvAppUpdateState.Available -> {
                Column(Modifier.weight(1f)) {
                    Text(
                        "TV App ${updateState.version} is ready",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = OnBackground,
                    )
                    Text(
                        "Updates right here from your Server, keeping your settings.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Soft,
                    )
                }
                PrimaryButton(onClick = actions.onStartUpdate, modifier = updateButtonModifier) {
                    Text("Update", style = MaterialTheme.typography.titleSmall)
                }
            }

            is TvAppUpdateState.NeedsPermission -> {
                val openSettingsFocus = remember { FocusRequester() }
                LaunchedEffect(updateState.stillOff) { openSettingsFocus.requestFocusIfShown() }
                Column(Modifier.weight(1f)) {
                    Text(
                        if (updateState.stillOff) "\"Install unknown apps\" is still off for MyTvFlix"
                        else "Allow MyTvFlix to install updates once",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = Accent,
                    )
                    Text(
                        "Turn on \"Install unknown apps\" for MyTvFlix in TV Settings, then press Back.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Soft,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    PrimaryButton(onClick = actions.onOpenSettings, modifier = Modifier.focusRequester(openSettingsFocus)) {
                        Text("Open TV Settings", style = MaterialTheme.typography.titleSmall)
                    }
                    SecondaryButton("Cancel", onClick = actions.onCancel)
                }
            }

            is TvAppUpdateState.Downloading -> {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val percent = updateState.progress?.let { "  ${(it * 100).toInt()}%" }.orEmpty()
                    Text(
                        "Downloading TV App ${updateState.version}…$percent",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = OnBackground,
                    )
                    val progress = updateState.progress
                    if (progress != null) {
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(4.dp)
                                .background(OnBackground.copy(alpha = 0.2f), RoundedCornerShape(2.dp)),
                        ) {
                            Box(
                                Modifier
                                    .fillMaxWidth(progress)
                                    .fillMaxHeight()
                                    .background(Brush.horizontalGradient(listOf(Crimson, Accent)), RoundedCornerShape(2.dp)),
                            )
                        }
                    }
                }
            }

            is TvAppUpdateState.Installing -> {
                Text(
                    "Installing TV App ${updateState.version}…",
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                    color = OnBackground,
                    modifier = Modifier.weight(1f),
                )
            }

            is TvAppUpdateState.Failed -> {
                val retryFocus = remember { FocusRequester() }
                LaunchedEffect(updateState.message) { retryFocus.requestFocusIfShown() }
                Column(Modifier.weight(1f)) {
                    Text(
                        "Couldn't update to TV App ${updateState.version}",
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = Accent,
                    )
                    Text(
                        updateState.message,
                        style = MaterialTheme.typography.bodySmall,
                        color = Soft,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    PrimaryButton(onClick = actions.onStartUpdate, modifier = Modifier.focusRequester(retryFocus)) {
                        Text("Try again", style = MaterialTheme.typography.titleSmall)
                    }
                    SecondaryButton("Dismiss", onClick = actions.onCancel)
                }
            }

            TvAppUpdateState.UpToDate, is TvAppUpdateState.ServerOutOfDate -> Unit
        }
    }
}
