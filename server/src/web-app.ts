// The Web App: the Library in the browser of a phone or tablet on the home Wi-Fi, at the TV App's
// address (http://<Server>:8801) and at http://mytvflix.local. Its page reads the same /v1 API as the TV App; what only a browser
// needs is here, under /web.
//
// Who can use it:
// - Every browser must be approved once, whether or not "Only approved TVs" is on: it shows a
//   4-digit code, and the owner allows it on the settings page (see approved-tvs.ts).
// - Its token is in a cookie that scripts can't read (HttpOnly) and other web sites can't use
//   (SameSite=Strict). Requests that change something must also come from this page (Origin).
// - The page may only load what this Server serves, and never opens inside another site.
// - It is plain HTTP: a home Server has no name a browser would accept a certificate for. See ADR 7.
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { BROWSER_COOKIE, cookieOf, PAIRING_REQUEST_MS, TooManyRequestsError, type ApprovedTvs } from "./approved-tvs.js";
import { readJson, sendJson as sendHttpJson } from "./http-json.js";
import type { KeepAwake } from "./keep-awake.js";
import type { ApprovedTvRow, LibraryStore, VersionRow } from "./library-store.js";
import { PlaybackError, type Playback, type Playbacks } from "./playback.js";
import { subtitleTrackText } from "./probe.js";
import { sidecarText, toWebVtt } from "./subtitles.js";
import { APP_ICON, MANIFEST, PAGE, SCRIPT, STYLE } from "./web-app-page.js";
import { PLAYER_SCRIPT } from "./web-app-player.js";

export type WebAppOptions = {
  /** The Server's name. */
  name: string;
  /** The settings page's port, which a browser asking to be approved tells its owner. */
  settingsPort: () => number;
  store: LibraryStore;
  approvedTvs: ApprovedTvs;
  playbacks: Playbacks;
  keepAwake?: KeepAwake;
  /** Notes which approved browser made a request, for the settings page. */
  onSeen: (req: IncomingMessage, browserName: string) => void;
};

/** The cookie a browser's request to be approved is kept in while it waits. */
const ASKING_COOKIE = "mytvflix_asking";
/** As long as browsers keep a cookie; it starts again on every visit. */
const APPROVED_SECONDS = 400 * 24 * 60 * 60;

const HEADERS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const NO_STORE = { ...HEADERS, "Cache-Control": "no-store" };

const FILES: Record<string, { type: string; body: string | Buffer; headers?: OutgoingHttpHeaders }> = {
  "/": {
    type: "text/html; charset=utf-8",
    body: PAGE,
    headers: {
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; " +
        "manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
    },
  },
  "/web/app.js": { type: "text/javascript; charset=utf-8", body: SCRIPT },
  "/web/player.js": { type: "text/javascript; charset=utf-8", body: PLAYER_SCRIPT },
  "/web/app.css": { type: "text/css; charset=utf-8", body: STYLE },
  "/web/icon.png": { type: "image/png", body: APP_ICON },
  "/web/manifest.json": { type: "application/manifest+json", body: MANIFEST },
};

/** Handles a Web App request; false when the path isn't one of the Web App's. */
export function webApp({ name, settingsPort, store, approvedTvs, playbacks, keepAwake, onSeen }: WebAppOptions) {
  return async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    const path = url.pathname;
    if (path !== "/" && !path.startsWith("/web/")) return false;
    await handle(req, res, url);
    return true;
  };

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const path = url.pathname;
    const isGet = req.method === "GET" || req.method === "HEAD";
    const file = FILES[path];
    if (isGet && file) return send(req, res, file.type, file.body, { ...NO_STORE, ...file.headers });

    // A playback's playlist, pieces and subtitles: reached by its id (see playback.ts).
    const playbackRoute = /^\/web\/play\/([A-Za-z0-9_-]+)\/(.+)$/.exec(path);
    if (isGet && playbackRoute) {
      const playback = playbacks.get(playbackRoute[1]!);
      if (playback && !approvedTvs.isApproved(playback.browserId)) playbacks.end(playback);
      else if (playback) return sendPlayback(req, res, playback, playbackRoute[2]!, url.searchParams);
      return sendJson(res, 404, { error: "No such playback" });
    }

    if (!isGet && !isFromThisPage(req)) return sendJson(res, 403, { error: "This must come from the Web App itself." });

    if (path === "/web/pairing" && req.method === "POST") return ask(req, res);
    if (path === "/web/invitation" && req.method === "POST") return accept(req, res);
    if (path === "/web/pairing" && req.method === "GET") return collect(req, res);

    const browser = approvedTvs.browser(req);
    if (!browser) return sendJson(res, 401, { error: "approval-needed" });
    onSeen(req, browser.name);

    if (path === "/web/session" && req.method === "GET") {
      // The cookie's time starts again, so a browser in use never has to ask again.
      const token = cookieOf(req, BROWSER_COOKIE)!;
      return sendJson(res, 200, { server: name, browser: browser.name }, { "Set-Cookie": approvedCookie(token) });
    }
    if (path === "/web/play" && req.method === "POST") return play(req, res, browser);
    return sendJson(res, 404, { error: "Not found" });
  }

  /** The browser asks to be approved, or (the page was reloaded) is shown its code again. */
  async function ask(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (approvedTvs.browser(req)) return sendJson(res, 200, { status: "allowed" });
    const body = await readJson(req);
    const asking = cookieOf(req, ASKING_COOKIE);
    try {
      const request =
        (asking && approvedTvs.waitingBrowser(asking)) ||
        approvedTvs.requestFromBrowser(browserName(req.headers["user-agent"], body?.touch === true));
      return sendJson(res, 201, { code: request.code, name: request.name, server: name, settingsPort: settingsPort() }, {
        "Set-Cookie": cookie(ASKING_COOKIE, request.id, PAIRING_REQUEST_MS / 1000, "/web/pairing"),
      });
    } catch (error) {
      if (error instanceof TooManyRequestsError) return sendJson(res, 429, { error: "too-many-requests" });
      throw error;
    }
  }

  /** The browser came by the QR code on the owner's screen: it is approved at once. */
  async function accept(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJson(req);
    const browser = approvedTvs.browser(req);
    if (browser) return sendJson(res, 200, { status: "allowed" }); // scanned again: the invitation is left for another device
    const token =
      typeof body?.invitation === "string" &&
      approvedTvs.acceptInvitation(body.invitation, browserName(req.headers["user-agent"], body.touch === true));
    if (!token) return sendJson(res, 404, { error: "expired" });
    return sendJson(res, 200, { status: "allowed" }, { "Set-Cookie": approvedCookie(token) });
  }

  /** The browser asks whether it was allowed; if so, it gets its token, as a cookie. */
  function collect(req: IncomingMessage, res: ServerResponse): void {
    const asking = cookieOf(req, ASKING_COOKIE);
    const status = asking ? approvedTvs.statusOfBrowser(asking) : undefined;
    if (!status) return sendJson(res, 404, { error: "expired" });
    if (status.status !== "allowed") return sendJson(res, 200, status);
    return sendJson(res, 200, { status: "allowed" }, {
      "Set-Cookie": [approvedCookie(status.token), cookie(ASKING_COOKIE, "", 0, "/web/pairing")],
    });
  }

  async function play(req: IncomingMessage, res: ServerResponse, browser: ApprovedTvRow): Promise<void> {
    const body = await readJson(req);
    const version = typeof body?.versionId === "string" ? store.version(body.versionId) : undefined;
    if (!version) return sendJson(res, 404, { error: "This video is no longer in the Library." });
    const audio = body?.audio ?? 0;
    const startSeconds = body?.startSeconds ?? 0;
    if (!Number.isInteger(audio) || (audio as number) < 0 || (audio as number) >= Math.max(1, version.audioTracks.length)) {
      return sendJson(res, 400, { error: "No such audio track" });
    }
    if (typeof startSeconds !== "number" || !Number.isFinite(startSeconds) || startSeconds < 0) {
      return sendJson(res, 400, { error: "startSeconds must be seconds" });
    }
    try {
      const playback = await playbacks.start(browser.id, version, { audio: audio as number, startSeconds, hevc: body?.hevc === true });
      return sendJson(res, 201, {
        playlistUrl: `/web/play/${playback.id}/index.m3u8`,
        subtitles: subtitlesOf(version).map(({ key, language, label }) => ({ url: `/web/play/${playback.id}/subtitles/${key}.vtt`, language, label })),
      });
    } catch (error) {
      if (error instanceof PlaybackError) return sendJson(res, 422, { error: error.message });
      throw error;
    }
  }

  async function sendPlayback(req: IncomingMessage, res: ServerResponse, playback: Playback, file: string, query: URLSearchParams): Promise<void> {
    if (keepAwake) res.once("close", keepAwake.streamStarted()); // it is playing: stay awake
    if (file === "index.m3u8") return send(req, res, "application/vnd.apple.mpegurl", playback.playlist(), NO_STORE);
    const subtitle = /^subtitles\/([a-z]+-\d+)\.vtt$/.exec(file)?.[1];
    if (subtitle) {
      const found = subtitlesOf(playback.version).find((s) => s.key === subtitle);
      const text = found && (await found.text().catch(() => undefined));
      if (text === undefined) return sendJson(res, 404, { error: "No such subtitle" });
      // The player says which timing it means, as it moves the subtitles it already has by itself.
      const asked = Number(query.get("offset") ?? NaN);
      const timing = Number.isInteger(asked) && Math.abs(asked) <= 10_000 ? asked : store.subtitleOffsetMs(playback.version.id);
      const offsetMs = timing - (found!.inFile ? Math.round(playback.zero * 1000) : 0);
      return send(req, res, "text/vtt; charset=utf-8", toWebVtt(text, offsetMs), NO_STORE);
    }
    const second = /^pictures\/(\d{1,6})\.jpg$/.exec(file)?.[1];
    if (second) {
      const picture = await playback.picture(Number(second));
      if (!picture) return sendJson(res, 404, { error: "No such picture" });
      return send(req, res, "image/jpeg", picture, { ...HEADERS, "Cache-Control": "private, max-age=86400" });
    }
    const number = /^(\d{1,6})\.m4s$/.exec(file)?.[1];
    const piece = file === "init.mp4" ? playback.init() : number ? playback.piece(Number(number)) : undefined;
    if (!piece) return sendJson(res, 404, { error: "Not found" });
    try {
      return send(req, res, "video/mp4", await piece, NO_STORE);
    } catch {
      return sendJson(res, 503, { error: "Not ready: ask again." }); // stopped, or the browser moved elsewhere
    }
  }
}

type BrowserSubtitle = { key: string; inFile: boolean; language: string | null; label: string | null; text: () => Promise<string> };

/** Subtitles that are pictures (from discs), which have no text to show. */
const PICTURE_SUBTITLES = /^(hdmv_pgs_subtitle|dvd_subtitle|dvb_subtitle|xsub)$/;

/** The Version's subtitles that a browser can show: `.srt` files next to it first, then those in it. */
function subtitlesOf(version: VersionRow): BrowserSubtitle[] {
  return [
    ...version.sidecarSubtitles.map((s) => ({ key: `file-${s.number}`, inFile: false, language: s.language, label: s.fileName, text: () => sidecarText(s.absolutePath) })),
    ...version.subtitleTracks.flatMap((s, i) =>
      PICTURE_SUBTITLES.test(s.codec) ? [] : [{ key: `track-${i}`, inFile: true, language: s.language, label: null, text: () => subtitleTrackText(version.absolutePath, i) }],
    ),
  ];
}

/** What the settings page calls this browser. An iPad says it is a Mac, but a Mac has no touch screen. */
function browserName(userAgent = "", touch: boolean): string {
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touch)) return "iPad";
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? "Android phone" : "Android tablet";
  if (/Macintosh/.test(userAgent)) return "Browser on a Mac";
  if (/Windows/.test(userAgent)) return "Browser on Windows";
  return "A browser";
}

/** Changes are JSON sent by this page: other web sites can't make a browser send that with this Origin. */
function isFromThisPage(req: IncomingMessage): boolean {
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return false;
  return req.headers.origin?.toLowerCase() === `http://${req.headers.host?.toLowerCase()}`;
}

function approvedCookie(token: string): string {
  return cookie(BROWSER_COOKIE, token, APPROVED_SECONDS, "/");
}

function cookie(name: string, value: string, maxAgeSeconds: number, path: string): string {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Strict`;
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: OutgoingHttpHeaders = {}): void {
  if (res.destroyed) return;
  sendHttpJson(res, status, body, { ...NO_STORE, ...headers });
}

function send(req: IncomingMessage, res: ServerResponse, type: string, body: string | Buffer, headers: OutgoingHttpHeaders): void {
  if (res.destroyed) return; // the browser stopped waiting
  res.writeHead(200, { "Content-Type": type, "Content-Length": Buffer.byteLength(body), ...headers });
  res.end(req.method === "HEAD" ? undefined : body);
}
