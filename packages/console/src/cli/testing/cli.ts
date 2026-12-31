import { expect, onTestFinished } from "vitest";
import { idOf } from "../../testing/fixtures.js";
import { type CliIo, EXIT, runCli } from "../cli.js";
import type { CredentialStore, Credentials } from "../credentials.js";
import type { DirectorySettings, DirectoryStore } from "../directory.js";
import type { NoticeStore, VersionNotice } from "../notices.js";
import type { Listen, ServeHandler } from "../serve.js";
import { parseUnsent, type Unsent, unsentStoreOver } from "../unsent.js";
import { PERSON, WHEN } from "./board.js";

// The command against a console, a machine and stores that are all the test's: nothing here
// touches the network or a file. Neither this module nor `board.ts` loads the library of a
// pack's reads, so that a test may say who does (`pack.test.ts`).

export const ORIGIN = "https://console.test";
export const SIGNED_IN = {
  CONSOLE_URL: ORIGIN,
  CONSOLE_TOKEN: "cns_t_secret",
  CONSOLE_PROJECT: "web",
};
/** Signed in, and in no project: neither the directory nor the environment names one. */
export const UNBOUND = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" };
export const IN = "/api/v1/projects/web";
export const OPEN_RUNS = `GET ${IN}/runs?open=true&mine=true&brief=true`;

export interface Answer {
  readonly status?: number;
  readonly body?: unknown;
  /** A file in place of a body, and what its headers say of it. */
  readonly file?: Uint8Array;
  /** The headers of a file, or what an answer says in its headers beside the console's own. */
  readonly headers?: Readonly<Record<string, string>>;
}

/** What a console says of itself on every answer (ADR-0025); the fake says nothing unless told. */
export interface Says {
  readonly version?: string;
  readonly clientRange?: string;
  /** The test means the command to ask for what the table does not list, which is answered 404. */
  readonly unlisted?: boolean;
}

/** What every sending at a messenger asks the console first (ADR-0398): whether the words hold a secret. */
export const LOOKED_THROUGH = "POST /api/v1/agents/me/words";

/** What a sign-in asks last: the projects a checkout may be bound to, where there are none. */
export const NO_PROJECTS = { "GET /api/v1/projects": { body: { items: [] } } } as const;

/**
 * A console that answers from a table: one answer per route, or several in turn. A route the
 * table does not list is answered 404 and fails the test once it is over: a command that asked
 * for the wrong thing would otherwise read as one the console refused. Words it is asked to look
 * through hold no secret where the table says nothing else.
 */
export function fakeConsole(table: Record<string, Answer | Answer[]>, says: Says = {}) {
  const calls: { key: string; init: RequestInit | undefined; body: unknown }[] = [];
  const unlisted = new Set<string>();
  if (says.unlisted !== true) {
    onTestFinished(() => {
      if (unlisted.size > 0) {
        throw new Error(`asked of the console and not in its table: ${[...unlisted].join(", ")}`);
      }
    });
  }
  const headers = {
    "content-type": "application/json",
    ...(says.version === undefined ? {} : { "console-version": says.version }),
    ...(says.clientRange === undefined ? {} : { "console-client-range": says.clientRange }),
  };
  const fetch: CliIo["fetch"] = async (url, init) => {
    const key = `${init?.method ?? "GET"} ${url.replace(ORIGIN, "")}`;
    const raw = init?.body;
    calls.push({ key, init, body: typeof raw === "string" ? JSON.parse(raw) : undefined });
    const entry = table[key] ?? (key === LOOKED_THROUGH ? { body: { held: [] } } : undefined);
    const answer = Array.isArray(entry) ? (entry.length > 1 ? entry.shift() : entry[0]) : entry;
    if (answer === undefined) {
      unlisted.add(key);
      return new Response(
        JSON.stringify({ error: { code: "not_found", message: "Nothing here." } }),
        { status: 404, headers },
      );
    }
    if (answer.file !== undefined) {
      return new Response(new Uint8Array(answer.file), { headers: { ...answer.headers } });
    }
    return new Response(answer.body === undefined ? null : JSON.stringify(counted(answer.body)), {
      status: answer.status ?? 200,
      headers: { ...headers, ...answer.headers },
    });
  };
  return {
    fetch,
    calls,
    /** Runs the command against this console, as `cliAt` does. */
    cli: (args: string | readonly string[], over?: Ran) => cliAt(fetch, args, over),
    /**
     * Runs words the command refuses, with a code of its own where `exit` says one: it says why,
     * prints nothing on standard output, or what `prints` says stands there before the refusal,
     * and changes nothing where the words are what is wrong.
     */
    refuses: async (
      args: string | readonly string[],
      says: string | RegExp,
      { prints, ...over }: Ran & { readonly prints?: string } = {},
    ) => {
      const before = calls.length;
      const { out, err } = await cliAt(fetch, args, { exit: EXIT.usage, ...over });
      expect(err()).toMatch(says);
      expect(out()).toMatch(prints ?? /^$/);
      if (over.exit === undefined) {
        const asked = calls.slice(before).map((call) => call.key);
        expect(asked.filter((key) => !key.startsWith("GET "))).toEqual([]);
      }
    },
  };
}

/** What a run of the command is given beside its words, and the code it is held to end with. */
type Ran = Partial<CliIo> & { readonly exit?: number };

/**
 * The words of a line as a shell hands them over: what stands between double quotes is one. A
 * word that holds a quote itself is no word of a line, and is given in a list.
 */
function wordsOf(line: string): string[] {
  if (line.split('"').length % 2 === 0) {
    throw new Error(`a quote in the line is not closed: ${line}`);
  }
  return [...line.matchAll(/"([^"]*)"(?=\s|$)|[^\s"]+/g)].map(([word, quoted]) => quoted ?? word);
}

/**
 * Runs the command once against a console, signed in and in the project `web` unless the test
 * says who is, and holds the code it ends with: 0 unless `exit` says another. A run that ends
 * otherwise fails the test with the words that were typed and what was printed.
 */
export async function cliAt(
  fetch: CliIo["fetch"],
  args: string | readonly string[],
  { exit = EXIT.ok, ...over }: Ran = {},
) {
  const typed = typeof args === "string" ? wordsOf(args) : args;
  const signedIn = over.env === undefined && over.store === undefined ? { env: SIGNED_IN } : {};
  const { io, out, err } = harness({ ...signedIn, ...over, fetch });
  const ended = await runCli(typed, io);
  expect(ended, `console ${typed.join(" ")}\n${err()}${out()}`).toBe(exit);
  return { out, err };
}

/** A refusal as the console answers one. */
export const refusalOf = (status: number, code: string, message: string) => ({
  status,
  body: { error: { code, message } },
});

/** A file as the console sends one, its name in the header a download has it in. */
export const fileOf = (
  file: Uint8Array,
  contentType: string,
  disposition: string,
  headers?: Readonly<Record<string, string>>,
) => ({
  file,
  headers: { "content-type": contentType, "content-disposition": disposition, ...headers },
});

/** The one page of a listing that ends there. */
export const pageOf = (...items: unknown[]) => ({ body: { more: false, items } });

/** Whom a login or a handle finds. */
export const peopleOf = (...items: unknown[]) => ({
  body: { items, listed: [], organization: null },
});

/** What the console answers of what it does not have: for what a test asks for in vain. */
export const MISSING = refusalOf(404, "not_found", "Nothing here.");

/** What an account that listens nowhere, that took no turn, and whose plate is empty is answered. */
export const NO_LISTENS: Answer = { body: { items: [], revision: 0 } };
/** An account that keeps no wake for later, as the console answers it. */
export const NO_WAKES: Answer = { body: { items: [] } };
export const NO_TURNS: Answer = {
  body: { items: [], more: false, since: WHEN, conversation: null },
};
export const NO_WORK: Answer = { body: { tasks: [], closed: [], reviews: [], decisions: [] } };

/**
 * A page of a list as the console answers one: with how many the listing holds, and of a run how
 * many reports it has, which is what stands here where a test says no other number.
 */
export function counted(body: unknown): unknown {
  const page = body as Readonly<Record<"items" | "more" | "open", unknown>> | null;
  if (!Array.isArray(page?.items) || (page.more ?? page.open) === undefined) {
    return body;
  }
  const items = page.items.map((item) =>
    Array.isArray(item?.reports) ? { reportCount: item.reports.length, ...item } : item,
  );
  return { total: items.length, ...page, items };
}

/**
 * The listing an agent command reads first, to find its account by handle or by login: an
 * account a handle, each signing in as `acme-<handle>` and supervised by whoever asks.
 */
export const accounts = (...handles: string[]) => ({
  "GET /api/v1/agents": {
    body: {
      items: handles.map((handle, at) => ({
        person: {
          ...PERSON,
          id: idOf(900 + at),
          login: `acme-${handle}`,
          kind: "agent",
          handle,
        },
        manager: null,
        supervised: true,
        state: null,
        runner: null,
      })),
    },
  },
});

export function memoryStore(initial?: Credentials) {
  let kept = initial;
  const store: CredentialStore = {
    async load() {
      return kept;
    },
    async save(credentials) {
      kept = credentials;
      return "/home/alice/.config/skillcdn-console/credentials.json";
    },
    async clear() {
      kept = undefined;
    },
  };
  return { store, kept: () => kept };
}

/** One login kept, at a console, as its default. */
export function one(url: string, token: string, account = "alice"): Credentials {
  return {
    default: url,
    logins: [{ url, account, token, agent: undefined, since: undefined }],
  };
}

/** Another console, the default of a machine that knows two. */
export const OTHER = "https://other.test";

/**
 * A machine where a command typed without a flag goes elsewhere: another console is the default,
 * and at `ORIGIN` two accounts are signed in, alice with the token of `SIGNED_IN`. What is said
 * to run next at `ORIGIN` as one of them names both.
 */
export const TWO_CONSOLES: Credentials = {
  default: OTHER,
  logins: [...one(OTHER, "cns_t_other", "carol").logins, ...twoAccounts("alice").logins],
};

/** Two accounts at `ORIGIN`, the default: one with the token of `SIGNED_IN`, and bob. */
export function twoAccounts(account: string): Credentials {
  const first = one(ORIGIN, SIGNED_IN.CONSOLE_TOKEN, account);
  return { ...first, logins: [...first.logins, ...one(ORIGIN, "cns_t_bob", "bob").logins] };
}

export function memoryNotices(initial?: VersionNotice) {
  let kept = initial;
  const store: NoticeStore = {
    async load() {
      return kept;
    },
    async save(notice) {
      kept = notice;
    },
  };
  return { store, kept: () => kept };
}

/**
 * The words a sending did not send, kept in memory: one text a place, by console, account and
 * place, under the rules of the command's own file (`unsentStoreOver`), and read as that file is:
 * a mark a test wrote for another conversation than its place's is nothing kept.
 */
export function memoryUnsent() {
  const kept = new Map<string, Unsent>();
  const store = unsentStoreOver(
    async () =>
      parseUnsent({
        unsent: [...kept].map(([place, unsent]) => {
          const [url, account, key] = JSON.parse(place) as string[];
          return { url, account, key, ...unsent };
        }),
      }),
    async (entries) => {
      kept.clear();
      for (const { url, account, key, ...unsent } of entries) {
        kept.set(JSON.stringify([url, account, key]), unsent);
      }
    },
  );
  return { store, kept };
}

export function memoryDirectory(initial?: DirectorySettings) {
  let kept = initial;
  const store: DirectoryStore = {
    async load() {
      return kept;
    },
    async save(settings) {
      kept = settings;
      return "/work/app/.skillcdn-console.json";
    },
  };
  return { store, kept: () => kept };
}

export function harness(overrides: Partial<CliIo> & { readonly fetch: CliIo["fetch"] }) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    env: {},
    stdout: (text) => {
      out.push(text);
    },
    stderr: (text) => {
      err.push(text);
    },
    readStdin: async () => "",
    readFile: async () => {
      throw new Error("no files here");
    },
    readBytes: async () => {
      throw new Error("no files here");
    },
    writeBytes: async () => {
      throw new Error("nowhere to write");
    },
    store: memoryStore().store,
    directory: memoryDirectory().store,
    sleep: async () => undefined,
    now: () => 0,
    // The fakes here say what version they like: the command's floor stands aside unless a test sets it.
    consoleAtLeast: "0.0.0",
    ...overrides,
  };
  return { io, out: () => out.join(""), err: () => err.join("") };
}

/** Where the command writes files: what was written, and where each is said to be. */
export function memoryFiles(at = "/work/app") {
  const written: { path: string; name: string; bytes: Uint8Array; keep: boolean | undefined }[] =
    [];
  const writeBytes: CliIo["writeBytes"] = async (path, bytes, name, options) => {
    written.push({ path, name, bytes, keep: options?.keep });
    return `${at}/${path}`;
  };
  return { written, writeBytes };
}

/** A `serve` that is run and held: its handler once it listens, and the way to stop it. */
export function heldServe() {
  let close: () => void = () => undefined;
  let ready: (handler: ServeHandler) => void = () => undefined;
  const handler = new Promise<ServeHandler>((resolve) => {
    ready = resolve;
  });
  const listen: Listen = async (handlerFor, port) => {
    ready(handlerFor(port));
    return {
      url: `http://127.0.0.1:${port}/`,
      closed: new Promise<void>((done) => {
        close = done;
      }),
      close: async () => close(),
    };
  };
  return { handler, listen, stop: () => close() };
}
