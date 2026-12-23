import { onTestFinished } from "vitest";
import { idOf } from "../../testing/fixtures.js";
import type { CliIo } from "../cli.js";
import type { CredentialStore, Credentials } from "../credentials.js";
import type { DirectorySettings, DirectoryStore } from "../directory.js";
import type { NoticeStore, VersionNotice } from "../notices.js";
import type { Unsent, UnsentPlace, UnsentStore } from "../unsent.js";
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
export const IN = "/api/v1/projects/web";
export const OPEN_RUNS = `GET ${IN}/runs?open=true&mine=true&brief=true`;

export interface Answer {
  readonly status?: number;
  readonly body?: unknown;
}

/** What a console says of itself on every answer (ADR-0025); the fake says nothing unless told. */
export interface Says {
  readonly version?: string;
  readonly clientRange?: string;
  /** The test means the command to ask for what the table does not list, which is answered 404. */
  readonly unlisted?: boolean;
}

/**
 * A console that answers from a table: one answer per route, or several in turn. A route the
 * table does not list is answered 404 and fails the test once it is over: a command that asked
 * for the wrong thing would otherwise read as one the console refused.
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
    const entry = table[key];
    const answer = Array.isArray(entry) ? (entry.length > 1 ? entry.shift() : entry[0]) : entry;
    if (answer === undefined) {
      unlisted.add(key);
      return new Response(
        JSON.stringify({ error: { code: "not_found", message: "Nothing here." } }),
        { status: 404, headers },
      );
    }
    return new Response(answer.body === undefined ? null : JSON.stringify(counted(answer.body)), {
      status: answer.status ?? 200,
      headers,
    });
  };
  return { fetch, calls };
}

/** What the console answers of what it does not have: for what a test asks for in vain. */
export const MISSING: Answer = {
  status: 404,
  body: { error: { code: "not_found", message: "Nothing here." } },
};

/** What an account that listens nowhere, that took no turn, and whose plate is empty is answered. */
export const NO_LISTENS: Answer = { body: { items: [], revision: 0 } };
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

/** The words a sending did not send, kept in memory: one text a place, by console, account and place. */
export function memoryUnsent() {
  const kept = new Map<string, Unsent>();
  const of = (place: UnsentPlace): string => JSON.stringify([place.url, place.account, place.key]);
  const store: UnsentStore = {
    async load(place) {
      return kept.get(of(place));
    },
    async save(place, unsent) {
      kept.set(of(place), unsent);
      return true;
    },
    async remove(place) {
      kept.delete(of(place));
      return true;
    },
  };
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
