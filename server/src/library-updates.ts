// Library updates: keeps the Library in step with the Media Folders while the Server runs.
//
// - On start, a full rescan reconciles the database with the folders (changes made while
//   the Server was off).
// - Then every Media Folder is watched. Changes are collected, and once nothing has changed
//   for a while and every changed file has stopped growing (a large copy has finished), the
//   Library is rescanned with scanLibrary(). Unchanged files are not probed again, so a
//   rescan is cheap, and the identity rule gives a moved or renamed file its old Movie or
//   Episode id.
// - Adding or removing a Media Folder (settings page) starts or stops watching it and
//   rescans, so its Titles join or leave the Library.
// - Rescans never overlap: changes seen during one lead to one more afterwards.
// - Every few seconds each Media Folder is checked for whether it can be read; when that changes
//   (a drive unplugged or plugged back in), the Library is rescanned and a returning folder is
//   watched again. Watchers can't be relied on for this: a watched folder that disappears or
//   becomes unreadable may send no event at all (and on Linux, Node's watcher can't tell).
import { watch, type FSWatcher } from "node:fs";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, sep } from "node:path";
import { scanLibrary, type ScanProgress } from "./library-scanner.js";
import type { LibraryStore } from "./library-store.js";
import type { Matcher } from "./matcher.js";
import { VIDEO_EXTENSIONS } from "./media-folder.js";
import { isStillBeingCopied } from "./still-copying.js";

export type LibraryUpdatesOptions = {
  /**
   * How long the Media Folders must stay quiet, and changed files keep the same size,
   * before a change is picked up. A change shows up after 2–3 times this. Default 5 s.
   */
  settleMs?: number;
  /** A folder inside a Media Folder whose changes are not Library changes (the Server's own data folder). */
  ignoreFolder?: string;
  /** Links Titles to Matches and fills in Artwork after each rescan. */
  matcher?: Matcher;
  /** How often each Media Folder is checked for whether it can be read. Default 5 s. */
  availabilityCheckMs?: number;
  /** Called after each rescan is saved, for slower work on the Library (finding Intros) that the rescan doesn't wait for. */
  afterScan?: () => void;
};

export type LibraryUpdates = {
  /** Resolves when the startup rescan has been saved to the Library. */
  ready: Promise<void>;
  /** Watches exactly these Media Folders from now on, and rescans the Library. Resolves when the rescan is saved. */
  setMediaFolders: (mediaFolders: string[]) => Promise<void>;
  /** Rescans every Media Folder (e.g. after a TMDB key is set, to start matching). Resolves when saved. */
  rescan: () => Promise<void>;
  /** Whether a scan is running and how far it has got; which Media Folders could not be read at the last scan. */
  status: () => { scanning: boolean; progress: ScanProgress | null; unavailable: string[] };
  close: () => Promise<void>;
};

const DEFAULT_SETTLE_MS = 5_000;
const DEFAULT_AVAILABILITY_CHECK_MS = 5_000;
/** After a Media Folder can't be watched (e.g. its drive was unplugged), try again this often. */
const REWATCH_MS = 30_000;

/** Rescans the Media Folders now and whenever their contents change, until closed. */
export function keepLibraryUpdated(
  store: LibraryStore,
  initialMediaFolders: string[],
  options: LibraryUpdatesOptions = {},
): LibraryUpdates {
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;

  let closed = false;
  let mediaFolders = [...initialMediaFolders];
  const watchers = new Map<string, FSWatcher | undefined>();
  let timer: NodeJS.Timeout | undefined;
  /** Absolute paths that changed since the last rescan. */
  const changed = new Set<string>();
  /** Size and modification time of the changed paths at the previous check. */
  let lastSnapshot: Map<string, FileState> | undefined;
  /** Counts change events, to notice changes that arrive while checking. */
  let generation = 0;
  let progress: ScanProgress | null = null;
  let unavailable: string[] = [];

  // Rescans run one at a time; a request during a rescan runs one more afterwards.
  let scanning: Promise<void> | undefined;
  let rescanAgain = false;
  function rescan(): Promise<void> {
    if (scanning) {
      rescanAgain = true;
      return scanning;
    }
    scanning = (async () => {
      try {
        do {
          rescanAgain = false;
          const result = await scanLibrary(store, mediaFolders, options.matcher, (p) => (progress = p));
          unavailable = result.unavailable;
          // Files left out because they were still being copied: keep checking them, and
          // rescan once they have finished.
          if (result.stillCopying.length > 0 && !closed) {
            for (const path of result.stillCopying) changed.add(path);
            settleLater();
          }
        } while (rescanAgain && !closed);
        if (!closed) options.afterScan?.();
      } finally {
        scanning = undefined;
        progress = null;
      }
    })();
    return scanning;
  }

  function startWatching(folder: string): void {
    if (closed || !mediaFolders.includes(folder)) return;
    const ignored = ignoredPrefix(folder, options.ignoreFolder);
    try {
      const watcher = watch(folder, { recursive: true }, (_event, file) => onChange(folder, ignored, file));
      watchers.set(folder, watcher);
      watcher.on("error", (error) => {
        console.error(`Stopped watching the Media Folder ${folder}:`, error);
        watcher.close();
        watchers.set(folder, undefined);
        retryWatching(folder);
      });
    } catch (error) {
      console.error(`Can't watch the Media Folder ${folder}:`, error);
      watchers.set(folder, undefined);
      retryWatching(folder);
    }
  }

  function stopWatching(folder: string): void {
    watchers.get(folder)?.close();
    watchers.delete(folder);
  }

  function retryWatching(folder: string): void {
    if (closed) return;
    setTimeout(() => {
      if (!watchers.has(folder) || watchers.get(folder)) return; // Removed meanwhile, or already watched again.
      startWatching(folder);
      onChange(folder, undefined, null); // Catch up on whatever happened while not watching.
    }, REWATCH_MS).unref();
  }

  function onChange(folder: string, ignored: string | undefined, file: string | Buffer | null): void {
    if (closed) return;
    const path = file === null ? "" : String(file);
    if (basename(path).startsWith(".")) return; // .DS_Store, ._ files, hidden partial downloads
    if (ignored !== undefined && (path === ignored || path.startsWith(ignored + sep))) return;
    changed.add(join(folder, path));
    generation++;
    settleLater();
  }

  function settleLater(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void settle(), settleMs);
  }

  /** Rescans once the changed files have stopped changing; otherwise checks again later. */
  async function settle(): Promise<void> {
    const seen = generation;
    const snapshot = await snapshotOf([...changed]);
    if (closed || seen !== generation) return; // More changes came in: their timer is already set.
    // Size and modification time can stay the same while a copy goes on (Windows Explorer),
    // so a file whose reserved end has not been written yet is not settled either.
    const settled = lastSnapshot !== undefined && sameSnapshot(snapshot, lastSnapshot) && !(await anyStillCopying(snapshot));
    if (closed || seen !== generation) return;
    if (settled) {
      changed.clear();
      lastSnapshot = undefined;
      rescan().catch((error: unknown) => console.error("Library update failed:", error));
    } else {
      lastSnapshot = snapshot;
      settleLater();
    }
  }

  /**
   * A Media Folder that became readable, or stopped being readable, since the last scan: rescan, so its
   * Titles leave or come back. A returning folder is watched afresh (its old watcher may be dead).
   */
  async function checkAvailability(): Promise<void> {
    if (closed || scanning) return;
    const folders = [...mediaFolders];
    const readable = await Promise.all(folders.map((folder) => access(folder, constants.R_OK | constants.X_OK).then(() => true, () => false)));
    if (closed || scanning) return;
    const back = folders.filter((folder, i) => readable[i] && unavailable.includes(folder));
    const gone = folders.filter((folder, i) => !readable[i] && !unavailable.includes(folder));
    if (back.length === 0 && gone.length === 0) return;
    for (const folder of back) {
      stopWatching(folder);
      startWatching(folder);
    }
    rescan().catch((error: unknown) => console.error("Library update failed:", error));
  }
  const availability = setInterval(() => void checkAvailability(), options.availabilityCheckMs ?? DEFAULT_AVAILABILITY_CHECK_MS);
  availability.unref();

  for (const folder of mediaFolders) startWatching(folder);
  const ready = rescan();

  return {
    ready,
    rescan,
    setMediaFolders: (folders) => {
      const before = mediaFolders;
      mediaFolders = [...folders];
      for (const folder of before) if (!mediaFolders.includes(folder)) stopWatching(folder);
      for (const folder of mediaFolders) if (!before.includes(folder)) startWatching(folder);
      return rescan();
    },
    status: () => ({ scanning: scanning !== undefined, progress, unavailable: [...unavailable] }),
    close: async () => {
      closed = true;
      clearTimeout(timer);
      clearInterval(availability);
      for (const folder of [...watchers.keys()]) stopWatching(folder);
      await scanning?.catch(() => {});
    },
  };
}

type FileState = { size: number; modifiedAt: number; isFile: boolean } | "gone";

async function snapshotOf(paths: string[]): Promise<Map<string, FileState>> {
  const entries = await Promise.all(
    paths.map(async (path) => {
      const state = await stat(path).then(
        (s): FileState => ({ size: s.size, modifiedAt: s.mtimeMs, isFile: s.isFile() }),
        (): FileState => "gone",
      );
      return [path, state] as const;
    }),
  );
  return new Map(entries);
}

function sameState(a: FileState | undefined, b: FileState | undefined): boolean {
  if (a === undefined || b === undefined || a === "gone" || b === "gone") return a === b;
  return a.size === b.size && a.modifiedAt === b.modifiedAt;
}

/** Whether any changed video file is still being copied in. */
async function anyStillCopying(snapshot: Map<string, FileState>): Promise<boolean> {
  const checks = [...snapshot]
    .filter(([path, state]) => state !== "gone" && state.isFile && VIDEO_EXTENSIONS.has(extname(path).toLowerCase()))
    .map(([path, state]) => isStillBeingCopied(path, (state as Exclude<FileState, "gone">).size));
  return (await Promise.all(checks)).some(Boolean);
}

function sameSnapshot(a: Map<string, FileState>, b: Map<string, FileState>): boolean {
  if (a.size !== b.size) return false;
  for (const [path, state] of a) if (!sameState(state, b.get(path))) return false;
  return true;
}

/** The ignored folder as a path relative to the Media Folder, if it is inside it. */
function ignoredPrefix(mediaFolder: string, folder: string | undefined): string | undefined {
  if (!folder) return undefined;
  const path = relative(mediaFolder, folder);
  return path && !path.startsWith("..") && !isAbsolute(path) ? path : undefined;
}
