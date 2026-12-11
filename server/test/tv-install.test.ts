// Ticket #31: installing the TV App on the TV over the Wi-Fi with adb (`mytvflix tv` and the
// dashboard's "Install the TV App"), against a fake adb.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { TvAppRelease } from "../src/tv-app-release.js";
import { adbCandidates, findAdb, TvInstall, TvInstallError, type AdbRunner } from "../src/tv-install.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

const PAIRING = "192.168.1.20:37045";
const TV = "192.168.1.20:41235";
/** The start of a real Android app file (a zip), then some bytes. */
const APK = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("the TV App")]);

/** adb as the TV answers it: each command's words, set per test. */
class FakeAdb {
  calls: string[][] = [];
  replies: Record<string, string> = {
    pair: `Successfully paired to ${PAIRING} [guid=adb-ABC123-xyz]`,
    connect: `connected to ${TV}`,
    install: "Performing Streamed Install\nSuccess",
    disconnect: `disconnected ${TV}`,
    shell: "Innovex TV",
  };
  /** The installed file's bytes, read while adb installs it. */
  installed?: Buffer;

  run: AdbRunner = async (_adb, args) => {
    this.calls.push(args);
    const verb = args[0] === "-s" ? args[2]! : args[0]!;
    if (verb === "install") this.installed = await readFile(args.at(-1)!);
    return { code: 0, output: this.replies[verb] ?? "" };
  };
}

let dataFolder: string;
let adb: FakeAdb;

beforeEach(async () => {
  dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
  adb = new FakeAdb();
});

afterEach(async () => {
  await rm(dataFolder, { recursive: true, force: true });
});

/**
 * GitHub Releases as the TV App's download sees it: `v<version>/<file>` → bytes. Records every URL asked for.
 * Release 0.2.0 has the TV App and its SHA256SUMS.
 */
class FakeReleases {
  requests: string[] = [];
  files: Record<string, Buffer> = {
    "v0.2.0/MyTvFlix-0.2.0.apk": APK,
    "v0.2.0/SHA256SUMS": Buffer.from(
      `${sha256(Buffer.from("the installer"))}  MyTvFlix-Setup-0.2.0.exe\n${sha256(APK)}  MyTvFlix-0.2.0.apk\n`,
    ),
  };

  download = async (url: string): Promise<Response> => {
    this.requests.push(url);
    const file = this.files[url.replace("https://releases.example/", "")];
    return file ? new Response(new Uint8Array(file)) : new Response("Not Found", { status: 404 });
  };
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

let releases: FakeReleases;
beforeEach(() => {
  releases = new FakeReleases();
});

function release(version = "0.2.0") {
  return new TvAppRelease({ version, cacheFolder: join(dataFolder, "tv-app"), releasesUrl: "https://releases.example", download: releases.download });
}

/** A TvInstall with the fake adb and the fake GitHub Releases; null: adb isn't on this computer. */
function installer(adbPath: string | null = "/fake/adb", platform: NodeJS.Platform = "darwin", version = "0.2.0") {
  return new TvInstall({ adb: () => adbPath ?? undefined, dataFolder, platform, run: adb.run, release: release(version) });
}

async function apkFile(bytes = APK): Promise<string> {
  const file = join(dataFolder, "app-release.apk");
  await writeFile(file, bytes);
  return file;
}

async function refusal(action: Promise<unknown>): Promise<TvInstallError> {
  const error = await action.then(() => undefined, (e: unknown) => e);
  expect(error).toBeInstanceOf(TvInstallError);
  return error as TvInstallError;
}

describe("Pairing", () => {
  it("runs adb pair with the pairing screen's address and code", async () => {
    const message = await installer().pair(` ${PAIRING} `, "482913");

    expect(adb.calls).toEqual([["pair", PAIRING, "482913"]]);
    expect(message).toMatch(/^Paired with the TV/);
  });

  it("says to open the pairing screen again when the TV refuses the code", async () => {
    adb.replies.pair = "Failed: Wrong password or connection was dropped.";

    const error = await refusal(installer().pair(PAIRING, "482913"));

    expect(error.message).toBe("The TV didn't accept the pairing (adb: Failed: Wrong password or connection was dropped.).");
    expect(error.fix).toMatch(/Pair device with pairing code/);
  });

  it("refuses an address without a port, or that isn't an address, or a code that isn't 6 digits, before running adb", async () => {
    expect((await refusal(installer().pair("192.168.1.20", "482913"))).message).toBe("Give the port too, like 192.168.1.20:37045.");
    expect((await refusal(installer().pair("--help", "482913"))).message).toMatch(/isn't a TV address/);
    expect((await refusal(installer().pair(`${PAIRING}; rm -rf /`, "482913"))).message).toMatch(/isn't a TV address/);
    expect((await refusal(installer().pair(PAIRING, "48291"))).message).toMatch(/6 digits/);
    expect(adb.calls).toEqual([]);
  });
});

describe("Installing", () => {
  it("connects, installs as an update (adb install -r), disconnects, and remembers the address", async () => {
    const tv = installer();
    const file = await apkFile();

    const message = await tv.install(file, TV);

    expect(adb.calls).toEqual([
      ["connect", TV],
      ["-s", TV, "install", "-r", file],
      // Compiled fully now, so it is smooth from its first launch.
      ["-s", TV, "shell", "cmd", "package", "compile", "-m", "speed", "-f", "com.mytvflix.tv"],
      ["disconnect", TV],
    ]);
    expect(adb.installed).toEqual(APK);
    expect(message).toMatch(/^Installed the TV App/);
    expect((await tv.status()).lastAddress).toBe(TV);
  });

  it("uses the address used last when none is given, and asks for one when there is none", async () => {
    const file = await apkFile();
    expect((await refusal(installer().install(file))).message).toMatch(/Give the TV's address/);

    await installer().check(TV);
    adb.calls = [];
    await installer().install(file);

    expect(adb.calls[0]).toEqual(["connect", TV]);
  });

  it("says Wireless debugging may be off or its port changed when the TV doesn't answer (adb connect still exits with 0)", async () => {
    adb.replies.connect = `failed to connect to '${TV}': Connection refused`;

    const error = await refusal(installer().install(await apkFile(), TV));

    expect(error.message).toBe(`Couldn't reach the TV at ${TV} (adb: failed to connect to '${TV}': Connection refused).`);
    expect(error.fix).toMatch(/Wireless debugging is on/);
    expect(error.fix).toMatch(/port changes whenever the TV restarts/);
    expect(adb.calls.map((c) => c[0])).toEqual(["connect"]);
  });

  it("says to pair first when the TV doesn't know this computer", async () => {
    adb.replies.connect = `failed to authenticate to ${TV}`;

    const error = await refusal(installer().install(await apkFile(), TV));

    expect(error.message).toBe("The TV doesn't know this computer yet.");
    expect(error.fix).toMatch(/mytvflix tv pair/);
  });

  it("explains a TV App signed elsewhere, and still disconnects", async () => {
    adb.replies.install =
      "Performing Streamed Install\nadb: failed to install app-release.apk: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package com.mytvflix.tv signatures do not match newer version; ignoring!]";

    const error = await refusal(installer().install(await apkFile(), TV));

    expect(error.message).toMatch(/signed somewhere else/);
    expect(error.fix).toMatch(/Settings → Apps → MyTvFlix → Uninstall/);
    expect(adb.calls.at(-1)).toEqual(["disconnect", TV]);
  });

  it("says to allow this computer on the TV when an older TV hasn't yet", async () => {
    adb.replies.install = "adb: device unauthorized.\nThis adb server's $ADB_VENDOR_KEYS is not set";

    const error = await refusal(installer().install(await apkFile(), TV));

    expect(error.message).toBe("The TV hasn't allowed this computer yet.");
    expect(error.fix).toMatch(/Allow USB debugging/);
  });

  it("refuses a missing file, or one that isn't an Android app, before reaching the TV", async () => {
    expect((await refusal(installer().install(join(dataFolder, "nothing.apk"), TV))).message).toMatch(/There's no file at/);
    expect((await refusal(installer().install(await apkFile(Buffer.from("<html>")), TV))).message).toMatch(/isn't an Android app/);
    expect(adb.calls).toEqual([]);
  });

  it("does one thing at a time", async () => {
    const tv = installer();
    const file = await apkFile();

    const [first, second] = await Promise.allSettled([tv.install(file, TV), tv.install(file, TV)]);

    expect(first.status).toBe("fulfilled");
    expect(second.status === "rejected" && (second.reason as Error).message).toMatch(/Already talking to the TV/);
  });

  it("checks that the TV answers, naming it", async () => {
    expect(await installer().check(TV)).toBe(`The TV (Innovex TV) answers at ${TV}: ready to install the TV App.`);
    expect(adb.calls).toEqual([["connect", TV], ["-s", TV, "shell", "getprop", "ro.product.model"], ["disconnect", TV]]);
  });
});

describe("Installing the TV App from GitHub Releases (no file given)", () => {
  it("downloads the release matching the Server's version, checks it against SHA256SUMS, and installs it", async () => {
    const message = await installer().install(undefined, TV);

    expect(message).toMatch(/^Installed the TV App/);
    expect(releases.requests).toEqual(["https://releases.example/v0.2.0/SHA256SUMS", "https://releases.example/v0.2.0/MyTvFlix-0.2.0.apk"]);
    const cached = join(dataFolder, "tv-app", "MyTvFlix-0.2.0.apk");
    expect(adb.calls.find((c) => c[2] === "install")).toEqual(["-s", TV, "install", "-r", cached]);
    expect(adb.installed).toEqual(APK);
  });

  it("keeps the checked file, so the next install (another TV, say) downloads nothing", async () => {
    expect((await installer().status()).release).toEqual({ version: "0.2.0", downloaded: false });
    await installer().install(undefined, TV);
    releases.requests = [];

    await installer().install(undefined, TV);

    expect(releases.requests).toEqual([]);
    expect(adb.calls.filter((c) => c[2] === "install")).toHaveLength(2);
    expect((await installer().status()).release).toEqual({ version: "0.2.0", downloaded: true });
  });

  it("refuses a download that doesn't match its checksum: nothing is installed or kept", async () => {
    releases.files["v0.2.0/MyTvFlix-0.2.0.apk"] = Buffer.concat([APK, Buffer.from(" changed on the way")]);

    const error = await refusal(installer().install(undefined, TV));

    expect(error.message).toMatch(/doesn't match the checksum its release gives \(SHA256SUMS\), so it was not installed/);
    expect(adb.calls).toEqual([]);
    expect(await readdir(join(dataFolder, "tv-app"))).toEqual([]);
  });

  it("says to give a file when this version has no release, or the release has no TV App", async () => {
    const unreleased = await refusal(installer("/fake/adb", "darwin", "0.1.0").install(undefined, TV));
    expect(unreleased.message).toBe("There is no TV App 0.1.0 on GitHub Releases: this mytvflix is a version that wasn't released.");
    expect(unreleased.fix).toMatch(/mytvflix tv install --apk <file>/);

    releases.files["v0.2.0/SHA256SUMS"] = Buffer.from(`${sha256(APK)}  something-else.apk\n`);
    expect((await refusal(installer().install(undefined, TV))).message).toMatch(/has no TV App in its SHA256SUMS/);
    expect(adb.calls).toEqual([]);
  });

  it("says to check the internet connection when GitHub can't be reached", async () => {
    const offline = new TvInstall({
      adb: () => "/fake/adb",
      dataFolder,
      run: adb.run,
      release: new TvAppRelease({
        version: "0.2.0",
        cacheFolder: join(dataFolder, "tv-app"),
        download: () => Promise.reject(new Error("getaddrinfo ENOTFOUND github.com")),
      }),
    });

    const error = await refusal(offline.install(undefined, TV));

    expect(error.message).toBe("Couldn't download the TV App from GitHub (getaddrinfo ENOTFOUND github.com).");
    expect(error.fix).toMatch(/^Check this computer's internet connection/);
  });

  it("keeps only the newest version's file", async () => {
    await installer().install(undefined, TV);
    releases.files["v0.3.0/MyTvFlix-0.3.0.apk"] = APK;
    releases.files["v0.3.0/SHA256SUMS"] = Buffer.from(`${sha256(APK)}  MyTvFlix-0.3.0.apk\n`);

    await installer("/fake/adb", "darwin", "0.3.0").install(undefined, TV);

    expect(await readdir(join(dataFolder, "tv-app"))).toEqual(["MyTvFlix-0.3.0.apk"]);
  });
});

describe("Finding adb", () => {
  it("looks on the PATH first, then where Android Studio, Homebrew and winget put it", () => {
    expect(adbCandidates("darwin", { PATH: "/usr/bin:/bin" }, "/Users/me")).toEqual([
      "/usr/bin/adb",
      "/bin/adb",
      "/Users/me/Library/Android/sdk/platform-tools/adb",
      "/opt/homebrew/bin/adb",
      "/usr/local/bin/adb",
      "/opt/homebrew/share/android-commandlinetools/platform-tools/adb",
    ]);
    const windows = adbCandidates("win32", { Path: "C:\\Tools", LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" }, "C:\\Users\\me");
    expect(windows[0]).toMatch(/^C:\\Tools[\\/]adb\.exe$/);
    expect(windows.some((path) => /WinGet[\\/]Links[\\/]adb\.exe$/.test(path))).toBe(true);
    expect(adbCandidates("linux", { PATH: "", ANDROID_HOME: "/opt/android" }, "/home/me")[0]).toBe("/opt/android/platform-tools/adb");
  });

  it("finds the first one that exists", () => {
    const found = findAdb("darwin", { PATH: "/usr/bin" }, "/Users/me", (path) => path === "/opt/homebrew/bin/adb");
    expect(found).toBe("/opt/homebrew/bin/adb");
    expect(findAdb("darwin", { PATH: "/usr/bin" }, "/Users/me", () => false)).toBeUndefined();
  });

  it("says how to get adb on each system when it is missing", async () => {
    expect(await installer(null, "darwin").status()).toMatchObject({ adb: null, adbHelp: expect.stringContaining("brew install --cask android-platform-tools") });
    expect((await installer(null, "win32").status()).adbHelp).toContain("winget install Google.PlatformTools");
    expect((await installer(null, "linux").status()).adbHelp).toContain("sudo apt install adb");
    expect((await refusal(installer(null).pair(PAIRING, "482913"))).message).toMatch(/needs Android's adb tool/);
  });
});

describe("Dashboard: Install the TV App", () => {
  let folder: MediaFolder | undefined;
  let server: RunningServer | undefined;

  afterEach(async () => {
    await server?.close();
    await folder?.remove();
    server = folder = undefined;
  });

  async function start(adbPath: string | null = "/fake/adb") {
    folder = await createMediaFolder([]);
    server = await startTestServer(folder.path, undefined, { tvInstall: installer(adbPath) });
  }

  function install(address: string, headers: Record<string, string> = { "Content-Type": "application/json" }) {
    return fetch(`${server!.settingsUrl}/api/tv/install`, { method: "POST", headers, body: JSON.stringify({ address }) });
  }

  it("says whether adb is here, and how to get it", async () => {
    await start(null);
    const state = await (await fetch(`${server!.settingsUrl}/api/tv`)).json();
    expect(state).toEqual({ adb: null, adbHelp: expect.stringContaining("adb"), release: { version: "0.2.0", downloaded: false } });
  });

  it("pairs from the form", async () => {
    await start();
    const response = await fetch(`${server!.settingsUrl}/api/tv/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: PAIRING, code: "482913" }),
    });

    expect(response.status).toBe(200);
    expect((await response.json()).message).toMatch(/^Paired/);
    expect(adb.calls).toEqual([["pair", PAIRING, "482913"]]);
  });

  it("installs the TV App of this version from GitHub Releases, and remembers the TV", async () => {
    await start();

    const response = await install(TV);

    expect(response.status).toBe(200);
    expect((await response.json()).message).toMatch(/^Installed the TV App/);
    expect(adb.installed).toEqual(APK);
    expect(releases.requests).toHaveLength(2);
    const state = await (await fetch(`${server!.settingsUrl}/api/tv`)).json();
    expect(state.release).toEqual({ version: "0.2.0", downloaded: true });
    expect(state.lastAddress).toBe(TV);
  });

  it("answers what went wrong, with the fix", async () => {
    await start();
    adb.replies.connect = `failed to connect to '${TV}': Connection refused`;

    const response = await install(TV);

    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/^Couldn't reach the TV .* On the TV, check that Wireless debugging is on/);
  });

  it("refuses an install or pairing from another site, or sent as a form, and takes no file", async () => {
    await start();

    const otherSite = await install(TV, { "Content-Type": "application/json", Origin: "http://evil.example" });
    const asForm = await install(TV, { "Content-Type": "text/plain" });
    const aFile = await fetch(`${server!.settingsUrl}/api/tv/install?address=${encodeURIComponent(TV)}`, {
      method: "POST",
      headers: { "Content-Type": "application/vnd.android.package-archive" },
      body: new Uint8Array(APK),
    });
    const pairFromOtherSite = await fetch(`${server!.settingsUrl}/api/tv/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://evil.example" },
      body: JSON.stringify({ address: PAIRING, code: "482913" }),
    });

    expect([otherSite.status, asForm.status, aFile.status, pairFromOtherSite.status]).toEqual([403, 403, 403, 403]);
    expect(adb.calls).toEqual([]);
    expect(releases.requests).toEqual([]);
  });
});

describe("TV App self-update route (GET /v1/tv-app, #16)", () => {
  let folder: MediaFolder | undefined;
  let server: RunningServer | undefined;

  afterEach(async () => {
    await server?.close();
    await folder?.remove();
    server = folder = undefined;
  });

  async function start(version = "0.2.0") {
    folder = await createMediaFolder([]);
    server = await startTestServer(folder.path, undefined, { tvAppRelease: release(version) });
  }

  it("serves the checked APK with its version and SHA-256, and caches it for the next TV", async () => {
    await start();

    const first = await fetch(`${server!.baseUrl}/v1/tv-app`);
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(first.headers.get("content-disposition")).toBe('attachment; filename="MyTvFlix-0.2.0.apk"');
    expect(first.headers.get("content-length")).toBe(String(APK.length));
    expect(first.headers.get("x-mytvflix-version")).toBe("0.2.0");
    expect(first.headers.get("x-mytvflix-sha256")).toBe(sha256(APK));
    expect(Buffer.from(await first.arrayBuffer())).toEqual(APK);
    expect(releases.requests).toEqual(["https://releases.example/v0.2.0/SHA256SUMS", "https://releases.example/v0.2.0/MyTvFlix-0.2.0.apk"]);

    // Second TV updating downloads nothing from GitHub.
    releases.requests = [];
    const second = await fetch(`${server!.baseUrl}/v1/tv-app`);
    expect(second.status).toBe(200);
    expect(Buffer.from(await second.arrayBuffer())).toEqual(APK);
    expect(releases.requests).toEqual([]);

    const head = await fetch(`${server!.baseUrl}/v1/tv-app`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("x-mytvflix-sha256")).toBe(sha256(APK));
    expect((await head.arrayBuffer()).byteLength).toBe(0);
  });

  it("shares one GitHub download when two TVs update at the same time", async () => {
    await start();

    const [a, b] = await Promise.all([fetch(`${server!.baseUrl}/v1/tv-app`), fetch(`${server!.baseUrl}/v1/tv-app`)]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect(Buffer.from(await a.arrayBuffer())).toEqual(APK);
    expect(Buffer.from(await b.arrayBuffer())).toEqual(APK);
    expect(releases.requests).toEqual(["https://releases.example/v0.2.0/SHA256SUMS", "https://releases.example/v0.2.0/MyTvFlix-0.2.0.apk"]);
  });

  it("refuses to serve an APK that doesn't match SHA256SUMS, and keeps nothing", async () => {
    await start();
    releases.files["v0.2.0/MyTvFlix-0.2.0.apk"] = Buffer.concat([APK, Buffer.from(" tampered")]);

    const response = await fetch(`${server!.baseUrl}/v1/tv-app`);

    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/doesn't match the checksum its release gives \(SHA256SUMS\)/);
    expect(await readdir(join(dataFolder, "tv-app"))).toEqual([]);
  });

  it("answers 404 with a clear error when this Server's version has no GitHub release", async () => {
    await start("0.1.0");

    const response = await fetch(`${server!.baseUrl}/v1/tv-app`);

    expect(response.status).toBe(404);
    expect((await response.json()).error).toMatch(/There is no TV App 0\.1\.0 on GitHub Releases/);
  });

  it("sits behind Only approved TVs and does not touch GitHub for unapproved devices", async () => {
    await start();
    const enable = await fetch(`${server!.settingsUrl}/api/approved-tvs`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ on: true }),
    });
    expect(enable.status).toBe(200);

    const refused = await fetch(`${server!.baseUrl}/v1/tv-app`);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: "approval-needed" });
    expect(releases.requests).toEqual([]);
  });
});
