// The Web App's page, for the browser of a phone or tablet (see web-app.ts, which serves it). Plain
// HTML, CSS and JavaScript, like the settings page. Everything shown comes from the JSON API and is
// put on the page as text, so names can never inject markup. (No backticks or template literals in
// the script and style: they are inside one here.) The player is in web-app-player.ts.
import { PLAYER, PLAYER_STYLE } from "./web-app-player.js";

const LOGO_PATH = "M26 16h68a18 18 0 0 1 18 18v36a18 18 0 0 1-18 18H26A18 18 0 0 1 8 70V34a18 18 0 0 1 18-18ZM50 37v30l26-15ZM44 98h32a4 4 0 0 1 0 8H44a4 4 0 0 1 0-8Z";

export const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0b0d12">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="MyTvFlix">
<title>MyTvFlix</title>
<link rel="icon" href="/web/icon.png">
<link rel="apple-touch-icon" href="/web/icon.png">
<link rel="manifest" href="/web/manifest.json">
<link rel="stylesheet" href="/web/app.css">
</head>
<body>
<header id="top" hidden>
  <a class="logo" href="#/" aria-label="MyTvFlix, Home"><svg aria-hidden="true" viewBox="0 0 120 120"><path fill="currentColor" fill-rule="evenodd" d="${LOGO_PATH}"/></svg><b>MyTv<span>Flix</span></b></a>
  <nav aria-label="Library">
    <a href="#/" data-tab="home"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>Home</a>
    <a href="#/search" data-tab="search"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/></svg>Search</a>
    <a href="#/movies" data-tab="movies"><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4l-2 5M14 4l-2 5M20 4l-2 5"/></svg>Movies</a>
    <a href="#/series" data-tab="series"><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8"/></svg>Series</a>
  </nav>
</header>
<main id="page" tabindex="-1"></main>
${PLAYER}
<noscript><p class="notice">MyTvFlix needs JavaScript.</p></noscript>
<script src="/web/app.js"></script>
<script src="/web/player.js"></script>
</body>
</html>
`;

export const MANIFEST = JSON.stringify({
  name: "MyTvFlix",
  start_url: "/",
  display: "standalone",
  background_color: "#0b0d12",
  theme_color: "#0b0d12",
  icons: [{ src: "/web/icon.png", sizes: "180x180", type: "image/png" }],
});

/** The MyTvFlix mark on the app's background, 180 × 180: the icon on a phone's or tablet's home screen. */
export const APP_ICON = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAMAAAAKE/YAAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAAXNSR0IB2cksfwAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAA" +
  "F3CculE8AAAABGdBTUEAALGPC/xhBQAAAwBQTFRFCw0SDQ8SFRQUGBcUHBgVHxoWKCEXOSwbQTIcSjceWUIhYkgja04kclMmc1QmeVcmf1soj2crmGwtoXMvqXgxsX4yt4IzwYg1y483" +
  "0pQ41pc53pw74p886KM9////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////AP8A/7bPmgAAAQB0Uk5T////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////" +
  "////////////////////AFP3ByUAAAHfSURBVHic7dltcsIgGEVhiB9tjdE2UaNRuv9l1v42oEG9wMw5C3CeyUQCL8YI+31RSjNo0KBBgwYNGjRo0KBBgwYNGjRo0KDfh57V3fH8UMeu" +
  "nmWBts3gJjQ0Nj262k0h/7erUqPtZPNVHXrWCvR2utm5bVr04hyDPi+SojcxZuc2SdGHOPQhJdpe4tAX/1/x/ehZnNk5/yfm/eh5LHqeH/pwLBD9Yzd3lsIc0dcFvC0QbcxHaDnMFW3M" +
  "6lQg2lTfvnU8Y7Qxy65AtDGffYFoY/flob/Ke9JLz8EmY3SBq4et/cf0XNHjy0bWaN8CnTHa/zLni+79m4580fdLiS7yjFjkabzIuYdp4tBNUnSRs7y4YV5glKeZT4e/fKN1qefTppqs" +
  "7pLfBFwLbOZGGurwr4nQplq1/Wl4oFPfroKPWYh+aaBBg34ebdfdTevwxXJ69OhlaOiyMwf02AzM7TNHj26gQhukHNC2bm+qc3+nnw40aNCgQYMGDRo0aNCgQYMGDRo0aNCg80e/6oeU" +
  "gVYFWhVoVaBVgVYFWhVoVaBVgVYFWhVoVaBVgVYFWhVoVaBVgVYFWhVoVaBVgVYFWhVoVaBVgVYFWhVoVaBVgVYFWhVoVaBVgVYFWhVoVUWi/wC3YGmwApAciAAAAABJRU5ErkJggg==",
  "base64",
);

export const STYLE = `:root {
  --bg: #0b0d12; --surface: #141821; --raised: #1e2430; --line: #ffffff1e; --text: #f5f6f8; --soft: #c9d0d9; --muted: #9aa3b2;
  --accent: #e8a33d; --crimson: #e5484d; --gap: clamp(1rem, 3vw, 2.5rem);
  --left: max(var(--gap), env(safe-area-inset-left)); --right: max(var(--gap), env(safe-area-inset-right));
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { background: var(--bg); -webkit-text-size-adjust: 100%; }
body { margin: 0; color: var(--text); font: 16px/1.5 -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; -webkit-tap-highlight-color: transparent; }
a { color: inherit; text-decoration: none; }
button, select, input { font: inherit; color: inherit; }
svg { width: 1.4em; height: 1.4em; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.logo svg { stroke: none; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
main:focus { outline: none; }
h1, h2, p { margin: 0; }
h1 { font-size: clamp(1.9rem, 5vw, 3.2rem); line-height: 1.1; letter-spacing: -.02em; text-wrap: balance; }
h2 { font-size: 1.25rem; letter-spacing: -.01em; }

#top { position: fixed; z-index: 5; inset: 0 0 auto; display: flex; align-items: center; gap: 1.5rem; pointer-events: none;
  padding: calc(env(safe-area-inset-top) + .8rem) var(--right) .8rem var(--left); background: linear-gradient(#0b0d12e6, #0b0d1200); }
#top > * { pointer-events: auto; }
.logo { display: flex; align-items: center; gap: .5rem; font-size: 1.25rem; letter-spacing: -.02em; }
.logo svg { color: var(--accent); width: 1.7em; height: 1.7em; } .logo span { color: var(--accent); }
nav { display: flex; gap: .2rem; padding: .25rem; border: 1px solid var(--line); border-radius: 99px; background: #151a24e6; }
nav a { display: flex; align-items: center; gap: .5rem; min-height: 2.75rem; padding: 0 1.1rem; border-radius: 99px; color: var(--soft); font-weight: 500; }
nav a[aria-current] { color: var(--accent); background: #e8a33d26; }
main { min-height: 100vh; padding: calc(env(safe-area-inset-top) + 5.5rem) 0 calc(env(safe-area-inset-bottom) + 3rem); }
.in { padding-left: var(--left); padding-right: var(--right); }

.hero { position: relative; margin-top: calc(-5.5rem - env(safe-area-inset-top)); min-height: min(72vh, 38rem); display: flex; align-items: flex-end;
  padding: calc(env(safe-area-inset-top) + 7rem) var(--right) 1.5rem var(--left); }
.hero .back { position: absolute; inset: 0; background: center 20% / cover; opacity: .75; -webkit-mask-image: linear-gradient(#000 45%, #0000); mask-image: linear-gradient(#000 45%, #0000); }
.hero .back::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, #0b0d12d9, #0b0d1200 75%); }
.hero > div:last-child { position: relative; max-width: 42rem; display: grid; gap: .9rem; }
.facts { display: flex; flex-wrap: wrap; gap: .5rem; color: var(--soft); font-size: .9rem; }
.facts span { padding: .15rem .7rem; border: 1px solid var(--line); border-radius: 99px; background: #141821b3; }
.about { color: var(--soft); max-width: 65ch; }
.short { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.actions { display: flex; flex-wrap: wrap; gap: .7rem; margin-top: .3rem; }
.button { display: inline-flex; align-items: center; justify-content: center; min-height: 3rem; padding: 0 1.5rem; border-radius: 99px; border: 1px solid var(--line); background: #1e2430e6; font-weight: 600; cursor: pointer; }
.button.main { background: var(--accent); border-color: var(--accent); color: #17110a; }
.button:active { opacity: .8; }

.row { margin-top: 1.8rem; }
.row h2 { padding: 0 var(--right) .7rem var(--left); }
.strip { display: flex; gap: .9rem; overflow-x: auto; padding: .25rem var(--right) .25rem var(--left); scroll-padding-left: var(--left); scroll-snap-type: x proximity; scrollbar-width: none; }
.strip::-webkit-scrollbar { display: none; }
.strip > * { flex: 0 0 clamp(7rem, 17vw, 10.5rem); scroll-snap-align: start; }
.strip.wide > * { flex-basis: clamp(15rem, 32vw, 21rem); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(clamp(6.4rem, 17vw, 10.5rem), 1fr)); gap: 1.2rem .9rem; margin-top: 1.2rem; }
.card { display: block; min-width: 0; }
.picture { position: relative; aspect-ratio: 2 / 3; border-radius: 10px; overflow: hidden; background: var(--raised); display: grid; place-items: center; }
.wide .picture, .episode .picture { aspect-ratio: 16 / 9; }
.picture img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.picture .none { padding: .6rem; text-align: center; color: var(--muted); font-size: .85rem; overflow-wrap: anywhere; }
.watched { position: absolute; top: .4rem; right: .4rem; width: 1.5rem; height: 1.5rem; border-radius: 50%; background: #0b0d12cc; color: var(--accent); display: grid; place-items: center; font-size: .85rem; font-weight: 700; }
.done { position: absolute; left: .6rem; right: .6rem; bottom: .55rem; height: 4px; border-radius: 4px; background: #ffffff55; overflow: hidden; }
.done i { display: block; height: 100%; background: linear-gradient(90deg, var(--crimson), var(--accent)); }
.name { display: block; margin-top: .45rem; font-weight: 500; font-size: .92rem; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.small { display: block; color: var(--muted); font-size: .85rem; }

.seasons { display: flex; gap: .5rem; overflow-x: auto; padding: 1.6rem var(--right) .4rem var(--left); scrollbar-width: none; }
.seasons button { flex: none; min-height: 2.75rem; padding: 0 1.1rem; border-radius: 99px; border: 1px solid var(--line); background: var(--surface); cursor: pointer; }
.seasons button[aria-pressed=true] { background: #e8a33d26; border-color: var(--accent); color: var(--accent); }
.episode { display: grid; grid-template-columns: clamp(8rem, 24vw, 14rem) 1fr; gap: 1rem; align-items: center; padding: .8rem 0; border-bottom: 1px solid var(--line); }
.episode .short { color: var(--muted); font-size: .9rem; margin-top: .25rem; }

.search { width: 100%; min-height: 3.25rem; padding: 0 1.2rem; border-radius: 14px; border: 1px solid var(--line); background: var(--surface); font-size: 1.1rem; }
.notice { padding: 3rem var(--right) 3rem var(--left); color: var(--soft); text-align: center; }
.notice .button { margin-top: 1rem; }
.pair { min-height: 100vh; margin: calc(-5.5rem - env(safe-area-inset-top)) 0 -3rem; display: grid; place-content: center; justify-items: center; gap: 1.2rem; padding: 2rem; text-align: center; }
.pair .logo { font-size: 1.6rem; }
.pair ol { margin: 0; padding-left: 1.4rem; text-align: left; max-width: 30rem; color: var(--soft); display: grid; gap: .4rem; }
.pair ol b { color: var(--text); }
.code { font-size: clamp(3.5rem, 16vw, 6rem); font-weight: 700; letter-spacing: .16em; margin-right: -.16em; line-height: 1.1; color: var(--accent); font-variant-numeric: tabular-nums; }

@media (max-width: 700px) {
  #top { background: none; } #top .logo { display: none; }
  nav { position: fixed; inset: auto 0 0; gap: 0; justify-content: space-around; border-radius: 0; border-width: 1px 0 0; background: #10141cf7; padding: .3rem .5rem calc(env(safe-area-inset-bottom) + .2rem); }
  nav a { flex: 1; flex-direction: column; justify-content: center; gap: .1rem; padding: .2rem; font-size: .72rem; } nav a[aria-current] { background: none; }
  main { padding-top: calc(env(safe-area-inset-top) + 1.2rem); padding-bottom: calc(env(safe-area-inset-bottom) + 6rem); }
  .hero { margin-top: calc(-1.2rem - env(safe-area-inset-top)); min-height: 68vh; }
  .hero .back::after { background: linear-gradient(#0b0d1200 40%, #0b0d12cc); }
  .pair { margin: calc(-1.2rem - env(safe-area-inset-top)) 0 -6rem; }
  .episode .short { -webkit-line-clamp: 2; }
}
@media (hover: hover) { .card:hover .picture { box-shadow: 0 0 0 2px var(--accent); } }
${PLAYER_STYLE}`;

export const SCRIPT = String.raw`"use strict";
const $ = (id) => document.getElementById(id);
const page = $("page");

/** An element with its properties and children (text is put in as text). */
function el(tag, props, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props || {})) {
    if (name in element && name !== "list") element[name] = value;
    else element.setAttribute(name, value);
  }
  element.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

class NotApproved extends Error {}

async function call(path, method, body, keepalive) {
  let response;
  try {
    response = await fetch(path, {
      method: method || "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      keepalive: !!keepalive,
    });
  } catch (error) {
    throw new Error("Can't reach the Server. Is the computer on, and is this device on the home Wi-Fi?");
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) throw new NotApproved();
  if (!response.ok) throw Object.assign(new Error(data.error || "Something went wrong (" + response.status + ")."), { status: response.status });
  return data;
}

// ---- Asking to be allowed ----

let pairTimer = null;

async function showPairing() {
  clearTimeout(pairTimer);
  closePlayer();
  $("top").hidden = true;
  const again = (text) => page.replaceChildren(el("div", { className: "pair" }, logo(), el("p", {}, text),
    el("button", { className: "button main", onclick: showPairing }, "Ask again")));
  let asked;
  try {
    asked = await call("/web/pairing", "POST", { touch: navigator.maxTouchPoints > 1 });
  } catch (error) {
    return again(error.status === 429 ? "Too many devices are asking at once. Wait a few minutes." : error.message);
  }
  if (asked.status === "allowed") return begin();
  page.replaceChildren(el("div", { className: "pair" }, logo(),
    el("h2", {}, "Allow this " + (/^i(Pad|Phone)$/.test(asked.name) ? asked.name : "device") + " on " + asked.server),
    el("p", { className: "code", ariaLabel: "Code " + asked.code.split("").join(" ") }, asked.code),
    el("ol", {},
      el("li", {}, "On the computer, open ", el("b", {}, "http://localhost:" + asked.settingsPort), " (MyTvFlix's settings page)."),
      el("li", {}, "Under ", el("b", {}, "Phones and tablets"), ", check it shows this code, and select ", el("b", {}, "Allow"), ".")),
    el("p", { className: "small" }, "You only do this once. This page goes on by itself.")));
  const check = async () => {
    try {
      const answer = await call("/web/pairing");
      if (answer.status === "allowed") return begin();
      if (answer.status === "denied") return again("This device was not allowed.");
    } catch (error) {
      if (error.status === 404) return again("The code ran out.");
    }
    pairTimer = setTimeout(check, 2000);
  };
  pairTimer = setTimeout(check, 2000);
}

function logo() {
  return $("top").querySelector(".logo").cloneNode(true);
}

// ---- Pages ----

/** Goes up with every page opened, so an answer for a page already left is dropped. */
let visit = 0;
const scrolled = new Map();
let shownHash = null;

async function show() {
  const hash = location.hash || "#/";
  const [name, ...rest] = hash.slice(2).split("?")[0].split("/").map(decodeURIComponent);
  const mine = ++visit;
  if (name === "play") return openFromAddress(rest, mine);
  closePlayer();
  if (hash === shownHash && name !== "" && name !== "title") return; // back from the player
  if (shownHash !== null) scrolled.set(shownHash, scrollY);
  for (const tab of document.querySelectorAll("nav a")) {
    if (tab.dataset.tab === (name || "home")) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  try {
    const content = await (PAGES[name] || PAGES[""])(...rest);
    if (mine !== visit) return;
    const isSame = hash === shownHash;
    shownHash = hash;
    page.replaceChildren(...content);
    if (!isSame) scrollTo(0, scrolled.get(hash) || 0);
    const search = page.querySelector(".search");
    if (search && !search.value) search.focus();
  } catch (error) {
    if (mine !== visit) return;
    if (error instanceof NotApproved) return showPairing();
    shownHash = null;
    page.replaceChildren(el("div", { className: "notice" }, el("p", {}, error.message), el("button", { className: "button", onclick: show }, "Try again")));
  }
}

const PAGES = {
  "": async () => {
    const { featured, rows } = await call("/v1/home");
    if (!featured) return [el("p", { className: "notice" }, "The Library is empty. Add a Media Folder on the settings page of the computer.")];
    const play = featured.kind === "movie" ? playLink(movieAddress(featured), "Play") : null;
    return [
      hero(featured, true, [play, el("a", { className: play ? "button" : "button main", href: titleAddress(featured) }, "More info")]),
      ...rows.map((row) => el("section", { className: "row" }, el("h2", {}, row.title),
        row.id === "continue-watching"
          ? el("div", { className: "strip wide" }, ...row.items.map(continueCard))
          : el("div", { className: "strip" }, ...row.items.map(titleCard)))),
    ];
  },
  movies: () => browse("Movies", "/v1/movies"),
  series: () => browse("Series", "/v1/series"),
  search: async () => {
    const results = el("div", { className: "grid" });
    const none = el("p", { className: "notice", hidden: true });
    const input = el("input", { className: "search", type: "search", placeholder: "Movies and Series", ariaLabel: "Search", autocomplete: "off", value: lastSearch });
    let timer;
    const search = async () => {
      const query = (lastSearch = input.value.trim());
      const items = query ? (await call("/v1/search?limit=60&q=" + encodeURIComponent(query))).items : [];
      if (query !== lastSearch) return;
      results.replaceChildren(...items.map(titleCard));
      none.hidden = !query || items.length > 0;
      none.textContent = "Nothing in the Library is called \u201c" + query + "\u201d.";
    };
    input.oninput = () => { clearTimeout(timer); timer = setTimeout(() => search().catch(failed), 250); };
    if (lastSearch) await search();
    return [el("div", { className: "in" }, input, results), none];
  },
  title: async (id) => {
    const title = await call("/v1/titles/" + encodeURIComponent(id));
    if (title.kind === "movie") {
      const at = title.progress && title.progress.positionSeconds;
      return [hero(title, false, at
        ? [playLink(movieAddress(title), "Resume from " + clock(at)), playLink(movieAddress(title) + "?start=0", "Start over", true)]
        : [playLink(movieAddress(title), "Play")])];
    }
    return seriesPage(title);
  },
};
let lastSearch = "";

function failed(error) {
  if (error instanceof NotApproved) showPairing();
}

/** All Movies or all Series, more as the page is scrolled. */
async function browse(name, path) {
  const grid = el("div", { className: "grid" });
  const more = el("div", { className: "notice" });
  let total = 1;
  const load = async () => {
    const answer = await call(path + "?limit=60&offset=" + grid.childElementCount);
    total = answer.items.length > 0 ? answer.total : 0;
    grid.append(...answer.items.map(titleCard));
    more.textContent = grid.childElementCount > 0 ? "" : "No " + name + " in the Library yet.";
    more.hidden = grid.childElementCount > 0 && grid.childElementCount >= total;
  };
  await load();
  let loading = false;
  new IntersectionObserver(async ([entry], observer) => {
    if (!entry.isIntersecting || loading) return;
    if (grid.childElementCount >= total) return observer.disconnect();
    loading = true;
    await load().catch(failed);
    loading = false;
    observer.unobserve(more); // looked at again, in case it is still in view
    observer.observe(more);
  }, { rootMargin: "600px" }).observe(more);
  return [el("div", { className: "in" }, el("h1", {}, name), grid), more];
}

async function seriesPage(series) {
  const list = el("div", { className: "in" });
  const buttons = el("div", { className: "seasons" });
  const numbers = series.seasons.map((season) => season.number);
  const wanted = await seasonToShow(series, numbers);
  const open = async (number) => {
    const season = await call("/v1/titles/" + series.id + "/seasons/" + number);
    for (const button of buttons.children) button.ariaPressed = String(button.value === String(number));
    list.replaceChildren(...season.episodes.map((episode) => episodeRow(series, episode)));
    return season;
  };
  buttons.append(...series.seasons.map((season) => el("button", { type: "button", value: String(season.number), onclick: () => open(season.number).catch(failed) },
    season.number === 0 ? "Specials" : "Season " + season.number)));
  const { episodes } = await open(wanted.season);
  const next = episodes.find((episode) => episode.id === wanted.episode) || episodes.find((episode) => !episode.watched) || episodes[0];
  const label = (next.progress ? "Resume " : "Play ") + code(next);
  return [hero(series, false, [playLink(episodeAddress(series.id, next), label)]), buttons, list];
}

/** The Season to open a Series at: the one being watched, or else the first (Specials last). */
async function seasonToShow(series, numbers) {
  const { rows } = await call("/v1/home");
  const row = rows.find((one) => one.id === "continue-watching");
  const entry = row && row.items.find((item) => item.id === series.id && item.episode);
  if (entry && numbers.includes(entry.episode.season)) return { season: entry.episode.season, episode: entry.episode.id };
  return { season: numbers.find((number) => number > 0) ?? numbers[0], episode: null };
}

// ---- Parts of pages ----

const titleAddress = (title) => "#/title/" + title.id;
const movieAddress = (movie) => "#/play/movie/" + movie.id;
const episodeAddress = (seriesId, episode) => "#/play/episode/" + seriesId + "/" + episode.season + "/" + episode.id;
const code = (episode) => "S" + episode.season + " \u00b7 E" + episode.episode;

function clock(seconds) {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60];
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
}

function playLink(address, text, quiet) {
  return el("a", { className: quiet ? "button" : "button main", href: address }, text);
}

function hero(title, short, actions) {
  const back = el("div", { className: "back" });
  if (title.backgroundUrl) back.style.backgroundImage = "url(" + JSON.stringify(title.backgroundUrl) + ")";
  const facts = [
    title.year,
    title.runtimeMinutes && title.runtimeMinutes + " min",
    title.rating && "\u2605 " + title.rating.toFixed(1),
    title.genres.slice(0, 3).join(" \u00b7 "),
  ].filter(Boolean);
  return el("section", { className: "hero" }, back, el("div", {},
    el("h1", {}, title.title),
    el("div", { className: "facts" }, ...facts.map((fact) => el("span", {}, String(fact)))),
    title.description && el("p", { className: short ? "about short" : "about" }, title.description),
    el("div", { className: "actions" }, ...actions.filter(Boolean))));
}

function picture(url, name, state) {
  const box = el("div", { className: "picture" }, el("span", { className: "none" }, name));
  if (url) {
    const image = el("img", { alt: "", loading: "lazy", decoding: "async", src: url });
    image.onerror = () => image.remove();
    box.append(image);
  }
  if (state.progress) box.append(progressBar(state.progress));
  else if (state.watched) box.append(el("span", { className: "watched", title: "Watched", ariaLabel: "Watched" }, "\u2713"));
  return box;
}

function progressBar(progress) {
  const bar = el("i");
  bar.style.width = Math.min(100, (100 * progress.positionSeconds) / progress.durationSeconds) + "%";
  return el("div", { className: "done" }, bar);
}

function titleCard(title) {
  return el("a", { className: "card", href: titleAddress(title) },
    picture(title.posterUrl, title.title, { watched: title.watched }),
    el("span", { className: "name" }, title.title), title.year && el("span", { className: "small" }, String(title.year)));
}

function continueCard(entry) {
  const { episode, progress } = entry;
  const left = progress ? Math.max(1, Math.round((progress.durationSeconds - progress.positionSeconds) / 60)) + " min left" : "Next episode";
  return el("a", { className: "card", href: episode ? episodeAddress(entry.id, episode) : movieAddress(entry) },
    picture((episode && episode.thumbnailUrl) || entry.posterUrl, entry.title, { progress }),
    el("span", { className: "name" }, entry.title),
    el("span", { className: "small" }, (episode ? code(episode) + " \u00b7 " : "") + left));
}

function episodeRow(series, episode) {
  const name = episode.name || "Episode " + episode.episode;
  return el("a", { className: "episode", href: episodeAddress(series.id, episode) },
    picture(episode.thumbnailUrl, name, episode),
    el("div", {}, el("b", {}, episode.episode + ". " + name),
      episode.runtimeMinutes && el("span", { className: "small" }, episode.runtimeMinutes + " min"),
      episode.description && el("p", { className: "short" }, episode.description)));
}

// ---- Start ----

/** Came by the QR code on the owner's screen: it lets this device in, with no code to compare. */
async function useInvitation() {
  const invitation = /^#allow=([A-Za-z0-9_-]+)$/.exec(location.hash);
  if (!invitation) return;
  history.replaceState(null, "", "/"); // it works once, so it has no place in the address or the history
  // When it has run out, this device asks with a code like any other.
  await call("/web/invitation", "POST", { invitation: invitation[1], touch: navigator.maxTouchPoints > 1 }).catch(() => {});
}

async function begin() {
  clearTimeout(pairTimer);
  await useInvitation();
  try {
    await call("/web/session");
  } catch (error) {
    if (error instanceof NotApproved) return showPairing();
    page.replaceChildren(el("div", { className: "notice" }, el("p", {}, error.message), el("button", { className: "button", onclick: begin }, "Try again")));
    return;
  }
  $("top").hidden = false;
  show();
}
addEventListener("DOMContentLoaded", begin); // once player.js is there too
`;
