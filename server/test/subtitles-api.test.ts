import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

type SidecarSubtitle = { number: number; language: string | null; fileName: string; url: string };
type Version = { id: string; fileName: string; sidecarSubtitles: SidecarSubtitle[] };

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;

/** A Media Folder with the given videos and `.srt` files (name → bytes), served by a running Server. */
async function serverWith(videos: string[], subtitles: Record<string, string | Buffer>): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(videos);
  for (const [name, content] of Object.entries(subtitles)) await writeFile(join(mediaFolder.path, name), content);
  server = await startTestServer(mediaFolder.path);
  return server;
}

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
});

async function versions(baseUrl: string): Promise<Version[]> {
  const response = await fetch(`${baseUrl}/v1/versions`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { items: Version[] }).items;
}

const SRT = "1\n00:00:00,000 --> 00:00:01,000\nHello\n";

describe("Sidecar subtitles", () => {
  it("links a .srt file to the Version with the same base name, with the language from its name", async () => {
    const { baseUrl } = await serverWith(["Black Gold (2026).mkv", "Amaran (2024).mkv"], {
      "Black Gold (2026).srt": SRT,
      "Black Gold (2026).en.srt": SRT,
      "Black Gold (2026).tam.srt": SRT,
      "Something Else.srt": SRT,
    });

    const [amaran, blackGold] = await versions(baseUrl);

    expect(amaran!.sidecarSubtitles).toEqual([]);
    expect(blackGold!.fileName).toBe("Black Gold (2026).mkv");
    expect(blackGold!.sidecarSubtitles).toEqual([
      { number: 0, language: "en", fileName: "Black Gold (2026).en.srt", url: `/v1/versions/${blackGold!.id}/subtitles/0` },
      { number: 1, language: null, fileName: "Black Gold (2026).srt", url: `/v1/versions/${blackGold!.id}/subtitles/1` },
      { number: 2, language: "tam", fileName: "Black Gold (2026).tam.srt", url: `/v1/versions/${blackGold!.id}/subtitles/2` },
    ]);
  });

  it("serves a sidecar subtitle as UTF-8 SubRip, whatever encoding the downloaded file was in", async () => {
    const text = "1\n00:00:00,000 --> 00:00:01,000\nCafé, naïve — “quoted”\n";
    const { baseUrl } = await serverWith(["Amélie (2001).mkv"], {
      "Amélie (2001).en.srt": Buffer.from(text, "utf8"),
      "Amélie (2001).fr.srt": Buffer.from(
        // Windows-1252, as many downloaded subtitles are
        [...text].map((c) => ({ "é": 0xe9, "ï": 0xef, "—": 0x97, "“": 0x93, "”": 0x94 })[c] ?? c.charCodeAt(0)),
      ),
      "Amélie (2001).ta.srt": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]),
    });
    const [amelie] = await versions(baseUrl);

    for (const subtitle of amelie!.sidecarSubtitles) {
      const response = await fetch(`${baseUrl}${subtitle.url}`);
      expect(response.status, subtitle.fileName).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/x-subrip; charset=utf-8");
      expect(await response.text(), subtitle.fileName).toBe(text);
    }
    expect(amelie!.sidecarSubtitles.map((s) => s.language)).toEqual(["en", "fr", "ta"]);
  });

  it("links a .srt copied next to a video while the Server runs", async () => {
    const { baseUrl } = await serverWith(["Amaran (2024).mkv"], {});
    expect((await versions(baseUrl))[0]!.sidecarSubtitles).toEqual([]);

    await writeFile(join(mediaFolder!.path, "Amaran (2024).en.srt"), SRT);

    await expect
      .poll(async () => (await versions(baseUrl))[0]!.sidecarSubtitles.map((s) => s.language), { timeout: 10_000 })
      .toEqual(["en"]);
  });

  it("answers 404 for a sidecar subtitle that does not exist", async () => {
    const { baseUrl } = await serverWith(["Amaran (2024).mkv"], { "Amaran (2024).srt": SRT });
    const [amaran] = await versions(baseUrl);

    expect((await fetch(`${baseUrl}/v1/versions/${amaran!.id}/subtitles/1`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/v1/versions/nope/subtitles/0`)).status).toBe(404);
  });
});

describe("Subtitle timing", () => {
  async function timing(baseUrl: string, versionId: string, offsetMs?: unknown): Promise<Response> {
    const url = `${baseUrl}/v1/versions/${versionId}/subtitle-timing`;
    if (offsetMs === undefined) return fetch(url);
    return fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offsetMs }) });
  }

  it("is 0 until set, then saved per Version and given with the Version", async () => {
    const { baseUrl } = await serverWith(["Amaran (2024).mkv", "Black Gold (2026).mkv"], {});
    const [amaran, blackGold] = await versions(baseUrl);

    expect(await (await timing(baseUrl, amaran!.id)).json()).toEqual({ offsetMs: 0 });

    const saved = await timing(baseUrl, amaran!.id, 800);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ offsetMs: 800 });

    expect(await (await timing(baseUrl, amaran!.id)).json()).toEqual({ offsetMs: 800 });
    const [amaranNow, blackGoldNow] = (await versions(baseUrl)) as (Version & { subtitleOffsetMs: number })[];
    expect(amaranNow!.subtitleOffsetMs).toBe(800);
    expect(blackGoldNow!.id).toBe(blackGold!.id);
    expect(blackGoldNow!.subtitleOffsetMs).toBe(0);
  });

  it("takes earlier (negative) timings, and 0 resets it", async () => {
    const { baseUrl } = await serverWith(["Amaran (2024).mkv"], {});
    const [amaran] = await versions(baseUrl);

    await timing(baseUrl, amaran!.id, -1_200);
    expect(await (await timing(baseUrl, amaran!.id)).json()).toEqual({ offsetMs: -1_200 });

    await timing(baseUrl, amaran!.id, 0);
    expect(await (await timing(baseUrl, amaran!.id)).json()).toEqual({ offsetMs: 0 });
  });

  it("refuses a timing that isn't whole milliseconds within 10 seconds, and an unknown Version", async () => {
    const { baseUrl } = await serverWith(["Amaran (2024).mkv"], {});
    const [amaran] = await versions(baseUrl);

    for (const bad of [10_001, -10_001, 0.5, "800", null]) {
      expect((await timing(baseUrl, amaran!.id, bad)).status, String(bad)).toBe(400);
    }
    expect(await (await timing(baseUrl, amaran!.id)).json()).toEqual({ offsetMs: 0 });
    expect((await timing(baseUrl, "nope")).status).toBe(404);
    expect((await timing(baseUrl, "nope", 100)).status).toBe(404);
  });
});
