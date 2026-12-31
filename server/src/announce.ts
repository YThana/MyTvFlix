// Discovery: announces the Server on the home Wi-Fi as a `_mytvflix._tcp` mDNS/DNS-SD service,
// so the TV App finds it without anyone typing an address, and the Web App under the short name
// mytvflix.local, so that a phone or tablet can open it by typing just that.
//
// ciao follows network-interface changes on its own: when the computer gets a new IP address
// (after a restart, or moving to another Wi-Fi), it re-announces the services with the new
// address records, so the TV App and the short name keep finding the Server.
import ciao, { ServiceEvent, type CiaoService, type Responder } from "@homebridge/ciao";

export const SERVICE_TYPE = "mytvflix";
/** The Web App's short name on the home Wi-Fi: http://mytvflix.local */
export const WEB_APP_NAME = "mytvflix";

export type Announcement = {
  /** The short name the Web App is found under; undefined when another Server on this Wi-Fi has it. */
  webAppHost: () => string | undefined;
  /** Sends goodbye packets so the TV App forgets this Server, and frees the mDNS socket. */
  stop: () => Promise<void>;
};

export type AnnounceOptions = {
  name: string;
  id: string;
  port: number;
  version: string;
  /** The Web App's short name and port; without it, the Web App isn't announced. */
  webApp?: { host: string; port: number };
};

export async function announceServer(options: AnnounceOptions): Promise<Announcement> {
  const responder = ciao.getResponder();
  const service = responder.createService({
    name: options.name,
    type: SERVICE_TYPE, // protocol defaults to tcp: _mytvflix._tcp
    port: options.port,
    // Our own host name, so the computer's own mDNS name (owned by the operating system) is never contested.
    hostname: `mytvflix-${options.id.slice(0, 8)}`,
    // The API listens on IPv4 only.
    disabledIpv6: true,
    txt: { id: options.id, api: "v1", ver: options.version },
  });
  const [announced, webApp] = await Promise.allSettled([service.advertise(), announceWebApp(responder, options)]);
  const web = webApp.status === "fulfilled" ? webApp.value : undefined;
  const stop = async () => {
    await Promise.all([endService(service), web && endService(web.service)]);
    await responder.shutdown().catch(() => {});
  };
  if (announced.status === "rejected") {
    await stop();
    throw announced.reason;
  }
  return { webAppHost: () => web?.host(), stop };
}

/** Announces the short name. Two Servers can't share it: the second one keeps to its computer's own name. */
async function announceWebApp(responder: Responder, { name, webApp }: AnnounceOptions) {
  if (!webApp) return undefined;
  let taken = false;
  const service = responder.createService({ name: `MyTvFlix on ${name}`, type: "http", port: webApp.port, hostname: webApp.host, disabledIpv6: true });
  service.on(ServiceEvent.HOSTNAME_CHANGED, () => (taken = true)); // ciao then answers to a name nobody would type
  service.on(ServiceEvent.NAME_CHANGED, () => {}); // only seen by programs that list web sites
  await service.advertise();
  return { service, host: () => (taken ? undefined : `${webApp.host}.local`) };
}

async function endService(service: CiaoService): Promise<void> {
  await service.end().catch(() => {});
  await service.destroy().catch(() => {});
}
