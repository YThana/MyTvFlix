import { createReadStream } from "node:fs";
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { extname } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Version } from "./media-folder.js";

const CONTENT_TYPES: Record<string, string> = {
  ".mkv": "video/x-matroska",
  ".mp4": "video/mp4",
  ".m4v": "video/x-m4v",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
};

/**
 * Serves a Version's file as it is (never converted), honouring a single
 * HTTP byte range so the player can seek.
 */
export async function streamVersion(
  req: IncomingMessage,
  res: ServerResponse,
  version: Pick<Version, "fileName" | "absolutePath" | "size">,
): Promise<void> {
  const size = version.size;
  const headers: OutgoingHttpHeaders = {
    "Content-Type": CONTENT_TYPES[extname(version.fileName).toLowerCase()] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
  };

  const range = parseRange(req.headers.range, size);
  if (range === "unsatisfiable") {
    res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` });
    return void res.end();
  }

  const { start, end } = range ?? { start: 0, end: size - 1 };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  headers["Content-Length"] = size === 0 ? 0 : end - start + 1;
  res.writeHead(range ? 206 : 200, headers);

  if (req.method === "HEAD" || size === 0) return void res.end();
  try {
    await pipeline(createReadStream(version.absolutePath, { start, end }), res);
  } catch (error) {
    // The player closing the connection mid-file (e.g. to seek) is normal.
    if ((error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE") throw error;
  }
}

type ByteRange = { start: number; end: number };

/**
 * Parses a `Range: bytes=…` header. Returns undefined when the whole file
 * should be sent (no header, a malformed one, or several ranges).
 */
function parseRange(header: string | undefined, size: number): ByteRange | "unsatisfiable" | undefined {
  if (!header) return undefined;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return undefined;
  const [, first, last] = match;

  if (first === "" && last === "") return undefined;
  if (first === "") {
    // Suffix range: the last N bytes.
    const length = Number(last);
    if (length === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - length), end: size - 1 };
  }

  const start = Number(first);
  if (start >= size) return "unsatisfiable";
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (end < start) return undefined;
  return { start, end };
}
