// Drawing in the terminal: colours, panels and the MyTvFlix logo, for the `mytvflix` command
// (cli-look.ts) and its live monitor (monitor.ts). Written by hand rather than with a library, so
// the npm package and the Windows program stay small.
import { stripVTControlCharacters } from "node:util";

/** A colour, with the nearest of the 16 basic ones for terminals that have no more. */
export type Color = { rgb: readonly [number, number, number]; basic: number };

// The TV App's colours (its Theme.kt). Ordinary text keeps the terminal's own colour, so it
// can be read on light and dark backgrounds alike.
export const AMBER: Color = { rgb: [232, 163, 61], basic: 33 };
export const CRIMSON: Color = { rgb: [229, 72, 77], basic: 31 };
export const GREEN: Color = { rgb: [46, 184, 108], basic: 32 };
export const MUTED: Color = { rgb: [128, 136, 152], basic: 90 };
export const LINE: Color = { rgb: [92, 100, 118], basic: 90 };
const HIGHLIGHT: Color = { rgb: [255, 236, 200], basic: 93 };

export function mix(a: Color, b: Color, amount: number): Color {
  const at = Math.min(1, Math.max(0, amount));
  const channel = (i: 0 | 1 | 2) => Math.round(a.rgb[i] + (b.rgb[i] - a.rgb[i]) * at);
  return { rgb: [channel(0), channel(1), channel(2)], basic: at < 0.5 ? a.basic : b.basic };
}

/** Colours text for a terminal with that colour depth in bits (as getColorDepth() gives it); 1 is no colour. */
export class Paint {
  constructor(private readonly depth: number) {}

  fg(color: Color, text: string): string {
    if (this.depth === 1 || text === "") return text;
    return `\x1b[${this.code(color)}m${text}\x1b[39m`;
  }

  bold(text: string): string {
    return this.depth === 1 || text === "" ? text : `\x1b[1m${text}\x1b[22m`;
  }

  /** Black on white. Without colours, the shapes are swapped: right for a dark terminal, as nearly all are. */
  darkOnLight(blocks: string): string {
    if (this.depth === 1) return blocks.replace(/[ ▀▄█]/g, (c) => ({ " ": "█", "▀": "▄", "▄": "▀", "█": " " })[c]!);
    return `\x1b[${this.depth < 8 ? "30;107" : "38;5;16;48;5;231"}m${blocks}\x1b[39;49m`;
  }

  private code({ rgb, basic }: Color): string {
    if (this.depth >= 24) return `38;2;${rgb.join(";")}`;
    if (this.depth < 8) return String(basic);
    const [r, g, b] = rgb.map((v) => (v < 48 ? 0 : v < 115 ? 1 : Math.floor((v - 35) / 40))) as [number, number, number];
    return `38;5;${16 + 36 * r + 6 * g + b}`;
  }
}

// Not stripVTControlCharacters: on Node 22 it also takes the text between a colour code and a later bell.
const TITLE_CODES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const COLOUR_AND_CURSOR_CODES = /(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g;

/** Text from elsewhere (file names, a TV's name, the log) with nothing in it that could control the terminal. */
export function plain(text: string): string {
  return text
    .replace(TITLE_CODES, "")
    .replace(COLOUR_AND_CURSOR_CODES, "")
    .replace(/\t/g, " ")
    .replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const WIDE =
  /^(?:\p{Emoji_Presentation}|.\ufe0f|[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}])/u;

function graphemeWidth(grapheme: string): number {
  if (/^[\p{Mark}\p{Control}\p{Format}]+$/u.test(grapheme)) return 0;
  return WIDE.test(grapheme) ? 2 : 1;
}

/** How many columns the text takes, colours left out. */
export function widthOf(text: string): number {
  let width = 0;
  for (const { segment } of graphemes.segment(stripVTControlCharacters(text))) width += graphemeWidth(segment);
  return width;
}

/** The (coloured) text cut to that many columns, ending in … when something was cut. */
export function clip(text: string, width: number): string {
  if (widthOf(text) <= width) return text;
  if (width <= 0) return "";
  let out = "";
  let used = 0;
  let cut = false;
  // Colour codes after the cut are kept, so whatever was turned on is turned off again.
  for (const part of text.split(/(\x1b\[[0-9;]*m)/)) {
    if (part.startsWith("\x1b[")) {
      out += part;
      continue;
    }
    if (cut) continue;
    for (const { segment } of graphemes.segment(part)) {
      const w = graphemeWidth(segment);
      if (used + w > width - 1) {
        out += "…";
        cut = true;
        break;
      }
      out += segment;
      used += w;
    }
  }
  return out;
}

/** The text cut or filled with spaces to exactly that many columns. */
export function fit(text: string, width: number): string {
  const cut = clip(text, width);
  return cut + " ".repeat(Math.max(0, width - widthOf(cut)));
}

/** The text on as many lines as it needs, broken between words. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && widthOf(line) + 1 + widthOf(word) > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  return [...lines, line];
}

/** A box with a title in its top edge, exactly [width] columns wide, and [height] lines high when given. */
export function panel(
  paint: Paint,
  title: string,
  rows: string[],
  { width, height = rows.length + 2, left = 1, color = LINE }: { width: number; height?: number; left?: number; color?: Color },
): string[] {
  const inside = width - 4;
  const heading = clip(title, inside - 2);
  const edge = (text: string) => paint.fg(color, text);
  const shown = Array.from({ length: Math.max(0, height - 2) }, (_, i) => rows[i] ?? "");
  // Terminals disagree on how wide some scripts and emoji are: going to the column puts the
  // right edge in its place whatever this one thinks.
  const right = `\x1b[${left + width - 1}G`;
  return [
    `${edge("╭─")} ${paint.bold(heading)} ${edge(`${"─".repeat(Math.max(0, inside - 1 - widthOf(heading)))}╮`)}`,
    ...shown.map((row) => `${edge("│")} ${fit(row, inside)} ${right}${edge("│")}`),
    edge(`╰${"─".repeat(width - 2)}╯`),
  ];
}

/** Two blocks of lines next to each other, the left one [leftWidth] columns wide. */
export function sideBySide(leftBlock: string[], rightBlock: string[], leftWidth: number): string[] {
  return Array.from({ length: Math.max(leftBlock.length, rightBlock.length) }, (_, i) => (leftBlock[i] ?? " ".repeat(leftWidth)) + (rightBlock[i] ?? ""));
}

export function progressBar(paint: Paint, done: number, total: number, width: number): string {
  const full = total > 0 ? Math.round((Math.min(done, total) / total) * width) : 0;
  let bar = "";
  for (let i = 0; i < full; i++) bar += paint.fg(mix(AMBER, CRIMSON, i / width), "━");
  return bar + paint.fg(LINE, "─".repeat(width - full));
}

const SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
export function spinnerFrame(tick: number): string {
  return SPINNER[tick % SPINNER.length]!;
}

// ---- Pictures made of pixels: two to a character, one above the other ----

/** The MyTvFlix mark: a screen with a play button, on a stand. */
const MARK = [
  ".###########.",
  "#####.#######",
  "#####..######",
  "#####...#####",
  "#####..######",
  "#####.#######",
  ".###########.",
  "....#####....",
];

const LETTERS: Record<string, string[]> = {
  M: ["##....##", "###..###", "########", "##.##.##", "##....##", "##....##"],
  y: ["......", "......", "##..##", "##..##", ".#####", "....##", ".####."],
  T: ["######", "..##..", "..##..", "..##..", "..##..", "..##.."],
  v: ["......", "......", "##..##", "##..##", ".####.", "..##.."],
  F: ["######", "##....", "#####.", "##....", "##....", "##...."],
  l: ["##", "##", "##", "##", "##", "##"],
  i: ["##", "..", "##", "##", "##", "##"],
  x: ["......", "......", "##..##", ".####.", ".####.", "##..##"],
};

const DIGITS = [
  ["###", "#.#", "#.#", "#.#", "###"],
  [".#.", "##.", ".#.", ".#.", "###"],
  ["###", "..#", "###", "#..", "###"],
  ["###", "..#", "###", "..#", "###"],
  ["#.#", "#.#", "###", "..#", "..#"],
  ["###", "#..", "###", "..#", "###"],
  ["###", "#..", "###", "#.#", "###"],
  ["###", "..#", "..#", "..#", "..#"],
  ["###", "#.#", "###", "#.#", "###"],
  ["###", "#.#", "###", "..#", "###"],
];

/** Lines of ▀, ▄ and █ for a picture whose pixels are "#"; [color] picks each character's colour (none: the terminal's own). */
function pixels(paint: Paint, picture: string[], color: (column: number, line: number) => Color | undefined): string[] {
  const lines: string[] = [];
  for (let y = 0; y < picture.length; y += 2) {
    let line = "";
    for (let x = 0; x < picture[y]!.length; x++) {
      const top = picture[y]![x] === "#";
      const bottom = picture[y + 1]?.[x] === "#";
      const character = top ? (bottom ? "█" : "▀") : bottom ? "▄" : " ";
      const c = character === " " ? undefined : color(x, y / 2);
      line += c ? paint.fg(c, character) : character;
    }
    lines.push(line);
  }
  return lines;
}

function beside(pictures: string[][], gap: number, height: number): string[] {
  return Array.from({ length: height }, (_, y) => pictures.map((p) => p[y] ?? ".".repeat(p[0]!.length)).join(".".repeat(gap)));
}

const WORD = beside([..."MyTvFlix"].map((letter) => LETTERS[letter]!), 1, 7);
const WORD_AT = MARK[0]!.length + 3;
/** Where "Flix" starts: after "MyTv" and the gaps between those letters. */
const FLIX_AT = WORD_AT + [..."MyTv"].reduce((sum, letter) => sum + LETTERS[letter]![0]!.length + 1, 0);
const LOGO = beside([MARK, [".".repeat(WORD[0]!.length), ...WORD]], 3, 8);
export const LOGO_WIDTH = LOGO[0]!.length;

/** The logo with the name, 4 lines high. [shine] is the column a gleam has reached as it passes over it. */
export function logo(paint: Paint, shine?: number): string[] {
  return pixels(paint, LOGO, (x, line) => {
    const inName = x >= WORD_AT;
    if (inName && x < FLIX_AT) return undefined;
    const color = inName ? mix(AMBER, CRIMSON, (x - FLIX_AT) / (LOGO_WIDTH - FLIX_AT)) : AMBER;
    return shine === undefined ? color : mix(color, HIGHLIGHT, 1 - Math.abs(x + line * 2 - shine) / 7);
  });
}

/** A whole number in digits 3 lines high. */
export function bigNumber(paint: Paint, n: number, color: Color): string[] {
  return pixels(paint, beside([...String(n)].map((d) => DIGITS[Number(d)]!), 1, 5), () => color);
}
