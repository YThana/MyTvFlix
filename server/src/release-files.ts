// A file from one of the project's GitHub Releases (the TV App, the Windows installer), downloaded
// once into a cache folder and checked against the release's SHA256SUMS: a file that doesn't match
// is never kept. Files of other versions are removed once a new one is here.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

/** Where the release files are: `<url>/v<version>/<file>`. */
export const GITHUB_RELEASES_URL = "https://github.com/YThana/MyTvFlix/releases/download";

/** Fetches a URL (fetch itself, or a fake in tests). */
export type Download = (url: string) => Promise<Response>;

export type ReleaseFileOptions = {
  version: string;
  /** The file's name in the release, as release.yml names it. */
  fileName: string;
  /** Other versions' files in [cacheFolder], removed once this one is here. */
  otherVersions: RegExp;
  /** What the file is, for messages: "TV App", "Windows installer". */
  what: string;
  cacheFolder: string;
  /** Default: GitHub Releases, or MYTVFLIX_RELEASES_URL. */
  releasesUrl?: string;
  download?: Download;
  /** Anything bigger is not the file. */
  maxBytes: number;
  /** Makes the error thrown, with what to do about it. */
  error: (message: string, fix?: string) => Error;
  /** What else to do when the download can't be had, added to the fixes. */
  otherwise: string;
  /** Said after "There is no <what> <version> on GitHub Releases" (the release doesn't exist). */
  notReleased?: string;
};

export function defaultDownload(version: string): Download {
  return (url) => fetch(url, { headers: { "User-Agent": `mytvflix/${version}` }, signal: AbortSignal.timeout(10 * 60_000) });
}

export function releasesUrlFrom(url: string | undefined): string {
  return (url ?? process.env.MYTVFLIX_RELEASES_URL ?? GITHUB_RELEASES_URL).replace(/\/+$/, "");
}

/** Whether the file is downloaded already (then using it needs no internet). */
export function isReleaseFileCached(options: Pick<ReleaseFileOptions, "cacheFolder" | "fileName">): boolean {
  return existsSync(join(options.cacheFolder, options.fileName));
}

/** The release file: the one kept from before, or else downloaded and checked now. */
export async function releaseFile(options: ReleaseFileOptions): Promise<string> {
  const cached = join(options.cacheFolder, options.fileName);
  if (existsSync(cached)) return cached;

  const download = options.download ?? defaultDownload(options.version);
  const releaseUrl = `${releasesUrlFrom(options.releasesUrl)}/v${options.version}`;
  const noInternet = `Check this computer's internet connection and try again. ${options.otherwise}`;
  const { what, version, error } = options;

  async function get(url: string): Promise<Response> {
    let response: Response;
    try {
      response = await download(url);
    } catch (cause) {
      throw error(`Couldn't download the ${what} from GitHub (${(cause as Error).message}).`, noInternet);
    }
    if (response.status === 404) {
      throw error(`There is no ${what} ${version} on GitHub Releases${options.notReleased ?? "."}`, options.otherwise);
    }
    if (!response.ok) throw error(`GitHub answered ${response.status} for the ${what} ${version}.`, `Try again in a while. ${options.otherwise}`);
    return response;
  }

  // The SHA-256 the release's SHA256SUMS gives for the file.
  const sums = await (await get(`${releaseUrl}/SHA256SUMS`)).text();
  const expected = sums
    .split("\n")
    .map((line) => /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line))
    .find((match) => match?.[2] === options.fileName)?.[1]
    ?.toLowerCase();
  if (!expected) throw error(`The release ${version} has no ${what} in its SHA256SUMS.`, options.otherwise);

  await mkdir(options.cacheFolder, { recursive: true });
  const part = `${cached}.part`;
  try {
    const response = await get(`${releaseUrl}/${options.fileName}`);
    if (Number(response.headers.get("content-length") ?? 0) > options.maxBytes || !response.body) {
      throw error(`What GitHub sent for the ${what} ${version} isn't a ${what} file.`, options.otherwise);
    }
    const hash = createHash("sha256");
    const handle = await open(part, "w");
    let size = 0;
    try {
      for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
        size += chunk.byteLength;
        if (size > options.maxBytes) break;
        hash.update(chunk);
        await handle.write(chunk);
      }
    } catch (cause) {
      throw error(`The ${what} download stopped: ${(cause as Error).message}.`, noInternet);
    } finally {
      await handle.close();
    }
    if (size > options.maxBytes) throw error(`What GitHub sent for the ${what} ${version} is far too big.`, options.otherwise);
    if (hash.digest("hex") !== expected) {
      throw error(
        `The downloaded ${what} ${version} doesn't match the checksum its release gives (SHA256SUMS), so it was not ${what === "TV App" ? "installed" : "used"}.`,
        "Try again. If it happens again, something between this computer and GitHub is changing the download.",
      );
    }
    await rename(part, cached);
  } finally {
    await rm(part, { force: true });
  }

  const files = await readdir(options.cacheFolder).catch(() => [] as string[]);
  const others = files.filter((name) => options.otherVersions.test(name) && name !== options.fileName);
  await Promise.all(others.map((name) => rm(join(options.cacheFolder, name), { force: true })));
  return cached;
}
