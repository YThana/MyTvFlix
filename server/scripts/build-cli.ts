// Builds the `mytvflix` command that the npm package ships: the Server's own code bundled
// into one ES module, dist/mytvflix.js. The packages it uses (mDNS, ffmpeg) stay outside the
// bundle as dependencies, so npm installs them (and ffmpeg-static fetches its ffmpeg).
// Run by `npm run build`, and by npm itself before `npm pack` and `npm publish`.
import { chmod, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
export const CLI_BUNDLE = join(serverDir, "dist", "mytvflix.js");
export const CLI_ICON = join(serverDir, "dist", "mytvflix.ico");

await build({
  entryPoints: [join(serverDir, "src", "main.ts")],
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: CLI_BUNDLE,
  banner: { js: "#!/usr/bin/env node" },
  logLevel: "warning",
});
await chmod(CLI_BUNDLE, 0o755);
await copyFile(join(serverDir, "packaging", "windows", "mytvflix.ico"), CLI_ICON);
