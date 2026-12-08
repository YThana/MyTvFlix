// Ticket #28: the computer stays awake while the TV plays, and for 5 minutes after the last
// stream, through the HTTP API with a fake system lock and a clock moved by hand.
import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { lockCommand, systemLock, type SystemLock, type Timers } from "../src/keep-awake.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

const MINUTE = 60_000;

let folder: MediaFolder | undefined;
let server: RunningServer | undefined;
let dataFolder: string | undefined;

afterEach(async () => {
  await server?.close();
  await folder?.remove();
  if (dataFolder) await rm(dataFolder, { recursive: true, force: true });
  server = undefined;
  folder = undefined;
  dataFolder = undefined;
});

/** Records what the lock was asked to do. */
class FakeLock implements SystemLock {
  events: string[] = [];
  constructor(readonly available = true) {}
  take() {
    this.events.push("take");
  }
  release() {
    this.events.push("release");
  }
}

/** A clock moved by hand: timers run when [advance] passes them. */
class HandClock implements Timers {
  private now = 0;
  private timers = new Map<number, { at: number; run: () => void }>();
  private next = 1;
  setTimeout = (run: () => void, ms: number) => {
    const id = this.next++;
    this.timers.set(id, { at: this.now + ms, run });
    return id;
  };
  clearTimeout = (id: unknown) => void this.timers.delete(id as number);
  advance(ms: number) {
    this.now += ms;
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.now) {
        this.timers.delete(id);
        timer.run();
      }
    }
  }
}

async function start(lock: SystemLock, clock: HandClock, keepAwakeSetting?: boolean): Promise<RunningServer> {
  folder ??= await createMediaFolder(["Black Gold (2026).mkv"]);
  dataFolder ??= await mkdtemp(join(tmpdir(), "mytvflix-data-"));
  server = await startTestServer(folder.path, dataFolder, { keepAwake: { lock, timers: clock }, keepAwakeSetting });
  return server;
}

/** Plays the whole file, as the TV's player would. */
async function play(): Promise<void> {
  const { items } = (await (await fetch(`${server!.baseUrl}/v1/versions`)).json()) as { items: { streamUrl: string }[] };
  const response = await fetch(`${server!.baseUrl}${items[0]!.streamUrl}`);
  expect(response.ok).toBe(true);
  await response.arrayBuffer();
  await new Promise((resolve) => setTimeout(resolve, 50)); // the Server sees the stream end
}

async function keepAwakeStatus() {
  return (await fetch(`${server!.settingsUrl}/api/keep-awake`)).json();
}

function switchKeepAwake(on: boolean) {
  return fetch(`${server!.settingsUrl}/api/keep-awake`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on }) });
}

describe("Keep awake while the TV plays", () => {
  it("keeps the computer awake from the first stream until 5 minutes after it ends", async () => {
    const lock = new FakeLock();
    const clock = new HandClock();
    await start(lock, clock);

    await play();
    expect(lock.events).toEqual(["take"]);
    expect(await keepAwakeStatus()).toEqual({ enabled: true, holding: true, available: true });

    clock.advance(4 * MINUTE);
    expect(lock.events).toEqual(["take"]);
    clock.advance(1 * MINUTE);
    expect(lock.events).toEqual(["take", "release"]);
    expect(await keepAwakeStatus()).toMatchObject({ holding: false });
  });

  it("stays awake once through streams that follow each other (seeking, the next Episode)", async () => {
    const lock = new FakeLock();
    const clock = new HandClock();
    await start(lock, clock);

    await play();
    clock.advance(3 * MINUTE);
    await play();
    clock.advance(3 * MINUTE);
    await play();

    expect(lock.events).toEqual(["take"]);
    clock.advance(5 * MINUTE);
    expect(lock.events).toEqual(["take", "release"]);
  });

  it("lets go at once when switched off, and doesn't hold for new streams; on again holds again", async () => {
    const lock = new FakeLock();
    const clock = new HandClock();
    await start(lock, clock);
    await play();

    const off = await switchKeepAwake(false);
    expect(await off.json()).toEqual({ enabled: false, holding: false, available: true });
    await play();
    expect(lock.events).toEqual(["take", "release"]);

    await switchKeepAwake(true);
    await play();
    expect(lock.events).toEqual(["take", "release", "take"]);
  });

  it("remembers being switched off after a restart, and --keep-awake turns it back on", async () => {
    const clock = new HandClock();
    await start(new FakeLock(), clock);
    await switchKeepAwake(false);
    await server!.close();

    await start(new FakeLock(), clock);
    expect(await keepAwakeStatus()).toMatchObject({ enabled: false });
    await server!.close();

    await start(new FakeLock(), clock, true);
    expect(await keepAwakeStatus()).toMatchObject({ enabled: true });
  });

  it("lets go when the Server stops", async () => {
    const lock = new FakeLock();
    await start(lock, new HandClock());
    await play();

    await server!.close();
    server = undefined;

    expect(lock.events).toEqual(["take", "release"]);
  });

  it("says when this system can't be kept awake", async () => {
    await start(new FakeLock(false), new HandClock());

    expect(await keepAwakeStatus()).toMatchObject({ available: false });
  });

  it("refuses a switch that isn't a JSON on/off from this computer", async () => {
    await start(new FakeLock(), new HandClock());

    const otherSite = await fetch(`${server!.settingsUrl}/api/keep-awake`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: "http://evil.example" },
      body: JSON.stringify({ on: false }),
    });
    const notOnOff = await fetch(`${server!.settingsUrl}/api/keep-awake`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: "{}" });

    expect([otherSite.status, notOnOff.status]).toEqual([403, 400]);
    expect(await keepAwakeStatus()).toMatchObject({ enabled: true });
  });
});

describe("The system's stay-awake lock", () => {
  it("is caffeinate on macOS and systemd-inhibit on Linux, each ending with the Server", () => {
    expect(lockCommand("darwin", 4242)).toEqual({ file: "caffeinate", args: ["-i", "-w", "4242"] });
    expect(lockCommand("linux", 4242)).toEqual({
      file: "systemd-inhibit",
      args: ["--what=idle:sleep", "--who=MyTvFlix", "--why=Playing on the TV", "--mode=block", "tail", "--pid=4242", "-f", "/dev/null"],
    });
    expect(lockCommand("win32", 4242).file).toBe("powershell.exe");
  });

  it.skipIf(process.platform !== "darwin")("on macOS, ends by itself when the Server is killed", async () => {
    const pretendServer = spawn("sleep", ["30"]);
    const lock = systemLock("darwin", pretendServer.pid!);
    const running = async () =>
      (await promisify(execFile)("pgrep", ["-f", `caffeinate -i -w ${pretendServer.pid}`]).then(() => true, () => false));

    lock.take();
    await expect.poll(running).toBe(true);
    pretendServer.kill("SIGKILL");

    await expect.poll(running, { timeout: 5_000 }).toBe(false);
  });
});
