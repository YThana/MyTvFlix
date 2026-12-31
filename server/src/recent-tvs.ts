// The TVs that reached the Server recently, for the dashboard: kept in memory only, since
// the Server started. The TV App says who it is in its User-Agent, `MyTvFlix/<version>
// (<device name>)`; any other client on the home network is listed by its address alone.

export type RecentTv = {
  address: string;
  /** The TV's name, as the TV App reports it, or an approved browser's; null for any other client. */
  name: string | null;
  /** The TV App's version; null for a client that isn't the TV App. */
  appVersion: string | null;
  /** When it last made a request (ISO 8601). */
  lastSeen: string;
};

const TV_APP_USER_AGENT = /^MyTvFlix\/(\S+) \((.*)\)$/;
const MAX_TVS = 20;

/** Splits the TV App's User-Agent into its version and device name; undefined for any other client. */
export function parseTvAppUserAgent(userAgent: string | undefined): { appVersion: string; name: string } | undefined {
  const match = userAgent && TV_APP_USER_AGENT.exec(userAgent);
  return match ? { appVersion: match[1]!, name: match[2]!.trim() || "TV" } : undefined;
}

export class RecentTvs {
  private readonly byAddress = new Map<string, RecentTv>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  /** Notes a request from this address. A video stream (made by the player, not the TV App's own
   * client) keeps the name and version the TV App gave earlier. */
  seen(address: string, userAgent: string | undefined, browserName?: string): void {
    const app = parseTvAppUserAgent(userAgent);
    const before = this.byAddress.get(address);
    this.byAddress.delete(address); // re-inserted last: the Map stays in least-recent-first order
    this.byAddress.set(address, {
      address,
      name: app?.name ?? browserName ?? before?.name ?? null,
      appVersion: app?.appVersion ?? before?.appVersion ?? null,
      lastSeen: this.now().toISOString(),
    });
    if (this.byAddress.size > MAX_TVS) this.byAddress.delete(this.byAddress.keys().next().value!);
  }

  /** Most recently seen first. */
  list(): RecentTv[] {
    return [...this.byAddress.values()].reverse();
  }
}
