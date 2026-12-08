import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer, type SampleFile } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string; year: number | null };
type Page<T> = { items: T[]; total: number };
type Version = { id: string; path: string; size: number; width: number | null; height: number | null; streamUrl: string };
type MovieDetail = TitleSummary & { kind: "movie"; streamUrl: string; versions: Version[] };
type SeasonDetail = { episodes: { id: string; episode: number; streamUrl: string; versions: Version[] }[] };

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;

async function serverWith(files: (string | SampleFile)[]): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  server = await startTestServer(mediaFolder.path);
  return server;
}

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
});

async function get<T>(baseUrl: string, path: string): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

/** Plays a Movie or Episode and answers which Version's file came back. */
async function play(baseUrl: string, streamUrl: string, versions: Version[]): Promise<string | undefined> {
  const response = await fetch(`${baseUrl}${streamUrl}`);
  expect(response.status, `GET ${streamUrl}`).toBe(200);
  const bytes = (await response.arrayBuffer()).byteLength;
  const served = versions.find((v) => v.streamUrl === response.headers.get("Content-Location"));
  expect(bytes).toBe(served?.size);
  return served?.path;
}

describe("Versions of a Movie", () => {
  it("shows two copies of the same Movie in different folders once, with both as its Versions", async () => {
    const { baseUrl } = await serverWith([
      "Tamil 720p/www.1TamilMV.fr - Black Gold (2026) Tamil HQ HDRip - 720p - x264 - 900MB.mkv",
      "HD/Black.Gold.2026.1080p.WEB-DL.mkv",
      "Coolie (2025).mkv",
    ]);

    const movies = await get<Page<TitleSummary>>(baseUrl, "/v1/movies");

    expect(movies.items.map((m) => [m.title, m.year])).toEqual([
      ["Black Gold", 2026],
      ["Coolie", 2025],
    ]);
    const blackGold = await get<MovieDetail>(baseUrl, `/v1/titles/${movies.items[0]!.id}`);
    expect(blackGold.versions.map((v) => v.path).sort()).toEqual([
      "HD/Black.Gold.2026.1080p.WEB-DL.mkv",
      "Tamil 720p/www.1TamilMV.fr - Black Gold (2026) Tamil HQ HDRip - 720p - x264 - 900MB.mkv",
    ]);
  });

  it("plays the higher-resolution Version of a Movie", async () => {
    const { baseUrl } = await serverWith([
      { path: "A/Black Gold (2026) 720p.mkv", resolution: "320x180" },
      { path: "B/Black Gold (2026) 1080p.mkv", resolution: "640x360" },
    ]);
    const [movie] = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;

    const detail = await get<MovieDetail>(baseUrl, `/v1/titles/${movie!.id}`);

    expect(await play(baseUrl, detail.streamUrl, detail.versions)).toBe("B/Black Gold (2026) 1080p.mkv");
  });

  it("plays the higher-bitrate Version when two Versions have the same resolution", async () => {
    const { baseUrl } = await serverWith([
      { path: "A/Black Gold (2026) small.mkv", resolution: "320x180", bitrate: "50k" },
      { path: "B/Black Gold (2026) large.mkv", resolution: "320x180", bitrate: "800k" },
    ]);
    const [movie] = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;

    const detail = await get<MovieDetail>(baseUrl, `/v1/titles/${movie!.id}`);

    expect(await play(baseUrl, detail.streamUrl, detail.versions)).toBe("B/Black Gold (2026) large.mkv");
  });

  it("lists a Movie's Versions best first, with resolution and size for display", async () => {
    const { baseUrl } = await serverWith([
      { path: "Black Gold (2026) 480p.mkv", resolution: "320x180" },
      { path: "Black Gold (2026) 1080p.mkv", resolution: "640x360" },
      { path: "Black Gold (2026) 720p.mkv", resolution: "480x270" },
    ]);
    const [movie] = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;

    const detail = await get<MovieDetail>(baseUrl, `/v1/titles/${movie!.id}`);

    expect(detail.versions.map((v) => [v.path, v.width, v.height])).toEqual([
      ["Black Gold (2026) 1080p.mkv", 640, 360],
      ["Black Gold (2026) 720p.mkv", 480, 270],
      ["Black Gold (2026) 480p.mkv", 320, 180],
    ]);
    for (const v of detail.versions) expect(v.size).toBeGreaterThan(0);
  });

  it("keeps a Movie's and an Episode's ids when their files are renamed and moved", async () => {
    const { baseUrl } = await serverWith(["Downloads/Black.Gold.2026.720p.mkv", "Downloads/Dark.S01E01.mkv"]);
    const ids = async (url: string) => {
      const [movie] = (await get<Page<TitleSummary>>(url, "/v1/movies")).items;
      const [series] = (await get<Page<TitleSummary>>(url, "/v1/series")).items;
      const [episode] = (await get<SeasonDetail>(url, `/v1/titles/${series!.id}/seasons/1`)).episodes;
      return [movie!.id, series!.id, episode!.id];
    };
    const before = await ids(baseUrl);
    await server!.close();

    // A fresh Library database too: the ids come from the identity rule, not from stored rows.
    await mkdir(join(mediaFolder!.path, "Movies"));
    await rename(join(mediaFolder!.path, "Downloads/Black.Gold.2026.720p.mkv"), join(mediaFolder!.path, "Movies/Black Gold (2026).mkv"));
    await mkdir(join(mediaFolder!.path, "Dark/Season 1"), { recursive: true });
    await rename(join(mediaFolder!.path, "Downloads/Dark.S01E01.mkv"), join(mediaFolder!.path, "Dark/Season 1/E01.mkv"));
    server = await startTestServer(mediaFolder!.path);

    expect(await ids(server.baseUrl)).toEqual(before);
  });

  it("answers 404 when playing a Movie that does not exist", async () => {
    const { baseUrl } = await serverWith([]);

    expect((await fetch(`${baseUrl}/v1/titles/no-such-movie/stream`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/v1/episodes/no-such-episode/stream`)).status).toBe(404);
  });
});

describe("Versions of an Episode", () => {
  it("shows two copies of the same Episode once and plays the higher-resolution one", async () => {
    const { baseUrl } = await serverWith([
      { path: "Breaking Bad/Season 1/Breaking.Bad.S01E01.1080p.mkv", resolution: "640x360" },
      { path: "Downloads/breaking bad s1e1 720p.mkv", resolution: "320x180" },
      { path: "Downloads/Breaking.Bad.S01E02.720p.mkv", resolution: "320x180" },
    ]);
    const series = (await get<Page<TitleSummary>>(baseUrl, "/v1/series")).items;
    expect(series.map((s) => s.title)).toEqual(["Breaking Bad"]);

    const season = await get<SeasonDetail>(baseUrl, `/v1/titles/${series[0]!.id}/seasons/1`);

    expect(season.episodes.map((e) => [e.episode, e.versions.length])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    const pilot = season.episodes[0]!;
    expect(await play(baseUrl, pilot.streamUrl, pilot.versions)).toBe("Breaking Bad/Season 1/Breaking.Bad.S01E01.1080p.mkv");
  });
});
