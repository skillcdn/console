import { describe, expect, it, onTestFinished, vi } from "vitest";
import { VERSION_HEADER } from "../compat.js";
import { notificationSettingsOf } from "../notifications.js";
import { CONSOLES_ANSWER_BYTES } from "../runner/consoles.js";
import { idOf } from "../testing/fixtures.js";
import { EXIT } from "./cli.js";
import type { Credentials } from "./credentials.js";
import type { RunnerHost } from "./runner-host.js";
import { ME, PERSON } from "./testing/board.js";
import {
  type Answer,
  cliAt,
  fakeConsole,
  memoryDirectory,
  memoryStore,
  NO_LISTENS,
  ORIGIN,
} from "./testing/cli.js";

// An agent account that is signed in at another console too (ADR-0394): whose sign-in its runner
// asks which console with, and the word of its own that has one asked nothing.

const OTHER = "https://console.example:8443";
const TOKENS = { home: "a".repeat(32), other: "b".repeat(32) };
const MIRA = {
  ...ME,
  person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
  agent: null,
  session: { kind: "command", name: "console on mac-mini" },
};
const login = (url: string, account: string, token: string) => ({
  url,
  account,
  token,
  agent: undefined,
  since: "2030-12-01T08:00:00.000Z",
});
/** What a person who chose nothing is told of. */
const PERSONS = notificationSettingsOf("person", undefined);
const signedIn = (...others: ReturnType<typeof login>[]): Credentials => ({
  default: ORIGIN,
  logins: [login(ORIGIN, "acme-mira", TOKENS.home), ...others],
});

describe("the runner of an account that is signed in at another console (ADR-0394)", () => {
  const host = (over: Partial<RunnerHost>): RunnerHost => ({
    cwd: "/home/mira/desk",
    spawn: () => {
      throw new Error("nothing is started here");
    },
    os: "Darwin 24.1.0",
    user: "mira",
    readText: async () => undefined,
    writePrivate: async () => undefined,
    replacePrivate: async () => undefined,
    remove: async () => undefined,
    socket: () => {
      throw new Error("no socket is opened here");
    },
    untilStopped: () => new Promise(() => undefined),
    random: () => 0.5,
    ...over,
  });

  const STARTED = Date.UTC(2031, 0, 1, 9);
  /** A runner of Mira's with these sign-ins, stopped once `until` says so of a request, by a clock the test moves on. */
  const runs = async (
    store: Credentials,
    until: (one: { readonly url: string; readonly at: number }) => boolean,
    answers?: () => Response,
  ) => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
      now: STARTED,
    });
    try {
      return await runsBy(store, until, answers);
    } finally {
      vi.useRealTimers();
    }
  };
  const runsBy = async (
    store: Credentials,
    until: (one: { readonly url: string; readonly at: number }) => boolean,
    /** What the other console answers everything with, where a test says. */
    answers?: () => Response,
  ) => {
    const raised: unknown[] = [];
    const home = fakeConsole(
      {
        "GET /api/v1/me": { body: MIRA },
        "GET /api/v1/agents/me/secrets": { body: { items: [] } },
        "GET /api/v1/agents/me/listens": NO_LISTENS,
        "GET /api/v1/agents/me/settings": {
          body: { settings: {}, revision: 0, moved: true, updatedAt: null },
        },
        "PUT /api/v1/agents/me/runner": {
          body: {
            latest: 0,
            delivered: 0,
            settings: { model: null, effort: null },
            state: "running",
            listens: 0,
          },
        },
      },
      { unlisted: true, version: "0.9.0" },
    );
    // A console that says it is far newer than this command, on every answer.
    const other = fakeConsole(
      {
        "GET /api/v1/me": {
          body: { ...ME, notifications: { unread: 1 } },
        },
        "GET /api/v1/notifications/settings": {
          body: { ...PERSONS, defaults: PERSONS.kinds },
        },
        "GET /api/v1/notifications?unread=true&limit=50": {
          body: {
            items: [
              {
                id: idOf(161),
                kind: "review",
                followed: false,
                readAt: null,
                // After the runner first asked there: what waits from before is a number alone.
                createdAt: new Date(STARTED + 20 * 60_000).toISOString(),
                event: {
                  id: 7,
                  kind: "review.asked",
                  actor: null,
                  agent: null,
                  projectId: null,
                  taskId: null,
                  decisionId: null,
                  runId: null,
                  documentId: null,
                  goalId: null,
                  plugin: null,
                  via: null,
                  data: {},
                  createdAt: "2030-12-31T08:00:00.000Z",
                },
                project: null,
              },
            ],
            more: false,
            total: 1,
            unread: 1,
          },
        },
      },
      { unlisted: true, version: "99.0.0" },
    );
    const asked: { readonly url: string; readonly at: number; readonly as: string | null }[] = [];
    const stop = Promise.withResolvers<void>();
    const running = cliAt(
      async (url, init) => {
        asked.push({
          url,
          at: Date.now() - STARTED,
          as: new Headers(init?.headers).get("authorization"),
        });
        if (asked.some(until)) {
          stop.resolve();
        }
        if (url.startsWith(OTHER)) {
          return answers?.() ?? other.fetch(url.replace(OTHER, ORIGIN), init);
        }
        if (init?.method === "POST" && url === `${ORIGIN}/api/v1/agents/me/signals`) {
          raised.push(JSON.parse(String(init.body)));
        }
        return home.fetch(url, init);
      },
      "runner --account acme-mira",
      {
        store: memoryStore(store).store,
        version: "0.9.0",
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        runner: host({ untilStopped: () => stop.promise }),
      },
    );
    let over = false;
    void running.then(
      () => {
        over = true;
      },
      () => {
        over = true;
      },
    );
    while (!over && Date.now() - STARTED < 3 * 3_600_000) {
      await vi.advanceTimersByTimeAsync(5_000);
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(over, "the runner stopped once it was told to").toBe(true);
    return { asked, raised, out: (await running).out() };
  };

  it("asks each console with the sign-in it gave and no other, and takes nothing of another's version for its own's", async () => {
    const { asked, raised, out } = await runs(
      signedIn(login(OTHER, "octomira", TOKENS.other)),
      ({ url }) => url === `${ORIGIN}/api/v1/agents/me/signals`,
    );
    expect(new Set(asked.map(({ url, as }) => `${new URL(url).origin} ${as}`))).toEqual(
      new Set([`${ORIGIN} Bearer ${TOKENS.home}`, `${OTHER} Bearer ${TOKENS.other}`]),
    );
    // What it raises is raised at home, in words of its own.
    expect(raised).toMatchObject([
      { kind: "wake", source: "messenger", key: "consoles:notifications" },
    ]);
    expect(JSON.stringify(raised)).toContain(
      `console notifications --unread --url ${OTHER} --account octomira`,
    );
    // The other says it is a version far newer: this runner neither installs it nor says so.
    expect(out).not.toContain("99.0.0");
  });

  it("reads no more of another console's answer than its bound, of one that refuses a request as one too many either", async () => {
    const CHUNK = 64 * 1024;
    let sent = 0;
    // It does not end, but for the test's own sake: a hundred times what is read of an answer.
    const endless = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull: (body) => {
            sent += CHUNK;
            body.enqueue(new Uint8Array(CHUNK).fill(32));
            if (sent > 100 * CONSOLES_ANSWER_BYTES) {
              body.close();
            }
          },
        }),
        { status: 429, headers: { "retry-after": "1", [VERSION_HEADER]: "0.9.0" } },
      );
    let answered = 0;
    await runs(
      signedIn(login(OTHER, "octomira", TOKENS.other)),
      ({ at }) => answered > 0 && at > 10 * 60_000,
      () => {
        answered += 1;
        return endless();
      },
    );
    expect(sent).toBeGreaterThan(0);
    expect(sent / answered).toBeLessThan(2 * CONSOLES_ANSWER_BYTES);
  });

  it("waits for no console that says to ask again in a day: the others are asked as before", async () => {
    const THIRD = "https://third.example";
    // The platform's own timeouts go by no clock a test moves.
    const timeouts = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const late = new AbortController();
      setTimeout(() => late.abort(new DOMException("late", "TimeoutError")), ms);
      return late.signal;
    });
    onTestFinished(() => timeouts.mockRestore());
    const { asked } = await runs(
      signedIn(login(OTHER, "octomira", TOKENS.other), login(THIRD, "octomira", "d".repeat(32))),
      ({ at }) => at > 40 * 60_000,
      () =>
        new Response(JSON.stringify({ error: { code: "request.limited", message: "Too many." } }), {
          status: 429,
          headers: { "retry-after": "86400", [VERSION_HEADER]: "0.9.0" },
        }),
    );
    const thirds = asked.filter(({ url }) => url === `${THIRD}/api/v1/me`);
    expect(thirds.length).toBeGreaterThan(3);
  });

  it("asks no other console from a folder that keeps the sign-ins of more accounts than its own, and says so once", async () => {
    const { asked, out } = await runs(
      signedIn(login(ORIGIN, "alice", "c".repeat(32)), login(OTHER, "octomira", TOKENS.other)),
      ({ at }) => at > 30 * 60_000,
    );
    expect(asked.filter(({ url }) => url.startsWith(OTHER))).toEqual([]);
    expect(out.split("are not asked what they have for it")).toHaveLength(2);
  });
});

describe("an account's own command in a folder bound to another console (ADR-0394)", () => {
  const SECRETS = "GET /api/v1/agents/me/secrets";
  const OFFERS = "GET /api/v1/agents/me/secret-offers";
  /** Runs a line in that folder: where it was asked, and with whose sign-in. */
  const there = async (
    line: string,
    logins: Credentials["logins"],
    exit: number = EXIT.ok,
    env: Readonly<Record<string, string>> = {},
  ) => {
    const asked: string[] = [];
    const { fetch } = fakeConsole(
      {
        "GET /api/v1/me": { body: MIRA },
        [SECRETS]: { body: { items: [] } },
        [OFFERS]: { body: { items: [] } },
        "GET /api/v1/agents/me/settings": {
          body: { settings: {}, revision: 0, moved: true, updatedAt: null },
        },
      },
      { unlisted: true },
    );
    const run = await cliAt(
      async (url, init) => {
        asked.push(`${new URL(url).origin} ${new Headers(init?.headers).get("authorization")}`);
        return url.startsWith(OTHER)
          ? new Response(
              JSON.stringify({ error: { code: "agent.not_found", message: "Here you are none." } }),
              { status: 404 },
            )
          : fetch(url, init);
      },
      line,
      {
        exit,
        env,
        store: memoryStore({ default: OTHER, logins }).store,
        directory: memoryDirectory({ url: OTHER, project: "web" }).store,
      },
    );
    return { asked: [...new Set(asked)], err: run.err() };
  };
  const home = { ...login(ORIGIN, "acme-mira", TOKENS.home), self: true };
  const other = login(OTHER, "octomira", TOKENS.other);

  it("goes to the console the account is itself at, and says so", async () => {
    const { asked, err } = await there("secrets", [home, other]);
    expect(asked).toEqual([`${ORIGIN} Bearer ${TOKENS.home}`]);
    expect(err).toBe(
      `At ${ORIGIN}, your own console, and not at ${OTHER}: this is an agent account's own, kept where its runner is.\n`,
    );
  });

  it("goes where its runner says it is itself, signed in as itself at both, and where the folder says once an address is typed", async () => {
    const both = [home, { ...other, self: true }];
    const env = { CONSOLE_DEFAULT_URL: ORIGIN, CONSOLE_DEFAULT_ACCOUNT: "acme-mira" };
    for (const line of ["secrets", "agent settings me"]) {
      expect((await there(line, both, EXIT.ok, env)).asked).toEqual([
        `${ORIGIN} Bearer ${TOKENS.home}`,
      ]);
    }
    // Of two sign-ins kept at its own console, as the account the runner names.
    const shared = [login(ORIGIN, "alice", "c".repeat(32)), ...both];
    expect((await there("secrets", shared, EXIT.ok, env)).asked).toEqual([
      `${ORIGIN} Bearer ${TOKENS.home}`,
    ]);
    for (const line of [`secrets --url ${OTHER}`, "agent settings noor"]) {
      expect((await there(line, both, EXIT.failed, env)).asked).toEqual([
        `${OTHER} Bearer ${TOKENS.other}`,
      ]);
    }
    // A sign-in the runner names and this folder does not keep is none to go by.
    const gone = { CONSOLE_DEFAULT_URL: "https://third.example" };
    expect((await there("secrets", both, EXIT.failed, gone)).asked).toEqual([
      `${OTHER} Bearer ${TOKENS.other}`,
    ]);
  });

  it("goes there for a word about itself, and where the folder says for one about another", async () => {
    const mine = await there("agent settings me", [home, other]);
    expect(mine.asked).toEqual([`${ORIGIN} Bearer ${TOKENS.home}`]);
    const theirs = await there("agent settings noor", [home, other], EXIT.failed);
    expect(theirs.asked).toEqual([`${OTHER} Bearer ${TOKENS.other}`]);
  });

  it("goes where the folder says where an address was typed, and where no one sign-in is the account itself", async () => {
    const here = [`${OTHER} Bearer ${TOKENS.other}`];
    for (const [line, logins] of [
      [`secrets --url ${OTHER}`, [home, other]],
      ["secrets", [login(ORIGIN, "alice", TOKENS.home), other]],
      [
        "secrets",
        [home, { ...login("https://third.example", "mira", "d".repeat(32)), self: true }, other],
      ],
    ] as const) {
      const { asked, err } = await there(line, logins, EXIT.failed);
      expect(asked).toEqual(here);
      expect(err).toContain("agent.not_found");
    }
    // An agent account there too has a store of its own there.
    expect((await there("secrets", [home, { ...other, self: true }], EXIT.failed)).asked).toEqual(
      here,
    );
  });
});

describe("console agent listen, for another console of the account's (ADR-0394)", () => {
  const LISTENS = "POST /api/v1/agents/me/listens";
  const kept = (off: boolean): Answer => ({
    body: {
      items: [
        { source: "consoles", place: "console.example_8443", off, at: "2027-01-11T09:00:00.000Z" },
      ],
      removed: [],
      revision: 1,
    },
  });

  it("has a console asked nothing more, and asked again", async () => {
    const { calls, cli } = fakeConsole({
      "GET /api/v1/me": { body: MIRA },
      [LISTENS]: [kept(true), kept(false)],
    });
    const off = await cli("agent listen consoles:console.example_8443 --off");
    expect(calls.find((call) => call.key === LISTENS)?.body).toEqual({
      listens: [{ source: "consoles", place: "console.example_8443", off: true }],
    });
    expect(off.out()).toBe(
      "Your runner asks the console at console.example_8443 nothing more: what waits for you there wakes you no longer, and stays in your notifications there. Your runner takes it with its next heartbeat, within half a minute.\nHave it asked again: console agent listen consoles:console.example_8443\n",
    );
    const on = await cli("agent listen consoles:console.example_8443");
    expect(on.out()).toContain(
      "a review or a decision wakes you soon, the rest gathered. In the cloud it asks no other console.",
    );
    expect(on.out()).toContain(
      "Have it asked nothing: console agent listen consoles:console.example_8443 --off\n",
    );
  });

  it("is refused an address, which is no name of one", async () => {
    const { refuses } = fakeConsole({});
    await refuses(
      `agent listen consoles:${OTHER} --off`,
      "names no conversation as a wake of the consoles wake source does",
    );
  });
});
