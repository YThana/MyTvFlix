// Ticket #13: Watch Progress, Resume and Watched. One household, no profiles: Watch Progress
// belongs to the Movie or Episode, never to a file.
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeCatalogue, movieMatch } from "./fake-catalogue.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type Progress = { positionSeconds: number; durationSeconds: number } | null;
type WatchState = { watched: boolean; progress: Progress };
type TitleSummary = { id: string; kind: "movie" | "series"; title: string; watched: boolean };
type Page<T> = { items: T[] };
type MovieDetail = TitleSummary & WatchState & { versions: { path: string }[] };
type Episode = WatchState & { id: string; season: number; episode: number; versions: { path: string }[] };
type SeasonDetail = { episodes: Episode[] };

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

function report(path: string, body: unknown): Promise<Response> {
  return fetch(`${server!.baseUrl}${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const movieNamed = async (title: string) =>
  (await get<Page<TitleSummary>>("/v1/movies")).items.find((m) => m.title === title)!;

describe("Watch Progress", () => {
  it("is saved for a Movie and returned on its page", async () => {
    await serverWith(["Black Gold (2026).mkv"]);
    const blackGold = await movieNamed("Black Gold");
    expect(await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).toMatchObject({ watched: false, progress: null });

    const response = await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 1800, durationSeconds: 7200 });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ watched: false, progress: { positionSeconds: 1800, durationSeconds: 7200 } });
    expect(await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).toMatchObject({
      watched: false,
      progress: { positionSeconds: 1800, durationSeconds: 7200 },
    });
  });

  it("at 90% of the duration the Movie becomes Watched and its Watch Progress is cleared", async () => {
    await serverWith(["Black Gold (2026).mkv"]);
    const blackGold = await movieNamed("Black Gold");
    await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 6000, durationSeconds: 7200 });

    // 6479 s is just under 90% of 7200 s; 6480 s is exactly 90%.
    const under = await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 6479, durationSeconds: 7200 });
    expect(await under.json()).toEqual({ watched: false, progress: { positionSeconds: 6479, durationSeconds: 7200 } });
    const at = await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 6480, durationSeconds: 7200 });
    expect(await at.json()).toEqual({ watched: true, progress: null });

    expect(await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).toMatchObject({ watched: true, progress: null });
    expect(await movieNamed("Black Gold")).toMatchObject({ watched: true });
  });

  it("a Watched Movie played again keeps Watched and gets new Watch Progress", async () => {
    await serverWith(["Black Gold (2026).mkv"]);
    const blackGold = await movieNamed("Black Gold");
    await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 7100, durationSeconds: 7200 });

    await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 600, durationSeconds: 7200 });

    expect(await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).toMatchObject({
      watched: true,
      progress: { positionSeconds: 600, durationSeconds: 7200 },
    });
  });

  it("is saved for an Episode and shown in its Season's Episode list; a Series is Watched once every Episode is", async () => {
    await serverWith(["Dark/S01E01.mkv", "Dark/S01E02.mkv"]);
    const [dark] = (await get<Page<TitleSummary>>("/v1/series")).items;
    const [pilot, second] = (await get<SeasonDetail>(`/v1/titles/${dark!.id}/seasons/1`)).episodes;

    await report(`/v1/episodes/${pilot!.id}/progress`, { positionSeconds: 3000, durationSeconds: 3000 });
    await report(`/v1/episodes/${second!.id}/progress`, { positionSeconds: 900, durationSeconds: 3000 });

    const season = await get<SeasonDetail>(`/v1/titles/${dark!.id}/seasons/1`);
    expect(season.episodes.map((e) => [e.episode, e.watched, e.progress])).toEqual([
      [1, true, null],
      [2, false, { positionSeconds: 900, durationSeconds: 3000 }],
    ]);
    expect((await get<Page<TitleSummary>>("/v1/series")).items[0]).toMatchObject({ watched: false });

    await report(`/v1/episodes/${second!.id}/progress`, { positionSeconds: 2950, durationSeconds: 3000 });
    expect((await get<Page<TitleSummary>>("/v1/series")).items[0]).toMatchObject({ watched: true });
  });

  it("without a reported duration, the playing Version's duration is used", async () => {
    await serverWith(["Black Gold (2026).mkv"]); // the sample video is 1 second long
    const blackGold = await movieNamed("Black Gold");

    const response = await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 0.95 });

    expect(await response.json()).toEqual({ watched: true, progress: null });
  });

  it("is refused for an unknown Movie or Episode, or a position that is not in seconds", async () => {
    await serverWith(["Black Gold (2026).mkv"]);
    const blackGold = await movieNamed("Black Gold");

    expect((await report("/v1/titles/nope/progress", { positionSeconds: 10, durationSeconds: 100 })).status).toBe(404);
    expect((await report("/v1/episodes/nope/progress", { positionSeconds: 10, durationSeconds: 100 })).status).toBe(404);
    expect((await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: "ten" })).status).toBe(400);
    expect((await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: -1 })).status).toBe(400);
    expect(await get<MovieDetail>(`/v1/titles/${blackGold.id}`)).toMatchObject({ watched: false, progress: null });
  });
});

describe("Watch Progress belongs to the Movie or Episode, not the file", () => {
  it("is kept when the file is renamed or moved", async () => {
    await serverWith(["Downloads/Black.Gold.2026.1080p.WEB-DL.mkv", "Dark/S01E01.mkv"]);
    const blackGold = await movieNamed("Black Gold");
    const [dark] = (await get<Page<TitleSummary>>("/v1/series")).items;
    const [pilot] = (await get<SeasonDetail>(`/v1/titles/${dark!.id}/seasons/1`)).episodes;
    await report(`/v1/titles/${blackGold.id}/progress`, { positionSeconds: 1800, durationSeconds: 7200 });
    await report(`/v1/episodes/${pilot!.id}/progress`, { positionSeconds: 600, durationSeconds: 3000 });

    await mkdir(join(mediaFolder!.path, "Movies"));
    await rename(
      join(mediaFolder!.path, "Downloads/Black.Gold.2026.1080p.WEB-DL.mkv"),
      join(mediaFolder!.path, "Movies/Black Gold (2026).mkv"),
    );
    await mkdir(join(mediaFolder!.path, "Series"));
    await rename(join(mediaFolder!.path, "Dark"), join(mediaFolder!.path, "Series/Dark"));

    // Wait for the final state: both files at their new paths, each with its Watch Progress.
    await eventually(async () => {
      const movie = await get<MovieDetail>(`/v1/titles/${blackGold.id}`);
      expect(movie.versions.map((v) => v.path)).toEqual(["Movies/Black Gold (2026).mkv"]);
      expect(movie.progress).toEqual({ positionSeconds: 1800, durationSeconds: 7200 });
      const season = await get<SeasonDetail>(`/v1/titles/${dark!.id}/seasons/1`);
      expect(season.episodes.map((e) => [e.id, e.versions.map((v) => v.path), e.progress])).toEqual([
        [pilot!.id, ["Series/Dark/S01E01.mkv"], { positionSeconds: 600, durationSeconds: 3000 }],
      ]);
    });
  }, 20_000);

  it("is kept when the Movie gets its Match (and so a new id)", async () => {
    // Without a TMDB key nothing is matched; setting one matches Black Gold, whose id then comes from the catalogue.
    const catalogue = new FakeCatalogue().addMovie(movieMatch({ catalogueId: "tmdb:movie:1001", title: "Black Gold", year: 2026 }));
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    server = await startTestServer(mediaFolder.path, undefined, { catalogue, tmdbKey: "" });
    const unmatched = await movieNamed("Black Gold");
    await report(`/v1/titles/${unmatched.id}/progress`, { positionSeconds: 1800, durationSeconds: 7200 });

    const saved = await fetch(`${server.settingsUrl}/api/tmdb-key`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "a-tmdb-key" }),
    });
    expect(saved.status).toBe(200);

    await eventually(async () => {
      const matched = await movieNamed("Black Gold");
      expect(matched.id).not.toBe(unmatched.id);
      expect(await get<MovieDetail>(`/v1/titles/${matched.id}`)).toMatchObject({
        progress: { positionSeconds: 1800, durationSeconds: 7200 },
      });
    });
  }, 20_000);
});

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
