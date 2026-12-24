import { type LookupAddress, type LookupOptions, lookup } from "node:dns";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { secretHostOf } from "../secret-host.js";

// Which pages may be around a frame while a secret is typed into it: the program that drives the
// browser types by keys, which go wherever the focus is, and a page around a frame can take the
// focus in the middle of them. A page of the frame's own host, or of a domain above it, may
// (ADR-0226). A page beside it may where both stand under one domain and the frame's own service,
// asked here and not by any page, tells that very page from another as one that may hold it
// (ADR-0331). Whatever is not known for certain is no.

/** A host as a browser says one: its name, its port, and whether the name is an address in numbers. */
function partsOf(host: string): {
  readonly name: string;
  readonly port: string;
  readonly numbered: boolean;
} {
  const bracketed = /^(\[[^\]]*\])(?::(\d+))?$/.exec(host);
  if (bracketed !== null) {
    return { name: bracketed[1] ?? "", port: bracketed[2] ?? "", numbered: true };
  }
  const colon = host.lastIndexOf(":");
  const name = colon === -1 ? host : host.slice(0, colon);
  // A browser reads a name whose last part is a number as an address of the fourth version.
  return {
    name,
    port: colon === -1 ? "" : host.slice(colon + 1),
    numbered: /(?:^|\.)\d+\.?$/.test(name),
  };
}

/**
 * Whether a host is this machine's own, which a browser trusts by plain http as it trusts
 * https: what is typed there crosses no network.
 */
export function isLoopbackHost(host: string): boolean {
  const { name } = partsOf(host);
  const bare = name.endsWith(".") ? name.slice(0, -1) : name;
  return (
    bare === "localhost" ||
    bare.endsWith(".localhost") ||
    bare === "[::1]" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(bare)
  );
}

/**
 * The host of a page around a frame by its origin, as the browser's list of those pages says
 * one, where nobody on the way could have changed the page: one that came by https, or by http
 * on this machine. Nothing for any other, and for an origin with no host to name (`null`).
 */
export function sealedHostOf(origin: string): string | undefined {
  const found = /^(https?):\/\/([^/\s]+)$/.exec(origin);
  const at = found?.[2];
  return found === null ||
    at === undefined ||
    secretHostOf(at) !== at ||
    (found[1] === "http" && !isLoopbackHost(at))
    ? undefined
    : at;
}

/**
 * Whether a page at `origin` may be around a frame of `host` with nobody asked: one at the
 * frame's own host, or at a domain its host is under, whose holder holds the frame's host's name
 * already. Another of the same site, `www.` beside `login.`, cannot be told from two parties
 * under one public suffix without the list of those.
 */
export function mayBeAround(origin: string, host: string): boolean {
  const at = sealedHostOf(origin);
  if (at === undefined) {
    return false;
  }
  if (at === host) {
    return true;
  }
  const above = partsOf(at);
  const frame = partsOf(host);
  return (
    above.name.length > 0 &&
    above.port === frame.port &&
    !above.numbered &&
    !frame.numbered &&
    frame.name.endsWith(`.${above.name}`)
  );
}

/** How many labels of a name, its last first, are the domain it stands under. */
const labelsOfDomain = ([last = "", before = ""]: readonly string[]): number =>
  last.length === 2 && before.length <= 3 ? 3 : 2;

/**
 * Whether two hosts end in the same two labels, as `appstore.example.com` and
 * `id.example.com` do; in the same three where the last two are of the shape a country's
 * registry sells names under, `co.uk` or `or.kr`, two letters after three at the most. It is no
 * list of public suffixes and no proof of one holder by itself: it is read only of a page that
 * the frame's own service names (ADR-0331).
 */
export function underOneDomain(one: string, other: string): boolean {
  const [a, b] = [partsOf(one), partsOf(other)];
  if (a.numbered || b.numbered) {
    return false;
  }
  const [left, right] = [a.name.split(".").reverse(), b.name.split(".").reverse()];
  const apart = left.findIndex((label, at) => label.length === 0 || label !== right[at]);
  const same = apart === -1 ? left.length : apart;
  return same >= labelsOfDomain(left);
}

/** A text with every percent sign of an address's spelling read, however often it was spelled anew. */
function plainly(text: string): string {
  for (let said = text; ; ) {
    // A percent sign spelled over and over is read at once: one time after the other takes seconds.
    const read = said
      .replace(/%(?:25)+/g, "%")
      .replace(/%([0-9a-f]{2})/gi, (_spelled, code: string) =>
        String.fromCharCode(Number.parseInt(code, 16)),
      );
    if (read === said) {
      return said;
    }
    said = read;
  }
}

/** Whether a text holds a name: as it stands, or in base64 or hex wherever in a run of signs that begins. */
function holdsName(text: string, name: string): boolean {
  const said = plainly(text);
  const hidden = (signs: RegExp, how: "base64" | "hex"): string[] =>
    (said.match(signs) ?? []).flatMap((run) =>
      [0, 1, 2, 3].map((from) => plainly(Buffer.from(run.slice(from), how).toString("latin1"))),
    );
  return [said, ...hidden(/[\w+/-]{8,}/g, "base64"), ...hidden(/[0-9a-f]{8,}/gi, "hex")].some(
    (one) => one.toLowerCase().includes(name),
  );
}

/** A label of the shape of another: a digit for a digit, a letter for a letter, the rest as it stands. */
const labelLike = (label: string, random: () => number): string =>
  label
    .replace(/\d/g, () => Math.floor(random() * 10).toString())
    .replace(/[a-z]/g, () => Math.floor(10 + random() * 26).toString(36));

/** What a service is asked of a frame: the frame's address, and the origin of the page it is asked as from within. */
export interface FramingQuestion {
  readonly address: string;
  readonly around: string;
}

/**
 * The question of a frame at `address` asked as for a page that is not there, in the place of the
 * one at `origin`: a page beside that one, by a name of the same shape and never that page's or
 * the frame's, whose host stands in the address wherever the other's stood (ADR-0331). A service
 * that takes names of a shape alone takes this one too.
 *
 * Nothing where the address holds the page's host spelled in another way, or a sign that a reader
 * of addresses or of JSON takes for another or for none: a service that names the page it was
 * told of to that very page alone would name nobody then, as one that knows its pages does. And
 * nothing for a page whose name begins with `xn--`, whose shape no made-up name has.
 */
export function askedForNobody(
  address: URL,
  origin: string,
  random: () => number,
): FramingQuestion | undefined {
  const { name, port } = partsOf(new URL(origin).host);
  const labels = name.split(".");
  const beside = labels.length > labelsOfDomain([...labels].reverse()) ? labels.slice(1) : labels;
  const nobody = Array.from({ length: 16 }, () =>
    [labelLike(labels[0] ?? "", random), ...beside].join("."),
  ).find((one) => one !== name && one !== partsOf(address.host).name);
  const said = `${address.pathname}${address.search}`;
  if (nobody === undefined || name.startsWith("xn--") || /[^ -~]|\\/.test(plainly(said))) {
    return undefined;
  }
  const told = said.replaceAll(name, nobody);
  return holdsName(told, name)
    ? undefined
    : {
        address: `${address.origin}${told}`,
        around: `https://${nobody}${port === "" ? "" : `:${port}`}`,
      };
}

/**
 * Whether a page at `origin` is one a frame's own service may let be around its frame of
 * `host`: beside it, by https and under one domain. The rest are refused before any service is
 * asked.
 */
export function mayBeNamed(origin: string, host: string): boolean {
  const at = origin.startsWith("https://") ? sealedHostOf(origin) : undefined;
  return at !== undefined && underOneDomain(at, host);
}

/** Who may hold a frame by each policy of an answer that says it (`frame-ancestors`), in small letters. */
const framersIn = (policies: readonly string[]): string[][] =>
  policies
    .flatMap((value) => value.toLowerCase().split(","))
    .flatMap((policy) => {
      const said = policy
        .split(";")
        .map((directive) => directive.split(/[\t\n\f\r ]+/).filter((word) => word.length > 0))
        // The first of a name counts, and a browser passes over another after it.
        .find(([name]) => name === "frame-ancestors");
      return said === undefined ? [] : [said.slice(1)];
    });

/**
 * Whether the policies a frame was answered with name a page as one that may hold it: each that
 * says who may (`frame-ancestors`) names the page's very origin, and one at least does. A word
 * for more than one address, `*`, `https:` or `*.example.com`, names nobody here, and a policy
 * that only reports is none. `X-Frame-Options` is not read: the browsers of today pass over it
 * where it names an origin.
 */
export function namesPage(policies: readonly string[], origin: string): boolean {
  const at = origin.startsWith("https://") ? sealedHostOf(origin) : undefined;
  if (at === undefined) {
    return false;
  }
  const lists = framersIn(policies);
  return (
    lists.length > 0 &&
    lists.every((words) =>
      words.some((word) => {
        const named = /^(?:https:\/\/)?([^/]+)\/?$/.exec(word)?.[1];
        return named !== undefined && named.replace(/:443$/, "") === at;
      }),
    )
  );
}

/**
 * Whether what a service answered as for the page at `nobody`, which is not there, tells the one
 * at `origin` from it: the made-up host stands nowhere in it, and no word on who may hold the
 * frame lets the other page in, by its host or as one for more than one address. Whatever writes
 * back what it was told, or had kept, names one of the two; and a list that is the same whoever
 * asks cannot be told from that.
 */
export function tellsApart(policies: readonly string[], origin: string, nobody: string): boolean {
  const { hostname } = new URL(origin);
  const letsIn = (word: string): boolean => {
    const wide = /(?:^|\/\/)\*([^:/]*)|^[^/]+:$/.exec(word);
    return word.includes(hostname) || (wide !== null && hostname.endsWith(wide[1] ?? ""));
  };
  return !(
    policies.join(" ").toLowerCase().includes(new URL(nobody).hostname) ||
    framersIn(policies).flat().some(letsIn)
  );
}

/** How long a service has to say who may hold its frame, from the look for its name to its last header. */
const ANSWER_MS = 5_000;
/** How much of an answer's head is read: a policy may be long, and more than this is no answer. */
const MAX_HEAD_BYTES = 64 * 1024;
/** The longest address of a frame that is asked about. */
export const MAX_FRAME_ADDRESS_LENGTH = 8 * 1024;

/** The networks of a machine and of whoever it stands beside, where no service on the internet is. */
const NEAR = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  NEAR.addSubnet(address, prefix, "ipv4");
}
/** What of the sixth version is handed out to the internet, and in it the ways to an address of the fourth. */
const FAR_SIX = new BlockList();
FAR_SIX.addSubnet("2000::", 3, "ipv6");
const FOUR_IN_SIX = new BlockList();
FOUR_IN_SIX.addSubnet("2001::", 32, "ipv6");
FOUR_IN_SIX.addSubnet("2002::", 16, "ipv6");

/** Whether an address a name resolved to is one of the internet's. */
export function isFarAddress(address: string): boolean {
  const version = isIP(address);
  return version === 4
    ? !NEAR.check(address, "ipv4")
    : version === 6 && FAR_SIX.check(address, "ipv6") && !FOUR_IN_SIX.check(address, "ipv6");
}

/** The system's look for a name's addresses, all of them; a test plays it. */
export type Resolve = (
  hostname: string,
  options: LookupOptions & { readonly all: true },
  callback: (error: NodeJS.ErrnoException | null, found: LookupAddress[]) => void,
) => void;

/**
 * How a connection finds the address of a name: looked for once, and the connection made to
 * what was found, so that the address held to `isFarAddress` is the one that is asked. One
 * address among several that is this machine's or its network's refuses them all.
 */
export const farOnly =
  (resolve: Resolve): LookupFunction =>
  (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (error, found) => {
      const [first] = found ?? [];
      if (
        error !== null ||
        first === undefined ||
        !found.every(({ address }) => isFarAddress(address))
      ) {
        callback(error ?? new Error("no address of the internet"), []);
      } else if (options.all === true) {
        callback(null, found);
      } else {
        callback(null, first.address, first.family);
      }
    });
  };

/**
 * Asks a frame's own service who may hold it, as from within the page at `around`: the policies
 * of its answer, none where it has none, and nothing at all where no plain answer came.
 */
export type AskFraming = (
  address: string,
  around: string,
) => Promise<readonly string[] | undefined>;

export interface FramingAskOptions {
  /** What sends the request, `node:https` where left out; a test plays the service without a certificate. */
  readonly send?:
    | ((
        options: RequestOptions,
        answered: (response: IncomingMessage) => void,
      ) => {
        on(event: "error", listener: () => void): unknown;
        destroy(): unknown;
        end(): unknown;
      })
    | undefined;
  readonly resolve?: Resolve | undefined;
  readonly withinMs?: number | undefined;
}

/**
 * Asks the service of a frame, by one request of this process's own, whether a page may hold
 * it: the frame's address, https alone, asked for as the browser asked for it from within that
 * page (`around`, its origin), and with no cookie. What the frame's page says of itself would
 * be a page's word, and a request a script in it sends names itself as where it comes from; an
 * answer to this one is the word of whoever holds the host's certificate.
 *
 * Only a plain 200 is an answer, with its head within `MAX_HEAD_BYTES`, and its body is not read:
 * a page turned away, too many requests and a failure say nothing of who may hold the frame. A
 * redirect is followed nowhere, and an address of this machine or its network is not asked,
 * whatever name it goes by, nor any address in numbers.
 */
export function createFramingAsk(options: FramingAskOptions = {}): AskFraming {
  const send = options.send ?? httpsRequest;
  return (address, around) =>
    new Promise((resolve) => {
      const url = URL.canParse(address) ? new URL(address) : undefined;
      if (
        url === undefined ||
        url.protocol !== "https:" ||
        // No name is looked for where an address stands in its place, and so none is held to
        // `farOnly`.
        partsOf(url.hostname).numbered ||
        address.length > MAX_FRAME_ADDRESS_LENGTH
      ) {
        resolve(undefined);
        return;
      }
      const request = send(
        {
          method: "GET",
          hostname: url.hostname,
          port: url.port === "" ? 443 : Number(url.port),
          path: `${url.pathname}${url.search}`,
          headers: { Accept: "text/html", Referer: `${around}/` },
          lookup: farOnly(options.resolve ?? lookup),
          maxHeaderSize: MAX_HEAD_BYTES,
          // A connection of its own, by no proxy, and to nobody but the holder of the host's
          // certificate, whatever the process was started with.
          agent: false,
          rejectUnauthorized: true,
        },
        (response) => {
          const said = response.headersDistinct["content-security-policy"] ?? [];
          response.destroy();
          over(response.statusCode === 200 ? said : undefined);
        },
      );
      const timer = setTimeout(() => {
        request.destroy();
        over(undefined);
      }, options.withinMs ?? ANSWER_MS);
      const over = (said: readonly string[] | undefined): void => {
        clearTimeout(timer);
        resolve(said);
      };
      request.on("error", () => over(undefined));
      request.end();
    });
}
