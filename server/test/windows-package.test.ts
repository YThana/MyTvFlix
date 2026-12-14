// Ticket #19: the Windows package. The real build (a MyTvFlix.exe with the Server inside,
// ffmpeg.exe next to it, and an installer) runs on Windows; these check on any computer what
// can be: the bundled Server that goes into the exe runs, the exe is made a windowless
// program, and the installer starts the Server at login.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ffmpegBinary } from "../src/probe.js";
import { bundleServer, makeSeaBlob, setWindowsGuiSubsystem } from "../scripts/windows-package-steps.js";
import { addFile, createMediaFolder, type MediaFolder } from "./seam.js";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
let temp: string | undefined;
let mediaFolder: MediaFolder | undefined;

afterEach(async () => {
  if (temp) await rm(temp, { recursive: true, force: true });
  await mediaFolder?.remove();
  temp = undefined;
  mediaFolder = undefined;
});

describe("The Server bundled for MyTvFlix.exe", { timeout: 60_000 }, () => {
  it("is one file that runs the Server, reading a Media Folder with non-English characters", async () => {
    temp = await mkdtemp(join(tmpdir(), "mytvflix-package-"));
    const bundle = join(temp, "main.cjs");
    await bundleServer(bundle);
    mediaFolder = await createMediaFolder([]);
    const folder = join(mediaFolder.path, "D Drive", "தமிழ் படங்கள்");
    await mkdir(folder, { recursive: true });
    await addFile(folder, "விக்ரம் (2022).mkv");

    // Run from its own folder, away from node_modules: everything must be inside it.
    const child = spawn(process.execPath, [bundle, "--port", "0", "--media-folder", folder], {
      cwd: temp,
      env: {
        ...process.env,
        MYTVFLIX_DATA_FOLDER: join(temp, "data"),
        MYTVFLIX_SETTINGS_PORT: "0",
        MYTVFLIX_FFMPEG: ffmpegBinary()!,
      },
    });
    try {
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`No scan:\n${output}`)), 30_000);
        child.stdout.on("data", () => /Library scan finished/.test(output) && (clearTimeout(timer), resolve()));
        child.once("exit", () => reject(new Error(`Exited:\n${output}`)));
      });
      const address = /TV App address: (http:\/\/\S+)/.exec(output)![1]!;

      const { items } = (await (await fetch(`${address}/v1/versions`)).json()) as {
        items: { fileName: string; durationSeconds: number | null }[];
      };

      expect(items).toMatchObject([{ fileName: "விக்ரம் (2022).mkv", durationSeconds: expect.closeTo(1, 0) }]);
    } finally {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await exited;
    }
  });

  it("is turned into a Node single executable application blob", async () => {
    temp = await mkdtemp(join(tmpdir(), "mytvflix-package-"));
    await bundleServer(join(temp, "main.cjs"));

    const blob = await makeSeaBlob(join(temp, "main.cjs"), join(temp, "sea-prep.blob"));

    expect((await stat(blob)).size).toBeGreaterThan(100_000);
  });
});

/** The first bytes of a 64-bit Windows program, as the PE format lays them out. */
function windowsProgramHeader(subsystem: number): Buffer {
  const exe = Buffer.alloc(0x200);
  exe.write("MZ", 0, "latin1");
  exe.writeUInt32LE(0x80, 0x3c); // where the PE header starts
  exe.write("PE\0\0", 0x80, "latin1");
  exe.writeUInt16LE(0x20b, 0x98); // optional header: PE32+
  exe.writeUInt16LE(subsystem, 0x98 + 68);
  return exe;
}

describe("MyTvFlix.exe", () => {
  it("is made a windowless program, so no console window opens at login", () => {
    const exe = windowsProgramHeader(3); // console program, as node.exe is

    setWindowsGuiSubsystem(exe);

    expect(exe.readUInt16LE(0x98 + 68)).toBe(2); // Windows GUI program
  });

  it("refuses a file that is not a Windows program", () => {
    expect(() => setWindowsGuiSubsystem(Buffer.from("\xcf\xfa\xed\xfe not a Windows program", "latin1"))).toThrow(
      /not a Windows program/,
    );
  });
});

/** The entries of an Inno Setup script, by section: each line's `Name: value` parameters. */
async function installerScript(): Promise<Map<string, Record<string, string>[]>> {
  const text = await readFile(join(serverDir, "packaging", "windows", "MyTvFlix.iss"), "utf8");
  const sections = new Map<string, Record<string, string>[]>();
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(";") || line.startsWith("#")) continue;
    const heading = /^\[(\w+)\]$/.exec(line);
    if (heading) {
      section = heading[1]!;
      sections.set(section, []);
      continue;
    }
    const entry: Record<string, string> = {};
    if (section === "Setup") {
      const [key, ...value] = line.split("=");
      entry[key!.trim()] = value.join("=").trim();
    } else {
      for (const part of line.split(/;\s+(?=\w+:)/)) {
        const at = part.indexOf(":");
        entry[part.slice(0, at).trim()] = part.slice(at + 1).trim().replace(/^"(.*)"$/s, "$1").replaceAll('""', '"');
      }
    }
    sections.get(section)?.push(entry);
  }
  return sections;
}

describe("The installer", () => {
  it("installs for the owner only, with no administrator rights", async () => {
    const setup = Object.assign({}, ...(await installerScript()).get("Setup")!);

    expect(setup.PrivilegesRequired).toBe("lowest");
    expect(setup.DefaultDirName).toBe("{autopf}\\MyTvFlix");
  });

  it("installs MyTvFlix.exe with its icon and the Windows ffmpeg next to it", async () => {
    const files = (await installerScript()).get("Files")!.map((f) => f.Source);

    expect(files).toEqual(expect.arrayContaining(["{#AppFiles}\\MyTvFlix.exe", "{#AppFiles}\\mytvflix.ico", "{#AppFiles}\\ffmpeg.exe"]));
  });

  it("starts the Server in the background at Windows login, until uninstalled", async () => {
    const registry = (await installerScript()).get("Registry")!;

    expect(registry).toContainEqual(
      expect.objectContaining({
        Root: "HKCU",
        Subkey: "Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        ValueType: "string",
        ValueName: "MyTvFlix",
        ValueData: '"{app}\\MyTvFlix.exe" --background',
        Flags: "uninsdeletevalue",
      }),
    );
  });

  it("starts the Server and opens its settings page after installing, and from the Start menu", async () => {
    const script = await installerScript();

    expect(script.get("Run")).toContainEqual(
      expect.objectContaining({ Filename: "{app}\\MyTvFlix.exe", Parameters: "--background --open-settings" }),
    );
    expect(script.get("Icons")).toContainEqual(
      expect.objectContaining({ Filename: "{app}\\MyTvFlix.exe", Parameters: "--background --open-settings" }),
    );
  });

  it("asks any running MyTvFlix Server (including one from npm) to quit before installing (#14)", async () => {
    const text = await readFile(join(serverDir, "packaging", "windows", "MyTvFlix.iss"), "utf8");

    expect(text).toContain("http://127.0.0.1:8800/api/quit");
    expect(text).toContain("/F /IM MyTvFlix.exe");
  });
});
