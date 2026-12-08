// Ticket #11: the Home endpoint the TV App's Home screen is built from.
import { afterEach, describe, expect, it } from "vitest";
import { FakeCatalogue, movieMatch } from "./fake-catalogue.js";
import { addFile, createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string; year: number | null; posterUrl: string | null };
type FeaturedTitle = TitleSummary & {
  backgroundUrl: string | null;
  description: string | null;
  rating: number | null;
  runtimeMinutes: number | null;
  genres: string[];
};
type HomeRow = { id: string; title: string; items: TitleSummary[] };
type Home = { featured: FeaturedTitle | null; rows: HomeRow[] };

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
});

async function serverWith(files: string[], catalogue?: FakeCatalogue): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  server = await startTestServer(mediaFolder.path, undefined, { catalogue });
  return server;
}

async function home(): Promise<Home> {
  const response = await fetch(`${server!.baseUrl}/v1/home`);
  expect(response.status, "GET /v1/home").toBe(200);
  return (await response.json()) as Home;
}

const names = (row: HomeRow | undefined) => row?.items.map((t) => t.title);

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

describe("Home", () => {
  it("shows Recently Added, Movies and Series rows, and features the newest Title with its background image", async () => {
    const catalogue = new FakeCatalogue().addMovie(
      movieMatch({
        catalogueId: "tmdb:movie:1001",
        title: "Black Gold",
        year: 2026,
        description: "An oil-field drama.",
        rating: 7.4,
        runtimeMinutes: 142,
        genres: ["Drama"],
        poster: "w500/black-gold-poster.jpg",
        background: "w1280/black-gold-backdrop.jpg",
      }),
    );
    catalogue.addArtwork("w500/black-gold-poster.jpg");
    catalogue.addArtwork("w1280/black-gold-backdrop.jpg");
    await serverWith(["Coolie (2025).mkv", "Amaran (2024).mkv", "Dark/Season 1/S01E01.mkv"], catalogue);

    await addFile(mediaFolder!.path, "New/www.1TamilMV.fr - Black Gold (2026) Tamil HQ HDRip - 1080p.mkv");

    // The new file is listed by the scan before its Match and Artwork finish: wait for both.
    await eventually(async () => {
      const now = await home();
      expect(names(now.rows[0])?.[0]).toBe("Black Gold");
      expect(now.featured?.backgroundUrl).toEqual(expect.any(String));
    });
    const { featured, rows } = await home();
    expect(rows.map((r) => [r.id, r.title])).toEqual([
      ["recently-added", "Recently Added"],
      ["movies", "Movies"],
      ["series", "Series"],
    ]);
    expect(names(rows[0])).toHaveLength(4);
    expect(names(rows[1])).toEqual(["Amaran", "Black Gold", "Coolie"]);
    expect(names(rows[2])).toEqual(["Dark"]);
    expect(rows[2]!.items[0]).toMatchObject({ kind: "series" });
    expect(featured).toMatchObject({
      kind: "movie",
      title: "Black Gold",
      year: 2026,
      description: "An oil-field drama.",
      rating: 7.4,
      runtimeMinutes: 142,
      genres: ["Drama"],
      id: rows[0]!.items[0]!.id,
      posterUrl: rows[0]!.items[0]!.posterUrl,
    });
    expect(featured!.backgroundUrl).toMatch(/^\/v1\/artwork\//);
    expect((await fetch(`${server!.baseUrl}${featured!.backgroundUrl}`)).status).toBe(200);
  }, 20_000);

  it("an empty Library has no featured Title and no rows", async () => {
    await serverWith(["notes.txt"]);

    expect(await home()).toEqual({ featured: null, rows: [] });
  });

  it("a Library with no Series has no Series row", async () => {
    await serverWith(["Amaran (2024).mkv"]);

    expect((await home()).rows.map((r) => r.id)).toEqual(["recently-added", "movies"]);
  });

  it("features a newly added Title with a background image over a newer one with no Match", async () => {
    const catalogue = new FakeCatalogue().addMovie(
      movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024, background: "w1280/amaran.jpg" }),
    );
    catalogue.addArtwork("w1280/amaran.jpg");
    await serverWith(["Amaran (2024).mkv"], catalogue);

    await addFile(mediaFolder!.path, "Home Video Birthday.mp4");

    await eventually(async () => expect(names((await home()).rows[0])).toEqual(["Home Video Birthday", "Amaran"]));
    expect((await home()).featured).toMatchObject({ title: "Amaran" });
  }, 20_000);

  it("a Series counts as recently added when a new Episode of it arrives", async () => {
    await serverWith(["Dark/S01E01.mkv", "Amaran (2024).mkv"]);
    await addFile(mediaFolder!.path, "Coolie (2025).mkv");
    await eventually(async () => expect(names((await home()).rows[0])?.[0]).toBe("Coolie"));

    await addFile(mediaFolder!.path, "Dark/S01E02.mkv");

    await eventually(async () => expect(names((await home()).rows[0])).toEqual(["Dark", "Coolie", "Amaran"]));
  }, 20_000);
});
