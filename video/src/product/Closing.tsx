import React from "react";
import { AbsoluteFill } from "remotion";
import { EASE, EASE_IO, EV, mix, prog, rand, scene, spr, TL, useT } from "./timeline";
import { WifiLink } from "./Opening";
import { At, C, Chip, IconCloud, IconEyeOff, IconLock, IconUserOff, LogoMark, MONO, SANS, Shot, Spoken, Wordmark, gradText } from "./ui";

export const Home: React.FC = () => {
  const t = useT();
  const s = scene("home");
  const at = EV.homeGlow!;
  const draw = prog(t, at - 0.1, at + 1.3, EASE_IO);
  const inside = prog(t, at + 0.6, at + 1.4);
  const never = EV.neverLeave!;
  const lock = spr(t, never + 0.1, { damping: 12 });
  const cloudOut = prog(t, never + 0.3, never + 1.6, EASE);
  const roof = "M70 250 L470 40 L870 250";
  const walls = "M140 212 V560 H800 V212";
  const len = 1800;
  const chips: [React.ReactNode, string, number][] = [
    [<IconLock key="l" size={34} color={C.light} />, "Stays on your computer", never + 0.5],
    [<IconUserOff key="u" size={34} color={C.light} />, "No accounts", EV.noAccounts!],
    [<IconEyeOff key="e" size={34} color={C.light} />, "No tracking", EV.noTracking!],
  ];
  return (
    <Shot from={s.start} to={s.end}>
      <AbsoluteFill>
        <At y={-405}>
          <Spoken id="v1" size={84} accent={[3, 4]} weight={800} />
        </At>

        {/* Outside: the cloud you don't need */}
        <At x={mix(690, 900, cloudOut)} y={mix(-160, -260, cloudOut)} style={{ opacity: prog(t, at + 0.4, at + 0.9) * (1 - cloudOut) }}>
          <div style={{ position: "relative" }}>
            <IconCloud size={150} color={C.dim} stroke={1.4} />
            <div
              style={{
                position: "absolute",
                left: 10,
                top: 70,
                width: 130 * prog(t, never, never + 0.3),
                height: 5,
                background: C.bad,
                borderRadius: 5,
                transform: "rotate(-28deg)",
                transformOrigin: "0 50%",
                boxShadow: "0 0 14px rgba(255,93,93,0.7)",
              }}
            />
          </div>
        </At>

        {/* The house */}
        <At y={40}>
          <div style={{ position: "relative", width: 940, height: 600 }}>
            <div
              style={{
                position: "absolute",
                left: 140,
                top: 212,
                width: 660,
                height: 348,
                background: "radial-gradient(ellipse at 50% 60%, rgba(232,163,61,0.22), rgba(232,163,61,0.02) 70%)",
                opacity: inside,
              }}
            />
            <svg width={940} height={600} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
              <defs>
                <linearGradient id="house" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#ffd08a" />
                  <stop offset="50%" stopColor="#e8a33d" />
                  <stop offset="100%" stopColor="#ff7a45" />
                </linearGradient>
              </defs>
              {[roof, walls].map((d) => (
                <path
                  key={d}
                  d={d}
                  stroke="url(#house)"
                  strokeWidth={7}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={len}
                  strokeDashoffset={len * (1 - draw)}
                  style={{ filter: "drop-shadow(0 0 16px rgba(232,163,61,0.65))" }}
                />
              ))}
            </svg>
            <div style={{ position: "absolute", left: 0, right: 0, top: 330, display: "flex", justifyContent: "center", opacity: inside, transform: `translateY(${(1 - inside) * 20}px)` }}>
              <WifiLink at={at + 0.6} width={200} />
            </div>
            {/* Lock on the roof */}
            <div
              style={{
                position: "absolute",
                left: 470 - 52,
                top: 40 - 52 + 110,
                width: 104,
                height: 104,
                borderRadius: 104,
                display: "grid",
                placeItems: "center",
                background: "#16130d",
                border: `2px solid ${C.accent}`,
                boxShadow: `0 0 ${40 * lock}px rgba(232,163,61,0.6)`,
                transform: `scale(${lock})`,
              }}
            >
              <IconLock size={54} color={C.light} stroke={2} />
            </div>
          </div>
        </At>

        {/* Promises */}
        <At y={430}>
          <div style={{ display: "flex", gap: 26 }}>
            {chips.map(([icon, label, when]) => {
              const p = spr(t, when - 0.05, { damping: 13 });
              return (
                <div key={label} style={{ opacity: p, transform: `translateY(${(1 - p) * 40}px) scale(${0.9 + 0.1 * p})` }}>
                  <Chip icon={icon} hot={t > when && t < when + 0.8}>
                    {label}
                  </Chip>
                </div>
              );
            })}
          </div>
        </At>
      </AbsoluteFill>
    </Shot>
  );
};

export const Cta: React.FC = () => {
  const t = useT();
  const s = scene("cta");
  const fin = EV.finale!;
  const flash = t >= fin ? Math.exp(-(t - fin) * 5) : 0;
  const logo = spr(t, fin, { damping: 12, stiffness: 130 });
  const endCard = s.end - 3.6;
  const up = prog(t, endCard - 0.3, endCard + 0.6, EASE_IO);
  const sweep = prog(t, fin + 0.8, fin + 2.2, EASE_IO);
  const fadeOut = prog(t, TL.duration - 1.3, TL.duration, (x) => x);
  return (
    <Shot from={s.start} to={s.end + 1} exit="none">
      <AbsoluteFill style={{ opacity: 1 - fadeOut }}>
        {/* Halo */}
        <At y={mix(-70, -170, up)}>
          <div
            style={{
              width: 1400,
              height: 900,
              borderRadius: "50%",
              background: "radial-gradient(closest-side, rgba(232,163,61,0.28), rgba(255,122,69,0.08) 55%, transparent)",
              opacity: logo,
              transform: `scale(${0.8 + 0.2 * logo + Math.sin(t * 1.6) * 0.015})`,
            }}
          />
        </At>
        {t > fin && t < fin + 2.2 &&
          Array.from({ length: 60 }).map((_, i) => {
            const u = prog(t, fin, fin + 2.0, EASE);
            const a = rand(i + 200) * Math.PI * 2;
            const d = 300 + rand(i + 300) * 800;
            return (
              <At key={i} x={Math.cos(a) * d * u} y={-70 + Math.sin(a) * d * u * 0.65}>
                <div style={{ width: 4, height: 4, borderRadius: 4, background: i % 2 ? C.light : "#fff", boxShadow: `0 0 10px ${C.accent}`, opacity: 1 - u }} />
              </At>
            );
          })}

        {/* Lockup */}
        <At y={mix(-70, -170, up)} style={{ transform: `translate(-50%,-50%) scale(${mix(1, 0.8, up)})` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 44, position: "relative" }}>
            <div style={{ transform: `scale(${0.3 + 0.7 * logo})`, opacity: t >= fin ? 1 : 0 }}>
              <LogoMark size={190} id="cta-mark" glow={mix(36, 16, prog(t, fin, fin + 1.5))} />
            </div>
            <Wordmark size={172} at={fin + 0.15} />
            <div
              style={{
                position: "absolute",
                inset: -20,
                background: `linear-gradient(105deg, transparent ${sweep * 170 - 50}%, rgba(255,255,255,0.55) ${sweep * 170 - 35}%, transparent ${sweep * 170 - 20}%)`,
                mixBlendMode: "overlay",
                opacity: sweep > 0 && sweep < 1 ? 1 : 0,
                pointerEvents: "none",
              }}
            />
          </div>
        </At>

        {/* "Free, and open source. Your movies, on your TV." */}
        <At y={mix(170, 40, up)} style={{ opacity: 1 - up * 0 }}>
          <Spoken id="c2" size={64} breakAfter={[3]} accent={[8]} weight={750} lineHeight={1.25} />
        </At>

        {/* End card */}
        <At y={330} style={{ opacity: prog(t, endCard + 0.2, endCard + 0.8), transform: `translate(-50%,-50%) translateY(${(1 - prog(t, endCard + 0.2, endCard + 0.9)) * 30}px)` }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 30, fontFamily: SANS }}>
            <div style={{ display: "flex", gap: 22 }}>
              <div style={{ padding: "20px 36px", borderRadius: 999, background: GRADIENT, color: "#1a1206", fontSize: 36, fontWeight: 800, boxShadow: "0 20px 60px rgba(232,163,61,0.35)" }}>
                ythana.github.io/MyTvFlix
              </div>
              <div style={{ padding: "20px 34px", borderRadius: 999, background: "rgba(255,255,255,0.06)", border: `1px solid ${C.lineStrong}`, color: C.text, fontFamily: MONO, fontSize: 32 }}>
                npm i -g mytvflix
              </div>
            </div>
            <div style={{ fontSize: 28, color: C.muted, letterSpacing: "0.06em", opacity: prog(t, endCard + 0.6, endCard + 1.2) }}>
              Mac · Windows · Linux <span style={{ color: C.dim }}>→</span> <span style={gradText}>Google TV</span>
            </div>
          </div>
        </At>

        <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 42%, #fff6e6, rgba(255,190,110,0.8) 35%, rgba(232,163,61,0) 75%)", opacity: flash * 0.9 }} />
      </AbsoluteFill>
    </Shot>
  );
};

const GRADIENT = "linear-gradient(115deg, #ffd08a 0%, #e8a33d 45%, #ff7a45 100%)";
