import { DISCORD_BOT_TOKEN } from "../discord-rest.js";
import type {
  RaisedWake,
  WakeAccount,
  WakeHost,
  WakeListen,
  WakeSocket,
  WakeWriter,
} from "../types.js";

// A machine the tests of the `discord` wake source speak for: a clock that moves only when the
// test says so, Discord's HTTP answers as the test writes them down, and sockets the test
// speaks through as Discord would.

export const BOT = "900000000000000001";
export const APP = "900000000000000002";
export const SERVER = "800000000000000001";
export const CHANNEL = "700000000000000001";
export const THREAD = "700000000000000002";
export const DIRECT = "700000000000000003";
export const TOM = "600000000000000001";
export const NOVA = "600000000000000002";
/** A token that is none: three parts, as Discord shapes one, put together here so that no scan reads a secret in it. */
export const TOKEN = ["not-a-real-token", "of-a", "bot-at-all"].join(".");
export const GATEWAY = "wss://gateway.discord.gg/";
export const RESUME = "wss://gateway-us-east1-b.discord.gg";

/** What Discord is asked over HTTP, as the test's answers are chosen by. */
export interface AskedOfDiscord {
  readonly method: string;
  /** The path after the API's root, and what was asked in the address after it. */
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

/** What the test has Discord answer over HTTP. */
export interface DiscordAnswer {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  /** The request does not go through. */
  readonly fails?: boolean;
  /** Discord gives no answer: the call ends when whoever asked gives it up. */
  readonly silent?: boolean;
  /** Discord answers once this is over, and not before: for what a test has happen while a call waits for its answer. */
  readonly once?: Promise<void>;
}

/** A socket as the test sees it: what the source sent, how it closed it, and Discord's side of it. */
export interface DiscordSocket {
  readonly url: string;
  /** The frames the source sent, each as it reads. */
  readonly sent: Record<string, unknown>[];
  /** The numbers the source closed it with, `undefined` for a close that named none. */
  readonly closedWith: (number | undefined)[];
  /** Discord sends a frame, or a text that is none. */
  say(frame: unknown): void;
  /** Discord closes the connection, with a number where it gives one. */
  end(code?: number, reason?: string): void;
  /** Whether either side closed it. */
  over(): boolean;
}

/** A frame of an event, as Discord sends one. */
export const dispatch = (t: string, d: unknown, s: number) => ({ op: 0, t, s, d });
export const hello = (every = 45_000) => ({ op: 10, d: { heartbeat_interval: every } });
export const ready = (s = 1, over: Record<string, unknown> = {}) =>
  dispatch(
    "READY",
    {
      v: 10,
      user: { id: BOT, bot: true, username: "nova" },
      guilds: [{ id: SERVER, unavailable: true }],
      session_id: "session-one",
      resume_gateway_url: RESUME,
      application: { id: APP, flags: 0 },
      ...over,
    },
    s,
  );

export function fakeDiscord(
  over: {
    /** The bot's token, one that is none where left out; `undefined` for an account that keeps none. */
    readonly token?: string | undefined;
    /** What the account's store answers for the token at each look, in place of `token`: for one taken out or replaced while the source runs. */
    readonly secret?: () => string | undefined;
    /** What Discord answers a call; nothing for the answer of a call that goes well and says nothing. */
    readonly rest?: (asked: AskedOfDiscord) => DiscordAnswer | undefined;
    /** How many sessions the bot may still begin, as `GET /gateway/bot` answers. */
    readonly sessions?: {
      readonly remaining: number;
      readonly total?: number;
      readonly resetAfter?: number;
    };
    /** The address `GET /gateway/bot` answers. */
    readonly gateway?: string;
    readonly kept?: Map<string, string>;
    readonly listens?: () => readonly WakeListen[];
    readonly began?: number;
    readonly every?: number;
    /** What the console answers when it is asked who wrote; a console that knows no such question where left out. */
    readonly writers?: (
      accounts: readonly WakeAccount[],
      signal: AbortSignal,
    ) => readonly WakeWriter[] | Promise<readonly WakeWriter[]>;
    /** Whether the console takes a wake, by how many were raised before it: every one, where nothing says. */
    readonly takes?: (raisedBefore: number) => boolean;
    /** The moment the test begins at, in milliseconds since the epoch. */
    readonly now?: number;
    /** A socket of this machine says nothing of how it was closed. */
    readonly unsaid?: boolean;
    /** Discord answers every heartbeat, as it does while a connection lives: for a test in which more time passes than one is waited for. */
    readonly beats?: boolean;
    /**
     * How far Discord's clock is ahead of the machine's, in milliseconds: its answers say the
     * moment they were sent at (`Date`) by it, but for one a test gives a moment of its own.
     * `null` for a Discord that says none, as what stands before it may.
     */
    readonly ahead?: number | null;
  } = {},
) {
  const token = "token" in over ? over.token : TOKEN;
  const asked: AskedOfDiscord[] = [];
  const sockets: DiscordSocket[] = [];
  const raised: RaisedWake[] = [];
  const log: string[] = [];
  const stood: string[] = [];
  /** The name of the reason said with each of them, where it had one. */
  const reasons: (string | undefined)[] = [];
  /** What the console was asked of, account by account. */
  const askedOf: (readonly WakeAccount[])[] = [];
  const gatherings: Parameters<NonNullable<WakeHost["gathers"]>>[0][] = [];
  const kept = over.kept ?? new Map<string, string>();
  let clock = over.now ?? 1_800_000_000_000;
  const timers: { readonly at: number; readonly ring: () => void }[] = [];

  /** Lets everything that can go on without time passing go on. */
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }
  };
  /** Time passes: every wait that is over by then ends, in the order of their moments. */
  const pass = async (ms: number): Promise<void> => {
    const until = clock + ms;
    for (;;) {
      await settle();
      const next = timers
        .filter((one) => one.at <= until)
        .sort((one, other) => one.at - other.at)[0];
      if (next === undefined) {
        break;
      }
      timers.splice(timers.indexOf(next), 1);
      clock = Math.max(clock, next.at);
      next.ring();
    }
    clock = until;
    await settle();
  };

  const host: WakeHost = {
    secret: async (name) =>
      name === DISCORD_BOT_TOKEN ? (over.secret === undefined ? token : over.secret()) : undefined,
    listens: over.listens ?? (() => []),
    raise: async (wake) => {
      raised.push({ ...wake });
      return over.takes?.(raised.length - 1) ?? true;
    },
    kept,
    ...(over.began === undefined ? {} : { began: () => over.began ?? 0 }),
    ...(over.every === undefined ? {} : { gatherEvery: () => over.every ?? 0 }),
    now: () => clock,
    log: (line) => log.push(line),
    stands: (state, why, reason) => {
      stood.push(why === undefined ? state : `${state}: ${why}`);
      reasons.push(reason);
    },
    gathers: (said) => {
      gatherings.push({ ...said });
    },
    fetch: async (url, init) => {
      const address = new URL(url);
      const one: AskedOfDiscord = {
        method: init.method,
        path: address.pathname.replace(/^\/api\/v10/, ""),
        query: Object.fromEntries(address.searchParams),
        headers: init.headers,
        body: init.body === undefined ? undefined : JSON.parse(init.body),
      };
      asked.push(one);
      const answer: DiscordAnswer =
        over.rest?.(one) ??
        (one.path === "/gateway/bot"
          ? {
              json: {
                url: over.gateway ?? GATEWAY,
                shards: 1,
                session_start_limit: {
                  total: over.sessions?.total ?? 1000,
                  remaining: over.sessions?.remaining ?? 999,
                  reset_after: over.sessions?.resetAfter ?? 0,
                  max_concurrency: 1,
                },
              },
            }
          : { status: 204 });
      if (answer.fails === true) {
        throw new Error("no route to host");
      }
      if (answer.silent === true) {
        await new Promise<void>((resolve) => {
          init.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        throw new Error("aborted");
      }
      if (answer.once !== undefined) {
        await answer.once;
      }
      const headers = new Map(Object.entries(answer.headers ?? {}));
      if (over.ahead !== null && !headers.has("date")) {
        headers.set("date", new Date(clock + (over.ahead ?? 0)).toUTCString());
      }
      return {
        status: answer.status ?? 200,
        headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
        json: async () => {
          if (answer.json === undefined) {
            throw new SyntaxError("Unexpected end of JSON input");
          }
          return answer.json;
        },
      };
    },
    socket: (url): WakeSocket => {
      const waiting: string[] = [];
      const sent: Record<string, unknown>[] = [];
      const closedWith: (number | undefined)[] = [];
      let ended = false;
      let wake: (() => void) | undefined;
      let said: ((how: { code: number; reason: string }) => void) | undefined;
      const closed = new Promise<{ code: number; reason: string }>((resolve) => {
        said = resolve;
      });
      const turn = (): void => {
        wake?.();
        wake = undefined;
      };
      sockets.push({
        url,
        sent,
        closedWith,
        say: (frame) => {
          waiting.push(typeof frame === "string" ? frame : JSON.stringify(frame));
          turn();
        },
        end: (code, reason) => {
          ended = true;
          if (code !== undefined) {
            said?.({ code, reason: reason ?? "" });
          }
          turn();
        },
        over: () => ended,
      });
      return {
        messages: (async function* () {
          for (;;) {
            const next = waiting.shift();
            if (next !== undefined) {
              yield next;
            } else if (ended) {
              return;
            } else {
              await new Promise<void>((resolve) => {
                wake = resolve;
              });
            }
          }
        })(),
        send: (text) => {
          if (!ended) {
            const frame = JSON.parse(text) as Record<string, unknown>;
            sent.push(frame);
            if (over.beats === true && frame.op === 1) {
              waiting.push(JSON.stringify({ op: 11 }));
              turn();
            }
          }
        },
        close: (code) => {
          if (!ended) {
            closedWith.push(code);
          }
          ended = true;
          turn();
        },
        ...(over.unsaid === true ? {} : { closed }),
      };
    },
    wait: (ms, signal) =>
      new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
          return;
        }
        const timer = { at: clock + ms, ring: () => resolve() };
        timers.push(timer);
        signal.addEventListener(
          "abort",
          () => {
            const at = timers.indexOf(timer);
            if (at !== -1) {
              timers.splice(at, 1);
            }
            resolve();
          },
          { once: true },
        );
      }),
    ...(over.writers === undefined
      ? {}
      : {
          writers: async (accounts, signal) => {
            askedOf.push(accounts.map(({ workspace, account }) => ({ workspace, account })));
            return over.writers?.(accounts, signal) ?? [];
          },
        }),
  };
  return {
    host,
    kept,
    asked,
    askedOf,
    sockets,
    raised,
    log,
    stood,
    reasons,
    /** What the source said of its gathering, each time it said it. */
    gatherings,
    now: () => clock,
    settle,
    pass,
    /** The machine sleeps: the clock moves, and nothing that waits is over until time passes again. */
    sleeps: (ms: number): void => {
      clock += ms;
    },
    /** The socket opened last. */
    socket: (): DiscordSocket => {
      const last = sockets.at(-1);
      if (last === undefined) {
        throw new Error("no socket was opened");
      }
      return last;
    },
  };
}
