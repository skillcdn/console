import { hasForbiddenCodePoint } from "@skillcdn/console/api";

// Where a client is, as the proxy or CDN in front of the console names it (ADR-0241): the
// country as a code, the region and the city as text. Read from a trusted proxy alone, like the
// address (deploy/README.md), and only ever shown: to the person whose session it is, and to the
// person asked to approve a connection. Nothing is decided by it, and the console holds no table
// of addresses of its own: the proxy in front already has one.

/** Where a client is, each part as far as the proxy said it. */
export interface ClientPlace {
  /** ISO 3166-1 alpha-2, upper case. */
  readonly country: string | undefined;
  readonly region: string | undefined;
  readonly city: string | undefined;
}

/** The headers a trusted proxy names the client's place in, each where the operator named one. */
export interface PlaceHeaders {
  readonly country?: string | undefined;
  readonly region?: string | undefined;
  readonly city?: string | undefined;
}

/** The proxies whose headers one setting names at once (`PROXY_HEADERS`), each header lower case. */
export const PROXY_HEADER_PRESETS = {
  // Region and city come with the zone's managed transform "Add visitor location headers".
  cloudflare: {
    address: "cf-connecting-ip",
    country: "cf-ipcountry",
    region: "cf-region",
    city: "cf-ipcity",
  },
  // Each only where the distribution's origin request policy forwards it.
  cloudfront: {
    address: "cloudfront-viewer-address",
    country: "cloudfront-viewer-country",
    region: "cloudfront-viewer-country-region-name",
    city: "cloudfront-viewer-city",
  },
} as const;

export type ProxyHeaderPreset = keyof typeof PROXY_HEADER_PRESETS;

/** How long the name of a region or a city may be. */
export const MAX_PLACE_LENGTH = 80;
/** Past this a header is no name of a place, whatever it decodes to. */
const MAX_HEADER_LENGTH = 1024;
/** The codes proxies send for a country they could not tell: unknown, and Tor. */
const NO_COUNTRY = new Set(["XX", "T1"]);

/** A country as a proxy names it, upper case, or nothing for what is no country it could tell. */
export function normalizeCountry(value: string | null | undefined): string | undefined {
  const text = value?.trim().toUpperCase();
  return text !== undefined && /^[A-Z]{2}$/.test(text) && !NO_COUNTRY.has(text) ? text : undefined;
}

/** C0 controls, DEL and the C1 controls: nothing of a name. */
const isControl = (code: number): boolean => code <= 0x1f || (code >= 0x7f && code <= 0x9f);

const withoutControls = (text: string): string =>
  Array.from(text)
    .filter((character) => !isControl(character.codePointAt(0) ?? 0))
    .join("");

/**
 * A header's value as the bytes it arrived as, when it holds no character past U+00FF: an HTTP
 * header is read one byte a character, so a name sent as UTF-8 arrives as its bytes.
 */
function bytesOf(value: string): Uint8Array | undefined {
  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code > 0xff) {
      return undefined;
    }
    bytes[index] = code;
  }
  return bytes;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** The text a header's bytes spell as UTF-8, when they are UTF-8 and more than ASCII. */
function readAsUtf8(value: string): string {
  const bytes = bytesOf(value);
  if (bytes === undefined || !bytes.some((byte) => byte >= 0x80)) {
    return value;
  }
  try {
    return utf8.decode(bytes);
  } catch {
    return value;
  }
}

/** The text with its percent-encoding taken off, when all of it is valid; else as it is. */
function percentDecoded(value: string): string {
  if (!value.includes("%")) {
    return value;
  }
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The name of a region or a city as a trusted proxy sent it: percent-encoding decoded when it
 * is valid, a name sent as UTF-8 read as such, control characters dropped, cut to
 * {@link MAX_PLACE_LENGTH} characters. Nothing when nothing is left, which is a place that is
 * not known, and for a value that carries what no name does.
 */
export function normalizePlaceText(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined || value.length > MAX_HEADER_LENGTH) {
    return undefined;
  }
  const text = withoutControls(percentDecoded(readAsUtf8(value))).trim();
  if (text === "" || hasForbiddenCodePoint(text)) {
    return undefined;
  }
  return Array.from(text).slice(0, MAX_PLACE_LENGTH).join("").trim();
}

/** The place the headers name, or nothing when they name no part of one. */
export function readPlace(headers: Headers, names: PlaceHeaders): ClientPlace | undefined {
  const read = (name: string | undefined): string | null =>
    name === undefined ? null : headers.get(name);
  const place: ClientPlace = {
    country: normalizeCountry(read(names.country)),
    region: normalizePlaceText(read(names.region)),
    city: normalizePlaceText(read(names.city)),
  };
  return place.country === undefined && place.region === undefined && place.city === undefined
    ? undefined
    : place;
}
