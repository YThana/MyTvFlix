// The QR code that opens the Web App on a phone or tablet: for the settings page, and for the terminal.
import { encode, renderSVG } from "uqr";
import type { Paint } from "./term.js";

/** Empty squares around it, which a camera needs to tell it from what is next to it. */
const BORDER = 2;

export function qrSvg(text: string): string {
  return renderSVG(text, { border: BORDER, pixelSize: 8 });
}

/** The code as lines of a terminal, two rows of squares to a line: always dark on light, whatever the terminal's colours. */
export function qrLines(paint: Paint, text: string): string[] {
  const { data } = encode(text, { border: BORDER });
  const lines: string[] = [];
  for (let y = 0; y < data.length; y += 2) {
    const squares = data[y]!.map((top, x) => {
      const bottom = data[y + 1]?.[x] ?? false;
      return top ? (bottom ? "█" : "▀") : bottom ? "▄" : " ";
    });
    lines.push(paint.darkOnLight(squares.join("")));
  }
  return lines;
}
