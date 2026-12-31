import { describe, expect, it } from "vitest";
import { restRunnerWakeSchema } from "../schemas.js";
import { DISCORD_OUTSIDE } from "./discord-outsiders.js";
import { GAP_SAID, KEPT_LISTENED } from "./messenger-gap.js";
import { outsidersOf } from "./messenger-outsiders.js";
import {
  type AskedOfDiscord,
  BOT,
  CHANNEL,
  DIRECT,
  type DiscordAnswer,
  NOVA,
  SERVER,
  TOM,
} from "./testing/discord.js";
import { AT, idAt, serverOf, typed } from "./testing/discord-frames.js";
import { begin, place, stand, standing } from "./testing/discord-source.js";
import { outsideIn } from "./testing/slack.js";
import type { WakeAccount, WakeWriter } from "./types.js";

// The `discord` wake source: who wrote decides whether what is said to the account wakes it
// at once (ADR-0354). At Discord whoever is no member of the console is outside it. Nobody
// here is anyone: the ids and the words are the tests' own.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const STRANGER = "600000000000000009";
const OTHER = "600000000000000019";
const SERVER2 = "800000000000000002";
const CHANNEL2 = "700000000000000008";
const stranger = { id: STRANGER, username: "someone", bot: false };
const other = { id: OTHER, username: "someone else", bot: false };
const nova = { id: NOVA, bot: false };
const named = { mentions: [{ id: BOT }] };
/**
 * A console that is told the accounts of some servers, and knows its members by their
 * accounts of the first alone: a supervisor's, a member's, and anyone else nobody's.
 */
const toldOf =
  (servers: readonly string[]) =>
  (accounts: readonly WakeAccount[]): WakeWriter[] =>
    accounts.map((one) => ({
      ...one,
      told: servers.includes(one.workspace),
      member:
        one.workspace !== SERVER
          ? null
          : one.account === TOM
            ? { login: "tom", kind: "person", supervisor: true, line: "manager" }
            : one.account === NOVA
              ? { login: "nova", kind: "person", supervisor: false }
              : null,
    }));
/** The second server the bot is in, as Discord says it once the session stands. */
const second = () =>
  serverOf({ id: SERVER2, channels: [{ id: CHANNEL2, type: 0, last_message_id: null }] });
/**
 * A console that is told the accounts of the one server: one is a supervisor's, one a
 * member's, and anyone else nobody's.
 */
const told = (accounts: readonly WakeAccount[]): WakeWriter[] =>
  accounts.map((one) => ({
    ...one,
    told: one.workspace === SERVER,
    member:
      one.account === TOM
        ? { login: "tom", kind: "person", supervisor: true, line: "manager" }
        : one.account === NOVA
          ? { login: "nova", kind: "person", supervisor: false }
          : null,
  }));
const keysOf = (t: { raised: readonly { key: string }[] }): string[] =>
  t.raised.map((wake) => wake.key);
const outsideOf = (t: { kept: ReadonlyMap<string, string> }): string[] =>
  [...t.kept.keys()].filter((name) => name.startsWith("out:p:"));
const MESSAGES = /^\/channels\/([0-9]+)\/messages$/;
/** Discord, as it answers a read of a place: what the test says was written there, the latest first. */
const discordOf =
  (said: () => Record<string, Record<string, unknown>[]>) =>
  (asked: AskedOfDiscord): DiscordAnswer | undefined => {
    const read = MESSAGES.exec(asked.path);
    if (asked.method !== "GET" || read === null) {
      return undefined;
    }
    const before = asked.query.before;
    return {
      json: (said()[read[1] ?? ""] ?? [])
        .map((one): Record<string, unknown> => ({ ...one, guild_id: undefined }))
        .filter((one) => before === undefined || BigInt(String(one.id)) < BigInt(before))
        .toSorted((one, other) => (BigInt(String(one.id)) < BigInt(String(other.id)) ? 1 : -1))
        .slice(0, Number(asked.query.limit ?? 50)),
    };
  };
/** The runner's line of a read after a gap, from where it says what it raised. */
const gapLines = (t: { log: readonly string[] }): string[] =>
  t.log
    .filter((line) => line.includes("after nothing listened for a while"))
    .map((line) => line.replace(/^.* threads?, /, ""));

describe("the discord wake source, of who wrote (ADR-0354)", () => {
  it("wakes at once for a supervisor and a member of the console, and gathers whoever is none, a direct message as a mention", async () => {
    const t = await standing({ writers: told, beats: true });
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000), ...named }));
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(8000), author: { id: NOVA, bot: false }, ...named }),
    );
    expect(t.raised).toHaveLength(2);
    await t.event("MESSAGE_CREATE", typed({ id: idAt(7000), author: stranger, ...named }));
    // A direct conversation is of no server: who wrote is asked by the servers the bot is in.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(6000), author: stranger, channel_id: DIRECT, guild_id: undefined }),
    );
    expect(t.raised).toHaveLength(2);
    expect(outsideOf(t)).toEqual([`out:p:${STRANGER}/${CHANNEL}`, `out:p:${STRANGER}/${DIRECT}`]);
    expect(t.kept.get(`out:p:${STRANGER}/${DIRECT}`)).toBe(
      `1 ${idAt(6000)} ${idAt(6000)} ${idAt(6000)} ${idAt(6000)}`,
    );
    // Asked once a writer for a while, and never a word of a message kept.
    expect(t.askedOf.filter((asked) => asked[0]?.account === STRANGER)).toHaveLength(1);
    expect(JSON.stringify([...t.kept])).not.toContain("Are you there");

    // Thirty minutes on, both are handed over in one wake, the direct conversation first.
    await t.pass(29 * MINUTE);
    expect(t.raised).toHaveLength(2);
    await t.pass(MINUTE);
    expect(keysOf(t).slice(2)).toEqual(["discord:outside"]);
    const lines = t.lines(2);
    expect(lines[0]).toBe(
      "# Gathered from Discord: 2 messages of 1 writer said to you since the last time, none of which woke you: people outside the console, and whoever you take so. Where you answer, what is written wakes you at once for an hour after. To take a writer otherwise: console agent hear discord:<account> --now | --gathered | --off",
    );
    expect(lines[1]).toBe(
      `# the account ${STRANGER} (no member the console knows), 1 message in the direct conversation ${DIRECT}, 30 minutes ago. Read there: console agent messages discord:${DIRECT}`,
    );
    expect(lines.filter((line) => line === "> Are you there?")).toHaveLength(2);
    expect(lines.join("\n")).toContain(`1 message in the channel ${CHANNEL}, 30 minutes ago`);
    expect(outsideOf(t).map((name) => t.kept.get(name)?.split(" ")[0])).toEqual(["0", "0"]);
    t.stop.abort();
    await t.ended;
  });

  it("says of no channel that people outside read it, and keeps nothing of it: a colleague without a linked account is told from no visitor (ADR-0373)", async () => {
    const t = await standing({ writers: told, beats: true });
    const say = (id: number, author: Record<string, unknown>) =>
      t.event("MESSAGE_CREATE", typed({ id: idAt(id), author, ...named }));
    await say(9000, stranger);
    await say(8000, nova);
    expect(t.lines(0)[0]).toContain(
      `A mention in the channel ${CHANNEL} at Discord, from the account ${NOVA} (@nova in the console, no supervisor of yours), `,
    );
    expect([...t.kept.keys()].filter((name) => name.startsWith("out:c:"))).toEqual([]);
    t.stop.abort();
    await t.ended;
  });

  it("tells the runner that somebody outside wrote of whoever the console knows nobody for, a member of another too, and of no member and no bot (ADR-0373)", async () => {
    const THERE = "600000000000000071";
    const t = await standing({
      writers: (accounts) =>
        told(accounts).map((one) =>
          one.account === THERE
            ? {
                ...one,
                elsewhere: [
                  {
                    at: "a.example",
                    member: { login: "kim", kind: "person", administrator: false },
                  },
                ],
              }
            : one,
        ),
      beats: true,
    });
    t.host.writerWords = () =>
      [STRANGER, OTHER].map((writer) => ({ writer, how: "now" as const, at: 0 }));
    const authors = [
      nova,
      stranger,
      { id: OTHER, username: "a build bot", bot: true },
      { id: THERE, bot: false },
    ];
    for (const [nth, author] of authors.entries()) {
      await t.event("MESSAGE_CREATE", typed({ id: idAt(9000 - nth * 1000), author, ...named }));
      await t.pass(MINUTE);
    }
    expect(t.raised.map((wake) => outsideIn(wake).length)).toEqual([0, 1, 0, 1]);
    t.stop.abort();
    await t.ended;
  });

  it("wakes as it always did where the console says nothing of who wrote", async () => {
    // It is told the accounts of no server; it knows no such question.
    for (const over of [{ writers: () => [] }, {}]) {
      const t = await standing(over);
      await t.event("MESSAGE_CREATE", typed({ author: stranger, ...named }));
      expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt()}`]);
      expect(outsideOf(t)).toEqual([]);
      t.stop.abort();
      await t.ended;
    }
  });

  it("wakes at once where the account wrote within the hour, once the writer is done, and by the account's word of a writer", async () => {
    const t = await standing({ writers: told, beats: true });
    // The account writes in the channel: what is said to it there next wakes it at once.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(9000), author: { id: BOT, bot: true }, content: "Here." }),
    );
    await t.event("MESSAGE_CREATE", typed({ id: idAt(8000), author: stranger, ...named }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(7000), author: stranger, ...named }));
    // Not before the writer was quiet for a while: two messages, one wake.
    expect(t.raised).toHaveLength(0);
    await t.pass(15_000);
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(7000)}`]);
    // A direct message of theirs is of another place, and waits for the hand-over.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(6000), author: stranger, channel_id: DIRECT, guild_id: undefined }),
    );
    await t.pass(15_000);
    expect(t.raised).toHaveLength(1);
    // Until the account says that it takes this writer at once.
    t.host.writerWords = () => [{ writer: STRANGER, how: "now", at: 0 }];
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(5000), author: stranger, channel_id: DIRECT, guild_id: undefined }),
    );
    await t.pass(15_000);
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(7000)}`, `discord:${DIRECT}`]);
    t.stop.abort();
    await t.ended;
  });

  it("wakes at once for a bot of nobody's three times within the hour where the account answers it, and gathers what it writes on", async () => {
    const helper = { id: OTHER, username: "a helper", bot: true };
    const t = await standing({ writers: told, beats: true });
    for (let turn = 0; turn < 6; turn += 1) {
      await t.event(
        "MESSAGE_CREATE",
        typed({ id: idAt(9000 - turn * 1000), author: { id: BOT, bot: true }, content: "Thanks." }),
      );
      await t.event(
        "MESSAGE_CREATE",
        typed({ id: idAt(8500 - turn * 1000), author: helper, ...named }),
      );
      await t.pass(MINUTE);
    }
    expect(keysOf(t)).toEqual([8500, 7500, 6500].map((id) => `discord:${CHANNEL}:${idAt(id)}`));
    // The rest is handed over in one wake, which says how to take it otherwise.
    await t.pass(25 * MINUTE);
    expect(keysOf(t).slice(3)).toEqual(["discord:outside"]);
    expect(t.lines(3)[1]).toContain(
      `the account ${OTHER} through an app (no member the console knows), 3 messages`,
    );
    t.stop.abort();
    await t.ended;
  });

  it("hands over what a stranger typed without a character the console takes in no text, and a file alone by its mark", async () => {
    const t = await standing({ writers: told, beats: true });
    // A family joined by U+200D, which stays one picture, and a space of no width, which hides.
    await t.event(
      "MESSAGE_CREATE",
      typed({
        id: idAt(9000),
        author: stranger,
        ...named,
        content: `<@${BOT}> hello \u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200B`,
      }),
    );
    // A file with no word typed beside it.
    await t.event(
      "MESSAGE_CREATE",
      typed({
        id: idAt(8000),
        author: stranger,
        channel_id: DIRECT,
        guild_id: undefined,
        content: "",
        attachments: [
          { id: "900000000000000001", filename: "plan.pdf", content_type: "application/pdf" },
        ],
      }),
    );
    await t.pass(30 * MINUTE);
    expect(keysOf(t)).toEqual(["discord:outside"]);
    const lines = t.lines(0);
    expect(
      restRunnerWakeSchema.safeParse({
        kind: "wake",
        source: "messenger",
        key: "discord:outside",
        text: lines.join("\n"),
      }).success,
    ).toBe(true);
    expect(lines).toContain(`> <@${BOT}> hello \u{1F468}\u200D\u{1F469}\u200D\u{1F467}`);
    expect(lines).toContain("> [file plan.pdf (900000000000000001), not carried in this wake]");
    t.stop.abort();
    await t.ended;
  });

  it("after a while in which nothing listened, wakes for what a supervisor said though someone outside wrote after them, and gathers the other", async () => {
    for (const off of [false, true]) {
      const all = {
        [CHANNEL]: [
          typed({ id: idAt(2 * HOUR), ...named, content: `<@${BOT}> stop the release` }),
          typed({ id: idAt(2 * HOUR - MINUTE), author: stranger, ...named }),
        ],
      };
      const t = begin({
        writers: told,
        beats: true,
        kept: new Map([[KEPT_LISTENED, String(AT - 3 * HOUR)]]),
        rest: discordOf(() => all),
      });
      t.host.writerWords = () => (off ? [{ writer: STRANGER, how: "off", at: 0 }] : []);
      await stand(
        t,
        serverOf({
          channels: [{ id: CHANNEL, type: 0, last_message_id: idAt(2 * HOUR - MINUTE) }],
        }),
      );
      for (let pass = 0; pass < 4; pass += 1) {
        await t.pass(16 * MINUTE);
      }
      // The supervisor's message wakes, whoever wrote last there.
      expect(keysOf(t)).toEqual(
        off
          ? [`discord:${CHANNEL}:${idAt(2 * HOUR)}`]
          : [`discord:${CHANNEL}:${idAt(2 * HOUR)}`, "discord:outside"],
      );
      expect(t.lines(0).join("\n")).toContain("stop the release");
      // And the runner's line says what became of each, by its count.
      expect(gapLines(t)).toEqual([
        off
          ? "1 wake raised, 1 message left by the account's word of who wrote"
          : "1 wake raised, 1 message gathered by who wrote, for the hand-over",
      ]);
      if (!off) {
        expect(t.lines(1).join("\n")).toContain(
          `the account ${STRANGER} (no member the console knows), 1 message in the channel ${CHANNEL}`,
        );
      }
      t.stop.abort();
      await t.ended;
    }
  });

  it("after such a while, gathers every message someone outside wrote in a place, and says no wake raised for them", async () => {
    const all = {
      [DIRECT]: [1, 2, 3, 4, 5].map((n) =>
        typed({
          id: idAt(2 * HOUR - n * MINUTE),
          author: stranger,
          channel_id: DIRECT,
          guild_id: undefined,
          content: `Question ${n}`,
        }),
      ),
    };
    const t = begin({
      writers: told,
      beats: true,
      kept: new Map([
        [KEPT_LISTENED, String(AT - 3 * HOUR)],
        // A direct conversation the source heard in before: Discord lists a bot none.
        [`direct:${DIRECT}`, idAt(4 * HOUR)],
      ]),
      rest: discordOf(() => all),
    });
    await stand(t);
    for (let pass = 0; pass < 4; pass += 1) {
      await t.pass(16 * MINUTE);
    }
    expect(keysOf(t)).toEqual(["discord:outside"]);
    const text = t.lines(0).join("\n");
    expect(text).toContain("Gathered from Discord: 5 messages of 1 writer said to you");
    expect(text).toContain("the first and the latest 2 of them here");
    for (const carried of ["Question 1", "Question 4", "Question 5"]) {
      expect(text).toContain(`> ${carried}`);
    }
    expect(gapLines(t)).toEqual([
      "0 wakes raised, 5 messages gathered by who wrote, for the hand-over",
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("after such a while, wakes for what a supervisor said however many wrote after them, and counts every one of those", async () => {
    const asked: number[] = [];
    // As many as a read holds the words of, more, about as many as it reads, and more than
    // those: the first is not read then, and the hand-over says that there was more.
    for (const many of [20, 60, GAP_SAID - 2, GAP_SAID + 30]) {
      const all = {
        [CHANNEL]: [
          typed({ id: idAt(2 * HOUR), ...named, content: `<@${BOT}> stop the release` }),
          ...Array.from({ length: many }, (_, n) =>
            typed({
              id: idAt(2 * HOUR - (n + 1) * 1000),
              author: {
                id: `600000000000001${String(n).padStart(3, "0")}`,
                username: "x",
                bot: false,
              },
              ...named,
            }),
          ),
        ],
      };
      const t = begin({
        writers: told,
        beats: true,
        kept: new Map([[KEPT_LISTENED, String(AT - 3 * HOUR)]]),
        rest: discordOf(() => all),
      });
      await stand(
        t,
        serverOf({
          channels: [{ id: CHANNEL, type: 0, last_message_id: idAt(2 * HOUR - many * 1000) }],
        }),
      );
      for (let pass = 0; pass < 4; pass += 1) {
        await t.pass(16 * MINUTE);
      }
      if (many > GAP_SAID) {
        expect(keysOf(t)).toEqual(["discord:outside"]);
        expect(t.lines(0)[0]).toContain(`${GAP_SAID} messages of 150 writers or more said to you`);
        expect(t.lines(0)[1]).toBe(
          `# More was written than was read in the channel ${CHANNEL}, 2 hours ago. Read there: console agent messages discord:${CHANNEL} --limit 20`,
        );
        t.stop.abort();
        await t.ended;
        continue;
      }
      expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(2 * HOUR)}`, "discord:outside"]);
      expect(t.lines(0).join("\n")).toContain("stop the release");
      expect(t.lines(1).join("\n")).toContain(
        `Gathered from Discord: ${many} messages of ${many > 150 ? "150 writers or more" : `${many} writers`} said to you`,
      );
      expect(gapLines(t)).toEqual([
        `1 wake raised, ${many} messages gathered by who wrote, for the hand-over`,
      ]);
      asked.push(t.askedOf.length);
      t.stop.abort();
      await t.ended;
    }
    // The console is asked of all of them together, never of one after another.
    expect(Math.max(...asked)).toBeLessThan(5);
  });

  it("after such a while, counts what was written in it though a later message was heard before the read of it", async () => {
    const direct = { author: stranger, channel_id: DIRECT, guild_id: undefined };
    const sixth = typed({ ...direct, id: idAt(-1000), content: "Question 6" });
    const all = {
      [DIRECT]: [
        ...[1, 2, 3, 4, 5].map((n) =>
          typed({ ...direct, id: idAt(2 * HOUR - n * MINUTE), content: `Question ${n}` }),
        ),
        sixth,
      ],
    };
    // Discord answers the read of the conversation once the sixth was heard, and not before.
    let answers = (): void => undefined;
    const once = new Promise<void>((resolve) => {
      answers = resolve;
    });
    const reads = discordOf(() => all);
    const t = begin({
      writers: told,
      beats: true,
      kept: new Map([
        [KEPT_LISTENED, String(AT - 3 * HOUR)],
        [`direct:${DIRECT}`, idAt(4 * HOUR)],
      ]),
      rest: (asked) => {
        const answer = reads(asked);
        return answer === undefined ? undefined : { ...answer, once };
      },
    });
    await stand(t);
    await t.event("MESSAGE_CREATE", sixth);
    answers();
    for (let pass = 0; pass < 4; pass += 1) {
      await t.pass(16 * MINUTE);
    }
    expect(keysOf(t)).toEqual(["discord:outside"]);
    const text = t.lines(0).join("\n");
    expect(text).toContain("Gathered from Discord: 6 messages of 1 writer said to you");
    for (const carried of ["Question 1", "Question 5", "Question 6"]) {
      expect(text).toContain(`> ${carried}`);
    }
    t.stop.abort();
    await t.ended;
  });

  it("after such a while, counts as many of one writer's messages as a read reads, and says where more was written there", async () => {
    for (const [many, more] of [
      [30, false],
      [GAP_SAID + 20, true],
    ] as const) {
      const all = {
        [DIRECT]: Array.from({ length: many }, (_, n) =>
          typed({
            id: idAt(2 * HOUR - n * 1000),
            author: stranger,
            channel_id: DIRECT,
            guild_id: undefined,
            content: `Question ${n + 1}`,
          }),
        ),
      };
      const t = begin({
        writers: told,
        beats: true,
        kept: new Map([
          [KEPT_LISTENED, String(AT - 3 * HOUR)],
          [`direct:${DIRECT}`, idAt(4 * HOUR)],
        ]),
        rest: discordOf(() => all),
      });
      await stand(t);
      for (let pass = 0; pass < 4; pass += 1) {
        await t.pass(16 * MINUTE);
      }
      const read = Math.min(many, GAP_SAID);
      expect(keysOf(t)).toEqual(["discord:outside"]);
      const text = t.lines(0).join("\n");
      expect(text).toContain(`${read} messages in the direct conversation ${DIRECT}`);
      expect(text).toContain(`> Question ${many}`);
      expect(
        text.includes(
          `More was written than was read in the direct conversation ${DIRECT}, 2 hours ago. Read`,
        ),
      ).toBe(more);
      expect(gapLines(t)).toEqual([
        `0 wakes raised, ${read} messages gathered by who wrote, for the hand-over${more ? "; 1 longer than a sweep reads" : ""}`,
      ]);
      t.stop.abort();
      await t.ended;
    }
  });

  it("after such a while, raises one wake for what someone outside wrote where the account answered within the hour, and counts one", async () => {
    const all = {
      [DIRECT]: [9, 8, 7].map((minutes) =>
        typed({
          id: idAt(minutes * MINUTE),
          author: stranger,
          channel_id: DIRECT,
          guild_id: undefined,
          content: `Answer ${minutes}`,
        }),
      ),
    };
    const t = begin({
      writers: told,
      beats: true,
      kept: new Map([
        [KEPT_LISTENED, String(AT - 3 * HOUR)],
        [`direct:${DIRECT}`, idAt(4 * HOUR)],
        // The account wrote there ten minutes ago, as the run before this one kept it.
        [`out:o:${DIRECT}`, String(AT - 10 * MINUTE)],
      ]),
      rest: discordOf(() => all),
    });
    await stand(t);
    await t.pass(MINUTE);
    // Three messages that would each have woken at once: the latest wakes, and carries the others.
    expect(keysOf(t)).toEqual([`discord:${DIRECT}`]);
    const text = t.lines(0).join("\n");
    for (const carried of ["Answer 9", "Answer 8", "Answer 7"]) {
      expect(text).toContain(carried);
    }
    // One wake of the writer's twenty an hour, and of the day's hundred.
    expect(t.kept.get(`out:w:${STRANGER}`)).toMatch(/^[0-9]+ 3 1 [0-9]+:01 0 -$/);
    // And nothing of them waits: the wake carried all three.
    expect(t.kept.get(`out:p:${STRANGER}/${DIRECT}`)?.split(" ")[0]).toBe("0");
    expect(t.kept.get("out:day")).toMatch(/^[0-9]+ 3 1 0 0$/);
    expect(gapLines(t)).toEqual(["1 wake raised"]);
    t.stop.abort();
    await t.ended;
  });

  it("after such a while, raises a supervisor's message behind another's though the console does not answer who wrote it", async () => {
    // Whose message stands before the supervisor's: a member the runner heard lately, or nobody.
    const firsts = [
      { author: nova },
      { author: { id: OTHER, username: "deploys", bot: true }, webhook_id: OTHER },
    ];
    for (const first of firsts) {
      for (const back of [true, false]) {
        const all = {
          [CHANNEL]: [
            typed({ id: idAt(5 * MINUTE), ...first, ...named, content: `<@${BOT}> lunch?` }),
            typed({ id: idAt(4 * MINUTE), ...named, content: `<@${BOT}> stop the release` }),
            typed({ id: idAt(3 * MINUTE), author: stranger, ...named }),
          ],
        };
        const t = begin({
          // It answers again as it took the first wake, or says of nobody who they are.
          writers: (accounts) => {
            if (!back || t.raised.length === 0) {
              throw new TypeError("fetch failed");
            }
            return told(accounts);
          },
          beats: true,
          kept: new Map([[KEPT_LISTENED, String(AT - 6 * MINUTE)]]),
          rest: discordOf(() => all),
        });
        outsidersOf(t.host, DISCORD_OUTSIDE).stands(NOVA, "member");
        await stand(
          t,
          serverOf({ channels: [{ id: CHANNEL, type: 0, last_message_id: idAt(3 * MINUTE) }] }),
        );
        await t.pass(MINUTE);
        // The one the runner knows wakes, and then the supervisor's; where nobody says whose
        // that is, the latest of those it knows nothing of, which carries it.
        expect(keysOf(t)).toEqual([
          `discord:${CHANNEL}:${idAt(5 * MINUTE)}`,
          `discord:${CHANNEL}:${idAt((back ? 4 : 3) * MINUTE)}`,
        ]);
        expect(t.lines(1).join("\n")).toContain("stop the release");
        expect(gapLines(t)).toEqual([
          `2 wakes raised, 1 message gathered by who wrote, for the hand-over`,
        ]);
        // What the second wake carried waits no more.
        expect(outsideOf(t).filter((name) => !t.kept.get(name)?.startsWith("0 "))).toEqual(
          back ? [`out:p:${STRANGER}/${CHANNEL}`] : [],
        );
        t.stop.abort();
        await t.ended;
      }
    }
  });

  it("after such a while, wakes for what a member said in a channel the account answers in, and never for an outsider's that would not carry it", async () => {
    const all = {
      [CHANNEL]: [
        typed({ id: idAt(20 * MINUTE), ...named, content: `<@${BOT}> stop the release` }),
        ...Array.from({ length: 12 }, (_, n) =>
          typed({ id: idAt(19 * MINUTE - n * 1000), author: other, content: `talk ${n}` }),
        ),
        typed({ id: idAt(5 * MINUTE), author: stranger, ...named, content: `<@${BOT}> and me?` }),
      ],
    };
    const t = begin({
      writers: told,
      beats: true,
      kept: new Map([
        [KEPT_LISTENED, String(AT - 25 * MINUTE)],
        [`out:o:${CHANNEL}`, String(AT - 30 * MINUTE)],
      ]),
      rest: discordOf(() => all),
    });
    await stand(
      t,
      serverOf({ channels: [{ id: CHANNEL, type: 0, last_message_id: idAt(5 * MINUTE) }] }),
    );
    for (let pass = 0; pass < 4; pass += 1) {
      await t.pass(16 * MINUTE);
    }
    // What the others said to one another is handed over by the channel, as ever.
    expect(keysOf(t)).toEqual([
      `discord:${CHANNEL}:${idAt(20 * MINUTE)}`,
      "discord:outside",
      "discord:gathered",
    ]);
    expect(t.lines(0).join("\n")).toContain("stop the release");
    expect(t.lines(1).join("\n")).toContain("and me?");
    t.stop.abort();
    await t.ended;
  });

  it("hands over what someone wrote directly first in a runner started again too, by the direct conversations it keeps", async () => {
    const line = (at: number): string => `1 ${Array(4).fill(idAt(at)).join(" ")}`;
    const t = begin({
      writers: told,
      beats: true,
      kept: new Map([
        [KEPT_LISTENED, String(AT)],
        ["out:handed", String(AT - HOUR)],
        [`out:p:${OTHER}/${CHANNEL}`, line(50 * MINUTE)],
        [`out:p:${STRANGER}/${DIRECT}`, line(40 * MINUTE)],
        [`direct:${DIRECT}`, idAt(40 * MINUTE)],
      ]),
    });
    await stand(t);
    await t.pass(2 * MINUTE);
    expect(keysOf(t)).toEqual(["discord:outside"]);
    expect(t.lines(0)[1]).toContain(`the account ${STRANGER}, 1 message in the place ${DIRECT},`);
    expect(t.lines(0)[2]).toContain(`the account ${OTHER}, 1 message in the place ${CHANNEL},`);
    t.stop.abort();
    await t.ended;
  });

  it("raises, of what a hand-over of a channel found said to the agent, what a supervisor wrote though someone outside wrote after them", async () => {
    const all: Record<string, Record<string, unknown>[]> = { [CHANNEL]: [] };
    const t = await standing({
      writers: told,
      beats: true,
      listens: () => [place(CHANNEL, undefined, false, AT - HOUR)],
      rest: discordOf(() => all),
    });
    await t.pass(MINUTE);
    // Written in a channel the account follows: noted, and read at the interval.
    const first = typed({
      id: idAt(-MINUTE - 1000),
      author: { id: NOVA, bot: false },
      content: "Standup moved to ten.",
    });
    all[CHANNEL]?.push(first);
    await t.event("MESSAGE_CREATE", first);
    // Two that name the account, of which no event came.
    all[CHANNEL]?.push(
      typed({ id: idAt(-MINUTE - 2000), ...named, content: `<@${BOT}> stop the release` }),
      typed({ id: idAt(-MINUTE - 3000), author: stranger, ...named }),
    );
    await t.pass(60 * MINUTE);
    // The supervisor's wakes; the other's is counted, and waits for the hand-over of its own.
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(-MINUTE - 2000)}`]);
    expect(t.lines(0).join("\n")).toContain("stop the release");
    expect(t.kept.get(`out:p:${STRANGER}/${CHANNEL}`)).toBe(
      `1 ${idAt(-MINUTE - 3000)} ${idAt(-MINUTE - 3000)} ${idAt(-MINUTE - 3000)} ${idAt(-MINUTE - 3000)}`,
    );
    t.stop.abort();
    await t.ended;
  });

  it("raises, of what a hand-over of a channel found, a supervisor's message behind a member's though the console does not answer who wrote it", async () => {
    const all: Record<string, Record<string, unknown>[]> = { [CHANNEL]: [] };
    let away = false;
    const t = await standing({
      writers: (accounts) => {
        if (away && t.raised.length === 0) {
          throw new TypeError("fetch failed");
        }
        return told(accounts);
      },
      beats: true,
      listens: () => [place(CHANNEL, undefined, false, AT - HOUR)],
      rest: discordOf(() => all),
    });
    await t.pass(MINUTE);
    const first = typed({ id: idAt(-MINUTE - 1000), author: other, content: "Ten o'clock." });
    all[CHANNEL]?.push(first);
    await t.event("MESSAGE_CREATE", first);
    // Two that name the account, of which no event came.
    all[CHANNEL]?.push(
      typed({ id: idAt(-MINUTE - 2000), author: nova, ...named, content: `<@${BOT}> lunch?` }),
      typed({ id: idAt(-MINUTE - 3000), ...named, content: `<@${BOT}> stop the release` }),
    );
    away = true;
    for (let pass = 0; pass < 8 && t.raised.length === 0; pass += 1) {
      outsidersOf(t.host, DISCORD_OUTSIDE).stands(NOVA, "member");
      await t.pass(9 * MINUTE);
    }
    expect(keysOf(t)).toEqual([
      `discord:${CHANNEL}:${idAt(-MINUTE - 2000)}`,
      `discord:${CHANNEL}:${idAt(-MINUTE - 3000)}`,
    ]);
    expect(t.lines(1).join("\n")).toContain("stop the release");
    t.stop.abort();
    await t.ended;
  });

  it("keeps what someone outside said to the account for the hand-over where a member's wake of the channel did not carry it", async () => {
    const all: Record<string, Record<string, unknown>[]> = { [CHANNEL]: [] };
    const t = await standing({ writers: told, beats: true, rest: discordOf(() => all) });
    const say = async (message: Record<string, unknown>): Promise<void> => {
      all[CHANNEL]?.push(message);
      await t.event("MESSAGE_CREATE", message);
    };
    await say(
      typed({
        id: idAt(60_000),
        author: stranger,
        ...named,
        content: `<@${BOT}> I found a leak of your keys`,
      }),
    );
    for (let line = 0; line < 12; line += 1) {
      await say(typed({ id: idAt(50_000 - line), author: other, content: `talk ${line}` }));
    }
    await say(typed({ id: idAt(1000), author: nova, ...named, content: `<@${BOT}> lunch?` }));
    // The member's wake carries the last ten of the thirteen before it: the mention stands
    // before them, and waits on.
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(1000)}`]);
    expect(t.lines(0).join("\n")).toContain("talk 11");
    expect(t.lines(0).join("\n")).not.toContain("leak");
    expect(t.kept.get(`out:p:${STRANGER}/${CHANNEL}`)).toBe(
      `1 ${idAt(60_000)} ${idAt(60_000)} ${idAt(60_000)} ${idAt(60_000)}`,
    );
    await t.pass(31 * MINUTE);
    expect(keysOf(t).slice(1)).toEqual(["discord:outside"]);
    expect(t.lines(1).join("\n")).toContain("I found a leak of your keys");
    t.stop.abort();
    await t.ended;
  });

  it("lets go of what someone outside wrote where a member's wake of the place carried it, and raises no wake of its own for it", async () => {
    const all: Record<string, Record<string, unknown>[]> = { [CHANNEL]: [] };
    const t = await standing({ writers: told, beats: true, rest: discordOf(() => all) });
    const say = async (message: Record<string, unknown>): Promise<void> => {
      all[CHANNEL]?.push(message);
      await t.event("MESSAGE_CREATE", message);
    };
    await say(
      typed({ id: idAt(60_000), author: stranger, ...named, content: `<@${BOT}> Is it green?` }),
    );
    await say(typed({ id: idAt(50_000), author: nova, ...named, content: `<@${BOT}> lunch?` }));
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(50_000)}`]);
    expect(t.lines(0).join("\n")).toContain("Is it green?");
    expect(t.kept.get(`out:p:${STRANGER}/${CHANNEL}`)).toBe(
      `0 - ${idAt(60_000)} ${idAt(60_000)} ${idAt(60_000)}`,
    );

    // The account writes there, and what the same writer says next would wake at once, once
    // they are done: before that, a member's wake carries it.
    await say(typed({ id: idAt(40_000), author: { id: BOT, bot: true }, content: "Here." }));
    await say(
      typed({ id: idAt(30_000), author: stranger, ...named, content: `<@${BOT}> Can you look?` }),
    );
    await say(typed({ id: idAt(20_000), author: nova, ...named, content: `<@${BOT}> and now?` }));
    expect(keysOf(t).slice(1)).toEqual([`discord:${CHANNEL}:${idAt(20_000)}`]);
    expect(t.lines(1).join("\n")).toContain("Can you look?");
    await t.pass(31 * MINUTE);
    // No wake of the writer's own after it, and nothing to hand over: it counted as none.
    expect(t.raised).toHaveLength(2);
    expect(t.kept.get(`out:w:${STRANGER}`)).toMatch(/^[0-9]+ 2 0 - 0 -$/);
    t.stop.abort();
    await t.ended;
  });

  it("keeps what waits in a channel where the account posts something of its own, and lets it go in a direct conversation", async () => {
    const t = await standing({ writers: told, beats: true });
    await t.event("MESSAGE_CREATE", typed({ id: idAt(60_000), author: stranger, ...named }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(50_000), author: other, ...named }));
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(45_000), author: stranger, channel_id: DIRECT, guild_id: undefined }),
    );
    // A word of the account's own in each: in the channel it may answer nobody who wrote.
    await t.event(
      "MESSAGE_CREATE",
      typed({
        id: idAt(40_000),
        author: { id: BOT, bot: true },
        content: "The nightly build is green.",
      }),
    );
    await t.event(
      "MESSAGE_CREATE",
      typed({
        id: idAt(39_000),
        author: { id: BOT, bot: true },
        channel_id: DIRECT,
        guild_id: undefined,
        content: "Yes, I am.",
      }),
    );
    expect(outsideOf(t).map((name) => `${name} ${t.kept.get(name)?.split(" ")[0]}`)).toEqual([
      `out:p:${STRANGER}/${CHANNEL} 1`,
      `out:p:${OTHER}/${CHANNEL} 1`,
      `out:p:${STRANGER}/${DIRECT} 0`,
    ]);
    await t.pass(31 * MINUTE);
    expect(keysOf(t)).toEqual(["discord:outside"]);
    const text = t.lines(0).join("\n");
    expect(text).toContain("2 messages of 2 writers");
    expect(text).not.toContain(DIRECT);
    t.stop.abort();
    await t.ended;
  });

  it("takes a supervisor as one wherever they write, where the bot is in two servers", async () => {
    // The console is told the accounts of both, and knows the supervisor by the first alone.
    const t = begin({ writers: toldOf([SERVER, SERVER2]), beats: true });
    await stand(t, serverOf(), [SERVER, SERVER2]);
    await t.event("GUILD_CREATE", second());
    t.host.writerWords = () => [{ writer: TOM, how: "off", at: 0 }];
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(60_000), channel_id: CHANNEL2, guild_id: SERVER2, ...named }),
    );
    await t.event("MESSAGE_CREATE", typed({ id: idAt(50_000), ...named }));
    // No word holds against a supervisor, in either server, and each wake says who wrote.
    expect(keysOf(t)).toEqual([
      `discord:${CHANNEL2}:${idAt(60_000)}`,
      `discord:${CHANNEL}:${idAt(50_000)}`,
    ]);
    expect(t.lines(0)[0]).toContain("(@tom in the console, a supervisor of yours: your manager)");
    expect(t.lines(1)[0]).toContain("(@tom in the console, a supervisor of yours: your manager)");
    expect(outsideOf(t)).toEqual([]);
    expect(t.kept.has(`out:w:${TOM}`)).toBe(false);
    // Asked as an account of the server it was written in first, then of the other.
    expect(t.askedOf[0]).toEqual([
      { workspace: SERVER2, account: TOM },
      { workspace: SERVER, account: TOM },
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("bounds who writes in a server the console is told nothing of, where it is told of another the bot is in", async () => {
    const t = begin({ writers: toldOf([SERVER]), beats: true });
    await stand(t, serverOf(), [SERVER, SERVER2]);
    await t.event("GUILD_CREATE", second());
    for (let sent = 0; sent < 5; sent += 1) {
      await t.event(
        "MESSAGE_CREATE",
        typed({
          id: idAt(60_000 - sent),
          channel_id: CHANNEL2,
          guild_id: SERVER2,
          author: stranger,
          ...named,
        }),
      );
    }
    // Nobody's in the server the console knows the accounts of: outside, wherever they write.
    expect(t.raised).toHaveLength(0);
    expect(t.kept.get(`out:p:${STRANGER}/${CHANNEL2}`)?.split(" ")[0]).toBe("5");
    // A member of the console who writes there wakes it as ever.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(50_000), channel_id: CHANNEL2, guild_id: SERVER2, author: nova, ...named }),
    );
    expect(keysOf(t)).toEqual([`discord:${CHANNEL2}:${idAt(50_000)}`]);
    expect(t.lines(0)[0]).toContain("(@nova in the console, no supervisor of yours)");
    t.stop.abort();
    await t.ended;
  });

  it("leaves what waits for a turn's end to the next runner's hand-over where this one is killed", async () => {
    const t = await standing({ writers: told, beats: true });
    t.host.atWork = () => true;
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(9000), author: { id: BOT, bot: true }, content: "Here." }),
    );
    await t.event("MESSAGE_CREATE", typed({ id: idAt(8000), author: stranger, ...named }));
    await t.pass(8 * MINUTE);
    expect(t.raised).toHaveLength(0);
    // Kept, and not in memory alone: one message waits, held until its wake went up.
    expect(t.kept.get(`out:p:${STRANGER}/${CHANNEL}`)).toBe(
      `1 ${idAt(8000)} ${idAt(8000)} ${idAt(8000)} ${idAt(8000)}`,
    );
    // The machine's file, as the power goes: the runner after it hands the message over.
    const later = begin({
      writers: told,
      beats: true,
      kept: new Map(t.kept),
      now: AT + 9 * MINUTE,
    });
    await stand(later);
    await later.pass(31 * MINUTE);
    expect(keysOf(later)).toEqual(["discord:outside"]);
    expect(later.lines(0).join("\n")).toContain(
      `the account ${STRANGER}, 1 message in the place ${CHANNEL}`,
    );
    later.stop.abort();
    await later.ended;
    t.stop.abort();
    await t.ended;
  });

  it("raises at once what waits for its writer to be done where the source ends", async () => {
    const t = await standing({ writers: told, beats: true });
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(9000), author: { id: BOT, bot: true }, content: "Here." }),
    );
    await t.event("MESSAGE_CREATE", typed({ id: idAt(8000), author: stranger, ...named }));
    expect(t.raised).toHaveLength(0);
    t.stop.abort();
    await t.ended;
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(8000)}`]);
  });

  it("wakes as it did for what a webhook posted, which is nobody's account", async () => {
    const hook = { id: STRANGER, username: "deploys", bot: true };
    const all = {
      [CHANNEL]: [
        typed({
          id: idAt(2 * HOUR),
          author: hook,
          webhook_id: STRANGER,
          ...named,
          content: `<@${BOT}> the deploy failed`,
        }),
      ],
    };
    // Read after a while in which nothing listened, and heard as an event.
    const t = begin({
      writers: told,
      beats: true,
      kept: new Map([[KEPT_LISTENED, String(AT - 3 * HOUR)]]),
      rest: discordOf(() => all),
    });
    await stand(
      t,
      serverOf({ channels: [{ id: CHANNEL, type: 0, last_message_id: idAt(2 * HOUR) }] }),
    );
    await t.pass(MINUTE);
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(2 * HOUR)}`]);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-2 * MINUTE), author: hook, webhook_id: STRANGER, ...named }),
    );
    expect(keysOf(t)).toHaveLength(2);
    // Asked of nobody, counted nowhere.
    expect(t.askedOf.flat().some((one) => one.account === STRANGER)).toBe(false);
    expect([...t.kept.keys()].filter((name) => name.startsWith("out:"))).toEqual([]);
    t.stop.abort();
    await t.ended;
  });

  it("gathers, and never leaves, what a writer the account takes not at all says while the console does not answer", async () => {
    let answers = false;
    const t = await standing({
      writers: (accounts) => {
        if (!answers) {
          throw new TypeError("fetch failed");
        }
        return told(accounts);
      },
      beats: true,
    });
    t.host.writerWords = () => [{ writer: TOM, how: "off", at: 0 }];
    // The account's supervisor, of whom it said --off, while the console is away.
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000), ...named, content: "Stop." }));
    expect(t.raised).toHaveLength(0);
    expect(t.kept.get(`out:p:${TOM}/${CHANNEL}`)).toBe(
      `1 ${idAt(9000)} ${idAt(9000)} ${idAt(9000)} ${idAt(9000)}`,
    );
    expect(t.kept.get(`out:w:${TOM}`)).toMatch(/^[0-9]+ 0 0 - 0 -$/);
    // Handed over at the interval, once the console is there again.
    answers = true;
    await t.pass(31 * MINUTE);
    expect(keysOf(t)).toEqual(["discord:outside"]);
    expect(t.lines(0).join("\n")).toContain("Stop.");
    t.stop.abort();
    await t.ended;
  });

  it("leaves what a writer the account takes not at all says, and wakes for its supervisor whatever it said", async () => {
    const t = await standing({ writers: told });
    t.host.writerWords = () => [
      { writer: STRANGER, how: "off", at: 0 },
      { writer: TOM, how: "off", at: 0 },
    ];
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000), author: stranger, ...named }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(8000), ...named }));
    expect(keysOf(t)).toEqual([`discord:${CHANNEL}:${idAt(8000)}`]);
    expect(outsideOf(t)).toEqual([]);
    expect(t.kept.get(`out:w:${STRANGER}`)).toMatch(new RegExp(` 1 ${idAt(9000)}$`));
    t.stop.abort();
    await t.ended;
  });
});
