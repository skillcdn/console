import { describe, expect, it } from "vitest";
import { broughtAs, carriedAs, directAs, followedAs, saidAs } from "./discord-kept.js";
import { behindAs, GAP_AGAIN_MS, KEPT_BEHIND, KEPT_LISTENED } from "./messenger-gap.js";
import {
  type AskedOfDiscord,
  BOT,
  CHANNEL,
  DIRECT,
  type DiscordAnswer,
  SERVER,
  THREAD,
} from "./testing/discord.js";
import {
  AT,
  idAt,
  OTHER_CHANNEL,
  ROLE,
  serverOf,
  threadOf,
  typed,
} from "./testing/discord-frames.js";
import { begin, place, stand, standing } from "./testing/discord-source.js";
import type { WakeListen } from "./types.js";

// One place read back alone (ADR-0325): a thread the account followed before the source knew so,
// and the place of a message whose wake the console did not take. The source listened all along,
// so nothing of any other place is anybody's reason to read, to raise or to count.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const OTHER_THREAD = "800000000000000077";

type Source = Awaited<ReturnType<typeof standing>>;

const NAMES = { mentions: [{ id: BOT }], content: `<@${BOT}> can you look?` };
const JOIN = `PUT /channels/${THREAD}/thread-members/@me`;

/** A message of a place, written so long before the tests' moment. */
const wrote = (channel: string, before: number, over: Record<string, unknown> = {}) =>
  typed({
    id: idAt(before),
    channel_id: channel,
    ...(channel === DIRECT ? { guild_id: undefined, channel_type: 1 } : {}),
    ...(channel === THREAD || channel === OTHER_THREAD ? { channel_type: 11 } : {}),
    ...over,
  });
/** The same, written now. */
const now = (
  t: Pick<Source, "now">,
  channel: string,
  over: Record<string, unknown> = {},
): Record<string, unknown> => wrote(channel, AT - t.now(), over);

/** What Discord answers a read of each place with: the messages of its page, the newest first. */
const pagesOf =
  (pages: Readonly<Record<string, readonly Record<string, unknown>[]>>) =>
  (asked: AskedOfDiscord): DiscordAnswer | undefined => {
    const page = pages[asked.path.split("/")[2] ?? ""];
    return asked.method !== "GET" || !asked.path.endsWith("/messages") || page === undefined
      ? undefined
      : {
          json: [...page]
            .sort((one, other) => (BigInt(String(one.id)) < BigInt(String(other.id)) ? 1 : -1))
            .map((one) => ({ ...one, guild_id: undefined, channel_type: undefined })),
        };
  };

/**
 * What woke the agent two days ago, a message to it alone and a call of its role in a channel, by
 * when so much was kept since that the source holds no name of either; and that it listened until
 * a second ago.
 */
const LONG_AGO = {
  [DIRECT]: [wrote(DIRECT, 47 * HOUR, { content: "Of two days ago." })],
  [OTHER_CHANNEL]: [
    wrote(OTHER_CHANNEL, 48 * HOUR, { mention_roles: [ROLE], content: "A call of two days ago." }),
  ],
};
const listened = (over: readonly (readonly [string, string])[] = []): Map<string, string> =>
  new Map([
    [KEPT_LISTENED, String(AT - SECOND)],
    [directAs(DIRECT), idAt(47 * HOUR)],
    // A thread archived since, which no session names.
    [followedAs("700000000000000099"), idAt(47 * HOUR)],
    ...over,
  ]);
/** The server, with what was last written in its channels. */
const server = (threads: readonly Record<string, unknown>[] = []) =>
  serverOf({
    channels: [
      { id: CHANNEL, type: 0, last_message_id: idAt(3 * HOUR) },
      { id: OTHER_CHANNEL, type: 0, last_message_id: idAt(48 * HOUR) },
    ],
    threads,
  });
const added = (t: Pick<Source, "now">) => ({
  id: THREAD,
  guild_id: SERVER,
  added_members: [{ id: THREAD, user_id: BOT, join_timestamp: new Date(t.now()).toISOString() }],
});

/** The words of the message each wake raised so far was raised for. */
const words = (t: Source): string[] =>
  t.raised.map((_, n) => t.lines(n).find((line) => line.startsWith("> ")) ?? "");
/** What was asked of Discord but where to connect, and but the joins. */
const reads = (t: Source): string[] =>
  t.asks().filter((one) => one.startsWith("GET /channels/") || one.startsWith("GET /guilds/"));
const readLines = (t: Source): string[] =>
  t.log.filter((line) => line.includes("the discord wake source read"));
const over = async (t: Source): Promise<void> => {
  t.stop.abort();
  await t.ended;
};

describe("a place read back alone", () => {
  /** A private thread the bot is no member of, followed by the account's word of three days ago, in which two messages stand since. */
  const apart = async (
    more: {
      readonly rest?: (asked: AskedOfDiscord) => DiscordAnswer | undefined;
      readonly listens?: readonly WakeListen[];
      readonly kept?: Map<string, string>;
      readonly every?: number;
      readonly pages?: Readonly<Record<string, readonly Record<string, unknown>[]>>;
      /** Discord says the thread itself first. */
      readonly named?: true;
    } = {},
  ) => {
    const said: WakeListen[] = [place(CHANNEL, THREAD, false, AT - 3 * DAY)];
    let archived = true;
    const pages = {
      ...LONG_AGO,
      [THREAD]: [
        wrote(THREAD, 4 * DAY, { content: "From before the word." }),
        wrote(THREAD, 2 * DAY, { content: "After the word." }),
        wrote(THREAD, DAY, { content: "And a day later." }),
      ],
      ...more.pages,
    };
    const t = await standing(
      {
        beats: true,
        kept: more.kept ?? listened(),
        listens: () => [...said, ...(more.listens ?? [])],
        ...(more.every === undefined ? {} : { every: more.every }),
        rest: (asked) =>
          more.rest?.(asked) ??
          (asked.method === "PUT" && archived
            ? { status: 400, json: { code: 50083 } }
            : asked.method === "GET" && asked.path === `/channels/${THREAD}`
              ? {
                  json: threadOf({
                    type: 12,
                    last_message_id: pages[THREAD].at(-1)?.id,
                    member: { join_timestamp: new Date(AT).toISOString() },
                  }),
                }
              : pagesOf(pages)(asked)),
      },
      server(),
    );
    await t.pass(20 * SECOND);
    expect(reads(t)).toEqual([]);
    archived = false;
    // Somebody adds the bot to it, which is the first the source hears of the thread.
    if (more.named) {
      await t.event("THREAD_CREATE", threadOf({ type: 12, last_message_id: pages[THREAD][2]?.id }));
    }
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    return { ...t, said };
  };

  it("asks Discord of that thread and of nothing else, raises nothing that woke before, and says what it read", async () => {
    const t = await apart();
    await t.pass(MINUTE);
    // Its messages, the thread, and what the one wake there reads of what was said before it.
    expect(reads(t)).toEqual([
      `GET /channels/${THREAD}/messages`,
      `GET /channels/${THREAD}`,
      `GET /channels/${THREAD}/messages`,
    ]);
    expect(words(t)).toEqual(["> And a day later."]);
    expect(t.lines()[1]).toBe("# Written 1 day ago: it reaches you late");
    // The other of the two was said to the agent as well, and the one from before the word was not.
    expect(t.lines().filter((line) => line.includes("said to you too"))).toHaveLength(2);
    expect(readLines(t)).toEqual([
      "the discord wake source read the places where the agent may have missed a message (a thread followed before the source knew so, or a wake the console did not take): 0 direct conversations, 0 channels and 1 thread, 1 wake raised",
    ]);
    // The word said once more, and an hour: nothing is left to read back.
    t.said.splice(0, 1, place(CHANNEL, THREAD, false, t.now()));
    await t.pass(HOUR);
    expect(reads(t)).toHaveLength(3);
    expect(t.raised).toHaveLength(1);
    expect([...t.kept.keys()].filter((name) => name.startsWith(KEPT_BEHIND))).toEqual([]);
    await over(t);
  });

  it("reads a private thread Discord names as the bot is added to it, and none the bot was in all along", async () => {
    const t = await apart({ named: true });
    await t.pass(MINUTE);
    expect(words(t)).toEqual(["> And a day later."]);
    expect(new Set(reads(t))).toEqual(new Set([`GET /channels/${THREAD}/messages`]));
    await over(t);
    const said: WakeListen[] = [];
    const joined = { join_timestamp: new Date(AT - DAY).toISOString() };
    const within = await standing(
      { beats: true, kept: listened(), listens: () => said },
      server([threadOf({ type: 12, last_message_id: idAt(HOUR), member: joined })]),
    );
    said.push(place(CHANNEL, THREAD, true, within.now()));
    said.splice(0, 1, place(CHANNEL, THREAD, false, within.now() + SECOND));
    await within.pass(MINUTE);
    expect(reads(within)).toEqual([]);
    await over(within);
  });

  it("is read for what stands between a word to let it go and one to follow it again, while Discord takes no leave", async () => {
    const said: WakeListen[] = [];
    const page: Record<string, unknown>[] = [];
    const joined = { join_timestamp: new Date(AT - DAY).toISOString() };
    const t = await standing(
      {
        beats: true,
        kept: listened(),
        listens: () => said,
        rest: (asked) =>
          asked.method === "DELETE"
            ? { status: 503, json: {} }
            : pagesOf({ ...LONG_AGO, [THREAD]: page })(asked),
      },
      server([threadOf({ member: joined })]),
    );
    said.push(place(CHANNEL, THREAD, true, t.now()));
    await t.pass(20 * SECOND);
    const again = place(CHANNEL, THREAD, false, t.now());
    await t.pass(SECOND);
    page.push(now(t, THREAD, { content: "Back with you?" }));
    await t.event("MESSAGE_CREATE", page[0]);
    await t.pass(20 * SECOND);
    expect(t.raised).toEqual([]);
    said.splice(0, 1, again);
    await t.pass(MINUTE);
    expect(words(t)).toEqual(["> Back with you?"]);
    expect(new Set(reads(t))).toEqual(new Set([`GET /channels/${THREAD}/messages`]));
    await over(t);
  });

  /** A run that begins with places to read back alone, kept by one before it. */
  const left = async (
    behind: Readonly<Record<string, number>>,
    more: Parameters<typeof begin>[0],
    servers: Record<string, unknown> = server(),
  ) => {
    const t = begin({
      beats: true,
      ...more,
      kept: listened([
        ...Object.entries(behind).map(
          ([id, before]) => [behindAs(id), String(AT - before)] as const,
        ),
        ...(more?.kept ?? []),
      ]),
    });
    await stand(t, servers);
    await t.pass(MINUTE);
    return t;
  };

  it("reads each place from its own beginning on, beside another place and beside a gap", async () => {
    const pages = {
      ...LONG_AGO,
      [CHANNEL]: [wrote(CHANNEL, 2 * HOUR, NAMES)],
      [THREAD]: [wrote(THREAD, 2 * DAY, { ...NAMES, content: `<@${BOT}> of two days ago` })],
    };
    const archived = threadOf({
      last_message_id: idAt(2 * DAY),
      thread_metadata: { archived: true },
    });
    const rest = (asked: AskedOfDiscord): DiscordAnswer | undefined =>
      asked.path === `/channels/${THREAD}` ? { json: archived } : pagesOf(pages)(asked);
    // Two places of an earlier run: the mention in the channel is from before that one's.
    const two = await left({ [THREAD]: 3 * DAY, [CHANNEL]: 5 * MINUTE }, { rest });
    expect(words(two)).toEqual([`> <@${BOT}> of two days ago`]);
    expect(new Set(two.asks().filter((one) => one.startsWith("GET /channels/")))).toEqual(
      new Set([
        `GET /channels/${THREAD}`,
        `GET /channels/${THREAD}/messages`,
        `GET /channels/${CHANNEL}/messages`,
      ]),
    );
    await over(two);
    // And beside twenty minutes in which nothing listened.
    const gap = await left(
      { [THREAD]: 3 * DAY },
      { rest, kept: new Map([[KEPT_LISTENED, String(AT - 20 * MINUTE)]]) },
    );
    expect(words(gap)).toEqual([`> <@${BOT}> of two days ago`]);
    expect(gap.lines()[1]).toBe("# Written 2 days ago: it reaches you late");
    await over(gap);
  });

  it("asks of a place no name is kept of, and waits for no server Discord did not say", async () => {
    // A call of a role in a thread the source knows nothing of, which the console did not take.
    const call = wrote(THREAD, HOUR, { mention_roles: [ROLE], content: "Who is on this?" });
    const t = begin({
      beats: true,
      kept: listened([[behindAs(THREAD), String(AT - HOUR)]]),
      rest: (asked) =>
        asked.path === `/channels/${THREAD}`
          ? { json: threadOf({ last_message_id: call.id }) }
          : pagesOf({ ...LONG_AGO, [THREAD]: [call] })(asked),
    });
    await stand(t, server(), [SERVER, "800000000000000055"]);
    await t.pass(MINUTE);
    expect(words(t)).toEqual(["> Who is on this?"]);
    expect(readLines(t)).toEqual([expect.stringMatching(/1 thread, 1 wake raised$/)]);
    await over(t);
  });

  it("takes for the account's in the next run only what the run before was to read back for its following", async () => {
    // Followed by a word of three days ago and taken out by somebody since: two hours ago a call
    // of its role woke the agent there, which the console did not take, and an hour ago the bot
    // was added again. What was written between the two is nobody's.
    const page = [
      wrote(THREAD, 2 * HOUR, { mention_roles: [ROLE], content: "Who is on this?" }),
      wrote(THREAD, 90 * MINUTE, { content: "Never mind, found it." }),
    ];
    const joined = { join_timestamp: new Date(AT - HOUR).toISOString() };
    const world = {
      listens: () => [place(CHANNEL, THREAD, false, AT - 3 * DAY)],
      rest: pagesOf({ ...LONG_AGO, [THREAD]: page }),
    };
    const thread = threadOf({ last_message_id: page[1]?.id, member: joined });
    const again = await left(
      { [THREAD]: 2 * HOUR },
      { ...world, kept: new Map([[saidAs(THREAD), String(AT - 3 * DAY)]]) },
      server([thread]),
    );
    expect(words(again)).toEqual(["> Who is on this?"]);
    await over(again);
    // Followed by the message from which it is read back, before the bot joined: one of its own, or
    // one that named it and woke the agent then.
    for (const [first, woke] of [
      [{ author: { id: BOT, bot: true } }, []],
      [NAMES, [[carriedAs(idAt(2 * HOUR)), "woke"]]],
    ] as const) {
      const by = await left(
        { [THREAD]: 2 * HOUR },
        {
          rest: pagesOf({
            ...LONG_AGO,
            [THREAD]: [wrote(THREAD, 2 * HOUR, first), page[1] ?? {}],
          }),
          kept: new Map([[followedAs(THREAD), idAt(2 * HOUR)], ...woke]),
        },
        server([thread]),
      );
      expect(words(by)).toEqual(["> Never mind, found it."]);
      await over(by);
    }
    // Named there in a wake the console did not take, after somebody had taken the bot out: a
    // message of its own half a minute before had it follow the thread until then alone.
    const named = await left(
      { [THREAD]: HOUR },
      {
        rest: pagesOf({
          ...LONG_AGO,
          [THREAD]: [
            wrote(THREAD, HOUR + 30 * SECOND, { author: { id: BOT, bot: true } }),
            wrote(THREAD, HOUR + 15 * SECOND, { content: "Between the two." }),
            wrote(THREAD, HOUR, NAMES),
          ],
        }),
        kept: new Map([[followedAs(THREAD), idAt(HOUR)]]),
      },
      server([threadOf({ last_message_id: idAt(HOUR) })]),
    );
    expect(words(named)).toEqual([`> <@${BOT}> can you look?`]);
    expect(named.lines()).toContain("> Between the two.");
    expect(named.lines().join("\n")).not.toContain("said to you");
    await over(named);
    // And the bot taken out of it while no runner ran: nothing there is the account's any more.
    const out = await left(
      { [THREAD]: 3 * DAY },
      { ...world, kept: new Map([[saidAs(THREAD), String(AT - 3 * DAY)]]) },
      server([threadOf({ last_message_id: page[1]?.id })]),
    );
    expect(words(out)).toEqual(["> Who is on this?"]);
    expect(out.lines().join("\n")).not.toContain("Never mind");
    await over(out);
  });

  it("leaves a gathering, and what a wake counts as said to the agent, as they are with no read", async () => {
    const t = await apart({
      every: 15 * MINUTE,
      // The channel is followed for an hour, and what was written there before that is nobody's.
      listens: [place(CHANNEL, undefined, false, AT - HOUR)],
      kept: listened([["gathered", String(AT - 5 * MINUTE)]]),
      pages: {
        [CHANNEL]: [
          ...[50, 40, 30, 3].map((hours) =>
            wrote(CHANNEL, hours * HOUR, { content: `Of ${hours} hours ago.` }),
          ),
          wrote(CHANNEL, -25 * SECOND, { content: "News of today." }),
        ],
      },
      // The thread is not read yet for as long as this goes on.
      rest: (asked) =>
        asked.path === `/channels/${THREAD}/messages` ? { status: 503, json: {} } : undefined,
    });
    await t.pass(10 * SECOND);
    await t.event("MESSAGE_CREATE", wrote(CHANNEL, -25 * SECOND, { content: "News of today." }));
    await t.event("MESSAGE_CREATE", now(t, OTHER_CHANNEL, NAMES));
    expect(words(t)).toEqual([`> <@${BOT}> can you look?`]);
    expect(t.lines()).toContain("> A call of two days ago.");
    expect(t.lines().filter((line) => line.includes("said to you"))).toEqual([]);
    expect(t.kept.get(`${KEPT_BEHIND}:${THREAD}`)).toBe(String(AT - 3 * DAY));
    await t.pass(12 * MINUTE);
    const gathered = t.raised.findIndex((one) => one.key.includes("gathered"));
    expect(t.lines(gathered).filter((line) => line.includes("In the channel"))).toEqual([
      expect.stringContaining(`In the channel ${CHANNEL}, 1 message.`),
    ]);
    await over(t);
  });

  it("goes on in the next run where this one ended in the middle, with that thread alone and nothing of it lost", async () => {
    // The bot joins the thread at once, by which the word is brought about, and the read of what
    // stands there since the word is on its way as the runner stops.
    const kept = listened();
    let silent = true;
    const page = [
      wrote(THREAD, 4 * DAY, { content: "From before the word." }),
      wrote(THREAD, 2 * DAY, { content: "After the word." }),
    ];
    const joined = { join_timestamp: new Date(AT).toISOString() };
    const private_ = threadOf({ type: 12, last_message_id: page[1]?.id, member: joined });
    const world = {
      beats: true,
      kept,
      listens: () => [place(CHANNEL, THREAD, false, AT - 3 * DAY)],
      rest: (asked: AskedOfDiscord): DiscordAnswer | undefined =>
        asked.path === `/channels/${THREAD}/messages` && silent
          ? { silent: true }
          : asked.method === "GET" && asked.path === `/channels/${THREAD}`
            ? { json: private_ }
            : pagesOf({ ...LONG_AGO, [THREAD]: page })(asked),
    };
    const first = await standing(world, server());
    await first.pass(3 * SECOND);
    await over(first);
    expect(first.asks()).toContain(JOIN);
    expect(first.raised).toEqual([]);
    expect(kept.get(saidAs(THREAD))).toBe(String(AT - 3 * DAY));
    expect(kept.has(KEPT_BEHIND)).toBe(false);
    silent = false;
    const next = begin({ ...world, now: AT + 6 * SECOND });
    await stand(next, server([private_]));
    await next.pass(MINUTE);
    expect(new Set(reads(next))).toEqual(new Set([`GET /channels/${THREAD}/messages`]));
    expect(words(next)).toEqual(["> After the word."]);
    expect(next.lines().join("\n")).not.toContain("said to you");
    await over(next);
  });

  it("is one the next run reads for what this one heard before it knew the word, and that alone", async () => {
    const kept = listened();
    const page: Record<string, unknown>[] = [];
    const said: WakeListen[] = [];
    let ends = true;
    const world = {
      beats: true,
      kept,
      listens: () => said,
      // The runner is stopped before Discord answers the join it asks for as it ends.
      rest: (asked: AskedOfDiscord): DiscordAnswer | undefined =>
        asked.method === "PUT" && ends
          ? { silent: true }
          : pagesOf({ ...LONG_AGO, [THREAD]: page })(asked),
    };
    const first = await standing(world, server([threadOf()]));
    said.push(place(CHANNEL, THREAD, false, first.now()));
    await first.pass(SECOND);
    page.push(now(first, THREAD, { content: "Heard as nobody's." }));
    await first.event("MESSAGE_CREATE", page[0]);
    await first.pass(6 * SECOND);
    await over(first);
    expect(first.raised).toEqual([]);
    ends = false;
    const next = begin({ ...world, now: first.now() + 3 * SECOND });
    await stand(next, server([threadOf({ last_message_id: page[0]?.id })]));
    await next.pass(MINUTE);
    expect(words(next)).toEqual(["> Heard as nobody's."]);
    expect(next.asks()).toContain(JOIN);
    expect(new Set(reads(next))).toEqual(new Set([`GET /channels/${THREAD}/messages`]));
    // The word stands in every run after it, and nothing is read back for it again.
    await over(next);
    const last = begin({ ...world, now: next.now() + 3 * SECOND });
    await stand(last, server([threadOf({ last_message_id: page[0]?.id })]));
    await last.pass(MINUTE);
    expect(reads(last)).toEqual([]);
    await over(last);
  });

  it.each(["the thread", "the message"])(
    "is none for a message that brings an archived thread back and wakes by its own event, where Discord says %s first",
    async (first) => {
      const page = [wrote(THREAD, 4 * DAY), wrote(THREAD, 0, { content: "Is it still so?" })];
      let archived = true;
      const t = await standing(
        {
          beats: true,
          kept: listened(),
          listens: () => [place(CHANNEL, THREAD, false, AT - 3 * DAY)],
          rest: (asked) =>
            asked.method === "PUT" && archived
              ? { status: 400, json: { code: 50083 } }
              : pagesOf({ ...LONG_AGO, [THREAD]: page })(asked),
        },
        server([threadOf({ thread_metadata: { archived } })]),
      );
      await t.pass(20 * SECOND);
      archived = false;
      const message = now(t, THREAD, { content: "Is it still so?" });
      page.splice(1, 1, message);
      const back = threadOf({ last_message_id: message.id });
      const events = [
        ["THREAD_UPDATE", back],
        ["MESSAGE_CREATE", message],
      ] as const;
      for (const [name, data] of first === "the thread" ? events : events.toReversed()) {
        await t.event(name, data);
      }
      await t.pass(MINUTE);
      expect(words(t)).toEqual(["> Is it still so?"]);
      expect(t.asks().filter((one) => one === JOIN)).toHaveLength(2);
      // What the wake itself reads of what was said before it, and no more.
      expect(reads(t)).toEqual([`GET /channels/${THREAD}/messages`]);
      expect(readLines(t)).toEqual([]);
      await over(t);
    },
  );

  it("is none in the next run for a word said as the one before ended, where nothing was written there since", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      listens: () => [place(CHANNEL, THREAD, false, AT - 10 * SECOND)],
      rest: pagesOf({ ...LONG_AGO, [THREAD]: [wrote(THREAD, MINUTE)] }),
    });
    await stand(t, server([threadOf({ last_message_id: idAt(MINUTE) })]));
    await t.pass(MINUTE);
    expect(t.asks()).toContain(JOIN);
    expect(reads(t)).toEqual([]);
    await over(t);
  });

  it("is none for a message that woke by its own event before the word was heard, whatever Discord says of the thread since", async () => {
    const said: WakeListen[] = [];
    const page: Record<string, unknown>[] = [];
    let joins = false;
    const t = await standing(
      {
        beats: true,
        kept: listened(),
        listens: () => said,
        rest: (asked) =>
          asked.method === "PUT" && !joins
            ? { status: 503, json: {} }
            : pagesOf({ ...LONG_AGO, [THREAD]: page })(asked),
      },
      server([threadOf()]),
    );
    const word = place(CHANNEL, THREAD, false, t.now());
    await t.pass(SECOND);
    page.push(now(t, THREAD, NAMES));
    await t.event("MESSAGE_CREATE", page[0]);
    await t.event("THREAD_UPDATE", threadOf({ last_message_id: page[0]?.id }));
    await t.pass(SECOND);
    said.push(word);
    joins = true;
    await t.pass(5 * MINUTE);
    expect(words(t)).toEqual([`> <@${BOT}> can you look?`]);
    expect(t.asks().filter((one) => one === JOIN).length).toBeGreaterThan(1);
    // What the wake reads of what was said before it.
    expect(reads(t)).toEqual([`GET /channels/${THREAD}/messages`]);
    await over(t);
  });

  it("costs two reads of the thread in the ordinary case, a word heard late with a message before it was, whatever else the source knows", async () => {
    const directs = Array.from({ length: 40 }, (_, n) =>
      String(730_000_000_000_000_000n + BigInt(n)),
    );
    const said: WakeListen[] = [];
    const page: Record<string, unknown>[] = [];
    const t = await standing(
      {
        beats: true,
        kept: listened(directs.map((id) => [directAs(id), idAt(HOUR)] as const)),
        listens: () => said,
        rest: (asked) => pagesOf({ ...LONG_AGO, [THREAD]: page })(asked),
      },
      server([threadOf()]),
    );
    const word = t.now();
    await t.pass(10 * SECOND);
    page.push(now(t, THREAD, { content: "What do you make of it?" }));
    await t.event("MESSAGE_CREATE", page[0]);
    await t.pass(15 * SECOND);
    said.push(place(CHANNEL, THREAD, false, word));
    await t.pass(5 * MINUTE);
    expect(words(t)).toEqual(["> What do you make of it?"]);
    expect(t.asks()).toEqual([
      "GET /gateway/bot",
      JOIN,
      `GET /channels/${THREAD}/messages`,
      // What the wake reads of what was said before it.
      `GET /channels/${THREAD}/messages`,
    ]);
    await over(t);
  });

  it("reads each of two threads as the word for it is known, and puts neither off for the other", async () => {
    const said: WakeListen[] = [];
    const pages: Record<string, Record<string, unknown>[]> = { [THREAD]: [], [OTHER_THREAD]: [] };
    const t = await standing(
      {
        beats: true,
        kept: listened(),
        listens: () => said,
        rest: (asked) => pagesOf({ ...LONG_AGO, ...pages })(asked),
      },
      server([threadOf(), threadOf({ id: OTHER_THREAD })]),
    );
    for (const id of [THREAD, OTHER_THREAD]) {
      said.push(place(CHANNEL, id, false, t.now()));
      await t.pass(SECOND);
      const message = now(t, id, { content: `Said in ${id}.` });
      pages[id]?.push(message);
      await t.event("MESSAGE_CREATE", message);
    }
    await t.pass(MINUTE);
    expect(words(t)).toEqual([`> Said in ${THREAD}.`, `> Said in ${OTHER_THREAD}.`]);
    expect(new Set(reads(t))).toEqual(
      new Set([`GET /channels/${THREAD}/messages`, `GET /channels/${OTHER_THREAD}/messages`]),
    );
    await over(t);
  });

  it("is the place of a wake the console did not take, whichever kind it is of, read from its message on", async () => {
    for (const where of [DIRECT, CHANNEL, THREAD]) {
      let takes = false;
      const pages: Record<string, Record<string, unknown>[]> = { [where]: [] };
      const t = await standing(
        {
          beats: true,
          kept: listened(),
          takes: () => takes,
          rest: (asked) => pagesOf({ ...LONG_AGO, ...pages })(asked),
        },
        server([threadOf()]),
      );
      const message = now(t, where, NAMES);
      pages[where] = [wrote(where, 2 * DAY, { content: "Of two days ago." }), message];
      await t.event("MESSAGE_CREATE", message);
      // Raised again by the read that begins at once, and not taken either: the next read of
      // the place waits.
      expect(t.raised).toHaveLength(2);
      expect(t.kept.get(`${KEPT_BEHIND}:${where}`)).toBe(String(AT));
      takes = true;
      await t.pass(2 * GAP_AGAIN_MS);
      expect(words(t).at(-1)).toBe(`> <@${BOT}> can you look?`);
      expect(t.raised.at(-1)?.key).toBe(t.raised[0]?.key);
      expect(new Set(reads(t))).toEqual(new Set([`GET /channels/${where}/messages`]));
      expect(t.kept.has(broughtAs(where))).toBe(true);
      expect([...t.kept.keys()].filter((name) => name.startsWith(KEPT_BEHIND))).toEqual([]);
      await over(t);
    }
  });
});
