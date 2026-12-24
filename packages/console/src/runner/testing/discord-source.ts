import { wakeTextOf } from "../../wake-text.js";
import { discord } from "../discord.js";
import type { WakeListen } from "../types.js";
import {
  type AskedOfDiscord,
  type DiscordAnswer,
  dispatch,
  fakeDiscord,
  hello,
  ready,
} from "./discord.js";
import { serverOf } from "./discord-frames.js";

// The `discord` wake source as the tests run it: listening on a machine of the tests' own
// (`fakeDiscord`), with a session the test has Discord begin. Discord's side of everything is
// the test's: frames and answers as its documentation describes them. Nothing connects anywhere.

/** The source's own listening: a source that had none would be no source. */
const run: NonNullable<typeof discord.run> = (host, signal) => {
  if (discord.run === undefined) {
    throw new Error("the discord wake source does not listen");
  }
  return discord.run(host, signal);
};

/** What Discord answers a read of a place with, where a test says nothing else: nothing written there. */
const reads =
  (over?: (asked: AskedOfDiscord) => DiscordAnswer | undefined) =>
  (asked: AskedOfDiscord): DiscordAnswer | undefined =>
    over?.(asked) ??
    (asked.method === "GET" && asked.path.endsWith("/messages") ? { json: [] } : undefined);

/** The source run on a machine of the tests' own, before Discord said anything. */
export function begin(over: Parameters<typeof fakeDiscord>[0] = {}) {
  const t = fakeDiscord({ ...over, rest: reads(over.rest) });
  const stop = new AbortController();
  const ended = run(t.host, stop.signal);
  let seq = 2;
  return {
    ...t,
    stop,
    ended,
    /** Discord sends an event of the session. */
    event: async (name: string, data: unknown): Promise<void> => {
      seq += 1;
      t.socket().say(dispatch(name, data, seq));
      await t.settle();
    },
    lines: (n = 0): string[] => {
      const wake = t.raised[n];
      return wake === undefined || !("parts" in wake) ? [] : wakeTextOf(wake.parts).split("\n");
    },
    asks: (): string[] => t.asked.map((one) => `${one.method} ${one.path}`),
  };
}

/** Discord begins a session of the source, in the one server it says of those it names (`named`): that one alone, where nothing says others. */
export async function stand(
  t: ReturnType<typeof begin>,
  server: Record<string, unknown> = serverOf(),
  named?: readonly string[],
): Promise<void> {
  await t.settle();
  t.socket().say(hello());
  t.socket().say(
    ready(1, named === undefined ? {} : { guilds: named.map((id) => ({ id, unavailable: true })) }),
  );
  t.socket().say(dispatch("GUILD_CREATE", server, 2));
  await t.settle();
}

/** A source whose session stands, in the one server Discord said. */
export async function standing(
  over: Parameters<typeof fakeDiscord>[0] = {},
  server: Record<string, unknown> = serverOf(),
) {
  const t = begin(over);
  await stand(t, server);
  return t;
}

/** A word of the account's of a place: followed, or let go, at a moment. */
export const place = (
  conversation: string,
  thread: string | undefined,
  off: boolean,
  at: number,
): WakeListen => ({ conversation, ...(thread === undefined ? {} : { thread }), off, at });
