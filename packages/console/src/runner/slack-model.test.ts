import { describe, expect, it } from "vitest";
import { slack } from "./slack.js";
import { ME, MINUTE, SECOND, SlackWorld } from "./testing/slack-world.js";

// The `slack` wake source over some hours of a Slack that is made up, in which anything may
// happen in any order: whatever does, each message said to the agent is said to it once, or
// counted. The hours are drawn by their number, so that one that fails here fails again.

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

const PLACES = {
  D0TOM: "im",
  D0NOVA: "im",
  G0TEAM: "mpim",
  C0OPS: "channel",
  C0DEV: "channel",
} as const;

/** What happens in the hours of a kind, each thing so many times in all of them. */
const HOURS = {
  calm: { message: 60, burst: 4, own: 6, stop: 4, start: 12, breaks: 3, wait: 10 },
  "in threads": { reply: 60, burst: 4, own: 6, stop: 4, start: 12, breaks: 3, wait: 10 },
  "with a messenger that fails": {
    message: 50,
    burst: 5,
    own: 3,
    stop: 5,
    start: 14,
    breaks: 3,
    fails: 12,
    wait: 10,
  },
  "with a console that takes no wake": {
    message: 60,
    burst: 6,
    own: 3,
    stop: 2,
    start: 10,
    breaks: 3,
    takesNone: 14,
    wait: 10,
  },
};

/** Lets some hours of a kind go by, then what is left be read, and answers what went wrong. */
async function wrongsOf(kind: keyof typeof HOURS, seed: number): Promise<string[]> {
  const drawn = drawnBy(seed);
  const one = <T>(of: readonly [T, ...T[]]): T => of[Math.floor(drawn() * of.length)] ?? of[0];
  const world = new SlackWorld(slack, PLACES);
  const place = (): string => one(["D0TOM", "D0NOVA", "G0TEAM", "C0OPS", "C0DEV"]);
  const threadOf = (channel: string, often: number): string | undefined => {
    const [first, ...others] = world.begun(channel);
    return first !== undefined && drawn() < often ? one([first, ...others]).ts : undefined;
  };
  const write = (often: number): void => {
    const channel = place();
    const words = one([
      `<@${ME}> asks`,
      `<@${ME}> asks`,
      "<!here> all",
      "<@U0NOVA2> yours",
      "plain",
      "plain",
    ]);
    world.write(channel, one(["U0TOM", "U0NOVA"]), words, threadOf(channel, often), drawn() < 0.2);
  };
  const happens: Record<string, () => Promise<void> | void> = {
    message: () => write(0.35),
    reply: () => write(0.85),
    burst: async () => {
      const channel = place();
      const thread = threadOf(channel, 0.5);
      for (let count = one([5, 12, 25, 60]); count > 0; count -= 1) {
        world.write(channel, "U0TOM", drawn() < 0.3 ? `<@${ME}> asks` : "plain", thread);
        await world.pass(one([200, SECOND, 3 * SECOND]));
      }
    },
    own: () => {
      const channel = place();
      world.write(channel, ME, "mine", threadOf(channel, 0.6));
    },
    stop: () => world.stop(),
    // Not at once: a runner started again within ten seconds takes nothing for a gap.
    start: async () => {
      if (!world.runs) {
        await world.pass(11 * SECOND);
        world.start();
      }
    },
    breaks: () => world.breaks(),
    fails: () => {
      const error = one(["ratelimited", "internal_error", "service_unavailable"]);
      const often = one([0.1, 0.5, 1]);
      world.fails = () => (drawn() < often ? error : undefined);
      world.after(one([1, 5, 12]) * MINUTE, () => {
        world.fails = undefined;
      });
    },
    takesNone: () => {
      if (world.takes) {
        world.takes = false;
        world.after(one([1, 5, 10]) * MINUTE, () => {
          world.takes = true;
        });
      }
    },
    wait: () => world.pass(one([5, 20, 120]) * MINUTE),
  };
  world.start();
  await world.pass(90 * SECOND);
  const things = Object.entries(HOURS[kind]).flatMap(([thing, times]) =>
    Array<string>(times).fill(thing),
  );
  for (let step = 0; step < 60; step += 1) {
    await happens[things[Math.floor(drawn() * things.length)] ?? "wait"]?.();
    await world.pass(one([0.3, 1, 1, 5, 20, 60, 180]) * SECOND);
  }
  // All is well again, and there is time for every pass of a read.
  world.takes = true;
  world.fails = undefined;
  await happens.start?.();
  await world.pass(100 * MINUTE);
  await world.stop();
  return world.wrongs();
}

/** The seeds run: in all but those of one digit an earlier source lost a message, or its count. */
const SEEDS = {
  calm: [167, 185, 294, 521, 1, 2, 3, 4],
  "in threads": [98, 140, 241, 470, 488, 555, 1, 2],
  "with a messenger that fails": [51, 73, 106, 146, 362, 394, 493, 543, 565, 1],
  "with a console that takes no wake": [
    28, 49, 87, 103, 136, 144, 146, 153, 159, 179, 229, 418, 476, 1,
  ],
} as const satisfies Record<keyof typeof HOURS, readonly number[]>;

describe("the slack wake source, over hours in which anything may happen", () => {
  /** The hours every one below begins with: a runner stopped for a while, and started again. */
  const started = async (): Promise<{
    readonly world: SlackWorld;
    readonly writes: (channel: string, count: number, every: number) => Promise<void>;
  }> => {
    const world = new SlackWorld(slack, PLACES);
    world.start();
    await world.pass(5 * MINUTE);
    await world.stop();
    await world.pass(10 * MINUTE);
    world.start();
    const writes = async (channel: string, count: number, every: number): Promise<void> => {
      for (let written = 0; written < count; written += 1) {
        world.write(channel, "U0TOM", `<@${ME}> asks`);
        await world.pass(every);
      }
    };
    return { world, writes };
  };

  it("takes nothing for told that nobody read between what a read of the gap knew and what the wake's own read reaches", async () => {
    const { world, writes } = await started();
    await world.pass(10);
    world.takes = false;
    // The read of the gap finds the first of these. The others are heard, and forgotten with
    // the connection before the console takes a wake again.
    await writes("D0TOM", 12, 100);
    await world.pass(30 * SECOND);
    await writes("D0TOM", 60, SECOND);
    world.breaks();
    await world.pass(10 * SECOND);
    world.takes = true;
    await writes("D0TOM", 1, 100 * MINUTE);
    expect(world.wrongs()).toEqual([]);
  });

  it("takes nothing for told that was written as the connection broke, between what a read of the gap knew and what the next connection heard", async () => {
    const { world, writes } = await started();
    await world.pass(10);
    world.takes = false;
    await writes("D0TOM", 12, 100);
    await world.pass(30 * SECOND);
    world.breaks();
    await writes("D0TOM", 4, SECOND);
    // Not found by the next read before the console takes a wake, which counts what is held.
    world.fails = () => "internal_error";
    await world.pass(10 * SECOND);
    await writes("D0TOM", 60, SECOND);
    world.fails = undefined;
    world.takes = true;
    await writes("D0TOM", 1, 100 * MINUTE);
    expect(world.wrongs()).toEqual([]);
  });

  it("counts in the wake of a gathering what the console did not take of what was heard in its place", async () => {
    const { world, writes } = await started();
    await world.pass(5 * MINUTE);
    world.write("C0OPS", "U0TOM", "plain");
    await world.pass(36 * MINUTE);
    world.takes = false;
    // The read that begins for this one raises again nothing of what comes a minute later.
    await writes("C0DEV", 1, MINUTE);
    await writes("C0OPS", 70, SECOND);
    world.takes = true;
    await world.pass(100 * MINUTE);
    expect(world.wrongs()).toEqual([]);
  });

  it("takes nothing for told that was written as the messenger asked for a new connection, which took its time", async () => {
    const { world, writes } = await started();
    await world.pass(MINUTE);
    world.takes = false;
    await writes("D0TOM", 20, 200);
    await world.pass(20 * SECOND);
    world.opening = 13 * SECOND;
    world.asksAnew();
    await world.pass(2 * SECOND);
    await writes("D0TOM", 3, 100);
    await world.pass(13 * SECOND);
    // More of them than the wake's own read reaches, which would else have seen the three.
    await writes("D0TOM", 70, 60);
    world.takes = true;
    await writes("D0TOM", 1, 100 * MINUTE);
    expect(world.wrongs()).toEqual([]);
  });

  it.each(
    (Object.keys(SEEDS) as (keyof typeof SEEDS)[]).flatMap((kind) =>
      SEEDS[kind].map((seed) => [kind, seed] as const),
    ),
  )("says what is said to the agent once, or counts it: hours %s, %i", async (kind, seed) => {
    expect(await wrongsOf(kind, seed)).toEqual([]);
  });
});
