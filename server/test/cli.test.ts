// Ticket #25: the `mytvflix` command, run as people run it: the built bundle the npm package
// ships (dist/mytvflix.js), as a separate program.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMediaFolder, type MediaFolder } from "./seam.js";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
const bundle = join(serverDir, "dist", "mytvflix.js");
const run = promisify(execFile);

let dataFolder: string;
/** Where the fake browser writes each address it is asked to open. */
let opened: string;
let env: NodeJS.ProcessEnv;
let settingsPort: number;
let foreground: ChildProcess | undefined;
let mediaFolder: MediaFolder | undefined;

/** The tag of GitHub's latest release, as the fake GitHub every command and Server here asks gives it. */
let latestTag: string;
let latestReleaseUrl: string;

beforeAll(async () => {
  await run(process.execPath, ["--import", "tsx", "scripts/build-cli.ts"], { cwd: serverDir });
  const github = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ tag_name: latestTag, html_url: `https://github.com/YThana/MyTvFlix/releases/tag/${latestTag}` }));
  });
  await new Promise<void>((resolve) => github.listen(0, "127.0.0.1", resolve));
  github.unref();
  latestReleaseUrl = `http://127.0.0.1:${(github.address() as AddressInfo).port}/repos/YThana/MyTvFlix/releases/latest`;
}, 60_000);

beforeEach(async () => {
  dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
  opened = join(dataFolder, "opened.txt");
  // A fake `open` (macOS) and `xdg-open` (Linux): no real browser opens during tests.
  const bin = await mkdtemp(join(tmpdir(), "mytvflix-bin-"));
  for (const name of ["open", "xdg-open"]) {
    await writeFile(join(bin, name), `#!/bin/sh\necho "$@" >> "${opened}"\n`);
    await chmod(join(bin, name), 0o755);
  }
  // A fake adb that answers as a TV with Wireless debugging does, logging each command.
  await writeFile(
    join(bin, "adb"),
    `#!/bin/sh
echo "$@" >> "${join(dataFolder, "adb.txt")}"
case "$1" in
  pair) echo "Successfully paired to $2 [guid=adb-ABC123-xyz]" ;;
  connect) echo "connected to $2" ;;
  disconnect) echo "disconnected $2" ;;
  -s) case "$3" in install) echo "Performing Streamed Install"; echo "Success" ;; shell) echo "Innovex TV" ;; esac ;;
esac
`,
  );
  await chmod(join(bin, "adb"), 0o755);
  // A fake npm, logging each command; it fails when NPM_FAILS is set.
  await writeFile(join(bin, "npm"), `#!/bin/sh\necho "$@" >> "${join(dataFolder, "npm.txt")}"\n[ -z "$NPM_FAILS" ] || { echo "npm error code EACCES" >&2; exit 243; }\n`);
  await chmod(join(bin, "npm"), 0o755);
  settingsPort = await freePort();
  latestTag = `v${(JSON.parse(await readFile(join(serverDir, "package.json"), "utf8")) as { version: string }).version}`;
  // Never the real data folder, settings port or GitHub.
  env = {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    MYTVFLIX_DATA_FOLDER: dataFolder,
    MYTVFLIX_SETTINGS_PORT: String(settingsPort),
    MYTVFLIX_LATEST_RELEASE_URL: latestReleaseUrl,
  };
});

afterEach(async () => {
  await mytvflix(["stop"]); // a Server started in the background by `open`
  if (foreground && foreground.exitCode === null) {
    const exited = new Promise((resolve) => foreground!.once("exit", resolve));
    foreground.kill();
    await exited;
  }
  foreground = undefined;
  await mediaFolder?.remove();
  mediaFolder = undefined;
  await rm(dataFolder, { recursive: true, force: true });
}, 30_000);

/** Runs `mytvflix <args>` to the end. */
async function mytvflix(args: string[]): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [bundle, ...args], { env, timeout: 40_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? Number((error as { code?: number }).code ?? 1) : 0, out: stdout, err: stderr });
    });
  });
}

/** Runs `mytvflix <args>` as the Server in the foreground, resolving once it is up. */
async function startForeground(args: string[]): Promise<ChildProcess> {
  const child = spawn(process.execPath, [bundle, ...args], { env });
  foreground = child;
  let output = "";
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Didn't start:\n${output}`)), 20_000);
    const check = (chunk: Buffer) => {
      output += chunk;
      if (output.includes("Library scan finished")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout!.on("data", check);
    child.stderr!.on("data", check);
    child.once("exit", () => reject(new Error(`Exited:\n${output}`)));
  });
  return child;
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

async function openedPages(): Promise<string[]> {
  return (await readFile(opened, "utf8").catch(() => "")).split("\n").filter(Boolean);
}

describe("mytvflix: help and version", { timeout: 60_000 }, () => {
  it("prints its version, the one in package.json", async () => {
    const { version } = JSON.parse(await readFile(join(serverDir, "package.json"), "utf8")) as { version: string };

    expect(await mytvflix(["--version"])).toMatchObject({ code: 0, out: `${version}\n` });
  });

  it("lists its commands", async () => {
    const { code, out } = await mytvflix(["help"]);

    expect(code).toBe(0);
    for (const command of ["start", "status", "monitor", "qr", "stop", "open", "help"]) expect(out).toMatch(new RegExp(`^  ${command} `, "m"));
  });

  it("explains each command, asked either way", async () => {
    const asked = await mytvflix(["help", "status"]);
    const flag = await mytvflix(["status", "--help"]);

    expect(asked.out).toContain("Usage: mytvflix status");
    expect(flag.out).toBe(asked.out);
    expect((await mytvflix(["help", "start"])).out).toContain("--media-folder <path>");
  });

  it("refuses an unknown command or option, with the help, and exit code 2", async () => {
    const command = await mytvflix(["fly"]);
    const option = await mytvflix(["status", "--colour"]);

    expect(command.code).toBe(2);
    expect(command.err).toContain("Unknown command: fly");
    expect(command.err).toContain("Usage: mytvflix");
    expect(option.code).toBe(2);
    expect(option.err).toContain("Usage: mytvflix status");
  });
});

describe("mytvflix, not in a terminal", { timeout: 60_000 }, () => {
  it("prints plain text: no colours, and the log instead of the live monitor", async () => {
    const server = await startForeground(["--port", "0"]);
    let log = "";
    server.stdout!.on("data", (chunk: Buffer) => (log += chunk));

    const outputs = [await mytvflix(["help"]), await mytvflix(["status"]), await mytvflix(["fly"]), await mytvflix(["stop"])];

    for (const { out, err } of outputs) expect(out + err).not.toContain("\x1b");
    await expect.poll(() => log).toContain("Stopping the MyTvFlix Server.");
    expect(log).not.toContain("\x1b");
  });

  it("says that the monitor needs a terminal, with exit code 1", async () => {
    const { code, err } = await mytvflix(["monitor"]);

    expect(code).toBe(1);
    expect(err).toContain("The live monitor needs a terminal. For the same as text: mytvflix status");
  });
});

describe("mytvflix status and stop", { timeout: 60_000 }, () => {
  it("says when the Server isn't running, with exit code 1", async () => {
    const status = await mytvflix(["status"]);
    const json = await mytvflix(["status", "--json"]);

    expect(status.code).toBe(1);
    expect(status.out).toContain("The MyTvFlix Server isn't running");
    expect(JSON.parse(json.out)).toEqual({ running: false, state: "stopped" });
  });

  it("shows a running Server: where the TV App finds it and its Library", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    await startForeground(["start", "--media-folder", mediaFolder.path, "--port", "0"]);

    const { code, out } = await mytvflix(["status"]);
    const json = JSON.parse((await mytvflix(["status", "--json"])).out);

    expect(code).toBe(0);
    expect(out).toMatch(/^MyTvFlix Server \S+ is running as ".+" \(process \d+\)\.$/m);
    expect(out).toMatch(/^TV App address: http:\/\/\S+:\d+$/m);
    expect(out).toContain(`Settings: http://localhost:${settingsPort}`);
    expect(out).toContain("Library: 1 Movie, 0 Series, 0 Episodes");
    expect(json).toMatchObject({ running: true, movies: 1, server: { pid: foreground!.pid } });
  });

  it("starts with keeping the computer awake turned off by --no-keep-awake", async () => {
    await startForeground(["--port", "0", "--no-keep-awake"]);

    const state = await (await fetch(`http://127.0.0.1:${settingsPort}/api/keep-awake`)).json();

    expect(state).toMatchObject({ enabled: false });
  });

  it("starts the Server with no command at all, as npm start always did", async () => {
    await startForeground(["--port", "0"]);

    expect((await mytvflix(["status"])).code).toBe(0);
  });

  it("shows a QR code that lets a phone or tablet in", async () => {
    expect(await mytvflix(["qr"])).toMatchObject({ code: 1, out: expect.stringContaining("isn't running") });
    await startForeground(["--port", "0"]);

    const { code, out } = await mytvflix(["qr"]);

    expect(code).toBe(0);
    expect(out).toMatch(/(?:[ ▀▄█]{33,}\n){16}/);
    expect(out).toContain("Point the camera of your iPad or phone at it.");
    expect(out).toMatch(/Or type http:\/\/\S+ in its browser/);
    expect(out, "the secret is only in the QR code").not.toContain("allow=");
  });

  it("stops a running Server and waits until it has stopped", async () => {
    const server = await startForeground(["--port", "0"]);
    const exited = new Promise<number | null>((resolve) => server.once("exit", resolve));

    const stop = await mytvflix(["stop"]);

    expect(stop).toMatchObject({ code: 0, out: "Stopped the MyTvFlix Server.\n" });
    expect(await exited).toBe(0);
    expect((await mytvflix(["status"])).code).toBe(1);
  });

  it("has nothing to stop when the Server isn't running", async () => {
    expect(await mytvflix(["stop"])).toMatchObject({ code: 0, out: "The MyTvFlix Server isn't running.\n" });
  });

  it("doesn't take another program on the settings port for the Server", async () => {
    const other = createServer((_req, res) => res.end("hello")).listen(settingsPort, "127.0.0.1");
    try {
      const status = await mytvflix(["status"]);
      const stop = await mytvflix(["stop"]);

      expect(status.code).toBe(1);
      expect(status.out).toContain("not a MyTvFlix Server");
      expect(stop.code).toBe(1);
    } finally {
      await new Promise((resolve) => other.close(resolve));
    }
  });
});

describe("mytvflix doctor", { timeout: 60_000 }, () => {
  it("finds a running Server the way the TV App does, and its Library", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    await startForeground(["start", "--media-folder", mediaFolder.path, "--port", "0"]);

    const { out } = await mytvflix(["doctor", "--json"]);
    const results = JSON.parse(out) as { check: string; status: string }[];

    expect(results).toContainEqual(expect.objectContaining({ check: "Server", status: "ok" }));
    expect(results).toContainEqual(expect.objectContaining({ check: "Found on the Wi-Fi", status: "ok" }));
    expect(results).toContainEqual(expect.objectContaining({ check: "Media Folders", status: "ok" }));
  });

  it("fails, with exit code 1, when the Server isn't running", async () => {
    const { code, out } = await mytvflix(["doctor"]);

    expect(code).toBe(1);
    expect(out).toContain("✗ Server: The MyTvFlix Server isn't running");
    expect(out).toContain("Fix: Start it: mytvflix start");
  });
});

describe.skipIf(process.platform === "win32")("mytvflix open", { timeout: 60_000 }, () => {
  it("opens the settings page of the running Server", async () => {
    await startForeground(["--port", "0"]);

    const { code } = await mytvflix(["open"]);

    expect(code).toBe(0);
    await expect.poll(openedPages, { timeout: 10_000 }).toEqual([`http://localhost:${settingsPort}`]);
  });

  it("starts the Server in the background first when it isn't running, and it keeps running", async () => {
    const { code, out } = await mytvflix(["open", "--port", "0"]);

    expect(code).toBe(0);
    expect(out).toContain("Started the MyTvFlix Server in the background");
    expect((await mytvflix(["status"])).code).toBe(0);
    await expect.poll(openedPages, { timeout: 10_000 }).toEqual([`http://localhost:${settingsPort}`]);
    expect(await readFile(join(dataFolder, "server.log"), "utf8")).toContain("MyTvFlix Server is running.");
    const { lines } = (await (await fetch(`http://127.0.0.1:${settingsPort}/api/log`)).json()) as { lines: string[] };
    expect(lines.join("\n")).toContain("MyTvFlix Server is running."); // the dashboard's Log, in the background too
  });
});

describe.skipIf(process.platform !== "darwin")("mytvflix autostart (macOS)", { timeout: 60_000 }, () => {
  let home: string;
  let plist: string;

  beforeEach(async () => {
    // A throwaway home folder: never the real LaunchAgents.
    home = await mkdtemp(join(tmpdir(), "mytvflix-home-"));
    env = { ...env, HOME: home };
    plist = join(home, "Library", "LaunchAgents", "com.mytvflix.server.plist");
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it("is off at first, says how to turn it on, and exits with 0", async () => {
    expect(await mytvflix(["autostart"])).toMatchObject({ code: 0, out: "Start at login is off. Turn it on with: mytvflix autostart on\n" });
  });

  it("on writes a LaunchAgent that starts this command in the background, with a data folder that isn't the default", async () => {
    const on = await mytvflix(["autostart", "on"]);

    expect(on.code).toBe(0);
    expect(on.out).toContain("Start at login is on");
    const text = await readFile(plist, "utf8");
    for (const arg of [process.execPath, bundle, "start", "--background", "--data-folder", dataFolder, "--settings-port", String(settingsPort)]) {
      expect(text).toContain(`<string>${arg}</string>`);
    }
    expect((await mytvflix(["autostart", "status"])).out).toContain("Start at login is on");
  });

  it("off removes it", async () => {
    await mytvflix(["autostart", "on"]);

    const off = await mytvflix(["autostart", "off"]);

    expect(off.out).toContain("Start at login is off");
    await expect(readFile(plist, "utf8")).rejects.toThrow();
  });

  it("says when it can no longer start the Server, with exit code 1", async () => {
    await mytvflix(["autostart", "on"]);
    await writeFile(plist, (await readFile(plist, "utf8")).replace(process.execPath, "/gone/node"));

    const status = await mytvflix(["autostart", "status"]);

    expect(status.code).toBe(1);
    expect(status.out).toContain("/gone/node no longer exists");
  });

  it("refuses anything but on, off or status", async () => {
    expect((await mytvflix(["autostart", "maybe"])).code).toBe(2);
  });
});

describe("mytvflix tv", () => {
  const adbLog = () => readFile(join(dataFolder, "adb.txt"), "utf8").then((text) => text.trim().split("\n"), () => []);

  it("pairs with the TV", async () => {
    const result = await mytvflix(["tv", "pair", "192.168.1.20:37045", "482913"]);

    expect(result.code).toBe(0);
    expect(result.out).toMatch(/^Paired with the TV/);
    expect(await adbLog()).toEqual(["pair 192.168.1.20:37045 482913"]);
  });

  it("installs the file given as an update, then again at the address used last", async () => {
    const apk = join(dataFolder, "app-release.apk");
    await writeFile(apk, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("the TV App")]));

    const first = await mytvflix(["tv", "install", "192.168.1.20:41235", "--apk", apk]);
    const again = await mytvflix(["tv", "install", "--apk", apk]);

    expect(first.code).toBe(0);
    expect(first.out).toMatch(/Installed the TV App on the TV/);
    expect(again.code).toBe(0);
    expect(await adbLog()).toEqual([
      "connect 192.168.1.20:41235",
      `-s 192.168.1.20:41235 install -r ${apk}`,
      "-s 192.168.1.20:41235 shell cmd package compile -m speed -f com.mytvflix.tv",
      "disconnect 192.168.1.20:41235",
      "connect 192.168.1.20:41235",
      `-s 192.168.1.20:41235 install -r ${apk}`,
      "-s 192.168.1.20:41235 shell cmd package compile -m speed -f com.mytvflix.tv",
      "disconnect 192.168.1.20:41235",
    ]);
  });

  it("with no file, installs the TV App of its own version from GitHub Releases, downloading it only once", async () => {
    const { version } = JSON.parse(await readFile(join(serverDir, "package.json"), "utf8")) as { version: string };
    const apk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("the released TV App")]);
    const files: Record<string, Buffer> = {
      [`/v${version}/MyTvFlix-${version}.apk`]: apk,
      [`/v${version}/SHA256SUMS`]: Buffer.from(`${createHash("sha256").update(apk).digest("hex")}  MyTvFlix-${version}.apk\n`),
    };
    const asked: string[] = [];
    const releases = createServer((req, res) => {
      asked.push(req.url!);
      const file = files[req.url!];
      res.writeHead(file ? 200 : 404).end(file);
    });
    await new Promise<void>((resolve) => releases.listen(0, "127.0.0.1", resolve));
    env.MYTVFLIX_RELEASES_URL = `http://127.0.0.1:${(releases.address() as AddressInfo).port}`;
    try {
      const first = await mytvflix(["tv", "install", "192.168.1.20:41235"]);
      const again = await mytvflix(["tv", "install"]);

      expect(first.code).toBe(0);
      expect(first.out).toContain(`Downloading the TV App ${version} from GitHub…`);
      expect(first.out).toMatch(/Installed the TV App on the TV/);
      expect(again.code).toBe(0);
      expect(again.out).not.toContain("Downloading");
      expect(asked).toEqual([`/v${version}/SHA256SUMS`, `/v${version}/MyTvFlix-${version}.apk`]);
      const cached = join(dataFolder, "tv-app", `MyTvFlix-${version}.apk`);
      expect((await adbLog()).filter((line) => line.includes(" install "))).toEqual([
        `-s 192.168.1.20:41235 install -r ${cached}`,
        `-s 192.168.1.20:41235 install -r ${cached}`,
      ]);

      // A version with no release: say so, and how to install a file instead, without running adb.
      delete files[`/v${version}/SHA256SUMS`];
      await rm(cached);
      const unreleased = await mytvflix(["tv", "install"]);
      expect(unreleased.code).toBe(1);
      expect(unreleased.err).toContain(`There is no TV App ${version} on GitHub Releases`);
      expect(unreleased.err).toContain("mytvflix tv install --apk <file>");
      expect((await adbLog()).filter((line) => line.includes(" install "))).toHaveLength(2);
    } finally {
      releases.close();
    }
  });

  it("asks for the port without running adb", async () => {
    const noPort = await mytvflix(["tv", "pair", "192.168.1.20", "482913"]);

    expect(noPort.code).toBe(1);
    expect(noPort.err).toMatch(/Give the port too, like 192.168.1.20:37045./);
    expect(await adbLog()).toEqual([]);
  });

  it("shows how to set up the TV when no action is given", async () => {
    const result = await mytvflix(["tv"]);

    expect(result.code).toBe(2);
    expect(result.err).toMatch(/Say what to do: pair, check or install/);
    expect(result.err).toMatch(/Android TV OS build/);
  });
});


describe.skipIf(process.platform === "win32")("mytvflix update (#13)", { timeout: 60_000 }, () => {
  const { version } = JSON.parse(readFileSync(join(serverDir, "package.json"), "utf8")) as { version: string };

  async function npmLog(): Promise<string[]> {
    return (await readFile(join(dataFolder, "npm.txt"), "utf8").catch(() => "")).split("\n").filter(Boolean);
  }

  it("says when this is the latest version, and installs nothing", async () => {
    expect(await mytvflix(["update"])).toMatchObject({ code: 0, out: `MyTvFlix ${version} is the latest version.\n` });
    expect(await npmLog()).toEqual([]);
  });

  it("with --check, says a newer version is out and how to update, installing nothing", async () => {
    latestTag = "v9.9.9";

    const { code, out } = await mytvflix(["update", "--check"]);

    expect(code).toBe(0);
    expect(out).toBe(
      `MyTvFlix 9.9.9 is out (this is ${version}). What's new: https://github.com/YThana/MyTvFlix/releases/tag/v9.9.9\nUpdate with: mytvflix update\n`,
    );
    expect(await npmLog()).toEqual([]);
  });

  it("installs the newer version with npm when the Server isn't running", async () => {
    latestTag = "v9.9.9";

    const { code, out } = await mytvflix(["update"]);

    expect(code).toBe(0);
    expect(await npmLog()).toEqual(["install -g --allow-scripts=ffmpeg-static mytvflix@9.9.9"]);
    expect(out).toContain("Updated to MyTvFlix 9.9.9. Start it with: mytvflix open");
    expect(out).toContain("mytvflix tv install");
    expect((await mytvflix(["status"])).code).toBe(1);
  });

  it("restarts the running Server afterwards, with the same data folder and ports", async () => {
    const before = await startForeground(["start", "--port", "0"]);
    const port = ((await (await fetch(`http://127.0.0.1:${settingsPort}/api/status`)).json()) as { server: { port: number } }).server.port;
    const stopped = new Promise((resolve) => before.once("exit", resolve));
    latestTag = "v9.9.9";

    const { code, out } = await mytvflix(["update"]);
    const after = JSON.parse((await mytvflix(["status", "--json"])).out);

    expect(code).toBe(0);
    expect(out).toContain("Restarting the MyTvFlix Server…");
    expect(await stopped).toBe(0);
    expect(after).toMatchObject({ running: true, server: { port, dataFolder } });
    expect(after.server.pid).not.toBe(before.pid);
    // The fake npm installs nothing, so the Server is still this version: it says so.
    expect(out).toContain(`The Server is running again, but as ${version}`);
  });

  it("says what to do when npm fails, and leaves the Server running", async () => {
    const server = await startForeground(["start", "--port", "0"]);
    latestTag = "v9.9.9";
    env.NPM_FAILS = "1";

    const { code, err } = await mytvflix(["update"]);

    expect(code).toBe(1);
    expect(err).toContain("npm couldn't install MyTvFlix 9.9.9");
    expect(err).toContain("sudo npm install -g --allow-scripts=ffmpeg-static mytvflix@9.9.9");
    expect(server.exitCode).toBeNull();
  });

  it("says when GitHub can't be reached, with exit code 1", async () => {
    env.MYTVFLIX_LATEST_RELEASE_URL = "http://127.0.0.1:9/latest";

    const { code, err } = await mytvflix(["update"]);

    expect(code).toBe(1);
    expect(err).toContain("Couldn't find out the latest version: GitHub can't be reached");
  });

  it("shows a newer version in mytvflix status", async () => {
    latestTag = "v9.9.9";
    await startForeground(["start", "--port", "0"]);

    let out = "";
    for (let i = 0; i < 50 && !out.includes("Update:"); i++) {
      out = (await mytvflix(["status"])).out;
      if (!out.includes("Update:")) await new Promise((resolve) => setTimeout(resolve, 100));
    }

    expect(out).toContain(`Update: MyTvFlix 9.9.9 is out (this is ${version}). Run: mytvflix update`);
  });
});
