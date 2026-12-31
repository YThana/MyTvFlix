// The Web App: the Library in a phone's or tablet's browser. A browser is always approved first (with a
// code, like a TV); its token is a cookie. Videos are served as HLS, repackaged while they play.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startServer } from "../src/server.js";
import { startTestServer, type RunningServer } from "./seam.js";

const run = promisify(execFile);
const ffmpeg = ffmpegPath as unknown as string;
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

let media: string;
let server: RunningServer | undefined;

/** 12 seconds with a keyframe every second: H.264 (copied) and the older MPEG-4 (converted), both with 5.1 Dolby sound. */
beforeAll(async () => {
  media = await mkdtemp(join(tmpdir(), "mytvflix-web-"));
  await writeFile(join(media, "own.srt"), "1\n00:00:02,000 --> 00:00:04,000\nIn the file\n");
  const make = (codec: string[], name: string) =>
    run(ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", "testsrc=duration=12:size=160x120:rate=10", "-f", "lavfi", "-i", "sine=duration=12", "-i", join(media, "own.srt"),
      "-map", "0:v", "-map", "1:a", "-map", "1:a", "-map", "2:s", "-c:v", ...codec, "-g", "10", "-pix_fmt", "yuv420p", "-c:a", "ac3", "-ac", "6", "-c:s", "srt",
      "-metadata:s:a:0", "language=tam", "-metadata:s:a:1", "language=eng", "-metadata:s:s:0", "language=eng", join(media, name),
    ]);
  await Promise.all([make(["libx264"], "Black Gold (2026).mkv"), make(["mpeg4"], "Old Film (1999).mkv")]);
  await writeFile(join(media, "Black Gold (2026).srt"), "1\r\n00:00:01,500 --> 00:00:03,000\r\n{\\an8}<font color=\"red\">Next <i>to</i> it</font>\r\n");
});
afterAll(() => rm(media, { recursive: true, force: true }));
afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** A browser: keeps its cookies, and sends its page's Origin with changes. */
class Browser {
  readonly cookies = new Map<string, string>();
  lastSetCookies: string[] = [];

  async fetch(path: string, { method = "GET", body, origin = server!.baseUrl }: { method?: string; body?: unknown; origin?: string } = {}) {
    const headers: Record<string, string> = { "User-Agent": IPAD, Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") };
    if (method !== "GET") Object.assign(headers, { "Content-Type": "application/json", Origin: origin });
    const response = await fetch(`${server!.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    this.lastSetCookies = response.headers.getSetCookie();
    for (const line of this.lastSetCookies) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (/Max-Age=0/.test(line)) this.cookies.delete(name!);
      else this.cookies.set(name!, value!);
    }
    return response;
  }
  json = async (path: string, options?: Parameters<Browser["fetch"]>[1]) => (await (await this.fetch(path, options)).json()) as any;
}

const settings = async (method: string, path: string, body?: unknown) =>
  (await (await fetch(`${server!.settingsUrl}${path}`, {
    method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined,
  })).json()) as any;

async function approvedBrowser(): Promise<Browser> {
  const browser = new Browser();
  const { code } = await browser.json("/web/pairing", { method: "POST", body: { touch: true } });
  const { pending } = await settings("GET", "/api/approved-tvs");
  await settings("POST", `/api/approved-tvs/requests/${pending.find((p: any) => p.code === code).id}`, { allow: true });
  expect(await browser.json("/web/pairing")).toEqual({ status: "allowed" });
  return browser;
}

async function versionId(browser: Browser, title: string): Promise<string> {
  const { items } = await browser.json("/v1/movies");
  return (await browser.json(`/v1/titles/${items.find((m: any) => m.title === title).id}`)).versions[0].id;
}

async function play(browser: Browser, title: string, options: object = {}) {
  const response = await browser.fetch("/web/play", { method: "POST", body: { versionId: await versionId(browser, title), hevc: true, ...options } });
  expect(response.status).toBe(201);
  const playback = (await response.json()) as { playlistUrl: string; subtitles: { url: string; language: string; label: string | null }[] };
  const base = playback.playlistUrl.replace("index.m3u8", "");
  const playlist = await (await fetch(server!.baseUrl + playback.playlistUrl)).text();
  const lengths = [...playlist.matchAll(/#EXTINF:([\d.]+),/g)].map((m) => Number(m[1]));
  // As Apple's player asks: with no cookie.
  const get = async (file: string) => {
    const got = await fetch(`${server!.baseUrl}${base}${file}`);
    expect(got.status, file).toBe(200);
    return Buffer.from(await got.arrayBuffer());
  };
  return { ...playback, base, playlist, lengths, get };
}

/** What ffmpeg makes of the pieces, decoding all of them: any fault in them is an error. */
async function decode(...parts: Buffer[]): Promise<{ summary: string; frames: number[]; sound: number[] }> {
  const dir = await mkdtemp(join(tmpdir(), "mytvflix-pieces-"));
  try {
    await writeFile(join(dir, "all.mp4"), Buffer.concat(parts));
    const { stdout, stderr } = await run(ffmpeg, ["-hide_banner", "-xerror", "-copyts", "-i", join(dir, "all.mp4"), "-map", "0:v", "-map", "0:a", "-f", "framecrc", "-"], { maxBuffer: 1e8 });
    const base = [0, 1].map((i) => /: (\d+)\/(\d+)/.exec(stdout.split("\n").find((l) => l.startsWith(`#tb ${i}`))!)!).map((m) => Number(m[1]) / Number(m[2]));
    // Times in the pieces are 10 seconds later than in the file.
    const times = (i: number) => stdout.split("\n").filter((l) => l.startsWith(`${i},`)).map((l) => Number(l.split(",")[2]) * base[i]! - 10);
    return { summary: stderr, frames: times(0), sound: times(1) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("Who can use the Web App", () => {
  it("shows its page, locked to this Server, to the home network only", async () => {
    let address = "192.168.1.20";
    server = await startTestServer(media, undefined, { remoteAddress: () => address });
    const page = await fetch(server.baseUrl);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("default-src 'none'; script-src 'self'");
    for (const file of ["/web/app.js", "/web/player.js", "/web/app.css", "/web/icon.png", "/web/manifest.json"]) {
      expect((await fetch(server.baseUrl + file)).status, file).toBe(200);
    }
    address = "203.0.113.5";
    expect((await fetch(server.baseUrl)).status).toBe(403);
  });

  it("needs a browser to be allowed even with Only approved TVs off, and keeps its token from the page", async () => {
    server = await startTestServer(media);
    const browser = new Browser();
    expect((await browser.fetch("/web/session")).status).toBe(401);
    expect((await browser.fetch("/web/play", { method: "POST", body: { versionId: "x" } })).status).toBe(401);

    const asked = await browser.json("/web/pairing", { method: "POST", body: { touch: true } });
    expect(asked).toMatchObject({ code: expect.stringMatching(/^\d{4}$/), name: "iPad" });
    // Loading the page again shows the same code, not a second request.
    expect((await browser.json("/web/pairing", { method: "POST", body: { touch: true } })).code).toBe(asked.code);
    expect(await browser.json("/web/pairing")).toEqual({ status: "waiting" });
    // Turning the TVs' switch on and off leaves it waiting.
    await settings("PUT", "/api/approved-tvs", { on: true });
    const { pending } = await settings("PUT", "/api/approved-tvs", { on: false });
    expect(pending).toEqual([expect.objectContaining({ kind: "browser", name: "iPad", code: asked.code })]);

    await settings("POST", `/api/approved-tvs/requests/${pending[0].id}`, { allow: true });
    expect(await browser.json("/web/pairing")).toEqual({ status: "allowed" });
    expect(browser.lastSetCookies.find((c) => c.startsWith("mytvflix="))).toMatch(/^mytvflix=[\w-]{43}; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Strict$/);
    expect(await browser.json("/web/session")).toMatchObject({ browser: "iPad" });
    expect((await settings("GET", "/api/approved-tvs")).approved).toEqual([expect.objectContaining({ kind: "browser", name: "iPad" })]);
    expect((await settings("GET", "/api/tvs")).items[0]).toMatchObject({ name: "iPad" });
  });

  it("tells a denied browser so, and refuses requests from other web sites", async () => {
    server = await startTestServer(media);
    const browser = new Browser();
    const elsewhere = await browser.fetch("/web/pairing", { method: "POST", body: {}, origin: "http://evil.example" });
    expect(elsewhere.status).toBe(403);
    expect((await settings("GET", "/api/approved-tvs")).pending).toEqual([]);

    await browser.fetch("/web/pairing", { method: "POST", body: {} });
    const { pending } = await settings("GET", "/api/approved-tvs");
    await settings("POST", `/api/approved-tvs/requests/${pending[0].id}`, { allow: false });
    expect(await browser.json("/web/pairing")).toEqual({ status: "denied" });
    expect((await browser.fetch("/web/session")).status).toBe(401);
  });

  it("opens the Library to an allowed browser while Only approved TVs is on, until it is removed", async () => {
    server = await startTestServer(media);
    const browser = await approvedBrowser();
    await settings("PUT", "/api/approved-tvs", { on: true });
    expect((await browser.fetch("/v1/home")).status).toBe(200);
    expect((await new Browser().fetch("/v1/home")).status).toBe(401);
    const { playlistUrl, base } = await play(browser, "Black Gold");

    const { approved } = await settings("GET", "/api/approved-tvs");
    await settings("DELETE", `/api/approved-tvs/${approved[0].id}`, {});
    for (const path of ["/v1/home", "/web/session"]) expect((await browser.fetch(path)).status, path).toBe(401);
    for (const path of [playlistUrl, `${base}init.mp4`, `${base}0.m4s`]) expect((await browser.fetch(path)).status, path).toBe(404);
  });
});

describe("The QR code that lets a phone or tablet in", () => {
  const invite = async () => (await settings("POST", "/api/web-app/invitation", {})) as { url: string; address: string; svg: string; expiresAt: string };
  const use = (browser: Browser, url: string, origin?: string) =>
    browser.fetch("/web/invitation", { method: "POST", body: { invitation: url.split("#allow=")[1], touch: true }, ...(origin && { origin }) });

  it("lets in the one device that scans it, with no code to type", async () => {
    server = await startTestServer(media);
    const { url, address, svg } = await invite();
    // The secret is after the #, which browsers never send: it can't end up in a log.
    expect(url).toMatch(new RegExp(`^${address}/#allow=[\\w-]{22}$`));
    expect(svg).toMatch(/^<svg /);

    const ipad = new Browser();
    expect((await use(ipad, url)).status).toBe(200);
    expect(ipad.lastSetCookies.join()).toMatch(/^mytvflix=[\w-]{43}; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Strict$/);
    expect(await ipad.json("/web/session")).toMatchObject({ browser: "iPad" });
    expect((await settings("GET", "/api/approved-tvs")).approved).toEqual([expect.objectContaining({ kind: "browser", name: "iPad" })]);

    const second = new Browser();
    expect((await use(second, url)).status).toBe(404);
    expect((await second.fetch("/web/session")).status).toBe(401);
  });

  it("is left for another device when one that is already allowed scans it", async () => {
    server = await startTestServer(media);
    const ipad = await approvedBrowser();
    const { url } = await invite();
    expect((await use(ipad, url)).status).toBe(200);
    expect((await settings("GET", "/api/approved-tvs")).approved).toHaveLength(1);
    expect((await use(new Browser(), url)).status).toBe(200);
  });

  it("runs out after 10 minutes", async () => {
    let now = Date.parse("2026-12-31T20:00:00Z");
    server = await startTestServer(media, undefined, { clock: () => now });
    const [first, second] = [await invite(), await invite()];
    expect(first.expiresAt).toBe("2026-12-31T20:10:00.000Z");
    now += 10 * 60_000 - 1;
    expect((await use(new Browser(), first.url)).status).toBe(200);
    now += 1;
    expect((await use(new Browser(), second.url)).status).toBe(404);
  });

  it("can't be made by other web sites, nor on the port phones and TVs use, nor used from another web site", async () => {
    server = await startTestServer(media);
    const elsewhere = await fetch(`${server.settingsUrl}/api/web-app/invitation`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://evil.example" }, body: "{}" });
    expect(elsewhere.status).toBe(403);
    expect((await (await approvedBrowser()).fetch("/api/web-app/invitation", { method: "POST", body: {} })).status).toBe(404);

    const { url } = await invite();
    expect((await use(new Browser(), url, "http://evil.example")).status).toBe(403);
    for (const invitation of ["", "made-up", null, 7]) {
      expect((await new Browser().fetch("/web/invitation", { method: "POST", body: { invitation } })).status).toBe(404);
    }
    expect((await use(new Browser(), url)).status, "still unused").toBe(200);
  });
});

describe("The Web App's own port", () => {
  it("answers there with the Web App, and gives that address", async () => {
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    const own = await startServer({ mediaFolders: [], dataFolder, host: "127.0.0.1", port: 0, settingsPort: 0, webAppPort: 0 });
    try {
      expect(own.webAppAddress).not.toBe(own.url);
      expect(await (await fetch(own.webAppAddress)).text()).toContain("/web/player.js");
      expect((await fetch(own.webAppAddress + "/web/session")).status).toBe(401);
      // The port is taken: the Web App keeps to the API's port.
      const other = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
      const second = await startServer({ mediaFolders: [], dataFolder: other, host: "127.0.0.1", port: 0, settingsPort: 0, webAppPort: Number(new URL(own.webAppAddress).port) });
      expect(second.webAppAddress).toBe(second.url);
      await second.close();
      await rm(other, { recursive: true, force: true });
    } finally {
      await own.close();
      await rm(dataFolder, { recursive: true, force: true });
    }
  });
});

describe("Playing in the browser", () => {
  it("copies an H.264 picture into pieces that fit together, with stereo AAC sound in step with it", async () => {
    server = await startTestServer(media);
    const { playlist, lengths, get } = await play(await approvedBrowser(), "Black Gold", { audio: 1 });
    expect(playlist).toContain("#EXT-X-PLAYLIST-TYPE:VOD");
    expect(lengths).toEqual([4, 4, expect.closeTo(4, 1)]);

    const init = await get("init.mp4");
    const whole = await decode(init, await get("0.m4s"), await get("1.m4s"), await get("2.m4s"));
    expect(whole.summary).toMatch(/Video: h264/);
    expect(whole.summary).toMatch(/Audio: aac .*stereo/);
    expect(whole.frames).toHaveLength(120);
    whole.frames.forEach((time, i) => expect(time).toBeCloseTo(i / 10, 2));
    expect(whole.sound.at(-1)).toBeGreaterThan(11.9);
  });

  it("starts anywhere: pieces asked for out of order hold the same pictures", async () => {
    server = await startTestServer(media);
    const { playlist, get } = await play(await approvedBrowser(), "Black Gold", { startSeconds: 9 });
    expect(playlist).toContain("#EXT-X-START:TIME-OFFSET=9.000,PRECISE=YES");
    const init = await get("init.mp4");
    const pieces: Buffer[] = [];
    for (const n of [2, 1, 0]) {
      pieces[n] = await get(`${n}.m4s`);
      const { frames } = await decode(init, pieces[n]);
      expect(frames).toHaveLength(40);
      expect(frames[0]).toBeCloseTo(n * 4, 2);
    }
    // Each came from its own run of ffmpeg: the sound still carries on from one to the next.
    const { sound } = await decode(init, ...pieces);
    for (let i = 1; i < sound.length; i++) expect(sound[i]! - sound[i - 1]!, `sound at ${sound[i]}`).toBeLessThan(0.05);
  });

  it("converts a picture browsers can't show to H.264", async () => {
    server = await startTestServer(media);
    const { lengths, get } = await play(await approvedBrowser(), "Old Film");
    expect(lengths).toEqual([4, 4, expect.closeTo(4, 1)]);
    const init = await get("init.mp4");
    for (const n of [1, 0, 2]) {
      const { summary, frames } = await decode(init, await get(`${n}.m4s`));
      expect(summary).toMatch(/Video: h264/);
      expect(frames).toHaveLength(40);
      expect(frames[0]).toBeCloseTo(n * 4, 1);
    }
  });

  it("shows subtitles next to and in the file, moved by the subtitle timing", async () => {
    server = await startTestServer(media);
    const browser = await approvedBrowser();
    await browser.fetch(`/v1/versions/${await versionId(browser, "Black Gold")}/subtitle-timing`, { method: "PUT", body: { offsetMs: 500 } });
    const { subtitles, get } = await play(browser, "Black Gold");
    expect(subtitles.map((s) => s.language)).toEqual([null, "eng"]);
    const texts = await Promise.all(subtitles.map(async (s) => String(await get(s.url.split("/").slice(-2).join("/")))));
    expect(texts[0]).toBe("WEBVTT\n\n00:00:02.000 --> 00:00:03.500\nNext <i>to</i> it\n");
    expect(texts[1]).toBe("WEBVTT\n\n00:00:02.500 --> 00:00:04.500\nIn the file\n");
    // The player says which timing it means when it moves them itself.
    expect(String(await get(subtitles[1]!.url.split("/").slice(-2).join("/") + "?offset=-1000"))).toContain("00:00:01.000 --> 00:00:03.000");
  });

  it("shows small pictures of the video for the time line", async () => {
    server = await startTestServer(media);
    const { base, get } = await play(await approvedBrowser(), "Black Gold");
    const pictures = await Promise.all([get("pictures/0.jpg"), get("pictures/10.jpg")]);
    for (const picture of pictures) expect(picture.subarray(0, 3).toString("hex")).toBe("ffd8ff");
    expect(pictures[0].equals(pictures[1]!)).toBe(false);
    // The last mark on the line can be past the end: the player still gets a picture.
    expect((await get("pictures/20.jpg")).subarray(0, 3).toString("hex")).toBe("ffd8ff");
    expect((await fetch(`${server.baseUrl}${base}pictures/last.jpg`)).status).toBe(404);
  });

  it("refuses what it can't play, and pieces that don't exist", async () => {
    server = await startTestServer(media);
    const browser = await approvedBrowser();
    const id = await versionId(browser, "Black Gold");
    const asked = (body: object) => browser.fetch("/web/play", { method: "POST", body }).then((r) => r.status);
    expect(await asked({ versionId: "nothing" })).toBe(404);
    expect(await asked({ versionId: id, audio: 2 })).toBe(400);
    expect(await asked({ versionId: id, startSeconds: -1 })).toBe(400);
    const { base } = await play(browser, "Black Gold");
    for (const file of ["3.m4s", "../../secret", "subtitles/track-9.vtt"]) {
      expect((await browser.fetch(base + file)).status, file).toBe(404);
    }
  });
});
