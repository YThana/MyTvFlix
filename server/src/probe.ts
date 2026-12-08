// Probes a video file for its duration, resolution and audio/subtitle tracks.
//
// Uses the bundled ffmpeg (ffmpeg-static) and reads the stream summary it prints
// for its input. Only reads the file; never converts it. Swapping this for a
// bundled ffprobe later only touches this module.
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { isSea } from "node:sea";
import ffmpegPath from "ffmpeg-static";

export type AudioTrack = { language: string | null; codec: string; channels: number | null };
export type SubtitleTrack = { language: string | null; codec: string };

export type ProbeResult = {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  audioTracks: AudioTrack[];
  subtitleTracks: SubtitleTrack[];
};

/**
 * The bundled ffmpeg, used for probing and frame grabs only: MYTVFLIX_FFMPEG if set; in
 * the packaged Server (MyTvFlix.exe), the ffmpeg next to it; otherwise ffmpeg-static's.
 */
export function ffmpegBinary(): string | undefined {
  if (process.env.MYTVFLIX_FFMPEG) return process.env.MYTVFLIX_FFMPEG;
  if (isSea()) return join(dirname(process.execPath), process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  return (ffmpegPath as unknown as string | null) || undefined;
}

/** Returns undefined when the file can't be read as a video. */
export function probeVideo(absolutePath: string): Promise<ProbeResult | undefined> {
  const ffmpeg = ffmpegBinary();
  if (!ffmpeg) return Promise.reject(new Error("No ffmpeg binary for this platform"));
  return new Promise((resolve) => {
    // With no output file ffmpeg prints the input's streams and exits with an error: expected.
    execFile(ffmpeg, ["-hide_banner", "-nostdin", "-i", absolutePath], { timeout: 30_000, windowsHide: true }, (_error, _stdout, stderr) => {
      resolve(parseStreamSummary(String(stderr)));
    });
  });
}

function parseStreamSummary(text: string): ProbeResult | undefined {
  if (!/^Input #0/m.test(text)) return undefined;
  const result: ProbeResult = { durationSeconds: null, width: null, height: null, audioTracks: [], subtitleTracks: [] };

  const duration = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(text);
  if (duration) result.durationSeconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);

  for (const line of text.split("\n")) {
    const stream = /^\s*Stream #\d+:\d+(?:\[\w+\])?(?:\((\w+)\))?: (Video|Audio|Subtitle): (\w+)(.*)$/.exec(line);
    if (!stream) continue;
    const [, language, type, codec, rest] = stream as unknown as [string, string | undefined, string, string, string];
    const lang = language && language !== "und" ? language : null;
    if (type === "Video") {
      if (result.width !== null || /attached pic/.test(rest)) continue;
      const size = /,\s(\d{2,5})x(\d{2,5})\b/.exec(rest);
      if (size) {
        result.width = Number(size[1]);
        result.height = Number(size[2]);
      }
    } else if (type === "Audio") {
      result.audioTracks.push({ language: lang, codec, channels: channelCount(rest) });
    } else {
      result.subtitleTracks.push({ language: lang, codec });
    }
  }
  return result;
}

function channelCount(details: string): number | null {
  const layout = details.split(",").map((s) => s.trim())[2];
  if (!layout) return null;
  if (layout.startsWith("mono")) return 1;
  if (layout.startsWith("stereo")) return 2;
  const surround = /^(\d+)\.(\d+)/.exec(layout);
  if (surround) return Number(surround[1]) + Number(surround[2]);
  const count = /^(\d+) channels/.exec(layout);
  return count ? Number(count[1]) : null;
}
