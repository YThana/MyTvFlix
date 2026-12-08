// Ticket #19: how a typed or pasted Media Folder path is read, with Windows rules (drive
// letters, backslashes, case-insensitive names, UNC shares). The Mac running the tests has no
// drive letters, so this runs the path rules on their own with Windows path handling; the
// seam-1 tests (windows-paths.test.ts, settings.test.ts) cover real folders end to end.
import { posix, win32 } from "node:path";
import { describe, expect, it } from "vitest";
import { isInsideFolder, mediaFolderPath, sameFolder } from "../src/media-folder-path.js";

const windows = { path: win32, home: "C:\\Users\\You" };
const mac = { path: posix, home: "/Users/you" };

describe("Media Folder paths typed on Windows", () => {
  it.each([
    ["D:\\Movies", "D:\\Movies"],
    ['"D:\\Movies"', "D:\\Movies"],
    ["  D:\\Movies\\  ", "D:\\Movies"],
    ["D:/Movies/Tamil", "D:\\Movies\\Tamil"],
    ["d:\\movies", "D:\\movies"],
    ['"C:\\Users\\You\\Videos\\தமிழ் படங்கள்"', "C:\\Users\\You\\Videos\\தமிழ் படங்கள்"],
    ["E:\\", "E:\\"],
    ["\\\\NAS\\Media\\Movies", "\\\\NAS\\Media\\Movies"],
  ])("%s is the folder %s", (input, folder) => {
    expect(mediaFolderPath(input, windows)).toBe(folder);
  });

  it.each(["Movies", "D:", "D:Movies", "", '""', "~/Movies"])("%j is not a full path", (input) => {
    expect(mediaFolderPath(input, windows)).toBeUndefined();
  });

  it("treats names that differ only in capitals as the same folder", () => {
    expect(sameFolder("D:\\Movies", "d:\\MOVIES", win32)).toBe(true);
    expect(isInsideFolder("d:\\movies\\Tamil", "D:\\Movies", win32)).toBe(true);
    expect(isInsideFolder("D:\\Movies Old", "D:\\Movies", win32)).toBe(false);
    expect(isInsideFolder("E:\\Movies", "D:\\Movies", win32)).toBe(false);
  });
});

describe("Media Folder paths typed on the Mac", () => {
  it("reads ~ as the home folder and keeps capitals as typed", () => {
    expect(mediaFolderPath("~/Documents/movies/", mac)).toBe("/Users/you/Documents/movies");
    expect(mediaFolderPath("'/Volumes/My Drive/Films'", mac)).toBe("/Volumes/My Drive/Films");
    expect(sameFolder("/Movies", "/movies", posix)).toBe(false);
  });
});
