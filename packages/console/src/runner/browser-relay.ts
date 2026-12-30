import { lineToRun } from "../cli/to-run.js";
import { MAX_AGENT_SECRET_BYTES } from "../limits.js";
import { isSecretName } from "../schemas.js";
import { secretHostOf } from "../secret-host.js";
import { HEADLESS_TOOL } from "./browser.js";
import {
  type AskFraming,
  askedForNobody,
  type FramingQuestion,
  isLoopbackHost,
  MAX_FRAME_ADDRESS_LENGTH,
  mayBeAround,
  mayBeNamed,
  namesPage,
  sealedHostOf,
  tellsApart,
} from "./framing.js";
import { oneTimeCode, oneTimeKeyOf } from "./one-time-code.js";
import { formsOf } from "./redact.js";
import type { Child } from "./types.js";

// The relay before an agent account's browser (ADR-0207): the product starts this in place of
// the program that drives the browser, and this starts that program, passes every message of
// the protocol on as it came, and adds two tools of its own. `fill_secret` types a secret of
// the account's store into a field, and `keep_secret` keeps what an element shows in the store:
// the value goes between the store and the browser through this process, and is in no answer
// the product reads. What the program answers afterwards has every value that went through
// here taken out before it goes on. A secret is typed at the host it belongs to and at no
// other (ADR-0208), and which host a field is at is asked of the page in a way a page cannot
// answer for another host. It is typed into no page that came by plain http off this machine,
// and into a frame only where every page around it is of its host or of a domain above it
// (ADR-0226), or is beside it under one domain and named by the frame's own service, or was
// approved for this secret and these two hosts by a supervisor of the account (ADR-0331,
// `framing.ts`): each refusal says what the agent does next. A field that a snapshot gives no uid,
// one in a frame of the page's own host that the snapshot does not open, is named by CSS
// selectors, and typed into by keys under the same rule, the page that proved its host being
// the one that reads into its frame (ADR-0306).
//
// Everything read here is somebody else's: what the product sends is an agent's, and what the
// program answers is a page's. A line that is no message is passed over, nothing of one is run,
// and what is said back to the agent is the relay's own sentences. Neither side is handed a line
// that the relay did not read as one message, since each check here is made on a message: one
// longer than the relay reads, or a list of several, which the protocol has no more since its
// revision of 2025-06-18, goes nowhere, and whoever waits for something of it is told.

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A sign-in of the account's: a frame of `host` within a page of `within` (ADR-0331). */
export interface FramedAt {
  readonly host: string;
  readonly within: string;
}

/** The account's store as the relay needs it; a refusal is a `RelayRefusal`, whose words hold no value. */
export interface RelayStore {
  /**
   * A secret with its value. `host` is where it belongs: `null` where nowhere yet, as for a
   * secret kept before a console kept hosts, whose first use says one.
   */
  read(name: string): Promise<{ readonly value: string; readonly host: string | null }>;
  /** What the account keeps under a name, without its value; nothing where it keeps none. */
  look(name: string): Promise<{ readonly host: string | null } | undefined>;
  /** The sign-ins a supervisor approved for a secret: into a frame of one host within a page of another. */
  approved(name: string): Promise<readonly FramedAt[]>;
  /** How a supervisor of the account is asked to approve one: the console's address of it, and the command. */
  asks(name: string, at: FramedAt): Promise<{ readonly link: string; readonly command: string }>;
  /** Keeps a value under a name, with the day it ends on where one is said: set anew without, it has none. */
  keep(name: string, value: string, expiresOn?: string): Promise<void>;
  /**
   * Says a first use's host, which is taken only where the secret has none yet; answers the
   * host it belongs to afterwards, which is another where another session's first use came
   * first, and `null` where the account said meanwhile that it belongs to none.
   */
  bind(name: string, host: string): Promise<string | null>;
}

/** Why a tool of the relay's did nothing, in a sentence for the agent. It never holds a value. */
export class RelayRefusal extends Error {}

/** The two tools, as a product lists them beside the program's own. */
export const SECRET_TOOLS = [
  {
    name: "fill_secret",
    description:
      "Types a secret of your console store into a field of the page, without the value passing you (console secrets lists the names). A secret belongs to the host it was first used at, and is typed at no other.",
    inputSchema: {
      type: "object",
      properties: {
        uid: {
          type: "string",
          description: "The field, by its uid in the page content snapshot",
        },
        selector: {
          type: "string",
          description: "Or the field by a CSS selector, where a snapshot gives it no uid",
        },
        frame: {
          type: "string",
          description:
            "With selector: the iframe the field is in, of the page's own host, by a CSS selector in the page's own document. In an iframe of another host, give the field's uid",
        },
        name: { type: "string", description: "The secret's name in your store" },
        code: {
          type: "boolean",
          description:
            "true where the secret is an authenticator key: its one-time code of the moment is typed, never the key",
        },
      },
      required: ["name"],
    },
    annotations: { readOnlyHint: false },
  },
  {
    name: "keep_secret",
    description:
      "Keeps what an element of the page shows, a token, a key or recovery codes a line each, in your console store under a name, without the value passing you. While the value stands on the page take no snapshot and no screenshot: name its element by a uid you had before, or by a CSS selector.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "The name to keep it under in your store" },
        uid: {
          type: "string",
          description: "The element, by its uid in the page content snapshot",
        },
        selector: {
          type: "string",
          description: "Or the element by a CSS selector, in the page's own document",
        },
        expires: {
          type: "string",
          description: "The day the value ends on, where its service says one: 2027-03-01",
        },
      },
      required: ["name"],
    },
    annotations: { readOnlyHint: false },
  },
] as const;

const SECRET_TOOL_NAMES: readonly string[] = SECRET_TOOLS.map((tool) => tool.name);

/** The program's tools each of the two calls on the page it acts on. */
const CALLS_ON_A_PAGE: Readonly<Record<string, readonly string[]>> = {
  fill_secret: ["evaluate_script", "fill", "type_text"],
  keep_secret: ["evaluate_script"],
};

/**
 * The two tools as a program's list of tools is given them: where the program's tools that
 * they call take the page they act on by its id, as chrome-devtools-mcp's do from 1.10 on, they
 * take it too, and must be given it where one of those must.
 */
export function secretToolsFor(paged: ReadonlyMap<string, boolean>): readonly unknown[] {
  return SECRET_TOOLS.map((listed) => {
    const calls = (CALLS_ON_A_PAGE[listed.name] ?? []).filter((name) => paged.has(name));
    if (calls.length === 0) {
      return listed;
    }
    return {
      ...listed,
      inputSchema: {
        ...listed.inputSchema,
        properties: {
          ...listed.inputSchema.properties,
          pageId: {
            type: "number",
            description:
              "The page the element is in, by its ID as list_pages gives it: the one its snapshot was taken of",
          },
        },
        required: [
          ...listed.inputSchema.required,
          ...(calls.some((name) => paged.get(name) === true) ? ["pageId"] : []),
        ],
      },
    };
  });
}

/** The ids of the pages open, as the program's list_pages says them: a line each, its id first. */
function pagesListed(text: string): number[] {
  const at = text.indexOf("## Pages");
  if (at === -1) {
    return [];
  }
  const after = text.slice(at + "## Pages".length);
  const next = after.search(/^## /m);
  const lines = (next === -1 ? after : after.slice(0, next)).split(/\r?\n/);
  return lines.flatMap((line) => {
    const id = /^(\d{1,9}): /.exec(line)?.[1];
    return id === undefined ? [] : [Number(id)];
  });
}

/** Whether what an agent gave as a page's id is one: a whole number, as the program takes it. */
const isPageId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * A value shorter than this is not taken out of what the program answers: it could not be told
 * from a page's own words. It is typed and kept all the same, held to its host, and the tool's
 * answer says so (ADR-0229).
 */
export const MIN_HIDDEN_LENGTH = 6;
/** Whether a value is taken out of what the program answers. */
const hides = (value: string): boolean => value.length >= MIN_HIDDEN_LENGTH;
/**
 * How much of what a page shows is read for a value before a picture of it, in characters: a
 * page that shows more is not pictured once a value went through (ADR-0235).
 */
export const MAX_PICTURED_LENGTH = 1024 * 1024;
/** What a tool's answer adds for a value that is not taken out of what the program answers. */
const SHOWN_SHORT = " A value this short is not taken out of what the browser answers.";
/** What it adds for a value of several lines, of which a line that short is not taken out either. */
const SHOWN_SHORT_LINES =
  " A line of under six characters is not taken out of what the browser answers.";
/**
 * What a tool's answer adds for a kept value that reads as an authenticator key: a key is shown
 * where a second step is turned on and its code asked for where the account signs in, which may
 * be another host of the service. Which host that is the account reads off its own store, and
 * off no page (ADR-0258).
 */
const KEPT_KEY = (name: string, host: string): string =>
  ` It reads as an authenticator key. Where your sign-in asks for its code at another host than ${host}, the one ${lineToRun("console secrets")} shows for your password, say that host once this page took the code it asks for: ${lineToRun(`console secret ${name} --host <host>`)}.`;
/**
 * What a tool's answer adds for a value typed by keys into a field named by a selector, where
 * the field's page was not there afterwards to be asked: a form that sends itself goes on so,
 * and so does a page that came in the field's place between the last question and the keys,
 * which nothing tells apart afterwards (ADR-0306).
 */
const WENT_ON = (host: string): string =>
  ` The page went on before the field could be asked whether it took the keys, as a form that sends itself does: see what it shows now. Where that is another site's page that ${host} did not send you to, the keys may have gone to it: tell your manager, since the secret may have to be changed.`;
/**
 * Whether a kept value is shown as a service shows an authenticator key: one line, an address
 * of a key, or base32 in one case and sixteen letters or more. Fewer letters, or both cases,
 * is a word or a token that only could be read as one.
 */
function shownAsKey(value: string): boolean {
  if (/[\r\n]/.test(value.trim()) || oneTimeKeyOf(value) === undefined) {
    return false;
  }
  if (/^\s*otpauth:/i.test(value)) {
    return true;
  }
  const letters = value.replaceAll(/[\s-]/g, "");
  return (
    letters.length >= 16 && (letters === letters.toUpperCase() || letters === letters.toLowerCase())
  );
}
/** Whether a text is a day of the calendar as the console takes one: 2027-03-01. */
function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}
/** The lines of a value, each without the space around it, and none that is empty. */
const linesOf = (value: string): string[] =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
/**
 * What a page shows apart of a value of several lines: its lines, and the cells of a row, which
 * a page's text sets a tab between. Recovery codes stand in a list or a table, an element each.
 */
const shownApartOf = (value: string): string[] =>
  value
    .split(/[\r\n\t]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
/** A code with less than this left is not typed: the next one is waited for, since a turn takes a while. */
const CODE_LEAST_LEFT_MS = 8_000;
/**
 * A value of fewer characters than this the program's `fill` types by keys, into a field it
 * emptied by a script first. One of as many or more it sets by a script, with the events of an
 * input and of a change and no key: the bound of the locator it fills with, which its tool
 * hands no other, read in its source from 0.23.0 to 1.16.0 (ADR-0254).
 */
const KEYED_BELOW = 100;
/**
 * How much of a longer value of one line goes by `fill`, and so by keys: its beginning, far
 * enough under the bound to stay under one the program moves. The rest goes by `type_text`.
 */
const KEYED_FIRST = 50;
/** How much longer the program has to answer for each character its keys type, as it gives itself. */
const KEY_MS = 10;
/** How long the program has to answer a call of the relay's own. */
const DEFAULT_CALL_MS = 120_000;
/** How long the program has to end by itself once the product closed its side. */
const DEFAULT_END_MS = 5_000;
/** How long its output has to close after it. */
const DEFAULT_CLOSE_MS = 2_000;
/** The longest line that is read from either side. */
export const MAX_LINE_LENGTH = 64 * 1024 * 1024;
/** How deep a message may nest before it is not passed on. */
const MAX_DEPTH = 256;
/** How much of what the program said is said on in a refusal: its first line. */
const MAX_SAID_LENGTH = 300;
/** How long the list of the pages around a frame may be: a page nested deeper proves nothing. */
const MAX_AROUND_LENGTH = 16 * 1024;

/** What stands in an answer where a value was. */
const markOf = (name: string): string => `[secret ${name}]`;

/** A value as a page's source spells it. */
const sourceSpelled = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/**
 * The ways a value is written in what a page, an address or a request's body carries: the forms
 * the runner takes out of a transcript (ADR-0086), which are one list, of the value as it is,
 * without the space around it, and as a page's source spells it; and of each line of a value of
 * several lines, as the runner looks for a key.
 */
function writingsOf(value: string): string[] {
  const whole = value.trim();
  const lines = whole
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 16 && !/^-{3,}.*-{3,}$/.test(line));
  const written = new Set<string>();
  for (const one of [value, whole, ...(lines.length > 1 ? lines : [])]) {
    for (const spelled of [one, sourceSpelled(one)]) {
      for (const form of formsOf(spelled)) {
        written.add(form);
      }
    }
  }
  return [...written];
}

/** What the marks of one message have added to it so far, and how much they may. */
interface Grown {
  added: number;
  readonly room: number;
}

/**
 * What takes the values that went through the relay out of what the program answers: each in
 * the ways it may be written, the longest first, so that no part of one is left standing. A text
 * is searched once for each way, and a value is looked for in it as it came: never in a mark
 * written for another, whose words a value may hold. What the marks add to a message is counted
 * as the places are found, and a message they would make longer by more than the room it is
 * given is not gone through, before anything of it is built.
 */
export function createScrubber(): {
  add(value: string, name: string): void;
  holds(): boolean;
  text(text: string): string;
  /** The names of the values a text holds, in any of the ways one is written. */
  found(text: string): string[];
  /**
   * A message with every text of it scrubbed; a picture's or a file's own bytes are left as they
   * are. Throws a `RangeError` for a message that nests too deep, or that its marks would make
   * longer by more than `room` characters.
   */
  message(value: unknown, room?: number): unknown;
} {
  let marks: { readonly find: string; readonly put: string; readonly name: string }[] = [];
  const text = (given: string, grown: Grown): string => {
    const sought = marks;
    // The text in pieces: what is still searched, and, by its place in `sought`, the mark that
    // stands where a value was, which no later search goes into or across.
    let pieces: (string | number)[] | undefined;
    for (const [index, { find, put }] of sought.entries()) {
      if (find.length > given.length) {
        continue;
      }
      const from = pieces ?? [given];
      let next: (string | number)[] | undefined;
      for (const [at, piece] of from.entries()) {
        let found = typeof piece === "string" ? piece.indexOf(find) : -1;
        if (typeof piece !== "string" || found < 0) {
          next?.push(piece);
          continue;
        }
        next ??= from.slice(0, at);
        let start = 0;
        while (found >= 0) {
          grown.added += put.length - find.length;
          if (grown.added > grown.room) {
            throw new RangeError("the message would be longer than a line");
          }
          if (found > start) {
            next.push(piece.slice(start, found));
          }
          next.push(index);
          start = found + find.length;
          found = piece.indexOf(find, start);
        }
        if (start < piece.length) {
          next.push(piece.slice(start));
        }
      }
      pieces = next ?? pieces;
    }
    return pieces === undefined
      ? given
      : pieces
          .map((piece) => (typeof piece === "string" ? piece : (sought[piece]?.put ?? "")))
          .join("");
  };
  const deep = (value: unknown, depth: number, grown: Grown): unknown => {
    if (typeof value === "string") {
      return text(value, grown);
    }
    if (depth > MAX_DEPTH) {
      throw new RangeError("the message nests too deep");
    }
    if (Array.isArray(value)) {
      return value.map((item) => deep(item, depth + 1, grown));
    }
    if (isObject(value)) {
      // Bytes in base64 are no text: a short value would be found in them by chance.
      const bytes =
        typeof value.mimeType === "string" || value.type === "image" || value.type === "audio";
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          text(key, grown),
          bytes && (key === "data" || key === "blob") && typeof item === "string"
            ? item
            : deep(item, depth + 1, grown),
        ]),
      );
    }
    return value;
  };
  return {
    add(value, name) {
      const known = new Set(marks.map((mark) => mark.find));
      for (const find of writingsOf(value)) {
        if (!known.has(find)) {
          marks.push({ find, put: markOf(name), name });
        }
      }
      marks = marks.sort((a, b) => b.find.length - a.find.length);
    },
    holds: () => marks.length > 0,
    text: (given) => text(given, { added: 0, room: Number.POSITIVE_INFINITY }),
    found: (given) => [
      ...new Set(marks.filter((mark) => given.includes(mark.find)).map((mark) => mark.name)),
    ],
    message: (value, room = Number.POSITIVE_INFINITY) => deep(value, 0, { added: 0, room }),
  };
}

/**
 * What a refusal says of a field in a frame of another host: the version of the program whose
 * snapshot gives it a uid as it is, and what opens the frame for an older one.
 */
const OTHERS_FRAME = `has a uid with ${HEADLESS_TOOL.command} ${HEADLESS_TOOL.opensFrames} or later: ${HEADLESS_TOOL.install}, for your next session. With an older one, remove the iframe's role attribute by evaluate_script and take a snapshot.`;

/**
 * What a refusal of `fill_secret` adds where the field may be one a snapshot gives no uid, in a
 * frame it does not open: how such a field is named (ADR-0306).
 */
const UNOPENED = ` A field in a frame of the page's own host that the snapshot does not open has no uid: name it by frame and selector, the CSS selectors of its iframe and of the field. One in a frame of another host ${OTHERS_FRAME}`;

/** The refusals, each a sentence that says what to do next. */
export const RELAY_WORDS = {
  arguments: (tool: string): string =>
    tool === "fill_secret"
      ? "fill_secret takes the field, by its uid as the page content snapshot gives it, or by selector, a CSS selector, one of the two, and with selector the frame, the CSS selector of its iframe, where the field is in a frame the snapshot does not open; the secret's name: lowercase letters, digits, dots, hyphens and underscores; and the page's pageId, a number, where the browser's tools take one. Nothing was typed."
      : "keep_secret takes the name to keep under, lowercase letters, digits, dots, hyphens and underscores, and the element by its uid or by a CSS selector, one of the two; the day the value ends on, where you say one, as 2027-03-01; and the page's pageId, a number, where the browser's tools take one. Nothing was kept.",
  whichPage: (tool: string): string =>
    `Several pages are open, and this browser's tools act on the page their pageId names: call ${tool} again with the pageId of the page, as list_pages lists them. Nothing was done.`,
  noTools: (missing: string): string =>
    `The browser's program offers no ${missing} tool here, which this tool works through: nothing was done. Install its latest, ${HEADLESS_TOOL.install}, and the browser started after it has the tool.`,
  /** `keeping`: the value stands on the page, and a snapshot would show it. */
  notFound: (what: string, said: string, keeping: boolean): string =>
    `The browser did not find ${what}${said.length === 0 ? "" : ` (${said})`}: nothing was done. ${keeping ? "Name it by a CSS selector in the page's own document: a snapshot taken now would show the value." : `Take a snapshot and name the element as it gives it.${UNOPENED}`}`,
  noSecret: (name: string): string =>
    `You keep no secret named ${name}: ${lineToRun("console secrets")} lists the names. Nothing was done.`,
  noHost:
    "The element is in a page with no host, a file or an empty page, where no secret belongs: nothing was done. Open the service's own address, and use the tool there.",
  notAnswered: (host: string): string =>
    `The page did not answer as ${host} when it was asked whether it is: nothing was done. Take a snapshot and try once more. A page that still does not answer is not to be trusted with a secret, by this tool or any other way: open ${host} yourself, by its address, and use the tool there.`,
  plain: (host: string): string =>
    `Nothing was typed: this page of ${host} came by plain http, and what is typed into it crosses the network as it is, for anyone on the way to read or change. Open it by https://${host} and fill there. Where ${host} has no https, no way of typing it there is safe: tell your manager that its sign-in is not encrypted, and leave it.`,
  framed: (host: string, around: string): string =>
    `Nothing was typed: the field is in a frame of ${host} within a page at ${around}, which could take the keys while they are typed. A frame is typed into only within pages by https: of its own host, of a domain its host is under, of one beside it that ${host} itself answers may hold it, or of one approved for you. Open the frame's own address, the src of its iframe, as a page of its own (new_page), and fill there. Where ${host} works only inside that page, as a payment form in a shop may, no way of typing it there is safe: ask your manager to do that step themselves, at the page's address.`,
  /** A page around the frame that a supervisor may approve (ADR-0331), and how they are asked. */
  unapproved: (
    { host, within }: FramedAt,
    asks: { readonly link: string; readonly command: string },
  ): string =>
    `Nothing was typed: the field is in a frame of ${host} within a page of ${within}, which could take the keys while they are typed: ${host} is not known to let this page hold it, and no supervisor of yours approved it. Open the frame's own address, the src of its iframe, as a page of its own (new_page), and fill there. Where ${host} works only inside that page, see that you came to ${within} by the service's own address, and send your manager this link, which asks them to approve it:\n${asks.link}\nA manager that is an agent account runs:\n${asks.command}\nYou are woken once it is approved: go on with other work until then, and fill again after it. It is not asked a second time.`,
  elsewhere: (name: string, belongs: string, here: string): string =>
    `Nothing was typed: the secret ${name} belongs to ${belongs}, and this field is in a page of ${here}. A page that asks for it at another host is not its service's, whatever it says, and is given it by no other way. Only ${belongs} itself says that its sign-in moved: open ${belongs} by its address in a page of its own, and only where it sends you on to ${here}, or its own pages say so, run ${lineToRun(`console secret ${name} --host ${here}`)} and fill again.`,
  keptElsewhere: (name: string, belongs: string, here: string): string =>
    `Nothing was kept: you keep a secret ${name} that belongs to ${belongs}, and this page is ${here}. Keep this value under another name. Only where ${belongs} itself, opened by its address, sends you on to ${here} or says that it moved, run ${lineToRun(`console secret ${name} --host ${here}`)} first.`,
  keptMeanwhile: (name: string, belongs: string, here: string): string =>
    `The value from ${here} was kept as ${name}, and meanwhile another session of yours used ${name} first at ${belongs}, where it belongs now and is typed. Where the value is ${here}'s, say so yourself: ${lineToRun(`console secret ${name} --host ${here}`)}.`,
  unboundMeanwhile: (name: string): string =>
    `The secret ${name} belongs to no host: another session of yours said so meanwhile (${lineToRun(`console secret ${name} --host none`)}), while this one said where it was used. Nothing more was done: call the tool again.`,
  noKey: (name: string): string =>
    `The secret ${name} does not read as an authenticator key: base32 letters and digits, or an otpauth://totp/ address. Nothing was typed; where it is no key, fill it without code.`,
  codeOnly: (name: string): string =>
    `The secret ${name} is an authenticator's address, and its key is never typed: fill again with code: true, which types its one-time code. Nothing was typed.`,
  notTyped: (said: string): string =>
    `The browser did not take the text${said.length === 0 ? "" : ` (${said})`}: nothing more was done. Take a snapshot and see what the field is.${UNOPENED}`,
  /** A field named by selectors (ADR-0306): `frame` found no iframe, or more than one element. */
  frameNotOne: (several: boolean): string =>
    `${several ? "More than one element" : "No iframe"} of the page's own document matches frame: nothing was typed. Name the one iframe the field is in by a CSS selector that matches it alone, as iframe#<id> or iframe[src*="<a part of its address>"]; evaluate_script reads which the page has.`,
  /** What `frame` names is a frame the page's scripts do not read, or one at another address than the page's host. */
  frameOther: (host: string): string =>
    `Nothing was typed: what frame names is no page of ${host} that this page's scripts read. It is another site's, or has no address of its own. In another site's frame, name the field by its uid there: it ${OTHERS_FRAME} Where no snapshot gives it one, no way of typing it there is safe: ask your manager to do that step themselves, at the page's address.`,
  /** `selector` found no element, or more than one; `framed` where it was looked for in a frame. */
  fieldNotOne: (several: boolean, framed: boolean): string =>
    `${several ? "More than one element" : "No element"} of ${framed ? "the frame's document" : "the page's own document"} matches selector: nothing was typed. Name the one field by a CSS selector that matches it alone, as #<id> or input[name="<name>"]; evaluate_script reads which fields are there.${framed ? "" : " A field in a frame the snapshot does not open is named with frame too, the selector of its iframe."}`,
  notField:
    "What selector names is no field a secret is typed into, an input that takes text or a textarea, neither disabled nor read-only: nothing was typed. Name the field itself.",
  /** A field the page does not show, before anything is read for it, or one that took no focus. */
  notFocused:
    "The field does not show, or did not take the focus: nothing was typed. A sign-in may keep its next field hidden until the step before it is done, the account's name sent say. See what the page shows, go on until it shows the field with nothing over it, and fill again. Where it shows the field and this comes again, tell your manager, with the page's address.",
  /** A field that says it takes fewer characters than the value has: a part of it would stand there, which no answer has taken out. */
  tooShort: (name: string, most: number): string =>
    `Nothing was typed: the field takes ${most} character${most === 1 ? "" : "s"} at the most, fewer than the secret ${name} has, and would hold a part of it. See that this is the field the page asks for this secret in, and that ${name} is the secret it asks for. Where both are so, the service does not take this secret: tell your manager.`,
  linesBySelector:
    "A secret of several lines is not typed by keys, to which the end of a line is the key that sends a form, and a field named by a selector is typed into by keys alone: nothing was typed. Name the field by its uid, where a snapshot gives it one.",
  /** A value typed in two parts whose second did not go in; `emptied` where the field was emptied of the first. */
  partTyped: (emptied: boolean): string =>
    emptied
      ? "The field did not take the whole secret: it lost the focus, or the browser stopped, while the secret was typed, and the field was emptied again. Take a snapshot, see that the field is there with nothing over it, and fill again."
      : "The field did not take the whole secret, and the browser did not empty it again: a part of the secret may stand in the field, where a snapshot or a picture of the page may show it. Leave the page, or fill again, which empties the field first, before you look at it.",
  /**
   * A value typed in two parts and keyed to its end, which the field was not seen to hold whole
   * afterwards: some of the keys went elsewhere. `emptied` where the field was emptied again.
   */
  partElsewhere: (emptied: boolean): string =>
    emptied
      ? "The field was not seen to hold the whole secret once it was typed: it lost the focus in the middle, or takes fewer characters than the secret has. It was emptied again, and what was typed outside it may stand elsewhere on the page, where a snapshot or a picture may show it: reload the page before you look at it, and fill again. Where the same happens again, this field does not take the secret: leave it, and tell your manager."
      : "The field was not seen to hold the whole secret once it was typed, and the browser did not empty it again: the page went on, or the field is gone. A part of the secret may stand on the page, where a snapshot or a picture may show it: leave the page or reload it before you look at it, and fill again.",
  noElement: (selector: boolean): string =>
    selector
      ? "No element of the selected page's own document matches the selector: nothing was kept. An element in a frame is named by its uid."
      : "The element could not be read: nothing was kept. Name it by a CSS selector in the page's own document, or by a uid you had before the value showed.",
  empty:
    "The element shows nothing: nothing was kept. Name the element that shows the value itself, once the page shows it.",
  tooLong: `The element shows more than a secret holds, ${MAX_AGENT_SECRET_BYTES} bytes: nothing was kept. Name the element that holds the value alone.`,
  noFile:
    "A secret went through this browser in this session, and what its program writes to a file is not searched for it: no tool of it is handed a file's path from now until the session ends, a picture's and a file to upload aside. Call the tool again without the path, and its answer comes to you with the secret taken out. Nothing was done.",
  /** A picture of a page that shows a value as it is (ADR-0235). */
  pictured: (names: readonly string[]): string =>
    `The page shows ${names.length === 1 ? `the secret ${names[0]}` : `the secrets ${names.join(", ")}`} as it is, and a picture of it would too: no picture was taken. Send the form or clear the field, or leave the page, and take it then; take_snapshot shows the page now, with the secret taken out.`,
  framedPicture: (host: string): string =>
    `The page holds a frame of ${host}, where a secret went through this browser, and what a frame of another site shows is read by no script of the page: no picture was taken while the frame is there. take_snapshot shows the page now, with the secret taken out.`,
  tooMuchToPicture: `The page shows more than ${MAX_PICTURED_LENGTH} characters, more than is read for a secret before a picture: no picture was taken. take_snapshot shows the page, with every secret that went through this browser taken out.`,
  notPictured:
    "Whether the page shows a secret that went through this browser could not be read: no picture was taken. take_snapshot shows the page, with every such secret taken out; try the picture again once the page is still.",
  unanswered: `The browser did not answer within ${DEFAULT_CALL_MS / 60_000} minutes: nothing more was done. A dialog may wait for an answer (handle_dialog), or the page is busy: try again once it is not.`,
  ended: "The browser's program ended before it answered: nothing more was done.",
  /** Of a call in a line longer than the relay reads, of one in a list, and of an answer that did not go on. */
  lineTooLong:
    "The call is longer than the relay before this browser reads: nothing was done. Send less in one call.",
  oneAtATime:
    "The browser takes its calls one at a time and not in a list: nothing was done. Send each by itself.",
  unread: "The browser's answer could not be read.",
} as const;

/**
 * What a tool answers where it did what was asked; `shown` where the value is too short to be
 * taken out of what the browser answers afterwards, which is said in one clause.
 */
export const RELAY_DONE = {
  /**
   * `wentOn`: typed by keys into a field named by a selector, whose page was not there to ask
   * afterwards; `within`: the pages beside its host that were around it (ADR-0331).
   */
  typed: (
    name: string,
    host: string,
    first: boolean,
    code: boolean,
    shown = false,
    wentOn = false,
    within: readonly string[] = [],
  ): string =>
    `${code ? `The one-time code of ${name} was typed` : `The secret ${name} was typed`} into the field, at ${host}${within.length === 0 ? "" : `, in its frame within ${within.join(" and ")}`}.${first ? ` It belongs to ${host} from now on, and is typed at no other host.` : ""}${shown ? SHOWN_SHORT : ""}${wentOn ? WENT_ON(host) : ""}`,
  /**
   * `more`: how many lines a value of several has, the day it ends on where one was said,
   * whether a line of it is too short to be taken out, and whether it reads as a key.
   */
  kept: (
    name: string,
    length: number,
    host: string,
    replaced: boolean,
    shown = false,
    more: {
      readonly lines?: number | undefined;
      readonly expiresOn?: string | undefined;
      readonly shortLines?: boolean | undefined;
      readonly key?: boolean | undefined;
    } = {},
  ): string =>
    `Kept as ${name}: ${length} characters${more.lines === undefined || more.lines < 2 ? "" : ` in ${more.lines} lines`}, from ${host}, where it belongs${more.expiresOn === undefined ? "" : `, to end on ${more.expiresOn}`}.${replaced ? " It took the place of the value you kept under that name." : ""}${shown ? SHOWN_SHORT : ""}${more.shortLines === true ? SHOWN_SHORT_LINES : ""}${more.key === true ? KEPT_KEY(name, host) : ""}`,
} as const;

/**
 * The origins of the pages around a frame, as a script handed them back between a word made
 * for that one question; nothing where what came back holds no such list.
 */
function aboveOf(text: string, proof: string): string | undefined {
  return new RegExp(`${proof}:([^"'\\\\\\n]{0,${MAX_AROUND_LENGTH}}?):${proof}`).exec(text)?.[1];
}

/**
 * The end of a script of the relay's that says where a field stands, which a value is to be
 * typed into: the browser's list of the origins of the pages around it, as the location `at`
 * has it, between a word made for that one question; and, where the script has the field, as
 * `el`, whether the page shows it, how many characters it takes at the most, -1 for no bound,
 * and the address of its document, as the numbers of its bytes. A field with no height, or inside what the page marks `aria-hidden`, is one that a
 * sign-in keeps for its next step: it takes the focus and the keys all the same. The bound is
 * the field's `maxlength`, past which a browser drops what is typed without a word, and which
 * a field of a number does not keep.
 */
const standing = (at: string, proof: string, field: boolean): string =>
  [
    `const above = ${at}.ancestorOrigins; if (typeof above !== "object" || above === null) { return ""; }`,
    `const around = ${JSON.stringify(`${proof}:`)} + Array.from(above).join(" ") + ${JSON.stringify(`:${proof}`)};`,
    field
      ? `const shows = el.getBoundingClientRect().height > 0 && el.closest('[aria-hidden="true"]') === null; const most = typeof el.maxLength === "number" && el.type !== "number" ? el.maxLength : -1; const address = ${at}.href.length > ${MAX_FRAME_ADDRESS_LENGTH} ? "" : Array.from(new TextEncoder().encode(${at}.href), (byte) => byte.toString(16).padStart(2, "0")).join(""); return around + (shows ? ":shown:" : ":hidden:") + most + ":" + address + ${JSON.stringify(`:${proof}`)};`
      : "return around;",
  ].join(" ");

/** Where a field a value is to be typed into stands, as a page that proved its host said it. */
interface Standing {
  /** How many characters the field takes; nothing where it says no bound, or was not asked. */
  readonly most: number | undefined;
  /** The origins of the pages around it, the nearest first. */
  readonly around: readonly string[];
  /** Those of them that may not be there with nobody asked (ADR-0226). */
  readonly strangers: readonly string[];
  /** The address of the document it is in; nothing where it is too long, or was not asked. */
  readonly address: string | undefined;
}

export interface RelayOptions {
  /** What the product writes, a line at a time, until it closes its side. */
  readonly input: AsyncIterable<string>;
  /** What the product reads: one message a line. */
  readonly output: (line: string) => void;
  /** The program that drives the browser, started. */
  readonly child: Child;
  readonly store: RelayStore;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** A word nobody can guess, of letters and digits: what a page is asked with, new each time. */
  readonly nonce: () => string;
  /** A number from 0 to below 1 that nobody can guess, of which a name of a page that is not there is made. */
  readonly random: () => number;
  /**
   * Asks a frame's own service who may hold the frame (ADR-0331). Left out, no service is
   * asked, and what the rule alone does not let be (ADR-0226) takes a supervisor's approval.
   */
  readonly framing?: AskFraming | undefined;
  /** How long the program has to answer a call of the relay's own; a test shortens it. */
  readonly callMs?: number | undefined;
  /** How long the program has to end by itself once nothing more is coming; a test shortens it. */
  readonly endMs?: number | undefined;
  /** The longest line that is read from either side; a test shortens it. */
  readonly lineLength?: number | undefined;
  /**
   * A line of the relay's own for the server's instructions, which the product hands its agent
   * in every session: added to what the program answers to the product's `initialize`, after
   * the program's own (ADR-0288).
   */
  readonly instructions?: string | undefined;
  /**
   * The folder the relay was started in, the agent's desk, as a `file:` address. The program
   * reads and writes a file only within the working folders its client names and the system's
   * folder for temporary files. Where the product names none of its own as it begins, the relay
   * says to the program that it does, and answers the program's question for them with this
   * folder alone (ADR-0296); where the product names its own, its answer goes through as it
   * came. Left out, the relay answers for none.
   */
  readonly desk?: string | undefined;
}

/** What the relay calls the folder it answers with: a name for the program's own lines. */
const DESK_NAMED = "desk";

/**
 * Whether something came about within a time. The time is a timer of the wait's own, taken back
 * as soon as it is over: one left running would hold the process the relay ran in for as long,
 * with the product waiting for its server to be gone.
 */
function within(wait: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(false);
    }, ms);
    const over = (): void => {
      clearTimeout(timer);
      resolve(true);
    };
    wait.then(over, over);
  });
}

/** What the program offers: its tools, how its script tool takes an element, and whether it waits for a page to settle. */
interface Offered {
  readonly tools: ReadonlySet<string>;
  readonly plain: boolean;
  readonly settles: boolean;
  /**
   * The tools that take the page they act on by its id, each with whether it must be given
   * one: chrome-devtools-mcp's from 1.10 on, unless started with --no-page-id-routing.
   */
  readonly paged: ReadonlyMap<string, boolean>;
}

/** What the program answered to a call of the relay's own. */
interface Answered {
  readonly text: string;
  readonly failed: boolean;
}

function answeredOf(line: Json): Answered {
  if (isObject(line.error)) {
    return {
      text: typeof line.error.message === "string" ? line.error.message : "",
      failed: true,
    };
  }
  const result = isObject(line.result) ? line.result : {};
  const content = Array.isArray(result.content) ? result.content : [];
  return {
    text: content
      .map((item) => (isObject(item) && typeof item.text === "string" ? item.text : ""))
      .join("\n"),
    failed: result.isError === true,
  };
}

/**
 * The program's tools that are handed a file's path once a value went through: one reads a file
 * into a page, and one writes a picture, whose bytes an answer carries as they are too.
 */
const FILE_TOOLS: ReadonlySet<string> = new Set(["upload_file", "take_screenshot"]);
/** An argument that names a file, as the program's tools name one: `filePath`, `responseFilePath`. */
const PATH_KEY = /path$/i;

/** Whether a tool's arguments name a file, at any depth; too deep to tell is taken for one. */
function namesAFile(value: unknown, depth: number): boolean {
  if (depth > MAX_DEPTH) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some((item) => namesAFile(item, depth + 1));
  }
  return (
    isObject(value) &&
    Object.entries(value).some(
      ([key, item]) =>
        (PATH_KEY.test(key) && typeof item === "string" && item.length > 0) ||
        namesAFile(item, depth + 1),
    )
  );
}

const UID = /^[A-Za-z0-9_.:-]{1,64}$/;
const MAX_SELECTOR_LENGTH = 500;
/** Whether what an agent gave as a CSS selector is one to hand a page: a text, within a length. */
const isSelector = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= MAX_SELECTOR_LENGTH;

/** A field named by selectors (ADR-0306): its own, and its iframe's where it is in a frame. */
interface Sought {
  readonly selector: string;
  readonly frame: string | undefined;
}

/** The inputs that take a text typed by keys, by their type: an input that names none is `text`. */
const TYPED_INPUTS: readonly string[] = [
  "text",
  "password",
  "email",
  "tel",
  "url",
  "search",
  "number",
];

/**
 * The beginning of a script of the relay's that finds a field named by selectors, from the
 * page's own document, where the program runs a script it is handed no element for (ADR-0306).
 *
 * It hands back nothing where the page is not `host` by https, or by http on this machine, as
 * the browser's own word for the page's address says, which no page's script changes: a page
 * elsewhere has no word to answer with, as with a uid. Then it finds the one iframe `frame`
 * names and reads into it, which the browser lets a page's scripts do for a frame of the page's
 * own origin and no other, and holds the frame to the page's host and to how the page came, as
 * the frame says them; then the one element `selector` names there, which is a field that keys
 * are typed into. What stops it comes back as a word of `stopped`. A script that goes on has
 * `doc`, the field's document, `frame`, its iframe or `null`, and `el`, the field.
 *
 * What is read of a frame here is read in the page's own world, which the page's scripts can
 * change. So no frame is asked which host a secret is typed at: that is the page's own, proven
 * of the page, whose scripts are its service's, and a frame that says another is refused.
 */
const seeking = (sought: Sought, host: string, stopped: (why: string) => string): string =>
  [
    `if (location.host !== ${JSON.stringify(host)} || (location.protocol !== "https:" && location.protocol !== ${JSON.stringify(isLoopbackHost(host) ? "http:" : "https:")})) { return ""; }`,
    `const all = (root, selector) => { try { return Array.from(root.querySelectorAll(selector)); } catch { return []; } };`,
    `let doc = document; let frame = null;`,
    ...(sought.frame === undefined
      ? []
      : [
          `const frames = all(doc, ${JSON.stringify(sought.frame)}); if (frames.length > 1) { return ${stopped("frames")}; }`,
          `frame = frames.length === 1 ? frames[0] : null; const tag = frame === null ? "" : String(frame.tagName).toUpperCase(); if (tag !== "IFRAME" && tag !== "FRAME") { return ${stopped("noframe")}; }`,
          `let inner = null; try { inner = frame.contentDocument; } catch { inner = null; } const within = inner ? inner.defaultView : null;`,
          `if (!inner || !within || within.location.host !== location.host || within.location.protocol !== location.protocol) { return ${stopped("closed")}; } doc = inner;`,
        ]),
    `const fields = all(doc, ${JSON.stringify(sought.selector)}); if (fields.length !== 1) { return fields.length === 0 ? ${stopped("nofield")} : ${stopped("fields")}; } const el = fields[0];`,
    `const kind = String(el.tagName).toUpperCase(); if (!(kind === "TEXTAREA" || (kind === "INPUT" && ${JSON.stringify(TYPED_INPUTS)}.includes(String(el.type).toLowerCase()))) || el.disabled || el.readOnly) { return ${stopped("notfield")}; }`,
  ].join(" ");

/**
 * The text an element shows, as a script in its page reads it: a field's value, or its words.
 * The words are the element's text as its source holds it, and a line for each line the page
 * shows them in where the two are the same characters: recovery codes in a list stand in the
 * source with nothing between them (ADR-0258). Where the page shows other characters, a style
 * that writes the words in capitals or a part of them that does not show, the source's text is
 * what is kept, as it is.
 */
const SHOWN = `("value" in el && typeof el.value === "string" ? el.value : ((written, seen) => typeof seen === "string" && seen.replace(/\\s+/g, "") === written.replace(/\\s+/g, "") ? seen : written)(el.textContent || "", el.innerText)).trim()`;

/**
 * A script that reads what a page shows as text, for a value to be looked for in the relay's
 * own process, where what it read stays: the page's words, the text of every field but a
 * password's, and that of the open shadow roots and of the frames of its own site within it,
 * each as it shows; and the hosts of the frames of another site it shows, which no script of
 * the page reads into. It comes back as the numbers of its bytes between two words made for
 * this one reading, or as one word more where the page shows more than is read (ADR-0235).
 */
const shownOnThePage = (edge: string): string =>
  [
    `() => { "use strict"; const most = ${MAX_PICTURED_LENGTH}; const shown = []; const unread = []; let size = 0;`,
    `const add = (text) => { if (typeof text === "string" && text.length > 0) { size += text.length; if (size <= most) { shown.push(text); } } };`,
    `const visible = (el) => typeof el.checkVisibility !== "function" || el.checkVisibility({ visibilityProperty: true });`,
    `const walk = (root) => { for (const el of Array.from(root.querySelectorAll("*"))) { if (size > most) { return; }`,
    `if (el.shadowRoot) { for (const inner of Array.from(el.shadowRoot.children)) { add(inner.innerText); } walk(el.shadowRoot); }`,
    `const tag = String(el.tagName).toUpperCase();`,
    `if ((tag === "INPUT" && !["password", "hidden"].includes(String(el.type).toLowerCase())) || tag === "TEXTAREA") { if (visible(el)) { add(el.value); } }`,
    `if (tag === "IFRAME" || tag === "FRAME") { let inner = null; try { inner = el.contentDocument; } catch { inner = null; }`,
    `if (inner) { if (inner.body) { add(inner.body.innerText); } walk(inner); }`,
    `else if (visible(el)) { const box = el.getBoundingClientRect(); if (box.width > 0 && box.height > 0) { try { unread.push(new URL(el.src, location.href).host); } catch { unread.push(""); } } } } } };`,
    `if (document.body) { add(document.body.innerText); } walk(document);`,
    `if (size > most) { return ${JSON.stringify(`${edge}:long:${edge}`)}; }`,
    `const said = JSON.stringify({ shown: shown.join("\\n"), unread });`,
    `return ${JSON.stringify(`${edge}:`)} + Array.from(new TextEncoder().encode(said), (byte) => byte.toString(16).padStart(2, "0")).join("") + ${JSON.stringify(`:${edge}`)}; }`,
  ].join(" ");

/**
 * Runs the relay until the product closes its side or the program ends, and answers how it
 * ended: 0, or what the program ended with where it ended first.
 */
export async function relayBrowser(options: RelayOptions): Promise<number> {
  const { child, store } = options;
  const longest = options.lineLength ?? MAX_LINE_LENGTH;
  const scrub = createScrubber();
  /** The relay's own requests are numbered under a word of its own, which no product's id is. */
  const mine = `console-relay-${options.nonce()}`;
  let next = 0;
  const waiting = new Map<string, { answer(line: Json): void; fail(error: Error): void }>();
  /** The product's requests for the list of tools, by id: their answers are given the two tools. */
  const listing = new Set<string>();
  /** The product's requests to begin, by id: their answers are given the relay's line of instructions. */
  const initializing = new Set<string>();
  /**
   * Whether the product began without naming working folders of its own, so that the program's
   * question for them is the relay's to answer, with the desk (ADR-0296), and none of the
   * product's, which would refuse a question it never said it takes.
   */
  let answersFolders = false;
  /** What the program offers, once it said: its tools, and how its script tool takes an element. */
  let offered: Offered | undefined;
  /** The hosts a value was typed at or kept from in this session, a frame's among them. */
  const valueHosts = new Set<string>();

  const offeredOf = (result: unknown): Offered => {
    const tools = isObject(result) && Array.isArray(result.tools) ? result.tools : [];
    const named = new Map<string, Json>();
    for (const tool of tools) {
      if (isObject(tool) && typeof tool.name === "string") {
        named.set(tool.name, tool);
      }
    }
    const schema = named.get("evaluate_script")?.inputSchema;
    const properties = isObject(schema) && isObject(schema.properties) ? schema.properties : {};
    const args = isObject(properties.args) ? properties.args : {};
    const paged = new Map<string, boolean>();
    for (const [name, listed] of named) {
      const its = listed.inputSchema;
      if (isObject(its) && isObject(its.properties) && its.properties.pageId !== undefined) {
        paged.set(name, Array.isArray(its.required) && its.required.includes("pageId"));
      }
    }
    return {
      tools: new Set(named.keys()),
      // An element was once handed as `{ uid }`, and is its uid alone since.
      plain: !(isObject(args.items) && args.items.type === "object"),
      settles: properties.waitForStableDom !== undefined,
      paged,
    };
  };

  /** What the program offers, asked of it where the product has not had it say yet. */
  const offers = async (): Promise<Offered> => {
    offered ??= offeredOf((await ask("tools/list", {})).result);
    return offered;
  };

  /** A page's id among a tool's arguments, where the program's tool takes one and there is one. */
  const onPage = (name: string, page: number | undefined): Json =>
    page !== undefined && offered?.paged.has(name) === true ? { pageId: page } : {};

  const ask = (method: string, params: Json, moreMs = 0): Promise<Json> => {
    const id = `${mine}-${next}`;
    next += 1;
    return new Promise<Json>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          waiting.delete(id);
          reject(new RelayRefusal(RELAY_WORDS.unanswered));
        },
        (options.callMs ?? DEFAULT_CALL_MS) + moreMs,
      );
      const done = (): void => {
        clearTimeout(timer);
        waiting.delete(id);
      };
      waiting.set(id, {
        answer: (line) => {
          done();
          resolve(line);
        },
        fail: (error) => {
          done();
          reject(error);
        },
      });
      child.write(JSON.stringify({ jsonrpc: "2.0", id, method, params })).catch(() => {
        done();
        reject(new RelayRefusal(RELAY_WORDS.ended));
      });
    });
  };

  const tool = async (name: string, args: Json, moreMs = 0): Promise<Answered> => {
    const { tools } = await offers();
    if (!tools.has(name)) {
      throw new RelayRefusal(RELAY_WORDS.noTools(name));
    }
    return answeredOf(await ask("tools/call", { name, arguments: args }, moreMs));
  };

  /**
   * A script in the page of an element, or in the page's own document where none is named: the
   * page named by its id where the program takes one, its selected page where it does not.
   */
  const script = async (
    source: string,
    uid: string | undefined,
    page: number | undefined,
  ): Promise<Answered> => {
    const { plain, settles } = await offers();
    return tool("evaluate_script", {
      ...onPage("evaluate_script", page),
      function: source,
      ...(uid === undefined ? {} : { args: [plain ? uid : { uid }] }),
      // A script that only reads waits for nothing.
      ...(settles ? { waitForStableDom: false } : {}),
    });
  };

  /**
   * The page one of the two tools acts on: the one the agent named, as it is, since the program
   * gave it that id; else, where the program must be given one, the one page open. Of several,
   * the one the agent took the element from cannot be told, and none is guessed.
   */
  const pageOf = async (given: unknown, name: string): Promise<number | undefined> => {
    if (isPageId(given)) {
      return given;
    }
    const { paged } = await offers();
    if (!(CALLS_ON_A_PAGE[name] ?? []).some((call) => paged.get(call) === true)) {
      return undefined;
    }
    const listed = await tool("list_pages", {});
    const open = listed.failed ? [] : pagesListed(listed.text);
    const only = open.length === 1 ? open[0] : undefined;
    if (only === undefined) {
      throw new RelayRefusal(RELAY_WORDS.whichPage(name));
    }
    return only;
  };

  /** What the program said, as much of it as is said on: its first line, with no value in it. */
  const saidOf = (answered: Answered): string =>
    scrub
      .text(answered.text.split(/\r?\n/).find((line) => line.trim().length > 0) ?? "")
      .trim()
      .slice(0, MAX_SAID_LENGTH);

  /**
   * What a script said of where a field stands (`standing`), held to the rule of what is typed
   * into: the pages around it that may not be there (ADR-0226) are said for the caller to refuse
   * or to let be (ADR-0331), and where there is none a field the page does not show is refused.
   * `letIn`: the origins of those already let be.
   */
  const stands = (
    answered: Answered,
    proof: string,
    host: string,
    letIn: readonly string[] = [],
  ): Standing => {
    const above = answered.failed ? undefined : aboveOf(answered.text, proof);
    if (above === undefined) {
      throw new RelayRefusal(RELAY_WORDS.notAnswered(host));
    }
    const around = above.split(" ").filter((origin) => origin.length > 0);
    const strangers = around.filter(
      (origin) => !mayBeAround(origin, host) && !letIn.includes(origin),
    );
    const said = new RegExp(
      `:${proof}:(shown|hidden):(-1|\\d{1,10}):([0-9a-f]{0,${2 * MAX_FRAME_ADDRESS_LENGTH}}):${proof}`,
    ).exec(answered.text);
    if (strangers.length === 0 && said?.[1] === "hidden") {
      throw new RelayRefusal(RELAY_WORDS.notFocused);
    }
    const address = Buffer.from(said?.[3] ?? "", "hex").toString("utf8");
    return {
      most: said === null || said[2] === "-1" ? undefined : Number(said[2]),
      around,
      strangers,
      address: address.length === 0 ? undefined : address,
    };
  };

  /**
   * The host of the page an element is in, a frame's own where it is in a frame. What a page
   * says of itself is a page's word, and one made to be taken for another would say the other's
   * host: so the page is first asked what it is, here, which names a host to ask about, and
   * then asked whether it is that host (`isAt`, `standsAt`) by a script that compares the
   * browser's own word for the address, which no page's script changes, and hands back a word
   * made for this one question only where they are equal. A page elsewhere never sees that word,
   * and has nothing to answer with.
   */
  const hostOf = async (
    uid: string | undefined,
    page: number | undefined,
    what: string,
    typing: boolean,
  ): Promise<string> => {
    const edge = options.nonce();
    const told = await script(
      `(${uid === undefined ? "" : "el"}) => { "use strict"; return ${JSON.stringify(`${edge}:`)} + location.host + ${JSON.stringify(`:${edge}`)}; }`,
      uid,
      page,
    );
    if (told.failed) {
      throw new RelayRefusal(RELAY_WORDS.notFound(what, saidOf(told), !typing));
    }
    const named = new RegExp(`${edge}:([^\\s"'\\\\]{0,400}):${edge}`).exec(told.text)?.[1];
    const host = named === undefined ? undefined : secretHostOf(named);
    if (host === undefined || host !== named) {
      throw new RelayRefusal(RELAY_WORDS.noHost);
    }
    return host;
  };

  /**
   * Holds the page an element is in to being `host`, for a value to be read off it. Reading
   * types nothing, and a page around a frame cannot read into it: neither how the page came nor
   * what is around it is asked.
   */
  const isAt = async (
    uid: string | undefined,
    page: number | undefined,
    host: string,
  ): Promise<void> => {
    const proof = options.nonce();
    const proved = await script(
      `(${uid === undefined ? "" : "el"}) => { "use strict"; return location.host === ${JSON.stringify(host)} ? ${JSON.stringify(proof)} : ""; }`,
      uid,
      page,
    );
    if (proved.failed || !proved.text.includes(proof)) {
      throw new RelayRefusal(RELAY_WORDS.notAnswered(host));
    }
  };

  /**
   * Holds the page a field is in to being `host`, for a value to be typed there, and answers
   * where the field stands. The same script asks two things more than `isAt`, of the browser's
   * own words too. Whether the page came by https, or by http on this machine: by plain http
   * what is typed crosses the network as it is, and a page there may be anybody's on the way, so
   * it is handed another word alone, which only refuses. And which pages are around the frame
   * the element is in, as the browser's own list of their origins says it, which no page around
   * it changes: the program types by keys, which go wherever the focus is, and a page around a
   * frame can take the focus in the middle of what is typed. The list is handed back with the
   * word, once the page proved to be the host by https, whose own scripts are its service's,
   * and with it what the page says of the field itself and the address of its document.
   */
  const standsAt = async (
    uid: string | undefined,
    page: number | undefined,
    host: string,
    letIn: readonly string[] = [],
  ): Promise<Standing> => {
    const proof = options.nonce();
    const plain = options.nonce();
    const sealed = JSON.stringify(isLoopbackHost(host) ? "http:" : "https:");
    const proved = await script(
      `(${uid === undefined ? "" : "el"}) => { "use strict"; if (location.host !== ${JSON.stringify(host)}) { return ""; } if (location.protocol !== "https:" && location.protocol !== ${sealed}) { return ${JSON.stringify(plain)}; } ${standing("location", proof, uid !== undefined)} }`,
      uid,
      page,
    );
    if (!proved.failed && proved.text.includes(plain)) {
      throw new RelayRefusal(RELAY_WORDS.plain(host));
    }
    return stands(proved, proof, host, letIn);
  };

  /**
   * The first of some pages around a frame that the frame's own service does not say may hold
   * it (ADR-0331); nothing where it says so of each. A page may be there by its word where it
   * stands under one domain with the frame's host, by https, and the service, asked by the
   * relay itself and not through any page, names its very origin. What is not known is no.
   *
   * It is asked again for each of them, as for a page beside it that is not there
   * (`askedForNobody`), and has to tell the two apart (`tellsApart`): the page around the frame
   * may have told the service of itself, by asking, by the frame's address or before it, and one
   * that writes back what it was told names one of the two that time too.
   *
   * A request goes to nobody but the frame's own host, and none is made where the answer could
   * not let every one of the pages be there.
   */
  const unnamedOf = async (
    strangers: readonly string[],
    host: string,
    at: Standing,
  ): Promise<string | undefined> => {
    const { around, address } = at;
    const [nearest = ""] = around;
    const outside = strangers.find((origin) => !mayBeNamed(origin, host));
    const frame = address !== undefined && URL.canParse(address) ? new URL(address) : undefined;
    const { framing } = options;
    if (
      framing === undefined ||
      outside !== undefined ||
      frame?.protocol !== "https:" ||
      frame.host !== host
    ) {
      return outside ?? strangers[0];
    }
    const asks: (readonly [string, FramingQuestion])[] = [];
    for (const origin of new Set(strangers)) {
      const question = askedForNobody(frame, origin, options.random);
      if (question === undefined) {
        return origin;
      }
      asks.push([origin, question]);
    }
    const asked = (address: string, from: string) => framing(address, from).catch(() => undefined);
    const policies = (await asked(frame.href, nearest)) ?? [];
    const unnamed = strangers.find((origin) => !namesPage(policies, origin));
    if (unnamed !== undefined) {
      return unnamed;
    }
    for (const [origin, question] of asks) {
      // The address as it is too: one that was changed may be answered as a wrong one by whoever asks.
      const asItIs = `${frame.origin}${frame.pathname}${frame.search}`;
      for (const address of new Set([question.address, asItIs])) {
        const again = await asked(address, question.around);
        if (again === undefined || !tellsApart(again, origin, question.around)) {
          return origin;
        }
      }
    }
    return undefined;
  };

  /**
   * Lets the pages around a frame be there that the rule refuses (ADR-0331): each was approved
   * by a supervisor of the account, for this very secret, this host and that page's, or is named
   * by the frame's own service, which is asked only of those not approved. Refuses otherwise,
   * with how a supervisor is asked for one of them: first for one no service's word would do for.
   *
   * No approval and no service lets a page be that anybody on the way could have changed, by
   * plain http, or one with no address to name; and a secret that belongs to another host is
   * refused for that alone, with nothing to approve.
   */
  const admit = async (name: string, host: string, at: Standing): Promise<void> => {
    const unsealed = at.strangers.find((origin) => sealedHostOf(origin) === undefined);
    if (unsealed !== undefined) {
      throw new RelayRefusal(RELAY_WORDS.framed(host, unsealed));
    }
    const kept = await store.look(name);
    if (kept === undefined) {
      throw new RelayRefusal(RELAY_WORDS.noSecret(name));
    }
    if (kept.host !== null && kept.host !== host) {
      throw new RelayRefusal(RELAY_WORDS.elsewhere(name, kept.host, host));
    }
    const approved = await store.approved(name);
    const left = at.strangers.filter(
      (origin) => !approved.some((one) => one.host === host && one.within === sealedHostOf(origin)),
    );
    const refused = left.length === 0 ? undefined : await unnamedOf(left, host, at);
    if (refused === undefined) {
      return;
    }
    const within = sealedHostOf(refused);
    if (within === undefined) {
      throw new RelayRefusal(RELAY_WORDS.framed(host, refused));
    }
    const pair = { host, within };
    throw new RelayRefusal(RELAY_WORDS.unapproved(pair, await store.asks(name, pair)));
  };

  /**
   * A script of the relay's own that begins by finding a field named by selectors (ADR-0306),
   * from the page's own document: what the program answered, and the word of what stopped the
   * script where something did.
   */
  const seek = async (
    sought: Sought,
    page: number | undefined,
    host: string,
    then: (stopped: (why: string) => string) => string,
  ): Promise<{ readonly answered: Answered; readonly why: string | undefined }> => {
    const stop = options.nonce();
    const stopped = (why: string): string => JSON.stringify(`${stop}:${why}:${stop}`);
    const answered = await script(
      `() => { "use strict"; ${seeking(sought, host, stopped)} ${then(stopped)} }`,
      undefined,
      page,
    );
    return {
      answered,
      why: answered.failed
        ? undefined
        : new RegExp(`${stop}:([a-z]{1,16}):${stop}`).exec(answered.text)?.[1],
    };
  };

  /** Why a field named by selectors is not typed into, by the word of what stopped the script. */
  const unsought = (why: string, sought: Sought, host: string): RelayRefusal => {
    const framed = sought.frame !== undefined;
    const words: Readonly<Record<string, string>> = {
      noframe: RELAY_WORDS.frameNotOne(false),
      frames: RELAY_WORDS.frameNotOne(true),
      closed: RELAY_WORDS.frameOther(host),
      nofield: RELAY_WORDS.fieldNotOne(false, framed),
      fields: RELAY_WORDS.fieldNotOne(true, framed),
      notfield: RELAY_WORDS.notField,
      unfocused: RELAY_WORDS.notFocused,
    };
    return new RelayRefusal(words[why] ?? RELAY_WORDS.notAnswered(host));
  };

  /** Where a field stands, refused where a page is around it that may not be. */
  const heldTo = (at: Standing, host: string): Standing => {
    const [stranger] = at.strangers;
    if (stranger !== undefined) {
      throw new RelayRefusal(RELAY_WORDS.framed(host, stranger));
    }
    return at;
  };

  /**
   * Finds a field named by selectors before anything is read from the store for it, in the
   * page that proved to be `host`, and holds the pages around the field to the rule of a field
   * with a uid (ADR-0226, ADR-0306): the browser's list of their origins, as the field's own
   * frame has it, and what the page says of the field come back with a word made for this one
   * question and are read as those of a field with a uid are. The program runs these scripts in
   * a page of its own, around which there is none, so a page beside the host is let be around a
   * field with a uid alone (ADR-0331).
   */
  const locate = async (
    sought: Sought,
    page: number | undefined,
    host: string,
  ): Promise<number | undefined> => {
    const proof = options.nonce();
    const { answered, why } = await seek(sought, page, host, () =>
      standing("(frame === null ? location : doc.defaultView.location)", proof, true),
    );
    if (why !== undefined) {
      throw unsought(why, sought, host);
    }
    return heldTo(stands(answered, proof, host), host).most;
  };

  /**
   * What went elsewhere of a value whose field holds `stood` characters of it once it was
   * typed: its end from there, begun at a whole character, which is a value too from then on.
   */
  const strays = (value: string, stood: number, name: string): void => {
    const low = value.charCodeAt(stood);
    const strayed = value.slice(stood + (low >= 0xdc00 && low <= 0xdfff ? 1 : 0));
    if (hides(strayed)) {
      scrub.add(strayed, name);
    }
  };

  /**
   * Has the program type a value into a field, by keys wherever a key can say it (ADR-0254): a
   * field that a page's framework manages takes what is typed, and may not take what a script
   * set. The program's `fill` types a value of under a hundred characters, and sets a longer
   * one by a script. So a longer value of one line goes in two parts: its beginning by `fill`,
   * which empties the field, gives it the focus and types, and the rest by the program's
   * `type_text`, whose keys go wherever the focus is: between the two the field's page is
   * asked, as it was asked for its host, whether it is still that host and the field still
   * holds the focus. Nothing of the product's goes to the program meanwhile. A value of several
   * lines is no text for keys, to which the end of a line is the key that sends a form: one of
   * a hundred characters or more goes whole by `fill`, as the program sets it.
   *
   * Keys that were typed are not keys the field took: a page may move the focus in the middle
   * of them, and the program answers that it typed all the same. So the page is asked once
   * more after the rest, whether it is still that host and the field holds as many characters
   * as the value has; how many it holds is all that is read of it, never what. An element with
   * no value of its own to count, one a page made editable, is asked whether it still holds
   * the focus.
   *
   * A part is a value too: each is taken out of what the program answers afterwards, and what
   * the program says of its keys, which is what they typed, is said on in no words. Where the
   * rest did not go in, the field is emptied of the beginning, and the refusal says which.
   * Where it was typed and the field does not hold it, what the field came short by went
   * wherever the focus went: that end of the value is a value too from then on.
   */
  const type = async (
    uid: string,
    page: number | undefined,
    value: string,
    name: string,
    host: string,
  ): Promise<void> => {
    const filling = (text: string): Promise<Answered> =>
      tool("fill", { ...onPage("fill", page), uid, value: text });
    if (value.length < KEYED_BELOW || /[\r\n]/.test(value)) {
      const taken = await filling(value);
      if (taken.failed) {
        throw new RelayRefusal(RELAY_WORDS.notTyped(saidOf(taken)));
      }
      return;
    }
    // Asked before anything is typed: a beginning with no way to the rest would stand in the field.
    if (!(await offers()).tools.has("type_text")) {
      throw new RelayRefusal(RELAY_WORDS.noTools("type_text"));
    }
    // No part ends between the two units of one character.
    const second = value.charCodeAt(KEYED_FIRST);
    const at = second >= 0xdc00 && second <= 0xdfff ? KEYED_FIRST + 1 : KEYED_FIRST;
    const parts = [value.slice(0, at), value.slice(at)] as const;
    for (const part of parts) {
      scrub.add(part, name);
    }
    const begun = await filling(parts[0]);
    if (begun.failed) {
      throw new RelayRefusal(RELAY_WORDS.notTyped(saidOf(begun)));
    }
    let waited = true;
    let whole = false;
    /** The rest was typed to its end, and the field was not seen to hold it: keys went elsewhere. */
    let elsewhere = false;
    try {
      const proof = options.nonce();
      const held = await script(
        `(el) => { "use strict"; return location.host === ${JSON.stringify(host)} && el.getRootNode().activeElement === el ? ${JSON.stringify(proof)} : ""; }`,
        uid,
        page,
      );
      if (!held.failed && held.text.includes(proof)) {
        const keyed = await tool(
          "type_text",
          { ...onPage("type_text", page), text: parts[1] },
          parts[1].length * KEY_MS,
        );
        if (!keyed.failed) {
          const took = options.nonce();
          const short = options.nonce();
          const stands = await script(
            `(el) => { "use strict"; if (location.host !== ${JSON.stringify(host)}) { return ""; } const held = typeof el.value === "string" ? el.value.length : -1; if (held === -1 ? el.getRootNode().activeElement === el : held === ${value.length}) { return ${JSON.stringify(took)}; } return ${JSON.stringify(`${short}:`)} + held + ${JSON.stringify(`:${short}`)}; }`,
            uid,
            page,
          );
          whole = !stands.failed && stands.text.includes(took);
          elsewhere = !whole;
          const counted = stands.failed
            ? undefined
            : new RegExp(`${short}:(\\d{1,9}):${short}`).exec(stands.text)?.[1];
          const stood = counted === undefined ? value.length : Number(counted);
          if (stood >= at && stood < value.length) {
            // The field took the value as far as it holds it, and the keys after went where the
            // focus went.
            strays(value, stood, name);
          }
        }
      }
    } catch (error) {
      if (!(error instanceof RelayRefusal)) {
        throw error;
      }
      // A program that did not answer, or ended, is not waited for a second time.
      waited = false;
    }
    if (whole) {
      return;
    }
    const emptied =
      waited &&
      (await filling("").then(
        (answered) => !answered.failed,
        () => false,
      ));
    throw new RelayRefusal(
      elsewhere ? RELAY_WORDS.partElsewhere(emptied) : RELAY_WORDS.partTyped(emptied),
    );
  };

  /**
   * Has the program type a value into a field named by selectors (ADR-0306), all of it by the
   * keys of its `type_text`, since its `fill` takes a uid alone. What `fill` does before its
   * keys a script of the relay's does here, in the page that proved its host: it finds the
   * field again, gives it the focus, sees that the field holds it, and its iframe within the
   * page, and empties it, reading nothing of what it held.
   *
   * The keys go wherever the focus is. Nothing of the product's goes to the program between
   * that script and the keys, but nothing holds the page either, which may go on in that
   * moment: so the field is looked for once more after the keys, the same way. Found, it is
   * asked what a field with a uid is asked (ADR-0254): for a value of a hundred characters or
   * more whether it holds as many, and it is emptied where it does not; for a shorter one
   * nothing more, since a page may move the focus on through boxes of a digit each. Not found,
   * the page went on, as a form that sends itself does, or came in the field's place before the
   * keys, which nothing tells apart afterwards: a long value is answered as one a field came
   * short of, and for a shorter one the answer is `false`, for the tool to say with what it
   * typed.
   */
  const typeBySelector = async (
    sought: Sought,
    page: number | undefined,
    value: string,
    name: string,
    host: string,
  ): Promise<boolean> => {
    const ready = options.nonce();
    const made = await seek(
      sought,
      page,
      host,
      (stopped) =>
        `el.focus(); if (doc.activeElement !== el || (frame !== null && document.activeElement !== frame)) { return ${stopped("unfocused")}; } if (typeof el.value === "string" && el.value.length > 0) { el.value = ""; } return ${JSON.stringify(ready)};`,
    );
    if (made.why !== undefined) {
      throw unsought(made.why, sought, host);
    }
    if (made.answered.failed || !made.answered.text.includes(ready)) {
      throw new RelayRefusal(RELAY_WORDS.notAnswered(host));
    }
    let waited = true;
    /** The keys were typed to their end, and the field was not seen to hold them. */
    let elsewhere = false;
    try {
      const keyed = await tool(
        "type_text",
        { ...onPage("type_text", page), text: value },
        value.length * KEY_MS,
      );
      if (!keyed.failed) {
        const took = options.nonce();
        const short = options.nonce();
        const stands = await seek(
          sought,
          page,
          host,
          () =>
            `const held = typeof el.value === "string" ? el.value.length : -1; return held === ${value.length} ? ${JSON.stringify(took)} : ${JSON.stringify(`${short}:`)} + held + ${JSON.stringify(`:${short}`)};`,
        );
        const said = stands.answered.failed ? "" : stands.answered.text;
        if (said.includes(took)) {
          return true;
        }
        const counted = new RegExp(`${short}:(\\d{1,9}):${short}`).exec(said)?.[1];
        if (value.length < KEYED_BELOW) {
          return counted !== undefined;
        }
        elsewhere = true;
        const stood = counted === undefined ? value.length : Number(counted);
        if (stood < value.length) {
          strays(value, stood, name);
        }
      }
    } catch (error) {
      if (!(error instanceof RelayRefusal)) {
        throw error;
      }
      // A program that did not answer, or ended, is not waited for a second time.
      waited = false;
    }
    const empty = options.nonce();
    const emptied =
      waited &&
      (await seek(sought, page, host, () => `el.value = ""; return ${JSON.stringify(empty)};`).then(
        ({ answered }) => !answered.failed && answered.text.includes(empty),
        () => false,
      ));
    throw new RelayRefusal(
      elsewhere ? RELAY_WORDS.partElsewhere(emptied) : RELAY_WORDS.partTyped(emptied),
    );
  };

  const fill = async (given: Json): Promise<string> => {
    const { uid, name, code, pageId, selector, frame } = given;
    const byUid = typeof uid === "string" && UID.test(uid);
    const bySelector = isSelector(selector);
    if (
      typeof name !== "string" ||
      !isSecretName(name) ||
      byUid === bySelector ||
      (uid !== undefined && !byUid) ||
      (selector !== undefined && !bySelector) ||
      (frame !== undefined && !(bySelector && isSelector(frame))) ||
      (code !== undefined && typeof code !== "boolean") ||
      (pageId !== undefined && !isPageId(pageId))
    ) {
      throw new RelayRefusal(RELAY_WORDS.arguments("fill_secret"));
    }
    const field = byUid ? String(uid) : undefined;
    const sought: Sought | undefined = bySelector
      ? { selector, frame: isSelector(frame) ? frame : undefined }
      : undefined;
    const page = await pageOf(pageId, "fill_secret");
    // Asked before anything else is: a field named by selectors is typed into by keys alone.
    if (sought !== undefined && !(await offers()).tools.has("type_text")) {
      throw new RelayRefusal(RELAY_WORDS.noTools("type_text"));
    }
    // A field named by selectors is at the host of the page whose document they begin in,
    // which is asked as the frame of a field with a uid is (ADR-0306).
    const here = await hostOf(
      field,
      page,
      field === undefined ? "the page" : `the field ${field}`,
      true,
    );
    let at = await standsAt(field, page, here);
    const beside = field === undefined ? [] : at.strangers;
    if (beside.length > 0) {
      await admit(name, here, at);
      // The answers took a moment: the page is asked again where the field stands.
      at = await standsAt(field, page, here, beside);
    }
    const { most: takes } = heldTo(at, here);
    const most = sought === undefined ? takes : await locate(sought, page, here);
    const secret = await store.read(name);
    if (secret.host !== null && secret.host !== here) {
      throw new RelayRefusal(RELAY_WORDS.elsewhere(name, secret.host, here));
    }
    // A key kept as an authenticator's address says what it is, and is typed as its code alone.
    // One kept bare is base32 letters, which cannot be told from a password.
    if (code !== true && /^\s*otpauth:/i.test(secret.value)) {
      throw new RelayRefusal(RELAY_WORDS.codeOnly(name));
    }
    // Whatever is typed, the value itself is never in an answer from here on, where it can be
    // told from a page's own words.
    if (hides(secret.value)) {
      scrub.add(secret.value, name);
    }
    let typed = secret.value;
    if (code === true) {
      const key = oneTimeKeyOf(secret.value);
      if (key === undefined) {
        throw new RelayRefusal(RELAY_WORDS.noKey(name));
      }
      let made = oneTimeCode(key, options.now());
      if (made.leftMs < CODE_LEAST_LEFT_MS) {
        await options.sleep(made.leftMs + 50);
        made = oneTimeCode(key, options.now());
      }
      typed = made.code;
      if (hides(typed)) {
        scrub.add(typed, name);
      }
    }
    // To keys the end of a line is the key that sends a form, and a field named by selectors
    // has no other way in.
    if (sought !== undefined && /[\r\n]/.test(typed)) {
      throw new RelayRefusal(RELAY_WORDS.linesBySelector);
    }
    // A field that takes fewer characters keeps the beginning, and the page shows it: too short
    // a part to be told from a page's own words is taken out of no answer, so none is typed. A
    // code, and a number typed into a box of one digit, go on through the boxes a page has for
    // them. The end of a line counts as one character in a field, however the store writes it.
    const boxed = code === true || (most === 1 && /^\d+$/.test(typed));
    if (most !== undefined && !boxed && typed.replaceAll("\r\n", "\n").length > most) {
      throw new RelayRefusal(RELAY_WORDS.tooShort(name, most));
    }
    const first = secret.host === null;
    if (first) {
      // Said before it is typed: a secret that could not be held to its host is typed nowhere,
      // and one another session used first meanwhile belongs where that one said.
      const belongs = await store.bind(name, here);
      if (belongs !== here) {
        throw new RelayRefusal(
          belongs === null
            ? RELAY_WORDS.unboundMeanwhile(name)
            : RELAY_WORDS.elsewhere(name, belongs, here),
        );
      }
    }
    valueHosts.add(here);
    let wentOn = false;
    if (sought === undefined) {
      await type(String(uid), page, typed, name, here);
    } else {
      wentOn = !(await typeBySelector(sought, page, typed, name, here));
    }
    return RELAY_DONE.typed(
      name,
      here,
      first,
      code === true,
      !hides(typed),
      wentOn,
      beside.map((origin) => sealedHostOf(origin) ?? origin),
    );
  };

  const keep = async (given: Json): Promise<string> => {
    const { uid, name, selector, pageId, expires } = given;
    const byUid = typeof uid === "string" && UID.test(uid);
    const bySelector =
      typeof selector === "string" &&
      selector.trim().length > 0 &&
      selector.length <= MAX_SELECTOR_LENGTH;
    if (
      typeof name !== "string" ||
      !isSecretName(name) ||
      byUid === bySelector ||
      (uid !== undefined && !byUid) ||
      (selector !== undefined && !bySelector) ||
      (pageId !== undefined && !isPageId(pageId)) ||
      (expires !== undefined && !(typeof expires === "string" && isCalendarDay(expires)))
    ) {
      throw new RelayRefusal(RELAY_WORDS.arguments("keep_secret"));
    }
    const expiresOn = typeof expires === "string" ? expires : undefined;
    const element = byUid ? String(uid) : undefined;
    const page = await pageOf(pageId, "keep_secret");
    const here = await hostOf(
      element,
      page,
      byUid ? `the element ${String(uid)}` : "the page",
      false,
    );
    await isAt(element, page, here);
    const kept = await store.look(name);
    if (kept !== undefined && kept.host !== null && kept.host !== here) {
      throw new RelayRefusal(RELAY_WORDS.keptElsewhere(name, kept.host, here));
    }
    // The value comes back as the numbers of its bytes between two words made for this one
    // reading, so that it is found whatever the program wraps its answer in; what stops the
    // reading comes back between two other words. Every answer passes through the page's own
    // code on the way, and the first thing the reading asks is whether its page is still the
    // host it proved to be: a page that came in its place meanwhile is handed the second words
    // alone, and has none to answer a value with.
    const edge = options.nonce();
    const stop = options.nonce();
    const stopped = (why: string): string => JSON.stringify(`${stop}:${why}:${stop}`);
    const proven = `if (location.host !== ${JSON.stringify(here)}) { return ${stopped("moved")}; }`;
    const read = `const shown = ${SHOWN}; if (shown.length === 0) { return ${stopped("empty")}; } if (shown.length > ${MAX_AGENT_SECRET_BYTES}) { return ${stopped("long")}; } return ${JSON.stringify(`${edge}:`)} + Array.from(new TextEncoder().encode(shown), (byte) => byte.toString(16).padStart(2, "0")).join("") + ${JSON.stringify(`:${edge}`)};`;
    const shown = await script(
      byUid
        ? `(el) => { "use strict"; ${proven} ${read} }`
        : `() => { "use strict"; ${proven} const el = document.querySelector(${JSON.stringify(String(selector))}); if (el === null) { return ${stopped("none")}; } ${read} }`,
      element,
      page,
    );
    const why = new RegExp(`${stop}:(none|moved|empty|long):${stop}`).exec(shown.text)?.[1];
    // A character is at most three bytes of UTF-8, a pair that stands for one four.
    const found = new RegExp(`${edge}:([0-9a-f]{2,${6 * MAX_AGENT_SECRET_BYTES}}):${edge}`).exec(
      shown.text,
    )?.[1];
    if (why === "none") {
      throw new RelayRefusal(RELAY_WORDS.noElement(true));
    }
    if (why === "moved") {
      throw new RelayRefusal(RELAY_WORDS.notAnswered(here));
    }
    if (why === "empty") {
      throw new RelayRefusal(RELAY_WORDS.empty);
    }
    if (why === "long") {
      throw new RelayRefusal(RELAY_WORDS.tooLong);
    }
    if (shown.failed || found === undefined || found.length % 2 !== 0) {
      throw new RelayRefusal(RELAY_WORDS.noElement(false));
    }
    const bytes = Buffer.from(found, "hex");
    const value = bytes.toString("utf8");
    if (bytes.length > MAX_AGENT_SECRET_BYTES) {
      throw new RelayRefusal(RELAY_WORDS.tooLong);
    }
    // What a page shows apart of a value of several lines, recovery codes an element each, is a
    // value too: each is taken out as the whole is, but one too short to be told from a page's
    // own words, which the answer says (ADR-0258).
    const lines = linesOf(value);
    const apart = lines.length > 1 ? shownApartOf(value) : [];
    if (hides(value)) {
      scrub.add(value, name);
      for (const part of apart) {
        if (hides(part)) {
          scrub.add(part, name);
        }
      }
    }
    const more = {
      lines: lines.length,
      expiresOn,
      shortLines: hides(value) && apart.some((part) => !hides(part)),
      // A key's code is asked for where the account signs in, which may be another host than
      // the page that showed it.
      key: shownAsKey(value),
    };
    valueHosts.add(here);
    // A secret kept with no host yet is said to be this one's before its value is put; a new
    // one, once it is there.
    if (kept !== undefined && kept.host === null) {
      const belongs = await store.bind(name, here);
      if (belongs !== here) {
        throw new RelayRefusal(
          belongs === null
            ? RELAY_WORDS.unboundMeanwhile(name)
            : RELAY_WORDS.keptElsewhere(name, belongs, here),
        );
      }
    }
    await store.keep(name, value, expiresOn);
    if (kept === undefined) {
      const belongs = await store.bind(name, here);
      if (belongs !== here) {
        throw new RelayRefusal(
          belongs === null
            ? RELAY_WORDS.unboundMeanwhile(name)
            : RELAY_WORDS.keptMeanwhile(name, belongs, here),
        );
      }
    }
    return RELAY_DONE.kept(name, value.length, here, kept !== undefined, !hides(value), more);
  };

  /** One call of a tool of the relay's own, answered as a tool answers: its words, and whether it refused. */
  const called = async (name: string, given: unknown): Promise<Json> => {
    try {
      const args = isObject(given) ? given : {};
      const words = name === "fill_secret" ? await fill(args) : await keep(args);
      return { content: [{ type: "text", text: words }] };
    } catch (error) {
      // A refusal's words are the relay's own. Anything else is said without what it carried,
      // which may be a page's words or a value.
      const words =
        error instanceof RelayRefusal
          ? scrub.text(error.message)
          : "The tool failed before it was done: nothing more was done.";
      return { content: [{ type: "text", text: words }], isError: true };
    }
  };

  /**
   * Why a picture of a page is not taken once a value went through, since a picture's bytes are
   * searched by nothing: the page shows one, as a script of the relay's own reads what it shows
   * and the relay looks for it in what came back, which goes nowhere; a frame of another site
   * where one went, which no script of the page reads into; or whether it shows one cannot be
   * told. The page asked is the one the agent named, as it named it (ADR-0235).
   */
  const unpictured = async (given: Json): Promise<string | undefined> => {
    const page = isPageId(given.pageId) ? given.pageId : undefined;
    try {
      const { paged } = await offers();
      // A program that is to be told the page refuses a picture of none itself, and takes none.
      if (page === undefined && paged.get("take_screenshot") === true) {
        return undefined;
      }
      const edge = options.nonce();
      const answered = await script(shownOnThePage(edge), undefined, page);
      if (answered.failed) {
        return RELAY_WORDS.notPictured;
      }
      if (answered.text.includes(`${edge}:long:${edge}`)) {
        return RELAY_WORDS.tooMuchToPicture;
      }
      const hex = new RegExp(`${edge}:([0-9a-f]*):${edge}`).exec(answered.text)?.[1];
      if (hex === undefined || hex.length % 2 !== 0) {
        return RELAY_WORDS.notPictured;
      }
      const read: unknown = JSON.parse(Buffer.from(hex, "hex").toString("utf8"));
      if (!isObject(read) || typeof read.shown !== "string" || !Array.isArray(read.unread)) {
        return RELAY_WORDS.notPictured;
      }
      const names = scrub.found(read.shown);
      if (names.length > 0) {
        return RELAY_WORDS.pictured(names);
      }
      const framed = read.unread.find(
        (host): host is string => typeof host === "string" && valueHosts.has(host),
      );
      return framed === undefined ? undefined : RELAY_WORDS.framedPicture(framed);
    } catch {
      return RELAY_WORDS.notPictured;
    }
  };

  const keyOf = (id: unknown): string => JSON.stringify(id);
  const say = (message: unknown): void => options.output(JSON.stringify(message));
  /**
   * Tells whoever waits for something in a line that does not go on: the side that wrote it for
   * a call, in the words given, and the other side for an answer.
   */
  const notPassed = (line: unknown, by: "product" | "program", words: string): void => {
    for (const one of Array.isArray(line) ? line : [line]) {
      if (!isObject(one) || one.id === undefined || one.id === null) {
        continue;
      }
      const { id } = one;
      const calls = one.method !== undefined;
      const own = by === "program" && !calls ? waiting.get(String(id)) : undefined;
      if (own !== undefined) {
        own.fail(new RelayRefusal(RELAY_WORDS.unanswered));
        continue;
      }
      const error = calls
        ? { code: -32600, message: words }
        : { code: -32603, message: RELAY_WORDS.unread };
      if ((by === "product") === calls) {
        say({ jsonrpc: "2.0", id, error });
      } else {
        void child.write(JSON.stringify({ jsonrpc: "2.0", id, error })).catch(() => undefined);
      }
    }
  };
  /**
   * A message of the program's, every value that went through taken out, passed on. One that
   * could not be gone through, too deep, or longer with its marks than the longest line the
   * relay reads, is not passed on (ADR-0207), and what waited for it is told.
   */
  const passOn = (line: unknown, length: number): void => {
    let out: string | undefined;
    try {
      out = JSON.stringify(scrub.message(line, longest - length));
    } catch {
      out = undefined;
    }
    if (out !== undefined && out.length <= longest) {
      options.output(out);
    } else {
      notPassed(line, "program", RELAY_WORDS.lineTooLong);
    }
  };

  const fromProgram = (async (): Promise<void> => {
    try {
      for await (const text of child.lines) {
        if (text.trim().length === 0) {
          continue;
        }
        let line: unknown;
        try {
          line = JSON.parse(text);
        } catch {
          // What is no message is none of the product's either, and may hold anything.
          continue;
        }
        if (!isObject(line)) {
          notPassed(line, "program", RELAY_WORDS.oneAtATime);
          continue;
        }
        if (
          answersFolders &&
          options.desk !== undefined &&
          line.method === "roots/list" &&
          line.id !== undefined &&
          line.id !== null
        ) {
          // The program asks which folders it may read and write in, of a product that named
          // none: the desk, and nothing beside it (ADR-0296). The product is not asked.
          await child
            .write(
              JSON.stringify({
                jsonrpc: "2.0",
                id: line.id,
                result: { roots: [{ uri: options.desk, name: DESK_NAMED }] },
              }),
            )
            .catch(() => undefined);
          continue;
        }
        if (line.method === undefined) {
          // An answer to a call of the relay's own is the relay's alone, the one that came
          // after its wait ended among them: it may carry a value the relay was reading.
          if (typeof line.id === "string" && line.id.startsWith(`${mine}-`)) {
            waiting.get(line.id)?.answer(line);
            continue;
          }
          if (initializing.delete(keyOf(line.id)) && isObject(line.result)) {
            const theirs = line.result.instructions;
            const ours = options.instructions ?? "";
            line.result.instructions =
              typeof theirs === "string" && theirs.trim().length > 0
                ? `${theirs}\n\n${ours}`
                : ours;
            passOn(line, text.length);
            continue;
          }
          if (listing.delete(keyOf(line.id)) && isObject(line.result)) {
            offered = offeredOf(line.result);
            const tools = Array.isArray(line.result.tools) ? line.result.tools : [];
            line.result.tools = [
              ...tools.filter(
                (listed) => !(isObject(listed) && SECRET_TOOL_NAMES.includes(String(listed.name))),
              ),
              ...secretToolsFor(offered.paged),
            ];
            passOn(line, text.length);
            continue;
          }
        }
        if (!scrub.holds() && text.length <= longest) {
          // Nothing went through the relay yet: the line goes on as it came.
          options.output(text);
          continue;
        }
        passOn(line, text.length);
      }
    } catch {
      // The output closed in the middle of a line: how the program ended says the rest.
    }
    for (const own of [...waiting.values()]) {
      own.fail(new RelayRefusal(RELAY_WORDS.ended));
    }
  })();

  const fromProduct = (async (): Promise<void> => {
    try {
      for await (const text of options.input) {
        if (text.trim().length === 0) {
          continue;
        }
        let line: unknown;
        try {
          line = JSON.parse(text);
        } catch {
          // No message of the protocol's, and none that anybody waits for.
          continue;
        }
        if (text.length > longest || !isObject(line)) {
          notPassed(
            line,
            "product",
            text.length > longest ? RELAY_WORDS.lineTooLong : RELAY_WORDS.oneAtATime,
          );
          continue;
        }
        if (typeof line.method === "string") {
          const params = isObject(line.params) ? line.params : {};
          const asked = line.id !== undefined && line.id !== null;
          if (
            line.method === "tools/call" &&
            typeof params.name === "string" &&
            SECRET_TOOL_NAMES.includes(params.name)
          ) {
            // One at a time, and nothing of the product's goes to the program meanwhile: what
            // was asked of a page holds until the text is typed. A call that waits for no
            // answer is no call of a tool, and does nothing.
            if (asked) {
              say({
                jsonrpc: "2.0",
                id: line.id,
                result: await called(params.name, params.arguments),
              });
            }
            continue;
          }
          // A picture's bytes are searched by nothing on their way to the agent: once a value
          // went through, a page is pictured only where it shows none, and a call that waits
          // for no answer takes no picture.
          if (line.method === "tools/call" && params.name === "take_screenshot" && scrub.holds()) {
            if (!asked) {
              continue;
            }
            const refused = await unpictured(isObject(params.arguments) ? params.arguments : {});
            if (refused !== undefined) {
              say({
                jsonrpc: "2.0",
                id: line.id,
                result: { content: [{ type: "text", text: refused }], isError: true },
              });
              continue;
            }
          }
          // What the program writes to a file is searched by nothing on its way to the agent,
          // who reads the file next: once a value went through, no file is written.
          if (
            line.method === "tools/call" &&
            scrub.holds() &&
            !FILE_TOOLS.has(String(params.name)) &&
            namesAFile(params.arguments, 0)
          ) {
            if (asked) {
              say({
                jsonrpc: "2.0",
                id: line.id,
                result: { content: [{ type: "text", text: RELAY_WORDS.noFile }], isError: true },
              });
            }
            continue;
          }
          if (line.method === "tools/list" && asked && params.cursor === undefined) {
            listing.add(keyOf(line.id));
          }
          if (line.method === "initialize" && asked && options.instructions !== undefined) {
            initializing.add(keyOf(line.id));
          }
          if (
            line.method === "initialize" &&
            asked &&
            options.desk !== undefined &&
            isObject(line.params)
          ) {
            // A product that names working folders of its own answers for them itself. For one
            // that names none, the relay says that folders are named, and answers the program's
            // question with the desk (ADR-0296): without it the program reads and writes no
            // file of the desk, only the system's folder for temporary files.
            const capabilities = isObject(params.capabilities) ? params.capabilities : {};
            answersFolders = !isObject(capabilities.roots);
            if (answersFolders) {
              await child
                .write(
                  JSON.stringify({
                    ...line,
                    params: { ...params, capabilities: { ...capabilities, roots: {} } },
                  }),
                )
                .catch(() => undefined);
              continue;
            }
          }
        }
        await child.write(text).catch(() => undefined);
      }
    } catch {
      // The product's side closed in the middle of a line.
    }
  })();

  const ended = await Promise.race([
    fromProduct.then(() => "product" as const),
    child.exited.then(() => "program" as const),
  ]);
  if (ended === "product") {
    // Nothing more is coming: the program ends by itself, and is ended where it does not.
    child.end();
    if (!(await within(child.exited, options.endMs ?? DEFAULT_END_MS))) {
      child.kill("SIGTERM");
    }
    // What the program started may hold its output open after it: not waited for long.
    await within(fromProgram, DEFAULT_CLOSE_MS);
    return 0;
  }
  await fromProgram;
  const how = await child.exited;
  return how.code === 0 ? 0 : (how.code ?? 1);
}
