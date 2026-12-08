// Ticket #9: the Library updates by itself while the Server runs, and catches up on start.
import { mkdir, mkdtemp, open, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addFile, createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string; year: number | null };
type Page<T> = { items: T[]; total: number };
type Version = { id: string; path: string; size: number; durationSeconds: number | null };
type MovieDetail = TitleSummary & { versions: Version[] };
type SeriesDetail = TitleSummary & { seasons: { number: number; episodeCount: number }[] };
type SeasonDetail = { episodes: { id: string; season: number; episode: number; versions: Version[] }[] };

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
});

async function serverWith(files: string[], options?: { settleMs: number }): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  server = await startTestServer(mediaFolder.path, undefined, options);
  return server;
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${server!.baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

const movies = async () => (await get<Page<TitleSummary>>("/v1/movies")).items;
const series = async () => (await get<Page<TitleSummary>>("/v1/series")).items;
const movieTitles = async () => (await get<Page<TitleSummary>>("/v1/movies")).items.map((m) => m.title);

/** Asks the API every 100 ms until the expectation holds, failing after the timeout. */
async function eventually(expectation: () => Promise<void>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await expectation();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

describe("Library updates by itself while the Server runs", () => {
  it("a video copied into the Media Folder appears in the Library", async () => {
    await serverWith(["Amaran (2024).mkv"]);

    await addFile(mediaFolder!.path, "New Arrivals/Black Gold (2026) 1080p.mkv");

    await eventually(async () => expect(await movieTitles()).toEqual(["Amaran", "Black Gold"]));
  }, 20_000);

  it("a deleted video disappears, and so do a Season and a Series left without Episodes", async () => {
    await serverWith(["Amaran (2024).mkv", "Black Gold (2026).mkv", "Dark/S01E01.mkv", "Dark/S02E01.mkv", "Lost/S01E01.mkv"]);
    const dark = (await series()).find((s) => s.title === "Dark")!;

    await rm(join(mediaFolder!.path, "Black Gold (2026).mkv"));
    await rm(join(mediaFolder!.path, "Dark/S02E01.mkv"));
    await rm(join(mediaFolder!.path, "Lost"), { recursive: true });

    await eventually(async () => {
      expect(await movieTitles()).toEqual(["Amaran"]);
      expect((await series()).map((s) => s.title)).toEqual(["Dark"]);
      expect((await get<SeriesDetail>(`/v1/titles/${dark.id}`)).seasons).toMatchObject([{ number: 1, episodeCount: 1 }]);
    });
    expect((await fetch(`${server!.baseUrl}/v1/titles/${dark.id}/seasons/2`)).status).toBe(404);
  }, 20_000);

  it("a renamed or moved video keeps its Movie or Episode id", async () => {
    await serverWith(["Downloads/Black.Gold.2026.1080p.WEB-DL.mkv", "Dark/S01E01.mkv"]);
    const [blackGold] = await movies();
    const [dark] = await series();
    const [pilot] = (await get<SeasonDetail>(`/v1/titles/${dark!.id}/seasons/1`)).episodes;

    await mkdir(join(mediaFolder!.path, "Movies"));
    await rename(
      join(mediaFolder!.path, "Downloads/Black.Gold.2026.1080p.WEB-DL.mkv"),
      join(mediaFolder!.path, "Movies/Black Gold (2026).mkv"),
    );
    await mkdir(join(mediaFolder!.path, "Series"));
    await rename(join(mediaFolder!.path, "Dark"), join(mediaFolder!.path, "Series/Dark"));

    await eventually(async () => {
      const movie = await get<MovieDetail>(`/v1/titles/${blackGold!.id}`);
      expect(movie.versions.map((v) => v.path)).toEqual(["Movies/Black Gold (2026).mkv"]);
      const season = await get<SeasonDetail>(`/v1/titles/${dark!.id}/seasons/1`);
      expect(season.episodes.map((e) => [e.id, e.versions.map((v) => v.path)])).toEqual([
        [pilot!.id, ["Series/Dark/S01E01.mkv"]],
      ]);
    });
    expect(await movies()).toEqual([blackGold]);
    expect(await series()).toEqual([dark]);
  }, 20_000);

  it("a large copy in progress is only picked up once it has finished", async () => {
    // Writes come every 20 ms; the Library waits for files to stay unchanged for 500 ms.
    await serverWith(["Amaran (2024).mkv"], { settleMs: 500 });
    const staging = await createMediaFolder(["Black Gold (2026).mkv"]);
    const video = await readFile(join(staging.path, "Black Gold (2026).mkv"));
    await staging.remove();

    // Copy slowly: a few bytes every 20 ms, for longer than a finished change takes to show up.
    const copy = await open(join(mediaFolder!.path, "Black Gold (2026).mkv"), "w");
    const chunk = Math.ceil(video.length / 50);
    for (let offset = 0; offset < video.length; offset += chunk) {
      await copy.write(video.subarray(offset, offset + chunk));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await movieTitles()).toEqual(["Amaran"]);
    }
    await copy.close();

    await eventually(async () => expect(await movieTitles()).toEqual(["Amaran", "Black Gold"]));
    const blackGold = (await movies()).find((m) => m.title === "Black Gold")!;
    const [version] = (await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).versions;
    expect(version!.size).toBe(video.length);
    expect(version!.durationSeconds).toBeCloseTo(1, 0);
  }, 20_000);
});

/** A sample video big enough (over 128 KiB) for a copy of it to be "in progress" for a while. */
async function bigVideo(): Promise<Buffer> {
  const staging = await createMediaFolder([{ path: "Black Gold (2026).mkv", resolution: "1920x1080", bitrate: "8M" }]);
  const video = await readFile(join(staging.path, "Black Gold (2026).mkv"));
  await staging.remove();
  expect(video.length).toBeGreaterThan(128 * 1024);
  return video;
}

/**
 * Copies like Windows Explorer: the file gets its full size up front (filled with zeros),
 * and its modification time stays the same while the data is written into it. So neither its
 * size nor its modification time shows that the copy is still going on.
 * `finish` writes the last 64 KiB in one go (Explorer writes in blocks of a megabyte or more) and closes the file.
 */
async function startExplorerCopy(target: string, video: Buffer) {
  const copy = await open(target, "w");
  await copy.truncate(video.length);
  const { atime, mtime } = await copy.stat();
  const head = video.length - 64 * 1024;
  let written = 0;
  const writeChunk = async (length: number) => {
    await copy.write(video.subarray(written, written + length), 0, length, written);
    written += length;
    await copy.utimes(atime, mtime);
  };
  return {
    /** Writes all but the last 64 KiB. */
    async writeHead() {
      await writeChunk(head);
    },
    async finish() {
      await writeChunk(video.length - written);
      await copy.close();
    },
  };
}

describe("A copy in Windows Explorer (#19)", () => {
  it("is only picked up once finished, although the file has its full size from the start", async () => {
    // Files must stay unchanged for 300 ms. The copy stalls for 1.5 s (a slow USB drive or
    // Wi-Fi), and on Windows a stalled copy into a reserved file sends no change events.
    const video = await bigVideo();
    await serverWith(["Amaran (2024).mkv"], { settleMs: 300 });

    const copy = await startExplorerCopy(join(mediaFolder!.path, "Black Gold (2026).mkv"), video);
    await copy.writeHead();
    for (const stalledUntil = Date.now() + 1_500; Date.now() < stalledUntil; ) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await movieTitles()).toEqual(["Amaran"]);
    }
    await copy.finish();

    await eventually(async () => expect(await movieTitles()).toEqual(["Amaran", "Black Gold"]));
    const blackGold = (await movies()).find((m) => m.title === "Black Gold")!;
    const [version] = (await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).versions;
    expect(version!.size).toBe(video.length);
    expect(version!.durationSeconds).toBeCloseTo(1, 0);
  }, 30_000);

  it("is not picked up by the start-up scan while still going on, and appears when it finishes", async () => {
    const video = await bigVideo();
    mediaFolder = await createMediaFolder(["Amaran (2024).mkv"]);
    const copy = await startExplorerCopy(join(mediaFolder.path, "Black Gold (2026).mkv"), video);
    await copy.writeHead();

    server = await startTestServer(mediaFolder.path, undefined, { settleMs: 300 });
    expect(await movieTitles()).toEqual(["Amaran"]);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await movieTitles()).toEqual(["Amaran"]);

    await copy.finish();
    await eventually(async () => expect(await movieTitles()).toEqual(["Amaran", "Black Gold"]));
    const blackGold = (await movies()).find((m) => m.title === "Black Gold")!;
    expect((await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).versions[0]!.durationSeconds).toBeCloseTo(1, 0);
  }, 30_000);
});

describe("Startup rescan", () => {
  it("picks up videos added, deleted and renamed while the Server was stopped", async () => {
    // The same Library database across the restart, so the rescan has to reconcile it.
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    mediaFolder = await createMediaFolder(["Amaran (2024).mkv", "Black Gold (2026).mkv", "Dark/S01E01.mkv"]);
    server = await startTestServer(mediaFolder.path, dataFolder);
    const amaran = (await movies()).find((m) => m.title === "Amaran")!;
    const [dark] = await series();
    await server.close();

    await rm(join(mediaFolder!.path, "Black Gold (2026).mkv"));
    await rename(join(mediaFolder!.path, "Amaran (2024).mkv"), join(mediaFolder!.path, "Amaran.2024.Tamil.1080p.mkv"));
    await addFile(mediaFolder!.path, "Coolie (2025).mp4");
    await addFile(mediaFolder!.path, "Dark/S01E02.mkv");
    server = await startTestServer(mediaFolder!.path, dataFolder);

    expect((await movies()).map((m) => [m.title, m.id === amaran.id])).toEqual([
      ["Amaran", true],
      ["Coolie", false],
    ]);
    expect(await series()).toEqual([dark]);
    const season = await get<SeasonDetail>(`/v1/titles/${dark!.id}/seasons/1`);
    expect(season.episodes.map((e) => e.episode)).toEqual([1, 2]);
    await rm(dataFolder, { recursive: true, force: true });
  });
});
