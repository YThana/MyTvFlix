// Playing in a browser, for the Web App. Safari on an iPad or iPhone can't open the Library's files
// as they are (.mkv, Dolby audio), so each playback is served as HLS, repackaged while it plays:
//
// - The picture is copied, not converted, when the browser can show it (H.264 and HEVC, which is
//   nearly every file): same quality, and hardly any work. Anything else becomes H.264.
// - The sound becomes stereo AAC.
// - The playlist lists the whole Movie or Episode from the start, cut at the file's own keyframes, so
//   the browser can seek anywhere. ffmpeg starts again from wherever the browser asks to play.
// - Nothing is written to disk. ffmpeg writes to a pipe; once it is a minute ahead of the browser
//   the pipe is left unread, which makes ffmpeg wait.
//
// A playback is reached by its id: random, given only to an approved browser, and useless once that
// browser is removed. It stands in for the cookie, which Apple's player doesn't always send.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { FragmentReader } from "./fragments.js";
import type { VersionRow } from "./library-store.js";
import { keyframesOf, requireFfmpeg, smallPictureAt, videoFormatOf } from "./probe.js";

/** The file can't be played in a browser; the message is for the viewer. */
export class PlaybackError extends Error {}

export type PlaybackOptions = {
  /** Which of the Version's audio tracks to play, from 0. */
  audio: number;
  /** Whether the browser can show HEVC; without it, HEVC becomes H.264. */
  hevc: boolean;
  /** Where to start, in seconds. */
  startSeconds: number;
};

/** A piece is at least this long, and ends at the next keyframe. */
const MIN_PIECE_SECONDS = 4;
/** A shorter rest than this goes with the piece before it. */
const MIN_LAST_PIECE_SECONDS = 0.5;
/** ffmpeg starts this much before the piece asked for, so that its sound carries on from the piece before. */
const LEAD_SECONDS = 1;
/** With keyframes further apart than this, pieces would be too long to seek in: the picture is converted. */
const MAX_KEYFRAME_GAP_SECONDS = 30;
/** How far ahead of the browser ffmpeg works. */
const AHEAD_SECONDS = 60;
const AHEAD_BYTES = 96 * 1024 * 1024;
/** A piece this few after the one being made is waited for; for a later one, ffmpeg starts again there. */
const WORTH_WAITING_FOR = 4;
/** Pieces kept behind the browser, for going back a little. */
const KEPT_BEHIND = 3;
/** After this long with no request (paused, or closed), ffmpeg is stopped and the pieces dropped. */
const IDLE_MS = 90_000;
/** A playback nobody has used for this long is over. */
const FORGOTTEN_MS = 24 * 60 * 60_000;
/** Playbacks kept per browser: the one playing, and the one before it. */
const PER_BROWSER = 2;
/** Added to every time in the pieces, as the first pictures decode before zero, which MP4 can't say. */
const TIME_OFFSET = 10;

/** How a file is played: its pieces' start times, and what happens to its picture. */
type Plan = { starts: number[]; end: number; picture: "h264" | "hevc" | "convert" };

export class Playbacks {
  private readonly playbacks = new Map<string, Playback>();
  /** By file as it was then, and whether HEVC is fine. */
  private readonly plans = new Map<string, Promise<Plan>>();

  /** Starts a playback of [version] for the approved browser [browserId]. Throws a PlaybackError when it can't be played. */
  async start(browserId: string, version: VersionRow, options: PlaybackOptions): Promise<Playback> {
    const key = `${version.id}|${version.size}|${version.modifiedAt}|${options.hevc}`;
    let plan = this.plans.get(key);
    if (!plan) {
      plan = planOf(version, options.hevc);
      this.plans.set(key, plan);
      plan.catch(() => this.plans.delete(key));
      if (this.plans.size > 50) this.plans.delete(this.plans.keys().next().value!);
    }
    const playback = new Playback(browserId, version, await plan, options);
    this.playbacks.set(playback.id, playback);
    const own = [...this.playbacks.values()].filter((p) => p.browserId === browserId);
    for (const old of own.slice(0, -PER_BROWSER)) this.end(old);
    return playback;
  }

  get(id: string): Playback | undefined {
    for (const playback of this.playbacks.values()) if (Date.now() - playback.usedAt > FORGOTTEN_MS) this.end(playback);
    return this.playbacks.get(id);
  }

  end(playback: Playback): void {
    playback.stop();
    this.playbacks.delete(playback.id);
  }

  close(): void {
    for (const playback of [...this.playbacks.values()]) this.end(playback);
  }
}

async function planOf(version: VersionRow, hevc: boolean): Promise<Plan> {
  const format = await videoFormatOf(version.absolutePath);
  if (!format) throw new PlaybackError("This file can't be read. Is its drive plugged in?");
  const picture = pictureFor(format.codec, format.pixelFormat, hevc);
  if (picture !== "convert") {
    const keyframes = await keyframesOf(version.absolutePath);
    const end = Math.max(version.durationSeconds ?? 0, (keyframes.at(-1) ?? 0) + 0.1);
    const gaps = keyframes.map((time, i) => (keyframes[i + 1] ?? end) - time);
    if (keyframes.length > 0 && Math.max(...gaps) <= MAX_KEYFRAME_GAP_SECONDS) return { starts: piecesAt(keyframes, end), end, picture };
  }
  // Converted: keyframes go wherever ffmpeg is told to put them.
  const end = version.durationSeconds;
  if (!end) throw new PlaybackError("This file doesn't say how long it is, so it can't be played here.");
  const pieces = Math.max(1, Math.ceil((end - MIN_LAST_PIECE_SECONDS) / MIN_PIECE_SECONDS));
  const starts = Array.from({ length: pieces }, (_, i) => i * MIN_PIECE_SECONDS);
  return { starts, end, picture: "convert" };
}

function pictureFor(codec: string, pixelFormat: string | null, hevc: boolean): Plan["picture"] {
  if (codec === "h264" && /^yuvj?420p$/.test(pixelFormat ?? "")) return "h264";
  if (codec === "hevc" && hevc && /^yuvj?420p(10le)?$/.test(pixelFormat ?? "")) return "hevc";
  return "convert";
}

/** The keyframes the pieces start at: each at least MIN_PIECE_SECONDS after the one before. */
function piecesAt(keyframes: number[], end: number): number[] {
  const starts = [keyframes[0]!];
  for (const time of keyframes) {
    if (time - starts.at(-1)! >= MIN_PIECE_SECONDS && end - time >= MIN_LAST_PIECE_SECONDS) starts.push(time);
  }
  return starts;
}

type Waiter = { resolve: (piece: Buffer) => void; reject: (error: Error) => void };

export class Playback {
  readonly id = randomBytes(24).toString("base64url");
  usedAt = Date.now();
  private header: Buffer | undefined;
  private readonly headerWaiters: Waiter[] = [];
  private readonly pieces = new Map<number, Buffer>();
  private readonly waiters = new Map<number, Waiter[]>();
  /** The last piece the browser asked for. */
  private wanted: number;
  private run: Run | undefined;
  private idle: NodeJS.Timeout | undefined;
  private stopped = false;
  private picturing: Promise<unknown> = Promise.resolve();

  constructor(
    readonly browserId: string,
    readonly version: VersionRow,
    private readonly plan: Plan,
    private readonly options: PlaybackOptions,
  ) {
    this.wanted = this.pieceAt(this.zero + options.startSeconds);
  }

  /** The time in the file that the browser counts from, in seconds (0 for nearly every file). */
  get zero(): number {
    return this.plan.starts[0]!;
  }

  playlist(): string {
    const { starts, end } = this.plan;
    const lengths = starts.map((start, i) => (starts[i + 1] ?? end) - start);
    return [
      "#EXTM3U",
      "#EXT-X-VERSION:7",
      `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...lengths))}`,
      "#EXT-X-PLAYLIST-TYPE:VOD",
      "#EXT-X-INDEPENDENT-SEGMENTS",
      `#EXT-X-START:TIME-OFFSET=${this.options.startSeconds.toFixed(3)},PRECISE=YES`,
      '#EXT-X-MAP:URI="init.mp4"',
      ...lengths.map((length, i) => `#EXTINF:${length.toFixed(5)},\n${i}.m4s`),
      "#EXT-X-ENDLIST",
      "",
    ].join("\n");
  }

  /** What the browser needs before any piece. */
  init(): Promise<Buffer> {
    this.used();
    if (this.header) return Promise.resolve(this.header);
    if (!this.run) this.startAt(this.wanted);
    return new Promise((resolve, reject) => this.headerWaiters.push({ resolve, reject }));
  }

  /** Piece [n] of the playlist; undefined when there is no such piece. */
  piece(n: number): Promise<Buffer> | undefined {
    if (n >= this.plan.starts.length) return undefined;
    this.used();
    this.wanted = n;
    const ready = this.pieces.get(n);
    if (!ready && (!this.run || n < this.run.piece || n > this.run.piece + WORTH_WAITING_FOR)) this.startAt(n);
    this.dropFarPieces();
    this.run?.wait(this.isFarAhead());
    if (ready) return Promise.resolve(ready);
    return new Promise((resolve, reject) => this.waiters.set(n, [...(this.waiters.get(n) ?? []), { resolve, reject }]));
  }

  /** A small picture at [seconds], shown while finding a place. They are made one after another, never several at once. */
  picture(seconds: number): Promise<Buffer | undefined> {
    this.used();
    const made = this.picturing.then(() => (this.stopped ? undefined : smallPictureAt(this.version.absolutePath, Math.min(seconds, this.plan.end - 1))));
    this.picturing = made.catch(() => undefined);
    return made;
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.idle);
    this.rest();
  }

  private used(): void {
    this.usedAt = Date.now();
    clearTimeout(this.idle);
    if (!this.stopped) this.idle = setTimeout(() => this.rest(), IDLE_MS).unref();
  }

  /** Stops ffmpeg and forgets the pieces; the next request starts it again. */
  private rest(): void {
    this.endRun();
    this.pieces.clear();
    this.giveUp(new Error("The playback was stopped"));
  }

  private endRun(): void {
    this.run?.kill();
    this.run = undefined;
  }

  private startAt(piece: number): void {
    this.endRun();
    // The browser has moved elsewhere: what it was waiting for won't come.
    for (const [n, waiters] of this.waiters) {
      if (n >= piece && n <= piece + WORTH_WAITING_FOR) continue;
      this.waiters.delete(n);
      for (const waiter of waiters) waiter.reject(new Error("The browser moved elsewhere"));
    }
    const run: Run = new Run(this.ffmpegArgs(this.plan.starts[piece]!), piece, (time) => this.pieceAt(time), {
      header: (header) => {
        this.header ??= header;
        for (const waiter of this.headerWaiters.splice(0)) waiter.resolve(this.header);
      },
      piece: (n, data) => {
        this.pieces.set(n, data);
        for (const waiter of this.waiters.get(n) ?? []) waiter.resolve(data);
        this.waiters.delete(n);
        run.wait(this.isFarAhead());
      },
      end: (problem) => {
        this.run = undefined;
        if (problem) console.error(`Couldn't play ${this.version.fileName} in the Web App: ${problem}`);
        this.giveUp(new Error(problem ?? "The file ended early"));
      },
    });
    this.run = run;
  }

  private giveUp(error: Error): void {
    for (const waiter of [...this.headerWaiters.splice(0), ...[...this.waiters.values()].flat()]) waiter.reject(error);
    this.waiters.clear();
  }

  /** The piece shown at [time] (allowing for rounding). */
  private pieceAt(time: number): number {
    const { starts } = this.plan;
    let [low, high] = [0, starts.length - 1];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (starts[middle]! <= time + 0.02) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  private isFarAhead(): boolean {
    let bytes = 0;
    let last = this.wanted;
    for (const [n, data] of this.pieces) {
      if (n <= this.wanted) continue;
      bytes += data.length;
      last = Math.max(last, n);
    }
    const { starts } = this.plan;
    return last > this.wanted && (bytes >= AHEAD_BYTES || starts[last]! - starts[this.wanted]! >= AHEAD_SECONDS);
  }

  private dropFarPieces(): void {
    const { starts } = this.plan;
    for (const n of this.pieces.keys()) {
      if (n < this.wanted - KEPT_BEHIND || starts[n]! > starts[this.wanted]! + 2 * AHEAD_SECONDS) this.pieces.delete(n);
    }
  }

  private ffmpegArgs(start: number): string[] {
    const { picture } = this.plan;
    const lead = start > this.zero ? LEAD_SECONDS : 0;
    // Keyframes where the pieces start; before that, one for the lead.
    const keyframes = `gte(t,${start}+(n_forced-${lead && 1})*${MIN_PIECE_SECONDS})`;
    return [
      "-hide_banner", "-loglevel", "error", "-nostdin",
      // The file's own times are kept, so pieces fit together wherever ffmpeg started.
      "-seek_timestamp", "1", "-ss", (start - lead).toFixed(6), "-copyts", "-i", this.version.absolutePath,
      "-map", "0:V:0", "-map", `0:a:${this.options.audio}?`, "-map_metadata", "-1", "-map_chapters", "-1",
      ...(picture === "convert"
        ? [
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p",
            "-vf", "scale=w='trunc(min(1920,iw)/2)*2':h=-2",
            "-g", "100000", "-sc_threshold", "0", "-force_key_frames", `expr:${lead ? `if(n_forced,${keyframes},1)` : keyframes}`,
          ]
        : ["-c:v", "copy", ...(picture === "hevc" ? ["-tag:v", "hvc1"] : [])]), // Apple plays HEVC as hvc1 only
      "-c:a", "aac", "-ac", "2", "-b:a", "192k", "-af", "aresample=async=1",
      // Without edit lists, which would leave the sound a few frames early.
      "-output_ts_offset", String(TIME_OFFSET), "-avoid_negative_ts", "disabled", "-use_editlist", "0",
      "-movflags", "frag_keyframe+empty_moov+default_base_moof+frag_discont", "-f", "mp4", "pipe:1",
    ];
  }
}

type RunEvents = {
  header: (header: Buffer) => void;
  piece: (n: number, data: Buffer) => void;
  /** ffmpeg finished; with what went wrong, if it did. Not called after kill(). */
  end: (problem: string | undefined) => void;
};

/** One run of ffmpeg, from one piece on. */
class Run {
  /** The piece being made now. */
  piece: number;
  private readonly child: ChildProcess;
  private fragments: Buffer[] = [];
  private over = false;

  constructor(args: string[], first: number, pieceAt: (time: number) => number, events: RunEvents) {
    this.piece = first;
    this.child = spawn(requireFfmpeg(), args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let problem = "";
    this.child.stderr!.on("data", (text: Buffer) => (problem = (problem + String(text)).slice(-500)));

    const finishPiece = () => {
      if (this.fragments.length > 0) events.piece(this.piece, Buffer.concat(this.fragments));
      this.fragments = [];
    };
    const reader = new FragmentReader(events.header, ({ data, shownAt }) => {
      const n = shownAt === undefined ? this.piece : pieceAt(shownAt - TIME_OFFSET);
      if (n < first) return; // the lead
      if (n > this.piece) {
        finishPiece();
        this.piece = n;
      }
      this.fragments.push(data);
    });
    this.child.stdout!.on("data", (chunk: Buffer) => {
      if (this.over) return;
      try {
        reader.push(chunk);
      } catch (error) {
        this.kill();
        events.end((error as Error).message);
      }
    });
    const end = (error: string | undefined) => {
      if (this.over) return;
      this.over = true;
      finishPiece();
      events.end(error);
    };
    this.child.once("error", (error) => end(error.message));
    this.child.once("close", (code) => end(code === 0 ? undefined : problem.trim() || `ffmpeg stopped (${code})`));
  }

  /** Makes ffmpeg wait (by leaving its output unread), or lets it go on. */
  wait(on: boolean): void {
    if (on) this.child.stdout!.pause();
    else this.child.stdout!.resume();
  }

  kill(): void {
    this.over = true;
    this.child.kill("SIGKILL");
    this.child.stdout!.destroy();
  }
}
