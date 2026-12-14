// The Server's icon by the clock on Windows, with "Open settings" and "Quit", and "Update to
// MyTvFlix <version>" with a notification once a newer version is out (see updates.ts).
//
// Windows has no tray API for Node, so the icon is a small PowerShell script (Windows
// Forms NotifyIcon, part of every Windows 10 and 11) that the Server starts hidden. The
// script writes one line to the Server for each pick: "open" (Open settings, or a click on
// the icon or its notification), "update" or "quit". When a newer version is found, the Server
// starts the icon again with the Update item. It removes itself when the Server stops.
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { isSea } from "node:sea";

export type TrayScriptOptions = {
  settingsUrl: string;
  /** The Server's process id: the icon goes away when that process is gone. */
  serverPid: number;
  /** An icon file (.ico) or program (.exe) whose icon is shown. */
  iconPath: string;
  /** A newer version that is out: the menu offers to update to it, and a notification says so once. */
  update?: string;
};

/**
 * The icon file to show by the clock on Windows: MyTvFlix's own `mytvflix.ico` (next to
 * `dist/mytvflix.js` in the npm package, next to `MyTvFlix.exe` in the Windows package, or in
 * `packaging/windows` when run from the repository), falling back to [execPath] when absent.
 */
export function trayIconPath({
  packaged = isSea(),
  execPath = process.execPath,
  scriptPath = currentScriptPath(),
  exists = existsSync,
}: {
  packaged?: boolean;
  execPath?: string;
  scriptPath?: string;
  exists?: (path: string) => boolean;
} = {}): string {
  const candidates = packaged
    ? [join(dirname(execPath), "mytvflix.ico")]
    : scriptPath
      ? [join(dirname(scriptPath), "mytvflix.ico"), join(dirname(scriptPath), "..", "packaging", "windows", "mytvflix.ico")]
      : [];
  return candidates.find(exists) ?? execPath;
}

function currentScriptPath(): string | undefined {
  if (!process.argv[1]) return undefined;
  try {
    return realpathSync(process.argv[1]);
  } catch {
    return process.argv[1];
  }
}

export type TrayCommand = { file: string; args: string[] };

export type TrayOptions = TrayScriptOptions & {
  onOpenSettings: () => void;
  onQuit: () => void;
  /** Update to [update] was picked. */
  onUpdate?: () => void;
  /** What to run instead of PowerShell (tests). */
  command?: TrayCommand;
};

export type Tray = {
  /** Removes the icon. Resolves when it is gone. */
  close: () => Promise<void>;
};

/** A PowerShell single-quoted string: nothing inside is interpreted, a quote is doubled. */
function quoted(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** The PowerShell script that shows the icon. */
export function trayScript({ settingsUrl, serverPid, iconPath, update }: TrayScriptOptions): string {
  const updateItem = update
    ? `$update = $menu.Items.Add(${quoted(`Update to MyTvFlix ${update}`)})
$update.add_Click({ Send 'update' })
$icon.add_BalloonTipClicked({ Send 'open' })
`
    : "";
  const notice = update
    ? `$icon.ShowBalloonTip(15000, ${quoted(`MyTvFlix ${update} is out`)}, ${quoted("To install it, select Update to MyTvFlix " + update + " on this icon.")}, [System.Windows.Forms.ToolTipIcon]::Info)
`
    : "";
  const loadIcon = /\.ico$/i.test(iconPath)
    ? `New-Object System.Drawing.Icon(${quoted(iconPath)})`
    : `[System.Drawing.Icon]::ExtractAssociatedIcon(${quoted(iconPath)})`;
  return `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

function Send([string]$line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

$icon = New-Object System.Windows.Forms.NotifyIcon
try { $icon.Icon = ${loadIcon} }
catch { $icon.Icon = [System.Drawing.SystemIcons]::Application }
$icon.Text = ${quoted("MyTvFlix Server")}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$open = $menu.Items.Add(${quoted("Open settings")})
$open.ToolTipText = ${quoted(settingsUrl)}
$open.add_Click({ Send 'open' })
${updateItem}$quit = $menu.Items.Add(${quoted("Quit")})
$quit.add_Click({
  Send 'quit'
  $icon.Visible = $false
  [System.Windows.Forms.Application]::Exit()
})
$icon.ContextMenuStrip = $menu
$icon.add_MouseClick({
  param($source, $click)
  if ($click.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Send 'open' }
})

# Go away when the Server has stopped (even if it crashed).
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({
  if (-not (Get-Process -Id ${serverPid} -ErrorAction SilentlyContinue)) {
    $icon.Visible = $false
    [System.Windows.Forms.Application]::Exit()
  }
})
$timer.Start()

$icon.Visible = $true
${notice}[System.Windows.Forms.Application]::Run()
$icon.Dispose()
`;
}

/**
 * How to run the script: hidden PowerShell, the script passed inline as UTF-16LE base64
 * (-EncodedCommand), so no script file and no execution-policy prompt, and non-English
 * characters in paths survive.
 */
export function trayCommand(script: string): TrayCommand {
  return {
    file: "powershell.exe",
    args: [
      "-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass",
      "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64"),
    ],
  };
}

/** Shows the icon and calls back on each pick from its menu. */
export function startTray(options: TrayOptions): Tray {
  const { file, args } = options.command ?? trayCommand(trayScript(options));
  const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", (error) => {
      console.error("Can't show the MyTvFlix icon by the clock:", error.message);
      resolve();
    });
  });
  child.stderr!.setEncoding("utf8").on("data", (text: string) => console.error(`Tray icon: ${text.trim()}`));
  createInterface({ input: child.stdout! }).on("line", (line) => {
    const pick = line.trim();
    if (pick === "open") options.onOpenSettings();
    else if (pick === "update") options.onUpdate?.();
    else if (pick === "quit") options.onQuit();
  });
  return {
    close: () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      return exited;
    },
  };
}

/** Opens a web page in the computer's default browser. */
export function openInBrowser(url: string): void {
  const [file, args] =
    process.platform === "win32"
      ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  const child = spawn(file, args as string[], { stdio: "ignore", detached: true, windowsHide: true });
  child.on("error", (error) => console.error(`Can't open ${url} in the browser: ${error.message}`));
  child.unref();
}
