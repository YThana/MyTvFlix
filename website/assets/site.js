// MyTvFlix help site: small enhancements. Every page works without this file.
const root = document.documentElement;
root.classList.add("js");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;

const icon = {
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
};

// Copy buttons on command blocks (.code, not .terminal output).
for (const block of document.querySelectorAll(".code:not(.terminal)")) {
  const pre = block.querySelector("pre");
  if (!pre || !navigator.clipboard) continue;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy";
  button.innerHTML = `${icon.copy}<span>Copy</span>`;
  let timer;
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText((pre.querySelector("code") ?? pre).innerText.trim());
    button.classList.add("done");
    button.innerHTML = `${icon.check}<span>Copied</span>`;
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.classList.remove("done");
      button.innerHTML = `${icon.copy}<span>Copy</span>`;
    }, 1600);
  });
  block.append(button);
}

// Tables scroll sideways on narrow screens instead of widening the page.
for (const table of document.querySelectorAll("main table")) {
  const wrap = document.createElement("div");
  wrap.className = "table-wrap";
  table.before(wrap);
  wrap.append(table);
}

// Top bar: a little more solid once the page has scrolled; back-to-top button.
const topBar = document.querySelector(".top");
const toTop = document.createElement("button");
toTop.type = "button";
toTop.className = "to-top";
toTop.setAttribute("aria-label", "Back to top");
toTop.innerHTML = icon.up;
toTop.addEventListener("click", () => scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" }));
document.body.append(toTop);

// Steps: the timeline fills as you read, and each number lights up once reached.
const stepLists = [...document.querySelectorAll(".steps")];
// On this page: highlight the section you're reading.
const tocLinks = [...document.querySelectorAll(".toc a[href^='#']")];
const tocHeadings = tocLinks.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);

let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const y = scrollY;
    topBar?.classList.toggle("scrolled", y > 8);
    toTop.classList.toggle("show", y > 900);
    const line = innerHeight * 0.55;
    for (const list of stepLists) {
      const box = list.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, (line - box.top - 24) / (box.height - 48)));
      list.style.setProperty("--progress", progress.toFixed(4));
      for (const li of list.children) li.classList.toggle("reached", li.getBoundingClientRect().top + 30 < line);
    }
    if (tocHeadings.length) {
      let active = tocHeadings[0];
      for (const h of tocHeadings) if (h.getBoundingClientRect().top < innerHeight * 0.3) active = h;
      for (const a of tocLinks) a.classList.toggle("active", a.hash === `#${active.id}`);
    }
  });
}
addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", onScroll);
onScroll();

// Nav: a pill that slides to the page you point at, and back to the current page.
const nav = document.querySelector(".nav");
if (nav) {
  const pill = document.createElement("span");
  pill.className = "nav-pill";
  pill.setAttribute("aria-hidden", "true");
  nav.prepend(pill);
  const current = nav.querySelector('[aria-current="page"]');
  const moveTo = (link, instant) => {
    if (!link) { pill.style.width = "0"; return; }
    if (instant) pill.style.transition = "none";
    pill.style.width = `${link.offsetWidth}px`;
    pill.style.transform = `translateX(${link.offsetLeft}px)`;
    for (const a of nav.querySelectorAll("a")) a.classList.toggle("pill-on", a === link);
    if (instant) { pill.offsetWidth; pill.style.transition = ""; }
  };
  nav.classList.add("has-pill");
  moveTo(current, true);
  if (finePointer) {
    for (const a of nav.querySelectorAll("a")) a.addEventListener("pointerenter", () => moveTo(a));
    nav.addEventListener("pointerleave", () => moveTo(current));
  }
  addEventListener("resize", () => moveTo(current, true));
  // On a phone the nav scrolls sideways: keep the current page in view.
  if (current && nav.scrollWidth > nav.clientWidth) {
    nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
  }
}

// Reveal on scroll, staggered within each group.
// Once shown, drop the reveal styles so hover transitions don't inherit its delay.
function settle(el) {
  el.addEventListener("transitionend", function done(event) {
    if (event.target !== el || event.propertyName !== "opacity") return;
    el.classList.remove("reveal", "in");
    el.removeEventListener("transitionend", done);
  });
}
const revealTargets = document.querySelectorAll(
  "main > h2, main > p, main > ul, main > ol:not(.steps), main > figure, main > .note, main > .toc, main > .code, main > table, main > .table-wrap, main > img, " +
  ".steps > li, .grid > *, .bento > *, .flow > .card, .shots > figure, .facts, .hero > *",
);
if (!reduceMotion && "IntersectionObserver" in window) {
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      el.classList.add("in");
      seen.unobserve(el);
      settle(el);
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  for (const el of revealTargets) {
    const group = el.parentElement;
    if (group.matches(".grid, .bento, .flow, .shots, .hero")) {
      el.style.setProperty("--i", [...group.children].indexOf(el));
    }
    // Things already on screen when the page opens appear at once (no flash of hidden content).
    if (el.getBoundingClientRect().top < innerHeight * 0.92 && !el.closest(".hero")) continue;
    el.classList.add("reveal");
    seen.observe(el);
  }
  for (const el of document.querySelectorAll(".hero > *")) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.classList.add("in");
      settle(el);
    }));
  }
}

// Cards: a glow that follows the pointer.
if (finePointer) {
  document.addEventListener("pointermove", (event) => {
    const card = event.target.closest?.(".card, .bento > *");
    if (!card) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${event.clientX - box.left}px`);
    card.style.setProperty("--my", `${event.clientY - box.top}px`);
  }, { passive: true });
}

// The hero TV tilts toward the pointer.
const tilt = document.querySelector("[data-tilt]");
if (tilt && finePointer && !reduceMotion) {
  const area = tilt.closest(".hero") ?? tilt;
  area.addEventListener("pointermove", (event) => {
    const box = tilt.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    tilt.style.setProperty("--ry", `${(x - 0.5) * 10}deg`);
    tilt.style.setProperty("--rx", `${(0.5 - y) * 8}deg`);
    tilt.style.setProperty("--gx", `${x * 100}%`);
    tilt.style.setProperty("--gy", `${y * 100}%`);
  });
  area.addEventListener("pointerleave", () => {
    for (const name of ["--rx", "--ry", "--gx", "--gy"]) tilt.style.removeProperty(name);
  });
}

// Screenshots: select one to see it full size.
const lightbox = document.createElement("dialog");
lightbox.className = "lightbox";
lightbox.setAttribute("aria-label", "Screenshot, full size");
lightbox.innerHTML = "<img alt=''><p>Select or press Esc to close</p>";
document.body.append(lightbox);
lightbox.addEventListener("click", () => lightbox.close());
for (const img of document.querySelectorAll("main figure img, main .tv-frame img")) {
  img.classList.add("zoomable");
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.setAttribute("aria-label", `Enlarge: ${img.alt}`);
  const open = () => {
    const big = lightbox.querySelector("img");
    big.src = img.currentSrc || img.src;
    big.alt = img.alt;
    lightbox.showModal();
  };
  img.addEventListener("click", open);
  img.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
  });
}
