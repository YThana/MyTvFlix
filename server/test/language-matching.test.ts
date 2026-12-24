// Same-named Titles in different languages: which one a file is matched to. The real TMDB
// Catalogue is used, with TMDB itself replaced by canned answers.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { TmdbCatalogue } from "../src/tmdb-catalogue.js";
import { addFile, createMediaFolder, startTestServer, type MediaFolder, type RunningServer, type SampleFile } from "./seam.js";

type Entry = { id: number; title: string; year: number; language: string; originalTitle?: string };

/** TMDB with these Movies and Series, most popular first. Searching finds every title that contains the query. */
class FakeTmdb {
  offline = false;
  readonly searches: string[] = [];
  movies: Entry[];
  series: Entry[];

  constructor({ movies = [], series = [] }: { movies?: Entry[]; series?: Entry[] }) {
    this.movies = movies;
    this.series = series;
  }

  readonly catalogue = new TmdbCatalogue("0123456789abcdef", { fetch: async (input) => this.answer(new URL(String(input))) });

  private answer(url: URL): Response {
    if (this.offline) throw new TypeError("fetch failed");
    const path = url.pathname.replace(/^\/3/, "");
    const query = url.searchParams.get("query")?.toLowerCase() ?? "";
    const year = url.searchParams.get("year") ?? url.searchParams.get("first_air_date_year");
    const search = (entries: Entry[]) => {
      this.searches.push(query);
      return entries.filter((e) => e.title.toLowerCase().includes(query) && (!year || e.year === Number(year)));
    };
    const movie = (e: Entry) => ({
      id: e.id, title: e.title, original_title: e.originalTitle ?? e.title, original_language: e.language,
      release_date: `${e.year}-01-01`, overview: `${e.title} in ${e.language}`, genres: [],
    });
    const tv = (e: Entry) => ({
      id: e.id, name: e.title, original_name: e.originalTitle ?? e.title, original_language: e.language,
      first_air_date: `${e.year}-01-01`, overview: `${e.title} in ${e.language}`, genres: [],
    });
    if (path === "/search/movie") return Response.json({ results: search(this.movies).map(movie) });
    if (path === "/search/tv") return Response.json({ results: search(this.series).map(tv) });
    const [, kind, id] = /^\/(movie|tv)\/(\d+)$/.exec(path) ?? [];
    const entry = (kind === "movie" ? this.movies : this.series).find((e) => e.id === Number(id));
    if (!entry) return Response.json({}, { status: 404 });
    return Response.json(kind === "movie" ? movie(entry) : tv(entry));
  }
}

let cleanUps: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanUp of cleanUps.reverse()) await cleanUp();
  cleanUps = [];
});

async function mediaFolderWith(files: (string | SampleFile)[]): Promise<MediaFolder> {
  const folder = await createMediaFolder(files);
  cleanUps.push(folder.remove);
  return folder;
}

async function start(mediaFolder: string, tmdb: FakeTmdb, dataFolder?: string): Promise<RunningServer> {
  const server = await startTestServer(mediaFolder, dataFolder, { catalogue: tmdb.catalogue });
  cleanUps.push(server.close);
  return server;
}

type Detail = { id: string; description: string | null; versions?: { path: string }[] };

/** What each Movie (or Series) was matched to, with its files: { "Vikram in ta": ["Vikram.mkv"] }. */
async function matches(server: RunningServer, kind: "movies" | "series" = "movies"): Promise<Record<string, string[]>> {
  const { items } = (await (await fetch(`${server.baseUrl}/v1/${kind}`)).json()) as { items: { id: string }[] };
  const found: Record<string, string[]> = {};
  for (const { id } of items) {
    const detail = (await (await fetch(`${server.baseUrl}/v1/titles/${id}`)).json()) as Detail;
    found[detail.description ?? "no Match"] = (detail.versions ?? []).map((v) => v.path).sort();
  }
  return found;
}

const kannada: Entry = { id: 1, title: "Thayi", year: 2022, language: "kn" };
const tamil: Entry = { id: 2, title: "Thayi", year: 2022, language: "ta" };
const hindi: Entry = { id: 3, title: "Thayi", year: 2022, language: "hi" };
const silent = ["und"];

describe("Same-named Movies in different languages", () => {
  it.each<[string, SampleFile, string]>([
    ["a tag in the file name", { path: "Thayi (2022) Tamil 1080p.mkv", audio: silent }, "ta"],
    ["a short tag in the file name", { path: "Thayi.2022.Tam.1080p.mkv", audio: silent }, "ta"],
    ["a bracketed tag before the title", { path: "[Tamil] Thayi (2022).mkv", audio: silent }, "ta"],
    ["a language folder", { path: "Tamil/Thayi (2022).mkv", audio: silent }, "ta"],
    ["a language folder further up", { path: "Tamil Movies/2022/Thayi/Thayi.mkv", audio: silent }, "ta"],
    ["the audio track", { path: "Thayi (2022).mkv", audio: ["tam"] }, "ta"],
    ["the audio track, with no year in the name", { path: "Thayi.mkv", audio: ["hin"] }, "hi"],
    ["the audio track that isn't English", { path: "Thayi (2022).mkv", audio: ["eng", "tam"] }, "ta"],
    ["the file name rather than the audio", { path: "Thayi (2022) Tamil.mkv", audio: ["hin"] }, "ta"],
    ["the folder, when the name lists several", { path: "Tamil/Thayi (2022) [Hindi + Tamil + Telugu].mkv", audio: silent }, "ta"],
    ["the audio, not the subtitles", { path: "Thayi (2022) Hindi Subs.mkv", audio: ["tam"] }, "ta"],
    // Nothing to go by: TMDB's most popular, as before.
    ["nothing, when no language is given", { path: "Thayi (2022).mkv", audio: silent }, "kn"],
    ["nothing, when only English audio is", { path: "Thayi (2022).mkv", audio: ["eng"] }, "kn"],
    ["nothing, when the name says it is dubbed", { path: "Thayi (2022) Tamil Dubbed.mkv", audio: ["tam"] }, "kn"],
    ["nothing, in a folder of dubbed Movies", { path: "Tamil Dubbed/Thayi (2022).mkv", audio: ["tam"] }, "kn"],
    ["nothing, when no Movie of that name is in the language", { path: "Thayi (2022) Telugu.mkv", audio: ["tel"] }, "kn"],
  ])("are told apart by %s", async (_, file, language) => {
    const folder = await mediaFolderWith([file]);
    const server = await start(folder.path, new FakeTmdb({ movies: [kannada, tamil, hindi] }));

    expect(await matches(server)).toEqual({ [`Thayi in ${language}`]: [file.path] });
  });

  it("are told apart by the name of the Media Folder itself", async () => {
    const parent = await mediaFolderWith([{ path: "Tamil Movies/Thayi (2022).mkv", audio: silent }]);
    const server = await start(join(parent.path, "Tamil Movies"), new FakeTmdb({ movies: [kannada, tamil] }));

    expect(await matches(server)).toEqual({ "Thayi in ta": ["Thayi (2022).mkv"] });
  });

  it("are two Movies when the Library has both, each with its own Versions", async () => {
    const folder = await mediaFolderWith([
      { path: "Kannada/Thayi.mkv", audio: silent },
      { path: "Tamil/Thayi.mkv", audio: silent },
      { path: "Thayi 720p.mkv", audio: ["tam"] },
    ]);
    const server = await start(folder.path, new FakeTmdb({ movies: [hindi, kannada, tamil] }));

    expect(await matches(server)).toEqual({
      "Thayi in kn": ["Kannada/Thayi.mkv"],
      "Thayi in ta": ["Tamil/Thayi.mkv", "Thayi 720p.mkv"],
    });
  });

  it("don't split the Versions of one Movie when only some say their language", async () => {
    const files: SampleFile[] = [
      { path: "Thayi (2022) 480p.mkv", audio: silent },
      { path: "Thayi (2022) 720p.mkv", audio: ["hin", "tam"] },
      { path: "Thayi (2022) Tamil 1080p.mkv", audio: silent },
    ];
    const folder = await mediaFolderWith(files);
    const tmdb = new FakeTmdb({ movies: [kannada, hindi, tamil] });
    const server = await start(folder.path, tmdb);

    expect(await matches(server)).toEqual({ "Thayi in ta": files.map((f) => f.path) });
    expect(tmdb.searches).toHaveLength(1);
  });

  it("never outweigh the title or the year", async () => {
    const folder = await mediaFolderWith([
      { path: "Tamil/Thayi (2022).mkv", audio: silent },
      { path: "Tamil/Raja.mkv", audio: silent },
    ]);
    const tmdb = new FakeTmdb({
      movies: [
        { ...tamil, year: 1999 },
        kannada,
        { id: 10, title: "Raja Returns", year: 2010, language: "ta" },
        { id: 11, title: "Raja", year: 2002, language: "te" },
      ],
    });
    const server = await start(folder.path, tmdb);

    expect(await matches(server)).toEqual({ "Thayi in kn": ["Tamil/Thayi (2022).mkv"], "Raja in te": ["Tamil/Raja.mkv"] });
  });

  it("don't take a language in the title for the Movie's language", async () => {
    const folder = await mediaFolderWith([{ path: "The French Dispatch (2021)/The French Dispatch (2021).mkv", audio: silent }]);
    const tmdb = new FakeTmdb({
      movies: [
        { id: 20, title: "The French Dispatch", year: 2021, language: "en" },
        { id: 21, title: "The French Dispatch", year: 2021, language: "fr" },
      ],
    });
    const server = await start(folder.path, tmdb);

    expect(Object.keys(await matches(server))).toEqual(["The French Dispatch in en"]);
  });
});

describe("Same-named Series in different languages", () => {
  it("are matched by the language of their Episodes, which stay one Series", async () => {
    const folder = await mediaFolderWith([
      { path: "Suzhal/Suzhal S01E01.mkv", audio: ["tam"] },
      { path: "Suzhal/Suzhal S01E02.mkv", audio: ["tam", "hin"] },
      { path: "Suzhal/Suzhal S01E03.mkv", audio: silent },
      { path: "Suzhal/Suzhal S01E04 Tamil 1080p.mkv", audio: silent },
    ]);
    const tmdb = new FakeTmdb({
      series: [
        { id: 30, title: "Suzhal", year: 2020, language: "hi" },
        { id: 31, title: "Suzhal", year: 2022, language: "ta" },
      ],
    });
    const server = await start(folder.path, tmdb);

    expect(Object.keys(await matches(server, "series"))).toEqual(["Suzhal in ta"]);
  });
});

describe("Matches made before languages were looked at", () => {
  it("are kept while the internet is down, then corrected, and Watch Progress follows", async () => {
    const folder = await mediaFolderWith([{ path: "Thayi (2022).mkv", audio: ["tam"] }]);
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    cleanUps.push(() => rm(dataFolder, { recursive: true, force: true }));
    const tmdb = new FakeTmdb({ movies: [kannada] });
    const movieId = async (server: RunningServer) =>
      ((await (await fetch(`${server.baseUrl}/v1/movies`)).json()) as { items: { id: string }[] }).items[0]!.id;

    // A Library as an older Server left it: matched to the wrong Movie, remembered by name alone.
    const old = await startTestServer(folder.path, dataFolder, { catalogue: tmdb.catalogue });
    const wrongId = await movieId(old);
    await old.close();
    const db = new DatabaseSync(join(dataFolder, "library.db"));
    db.exec("UPDATE match_lookups SET name_identity = replace(name_identity, '|ta', '')");
    expect(db.prepare("SELECT name_identity FROM match_lookups").all()).toEqual([{ name_identity: "movie:thayi:2022" }]);
    db.prepare("INSERT INTO watch_progress VALUES (?, 'movie', 600, 7200, 0, 1)").run(wrongId);
    db.close();

    tmdb.movies = [kannada, tamil];
    tmdb.offline = true;
    const offline = await startTestServer(folder.path, dataFolder, { catalogue: tmdb.catalogue });
    const whileOffline = await matches(offline);
    await offline.close();
    expect(whileOffline).toEqual({ "Thayi in kn": ["Thayi (2022).mkv"] });

    tmdb.offline = false;
    const online = await start(folder.path, tmdb, dataFolder);
    expect(await matches(online)).toEqual({ "Thayi in ta": ["Thayi (2022).mkv"] });
    const detail = await (await fetch(`${online.baseUrl}/v1/titles/${await movieId(online)}`)).json();
    expect(detail).toMatchObject({ progress: { positionSeconds: 600 } });
  });
});

describe("A Title with a language and no Match", () => {
  it("is listed once in Library status, even with a file in each of two languages", async () => {
    const folder = await mediaFolderWith([
      { path: "Tamil/Unknown Film (2022).mkv", audio: silent },
      { path: "Kannada/Unknown Film (2022).mkv", audio: silent },
    ]);
    const server = await start(folder.path, new FakeTmdb({ movies: [tamil] }));
    const status = async () =>
      (await (await fetch(`${server.settingsUrl}/api/status`)).json()) as { titlesWithoutMatch: number; unmatchedFiles: { path: string }[] };

    const before = await status();
    expect(before.titlesWithoutMatch).toBe(1);
    expect(before.unmatchedFiles.map((f) => f.path)).toEqual([
      join(folder.path, "Kannada/Unknown Film (2022).mkv"),
      join(folder.path, "Tamil/Unknown Film (2022).mkv"),
    ]);

    await addFile(folder.path, { path: "Tamil/Thayi (2022).mkv", audio: silent });
    await expect.poll(() => matches(server), { timeout: 10_000 }).toHaveProperty("Thayi in ta");
    expect((await status()).titlesWithoutMatch).toBe(1);
  });
});
