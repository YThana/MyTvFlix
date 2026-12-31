// What the Server says about itself, as lines for a panel in the terminal: shared by `mytvflix
// status`, `mytvflix doctor` and the live monitor.
import { settingsUrl, type RunningStatus } from "./control.js";
import type { CheckResult } from "./doctor.js";
import type { KeepAwakeStatus } from "./keep-awake.js";
import type { RecentTv } from "./recent-tvs.js";
import type { MediaFolderStatus } from "./settings.js";
import { AMBER, bigNumber, type Color, CRIMSON, GREEN, MUTED, type Paint, plain, progressBar, spinnerFrame, widthOf, wrap } from "./term.js";

export type Mark = "on" | "ok" | "warn" | "fail" | "off" | "new";
export const MARKS: Record<Mark, [string, Color]> = { on: ["●", GREEN], ok: ["✓", GREEN], warn: ["!", AMBER], fail: ["✗", CRIMSON], off: ["○", MUTED], new: ["↑", AMBER] };

/** One line: whether the Server runs, its name, version and process. */
export function headline(paint: Paint, { server }: RunningStatus, lost = false): string {
  const dot = paint.fg(MUTED, "  ·  ");
  const state = lost ? paint.fg(CRIMSON, `✗ ${paint.bold("Not answering")}`) : `${paint.fg(GREEN, "●")} ${paint.bold("Running")}`;
  return `${state}${dot}${plain(server.name)}${dot}v${plain(server.version)}${dot}process ${server.pid}`;
}

/** Where the TV App finds the Server, and where its settings are. */
export function connectRows(paint: Paint, { server }: RunningStatus, settingsPort: number, awake?: KeepAwakeStatus, howToScan = "mytvflix qr: a code to scan"): string[] {
  const label = (text: string) => paint.fg(MUTED, text.padEnd(10));
  const addresses = server.tvAppAddresses.map((a) => label("TV App") + paint.bold(paint.fg(AMBER, plain(a))));
  return [
    ...(addresses.length > 0 ? addresses : [label("TV App") + paint.fg(CRIMSON, "This computer isn't on a network")]),
    ...(server.webAppAddresses?.[0]
      ? [label("Phone") + paint.bold(paint.fg(AMBER, plain(server.webAppAddresses[0]))), label("") + howToScan]
      : []),
    `${label("Settings")}${settingsUrl(settingsPort)}`,
    `${label("")}${paint.fg(MUTED, "only on this computer")}`,
    ...(awake?.available
      ? [label("Awake") + (awake.holding ? paint.fg(GREEN, "Staying awake for the TV") : awake.enabled ? "While the TV plays" : "Off: may sleep while playing")]
      : []),
  ];
}

/** The Library's size in big digits, and what is being done to it. */
export function libraryRows(paint: Paint, status: RunningStatus, width: number, tick: number): string[] {
  const counts: [number, string][] = [
    [status.movies, status.movies === 1 ? "Movie" : "Movies"],
    [status.series, "Series"],
    [status.episodes, status.episodes === 1 ? "Episode" : "Episodes"],
  ];
  const column = Math.floor(width / counts.length);
  const pictures = counts.map(([n]) => bigNumber(paint, n, AMBER));
  const fits = pictures.every((p) => widthOf(p[0]!) < column);
  const pad = (text: string) => text + " ".repeat(Math.max(0, column - widthOf(text)));
  const numbers = fits ? [0, 1, 2].map((y) => pictures.map((p) => pad(p[y]!)).join("")) : [counts.map(([n]) => pad(paint.bold(paint.fg(AMBER, String(n))))).join("")];
  return [...numbers, counts.map(([, name]) => pad(paint.fg(MUTED, name))).join(""), libraryActivity(paint, status, width, tick)];
}

function libraryActivity(paint: Paint, status: RunningStatus, width: number, tick: number): string {
  const busy = paint.fg(AMBER, spinnerFrame(tick));
  if (status.scanning) {
    const progress = status.scanProgress;
    if (!progress || progress.filesFound === 0) return `${busy} Scanning the Media Folders`;
    const text = ` ${progress.filesRead} of ${progress.filesFound} files`;
    return `${busy} ${progressBar(paint, progress.filesRead, progress.filesFound, Math.max(4, width - 2 - text.length))}${text}`;
  }
  const { checking } = status.intros;
  if (checking) return `${busy} Finding Intros: ${plain(checking.seriesTitle)} S${checking.season} E${checking.episode}`;
  const problems = [
    ...(status.titlesWithoutMatch > 0 ? [`${status.titlesWithoutMatch} without a Match`] : []),
    ...(status.unreadableFiles.length > 0 ? [`${status.unreadableFiles.length} unreadable`] : []),
  ];
  return problems.length > 0 ? paint.fg(AMBER, `! ${problems.join(", ")}`) : `${paint.fg(GREEN, "✓")} Up to date`;
}

/** The TVs seen since the Server started, most recent first. */
export function tvRows(paint: Paint, tvs: RecentTv[], now: number, height: number): string[] {
  if (tvs.length === 0) return [paint.fg(MUTED, "None yet: open MyTvFlix on the TV")];
  return upTo(paint, tvs, height, (tv) => {
    const seconds = Math.max(0, Math.round((now - Date.parse(tv.lastSeen)) / 1000));
    const [mark, color] = seconds < 60 ? MARKS.on : MARKS.off;
    const version = tv.appVersion ? ` ${paint.fg(MUTED, `v${plain(tv.appVersion)}`)}` : "";
    return `${paint.fg(color, mark)} ${plain(tv.name ?? tv.address)}${version} ${paint.fg(MUTED, ago(seconds))}`;
  });
}

export function folderRows(paint: Paint, folders: MediaFolderStatus[], width: number, height: number): string[] {
  if (folders.length === 0) return [paint.fg(AMBER, "None yet: press o to add one")];
  return upTo(paint, folders, height, ({ path, available }) => {
    const [mark, color] = MARKS[available ? "ok" : "fail"];
    return `${paint.fg(color, mark)} ${endOf(plain(path), width - 2)}`;
  });
}

function upTo<T>(paint: Paint, items: T[], height: number, row: (item: T) => string): string[] {
  if (items.length <= height) return items.map(row);
  return [...items.slice(0, height - 1).map(row), paint.fg(MUTED, `  and ${items.length - height + 1} more`)];
}

/** The end of a path, which says more than its start. */
function endOf(path: string, width: number): string {
  if (widthOf(path) <= width) return path;
  const characters = [...path];
  while (characters.length > 0 && widthOf(characters.join("")) > width - 1) characters.shift();
  return `…${characters.join("")}`;
}

function ago(seconds: number): string {
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  return `${Math.floor(seconds / 3600)} h ago`;
}

/** The newest lines of the Server's log, oldest of them first. */
export function logRows(paint: Paint, lines: string[], height: number): string[] {
  return (height > 0 ? lines.slice(-height) : []).map((line) => {
    const [, time, text] = /^(\d{4}-\d\d-\d\dT\S+Z) (.*)$/.exec(line) ?? [undefined, undefined, line];
    const at = time ? new Date(time).toTimeString().slice(0, 8) : " ".repeat(8);
    const message = plain(text!);
    const trouble = /\bfailed\b|\berror\b|\b(?:can|could)n?'t\b/i.test(message);
    return `${paint.fg(MUTED, at)}  ${trouble ? paint.fg(AMBER, message) : message}`;
  });
}

/** The doctor's checks as lines of at most [width] columns, each with its fix underneath. */
export function checkLines(paint: Paint, results: CheckResult[], width: number): string[] {
  const nameWidth = Math.min(26, Math.max(0, ...results.map((r) => widthOf(r.check))));
  const indent = " ".repeat(nameWidth + 4);
  return results.flatMap((result) => {
    const [mark, color] = MARKS[result.status];
    const name = plain(result.check);
    const textWidth = Math.max(16, width - indent.length);
    const [first, ...rest] = wrap(plain(result.detail), textWidth);
    const fix = result.fix ? wrap(`→ ${plain(result.fix)}`, textWidth) : [];
    return [
      `${paint.fg(color, paint.bold(mark))} ${paint.bold(name)}${" ".repeat(Math.max(0, nameWidth - widthOf(name)) + 2)}${first}`,
      ...rest.map((line) => indent + line),
      ...fix.map((line) => indent + paint.fg(color, line)),
    ];
  });
}
