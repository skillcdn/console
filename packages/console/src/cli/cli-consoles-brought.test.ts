import { describe, expect, it, vi } from "vitest";
import type { Credentials } from "./credentials.js";
import type { RunnerHost } from "./runner-host.js";
import { ME, PERSON } from "./testing/board.js";
import { cliAt, memoryStore, NO_LISTENS, ORIGIN } from "./testing/cli.js";

// The sign-ins an agent account's store has of other consoles, brought to the machine it works
// at (ADR-0394): as its runner takes the account over, each by itself, the newer of two, and one
// that could not be brought tried again.

const [A, B] = ["https://a.example", "https://b.example"] as const;
const HOME = "h".repeat(32);
const STARTED = Date.UTC(2031, 0, 1, 9);
const MINUTE = 60_000;
/** A moment of the day before the runner starts, or so many minutes after it did. */
const when = (minutes: number) => new Date(STARTED + minutes * MINUTE).toISOString();
const MIRA = {
  ...ME,
  person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
  agent: null,
  session: { kind: "command", name: "console on mac-mini" },
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "console-version": "0.9.0" },
  });
const refused = (status: number, code: string) => json({ error: { code, message: "No." } }, status);
const login = (url: string, token: string, since: string | undefined) => ({
  url,
  account: "acme-mira",
  token,
  agent: undefined,
  since,
});

/** The account's own console as it stands, which a test changes while the runner runs. */
interface Home {
  settings: Record<string, unknown>;
  revision: number;
  /** The tokens its store has, by the console each is of, and since when. */
  readonly store: Map<string, { readonly token: string; readonly setAt: string }>;
}

/**
 * Runs Mira's runner for so many minutes, by a clock the test moves on: what is done at which
 * minute, and what each of the other consoles answers whom. A console answers nobody but whoever
 * holds its token.
 */
async function runs(input: {
  readonly logins?: Credentials["logins"];
  readonly store: Readonly<Record<string, { readonly token: string; readonly setAt?: string }>>;
  readonly settings?: Record<string, unknown>;
  readonly minutes: number;
  readonly at?: Readonly<Record<number, (home: Home) => void>>;
  readonly answers?: (origin: string, token: string, minute: number) => Response | undefined;
}) {
  const home: Home = {
    settings: input.settings ?? {},
    revision: 0,
    store: new Map(
      Object.entries(input.store).map(([url, one]) => [url, { setAt: when(-600), ...one }]),
    ),
  };
  const asked: { readonly origin: string; readonly token: string; readonly minute: number }[] = [];
  const reads: string[] = [];
  const nameOf = (url: string) => `console.${new URL(url).host}`;
  const answer = (method: string, path: string): Response => {
    const secret = [...home.store].find(
      ([url]) => path === `/api/v1/agents/me/secrets/${nameOf(url)}`,
    );
    if (secret !== undefined) {
      reads.push(secret[0]);
    }
    const said = ([url, { setAt }]: readonly [string, { readonly setAt: string }]) => ({
      name: nameOf(url),
      host: new URL(url).host,
      setAt,
      seeded: false,
      expiresOn: null,
    });
    const table: Readonly<Record<string, unknown>> = {
      "GET /api/v1/me": MIRA,
      "GET /api/v1/agents/me/secrets": { items: [...home.store].map(said) },
      "GET /api/v1/agents/me/listens": NO_LISTENS.body,
      "GET /api/v1/agents/me/settings": {
        settings: home.settings,
        revision: home.revision,
        moved: true,
        updatedAt: null,
      },
      "PUT /api/v1/agents/me/runner": {
        latest: 0,
        delivered: 0,
        settings: { model: null, effort: null },
        state: "running",
        listens: 0,
        settingsRevision: home.revision,
      },
    };
    const body =
      secret === undefined
        ? table[`${method} ${path}`]
        : { ...said(secret), value: secret[1].token };
    return body === undefined ? refused(404, "not_found") : json(body);
  };
  const { store, kept } = memoryStore({
    default: ORIGIN,
    logins: [login(ORIGIN, HOME, when(-6000)), ...(input.logins ?? [])],
  });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    now: STARTED,
  });
  try {
    const stop = Promise.withResolvers<void>();
    const running = cliAt(
      async (url, init) => {
        const { origin, pathname } = new URL(url);
        const token = (new Headers(init?.headers).get("authorization") ?? "").slice(7);
        if (origin === ORIGIN) {
          return answer(init?.method ?? "GET", pathname);
        }
        const minute = Math.floor((Date.now() - STARTED) / MINUTE);
        asked.push({ origin, token, minute });
        return (
          input.answers?.(origin, token, minute) ??
          (pathname === "/api/v1/me"
            ? json({
                ...ME,
                person: { ...PERSON, login: "acme-mira" },
                notifications: { unread: 0 },
              })
            : json({ kinds: {}, defaults: {} }))
        );
      },
      "runner --account acme-mira",
      {
        store,
        version: "0.9.0",
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        runner: {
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
          untilStopped: () => stop.promise,
          random: () => 0.5,
        } as RunnerHost,
      },
    );
    let over = false;
    void running.finally(() => {
      over = true;
    });
    const done = new Set<number>();
    for (let step = 0; !over && step < input.minutes * 12 + 60; step += 1) {
      const minute = Math.floor((Date.now() - STARTED) / MINUTE);
      if (!done.has(minute)) {
        done.add(minute);
        input.at?.[minute]?.(home);
      }
      if (minute >= input.minutes) {
        stop.resolve();
      }
      await vi.advanceTimersByTimeAsync(5_000);
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(over, "the runner stopped once it was told to").toBe(true);
    const here = new Map(kept()?.logins.map(({ url, token }) => [url, token]));
    here.delete(ORIGIN);
    return { asked, reads, here: Object.fromEntries(here), out: (await running).out() };
  } finally {
    vi.useRealTimers();
  }
}

describe("the sign-ins an account's store has of other consoles, on the machine it works at", () => {
  it("are brought as its runner starts, and each asked with", async () => {
    const { asked, here } = await runs({
      store: { [A]: { token: "a".repeat(32) } },
      minutes: 25,
    });
    expect(here).toEqual({ [A]: "a".repeat(32) });
    expect(new Set(asked.map(({ token }) => token))).toEqual(new Set(["a".repeat(32)]));
  });

  it("are looked for again whenever the runner takes the account over, and the newer of two is kept", async () => {
    const cloud = (home: Home) => {
      home.settings = { runs: "hosted", driver: "claude-cloud" };
      home.revision += 1;
      home.store.set(A, { token: "n".repeat(32), setAt: when(20) });
      home.store.set(B, { token: "b".repeat(32), setAt: when(21) });
    };
    const back = (home: Home) => {
      home.settings = {};
      home.revision += 1;
    };
    const { here, asked } = await runs({
      logins: [login(A, "a".repeat(32), when(-60))],
      store: { [A]: { token: "a".repeat(32), setAt: when(-61) } },
      at: { 15: cloud, 40: back },
      minutes: 60,
    });
    expect(here).toEqual({ [A]: "n".repeat(32), [B]: "b".repeat(32) });
    expect(asked.filter(({ minute }) => minute > 45).map(({ token }) => token)).not.toContain(
      "a".repeat(32),
    );
  });

  it("take the place of one here that does not say when it was made, as an older command kept it", async () => {
    const { here } = await runs({
      logins: [login(A, "o".repeat(32), undefined)],
      store: { [A]: { token: "a".repeat(32), setAt: when(-60) } },
      minutes: 15,
    });
    expect(here).toEqual({ [A]: "a".repeat(32) });
  });

  it("leave one that is newer here than in the store", async () => {
    const { here } = await runs({
      logins: [login(A, "n".repeat(32), when(-10))],
      store: { [A]: { token: "a".repeat(32), setAt: when(-60) } },
      minutes: 15,
    });
    expect(here).toEqual({ [A]: "n".repeat(32) });
  });

  it("are brought each by itself: one that is taken no more is said once with its reason, and one that is away is tried again", async () => {
    const { here, out, asked, reads } = await runs({
      store: { [A]: { token: "a".repeat(32) }, [B]: { token: "b".repeat(32) } },
      minutes: 40,
      answers: (origin, _token, minute) =>
        origin === A
          ? refused(401, "auth.required")
          : minute < 12
            ? refused(503, "unavailable")
            : undefined,
    });
    expect(here).toEqual({ [B]: "b".repeat(32) });
    const said = (host: string) =>
      out.split("\n").filter((line) => line.includes(`the sign-in at ${host}`));
    expect(said("a.example")).toHaveLength(1);
    expect(said("a.example")[0]).toContain("was not brought here: it takes your sign-in no more");
    expect(said("a.example")[0]).toContain(`console login --url ${A}`);
    expect(said("b.example")).toHaveLength(1);
    expect(said("b.example")[0]).toContain("it is tried again");
    // One that was refused stays so until it is another.
    expect(asked.filter(({ origin }) => origin === A)).toHaveLength(1);
    // Read of the store once for all of its tries, beside the once each value is taken out by:
    // every reading is a line of the account's record.
    expect(reads.filter((url) => url === B)).toHaveLength(2);
  });

  it("are asked of those the store has alone, where the product works away and finds no other there", async () => {
    const { asked } = await runs({
      settings: { driver: "codex-cloud", cloud: { environment: "env_1" } },
      logins: [login(A, "a".repeat(32), when(-60)), login(B, "b".repeat(32), when(-60))],
      store: { [B]: { token: "b".repeat(32), setAt: when(-60) } },
      minutes: 15,
    });
    expect(new Set(asked.map(({ origin }) => origin))).toEqual(new Set([B]));
  });
});
