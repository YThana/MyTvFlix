// Ticket #16: Browse all (sort, genre filter, pagination) and Search across Movies and Series.
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeCatalogue, movieMatch } from "./fake-catalogue.js";
import { addFile, createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string; year: number | null; posterUrl: string | null };
type Page = { items: TitleSummary[]; offset: number; limit: number; total: number };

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

async function get(path: string): Promise<Response> {
  return fetch(`${server!.baseUrl}${path}`);
}

async function page(path: string): Promise<Page> {
  const response = await get(path);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as Page;
}

async function names(path: string): Promise<string[]> {
  return (await page(path)).items.map((t) => t.title);
}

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

describe("Browse all", () => {
  it("sorts Movies by date added, newest first", async () => {
    await serverWith(["Amaran (2024).mkv"]);
    await addFile(mediaFolder!.path, "Coolie (2025).mkv");
    await eventually(async () => expect(await names("/v1/movies?sort=added")).toEqual(["Coolie", "Amaran"]));

    await addFile(mediaFolder!.path, "Black Gold (2026).mkv");

    await eventually(async () =>
      expect(await names("/v1/movies?sort=added")).toEqual(["Black Gold", "Coolie", "Amaran"]),
    );
    expect(await names("/v1/movies?sort=title")).toEqual(["Amaran", "Black Gold", "Coolie"]);
  }, 30_000);

  it("sorts Series by date added: a Series counts as added when a new Episode of it arrives", async () => {
    await serverWith(["Dark/S01E01.mkv", "Vikings/S01E01.mkv"]);
    await addFile(mediaFolder!.path, "Andor/S01E01.mkv");
    // Dark and Vikings came in the same scan: their order is newest file first, which depends on copy timing.
    await eventually(async () => {
      const [first, ...rest] = await names("/v1/series?sort=added");
      expect(first).toBe("Andor");
      expect(rest.sort()).toEqual(["Dark", "Vikings"]);
    });

    await addFile(mediaFolder!.path, "Vikings/S01E02.mkv");

    await eventually(async () => expect(await names("/v1/series?sort=added")).toEqual(["Vikings", "Andor", "Dark"]));
  }, 30_000);

  it("keeps a Title's date added when its file is renamed or moved", async () => {
    const catalogue = new FakeCatalogue().addMovie(movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024 }));
    await serverWith(["Downloads/Amaran.2024.1080p.WEB-DL.mkv", "Dark/S01E01.mkv"], catalogue);
    const amaran = (await page("/v1/movies")).items[0]!;
    await addFile(mediaFolder!.path, "Coolie (2025).mkv");
    await addFile(mediaFolder!.path, "Vikings/S01E01.mkv");
    await eventually(async () => {
      expect(await names("/v1/movies?sort=added")).toEqual(["Coolie", "Amaran"]);
      expect(await names("/v1/series?sort=added")).toEqual(["Vikings", "Dark"]);
    });

    // Tidied up: a new name (it no longer carries the year, so it is looked up again) and new folders.
    await mkdir(join(mediaFolder!.path, "Movies"));
    await rename(join(mediaFolder!.path, "Downloads/Amaran.2024.1080p.WEB-DL.mkv"), join(mediaFolder!.path, "Movies/Amaran.mkv"));
    await mkdir(join(mediaFolder!.path, "Series"));
    await rename(join(mediaFolder!.path, "Dark"), join(mediaFolder!.path, "Series/Dark"));

    await eventually(async () => {
      const detail = (await (await get(`/v1/titles/${amaran.id}`)).json()) as { versions: { path: string }[] };
      expect(detail.versions.map((v) => v.path)).toEqual(["Movies/Amaran.mkv"]);
      const dark = (await page("/v1/series")).items.find((s) => s.title === "Dark")!;
      const season = (await (await get(`/v1/titles/${dark.id}/seasons/1`)).json()) as { episodes: { versions: { path: string }[] }[] };
      expect(season.episodes[0]!.versions.map((v) => v.path)).toEqual(["Series/Dark/S01E01.mkv"]);
    });
    expect(await names("/v1/movies?sort=added")).toEqual(["Coolie", "Amaran"]);
    expect(await names("/v1/series?sort=added")).toEqual(["Vikings", "Dark"]);
    expect((await page("/v1/movies?sort=added")).items.map((t) => t.id)).toEqual([expect.any(String), amaran.id]);
  }, 30_000);

  it("filters by genre, in either sort order", async () => {
    const catalogue = new FakeCatalogue()
      .addMovie(movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024, genres: ["Action", "Drama"] }))
      .addMovie(movieMatch({ catalogueId: "tmdb:movie:2", title: "Coolie", year: 2025, genres: ["Action"] }))
      .addMovie(movieMatch({ catalogueId: "tmdb:movie:3", title: "Black Gold", year: 2026, genres: ["Drama"] }))
      .addSeries(movieMatch({ catalogueId: "tmdb:tv:4", title: "Dark", genres: ["Drama", "Mystery"] }))
      .addSeries(movieMatch({ catalogueId: "tmdb:tv:5", title: "Vikings", genres: ["Action"] }));
    await serverWith(
      ["Amaran (2024).mkv", "Coolie (2025).mkv", "Black Gold (2026).mkv", "Dark/S01E01.mkv", "Vikings/S01E01.mkv", "Home Video.mp4"],
      catalogue,
    );

    expect(await page("/v1/movies?genre=Drama")).toMatchObject({ total: 2, items: [{ title: "Amaran" }, { title: "Black Gold" }] });
    expect(await names("/v1/movies?genre=Action&sort=title")).toEqual(["Amaran", "Coolie"]);
    expect(await names("/v1/series?genre=Drama")).toEqual(["Dark"]);
    expect(await names("/v1/series?genre=Action&sort=added")).toEqual(["Vikings"]);
    expect(await page("/v1/movies?genre=Western")).toEqual({ items: [], offset: 0, limit: 50, total: 0 });
    // Genres with spaces and ampersands, as TMDB names them, pass through the query string.
    expect(await page(`/v1/series?genre=${encodeURIComponent("Sci-Fi & Fantasy")}`)).toMatchObject({ total: 0 });
  });

  it("pages through a sorted, filtered list", async () => {
    const catalogue = new FakeCatalogue();
    const titles = ["Amaran", "Bison", "Coolie", "Devara", "Eleven"];
    titles.forEach((title, i) =>
      catalogue.addMovie(movieMatch({ catalogueId: `tmdb:movie:${i}`, title, year: 2024, genres: ["Action"] })),
    );
    await serverWith([...titles.map((t) => `${t} (2024).mkv`), "Home Video.mp4"], catalogue);

    expect(await page("/v1/movies?genre=Action&offset=0&limit=2")).toMatchObject({
      offset: 0,
      limit: 2,
      total: 5,
      items: [{ title: "Amaran" }, { title: "Bison" }],
    });
    expect(await names("/v1/movies?genre=Action&offset=2&limit=2")).toEqual(["Coolie", "Devara"]);
    expect(await names("/v1/movies?genre=Action&offset=4&limit=2")).toEqual(["Eleven"]);
    expect(await page("/v1/movies?offset=4&limit=2")).toMatchObject({ total: 6, items: [{ title: "Eleven" }, { title: "Home Video" }] });
  });

  it("refuses an unknown sort order", async () => {
    await serverWith(["Amaran (2024).mkv"]);

    expect((await get("/v1/movies?sort=rating")).status).toBe(400);
  });
});

type SearchResults = Page & { query: string };

async function search(query: string, more = ""): Promise<SearchResults> {
  return (await page(`/v1/search?q=${encodeURIComponent(query)}${more}`)) as SearchResults;
}

const found = async (query: string) => (await search(query)).items.map((t) => t.title);

describe("Search", () => {
  it("finds Movies and Series by title, ignoring case and accents", async () => {
    await serverWith([
      "Amélie (2001).mkv",
      "Black Gold (2026).mkv",
      "Pokémon/S01E01.mkv",
      "Gold Rush/S01E01.mkv",
      "Coolie (2025).mkv",
    ]);

    expect(await search("gold")).toMatchObject({
      query: "gold",
      total: 2,
      items: [
        { title: "Gold Rush", kind: "series" },
        { title: "Black Gold", kind: "movie" },
      ],
    });
    expect(await found("AMELIE")).toEqual(["Amélie"]);
    expect(await found("amélie")).toEqual(["Amélie"]);
    expect(await found("pokemon")).toEqual(["Pokémon"]);
    expect(await found("POKÉ")).toEqual(["Pokémon"]);
  });

  it("finds nothing for a title that is not in the Library, or for an empty query", async () => {
    await serverWith(["Black Gold (2026).mkv", "Dark/S01E01.mkv"]);

    expect(await search("interstellar")).toEqual({ query: "interstellar", items: [], offset: 0, limit: 50, total: 0 });
    expect(await found("gold dark")).toEqual([]);
    expect(await found("")).toEqual([]);
    expect(await found("   ")).toEqual([]);
    expect((await page("/v1/search")).items).toEqual([]);
  });

  it("ignores punctuation, and lists Titles starting with the query first", async () => {
    await serverWith([
      "Spider-Man No Way Home (2021).mkv",
      "The Dark Knight (2008).mkv",
      "Dark/S01E01.mkv",
      "Into the Darkness (2019).mkv",
      "Andor/S01E01.mkv",
    ]);

    expect(await found("spider man")).toEqual(["Spider-Man No Way Home"]);
    expect(await found("spiderman")).toEqual([]);
    expect(await found("dark")).toEqual(["Dark", "The Dark Knight", "Into the Darkness"]);
    expect(await found("the dark")).toEqual(["The Dark Knight", "Into the Darkness"]);
  });

  it("pages through the results", async () => {
    await serverWith(["Gold (2016).mkv", "Black Gold (2026).mkv", "Gold Rush/S01E01.mkv", "Goldfinger (1964).mkv"]);

    expect(await search("gold", "&offset=0&limit=2")).toMatchObject({
      offset: 0,
      limit: 2,
      total: 4,
      items: [{ title: "Gold" }, { title: "Gold Rush" }],
    });
    expect((await search("gold", "&offset=2&limit=2")).items.map((t) => t.title)).toEqual(["Goldfinger", "Black Gold"]);
    expect((await get("/v1/search?q=gold&limit=0")).status).toBe(400);
  });

  it("finds a Title as soon as its file is added to a Media Folder", async () => {
    await serverWith(["Amaran (2024).mkv"]);

    await addFile(mediaFolder!.path, "Coolie (2025).mkv");

    await eventually(async () => expect(await found("cool")).toEqual(["Coolie"]));
  }, 30_000);
});
