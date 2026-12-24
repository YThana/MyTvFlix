// Library Scanner: walks every Media Folder, parses each video's file name into a
// Movie or Episode (File Name Parser + identity rule), probes each new or changed
// video once, and saves the result in the Library Store. With a Matcher it then
// links Titles to their Matches and fills in Artwork.
import { basename } from "node:path";
import { messageOf } from "./errors.js";
import { findVersions, type Version } from "./media-folder.js";
import { namedLanguages, parseFileName } from "./file-name-parser.js";
import { identityOf, nameIdentityOf } from "./identity.js";
import { languageHints, settleHints } from "./language-hints.js";
import type { LibraryStore, ScannedVersion } from "./library-store.js";
import { mapLimit } from "./map-limit.js";
import type { Matcher, TitleGuess } from "./matcher.js";
import { probeVideo, type ProbeResult } from "./probe.js";
import { isStillBeingCopied } from "./still-copying.js";

const PROBE_CONCURRENCY = 4;

/** How far a scan has got: files whose video has been read, of the files found. */
export type ScanProgress = { filesRead: number; filesFound: number };

export type ScanResult = {
  /** Media Folders that could not be read (e.g. an unplugged drive); their Titles are hidden until they can. */
  unavailable: string[];
  /** New or changed video files left out because they are still being copied in (absolute paths). */
  stillCopying: string[];
};

/**
 * Full scan: afterwards the Library matches what is in the Media Folders, merged into
 * one Library. Titles are saved first with the Matches already known, so the Library is
 * browsable before any new catalogue lookups; new Matches then move their files to the
 * matched Title.
 */
export async function scanLibrary(
  store: LibraryStore,
  mediaFolders: string[],
  matcher?: Matcher,
  onProgress?: (progress: ScanProgress) => void,
): Promise<ScanResult> {
  const unavailable: string[] = [];
  let files: (Version & { mediaFolder: string })[] = [];
  const seen = new Set<string>();
  for (const folder of mediaFolders) {
    let found: Version[];
    try {
      found = await findVersions(folder);
    } catch (error) {
      console.warn(`Can't read the Media Folder ${folder}: ${messageOf(error)}`);
      unavailable.push(folder);
      continue;
    }
    for (const file of found) {
      if (seen.has(file.id)) continue;
      seen.add(file.id);
      files.push({ ...file, mediaFolder: folder });
    }
  }
  const known = store.knownProbes();
  const unchanged = (file: Version) => {
    const before = known.get(file.absolutePath);
    return before?.probe && before.size === file.size && before.modifiedAt === file.modifiedAt ? before.probe : undefined;
  };

  // A new or changed file still being copied in is left out until the copy has finished.
  const copying = await mapLimit(files, PROBE_CONCURRENCY, async (file) =>
    unchanged(file) ? false : isStillBeingCopied(file.absolutePath, file.size),
  );
  const stillCopying = files.filter((_, i) => copying[i]).map((file) => file.absolutePath);
  if (stillCopying.length > 0) files = files.filter((_, i) => !copying[i]);

  let filesRead = 0;
  onProgress?.({ filesRead, filesFound: files.length });
  const probes = await mapLimit(files, PROBE_CONCURRENCY, async (file): Promise<ProbeResult | undefined> => {
    const probe = unchanged(file) ?? (await probeVideo(file.absolutePath));
    onProgress?.({ filesRead: ++filesRead, filesFound: files.length });
    return probe;
  });
  const titles = titleGuesses(files, probes);

  const scanned = (): ScannedVersion[] =>
    files.map((file, i) => {
      const { guess } = titles[i]!;
      const match = matcher?.matchOf(titles[i]!);
      const identity = identityOf(guess, match?.catalogueId);
      return {
        id: file.id,
        path: file.path,
        absolutePath: file.absolutePath,
        fileName: file.fileName,
        size: file.size,
        modifiedAt: file.modifiedAt,
        sidecarSubtitles: file.sidecarSubtitles,
        probe: probes[i],
        title: match
          ? { ...identity.title, kind: match.kind, title: match.title, year: match.year ?? undefined, catalogueId: match.catalogueId }
          : guess.kind === "movie"
            ? { ...identity.title, kind: "movie", title: guess.title, year: guess.year, catalogueId: undefined }
            : { ...identity.title, kind: "series", title: guess.seriesTitle, year: guess.seriesYear, catalogueId: undefined },
        episode:
          guess.kind === "episode" ? { ...identity.episode!, season: guess.season, episode: guess.episode } : undefined,
      };
    });

  // Files in a Media Folder that can't be read are left out like deleted ones, so their Titles
  // are hidden; Matches, Watch Progress and dates added are kept for when it can be read again.
  store.replaceAll(scanned());
  if (!matcher) return { unavailable, stillCopying };
  if (await matcher.matchNew(titles)) store.replaceAll(scanned());
  await matcher.completeLibrary();
  return { unavailable, stillCopying };
}

/** What each file is a Version of, and the languages that Title was probably made in. */
function titleGuesses(files: (Version & { mediaFolder: string })[], probes: (ProbeResult | undefined)[]): TitleGuess[] {
  const titles = files.map((file, i) => ({
    guess: parseFileName(file.path),
    languages: languageHints(namedLanguages(`${basename(file.mediaFolder)}/${file.path}`), probes[i]),
  }));
  const sameName = new Map<string, TitleGuess[]>();
  for (const title of titles) {
    const { key } = nameIdentityOf(title.guess);
    const group = sameName.get(key);
    if (group) group.push(title);
    else sameName.set(key, [title]);
  }
  for (const group of sameName.values()) {
    const settled = settleHints(group.map((t) => t.languages));
    group.forEach((title, i) => (title.languages = settled[i]!));
  }
  return titles;
}
