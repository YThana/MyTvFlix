// The TV App from the project's GitHub Releases, for `mytvflix tv install` with no --apk and the
// dashboard's Install with no file: the release whose tag matches this Server's version (Server
// 0.2.0 installs TV App 0.2.0, so the two work together), checked against the release's SHA256SUMS
// and kept in the data folder, so installing on a second TV downloads nothing.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { findAdb, TvInstall, TvInstallError } from "./tv-install.js";

/** Where the release files are: `<url>/v<version>/<file>`. */
export const GITHUB_RELEASES_URL = "https://github.com/YThana/MyTvFlix/releases/download";

/** Fetches a URL (fetch itself, or a fake in tests). */
export type Download = (url: string) => Promise<Response>;

export type TvAppReleaseOptions = {
  /** The Server's version: the release to install. */
  version: string;
  /** Where the checked file is kept (the data folder's `tv-app` folder). */
  cacheFolder: string;
  /** Default: GitHub Releases, or MYTVFLIX_RELEASES_URL. */
  releasesUrl?: string;
  download?: Download;
};

/** A TV App file is a few MB; anything this big is not one. */
const MAX_APK_BYTES = 300 * 1024 * 1024;

export class TvAppRelease {
  private readonly download: Download;
  private readonly releasesUrl: string;

  constructor(private readonly options: TvAppReleaseOptions) {
    const version = options.version;
    this.download =
      options.download ??
      ((url) => fetch(url, { headers: { "User-Agent": `mytvflix/${version}` }, signal: AbortSignal.timeout(10 * 60_000) }));
    this.releasesUrl = (options.releasesUrl ?? process.env.MYTVFLIX_RELEASES_URL ?? GITHUB_RELEASES_URL).replace(/\/+$/, "");
  }

  get version(): string {
    return this.options.version;
  }

  /** The release's file name, as release.yml names it. */
  private get fileName(): string {
    return `MyTvFlix-${this.options.version}.apk`;
  }

  /** Whether the file is downloaded already (then installing needs no internet). */
  isCached(): boolean {
    return existsSync(join(this.options.cacheFolder, this.fileName));
  }

  /** The TV App file of this version: the one kept from before, or else downloaded and checked now. */
  async file(): Promise<string> {
    const cached = join(this.options.cacheFolder, this.fileName);
    if (existsSync(cached)) return cached;

    const expected = await this.expectedChecksum();
    await mkdir(this.options.cacheFolder, { recursive: true });
    const part = `${cached}.part`;
    try {
      const actual = await this.save(`${this.releaseUrl}/${this.fileName}`, part);
      if (actual !== expected) {
        throw new TvInstallError(
          `The downloaded TV App ${this.options.version} doesn't match the checksum its release gives (SHA256SUMS), so it was not installed.`,
          "Try again. If it happens again, something between this computer and GitHub is changing the download.",
        );
      }
      await rename(part, cached);
    } finally {
      await rm(part, { force: true });
    }
    await this.forgetOtherVersions();
    return cached;
  }

  private get releaseUrl(): string {
    return `${this.releasesUrl}/v${this.options.version}`;
  }

  /** The SHA-256 the release's SHA256SUMS gives for the TV App file. */
  private async expectedChecksum(): Promise<string> {
    const response = await this.get(`${this.releaseUrl}/SHA256SUMS`);
    const sums = await response.text();
    for (const line of sums.split("\n")) {
      const match = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line);
      if (match && match[2] === this.fileName) return match[1]!.toLowerCase();
    }
    throw new TvInstallError(`The release ${this.options.version} has no TV App in its SHA256SUMS.`, WITH_APK);
  }

  /** Saves [url] to [file], returning its SHA-256. */
  private async save(url: string, file: string): Promise<string> {
    const response = await this.get(url);
    if (Number(response.headers.get("content-length") ?? 0) > MAX_APK_BYTES || !response.body) {
      throw new TvInstallError(`What GitHub sent for the TV App ${this.options.version} isn't a TV App file.`, WITH_APK);
    }
    const hash = createHash("sha256");
    const handle = await open(file, "w");
    let size = 0;
    try {
      for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
        size += chunk.byteLength;
        if (size > MAX_APK_BYTES) throw new TvInstallError(`What GitHub sent for the TV App ${this.options.version} is far too big.`, WITH_APK);
        hash.update(chunk);
        await handle.write(chunk);
      }
    } catch (error) {
      if (error instanceof TvInstallError) throw error;
      throw new TvInstallError(`The TV App download stopped: ${(error as Error).message}.`, NO_INTERNET);
    } finally {
      await handle.close();
    }
    return hash.digest("hex");
  }

  private async get(url: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.download(url);
    } catch (error) {
      throw new TvInstallError(`Couldn't download the TV App from GitHub (${(error as Error).message}).`, NO_INTERNET);
    }
    if (response.status === 404) {
      throw new TvInstallError(`There is no TV App ${this.options.version} on GitHub Releases: this mytvflix is a version that wasn't released.`, WITH_APK);
    }
    if (!response.ok) {
      throw new TvInstallError(`GitHub answered ${response.status} for the TV App ${this.options.version}.`, `Try again in a while. ${WITH_APK}`);
    }
    return response;
  }

  /** Files of other versions are not needed once this one is here. */
  private async forgetOtherVersions(): Promise<void> {
    const files = await readdir(this.options.cacheFolder).catch(() => [] as string[]);
    const others = files.filter((name) => /^MyTvFlix-.+\.apk$/.test(name) && name !== this.fileName);
    await Promise.all(others.map((name) => rm(join(this.options.cacheFolder, name), { force: true })));
  }
}

/** Installing the TV App on this computer: the real adb, and this Server's release kept in [dataFolder]/tv-app. */
export function tvInstallFor(dataFolder: string, version: string): TvInstall {
  return new TvInstall({
    adb: () => findAdb(),
    dataFolder,
    release: new TvAppRelease({ version, cacheFolder: join(dataFolder, "tv-app") }),
  });
}

const WITH_APK =
  "Or install a TV App file you have: mytvflix tv install --apk <file> (to build one: cd tv-app && ./gradlew assembleRelease).";
const NO_INTERNET = `Check this computer's internet connection and try again. ${WITH_APK}`;
