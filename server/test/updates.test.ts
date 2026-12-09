// Ticket #13: noticing a newer MyTvFlix and updating in one step. The Server asks a fake GitHub for
// its latest release (never the real one), and the Windows installer is downloaded from fake
// Releases and "run" by a stand-in, so nothing here uses the network or starts a program.
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import packageJson from "../package.json" with { type: "json" };
import { describeStatus, type RunningStatus } from "../src/control.js";
import { CHECK_EVERY_MS, windowsInstallerUpdate, type LatestRelease, type UpdateHow, type UpdateStatus } from "../src/updates.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

const CURRENT = packageJson.version;

let folder: MediaFolder;
let dataFolder: string;
let server: RunningServer | undefined;
let now: number;

/** GitHub's latest release, as the Server's check sees it; counts the checks. */
class FakeGitHub {
  asked = 0;
  latest: LatestRelease | Error = { version: CURRENT, url: `https://github.com/YThana/MyTvFlix/releases/tag/v${CURRENT}` };

  latestRelease = async (): Promise<LatestRelease> => {
    this.asked++;
    if (this.latest instanceof Error) throw this.latest;
    return this.latest;
  };

  release(version: string): void {
    this.latest = { version, url: `https://github.com/YThana/MyTvFlix/releases/tag/v${version}` };
  }
}

let github: FakeGitHub;

beforeEach(async () => {
  folder = await createMediaFolder([]);
  dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
  github = new FakeGitHub();
  now = Date.parse("2026-12-09T10:00:00Z");
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await folder.remove();
  await rm(dataFolder, { recursive: true, force: true });
});

/** Starts the Server (again) on the same data folder, and waits for its first check, if it makes one. */
async function start({ how = "npm", install }: { how?: UpdateHow; install?: (version: string) => Promise<void> } = {}) {
  await server?.close();
  const askedBefore = github.asked;
  server = await startTestServer(folder.path, dataFolder, {
    updates: { how, install, latestRelease: github.latestRelease, clock: () => now },
  });
  // The check at start-up runs by itself: wait until it has been saved (or, when none is due, a moment).
  const checked = new Date(now).toISOString();
  for (let i = 0; i < 50; i++) {
    if (github.asked > askedBefore && (await update()).checkedAt === checked) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  return server;
}

async function settings(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${server!.settingsUrl}${path}`, {
    method,
    headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function update(): Promise<UpdateStatus> {
  return (await settings("GET", "/api/update")).json() as Promise<UpdateStatus>;
}

async function checkNow(): Promise<UpdateStatus> {
  return (await settings("POST", "/api/update/check", {})).json() as Promise<UpdateStatus>;
}

describe("Updates: noticing a newer version", () => {
  it("says when a newer version is out, with how to update this Server", async () => {
    github.release("9.9.9");
    await start();

    expect(await update()).toEqual({
      on: true,
      current: CURRENT,
      latest: { version: "9.9.9", url: "https://github.com/YThana/MyTvFlix/releases/tag/v9.9.9" },
      available: true,
      checkedAt: new Date(now).toISOString(),
      error: null,
      how: "npm",
      instructions: "Run: mytvflix update",
      canInstall: false,
    });
  });

  it("is up to date when the latest release is this version", async () => {
    await start();

    expect(await update()).toMatchObject({ latest: { version: CURRENT }, available: false });
  });

  it("compares versions by number, a pre-release coming before its release", async () => {
    const [major, minor, patch] = CURRENT.split(".").map(Number) as [number, number, number];
    const cases: [string, boolean][] = [
      [`${major}.${minor}.${patch + 1}`, true],
      [`${major}.${minor + 10}.0`, true], // 0.10.0 is newer than 0.9.0, though "10" < "9" as text
      [`${major + 1}.0.0`, true],
      [`${major}.${minor}.${patch + 1}-rc.1`, true],
      [CURRENT, false],
      [`${CURRENT}-rc.1`, false], // the release candidate of this very version
      ["0.0.0", false],
    ];
    await start();
    for (const [latest, newer] of cases) {
      github.release(latest);
      expect({ latest, available: (await checkNow()).available }).toEqual({ latest, available: newer });
    }
  });

  it("asks GitHub at most once a day, also across restarts", async () => {
    github.release("9.9.9");
    await start();
    expect(github.asked).toBe(1);

    now += 23 * 60 * 60_000;
    await start();
    expect(github.asked).toBe(1);
    expect(await update()).toMatchObject({ available: true, latest: { version: "9.9.9" } });

    now += 2 * 60 * 60_000; // a day and an hour after the first check
    await start();
    expect(github.asked).toBe(2);
    expect(now - Date.parse((await update()).checkedAt!)).toBeLessThan(CHECK_EVERY_MS);
  });

  it("keeps what it found when a check fails, and tries again an hour later", async () => {
    github.release("9.9.9");
    await start();
    now += 25 * 60 * 60_000;
    github.latest = new Error("GitHub can't be reached (getaddrinfo ENOTFOUND api.github.com)");
    await start();

    expect(await update()).toMatchObject({
      available: true,
      latest: { version: "9.9.9" },
      error: "GitHub can't be reached (getaddrinfo ENOTFOUND api.github.com)",
    });

    now += 30 * 60_000;
    await start();
    expect(github.asked).toBe(2);
    now += 31 * 60_000;
    await start();
    expect(github.asked).toBe(3);
  });

  it("can be turned off, and then never asks; Check now still does", async () => {
    await start();
    expect((await (await settings("PUT", "/api/update", { on: false })).json()) as UpdateStatus).toMatchObject({ on: false });

    now += 3 * CHECK_EVERY_MS;
    await start();
    expect(github.asked).toBe(1);
    expect(await update()).toMatchObject({ on: false });

    github.release("9.9.9");
    expect(await checkNow()).toMatchObject({ on: false, available: true });
    expect(github.asked).toBe(2);
  });

  it("is in the Server's status, for mytvflix status and the Doctor", async () => {
    github.release("9.9.9");
    await start();

    const status = (await (await settings("GET", "/api/status")).json()) as RunningStatus;

    expect(status.update).toMatchObject({ available: true, latest: { version: "9.9.9" } });
    expect(describeStatus(status, 8800)).toContain(`Update: MyTvFlix 9.9.9 is out (this is ${CURRENT}). Run: mytvflix update`);
  });

  it("takes changes only from the settings page itself", async () => {
    await start();

    const otherSite = await settings("PUT", "/api/update", { on: false }, { Origin: "http://evil.example" });
    const notJson = await settings("POST", "/api/update/check", undefined, { "Content-Type": "text/plain" });

    expect(otherSite.status).toBe(403);
    expect(notJson.status).toBe(403);
    expect(await update()).toMatchObject({ on: true });
  });

  it("isn't offered by a Server that doesn't check", async () => {
    server = await startTestServer(folder.path, dataFolder);

    expect((await settings("GET", "/api/update")).status).toBe(404);
    expect(((await (await settings("GET", "/api/status")).json()) as RunningStatus).update).toBeNull();
  });
});

// ---- Windows: one click ----

const INSTALLER = Buffer.from("MZ the MyTvFlix installer");

/** GitHub Releases for the installer download: `v<version>/<file>` → bytes. */
class FakeReleases {
  files: Record<string, Buffer> = {
    "v9.9.9/MyTvFlix-Setup-9.9.9.exe": INSTALLER,
    "v9.9.9/SHA256SUMS": Buffer.from(`${sha256(Buffer.from("tv app"))}  MyTvFlix-9.9.9.apk\n${sha256(INSTALLER)}  MyTvFlix-Setup-9.9.9.exe\n`),
  };
  asked: string[] = [];

  download = async (url: string): Promise<Response> => {
    this.asked.push(url);
    const file = this.files[url.replace("https://releases.example/", "")];
    return file ? new Response(new Uint8Array(file)) : new Response("Not Found", { status: 404 });
  };
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

describe("Updates: one click on Windows", () => {
  let releases: FakeReleases;
  let launched: { file: string; args: string[] }[];

  beforeEach(() => {
    releases = new FakeReleases();
    launched = [];
  });

  const installer = () =>
    windowsInstallerUpdate(dataFolder, CURRENT, {
      download: releases.download,
      releasesUrl: "https://releases.example",
      launch: (file, args) => void launched.push({ file, args }),
    });

  it("downloads the installer, checks it against SHA256SUMS and runs it silently", async () => {
    github.release("9.9.9");
    await start({ how: "installer", install: installer() });
    expect(await update()).toMatchObject({ canInstall: true, instructions: "Select Update on the settings page (or Update on the MyTvFlix icon by the clock)." });

    const response = await settings("POST", "/api/update/install", {});

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ message: "Installing MyTvFlix 9.9.9. The Server stops, and starts again in a minute or so." });
    expect(launched).toEqual([{ file: join(dataFolder, "updates", "MyTvFlix-Setup-9.9.9.exe"), args: ["/SILENT", "/SUPPRESSMSGBOXES", "/NORESTART"] }]);
    expect(releases.asked).toEqual(["https://releases.example/v9.9.9/SHA256SUMS", "https://releases.example/v9.9.9/MyTvFlix-Setup-9.9.9.exe"]);
  });

  it("never runs an installer that doesn't match its checksum, and keeps none", async () => {
    releases.files["v9.9.9/MyTvFlix-Setup-9.9.9.exe"] = Buffer.from("MZ something else");
    github.release("9.9.9");
    await start({ how: "installer", install: installer() });

    const response = await settings("POST", "/api/update/install", {});

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toContain(
      "The downloaded Windows installer 9.9.9 doesn't match the checksum its release gives (SHA256SUMS)",
    );
    expect(launched).toEqual([]);
    expect(await readdir(join(dataFolder, "updates"))).toEqual([]);
  });

  it("has nothing to install when this is the latest version", async () => {
    await start({ how: "installer", install: installer() });

    const response = await settings("POST", "/api/update/install", {});

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: `MyTvFlix ${CURRENT} is the latest version.` });
    expect(launched).toEqual([]);
  });

  it("isn't offered where the Server can't update itself (npm, the repository)", async () => {
    github.release("9.9.9");
    await start({ how: "source" });

    const response = await settings("POST", "/api/update/install", {});

    expect(await update()).toMatchObject({ canInstall: false, instructions: "Update this copy of the repository (git pull), then restart the Server." });
    expect(response.status).toBe(400);
  });
});
