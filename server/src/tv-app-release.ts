// The TV App from the project's GitHub Releases, for `mytvflix tv install` with no --apk, the
// dashboard's Install with no file, and the TV App updating itself (`GET /v1/tv-app`): the release
// whose tag matches this Server's version (Server 0.2.0 serves TV App 0.2.0, so the two work
// together), checked against the release's SHA256SUMS and kept in the data folder, so installing
// on or updating a second TV downloads nothing.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { isReleaseFileCached, releaseFile, type Download } from "./release-files.js";
import { findAdb, TvInstall, TvInstallError } from "./tv-install.js";

export { GITHUB_RELEASES_URL, type Download } from "./release-files.js";

export type TvAppReleaseOptions = {
  /** The Server's version: the release to install. */
  version: string;
  /** Where the checked file is kept (the data folder's `tv-app` folder). */
  cacheFolder: string;
  /** Default: GitHub Releases, or MYTVFLIX_RELEASES_URL. */
  releasesUrl?: string;
  download?: Download;
};

/** A checked TV App APK ready to install or send to a TV, with its SHA-256 checksum. */
export type VerifiedTvAppFile = {
  path: string;
  fileName: string;
  version: string;
  size: number;
  sha256: string;
};

/** A TV App file is a few MB; anything this big is not one. */
const MAX_APK_BYTES = 300 * 1024 * 1024;

export class TvAppRelease {
  private pending?: Promise<string>;

  constructor(private readonly options: TvAppReleaseOptions) {}

  get version(): string {
    return this.options.version;
  }

  /** The release's file name, as release.yml names it. */
  get fileName(): string {
    return `MyTvFlix-${this.options.version}.apk`;
  }

  /** Whether the file is downloaded already (then installing needs no internet). */
  isCached(): boolean {
    return isReleaseFileCached({ cacheFolder: this.options.cacheFolder, fileName: this.fileName });
  }

  /** The TV App file of this version: the one kept from before, or else downloaded and checked now. */
  file(): Promise<string> {
    // Several TVs updating at once share one download rather than racing on the same .part file.
    if (!this.pending) {
      this.pending = releaseFile({
        ...this.options,
        fileName: this.fileName,
        otherVersions: /^MyTvFlix-.+\.apk$/,
        what: "TV App",
        maxBytes: MAX_APK_BYTES,
        error: (message, fix) => new TvInstallError(message, fix),
        otherwise: WITH_APK,
        notReleased: ": this mytvflix is a version that wasn't released.",
      }).finally(() => {
        this.pending = undefined;
      });
    }
    return this.pending;
  }

  /** The checked TV App file with its size and SHA-256, ready to serve to the TV App. */
  async verifiedFile(): Promise<VerifiedTvAppFile> {
    const path = await this.file();
    const [{ size }, sha256] = await Promise.all([stat(path), sha256Of(path)]);
    return { path, fileName: this.fileName, version: this.version, size, sha256 };
  }
}

/** Installing the TV App on this computer: the real adb, and this Server's release kept in [dataFolder]/tv-app. */
export function tvInstallFor(
  dataFolder: string,
  version: string,
  release = new TvAppRelease({ version, cacheFolder: join(dataFolder, "tv-app") }),
): TvInstall {
  return new TvInstall({
    adb: () => findAdb(),
    dataFolder,
    release,
  });
}

function sha256Of(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const input = createReadStream(file);
    input.on("data", (chunk) => hash.update(chunk));
    input.on("error", reject);
    input.on("end", () => resolve(hash.digest("hex")));
  });
}

const WITH_APK =
  "Or install a TV App file you have: mytvflix tv install --apk <file> (to build one: cd tv-app && ./gradlew assembleRelease).";
