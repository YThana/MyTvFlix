// Checks what `npm publish` would put on npm, without publishing: run by CI and before a release.
//
//   npm run check:pack
//
// The package must hold the built `mytvflix` command and nothing else of the source tree (no tests,
// no data, no secrets), and the command in it must run.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const serverDir = fileURLToPath(new URL("..", import.meta.url));

/** The only files the package may hold; the first two it must. */
const REQUIRED = ["dist/mytvflix.js", "package.json"];
const ALLOWED = new Set([...REQUIRED, "README.md", "LICENSE"]);

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const { stdout } = await run(npm, ["pack", "--dry-run", "--json"], { cwd: serverDir, shell: process.platform === "win32" });
const [pack] = JSON.parse(stdout) as { name: string; version: string; files: { path: string }[] }[];
const files = pack!.files.map((f) => f.path);

const problems = [
  ...REQUIRED.filter((f) => !files.includes(f)).map((f) => `missing ${f}`),
  ...files.filter((f) => !ALLOWED.has(f)).map((f) => `should not be in the package: ${f}`),
];
if (problems.length > 0) {
  console.error(`The npm package ${pack!.name}@${pack!.version} is wrong:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

const { stdout: help } = await run(process.execPath, [join(serverDir, "dist", "mytvflix.js"), "--help"]);
if (!/mytvflix/i.test(help)) {
  console.error(`dist/mytvflix.js --help printed something unexpected:\n${help}`);
  process.exit(1);
}
console.log(`npm package ${pack!.name}@${pack!.version}: ${files.join(", ")}; the command runs.`);
