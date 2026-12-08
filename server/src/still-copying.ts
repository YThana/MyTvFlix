// Tells whether a video file is still being copied into a Media Folder.
//
// Watching the size and modification time is not enough on Windows: Explorer gives the new
// file its full size up front (filled with zeros) and may not update its modification time
// until the copy is done, so a slow or stalled copy looks finished. Two checks that work on
// any computer cover it:
// - the end of the file is still all zeros: the copy has not reached it yet (a finished
//   video never ends in 64 KiB of zeros);
// - another program has the file open for writing and won't share it (Windows reports this
//   as EBUSY when the Server asks to open it for writing too; it writes nothing).
import { open, type FileHandle } from "node:fs/promises";

/** How much of the end of a file must be zeros for it to count as reserved but not yet written. */
export const RESERVED_TAIL_BYTES = 64 * 1024;

export async function isStillBeingCopied(absolutePath: string, size: number): Promise<boolean> {
  let file: FileHandle;
  try {
    file = await open(absolutePath, "r+");
  } catch (error) {
    if (codeOf(error) === "EBUSY") return true;
    try {
      // Not allowed to write to it (read-only file or drive): reading is all the Server needs.
      file = await open(absolutePath, "r");
    } catch (readError) {
      return codeOf(readError) === "EBUSY";
    }
  }
  try {
    if (size === 0) return false;
    const length = Math.min(RESERVED_TAIL_BYTES, size);
    const tail = Buffer.alloc(length);
    const { bytesRead } = await file.read(tail, 0, length, size - length);
    return bytesRead === length && !tail.some((byte) => byte !== 0);
  } finally {
    await file.close();
  }
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}
