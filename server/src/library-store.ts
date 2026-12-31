// Library Store: the embedded database (node:sqlite), library.db in the Server's
// per-user data folder (see server-id.ts for its default location). Holds Titles (Movies and Series), Seasons, Episodes and the
// Versions (files) attached to them.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { bestFirst } from "./best-version.js";
import type { EpisodeMatch, SeasonMatch, TitleMatch } from "./catalogue.js";
import type { SidecarSubtitle } from "./media-folder.js";
import type { AudioTrack, ProbeResult, SubtitleTrack } from "./probe.js";

export type TitleKind = "movie" | "series";

export type TitleRow = {
  id: string;
  kind: TitleKind;
  title: string;
  year: number | null;
  addedAt: number;
  /** The catalogue id of the Title's Match, or null when it has none. */
  catalogueId: string | null;
};

/** A Movie's or Series' Match as saved: Artwork is kept as catalogue refs. */
export type MatchRow = TitleMatch & { kind: TitleKind };

export type ArtworkRow = { id: string; source: string; file: string; contentType: string };

export type VersionRow = {
  id: string;
  /** Path inside the Media Folder, with "/" separators. */
  path: string;
  absolutePath: string;
  fileName: string;
  size: number;
  modifiedAt: number;
  movieId: string | null;
  episodeId: string | null;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  audioTracks: AudioTrack[];
  subtitleTracks: SubtitleTrack[];
  /** `.srt` files next to the video with the same base name. */
  sidecarSubtitles: SidecarSubtitle[];
};

/** How an Intro was found: from a chapter named Intro in the file, or by its sound being shared with other Episodes. */
export type IntroSource = "chapters" | "audio";

/** Where the Intro (opening titles) of an Episode Version is, in seconds into the file. */
export type Intro = { startSeconds: number; endSeconds: number; source: IntroSource };

/** Where the Credits of an Episode Version are, in seconds into the file, and whether a Post-credits scene follows. */
export type Credits = { startSeconds: number; endSeconds: number; postCreditsScene: boolean; source: IntroSource };

export type EpisodeRow = { id: string; seriesId: string; season: number; episode: number };

/** What can be played and has Watch Progress: a Movie or an Episode. */
export type WatchableKind = "movie" | "episode";

/** A Movie's or Episode's Watch Progress as saved; both positions are null when it has none. */
export type WatchProgressRow = {
  itemId: string;
  kind: WatchableKind;
  positionSeconds: number | null;
  durationSeconds: number | null;
  watched: boolean;
  updatedAt: number;
};

/** One file as the Library Scanner found it, with the Title and Episode it belongs to. */
export type ScannedVersion = Omit<VersionRow, "movieId" | "episodeId" | keyof ProbeResult> & {
  probe: ProbeResult | undefined;
  title: {
    id: string;
    key: string;
    kind: TitleKind;
    title: string;
    year: number | undefined;
    catalogueId: string | undefined;
  };
  episode?: { id: string; key: string; season: number; episode: number };
};

/** Versions: one row per video file, in any Media Folder (`path` is relative to its Media Folder). */
const VERSIONS_TABLE = `CREATE TABLE IF NOT EXISTS {name} (
  id               TEXT PRIMARY KEY,
  path             TEXT NOT NULL,
  absolute_path    TEXT NOT NULL UNIQUE,
  file_name        TEXT NOT NULL,
  size             INTEGER NOT NULL,
  modified_at      INTEGER NOT NULL,
  movie_id         TEXT REFERENCES titles(id) ON DELETE CASCADE,
  episode_id       TEXT REFERENCES episodes(id) ON DELETE CASCADE,
  probed           INTEGER NOT NULL,
  duration_seconds REAL,
  width            INTEGER,
  height           INTEGER,
  audio_tracks     TEXT NOT NULL,
  subtitle_tracks  TEXT NOT NULL,
  CHECK ((movie_id IS NULL) <> (episode_id IS NULL))
);`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS titles (
  id        TEXT PRIMARY KEY,
  identity  TEXT NOT NULL UNIQUE,
  kind      TEXT NOT NULL CHECK (kind IN ('movie', 'series')),
  title     TEXT NOT NULL,
  sort_key  TEXT NOT NULL,
  year      INTEGER,
  added_at  INTEGER NOT NULL,
  catalogue_id TEXT
);
CREATE TABLE IF NOT EXISTS seasons (
  series_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  number    INTEGER NOT NULL,
  PRIMARY KEY (series_id, number)
);
CREATE TABLE IF NOT EXISTS episodes (
  id        TEXT PRIMARY KEY,
  identity  TEXT NOT NULL UNIQUE,
  series_id TEXT NOT NULL,
  season    INTEGER NOT NULL,
  episode   INTEGER NOT NULL,
  added_at  INTEGER NOT NULL,
  FOREIGN KEY (series_id, season) REFERENCES seasons(series_id, number) ON DELETE CASCADE
);
${VERSIONS_TABLE.replace("{name}", "versions")}
CREATE TABLE IF NOT EXISTS sidecar_subtitles (
  version_id    TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  number        INTEGER NOT NULL,
  file_name     TEXT NOT NULL,
  absolute_path TEXT NOT NULL,
  language      TEXT,
  PRIMARY KEY (version_id, number)
);
CREATE INDEX IF NOT EXISTS versions_movie ON versions(movie_id);
CREATE INDEX IF NOT EXISTS versions_episode ON versions(episode_id);
CREATE INDEX IF NOT EXISTS episodes_series ON episodes(series_id, season, episode);

-- Matches: what the online catalogue said, kept so that browsing (and the next
-- start) never needs the internet. A lookup with no catalogue_id found no Match.
-- name_identity is the Title's name identity, plus "|" and the languages looked for, if any.
CREATE TABLE IF NOT EXISTS match_lookups (
  name_identity TEXT PRIMARY KEY,
  catalogue_id  TEXT,
  checked_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS matches (
  catalogue_id    TEXT PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('movie', 'series')),
  title           TEXT NOT NULL,
  description     TEXT,
  year            INTEGER,
  rating          REAL,
  runtime_minutes INTEGER,
  genres          TEXT NOT NULL,
  poster          TEXT,
  background      TEXT,
  fetched_at      INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS season_matches (
  catalogue_id TEXT NOT NULL,
  number       INTEGER NOT NULL,
  name         TEXT,
  description  TEXT,
  poster       TEXT,
  PRIMARY KEY (catalogue_id, number)
);
CREATE TABLE IF NOT EXISTS episode_matches (
  catalogue_id    TEXT NOT NULL,
  season          INTEGER NOT NULL,
  episode         INTEGER NOT NULL,
  name            TEXT,
  description     TEXT,
  runtime_minutes INTEGER,
  thumbnail       TEXT,
  PRIMARY KEY (catalogue_id, season, episode)
);
-- Settings made on the settings page (or given at start-up).
CREATE TABLE IF NOT EXISTS media_folders (
  path     TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  name  TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Watch Progress and Watched, by Movie or Episode id (never a file), for the one household.
-- Not tied to the Library tables: it outlives a file that is briefly gone (moved, drive unplugged).
-- position_seconds is null when there is no unfinished Watch Progress.
CREATE TABLE IF NOT EXISTS watch_progress (
  item_id          TEXT PRIMARY KEY,
  kind             TEXT NOT NULL CHECK (kind IN ('movie', 'episode')),
  position_seconds REAL,
  duration_seconds REAL,
  watched          INTEGER NOT NULL DEFAULT 0,
  updated_at       INTEGER NOT NULL
);
-- Subtitle timing set on the TV for a Version (by its id, from the file's absolute path):
-- the TV App shows that file's subtitles offset_ms later (or earlier, when negative).
-- Not tied to the Library tables, like Watch Progress: a file briefly gone keeps it.
-- TVs allowed to watch while "Only approved TVs" is on (see approved-tvs.ts). Only the SHA-256
-- of each TV's token is kept. Times are milliseconds since 1970. kind is 'browser' for a phone's or
-- tablet's browser allowed to use the Web App, which always needs it.
CREATE TABLE IF NOT EXISTS approved_tvs (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  app_version TEXT,
  token_hash  TEXT NOT NULL UNIQUE,
  approved_at INTEGER NOT NULL,
  last_seen   INTEGER,
  kind        TEXT NOT NULL DEFAULT 'tv'
);
-- Where each Episode Version's Intro is (see intros.ts), for the file as it was when checked:
-- a check of a file that has changed since doesn't count. start_seconds and end_seconds are
-- NULL when the file was checked and has no Intro that could be found.
CREATE TABLE IF NOT EXISTS intros (
  version_id    TEXT PRIMARY KEY,
  size          INTEGER NOT NULL,
  modified_at   INTEGER NOT NULL,
  start_seconds REAL,
  end_seconds   REAL,
  source        TEXT NOT NULL CHECK (source IN ('chapters', 'audio'))
);
-- Where each Episode Version's Credits are (see intros.ts), for the file as it was when checked.
-- start_seconds and end_seconds are NULL when checked and no Credits could be found.
CREATE TABLE IF NOT EXISTS credits (
  version_id         TEXT PRIMARY KEY,
  size               INTEGER NOT NULL,
  modified_at        INTEGER NOT NULL,
  start_seconds      REAL,
  end_seconds        REAL,
  post_credits_scene INTEGER NOT NULL DEFAULT 0,
  source             TEXT NOT NULL CHECK (source IN ('chapters', 'audio'))
);
CREATE TABLE IF NOT EXISTS subtitle_timing (
  version_id TEXT PRIMARY KEY,
  offset_ms  INTEGER NOT NULL
);
-- When each Title and Episode (by identity key) first came into the Library. Kept after it
-- leaves, so a file that is renamed or moved (even across two scans, or to a name that is
-- matched again) brings its Title back with its old date added, not as Recently Added.
CREATE TABLE IF NOT EXISTS date_added (
  identity TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL
);
-- Artwork images saved in the Server's artwork folder. source is "catalogue:<ref>"
-- for downloaded Artwork, "frame:<title id>" for a frame grabbed from a Title's video, or
-- "frame:episode:<episode id>" for a frame grabbed from an Episode's video.
CREATE TABLE IF NOT EXISTS artwork (
  id           TEXT PRIMARY KEY,
  source       TEXT NOT NULL UNIQUE,
  file         TEXT NOT NULL,
  content_type TEXT NOT NULL
);
`;

export type BrowseSort = "title" | "added";

export type BrowseQuery = { sort?: BrowseSort; genre?: string; offset: number; limit: number };

/**
 * Titles with when they were added: a Series counts as added when its newest Episode was.
 * `newest_file` orders Titles added in the same scan, newest file first.
 */
const TITLES_WITH_ADDED = `
  SELECT t.id, t.kind, t.title, t.year, t.catalogue_id,
         CASE WHEN t.kind = 'movie' THEN t.added_at
              ELSE (SELECT MAX(e.added_at) FROM episodes e WHERE e.series_id = t.id) END AS added_at,
         (SELECT MAX(v.modified_at) FROM versions v LEFT JOIN episodes e ON e.id = v.episode_id
          WHERE v.movie_id = t.id OR e.series_id = t.id) AS newest_file
  FROM titles t`;

/**
 * Whether the catalogue was asked about the unmatched Title `t`, with any languages, and had no
 * Match. ("}" is the character after "|", so the range is every key that starts with "<identity>|".)
 */
const HAD_NO_MATCH = `EXISTS (
  SELECT 1 FROM match_lookups l WHERE l.catalogue_id IS NULL
    AND (l.name_identity = t.identity OR (l.name_identity > t.identity || '|' AND l.name_identity < t.identity || '}')))`;

export class LibraryStore {
  private readonly db: DatabaseSync;

  constructor(dataFolder: string) {
    mkdirSync(dataFolder, { recursive: true });
    this.db = new DatabaseSync(join(dataFolder, "library.db"));
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;");
    this.db.function("search_text", { deterministic: true }, (text) => searchText(String(text)));
    this.allowSeveralMediaFolders();
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);
    // Library databases made before Matches existed.
    const titleColumns = this.db.prepare("PRAGMA table_info(titles)").all() as { name: string }[];
    if (!titleColumns.some((c) => c.name === "catalogue_id")) {
      this.db.exec("ALTER TABLE titles ADD COLUMN catalogue_id TEXT");
    }
    // Library databases made before the Web App: every device approved so far is a TV.
    const approvedColumns = this.db.prepare("PRAGMA table_info(approved_tvs)").all() as { name: string }[];
    if (!approvedColumns.some((c) => c.name === "kind")) {
      this.db.exec("ALTER TABLE approved_tvs ADD COLUMN kind TEXT NOT NULL DEFAULT 'tv'");
    }
    // Library databases made before dates added were remembered.
    this.db.exec(`
      INSERT OR IGNORE INTO date_added (identity, added_at) SELECT identity, added_at FROM titles;
      INSERT OR IGNORE INTO date_added (identity, added_at) SELECT identity, added_at FROM episodes;
    `);
  }

  close(): void {
    this.db.close();
  }

  /**
   * Library databases made when there was only one Media Folder kept a Version's
   * relative path unique; with several Media Folders the absolute path is. Rebuilds
   * the table (with foreign keys off, so nothing cascades) and keeps its rows.
   */
  private allowSeveralMediaFolders(): void {
    const table = this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'versions'").get() as
      | { sql: string }
      | undefined;
    if (!table || !/^\s*path\s+TEXT NOT NULL UNIQUE/m.test(table.sql)) return;
    this.transaction(() => {
      this.db.exec(VERSIONS_TABLE.replace("{name}", "versions_new"));
      this.db.exec("INSERT INTO versions_new SELECT * FROM versions");
      this.db.exec("DROP TABLE versions");
      this.db.exec("ALTER TABLE versions_new RENAME TO versions");
    });
  }

  // ---- Settings ----

  /** The Media Folders, in the order they were added. */
  mediaFolders(): string[] {
    const rows = this.db.prepare("SELECT path FROM media_folders ORDER BY added_at, path").all() as { path: string }[];
    return rows.map((r) => r.path);
  }

  addMediaFolder(path: string, now = Date.now()): void {
    this.db.prepare("INSERT OR IGNORE INTO media_folders (path, added_at) VALUES (?, ?)").run(path, now);
  }

  /** Returns false when it was not a Media Folder. */
  removeMediaFolder(path: string): boolean {
    return this.db.prepare("DELETE FROM media_folders WHERE path = ?").run(path).changes > 0;
  }

  setting(name: string): string | undefined {
    const row = this.db.prepare("SELECT value FROM settings WHERE name = ?").get(name) as { value: string } | undefined;
    return row?.value;
  }

  /** Saves a setting, or removes it when the value is undefined. */
  saveSetting(name: string, value: string | undefined): void {
    if (value === undefined) this.db.prepare("DELETE FROM settings WHERE name = ?").run(name);
    else this.db.prepare("INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)").run(name, value);
  }

  // ---- Approved TVs ----

  approvedTvs(): ApprovedTvRow[] {
    const rows = this.db.prepare("SELECT * FROM approved_tvs ORDER BY approved_at, id").all() as ApprovedTvDbRow[];
    return rows.map(approvedTvOf);
  }

  approvedTvByTokenHash(tokenHash: string): ApprovedTvRow | undefined {
    const row = this.db.prepare("SELECT * FROM approved_tvs WHERE token_hash = ?").get(tokenHash) as ApprovedTvDbRow | undefined;
    return row && approvedTvOf(row);
  }

  addApprovedTv(tv: Omit<ApprovedTvRow, "lastSeen"> & { tokenHash: string }): void {
    this.db
      .prepare("INSERT INTO approved_tvs (id, name, app_version, token_hash, approved_at, kind) VALUES (?, ?, ?, ?, ?, ?)")
      .run(tv.id, tv.name, tv.appVersion, tv.tokenHash, tv.approvedAt, tv.kind);
  }

  /** False when there was no such TV. */
  removeApprovedTv(id: string): boolean {
    return this.db.prepare("DELETE FROM approved_tvs WHERE id = ?").run(id).changes > 0;
  }

  saveApprovedTvSeen(id: string, lastSeen: number, appVersion: string | null): void {
    this.db.prepare("UPDATE approved_tvs SET last_seen = ?, app_version = ? WHERE id = ?").run(lastSeen, appVersion, id);
  }

  // ---- Subtitle timing ----

  /** How much later (negative: earlier) the Version's subtitles are shown, in milliseconds; 0 when not set. */
  subtitleOffsetMs(versionId: string): number {
    const row = this.db.prepare("SELECT offset_ms FROM subtitle_timing WHERE version_id = ?").get(versionId) as
      | { offset_ms: number }
      | undefined;
    return row?.offset_ms ?? 0;
  }

  /** Saves the Version's subtitle timing; 0 removes it. */
  saveSubtitleOffsetMs(versionId: string, offsetMs: number): void {
    if (offsetMs === 0) this.db.prepare("DELETE FROM subtitle_timing WHERE version_id = ?").run(versionId);
    else this.db.prepare("INSERT OR REPLACE INTO subtitle_timing (version_id, offset_ms) VALUES (?, ?)").run(versionId, offsetMs);
  }

  // ---- Intros ----

  /**
   * The Version's Intro: undefined when it has not been checked (or the file changed since), null
   * when it was checked and none was found.
   */
  intro(version: Pick<VersionRow, "id" | "size" | "modifiedAt">): Intro | null | undefined {
    const row = this.db
      .prepare("SELECT start_seconds, end_seconds, source FROM intros WHERE version_id = ? AND size = ? AND modified_at = ?")
      .get(version.id, version.size, version.modifiedAt) as
      | { start_seconds: number | null; end_seconds: number | null; source: IntroSource }
      | undefined;
    if (!row) return undefined;
    if (row.start_seconds === null || row.end_seconds === null) return null;
    return { startSeconds: row.start_seconds, endSeconds: row.end_seconds, source: row.source };
  }

  /** Saves what checking the Version for its Intro found: [intro], or none (null) found by [source]. */
  saveIntro(version: Pick<VersionRow, "id" | "size" | "modifiedAt">, intro: Intro | null, source: IntroSource = intro?.source ?? "audio"): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO intros (version_id, size, modified_at, start_seconds, end_seconds, source)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(version.id, version.size, version.modifiedAt, intro?.startSeconds ?? null, intro?.endSeconds ?? null, intro?.source ?? source);
  }

  /** Forgets every check that found no Intro, so those Versions are checked again. */
  forgetIntrosNotFound(): void {
    this.db.prepare("DELETE FROM intros WHERE start_seconds IS NULL").run();
  }

  // ---- Credits ----

  /**
   * The Version's Credits: undefined when it has not been checked (or the file changed since),
   * null when it was checked and none were found.
   */
  credits(version: Pick<VersionRow, "id" | "size" | "modifiedAt">): Credits | null | undefined {
    const row = this.db
      .prepare("SELECT start_seconds, end_seconds, post_credits_scene, source FROM credits WHERE version_id = ? AND size = ? AND modified_at = ?")
      .get(version.id, version.size, version.modifiedAt) as
      | { start_seconds: number | null; end_seconds: number | null; post_credits_scene: number; source: IntroSource }
      | undefined;
    if (!row) return undefined;
    if (row.start_seconds === null || row.end_seconds === null) return null;
    return {
      startSeconds: row.start_seconds,
      endSeconds: row.end_seconds,
      postCreditsScene: row.post_credits_scene === 1,
      source: row.source,
    };
  }

  /** Saves what checking the Version for its Credits found: [credits], or none (null) found by [source]. */
  saveCredits(
    version: Pick<VersionRow, "id" | "size" | "modifiedAt">,
    credits: Credits | null,
    source: IntroSource = credits?.source ?? "audio",
  ): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO credits (version_id, size, modified_at, start_seconds, end_seconds, post_credits_scene, source)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        version.id,
        version.size,
        version.modifiedAt,
        credits?.startSeconds ?? null,
        credits?.endSeconds ?? null,
        credits?.postCreditsScene ? 1 : 0,
        credits?.source ?? source,
      );
  }

  /** Forgets every check that found no Credits, so those Versions are checked again. */
  forgetCreditsNotFound(): void {
    this.db.prepare("DELETE FROM credits WHERE start_seconds IS NULL").run();
  }

  // ---- Library status ----

  counts(): { movies: number; series: number; episodes: number } {
    return this.db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM titles WHERE kind = 'movie') AS movies,
                (SELECT COUNT(*) FROM titles WHERE kind = 'series') AS series,
                (SELECT COUNT(*) FROM episodes) AS episodes`,
      )
      .get() as { movies: number; series: number; episodes: number };
  }

  /** Video files the bundled ffmpeg could not read (damaged, or not really a video). */
  unreadableFiles(): { path: string }[] {
    return this.db
      .prepare("SELECT absolute_path AS path FROM versions WHERE probed = 0 ORDER BY absolute_path")
      .all() as { path: string }[];
  }

  /** Files of Titles the catalogue was asked about and had no Match for, with the Title they were taken for. */
  unmatchedFiles(): { path: string; title: string }[] {
    return this.db
      .prepare(
        `SELECT v.absolute_path AS path, t.title AS title FROM versions v
         LEFT JOIN episodes e ON e.id = v.episode_id
         JOIN titles t ON t.id = COALESCE(v.movie_id, e.series_id)
         WHERE t.catalogue_id IS NULL AND ${HAD_NO_MATCH} ORDER BY v.absolute_path`,
      )
      .all() as { path: string; title: string }[];
  }

  /** How many Titles the catalogue was asked about and had no Match for. */
  titlesWithoutMatch(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS count FROM titles t WHERE t.catalogue_id IS NULL AND ${HAD_NO_MATCH}`)
      .get() as { count: number };
    return row.count;
  }

  /** What was stored for each file (by absolute path), so an unchanged file need not be probed again. */
  knownProbes(): Map<string, { size: number; modifiedAt: number; probe: ProbeResult | undefined }> {
    const rows = this.db.prepare("SELECT * FROM versions").all() as unknown as VersionDbRow[];
    return new Map(
      rows.map((row) => {
        const version = toVersion(row);
        return [
          row.absolute_path,
          { size: version.size, modifiedAt: version.modifiedAt, probe: row.probed ? toProbe(version) : undefined },
        ];
      }),
    );
  }

  /**
   * Makes the Library exactly what the scan found: adds and updates Titles, Seasons,
   * Episodes and Versions, and removes the ones whose files are gone (or can't be read).
   * Matches, Watch Progress and dates added are kept for when they come back.
   */
  replaceAll(scanned: ScannedVersion[], { now = Date.now() }: { now?: number } = {}): void {
    this.transaction(() => {
      // A Title or Episode seen before gets back the date it was first added.
      const rememberAdded = this.db.prepare("INSERT OR IGNORE INTO date_added (identity, added_at) VALUES (?, ?)");
      const upsertTitle = this.db.prepare(
        `INSERT INTO titles (id, identity, kind, title, sort_key, year, added_at, catalogue_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT added_at FROM date_added WHERE identity = ?2), ?7)
         ON CONFLICT (id) DO UPDATE SET year = COALESCE(titles.year, excluded.year)`,
      );
      const upsertSeason = this.db.prepare("INSERT OR IGNORE INTO seasons (series_id, number) VALUES (?, ?)");
      const upsertEpisode = this.db.prepare(
        `INSERT OR IGNORE INTO episodes (id, identity, series_id, season, episode, added_at)
         VALUES (?1, ?2, ?3, ?4, ?5, (SELECT added_at FROM date_added WHERE identity = ?2))`,
      );
      const upsertVersion = this.db.prepare(
        `INSERT INTO versions (id, path, absolute_path, file_name, size, modified_at, movie_id, episode_id,
                               probed, duration_seconds, width, height, audio_tracks, subtitle_tracks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           path = excluded.path, absolute_path = excluded.absolute_path, file_name = excluded.file_name,
           size = excluded.size, modified_at = excluded.modified_at, movie_id = excluded.movie_id,
           episode_id = excluded.episode_id, probed = excluded.probed, duration_seconds = excluded.duration_seconds,
           width = excluded.width, height = excluded.height, audio_tracks = excluded.audio_tracks,
           subtitle_tracks = excluded.subtitle_tracks`,
      );
      const clearSidecars = this.db.prepare("DELETE FROM sidecar_subtitles WHERE version_id = ?");
      const insertSidecar = this.db.prepare(
        "INSERT INTO sidecar_subtitles (version_id, number, file_name, absolute_path, language) VALUES (?, ?, ?, ?, ?)",
      );

      // The Movie or Episode each known file belonged to before this scan.
      const ownerBefore = new Map(
        (this.db.prepare("SELECT id, COALESCE(movie_id, episode_id) AS owner FROM versions").all() as {
          id: string;
          owner: string;
        }[]).map((r) => [r.id, r.owner]),
      );
      // When the same file now belongs to a new id (e.g. its Title got a Match), its Watch Progress
      // moves along, unless the new id already has its own.
      const carryWatchProgress = this.db.prepare(
        "UPDATE OR IGNORE watch_progress SET item_id = ?, kind = ? WHERE item_id = ?",
      );

      // Files in path order, so the first file seen names a Title consistently.
      for (const v of [...scanned].sort((a, b) => a.path.localeCompare(b.path))) {
        const owner = v.episode ? v.episode.id : v.title.id;
        const before = ownerBefore.get(v.id);
        if (before && before !== owner) carryWatchProgress.run(owner, v.episode ? "episode" : "movie", before);
        const t = v.title;
        rememberAdded.run(t.key, now);
        upsertTitle.run(t.id, t.key, t.kind, t.title, sortKey(t.title), t.year ?? null, t.catalogueId ?? null);
        if (v.episode) {
          rememberAdded.run(v.episode.key, now);
          upsertSeason.run(t.id, v.episode.season);
          upsertEpisode.run(v.episode.id, v.episode.key, t.id, v.episode.season, v.episode.episode);
        }
        const p = v.probe;
        upsertVersion.run(
          v.id, v.path, v.absolutePath, v.fileName, v.size, v.modifiedAt,
          v.episode ? null : t.id, v.episode ? v.episode.id : null,
          p ? 1 : 0, p?.durationSeconds ?? null, p?.width ?? null, p?.height ?? null,
          JSON.stringify(p?.audioTracks ?? []), JSON.stringify(p?.subtitleTracks ?? []),
        );
        clearSidecars.run(v.id);
        for (const s of v.sidecarSubtitles) insertSidecar.run(v.id, s.number, s.fileName, s.absolutePath, s.language);
      }

      // Remove what is no longer on disk, then anything left without Versions.
      const found = new Set(scanned.map((v) => v.id));
      const remove = this.db.prepare("DELETE FROM versions WHERE id = ?");
      const rows = this.db.prepare("SELECT id FROM versions").all() as { id: string }[];
      for (const { id } of rows) {
        if (!found.has(id)) remove.run(id);
      }
      this.db.exec(`
        DELETE FROM episodes WHERE id NOT IN (SELECT episode_id FROM versions WHERE episode_id IS NOT NULL);
        DELETE FROM seasons WHERE NOT EXISTS
          (SELECT 1 FROM episodes e WHERE e.series_id = seasons.series_id AND e.season = seasons.number);
        DELETE FROM titles WHERE kind = 'movie' AND id NOT IN (SELECT movie_id FROM versions WHERE movie_id IS NOT NULL);
        DELETE FROM titles WHERE kind = 'series' AND id NOT IN (SELECT series_id FROM seasons);
      `);
    });
  }

  /**
   * Movies or Series, one page at a time: in title order, or by date added (newest first,
   * as in Recently Added). With a genre, only the Titles whose Match has that genre.
   */
  titles(kind: TitleKind, { sort = "title", genre, offset, limit }: BrowseQuery): { items: TitleRow[]; total: number } {
    const where = `t.kind = ?${genre === undefined ? "" : " AND EXISTS (SELECT 1 FROM matches m, json_each(m.genres) g WHERE m.catalogue_id = t.catalogue_id AND g.value = ?)"}`;
    const params = genre === undefined ? [kind] : [kind, genre];
    const order = sort === "added" ? "added_at DESC, newest_file DESC, t.sort_key, t.year, t.id" : "t.sort_key, t.year, t.id";
    const items = this.db
      .prepare(`${TITLES_WITH_ADDED} WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as unknown as TitleDbRow[];
    const { total } = this.db.prepare(`SELECT COUNT(*) AS total FROM titles t WHERE ${where}`).get(...params) as {
      total: number;
    };
    return { items: items.map(toTitle), total };
  }

  /**
   * Movies and Series, most recently added first. A Series counts as added when its newest
   * Episode was. Titles added in the same scan come newest file first, then in title order.
   */
  recentlyAdded(limit: number): TitleRow[] {
    const rows = this.db
      .prepare(`${TITLES_WITH_ADDED} ORDER BY added_at DESC, newest_file DESC, t.sort_key, t.year, t.id LIMIT ?`)
      .all(limit) as unknown as TitleDbRow[];
    return rows.map(toTitle);
  }

  /**
   * Movies and Series whose title contains the query, ignoring case, accents and punctuation.
   * Titles that start with it come first (a leading "The"/"A"/"An" aside), then the rest, each in title order.
   * A query with no letters or digits finds nothing.
   */
  search(query: string, offset: number, limit: number): { items: TitleRow[]; total: number } {
    const q = searchText(query);
    if (q === "") return { items: [], total: 0 };
    const where = "instr(search_text(t.title), ?1) > 0";
    const items = this.db
      .prepare(
        `${TITLES_WITH_ADDED} WHERE ${where}
         ORDER BY (instr(search_text(t.title), ?1) = 1 OR instr(search_text(t.sort_key), ?1) = 1) DESC,
                  t.sort_key, t.year, t.kind, t.id
         LIMIT ?2 OFFSET ?3`,
      )
      .all(q, limit, offset) as unknown as TitleDbRow[];
    const { total } = this.db.prepare(`SELECT COUNT(*) AS total FROM titles t WHERE ${where}`).get(q) as { total: number };
    return { items: items.map(toTitle), total };
  }

  title(id: string): TitleRow | undefined {
    const row = this.db.prepare("SELECT id, kind, title, year, added_at, catalogue_id FROM titles WHERE id = ?").get(id);
    return row ? toTitle(row as unknown as TitleDbRow) : undefined;
  }

  /** A Series' Seasons with how many Episodes each has. */
  seasons(seriesId: string): { number: number; episodeCount: number }[] {
    return this.db
      .prepare(
        `SELECT s.number AS number, COUNT(e.id) AS episodeCount FROM seasons s
         JOIN episodes e ON e.series_id = s.series_id AND e.season = s.number
         WHERE s.series_id = ? GROUP BY s.number ORDER BY s.number`,
      )
      .all(seriesId) as { number: number; episodeCount: number }[];
  }

  episodes(seriesId: string, season: number): EpisodeRow[] {
    return this.db
      .prepare(
        `SELECT id, series_id AS seriesId, season, episode FROM episodes
         WHERE series_id = ? AND season = ? ORDER BY episode`,
      )
      .all(seriesId, season) as unknown as EpisodeRow[];
  }

  episode(id: string): EpisodeRow | undefined {
    return this.db
      .prepare("SELECT id, series_id AS seriesId, season, episode FROM episodes WHERE id = ?")
      .get(id) as unknown as EpisodeRow | undefined;
  }

  /** Ids of a Series' Episodes, in Season and Episode order. */
  episodeIdsOfSeries(seriesId: string): string[] {
    const rows = this.db
      .prepare("SELECT id FROM episodes WHERE series_id = ? ORDER BY season, episode")
      .all(seriesId) as { id: string }[];
    return rows.map((r) => r.id);
  }

  /** A Movie's or Episode's Versions, best first (see best-version.ts): the first one is the one that plays. */
  versionsOf(kind: WatchableKind, itemId: string): VersionRow[] {
    return bestFirst(this.versionsWhere(kind === "movie" ? "movie_id = ?" : "episode_id = ?", itemId));
  }

  allVersions(): VersionRow[] {
    return this.versionsWhere("1 = 1");
  }

  version(id: string): VersionRow | undefined {
    return this.versionsWhere("id = ?", id)[0];
  }

  // ---- Matches ----

  /** The last catalogue lookup under a key (see lookupKeyOf): its catalogue id (null: no Match) and when it was made. */
  lookup(lookupKey: string): { catalogueId: string | null; checkedAt: number } | undefined {
    const row = this.db
      .prepare("SELECT catalogue_id AS catalogueId, checked_at AS checkedAt FROM match_lookups WHERE name_identity = ?")
      .get(lookupKey);
    return row as { catalogueId: string | null; checkedAt: number } | undefined;
  }

  /** Saves what a catalogue lookup found: the Match, or (undefined) that there is none. */
  saveLookup(lookupKey: string, kind: TitleKind, match: TitleMatch | undefined, now = Date.now()): void {
    this.transaction(() => {
      if (match) {
        this.db
          .prepare(
            `INSERT OR REPLACE INTO matches (catalogue_id, kind, title, description, year, rating, runtime_minutes,
                                             genres, poster, background, fetched_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            match.catalogueId, kind, match.title, match.description, match.year, match.rating, match.runtimeMinutes,
            JSON.stringify(match.genres), match.poster, match.background, now,
          );
      }
      this.db
        .prepare("INSERT OR REPLACE INTO match_lookups (name_identity, catalogue_id, checked_at) VALUES (?, ?, ?)")
        .run(lookupKey, match?.catalogueId ?? null, now);
    });
  }

  match(catalogueId: string): MatchRow | undefined {
    const row = this.db.prepare("SELECT * FROM matches WHERE catalogue_id = ?").get(catalogueId);
    return row ? toMatch(row as unknown as MatchDbRow) : undefined;
  }

  /** Seasons in the Library of matched Series whose catalogue details have not been fetched yet. */
  seasonsWithoutDetails(): { catalogueId: string; number: number }[] {
    return this.db
      .prepare(
        `SELECT DISTINCT t.catalogue_id AS catalogueId, s.number AS number FROM seasons s
         JOIN titles t ON t.id = s.series_id
         WHERE t.catalogue_id IS NOT NULL AND NOT EXISTS
           (SELECT 1 FROM season_matches m WHERE m.catalogue_id = t.catalogue_id AND m.number = s.number)
         ORDER BY t.catalogue_id, s.number`,
      )
      .all() as { catalogueId: string; number: number }[];
  }

  /** Saves a Season's catalogue details and its Episodes'; an empty Season records that the catalogue has none. */
  saveSeasonDetails(catalogueId: string, season: SeasonMatch): void {
    this.transaction(() => {
      this.db
        .prepare(
          "INSERT OR REPLACE INTO season_matches (catalogue_id, number, name, description, poster) VALUES (?, ?, ?, ?, ?)",
        )
        .run(catalogueId, season.number, season.name, season.description, season.poster);
      const episode = this.db.prepare(
        `INSERT OR REPLACE INTO episode_matches (catalogue_id, season, episode, name, description, runtime_minutes, thumbnail)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const e of season.episodes) {
        episode.run(catalogueId, season.number, e.episode, e.name, e.description, e.runtimeMinutes, e.thumbnail);
      }
    });
  }

  seasonDetails(catalogueId: string, number: number): Omit<SeasonMatch, "episodes"> | undefined {
    return this.db
      .prepare("SELECT number, name, description, poster FROM season_matches WHERE catalogue_id = ? AND number = ?")
      .get(catalogueId, number) as Omit<SeasonMatch, "episodes"> | undefined;
  }

  episodeDetails(catalogueId: string, season: number, episode: number): EpisodeMatch | undefined {
    return this.db
      .prepare(
        `SELECT episode, name, description, runtime_minutes AS runtimeMinutes, thumbnail FROM episode_matches
         WHERE catalogue_id = ? AND season = ? AND episode = ?`,
      )
      .get(catalogueId, season, episode) as EpisodeMatch | undefined;
  }

  /** Genres of the Titles in the Library, with how many Movies and Series have each. */
  genres(): { name: string; movieCount: number; seriesCount: number }[] {
    return this.db
      .prepare(
        `SELECT g.value AS name,
                SUM(t.kind = 'movie') AS movieCount, SUM(t.kind = 'series') AS seriesCount
         FROM titles t JOIN matches m ON m.catalogue_id = t.catalogue_id, json_each(m.genres) g
         GROUP BY g.value ORDER BY g.value`,
      )
      .all() as { name: string; movieCount: number; seriesCount: number }[];
  }

  // ---- Watch Progress (the rules are in watch-progress.ts) ----

  watchProgress(itemId: string): WatchProgressRow | undefined {
    const row = this.db
      .prepare(
        `SELECT item_id AS itemId, kind, position_seconds AS positionSeconds, duration_seconds AS durationSeconds,
                watched, updated_at AS updatedAt FROM watch_progress WHERE item_id = ?`,
      )
      .get(itemId) as (Omit<WatchProgressRow, "watched"> & { watched: number }) | undefined;
    return row ? { ...row, watched: row.watched === 1 } : undefined;
  }

  /** Every saved Watch Progress, most recently updated first. */
  allWatchProgress(): WatchProgressRow[] {
    const rows = this.db
      .prepare(
        `SELECT item_id AS itemId, kind, position_seconds AS positionSeconds, duration_seconds AS durationSeconds,
                watched, updated_at AS updatedAt FROM watch_progress ORDER BY updated_at DESC, item_id`,
      )
      .all() as (Omit<WatchProgressRow, "watched"> & { watched: number })[];
    return rows.map((row) => ({ ...row, watched: row.watched === 1 }));
  }

  /** When Watch Progress was last saved, if ever. */
  latestWatchProgressUpdate(): number | undefined {
    const row = this.db.prepare("SELECT MAX(updated_at) AS latest FROM watch_progress").get() as { latest: number | null };
    return row.latest ?? undefined;
  }

  saveWatchProgress(row: WatchProgressRow): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO watch_progress (item_id, kind, position_seconds, duration_seconds, watched, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(row.itemId, row.kind, row.positionSeconds, row.durationSeconds, row.watched ? 1 : 0, row.updatedAt);
  }

  // ---- Artwork ----

  /** Catalogue Artwork refs of Matches in the Library that have not been downloaded yet. */
  artworkRefsNotDownloaded(): string[] {
    const rows = this.db
      .prepare(
        `WITH refs(ref) AS (
           SELECT m.poster FROM matches m JOIN titles t ON t.catalogue_id = m.catalogue_id
           UNION SELECT m.background FROM matches m JOIN titles t ON t.catalogue_id = m.catalogue_id
           UNION SELECT s.poster FROM season_matches s JOIN titles t ON t.catalogue_id = s.catalogue_id
           UNION SELECT e.thumbnail FROM episode_matches e JOIN titles t ON t.catalogue_id = e.catalogue_id
         )
         SELECT ref FROM refs WHERE ref IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM artwork a WHERE a.source = 'catalogue:' || refs.ref)
         ORDER BY ref`,
      )
      .all() as { ref: string }[];
    return rows.map((r) => r.ref);
  }

  /** For each Title with no downloaded poster and no frame grab yet: its first Version, to grab a frame from. */
  titlesWithoutPicture(): { titleId: string; version: VersionRow }[] {
    const titles = this.db
      .prepare(
        `SELECT t.id FROM titles t LEFT JOIN matches m ON m.catalogue_id = t.catalogue_id
         WHERE NOT EXISTS (SELECT 1 FROM artwork a WHERE a.source = 'catalogue:' || m.poster)
           AND NOT EXISTS (SELECT 1 FROM artwork a WHERE a.source = 'frame:' || t.id)
         ORDER BY t.id`,
      )
      .all() as { id: string }[];
    const result: { titleId: string; version: VersionRow }[] = [];
    for (const { id } of titles) {
      const version = this.firstVersionOf(id);
      if (version) result.push({ titleId: id, version });
    }
    return result;
  }

  /**
   * For each Episode with no downloaded catalogue thumbnail and no frame grab yet: its best
   * Version, to grab a frame from.
   */
  episodesWithoutThumbnail(): { episodeId: string; version: VersionRow }[] {
    const episodes = this.db
      .prepare(
        `SELECT e.id FROM episodes e
         JOIN titles t ON t.id = e.series_id
         LEFT JOIN episode_matches m ON m.catalogue_id = t.catalogue_id AND m.season = e.season AND m.episode = e.episode
         WHERE NOT EXISTS (SELECT 1 FROM artwork a WHERE a.source = 'catalogue:' || m.thumbnail)
           AND NOT EXISTS (SELECT 1 FROM artwork a WHERE a.source = 'frame:episode:' || e.id)
         ORDER BY t.id, e.season, e.episode`,
      )
      .all() as { id: string }[];
    const result: { episodeId: string; version: VersionRow }[] = [];
    for (const { id } of episodes) {
      const version = this.versionsOf("episode", id)[0];
      if (version) result.push({ episodeId: id, version });
    }
    return result;
  }

  /** The id of the frame grabbed as the Episode's thumbnail, if any. */
  episodeFramePicture(episodeId: string): string | undefined {
    return this.artworkFrom(episodeFrameSource(episodeId))?.id;
  }

  /**
   * The id of the frame grabbed as the Title's picture, if any. It belongs to the
   * Title, not the file, so renaming or moving the file keeps it.
   */
  framePicture(titleId: string): string | undefined {
    return this.artworkFrom(frameSource(titleId))?.id;
  }

  artwork(id: string): ArtworkRow | undefined {
    const row = this.db.prepare("SELECT id, source, file, content_type AS contentType FROM artwork WHERE id = ?").get(id);
    return row as ArtworkRow | undefined;
  }

  artworkFrom(source: string): ArtworkRow | undefined {
    const row = this.db
      .prepare("SELECT id, source, file, content_type AS contentType FROM artwork WHERE source = ?")
      .get(source);
    return row as ArtworkRow | undefined;
  }

  saveArtwork(artwork: ArtworkRow): void {
    this.db
      .prepare("INSERT OR REPLACE INTO artwork (id, source, file, content_type) VALUES (?, ?, ?, ?)")
      .run(artwork.id, artwork.source, artwork.file, artwork.contentType);
  }

  private firstVersionOf(titleId: string): VersionRow | undefined {
    const row = this.db
      .prepare(
        `SELECT v.id FROM versions v LEFT JOIN episodes e ON e.id = v.episode_id
         WHERE v.movie_id = ?1 OR e.series_id = ?1 ORDER BY e.season, e.episode, v.path LIMIT 1`,
      )
      .get(titleId) as { id: string } | undefined;
    return row ? this.version(row.id) : undefined;
  }

  private versionsWhere(where: string, ...params: string[]): VersionRow[] {
    const rows = this.db.prepare(`SELECT * FROM versions WHERE ${where} ORDER BY path`).all(...params);
    const sidecars = this.db.prepare(
      `SELECT number, file_name AS fileName, absolute_path AS absolutePath, language FROM sidecar_subtitles
       WHERE version_id = ? ORDER BY number`,
    );
    return (rows as unknown as VersionDbRow[]).map((row) => ({
      ...toVersion(row),
      sidecarSubtitles: sidecars.all(row.id) as unknown as SidecarSubtitle[],
    }));
  }

  private transaction(work: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      work();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

/** Artwork source of the frame grabbed as a Title's picture. */
export function frameSource(titleId: string): string {
  return `frame:${titleId}`;
}

/** Artwork source of the frame grabbed as an Episode's thumbnail. */
export function episodeFrameSource(episodeId: string): string {
  return `frame:episode:${episodeId}`;
}

/** Title order: case- and accent-insensitive, ignoring a leading "The"/"A"/"An". */
function sortKey(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/^(the|a|an)\s+/, "")
    .trim();
}

/** Search form of a title or query: lowercase, without accents, punctuation as single spaces ("Spider-Man: Amélie" → "spider man amelie"). */
function searchText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

type TitleDbRow = {
  id: string;
  kind: TitleKind;
  title: string;
  year: number | null;
  added_at: number;
  catalogue_id: string | null;
};

function toTitle(row: TitleDbRow): TitleRow {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    year: row.year,
    addedAt: row.added_at,
    catalogueId: row.catalogue_id,
  };
}

type MatchDbRow = {
  catalogue_id: string;
  kind: TitleKind;
  title: string;
  description: string | null;
  year: number | null;
  rating: number | null;
  runtime_minutes: number | null;
  genres: string;
  poster: string | null;
  background: string | null;
};

function toMatch(row: MatchDbRow): MatchRow {
  return {
    catalogueId: row.catalogue_id,
    kind: row.kind,
    title: row.title,
    description: row.description,
    year: row.year,
    rating: row.rating,
    runtimeMinutes: row.runtime_minutes,
    genres: JSON.parse(row.genres) as string[],
    poster: row.poster,
    background: row.background,
  };
}

type VersionDbRow = {
  id: string;
  path: string;
  absolute_path: string;
  file_name: string;
  size: number;
  modified_at: number;
  movie_id: string | null;
  episode_id: string | null;
  probed: number;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  audio_tracks: string;
  subtitle_tracks: string;
};

function toVersion(row: VersionDbRow): Omit<VersionRow, "sidecarSubtitles"> {
  return {
    id: row.id,
    path: row.path,
    absolutePath: row.absolute_path,
    fileName: row.file_name,
    size: row.size,
    modifiedAt: row.modified_at,
    movieId: row.movie_id,
    episodeId: row.episode_id,
    durationSeconds: row.duration_seconds,
    width: row.width,
    height: row.height,
    audioTracks: JSON.parse(row.audio_tracks) as AudioTrack[],
    subtitleTracks: JSON.parse(row.subtitle_tracks) as SubtitleTrack[],
  };
}

function toProbe(v: Omit<VersionRow, "sidecarSubtitles">): ProbeResult {
  return {
    durationSeconds: v.durationSeconds,
    width: v.width,
    height: v.height,
    audioTracks: v.audioTracks,
    subtitleTracks: v.subtitleTracks,
  };
}

/** A TV allowed to watch while "Only approved TVs" is on. Times are milliseconds since 1970. */
/** A TV with the TV App, or a phone's or tablet's browser with the Web App. */
export type ApprovedKind = "tv" | "browser";

export type ApprovedTvRow = {
  id: string;
  kind: ApprovedKind;
  name: string;
  appVersion: string | null;
  approvedAt: number;
  lastSeen: number | null;
};

type ApprovedTvDbRow = { id: string; kind: ApprovedKind; name: string; app_version: string | null; approved_at: number; last_seen: number | null };

function approvedTvOf(row: ApprovedTvDbRow): ApprovedTvRow {
  return { id: row.id, kind: row.kind, name: row.name, appVersion: row.app_version, approvedAt: row.approved_at, lastSeen: row.last_seen };
}
