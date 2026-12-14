import React from "react";
import { AbsoluteFill } from "remotion";
import { cue, EASE, EASE_IO, EV, mix, prog, rand, scene, spokenWords, spr, TL, useT } from "./timeline";
import { At, C, Chip, Crop, Eyebrow, Glass, IconCheck, IconFolder, MONO, POSTER, Rise, SANS, Shot, THUMB_EP2, gradText } from "./ui";

// ---------------------------------------------------------------------------
// One command
// ---------------------------------------------------------------------------

const Typed: React.FC<{ cmd: "cmd1" | "cmd2"; cursorUntil: number }> = ({ cmd, cursorUntil }) => {
  const t = useT();
  const { text, keys } = TL.typing[cmd]!;
  const n = keys.filter((k) => k <= t).length;
  const blink = Math.floor(t * 2.2) % 2 === 0;
  const showCursor = t >= keys[0]! - 0.6 && t < cursorUntil;
  return (
    <span>
      <span style={{ color: C.ok }}>❯ </span>
      <span style={{ color: C.text }}>{text.slice(0, n)}</span>
      {showCursor && (
        <span style={{ display: "inline-block", width: 14, height: 30, marginLeft: 2, verticalAlign: -5, background: C.light, opacity: n < text.length || blink ? 1 : 0 }} />
      )}
    </span>
  );
};

export const Setup: React.FC = () => {
  const t = useT();
  const s = scene("setup");
  const k2 = TL.typing.cmd2!.keys[0]!;
  const line = (at: number) => ({ opacity: prog(t, at, at + 0.18), transform: `translateY(${(1 - prog(t, at, at + 0.25)) * 10}px)` });
  const words = spokenWords("s1");
  const at = (w: string) => words.find((x) => x.w.startsWith(w))!.start;
  const ready = EV.serverReady!;
  const pulse = t > ready ? (t - ready) % 1.2 : 0;

  return (
    <Shot from={s.start} to={s.end}>
      <AbsoluteFill style={{ perspective: 2200 }}>
        <At x={-250} y={20} style={{ transform: `translate(-50%,-50%) rotateY(${mix(16, 8, prog(t, s.start, s.end, EASE_IO))}deg) rotateX(4deg)` }}>
          <Glass style={{ width: 1060, height: 470, overflow: "hidden", borderRadius: 24 }}>
            <div style={{ height: 58, display: "flex", alignItems: "center", gap: 10, padding: "0 22px", borderBottom: `1px solid ${C.line}` }}>
              {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
                <div key={c} style={{ width: 14, height: 14, borderRadius: 14, background: c }} />
              ))}
              <div style={{ flex: 1, textAlign: "center", fontFamily: SANS, fontSize: 19, color: C.muted, marginRight: 60 }}>Terminal</div>
            </div>
            <div style={{ padding: "34px 40px", fontFamily: MONO, fontSize: 30, lineHeight: 1.75, color: C.muted }}>
              <div>
                <Typed cmd="cmd1" cursorUntil={EV.enter1!} />
              </div>
              <div style={{ ...line(EV.enter1! + 0.15), color: C.dim }}>added mytvflix@0.3.0 in 4s</div>
              <div style={{ opacity: t > k2 - 0.6 ? 1 : 0 }}>
                <Typed cmd="cmd2" cursorUntil={EV.enter2!} />
              </div>
              <div style={{ ...line(EV.enter2! + 0.12) }}>
                <span style={{ color: C.ok }}>●</span> <span style={{ color: C.text }}>MyTvFlix Server is running</span>
              </div>
              <div style={{ ...line(EV.enter2! + 0.28), color: C.dim }}>Settings  http://localhost:8800</div>
              <div style={{ ...line(ready), display: "flex", alignItems: "center", gap: 14 }}>
                <span style={{ position: "relative", display: "inline-grid", placeItems: "center", width: 30, height: 30 }}>
                  <span style={{ position: "absolute", inset: 0, borderRadius: 30, border: `2px solid ${C.ok}`, transform: `scale(${1 + pulse * 1.6})`, opacity: t > ready ? 1 - pulse / 1.2 : 0 }} />
                  <IconCheck size={28} color={C.ok} stroke={2.6} />
                </span>
                <span style={{ color: C.ok, fontWeight: 600 }}>Ready on your home Wi-Fi</span>
              </div>
            </div>
          </Glass>
        </At>

        {/* Right rail */}
        <div style={{ position: "absolute", left: 1400, top: 300, width: 460, fontFamily: SANS }}>
          <div style={{ opacity: prog(t, s.start + 0.2, s.start + 0.7) }}>
            <Eyebrow>Step 1 · Your computer</Eyebrow>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 38 }}>
            {(["Mac", "Windows", "Linux"] as const).map((os) => {
              const p = spr(t, at(os) - 0.08, { damping: 14 });
              return (
                <div key={os} style={{ opacity: p, transform: `translateX(${(1 - p) * 60}px)` }}>
                  <Chip hot={t > at(os) && t < at(os) + 0.7} style={{ fontSize: 34, padding: "18px 30px" }}>
                    {os}
                  </Chip>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 48 }}>
            <Rise at={at("one") - 0.1}>
              <div style={{ fontSize: 68, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.05 }}>
                <span style={{ color: C.text }}>One</span> <span style={gradText}>command.</span>
              </div>
            </Rise>
          </div>
        </div>
      </AbsoluteFill>
    </Shot>
  );
};

// ---------------------------------------------------------------------------
// Point it at your folders
// ---------------------------------------------------------------------------

const FlyingFolder: React.FC<{ at: number; from: number; label: string; landY: number }> = ({ at, from, label, landY }) => {
  const t = useT();
  const u = prog(t, at - 0.35, at + 0.35, EASE_IO);
  if (u >= 1) return null;
  const x = mix(from, -310, u);
  const y = mix(-120, landY, u) - Math.sin(u * Math.PI) * 220;
  return (
    <At x={x} y={y} style={{ transform: `translate(-50%,-50%) rotate(${(1 - u) * (from < 0 ? -18 : 18)}deg) scale(${mix(1.5, 0.5, u)})`, opacity: prog(t, at - 0.4, at - 0.25) }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, filter: "drop-shadow(0 20px 40px rgba(0,0,0,0.6))" }}>
        <IconFolder size={150} color={C.light} stroke={1.2} />
        <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, color: C.text }}>{label}</div>
      </div>
    </At>
  );
};

export const Folders: React.FC = () => {
  const t = useT();
  const s = scene("folders");
  const rows = [
    { at: EV.folderMovies!, path: "/Users/you/Movies", y: -10 },
    { at: EV.folderSeries!, path: "/Users/you/Series", y: 92 },
  ];
  const count = Math.round(mix(0, 128, prog(t, EV.folderMovies! + 0.4, s.end - 0.3, (x) => 1 - Math.pow(1 - x, 2))));
  return (
    <Shot from={s.start} to={s.end}>
      <AbsoluteFill style={{ perspective: 2000 }}>
        <At y={-380} style={{ opacity: prog(t, s.start, s.start + 0.5) }}>
          <Eyebrow>Step 2 · Your folders</Eyebrow>
        </At>
        <At y={40} style={{ transform: `translate(-50%,-50%) rotateX(${mix(14, 6, prog(t, s.start, s.end))}deg)` }}>
          <Glass style={{ width: 1080, padding: "44px 52px 40px", fontFamily: SANS }}>
            <div style={{ fontSize: 40, fontWeight: 750, color: C.text }}>Media Folders</div>
            <div style={{ fontSize: 23, color: C.muted, marginTop: 10, paddingBottom: 22, borderBottom: `1px solid ${C.line}` }}>
              Folders whose Movies and Series make up the Library.
            </div>
            {rows.map((r) => {
              const p = prog(t, r.at + 0.3, r.at + 0.6);
              const glow = Math.max(0, 1 - Math.abs(t - (r.at + 0.45)) * 2.2);
              return (
                <div
                  key={r.path}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    height: 102,
                    gap: 22,
                    borderBottom: `1px solid ${C.line}`,
                    opacity: p,
                    transform: `translateY(${(1 - p) * 16}px)`,
                    background: `rgba(232,163,61,${glow * 0.12})`,
                    margin: "0 -20px",
                    padding: "0 20px",
                    borderRadius: 12,
                  }}
                >
                  <IconFolder size={46} color={C.light} stroke={1.6} />
                  <div style={{ flex: 1, fontFamily: MONO, fontSize: 30, color: C.text }}>{r.path}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, color: C.ok, fontSize: 24, fontWeight: 650, opacity: prog(t, r.at + 0.5, r.at + 0.8) }}>
                    <IconCheck size={26} color={C.ok} stroke={2.6} /> Added
                  </div>
                </div>
              );
            })}
            <div style={{ marginTop: 26, display: "flex", alignItems: "center", gap: 16, fontSize: 26, color: C.muted, opacity: prog(t, EV.folderMovies! + 0.4, EV.folderMovies! + 0.7) }}>
              <span style={{ width: 12, height: 12, borderRadius: 12, background: C.accent, boxShadow: `0 0 16px ${C.accent}` }} />
              Library: <span style={{ color: C.text, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{count}</span> videos found
            </div>
          </Glass>
        </At>
        <FlyingFolder at={EV.folderMovies!} from={-900} label="Movies" landY={-10} />
        <FlyingFolder at={EV.folderSeries!} from={900} label="Series" landY={92} />
      </AbsoluteFill>
    </Shot>
  );
};

// ---------------------------------------------------------------------------
// Messy names → real titles
// ---------------------------------------------------------------------------

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const scramble = (target: string, p: number, seed: number) =>
  target
    .split("")
    .map((ch, i) => (ch === " " || i / target.length < p ? ch : GLYPHS[Math.floor(rand(seed + i * 7 + Math.floor(p * 30)) * GLYPHS.length)]))
    .join("");

const MessyName: React.FC<{ tokens: { t: string; junk: boolean }[]; flagAt: number; morphAt: number; size: number }> = ({ tokens, flagAt, morphAt, size }) => {
  const t = useT();
  return (
    <div style={{ fontFamily: MONO, fontSize: size, whiteSpace: "nowrap", display: "flex" }}>
      {tokens.map((tok, i) => {
        const flagged = tok.junk ? prog(t, flagAt + i * 0.04, flagAt + i * 0.04 + 0.25) : 0;
        const fly = tok.junk ? prog(t, morphAt + i * 0.035, morphAt + i * 0.035 + 0.5, EASE) : 0;
        const dir = rand(i + 5) > 0.5 ? 1 : -1;
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              color: tok.junk ? `rgba(255,${mix(200, 110, flagged)},${mix(200, 110, flagged)},1)` : C.text,
              textDecoration: flagged > 0.5 ? "line-through" : undefined,
              textDecorationColor: "rgba(255,93,93,0.8)",
              opacity: 1 - fly,
              transform: `translate(${fly * 40}px, ${fly * dir * 90}px) rotate(${fly * dir * 20}deg)`,
              filter: fly ? `blur(${fly * 8}px)` : undefined,
            }}
          >
            {tok.t}
          </span>
        );
      })}
    </div>
  );
};

export const Names: React.FC = () => {
  const t = useT();
  const s = scene("names");
  const s3 = spokenWords("s3");
  const noProblem = s3.find((w) => w.w.startsWith("No"))!.start;
  const morph = EV.nameMorph!;
  const each = s3.find((w) => w.w.startsWith("each"))!.start;
  const typeIn = prog(t, s.start + 0.1, s.start + 0.7);

  const main = [
    { t: "sintel", junk: false },
    { t: ".2010", junk: false },
    { t: ".1080p", junk: true },
    { t: ".BluRay", junk: true },
    { t: ".x264", junk: true },
    { t: "-GRP", junk: true },
    { t: ".mkv", junk: true },
  ];
  const second = [
    { t: "Pioneer.One", junk: false },
    { t: ".S01E02", junk: false },
    { t: ".HDTV", junk: true },
    { t: ".XviD", junk: true },
    { t: ".avi", junk: true },
  ];
  const resolve = prog(t, morph + 0.15, morph + 0.75);
  const resolve2 = prog(t, each + 0.05, each + 0.6);
  const flip = spr(t, morph + 0.2, { damping: 16 });
  const flip2 = spr(t, each, { damping: 16 });

  return (
    <Shot from={s.start} to={s.end}>
      <AbsoluteFill style={{ perspective: 1800 }}>
        <At y={-400} style={{ opacity: prog(t, s.start, s.start + 0.5) }}>
          <Eyebrow>Messy file names welcome</Eyebrow>
        </At>

        {/* Main file → movie */}
        <At y={-90} style={{ opacity: typeIn }}>
          <div style={{ position: "relative", width: 1500, height: 360 }}>
            <div style={{ position: "absolute", left: 0, right: 0, top: 150, display: "flex", justifyContent: "center", opacity: 1 - resolve }}>
              <MessyName tokens={main} flagAt={noProblem} morphAt={morph} size={64} />
            </div>
            <div
              style={{
                position: "absolute",
                left: 210,
                top: 0,
                transform: `rotateY(${(1 - flip) * 90}deg)`,
                opacity: flip > 0.02 ? 1 : 0,
                boxShadow: "0 40px 90px rgba(0,0,0,0.6)",
                borderRadius: 18,
              }}
            >
              <Crop {...POSTER.sintel} width={240} radius={18} />
            </div>
            <div style={{ position: "absolute", left: 520, top: 80, opacity: resolve, fontFamily: SANS }}>
              <div style={{ fontSize: 120, fontWeight: 800, color: C.text, letterSpacing: "-0.03em", lineHeight: 1 }}>
                {scramble("Sintel", resolve, 3)} <span style={{ color: C.muted, fontWeight: 600 }}>({scramble("2010", resolve, 9)})</span>
              </div>
              <div style={{ fontSize: 34, color: C.muted, marginTop: 22, display: "flex", gap: 22, alignItems: "center" }}>
                <span style={{ ...gradText, fontWeight: 750 }}>MOVIE</span> · 2010 · 15 min · Animation
              </div>
            </div>
          </div>
        </At>

        {/* Second file → episode */}
        <At y={260} style={{ opacity: prog(t, noProblem - 0.2, noProblem + 0.3) }}>
          <Glass style={{ width: 1300, height: 160, position: "relative", overflow: "hidden" }} blur={false}>
            <div style={{ position: "absolute", left: 0, right: 0, top: 54, display: "flex", justifyContent: "center", opacity: 1 - resolve2 }}>
              <MessyName tokens={second} flagAt={noProblem + 0.25} morphAt={each - 0.2} size={42} />
            </div>
            <div style={{ position: "absolute", left: 26, top: 22, display: "flex", alignItems: "center", gap: 30, opacity: resolve2 }}>
              <div style={{ transform: `rotateY(${(1 - flip2) * 90}deg)` }}>
                <Crop {...THUMB_EP2} width={240} sh={135} radius={12} />
              </div>
              <div style={{ fontFamily: SANS }}>
                <div style={{ fontSize: 22, letterSpacing: "0.14em", color: C.accent, fontWeight: 700 }}>SERIES · SEASON 1 · EPISODE 2</div>
                <div style={{ fontSize: 46, fontWeight: 750, color: C.text, marginTop: 6 }}>
                  {scramble("Pioneer One", resolve2, 21)} <span style={{ color: C.muted, fontWeight: 600 }}>· {scramble("The Man From Mars", resolve2, 40)}</span>
                </div>
              </div>
            </div>
          </Glass>
        </At>
      </AbsoluteFill>
    </Shot>
  );
};

export { cue, EASE };
