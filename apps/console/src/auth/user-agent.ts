import type { SessionDevice } from "@skillcdn/console/api";

// What a browser calls itself, read for a person looking at where they are signed in (board
// #309, ADR-0241): the kind of device, the browser with its major version and the platform, by
// what a user-agent string names, so that a session reads as "Chrome 142 on Windows". Nothing
// exact and nothing trusted: the string is the browser's own word, kept as text, shown as text
// and deciding nothing. What it does not state is left out rather than guessed.

export interface ClientDescription {
  /** The browser's family (`Chrome`, `Safari`), or `null` when the string names none known here. */
  readonly browser: string | null;
  /** The browser's major version, as the string states it, or `null`. */
  readonly browserVersion: string | null;
  /** The platform's family (`Windows`, `iOS`), or `null`. */
  readonly platform: string | null;
  /** What it runs on: a desktop, a phone or a tablet, or `null` when the string does not say. */
  readonly device: SessionDevice | null;
}

/** The tokens a browser family is known by, the more specific first: a browser built on another names both. */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/\b(?:Edg|Edge|EdgA|EdgiOS)\/(\d{1,4})/, "Edge"],
  [/\b(?:OPR|OPT)\/(\d{1,4})/, "Opera"],
  [/\bSamsungBrowser\/(\d{1,4})/, "Samsung Internet"],
  [/\b(?:Firefox|FxiOS)\/(\d{1,4})/, "Firefox"],
  [/\b(?:Chrome|CriOS)\/(\d{1,4})/, "Chrome"],
];
/** Safari names its version apart from the token every WebKit browser carries. */
const SAFARI = /\bVersion\/(\d{1,4})[\d.]* (?:Mobile\/\S+ )?Safari\//;
/** Past this a string says nothing more worth reading: a header may be long. */
const MAX_READ_LENGTH = 512;

function browserOf(agent: string): { readonly name: string; readonly version: string } | undefined {
  for (const [pattern, name] of BROWSERS) {
    const version = pattern.exec(agent)?.[1];
    if (version !== undefined) {
      return { name, version };
    }
  }
  const version = SAFARI.exec(agent)?.[1];
  return version === undefined ? undefined : { name: "Safari", version };
}

function platformOf(
  agent: string,
): { readonly name: string; readonly device: SessionDevice } | undefined {
  // The first comment of a user agent is where a browser says what it runs on.
  const comment = /\(([^)]*)\)/.exec(agent)?.[1] ?? "";
  const apple = /\b(iPhone|iPad|iPod)\b/.exec(comment)?.[1];
  if (apple !== undefined) {
    return { name: "iOS", device: apple === "iPad" ? "tablet" : "phone" };
  }
  if (/\bAndroid\b/.test(comment)) {
    // An Android browser asks for the mobile pages on a phone, and not on a tablet.
    return { name: "Android", device: /\bMobile\b/.test(agent) ? "phone" : "tablet" };
  }
  if (/\bWindows\b/.test(comment)) {
    return { name: "Windows", device: "desktop" };
  }
  if (/\bCrOS\b/.test(comment)) {
    return { name: "ChromeOS", device: "desktop" };
  }
  if (/\bMac(?:intosh| OS X)\b/.test(comment)) {
    return { name: "macOS", device: "desktop" };
  }
  if (/\b(?:Linux|X11)\b/.test(comment)) {
    return { name: "Linux", device: "desktop" };
  }
  return undefined;
}

/** What a user-agent string names: the browser and its major version, the platform and the kind of device, `null` for each it does not. */
export function describeUserAgent(userAgent: string | null | undefined): ClientDescription {
  if (userAgent === null || userAgent === undefined || userAgent.length === 0) {
    return { browser: null, browserVersion: null, platform: null, device: null };
  }
  const text = userAgent.slice(0, MAX_READ_LENGTH);
  const browser = browserOf(text);
  const platform = platformOf(text);
  return {
    browser: browser?.name ?? null,
    browserVersion: browser?.version ?? null,
    platform: platform?.name ?? null,
    device: platform?.device ?? null,
  };
}
