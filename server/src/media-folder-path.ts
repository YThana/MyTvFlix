// How a typed or pasted Media Folder path is read, by the rules of the computer the Server
// runs on: drive letters, backslashes, UNC shares and case-insensitive names on Windows;
// "~" for the home folder on the Mac. Path rules are passed in so the Windows rules can be
// checked on any computer.
import { homedir } from "node:os";
import path from "node:path";

type PathApi = typeof path.posix;

export type PathRules = { path: PathApi; home: string };

const thisComputer: PathRules = { path, home: homedir() };

/**
 * The absolute folder path a typed or pasted text names, without a trailing separator,
 * or undefined when it is not a full path. Quotes around it (Windows Explorer's "Copy as
 * path") are removed.
 */
export function mediaFolderPath(input: string, rules: PathRules = thisComputer): string | undefined {
  const { path: p, home } = rules;
  let text = input.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1").trim();
  const windows = p.sep === "\\";
  if (!windows && (text === "~" || text.startsWith("~/"))) text = p.join(home, text.slice(1));
  if (!text || !p.isAbsolute(text)) return undefined;
  // On Windows "\Movies" is absolute but means "on whichever drive is current": not a full path.
  if (windows && !/^([a-z]:[\\/]|[\\/]{2}[^\\/])/i.test(text)) return undefined;
  const resolved = p.resolve(text);
  return windows ? resolved.replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : resolved;
}

/** Whether two absolute paths name the same folder (ignoring capitals on Windows). */
export function sameFolder(a: string, b: string, p: PathApi = path): boolean {
  return p.relative(a, b) === "";
}

/** True when `inner` is somewhere inside `folder`. */
export function isInsideFolder(inner: string, folder: string, p: PathApi = path): boolean {
  const rel = p.relative(folder, inner);
  return rel !== "" && !rel.startsWith("..") && !p.isAbsolute(rel);
}
