// Generates a lush, cinema-grade stereo 48kHz WAV soundtrack + frame-synced UI/motion SFX
// for the 28-second (1680 frames @ 60fps, 120 BPM) MyTvFlix promo video.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SR = 48_000;
const FPS = 60;
const DURATION_S = 28;
const TOTAL_SAMPLES = SR * DURATION_S;

const L = new Float32Array(TOTAL_SAMPLES);
const R = new Float32Array(TOTAL_SAMPLES);
// Reverb send bus (pads, arps, chimes, whooshes)
const revL = new Float32Array(TOTAL_SAMPLES);
const revR = new Float32Array(TOTAL_SAMPLES);

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const frameToSec = (f: number) => f / FPS;

// Deterministic PRNG for noise & textures
let seed = 0x5f3759df;
function rand(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 0xffffffff) * 2 - 1;
}

function addSample(i: number, l: number, r: number, revSend = 0) {
  if (i < 0 || i >= TOTAL_SAMPLES) return;
  L[i] += l;
  R[i] += r;
  if (revSend > 0) {
    revL[i] += l * revSend;
    revR[i] += r * revSend;
  }
}

// Equal-power stereo pan (-1 = left, +1 = right)
function panGains(pan: number): [number, number] {
  const a = ((pan + 1) * 0.25) * Math.PI;
  return [Math.cos(a), Math.sin(a)];
}

/** Warm analog pad chord with detuned harmonic partials and slow filter warmth. */
function addPadChord(startS: number, durS: number, midis: number[], gain: number, releaseS = 1.4) {
  const start = Math.floor(startS * SR);
  const totalLen = Math.floor((durS + releaseS) * SR);
  const attack = Math.floor(0.65 * SR);
  const releaseStart = Math.floor(durS * SR);

  for (let v = 0; v < midis.length; v++) {
    const baseHz = midiToHz(midis[v]!);
    const pan = midis.length === 1 ? 0 : -0.65 + (1.3 * v) / (midis.length - 1);
    const [gL, gR] = panGains(pan);
    const detuneA = baseHz * 0.9978;
    const detuneB = baseHz * 1.0022;
    let ph1 = rand() * Math.PI * 2;
    let ph2 = rand() * Math.PI * 2;
    const d1 = (2 * Math.PI * detuneA) / SR;
    const d2 = (2 * Math.PI * detuneB) / SR;
    const voiceGain = gain / Math.sqrt(midis.length);

    for (let k = 0; k < totalLen; k++) {
      const idx = start + k;
      if (idx >= TOTAL_SAMPLES) break;
      let env = 1;
      if (k < attack) env = 0.5 - 0.5 * Math.cos((Math.PI * k) / attack);
      else if (k > releaseStart) {
        const u = Math.min(1, (k - releaseStart) / (totalLen - releaseStart));
        env = Math.pow(1 - u, 1.8);
      }
      ph1 += d1;
      ph2 += d2;
      // Smooth warm harmonics (no harsh high aliasing)
      const s1 = Math.sin(ph1) + 0.32 * Math.sin(2 * ph1) + 0.11 * Math.sin(3 * ph1) + 0.04 * Math.sin(4 * ph1);
      const s2 = Math.sin(ph2) + 0.28 * Math.sin(2 * ph2) + 0.09 * Math.sin(3 * ph2);
      const sample = (s1 * 0.55 + s2 * 0.45) * 0.55 * env * voiceGain;
      addSample(idx, sample * gL, sample * gR, 0.42);
    }
  }
}

/** Deep warm sub-bass with subtle 2nd harmonic and sidechain ducking on the beat. */
function addSubBass(startS: number, durS: number, midi: number, gain: number, duckBeats: boolean) {
  const start = Math.floor(startS * SR);
  const len = Math.floor(durS * SR);
  const hz = midiToHz(midi);
  const dph = (2 * Math.PI * hz) / SR;
  let ph = 0;

  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= TOTAL_SAMPLES) break;
    const t = k / SR;
    const envIn = Math.min(1, t / 0.04);
    const envOut = Math.min(1, (durS - t) / 0.12);
    // Gentle sidechain breathing at 120 BPM (every 0.5s)
    let duck = 1;
    if (duckBeats) {
      const beatPhase = ((startS + t) % 0.5) / 0.5;
      duck = 0.52 + 0.48 * Math.min(1, beatPhase * 3.2);
    }
    ph += dph;
    const sample = (Math.sin(ph) * 0.85 + Math.sin(2 * ph) * 0.18) * envIn * envOut * duck * gain;
    addSample(idx, sample, sample, 0.04);
  }
}

/** Warm felt / bell pluck with dotted-eighth stereo ping-pong delay. */
function addPluck(startS: number, midi: number, gain: number, pan = 0, decayS = 0.7, delayMix = 0.34) {
  const hz = midiToHz(midi);
  const taps = [
    { offsetS: 0, g: 1, p: pan },
    { offsetS: 0.375, g: delayMix, p: -pan * 0.85 },
    { offsetS: 0.75, g: delayMix * 0.48, p: pan * 0.7 },
    { offsetS: 1.125, g: delayMix * 0.22, p: -pan * 0.5 },
  ];

  for (const tap of taps) {
    const start = Math.floor((startS + tap.offsetS) * SR);
    const len = Math.floor(decayS * 3.2 * SR);
    const [gL, gR] = panGains(tap.p);
    const amp = gain * tap.g;
    for (let k = 0; k < len; k++) {
      const idx = start + k;
      if (idx >= TOTAL_SAMPLES) break;
      const t = k / SR;
      const env = Math.min(1, t / 0.005) * Math.exp(-t / decayS);
      const brightEnv = Math.exp(-t / (decayS * 0.22));
      const w = 2 * Math.PI * hz * t;
      const s =
        (Math.sin(w) +
          0.35 * brightEnv * Math.sin(2 * w) +
          0.14 * brightEnv * Math.sin(3 * w) +
          0.05 * brightEnv * Math.sin(5 * w)) *
        0.65 *
        env *
        amp;
      addSample(idx, s * gL, s * gR, 0.38);
    }
  }
}

/** Soft modern electronic kick (punchy low thump, never muddy). */
function addKick(startS: number, gain = 0.34) {
  const start = Math.floor(startS * SR);
  const len = Math.floor(0.24 * SR);
  let ph = 0;
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= TOTAL_SAMPLES) break;
    const t = k / SR;
    const hz = 44 + 92 * Math.exp(-t / 0.028);
    ph += (2 * Math.PI * hz) / SR;
    const env = Math.min(1, t / 0.002) * Math.exp(-t / 0.095);
    const click = Math.exp(-t / 0.004) * Math.sin(2 * Math.PI * 1400 * t) * 0.14;
    const s = (Math.sin(ph) * env + click) * gain;
    addSample(idx, s, s, 0.03);
  }
}

/** Crisp minimal brushed hi-hat. */
function addHat(startS: number, gain = 0.045, open = false, pan = 0.15) {
  const start = Math.floor(startS * SR);
  const decay = open ? 0.11 : 0.026;
  const len = Math.floor(decay * 5 * SR);
  const [gL, gR] = panGains(pan);
  let prev1 = 0;
  let prev2 = 0;
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= TOTAL_SAMPLES) break;
    const t = k / SR;
    const env = Math.min(1, t / 0.0015) * Math.exp(-t / decay);
    const n = rand();
    // Simple 2-stage high-pass for silky crispness
    const hp1 = n - prev1 * 0.85;
    prev1 = n;
    const hp2 = hp1 - prev2 * 0.82;
    prev2 = hp1;
    const s = hp2 * env * gain;
    addSample(idx, s * gL, s * gR, 0.12);
  }
}

/** Soft rimshot / clap accent. */
function addRim(startS: number, gain = 0.085) {
  const start = Math.floor(startS * SR);
  const len = Math.floor(0.11 * SR);
  let prev = 0;
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= TOTAL_SAMPLES) break;
    const t = k / SR;
    const body = Math.sin(2 * Math.PI * 680 * t) * Math.exp(-t / 0.012) * 0.5;
    const n = rand();
    const bp = (n - prev * 0.7) * Math.exp(-t / 0.028) * 0.6;
    prev = n;
    const s = (body + bp) * gain;
    addSample(idx, s * 0.92, s * 1.08, 0.28);
  }
}

/** Smooth cinematic bandpass-swept stereo whoosh for scene transitions. */
function addWhoosh(centerS: number, durS = 0.65, gain = 0.18, panFrom = -0.5, panTo = 0.5) {
  const start = Math.floor((centerS - durS * 0.55) * SR);
  const len = Math.floor(durS * SR);
  let lp1 = 0;
  let lp2 = 0;
  let hp = 0;
  let prev = 0;

  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= TOTAL_SAMPLES) break;
    const u = k / len;
    const env = Math.sin(Math.PI * u) * Math.pow(Math.sin(Math.PI * u), 0.7);
    // Sweep filter cutoff smoothly up then down
    const cutoff = 280 + 2600 * Math.pow(Math.sin(Math.PI * u), 1.4);
    const alpha = Math.min(0.65, (2 * Math.PI * cutoff) / (SR + 2 * Math.PI * cutoff));
    const n = rand();
    hp = 0.96 * (hp + n - prev);
    prev = n;
    lp1 += alpha * (hp - lp1);
    lp2 += alpha * (lp1 - lp2);
    const pan = panFrom + (panTo - panFrom) * u;
    const [gL, gR] = panGains(pan);
    const s = lp2 * env * gain * 2.2;
    addSample(idx, s * gL, s * gR, 0.45);
  }
}

/** Tactile UI click / keystroke tap. */
function addClick(startS: number, pitchHz = 1150, gain = 0.08, pan = 0) {
  const start = Math.floor(startS * SR);
  const len = Math.floor(0.032 * SR);
  const [gL, gR] = panGains(pan);
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= TOTAL_SAMPLES) break;
    const t = k / SR;
    const env = Math.exp(-t / 0.0055);
    const s = (Math.sin(2 * Math.PI * pitchHz * t) * 0.7 + rand() * 0.25) * env * gain;
    addSample(idx, s * gL, s * gR, 0.15);
  }
}

/** Shimmering harmonic glass chime (Wi-Fi connect, Skip intro, Logo resolve). */
function addChime(startS: number, midis: number[], gain = 0.14, spreadS = 0.055) {
  midis.forEach((m, i) => {
    const pan = -0.35 + (0.7 * i) / Math.max(1, midis.length - 1);
    addPluck(startS + i * spreadS, m, gain, pan, 0.95, 0.4);
  });
}

/** Deep cinematic sub-impact on hero reveals. */
function addSubImpact(startS: number, gain = 0.36) {
  const start = Math.floor(startS * SR);
  const len = Math.floor(1.1 * SR);
  let ph = 0;
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= TOTAL_SAMPLES) break;
    const t = k / SR;
    const hz = 38 + 68 * Math.exp(-t / 0.065);
    ph += (2 * Math.PI * hz) / SR;
    const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.42);
    const s = Math.sin(ph) * env * gain;
    addSample(idx, s, s, 0.12);
  }
}

// ============================================================================
// MUSICAL ARRANGEMENT (120 BPM, 28s = 14 bars of 2.0s each)
// Key: D minor / F major cinematic modern tech progression
// ============================================================================

// Warm pad chords (every 2 bars / 4.0s)
const chords: [number, number, number[], number][] = [
  // [startS, durS, padMidis, bassMidi]
  [0.0, 4.0, [50, 57, 60, 64, 69], 38],   // Dm9 (cold open -> brand reveal)
  [4.0, 4.0, [46, 53, 57, 60, 62], 34],   // Bbmaj9 (terminal + Wi-Fi)
  [8.0, 4.0, [53, 57, 60, 64, 67], 41],   // Fmaj9 (living room TV)
  [12.0, 4.0, [48, 55, 60, 62, 67], 36],  // Cadd9 (Series + Skip intro setup)
  [16.0, 4.0, [50, 57, 60, 64, 69], 38],  // Dm9 (Skip intro -> Credits/Post-credits)
  [20.0, 4.0, [46, 53, 57, 62, 65], 34],  // Bbmaj7 (Voice, Subtitles, Approved TVs)
  [24.0, 3.6, [53, 57, 60, 64, 69], 41],  // Fmaj7(add6) warm cinematic resolve
];

for (const [startS, durS, notes, bass] of chords) {
  const padGain = startS === 0 ? 0.13 : startS >= 24 ? 0.16 : 0.15;
  addPadChord(startS, durS, notes, padGain, startS >= 24 ? 1.8 : 1.1);
  if (startS >= 2.0) {
    addSubBass(startS, durS, bass, startS >= 24 ? 0.24 : 0.22, startS >= 4.0 && startS < 24.0);
  }
}

// Felt arpeggio motifs (from 4.0s to 24.0s, synced to chord tones)
const arpPatterns: [number, number[]][] = [
  [4.0, [62, 65, 69, 72, 74, 72, 69, 65]],
  [6.0, [62, 65, 69, 74, 72, 69, 65, 62]],
  [8.0, [65, 69, 72, 76, 77, 76, 72, 69]],
  [10.0, [65, 69, 72, 77, 76, 72, 69, 65]],
  [12.0, [67, 72, 74, 79, 76, 74, 72, 67]],
  [14.0, [67, 72, 74, 76, 79, 76, 74, 72]],
  [16.0, [69, 72, 76, 77, 81, 77, 76, 72]],
  [18.0, [69, 72, 76, 81, 79, 76, 72, 69]],
  [20.0, [65, 69, 74, 77, 76, 74, 69, 65]],
  [22.0, [67, 72, 76, 79, 77, 76, 72, 67]],
];

for (const [barStart, notes] of arpPatterns) {
  notes.forEach((m, step) => {
    const t = barStart + step * 0.25; // 8th notes at 120 BPM
    const pan = step % 2 === 0 ? -0.32 : 0.32;
    const accent = step % 4 === 0 ? 0.085 : 0.058;
    addPluck(t, m, accent, pan, 0.45, 0.3);
  });
}

// Minimal modern beat groove (4.0s – 24.0s)
for (let beat = 8; beat < 48; beat++) {
  const t = beat * 0.5;
  const inBar = beat % 4;
  if (inBar === 0 || inBar === 2) addKick(t, 0.29);
  if (inBar === 1 || inBar === 3) addRim(t, 0.065);
  // Crisp 8th-note hats
  addHat(t, 0.028, false, 0.18);
  addHat(t + 0.25, 0.044, inBar === 3, -0.18);
}

// ============================================================================
// PRECISION FRAME-SYNCED MOTION SFX
// ============================================================================

// Scene 1: Kinetic text hits ("No pendrive." / "No copying." / "No accounts.")
addClick(frameToSec(14), 520, 0.14, -0.2);
addClick(frameToSec(50), 620, 0.14, 0.2);
addClick(frameToSec(86), 740, 0.15, 0);
// Brand burst MyTvFlix reveal
addSubImpact(frameToSec(126), 0.34);
addChime(frameToSec(126), [69, 74, 76, 81], 0.11, 0.045);

// Scene transitions: silky stereo whooshes
addWhoosh(frameToSec(240), 0.55, 0.17, -0.5, 0.5);
addWhoosh(frameToSec(540), 0.65, 0.19, 0.5, -0.5);
addWhoosh(frameToSec(705), 0.48, 0.12, -0.4, 0.4);
addWhoosh(frameToSec(870), 0.6, 0.18, -0.5, 0.5);
addWhoosh(frameToSec(1200), 0.6, 0.18, 0.5, -0.5);
addWhoosh(frameToSec(1470), 0.72, 0.2, -0.4, 0.4);

// Scene 2: Soft mechanical typing clicks for `npm install -g mytvflix` + `mytvflix`
for (let f = 266; f <= 334; f += 4) {
  addClick(frameToSec(f), 1100 + ((f * 73) % 380), 0.055, -0.15 + ((f % 3) * 0.12));
}
addClick(frameToSec(340), 760, 0.09, 0); // Enter
for (let f = 356; f <= 380; f += 4) {
  addClick(frameToSec(f), 1180 + ((f * 59) % 320), 0.055, 0.1);
}
addClick(frameToSec(386), 780, 0.09, 0); // Enter
// Wi-Fi discovered chime
addChime(frameToSec(435), [72, 76, 79, 84], 0.11, 0.04);

// Scene 4: Skip intro button press + jump chime, then Post-credits badge chime
addClick(frameToSec(956), 920, 0.12, 0.25);
addChime(frameToSec(960), [74, 79, 81, 86], 0.13, 0.035);
addChime(frameToSec(1070), [76, 81, 84], 0.09, 0.045);

// Scene 5: 4-digit Approved TV PIN (4 · 8 · 1 · 7) ascending glass plucks
addPluck(frameToSec(1320), 72, 0.12, -0.35, 0.45, 0.22);
addPluck(frameToSec(1335), 76, 0.12, -0.12, 0.45, 0.22);
addPluck(frameToSec(1350), 79, 0.12, 0.12, 0.45, 0.22);
addPluck(frameToSec(1365), 84, 0.14, 0.35, 0.7, 0.3);

// Scene 6: Final hero resolve impact + warm shimmer
addSubImpact(frameToSec(1474), 0.34);
addChime(frameToSec(1478), [65, 69, 72, 76, 81], 0.12, 0.055);

// ============================================================================
// STEREO REVERB (4-comb parallel Schroeder reverb with low-pass damping)
// ============================================================================
function applyReverb(inBuf: Float32Array, outBuf: Float32Array, delays: number[], feedback: number) {
  for (const d of delays) {
    const line = new Float32Array(d);
    let lp = 0;
    let idx = 0;
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      const delayed = line[idx]!;
      lp = lp * 0.38 + delayed * 0.62; // warm high-frequency damping
      line[idx] = inBuf[i]! + lp * feedback;
      outBuf[i] += delayed * (0.28 / delays.length);
      if (++idx >= d) idx = 0;
    }
  }
}

applyReverb(revL, L, [1553, 1871, 2111, 2447], 0.62);
applyReverb(revR, R, [1601, 1913, 2179, 2521], 0.62);

// Master fade-in (20ms), fade-out (last 1.4s), soft limiter & normalization to -1 dBFS
const fadeIn = Math.floor(0.02 * SR);
const fadeOutStart = Math.floor(26.6 * SR);
let peak = 0;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  let gain = 1;
  if (i < fadeIn) gain = i / fadeIn;
  else if (i > fadeOutStart) {
    const u = (i - fadeOutStart) / (TOTAL_SAMPLES - fadeOutStart);
    gain = Math.pow(Math.max(0, 1 - u), 1.7);
  }
  L[i] = Math.tanh(L[i]! * 1.15) * gain;
  R[i] = Math.tanh(R[i]! * 1.15) * gain;
  peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
}
const norm = peak > 0 ? 0.88 / peak : 1;

// Write 48kHz 16-bit stereo WAV
const dataBytes = TOTAL_SAMPLES * 4;
const wav = Buffer.alloc(44 + dataBytes);
wav.write("RIFF", 0);
wav.writeUInt32LE(36 + dataBytes, 4);
wav.write("WAVE", 8);
wav.write("fmt ", 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); // PCM
wav.writeUInt16LE(2, 22); // Stereo
wav.writeUInt32LE(SR, 24);
wav.writeUInt32LE(SR * 4, 28);
wav.writeUInt16LE(4, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(dataBytes, 40);

let off = 44;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  const sL = Math.max(-1, Math.min(1, L[i]! * norm));
  const sR = Math.max(-1, Math.min(1, R[i]! * norm));
  wav.writeInt16LE(Math.round(sL * 32767), off);
  wav.writeInt16LE(Math.round(sR * 32767), off + 2);
  off += 4;
}

const outPath = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "soundtrack.wav");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, wav);
console.log(`Wrote ${outPath} (${(wav.length / 1024 / 1024).toFixed(2)} MB, ${DURATION_S}s stereo 48kHz)`);
