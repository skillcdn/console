import { runInNewContext } from "node:vm";
import { type FramedAt, RelayRefusal, type RelayStore, relayBrowser } from "../browser-relay.js";
import type { AskFraming } from "../framing.js";
import type { Child } from "../types.js";

// The relay before an agent account's browser (ADR-0207, ADR-0208), against a program that is
// played here: it speaks the protocol, and runs the scripts the relay hands it in pages that
// are made up, an honest one and ones made to be taken for another. What these tests hold
// above all: a value that went through the relay is in nothing the product reads, and is sent
// to no page of another host than its own.

export type Json = Record<string, unknown>;

/** How the played store says a supervisor is asked for a sign-in (ADR-0331). */
export const asksOf = (name: string, { host, within }: FramedAt) => ({
  link: `<link ${name} ${host} ${within}>`,
  command: `<approve ${name} ${host} ${within}>`,
});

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
export interface Page {
  readonly host: string;
  /** How it came, `https:` where left out. */
  readonly protocol?: string;
  /** Its address after the host, `/` where left out. */
  readonly path?: string;
  /**
   * The origins of the pages around a frame, the nearest first, as the browser lists them: none
   * for a page of its own, where left out; `null` for a browser that keeps no such list.
   */
  above?: readonly string[] | null;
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
export interface Element {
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
export const VALUE = ["Zx", "9", '"', "\\", "&", "<", " ", "é", "#", "tail"].join("");
export const PLAIN = ["plain", "0", "value", "7"].join("-");
/** A value of one line and a hundred and fifty characters, no part of it twice. */
export const LONG = Array.from({ length: 30 }, (_, at) => `q${String(at).padStart(2, "0")}z-`).join(
  "",
);
export const writings = (value: string): string[] => [
  value,
  JSON.stringify(value).slice(1, -1),
  encodeURIComponent(value),
  encodeURIComponent(value).replaceAll("%20", "+"),
  Buffer.from(value, "utf8").toString("base64"),
  Buffer.from(value, "utf8").toString("base64url"),
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
];

export interface Stage {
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
  /** What the program answers a tool of its own in the place of what it would, where it answers something: a result, or an `error` as the protocol has one. */
  answers?: ((name: string, nth: number) => Json | undefined) | undefined;
  /** The page goes on to another, in the place of the one that was open. */
  goes(page: Page): void;
}

export function stage(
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
    /** The longest line the relay reads; its own bound where left out. */
    readonly lineLength?: number;
    /** The relay's line for the server's instructions. */
    readonly instructions?: string;
    /** The program's own instructions, in what it answers to `initialize`. */
    readonly programInstructions?: string;
    /** The folder the relay was started in, as a `file:` address; none where left out. */
    readonly desk?: string;
    /** What a frame's own service answers of who may hold it; no service is asked where left out. */
    readonly framing?: AskFraming;
    /**
     * What a supervisor approved for the account; what is put in later is found too. A refusal
     * is what the store answers where the console could not be asked.
     */
    readonly approved?: readonly (FramedAt & { readonly name: string })[] | RelayRefusal;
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
    href: `${page.protocol ?? "https:"}//${host}${page.path ?? "/"}`,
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
    const instead = made.answers?.(String(call.name), nth);
    if (instead !== undefined) {
      program.push(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          ...("error" in instead ? instead : { result: instead }),
        }),
      );
      return;
    }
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
    async approved(name) {
      storeCalls.push(`approved ${name}`);
      const approved = options.approved ?? [];
      if (approved instanceof RelayRefusal) {
        throw approved;
      }
      return approved.filter((one) => one.name === name);
    },
    async asks(name, at) {
      storeCalls.push(`asks ${name}`);
      return asksOf(name, at);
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
  let drawn = 0;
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
    random: () => {
      drawn = (drawn + 0.618) % 1;
      return drawn;
    },
    callMs: options.callMs,
    endMs: options.endMs,
    lineLength: options.lineLength,
    instructions: options.instructions,
    desk: options.desk,
    framing: options.framing,
  });
  made.ended = ended;
  return made;
}

/** Whether anything the product read holds a value, in any way of writing it. */
export const leaked = (made: Stage, value: string): string[] =>
  made.read.filter((line) => writings(value).some((written) => line.includes(written)));
/** Whether the program was ever sent a value. */
export const handed = (made: Stage, value: string): boolean =>
  made.sent.some((line) => writings(value).some((written) => line.includes(written)));
