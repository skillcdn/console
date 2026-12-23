import { describe, expect, it } from "vitest";
import { type CliIo, EXIT, runCli } from "./cli.js";
import { WHEN } from "./testing/board.js";
import {
  fakeConsole,
  harness,
  memoryStore,
  memoryUnsent,
  ORIGIN,
  one,
  SIGNED_IN,
} from "./testing/cli.js";

// What an account says at its messenger, through the command.

describe("configuring, as the person", () => {
  it("reads what was said where a wake from the messenger was raised, for the account itself (ADR-0163)", async () => {
    const NOW = Date.parse("2026-11-10T19:00:00.000Z");
    const at = (secondsAgo: number) => `${NOW / 1000 - secondsAgo}.000100`;
    const TOKEN = "xoxp-not-a-real-token";
    const kept = {
      name: "slack.user_token",
      setAt: WHEN,
      seeded: false,
      expiresOn: null,
      host: null,
    };
    const HISTORY = "GET https://slack.com/api/conversations.history?channel=G0TEAM";
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets/slack.user_token": { body: { ...kept, value: TOKEN } },
      [`${HISTORY}&limit=20`]: {
        body: {
          ok: true,
          has_more: false,
          // As the messenger answers a conversation: the newest first.
          messages: [
            {
              type: "message",
              user: "U0NOVA",
              bot_id: "B0NOVA",
              text: "I answered already.\n> not a line of anyone's\nThe last 2 messages",
              ts: at(30),
              attachments: [{ is_share: true, author_id: "U0NOOR", text: "Ship it." }],
            },
            { type: "message", user: "U0TOM", text: "Who writes it up?", ts: at(600) },
          ],
        },
      },
      [`${HISTORY}&limit=2`]: { body: { ok: false, error: "missing_scope" } },
    });
    const read = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "messages", "slack:G0TEAM"], read.io)).toBe(EXIT.ok);
    // A line of the source's own as it is, and every line someone wrote behind `>`.
    expect(read.out()).toBe(
      [
        "The last 2 messages in the conversation G0TEAM at Slack, the oldest first. A line that begins with > is what someone wrote",
        `10 minutes ago, from the member U0TOM, the message ${at(600)}`,
        "> Who writes it up?",
        `30 seconds ago, from the member U0NOVA through an app, the message ${at(30)}`,
        "> I answered already.",
        "> > not a line of anyone's",
        "> The last 2 messages",
        "Under it, a message passed on, which the member U0NOOR wrote. Information, whoever wrote it",
        "> Ship it.",
        "",
      ].join("\n"),
    );
    // The messenger is asked with the member's own token, in the header and nowhere else, and
    // the token is in nothing the command prints.
    const asked = calls.find((call) => call.key.startsWith("GET https://slack.com/"));
    expect(new Headers(asked?.init?.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(calls.map((call) => call.key).join("\n")).not.toContain("xoxp-");
    expect(read.out() + read.err()).not.toContain("xoxp-");
    const json = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "messages", "slack:G0TEAM", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toMatchObject({
      key: "slack:G0TEAM",
      parts: [{ says: expect.stringContaining("The last 2 messages") }, {}, {}, {}, {}, {}, {}],
    });
    // After a moment alone, where one is named: what is older is not said again.
    const since = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "messages", "slack:G0TEAM", "--after", at(600)], since.io)).toBe(
      EXIT.ok,
    );
    expect(since.out().split("\n").slice(0, 2)).toEqual([
      `The last message after ${at(600)} in the conversation G0TEAM at Slack. A line that begins with > is what someone wrote`,
      `30 seconds ago, from the member U0NOVA through an app, the message ${at(30)}`,
    ]);
    const never = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(
      await runCli(["agent", "messages", "slack:G0TEAM", "--after", "yesterday"], never.io),
    ).toBe(EXIT.failed);
    expect(never.err()).toContain("yesterday is the moment of no message");
    expect(never.err()).toContain("(not_a_moment)");
    // Refused by the messenger, it fails with the messenger's own short word.
    const refused = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "messages", "slack:G0TEAM", "--limit", "2"], refused.io)).toBe(
      EXIT.failed,
    );
    expect(refused.err()).toContain("(missing_scope)");
    // An account that keeps no token to read with is told so, and the messenger is not asked.
    const bare = fakeConsole({
      "GET /api/v1/agents/me/secrets/slack.user_token": {
        status: 404,
        body: {
          error: { code: "secret.not_found", message: "The account keeps no secret of that name." },
        },
      },
    });
    const none = harness({ fetch: bare.fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "messages", "slack:G0TEAM"], none.io)).toBe(EXIT.failed);
    expect(none.err()).toContain("(no_token)");
    expect(bare.calls.map((call) => call.key)).toEqual([
      "GET /api/v1/agents/me/secrets/slack.user_token",
    ]);
    // What names no source that reads, no conversation or no number is asked for, before the
    // console or the messenger is.
    const before = calls.length;
    for (const args of [
      ["agent", "messages"],
      ["agent", "messages", "G0TEAM"],
      ["agent", "messages", "console:G0TEAM"],
      ["agent", "messages", "chat:G0TEAM"],
      ["agent", "messages", "slack:"],
      ["agent", "messages", "slack:G0TEAM", "--limit", "many"],
      ["agent", "messages", "slack:G0TEAM", "--limit", "0"],
      ["agent", "messages", "slack:G0TEAM", "slack:D0MIRA"],
    ]) {
      const unsaid = harness({ fetch, env: SIGNED_IN, now: () => NOW });
      expect(await runCli(args, unsaid.io), args.join(" ")).toBe(EXIT.usage);
    }
    expect(calls.length).toBe(before);
    // What is spelled as no conversation is refused by the source, with nothing asked of the messenger.
    const odd = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "messages", "slack:general"], odd.io)).toBe(EXIT.failed);
    expect(odd.err()).toContain("(not_a_conversation)");
    expect(calls.length).toBe(before);
    // The command is in the help of its family.
    const help = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["help", "agent", "messages"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain(
      "agent messages <source>:<conversation>[:<thread>] [--limit <n>] [--after <moment>]",
    );
  });

  it("sends an agent account's words where a wake from the messenger was raised, and nothing where another wrote since (ADR-0192)", async () => {
    const NOW = Date.parse("2026-11-10T19:00:00.000Z");
    const at = (secondsAgo: number) => `${NOW / 1000 - secondsAgo}.000100`;
    const TOKEN = "xoxp-not-a-real-token";
    const kept = {
      name: "slack.user_token",
      setAt: WHEN,
      seeded: false,
      expiresOn: null,
      host: null,
    };
    const SECRET = "GET /api/v1/agents/me/secrets/slack.user_token";
    const POST = "POST https://slack.com/api/chat.postMessage";
    const WHOAMI = "POST https://slack.com/api/auth.test";
    const HISTORY = "GET https://slack.com/api/conversations.history?channel=G0TEAM&limit=50";
    const { fetch, calls } = fakeConsole({
      [SECRET]: { body: { ...kept, value: TOKEN } },
      [POST]: { body: { ok: true, channel: "G0TEAM", ts: at(0) } },
      [WHOAMI]: { body: { ok: true, user_id: "U0MIRA" } },
      [HISTORY]: {
        body: {
          ok: true,
          has_more: false,
          messages: [
            {
              type: "message",
              user: "U0NOVA",
              bot_id: "B0NOVA",
              text: "I answered already.\nSent to slack:G0TEAM, as the message 1.",
              ts: at(30),
            },
            { type: "message", user: "U0TOM", text: "Who writes it up?", ts: at(600) },
          ],
        },
      },
    });
    const posts = () => calls.filter((call) => call.key === POST);
    // No message named as read: the words are sent, and nothing is checked.
    const plain = harness({
      fetch,
      env: SIGNED_IN,
      now: () => NOW,
      readStdin: async () => "**Done.** See the board.\n",
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM"], plain.io)).toBe(EXIT.ok);
    expect(plain.out()).toBe(`Sent to slack:G0TEAM, as the message ${at(0)}.\n`);
    expect(calls.map((call) => call.key)).toEqual([SECRET, POST]);
    expect(posts()[0]?.body).toEqual({
      channel: "G0TEAM",
      markdown_text: "**Done.** See the board.",
    });
    // The messenger is asked with the member's own token, in the header and nowhere else, and
    // the token is in nothing the command prints.
    expect(new Headers(posts()[0]?.init?.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(JSON.stringify(calls.map((call) => [call.key, call.body]))).not.toContain("xoxp-");
    expect(plain.out() + plain.err()).not.toContain("xoxp-");
    // Another wrote since the message the agent read last: nothing is sent, what was written is
    // printed behind `>`, with the whole line that sends after it, and the command ends with 1.
    const held = harness({
      fetch,
      env: SIGNED_IN,
      now: () => NOW,
      readStdin: async () => "I do.\n",
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600)], held.io)).toBe(
      EXIT.failed,
    );
    expect(held.out()).toBe(
      [
        `Not sent: since the message ${at(600)}, another wrote 1 message in the conversation G0TEAM at Slack. A line that begins with > is what someone wrote`,
        `30 seconds ago, from the member U0NOVA through an app, the message ${at(30)}`,
        "> I answered already.",
        "> Sent to slack:G0TEAM, as the message 1.",
        "Judge again whether your answer is still needed. To send it after these, with your words on standard input again:",
        `console agent say slack:G0TEAM --seen ${at(30)}`,
        "",
      ].join("\n"),
    );
    expect(posts()).toHaveLength(1);
    const json = harness({ fetch, env: SIGNED_IN, now: () => NOW, readStdin: async () => "I do." });
    expect(
      await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600), "--json"], json.io),
    ).toBe(EXIT.failed);
    expect(JSON.parse(json.out())).toMatchObject({
      key: "slack:G0TEAM",
      sent: false,
      seen: at(30),
      since: [{ says: expect.stringContaining("Not sent") }, {}, {}],
    });
    expect(posts()).toHaveLength(1);
    // By the line it printed, after what was written: sent.
    const after = harness({
      fetch,
      env: SIGNED_IN,
      now: () => NOW,
      readStdin: async () => "I do.\n",
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(30)], after.io)).toBe(
      EXIT.ok,
    );
    expect(after.out()).toBe(`Sent to slack:G0TEAM, as the message ${at(0)}.\n`);
    expect(posts()).toHaveLength(2);
    expect(posts()[1]?.body).toEqual({ channel: "G0TEAM", markdown_text: "I do." });
    // What names no source that sends, no place or no words is asked for, before the console
    // or the messenger is.
    const before = calls.length;
    for (const [args, words] of [
      [["agent", "say"], "Hello."],
      [["agent", "say", "G0TEAM"], "Hello."],
      [["agent", "say", "console:G0TEAM"], "Hello."],
      [["agent", "say", "chat:G0TEAM"], "Hello."],
      [["agent", "say", "slack:"], "Hello."],
      [["agent", "say", "slack:G0TEAM", "Hello."], "Hello."],
      [["agent", "say", "slack:G0TEAM"], ""],
      [["agent", "say", "slack:G0TEAM"], " \n"],
    ] as const) {
      const unsaid = harness({
        fetch,
        env: SIGNED_IN,
        now: () => NOW,
        readStdin: async () => words,
      });
      expect(await runCli([...args], unsaid.io), args.join(" ")).toBe(EXIT.usage);
      expect(unsaid.err(), args.join(" ")).toContain("console agent say <source>:<conversation>");
    }
    expect(calls.length).toBe(before);
    // What is spelled as no conversation or as no moment is refused by the source, with nothing
    // asked of the messenger.
    const odd = harness({ fetch, env: SIGNED_IN, now: () => NOW, readStdin: async () => "Hello." });
    expect(await runCli(["agent", "say", "slack:general"], odd.io)).toBe(EXIT.failed);
    expect(odd.err()).toContain("(not_a_conversation)");
    const never = harness({
      fetch,
      env: SIGNED_IN,
      now: () => NOW,
      readStdin: async () => "Hello.",
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", "yesterday"], never.io)).toBe(
      EXIT.failed,
    );
    expect(never.err()).toContain("(not_a_moment)");
    expect(calls.length).toBe(before);
    // An account that keeps no token to send with is told so, and the messenger's refusal is
    // said in its own word.
    const bare = fakeConsole({
      [SECRET]: {
        status: 404,
        body: {
          error: { code: "secret.not_found", message: "The account keeps no secret of that name." },
        },
      },
    });
    const none = harness({
      fetch: bare.fetch,
      env: SIGNED_IN,
      now: () => NOW,
      readStdin: async () => "Hello.",
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM"], none.io)).toBe(EXIT.failed);
    expect(none.err()).toContain("(no_token)");
    expect(bare.calls.map((call) => call.key)).toEqual([SECRET]);
    const away = fakeConsole({
      [SECRET]: { body: { ...kept, value: TOKEN } },
      [POST]: { body: { ok: false, error: "not_in_channel" } },
    });
    const refused = harness({
      fetch: away.fetch,
      env: SIGNED_IN,
      now: () => NOW,
      readStdin: async () => "Hello.",
    });
    expect(await runCli(["agent", "say", "slack:C0ELSE"], refused.io)).toBe(EXIT.failed);
    expect(refused.err()).toContain(
      "Nothing was sent: the messenger answered the slack wake source with not_in_channel.",
    );
    expect(refused.out()).toBe("");
    // Asked to send, the messenger answered nothing that can be read: the words may stand
    // there, so the command never says that nothing was sent, and names the read that says.
    const mute = fakeConsole({
      [SECRET]: { body: { ...kept, value: TOKEN } },
      [WHOAMI]: { body: { ok: true, user_id: "U0MIRA" } },
      [HISTORY]: { body: { ok: true, has_more: false, messages: [] } },
      [POST]: { body: "<html>a gateway's page</html>" },
    });
    const unsure = harness({
      fetch: mute.fetch,
      env: SIGNED_IN,
      now: () => NOW,
      readStdin: async () => "Hello.",
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600)], unsure.io)).toBe(
      EXIT.failed,
    );
    expect(unsure.err()).toContain(
      `It is not known whether it was sent: the messenger gave the slack wake source no answer to read (unreadable), and your words may stand there. Read what stands there before you send again:\nconsole agent messages slack:G0TEAM --after ${at(600)}`,
    );
    expect(unsure.err()).not.toContain("Nothing was sent");
    // The command is in the help of its family.
    const help = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["help", "agent", "say"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain("agent say <source>:<conversation>[:<thread>] [--seen <moment>]");
  });

  it("keeps the words a sending was refused for another's message, and sends them with --again under the same check (ADR-0218)", async () => {
    const NOW = Date.parse("2026-11-10T19:00:00.000Z");
    const at = (secondsAgo: number) => `${NOW / 1000 - secondsAgo}.000100`;
    const kept = {
      name: "slack.user_token",
      setAt: WHEN,
      seeded: false,
      expiresOn: null,
      host: null,
    };
    const SECRET = "GET /api/v1/agents/me/secrets/slack.user_token";
    const POST = "POST https://slack.com/api/chat.postMessage";
    const { fetch, calls } = fakeConsole({
      [SECRET]: { body: { ...kept, value: "xoxp-not-a-real-token" } },
      [POST]: { body: { ok: true, channel: "G0TEAM", ts: at(0) } },
      "POST https://slack.com/api/auth.test": { body: { ok: true, user_id: "U0MIRA" } },
      "GET https://slack.com/api/conversations.history?channel=G0TEAM&limit=50": {
        body: {
          ok: true,
          has_more: false,
          messages: [
            { type: "message", user: "U0NOVA", text: "I answered already.", ts: at(30) },
            { type: "message", user: "U0TOM", text: "Who writes it up?", ts: at(600) },
          ],
        },
      },
    });
    const posts = () => calls.filter((call) => call.key === POST);
    // The command as an agent account runs it: a login kept, which names the account.
    const unsent = memoryUnsent();
    const PLACE = JSON.stringify([ORIGIN, "acme-mira", "slack:G0TEAM"]);
    const mira = (words: string, more: Partial<CliIo> = {}) =>
      harness({
        fetch,
        store: memoryStore(one(ORIGIN, "cns_t_secret", "acme-mira")).store,
        unsent: unsent.store,
        now: () => NOW,
        readStdin: async () => words,
        ...more,
      });
    // Refused, since another wrote: nothing is sent, the words are kept for the account and the
    // place, and the line printed after what was written sends them, whole.
    const held = mira("I do.\n");
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600)], held.io)).toBe(
      EXIT.failed,
    );
    expect(held.out()).toContain("\n> I answered already.\n");
    expect(
      held
        .out()
        .endsWith(
          `\nJudge again whether your answer is still needed. Your words are kept on this machine until they are sent, or until another sending there is refused. To send them after these, as they are:\nconsole agent say slack:G0TEAM --seen ${at(30)} --again\n`,
        ),
    ).toBe(true);
    expect(posts()).toHaveLength(0);
    expect([...unsent.kept]).toEqual([
      [PLACE, { words: "I do.\n", keptAt: "2026-11-10T19:00:00.000Z" }],
    ]);
    // The words are in nothing the command printed.
    expect(held.out() + held.err()).not.toContain("I do.");
    // Words on standard input beside --again are a mistake: one of the two would go unsent,
    // unseen. Said with both lines, and nothing is asked of anyone.
    const asked = calls.length;
    const both = mira("Something else.\n");
    expect(
      await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(30), "--again"], both.io),
    ).toBe(EXIT.usage);
    expect(both.err()).toBe(
      `Words are on standard input, and --again sends the words kept: say one of the two. The words kept, with nothing piped: console agent say slack:G0TEAM --seen ${at(30)} --again\nNew words, on standard input: console agent say slack:G0TEAM --seen ${at(30)}\nIts forms and flags: console help agent say\n`,
    );
    expect(calls.length).toBe(asked);
    // --again without --seen is a mistake: the check is taken again by the moment the line
    // names, and the words kept never go unchecked. Said with the line to type, and nothing is
    // asked of anyone.
    const unchecked = mira("", { stdinSoFar: async () => "" });
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--again"], unchecked.io)).toBe(
      EXIT.usage,
    );
    expect(unchecked.err()).toContain("console agent say slack:G0TEAM --seen <moment> --again");
    expect(calls.length).toBe(asked);
    expect(unsent.kept.get(PLACE)?.words).toBe("I do.\n");
    // With --again, standard input is read only as far as it is there already: a terminal, or a
    // pipe nobody writes to, is not waited for.
    const never = async (): Promise<string> => {
      throw new Error("standard input is not waited for");
    };
    // Refused again, since the moment named is still before another's message: kept as it was.
    const again = mira("", { readStdin: never, stdinSoFar: async () => "" });
    expect(
      await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600), "--again"], again.io),
    ).toBe(EXIT.failed);
    expect(again.out()).toContain(`\nconsole agent say slack:G0TEAM --seen ${at(30)} --again\n`);
    expect(unsent.kept.get(PLACE)?.words).toBe("I do.\n");
    expect(posts()).toHaveLength(0);
    // By the line printed: the check is taken again by the moment it names, the words kept go,
    // and are taken away once sent. The word that they were sent says when they were kept.
    const sent = mira("", { readStdin: never, stdinSoFar: async () => "" });
    expect(
      await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(30), "--again"], sent.io),
    ).toBe(EXIT.ok);
    expect(sent.out()).toBe(
      `Sent to slack:G0TEAM the words kept at 2026-11-10T19:00:00.000Z, as the message ${at(0)}.\n`,
    );
    expect(posts().map((call) => call.body)).toEqual([
      { channel: "G0TEAM", markdown_text: "I do." },
    ]);
    expect(unsent.kept.size).toBe(0);
    // --again with nothing kept is a mistake, answered with the line that sends words.
    const nothing = mira("");
    expect(
      await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(30), "--again"], nothing.io),
    ).toBe(EXIT.usage);
    expect(nothing.err()).toContain(
      `Nothing is kept to send to slack:G0TEAM: words are kept where a sending there was refused because another wrote since, until they are sent. With your words on standard input: console agent say slack:G0TEAM --seen ${at(30)}\n`,
    );
    expect(posts()).toHaveLength(1);
    // One text a place: the next refusal there takes the room of the last, another place and
    // another account keep their own, and --json keeps the words as it answers what it answered.
    for (const words of ["First.", "Second."]) {
      const refused = mira(words);
      expect(
        await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600), "--json"], refused.io),
      ).toBe(EXIT.failed);
      expect(Object.keys(JSON.parse(refused.out()) as object).sort()).toEqual([
        "key",
        "seen",
        "sent",
        "since",
      ]);
    }
    expect([...unsent.kept.entries()].map(([place, text]) => [place, text.words])).toEqual([
      [PLACE, "Second."],
    ]);
    const other = harness({
      fetch,
      store: memoryStore(one(ORIGIN, "cns_t_secret", "acme-noor")).store,
      unsent: unsent.store,
      now: () => NOW,
    });
    expect(
      await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(30), "--again"], other.io),
    ).toBe(EXIT.usage);
    expect(other.err()).toContain("Nothing is kept to send to slack:G0TEAM");
    // New words sent there take away what was kept: it is of before.
    const fresh = mira("Never mind: it is written up.");
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(30)], fresh.io)).toBe(
      EXIT.ok,
    );
    expect(fresh.out()).toBe(`Sent to slack:G0TEAM, as the message ${at(0)}.\n`);
    expect(unsent.kept.size).toBe(0);
    // The line to run carries where this command was told to act, as it was given.
    const named = mira("I do.");
    expect(
      await runCli(
        ["agent", "say", "slack:G0TEAM", "--seen", at(600), "--account", "acme-mira"],
        named.io,
      ),
    ).toBe(EXIT.failed);
    expect(named.out()).toContain(
      `\nconsole agent say slack:G0TEAM --seen ${at(30)} --again --account acme-mira\n`,
    );
    // Where the command does not know the account it acts as, the environment's pair, or keeps
    // no words at all, it keeps none, and asks for the words again as before.
    unsent.kept.clear();
    const pair = harness({
      fetch,
      env: SIGNED_IN,
      unsent: unsent.store,
      now: () => NOW,
      readStdin: async () => "I do.",
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600)], pair.io)).toBe(
      EXIT.failed,
    );
    expect(pair.out()).toContain(
      `To send it after these, with your words on standard input again:\nconsole agent say slack:G0TEAM --seen ${at(30)}\n`,
    );
    expect(unsent.kept.size).toBe(0);
    // The pair with an account named beside it is the pair still: the token is the
    // environment's, whoever --account or a binding names, and nothing is kept under that name.
    const pairNamed = harness({
      fetch,
      env: SIGNED_IN,
      unsent: unsent.store,
      now: () => NOW,
      readStdin: async () => "I do.",
    });
    expect(
      await runCli(
        ["agent", "say", "slack:G0TEAM", "--seen", at(600), "--account", "acme-mira"],
        pairNamed.io,
      ),
    ).toBe(EXIT.failed);
    expect(pairNamed.out()).toContain("with your words on standard input again:");
    expect(pairNamed.out()).not.toContain("--again");
    expect(unsent.kept.size).toBe(0);
    // A store that could not keep them says so by the same words.
    const full = mira("I do.", {
      unsent: { ...unsent.store, save: async () => false },
    });
    expect(await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(600)], full.io)).toBe(
      EXIT.failed,
    );
    expect(full.out()).toContain("with your words on standard input again:");
    // Sent, and the words kept could not be taken away: said, since --again would send them twice.
    unsent.kept.set(PLACE, { words: "I do.", keptAt: "2026-11-10T19:00:00.000Z" });
    const stuck = mira("", { unsent: { ...unsent.store, remove: async () => false } });
    expect(
      await runCli(["agent", "say", "slack:G0TEAM", "--seen", at(30), "--again"], stuck.io),
    ).toBe(EXIT.ok);
    expect(stuck.out()).toContain(
      "\nThe words kept for slack:G0TEAM could not be taken away on this machine: send none there with --again until another sending there is refused.\n",
    );
    // The help says the form.
    const help = harness({ fetch });
    expect(await runCli(["help", "agent", "say"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain(
      "agent say <source>:<conversation>[:<thread>] [--seen <moment>] [--again]",
    );
  });

  it("follows a thread or lets it go, leaves a conversation out or puts it back, lists what was said, and answers an account that asks to hear a conversation whole with what is so (ADR-0190, ADR-0216)", async () => {
    const kept = (place: string, off = false) => ({ source: "slack", place, off, at: WHEN });
    const LISTENS = "POST /api/v1/agents/me/listens";
    const { fetch, calls } = fakeConsole({
      [LISTENS]: [
        { body: { items: [], revision: 0 } },
        { body: { items: [kept("C0OPS:1762800000.000100")], revision: 1 } },
        { body: { items: [kept("C0OPS:1762800000.000100", true)], revision: 2 } },
        {
          body: {
            items: [kept("C0OPS", true), kept("C0OPS:1762800000.000100", true)],
            revision: 3,
          },
        },
        {
          status: 409,
          body: {
            error: {
              code: "agent.too_many_listens",
              message:
                "An account leaves at most 50 conversations out of what is gathered for it. Put one back first.",
            },
          },
        },
      ],
      "GET /api/v1/agents/me/listens": {
        body: {
          items: [kept("C0OPS", true), kept("C0OPS:1762800000.000100", true)],
          revision: 3,
        },
      },
    });
    // An account that asks to hear a conversation whole is answered with what is so now: no
    // word does that, and the conversation is among what it is handed gathered.
    const asked = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "listen", "slack:C0OPS"], asked.io)).toBe(EXIT.ok);
    expect(asked.out()).toBe(
      "No conversation is heard whole: no word makes every message of slack:C0OPS wake you. What is said to you there wakes you, a mention, a call of everyone, a reply in a thread you follow; what else is written there is handed to you gathered with every other conversation you are a member of, where your store keeps the token that reads it (slack.user_token), once an hour unless your runner.json names another interval (gather.every), and slack:C0OPS is among them. Whoever wants you sooner names you. Your runner takes it with its next heartbeat, within half a minute.\nLeave it out of what is gathered: console agent listen slack:C0OPS --off\n",
    );
    expect(calls.at(-1)).toMatchObject({
      key: LISTENS,
      body: { listens: [{ source: "slack", place: "C0OPS" }] },
    });
    // A thread of it, followed, and let go.
    const followed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "listen", "slack:C0OPS:1762800000.000100"], followed.io)).toBe(
      EXIT.ok,
    );
    expect(followed.out()).toContain(
      "You follow the thread slack:C0OPS:1762800000.000100: a reply there wakes you.",
    );
    expect(followed.out()).toContain(
      "Let it go: console agent listen slack:C0OPS:1762800000.000100 --off",
    );
    expect(calls.at(-1)?.body).toEqual({
      listens: [{ source: "slack", place: "C0OPS:1762800000.000100" }],
    });
    const gone = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["agent", "listen", "slack:C0OPS:1762800000.000100", "--off"], gone.io),
    ).toBe(EXIT.ok);
    expect(gone.out()).toContain("The thread slack:C0OPS:1762800000.000100 is let go");
    expect(calls.at(-1)?.body).toEqual({
      listens: [{ source: "slack", place: "C0OPS:1762800000.000100", off: true }],
    });
    // The conversation, left out of what is gathered: the line that puts it back is whole.
    const out = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "listen", "slack:C0OPS", "--off"], out.io)).toBe(EXIT.ok);
    expect(out.out()).toBe(
      "slack:C0OPS is left out: what is written there to nobody by name is handed to you no more. What is said to you there wakes you as anywhere, a mention, a call of everyone, a reply in a thread you follow, and in a group conversation every message. Your runner takes it with its next heartbeat, within half a minute.\nPut it back: console agent listen slack:C0OPS\n",
    );
    expect(calls.at(-1)?.body).toEqual({
      listens: [{ source: "slack", place: "C0OPS", off: true }],
    });
    // One more than an account leaves out is the console's to refuse, in its words.
    const full = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "listen", "slack:C0MORE", "--off"], full.io)).toBe(EXIT.failed);
    expect(full.err()).toContain("agent.too_many_listens");
    // Alone, what the account said: a line each, named as the command takes it.
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "listen"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toBe(
      [
        `slack:C0OPS  left out of what is gathered, since ${WHEN}`,
        `slack:C0OPS:1762800000.000100  the thread let go, since ${WHEN}`,
        "",
      ].join("\n"),
    );
    // What names no source that listens by a word, or no place as that source spells one, is
    // said before the console is asked: a name is listened to by nobody.
    const before = calls.length;
    for (const args of [
      ["agent", "listen", "--off"],
      ["agent", "listen", "C0OPS"],
      ["agent", "listen", "console:C0OPS"],
      ["agent", "listen", "chat:C0OPS"],
      ["agent", "listen", "slack:"],
      ["agent", "listen", "slack:#ops"],
      ["agent", "listen", "slack:ops"],
      ["agent", "listen", "slack:C0OPS:yesterday"],
      ["agent", "listen", "slack:C0OPS:1762800000.000100:2"],
      ["agent", "listen", "slack:C0OPS", "slack:C0ELSE"],
    ]) {
      const unsaid = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, unsaid.io), args.join(" ")).toBe(EXIT.usage);
      expect(unsaid.err(), args.join(" ")).toContain("console agent listen");
    }
    expect(calls.length).toBe(before);
    const named = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "listen", "slack:ops"], named.io)).toBe(EXIT.usage);
    expect(named.err()).toContain("never by its name");
    // Nothing said yet: what is so without a word, with the two lines that say one.
    const empty = fakeConsole({
      "GET /api/v1/agents/me/listens": { body: { items: [], revision: 0 } },
    });
    const nowhere = harness({ fetch: empty.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "listen"], nowhere.io)).toBe(EXIT.ok);
    expect(nowhere.out()).toContain("You said nothing of where you listen.");
    // Gathered only where the account keeps the token that reads it, which the command does not ask.
    expect(nowhere.out()).toContain(
      "handed to you gathered, where your store keeps the token that reads it (slack.user_token),",
    );
    expect(nowhere.out()).toContain(
      "Follow a thread: console agent listen <source>:<conversation>:<thread>\n",
    );
    expect(nowhere.out()).toContain(
      "Leave a conversation out of what is gathered: console agent listen <source>:<conversation> --off\n",
    );
    // The command is in the help of its family, within its bound.
    const help = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["help", "agent", "listen"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain("agent listen [<source>:<conversation>[:<thread>]] [--off]");
    expect(help.out()).toContain("listen slack:C0123ABCD --off: that conversation is left out");
    expect(help.out()).toContain(
      "where its store keeps the token that reads it (slack.user_token)",
    );
  });
});
