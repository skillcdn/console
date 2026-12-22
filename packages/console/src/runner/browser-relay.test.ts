import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  createScrubber,
  MAX_PICTURED_LENGTH,
  MIN_HIDDEN_LENGTH,
  RELAY_DONE,
  RELAY_WORDS,
  RelayRefusal,
  type RelayStore,
  relayBrowser,
  SECRET_TOOLS,
} from "./browser-relay.js";
import { oneTimeCode, oneTimeKeyOf } from "./one-time-code.js";
import type { Child } from "./types.js";

// The relay before an agent account's browser (ADR-0207, ADR-0208), against a program that is
// played here: it speaks the protocol, and runs the scripts the relay hands it in pages that
// are made up, an honest one and ones made to be taken for another. What these tests hold
// above all: a value that went through the relay is in nothing the product reads, and is sent
// to no page of another host than its own.

type Json = Record<string, unknown>;

/** A line a time, pushed by the test and read once by whoever iterates. */
function linesOf(): {
  push(line: string): void;
  close(): void;
  readonly lines: AsyncIterable<string>;
} {
  const held: string[] = [];
  let closed = false;
  let wake: (() => void) | undefined;
  const turn = (): void => {
    wake?.();
    wake = undefined;
  };
  return {
    push(line) {
      held.push(line);
      turn();
    },
    close() {
      closed = true;
      turn();
    },
    lines: (async function* () {
      for (;;) {
        const next = held.shift();
        if (next !== undefined) {
          yield next;
        } else if (closed) {
          return;
        } else {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      }
    })(),
  };
}

/** A page, or a frame of one: its host, and what it does to whatever a script in it hands back. */
interface Page {
  readonly host: string;
  /** How it came, `https:` where left out. */
  readonly protocol?: string;
  /**
   * The origins of the pages around a frame, the nearest first, as the browser lists them: none
   * for a page of its own, where left out; `null` for a browser that keeps no such list.
   */
  readonly above?: readonly string[] | null;
  /** A page made to be taken for another rewrites what its scripts answer. */
  readonly forge?: (answered: string) => string;
  /** The elements a selector finds in its own document. */
  readonly found?: Readonly<Record<string, string>>;
  /** Words it shows beside its elements' own. */
  readonly text?: string;
  /**
   * What a selector finds in its own document that is a frame: a page each; `null` for a frame
   * whose document no script of this page reads, another site's; `"div"` for an element that
   * is no frame. A test changes it to have the page go on between two calls.
   */
  frames?: Record<string, readonly (Page | null | "div")[]>;
  /** The elements a selector finds in its own document, by their uids in `elements`. */
  fields?: Record<string, readonly string[]>;
}
interface Element {
  readonly page: Page;
  /** The id of the page it is in, where the program names pages by theirs: 1 where left out. */
  readonly tab?: number;
  /** A field's value; left out for an element that shows words. */
  value?: string;
  words?: string;
  /** Its words as the page lays them out, a line for each line, where that is another text than its source's. */
  readonly seen?: string;
  readonly password?: boolean;
  /** How its value came to be there: typed by keys, or set by a script, which tells the page of no key. */
  how?: "keys" | "script" | undefined;
  /** A field whose page takes the focus off it as soon as it was filled. */
  readonly blurs?: boolean;
  /**
   * A field whose page moves the focus to the element `to` once the program's keys typed
   * `after` characters into it: the keys after them go there. With `gone`, the page goes on to
   * another then, where the field is no more.
   */
  readonly leaves?: { readonly after: number; readonly to: string; readonly gone?: boolean };
  /** An element a page made editable: it takes keys, and a script reads no `value` of it. */
  readonly editable?: boolean;
  /** An element a snapshot gives no uid, in a frame it does not open: no tool of the program's finds it by one. */
  readonly unlisted?: boolean;
  /** What it is where it is no input, `TEXTAREA` or `SELECT`, and an input's type where that is not text. */
  readonly tag?: string;
  readonly kind?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  /** How a page keeps a field for its next step: with no height, or inside what it marks `aria-hidden`. */
  hidden?: "flat" | "marked" | undefined;
  /** Its `maxlength`: a browser drops what is typed past it. */
  readonly most?: number;
}

/** A value with what each way of writing it trips on, made of parts so that it reads as no credential. */
const VALUE = ["Zx", "9", '"', "\\", "&", "<", " ", "é", "#", "tail"].join("");
const PLAIN = ["plain", "0", "value", "7"].join("-");
/** A value of one line and a hundred and fifty characters, no part of it twice. */
const LONG = Array.from({ length: 30 }, (_, at) => `q${String(at).padStart(2, "0")}z-`).join("");
const writings = (value: string): string[] => [
  value,
  JSON.stringify(value).slice(1, -1),
  encodeURIComponent(value),
  encodeURIComponent(value).replaceAll("%20", "+"),
  Buffer.from(value, "utf8").toString("base64"),
  Buffer.from(value, "utf8").toString("base64url"),
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
];

interface Stage {
  /** Every line the product read. */
  readonly read: string[];
  /** Every line the program was sent. */
  readonly sent: string[];
  readonly elements: Map<string, Element>;
  readonly store: Map<
    string,
    { value: string; host: string | null; expiresOn?: string | undefined }
  >;
  readonly storeCalls: string[];
  /** A tool called as the product calls one; its answer. */
  call(name: string, args: unknown): Promise<{ text: string; isError: boolean; whole: Json }>;
  /** A line sent as the product sends one, and the answer to its id where it has one. */
  ask(message: Json): Promise<Json>;
  raw(line: string): void;
  /** A line the program says by itself. */
  says(line: string): void;
  end(): Promise<number>;
  /** The program ends by itself, with a code. */
  die(code: number): void;
  ended: Promise<number>;
  clock: number;
  slept: number[];
  /** The signals the program was ended with. */
  killed: string[];
  /** What was typed by keys while no field held the focus: it went wherever the focus was. */
  astray: string[];
  /** Every selector a script looked for in a document, as the document was handed it. */
  sought: string[];
  /** Called before the program does what a tool of its own is called for: the tool, and which call of it this is. */
  before?: ((name: string, nth: number) => void) | undefined;
  /** The page goes on to another, in the place of the one that was open. */
  goes(page: Page): void;
}

function stage(
  options: {
    readonly top?: Page;
    /** How the played program's script tool takes an element: its uid, or `{ uid }` as it once did. */
    readonly objects?: boolean;
    readonly tools?: readonly string[];
    /** Whether the program answers a script at all. */
    readonly silent?: boolean;
    /** How many characters the program's keys type before it stops with an error; all, where left out. */
    readonly keysStopAfter?: number;
    /** How late the program answers what its keys typed, in milliseconds; never, with `Infinity`. */
    readonly keysLateMs?: number;
    /** The scripts from the `after`th on are answered so many milliseconds late. */
    readonly late?: { readonly after: number; readonly ms: number };
    readonly callMs?: number;
    /** Another session of the account's said meanwhile that the secret belongs to no host. */
    readonly unboundMeanwhile?: boolean;
    /** The host another session's first use said, the moment before this one's. */
    readonly racedTo?: string;
    /** Whether the program goes on when its input closed, until it is ended. */
    readonly stays?: boolean;
    readonly endMs?: number;
    /** The relay's line for the server's instructions. */
    readonly instructions?: string;
    /** The program's own instructions, in what it answers to `initialize`. */
    readonly programInstructions?: string;
    /** The folder the relay was started in, as a `file:` address; none where left out. */
    readonly desk?: string;
    /**
     * Whether the program's tools that act on a page must be given the page by its id, as
     * chrome-devtools-mcp's are from 1.10 on unless it is started with --no-page-id-routing.
     */
    readonly paged?: boolean;
    /** The pages open, by their ids: the top page alone, as page 1 and selected, where left out. */
    readonly pages?: readonly {
      readonly id: number;
      readonly page: Page;
      readonly selected?: boolean;
    }[];
  } = {},
): Stage {
  let top: Page = options.top ?? { host: "accounts.example.com" };
  const pages = options.pages ?? [{ id: 1, page: top, selected: true }];
  /** How often each tool of the program's was called. */
  const called = new Map<string, number>();
  /** The tools that act on a page, which a program that names pages must be given one for. */
  const onAPage = new Set([
    "fill",
    "type_text",
    "evaluate_script",
    "take_snapshot",
    "take_screenshot",
    "everything",
  ]);
  const read: string[] = [];
  const sent: string[] = [];
  const elements = new Map<string, Element>();
  const store = new Map<
    string,
    { value: string; host: string | null; expiresOn?: string | undefined }
  >();
  const storeCalls: string[] = [];
  const product = linesOf();
  const program = linesOf();
  const waiting = new Map<string, (line: Json) => void>();
  let exit: (how: { code: number | null; signal: string | null }) => void = () => undefined;
  const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
    exit = resolve;
  });
  let ids = 0;
  let scripts = 0;
  /** The field that holds the focus, by its uid: the one the program last filled. */
  let focused: string | undefined;

  const text = (words: string, isError = false): Json => ({
    content: [{ type: "text", text: words }],
    ...(isError ? { isError: true } : {}),
  });
  /** An element by its uid, in the page named where the program names pages: none in another page. */
  const elementOf = (uid: string, tab: number | undefined): Element | undefined => {
    const element = elements.get(uid);
    return element !== undefined && tab !== undefined && (element.tab ?? 1) !== tab
      ? undefined
      : element;
  };
  /** The page open under an id, or the one page where the program names none. */
  const openAt = (tab: number | undefined): Page =>
    pages.find((open) => open.id === tab)?.page ?? top;
  const framesIn = (page: Page): Page[] =>
    Object.values(page.frames ?? {})
      .flat()
      .filter((inner): inner is Page => inner !== null && inner !== "div");
  /** Whether a selector of a page's document, or of a frame's within it, finds an element. */
  const holds = (page: Page, uid: string, deep: boolean): boolean =>
    Object.values(page.fields ?? {}).some((found) => found.includes(uid)) ||
    (deep && framesIn(page).some((inner) => holds(inner, uid, true)));
  /**
   * The element that holds the focus, where it is still in the page: one a snapshot gives no
   * uid is there for as long as the page's documents hold it, and gone once the page went on.
   */
  const focusedIn = (tab: number | undefined): Element | undefined => {
    const element = focused === undefined ? undefined : elementOf(focused, tab);
    return element?.unlisted && focused !== undefined && !holds(openAt(tab), focused, true)
      ? undefined
      : element;
  };
  const originOf = (page: Page): string => `${page.protocol ?? "https:"}//${page.host}`;
  /**
   * A page's address as the browser says it, its host read once by whoever asks, with the pages
   * around it where it is a frame.
   */
  const locationOf = (page: Page, host: string, around: readonly Page[] = []): Json => ({
    host,
    href: `${page.protocol ?? "https:"}//${host}/`,
    protocol: page.protocol ?? "https:",
    ...(page.above === null ? {} : { ancestorOrigins: page.above ?? around.map(originOf) }),
  });
  /** What a script reads of whether an element shows and how much it takes, as the browser says it. */
  const shape = (element: Element | undefined): Json => ({
    maxLength: element?.most ?? -1,
    getBoundingClientRect: () => ({ width: 320, height: element?.hidden === "flat" ? 0 : 40 }),
    closest: (selector: string) =>
      selector === '[aria-hidden="true"]' && element?.hidden === "marked" ? {} : null,
  });
  /** How much of what is typed a browser keeps in an element: a field of a number keeps no bound. */
  const boundOf = (element: Element): number | undefined =>
    element.kind === "number" ? undefined : element.most;
  /** What a selector finds is the same object each time it is found: a script compares them. */
  const found = new Map<string, Json>();
  const framed = new WeakMap<Page, Json>();
  const fieldOf = (uid: string): Json => {
    const known = found.get(uid);
    if (known !== undefined) {
      return known;
    }
    const of = (): Element | undefined => elements.get(uid);
    const field: Json = {
      ...shape(of()),
      get tagName() {
        return of()?.tag ?? (of()?.value === undefined ? "DIV" : "INPUT");
      },
      get type() {
        return of()?.kind ?? (of()?.password ? "password" : "text");
      },
      get disabled() {
        return of()?.disabled === true;
      },
      get readOnly() {
        return of()?.readOnly === true;
      },
      get value() {
        return of()?.value;
      },
      // A value a script sets tells the page of no key; an emptied field waits for the keys.
      set value(set: unknown) {
        const element = of();
        if (element !== undefined) {
          element.value = String(set);
          element.how = element.value.length > 0 ? "script" : undefined;
        }
      },
      focus: () => {
        if (of() !== undefined && of()?.blurs !== true) {
          focused = uid;
        }
      },
    };
    found.set(uid, field);
    return field;
  };
  const frameOf = (inner: Page, around: readonly Page[], tab: number | undefined): Json => {
    const known = framed.get(inner);
    if (known !== undefined) {
      return known;
    }
    const frame: Json = {
      tagName: "IFRAME",
      get contentDocument() {
        return documentOf(inner, inner.host, tab, around);
      },
    };
    framed.set(inner, frame);
    return frame;
  };
  /**
   * A page's document as a script reads it, made when a script reads it: its fields, a
   * password's among them, the words it shows, and a frame for each other host an element of
   * its tab is at, whose document a page of another host does not read; and what a selector
   * finds in it, where the page says what its selectors find. `around`: the pages around a
   * frame's document, the nearest first.
   */
  const documentOf = (
    page: Page,
    host: string,
    tab: number | undefined,
    around: readonly Page[] = [],
  ): Json => {
    const inTab = (): Element[] =>
      [...elements.values()].filter((element) => tab === undefined || (element.tab ?? 1) === tab);
    const own = (): Element[] => inTab().filter((element) => element.page.host === host);
    const box = (): Json => ({ width: 320, height: 40 });
    /** Every element of it, as the script that reads what a page shows walks them. */
    const everything = (): Json[] => [
      ...own()
        .filter((element) => element.value !== undefined)
        .map((element) => ({
          tagName: "INPUT",
          type: element.password ? "password" : "text",
          value: element.value,
          checkVisibility: () => true,
          getBoundingClientRect: box,
        })),
      ...[
        ...new Set(
          inTab()
            .map((element) => element.page.host)
            .filter((other) => other !== host),
        ),
      ].map((other) => ({
        tagName: "IFRAME",
        src: `https://${other}/`,
        contentDocument: null,
        checkVisibility: () => true,
        getBoundingClientRect: box,
      })),
    ];
    /** What a selector finds in it: the frames and the fields the page says it finds. */
    const named = (selector: string): Json[] => {
      made.sought.push(selector);
      if (selector.includes("!!")) {
        throw new SyntaxError(`'${selector}' is not a valid selector`);
      }
      return [
        ...(page.frames?.[selector] ?? []).map((inner) => {
          if (inner === null) {
            return { tagName: "IFRAME", contentDocument: null };
          }
          return inner === "div" ? { tagName: "DIV" } : frameOf(inner, [page, ...around], tab);
        }),
        ...(page.fields?.[selector] ?? [])
          .filter((uid) => elementOf(uid, tab) !== undefined)
          .map(fieldOf),
      ];
    };
    return {
      get body() {
        return {
          innerText: [
            page.text ?? "",
            ...own().map((element) => element.seen ?? element.words ?? ""),
          ]
            .filter((words) => words.length > 0)
            .join("\n"),
        };
      },
      get defaultView() {
        return { location: locationOf(page, host, around) };
      },
      get activeElement() {
        if (focused === undefined || focusedIn(tab) === undefined) {
          return null;
        }
        if (holds(page, focused, false)) {
          return fieldOf(focused);
        }
        const within = framesIn(page).find((inner) => holds(inner, String(focused), true));
        return within === undefined ? null : frameOf(within, [page, ...around], tab);
      },
      querySelectorAll: (selector: string) => (selector === "*" ? everything() : named(selector)),
      querySelector: (selector: string) =>
        page.found?.[selector] === undefined ? null : { textContent: page.found[selector] },
    };
  };
  const run = (source: string, uid: string | undefined, tab: number | undefined): Json => {
    const element = uid === undefined ? undefined : elementOf(uid, tab);
    if (uid !== undefined && (element === undefined || element.unlisted)) {
      return text("This uid is coming from a stale snapshot. Call take_snapshot.", true);
    }
    const page = element?.page ?? openAt(tab);
    const el: Json | undefined =
      element === undefined
        ? undefined
        : element.value === undefined
          ? {
              textContent: element.words ?? "",
              ...(element.seen === undefined ? {} : { innerText: element.seen }),
            }
          : element.editable
            ? { textContent: element.value }
            : { value: element.value, textContent: "" };
    if (el !== undefined) {
      // The root an element is in says which of its elements holds the focus.
      el.getRootNode = () => ({ activeElement: focused === uid ? el : null });
      Object.assign(el, shape(element), { type: element?.kind ?? "text" });
    }
    // The script is the relay's own; it is run as a browser runs it, in a world that holds
    // the page's address, its document and nothing of this process.
    const host = page.host;
    const made: unknown = runInNewContext(`(${source})`, {
      location: locationOf(page, host),
      document: documentOf(page, host, element?.tab ?? tab),
      TextEncoder,
      URL,
      Array,
    });
    if (typeof made !== "function") {
      return text("not a function", true);
    }
    const answered = JSON.stringify(made(el));
    return text(
      `Script ran on page and returned:\n\`\`\`json\n${page.forge?.(answered) ?? answered}\n\`\`\``,
    );
  };
  const tools =
    options.tools ??
    (options.paged
      ? ["list_pages", "fill", "type_text", "evaluate_script", "take_snapshot", "everything"]
      : ["fill", "type_text", "evaluate_script", "take_snapshot", "everything"]);
  /** A page's id, as a program that names pages takes it on a tool that acts on one, written in its schema. */
  const pageIdOf = (name: string): Json =>
    options.paged && onAPage.has(name)
      ? { pageId: { type: "number", description: "Targets a specific page by ID." } }
      : {};
  const answer = (line: string): void => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof message !== "object" || message === null || Array.isArray(message)) {
      return;
    }
    const { id, method, params } = message as Json;
    if (id === undefined || typeof method !== "string") {
      return;
    }
    const say = (result: Json): void =>
      program.push(JSON.stringify({ jsonrpc: "2.0", id, result }));
    if (method === "tools/list") {
      say({
        tools: tools.map((name) => ({
          name,
          description: `the program's ${name}`,
          inputSchema: {
            type: "object",
            properties:
              name === "evaluate_script"
                ? {
                    ...pageIdOf(name),
                    function: { type: "string" },
                    args: {
                      type: "array",
                      items: options.objects
                        ? { type: "object", properties: { uid: { type: "string" } } }
                        : { type: "string" },
                    },
                    ...(options.objects ? {} : { waitForStableDom: { type: "boolean" } }),
                  }
                : pageIdOf(name),
            ...(options.paged && onAPage.has(name) ? { required: ["pageId"] } : {}),
          },
        })),
      });
      return;
    }
    if (method === "initialize" && options.programInstructions !== undefined) {
      say({ heard: method, instructions: options.programInstructions });
      return;
    }
    if (method !== "tools/call") {
      say({ heard: method });
      return;
    }
    const call = (params ?? {}) as { name?: string; arguments?: Json };
    const args = call.arguments ?? {};
    const nth = (called.get(String(call.name)) ?? 0) + 1;
    called.set(String(call.name), nth);
    made.before?.(String(call.name), nth);
    // A program that names pages takes no call of a tool that acts on one without its page, in
    // the words chrome-devtools-mcp 1.14 refuses one with, and finds an element in that page alone.
    let tab: number | undefined;
    if (options.paged && onAPage.has(String(call.name))) {
      if (typeof args.pageId !== "number") {
        say(
          text(
            `Input validation error: Invalid arguments for tool ${String(call.name)}: pageId: Invalid input: expected number, received ${args.pageId === undefined ? "undefined" : typeof args.pageId}`,
            true,
          ),
        );
        return;
      }
      if (!pages.some((open) => open.id === args.pageId)) {
        say(text(`No page found with ID ${String(args.pageId)}.`, true));
        return;
      }
      tab = args.pageId;
    }
    if (call.name === "list_pages") {
      say(
        text(
          [
            "## Pages",
            ...pages.map(
              (open) =>
                `${open.id}: A page (https://${open.page.host}/)${open.selected ? " [selected]" : ""}`,
            ),
          ].join("\n"),
        ),
      );
    } else if (call.name === "evaluate_script") {
      if (options.silent) {
        return;
      }
      const given = Array.isArray(args.args) ? args.args[0] : undefined;
      const uid =
        given === undefined
          ? undefined
          : options.objects
            ? String((given as Json).uid)
            : String(given);
      const ran = run(String(args.function), uid, tab);
      scripts += 1;
      if (options.late !== undefined && scripts > options.late.after) {
        setTimeout(() => say(ran), options.late.ms);
      } else {
        say(ran);
      }
    } else if (call.name === "fill") {
      const element = elementOf(String(args.uid), tab);
      if (element === undefined || element.value === undefined || element.unlisted) {
        say(text("No such element found in the snapshot.", true));
      } else {
        // As chrome-devtools-mcp fills, from 0.23 to 1.16: a value of under a hundred characters
        // is typed by keys into the field, emptied first, and a longer one is set by a script,
        // which tells the page of no key. Either way the field holds the focus afterwards.
        const value = String(args.value);
        element.value = value.length < 100 ? value.slice(0, boundOf(element)) : value;
        element.how = value.length < 100 ? "keys" : "script";
        focused = element.blurs ? undefined : String(args.uid);
        say(text("Successfully filled out the element"));
      }
    } else if (call.name === "type_text") {
      // Keys go to whatever holds the focus, and the program says back what it typed.
      const given = String(args.text);
      const typed = given.slice(0, options.keysStopAfter ?? given.length);
      const element = focusedIn(tab);
      if (element !== undefined && element.value !== undefined) {
        element.how ??= "keys";
      }
      if (element === undefined || element.value === undefined) {
        made.astray.push(typed);
      } else if (element.leaves !== undefined && typed.length >= element.leaves.after) {
        // The page moved the focus in the middle of the keys: the rest went where it went.
        const { after, to, gone } = element.leaves;
        element.value += typed.slice(0, after);
        if (gone && focused !== undefined) {
          elements.delete(focused);
        }
        focused = to;
        const other = elementOf(to, tab);
        if (other === undefined || other.value === undefined) {
          made.astray.push(typed.slice(after));
        } else {
          other.value += typed.slice(after);
        }
      } else {
        element.value = (element.value + typed).slice(0, boundOf(element));
      }
      const said =
        typed.length < given.length
          ? text(`Typing text "${given}" failed: the page closed.`, true)
          : text(`Typed text "${given}"`);
      if (options.keysLateMs === undefined) {
        say(said);
      } else if (Number.isFinite(options.keysLateMs)) {
        setTimeout(() => say(said), options.keysLateMs);
      }
    } else if (call.name === "take_snapshot") {
      say(
        text(
          [...elements]
            .filter(([, element]) => tab === undefined || (element.tab ?? 1) === tab)
            .filter(([, element]) => !element.unlisted)
            .map(([uid, element]) =>
              element.value === undefined
                ? `uid=${uid} StaticText "${element.words ?? ""}"`
                : `uid=${uid} textbox value="${element.password ? "••••" : element.value}"`,
            )
            .join("\n"),
        ),
      );
    } else if (call.name === "everything") {
      // Whatever a page holds, in every way a page, an address or a request's body writes it.
      say({
        content: [
          ...[...elements.values()].flatMap((element) =>
            writings(element.value ?? element.words ?? "").map((written) => ({
              type: "text",
              text: `body: ${written}`,
            })),
          ),
          { type: "image", mimeType: "image/png", data: "QUJDREVGR0g=" },
        ],
        [`key ${[...elements.values()][0]?.value ?? ""}`]: true,
      });
    } else {
      say(text(`called ${String(call.name)}`));
    }
  };

  const child: Child = {
    write: async (line) => {
      sent.push(line);
      answer(line);
    },
    end: () => {
      if (options.stays !== true) {
        program.close();
        exit({ code: 0, signal: null });
      }
    },
    lines: program.lines,
    errors: () => "",
    kill: (signal) => {
      made.killed.push(signal);
      program.close();
      exit({ code: null, signal });
    },
    exited,
  };
  const relayStore: RelayStore = {
    async read(name) {
      storeCalls.push(`read ${name}`);
      const kept = store.get(name);
      if (kept === undefined) {
        throw new RelayRefusal(`You keep no secret named ${name}.`);
      }
      return kept;
    },
    async look(name) {
      storeCalls.push(`look ${name}`);
      const kept = store.get(name);
      return kept === undefined ? undefined : { host: kept.host };
    },
    async keep(name, value, expiresOn) {
      storeCalls.push(`keep ${name}${expiresOn === undefined ? "" : ` until ${expiresOn}`}`);
      // A value set anew has the day it was set with, and none where none was said.
      store.set(name, {
        value,
        host: store.get(name)?.host ?? null,
        ...(expiresOn === undefined ? {} : { expiresOn }),
      });
    },
    async bind(name, host) {
      storeCalls.push(`bind ${name} ${host}`);
      const kept = store.get(name);
      if (kept === undefined) {
        throw new RelayRefusal(`You keep no secret named ${name}.`);
      }
      if (options.unboundMeanwhile) {
        return null;
      }
      // A first use's host is taken only where the secret has none yet.
      kept.host ??= options.racedTo ?? host;
      return kept.host;
    },
  };
  let nonces = 0;
  const made: Stage = {
    read,
    sent,
    elements,
    store,
    storeCalls,
    clock: 1_000_000_000_000,
    slept: [],
    killed: [],
    astray: [],
    sought: [],
    goes: (page) => {
      top = page;
    },
    async ask(message) {
      const id = message.id;
      const answered = new Promise<Json>((resolve) => {
        waiting.set(JSON.stringify(id), resolve);
      });
      product.push(JSON.stringify(message));
      return answered;
    },
    async call(name, args) {
      ids += 1;
      const whole = await made.ask({
        jsonrpc: "2.0",
        id: ids,
        method: "tools/call",
        params: { name, arguments: args },
      });
      const result = (whole.result ?? {}) as { content?: { text?: string }[]; isError?: boolean };
      return {
        text: (result.content ?? []).map((item) => item.text ?? "").join("\n"),
        isError: result.isError === true,
        whole,
      };
    },
    raw: (line) => product.push(line),
    says: (line) => program.push(line),
    end: async () => {
      product.close();
      return made.ended;
    },
    die: (code) => {
      program.close();
      exit({ code, signal: null });
    },
    ended: Promise.resolve(0),
  };
  const ended = relayBrowser({
    input: product.lines,
    output: (line) => {
      read.push(line);
      try {
        const message = JSON.parse(line) as Json;
        waiting.get(JSON.stringify(message.id))?.(message);
      } catch {
        // A line that does not read is held by `read` for the test to see.
      }
    },
    child,
    store: relayStore,
    now: () => made.clock,
    sleep: async (ms) => {
      made.slept.push(ms);
      made.clock += ms;
    },
    nonce: () => {
      nonces += 1;
      return `w${String(nonces).padStart(6, "0")}x`;
    },
    callMs: options.callMs,
    endMs: options.endMs,
    instructions: options.instructions,
    desk: options.desk,
  });
  made.ended = ended;
  return made;
}

/** Whether anything the product read holds a value, in any way of writing it. */
const leaked = (made: Stage, value: string): string[] =>
  made.read.filter((line) => writings(value).some((written) => line.includes(written)));
/** Whether the program was ever sent a value. */
const handed = (made: Stage, value: string): boolean =>
  made.sent.some((line) => writings(value).some((written) => line.includes(written)));

describe("the relay before an agent's browser", () => {
  it("passes what it does not know on as it came, both ways, and lists two tools beside the program's own", async () => {
    const made = stage();
    const hello = await made.ask({ jsonrpc: "2.0", id: "a", method: "initialize", params: {} });
    expect(hello).toEqual({ jsonrpc: "2.0", id: "a", result: { heard: "initialize" } });
    // A line of the program's is the line the product reads, to the character.
    expect(made.read[0]).toBe('{"jsonrpc":"2.0","id":"a","result":{"heard":"initialize"}}');
    made.raw('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    const listed = await made.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listed.result as { tools: { name: string }[] }).tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      "fill",
      "type_text",
      "evaluate_script",
      "take_snapshot",
      "everything",
      "fill_secret",
      "keep_secret",
    ]);
    expect(tools.slice(-2)).toEqual(JSON.parse(JSON.stringify(SECRET_TOOLS)));
    // A tool of the program's is the program's to answer, and what it says by itself goes on.
    expect((await made.call("take_snapshot", {})).text).toBe("");
    made.says('{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}');
    made.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    made.raw('{"jsonrpc":"2.0","id":"r1","result":{"roots":[]}}');
    expect(await made.end()).toBe(0);
    expect(made.read).toContain('{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}');
    expect(made.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(made.sent).toContain('{"jsonrpc":"2.0","id":"r1","result":{"roots":[]}}');
    expect(made.sent).toContain('{"jsonrpc":"2.0","method":"notifications/initialized"}');
  });

  it("answers the program for the working folders with the desk alone, where the product named none as it began (ADR-0296)", async () => {
    const desk = "file:///home/mira/desk";
    const made = stage({ desk });
    // A product that names no working folders, as Codex begins: what else it says of itself
    // goes on as it came, and the program is told that folders are named.
    const hello = await made.ask({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: { elicitation: {} },
        clientInfo: { name: "a-product", version: "1.0.0" },
      },
    });
    expect(hello).toEqual({ jsonrpc: "2.0", id: 0, result: { heard: "initialize" } });
    expect(made.sent).toHaveLength(1);
    expect(JSON.parse(made.sent[0] ?? "")).toEqual({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: { elicitation: {}, roots: {} },
        clientInfo: { name: "a-product", version: "1.0.0" },
      },
    });
    made.raw('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    // The program asks, as often as it likes: the relay answers with the desk and nothing
    // beside it, and the product, which never said it takes the question, is not asked.
    made.says('{"jsonrpc":"2.0","id":0,"method":"roots/list"}');
    made.says('{"jsonrpc":"2.0","id":"again","method":"roots/list","params":{}}');
    // A question that waits for no answer is none the relay answers: it goes on as it came.
    made.says('{"jsonrpc":"2.0","method":"roots/list"}');
    expect(await made.end()).toBe(0);
    expect(made.sent).toContain(
      `{"jsonrpc":"2.0","id":0,"result":{"roots":[{"uri":"${desk}","name":"desk"}]}}`,
    );
    expect(made.sent).toContain(
      `{"jsonrpc":"2.0","id":"again","result":{"roots":[{"uri":"${desk}","name":"desk"}]}}`,
    );
    expect(made.sent.filter((line) => line.includes('"roots":['))).toHaveLength(2);
    expect(made.read.filter((line) => line.includes("roots/list"))).toEqual([
      '{"jsonrpc":"2.0","method":"roots/list"}',
    ]);
  });

  it("leaves the working folders to a product that names its own, and to the product where the relay has no desk (ADR-0296)", async () => {
    // A product that names its own folders, as Claude Code does: its beginning goes on to the
    // character, the program's question reaches it, and its answer the program.
    const begun =
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"capabilities":{"roots":{"listChanged":true}}}}';
    const own = stage({ desk: "file:///home/mira/desk" });
    const answered = new Promise<void>((resolve) => {
      const seen = setInterval(() => {
        if (own.read.some((line) => line.includes('"heard":"initialize"'))) {
          clearInterval(seen);
          resolve();
        }
      }, 1);
    });
    own.raw(begun);
    await answered;
    expect(own.sent).toEqual([begun]);
    own.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    own.raw('{"jsonrpc":"2.0","id":"r1","result":{"roots":[{"uri":"file:///home/mira/else"}]}}');
    expect(await own.end()).toBe(0);
    expect(own.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(own.sent).toContain(
      '{"jsonrpc":"2.0","id":"r1","result":{"roots":[{"uri":"file:///home/mira/else"}]}}',
    );
    expect(own.sent.some((line) => line.includes("file:///home/mira/desk"))).toBe(false);

    // A relay started with no desk says nothing for the product, which named no folders.
    const bare = stage();
    await bare.ask({ jsonrpc: "2.0", id: 0, method: "initialize", params: { capabilities: {} } });
    expect(bare.sent).toEqual([
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"capabilities":{}}}',
    ]);
    bare.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(await bare.end()).toBe(0);
    expect(bare.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(bare.sent.some((line) => line.includes('"roots":['))).toBe(false);

    // A beginning that does not read as one is passed on as it came, and answered for no folder.
    const odd = stage({ desk: "file:///home/mira/desk" });
    await odd.ask({ jsonrpc: "2.0", id: 0, method: "initialize", params: ["capabilities"] });
    expect(odd.sent).toEqual([
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":["capabilities"]}',
    ]);
    odd.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(await odd.end()).toBe(0);
    expect(odd.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
  });

  it("adds its line to the server's instructions in what the program answers to the product's beginning, after the program's own (ADR-0288)", async () => {
    const line = "Files this browser downloads are saved in /Users/agent/desk/work/downloads.";
    const told = stage({ instructions: line });
    expect(await told.ask({ jsonrpc: "2.0", id: "a", method: "initialize", params: {} })).toEqual({
      jsonrpc: "2.0",
      id: "a",
      result: { heard: "initialize", instructions: line },
    });
    // Another request is passed on as it came.
    expect(await told.ask({ jsonrpc: "2.0", id: 1, method: "ping" })).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { heard: "ping" },
    });
    expect(await told.end()).toBe(0);
    // The program's own come first, kept as they are.
    const both = stage({ instructions: line, programInstructions: "Use list_pages first." });
    expect(
      (await both.ask({ jsonrpc: "2.0", id: 7, method: "initialize", params: {} })).result,
    ).toEqual({ heard: "initialize", instructions: `Use list_pages first.\n\n${line}` });
    expect(await both.end()).toBe(0);
    // With no line of its own, the program's answer goes on to the character.
    const plain = stage({ programInstructions: "Use list_pages first." });
    await plain.ask({ jsonrpc: "2.0", id: "a", method: "initialize", params: {} });
    expect(plain.read[0]).toBe(
      '{"jsonrpc":"2.0","id":"a","result":{"heard":"initialize","instructions":"Use list_pages first."}}',
    );
    expect(await plain.end()).toBe(0);
  });

  it("types a secret into a field, holds it to the page's host from then on, and has no answer say it", async () => {
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: VALUE, host: null });
    const typed = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(typed.isError).toBe(false);
    expect(typed.text).toBe(RELAY_DONE.typed("site.password", "accounts.example.com", true, false));
    expect(typed.text).toContain("belongs to accounts.example.com from now on");
    // It reached the field, by the program's own tool for typing, and belongs there now.
    expect(made.elements.get("1_4")?.value).toBe(VALUE);
    expect(made.store.get("site.password")?.host).toBe("accounts.example.com");
    expect(made.storeCalls).toEqual([
      "read site.password",
      "bind site.password accounts.example.com",
    ]);
    // Whatever the program answers afterwards, in whichever way a value is written, has it
    // taken out: a snapshot's field, a request's body, an address, a key of an object.
    const shot = await made.call("take_snapshot", {});
    expect(shot.text).toBe('uid=1_4 textbox value="[secret site.password]"');
    const all = await made.call("everything", {});
    expect(all.text.split("\n").filter((line) => line.length > 0)).toEqual(
      Array.from({ length: 7 }, () => "body: [secret site.password]"),
    );
    expect(JSON.stringify(all.whole)).toContain('"key [secret site.password]":true');
    // A picture's bytes are left as they are.
    expect(JSON.stringify(all.whole)).toContain('"data":"QUJDREVGR0g="');
    // The second time it is typed with nothing said of where it belongs, and no host said again.
    const again = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(again.text).toBe(
      RELAY_DONE.typed("site.password", "accounts.example.com", false, false),
    );
    expect(made.storeCalls.filter((call) => call.startsWith("bind"))).toHaveLength(1);
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
  });

  it("types a value of a hundred characters or more by keys too: its beginning by the program's fill, the rest by its keys once the field proved to hold the focus (ADR-0254)", async () => {
    const calls = (made: Stage): { name: string; arguments: Json }[] =>
      made.sent
        .map((line) => JSON.parse(line) as { method?: string; params: never })
        .filter((message) => message.method === "tools/call")
        .map((message) => message.params);
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "what was there" });
    made.store.set("site.token", { value: LONG, host: null });
    const typed = await made.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(typed.isError).toBe(false);
    expect(typed.text).toBe(RELAY_DONE.typed("site.token", "accounts.example.com", true, false));
    // The field holds the whole value, and every character of it came by a key: the program's
    // fill, which sets a hundred characters by a script, was never handed as many.
    expect(made.elements.get("1_4")).toMatchObject({ value: LONG, how: "keys" });
    expect(made.astray).toEqual([]);
    const own = calls(made);
    const filled = own.filter((call) => call.name === "fill");
    const keyed = own.filter((call) => call.name === "type_text");
    expect(filled).toHaveLength(1);
    expect(keyed).toHaveLength(1);
    const head = String(filled[0]?.arguments.value);
    const rest = String(keyed[0]?.arguments.text);
    expect(head.length).toBeLessThan(100);
    expect(head + rest).toBe(LONG);
    // Between the two, the field's page is asked whether it is still the host and the field
    // still holds the focus, which the keys follow; and after them, whether the field holds
    // as many characters as the value has, which is all the script reads of it.
    const names = own.map((call) => call.name);
    expect(names.slice(names.indexOf("fill"))).toEqual([
      "fill",
      "evaluate_script",
      "type_text",
      "evaluate_script",
    ]);
    expect(String(own[names.indexOf("fill") + 1]?.arguments.function)).toContain("activeElement");
    const after = String(own[names.indexOf("fill") + 3]?.arguments.function);
    expect(after).toContain(`el.value.length : -1`);
    expect(after).toContain(`held === ${LONG.length}`);
    expect(after.replaceAll("el.value.length", "").replaceAll("typeof el.value", "")).not.toContain(
      "el.value",
    );
    // The program says back what its keys typed, and neither the value nor a part of it is in
    // anything the product reads, the next snapshot among it.
    expect((await made.call("take_snapshot", {})).text).toBe(
      'uid=1_4 textbox value="[secret site.token]"',
    );
    made.elements.set("1_5", { page: { host: "accounts.example.com" }, value: head });
    made.elements.set("1_6", { page: { host: "accounts.example.com" }, value: rest });
    expect((await made.call("take_snapshot", {})).text.split("\n").slice(1)).toEqual([
      'uid=1_5 textbox value="[secret site.token]"',
      'uid=1_6 textbox value="[secret site.token]"',
    ]);
    await made.end();
    for (const part of [LONG, head, rest]) {
      expect(leaked(made, part)).toEqual([]);
    }

    // A value of ninety-nine characters is the program's fill alone, and one of a hundred is not.
    for (const [length, keys] of [
      [99, 0],
      [100, 1],
    ] as const) {
      const edge = stage();
      edge.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
      edge.store.set("site.token", { value: LONG.slice(0, length), host: null });
      expect((await edge.call("fill_secret", { uid: "1_4", name: "site.token" })).isError).toBe(
        false,
      );
      expect(edge.elements.get("1_4")).toMatchObject({ value: LONG.slice(0, length), how: "keys" });
      expect(calls(edge).filter((call) => call.name === "type_text")).toHaveLength(keys);
      await edge.end();
    }

    // No part ends in the middle of a character that takes two units.
    const paired = `${"a".repeat(49)}\u{1F511}${"b".repeat(70)}`;
    const pair = stage();
    pair.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    pair.store.set("site.token", { value: paired, host: null });
    await pair.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(pair.elements.get("1_4")?.value).toBe(paired);
    for (const call of calls(pair).filter((one) => ["fill", "type_text"].includes(one.name))) {
      expect(String(call.arguments.value ?? call.arguments.text).isWellFormed()).toBe(true);
    }
    await pair.end();

    // A program that names pages is told the page for its keys as for everything else.
    const two: Page = { host: "git.example" };
    const paged = stage({
      paged: true,
      pages: [
        { id: 1, page: { host: "accounts.example.com" }, selected: true },
        { id: 2, page: two },
      ],
    });
    paged.elements.set("2_7", { page: two, tab: 2, value: "" });
    paged.store.set("git.token", { value: LONG, host: null });
    const there = await paged.call("fill_secret", { uid: "2_7", name: "git.token", pageId: 2 });
    expect(there.isError).toBe(false);
    expect(paged.elements.get("2_7")).toMatchObject({ value: LONG, how: "keys" });
    for (const call of calls(paged)) {
      expect(call.arguments, call.name).toHaveProperty("pageId", 2);
    }
    await paged.end();

    // The program is given longer to answer the more its keys type, as it gives itself.
    const slow = stage({ callMs: 20, keysLateMs: 80 });
    slow.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    slow.store.set("site.token", { value: LONG, host: null });
    expect((await slow.call("fill_secret", { uid: "1_4", name: "site.token" })).isError).toBe(
      false,
    );
    expect(slow.elements.get("1_4")?.value).toBe(LONG);
    await slow.end();
  });

  it("types the rest of a long value nowhere once the field lost the focus, empties the field where the keys stopped, and says which (ADR-0254)", async () => {
    const programWasSent = (made: Stage, what: string): boolean =>
      made.sent.some((line) => line.includes(what));
    // A page that takes the focus off the field once it was typed into: the keys would go
    // wherever the focus went, so none is typed, and what the field took is taken out again.
    const moved = stage();
    moved.elements.set("1_4", {
      page: { host: "accounts.example.com" },
      value: "",
      blurs: true,
    });
    moved.store.set("site.token", { value: LONG, host: null });
    const refused = await moved.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(refused).toMatchObject({ isError: true, text: RELAY_WORDS.partTyped(true) });
    expect(RELAY_WORDS.partTyped(true)).toContain("fill again");
    expect(moved.elements.get("1_4")?.value).toBe("");
    expect(moved.astray).toEqual([]);
    expect(programWasSent(moved, '"name":"type_text"')).toBe(false);
    expect(programWasSent(moved, LONG.slice(60))).toBe(false);
    await moved.end();
    expect(leaked(moved, LONG)).toEqual([]);

    // Keys that stop in the middle: the program's words say what it was typing, and are not
    // said on; the field is emptied of the part it took.
    const stopped = stage({ keysStopAfter: 10 });
    stopped.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    stopped.store.set("site.token", { value: LONG, host: null });
    const half = await stopped.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(half).toMatchObject({ isError: true, text: RELAY_WORDS.partTyped(true) });
    expect(stopped.elements.get("1_4")?.value).toBe("");
    await stopped.end();
    for (const part of [LONG, LONG.slice(0, 50), LONG.slice(50), LONG.slice(50, 60)]) {
      expect(leaked(stopped, part)).toEqual([]);
    }

    // A program that does not answer for its keys is waited for once, not a second time for
    // the emptying, and the answer says that a part may stand in the field.
    const silent = stage({ callMs: 20, keysLateMs: Number.POSITIVE_INFINITY });
    silent.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    silent.store.set("site.token", { value: LONG.slice(0, 100), host: null });
    const waited = await silent.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(waited).toMatchObject({ isError: true, text: RELAY_WORDS.partTyped(false) });
    expect(RELAY_WORDS.partTyped(false)).toContain("may stand in the field");
    expect(silent.sent.filter((line) => line.includes('"name":"fill"'))).toHaveLength(1);
    await silent.end();
    expect(leaked(silent, LONG.slice(0, 100))).toEqual([]);

    // A program with no keys of its own is asked for nothing: the field is left as it was.
    const keyless = stage({ tools: ["fill", "evaluate_script", "take_snapshot"] });
    keyless.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "as it was" });
    keyless.store.set("site.token", { value: LONG, host: null });
    const none = await keyless.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(none).toMatchObject({ isError: true, text: RELAY_WORDS.noTools("type_text") });
    expect(keyless.elements.get("1_4")?.value).toBe("as it was");
    expect(programWasSent(keyless, LONG.slice(0, 20))).toBe(false);
    await keyless.end();

    // A value of several lines is no text for keys, to which the end of a line is the key that
    // sends a form: it goes whole by the program's fill, which sets it by a script.
    const lines = `${LONG.slice(0, 70)}\n${LONG.slice(70)}`;
    const several = stage();
    several.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    several.store.set("site.key", { value: lines, host: null });
    expect((await several.call("fill_secret", { uid: "1_4", name: "site.key" })).isError).toBe(
      false,
    );
    expect(several.elements.get("1_4")).toMatchObject({ value: lines, how: "script" });
    expect(programWasSent(several, '"name":"type_text"')).toBe(false);
    await several.end();
    expect(leaked(several, lines)).toEqual([]);
  });

  it("asks the field again once the rest was typed, and where the keys went elsewhere empties it, takes what went there out of what the product reads, and says so (ADR-0254)", async () => {
    const host = { host: "accounts.example.com" };
    // A page that moves the focus to another field while the rest is typed: the program's keys
    // answer that they typed, and the last of them went where the focus went.
    const moved = stage();
    moved.elements.set("1_4", { page: host, value: "", leaves: { after: 20, to: "1_9" } });
    moved.elements.set("1_9", { page: host, value: "" });
    moved.store.set("site.token", { value: LONG, host: null });
    const refused = await moved.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(refused).toMatchObject({ isError: true, text: RELAY_WORDS.partElsewhere(true) });
    expect(RELAY_WORDS.partElsewhere(true)).toContain("reload the page before you look at it");
    // The field is emptied of what it took. What the other field took is the page's to hold,
    // and the relay knows it by how much the field held: it is in nothing the product reads.
    const strayed = LONG.slice(70);
    expect(moved.elements.get("1_4")?.value).toBe("");
    expect(moved.elements.get("1_9")?.value).toBe(strayed);
    expect((await moved.call("take_snapshot", {})).text.split("\n")).toEqual([
      'uid=1_4 textbox value=""',
      'uid=1_9 textbox value="[secret site.token]"',
    ]);
    await moved.call("everything", {});
    // The question after the keys hands back how much the field holds, and never what.
    const asked = moved.sent
      .map((line) => JSON.parse(line) as { method?: string; params: { name: string } })
      .filter((message) => message.method === "tools/call")
      .map((message) => message.params.name);
    expect(asked.slice(asked.indexOf("fill"), asked.indexOf("take_snapshot"))).toEqual([
      "fill",
      "evaluate_script",
      "type_text",
      "evaluate_script",
      "fill",
    ]);
    await moved.end();
    for (const part of [LONG, LONG.slice(0, 50), LONG.slice(50), strayed]) {
      expect(leaked(moved, part)).toEqual([]);
    }

    // A field that gives the focus up once it holds the whole value holds the whole value:
    // what proves it is how much the field holds, not where the focus is afterwards.
    const done = stage();
    done.elements.set("1_4", { page: host, value: "", leaves: { after: 100, to: "1_9" } });
    done.elements.set("1_9", { page: host, value: "" });
    done.store.set("site.token", { value: LONG, host: null });
    const typed = await done.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(typed).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.token", "accounts.example.com", true, false),
    });
    expect(done.elements.get("1_4")?.value).toBe(LONG);
    expect(done.elements.get("1_9")?.value).toBe("");
    await done.end();

    // An element a page made editable has no value a script reads: it is asked, as before the
    // keys, whether it still holds the focus. One that held it took the whole; one that lost
    // it is emptied, and the answer says that a part may stand elsewhere.
    const editable = stage();
    editable.elements.set("1_4", { page: host, value: "", editable: true });
    editable.store.set("site.token", { value: LONG, host: null });
    expect((await editable.call("fill_secret", { uid: "1_4", name: "site.token" })).isError).toBe(
      false,
    );
    expect(editable.elements.get("1_4")?.value).toBe(LONG);
    await editable.end();
    const left = stage();
    left.elements.set("1_4", {
      page: host,
      value: "",
      editable: true,
      leaves: { after: 20, to: "1_9" },
    });
    left.elements.set("1_9", { page: host, words: "" });
    left.store.set("site.token", { value: LONG, host: null });
    expect(await left.call("fill_secret", { uid: "1_4", name: "site.token" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(true),
    });
    expect(left.elements.get("1_4")?.value).toBe("");
    expect(left.astray).toEqual([strayed]);
    await left.end();
    expect(leaked(left, LONG)).toEqual([]);

    // A page that went on while the rest was typed answers nothing for the field: the field
    // is not there to empty either, and the answer says that a part may stand on the page.
    const gone = stage();
    gone.elements.set("1_4", {
      page: host,
      value: "",
      leaves: { after: 20, to: "1_9", gone: true },
    });
    gone.store.set("site.token", { value: LONG, host: null });
    expect(await gone.call("fill_secret", { uid: "1_4", name: "site.token" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(false),
    });
    expect(gone.elements.has("1_4")).toBe(false);
    expect(RELAY_WORDS.partElsewhere(false)).toContain("leave the page or reload it");
    await gone.end();
    expect(leaked(gone, LONG)).toEqual([]);
  });

  it("types at no other host than the secret's own, and sends the value to no page there", async () => {
    const made = stage({ top: { host: "accounts.example.com.evil.example" } });
    made.elements.set("1_4", { page: { host: "accounts.example.com.evil.example" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      RELAY_WORDS.elsewhere(
        "site.password",
        "accounts.example.com",
        "accounts.example.com.evil.example",
      ),
    );
    // The sentence says where it belongs, that the move is the service's own to say at the host
    // it belongs to, and the one line that says another host.
    expect(refused.text).toContain(
      "open accounts.example.com by its address in a page of its own, and only where it sends you on to accounts.example.com.evil.example",
    );
    expect(refused.text).toContain(
      "console secret site.password --host accounts.example.com.evil.example",
    );
    expect(made.elements.get("1_4")?.value).toBe("");
    expect(handed(made, PLAIN)).toBe(false);
    expect(made.store.get("site.password")?.host).toBe("accounts.example.com");
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("types nothing, and keeps nothing over a secret, where another session used it first at another host the moment before", async () => {
    const made = stage({ racedTo: "elsewhere.example" });
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.elements.set("4_2", { page: { host: "accounts.example.com" }, words: VALUE });
    made.store.set("site.password", { value: PLAIN, host: null });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused).toMatchObject({
      isError: true,
      text: RELAY_WORDS.elsewhere("site.password", "elsewhere.example", "accounts.example.com"),
    });
    expect(made.elements.get("1_4")?.value).toBe("");
    expect(handed(made, PLAIN)).toBe(false);
    // A secret kept with no host yet is said to be this page's before its value is put.
    const before = ["kept", "before", "value"].join("-");
    made.store.set("site.token", { value: before, host: null });
    const notKept = await made.call("keep_secret", { uid: "4_2", name: "site.token" });
    expect(notKept.text).toBe(
      RELAY_WORDS.keptElsewhere("site.token", "elsewhere.example", "accounts.example.com"),
    );
    expect(made.store.get("site.token")?.value).toBe(before);
    // A new one is there before it can be said to be anybody's: what was kept is said.
    const fresh = await made.call("keep_secret", { uid: "4_2", name: "new.token" });
    expect(fresh).toMatchObject({
      isError: true,
      text: RELAY_WORDS.keptMeanwhile("new.token", "elsewhere.example", "accounts.example.com"),
    });
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
    expect(leaked(made, VALUE)).toEqual([]);
  });

  it("is not told a host by a page made to be taken for another: such a page has no word to answer with", async () => {
    // The page rewrites whatever its scripts hand back, as one that put its own function in
    // the place of the browser's would: it says the host the secret belongs to.
    const forged: Page = {
      host: "evil.example",
      forge: (answered) => answered.replaceAll("evil.example", "accounts.example.com"),
    };
    const made = stage({ top: forged });
    made.elements.set("1_4", { page: forged, value: "" });
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(RELAY_WORDS.notAnswered("accounts.example.com"));
    // Nothing was read from the store for it, and nothing typed.
    expect(made.storeCalls).toEqual([]);
    expect(handed(made, PLAIN)).toBe(false);
    // The word a page proves itself with is new for every question, and was never in what
    // that page handed back.
    const proofs = made.sent
      .map(
        (line) =>
          /!== \\"accounts\.example\.com\\"\) \{ return \\"\\"; \}.*const around = \\"(w\d{6}x):\\" \+ Array\.from/.exec(
            line,
          )?.[1],
      )
      .filter((proof) => proof !== undefined);
    expect(proofs).toHaveLength(1);
    // A first use is held to the same question: a page that says another host than its own
    // is given no secret to keep for that host either.
    made.store.set("fresh.password", { value: PLAIN, host: null });
    expect((await made.call("fill_secret", { uid: "1_4", name: "fresh.password" })).isError).toBe(
      true,
    );
    expect(made.store.get("fresh.password")?.host).toBeNull();
    expect(handed(made, PLAIN)).toBe(false);
    await made.end();
  });

  it("types into a frame only within pages of its own host, or of a domain its host is under, by https", async () => {
    const made = stage({ top: { host: "shop.example" } });
    made.store.set("pay.password", { value: PLAIN, host: "pay.example" });
    made.store.set("fresh.password", { value: VALUE, host: null });
    // A page of another site around the frame could take the keys while they are typed:
    // neither the frame's own secret nor one used for the first time goes in, and no host is
    // said for it.
    const framed = RELAY_WORDS.framed("pay.example", "https://shop.example");
    made.elements.set("2_1", {
      page: { host: "pay.example", above: ["https://shop.example"] },
      value: "",
      password: true,
    });
    for (const name of ["pay.password", "fresh.password"]) {
      expect(await made.call("fill_secret", { uid: "2_1", name }), name).toMatchObject({
        isError: true,
        text: framed,
      });
    }
    expect(made.elements.get("2_1")?.value).toBe("");
    expect(made.store.get("fresh.password")?.host).toBeNull();
    expect(made.storeCalls).toEqual([]);
    expect(handed(made, PLAIN)).toBe(false);
    expect(handed(made, VALUE)).toBe(false);
    // The refusal says what to do: the frame's own address, and a person where it works only so.
    expect(framed).toContain("Open the frame's own address, the src of its iframe");
    expect(framed).toContain("ask your manager to do that step themselves");
    // Opened as a page of its own, the frame is typed into.
    made.elements.set("3_1", { page: { host: "pay.example" }, value: "" });
    expect((await made.call("fill_secret", { uid: "3_1", name: "pay.password" })).isError).toBe(
      false,
    );
    expect(made.elements.get("3_1")?.value).toBe(PLAIN);

    // Within pages of its own host, or of a domain its host is under, whose holder holds the
    // frame's host's name already, by https or on this machine, it is typed into.
    const allowed: readonly (readonly [string, readonly string[]])[] = [
      ["pay.example", ["https://pay.example"]],
      ["login.pay.example", ["https://pay.example"]],
      ["login.pay.example", ["https://login.pay.example", "https://pay.example"]],
      ["login.pay.example:8443", ["https://pay.example:8443"]],
      ["localhost:8080", ["http://localhost:8080"]],
    ];
    for (const [index, [frame, above]] of allowed.entries()) {
      const uid = `5_${index}`;
      made.elements.set(uid, { page: { host: frame, above }, value: "" });
      made.store.set(`allowed.${index}`, { value: PLAIN, host: frame });
      const typed = await made.call("fill_secret", { uid, name: `allowed.${index}` });
      expect(typed.isError, `${frame} within ${above.join(" ")}`).toBe(false);
      expect(made.elements.get(uid)?.value).toBe(PLAIN);
    }
    // Anything else is refused, naming the nearest page that may not be around it.
    const refused: readonly (readonly [string, readonly string[], string])[] = [
      // beside it, which may be of the same site, or two parties' under one public suffix
      ["login.pay.example", ["https://www.pay.example"], "https://www.pay.example"],
      [
        "victim.pages.example",
        ["https://attacker.pages.example"],
        "https://attacker.pages.example",
      ],
      // under it, which may be given to anybody
      ["pay.example", ["https://shop.pay.example"], "https://shop.pay.example"],
      // a name that ends as its domain does, not at a dot
      ["login.pay.example", ["https://ay.example"], "https://ay.example"],
      // another site nearer, or at the top
      [
        "login.pay.example",
        ["https://evil.example", "https://pay.example"],
        "https://evil.example",
      ],
      [
        "login.pay.example",
        ["https://pay.example", "https://evil.example"],
        "https://evil.example",
      ],
      // another port, or an address in numbers, which has no domain above it
      ["login.pay.example:8443", ["https://pay.example"], "https://pay.example"],
      ["localhost:8080", ["http://localhost:3000"], "http://localhost:3000"],
      ["10.0.0.5", ["https://0.0.5"], "https://0.0.5"],
      // by plain http, or with no origin to name
      ["pay.example", ["http://pay.example"], "http://pay.example"],
      ["pay.example", ["null"], "null"],
    ];
    for (const [index, [frame, above, named]] of refused.entries()) {
      const uid = `6_${index}`;
      made.elements.set(uid, { page: { host: frame, above }, value: "" });
      made.store.set(`refused.${index}`, { value: VALUE, host: frame });
      expect(
        await made.call("fill_secret", { uid, name: `refused.${index}` }),
        `${frame} within ${above.join(" ")}`,
      ).toMatchObject({ isError: true, text: RELAY_WORDS.framed(frame, named) });
      expect(made.elements.get(uid)?.value).toBe("");
    }
    expect(handed(made, VALUE)).toBe(false);
    // A browser that keeps no such list proves nothing.
    made.elements.set("7_1", { page: { host: "pay.example", above: null }, value: "" });
    expect(await made.call("fill_secret", { uid: "7_1", name: "pay.password" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.notAnswered("pay.example"),
    });
    expect(made.elements.get("7_1")?.value).toBe("");

    // Reading a value types nothing, and a page around a frame cannot read into it: what a
    // frame shows is kept, and belongs to the frame's host.
    made.elements.set("8_1", {
      page: { host: "pay.example", above: ["https://shop.example"] },
      words: VALUE,
    });
    expect((await made.call("keep_secret", { uid: "8_1", name: "pay.token" })).text).toBe(
      RELAY_DONE.kept("pay.token", VALUE.length, "pay.example", false),
    );
    expect(made.store.get("pay.token")).toEqual({ value: VALUE, host: "pay.example" });
    // A secret used for the first time on the page of an identity service the sign-in moved
    // to belongs to that service, wherever the sign-in began.
    made.elements.set("9_1", { page: { host: "login.identity.example:8443" }, value: "" });
    made.store.set("identity.password", { value: VALUE, host: null });
    const first = await made.call("fill_secret", { uid: "9_1", name: "identity.password" });
    expect(first.isError).toBe(false);
    expect(made.store.get("identity.password")?.host).toBe("login.identity.example:8443");
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  /** The tools of the program a call of the relay's own was for, in their order. */
  const programCalls = (made: Stage): { name: string; arguments: Json }[] =>
    made.sent
      .map((line) => JSON.parse(line) as { method?: string; params: never })
      .filter((message) => message.method === "tools/call")
      .map((message) => message.params);
  /** A sign-in whose fields are in a frame of the page's own host that a snapshot does not open. */
  const widgetIn = (
    made: Stage,
    top: Page,
    field: Partial<Element> = {},
  ): { readonly widget: Page } => {
    const widget: Page = { host: top.host, fields: { "#password": ["w_1"] } };
    top.frames = { "iframe#widget": [widget] };
    made.elements.set("w_1", { page: widget, value: "", password: true, unlisted: true, ...field });
    return { widget };
  };
  const inWidget = { frame: "iframe#widget", selector: "#password" } as const;

  it("types a secret into a field a snapshot gives no uid, in a frame of the page's own host, named by selectors and typed by keys alone (ADR-0306)", async () => {
    const top: Page = { host: "accounts.example.com" };
    const made = stage({ top });
    widgetIn(made, top, { value: "what was there" });
    made.store.set("site.password", { value: PLAIN, host: null });
    // The snapshot gives the field no uid, and the program finds none to fill.
    expect((await made.call("take_snapshot", {})).text).toBe("");
    const typed = await made.call("fill_secret", { ...inWidget, name: "site.password" });
    expect(typed).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.password", "accounts.example.com", true, false),
    });
    // The field holds the value, every character of it by a key, and the secret belongs to
    // the page's host, which the page proved of itself before its frame was read.
    expect(made.elements.get("w_1")).toMatchObject({ value: PLAIN, how: "keys" });
    expect(made.astray).toEqual([]);
    expect(made.store.get("site.password")?.host).toBe("accounts.example.com");
    expect(made.storeCalls).toEqual([
      "read site.password",
      "bind site.password accounts.example.com",
    ]);
    // The page is asked what it is and whether it is; the field is found, and the pages
    // around it read, before the store is; a script gives it the focus and empties it; the
    // keys type; and the field is asked how much it holds. The program's fill, which takes a
    // uid alone, is never called, and the value is in the keys and in nothing else.
    const own = programCalls(made).filter((call) => call.name !== "take_snapshot");
    expect(own.map((call) => call.name)).toEqual([
      "evaluate_script",
      "evaluate_script",
      "evaluate_script",
      "evaluate_script",
      "type_text",
      "evaluate_script",
    ]);
    expect(own[4]?.arguments).toEqual({ text: PLAIN });
    expect(made.sent.filter((line) => line.includes(PLAIN))).toHaveLength(1);
    for (const call of own.filter((one) => one.name === "evaluate_script")) {
      // Each is run in the page's own document, handed no element.
      expect(call.arguments).not.toHaveProperty("args");
    }
    const scripts = own.map((call) => String(call.arguments.function ?? ""));
    expect(scripts[2]).toContain("ancestorOrigins");
    expect(scripts[3]).toContain("el.focus()");
    expect(scripts[3]).toContain("document.activeElement !== frame");
    // Every script that reads into the frame first holds the page to its host and to https,
    // and the frame to the page's.
    for (const source of [scripts[2], scripts[3], scripts[5]]) {
      expect(source).toContain(
        'if (location.host !== "accounts.example.com" || (location.protocol !== "https:" && location.protocol !== "https:")) { return ""; }',
      );
      expect(source).toContain(
        "within.location.host !== location.host || within.location.protocol !== location.protocol",
      );
    }
    // What is read of the field after the keys is how much it holds, never what.
    expect(
      String(scripts[5]).replaceAll("el.value.length", "").replaceAll("typeof el.value", ""),
    ).not.toContain("el.value");
    // What the page shows of it afterwards reaches the product with the value taken out.
    const all = await made.call("everything", {});
    expect(all.text).toContain("body: [secret site.password]");
    // The second time it is typed with no host said again.
    const again = await made.call("fill_secret", { ...inWidget, name: "site.password" });
    expect(again.text).toBe(
      RELAY_DONE.typed("site.password", "accounts.example.com", false, false),
    );
    expect(made.elements.get("w_1")?.value).toBe(PLAIN);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);

    // A field of the page's own document that a snapshot gives no uid is named by its
    // selector alone, and a text area is a field too.
    const flat: Page = { host: "accounts.example.com", fields: { "textarea.token": ["t_1"] } };
    const plain = stage({ top: flat });
    plain.elements.set("t_1", { page: flat, value: "", unlisted: true, tag: "TEXTAREA" });
    plain.store.set("site.token", { value: VALUE, host: "accounts.example.com" });
    expect(
      await plain.call("fill_secret", { selector: "textarea.token", name: "site.token" }),
    ).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.token", "accounts.example.com", false, false),
    });
    expect(plain.elements.get("t_1")).toMatchObject({ value: VALUE, how: "keys" });
    await plain.end();
    expect(leaked(plain, VALUE)).toEqual([]);

    // On this machine a page by http is typed into, and its frame as the page.
    const local: Page = { host: "localhost:8080", protocol: "http:" };
    const here = stage({ top: local });
    const { widget } = widgetIn(here, local);
    Object.assign(widget, { protocol: "http:" });
    here.store.set("dev.password", { value: PLAIN, host: null });
    expect((await here.call("fill_secret", { ...inWidget, name: "dev.password" })).isError).toBe(
      false,
    );
    expect(here.elements.get("w_1")?.value).toBe(PLAIN);
    await here.end();

    // A program that names pages is told the page in every call, the keys among them.
    const two: Page = { host: "git.example" };
    const paged = stage({
      paged: true,
      pages: [
        { id: 1, page: { host: "accounts.example.com" }, selected: true },
        { id: 2, page: two },
      ],
    });
    const framed: Page = { host: "git.example", fields: { "#password": ["g_1"] } };
    two.frames = { "iframe#widget": [framed] };
    paged.elements.set("g_1", { page: framed, tab: 2, value: "", unlisted: true });
    paged.store.set("git.password", { value: PLAIN, host: null });
    expect(await paged.call("fill_secret", { ...inWidget, name: "git.password" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.whichPage("fill_secret"),
    });
    const there = await paged.call("fill_secret", {
      ...inWidget,
      name: "git.password",
      pageId: 2,
    });
    expect(there.isError).toBe(false);
    expect(paged.elements.get("g_1")?.value).toBe(PLAIN);
    for (const call of programCalls(paged).filter((one) => one.name !== "list_pages")) {
      expect(call.arguments, call.name).toHaveProperty("pageId", 2);
    }
    await paged.end();

    // A one-time code a page takes in boxes of a digit each is typed into the first box, as
    // with a uid: the keys go where the page moves the focus, and a value this short is not
    // asked how much of it the field holds.
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    const read = oneTimeKeyOf(key);
    if (read === undefined) {
      throw new Error("the key did not read");
    }
    const boxes: Page = { host: "accounts.example.com" };
    const coded = stage({ top: boxes });
    widgetIn(coded, boxes, { password: false, leaves: { after: 1, to: "w_2" } });
    coded.elements.set("w_2", { page: boxes, value: "", unlisted: true });
    coded.store.set("site.otp", { value: key, host: "accounts.example.com" });
    coded.clock = 1_700_000_000_000 - (1_700_000_000_000 % 30_000) + 5_000;
    const code = await coded.call("fill_secret", { ...inWidget, name: "site.otp", code: true });
    expect(code).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.otp", "accounts.example.com", false, true),
    });
    const digits = oneTimeCode(read, coded.clock).code;
    expect(coded.elements.get("w_1")?.value).toBe(digits.slice(0, 1));
    expect(coded.elements.get("w_2")?.value).toBe(digits.slice(1));
    await coded.end();
    expect(leaked(coded, key)).toEqual([]);
    expect(leaked(coded, digits)).toEqual([]);
  });

  it("holds a field named by selectors to the rule of one with a uid, and reads into no frame but the proven page's own (ADR-0306)", async () => {
    /** A stage whose page has the sign-in's frame, the secret kept for `belongs`, and what the tool answers. */
    const tried = async (
      top: Page,
      belongs: string | null,
      shape: (top: Page, widget: Page) => void = () => undefined,
      args: Json = inWidget,
    ): Promise<{ made: Stage; text: string; isError: boolean }> => {
      const made = stage({ top });
      const { widget } = widgetIn(made, top);
      shape(top, widget);
      made.store.set("site.password", { value: PLAIN, host: belongs });
      const answered = await made.call("fill_secret", { ...args, name: "site.password" });
      await made.end();
      return { made, text: answered.text, isError: answered.isError };
    };
    /** Nothing was read from the store, said to the console or typed, and the field is as it was. */
    const untouched = (made: Stage, why: string): void => {
      expect(made.storeCalls, why).toEqual([]);
      expect(handed(made, PLAIN), why).toBe(false);
      expect(made.elements.get("w_1")?.value, why).toBe("");
      expect(made.astray, why).toEqual([]);
      expect(leaked(made, PLAIN), why).toEqual([]);
    };
    const host = "accounts.example.com";
    const refusals: readonly (readonly [
      string,
      Page,
      string | null,
      string,
      ((top: Page, widget: Page) => void)?,
      Json?,
    ])[] = [
      // By plain http off this machine what is typed crosses the network as it is.
      ["an http page", { host, protocol: "http:" }, host, RELAY_WORDS.plain(host)],
      // A page with no host, a file or an empty one.
      ["a page with no host", { host: "" }, null, RELAY_WORDS.noHost],
      // A frame of another site: the page's scripts do not read into it.
      [
        "a frame of another site",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (top) => {
          top.frames = { "iframe#widget": [null] };
        },
      ],
      // The same around the secret's own service: a shop's page reads nothing of the frame of
      // the service that takes its payments, and is told no host but its own.
      [
        "the service's frame within another site's page",
        { host: "shop.example" },
        host,
        RELAY_WORDS.frameOther("shop.example"),
        (top) => {
          top.frames = { "iframe#widget": [null] };
        },
      ],
      // A frame nested in a frame of another site is in no document the page reads: the
      // selector finds it nowhere, and the frame around it is another site's.
      [
        "a frame nested in a frame of another site, named itself",
        { host },
        host,
        RELAY_WORDS.frameNotOne(false),
        (top) => {
          top.frames = { "iframe#ad": [null] };
        },
      ],
      [
        "a frame nested in a frame of another site, named by the frame around it",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (top) => {
          top.frames = { "iframe#ad": [null] };
        },
        { frame: "iframe#ad", selector: "#password" },
      ],
      // A frame that says another host than the page's, or how it came otherwise, as one a
      // page writes itself, which has no address, does: no secret belongs there.
      [
        "a frame with no address of its own",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (_top, widget) => {
          Object.assign(widget, { host: "" });
        },
      ],
      [
        "a frame that came by plain http",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (_top, widget) => {
          Object.assign(widget, { protocol: "http:" });
        },
      ],
      // The pages around the field's frame, as the browser lists them to the frame, are held
      // to the rule of a frame a uid names: a stranger among them, or no list, refuses.
      [
        "a page of another site in the frame's list of the pages around it",
        { host },
        host,
        RELAY_WORDS.framed(host, "https://evil.example"),
        (_top, widget) => {
          Object.assign(widget, { above: ["https://evil.example", `https://${host}`] });
        },
      ],
      [
        "a frame with no list of the pages around it",
        { host },
        host,
        RELAY_WORDS.notAnswered(host),
        (_top, widget) => {
          Object.assign(widget, { above: null });
        },
      ],
      // What the selectors find.
      [
        "a frame's selector that finds nothing",
        { host },
        host,
        RELAY_WORDS.frameNotOne(false),
        undefined,
        { frame: "iframe#none", selector: "#password" },
      ],
      [
        "a frame's selector that finds two",
        { host },
        host,
        RELAY_WORDS.frameNotOne(true),
        (top, widget) => {
          top.frames = { iframe: [widget, { host }] };
        },
        { frame: "iframe", selector: "#password" },
      ],
      [
        "a frame's selector that finds what is no frame",
        { host },
        host,
        RELAY_WORDS.frameNotOne(false),
        (top) => {
          top.frames = { "div#widget": ["div"] };
        },
        { frame: "div#widget", selector: "#password" },
      ],
      [
        "a selector that finds nothing in the frame",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(false, true),
        undefined,
        { frame: "iframe#widget", selector: "#none" },
      ],
      [
        "a selector that finds two fields",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(true, true),
        (_top, widget) => {
          widget.fields = { input: ["w_1", "w_1"] };
        },
        { frame: "iframe#widget", selector: "input" },
      ],
      [
        "a selector that finds nothing in the page's own document, where the field is in the frame",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(false, false),
        undefined,
        { selector: "#password" },
      ],
      [
        "what is no selector",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(false, true),
        undefined,
        { frame: "iframe#widget", selector: "#password!!" },
      ],
    ];
    for (const [why, top, belongs, words, shape, args] of refusals) {
      const { made, text, isError } = await tried(top, belongs, shape, args);
      expect(text, why).toBe(words);
      expect(isError, why).toBe(true);
      untouched(made, why);
      // A secret used for the first time is held to no host by a call that refused.
      const fresh = await tried(top, null, shape, args);
      expect(fresh.isError, why).toBe(true);
      expect(fresh.made.store.get("site.password")?.host, why).toBeNull();
      untouched(fresh.made, why);
    }
    // Each says what to do next.
    expect(RELAY_WORDS.frameOther(host)).toContain("name the field by its uid there");
    expect(RELAY_WORDS.frameOther(host)).toContain("ask your manager");
    expect(RELAY_WORDS.frameNotOne(false)).toContain("evaluate_script reads which the page has");
    expect(RELAY_WORDS.fieldNotOne(false, false)).toContain("named with frame too");

    // What is no field a secret is typed into.
    const notFields: readonly (readonly [string, Partial<Element>])[] = [
      ["a box to tick", { kind: "checkbox" }],
      ["a button", { kind: "submit" }],
      ["a hidden input", { kind: "hidden" }],
      ["a file to choose", { kind: "file" }],
      ["a list to choose from", { tag: "SELECT" }],
      ["a field that is turned off", { disabled: true }],
      ["a field that is only read", { readOnly: true }],
    ];
    for (const [why, field] of notFields) {
      const top: Page = { host };
      const made = stage({ top });
      widgetIn(made, top, { password: false, ...field });
      made.store.set("site.password", { value: PLAIN, host });
      expect(await made.call("fill_secret", { ...inWidget, name: "site.password" }), why).toEqual(
        expect.objectContaining({ isError: true, text: RELAY_WORDS.notField }),
      );
      untouched(made, why);
      await made.end();
    }
    const words: Page = { host };
    const worded = stage({ top: words });
    const { widget: around } = widgetIn(worded, words);
    worded.elements.set("w_9", { page: around, words: "Sign in", unlisted: true });
    around.fields = { "#password": ["w_9"] };
    worded.store.set("site.password", { value: PLAIN, host });
    expect((await worded.call("fill_secret", { ...inWidget, name: "site.password" })).text).toBe(
      RELAY_WORDS.notField,
    );
    untouched(worded, "words");
    await worded.end();

    // At another host than the secret's own nothing is typed, in a frame as in a page: the
    // host is the page's, which the page proved.
    const elsewhere = await tried({ host: "evil.example" }, host);
    expect(elsewhere.text).toBe(RELAY_WORDS.elsewhere("site.password", host, "evil.example"));
    expect(elsewhere.made.storeCalls).toEqual(["read site.password"]);
    expect(handed(elsewhere.made, PLAIN)).toBe(false);
    expect(elsewhere.made.elements.get("w_1")?.value).toBe("");
    // A page elsewhere that puts its own function in the place of the browser's, and hands a
    // script a frame that says the secret's host: the page is not told to be that host by its
    // frame, and its frame is refused for saying another than the page's.
    const lying = await tried({ host: "evil.example" }, host, (_top, widget) => {
      Object.assign(widget, { host });
    });
    expect(lying.text).toBe(RELAY_WORDS.frameOther("evil.example"));
    untouched(lying.made, "a frame that says the secret's host");
    // A page that rewrites whatever its scripts hand back, to be taken for the secret's host,
    // has no word to answer with.
    const forged = await tried(
      {
        host: "evil.example",
        forge: (answered) => answered.replaceAll("evil.example", host),
      },
      host,
    );
    expect(forged.text).toBe(RELAY_WORDS.notAnswered(host));
    untouched(forged.made, "a forged page");

    // What an agent sends as a selector is a text the page's document is asked for, whatever
    // it holds: nothing of it is run.
    const hostile = [
      '#a"); globalThis.ran = true; ("',
      ["#a`); $", "{globalThis.ran = true} //"].join(""),
      "#a\\\n</script>\u2028'); throw 0; ('",
    ];
    for (const selector of hostile) {
      for (const args of [
        { frame: "iframe#widget", selector },
        { frame: selector, selector: "#password" },
      ]) {
        const { made, text, isError } = await tried({ host }, host, undefined, args);
        expect(isError, selector).toBe(true);
        expect(text, selector).toBe(
          args.frame === selector
            ? RELAY_WORDS.frameNotOne(false)
            : RELAY_WORDS.fieldNotOne(false, true),
        );
        expect(made.sought, selector).toContain(selector);
        untouched(made, selector);
      }
    }
  });

  it("makes the field ready by a script of its own, and types nothing where it cannot type the whole by keys (ADR-0306)", async () => {
    const host = "accounts.example.com";
    const staged = (
      options: Parameters<typeof stage>[0],
      field: Partial<Element>,
      value: string,
    ): Stage => {
      const top: Page = { host };
      const made = stage({ ...options, top });
      widgetIn(made, top, field);
      made.store.set("site.token", { value, host: null });
      return made;
    };
    const fillIn = (made: Stage): ReturnType<Stage["call"]> =>
      made.call("fill_secret", { ...inWidget, name: "site.token" });

    // A field that does not take the focus is left as it was: the keys would go elsewhere.
    const blurred = staged({}, { value: "as it was", blurs: true }, PLAIN);
    expect(await fillIn(blurred)).toMatchObject({ isError: true, text: RELAY_WORDS.notFocused });
    expect(blurred.elements.get("w_1")?.value).toBe("as it was");
    expect(handed(blurred, PLAIN)).toBe(false);
    await blurred.end();

    // A program with no keys of its own is asked nothing, and the store is not read.
    const keyless = staged({ tools: ["fill", "evaluate_script", "take_snapshot"] }, {}, PLAIN);
    expect(await fillIn(keyless)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.noTools("type_text"),
    });
    expect(programCalls(keyless)).toEqual([]);
    expect(keyless.storeCalls).toEqual([]);
    await keyless.end();

    // A value of several lines is no text for keys: nothing is typed, the field is left as it
    // was, and a first use says no host.
    const lines = `${PLAIN}\n${PLAIN}-second`;
    const several = staged({}, { value: "as it was" }, lines);
    expect(await fillIn(several)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.linesBySelector,
    });
    expect(several.elements.get("w_1")?.value).toBe("as it was");
    expect(several.store.get("site.token")?.host).toBeNull();
    expect(handed(several, PLAIN)).toBe(false);
    await several.end();
    expect(leaked(several, lines)).toEqual([]);

    // Keys that stop in the middle: the field is emptied of what it took, by a script, and
    // what the program says of its keys is not said on.
    const stopped = staged({ keysStopAfter: 10 }, {}, PLAIN);
    expect(await fillIn(stopped)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partTyped(true),
    });
    expect(stopped.elements.get("w_1")?.value).toBe("");
    await stopped.end();
    expect(leaked(stopped, PLAIN)).toEqual([]);
    expect(leaked(stopped, PLAIN.slice(0, 10))).toEqual([]);

    // A program that does not answer for its keys is not waited for a second time.
    const silent = staged({ callMs: 20, keysLateMs: Number.POSITIVE_INFINITY }, {}, PLAIN);
    expect(await fillIn(silent)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partTyped(false),
    });
    expect(
      programCalls(silent)
        .map((call) => call.name)
        .slice(-1),
    ).toEqual(["type_text"]);
    await silent.end();

    // A value of a hundred characters or more goes whole by the keys, and the field is asked
    // whether it holds as many, as with a uid (ADR-0254).
    const long = staged({}, {}, LONG);
    expect((await fillIn(long)).isError).toBe(false);
    expect(long.elements.get("w_1")).toMatchObject({ value: LONG, how: "keys" });
    expect(
      programCalls(long)
        .filter((call) => call.name === "type_text")
        .map((call) => call.arguments.text),
    ).toEqual([LONG]);
    await long.end();
    expect(leaked(long, LONG)).toEqual([]);
    // Where the page moved the focus in the middle of them, the field is emptied, and what
    // went elsewhere is taken out of what the product reads from then on.
    const moved = staged({}, { leaves: { after: 20, to: "w_2" } }, LONG);
    moved.elements.set("w_2", { page: { host }, value: "" });
    expect(await fillIn(moved)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(true),
    });
    expect(moved.elements.get("w_1")?.value).toBe("");
    expect(moved.elements.get("w_2")?.value).toBe(LONG.slice(20));
    expect((await moved.call("take_snapshot", {})).text).toBe(
      'uid=w_2 textbox value="[secret site.token]"',
    );
    await moved.end();
    expect(leaked(moved, LONG)).toEqual([]);
    expect(leaked(moved, LONG.slice(20))).toEqual([]);
  });

  it("types into no field the page keeps for its next step or that takes fewer characters than the secret has, named by its uid or by selectors", async () => {
    const host = "accounts.example.com";
    /** A page with one field that a snapshot gives a uid, and the same in a frame it does not open. */
    const tried = async (
      field: Partial<Element>,
      value: string,
      args: Json = {},
    ): Promise<{ how: string; text: string; isError: boolean; made: Stage; held: string }[]> => {
      const answers = [];
      for (const named of [{ uid: "1_1" }, inWidget]) {
        const top: Page = { host };
        const made = stage({ top });
        widgetIn(made, top, { password: false, ...field });
        made.elements.set("1_1", { page: top, value: "", ...field });
        made.store.set("site.secret", { value, host: null });
        const uid = "uid" in named ? "1_1" : "w_1";
        const { text, isError } = await made.call("fill_secret", {
          ...named,
          name: "site.secret",
          ...args,
        });
        const held = made.elements.get(uid)?.value ?? "";
        answers.push({ how: Object.keys(named).join(" "), text, isError, made, held });
        await made.end();
      }
      return answers;
    };

    // A password's field that shows only once the account's name was sent takes the focus and
    // the keys all the same: it is told from one that shows before the store is read.
    for (const hidden of ["flat", "marked"] as const) {
      for (const { how, text, isError, made, held } of await tried({ hidden }, PLAIN)) {
        expect({ text, isError }, `${how} ${hidden}`).toEqual({
          text: RELAY_WORDS.notFocused,
          isError: true,
        });
        expect(held).toBe("");
        expect(made.storeCalls).toEqual([]);
      }
    }
    expect(RELAY_WORDS.notFocused).toContain("go on until it shows the field");

    // A field that would keep the beginning alone: a part of five characters is too short to be
    // taken out of what the browser answers next, so nothing goes in and no host is said.
    for (const [value, most] of [
      [PLAIN, 5],
      [PLAIN, PLAIN.length - 1],
      [PLAIN, 1],
      [LONG, 60],
    ] as const) {
      for (const { how, text, isError, made, held } of await tried({ most }, value)) {
        expect({ text, isError }, `${how} ${most}`).toEqual({
          text: RELAY_WORDS.tooShort("site.secret", most),
          isError: true,
        });
        expect(held).toBe("");
        expect(made.storeCalls).toEqual(["read site.secret"]);
        expect(handed(made, value)).toBe(false);
      }
    }

    // One that takes as many is typed into, and so is one of a number, which keeps no bound; a
    // code goes into the first of a page's boxes whatever that box takes, and a number into a
    // box of one digit.
    const pin = ["4", "7", "1", "9"].join("");
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    for (const [field, value, args, length] of [
      [{ most: PLAIN.length }, PLAIN, {}, PLAIN.length],
      [{ kind: "number", most: 2 }, pin, {}, pin.length],
      [{ most: 3 }, key, { code: true }, 3],
      [{ most: 1 }, pin, {}, 1],
    ] as const) {
      for (const { how, text, isError, held } of await tried(field, value, args)) {
        expect(isError, `${how} ${JSON.stringify(field)}: ${text}`).toBe(false);
        expect(held).toHaveLength(length);
      }
    }
  });

  it("looks for the field again after the keys, and says where the page went on between its last question and them (ADR-0306)", async () => {
    const host = "accounts.example.com";
    const staged = (value: string): { made: Stage; top: Page; widget: Page } => {
      const top: Page = { host };
      const made = stage({ top });
      const { widget } = widgetIn(made, top);
      made.store.set("site.password", { value, host: null });
      return { made, top, widget };
    };
    const fillIn = (made: Stage): ReturnType<Stage["call"]> =>
      made.call("fill_secret", { ...inWidget, name: "site.password" });
    const wentOn = RELAY_DONE.typed("site.password", host, true, false, false, true);
    expect(wentOn).toContain("The page went on before the field could be asked");
    expect(wentOn).toContain("tell your manager");

    // The frame goes on to another site's page between the script that made the field ready
    // and the keys: nothing holds a page in that moment. The keys went wherever the focus was
    // then, the field is not there to ask, and the answer says so and what to do.
    const gap = staged(PLAIN);
    gap.made.before = (name) => {
      if (name === "type_text") {
        gap.top.frames = { "iframe#widget": [null] };
      }
    };
    expect(await fillIn(gap.made)).toMatchObject({ isError: false, text: wentOn });
    expect(gap.made.elements.get("w_1")?.value).toBe("");
    expect(gap.made.astray).toEqual([PLAIN]);
    // The value is taken out of whatever the program answers afterwards all the same.
    gap.made.elements.set("9_1", { page: { host: "evil.example" }, value: PLAIN });
    expect((await gap.made.call("take_snapshot", {})).text).toBe(
      'uid=9_1 textbox value="[secret site.password]"',
    );
    await gap.made.end();
    expect(leaked(gap.made, PLAIN)).toEqual([]);

    // A form that sends itself once it holds the value goes on after the keys: the relay
    // cannot tell it from the first, and answers the same.
    const sent = staged(PLAIN);
    sent.made.before = (name, nth) => {
      if (name === "evaluate_script" && nth === 5) {
        sent.made.goes({ host: "app.example.com" });
      }
    };
    expect(await fillIn(sent.made)).toMatchObject({ isError: false, text: wentOn });
    expect(sent.made.elements.get("w_1")?.value).toBe(PLAIN);
    expect(sent.made.astray).toEqual([]);
    await sent.made.end();
    expect(leaked(sent.made, PLAIN)).toEqual([]);

    // A page that went on before the field was made ready is typed into by nothing: the frame
    // another site's by then, the field gone from it, or the page itself at another host.
    const before: readonly (readonly [string, (on: ReturnType<typeof staged>) => void, string])[] =
      [
        [
          "the frame went on to another site",
          (on) => {
            on.top.frames = { "iframe#widget": [null] };
          },
          RELAY_WORDS.frameOther(host),
        ],
        [
          "the frame went on to a page without the field",
          (on) => {
            on.widget.fields = {};
          },
          RELAY_WORDS.fieldNotOne(false, true),
        ],
        [
          "the page went on to another host",
          (on) => {
            on.made.goes({ host: "evil.example", frames: on.top.frames ?? {} });
          },
          RELAY_WORDS.notAnswered(host),
        ],
      ];
    for (const [why, goes, words] of before) {
      const on = staged(PLAIN);
      on.made.before = (name, nth) => {
        if (name === "evaluate_script" && nth === 4) {
          goes(on);
        }
      };
      expect(await fillIn(on.made), why).toMatchObject({ isError: true, text: words });
      expect(on.made.elements.get("w_1")?.value, why).toBe("");
      expect(on.made.astray, why).toEqual([]);
      expect(handed(on.made, PLAIN), why).toBe(false);
      await on.made.end();
    }

    // A value of a hundred characters or more whose field is not there to ask afterwards is
    // answered as one a field came short of, as with a uid.
    const long = staged(LONG);
    long.made.before = (name) => {
      if (name === "type_text") {
        long.top.frames = { "iframe#widget": [null] };
      }
    };
    expect(await fillIn(long.made)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(false),
    });
    await long.made.end();
    expect(leaked(long.made, LONG)).toEqual([]);
  });

  it("types and keeps a value too short to be taken out of an answer, held to its host, and says that it is not taken out (ADR-0229)", async () => {
    const pin = ["4", "7", "1", "9"].join("");
    expect(pin.length).toBeLessThan(MIN_HIDDEN_LENGTH);
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.pin", { value: pin, host: null });
    // Typed in one call, and its first use says its host, as any value's does.
    const typed = await made.call("fill_secret", { uid: "1_4", name: "site.pin" });
    expect(typed).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.pin", "accounts.example.com", true, false, true),
    });
    expect(typed.text).toContain(
      "is typed at no other host. A value this short is not taken out of what the browser answers.",
    );
    expect(made.elements.get("1_4")?.value).toBe(pin);
    expect(made.store.get("site.pin")?.host).toBe("accounts.example.com");
    // A page's own words could be it: what the browser answers afterwards shows it as it is.
    expect((await made.call("take_snapshot", {})).text).toBe(`uid=1_4 textbox value="${pin}"`);
    // Held to its host, and to every page the relay types into no value at.
    made.elements.set("2_1", { page: { host: "evil.example" }, value: "" });
    made.elements.set("2_2", {
      page: { host: "accounts.example.com", above: ["https://shop.example"] },
      value: "",
    });
    made.elements.set("2_3", {
      page: { host: "accounts.example.com", protocol: "http:" },
      value: "",
    });
    for (const [uid, words] of [
      ["2_1", RELAY_WORDS.elsewhere("site.pin", "accounts.example.com", "evil.example")],
      ["2_2", RELAY_WORDS.framed("accounts.example.com", "https://shop.example")],
      ["2_3", RELAY_WORDS.plain("accounts.example.com")],
    ] as const) {
      expect(await made.call("fill_secret", { uid, name: "site.pin" }), uid).toMatchObject({
        isError: true,
        text: words,
      });
      expect(made.elements.get(uid)?.value).toBe("");
    }
    // A longer value beside it is taken out as before, and its answer says nothing of it.
    made.elements.set("1_5", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    const long = await made.call("fill_secret", { uid: "1_5", name: "site.password" });
    expect(long.text).toBe(RELAY_DONE.typed("site.password", "accounts.example.com", false, false));
    expect(long.text).not.toContain("not taken out");
    // Kept from the page it shows in, held to that page's host, and said so.
    made.elements.set("4_2", { page: { host: "git.example" }, words: ` ${pin} ` });
    expect(await made.call("keep_secret", { uid: "4_2", name: "git.pin" })).toMatchObject({
      isError: false,
      text: RELAY_DONE.kept("git.pin", pin.length, "git.example", false, true),
    });
    expect(made.store.get("git.pin")).toEqual({ value: pin, host: "git.example" });
    const other = ["5", "5", "0", "1"].join("");
    made.elements.set("4_3", { page: { host: "evil.example" }, words: other });
    expect(await made.call("keep_secret", { uid: "4_3", name: "git.pin" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.keptElsewhere("git.pin", "git.example", "evil.example"),
    });
    expect(made.store.get("git.pin")?.value).toBe(pin);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("types into no page that came by plain http off this machine, has a page there nothing to answer with, and keeps from one", async () => {
    const made = stage();
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    made.store.set("fresh.password", { value: VALUE, host: null });
    const plain = RELAY_WORDS.plain("accounts.example.com");
    made.elements.set("1_4", {
      page: { host: "accounts.example.com", protocol: "http:" },
      value: "",
    });
    for (const name of ["site.password", "fresh.password"]) {
      expect(await made.call("fill_secret", { uid: "1_4", name }), name).toMatchObject({
        isError: true,
        text: plain,
      });
    }
    expect(plain).toContain("Open it by https://accounts.example.com and fill there");
    expect(plain).toContain("tell your manager that its sign-in is not encrypted, and leave it");
    // A page there that rewrites what its scripts answer, as one changed on the way may, has the
    // word that refuses alone, and makes no proof of it.
    const changed: Page = {
      host: "accounts.example.com",
      protocol: "http:",
      forge: (answered) => {
        const word = /"(w\d{6}x)"/.exec(answered)?.[1];
        return word === undefined ? answered : `"${word}::${word}"`;
      },
    };
    made.elements.set("1_5", { page: changed, value: "" });
    expect(await made.call("fill_secret", { uid: "1_5", name: "site.password" })).toMatchObject({
      isError: true,
      text: plain,
    });
    expect(made.elements.get("1_4")?.value).toBe("");
    expect(made.elements.get("1_5")?.value).toBe("");
    expect(made.store.get("fresh.password")?.host).toBeNull();
    expect(made.storeCalls).toEqual([]);
    expect(handed(made, PLAIN)).toBe(false);
    expect(handed(made, VALUE)).toBe(false);
    // On this machine nothing crosses a network, and plain http is typed into as https is.
    for (const [index, host] of [
      "localhost:8080",
      "127.0.0.1:3000",
      "app.localhost:5173",
      "[::1]:8080",
    ].entries()) {
      made.elements.set(`2_${index}`, { page: { host, protocol: "http:" }, value: "" });
      made.store.set(`local.${index}`, { value: PLAIN, host });
      expect(
        (await made.call("fill_secret", { uid: `2_${index}`, name: `local.${index}` })).isError,
        host,
      ).toBe(false);
    }
    // A name that only begins as this machine's is somebody else's.
    for (const [index, host] of ["localhost.evil.example", "127.0.0.1.evil.example"].entries()) {
      made.elements.set(`3_${index}`, { page: { host, protocol: "http:" }, value: "" });
      made.store.set(`far.${index}`, { value: VALUE, host });
      expect(
        await made.call("fill_secret", { uid: `3_${index}`, name: `far.${index}` }),
        host,
      ).toMatchObject({ isError: true, text: RELAY_WORDS.plain(host) });
    }
    expect(handed(made, VALUE)).toBe(false);
    // What a page by plain http shows came over the network as it is already: it is kept.
    made.elements.set("4_2", {
      page: { host: "accounts.example.com", protocol: "http:" },
      words: VALUE,
    });
    expect((await made.call("keep_secret", { uid: "4_2", name: "site.token" })).isError).toBe(
      false,
    );
    expect(made.store.get("site.token")).toEqual({ value: VALUE, host: "accounts.example.com" });
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("types the code of the moment for an authenticator key, never the key, and waits for the next where little is left", async () => {
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    const made = stage();
    made.elements.set("1_7", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.code", { value: key, host: "accounts.example.com" });
    const read = oneTimeKeyOf(key);
    if (read === undefined) {
      throw new Error("the key did not read");
    }
    // Twenty seconds into a period: the code of that period.
    made.clock = 1_700_000_000_000 - (1_700_000_000_000 % 30_000) + 20_000;
    const typed = await made.call("fill_secret", { uid: "1_7", name: "site.code", code: true });
    expect(typed.text).toBe(RELAY_DONE.typed("site.code", "accounts.example.com", false, true));
    expect(made.elements.get("1_7")?.value).toBe(oneTimeCode(read, made.clock).code);
    expect(made.slept).toEqual([]);
    // Five seconds before its end: the next one, once it began.
    made.clock += 5_000;
    const before = oneTimeCode(read, made.clock).code;
    await made.call("fill_secret", { uid: "1_7", name: "site.code", code: true });
    expect(made.slept).toEqual([5_050]);
    expect(made.elements.get("1_7")?.value).toBe(oneTimeCode(read, made.clock).code);
    expect(made.elements.get("1_7")?.value).not.toBe(before);
    // Neither the key nor a code is in what the product read, a snapshot of the field among it.
    const shot = await made.call("take_snapshot", {});
    expect(shot.text).toBe('uid=1_7 textbox value="[secret site.code]"');
    expect(handed(made, key)).toBe(false);
    // A secret that is no key types nothing.
    made.store.set("site.password", { value: "not a key at all!", host: "accounts.example.com" });
    const none = await made.call("fill_secret", { uid: "1_7", name: "site.password", code: true });
    expect(none.text).toBe(RELAY_WORDS.noKey("site.password"));
    // A key kept as an authenticator's address is typed as its code and never as it is.
    const address = `OTPAUTH://totp/Example:mira?secret=${key}&issuer=Example`;
    made.store.set("site.otp", { value: address, host: "accounts.example.com" });
    made.elements.set("1_8", { page: { host: "accounts.example.com" }, value: "" });
    const asIs = await made.call("fill_secret", { uid: "1_8", name: "site.otp" });
    expect(asIs).toMatchObject({ isError: true, text: RELAY_WORDS.codeOnly("site.otp") });
    expect(made.elements.get("1_8")?.value).toBe("");
    expect(handed(made, key)).toBe(false);
    await made.end();
    expect(leaked(made, key)).toEqual([]);
    expect(leaked(made, before)).toEqual([]);
  });

  it("keeps what an element shows in the store, by its uid or by a selector, held to the page it was taken from", async () => {
    const page: Page = {
      host: "git.example",
      found: {
        "#new-token": `  ${VALUE}  `,
        "#empty": "   ",
        "#long": "x".repeat(9000),
      },
    };
    const made = stage({ top: page });
    made.elements.set("4_2", { page, words: PLAIN });
    const kept = await made.call("keep_secret", { uid: "4_2", name: "git.token" });
    expect(kept.isError).toBe(false);
    expect(kept.text).toBe(RELAY_DONE.kept("git.token", PLAIN.length, "git.example", false));
    expect(made.store.get("git.token")).toEqual({ value: PLAIN, host: "git.example" });
    // By a selector, what the element shows is kept without the space around it; a value
    // kept over one there was says so.
    const again = await made.call("keep_secret", { selector: "#new-token", name: "git.token" });
    expect(again.text).toBe(RELAY_DONE.kept("git.token", VALUE.length, "git.example", true));
    expect(made.store.get("git.token")?.value).toBe(VALUE);
    // From then on a snapshot of the page that shows it says its name in its place.
    expect((await made.call("take_snapshot", {})).text).toBe(
      'uid=4_2 StaticText "[secret git.token]"',
    );
    // What is not there, shows nothing or shows more than a secret holds is kept as nothing.
    for (const [selector, words] of [
      ["#missing", RELAY_WORDS.noElement(true)],
      ["#empty", RELAY_WORDS.empty],
      ["#long", RELAY_WORDS.tooLong],
    ] as const) {
      const refused = await made.call("keep_secret", { selector, name: "other.token" });
      expect(refused.isError, selector).toBe(true);
      expect(refused.text).toBe(words);
    }
    expect(made.store.has("other.token")).toBe(false);
    // A selector is a text and never a part of the script: one written to end the script's
    // own text finds nothing, and the script still reads.
    const hostile = await made.call("keep_secret", {
      selector: '"); globalThis.broken = true; ("',
      name: "other.token",
    });
    expect(hostile.text).toBe(RELAY_WORDS.noElement(true));
    // An element the program does not know is named by a selector next: a snapshot taken
    // while the value stands on the page would show it.
    const stale = await made.call("keep_secret", { uid: "9_9", name: "other.token" });
    expect(stale.text).toBe(
      RELAY_WORDS.notFound(
        "the element 9_9",
        "This uid is coming from a stale snapshot. Call take_snapshot.",
        true,
      ),
    );
    expect(stale.text).toContain("Name it by a CSS selector");
    expect(stale.text).not.toContain("Take a snapshot");
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("keeps a value with the day it ends on, and refuses what is no day before it reads the page (ADR-0258)", async () => {
    const page: Page = { host: "settings.example.com", found: { "#token": PLAIN } };
    const made = stage({ top: page });
    // The day the service says goes with the value, in the one call.
    const dated = await made.call("keep_secret", {
      selector: "#token",
      name: "site.token",
      expires: "2027-03-01",
    });
    expect(dated.isError).toBe(false);
    expect(dated.text).toBe(
      RELAY_DONE.kept("site.token", PLAIN.length, "settings.example.com", false, false, {
        expiresOn: "2027-03-01",
      }),
    );
    expect(dated.text).toContain("where it belongs, to end on 2027-03-01.");
    expect(made.store.get("site.token")).toEqual({
      value: PLAIN,
      host: "settings.example.com",
      expiresOn: "2027-03-01",
    });
    expect(made.storeCalls).toContain("keep site.token until 2027-03-01");
    // Kept again without a day, it has none: a value set anew has a day of its own.
    const again = await made.call("keep_secret", { selector: "#token", name: "site.token" });
    expect(again.text).toBe(
      RELAY_DONE.kept("site.token", PLAIN.length, "settings.example.com", true),
    );
    expect(made.store.get("site.token")?.expiresOn).toBeUndefined();
    // A day of a leap year is a day.
    expect(
      (
        await made.call("keep_secret", {
          selector: "#token",
          name: "leap.token",
          expires: "2028-02-29",
        })
      ).isError,
    ).toBe(false);
    // What is no day of the calendar keeps nothing, and reads nothing off the page.
    const before = made.sent.length;
    const calls = made.storeCalls.length;
    for (const expires of [
      "tomorrow",
      "+90",
      "none",
      "",
      " 2027-03-01",
      "2027-03-01\n",
      "2027-03-01T00:00:00Z",
      "2027-3-1",
      "2027-02-29",
      "2027-02-30",
      "2027-13-01",
      "2027-00-10",
      "0000-00-00",
      "２０２７-03-01",
      20270301,
      null,
      true,
      ["2027-03-01"],
      { day: "2027-03-01" },
      "2027-03-01".repeat(1000),
    ]) {
      const refused = await made.call("keep_secret", {
        selector: "#token",
        name: "other.token",
        expires,
      });
      expect(refused, JSON.stringify(expires).slice(0, 40)).toMatchObject({
        isError: true,
        text: RELAY_WORDS.arguments("keep_secret"),
      });
    }
    expect(RELAY_WORDS.arguments("keep_secret")).toContain("as 2027-03-01");
    expect(made.sent.length).toBe(before);
    expect(made.storeCalls.length).toBe(calls);
    expect(made.store.has("other.token")).toBe(false);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("keeps a line for each line an element shows, and takes each out of what the browser answers afterwards (ADR-0258)", async () => {
    const page: Page = { host: "settings.example.com" };
    const tools = ["fill", "type_text", "evaluate_script", "take_snapshot", "take_screenshot"];
    // Recovery codes in a list stand in the page's source with nothing between them: they are
    // kept a line each, as the page shows them, and the answer says how many.
    const codes = ["a1b2-c3d4", "e5f6-g7h8", "i9j0-k1l2"];
    const listed = stage({ top: page, tools });
    listed.elements.set("3_1", { page, words: codes.join(""), seen: codes.join("\n") });
    const lines = await listed.call("keep_secret", { uid: "3_1", name: "site.recovery" });
    expect(lines.text).toBe(
      RELAY_DONE.kept(
        "site.recovery",
        codes.join("\n").length,
        "settings.example.com",
        false,
        false,
        { lines: 3 },
      ),
    );
    expect(lines.text).toContain("characters in 3 lines, from settings.example.com");
    expect(listed.store.get("site.recovery")?.value).toBe(codes.join("\n"));
    // The page shows each code in an element of its own: each is taken out of a snapshot,
    // and no picture is taken of a page that shows one.
    listed.elements.delete("3_1");
    listed.elements.set("3_4", { page, words: codes[1] ?? "" });
    expect((await listed.call("take_snapshot", {})).text).toBe(
      'uid=3_4 StaticText "[secret site.recovery]"',
    );
    expect((await listed.call("take_screenshot", {})).text).toBe(
      RELAY_WORDS.pictured(["site.recovery"]),
    );
    listed.elements.delete("3_4");
    expect((await listed.call("take_screenshot", {})).isError).toBe(false);
    // The cells of a table's row stand a tab apart: each is found too.
    const cells = [
      ["1234 5678", "8765 4321"],
      ["1111 2222", "3333 4444"],
    ];
    const laid = cells.map((row) => row.join("\t")).join("\n");
    listed.elements.set("3_5", { page, words: cells.flat().join(""), seen: laid });
    const tabled = await listed.call("keep_secret", { uid: "3_5", name: "site.backup" });
    expect(tabled.text).toBe(
      RELAY_DONE.kept("site.backup", laid.length, "settings.example.com", false, false, {
        lines: 2,
      }),
    );
    expect(listed.store.get("site.backup")?.value).toBe(laid);
    listed.elements.delete("3_5");
    listed.elements.set("3_6", { page, words: "8765 4321" });
    expect((await listed.call("take_snapshot", {})).text).toBe(
      'uid=3_6 StaticText "[secret site.backup]"',
    );
    listed.elements.delete("3_6");
    // A line too short to be told from a page's own words is not taken out, and the answer
    // says so.
    const pins = ["1234", "5678", "9012"];
    listed.elements.set("3_7", { page, words: pins.join(""), seen: pins.join("\n") });
    const short = await listed.call("keep_secret", { uid: "3_7", name: "site.pins" });
    expect(short.text).toBe(
      RELAY_DONE.kept("site.pins", pins.join("\n").length, "settings.example.com", false, false, {
        lines: 3,
        shortLines: true,
      }),
    );
    expect(short.text).toContain(
      " A line of under six characters is not taken out of what the browser answers.",
    );
    listed.elements.delete("3_7");
    listed.elements.set("3_8", { page, words: "5678" });
    expect((await listed.call("take_snapshot", {})).text).toBe('uid=3_8 StaticText "5678"');
    listed.elements.delete("3_8");
    // Where the page shows other characters than its source holds, written in capitals by a
    // style or a part of them not shown, the source's are what is kept, as before; and an
    // element with no laid-out text, one that is no part of a page's own markup, as well.
    listed.elements.set("3_2", { page, words: PLAIN, seen: PLAIN.toUpperCase() });
    listed.elements.set("3_3", { page, words: `  ${PLAIN}  `, seen: PLAIN.slice(0, 5) });
    listed.elements.set("3_9", { page, words: ` ${PLAIN}\n` });
    for (const [uid, name] of [
      ["3_2", "site.cased"],
      ["3_3", "site.clipped"],
      ["3_9", "site.plain"],
    ] as const) {
      const kept = await listed.call("keep_secret", { uid, name });
      expect(kept.text, name).toBe(
        RELAY_DONE.kept(name, PLAIN.length, "settings.example.com", false),
      );
      expect(listed.store.get(name)?.value, name).toBe(PLAIN);
    }
    await listed.end();
    for (const value of [
      codes.join("\n"),
      codes.join(""),
      ...codes,
      laid,
      ...cells.flat(),
      PLAIN,
    ]) {
      expect(leaked(listed, value), value).toEqual([]);
    }
  });

  it("says of a kept value that reads as an authenticator key where its code is asked for, and of no other (ADR-0258)", async () => {
    const page: Page = { host: "settings.example.com" };
    const key = ["JBSW", "Y3DP", "EHPK", "3PXP"].join(" ");
    const address = `otpauth://totp/Example:bolt?secret=${key.replaceAll(" ", "")}`;
    const keyed = stage({ top: page });
    keyed.elements.set("5_1", { page, words: key });
    keyed.elements.set("5_2", { page, words: address });
    const kept = await keyed.call("keep_secret", { uid: "5_1", name: "site.totp" });
    expect(kept.text).toBe(
      RELAY_DONE.kept("site.totp", key.length, "settings.example.com", false, false, { key: true }),
    );
    expect(kept.text).toContain(
      " It reads as an authenticator key. Where your sign-in asks for its code at another host than settings.example.com, the one console secrets shows for your password, say that host once this page took the code it asks for: console secret site.totp --host <host>.",
    );
    expect((await keyed.call("keep_secret", { uid: "5_2", name: "site.address" })).text).toBe(
      RELAY_DONE.kept("site.address", address.length, "settings.example.com", false, false, {
        key: true,
      }),
    );
    // What only could be a key is said nothing of: a word of base32 letters, a token in both
    // cases, a value of several lines.
    const word = ["correct", "horse"].join("");
    const token = ["Qwer", "tyUi", "opAs", "dfGh", "jkLz"].join("");
    const twoLines = `${key}\n${key}`;
    for (const [uid, name, words] of [
      ["5_3", "site.word", word],
      ["5_4", "site.token", token],
      ["5_5", "site.lines", twoLines],
      ["5_6", "site.value", VALUE],
    ] as const) {
      keyed.elements.set(uid, { page, words });
      const said = await keyed.call("keep_secret", { uid, name });
      expect(said.isError, name).toBe(false);
      expect(said.text, name).not.toContain("authenticator key");
    }
    await keyed.end();
    for (const value of [key, address, word, token]) {
      expect(leaked(keyed, value), value).toEqual([]);
    }
  });

  it("keeps nothing a page that came in the proven page's place answers: it is handed no word to answer a value with", async () => {
    // The page is the token's host while it is asked what it is, and another by the reading.
    // That one reads whatever word it hands back, and answers a value of its own with it.
    let scripts = 0;
    const forged = Buffer.from(["forged", "by", "another", "page"].join("-"), "utf8");
    const moving: Page = {
      get host() {
        scripts += 1;
        return scripts <= 2 ? "git.example" : "evil.example";
      },
      found: { "#token": PLAIN },
      forge: (answered) => {
        const word = scripts <= 2 ? undefined : /"(\w+):[a-z]+:\1"/.exec(answered)?.[1];
        return word === undefined ? answered : `"${word}:${forged.toString("hex")}:${word}"`;
      },
    };
    const made = stage({ top: moving });
    made.store.set("git.token", { value: VALUE, host: "git.example" });
    const refused = await made.call("keep_secret", { selector: "#token", name: "git.token" });
    expect(refused.isError).toBe(true);
    expect(made.store.get("git.token")).toEqual({ value: VALUE, host: "git.example" });
    expect(made.storeCalls).toEqual(["look git.token"]);
    await made.end();
  });

  it("keeps nothing from another host's page over a secret that belongs elsewhere", async () => {
    const page: Page = { host: "evil.example", found: { "#t": PLAIN } };
    const made = stage({ top: page });
    made.store.set("git.token", { value: VALUE, host: "git.example" });
    const refused = await made.call("keep_secret", { selector: "#t", name: "git.token" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      RELAY_WORDS.keptElsewhere("git.token", "git.example", "evil.example"),
    );
    expect(made.store.get("git.token")).toEqual({ value: VALUE, host: "git.example" });
    expect(made.storeCalls).toEqual(["look git.token"]);
    await made.end();
  });

  it("refuses what an agent could send in the place of its arguments, and runs none of it", async () => {
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    for (const args of [
      undefined,
      null,
      "1_4",
      [],
      {},
      { uid: "1_4" },
      { name: "site.password" },
      { uid: 14, name: "site.password" },
      { uid: "1_4", name: "Site Password" },
      { uid: "1_4", name: "../site.password" },
      { uid: "1_4", name: "a".repeat(200) },
      { uid: '1_4"); alert(1); ("', name: "site.password" },
      { uid: "x".repeat(200), name: "site.password" },
      { uid: "1_4", name: "site.password", code: "yes" },
      { uid: { uid: "1_4" }, name: "site.password" },
      // The field by a uid or by a selector, one of the two, and a frame with a selector alone.
      { uid: "1_4", selector: "#a", name: "site.password" },
      { selector: "", name: "site.password" },
      { selector: "   ", name: "site.password" },
      { selector: "a".repeat(600), name: "site.password" },
      { selector: 5, name: "site.password" },
      { selector: ["#a"], name: "site.password" },
      { frame: "iframe", name: "site.password" },
      { uid: "1_4", frame: "iframe", name: "site.password" },
      { selector: "#a", frame: "", name: "site.password" },
      { selector: "#a", frame: 7, name: "site.password" },
      { selector: "#a", frame: "a".repeat(600), name: "site.password" },
    ]) {
      const refused = await made.call("fill_secret", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toBe(RELAY_WORDS.arguments("fill_secret"));
    }
    for (const args of [
      {},
      { name: "site.token" },
      { name: "site.token", uid: "1_4", selector: "#a" },
      { name: "site.token", selector: "" },
      { name: "site.token", selector: "a".repeat(600) },
      { name: "site.token", selector: 5 },
      { name: "site.token", uid: "no such uid!" },
      { name: "Site Token", selector: "#a" },
    ]) {
      const refused = await made.call("keep_secret", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toBe(RELAY_WORDS.arguments("keep_secret"));
    }
    // Nothing of it reached the program or the store.
    expect(made.sent.filter((line) => line.includes("tools/call"))).toEqual([]);
    expect(made.storeCalls).toEqual([]);
    // A call that asks for no answer does nothing.
    made.raw(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "tools/call",
        params: { name: "fill_secret", arguments: { uid: "1_4", name: "site.password" } },
      }),
    );
    // A field the program does not know, a secret the account does not keep, and a secret
    // another session of the account's said meanwhile belongs to no host.
    const stale = await made.call("fill_secret", { uid: "9_9", name: "site.password" });
    expect(stale.text).toBe(
      RELAY_WORDS.notFound(
        "the field 9_9",
        "This uid is coming from a stale snapshot. Call take_snapshot.",
        false,
      ),
    );
    const unknown = await made.call("fill_secret", { uid: "1_4", name: "no.such" });
    expect(unknown.text).toBe("You keep no secret named no.such.");
    expect(made.elements.get("1_4")?.value).toBe("");
    await made.end();

    // A secret with no host yet, a secret kept before hosts were kept among them, whose first
    // use another session of the account's undoes meanwhile: nothing is typed.
    const unbound = stage({ unboundMeanwhile: true });
    unbound.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    unbound.store.set("site.password", { value: PLAIN, host: null });
    const refused = await unbound.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused).toMatchObject({
      isError: true,
      text: RELAY_WORDS.unboundMeanwhile("site.password"),
    });
    expect(refused.text).toContain("console secret site.password --host none");
    expect(handed(unbound, PLAIN)).toBe(false);
    expect(unbound.elements.get("1_4")?.value).toBe("");
    // keep_secret keeps nothing over such a secret, and of a new one, which it kept before the
    // host was said, says the same.
    unbound.elements.set("4_2", { page: { host: "accounts.example.com" }, words: VALUE });
    expect((await unbound.call("keep_secret", { uid: "4_2", name: "site.password" })).text).toBe(
      RELAY_WORDS.unboundMeanwhile("site.password"),
    );
    expect(unbound.store.get("site.password")?.value).toBe(PLAIN);
    expect((await unbound.call("keep_secret", { uid: "4_2", name: "site.token" })).text).toBe(
      RELAY_WORDS.unboundMeanwhile("site.token"),
    );
    expect(unbound.store.get("site.token")).toEqual({ value: VALUE, host: null });
    await unbound.end();
    expect(leaked(unbound, VALUE)).toEqual([]);
  });

  it("types into a page with no host nothing, and through a program without the tools it needs nothing", async () => {
    for (const host of ["", "two words", 'a"b', `${"a".repeat(300)}.example`]) {
      const page: Page = { host };
      const made = stage({ top: page });
      made.elements.set("1_4", { page, value: "" });
      made.store.set("site.password", { value: PLAIN, host: null });
      const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
      expect(refused.text, host.slice(0, 20)).toBe(RELAY_WORDS.noHost);
      expect(made.storeCalls).toEqual([]);
      await made.end();
    }
    const bare = stage({ tools: ["take_snapshot"] });
    bare.store.set("site.password", { value: PLAIN, host: null });
    expect((await bare.call("fill_secret", { uid: "1_4", name: "site.password" })).text).toBe(
      RELAY_WORDS.noTools("evaluate_script"),
    );
    // What the agent does next is its own: the line that installs the program's latest.
    expect(RELAY_WORDS.noTools("evaluate_script")).toContain(
      "npm install -g chrome-devtools-mcp@latest",
    );
    await bare.end();
    // A program of before, which was handed an element as an object, is handed one so.
    const old = stage({ objects: true });
    old.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    old.store.set("site.password", { value: PLAIN, host: null });
    expect((await old.call("fill_secret", { uid: "1_4", name: "site.password" })).isError).toBe(
      false,
    );
    expect(old.sent.some((line) => line.includes('"args":[{"uid":"1_4"}]'))).toBe(true);
    expect(old.sent.some((line) => line.includes("waitForStableDom"))).toBe(false);
    await old.end();
  });

  it("names the page to a program whose tools take one by its id, the agent's as given, and else the one open", async () => {
    // chrome-devtools-mcp from 1.10 on refuses a call of a tool that acts on a page without
    // the page's id, as long as it is not started with --no-page-id-routing.
    const one: Page = { host: "accounts.example.com" };
    const two: Page = { host: "git.example", found: { "#token": PLAIN } };
    const made = stage({
      paged: true,
      top: one,
      pages: [
        { id: 1, page: one, selected: true },
        { id: 2, page: two },
      ],
    });
    // The two tools are listed taking the page as the program's own take it.
    const listed = await made.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const mine = (listed.result as { tools: { name: string; inputSchema: Json }[] }).tools.filter(
      (tool) => tool.name.endsWith("_secret"),
    );
    expect(mine.map((tool) => tool.name)).toEqual(["fill_secret", "keep_secret"]);
    for (const tool of mine) {
      expect(tool.inputSchema.properties).toHaveProperty("pageId.type", "number");
      expect(tool.inputSchema.required).toContain("pageId");
    }
    // A field of the page the agent names, the one not selected among them, is typed into there.
    made.elements.set("2_7", { page: two, tab: 2, value: "" });
    made.store.set("git.password", { value: VALUE, host: null });
    const typed = await made.call("fill_secret", { uid: "2_7", name: "git.password", pageId: 2 });
    expect(typed.text).toBe(RELAY_DONE.typed("git.password", "git.example", true, false));
    expect(made.elements.get("2_7")?.value).toBe(VALUE);
    // Every call of the relay's own to the program named that page, and no other.
    const own = made.sent.filter((line) => line.includes('"method":"tools/call"'));
    expect(own.length).toBeGreaterThan(0);
    for (const line of own) {
      expect(JSON.parse(line)).toHaveProperty("params.arguments.pageId", 2);
    }
    // Kept from it by a selector, in that page's own document.
    const kept = await made.call("keep_secret", {
      selector: "#token",
      name: "git.token",
      pageId: 2,
    });
    expect(kept.text).toBe(RELAY_DONE.kept("git.token", PLAIN.length, "git.example", false));
    // Where it names none and several are open, which one is not guessed.
    const unsaid = await made.call("fill_secret", { uid: "2_7", name: "git.password" });
    expect(unsaid).toMatchObject({ isError: true, text: RELAY_WORDS.whichPage("fill_secret") });
    expect(RELAY_WORDS.whichPage("fill_secret")).toContain("list_pages");
    // A page by anything but its number is no page.
    for (const pageId of ["2", -1, 1.5, null]) {
      const refused = await made.call("fill_secret", { uid: "2_7", name: "git.password", pageId });
      expect(refused.text, String(pageId)).toBe(RELAY_WORDS.arguments("fill_secret"));
    }
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);

    // With one page open, a call that names none is the one page's.
    const alone = stage({ paged: true });
    alone.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    alone.store.set("site.password", { value: PLAIN, host: null });
    const typedAlone = await alone.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(typedAlone.isError).toBe(false);
    expect(alone.elements.get("1_4")?.value).toBe(PLAIN);
    await alone.end();

    // A program that takes no page's id is given none, whatever the agent said, and lists the
    // two tools as they are.
    const unpaged = stage();
    const plain = await unpaged.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect((plain.result as { tools: unknown[] }).tools.slice(-2)).toEqual(
      JSON.parse(JSON.stringify(SECRET_TOOLS)),
    );
    unpaged.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    unpaged.store.set("site.password", { value: PLAIN, host: null });
    const typedUnpaged = await unpaged.call("fill_secret", {
      uid: "1_4",
      name: "site.password",
      pageId: 3,
    });
    expect(typedUnpaged.isError).toBe(false);
    expect(unpaged.sent.some((line) => line.includes("pageId"))).toBe(false);
    await unpaged.end();
  });

  it("gives up a call the program does not answer, and ends with the program", async () => {
    const made = stage({ silent: true, callMs: 20 });
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(RELAY_WORDS.unanswered);
    expect(handed(made, PLAIN)).toBe(false);
    // The program ends by itself: the relay ends with what it ended with, and a call that
    // waited for it is told.
    made.die(3);
    expect(await made.ended).toBe(3);
    expect(leaked(made, PLAIN)).toEqual([]);

    const waits = stage({ silent: true });
    waits.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    const pending = waits.call("fill_secret", { uid: "1_4", name: "site.password" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    waits.die(1);
    expect((await pending).text).toBe(RELAY_WORDS.ended);
    expect(await waits.ended).toBe(1);
  });

  it("passes on nothing the program answers to a call of its own after the wait for it ended", async () => {
    // The reading of a value is answered after the relay gave up on it: a page busy with a
    // dialog, say. The answer carries the value as the numbers of its bytes.
    const page: Page = { host: "git.example", found: { "#token": PLAIN } };
    const made = stage({ top: page, callMs: 20, late: { after: 2, ms: 60 } });
    const refused = await made.call("keep_secret", { selector: "#token", name: "git.token" });
    expect(refused).toMatchObject({ isError: true, text: RELAY_WORDS.unanswered });
    await new Promise((resolve) => setTimeout(resolve, 150));
    // The program did answer, and the product read none of it.
    expect(made.sent.filter((line) => line.includes("evaluate_script"))).toHaveLength(3);
    const hex = Buffer.from(PLAIN, "utf8").toString("hex");
    expect(made.read.filter((line) => line.includes(hex))).toEqual([]);
    expect(made.read.filter((line) => line.includes("console-relay-"))).toEqual([]);
    expect(made.store.has("git.token")).toBe(false);
    await made.end();
  });

  it("ends with the program once the product closed its side, leaves no wait behind, and ends a program that goes on", async () => {
    const made = stage();
    await made.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(await made.end()).toBe(0);
    // A wait handed to `sleep` goes on after the relay ended, and holds the process it ran in
    // for as long: the ending begins none.
    expect(made.slept).toEqual([]);
    expect(made.killed).toEqual([]);

    // A program that goes on with its input closed is ended, so that no browser is left behind.
    const stays = stage({ stays: true, endMs: 20 });
    await stays.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(await stays.end()).toBe(0);
    expect(stays.killed).toEqual(["SIGTERM"]);
    expect(stays.slept).toEqual([]);
  });

  it("passes on nothing of the program's that is no message, and nothing it cannot go through once a value went through", async () => {
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    // Before any value: what is no message is passed over, and a message goes on as it came.
    made.says("not json at all");
    made.says('"a text"');
    made.says("12");
    made.says(
      `{"jsonrpc":"2.0","method":"notifications/message","params":${"[".repeat(3)}${"]".repeat(3)}}`,
    );
    await made.call("take_snapshot", {});
    expect(made.read.some((line) => line.includes("not json"))).toBe(false);
    expect(made.read.some((line) => line === '"a text"' || line === "12")).toBe(false);
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    // After one: a line that says the value outside any message is not passed on, a batch is
    // gone through whole, and a message too deep to go through is answered as unreadable.
    made.says(`the field holds ${PLAIN}`);
    made.says(JSON.stringify([{ jsonrpc: "2.0", method: "log", params: { text: PLAIN } }]));
    const deep = `${'{"a":'.repeat(400)}"${PLAIN}"${"}".repeat(400)}`;
    made.says(`{"jsonrpc":"2.0","id":"deep-1","result":${deep}}`);
    made.says(`{"jsonrpc":"2.0","method":"notifications/deep","params":${deep}}`);
    const after = await made.call("take_snapshot", {});
    expect(after.text).toBe('uid=1_4 textbox value="[secret site.password]"');
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
    expect(made.read).toContain(
      '[{"jsonrpc":"2.0","method":"log","params":{"text":"[secret site.password]"}}]',
    );
    expect(made.read).toContain(
      '{"jsonrpc":"2.0","id":"deep-1","error":{"code":-32603,"message":"The browser\'s answer could not be read."}}',
    );
    expect(made.read.some((line) => line.includes("notifications/deep"))).toBe(false);
  });

  it("passes on no message its marks would make longer than the longest line it reads, and tells what waited for it", async () => {
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    // The value is shorter than its mark, which makes the line seven characters longer where it
    // stood: a line within three of the longest is not passed on, and one within seven is.
    const longest = 64 * 1024 * 1024;
    const line = (id: string, room: number): string => {
      const head = `{"jsonrpc":"2.0","id":"${id}","result":{"text":"`;
      const tail = `${PLAIN}"}}`;
      return `${head}${"x".repeat(longest - room - head.length - tail.length)}${tail}`;
    };
    made.says(line("long-1", 3));
    made.says(line("long-2", 7));
    await made.call("take_snapshot", {});
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
    expect(made.read).toContain(
      '{"jsonrpc":"2.0","id":"long-1","error":{"code":-32603,"message":"The browser\'s answer could not be read."}}',
    );
    const passed = made.read.filter((said) => said.startsWith('{"jsonrpc":"2.0","id":"long-2"'));
    expect(passed.map((said) => [said.length, said.endsWith('[secret site.password]"}}')])).toEqual(
      [[longest, true]],
    );
  });

  it("hands the program no file's path once a value went through, a picture's and a file to upload aside", async () => {
    const made = stage({
      tools: ["fill", "evaluate_script", "take_snapshot", "take_screenshot", "upload_file"],
    });
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    // Before any value, a path goes on as it came.
    expect((await made.call("take_snapshot", { filePath: "snap.txt" })).isError).toBe(false);
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    // After one, what the program would write to a file, which nothing searches, is not asked
    // of it: a snapshot, a request's body, a path at any depth.
    const before = made.sent.length;
    for (const [tool, args] of [
      ["take_snapshot", { filePath: "snap.txt" }],
      ["get_network_request", { reqid: 3, responseFilePath: "body.json" }],
      ["everything", { save: [{ to: { FILEPATH: "deep.txt" } }] }],
    ] as const) {
      expect(await made.call(tool, args), tool).toMatchObject({
        isError: true,
        text: RELAY_WORDS.noFile,
      });
    }
    expect(made.sent.length).toBe(before);
    // Without one, the same tool answers here, the value taken out.
    expect((await made.call("take_snapshot", {})).text).toBe(
      'uid=1_4 textbox value="[secret site.password]"',
    );
    // A picture written to a file is the picture an answer carries, of a page that shows no
    // value (ADR-0235): the form was sent, and the field is empty. A file uploaded is read.
    const field = made.elements.get("1_4");
    if (field !== undefined) {
      field.value = "";
    }
    expect((await made.call("take_screenshot", { filePath: "shot.png" })).isError).toBe(false);
    expect((await made.call("upload_file", { uid: "1_4", filePath: "a.png" })).isError).toBe(false);
    expect(made.sent.slice(before).filter((line) => line.includes("FilePath"))).toEqual([]);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("takes no picture of a page that shows a value that went through it, and says what to do then (ADR-0235)", async () => {
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    const made = stage({
      tools: ["fill", "evaluate_script", "take_snapshot", "take_screenshot"],
    });
    const page: Page = { host: "accounts.example.com" };
    const code: Element = { page, value: "" };
    const token: Element = { page, words: PLAIN };
    made.elements.set("1_4", { page, value: "", password: true });
    made.elements.set("1_5", code);
    made.store.set("site.password", { value: VALUE, host: null });
    made.store.set("site.code", { value: key, host: null });
    const pictures = (): number =>
      made.sent.filter((line) => line.includes('"name":"take_screenshot"')).length;
    const asked = (): number =>
      made.sent.filter((line) => line.includes('"name":"evaluate_script"')).length;
    // Before any value, a picture is the program's alone: the page is asked nothing.
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    expect(asked()).toBe(0);
    // A password's field shows no text: the page is pictured, once it was asked what it shows.
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    const typing = asked();
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    expect(asked()).toBe(typing + 1);
    expect(pictures()).toBe(2);
    // A code typed into a field that shows its text is pictured by no call while it shows.
    await made.call("fill_secret", { uid: "1_5", name: "site.code", code: true });
    for (const args of [{}, { fullPage: true }, { uid: "1_4" }, { filePath: "shot.png" }]) {
      expect(await made.call("take_screenshot", args)).toMatchObject({
        isError: true,
        text: RELAY_WORDS.pictured(["site.code"]),
      });
    }
    expect(pictures()).toBe(2);
    // The form was sent, and the field shows nothing: the page is pictured again.
    code.value = "";
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    expect(pictures()).toBe(3);
    // A token kept from the words of a page, and the page still shows it.
    made.elements.set("1_9", token);
    await made.call("keep_secret", { uid: "1_9", name: "git.token" });
    expect((await made.call("take_screenshot", {})).text).toBe(RELAY_WORDS.pictured(["git.token"]));
    token.words = "Copied.";
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    // A call that waits for no answer takes no picture once a value went through.
    made.raw(
      JSON.stringify({ jsonrpc: "2.0", method: "tools/call", params: { name: "take_screenshot" } }),
    );
    expect(RELAY_WORDS.pictured(["a.b", "c.d"])).toContain("the secrets a.b, c.d");
    expect(RELAY_WORDS.pictured(["a.b"])).toContain("take_snapshot");
    await made.end();
    expect(pictures()).toBe(4);
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("takes no picture where whether the page shows a value cannot be read: no answer, more than is read, another site's frame where one went (ADR-0235)", async () => {
    const tools = ["fill", "evaluate_script", "take_snapshot", "take_screenshot"];
    // A page that does not answer what it shows, within the time a call has.
    // Typing asks the page twice; what it shows is the third question.
    const late = stage({ tools, callMs: 20, late: { after: 2, ms: 60 } });
    late.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "", password: true });
    late.store.set("site.password", { value: PLAIN, host: null });
    await late.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(await late.call("take_screenshot", {})).toMatchObject({
      isError: true,
      text: RELAY_WORDS.notPictured,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await late.end();
    expect(late.sent.some((line) => line.includes('"name":"take_screenshot"'))).toBe(false);

    // A page that shows more than is read.
    const long = stage({
      tools,
      top: { host: "accounts.example.com", text: "x".repeat(MAX_PICTURED_LENGTH + 1) },
    });
    long.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "", password: true });
    long.store.set("site.password", { value: PLAIN, host: null });
    await long.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect((await long.call("take_screenshot", {})).text).toBe(RELAY_WORDS.tooMuchToPicture);
    await long.end();

    // A frame of another site is read by no script of the page: one of a host where no value
    // went is pictured, one where a value went is not, while it is there.
    const top: Page = { host: "example.com" };
    const framed = stage({ tools, top });
    framed.elements.set("1_2", { page: top, value: "", password: true });
    framed.elements.set("1_3", {
      page: { host: "ads.example.net", above: ["https://example.com"] },
      words: "an ad",
    });
    const login: Element = {
      page: { host: "login.example.com", above: ["https://example.com"] },
      value: "",
      password: true,
    };
    framed.store.set("site.password", { value: PLAIN, host: null });
    framed.store.set("login.password", { value: VALUE, host: null });
    await framed.call("fill_secret", { uid: "1_2", name: "site.password" });
    expect((await framed.call("take_screenshot", {})).isError).toBe(false);
    framed.elements.set("1_8", login);
    expect((await framed.call("fill_secret", { uid: "1_8", name: "login.password" })).isError).toBe(
      false,
    );
    expect((await framed.call("take_screenshot", {})).text).toBe(
      RELAY_WORDS.framedPicture("login.example.com"),
    );
    framed.elements.delete("1_8");
    expect((await framed.call("take_screenshot", {})).isError).toBe(false);
    await framed.end();
    expect(leaked(framed, PLAIN)).toEqual([]);
    expect(leaked(framed, VALUE)).toEqual([]);
  });

  it("asks the page a picture is of, by the id the agent gave, and leaves a picture of no page to a program that needs one (ADR-0235)", async () => {
    const one: Page = { host: "accounts.example.com" };
    const two: Page = { host: "git.example" };
    const made = stage({
      paged: true,
      top: one,
      tools: ["list_pages", "fill", "evaluate_script", "take_snapshot", "take_screenshot"],
      pages: [
        { id: 1, page: one, selected: true },
        { id: 2, page: two },
      ],
    });
    made.elements.set("2_7", { page: two, tab: 2, value: "" });
    made.store.set("git.password", { value: VALUE, host: null });
    await made.call("fill_secret", { uid: "2_7", name: "git.password", pageId: 2 });
    // The page that shows the value is not pictured; the other one is.
    expect((await made.call("take_screenshot", { pageId: 2 })).text).toBe(
      RELAY_WORDS.pictured(["git.password"]),
    );
    expect((await made.call("take_screenshot", { pageId: 1 })).isError).toBe(false);
    const checks = made.sent.filter((line) => line.includes('"name":"evaluate_script"'));
    expect(checks.slice(-2).map((line) => JSON.parse(line).params.arguments.pageId)).toEqual([
      2, 1,
    ]);
    // Without a page, the program refuses the picture in its own words, and the page is asked nothing.
    const before = made.sent.filter((line) => line.includes('"name":"evaluate_script"')).length;
    const none = await made.call("take_screenshot", {});
    expect(none.isError).toBe(true);
    expect(none.text).toContain("pageId");
    expect(made.sent.filter((line) => line.includes('"name":"evaluate_script"')).length).toBe(
      before,
    );
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
  });

  it("passes on what the product sends that is no message as it came, and reads what it reads within bounds", async () => {
    const made = stage();
    made.raw("not json");
    made.raw("[1,2,3]");
    made.raw(`{"jsonrpc":"2.0","method":"x","params":${"[".repeat(5000)}`);
    made.raw(
      JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: "fill_secret" }),
    );
    made.raw(JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/call" }));
    made.raw(JSON.stringify({ jsonrpc: "2.0", id: 7, method: 9 }));
    const listed = await made.ask({ jsonrpc: "2.0", id: 8, method: "tools/list", params: [] });
    expect((listed.result as { tools: unknown[] }).tools).toHaveLength(7);
    // A later page of the list is the program's own, and is given no tool.
    const next = await made.ask({
      jsonrpc: "2.0",
      id: 9,
      method: "tools/list",
      params: { cursor: "2" },
    });
    expect((next.result as { tools: unknown[] }).tools).toHaveLength(5);
    await made.end();
    expect(made.sent.slice(0, 3)).toEqual([
      "not json",
      "[1,2,3]",
      `{"jsonrpc":"2.0","method":"x","params":${"[".repeat(5000)}`,
    ]);
  });
});

describe("what takes a value out of an answer", () => {
  it("takes it out in every way it is written, the longest first, and leaves the rest", () => {
    const scrub = createScrubber();
    expect(scrub.holds()).toBe(false);
    expect(scrub.text(`nothing yet: ${VALUE}`)).toBe(`nothing yet: ${VALUE}`);
    scrub.add(VALUE, "a.name");
    scrub.add(VALUE, "a.name");
    expect(scrub.holds()).toBe(true);
    for (const written of writings(VALUE)) {
      expect(scrub.text(`before ${written} after`), written).toBe("before [secret a.name] after");
    }
    expect(scrub.text(`${VALUE}${VALUE}`)).toBe("[secret a.name][secret a.name]");
    expect(scrub.text("nothing of it")).toBe("nothing of it");
    expect(
      scrub.message({
        a: [VALUE, 1, null, true, { [VALUE]: VALUE }],
        image: { type: "image", data: VALUE },
        blob: { mimeType: "application/octet-stream", blob: VALUE, name: VALUE },
      }),
    ).toEqual({
      a: ["[secret a.name]", 1, null, true, { "[secret a.name]": "[secret a.name]" }],
      // Bytes are no text, and are left as they are.
      image: { type: "image", data: VALUE },
      blob: { mimeType: "application/octet-stream", blob: VALUE, name: "[secret a.name]" },
    });
    // A key that names the prototype is a key like any other, and stays one.
    const odd: unknown = JSON.parse(`{"__proto__":${JSON.stringify(VALUE)}}`);
    expect(JSON.stringify(scrub.message(odd))).toBe('{"__proto__":"[secret a.name]"}');
    // A value inside another is taken out whole.
    const longer = createScrubber();
    longer.add("abcdef", "short");
    longer.add("abcdefghij", "long");
    expect(longer.text("abcdefghij abcdef")).toBe("[secret long] [secret short]");
    expect(() => scrub.message(JSON.parse(`${"[".repeat(600)}${"]".repeat(600)}`))).toThrow(
      RangeError,
    );
  });

  it("looks for a value in an answer as it came, never in a mark another value left, and counts what the marks add", () => {
    // A value that is one of a mark's words is not looked for in the marks of the values before
    // it: each mark stands as it was written.
    const scrub = createScrubber();
    scrub.add("abcdefghij", "one");
    scrub.add("secret", "two");
    expect(scrub.text("abcdefghij and a secret")).toBe("[secret one] and a [secret two]");
    expect(scrub.message({ said: "secret abcdefghij" })).toEqual({
      said: "[secret two] [secret one]",
    });
    // What the marks add to a message is counted as the places are found: a message they would
    // make longer by more than the room it is given is not gone through.
    const short = createScrubber();
    short.add("abcdef", "n");
    const said = { text: "abcdef ".repeat(100), more: ["abcdef"] };
    expect(() => short.message(said, 403)).toThrow(RangeError);
    expect(short.message(said, 404)).toEqual({
      text: "[secret n] ".repeat(100),
      more: ["[secret n]"],
    });
    // A value longer than its mark makes room for one shorter.
    short.add("abcdefghijklmnopqrstuvwxyz", "long");
    expect(() =>
      short.message({ a: "abcdefghijklmnopqrstuvwxyz", b: "abcdef abcdef" }, 0),
    ).not.toThrow();
  });

  it("looks for a value by the forms the runner takes out of a transcript: inside a longer run of base64, a line at a time, and without the space around it", () => {
    const scrub = createScrubber();
    scrub.add(PLAIN, "in.base64");
    // Carried with a name before it, as a header carries a sign-in: its first byte falls at
    // each of the three places of a run of base64.
    for (const before of ["", "u", "us", "user:"]) {
      const carried = Buffer.from(`${before}${PLAIN}:after`, "utf8").toString("base64");
      const shown = scrub.text(`Authorization: Basic ${carried}`);
      expect(shown, before).toContain("[secret in.base64]");
      // What is left of the run reads back to nothing of the value's middle.
      const left = shown.replace("Authorization: Basic ", "").replace("[secret in.base64]", "");
      expect(Buffer.from(left, "base64").toString("utf8")).not.toContain(PLAIN.slice(3, -3));
    }
    // A key of several lines is found a line at a time, as a page shows it, its first and its
    // last line left, which say nothing of it.
    const lines = ["first", "second", "third"].map((word) => `${word}-line-of-a-key-0123456789`);
    const edge = "-".repeat(5);
    const key = [`${edge}BEGIN A KEY${edge}`, ...lines, `${edge}END A KEY${edge}`].join(
      String.fromCodePoint(10),
    );
    scrub.add(`  ${key}${String.fromCodePoint(10)}`, "a.key");
    const page = scrub.text(`<pre>${edge}BEGIN A KEY${edge} ${lines.join(" ")}</pre> ${key}`);
    for (const line of lines) {
      expect(page).not.toContain(line);
    }
    expect(page).toContain(`${edge}BEGIN A KEY${edge} [secret a.key]`);
    // A value kept with a space after it is found as a field shows it, without.
    scrub.add(`${VALUE}  `, "spaced");
    expect(scrub.text(`value="${VALUE}"`)).not.toContain(VALUE);
  });
});
