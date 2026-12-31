// The live monitor: the Server full screen in the terminal, following what it does. `mytvflix start`
// shows it around the Server it runs, and `mytvflix monitor` around one already running. Like the
// other commands, it learns everything from the Server's settings port (see control.ts and ADR 0006).
import { allowedBrowsers, inviteBrowser, serverState, settingsUrl, type Invitation, type RunningStatus } from "./control.js";
import type { CheckResult } from "./doctor.js";
import type { KeepAwakeStatus } from "./keep-awake.js";
import { checkLines, connectRows, folderRows, headline, libraryRows, logRows, tvRows } from "./panels.js";
import { qrLines } from "./qr-code.js";
import type { RecentTv } from "./recent-tvs.js";
import type { MediaFolderStatus } from "./settings.js";
import { AMBER, clip, CRIMSON, GREEN, logo, LOGO_WIDTH, MUTED, Paint, panel, plain, sideBySide, spinnerFrame, widthOf, wrap } from "./term.js";
import { TerminalWriter } from "./terminal-writer.js";
import { openInBrowser } from "./tray.js";

export type MonitorData = {
  status: RunningStatus;
  tvs: RecentTv[];
  log: string[];
  folders: MediaFolderStatus[];
  /** TVs, phones and tablets waiting to be allowed. */
  asking: { name: string; code: string }[];
  /** The phones and tablets allowed to use the Web App. */
  browsers?: { id: string; name: string }[];
  awake?: KeepAwakeStatus;
};

/** Everything the screen shows. */
export type MonitorView = {
  data: MonitorData;
  settingsPort: number;
  /** Whether this program runs the Server, so that quitting stops it. */
  runsServer: boolean;
  /** The Server doesn't answer any more; [data] is what it last said. */
  lost: boolean;
  confirmingStop: boolean;
  /** The doctor's checks, once asked for; undefined shows the Server. */
  doctor?: { checks: CheckResult[] | "running" | "failed"; scroll: number };
  /** The QR code for a phone or tablet, once asked for; `before` is who was allowed then. */
  phone?: { invitation: Invitation | "asking" | { failed: string }; before: string[] };
  /** Counts the pictures drawn, for what moves. */
  tick: number;
  /** The column the logo's gleam has reached, while it passes. */
  shine?: number;
  now: number;
};

/** The screen as lines: never more than [rows], none wider than [columns]. */
export function drawMonitor(paint: Paint, view: MonitorView, { columns, rows }: { columns: number; rows: number }): string[] {
  const lines = heading(paint, view, columns, rows);
  const left = heightBelow(lines, rows);
  lines.push(...(view.phone
      ? phonePanel(paint, view, view.phone, columns, left)
      : view.doctor
        ? doctorPanel(paint, view.doctor, view.tick, columns, left)
        : serverPanels(paint, view, columns, left)));
  const body = lines.slice(0, Math.max(0, rows - 1));
  while (body.length < rows - 1) body.push("");
  return [...body, keys(paint, view, columns)].map((line) => clip(line, columns));
}

function heading(paint: Paint, view: MonitorView, columns: number, rows: number): string[] {
  const withLogo = columns > LOGO_WIDTH + 1 && rows >= (view.phone ? 28 : 23); // the QR code needs the height
  return [
    ...(withLogo ? logo(paint, view.shine).map((line) => ` ${line}`) : []),
    ` ${withLogo ? "" : `${paint.bold(paint.fg(AMBER, "▶ MyTvFlix"))}  `}${headline(paint, view.data.status, view.lost)}`,
    ...notices(paint, view),
  ];
}

/** The lines left for panels under the heading: the last line of the screen has the keys. */
function heightBelow(top: string[], rows: number): number {
  return rows - top.length - 1;
}

/** What the person at the computer should know or do now. */
function notices(paint: Paint, { data, lost }: MonitorView): string[] {
  const update = data.status.update;
  return [
    ...(lost ? [paint.bold(paint.fg(CRIMSON, " This is what the Server last said. Waiting for it to come back…"))] : []),
    ...data.asking.map((tv) => ` ${paint.bold(paint.fg(AMBER, `? ${plain(tv.name)} asks to watch, with code ${plain(tv.code)}.`))} Press o to allow or deny it.`),
    ...(update?.available && update.latest ? [` ${paint.fg(AMBER, "↑")} MyTvFlix ${plain(update.latest.version)} is out. ${plain(update.instructions)}`] : []),
  ];
}

function serverPanels(paint: Paint, { data, settingsPort, tick, now }: MonitorView, columns: number, height: number): string[] {
  const twoColumns = columns >= 76;
  const leftWidth = twoColumns ? Math.floor(columns / 2) : columns;
  const rightWidth = twoColumns ? columns - leftWidth : columns;
  const connect = connectRows(paint, data.status, settingsPort, data.awake, `press ${paint.bold(paint.fg(AMBER, "p"))} for a QR code to scan`);
  const library = libraryRows(paint, data.status, rightWidth - 4, tick);
  const listRows = height >= 24 ? 4 : height >= 19 ? 3 : 2;
  const tvs = tvRows(paint, data.tvs, now, listRows);
  const folders = folderRows(paint, data.folders, rightWidth - 4, listRows);

  // The panels in the order they matter; what doesn't fit in a small window is left out.
  const blocks: string[][] = [];
  if (twoColumns) {
    const pair = (a: [string, string[]], b: [string, string[]]) => {
      const tall = Math.max(a[1].length, b[1].length) + 2;
      return sideBySide(panel(paint, a[0], a[1], { width: leftWidth, height: tall }), panel(paint, b[0], b[1], { width: rightWidth, height: tall, left: leftWidth + 1 }), leftWidth);
    };
    blocks.push(pair(["Watch", connect], ["Library", library]), pair(["TVs", tvs], ["Media Folders", folders]));
  } else {
    blocks.push(
      panel(paint, "Watch", connect, { width: columns }),
      panel(paint, "Library", library, { width: columns }),
      panel(paint, "TVs", tvs, { width: columns }),
      panel(paint, "Media Folders", folders, { width: columns }),
    );
  }
  const lines: string[] = [];
  for (const block of blocks) if (lines.length + block.length <= height) lines.push(...block);
  const rest = height - lines.length;
  if (rest >= 3) lines.push(...panel(paint, "Activity", logRows(paint, data.log, rest - 2), { width: columns, height: rest }));
  return lines;
}

function phonePanel(paint: Paint, view: MonitorView, { invitation, before }: NonNullable<MonitorView["phone"]>, columns: number, height: number): string[] {
  const connected = view.data.browsers?.find((device) => !before.includes(device.id));
  const show = (rows: string[]) => panel(paint, "Connect a phone or tablet", rows, { width: columns, height, color: AMBER });
  if (connected) return show([`${paint.fg(GREEN, "✓")} ${paint.bold(plain(connected.name))} is connected: it can watch now.`, "", paint.fg(MUTED, "Press p to connect another one.")]);
  if (invitation === "asking") return show([`${paint.fg(AMBER, spinnerFrame(view.tick))} Making a QR code…`]);
  if ("failed" in invitation) return show([paint.fg(CRIMSON, plain(invitation.failed))]);
  if (Date.parse(invitation.expiresAt) <= view.now) return show([paint.fg(AMBER, "! That QR code ran out. Press p for a new one.")]);

  const code = qrLines(paint, invitation.url);
  const codeWidth = widthOf(code[0]!);
  const text = (width: number) =>
    [
      paint.bold("Point the camera of your iPad or phone at it."),
      "It opens MyTvFlix and lets that device in, with no code to type.",
      "",
      ...(width > 0 ? ["It must be on this Wi-Fi. The QR code works once, for 10 minutes."] : []),
    ].flatMap((line) => wrap(line, Math.max(20, width)));
  const beside = columns - 4 - codeWidth - 2;
  if (code.length <= height - 2 && beside >= 24) return show(sideBySide(code, ["", ...text(beside)].map((line) => `  ${line}`), codeWidth));
  const under = text(columns - 4).slice(0, 2);
  if (code.length + under.length <= height - 2 && codeWidth <= columns - 4) return show([...code, ...under]);
  return show(["This window is too small for the QR code: make it bigger,", `or open ${plain(invitation.address)} on the device.`]);
}

function doctorPanel(paint: Paint, { checks, scroll }: NonNullable<MonitorView["doctor"]>, tick: number, columns: number, height: number): string[] {
  const content =
    checks === "running"
      ? [`${paint.fg(AMBER, spinnerFrame(tick))} Checking what stops the TV finding or playing from the Server…`]
      : checks === "failed"
        ? [paint.fg(CRIMSON, "The Server didn't answer the Doctor. Press d to try again.")]
        : checkLines(paint, checks, columns - 4);
  const from = Math.min(scroll, lastScroll(content.length, height));
  const more = content.length > height - 2 ? ` (${from + 1}–${Math.min(content.length, from + height - 2)} of ${content.length} lines, ↑ ↓)` : "";
  return panel(paint, `Doctor${more}`, content.slice(from), { width: columns, height, color: AMBER });
}

function lastScroll(lines: number, height: number): number {
  return Math.max(0, lines - (height - 2));
}

function keys(paint: Paint, { confirmingStop, runsServer, doctor, phone }: MonitorView, columns: number): string {
  const key = (name: string, does: string) => `${paint.bold(paint.fg(AMBER, name))} ${paint.fg(MUTED, does)}`;
  if (confirmingStop) {
    const answers = `${key("y", "Stop")}   ${key("n", "Keep it running")}`;
    const full = ` ${paint.bold("Stop the Server? TVs can't watch until it starts again.")}   ${answers}`;
    // In a narrow window the keys matter more than the reason.
    return widthOf(full) <= columns ? full : ` ${paint.bold("Stop the Server?")}   ${answers}`;
  }
  return ` ${[
    key("o", "Open settings"),
    key("p", phone ? "New QR code" : "Connect a phone"),
    ...(doctor && !phone ? [key("d", "Check again")] : [key("d", "Doctor")]),
    ...(doctor || phone ? [key("esc", "Back")] : []),
    key("q", runsServer ? "Stop the Server" : "Close (the Server keeps running)"),
  ].join("   ")}`;
}

/** Whether this terminal can show the live monitor: someone is there, and it can be drawn on. */
export function canMonitor(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY) && process.env.TERM !== "dumb" && !process.env.CI;
}

const POLL_MS = 1_000;
const FRAME_MS = 80;
/** The gleam passes over the logo this many columns per picture. */
const SHINE_STEP = 2;

export type Monitor = {
  /** Gives the terminal back as it was. */
  close(): void;
};

/**
 * Shows the monitor until it is closed. Quitting (q, or Ctrl+C) calls [onQuit]; when this program
 * runs the Server, q asks first.
 */
export function openMonitor({
  data,
  settingsPort,
  runsServer,
  onQuit,
}: {
  data: MonitorData;
  settingsPort: number;
  runsServer: boolean;
  onQuit: () => void;
}): Monitor {
  const { stdin: input, stdout: output } = process;
  const paint = new Paint(output.getColorDepth());
  const view: MonitorView = { data, settingsPort, runsServer, lost: false, confirmingStop: false, tick: 0, shine: 0, now: Date.now() };
  const size = () => ({ columns: output.columns || 80, rows: output.rows || 24 });
  const writer = new TerminalWriter(1);
  let open = true;

  const draw = () => {
    if (!open) return;
    view.now = Date.now();
    const lines = drawMonitor(paint, view, size());
    // Drawn over the last picture in one go (2026: terminals that can, show it only when complete),
    // each line cleared to its end, so nothing flickers. A picture is skipped while the terminal is
    // busy with the last one; the next one makes up for it.
    writer.write(`\x1b[?2026h\x1b[H${lines.map((line) => `${line}\x1b[K`).join("\r\n")}\x1b[J\x1b[?2026l`);
  };
  // Pictures are only drawn often while something moves; otherwise once a second, as news comes in.
  const animate = setInterval(() => {
    const moving = view.shine !== undefined || data.status.scanning || data.status.intros.checking !== null || view.doctor?.checks === "running";
    if (!moving) return;
    view.tick++;
    if (view.shine !== undefined && (view.shine += SHINE_STEP) > LOGO_WIDTH + 14) view.shine = undefined;
    draw();
  }, FRAME_MS);

  let polling = false;
  const poll = setInterval(async () => {
    if (polling) return;
    polling = true;
    const latest = await readMonitorData(settingsPort).catch(() => undefined);
    polling = false;
    view.lost = latest === undefined;
    if (latest) data = view.data = latest;
    draw();
  }, POLL_MS);

  const runDoctor = async () => {
    if (view.doctor?.checks === "running") return;
    view.phone = undefined;
    const asked = (view.doctor = { checks: "running", scroll: 0 } as NonNullable<MonitorView["doctor"]>);
    draw();
    const answer = await getJson<{ checks: CheckResult[] }>(settingsPort, "/api/doctor", 60_000).catch(() => undefined);
    asked.checks = answer?.checks ?? "failed";
    draw();
  };
  const connectPhone = async () => {
    if (view.phone?.invitation === "asking") return;
    const asked: NonNullable<MonitorView["phone"]> = (view.phone = { invitation: "asking", before: (view.data.browsers ?? []).map((device) => device.id) });
    draw();
    try {
      asked.before = (await allowedBrowsers(settingsPort)).map((device) => device.id);
      asked.invitation = await inviteBrowser(settingsPort);
    } catch (error) {
      asked.invitation = { failed: (error as Error).message };
    }
    draw();
  };
  const scroll = (by: number) => {
    if (!view.doctor || !Array.isArray(view.doctor.checks)) return;
    const { columns, rows } = size();
    const lines = checkLines(paint, view.doctor.checks, columns - 4).length;
    const last = lastScroll(lines, heightBelow(heading(paint, view, columns, rows), rows));
    view.doctor.scroll = Math.min(Math.max(0, view.doctor.scroll + by), last);
  };

  const onKey = (chunk: Buffer) => {
    const key = chunk.toString("utf8");
    if (key === "\x03") return onQuit(); // Ctrl+C, which arrives as a key here
    if (view.confirmingStop) {
      if (key.toLowerCase() === "y") return onQuit();
      view.confirmingStop = false;
    } else if (key === "q" || key === "Q") {
      if (!runsServer) return onQuit();
      view.confirmingStop = true;
    } else if (key === "o" || key === "O") openInBrowser(settingsUrl(settingsPort));
    else if (key === "d" || key === "D") return void runDoctor();
    else if (key === "p" || key === "P") return void connectPhone();
    else if (key === "\x1b") view.doctor = view.phone = undefined;
    else if (key === "\x1b[A" || key === "\x1bOA") scroll(-1);
    else if (key === "\x1b[B" || key === "\x1bOB") scroll(1);
    draw();
  };

  const close = () => {
    if (!open) return;
    open = false;
    clearInterval(animate);
    clearInterval(poll);
    input.off("data", onKey);
    output.off("resize", draw);
    process.off("exit", close);
    if (input.isTTY) input.setRawMode(false);
    input.pause();
    writer.close();
    output.write("\x1b[?25h\x1b[?1049l");
  };

  // The other screen, so what was in the terminal before is back afterwards; no cursor.
  output.write("\x1b[?1049h\x1b[?25l");
  input.setRawMode(true);
  input.resume();
  input.on("data", onKey);
  output.on("resize", draw);
  process.on("exit", close); // however the program ends
  draw();
  return { close };
}

/** What the running Server says now; undefined when it doesn't answer. */
export async function readMonitorData(settingsPort: number): Promise<MonitorData | undefined> {
  const state = await serverState(settingsPort);
  if (state.state !== "running") return undefined;
  const [settings, tvs, log, approval, awake] = await Promise.all([
    getJson<{ mediaFolders: MediaFolderStatus[] }>(settingsPort, "/api/settings"),
    getJson<{ items: RecentTv[] }>(settingsPort, "/api/tvs"),
    getJson<{ lines: string[] }>(settingsPort, "/api/log"),
    getJson<{ pending: { name: string; code: string }[]; approved: { id: string; name: string; kind?: string }[] }>(settingsPort, "/api/approved-tvs"),
    getJson<KeepAwakeStatus>(settingsPort, "/api/keep-awake"),
  ]);
  return {
    status: state.status,
    folders: settings?.mediaFolders ?? [],
    tvs: tvs?.items ?? [],
    log: log?.lines ?? [],
    asking: approval?.pending ?? [],
    browsers: approval?.approved.filter((device) => device.kind === "browser"),
    awake,
  };
}

/** A GET on the settings port; undefined when this Server doesn't have it. */
async function getJson<T>(settingsPort: number, path: string, withinMs = 5_000): Promise<T | undefined> {
  const response = await fetch(`http://127.0.0.1:${settingsPort}${path}`, { signal: AbortSignal.timeout(withinMs) });
  return response.ok ? ((await response.json()) as T) : undefined;
}
