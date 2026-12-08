import { rm } from "node:fs/promises";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string; year: number | null };
type Page<T> = { items: T[]; offset: number; limit: number; total: number };
type Version = {
  id: string;
  fileName: string;
  path: string;
  size: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  audioTracks: { language: string | null; codec: string; channels: number | null }[];
  streamUrl: string;
};
type MovieDetail = TitleSummary & { kind: "movie"; versions: Version[] };
type SeriesDetail = TitleSummary & { kind: "series"; seasons: { number: number; episodeCount: number }[] };
type SeasonDetail = {
  seriesId: string;
  number: number;
  episodes: { id: string; season: number; episode: number; versions: Version[] }[];
};

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;

async function serverWith(files: string[]): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  server = await startTestServer(mediaFolder.path);
  return server;
}

async function closeServer() {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
}

async function get<T>(baseUrl: string, path: string): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

describe("Browsing Movies", () => {
  afterEach(closeServer);

  it("shows a messy torrent-style file as a Movie with a clean title and year", async () => {
    const { baseUrl } = await serverWith([
      "www.1TamilMV.fr - Black Gold (2026) Tamil HQ HDRip - 1080p - HEVC - x265 - (DD+5.1 - 192Kbps & AAC) - 1.5GB - ESub.mkv",
    ]);

    const movies = await get<Page<TitleSummary>>(baseUrl, "/v1/movies");

    expect(movies.items).toMatchObject([{ id: expect.any(String), kind: "movie", title: "Black Gold", year: 2026 }]);
    expect(movies.total).toBe(1);
  });

  it("lists Movies in title order, ignoring a leading \"The\", one page at a time", async () => {
    const { baseUrl } = await serverWith(["Zodiac (2007).mkv", "The Batman (2022).mkv", "Amaran (2024).mkv", "Coolie (2025).mp4"]);

    const first = await get<Page<TitleSummary>>(baseUrl, "/v1/movies?limit=2");
    const second = await get<Page<TitleSummary>>(baseUrl, "/v1/movies?offset=2&limit=2");

    expect(first).toMatchObject({ offset: 0, limit: 2, total: 4 });
    expect(first.items.map((m) => m.title)).toEqual(["Amaran", "The Batman"]);
    expect(second.items.map((m) => m.title)).toEqual(["Coolie", "Zodiac"]);
  });

  it("refuses a page size that is not a whole number from 1 to 200", async () => {
    const { baseUrl } = await serverWith([]);

    expect((await fetch(`${baseUrl}/v1/movies?limit=0`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/v1/series?limit=500`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/v1/movies?offset=abc`)).status).toBe(400);
  });

  it("leaves non-video files out of the Library", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv", "Black Gold (2026).srt", "poster.jpg", "Dark/S01E01.txt"]);

    const movies = await get<Page<TitleSummary>>(baseUrl, "/v1/movies");
    const series = await get<Page<TitleSummary>>(baseUrl, "/v1/series");

    expect(movies.items.map((m) => m.title)).toEqual(["Black Gold"]);
    expect(series.items).toEqual([]);
  });
});

describe("Title detail", () => {
  afterEach(closeServer);

  it("shows a Movie's Versions with what probing found: duration, resolution and audio tracks", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026) 1080p.mkv"]);
    const [movie] = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;

    const detail = await get<MovieDetail>(baseUrl, `/v1/titles/${movie!.id}`);

    expect(detail).toMatchObject({ id: movie!.id, kind: "movie", title: "Black Gold", year: 2026 });
    expect(detail.versions).toHaveLength(1);
    const version = detail.versions[0]!;
    expect(version).toMatchObject({
      fileName: "Black Gold (2026) 1080p.mkv",
      path: "Black Gold (2026) 1080p.mkv",
      width: 160,
      height: 120,
      audioTracks: [{ language: "tam", codec: "aac", channels: 6 }],
    });
    expect(version.durationSeconds).toBeCloseTo(1, 0);
  });

  it("gives a Version a stream URL that plays the file", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv"]);
    const [movie] = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;
    const [version] = (await get<MovieDetail>(baseUrl, `/v1/titles/${movie!.id}`)).versions;

    const response = await fetch(`${baseUrl}${version!.streamUrl}`, { headers: { Range: "bytes=0-9" } });

    expect(response.status).toBe(206);
    expect((await response.arrayBuffer()).byteLength).toBe(10);
  });

  it("answers 404 for an unknown Title id", async () => {
    const { baseUrl } = await serverWith([]);

    expect((await fetch(`${baseUrl}/v1/titles/no-such-title`)).status).toBe(404);
  });

  it("keeps Title and Episode ids when the Server restarts", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv", "Dark/S01E01.mkv"]);
    const ids = async (url: string) => {
      const [movie] = (await get<Page<TitleSummary>>(url, "/v1/movies")).items;
      const [series] = (await get<Page<TitleSummary>>(url, "/v1/series")).items;
      const [episode] = (await get<SeasonDetail>(url, `/v1/titles/${series!.id}/seasons/1`)).episodes;
      return [movie!.id, series!.id, episode!.id];
    };
    const before = await ids(baseUrl);
    const { dataFolder } = server!;
    await server!.close();

    // Same Media Folder and same database: the startup rescan must not change any id.
    server = await startTestServer(mediaFolder!.path, dataFolder);
    const after = await ids(server.baseUrl);

    expect(after).toEqual(before);
    await rm(dataFolder, { recursive: true, force: true });
  });
});

/** Every Version's path → the Title it was filed under, read through Browse and Title detail. */
async function moviesByPath(baseUrl: string): Promise<Map<string, { title: string; year: number | null }>> {
  const movies = await get<Page<TitleSummary>>(baseUrl, "/v1/movies?limit=200");
  const byPath = new Map<string, { title: string; year: number | null }>();
  for (const movie of movies.items) {
    const detail = await get<MovieDetail>(baseUrl, `/v1/titles/${movie.id}`);
    for (const version of detail.versions) byPath.set(version.path, { title: detail.title, year: detail.year });
  }
  return byPath;
}

// Real-world torrent-style and tidy names. (Ticket #4 will add names from the Windows laptop.)
const MESSY_MOVIE_NAMES: [file: string, title: string, year: number | null][] = [
  ["www.1TamilMV.fr - Black Gold (2026) Tamil HQ HDRip - 1080p - HEVC - x265 - (DD+5.1 - 192Kbps & AAC) - 1.5GB - ESub.mkv", "Black Gold", 2026],
  ["www.1TamilMV.ws - Kadavul (2025) Tamil TRUE WEB-DL - 720p - AVC - (AAC 2.0) - 1.4GB - ESub.mkv", "Kadavul", 2025],
  ["www.1TamilBlasters.lat - Coolie (2025) Tamil TRUE WEB-DL - 1080p - AVC - UNTOUCHED - (DD+5.1 - 640Kbps & AAC) - 5.7GB - ESub.mkv", "Coolie", 2025],
  ["www.TamilBlasters.xyz - Vettaiyan (2024) [Tamil + Telugu + Hindi] HQ HDRip - 400MB - x264 - AAC - ESub.mp4", "Vettaiyan", 2024],
  ["Ponniyin Selvan Part 2 (2023) Tamil HQ PreDVD - 720p - x264 - AAC - 1.2GB.mkv", "Ponniyin Selvan Part 2", 2023],
  ["Jailer [2023] Tamil 1080p WEB-DL AVC DDP5.1 ESub.mkv", "Jailer", 2023],
  ["Leo_2023_Tamil_HDRip_x264_700MB.avi", "Leo", 2023],
  ["Vikram 1080p HDRip Tamil.m4v", "Vikram", null],
  ["[www.Torrenting.com] - Oppenheimer.2023.1080p.BluRay.x264-GROUP.mkv", "Oppenheimer", 2023],
  ["The.Dark.Knight.2008.2160p.UHD.BluRay.x265.10bit.HDR.DTS-HD.MA.5.1-SWTYBLZ.mkv", "The Dark Knight", 2008],
  ["Blade.Runner.2049.2017.1080p.WEB-DL.DD5.1.H264-FGT.mkv", "Blade Runner 2049", 2017],
  ["1917.2019.720p.BRRip.x264.AAC-ETRG.mp4", "1917", 2019],
  ["Lucy.2014.HC.HDRip.XviD.AC3-EVO.avi", "Lucy", 2014],
  ["Spider-Man Across the Spider-Verse (2023) (1080p BluRay x265 10bit HEVC).mkv", "Spider-Man Across the Spider-Verse", 2023],
  ["Mr. & Mrs. Smith (2005).mp4", "Mr. & Mrs. Smith", 2005],
  ["The English Patient (1996) DVDRip.avi", "The English Patient", 1996],
  ["A True Story 2020.mkv", "A True Story", 2020],
  ["2012.mkv", "2012", null],
  ["Home Video Birthday.mov", "Home Video Birthday", null],
  ["Movies/Amaran (2024) Tamil 4K HEVC.mkv", "Amaran", 2024],
  ["Sample 1920x1080 test.mkv", "Sample", null],
];

describe("File Name Parser: messy real-world names become clean Movie titles", () => {
  let byPath: Map<string, { title: string; year: number | null }>;

  beforeAll(async () => {
    const { baseUrl } = await serverWith(MESSY_MOVIE_NAMES.map(([file]) => file));
    byPath = await moviesByPath(baseUrl);
  });
  afterAll(closeServer);

  it.each(MESSY_MOVIE_NAMES)("%s → %s (%s)", (file, title, year) => {
    expect(byPath.get(file)).toEqual({ title, year });
  });
});

/** Every Version's path → the Series, season and episode it was filed under. */
async function episodesByPath(baseUrl: string) {
  const series = await get<Page<TitleSummary>>(baseUrl, "/v1/series?limit=200");
  const byPath = new Map<string, { series: string; season: number; episode: number }>();
  for (const s of series.items) {
    const detail = await get<SeriesDetail>(baseUrl, `/v1/titles/${s.id}`);
    for (const { number } of detail.seasons) {
      const season = await get<SeasonDetail>(baseUrl, `/v1/titles/${s.id}/seasons/${number}`);
      for (const e of season.episodes) {
        for (const v of e.versions) byPath.set(v.path, { series: detail.title, season: e.season, episode: e.episode });
      }
    }
  }
  return byPath;
}

const EPISODE_NAMES: [file: string, series: string, season: number, episode: number][] = [
  ["Breaking.Bad.S01E02.720p.BluRay.x264.mkv", "Breaking Bad", 1, 2],
  ["The Office s3e7.mkv", "The Office", 3, 7],
  ["Seinfeld 2x05 The Apartment.mp4", "Seinfeld", 2, 5],
  ["www.1TamilMV.fr - Heart Beat (2024) S01E04 Tamil HQ HDRip - 1080p - x264 - AAC - 400MB - ESub.mkv", "Heart Beat", 1, 4],
  ["Stranger.Things.S04.1080p/Stranger.Things.S04E01.Chapter.One.mkv", "Stranger Things", 4, 1],
  ["Dark/S02E05.mkv", "Dark", 2, 5],
  ["Kana Kaanum Kaalangal/Season 1/E01.mkv", "Kana Kaanum Kaalangal", 1, 1],
  ["Kana Kaanum Kaalangal/Season 2/Episode 3.mkv", "Kana Kaanum Kaalangal", 2, 3],
  ["Friends/Season 01/01 - The One Where Monica Gets a Roommate.mkv", "Friends", 1, 1],
  ["Vadhandhi/S1/Vadhandhi S01 EP02 Tamil 1080p.mkv", "Vadhandhi", 1, 2],
];

describe("File Name Parser: episode codes and Season folders become Episodes of a Series", () => {
  let byPath: Map<string, { series: string; season: number; episode: number }>;
  let movies: Page<TitleSummary>;

  beforeAll(async () => {
    const { baseUrl } = await serverWith(EPISODE_NAMES.map(([file]) => file));
    byPath = await episodesByPath(baseUrl);
    movies = await get<Page<TitleSummary>>(baseUrl, "/v1/movies");
  });
  afterAll(closeServer);

  it.each(EPISODE_NAMES)("%s → %s season %i episode %i", (file, series, season, episode) => {
    expect(byPath.get(file)).toEqual({ series, season, episode });
  });

  it("does not list Episodes as Movies", () => {
    expect(movies.items).toEqual([]);
  });
});

describe("Grouping Episodes into Series and Seasons", () => {
  afterEach(closeServer);

  it("joins Episodes from different folders with the same series title into one Series", async () => {
    const { baseUrl } = await serverWith([
      "Breaking Bad/Season 1/Breaking.Bad.S01E01.Pilot.mkv",
      "Downloads/breaking bad s1e3.mkv",
      "Breaking.Bad.S02E01.720p.mkv",
      "Other Show/Season 1/E01.mkv",
    ]);

    const series = await get<Page<TitleSummary>>(baseUrl, "/v1/series");

    expect(series.items.map((s) => s.title)).toEqual(["Breaking Bad", "Other Show"]);
    const breakingBad = await get<SeriesDetail>(baseUrl, `/v1/titles/${series.items[0]!.id}`);
    expect(breakingBad).toMatchObject({ kind: "series", title: "Breaking Bad" });
    expect(breakingBad.seasons).toMatchObject([
      { number: 1, episodeCount: 2 },
      { number: 2, episodeCount: 1 },
    ]);
    const seasonOne = await get<SeasonDetail>(baseUrl, `/v1/titles/${breakingBad.id}/seasons/1`);
    expect(seasonOne.episodes.map((e) => [e.episode, e.versions.map((v) => v.path)])).toEqual([
      [1, ["Breaking Bad/Season 1/Breaking.Bad.S01E01.Pilot.mkv"]],
      [3, ["Downloads/breaking bad s1e3.mkv"]],
    ]);
  });

  it("answers 404 for a Season the Series does not have", async () => {
    const { baseUrl } = await serverWith(["Dark/S01E01.mkv"]);
    const [dark] = (await get<Page<TitleSummary>>(baseUrl, "/v1/series")).items;

    expect((await fetch(`${baseUrl}/v1/titles/${dark!.id}/seasons/7`)).status).toBe(404);
  });
});
