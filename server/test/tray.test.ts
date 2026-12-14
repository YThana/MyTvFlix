// Ticket #19: on Windows the Server sits as an icon by the clock with "Open settings" and
// "Quit". The icon is a small PowerShell script the Server starts; it tells the Server what
// was picked by writing a line ("open" or "quit"). The Mac running the tests has no
// PowerShell, so these check the script the Server generates and, with a stand-in for
// PowerShell, how the Server reacts to the lines.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { startTray, trayCommand, trayIconPath, trayScript } from "../src/tray.js";

const options = {
  settingsUrl: "http://localhost:8800",
  serverPid: 4242,
  iconPath: "C:\\Users\\O'Brien\\AppData\\Local\\Programs\\MyTvFlix\\தமிழ்\\MyTvFlix.exe",
};

describe("The tray icon script", () => {
  it("offers Open settings and Quit, and opens the settings page when the icon is clicked", () => {
    const script = trayScript(options);

    expect(script).toContain("NotifyIcon");
    expect(script).toContain("'Open settings'");
    expect(script).toContain("'Quit'");
    expect(script).toMatch(/\$open\.add_Click\(\{ Send 'open' \}\)/);
    expect(script).toMatch(/\$quit\.add_Click\(\{\s+Send 'quit'/);
    expect(script).toMatch(/MouseButtons\]::Left\) \{ Send 'open' \}/);
    expect(script).toContain("'MyTvFlix Server'");
  });

  it("uses the Server's own icon, with the path quoted for PowerShell", () => {
    expect(trayScript(options)).toContain(
      "ExtractAssociatedIcon('C:\\Users\\O''Brien\\AppData\\Local\\Programs\\MyTvFlix\\தமிழ்\\MyTvFlix.exe')",
    );
  });

  it("loads a .ico file directly so npm runs show MyTvFlix's icon rather than node.exe's (#14)", () => {
    const script = trayScript({
      ...options,
      iconPath: "C:\\Users\\O'Brien\\AppData\\Roaming\\npm\\node_modules\\mytvflix\\dist\\mytvflix.ico",
    });

    expect(script).toContain(
      "New-Object System.Drawing.Icon('C:\\Users\\O''Brien\\AppData\\Roaming\\npm\\node_modules\\mytvflix\\dist\\mytvflix.ico')",
    );
    expect(script).not.toContain("ExtractAssociatedIcon");
  });

  it("offers Update to a newer version, and says once that it is out (#13)", () => {
    const script = trayScript({ ...options, update: "0.3.0" });

    expect(script).toContain("'Update to MyTvFlix 0.3.0'");
    expect(script).toMatch(/\$update\.add_Click\(\{ Send 'update' \}\)/);
    expect(script).toMatch(/ShowBalloonTip\(15000, 'MyTvFlix 0\.3\.0 is out', 'To install it, select Update to MyTvFlix 0\.3\.0 on this icon\.'/);
    expect(script).toMatch(/add_BalloonTipClicked\(\{ Send 'open' \}\)/);
    // The notice shows once the icon is there.
    expect(script.indexOf("ShowBalloonTip")).toBeGreaterThan(script.indexOf("$icon.Visible = $true"));
  });

  it("has no Update and no notice while this is the latest version", () => {
    const script = trayScript(options);

    expect(script).not.toContain("Update to");
    expect(script).not.toContain("ShowBalloonTip");
  });

  it("goes away when the Server has stopped", () => {
    expect(trayScript(options)).toMatch(/Get-Process -Id 4242/);
  });

  it("runs hidden, with no PowerShell window and no script file, keeping non-English characters", () => {
    const { file, args } = trayCommand(trayScript(options));

    expect(file).toBe("powershell.exe");
    expect(args).toEqual(expect.arrayContaining(["-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden"]));
    const encoded = args[args.indexOf("-EncodedCommand") + 1]!;
    // PowerShell's -EncodedCommand is the script in UTF-16LE, base64-encoded.
    expect(Buffer.from(encoded, "base64").toString("utf16le")).toContain("தமிழ்");
  });
});

describe("The Server and its tray icon", () => {
  /** Stands in for PowerShell: prints the given lines, like clicks on the menu. */
  const fakeTray = (...lines: string[]) => ({
    file: process.execPath,
    args: ["-e", `for (const line of ${JSON.stringify(lines)}) console.log(line); setTimeout(() => {}, 60000)`],
  });

  it("opens the settings page on Open settings and stops the Server on Quit", async () => {
    const picked: string[] = [];
    let tray: ReturnType<typeof startTray> | undefined;
    await new Promise<void>((resolve) => {
      tray = startTray({
        ...options,
        command: fakeTray("open", "quit"),
        onOpenSettings: () => picked.push("open settings"),
        onQuit: () => {
          picked.push("quit");
          resolve();
        },
      });
    });
    tray!.close();

    expect(picked).toEqual(["open settings", "quit"]);
  }, 15_000);

  it("starts the update on Update (#13)", async () => {
    let tray: ReturnType<typeof startTray> | undefined;
    await new Promise<void>((resolve) => {
      tray = startTray({ ...options, update: "0.3.0", command: fakeTray("update"), onOpenSettings: () => {}, onQuit: () => {}, onUpdate: resolve });
    });
    await tray!.close();
  }, 15_000);

  it("closes the icon when the Server stops", async () => {
    const tray = startTray({ ...options, command: fakeTray(), onOpenSettings: () => {}, onQuit: () => {} });

    const exited = tray.close();

    await expect(exited).resolves.toBeUndefined();
  }, 15_000);
});

describe("Finding MyTvFlix's tray icon (#14)", () => {
  it("picks mytvflix.ico next to dist/mytvflix.js when installed with npm", () => {
    const scriptPath = join("/npm", "node_modules", "mytvflix", "dist", "mytvflix.js");
    const ico = join("/npm", "node_modules", "mytvflix", "dist", "mytvflix.ico");

    expect(trayIconPath({ packaged: false, execPath: "/nodejs/node.exe", scriptPath, exists: (p) => p === ico })).toBe(ico);
  });

  it("picks packaging/windows/mytvflix.ico when run from the repository", () => {
    const scriptPath = join("/repo", "server", "src", "main.ts");
    const ico = join("/repo", "server", "packaging", "windows", "mytvflix.ico");

    expect(trayIconPath({ packaged: false, execPath: "/nodejs/node.exe", scriptPath, exists: (p) => p === ico })).toBe(ico);
  });

  it("picks mytvflix.ico next to MyTvFlix.exe when packaged, falling back to the exe", () => {
    const exe = join("/Programs", "MyTvFlix", "MyTvFlix.exe");
    const ico = join("/Programs", "MyTvFlix", "mytvflix.ico");

    expect(trayIconPath({ packaged: true, execPath: exe, exists: (p) => p === ico })).toBe(ico);
    expect(trayIconPath({ packaged: true, execPath: exe, exists: () => false })).toBe(exe);
  });
});
