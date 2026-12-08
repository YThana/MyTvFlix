package com.mytvflix.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import coil3.request.ImageRequest
import coil3.request.crossfade
import com.mytvflix.tv.server.Progress
import com.mytvflix.tv.server.TitleSummary

/**
 * A 2:3 poster with the Title's name underneath. The poster is the Match's poster, or a frame from
 * the video when there is no Match; until it has loaded (or when there is none) the card shows the
 * name on a tinted panel, and the picture fades in over it.
 */
@Composable
fun PosterCard(
    title: TitleSummary,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    /** The line under the poster (Continue Watching names the Episode here). */
    caption: String = title.displayName,
    /** Watch Progress to show as a bar along the bottom of the poster (Continue Watching). */
    progress: Progress? = null,
) {
    var focused by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.width(PosterWidth)) {
        Card(
            onClick = onClick,
            modifier = modifier
                .size(width = PosterWidth, height = PosterHeight)
                .onFocusChanged { focused = it.isFocused },
            shape = CardDefaults.shape(RoundedCornerShape(12.dp)),
            colors = CardDefaults.colors(containerColor = SurfaceColor, focusedContainerColor = SurfaceColor),
            border = CardDefaults.border(focusedBorder = FocusBorder),
            scale = CardDefaults.scale(focusedScale = 1.08f),
        ) {
            Box(Modifier.fillMaxSize()) {
                // Shown until the poster has loaded, and for good when there is none.
                Box(
                    Modifier.fillMaxSize().background(
                        Brush.verticalGradient(listOf(SurfaceColor, Accent.copy(alpha = 0.18f))),
                    ),
                ) {
                    Text(
                        title.displayName,
                        style = MaterialTheme.typography.titleSmall,
                        color = OnBackground,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.align(Alignment.BottomStart).padding(12.dp),
                    )
                }
                if (title.posterUrl != null) {
                    AsyncImage(
                        model = ImageRequest.Builder(LocalPlatformContext.current)
                            .data(title.posterUrl)
                            .crossfade(250)
                            .build(),
                        contentDescription = title.displayName,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
                // A Watched Movie, or a Series whose every Episode is Watched.
                if (title.watched) WatchedBadge(Modifier.align(Alignment.TopEnd).padding(8.dp))
                progress?.let {
                    WatchProgressBar(it, Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp))
                }
            }
        }
        Text(
            caption,
            style = MaterialTheme.typography.bodySmall.copy(fontWeight = if (focused) FontWeight.SemiBold else FontWeight.Normal),
            color = if (focused) OnBackground else Muted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Posters are 2:3, sized so about six and a half fit across the screen and the next row peeks in below. */
val PosterWidth = 124.dp
val PosterHeight = 186.dp
