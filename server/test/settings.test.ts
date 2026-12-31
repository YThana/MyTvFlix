// Ticket #18: the settings page. It is served on its own localhost-only port, keeps
// Media Folders and the TMDB key in the Server's database, and shows the Library status.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeCatalogue, movieMatch } from "./fake-catalogue.js";
import { addFile, createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

/** This computer's address on the home network, if it has one (tests from "another device" need it). */
const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((info) => info && info.family === "IPv4" && !info.internal)?.address;

let folders: MediaFolder[] = [];
let server: RunningServer | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  for (const folder of folders) await folder.remove();
  server = undefined;
  folders = [];
});

async function mediaFolder(files: string[]): Promise<MediaFolder> {
  const folder = await createMediaFolder(files);
  folders.push(folder);
  return folder;
}

/** A raw HTTP request, so the test can send any Host header (fetch always sends the real one). */
function rawRequest(
  url: string,
  { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode!, text }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

describe("Settings page is for the Server computer only", () => {
  it("is served on localhost, as a page to manage Media Folders and the TMDB key", async () => {
    server = await startTestServer((await mediaFolder([])).path);

    const response = await fetch(`${server.settingsUrl}/`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/html/);
    const page = await response.text();
    expect(page).toContain("Media Folders");
    expect(page).toContain("TMDB key");
  });

  it("credits TMDB, as its terms ask", async () => {
    server = await startTestServer((await mediaFolder([])).path);

    const page = await (await fetch(`${server.settingsUrl}/`)).text();

    expect(page).toContain("This product uses the TMDB API but is not endorsed or certified by TMDB.");
    expect(page).toContain('aria-label="TMDB"');
  });

  it("refuses a request whose Host is not localhost (another device, or a DNS-rebinding web page)", async () => {
    server = await startTestServer((await mediaFolder([])).path);

    for (const host of ["192.168.1.8:8800", "evil.example", `evil.example:${new URL(server.settingsUrl).port}`]) {
      const page = await rawRequest(`${server.settingsUrl}/`, { headers: { Host: host } });
      const settings = await rawRequest(`${server.settingsUrl}/api/settings`, { headers: { Host: host } });
      expect([page.status, settings.status], host).toEqual([403, 403]);
    }
  });

  it("refuses changes posted by another web site (CSRF), even from this computer", async () => {
    const folder = await mediaFolder(["Amaran (2024).mkv"]);
    server = await startTestServer([]);

    const asForm = await fetch(`${server.settingsUrl}/api/media-folders`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `path=${encodeURIComponent(folder.path)}`,
    });
    const fromElsewhere = await fetch(`${server.settingsUrl}/api/media-folders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://evil.example" },
      body: JSON.stringify({ path: folder.path }),
    });

    expect([asForm.status, fromElsewhere.status]).toEqual([403, 403]);
    expect(await settings()).toMatchObject({ mediaFolders: [] });
  });

  it("is not part of the API the TV App reaches over the Wi-Fi", async () => {
    server = await startTestServer((await mediaFolder([])).path);

    // There, "/" is the Web App for phones and tablets.
    expect(await (await fetch(`${server.baseUrl}/`)).text()).not.toContain("Server settings");
    for (const path of ["/api/settings", "/api/status", "/api/approved-tvs"]) {
      expect((await fetch(`${server.baseUrl}${path}`)).status, path).toBe(404);
    }
  });

  it.skipIf(!lanAddress)("can't be reached over the Wi-Fi while the API can", async () => {
    server = await startTestServer((await mediaFolder([])).path, undefined, { host: "0.0.0.0" });
    const settingsPort = new URL(server.settingsUrl).port;

    await expect(rawRequest(`http://${lanAddress}:${settingsPort}/`)).rejects.toThrow(/ECONNREFUSED/);
    expect((await fetch(`http://${lanAddress}:${new URL(server.baseUrl).port}/v1/server`)).status).toBe(200);
  });

  it.skipIf(!lanAddress)("refuses another device even if it is listening on the Wi-Fi", async () => {
    server = await startTestServer((await mediaFolder([])).path, undefined, { settingsHost: "0.0.0.0" });
    const settingsPort = new URL(server.settingsUrl).port;

    // A connection from the LAN address, with a Host header that looks local.
    const page = await rawRequest(`http://${lanAddress}:${settingsPort}/`, { headers: { Host: `localhost:${settingsPort}` } });

    expect(page.status).toBe(403);
  });
});

describe("Media Folders", () => {
  it("adding a Media Folder scans it into the Library, merged with the others", async () => {
    const movies = await mediaFolder(["Amaran (2024).mkv"]);
    const series = await mediaFolder(["Dark/S01E01.mkv", "Dark/S01E02.mkv"]);
    server = await startTestServer(movies.path);

    const response = await change("POST", "/api/media-folders", { path: series.path });

    expect(response.status).toBe(201);
    expect(await settings()).toMatchObject({
      mediaFolders: [
        { path: movies.path, available: true },
        { path: series.path, available: true },
      ],
    });
    await eventually(async () => {
      expect(await titles("movies")).toEqual(["Amaran"]);
      expect(await titles("series")).toEqual(["Dark"]);
    });
  });

  it("a new Media Folder is watched: a video copied into it appears in the Library", async () => {
    const extra = await mediaFolder([]);
    server = await startTestServer([]);
    await change("POST", "/api/media-folders", { path: extra.path });

    await addFile(extra.path, "Coolie (2025).mp4");

    await eventually(async () => expect(await titles("movies")).toEqual(["Coolie"]));
  });

  it("removing a Media Folder takes its Titles out of the Library and stops watching it", async () => {
    const movies = await mediaFolder(["Amaran (2024).mkv"]);
    const more = await mediaFolder(["Black Gold (2026).mkv", "Dark/S01E01.mkv"]);
    server = await startTestServer([movies.path, more.path]);
    expect(await titles("movies")).toEqual(["Amaran", "Black Gold"]);

    const response = await change("DELETE", "/api/media-folders", { path: more.path });

    expect(response.status).toBe(200);
    expect(await settings()).toMatchObject({ mediaFolders: [{ path: movies.path }] });
    await eventually(async () => {
      expect(await titles("movies")).toEqual(["Amaran"]);
      expect(await titles("series")).toEqual([]);
    });
    await addFile(more.path, "Coolie (2025).mp4");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await titles("movies")).toEqual(["Amaran"]);
  });

  it("the same file name in two Media Folders is two Versions of one Movie", async () => {
    const first = await mediaFolder(["Amaran (2024).mkv"]);
    const second = await mediaFolder(["Amaran (2024).mkv"]);
    server = await startTestServer([first.path, second.path]);

    const { items } = await api<{ items: { path: string }[] }>("/v1/versions");

    expect(items).toHaveLength(2);
    expect(await titles("movies")).toEqual(["Amaran"]);
  });

  it("Media Folders are kept in the Server's database across a restart", async () => {
    const movies = await mediaFolder(["Amaran (2024).mkv"]);
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    try {
      const first = await startTestServer([], dataFolder);
      await fetch(`${first.settingsUrl}/api/media-folders`, jsonRequest("POST", { path: movies.path }));
      await first.close();

      server = await startTestServer([], dataFolder);

      expect(await settings()).toMatchObject({ mediaFolders: [{ path: movies.path }] });
      expect(await titles("movies")).toEqual(["Amaran"]);
    } finally {
      await server?.close();
      server = undefined;
      await rm(dataFolder, { recursive: true, force: true });
    }
  });

  it.each([
    ["a relative path", "Movies", /full path/],
    ["a folder that does not exist", join(tmpdir(), "mytvflix no such folder"), /no folder/i],
    ["a file", "FILE", /not a folder/],
    ["an existing Media Folder", "SAME", /already a Media Folder/],
    ["a folder inside a Media Folder", "INSIDE", /already part of the Media Folder/],
    ["an empty path", "  ", /path/],
  ])("refuses %s and says why", async (_case, given, error) => {
    const movies = await mediaFolder(["Amaran (2024).mkv", "Tamil/Coolie (2025).mkv"]);
    server = await startTestServer(movies.path);
    const path = { FILE: join(movies.path, "Amaran (2024).mkv"), SAME: movies.path, INSIDE: join(movies.path, "Tamil") }[
      given
    ] ?? given;

    const response = await change("POST", "/api/media-folders", { path });

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toMatch(error);
    expect(await settings()).toMatchObject({ mediaFolders: [{ path: movies.path }] });
  });

  it("accepts a path pasted with quotes (Windows \"Copy as path\")", async () => {
    const movies = await mediaFolder(["Amaran (2024).mkv"]);
    server = await startTestServer([]);

    const response = await change("POST", "/api/media-folders", { path: `"${movies.path}"` });

    expect(response.status).toBe(201);
    expect(await settings()).toMatchObject({ mediaFolders: [{ path: movies.path }] });
  });

  it("removing a folder that is not a Media Folder is a 404", async () => {
    server = await startTestServer([]);

    expect((await change("DELETE", "/api/media-folders", { path: tmpdir() })).status).toBe(404);
  });
});

describe("TMDB key", () => {
  const KEY = "0123456789abcdef0123456789abwxyz"; // gitleaks:allow (a made-up key)

  it("matching starts once a key is set", async () => {
    const catalogue = new FakeCatalogue().addMovie(
      movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024, description: "A soldier's story." }),
    );
    const movies = await mediaFolder(["Amaran.2024.Tamil.1080p.HDRip.mkv"]);
    server = await startTestServer(movies.path, undefined, { catalogue, tmdbKey: "" });
    const [before] = (await api<{ items: { id: string }[] }>("/v1/movies")).items;
    expect(await api(`/v1/titles/${before!.id}`)).toMatchObject({ description: null });

    const response = await change("PUT", "/api/tmdb-key", { key: KEY });

    expect(response.status).toBe(200);
    await eventually(async () => {
      const [after] = (await api<{ items: { id: string }[] }>("/v1/movies")).items;
      expect(await api(`/v1/titles/${after!.id}`)).toMatchObject({ title: "Amaran", description: "A soldier's story." });
    });
  });

  it("is stored but never shown in full or logged", async () => {
    const output = captureLogs();
    const movies = await mediaFolder(["Amaran (2024).mkv"]);
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    try {
      const first = await startTestServer(movies.path, dataFolder, { catalogue: new FakeCatalogue(), tmdbKey: "" });
      const saved = await fetch(`${first.settingsUrl}/api/tmdb-key`, jsonRequest("PUT", { key: ` ${KEY} ` }));
      const savedText = await saved.text();
      await first.close();

      server = await startTestServer(movies.path, dataFolder, { catalogue: new FakeCatalogue(), tmdbKey: "" });
      const shown = await settings();
      const page = await (await fetch(`${server.settingsUrl}/`)).text();

      expect(shown).toMatchObject({ tmdbKey: { set: true, ending: "wxyz" } });
      for (const text of [savedText, JSON.stringify(shown), page, JSON.stringify(await status()), output()]) {
        expect(text).not.toContain(KEY);
        expect(text).not.toContain(KEY.slice(0, 12));
      }
    } finally {
      await server?.close();
      server = undefined;
      await rm(dataFolder, { recursive: true, force: true });
    }
  });

  it("can be removed", async () => {
    server = await startTestServer([], undefined, { catalogue: new FakeCatalogue() });
    expect(await settings()).toMatchObject({ tmdbKey: { set: true } });

    await change("PUT", "/api/tmdb-key", { key: "" });

    expect(await settings()).toMatchObject({ tmdbKey: { set: false, ending: null } });
  });

  it("refuses a key with spaces in it (a pasted sentence, not a key)", async () => {
    server = await startTestServer([]);

    const response = await change("PUT", "/api/tmdb-key", { key: "my key is 1234" });

    expect(response.status).toBe(400);
    expect(await settings()).toMatchObject({ tmdbKey: { set: false } });
  });
});

describe("Library status", () => {
  it("counts Movies, Series and Episodes and says when the scan is done", async () => {
    const folder = await mediaFolder(["Amaran (2024).mkv", "Coolie (2025).mp4", "Dark/S01E01.mkv", "Dark/S01E02.mkv", "Lost/S01E01.mkv"]);
    server = await startTestServer(folder.path);

    expect(await status()).toMatchObject({ movies: 2, series: 2, episodes: 3, scanning: false, scanProgress: null });
  });

  it("shows a scan in progress after a Media Folder is added", async () => {
    const folder = await mediaFolder(Array.from({ length: 8 }, (_, i) => `Movie ${i + 1} (2020).mkv`));
    server = await startTestServer([]);

    await change("POST", "/api/media-folders", { path: folder.path });
    const during = (await status()) as { scanning: boolean; scanProgress: { filesFound: number } | null };

    expect(during.scanning).toBe(true);
    await eventually(async () => expect(await status()).toMatchObject({ scanning: false, movies: 8 }));
  });

  it("lists files that couldn't be read and files without a Match, with their paths", async () => {
    const catalogue = new FakeCatalogue().addMovie(movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024 }));
    const folder = await mediaFolder(["Amaran (2024).mkv", "Home Video Birthday (2019).mkv", "Dark/S01E01.mkv"]);
    await writeFile(join(folder.path, "Broken Download (2021).mkv"), "not really a video");
    server = await startTestServer(folder.path, undefined, { catalogue });

    const shown = (await status()) as Record<string, unknown>;

    expect(shown.unreadableFiles).toEqual([{ path: join(folder.path, "Broken Download (2021).mkv") }]);
    expect(shown.unmatchedFiles).toEqual([
      { path: join(folder.path, "Broken Download (2021).mkv"), title: "Broken Download" },
      { path: join(folder.path, "Dark", "S01E01.mkv"), title: "Dark" },
      { path: join(folder.path, "Home Video Birthday (2019).mkv"), title: "Home Video Birthday" },
    ]);
    expect(shown.titlesWithoutMatch).toBe(3);
  });

  it("lists no files without a Match while there is no TMDB key (nothing was looked up)", async () => {
    const folder = await mediaFolder(["Home Video Birthday (2019).mkv"]);
    server = await startTestServer(folder.path);

    expect(await status()).toMatchObject({ unmatchedFiles: [], titlesWithoutMatch: 0 });
  });
});

// ---- helpers ----

async function status(): Promise<unknown> {
  const response = await fetch(`${server!.settingsUrl}/api/status`);
  expect(response.status).toBe(200);
  return response.json();
}

/** Everything the Server prints from now until the test ends. */
function captureLogs(): () => string {
  const lines: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(" "));
    });
  }
  return () => lines.join("\n");
}

describe("The Server, for the mytvflix command", () => {
  it("says in the status which Server is running and where the TV App finds it", async () => {
    server = await startTestServer((await mediaFolder([])).path);
    const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

    const status = (await (await fetch(`${server.settingsUrl}/api/status`)).json()) as { server: Record<string, unknown> };

    expect(status.server).toEqual({
      id: expect.any(String),
      name: expect.any(String),
      version: packageJson.version,
      pid: process.pid,
      port: Number(new URL(server.baseUrl).port),
      program: process.execPath,
      dataFolder: server.dataFolder,
      tvAppAddresses: [server.baseUrl],
      webAppAddresses: [server.baseUrl],
    });
  });

  it("stops when asked, after answering", async () => {
    const onQuit = vi.fn();
    server = await startTestServer((await mediaFolder([])).path, undefined, { onQuit });

    const response = await change("POST", "/api/quit", {});

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(onQuit).toHaveBeenCalledOnce());
  });

  it("refuses to stop for anything but a JSON request from this computer's own page or command", async () => {
    const onQuit = vi.fn();
    server = await startTestServer((await mediaFolder([])).path, undefined, { onQuit });

    const form = await fetch(`${server.settingsUrl}/api/quit`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "" });
    const otherSite = await fetch(`${server.settingsUrl}/api/quit`, { ...jsonRequest("POST", {}), headers: { "Content-Type": "application/json", Origin: "http://evil.example" } });
    const getRequest = await fetch(`${server.settingsUrl}/api/quit`);

    expect([form.status, otherSite.status, getRequest.status]).toEqual([403, 403, 404]);
    expect(onQuit).not.toHaveBeenCalled();
  });

  it("offers no quitting when the Server wasn't given a way to stop", async () => {
    server = await startTestServer((await mediaFolder([])).path);

    expect((await change("POST", "/api/quit", {})).status).toBe(404);
  });
});

function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** A change made the way the settings page makes it. */
function change(method: string, path: string, body: unknown): Promise<Response> {
  return fetch(`${server!.settingsUrl}${path}`, jsonRequest(method, body));
}

async function settings(): Promise<unknown> {
  const response = await fetch(`${server!.settingsUrl}/api/settings`);
  expect(response.status).toBe(200);
  return response.json();
}

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`${server!.baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

async function titles(kind: "movies" | "series"): Promise<string[]> {
  return (await api<{ items: { title: string }[] }>(`/v1/${kind}`)).items.map((t) => t.title);
}

/** Asks every 100 ms until the expectation holds, failing after the timeout. */
async function eventually(expectation: () => Promise<void>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await expectation();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
