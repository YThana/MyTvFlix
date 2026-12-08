// Keeps the computer from going to sleep by itself while the TV is playing: from the first
// stream until 5 minutes after the last one ends (a pause, the next Episode, or seeking all
// open new streams well within that). On by default; switched on the dashboard and saved in
// the settings. It holds the system's own "stay awake" lock, so closing a laptop's lid still
// sleeps it (unless the system is set to allow that).
//   macOS    caffeinate -i -w <Server's pid>
//   Windows  SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) in a hidden PowerShell
//   Linux    systemd-inhibit --what=idle:sleep
// Each lock is a child process that ends by itself when the Server does, however it stops.
import { spawn, type ChildProcess } from "node:child_process";
import { trayCommand } from "./tray.js";

/** The system's "stay awake" lock. */
export type SystemLock = {
  take(): void;
  release(): void;
  /** False once the system's tool turned out to be missing: the lock then does nothing. */
  readonly available: boolean;
};

export type KeepAwakeStatus = {
  enabled: boolean;
  /** Whether the computer is being kept awake right now. */
  holding: boolean;
  /** Whether this system can be kept awake (its tool was found). */
  available: boolean;
};

export type Timers = {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (timer: unknown) => void;
};

export const HOLD_AFTER_LAST_STREAM_MS = 5 * 60_000;

export class KeepAwake {
  private streams = 0;
  private holding = false;
  private releaseTimer: unknown;

  constructor(
    private readonly lock: SystemLock,
    private enabled: boolean,
    private readonly timers: Timers = { setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout: (t) => clearTimeout(t as NodeJS.Timeout) },
    private readonly holdMs = HOLD_AFTER_LAST_STREAM_MS,
  ) {}

  /** A stream to the TV began. Call the function it returns when that stream ends. */
  streamStarted(): () => void {
    this.streams++;
    this.cancelRelease();
    if (this.enabled) this.hold();
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.streams--;
      if (this.streams === 0 && this.holding) {
        this.releaseTimer = this.timers.setTimeout(() => this.letGo(), this.holdMs);
      }
    };
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.letGo();
    else if (this.streams > 0) this.hold();
  }

  status(): KeepAwakeStatus {
    return { enabled: this.enabled, holding: this.holding, available: this.lock.available };
  }

  /** Lets go at once: the Server is stopping. */
  close(): void {
    this.letGo();
  }

  private hold(): void {
    if (this.holding) return;
    this.holding = true;
    this.lock.take();
  }

  private letGo(): void {
    this.cancelRelease();
    if (!this.holding) return;
    this.holding = false;
    this.lock.release();
  }

  private cancelRelease(): void {
    if (this.releaseTimer === undefined) return;
    this.timers.clearTimeout(this.releaseTimer);
    this.releaseTimer = undefined;
  }
}

/** The command that holds the lock on this system until it is killed or the Server (pid) ends. */
export function lockCommand(platform: NodeJS.Platform, serverPid: number): { file: string; args: string[] } {
  if (platform === "darwin") return { file: "caffeinate", args: ["-i", "-w", String(serverPid)] };
  if (platform === "win32") return trayCommand(windowsLockScript(serverPid));
  return {
    file: "systemd-inhibit",
    args: ["--what=idle:sleep", "--who=MyTvFlix", "--why=Playing on the TV", "--mode=block", "tail", `--pid=${serverPid}`, "-f", "/dev/null"],
  };
}

/** Asks Windows to stay awake for as long as this PowerShell runs, which is until the Server ends. */
export function windowsLockScript(serverPid: number): string {
  return `$ErrorActionPreference = 'Stop'
$power = Add-Type -Name Power -Namespace MyTvFlix -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
[void]$power::SetThreadExecutionState([uint32]'0x80000001')
try { Wait-Process -Id ${serverPid} } catch { }
`;
}

/** The lock as a child process ([lockCommand]), started on take and killed on release. */
export function systemLock(platform: NodeJS.Platform = process.platform, serverPid = process.pid): SystemLock {
  let child: ChildProcess | undefined;
  let available = true;
  return {
    get available() {
      return available;
    },
    take() {
      if (!available || child) return;
      const { file, args } = lockCommand(platform, serverPid);
      const started = spawn(file, args, { stdio: "ignore", windowsHide: true });
      child = started;
      started.once("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
          available = false;
          console.log(`Can't keep the computer awake while the TV plays: ${file} was not found.`);
        } else {
          console.error(`Can't keep the computer awake while the TV plays: ${error.message}`);
        }
      });
      started.once("exit", () => {
        if (child === started) child = undefined;
      });
    },
    release() {
      child?.kill();
      child = undefined;
    },
  };
}
