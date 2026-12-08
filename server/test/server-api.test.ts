import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;

async function serverWith(files: string[]): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  server = await startTestServer(mediaFolder.path);
  return server;
}

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
});

describe("Server info", () => {
  it("tells the TV App the Server's id, name and version", async () => {
    const { baseUrl } = await serverWith([]);

    const response = await fetch(`${baseUrl}/v1/server`);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ id: expect.any(String), name: expect.any(String), version: "0.1.0" });
    expect(body.name.length).toBeGreaterThan(0);
  });
});

type VersionListing = {
  items: { id: string; fileName: string; path: string; size: number; streamUrl: string }[];
};

async function listVersions(baseUrl: string): Promise<VersionListing> {
  const response = await fetch(`${baseUrl}/v1/versions`);
  expect(response.status).toBe(200);
  return (await response.json()) as VersionListing;
}

describe("Listing the Versions in the Media Folder", () => {
  it("lists every video file in the Media Folder, in every recognised format", async () => {
    const { baseUrl } = await serverWith([
      "Black Gold (2026).mkv",
      "Another Movie.mp4",
      "Old Movie.avi",
      "Apple Movie.m4v",
      "Camera Movie.mov",
    ]);

    const { items } = await listVersions(baseUrl);

    expect(items.map((v) => v.fileName).sort()).toEqual([
      "Another Movie.mp4",
      "Apple Movie.m4v",
      "Black Gold (2026).mkv",
      "Camera Movie.mov",
      "Old Movie.avi",
    ]);
    for (const version of items) {
      expect(version.id).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(version.size).toBeGreaterThan(0);
    }
  });

  it("ignores files that are not videos", async () => {
    const { baseUrl } = await serverWith([
      "Black Gold (2026).mkv",
      "Black Gold (2026).srt",
      "poster.jpg",
      "readme.txt",
      "movie.mkv.part",
    ]);

    const { items } = await listVersions(baseUrl);

    expect(items.map((v) => v.fileName)).toEqual(["Black Gold (2026).mkv"]);
  });

  it("includes video files in subfolders, with their path inside the Media Folder", async () => {
    const { baseUrl } = await serverWith(["Top.mkv", "Kadavul/Kadavul (2025).mp4"]);

    const { items } = await listVersions(baseUrl);

    expect(items.map((v) => v.path).sort()).toEqual(["Kadavul/Kadavul (2025).mp4", "Top.mkv"]);
  });

  it("gives each Version an id that stays the same when the Server restarts", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv", "Other.mp4"]);
    const before = await listVersions(baseUrl);
    await server!.close();

    server = await startTestServer(mediaFolder!.path);
    const after = await listVersions(server.baseUrl);

    expect(after.items.map((v) => [v.path, v.id])).toEqual(before.items.map((v) => [v.path, v.id]));
    expect(new Set(after.items.map((v) => v.id)).size).toBe(2);
  });
});

describe("Streaming a Version", () => {
  async function onlyVersion(baseUrl: string) {
    const { items } = await listVersions(baseUrl);
    expect(items).toHaveLength(1);
    return items[0]!;
  }

  it("downloads the whole file when the player asks for no range", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv"]);
    const version = await onlyVersion(baseUrl);
    const original = await readFile(join(mediaFolder!.path, "Black Gold (2026).mkv"));

    const response = await fetch(`${baseUrl}${version.streamUrl}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-type")).toBe("video/x-matroska");
    expect(Number(response.headers.get("content-length"))).toBe(original.length);
    expect(Buffer.from(await response.arrayBuffer()).equals(original)).toBe(true);
  });

  it("serves just the requested bytes as 206 Partial Content, so the player can seek", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv"]);
    const version = await onlyVersion(baseUrl);
    const original = await readFile(join(mediaFolder!.path, "Black Gold (2026).mkv"));

    const response = await fetch(`${baseUrl}${version.streamUrl}`, { headers: { Range: "bytes=100-199" } });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(`bytes 100-199/${original.length}`);
    expect(response.headers.get("content-length")).toBe("100");
    expect(Buffer.from(await response.arrayBuffer()).equals(original.subarray(100, 200))).toBe(true);
  });

  it("serves from a position to the end of the file when the range is open-ended", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv"]);
    const version = await onlyVersion(baseUrl);
    const original = await readFile(join(mediaFolder!.path, "Black Gold (2026).mkv"));
    const start = original.length - 50;

    const response = await fetch(`${baseUrl}${version.streamUrl}`, { headers: { Range: `bytes=${start}-` } });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(`bytes ${start}-${original.length - 1}/${original.length}`);
    expect(Buffer.from(await response.arrayBuffer()).equals(original.subarray(start))).toBe(true);
  });

  it("serves the last bytes of the file for a suffix range", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv"]);
    const version = await onlyVersion(baseUrl);
    const original = await readFile(join(mediaFolder!.path, "Black Gold (2026).mkv"));

    const response = await fetch(`${baseUrl}${version.streamUrl}`, { headers: { Range: "bytes=-30" } });

    expect(response.status).toBe(206);
    expect(Buffer.from(await response.arrayBuffer()).equals(original.subarray(original.length - 30))).toBe(true);
  });

  it("refuses a range that starts beyond the end of the file", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv"]);
    const version = await onlyVersion(baseUrl);

    const response = await fetch(`${baseUrl}${version.streamUrl}`, {
      headers: { Range: `bytes=${version.size + 10}-` },
    });

    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe(`bytes */${version.size}`);
  });

  it("answers 404 for an unknown Version id", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv"]);

    const response = await fetch(`${baseUrl}/v1/versions/unknown-id/stream`);

    expect(response.status).toBe(404);
  });
});
