// Server settings: the Media Folders and the TMDB key, kept in the Library Store and
// changed on the settings page. Changing them takes effect at once: a new Media Folder
// is watched and scanned, a removed one stops being watched and its Titles leave the
// Library, and a new TMDB key starts matching.
import { readdir, stat } from "node:fs/promises";
import type { Catalogue } from "./catalogue.js";
import type { IntroFinder, IntroSummary } from "./intros.js";
import { isInsideFolder, mediaFolderPath, sameFolder } from "./media-folder-path.js";
import type { LibraryStore } from "./library-store.js";
import type { LibraryUpdates } from "./library-updates.js";
import type { Matcher } from "./matcher.js";

const TMDB_KEY = "tmdb_key";

export type MediaFolderStatus = { path: string; available: boolean };

/** What the settings page shows of the TMDB key: never the key, at most its last 4 characters. */
export type TmdbKeyStatus = { set: boolean; ending: string | null };

export type LibraryStatus = {
  movies: number;
  series: number;
  episodes: number;
  /** Titles the catalogue was asked about and had no Match for. */
  titlesWithoutMatch: number;
  scanning: boolean;
  /** While scanning: files whose video has been read, of the files found. */
  scanProgress: { filesRead: number; filesFound: number } | null;
  /** Video files that could not be read (damaged, or not really a video): rename or replace them. */
  unreadableFiles: { path: string }[];
  /** Files whose Title had no Match in the catalogue, with the Title their name was taken for: rename them. */
  unmatchedFiles: { path: string; title: string }[];
  /** How far the Server has got finding Episodes' Intros (Skip intro). */
  intros: IntroSummary;
};

export class SettingsError extends Error {}

export class ServerSettings {
  private readonly store: LibraryStore;
  private readonly matcher: Matcher;
  private readonly catalogueFor: (key: string) => Catalogue;
  private library: LibraryUpdates | undefined;

  constructor(
    store: LibraryStore,
    matcher: Matcher,
    catalogueFor: (key: string) => Catalogue,
    private readonly intros: IntroFinder,
  ) {
    this.store = store;
    this.matcher = matcher;
    this.catalogueFor = catalogueFor;
    const key = this.tmdbKey();
    if (key) matcher.useCatalogue(catalogueFor(key));
  }

  /** Connects the settings to the running Library updates, which follow every change. */
  follow(library: LibraryUpdates): void {
    this.library = library;
  }

  mediaFolders(): string[] {
    return this.store.mediaFolders();
  }

  mediaFolderStatus(): MediaFolderStatus[] {
    const unavailable = this.library?.status().unavailable ?? [];
    return this.mediaFolders().map((path) => ({ path, available: !unavailable.includes(path) }));
  }

  /**
   * Adds a Media Folder: a full path to a readable folder that is not already part of
   * the Library. Its contents are scanned and watched from now on.
   * @throws SettingsError explaining what is wrong with the path
   */
  async addMediaFolder(input: string): Promise<string> {
    const path = await validFolder(input);
    for (const existing of this.mediaFolders()) {
      if (sameFolder(existing, path)) throw new SettingsError(`${path} is already a Media Folder.`);
      if (isInsideFolder(path, existing)) throw new SettingsError(`${path} is already part of the Media Folder ${existing}.`);
      if (isInsideFolder(existing, path)) {
        throw new SettingsError(`${path} contains the Media Folder ${existing}: remove that one first.`);
      }
    }
    this.store.addMediaFolder(path);
    console.log(`Media Folder added: ${path}`);
    this.libraryChanged();
    return path;
  }

  /** Removes a Media Folder: its Titles leave the Library. Returns false when it was not one. */
  removeMediaFolder(path: string): boolean {
    if (!this.store.removeMediaFolder(path)) return false;
    console.log(`Media Folder removed: ${path}`);
    this.libraryChanged();
    return true;
  }

  tmdbKeyStatus(): TmdbKeyStatus {
    const key = this.tmdbKey();
    return { set: key !== undefined, ending: key && key.length >= 16 ? key.slice(-4) : null };
  }

  /** Saves the TMDB key (an empty one removes it) and starts matching with it. The key is never logged. */
  setTmdbKey(input: string): void {
    const key = input.trim() || undefined;
    if (key === this.tmdbKey()) return;
    if (key && /\s/.test(key)) throw new SettingsError("A TMDB key has no spaces in it: paste just the key.");
    this.store.saveSetting(TMDB_KEY, key);
    this.matcher.useCatalogue(key ? this.catalogueFor(key) : undefined);
    console.log(key ? "TMDB key saved: matching Titles in TMDB." : "TMDB key removed: Titles are no longer matched.");
    if (key) this.rescan();
  }

  status(): LibraryStatus {
    const scan = this.library?.status();
    return {
      ...this.store.counts(),
      titlesWithoutMatch: this.store.titlesWithoutMatch(),
      scanning: scan?.scanning ?? false,
      scanProgress: scan?.progress ?? null,
      unreadableFiles: this.store.unreadableFiles(),
      unmatchedFiles: this.store.unmatchedFiles(),
      intros: this.intros.summary(),
    };
  }

  private tmdbKey(): string | undefined {
    return this.store.setting(TMDB_KEY);
  }

  private libraryChanged(): void {
    this.library?.setMediaFolders(this.mediaFolders()).catch((error: unknown) => console.error("Library scan failed:", error));
  }

  private rescan(): void {
    this.library?.rescan().catch((error: unknown) => console.error("Library scan failed:", error));
  }
}

/** The folder a typed or pasted path names, as an absolute path, if it is a folder the Server can read. */
async function validFolder(input: string): Promise<string> {
  // Windows Explorer's "Copy as path" adds quotes; "~" is the home folder on the Mac.
  const text = input.trim().replace(/^"(.*)"$/, "$1").trim();
  if (!text) throw new SettingsError("Type or paste the full path of a folder.");
  const path = mediaFolderPath(text);
  if (path === undefined) {
    throw new SettingsError(`Give the full path of the folder (for example D:\\Movies or /Users/you/Movies), not "${text}".`);
  }
  const isFolder = await stat(path).then((s) => s.isDirectory(), () => undefined);
  if (isFolder === undefined) throw new SettingsError(`There is no folder at ${path}.`);
  if (!isFolder) throw new SettingsError(`${path} is a file, not a folder.`);
  await readdir(path).catch(() => {
    throw new SettingsError(`The Server is not allowed to read ${path}.`);
  });
  return path;
}
