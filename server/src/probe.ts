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

/** How the picture is encoded, for the Web App (see playback.ts): e.g. h264 and yuv420p. */
export type VideoFormat = { codec: string; pixelFormat: string | null };

/** The format of the file's video (not of a cover picture in it); undefined when it has none, or can't be read. */
export function videoFormatOf(absolutePath: string): Promise<VideoFormat | undefined> {
  return new Promise((resolve) => {
    execFile(requireFfmpeg(), ["-hide_banner", "-nostdin", "-i", absolutePath], { timeout: 30_000, windowsHide: true }, (_error, _stdout, stderr) => {
      for (const line of String(stderr).split("\n")) {
        const codec = /^\s*Stream #\d+:\d+.*?: Video: (\w+)/.exec(line)?.[1];
        if (!codec || /attached pic/.test(line)) continue;
        return resolve({ codec, pixelFormat: /, ((?:yuv|gray|gbr|rgb|nv|p0)\w*)/.exec(line)?.[1] ?? null });
      }
      resolve(undefined);
    });
  });
}

/**
 * When each keyframe of the file's video is shown, in seconds: where playback can start and be cut.
 * Reads through the file without decoding it (about a second for a 1.5 GB film on an SSD).
 */
export function keyframesOf(absolutePath: string): Promise<number[]> {
  const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-copyts", "-discard:v", "nokey", "-i", absolutePath];
  args.push("-map", "0:V:0", "-c", "copy", "-bsf:v", "noise=drop=not(key)", "-f", "framecrc", "-");
  return new Promise((resolve, reject) => {
    execFile(requireFfmpeg(), args, { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 256 * 1024 * 1024 }, (error, stdout) => {
      if (error) return reject(error);
      const timeBase = /^#tb 0: (\d+)\/(\d+)/m.exec(stdout);
      if (!timeBase) return resolve([]);
      const seconds = Number(timeBase[1]) / Number(timeBase[2]);
      const shown = [...stdout.matchAll(/^0,\s*-?\d+,\s*(-?\d+),/gm)].map((line) => Number(line[1]) * seconds);
      resolve(shown.filter((time, i) => i === 0 || time > shown[i - 1]!));
    });
  });
}

/** A small picture (JPEG) of the keyframe at or just before a time, for finding a place in the video; undefined when there is none. */
export function smallPictureAt(absolutePath: string, seconds: number): Promise<Buffer | undefined> {
  const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-noaccurate_seek", "-skip_frame", "nokey", "-ss", seconds.toFixed(3), "-i", absolutePath];
  args.push("-map", "0:V:0", "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "6", "-f", "mjpeg", "pipe:1");
  return new Promise((resolve) => {
    execFile(requireFfmpeg(), args, { timeout: 15_000, windowsHide: true, encoding: "buffer", maxBuffer: 4 * 1024 * 1024 }, (_error, stdout) =>
      resolve(stdout.length > 0 ? stdout : undefined),
    );
  });
}

/** The text of one of the file's own subtitle tracks (numbered from 0 among them), as SubRip, with the file's own times. */
export function subtitleTrackText(absolutePath: string, track: number): Promise<string> {
  const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-copyts", "-i", absolutePath, "-map", `0:s:${track}`, "-f", "srt", "pipe:1"];
  return new Promise((resolve, reject) => {
    execFile(requireFfmpeg(), args, { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
  });
}

export function requireFfmpeg(): string {
  const ffmpeg = ffmpegBinary();
  if (!ffmpeg) throw new Error("No ffmpeg binary for this platform");
  return ffmpeg;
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
