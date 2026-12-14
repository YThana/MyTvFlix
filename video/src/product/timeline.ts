// Typed access to timeline.json (written by scripts/product_audio.py) plus the motion helpers
// every scene uses. All times are absolute seconds on the film's clock.
import { Easing, spring, useCurrentFrame } from "remotion";
import data from "./timeline.json";

type Word = { w: string; start: number; end: number };
type CueData = { start: number; end: number; text: string; scene: string; words: Word[] };
type SceneData = { id: string; start: number; end: number };

export const TL = data as unknown as {
  fps: number;
  duration: number;
  durationInFrames: number;
  beat: { bpm: number; t0: number };
  cues: Record<string, CueData>;
  scenes: SceneData[];
  events: Record<string, number>;
  typing: Record<string, { text: string; keys: number[] }>;
};

export const FPS = TL.fps;
export const EV = TL.events;
export const cue = (id: string) => TL.cues[id]!;
export const scene = (id: string) => TL.scenes.find((s) => s.id === id)!;

/** Absolute film time in seconds. */
export const useT = () => useCurrentFrame() / FPS;

export const EASE = Easing.bezier(0.22, 1, 0.36, 1); // expo-ish out
export const EASE_IO = Easing.bezier(0.65, 0, 0.35, 1); // cinematic in-out
export const EASE_IN = Easing.bezier(0.55, 0, 0.9, 0.4);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 0→1 progress between two times, eased. */
export const prog = (t: number, a: number, b: number, ease: (x: number) => number = EASE) =>
  ease(clamp01((t - a) / Math.max(1e-6, b - a)));

export const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** Piecewise keyframes [[time, value], …], eased per segment, held outside the range. */
export const kf = (t: number, frames: [number, number][], ease: (x: number) => number = EASE_IO) => {
  if (t <= frames[0]![0]) return frames[0]![1];
  for (let i = 0; i < frames.length - 1; i++) {
    const [ta, va] = frames[i]!;
    const [tb, vb] = frames[i + 1]!;
    if (t <= tb) return mix(va, vb, ease(clamp01((t - ta) / Math.max(1e-6, tb - ta))));
  }
  return frames[frames.length - 1]![1];
};

/** Spring that starts at `at` (0 before it). */
export const spr = (
  t: number,
  at: number,
  config: { damping?: number; mass?: number; stiffness?: number } = {},
) =>
  t < at
    ? 0
    : spring({
        frame: (t - at) * FPS,
        fps: FPS,
        config: { damping: 15, mass: 0.9, stiffness: 120, ...config },
      });

/** Visible between a and b with soft edges. */
export const vis = (t: number, a: number, b: number, fadeIn = 0.3, fadeOut = 0.3) =>
  prog(t, a, a + fadeIn) * (1 - prog(t, b - fadeOut, b, EASE_IN));

/** Beat pulse (1 on the beat, decaying), for subtle music-reactive light. */
export const beatPulse = (t: number, sharp = 7) => {
  if (t < TL.beat.t0) return 0;
  const spb = 60 / TL.beat.bpm;
  const ph = ((t - TL.beat.t0) / spb) % 1;
  return Math.exp(-ph * sharp);
};

/**
 * Display words of a cue with the time each is spoken. Display text and the aligned words can
 * differ ("MyTvFlix" is spoken as "My TV Flix"), so words are matched by their position in the line.
 */
export const spokenWords = (id: string) => {
  const c = cue(id);
  const display = c.text.split(/\s+/).filter(Boolean);
  const spoken = c.words.length ? c.words : [{ w: c.text, start: c.start, end: c.end }];
  if (display.length === spoken.length) {
    return display.map((w, i) => ({ w, start: spoken[i]!.start, end: spoken[i]!.end }));
  }
  const frac = (list: string[]) => {
    const total = list.join(" ").length;
    let acc = 0;
    return list.map((w) => {
      const f = acc / Math.max(1, total);
      acc += w.length + 1;
      return f;
    });
  };
  const df = frac(display);
  const sf = frac(spoken.map((s) => s.w));
  return display.map((w, i) => {
    let best = 0;
    for (let j = 0; j < sf.length; j++) if (Math.abs(sf[j]! - df[i]!) < Math.abs(sf[best]! - df[i]!)) best = j;
    return { w, start: spoken[best]!.start, end: spoken[best]!.end };
  });
};

/** Deterministic pseudo-random in [0, 1) from an integer seed. */
export const rand = (seed: number) => {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
