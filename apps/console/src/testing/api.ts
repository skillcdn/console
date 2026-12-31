import {
  CLAIM_PATH,
  connectPath,
  type ProviderKey,
  REST_ROUTES,
  restAgentSchema,
  restClaimSchema,
  restConnectionSchema,
  restErrorSchema,
  restEventsSchema,
  restMeSchema,
  restTaskSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll } from "vitest";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { BoardWakes } from "../jobs/board-wakes.js";
import type { Clock } from "../ports/clock.js";
import { createHarness, type Harness, type HarnessOptions, SIGN_IN_URL } from "./harness.js";

// Test support: a test file's board, and the requests every one of them makes of it. Not compiled.

/** A harness on a database of the test file's own. */
export interface Board extends Harness {
  readonly testDatabase: TestDatabase;
}

/** What a `beforeAll` makes, named before it is there: what is asked of it is asked of the one made. */
export function lazily<T extends object>(made: () => T | undefined): T {
  return new Proxy({} as T, {
    get: (_, key) => {
      const one = made();
      if (one === undefined) {
        throw new Error(
          "the board is made before the first test: ask it in one, or in a beforeAll",
        );
      }
      return one[key as keyof T];
    },
  });
}

/**
 * The harness of a test file: made on a database of its own before the first test, closed after
 * the last, and the database dropped. `url` is TEST_DATABASE_URL, the tests' own server when it
 * is not set. A file names it once, at its top; `options` as a function is given the database,
 * for what is built on it.
 */
export function boardOf(
  url: string | undefined,
  options: HarnessOptions | ((testDatabase: TestDatabase) => HarnessOptions) = {},
): Board {
  let testDatabase: TestDatabase | undefined;
  let board: Board | undefined;
  beforeAll(async () => {
    testDatabase = await createTestDatabase(url ?? DEV_DATABASE_URL);
    const harness = createHarness(
      testDatabase,
      typeof options === "function" ? options(testDatabase) : options,
    );
    board = Object.assign(harness, { testDatabase });
  });
  afterAll(async () => {
    await board?.close();
    await testDatabase?.drop();
  });
  return lazily(() => board);
}

/**
 * Whom a request is made as: the cookie of a session, which a write carries from the console's
 * own pages as a browser's does; or headers as they are, a token's (`bearer`), a cookie's with
 * no origin, or none at all, which is nobody.
 */
export type As = string | Readonly<Record<string, string>>;

/** For a body that is no JSON, or a request on another harness. */
export const JSON_HEADERS = { "content-type": "application/json" };
export const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
export const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });

/** A schema of the API's, as much of one as reads an answer. */
interface Schema<T> {
  parse(data: unknown): T;
}

/** The code of a refusal. */
export const errorOf = async (response: Response): Promise<string> =>
  restErrorSchema.parse(await response.json()).error.code;

/** An answer as its schema reads it; one that refused, or came with another status, says what it said. */
export async function answerOf<T>(
  schema: Schema<T>,
  response: Response,
  status?: number,
): Promise<T> {
  const text = await response.text();
  if (status === undefined ? !response.ok : response.status !== status) {
    throw new Error(`the console answered ${response.status}: ${text}`);
  }
  return schema.parse(JSON.parse(text));
}

/** A form as a page sends one: its files under `file`, and its other parts, one that is no text as JSON. */
export function formOf(
  parts: Readonly<Record<string, unknown>>,
  files: readonly {
    readonly name: string;
    readonly type: string;
    readonly bytes: Uint8Array | string;
  }[] = [],
): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(parts)) {
    form.set(name, typeof value === "string" ? value : JSON.stringify(value));
  }
  for (const { name, type, bytes } of files) {
    form.append("file", new File([bytes], name, { type }), name);
  }
  return form;
}

/** The requests of a test file, on its board. */
export function apiOf(h: Pick<Harness, "request" | "signIn">) {
  const get = (as: As, path: string): Promise<Response> =>
    h.request(path, { headers: typeof as === "string" ? { cookie: as } : as });
  /** A write; its body goes as JSON, or as the form it is. */
  const send = (as: As, method: string, path: string, body?: unknown): Promise<Response> => {
    const headers = typeof as === "string" ? fromPages(as) : as;
    if (body === undefined || body instanceof FormData) {
      return h.request(path, { method, headers, ...(body === undefined ? {} : { body }) });
    }
    return h.request(path, {
      method,
      headers: { ...headers, ...JSON_HEADERS },
      body: JSON.stringify(body),
    });
  };
  /** What is read, by its schema. */
  const readAs = async <T>(schema: Schema<T>, as: As, path: string) =>
    answerOf(schema, await get(as, path), 200);
  /** What a write answers, by its schema, and by its status where the test holds one. */
  const sendAs = async <T>(
    schema: Schema<T>,
    as: As,
    method: string,
    path: string,
    body?: unknown,
    status?: number,
  ) => answerOf(schema, await send(as, method, path, body), status);
  const meOf = (as: As) => readAs(restMeSchema, as, REST_ROUTES.me);
  const personOf = async (as: As) => {
    const { person } = await meOf(as);
    if (person === null) {
      throw new Error("the request carries nobody's session");
    }
    return person;
  };
  const idOf = async (as: As): Promise<string> => (await personOf(as)).id;
  /** What an agent account's own command presents, signed in as the account itself. */
  const commandOf = async (cookie: string): Promise<string> => {
    const connection = await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "console",
      as: "self",
    });
    await send(cookie, "POST", connectPath(connection.code, "approve"));
    const claim = await sendAs(restClaimSchema, {}, "POST", CLAIM_PATH, {
      secret: connection.secret,
    });
    if (claim.status !== "signed_in") {
      throw new Error("the command was not signed in");
    }
    return claim.secret;
  };
  /** A token a person makes for an agent of theirs. */
  const tokenOf = async (as: As, name: string): Promise<string> =>
    (await sendAs(restTokenCreatedSchema, as, "POST", REST_ROUTES.tokens, { name }, 201)).secret;
  /** An agent account that `by` makes, by its login at a provider, the git host when left out. */
  const makeAgent = async (
    by: As,
    account: {
      readonly login: string;
      readonly handle: string;
      readonly name: string;
      readonly host?: ProviderKey;
      readonly title?: string;
      readonly managerId?: string;
    },
  ): Promise<string> =>
    (await sendAs(restAgentSchema, by, "POST", REST_ROUTES.agents, { host: "gh", ...account }, 201))
      .person.id;
  return { get, send, readAs, sendAs, meOf, personOf, idOf, commandOf, tokenOf, makeAgent };
}

/** What the tests of a project's board ask for again and again, of that project unless one says another. */
export function workIn(h: Pick<Harness, "request" | "signIn">, project: string) {
  const { readAs, sendAs } = apiOf(h);
  return {
    createTask: (as: As, body: unknown, at = project) =>
      sendAs(restTaskSchema, as, "POST", `${at}/tasks`, body, 201),
    /** The newest event, read from the end: a project's feed grows past one page over a file's tests. */
    latestEventIn: async (as: As, at = project) =>
      (await readAs(restEventsSchema, as, `${at}/events?latest=true&limit=1`)).items.at(-1)?.id ??
      0,
  };
}

/** The job that wakes the accounts and writes the notifications, on a board's database, by its clock, in a process that has run for long. */
export const wakesOf = (
  h: Pick<Harness, "database">,
  clock: Clock,
  options: Partial<ConstructorParameters<typeof BoardWakes>[0]> = {},
): BoardWakes =>
  new BoardWakes({
    database: h.database,
    workspaceId: async () =>
      (await ensureWorkspace(h.database, { name: "Acme", now: clock.now(), rename: false })).id,
    clock,
    logger: pino({ level: "silent" }),
    upForMs: () => Number.POSITIVE_INFINITY,
    ...options,
  });

/** Reads a stream of server-sent events a chunk at a time and hands back what it has carried so far. */
export function tail(response: Response) {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    throw new Error("no body to read");
  }
  const decoder = new TextDecoder();
  let text = "";
  let ended = false;
  return {
    /** Waits until the stream has carried `predicate` true, or it ended, or the deadline passes. */
    async until(predicate: (text: string) => boolean, timeoutMs = 5000): Promise<string> {
      const deadline = Date.now() + timeoutMs;
      while (!predicate(text) && !ended) {
        if (Date.now() > deadline) {
          throw new Error(`the stream did not carry what was waited for:\n${text}`);
        }
        const { done, value, timedOut } = await Promise.race([
          reader.read().then((read) => ({ ...read, timedOut: false })),
          new Promise<{ done: true; value: undefined; timedOut: true }>((resolve) =>
            setTimeout(
              () => resolve({ done: true, value: undefined, timedOut: true }),
              deadline - Date.now(),
            ),
          ),
        ]);
        if (value !== undefined) {
          text += decoder.decode(value, { stream: true });
        } else if (done) {
          ended = !timedOut;
          break;
        }
      }
      return text;
    },
    cancel: () => reader.cancel(),
    /** Whether the server ended the stream, as against the deadline passing. */
    get ended() {
      return ended;
    },
  };
}
