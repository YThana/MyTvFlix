// Ticket #29: `mytvflix doctor`. Each check's outcome, and its fix, against a fake computer
// (the checks are mostly about the system around the Server, which tests can't change for real).
import { describe, expect, it } from "vitest";
import type { AutostartState } from "../src/autostart.js";
import type { RunningStatus, ServerState } from "../src/control.js";
import { allRequiredPass, describeResults, runDoctor, type CheckResult, type DoctorSystem } from "../src/doctor.js";

const running: RunningStatus = {
  movies: 1, series: 0, episodes: 0, titlesWithoutMatch: 0, scanning: false, scanProgress: null, unreadableFiles: [], unmatchedFiles: [],
  intros: { checking: null, queued: 0, done: 0, waiting: 0 },
  server: { id: "mac-id", name: "Mac mini", version: "0.1.0", pid: 4242, port: 8801, program: "C:\\Program Files\\nodejs\\node.exe", tvAppAddresses: ["http://192.168.1.8:8801"] },
};

/** A computer where everything is right, changed per test. */
function computer(changes: Partial<DoctorSystem> & { settings?: unknown; keepAwake?: unknown; powershellAnswers?: Record<string, string> } = {}): DoctorSystem {
  const settings = changes.settings ?? { mediaFolders: [{ path: "/Users/amma/Movies", available: true }], tmdbKey: { set: true, ending: "abcd" } };
  const keepAwake = changes.keepAwake ?? { enabled: true, holding: false, available: true };
  return {
    platform: "darwin",
    serverState: async (): Promise<ServerState> => ({ state: "running", status: running }),
    settingsApi: async <T>(path: string) => (path === "/api/settings" ? settings : path === "/api/keep-awake" ? keepAwake : undefined) as T,
    portFree: async () => true,
    lanAddresses: () => ["192.168.1.8"],
    multicastAllowed: async () => true,
    findAnnouncement: async (id) => (id === "mac-id" ? { name: "Mac mini", addresses: ["192.168.1.8"], port: 8801 } : undefined),
    powershell: async (command) => Object.entries(changes.powershellAnswers ?? {}).find(([start]) => command.startsWith(start))?.[1] ?? "",
    autostartStatus: async (): Promise<AutostartState> => ({ state: "on", where: "LaunchAgent", command: ["/usr/local/bin/node"] }),
    ...changes,
  };
}

async function check(system: DoctorSystem, name: string): Promise<CheckResult | undefined> {
  return (await runDoctor(system, { settingsPort: 8800, port: 8801 })).find((r) => r.check === name);
}

describe("mytvflix doctor: Only approved TVs (#35)", () => {
  const withApproval = (approval: unknown) =>
    computer({ settingsApi: async <T>(path: string) => (path === "/api/approved-tvs" ? approval : path === "/api/settings" ? { mediaFolders: [{ path: "/m", available: true }], tmdbKey: { set: true } } : undefined) as T });

  it("reports the switch: off, on with the approved TVs, and TVs waiting to be allowed", async () => {
    expect(await check(withApproval({ on: false, pending: [], approved: [] }), "Only approved TVs")).toMatchObject({
      status: "ok", detail: "Off: any device on this Wi-Fi can watch.",
    });
    expect(await check(withApproval({ on: true, pending: [], approved: [{}, {}] }), "Only approved TVs")).toMatchObject({
      status: "ok", detail: "On: 2 TVs are approved; no other device can watch.",
    });
    expect(await check(withApproval({ on: true, pending: [{ name: "Bedroom TV", code: "4821" }], approved: [] }), "Only approved TVs")).toMatchObject({
      status: "warn", detail: "On. Waiting to be allowed: Bedroom TV (code 4821).", fix: "Allow or deny it on the settings page: mytvflix open.",
    });
  });
});

describe("mytvflix doctor", () => {
  it("passes everything on a computer where the TV can use the Server", async () => {
    const results = await runDoctor(computer(), { settingsPort: 8800, port: 8801 });

    expect(results.map((r) => [r.check, r.status])).toEqual([
      ["Server", "ok"], ["Home network", "ok"], ["Local Network permission", "ok"], ["Found on the Wi-Fi", "ok"],
      ["Media Folders", "ok"], ["TMDB key", "ok"], ["Keep awake", "ok"], ["Start at login", "ok"],
    ]);
    expect(allRequiredPass(results)).toBe(true);
  });

  it("fails when the Server isn't running, says how to start it, and checks its ports are free", async () => {
    const system = computer({ serverState: async () => ({ state: "stopped" }), portFree: async (port) => port !== 8801 });
    const results = await runDoctor(system, { settingsPort: 8800, port: 8801 });

    expect(results.find((r) => r.check === "Server")).toMatchObject({ status: "fail", fix: expect.stringContaining("mytvflix start") });
    expect(results.find((r) => r.check === "Ports")).toMatchObject({ status: "fail", detail: expect.stringContaining("Port 8801"), fix: expect.stringContaining("--port") });
    expect(results.some((r) => r.check === "Media Folders")).toBe(false); // only a running Server can say
    expect(allRequiredPass(results)).toBe(false);
  });

  it("fails without a home-network address", async () => {
    expect(await check(computer({ lanAddresses: () => ["100.64.0.5"] }), "Home network")).toMatchObject({
      status: "fail",
      fix: expect.stringContaining("same Wi-Fi"),
    });
  });

  it("on macOS, fails without Local Network permission, pointing to the setting", async () => {
    expect(await check(computer({ multicastAllowed: async () => false }), "Local Network permission")).toMatchObject({
      status: "fail",
      fix: expect.stringContaining("Privacy & Security → Local Network"),
    });
  });

  it.each([
    ["darwin", "Local Network"],
    ["win32", "Windows Firewall"],
    ["linux", "5353"],
  ] as const)("on %s, fails when the announcement doesn't arrive, with that system's fix", async (platform, fix) => {
    const system = computer({ platform, findAnnouncement: async () => undefined });

    expect(await check(system, "Found on the Wi-Fi")).toMatchObject({ status: "fail", fix: expect.stringContaining(fix) });
  });

  it("fails with no Media Folders, and warns about one that can't be read", async () => {
    const none = computer({ settings: { mediaFolders: [], tmdbKey: { set: true, ending: "abcd" } } });
    const unplugged = computer({ settings: { mediaFolders: [{ path: "E:\\Tamil Series", available: false }], tmdbKey: { set: true, ending: "abcd" } } });

    expect(await check(none, "Media Folders")).toMatchObject({ status: "fail", fix: expect.stringContaining("mytvflix open") });
    expect(await check(unplugged, "Media Folders")).toMatchObject({ status: "warn", detail: expect.stringContaining("E:\\Tamil Series") });
  });

  it("only warns about what MyTvFlix works without: no TMDB key, keeping awake off or unavailable, start at login off", async () => {
    const system = computer({
      settings: { mediaFolders: [{ path: "/m", available: true }], tmdbKey: { set: false, ending: null } },
      keepAwake: { enabled: false, holding: false, available: true },
      autostartStatus: async () => ({ state: "off", where: "LaunchAgent" }),
    });
    const results = await runDoctor(system, { settingsPort: 8800, port: 8801 });

    expect(results.filter((r) => r.status === "warn").map((r) => r.check)).toEqual(["TMDB key", "Keep awake", "Start at login"]);
    expect(allRequiredPass(results)).toBe(true);
    expect(await check(computer({ keepAwake: { enabled: true, holding: false, available: false } }), "Keep awake")).toMatchObject({ status: "warn" });
  });

  it("fails when start at login can no longer start the Server", async () => {
    const system = computer({ autostartStatus: async () => ({ state: "broken", where: "LaunchAgent", command: ["/gone/node"], missing: "/gone/node" }) });

    expect(await check(system, "Start at login")).toMatchObject({ status: "fail", detail: expect.stringContaining("/gone/node"), fix: "mytvflix autostart on" });
  });
});

describe("mytvflix doctor on Windows", () => {
  const firewall = "Get-NetFirewallApplicationFilter";
  const profile = "Get-NetConnectionProfile";

  it("passes with a firewall rule allowing the Server's program on Private networks, and a Private Wi-Fi", async () => {
    const system = computer({
      platform: "win32",
      powershellAnswers: {
        [firewall]: '[{"action":"Allow","profile":"Private, Public"},{"action":"Allow","profile":"Domain"}]',
        [profile]: '{"name":"Home WiFi","category":"Private"}', // one item: an object, not a list
      },
    });
    const results = await runDoctor(system, { settingsPort: 8800, port: 8801 });

    expect(results.find((r) => r.check === "Firewall")).toMatchObject({ status: "ok" });
    expect(results.find((r) => r.check === "Network profile")).toMatchObject({ status: "ok", detail: expect.stringContaining("Home WiFi") });
    expect(results.some((r) => r.check === "Local Network permission")).toBe(false); // macOS only
  });

  it("fails with no rule, or a rule that blocks it, pointing to Allow an app through firewall", async () => {
    const noRule = computer({ platform: "win32", powershellAnswers: { [profile]: '{"name":"Home WiFi","category":"Private"}' } });
    const blocked = computer({ platform: "win32", powershellAnswers: { [firewall]: '{"action":"Block","profile":"Any"}' } });

    expect(await check(noRule, "Firewall")).toMatchObject({ status: "fail", fix: expect.stringContaining("Allow an app through firewall") });
    expect(await check(blocked, "Firewall")).toMatchObject({ status: "fail", detail: expect.stringContaining("blocks") });
  });

  it("fails when the Wi-Fi is set to Public, naming it", async () => {
    const system = computer({ platform: "win32", powershellAnswers: { [profile]: '{"name":"Home WiFi","category":"Public"}' } });

    expect(await check(system, "Network profile")).toMatchObject({
      status: "fail",
      detail: expect.stringContaining('"Home WiFi" is set to Public'),
      fix: expect.stringContaining("Network profile type → Private"),
    });
  });
});

describe("Doctor's results, for people", () => {
  it("marks each check ✓, ! or ✗, with the fix underneath", () => {
    expect(
      describeResults([
        { check: "Server", status: "ok", detail: "Running." },
        { check: "TMDB key", status: "warn", detail: "No key.", fix: "Paste one." },
        { check: "Firewall", status: "fail", detail: "Blocked.", fix: "Allow it." },
      ]),
    ).toBe("✓ Server: Running.\n! TMDB key: No key.\n    Fix: Paste one.\n✗ Firewall: Blocked.\n    Fix: Allow it.");
  });
});
