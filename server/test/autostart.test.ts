// Ticket #27: start at login on macOS, Windows and Linux. Each system's adapter is tested here
// against a fake computer (as ADR-0004 allows for code a Mac can't run for real): the files it
// writes, the programs it runs, and what it reads back.
import { describe, expect, it } from "vitest";
import { autostartFor, type AutostartSystem } from "../src/autostart.js";

/** A pretend computer: files in memory, a registry for reg.exe, and every program run. */
function fakeSystem(platform: NodeJS.Platform, home: string, existing: string[] = []) {
  const files = new Map<string, string>();
  const registry = new Map<string, string>();
  const runs: string[][] = [];
  const present = new Set(existing);
  const system: AutostartSystem = {
    platform,
    home,
    readFile: async (path) => files.get(path),
    writeFile: async (path, text) => void files.set(path, text),
    removeFile: async (path) => void files.delete(path),
    exists: (path) => present.has(path),
    run: async (file, args) => {
      runs.push([file, ...args]);
      if (file !== "reg.exe") return "";
      const [verb, , , name] = args;
      if (verb === "add") registry.set(name!, args[args.indexOf("/d") + 1]!);
      if (verb === "delete" && !registry.delete(name!)) throw new Error("not found");
      if (verb === "query") {
        if (!registry.has(name!)) throw new Error("not found");
        return `\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    ${name}    REG_SZ    ${registry.get(name!)}\r\n\r\n`;
      }
      return "";
    },
  };
  return { system, files, registry, runs, present };
}

describe("Start at login on macOS: a LaunchAgent", () => {
  const node = "/Users/amma/.nvm/versions/node/v24.21.0/bin/node";
  const script = "/Users/amma/my projects & stuff/MyTvFlix/server/dist/mytvflix.js";
  const plist = "/Users/amma/Library/LaunchAgents/com.mytvflix.server.plist";

  it("writes a LaunchAgent that runs the Server in the background at login, and reads it back", async () => {
    const mac = fakeSystem("darwin", "/Users/amma", [node, script]);
    const autostart = autostartFor(mac.system);

    await autostart.enable([node, script, "start", "--background"]);

    expect(mac.files.get(plist)).toContain("<key>RunAtLoad</key>\n\t<true/>");
    expect(mac.files.get(plist)).toContain("<string>/Users/amma/my projects &amp; stuff/MyTvFlix/server/dist/mytvflix.js</string>");
    expect(await autostart.status()).toEqual({ state: "on", where: plist, command: [node, script, "start", "--background"] });
    expect(mac.runs).toEqual([]); // nothing starts or stops now: it takes effect at the next login
  });

  it("is broken once Node or the Server's script has gone", async () => {
    const mac = fakeSystem("darwin", "/Users/amma", [node, script]);
    const autostart = autostartFor(mac.system);
    await autostart.enable([node, script, "start", "--background"]);

    mac.present.delete(node); // Node was upgraded

    expect(await autostart.status()).toMatchObject({ state: "broken", missing: node });
  });

  it("off removes the LaunchAgent, and only it", async () => {
    const mac = fakeSystem("darwin", "/Users/amma", [node, script]);
    const autostart = autostartFor(mac.system);
    mac.files.set("/Users/amma/Library/LaunchAgents/com.example.other.plist", "<plist/>");
    await autostart.enable([node, script, "start", "--background"]);

    await autostart.disable();

    expect([...mac.files.keys()]).toEqual(["/Users/amma/Library/LaunchAgents/com.example.other.plist"]);
    expect(await autostart.status()).toEqual({ state: "off", where: plist });
  });
});

describe("Start at login on Windows: the sign-in entry the installer also uses", () => {
  const node = "C:\\Program Files\\nodejs\\node.exe";
  const script = "C:\\Users\\Amma\\AppData\\Roaming\\npm\\node_modules\\mytvflix\\dist\\mytvflix.js";
  const where = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\MyTvFlix";

  it("sets the MyTvFlix Run value to the command, quoted, and reads it back", async () => {
    const pc = fakeSystem("win32", "C:\\Users\\Amma", [node, script]);
    const autostart = autostartFor(pc.system);

    await autostart.enable([node, script, "start", "--background", "--data-folder", "D:\\MyTvFlix data"]);

    expect(pc.registry.get("MyTvFlix")).toBe(`"${node}" ${script} start --background --data-folder "D:\\MyTvFlix data"`);
    expect(await autostart.status()).toEqual({
      state: "on",
      where,
      command: [node, script, "start", "--background", "--data-folder", "D:\\MyTvFlix data"],
    });
  });

  it("reads the installer's entry as on", async () => {
    const exe = "C:\\Users\\Amma\\AppData\\Local\\Programs\\MyTvFlix\\MyTvFlix.exe";
    const pc = fakeSystem("win32", "C:\\Users\\Amma", [exe]);
    pc.registry.set("MyTvFlix", `"${exe}" --background`);

    expect(await autostartFor(pc.system).status()).toEqual({ state: "on", where, command: [exe, "--background"] });
  });

  it("off deletes the Run value; off again is fine", async () => {
    const pc = fakeSystem("win32", "C:\\Users\\Amma", [node, script]);
    const autostart = autostartFor(pc.system);
    await autostart.enable([node, script, "start", "--background"]);

    await autostart.disable();
    await autostart.disable();

    expect(pc.registry.has("MyTvFlix")).toBe(false);
    expect(await autostart.status()).toEqual({ state: "off", where });
  });
});

describe("Start at login on Linux: a systemd user service", () => {
  const node = "/home/amma/.nvm/versions/node/v24.21.0/bin/node";
  const script = "/home/amma/my projects/MyTvFlix/server/dist/mytvflix.js";
  const unit = "/home/amma/.config/systemd/user/mytvflix.service";

  it("writes and enables a user service that runs the Server, and reads it back", async () => {
    const box = fakeSystem("linux", "/home/amma", [node, script]);
    const autostart = autostartFor(box.system);

    await autostart.enable([node, script, "start", "--background", "--data-folder", "/data/100% $HOME"]);

    expect(box.files.get(unit)).toContain(`ExecStart="${node}" "${script}" "start" "--background" "--data-folder" "/data/100%% $$HOME"`);
    expect(box.files.get(unit)).toContain("WantedBy=default.target");
    expect(box.runs).toEqual([
      ["systemctl", "--user", "daemon-reload"],
      ["systemctl", "--user", "enable", "mytvflix.service"],
    ]);
    expect(await autostart.status()).toEqual({
      state: "on",
      where: unit,
      command: [node, script, "start", "--background", "--data-folder", "/data/100% $HOME"],
    });
  });

  it("off disables the service and removes it", async () => {
    const box = fakeSystem("linux", "/home/amma", [node, script]);
    const autostart = autostartFor(box.system);
    await autostart.enable([node, script, "start", "--background"]);
    box.runs.length = 0;

    await autostart.disable();

    expect(box.files.has(unit)).toBe(false);
    expect(box.runs[0]).toEqual(["systemctl", "--user", "disable", "mytvflix.service"]);
    expect(await autostart.status()).toEqual({ state: "off", where: unit });
  });
});
