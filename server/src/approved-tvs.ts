// Only approved TVs: when the switch is on (settings page), the TV App port answers only TVs the
// owner has allowed on this Server's settings page.
//
// - A TV that isn't approved asks to be (POST /v1/pairing). It gets a request id, which only it
//   knows, and a 4-digit code, which it shows on screen. The settings page lists the request with
//   the same code and the TV's name, with Allow and Deny. Nothing on the TV App port can allow a
//   request: only the settings page, which opens on this computer alone.
// - Once allowed, the TV collects a random token with its request id (once), and sends it as
//   `Authorization: Bearer <token>` on every request from then on. Only the token's SHA-256 is
//   stored (the token is 32 random bytes, so a fast hash is enough), and it is never logged.
// - Removing a TV revokes its token at once: its open streams are ended, and its next request is
//   refused with 401 { error: "approval-needed" }, which sends the TV App back to its pairing screen.
// - A request waits 5 minutes at most, and 5 at most wait at once.
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApprovedTvRow, LibraryStore } from "./library-store.js";
import { parseTvAppUserAgent } from "./recent-tvs.js";

/** Setting saved as "on" while only approved TVs may watch. */
const ONLY_APPROVED_TVS = "only_approved_tvs";

/** How long a request to be approved waits for Allow or Deny. */
export const PAIRING_REQUEST_MS = 5 * 60_000;
/** How many requests may wait at once, so nothing on the Wi-Fi can flood the settings page. */
export const MAX_PENDING_REQUESTS = 5;
/** Last seen is saved at most this often per TV (it is kept in memory in between). */
const LAST_SEEN_SAVE_MS = 60_000;

export type PairingRequest = {
  /** Known only to the TV that asked: it collects its token with it. */
  id: string;
  /** What the settings page allows or denies it by. */
  answerId: string;
  /** Shown on the TV and on the settings page, so the owner allows the right one. */
  code: string;
  name: string;
  appVersion: string | null;
  expiresAt: number;
  state: "waiting" | "denied" | { allowedToken: string };
};

/** What the TV that asked is told about its request. */
export type PairingStatus = { status: "waiting" } | { status: "denied" } | { status: "allowed"; token: string } | { status: "not-needed" };

/** A request as the settings page shows it: by its answer id, never the id the TV collects its token with. */
export type PendingTv = { id: string; code: string; name: string; appVersion: string | null; expiresAt: string };
export type ApprovedTv = { id: string; name: string; appVersion: string | null; approvedAt: string; lastSeen: string | null };

export class TooManyRequestsError extends Error {}

export class ApprovedTvs {
  private readonly requests = new Map<string, PairingRequest>();
  /** Open streams by approved TV, ended when the TV is removed. */
  private readonly streams = new Map<string, Set<ServerResponse>>();
  /** Last seen by approved TV id, and when it was last saved. */
  private readonly lastSeen = new Map<string, { at: number; savedAt: number }>();

  constructor(
    private readonly store: LibraryStore,
    private readonly now: () => number = Date.now,
  ) {}

  get enabled(): boolean {
    return this.store.setting(ONLY_APPROVED_TVS) === "on";
  }

  setEnabled(on: boolean): void {
    this.store.saveSetting(ONLY_APPROVED_TVS, on ? "on" : undefined);
    if (!on) this.requests.clear();
  }

  /**
   * The approved TV making this request, "open" when the switch is off, or undefined when the request
   * must be refused (no token, or one that isn't, or is no longer, approved).
   */
  admit(req: IncomingMessage): ApprovedTvRow | "open" | undefined {
    if (!this.enabled) return "open";
    const token = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(req.headers.authorization ?? "")?.[1];
    const tv = token ? this.store.approvedTvByTokenHash(hashOf(token)) : undefined;
    if (tv) this.seen(tv, req.headers["user-agent"]);
    return tv;
  }

  /** A TV asks to be approved: [userAgent] names it. */
  request(userAgent: string | undefined): PairingRequest {
    this.dropExpired();
    const waiting = [...this.requests.values()].filter((r) => r.state === "waiting");
    if (waiting.length >= MAX_PENDING_REQUESTS) throw new TooManyRequestsError();
    const app = parseTvAppUserAgent(userAgent);
    const codes = new Set(waiting.map((r) => r.code));
    let code: string;
    do code = String(randomInt(0, 10_000)).padStart(4, "0");
    while (codes.has(code));
    const request: PairingRequest = {
      id: randomBytes(16).toString("base64url"),
      answerId: randomBytes(9).toString("base64url"),
      code,
      name: app?.name ?? "A device",
      appVersion: app?.appVersion ?? null,
      expiresAt: this.now() + PAIRING_REQUEST_MS,
      state: "waiting",
    };
    this.requests.set(request.id, request);
    return request;
  }

  /** What the TV that asked is told; undefined once the request has expired (or never was). The token is given once. */
  statusOf(requestId: string): PairingStatus | undefined {
    if (!this.enabled) return { status: "not-needed" };
    this.dropExpired();
    const request = this.requests.get(requestId);
    if (!request) return undefined;
    if (request.state === "waiting" || request.state === "denied") return { status: request.state };
    this.requests.delete(requestId);
    return { status: "allowed", token: request.state.allowedToken };
  }

  pending(): PendingTv[] {
    this.dropExpired();
    return [...this.requests.values()]
      .filter((r) => r.state === "waiting")
      .map((r) => ({ id: r.answerId, code: r.code, name: r.name, appVersion: r.appVersion, expiresAt: new Date(r.expiresAt).toISOString() }));
  }

  /** Allows (or denies) a waiting request, by its answer id. False when there is no such request waiting. */
  answer(answerId: string, allow: boolean): boolean {
    this.dropExpired();
    const request = [...this.requests.values()].find((r) => r.answerId === answerId);
    if (!request || request.state !== "waiting") return false;
    if (!allow) {
      request.state = "denied";
      console.log(`Denied ${request.name} (code ${request.code}).`);
      return true;
    }
    const token = randomBytes(32).toString("base64url");
    this.store.addApprovedTv({
      id: randomBytes(9).toString("base64url"),
      name: request.name,
      appVersion: request.appVersion,
      tokenHash: hashOf(token),
      approvedAt: this.now(),
    });
    // The TV collects the token when it next asks, within the request's time.
    request.state = { allowedToken: token };
    console.log(`Allowed ${request.name} to watch.`);
    return true;
  }

  approved(): ApprovedTv[] {
    return this.store.approvedTvs().map((tv) => {
      const seen = this.lastSeen.get(tv.id)?.at ?? tv.lastSeen;
      return {
        id: tv.id,
        name: tv.name,
        appVersion: tv.appVersion,
        approvedAt: new Date(tv.approvedAt).toISOString(),
        lastSeen: seen === null ? null : new Date(seen).toISOString(),
      };
    });
  }

  /** Removes an approved TV: its token stops working and its open streams end. False when there is no such TV. */
  remove(tvId: string): boolean {
    const tv = this.store.approvedTvs().find((t) => t.id === tvId);
    if (!tv || !this.store.removeApprovedTv(tvId)) return false;
    for (const res of this.streams.get(tvId) ?? []) res.destroy();
    this.streams.delete(tvId);
    this.lastSeen.delete(tvId);
    console.log(`Removed ${tv.name}: it must be allowed again to watch.`);
    return true;
  }

  /** Ends [res] if [tv] is removed while it streams. */
  trackStream(tv: ApprovedTvRow | "open", res: ServerResponse): void {
    if (tv === "open") return;
    const open = this.streams.get(tv.id) ?? new Set();
    open.add(res);
    this.streams.set(tv.id, open);
    res.once("close", () => open.delete(res));
  }

  private seen(tv: ApprovedTvRow, userAgent: string | undefined): void {
    const now = this.now();
    const before = this.lastSeen.get(tv.id);
    const appVersion = parseTvAppUserAgent(userAgent)?.appVersion;
    const versionChanged = appVersion !== undefined && appVersion !== tv.appVersion;
    const savedAt = !before || versionChanged || now - before.savedAt >= LAST_SEEN_SAVE_MS ? now : before.savedAt;
    if (savedAt === now) this.store.saveApprovedTvSeen(tv.id, now, versionChanged ? appVersion : tv.appVersion);
    this.lastSeen.set(tv.id, { at: now, savedAt });
  }

  private dropExpired(): void {
    const now = this.now();
    for (const [id, request] of this.requests) if (request.expiresAt <= now) this.requests.delete(id);
  }
}

function hashOf(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
