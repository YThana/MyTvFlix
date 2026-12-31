// The Web App's player: its part of the page, its style and its script (see web-app-page.ts for the
// rest, and for the rule: no backticks or template literals inside). It has its own controls, made
// for fingers, and draws the subtitles itself. The browser's own player only takes over where a page
// can't draw: full screen on an iPhone, picture in picture, and AirPlay.

const icon = (path: string, extra = "") => `<svg aria-hidden="true" viewBox="0 0 24 24"${extra}>${path}</svg>`;
const CIRCLE_BACK = '<path d="M12 5a8 8 0 1 1-7.4 5"/><path d="M12.5 1.8 9 5l3.5 3.2"/>';
const CIRCLE_FORWARD = '<path d="M12 5a8 8 0 1 0 7.4 5"/><path d="M11.5 1.8 15 5l-3.5 3.2"/>';
const TEN = '<text x="12" y="16.2" text-anchor="middle">10</text>';

export const PLAYER = `<section id="player" class="controls" aria-label="Player" hidden>
  <video id="video" playsinline preload="auto"></video>
  <div id="touch"></div>
  <div class="shade"></div>
  <div id="subtitles" aria-live="off"></div>
  <div class="jump back" aria-hidden="true"><span></span></div>
  <div class="jump forward" aria-hidden="true"><span></span></div>
  <p id="fast" hidden>2× speed</p>
  <div class="top ui">
    <button type="button" id="player-back" aria-label="Back">${icon('<path d="M15 5l-7 7 7 7"/>')}</button>
    <div class="playing"><b id="player-title"></b><span id="player-detail"></span></div>
    <button type="button" id="airplay" aria-label="AirPlay" hidden>${icon('<path d="M6 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-1"/><path d="M12 14l5 6H7z"/>')}</button>
    <button type="button" id="pip" aria-label="Picture in picture" hidden>${icon('<rect x="3" y="4" width="18" height="15" rx="2"/><rect x="12" y="11" width="7" height="5.5" rx="1" fill="currentColor" stroke="none"/>')}</button>
    <button type="button" id="fill" aria-label="Fill the screen" aria-pressed="false">${icon('<path d="M3 5v14M21 5v14M6.5 12h11M9.5 9l-3 3 3 3M14.5 9l3 3-3 3"/>')}</button>
  </div>
  <div class="middle ui">
    <button type="button" id="ten-back" aria-label="Back 10 seconds">${icon(CIRCLE_BACK + TEN)}</button>
    <button type="button" id="play" aria-label="Play">${icon('<path d="M7 4.5v15l12.5-7.5z"/>', ' class="is-play"')}${icon('<path d="M7 4.5h3.6v15H7zM13.4 4.5H17v15h-3.6z"/>', ' class="is-pause"')}</button>
    <button type="button" id="ten-forward" aria-label="Forward 10 seconds">${icon(CIRCLE_FORWARD + TEN)}</button>
  </div>
  <div id="waiting" role="status" aria-label="Loading"></div>
  <div class="bottom ui">
    <div class="time"><span id="now">0:00</span>
      <div id="line" role="slider" tabindex="0" aria-label="Time" aria-valuemin="0"><i class="loaded"></i><i class="played"></i><i class="knob"></i>
        <div id="preview" hidden><img alt=""><span></span></div>
      </div>
      <span id="left">0:00</span></div>
    <div class="more">
      <button type="button" id="open-text">${icon('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 14.5h4M13.5 14.5H17M7 11h2.5M12 11h5"/>')}<span>Subtitles &amp; audio</span></button>
      <button type="button" id="open-speed">${icon('<path d="M4.5 18a9 9 0 1 1 15 0"/><path d="M12 14l4-5"/>')}<span id="speed-now">Speed</span></button>
      <button type="button" id="open-episodes" hidden>${icon('<path d="M4 6h16M4 12h16M4 18h10"/>')}<span>Episodes</span></button>
      <button type="button" id="next-episode" hidden>${icon('<path d="M5 5v14l10-7z"/><path d="M19 5v14"/>')}<span>Next episode</span></button>
      <button type="button" id="full" aria-label="Full screen" hidden>${icon('<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>')}</button>
    </div>
  </div>
  <div class="offers"><button type="button" id="skip" hidden></button><button type="button" id="stay" hidden>Watch credits</button><button type="button" id="next" class="main" hidden>Next episode</button></div>
  <div id="player-message" role="alert" hidden></div>
  <div id="sheet" hidden><div class="panel" role="dialog" aria-modal="true" tabindex="-1"></div></div>
</section>`;

export const PLAYER_STYLE = `
#player { position: fixed; z-index: 10; inset: 0; background: #000; overflow: hidden; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none;
  --l: max(1.1rem, env(safe-area-inset-left)); --r: max(1.1rem, env(safe-area-inset-right)); --t: max(.6rem, env(safe-area-inset-top)); --b: max(.7rem, env(safe-area-inset-bottom)); }
#player video, #touch, .shade { position: absolute; inset: 0; width: 100%; height: 100%; }
#player video { object-fit: contain; background: #000; } #player.fill video { object-fit: cover; }
#player button { border: 0; background: none; cursor: pointer; padding: 0; touch-action: manipulation; }
#player:not(.controls) { cursor: none; }
.shade { pointer-events: none; background: linear-gradient(#000b, #0000 24%, #0000 60%, #000c), #0003; }
.ui, .shade { transition: opacity .2s ease-out; }
#player:not(.controls) :is(.ui, .shade) { opacity: 0; } #player:not(.controls) .ui, #player:not(.controls) .ui * { pointer-events: none; }
.scrubbing :is(.top, .middle, .more, #subtitles) { opacity: 0; }

.top { position: absolute; inset: 0 0 auto; display: flex; align-items: center; gap: .2rem; padding: var(--t) calc(var(--r) - .6rem) 0 calc(var(--l) - .7rem); }
.top button { width: 2.9rem; height: 2.9rem; display: grid; place-items: center; border-radius: 50%; } .top button[aria-pressed=true] { color: var(--accent); }
.top svg { width: 1.6rem; height: 1.6rem; }
.playing { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; text-shadow: 0 1px 4px #000a; }
.playing > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .playing b { font-size: 1.05rem; } .playing span { color: var(--soft); font-size: .85rem; }

.middle { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; align-items: center; gap: clamp(1.6rem, 8vw, 5.5rem); }
.middle button { width: 4rem; height: 4rem; display: grid; place-items: center; border-radius: 50%; transition: transform .12s ease-out, background .12s; } .middle button:active { transform: scale(.9); background: #fff2; }
.middle svg { width: 2.7rem; height: 2.7rem; stroke-width: 1.5; filter: drop-shadow(0 1px 5px #0008); } .middle text { font: 700 6.6px system-ui; fill: currentColor; stroke: none; }
#play { width: 5.2rem; height: 5.2rem; } #play svg { width: 3.6rem; height: 3.6rem; fill: currentColor; stroke-linejoin: round; stroke-width: 1; }
#player.on .is-play, #player:not(.on) .is-pause { display: none; }
#player.busy #play { visibility: hidden; }
#waiting { position: absolute; left: 50%; top: 50%; width: 3.6rem; height: 3.6rem; margin: -1.8rem; border-radius: 50%; border: 3px solid #ffffff33; border-top-color: var(--accent); opacity: 0; pointer-events: none; }
#player.busy #waiting { opacity: 1; animation: turn .8s linear infinite; transition: opacity .2s .15s; } @keyframes turn { to { transform: rotate(1turn); } }

.bottom { position: absolute; inset: auto 0 0; padding: 0 var(--r) var(--b) var(--l); }
.time { display: flex; align-items: center; gap: .9rem; font-size: .85rem; font-variant-numeric: tabular-nums; text-shadow: 0 1px 3px #000a; } .time > span { min-width: 2.9rem; } #left { text-align: right; }
#line { position: relative; flex: 1; height: 2.75rem; cursor: pointer; touch-action: none; outline-offset: -6px; border-radius: 8px; }
#line::before, #line i { content: ""; position: absolute; left: 0; top: 50%; height: 4px; margin-top: -2px; border-radius: 4px; transition: height .12s, margin .12s; }
#line::before { right: 0; background: #ffffff40; } #line .loaded { background: #ffffff59; } #line .played { background: var(--accent); }
#line .knob { width: 15px; height: 15px; margin: -7.5px; border-radius: 50%; background: var(--accent); box-shadow: 0 1px 6px #0008; transition: transform .12s; }
.scrubbing #line::before, .scrubbing #line i:not(.knob) { height: 8px; margin-top: -4px; } .scrubbing #line .knob { transform: scale(1.5); }
#preview { position: absolute; bottom: 2.7rem; width: clamp(8.5rem, 24vw, 14rem); transform: translateX(-50%); pointer-events: none; text-align: center; }
#preview img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: contain; background: #000; border: 2px solid #fff; border-radius: 10px; margin-bottom: .4rem; } #preview img:not([src]) { display: none; } #preview span { font-size: 1.1rem; font-weight: 700; }
.more { display: flex; gap: .3rem; margin: 0 -.7rem; }
.more button { display: flex; align-items: center; gap: .5rem; min-height: 2.75rem; padding: 0 .7rem !important; border-radius: 10px; font-size: .92rem; font-weight: 500; white-space: nowrap; } .more button:active { background: #fff2; }
#full { margin-left: auto; }

.jump { position: absolute; top: 0; bottom: 0; width: 38%; display: grid; place-items: center; opacity: 0; pointer-events: none; font-weight: 700; font-size: 1.1rem; background: #ffffff1c; }
.jump.back { left: 0; border-radius: 0 50% 50% 0; } .jump.forward { right: 0; border-radius: 50% 0 0 50%; } .jump.go { animation: jump .6s ease-out; } @keyframes jump { 0%, 50% { opacity: 1; } 100% { opacity: 0; } }
#fast { position: absolute; top: calc(var(--t) + 1rem); left: 50%; transform: translateX(-50%); padding: .3rem .9rem; border-radius: 99px; background: #000a; font-size: .9rem; font-weight: 600; pointer-events: none; }

/* Subtitles: --line is the size of the letters, --up how far the lowest line is from the bottom. */
#subtitles { position: absolute; left: 50%; bottom: var(--up, 5%); transform: translateX(-50%); width: min(92%, 58rem); pointer-events: none; text-align: center; display: grid; justify-items: center; gap: .15em; transition: bottom .2s ease-out;
  font: 600 calc(var(--line, 22px) * var(--scale, 1))/1.32 -apple-system, "SF Pro Display", system-ui, "Segoe UI", Roboto, "Noto Sans", sans-serif; letter-spacing: .005em; color: var(--ink, #fff); }
#subtitles p { white-space: pre-line; text-wrap: balance; padding: .02em .4em;
  text-shadow: 0 0 .09em #000, 0 0 .09em #000, 0 .05em .12em #000, 0 .08em .35em #000c, 0 0 .7em #0009; }
#subtitles.box p { background: #000000b8; border-radius: .25em; padding: .1em .55em .14em; text-shadow: none; } #subtitles i { font-style: italic; }
#video::cue { background: #0000; color: #fff; font-family: -apple-system, system-ui, sans-serif; text-shadow: 0 0 4px #000, 0 0 4px #000, 0 2px 6px #000; }

.offers { position: absolute; right: var(--r); bottom: calc(var(--b) + 1.6rem); display: flex; gap: .6rem; transition: bottom .2s ease-out; } .controls .offers { bottom: calc(var(--b) + 6.6rem); }
.offers button { position: relative; overflow: hidden; min-height: 3rem; padding: 0 1.4rem !important; border-radius: 12px; background: #1e2430f2 !important; border: 1px solid #ffffff3d !important; font-weight: 600; }
.offers .main { background: #f5f6f8 !important; color: #111; } .offers .main.counting::before { content: ""; position: absolute; inset: 0; background: var(--accent); transform-origin: left; transform: scaleX(var(--part, 0)); transition: transform .3s linear; z-index: -1; } .offers .main.counting { z-index: 0; }
#player-message { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(90%, 28rem); padding: 1.2rem; border-radius: 16px; background: #141821f5; text-align: center; } #player-message .actions { justify-content: center; margin-top: 1rem; }
#player-message .button { padding: 0 1.5rem; border: 1px solid var(--line); background: var(--raised); }

#sheet { position: absolute; inset: 0; z-index: 2; background: #0006; }
#sheet .panel { position: absolute; inset: 0 0 0 auto; width: min(26rem, 88vw); overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; outline: none; background: #12161e; padding: calc(var(--t) + .8rem) var(--r) calc(var(--b) + 1rem) 1.3rem; animation: from-right .22s cubic-bezier(.2, .8, .2, 1); } @keyframes from-right { from { transform: translateX(3rem); opacity: 0; } }
#sheet h2 { font-size: .82rem; text-transform: none; color: var(--muted); font-weight: 600; margin: 1.3rem 0 .3rem; } #sheet h2:first-of-type { margin-top: 0; }
#sheet .choice { display: flex; align-items: center; gap: .7rem; width: 100%; min-height: 2.9rem; text-align: left; font-size: 1.02rem; border-radius: 8px; } #sheet .choice::before { content: ""; width: 1.2rem; text-align: center; color: var(--accent); font-weight: 700; flex: none; } #sheet .choice[aria-checked=true]::before { content: "\\2713"; } #sheet .choice[aria-checked=true] { font-weight: 600; }
#sheet .set { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 3.2rem; } #sheet .set > span:first-child { color: var(--soft); }
#sheet .few { display: flex; padding: 3px; border-radius: 10px; background: #ffffff14; } #sheet .few button { min-width: 2.75rem; min-height: 2.5rem; padding: 0 .75rem; border-radius: 8px; font-size: .92rem; } #sheet .few button[aria-checked=true] { background: #ffffff2e; font-weight: 600; } #sheet .few output { min-width: 4.4rem; display: grid; place-items: center; font-size: .92rem; font-variant-numeric: tabular-nums; }
#sheet .episode { grid-template-columns: 7.5rem 1fr; gap: .8rem; width: 100%; text-align: left; padding: .6rem 0; } #sheet .episode[aria-current] b { color: var(--accent); }
#sheet .close { position: sticky; top: 0; float: right; width: 2.75rem; height: 2.75rem; display: grid; place-items: center; border-radius: 50%; background: #1e2430; z-index: 1; margin: -.6rem 0 0 .6rem; }

@media (max-width: 700px) and (orientation: portrait) {
  .more button span { display: none; } .more { justify-content: space-between; } .more button { padding: 0 1rem !important; } #full { margin-left: 0; } .more svg { width: 1.6rem; height: 1.6rem; }
  #sheet .panel { inset: auto 0 0; width: auto; max-height: 72vh; border-radius: 20px 20px 0 0; padding: 1.2rem 1.2rem calc(var(--b) + 1rem); animation-name: from-below; } @keyframes from-below { from { transform: translateY(4rem); opacity: 0; } }
}
@media (max-height: 430px) { .middle { gap: 4rem; top: 46%; } .bottom { padding-bottom: max(.2rem, calc(env(safe-area-inset-bottom) - .5rem)); } #line { height: 2.2rem; } .controls .offers { bottom: 5.6rem; } }
@media (prefers-reduced-motion: reduce) { #player *, #player { transition: none !important; } #sheet .panel, .jump.go { animation-duration: .01s; } }
`;

export const PLAYER_SCRIPT = String.raw`"use strict";
// Loaded after app.js, whose el(), call(), clock(), code() and showPairing() it uses.
const player = $("player");
const video = $("video");
const HEVC = video.canPlayType('video/mp4; codecs="hvc1.1.6.L123.B0"') !== "";
const HLS = video.canPlayType("application/vnd.apple.mpegurl") !== "";
const TOUCH = matchMedia("(pointer: coarse)");

/** What is playing: { kind, id, version, title, detail, seriesId, season, audio, next, start, started, playlistUrl, offsetMs }. */
let playing = null;
let reported = 0;
/** Where a drag along the line, or taps, are going; null when nothing is being sought. */
let target = null;

const keep = {
  get: (name, otherwise) => { try { return localStorage.getItem(name) ?? otherwise; } catch (error) { return otherwise; } },
  set: (name, value) => { try { localStorage.setItem(name, value); } catch (error) { /* private browsing */ } },
};

// Safari lets a video start with sound only from a tap: this tap is used now, before the Server has answered.
document.addEventListener("click", (event) => {
  if (event.target.closest('a[href^="#/play/"]') && !playing) video.load();
}, true);

// ---- Opening and closing ----

/** Opens the player at its address: #/play/movie/<id> or #/play/episode/<series>/<season>/<id>. */
async function openFromAddress([kind, ...ids], mine) {
  player.hidden = false;
  document.body.style.overflow = "hidden";
  $("player-title").textContent = $("player-detail").textContent = "";
  say(null);
  busy(true);
  showControls();
  try {
    let item;
    if (kind === "movie") {
      const movie = await call("/v1/titles/" + encodeURIComponent(ids[0]));
      item = { kind: "titles", id: movie.id, version: (movie.versions || [])[0], title: movie.title, detail: movie.year ? String(movie.year) : "", progress: movie.progress, picture: movie.posterUrl };
    } else {
      const season = await call("/v1/titles/" + encodeURIComponent(ids[0]) + "/seasons/" + encodeURIComponent(ids[1]));
      const episode = season.episodes.find((one) => one.id === ids[2]);
      item = episode && { kind: "episodes", id: episode.id, version: episode.versions[0], title: season.seriesTitle, progress: episode.progress, picture: season.posterUrl || episode.thumbnailUrl,
        detail: code(episode) + (episode.name ? "  " + episode.name : ""), seriesId: ids[0], season };
    }
    if (mine !== visit) return;
    if (!item || !item.version) throw new Error("This video is no longer in the Library.");
    const start = /[?]start=0$/.test(location.hash) || !item.progress ? 0 : item.progress.positionSeconds;
    $("player-title").textContent = item.title;
    $("player-detail").textContent = item.detail;
    playing = { ...item, audio: 0, next: null, stay: false, countFrom: null };
    $("open-episodes").hidden = !item.season;
    $("next-episode").hidden = true;
    tellSystem();
    await play(start);
    if (kind === "episode") {
      const { next } = await call("/v1/episodes/" + item.id + "/next");
      if (!playing || playing.id !== item.id) return;
      playing.next = next;
      $("next-episode").hidden = !next;
      onSystem("nexttrack", next ? playNext : null);
    }
  } catch (error) {
    if (mine !== visit) return;
    if (error instanceof NotApproved) return showPairing();
    busy(false);
    say(error.message);
  }
}

/** Plays from [start] seconds: at first, with other audio, or again after the Server was lost. */
async function play(start) {
  if (!HLS) throw new Error("This browser can't play videos from MyTvFlix. On an iPad or iPhone use Safari; on Android, Chrome.");
  const item = playing;
  item.started = false;
  item.start = reported = start;
  target = null;
  busy(true);
  paintTime();
  const playback = await call("/web/play", "POST", { versionId: item.version.id, audio: item.audio, startSeconds: start, hevc: HEVC });
  if (playing !== item) return;
  item.playlistUrl = playback.playlistUrl;
  item.offsetMs = item.offsetMs ?? item.version.subtitleOffsetMs;
  item.subtitles = playback.subtitles;
  video.replaceChildren(...playback.subtitles.map((subtitle) => el("track", {
    kind: "subtitles", src: subtitle.url + "?offset=" + item.offsetMs, label: nameOfSubtitle(subtitle), srclang: languageCode(subtitle.language) || "und",
  })));
  for (const track of video.textTracks) track.oncuechange = drawSubtitles;
  chooseSubtitle([...video.textTracks].findIndex((track) => track.label === keep.get("subtitles", null)), true);
  video.src = playback.playlistUrl;
  await video.play().catch((error) => { if (error.name === "NotAllowedError") { busy(false); showControls(); } });
  video.playbackRate = Number(speed);
}

function closePlayer() {
  if (player.hidden) return;
  report(true);
  playing = null;
  closeSheet();
  video.pause();
  video.replaceChildren();
  video.removeAttribute("src");
  video.load();
  $("subtitles").replaceChildren();
  if (fullElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  player.hidden = true;
  document.body.style.overflow = "";
  hideOffers();
  if (navigator.mediaSession) navigator.mediaSession.metadata = null;
}

let cameFromPage = false;
addEventListener("hashchange", (event) => {
  if (location.hash.startsWith("#/play/") && !event.oldURL.includes("#/play/")) cameFromPage = true;
  show();
});
$("player-back").onclick = leave;
function leave() {
  if (cameFromPage) history.back();
  else location.replace("#/");
  cameFromPage = false;
}

// ---- What the video does ----

const length = () => (playing && playing.version.durationSeconds) || (Number.isFinite(video.duration) ? video.duration : 0);
const position = () => target ?? (playing && !playing.started ? playing.start : video.currentTime);

function busy(on) { player.classList.toggle("busy", on); }

video.addEventListener("loadedmetadata", () => {
  // The playlist says where to start; for a browser that doesn't listen to that:
  if (playing && playing.start > 0 && Math.abs(video.currentTime - playing.start) > 15) video.currentTime = playing.start;
  layOut();
});
video.addEventListener("resize", layOut);
video.addEventListener("play", () => { player.classList.add("on"); $("play").ariaLabel = "Pause"; showControls(); });
video.addEventListener("playing", () => {
  if (!playing) return;
  playing.started = true;
  busy(false);
  say(null);
});
video.addEventListener("waiting", () => busy(true));
video.addEventListener("seeking", () => { busy(true); drawSubtitles(); });
video.addEventListener("seeked", () => { busy(false); if (!scrubbing) target = null; paintTime(); drawSubtitles(); });
video.addEventListener("canplay", () => busy(false));
video.addEventListener("progress", paintTime);
video.addEventListener("timeupdate", () => {
  paintTime();
  if (!playing || !playing.started) return;
  showOffers();
  if (Math.abs(video.currentTime - reported) >= 10) report();
});
video.addEventListener("pause", () => { player.classList.remove("on"); $("play").ariaLabel = "Play"; report(); showControls(); });
video.addEventListener("ended", () => { report(); playNext(); });
video.addEventListener("error", async () => {
  if (!playing || !video.getAttribute("src")) return;
  const item = playing;
  const at = item.started ? video.currentTime : item.start;
  const failing = item.retriedAt && Date.now() - item.retriedAt < 30000;
  item.retriedAt = Date.now();
  try {
    // Once by itself: the Server may have been started again since.
    if (failing) throw new Error("This video stopped playing.");
    await play(at);
  } catch (error) {
    if (playing !== item) return;
    if (error instanceof NotApproved) return showPairing();
    busy(false);
    say(error.message, () => { item.retriedAt = 0; say(null); play(at).catch((again) => { busy(false); say(again.message); }); });
  }
});
addEventListener("pagehide", () => report(true));
document.addEventListener("visibilitychange", () => { if (document.hidden) report(true); });

/** Tells the Server how far playback is, for Continue Watching here and on the TV. */
function report(leaving) {
  if (!playing || !playing.started || !(video.currentTime > 0)) return;
  reported = video.currentTime;
  call("/v1/" + playing.kind + "/" + playing.id + "/progress", "PUT", { positionSeconds: reported, durationSeconds: length() || undefined }, leaving)
    .catch((error) => { if (error instanceof NotApproved && !leaving) showPairing(); });
}

function togglePlay() {
  if (video.paused) video.play().catch(() => {});
  else video.pause();
}
function goTo(seconds) {
  if (!playing) return;
  target = Math.min(Math.max(0, seconds), Math.max(0, length() - 1));
  video.currentTime = target;
  playing.countFrom = null;
  paintTime();
  drawSubtitles(); // takes the line from before the jump away at once
}
$("play").onclick = togglePlay;
$("ten-back").onclick = () => { goTo(position() - 10); showControls(); };
$("ten-forward").onclick = () => { goTo(position() + 10); showControls(); };

/** A message over the video, with Try again when there is something to try, and always a way out. */
function say(text, tryAgain) {
  const message = $("player-message");
  message.hidden = !text;
  message.replaceChildren(text || "");
  if (text) message.append(el("div", { className: "actions" }, tryAgain && el("button", { className: "button", onclick: tryAgain }, "Try again"), el("button", { className: "button", onclick: leave }, "Back")));
}

// ---- Controls: shown by a tap, gone after a while ----

let hideTimer = null;
function showControls() {
  player.classList.add("controls");
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideControls, 3500);
  layOut();
}
function hideControls() {
  clearTimeout(hideTimer);
  if (video.paused || scrubbing || !$("sheet").hidden || !playing) return;
  player.classList.remove("controls");
  layOut();
}
for (const part of player.querySelectorAll(".ui")) part.addEventListener("pointerdown", showControls);
player.addEventListener("pointermove", (event) => { if (event.pointerType === "mouse" && $("sheet").hidden) showControls(); });

// Tap: controls. Two taps at a side: 10 seconds that way, and 10 more with every tap after. Two in
// the middle: fill the screen. Hold: twice the speed. With a mouse: click to pause, twice for full screen.
const touch = $("touch");
let lastTap = { at: 0, side: "" };
let jumped = 0;
let holdTimer = null;
let holding = false;
touch.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" || video.paused) return;
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => { holding = true; video.playbackRate = 2; $("fast").hidden = false; player.classList.remove("controls"); layOut(); }, 450);
});
function letGo() {
  clearTimeout(holdTimer);
  if (!holding) return false;
  holding = false;
  video.playbackRate = Number(speed);
  $("fast").hidden = true;
  return true;
}
touch.addEventListener("pointercancel", () => { letGo(); });
touch.addEventListener("contextmenu", (event) => event.preventDefault());
touch.addEventListener("pointerup", (event) => {
  if (letGo()) return;
  const part = event.clientX / innerWidth;
  const side = part < 0.36 ? "back" : part > 0.64 ? "forward" : "middle";
  const again = event.timeStamp - lastTap.at < 320 && lastTap.side === side;
  lastTap = { at: event.timeStamp, side };
  if (event.pointerType === "mouse") return again ? full() : togglePlay();
  if (!again) {
    jumped = 0;
    if (player.classList.contains("controls")) hideControls();
    else showControls();
    return;
  }
  if (side === "middle") return fill();
  jumped += 10;
  goTo(position() + (side === "back" ? -10 : 10));
  const mark = player.querySelector(".jump." + side);
  mark.firstElementChild.textContent = (side === "back" ? "\u2212" : "+") + jumped + " s";
  mark.classList.remove("go");
  void mark.offsetWidth; // starts the animation again
  mark.classList.add("go");
  player.classList.remove("controls");
  layOut();
});

addEventListener("keydown", (event) => {
  if (player.hidden || event.metaKey || event.ctrlKey || event.altKey) return;
  if (!$("sheet").hidden) { if (event.key === "Escape") closeSheet(); return; }
  const onButton = event.target.closest && event.target.closest("button");
  const keys = {
    " ": () => (onButton ? null : togglePlay()), k: togglePlay, ArrowLeft: () => goTo(position() - 10), ArrowRight: () => goTo(position() + 10), j: () => goTo(position() - 10), l: () => goTo(position() + 10),
    f: full, m: () => { video.muted = !video.muted; }, c: openText, Escape: leave, n: () => playing && playing.next && playNext(),
  };
  const does = keys[event.key];
  if (!does || (onButton && event.key === " ")) return;
  event.preventDefault();
  does();
  showControls();
});

// ---- The line: where it is, and dragging along it ----

const line = $("line");
let scrubbing = false;

function paintTime() {
  const [at, all] = [position(), length()];
  const part = all ? Math.min(100, (100 * at) / all) : 0;
  line.querySelector(".played").style.width = part + "%";
  line.querySelector(".knob").style.left = part + "%";
  let loaded = 0;
  for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= at + 1 && video.buffered.end(i) > at) loaded = video.buffered.end(i);
  line.querySelector(".loaded").style.width = (all ? Math.min(100, (100 * loaded) / all) : 0) + "%";
  $("now").textContent = clock(at);
  $("left").textContent = "\u2212" + clock(Math.max(0, all - at));
  line.ariaValueMax = String(Math.round(all));
  line.ariaValueNow = String(Math.round(at));
  line.ariaValueText = clock(at) + " of " + clock(all);
}

function scrubTo(event) {
  const box = line.getBoundingClientRect();
  target = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * Math.max(0, length() - 1);
  paintTime();
  const preview = $("preview");
  preview.hidden = false;
  const half = preview.offsetWidth / 2;
  preview.style.left = Math.min(box.width - half + 40, Math.max(half - 40, event.clientX - box.left)) + "px";
  preview.querySelector("span").textContent = clock(target);
  showPreview(target);
}
line.addEventListener("pointerdown", (event) => {
  if (!playing || !length()) return;
  line.setPointerCapture(event.pointerId);
  scrubbing = true;
  player.classList.add("scrubbing");
  scrubTo(event);
});
line.addEventListener("pointermove", (event) => { if (scrubbing) scrubTo(event); });
function endScrub(event) {
  if (!scrubbing) return;
  scrubbing = false;
  player.classList.remove("scrubbing");
  $("preview").hidden = true;
  wantedPicture = null;
  if (event.type === "pointerup") goTo(target);
  else target = null;
  showControls();
}
line.addEventListener("pointerup", endScrub);
line.addEventListener("pointercancel", endScrub);

// Preview pictures, one at a time: while one is being made, only the latest place wanted is remembered.
let wantedPicture = null;
let loadingPicture = false;
async function showPreview(seconds) {
  wantedPicture = playing.playlistUrl.replace("index.m3u8", "pictures/" + Math.round(seconds / 10) * 10 + ".jpg");
  if (loadingPicture) return;
  loadingPicture = true;
  const shown = $("preview").querySelector("img");
  while (wantedPicture && shown.getAttribute("src") !== wantedPicture) {
    const url = wantedPicture;
    const loading = new Image();
    loading.src = url;
    const fine = await loading.decode().then(() => true, () => false);
    if (fine) shown.src = url;
    if (wantedPicture === url) break;
  }
  loadingPicture = false;
}

// ---- Skip intro, and the next Episode ----

const COUNT_SECONDS = 10;

function hideOffers() { $("skip").hidden = $("next").hidden = $("stay").hidden = true; }

/** Skip intro while the Intro plays. Once the Credits start: Next episode, which counts down unless a Post-credits scene follows. */
function showOffers() {
  const { intro, credits, postCreditsScene } = playing.version;
  const at = video.currentTime;
  const inIntro = intro && at >= intro.startSeconds && at < intro.endSeconds - 1;
  const inCredits = credits && at >= credits.startSeconds && at < credits.endSeconds - 1;
  const toScene = inCredits && postCreditsScene;
  $("skip").hidden = !inIntro && !toScene;
  $("skip").textContent = inIntro ? "Skip intro" : "Skip to scene";
  $("skip").onclick = () => { goTo(inIntro ? intro.endSeconds : credits.endSeconds); $("skip").hidden = true; };
  const offered = playing.next && !playing.stay && (credits ? at >= credits.startSeconds : length() - at < 20);
  const counts = offered && credits && !postCreditsScene;
  $("next").hidden = !offered;
  $("stay").hidden = !counts;
  $("next").classList.toggle("counting", !!counts);
  if (!counts) { playing.countFrom = null; return; }
  if (playing.countFrom === null || at < playing.countFrom) playing.countFrom = at;
  $("next").style.setProperty("--part", String(Math.min(1, (at - playing.countFrom) / COUNT_SECONDS)));
  if (at - playing.countFrom >= COUNT_SECONDS) playNext();
}
$("stay").onclick = () => { playing.stay = true; hideOffers(); };

function playNext() {
  if (!playing) return;
  if (!playing.next) return leave();
  report();
  playEpisode(playing.next.seriesId, playing.next);
}
function playEpisode(seriesId, episode) {
  playing = null;
  closeSheet();
  hideOffers();
  video.pause();
  location.replace(episodeAddress(seriesId, episode));
}
$("next").onclick = $("next-episode").onclick = playNext;

// ---- Subtitles ----

const LOOK = { size: { S: 0.8, M: 1, L: 1.28, XL: 1.6 }, color: { White: "#fff", Yellow: "#ffe14d" }, background: { Shadow: "", Box: "box" } };
const look = { size: keep.get("subtitle-size", "M"), color: keep.get("subtitle-color", "White"), background: keep.get("subtitle-background", "Shadow") };

/** The browser draws them itself where this page can't. */
let browserDraws = false;

const chosenSubtitle = () => [...video.textTracks].findIndex((track) => track.mode !== "disabled");

function chooseSubtitle(chosen, only) {
  [...video.textTracks].forEach((track, i) => { track.mode = i !== chosen ? "disabled" : browserDraws ? "showing" : "hidden"; });
  if (!only) keep.set("subtitles", chosen < 0 ? "" : video.textTracks[chosen].label);
  drawSubtitles();
}

function drawSubtitles() {
  const track = video.textTracks[chosenSubtitle()];
  // Just after a jump the browser still counts the line from before it as the one to show.
  const now = (cue) => cue.startTime <= video.currentTime + 0.3 && cue.endTime >= video.currentTime - 0.3;
  const cues = track && !browserDraws && track.activeCues ? [...track.activeCues].filter(now) : [];
  // getCueAsHTML only ever gives the few tags WebVTT has (italics and such), never markup from the file.
  $("subtitles").replaceChildren(...cues.map((cue) => el("p", {}, cue.getCueAsHTML())));
}

/** The letters' size and height above the bottom, by the picture's own place on the screen. */
function layOut() {
  if (player.hidden) return;
  const [w, h] = [player.clientWidth, player.clientHeight];
  const shape = video.videoWidth ? video.videoWidth / video.videoHeight : 16 / 9;
  const filled = player.classList.contains("fill");
  const pictureHeight = filled ? h : Math.min(h, w / shape);
  const pictureWidth = filled ? w : Math.min(w, h * shape);
  const under = (h - pictureHeight) / 2;
  const bar = player.classList.contains("controls") ? player.querySelector(".bottom").offsetHeight + 8 : 0;
  const style = $("subtitles").style;
  style.setProperty("--line", Math.min(46, Math.max(17, Math.min(pictureHeight * 0.056, pictureWidth * 0.036))) + "px");
  style.setProperty("--scale", String(LOOK.size[look.size] || 1));
  style.setProperty("--ink", LOOK.color[look.color] || "#fff");
  style.setProperty("--up", Math.max(bar, under + pictureHeight * 0.05) + "px");
  $("subtitles").className = LOOK.background[look.background] || "";
}
addEventListener("resize", layOut);

/** Shows the subtitles later or earlier, here at once, and for this file from now on (on the TV too). */
let savingTiming = null;
function moveSubtitles(by) {
  const item = playing;
  const to = Math.min(10000, Math.max(-10000, item.offsetMs + by));
  const moved = (to - item.offsetMs) / 1000;
  item.offsetMs = item.version.subtitleOffsetMs = to;
  for (const element of video.querySelectorAll("track")) {
    if (element.readyState === 2 && element.track.cues) {
      const cues = [...element.track.cues];
      for (const cue of moved > 0 ? cues.reverse() : cues) { cue.endTime += moved; cue.startTime = Math.max(0, cue.startTime + moved); }
    } else element.src = element.src.replace(/offset=.*$/, "offset=" + to);
  }
  drawSubtitles();
  clearTimeout(savingTiming);
  savingTiming = setTimeout(() => call("/v1/versions/" + item.version.id + "/subtitle-timing", "PUT", { offsetMs: to }).catch(() => {}), 500);
}

function nameOfSubtitle(subtitle) {
  const name = languageName(subtitle.language) || (subtitle.label && subtitle.label.replace(/[.]srt$/i, "")) || "Subtitles";
  const same = playing.subtitles.filter((other) => other.language === subtitle.language && !!other.label === !!subtitle.label);
  return name + (same.length > 1 ? " (" + (same.indexOf(subtitle) + 1) + ")" : "");
}

/** "tam" or "ta" as "Tamil"; null when unknown. */
function languageName(language) {
  const known = languageCode(language);
  try { return known && new Intl.DisplayNames("en", { type: "language", fallback: "none" }).of(known) || null; } catch (error) { return null; }
}
function languageCode(language) {
  try { return language ? Intl.getCanonicalLocales(language)[0] : null; } catch (error) { return null; }
}

// ---- Panels: subtitles and audio, speed, episodes ----

let openedBy = null;
function openSheet(name, ...content) {
  const panel = $("sheet").firstElementChild;
  const at = $("sheet").hidden ? 0 : panel.scrollTop;
  if ($("sheet").hidden) openedBy = document.activeElement;
  panel.ariaLabel = name;
  panel.replaceChildren(el("button", { type: "button", className: "close", ariaLabel: "Close", onclick: closeSheet }, "\u2715"), ...content.filter(Boolean));
  $("sheet").hidden = false;
  panel.scrollTop = at;
  if (!panel.contains(document.activeElement)) panel.focus();
}
function closeSheet() {
  if ($("sheet").hidden) return;
  $("sheet").hidden = true;
  if (openedBy && openedBy.focus && !TOUCH.matches) openedBy.focus();
  showControls();
}
$("sheet").addEventListener("click", (event) => { if (event.target === $("sheet")) closeSheet(); });

const choice = (text, chosen, onclick) => el("button", { type: "button", className: "choice", role: "radio", ariaChecked: String(chosen), onclick }, text);
const few = (name, options, chosen, pick) => el("div", { className: "set" }, el("span", {}, name), el("div", { className: "few", role: "radiogroup", ariaLabel: name },
  ...options.map((option) => el("button", { type: "button", role: "radio", ariaChecked: String(option === chosen), onclick: () => pick(option) }, option))));

$("open-text").onclick = openText;
function openText() {
  if (!playing) return;
  const tracks = [...video.textTracks];
  const chosen = chosenSubtitle();
  const sounds = playing.version.audioTracks;
  const setLook = (name) => (value) => { look[name] = value; keep.set("subtitle-" + name, value); layOut(); openText(); };
  const seconds = (playing.offsetMs / 1000).toFixed(1).replace("-", "\u2212");
  openSheet("Subtitles and audio",
    el("h2", {}, "Subtitles"),
    ...(tracks.length > 0
      ? [choice("Off", chosen < 0, () => { chooseSubtitle(-1); openText(); }), ...tracks.map((track, i) => choice(track.label, chosen === i, () => { chooseSubtitle(i); openText(); }))]
      : [el("p", { className: "small" }, "This video has no subtitles. Put a .srt file with the same name next to it on the computer.")]),
    ...(chosen >= 0
      ? [few("Size", Object.keys(LOOK.size), look.size, setLook("size")), few("Colour", Object.keys(LOOK.color), look.color, setLook("color")), few("Behind", Object.keys(LOOK.background), look.background, setLook("background")),
        el("div", { className: "set" }, el("span", {}, "Timing"), el("div", { className: "few" },
          el("button", { type: "button", ariaLabel: "Earlier", onclick: () => { moveSubtitles(-250); openText(); } }, "\u2212"),
          el("output", {}, playing.offsetMs === 0 ? "In step" : (playing.offsetMs > 0 ? "+" : "") + seconds + " s"),
          el("button", { type: "button", ariaLabel: "Later", onclick: () => { moveSubtitles(250); openText(); } }, "+")))]
      : []),
    sounds.length > 1 && el("h2", {}, "Audio"),
    ...(sounds.length > 1 ? sounds.map((sound, i) => choice(nameOfSound(sounds, i), playing.audio === i, () => {
      if (playing.audio === i) return;
      playing.audio = i;
      openText();
      play(position()).catch((error) => { busy(false); say(error.message); });
    })) : []));
}
function nameOfSound(sounds, i) {
  const { language, channels } = sounds[i];
  const same = sounds.filter((other) => other.language === language).length > 1;
  return (languageName(language) || "Audio " + (i + 1)) + (same ? (channels > 2 ? " (surround mix)" : channels ? " (stereo mix)" : " (" + (i + 1) + ")") : "");
}

let speed = "1";
$("open-speed").onclick = openSpeed;
function openSpeed() {
  openSheet("Speed", el("h2", {}, "Speed"), ...["0.5", "0.75", "1", "1.25", "1.5", "2"].map((one) => choice(one === "1" ? "Normal" : one + "\u00d7", speed === one, () => {
    speed = one;
    video.playbackRate = Number(one);
    $("speed-now").textContent = one === "1" ? "Speed" : one + "\u00d7";
    closeSheet();
  })));
}

$("open-episodes").onclick = () => {
  const { season, seriesId, id } = playing;
  openSheet("Episodes", el("h2", {}, season.name || "Season " + season.number), ...season.episodes.map((episode) => {
    const name = episode.name || "Episode " + episode.episode;
    const row = el("button", { type: "button", className: "episode", onclick: () => (episode.id === id ? closeSheet() : (report(), playEpisode(seriesId, episode))) },
      picture(episode.thumbnailUrl, name, episode), el("div", {}, el("b", {}, episode.episode + ". " + name), episode.runtimeMinutes && el("span", { className: "small" }, episode.runtimeMinutes + " min")));
    if (episode.id === id) row.setAttribute("aria-current", "true");
    return row;
  }));
  const current = $("sheet").querySelector("[aria-current]");
  if (current) current.scrollIntoView({ block: "center" });
};

// ---- The whole screen, picture in picture, AirPlay, and the lock screen ----

const fullElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const requestFull = player.requestFullscreen || player.webkitRequestFullscreen;
$("full").hidden = !requestFull && !video.webkitEnterFullscreen;
function full() {
  if (fullElement()) return void (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  if (requestFull) return void Promise.resolve(requestFull.call(player)).catch(() => {});
  if (video.webkitEnterFullscreen && video.readyState > 0) video.webkitEnterFullscreen(); // iPhone: the system's own player
}
$("full").onclick = full;

function fill() {
  const on = player.classList.toggle("fill");
  $("fill").ariaPressed = String(on);
  layOut();
}
$("fill").onclick = fill;

function letBrowserDraw(on) {
  browserDraws = on;
  chooseSubtitle(chosenSubtitle(), true);
}
video.addEventListener("webkitbeginfullscreen", () => letBrowserDraw(true));
video.addEventListener("webkitendfullscreen", () => letBrowserDraw(false));
video.addEventListener("enterpictureinpicture", () => letBrowserDraw(true));
video.addEventListener("leavepictureinpicture", () => letBrowserDraw(false));

$("pip").hidden = !document.pictureInPictureEnabled || !video.requestPictureInPicture;
$("pip").onclick = () => (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(() => {});

if (window.WebKitPlaybackTargetAvailabilityEvent) {
  video.addEventListener("webkitplaybacktargetavailabilitychanged", (event) => { $("airplay").hidden = event.availability !== "available"; });
  $("airplay").onclick = () => video.webkitShowPlaybackTargetPicker();
}

function onSystem(action, does) {
  try { if (navigator.mediaSession) navigator.mediaSession.setActionHandler(action, does); } catch (error) { /* not one this browser has */ }
}
function tellSystem() {
  if (!navigator.mediaSession || !window.MediaMetadata) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: playing.kind === "episodes" ? playing.detail : playing.title, artist: playing.kind === "episodes" ? playing.title : "MyTvFlix",
    artwork: playing.picture ? [{ src: new URL(playing.picture, location.href).href }] : [] });
  onSystem("nexttrack", null);
}
onSystem("play", () => video.play());
onSystem("pause", () => video.pause());
onSystem("seekbackward", () => goTo(position() - 10));
onSystem("seekforward", () => goTo(position() + 10));
onSystem("seekto", (details) => goTo(details.seekTime));
`;
