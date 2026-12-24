import { describe, expect, it } from "vitest";
import { BOT, CHANNEL, DIRECT, type DiscordAnswer, NOVA, THREAD, TOM } from "./testing/discord.js";
import { OTHER_CHANNEL } from "./testing/discord-frames.js";
import { DiscordWorld, type How, MINUTE, OTHER_THREAD, SECOND } from "./testing/discord-world.js";

// The `discord` wake source over some hours of a Discord that is made up, in which anything may
// happen in any order: whatever does, each message said to the agent is said to it once, or
// counted, and the bot is a member of the threads the account follows. The hours are drawn by
// their number, so that one that fails here fails again.

/** The numbers from 0 to 1 that a seed gives, one after the other. */
const drawnBy = (seed: number): (() => number) => {
  let state = Math.imul(seed, 2_654_435_761);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
};

/** What happens in the hours of a kind, each thing so many times in all of them. */
const HOURS = {
  "of words and people": {
    message: 50,
    own: 8,
    word: 10,
    person: 10,
    archive: 8,
    breaks: 6,
    wait: 8,
  },
  "with a messenger that fails": {
    message: 50,
    own: 8,
    word: 8,
    person: 8,
    archive: 6,
    breaks: 6,
    fails: 8,
    wait: 6,
  },
  "with a console that takes no wake": {
    message: 50,
    own: 5,
    word: 8,
    person: 8,
    archive: 6,
    breaks: 6,
    takesNone: 8,
    wait: 6,
  },
  // Nobody takes the bot out here, and a word is brought about before anything else happens: a
  // runner started again no longer knows that somebody did, nor what overtook a word.
  "with a runner that is started again": {
    message: 50,
    own: 8,
    word: 8,
    archive: 6,
    breaks: 4,
    restarts: 8,
    wait: 6,
  },
};

const FAILS: readonly [DiscordAnswer, ...DiscordAnswer[]] = [
  { status: 503, json: {} },
  { status: 407, json: {} },
  { silent: true },
  { status: 429, json: { retry_after: 3, global: false } },
];

/** Lets some hours of a kind go by, then what is left be read, and answers what went wrong. */
async function wrongsOf(kind: keyof typeof HOURS, seed: number): Promise<string[]> {
  const drawn = drawnBy(seed);
  const one = <T>(of: readonly [T, ...T[]]): T => of[Math.floor(drawn() * of.length)] ?? of[0];
  const thread = (): string => one([THREAD, OTHER_THREAD]);
  const world = new DiscordWorld([THREAD, OTHER_THREAD].filter(() => drawn() < 0.4));
  const write = (id: string, author: string, how: How): Promise<void> =>
    world.write(id, author, id === DIRECT ? "plain" : how, {
      kindless: drawn() < 0.1,
      after: drawn() < 0.5,
    });
  const message = (): Promise<void> =>
    write(
      one([CHANNEL, OTHER_CHANNEL, DIRECT, thread(), thread(), thread(), thread()]),
      one([TOM, NOVA]),
      one<How>(["plain", "plain", "plain", "named", "role", "others"]),
    );
  /** Since when Discord fails, or the console takes no wake. */
  let since: number | undefined;
  const failing = (): boolean => world.fails !== undefined || !world.takes;
  const own = (): Promise<void> => write(one([CHANNEL, thread(), thread()]), BOT, "plain");
  const word = (): Promise<void> => world.word(thread(), drawn() < 0.5);
  const person = (): Promise<void> => world.person(thread());
  const again = "restarts" in HOURS[kind];
  /** Something happens, or nothing, as nothing listens. The bot is taken out then only where the session will be gone on with: one begun anew says of it neither that nor when. */
  const meanwhile = async (resumes: boolean): Promise<void> => {
    for (let count = one([0, 1, 3]); count > 0; count -= 1) {
      await one([message, message, message, own, again ? own : word, resumes ? person : own])();
    }
  };
  const happens: Record<string, () => Promise<void> | void> = {
    message,
    own,
    word: async () => {
      await word();
      if (again) {
        await world.pass(10 * SECOND);
      }
    },
    person,
    archive: () => world.archive(thread()),
    breaks: async () => {
      await world.breaks();
      const long = one([5 * SECOND, 5 * SECOND, 10 * MINUTE]);
      const resumes = long < MINUTE && drawn() < 0.7;
      await meanwhile(resumes && !again && world.fails === undefined);
      await world.pass(long);
      await world.connects(resumes);
    },
    restarts: () => world.restarts(20 * SECOND, () => meanwhile(false)),
    fails: () => {
      world.fails = world.fails === undefined ? one(FAILS) : undefined;
    },
    takesNone: () => {
      world.takes = !world.takes;
    },
    wait: () => world.pass(one(failing() ? [1, 5] : [1, 5, 16]) * MINUTE),
  };
  await world.connects();
  const things = Object.entries(HOURS[kind]).flatMap(([thing, times]) =>
    Array<string>(times).fill(thing),
  );
  for (let step = 0; step < 40; step += 1) {
    await happens[things[Math.floor(drawn() * things.length)] ?? "wait"]?.();
    await world.pass(one([0.01, 0.3, 0.3, 1, 5, 20]) * SECOND);
    // Neither lasts longer than the read of a gap goes on.
    since = failing() ? (since ?? world.now) : undefined;
    if (step === 39 || world.now - (since ?? world.now) > 5 * MINUTE) {
      world.fails = undefined;
      world.takes = true;
    }
  }
  // A thread archived before the bot could join it is joined once it is written in again.
  for (const id of [THREAD, OTHER_THREAD]) {
    await world.write(id, TOM, "plain");
    await world.pass(MINUTE);
  }
  await world.pass(100 * MINUTE);
  await world.stops();
  return world.wrongs();
}

/** The seeds run: in all but 1 to 5 an earlier source lost a message, told one that was said to nobody, or left a thread wrongly joined. */
const SEEDS = {
  "of words and people": [8, 34, 47, 67, 84, 1],
  "with a messenger that fails": [24, 79, 83, 87, 88, 112, 2],
  "with a console that takes no wake": [31, 42, 66, 71, 449, 796, 3],
  "with a runner that is started again": [185, 257, 326, 4, 5],
} as const satisfies Record<keyof typeof HOURS, readonly number[]>;

describe("the discord wake source, over hours in which anything may happen", () => {
  it.each(
    (Object.keys(SEEDS) as (keyof typeof SEEDS)[]).flatMap((kind) =>
      SEEDS[kind].map((seed) => [kind, seed] as const),
    ),
  )("says what is said to the agent once, or counts it: hours %s, %i", async (kind, seed) => {
    expect(await wrongsOf(kind, seed)).toEqual([]);
  });
});
