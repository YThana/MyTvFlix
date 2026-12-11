// Ticket #35: Only approved TVs. With the switch on, the TV App port answers only TVs allowed on the
// settings page; a TV asks with a code, the owner allows it there, and removing it ends its streams.
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

const TV = "MyTvFlix/0.2.0 (Living room TV)";

let folder: MediaFolder | undefined;
let server: RunningServer | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  await folder?.remove();
  server = undefined;
  folder = undefined;
});

async function start(options: Parameters<typeof startTestServer>[2] = {}, dataFolder?: string): Promise<RunningServer> {
  folder ??= await createMediaFolder(["Black Gold (2026).mkv", "Black Gold (2026).srt"]);
  server = await startTestServer(folder.path, dataFolder, options);
  return server;
}

/** A request to the TV App port, as the TV App makes it. */
function tv(path: string, { token, method = "GET" }: { token?: string; method?: string } = {}) {
  const headers: Record<string, string> = { "User-Agent": TV };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${server!.baseUrl}${path}`, { method, headers });
}

/** A change on the settings page, as the page makes it. */
function settings(method: string, path: string, body: unknown = {}, headers: Record<string, string> = {}) {
  return fetch(`${server!.settingsUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

type ApprovedState = {
  on: boolean;
  pending: { id: string; code: string; name: string; appVersion: string | null }[];
  approved: { id: string; name: string; appVersion: string | null; lastSeen: string | null }[];
};
const approvedState = async () => (await (await fetch(`${server!.settingsUrl}/api/approved-tvs`)).json()) as ApprovedState;

async function turnOn(): Promise<void> {
  expect((await settings("PUT", "/api/approved-tvs", { on: true })).status).toBe(200);
}

/** The TV asks to be approved, the owner allows it on the settings page, and the TV collects its token. */
async function pairTv(): Promise<string> {
  const asked = (await (await tv("/v1/pairing", { method: "POST" })).json()) as { id: string; code: string };
  const pending = (await approvedState()).pending.find((p) => p.code === asked.code)!;
  expect((await settings("POST", `/api/approved-tvs/requests/${pending.id}`, { allow: true })).status).toBe(200);
  const status = (await (await tv(`/v1/pairing/${asked.id}`)).json()) as { status: string; token: string };
  expect(status.status).toBe("allowed");
  return status.token;
}

/** Every kind of TV App route: lists, a Title, Artwork, a subtitle, a stream. */
async function routes(): Promise<string[]> {
  const movieId = await anyMovieId();
  return [
    "/v1/home",
    "/v1/movies",
    `/v1/titles/${movieId}`,
    "/v1/artwork/some-picture",
    "/v1/versions/some-version/subtitles/1",
    `/v1/titles/${movieId}/stream`,
    "/v1/versions",
    "/v1/tv-app",
  ];
}

/** Asked before the switch is on, or with a token. */
async function anyMovieId(token?: string): Promise<string> {
  return ((await (await tv("/v1/movies", { token })).json()) as { items: { id: string }[] }).items[0]!.id;
}

describe("Only approved TVs", () => {
  it("is off by default: every device on the home network can watch, as before", async () => {
    await start();
    expect((await approvedState()).on).toBe(false);
    expect((await tv("/v1/movies")).status).toBe(200);
    expect(await (await tv("/v1/pairing", { method: "POST" })).json()).toEqual({ status: "not-needed" });
  });

  it("refuses every TV App route without an approved token, but the Server can still be found", async () => {
    await start();
    const paths = await routes();
    await turnOn();

    for (const path of paths) {
      const none = await tv(path);
      expect(none.status, `${path} with no token`).toBe(401);
      expect(await none.json()).toEqual({ error: "approval-needed" });
      expect((await tv(path, { token: "not-a-token-that-was-ever-given-out" })).status, `${path} with a wrong token`).toBe(401);
    }
    expect((await tv("/v1/titles/x/progress", { method: "PUT" })).status).toBe(401);
    expect((await tv("/v1/server")).status).toBe(200);
  });

  it("pairs a TV with a code allowed on the settings page; its token then opens every route", async () => {
    await start();
    const movieId = await anyMovieId();
    await turnOn();

    const asked = await tv("/v1/pairing", { method: "POST" });
    expect(asked.status).toBe(201);
    const request = (await asked.json()) as { id: string; code: string; name: string; expiresInSeconds: number };
    expect(request).toMatchObject({ code: expect.stringMatching(/^\d{4}$/), name: "Living room TV", expiresInSeconds: 300 });

    // The settings page lists it with the same code; the request id it allows by is not the TV's secret.
    const { pending } = await approvedState();
    expect(pending).toEqual([expect.objectContaining({ code: request.code, name: "Living room TV", appVersion: "0.2.0" })]);
    expect(pending[0]!.id).not.toBe(request.id);
    expect(await (await tv(`/v1/pairing/${request.id}`)).json()).toEqual({ status: "waiting" });

    expect((await settings("POST", `/api/approved-tvs/requests/${pending[0]!.id}`, { allow: true })).status).toBe(200);
    const allowed = (await (await tv(`/v1/pairing/${request.id}`)).json()) as { status: string; token: string };
    expect(allowed).toEqual({ status: "allowed", token: expect.stringMatching(/^[A-Za-z0-9_-]{40,}$/) });
    // The token is given once.
    expect((await tv(`/v1/pairing/${request.id}`)).status).toBe(404);

    for (const path of ["/v1/home", "/v1/movies", `/v1/titles/${movieId}`, `/v1/titles/${movieId}/stream`]) {
      expect((await tv(path, { token: allowed.token })).status, path).toBe(200);
    }
    const state = await approvedState();
    expect(state.pending).toEqual([]);
    expect(state.approved).toEqual([expect.objectContaining({ name: "Living room TV", appVersion: "0.2.0", lastSeen: expect.any(String) })]);
  });

  it("tells a denied TV so, and gives it no token", async () => {
    await start();
    await turnOn();
    const request = (await (await tv("/v1/pairing", { method: "POST" })).json()) as { id: string };
    const [pending] = (await approvedState()).pending;
    expect((await settings("POST", `/api/approved-tvs/requests/${pending!.id}`, { allow: false })).status).toBe(200);
    expect(await (await tv(`/v1/pairing/${request.id}`)).json()).toEqual({ status: "denied" });
    expect((await approvedState()).approved).toEqual([]);
  });

  it("allows TVs only on the settings page, from the page itself: a TV can't approve itself", async () => {
    await start();
    await turnOn();
    await tv("/v1/pairing", { method: "POST" });
    const [pending] = (await approvedState()).pending;

    // The TV App port has no way to answer a request.
    expect((await fetch(`${server!.baseUrl}/api/approved-tvs/requests/${pending!.id}`, { method: "POST" })).status).toBe(401);
    expect((await tv(`/v1/pairing/${pending!.id}`)).status).toBe(404);
    // Another web site open in the browser can't either, nor a form post.
    const otherSite = await settings("POST", `/api/approved-tvs/requests/${pending!.id}`, { allow: true }, { Origin: "http://evil.example" });
    const form = await fetch(`${server!.settingsUrl}/api/approved-tvs/requests/${pending!.id}`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ allow: true }),
    });
    expect([otherSite.status, form.status]).toEqual([403, 403]);
    expect((await approvedState()).approved).toEqual([]);
  });

  it("drops a request after 5 minutes, and lets 5 at most wait at once", async () => {
    let now = Date.parse("2026-12-07T10:00:00Z");
    await start({ clock: () => now });
    await turnOn();
    const first = (await (await tv("/v1/pairing", { method: "POST" })).json()) as { id: string };
    for (let i = 0; i < 4; i++) expect((await tv("/v1/pairing", { method: "POST" })).status).toBe(201);
    const sixth = await tv("/v1/pairing", { method: "POST" });
    expect(sixth.status).toBe(429);
    expect(new Set((await approvedState()).pending.map((p) => p.code)).size).toBe(5);

    now += 5 * 60_000;
    expect((await tv(`/v1/pairing/${first.id}`)).status).toBe(404);
    expect((await approvedState()).pending).toEqual([]);
    expect((await tv("/v1/pairing", { method: "POST" })).status).toBe(201);
  });

  it("Remove ends the TV's open stream at once and refuses its next request", async () => {
    // A video far bigger than what the connection holds, so the stream is still open when the TV is removed.
    folder = await createMediaFolder(["Black Gold (2026).mkv"]);
    await appendFile(join(folder.path, "Black Gold (2026).mkv"), randomBytes(64 * 1024 * 1024)); // not zeros: those look like a copy still going on
    await start();
    await turnOn();
    const token = await pairTv();
    const movieId = await anyMovieId(token);

    const ended = new Promise<{ received: number; complete: boolean }>((resolve, reject) => {
      const req = request(`${server!.baseUrl}/v1/titles/${movieId}/stream`, { headers: { Authorization: `Bearer ${token}`, "User-Agent": TV } }, (res) => {
        expect(res.statusCode).toBe(200);
        let received = 0;
        res.once("data", async () => {
          res.pause(); // a TV whose buffer is full
          const [approved] = (await approvedState()).approved;
          expect((await settings("DELETE", `/api/approved-tvs/${approved!.id}`)).status).toBe(200);
          res.resume();
        });
        res.on("data", (chunk: Buffer) => (received += chunk.length));
        res.on("error", () => {}); // the connection is cut: that is the point
        res.on("close", () => resolve({ received, complete: res.complete }));
      });
      req.on("error", reject);
      req.end();
    });
    const result = await ended;
    expect(result.complete).toBe(false);
    expect(result.received).toBeLessThan(64 * 1024 * 1024);

    const next = await tv("/v1/movies", { token });
    expect(next.status).toBe(401);
    expect(await next.json()).toEqual({ error: "approval-needed" });
    expect((await approvedState()).approved).toEqual([]);
  });

  it("keeps approved TVs across a restart, storing and logging no token", async () => {
    const logged: string[] = [];
    for (const method of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
    }
    const dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
    await start({}, dataFolder);
    await turnOn();
    const token = await pairTv();
    expect((await tv("/v1/movies", { token })).status).toBe(200);
    await server!.close();
    server = await startTestServer(folder!.path, dataFolder);
    try {
      expect((await approvedState()).on).toBe(true);
      expect((await tv("/v1/movies", { token })).status).toBe(200);
      expect((await approvedState()).approved).toHaveLength(1);

      const database = await readFile(join(dataFolder, "library.db")).catch(() => Buffer.alloc(0));
      const wal = await readFile(join(dataFolder, "library.db-wal")).catch(() => Buffer.alloc(0));
      expect(database.includes(token)).toBe(false);
      expect(wal.includes(token)).toBe(false);
      expect(logged.some((line) => line.includes(token))).toBe(false);
      expect(logged.some((line) => line.includes("Allowed Living room TV"))).toBe(true);
    } finally {
      await server.close();
      server = undefined;
      await rm(dataFolder, { recursive: true, force: true });
    }
  });

  it("turning the switch off lets every device watch again, and a TV still waiting is told so", async () => {
    await start();
    await turnOn();
    const request = (await (await tv("/v1/pairing", { method: "POST" })).json()) as { id: string };
    expect((await settings("PUT", "/api/approved-tvs", { on: false })).status).toBe(200);
    expect(await (await tv(`/v1/pairing/${request.id}`)).json()).toEqual({ status: "not-needed" });
    expect((await tv("/v1/movies")).status).toBe(200);
  });
});
