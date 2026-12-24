// TMDB (themoviedb.org API v3) implementation of the Catalogue port.
//
// The key is either a v3 API key (sent as ?api_key=) or an API Read Access Token
// (a JWT, sent as a Bearer header). It is never logged: errors name only the API
// path, never the full URL.
import type { Artwork, Catalogue, EpisodeMatch, SeasonMatch, TitleMatch } from "./catalogue.js";
import { normaliseTitle } from "./identity.js";

const API_BASE_URL = "https://api.themoviedb.org/3";
const FALLBACK_IMAGE_BASE_URL = "https://image.tmdb.org/t/p/";
const MAX_RETRIES = 3;

/** Artwork sizes asked for: big enough for a 4K TV row or banner, small enough to cache. */
const POSTER = "w500";
const BACKGROUND = "w1280";
const THUMBNAIL = "w300";

export type TmdbOptions = {
  apiBaseUrl?: string;
  fetch?: typeof fetch;
};

export class TmdbCatalogue implements Catalogue {
  private readonly key: string;
  private readonly apiBaseUrl: string;
  private readonly fetch: typeof fetch;
  private imageBaseUrl: Promise<string> | undefined;

  constructor(key: string, options: TmdbOptions = {}) {
    this.key = key;
    this.apiBaseUrl = options.apiBaseUrl ?? API_BASE_URL;
    this.fetch = options.fetch ?? fetch;
  }

  async findMovie(title: string, year: number | undefined, languages: string[]): Promise<TitleMatch | undefined> {
    const search = (y?: number) =>
      this.get<SearchResults<MovieResult>>("/search/movie", { query: title, year: y, include_adult: "false" });
    let { results } = await search(year);
    if (results.length === 0 && year !== undefined) ({ results } = await search());
    const best = bestResult(results, title, year, languages, (r) => [r.title, r.original_title], (r) => r.release_date);
    if (!best) return undefined;

    const movie = await this.get<MovieDetails>(`/movie/${best.id}`);
    return {
      catalogueId: `tmdb:movie:${movie.id}`,
      title: movie.title,
      description: movie.overview || null,
      year: yearOf(movie.release_date),
      rating: movie.vote_count ? (movie.vote_average ?? null) : null,
      runtimeMinutes: movie.runtime || null,
      genres: movie.genres.map((g) => g.name),
      poster: ref(POSTER, movie.poster_path),
      background: ref(BACKGROUND, movie.backdrop_path),
    };
  }

  async findSeries(title: string, year: number | undefined, languages: string[]): Promise<TitleMatch | undefined> {
    const search = (y?: number) =>
      this.get<SearchResults<TvResult>>("/search/tv", { query: title, first_air_date_year: y, include_adult: "false" });
    let { results } = await search(year);
    if (results.length === 0 && year !== undefined) ({ results } = await search());
    const best = bestResult(results, title, year, languages, (r) => [r.name, r.original_name], (r) => r.first_air_date);
    if (!best) return undefined;

    const tv = await this.get<TvDetails>(`/tv/${best.id}`);
    return {
      catalogueId: `tmdb:tv:${tv.id}`,
      title: tv.name,
      description: tv.overview || null,
      year: yearOf(tv.first_air_date),
      rating: tv.vote_count ? (tv.vote_average ?? null) : null,
      runtimeMinutes: tv.episode_run_time?.[0] ?? null,
      genres: tv.genres.map((g) => g.name),
      poster: ref(POSTER, tv.poster_path),
      background: ref(BACKGROUND, tv.backdrop_path),
    };
  }

  async season(seriesCatalogueId: string, number: number): Promise<SeasonMatch | undefined> {
    const id = /^tmdb:tv:(\d+)$/.exec(seriesCatalogueId)?.[1];
    if (!id) return undefined;
    const season = await this.get<SeasonDetails>(`/tv/${id}/season/${number}`).catch((error: unknown) => {
      if (error instanceof TmdbError && error.status === 404) return undefined;
      throw error;
    });
    if (!season) return undefined;
    return {
      number,
      name: season.name || null,
      description: season.overview || null,
      poster: ref(POSTER, season.poster_path),
      episodes: season.episodes.map(
        (e): EpisodeMatch => ({
          episode: e.episode_number,
          name: e.name || null,
          description: e.overview || null,
          runtimeMinutes: e.runtime || null,
          thumbnail: ref(THUMBNAIL, e.still_path),
        }),
      ),
    };
  }

  async fetchArtwork(artworkRef: string): Promise<Artwork> {
    const base = await this.imageBase();
    const response = await this.fetch(new URL(artworkRef, base));
    if (!response.ok) throw new TmdbError(response.status, "image");
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type") ?? "image/jpeg",
    };
  }

  /** The image base URL from /configuration, asked for once per start. */
  private imageBase(): Promise<string> {
    this.imageBaseUrl ??= this.get<{ images: { secure_base_url: string } }>("/configuration").then(
      (c) => c.images.secure_base_url,
      () => {
        this.imageBaseUrl = undefined;
        return FALLBACK_IMAGE_BASE_URL;
      },
    );
    return this.imageBaseUrl;
  }

  private async get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(this.apiBaseUrl + path);
    url.searchParams.set("language", "en-US");
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    if (looksLikeReadAccessToken(this.key)) headers.Authorization = `Bearer ${this.key}`;
    else url.searchParams.set("api_key", this.key);

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.fetch(url, { headers });
      } catch {
        throw new TmdbError(0, path); // The cause can carry the URL (and api_key): leave it out.
      }
      if (response.status === 429 && attempt < MAX_RETRIES) {
        const seconds = Number(response.headers.get("retry-after")) || 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, Math.min(seconds, 30) * 1000));
        continue;
      }
      if (!response.ok) throw new TmdbError(response.status, path);
      return (await response.json()) as T;
    }
  }
}

/** An error that names the TMDB path and status only, so the key never reaches a log. */
export class TmdbError extends Error {
  readonly status: number;

  constructor(status: number, path: string) {
    super(status === 0 ? `TMDB could not be reached (${path})` : `TMDB answered ${status} (${path})`);
    this.name = "TmdbError";
    this.status = status;
  }
}

/** API Read Access Tokens are JWTs ("eyJ…", about 200 characters); v3 API keys are 32 hex digits. */
function looksLikeReadAccessToken(key: string): boolean {
  return key.startsWith("eyJ") && key.split(".").length === 3;
}

/**
 * The result whose title (or original title) is the searched one, then whose year is the
 * file's year, then that was made in one of the languages, else the best partial fit; TMDB's
 * own order (popularity and relevance) breaks ties. Each outweighs all that follow it, so a
 * dubbed copy's language never costs it a better title or year. Undefined when there are no results.
 */
function bestResult<R extends { popularity?: number; original_language?: string }>(
  results: R[],
  title: string,
  year: number | undefined,
  languages: string[],
  titlesOf: (r: R) => (string | undefined)[],
  dateOf: (r: R) => string | undefined,
): R | undefined {
  const wanted = normaliseTitle(title);
  const score = (r: R) =>
    (titlesOf(r).some((t) => t && normaliseTitle(t) === wanted) ? 4 : 0) +
    (year !== undefined && yearOf(dateOf(r)) === year ? 2 : 0) +
    (languages.includes(languageOf(r.original_language)) ? 1 : 0);
  return results
    .map((r, i) => ({ r, i, s: score(r) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)[0]?.r;
}

/** TMDB says "cn" for Cantonese; files just say Chinese. */
function languageOf(originalLanguage: string | undefined): string {
  return originalLanguage === "cn" ? "zh" : (originalLanguage ?? "");
}

function yearOf(date: string | undefined | null): number | null {
  const year = date ? Number(date.slice(0, 4)) : NaN;
  return Number.isInteger(year) && year > 0 ? year : null;
}

/** "w500" + "/abc.jpg" → "w500/abc.jpg", resolved against the image base URL when downloading. */
function ref(size: string, path: string | null | undefined): string | null {
  return path ? `${size}${path}` : null;
}

type SearchResults<R> = { results: R[] };
type MovieResult = { id: number; title?: string; original_title?: string; release_date?: string; popularity?: number; original_language?: string };
type TvResult = {
  id: number;
  name?: string;
  original_name?: string;
  first_air_date?: string;
  popularity?: number;
  original_language?: string;
};
type Genre = { id: number; name: string };
type MovieDetails = {
  id: number;
  title: string;
  overview?: string;
  release_date?: string;
  runtime?: number | null;
  vote_average?: number;
  vote_count?: number;
  genres: Genre[];
  poster_path?: string | null;
  backdrop_path?: string | null;
};
type TvDetails = {
  id: number;
  name: string;
  overview?: string;
  first_air_date?: string;
  episode_run_time?: number[];
  vote_average?: number;
  vote_count?: number;
  genres: Genre[];
  poster_path?: string | null;
  backdrop_path?: string | null;
};
type SeasonDetails = {
  name?: string;
  overview?: string;
  poster_path?: string | null;
  episodes: {
    episode_number: number;
    name?: string;
    overview?: string;
    runtime?: number | null;
    still_path?: string | null;
  }[];
};
