import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** The Server's per-user app-data folder: where it keeps what must survive a restart. */
export function defaultDataFolder(): string {
  if (process.platform === "win32") {
    return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "MyTvFlix");
  }
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "MyTvFlix");
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "mytvflix");
}

/**
 * The Server's id: created once, then kept in the data folder. The TV App remembers the
 * Server by this id rather than by its IP address, which can change after a restart.
 */
export async function loadServerId(dataFolder: string): Promise<string> {
  const file = join(dataFolder, "server-id");
  const existing = await readFile(file, "utf8").then((text) => text.trim(), () => "");
  if (existing) return existing;
  const id = randomUUID();
  await mkdir(dataFolder, { recursive: true });
  await writeFile(file, `${id}\n`);
  return id;
}
