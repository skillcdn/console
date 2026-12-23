import type { SealOutcome, SecretPlacement, SecretSeal } from "@skillcdn/console/plugin";
import {
  ANSWER_PATH,
  isPluginSecretKey,
  markAnswerPath,
  PluginRefusal,
  readAnswerPath,
  WITHHELD_MARK,
} from "@skillcdn/console/plugin";

// Where a secret goes into an outbound request, and what of an answer is sealed as one
// (docs/specs/plugins/outbound-requests-and-secrets.md, "Outbound requests and secrets",
// `ctx.fetch`; ADR-0070): pure, so that the tests need no network. The console puts a secret in and
// takes a secret out; the plugin names the places. What the console put in or took out never
// reaches the plugin in the answer, in any form it knows.

/** Headers a plugin does not set: the connection's own, and what the console puts in itself. */
export const FIXED_HEADERS: ReadonlySet<string> = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "expect",
]);

/** A request as the placements change it: the URL, the headers and the body, each its own copy. */
export interface Placed {
  readonly url: URL;
  readonly headers: Record<string, string>;
  readonly body: Uint8Array | undefined;
}

const FORM = "application/x-www-form-urlencoded";
const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** The media type of the request, from its `content-type` header, lowercase and without parameters. */
function mediaTypeOf(headers: Readonly<Record<string, string>>): string {
  return (headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

/**
 * A scheme of the `authorization` header as a plugin may name one (ADR-0328): a letter, then
 * letters, digits or `-`, so that nothing written there ends the header or begins another.
 */
const AUTHORIZATION_SCHEME = /^[A-Za-z][A-Za-z0-9-]{0,31}$/;

/**
 * Puts one secret where `as` says: a header, `Authorization: Bearer`, the `authorization` header
 * under a scheme the plugin names, a query parameter, basic authentication, or a field of a JSON
 * or a form body, which the console reads and writes again so that the plugin never holds the
 * value beside the rest.
 */
export function placeSecret(placed: Placed, as: SecretPlacement, value: string): Placed {
  if (as === "basic") {
    return {
      ...placed,
      headers: {
        ...placed.headers,
        authorization: `Basic ${Buffer.from(value, "utf8").toString("base64")}`,
      },
    };
  }
  if (as === "bearer") {
    return { ...placed, headers: { ...placed.headers, authorization: `Bearer ${value}` } };
  }
  if (as.startsWith("authorization:")) {
    const scheme = as.slice("authorization:".length);
    if (!AUTHORIZATION_SCHEME.test(scheme)) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        "the secret's authorization scheme is a letter, then letters, digits or -, up to 32",
      );
    }
    // The pair of basic authentication is encoded by `basic`, which knows the password alone to
    // take out of an answer: a value written under the scheme as it is would be neither.
    if (scheme.toLowerCase() === "basic") {
      throw new PluginRefusal(
        "plugin.invalid_args",
        "basic authentication is placed as basic, which encodes the pair",
      );
    }
    // The scheme as the plugin spells it, since a service may read its case, and the value as the
    // service handed it out: what is taken out of an answer is the value, as for a bearer.
    return { ...placed, headers: { ...placed.headers, authorization: `${scheme} ${value}` } };
  }
  if (as.startsWith("header:")) {
    const name = as.slice("header:".length).toLowerCase();
    if (name.length === 0 || FIXED_HEADERS.has(name)) {
      throw new PluginRefusal("plugin.invalid_args", "the secret's header is not one to set");
    }
    return { ...placed, headers: { ...placed.headers, [name]: value } };
  }
  if (as.startsWith("query:")) {
    const name = as.slice("query:".length);
    if (name.length === 0) {
      throw new PluginRefusal("plugin.invalid_args", "the secret's query parameter is unnamed");
    }
    const url = new URL(placed.url);
    url.searchParams.set(name, value);
    return { ...placed, url };
  }
  if (as.startsWith("body:")) {
    const field = as.slice("body:".length);
    if (field.length === 0) {
      throw new PluginRefusal("plugin.invalid_args", "the secret's body field is unnamed");
    }
    const type = mediaTypeOf(placed.headers);
    const text = placed.body === undefined ? "" : decoder.decode(placed.body);
    if (type === FORM) {
      const form = new URLSearchParams(text);
      form.set(field, value);
      return { ...placed, body: encoder.encode(form.toString()) };
    }
    if (type === "application/json" || type.endsWith("+json") || type === "") {
      let parsed: unknown = {};
      if (text.trim().length > 0) {
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new PluginRefusal(
            "plugin.invalid_args",
            "a secret goes into a body field of a JSON object or a form only",
          );
        }
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          "a secret goes into a body field of a JSON object or a form only",
        );
      }
      const object = { ...(parsed as Record<string, unknown>), [field]: value };
      return {
        ...placed,
        headers: {
          ...placed.headers,
          "content-type": placed.headers["content-type"] ?? "application/json",
        },
        body: encoder.encode(JSON.stringify(object)),
      };
    }
    throw new PluginRefusal(
      "plugin.invalid_args",
      "a secret goes into a body field of a JSON object or a form only",
    );
  }
  throw new PluginRefusal(
    "plugin.invalid_args",
    "the secret's placement is header:<name>, bearer, authorization:<scheme>, query:<name>, basic or body:<field>",
  );
}

/** How many secrets one request may carry, and how many values of its answer it may seal. */
export const SECRETS_PER_REQUEST = 5;

/** The longest a sealed secret lives where the answer names a longer time: ten years, as a collection's retention goes. */
const MAX_SECRET_LIFE_SECONDS = 3650 * 86_400;

/**
 * The seals a request names, read at the edge before it goes out: each the name of a secret
 * setting to a path into the answer, or to the path with how long the value lasts, in seconds or
 * as a path to the seconds. Anything else is refused, and the request is never made.
 */
export function validateSeal(value: unknown): Readonly<Record<string, SecretSeal>> {
  if (value === undefined) {
    return {};
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new PluginRefusal(
      "plugin.invalid_args",
      "seal names the secret settings to seal, each with a path into the answer",
    );
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > SECRETS_PER_REQUEST) {
    throw new PluginRefusal(
      "plugin.invalid_args",
      `a request seals at most ${SECRETS_PER_REQUEST} values of its answer`,
    );
  }
  const seal: Record<string, SecretSeal> = {};
  for (const [name, wanted] of entries) {
    const given =
      typeof wanted === "string"
        ? { path: wanted, expiresIn: undefined }
        : typeof wanted === "object" && wanted !== null && !Array.isArray(wanted)
          ? (wanted as {
              readonly path?: unknown;
              readonly expiresIn?: unknown;
              readonly key?: unknown;
            })
          : {};
    const { path, expiresIn } = given;
    const key = "key" in given ? given.key : undefined;
    if (typeof path !== "string" || !ANSWER_PATH.test(path)) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `the seal of ${name} names no path into the answer as $.a.b spells one`,
      );
    }
    const lasts =
      expiresIn === undefined ||
      (typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0) ||
      (typeof expiresIn === "string" && ANSWER_PATH.test(expiresIn));
    if (!lasts) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `the seal of ${name} says how long it lasts in seconds, or as a path to the seconds`,
      );
    }
    // A key is a path into the answer or the key itself, which no path is spelled as (ADR-0111).
    if (
      key !== undefined &&
      !(typeof key === "string" && (ANSWER_PATH.test(key) || isPluginSecretKey(key)))
    ) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `the seal of ${name} names its key as a path into the answer, or as letters, digits, _ and -, up to 64`,
      );
    }
    seal[name] =
      expiresIn === undefined && key === undefined
        ? path
        : {
            path,
            ...(expiresIn === undefined ? {} : { expiresIn }),
            ...(key === undefined ? {} : { key }),
          };
  }
  return seal;
}

/** The key a seal names (ADR-0111), as a path into the answer or as the key itself; none for a secret that is not keyed. */
export function sealKeyOf(seal: SecretSeal): string | undefined {
  return typeof seal === "string" ? undefined : seal.key;
}

/** The path a seal names, how long its value lasts, in seconds or as a path to them, and its key. */
function sealOf(seal: SecretSeal): {
  readonly path: string;
  readonly expiresIn: number | string | undefined;
  readonly key: string | undefined;
} {
  return typeof seal === "string"
    ? { path: seal, expiresIn: undefined, key: undefined }
    : { path: seal.path, expiresIn: seal.expiresIn, key: seal.key };
}

/**
 * What was taken out of an answer to be sealed: the setting's name, the key of a keyed one
 * (ADR-0111), the value, and when it expires.
 */
export interface Sealed {
  readonly name: string;
  readonly key: string | undefined;
  readonly value: string;
  readonly expiresAt: Date | undefined;
}

/** What the plugin reads where the console sealed a value of the answer. */
const SEALED_MARK = "[sealed]";

/** A secret a request carried, by its setting and the key of a keyed one, as the forms it may come back in. */
export interface Carried {
  readonly name: string;
  readonly key?: string | undefined;
  readonly forms: readonly string[];
}

/**
 * Whether a keyed secret takes a value under a key (ADR-0111): one it keeps, or another below its
 * bound. Answers for every key of a setting that is not keyed.
 */
export type KeyAdmits = (name: string, key: string) => boolean;

/** An answer as sealing leaves it: the bytes the plugin reads, what to seal, and what became of each value named. */
export interface SealedAnswer {
  readonly bytes: Uint8Array;
  readonly sealed: readonly Sealed[];
  readonly outcomes: Readonly<Record<string, SealOutcome>>;
  /** The strings taken out where they stood, sealed or withheld, that are looked for in the rest of the answer too. */
  readonly taken: readonly string[];
}

/**
 * Seals what the plugin named of an answer (ADR-0070), and fails closed: the answer's JSON is
 * read, each value named is taken out for the console to seal, with its expiry where one is
 * named, and the answer the plugin receives says `"[sealed]"` where each stood. A value that
 * cannot be sealed, being no string, over the bound, or holding a secret the request carried from
 * another setting, is not handed over either: `"[withheld]"` stands in its place, and a value
 * over the bound is looked for nowhere else in the answer. An answer that is no JSON object or
 * array is withheld whole, since nothing in it can be told apart from the values named. A path
 * that leads to nothing, `null` or an empty string seals nothing and takes nothing out. Every
 * value is read before any is replaced, so that no seal reads another's mark.
 * A keyed secret (ADR-0111) is sealed under its key, read from the answer where the seal names a
 * path: a key the answer does not hold as a key is spelled, and a key past the secret's bound,
 * seal nothing and withhold the value as well.
 */
export function sealAnswer(
  bytes: Uint8Array,
  seal: Readonly<Record<string, SecretSeal>>,
  now: Date,
  maxLength: number,
  carried: readonly Carried[] = [],
  admits: KeyAdmits = () => true,
): SealedAnswer {
  const entries = Object.entries(seal);
  if (entries.length === 0) {
    return { bytes, sealed: [], outcomes: {}, taken: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    parsed = undefined;
  }
  if (typeof parsed !== "object" || parsed === null) {
    const outcome: SealOutcome = "not_json";
    return {
      bytes: new Uint8Array(0),
      sealed: [],
      outcomes: Object.fromEntries(entries.map(([name]) => [name, outcome])),
      taken: [],
    };
  }
  const named = entries.map(([name, wanted]) => {
    const { path, expiresIn, key } = sealOf(wanted);
    const found =
      key === undefined ? undefined : key.startsWith("$.") ? readAnswerPath(parsed, key) : key;
    return {
      name,
      path,
      expiresIn,
      keyed: key !== undefined,
      key: isPluginSecretKey(found) ? found : undefined,
      value: readAnswerPath(parsed, path),
    };
  });
  const sealed: Sealed[] = [];
  const outcomes: Record<string, SealOutcome> = {};
  const taken: string[] = [];
  const marks: (readonly [path: string, mark: string])[] = [];
  for (const { name, path, expiresIn, keyed, key, value } of named) {
    if (value === undefined || value === null || value === "") {
      outcomes[name] = "absent";
      continue;
    }
    if (typeof value !== "string") {
      outcomes[name] = "not_a_string";
      marks.push([path, WITHHELD_MARK]);
      continue;
    }
    // A value longer than a secret may be is gone from where it stood and looked for nowhere
    // else: the forms of a long value cost many times the answer to make (ADR-0269).
    if (value.length > maxLength) {
      outcomes[name] = "too_long";
      marks.push([path, WITHHELD_MARK]);
      continue;
    }
    taken.push(value);
    // A value that holds a secret the request carried is an echo of it: sealed as another
    // setting, it would go where that setting lets it, past the hosts its own setting names; and
    // under another key of the same, it would stand for what that key stands for.
    const withheld: SealOutcome | undefined =
      keyed && key === undefined
        ? "no_key"
        : carried.some(
              (secret) =>
                (secret.name !== name || secret.key !== key) &&
                secret.forms.some((form) => value.includes(form)),
            )
          ? "echoed"
          : key !== undefined && !admits(name, key)
            ? "too_many"
            : undefined;
    if (withheld !== undefined) {
      outcomes[name] = withheld;
      marks.push([path, WITHHELD_MARK]);
      continue;
    }
    const seconds =
      typeof expiresIn === "number"
        ? expiresIn
        : typeof expiresIn === "string"
          ? readAnswerPath(parsed, expiresIn)
          : undefined;
    const expiresAt =
      typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
        ? new Date(now.getTime() + Math.min(Math.floor(seconds), MAX_SECRET_LIFE_SECONDS) * 1000)
        : undefined;
    sealed.push({ name, key, value, expiresAt });
    outcomes[name] = "sealed";
    marks.push([path, SEALED_MARK]);
  }
  for (const [path, mark] of marks) {
    markAnswerPath(parsed, path, mark);
  }
  return {
    bytes: marks.length === 0 ? bytes : encoder.encode(JSON.stringify(parsed)),
    sealed,
    outcomes,
    taken,
  };
}

/** The fewest bytes a value is looked for in base64 by: a shorter one's letters turn up in any base64 by chance. */
const MIN_BASE64_BYTES = 8;

/** A percent-encoding with its hex digits small, as a server that encodes again may spell it. */
const smallHex = (encoded: string): string =>
  encoded.replace(/%[0-9A-F]{2}/g, (sequence) => sequence.toLowerCase());

/** Base64 in the alphabet of a URL. */
const urlAlphabet = (base64: string): string => base64.replaceAll("+", "-").replaceAll("/", "_");

/** A value as a query or a form encodes it: `+` for a space, the rest percent-encoded with big hex digits. */
const formEncoded = (text: string): string => new URLSearchParams([["", text]]).toString().slice(1);

/** A value as JSON spells it between its quotes. */
const jsonEscaped = (text: string): string => JSON.stringify(text).slice(1, -1);

/** A value as it is, escaped as JSON, URL-encoded as a URL's part and as a query or a form encodes it, each with its hex digits big or small. */
function spelledForms(text: string): readonly string[] {
  // A lone surrogate, which an answer's JSON may hold, is encoded as a form encodes it, not thrown on.
  const part = encodeURIComponent(text.toWellFormed());
  const query = formEncoded(text);
  return [text, jsonEscaped(text), part, query, smallHex(part), smallHex(query)];
}

/**
 * What the request carries for a value, by its placement, which is what a service that encodes
 * the request again in base64 encodes, rather than the value itself: the value, as a header, a
 * bearer or any scheme of the `authorization` header carries it, the scheme being the plugin's
 * own word and no secret; with it, as a query or a form spells it in a query parameter or a form
 * body's field, and as JSON spells it in a JSON body's; and for basic authentication the base64
 * of the pair, which the header holds.
 */
function carriedForms(value: string, as: SecretPlacement | undefined): readonly string[] {
  if (as === "basic") {
    return [value, Buffer.from(value.toWellFormed(), "utf8").toString("base64")];
  }
  if (as?.startsWith("query:") === true) {
    return [value, formEncoded(value)];
  }
  if (as?.startsWith("body:") === true) {
    return [value, jsonEscaped(value), formEncoded(value)];
  }
  return [value];
}

/**
 * A value in base64, in a header's alphabet and in a URL's: whole, padded or not, and inside a
 * longer run of base64 at each of the three places its first byte may fall, without the letters
 * it shares with what is around it, so that a value encoded together with others is found too.
 * A value too short to tell from chance has none.
 */
function base64Forms(text: string): readonly string[] {
  const bytes = Buffer.from(text.toWellFormed(), "utf8");
  if (bytes.byteLength < MIN_BASE64_BYTES) {
    return [];
  }
  const whole = bytes.toString("base64");
  const forms = [whole, whole.replace(/=+$/, ""), bytes.toString("base64url")];
  for (const offset of [0, 1, 2]) {
    const shifted = Buffer.concat([Buffer.alloc(offset), bytes]).toString("base64");
    // The letters made of the value's bits alone: past the bits of the bytes before it, and
    // short of the last letter, which shares its bits with whatever follows.
    const inside = shifted.slice(
      Math.ceil((offset * 8) / 6),
      Math.floor(((offset + bytes.byteLength) * 8) / 6),
    );
    forms.push(inside, urlAlphabet(inside));
  }
  return forms;
}

/**
 * The forms a value may come back in, to be taken out of an answer: as it is, escaped as JSON,
 * URL-encoded as a URL's part and as a query or a form encodes it, with the hex digits big or
 * small; in base64, whole or inside a longer run of it, in a header's alphabet or a URL's, of the
 * value and of what the request carried for it; and each with its slashes escaped, as some JSON
 * spells them. For basic authentication, the pair's forms and the password's alone.
 */
export function formsOf(value: string, as?: SecretPlacement): readonly string[] {
  const forms = [
    ...spelledForms(value),
    ...carriedForms(value, as).flatMap((carried) => base64Forms(carried)),
  ];
  if (as === "basic") {
    // The header carries the pair as this, however short it is.
    forms.push(Buffer.from(value.toWellFormed(), "utf8").toString("base64"));
    const colon = value.indexOf(":");
    if (colon >= 0 && colon < value.length - 1) {
      const password = value.slice(colon + 1);
      forms.push(...spelledForms(password), ...base64Forms(password));
    }
  }
  const escaped = forms.flatMap((form) =>
    form.includes("/") ? [form, form.replaceAll("/", "\\/")] : [form],
  );
  return [...new Set(escaped)].filter((form) => form.length > 0);
}

/** `"[withheld]"` as the bytes written where a form stood. */
const MARK = Buffer.from(WITHHELD_MARK, "utf8");
/** The words the console writes where a value was: no form is looked for in them. */
const MARK_WORDS: readonly string[] = [WITHHELD_MARK, SEALED_MARK];

// What stands in the searched copy of an answer where a place is spoken for, each a byte no
// text in UTF-8 holds, so that no form is found in or across one: the first byte of what a mark
// takes the place of, the rest of it, and a mark's words, which stay as they stand.
const MARK_STARTS = 0xfe;
const TAKEN = 0xff;
const STAYS = 0xfd;

/** How many bytes of an answer are compared at once with what was found in them, when it is written. */
const STRETCH = 4096;

/** What is looked for in an answer: a form to take out, or a mark's words to leave, by its bytes' length. */
interface Sought {
  readonly words: string;
  readonly length: number;
  readonly stays: boolean;
}

/**
 * What is looked for, the longest first, so that a shorter form never leaves part of a longer
 * one behind; and a mark's words before every form no longer than they are, so that none is
 * found in them.
 */
function soughtOf(forms: readonly string[]): readonly Sought[] {
  const sought = (words: string, stays: boolean): Sought => ({
    words,
    length: Buffer.byteLength(words, "utf8"),
    stays,
  });
  const taken = [...new Set(forms)]
    .filter((form) => form.length > 0)
    .map((form) => sought(form, false));
  if (taken.length === 0) {
    return [];
  }
  const ordered = [...MARK_WORDS.map((words) => sought(words, true)), ...taken].sort(
    (a, b) => b.length - a.length,
  );
  // A mark's words after which nothing is looked for are not looked for either.
  while (ordered.at(-1)?.stays === true) {
    ordered.pop();
  }
  return ordered;
}

/**
 * Takes every form out of an answer, the names and the values of its headers and its body, with
 * `"[withheld]"` in its place: a server that echoes the request, a redirect that carries its URL,
 * hands the plugin no secret the console put in or took out. The body is searched as bytes, and
 * comes through as it was where no form is in it. The longest form goes first, so that a shorter
 * one never leaves part of it behind, and a form is looked for in the answer as it came: never in
 * a mark written for another, nor in the words `"[sealed]"` and `"[withheld]"` that stand where
 * a value was (ADR-0267).
 *
 * Answers nothing where the body with its marks is longer than `atMost`, which is counted before
 * anything is written: a value shorter than its mark makes an answer longer, and an answer longer
 * than an answer may be is the caller's to refuse. The headers are as long as the reader of the
 * answer took, and their marks make ten times that at most.
 */
export function scrubAnswer(
  headers: Readonly<Record<string, string>>,
  bytes: Uint8Array,
  forms: readonly string[],
  atMost: number,
): { readonly headers: Readonly<Record<string, string>>; readonly bytes: Uint8Array } | undefined {
  const sought = soughtOf(forms);
  const body = scrubBytes(bytes, sought, atMost);
  if (body === undefined) {
    return undefined;
  }
  if (sought.length === 0) {
    return { headers, bytes };
  }
  const scrubbed: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    scrubbed[scrubText(name, sought)] = scrubText(value, sought);
  }
  return { headers: scrubbed, bytes: body };
}

/** A header's name or value as text: its UTF-8 holds a form where the text does, and nowhere else. */
function scrubText(text: string, sought: readonly Sought[]): string {
  const bytes = encoder.encode(text);
  const scrubbed = scrubBytes(bytes, sought, Number.POSITIVE_INFINITY);
  return scrubbed === undefined || scrubbed === bytes ? text : decoder.decode(scrubbed);
}

/**
 * The bytes with a mark where each form stood, or nothing where that is longer than `atMost`.
 * The bytes are searched once for each thing sought and written once: a place found is spoken
 * for in one copy, which the next search reads, and the length is counted as the places are
 * found, so that what is over the bound is known at the mark that passes it and nothing is
 * built of it. The forms shorter than a mark come last, so from the first of them the length
 * only grows.
 */
function scrubBytes(
  bytes: Uint8Array,
  sought: readonly Sought[],
  atMost: number,
): Uint8Array | undefined {
  const given = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let searched = given;
  let length = given.byteLength;
  let marks = 0;
  for (const { words, length: found, stays } of sought) {
    if (found > given.byteLength) {
      continue;
    }
    const needle = Buffer.from(words, "utf8");
    let at = searched.indexOf(needle);
    while (at >= 0) {
      if (!stays) {
        marks += 1;
        length += MARK.byteLength - found;
        if (found < MARK.byteLength && length > atMost) {
          return undefined;
        }
      }
      if (searched === given) {
        searched = Buffer.from(given);
      }
      searched[at] = stays ? STAYS : MARK_STARTS;
      searched.fill(stays ? STAYS : TAKEN, at + 1, at + found);
      at = searched.indexOf(needle, at + found);
    }
  }
  if (length > atMost) {
    return undefined;
  }
  if (marks === 0) {
    return bytes;
  }
  const out = new Uint8Array(length);
  let to = 0;
  for (let from = 0; from < given.byteLength; from += STRETCH) {
    const end = Math.min(from + STRETCH, given.byteLength);
    // A stretch nothing was found in goes over as it came, at the speed of a copy.
    if (given.compare(searched, from, end, from, end) === 0) {
      out.set(given.subarray(from, end), to);
      to += end - from;
      continue;
    }
    for (let at = from; at < end; at += 1) {
      const came = given[at] ?? 0;
      const stands = searched[at] ?? 0;
      if (stands === came || stands === STAYS) {
        out[to] = came;
        to += 1;
      } else if (stands === MARK_STARTS) {
        out.set(MARK, to);
        to += MARK.byteLength;
      }
    }
  }
  return out;
}
