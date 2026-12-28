import { describe, expect, it } from "vitest";
import { BOT, CHANNEL, DIRECT, NOVA, SERVER, TOM } from "./testing/discord.js";
import { idAt, typed } from "./testing/discord-frames.js";
import { standing } from "./testing/discord-source.js";
import type { WakeAccount, WakeWriter } from "./types.js";

// The `discord` wake source: who wrote decides whether what is said to the account wakes it
// at once (ADR-0354). At Discord whoever is no member of the console is outside it. Nobody
// here is anyone: the ids and the words are the tests' own.

const MINUTE = 60_000;
const STRANGER = "600000000000000009";
const stranger = { id: STRANGER, username: "someone", bot: false };
const named = { mentions: [{ id: BOT }] };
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
      `1 ${idAt(6000)} ${idAt(6000)} ${idAt(6000)}`,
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
      `# the account ${STRANGER}, outside the console, 1 message in the direct conversation ${DIRECT}, 30 minutes ago. Read there: console agent messages discord:${DIRECT}`,
    );
    expect(lines.filter((line) => line === "> Are you there?")).toHaveLength(2);
    expect(lines.join("\n")).toContain(`1 message in the channel ${CHANNEL}, 30 minutes ago`);
    expect(outsideOf(t).map((name) => t.kept.get(name)?.split(" ")[0])).toEqual(["0", "0"]);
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
