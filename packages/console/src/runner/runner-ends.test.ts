import { describe, expect } from "vitest";
import { discord } from "./discord.js";
import { snowflakeAt } from "./discord-rest.js";
import { EXIT_SECONDS } from "./launchd.js";
import { KEPT_BEHIND } from "./messenger-gap.js";
import type { KeptBySource } from "./runner.js";
import { SLACK_APP_TOKEN, SLACK_USER_TOKEN, slack } from "./slack.js";
import { SOURCES_ANSWER_MS, SOURCES_END_MS, SOURCES_MARK_MS } from "./sources-end.js";
import {
  type AskedOfDiscord,
  DIRECT,
  dispatch,
  fakeDiscord,
  hello,
  ready,
} from "./testing/discord.js";
import { serverOf, typed } from "./testing/discord-frames.js";
import { type FakeConsole, it, sleep, until } from "./testing/runner.js";
import { MEMBER, message, payload, TOM } from "./testing/slack.js";
import type { WakeHost, WakeSource } from "./types.js";

// The end of a runner whose messenger brought something just before it, with the console slow to
// take it: the sources as they are and the runner as it is, between a messenger and a console of
// the test's own. What the next runner says of it is part of it: a message that neither runner
// says was lost, and nobody is told.

/** The times of the product, a twentieth as long: three seconds for a source with nothing under way, fifteen in all. */
const SHORT = 20;
const TIMES = {
  sourcesEndMs: SOURCES_END_MS / SHORT,
  sourcesAnswerMs: SOURCES_ANSWER_MS / SHORT,
};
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
        ...TIMES,
        before: answersAfter(ms / SHORT),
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

  it("is over, with what was not taken written down, before what keeps the runner would kill it", () => {
    expect(SOURCES_ANSWER_MS + SOURCES_MARK_MS).toBeLessThan(EXIT_SECONDS * 1000);
  });
});
