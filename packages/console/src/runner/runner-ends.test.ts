import { describe, expect } from "vitest";
import { discord } from "./discord.js";
import { snowflakeAt } from "./discord-rest.js";
import { END_AT_MOST_MS, LAST_CALLS_MS, UNDER_WAY_MS } from "./end-time.js";
import { EXIT_SECONDS } from "./launchd.js";
import { KEPT_BEHIND } from "./messenger-gap.js";
import { type KeptBySource, PUSH_END_MS } from "./runner.js";
import { SLACK_APP_TOKEN, SLACK_USER_TOKEN, slack } from "./slack.js";
import { SOURCES_ANSWER_MS, SOURCES_END_MS } from "./sources-end.js";
import {
  type AskedOfDiscord,
  DIRECT,
  dispatch,
  fakeDiscord,
  hello,
  ready,
} from "./testing/discord.js";
import { serverOf, typed } from "./testing/discord-frames.js";
import { type FakeConsole, it, STARTED, sessionOf, sleep, until } from "./testing/runner.js";
import { MEMBER, message, payload, TOM } from "./testing/slack.js";
import type { WakeHost, WakeSource } from "./types.js";

// The end of a runner whose messenger brought something just before it, with the console slow to
// take it: the sources as they are and the runner as it is, between a messenger and a console of
// the test's own. What the next runner says of it is part of it: a message that neither runner
// says was lost, and nobody is told.

/** The times of the product, a twentieth as long: three seconds for a source with nothing under way, fifteen in all. */
const SHORT = 20;
const timesBy = (short: number) => ({
  sourcesEndMs: SOURCES_END_MS / short,
  sourcesAnswerMs: SOURCES_ANSWER_MS / short,
  pushEndMs: PUSH_END_MS / short,
  underWayMs: UNDER_WAY_MS / short,
  lastCallsMs: LAST_CALLS_MS / short,
  endMs: END_AT_MOST_MS / short,
});
const TIMES = timesBy(SHORT);
/**
 * A fifth as long, for a test a busy machine would turn: it holds that something is through in
 * time, and the three seconds the end keeps past its sources are more than such a machine loses.
 */
const LESS_SHORT = 5;
/** Where what each source keeps outlasts the runner. */
const fileOf = () => {
  const file = new Map<string, KeptBySource>();
  return {
    kept: {
      load: async (of: string) => file.get(of),
      save: async (of: string, now: KeptBySource) => {
        file.set(of, now);
      },
    },
    /** Whether something lies behind that the source is still to read. */
    behind: (of: string): boolean => new Map(file.get(of)).has(KEPT_BEHIND),
  };
};

/** The words of the `n`th message, which nothing else of a wake's holds. */
const wordsOf = (n: number): string => `Are you there? [m${n}]`;
/** How many messages a wake says it counts as said to the agent, without carrying them. */
const COUNTED = /(\d+) (?:of those messages |messages? )?(?:was|were) said to you/g;

/** What a console took told the agent of: the messages it read, and how many more were counted to it. */
const toldBy = (console: FakeConsole) => {
  const texts = console.raised.map((one) => one.text ?? "");
  return {
    read: texts.flatMap((text) => [...text.matchAll(/\[m(\d+)\]/g)].map(([, n]) => Number(n))),
    counted: texts
      .flatMap((text) => [...text.matchAll(COUNTED)])
      .reduce((sum, [, count]) => sum + Number(count), 0),
  };
};

/** A console that answers a wake after so long, or never, and has it on its record as it answers. */
const answersAfter = (ms: number | undefined) => (console: FakeConsole) => {
  const taken = console.client.raiseWake;
  Object.assign(console.client, {
    raiseWake: async (input: Parameters<typeof taken>[0]) => {
      await (ms === undefined ? new Promise(() => undefined) : sleep(ms));
      return taken(input);
    },
  });
};

/** A console that has every wake on its record as it comes, and whose answer never arrives. */
const saysNothing = (console: FakeConsole) => {
  const taken = console.client.raiseWake;
  Object.assign(console.client, {
    raiseWake: async (input: Parameters<typeof taken>[0]) => {
      await taken(input);
      return new Promise(() => undefined);
    },
  });
};

/** A console every call of which takes so long from a moment on, or is never answered: and how many are on their way. */
const slowed = (console: FakeConsole) => {
  let slow: { readonly ms: number | undefined } | undefined;
  let under = 0;
  for (const [name, call] of Object.entries(console.client)) {
    if (typeof call === "function" && name !== "signalStream") {
      Object.assign(console.client, {
        [name]: async (...given: unknown[]) => {
          if (slow !== undefined) {
            under += 1;
            await (slow.ms === undefined ? new Promise(() => undefined) : sleep(slow.ms));
            under -= 1;
          }
          return Reflect.apply(call, console.client, given);
        },
      });
    }
  }
  return {
    from: (ms: number | undefined) => {
      slow = { ms };
    },
    underWay: () => under,
  };
};

/** A messenger with one direct conversation of the agent's: what is written there is heard while a source listens. */
interface Messenger {
  /** The source, on a machine of its own to reach the messenger by. */
  readonly source: WakeSource;
  /** Waits until the source listens. */
  listens(): Promise<void>;
  /** Writes so many messages to the agent, and waits until the source heard each. */
  writes(count: number): Promise<void>;
}

/** What a source asks the machine for to reach its messenger, in place of the runner's own. */
const reaching = (
  source: WakeSource,
  machine: Partial<WakeHost> | ((host: WakeHost) => Partial<WakeHost>),
): WakeSource => ({
  ...source,
  run: async (host, signal) =>
    source.run?.({ ...host, ...(typeof machine === "function" ? machine(host) : machine) }, signal),
});

/** Slack, for an account that keeps its member's token or does not. */
const slackOf = (member: boolean, written: string[] = []): Messenger => {
  const DIRECTLY = "D0MIRA";
  let heard = 0;
  let send: ((frame: unknown) => void) | undefined;
  const wrote = (ts: string, n: number) => ({ type: "message", user: TOM, text: wordsOf(n), ts });
  const answer = (url: URL): Record<string, unknown> => {
    const method = url.pathname.replace("/api/", "");
    if (method === "apps.connections.open") {
      return { ok: true, url: "wss://wss.slack.com/link/?ticket=1" };
    }
    if (method === "auth.test") {
      return { ok: true, user_id: MEMBER, team_id: "T0ACME" };
    }
    if (method === "users.conversations") {
      return { ok: true, channels: [{ id: DIRECTLY, is_im: true }] };
    }
    const at = (name: string, without: number): number =>
      Number(url.searchParams.get(name) ?? without);
    const all = written
      .map((ts, n) => wrote(ts, n))
      .filter((one) => Number(one.ts) > at("oldest", 0) && Number(one.ts) < at("latest", Infinity))
      .toReversed();
    return { ok: true, messages: method === "conversations.history" ? all : [], has_more: false };
  };
  return {
    source: reaching(slack, (host) => ({
      secret: async (name) =>
        name === SLACK_APP_TOKEN
          ? "xapp-not-a-real-token"
          : name === SLACK_USER_TOKEN && member
            ? "xoxp-not-a-real-token"
            : undefined,
      wait: (ms, signal) => host.wait(ms / SHORT, signal),
      fetch: async (url) => ({
        status: 200,
        headers: { get: (name) => (name === "date" ? new Date().toUTCString() : null) },
        json: async () => answer(new URL(url)),
      }),
      socket: () => {
        const waiting: string[] = [];
        let over = false;
        let wake: (() => void) | undefined;
        const turn = (): void => wake?.();
        send = (frame) => {
          waiting.push(JSON.stringify(frame));
          turn();
        };
        send({ type: "hello", num_connections: 1 });
        return {
          messages: (async function* () {
            while (!over || waiting.length > 0) {
              const next = waiting.shift();
              if (next === undefined) {
                await new Promise<void>((resolve) => {
                  wake = resolve;
                });
              } else {
                yield next;
              }
            }
          })(),
          // What a source sends on it says that it has an event: Slack sends that one no more.
          send: () => {
            heard += 1;
          },
          close: () => {
            over = true;
            turn();
          },
        };
      },
    })),
    listens: () => until("the source to connect", () => send !== undefined),
    writes: async (count) => {
      for (let n = 0; n < count; n += 1) {
        const at = Date.now();
        const ts = `${Math.floor(at / 1000)}.${String(at % 1000).padStart(3, "0")}${String(n).padStart(3, "0")}`;
        written.push(ts);
        const event = message({ ...wrote(ts, n), channel: DIRECTLY, channel_type: "im" });
        send?.({ type: "events_api", envelope_id: `e-${n}`, payload: payload(event) });
      }
      await until("the source to hear each", () => heard === count);
    },
  };
};

/** Discord, whose bot reads with the token it listens with. */
const BEGUN = Date.now();
const discordOf = (written: string[] = []): Messenger => {
  // Its clock passes by itself nowhere: a runner started later is so by the messages written.
  const now = BEGUN + written.length * 60_000;
  // In no server, as Discord sends a direct message and answers a read of one.
  const wrote = (id: string, n: number) =>
    typed({ id, channel_id: DIRECT, guild_id: undefined, content: wordsOf(n) });
  const rest = (asked: AskedOfDiscord) =>
    asked.method === "GET" && asked.path === `/channels/${DIRECT}/messages`
      ? {
          json: written
            .map((id, n) => wrote(id, n))
            .filter((one) => BigInt(String(one.id)) < BigInt(asked.query.before ?? "9".repeat(19)))
            .toReversed()
            .slice(0, Number(asked.query.limit ?? 50)),
        }
      : undefined;
  const at = fakeDiscord({ now, beats: true, rest });
  const { secret, fetch, socket, wait } = at.host;
  let seq = 2;
  return {
    source: reaching(discord, { secret, fetch, socket, wait, now: at.now }),
    listens: async () => {
      await until("the source to connect", () => at.sockets.length === 1);
      at.socket().say(hello());
      at.socket().say(ready());
      at.socket().say(dispatch("GUILD_CREATE", serverOf(), seq));
      await at.settle();
      // The pauses between two reads of a gap, in the time of the messenger's own clock.
      for (let second = 0; second < 30; second += 1) {
        await at.pass(1000);
      }
    },
    writes: async (count) => {
      for (let n = 0; n < count; n += 1) {
        const id = String(BigInt(snowflakeAt(at.now())) + BigInt(n));
        written.push(id);
        seq += 1;
        at.socket().say(dispatch("MESSAGE_CREATE", wrote(id, n), seq));
      }
      await at.settle();
    },
  };
};

/** Every number below this one. */
const upTo = (count: number): number[] => Array.from({ length: count }, (_, n) => n);

describe.concurrent("the end of a runner, of what its messenger brought just before it", () => {
  const messengers = {
    slack: (written: string[]) => slackOf(true, written),
    discord: (written: string[]) => discordOf(written),
  };
  const consoles = [
    ["takes one message after eight seconds", 1, answersAfter(8000 / SHORT)],
    ["takes ten, half a second each", 10, answersAfter(500 / SHORT)],
    // The last of them is answered at the very end of the fifteen seconds, or just past it.
    ["takes thirty, half a second each", 30, answersAfter(500 / SHORT)],
    ["never answers", 1, answersAfter(undefined)],
    ["takes what it is told and never says so", 3, saysNothing],
  ] as const;

  it.for(
    (["slack", "discord"] as const).flatMap((name) =>
      consoles.map(([how, count, slow]) => [name, how, count, slow] as const),
    ),
  )("loses nothing of %s where the console %s", async ([name, , count, slow], { setup }) => {
    const written: string[] = [];
    const { kept, behind } = fileOf();
    const messenger = messengers[name](written);
    const first = setup({
      sources: [messenger.source],
      kept,
      ...TIMES,
      before: slow,
    });
    await messenger.listens();
    await messenger.writes(count);
    first.runner.stop();
    await first.done;
    const once = toldBy(first.console);
    const again = messengers[name](written);
    const second = setup({ sources: [again.source], kept, ...TIMES });
    await again.listens();
    // Where it went without an answer the runner says so, and of how many.
    const line = /the runner ended before the console took (1 wake|(?!1 )\d+ wakes) of the/;
    const untaken = Number.parseInt(line.exec(first.log.at(-2) ?? "")?.[1] ?? "0", 10);
    if (untaken > 0) {
      await until("the rest to be told", () => second.console.raised.length > 0);
    }
    await second.console.quiet();
    const rest = toldBy(second.console);
    // What the first runner says no console took is what the next one tells, each read or one of
    // those a wake says there were, and nothing is in neither. Told twice is the one wake whose
    // answer was on its way as the runner stopped waiting, and no other.
    expect(once.read).toEqual(upTo(once.read.length));
    expect(rest.read.length + rest.counted).toBe(untaken);
    const twice = once.read.length + untaken - count;
    expect(slow === saysNothing ? [1] : [0, 1]).toContain(twice);
    const read = [...once.read, ...rest.read];
    expect(new Set(read).size).toBeGreaterThanOrEqual(read.length - twice);
    expect(first.log.join()).not.toContain("did not end when");
    await until("what lay behind to be let go of", () => !behind(name));
  });

  // With no token of its member's nothing at Slack is read back: what a console is slow to take
  // is lost where the runner does not wait for it.
  it.for([
    ["one message after eight seconds", 1, 8000],
    ["ten, half a second each", 10, 500],
  ] as const)(
    "hands a console all of Slack that takes %s, for an account that keeps no token to read with",
    async ([, count, ms], { setup }) => {
      const messenger = slackOf(false);
      const { kept, behind } = fileOf();
      const { console, runner, done, log } = setup({
        sources: [messenger.source],
        kept,
        ...timesBy(LESS_SHORT),
        before: answersAfter(ms / LESS_SHORT),
      });
      await messenger.listens();
      await messenger.writes(count);
      runner.stop();
      await done;
      expect(toldBy(console).read).toEqual(upTo(count));
      expect(behind("slack")).toBe(false);
      expect(log.at(-2)).not.toContain("the runner ended before");
    },
  );

  it("says in the runner's own line what of Slack no console took, which nothing brings back for an account that keeps no token to read with", async ({
    setup,
  }) => {
    const written: string[] = [];
    const { kept, behind } = fileOf();
    const messenger = slackOf(false, written);
    const first = setup({
      sources: [messenger.source],
      kept,
      ...TIMES,
      before: answersAfter(undefined),
    });
    await messenger.listens();
    await messenger.writes(2);
    first.runner.stop();
    await first.done;
    expect(first.log.at(-2)).toBe(
      "the runner ended before the console took 2 wakes of the wake source slack: its next run raises again what it can read back at the messenger",
    );
    expect(behind("slack")).toBe(true);
    const again = slackOf(false, written);
    const second = setup({ sources: [again.source], kept, ...TIMES });
    await again.listens();
    await until("the source to be through with it", () => !behind("slack"));
    expect(second.console.raised).toEqual([]);
  });

  // Every call of the console slow, and not the wakes alone: the runner's own heartbeat, the last
  // of the transcript, the session's end. What keeps the runner kills one that waits for them all.
  it.for(
    ([8000, undefined] as const).flatMap((ms) =>
      ([false, true] as const).map(
        (atWork) =>
          [
            ms === undefined ? "is never answered" : "takes eight seconds",
            atWork ? "with its agent at work" : "with no session open",
            ms,
            atWork,
          ] as const,
      ),
    ),
  )(
    "ends in its time where every call of the console %s, %s, and writes the last of it down",
    async ([, , ms, atWork], { setup }) => {
      const written: string[] = [];
      const { kept, behind } = fileOf();
      const messenger = slackOf(true, written);
      let calls: ReturnType<typeof slowed> | undefined;
      const first = setup({
        sources: [messenger.source],
        kept,
        ...timesBy(LESS_SHORT),
        before: (console) => {
          calls = slowed(console);
        },
      });
      await messenger.listens();
      if (atWork) {
        first.console.signal({ text: "Begin." });
        const session = await sessionOf(first.product);
        await until("the message", () => session.sent.length === 1);
        session.emit(...STARTED, { type: "taken" });
        await until("it to be at work", () => first.saved.at(-1)?.delivered === 1);
      }
      calls?.from(ms === undefined ? undefined : ms / LESS_SHORT);
      await until("a call to be under way", () => (calls?.underWay() ?? 0) > 0);
      await messenger.writes(3);
      const from = Date.now();
      first.runner.stop();
      await first.done;
      // It takes fifteen seconds, those of the wakes: room for a busy machine, up to a little
      // past the twenty it is given. A runner that waited for all of it took 22.6 at the least.
      expect(Date.now() - from).toBeLessThan((EXIT_SECONDS * 1100) / LESS_SHORT);
      const [without = "", wakes = "", last] = first.log.slice(-3);
      if (ms === undefined) {
        expect(without).toMatch(
          /^the runner ended without waiting any longer for the console to answer ./,
        );
        expect(without.includes("a session's end")).toBe(atWork);
        expect(without).not.toContain(", and for");
      }
      expect(wakes).toContain("the runner ended before the console took");
      expect(last).toBe("the runner stopped");
      expect(behind("slack")).toBe(true);
      // Nothing is lost by it: the next run reads the messenger back.
      const again = slackOf(true, written);
      const second = setup({ sources: [again.source], kept, ...TIMES });
      await again.listens();
      await until("what lay behind to be let go of", () => !behind("slack"));
      const told = new Set([...toldBy(first.console).read, ...toldBy(second.console).read]);
      expect([...told].toSorted()).toEqual(upTo(3));
    },
  );

  it("gives what the end itself asks longer than what was under way as it was told to stop", async ({
    setup,
  }) => {
    let calls: ReturnType<typeof slowed> | undefined;
    const at = setup({
      underWayMs: 50,
      before: (console) => {
        calls = slowed(console);
      },
    });
    at.console.signal({ text: "Begin." });
    const session = await sessionOf(at.product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "taken" });
    await until("it to be at work", () => at.saved.at(-1)?.delivered === 1);
    calls?.from(150);
    at.runner.stop();
    await at.done;
    expect(at.log.filter((line) => /a session's end|was not told/.test(line))).toEqual([]);
    expect(at.console.ended).toEqual(["exited"]);
  });

  it("hands a message over with its file or not at all, where it is told to stop as the file is read", async ({
    setup,
  }) => {
    const read: string[] = [];
    const at = setup({
      ...TIMES,
      before: ({ client }) => {
        client.readSignalFile = async (_number, id) => {
          read.push(id);
          return new Promise(() => undefined);
        };
      },
    });
    const plan = { id: "0199c4d8-0000-7000-8000-0000000000a1", name: "plan.pdf", size: 1 };
    at.console.signal({
      text: "Read this.",
      attachments: [{ ...plan, contentType: "application/pdf" }],
    });
    const session = await sessionOf(at.product);
    await until("the file to be asked for", () => read.length === 1);
    at.runner.stop();
    await at.done;
    expect(session.sent).toEqual([]);
    expect(at.saved.at(-1)?.delivered ?? 0).toBe(0);
    expect(at.log.join("\n")).not.toContain("a file of signal");
  });

  it("begins no source again where it gives up waiting for its own loop", async ({ setup }) => {
    let begun = 0;
    const at = setup({
      ...TIMES,
      sources: [
        {
          name: "slack",
          run: async (_host, signal) => {
            begun += 1;
            await new Promise<void>((resolve) => {
              signal.addEventListener("abort", () => resolve(), { once: true });
            });
          },
        },
      ],
      // What the console has of the account, which a silent one never answers.
      own: () => new Promise(() => undefined),
    });
    await until("the source to begin", () => begun === 1);
    at.console.signal({ text: "Begin." });
    await sleep(50);
    at.runner.stop();
    expect(await at.done).toBe("stopped");
    await sleep(100);
    expect(begun).toBe(1);
    expect(at.log.join("\n")).not.toContain("did not end when it was told to");
  });

  it("ends in its time though something of its own never ends, and says what", async ({
    setup,
  }) => {
    let goesOn = (): void => undefined;
    let calls: ReturnType<typeof slowed> | undefined;
    const { kept, behind } = fileOf();
    const messenger = slackOf(true);
    const at = setup({
      sources: [messenger.source],
      kept,
      ...TIMES,
      before: (console) => {
        calls = slowed(console);
      },
      // Git in a desk that another git holds, say: staging has no time of its own.
      git: ([step]) => (step === "add" ? new Promise((resolve) => (goesOn = () => resolve(0))) : 0),
    });
    await messenger.listens();
    at.console.signal({ text: "Begin." });
    await sessionOf(at.product);
    calls?.from(undefined);
    await messenger.writes(2);
    at.runner.stop();
    expect(await at.done).toBe("stopped");
    // All of it in one line.
    const without = at.log.filter((line) => line.includes("without waiting any longer"));
    expect(without).toEqual([
      expect.stringMatching(
        / the console to answer .*a session's end, and for the save of the desk$/,
      ),
    ]);
    expect(at.log.slice(-3)).toEqual([
      without[0],
      "the runner ended before the console took 2 wakes of the wake source slack: its next run raises again what it can read back at the messenger",
      "the runner stopped",
    ]);
    expect(behind("slack")).toBe(true);
    // What comes through after all has nobody to say it to.
    goesOn();
    await sleep(100);
    expect(at.log.at(-1)).toBe("the runner stopped");
  });
});
