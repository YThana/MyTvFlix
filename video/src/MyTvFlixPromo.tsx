import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export const PROMO_FPS = 60;
export const PROMO_DURATION_FRAMES = 28 * PROMO_FPS; // 1680 frames @ 60fps

const COLORS = {
  bg: "#0b0e13",
  surface: "rgba(22, 27, 35, 0.82)",
  surfaceSolid: "#161b23",
  surface2: "#212833",
  line: "rgba(255, 255, 255, 0.09)",
  lineStrong: "rgba(255, 255, 255, 0.16)",
  text: "#f6f7f9",
  muted: "#a3acb8",
  accent: "#e8a33d",
  accentHot: "#ff7a45",
  accentLight: "#ffd08a",
  ok: "#4cc38a",
};

const GRADIENT = "linear-gradient(120deg, #ffd08a 0%, #e8a33d 42%, #ff7a45 100%)";
const FONT_SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const FONT_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Inline MyTvFlix vector TV mark (from website/assets/logo.svg) for razor-sharp scaling. */
const LogoMark: React.FC<{ size?: number }> = ({ size = 96 }) => (
  <svg width={size} height={size} viewBox="0 0 120 120" fill="none">
    <defs>
      <linearGradient id="mtf-logo-grad" x1="10" y1="12" x2="112" y2="108" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ffd08a" />
        <stop offset="45%" stopColor="#e8a33d" />
        <stop offset="100%" stopColor="#ff7a45" />
      </linearGradient>
    </defs>
    <path
      fill="url(#mtf-logo-grad)"
      fillRule="evenodd"
      d="M26 16h68a18 18 0 0 1 18 18v36a18 18 0 0 1-18 18H26A18 18 0 0 1 8 70V34a18 18 0 0 1 18-18ZM50 37v30l26-15ZM44 98h32a4 4 0 0 1 0 8H44a4 4 0 0 1 0-8Z"
    />
  </svg>
);

/** Reusable eyebrow pill matching the MyTvFlix site design language. */
const Eyebrow: React.FC<{ label: string; color?: string }> = ({ label, color = COLORS.accent }) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 10,
      padding: "8px 18px 8px 14px",
      borderRadius: 999,
      background: color === COLORS.ok ? "rgba(76, 195, 138, 0.14)" : "rgba(232, 163, 61, 0.14)",
      border: `1px solid ${color === COLORS.ok ? "rgba(76, 195, 138, 0.35)" : "rgba(232, 163, 61, 0.32)"}`,
      color,
      fontSize: 18,
      fontWeight: 700,
      letterSpacing: "0.14em",
      textTransform: "uppercase",
    }}
  >
    <span
      style={{
        width: 9,
        height: 9,
        borderRadius: 999,
        background: color,
        boxShadow: `0 0 12px ${color}`,
      }}
    />
    {label}
  </div>
);

/** Smooth scene wrapper with crisp entrance & exit cross-fade + subtle depth push. */
const SceneContainer: React.FC<{
  duration: number;
  fadeIn?: number;
  fadeOut?: number;
  children: React.ReactNode;
}> = ({ duration, fadeIn = 18, fadeOut = 18, children }) => {
  const frame = useCurrentFrame();
  const inOpacity = fadeIn > 0 ? interpolate(frame, [0, fadeIn], [0, 1], clamp) : 1;
  const outOpacity = fadeOut > 0 ? interpolate(frame, [duration - fadeOut, duration], [1, 0], clamp) : 1;
  const outScale = fadeOut > 0 ? interpolate(frame, [duration - fadeOut, duration], [1, 0.97], { ...clamp, easing: EASE_OUT }) : 1;

  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(inOpacity, outOpacity),
        transform: `scale(${outScale})`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

/** Persistent atmospheric dark cinema backdrop with slow moving aurora lighting & subtle grid. */
const CinemaBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / PROMO_FPS;
  const orb1X = 18 + Math.sin(t * 0.32) * 8;
  const orb1Y = 18 + Math.cos(t * 0.25) * 6;
  const orb2X = 82 + Math.cos(t * 0.28) * 7;
  const orb2Y = 76 + Math.sin(t * 0.22) * 7;
  // Subtle beat pulse on the warm glow during the active groove (4s – 24s)
  const beatPulse = t >= 4 && t <= 24 ? Math.pow(Math.max(0, Math.cos(((t - 4) * Math.PI) / 0.5)), 6) * 0.05 : 0;

  return (
    <AbsoluteFill style={{ background: COLORS.bg, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: -200,
          background: `
            radial-gradient(900px 680px at ${orb1X}% ${orb1Y}%, rgba(232, 163, 61, ${0.18 + beatPulse}), transparent 70%),
            radial-gradient(820px 640px at ${orb2X}% ${orb2Y}%, rgba(255, 122, 69, 0.11), transparent 70%),
            radial-gradient(760px 620px at 55% 92%, rgba(76, 195, 138, 0.08), transparent 72%)
          `,
        }}
      />
      {/* Subtle precision dot grid for spatial depth */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: "radial-gradient(rgba(255, 255, 255, 0.07) 1px, transparent 1px)",
          backgroundSize: "38px 38px",
          maskImage: "radial-gradient(ellipse 80% 75% at 50% 50%, #000 35%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 80% 75% at 50% 50%, #000 35%, transparent 100%)",
          opacity: 0.55,
        }}
      />
      {/* Soft cinematic vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "radial-gradient(ellipse 82% 82% at 50% 50%, transparent 52%, rgba(4, 6, 10, 0.62) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 1 (0 – 240, 4.0s): Kinetic Cold Open -> Brand Reveal
// ============================================================================
const Scene1ColdOpen: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const phrases = [
    { text: "No pendrive.", start: 10, end: 48 },
    { text: "No copying.", start: 48, end: 86 },
    { text: "No accounts.", start: 86, end: 124 },
  ];

  // Brand reveal starts at frame 126 (exact sub-impact + shimmer chime)
  const brandFrame = frame - 126;
  const logoSpring = spring({ frame: brandFrame, fps, config: { damping: 14, stiffness: 150, mass: 0.9 } });
  const ringProgress = interpolate(brandFrame, [0, 55], [0, 1], { ...clamp, easing: EASE_OUT });
  const subtitleProg = interpolate(brandFrame, [20, 48], [0, 1], { ...clamp, easing: EASE_OUT });
  const sheenX = interpolate(brandFrame, [26, 84], [-140, 240], { ...clamp, easing: EASE_OUT });

  return (
    <SceneContainer duration={240} fadeIn={6} fadeOut={18}>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
        {/* Rapid-fire kinetic text cuts */}
        {phrases.map((p) => {
          const local = frame - p.start;
          const visible = frame >= p.start && frame < p.end;
          if (!visible) return null;
          const enter = spring({ frame: local, fps, config: { damping: 16, stiffness: 240, mass: 0.65 } });
          const exit = interpolate(frame, [p.end - 8, p.end], [1, 0], clamp);
          const y = interpolate(enter, [0, 1], [68, 0]);
          const scale = interpolate(enter, [0, 1], [0.92, 1]);
          return (
            <div
              key={p.text}
              style={{
                position: "absolute",
                overflow: "hidden",
                padding: "12px 24px",
                opacity: exit,
              }}
            >
              <div
                style={{
                  fontSize: 112,
                  fontWeight: 800,
                  letterSpacing: "-0.045em",
                  color: COLORS.text,
                  transform: `translateY(${y}px) scale(${scale})`,
                }}
              >
                {p.text.split(" ")[0]}{" "}
                <span
                  style={{
                    background: GRADIENT,
                    WebkitBackgroundClip: "text",
                    backgroundClip: "text",
                    color: "transparent",
                  }}
                >
                  {p.text.split(" ")[1]}
                </span>
              </div>
            </div>
          );
        })}

        {/* Brand burst at frame 126 */}
        {frame >= 124 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              position: "relative",
            }}
          >
            {/* Expanding golden pulse ring */}
            <div
              style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                width: 240 + ringProgress * 640,
                height: 240 + ringProgress * 640,
                transform: "translate(-50%, -50%)",
                borderRadius: 999,
                border: "2px solid rgba(232, 163, 61, 0.55)",
                opacity: (1 - ringProgress) * 0.75,
                boxShadow: "0 0 60px rgba(232, 163, 61, 0.3)",
              }}
            />

            {/* Logo + Wordmark */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 28,
                transform: `scale(${interpolate(logoSpring, [0, 1], [0.58, 1])})`,
                opacity: interpolate(logoSpring, [0, 0.4], [0, 1], clamp),
                position: "relative",
              }}
            >
              <div
                style={{
                  filter: "drop-shadow(0 18px 42px rgba(232, 163, 61, 0.45))",
                }}
              >
                <LogoMark size={132} />
              </div>
              <div
                style={{
                  fontSize: 118,
                  fontWeight: 800,
                  letterSpacing: "-0.045em",
                  lineHeight: 1,
                  color: COLORS.text,
                  position: "relative",
                  overflow: "hidden",
                }}
              >
                MyTv
                <span
                  style={{
                    background: GRADIENT,
                    WebkitBackgroundClip: "text",
                    backgroundClip: "text",
                    color: "transparent",
                  }}
                >
                  Flix
                </span>
                {/* Subtle light sweep across wordmark */}
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: "linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.45) 50%, transparent 65%)",
                    transform: `translateX(${sheenX}%)`,
                    mixBlendMode: "overlay",
                    pointerEvents: "none",
                  }}
                />
              </div>
            </div>

            {/* Subtitle */}
            <div
              style={{
                marginTop: 28,
                fontSize: 38,
                fontWeight: 500,
                letterSpacing: "-0.015em",
                color: COLORS.muted,
                opacity: subtitleProg,
                transform: `translateY(${interpolate(subtitleProg, [0, 1], [22, 0])}px)`,
              }}
            >
              Your movies &amp; series, <span style={{ color: COLORS.text, fontWeight: 600 }}>on your Google TV.</span>
            </div>
          </div>
        )}
      </AbsoluteFill>
    </SceneContainer>
  );
};

// ============================================================================
// SCENE 2 (240 – 540, 5.0s): One Command -> Home Wi-Fi Discovery
// ============================================================================
const Scene2ServerSetup: React.FC = () => {
  const frame = useCurrentFrame(); // local 0..300 (global 240..540)
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 18, stiffness: 140 } });
  const termIn = spring({ frame: frame - 8, fps, config: { damping: 17, stiffness: 130 } });
  const rightIn = spring({ frame: frame - 24, fps, config: { damping: 17, stiffness: 130 } });

  // Typing animation synced to audio clicks (local frames 26..96 and 116..142)
  const cmd1 = "npm install -g mytvflix";
  const cmd1Chars = Math.floor(interpolate(frame, [26, 94], [0, cmd1.length], clamp));
  const showCmd2 = frame >= 106;
  const cmd2 = "mytvflix";
  const cmd2Chars = Math.floor(interpolate(frame, [116, 140], [0, cmd2.length], clamp));

  const log1 = frame >= 154;
  const log2 = frame >= 168;
  const log3 = frame >= 182;

  // Wi-Fi discovery lock at local frame 195 (global 435 — exact chime!)
  const connected = frame >= 195;
  const connectSpring = spring({ frame: frame - 195, fps, config: { damping: 14, stiffness: 190 } });

  // Radar wave pulse traveling from computer -> TV between local frame 154..280
  const signalActive = frame >= 154;
  const dotTravel = ((frame - 154) % 45) / 45;

  const caretBlink = Math.floor(frame / 18) % 2 === 0;

  return (
    <SceneContainer duration={300}>
      <AbsoluteFill style={{ padding: "84px 110px", justifyContent: "space-between" }}>
        {/* Header */}
        <div
          style={{
            opacity: interpolate(headerIn, [0, 1], [0, 1]),
            transform: `translateY(${interpolate(headerIn, [0, 1], [28, 0])}px)`,
          }}
        >
          <Eyebrow label="Zero configuration" />
          <div
            style={{
              marginTop: 18,
              fontSize: 64,
              fontWeight: 800,
              letterSpacing: "-0.035em",
              lineHeight: 1.06,
              color: COLORS.text,
            }}
          >
            One command.{" "}
            <span
              style={{
                background: GRADIENT,
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
              }}
            >
              Instant home server.
            </span>
          </div>
        </div>

        {/* Two-column stage: Terminal left, Wi-Fi Discovery right */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 54,
            flex: 1,
            marginTop: 24,
            perspective: 1500,
          }}
        >
          {/* Left: Glass Terminal */}
          <div
            style={{
              flex: "1.18",
              transform: `translateY(${interpolate(termIn, [0, 1], [50, 0])}px) rotateY(${interpolate(termIn, [0, 1], [10, 3])}deg)`,
              opacity: interpolate(termIn, [0, 0.5], [0, 1], clamp),
            }}
          >
            <div
              style={{
                background: "rgba(8, 11, 16, 0.92)",
                border: `1px solid ${COLORS.lineStrong}`,
                borderRadius: 22,
                overflow: "hidden",
                boxShadow: "0 36px 80px -28px rgba(0, 0, 0, 0.92), 0 0 0 1px rgba(255,255,255,0.04) inset",
              }}
            >
              {/* Title bar */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "16px 22px",
                  background: "rgba(255, 255, 255, 0.035)",
                  borderBottom: `1px solid ${COLORS.line}`,
                }}
              >
                <span style={{ width: 13, height: 13, borderRadius: 999, background: "#ff5f57" }} />
                <span style={{ width: 13, height: 13, borderRadius: 999, background: "#febc2e" }} />
                <span style={{ width: 13, height: 13, borderRadius: 999, background: "#28c840" }} />
                <span style={{ marginLeft: 12, fontSize: 16, color: COLORS.muted, fontFamily: FONT_MONO }}>
                  Terminal · PowerShell
                </span>
              </div>

              {/* Terminal Body */}
              <div
                style={{
                  padding: "30px 32px 34px",
                  fontFamily: FONT_MONO,
                  fontSize: 25,
                  lineHeight: 1.72,
                  color: "#e6ebf2",
                  minHeight: 330,
                }}
              >
                <div>
                  <span style={{ color: COLORS.accent, fontWeight: 700 }}>$ </span>
                  <span>{cmd1.slice(0, cmd1Chars)}</span>
                  {!showCmd2 && caretBlink && (
                    <span style={{ display: "inline-block", width: 12, height: 26, background: COLORS.accent, verticalAlign: "-4px", marginLeft: 3 }} />
                  )}
                </div>

                {showCmd2 && (
                  <div style={{ marginTop: 8 }}>
                    <span style={{ color: COLORS.accent, fontWeight: 700 }}>$ </span>
                    <span>{cmd2.slice(0, cmd2Chars)}</span>
                    {!log1 && caretBlink && (
                      <span style={{ display: "inline-block", width: 12, height: 26, background: COLORS.accent, verticalAlign: "-4px", marginLeft: 3 }} />
                    )}
                  </div>
                )}

                {log1 && (
                  <div style={{ marginTop: 18, color: COLORS.ok, fontSize: 22 }}>
                    ✓ MyTvFlix Server is running.
                  </div>
                )}
                {log2 && (
                  <div style={{ color: COLORS.muted, fontSize: 21 }}>
                    <span style={{ color: COLORS.accentLight }}>●</span> Announced on home Wi-Fi (_mytvflix._tcp)
                  </div>
                )}
                {log3 && (
                  <div style={{ color: COLORS.muted, fontSize: 21 }}>
                    <span style={{ color: COLORS.accentLight }}>●</span> Settings: http://localhost:8800
                  </div>
                )}
              </div>
            </div>

            {/* Platform badges under terminal */}
            <div style={{ display: "flex", gap: 12, marginTop: 22 }}>
              {["macOS", "Windows (Installer or npm)", "Linux"].map((os) => (
                <div
                  key={os}
                  style={{
                    padding: "9px 18px",
                    borderRadius: 999,
                    background: COLORS.surface,
                    border: `1px solid ${COLORS.line}`,
                    color: COLORS.muted,
                    fontSize: 18,
                    fontWeight: 600,
                  }}
                >
                  {os}
                </div>
              ))}
            </div>
          </div>

          {/* Right: Animated Home Wi-Fi -> Google TV Auto-Discovery */}
          <div
            style={{
              flex: "0.86",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 24,
              opacity: interpolate(rightIn, [0, 0.6], [0, 1], clamp),
              transform: `translateX(${interpolate(rightIn, [0, 1], [48, 0])}px)`,
            }}
          >
            {/* Visual Node Flow */}
            <div
              style={{
                width: "100%",
                padding: "36px 32px",
                borderRadius: 24,
                background: COLORS.surface,
                border: `1px solid ${connected ? "rgba(76, 195, 138, 0.45)" : COLORS.lineStrong}`,
                boxShadow: connected
                  ? "0 24px 64px -20px rgba(76, 195, 138, 0.25)"
                  : "0 24px 64px -24px rgba(0, 0, 0, 0.8)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 28,
              }}
            >
              {/* Computer -> Wi-Fi -> TV graphic */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "0 10px" }}>
                {/* Computer */}
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                  <div
                    style={{
                      width: 92,
                      height: 92,
                      borderRadius: 22,
                      background: "rgba(232, 163, 61, 0.14)",
                      border: "1.5px solid rgba(232, 163, 61, 0.4)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke={COLORS.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="12" rx="2" />
                      <path d="M2 20h20" />
                    </svg>
                  </div>
                  <span style={{ fontSize: 18, fontWeight: 700, color: COLORS.text }}>Your Computer</span>
                </div>

                {/* Animated Wi-Fi link */}
                <div style={{ flex: 1, margin: "0 18px", position: "relative", height: 48, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      height: 3,
                      borderRadius: 99,
                      background: connected
                        ? "linear-gradient(90deg, #e8a33d, #4cc38a)"
                        : "rgba(255, 255, 255, 0.12)",
                    }}
                  />
                  {signalActive && (
                    <div
                      style={{
                        position: "absolute",
                        left: `${dotTravel * 100}%`,
                        width: 14,
                        height: 14,
                        borderRadius: 999,
                        transform: "translateX(-50%)",
                        background: connected ? COLORS.ok : COLORS.accentLight,
                        boxShadow: `0 0 18px ${connected ? COLORS.ok : COLORS.accent}`,
                      }}
                    />
                  )}
                  <div
                    style={{
                      position: "relative",
                      padding: "6px 14px",
                      borderRadius: 999,
                      background: COLORS.surfaceSolid,
                      border: `1px solid ${COLORS.lineStrong}`,
                      fontSize: 15,
                      fontWeight: 700,
                      color: COLORS.muted,
                    }}
                  >
                    Home Wi-Fi
                  </div>
                </div>

                {/* Google TV */}
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                  <div
                    style={{
                      width: 92,
                      height: 92,
                      borderRadius: 22,
                      background: connected ? "rgba(76, 195, 138, 0.16)" : "rgba(255, 255, 255, 0.05)",
                      border: `1.5px solid ${connected ? "rgba(76, 195, 138, 0.65)" : COLORS.lineStrong}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxShadow: connected ? "0 0 36px rgba(76, 195, 138, 0.35)" : "none",
                      transform: connected ? `scale(${interpolate(connectSpring, [0, 1], [0.92, 1.05])})` : "scale(1)",
                    }}
                  >
                    <LogoMark size={50} />
                  </div>
                  <span style={{ fontSize: 18, fontWeight: 700, color: COLORS.text }}>Google TV</span>
                </div>
              </div>

              {/* Status pill */}
              <div
                style={{
                  width: "100%",
                  padding: "16px 22px",
                  borderRadius: 16,
                  background: connected ? "rgba(76, 195, 138, 0.12)" : "rgba(255, 255, 255, 0.04)",
                  border: `1px solid ${connected ? "rgba(76, 195, 138, 0.42)" : COLORS.line}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  fontSize: 21,
                  fontWeight: 700,
                  color: connected ? COLORS.ok : COLORS.muted,
                  transform: connected ? `scale(${interpolate(connectSpring, [0, 1], [0.92, 1])})` : "scale(1)",
                }}
              >
                {connected ? (
                  <>
                    <span style={{ fontSize: 24 }}>✓</span>
                    <span>Found on Wi-Fi automatically</span>
                  </>
                ) : (
                  <span>Listening for _mytvflix._tcp…</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </AbsoluteFill>
    </SceneContainer>
  );
};

// ============================================================================
// SCENE 3 (540 – 870, 5.5s): Real TV App Showcase (Home -> Series by Season)
// ============================================================================
const Scene3TvShowcase: React.FC = () => {
  const frame = useCurrentFrame(); // 0..330
  const { fps } = useVideoConfig();

  const tvIn = spring({ frame, fps, config: { damping: 18, stiffness: 110 } });
  const rotY = interpolate(frame, [0, 330], [-7, 5], { ...clamp, easing: EASE_OUT });
  const rotX = interpolate(frame, [0, 330], [3, -1], { ...clamp, easing: EASE_OUT });
  const kenBurns1 = interpolate(frame, [0, 180], [1.0, 1.055], clamp);
  const kenBurns2 = interpolate(frame, [150, 330], [1.05, 1.0], clamp);
  // Smooth cross-slide to Series screen at local frame 165 (global 705)
  const swap = interpolate(frame, [155, 185], [0, 1], { ...clamp, easing: EASE_OUT });
  const sheen = interpolate(frame, [25, 145], [-100, 180], clamp);

  const pills = [
    { title: "Posters & details", sub: "Automatic TMDB matching", delay: 30 },
    { title: "Continue Watching", sub: "Synced across every TV", delay: 56 },
    { title: "Original quality", sub: "Streamed direct · never converted", delay: 82 },
  ];

  return (
    <SceneContainer duration={330}>
      <AbsoluteFill style={{ padding: "58px 96px", justifyContent: "space-between" }}>
        {/* Top bar label */}
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div>
            <Eyebrow label={swap < 0.5 ? "Google TV · Home" : "Google TV · Series by Season"} />
            <div style={{ marginTop: 14, fontSize: 56, fontWeight: 800, letterSpacing: "-0.035em", color: COLORS.text }}>
              Feels like a{" "}
              <span style={{ background: GRADIENT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
                streaming app.
              </span>
            </div>
          </div>
          <div style={{ fontSize: 22, color: COLORS.muted, fontWeight: 500, paddingBottom: 8 }}>
            Built for your TV remote
          </div>
        </div>

        {/* 3D TV Bezel Stage */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flex: 1,
            perspective: 1800,
            marginTop: 12,
          }}
        >
          <div
            style={{
              width: 1180,
              height: 664,
              borderRadius: 28,
              padding: 12,
              background: "#06080c",
              border: `1.5px solid ${COLORS.lineStrong}`,
              boxShadow: "0 48px 110px -28px rgba(0, 0, 0, 0.95), 0 0 90px -24px rgba(232, 163, 61, 0.35)",
              transform: `scale(${interpolate(tvIn, [0, 1], [0.88, 1])}) rotateY(${rotY}deg) rotateX(${rotX}deg)`,
              position: "relative",
            }}
          >
            <div
              style={{
                width: "100%",
                height: "100%",
                borderRadius: 18,
                overflow: "hidden",
                position: "relative",
                background: "#000",
              }}
            >
              {/* Home screenshot */}
              <Img
                src={staticFile("screens/tv-home.jpg")}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transform: `scale(${kenBurns1}) translateX(${-swap * 40}px)`,
                  opacity: 1 - swap,
                }}
              />
              {/* Series screenshot */}
              <Img
                src={staticFile("screens/tv-series.jpg")}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transform: `scale(${kenBurns2}) translateX(${(1 - swap) * 40}px)`,
                  opacity: swap,
                }}
              />
              {/* Diagonal glass sheen */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.12) 50%, transparent 65%)",
                  transform: `translateX(${sheen}%)`,
                  pointerEvents: "none",
                }}
              />
            </div>
          </div>
        </div>

        {/* Bottom glass feature strip */}
        <div style={{ display: "flex", gap: 22, justifyContent: "center", marginTop: 18 }}>
          {pills.map((p) => {
            const s = spring({ frame: frame - p.delay, fps, config: { damping: 16, stiffness: 150 } });
            return (
              <div
                key={p.title}
                style={{
                  flex: 1,
                  padding: "16px 24px",
                  borderRadius: 18,
                  background: COLORS.surface,
                  border: `1px solid ${COLORS.lineStrong}`,
                  opacity: interpolate(s, [0, 0.5], [0, 1], clamp),
                  transform: `translateY(${interpolate(s, [0, 1], [28, 0])}px)`,
                }}
              >
                <div style={{ fontSize: 21, fontWeight: 700, color: COLORS.text }}>{p.title}</div>
                <div style={{ fontSize: 17, color: COLORS.muted, marginTop: 4 }}>{p.sub}</div>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </SceneContainer>
  );
};

// ============================================================================
// SCENE 4 (870 – 1200, 5.5s): Smart Playback — Skip Intro + Credits & Post-Credits
// ============================================================================
const Scene4SmartPlayback: React.FC = () => {
  const frame = useCurrentFrame(); // 0..330 (global 870..1200)
  const { fps } = useVideoConfig();

  // Skip intro click at local frame 86..90 (global 956..960 — exact chime!)
  const jumped = frame >= 90;
  const pressScale =
    frame >= 82 && frame < 94 ? interpolate(frame, [82, 87, 94], [1, 0.9, 1.04], clamp) : 1;
  const ripple = interpolate(frame, [86, 118], [0, 1], { ...clamp, easing: EASE_OUT });
  const cutFlash = interpolate(frame, [88, 92, 108], [0, 0.35, 0], clamp);

  // Post-credits card springs up at local frame 195 (global 1065 — exact chime!)
  const postCardSpring = spring({ frame: frame - 195, fps, config: { damping: 15, stiffness: 150 } });

  // Playback progress timeline advancing smoothly into credits marker
  const progressPct = jumped ? interpolate(frame, [90, 215], [52, 84], { ...clamp, easing: EASE_OUT }) : 14;

  return (
    <SceneContainer duration={330}>
      <AbsoluteFill style={{ padding: "58px 96px", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div>
            <Eyebrow label={frame < 180 ? "Smart playback · Skip intro" : "Smart playback · Credits & Post-credits"} />
            <div style={{ marginTop: 14, fontSize: 54, fontWeight: 800, letterSpacing: "-0.035em", color: COLORS.text }}>
              {frame < 180 ? (
                <>
                  Jump past{" "}
                  <span style={{ background: GRADIENT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
                    opening titles.
                  </span>
                </>
              ) : (
                <>
                  Never miss a{" "}
                  <span style={{ background: GRADIENT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
                    post-credits scene.
                  </span>
                </>
              )}
            </div>
          </div>
          <div style={{ fontSize: 21, color: COLORS.muted, paddingBottom: 8 }}>
            Auto-detected from chapters or Season audio
          </div>
        </div>

        {/* TV Screen Stage */}
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginTop: 16,
          }}
        >
          <div
            style={{
              width: 1240,
              height: 698,
              borderRadius: 28,
              padding: 12,
              background: "#06080c",
              border: `1.5px solid ${COLORS.lineStrong}`,
              boxShadow: "0 46px 100px -24px rgba(0, 0, 0, 0.94), 0 0 80px -22px rgba(232, 163, 61, 0.3)",
              position: "relative",
            }}
          >
            <div
              style={{
                width: "100%",
                height: "100%",
                borderRadius: 18,
                overflow: "hidden",
                position: "relative",
                background: "#000",
              }}
            >
              {/* Before skip: tv-skip-intro.jpg */}
              <Img
                src={staticFile("screens/tv-skip-intro.jpg")}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  opacity: jumped ? 0 : 1,
                  transform: `scale(${interpolate(frame, [0, 90], [1.0, 1.03], clamp)})`,
                }}
              />
              {/* After skip: tv-playing.jpg */}
              <Img
                src={staticFile("screens/tv-playing.jpg")}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  opacity: jumped ? 1 : 0,
                  transform: `scale(${interpolate(frame, [90, 330], [1.04, 1.0], clamp)})`,
                }}
              />

              {/* Clean dark cinema scrim over bottom controls so the animated Credits/Post-credits timeline reads crisply */}
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 0,
                  height: 300,
                  background: "linear-gradient(to top, rgba(6, 8, 12, 0.99) 0%, rgba(6, 8, 12, 0.94) 30%, rgba(6, 8, 12, 0.45) 68%, transparent 100%)",
                }}
              />

              {/* Interactive Skip Intro pill (frames 0..108) */}
              {frame < 112 && (
                <div
                  style={{
                    position: "absolute",
                    right: 48,
                    bottom: 84,
                    opacity: interpolate(frame, [92, 110], [1, 0], clamp),
                  }}
                >
                  {/* Tap ripple */}
                  {frame >= 86 && (
                    <div
                      style={{
                        position: "absolute",
                        inset: -ripple * 38,
                        borderRadius: 999,
                        border: "3px solid #ffd08a",
                        opacity: (1 - ripple) * 0.85,
                      }}
                    />
                  )}
                  <div
                    style={{
                      padding: "16px 30px",
                      borderRadius: 14,
                      background: "rgba(255, 255, 255, 0.96)",
                      color: "#111",
                      fontSize: 26,
                      fontWeight: 800,
                      boxShadow: "0 0 0 4px #e8a33d, 0 18px 40px rgba(0, 0, 0, 0.65)",
                      transform: `scale(${pressScale})`,
                    }}
                  >
                    Skip intro ›
                  </div>
                </div>
              )}

              {/* Post-credits scene card (frames 195..330) */}
              {frame >= 192 && (
                <div
                  style={{
                    position: "absolute",
                    right: 44,
                    bottom: 82,
                    width: 470,
                    padding: "24px 26px",
                    borderRadius: 20,
                    background: "rgba(16, 20, 28, 0.92)",
                    border: "1.5px solid rgba(232, 163, 61, 0.55)",
                    boxShadow: "0 28px 70px rgba(0, 0, 0, 0.85), 0 0 40px -12px rgba(232, 163, 61, 0.45)",
                    backdropFilter: "blur(16px)",
                    opacity: interpolate(postCardSpring, [0, 0.45], [0, 1], clamp),
                    transform: `translateY(${interpolate(postCardSpring, [0, 1], [48, 0])}px) scale(${interpolate(postCardSpring, [0, 1], [0.94, 1])})`,
                  }}
                >
                  <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: COLORS.accent }}>
                    ✦ Post-credits scene detected
                  </div>
                  <div style={{ fontSize: 26, fontWeight: 800, color: COLORS.text, marginTop: 6 }}>
                    There's a scene after the credits
                  </div>
                  <div style={{ fontSize: 16, color: COLORS.muted, marginTop: 4 }}>
                    Auto-play paused so you don't miss it.
                  </div>
                  <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                    <div
                      style={{
                        padding: "11px 20px",
                        borderRadius: 11,
                        background: GRADIENT,
                        color: "#17120a",
                        fontSize: 18,
                        fontWeight: 800,
                      }}
                    >
                      Skip to scene ›
                    </div>
                    <div
                      style={{
                        padding: "11px 16px",
                        borderRadius: 11,
                        background: "rgba(255, 255, 255, 0.08)",
                        border: `1px solid ${COLORS.lineStrong}`,
                        color: COLORS.text,
                        fontSize: 17,
                        fontWeight: 600,
                      }}
                    >
                      Next episode
                    </div>
                  </div>
                </div>
              )}

              {/* Cinema timeline bar at very bottom */}
              <div style={{ position: "absolute", left: 42, right: 42, bottom: 32 }}>
                <div style={{ height: 7, borderRadius: 99, background: "rgba(255,255,255,0.18)", position: "relative", overflow: "hidden" }}>
                  {/* Credits zone marker */}
                  <div style={{ position: "absolute", left: "82%", width: "10%", top: 0, bottom: 0, background: "rgba(232, 163, 61, 0.35)" }} />
                  {/* Post-credits scene marker */}
                  <div style={{ position: "absolute", left: "92%", width: "7%", top: 0, bottom: 0, background: "rgba(76, 195, 138, 0.5)" }} />
                  {/* Playhead fill */}
                  <div style={{ width: `${progressPct}%`, height: "100%", borderRadius: 99, background: GRADIENT }} />
                </div>
              </div>

              {/* Subtle flash on Skip intro cut */}
              {cutFlash > 0 && (
                <AbsoluteFill style={{ background: "#ffd08a", opacity: cutFlash, pointerEvents: "none" }} />
              )}
            </div>
          </div>
        </div>
      </AbsoluteFill>
    </SceneContainer>
  );
};

// ============================================================================
// SCENE 5 (1200 – 1470, 4.5s): Voice Search, Subtitles & Private by Design
// ============================================================================
const Scene5FeaturesGrid: React.FC = () => {
  const frame = useCurrentFrame(); // 0..270 (global 1200..1470)
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 18, stiffness: 150 } });
  const c1 = spring({ frame: frame - 14, fps, config: { damping: 16, stiffness: 140 } });
  const c2 = spring({ frame: frame - 28, fps, config: { damping: 16, stiffness: 140 } });
  const c3 = spring({ frame: frame - 42, fps, config: { damping: 16, stiffness: 140 } });

  const pinDigits = ["4", "8", "1", "7"];
  // Synced to audio plucks at global 1320, 1335, 1350, 1365 -> local 120, 135, 150, 165
  const pinFrames = [120, 135, 150, 165];

  return (
    <SceneContainer duration={270}>
      <AbsoluteFill style={{ padding: "70px 96px", justifyContent: "space-between" }}>
        <div style={{ opacity: interpolate(headerIn, [0, 1], [0, 1]), transform: `translateY(${interpolate(headerIn, [0, 1], [24, 0])}px)` }}>
          <Eyebrow label="Thoughtful details" />
          <div style={{ marginTop: 14, fontSize: 58, fontWeight: 800, letterSpacing: "-0.035em", color: COLORS.text }}>
            Built for the{" "}
            <span style={{ background: GRADIENT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
              living room.
            </span>
          </div>
        </div>

        {/* 3-card feature showcase */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 28, flex: 1, marginTop: 34, alignItems: "stretch" }}>
          {/* Card 1: Voice Search */}
          <div
            style={{
              borderRadius: 24,
              background: COLORS.surface,
              border: `1px solid ${COLORS.lineStrong}`,
              padding: 26,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              opacity: interpolate(c1, [0, 0.5], [0, 1], clamp),
              transform: `translateY(${interpolate(c1, [0, 1], [48, 0])}px)`,
            }}
          >
            <div>
              <div style={{ borderRadius: 14, overflow: "hidden", border: `1px solid ${COLORS.line}`, height: 292, position: "relative" }}>
                <Img
                  src={staticFile("screens/tv-search.jpg")}
                  style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top", transform: `scale(${interpolate(frame, [0, 270], [1.0, 1.05], clamp)})` }}
                />
              </div>
              <div style={{ fontSize: 30, fontWeight: 800, color: COLORS.text, marginTop: 24 }}>Voice search</div>
              <div style={{ fontSize: 20, color: COLORS.muted, marginTop: 8, lineHeight: 1.45 }}>
                Say a movie or series title right into your TV remote.
              </div>
            </div>
            {/* Animated waveform */}
            <div style={{ display: "flex", alignItems: "center", gap: 7, height: 48, marginTop: 18 }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
                const h = 12 + Math.abs(Math.sin(frame * 0.16 + i * 0.72)) * 34;
                return (
                  <div
                    key={i}
                    style={{
                      width: 7,
                      height: h,
                      borderRadius: 99,
                      background: GRADIENT,
                    }}
                  />
                );
              })}
              <span style={{ marginLeft: 12, fontSize: 18, color: COLORS.accentLight, fontWeight: 600 }}>“Pioneer One”</span>
            </div>
          </div>

          {/* Card 2: Subtitles your way */}
          <div
            style={{
              borderRadius: 24,
              background: COLORS.surface,
              border: `1px solid ${COLORS.lineStrong}`,
              padding: 26,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              opacity: interpolate(c2, [0, 0.5], [0, 1], clamp),
              transform: `translateY(${interpolate(c2, [0, 1], [48, 0])}px)`,
            }}
          >
            <div>
              <div style={{ borderRadius: 14, overflow: "hidden", border: `1px solid ${COLORS.line}`, height: 292, position: "relative" }}>
                <Img
                  src={staticFile("screens/tv-subtitles.jpg")}
                  style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center center", transform: `scale(${interpolate(frame, [0, 270], [1.0, 1.05], clamp)})` }}
                />
              </div>
              <div style={{ fontSize: 30, fontWeight: 800, color: COLORS.text, marginTop: 24 }}>Subtitles your way</div>
              <div style={{ fontSize: 20, color: COLORS.muted, marginTop: 8, lineHeight: 1.45 }}>
                Built-in or <code style={{ fontFamily: FONT_MONO, color: COLORS.text }}>.srt</code>, Earlier / Later timing, stacked lines &amp; custom style.
              </div>
            </div>
            {/* Stacked subtitle pill preview */}
            <div
              style={{
                padding: "12px 16px",
                borderRadius: 12,
                background: "rgba(0, 0, 0, 0.68)",
                border: `1px solid ${COLORS.line}`,
                textAlign: "center",
                fontSize: 19,
                fontWeight: 700,
                color: "#ffe066",
                lineHeight: 1.4,
              }}
            >
              <div>— Ready for movie night?</div>
              <div>— Already on the TV.</div>
            </div>
          </div>

          {/* Card 3: Private by design & Only approved TVs */}
          <div
            style={{
              borderRadius: 24,
              background: COLORS.surface,
              border: `1px solid ${COLORS.lineStrong}`,
              padding: 26,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              opacity: interpolate(c3, [0, 0.5], [0, 1], clamp),
              transform: `translateY(${interpolate(c3, [0, 1], [48, 0])}px)`,
            }}
          >
            <div>
              {/* 4-digit PIN approval box */}
              <div
                style={{
                  height: 292,
                  borderRadius: 14,
                  background: "radial-gradient(circle at 50% 35%, rgba(76, 195, 138, 0.14), rgba(10, 13, 18, 0.92))",
                  border: `1px solid ${COLORS.line}`,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 18,
                }}
              >
                <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: COLORS.ok }}>
                  Only approved TVs
                </div>
                <div style={{ display: "flex", gap: 14 }}>
                  {pinDigits.map((digit, i) => {
                    const s = spring({ frame: frame - pinFrames[i]!, fps, config: { damping: 12, stiffness: 220 } });
                    const lit = frame >= pinFrames[i]!;
                    return (
                      <div
                        key={i}
                        style={{
                          width: 66,
                          height: 82,
                          borderRadius: 14,
                          background: lit ? "rgba(232, 163, 61, 0.16)" : COLORS.surface2,
                          border: `1.5px solid ${lit ? COLORS.accent : COLORS.lineStrong}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontFamily: FONT_MONO,
                          fontSize: 40,
                          fontWeight: 800,
                          color: lit ? COLORS.accentLight : COLORS.muted,
                          transform: `scale(${lit ? interpolate(s, [0, 1], [0.7, 1]) : 1})`,
                          boxShadow: lit ? "0 10px 28px -10px rgba(232, 163, 61, 0.6)" : "none",
                        }}
                      >
                        {lit ? digit : "•"}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ fontSize: 30, fontWeight: 800, color: COLORS.text, marginTop: 24 }}>Private by design</div>
              <div style={{ fontSize: 20, color: COLORS.muted, marginTop: 8, lineHeight: 1.45 }}>
                Your videos never leave home. Zero cloud, zero tracking, self-updating TV App.
              </div>
            </div>
            <div
              style={{
                padding: "11px 16px",
                borderRadius: 12,
                background: "rgba(76, 195, 138, 0.12)",
                border: "1px solid rgba(76, 195, 138, 0.35)",
                color: COLORS.ok,
                fontSize: 18,
                fontWeight: 700,
                textAlign: "center",
              }}
            >
              ✓ 100% Home Wi-Fi · MIT Open Source
            </div>
          </div>
        </div>
      </AbsoluteFill>
    </SceneContainer>
  );
};

// ============================================================================
// SCENE 6 (1470 – 1680, 3.5s): Final Hero Lockup & CTA
// ============================================================================
const Scene6Outro: React.FC = () => {
  const frame = useCurrentFrame(); // 0..210
  const { fps } = useVideoConfig();

  const logoSpring = spring({ frame: frame - 4, fps, config: { damping: 14, stiffness: 140 } });
  const tagSpring = spring({ frame: frame - 22, fps, config: { damping: 18, stiffness: 130 } });
  const ctaSpring = spring({ frame: frame - 40, fps, config: { damping: 18, stiffness: 130 } });
  const ring = interpolate(frame, [4, 72], [0, 1], { ...clamp, easing: EASE_OUT });
  const sheen = interpolate(frame, [30, 110], [-140, 240], { ...clamp, easing: EASE_OUT });

  return (
    <SceneContainer duration={210} fadeIn={14} fadeOut={28}>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
        {/* Golden resolve ring */}
        <div
          style={{
            position: "absolute",
            width: 300 + ring * 760,
            height: 300 + ring * 760,
            borderRadius: 999,
            border: "2px solid rgba(232, 163, 61, 0.45)",
            opacity: (1 - ring) * 0.7,
          }}
        />

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          {/* Brand lockup */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 30,
              transform: `scale(${interpolate(logoSpring, [0, 1], [0.7, 1])})`,
              opacity: interpolate(logoSpring, [0, 0.4], [0, 1], clamp),
            }}
          >
            <div style={{ filter: "drop-shadow(0 20px 48px rgba(232, 163, 61, 0.48))" }}>
              <LogoMark size={138} />
            </div>
            <div
              style={{
                fontSize: 124,
                fontWeight: 800,
                letterSpacing: "-0.045em",
                lineHeight: 1,
                color: COLORS.text,
                position: "relative",
                overflow: "hidden",
              }}
            >
              MyTv
              <span style={{ background: GRADIENT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
                Flix
              </span>
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.45) 50%, transparent 65%)",
                  transform: `translateX(${sheen}%)`,
                  mixBlendMode: "overlay",
                }}
              />
            </div>
          </div>

          {/* Tagline */}
          <div
            style={{
              marginTop: 28,
              fontSize: 42,
              fontWeight: 600,
              letterSpacing: "-0.02em",
              color: COLORS.text,
              opacity: interpolate(tagSpring, [0, 0.6], [0, 1], clamp),
              transform: `translateY(${interpolate(tagSpring, [0, 1], [26, 0])}px)`,
            }}
          >
            Your movies. Your Wi-Fi.{" "}
            <span style={{ background: GRADIENT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
              Your Google TV.
            </span>
          </div>

          {/* Pills */}
          <div
            style={{
              display: "flex",
              gap: 16,
              marginTop: 36,
              opacity: interpolate(ctaSpring, [0, 0.6], [0, 1], clamp),
              transform: `translateY(${interpolate(ctaSpring, [0, 1], [24, 0])}px)`,
            }}
          >
            {["Free & Open Source (MIT)", "Mac · Windows · Linux", "Self-updating TV App"].map((label) => (
              <div
                key={label}
                style={{
                  padding: "11px 22px",
                  borderRadius: 999,
                  background: COLORS.surface,
                  border: `1px solid ${COLORS.lineStrong}`,
                  color: COLORS.muted,
                  fontSize: 20,
                  fontWeight: 600,
                }}
              >
                {label}
              </div>
            ))}
          </div>

          {/* Bottom CTA command + URL */}
          <div
            style={{
              marginTop: 34,
              display: "flex",
              alignItems: "center",
              gap: 20,
              padding: "16px 32px",
              borderRadius: 999,
              background: "rgba(232, 163, 61, 0.14)",
              border: "1.5px solid rgba(232, 163, 61, 0.45)",
              boxShadow: "0 20px 50px -18px rgba(232, 163, 61, 0.5)",
              opacity: interpolate(ctaSpring, [0, 0.8], [0, 1], clamp),
              transform: `translateY(${interpolate(ctaSpring, [0, 1], [24, 0])}px)`,
            }}
          >
            <span style={{ fontSize: 24, fontWeight: 700, color: COLORS.accentLight }}>ythana.github.io/MyTvFlix</span>
            <span style={{ color: "rgba(255,255,255,0.28)", fontSize: 24 }}>·</span>
            <span style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.text }}>
              npm i -g mytvflix
            </span>
          </div>
        </div>
      </AbsoluteFill>
    </SceneContainer>
  );
};

// ============================================================================
// MASTER COMPOSITION
// ============================================================================
export const MyTvFlixPromo: React.FC = () => {
  return (
    <AbsoluteFill style={{ fontFamily: FONT_SANS, background: COLORS.bg }}>
      <Audio src={staticFile("soundtrack.wav")} />
      <CinemaBackdrop />

      <Sequence from={0} durationInFrames={240}>
        <Scene1ColdOpen />
      </Sequence>
      <Sequence from={240} durationInFrames={300}>
        <Scene2ServerSetup />
      </Sequence>
      <Sequence from={540} durationInFrames={330}>
        <Scene3TvShowcase />
      </Sequence>
      <Sequence from={870} durationInFrames={330}>
        <Scene4SmartPlayback />
      </Sequence>
      <Sequence from={1200} durationInFrames={270}>
        <Scene5FeaturesGrid />
      </Sequence>
      <Sequence from={1470} durationInFrames={210}>
        <Scene6Outro />
      </Sequence>
    </AbsoluteFill>
  );
};
