// Ticket #14: Continue Watching (the first row of Home) and the next Episode the TV App plays when one ends.
import { afterEach, describe, expect, it } from "vitest";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type Progress = { positionSeconds: number; durationSeconds: number } | null;
type TitleSummary = { id: string; kind: "movie" | "series"; title: string; watched: boolean };
type Page<T> = { items: T[] };
type Episode = { id: string; season: number; episode: number; streamUrl: string; watched: boolean; progress: Progress };
type SeasonDetail = { episodes: Episode[] };
type ContinueWatchingItem = TitleSummary & { progress: Progress; episode: Episode | null };
type HomeRow = { id: string; title: string; items: unknown[] };
type Home = { rows: HomeRow[] };

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
});

async function serverWith(files: string[]): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  server = await startTestServer(mediaFolder.path);
  return server;
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${server!.baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

async function report(path: string, positionSeconds: number, durationSeconds = 3000): Promise<void> {
  const response = await fetch(`${server!.baseUrl}${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ positionSeconds, durationSeconds }),
  });
  expect(response.status, `PUT ${path}`).toBe(200);
}

const movieNamed = async (title: string) =>
  (await get<Page<TitleSummary>>("/v1/movies")).items.find((m) => m.title === title)!;

/** The Series' Episodes in Season and Episode order, keyed "S01E02". */
async function episodesOf(seriesTitle: string): Promise<Record<string, Episode>> {
  const series = (await get<Page<TitleSummary>>("/v1/series")).items.find((s) => s.title === seriesTitle)!;
  const detail = await get<{ seasons: { number: number }[] }>(`/v1/titles/${series.id}`);
  const result: Record<string, Episode> = {};
  for (const { number } of detail.seasons) {
    for (const e of (await get<SeasonDetail>(`/v1/titles/${series.id}/seasons/${number}`)).episodes) {
      result[`S${pad(e.season)}E${pad(e.episode)}`] = e;
    }
  }
  return result;
}

const pad = (n: number) => String(n).padStart(2, "0");

async function continueWatching(): Promise<ContinueWatchingItem[] | undefined> {
  const home = await get<Home>("/v1/home");
  const row = home.rows.find((r) => r.id === "continue-watching");
  if (row) expect(home.rows[0], "Continue Watching is the first row").toBe(row);
  return row?.items as ContinueWatchingItem[] | undefined;
}

/** "Black Gold" for a Movie, "Dark S01E02" for an Episode, with its Watch Progress position (or null). */
const described = (items: ContinueWatchingItem[] | undefined) =>
  items?.map((i) => [
    i.episode ? `${i.title} S${pad(i.episode.season)}E${pad(i.episode.episode)}` : i.title,
    i.progress?.positionSeconds ?? null,
  ]);

describe("Continue Watching", () => {
  it("is not on Home while nothing has Watch Progress", async () => {
    await serverWith(["Black Gold (2026).mkv", "Dark/S01E01.mkv"]);

    expect(await continueWatching()).toBeUndefined();
  });

  it("is the first row of Home: unfinished Movies and Episodes, most recent first", async () => {
    await serverWith(["Black Gold (2026).mkv", "Amaran (2024).mkv", "Coolie (2025).mkv", "Dark/S01E01.mkv", "Dark/S01E02.mkv"]);
    const dark = await episodesOf("Dark");

    await report(`/v1/titles/${(await movieNamed("Amaran")).id}/progress`, 600, 7200);
    await report(`/v1/episodes/${dark.S01E02!.id}/progress`, 300);
    await report(`/v1/titles/${(await movieNamed("Black Gold")).id}/progress`, 1800, 7200);
    await report(`/v1/titles/${(await movieNamed("Coolie")).id}/progress`, 7000, 7200); // Watched: not unfinished

    expect(described(await continueWatching())).toEqual([
      ["Black Gold", 1800],
      ["Dark S01E02", 300],
      ["Amaran", 600],
    ]);
    // Coming back to one moves it to the front.
    await report(`/v1/titles/${(await movieNamed("Amaran")).id}/progress`, 900, 7200);
    expect(described(await continueWatching())?.[0]).toEqual(["Amaran", 900]);
  });

  it("gives what the TV App needs to resume: the Movie, or the Episode with its stream and Series", async () => {
    await serverWith(["Black Gold (2026).mkv", "Dark/S01E01.mkv"]);
    const blackGold = await movieNamed("Black Gold");
    const dark = await episodesOf("Dark");
    await report(`/v1/titles/${blackGold.id}/progress`, 1800, 7200);
    await report(`/v1/episodes/${dark.S01E01!.id}/progress`, 300);

    const [episodeItem, movieItem] = (await continueWatching())!;

    expect(movieItem).toMatchObject({
      id: blackGold.id,
      kind: "movie",
      title: "Black Gold",
      progress: { positionSeconds: 1800, durationSeconds: 7200 },
      episode: null,
    });
    expect(episodeItem).toMatchObject({
      kind: "series",
      title: "Dark",
      progress: { positionSeconds: 300, durationSeconds: 3000 },
      episode: {
        id: dark.S01E01!.id,
        season: 1,
        episode: 1,
        streamUrl: dark.S01E01!.streamUrl,
        progress: { positionSeconds: 300, durationSeconds: 3000 },
      },
    });
  });

  it("after an Episode becomes Watched, shows the next unwatched Episode of its Series", async () => {
    await serverWith(["Dark/S01E01.mkv", "Dark/S01E02.mkv", "Dark/S01E03.mkv", "Dark/S01E04.mkv"]);
    const dark = await episodesOf("Dark");
    await report(`/v1/episodes/${dark.S01E03!.id}/progress`, 2990); // Watched earlier, out of order

    await report(`/v1/episodes/${dark.S01E01!.id}/progress`, 1500);
    expect(described(await continueWatching())).toEqual([["Dark S01E01", 1500]]);

    await report(`/v1/episodes/${dark.S01E01!.id}/progress`, 2990);
    expect(described(await continueWatching())).toEqual([["Dark S01E02", null]]);

    await report(`/v1/episodes/${dark.S01E02!.id}/progress`, 2990);
    expect(described(await continueWatching()), "S01E03 is already Watched").toEqual([["Dark S01E04", null]]);
  });

  it("the next Episode after the last one of a Season is the first of the next Season; after the last Season, none", async () => {
    await serverWith(["Dark/Season 1/S01E01.mkv", "Dark/Season 1/S01E02.mkv", "Dark/Season 2/S02E01.mkv"]);
    const dark = await episodesOf("Dark");

    await report(`/v1/episodes/${dark.S01E02!.id}/progress`, 2990);
    expect(described(await continueWatching())).toEqual([["Dark S02E01", null]]);

    await report(`/v1/episodes/${dark.S02E01!.id}/progress`, 2990);
    expect(await continueWatching()).toBeUndefined();
  });

  it("shows unfinished Movies and Episodes first, then next Episodes by when the one before became Watched", async () => {
    await serverWith([
      "Black Gold (2026).mkv",
      "Amaran (2024).mkv",
      "Dark/S01E01.mkv",
      "Dark/S01E02.mkv",
      "Lost/S01E01.mkv",
      "Lost/S01E02.mkv",
      "Vikings/S01E01.mkv",
      "Vikings/S01E02.mkv",
      "Vikings/S01E03.mkv",
    ]);
    const [dark, lost, vikings] = [await episodesOf("Dark"), await episodesOf("Lost"), await episodesOf("Vikings")];
    await report(`/v1/episodes/${lost.S01E01!.id}/progress`, 2990);
    await report(`/v1/titles/${(await movieNamed("Amaran")).id}/progress`, 600, 7200);
    await report(`/v1/episodes/${dark.S01E01!.id}/progress`, 2990);
    await report(`/v1/titles/${(await movieNamed("Black Gold")).id}/progress`, 1800, 7200);
    await report(`/v1/episodes/${vikings.S01E01!.id}/progress`, 1000);
    await report(`/v1/episodes/${vikings.S01E02!.id}/progress`, 2990); // Watched after S01E01 was left unfinished

    expect(described(await continueWatching())).toEqual([
      ["Vikings S01E01", 1000], // an unfinished Episode beats its Series' next Episode (S01E03)
      ["Black Gold", 1800],
      ["Amaran", 600],
      ["Dark S01E02", null],
      ["Lost S01E02", null],
    ]);
  });

  it("shows one Episode per Series, even with several unfinished", async () => {
    await serverWith(["Dark/S01E01.mkv", "Dark/S01E02.mkv", "Dark/S01E03.mkv", "Dark/S01E04.mkv"]);
    const dark = await episodesOf("Dark");
    await report(`/v1/episodes/${dark.S01E02!.id}/progress`, 500);
    await report(`/v1/episodes/${dark.S01E01!.id}/progress`, 2990);
    await report(`/v1/episodes/${dark.S01E03!.id}/progress`, 1000);

    expect(described(await continueWatching())).toEqual([["Dark S01E03", 1000]]);

    // Watching the last Episode leaves no next one: the unfinished ones are still there to finish.
    await report(`/v1/episodes/${dark.S01E04!.id}/progress`, 2990);
    expect(described(await continueWatching())).toEqual([["Dark S01E03", 1000]]);
  });
});

describe("Next Episode", () => {
  it("follows Season and Episode order across Seasons, and there is none after the last Episode of the last Season", async () => {
    await serverWith(["Dark/Season 1/S01E01.mkv", "Dark/Season 1/S01E02.mkv", "Dark/Season 2/S02E01.mkv"]);
    const dark = await episodesOf("Dark");
    const next = async (e: Episode) => (await get<{ next: Episode | null }>(`/v1/episodes/${e.id}/next`)).next;

    expect(await next(dark.S01E01!)).toMatchObject({ id: dark.S01E02!.id, season: 1, episode: 2, streamUrl: dark.S01E02!.streamUrl });
    expect(await next(dark.S01E02!)).toMatchObject({ id: dark.S02E01!.id, season: 2, episode: 1 });
    expect(await next(dark.S02E01!)).toBeNull();

    expect((await fetch(`${server!.baseUrl}/v1/episodes/nope/next`)).status).toBe(404);
  });
});
