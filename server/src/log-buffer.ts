// The Server's recent log, kept in memory for the dashboard's Log section, whether the log
// goes to the console or (with --background) to server.log.
import { format } from "node:util";

const KEEP_LINES = 200;

export class LogBuffer {
  private readonly lines: string[] = [];

  constructor(private readonly keep = KEEP_LINES) {}

  add(line: string): void {
    this.lines.push(...line.split("\n"));
    if (this.lines.length > this.keep) this.lines.splice(0, this.lines.length - this.keep);
  }

  /** Oldest first. */
  recent(): string[] {
    return [...this.lines];
  }
}

/**
 * From now on, everything logged with console.log/info/warn/error is also kept in the buffer (with
 * the time). While [alsoPrint] says no (the live monitor has the terminal), it is only kept there.
 */
export function keepConsoleIn(buffer: LogBuffer, alsoPrint: () => boolean = () => true): void {
  for (const method of ["log", "info", "warn", "error"] as const) {
    const original = console[method];
    console[method] = (...args: unknown[]) => {
      buffer.add(`${new Date().toISOString()} ${format(...args)}`);
      if (alsoPrint()) original(...args);
    };
  }
}
