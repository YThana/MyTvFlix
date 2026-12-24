// Matcher: links each Title to its Match in the online catalogue (through the
// Catalogue port), fetches Season and Episode details of matched Series, downloads
// their Artwork once, and grabs a frame from the video for Titles with no poster
// and Episodes with no thumbnail.
// Every result is saved in the Library Store, so nothing is looked up twice and the
// Library keeps its Artwork and details while the internet is down.
import type { ArtworkCache } from "./artwork.js";
import type { Catalogue } from "./catalogue.js";
import { messageOf } from "./errors.js";
import type { FileNameGuess } from "./file-name-parser.js";
import { lookupKeyOf, nameIdentityOf, titleKindOf } from "./identity.js";
import { episodeFrameSource, frameSource, type LibraryStore, type MatchRow } from "./library-store.js";
import { mapLimit } from "./map-limit.js";

const CATALOGUE_CONCURRENCY = 4;
const FRAME_GRAB_CONCURRENCY = 2;
/** A Title the catalogue had no Match for is looked up again after this long. */
const RETRY_NO_MATCH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** What a file's name says it is, and the languages it was probably made in (see language-hints.ts). */
export type TitleGuess = { guess: FileNameGuess; languages: string[] };

export class Matcher {
  private readonly store: LibraryStore;
  private readonly artwork: ArtworkCache;
  /** Without a Catalogue (no TMDB key yet) nothing is matched and every Title gets a frame grab. */
  private catalogue: Catalogue | undefined;

  constructor(store: LibraryStore, artwork: ArtworkCache, catalogue: Catalogue | undefined) {
    this.store = store;
    this.artwork = artwork;
    this.catalogue = catalogue;
  }

  /** Switches catalogue, e.g. when a TMDB key is set or changed on the settings page; the next scan uses it. */
  useCatalogue(catalogue: Catalogue | undefined): void {
    this.catalogue = catalogue;
  }

  /**
   * The Match a parsed file's Title has from an earlier lookup, without going online. Until a
   * lookup with its languages has been made, one by name alone counts: a Library matched before
   * languages were looked at keeps its Matches while the internet is down.
   */
  matchOf({ guess, languages }: TitleGuess): MatchRow | undefined {
    const lookup = this.store.lookup(lookupKeyOf(guess, languages)) ?? this.store.lookup(nameIdentityOf(guess).key);
    const catalogueId = lookup?.catalogueId;
    return catalogueId ? this.store.match(catalogueId) : undefined;
  }

  /**
   * Looks up in the catalogue every Title that has not been looked up yet (or had no
   * Match a while ago). Returns true when a Match was found or dropped. A failed lookup
   * (e.g. no internet) is not saved, so it is tried again on the next scan.
   */
  async matchNew(titles: TitleGuess[], now = Date.now()): Promise<boolean> {
    const catalogue = this.catalogue;
    if (!catalogue) return false;
    const toLookUp = new Map<string, TitleGuess>();
    for (const title of titles) {
      const key = lookupKeyOf(title.guess, title.languages);
      const before = this.store.lookup(key);
      const due = !before || (before.catalogueId === null && now - before.checkedAt > RETRY_NO_MATCH_AFTER_MS);
      if (due && !toLookUp.has(key)) toLookUp.set(key, title);
    }

    let changed = false;
    await mapLimit([...toLookUp], CATALOGUE_CONCURRENCY, async ([key, title]) => {
      const { guess, languages } = title;
      const name = guess.kind === "movie" ? guess.title : guess.seriesTitle;
      try {
        const match =
          guess.kind === "movie"
            ? await catalogue.findMovie(guess.title, guess.year, languages)
            : await catalogue.findSeries(guess.seriesTitle, guess.seriesYear, languages);
        const before = this.matchOf(title);
        this.store.saveLookup(key, titleKindOf(guess), match, now);
        if (match || before) changed = true;
      } catch (error) {
        console.warn(`Catalogue lookup for "${name}" failed, will retry on the next scan: ${messageOf(error)}`);
      }
    });
    return changed;
  }

  /**
   * Fills in what the Library still lacks: Season and Episode details of matched
   * Series, Artwork not downloaded yet, and a frame grab for each Title with no poster
   * and each Episode with no thumbnail.
   */
  async completeLibrary(): Promise<void> {
    const catalogue = this.catalogue;
    if (catalogue) {
      await mapLimit(this.store.seasonsWithoutDetails(), CATALOGUE_CONCURRENCY, async ({ catalogueId, number }) => {
        try {
          const season = await catalogue.season(catalogueId, number);
          this.store.saveSeasonDetails(
            catalogueId,
            season ?? { number, name: null, description: null, poster: null, episodes: [] },
          );
        } catch (error) {
          console.warn(`Catalogue Season ${number} of ${catalogueId} failed: ${messageOf(error)}`);
        }
      });
      await mapLimit(this.store.artworkRefsNotDownloaded(), CATALOGUE_CONCURRENCY, async (ref) => {
        try {
          await this.artwork.download(catalogue, ref);
        } catch (error) {
          console.warn(`Artwork download failed, will retry on the next scan: ${messageOf(error)}`);
        }
      });
    }
    await mapLimit(this.store.titlesWithoutPicture(), FRAME_GRAB_CONCURRENCY, async ({ titleId, version }) => {
      try {
        await this.artwork.grabFrame(frameSource(titleId), version);
      } catch (error) {
        console.warn(`No picture for ${version.path}: ${messageOf(error)}`);
      }
    });
    await mapLimit(this.store.episodesWithoutThumbnail(), FRAME_GRAB_CONCURRENCY, async ({ episodeId, version }) => {
      try {
        await this.artwork.grabFrame(episodeFrameSource(episodeId), version);
      } catch (error) {
        console.warn(`No thumbnail for ${version.path}: ${messageOf(error)}`);
      }
    });
  }
}
