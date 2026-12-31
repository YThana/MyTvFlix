// The Server announces itself on the home Wi-Fi as a `_mytvflix._tcp` mDNS/DNS-SD service,
// so the TV App can find it without typing an address. These tests browse for it from the
// test process, the way the TV App does.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Bonjour, type Service } from "bonjour-service";
// @ts-expect-error It has no types; it comes with bonjour-service.
import multicastDns from "multicast-dns";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startServer, type RunningServer } from "../src/server.js";
import { createMediaFolder, type MediaFolder } from "./seam.js";

let server: RunningServer | undefined;
let mediaFolder: MediaFolder | undefined;
let bonjour: Bonjour | undefined;
let dataFolder: string;

beforeEach(async () => {
  dataFolder = await mkdtemp(join(tmpdir(), "mytvflix-data-"));
});

afterEach(async () => {
  bonjour?.destroy();
  bonjour = undefined;
  await server?.close();
  server = undefined;
  await mediaFolder?.remove();
  mediaFolder = undefined;
  await rm(dataFolder, { recursive: true, force: true });
});

/** Browses for `_mytvflix._tcp` and resolves with the first service that satisfies [match]. */
function browseFor(match: (service: Service) => boolean, timeoutMs = 10_000): Promise<Service> {
  bonjour ??= new Bonjour();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      browser.stop();
      reject(new Error("No matching _mytvflix._tcp service was announced"));
    }, timeoutMs);
    const browser = bonjour!.find({ type: "mytvflix", protocol: "tcp" }, (service) => {
      if (!match(service)) return;
      clearTimeout(timer);
      browser.stop();
      resolve(service);
    });
  });
}

describe("Discovery: the Server announces itself on the home Wi-Fi", { timeout: 30_000 }, () => {
  it("announces _mytvflix._tcp with its name, API port and Server id", async () => {
    mediaFolder = await createMediaFolder([]);
    const id = randomUUID();
    const name = `MyTvFlix test ${id.slice(0, 8)}`;
    server = await startServer({ mediaFolders: [mediaFolder.path], settingsPort: 0, dataFolder, host: "0.0.0.0", port: 0, name, id, announce: true, webAppName: `mytvflix-test-${id.slice(0, 8)}` });

    const service = await browseFor((s) => s.txt?.id === id);

    expect(service.name).toBe(name);
    expect(service.port).toBe(server.port);
    expect(service.txt).toMatchObject({ id, api: "v1" });
  });

  it("gives the Web App's short name as its address, unless another device has that name", async () => {
    mediaFolder = await createMediaFolder([]);
    const webAppName = `mytvflix-test-${randomUUID().slice(0, 8)}`;
    const options = (id: string) => ({ mediaFolders: [mediaFolder!.path], settingsPort: 0, dataFolder, host: "0.0.0.0", port: 0, name: `MyTvFlix test ${id.slice(0, 8)}`, id, announce: true, webAppName });
    server = await startServer(options(randomUUID()));
    expect(server.webAppAddress).toBe(`http://${webAppName}.local:${server.port}`);
    await server.close();

    const other = multicastDns();
    other.on("query", ({ questions }: { questions: { name: string }[] }) => {
      if (questions.some((q) => q.name === `${webAppName}.local`)) {
        other.respond({ answers: [{ name: `${webAppName}.local`, type: "A", ttl: 120, data: "192.0.2.7", flush: true }] });
      }
    });
    try {
      server = await startServer(options(randomUUID()));
      expect(server.webAppAddress).not.toContain(webAppName);
    } finally {
      other.destroy();
    }
  });

  it("tells the TV App the same Server id over the HTTP API", async () => {
    mediaFolder = await createMediaFolder([]);
    const id = randomUUID();
    server = await startServer({ mediaFolders: [mediaFolder.path], settingsPort: 0, dataFolder, host: "127.0.0.1", port: 0, name: "Mac mini", id });

    const info = await (await fetch(`${server.url}/v1/server`)).json();

    expect(info).toMatchObject({ id, name: "Mac mini" });
  });

  it("says goodbye on the home Wi-Fi when the Server closes", async () => {
    mediaFolder = await createMediaFolder([]);
    const id = randomUUID();
    const name = `MyTvFlix test ${id.slice(0, 8)}`;
    server = await startServer({ mediaFolders: [mediaFolder.path], settingsPort: 0, dataFolder, host: "0.0.0.0", port: 0, name, id, announce: true, webAppName: `mytvflix-test-${id.slice(0, 8)}` });
    bonjour = new Bonjour();
    const browser = bonjour.find({ type: "mytvflix", protocol: "tcp" });
    const announced = new Promise<void>((resolve) => browser.on("up", (s: Service) => s.txt?.id === id && resolve()));
    const goodbye = new Promise<void>((resolve) => browser.on("down", (s: Service) => s.name === name && resolve()));
    await announced;

    await server.close();
    server = undefined;

    await goodbye;
  });

  it("can announce again after a restart", async () => {
    mediaFolder = await createMediaFolder([]);
    const id = randomUUID();
    const options = { mediaFolder: mediaFolder.path, dataFolder, host: "0.0.0.0", port: 0, settingsPort: 0, name: `MyTvFlix test ${id.slice(0, 8)}`, id, announce: true, webAppName: `mytvflix-test-${id.slice(0, 8)}` };
    server = await startServer(options);
    await server.close();

    server = await startServer(options);
    const service = await browseFor((s) => s.txt?.id === id);

    expect(service.port).toBe(server.port);
  });
});
