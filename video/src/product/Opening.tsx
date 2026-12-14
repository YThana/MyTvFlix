import React from "react";
import { AbsoluteFill } from "remotion";
import { cue, EASE, EASE_IN, EASE_IO, EV, kf, mix, prog, rand, scene, spr, useT } from "./timeline";
import {
  At,
  C,
  Crop,
  Glass,
  IconAlert,
  IconCable,
  IconLaptop,
  IconTv,
  IconUsb,
  IconWifi,
  LogoMark,
  MONO,
  POSTER,
  SANS,
  Shot,
  Spoken,
  Wordmark,
  gradText,
} from "./ui";

// ---------------------------------------------------------------------------
// Hook: a folder full of films, and the movie-night routine
// ---------------------------------------------------------------------------

const FILES: { name: string; size: string; poster?: keyof typeof POSTER }[] = [
  { name: "sintel.2010.1080p.BluRay.x264-GRP.mkv", size: "1.2 GB", poster: "sintel" },
  { name: "Tears_of_Steel_(2012)_[4K].mp4", size: "6.4 GB", poster: "tears" },
  { name: "elephants.dream.2006.avi", size: "812 MB", poster: "elephants" },
  { name: "Pioneer.One.S01E01.HDTV.XviD.avi", size: "350 MB", poster: "pioneer" },
  { name: "Pioneer.One.S01E02.HDTV.XviD.avi", size: "348 MB", poster: "pioneer" },
  { name: "Cosmos Laundromat FINAL v2.mkv", size: "1.9 GB", poster: "cosmos" },
  { name: "big_buck_bunny_1080p_h264.mov", size: "928 MB" },
  { name: "Spring.2019.WEBRip.mkv", size: "1.1 GB" },
  { name: "caminandes_llamigos.mkv", size: "230 MB" },
];

const FinderWindow: React.FC = () => {
  const t = useT();
  const h1 = cue("h1");
  const rowsAt = h1.words.find((w) => w.w.startsWith("collection"))?.start ?? 2;
  const folderAt = h1.words.find((w) => w.w.startsWith("folder"))?.start ?? 3.9;
  const computerAt = h1.words.find((w) => w.w.startsWith("computer"))?.start ?? 4.6;
  return (
    <div
      style={{
        width: 1180,
        height: 700,
        borderRadius: 22,
        overflow: "hidden",
        background: "linear-gradient(180deg, rgba(36,40,48,0.96), rgba(24,27,33,0.97))",
        border: `1px solid ${C.lineStrong}`,
        boxShadow: "0 60px 160px rgba(0,0,0,0.7), 0 0 0 1px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.1)",
        display: "flex",
        flexDirection: "column",
        fontFamily: SANS,
      }}
    >
      {/* Title bar */}
      <div style={{ height: 64, display: "flex", alignItems: "center", padding: "0 22px", gap: 10, borderBottom: `1px solid ${C.line}` }}>
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
          <div key={c} style={{ width: 15, height: 15, borderRadius: 15, background: c, opacity: 0.9 }} />
        ))}
        <div
          style={{
            marginLeft: 26,
            fontSize: 24,
            fontWeight: 700,
            color: C.text,
            textShadow: `0 0 ${prog(t, folderAt, folderAt + 0.4) * 24}px rgba(232,163,61,0.9)`,
          }}
        >
          Movies
        </div>
      </div>
      <div style={{ flex: 1, display: "flex" }}>
        {/* Sidebar */}
        <div style={{ width: 230, padding: "22px 16px", borderRight: `1px solid ${C.line}`, background: "rgba(0,0,0,0.12)" }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.dim, letterSpacing: "0.08em", marginBottom: 12, paddingLeft: 10 }}>FAVOURITES</div>
          {["Desktop", "Downloads", "Movies", "Series", "Documents"].map((n) => (
            <div
              key={n}
              style={{
                padding: "9px 12px",
                borderRadius: 9,
                fontSize: 19,
                color: n === "Movies" ? C.text : C.muted,
                background: n === "Movies" ? `rgba(232,163,61,${0.18 + prog(t, folderAt, folderAt + 0.4) * 0.2})` : undefined,
                marginBottom: 3,
              }}
            >
              {n}
            </div>
          ))}
        </div>
        {/* File list */}
        <div style={{ flex: 1, padding: "10px 0" }}>
          <div style={{ display: "flex", padding: "8px 28px", fontSize: 15, color: C.dim, fontWeight: 600, borderBottom: `1px solid ${C.line}` }}>
            <div style={{ flex: 1 }}>Name</div>
            <div style={{ width: 110, textAlign: "right" }}>Size</div>
          </div>
          {FILES.map((f, i) => {
            const p = prog(t, rowsAt + i * 0.075 - 0.3, rowsAt + i * 0.075 + 0.25);
            const P = f.poster ? POSTER[f.poster] : undefined;
            return (
              <div
                key={f.name}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                  padding: "7px 28px",
                  opacity: p,
                  transform: `translateX(${(1 - p) * 40}px)`,
                  background: i % 2 ? "rgba(255,255,255,0.025)" : undefined,
                }}
              >
                {P ? (
                  <Crop {...P} width={36} sh={P.sw * 1.5} radius={4} />
                ) : (
                  <div style={{ width: 36, height: 54, borderRadius: 4, background: "linear-gradient(160deg,#3a4150,#262b35)", border: `1px solid ${C.line}` }} />
                )}
                <div style={{ flex: 1, fontFamily: MONO, fontSize: 20, color: C.text, whiteSpace: "nowrap" }}>{f.name}</div>
                <div style={{ width: 110, textAlign: "right", fontSize: 18, color: C.muted }}>{f.size}</div>
              </div>
            );
          })}
        </div>
      </div>
      <div
        style={{
          height: 46,
          borderTop: `1px solid ${C.line}`,
          display: "flex",
          alignItems: "center",
          padding: "0 26px",
          fontSize: 17,
          color: C.muted,
          opacity: prog(t, computerAt - 0.1, computerAt + 0.4),
        }}
      >
        9 items · 13.3 GB · on this computer
      </div>
    </div>
  );
};

const ChoreCard: React.FC<{
  at: number;
  icon: React.ReactNode;
  title: string;
  sub: string;
  y: number;
  danger?: boolean;
  children?: React.ReactNode;
}> = ({ at, icon, title, sub, y, danger, children }) => {
  const t = useT();
  const s = spr(t, at - 0.08, { damping: 16, stiffness: 140 });
  const fail = danger ? prog(t, EV.fail!, EV.fail! + 0.15) : 0;
  const shake = danger && t > EV.fail! ? Math.sin((t - EV.fail!) * 70) * 18 * Math.exp(-(t - EV.fail!) * 6) : 0;
  const split = danger && t > EV.fail! ? 6 * Math.exp(-(t - EV.fail!) * 5) : 0;
  return (
    <At x={470} y={y} style={{ opacity: s, transform: `translate(-50%,-50%) translate(${(1 - s) * 120 + shake}px, 0) rotateY(${(1 - s) * -30}deg)` }}>
      <Glass
        style={{
          width: 700,
          padding: "28px 32px",
          display: "flex",
          gap: 26,
          alignItems: "center",
          borderColor: fail ? `rgba(255,93,93,${0.25 + fail * 0.4})` : C.line,
          boxShadow: fail ? `0 40px 120px rgba(0,0,0,0.55), 0 0 ${60 * fail}px rgba(255,93,93,0.35)` : undefined,
        }}
      >
        <div
          style={{
            width: 84,
            height: 84,
            borderRadius: 22,
            display: "grid",
            placeItems: "center",
            background: danger ? "rgba(255,93,93,0.14)" : "rgba(255,255,255,0.06)",
            border: `1px solid ${danger ? "rgba(255,93,93,0.4)" : C.line}`,
            flexShrink: 0,
          }}
        >
          {icon}
        </div>
        <div style={{ flex: 1, fontFamily: SANS, minWidth: 0 }}>
          <div
            style={{
              fontSize: 34,
              fontWeight: 700,
              color: C.text,
              letterSpacing: "-0.01em",
              textShadow: split ? `${split}px 0 rgba(255,60,60,0.8), ${-split}px 0 rgba(60,220,255,0.7)` : undefined,
            }}
          >
            {title}
          </div>
          <div style={{ fontSize: 22, color: danger ? "#ff9a9a" : C.muted, marginTop: 6 }}>{sub}</div>
          {children}
        </div>
      </Glass>
    </At>
  );
};

export const Hook: React.FC = () => {
  const t = useT();
  const h2 = cue("h2");
  const collapse = EV.collapse!;
  // Opening: a line of light unfolds into the window.
  const lineW = prog(t, 0.15, 1.05, EASE_IO);
  const unfold = prog(t, 0.85, 1.75, EASE);
  // Window camera: slow drift, then step aside for the routine.
  const aside = prog(t, h2.start - 0.1, h2.start + 0.9, EASE_IO);
  const gone = prog(t, collapse, collapse + 0.75, EASE_IN);
  const winX = mix(0, -420, aside);
  const winScale = mix(mix(0.9, 1.0, prog(t, 0.8, 5.6, EASE_IO)), 0.72, aside) * (1 - gone);
  const winRy = mix(mix(-20, -9, prog(t, 0.8, 5.6, EASE_IO)), 20, aside);
  const winRx = mix(10, 5, prog(t, 0.8, 5.6));
  const headlineOut = EV.pendrive! - 0.25;

  return (
    <Shot from={0} to={collapse + 0.8} enter="none" exit="none">
      <AbsoluteFill style={{ perspective: 2400 }}>
        {/* Line of light */}
        {unfold < 1 && (
          <At>
            <div
              style={{
                width: 1180 * lineW,
                height: 2,
                background: "linear-gradient(90deg, transparent, #ffd08a, #fff, #ffd08a, transparent)",
                boxShadow: "0 0 30px rgba(255,208,138,0.9)",
                opacity: 1 - unfold,
              }}
            />
          </At>
        )}
        <At
          x={winX * (1 - gone)}
          style={{
            transform: `translate(-50%,-50%) rotateX(${winRx}deg) rotateY(${winRy}deg) scale(${winScale}) scaleY(${Math.max(0.003, unfold)})`,
            opacity: unfold * (1 - gone) * mix(1, 0.75, aside),
            filter: `brightness(${mix(1, 0.75, aside)}) blur(${gone * 10}px)`,
          }}
        >
          <FinderWindow />
        </At>

        {/* "And every movie night, it's the same routine." */}
        {t < headlineOut + 0.6 && (
          <At x={430} y={0} style={{ width: 760 }}>
            <Spoken id="h2" size={76} align="left" breakAfter={[3]} accent={[2, 3]} exitAt={headlineOut} />
          </At>
        )}

        {/* The routine */}
        <AbsoluteFill
          style={{
            opacity: 1 - gone,
            transform: `scale(${1 - gone * 0.8})`,
            filter: gone ? `blur(${gone * 12}px)` : undefined,
            transformOrigin: "50% 50%",
          }}
        >
          <ChoreCard at={EV.pendrive!} y={-210} icon={<IconUsb size={46} color={C.light} />} title="Copying to USB drive…" sub="sintel.2010.1080p.BluRay.x264-GRP.mkv">
            <div style={{ marginTop: 16, height: 8, borderRadius: 8, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
              <div style={{ width: `${mix(2, 13, prog(t, EV.pendrive!, collapse, (x) => x))}%`, height: "100%", background: C.accent }} />
            </div>
            <div style={{ fontSize: 18, color: C.dim, marginTop: 8, fontFamily: SANS }}>About 18 minutes left</div>
          </ChoreCard>
          <ChoreCard at={EV.cable!} y={0} icon={<IconCable size={46} color={C.light} />} title="Which cable was it?" sub="HDMI · USB-C · that adapter…" />
          <ChoreCard at={cue("h5").start} y={210} danger icon={<IconAlert size={46} color={C.bad} />} title="Can't play this video" sub="File format not supported" />
        </AbsoluteFill>
      </AbsoluteFill>
    </Shot>
  );
};

// ---------------------------------------------------------------------------
// Reveal: implosion → spark → "Meet MyTvFlix"
// ---------------------------------------------------------------------------

const Particles: React.FC<{ at: number; count?: number }> = ({ at, count = 56 }) => {
  const t = useT();
  if (t < at || t > at + 2.2) return null;
  const u = prog(t, at, at + 1.9, EASE);
  return (
    <>
      {Array.from({ length: count }).map((_, i) => {
        const a = rand(i + 1) * Math.PI * 2;
        const d = 250 + rand(i + 40) * 750;
        const s = 2 + rand(i + 80) * 5;
        return (
          <At key={i} x={Math.cos(a) * d * u} y={Math.sin(a) * d * u * 0.7}>
            <div
              style={{
                width: s,
                height: s,
                borderRadius: s,
                background: i % 3 ? C.light : "#fff",
                boxShadow: `0 0 ${s * 3}px ${C.accent}`,
                opacity: (1 - u) * (0.5 + rand(i + 3) * 0.5),
              }}
            />
          </At>
        );
      })}
    </>
  );
};

export const Reveal: React.FC = () => {
  const t = useT();
  const drop = EV.drop!;
  const r2 = cue("r2");
  const end = scene("setup").start;
  const spark = prog(t, EV.collapse! + 0.25, drop, (x) => x * x);
  const flash = t >= drop ? Math.exp(-(t - drop) * 5.5) : 0;
  const ring = prog(t, drop, drop + 1.3, EASE);
  const logoS = spr(t, drop, { damping: 11, stiffness: 140, mass: 0.8 });
  const slide = prog(t, drop + 0.22, drop + 1.0, EASE_IO); // logo slides left as the word arrives
  const lift = prog(t, r2.start - 0.45, r2.start + 0.45, EASE_IO);
  const rays = prog(t, drop, drop + 0.8) * (1 - lift * 0.6);

  const WORD_W = 720; // wordmark width at 160px
  const LOGO = 168;
  const groupShift = (WORD_W + 40) / 2;

  return (
    <Shot from={EV.collapse! + 0.2} to={end} enter="none">
      <AbsoluteFill>
        {/* Converging streaks + the spark */}
        {t < drop + 0.1 && (
          <>
            {Array.from({ length: 10 }).map((_, i) => {
              const a = (i / 10) * Math.PI * 2 + 0.3;
              const dist = mix(900, 0, spark);
              return (
                <At key={i} x={Math.cos(a) * dist} y={Math.sin(a) * dist * 0.6}>
                  <div
                    style={{
                      width: 220 * (1 - spark * 0.6),
                      height: 2,
                      transform: `rotate(${(a * 180) / Math.PI}deg)`,
                      background: "linear-gradient(90deg, rgba(255,208,138,0.9), transparent)",
                      opacity: spark * 0.7,
                    }}
                  />
                </At>
              );
            })}
            <At>
              <div
                style={{
                  width: 6 + spark * 22,
                  height: 6 + spark * 22,
                  borderRadius: 99,
                  background: "#fff",
                  boxShadow: `0 0 ${20 + spark * 80}px ${10 + spark * 30}px rgba(232,163,61,0.8)`,
                  opacity: Math.min(1, spark * 3),
                }}
              />
            </At>
          </>
        )}

        {/* Light rays behind the mark */}
        {t >= drop && (
          <At y={mix(0, -175, lift)}>
            <div
              style={{
                width: 1500,
                height: 1500,
                borderRadius: "50%",
                opacity: 0.32 * rays,
                background: "repeating-conic-gradient(from 0deg, rgba(255,208,138,0.55) 0deg 2deg, transparent 2deg 14deg)",
                transform: `rotate(${(t - drop) * 8}deg)`,
                maskImage: "radial-gradient(circle, black 0%, transparent 62%)",
                WebkitMaskImage: "radial-gradient(circle, black 0%, transparent 62%)",
              }}
            />
          </At>
        )}

        {/* Shockwave */}
        {t >= drop && ring < 1 && (
          <At>
            <div
              style={{
                width: 200,
                height: 200,
                borderRadius: "50%",
                border: "3px solid rgba(255,208,138,0.9)",
                transform: `scale(${0.3 + ring * 9})`,
                opacity: (1 - ring) * 0.8,
                boxShadow: "0 0 40px rgba(232,163,61,0.6)",
              }}
            />
          </At>
        )}
        <Particles at={drop} />

        {/* Lockup */}
        {t >= drop && (
          <At y={mix(0, -175, lift)} style={{ transform: `translate(-50%,-50%) scale(${mix(1, 0.66, lift)})` }}>
            <div style={{ position: "relative", width: LOGO + 40 + WORD_W, height: LOGO }}>
              <div
                style={{
                  position: "absolute",
                  left: mix(groupShift, 0, slide),
                  top: 0,
                  transform: `scale(${0.25 + logoS * 0.75})`,
                }}
              >
                <LogoMark size={LOGO} id="reveal-mark" glow={mix(40, 14, prog(t, drop, drop + 1.5))} />
              </div>
              <div style={{ position: "absolute", left: LOGO + 40, top: LOGO / 2 - 82, opacity: slide > 0 ? 1 : 0 }}>
                <Wordmark size={160} at={drop + 0.3} />
              </div>
            </div>
          </At>
        )}

        {/* "Your movies and series, on your Google TV. Over your home Wi-Fi." */}
        <At y={95}>
          <Spoken id="r2" size={70} breakAfter={[7]} accent={[6, 7]} weight={700} />
        </At>

        {/* Computer ⇄ TV over Wi-Fi */}
        <At y={330} style={{ opacity: prog(t, EV.wifi! - 0.1, EV.wifi! + 0.5) }}>
          <WifiLink at={EV.wifi!} />
        </At>

        {/* Drop flash */}
        <AbsoluteFill
          style={{
            background: "radial-gradient(circle at 50% 50%, #fff6e6 0%, rgba(255,190,110,0.85) 35%, rgba(232,163,61,0) 75%)",
            opacity: flash * 0.95,
          }}
        />
      </AbsoluteFill>
    </Shot>
  );
};

/** Laptop — animated Wi-Fi beam — TV. */
export const WifiLink: React.FC<{ at: number; width?: number }> = ({ at, width = 560 }) => {
  const t = useT();
  const draw = prog(t, at, at + 0.8, EASE_IO);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <IconLaptop size={78} color={C.text} stroke={1.5} />
        <div style={{ fontFamily: SANS, fontSize: 20, color: C.muted, fontWeight: 600 }}>Your computer</div>
      </div>
      <div style={{ position: "relative", width, height: 60 }}>
        <svg width={width} height={60} style={{ position: "absolute", inset: 0 }}>
          <line x1={0} y1={30} x2={width * draw} y2={30} stroke="rgba(255,208,138,0.55)" strokeWidth={3} strokeDasharray="2 12" strokeLinecap="round" />
          {Array.from({ length: 4 }).map((_, i) => {
            const u = (((t - at) * 0.55 + i / 4) % 1 + 1) % 1;
            return draw >= 1 ? <circle key={i} cx={u * width} cy={30} r={5} fill={C.light} opacity={Math.sin(u * Math.PI)} /> : null;
          })}
        </svg>
        <div
          style={{
            position: "absolute",
            left: width / 2 - 34,
            top: -6,
            width: 68,
            height: 68,
            borderRadius: 68,
            display: "grid",
            placeItems: "center",
            background: "#14181f",
            border: `1px solid rgba(232,163,61,0.5)`,
            boxShadow: "0 0 30px rgba(232,163,61,0.35)",
            transform: `scale(${spr(t, at + 0.35)})`,
          }}
        >
          <IconWifi size={36} color={C.light} />
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <IconTv size={78} color={C.text} stroke={1.5} />
        <div style={{ fontFamily: SANS, fontSize: 20, color: C.muted, fontWeight: 600 }}>Your Google TV</div>
      </div>
    </div>
  );
};

export { gradText };
