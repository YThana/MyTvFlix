// Checks what `npm publish` would put on npm, without publishing: run by CI and before a release.
//
//   npm run check:pack
//
// The package must hold the built `mytvflix` command, its metadata and README (with absolute
// links and images), and nothing else of the source tree (no tests, no data, no secrets),
// and the command in it must run.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const serverDir = fileURLToPath(new URL("..", import.meta.url));

/** The only files the package may hold; the first four it must. */
const REQUIRED = ["dist/mytvflix.js", "dist/mytvflix.ico", "package.json", "README.md"];
const ALLOWED = new Set([...REQUIRED, "LICENSE"]);

export interface PackageMetadata {
  description?: unknown;
  homepage?: unknown;
  bugs?: unknown;
  keywords?: unknown;
}

function isHttpsUrl(value: unknown): value is string {
  return typeof value === "string" && /^https:\/\/\S+$/i.test(value.trim());
}

/** Checks that package.json has the metadata npm shows on the package page. */
export function checkPackageMetadata(pkg: PackageMetadata): string[] {
  const problems: string[] = [];
  if (typeof pkg.description !== "string" || pkg.description.trim() === "") {
    problems.push("package.json is missing description");
  }
  if (!isHttpsUrl(pkg.homepage)) {
    problems.push("package.json is missing an https:// homepage");
  }
  const bugsUrl =
    typeof pkg.bugs === "string"
      ? pkg.bugs
      : pkg.bugs && typeof pkg.bugs === "object" && "url" in pkg.bugs
        ? (pkg.bugs as { url?: unknown }).url
        : undefined;
  if (!isHttpsUrl(bugsUrl)) {
    problems.push("package.json is missing an https:// bugs URL");
  }
  if (
    !Array.isArray(pkg.keywords) ||
    pkg.keywords.length === 0 ||
    pkg.keywords.some((k) => typeof k !== "string" || k.trim() === "")
  ) {
    problems.push("package.json is missing keywords");
  }
  return problems;
}

/**
 * Checks that README.md has no relative image links (or relative links),
 * because npm does not serve files from the repository.
 */
export function checkReadmeLinks(markdown: string): string[] {
  const problems: string[] = [];
  // Strip fenced code blocks and inline code so command examples are not mistaken for links.
  const text = markdown
    .replace(/(^|\n)(```+|~~~+)[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, "\n")
    .replace(/`[^`\n]+`/g, "");

  for (const match of text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g)) {
    const url = match[1]!;
    if (!/^https:\/\//i.test(url)) {
      problems.push(`README.md has a relative or non-HTTPS image link: ${url}`);
    }
  }
  for (const match of text.matchAll(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const url = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!/^https:\/\//i.test(url)) {
      problems.push(`README.md has a relative or non-HTTPS image link: ${url}`);
    }
  }
  for (const match of text.matchAll(/(?<!!)\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g)) {
    const url = match[1]!;
    if (!/^(?:https?:\/\/|#)/i.test(url)) {
      problems.push(`README.md has a relative link: ${url}`);
    }
  }
  for (const match of text.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const url = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!/^(?:https?:\/\/|#)/i.test(url)) {
      problems.push(`README.md has a relative link: ${url}`);
    }
  }
  const refImages = new Set(
    Array.from(text.matchAll(/!\[([^\]]*)\](?:\[([^\]]*)\])?/g), (m) => (m[2] || m[1] || "").trim().toLowerCase()),
  );
  for (const match of text.matchAll(/^\s*\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s|$)/gm)) {
    const id = match[1]!.trim().toLowerCase();
    const url = match[2]!;
    if (refImages.has(id)) {
      if (!/^https:\/\//i.test(url)) {
        problems.push(`README.md has a relative or non-HTTPS image link: ${url}`);
      }
    } else if (!/^(?:https?:\/\/|#)/i.test(url)) {
      problems.push(`README.md has a relative link: ${url}`);
    }
  }

  return problems;
}

async function main(): Promise<void> {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const { stdout } = await run(npm, ["pack", "--dry-run", "--json"], { cwd: serverDir, shell: process.platform === "win32" });
  const [pack] = JSON.parse(stdout) as { name: string; version: string; files: { path: string }[] }[];
  const files = pack!.files.map((f) => f.path);

  const pkg = JSON.parse(await readFile(join(serverDir, "package.json"), "utf8")) as PackageMetadata;
  const readme = await readFile(join(serverDir, "README.md"), "utf8");

  const problems = [
    ...REQUIRED.filter((f) => !files.includes(f)).map((f) => `missing ${f}`),
    ...files.filter((f) => !ALLOWED.has(f)).map((f) => `should not be in the package: ${f}`),
    ...checkPackageMetadata(pkg),
    ...checkReadmeLinks(readme),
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

  const bugs = typeof pkg.bugs === "string" ? pkg.bugs : (pkg.bugs as { url: string }).url;
  const keywords = (pkg.keywords as string[]).join(", ");
  console.log(`npm package ${pack!.name}@${pack!.version}: ${files.join(", ")}; the command runs.`);
  console.log(`  description: ${pkg.description as string}`);
  console.log(`  homepage:    ${pkg.homepage as string}`);
  console.log(`  bugs:        ${bugs}`);
  console.log(`  keywords:    ${keywords}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
