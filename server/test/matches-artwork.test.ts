import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeCatalogue, movieMatch } from "./fake-catalogue.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string; year: number | null; posterUrl: string | null };
type Page<T> = { items: T[]; offset: number; limit: number; total: number };
type TitleDetail = TitleSummary & {
  description: string | null;
  rating: number | null;
  runtimeMinutes: number | null;
  genres: string[];
  backgroundUrl: string | null;
  versions?: { path: string }[];
  seasons?: { number: number; episodeCount: number; name: string | null; posterUrl: string | null }[];
};

let mediaFolder: MediaFolder | undefined;
let servers: RunningServer[] = [];

async function serverWith(files: string[], catalogue?: FakeCatalogue): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  const server = await startTestServer(mediaFolder.path, undefined, { catalogue });
  servers.push(server);
  return server;
}

afterEach(async () => {
  for (const server of servers) await server.close();
  await mediaFolder?.remove();
  servers = [];
  mediaFolder = undefined;
});

async function get<T>(baseUrl: string, path: string): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

async function image(baseUrl: string, url: string | null): Promise<{ contentType: string | null; bytes: Uint8Array }> {
  expect(url, "Artwork URL").toEqual(expect.stringMatching(/^\/v1\/artwork\//));
  const response = await fetch(`${baseUrl}${url}`);
  expect(response.status, `GET ${url}`).toBe(200);
  return { contentType: response.headers.get("content-type"), bytes: new Uint8Array(await response.arrayBuffer()) };
}

describe("Matching Movies in the catalogue", () => {
  it("shows a matched Movie with its details and Artwork from the catalogue", async () => {
    const catalogue = new FakeCatalogue().addMovie(
      movieMatch({
        catalogueId: "tmdb:movie:1001",
        title: "Black Gold",
        year: 2026,
        description: "An oil-field drama.",
        rating: 7.4,
        runtimeMinutes: 142,
        genres: ["Drama", "Thriller"],
        poster: "w500/black-gold-poster.jpg",
        background: "w1280/black-gold-backdrop.jpg",
      }),
    );
    const poster = catalogue.addArtwork("w500/black-gold-poster.jpg");
    const background = catalogue.addArtwork("w1280/black-gold-backdrop.jpg");
    const { baseUrl } = await serverWith(["www.1TamilMV.fr - Black Gold (2026) Tamil HQ HDRip - 1080p - ESub.mkv"], catalogue);

    const [movie] = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;
    const detail = await get<TitleDetail>(baseUrl, `/v1/titles/${movie!.id}`);

    expect(detail).toMatchObject({
      kind: "movie",
      title: "Black Gold",
      year: 2026,
      description: "An oil-field drama.",
      rating: 7.4,
      runtimeMinutes: 142,
      genres: ["Drama", "Thriller"],
    });
    expect(movie!.posterUrl).toBe(detail.posterUrl);
    expect(await image(baseUrl, detail.posterUrl)).toEqual({ contentType: "image/jpeg", bytes: poster });
    expect(await image(baseUrl, detail.backgroundUrl)).toEqual({ contentType: "image/jpeg", bytes: background });
  });

  it("matches a Movie by its clean title and year", async () => {
    const catalogue = new FakeCatalogue()
      .addMovie(movieMatch({ catalogueId: "tmdb:movie:1", title: "Devara", year: 2024, description: "The 2024 film." }))
      .addMovie(movieMatch({ catalogueId: "tmdb:movie:2", title: "Devara", year: 1998, description: "The 1998 film." }));
    const { baseUrl } = await serverWith(["Devara.1998.DVDRip.avi", "Devara (2024) 1080p.mkv"], catalogue);

    const movies = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;
    const details = await Promise.all(movies.map((m) => get<TitleDetail>(baseUrl, `/v1/titles/${m.id}`)));

    expect(details.map((d) => [d.year, d.description, d.versions!.map((v) => v.path)])).toEqual([
      [1998, "The 1998 film.", ["Devara.1998.DVDRip.avi"]],
      [2024, "The 2024 film.", ["Devara (2024) 1080p.mkv"]],
    ]);
  });

  it("joins two differently named files that match the same catalogue entry into one Movie", async () => {
    const catalogue = new FakeCatalogue().addMovie(
      movieMatch({
        catalogueId: "tmdb:movie:634649",
        title: "Spider-Man: No Way Home",
        year: 2021,
        aliases: ["Spiderman NWH"],
      }),
    );
    const { baseUrl } = await serverWith(
      ["Spider-Man No Way Home (2021) 1080p.mkv", "Downloads/Spiderman.NWH.2021.720p.mp4"],
      catalogue,
    );

    const movies = await get<Page<TitleSummary>>(baseUrl, "/v1/movies");

    expect(movies.items.map((m) => [m.title, m.year])).toEqual([["Spider-Man: No Way Home", 2021]]);
    const detail = await get<TitleDetail>(baseUrl, `/v1/titles/${movies.items[0]!.id}`);
    expect(detail.versions!.map((v) => v.path).sort()).toEqual([
      "Downloads/Spiderman.NWH.2021.720p.mp4",
      "Spider-Man No Way Home (2021) 1080p.mkv",
    ]);
  });

  it("lists the genres of the Library's Titles with how many Movies and Series have each", async () => {
    const catalogue = new FakeCatalogue()
      .addMovie(movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024, genres: ["Action", "Drama"] }))
      .addMovie(movieMatch({ catalogueId: "tmdb:movie:2", title: "Coolie", year: 2025, genres: ["Action"] }))
      .addSeries(movieMatch({ catalogueId: "tmdb:tv:3", title: "Dark", genres: ["Drama", "Mystery"] }));
    const { baseUrl } = await serverWith(["Amaran (2024).mkv", "Coolie (2025).mkv", "Dark/S01E01.mkv"], catalogue);

    const genres = await get<{ items: { name: string; movieCount: number; seriesCount: number }[] }>(baseUrl, "/v1/genres");

    expect(genres.items).toEqual([
      { name: "Action", movieCount: 2, seriesCount: 0 },
      { name: "Drama", movieCount: 1, seriesCount: 1 },
      { name: "Mystery", movieCount: 0, seriesCount: 1 },
    ]);
  });
});

describe("Matching Series in the catalogue", () => {
  it("shows a matched Series with its Season and Episode names, descriptions and thumbnails", async () => {
    const catalogue = new FakeCatalogue().addSeries(
      movieMatch({
        catalogueId: "tmdb:tv:70523",
        title: "Dark",
        year: 2017,
        description: "A missing child sets four families on a frantic hunt.",
        genres: ["Drama", "Mystery"],
        poster: "w500/dark.jpg",
      }),
      [
        {
          number: 1,
          name: "Season 1",
          description: "Winden, 2019.",
          poster: "w500/dark-s1.jpg",
          episodes: [
            { episode: 1, name: "Secrets", description: "A boy disappears.", runtimeMinutes: 51, thumbnail: "w300/dark-s1e1.jpg" },
            { episode: 2, name: "Lies", description: "Jonas finds a cave.", runtimeMinutes: 44, thumbnail: null },
          ],
        },
      ],
    );
    catalogue.addArtwork("w500/dark.jpg");
    const seasonPoster = catalogue.addArtwork("w500/dark-s1.jpg");
    const thumbnail = catalogue.addArtwork("w300/dark-s1e1.jpg");
    const { baseUrl } = await serverWith(["Dark/Season 1/Dark.S01E01.mkv", "Dark.S01E02.720p.mkv"], catalogue);

    const [dark] = (await get<Page<TitleSummary>>(baseUrl, "/v1/series")).items;
    const detail = await get<TitleDetail>(baseUrl, `/v1/titles/${dark!.id}`);
    const season = await get<{
      name: string | null;
      description: string | null;
      posterUrl: string | null;
      episodes: { episode: number; name: string | null; description: string | null; runtimeMinutes: number | null; thumbnailUrl: string | null }[];
    }>(baseUrl, `/v1/titles/${dark!.id}/seasons/1`);

    expect(detail).toMatchObject({ title: "Dark", year: 2017, genres: ["Drama", "Mystery"] });
    expect(detail.seasons).toMatchObject([{ number: 1, episodeCount: 2, name: "Season 1" }]);
    expect(season).toMatchObject({ name: "Season 1", description: "Winden, 2019." });
    expect((await image(baseUrl, season.posterUrl)).bytes).toEqual(seasonPoster);
    expect(season.episodes.map((e) => [e.episode, e.name, e.description, e.runtimeMinutes])).toEqual([
      [1, "Secrets", "A boy disappears.", 51],
      [2, "Lies", "Jonas finds a cave.", 44],
    ]);
    expect((await image(baseUrl, season.episodes[0]!.thumbnailUrl)).bytes).toEqual(thumbnail);
    // The catalogue has no thumbnail for Episode 2, so it shows a frame from its video.
    const frame = await image(baseUrl, season.episodes[1]!.thumbnailUrl);
    expect(frame.contentType).toBe("image/jpeg");
    expect([...frame.bytes.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]); // a JPEG
  });
});

describe("A Title with no Match", () => {
  it("still appears, with a frame grabbed from its video as its picture", async () => {
    const { baseUrl } = await serverWith(["Home Videos/Birthday Party 2019.mp4"], new FakeCatalogue());

    const [movie] = (await get<Page<TitleSummary>>(baseUrl, "/v1/movies")).items;
    const detail = await get<TitleDetail>(baseUrl, `/v1/titles/${movie!.id}`);

    expect(detail).toMatchObject({ title: "Birthday Party", description: null, genres: [] });
    const picture = await image(baseUrl, movie!.posterUrl);
    expect(picture.contentType).toBe("image/jpeg");
    expect([...picture.bytes.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]); // a JPEG
  });

  it("is a Series whose Episodes show their parsed numbers, each with a frame grabbed from its own video", async () => {
    const { baseUrl } = await serverWith(
      ["Our Trip/Our Trip S01E02.mkv", "Our Trip/Our Trip S01E01.mkv", "Our Trip/Our Trip S02E01.mkv"],
      new FakeCatalogue(),
    );

    const [series] = (await get<Page<TitleSummary>>(baseUrl, "/v1/series")).items;
    const detail = await get<TitleDetail>(baseUrl, `/v1/titles/${series!.id}`);
    const season = await get<{
      name: string | null;
      episodes: { episode: number; name: string | null; description: string | null; thumbnailUrl: string | null }[];
    }>(baseUrl, `/v1/titles/${series!.id}/seasons/1`);

    expect(detail).toMatchObject({ title: "Our Trip", description: null, genres: [] });
    expect(detail.seasons).toMatchObject([
      { number: 1, episodeCount: 2, name: null },
      { number: 2, episodeCount: 1, name: null },
    ]);
    expect((await image(baseUrl, detail.backgroundUrl)).contentType).toBe("image/jpeg");
    expect(season.episodes.map((e) => [e.episode, e.name, e.description])).toEqual([
      [1, null, null],
      [2, null, null],
    ]);
    const [first, second] = season.episodes;
    expect(first!.thumbnailUrl).not.toEqual(second!.thumbnailUrl);
    for (const episode of season.episodes) {
      const thumbnail = await image(baseUrl, episode.thumbnailUrl);
      expect(thumbnail.contentType).toBe("image/jpeg");
      expect([...thumbnail.bytes.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]); // a JPEG
    }
  });
});

describe("Artwork is kept on the Server", () => {
  it("is downloaded once, and Matches and Artwork still show while the internet is down", async () => {
    const catalogue = new FakeCatalogue().addMovie(
      movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024, description: "A soldier's story.", poster: "w500/amaran.jpg" }),
    );
    const poster = catalogue.addArtwork("w500/amaran.jpg");
    mediaFolder = await createMediaFolder(["Amaran (2024).mkv"]);
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    try {
      const first = await startTestServer(mediaFolder.path, dataFolder, { catalogue });
      const [before] = (await get<Page<TitleSummary>>(first.baseUrl, "/v1/movies")).items;
      await first.close();

      catalogue.offline = true;
      const second = await startTestServer(mediaFolder.path, dataFolder, { catalogue });
      servers.push(second);
      const [after] = (await get<Page<TitleSummary>>(second.baseUrl, "/v1/movies")).items;
      const detail = await get<TitleDetail>(second.baseUrl, `/v1/titles/${after!.id}`);

      expect(after!.id).toBe(before!.id);
      expect(detail).toMatchObject({ title: "Amaran", description: "A soldier's story." });
      expect((await image(second.baseUrl, after!.posterUrl)).bytes).toEqual(poster);
      expect(catalogue.artworkFetches).toEqual(["w500/amaran.jpg"]);
    } finally {
      for (const server of servers) await server.close();
      servers = [];
      await rm(dataFolder, { recursive: true, force: true });
    }
  });

  it("looks a Title up again on a later scan when the catalogue could not be reached", async () => {
    const catalogue = new FakeCatalogue().addMovie(movieMatch({ catalogueId: "tmdb:movie:1", title: "Amaran", year: 2024 }));
    catalogue.offline = true;
    mediaFolder = await createMediaFolder(["Amaran (2024).mkv"]);
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    try {
      const first = await startTestServer(mediaFolder.path, dataFolder, { catalogue });
      const [offline] = (await get<Page<TitleSummary>>(first.baseUrl, "/v1/movies")).items;
      await first.close();

      catalogue.offline = false;
      const second = await startTestServer(mediaFolder.path, dataFolder, { catalogue });
      servers.push(second);
      const [online] = (await get<Page<TitleSummary>>(second.baseUrl, "/v1/movies")).items;

      expect(offline!.posterUrl).not.toBeNull(); // a frame grab meanwhile
      expect(online!.id).not.toBe(offline!.id); // now identified by its catalogue id
      expect(online!.title).toBe("Amaran");
    } finally {
      for (const server of servers) await server.close();
      servers = [];
      await rm(dataFolder, { recursive: true, force: true });
    }
  });
});
