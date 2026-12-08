// Installs and updates the TV App on a Google TV from this computer, over the home Wi-Fi, with
// Android's own `adb` tool and the TV's Wireless debugging: `mytvflix tv` and the dashboard's
// "Install the TV App" section. Pairing is once per TV; an install connects, runs
// `adb install -r` (an update keeps the TV App's data) and disconnects again.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { TvAppRelease } from "./tv-app-release.js";

/** What `adb` printed (stdout and stderr together) and its exit code (null when it was stopped). */
export type AdbResult = { code: number | null; output: string };

/** Runs `adb` with these arguments: a fake in tests. */
export type AdbRunner = (adb: string, args: string[], timeoutMs: number) => Promise<AdbResult>;

/** Something the TV or `adb` refused, with what to do about it. */
export class TvInstallError extends Error {
  constructor(
    message: string,
    readonly fix?: string,
  ) {
    super(message);
  }
}

export type TvInstallStatus = {
  /** Where `adb` is, or null when it isn't on this computer. */
  adb: string | null;
  /** How to get `adb` on this system, when it is missing. */
  adbHelp?: string;
  /** The TV address last connected to (Wireless debugging's "IP address & Port"). */
  lastAddress?: string;
  /** The TV App installed when no file is given: this Server's version, from GitHub Releases (or downloaded already). */
  release?: { version: string; downloaded: boolean };
};

const PAIR_TIMEOUT_MS = 30_000;
const CONNECT_TIMEOUT_MS = 20_000;
const INSTALL_TIMEOUT_MS = 5 * 60_000;
const COMPILE_TIMEOUT_MS = 3 * 60_000;
/** The TV App's package name. */
const PACKAGE = "com.mytvflix.tv";

/** "192.168.1.20:37045": an IPv4 address or host name, and a port. */
const ADDRESS = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?):(\d{1,5})$/i;

/** The TV's address as Wireless debugging shows it, checked, or a TvInstallError saying what's wrong. */
export function tvAddress(text: string | undefined): string {
  const address = text?.trim() ?? "";
  const match = ADDRESS.exec(address);
  if (match && Number(match[1]) > 0 && Number(match[1]) <= 65535) return address;
  if (/^[\d.]+$/.test(address)) {
    throw new TvInstallError(
      `Give the port too, like ${address}:37045.`,
      "The TV shows its address with the port, under Settings → System → Developer options → Wireless debugging.",
    );
  }
  throw new TvInstallError(
    `"${address}" isn't a TV address: give it as the TV shows it, like 192.168.1.20:37045.`,
    "The TV shows it under Settings → System → Developer options → Wireless debugging.",
  );
}

/** Where to look for `adb`: on the PATH, then where Android Studio, Homebrew and winget put it. */
export function adbCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string[] {
  const exe = platform === "win32" ? "adb.exe" : "adb";
  const pathDelimiter = platform === "win32" ? ";" : delimiter;
  const onPath = (env.PATH ?? env.Path ?? "").split(pathDelimiter).filter(Boolean).map((dir) => join(dir, exe));
  const sdks = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].filter((dir): dir is string => !!dir).map((dir) => join(dir, "platform-tools", exe));
  const usual =
    platform === "darwin"
      ? [
          join(home, "Library/Android/sdk/platform-tools/adb"),
          "/opt/homebrew/bin/adb",
          "/usr/local/bin/adb",
          "/opt/homebrew/share/android-commandlinetools/platform-tools/adb",
        ]
      : platform === "win32"
        ? [env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Android", "Sdk", "platform-tools", exe), env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", exe)]
        : [join(home, "Android/Sdk/platform-tools/adb"), "/usr/bin/adb", "/usr/local/bin/adb"];
  return [...onPath, ...sdks, ...usual.filter((path): path is string => !!path)];
}

/** The `adb` this computer has, or undefined. */
export function findAdb(platform = process.platform, env = process.env, home = homedir(), exists = existsSync): string | undefined {
  return adbCandidates(platform, env, home).find((path) => exists(path));
}

/** How to get `adb` (Android's SDK Platform-Tools) on this system. */
export function adbHelp(platform: NodeJS.Platform): string {
  const install =
    platform === "darwin"
      ? "brew install --cask android-platform-tools"
      : platform === "win32"
        ? "winget install Google.PlatformTools (then open a new window)"
        : "sudo apt install adb (Debian, Ubuntu), or sudo dnf install android-tools (Fedora)";
  return (
    `Installing the TV App needs Android's adb tool, which isn't on this computer. Get it with: ${install}. ` +
    "Or download Android SDK Platform-Tools from https://developer.android.com/tools/releases/platform-tools."
  );
}

export const realAdbRunner: AdbRunner = (adb, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(adb, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === "number" ? error.code : null) : 0;
      resolve({ code, output: `${stdout}${stderr}`.trim() });
    });
  });

export type TvInstallOptions = {
  /** Looks for `adb` (see findAdb), at each use, so installing it needs no restart; undefined when it is missing. */
  adb: () => string | undefined;
  /** Where the last TV address is remembered (the Server's data folder). */
  dataFolder: string;
  platform?: NodeJS.Platform;
  run?: AdbRunner;
  /** The TV App of this Server's version on GitHub Releases, installed when no file is given. */
  release?: TvAppRelease;
};

const NOT_REACHED =
  "On the TV, check that Wireless debugging is on (Settings → System → Developer options → Wireless debugging), " +
  "and use the IP address & Port shown there now: the port changes whenever the TV restarts or Wireless debugging is turned back on. " +
  "The TV and this computer must be on the same Wi-Fi.";

/** Pairs with, checks and installs the TV App on a TV with Wireless debugging. One action at a time. */
export class TvInstall {
  private readonly run: AdbRunner;
  private busy = false;

  constructor(private readonly options: TvInstallOptions) {
    this.run = options.run ?? realAdbRunner;
  }

  async status(): Promise<TvInstallStatus> {
    const lastAddress = await this.lastAddress();
    const adb = this.options.adb();
    return {
      adb: adb ?? null,
      ...(adb ? {} : { adbHelp: adbHelp(this.options.platform ?? process.platform) }),
      ...(lastAddress ? { lastAddress } : {}),
      ...(this.options.release
        ? { release: { version: this.options.release.version, downloaded: this.options.release.isCached() } }
        : {}),
    };
  }

  /** Pairs this computer with the TV, using the code and address the TV shows under "Pair device with pairing code". */
  pair(addressText: string, codeText: string): Promise<string> {
    return this.oneAtATime(async (adb) => {
      const address = tvAddress(addressText);
      const code = codeText.trim();
      if (!/^\d{6}$/.test(code)) {
        throw new TvInstallError("The pairing code is the 6 digits the TV shows under \"Pair device with pairing code\".");
      }
      const { output } = await this.run(adb, ["pair", address, code], PAIR_TIMEOUT_MS);
      if (/Successfully paired/i.test(output)) {
        return "Paired with the TV. Now install the TV App, using the IP address & Port shown on the Wireless debugging screen (not the pairing one).";
      }
      throw new TvInstallError(
        `The TV didn't accept the pairing${detailOf(output)}.`,
        "On the TV, open Wireless debugging → \"Pair device with pairing code\" again and use the code and IP address & Port shown there: both change each time it opens.",
      );
    });
  }

  /** Checks that the TV answers at [address]: returns its model. */
  check(addressText: string): Promise<string> {
    return this.oneAtATime(async (adb) => {
      const address = tvAddress(addressText);
      await this.connect(adb, address);
      try {
        const model = (await this.run(adb, ["-s", address, "shell", "getprop", "ro.product.model"], CONNECT_TIMEOUT_MS)).output.trim();
        return `The TV${model ? ` (${model})` : ""} answers at ${address}: ready to install the TV App.`;
      } finally {
        await this.disconnect(adb, address);
      }
    });
  }

  /**
   * Installs [apkFile] (default: the TV App of this Server's version from GitHub Releases) on the TV at
   * [address] (default: the last address used), as an update when the TV App is already there: its saved
   * Server and subtitle choice stay.
   */
  install(apkFile: string | undefined, addressText?: string): Promise<string> {
    return this.oneAtATime(async (adb) => {
      const remembered = addressText?.trim() ? undefined : await this.lastAddress();
      if (!addressText?.trim() && !remembered) {
        throw new TvInstallError(
          "Give the TV's address, like 192.168.1.20:37045.",
          "The TV shows it under Settings → System → Developer options → Wireless debugging (IP address & Port).",
        );
      }
      const address = tvAddress(addressText?.trim() ? addressText : remembered);
      const file = apkFile ?? (await this.releaseFile());
      await checkApk(file);
      await this.connect(adb, address);
      try {
        const { output } = await this.run(adb, ["-s", address, "install", "-r", file], INSTALL_TIMEOUT_MS);
        if (!/^Success$/m.test(output)) throw installFailure(output);
        // Compiled fully now, the TV App is smooth from its first launch on a TV's slow chip (Android
        // otherwise compiles it bit by bit over the first days). Installed either way.
        await this.run(adb, ["-s", address, "shell", "cmd", "package", "compile", "-m", "speed", "-f", PACKAGE], COMPILE_TIMEOUT_MS);
        return "Installed the TV App on the TV. Open MyTvFlix from the TV's apps.";
      } finally {
        await this.disconnect(adb, address);
      }
    });
  }

  private releaseFile(): Promise<string> {
    if (!this.options.release) {
      throw new TvInstallError(
        "Give the TV App file to install.",
        "To build it: cd tv-app && ./gradlew assembleRelease, then use app/build/outputs/apk/release/app-release.apk.",
      );
    }
    return this.options.release.file();
  }

  private async connect(adb: string, address: string): Promise<void> {
    const { output } = await this.run(adb, ["connect", address], CONNECT_TIMEOUT_MS);
    // `adb connect` exits with 0 even when it fails: only its words tell.
    if (/^(already )?connected to /im.test(output)) {
      await this.remember(address);
      return;
    }
    if (/authenticat|unauthorized/i.test(output)) {
      throw new TvInstallError(
        "The TV doesn't know this computer yet.",
        "Pair first: on the TV open Wireless debugging → \"Pair device with pairing code\", then run mytvflix tv pair <IP address & Port> <code> (or use the pairing form on the settings page).",
      );
    }
    throw new TvInstallError(`Couldn't reach the TV at ${address}${detailOf(output)}.`, NOT_REACHED);
  }

  private async disconnect(adb: string, address: string): Promise<void> {
    await this.run(adb, ["disconnect", address], CONNECT_TIMEOUT_MS).catch(() => {});
  }

  private async oneAtATime<T>(action: (adb: string) => Promise<T>): Promise<T> {
    const adb = this.options.adb();
    if (!adb) throw new TvInstallError(adbHelp(this.options.platform ?? process.platform));
    if (this.busy) throw new TvInstallError("Already talking to the TV: wait until that has finished.");
    this.busy = true;
    try {
      return await action(adb);
    } finally {
      this.busy = false;
    }
  }

  private get addressFile(): string {
    return join(this.options.dataFolder, "tv.json");
  }

  private async lastAddress(): Promise<string | undefined> {
    try {
      const { address } = JSON.parse(await readFile(this.addressFile, "utf8")) as { address?: unknown };
      return typeof address === "string" && ADDRESS.test(address) ? address : undefined;
    } catch {
      return undefined;
    }
  }

  private async remember(address: string): Promise<void> {
    await mkdir(dirname(this.addressFile), { recursive: true });
    await writeFile(this.addressFile, `${JSON.stringify({ address })}\n`);
  }
}

/** An Android app file starts like any zip file. */
async function checkApk(file: string): Promise<void> {
  let start: Buffer;
  try {
    const handle = await open(file, "r");
    try {
      start = Buffer.alloc(4);
      await handle.read(start, 0, 4, 0);
    } finally {
      await handle.close();
    }
  } catch {
    throw new TvInstallError(`There's no file at ${file}.`);
  }
  if (!start.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    throw new TvInstallError(`${file} isn't an Android app (.apk) file.`);
  }
}

function installFailure(output: string): TvInstallError {
  if (/unauthorized/i.test(output)) {
    return new TvInstallError(
      "The TV hasn't allowed this computer yet.",
      "Select Allow on the TV (\"Allow USB debugging?\"; tick \"Always allow from this computer\"), then install again.",
    );
  }
  const reason = /Failure \[([^\]:\s]+)/.exec(output)?.[1];
  if (reason === "INSTALL_FAILED_UPDATE_INCOMPATIBLE") {
    return new TvInstallError(
      "The TV App on the TV was built and signed somewhere else, so this one can't update it.",
      "On the TV, uninstall it first (Settings → Apps → MyTvFlix → Uninstall), then install again. The TV App then asks for the Server once more.",
    );
  }
  if (reason === "INSTALL_FAILED_VERSION_DOWNGRADE") {
    return new TvInstallError("The TV already has a newer TV App than this file.", "Install the newer file, or uninstall the TV App on the TV first.");
  }
  if (reason === "INSTALL_FAILED_INSUFFICIENT_STORAGE") {
    return new TvInstallError("The TV doesn't have enough free space for the TV App.", "Free some space on the TV (Settings → Apps), then install again.");
  }
  return new TvInstallError(`The TV didn't install the TV App${detailOf(output)}.`);
}

/** ": <adb's last line>", or nothing when adb said nothing. */
function detailOf(output: string): string {
  const last = output.trim().split(/\r?\n/).filter(Boolean).at(-1);
  return last ? ` (adb: ${last.trim()})` : "";
}
