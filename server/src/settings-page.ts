// The settings page (http://localhost:8800): add and remove Media Folders, set the TMDB
// key, and see the Library status. The `mytvflix` command uses the same local API to see
// whether the Server runs (GET /api/status) and to stop it (POST /api/quit). It has its own listener bound to 127.0.0.1, and on top
// of that refuses every request that does not come from this computer for this page:
// - the connection must come from a loopback address;
// - the Host header must be localhost/127.0.0.1/[::1] with this port, which stops a web
//   page from reaching it through DNS rebinding;
// - changes must be JSON (or, to install the TV App, an Android app file), and an Origin header
//   (sent by browsers) must be this page, which stops other web pages from posting forms to it (CSRF).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApprovedTvs } from "./approved-tvs.js";
import type { Autostart } from "./autostart.js";
import type { CheckResult } from "./doctor.js";
import { isLoopbackAddress } from "./home-network.js";
import type { KeepAwakeStatus } from "./keep-awake.js";
import type { RecentTv } from "./recent-tvs.js";
import { readJson, sendJson as sendHttpJson } from "./http-json.js";
import { SettingsError, type ServerSettings } from "./settings.js";
import { qrSvg } from "./qr-code.js";
import { TvInstallError, type TvInstall } from "./tv-install.js";
import { UpdateError, type ReleaseCheck } from "./updates.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The running Server, as `GET /api/status` describes it under `server`. */
export type ServerInfo = {
  /** The id it announces on the Wi-Fi, which the TV App remembers. */
  id: string;
  name: string;
  version: string;
  /** Process id of the Server. */
  pid: number;
  /** Port of the API for the TV App. */
  port: number;
  /** The program running the Server (node, or MyTvFlix.exe): what a firewall rule names. */
  program: string;
  /** Where it keeps its settings and Library (`mytvflix update` restarts it with the same one). */
  dataFolder: string;
  /** Where the TV App can reach the Server, for example http://192.168.1.8:8801 (one per network). */
  tvAppAddresses: string[];
  /** Where a phone or tablet can open the Web App, the best one first. */
  webAppAddresses: string[];
};

export type SettingsPageOptions = {
  /** The port the page is served on. */
  port: () => number;
  server: () => ServerInfo;
  /** Stops the Server, for `POST /api/quit`; without it, quitting is not offered. */
  onQuit?: () => void;
  /** The TVs that reached the Server recently, most recent first. */
  tvs: () => RecentTv[];
  /** The recent log, oldest line first. */
  log: () => string[];
  /** Start at login, and the command it starts; without it, the switch is not offered. */
  autostart?: StartAtLogin;
  /** Keeping the computer awake while the TV plays; without it, the switch is not offered. */
  keepAwake?: { status(): KeepAwakeStatus; setEnabled(on: boolean): void };
  /** Runs the doctor's checks; without it, they are not offered. */
  doctor?: () => Promise<CheckResult[]>;
  /** Installs the TV App on a TV over the Wi-Fi; without it, that is not offered. */
  tvInstall?: TvInstall;
  /** Only approved TVs: the switch, the TVs asking to watch, and the TVs allowed to. */
  approvedTvs?: ApprovedTvs;
  /** Checking for a newer MyTvFlix, and updating this Server; without it, neither is offered. */
  releaseCheck?: ReleaseCheck;
};

export type StartAtLogin = { autostart: Autostart; command: string[] };

/** Handles one settings-page request. */
export function settingsPage(
  settings: ServerSettings,
  { port, server, onQuit, tvs, log, autostart, keepAwake, doctor, tvInstall, approvedTvs, releaseCheck }: SettingsPageOptions,
) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!isFromThisComputer(req, port())) {
      return sendJson(res, 403, { error: "The settings page only works on the Server itself." });
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = req.method ?? "GET";

    if (method === "GET" && path === "/") return sendPage(res);
    if (method === "GET" && path === "/api/settings") {
      return sendJson(res, 200, { mediaFolders: settings.mediaFolderStatus(), tmdbKey: settings.tmdbKeyStatus() });
    }
    if (method === "GET" && path === "/api/status") {
      return sendJson(res, 200, { ...settings.status(), server: server(), update: releaseCheck?.status() ?? null });
    }
    // Updates: the release check's switch, Check now, and (Windows) Update.
    if (releaseCheck && (path === "/api/update" || path.startsWith("/api/update/"))) {
      if (method === "GET" && path === "/api/update") return sendJson(res, 200, releaseCheck.status());
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const body = await readJson(req);
      if (method === "PUT" && path === "/api/update") {
        if (typeof body?.on !== "boolean") return sendJson(res, 400, { error: 'Send { "on": true } or { "on": false }.' });
        releaseCheck.setEnabled(body.on);
        return sendJson(res, 200, releaseCheck.status());
      }
      if (method === "POST" && path === "/api/update/check") {
        await releaseCheck.checkNow();
        return sendJson(res, 200, releaseCheck.status());
      }
      if (method === "POST" && path === "/api/update/install") {
        try {
          return sendJson(res, 202, { message: await releaseCheck.install() });
        } catch (error) {
          if (!(error instanceof UpdateError)) throw error;
          return sendJson(res, 400, { error: error.fix ? `${error.message} ${error.fix}` : error.message });
        }
      }
    }
    if (method === "GET" && path === "/api/tvs") return sendJson(res, 200, { items: tvs() });
    if (method === "GET" && path === "/api/log") return sendJson(res, 200, { lines: log() });
    if (method === "GET" && path === "/api/autostart" && autostart) return sendJson(res, 200, await autostart.autostart.status());
    if (method === "PUT" && path === "/api/autostart" && autostart) {
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const body = await readJson(req);
      if (typeof body?.on !== "boolean") return sendJson(res, 400, { error: 'Send { "on": true } or { "on": false }.' });
      try {
        if (body.on) await autostart.autostart.enable(autostart.command);
        else await autostart.autostart.disable();
      } catch (error) {
        return sendJson(res, 500, { error: `Couldn't change start at login: ${(error as Error).message}` });
      }
      return sendJson(res, 200, await autostart.autostart.status());
    }
    if (method === "GET" && path === "/api/doctor" && doctor) return sendJson(res, 200, { checks: await doctor() });
    if (method === "GET" && path === "/api/keep-awake" && keepAwake) return sendJson(res, 200, keepAwake.status());
    if (method === "PUT" && path === "/api/keep-awake" && keepAwake) {
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const body = await readJson(req);
      if (typeof body?.on !== "boolean") return sendJson(res, 400, { error: 'Send { "on": true } or { "on": false }.' });
      keepAwake.setEnabled(body.on);
      return sendJson(res, 200, keepAwake.status());
    }
    // A QR code that opens the Web App on a phone or tablet and lets it in, once.
    if (approvedTvs && method === "POST" && path === "/api/web-app/invitation") {
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const [address] = server().webAppAddresses;
      if (!address) return sendJson(res, 409, { error: "This computer isn't on a network." });
      const { secret, expiresAt } = approvedTvs.invite();
      const url = `${address}/#allow=${secret}`; // after the #, so it is never sent in an address or logged
      return sendJson(res, 201, { url, address, svg: qrSvg(url), expiresAt: new Date(expiresAt).toISOString() });
    }
    // Only approved TVs: allowing and removing TVs happens here only, never on the TV App port.
    if (approvedTvs && (path === "/api/approved-tvs" || path.startsWith("/api/approved-tvs/"))) {
      const state = () => ({ on: approvedTvs.enabled, pending: approvedTvs.pending(), approved: approvedTvs.approved() });
      if (method === "GET" && path === "/api/approved-tvs") return sendJson(res, 200, state());
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const body = await readJson(req);
      if (method === "PUT" && path === "/api/approved-tvs") {
        if (typeof body?.on !== "boolean") return sendJson(res, 400, { error: 'Send { "on": true } or { "on": false }.' });
        approvedTvs.setEnabled(body.on);
        return sendJson(res, 200, state());
      }
      const answer = /^\/api\/approved-tvs\/requests\/([A-Za-z0-9_-]+)$/.exec(path);
      if (method === "POST" && answer) {
        if (typeof body?.allow !== "boolean") return sendJson(res, 400, { error: 'Send { "allow": true } or { "allow": false }.' });
        if (!approvedTvs.answer(answer[1]!, body.allow)) {
          return sendJson(res, 404, { error: "That device isn't asking any more: its request ran out (after 5 minutes), or was answered." });
        }
        return sendJson(res, 200, state());
      }
      const remove = /^\/api\/approved-tvs\/([A-Za-z0-9_-]+)$/.exec(path);
      if (method === "DELETE" && remove) {
        if (!approvedTvs.remove(remove[1]!)) return sendJson(res, 404, { error: "That device isn't approved." });
        return sendJson(res, 200, state());
      }
    }
    if (method === "GET" && path === "/api/tv" && tvInstall) return sendJson(res, 200, await tvInstall.status());
    if (method === "POST" && path === "/api/tv/pair" && tvInstall) {
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const body = await readJson(req);
      const [status, answer] = await askTv(() => tvInstall.pair(String(body?.address ?? ""), String(body?.code ?? "")));
      return sendJson(res, status, answer);
    }
    // Installs the TV App of this Server's version, from GitHub Releases. (A TV App file of your own:
    // mytvflix tv install --apk <file>.)
    if (method === "POST" && path === "/api/tv/install" && tvInstall) {
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const body = await readJson(req);
      return sendJson(res, ...(await askTv(() => tvInstall.install(undefined, String(body?.address ?? "")))));
    }
    if (method === "POST" && path === "/api/quit" && onQuit) {
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      res.once("finish", onQuit); // after the answer has gone
      return sendJson(res, 202, { stopping: true });
    }

    const isChange = method === "POST" || method === "PUT" || method === "DELETE";
    if (isChange && (path === "/api/media-folders" || path === "/api/tmdb-key")) {
      if (!isSameOriginJson(req, port())) {
        return sendJson(res, 403, { error: "Changes must come from the settings page itself." });
      }
      const body = await readJson(req);
      if (!body) return sendJson(res, 400, { error: "Send a JSON object." });
      try {
        if (path === "/api/media-folders" && method === "POST") {
          await settings.addMediaFolder(String(body.path ?? ""));
          return sendJson(res, 201, { mediaFolders: settings.mediaFolderStatus() });
        }
        if (path === "/api/media-folders" && method === "DELETE") {
          if (!settings.removeMediaFolder(String(body.path ?? ""))) {
            return sendJson(res, 404, { error: "That is not a Media Folder." });
          }
          return sendJson(res, 200, { mediaFolders: settings.mediaFolderStatus() });
        }
        if (path === "/api/tmdb-key" && method === "PUT") {
          settings.setTmdbKey(String(body.key ?? ""));
          return sendJson(res, 200, { tmdbKey: settings.tmdbKeyStatus() });
        }
      } catch (error) {
        if (error instanceof SettingsError) return sendJson(res, 400, { error: error.message });
        throw error;
      }
    }
    sendJson(res, 404, { error: "Not found" });
  };
}

function isFromThisComputer(req: IncomingMessage, port: number): boolean {
  return isLoopbackAddress(req.socket.remoteAddress) && isLocalHost(req.headers.host, port);
}

function isLocalHost(host: string | undefined, port: number): boolean {
  const match = host && /^(.+):(\d+)$/.exec(host.toLowerCase());
  return !!match && LOCAL_HOSTS.has(match[1]!) && Number(match[2]) === port;
}

function isSameOriginJson(req: IncomingMessage, port: number): boolean {
  return isSameOrigin(req, port, /^application\/json\b/i);
}

function isSameOrigin(req: IncomingMessage, port: number, contentType: RegExp): boolean {
  if (!contentType.test(req.headers["content-type"] ?? "")) return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  const match = /^http:\/\/(.+)$/.exec(origin.toLowerCase());
  return !!match && isLocalHost(match[1], port);
}

/** What the TV (or adb) said, as a status and answer: the message, or the error and what to do about it. */
async function askTv(action: () => Promise<string>): Promise<[number, unknown]> {
  try {
    return [200, { message: await action() }];
  } catch (error) {
    if (!(error instanceof TvInstallError)) throw error;
    return [400, { error: error.fix ? `${error.message} ${error.fix}` : error.message }];
  }
}

/** Settings answers are never cached: they change as the page is used. */
function sendJson(res: ServerResponse, status: number, body: unknown): void {
  sendHttpJson(res, status, body, { "Cache-Control": "no-store" });
}

function sendPage(res: ServerResponse): void {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(PAGE),
    "Cache-Control": "no-store",
    // Inline script and style only; never shown inside another site's frame.
    "Content-Security-Policy":
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  res.end(PAGE);
}

// Plain HTML and a little JavaScript. Everything shown comes from the JSON API and is
// put on the page with textContent, so file names can never inject markup.
/** TMDB's logo (themoviedb.org/about/logos-attribution), shown with its notice as TMDB's terms ask. */
// The MyTvFlix mark (the TV App's logo: a screen with a play button, on a stand), in the heading
// and as the tab's icon. The play button is a hole, so the page shows through it.
const LOGO_PATH = "M26 16h68a18 18 0 0 1 18 18v36a18 18 0 0 1-18 18H26A18 18 0 0 1 8 70V34a18 18 0 0 1 18-18ZM50 37v30l26-15ZM44 98h32a4 4 0 0 1 0 8H44a4 4 0 0 1 0-8Z";
const LOGO_MARK = `<svg aria-hidden="true" viewBox="0 0 120 120"><path fill="currentColor" fill-rule="evenodd" d="${LOGO_PATH}"/></svg>`;
const FAVICON = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path fill="#e8a33d" fill-rule="evenodd" d="${LOGO_PATH}"/></svg>`)}`;

const TMDB_LOGO = `<svg role="img" aria-label="TMDB" height="12" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 273.42 35.52"><defs><linearGradient id="tmdb-gradient" y1="17.76" x2="273.42" y2="17.76" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#90cea1"/><stop offset="0.56" stop-color="#3cbec9"/><stop offset="1" stop-color="#00b3e5"/></linearGradient></defs><title>The Movie Database (TMDB)</title><path fill="url(#tmdb-gradient)" d="M191.85,35.37h63.9A17.67,17.67,0,0,0,273.42,17.7h0A17.67,17.67,0,0,0,255.75,0h-63.9A17.67,17.67,0,0,0,174.18,17.7h0A17.67,17.67,0,0,0,191.85,35.37ZM10.1,35.42h7.8V6.92H28V0H0v6.9H10.1Zm28.1,0H46V8.25h.1L55.05,35.4h6L70.3,8.25h.1V35.4h7.8V0H66.45l-8.2,23.1h-.1L50,0H38.2ZM89.14.12h11.7a33.56,33.56,0,0,1,8.08,1,18.52,18.52,0,0,1,6.67,3.08,15.09,15.09,0,0,1,4.53,5.52,18.5,18.5,0,0,1,1.67,8.25,16.91,16.91,0,0,1-1.62,7.58,16.3,16.3,0,0,1-4.38,5.5,19.24,19.24,0,0,1-6.35,3.37,24.53,24.53,0,0,1-7.55,1.15H89.14Zm7.8,28.2h4a21.66,21.66,0,0,0,5-.55A10.58,10.58,0,0,0,110,26a8.73,8.73,0,0,0,2.68-3.35,11.9,11.9,0,0,0,1-5.08,9.87,9.87,0,0,0-1-4.52,9.17,9.17,0,0,0-2.63-3.18A11.61,11.61,0,0,0,106.22,8a17.06,17.06,0,0,0-4.68-.63h-4.6ZM133.09.12h13.2a32.87,32.87,0,0,1,4.63.33,12.66,12.66,0,0,1,4.17,1.3,7.94,7.94,0,0,1,3,2.72,8.34,8.34,0,0,1,1.15,4.65,7.48,7.48,0,0,1-1.67,5,9.13,9.13,0,0,1-4.43,2.82V17a10.28,10.28,0,0,1,3.18,1,8.51,8.51,0,0,1,2.45,1.85,7.79,7.79,0,0,1,1.57,2.62,9.16,9.16,0,0,1,.55,3.2,8.52,8.52,0,0,1-1.2,4.68,9.32,9.32,0,0,1-3.1,3A13.38,13.38,0,0,1,152.32,35a22.5,22.5,0,0,1-4.73.5h-14.5Zm7.8,14.15h5.65a7.65,7.65,0,0,0,1.78-.2,4.78,4.78,0,0,0,1.57-.65,3.43,3.43,0,0,0,1.13-1.2,3.63,3.63,0,0,0,.42-1.8A3.3,3.3,0,0,0,151,8.6a3.42,3.42,0,0,0-1.23-1.13A6.07,6.07,0,0,0,148,6.9a9.9,9.9,0,0,0-1.85-.18h-5.3Zm0,14.65h7a8.27,8.27,0,0,0,1.83-.2,4.67,4.67,0,0,0,1.67-.7,3.93,3.93,0,0,0,1.23-1.3,3.8,3.8,0,0,0,.47-1.95,3.16,3.16,0,0,0-.62-2,4,4,0,0,0-1.58-1.18,8.23,8.23,0,0,0-2-.55,15.12,15.12,0,0,0-2.05-.15h-5.9Z"/></svg>`;

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MyTvFlix Server settings</title>
<link rel="icon" href="${FAVICON}">
<style>
  :root { color-scheme: light dark; --muted: #777; --line: #8884; --accent: #e50914; --brand: #b06f10; }
  @media (prefers-color-scheme: dark) { :root { --brand: #e8a33d; } }
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 52rem; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.6rem; margin-bottom: 0.2rem; display: flex; align-items: center; gap: 0.5rem; letter-spacing: -0.02em; }
  h1 span { color: var(--brand); } h1 svg { height: 1.4em; width: 1.4em; color: var(--brand); flex: none; }
  h2 { font-size: 1.15rem; margin-top: 2rem; border-bottom: 1px solid var(--line); padding-bottom: 0.3rem; }
  .muted { color: var(--muted); }
  ul.folders { list-style: none; padding: 0; }
  ul.folders li { display: flex; gap: 0.6rem; align-items: center; padding: 0.4rem 0; border-bottom: 1px solid var(--line); }
  ul.folders code { flex: 1; word-break: break-all; }
  form { display: flex; gap: 0.5rem; margin-top: 0.6rem; }
  input[type=text], input[type=password] { flex: 1; font: inherit; padding: 0.4rem 0.5rem; }
  button { font: inherit; padding: 0.4rem 0.9rem; cursor: pointer; }
  .error { color: var(--accent); min-height: 1.4em; margin: 0.3rem 0 0; }
  .done { color: #2a9d4b; min-height: 1.4em; margin: 0.3rem 0 0; }
  details summary { cursor: pointer; margin: 0.4rem 0; } ol li { margin: 0.2rem 0; }
  .counts { display: flex; gap: 2rem; flex-wrap: wrap; }
  .counts div { font-size: 1.6rem; font-weight: 600; } .counts small { display: block; font-size: 0.8rem; font-weight: 400; color: var(--muted); }
  table { border-collapse: collapse; width: 100%; } td, th { text-align: left; padding: 0.25rem 0.5rem 0.25rem 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  td code { word-break: break-all; }
  table.facts th { width: 11rem; font-weight: 400; color: var(--muted); }
  ul.checks { list-style: none; padding: 0; } ul.checks li { padding: 0.35rem 0; border-bottom: 1px solid var(--line); }
  ul.checks .mark { display: inline-block; width: 1.4rem; font-weight: 700; } ul.checks .fix { display: block; margin-left: 1.4rem; color: var(--muted); }
  .check-ok .mark { color: #2a9d4b; } .check-warn .mark { color: #d38b00; } .check-fail .mark { color: var(--accent); }
  pre.log { max-height: 18rem; overflow: auto; font-size: 0.8rem; padding: 0.6rem; border: 1px solid var(--line); white-space: pre-wrap; word-break: break-all; }
  .banner { border: 1px solid var(--brand); border-left-width: 4px; border-radius: 6px; padding: 0.6rem 0.9rem; margin: 1rem 0; }
  .banner p { margin: 0.3rem 0 0; } .banner .done, .banner .error { min-height: 0; }
  .label { display: inline-block; font-size: 0.75rem; font-weight: 600; padding: 0 0.45rem; border-radius: 999px; border: 1px solid currentColor; color: #d38b00; margin-left: 0.3rem; }
  [hidden] { display: none !important; } /* also what has a display of its own */
  .qr { display: flex; gap: 1.2rem; align-items: center; flex-wrap: wrap; margin: 1rem 0; } .qr img { width: 13rem; height: 13rem; border-radius: 10px; }
  code.address { font-size: 1.15rem; font-weight: 600; color: var(--brand); }
  td button { padding: 0.1rem 0.6rem; }
  footer { margin-top: 3rem; padding-top: 0.8rem; border-top: 1px solid var(--line); font-size: 0.85rem; display: flex; gap: 0.8rem; align-items: center; }
</style>
</head>
<body>
<h1>${LOGO_MARK}<b>MyTv<span>Flix</span> Server</b></h1>
<p class="muted">Settings for this Server. This page only opens on the Server itself.</p>
<div id="update-banner" class="banner" hidden>
  <span id="update-text"></span>
  <button type="button" id="update-now" hidden>Update now</button>
  <a id="update-notes" target="_blank" rel="noopener noreferrer">What's new</a>
  <p class="done" id="update-message" role="status"></p>
</div>

<h2>Server</h2>
<table class="facts"><tbody id="server-facts"></tbody></table>

<h2>TVs</h2>
<p class="muted">TVs (and other devices) that reached this Server since it started, most recent first.</p>
<table id="tvs-table" hidden><thead><tr><th>TV</th><th>Address</th><th>TV App</th><th>Last seen</th><th></th></tr></thead><tbody id="tvs"></tbody></table>
<p id="no-tvs" class="muted">No TV has reached this Server since it started: open MyTvFlix on the TV.</p>
<p class="error" id="tv-update"></p>

<div id="browsers-section" hidden>
<h2>Phones and tablets</h2>
<p class="muted">Watch on an iPad, iPhone or Android device on this Wi-Fi, in its browser. A device you haven't allowed can't open the Web App.</p>
<button type="button" id="show-qr">Connect with a QR code</button>
<div id="qr" class="qr" hidden>
  <img id="qr-image" alt="QR code that opens the Web App">
  <div><p><b id="qr-heading">Point the camera of your iPad or phone at it</b></p>
  <p class="muted" id="qr-detail"></p>
  <button type="button" id="hide-qr">Close</button></div>
</div>
<p>Or type this address: <code id="web-app-address" class="address"></code></p>
<p class="muted">Then it shows a 4-digit code: check it matches, and select Allow here. <span id="web-app-other"></span></p>
<ul class="checks" id="pending-browsers"></ul>
<table id="browsers-table" hidden><thead><tr><th>Allowed device</th><th>Last seen</th><th></th></tr></thead><tbody id="browsers"></tbody></table>
<p class="error" id="browsers-error" role="alert"></p>
</div>

<div id="approved-section" hidden>
<h2>Only approved TVs</h2>
<p class="muted">Off: any TV or app on this Wi-Fi can watch. On: only the TVs you allow here can watch. A new TV then shows a 4-digit code: check it matches, and select Allow. Other apps (such as VLC) can't watch while this is on. Phones and tablets always need to be allowed, above.</p>
<label><input type="checkbox" id="only-approved"> Only approved TVs can watch</label>
<ul class="checks" id="pending-tvs"></ul>
<table id="approved-table" hidden><thead><tr><th>Approved TV</th><th>TV App</th><th>Last seen</th><th></th></tr></thead><tbody id="approved-tvs"></tbody></table>
<p id="no-approved" class="muted" hidden>No TV is approved yet: open MyTvFlix on the TV, and allow it here.</p>
<p class="error" id="approved-error" role="alert"></p>
</div>

<h2>Media Folders</h2>
<p class="muted">Folders whose Movies and Series make up the Library. Subfolders are included.</p>
<ul class="folders" id="folders"></ul>
<p id="no-folders" class="muted" hidden>No Media Folders yet: add one to start the Library.</p>
<form id="add-folder">
  <input type="text" id="folder-path" placeholder="Full path, for example D:\\Movies or /Users/you/Movies" aria-label="Folder path" autocomplete="off">
  <button type="submit">Add folder</button>
</form>
<p class="error" id="folder-error" role="alert"></p>

<h2>TMDB key</h2>
<p class="muted">A free key from themoviedb.org (Settings → API: the API key or the API Read Access Token) gives posters and details.</p>
<p id="key-status"></p>
<form id="set-key">
  <input type="password" id="key" placeholder="Paste the TMDB key" aria-label="TMDB key" autocomplete="off">
  <button type="submit">Save key</button>
  <button type="button" id="remove-key" hidden>Remove key</button>
</form>
<p class="error" id="key-error" role="alert"></p>

<h2>Library status</h2>
<p id="scan"></p>
<p id="intros" hidden></p>
<div class="counts">
  <div><span id="movies">–</span><small>Movies</small></div>
  <div><span id="series">–</span><small>Series</small></div>
  <div><span id="episodes">–</span><small>Episodes</small></div>
  <div><span id="without-match">–</span><small>Titles without a Match</small></div>
</div>
<div id="unreadable-section" hidden>
  <h2>Files that couldn't be read</h2>
  <p class="muted">These files are damaged or are not video files. Replace or remove them.</p>
  <table><tbody id="unreadable"></tbody></table>
</div>
<div id="unmatched-section" hidden>
  <h2>Files without a Match</h2>
  <p class="muted">TMDB found nothing for the name taken from these files. Rename them to "Title (Year)" for a Movie or "Series Name S01E02" for an Episode.</p>
  <table><thead><tr><th>Taken for</th><th>File</th></tr></thead><tbody id="unmatched"></tbody></table>
</div>

<div id="updates-section" hidden>
<h2>Updates</h2>
<p class="muted">Once a day, this Server asks GitHub for the number of the latest MyTvFlix version, and this page says when a newer one is out. It sends nothing else: nothing about your Library, your TVs or you.</p>
<label><input type="checkbox" id="update-check"> Check for new versions</label>
<button type="button" id="check-now">Check now</button>
<p id="update-detail" class="muted"></p>
<p class="error" id="update-error" role="alert"></p>
</div>

<div id="autostart-section" hidden>
<h2>Start at login</h2>
<p class="muted">Starts this Server in the background whenever you log in to this computer, so the TV always finds it. Turning it on or off changes the next login only: the Server running now keeps running.</p>
<label><input type="checkbox" id="autostart"> Start MyTvFlix when I log in</label>
<p id="autostart-detail" class="muted"></p>
<p class="error" id="autostart-error" role="alert"></p>
</div>

<div id="keep-awake-section" hidden>
<h2>Keep awake</h2>
<p class="muted">While the TV is playing, and for 5 minutes after, this computer doesn't go to sleep by itself. Closing a laptop's lid still puts it to sleep, unless the computer is set to allow that (on a Mac: plugged in with a display connected; on Windows: "When I close the lid: Do nothing" while plugged in).</p>
<label><input type="checkbox" id="keep-awake"> Keep this computer awake while the TV is playing</label>
<p id="keep-awake-detail" class="muted"></p>
<p class="error" id="keep-awake-error" role="alert"></p>
</div>

<div id="doctor-section" hidden>
<h2>Doctor</h2>
<p class="muted">What could stop the TV finding or playing from this Server, and how to fix it.</p>
<ul class="checks" id="checks"></ul>
<button type="button" id="check-again">Check again</button>
</div>

<div id="tv-install-section" hidden>
<h2>Install the TV App</h2>
<p class="muted">Install or update the TV App on a Google TV from this computer, over the Wi-Fi. An update keeps the TV App's saved Server and choices.</p>
<p class="error" id="adb-missing" hidden></p>
<div id="tv-install-forms" hidden>
<details>
<summary>First time with this TV</summary>
<ol>
  <li>On the TV: <b>Settings → System → About</b>, then select <b>Android TV OS build</b> 7 times, until it says you are a developer.</li>
  <li><b>Settings → System → Developer options → Wireless debugging</b>: turn it on. The TV and this computer must be on the same Wi-Fi.</li>
  <li>Select <b>Pair device with pairing code</b>, and enter the IP address &amp; Port and the code the TV shows:</li>
</ol>
<form id="tv-pair">
  <input type="text" id="pair-address" placeholder="IP address &amp; Port, e.g. 192.168.1.20:37045" aria-label="Pairing address" autocomplete="off">
  <input type="text" id="pair-code" placeholder="6-digit code" aria-label="Pairing code" inputmode="numeric" autocomplete="off" style="flex: 0 0 8rem">
  <button type="submit" id="pair-button">Pair</button>
</form>
<p class="done" id="pair-message" role="status"></p>
</details>
<p>Then enter the <b>IP address &amp; Port</b> shown on the TV's Wireless debugging screen (not the pairing one: it changes when the TV restarts), and select Install.</p>
<form id="tv-install">
  <input type="text" id="install-address" placeholder="IP address &amp; Port, e.g. 192.168.1.20:41235" aria-label="TV address" autocomplete="off">
  <button type="submit" id="install-button">Install</button>
</form>
<p class="done" id="install-message" role="status"></p>
</div>
</div>

<h2>Log</h2>
<p class="muted">What the Server has logged lately (the last 200 lines).</p>
<pre class="log" id="log"></pre>

<script>
const $ = (id) => document.getElementById(id);

async function call(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong (" + response.status + ").");
  return data;
}

function showFolders(folders) {
  const list = $("folders");
  list.replaceChildren();
  $("no-folders").hidden = folders.length > 0;
  for (const folder of folders) {
    const item = document.createElement("li");
    const path = document.createElement("code");
    path.textContent = folder.path;
    item.append(path);
    if (!folder.available) {
      const note = document.createElement("span");
      note.className = "error";
      note.textContent = "can't be read (unplugged?)";
      item.append(note);
    }
    const remove = document.createElement("button");
    remove.textContent = "Remove";
    remove.onclick = async () => {
      if (!confirm("Remove " + folder.path + "? Its Movies and Series leave the Library (no files are deleted).")) return;
      try { showFolders((await call("DELETE", "/api/media-folders", { path: folder.path })).mediaFolders); refreshStatus(); }
      catch (error) { $("folder-error").textContent = error.message; }
    };
    item.append(remove);
    list.append(item);
  }
}

function showKey(key) {
  $("key-status").textContent = key.set
    ? "A key is saved" + (key.ending ? " (ending in " + key.ending + ")" : "") + ". Paste a new one to replace it."
    : "No key yet: Titles show a picture taken from the Movie or Episode instead of a poster.";
  $("remove-key").hidden = !key.set;
}

function fillTable(body, rows) {
  body.replaceChildren();
  for (const cells of rows) {
    const row = document.createElement("tr");
    for (const [text, isPath] of cells) {
      const cell = document.createElement("td");
      const inner = document.createElement(isPath ? "code" : "span");
      inner.textContent = text;
      cell.append(inner);
      row.append(cell);
    }
    body.append(row);
  }
}

function showAutostart(state) {
  $("autostart-section").hidden = false;
  $("autostart").checked = state.state !== "off";
  $("autostart-detail").textContent =
    state.state === "off" ? "Off: start the Server yourself after logging in (mytvflix start)."
    : state.state === "on" ? "On (" + state.where + ")."
    : "Set, but it can't start the Server: " + state.missing + " no longer exists. Turn it off and on again to fix it.";
}

$("autostart").onchange = async () => {
  $("autostart-error").textContent = "";
  try { showAutostart(await call("PUT", "/api/autostart", { on: $("autostart").checked })); }
  catch (error) { $("autostart-error").textContent = error.message; $("autostart").checked = !$("autostart").checked; }
};

function showKeepAwake(state) {
  $("keep-awake-section").hidden = false;
  $("keep-awake").checked = state.enabled;
  $("keep-awake-detail").textContent =
    !state.available ? "This computer has no way to be kept awake (its tool is missing)."
    : state.holding ? "The TV is playing: this computer is being kept awake."
    : state.enabled ? "Nothing is playing now." : "Off: this computer can sleep while the TV plays.";
}

$("keep-awake").onchange = async () => {
  $("keep-awake-error").textContent = "";
  try { showKeepAwake(await call("PUT", "/api/keep-awake", { on: $("keep-awake").checked })); }
  catch (error) { $("keep-awake-error").textContent = error.message; $("keep-awake").checked = !$("keep-awake").checked; }
};

async function refreshKeepAwake() {
  try {
    const response = await fetch("/api/keep-awake");
    if (response.ok) showKeepAwake(await response.json());
  } catch (error) { /* the Server is stopping */ }
}

async function runDoctor() {
  $("check-again").disabled = true;
  try {
    const response = await fetch("/api/doctor");
    if (!response.ok) return;
    const { checks } = await response.json();
    $("doctor-section").hidden = false;
    $("checks").replaceChildren(...checks.map((c) => {
      const item = document.createElement("li");
      item.className = "check-" + c.status;
      const mark = document.createElement("span");
      mark.className = "mark";
      mark.textContent = { ok: "✓", warn: "!", fail: "✗" }[c.status];
      const text = document.createElement("span");
      text.textContent = c.check + ": " + c.detail;
      item.append(mark, text);
      if (c.fix) {
        const fix = document.createElement("span");
        fix.className = "fix";
        fix.textContent = "Fix: " + c.fix;
        item.append(fix);
      }
      return item;
    }));
  } catch (error) { /* the Server is stopping */ }
  finally { $("check-again").disabled = false; }
}
$("check-again").onclick = runDoctor;

let serverVersion = null;

function showServer(server) {
  serverVersion = server.version;
  const [address, ...others] = server.webAppAddresses;
  $("web-app-address").textContent = address || "This computer isn't on a network.";
  $("web-app-other").textContent = others.length > 0 ? "If the address doesn't open, try " + others.join(" or ") + "." : "";
  const facts = [["Name", server.name], ["Version", server.version]];
  for (const address of server.tvAppAddresses) facts.push(["TV App address", address]);
  facts.push(["Process", String(server.pid)]);
  $("server-facts").replaceChildren(...facts.map(([label, value]) => {
    const row = document.createElement("tr");
    const head = document.createElement("th");
    head.textContent = label;
    const cell = document.createElement("td");
    cell.textContent = value;
    row.append(head, cell);
    return row;
  }));
}

function ago(iso) {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return Math.round(seconds / 60) + " min ago";
  return new Date(iso).toLocaleString();
}

/** Whether version a (such as 0.10.0) is newer than b (0.9.2); a pre-release (0.3.0-rc.1) comes before its release. */
function isNewer(a, b) {
  const parts = (v) => v.split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return !a.includes("-") && b.includes("-");
}

/** The TV App's version, marked when it doesn't match this Server's. */
function tvAppCell(appVersion) {
  const cell = document.createElement("td");
  cell.append(appVersion || "–");
  if (appVersion && serverVersion && appVersion !== serverVersion) {
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = isNewer(appVersion, serverVersion) ? "Newer than this Server" : "Out of date";
    cell.append(label);
  }
  return cell;
}

function textCell(text, isPath) {
  const cell = document.createElement("td");
  const inner = document.createElement(isPath ? "code" : "span");
  inner.textContent = text;
  cell.append(inner);
  return cell;
}

/** Update next to a TV: installs the TV App again, at the address used last if it is this TV's. */
function updateTv(tv) {
  $("tv-install-section").scrollIntoView({ behavior: "smooth", block: "start" });
  if ($("tv-install-forms").hidden) return; // adb is missing: the section says how to get it
  const sameTv = lastInstallAddress && lastInstallAddress.split(":")[0] === tv.address;
  $("install-address").value = sameTv ? lastInstallAddress : tv.address + ":";
  if (sameTv) return $("tv-install").requestSubmit();
  $("install-address").focus();
  say("install-message", true, "Add the port shown on " + tv.name + "'s Wireless debugging screen (Settings → System → Developer options), then select Install.");
}

async function refreshTvs() {
  try {
    const { items } = await call("GET", "/api/tvs");
    $("tvs-table").hidden = items.length === 0;
    $("no-tvs").hidden = items.length > 0;
    const canInstall = !$("tv-install-section").hidden;
    $("tvs").replaceChildren(...items.map((tv) => {
      const row = document.createElement("tr");
      row.append(textCell(tv.name || "(not the TV App)"), textCell(tv.address, true), tvAppCell(tv.appVersion), textCell(ago(tv.lastSeen)));
      const action = document.createElement("td");
      if (canInstall && tv.appVersion && serverVersion && isNewer(serverVersion, tv.appVersion)) {
        const update = document.createElement("button");
        update.textContent = "Update";
        update.title = "Install the TV App " + serverVersion + " on " + tv.name;
        update.onclick = () => updateTv(tv);
        action.append(update);
      }
      row.append(action);
      return row;
    }));
    const behind = items.filter((tv) => tv.appVersion && serverVersion && isNewer(serverVersion, tv.appVersion));
    const ahead = items.filter((tv) => tv.appVersion && serverVersion && isNewer(tv.appVersion, serverVersion));
    $("tv-update").textContent = [
      behind.length === 0 ? ""
        : behind.map((tv) => tv.name).join(", ") + (behind.length === 1 ? " has" : " have") + " an older TV App than this Server (" + serverVersion +
          "), so some things may not work: open MyTvFlix on the TV and select Update on its Home screen" +
          (canInstall ? " (or select Update next to it here)." : " (or run mytvflix tv install)."),
      ahead.length === 0 ? ""
        : ahead.map((tv) => tv.name).join(", ") + (ahead.length === 1 ? " has" : " have") + " a newer TV App than this Server: update the Server.",
    ].filter(Boolean).join(" ");
  } catch (error) { /* the Server is stopping */ }
}

// ---- Updates ----

/** The version being installed by Update now: the page reloads once the Server runs it. */
let updatingTo = null;

function showUpdate(update) {
  $("updates-section").hidden = !update;
  if (!update) { $("update-banner").hidden = true; return; }
  $("update-check").checked = update.on;
  $("update-detail").textContent =
    !update.on ? "Off: this Server doesn't check. New versions are listed on GitHub, under Releases."
    : !update.checkedAt ? "Not checked yet."
    : "Last checked " + ago(update.checkedAt) +
      (update.error ? ", but it didn't work (" + update.error + "). It tries again in an hour."
        : update.available ? "." : ": " + update.current + " is the latest version.");
  const latest = update.available ? update.latest : null;
  $("update-banner").hidden = !latest;
  if (!latest) return;
  $("update-text").textContent = "MyTvFlix " + latest.version + " is out (this Server is " + update.current + ")." +
    (update.canInstall ? ""
      : " " + (update.how === "npm" ? "To update, run mytvflix update in a Terminal." : update.instructions) + " Then update the TV App on each TV.");
  $("update-now").hidden = !update.canInstall || updatingTo !== null;
  $("update-now").dataset.version = latest.version;
  if (latest.url.startsWith("https://")) $("update-notes").href = latest.url;
}

$("update-now").onclick = async () => {
  const version = $("update-now").dataset.version;
  if (!confirm("Update to MyTvFlix " + version + "? The Server stops for a minute while it updates, and anything playing on a TV stops.")) return;
  $("update-now").disabled = true;
  say("update-message", true, "Downloading MyTvFlix " + version + "…");
  try {
    say("update-message", true, (await call("POST", "/api/update/install", {})).message + " This page reloads by itself.");
    updatingTo = version;
    $("update-now").hidden = true;
  } catch (error) { say("update-message", false, error.message); }
  finally { $("update-now").disabled = false; }
};

$("update-check").onchange = async () => {
  $("update-error").textContent = "";
  try { showUpdate(await call("PUT", "/api/update", { on: $("update-check").checked })); }
  catch (error) { $("update-error").textContent = error.message; $("update-check").checked = !$("update-check").checked; }
};

$("check-now").onclick = async () => {
  $("check-now").disabled = true;
  $("update-error").textContent = "";
  try { showUpdate(await call("POST", "/api/update/check", {})); }
  catch (error) { $("update-error").textContent = error.message; }
  finally { $("check-now").disabled = false; }
};

/** The devices asking to watch, with Allow and Deny. */
function showPending(list, errorId, pending) {
  $(list).replaceChildren(...pending.map((tv) => {
    const item = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = tv.name + " wants to watch, code " + tv.code + " ";
    const allow = document.createElement("button");
    allow.textContent = "Allow";
    allow.onclick = () => changeApproved("POST", "/api/approved-tvs/requests/" + tv.id, { allow: true }, errorId);
    const deny = document.createElement("button");
    deny.textContent = "Deny";
    deny.onclick = () => changeApproved("POST", "/api/approved-tvs/requests/" + tv.id, { allow: false }, errorId);
    item.append(text, allow, " ", deny);
    return item;
  }));
}

/** The devices allowed to watch, with Remove. */
function showAllowed(list, errorId, approved) {
  $(list).replaceChildren(...approved.map((tv) => {
    const row = document.createElement("tr");
    row.append(textCell(tv.name), ...(tv.kind === "tv" ? [tvAppCell(tv.appVersion)] : []), textCell(tv.lastSeen ? ago(tv.lastSeen) : "not yet"));
    const cell = document.createElement("td");
    const remove = document.createElement("button");
    remove.textContent = "Remove";
    remove.onclick = () => {
      if (confirm("Remove " + tv.name + "? It stops playing at once, and must be allowed again to watch.")) {
        changeApproved("DELETE", "/api/approved-tvs/" + tv.id, {}, errorId);
      }
    };
    cell.append(remove);
    row.append(cell);
    return row;
  }));
}

// ---- The QR code for a phone or tablet ----

/** The devices allowed when the QR code was shown: a new one is the one that scanned it. */
let allowedBefore = null;
let allowedNow = [];
let qrTimer = null;

$("show-qr").onclick = async () => {
  $("browsers-error").textContent = "";
  try {
    const invitation = await call("POST", "/api/web-app/invitation", {});
    allowedBefore = new Set(allowedNow.map((device) => device.id));
    $("qr-image").src = "data:image/svg+xml," + encodeURIComponent(invitation.svg);
    $("qr-image").hidden = false;
    $("qr-heading").textContent = "Point the camera of your iPad or phone at it";
    $("qr-detail").textContent = "It opens MyTvFlix and lets that device in, with no code to type. It works once, for 10 minutes. The device must be on this Wi-Fi.";
    $("qr").hidden = false;
    $("show-qr").hidden = true;
    clearTimeout(qrTimer);
    qrTimer = setTimeout(() => endQr("That QR code ran out", "Select Connect with a QR code for a new one."), Date.parse(invitation.expiresAt) - Date.now());
  } catch (error) { $("browsers-error").textContent = error.message; }
};

function endQr(heading, detail) {
  clearTimeout(qrTimer);
  allowedBefore = null;
  $("qr-image").hidden = true;
  $("qr-image").removeAttribute("src");
  $("qr-heading").textContent = heading;
  $("qr-detail").textContent = detail;
  $("show-qr").hidden = false;
}
$("hide-qr").onclick = () => { endQr("", ""); $("qr").hidden = true; };

function showApprovedTvs(state) {
  const of = (devices, kind) => devices.filter((device) => device.kind === kind);
  $("approved-section").hidden = false;
  $("only-approved").checked = state.on;
  const tvs = of(state.approved, "tv");
  showPending("pending-tvs", "approved-error", of(state.pending, "tv"));
  showAllowed("approved-tvs", "approved-error", tvs);
  $("approved-table").hidden = tvs.length === 0;
  $("no-approved").hidden = !state.on || tvs.length > 0;
  const browsers = of(state.approved, "browser");
  $("browsers-section").hidden = false;
  allowedNow = browsers;
  const connected = allowedBefore && browsers.find((device) => !allowedBefore.has(device.id));
  if (connected) endQr("✓ " + connected.name + " is connected", "It can watch now. To take that away, select Remove next to it.");
  showPending("pending-browsers", "browsers-error", of(state.pending, "browser"));
  showAllowed("browsers", "browsers-error", browsers);
  $("browsers-table").hidden = browsers.length === 0;
}

async function changeApproved(method, path, body, errorId = "approved-error") {
  $(errorId).textContent = "";
  try { showApprovedTvs(await call(method, path, body)); }
  catch (error) { $(errorId).textContent = error.message; refreshApprovedTvs(); }
}

async function refreshApprovedTvs() {
  try {
    const response = await fetch("/api/approved-tvs");
    if (response.ok) showApprovedTvs(await response.json());
  } catch (error) { /* the Server is stopping */ }
}

$("only-approved").onchange = () => {
  const on = $("only-approved").checked;
  if (on && !confirm("Only approved TVs can watch from now on. Every TV, yours included, then shows a code once: allow it here. Turn it on?")) {
    $("only-approved").checked = false;
    return;
  }
  changeApproved("PUT", "/api/approved-tvs", { on });
};

function say(id, done, text) {
  $(id).className = done ? "done" : "error";
  $(id).textContent = text;
}

let releaseDownloaded = false;
let lastInstallAddress = null;

async function showTvInstall() {
  try {
    const response = await fetch("/api/tv");
    if (!response.ok) return;
    const state = await response.json();
    $("tv-install-section").hidden = false;
    $("adb-missing").hidden = !!state.adb;
    $("adb-missing").textContent = state.adbHelp || "";
    $("tv-install-forms").hidden = !state.adb;
    lastInstallAddress = state.lastAddress || null;
    if (state.lastAddress && !$("install-address").value) $("install-address").value = state.lastAddress;
    releaseDownloaded = !!state.release?.downloaded;
  } catch (error) { /* the Server is stopping */ }
}

$("tv-pair").onsubmit = async (event) => {
  event.preventDefault();
  $("pair-button").disabled = true;
  say("pair-message", true, "Pairing…");
  try {
    say("pair-message", true, (await call("POST", "/api/tv/pair", { address: $("pair-address").value, code: $("pair-code").value })).message);
    $("pair-code").value = "";
  } catch (error) { say("pair-message", false, error.message); }
  finally { $("pair-button").disabled = false; }
};

$("tv-install").onsubmit = async (event) => {
  event.preventDefault();
  $("install-button").disabled = true;
  say("install-message", true, releaseDownloaded
    ? "Installing the TV App on the TV. This takes up to a minute…"
    : "Downloading the TV App from GitHub, then installing it on the TV. This takes a minute or two…");
  try {
    say("install-message", true, (await call("POST", "/api/tv/install", { address: $("install-address").value })).message);
  } catch (error) { say("install-message", false, error.message); }
  finally { $("install-button").disabled = false; showTvInstall(); }
};

async function refreshLog() {
  try {
    const { lines } = await call("GET", "/api/log");
    const log = $("log");
    const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
    log.textContent = lines.join("\\n");
    if (atBottom) log.scrollTop = log.scrollHeight;
  } catch (error) { /* the Server is stopping */ }
}

async function refreshStatus() {
  try {
    const status = await call("GET", "/api/status");
    if (updatingTo && status.server.version === updatingTo) return location.reload();
    showServer(status.server);
    showUpdate(status.update);
    $("movies").textContent = status.movies;
    $("series").textContent = status.series;
    $("episodes").textContent = status.episodes;
    $("without-match").textContent = status.titlesWithoutMatch;
    const p = status.scanProgress;
    $("scan").textContent = status.scanning
      ? "Scanning the Media Folders" + (p && p.filesFound ? ": " + p.filesRead + " of " + p.filesFound + " files read…" : "…")
      : "Up to date. New files in the Media Folders show up by themselves.";
    const intros = status.intros;
    const total = intros.done + intros.queued;
    $("intros").hidden = total === 0;
    $("intros").textContent = intros.queued > 0
      ? "Finding intros and credits: " + intros.done + " of " + total + " Episodes" +
        (intros.checking ? ", now " + intros.checking.seriesTitle + " S" + intros.checking.season + "E" + intros.checking.episode : "") + "…"
      : "Intros and credits found for every Episode that can have them.";
    $("unreadable-section").hidden = status.unreadableFiles.length === 0;
    fillTable($("unreadable"), status.unreadableFiles.map((f) => [[f.path, true]]));
    $("unmatched-section").hidden = status.unmatchedFiles.length === 0;
    fillTable($("unmatched"), status.unmatchedFiles.map((f) => [[f.title, false], [f.path, true]]));
  } catch (error) {
    $("scan").textContent = updatingTo ? "Updating: the Server starts again in a minute or so…" : "Can't reach the Server: is it still running?";
  }
}

$("add-folder").onsubmit = async (event) => {
  event.preventDefault();
  $("folder-error").textContent = "";
  try {
    showFolders((await call("POST", "/api/media-folders", { path: $("folder-path").value })).mediaFolders);
    $("folder-path").value = "";
    refreshStatus();
  } catch (error) { $("folder-error").textContent = error.message; }
};

$("set-key").onsubmit = async (event) => {
  event.preventDefault();
  $("key-error").textContent = "";
  if (!$("key").value.trim()) { $("key-error").textContent = "Paste a key first."; return; }
  try { showKey((await call("PUT", "/api/tmdb-key", { key: $("key").value })).tmdbKey); $("key").value = ""; refreshStatus(); }
  catch (error) { $("key-error").textContent = error.message; }
};

$("remove-key").onclick = async () => {
  if (!confirm("Remove the TMDB key? Titles keep the Matches they already have.")) return;
  try { showKey((await call("PUT", "/api/tmdb-key", { key: "" })).tmdbKey); }
  catch (error) { $("key-error").textContent = error.message; }
};

call("GET", "/api/settings").then((settings) => { showFolders(settings.mediaFolders); showKey(settings.tmdbKey); });
refreshStatus().then(refreshTvs);
refreshLog();
fetch("/api/autostart").then((r) => (r.ok ? r.json() : null)).then((state) => state && showAutostart(state)).catch(() => {});
refreshKeepAwake();
refreshApprovedTvs();
runDoctor();
showTvInstall();
setInterval(() => { refreshStatus(); refreshTvs(); refreshLog(); refreshKeepAwake(); refreshApprovedTvs(); }, 2000);
</script>
<footer class="muted">
${TMDB_LOGO}
<span>This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
</footer>
</body>
</html>
`;
