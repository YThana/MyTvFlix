// Intros and Credits: finds where each Episode's Intro (opening titles) and Credits (and any
// Post-credits scene) are, so the TV App can offer Skip intro and Next episode at the Credits.
//
// Each Episode Version is checked once (again only if its file changes), in the background after
// a scan, one file at a time so streaming to the TV is not held up:
// 1. A chapter named like an Intro ("Intro", "Opening", "OP", ...) or Credits ("Credits", "End
//    Credits", "Ending", "ED", "Outro", "Closing Credits") is used first.
// 2. Otherwise its sound is compared with up to four other Episodes of the same Season
//    (intro-audio.ts): the stretch it shares with them in the opening minutes is the Intro, and
//    in the closing minutes is the Credits. A unique stretch of sound after the Credits lasting
//    at least 15 s is a Post-credits scene. A Season with only one Episode is left waiting until
//    another one arrives.
import { execFile, type ChildProcess } from "node:child_process";
import { messageOf } from "./errors.js";
import {
  fingerprint,
  findSharedSpan,
  hasPostCreditsScene,
  MAX_CREDITS_SECONDS,
  MIN_CREDITS_SECONDS,
  POST_CREDITS_MIN_SECONDS,
  SAMPLE_RATE,
  type Fingerprint,
  type SharedSpan,
  type Span,
} from "./intro-audio.js";
import type { Credits, Intro, LibraryStore, VersionRow } from "./library-store.js";
import { ffmpegBinary } from "./probe.js";

/** How far into an Episode its Intro is looked for (and at most half of it). */
const SEARCH_SECONDS = 600;
/** How far from the end of an Episode its Credits are looked for (and at most a third of it). */
const CREDITS_SEARCH_SECONDS = 600;
const CREDITS_LIMITS = { minSeconds: MIN_CREDITS_SECONDS, maxSeconds: MAX_CREDITS_SECONDS };
/** How many other Episodes each Episode is compared with, nearest first. */
const PARTNERS = 4;
/** Two spans found in one Episode agree when both ends are this close. */
const AGREE_SECONDS = 2;
/**
 * Changed whenever finding Intros or Credits by their sound gets better: Episodes checked by an
 * earlier way in which none was found are checked again (those already found are kept).
 */
export const INTRO_FINDER_VERSION = "2";
const VERSION_SETTING = "intro-finder-version";
export const CREDITS_FINDER_VERSION = "1";
const CREDITS_VERSION_SETTING = "credits-finder-version";

/** A chapter this short or long is not an Intro (or Credits). */
const MIN_CHAPTER_SECONDS = 5;
const MAX_CHAPTER_SECONDS = 300;
const MAX_CREDITS_CHAPTER_SECONDS = 600;

export type Chapter = { startSeconds: number; endSeconds: number; title: string | null };

/** Reads the chapters from what ffmpeg prints about its input. */
export function parseChapters(text: string): Chapter[] {
  const chapters: Chapter[] = [];
  for (const line of text.split("\n")) {
    const chapter = /^\s*Chapter #\d+:\d+: start (-?[\d.]+), end (-?[\d.]+)/.exec(line);
    if (chapter) {
      chapters.push({ startSeconds: Number(chapter[1]), endSeconds: Number(chapter[2]), title: null });
      continue;
    }
    const title = /^\s*title\s*: (.*)$/.exec(line);
    const last = chapters[chapters.length - 1];
    if (title && last && last.title === null) last.title = title[1]!.trim();
    // The input's streams come after its chapters: a stream's title is not a chapter's.
    if (/^\s*Stream #/.test(line)) break;
  }
  return chapters;
}

/** The chapter named like an Intro, if there is one of a believable length. */
export function chapterIntro(chapters: Chapter[]): Intro | undefined {
  const intro = chapters.find(
    (c) =>
      c.title !== null &&
      (/\b(intro|introduction|opening|title sequence|main titles?|theme song)\b/i.test(c.title) || /^op\s*\d*$/i.test(c.title)) &&
      c.endSeconds - c.startSeconds >= MIN_CHAPTER_SECONDS &&
      c.endSeconds - c.startSeconds <= MAX_CHAPTER_SECONDS,
  );
  return intro && { startSeconds: intro.startSeconds, endSeconds: intro.endSeconds, source: "chapters" };
}

/**
 * The chapter named like Credits ("Credits", "End Credits", "Ending", "ED", "Outro", "Closing
 * Credits"), if there is one of a believable length in the second half of the Episode. Anything
 * lasting at least [POST_CREDITS_MIN_SECONDS] after it counts as a Post-credits scene.
 */
export function chapterCredits(chapters: Chapter[], durationSeconds?: number | null): Credits | undefined {
  const maxChapterEnd = chapters.reduce((max, c) => Math.max(max, c.endSeconds), 0);
  const totalDuration = Math.max(durationSeconds ?? 0, maxChapterEnd);
  const matches = chapters.filter(
    (c) =>
      c.title !== null &&
      !/\b(opening|intro|introduction|main titles?|title sequence)\b/i.test(c.title) &&
      (/\b(credits|ending|outro)\b/i.test(c.title) || /^ed\s*\d*$/i.test(c.title)) &&
      c.endSeconds - c.startSeconds >= MIN_CHAPTER_SECONDS &&
      c.endSeconds - c.startSeconds <= MAX_CREDITS_CHAPTER_SECONDS &&
      (totalDuration <= 0 || c.startSeconds >= totalDuration / 2),
  );
  const match = matches[matches.length - 1];
  if (!match) return undefined;
  const postCreditsScene = totalDuration > 0 && totalDuration - match.endSeconds >= POST_CREDITS_MIN_SECONDS;
  return { startSeconds: match.startSeconds, endSeconds: match.endSeconds, postCreditsScene, source: "chapters" };
}

/**
 * Of the Intros found by comparing one Episode with others, the one most of them agree on (the
 * longest of those): one partner may share a little more, such as a scene repeated in both.
 */
export function agreedSpan(spans: Span[]): Span | undefined {
  const agree = (x: Span, y: Span) =>
    Math.abs(x.startSeconds - y.startSeconds) <= AGREE_SECONDS && Math.abs(x.endSeconds - y.endSeconds) <= AGREE_SECONDS;
  let best: { span: Span; votes: number } | undefined;
  for (const span of spans) {
    const votes = spans.filter((other) => agree(span, other)).length;
    const length = span.endSeconds - span.startSeconds;
    if (!best || votes > best.votes || (votes === best.votes && length > best.span.endSeconds - best.span.startSeconds)) {
      best = { span, votes };
    }
  }
  return best?.span;
}

type EpisodeVersion = { version: VersionRow; seriesId: string; season: number; episode: number };

/**
 * Where an Episode Version is in finding its Intro: `found`; `none` (checked, none found);
 * `checking` (being looked at now); `queued` (not checked yet: the Intro finder will reach it);
 * `waiting` (alone in its Season with no Intro chapter: checked once another Episode arrives).
 */
export type IntroStatus = "found" | "none" | "checking" | "queued" | "waiting";

/** How far the Server has got finding Intros, for the TV and the settings page. */
export type IntroSummary = {
  /** The Episode being looked at now, if any. */
  checking: { episodeId: string; seriesTitle: string; season: number; episode: number } | null;
  /** Episode Versions not checked yet, including the one being checked. */
  queued: number;
  /** Episode Versions checked (an Intro found or not). */
  done: number;
  /** Episode Versions alone in their Season, waiting for another Episode to compare with. */
  waiting: number;
};

type TailFingerprint = { fingerprint: Fingerprint; startSeconds: number };

/** Checks Episode Versions for their Intro and Credits in the background; one run at a time. */
export class IntroFinder {
  private running: Promise<void> | undefined;
  private runAgain = false;
  private closed = false;
  private readonly children = new Set<ChildProcess>();
  /** The Version being checked now. */
  private checkingId: string | undefined;
  /** Versions found alone in their Season (with no Intro chapter) on the last run. */
  private waiting = new Set<string>();
  /** Versions found alone in their Season (with no Credits chapter) on the last run. */
  private waitingCredits = new Set<string>();

  constructor(private readonly store: LibraryStore) {}

  /** Where [version] is in finding its Intro; null for a Movie's. */
  statusOf(version: VersionRow): IntroStatus | null {
    if (!version.episodeId) return null;
    const intro = this.store.intro(version);
    if (intro) return "found";
    if (intro === null) return "none";
    if (version.id === this.checkingId) return "checking";
    return this.waiting.has(version.id) ? "waiting" : "queued";
  }

  /** Where [version] is in finding its Credits; null for a Movie's. */
  creditsStatusOf(version: VersionRow): IntroStatus | null {
    if (!version.episodeId) return null;
    const credits = this.store.credits(version);
    if (credits) return "found";
    if (credits === null) return "none";
    if (version.id === this.checkingId) return "checking";
    return this.waitingCredits.has(version.id) ? "waiting" : "queued";
  }

  /** Combined status of finding both Intro and Credits for [version]; null for a Movie's. */
  private overallStatusOf(version: VersionRow): IntroStatus | null {
    const intro = this.statusOf(version);
    const credits = this.creditsStatusOf(version);
    if (!intro || !credits) return intro ?? credits;
    if (intro === "checking" || credits === "checking") return "checking";
    if (intro === "queued" || credits === "queued") return "queued";
    if (intro === "waiting" || credits === "waiting") return "waiting";
    return intro === "found" || credits === "found" ? "found" : "none";
  }

  summary(): IntroSummary {
    const summary: IntroSummary = { checking: null, queued: 0, done: 0, waiting: 0 };
    for (const version of this.store.allVersions()) {
      const status = this.overallStatusOf(version);
      if (status === "found" || status === "none") summary.done++;
      else if (status === "waiting") summary.waiting++;
      else if (status) summary.queued++;
      if (status === "checking") {
        const episode = this.store.episode(version.episodeId!);
        const series = episode && this.store.title(episode.seriesId);
        if (episode && series) {
          summary.checking = { episodeId: episode.id, seriesTitle: series.title, season: episode.season, episode: episode.episode };
        }
      }
    }
    return summary;
  }

  /** Checks every Episode Version not checked yet. A call during a run makes one more run afterwards. */
  findMissing(): Promise<void> {
    if (this.running) {
      this.runAgain = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.runAgain = false;
          await this.checkAll();
        } while (this.runAgain && !this.closed);
      } catch (error) {
        if (!this.closed) console.warn(`Looking for Intros failed: ${messageOf(error)}`);
      } finally {
        this.running = undefined;
      }
    })();
    return this.running;
  }

  /** Stops looking (ffmpeg is stopped too) and resolves once nothing more is saved. */
  async close(): Promise<void> {
    this.closed = true;
    for (const child of this.children) child.kill();
    await this.running;
  }

  private async checkAll(): Promise<void> {
    if (this.store.setting(VERSION_SETTING) !== INTRO_FINDER_VERSION) {
      this.store.forgetIntrosNotFound();
      this.store.saveSetting(VERSION_SETTING, INTRO_FINDER_VERSION);
    }
    if (this.store.setting(CREDITS_VERSION_SETTING) !== CREDITS_FINDER_VERSION) {
      this.store.forgetCreditsNotFound();
      this.store.saveSetting(CREDITS_VERSION_SETTING, CREDITS_FINDER_VERSION);
    }
    const seasons = new Map<string, EpisodeVersion[]>();
    for (const version of this.store.allVersions()) {
      const episode = version.episodeId ? this.store.episode(version.episodeId) : undefined;
      if (!episode) continue;
      const key = `${episode.seriesId}\n${episode.season}`;
      const list = seasons.get(key) ?? [];
      list.push({ version, seriesId: episode.seriesId, season: episode.season, episode: episode.episode });
      seasons.set(key, list);
    }
    for (const episodes of seasons.values()) {
      if (this.closed) return;
      const unchecked = episodes.filter(
        (e) => this.store.intro(e.version) === undefined || this.store.credits(e.version) === undefined,
      );
      if (unchecked.length > 0) await this.checkSeason(unchecked, episodes);
    }
  }

  private async checkSeason(unchecked: EpisodeVersion[], season: EpisodeVersion[]): Promise<void> {
    const fingerprints = new Map<string, Promise<Fingerprint | undefined>>();
    const fingerprintOf = (v: VersionRow) => {
      let print = fingerprints.get(v.id);
      if (!print) {
        print = this.readFingerprint(v);
        fingerprints.set(v.id, print);
      }
      return print;
    };
    const tailFingerprints = new Map<string, Promise<TailFingerprint | undefined>>();
    const tailFingerprintOf = (v: VersionRow) => {
      let print = tailFingerprints.get(v.id);
      if (!print) {
        print = this.readTailFingerprint(v);
        tailFingerprints.set(v.id, print);
      }
      return print;
    };
    // Symmetric pair caches: comparing A with B gives both A's span and B's span, so B with A
    // reuses it instead of running the full shift scan twice.
    const introPairs = new Map<string, SharedSpan | undefined>();
    const creditsPairs = new Map<string, SharedSpan | undefined>();

    for (const item of unchecked) {
      if (this.closed) return;
      const { version } = item;
      this.checkingId = version.id;
      try {
        await this.check(item, season, fingerprintOf, tailFingerprintOf, introPairs, creditsPairs);
      } finally {
        this.checkingId = undefined;
      }
    }
  }

  private async check(
    item: EpisodeVersion,
    season: EpisodeVersion[],
    fingerprintOf: (v: VersionRow) => Promise<Fingerprint | undefined>,
    tailFingerprintOf: (v: VersionRow) => Promise<TailFingerprint | undefined>,
    introPairs: Map<string, SharedSpan | undefined>,
    creditsPairs: Map<string, SharedSpan | undefined>,
  ): Promise<void> {
    const { version } = item;
    const needIntro = this.store.intro(version) === undefined;
    const needCredits = this.store.credits(version) === undefined;
    if (!needIntro && !needCredits) return;

    const chapters = await this.readChapters(version);
    if (this.closed) return;

    let introResult: { value: Intro | null; source: "chapters" | "audio" } | undefined;
    if (needIntro) {
      introResult = await this.findIntro(item, season, chapters, fingerprintOf, introPairs);
      if (this.closed) return;
    }

    let creditsResult: { value: Credits | null; source: "chapters" | "audio" } | undefined;
    if (needCredits) {
      creditsResult = await this.findCredits(item, season, chapters, tailFingerprintOf, creditsPairs);
      if (this.closed) return;
    }

    if (introResult) this.store.saveIntro(version, introResult.value, introResult.source);
    if (creditsResult) this.store.saveCredits(version, creditsResult.value, creditsResult.source);
  }

  private async findIntro(
    item: EpisodeVersion,
    season: EpisodeVersion[],
    chapters: Chapter[],
    fingerprintOf: (v: VersionRow) => Promise<Fingerprint | undefined>,
    pairCache: Map<string, SharedSpan | undefined>,
  ): Promise<{ value: Intro | null; source: "chapters" | "audio" } | undefined> {
    const { version } = item;
    const fromChapters = chapterIntro(chapters);
    if (fromChapters) return { value: fromChapters, source: "chapters" };
    const partners = partnersOf(item, season);
    if (partners.length === 0) {
      this.waiting.add(version.id); // Nothing to compare with yet.
      return undefined;
    }
    this.waiting.delete(version.id);
    const own = await fingerprintOf(version);
    if (this.closed) return undefined;
    if (!own) return { value: null, source: "audio" };
    const spans: Span[] = [];
    for (const partner of partners) {
      const other = await fingerprintOf(partner.version);
      if (this.closed) return undefined;
      if (!other) continue;
      const span = await cachedPairSpan(pairCache, version.id, partner.version.id, () => findSharedSpan(own, other));
      if (span) spans.push(span);
    }
    if (this.closed) return undefined;
    const span = agreedSpan(spans);
    return { value: span ? { ...span, source: "audio" } : null, source: "audio" };
  }

  private async findCredits(
    item: EpisodeVersion,
    season: EpisodeVersion[],
    chapters: Chapter[],
    tailFingerprintOf: (v: VersionRow) => Promise<TailFingerprint | undefined>,
    pairCache: Map<string, SharedSpan | undefined>,
  ): Promise<{ value: Credits | null; source: "chapters" | "audio" } | undefined> {
    const { version } = item;
    const fromChapters = chapterCredits(chapters, version.durationSeconds);
    if (fromChapters) return { value: fromChapters, source: "chapters" };
    const partners = partnersOf(item, season);
    if (partners.length === 0) {
      this.waitingCredits.add(version.id); // Nothing to compare with yet.
      return undefined;
    }
    this.waitingCredits.delete(version.id);
    const own = await tailFingerprintOf(version);
    if (this.closed) return undefined;
    if (!own) return { value: null, source: "audio" };
    const spans: Span[] = [];
    const partnerPrints: Fingerprint[] = [];
    for (const partner of partners) {
      const other = await tailFingerprintOf(partner.version);
      if (this.closed) return undefined;
      if (!other) continue;
      partnerPrints.push(other.fingerprint);
      const span = await cachedPairSpan(pairCache, version.id, partner.version.id, async () => {
        const shared = await findSharedSpan(own.fingerprint, other.fingerprint, CREDITS_LIMITS);
        return (
          shared && {
            a: { startSeconds: round(own.startSeconds + shared.a.startSeconds), endSeconds: round(own.startSeconds + shared.a.endSeconds) },
            b: { startSeconds: round(other.startSeconds + shared.b.startSeconds), endSeconds: round(other.startSeconds + shared.b.endSeconds) },
          }
        );
      });
      if (span) spans.push(span);
    }
    if (this.closed) return undefined;
    const span = agreedSpan(spans);
    if (!span) return { value: null, source: "audio" };
    const postCreditsScene = await hasPostCreditsScene(own.fingerprint, own.startSeconds, span.endSeconds, partnerPrints);
    if (this.closed) return undefined;
    return { value: { ...span, postCreditsScene, source: "audio" }, source: "audio" };
  }

  private async readChapters(version: VersionRow): Promise<ReturnType<typeof parseChapters>> {
    const ffmpeg = ffmpegBinary();
    if (!ffmpeg) return [];
    // With no output file ffmpeg prints the input's chapters and streams and exits with an error: expected.
    const { stderr } = await this.run(ffmpeg, ["-hide_banner", "-nostdin", "-i", version.absolutePath], 30_000);
    return parseChapters(stderr.toString());
  }

  private async readFingerprint(version: VersionRow): Promise<Fingerprint | undefined> {
    const ffmpeg = ffmpegBinary();
    if (!ffmpeg) return undefined;
    const seconds = Math.min(SEARCH_SECONDS, (version.durationSeconds ?? SEARCH_SECONDS * 2) / 2);
    const { error, stdout, stderr } = await this.run(
      ffmpeg,
      [
        "-hide_banner", "-loglevel", "error", "-nostdin",
        "-i", version.absolutePath, "-t", seconds.toFixed(1),
        "-vn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-",
      ],
      120_000,
    );
    if (error || stdout.length < 2) {
      if (!this.closed) console.warn(`Can't read the sound of ${version.path} to find its Intro: ${stderr.toString().trim() || messageOf(error)}`);
      return undefined;
    }
    return fingerprintPcm(stdout);
  }

  private async readTailFingerprint(version: VersionRow): Promise<TailFingerprint | undefined> {
    const ffmpeg = ffmpegBinary();
    if (!ffmpeg || !version.durationSeconds || version.durationSeconds <= 0) return undefined;
    const tailSeconds = Math.min(CREDITS_SEARCH_SECONDS, version.durationSeconds / 3);
    const startSeconds = Math.max(0, version.durationSeconds - tailSeconds);
    const { error, stdout, stderr } = await this.run(
      ffmpeg,
      [
        "-hide_banner", "-loglevel", "error", "-nostdin",
        "-ss", startSeconds.toFixed(2), "-i", version.absolutePath,
        "-vn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-",
      ],
      120_000,
    );
    if (error || stdout.length < 2) {
      if (!this.closed) console.warn(`Can't read the sound of ${version.path} to find its Credits: ${stderr.toString().trim() || messageOf(error)}`);
      return undefined;
    }
    return { fingerprint: fingerprintPcm(stdout), startSeconds };
  }

  private run(file: string, args: string[], timeout: number): Promise<{ error: Error | null; stdout: Buffer; stderr: Buffer }> {
    return new Promise((resolve) => {
      const child = execFile(
        file,
        args,
        { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout, windowsHide: true },
        (error, stdout, stderr) => {
          this.children.delete(child);
          resolve({ error, stdout, stderr });
        },
      );
      this.children.add(child);
    });
  }
}

/** Up to [PARTNERS] other Episodes of the Season to compare with, nearest first (one Version each). */
function partnersOf(item: EpisodeVersion, season: EpisodeVersion[]): EpisodeVersion[] {
  const byEpisode = new Map<number, EpisodeVersion>();
  for (const other of season) {
    if (other.episode === item.episode || byEpisode.has(other.episode)) continue;
    byEpisode.set(other.episode, other);
  }
  return [...byEpisode.values()]
    .sort((x, y) => Math.abs(x.episode - item.episode) - Math.abs(y.episode - item.episode) || x.episode - y.episode)
    .slice(0, PARTNERS);
}

function fingerprintPcm(stdout: Buffer): Fingerprint {
  // Copied first when ffmpeg's output does not start on a two-byte boundary of its buffer.
  const bytes = stdout.byteOffset % 2 === 0 ? stdout : Buffer.from(Uint8Array.from(stdout));
  return fingerprint(new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 2)));
}

function round(seconds: number): number {
  return Math.round(seconds * 10) / 10;
}

/**
 * Looks up or computes the shared span between [idA] and [idB], caching in canonical id order so
 * comparing (B, A) later reuses the reverse span from (A, B) without scanning again.
 */
async function cachedPairSpan(
  cache: Map<string, SharedSpan | undefined>,
  idA: string,
  idB: string,
  compute: () => Promise<SharedSpan | undefined>,
): Promise<Span | undefined> {
  const ordered = idA < idB;
  const key = ordered ? `${idA}\n${idB}` : `${idB}\n${idA}`;
  if (cache.has(key)) {
    const cached = cache.get(key);
    return ordered ? cached?.a : cached?.b;
  }
  const result = await compute();
  cache.set(key, result ? (ordered ? result : { a: result.b, b: result.a }) : undefined);
  return result?.a;
}
