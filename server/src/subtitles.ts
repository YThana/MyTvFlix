// Sidecar subtitles: serves a `.srt` file next to a Version as UTF-8 SubRip.
// Downloaded subtitles are often Windows-1252 or UTF-16, which the TV's player
// would show as garbage, so the Server re-encodes them.
import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";

export async function sendSidecarSubtitle(res: ServerResponse, absolutePath: string): Promise<void> {
  const text = decodeSubtitle(await readFile(absolutePath));
  res.writeHead(200, {
    "Content-Type": "application/x-subrip; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
  });
  res.end(text);
}

/** UTF-8 or UTF-16 when the file says so with a byte-order mark, else UTF-8 if valid, else Windows-1252. */
function decodeSubtitle(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
