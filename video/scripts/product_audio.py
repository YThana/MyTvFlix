"""
MyTvFlix product film: voice-over, original score, sound design and the shared timeline.

One source of truth. This script:
  1. Speaks every narration cue with Kokoro (offline neural TTS, nothing leaves the machine).
  2. Lays the cues out in time and derives scene cuts and animation events from them.
  3. Composes a 48 kHz stereo score and sound design locked to those times, ducks it
     under the voice, masters the mix and writes public/product-mix.wav.
  4. Writes src/product/timeline.json, which the Remotion scenes read, so every motion
     lands on its word.

Run from video/:  npm run product:audio
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import sys
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d
from scipy.signal import butter, fftconvolve, lfilter, resample_poly, sosfilt

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
MODEL_DIR = CACHE / "kokoro"
VO_CACHE = CACHE / "vo"
MIX_OUT = ROOT / "public" / "product-mix.wav"
TIMELINE_OUT = ROOT / "src" / "product" / "timeline.json"
VTT_OUT = ROOT.parent / "website" / "assets" / "mytvflix-product.vtt"

MODEL_URLS = {
    "kokoro-v1.0.onnx": "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx",
    "voices-v1.0.bin": "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin",
}

VOICE = os.environ.get("MYTVFLIX_VOICE", "af_heart")
SPEED = float(os.environ.get("MYTVFLIX_VOICE_SPEED", "0.96"))
SR = 48_000
FPS = 60
BPM = 96
SPB = 60.0 / BPM  # seconds per beat

rng = np.random.default_rng(7)


# ---------------------------------------------------------------------------
# 1. Script
# ---------------------------------------------------------------------------

@dataclass
class Cue:
    id: str
    scene: str
    text: str  # what the viewer reads (on-screen captions use this)
    gap: float  # silence before this cue, in seconds
    say: str | None = None  # what the narrator says, when it must be spelled for TTS


CUES: list[Cue] = [
    Cue("h1", "hook", "You've got a whole collection of films, sitting in a folder on your computer.", 1.4),
    Cue("h2", "hook", "And every movie night, it's the same routine.", 0.5),
    Cue("h3", "hook", "Copy it to a pendrive.", 0.3, "Copy it to a pen drive."),
    Cue("h4", "hook", "Find the right cable.", 0.22),
    Cue("h5", "hook", "And hope it plays.", 0.22),
    Cue("r1", "reveal", "Meet MyTvFlix.", 1.55, "Meet My TV Flix."),
    Cue("r2", "reveal", "Your movies and series, on your Google TV. Over your home Wi-Fi.", 0.55),
    Cue("s1", "setup", "Start it on your Mac, Windows or Linux computer, with one command.", 0.75),
    Cue("s2", "folders", "Point it at your Movies and Series folders.", 0.6),
    Cue("s3", "names", "Messy file names? No problem. It works out what each one is.", 0.6),
    Cue("t1", "tv", "Then open the app on your TV. It finds your computer, all by itself.", 0.75),
    Cue("t2", "library", "And your library looks like a real streaming service.", 0.6),
    Cue("t3", "library", "Posters.", 0.28),
    Cue("t4", "library", "Descriptions.", 0.18),
    Cue("t5", "library", "Series, season by season.", 0.18),
    Cue("p1", "resume", "It picks up right where you left off, on any TV in the house.", 0.75),
    Cue("p2", "skip", "Skip the intro, with one press.", 0.5),
    Cue("p3", "credits", "When the credits roll, the next episode is ready.", 0.6),
    Cue("p4", "credits", "Unless there's a scene after the credits. Then it lets you know.", 0.35),
    Cue("f1", "voice", "Search with your voice.", 0.75),
    Cue("f2", "subtitles", "Subtitles, your way. Fix the timing. Choose the size and colour.", 0.6),
    Cue("v1", "home", "And everything stays at home.", 0.85),
    Cue("v2", "home", "Your videos never leave your computer.", 0.4),
    Cue("v3", "home", "No accounts. No tracking.", 0.35),
    Cue("c1", "cta", "MyTvFlix.", 1.0, "My TV Flix."),
    Cue("c2", "cta", "Free, and open source. Your movies, on your TV.", 0.5),
]
TAIL = 4.2  # music + logo hold after the last word
SCENE_LEAD = 0.4  # a scene cuts in this long before its first word


# ---------------------------------------------------------------------------
# 2. Voice-over
# ---------------------------------------------------------------------------

def ensure_models() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name, url in MODEL_URLS.items():
        target = MODEL_DIR / name
        if target.exists() and target.stat().st_size > 1_000_000:
            continue
        print(f"Downloading {name} …", flush=True)
        tmp = target.with_suffix(".part")
        urllib.request.urlretrieve(url, tmp)
        tmp.rename(target)


_kokoro = None


def tts(text: str) -> np.ndarray:
    """Mono float32 at 48 kHz, trimmed, cached by (voice, speed, text)."""
    global _kokoro
    VO_CACHE.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha1(f"{VOICE}|{SPEED}|{text}".encode()).hexdigest()[:16]
    cached = VO_CACHE / f"{key}.wav"
    if cached.exists():
        audio, _ = sf.read(cached, dtype="float32")
        return audio
    if _kokoro is None:
        from kokoro_onnx import Kokoro

        ensure_models()
        _kokoro = Kokoro(str(MODEL_DIR / "kokoro-v1.0.onnx"), str(MODEL_DIR / "voices-v1.0.bin"))
    samples, rate = _kokoro.create(text, voice=VOICE, speed=SPEED, lang="en-us")
    audio = resample_poly(np.asarray(samples, dtype=np.float64), SR, rate).astype(np.float32)
    audio = trim(audio)
    sf.write(cached, audio, SR, subtype="FLOAT")
    return audio


def trim(x: np.ndarray, thresh: float = 0.012, pad_s: float = 0.03) -> np.ndarray:
    env = maximum_filter1d(np.abs(x), size=int(0.01 * SR))
    idx = np.nonzero(env > thresh * np.max(np.abs(x)) * 4)[0]
    if len(idx) == 0:
        return x
    pad = int(pad_s * SR)
    a = max(0, idx[0] - pad)
    b = min(len(x), idx[-1] + pad)
    out = x[a:b].copy()
    fade = int(0.012 * SR)
    out[:fade] *= np.linspace(0, 1, fade)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out


_whisper = None


def align(text: str, audio: np.ndarray) -> list[dict]:
    """Word timestamps for one spoken cue (Whisper forced alignment), cached next to the audio."""
    global _whisper
    key = hashlib.sha1(f"{VOICE}|{SPEED}|{text}|words".encode()).hexdigest()[:16]
    cached = VO_CACHE / f"{key}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    if _whisper is None:
        from faster_whisper import WhisperModel

        _whisper = WhisperModel("base.en", device="cpu", compute_type="int8")
    x16 = resample_poly(audio.astype(np.float64), 16000, SR).astype(np.float32)
    # Pad with silence so short cues are not dropped by the decoder.
    x16 = np.concatenate([np.zeros(8000, np.float32), x16, np.zeros(16000, np.float32)])
    segs, _ = _whisper.transcribe(
        x16, word_timestamps=True, language="en", condition_on_previous_text=False, beam_size=5
    )
    words = [
        {"w": w.word.strip(), "s": round(float(w.start) - 0.5, 3), "e": round(float(w.end) - 0.5, 3)}
        for seg in segs
        for w in seg.words
    ]
    # Guard against decoder repeats: keep at most the expected number of words, inside the clip.
    expected = len(text.replace("-", " ").split())
    dur = len(audio) / SR
    words = [w for w in words if -0.6 <= w["s"] <= dur][: expected + 1]
    for w in words:
        w["s"] = max(0.0, w["s"])
    cached.write_text(json.dumps(words))
    return words


def norm(word: str) -> str:
    return "".join(ch for ch in word.lower() if ch.isalnum())


def polish_voice(x: np.ndarray) -> np.ndarray:
    """Broadcast-style chain: rumble cut, gentle compression, presence, a breath of room."""
    x = sosfilt(butter(2, 75, "highpass", fs=SR, output="sos"), x)
    # Mud dip: subtract a little of the 200–450 Hz band.
    mud = sosfilt(butter(2, [200, 450], "bandpass", fs=SR, output="sos"), x)
    x = x - 0.22 * mud
    # Presence + air.
    pres = sosfilt(butter(2, [2800, 6000], "bandpass", fs=SR, output="sos"), x)
    air = sosfilt(butter(2, 9000, "highpass", fs=SR, output="sos"), x)
    x = x + 0.28 * pres + 0.18 * air
    # Soft-knee compressor (RMS detector, 2.6:1 above -20 dB).
    det = np.sqrt(lfilter([0.0025], [1, -0.9975], x * x) + 1e-12)
    db = 20 * np.log10(det + 1e-9)
    over = np.maximum(0.0, db - (-20.0))
    gain_db = -over * (1 - 1 / 2.6)
    gain = 10 ** (gain_db / 20)
    gain = lfilter([0.02], [1, -0.98], gain)  # smooth
    x = x * gain
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.82
    return x.astype(np.float64)


# ---------------------------------------------------------------------------
# 3. Timeline
# ---------------------------------------------------------------------------

def build_timeline():
    voice = {}
    t = 0.0
    cues = {}
    words: dict[str, list[dict]] = {}
    for cue in CUES:
        raw = tts(cue.say or cue.text)
        audio = polish_voice(raw)
        t += cue.gap
        dur = len(audio) / SR
        cues[cue.id] = {"start": round(t, 4), "end": round(t + dur, 4), "text": cue.text, "scene": cue.scene}
        words[cue.id] = align(cue.say or cue.text, raw)
        cues[cue.id]["words"] = [{"w": w["w"], "start": round(t + w["s"], 4), "end": round(t + w["e"], 4)} for w in words[cue.id]]
        voice[cue.id] = audio
        t += dur
    total = t + TAIL

    scenes = []
    order = []
    for cue in CUES:
        if not order or order[-1] != cue.scene:
            order.append(cue.scene)
    for i, scene in enumerate(order):
        first = next(c for c in CUES if c.scene == scene)
        start = 0.0 if i == 0 else cues[first.id]["start"] - SCENE_LEAD
        scenes.append({"id": scene, "start": round(start, 4)})
    for i, s in enumerate(scenes):
        s["end"] = scenes[i + 1]["start"] if i + 1 < len(scenes) else round(total, 4)

    def word_at(cue_id: str, word: str) -> float:
        """When a word (or phrase) starts in a cue: aligned timestamps, else by character position."""
        c = cues[cue_id]
        want = [norm(x) for x in word.split()]
        got = c["words"]
        for i in range(len(got) - len(want) + 1):
            if all(norm(got[i + j]["w"]).startswith(want[j][:3]) for j in range(len(want))):
                return round(got[i]["start"], 4)
        print(f"  ! could not align '{word}' in {cue_id}; estimating", file=sys.stderr)
        text = c["text"]
        i = text.lower().find(word.lower())
        frac = max(0, i) / max(1, len(text))
        return round(c["start"] + frac * (c["end"] - c["start"]), 4)

    sc = {s["id"]: s for s in scenes}
    drop = round(cues["r1"]["start"] - 0.06, 4)
    finale = round(cues["c1"]["start"] - 0.06, 4)

    # Terminal typing: one key time per character.
    def keys(start: float, text: str, cps: float = 21.0):
        out, tt = [], start
        for ch in text:
            out.append(round(tt, 4))
            tt += (1 / cps) * (1.0 + 0.35 * rng.uniform(-1, 1)) * (1.6 if ch == " " else 1.0)
        return out, tt

    cmd1 = "npm install -g mytvflix"
    cmd2 = "mytvflix"
    k1, end1 = keys(sc["setup"]["start"] + 0.55, cmd1)
    enter1 = end1 + 0.18
    k2, end2 = keys(enter1 + 0.75, cmd2)
    enter2 = end2 + 0.18

    events = {
        "drop": drop,
        "finale": finale,
        "pendrive": cues["h3"]["start"],
        "cable": cues["h4"]["start"],
        "fail": round(cues["h5"]["start"] + 0.55, 4),
        "collapse": round(cues["h5"]["end"] + 0.35, 4),
        "wifi": word_at("r2", "Over"),
        "enter1": round(enter1, 4),
        "enter2": round(enter2, 4),
        "serverReady": round(enter2 + 0.45, 4),
        "folderMovies": word_at("s2", "Movies"),
        "folderSeries": word_at("s2", "Series"),
        "nameMorph": word_at("s3", "It works"),
        "tvOn": round(cues["t1"]["start"] + 0.15, 4),
        "found": word_at("t1", "finds"),
        "connected": round(cues["t1"]["end"] - 0.1, 4),
        "posters": cues["t3"]["start"],
        "descriptions": cues["t4"]["start"],
        "seasons": cues["t5"]["start"],
        "resume": word_at("p1", "right where"),
        "otherTv": word_at("p1", "any TV"),
        "skipPress": round(cues["p2"]["end"] - 0.3, 4),
        "creditsRoll": word_at("p3", "credits"),
        "nextReady": word_at("p3", "next"),
        "postCredits": word_at("p4", "a scene"),
        "letsKnow": word_at("p4", "Then"),
        "micOn": round(cues["f1"]["start"] + 0.1, 4),
        "voiceHeard": round(cues["f1"]["end"] + 0.05, 4),
        "subTiming": word_at("f2", "Fix"),
        "subSize": word_at("f2", "size"),
        "subColour": word_at("f2", "colour"),
        "homeGlow": cues["v1"]["start"],
        "neverLeave": cues["v2"]["start"],
        "noAccounts": cues["v3"]["start"],
        "noTracking": word_at("v3", "No tracking"),
        "openSource": word_at("c2", "Free"),
        "yourTv": word_at("c2", "Your movies"),
    }

    timeline = {
        "fps": FPS,
        "duration": round(total, 4),
        "durationInFrames": int(math.ceil(total * FPS)),
        "voice": VOICE,
        "beat": {"bpm": BPM, "t0": drop},
        "cues": cues,
        "scenes": scenes,
        "events": events,
        "typing": {"cmd1": {"text": cmd1, "keys": k1}, "cmd2": {"text": cmd2, "keys": k2}},
    }
    return timeline, voice


# ---------------------------------------------------------------------------
# 4. Instruments (vectorised numpy synthesis)
# ---------------------------------------------------------------------------

class Bus:
    def __init__(self, n: int):
        self.l = np.zeros(n)
        self.r = np.zeros(n)
        self.n = n

    def add(self, t: float, mono: np.ndarray, gain: float = 1.0, pan: float = 0.0, width: float = 0.0):
        i = int(round(t * SR))
        if i >= self.n or i + len(mono) <= 0:
            return
        a = max(0, -i)
        b = min(len(mono), self.n - i)
        seg = mono[a:b] * gain
        ang = (pan + 1) * math.pi / 4
        gl, gr = math.cos(ang), math.sin(ang)
        if width > 0:
            # Haas-style widening: delay one side a touch.
            d = int(width * 0.012 * SR)
            segr = np.concatenate([np.zeros(d), seg])[: len(seg)]
            self.l[i + a : i + b] += seg * gl
            self.r[i + a : i + b] += segr * gr
        else:
            self.l[i + a : i + b] += seg * gl
            self.r[i + a : i + b] += seg * gr

    def add_st(self, t: float, l: np.ndarray, r: np.ndarray, gain: float = 1.0):
        i = int(round(t * SR))
        if i >= self.n:
            return
        a = max(0, -i)
        b = min(len(l), self.n - i)
        self.l[i + a : i + b] += l[a:b] * gain
        self.r[i + a : i + b] += r[a:b] * gain


def tvec(dur: float) -> np.ndarray:
    return np.arange(int(dur * SR)) / SR


def hz(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


def adsr(n: int, a: float, d: float, s: float, r: float, hold: float) -> np.ndarray:
    t = np.arange(n) / SR
    env = np.where(t < a, t / max(a, 1e-4), 1.0)
    env = np.where((t >= a) & (t < a + d), 1 - (1 - s) * (t - a) / max(d, 1e-4), env)
    env = np.where((t >= a + d) & (t < hold), s, env)
    env = np.where(t >= hold, s * np.exp(-(t - hold) / max(r, 1e-4) * 4.0), env)
    return env


def lp(x, f, order=2):
    return sosfilt(butter(order, f, "lowpass", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, "highpass", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], "bandpass", fs=SR, output="sos"), x)


def pad_voice(midi: float, dur: float, gain: float, bright: float = 1.0) -> np.ndarray:
    """Super-saw-ish warm pad: 5 detuned saws, low-passed, slow swell."""
    n = int((dur + 2.5) * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    f0 = hz(midi)
    for k, det in enumerate([-0.11, -0.05, 0.0, 0.05, 0.11]):
        f = f0 * 2 ** (det / 12)
        ph = rng.uniform(0, 1)
        saw = 2 * ((t * f + ph) % 1.0) - 1
        out += saw
    out /= 5
    cutoff = 900 + 1500 * bright
    out = lp(out, cutoff, 2)
    env = adsr(n, 1.1, 0.5, 0.85, 1.8, dur)
    return out * env * gain


def piano(midi: float, gain: float, dur: float = 3.2, bright: float = 1.0) -> np.ndarray:
    """Felt-piano tone: inharmonic partials with per-partial decay and a soft hammer."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f0 = hz(midi)
    B = 0.0004
    out = np.zeros(n)
    for p in range(1, 9):
        fp = f0 * p * math.sqrt(1 + B * p * p)
        if fp > 12000:
            break
        amp = (1.0 / p ** 1.25) * (bright if p > 2 else 1.0)
        dec = 1.9 / (1 + 0.55 * (p - 1)) * (220 / max(f0, 110)) ** 0.25
        out += amp * np.sin(2 * math.pi * fp * t + rng.uniform(0, 6.28)) * np.exp(-t / dec)
    hammer = lp(rng.standard_normal(n), 2500) * np.exp(-t / 0.006) * 0.08
    att = np.minimum(1, t / 0.004)
    out = (out + hammer) * att
    return lp(out, 5200) * gain


def pluck(midi: float, gain: float, dur: float = 0.9) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    f0 = hz(midi)
    tone = np.sin(2 * math.pi * f0 * t) + 0.35 * np.sin(4 * math.pi * f0 * t) + 0.12 * np.sin(6 * math.pi * f0 * t)
    env = np.exp(-t / 0.22) * np.minimum(1, t / 0.003)
    return lp(tone * env, 4500) * gain


def sub(midi: float, dur: float, gain: float) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    x = np.sin(2 * math.pi * f * t) + 0.22 * np.sin(4 * math.pi * f * t)
    env = np.minimum(1, t / 0.01) * np.minimum(1, (dur - t) / 0.06).clip(0, 1)
    return x * env * gain


def kick(gain: float) -> np.ndarray:
    t = tvec(0.55)
    f = 46 + 95 * np.exp(-t / 0.035)
    ph = 2 * math.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.2)
    click = hp(rng.standard_normal(len(t)), 2000) * np.exp(-t / 0.004) * 0.25
    return np.tanh((body + click) * 1.4) * gain


def snap(gain: float) -> np.ndarray:
    t = tvec(0.35)
    noise = bp(rng.standard_normal(len(t)), 900, 5000)
    env = np.zeros_like(t)
    for off in (0.0, 0.009, 0.019):
        env += np.where(t >= off, np.exp(-(t - off) / 0.012), 0) * 0.5
    env += np.where(t >= 0.025, np.exp(-(t - 0.025) / 0.09), 0)
    return noise * env * gain


def hat(gain: float, open_: bool = False) -> np.ndarray:
    t = tvec(0.4 if open_ else 0.08)
    noise = hp(rng.standard_normal(len(t)), 7500)
    return noise * np.exp(-t / (0.12 if open_ else 0.018)) * gain


def whoosh(dur: float, gain: float, rising: bool = True) -> tuple[np.ndarray, np.ndarray]:
    """Stereo filtered-noise sweep that pans across."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    noise = rng.standard_normal(n)
    # Time-varying band via crossfaded fixed filters (cheap and smooth).
    lo = bp(noise, 300, 1200)
    mid = bp(noise, 1200, 4000)
    hi = bp(noise, 4000, 11000)
    if rising:
        shape = np.where(u < 0.88, (u / 0.88) ** 2.4, np.clip((1 - u) / 0.12, 0, 1))
    else:
        shape = np.sin(math.pi * u) ** 2
    w_lo = np.clip(1 - u * 1.6, 0, 1)
    w_hi = np.clip(u * 1.6 - 0.6, 0, 1)
    w_mid = 1 - np.abs(u - 0.5) * 1.4
    x = (lo * w_lo + mid * np.clip(w_mid, 0, 1) + hi * w_hi) * shape * gain
    pan = -0.8 + 1.6 * u
    gl = np.cos((pan + 1) * math.pi / 4)
    gr = np.sin((pan + 1) * math.pi / 4)
    return x * gl, x * gr


def swish(gain: float, dur: float = 0.55) -> tuple[np.ndarray, np.ndarray]:
    """Short transition whoosh, peak in the middle."""
    n = int(dur * SR)
    u = np.arange(n) / n
    noise = rng.standard_normal(n)
    body = bp(noise, 500, 6000)
    shape = np.exp(-((u - 0.42) ** 2) / 0.018)
    x = body * shape * gain
    pan = -0.6 + 1.2 * u
    return x * np.cos((pan + 1) * math.pi / 4), x * np.sin((pan + 1) * math.pi / 4)


def impact(gain: float) -> np.ndarray:
    t = tvec(3.0)
    f = 34 + 70 * np.exp(-t / 0.08)
    boom = np.sin(2 * math.pi * np.cumsum(f) / SR) * np.exp(-t / 0.9)
    crack = lp(rng.standard_normal(len(t)), 6000) * np.exp(-t / 0.05) * 0.4
    tail = lp(rng.standard_normal(len(t)), 900) * np.exp(-t / 0.7) * 0.18
    return np.tanh((boom + crack + tail) * 1.2) * gain


def riser(dur: float, gain: float) -> tuple[np.ndarray, np.ndarray]:
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    f = 180 * 2 ** (u * 2.5)
    tone = np.sin(2 * math.pi * np.cumsum(f) / SR) * 0.25 + np.sin(2 * math.pi * np.cumsum(f * 1.5) / SR) * 0.12
    noise = hp(rng.standard_normal(n), 2000) * 0.5
    shape = u ** 2.6
    x = (tone + noise) * shape * gain
    l = x
    r = np.concatenate([np.zeros(180), x])[:n]
    return l, r


def tick(gain: float, freq: float = 2400) -> np.ndarray:
    t = tvec(0.06)
    return np.sin(2 * math.pi * freq * t) * np.exp(-t / 0.008) * gain + hp(rng.standard_normal(len(t)), 4000) * np.exp(-t / 0.003) * gain * 0.4


def key_click(gain: float) -> np.ndarray:
    t = tvec(0.05)
    body = bp(rng.standard_normal(len(t)), 1800, 7000) * np.exp(-t / 0.006)
    thock = np.sin(2 * math.pi * rng.uniform(380, 520) * t) * np.exp(-t / 0.01) * 0.5
    return (body + thock) * gain * rng.uniform(0.7, 1.0)


def chime(midis: list[float], gain: float, spread: float = 0.06) -> tuple[np.ndarray, np.ndarray]:
    n = int(2.6 * SR)
    l = np.zeros(n)
    r = np.zeros(n)
    for k, m in enumerate(midis):
        t = np.arange(n) / SR - k * spread
        mask = t >= 0
        tt = np.where(mask, t, 0)
        f = hz(m)
        x = (np.sin(2 * math.pi * f * tt) + 0.3 * np.sin(2 * math.pi * f * 2.76 * tt) * np.exp(-tt / 0.15)) * np.exp(-tt / 0.75) * mask
        x *= np.minimum(1, tt / 0.002)
        p = -0.5 + k / max(1, len(midis) - 1)
        l += x * math.cos((p + 1) * math.pi / 4)
        r += x * math.sin((p + 1) * math.pi / 4)
    return l * gain, r * gain


def glitch(gain: float, dur: float = 0.45) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    sq = np.sign(np.sin(2 * math.pi * 110 * t)) * 0.4 + np.sign(np.sin(2 * math.pi * 116 * t)) * 0.4
    gate = (np.floor(t * 38) % 2 == 0) * 1.0
    crush = np.round(sq * 4) / 4
    x = lp(crush * gate, 3000) * np.exp(-t / 0.25)
    return x * gain


def sparkle(gain: float, base: int = 86, count: int = 7, dur: float = 0.7) -> tuple[np.ndarray, np.ndarray]:
    n = int((dur + 1.2) * SR)
    l = np.zeros(n)
    r = np.zeros(n)
    scale = [0, 2, 4, 7, 9, 12, 14, 16, 19]
    for k in range(count):
        t0 = k * dur / count
        m = base + scale[k % len(scale)]
        x = pluck(m, 1.0, 1.0) * 0.6
        i = int(t0 * SR)
        p = rng.uniform(-0.8, 0.8)
        seg = x[: n - i]
        l[i : i + len(seg)] += seg * math.cos((p + 1) * math.pi / 4)
        r[i : i + len(seg)] += seg * math.sin((p + 1) * math.pi / 4)
    return l * gain, r * gain


def reverb_ir(seconds: float = 2.8, damp: float = 4200) -> tuple[np.ndarray, np.ndarray]:
    n = int(seconds * SR)
    t = np.arange(n) / SR
    decay = np.exp(-t / (seconds / 6.5))
    ir_l = lp(rng.standard_normal(n), damp) * decay
    ir_r = lp(rng.standard_normal(n), damp) * decay
    pre = int(0.018 * SR)
    ir_l = np.concatenate([np.zeros(pre), ir_l])
    ir_r = np.concatenate([np.zeros(pre), ir_r])
    norm = math.sqrt(np.sum(ir_l ** 2))
    return ir_l / norm, ir_r / norm


# ---------------------------------------------------------------------------
# 5. Score + sound design
# ---------------------------------------------------------------------------

# D major, vi–IV–I–V: Bm, G, D, A — two bars each.
PROG = [
    {"root": 47, "pad": [59, 62, 66, 71], "arp": [71, 74, 78, 83, 78, 74]},  # Bm (add 9 colour on top)
    {"root": 43, "pad": [55, 59, 62, 66], "arp": [67, 71, 74, 78, 74, 71]},  # Gmaj7
    {"root": 50, "pad": [57, 62, 66, 69], "arp": [69, 74, 78, 81, 78, 74]},  # D
    {"root": 45, "pad": [57, 61, 64, 69], "arp": [69, 73, 76, 81, 76, 73]},  # A
]
BAR = 4 * SPB
CHORD_LEN = 2 * BAR


def compose(tl: dict, voice: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    total = tl["duration"]
    n = int(total * SR) + SR
    music = Bus(n)  # ducked under voice
    drums = Bus(n)  # ducked a little less
    fx = Bus(n)  # sound design, not ducked
    send = Bus(n)  # reverb send
    vo = Bus(n)

    ev = tl["events"]
    cues = tl["cues"]
    scenes = {s["id"]: s for s in tl["scenes"]}
    drop = ev["drop"]
    finale = ev["finale"]
    home = scenes["home"]["start"]
    cta = scenes["cta"]["start"]
    setup = scenes["setup"]["start"]
    tv = scenes["tv"]["start"]
    play = scenes["resume"]["start"]

    # ---- Intro: tension before the drop ---------------------------------
    drone_dur = drop + 0.2
    for m, g in ((35, 0.05), (47, 0.04), (54, 0.025), (59, 0.018)):
        x = pad_voice(m, drone_dur, g, bright=0.15)
        x *= np.clip(np.arange(len(x)) / (3.5 * SR), 0, 1)
        music.add(0, x, 1.0, pan=rng.uniform(-0.3, 0.3), width=0.5)
        send.add(0, x, 0.5)
    # Sparse felt-piano motif (B – F# – D – C#), slow and thoughtful.
    motif = [(0.9, 71), (2.3, 66), (3.7, 74), (5.6, 73), (7.4, 71), (8.8, 69), (10.6, 66)]
    for at, m in motif:
        if at < drop - 1.0:
            x = piano(m, 0.07, 4.0, bright=0.7)
            music.add(at, x, pan=rng.uniform(-0.35, 0.35))
            send.add(at, x, 0.9)
    # Heartbeat sub from "every movie night".
    hb = cues["h2"]["start"]
    while hb < drop - 1.6:
        x = kick(0.16)
        music.add(hb, lp(x, 180), 1.0)
        music.add(hb + 0.22, lp(x, 160), 0.6)
        hb += 1.3
    # Problem beats: dull thuds on pendrive / cable, glitch on "hope it plays".
    for k in ("pendrive", "cable"):
        fx.add(ev[k], lp(kick(0.22), 400))
        lsw, rsw = swish(0.05, 0.4)
        fx.add_st(ev[k] - 0.15, lsw, rsw)
    fx.add(ev["fail"], glitch(0.09), pan=0.15)
    # Riser into the drop, with a breath of silence right before it.
    rise = drop - ev["collapse"] + 0.3
    rl, rr = riser(max(1.2, rise), 0.11)
    fx.add_st(drop - len(rl) / SR, rl, rr)
    wl, wr = whoosh(max(1.2, rise), 0.12, rising=True)
    fx.add_st(drop - len(wl) / SR, wl, wr)
    # Reverse-swell of the first chord into the drop.
    swell = pad_voice(59, 1.6, 0.07, bright=0.6)[: int(1.6 * SR)][::-1]
    music.add(drop - 1.6, swell)

    # ---- Drop: logo hit ----------------------------------------------------
    hit = impact(0.42)
    fx.add(drop, hit)
    send.add(drop, hit, 0.35)
    cl, cr = chime([74, 78, 81, 86], 0.06, 0.05)
    fx.add_st(drop + 0.02, cl, cr)
    send.add_st(drop + 0.02, cl, cr, 0.8)

    # ---- Main groove ------------------------------------------------------
    end_groove = home
    t = drop
    bar_i = 0
    while t < end_groove - 0.01:
        chord = PROG[(bar_i // 2) % 4]
        chord_dur = min(BAR, end_groove - t)
        # Pad: re-strike on each chord change, sustain across two bars.
        if bar_i % 2 == 0:
            for m in chord["pad"]:
                x = pad_voice(m, min(CHORD_LEN, end_groove - t), 0.034, bright=0.55 if t < setup else 0.75)
                music.add(t, x, pan=rng.uniform(-0.6, 0.6), width=0.6)
                send.add(t, x, 0.45)
        # Felt piano chords on beat 1 of each bar, softly.
        for m in chord["pad"][1:3]:
            x = piano(m + 12, 0.035, 2.5)
            music.add(t, x, pan=0.2)
            send.add(t, x, 0.6)
        # Arp: 8ths, from the setup scene (dotted, airy before it).
        steps = 8
        for s in range(steps):
            at = t + s * SPB / 2
            if at >= end_groove:
                break
            if t < setup and s % 2 == 1:
                continue
            m = chord["arp"][s % len(chord["arp"])]
            x = pluck(m, 0.05 if t >= setup else 0.04, 0.8)
            p = -0.5 if s % 2 == 0 else 0.5
            music.add(at, x, pan=p)
            send.add(at, x, 0.5)
            # Dotted-8th echo.
            music.add(at + SPB * 0.75, x, 0.35, pan=-p)
        # Sub bass from setup, on 8ths with a pumping envelope.
        if t >= setup - 0.01:
            for s in range(8):
                at = t + s * SPB / 2
                if at >= end_groove:
                    break
                x = sub(chord["root"] - 12, SPB / 2 * 0.92, 0.17)
                pump = np.clip(np.arange(len(x)) / (0.09 * SR), 0.25, 1)
                music.add(at, x * pump)
        # Drums: kick from setup, snaps + hats from tv, fuller from play.
        for b in range(4):
            at = t + b * SPB
            if at >= end_groove:
                break
            if at >= setup:
                drums.add(at, kick(0.34))
            if at >= tv and b in (1, 3):
                sn = snap(0.11)
                drums.add(at, sn, pan=0.05)
                send.add(at, sn, 0.3)
            if at >= tv:
                for h in range(2):
                    drums.add(at + h * SPB / 2 + SPB / 4, hat(0.05 if at < play else 0.065), pan=0.35)
            if at >= play and b == 3:
                drums.add(at + SPB / 2, hat(0.04, open_=True), pan=-0.3)
        t += BAR
        bar_i += 1

    # ---- Breakdown: "everything stays at home" -----------------------------
    bd_end = finale
    for m in (50, 57, 62, 66, 69):
        x = pad_voice(m, bd_end - home + 0.4, 0.036, bright=0.35)
        music.add(home, x, pan=rng.uniform(-0.5, 0.5), width=0.7)
        send.add(home, x, 0.6)
    lull = [(0.2, 78), (1.6, 74), (2.9, 76), (4.5, 69), (6.0, 74), (7.4, 73)]
    for at, m in lull:
        if home + at < bd_end - 0.5:
            x = piano(m, 0.06, 3.8)
            music.add(home + at, x, pan=rng.uniform(-0.3, 0.3))
            send.add(home + at, x, 0.9)
    # Soft heartbeat returns, warm this time.
    k = home + 0.3
    while k < bd_end - 1.0:
        drums.add(k, lp(kick(0.2), 250))
        k += BAR / 2
    # Mini riser into the finale.
    rl, rr = riser(2.2, 0.07)
    fx.add_st(finale - 2.2, rl, rr)

    # ---- Finale: big chord, logo hit, long ring-out ---------------------------
    fx.add(finale, impact(0.34))
    for m in (38, 50, 57, 62, 66, 69, 74, 78):
        x = pad_voice(m, total - finale - 0.6, 0.05, bright=0.8)
        x *= np.exp(-np.arange(len(x)) / SR / 14.0)
        music.add(finale, x, pan=rng.uniform(-0.7, 0.7), width=0.6)
        send.add(finale, x, 0.5)
    # Outro arpeggio (D add9) carrying the end card, thinning out towards the last frame.
    outro = [62, 66, 69, 74, 76, 74, 69, 66]
    at = finale + BAR
    k = 0
    while at < total - 1.2:
        fade = 1 - (at - finale) / (total - finale)
        x = pluck(outro[k % len(outro)] + 12, 0.045 * (0.5 + 0.5 * fade), 0.9)
        p = -0.45 if k % 2 == 0 else 0.45
        music.add(at, x, pan=p)
        music.add(at + SPB * 0.75, x, 0.3, pan=-p)
        send.add(at, x, 0.7)
        at += SPB / 2
        k += 1
    # End-card button: soft chime + warm sub swell as the address appears.
    end_card = scenes["cta"]["end"] - 3.6
    l, r = chime([86, 90, 93, 98], 0.05, 0.09)
    fx.add_st(end_card + 0.2, l, r)
    send.add_st(end_card + 0.2, l, r, 1.0)
    for m in (50, 62, 69):
        x = piano(m, 0.07, 4.0)
        music.add(end_card + 0.2, x, pan=rng.uniform(-0.3, 0.3))
        send.add(end_card + 0.2, x, 0.8)
    for i_, m in enumerate([74, 78, 81, 86, 90]):
        x = piano(m, 0.06, 4.5)
        music.add(finale + 0.05 + i_ * 0.11, x, pan=-0.5 + i_ * 0.25)
        send.add(finale + 0.05 + i_ * 0.11, x, 1.0)
    music.add(finale, sub(26, 3.6, 0.2) * np.exp(-np.arange(int(3.6 * SR)) / SR / 1.4))
    sl, sr_ = sparkle(0.05, 86, 8, 1.1)
    fx.add_st(finale + 0.3, sl, sr_)
    send.add_st(finale + 0.3, sl, sr_, 0.8)

    # ---- Scene transitions --------------------------------------------------
    for s in tl["scenes"][1:]:
        if s["id"] in ("reveal", "cta"):
            continue  # those get the impact instead
        l, r = swish(0.07, 0.6)
        fx.add_st(s["start"] - 0.26, l, r)
        send.add_st(s["start"] - 0.26, l, r, 0.3)

    # ---- UI sound design --------------------------------------------------
    for cmd in ("cmd1", "cmd2"):
        for kt in tl["typing"][cmd]["keys"]:
            fx.add(kt, key_click(0.07), pan=rng.uniform(-0.15, 0.15))
    for e in ("enter1", "enter2"):
        fx.add(ev[e], key_click(0.12), pan=0)
    l, r = chime([81, 86], 0.05, 0.08)
    fx.add_st(ev["serverReady"], l, r)
    send.add_st(ev["serverReady"], l, r, 0.6)
    for e, m in (("folderMovies", 88), ("folderSeries", 91)):
        fx.add(ev[e] + 0.25, tick(0.06, hz(m)), pan=-0.3 if m == 88 else 0.3)
        fx.add(ev[e] + 0.25, lp(kick(0.12), 300))
    # Name morph: scramble ticks, then a resolve sparkle.
    for i_ in range(14):
        fx.add(ev["nameMorph"] - 0.5 + i_ * 0.035, tick(0.018, 3000 + 200 * (i_ % 5)), pan=rng.uniform(-0.4, 0.4))
    l, r = sparkle(0.04, 90, 5, 0.4)
    fx.add_st(ev["nameMorph"] + 0.05, l, r)
    send.add_st(ev["nameMorph"] + 0.05, l, r, 0.7)
    # Radar pings and the connect chime.
    for i_ in range(3):
        x = piano(93, 0.035, 1.5)
        fx.add(ev["tvOn"] + 0.2 + i_ * 0.55, x, pan=-0.4 + i_ * 0.4)
        send.add(ev["tvOn"] + 0.2 + i_ * 0.55, x, 1.0)
    l, r = chime([78, 83, 86, 90], 0.055, 0.06)
    fx.add_st(ev["connected"], l, r)
    send.add_st(ev["connected"], l, r, 0.7)
    for e in ("posters", "descriptions", "seasons"):
        fx.add(ev[e], tick(0.05, 1900), pan=0)
        l, r = swish(0.025, 0.35)
        fx.add_st(ev[e] - 0.12, l, r)
    fx.add(ev["resume"], tick(0.04, 1500))
    # Skip intro: button press + whip.
    fx.add(ev["skipPress"], tick(0.09, 1300))
    fx.add(ev["skipPress"], lp(kick(0.16), 500))
    l, r = swish(0.09, 0.45)
    fx.add_st(ev["skipPress"] + 0.02, l, r)
    fx.add(ev["nextReady"], tick(0.04, 1700))
    l, r = sparkle(0.045, 86, 6, 0.6)
    fx.add_st(ev["postCredits"], l, r)
    send.add_st(ev["postCredits"], l, r, 0.7)
    # Voice search: mic-on blip, recognised chime.
    fx.add(ev["micOn"], tick(0.06, 1046))
    fx.add(ev["micOn"] + 0.07, tick(0.06, 1568))
    l, r = chime([86, 90], 0.04, 0.07)
    fx.add_st(ev["voiceHeard"], l, r)
    for e in ("subTiming", "subSize", "subColour"):
        fx.add(ev[e], tick(0.045, 2100), pan=0.4)
    # Home: warm glow swell, then two soft stamps.
    for e in ("noAccounts", "noTracking"):
        fx.add(ev[e], lp(kick(0.13), 300))
        fx.add(ev[e], tick(0.03, 1200))

    # ---- Voice ------------------------------------------------------------
    for cid, audio in voice.items():
        vo.add(cues[cid]["start"], audio, 1.0)
        send.add(cues[cid]["start"], audio, 0.06)

    # ---- Mix --------------------------------------------------------------
    # Sidechain: voice activity envelope (attack 60 ms, release 350 ms).
    act = np.zeros(n)
    for c in cues.values():
        a = int(max(0, c["start"] - 0.06) * SR)
        b = int(min(n, (c["end"] + 0.12) * SR))
        act[a:b] = 1
    att = math.exp(-1 / (0.06 * SR))
    rel = math.exp(-1 / (0.35 * SR))
    # Asymmetric smoothing: run twice (rise fast, fall slow) using lfilter + max.
    up = lfilter([1 - att], [1, -att], act)
    down = lfilter([1 - rel], [1, -rel], act)
    env = np.maximum(up * (act > 0), down)
    env = np.clip(env, 0, 1)
    duck_music = 1 - 0.55 * env  # about -7 dB under the voice
    duck_drums = 1 - 0.3 * env

    ir_l, ir_r = reverb_ir(3.0)
    wet_l = fftconvolve(hp(send.l, 180), ir_l)[:n]
    wet_r = fftconvolve(hp(send.r, 180), ir_r)[:n]

    music_l = (music.l + wet_l * 0.55) * duck_music
    music_r = (music.r + wet_r * 0.55) * duck_music
    out_l = hp(music_l, 28) + drums.l * duck_drums + fx.l + vo.l * 1.0
    out_r = hp(music_r, 28) + drums.r * duck_drums + fx.r + vo.r * 1.0

    # Make-up gain towards ~-16 LUFS for the web (speech-led RMS target).
    rms = math.sqrt(np.mean((out_l ** 2 + out_r ** 2) / 2))
    makeup = 10 ** ((-17.0 - 20 * math.log10(rms + 1e-12)) / 20)
    out_l *= makeup
    out_r *= makeup
    # Glue: gentle bus saturation, then a look-ahead peak limiter to -1 dBFS.
    out_l = np.tanh(out_l * 0.95) / 0.95
    out_r = np.tanh(out_r * 0.95) / 0.95
    peak = np.maximum(np.abs(out_l), np.abs(out_r))
    look = int(0.005 * SR)
    env_pk = maximum_filter1d(peak, size=look * 2 + 1)
    ceiling = 10 ** (-1.0 / 20)
    g = np.minimum(1.0, ceiling / (env_pk + 1e-9))
    g = lfilter([0.002], [1, -0.998], g - 1) + 1  # smooth release
    g = np.minimum(g, ceiling / (env_pk + 1e-9))
    out_l *= g
    out_r *= g

    # Fades and trim to the exact duration.
    m = int(total * SR)
    out_l = out_l[:m]
    out_r = out_r[:m]
    fin = int(1.6 * SR)
    fade = np.linspace(1, 0, fin) ** 2
    out_l[-fin:] *= fade
    out_r[-fin:] *= fade
    return out_l, out_r


def write_vtt(tl: dict) -> None:
    """Captions for the website's <track>, one cue per narration line."""

    def ts(x: float) -> str:
        h, rem = divmod(x, 3600)
        m, sec = divmod(rem, 60)
        return f"{int(h):02d}:{int(m):02d}:{sec:06.3f}"

    lines = ["WEBVTT", ""]
    cues = list(tl["cues"].values())
    for i, c in enumerate(cues):
        end = c["end"] + 0.25
        if i + 1 < len(cues):
            end = min(end, cues[i + 1]["start"] - 0.01)
        lines += [f"{ts(c['start'])} --> {ts(end)}", c["text"], ""]
    VTT_OUT.write_text("\n".join(lines))


def main() -> None:
    tl, voice = build_timeline()
    TIMELINE_OUT.parent.mkdir(parents=True, exist_ok=True)
    TIMELINE_OUT.write_text(json.dumps(tl, indent=2) + "\n")
    write_vtt(tl)
    l, r = compose(tl, voice)
    MIX_OUT.parent.mkdir(parents=True, exist_ok=True)
    sf.write(MIX_OUT, np.stack([l, r], axis=1).astype(np.float32), SR, subtype="PCM_24")
    rms = 20 * math.log10(math.sqrt(np.mean((l ** 2 + r ** 2) / 2)) + 1e-12)
    print(f"Timeline: {tl['duration']:.2f}s, {len(tl['scenes'])} scenes, {len(tl['cues'])} cues -> {TIMELINE_OUT.relative_to(ROOT)}")
    print(f"Mix: {MIX_OUT.relative_to(ROOT)}  (RMS {rms:.1f} dBFS, peak {20*math.log10(max(np.max(np.abs(l)), np.max(np.abs(r)))):.1f} dBFS)")
    for s in tl["scenes"]:
        print(f"  {s['id']:<10} {s['start']:6.2f} – {s['end']:6.2f}")


if __name__ == "__main__":
    sys.exit(main())
