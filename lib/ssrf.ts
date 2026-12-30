import dns from "node:dns/promises";
import net from "node:net";

export type LookupAddress = { address: string; family: 4 | 6 };

export type LookupFn = (hostname: string) => Promise<LookupAddress[]>;

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.google.com",
  "metadata",
]);

export class PreviewUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewUrlError";
  }
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return null;
  }
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet > 255) {
      return null;
    }
    value = (value << 8) + octet;
  }
  return value >>> 0;
}

function inCidr4(ip: string, base: string, bits: number): boolean {
  const addr = ipv4ToInt(ip);
  const netAddr = ipv4ToInt(base);
  if (addr === null || netAddr === null) {
    return false;
  }
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (addr & mask) === (netAddr & mask);
}

function expandIpv6(ip: string): string | null {
  const raw = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!raw.includes(":")) {
    return null;
  }
  if (raw.includes(".")) {
    const lastColon = raw.lastIndexOf(":");
    const v4 = raw.slice(lastColon + 1);
    const head = raw.slice(0, lastColon + 1);
    const n = ipv4ToInt(v4);
    if (n === null) {
      return null;
    }
    const hi = ((n >>> 16) & 0xffff).toString(16);
    const lo = (n & 0xffff).toString(16);
    return expandIpv6(`${head}${hi}:${lo}`);
  }
  const halves = raw.split("::");
  if (halves.length > 2) {
    return null;
  }
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (left.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) {
    return null;
  }
  if (right.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) {
    return null;
  }
  const fill = 8 - left.length - right.length;
  if (halves.length === 1 && fill !== 0) {
    return null;
  }
  if (fill < 0) {
    return null;
  }
  const parts = [
    ...left,
    ...Array.from({ length: halves.length === 2 ? fill : 0 }, () => "0"),
    ...right,
  ];
  if (parts.length !== 8) {
    return null;
  }
  return parts.map((part) => part.padStart(4, "0")).join(":");
}

function ipv6Bytes(ip: string): number[] | null {
  const expanded = expandIpv6(ip);
  if (!expanded) {
    return null;
  }
  const bytes: number[] = [];
  for (const part of expanded.split(":")) {
    const value = Number.parseInt(part, 16);
    bytes.push((value >> 8) & 0xff, value & 0xff);
  }
  return bytes;
}

export function mappedIpv4(ip: string): string | null {
  const bytes = ipv6Bytes(ip);
  if (!bytes) {
    return null;
  }
  const prefixZero = bytes.slice(0, 10).every((b) => b === 0);
  const mapped = prefixZero && bytes[10] === 0xff && bytes[11] === 0xff;
  const compatible =
    prefixZero && bytes[10] === 0 && bytes[11] === 0 && !(bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0 && (bytes[15] === 0 || bytes[15] === 1));
  if (!mapped && !compatible) {
    return null;
  }
  return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
}

export function isBlockedIpv4(ip: string): boolean {
  if (net.isIP(ip) !== 4) {
    return true;
  }
  return (
    inCidr4(ip, "0.0.0.0", 8) ||
    inCidr4(ip, "10.0.0.0", 8) ||
    inCidr4(ip, "100.64.0.0", 10) ||
    inCidr4(ip, "127.0.0.0", 8) ||
    inCidr4(ip, "169.254.0.0", 16) ||
    inCidr4(ip, "172.16.0.0", 12) ||
    inCidr4(ip, "192.0.0.0", 24) ||
    inCidr4(ip, "192.0.2.0", 24) ||
    inCidr4(ip, "192.168.0.0", 16) ||
    inCidr4(ip, "198.18.0.0", 15) ||
    inCidr4(ip, "198.51.100.0", 24) ||
    inCidr4(ip, "203.0.113.0", 24) ||
    inCidr4(ip, "224.0.0.0", 4) ||
    inCidr4(ip, "240.0.0.0", 4)
  );
}

export function isBlockedIpv6(ip: string): boolean {
  const mapped = mappedIpv4(ip);
  if (mapped) {
    return isBlockedIpv4(mapped);
  }
  const bytes = ipv6Bytes(ip);
  if (!bytes) {
    return true;
  }
  const first = bytes[0];
  const second = bytes[1];
  // Unspecified and loopback
  if (bytes.every((b, i) => (i < 15 ? b === 0 : b === 0 || b === 1))) {
    return true;
  }
  // Unique local fc00::/7
  if ((first & 0xfe) === 0xfc) {
    return true;
  }
  // Link-local fe80::/10
  if (first === 0xfe && (second & 0xc0) === 0x80) {
    return true;
  }
  // Multicast ff00::/8
  if (first === 0xff) {
    return true;
  }
  // Discard prefix 100::/64
  if (
    first === 0x01 &&
    second === 0x00 &&
    bytes.slice(2, 8).every((b) => b === 0)
  ) {
    return true;
  }
  // Documentation 2001:db8::/32
  if (first === 0x20 && second === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) {
    return true;
  }
  // Teredo 2001::/32
  if (first === 0x20 && second === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) {
    return true;
  }
  const embedded = embeddedIpv4(bytes);
  if (embedded) {
    return isBlockedIpv4(embedded);
  }
  return false;
}

function ipv4FromBytes(bytes: number[], offset: number): string {
  return `${bytes[offset]}.${bytes[offset + 1]}.${bytes[offset + 2]}.${bytes[offset + 3]}`;
}

function embeddedIpv4(bytes: number[]): string | null {
  // NAT64 well-known prefix 64:ff9b::/96, IPv4 in the last 32 bits.
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes.slice(4, 12).every((b) => b === 0)
  ) {
    return ipv4FromBytes(bytes, 12);
  }
  // NAT64 local-use 64:ff9b:1::/48. RFC 6052 /48 places IPv4 in bits 48-63 and 72-87.
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes[4] === 0x00 &&
    bytes[5] === 0x01
  ) {
    return `${bytes[6]}.${bytes[7]}.${bytes[9]}.${bytes[10]}`;
  }
  // 6to4 2002::/16, IPv4 in bits 16-47.
  if (bytes[0] === 0x20 && bytes[1] === 0x02) {
    return ipv4FromBytes(bytes, 2);
  }
  return null;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip);
  }
  if (version === 6) {
    return isBlockedIpv6(ip);
  }
  const mapped = mappedIpv4(ip);
  if (mapped) {
    return isBlockedIpv4(mapped);
  }
  return true;
}

function defaultPort(protocol: string): string {
  return protocol === "https:" ? "443" : "80";
}

export function parsePreviewUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new PreviewUrlError("invalid url");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new PreviewUrlError("only http and https are allowed");
  }
  if (parsed.username || parsed.password) {
    throw new PreviewUrlError("credentials are not allowed");
  }
  const port = parsed.port || defaultPort(parsed.protocol);
  if (port !== "80" && port !== "443") {
    throw new PreviewUrlError("only ports 80 and 443 are allowed");
  }
  if (parsed.protocol === "http:" && port !== "80") {
    throw new PreviewUrlError("only ports 80 and 443 are allowed");
  }
  if (parsed.protocol === "https:" && port !== "443") {
    throw new PreviewUrlError("only ports 80 and 443 are allowed");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) {
    throw new PreviewUrlError("host is required");
  }
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new PreviewUrlError("host is not allowed");
  }
  if (net.isIP(host) && isBlockedIp(host)) {
    throw new PreviewUrlError("address is not allowed");
  }
  return parsed;
}

export async function defaultLookup(hostname: string): Promise<LookupAddress[]> {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((row) => ({
    address: row.address,
    family: row.family === 6 ? 6 : 4,
  }));
}

export async function resolvePublicAddress(
  hostname: string,
  lookup: LookupFn = defaultLookup,
): Promise<LookupAddress> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new PreviewUrlError("address is not allowed");
    }
    return { address: host, family: net.isIP(host) === 6 ? 6 : 4 };
  }
  let addresses: LookupAddress[];
  try {
    addresses = await lookup(host);
  } catch {
    throw new PreviewUrlError("dns lookup failed");
  }
  if (addresses.length === 0) {
    throw new PreviewUrlError("dns lookup failed");
  }
  for (const row of addresses) {
    if (isBlockedIp(row.address)) {
      throw new PreviewUrlError("address is not allowed");
    }
  }
  return addresses[0];
}

export async function assertSafePreviewUrl(
  raw: string,
  lookup: LookupFn = defaultLookup,
): Promise<{ url: URL; address: LookupAddress }> {
  const url = parsePreviewUrl(raw);
  const address = await resolvePublicAddress(url.hostname, lookup);
  return { url, address };
}
