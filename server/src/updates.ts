// Updates (#13): noticing that a newer MyTvFlix is out, and updating the Server in one step.
//
// The release check asks GitHub for the project's latest release (pre-releases are left out) at
// most once a day, and an hour later after a failed try. It sends nothing but that request, and it
// can be turned off on the settings page. What it found is kept in the settings, so a restart
// doesn't ask again. The settings page, `mytvflix status`, the Doctor and the Windows tray icon
// show it.
//
// How the Server updates depends on how it was installed:
//   installer  Windows' MyTvFlix.exe: the release's installer, downloaded, checked against
//              SHA256SUMS and run silently. It stops the Server, keeps the settings and Library,
//              and starts the new one.
//   npm        `mytvflix update`: npm installs the new version, and the Server is restarted.
//   source     running from the repository: update it with git.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { isSea } from "node:sea";
import { defaultDownload, releaseFile, type Download } from "./release-files.js";

export const LATEST_RELEASE_URL = "https://api.github.com/repos/YThana/MyTvFlix/releases/latest";

/** Automatic checks: at most this often. */
export const CHECK_EVERY_MS = 24 * 60 * 60_000;
/** After a failed check, the next try. */
const RETRY_AFTER_MS = 60 * 60_000;

/** Setting saved as "off" when the release check is turned off. */
const UPDATE_CHECK = "update_check";
/** Setting holding the last check, as JSON (see [LastCheck]). */
const LAST_CHECK = "update_last_check";

export type LatestRelease = {
  version: string;
  /** The release's page, with what's new. */
  url: string;
};

export type UpdateHow = "installer" | "npm" | "source";

export type UpdateStatus = {
  /** Whether the Server checks for new versions. */
  on: boolean;
  /** This Server's version. */
  current: string;
  /** The latest release, as last found; null before the first check (or when it never worked). */
  latest: LatestRelease | null;
  /** Whether [latest] is newer than this Server. */
  available: boolean;
  /** When the last check was made (ISO 8601). */
  checkedAt: string | null;
  /** Why the last check failed; null when it worked. */
  error: string | null;
  how: UpdateHow;
  /** How to update, for people. */
  instructions: string;
  /** Whether this Server can update itself in one click (Windows installer). */
  canInstall: boolean;
};

type LastCheck = { latest: LatestRelease | null; checkedAt: number; error: string | null };

/** Where the check keeps what it found: the Server's settings. */
export type SettingsStore = {
  setting(name: string): string | undefined;
  saveSetting(name: string, value: string | undefined): void;
};

export type ReleaseCheckOptions = {
  store: SettingsStore;
  current: string;
  how: UpdateHow;
  /** Asks for the latest release: GitHub, or a fake in tests. */
  latestRelease: () => Promise<LatestRelease>;
  /** Windows: downloads and runs the installer of a version. Without it, there is no one-click update. */
  install?: (version: string) => Promise<void>;
  /** Called once per newer version found (the Windows tray icon's notice). */
  onNewVersion?: (latest: LatestRelease) => void;
  clock?: () => number;
};

/**
 * Compares two versions such as 0.2.0, 0.10.1 and 0.3.0-rc.1, by number: negative when [a] is older,
 * 0 when they are the same, positive when [a] is newer. A pre-release comes before its release.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (version: string) => {
    const [core = "", pre] = version.trim().replace(/^v/i, "").split("+")[0]!.split(/-(.*)/s, 2);
    return { core: core.split(".").map((n) => Number.parseInt(n, 10) || 0), pre: pre ? pre.split(".") : [] };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.core.length, y.core.length, 3); i++) {
    const diff = (x.core[i] ?? 0) - (y.core[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  if (x.pre.length === 0 || y.pre.length === 0) return Math.sign(y.pre.length - x.pre.length);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    const [pn, qn] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    const diff = pn && qn ? Number(p) - Number(q) : pn ? -1 : qn ? 1 : p.localeCompare(q);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

/** A version as release tags give it: 0.2.0, or 0.2.0-rc.1. */
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** Asks GitHub (or MYTVFLIX_LATEST_RELEASE_URL) for the latest release. */
export function githubLatestRelease(current: string, url = process.env.MYTVFLIX_LATEST_RELEASE_URL ?? LATEST_RELEASE_URL) {
  return async (): Promise<LatestRelease> => {
    const response = await fetch(url, {
      headers: { "User-Agent": `mytvflix/${current}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(15_000),
    }).catch((error: unknown) => {
      throw new Error(`GitHub can't be reached (${messageOf(error)})`);
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const body = (await response.json().catch(() => undefined)) as { tag_name?: unknown; html_url?: unknown } | undefined;
    const version = typeof body?.tag_name === "string" ? body.tag_name.replace(/^v/, "") : "";
    if (!VERSION.test(version)) throw new Error("GitHub's answer has no version in it");
    const page = typeof body?.html_url === "string" && body.html_url.startsWith("https://") ? body.html_url : RELEASES_PAGE;
    return { version, url: page };
  };
}

const RELEASES_PAGE = "https://github.com/YThana/MyTvFlix/releases/latest";

/** How this Server updates: the Windows installer's MyTvFlix.exe, a copy of the repository, or npm. */
export function updateHow(): UpdateHow {
  if (isSea()) return "installer";
  return process.argv[1]?.endsWith(".ts") ? "source" : "npm";
}

/** What to do to update, for people. */
export function updateInstructions(how: UpdateHow): string {
  if (how === "installer") return "Select Update on the settings page (or Update on the MyTvFlix icon by the clock).";
  if (how === "source") return "Update this copy of the repository (git pull), then restart the Server.";
  return "Run: mytvflix update";
}

/** Keeps track of the latest release: checks once a day while the Server runs (see the top of this file). */
export class ReleaseCheck {
  private inFlight: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private announced: string | undefined;
  private readonly clock: () => number;

  constructor(private readonly options: ReleaseCheckOptions) {
    this.clock = options.clock ?? Date.now;
  }

  /** Checks now if a check is due, then every hour sees whether one is. */
  start(): void {
    void this.checkIfDue();
    this.timer = setInterval(() => void this.checkIfDue(), RETRY_AFTER_MS);
    this.timer.unref();
  }

  close(): void {
    clearInterval(this.timer);
  }

  get on(): boolean {
    return this.options.store.setting(UPDATE_CHECK) !== "off";
  }

  setEnabled(on: boolean): void {
    this.options.store.saveSetting(UPDATE_CHECK, on ? undefined : "off");
    if (on) void this.checkIfDue();
  }

  /** Checks if it's on and the last check is old enough (a day; an hour after a failure). */
  checkIfDue(): Promise<void> {
    const last = this.lastCheck();
    const wait = last?.error ? RETRY_AFTER_MS : CHECK_EVERY_MS;
    if (!this.on || (last && this.clock() - last.checkedAt < wait)) return Promise.resolve();
    return this.checkNow();
  }

  /** Asks for the latest release now, whatever the time of the last check (Check now on the settings page). */
  checkNow(): Promise<void> {
    this.inFlight ??= this.check().finally(() => (this.inFlight = undefined));
    return this.inFlight;
  }

  private async check(): Promise<void> {
    const before = this.lastCheck();
    let check: LastCheck;
    try {
      check = { latest: await this.options.latestRelease(), checkedAt: this.clock(), error: null };
    } catch (error) {
      // What was found before still holds.
      check = { latest: before?.latest ?? null, checkedAt: this.clock(), error: messageOf(error) };
      console.error(`Couldn't check for a new MyTvFlix version: ${check.error}.`);
    }
    this.options.store.saveSetting(LAST_CHECK, JSON.stringify(check));
    const latest = check.latest;
    if (latest && compareVersions(latest.version, this.options.current) > 0 && this.announced !== latest.version) {
      this.announced = latest.version;
      console.log(`MyTvFlix ${latest.version} is out (this Server is ${this.options.current}). ${updateInstructions(this.options.how)}`);
      this.options.onNewVersion?.(latest);
    }
  }

  /** The newer release found, if any (also when the check has since been turned off). */
  newer(): LatestRelease | undefined {
    const latest = this.lastCheck()?.latest;
    return latest && compareVersions(latest.version, this.options.current) > 0 ? latest : undefined;
  }

  status(): UpdateStatus {
    const last = this.lastCheck();
    const how = this.options.how;
    return {
      on: this.on,
      current: this.options.current,
      latest: last?.latest ?? null,
      available: this.newer() !== undefined,
      checkedAt: last ? new Date(last.checkedAt).toISOString() : null,
      error: last?.error ?? null,
      how,
      instructions: updateInstructions(how),
      canInstall: this.options.install !== undefined,
    };
  }

  /**
   * Windows: installs the newer version found. Resolves once its installer has started, which then
   * stops this Server and starts the new one.
   */
  async install(): Promise<string> {
    const newer = this.newer();
    if (!this.options.install) throw new UpdateError("This Server can't update itself.", updateInstructions(this.options.how));
    if (!newer) throw new UpdateError(`MyTvFlix ${this.options.current} is the latest version.`);
    await this.options.install(newer.version);
    return `Installing MyTvFlix ${newer.version}. The Server stops, and starts again in a minute or so.`;
  }

  private lastCheck(): LastCheck | undefined {
    const text = this.options.store.setting(LAST_CHECK);
    if (!text) return undefined;
    try {
      const value = JSON.parse(text) as LastCheck;
      return typeof value.checkedAt === "number" ? value : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Something stopped an update, with what to do about it. */
export class UpdateError extends Error {
  constructor(message: string, readonly fix?: string) {
    super(message);
  }
}

// ---- Windows: the installer ----

/** The Windows installer is a few tens of MB; anything this big is not one. */
const MAX_INSTALLER_BYTES = 500 * 1024 * 1024;

/** Starts a program that outlives the Server (a fake in tests). */
export type Launch = (file: string, args: string[]) => void;

/**
 * Windows: downloads the installer of [version] into [dataFolder]/updates, checks it against the
 * release's SHA256SUMS, and runs it silently. The installer stops the running Server (and its tray
 * icon), replaces it, keeps start at sign-in as it was, and starts the new Server.
 */
export function windowsInstallerUpdate(
  dataFolder: string,
  current: string,
  { download, releasesUrl, launch = launchDetached }: { download?: Download; releasesUrl?: string; launch?: Launch } = {},
) {
  return async (version: string): Promise<void> => {
    const installer = await releaseFile({
      version,
      fileName: `MyTvFlix-Setup-${version}.exe`,
      otherVersions: /^MyTvFlix-Setup-.+\.exe$/,
      what: "Windows installer",
      cacheFolder: join(dataFolder, "updates"),
      releasesUrl,
      download: download ?? defaultDownload(current),
      maxBytes: MAX_INSTALLER_BYTES,
      error: (message, fix) => new UpdateError(message, fix),
      otherwise: `Or download it yourself from ${RELEASES_PAGE} and run it.`,
    });
    // /SILENT shows only a progress window; no questions, no restart of the computer.
    launch(installer, ["/SILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]);
  };
}

function launchDetached(file: string, args: string[]): void {
  const child = spawn(file, args, { detached: true, stdio: "ignore", windowsHide: false });
  child.on("error", (error) => console.error(`Couldn't start ${file}: ${error.message}`));
  child.unref();
}

function messageOf(error: unknown): string {
  const cause = (error as { cause?: Error }).cause;
  return ((error as Error).message ?? String(error)) + (cause?.message ? `: ${cause.message}` : "");
}
