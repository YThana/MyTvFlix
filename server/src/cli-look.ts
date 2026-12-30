// How the `mytvflix` commands look in a terminal: colours, marks, and a spinner while they work.
// Only for people: piped, redirected, or with NO_COLOR set, every command prints plain text.
import type { WriteStream } from "node:tty";
import type { RunningStatus } from "./control.js";
import type { CheckResult } from "./doctor.js";
import { checkLines, connectRows, headline, libraryRows, MARKS, type Mark } from "./panels.js";
import { AMBER, clip, CRIMSON, GREEN, logo, LOGO_WIDTH, MUTED, Paint, panel, plain, sideBySide, spinnerFrame, wrap } from "./term.js";

/** How to paint on that output; undefined when it isn't a terminal with colours. */
export function lookOf(stream: WriteStream): Paint | undefined {
  const depth = stream.isTTY ? stream.getColorDepth() : 1;
  return depth > 1 ? new Paint(depth) : undefined;
}

/** Prints what a command did, with a mark in front in a terminal. */
export function say(kind: Mark, text: string): void {
  const paint = lookOf(process.stdout);
  console.log(paint ? marked(paint, kind, text) : text);
}

/** The same for what went wrong, on stderr. */
export function sayError(text: string): void {
  const paint = lookOf(process.stderr);
  console.error(paint ? marked(paint, "fail", text) : text);
}

function marked(paint: Paint, kind: Mark, text: string): string {
  const [mark, color] = MARKS[kind];
  const [first, ...rest] = text.split("\n");
  return [`${paint.fg(color, paint.bold(mark))} ${first}`, ...rest.map((line) => `  ${paint.fg(MUTED, line)}`)].join("\n");
}

/** Shows that something is being done; the function it gives stops showing it. */
export function spinner(text: string): () => void {
  const paint = lookOf(process.stdout);
  if (!paint) return () => {};
  let tick = 0;
  const draw = () => {
    const line = `${paint.fg(AMBER, spinnerFrame(tick++))} ${paint.fg(MUTED, text)}`;
    process.stdout.write(`\r${clip(line, Math.max(1, process.stdout.columns - 1))}\x1b[K`);
  };
  draw();
  const timer = setInterval(draw, 80);
  return () => {
    clearInterval(timer);
    process.stdout.write("\r\x1b[K");
  };
}

/** Waits for the work with a spinner; where there is none, prints the text when [announce] is set. */
export async function working<T>(text: string, work: () => Promise<T>, { announce = false } = {}): Promise<T> {
  if (announce && !lookOf(process.stdout)) console.log(text);
  const stop = spinner(text);
  try {
    return await work();
  } finally {
    stop();
  }
}

/** A help text in colours: its headings, and the commands and options it explains. */
export function helpLook(paint: Paint, text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const usage = /^(Usage:)(.*)$/.exec(line);
      if (usage) return paint.bold(paint.fg(AMBER, usage[1]!)) + paint.bold(usage[2]!);
      if (/^[A-Z][a-z ]+:$/.test(line)) return paint.bold(line);
      // "  name <value>   What it does": two spaces, then at least two more before the explanation.
      const entry = /^( {2})([a-z-][^ ]*(?: [^ ]+)*?)( {2,}.*)?$/.exec(line);
      return entry ? entry[1]! + paint.fg(AMBER, entry[2]!) + (entry[3] ?? "") : line;
    })
    .join("\n");
}

/** Prints a help text; [withLogo] puts the logo above it in a terminal wide enough. */
export function printHelp(text: string, { withLogo = false } = {}): void {
  const paint = lookOf(process.stdout);
  if (!paint) return void console.log(text);
  if (withLogo && process.stdout.columns > LOGO_WIDTH) console.log(`\n${logo(paint).join("\n")}\n`);
  console.log(helpLook(paint, text));
}

/** What went wrong, then the help, on stderr. */
export function printFailure(message: string, usage: string): void {
  const paint = lookOf(process.stderr);
  console.error(paint ? `${marked(paint, "fail", message)}\n\n${helpLook(paint, usage)}` : `${message}\n\n${usage}`);
}

/** `mytvflix status` in a terminal: the logo, then where the TV App finds the Server, and the Library. */
export function statusLook(paint: Paint, status: RunningStatus, settingsPort: number, columns: number): string {
  const width = Math.min(columns, 100);
  const twoColumns = width >= 76;
  const leftWidth = twoColumns ? Math.floor(width / 2) : width;
  const rightWidth = twoColumns ? width - leftWidth : width;
  const connect = connectRows(paint, status, settingsPort);
  const library = libraryRows(paint, status, rightWidth - 4, 0);
  const height = twoColumns ? Math.max(connect.length, library.length) + 2 : undefined;
  const left = panel(paint, "Watch on the TV", connect, { width: leftWidth, height });
  const right = panel(paint, "Library", library, { width: rightWidth, height, left: twoColumns ? leftWidth + 1 : 1 });
  const update = status.update;
  return [
    ...(width > LOGO_WIDTH ? ["", ...logo(paint), ""] : []),
    clip(headline(paint, status), width),
    ...(twoColumns ? sideBySide(left, right, leftWidth) : [...left, ...right]),
    ...(update?.available && update.latest
      ? wrap(`MyTvFlix ${plain(update.latest.version)} is out (this is ${plain(update.current)}). ${plain(update.instructions)}`, width - 2)
          .map((line, i) => `${i === 0 ? paint.fg(AMBER, "↑") : " "} ${line}`)
      : []),
  ].join("\n");
}

/** `mytvflix doctor` in a terminal: the checks, then how many need attention. */
export function doctorLook(paint: Paint, results: CheckResult[], columns: number): string {
  const count = (status: CheckResult["status"]) => results.filter((r) => r.status === status).length;
  const total = [
    paint.fg(GREEN, `${count("ok")} fine`),
    ...(count("warn") > 0 ? [paint.fg(AMBER, `${count("warn")} could be better`)] : []),
    ...(count("fail") > 0 ? [paint.fg(CRIMSON, `${count("fail")} to fix`)] : []),
  ];
  return ["", ...checkLines(paint, results, Math.min(columns, 110)), "", total.join(paint.fg(MUTED, "  ·  "))].join("\n");
}
