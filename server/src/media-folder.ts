import { createHash } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";

export const VIDEO_EXTENSIONS = new Set([".mkv", ".mp4", ".avi", ".m4v", ".mov"]);
export const SUBTITLE_EXTENSION = ".srt";

/** A `.srt` file next to a video with the same base name (`Movie.srt`, `Movie.en.srt`, `Movie.eng.srt`). */
export type SidecarSubtitle = {
  /** Position among the Version's sidecar subtitles (in file-name order), used in its URL. */
  number: number;
  fileName: string;
  absolutePath: string;
  /** From the file-name suffix (`en`, `eng`, `pt-br`), or null when the name has none. */
  language: string | null;
};

/** One video file in a Media Folder. */
export type Version = {
  /** Stable id: the same file in the same place (absolute path) always gets the same id. */
  id: string;
  fileName: string;
  /** Path relative to the Media Folder, with "/" separators. */
  path: string;
  absolutePath: string;
  size: number;
  /** Last modification time in milliseconds, to notice a replaced file. */
  modifiedAt: number;
  sidecarSubtitles: SidecarSubtitle[];
};

/**
 * Walks the Media Folder and its subfolders and returns every video file in it,
 * each with the `.srt` files that sit next to it under the same base name.
 */
export async function findVersions(mediaFolder: string): Promise<Version[]> {
  const entries = await readdir(mediaFolder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile() && !entry.name.startsWith("."));
  const subtitles = files.filter((entry) => extname(entry.name).toLowerCase() === SUBTITLE_EXTENSION);
  const versions: Version[] = [];
  for (const entry of files) {
    if (!VIDEO_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
    const absolutePath = join(entry.parentPath, entry.name);
    const path = relative(mediaFolder, absolutePath).split(sep).join("/");
    const { size, mtimeMs } = await stat(absolutePath);
    const sidecarSubtitles = subtitles
      .filter((srt) => srt.parentPath === entry.parentPath)
      .map((srt) => ({ srt, suffix: sidecarSuffix(entry.name, srt.name) }))
      .filter((s): s is { srt: typeof s.srt; suffix: string } => s.suffix !== undefined)
      .sort((a, b) => a.srt.name.localeCompare(b.srt.name))
      .map(({ srt, suffix }, number) => ({
        number,
        fileName: srt.name,
        absolutePath: join(srt.parentPath, srt.name),
        language: languageOf(suffix),
      }));
    versions.push({
      id: versionId(absolutePath),
      fileName: entry.name,
      path,
      absolutePath,
      size,
      modifiedAt: Math.trunc(mtimeMs),
      sidecarSubtitles,
    });
  }
  return versions.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * What a `.srt` file name adds to the video's base name: "" for `Movie.srt`, "en" for
 * `Movie.en.srt`; undefined when the subtitle belongs to another video.
 */
function sidecarSuffix(videoName: string, srtName: string): string | undefined {
  const videoBase = basename(videoName, extname(videoName)).toLowerCase();
  const srtBase = srtName.slice(0, -SUBTITLE_EXTENSION.length).toLowerCase();
  if (srtBase === videoBase) return "";
  return srtBase.startsWith(`${videoBase}.`) ? srtBase.slice(videoBase.length + 1) : undefined;
}

/** `en`, `eng` or `pt-br` from the first part of the suffix (`Movie.en.forced.srt` is English too). */
function languageOf(suffix: string): string | null {
  const tag = suffix.split(".")[0]!;
  return /^[a-z]{2,3}(-[a-z]{2,4})?$/.test(tag) ? tag : null;
}

/** From the absolute path, so files at the same place in two Media Folders are two Versions. */
function versionId(absolutePath: string): string {
  return createHash("sha256").update(absolutePath).digest("base64url").slice(0, 16);
}
