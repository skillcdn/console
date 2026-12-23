import { describe, expect, it } from "vitest";
import { wakeTextOf } from "../wake-text.js";
import { discord } from "./discord.js";
import { readOf, sayOf } from "./discord-say.js";
import { BOT, CHANNEL, DIRECT, dispatch, hello, ready, THREAD, TOM } from "./testing/discord.js";
import { serverOf, threadOf, typed } from "./testing/discord-frames.js";
import { discordPlaces } from "./testing/discord-places.js";

// The `discord` wake source, from a message heard to the answer written: the line a wake of
// its own ends with is handed to its own `say` as it is written, and the place its wake names
// to its own `read`. Discord's side is the test's own. Nothing connects anywhere.

/** A source whose session stands in one server, over a Discord that keeps what is written. */
async function standing(server: Record<string, unknown> = serverOf()) {
  const at = discordPlaces();
  const stop = new AbortController();
  if (discord.run === undefined) {
    throw new Error("the discord wake source does not listen");
  }
  const ended = discord.run(at.host, stop.signal);
  await at.settle();
  at.socket().say(hello());
  at.socket().say(ready());
  at.socket().say(dispatch("GUILD_CREATE", server, 2));
  await at.settle();
  let seq = 2;
  return {
    ...at,
    /** Someone writes at Discord, and Discord says so to the bot: the id of the message. */
    hears: async (channel: string, over: Record<string, unknown> = {}): Promise<string> => {
      const content = "Are you there?";
      const id = at.wrote(channel, TOM, content, 0, over);
      seq += 1;
      at.socket().say(
        dispatch("MESSAGE_CREATE", typed({ id, channel_id: channel, content, ...over }), seq),
      );
      await at.settle();
      return id;
    },
    /** The line the latest wake ends with, and the command it names: the place, and the message seen. */
    answers: (): { line: string; place: string; seen: string | undefined; opens: boolean } => {
      const wake = at.raised.at(-1);
      const line =
        wake === undefined || !("parts" in wake)
          ? ""
          : (wakeTextOf(wake.parts).split("\n").at(-1) ?? "");
      const named = /console agent say discord:([0-9:]+)(?: --seen ([0-9]+))?/.exec(line);
      return {
        line,
        place: named?.[1] ?? "",
        seen: named?.[2],
        opens: line.includes('with --thread "<name>" they begin a thread on it instead'),
      };
    },
    end: async (): Promise<void> => {
      stop.abort();
      await ended;
    },
  };
}

const until = (): AbortSignal => new AbortController().signal;

describe("the discord wake source: what its wakes say is taken by its own say and read", () => {
  it("sends and reads by the functions the account's command asks", () => {
    expect(discord.say).toBe(sayOf);
    expect(discord.read).toBe(readOf);
  });

  it("answers a mention in a channel by a reply to the message, or begins a thread on it", async () => {
    const t = await standing();
    const heard = await t.hears(CHANNEL, { mentions: [{ id: BOT }] });
    const answer = t.answers();
    expect(answer.line).toBe(
      `# To answer there, pipe your words to: console agent say discord:${CHANNEL}:${heard} --seen ${heard}, a reply to the message; with --thread "<name>" they begin a thread on it instead`,
    );
    const said = await discord.say?.(t.host, answer.place, {
      words: "Here.",
      seen: answer.seen,
      now: t.now(),
      signal: until(),
    });
    expect(said).toMatchObject({ sent: true });
    expect(t.posted().at(-1)).toMatchObject({
      channel: CHANNEL,
      body: { content: "Here.", message_reference: { message_id: heard } },
    });
    // The same line with --thread "<name>", as it says: a thread on the message, written in.
    expect(answer.opens).toBe(true);
    const opened = await discord.say?.(t.host, answer.place, {
      words: "The plan, at length.",
      seen: answer.seen,
      thread: "Release plan",
      now: t.now(),
      signal: until(),
    });
    expect(opened).toMatchObject({ sent: true, place: `${CHANNEL}:${heard}` });
    expect(t.called()).toContain(`POST /channels/${CHANNEL}/messages/${heard}/threads`);
    expect(t.posted().at(-1)).toMatchObject({
      channel: heard,
      body: { content: "The plan, at length." },
    });
    // What was said there before is read by the place a wake names.
    expect(await discord.read?.(t.host, CHANNEL, { now: t.now(), signal: until() })).toMatchObject({
      ok: true,
    });
    await t.end();
  });

  it("holds a sending back where another wrote since the message the wake names", async () => {
    const t = await standing();
    const heard = await t.hears(CHANNEL, { mentions: [{ id: BOT }] });
    const answer = t.answers();
    // Whoever asked writes again before the agent answers.
    t.wrote(CHANNEL, TOM, "Never mind, it is done.", 0);
    const said = await discord.say?.(t.host, answer.place, {
      words: "Here.",
      seen: answer.seen,
      now: t.now(),
      signal: until(),
    });
    expect(heard).toBe(answer.seen);
    expect(said).toMatchObject({ sent: false, since: expect.any(Array) });
    expect(said !== undefined && "since" in said ? said.since.length : 0).toBeGreaterThan(0);
    expect(t.posted()).toHaveLength(0);
    await t.end();
  });

  it("answers in a thread by the thread's place, and in a direct conversation by the conversation", async () => {
    const t = await standing(serverOf({ threads: [threadOf()] }));
    const heard = await t.hears(THREAD, { mentions: [{ id: BOT }] });
    const inThread = t.answers();
    expect(inThread.line).toBe(
      `# To answer there, pipe your words to: console agent say discord:${CHANNEL}:${THREAD} --seen ${heard}`,
    );
    expect(
      await discord.say?.(t.host, inThread.place, {
        words: "In the thread.",
        seen: inThread.seen,
        now: t.now(),
        signal: until(),
      }),
    ).toMatchObject({ sent: true });
    expect(t.posted().at(-1)).toEqual({
      channel: THREAD,
      body: expect.not.objectContaining({ message_reference: expect.anything() }),
    });
    expect(
      await discord.read?.(t.host, inThread.place, { now: t.now(), signal: until() }),
    ).toMatchObject({ ok: true });

    await t.hears(DIRECT, { guild_id: undefined });
    const direct = t.answers();
    expect(direct.line).toBe(
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    );
    expect(direct.seen).toBeUndefined();
    expect(
      await discord.say?.(t.host, direct.place, {
        words: "Between us.",
        now: t.now(),
        signal: until(),
      }),
    ).toMatchObject({ sent: true });
    expect(t.posted().at(-1)).toMatchObject({ channel: DIRECT, body: { content: "Between us." } });
    expect(
      await discord.read?.(t.host, direct.place, { now: t.now(), signal: until() }),
    ).toMatchObject({ ok: true });
    await t.end();
  });
});
