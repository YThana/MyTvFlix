// In-memory fake of the Catalogue port with canned Matches, so seam-1 tests never
// touch the network. Titles are found by any of their known names (compared
// case- and punctuation-insensitively) and, when the entry has one, the year.
import type { Artwork, Catalogue, SeasonMatch, TitleMatch } from "../src/catalogue.js";

export type FakeTitle = TitleMatch & {
  /** Names a file may be called by; the catalogue title is always one of them. */
  aliases?: string[];
};

export class FakeCatalogue implements Catalogue {
  /** While true, every call fails as if the internet were down. */
  offline = false;
  /** Artwork downloads made, by ref. */
  readonly artworkFetches: string[] = [];

  private readonly movies: FakeTitle[] = [];
  private readonly series: FakeTitle[] = [];
  private readonly seasons = new Map<string, SeasonMatch>();
  private readonly artwork = new Map<string, Artwork>();

  addMovie(movie: FakeTitle): this {
    this.movies.push(movie);
    return this;
  }

  addSeries(series: FakeTitle, seasons: SeasonMatch[] = []): this {
    this.series.push(series);
    for (const season of seasons) this.seasons.set(`${series.catalogueId}/${season.number}`, season);
    return this;
  }

  /** Makes an Artwork ref downloadable; returns its bytes. */
  addArtwork(ref: string, contentType = "image/jpeg"): Uint8Array {
    const bytes = new TextEncoder().encode(`artwork ${ref}`);
    this.artwork.set(ref, { bytes, contentType });
    return bytes;
  }

  async findMovie(title: string, year: number | undefined): Promise<TitleMatch | undefined> {
    return this.find(this.movies, title, year);
  }

  async findSeries(title: string, year: number | undefined): Promise<TitleMatch | undefined> {
    return this.find(this.series, title, year);
  }

  async season(seriesCatalogueId: string, number: number): Promise<SeasonMatch | undefined> {
    this.failIfOffline();
    return this.seasons.get(`${seriesCatalogueId}/${number}`);
  }

  async fetchArtwork(ref: string): Promise<Artwork> {
    this.failIfOffline();
    this.artworkFetches.push(ref);
    const artwork = this.artwork.get(ref);
    if (!artwork) throw new Error(`404 ${ref}`);
    return artwork;
  }

  private find(titles: FakeTitle[], name: string, year: number | undefined): TitleMatch | undefined {
    this.failIfOffline();
    const found = titles.find(
      (t) =>
        [t.title, ...(t.aliases ?? [])].some((n) => simplify(n) === simplify(name)) &&
        (year === undefined || t.year === null || t.year === year),
    );
    if (!found) return undefined;
    const { aliases: _, ...match } = found;
    return match;
  }

  private failIfOffline(): void {
    if (this.offline) throw new TypeError("fetch failed");
  }
}

function simplify(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** A matched Movie with every detail filled in; override what the test cares about. */
export function movieMatch(fields: Partial<FakeTitle> & Pick<TitleMatch, "catalogueId" | "title">): FakeTitle {
  return {
    description: null,
    year: null,
    rating: null,
    runtimeMinutes: null,
    genres: [],
    poster: null,
    background: null,
    ...fields,
  };
}
