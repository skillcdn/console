import { describe, expect, it } from "vitest";
import {
  discordState,
  discordStateAsks,
  discordStateBegins,
  discordStateJoined,
  discordStateLearns,
  discordStateTakes,
} from "./discord-event.js";
import {
  DISCORD_SAID_MOST,
  discordKeptFits,
  followedAs,
  keepDiscord,
  keepSaid,
  keepUnseen,
  owedAs,
  saidAs,
  unseenAs,
} from "./discord-kept.js";
import { type DiscordClient, discordChannelOf, discordClient } from "./discord-rest.js";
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
const get = (thread = THREAD): string => `GET /channels/${thread}`;
/** Discord answers the question of a thread with this, and every other call as it does. */
const answers =
  (json: () => unknown) =>
  (asked: AskedOfDiscord): DiscordAnswer | undefined =>
    asked.method === "GET" ? { status: 200, json: json() } : undefined;
/** The event that says the bot a member of the thread, since so long before the tests' moment. */
const memberSince = (before: number): Record<string, unknown> => ({
  id: THREAD,
  guild_id: SERVER,
  user_id: BOT,
  join_timestamp: stamp(before),
  flags: 0,
});
const ARCHIVED = { code: 50083, message: "Thread is archived" };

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
    /** The account keeps another token: the source's calls are others, made with that one. */
    anew: (): void => {
      client = discordClient(t.host, TOKEN);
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
    // A thread to leave that Discord does not know is none the bot is in: at the leave, and at
    // the question asked before it where the source knows nothing of the thread.
    for (const [method, threads] of [
      ["DELETE", [since(90_000)]],
      ["GET", []],
    ] as const) {
      const gone = part({
        said: [word(THREAD, true)],
        threads,
        rest: refuses(method, 404, { code: 10003, message: "Unknown Channel" }),
      });
      await gone.look();
      expect(gone.asks(), method).toEqual([method === "GET" ? get() : leave()]);
      expect(gone.kept.get(saidAs(THREAD)), method).toBe(String(AT - 60_000));
      await gone.threads.end();
    }
    await t.threads.end();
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
        // A thread to leave is one the source knows the bot in; one to follow it knows nothing of.
        threads: off ? [since(90_000)] : [],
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
        `the discord wake source could not ${off ? "leave" : "join"} a thread as the account said (${why}); it is asked again once the thread is heard of in a server the source reads, or once the account says so again`,
      ]);
      // Another thread heard of changes nothing, and nor does this one said archived: an
      // archived thread is neither joined nor left, so the answer is known.
      t.threads.heardOf(OTHER);
      await t.settle();
      expect(t.asks(), why).toEqual([call]);
      const archived = { thread_metadata: { archived: true, locked: false } };
      discordStateTakes(t.state, "THREAD_UPDATE", threadOf(archived));
      t.threads.heardOf(THREAD);
      await t.settle();
      await t.pass(60 * 60_000);
      await t.look();
      expect(t.asks(), why).toEqual([call]);
      // Said as one that is not archived, it is asked of again, and done.
      refused = false;
      discordStateTakes(
        t.state,
        why === "unknown_channel" ? "THREAD_CREATE" : "THREAD_UPDATE",
        threadOf(),
      );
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
    // Nothing more is asked with the token Discord refused: the word is brought about with
    // the one the account keeps next.
    await token.pass(DISCORD_WORD_WAIT_MS);
    await token.look();
    expect(token.asks()).toEqual([join()]);
    refused = false;
    token.anew();
    await token.pass(DISCORD_WORD_WAIT_MS * 2);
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

  it("asks again of what no answer of Discord's own refused, a join, a leave and the question alike: a door before Discord takes no word for good", async () => {
    for (const [status, json, why] of [
      [407, { message: "Proxy Authentication Required" }, "http_407"],
      [400, { message: "Bad Request" }, "http_400"],
      [404, { message: "404: Not Found", code: 0 }, "http_404"],
      [302, undefined, "http_302"],
      [400, { message: "Try again a little later", code: 130000 }, "overloaded"],
    ] as const) {
      for (const [method, off, threads, does, asks] of [
        ["PUT", false, [threadOf()], "join a thread as the account said", [join(), join()]],
        ["DELETE", true, [since(90_000)], "leave a thread as the account said", [leave(), leave()]],
        [
          "GET",
          true,
          [],
          "ask Discord of a thread the account let go",
          // Answered then, it names the bot a member since before the word, and the bot leaves.
          [get(), get(), leave()],
        ],
      ] as const) {
        const name = `${method} ${why}`;
        let shut = true;
        const t = part({
          said: [word(THREAD, off)],
          threads,
          rest: (asked) =>
            asked.method !== method
              ? undefined
              : shut
                ? { status, json }
                : method === "GET"
                  ? { status: 200, json: since(90_000) }
                  : undefined,
        });
        await t.look();
        // Neither done with nor waiting for the thread to be heard of.
        expect(t.kept.size, name).toBe(0);
        expect(t.log, name).toEqual([`the discord wake source could not ${does} (${why})`]);
        shut = false;
        await t.pass(DISCORD_WORD_WAIT_MS);
        await t.look();
        expect(t.asks(), name).toEqual(asks);
        expect(t.kept.get(saidAs(THREAD)), name).toBe(String(AT - 60_000));
        expect(t.state.threads.get(THREAD)?.member, name).toBe(!off);
        await t.threads.end();
      }
    }
    // A 403 with no code is the sight of a thread refused only where there is one to leave.
    let shut = true;
    const t = part({
      said: [word(THREAD, false)],
      threads: [threadOf()],
      rest: (asked) =>
        asked.method === "PUT" && shut ? { status: 403, json: { message: "No" } } : undefined,
    });
    await t.look();
    shut = false;
    await t.pass(DISCORD_WORD_WAIT_MS);
    await t.look();
    expect(t.asks()).toEqual([join(), join()]);
    await t.threads.end();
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
    // A look tries nothing again, however long: only the account writing there again does.
    await refused.pass(60 * 60_000);
    await refused.look();
    expect(refused.asks()).toEqual([join()]);
    expect(refused.log).toEqual([
      "the discord wake source could not join a thread the account wrote in or was named in (missing_access)",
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

describe("a thread let go of which nothing says whether the bot is a member", () => {
  it("asks Discord of the thread first, and leaves only where the bot has been a member since before the word", async () => {
    // A member since after the word: followed again, nothing is left, and nothing asked twice.
    const after = part({ said: [word(THREAD, true)], rest: answers(() => since(30_000)) });
    await after.look();
    for (let looks = 0; looks < 20; looks += 1) {
      await after.pass(15_000);
      await after.look();
    }
    expect(after.asks()).toEqual([get()]);
    expect(after.kept.has(saidAs(THREAD))).toBe(false);
    expect(after.state.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 30_000 });
    expect(after.log).toEqual([]);
    // A member since before it: the bot leaves.
    const before = part({ said: [word(THREAD, true)], rest: answers(() => since(90_000)) });
    await before.look();
    expect(before.asks()).toEqual([get(), leave()]);
    expect(before.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(before.state.threads.get(THREAD)).toMatchObject({ member: false });
    // No member, or no thread at all: done with, and no call leaves anything.
    for (const json of [threadOf(), { id: THREAD, type: 0, guild_id: SERVER }]) {
      const none = part({ said: [word(THREAD, true)], rest: answers(() => json) });
      await none.look();
      await none.look();
      expect(none.asks()).toEqual([get()]);
      expect(none.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
      expect(none.log).toEqual([]);
      await none.threads.end();
    }
    await after.threads.end();
    await before.threads.end();
  });

  it("leaves nothing while Discord does not answer the question, and asks it again as a call is", async () => {
    let answered = false;
    const t = part({
      said: [word(THREAD, true)],
      rest: (asked) =>
        asked.method !== "GET"
          ? undefined
          : answered
            ? { status: 200, json: since(90_000) }
            : { fails: true },
    });
    await t.look();
    await t.pass(DISCORD_WORD_WAIT_MS - 1);
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.log).toEqual([
      "the discord wake source could not ask Discord of a thread the account let go (failed)",
    ]);
    answered = true;
    await t.pass(1);
    await t.look();
    expect(t.asks()).toEqual([get(), get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.threads.end();
  });

  it("asks once of a thread in a server the source does not know, and no more for an event the source takes nothing of", async () => {
    const far = threadOf({
      guild_id: "700000000000000099",
      member: { join_timestamp: stamp(30_000) },
    });
    const t = part({ said: [word(THREAD, true)], rest: answers(() => far) });
    await t.look();
    for (let looks = 0; looks < 20; looks += 1) {
      await t.pass(15_000);
      await t.look();
    }
    expect(t.asks()).toEqual([get()]);
    expect(t.state.threads.has(THREAD)).toBe(false);
    // An event of that thread is none the source takes: nothing says the thread as one that
    // is not archived, and nothing is asked.
    discordStateTakes(t.state, "THREAD_UPDATE", far);
    t.threads.heardOf(THREAD);
    await t.settle();
    expect(t.state.threads.has(THREAD)).toBe(false);
    expect(t.asks()).toEqual([get()]);
    // The account says the word again: asked afresh, and the bot leaves what began before it.
    t.said.push(word(THREAD, true, AT + 1000));
    await t.look();
    expect(t.asks()).toEqual([get(), get(), leave()]);
    expect(t.log).toEqual([]);
    await t.threads.end();
  });

  it("settles no word on an event that says nothing of the membership", async () => {
    const t = part({ said: [word(THREAD, true)] });
    // The thread came back: the event names it, and says nothing of the bot.
    discordStateTakes(t.state, "THREAD_UPDATE", threadOf());
    expect(t.state.threads.get(THREAD)).toMatchObject({ member: false, unsure: true });
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    // The membership arrives in an event of its own, begun before the word: the bot leaves.
    discordStateTakes(t.state, "THREAD_MEMBER_UPDATE", memberSince(90_000));
    expect(t.state.threads.get(THREAD)?.unsure).toBeUndefined();
    await t.pass(DISCORD_WORD_WAIT_MS);
    await t.look();
    expect(t.asks()).toEqual([get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    // What a session says of its threads does say the membership: no member, nothing to leave.
    const said = part({ said: [word(THREAD, true)], threads: [threadOf()] });
    discordStateTakes(said.state, "THREAD_UPDATE", threadOf());
    expect(said.state.threads.get(THREAD)?.unsure).toBeUndefined();
    await said.look();
    expect(said.asks()).toEqual([]);
    expect(said.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.threads.end();
    await said.threads.end();
  });

  it("lets a word said while its own join was on its way win over that join", async () => {
    for (const how of [
      "a word",
      "a word, echoed",
      "a message of its own",
      "a message of its own, and the word looked at before Discord answers",
    ] as const) {
      let answer = (): void => undefined;
      const own = how.startsWith("a message of its own");
      const t = part({
        said: own ? [] : [word(THREAD, false)],
        threads: [threadOf()],
        // The account wrote in the thread, which the source keeps.
        kept: new Map(own ? [[followedAs(THREAD), idAt(2000)]] : []),
      });
      // Discord answers the join when the test says so.
      const fetch = t.host.fetch;
      t.host.fetch = async (url, init) => {
        if (init.method === "PUT") {
          await new Promise<void>((resolve) => {
            answer = resolve;
          });
        }
        return fetch(url, init);
      };
      if (own) {
        t.threads.wrote(THREAD);
        await t.settle();
      } else {
        await t.look();
      }
      // The account lets the thread go before the join is answered.
      t.said.push(word(THREAD, true, AT - 1000));
      if (how.endsWith("before Discord answers")) {
        t.threads.look();
        await t.settle();
      }
      answer();
      await t.settle();
      expect(t.state.threads.get(THREAD), how).toMatchObject({ member: true, joined: AT });
      if (how === "a word, echoed") {
        // Discord says the membership the join began, in an event of its own.
        discordStateTakes(t.state, "THREAD_MEMBER_UPDATE", memberSince(0));
      }
      await t.look();
      expect(t.asks(), how).toEqual([join(), leave()]);
      expect(t.kept.get(saidAs(THREAD)), how).toBe(String(AT - 1000));
      await t.threads.end();
    }
  });
});

describe("a thread to leave that Discord refuses the bot the sight of", () => {
  const DENIED = { code: 50001, message: "Missing Access" };
  /** Discord says the threads of the channel again, as it does once the bot sees the channel, with the bot's member of the thread. */
  const seenAgain = { guild_id: SERVER, channel_ids: [CHANNEL], threads: [threadOf()] };

  it("waits where the question is refused so, and leaves once the thread is said again", async () => {
    let denied = true;
    const t = part({
      said: [word(THREAD, true)],
      rest: (asked) =>
        asked.method !== "GET"
          ? undefined
          : denied
            ? { status: 403, json: DENIED }
            : { status: 200, json: since(90_000) },
    });
    await t.look();
    for (let looks = 0; looks < 20; looks += 1) {
      await t.pass(15_000);
      await t.look();
    }
    expect(t.asks()).toEqual([get()]);
    // Discord takes nobody out of a thread for that: the word is not done with.
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    const line =
      "the discord wake source could not ask Discord of a thread the account let go (missing_access); it is asked again once the thread is heard of in a server the source reads, or once the account says so again";
    expect(t.log).toEqual([line]);
    // The bot sees the channel again: Discord says its threads with the bot's member, in no
    // event of the thread, and the next look finds the thread known.
    denied = false;
    discordStateTakes(t.state, "THREAD_LIST_SYNC", {
      ...seenAgain,
      members: [memberSince(90_000)],
    });
    await t.look();
    expect(t.asks()).toEqual([get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.log).toEqual([line]);
    await t.threads.end();
  });

  it("waits where the leave is refused so, of a thread the source knows the bot in, and for a 403 that names no reason", async () => {
    for (const [json, why] of [
      [DENIED, "missing_access"],
      [{ code: 50013, message: "Missing Permissions" }, "missing_permissions"],
      [{ message: "Forbidden" }, "http_403"],
    ] as const) {
      let denied = true;
      const t = part({
        said: [word(THREAD, true)],
        threads: [since(90_000)],
        rest: (asked) => (denied && asked.method === "DELETE" ? { status: 403, json } : undefined),
      });
      await t.look();
      for (let looks = 0; looks < 20; looks += 1) {
        await t.pass(15_000);
        await t.look();
      }
      expect(t.asks(), why).toEqual([leave()]);
      expect(t.kept.has(saidAs(THREAD)), why).toBe(false);
      expect(t.log, why).toEqual([
        `the discord wake source could not leave a thread as the account said (${why}); it is asked again once the thread is heard of in a server the source reads, or once the account says so again`,
      ]);
      // Said again while Discord still refuses: asked once more, and no line twice.
      discordStateTakes(t.state, "THREAD_LIST_SYNC", {
        ...seenAgain,
        members: [memberSince(90_000)],
      });
      await t.look();
      await t.pass(60 * 60_000);
      await t.look();
      expect(t.asks(), why).toEqual([leave(), leave()]);
      expect(t.log, why).toHaveLength(1);
      denied = false;
      discordStateTakes(t.state, "THREAD_LIST_SYNC", {
        ...seenAgain,
        members: [memberSince(90_000)],
      });
      await t.look();
      expect(t.asks(), why).toEqual([leave(), leave(), leave()]);
      expect(t.kept.get(saidAs(THREAD)), why).toBe(String(AT - 60_000));
      await t.threads.end();
    }
  });

  it("waits where the question is refused so under any of its names, kept by a name of its own", async () => {
    for (const [json, why] of [
      [DENIED, "missing_access"],
      [{ code: 50013, message: "Missing Permissions" }, "missing_permissions"],
      [{ message: "Forbidden" }, "http_403"],
    ] as const) {
      const t = part({ said: [word(THREAD, true)], rest: refuses("GET", 403, json) });
      await t.look();
      for (let looks = 0; looks < 20; looks += 1) {
        await t.pass(15_000);
        await t.look();
      }
      expect(t.asks(), why).toEqual([get()]);
      expect(t.kept.has(saidAs(THREAD)), why).toBe(false);
      expect(t.kept.get(unseenAs(THREAD)), why).toBe(String(AT - 60_000));
      expect(t.log, why).toEqual([
        `the discord wake source could not ask Discord of a thread the account let go (${why}); it is asked again once the thread is heard of in a server the source reads, or once the account says so again`,
      ]);
      await t.threads.end();
    }
  });

  it("asks nothing of it again where nothing says the thread, in a session begun anew and in a runner started again, and says its line once a word", async () => {
    // Discord refuses the sight of a private thread the bot is no member of the same, and
    // nothing says that thread again.
    const line =
      "the discord wake source could not ask Discord of a thread the account let go (missing_access); it is asked again once the thread is heard of in a server the source reads, or once the account says so again";
    const said = [word(THREAD, true)];
    const t = part({ said, rest: refuses("GET", 403, DENIED) });
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.log).toEqual([line]);
    // A session begins anew and names no such thread.
    discordStateBegins(t.state, BOT);
    discordStateTakes(t.state, "GUILD_CREATE", serverOf());
    t.threads.anew();
    await t.look();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.log).toEqual([line]);
    await t.threads.end();
    // A runner started again, with what the one before it kept: no question, no line.
    const again = part({ said, kept: t.kept, rest: refuses("GET", 403, DENIED) });
    for (let looks = 0; looks < 20; looks += 1) {
      await again.look();
      await again.pass(15_000);
    }
    expect(again.asks()).toEqual([]);
    expect(again.log).toEqual([]);
    // Discord says something of the thread to that run: asked once more, and no line twice.
    discordStateTakes(again.state, "THREAD_UPDATE", threadOf());
    again.threads.heardOf(THREAD);
    await again.settle();
    await again.pass(60 * 60_000);
    await again.look();
    expect(again.asks()).toEqual([get()]);
    expect(again.log).toEqual([]);
    // The account says the word again: that word is asked of, and its line said.
    said.push(word(THREAD, true, AT + 5000));
    await again.look();
    await again.look();
    expect(again.asks()).toEqual([get(), get()]);
    expect(again.log).toEqual([line]);
    expect(again.kept.get(unseenAs(THREAD))).toBe(String(AT + 5000));
    // What was kept of the wait is let go with the word.
    said.splice(0, said.length, word(OTHER, true));
    await again.look();
    expect(again.kept.has(unseenAs(THREAD))).toBe(false);
    await again.threads.end();
  });

  it("is done with where Discord says the bot taken out of the thread, of one the source does not know too", async () => {
    const out = { id: THREAD, guild_id: SERVER, removed_member_ids: [BOT] };
    const t = part({ said: [word(THREAD, true)], rest: refuses("GET", 403, DENIED) });
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.state.threads.has(THREAD)).toBe(false);
    // There is nothing to leave: the word is done with, and nothing is asked.
    discordStateTakes(t.state, "THREAD_MEMBERS_UPDATE", out);
    t.threads.heardOf(THREAD);
    await t.settle();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.kept.has(unseenAs(THREAD))).toBe(false);
    expect(t.log).toHaveLength(1);
    await t.threads.end();
    // So where the wait is one a run before this one kept, and the next look is the first.
    const again = part({
      said: [word(THREAD, true)],
      kept: new Map([[unseenAs(THREAD), String(AT - 60_000)]]),
      rest: refuses("GET", 403, DENIED),
    });
    discordStateTakes(again.state, "THREAD_MEMBERS_UPDATE", out);
    again.threads.heardOf(THREAD);
    await again.look();
    expect(again.asks()).toEqual([]);
    expect(again.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(again.kept.has(unseenAs(THREAD))).toBe(false);
    expect(again.log).toEqual([]);
    await again.threads.end();
  });

  it("takes a word that the bot was taken out of a thread it knows nothing of for one of a thread that is not archived: the word that waited is done with as that event is heard", async () => {
    const out = { id: THREAD, guild_id: SERVER, removed_member_ids: [BOT] };
    const t = part({ said: [word(THREAD, true)], rest: refuses("GET", 403, DENIED) });
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.kept.get(unseenAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.state.threads.has(THREAD)).toBe(false);
    // Nothing is left to leave, and the word is done with at the event, with no look of the
    // source's between the two: a record that took the thread for archived would leave that
    // to the next look.
    discordStateTakes(t.state, "THREAD_MEMBERS_UPDATE", out);
    t.threads.heardOf(THREAD);
    await t.settle();
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.kept.has(unseenAs(THREAD))).toBe(false);
    expect(t.asks()).toEqual([get()]);
    await t.threads.end();
  });

  it("takes a word that the bot is a member of a thread it knows nothing of the same: the leave that waited is asked as that event is heard", async () => {
    const t = part({ said: [word(THREAD, true)], rest: refuses("GET", 403, DENIED) });
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.kept.get(unseenAs(THREAD))).toBe(String(AT - 60_000));
    // A member since before the word, as the event of the bot's own member says: there is a
    // thread to leave, and the leave is asked at the event. A record that took the thread
    // for archived would keep that word waiting at every look after it, and ask it never.
    discordStateTakes(t.state, "THREAD_MEMBER_UPDATE", memberSince(90_000));
    t.threads.heardOf(THREAD);
    await t.settle();
    expect(t.asks()).toEqual([get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.kept.has(unseenAs(THREAD))).toBe(false);
    expect(t.state.threads.get(THREAD)).toMatchObject({ member: false, bare: true });
    await t.threads.end();
    // Where the thread is archived after all, the word costs that one request, and waits
    // again however often the source looks.
    const archived = part({
      said: [word(THREAD, true)],
      rest: (asked) =>
        asked.method === "GET"
          ? { status: 403, json: DENIED }
          : asked.method === "DELETE"
            ? { status: 400, json: ARCHIVED }
            : undefined,
    });
    await archived.look();
    discordStateTakes(archived.state, "THREAD_MEMBER_UPDATE", memberSince(90_000));
    archived.threads.heardOf(THREAD);
    await archived.settle();
    for (let looks = 0; looks < 5; looks += 1) {
      await archived.pass(60 * 60_000);
      await archived.look();
    }
    expect(archived.asks()).toEqual([get(), leave()]);
    expect(archived.kept.has(saidAs(THREAD))).toBe(false);
    await archived.threads.end();
  });

  it("keeps the wait of a leave refused so: a runner started again asks the leave once where its session names the thread, and nothing where it names none", async () => {
    const said = [word(THREAD, true)];
    const refused = refuses("DELETE", 403, DENIED);
    const t = part({ said, threads: [since(90_000)], rest: refused });
    await t.look();
    expect(t.asks()).toEqual([leave()]);
    expect(t.kept.get(unseenAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.log).toEqual([
      "the discord wake source could not leave a thread as the account said (missing_access); it is asked again once the thread is heard of in a server the source reads, or once the account says so again",
    ]);
    await t.threads.end();
    // A runner started again whose session says the thread, the bot in it: heard of, the leave
    // is asked once more, and its line was said by the run before.
    const named = part({ said, threads: [since(90_000)], kept: new Map(t.kept), rest: refused });
    for (let looks = 0; looks < 20; looks += 1) {
      await named.look();
      await named.pass(15_000);
    }
    expect(named.asks()).toEqual([leave()]);
    expect(named.log).toEqual([]);
    expect(named.kept.get(unseenAs(THREAD))).toBe(String(AT - 60_000));
    expect(named.kept.has(saidAs(THREAD))).toBe(false);
    await named.threads.end();
    // One whose session names no such thread asks nothing: neither of the thread, nor to leave.
    const none = part({ said, kept: new Map(t.kept), rest: refused });
    for (let looks = 0; looks < 20; looks += 1) {
      await none.look();
      await none.pass(15_000);
    }
    expect(none.asks()).toEqual([]);
    expect(none.log).toEqual([]);
    expect(none.kept.get(unseenAs(THREAD))).toBe(String(AT - 60_000));
    await none.threads.end();
  });
});

describe("the question before a leave, where Discord answers it otherwise than asked", () => {
  /** Has Discord answer the question of a thread only when the test says so. */
  const held = (t: ReturnType<typeof part>): { answer(): void } => {
    let answer = (): void => undefined;
    const fetch = t.host.fetch;
    t.host.fetch = async (url, init) => {
      if (init.method === "GET") {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
      }
      return fetch(url, init);
    };
    return { answer: () => answer() };
  };

  it("is asked no sooner than Discord names where it meets a limit on requests", async () => {
    let held = true;
    const t = part({
      said: [word(THREAD, true)],
      rest: (asked) =>
        asked.method !== "GET"
          ? undefined
          : held
            ? { status: 429, json: { retry_after: 100, global: false } }
            : { status: 200, json: since(90_000) },
    });
    await t.look();
    held = false;
    // A quarter of a minute is what a call that came to nothing waits otherwise.
    await t.pass(DISCORD_WORD_WAIT_MS);
    await t.look();
    await t.pass(99_000 - DISCORD_WORD_WAIT_MS);
    await t.look();
    expect(t.asks()).toEqual([get()]);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.log).toEqual([
      "the discord wake source could not ask Discord of a thread the account let go (ratelimited)",
    ]);
    await t.pass(1000);
    await t.look();
    expect(t.asks()).toEqual([get(), get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.threads.end();
  });

  it("goes by no answer that names another thread, and asks again", async () => {
    let other = true;
    const t = part({
      said: [word(THREAD, true)],
      rest: answers(() =>
        other ? threadOf({ id: OTHER, member: { join_timestamp: stamp(90_000) } }) : since(90_000),
      ),
    });
    await t.look();
    await t.pass(DISCORD_WORD_WAIT_MS - 1);
    await t.look();
    expect(t.asks()).toEqual([get()]);
    // Nothing is left, nothing is done with, and nothing of the other thread is taken as known.
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.state.threads.has(OTHER)).toBe(false);
    expect(t.state.threads.has(THREAD)).toBe(false);
    expect(t.log).toEqual([
      "the discord wake source could not ask Discord of a thread the account let go (unreadable)",
    ]);
    other = false;
    await t.pass(1);
    await t.look();
    expect(t.asks()).toEqual([get(), get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.threads.end();
  });

  it("goes by what the source heard of the membership while the question was on its way", async () => {
    // The answer names no member of the bot's, as Discord made it before the bot was one. An
    // event says the bot a member since before the word while the question is on its way:
    // the answer ends nothing of that, and the bot leaves as the account said.
    const t = part({ said: [word(THREAD, true)], rest: answers(() => threadOf()) });
    discordStateTakes(t.state, "THREAD_UPDATE", threadOf());
    const question = held(t);
    await t.look();
    discordStateTakes(t.state, "THREAD_MEMBER_UPDATE", memberSince(90_000));
    question.answer();
    await t.settle();
    expect(t.asks()).toEqual([get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.threads.end();
    // The bot is named in a thread the source knows nothing of, after the word, and the wake's
    // join is answered while the question is on its way: the account follows the thread
    // again, the word is not done with, and the source knows the bot a member.
    const named = part({ said: [word(THREAD, true)], rest: answers(() => threadOf()) });
    const asked = held(named);
    await named.look();
    discordStateJoined(named.state, THREAD, named.now(), AT - 30_000);
    asked.answer();
    await named.settle();
    await named.look();
    expect(named.asks()).toEqual([get()]);
    expect(named.kept.has(saidAs(THREAD))).toBe(false);
    expect(named.state.threads.get(THREAD)).toMatchObject({ member: true, made: AT - 30_000 });
    await named.threads.end();
    // Asked after the bot was a member, an answer that names none ends that: nothing to leave.
    const after = part({
      said: [word(THREAD, true)],
      threads: [since(90_000)],
      rest: answers(() => threadOf()),
    });
    discordStateTakes(after.state, "THREAD_UPDATE", threadOf());
    const answer = discordChannelOf(threadOf());
    expect(
      answer !== undefined &&
        discordStateLearns(after.state, answer, discordStateAsks(after.state)),
    ).toBe(true);
    await after.look();
    expect(after.asks()).toEqual([]);
    expect(after.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await after.threads.end();
  });

  it("goes by a join of its own answered while the question was on its way, of a thread in a server the source does not know too", async () => {
    // The answer names another server than any the source knows, and no member of the bot's.
    const far = threadOf({ guild_id: "700000000000000099" });
    // The bot is named in the thread after the word, and the wake's join is answered while the
    // question is on its way: nothing of the answer is taken, the join stands behind the
    // membership, and the word is not done with.
    const t = part({ said: [word(THREAD, true)], rest: answers(() => far) });
    const question = held(t);
    await t.look();
    discordStateJoined(t.state, THREAD, t.now(), AT - 30_000);
    question.answer();
    await t.settle();
    for (let looks = 0; looks < 20; looks += 1) {
      await t.pass(15_000);
      await t.look();
    }
    expect(t.asks()).toEqual([get()]);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.state.threads.has(THREAD)).toBe(false);
    expect(t.state.joins.get(THREAD)).toMatchObject({ made: AT - 30_000 });
    expect(t.log).toEqual([]);
    await t.threads.end();
    // A join answered before the question was sent is ended by that answer: the bot is in no
    // such thread any more, there is nothing to leave, and the word is done with.
    const before = part({ said: [word(THREAD, true)], rest: answers(() => far) });
    discordStateJoined(before.state, THREAD, before.now(), AT - 90_000);
    await before.look();
    expect(before.asks()).toEqual([get()]);
    expect(before.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(before.state.joins.has(THREAD)).toBe(false);
    await before.threads.end();
  });
});

describe("a word said while the source's own join was on its way", () => {
  /** Has Discord answer a join only when the test says so. */
  const held = (t: ReturnType<typeof part>): { answer(): void } => {
    let answer = (): void => undefined;
    const fetch = t.host.fetch;
    t.host.fetch = async (url, init) => {
      if (init.method === "PUT") {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
      }
      return fetch(url, init);
    };
    return { answer: () => answer() };
  };

  it("wins over the join of a thread the source knows nothing of", async () => {
    // The thread is none Discord said yet, of a server said late say: the answer to the join
    // finds nothing to write the membership on, and Discord says it began as it answered.
    const t = part({ said: [word(THREAD, false)], rest: answers(() => since(-200)) });
    const put = held(t);
    await t.look();
    t.said.push(word(THREAD, true, AT - 1000));
    put.answer();
    await t.settle();
    expect(t.state.threads.has(THREAD)).toBe(false);
    await t.look();
    expect(t.asks()).toEqual([join(), get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 1000));
    await t.threads.end();
  });

  it("counts as followed again where a session began anew before the leave, and the word said again leaves", async () => {
    const t = part({ said: [word(THREAD, false)], threads: [threadOf()] });
    const put = held(t);
    await t.look();
    t.said.push(word(THREAD, true, AT - 1000));
    put.answer();
    await t.settle();
    // A session begins anew before the word is brought about: Discord's moment of the
    // membership is all there is, and it is after the word.
    discordStateBegins(t.state, BOT);
    discordStateTakes(t.state, "GUILD_CREATE", serverOf({ threads: [since(0)] }));
    t.threads.anew();
    await t.look();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([join()]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    // The account says the word again, after that moment: the bot leaves.
    t.said.push(word(THREAD, true, AT + 5000));
    await t.look();
    expect(t.asks()).toEqual([join(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT + 5000));
    await t.threads.end();
  });

  it("is lost to a list Discord made before the join and sent after its answer, until the account says the word again", async () => {
    // What Discord sends unasked is weighed by when it arrives: the threads of a channel the
    // bot came to see, or of a server said again, made before the bot joined and taken after
    // the join was answered, name no member of the bot's, and end what the join was made for.
    const lists: readonly (readonly [string, string, Record<string, unknown>])[] = [
      [
        "the threads of a channel",
        "THREAD_LIST_SYNC",
        { guild_id: SERVER, channel_ids: [CHANNEL], threads: [threadOf()] },
      ],
      ["the server said again", "GUILD_CREATE", serverOf({ threads: [threadOf()] })],
    ];
    for (const [what, name, list, between] of lists.flatMap((one) => [
      [...one, true] as const,
      [...one, false] as const,
    ])) {
      const how = `${what}, and ${between ? "a" : "no"} look before the event`;
      const t = part({ said: [word(THREAD, false)], threads: [threadOf()] });
      const put = held(t);
      await t.look();
      t.said.push(word(THREAD, true, AT - 1000));
      put.answer();
      await t.settle();
      expect(t.state.threads.get(THREAD), how).toMatchObject({ member: true, made: AT - 60_000 });
      discordStateTakes(t.state, name, list);
      expect(t.state.threads.get(THREAD), how).toMatchObject({ member: false });
      expect(t.state.joins.has(THREAD), how).toBe(false);
      if (between) {
        // A look between the list and the event finds no member, and the word done with.
        await t.look();
        expect(t.asks(), how).toEqual([join()]);
        expect(t.kept.get(saidAs(THREAD)), how).toBe(String(AT - 1000));
      }
      // The event of the join follows, and brings the membership back with nothing behind it:
      // where no look came between, the word is outweighed by a membership begun after it.
      discordStateTakes(t.state, "THREAD_MEMBER_UPDATE", memberSince(0));
      t.threads.heardOf(THREAD);
      await t.settle();
      for (let looks = 0; looks < 20; looks += 1) {
        await t.pass(15_000);
        await t.look();
      }
      expect(t.state.threads.get(THREAD), how).toMatchObject({
        member: true,
        joined: AT,
        made: undefined,
      });
      expect(t.asks(), how).toEqual([join()]);
      expect(t.kept.get(saidAs(THREAD)), how).toBe(String(between ? AT - 1000 : AT - 60_000));
      // The bot stays until the account says the word again.
      const again = t.now();
      t.said.push(word(THREAD, true, again));
      await t.look();
      expect(t.asks(), how).toEqual([join(), leave()]);
      expect(t.kept.get(saidAs(THREAD)), how).toBe(String(again));
      await t.threads.end();
    }
  });
});

describe("a word that waits for its thread", () => {
  it("waits across sessions, is asked when its thread is heard of, and is said in one line", async () => {
    const t = part({
      said: [word(THREAD, false)],
      rest: refuses("PUT", 404, { code: 10003, message: "Unknown Channel" }),
    });
    await t.look();
    const line =
      "the discord wake source could not join a thread as the account said (unknown_channel); it is asked again once the thread is heard of in a server the source reads, or once the account says so again";
    expect(t.log).toEqual([line]);
    // Sessions begin anew, and none of them names the thread: nothing is asked, nothing said.
    for (let session = 0; session < 5; session += 1) {
      discordStateBegins(t.state, BOT);
      discordStateTakes(t.state, "GUILD_CREATE", serverOf());
      t.threads.anew();
      await t.look();
      await t.pass(60 * 60_000);
      await t.look();
    }
    expect(t.asks()).toEqual([join()]);
    expect(t.log).toEqual([line]);
    // A session that names the thread among those that are not archived has heard of it.
    discordStateBegins(t.state, BOT);
    discordStateTakes(t.state, "GUILD_CREATE", serverOf({ threads: [threadOf()] }));
    t.threads.anew();
    await t.look();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([join(), join()]);
    expect(t.log).toEqual([line]);
    await t.threads.end();
  });

  it("is asked once Discord says the thread among those of a channel the bot came to see, with no event of the thread", async () => {
    let unknown = true;
    const t = part({
      said: [word(THREAD, false)],
      rest: (asked) =>
        unknown && asked.method === "PUT"
          ? { status: 404, json: { code: 10003, message: "Unknown Channel" } }
          : undefined,
    });
    await t.look();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([join()]);
    // The list names an archived thread, which is none to join yet, and then the thread.
    discordStateTakes(t.state, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      channel_ids: [CHANNEL],
      threads: [threadOf({ thread_metadata: { archived: true, locked: false } })],
    });
    await t.look();
    expect(t.asks()).toEqual([join()]);
    unknown = false;
    discordStateTakes(t.state, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      channel_ids: [CHANNEL],
      threads: [threadOf()],
    });
    await t.look();
    await t.look();
    expect(t.asks()).toEqual([join(), join()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.log).toHaveLength(1);
    await t.threads.end();
  });

  it("leaves an archived thread once it comes back, by what Discord answers of the membership", async () => {
    let archived = true;
    const t = part({
      said: [word(THREAD, true)],
      rest: (asked) =>
        asked.method === "GET"
          ? {
              status: 200,
              json: threadOf({
                thread_metadata: { archived, locked: false },
                member: { join_timestamp: stamp(90_000) },
              }),
            }
          : asked.method === "DELETE" && archived
            ? { status: 400, json: ARCHIVED }
            : undefined,
    });
    await t.look();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([get(), leave()]);
    const line =
      "the discord wake source could not leave a thread as the account said (thread_archived); it is asked again once the thread is heard of in a server the source reads, or once the account says so again";
    expect(t.log).toEqual([line]);
    // A session begun anew names no archived thread: the word waits on, with no call.
    discordStateBegins(t.state, BOT);
    discordStateTakes(t.state, "GUILD_CREATE", serverOf());
    t.threads.anew();
    await t.look();
    expect(t.asks()).toHaveLength(2);
    // It comes back, in an event that says nothing of the bot: Discord is asked, and the bot leaves.
    archived = false;
    discordStateTakes(t.state, "THREAD_UPDATE", threadOf());
    t.threads.heardOf(THREAD);
    await t.settle();
    expect(t.asks()).toEqual([get(), leave(), get(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(t.log).toEqual([line]);
    await t.threads.end();
  });

  it("is asked once Discord says the thread's server again while the session stands, and once an answer of Discord's names the thread", async () => {
    for (const how of ["a server said again", "an answer"] as const) {
      let unknown = true;
      const t = part({
        said: [word(THREAD, false)],
        rest: (asked) =>
          unknown && asked.method === "PUT"
            ? { status: 404, json: { code: 10003, message: "Unknown Channel" } }
            : undefined,
      });
      await t.look();
      await t.pass(60 * 60_000);
      await t.look();
      expect(t.asks(), how).toEqual([join()]);
      unknown = false;
      if (how === "an answer") {
        // What Discord answers of the thread to another question of the source's, a wake's say.
        const answer = discordChannelOf(threadOf());
        expect(
          answer !== undefined && discordStateLearns(t.state, answer, discordStateAsks(t.state)),
          how,
        ).toBe(true);
      } else {
        discordStateTakes(t.state, "GUILD_CREATE", serverOf({ threads: [threadOf()] }));
      }
      await t.look();
      await t.look();
      expect(t.asks(), how).toEqual([join(), join()]);
      expect(t.state.threads.get(THREAD)?.member, how).toBe(true);
      await t.threads.end();
    }
    // A thread the source knew as the wait began is heard of the same, said again with its
    // server: the bot may not leave it for now, and is asked to once more.
    const seen = part({
      said: [word(THREAD, true)],
      threads: [since(90_000)],
      rest: refuses("DELETE", 403, { code: 50001, message: "Missing Access" }),
    });
    await seen.look();
    await seen.pass(60 * 60_000);
    await seen.look();
    expect(seen.asks()).toEqual([leave()]);
    discordStateTakes(seen.state, "GUILD_CREATE", serverOf({ threads: [since(90_000)] }));
    await seen.look();
    await seen.look();
    expect(seen.asks()).toEqual([leave(), leave()]);
    expect(seen.log).toHaveLength(1);
    await seen.threads.end();
  });

  it("asks again of a word that waits for a thread of a server it does not read only where the account says the word again, or a runner is started again for a wait it did not keep: its line names both", async () => {
    const far = "700000000000000099";
    const added = {
      id: THREAD,
      guild_id: far,
      added_members: [{ id: THREAD, user_id: BOT, join_timestamp: stamp(0), flags: 0 }],
    };
    const unknown = refuses("PUT", 404, { code: 10003, message: "Unknown Channel" });
    const joins =
      "the discord wake source could not join a thread as the account said (unknown_channel); it is asked again once the thread is heard of in a server the source reads, or once the account says so again";
    // To follow, a thread Discord does not know yet: a wait of the run's own.
    const said = [word(THREAD, false)];
    const t = part({ said, rest: unknown });
    await t.look();
    expect(t.asks()).toEqual([join()]);
    expect(t.log).toEqual([joins]);
    // Discord says the thread, and the bot added to it, of a server the source does not read:
    // nothing is taken of either, and nothing asked however long the runner runs.
    discordStateTakes(t.state, "THREAD_CREATE", threadOf({ guild_id: far }));
    t.threads.heardOf(THREAD);
    discordStateTakes(t.state, "THREAD_MEMBERS_UPDATE", added);
    t.threads.heardOf(THREAD);
    await t.settle();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.state.threads.has(THREAD)).toBe(false);
    expect(t.asks()).toEqual([join()]);
    // The account says the word again: asked again, as the line says.
    said.push(word(THREAD, false, AT + 5000));
    await t.look();
    expect(t.asks()).toEqual([join(), join()]);
    expect(t.log).toEqual([joins, joins]);
    await t.threads.end();
    // And a runner started again asks again, of a wait that is none it kept.
    const again = part({ said, kept: t.kept, rest: unknown });
    await again.look();
    expect(again.asks()).toEqual([join()]);
    await again.threads.end();
    // To leave, a thread Discord refuses the sight of: that wait is kept, so a runner started
    // again asks nothing either, and the word said again is the one way left.
    const off = [word(THREAD, true)];
    const refused = refuses("GET", 403, { code: 50001, message: "Missing Access" });
    const unseen = part({ said: off, rest: refused });
    await unseen.look();
    discordStateTakes(unseen.state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: far,
      removed_member_ids: [BOT],
    });
    unseen.threads.heardOf(THREAD);
    await unseen.settle();
    await unseen.pass(60 * 60_000);
    await unseen.look();
    expect(unseen.asks()).toEqual([get()]);
    expect(unseen.kept.get(unseenAs(THREAD))).toBe(String(AT - 60_000));
    await unseen.threads.end();
    const next = part({ said: off, kept: unseen.kept, rest: refused });
    await next.look();
    expect(next.asks()).toEqual([]);
    off.push(word(THREAD, true, AT + 5000));
    await next.look();
    expect(next.asks()).toEqual([get()]);
    expect(next.log).toEqual([
      "the discord wake source could not ask Discord of a thread the account let go (missing_access); it is asked again once the thread is heard of in a server the source reads, or once the account says so again",
    ]);
    await next.threads.end();
  });

  it("asks the leave again of a thread let go by its own id where the account says that word again, as its line says", async () => {
    // The spelling a wake offers for a thread under no channel the source knows.
    const own = (at: number): WakeListen => ({ conversation: THREAD, off: true, at });
    let sees = false;
    const said = [own(AT - 60_000)];
    const t = part({
      said,
      threads: [since(90_000)],
      rest: (asked) =>
        asked.method === "DELETE" && !sees
          ? { status: 403, json: { code: 50001, message: "Missing Access" } }
          : undefined,
    });
    await t.look();
    const line =
      "the discord wake source could not leave a thread as the account said (missing_access); it is asked again once the thread is heard of in a server the source reads, or once the account says so again";
    expect(t.log).toEqual([line]);
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([leave()]);
    // Said again, the console's one row of that place is of this word's moment.
    sees = true;
    said.splice(0, 1, own(AT + 5000));
    await t.look();
    await t.look();
    expect(t.asks()).toEqual([leave(), leave()]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT + 5000));
    expect(t.kept.has(unseenAs(THREAD))).toBe(false);
    expect(t.log).toEqual([line]);
    await t.threads.end();
  });

  it("asks of a thread let go by its own id where the account says that word again though no session lists the thread, since one was begun anew or the runner started again", async () => {
    const own = (at: number): WakeListen => ({ conversation: THREAD, off: true, at });
    for (const restarted of [false, true]) {
      const name = restarted ? "a runner started again" : "a session begun anew";
      let sees = false;
      const said = [own(AT - 60_000)];
      const rest = (asked: AskedOfDiscord): DiscordAnswer | undefined =>
        !sees
          ? { status: 403, json: { code: 50001, message: "Missing Access" } }
          : asked.method === "GET"
            ? { status: 200, json: since(90_000) }
            : undefined;
      const first = part({ said, threads: [since(90_000)], rest });
      await first.look();
      expect(first.asks(), name).toEqual([leave()]);
      expect(first.kept.get(unseenAs(THREAD)), name).toBe(String(AT - 60_000));
      // The bot may not see the thread, so no session begun after that lists it.
      let t = first;
      if (restarted) {
        await first.threads.end();
        t = part({ said, kept: first.kept, rest });
      } else {
        discordStateBegins(t.state, BOT);
        discordStateTakes(t.state, "GUILD_CREATE", serverOf());
        t.threads.anew();
      }
      const before = t.asked.length;
      await t.look();
      await t.pass(60 * 60_000);
      await t.look();
      expect(t.asks().slice(before), name).toEqual([]);
      // Said again while Discord refuses the sight still: asked once of that word.
      said.splice(0, 1, own(AT + 5000));
      await t.look();
      await t.look();
      expect(t.asks().slice(before), name).toEqual([get()]);
      expect(t.kept.get(unseenAs(THREAD)), name).toBe(String(AT + 5000));
      // And once more as the bot sees it: a member since before the word, it leaves.
      sees = true;
      said.splice(0, 1, own(AT + 9000));
      await t.look();
      expect(t.asks().slice(before), name).toEqual([get(), get(), leave()]);
      expect(t.kept.get(saidAs(THREAD)), name).toBe(String(AT + 9000));
      expect(t.kept.has(unseenAs(THREAD)), name).toBe(false);
      await t.threads.end();
      // Brought about, and said once more where someone took the bot in again meanwhile, with
      // no session that lists the thread: what is kept of the word names the thread still.
      const later = part({ said, kept: t.kept, rest });
      await later.look();
      expect(later.asks(), name).toEqual([]);
      said.splice(0, 1, own(AT + 12_000));
      await later.look();
      expect(later.asks(), name).toEqual([get(), leave()]);
      await later.threads.end();
    }
    // What the source knows as a channel is none, whatever was kept under its id.
    const channel = part({
      said: [{ conversation: CHANNEL, off: true, at: AT }],
      kept: new Map([
        [saidAs(CHANNEL), String(AT - 60_000)],
        [unseenAs(CHANNEL), String(AT - 60_000)],
      ]),
    });
    await channel.look();
    expect(channel.asks()).toEqual([]);
    await channel.threads.end();
  });
});

describe("a join for what the account follows by itself", () => {
  it("is tried again after a wait that doubles, so many times, where a message of its own had the bot join", async () => {
    const t = part({
      threads: [threadOf()],
      rest: (asked) => (asked.method === "PUT" ? { fails: true } : undefined),
    });
    t.threads.wrote(THREAD);
    await t.settle();
    expect(t.asks()).toHaveLength(1);
    let wait = DISCORD_WORD_WAIT_MS;
    for (let tries = 2; tries <= DISCORD_WORD_TRIES; tries += 1) {
      await t.pass(wait - 1);
      await t.look();
      // Written in again meanwhile, it has its turn by the wait it stands at.
      t.threads.wrote(THREAD);
      await t.settle();
      expect(t.asks(), String(tries)).toHaveLength(tries - 1);
      await t.pass(1);
      await t.look();
      expect(t.asks(), String(tries)).toHaveLength(tries);
      wait *= 2;
    }
    for (let hour = 0; hour < 24; hour += 1) {
      await t.pass(60 * 60_000);
      await t.look();
    }
    expect(t.asks()).toHaveLength(DISCORD_WORD_TRIES);
    const line =
      "the discord wake source could not join a thread the account wrote in or was named in (failed)";
    expect(t.log).toEqual([
      line,
      `${line}, ${DISCORD_WORD_TRIES} times: it is tried no more until a session begins anew or the account writes there again, or is named there`,
    ]);
    // The account writes there again, or a session begins anew: tried again.
    t.threads.wrote(THREAD);
    await t.settle();
    expect(t.asks()).toHaveLength(DISCORD_WORD_TRIES + 1);
    t.threads.anew();
    await t.look();
    expect(t.asks()).toHaveLength(DISCORD_WORD_TRIES + 2);
    await t.threads.end();
  });

  it("is kept for the next run where Discord answered none by the end of this one, the latest hundred", async () => {
    const t = part();
    const thread = (n: number): string => String(710_000_000_000_000_000n + BigInt(n));
    for (let n = 0; n <= 100; n += 1) {
      t.state.begun.set(thread(n), { at: AT + n });
    }
    await t.threads.end();
    const kept = [...t.kept].filter(([name]) => name.startsWith("owed:"));
    expect(kept).toHaveLength(100);
    expect(kept[0]).toEqual([owedAs(thread(1)), String(AT + 1)]);
  });

  it("is over once Discord did it, and where the account let the thread go meanwhile", async () => {
    let fails = true;
    const rest = (asked: AskedOfDiscord): DiscordAnswer | undefined =>
      asked.method === "PUT" && fails ? { fails: true } : undefined;
    const t = part({ threads: [threadOf()], rest });
    t.threads.wrote(THREAD);
    await t.settle();
    fails = false;
    await t.pass(DISCORD_WORD_WAIT_MS);
    await t.look();
    expect(t.asks()).toEqual([join(), join()]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toHaveLength(2);
    await t.threads.end();

    fails = true;
    const letGo = part({ threads: [threadOf()], rest });
    letGo.threads.wrote(THREAD);
    await letGo.settle();
    letGo.said.push(word(THREAD, true, AT + 1000));
    await letGo.pass(60 * 60_000);
    await letGo.look();
    await letGo.pass(60 * 60_000);
    await letGo.look();
    expect(letGo.asks()).toEqual([join()]);
    await letGo.threads.end();
  });

  it("is tried again where the bot could not go back into a thread followed again as it left", async () => {
    let fails = true;
    let answer = (): void => undefined;
    const t = part({
      said: [word(THREAD, true)],
      threads: [since(90_000)],
      rest: (asked) => (asked.method === "PUT" && fails ? { fails: true } : undefined),
    });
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
    expect(t.log).toEqual([
      "the discord wake source could not join again a thread the account followed again as the bot left it (failed)",
    ]);
    fails = false;
    await t.pass(DISCORD_WORD_WAIT_MS);
    await t.look();
    expect(t.asks()).toEqual([leave(), join(), join()]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    expect(t.log).toHaveLength(1);
    await t.threads.end();
  });
});

describe("joins for what the account follows by itself, many and refused", () => {
  it("remembers the latest hundred that came to nothing, and tries the earliest of more no more", async () => {
    const thread = (n: number): string => String(730_000_000_000_000_000n + BigInt(n));
    const t = part({
      rest: (asked) => (asked.method === "PUT" ? { fails: true } : undefined),
    });
    for (let n = 0; n <= 100; n += 1) {
      t.threads.wrote(thread(n));
      await t.settle();
    }
    expect(t.asks()).toHaveLength(101);
    await t.pass(DISCORD_WORD_WAIT_MS);
    await t.look();
    for (let turns = 0; turns < 110; turns += 1) {
      await t.settle();
    }
    const again = t.asks().slice(101);
    expect(again).toHaveLength(100);
    expect(again).not.toContain(join(thread(0)));
    expect(again).toContain(join(thread(1)));
    expect(again).toContain(join(thread(100)));
    await t.threads.end();
  });

  it("tries a join Discord refused for good afresh where the account writes there again, a try a message and one line", async () => {
    let refused = true;
    const t = part({
      threads: [threadOf()],
      rest: (asked) =>
        refused && asked.method === "PUT"
          ? { status: 403, json: { code: 50001, message: "Missing Access" } }
          : undefined,
    });
    t.threads.wrote(THREAD);
    await t.settle();
    // No look tries it again, however long: nothing waiting mends it.
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([join()]);
    // The account writes there again: one try for that message, and the line is not said twice.
    t.threads.wrote(THREAD);
    await t.settle();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([join(), join()]);
    expect(t.log).toEqual([
      "the discord wake source could not join a thread the account wrote in or was named in (missing_access)",
    ]);
    refused = false;
    t.threads.wrote(THREAD);
    await t.settle();
    expect(t.asks()).toEqual([join(), join(), join()]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    await t.threads.end();
  });

  it("tries the join back Discord refused for good where the account writes there again, a try a message", async () => {
    let refused = true;
    let answer = (): void => undefined;
    const t = part({
      said: [word(THREAD, true)],
      threads: [since(90_000)],
      rest: (asked) =>
        refused && asked.method === "PUT"
          ? { status: 403, json: { code: 50001, message: "Missing Access" } }
          : undefined,
    });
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
    // The account writes in the thread while the bot is leaving it: the bot goes back, and
    // Discord refuses that for good.
    keepDiscord(t.kept, followedAs(THREAD), idAt(-1000));
    answer();
    await t.settle();
    const back =
      "the discord wake source could not join again a thread the account followed again as the bot left it (missing_access)";
    expect(t.asks()).toEqual([leave(), join()]);
    expect(t.log).toEqual([back]);
    // No look tries it again, however long.
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([leave(), join()]);
    // A message of the account's own does, once, as the join for a message it is by then.
    const own =
      "the discord wake source could not join a thread the account wrote in or was named in (missing_access)";
    t.threads.wrote(THREAD);
    await t.settle();
    await t.pass(60 * 60_000);
    await t.look();
    expect(t.asks()).toEqual([leave(), join(), join()]);
    expect(t.log).toEqual([back, own]);
    t.threads.wrote(THREAD);
    await t.settle();
    expect(t.asks()).toEqual([leave(), join(), join(), join()]);
    expect(t.log).toEqual([back, own]);
    refused = false;
    t.threads.wrote(THREAD);
    await t.settle();
    expect(t.asks()).toEqual([leave(), join(), join(), join(), join()]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    await t.threads.end();
  });
});

describe("a thread a message has the account follow, which the bot did not join with a wake", () => {
  it("is joined once the thread was read or a wake of it raised, not while it is archived, and not where nothing has the account follow it", async () => {
    const t = part({ threads: [threadOf()] });
    t.threads.follows(THREAD);
    await t.pass(0);
    expect(t.asks()).toEqual([]);
    t.state.begun.set(THREAD, { at: AT - 5000 });
    const known = t.state.threads.get(THREAD);
    if (known !== undefined) {
      known.archived = true;
    }
    t.threads.follows(THREAD);
    await t.pass(0);
    expect(t.asks()).toEqual([]);
    if (known !== undefined) {
      known.archived = false;
    }
    t.threads.follows(THREAD);
    t.threads.follows(THREAD);
    await t.pass(0);
    expect(t.asks()).toEqual([join()]);
    expect(t.state.threads.get(THREAD)?.member).toBe(true);
    t.threads.follows(THREAD);
    await t.pass(0);
    expect(t.asks()).toHaveLength(1);
    await t.threads.end();
  });

  it("is followed no more where Discord refuses the join for good", async () => {
    const t = part({
      threads: [threadOf()],
      rest: () => ({ status: 403, json: { code: 50001, message: "Missing Access" } }),
    });
    t.state.begun.set(THREAD, { at: AT - 5000 });
    t.threads.follows(THREAD);
    await t.pass(0);
    expect(t.asks()).toEqual([join()]);
    expect(t.state.begun.size).toBe(0);
    await t.threads.end();
  });
});

describe("what is kept of a word brought about", () => {
  it("stays whatever else the day keeps, so that a thread the source knows nothing of is asked of no more", async () => {
    const kept = new Map([[saidAs(THREAD), String(AT - 60_000)]]);
    const t = part({ said: [word(THREAD, true)], kept });
    for (let n = 0; n < MAX_KEPT + 10; n += 1) {
      keepDiscord(t.kept, `carried:${idAt(0, n)}`, "said");
    }
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.look();
    expect(t.asks()).toEqual([]);
    await t.threads.end();
  });

  it("is let go with the word, and not while no word is read at all", async () => {
    const t = part({ said: [word(THREAD, false), word(OTHER, false)] });
    await t.look();
    expect(t.kept.has(saidAs(THREAD))).toBe(true);
    expect(t.kept.has(saidAs(OTHER))).toBe(true);
    // No word at all is also what the words are before the console answered them.
    const all = t.said.splice(0);
    await t.look();
    expect(t.kept.has(saidAs(THREAD))).toBe(true);
    // The account says nothing of one of them any more.
    t.said.push(...all.slice(1));
    await t.look();
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.kept.has(saidAs(OTHER))).toBe(true);
    await t.threads.end();
  });

  it("stays for a thread named by its own id while the source does not know the thread", async () => {
    // Named by its own id, a thread the source does not know reads as a channel: nothing is
    // asked of it, and what was kept of the word stays for as long as the word names the id.
    const own: WakeListen = { conversation: THREAD, off: true, at: AT - 60_000 };
    const kept = new Map([[saidAs(THREAD), String(AT - 60_000)]]);
    const t = part({ said: [own, word(OTHER, false)], kept });
    await t.look();
    await t.look();
    expect(t.asks()).toEqual([join(OTHER)]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    // Once the source knows the thread, the word is one brought about already.
    discordStateTakes(t.state, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      channel_ids: [CHANNEL],
      threads: [threadOf()],
      members: [memberSince(90_000)],
    });
    await t.look();
    expect(t.asks()).toEqual([join(OTHER)]);
    // The word gone, so is what was kept of it.
    t.said.splice(0, 1);
    await t.look();
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    await t.threads.end();
  });

  it("is kept for so many words and no more, the latest", async () => {
    const said: WakeListen[] = Array.from({ length: DISCORD_SAID_MOST + 10 }, (_, n) =>
      word(String(720_000_000_000_000_000n + BigInt(n)), false, AT - 60_000 + n),
    );
    const kept = new Map<string, string>();
    for (const one of said) {
      keepSaid(kept, one.thread ?? "", String(one.at));
    }
    const names = [...kept.keys()];
    expect(names).toHaveLength(DISCORD_SAID_MOST);
    expect(names[0]).toBe(saidAs(String(720_000_000_000_000_010n)));
  });

  it("keeps a word that waits for the sight of its thread the same: so many, apart from the latest names, held to its shape", () => {
    const thread = (n: number): string => String(720_000_000_000_000_000n + BigInt(n));
    const kept = new Map<string, string>();
    for (let n = 0; n < DISCORD_SAID_MOST + 10; n += 1) {
      keepUnseen(kept, thread(n), String(AT + n));
    }
    expect([...kept.keys()]).toHaveLength(DISCORD_SAID_MOST);
    expect([...kept.keys()][0]).toBe(unseenAs(thread(10)));
    // A busy day's names let none of them go, or a start would ask Discord again.
    for (let n = 0; n < MAX_KEPT + 10; n += 1) {
      keepDiscord(kept, `carried:${idAt(0, n)}`, "said");
    }
    expect(kept.get(unseenAs(thread(10)))).toBe(String(AT + 10));
    // Read back from the desk's file, what is no moment under an id is nothing kept.
    kept.set(unseenAs(THREAD), "soon");
    kept.set("unseen:general", String(AT));
    discordKeptFits(kept);
    expect(kept.has(unseenAs(THREAD))).toBe(false);
    expect(kept.has("unseen:general")).toBe(false);
    expect(kept.get(unseenAs(thread(10)))).toBe(String(AT + 10));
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
