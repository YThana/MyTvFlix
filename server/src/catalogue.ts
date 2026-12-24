// Catalogue port: what the Matcher needs from the online catalogue (TMDB in
// production, see tmdb-catalogue.ts; an in-memory fake in tests). All text is
// English. Artwork is referred to by an opaque `ArtworkRef` the same Catalogue
// can download with `fetchArtwork`.

/** Opaque reference to one Artwork image in the catalogue (for TMDB: size and file path, e.g. "w500/abc.jpg"). */
export type ArtworkRef = string;

/** Details shared by a matched Movie and a matched Series. */
export type TitleMatch = {
  /** The catalogue's id, unique across Movies and Series (e.g. "tmdb:movie:603"). */
  catalogueId: string;
  title: string;
  description: string | null;
  year: number | null;
  /** Average rating out of 10. */
  rating: number | null;
  /** Running time of a Movie, or the usual length of an Episode of a Series. */
  runtimeMinutes: number | null;
  genres: string[];
  poster: ArtworkRef | null;
  background: ArtworkRef | null;
};

export type SeasonMatch = {
  number: number;
  name: string | null;
  description: string | null;
  poster: ArtworkRef | null;
  episodes: EpisodeMatch[];
};

export type EpisodeMatch = {
  episode: number;
  name: string | null;
  description: string | null;
  runtimeMinutes: number | null;
  thumbnail: ArtworkRef | null;
};

export type Artwork = { bytes: Uint8Array; contentType: string };

export interface Catalogue {
  /**
   * The best Match for a Movie's clean title and (optional) year, or undefined when there is none.
   * Of entries that fit equally well, one made in one of `languages` (ISO 639-1; may be empty)
   * wins; when none was, the best one is still the Match (the file may be a dubbed copy).
   */
  findMovie(title: string, year: number | undefined, languages: string[]): Promise<TitleMatch | undefined>;
  /** The best Match for a Series' title (and optional first-air year), chosen like a Movie's. */
  findSeries(title: string, year: number | undefined, languages: string[]): Promise<TitleMatch | undefined>;
  /** Season and Episode details of a matched Series, or undefined if the catalogue has no such Season. */
  season(seriesCatalogueId: string, number: number): Promise<SeasonMatch | undefined>;
  fetchArtwork(ref: ArtworkRef): Promise<Artwork>;
}
