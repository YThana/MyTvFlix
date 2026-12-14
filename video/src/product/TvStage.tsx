import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { cue, EASE, EASE_IN, EASE_IO, EV, kf, mix, prog, rand, scene, spokenWords, spr, useT, vis } from "./timeline";
import { At, C, Crop, Eyebrow, IconCheck, IconLaptop, IconPlay, LogoMark, POSTER, SANS, THUMB_EP2, gradText } from "./ui";

const T = () => ({
  tv: scene("tv").start,
  lib: scene("library").start,
  res: scene("resume").start,
  skip: scene("skip").start,
  cred: scene("credits").start,
  voice: scene("voice").start,
  subs: scene("subtitles").start,
  home: scene("home").start,
});

// ---------------------------------------------------------------------------
// Device
// ---------------------------------------------------------------------------

/** A slim TV: 1920×1080 screen (content in screenshot pixels), bezel, sheen and pedestal. */
const TvDevice: React.FC<{ children: React.ReactNode; sheen?: number; stand?: boolean }> = ({ children, sheen = 0, stand = true }) => (
  <div style={{ position: "relative", width: 1956, height: 1116 + (stand ? 96 : 0) }}>
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 1956,
        height: 1116,
        borderRadius: 28,
        padding: 18,
        background: "linear-gradient(160deg, #2b3038 0%, #12151a 55%, #1d2128 100%)",
        boxShadow: "0 80px 200px rgba(0,0,0,0.75), 0 0 0 2px rgba(255,255,255,0.06), inset 0 1px 0 rgba(255,255,255,0.14)",
      }}
    >
      <div style={{ position: "relative", width: 1920, height: 1080, overflow: "hidden", borderRadius: 10, background: "#020304" }}>
        {children}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `linear-gradient(${115 + sheen * 20}deg, rgba(255,255,255,0) ${30 + sheen * 20}%, rgba(255,255,255,0.07) ${42 + sheen * 20}%, rgba(255,255,255,0) ${56 + sheen * 20}%)`,
            pointerEvents: "none",
          }}
        />
      </div>
    </div>
    {stand && (
      <>
        <div style={{ position: "absolute", left: 978 - 70, top: 1116, width: 140, height: 70, background: "linear-gradient(180deg,#1b1f25,#0e1014)", clipPath: "polygon(20% 0,80% 0,100% 100%,0 100%)" }} />
        <div style={{ position: "absolute", left: 978 - 280, top: 1180, width: 560, height: 16, borderRadius: 16, background: "linear-gradient(180deg,#2a2f37,#111418)", boxShadow: "0 30px 60px rgba(0,0,0,0.7)" }} />
      </>
    )}
  </div>
);

/** Content camera: scale s, focused on screenshot point (fx, fy), clamped so edges never show. */
const Cam: React.FC<{ s: number; fx: number; fy: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ s, fx, fy, children, style }) => {
  const cx = Math.min(1920 - 960 / s, Math.max(960 / s, fx));
  const cy = Math.min(1080 - 540 / s, Math.max(540 / s, fy));
  return (
    <div style={{ position: "absolute", inset: 0, transformOrigin: "0 0", transform: `translate(960px,540px) scale(${s}) translate(${-cx}px,${-cy}px)`, ...style }}>
      {children}
    </div>
  );
};

const Shot1920: React.FC<{ src: string }> = ({ src }) => (
  <Img src={staticFile(src)} style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080 }} />
);

/** Amber focus ring, as the TV App draws focus. */
const Focus: React.FC<{ x: number; y: number; w: number; h: number; r?: number; o?: number; glow?: number }> = ({ x, y, w, h, r = 18, o = 1, glow = 0 }) => (
  <div
    style={{
      position: "absolute",
      left: x - 6,
      top: y - 6,
      width: w + 12,
      height: h + 12,
      borderRadius: r + 6,
      border: `6px solid ${C.accent}`,
      opacity: o,
      boxShadow: `0 0 ${20 + glow * 50}px rgba(232,163,61,${0.4 + glow * 0.4})`,
    }}
  />
);

// ---------------------------------------------------------------------------
// Screen contents
// ---------------------------------------------------------------------------

const Splash: React.FC = () => {
  const t = useT();
  const found = EV.found!;
  const ok = prog(t, found + 0.5, found + 0.8);
  const dots = ".".repeat(1 + (Math.floor(t * 3) % 3));
  return (
    <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 45%, #161b24, #080a0e 70%)", display: "grid", placeItems: "center", fontFamily: SANS }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 50 }}>
        <div style={{ transform: `scale(${1 + Math.sin(t * 4) * 0.025})` }}>
          <LogoMark size={220} id="splash-mark" glow={24} />
        </div>
        <div style={{ position: "relative", height: 60, width: 1400 }}>
          <div style={{ position: "absolute", inset: 0, textAlign: "center", fontSize: 46, color: C.muted, opacity: 1 - ok }}>
            Looking for your Server on the Wi-Fi{dots.padEnd(3, " ")}
          </div>
          <div style={{ position: "absolute", inset: 0, display: "flex", justifyContent: "center", alignItems: "center", gap: 18, fontSize: 46, color: C.text, opacity: ok }}>
            <IconCheck size={50} color={C.ok} stroke={2.6} /> Connected to your computer
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const POSTER_X = [96, 376, 656, 936, 1216, 1496, 1776];

const HomeContent: React.FC = () => {
  const t = useT();
  const { lib } = T();
  const s = kf(t, [
    [EV.connected!, 1.1],
    [lib + 0.4, 1.0],
    [EV.posters! - 0.25, 1.04],
    [EV.posters! + 0.35, 1.55],
    [EV.descriptions! - 0.2, 1.55],
    [EV.descriptions! + 0.35, 1.5],
  ]);
  const fx = kf(t, [
    [EV.posters! - 0.25, 960],
    [EV.posters! + 0.35, 700],
    [EV.descriptions! - 0.2, 760],
    [EV.descriptions! + 0.35, 560],
  ]);
  const fy = kf(t, [
    [EV.posters! - 0.25, 540],
    [EV.posters! + 0.35, 1000],
    [EV.descriptions! - 0.2, 1000],
    [EV.descriptions! + 0.35, 500],
  ]);
  // D-pad focus hopping along the posters.
  const hop = Math.min(2, Math.max(0, Math.floor((t - EV.posters!) / 0.26)));
  const hopP = prog(t, EV.posters! + hop * 0.26, EV.posters! + hop * 0.26 + 0.18);
  const ringX = mix(POSTER_X[hop === 0 ? 0 : hop - 1]!, POSTER_X[hop]!, hop === 0 ? 1 : hopP);
  const ringO = vis(t, EV.posters! + 0.1, EV.descriptions! + 0.1, 0.15, 0.25);
  const lines = [527, 575, 623];
  return (
    <Cam s={s} fx={fx} fy={fy}>
      <Shot1920 src="screens/tv-home.jpg" />
      <Focus x={ringX} y={926} w={248} h={180} r={14} o={ringO} glow={1 - hopP} />
      {lines.map((y, i) => {
        const p = prog(t, EV.descriptions! + 0.15 + i * 0.16, EV.descriptions! + 0.6 + i * 0.16, EASE_IO);
        return (
          <div
            key={y}
            style={{
              position: "absolute",
              left: 92,
              top: y + 20,
              height: 4,
              borderRadius: 4,
              width: [1030, 980, 620][i]! * p,
              background: GRADIENT_BAR,
              opacity: vis(t, EV.descriptions!, EV.seasons! + 0.1, 0.1, 0.2),
              boxShadow: "0 0 14px rgba(232,163,61,0.7)",
            }}
          />
        );
      })}
    </Cam>
  );
};
const GRADIENT_BAR = "linear-gradient(90deg, #ffd08a, #e8a33d, #ff7a45)";

const SeriesContent: React.FC = () => {
  const t = useT();
  const a = EV.seasons!;
  const s = kf(t, [
    [a, 1.12],
    [a + 0.6, 1.3],
    [a + 2.4, 1.36],
  ]);
  return (
    <Cam s={s} fx={kf(t, [[a, 960], [a + 0.6, 900]])} fy={kf(t, [[a, 540], [a + 0.6, 720]])}>
      <Shot1920 src="screens/tv-series.jpg" />
      <Focus x={72} y={593} w={1688} h={262} r={30} o={0.0 + 0.9 * Math.abs(Math.sin((t - a) * 3))} glow={0.5} />
    </Cam>
  );
};

const PlayingContent: React.FC<{ resumeAt: number }> = ({ resumeAt }) => {
  const t = useT();
  const p = spr(t, resumeAt, { damping: 14 });
  const ring = ((t - resumeAt) % 1.1) / 1.1;
  return (
    <AbsoluteFill>
      <Shot1920 src="screens/tv-playing.jpg" />
      {/* Resume toast */}
      <div
        style={{
          position: "absolute",
          left: 960,
          top: 150,
          transform: `translate(-50%, 0) translateY(${(1 - p) * -60}px) scale(${0.8 + 0.2 * p})`,
          opacity: p,
          display: "flex",
          alignItems: "center",
          gap: 22,
          padding: "26px 48px 26px 38px",
          borderRadius: 999,
          background: C.accent,
          color: "#151515",
          fontFamily: SANS,
          fontSize: 50,
          fontWeight: 700,
          boxShadow: "0 30px 80px rgba(0,0,0,0.5), 0 0 60px rgba(232,163,61,0.45)",
          whiteSpace: "nowrap",
        }}
      >
        <IconPlay size={44} color="#151515" /> Resume from 01:54
      </div>
      {/* Playhead pulse */}
      {t > resumeAt && (
        <div
          style={{
            position: "absolute",
            left: 353 - 30,
            top: 962 - 30,
            width: 60,
            height: 60,
            borderRadius: 60,
            border: `4px solid ${C.light}`,
            transform: `scale(${1 + ring * 1.8})`,
            opacity: 1 - ring,
          }}
        />
      )}
    </AbsoluteFill>
  );
};

const SkipContent: React.FC = () => {
  const t = useT();
  const p2 = cue("p2");
  const press = EV.skipPress!;
  const { cred } = T();
  const s = kf(t, [
    [p2.start - 0.3, 1.0],
    [p2.start + 0.5, 1.55],
    [press, 1.6],
    [press + 0.25, 1.5],
  ]);
  const down = t >= press ? Math.max(0, 1 - Math.abs(t - press - 0.06) / 0.08) : 0;
  const ripple = prog(t, press, press + 0.6, EASE);
  const whip = prog(t, cred - 0.2, cred + 0.25, EASE_IN);
  return (
    <AbsoluteFill style={{ transform: `translateX(${-whip * 900}px)`, filter: whip ? `blur(${whip * 24}px)` : undefined }}>
      <Cam s={s} fx={1692} fy={940}>
        <Shot1920 src="screens/tv-skip-intro.jpg" />
        <div
          style={{
            position: "absolute",
            left: 1563,
            top: 898,
            width: 259,
            height: 86,
            borderRadius: 43,
            background: C.accent,
            display: "grid",
            placeItems: "center",
            color: "#151515",
            fontFamily: SANS,
            fontSize: 33,
            fontWeight: 600,
            transform: `scale(${1 - down * 0.1})`,
            boxShadow: `0 0 ${30 + 40 * Math.sin(t * 6) ** 2}px rgba(232,163,61,${t < press ? 0.55 : 0.2})`,
          }}
        >
          Skip intro
        </div>
        {t >= press && (
          <div
            style={{
              position: "absolute",
              left: 1692 - 100,
              top: 940 - 100,
              width: 200,
              height: 200,
              borderRadius: 200,
              border: `5px solid ${C.light}`,
              transform: `scale(${0.4 + ripple * 2.6})`,
              opacity: 1 - ripple,
            }}
          />
        )}
      </Cam>
      <AbsoluteFill style={{ background: "#fff", opacity: t >= press ? Math.exp(-(t - press) * 9) * 0.35 : 0 }} />
    </AbsoluteFill>
  );
};

const CREDITS = [
  ["Directed by", "Jordan Vale"],
  ["Written by", "Sam Okafor · Lee Marchetti"],
  ["Produced by", "Ava Lindqvist"],
  ["Director of Photography", "Ruben Castillo"],
  ["Edited by", "Noor Haddad"],
  ["Music by", "Theo Brandt"],
  ["Production Design", "Mina Park"],
  ["Visual Effects", "Studio Halcyon"],
  ["Sound", "Iris Montague"],
  ["Casting", "Dana Whitfield"],
];

const Btn: React.FC<{ children: React.ReactNode; primary?: boolean; glow?: number }> = ({ children, primary, glow = 0 }) => (
  <div
    style={{
      height: 84,
      padding: "0 44px",
      borderRadius: 42,
      display: "flex",
      alignItems: "center",
      gap: 14,
      fontSize: 32,
      fontWeight: 650,
      background: primary ? C.accent : "rgba(255,255,255,0.1)",
      color: primary ? "#151515" : C.text,
      boxShadow: primary ? `0 0 ${20 + glow * 60}px rgba(232,163,61,${0.3 + glow * 0.5})` : undefined,
      transform: `scale(${1 + glow * 0.05})`,
      whiteSpace: "nowrap",
    }}
  >
    {children}
  </div>
);

const CreditsContent: React.FC = () => {
  const t = useT();
  const roll = EV.creditsRoll!;
  const next = EV.nextReady!;
  const post = EV.postCredits!;
  const know = EV.letsKnow!;
  const scroll = Math.max(0, t - roll + 4.2) * 120;
  const pa = spr(t, next - 0.1, { damping: 16 });
  const swap = prog(t, post - 0.05, post + 0.35);
  const secs = Math.max(1, 10 - Math.floor(Math.max(0, t - next)));
  const knowGlow = t > know ? 0.5 + 0.5 * Math.sin((t - know) * 7) : 0;
  return (
    <AbsoluteFill style={{ background: "#000", fontFamily: SANS }}>
      <div style={{ position: "absolute", left: 40, width: 1000, top: 1080 - scroll, textAlign: "center" }}>
        <div style={{ fontSize: 30, letterSpacing: "0.4em", color: "#888", marginBottom: 90 }}>PIONEER ONE</div>
        {CREDITS.map(([role, name]) => (
          <div key={role} style={{ marginBottom: 64 }}>
            <div style={{ fontSize: 24, letterSpacing: "0.22em", color: "#8a8a8a", textTransform: "uppercase" }}>{role}</div>
            <div style={{ fontSize: 40, color: "#e8e8e8", marginTop: 10 }}>{name}</div>
          </div>
        ))}
      </div>
      {/* Corner panel, as the TV App shows it when the Credits start */}
      <div
        style={{
          position: "absolute",
          right: 96,
          bottom: 96,
          opacity: pa,
          transform: `translateY(${(1 - pa) * 60}px)`,
          background: "rgba(26,31,39,0.94)",
          borderRadius: 24,
          padding: 48,
          minWidth: 840,
          boxShadow: "0 40px 100px rgba(0,0,0,0.6)",
          border: `1px solid ${C.line}`,
        }}
      >
        <div style={{ position: "relative" }}>
          <div style={{ opacity: 1 - swap, position: swap > 0.5 ? "absolute" : "relative", inset: 0 }}>
            <div style={{ fontSize: 46, fontWeight: 650, color: "#f5f5f5" }}>
              Next episode in {secs} {secs === 1 ? "second" : "seconds"}
            </div>
            <div style={{ fontSize: 30, color: C.muted, margin: "12px 0 32px" }}>S1 · E2  The Man From Mars</div>
            <div style={{ display: "flex", gap: 32 }}>
              <Btn primary>
                <IconPlay size={30} color="#151515" /> Next episode
              </Btn>
              <Btn>Watch credits</Btn>
            </div>
          </div>
          <div style={{ opacity: swap, position: swap > 0.5 ? "relative" : "absolute", inset: 0, transform: `translateY(${(1 - swap) * 20}px)` }}>
            <div style={{ fontSize: 46, fontWeight: 650, color: "#f5f5f5", display: "flex", alignItems: "center", gap: 18 }}>
              <span style={{ ...gradText, fontSize: 50 }}>✦</span> There's a scene after the credits
            </div>
            <div style={{ fontSize: 30, color: C.muted, margin: "12px 0 32px" }}>Next: S1 · E2  The Man From Mars</div>
            <div style={{ display: "flex", gap: 32 }}>
              <Btn primary glow={knowGlow}>Skip to scene</Btn>
              <Btn>Next episode</Btn>
              <Btn>Watch credits</Btn>
            </div>
          </div>
        </div>
      </div>
      {/* Sparkle burst on the swap */}
      {t > post && t < post + 1.4 &&
        Array.from({ length: 22 }).map((_, i) => {
          const u = prog(t, post, post + 1.2, EASE);
          const a = rand(i + 11) * Math.PI * 2;
          const d = 120 + rand(i + 31) * 380;
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: 1430 + Math.cos(a) * d * u,
                top: 760 + Math.sin(a) * d * u * 0.6,
                width: 8,
                height: 8,
                borderRadius: 8,
                background: C.light,
                boxShadow: `0 0 16px ${C.accent}`,
                opacity: 1 - u,
              }}
            />
          );
        })}
    </AbsoluteFill>
  );
};

const SearchContent: React.FC = () => {
  const t = useT();
  const on = EV.micOn!;
  const heard = EV.voiceHeard!;
  const listen = vis(t, on, heard + 0.1, 0.15, 0.15);
  const typed = "Sintel".slice(0, Math.max(0, Math.floor((t - heard) * 18)));
  const ring = ((t - on) % 0.9) / 0.9;
  const pick = spr(t, heard + 0.15, { damping: 14 });
  return (
    <Cam s={kf(t, [[scene("voice").start, 1.0], [heard, 1.12]])} fx={700} fy={420}>
      <Shot1920 src="screens/tv-search.jpg" />
      {/* Search field */}
      <div style={{ position: "absolute", left: 96, top: 162, width: 500, height: 88, borderRadius: 20, background: "#1a1f27", display: "flex", alignItems: "center", padding: "0 30px", gap: 20, fontFamily: SANS }}>
        <svg width={30} height={30} viewBox="0 0 24 24" fill="none" stroke={C.muted} strokeWidth={2.2}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        {t < heard ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6, height: 50 }}>
            <span style={{ fontSize: 36, color: C.muted, marginRight: 14, opacity: listen }}>Listening…</span>
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                style={{
                  width: 6,
                  borderRadius: 6,
                  background: C.accent,
                  height: 8 + 34 * listen * Math.abs(Math.sin(t * 11 + i * 0.9) * Math.sin(t * 5.3 + i * 1.7)),
                }}
              />
            ))}
          </div>
        ) : (
          <span style={{ fontSize: 40, color: C.text }}>
            {typed}
            <span style={{ display: "inline-block", width: 3, height: 40, marginLeft: 3, background: C.accent, verticalAlign: -6 }} />
          </span>
        )}
      </div>
      {/* Mic button */}
      <div style={{ position: "absolute", left: 608, top: 162, width: 88, height: 88, borderRadius: 20, background: t > on ? C.accent : "#1a1f27", display: "grid", placeItems: "center", boxShadow: t > on ? "0 0 50px rgba(232,163,61,0.7)" : undefined }}>
        <svg width={40} height={40} viewBox="0 0 24 24" fill="none" stroke={t > on ? "#151515" : C.text} strokeWidth={2}>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
        </svg>
      </div>
      {t > on && t < heard + 0.3 &&
        [0, 0.33, 0.66].map((o) => {
          const r = (ring + o) % 1;
          return <div key={o} style={{ position: "absolute", left: 652 - 44, top: 206 - 44, width: 88, height: 88, borderRadius: 30, border: `3px solid ${C.light}`, transform: `scale(${1 + r * 1.6})`, opacity: (1 - r) * listen }} />;
        })}
      {/* Sintel picked */}
      <div style={{ position: "absolute", left: 810, top: 141, transform: `scale(${1 + pick * 0.05})`, transformOrigin: "50% 50%" }}>
        <Focus x={0} y={0} w={248} h={372} r={14} o={pick} glow={pick} />
      </div>
    </Cam>
  );
};

const SubtitleContent: React.FC = () => {
  const t = useT();
  const a = scene("subtitles").start;
  const timing = EV.subTiming!;
  const size = EV.subSize!;
  const colour = EV.subColour!;
  const s = kf(t, [
    [a, 1.0],
    [timing - 0.4, 1.38],
  ]);
  const later = t >= timing ? Math.max(0, 1 - Math.abs(t - timing - 0.06) / 0.1) : 0;
  const focusY = kf(t, [
    [timing - 0.05, 397],
    [size - 0.15, 397],
    [size + 0.1, 625],
    [colour - 0.15, 625],
    [colour + 0.1, 713],
  ]);
  const focusX = kf(t, [
    [size - 0.15, 1712],
    [size + 0.1, 1408],
  ]);
  const focusW = kf(t, [
    [size - 0.15, 160],
    [size + 0.1, 464],
  ]);
  const focusH = kf(t, [
    [size - 0.15, 64],
    [size + 0.1, 72],
  ]);
  const PANEL = "#14181e";
  return (
    <Cam s={s} fx={1500} fy={520}>
      <Shot1920 src="screens/tv-subtitles.jpg" />
      {/* Calm the screenshot's own focus ring so ours can travel */}
      <div style={{ position: "absolute", left: 1400, top: 214, width: 480, height: 94, background: PANEL, fontFamily: SANS, display: "flex", alignItems: "center", padding: "0 0 0 32px", color: C.text, fontSize: 30 }}>
        English (.srt)
        <span style={{ marginLeft: "auto", marginRight: 46, color: C.accent, fontSize: 30 }}>✓</span>
      </div>
      {/* Timing value */}
      <div style={{ position: "absolute", left: 1580, top: 398, width: 122, height: 62, background: PANEL, display: "grid", placeItems: "center", fontFamily: SANS, fontSize: 31, color: t >= timing ? C.light : C.text, fontWeight: 600 }}>
        {t >= timing ? "+0.5 s" : "0.0 s"}
      </div>
      {/* Size value */}
      <div style={{ position: "absolute", left: 1690, top: 640, width: 180, height: 44, background: PANEL, textAlign: "right", paddingRight: 26, fontFamily: SANS, fontSize: 28, lineHeight: "44px", color: t >= size ? C.light : C.muted }}>
        {t >= size ? "Large" : "Medium"}
      </div>
      {/* Colour value with swatch */}
      <div style={{ position: "absolute", left: 1660, top: 728, width: 210, height: 44, background: PANEL, display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, paddingRight: 26, fontFamily: SANS, fontSize: 28, color: t >= colour ? C.light : C.muted }}>
        <span style={{ width: 22, height: 22, borderRadius: 22, background: "#ffd400", transform: `scale(${t >= colour ? 1 + 0.4 * Math.exp(-(t - colour) * 6) : 1})` }} />
        Yellow
      </div>
      <div style={{ position: "absolute", left: 1712, top: 397, width: 160, height: 64, borderRadius: 14, background: `rgba(232,163,61,${later * 0.5})` }} />
      <Focus x={focusX} y={focusY} w={focusW} h={focusH} r={16} o={vis(t, timing - 0.2, 99, 0.2)} glow={later} />
    </Cam>
  );
};

// ---------------------------------------------------------------------------
// Stage: the TV, the camera around it, and the off-screen story
// ---------------------------------------------------------------------------

const Layer: React.FC<{ from: number; to: number; children: React.ReactNode; zoom?: boolean }> = ({ from, to, children, zoom = true }) => {
  const t = useT();
  if (t < from - 0.05 || t > to + 0.4) return null;
  const p = prog(t, from - 0.05, from + 0.3);
  return <AbsoluteFill style={{ opacity: p, transform: zoom ? `scale(${1.05 - 0.05 * p})` : undefined }}>{children}</AbsoluteFill>;
};

const Laptop: React.FC = () => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
    <div style={{ width: 440, height: 280, borderRadius: "18px 18px 4px 4px", background: "#14171c", border: "10px solid #23272e", boxShadow: "0 40px 100px rgba(0,0,0,0.6)", overflow: "hidden", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, fontFamily: SANS }}>
      <LogoMark size={74} id="laptop-mark" />
      <div style={{ fontSize: 20, color: C.text, fontWeight: 650 }}>MyTvFlix Server</div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, color: C.ok }}>
        <span style={{ width: 9, height: 9, borderRadius: 9, background: C.ok }} /> Running
      </div>
    </div>
    <div style={{ width: 540, height: 18, borderRadius: "0 0 14px 14px", background: "linear-gradient(180deg,#3a3f47,#1b1e23)" }} />
  </div>
);

const chapter = (t: number, a: number, b: number, label: string) => {
  const o = vis(t, a + 0.15, b + 0.05, 0.4, 0.3);
  if (o <= 0) return null;
  return (
    <At key={label} y={-488} style={{ opacity: o, transform: `translate(-50%,-50%) translateY(${(1 - o) * -16}px)` }}>
      <Eyebrow>{label}</Eyebrow>
    </At>
  );
};

export const TvStage: React.FC = () => {
  const t = useT();
  const { tv, lib, res, skip, cred, voice, subs, home } = T();
  if (t < tv - 0.3 || t > home + 0.7) return null;
  const other = EV.otherTv!;
  // Camera on the TV: position, scale and turn per shot.
  const x = kf(t, [
    [tv - 0.3, 520], [tv + 0.7, 330], [lib - 0.4, 300], [lib + 0.5, 240], [res - 0.3, 240], [res + 0.4, -60],
    [other - 0.2, -60], [other + 0.5, -430], [skip - 0.3, -430], [skip + 0.4, 0], [home - 0.1, 0],
  ]);
  const y = kf(t, [[tv - 0.3, 260], [tv + 0.7, 40], [lib + 0.5, 30], [other - 0.2, 30], [other + 0.5, -20], [skip - 0.3, -20], [skip + 0.4, 40], [home - 0.1, 40], [home + 0.5, -40]]);
  const s = kf(t, [
    [tv - 0.3, 0.42], [tv + 0.7, 0.5], [lib - 0.4, 0.52], [lib + 0.5, 0.68], [res - 0.3, 0.69], [res + 0.4, 0.7],
    [other - 0.2, 0.71], [other + 0.5, 0.48], [skip - 0.3, 0.48], [skip + 0.4, 0.82], [cred + 0.4, 0.82], [voice + 0.4, 0.8],
    [subs + 0.4, 0.8], [home - 0.1, 0.84], [home + 0.5, 0.3],
  ]);
  const ry = kf(t, [
    [tv - 0.3, -30], [tv + 0.7, -18], [lib - 0.4, -12], [lib + 0.5, -6], [res - 0.3, -5], [res + 0.4, 8],
    [other + 0.5, 14], [skip - 0.3, 14], [skip + 0.4, 0], [cred + 0.4, -3], [voice + 0.4, 3], [subs + 0.4, -3], [home - 0.1, 0],
  ]);
  const out = prog(t, home - 0.15, home + 0.5, EASE_IN);
  const enter = prog(t, tv - 0.3, tv + 0.5);
  const power = prog(t, EV.tvOn!, EV.tvOn! + 0.12);
  const open = prog(t, EV.tvOn! + 0.1, EV.tvOn! + 0.4, EASE);
  const glow = power * (1 - out);

  // Second TV for "any TV in the house"
  const o2 = prog(t, other - 0.1, other + 0.6, EASE);
  const o2out = prog(t, skip - 0.4, skip + 0.1, EASE_IN);

  const found = EV.found!;
  const beam = prog(t, found - 0.05, found + 0.6, EASE_IO);
  const laptopO = vis(t, tv, lib + 0.1, 0.6, 0.4);

  return (
    <AbsoluteFill style={{ perspective: 3200 }}>
      {/* Ambient spill light from the screen */}
      <At x={x} y={y} style={{ width: 2200 * s, height: 1400 * s, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(232,163,61,0.22), rgba(90,120,200,0.07) 60%, transparent)", opacity: glow * (1 - out) }}>
        <div />
      </At>

      {/* Laptop + discovery beam (tv shot) */}
      {laptopO > 0 && (
        <>
          <At x={-590} y={70} style={{ opacity: laptopO, transform: `translate(-50%,-50%) scale(${mix(0.9, 1, laptopO)})` }}>
            <Laptop />
            <div style={{ textAlign: "center", marginTop: 26, fontFamily: SANS, fontSize: 26, color: C.muted, fontWeight: 600 }}>Your computer</div>
          </At>
          <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity: laptopO }}>
            {(() => {
              const P0 = { x: 400, y: 430 };
              const P1 = { x: 610, y: 150 };
              const P2 = { x: 850, y: 400 };
              const pt = (u: number) => ({
                x: (1 - u) ** 2 * P0.x + 2 * (1 - u) * u * P1.x + u * u * P2.x,
                y: (1 - u) ** 2 * P0.y + 2 * (1 - u) * u * P1.y + u * u * P2.y,
              });
              const N = 40;
              const pts = Array.from({ length: Math.ceil(N * beam) + 1 }, (_, i) => pt(Math.min(beam, i / N)));
              const d = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
              return (
                <>
                  {beam > 0 && <path d={d} stroke="rgba(255,208,138,0.85)" strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray="3 13" />}
                  {beam >= 1 &&
                    [0, 0.33, 0.66].map((o) => {
                      const u = (((t - found) * 0.9 + o) % 1 + 1) % 1;
                      const p = pt(u);
                      return <circle key={o} cx={p.x} cy={p.y} r={7} fill="#fff" opacity={Math.sin(u * Math.PI)} style={{ filter: "drop-shadow(0 0 8px #e8a33d)" }} />;
                    })}
                </>
              );
            })()}
          </svg>
          {/* Search radar from the TV, before it finds the computer */}
          {t > EV.tvOn! + 0.4 && t < found + 0.8 &&
            [0, 0.5].map((o) => {
              const r = (((t - EV.tvOn!) * 0.8 + o) % 1);
              return (
                <At key={o} x={330} y={40} style={{ width: 600, height: 600, borderRadius: "50%", border: `2px solid rgba(255,208,138,${0.5 * (1 - r)})`, transform: `translate(-50%,-50%) scale(${0.6 + r * 1.6})`, opacity: 1 - prog(t, found, found + 0.8) }}>
                  <div />
                </At>
              );
            })}
        </>
      )}

      {/* Library rail */}
      <LibraryRail />

      {/* Second TV */}
      {o2 > 0 && o2out < 1 && (
        <>
          <At x={mix(1300, 470, o2)} y={-5} style={{ transform: `translate(-50%,-50%) rotateY(-14deg) scale(${0.44 * (1 - o2out * 0.3)})`, opacity: o2 * (1 - o2out) }}>
            <TvDevice sheen={0.4}>
              <PlayingContent resumeAt={other + 0.4} />
            </TvDevice>
          </At>
          <At x={mix(1300, 470, o2)} y={335} style={{ opacity: o2 * (1 - o2out), fontFamily: SANS, fontSize: 28, color: C.muted, fontWeight: 650 }}>
            Bedroom
          </At>
          <At x={-430} y={335} style={{ opacity: o2 * (1 - o2out), fontFamily: SANS, fontSize: 28, color: C.muted, fontWeight: 650 }}>
            Living room
          </At>
        </>
      )}

      {/* The TV */}
      <At
        x={x}
        y={y}
        style={{
          transform: `translate(-50%,-50%) rotateY(${ry}deg) rotateX(${2 * (1 - out)}deg) scale(${s})`,
          opacity: enter * (1 - out),
          filter: out ? `blur(${out * 14}px)` : undefined,
        }}
      >
        <TvDevice sheen={ry / 20}>
          {/* Power-on line, then the picture opens up */}
          <AbsoluteFill style={{ clipPath: `inset(${(1 - open) * 49.8}% 0 ${(1 - open) * 49.8}% 0)`, opacity: power }}>
            <Layer from={EV.tvOn!} to={EV.connected! + 0.1} zoom={false}>
              <Splash />
            </Layer>
            <Layer from={EV.connected!} to={EV.seasons!}>
              <HomeContent />
            </Layer>
            <Layer from={EV.seasons!} to={res + 0.1}>
              <SeriesContent />
            </Layer>
            <Layer from={res} to={skip + 0.1}>
              <PlayingContent resumeAt={EV.resume!} />
            </Layer>
            <Layer from={skip} to={cred + 0.25}>
              <SkipContent />
            </Layer>
            <Layer from={cred + 0.05} to={voice + 0.1} zoom={false}>
              <CreditsContent />
            </Layer>
            <Layer from={voice} to={subs + 0.1}>
              <SearchContent />
            </Layer>
            <Layer from={subs} to={home + 0.6}>
              <SubtitleContent />
            </Layer>
            <AbsoluteFill style={{ background: "#fff", opacity: power * (1 - open) }} />
          </AbsoluteFill>
        </TvDevice>
      </At>

      {/* TV label (tv shot) */}
      <At x={330} y={420} style={{ opacity: laptopO * prog(t, tv + 0.4, tv + 0.9), fontFamily: SANS, fontSize: 26, color: C.muted, fontWeight: 600 }}>
        Your Google TV
      </At>

      {/* Chapter markers */}
      {chapter(t, res, skip, "Continue watching")}
      {chapter(t, skip, cred, "Skip intro")}
      {chapter(t, cred, voice, "Credits & post-credits scenes")}
      {chapter(t, voice, subs, "Voice search")}
      {chapter(t, subs, home, "Subtitles your way")}
    </AbsoluteFill>
  );
};

const LibraryRail: React.FC = () => {
  const t = useT();
  const { lib, res } = T();
  const o = vis(t, lib + 0.2, res + 0.05, 0.5, 0.3);
  if (o <= 0) return null;
  const items: [string, number][] = [
    ["Posters", EV.posters!],
    ["Descriptions", EV.descriptions!],
    ["Season by season", EV.seasons!],
  ];
  const t2 = spokenWords("t2");
  const streaming = t2.find((w) => w.w.startsWith("streaming"))!.start;
  return (
    <div style={{ position: "absolute", left: 70, top: 330, width: 380, fontFamily: SANS, opacity: o }}>
      <Eyebrow>Your library</Eyebrow>
      <div style={{ fontSize: 44, fontWeight: 800, color: C.text, marginTop: 30, lineHeight: 1.08, letterSpacing: "-0.02em", opacity: prog(t, streaming - 0.2, streaming + 0.3) }}>
        Like a real
        <br />
        <span style={gradText}>streaming service</span>
      </div>
      <div style={{ marginTop: 40, display: "flex", flexDirection: "column", gap: 20 }}>
        {items.map(([label, at], i) => {
          const p = spr(t, at - 0.06, { damping: 14 });
          const next = items[i + 1]?.[1] ?? res;
          const active = t >= at && t < next;
          return (
            <div key={label} style={{ display: "flex", alignItems: "center", gap: 16, opacity: p * (active ? 1 : 0.55), transform: `translateX(${(1 - p) * -40}px)` }}>
              <div style={{ width: 40, height: 40, borderRadius: 40, display: "grid", placeItems: "center", background: active ? C.accent : "rgba(255,255,255,0.08)", transition: "none" }}>
                <IconCheck size={24} color={active ? "#151515" : C.light} stroke={2.8} />
              </div>
              <div style={{ fontSize: 34, fontWeight: 700, color: C.text, whiteSpace: "nowrap" }}>{label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export { EASE, IconLaptop, mix, Crop, POSTER, THUMB_EP2 };
