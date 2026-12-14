// Builds the Windows package of the Server. Run ON WINDOWS (x64) with Node 24, in server/:
//
//   npm ci                     (ffmpeg-static fetches the Windows ffmpeg.exe here)
//   npm run package:windows
//
// Makes dist\windows\app\ (MyTvFlix.exe + ffmpeg.exe: runs as is, from any folder) and, if
// Inno Setup 6 is installed (winget install JRSoftware.InnoSetup), the installer
// dist\windows\MyTvFlix-Setup-<version>.exe.
//
// MyTvFlix.exe is a copy of the node.exe running this script with the Server injected
// (a Node single executable application), so it has this Node's version.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { bundleServer, injectSeaBlob, makeSeaBlob, serverDir, setWindowsGuiSubsystem } from "./windows-package-steps.js";

const run = promisify(execFile);

if (process.platform !== "win32" || process.arch !== "x64") {
  console.error(
    "Build the Windows package on Windows (x64): MyTvFlix.exe is made from the node.exe that runs\n" +
      "this script, and `npm ci` there fetches the Windows ffmpeg.exe. See docs/development.md (Windows package).",
  );
  process.exit(1);
}
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 24) {
  console.error(`Node 24 or newer is needed (this is ${process.version}).`);
  process.exit(1);
}

const pkg = JSON.parse(await readFile(join(serverDir, "package.json"), "utf8")) as { version: string };
const out = join(serverDir, "dist", "windows");
const app = join(out, "app");
const exe = join(app, "MyTvFlix.exe");

await rm(out, { recursive: true, force: true });
await mkdir(app, { recursive: true });

console.log(`1/5 Bundling the Server (Node ${process.version})`);
const bundle = join(out, "main.cjs");
await bundleServer(bundle);
const blob = await makeSeaBlob(bundle, join(out, "sea-prep.blob"));

console.log("2/5 Making MyTvFlix.exe");
await copyFile(process.execPath, exe);
await injectSeaBlob(exe, blob);
const program = await readFile(exe);
setWindowsGuiSubsystem(program);
await writeFile(exe, program);
await copyFile(join(serverDir, "packaging", "windows", "mytvflix.ico"), join(app, "mytvflix.ico"));

console.log("3/5 Adding ffmpeg.exe");
const ffmpegStatic = join(serverDir, "node_modules", "ffmpeg-static");
const ffmpeg = process.env.MYTVFLIX_FFMPEG || join(ffmpegStatic, "ffmpeg.exe");
const header = existsSync(ffmpeg) ? (await readFile(ffmpeg)).subarray(0, 2).toString("latin1") : "";
if (header !== "MZ") {
  console.error(`No Windows ffmpeg.exe at ${ffmpeg}. Run \`npm ci\` in server\\ on this Windows computer first.`);
  process.exit(1);
}
await copyFile(ffmpeg, join(app, "ffmpeg.exe"));
for (const file of ["ffmpeg.LICENSE", "ffmpeg.README"]) {
  if (existsSync(join(ffmpegStatic, file))) await copyFile(join(ffmpegStatic, file), join(app, file));
}

console.log("4/5 Checking that MyTvFlix.exe starts");
// A windowless program prints nothing, so this only checks that it runs and exits cleanly.
await run(exe, ["--help"], { windowsHide: true, timeout: 30_000 });

console.log("5/5 Making the installer");
const iscc = innoSetupCompiler();
if (!iscc) {
  console.log(
    `Inno Setup 6 was not found, so there is no installer. The folder ${app} runs as is;\n` +
      "to make the installer, install Inno Setup 6 (winget install JRSoftware.InnoSetup) and run this again.",
  );
  process.exit(0);
}
await run(iscc, [
  `/DAppVersion=${pkg.version}`,
  `/DAppFiles=${app}`,
  `/O${out}`,
  join(serverDir, "packaging", "windows", "MyTvFlix.iss"),
]);
console.log(`Installer: ${join(out, `MyTvFlix-Setup-${pkg.version}.exe`)}`);

function innoSetupCompiler(): string | undefined {
  const candidates = [
    process.env.ISCC,
    process.env["ProgramFiles(x86)"] && join(process.env["ProgramFiles(x86)"], "Inno Setup 6", "ISCC.exe"),
    process.env.ProgramFiles && join(process.env.ProgramFiles, "Inno Setup 6", "ISCC.exe"),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs", "Inno Setup 6", "ISCC.exe"),
  ];
  return candidates.find((path): path is string => !!path && existsSync(path));
}
