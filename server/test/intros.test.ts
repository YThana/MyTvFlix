// Skip intro: the Server finds where each Episode's Intro is, from a chapter named like one or
// from the sound it shares with the other Episodes of its Season, and gives it with the Version.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { afterEach, describe, expect, it } from "vitest";
import { fingerprint, hasPostCreditsScene, SAMPLE_RATE, sharedSpan } from "../src/intro-audio.js";
import { agreedSpan, chapterCredits, chapterIntro, parseChapters } from "../src/intros.js";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

const run = promisify(execFile);

/**
 * Made-up sound: a tune of tones a quarter of a second each, the same for the same [seed]. Each
 * Episode's own scenes are a tune of their own; the theme song is one tune shared by all.
 */
function tune(seed: number, seconds: number, rate: number): Int16Array {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const samples = new Int16Array(Math.round(seconds * rate));
  const perNote = Math.round(rate / 4);
  // A chord of four tones a note, like an instrument's overtones, so the whole spectrum changes from note to note.
  let tones = [0, 0, 0, 0];
  for (let i = 0; i < samples.length; i++) {
    if (i % perNote === 0) tones = tones.map(() => 250 + random() * 1900);
    let value = 0;
    for (const hz of tones) value += 2500 * Math.sin((2 * Math.PI * hz * i) / rate);
    samples[i] = Math.round(value);
  }
  return samples;
}

function join16(...parts: Int16Array[]): Int16Array {
  const all = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** An Episode's sound: its own scenes for [introAt] seconds, the 30-second theme, then more scenes. */
function episodeSound(seed: number, introAt: number, seconds: number, rate: number): Int16Array {
  return join16(tune(seed, introAt, rate), tune(1, 30, rate), tune(seed + 1000, seconds - introAt - 30, rate));
}

/**
 * Where an Intro is found is right to within a second or so: plenty for skipping it. (With real
 * Episodes it is closer; the made-up tunes here can blur an edge by a note or two.)
 */
function expectWithinASecond(seconds: number, expected: number): void {
  expect(Math.abs(seconds - expected)).toBeLessThanOrEqual(1.5);
}

describe("Finding the Intro in the sound", () => {
  it("finds the theme two Episodes share, wherever it starts in each", () => {
    const a = fingerprint(episodeSound(2, 20, 90, SAMPLE_RATE));
    const b = fingerprint(episodeSound(3, 47, 120, SAMPLE_RATE));

    const shared = sharedSpan(a, b)!;

    expectWithinASecond(shared.a.startSeconds, 20);
    expectWithinASecond(shared.a.endSeconds, 50);
    expectWithinASecond(shared.b.startSeconds, 47);
    expectWithinASecond(shared.b.endSeconds, 77);
  });

  it("finds a short Intro too, like Better Call Saul's 13 seconds", () => {
    const a = fingerprint(join16(tune(10, 40, SAMPLE_RATE), tune(1, 13, SAMPLE_RATE), tune(11, 40, SAMPLE_RATE)));
    const b = fingerprint(join16(tune(12, 70, SAMPLE_RATE), tune(1, 13, SAMPLE_RATE), tune(13, 40, SAMPLE_RATE)));

    const shared = sharedSpan(a, b)!;

    expectWithinASecond(shared.a.startSeconds, 40);
    expectWithinASecond(shared.a.endSeconds, 53);
    expectWithinASecond(shared.b.startSeconds, 70);
  });

  it("finds nothing in two Episodes with nothing in common", () => {
    const a = fingerprint(tune(4, 90, SAMPLE_RATE));
    const b = fingerprint(tune(5, 90, SAMPLE_RATE));

    expect(sharedSpan(a, b)).toBeUndefined();
  });

  it("finds nothing when what is shared is too short to be an Intro", () => {
    const a = fingerprint(join16(tune(6, 20, SAMPLE_RATE), tune(1, 8, SAMPLE_RATE), tune(7, 40, SAMPLE_RATE)));
    const b = fingerprint(join16(tune(8, 30, SAMPLE_RATE), tune(1, 8, SAMPLE_RATE), tune(9, 40, SAMPLE_RATE)));

    expect(sharedSpan(a, b)).toBeUndefined();
  });

  it("takes the Intro most of the other Episodes agree on", () => {
    expect(
      agreedSpan([
        { startSeconds: 40, endSeconds: 95 },
        { startSeconds: 61, endSeconds: 93 },
        { startSeconds: 60.5, endSeconds: 93.2 },
      ]),
    ).toEqual({ startSeconds: 60.5, endSeconds: 93.2 });
  });
});

describe("Finding the Intro in chapters", () => {
  const ffmpegOutput = `Input #0, matroska,webm, from 'Dark S01E01.mkv':
  Duration: 00:52:10.00, start: 0.000000, bitrate: 2000 kb/s
  Chapters:
    Chapter #0:0: start 0.000000, end 95.500000
      Metadata:
        title           : Previously on Dark
    Chapter #0:1: start 95.500000, end 160.000000
      Metadata:
        title           : Opening Credits
    Chapter #0:2: start 160.000000, end 3130.000000
      Metadata:
        title           : Episode
  Stream #0:0: Video: hevc (Main 10), yuv420p10le, 1920x1080
    Metadata:
      title           : Intro
`;

  it("reads the chapters ffmpeg lists, with their names", () => {
    expect(parseChapters(ffmpegOutput)).toEqual([
      { startSeconds: 0, endSeconds: 95.5, title: "Previously on Dark" },
      { startSeconds: 95.5, endSeconds: 160, title: "Opening Credits" },
      { startSeconds: 160, endSeconds: 3130, title: "Episode" },
    ]);
  });

  it("takes the chapter named like an Intro", () => {
    expect(chapterIntro(parseChapters(ffmpegOutput))).toEqual({ startSeconds: 95.5, endSeconds: 160, source: "chapters" });
    for (const title of ["Intro", "Opening", "OP", "OP1", "Main Title", "Theme Song", "Introduction"]) {
      expect(chapterIntro([{ startSeconds: 10, endSeconds: 70, title }])?.startSeconds).toBe(10);
    }
  });

  it("takes no chapter that is not named like an Intro, or is too long to be one", () => {
    expect(chapterIntro([{ startSeconds: 0, endSeconds: 60, title: "Chapter 1" }])).toBeUndefined();
    expect(chapterIntro([{ startSeconds: 0, endSeconds: 60, title: null }])).toBeUndefined();
    expect(chapterIntro([{ startSeconds: 0, endSeconds: 600, title: "Intro" }])).toBeUndefined();
    expect(chapterIntro([{ startSeconds: 0, endSeconds: 60, title: "Outro" }])).toBeUndefined();
  });
});

describe("Finding the Credits and Post-credits scenes", () => {
  it("takes the chapter named like Credits in the second half, and spots a Post-credits scene after it", () => {
    for (const title of ["Credits", "End Credits", "Ending", "ED", "ED1", "Outro", "Closing Credits"]) {
      expect(
        chapterCredits(
          [
            { startSeconds: 0, endSeconds: 1200, title: "Episode" },
            { startSeconds: 1200, endSeconds: 1260, title },
          ],
          1265,
        ),
      ).toEqual({ startSeconds: 1200, endSeconds: 1260, postCreditsScene: false, source: "chapters" });
    }

    expect(
      chapterCredits(
        [
          { startSeconds: 0, endSeconds: 1200, title: "Episode" },
          { startSeconds: 1200, endSeconds: 1260, title: "End Credits" },
          { startSeconds: 1260, endSeconds: 1300, title: "Scene" },
        ],
        1300,
      ),
    ).toEqual({ startSeconds: 1200, endSeconds: 1260, postCreditsScene: true, source: "chapters" });
  });

  it("ignores Opening Credits, early chapters, and chapters of an unbelievable length", () => {
    expect(chapterCredits([{ startSeconds: 95.5, endSeconds: 160, title: "Opening Credits" }], 3000)).toBeUndefined();
    expect(chapterCredits([{ startSeconds: 10, endSeconds: 70, title: "Credits" }], 3000)).toBeUndefined();
    expect(chapterCredits([{ startSeconds: 1200, endSeconds: 1203, title: "Credits" }], 1203)).toBeUndefined();
    expect(chapterCredits([{ startSeconds: 1200, endSeconds: 2000, title: "Credits" }], 2000)).toBeUndefined();
  });

  it("spots a unique Post-credits scene in the sound, ignoring silence or shared outros", async () => {
    const credits = tune(99, 20, SAMPLE_RATE);
    const partner = fingerprint(join16(tune(101, 20, SAMPLE_RATE), credits));

    // Unique 20 s scene after the Credits: Post-credits scene.
    const withScene = fingerprint(join16(tune(102, 10, SAMPLE_RATE), credits, tune(103, 20, SAMPLE_RATE)));
    expect(await hasPostCreditsScene(withScene, 100, 130, [partner])).toBe(true);

    // Only 8 s after the Credits: too short.
    const shortTag = fingerprint(join16(tune(102, 10, SAMPLE_RATE), credits, tune(103, 8, SAMPLE_RATE)));
    expect(await hasPostCreditsScene(shortTag, 100, 130, [partner])).toBe(false);

    // 20 s of silence after the Credits: not a scene.
    const silentTail = fingerprint(join16(tune(102, 10, SAMPLE_RATE), credits, new Int16Array(20 * SAMPLE_RATE)));
    expect(await hasPostCreditsScene(silentTail, 100, 130, [partner])).toBe(false);

    // 20 s shared studio outro after a gap: not a unique Post-credits scene.
    const sharedOutro = tune(200, 20, SAMPLE_RATE);
    const partnerWithOutro = fingerprint(join16(tune(101, 10, SAMPLE_RATE), credits, tune(104, 4, SAMPLE_RATE), sharedOutro));
    const ownWithOutro = fingerprint(join16(tune(102, 10, SAMPLE_RATE), credits, tune(105, 4, SAMPLE_RATE), sharedOutro));
    expect(await hasPostCreditsScene(ownWithOutro, 100, 130, [partnerWithOutro])).toBe(false);
  });
});

type Version = {
  fileName: string;
  intro: { startSeconds: number; endSeconds: number } | null;
  introStatus: "found" | "none" | "checking" | "queued" | "waiting" | null;
  credits: { startSeconds: number; endSeconds: number } | null;
  creditsStatus: "found" | "none" | "checking" | "queued" | "waiting" | null;
  postCreditsScene: boolean;
};
type IntroSummary = { checking: unknown; queued: number; done: number; waiting: number };

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;
let work: string | undefined;

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  if (work) await rm(work, { recursive: true, force: true });
  server = undefined;
  mediaFolder = undefined;
  work = undefined;
});

const RATE = 22050;

/** Writes a tiny video with the given sound (at [RATE]) and, if given, chapters (start, end, title). */
async function writeEpisode(target: string, sound: Int16Array, chapters: [number, number, string][] = []): Promise<void> {
  work ??= await mkdtemp(join(tmpdir(), "mytvflix-intros-"));
  const wav = join(work, "sound.wav");
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + sound.byteLength, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(sound.byteLength, 40);
  await writeFile(wav, Buffer.concat([header, Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength)]));
  const metadata = join(work, "chapters.txt");
  await writeFile(
    metadata,
    ";FFMETADATA1\n" +
      chapters.map(([start, end, title]) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${start * 1000}\nEND=${end * 1000}\ntitle=${title}\n`).join(""),
  );
  const seconds = sound.length / RATE;
  await run(ffmpegPath as unknown as string, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `testsrc=duration=${seconds}:size=64x48:rate=1`,
    "-i", wav, "-i", metadata,
    "-map", "0:v", "-map", "1:a", "-map_chapters", "2",
    "-c:v", "mpeg4", "-c:a", "aac", target,
  ]);
}

async function introSummary(baseUrl: string): Promise<IntroSummary> {
  return (await (await fetch(`${baseUrl}/v1/intros`)).json()) as IntroSummary;
}

/** Waits until the Intro finder has nothing left to check, then gives every Version. */
async function versionsOnceAllAreChecked(baseUrl: string): Promise<Version[]> {
  for (let tries = 0; tries < 150 && (await introSummary(baseUrl)).queued > 0; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return ((await (await fetch(`${baseUrl}/v1/versions`)).json()) as { items: Version[] }).items;
}

async function versionsOnceIntrosAreChecked(baseUrl: string, expected: number): Promise<Version[]> {
  for (let tries = 0; ; tries++) {
    const response = await fetch(`${baseUrl}/v1/versions`);
    const items = ((await response.json()) as { items: Version[] }).items;
    if (items.filter((v) => v.intro).length >= expected || tries === 100) return items;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

describe("Intros in the API", () => {
  it("gives each Episode's Intro with its Version: from a chapter, or from the sound the Season's Episodes share", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    await writeEpisode(join(mediaFolder.path, "Dark S01E01.mkv"), episodeSound(10, 12, 120, RATE));
    await writeEpisode(join(mediaFolder.path, "Dark S01E02.mkv"), episodeSound(20, 25, 120, RATE));
    // Alone in its Season, so only a chapter can say where its Intro is.
    await writeEpisode(join(mediaFolder.path, "Lost S01E01.mkv"), tune(30, 30, RATE), [
      [0, 6, "Previously"],
      [6, 14, "Intro"],
      [14, 30, "Episode"],
    ]);
    server = await startTestServer(mediaFolder.path);

    const versions = await versionsOnceIntrosAreChecked(server.baseUrl, 3);
    const intro = (fileName: string) => versions.find((v) => v.fileName === fileName)!.intro;

    expect(intro("Lost S01E01.mkv")).toEqual({ startSeconds: 6, endSeconds: 14 });
    expectWithinASecond(intro("Dark S01E01.mkv")!.startSeconds, 12);
    expectWithinASecond(intro("Dark S01E01.mkv")!.endSeconds, 42);
    expectWithinASecond(intro("Dark S01E02.mkv")!.startSeconds, 25);
    expectWithinASecond(intro("Dark S01E02.mkv")!.endSeconds, 55);
    expect(intro("Black Gold (2026).mkv")).toBeNull();
  }, 60_000);

  it("says where each Episode is in finding its Intro, and how far the Server has got", async () => {
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    await writeEpisode(join(mediaFolder.path, "Dark S01E01.mkv"), episodeSound(10, 12, 120, RATE));
    await writeEpisode(join(mediaFolder.path, "Dark S01E02.mkv"), episodeSound(20, 25, 120, RATE));
    // Two Episodes with no sound in common: no Intro.
    await writeEpisode(join(mediaFolder.path, "Fargo S01E01.mkv"), tune(40, 60, RATE));
    await writeEpisode(join(mediaFolder.path, "Fargo S01E02.mkv"), tune(50, 60, RATE));
    // Alone in its Season, with no Intro chapter: nothing to compare it with yet.
    await writeEpisode(join(mediaFolder.path, "Monk S01E01.mkv"), tune(60, 60, RATE));
    server = await startTestServer(mediaFolder.path);

    const versions = await versionsOnceAllAreChecked(server.baseUrl);
    const status = (fileName: string) => versions.find((v) => v.fileName === fileName)!.introStatus;

    expect(status("Dark S01E01.mkv")).toBe("found");
    expect(status("Dark S01E02.mkv")).toBe("found");
    expect(status("Fargo S01E01.mkv")).toBe("none");
    expect(status("Fargo S01E02.mkv")).toBe("none");
    expect(status("Monk S01E01.mkv")).toBe("waiting");
    expect(status("Black Gold (2026).mkv")).toBeNull();
    expect(await introSummary(server.baseUrl)).toEqual({ checking: null, queued: 0, done: 4, waiting: 1 });
  }, 60_000);

  it("finds Credits and Post-credits scenes from chapters or shared ending sound, and marks reaching Credits Watched", async () => {
    const endingTheme = tune(77, 20, RATE);
    mediaFolder = await createMediaFolder(["Black Gold (2026).mkv"]);
    // 180 s Episodes → tail window is the last 60 s (120–180 s).
    // Episode 1: Credits at 155–175 s, nothing meaningful after (5 s).
    await writeEpisode(
      join(mediaFolder.path, "Severance S01E01.mkv"),
      join16(tune(110, 155, RATE), endingTheme, tune(111, 5, RATE)),
    );
    // Episode 2: Credits at 135–155 s, followed by a 25 s unique Post-credits scene (155–180 s).
    await writeEpisode(
      join(mediaFolder.path, "Severance S01E02.mkv"),
      join16(tune(120, 135, RATE), endingTheme, tune(121, 25, RATE)),
    );
    // Standalone Episode with a Credits chapter at 80–95 s (80% of 100 s, below 90%) and no Post-credits scene.
    await writeEpisode(join(mediaFolder.path, "Chernobyl S01E01.mkv"), tune(130, 100, RATE), [
      [0, 80, "Episode"],
      [80, 95, "End Credits"],
    ]);
    // Standalone Episode with a Credits chapter followed by a 20 s Post-credits scene.
    await writeEpisode(join(mediaFolder.path, "Loki S01E01.mkv"), tune(140, 100, RATE), [
      [0, 60, "Episode"],
      [60, 80, "Closing Credits"],
      [80, 100, "Epilogue"],
    ]);
    server = await startTestServer(mediaFolder.path);

    const versions = await versionsOnceAllAreChecked(server.baseUrl);
    const of = (fileName: string) => versions.find((v) => v.fileName === fileName)!;

    expectWithinASecond(of("Severance S01E01.mkv").credits!.startSeconds, 155);
    expectWithinASecond(of("Severance S01E01.mkv").credits!.endSeconds, 175);
    expect(of("Severance S01E01.mkv").creditsStatus).toBe("found");
    expect(of("Severance S01E01.mkv").postCreditsScene).toBe(false);

    expectWithinASecond(of("Severance S01E02.mkv").credits!.startSeconds, 135);
    expectWithinASecond(of("Severance S01E02.mkv").credits!.endSeconds, 155);
    expect(of("Severance S01E02.mkv").creditsStatus).toBe("found");
    expect(of("Severance S01E02.mkv").postCreditsScene).toBe(true);

    expect(of("Chernobyl S01E01.mkv").credits).toEqual({ startSeconds: 80, endSeconds: 95 });
    expect(of("Chernobyl S01E01.mkv").creditsStatus).toBe("found");
    expect(of("Chernobyl S01E01.mkv").postCreditsScene).toBe(false);

    expect(of("Loki S01E01.mkv").credits).toEqual({ startSeconds: 60, endSeconds: 80 });
    expect(of("Loki S01E01.mkv").creditsStatus).toBe("found");
    expect(of("Loki S01E01.mkv").postCreditsScene).toBe(true);

    expect(of("Black Gold (2026).mkv").credits).toBeNull();
    expect(of("Black Gold (2026).mkv").creditsStatus).toBeNull();
    expect(of("Black Gold (2026).mkv").postCreditsScene).toBe(false);

    // Watch Progress: Chernobyl S01E01 has Credits at 80 s of 100 s (below 90%).
    const series = ((await (await fetch(`${server.baseUrl}/v1/series`)).json()) as { items: { id: string; title: string }[] }).items;
    const chernobyl = series.find((s) => s.title === "Chernobyl")!;
    const [episode] = ((await (await fetch(`${server.baseUrl}/v1/titles/${chernobyl.id}/seasons/1`)).json()) as {
      episodes: { id: string }[];
    }).episodes;

    const beforeCredits = await fetch(`${server.baseUrl}/v1/episodes/${episode!.id}/progress`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ positionSeconds: 79, durationSeconds: 100 }),
    });
    expect(await beforeCredits.json()).toEqual({ watched: false, progress: { positionSeconds: 79, durationSeconds: 100 } });

    const atCredits = await fetch(`${server.baseUrl}/v1/episodes/${episode!.id}/progress`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ positionSeconds: 80, durationSeconds: 100 }),
    });
    expect(await atCredits.json()).toEqual({ watched: true, progress: null });
  }, 60_000);
});
