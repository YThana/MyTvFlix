// A Media Folder that can't be read (e.g. its drive is unplugged): its Titles, Seasons and
// Episodes are hidden everywhere until it can be read again; their Matches and Watch
// Progress are kept, so everything comes back as it was.
import { rename } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { FakeCatalogue, movieMatch } from "./fake-catalogue.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string };
type Page = { items: TitleSummary[]; total: number };
type Progress = { positionSeconds: number; durationSeconds: number } | null;
type Home = { rows: { id: string; items: TitleSummary[] }[] };

let folders: MediaFolder[] = [];
let server: RunningServer | undefined;

afterEach(async () => {
  await server?.close();
  for (const folder of folders) {
    await rename(`${folder.path}-unplugged`, folder.path).catch(() => {});
    await folder.remove();
  }
  server = undefined;
  folders = [];
});

async function mediaFolder(files: string[]): Promise<MediaFolder> {
  const folder = await createMediaFolder(files);
  folders.push(folder);
  return folder;
}

/** The Media Folder's drive is unplugged: its path is gone (moved aside, to put back later). */
async function unplug(folder: MediaFolder): Promise<void> {
  await rename(folder.path, `${folder.path}-unplugged`);
}

async function plugBackIn(folder: MediaFolder): Promise<void> {
  await rename(`${folder.path}-unplugged`, folder.path);
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${server!.baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

async function status(path: string): Promise<number> {
  return (await fetch(`${server!.baseUrl}${path}`)).status;
}

async function put(path: string, body: unknown): Promise<void> {
  const response = await fetch(`${server!.baseUrl}${path}`, { method: "PUT", body: JSON.stringify(body) });
  expect(response.status, `PUT ${path}`).toBe(200);
}

const titles = async (path: string) => (await get<Page>(path)).items.map((t) => t.title);
const homeTitles = async () =>
  Object.fromEntries((await get<Home>("/v1/home")).rows.map((row) => [row.id, row.items.map((t) => t.title)]));

/** Asks the API every 100 ms until the expectation holds, failing after the timeout. */
async function eventually(expectation: () => Promise<void>, timeoutMs = 15_000): Promise<void> {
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

describe("A Media Folder that can't be read", () => {
  it("hides its Titles everywhere, and brings them back with their Matches and Watch Progress", async () => {
    const catalogue = new FakeCatalogue().addMovie(
      movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024, description: "A soldier's story.", genres: ["War"] }),
    );
    const drive = await mediaFolder(["Amaran (2024).mkv", "Dark/S01E01.mkv", "Dark/S01E02.mkv", "Black Gold (2026).mkv"]);
    const laptop = await mediaFolder(["Black Gold (2026) 720p.mkv", "Coolie (2025).mkv"]);
    server = await startTestServer([drive.path, laptop.path], undefined, { catalogue });
    const movies = (await get<Page>("/v1/movies")).items;
    const amaran = movies.find((m) => m.title === "Amaran")!;
    const blackGold = movies.find((m) => m.title === "Black Gold")!;
    const dark = (await get<Page>("/v1/series")).items[0]!;
    const [pilot] = (await get<{ episodes: { id: string }[] }>(`/v1/titles/${dark.id}/seasons/1`)).episodes;
    await put(`/v1/titles/${amaran.id}/progress`, { positionSeconds: 30, durationSeconds: 100 });
    await put(`/v1/episodes/${pilot!.id}/progress`, { positionSeconds: 20, durationSeconds: 100 });

    await unplug(drive);

    await eventually(async () => {
      expect(await titles("/v1/movies")).toEqual(["Black Gold", "Coolie"]);
      expect(await titles("/v1/series")).toEqual([]);
    });
    expect(await titles("/v1/movies?sort=added")).toEqual(expect.arrayContaining(["Black Gold", "Coolie"]));
    expect(await titles("/v1/search?q=amaran")).toEqual([]);
    expect(await titles("/v1/search?q=dark")).toEqual([]);
    expect(await homeTitles()).toEqual({
      "recently-added": expect.arrayContaining(["Black Gold", "Coolie"]),
      movies: ["Black Gold", "Coolie"],
    });
    expect((await get<{ items: { name: string }[] }>("/v1/genres")).items).toEqual([]);
    expect(await status(`/v1/titles/${amaran.id}`)).toBe(404);
    expect(await status(`/v1/titles/${dark.id}`)).toBe(404);
    expect(await status(`/v1/titles/${dark.id}/seasons/1`)).toBe(404);
    expect(await status(`/v1/episodes/${pilot!.id}/stream`)).toBe(404);
    // A Title with a Version in a folder that can still be read stays, with that Version only.
    const blackGoldNow = await get<{ versions: { fileName: string }[] }>(`/v1/titles/${blackGold.id}`);
    expect(blackGoldNow.versions.map((v) => v.fileName)).toEqual(["Black Gold (2026) 720p.mkv"]);

    await plugBackIn(drive);

    await eventually(async () => {
      expect(await titles("/v1/movies")).toEqual(["Amaran", "Black Gold", "Coolie"]);
      expect(await titles("/v1/series")).toEqual(["Dark"]);
      const back = await get<{ id: string; description: string | null; progress: Progress }>(`/v1/titles/${amaran.id}`);
      expect(back).toMatchObject({ description: "A soldier's story.", progress: { positionSeconds: 30, durationSeconds: 100 } });
    });
    const season = await get<{ episodes: { id: string; progress: Progress }[] }>(`/v1/titles/${dark.id}/seasons/1`);
    expect(season.episodes[0]).toMatchObject({ id: pilot!.id, progress: { positionSeconds: 20, durationSeconds: 100 } });
    expect((await homeTitles())["continue-watching"]).toEqual(expect.arrayContaining(["Amaran", "Dark"]));
    expect((await get<{ items: { name: string }[] }>("/v1/genres")).items.map((g) => g.name)).toEqual(["War"]);
    expect((await get<{ versions: unknown[] }>(`/v1/titles/${blackGold.id}`)).versions).toHaveLength(2);
  }, 40_000);
});
