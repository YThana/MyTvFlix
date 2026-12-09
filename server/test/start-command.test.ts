import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bonjour, type Service } from "bonjour-service";
import { createMediaFolder, type MediaFolder } from "./seam.js";

const serverDir = fileURLToPath(new URL("..", import.meta.url));

let child: ChildProcess | undefined;
let mediaFolder: MediaFolder | undefined;
/** A fresh data folder for each test: never the real per-user app-data folder. */
let dataFolder: string;

beforeEach(async () => {
  dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
});

afterEach(async () => {
  if (child && child.exitCode === null) {
    const exited = new Promise((resolve) => child!.once("exit", resolve));
    child.kill();
    await exited;
  }
  child = undefined;
  await mediaFolder?.remove();
  mediaFolder = undefined;
  await rm(dataFolder, { recursive: true, force: true });
});

function start(args: string[], env: Record<string, string> = {}) {
  child = spawn(process.execPath, ["--import", "tsx", "src/main.ts", ...args], {
    cwd: serverDir,
    // Never touch the real per-user app-data folder (or the real settings port) from tests.
    // Never GitHub: the release check finds nothing listening there.
    env: { ...process.env, MYTVFLIX_DATA_FOLDER: dataFolder, MYTVFLIX_SETTINGS_PORT: "0", MYTVFLIX_LATEST_RELEASE_URL: "http://127.0.0.1:9/latest", ...env },
  });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  const exited = new Promise<number | null>((resolve) => child!.once("exit", resolve));

  /** Resolves with the first match of the pattern in what the Server logs. */
  const waitForLog = (pattern: RegExp) =>
    new Promise<RegExpExecArray>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Not logged: ${pattern}\n${output}`)), 15_000);
      const check = () => {
        const match = pattern.exec(output);
        if (match) {
          clearTimeout(timer);
          resolve(match);
        }
      };
      check();
      child!.stdout!.on("data", check);
      child!.once("exit", () => reject(new Error(`Server exited:\n${output}`)));
    });

  return {
    output: () => output,
    exited,
    waitForLog,
    /** Resolves with the first LAN stream address the Server logs. */
    waitForAddress: async () => (await waitForLog(/TV App address: (http:\/\/\S+)/))[1]!,
  };
}

describe("Starting the Server with one command", { timeout: 30_000 }, () => {
  it("starts on the given port with the given Media Folder and logs the address the TV App can use", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    const server = start(["--media-folder", mediaFolder.path, "--port", "0"]);

    const address = await server.waitForAddress();
    await server.waitForLog(/Library scan finished/);

    const { items } = (await (await fetch(`${address}/v1/versions`)).json()) as { items: { fileName: string }[] };
    expect(items.map((v) => v.fileName)).toEqual(["Black Gold (2026).mkv"]);
  });

  it("takes the Media Folder from the MYTVFLIX_MEDIA_FOLDER environment variable", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    const server = start(["--port", "0"], { MYTVFLIX_MEDIA_FOLDER: mediaFolder.path });

    const address = await server.waitForAddress();

    expect((await fetch(`${address}/v1/server`)).status).toBe(200);
  });

  it("keeps the Library database in the given data folder", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    const server = start(["--media-folder", mediaFolder.path, "--port", "0"]);

    await server.waitForLog(/Library scan finished/);

    expect(server.output()).toContain(`Library database: ${dataFolder}`);
    expect(existsSync(join(dataFolder, "library.db"))).toBe(true);
  });

  it("starts with no settings and prints the settings page address, to add a Media Folder there", async () => {
    const server = start(["--port", "0"], { MYTVFLIX_MEDIA_FOLDER: "" });

    const [, settingsUrl] = await server.waitForLog(/No Media Folders yet: open (http:\/\/localhost:\d+)/);
    const address = await server.waitForAddress();

    expect((await fetch(`${settingsUrl}/`)).status).toBe(200);
    expect((await fetch(`${address}/v1/movies`)).status).toBe(200);
  });

  it("keeps a Media Folder given at start-up in the settings, so it needs no flag next time", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    const first = start(["--media-folder", mediaFolder.path, "--port", "0"]);
    await first.waitForLog(/Library scan finished/);
    child!.kill();
    await first.exited;

    const second = start(["--port", "0"], { MYTVFLIX_MEDIA_FOLDER: "" });
    const address = await second.waitForAddress();
    await second.waitForLog(/Library scan finished/);

    expect(second.output()).toContain(`Media Folder: ${mediaFolder.path}`);
    const { items } = (await (await fetch(`${address}/v1/versions`)).json()) as { items: { fileName: string }[] };
    expect(items.map((v) => v.fileName)).toEqual(["Black Gold (2026).mkv"]);
  });

  it("refuses a Media Folder that does not exist", async () => {
    const server = start(["--port", "0", "--media-folder", join(dataFolder, "no such folder")]);

    expect(await server.exited).not.toBe(0);
    expect(server.output()).toMatch(/Media Folder not found/);
  });

  it("keeps the same Server id after a restart, so the TV App recognises it at a new address", async () => {
    mediaFolder = await createMediaFolder([]);
    const first = start(["--media-folder", mediaFolder.path, "--port", "0"]);
    const firstId = await serverId(await first.waitForAddress());
    child!.kill();
    await first.exited;

    const second = start(["--media-folder", mediaFolder.path, "--port", "0"]);
    const secondId = await serverId(await second.waitForAddress());

    expect(secondId).toBe(firstId);
  });

  it("announces itself on the home Wi-Fi so the TV App finds it without typing", { timeout: 30_000 }, async () => {
    mediaFolder = await createMediaFolder([]);
    const server = start(["--media-folder", mediaFolder.path, "--port", "0"]);
    const address = await server.waitForAddress();
    const id = await serverId(address);

    const bonjour = new Bonjour();
    try {
      const service = await new Promise<Service>((resolve) => {
        bonjour.find({ type: "mytvflix", protocol: "tcp" }, (s) => s.txt?.id === id && resolve(s));
      });
      expect(service.port).toBe(Number(new URL(address).port));
    } finally {
      bonjour.destroy();
    }
  });
});

describe("Starting in the background, as Windows does at login (#19)", { timeout: 30_000 }, () => {
  it("writes what it logs to server.log in the data folder, with no console to print to", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    const server = start(["--background", "--media-folder", mediaFolder.path, "--port", "0"]);

    const log = await logContaining(join(dataFolder, "server.log"), /Library scan finished/);
    const address = /TV App address: (http:\/\/\S+)/.exec(log)![1]!;

    const { items } = (await (await fetch(`${address}/v1/versions`)).json()) as { items: { fileName: string }[] };
    expect(items.map((v) => v.fileName)).toEqual(["Black Gold (2026).mkv"]);
    expect(server.output()).not.toContain("TV App address");
  });

  it("logs and stops when the Server is already running (started again from the Start menu)", async () => {
    const first = start(["--port", "0"], { MYTVFLIX_MEDIA_FOLDER: "" });
    const [, settingsUrl] = await first.waitForLog(/Settings: (http:\/\/localhost:\d+)/);
    const firstChild = child;

    const secondDataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    try {
      const second = spawn(process.execPath, ["--import", "tsx", "src/main.ts", "--background", "--port", "0"], {
        cwd: serverDir,
        env: { ...process.env, MYTVFLIX_DATA_FOLDER: secondDataFolder, MYTVFLIX_SETTINGS_PORT: new URL(settingsUrl!).port, MYTVFLIX_LATEST_RELEASE_URL: "http://127.0.0.1:9/latest" },
      });
      const code = await new Promise((resolve) => second.once("exit", resolve));

      expect(code).toBe(0);
      expect(await readFile(join(secondDataFolder, "server.log"), "utf8")).toMatch(/already running/);
    } finally {
      child = firstChild;
      await rm(secondDataFolder, { recursive: true, force: true });
    }
  });
});

/** Reads a log file until it contains the pattern. */
async function logContaining(file: string, pattern: RegExp): Promise<string> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const text = await readFile(file, "utf8").catch(() => "");
    if (pattern.test(text)) return text;
    if (Date.now() > deadline) throw new Error(`Not logged in ${file}: ${pattern}\n${text}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function serverId(address: string): Promise<string> {
  const info = (await (await fetch(`${address}/v1/server`)).json()) as { id: string };
  return info.id;
}
