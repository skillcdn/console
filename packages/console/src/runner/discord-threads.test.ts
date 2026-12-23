import { describe, expect, it } from "vitest";
import { discordState, discordStateBegins, discordStateTakes } from "./discord-event.js";
import { followedAs, keepDiscord, saidAs } from "./discord-kept.js";
import { type DiscordClient, discordClient } from "./discord-rest.js";
import { DISCORD_WORD_TRIES, DISCORD_WORD_WAIT_MS, discordThreads } from "./discord-threads.js";
import { MAX_KEPT } from "./messenger-kept.js";
import {
  type AskedOfDiscord,
  BOT,
  CHANNEL,
  type DiscordAnswer,
  fakeDiscord,
  SERVER,
  THREAD,
  TOKEN,
} from "./testing/discord.js";
import { AT, idAt, serverOf, threadOf } from "./testing/discord-frames.js";
import type { WakeListen } from "./types.js";

// What the account said of a thread, brought about at a Discord the test speaks for: every
// answer is invented, and some are what Discord would never answer. Nothing connects anywhere.

const OTHER = "700000000000000012";
const join = (thread = THREAD): string => `PUT /channels/${thread}/thread-members/@me`;
const leave = (thread = THREAD): string => `DELETE /channels/${thread}/thread-members/@me`;

/** A moment as Discord writes one, so long before the tests' moment. */
const stamp = (before: number): string =>
  new Date(AT - before).toISOString().replace("Z", "000+00:00");
/** The bot a member of the thread, since so long before the tests' moment. */
const since = (before: number): Record<string, unknown> =>
  threadOf({ member: { join_timestamp: stamp(before) } });

const word = (thread: string, off: boolean, at = AT - 60_000): WakeListen => ({
  conversation: CHANNEL,
  thread,
  off,
  at,
});

/** The part at work in a server whose threads the test names, with the words the test says. */
function part(
  over: {
    readonly said?: WakeListen[];
    readonly threads?: readonly Record<string, unknown>[];
    readonly rest?: (asked: AskedOfDiscord) => DiscordAnswer | undefined;
    readonly kept?: Map<string, string>;
  } = {},
) {
  const said = over.said ?? [];
  const t = fakeDiscord({
    listens: () => said,
    ...(over.rest === undefined ? {} : { rest: over.rest }),
    ...(over.kept === undefined ? {} : { kept: over.kept }),
  });
  const state = discordState();
  discordStateBegins(state, BOT);
  discordStateTakes(state, "GUILD_CREATE", serverOf({ threads: over.threads ?? [] }));
  let client: DiscordClient | undefined = discordClient(t.host, TOKEN);
  const threads = discordThreads({ host: t.host, state, client: () => client, now: t.now });
  return {
    ...t,
    said,
    state,
    threads,
    asks: (): string[] => t.asked.map((one) => `${one.method} ${one.path}`),
    /** The account keeps no token any more. */
    drop: (): void => {
      client = undefined;
    },
    /** Looks, and lets every call that answers at once be over. */
    look: async (): Promise<void> => {
      threads.look();
      await t.settle();
    },
  };
}

const refuses =
  (method: string, status: number, json: unknown, headers?: Record<string, string>) =>
  (asked: AskedOfDiscord): DiscordAnswer | undefined =>
    asked.method === method
      ? { status, json, ...(headers === undefined ? {} : { headers }) }
      : undefined;

describe("a thread joined and left as the account said", () => {
  it("joins a thread the account said to follow, once, and knows the bot as a member from the answer", async () => {
    const t = part({ said: [word(THREAD, false)], threads: [threadOf()] });
    await t.look();
    await t.look();
    expect(t.asks()).toEqual([join()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.state.threads.get(THREAD)).toMatchObject({ member: true, joined: AT });
    expect(t.log).toEqual([]);
    // A runner started again, which kept the word as brought about, asks nothing.
    const again = part({ said: [word(THREAD, false)], threads: [threadOf()], kept: t.kept });
    await again.look();
    expect(again.asks()).toEqual([]);
    await t.threads.end();
    await again.threads.end();
  });

  it("leaves a thread the account let go, and asks nothing where the source knows the word as done", async () => {
    const t = part({ said: [word(THREAD, true)], threads: [since(90_000)] });
    await t.look();
    expect(t.asks()).toEqual([leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.state.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
    // A member already of a thread to follow, and no member of one let go: no call says more.
    const done = part({
      said: [word(THREAD, false), word(OTHER, true)],
      threads: [since(90_000), threadOf({ id: OTHER })],
    });
    await done.look();
    expect(done.asks()).toEqual([]);
    expect(done.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(done.kept.get(saidAs(OTHER))).toBe(String(AT - 60_000));
    await t.threads.end();
    await done.threads.end();
  });

  it("leaves no thread whose membership began after the word, with nothing kept", async () => {
    const t = part({ said: [word(THREAD, true)], threads: [since(30_000)] });
    await t.look();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([]);
    // Nothing is kept, and nothing needs to be: Discord says the membership whenever a session begins.
    expect(t.kept.size).toBe(0);
    // Where Discord says no moment, the word stands, and the bot leaves.
    const unsaid = part({ said: [word(THREAD, true)], threads: [threadOf({ member: {} })] });
    await unsaid.look();
    expect(unsaid.asks()).toEqual([leave()]);
    await t.threads.end();
    await unsaid.threads.end();
  });

  it("leaves no thread the account wrote in or was named in after the word, and keeps what says so among the latest", async () => {
    /** What is kept, counting how often anything is written to it. */
    class Counted extends Map<string, string> {
      written = 0;
      override set(name: string, value: string): this {
        this.written += 1;
        return super.set(name, value);
      }
    }
    const kept = new Counted([[followedAs(THREAD), idAt(30_000)]]);
    const t = part({ said: [word(THREAD, true)], threads: [since(90_000)], kept });
    await t.look();
    expect(t.asks()).toEqual([]);
    // The word is not done with: it is outweighed for as long as the name is kept.
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    // A busy day's names would let the name go; kept again after whatever else was kept, it stays.
    for (let round = 0; round < 3; round += 1) {
      for (let n = 0; n < MAX_KEPT - 1; n += 1) {
        keepDiscord(t.kept, `carried:${idAt(0, round * MAX_KEPT + n)}`, "said");
      }
      await t.look();
      expect([...t.kept.keys()].at(-1)).toBe(followedAs(THREAD));
    }
    expect(t.kept.get(followedAs(THREAD))).toBe(idAt(30_000));
    expect(t.asks()).toEqual([]);
    // Nothing was kept since: a look writes nothing, however many there are.
    const written = kept.written;
    for (let looks = 0; looks < 10; looks += 1) {
      await t.pass(15_000);
      await t.look();
    }
    expect(kept.written).toBe(written);
    // A message from before the word outweighs nothing.
    const before = part({
      said: [word(THREAD, true)],
      threads: [since(90_000)],
      kept: new Map([[followedAs(THREAD), idAt(70_000)]]),
    });
    await before.look();
    expect(before.asks()).toEqual([leave()]);
    await t.threads.end();
    await before.threads.end();
  });

  it("takes the two spellings of a thread for one place, and its last word for the word", async () => {
    // Named under its channel to follow, and by its own id to let go, later.
    const said: WakeListen[] = [
      word(THREAD, false, AT - 60_000),
      { conversation: THREAD, off: true, at: AT - 30_000 },
    ];
    const t = part({ said, threads: [since(90_000)] });
    await t.look();
    expect(t.asks()).toEqual([leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 30_000));
    // The other way round, the bot joins; and a word by a thread's own id is a thread's word
    // only where the source knows the thread: any other id is a channel's.
    const other = part({
      said: [
        { conversation: THREAD, off: true, at: AT - 60_000 },
        word(THREAD, false, AT - 30_000),
        { conversation: CHANNEL, off: true, at: AT },
        { conversation: OTHER, off: false, at: AT },
        { conversation: CHANNEL, thread: "a thread", off: false, at: AT },
      ],
      threads: [threadOf()],
    });
    await other.look();
    expect(other.asks()).toEqual([join()]);
    await t.threads.end();
    await other.threads.end();
  });
});

describe("a call that holds nothing and is asked by what stands at its turn", () => {
  it("ends a call Discord does not answer within the wait a wake's reads have, and goes on to the next", async () => {
    const t = part({
      said: [word(THREAD, false), word(OTHER, false)],
      threads: [threadOf(), threadOf({ id: OTHER })],
      rest: (asked) => (asked.path.includes(THREAD) ? { silent: true } : undefined),
    });
    await t.look();
    expect(t.asks()).toEqual([join()]);
    await t.pass(4999);
    expect(t.asks()).toEqual([join()]);
    await t.pass(1);
    expect(t.asks()).toEqual([join(), join(OTHER)]);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.kept.get(saidAs(OTHER))).toBe(String(AT - 60_000));
    expect(t.log).toEqual([
      "the discord wake source could not join a thread as the account said (no_answer)",
    ]);
    await t.threads.end();
  });

  it("asks whether a word still holds when its call's turn comes", async () => {
    const said = [word(OTHER, false), word(THREAD, true)];
    const t = part({
      said,
      threads: [threadOf({ id: OTHER }), since(90_000)],
      rest: (asked) => (asked.path.includes(OTHER) ? { silent: true } : undefined),
    });
    await t.look();
    // The leave waits behind a call under way; meanwhile the account writes in the thread.
    keepDiscord(t.kept, followedAs(THREAD), idAt(-1000));
    await t.pass(5000);
    expect(t.asks()).toEqual([join(OTHER)]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    // Or says another word of it: the last word is the one brought about.
    const changed = part({
      said: [word(OTHER, false), word(THREAD, true)],
      threads: [threadOf({ id: OTHER }), since(90_000)],
      rest: (asked) => (asked.path.includes(OTHER) ? { silent: true } : undefined),
    });
    await changed.look();
    changed.said.push(word(THREAD, false, AT + 1000));
    await changed.pass(5000);
    expect(changed.asks()).toEqual([join(OTHER)]);
    expect(changed.kept.get(saidAs(THREAD))).toBe(String(AT + 1000));
    await t.threads.end();
    await changed.threads.end();
  });

  it("goes back into a thread the account followed again while the bot was leaving it", async () => {
    let answer = (): void => undefined;
    const t = part({
      said: [word(THREAD, true)],
      threads: [since(90_000)],
    });
    // Discord answers the leave when the test says so.
    const fetch = t.host.fetch;
    t.host.fetch = async (url, init) => {
      if (init.method === "DELETE") {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
      }
      return fetch(url, init);
    };
    await t.look();
    keepDiscord(t.kept, followedAs(THREAD), idAt(-1000));
    answer();
    await t.settle();
    expect(t.asks()).toEqual([leave(), join()]);
    expect(t.state.threads.get(THREAD)).toMatchObject({ member: true, joined: AT });
    expect(t.log).toEqual([]);
    // From then on Discord says a membership begun after the word, and nothing is asked.
    await t.look();
    expect(t.asks()).toHaveLength(2);
    await t.threads.end();
  });

  it("says nothing of a word whose call the runner's stop ended", async () => {
    const t = part({
      said: [word(THREAD, false)],
      threads: [threadOf()],
      rest: () => ({ silent: true }),
    });
    await t.look();
    await t.threads.end();
    expect(t.log).toEqual([]);
    expect(t.kept.size).toBe(0);
    // Nothing is lined up once it ended.
    await t.look();
    t.threads.wrote(OTHER);
    await t.settle();
    expect(t.asks()).toEqual([join()]);
  });
});

describe("a word Discord did not bring about", () => {
  it("is done with where Discord refuses it for the thread's own sake, and the line says why", async () => {
    const t = part({
      said: [word(THREAD, false)],
      threads: [threadOf()],
      rest: refuses("PUT", 403, { code: 50001, message: "Missing Access" }),
    });
    await t.look();
    await t.pass(DISCORD_WORD_WAIT_MS);
    await t.look();
    expect(t.asks()).toEqual([join()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.log).toEqual([
      "the discord wake source could not join a thread as the account said (missing_access)",
    ]);
    // A thread to leave that Discord does not know is none the bot is in.
    const gone = part({
      said: [word(THREAD, true)],
      rest: refuses("DELETE", 404, { code: 10003, message: "Unknown Channel" }),
    });
    await gone.look();
    expect(gone.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.threads.end();
    await gone.threads.end();
  });

  it("waits for an archived thread, and for one that hangs from no message yet, to be heard of", async () => {
    for (const [off, status, json, why] of [
      [true, 400, { code: 50083, message: "Thread is archived" }, "thread_archived"],
      [false, 400, { code: 50083, message: "Thread is archived" }, "thread_archived"],
      [false, 404, { code: 10003, message: "Unknown Channel" }, "unknown_channel"],
    ] as const) {
      let refused = true;
      const t = part({
        said: [word(THREAD, off)],
        rest: (asked) =>
          refused && asked.path.includes("thread-members") ? { status, json } : undefined,
      });
      const call = off ? leave() : join();
      await t.look();
      await t.pass(60 * 60_000);
      await t.look();
      expect(t.asks(), why).toEqual([call]);
      expect(t.kept.has(saidAs(THREAD)), why).toBe(false);
      expect(t.log, why).toEqual([
        `the discord wake source could not ${off ? "leave" : "join"} a thread as the account said (${why}); it is asked again once the thread is heard of`,
      ]);
      // Another thread heard of changes nothing; this one is asked of again, and done.
      t.threads.heardOf(OTHER);
      await t.settle();
      expect(t.asks(), why).toEqual([call]);
      refused = false;
      t.threads.heardOf(THREAD);
      await t.settle();
      expect(t.asks(), why).toEqual([call, call]);
      expect(t.kept.get(saidAs(THREAD)), why).toBe(String(AT - 60_000));
      // A thread nobody waited for is heard of at no cost.
      t.threads.heardOf(THREAD);
      await t.settle();
      expect(t.asks(), why).toHaveLength(2);
      await t.threads.end();
    }
  });

  it("asks again after a wait that doubles, so many times, and says so once at each end", async () => {
    const t = part({
      said: [word(THREAD, false)],
      threads: [threadOf()],
      rest: (asked) => (asked.method === "PUT" ? { fails: true } : undefined),
    });
    await t.look();
    expect(t.asks()).toHaveLength(1);
    // Not at every look: after a quarter of a minute, then half a minute, then a minute.
    let wait = DISCORD_WORD_WAIT_MS;
    for (let tries = 2; tries <= DISCORD_WORD_TRIES; tries += 1) {
      await t.pass(wait - 1);
      await t.look();
      expect(t.asks(), String(tries)).toHaveLength(tries - 1);
      await t.pass(1);
      await t.look();
      expect(t.asks(), String(tries)).toHaveLength(tries);
      wait *= 2;
    }
    // Given up: a day of looks asks nothing more.
    for (let hour = 0; hour < 24; hour += 1) {
      await t.pass(60 * 60_000);
      await t.look();
    }
    expect(t.asks()).toHaveLength(DISCORD_WORD_TRIES);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.log).toEqual([
      "the discord wake source could not join a thread as the account said (failed)",
      `the discord wake source could not join a thread as the account said (failed), ${DISCORD_WORD_TRIES} times: it is asked no more until a session begins anew or the account says so again`,
    ]);
    // A session begun anew asks again, and so does the account saying the word again.
    t.threads.anew();
    await t.look();
    expect(t.asks()).toHaveLength(DISCORD_WORD_TRIES + 1);
    t.said.splice(0, 1, word(THREAD, false, AT + 5000));
    await t.look();
    expect(t.asks()).toHaveLength(DISCORD_WORD_TRIES + 2);
    await t.threads.end();
  });

  it("counts no word as done that a refused token or a limit on requests kept from Discord", async () => {
    let refused = true;
    const token = part({
      said: [word(THREAD, false)],
      threads: [threadOf()],
      rest: (asked) =>
        refused && asked.method === "PUT"
          ? { status: 401, json: { code: 0, message: "401: Unauthorized" } }
          : undefined,
    });
    await token.look();
    expect(token.kept.has(saidAs(THREAD))).toBe(false);
    expect(token.log).toEqual([
      "the discord wake source could not join a thread as the account said (unauthorized)",
    ]);
    refused = false;
    await token.pass(DISCORD_WORD_WAIT_MS);
    await token.look();
    expect(token.asks()).toEqual([join(), join()]);
    expect(token.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await token.threads.end();

    // A limit that outlasts the patience of a call: asked no sooner than Discord says.
    let held = true;
    const limited = part({
      said: [word(THREAD, true)],
      threads: [since(90_000)],
      rest: (asked) =>
        asked.method === "DELETE" && held
          ? { status: 429, json: { retry_after: 100, global: false } }
          : undefined,
    });
    await limited.look();
    held = false;
    await limited.pass(99_000);
    await limited.look();
    expect(limited.asks()).toEqual([leave()]);
    expect(limited.kept.has(saidAs(THREAD))).toBe(false);
    await limited.pass(1000);
    await limited.look();
    expect(limited.asks()).toEqual([leave(), leave()]);
    expect(limited.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await limited.threads.end();
  });

  it("asks nothing while the account keeps no token", async () => {
    const t = part({ said: [word(THREAD, false)], threads: [threadOf()] });
    t.drop();
    await t.look();
    t.threads.wrote(THREAD);
    await t.settle();
    expect(t.asks()).toEqual([]);
    expect(t.kept.size).toBe(0);
    await t.threads.end();
  });
});

describe("a thread the account wrote in", () => {
  it("is joined where the bot is no member, once a session, and the line says a refusal once", async () => {
    const t = part({ threads: [threadOf()] });
    t.threads.wrote(THREAD);
    t.threads.wrote(THREAD);
    await t.settle();
    t.threads.wrote(THREAD);
    await t.settle();
    expect(t.asks()).toEqual([join()]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    // No word was said: nothing is kept of one.
    expect(t.kept.size).toBe(0);
    await t.threads.end();

    const member = part({ threads: [since(90_000)] });
    member.threads.wrote(THREAD);
    await member.settle();
    expect(member.asks()).toEqual([]);
    await member.threads.end();

    const refused = part({
      threads: [threadOf()],
      rest: refuses("PUT", 403, { code: 50001, message: "Missing Access" }),
    });
    refused.threads.wrote(THREAD);
    await refused.settle();
    refused.threads.wrote(THREAD);
    await refused.pass(60 * 60_000);
    await refused.look();
    expect(refused.asks()).toEqual([join()]);
    expect(refused.log).toEqual([
      "the discord wake source could not join a thread the account wrote in (missing_access)",
    ]);
    // A session begun anew forgets which it asked for.
    refused.threads.anew();
    refused.threads.wrote(THREAD);
    await refused.settle();
    expect(refused.asks()).toEqual([join(), join()]);
    await refused.threads.end();
  });

  it("is not joined where the account let it go after the message, and is where the message outweighs the word", async () => {
    // The word is later than anything kept: the thread stays let go.
    const letGo = part({ said: [word(THREAD, true)], threads: [threadOf()] });
    letGo.threads.wrote(THREAD);
    await letGo.settle();
    expect(letGo.asks()).toEqual([]);
    await letGo.threads.end();
    // The account wrote there after the word, which the source keeps: the bot joins, and the
    // membership begun then is what outweighs the word from there on.
    const again = part({
      said: [word(THREAD, true)],
      threads: [threadOf()],
      kept: new Map([
        [followedAs(THREAD), idAt(1000)],
        [saidAs(THREAD), String(AT - 60_000)],
      ]),
    });
    again.threads.wrote(THREAD);
    await again.settle();
    expect(again.asks()).toEqual([join()]);
    again.kept.delete(followedAs(THREAD));
    again.kept.delete(saidAs(THREAD));
    await again.look();
    expect(again.asks()).toEqual([join()]);
    await again.threads.end();
  });
});

describe("words that are many, or none of a thread", () => {
  it("looks at a thousand words within their bounds, each thread once", async () => {
    const said: WakeListen[] = Array.from({ length: 1000 }, (_, n) =>
      word(String(710_000_000_000_000_000n + BigInt(n % 10)), false, AT - n),
    );
    const t = part({ said });
    await t.look();
    await t.look();
    expect(t.asks()).toHaveLength(10);
    expect(new Set(t.asks()).size).toBe(10);
    expect(t.state.servers.has(SERVER)).toBe(true);
    await t.threads.end();
  });
});
