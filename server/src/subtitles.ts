// Sidecar subtitles: serves a `.srt` file next to a Version as UTF-8 SubRip.
// Downloaded subtitles are often Windows-1252 or UTF-16, which the TV's player
// would show as garbage, so the Server re-encodes them. The Web App gets them as WebVTT.
import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";

export async function sendSidecarSubtitle(res: ServerResponse, absolutePath: string): Promise<void> {
  const text = await sidecarText(absolutePath);
  res.writeHead(200, {
    "Content-Type": "application/x-subrip; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
  });
  res.end(text);
}

export async function sidecarText(absolutePath: string): Promise<string> {
  return decodeSubtitle(await readFile(absolutePath));
}

/** SubRip as WebVTT, the only subtitles a browser shows, moved by the Version's subtitle timing. */
export function toWebVtt(subRip: string, offsetMs: number): string {
  const cues: string[] = [];
  for (const block of subRip.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => line.includes("-->"));
    const times = at < 0 ? null : /(\d+):(\d+):(\d+)[,.](\d{1,3})\s*-->\s*(\d+):(\d+):(\d+)[,.](\d{1,3})/.exec(lines[at]!);
    if (!times) continue;
    const [start, end] = [times.slice(1, 5), times.slice(5, 9)].map(
      ([h, m, s, ms]) => (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000 + Number(ms!.padEnd(3, "0")) + offsetMs,
    ) as [number, number];
    // Only the styling WebVTT has too: fonts and ASS positions such as {\an8} would show as text.
    const text = lines.slice(at + 1).join("\n").replace(/<(?!\/?[biu]>)[^>\n]*>|\{\\[^}\n]*\}/gi, "").trim();
    if (text && end > 0) cues.push(`${vttTime(Math.max(0, start))} --> ${vttTime(end)}\n${text}`);
  }
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

function vttTime(ms: number): string {
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}.${String(ms % 1000).padStart(3, "0")}`;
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
