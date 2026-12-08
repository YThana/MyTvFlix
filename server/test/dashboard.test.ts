// Ticket #26: the dashboard on the settings page: the running Server, the TVs that reached it
// lately, and its recent log.
import { request } from "node:http";
import { Script } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import type { Autostart, AutostartState } from "../src/autostart.js";
import { LogBuffer } from "../src/log-buffer.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

let folder: MediaFolder | undefined;
let server: RunningServer | undefined;

afterEach(async () => {
  await server?.close();
  await folder?.remove();
  server = undefined;
  folder = undefined;
});

async function start(options: Parameters<typeof startTestServer>[2] = {}): Promise<RunningServer> {
  folder = await createMediaFolder([]);
  server = await startTestServer(folder.path, undefined, options);
  return server;
}

type Tv = { address: string; name: string | null; appVersion: string | null; lastSeen: string };

async function tvs(): Promise<Tv[]> {
  return ((await (await fetch(`${server!.settingsUrl}/api/tvs`)).json()) as { items: Tv[] }).items;
}

function fromTv(path: string, userAgent: string): Promise<Response> {
  return fetch(`${server!.baseUrl}${path}`, { headers: { "User-Agent": userAgent } });
}

describe("Dashboard: TVs", () => {
  it("lists the TV App by the name and version it gives", async () => {
    await start();

    await fromTv("/v1/server", "MyTvFlix/0.1.0 (Living room TV)");

    expect(await tvs()).toEqual([{ address: "127.0.0.1", name: "Living room TV", appVersion: "0.1.0", lastSeen: expect.any(String) }]);
  });

  it("keeps the TV's name while its player streams with its own User-Agent", async () => {
    await start();

    await fromTv("/v1/server", "MyTvFlix/0.1.0 (Living room TV)");
    await fromTv("/v1/versions", "ExoPlayerLib/1.8.0");

    expect(await tvs()).toMatchObject([{ name: "Living room TV", appVersion: "0.1.0" }]);
  });

  it("lists other devices by their address only, most recent first", async () => {
    let from = "192.168.1.20";
    await start({ remoteAddress: () => from });

    await fromTv("/v1/server", "MyTvFlix/0.1.0 (Living room TV)");
    from = "192.168.1.30";
    await fromTv("/v1/server", "VLC/3.0.21");

    expect(await tvs()).toMatchObject([
      { address: "192.168.1.30", name: null, appVersion: null },
      { address: "192.168.1.20", name: "Living room TV" },
    ]);
  });

  it("doesn't list devices outside the home network, which are refused", async () => {
    await start({ remoteAddress: () => "8.8.8.8" });

    await fromTv("/v1/server", "MyTvFlix/0.1.0 (Somewhere else)");

    expect(await tvs()).toEqual([]);
  });
});

describe("Dashboard: log", () => {
  it("shows the Server's recent log, oldest line first", async () => {
    const log = new LogBuffer(3);
    for (const line of ["one", "two", "three", "four"]) log.add(line);
    await start({ log });

    const response = await fetch(`${server!.settingsUrl}/api/log`);

    expect(await response.json()).toEqual({ lines: ["two", "three", "four"] });
  });
});

describe("Dashboard: for this computer only", () => {
  it.each(["/api/tvs", "/api/log"])("refuses %s through another host name (a web site trying DNS rebinding)", async (path) => {
    await start();
    const { port } = new URL(server!.settingsUrl);

    const status = await new Promise<number>((resolve, reject) => {
      const req = request(`${server!.settingsUrl}${path}`, { headers: { Host: `evil.example:${port}` } }, (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      req.on("error", reject);
      req.end();
    });

    expect(status).toBe(403);
  });
});

describe("Dashboard page", () => {
  it("has the Server, TVs and Log sections, with a script that is valid JavaScript", async () => {
    await start();

    const page = await (await fetch(`${server!.settingsUrl}/`)).text();

    for (const heading of ["<h2>Server</h2>", "<h2>TVs</h2>", "<h2>Log</h2>"]) expect(page).toContain(heading);
    const script = /<script>([\s\S]*)<\/script>/.exec(page)![1]!;
    expect(() => new Script(script)).not.toThrow();
  });
});

/** Start at login kept in memory: what the real one would write at the next login. */
class FakeAutostart implements Autostart {
  command: string[] | undefined;
  async status(): Promise<AutostartState> {
    return this.command ? { state: "on", where: "LaunchAgent", command: this.command } : { state: "off", where: "LaunchAgent" };
  }
  async enable(command: string[]) {
    this.command = command;
  }
  async disable() {
    this.command = undefined;
  }
}

function putAutostart(body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) {
  return fetch(`${server!.settingsUrl}/api/autostart`, { method: "PUT", headers, body: JSON.stringify(body) });
}

describe("Dashboard: start at login", () => {
  const command = ["/usr/local/bin/node", "/opt/mytvflix/dist/mytvflix.js", "start", "--background"];

  it("is off, then on with the Server's start command, then off again", async () => {
    const autostart = new FakeAutostart();
    await start({ autostart: { autostart, command } });

    const before = await (await fetch(`${server!.settingsUrl}/api/autostart`)).json();
    const on = await putAutostart({ on: true });
    const onState = await on.json();
    const off = await (await putAutostart({ on: false })).json();

    expect(before).toEqual({ state: "off", where: "LaunchAgent" });
    expect(on.status).toBe(200);
    expect(onState).toEqual({ state: "on", where: "LaunchAgent", command });
    expect(off).toEqual({ state: "off", where: "LaunchAgent" });
  });

  it("refuses a change that isn't a JSON on/off from this computer's page", async () => {
    const autostart = new FakeAutostart();
    await start({ autostart: { autostart, command } });

    const form = await putAutostart({ on: true }, { "Content-Type": "text/plain" });
    const otherSite = await putAutostart({ on: true }, { "Content-Type": "application/json", Origin: "http://evil.example" });
    const notOnOff = await putAutostart({ on: "yes" });

    expect([form.status, otherSite.status, notOnOff.status]).toEqual([403, 403, 400]);
    expect(autostart.command).toBeUndefined();
  });

  it("isn't offered when the Server wasn't given it", async () => {
    await start();

    expect((await fetch(`${server!.settingsUrl}/api/autostart`)).status).toBe(404);
  });
});

describe("Dashboard: doctor", () => {
  it("runs the doctor's checks", async () => {
    const checks = [{ check: "Server", status: "ok", detail: "Running." }] as const;
    await start({ doctor: async () => [...checks] });

    expect(await (await fetch(`${server!.settingsUrl}/api/doctor`)).json()).toEqual({ checks });
  });

  it("isn't offered when the Server wasn't given it", async () => {
    await start();

    expect((await fetch(`${server!.settingsUrl}/api/doctor`)).status).toBe(404);
  });
});
