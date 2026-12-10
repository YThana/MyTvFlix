// Intro audio matching: finds the Intro two Episodes of a Season share by comparing their sound.
//
// An Episode's opening minutes are turned into an audio fingerprint: one 32-bit value every
// 1/8 s, each bit saying whether one frequency band is louder than the next (the shape of the
// sound's spectrum). The same theme song gives nearly the same values in every Episode, while
// unrelated sound differs in about half the bits. The two fingerprints are compared at every
// time shift (the Intro can start at a different time in each Episode, after a cold open), and
// the longest stretch that stays alike at one shift is the Intro. Exact matches of values are
// too rare between two encodes to look them up, so every shift is tried; that is a few tenths of
// a second per pair of Episodes.

/** Samples per second of the audio fingerprinted (mono, 16-bit). */
export const SAMPLE_RATE = 5512;
/** Samples per analysis window (about 0.37 s) and between windows (1/8 s). */
const WINDOW = 2048;
const HOP = 689;
/** Seconds between two fingerprint values. */
export const STEP_SECONDS = HOP / SAMPLE_RATE;
/** 33 frequency bands between these, so 32 comparisons: one bit each. */
const LOW_HZ = 300;
const HIGH_HZ = 2000;
const BANDS = 33;
/** A window quieter than this (RMS of 16-bit samples) is silence: it matches nothing. */
const SILENCE_RMS = 60;

/** Two values this close (bits that differ, of 32) count as the same sound; unrelated sound differs in about 16. */
const ALIKE_BITS = 6;
/** A stretch may have a gap of sound that differs (a line said over the theme) this long. */
const MAX_GAP_SECONDS = 3.5;
/** At least this share of a stretch must be alike. */
const MIN_ALIKE_SHARE = 0.5;
/** An Intro lasts at least, and at most, this long (Better Call Saul's is 13 s; Band of Brothers' 2.5 minutes). */
export const MIN_INTRO_SECONDS = 10;
export const MAX_INTRO_SECONDS = 150;
/** Credits last at least, and at most, this long. */
export const MIN_CREDITS_SECONDS = 10;
export const MAX_CREDITS_SECONDS = 300;
/** A unique stretch of sound after the Credits at least this long counts as a Post-credits scene. */
export const POST_CREDITS_MIN_SECONDS = 15;
/** Minimum shared stretch considered when checking whether sound after Credits is shared with other Episodes. */
const MIN_SHARED_AFTER_SECONDS = 5;
/** At least this share of [POST_CREDITS_MIN_SECONDS] after the Credits must be non-silent to count as a scene. */
const MIN_POST_CREDITS_SOUND_SECONDS = 4;
/** Time shifts tried before giving other work a turn. */
const SHIFTS_PER_TURN = 400;

export type SpanLimits = { minSeconds: number; maxSeconds: number };
const INTRO_LIMITS: SpanLimits = { minSeconds: MIN_INTRO_SECONDS, maxSeconds: MAX_INTRO_SECONDS };

/** FFT bin where each band starts (the last entry is where the last band ends), log-spaced. */
const BAND_EDGES: readonly number[] = Array.from({ length: BANDS + 1 }, (_, b) =>
  Math.round((LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, b / BANDS)) / (SAMPLE_RATE / WINDOW)),
);
const HANN_WINDOW = new Float64Array(WINDOW).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)));

export type Fingerprint = {
  /** One value per [STEP_SECONDS]. */
  values: Uint32Array;
  /** 1 where the window was silence. */
  silent: Uint8Array;
};

export type Span = { startSeconds: number; endSeconds: number };

/** The Intro as heard in both Episodes, each in its own timeline. */
export type SharedSpan = { a: Span; b: Span };

/** Fingerprints mono 16-bit audio at [SAMPLE_RATE]. */
export function fingerprint(samples: Int16Array): Fingerprint {
  const count = samples.length < WINDOW ? 0 : Math.floor((samples.length - WINDOW) / HOP) + 1;
  const values = new Uint32Array(count);
  const silent = new Uint8Array(count);
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  const energies = new Float64Array(BANDS);
  for (let n = 0; n < count; n++) {
    const offset = n * HOP;
    let power = 0;
    for (let i = 0; i < WINDOW; i++) {
      const s = samples[offset + i]!;
      power += s * s;
      re[i] = s * HANN_WINDOW[i]!;
      im[i] = 0;
    }
    silent[n] = Math.sqrt(power / WINDOW) < SILENCE_RMS ? 1 : 0;
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      let energy = 0;
      for (let k = BAND_EDGES[b]!; k < BAND_EDGES[b + 1]!; k++) energy += re[k]! * re[k]! + im[k]! * im[k]!;
      energies[b] = energy;
    }
    let value = 0;
    for (let b = 0; b < BANDS - 1; b++) if (energies[b]! > energies[b + 1]!) value |= 1 << b;
    values[n] = value >>> 0;
  }
  return { values, silent };
}

/**
 * The longest stretch of sound the two fingerprints share within [limits] (default: Intro limits),
 * or undefined when they share none.
 */
export function sharedSpan(a: Fingerprint, b: Fingerprint, limits: SpanLimits = INTRO_LIMITS): SharedSpan | undefined {
  const minWindows = Math.ceil(limits.minSeconds / STEP_SECONDS);
  if (a.values.length < minWindows || b.values.length < minWindows) return undefined;
  let best: Run | undefined;
  const fromShift = -(b.values.length - minWindows);
  const toShift = a.values.length - minWindows;
  for (let shift = fromShift; shift <= toShift; shift++) {
    best = longer(best, longestAlikeRun(a, b, shift, limits));
  }
  return best && toSpans(best);
}

/** [sharedSpan], giving other work (streaming to the TV) a turn every few hundred time shifts. */
export async function findSharedSpan(a: Fingerprint, b: Fingerprint, limits: SpanLimits = INTRO_LIMITS): Promise<SharedSpan | undefined> {
  const minWindows = Math.ceil(limits.minSeconds / STEP_SECONDS);
  if (a.values.length < minWindows || b.values.length < minWindows) return undefined;
  let best: Run | undefined;
  const fromShift = -(b.values.length - minWindows);
  const toShift = a.values.length - minWindows;
  for (let shift = fromShift; shift <= toShift; shift++) {
    best = longer(best, longestAlikeRun(a, b, shift, limits));
    if (shift % SHIFTS_PER_TURN === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  return best && toSpans(best);
}

/**
 * Whether [own] (a tail fingerprint starting at [tailStartSeconds]) has a Post-credits scene after
 * [creditsEndSeconds]: at least [POST_CREDITS_MIN_SECONDS] of non-silent audio not shared with [partners].
 */
export async function hasPostCreditsScene(
  own: Fingerprint,
  tailStartSeconds: number,
  creditsEndSeconds: number,
  partners: Fingerprint[],
): Promise<boolean> {
  const afterIndex = Math.max(0, Math.round((creditsEndSeconds - tailStartSeconds) / STEP_SECONDS));
  if (afterIndex >= own.values.length) return false;
  const silent = own.silent.subarray(afterIndex);
  let lastSound = -1;
  let soundCount = 0;
  for (let i = 0; i < silent.length; i++) {
    if (!silent[i]) {
      lastSound = i;
      soundCount++;
    }
  }
  const activeSeconds = (lastSound + 1) * STEP_SECONDS;
  const soundSeconds = soundCount * STEP_SECONDS;
  if (activeSeconds < POST_CREDITS_MIN_SECONDS || soundSeconds < MIN_POST_CREDITS_SOUND_SECONDS) return false;

  const trimmed: Fingerprint = {
    values: own.values.subarray(afterIndex, afterIndex + lastSound + 1),
    silent: own.silent.subarray(afterIndex, afterIndex + lastSound + 1),
  };
  for (const partner of partners) {
    const shared = await findSharedSpan(trimmed, partner, {
      minSeconds: MIN_SHARED_AFTER_SECONDS,
      maxSeconds: MAX_CREDITS_SECONDS,
    });
    if (shared && activeSeconds - (shared.a.endSeconds - shared.a.startSeconds) < POST_CREDITS_MIN_SECONDS) {
      return false;
    }
  }
  return true;
}

/** A stretch of [b], from index [first] to [last], alike [a] at [shift] (index in a minus index in b). */
type Run = { shift: number; first: number; last: number };

function longer(x: Run | undefined, y: Run | undefined): Run | undefined {
  if (!x) return y;
  if (!y) return x;
  return y.last - y.first > x.last - x.first ? y : x;
}

function toSpans({ shift, first, last }: Run): SharedSpan {
  const b0 = first * STEP_SECONDS;
  const b1 = (last + 1) * STEP_SECONDS;
  const a0 = (first + shift) * STEP_SECONDS;
  return {
    a: { startSeconds: round(a0), endSeconds: round(a0 + b1 - b0) },
    b: { startSeconds: round(b0), endSeconds: round(b1) },
  };
}

/** The longest stretch of [b] that is alike [a] at [shift], within [limits]. */
function longestAlikeRun(a: Fingerprint, b: Fingerprint, shift: number, limits: SpanLimits): Run | undefined {
  const maxGap = Math.round(MAX_GAP_SECONDS / STEP_SECONDS);
  const from = Math.max(0, -shift);
  const to = Math.min(b.values.length, a.values.length - shift);
  let best: Run | undefined;
  let first = -1;
  let last = -1;
  let alike = 0;
  const close = () => {
    if (first < 0) return;
    const seconds = (last - first + 1) * STEP_SECONDS;
    const share = alike / (last - first + 1);
    if (seconds >= limits.minSeconds && seconds <= limits.maxSeconds && share >= MIN_ALIKE_SHARE) {
      if (!best || last - first > best.last - best.first) best = { shift, first, last };
    }
  };
  for (let j = from; j < to; j++) {
    const i = j + shift;
    const same = !a.silent[i] && !b.silent[j] && bitsDiffering(a.values[i]!, b.values[j]!) <= ALIKE_BITS;
    if (!same) continue;
    if (first >= 0 && j - last > maxGap) {
      close();
      first = -1;
    }
    if (first < 0) {
      first = j;
      alike = 0;
    }
    last = j;
    alike++;
  }
  close();
  return best;
}

function bitsDiffering(x: number, y: number): number {
  let v = (x ^ y) >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** In-place radix-2 FFT; the length must be a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < size / 2; k++) {
        const p = start + k;
        const q = p + size / 2;
        const tr = re[q]! * cr - im[q]! * ci;
        const ti = re[q]! * ci + im[q]! * cr;
        re[q] = re[p]! - tr;
        im[q] = im[p]! - ti;
        re[p] = re[p]! + tr;
        im[p] = im[p]! + ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

function round(seconds: number): number {
  return Math.round(seconds * 10) / 10;
}
