// Steps of the Windows package build (see build-windows-package.ts, which runs them on Windows).
//
// The Server becomes a Node single executable application (SEA): the whole Server bundled
// into one CommonJS file, turned into a blob and injected into a copy of node.exe, named
// MyTvFlix.exe. ffmpeg.exe ships next to it. Inno Setup then makes the installer.
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

const run = promisify(execFile);

export const serverDir = fileURLToPath(new URL("..", import.meta.url));

/** Bundles the Server (src/main.ts and every package it uses) into one CommonJS file. */
export async function bundleServer(outfile: string): Promise<void> {
  await build({
    entryPoints: [join(serverDir, "src", "main.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    outfile,
    logLevel: "warning",
  });
}

/**
 * Turns the bundled Server into a SEA blob with the running node (it must be the same
 * Node version as the node.exe the blob is injected into).
 */
export async function makeSeaBlob(bundle: string, blob: string): Promise<string> {
  const config = join(dirname(blob), "sea-config.json");
  await mkdir(dirname(blob), { recursive: true });
  await writeFile(
    config,
    JSON.stringify(
      { main: bundle, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false },
      null,
      2,
    ),
  );
  await run(process.execPath, ["--experimental-sea-config", config]);
  return blob;
}

/** The sentinel Node's SEA support looks for, to inject the blob with postject. */
export const SEA_FUSE = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";

/** Injects the SEA blob into a copy of node (node.exe on Windows). */
export async function injectSeaBlob(exe: string, blob: string): Promise<void> {
  const { inject } = await import("postject");
  await inject(exe, "NODE_SEA_BLOB", await readFile(blob), {
    sentinelFuse: SEA_FUSE,
    ...(process.platform === "darwin" ? { machoSegmentName: "NODE_SEA" } : {}),
  });
}

const IMAGE_SUBSYSTEM_WINDOWS_GUI = 2;
const IMAGE_SUBSYSTEM_WINDOWS_CUI = 3;

/**
 * Makes a Windows program (node.exe is a console program) a windowless one, so starting
 * it at login opens no console window. Node then writes console output nowhere; the
 * Server started with --background logs to a file instead.
 * Changes the Subsystem field of the PE optional header in place.
 */
export function setWindowsGuiSubsystem(exe: Buffer): void {
  const notWindows = () => new Error("This is not a Windows program (no PE header).");
  if (exe.length < 0x40 || exe.toString("latin1", 0, 2) !== "MZ") throw notWindows();
  const pe = exe.readUInt32LE(0x3c);
  if (pe + 24 + 70 > exe.length || exe.toString("latin1", pe, pe + 4) !== "PE\0\0") throw notWindows();
  const optionalHeader = pe + 24;
  const magic = exe.readUInt16LE(optionalHeader);
  if (magic !== 0x10b && magic !== 0x20b) throw notWindows();
  const subsystemAt = optionalHeader + 68; // the same place in PE32 and PE32+
  const subsystem = exe.readUInt16LE(subsystemAt);
  if (subsystem !== IMAGE_SUBSYSTEM_WINDOWS_CUI && subsystem !== IMAGE_SUBSYSTEM_WINDOWS_GUI) {
    throw new Error(`Unexpected Windows subsystem ${subsystem}.`);
  }
  exe.writeUInt16LE(IMAGE_SUBSYSTEM_WINDOWS_GUI, subsystemAt);
}
