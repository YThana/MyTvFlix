import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { beatPulse, EASE, EV, prog, rand, scene, spokenWords, useT } from "./timeline";

export const C = {
  bg: "#07090d",
  surface: "#1a1f27",
  panel: "rgba(20, 24, 31, 0.78)",
  line: "rgba(255,255,255,0.09)",
  lineStrong: "rgba(255,255,255,0.18)",
  text: "#f6f7f9",
  muted: "#a7afba",
  dim: "#6b7380",
  accent: "#e8a33d",
  hot: "#ff7a45",
  light: "#ffd08a",
  ok: "#4cc38a",
  bad: "#ff5d5d",
};
export const GRAD = "linear-gradient(115deg, #ffd08a 0%, #e8a33d 45%, #ff7a45 100%)";
export const SANS = '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
export const MONO = '"SF Mono", ui-monospace, Menlo, Consolas, monospace';

export const gradText: React.CSSProperties = {
  background: GRAD,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

/** Positions a child with its centre at (x, y) offset from the frame centre. */
export const At: React.FC<{ x?: number; y?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({
  x = 0,
  y = 0,
  style,
  children,
}) => (
  <div
    style={{
      position: "absolute",
      left: 960 + x,
      top: 540 + y,
      transform: "translate(-50%, -50%)",
      ...style,
    }}
  >
    {children}
  </div>
);

export const LogoMark: React.FC<{ size?: number; id?: string; glow?: number }> = ({ size = 96, id = "lm", glow = 0 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 120 120"
    fill="none"
    style={{ filter: glow ? `drop-shadow(0 0 ${glow}px rgba(232,163,61,0.75))` : undefined, overflow: "visible" }}
  >
    <defs>
      <linearGradient id={id} x1="10" y1="12" x2="112" y2="108" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ffd08a" />
        <stop offset="45%" stopColor="#e8a33d" />
        <stop offset="100%" stopColor="#ff7a45" />
      </linearGradient>
    </defs>
    <path
      fill={`url(#${id})`}
      fillRule="evenodd"
      d="M26 16h68a18 18 0 0 1 18 18v36a18 18 0 0 1-18 18H26A18 18 0 0 1 8 70V34a18 18 0 0 1 18-18ZM50 37v30l26-15ZM44 98h32a4 4 0 0 1 0 8H44a4 4 0 0 1 0-8Z"
    />
  </svg>
);

/** "MyTvFlix" wordmark with per-letter reveal from `at`. */
export const Wordmark: React.FC<{ size: number; at: number; stagger?: number }> = ({ size, at, stagger = 0.035 }) => {
  const t = useT();
  const letters = "MyTvFlix".split("");
  return (
    <div style={{ display: "flex", fontFamily: SANS, fontWeight: 800, fontSize: size, letterSpacing: "-0.035em", lineHeight: 1 }}>
      {letters.map((ch, i) => {
        const p = prog(t, at + i * stagger, at + i * stagger + 0.55);
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              opacity: p,
              transform: `translateY(${(1 - p) * size * 0.45}px)`,
              filter: `blur(${(1 - p) * 10}px)`,
              ...(i >= 4 ? gradText : { color: C.text }),
            }}
          >
            {ch}
          </span>
        );
      })}
    </div>
  );
};

/** Pill label matching the website's eyebrow style. */
export const Eyebrow: React.FC<{ children: React.ReactNode; color?: string; style?: React.CSSProperties }> = ({
  children,
  color = C.accent,
  style,
}) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 12,
      padding: "10px 20px 10px 16px",
      borderRadius: 999,
      background: `${color}1f`,
      border: `1px solid ${color}55`,
      color,
      fontFamily: SANS,
      fontSize: 20,
      fontWeight: 700,
      letterSpacing: "0.16em",
      textTransform: "uppercase",
      whiteSpace: "nowrap",
      ...style,
    }}
  >
    <span style={{ width: 9, height: 9, borderRadius: 9, background: color, boxShadow: `0 0 14px ${color}` }} />
    {children}
  </div>
);

export const Glass: React.FC<{ style?: React.CSSProperties; children?: React.ReactNode; blur?: boolean }> = ({
  style,
  children,
  blur = true,
}) => (
  <div
    style={{
      background: "linear-gradient(160deg, rgba(34,40,51,0.86), rgba(16,19,25,0.9))",
      border: `1px solid ${C.line}`,
      borderRadius: 28,
      boxShadow: "0 40px 120px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.08)",
      backdropFilter: blur ? "blur(20px)" : undefined,
      ...style,
    }}
  >
    {children}
  </div>
);

/**
 * A cue's words, each landing as it is spoken: rises out of a soft blur. `accent` words get the
 * brand gradient; `breakAfter` lists word indexes that end a line.
 */
export const Spoken: React.FC<{
  id: string;
  size: number;
  weight?: number;
  accent?: number[];
  breakAfter?: number[];
  align?: "left" | "center";
  color?: string;
  lead?: number;
  exitAt?: number;
  lineHeight?: number;
}> = ({ id, size, weight = 750, accent = [], breakAfter = [], align = "center", color = C.text, lead = 0.06, exitAt, lineHeight = 1.12 }) => {
  const t = useT();
  const words = spokenWords(id);
  const out = exitAt !== undefined ? prog(t, exitAt, exitAt + 0.45) : 0;
  const lines: { w: string; start: number; i: number }[][] = [[]];
  words.forEach((w, i) => {
    lines[lines.length - 1]!.push({ ...w, i });
    if (breakAfter.includes(i)) lines.push([]);
  });
  return (
    <div
      style={{
        fontFamily: SANS,
        fontSize: size,
        fontWeight: weight,
        letterSpacing: "-0.025em",
        lineHeight,
        textAlign: align,
        color,
        opacity: 1 - out,
        filter: out ? `blur(${out * 12}px)` : undefined,
        transform: `translateY(${-out * 30}px)`,
      }}
    >
      {lines.map((line, li) => (
        <div key={li} style={{ whiteSpace: "nowrap" }}>
          {line.map((w) => {
            const p = prog(t, w.start - lead, w.start - lead + 0.42);
            return (
              <span
                key={w.i}
                style={{
                  display: "inline-block",
                  marginRight: "0.26em",
                  opacity: p,
                  transform: `translateY(${(1 - p) * 0.38 * size}px)`,
                  filter: p < 1 ? `blur(${(1 - p) * 9}px)` : undefined,
                  ...(accent.includes(w.i) ? gradText : {}),
                }}
              >
                {w.w}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

/** Masked rise for a static line, from `at`. */
export const Rise: React.FC<{ at: number; children: React.ReactNode; dist?: number; dur?: number; style?: React.CSSProperties }> = ({
  at,
  children,
  dist = 40,
  dur = 0.6,
  style,
}) => {
  const t = useT();
  const p = prog(t, at, at + dur);
  return (
    <div
      style={{
        opacity: p,
        transform: `translateY(${(1 - p) * dist}px)`,
        filter: p < 1 ? `blur(${(1 - p) * 8}px)` : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

/** Shows a region (sx, sy, sw, sh) of a 1920×1080 screenshot at the given width. */
export const Crop: React.FC<{
  src: string;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  width: number;
  srcW?: number;
  srcH?: number;
  radius?: number;
  style?: React.CSSProperties;
}> = ({ src, sx, sy, sw, sh, width, srcW = 1920, srcH = 1080, radius = 10, style }) => {
  const k = width / sw;
  return (
    <div style={{ width, height: sh * k, overflow: "hidden", borderRadius: radius, position: "relative", ...style }}>
      <Img
        src={staticFile(src)}
        style={{ position: "absolute", left: -sx * k, top: -sy * k, width: srcW * k, height: srcH * k, maxWidth: "none" }}
      />
    </div>
  );
};

// Posters and thumbnails cropped from the real TV App screenshots.
export const POSTER = {
  sintel: { src: "screens/tv-search.jpg", sx: 810, sy: 141, sw: 248, sh: 372 },
  cosmos: { src: "screens/tv-search.jpg", sx: 1173, sy: 141, sw: 248, sh: 372 },
  elephants: { src: "screens/tv-search.jpg", sx: 1535, sy: 141, sw: 248, sh: 372 },
  tears: { src: "screens/tv-search.jpg", sx: 810, sy: 578, sw: 248, sh: 372 },
  pioneer: { src: "screens/tv-home.jpg", sx: 96, sy: 926, sw: 248, sh: 154 },
};
export const THUMB_EP2 = { src: "screens/tv-series.jpg", sx: 116, sy: 896, sw: 384, sh: 184 };
export const THUMB_EP1 = { src: "screens/tv-series.jpg", sx: 92, sy: 613, sw: 395, sh: 222 };

/** Atmospheric backdrop: drifting warm aurora, dot grid, a breath of beat-reactive light. */
export const Backdrop: React.FC = () => {
  const t = useT();
  const pulse = t > EV.drop && t < scene("home").start ? beatPulse(t) * 0.045 : 0;
  const a = { x: 22 + Math.sin(t * 0.21) * 9, y: 20 + Math.cos(t * 0.17) * 7 };
  const b = { x: 80 + Math.cos(t * 0.19) * 8, y: 78 + Math.sin(t * 0.15) * 8 };
  const intro = prog(t, 0, 2.5);
  return (
    <AbsoluteFill style={{ background: C.bg, overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          opacity: intro,
          background: `
            radial-gradient(900px 700px at ${a.x}% ${a.y}%, rgba(232,163,61,${0.15 + pulse}), transparent 70%),
            radial-gradient(860px 660px at ${b.x}% ${b.y}%, rgba(255,122,69,${0.09 + pulse * 0.6}), transparent 70%),
            radial-gradient(1200px 500px at 50% 115%, rgba(76,120,195,0.07), transparent 70%)
          `,
        }}
      />
      <AbsoluteFill
        style={{
          opacity: 0.5 * intro,
          backgroundImage: "radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1.4px)",
          backgroundSize: "44px 44px",
          backgroundPosition: `${(t * 6) % 44}px ${(t * 3) % 44}px`,
          maskImage: "radial-gradient(ellipse 70% 60% at 50% 50%, black 20%, transparent 80%)",
          WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 50%, black 20%, transparent 80%)",
        }}
      />
    </AbsoluteFill>
  );
};

const GRAIN_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 1.4 -0.2"/></filter><rect width="256" height="256" filter="url(#n)"/></svg>`,
);

/** Film grain + vignette, the finishing layer. */
export const Finish: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <>
      <AbsoluteFill
        style={{
          backgroundImage: `url("data:image/svg+xml,${GRAIN_SVG}")`,
          backgroundPosition: `${Math.floor(rand(f) * 256)}px ${Math.floor(rand(f + 99) * 256)}px`,
          opacity: 0.07,
          mixBlendMode: "overlay",
          pointerEvents: "none",
        }}
      />
      <AbsoluteFill
        style={{
          background: "radial-gradient(ellipse 85% 80% at 50% 50%, transparent 55%, rgba(0,0,0,0.55) 100%)",
          pointerEvents: "none",
        }}
      />
    </>
  );
};

/**
 * A shot: mounted from `from` to `to` (+ exit tail). Enters from a soft blur push and leaves by
 * pushing past camera, so consecutive shots overlap into one continuous move.
 */
export const Shot: React.FC<{
  from: number;
  to: number;
  enter?: "push" | "none" | "fade";
  exit?: "push" | "none" | "fade";
  children: React.ReactNode;
}> = ({ from, to, enter = "push", exit = "push", children }) => {
  const t = useT();
  const tail = exit === "none" ? 0 : 0.4;
  if (t < from - 0.05 || t > to + tail) return null;
  const pi = enter === "none" ? 1 : prog(t, from, from + 0.55);
  const po = exit === "none" ? 0 : prog(t, to - 0.12, to + tail, EASE);
  const scale = (enter === "push" ? 0.94 + 0.06 * pi : 1) * (exit === "push" ? 1 + 0.07 * po : 1);
  const blur = (enter === "push" ? (1 - pi) * 16 : 0) + (exit === "push" ? po * 18 : 0);
  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(pi, 1 - po),
        transform: `scale(${scale})`,
        filter: blur > 0.2 ? `blur(${blur}px)` : undefined,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Icons (stroke, 24-unit grid)
// ---------------------------------------------------------------------------

type IconProps = { size?: number; color?: string; stroke?: number };
const Svg: React.FC<IconProps & { children: React.ReactNode }> = ({ size = 48, color = C.text, stroke = 1.8, children }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);
export const IconLaptop: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x="4" y="4.5" width="16" height="11" rx="1.6" />
    <path d="M2 19h20" />
  </Svg>
);
export const IconTv: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
    <path d="M8 20h8M12 16.5V20" />
  </Svg>
);
export const IconFolder: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z" />
  </Svg>
);
export const IconUsb: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x="7" y="9" width="10" height="13" rx="2" />
    <path d="M9 9V3h6v6M10.5 5.5h0M13.5 5.5h0" />
  </Svg>
);
export const IconCable: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M7 3v4M11 3v4M5.5 7h7v3a3.5 3.5 0 0 1-7 0Z" />
    <path d="M9 13.5v1.5a4 4 0 0 0 4 4h1a3 3 0 0 0 3-3v-1a3 3 0 0 1 3-3" />
  </Svg>
);
export const IconAlert: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M12 3.5 2.8 19.5h18.4Z" />
    <path d="M12 9.5v4.5M12 17h0" />
  </Svg>
);
export const IconMic: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </Svg>
);
export const IconLock: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </Svg>
);
export const IconUserOff: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="3.6" />
    <path d="M5 20a7 7 0 0 1 14 0M3.5 3.5l17 17" />
  </Svg>
);
export const IconEyeOff: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.8" />
    <path d="M3.5 3.5l17 17" />
  </Svg>
);
export const IconCloud: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.6 4.5 4.5 0 0 0 7 18.5Z" />
  </Svg>
);
export const IconCheck: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);
export const IconPlay: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = "#111" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <path d="M7 4.5v15l12.5-7.5Z" fill={color} />
  </svg>
);
export const IconWifi: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M2.5 9a14 14 0 0 1 19 0M5.8 12.5a9.2 9.2 0 0 1 12.4 0M9 16a4.5 4.5 0 0 1 6 0" />
    <path d="M12 19.5h0" strokeWidth={3} />
  </Svg>
);

/** Chip with an icon, used for feature tags. */
export const Chip: React.FC<{ icon?: React.ReactNode; children: React.ReactNode; style?: React.CSSProperties; hot?: boolean }> = ({
  icon,
  children,
  style,
  hot,
}) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 14,
      padding: "16px 26px",
      borderRadius: 999,
      background: hot ? "rgba(232,163,61,0.16)" : "rgba(255,255,255,0.06)",
      border: `1px solid ${hot ? "rgba(232,163,61,0.45)" : C.lineStrong}`,
      color: C.text,
      fontFamily: SANS,
      fontSize: 30,
      fontWeight: 650,
      whiteSpace: "nowrap",
      boxShadow: hot ? "0 0 40px rgba(232,163,61,0.18)" : undefined,
      ...style,
    }}
  >
    {icon}
    {children}
  </div>
);

/** Easing re-export for scenes that only need it. */
export { EASE };
