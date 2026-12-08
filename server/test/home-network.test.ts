// Spec: "The Server never accepts connections from outside the local network."
// Tests can only connect from this computer, so the Server is told to see each request as
// coming from a chosen address: the real address check then accepts or refuses it.
import { afterEach, describe, expect, it } from "vitest";
import { createMediaFolder, startTestServer, type MediaFolder, type RunningServer } from "./seam.js";

let mediaFolder: MediaFolder | undefined;
let server: RunningServer | undefined;
/** The address every API request is seen as coming from. */
let from = "127.0.0.1";

afterEach(async () => {
  await server?.close();
  await mediaFolder?.remove();
  server = undefined;
  mediaFolder = undefined;
});

async function serverWith(files: string[]): Promise<RunningServer> {
  mediaFolder = await createMediaFolder(files);
  server = await startTestServer(mediaFolder.path, undefined, { remoteAddress: () => from });
  return server;
}

async function requestFrom(address: string, path: string): Promise<{ status: number; body: string }> {
  from = address;
  const response = await fetch(`${server!.baseUrl}${path}`);
  return { status: response.status, body: await response.text() };
}

describe("The TV App API is for the home network only", () => {
  it("answers this computer and devices on the home network", async () => {
    await serverWith(["Amaran (2024).mkv"]);

    for (const address of [
      "127.0.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "10.0.0.7",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.20",
      "::ffff:192.168.1.20",
      "169.254.10.3",
      "fe80::1c2b:3aff:fe4d:5e6f",
      "fd12:3456:789a::42",
    ]) {
      expect((await requestFrom(address, "/v1/server")).status, address).toBe(200);
      expect((await requestFrom(address, "/v1/movies")).status, address).toBe(200);
    }
  });

  it("refuses devices outside the home network with 403 and no details", async () => {
    await serverWith(["Amaran (2024).mkv"]);
    from = "127.0.0.1";
    const movie = ((await (await fetch(`${server!.baseUrl}/v1/movies`)).json()) as { items: { id: string }[] }).items[0]!;

    for (const address of [
      "8.8.8.8",
      "203.0.113.5",
      "172.32.0.1",
      "172.15.255.255",
      "100.64.0.1",
      "11.0.0.1",
      "::ffff:8.8.8.8",
      "2001:db8::1",
      "2a00:1450:4009:81f::200e",
      "",
    ]) {
      for (const path of ["/v1/server", "/v1/home", `/v1/titles/${movie.id}`, `/v1/titles/${movie.id}/stream`, "/nope"]) {
        expect(await requestFrom(address, path), `${address} ${path}`).toEqual({ status: 403, body: "" });
      }
    }
  });
});
