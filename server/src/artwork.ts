// Artwork cache: Artwork images kept in the Server's data folder, so each one is
// downloaded from the catalogue once and browsing works while the internet is down.
// Also grabs a frame from a video (bundled ffmpeg) as the picture of a Title with no
// catalogue poster, and of an Episode with no catalogue thumbnail.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Catalogue } from "./catalogue.js";
import type { ArtworkRow, LibraryStore, VersionRow } from "./library-store.js";
import { ffmpegBinary } from "./probe.js";

/** URL path of an Artwork image in the API. */
export function artworkUrl(id: string): string {
  return `/v1/artwork/${id}`;
}

export function catalogueSource(ref: string): string {
  return `catalogue:${ref}`;
}

export class ArtworkCache {
  private readonly store: LibraryStore;
  /** Folder the image files are kept in. */
  readonly folder: string;

  constructor(store: LibraryStore, folder: string) {
    this.store = store;
    this.folder = folder;
  }

  /** Downloads one catalogue Artwork image, unless it was downloaded before. */
  async download(catalogue: Catalogue, ref: string): Promise<void> {
    const source = catalogueSource(ref);
    if (this.store.artworkFrom(source)) return;
    const { bytes, contentType } = await catalogue.fetchArtwork(ref);
    const id = artworkId(source);
    const file = `${id}${extensionOf(contentType)}`;
    await mkdir(this.folder, { recursive: true });
    await writeFile(join(this.folder, file), bytes);
    this.store.saveArtwork({ id, source, file, contentType });
  }

  /**
   * Grabs a frame at 10% into a Version as a JPEG picture, saved as the Artwork of [source]
   * (`frameSource` for a Title's picture, `episodeFrameSource` for an Episode's thumbnail).
   */
  async grabFrame(source: string, version: VersionRow): Promise<void> {
    const ffmpeg = ffmpegBinary();
    if (!ffmpeg) throw new Error("No ffmpeg binary for this platform");
    const id = artworkId(source);
    const file = `${id}.jpg`;
    const target = join(this.folder, file);
    await mkdir(this.folder, { recursive: true });
    const at = (version.durationSeconds ?? 0) * 0.1;
    await new Promise<void>((resolve, reject) => {
      execFile(
        ffmpeg,
        [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          "-ss", at.toFixed(2), "-i", version.absolutePath,
          "-frames:v", "1", "-vf", "scale='min(780,iw)':-2", "-q:v", "3", "-f", "image2", target,
        ],
        { timeout: 60_000, windowsHide: true },
        (error, _stdout, stderr) => (error ? reject(new Error(`Frame grab failed: ${String(stderr).trim()}`)) : resolve()),
      );
    });
    const grabbed = await stat(target).then((s) => s.size > 0, () => false);
    if (!grabbed) {
      await rm(target, { force: true });
      throw new Error(`Frame grab produced no picture: ${version.path}`);
    }
    this.store.saveArtwork({ id, source, file, contentType: "image/jpeg" });
  }

  /** Where an Artwork image's file is, for serving it. */
  pathOf(artwork: ArtworkRow): string {
    return join(this.folder, artwork.file);
  }
}

function artworkId(source: string): string {
  return createHash("sha256").update(source).digest("base64url").slice(0, 22);
}

function extensionOf(contentType: string): string {
  if (/png/i.test(contentType)) return ".png";
  if (/webp/i.test(contentType)) return ".webp";
  if (/svg/i.test(contentType)) return ".svg";
  return ".jpg";
}
