// The live monitor's screen: what it shows for what the Server says, in windows of any size.
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { doctorLook, helpLook } from "../src/cli-look.js";
import type { RunningStatus } from "../src/control.js";
import { drawMonitor, type MonitorView } from "../src/monitor.js";
import { clip, fit, Paint, plain, widthOf, wrap } from "../src/term.js";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const colours = new Paint(24);

const status: RunningStatus = {
  movies: 12, series: 3, episodes: 48, titlesWithoutMatch: 0, scanning: false, scanProgress: null, unreadableFiles: [], unmatchedFiles: [],
  intros: { checking: null, queued: 0, done: 0, waiting: 0 },
  server: { id: "mac-id", name: "Mac mini", version: "0.1.0", pid: 4242, port: 8801, program: "node", dataFolder: "/data", tvAppAddresses: ["http://192.168.1.8:8801"], webAppAddresses: ["http://192.168.1.8:8801"] },
};

function view({ data, ...changes }: Partial<Omit<MonitorView, "data">> & { data?: Partial<MonitorView["data"]> } = {}): MonitorView {
  return {
    data: {
      status,
      tvs: [{ address: "192.168.1.20", name: "Innovex TV", appVersion: "0.1.0", lastSeen: "2026-12-30T11:59:57Z" }],
      log: ["2026-12-30T11:59:00.000Z Library scan finished."],
      folders: [{ path: "/Users/amma/Movies", available: true }],
      asking: [],
      awake: { enabled: true, holding: false, available: true },
      ...data,
    },
    settingsPort: 8800, runsServer: true, lost: false, confirmingStop: false, tick: 0, now: NOW,
    ...changes,
  };
}

function screen(shown: MonitorView, columns = 100, rows = 32): string {
  return drawMonitor(colours, shown, { columns, rows }).map(stripVTControlCharacters).join("\n");
}

describe("the live monitor", () => {
  it("shows where the TV App finds the Server, the TVs, the Media Folders and the log", () => {
    const shown = screen(view());

    for (const text of ["Mac mini", "v0.1.0", "http://192.168.1.8:8801", "http://localhost:8800", "Innovex TV", "now", "/Users/amma/Movies", "Library scan finished."]) {
      expect(shown).toContain(text);
    }
  });

  it("fills the window exactly, whatever its size and whatever it shows", () => {
    const checks = [{ check: "TMDB key", status: "warn" as const, detail: "No TMDB key. ".repeat(20), fix: "Paste one." }];
    const long = { log: Array.from({ length: 300 }, (_, i) => `2026-12-30T11:59:00.000Z ${"காற்று 映画 🎬 ".repeat(20)}${i}`), folders: Array.from({ length: 9 }, (_, i) => ({ path: `/Volumes/${"映画".repeat(40)}/${i}`, available: false })) };
    for (const [columns, rows] of [[200, 60], [100, 32], [80, 24], [76, 16], [60, 20], [30, 8], [12, 3]] as const) {
      for (const shown of [view(), view({ data: long, lost: true }), view({ confirmingStop: true }), view({ doctor: { checks, scroll: 99 } }), view({ doctor: { checks: "running", scroll: 0 } })]) {
        const lines = drawMonitor(colours, shown, { columns, rows });
        expect(lines).toHaveLength(rows);
        for (const line of lines) expect(widthOf(line)).toBeLessThanOrEqual(columns);
      }
    }
  });

  it("shows a QR code that connects a phone, then who connected", () => {
    const invitation = { url: "http://mytvflix.local/#allow=AbCdEfGhIjKlMnOpQrStUv", address: "http://mytvflix.local", svg: "", expiresAt: "2026-12-30T12:10:00Z" };
    const phone = { invitation, before: ["old"] };
    const shown = screen(view({ phone }));
    expect(shown).toContain("Point the camera of your iPad or phone at it.");
    expect(shown).toMatch(/[▀▄█]{5}/);
    expect(screen(view())).toContain("press p for a QR code to scan");
    expect(screen(view({ phone }), 60, 12)).toContain("or open http://mytvflix.local on the device.");
    expect(screen(view({ phone, now: Date.parse(invitation.expiresAt) }))).toContain("That QR code ran out.");
    expect(screen(view({ phone, data: { browsers: [{ id: "old", name: "iPhone" }] } }))).not.toContain("is connected");
    expect(screen(view({ phone, data: { browsers: [{ id: "old", name: "iPhone" }, { id: "new", name: "iPad" }] } }))).toContain("iPad is connected: it can watch now.");
    for (const [columns, rows] of [[200, 60], [100, 32], [80, 24], [60, 20], [30, 8], [12, 3]] as const) {
      const lines = drawMonitor(colours, view({ phone }), { columns, rows });
      expect(lines).toHaveLength(rows);
      for (const line of lines) expect(widthOf(line)).toBeLessThanOrEqual(columns);
    }
  });

  it("shows how far a scan has got", () => {
    expect(screen(view({ data: { status: { ...status, scanning: true, scanProgress: { filesRead: 7, filesFound: 20 } } } }))).toContain("7 of 20 files");
  });

  it("says when a TV asks to watch, with its code", () => {
    expect(screen(view({ data: { asking: [{ name: "Bedroom TV", code: "4821" }] } }))).toContain("Bedroom TV asks to watch, with code 4821. Press o to allow or deny it.");
  });

  it("doesn't call a Server that stopped answering running", () => {
    const shown = screen(view({ lost: true }));

    expect(shown).toContain("Not answering");
    expect(shown).not.toContain("Running");
  });

  it("asks before q stops the Server, and says that closing another one's monitor doesn't", () => {
    expect(screen(view({ confirmingStop: true }))).toContain("Stop the Server? TVs can't watch until it starts again.");
    expect(screen(view({ runsServer: true }))).toContain("q Stop the Server");
    expect(screen(view({ runsServer: false }))).toContain("q Close (the Server keeps running)");
  });

  it("shows the keys that answer the question in a narrow window too", () => {
    for (const columns of [100, 80, 60, 50]) {
      const question = screen(view({ confirmingStop: true }), columns, 20).split("\n").at(-1);

      expect(question).toMatch(/^ Stop the Server\?.*y Stop {3}n Keep it running$/);
    }
  });

  it("lets nothing on the Wi-Fi or in a file name control the terminal", () => {
    const evil = "\x1b]0;owned\x07\x1b[2J\u009b31mTV\r\n\u202e";
    const lines = drawMonitor(new Paint(1), view({ data: { tvs: [{ address: "x", name: evil, appVersion: evil, lastSeen: "2026-12-30T11:59:57Z" }], log: [evil], folders: [{ path: evil, available: true }], asking: [{ name: evil, code: "1" }] } }), { columns: 100, rows: 32 });

    // Without colours, the only codes left are the ones that place the panels' right edges.
    expect(lines.join("").replace(/\x1b\[\d+G/g, "")).not.toMatch(/[\x00-\x1f\x7f-\x9f\u202e]/);
  });
});

describe("text in the terminal", () => {
  it("counts columns, not characters", () => {
    expect(widthOf("映画")).toBe(4);
    expect(widthOf("🎬")).toBe(2);
    expect(widthOf("é")).toBe(1);
    expect(widthOf(colours.bold("ab"))).toBe(2);
  });

  it("cuts and fills to a width, turning colours off again", () => {
    expect(clip("Black Gold", 6)).toBe("Black…");
    expect(clip("映画館", 4)).toBe("映…");
    expect(fit("ab", 4)).toBe("ab  ");
    expect(clip(colours.bold("Black Gold"), 6)).toBe("\x1b[1mBlack…\x1b[22m");
  });

  it("breaks lines between words", () => {
    expect(wrap("the TV App finds it", 10)).toEqual(["the TV App", "finds it"]);
  });

  it("removes control codes", () => {
    expect(plain("a\x1b[31mb\x07\tc")).toBe("ab c");
    expect(plain("\x1b]0;owned\x07a\x1b]8;;http://x\x1b\\b\u009b2Jc")).toBe("abc");
  });
});

describe("commands in a terminal", () => {
  it("changes only the colours of a help text", () => {
    const text = "Usage: mytvflix tv pair <ip:port>\n\nOptions:\n  --json    Print JSON\n  pair <ip:port> <code>   Pair\nPlain text.";

    expect(helpLook(colours, text)).not.toBe(text);
    expect(stripVTControlCharacters(helpLook(colours, text))).toBe(text);
  });

  it("sums up the doctor's checks", () => {
    const shown = stripVTControlCharacters(doctorLook(colours, [
      { check: "Server", status: "ok", detail: "Running." },
      { check: "Start at login", status: "warn", detail: "Off.", fix: "mytvflix autostart on" },
      { check: "Firewall", status: "fail", detail: "Blocked.", fix: "Allow it." },
    ], 80));

    expect(shown).toContain("→ mytvflix autostart on");
    expect(shown).toContain("1 fine  ·  1 could be better  ·  1 to fix");
  });
});
