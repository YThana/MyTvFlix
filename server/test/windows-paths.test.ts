// Ticket #19: the laptop's Media Folders have spaces and non-English characters in their
// folder and file names (and drive letters, see media-folder-path.test.ts). Everything the
// TV App uses must work with them: the Library, streaming, subtitles and Artwork.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addFile, createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type TitleSummary = { id: string; kind: "movie" | "series"; title: string; year: number | null; posterUrl: string | null };
type Version = {
  id: string;
  fileName: string;
  path: string;
  size: number;
  streamUrl: string;
  sidecarSubtitles: { language: string | null; url: string }[];
};

let temp: MediaFolder | undefined;
let server: RunningServer | undefined;

afterEach(async () => {
  await server?.close();
  await temp?.remove();
  server = undefined;
  temp = undefined;
});

/** A Media Folder like `D:\My Videos\தமிழ் படங்கள் & Séries`, inside a temporary folder. */
async function unicodeMediaFolder(files: string[]): Promise<string> {
  temp = await createMediaFolder([]);
  const folder = join(temp.path, "My Videos", "தமிழ் படங்கள் & Séries");
  await mkdir(folder, { recursive: true });
  for (const file of files) await addFile(folder, file);
  return folder;
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${server!.baseUrl}${path}`);
  expect(response.status, `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

async function eventually(expectation: () => Promise<void>, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await expectation();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

describe("Media Folders with spaces and non-English characters", { timeout: 30_000 }, () => {
  it("lists, streams and subtitles the videos in them", async () => {
    const folder = await unicodeMediaFolder([
      "விக்ரம் (2022) 1080p.mkv",
      "Amélie (2001)/Amélie (2001).mp4",
      "காதல் கொண்டேன்/Season 1/காதல் கொண்டேன் S01E02 720p.mkv",
    ]);
    await writeFile(join(folder, "விக்ரம் (2022) 1080p.ta.srt"), "1\n00:00:00,000 --> 00:00:01,000\nவணக்கம்\n");
    server = await startTestServer(folder);

    const { items } = await get<{ items: Version[] }>("/v1/versions");
    expect(items.map((v) => v.path).sort()).toEqual(
      ["Amélie (2001)/Amélie (2001).mp4", "காதல் கொண்டேன்/Season 1/காதல் கொண்டேன் S01E02 720p.mkv", "விக்ரம் (2022) 1080p.mkv"].sort(),
    );
    const vikram = items.find((v) => v.fileName === "விக்ரம் (2022) 1080p.mkv")!;
    const bytes = await readFile(join(folder, vikram.fileName));
    const range = await fetch(`${server.baseUrl}${vikram.streamUrl}`, { headers: { Range: "bytes=10-19" } });
    expect(range.status).toBe(206);
    expect(Buffer.from(await range.arrayBuffer())).toEqual(bytes.subarray(10, 20));

    expect(vikram.sidecarSubtitles.map((s) => s.language)).toEqual(["ta"]);
    const subtitle = await fetch(`${server.baseUrl}${vikram.sidecarSubtitles[0]!.url}`);
    expect(await subtitle.text()).toContain("வணக்கம்");

    const movies = (await get<{ items: TitleSummary[] }>("/v1/movies")).items;
    expect(movies.map((m) => [m.title, m.year])).toEqual([
      ["Amélie", 2001],
      ["விக்ரம்", 2022],
    ]);
    const series = (await get<{ items: TitleSummary[] }>("/v1/series")).items;
    expect(series.map((s) => s.title)).toEqual(["காதல் கொண்டேன்"]);
    const amelie = movies[0]!;
    const play = await fetch(`${server.baseUrl}/v1/titles/${amelie.id}/stream`, { method: "HEAD" });
    expect(play.status).toBe(200);
  });

  it("grabs a picture for a Title from a video whose path has non-English characters", async () => {
    server = await startTestServer(await unicodeMediaFolder(["விக்ரம் (2022) 1080p.mkv"]));

    await eventually(async () => {
      const [movie] = (await get<{ items: TitleSummary[] }>("/v1/movies")).items;
      expect(movie!.posterUrl).not.toBeNull();
      const picture = await fetch(`${server!.baseUrl}${movie!.posterUrl}`);
      expect(picture.headers.get("content-type")).toBe("image/jpeg");
    });
  });

  it("can be added on the settings page as a pasted path (Explorer's Copy as path adds quotes)", async () => {
    const folder = await unicodeMediaFolder(["விக்ரம் (2022) 1080p.mkv"]);
    server = await startTestServer([]);

    const response = await fetch(`${server.settingsUrl}/api/media-folders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: `"${folder}"` }),
    });

    expect(response.status).toBe(201);
    const settings = (await (await fetch(`${server.settingsUrl}/api/settings`)).json()) as { mediaFolders: { path: string }[] };
    expect(settings.mediaFolders).toEqual([{ path: folder, available: true }]);
    await eventually(async () => {
      expect((await get<{ items: TitleSummary[] }>("/v1/movies")).items.map((m) => m.title)).toEqual(["விக்ரம்"]);
    });
  });
});
