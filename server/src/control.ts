// Talks to the Server running on this computer through its settings port (127.0.0.1 only):
// `mytvflix status`, `stop` and `open` use it. See settings-page.ts for the endpoints.
import type { ServerInfo } from "./settings-page.js";
import type { LibraryStatus } from "./settings.js";
import type { UpdateStatus } from "./updates.js";

/** What the running Server says about itself; `update` is null when it doesn't check for new versions (absent from older Servers). */
export type RunningStatus = LibraryStatus & { server: ServerInfo; update?: UpdateStatus | null };

/** What answers on the settings port. */
export type ServerState =
  | { state: "running"; status: RunningStatus }
  | { state: "stopped" }
  /** Something answers, but it is not a MyTvFlix Server this command can talk to. */
  | { state: "other"; detail: string };

const ANSWER_WITHIN_MS = 5_000;

export function settingsUrl(settingsPort: number): string {
  return `http://localhost:${settingsPort}`;
}

/** Whether the Server runs on this computer with its settings page on that port, and how it is doing. */
export async function serverState(settingsPort: number): Promise<ServerState> {
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${settingsPort}/api/status`, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
  } catch (error) {
    if (isRefused(error)) return { state: "stopped" };
    return { state: "other", detail: `Port ${settingsPort} doesn't answer as the MyTvFlix Server would (${messageOf(error)}).` };
  }
  const body = (await response.json().catch(() => undefined)) as Partial<RunningStatus> | undefined;
  if (response.ok && typeof body?.server?.version === "string") return { state: "running", status: body as RunningStatus };
  return {
    state: "other",
    detail:
      `Something answers on port ${settingsPort}, but it is not a MyTvFlix Server this command can talk to. ` +
      `If it is an older MyTvFlix Server, stop it where it runs (Ctrl+C in its Terminal, or Quit on its icon).`,
  };
}

/** Asks the running Server to stop. Resolves once it has stopped; false if it didn't within the time given. */
export async function stopServer(settingsPort: number, { waitMs = 15_000 } = {}): Promise<boolean> {
  const response = await fetch(`http://127.0.0.1:${settingsPort}/api/quit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
  });
  if (response.status !== 202) throw new Error(`The Server refused to stop (HTTP ${response.status}).`);
  return waitFor(async () => (await serverState(settingsPort)).state === "stopped", waitMs);
}

/** A QR code's address, which lets one phone or tablet into the Web App (see approved-tvs.ts). */
export type Invitation = { url: string; address: string; expiresAt: string };

export async function inviteBrowser(settingsPort: number): Promise<Invitation> {
  const response = await fetch(`http://127.0.0.1:${settingsPort}/api/web-app/invitation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
  });
  if (response.status === 404) throw new Error("This Server is from before the Web App: update it with mytvflix update, or restart it.");
  const body = (await response.json()) as Invitation & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The Server refused (HTTP ${response.status}).`);
  return body;
}

/** The phones and tablets allowed to use the Web App. */
export async function allowedBrowsers(settingsPort: number): Promise<{ id: string; name: string }[]> {
  const response = await fetch(`http://127.0.0.1:${settingsPort}/api/approved-tvs`, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
  const body = (await response.json()) as { approved?: { id: string; name: string; kind?: string }[] };
  return (body.approved ?? []).filter((device) => device.kind === "browser");
}

/** Waits until the Server answers on its settings port; false if it didn't within the time given. */
export function waitUntilRunning(settingsPort: number, waitMs: number): Promise<boolean> {
  return waitFor(async () => (await serverState(settingsPort)).state === "running", waitMs);
}

/** A few lines for people: is it running, where the TV App finds it, and the Library. */
export function describeStatus(status: RunningStatus, settingsPort: number): string {
  const { server } = status;
  const lines = [`MyTvFlix Server ${server.version} is running as "${server.name}" (process ${server.pid}).`];
  for (const address of server.tvAppAddresses) lines.push(`TV App address: ${address}`);
  // Not said by a Server from before the Web App.
  if (server.webAppAddresses?.[0]) lines.push(`Phones and tablets: ${server.webAppAddresses[0]} (in the browser; mytvflix qr shows a code to scan)`);
  if (server.tvAppAddresses.length === 0) lines.push("TV App address: none (this computer isn't on a network)");
  lines.push(`Settings: ${settingsUrl(settingsPort)} (opens only on this computer)`);
  lines.push(
    `Library: ${count(status.movies, "Movie")}, ${count(status.series, "Series", "Series")}, ${count(status.episodes, "Episode")}` +
      (status.titlesWithoutMatch > 0 ? ` (${count(status.titlesWithoutMatch, "Title")} without a Match)` : ""),
  );
  if (status.scanning) {
    const progress = status.scanProgress;
    lines.push(progress ? `Scanning the Media Folders: ${progress.filesRead} of ${progress.filesFound} files read` : "Scanning the Media Folders");
  }
  const update = status.update;
  if (update?.available && update.latest) {
    lines.push(`Update: MyTvFlix ${update.latest.version} is out (this is ${update.current}). ${update.instructions}`);
  }
  return lines.join("\n");
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

async function waitFor(done: () => Promise<boolean>, waitMs: number): Promise<boolean> {
  const until = Date.now() + waitMs;
  for (;;) {
    if (await done()) return true;
    if (Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

function isRefused(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string; errors?: { code?: string }[] } }).cause;
  if (cause?.code === "ECONNREFUSED") return true;
  return Array.isArray(cause?.errors) && cause.errors.some((e) => e?.code === "ECONNREFUSED");
}

function messageOf(error: unknown): string {
  const cause = (error as { cause?: Error }).cause;
  return (cause ?? (error as Error)).message ?? String(error);
}
