// Writes to the terminal from a thread of its own. Writing to a terminal waits while the terminal
// is paused (Ctrl+S, or text being selected in a Windows console window). On the Server's own
// thread, that would stop the movie on the TV too.
import { Worker } from "node:worker_threads";

// Plain JavaScript, given to the thread as text: the npm bundle and the Windows program are one file each.
const WRITER = `
const { parentPort, workerData } = require("node:worker_threads");
const terminal = new (require("node:tty").WriteStream)(workerData.fd);
const busy = new Int32Array(workerData.busy);
parentPort.on("message", (text) => terminal.write(text, () => {
  Atomics.store(busy, 0, 0);
  Atomics.notify(busy, 0);
}));
`;

/** How long closing waits for a picture still being written, so it can't land after the terminal is given back. */
const LAST_WRITE_MS = 250;

export class TerminalWriter {
  private readonly busy = new Int32Array(new SharedArrayBuffer(4));
  private readonly worker: Worker;

  constructor(fd: number) {
    this.worker = new Worker(WRITER, { eval: true, execArgv: [], workerData: { fd, busy: this.busy.buffer } });
    this.worker.unref();
  }

  /** Writes the text, unless the terminal is still busy with the last one: then false, and it is dropped. */
  write(text: string): boolean {
    if (Atomics.compareExchange(this.busy, 0, 0, 1) !== 0) return false;
    this.worker.postMessage(text);
    return true;
  }

  /** Stops writing. What the caller writes to the terminal afterwards comes last. */
  close(): void {
    Atomics.wait(this.busy, 0, 1, LAST_WRITE_MS);
    void this.worker.terminate();
  }
}
