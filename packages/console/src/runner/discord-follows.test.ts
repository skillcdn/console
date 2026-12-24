import { describe, expect, it } from "vitest";
import { followedAs, owedAs } from "./discord-kept.js";
import { KEPT_LISTENED } from "./messenger-gap.js";
import { BOT, CHANNEL, dispatch, hello, ready, SERVER, THREAD, TOM } from "./testing/discord.js";
import { AT, idAt, ROLE, serverOf, threadOf, typed } from "./testing/discord-frames.js";
import { begin, place, stand, standing } from "./testing/discord-source.js";
import type { WakeListen } from "./types.js";

// Which messages of a thread are the account's, by the source as it runs: by the latest thing that
// says so, in the order it happened, and never by when the bot came to join. Discord's side of
// everything here is the test's own.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const JOIN = `PUT /channels/${THREAD}/thread-members/@me`;
const LEAVE = `DELETE /channels/${THREAD}/thread-members/@me`;

type Source = Awaited<ReturnType<typeof standing>>;

/** The id of a message written now, the `n`th of this millisecond. */
const idNow = (t: Pick<Source, "now">, n = 0): string => idAt(AT - t.now(), n);
/** A message of the thread, written now. */
const there = (t: Pick<Source, "now">, over: Record<string, unknown> = {}) =>
  typed({ id: idNow(t), channel_id: THREAD, channel_type: 11, ...over });
const own = (t: Pick<Source, "now">, over: Record<string, unknown> = {}) =>
  there(t, { author: { id: BOT, bot: true }, ...over });
const NAMES = { mentions: [{ id: BOT }], content: `<@${BOT}> can you look?` };
/** The bot added to the thread now, and taken out of it, as Discord says either. */
const added = (t: Pick<Source, "now">) => ({
  id: THREAD,
  guild_id: SERVER,
  added_members: [{ id: THREAD, user_id: BOT, join_timestamp: new Date(t.now()).toISOString() }],
});
const REMOVED = { id: THREAD, guild_id: SERVER, removed_member_ids: [BOT] };
/** The one server, with the thread the bot is no member of. */
const APART = serverOf({ threads: [threadOf()] });

const calls = (t: Source): string[] => t.asks().filter((one) => one === JOIN || one === LEAVE);
/** The words of the message each wake raised so far was raised for. */
const words = (t: Source): string[] =>
  t.raised.map((_, n) => t.lines(n).find((line) => line.startsWith("> ")) ?? "");
const over = async (t: Source): Promise<void> => {
  t.stop.abort();
  await t.ended;
};

/** What Discord answers a read of the thread with: the messages of a page a test writes on. */
const pageOf =
  (page: readonly Record<string, unknown>[]) =>
  (asked: { readonly method: string; readonly path: string }) =>
    asked.method === "GET" && asked.path === `/channels/${THREAD}/messages`
      ? {
          json: [...page]
            .reverse()
            .map((one) => ({ ...one, guild_id: undefined, channel_type: undefined })),
        }
      : undefined;

describe("a thread the account follows, by what came last", () => {
  it("is joined again by each message of the account's that comes after what ended the last following", async () => {
    // Its own word to let the thread go, and an hour later a message of its own there.
    const said: WakeListen[] = [];
    const t = await standing({ beats: true, listens: () => said }, APART);
    await t.event("MESSAGE_CREATE", own(t));
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    await t.pass(MINUTE);
    said.push(place(CHANNEL, THREAD, true, t.now()));
    await t.pass(20 * SECOND);
    await t.event("THREAD_MEMBERS_UPDATE", REMOVED);
    expect(calls(t)).toEqual([JOIN, LEAVE]);
    await t.pass(60 * MINUTE);
    await t.event("MESSAGE_CREATE", own(t));
    expect(calls(t)).toEqual([JOIN, LEAVE, JOIN]);
    await t.event("MESSAGE_CREATE", there(t, { content: "So it is." }));
    expect(words(t)).toEqual(["> So it is."]);
    // Somebody takes the bot out: what is written there is nobody's, until it writes there again.
    await t.event("THREAD_MEMBERS_UPDATE", REMOVED);
    await t.pass(MINUTE);
    await t.event("MESSAGE_CREATE", there(t, { content: "Without it." }));
    await t.event("MESSAGE_CREATE", own(t));
    expect(calls(t)).toEqual([JOIN, LEAVE, JOIN, JOIN]);
    await t.event("MESSAGE_CREATE", there(t, { content: "With it." }));
    expect(words(t)).toEqual(["> So it is.", "> With it."]);
    await over(t);
  });

  it("is joined again where the bot was taken out while the source was away, as the session that begins says", async () => {
    const t = await standing({ beats: true }, APART);
    await t.event("MESSAGE_CREATE", own(t));
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    await t.pass(MINUTE);
    t.socket().say({ op: 9, d: false });
    await t.pass(10 * SECOND);
    t.socket().say(hello());
    await t.settle();
    t.socket().say(ready(1, { session_id: "session-two" }));
    t.socket().say(dispatch("GUILD_CREATE", APART, 2));
    await t.pass(MINUTE);
    await t.event("MESSAGE_CREATE", there(t, { content: "Without it." }));
    expect(t.raised).toHaveLength(0);
    // Nor joined again by a wake that has it follow nothing.
    await t.event("MESSAGE_CREATE", there(t, { mention_roles: [ROLE] }));
    expect(t.raised).toHaveLength(1);
    expect(calls(t)).toEqual([JOIN]);
    await t.event("MESSAGE_CREATE", own(t));
    expect(calls(t)).toEqual([JOIN, JOIN]);
    await over(t);
  });

  it("is joined for a message of its own that Discord sends again before the session is gone on with", async () => {
    const t = await standing({ beats: true }, APART);
    t.socket().end(4000);
    await t.pass(6 * SECOND);
    t.socket().say(hello());
    await t.settle();
    // What was missed comes first, and `RESUMED` behind it: no connection stands yet.
    t.socket().say(dispatch("MESSAGE_CREATE", own(t), 40));
    await t.settle();
    expect(calls(t)).toEqual([]);
    t.socket().say(dispatch("RESUMED", {}, 41));
    await t.settle();
    await t.pass(20 * SECOND);
    expect(calls(t)).toEqual([JOIN]);
    await t.event("MESSAGE_CREATE", there(t));
    expect(t.raised).toHaveLength(1);
    await over(t);
  });

  /** A connection that ends and stands again six seconds later on the same session, with what happened meanwhile sent again first. */
  const away = async (
    t: Source,
    meanwhile: () => Promise<readonly [string, unknown][]>,
  ): Promise<void> => {
    t.socket().end(4000);
    await t.settle();
    const sent = await meanwhile();
    await t.pass(6 * SECOND);
    t.socket().say(hello());
    await t.settle();
    for (const [n, [name, data]] of [...sent, ["RESUMED", {}] as const].entries()) {
      t.socket().say(dispatch(name, data, 40 + n));
      await t.settle();
    }
    await t.pass(20 * SECOND);
  };

  it("is joined again for a message of its own sent again behind the news that the bot was taken out", async () => {
    const t = await standing({ beats: true }, APART);
    await t.event("MESSAGE_CREATE", own(t));
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    await t.pass(MINUTE);
    // Taken out, and it wrote there a second later: the source hears of both seconds after that.
    await away(t, async () => {
      await t.pass(SECOND);
      return [
        ["THREAD_MEMBERS_UPDATE", REMOVED],
        ["MESSAGE_CREATE", own(t)],
        ["MESSAGE_CREATE", there(t, { id: idNow(t, 1), content: "At once." })],
      ];
    });
    expect(calls(t)).toEqual([JOIN, JOIN]);
    await t.event("MESSAGE_CREATE", there(t, { content: "With it." }));
    expect(words(t)).toEqual(["> At once.", "> With it."]);
    // The other way about, the news came last.
    await t.pass(MINUTE);
    await away(t, async () => [
      ["MESSAGE_CREATE", own(t)],
      ["THREAD_MEMBERS_UPDATE", REMOVED],
      ["MESSAGE_CREATE", there(t, { id: idNow(t, 1), content: "Without it." })],
    ]);
    expect(calls(t)).toEqual([JOIN, JOIN]);
    expect(t.raised).toHaveLength(2);
    await over(t);
  });

  it.each([
    { heard: "before the connection ended", story: ["named", "ends", "out", "resumed"] },
    { heard: "as it is sent again", story: ["ends", "named", "out", "resumed"] },
    {
      heard: "as it is sent again on a connection that ends before the session is gone on with",
      story: ["ends", "named", "ends", "out", "resumed"],
    },
    {
      heard: "as it is sent again on the connection before the one that brings the news",
      story: ["ends", "named", "resumed", "ends", "out", "resumed"],
    },
  ])(
    "is not joined again by a naming from before the bot was taken out, heard $heard, whose wake a read raises",
    async ({ story }) => {
      const page: Record<string, unknown>[] = [];
      let taken = false;
      const t = await standing(
        {
          beats: true,
          takes: () => taken,
          rest: (asked) =>
            asked.path.endsWith("/messages") && !taken
              ? { status: 503, json: {} }
              : pageOf(page)(asked),
        },
        APART,
      );
      await t.event("THREAD_MEMBERS_UPDATE", added(t));
      await t.pass(MINUTE);
      let count = 40;
      for (const step of story) {
        if (step === "ends") {
          t.socket().end(4000);
          await t.pass(6 * SECOND);
          t.socket().say(hello());
        } else if (step === "named") {
          page.push(there(t, NAMES));
          t.socket().say(dispatch("MESSAGE_CREATE", page[0], ++count));
        } else {
          const [name, data] =
            step === "out"
              ? (["THREAD_MEMBERS_UPDATE", REMOVED] as const)
              : (["RESUMED", {}] as const);
          t.socket().say(dispatch(name, data, ++count));
        }
        await t.settle();
        await t.pass(SECOND);
      }
      const raised = t.raised.length;
      taken = true;
      await t.pass(6 * MINUTE);
      expect(t.raised.length).toBe(raised + 1);
      expect(calls(t)).toEqual([]);
      await over(t);
    },
  );

  it("is joined by the account's word said after the bot was taken out, where the source hears of both later, and not by a word before it", async () => {
    const said: WakeListen[] = [];
    const t = await standing({ beats: true, listens: () => said }, APART);
    await t.event("MESSAGE_CREATE", own(t));
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    await t.pass(MINUTE);
    await away(t, async () => {
      await t.pass(SECOND);
      said.push(place(CHANNEL, THREAD, false, t.now()));
      return [["THREAD_MEMBERS_UPDATE", REMOVED]];
    });
    expect(calls(t)).toEqual([JOIN, JOIN]);
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    await t.pass(MINUTE);
    // Said, and in the same moment somebody takes the bot out: that is what came last.
    said.splice(0, 1, place(CHANNEL, THREAD, false, t.now()));
    await t.event("THREAD_MEMBERS_UPDATE", REMOVED);
    await t.pass(MINUTE);
    expect(calls(t)).toEqual([JOIN, JOIN]);
    await over(t);
  });

  it.each(["while Discord is asked for that join", "after it"])(
    "is let go by a word said before the message whose wake joined it, heard %s",
    async (heard) => {
      // A message of its own has it follow the thread, and Discord takes no join. It lets the
      // thread go, and before its runner hears of that somebody writes there: the wake of that
      // message has the bot join, for the message of its own and not for this one.
      const said: WakeListen[] = [];
      let answers = (): void => {};
      const once = new Promise<void>((resolve) => {
        answers = resolve;
      });
      let fails = true;
      const t = await standing(
        {
          beats: true,
          listens: () => said,
          rest: (asked) =>
            asked.method !== "PUT"
              ? undefined
              : fails
                ? { status: 503, json: {} }
                : { status: 204, once },
        },
        APART,
      );
      await t.pass(5 * SECOND);
      await t.event("MESSAGE_CREATE", own(t));
      await t.pass(10 * SECOND);
      const word = place(CHANNEL, THREAD, true, t.now());
      // A second before the source looks at the account's words again.
      await t.pass(14 * SECOND);
      fails = false;
      await t.event("MESSAGE_CREATE", there(t, { content: "One more." }));
      const joins = async (): Promise<void> => {
        answers();
        await t.event("THREAD_MEMBERS_UPDATE", added(t));
      };
      if (heard === "after it") {
        await joins();
      }
      said.push(word);
      await t.pass(2 * SECOND);
      if (heard !== "after it") {
        await joins();
      }
      expect(words(t)).toEqual(["> One more."]);
      await t.pass(2 * MINUTE);
      expect(calls(t).filter((one) => one === LEAVE)).toHaveLength(1);
      await t.event("THREAD_MEMBERS_UPDATE", REMOVED);
      await t.event("MESSAGE_CREATE", there(t, { content: "Two minutes later." }));
      expect(t.raised).toHaveLength(1);
      await over(t);
    },
  );

  it.each([
    ["the naming whose wake joined it", 0],
    ["a naming, joined after its wake", 1],
  ])(
    "is followed again from %s on, and not from a word brought about before somebody took the bot out",
    async (_, fails) => {
      const kept = new Map<string, string>();
      const page: Record<string, unknown>[] = [];
      const word = place(CHANNEL, THREAD, false, AT);
      const refused: number[] = [];
      const world = {
        beats: true,
        kept,
        listens: () => [word],
        rest: (asked: Parameters<ReturnType<typeof pageOf>>[0]) =>
          asked.method === "PUT" ? { status: refused.pop() ?? 204 } : pageOf(page)(asked),
      };
      const first = await standing(world, APART);
      await first.event("THREAD_MEMBERS_UPDATE", added(first));
      await first.pass(MINUTE);
      await first.event("THREAD_MEMBERS_UPDATE", REMOVED);
      await first.pass(20 * SECOND);
      expect(calls(first)).toEqual([JOIN]);
      await over(first);
      // The next run knows of the word that it was brought about, and nothing of what ended it.
      const t = begin({ ...world, now: first.now() + 5 * SECOND });
      await stand(t, APART);
      page.push(there(t, { content: "Without it." }));
      await t.event("MESSAGE_CREATE", page[0]);
      await t.pass(10 * SECOND);
      page.push(there(t, NAMES));
      refused.push(...Array.from({ length: fails }, () => 503));
      await t.event("MESSAGE_CREATE", page[1]);
      await t.pass(10 * MINUTE);
      expect(calls(t)).toHaveLength(1 + fails);
      expect(words(t)).toEqual([`> <@${BOT}> can you look?`]);
      await over(t);
    },
  );

  it("wakes for no call of everyone written there just before the naming whose wake joined it", async () => {
    const t = await standing({ beats: true }, APART);
    // Held for as long as the news of a membership may take, and judged again once the bot is in.
    await t.event("MESSAGE_CREATE", there(t, { mention_everyone: true, content: "All of you." }));
    await t.pass(SECOND);
    await t.event("MESSAGE_CREATE", there(t, NAMES));
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    await t.pass(MINUTE);
    expect(words(t)).toEqual([`> <@${BOT}> can you look?`]);
    await over(t);
  });

  it("reads back at once what was written before it knew of a word, where a thread that is archived takes no join until somebody writes there", async () => {
    const said: WakeListen[] = [];
    const page: Record<string, unknown>[] = [];
    let archived = false;
    const t = await standing(
      {
        beats: true,
        listens: () => said,
        rest: (asked) =>
          asked.method === "PUT" && archived
            ? { status: 400, json: { code: 50083 } }
            : pageOf(page)(asked),
      },
      APART,
    );
    said.push(place(CHANNEL, THREAD, false, t.now()));
    await t.pass(SECOND);
    page.push(there(t, { content: "Between the word and the look." }));
    await t.event("MESSAGE_CREATE", page[0]);
    archived = true;
    await t.event("THREAD_UPDATE", threadOf({ thread_metadata: { archived } }));
    await t.pass(MINUTE);
    expect(words(t)).toEqual(["> Between the word and the look."]);
    // Nothing is left to read back: neither once the bot is in the thread, nor of a word more.
    said.splice(0, 1, place(CHANNEL, THREAD, false, t.now()));
    await t.pass(MINUTE);
    archived = false;
    await t.event("THREAD_UPDATE", threadOf());
    await t.pass(MINUTE);
    const read = `GET /channels/${THREAD}/messages`;
    expect(t.asks().filter((one) => one !== "GET /gateway/bot")).toEqual([
      JOIN,
      read,
      // The wake's own, of the thread and of what was said before it.
      JOIN,
      read,
      JOIN,
      JOIN,
    ]);
    const before = t.asks().length;
    said.splice(0, 1, place(CHANNEL, THREAD, false, t.now()));
    await t.pass(MINUTE);
    expect(t.asks()).toHaveLength(before);
    await over(t);
  });

  it.each([
    "before Discord answers the join",
    "after the answer and before the event of it",
    "after the event",
  ])("wakes for what follows a naming at once, %s", async (when) => {
    let open = (): void => undefined;
    const once = new Promise<void>((resolve) => {
      open = resolve;
    });
    const t = await standing(
      {
        beats: true,
        rest: (asked) => (asked.method === "PUT" ? { status: 204, once } : undefined),
      },
      APART,
    );
    await t.event("MESSAGE_CREATE", there(t, NAMES));
    await t.pass(300);
    const next = there(t, { content: "The second link I mean." });
    if (when.startsWith("before")) {
      await t.event("MESSAGE_CREATE", next);
    }
    await t.pass(200);
    open();
    await t.settle();
    if (when.startsWith("after the answer")) {
      await t.event("MESSAGE_CREATE", next);
    }
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    if (when === "after the event") {
      await t.event("MESSAGE_CREATE", next);
    }
    await t.pass(10 * SECOND);
    expect(words(t)).toEqual([`> <@${BOT}> can you look?`, "> The second link I mean."]);
    expect(calls(t)).toEqual([JOIN]);
    await over(t);
  });

  it("wakes for what stands between a word to follow it and the join, read back where the join came late", async () => {
    // Discord fails for a minute: the word is brought about at the third try, by when what was
    // written after it was held for as long as anything is and let go.
    const said: WakeListen[] = [];
    const page: Record<string, unknown>[] = [];
    let fails = true;
    const t = await standing(
      {
        beats: true,
        listens: () => said,
        rest: (asked) =>
          asked.method === "PUT" && fails ? { status: 503, json: {} } : pageOf(page)(asked),
      },
      APART,
    );
    const write = async (content: string): Promise<void> => {
      const one = there(t, { content });
      page.push(one);
      await t.event("MESSAGE_CREATE", one);
      await t.pass(2 * SECOND);
    };
    await write("Before the word.");
    said.push(place(CHANNEL, THREAD, false, t.now()));
    await t.pass(SECOND);
    await write("After the word.");
    // Somebody writes in a channel too, which is nobody's reason to read it.
    await t.event("MESSAGE_CREATE", there(t, { channel_id: CHANNEL, channel_type: 0 }));
    await t.pass(20 * SECOND);
    expect(calls(t).length).toBeGreaterThan(0);
    fails = false;
    await t.pass(2 * MINUTE);
    expect(words(t)).toEqual(["> After the word."]);
    expect(t.lines()[1]).toMatch(/^# Written \d+ seconds ago: it reaches you late$/);
    // Said of the message before it, that none of it was the agent's.
    expect(t.lines().join("\n")).toContain("Before the word.");
    expect(t.lines().join("\n")).not.toContain("said to you");
    // The thread is the one place that is read for it, once.
    const reads = t.asks().filter((one) => one.startsWith("GET /channels/"));
    expect(new Set(reads)).toEqual(new Set([`GET /channels/${THREAD}/messages`]));
    await write("And since.");
    expect(words(t)).toEqual(["> After the word.", "> And since."]);
    await over(t);
  });

  it("wakes at once, with nothing read back, for what the source holds as a word to follow it is brought about", async () => {
    const said: WakeListen[] = [];
    const t = await standing({ beats: true, listens: () => said }, APART);
    await t.pass(5 * SECOND);
    said.push(place(CHANNEL, THREAD, false, t.now()));
    await t.pass(8 * SECOND);
    await t.event("MESSAGE_CREATE", there(t));
    expect(t.raised).toHaveLength(0);
    // The words are looked at every fifteen seconds.
    await t.pass(2100);
    expect(calls(t)).toEqual([JOIN]);
    expect(t.raised).toHaveLength(1);
    expect(t.lines().join("\n")).not.toContain("it reaches you late");
    await over(t);
  });

  it("reads back what was written since a word to follow it in one the source knew nothing of as the bot joined it", async () => {
    const said: WakeListen[] = [];
    const page: Record<string, unknown>[] = [];
    const member = { join_timestamp: new Date(AT + 15 * SECOND).toISOString() };
    const t = await standing({
      beats: true,
      listens: () => said,
      rest: (asked) =>
        asked.method === "GET" && asked.path === `/channels/${THREAD}`
          ? { json: threadOf({ type: 12, last_message_id: page[0]?.id, member }) }
          : pageOf(page)(asked),
    });
    said.push(place(CHANNEL, THREAD, false, t.now()));
    await t.pass(SECOND);
    page.push(there(t, { content: "Before the bot was in." }));
    await t.pass(MINUTE);
    expect(calls(t)).toEqual([JOIN]);
    expect(words(t)).toEqual(["> Before the bot was in."]);
    await over(t);
  });

  it("is followed by a word that let it go no more, where a message after that is all a runner started again knows", async () => {
    const t = await standing(
      {
        beats: true,
        kept: new Map([[followedAs(THREAD), idAt(MINUTE)]]),
        listens: () => [place(CHANNEL, THREAD, true, AT - 5 * MINUTE)],
      },
      serverOf({
        threads: [
          threadOf({ member: { join_timestamp: new Date(AT - 60 * MINUTE).toISOString() } }),
        ],
      }),
    );
    await t.pass(20 * SECOND);
    await t.event("MESSAGE_CREATE", there(t));
    expect(t.raised).toHaveLength(1);
    expect(calls(t)).toEqual([]);
    await over(t);
  });

  it("is followed where the place a naming or its own message was written in turns out one", async () => {
    // Nothing says the kind of the place: the source does not know it, and neither does the event.
    const asks = (asked: { readonly method: string; readonly path: string }) =>
      asked.method === "GET" && asked.path === `/channels/${THREAD}`
        ? { json: threadOf() }
        : undefined;
    // Let go by its own id before that, or not.
    const off = [place(THREAD, undefined, true, AT - MINUTE)];
    for (const [first, listens] of [NAMES, { author: { id: BOT, bot: true } }].flatMap(
      (one) =>
        [
          [one, []],
          [one, off],
        ] as const,
    )) {
      const t = await standing({ beats: true, rest: asks, listens: () => listens });
      await t.event("MESSAGE_CREATE", there(t, { ...first, channel_type: undefined }));
      expect(calls(t)).toEqual([JOIN]);
      await t.pass(SECOND);
      const before = t.raised.length;
      await t.event("MESSAGE_CREATE", there(t, { content: "And then?" }));
      expect(words(t).slice(before)).toEqual(["> And then?"]);
      await over(t);
    }
  });

  it("wakes for what is written after a naming in a place nothing says the kind of, while Discord is asked", async () => {
    let open = (): void => undefined;
    const once = new Promise<void>((resolve) => {
      open = resolve;
    });
    const t = await standing({
      beats: true,
      rest: (asked) =>
        asked.method === "GET" && asked.path === `/channels/${THREAD}`
          ? { json: threadOf(), once }
          : undefined,
    });
    await t.event("MESSAGE_CREATE", there(t, { ...NAMES, channel_type: undefined }));
    await t.pass(200);
    await t.event("MESSAGE_CREATE", there(t, { content: "This one.", channel_type: undefined }));
    open();
    await t.pass(SECOND);
    expect(words(t)).toEqual([`> <@${BOT}> can you look?`, "> This one."]);
    await over(t);
  });

  it.each(["Discord answers", "an event of the thread says so"])(
    "asks Discord again of a place it did not answer for, and wakes for what was written there meanwhile, once %s",
    async (how) => {
      const page: Record<string, unknown>[] = [];
      let fails = true;
      // Discord takes the join the fourth time.
      const refused = [503, 503, 503];
      const t = await standing({
        beats: true,
        rest: (asked) =>
          asked.method === "PUT"
            ? { status: refused.pop() ?? 204 }
            : asked.method === "GET" && asked.path === `/channels/${THREAD}`
              ? fails
                ? { status: 503, json: {} }
                : { json: threadOf({ last_message_id: page.at(-1)?.id }) }
              : pageOf(page)(asked),
      });
      page.push(own(t, { channel_type: undefined }));
      await t.event("MESSAGE_CREATE", page[0]);
      await t.pass(3 * SECOND);
      page.push(there(t, { channel_type: undefined, content: "An answer to it." }));
      await t.event("MESSAGE_CREATE", page[1]);
      await t.pass(8 * SECOND);
      expect(t.raised).toHaveLength(0);
      expect(t.log.filter((line) => line.includes("whether a place"))).toEqual([
        "the discord wake source could not ask Discord whether a place the account wrote in or was named in is a thread (unavailable)",
      ]);
      fails = false;
      if (how !== "Discord answers") {
        await t.event("THREAD_UPDATE", threadOf({ last_message_id: page[1]?.id }));
      }
      await t.pass(10 * MINUTE);
      expect(words(t)).toEqual(["> An answer to it."]);
      // Read back once, however often Discord takes no join: its messages, for the read and for
      // the wake; and the place itself, which Discord did not answer for, once more.
      const asks = t.asks();
      expect(asks.filter((one) => one === JOIN)).toHaveLength(4);
      expect(asks.filter((one) => one === `GET /channels/${THREAD}/messages`)).toHaveLength(2);
      expect(asks.filter((one) => one === `GET /channels/${THREAD}`)).toHaveLength(2);
      await over(t);
    },
  );

  it.each([
    ["a channel", 0],
    ["of a kind the source keeps none of", 4],
  ])(
    "has the bot join no place that turns out %s, and wakes for nothing written there",
    async (_, type) => {
      const t = await standing({
        beats: true,
        rest: (asked) =>
          asked.method === "GET" && asked.path === `/channels/${THREAD}`
            ? { json: { id: THREAD, type, guild_id: SERVER } }
            : undefined,
      });
      await t.event("MESSAGE_CREATE", own(t, { channel_type: undefined }));
      await t.pass(MINUTE);
      await t.event("MESSAGE_CREATE", there(t, { channel_type: undefined }));
      await t.pass(MINUTE);
      expect(calls(t)).toEqual([]);
      expect(t.raised).toHaveLength(0);
      await over(t);
    },
  );

  it("has the bot join no place while nothing says its kind, and asks nothing more of one a session says is a channel", async () => {
    const t = await standing({
      beats: true,
      rest: (asked) =>
        asked.method === "GET" && asked.path === `/channels/${THREAD}`
          ? { status: 503, json: {} }
          : undefined,
    });
    const asked = (): number => t.asks().filter((one) => one === `GET /channels/${THREAD}`).length;
    // Its own message there, and a naming whose wake is raised as of a place of no known kind.
    await t.event("MESSAGE_CREATE", own(t, { channel_type: undefined }));
    await t.pass(SECOND);
    await t.event("MESSAGE_CREATE", there(t, { ...NAMES, channel_type: undefined }));
    await t.pass(SECOND);
    expect(t.raised).toHaveLength(1);
    const before = asked();
    expect(before).toBeGreaterThan(0);
    await t.event("CHANNEL_CREATE", { id: THREAD, type: 0, guild_id: SERVER });
    await t.pass(30 * MINUTE);
    expect(asked()).toBe(before);
    expect(calls(t)).toEqual([]);
    await over(t);
  });

  it.each(["a message that names it", "its word"])(
    "gives the account nothing of what was written there from the word that let the thread go to %s",
    async (again) => {
      // The bot stays a member: Discord fails at the leave. The messages of the thread cannot be
      // read either, until the account follows the thread again.
      const said: WakeListen[] = [];
      const page: Record<string, unknown>[] = [
        there({ now: () => AT - 3 * MINUTE }, { content: "While nothing listened." }),
      ];
      let fails = true;
      const t = await standing(
        {
          beats: true,
          kept: new Map([[KEPT_LISTENED, String(AT - 5 * MINUTE)]]),
          listens: () => said,
          rest: (asked) =>
            fails && asked.path !== "/gateway/bot"
              ? { status: 503, json: {} }
              : pageOf(page)(asked),
        },
        serverOf({
          threads: [
            threadOf({
              last_message_id: page[0]?.id,
              member: { join_timestamp: new Date(AT - 600 * MINUTE).toISOString() },
            }),
          ],
        }),
      );
      await t.pass(5 * SECOND);
      said.push(place(CHANNEL, THREAD, true, t.now()));
      await t.pass(5 * SECOND);
      page.push(there(t, { content: "To the others here." }));
      await t.event("MESSAGE_CREATE", page[1]);
      await t.pass(5 * SECOND);
      const naming = again === "its word" ? [] : [`> <@${BOT}> can you look?`];
      if (again === "its word") {
        // Once the source looked at the word before it.
        await t.pass(10 * SECOND);
        said.push(place(CHANNEL, THREAD, false, t.now()));
      } else {
        page.push(there(t, NAMES));
        await t.event("MESSAGE_CREATE", page.at(-1));
      }
      await t.pass(5 * SECOND);
      page.push(there(t, { content: "And this." }));
      await t.event("MESSAGE_CREATE", page.at(-1));
      fails = false;
      await t.pass(20 * MINUTE);
      expect(words(t)).toEqual([...naming, "> And this."]);
      await over(t);
    },
  );

  it("is said as one the account follows, and how it is let go, by the wake of a message there while Discord does not take the join for its word", async () => {
    const where = `in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD}`;
    const letGo = `(let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`;
    for (const [status, json, by, line, words = "What do you make of it?"] of [
      [503, {}, "its word", `# A message in a thread you follow ${where} ${letGo}`],
      // Named there, it has followed the thread since its word, and not from here on.
      [503, {}, "its word", `# A mention ${where}`, NAMES.content],
      // Of no use to say to an account whose word the thread is not followed by, nor of a thread
      // nothing written in wakes it any more.
      [503, {}, "a naming", `# A message after one of yours or one that names you ${where}`],
      [
        403,
        { code: 50001, message: "Missing Access" },
        "its word",
        `# A message after one of yours or one that names you ${where}`,
      ],
    ] as const) {
      const said: WakeListen[] = [];
      let takes = false;
      const t = await standing(
        {
          beats: true,
          listens: () => said,
          rest: (asked) =>
            asked.method === "PUT" ? { status: takes ? status : 503, json } : undefined,
        },
        APART,
      );
      if (by === "a naming") {
        await t.event("MESSAGE_CREATE", there(t, NAMES));
      } else {
        said.push(place(CHANNEL, THREAD, false, t.now()));
      }
      // The source looks at the words, and Discord fails at the join.
      await t.pass(16 * SECOND);
      takes = true;
      await t.event(
        "MESSAGE_CREATE",
        there(t, words === NAMES.content ? NAMES : { content: words }),
      );
      expect(t.lines(t.raised.length - 1)[0], `${by}, ${status}`).toBe(line);
      await over(t);
    }
  });

  it("is followed by no word whose join Discord refuses for good", async () => {
    const said: WakeListen[] = [];
    const page: Record<string, unknown>[] = [];
    const t = await standing(
      {
        beats: true,
        listens: () => said,
        rest: (asked) =>
          asked.method === "PUT"
            ? { status: 403, json: { code: 50001, message: "Missing Access" } }
            : pageOf(page)(asked),
      },
      APART,
    );
    said.push(place(CHANNEL, THREAD, false, t.now()));
    await t.pass(SECOND);
    page.push(there(t, { content: "Before the refusal." }));
    await t.event("MESSAGE_CREATE", page[0]);
    await t.pass(MINUTE);
    page.push(there(t, { content: "And after it." }));
    await t.event("MESSAGE_CREATE", page[1]);
    await t.pass(MINUTE);
    expect(calls(t)).toEqual([JOIN]);
    expect(t.raised).toEqual([]);
    await over(t);
  });

  it("is the account's from when the bot is in it, whatever later word says to follow it, where a read of a gap finds what stands between", async () => {
    // Archived by hand while nothing listened, so no session names it: the source knows of the
    // word first, and only as it asks Discord of the thread that the bot was in it all along.
    const member = { join_timestamp: new Date(AT - 48 * 60 * MINUTE).toISOString() };
    const page = [there({ now: () => AT - 120 * MINUTE }, { content: "An hour before the word." })];
    const thread = threadOf({
      last_message_id: page[0]?.id,
      member,
      thread_metadata: { archived: true },
    });
    const t = await standing({
      beats: true,
      kept: new Map([[KEPT_LISTENED, String(AT - 180 * MINUTE)]]),
      listens: () => [place(CHANNEL, THREAD, false, AT - 60 * MINUTE)],
      rest: (asked) =>
        asked.method === "PUT"
          ? { status: 400, json: { code: 50083 } }
          : asked.method === "GET" && asked.path === `/channels/${THREAD}`
            ? { json: thread }
            : pageOf(page)(asked),
    });
    await t.pass(MINUTE);
    expect(words(t)).toEqual(["> An hour before the word."]);
    await over(t);
  });

  it("is joined by the next run of the source where this one ended with the join owed", async () => {
    const kept = new Map<string, string>();
    let fails = true;
    const page: Record<string, unknown>[] = [];
    const rest: NonNullable<Parameters<typeof begin>[0]>["rest"] = (asked) =>
      asked.method === "PUT" && fails ? { status: 503, json: {} } : pageOf(page)(asked);
    const first = await standing({ beats: true, kept, rest }, APART);
    page.push(own(first));
    await first.event("MESSAGE_CREATE", page[0]);
    await first.pass(5 * SECOND);
    await over(first);
    expect(kept.get(owedAs(THREAD))).toBe(String(AT));
    fails = false;
    page.push(there({ now: () => AT + 10 * SECOND }, { content: "Written as nothing ran." }));
    const next = begin({ beats: true, kept, rest, now: AT + 20 * SECOND });
    await stand(next, serverOf({ threads: [threadOf({ last_message_id: page[1]?.id })] }));
    await next.pass(2 * MINUTE);
    expect(calls(next)).toEqual([JOIN]);
    expect(words(next)).toEqual(["> Written as nothing ran."]);
    expect(kept.has(owedAs(THREAD))).toBe(false);
    await over(next);
  });

  it("is joined by the next run where this one follows it and was refused the join of a thread archived by then", async () => {
    const kept = new Map<string, string>();
    let archived = true;
    const page: Record<string, unknown>[] = [];
    const rest: NonNullable<Parameters<typeof begin>[0]>["rest"] = (asked) =>
      asked.method === "PUT" && archived
        ? { status: 400, json: { code: 50083 } }
        : pageOf(page)(asked);
    const first = await standing({ beats: true, kept, rest }, APART);
    page.push(own(first));
    await first.event("MESSAGE_CREATE", page[0]);
    await first.pass(MINUTE);
    expect(calls(first)).toEqual([JOIN]);
    await over(first);
    page.push(there({ now: () => AT + 70 * SECOND }, { content: "Written as nothing ran." }));
    const next = begin({ beats: true, kept, rest, now: AT + 80 * SECOND });
    await stand(next, serverOf({ threads: [threadOf({ last_message_id: page[1]?.id })] }));
    await next.pass(2 * MINUTE);
    // Refused once more: what is written there is the account's all the same.
    expect(words(next)).toEqual(["> Written as nothing ran."]);
    archived = false;
    const before = calls(next).length;
    expect(before).toBeGreaterThan(0);
    await next.event("MESSAGE_CREATE", there(next, { content: "And since." }));
    expect(calls(next)).toHaveLength(before + 1);
    expect(words(next)).toEqual(["> Written as nothing ran.", "> And since."]);
    await over(next);
  });

  it("is not joined by the next run where the bot was a member of it, or out of it, as this one ended", async () => {
    for (const out of [false, true]) {
      const kept = new Map<string, string>();
      const first = await standing({ beats: true, kept }, APART);
      await first.event("MESSAGE_CREATE", own(first));
      await first.event("THREAD_MEMBERS_UPDATE", added(first));
      if (out) {
        await first.event("THREAD_MEMBERS_UPDATE", REMOVED);
      }
      await over(first);
      expect(kept.has(owedAs(THREAD))).toBe(false);
      // Somebody took it out by the time the next begins.
      const next = begin({ beats: true, kept, now: AT + 20 * SECOND });
      await stand(next, APART);
      await next.pass(2 * MINUTE);
      expect(calls(next)).toEqual([]);
      await over(next);
    }
  });

  it("is followed again by a naming after its word that a wake of another message carries, before the read of the gap came to it, and a channel by no call carried so", async () => {
    for (const [where, first, follows] of [
      [THREAD, NAMES, true],
      [CHANNEL, { mention_roles: [ROLE] }, false],
    ] as const) {
      const kept = new Map([[KEPT_LISTENED, String(AT - 5 * MINUTE)]]);
      const at = { channel_id: where, channel_type: where === THREAD ? 11 : 0 };
      const page = [there({ now: () => AT - 2 * MINUTE }, { ...first, ...at })];
      const t = await standing(
        {
          beats: true,
          kept,
          rest: (asked) =>
            pageOf(page)({ ...asked, path: asked.path.replace(`/${where}/`, `/${THREAD}/`) }),
          listens: () => [place(CHANNEL, THREAD, true, AT - 10 * MINUTE)],
        },
        serverOf({ threads: [threadOf({ last_message_id: page[0]?.id })] }),
      );
      page.push(there(t, { mention_roles: [ROLE], ...at }));
      await t.event("MESSAGE_CREATE", page[1]);
      expect(t.raised).toHaveLength(1);
      expect(t.lines(0).filter((line) => line.includes("said to you too"))).toHaveLength(2);
      expect(calls(t)).toEqual(follows ? [JOIN] : []);
      expect(kept.get(followedAs(where))).toBe(follows ? page[0]?.id : undefined);
      await over(t);
    }
  });

  it("is not followed again by a message a read finds from before somebody took the bot out", async () => {
    // A naming the console took no wake of is read back, after the bot was taken out of the thread
    // and added to it again: what was written between the two is nobody's.
    const page: Record<string, unknown>[] = [];
    let takes = true;
    const t = await standing(
      { beats: true, takes: () => takes, rest: pageOf(page) },
      serverOf({
        threads: [
          threadOf({ member: { join_timestamp: new Date(AT - 60 * MINUTE).toISOString() } }),
        ],
      }),
    );
    const write = async (over: Record<string, unknown>): Promise<void> => {
      page.push(there(t, over));
      await t.event("MESSAGE_CREATE", page.at(-1));
      await t.pass(SECOND);
    };
    takes = false;
    await write(NAMES);
    await t.event("THREAD_MEMBERS_UPDATE", REMOVED);
    await t.pass(SECOND);
    await write({ content: "Without it." });
    await t.event("THREAD_MEMBERS_UPDATE", added(t));
    await t.pass(SECOND);
    await write({ content: "With it again." });
    const before = t.raised.length;
    takes = true;
    await t.pass(20 * MINUTE);
    const lines = t.raised.slice(before).flatMap((_, n) => t.lines(before + n));
    expect(words(t).slice(before)).toEqual([`> <@${BOT}> can you look?`, "> With it again."]);
    expect(lines).toContain("> Without it.");
    expect(lines.filter((line) => line.includes("said to you"))).toEqual([]);
    expect(calls(t)).toEqual([]);
    await over(t);
  });

  it("is joined by the next run where the wake that was to join it was raised as this one ended", async () => {
    const kept = new Map<string, string>();
    let silent = true;
    const rest: NonNullable<Parameters<typeof begin>[0]>["rest"] = (asked) =>
      asked.method === "PUT" && silent ? { silent: true } : undefined;
    const first = await standing({ beats: true, kept, rest }, APART);
    await first.event("MESSAGE_CREATE", there(first, NAMES));
    // The join is under way as the runner stops: the wake goes up with nothing joined.
    await first.settle();
    await over(first);
    expect(words(first)).toEqual([`> <@${BOT}> can you look?`]);
    expect(kept.get(owedAs(THREAD))).toBe(String(AT));
    silent = false;
    const next = begin({ beats: true, kept, rest, now: AT + 10 * SECOND });
    await stand(next, APART);
    await next.pass(20 * SECOND);
    expect(calls(next)).toEqual([JOIN]);
    await over(next);
  });
});
