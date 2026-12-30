import { BlockList, isIP } from "node:net";

// Who a request is from, behind a reverse proxy or not (deploy/README.md). Forwarding headers
// are believed only from a peer the operator named: anyone can send them.

/** A network in CIDR notation, already validated. */
export interface Cidr {
  readonly address: string;
  readonly prefix: number;
  readonly family: "ipv4" | "ipv6";
}

/** How many entries of a forwarding chain are looked at, counted from the nearest proxy. */
const MAX_FORWARDED_HOPS = 20;

/** Parses `10.0.0.0/8`, `::1/128` or a bare address (which means just that address). */
export function parseCidr(text: string): Cidr | undefined {
  const [address, prefixText, ...rest] = text.trim().split("/");
  if (address === undefined || rest.length > 0) {
    return undefined;
  }
  const version = isIP(address);
  if (version === 0) {
    return undefined;
  }
  const widest = version === 4 ? 32 : 128;
  if (prefixText === undefined) {
    return { address, prefix: widest, family: version === 4 ? "ipv4" : "ipv6" };
  }
  if (!/^\d{1,3}$/.test(prefixText)) {
    return undefined;
  }
  const prefix = Number(prefixText);
  return prefix > widest ? undefined : { address, prefix, family: version === 4 ? "ipv4" : "ipv6" };
}

/** `::ffff:10.0.0.1`, which a dual-stack listener reports for an IPv4 peer, becomes `10.0.0.1`. */
export function normalizeAddress(address: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  return mapped?.[1] !== undefined && isIP(mapped[1]) === 4 ? mapped[1] : address;
}

/** The eight groups of an IPv6 address, as numbers. */
function groupsOfIpv6(address: string): readonly number[] {
  const groupsOf = (part: string | undefined): string[] =>
    part === undefined || part === "" ? [] : part.split(":");
  const [front, back] = (address.split("%")[0] ?? "").split("::");
  const before = groupsOf(front);
  const after = groupsOf(back);
  // An IPv4 address written at the end stands for two groups.
  const written = before.length + after.length + (address.includes(".") ? 1 : 0);
  const all = [...before, ...Array<string>(Math.max(0, 8 - written)).fill("0"), ...after];
  return all.map((group) => Number.parseInt(group, 16));
}

/**
 * What an address is counted as, where something is counted by it (ADR-0047, ADR-0366): an IPv4
 * address as itself, and an IPv6 one as its network of 64 bits, since that much is handed to one
 * client, which asks from as many addresses of it as it likes. Anything else is given back as it
 * is.
 */
export function networkOf(address: string): string {
  return networksOf(address).at(-1) ?? address;
}

/**
 * The networks an address lies in, the widest first and `networkOf` last: what is handed to one
 * holder is a wide network as often as a narrow one, and somebody with a network of 48 bits asks
 * from sixty-five thousand of 64. Of an IPv6 address those of 32, 48, 56 and 64 bits, which are
 * the sizes a provider, a site, a home and one line are handed; of an IPv4 one those of 16 and 24
 * bits, and itself.
 */
export function networksOf(address: string): readonly string[] {
  const version = isIP(address);
  if (version === 4) {
    const parts = address.split(".");
    return [`${parts.slice(0, 2).join(".")}/16`, `${parts.slice(0, 3).join(".")}/24`, address];
  }
  if (version !== 6) {
    return [address];
  }
  const [first = 0, second = 0, third = 0, fourth = 0] = groupsOfIpv6(address);
  const named = (groups: readonly number[], bits: number): string =>
    `${groups.map((group) => group.toString(16)).join(":")}::/${bits}`;
  return [
    named([first, second], 32),
    named([first, second, third], 48),
    named([first, second, third, fourth & 0xff00], 56),
    named([first, second, third, fourth], 64),
  ];
}

/** One entry of a forwarding header: an address, optionally in brackets or with a port. */
function parseForwardedEntry(entry: string): string | undefined {
  const text = entry.trim();
  const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(text);
  const withPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(text);
  const candidate = bracketed?.[1] ?? withPort?.[1] ?? text;
  return isIP(candidate) === 0 ? undefined : normalizeAddress(candidate);
}

/**
 * The headers that carry an address with the port the client sent from after its last colon,
 * an IPv6 address without brackets: read there and nowhere else, since `2001:db8::1:443` is an
 * address by itself.
 */
const ADDRESS_WITH_PORT_HEADERS: ReadonlySet<string> = new Set(["cloudfront-viewer-address"]);

/** An address followed by `:<port>`, read by the last colon; nothing for anything else. */
function parseAddressWithPort(value: string): string | undefined {
  const text = value.trim();
  const colon = text.lastIndexOf(":");
  const port = text.slice(colon + 1);
  const address = text.slice(0, colon);
  return colon > 0 && /^\d{1,5}$/.test(port) && isIP(address) !== 0
    ? normalizeAddress(address)
    : undefined;
}

export interface ClientAddressResolver {
  /** True when the peer is a proxy whose headers are believed. */
  readonly isTrusted: (peerAddress: string | undefined) => boolean;
  /**
   * The address of the client. Forwarding headers count only when the peer is a trusted proxy:
   * anyone can send them, so from anyone else they are noise at best.
   */
  readonly resolve: (peerAddress: string | undefined, headers: Headers) => string | undefined;
}

export function createClientAddressResolver(options: {
  readonly trustedProxies: readonly Cidr[];
  /** Lowercase. `x-forwarded-for` is read as a chain; any other header as one address. */
  readonly header: string;
}): ClientAddressResolver {
  const trusted = new BlockList();
  for (const cidr of options.trustedProxies) {
    trusted.addSubnet(cidr.address, cidr.prefix, cidr.family);
  }
  const inTrusted = (address: string): boolean =>
    trusted.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");

  const isTrusted = (peerAddress: string | undefined): boolean =>
    peerAddress !== undefined &&
    isIP(normalizeAddress(peerAddress)) !== 0 &&
    inTrusted(normalizeAddress(peerAddress));

  const resolve = (peerAddress: string | undefined, headers: Headers): string | undefined => {
    if (peerAddress === undefined) {
      return undefined;
    }
    const peer = normalizeAddress(peerAddress);
    if (!isTrusted(peer)) {
      return peer;
    }
    const value = headers.get(options.header);
    if (value === null) {
      return peer;
    }
    if (ADDRESS_WITH_PORT_HEADERS.has(options.header)) {
      return parseAddressWithPort(value) ?? peer;
    }
    if (options.header !== "x-forwarded-for") {
      return parseForwardedEntry(value) ?? peer;
    }
    // Each proxy appends the address it saw. Walking from the right, the first address that is
    // not one of our proxies is the client; everything to its left is whatever the client sent.
    let client = peer;
    for (const entry of value.split(",").slice(-MAX_FORWARDED_HOPS).reverse()) {
      const address = parseForwardedEntry(entry);
      if (address === undefined) {
        break;
      }
      client = address;
      if (!inTrusted(address)) {
        break;
      }
    }
    return client;
  };

  return { isTrusted, resolve };
}

const REQUEST_ID = /^[A-Za-z0-9._:=/+-]{1,128}$/;

/** A request id handed over by a trusted proxy, if it looks like one. */
export function acceptRequestId(value: string | null): string | undefined {
  return value !== null && REQUEST_ID.test(value) ? value : undefined;
}
