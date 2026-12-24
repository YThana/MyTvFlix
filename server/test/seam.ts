// Test seam 1: the real Server, started in-process on a random port,
// pointed at a temporary Media Folder of tiny generated sample videos.
// Tests talk to it through the HTTP API only.
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import type { Catalogue } from "../src/catalogue.js";
import type { LogBuffer } from "../src/log-buffer.js";
import type { StartAtLogin } from "../src/settings-page.js";
import { startServer, type ServerOptions } from "../src/server.js";
import { FakeCatalogue } from "./fake-catalogue.js";

const run = promisify(execFile);

export type MediaFolder = { path: string; remove: () => Promise<void> };

/**
 * A sample video with a chosen picture size (e.g. "1280x720"), video bitrate (e.g. "400k") and/or
 * audio track languages (e.g. ["tam", "eng"]; Tamil unless said otherwise, "und" for one that doesn't say).
 */
export type SampleFile = { path: string; resolution?: string; bitrate?: string; audio?: string[] };

/** Creates a temporary Media Folder. Video files are generated with the bundled ffmpeg; anything else is written as plain text. */
export async function createMediaFolder(files: (string | SampleFile)[]): Promise<MediaFolder> {
  const path = await mkdtemp(join(tmpdir(), "mytvflix-media-"));
  for (const file of files) await addFile(path, file);
  return { path, remove: () => rm(path, { recursive: true, force: true }) };
}

/** Adds one file to a Media Folder: a tiny real video for video extensions, plain text otherwise. */
export async function addFile(mediaFolder: string, entry: string | SampleFile): Promise<void> {
  const { path: file, ...look } = typeof entry === "string" ? { path: entry } : entry;
  const target = join(mediaFolder, file);
  await mkdir(dirname(target), { recursive: true });
  if (/\.(mkv|mp4|avi|m4v|mov)$/i.test(file)) {
    await copyFile(await sampleVideo(extname(file).toLowerCase(), look), target);
  } else {
    await writeFile(target, `not a video: ${file}\n`);
  }
}

// One sample per container format, generated once per test file and copied for every video.
const samples = new Map<string, Promise<string>>();
let sampleDir: Promise<string> | undefined;

function sampleVideo(extension: string, look: Omit<SampleFile, "path">): Promise<string> {
  const resolution = look.resolution ?? "160x120";
  const audio = look.audio ?? ["tam"];
  const name = `sample-${resolution}-${look.bitrate ?? "default"}-${audio.join("-")}${extension}`;
  let sample = samples.get(name);
  if (!sample) {
    sampleDir ??= mkdtemp(join(tmpdir(), "mytvflix-samples-"));
    sample = sampleDir.then(async (dir) => {
      const target = join(dir, name);
      await generateSampleVideo(target, resolution, look.bitrate, audio);
      return target;
    });
    samples.set(name, sample);
  }
  return sample;
}

/** A 1-second video (160x120 unless asked otherwise) with a 5.1 AAC audio track in each language. */
async function generateSampleVideo(target: string, resolution: string, bitrate: string | undefined, audio: string[]): Promise<void> {
  if (!ffmpegPath) throw new Error("ffmpeg-static has no binary for this platform");
  const format = /\.m4v$/i.test(target) ? ["-f", "mp4"] : [];
  const videoBitrate = bitrate ? ["-b:v", bitrate, "-maxrate", bitrate, "-bufsize", bitrate] : [];
  await run(ffmpegPath as unknown as string, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `testsrc=duration=1:size=${resolution}:rate=10`,
    "-f", "lavfi", "-i", "sine=duration=1",
    "-c:v", "mpeg4", ...videoBitrate, "-c:a", "aac", "-ac", "6",
    "-map", "0:v", ...audio.flatMap((language, i) => ["-map", "1:a", `-metadata:s:a:${i}`, `language=${language}`]),
    ...format, target,
  ]);
}

export type RunningServer = {
  /** Base URL of the HTTP API the TV App uses. */
  baseUrl: string;
  /** Base URL of the settings page (localhost only). */
  settingsUrl: string;
  dataFolder: string;
  close: () => Promise<void>;
};

/**
 * Starts the real Server on random ports (API and settings page), with the given Media
 * Folder(s) as start-up settings, and waits for its first Library scan. Pass a data folder
 * to reuse a Library database (e.g. across a restart); otherwise a fresh temporary one is
 * used and removed on close.
 * `settleMs` is how long changed files must stay unchanged before the Library picks them up.
 * Pass a (fake) `catalogue` to have Titles matched: it stands in for TMDB whatever the key.
 * A start-up `tmdbKey` is given with it unless `tmdbKey: ""` says to start without one.
 * Without a catalogue, setting a key matches nothing (and never goes online).
 * `host` and `settingsHost` choose the interfaces the API and the settings page listen on.
 * `remoteAddress` makes the API see every request as coming from that address (e.g. a device
 * outside the home network), since tests can only connect from this computer.
 * `onQuit` is what `POST /api/quit` on the settings page does (the `mytvflix stop` command).
 * `log` is the recent log the dashboard shows; `autostart` is start at login, behind its switch.
 * `keepAwake` keeps the computer awake while streaming, with a (fake) lock; `keepAwakeSetting` is --[no-]keep-awake.
 * `clock` is what pairing requests expire by (Only approved TVs).
 * `updates` checks for a newer MyTvFlix (with a fake latest release) and updates the Server.
 */
export async function startTestServer(
  mediaFolder: string | string[],
  dataFolder?: string,
  {
    settleMs = 100,
    catalogue,
    tmdbKey,
    host = "127.0.0.1",
    settingsHost,
    remoteAddress,
    onQuit,
    log,
    autostart,
    keepAwake,
    keepAwakeSetting,
    doctor,
    tvInstall,
    tvAppRelease,
    clock,
    updates,
  }: {
    settleMs?: number;
    catalogue?: Catalogue;
    tmdbKey?: string;
    host?: string;
    settingsHost?: string;
    remoteAddress?: () => string;
    onQuit?: () => void;
    log?: LogBuffer;
    autostart?: StartAtLogin;
    keepAwake?: ServerOptions["keepAwake"];
    keepAwakeSetting?: boolean;
    doctor?: ServerOptions["doctor"];
    tvInstall?: ServerOptions["tvInstall"];
    tvAppRelease?: ServerOptions["tvAppRelease"];
    clock?: ServerOptions["clock"];
    updates?: ServerOptions["updates"];
  } = {},
): Promise<RunningServer> {
  const ownsDataFolder = dataFolder === undefined;
  const data = dataFolder ?? (await mkdtemp(join(tmpdir(), "mytvflix-data-")));
  // Library updates settle quickly in tests, so a change shows up in well under a second by default.
  const server = await startServer({
    mediaFolders: typeof mediaFolder === "string" ? [mediaFolder] : mediaFolder,
    dataFolder: data,
    host,
    port: 0,
    settingsHost,
    settingsPort: 0,
    libraryUpdates: { settleMs },
    tmdbKey: tmdbKey ?? (catalogue ? "fake-tmdb-key" : undefined),
    catalogueFor: () => catalogue ?? new FakeCatalogue(),
    remoteAddressOf: remoteAddress,
    onQuit,
    log,
    autostart,
    keepAwake,
    keepAwakeSetting,
    doctor,
    tvInstall,
    tvAppRelease,
    clock,
    updates,
  });
  await server.libraryReady;
  return {
    baseUrl: server.url,
    settingsUrl: server.settingsUrl,
    dataFolder: data,
    close: async () => {
      await server.close();
      if (ownsDataFolder) await rm(data, { recursive: true, force: true });
    },
  };
}
