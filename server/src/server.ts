import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream";
import { announceServer, WEB_APP_NAME, type Announcement } from "./announce.js";
import { ApprovedTvs, PAIRING_REQUEST_MS, TooManyRequestsError } from "./approved-tvs.js";
import { ArtworkCache, artworkUrl, catalogueSource } from "./artwork.js";
import type { Catalogue } from "./catalogue.js";
import { isHomeNetworkAddress, lanAddresses } from "./home-network.js";
import { IntroFinder } from "./intros.js";
import { keepLibraryUpdated, type LibraryUpdatesOptions } from "./library-updates.js";
import type { CheckResult } from "./doctor.js";
import { KeepAwake, type SystemLock, type Timers } from "./keep-awake.js";
import type { LogBuffer } from "./log-buffer.js";
import { RecentTvs } from "./recent-tvs.js";
import { LibraryStore, type EpisodeRow, type TitleKind, type TitleRow, type VersionRow } from "./library-store.js";
import { Matcher } from "./matcher.js";
import { readJson, sendJson } from "./http-json.js";
import { TvInstallError, type TvInstall } from "./tv-install.js";
import type { TvAppRelease } from "./tv-app-release.js";
import { settingsPage, type StartAtLogin } from "./settings-page.js";
import { ServerSettings } from "./settings.js";
import { TmdbCatalogue } from "./tmdb-catalogue.js";
import { streamVersion } from "./stream.js";
import { sendSidecarSubtitle } from "./subtitles.js";
import { ReleaseCheck, type ReleaseCheckOptions } from "./updates.js";
import { Playbacks } from "./playback.js";
import { webApp } from "./web-app.js";
import { WatchProgress, type ContinueWatchingEntry, type WatchableKind } from "./watch-progress.js";

import packageJson from "../package.json" with { type: "json" };

/** The Server's version: the one in package.json (and so on npm and in the release). */
export const SERVER_VERSION: string = packageJson.version;

/** Setting saved as "off" when keeping the computer awake while the TV plays is turned off. */
const KEEP_AWAKE = "keep_awake";

export type ServerOptions = {
  /**
   * Media Folders given at start-up (command line or environment): added to the Media
   * Folders kept in the settings, if not there yet. More are added on the settings page.
   */
  mediaFolders?: string[];
  /** The Server's per-user app-data folder, where the Library database (with the settings) is kept. */
  dataFolder: string;
  /** Interface the API for the TV App listens on; "0.0.0.0" makes it reachable on the home network. */
  host: string;
  /** Port of the API for the TV App; 0 picks a free one. */
  port: number;
  /**
   * A second port for the Web App, so that its address needs no number: 80, which browsers use when
   * none is given. When the system or another program doesn't let us have it, the TV App's port does.
   */
  webAppPort?: number;
  /** The Web App's short name on the home Wi-Fi (default: mytvflix, for mytvflix.local); announced with `announce`. */
  webAppName?: string;
  /** Interface the settings page listens on: 127.0.0.1 (the default) keeps it on this computer. */
  settingsHost?: string;
  /** Port of the settings page (default 8800); 0 picks a free one. */
  settingsPort?: number;
  /** Name shown to the TV App; defaults to the computer's host name. */
  name?: string;
  /** Stable Server id the TV App remembers instead of an IP address; defaults to a new one each start. */
  id?: string;
  /** Announce the Server on the home Wi-Fi as `_mytvflix._tcp` (mDNS/DNS-SD) so the TV App finds it. */
  announce?: boolean;
  /** How the Library follows changes in the Media Folder while the Server runs. */
  libraryUpdates?: LibraryUpdatesOptions;
  /** A TMDB key given at start-up: saved in the settings, replacing the one there. Never logged. */
  tmdbKey?: string;
  /** The online catalogue Titles are matched in once a TMDB key is set (default: TMDB itself). */
  catalogueFor?: (tmdbKey: string) => Catalogue;
  /**
   * Where an API request comes from (default: the connection's remote address). Only
   * this computer and the home network are answered (see home-network.ts).
   */
  remoteAddressOf?: (req: IncomingMessage) => string | undefined;
  /** Stops the Server when asked on the settings port (`mytvflix stop`); without it, that is refused. */
  onQuit?: () => void;
  /** The recent log, shown on the dashboard (`GET /api/log`); without it, the log there is empty. */
  log?: LogBuffer;
  /** Start at login, switched on the dashboard (`/api/autostart`); without it, the switch is not offered. */
  autostart?: StartAtLogin;
  /**
   * Keeping the computer awake while the TV plays, with this system's lock (see keep-awake.ts);
   * without it, the Server never does (as in tests that stream).
   */
  keepAwake?: { lock: SystemLock; timers?: Timers; holdMs?: number };
  /** Turns keeping awake on or off from start-up (--keep-awake / --no-keep-awake): saved in the settings. */
  keepAwakeSetting?: boolean;
  /** The doctor's checks, on the dashboard (`GET /api/doctor`); without it, they are not offered. */
  doctor?: () => Promise<CheckResult[]>;
  /** Installing the TV App over the Wi-Fi, on the dashboard (`/api/tv`); without it, that is not offered. */
  tvInstall?: TvInstall;
  /** The TV App release matching this Server, served at `GET /v1/tv-app` so TVs can update themselves. */
  tvAppRelease?: TvAppRelease;
  /** The clock pairing requests expire by (see approved-tvs.ts); tests pass a fake one. */
  clock?: () => number;
  /**
   * Checking for a newer MyTvFlix once a day, and updating this Server (see updates.ts); without it,
   * the Server never checks (as in tests that don't ask for it).
   */
  updates?: Omit<ReleaseCheckOptions, "store" | "current">;
};

export const DEFAULT_SETTINGS_PORT = 8800;

export type RunningServer = {
  /** Base URL of the HTTP API, e.g. http://127.0.0.1:8801 */
  url: string;
  port: number;
  /** Base URL of the settings page, e.g. http://127.0.0.1:8800 */
  settingsUrl: string;
  settingsPort: number;
  /** The Media Folders in the settings when the Server started. */
  mediaFolders: string[];
  /** Where phones and tablets open the Web App, e.g. http://mytvflix.local */
  webAppAddress: string;
  /** Name shown to the TV App and announced on the home Wi-Fi. */
  name: string;
  /** Resolves when the startup scan of the Media Folder has been saved to the Library (it then updates by itself). */
  libraryReady: Promise<void>;
  /** Windows: installs the newer version found (see updates.ts); undefined when this Server can't. */
  installUpdate?: () => Promise<string>;
  close: () => Promise<void>;
};

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const name = options.name ?? hostname().replace(/\.local$/, "");
  const id = options.id ?? randomUUID();
  const store = new LibraryStore(options.dataFolder);
  const artwork = new ArtworkCache(store, join(options.dataFolder, "artwork"));
  const matcher = new Matcher(store, artwork, undefined);
  const watchProgress = new WatchProgress(store);
  const intros = new IntroFinder(store);
  const settings = new ServerSettings(store, matcher, options.catalogueFor ?? ((key) => new TmdbCatalogue(key)), intros);
  for (const folder of options.mediaFolders ?? []) store.addMediaFolder(resolve(folder));
  if (options.tmdbKey?.trim()) settings.setTmdbKey(options.tmdbKey);
  if (options.keepAwakeSetting !== undefined) store.saveSetting(KEEP_AWAKE, options.keepAwakeSetting ? undefined : "off");
  const keepAwake =
    options.keepAwake &&
    new KeepAwake(options.keepAwake.lock, store.setting(KEEP_AWAKE) !== "off", options.keepAwake.timers, options.keepAwake.holdMs);
  const mediaFolders = settings.mediaFolders();
  const libraryUpdates = keepLibraryUpdated(store, mediaFolders, {
    ignoreFolder: options.dataFolder,
    afterScan: () => void intros.findMissing(),
    ...options.libraryUpdates,
    matcher,
  });
  settings.follow(libraryUpdates);
  const libraryReady = libraryUpdates.ready;
  const releaseCheck = options.updates && new ReleaseCheck({ ...options.updates, store, current: SERVER_VERSION });

  const answer = (req: IncomingMessage, res: ServerResponse) => {
    handle(req, res).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) sendJson(res, 500, { error: "Internal error" });
      else res.destroy();
    });
  };
  const http = createServer(answer);
  const webAppHttp = createServer(answer);

  const remoteAddressOf = options.remoteAddressOf ?? ((req: IncomingMessage) => req.socket.remoteAddress);
  const recentTvs = new RecentTvs();
  const approvedTvs = new ApprovedTvs(store, options.clock);
  const playbacks = new Playbacks();
  const addressOf = (req: IncomingMessage) => remoteAddressOf(req)!.replace(/^::ffff:/, "");
  const handleWebApp = webApp({
    name,
    settingsPort: () => settingsPort,
    store,
    approvedTvs,
    playbacks,
    keepAwake,
    onSeen: (req, browserName) => recentTvs.seen(addressOf(req), req.headers["user-agent"], browserName),
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Outside the home network: refused, without saying anything about the Server.
    if (!isHomeNetworkAddress(remoteAddressOf(req))) {
      res.writeHead(403, { "Content-Length": 0 });
      res.end();
      return;
    }
    recentTvs.seen(addressOf(req), req.headers["user-agent"]);
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const isGet = req.method === "GET";

    if (isGet && path === "/v1/server") {
      return sendJson(res, 200, { id, name, version: SERVER_VERSION });
    }

    // The Web App for phones and tablets, which has its own rules on who may use it (see web-app.ts).
    if (await handleWebApp(req, res, url)) return;

    // Only approved TVs (see approved-tvs.ts): asking to be approved is open, everything else needs a token.
    if (req.method === "POST" && path === "/v1/pairing") {
      if (!approvedTvs.enabled) return sendJson(res, 200, { status: "not-needed" });
      try {
        const request = approvedTvs.request(req.headers["user-agent"]);
        return sendJson(res, 201, { id: request.id, code: request.code, name: request.name, expiresInSeconds: PAIRING_REQUEST_MS / 1000 });
      } catch (error) {
        if (error instanceof TooManyRequestsError) return sendJson(res, 429, { error: "too-many-requests" });
        throw error;
      }
    }
    const pairingRoute = /^\/v1\/pairing\/([A-Za-z0-9_-]+)$/.exec(path);
    if (isGet && pairingRoute) {
      const status = approvedTvs.statusOf(pairingRoute[1]!);
      return status ? sendJson(res, 200, status) : sendJson(res, 404, { error: "expired" });
    }
    const tv = approvedTvs.admit(req);
    if (!tv) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return sendJson(res, 401, { error: "approval-needed" });
    }
    if (isGet && path === "/v1/versions") {
      return sendJson(res, 200, { items: store.allVersions().map((v) => versionJson(store, v, intros)) });
    }

    // TV App self-update: streams this Server's checked APK (from tv-app/ cache or GitHub Releases) with its SHA-256.
    if ((isGet || req.method === "HEAD") && path === "/v1/tv-app") {
      if (!options.tvAppRelease) {
        return sendJson(res, 404, { error: "TV App update is not available on this Server." });
      }
      try {
        const apk = await options.tvAppRelease.verifiedFile();
        res.writeHead(200, {
          "Content-Type": "application/vnd.android.package-archive",
          "Content-Disposition": `attachment; filename="${apk.fileName}"`,
          "Content-Length": apk.size,
          "X-MyTvFlix-Version": apk.version,
          "X-MyTvFlix-SHA256": apk.sha256,
          "Cache-Control": "no-store",
        });
        if (req.method === "HEAD") {
          res.end();
          return;
        }
        pipeline(createReadStream(apk.path), res, () => {});
        return;
      } catch (error) {
        if (error instanceof TvInstallError) {
          const status = /^There is no TV App\b|has no TV App in its SHA256SUMS/.test(error.message) ? 404 : 502;
          return sendJson(res, status, { error: error.message });
        }
        throw error;
      }
    }

    // Home: the featured Title and the rows of the TV App's Home screen
    if (isGet && path === "/v1/intros") {
      return sendJson(res, 200, intros.summary());
    }
    if (isGet && path === "/v1/home") {
      return sendJson(res, 200, homeJson(store, watchProgress, intros));
    }

    // Browse Movies / Browse Series
    if (isGet && (path === "/v1/movies" || path === "/v1/series")) {
      const kind: TitleKind = path === "/v1/movies" ? "movie" : "series";
      const page = pageOf(url);
      if (!page) return sendJson(res, 400, { error: `offset and limit must be whole numbers; limit 1–${MAX_PAGE_SIZE}` });
      const sort = url.searchParams.get("sort") ?? "title";
      if (sort !== "title" && sort !== "added") return sendJson(res, 400, { error: "sort must be title or added" });
      const genre = url.searchParams.get("genre") ?? undefined;
      const { items, total } = store.titles(kind, { sort, genre, ...page });
      return sendJson(res, 200, { items: items.map((t) => titleSummaryJson(store, watchProgress, t)), ...page, total });
    }

    // Search: Movies and Series by title, ignoring case and accents
    if (isGet && path === "/v1/search") {
      const page = pageOf(url);
      if (!page) return sendJson(res, 400, { error: `offset and limit must be whole numbers; limit 1–${MAX_PAGE_SIZE}` });
      const query = url.searchParams.get("q") ?? "";
      const { items, total } = store.search(query, page.offset, page.limit);
      return sendJson(res, 200, { query, items: items.map((t) => titleSummaryJson(store, watchProgress, t)), ...page, total });
    }

    // Title detail: a Movie with its Versions, or a Series with its Seasons
    const titleRoute = /^\/v1\/titles\/([A-Za-z0-9_-]+)$/.exec(path);
    if (isGet && titleRoute) {
      const title = store.title(titleRoute[1]!);
      if (!title) return sendJson(res, 404, { error: "No such Title" });
      if (title.kind === "movie") {
        return sendJson(res, 200, {
          ...titleDetailJson(store, watchProgress, title),
          ...watchProgress.of(title.id),
          streamUrl: `/v1/titles/${title.id}/stream`,
          versions: store.versionsOf("movie", title.id).map((v) => versionJson(store, v, intros)),
        });
      }
      const seasons = store.seasons(title.id).map((s) => {
        const details = title.catalogueId ? store.seasonDetails(title.catalogueId, s.number) : undefined;
        return { ...s, name: details?.name ?? null, posterUrl: downloadedArtworkUrl(store, details?.poster) };
      });
      return sendJson(res, 200, { ...titleDetailJson(store, watchProgress, title), seasons });
    }

    if (isGet && path === "/v1/genres") {
      return sendJson(res, 200, { items: store.genres() });
    }

    // Artwork image: a downloaded catalogue image or a grabbed frame, from the Server's cache
    const artworkRoute = /^\/v1\/artwork\/([A-Za-z0-9_-]+)$/.exec(path);
    if (artworkRoute && (isGet || req.method === "HEAD")) {
      const image = store.artwork(artworkRoute[1]!);
      const file = image && artwork.pathOf(image);
      const size = file && (await stat(file).then((s) => s.size, () => undefined));
      if (!image || !file || size === undefined) return sendJson(res, 404, { error: "No such Artwork" });
      res.writeHead(200, {
        "Content-Type": image.contentType,
        "Content-Length": size,
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      pipeline(createReadStream(file), res, () => {});
      return;
    }

    // Season detail: a Season's Episodes with their Versions
    const seasonRoute = /^\/v1\/titles\/([A-Za-z0-9_-]+)\/seasons\/(\d+)$/.exec(path);
    if (isGet && seasonRoute) {
      const series = store.title(seasonRoute[1]!);
      const number = Number(seasonRoute[2]);
      const episodes = series?.kind === "series" ? store.episodes(series.id, number) : [];
      if (!series || episodes.length === 0) return sendJson(res, 404, { error: "No such Season" });
      const details = series.catalogueId ? store.seasonDetails(series.catalogueId, number) : undefined;
      return sendJson(res, 200, {
        seriesId: series.id,
        seriesTitle: series.title,
        number,
        name: details?.name ?? null,
        description: details?.description ?? null,
        posterUrl: downloadedArtworkUrl(store, details?.poster),
        episodes: episodes.map((e) => episodeJson(store, watchProgress, intros, series, e)),
      });
    }

    // Next Episode: what the player plays when an Episode ends (null after the last Episode of the last Season).
    const nextRoute = /^\/v1\/episodes\/([A-Za-z0-9_-]+)\/next$/.exec(path);
    if (isGet && nextRoute) {
      const episode = store.episode(nextRoute[1]!);
      const series = episode && store.title(episode.seriesId);
      if (!episode || !series) return sendJson(res, 404, { error: "No such Episode" });
      const next = watchProgress.nextEpisode(episode);
      return sendJson(res, 200, { next: next ? { seriesId: series.id, ...episodeJson(store, watchProgress, intros, series, next) } : null });
    }

    // Report Watch Progress: the TV App tells how far into a Movie or Episode playback is.
    const progressRoute = /^\/v1\/(titles|episodes)\/([A-Za-z0-9_-]+)\/progress$/.exec(path);
    if (req.method === "PUT" && progressRoute) {
      const kind = watchableKindOf(progressRoute[1]!);
      const itemId = progressRoute[2]!;
      const versions = store.versionsOf(kind, itemId);
      if (versions.length === 0) return sendJson(res, 404, { error: noSuch(kind) });
      const body = await readJson(req);
      const position = body?.positionSeconds;
      const reported = body?.durationSeconds;
      const duration = isSeconds(reported) && reported > 0 ? reported : versions[0]!.durationSeconds;
      if (!isSeconds(position) || !duration) {
        return sendJson(res, 400, { error: "positionSeconds (and durationSeconds, if the Version has none) must be seconds" });
      }
      return sendJson(res, 200, watchProgress.report(kind, itemId, position, duration));
    }

    // Play a Movie or Episode: streams its best Version. Content-Location names the Version served.
    const isRead = isGet || req.method === "HEAD";
    const itemStream = /^\/v1\/(titles|episodes)\/([A-Za-z0-9_-]+)\/stream$/.exec(path);
    if (isRead && itemStream) {
      const kind = watchableKindOf(itemStream[1]!);
      approvedTvs.trackStream(tv, res);
      return stream(req, res, store.versionsOf(kind, itemStream[2]!)[0], noSuch(kind), keepAwake);
    }
    const versionStream = /^\/v1\/versions\/([A-Za-z0-9_-]+)\/stream$/.exec(path);
    if (isRead && versionStream) {
      approvedTvs.trackStream(tv, res);
      return stream(req, res, store.version(versionStream[1]!), "No such Version", keepAwake);
    }

    // Sidecar subtitle: a .srt file next to the Version, as UTF-8
    const subtitle = /^\/v1\/versions\/([A-Za-z0-9_-]+)\/subtitles\/(\d+)$/.exec(path);
    if (isGet && subtitle) {
      const sidecar = store.version(subtitle[1]!)?.sidecarSubtitles.find((s) => s.number === Number(subtitle[2]));
      if (!sidecar) return sendJson(res, 404, { error: "No such subtitle" });
      return sendSidecarSubtitle(res, sidecar.absolutePath).catch(() => sendJson(res, 404, { error: "No such subtitle" }));
    }

    // Subtitle timing: how much later (negative: earlier) the TV App shows the Version's subtitles.
    const timing = /^\/v1\/versions\/([A-Za-z0-9_-]+)\/subtitle-timing$/.exec(path);
    if (timing && (isGet || req.method === "PUT")) {
      const version = store.version(timing[1]!);
      if (!version) return sendJson(res, 404, { error: "No such Version" });
      if (req.method === "PUT") {
        const offsetMs = (await readJson(req))?.offsetMs;
        if (!Number.isInteger(offsetMs) || Math.abs(offsetMs as number) > MAX_SUBTITLE_OFFSET_MS) {
          return sendJson(res, 400, { error: `offsetMs must be whole milliseconds from -${MAX_SUBTITLE_OFFSET_MS} to ${MAX_SUBTITLE_OFFSET_MS}` });
        }
        store.saveSubtitleOffsetMs(version.id, offsetMs as number);
      }
      return sendJson(res, 200, { offsetMs: store.subtitleOffsetMs(version.id) });
    }
    sendJson(res, 404, { error: "Not found" });
  }

  // The settings page has its own listener, on this computer only (see settings-page.ts).
  let settingsPort = 0;
  let apiPort = 0;
  const handleSettings = settingsPage(settings, {
    port: () => settingsPort,
    server: () => ({
      id,
      name,
      version: SERVER_VERSION,
      pid: process.pid,
      port: apiPort,
      program: process.execPath,
      dataFolder: options.dataFolder,
      webAppAddresses: webAppAddresses(),
      tvAppAddresses: (options.host === "0.0.0.0" ? lanAddresses() : [options.host]).map((address) => `http://${address}:${apiPort}`),
    }),
    onQuit: options.onQuit,
    tvs: () => recentTvs.list(),
    log: () => options.log?.recent() ?? [],
    autostart: options.autostart,
    doctor: options.doctor,
    tvInstall: options.tvInstall,
    releaseCheck,
    approvedTvs,
    keepAwake: keepAwake && {
      status: () => keepAwake.status(),
      setEnabled: (on: boolean) => {
        store.saveSetting(KEEP_AWAKE, on ? undefined : "off");
        keepAwake.setEnabled(on);
      },
    },
  });
  const settingsHttp = createServer((req, res) => {
    handleSettings(req, res).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) sendJson(res, 500, { error: "Internal error" });
      else res.destroy();
    });
  });

  const shutDown = async () => {
    releaseCheck?.close();
    playbacks.close();
    await Promise.all([stopListening(http), stopListening(webAppHttp), stopListening(settingsHttp)]);
    await libraryUpdates.close();
    await intros.close();
    store.close();
  };
  let announcement: Announcement | undefined;
  let webAppPort: number | undefined;
  /** Where phones and tablets open the Web App: by name first, which stays the same when the router hands out new numbers. */
  const webAppAddresses = (): string[] => {
    const port = webAppPort ?? apiPort;
    const lan = options.host === "0.0.0.0" ? lanAddresses() : [options.host];
    const ownName = options.host === "0.0.0.0" && hostname().endsWith(".local") ? hostname() : undefined;
    const name = lan.length > 0 ? (announcement?.webAppHost() ?? ownName) : undefined;
    return [...(name ? [name] : []), ...lan].map((host) => `http://${host}${port === 80 ? "" : `:${port}`}`);
  };
  try {
    apiPort = await listen(http, options.port, options.host);
    if (options.webAppPort !== undefined) webAppPort = await listen(webAppHttp, options.webAppPort, options.host).catch(() => undefined);
    settingsPort = await listen(settingsHttp, options.settingsPort ?? DEFAULT_SETTINGS_PORT, options.settingsHost ?? "127.0.0.1");
    if (options.announce) {
      const webApp = { host: options.webAppName ?? WEB_APP_NAME, port: webAppPort ?? apiPort };
      announcement = await announceServer({ name, id, port: apiPort, version: SERVER_VERSION, webApp });
    }
    releaseCheck?.start();
  } catch (error) {
    await shutDown();
    throw error;
  }
  const port = apiPort;
  const urlHost = options.host === "0.0.0.0" ? "127.0.0.1" : options.host;

  return {
    url: `http://${urlHost}:${port}`,
    port,
    settingsUrl: `http://127.0.0.1:${settingsPort}`,
    settingsPort,
    mediaFolders,
    webAppAddress: webAppAddresses()[0] ?? `http://${urlHost}:${port}`,
    name,
    libraryReady,
    installUpdate: releaseCheck?.status().canInstall ? () => releaseCheck.install() : undefined,
    close: async () => {
      keepAwake?.close();
      await Promise.all([shutDown(), announcement?.stop()]);
    },
  };
}

/** Listens and resolves with the port listened on. */
function listen(server: HttpServer, port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function stopListening(server: HttpServer): Promise<void> {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.closeAllConnections();
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

/** Streams a Version's file, or answers 404 when there is none or its file has gone. */
async function stream(req: IncomingMessage, res: ServerResponse, version: VersionRow | undefined, notFound: string, keepAwake?: KeepAwake) {
  const size = version && (await stat(version.absolutePath).then((s) => s.size, () => undefined));
  if (!version || size === undefined) return sendJson(res, 404, { error: notFound });
  if (keepAwake) res.once("close", keepAwake.streamStarted()); // the TV is playing: stay awake
  res.setHeader("Content-Location", versionStreamUrl(version));
  return streamVersion(req, res, { ...version, size });
}

function versionStreamUrl(v: VersionRow): string {
  return `/v1/versions/${v.id}/stream`;
}

/** Subtitle timing goes up to 10 seconds either way. */
const MAX_SUBTITLE_OFFSET_MS = 10_000;

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

function pageOf(url: URL): { offset: number; limit: number } | undefined {
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? DEFAULT_PAGE_SIZE);
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    return undefined;
  }
  return { offset, limit };
}

/** How many Titles each Home row holds; Browse all shows the rest. */
const HOME_ROW_SIZE = 30;

/**
 * Home: the featured Title (the most recently added one that has a catalogue background image,
 * else the most recently added one), then the rows that have Titles in them, in screen order.
 * Each row has a stable id, so rows can be added (e.g. Continue Watching first) without breaking the TV App.
 */
function homeJson(store: LibraryStore, watchProgress: WatchProgress, intros: IntroFinder) {
  const recent = store.recentlyAdded(HOME_ROW_SIZE);
  const featured = recent.find((t) => hasCatalogueBackground(store, t)) ?? recent[0];
  const titles = (items: TitleRow[]) => items.map((t) => titleSummaryJson(store, watchProgress, t));
  const rows = [
    {
      id: "continue-watching",
      title: "Continue Watching",
      items: watchProgress.continueWatching(HOME_ROW_SIZE).map((entry) => continueWatchingJson(store, watchProgress, intros, entry)),
    },
    { id: "recently-added", title: "Recently Added", items: titles(recent) },
    { id: "movies", title: "Movies", items: titles(store.titles("movie", { offset: 0, limit: HOME_ROW_SIZE }).items) },
    { id: "series", title: "Series", items: titles(store.titles("series", { offset: 0, limit: HOME_ROW_SIZE }).items) },
  ];
  return {
    featured: featured ? titleDetailJson(store, watchProgress, featured) : null,
    rows: rows.filter((row) => row.items.length > 0),
  };
}

/**
 * A Continue Watching entry: the Movie's or Series' summary, with the Watch Progress to resume from
 * (null for a next Episode not started yet) and, for a Series, the Episode to play.
 */
function continueWatchingJson(store: LibraryStore, watchProgress: WatchProgress, intros: IntroFinder, entry: ContinueWatchingEntry) {
  if (entry.kind === "movie") {
    return { ...titleSummaryJson(store, watchProgress, entry.movie), progress: entry.progress, episode: null };
  }
  return {
    ...titleSummaryJson(store, watchProgress, entry.series),
    progress: entry.progress,
    episode: episodeJson(store, watchProgress, intros, entry.series, entry.episode),
  };
}

function hasCatalogueBackground(store: LibraryStore, title: TitleRow): boolean {
  const match = title.catalogueId ? store.match(title.catalogueId) : undefined;
  return downloadedArtworkUrl(store, match?.background) !== null;
}

/**
 * A Title in a list: its poster is the catalogue's, or else a frame grabbed from its video.
 * `watched` marks the poster: a Watched Movie, or a Series whose every Episode is Watched.
 */
function titleSummaryJson(store: LibraryStore, watchProgress: WatchProgress, title: TitleRow) {
  const match = title.catalogueId ? store.match(title.catalogueId) : undefined;
  return {
    id: title.id,
    kind: title.kind,
    title: title.title,
    year: title.year,
    posterUrl: downloadedArtworkUrl(store, match?.poster) ?? framePictureUrl(store, title),
    watched: watchProgress.isTitleWatched(title),
  };
}

/** A Title with its Match details (null when it has no Match). */
function titleDetailJson(store: LibraryStore, watchProgress: WatchProgress, title: TitleRow) {
  const match = title.catalogueId ? store.match(title.catalogueId) : undefined;
  return {
    ...titleSummaryJson(store, watchProgress, title),
    description: match?.description ?? null,
    rating: match?.rating ?? null,
    runtimeMinutes: match?.runtimeMinutes ?? null,
    genres: match?.genres ?? [],
    backgroundUrl: downloadedArtworkUrl(store, match?.background) ?? framePictureUrl(store, title),
  };
}

function episodeJson(store: LibraryStore, watchProgress: WatchProgress, intros: IntroFinder, series: TitleRow, e: EpisodeRow) {
  const details = series.catalogueId ? store.episodeDetails(series.catalogueId, e.season, e.episode) : undefined;
  return {
    id: e.id,
    season: e.season,
    episode: e.episode,
    streamUrl: `/v1/episodes/${e.id}/stream`,
    name: details?.name ?? null,
    description: details?.description ?? null,
    runtimeMinutes: details?.runtimeMinutes ?? null,
    thumbnailUrl: downloadedArtworkUrl(store, details?.thumbnail) ?? episodeFramePictureUrl(store, e),
    ...watchProgress.of(e.id),
    versions: store.versionsOf("episode", e.id).map((v) => versionJson(store, v, intros)),
  };
}

/** API URL of a catalogue Artwork image, once it is in the Server's cache. */
function downloadedArtworkUrl(store: LibraryStore, ref: string | null | undefined): string | null {
  const image = ref ? store.artworkFrom(catalogueSource(ref)) : undefined;
  return image ? artworkUrl(image.id) : null;
}

/** A frame grabbed from the Episode's video, for an Episode with no catalogue thumbnail. */
function episodeFramePictureUrl(store: LibraryStore, episode: EpisodeRow): string | null {
  const id = store.episodeFramePicture(episode.id);
  return id ? artworkUrl(id) : null;
}

function framePictureUrl(store: LibraryStore, title: TitleRow): string | null {
  const id = store.framePicture(title.id);
  return id ? artworkUrl(id) : null;
}

function versionJson(store: LibraryStore, v: VersionRow, intros: IntroFinder) {
  const credits = v.episodeId ? store.credits(v) : undefined;
  return {
    id: v.id,
    fileName: v.fileName,
    path: v.path,
    size: v.size,
    durationSeconds: v.durationSeconds,
    width: v.width,
    height: v.height,
    audioTracks: v.audioTracks,
    subtitleTracks: v.subtitleTracks,
    sidecarSubtitles: v.sidecarSubtitles.map((s) => ({
      number: s.number,
      language: s.language,
      fileName: s.fileName,
      url: `/v1/versions/${v.id}/subtitles/${s.number}`,
    })),
    streamUrl: versionStreamUrl(v),
    subtitleOffsetMs: store.subtitleOffsetMs(v.id),
    intro: introJson(store, v),
    introStatus: intros.statusOf(v),
    credits: credits ? { startSeconds: credits.startSeconds, endSeconds: credits.endSeconds } : null,
    creditsStatus: intros.creditsStatusOf(v),
    postCreditsScene: credits?.postCreditsScene ?? false,
  };
}

/** Where the Episode Version's Intro is, for Skip intro; null for a Movie, or while not known (yet). */
function introJson(store: LibraryStore, v: VersionRow): { startSeconds: number; endSeconds: number } | null {
  if (!v.episodeId) return null;
  const intro = store.intro(v);
  return intro ? { startSeconds: intro.startSeconds, endSeconds: intro.endSeconds } : null;
}

/** A Movie is played and reported under /v1/titles/:id, an Episode under /v1/episodes/:id. */
function watchableKindOf(pathSegment: string): WatchableKind {
  return pathSegment === "titles" ? "movie" : "episode";
}

function noSuch(kind: WatchableKind): string {
  return kind === "movie" ? "No such Movie" : "No such Episode";
}

function isSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
