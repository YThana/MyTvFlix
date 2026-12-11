// Watch Progress and Watched: the Server-side rules, in one place (Continue Watching builds on them).
//
// - One household, no profiles: each Movie or Episode has at most one Watch Progress.
// - Passing 90% of the duration (or reaching an Episode's Credits, when known) marks it Watched
//   and clears its Watch Progress. Playing a Watched one again keeps it Watched and gives it new
//   Watch Progress.
// - It belongs to the Movie or Episode id (see identity.ts), never a Version or a file path,
//   so renaming or moving the file keeps it. When a file's Movie or Episode gets a new id
//   (its Title got a Match), the Library Store's rescan moves the Watch Progress along.
// - Saved rows carry `updatedAt`, so Continue Watching can show the latest first.
//
// Continue Watching:
// - first, unfinished Movies and Episodes, most recently watched first. A Series shows only its
//   most recently watched unfinished Episode;
// - then "next Episode" entries: for each Series with no unfinished Episode, the next unwatched
//   Episode (by Season and Episode order, across Seasons) after its most recently Watched one,
//   ordered by when that Episode became Watched, most recent first. None when there is no
//   unwatched Episode after it.
// - Each Series appears at most once: an unfinished Episode always beats its Series' next Episode.
//
// Next Episode (what plays when an Episode ends): the following Episode in Season and Episode
// order; after the last Episode of a Season, the first of the next Season; after the last one, none.
import type { EpisodeRow, LibraryStore, TitleRow, WatchableKind, WatchProgressRow } from "./library-store.js";

/** Played this far (of the duration), a Movie or Episode is Watched and its Watch Progress is cleared. */
export const WATCHED_AT = 0.9;

export type { WatchableKind };

/** How far in (seconds) and of how long; null when there is no unfinished Watch Progress. */
export type Progress = { positionSeconds: number; durationSeconds: number } | null;

/** What the TV App is shown for a Movie or Episode. */
export type WatchState = { watched: boolean; progress: Progress };

/** One entry of Continue Watching: a Movie to resume, or an Episode of a Series to resume or start. */
export type ContinueWatchingEntry =
  | { kind: "movie"; movie: TitleRow; progress: Progress }
  | { kind: "episode"; series: TitleRow; episode: EpisodeRow; progress: Progress };

export class WatchProgress {
  private readonly store: LibraryStore;

  constructor(store: LibraryStore) {
    this.store = store;
  }

  /** The Watch Progress and Watched state of a Movie or Episode. */
  of(itemId: string): WatchState {
    return toState(this.store.watchProgress(itemId));
  }

  /** Whether a Movie or Episode is Watched. */
  isWatched(itemId: string): boolean {
    return this.store.watchProgress(itemId)?.watched ?? false;
  }

  /** A Watched Movie, or a Series whose every Episode in the Library is Watched. */
  isTitleWatched(title: TitleRow): boolean {
    if (title.kind === "movie") return this.isWatched(title.id);
    const episodes = this.store.episodeIdsOfSeries(title.id);
    return episodes.length > 0 && episodes.every((id) => this.isWatched(id));
  }

  /** The TV App reports how far into a Movie or Episode playback is. */
  report(kind: WatchableKind, itemId: string, positionSeconds: number, durationSeconds: number, now = Date.now()): WatchState {
    // A later report always counts as more recent, even within the same millisecond.
    const latest = this.store.latestWatchProgressUpdate();
    if (latest !== undefined && now <= latest) now = latest + 1;
    const before = this.store.watchProgress(itemId);
    const creditsStart = kind === "episode" ? this.creditsStartOf(itemId) : undefined;
    const finished =
      positionSeconds >= durationSeconds * WATCHED_AT ||
      (creditsStart !== undefined && creditsStart > 0 && positionSeconds >= creditsStart);
    const row: WatchProgressRow = {
      itemId,
      kind,
      positionSeconds: finished ? null : positionSeconds,
      durationSeconds: finished ? null : durationSeconds,
      watched: finished || (before?.watched ?? false),
      updatedAt: now,
    };
    this.store.saveWatchProgress(row);
    return toState(row);
  }

  /** Continue Watching (see the rules at the top of this file). */
  continueWatching(limit: number): ContinueWatchingEntry[] {
    const unfinished: ContinueWatchingEntry[] = [];
    const next: ContinueWatchingEntry[] = [];
    const seriesUnfinished = new Set<string>();
    const seriesWatched = new Set<string>();
    // Most recently updated first, so the first row seen of each Series is its latest.
    for (const row of this.store.allWatchProgress()) {
      const progress = toState(row).progress;
      if (row.kind === "movie") {
        const movie = this.store.title(row.itemId);
        if (movie?.kind === "movie" && progress) unfinished.push({ kind: "movie", movie, progress });
        continue;
      }
      const played = this.store.episode(row.itemId);
      const series = played && this.store.title(played.seriesId);
      if (!played || !series) continue;
      if (progress && !seriesUnfinished.has(series.id)) {
        seriesUnfinished.add(series.id);
        unfinished.push({ kind: "episode", series, episode: played, progress });
      } else if (!progress && row.watched && !seriesWatched.has(series.id)) {
        seriesWatched.add(series.id);
        const episode = this.nextUnwatchedEpisode(played);
        if (episode) next.push({ kind: "episode", series, episode, progress: null });
      }
    }
    const nextOfOthers = next.filter((entry) => entry.kind === "episode" && !seriesUnfinished.has(entry.series.id));
    return [...unfinished, ...nextOfOthers].slice(0, limit);
  }

  /** The Episode that follows, in Season and Episode order across Seasons; undefined after the last one. */
  nextEpisode(episode: EpisodeRow): EpisodeRow | undefined {
    return this.episodesAfter(episode)[0];
  }

  private nextUnwatchedEpisode(episode: EpisodeRow): EpisodeRow | undefined {
    return this.episodesAfter(episode).find((e) => !this.isWatched(e.id));
  }

  private episodesAfter(episode: EpisodeRow): EpisodeRow[] {
    const ids = this.store.episodeIdsOfSeries(episode.seriesId);
    return ids
      .slice(ids.indexOf(episode.id) + 1)
      .map((id) => this.store.episode(id))
      .filter((e): e is EpisodeRow => e !== undefined);
  }

  /** Where the Episode's Credits start (of its playing Version, or any Version that has them), if known. */
  private creditsStartOf(episodeId: string): number | undefined {
    for (const version of this.store.versionsOf("episode", episodeId)) {
      const credits = this.store.credits(version);
      if (credits) return credits.startSeconds;
    }
    return undefined;
  }
}

function toState(row: WatchProgressRow | undefined): WatchState {
  const progress =
    row && row.positionSeconds !== null && row.durationSeconds !== null
      ? { positionSeconds: row.positionSeconds, durationSeconds: row.durationSeconds }
      : null;
  return { watched: row?.watched ?? false, progress };
}
