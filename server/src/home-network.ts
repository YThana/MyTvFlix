// Which connecting addresses count as "this computer" and "the home network".
// Spec: the Server never accepts connections from outside the local network.
//
// Home network: loopback, private IPv4 (10/8, 172.16/12, 192.168/16), link-local
// (169.254/16, fe80::/10), IPv6 unique local (fc00::/7), and any of those IPv4 ranges
// written as IPv4-mapped IPv6 (::ffff:192.168.1.20), which is how a dual-stack socket
// reports IPv4 clients. Everything else (public addresses, carrier-grade NAT) is outside.
import { BlockList, isIPv4, isIPv6 } from "node:net";
import { networkInterfaces } from "node:os";

const loopback = new BlockList();
loopback.addSubnet("127.0.0.0", 8, "ipv4");
loopback.addAddress("::1", "ipv6");

const homeNetwork = new BlockList();
homeNetwork.addSubnet("127.0.0.0", 8, "ipv4");
homeNetwork.addSubnet("10.0.0.0", 8, "ipv4");
homeNetwork.addSubnet("172.16.0.0", 12, "ipv4");
homeNetwork.addSubnet("192.168.0.0", 16, "ipv4");
homeNetwork.addSubnet("169.254.0.0", 16, "ipv4");
homeNetwork.addAddress("::1", "ipv6");
homeNetwork.addSubnet("fe80::", 10, "ipv6");
homeNetwork.addSubnet("fc00::", 7, "ipv6");

/** Whether a connection from this address comes from this computer. */
export function isLoopbackAddress(address: string | undefined): boolean {
  return isIn(loopback, address);
}

/** Whether a connection from this address comes from this computer or the home network. */
export function isHomeNetworkAddress(address: string | undefined): boolean {
  return isIn(homeNetwork, address);
}

// IPv4 rules also match IPv4-mapped IPv6 addresses (BlockList checks both forms).
function isIn(list: BlockList, address: string | undefined): boolean {
  if (!address) return false;
  const plain = address.replace(/%.*$/, ""); // fe80::1%en0: the zone names the interface, not the address
  if (isIPv4(plain)) return list.check(plain, "ipv4");
  if (isIPv6(plain)) return list.check(plain, "ipv6");
  return false;
}

/** This computer's IPv4 addresses on the local network: where the TV App can reach the Server. */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((info) => info && info.family === "IPv4" && !info.internal)
    .map((info) => info!.address);
}
