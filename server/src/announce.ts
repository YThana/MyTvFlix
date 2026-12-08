// Discovery: announces the Server on the home Wi-Fi as a `_mytvflix._tcp` mDNS/DNS-SD service,
// so the TV App finds it without anyone typing an address.
//
// ciao follows network-interface changes on its own: when the computer gets a new IP address
// (after a restart, or moving to another Wi-Fi), it re-announces the service with the new
// address records, so the TV App keeps finding the Server.
import ciao from "@homebridge/ciao";

export const SERVICE_TYPE = "mytvflix";

export type Announcement = {
  /** Sends goodbye packets so the TV App forgets this Server, and frees the mDNS socket. */
  stop: () => Promise<void>;
};

export async function announceServer(options: { name: string; id: string; port: number; version: string }): Promise<Announcement> {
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
  try {
    await service.advertise();
  } catch (error) {
    await service.destroy().catch(() => {});
    await responder.shutdown().catch(() => {});
    throw error;
  }
  return {
    stop: async () => {
      await service.end().catch(() => {});
      await service.destroy().catch(() => {});
      await responder.shutdown();
    },
  };
}
