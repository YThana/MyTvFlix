package com.mytvflix.tv.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import coil3.request.ImageRequest
import coil3.request.crossfade
import com.mytvflix.tv.server.ContinueWatchingItem
import com.mytvflix.tv.server.Progress
import com.mytvflix.tv.server.TitleSummary

/**
 * A 2:3 poster with the Title's name (and optional muted year underneath). The poster is the
 * Match's poster, or a frame from the video when there is no Match; until it has loaded (or when
 * there is none) the card shows the name on a cinema gradient panel, and the picture fades in.
 */
@Composable
fun PosterCard(
    title: TitleSummary,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    /** The line under the poster. */
    caption: String = title.title,
    /** Optional secondary line under [caption], such as "(2010)". */
    subCaption: String? = title.year?.let { "($it)" },
    /** Watch Progress to show as a bar along the bottom of the poster. */
    progress: Progress? = null,
) {
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(12.dp)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.width(PosterWidth)) {
        Card(
            onClick = onClick,
            modifier = modifier
                .size(width = PosterWidth, height = PosterHeight)
                .onFocusChanged { focused = it.isFocused },
            shape = CardDefaults.shape(shape),
            colors = CardDefaults.colors(containerColor = SurfaceColor, focusedContainerColor = SurfaceColor),
            border = CardDefaults.border(
                border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
                focusedBorder = Border(BorderStroke(2.5.dp, Accent), shape = shape),
            ),
            scale = CardDefaults.scale(focusedScale = 1.07f),
        ) {
            Box(Modifier.fillMaxSize()) {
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
                if (title.watched) WatchedBadge(Modifier.align(Alignment.TopEnd).padding(8.dp))
                progress?.let {
                    WatchProgressBar(it, Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp))
                }
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(
                caption,
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = if (focused) FontWeight.SemiBold else FontWeight.Medium),
                color = if (focused) OnBackground else Soft,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (subCaption != null) {
                Text(
                    subCaption,
                    style = MaterialTheme.typography.labelSmall,
                    color = Muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * Wide 16:9 landscape frosted-glass card for Continue Watching on Home: shows the Episode thumbnail
 * (or Movie poster), bottom gradient overlay with title/episode name, remaining time, and the
 * crimson-to-amber Watch Progress bar along the bottom edge.
 */
@Composable
fun ContinueWatchingCard(
    item: ContinueWatchingItem,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(14.dp)
    val imageUrl = item.episode?.thumbnailUrl ?: item.title.posterUrl
    val heading = item.episode?.let { "S${it.season} · E${it.episode}  ${it.displayName}" } ?: item.title.title
    val subtitle = item.progress?.let(::remainingTimeLabel)
        ?: item.episode?.let { item.title.title }
        ?: item.title.year?.toString()

    Card(
        onClick = onClick,
        modifier = modifier.size(width = ContinueCardWidth, height = ContinueCardHeight),
        shape = CardDefaults.shape(shape),
        colors = CardDefaults.colors(containerColor = SurfaceColor, focusedContainerColor = SurfaceColor),
        border = CardDefaults.border(
            border = Border(BorderStroke(1.dp, GlassBorder), shape = shape),
            focusedBorder = Border(BorderStroke(2.5.dp, Accent), shape = shape),
        ),
        scale = CardDefaults.scale(focusedScale = 1.05f),
    ) {
        Box(Modifier.fillMaxSize()) {
            Box(
                Modifier.fillMaxSize().background(
                    Brush.linearGradient(listOf(RaisedColor, SurfaceColor, Accent.copy(alpha = 0.16f))),
                ),
            )
            if (imageUrl != null) {
                AsyncImage(
                    model = ImageRequest.Builder(LocalPlatformContext.current)
                        .data(imageUrl)
                        .crossfade(250)
                        .build(),
                    contentDescription = heading,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            // Deep charcoal bottom vignette so title, remaining time, and progress bar stay crisp.
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(
                        0f to Color.Transparent,
                        0.42f to Background.copy(alpha = 0.25f),
                        0.76f to Background.copy(alpha = 0.84f),
                        1f to Background.copy(alpha = 0.96f),
                    ),
                ),
            )
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
            ) {
                Text(
                    heading,
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                    color = OnBackground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (subtitle != null) {
                    Spacer(Modifier.height(2.dp))
                    Text(
                        subtitle,
                        style = MaterialTheme.typography.labelMedium,
                        color = Muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                item.progress?.let {
                    Spacer(Modifier.height(8.dp))
                    WatchProgressBar(it, Modifier.fillMaxWidth(), height = 4.dp)
                }
            }
        }
    }
}

/** Posters are 2:3, sized cleanly next to the left nav rail. */
val PosterWidth = 124.dp
val PosterHeight = 186.dp

/** Landscape 16:9 Continue Watching cards. */
val ContinueCardWidth = 244.dp
val ContinueCardHeight = 138.dp
