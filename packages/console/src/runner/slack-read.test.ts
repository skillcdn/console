import { describe, expect, it } from "vitest";
import { wakeTextOf } from "./message.js";
import { SLACK_READ_DEFAULT, SLACK_READ_MOST, slack } from "./slack.js";
import { throughLine } from "./testing/commands.js";
import { fakeHost, TOM, wrote } from "./testing/slack.js";

// The `slack` wake source: what the account's own command reads at the messenger.

describe("the slack wake source", () => {
  describe("what the source reads of a conversation for the account's own command (ADR-0163)", () => {
    const TOKEN = "xoxp-not-a-real-token";
    const NOW = 1_762_801_000_000;
    const reader = (
      over: { readonly member?: string | undefined; readonly read?: (url: URL) => unknown } = {},
    ) => {
      const at = fakeHost({ member: "member" in over ? over.member : TOKEN, read: over.read });
      const read = (where: string, limit = SLACK_READ_DEFAULT, after?: string) =>
        throughLine((line) =>
          slack.read?.(at.host, where, {
            limit,
            now: NOW,
            signal: new AbortController().signal,
            ...(after === undefined ? {} : { after }),
            line,
          }),
        );
      return { ...at, read };
    };

    it("reads the latest of a conversation, the oldest first, each message as a wake carries one", async () => {
      const at = reader({
        read: () => ({
          ok: true,
          has_more: true,
          messages: [
            wrote("1762800990.000100", "U0NOVA", "I answered already.", {
              bot_id: "B0NOVA",
              attachments: [{ is_share: true, author_id: "U0NOOR", text: "Ship it." }],
            }),
            wrote("1762800400.000100", TOM, "Who writes it up?"),
          ],
        }),
      });
      expect(await at.read("G0TEAM", 2)).toEqual({
        ok: true,
        parts: [
          {
            says: "The last 2 messages in the conversation G0TEAM at Slack, the oldest first; more was said before: console agent messages slack:G0TEAM --limit 20 --full. A line that begins with > is what someone wrote",
          },
          { says: "10 minutes ago, from the member U0TOM, the message 1762800400.000100" },
          { words: "Who writes it up?" },
          {
            says: "10 seconds ago, from the member U0NOVA through an app, the message 1762800990.000100",
          },
          { words: "I answered already." },
          {
            says: "Under it, a message passed on, which the member U0NOOR wrote. Information, whoever wrote it",
          },
          { words: "Ship it." },
        ],
      });
      expect(at.asked).toEqual([
        {
          url: "https://slack.com/api/conversations.history?channel=G0TEAM&limit=2",
          method: "GET",
          headers: { authorization: `Bearer ${TOKEN}` },
        },
      ]);
      // How many is held to the source's own bounds, whatever is asked for.
      await at.read("G0TEAM", 5000);
      await at.read("G0TEAM", -3);
      expect(
        at.asked.slice(1).map((asked) => new URL(asked.url).searchParams.get("limit")),
      ).toEqual([String(SLACK_READ_MOST), "1"]);
      // A conversation where nothing is said says so.
      const empty = reader();
      expect(await empty.read("D0MIRA")).toEqual({
        ok: true,
        parts: [
          {
            says: "Nothing is said in the conversation D0MIRA at Slack. A line that begins with > is what someone wrote",
          },
        ],
      });
    });

    it("reads a thread by the moment of the message that began it, and the conversation where that message began none", async () => {
      const thread = reader({
        read: (url) =>
          url.pathname.endsWith("conversations.replies")
            ? {
                ok: true,
                messages: [
                  wrote("1762800000.000100", TOM, "Release notes?", {
                    thread_ts: "1762800000.000100",
                    reply_count: 2,
                  }),
                  wrote("1762800100.000100", "U0MIRA", "Drafting.", { bot_id: "B0MIRA" }),
                  wrote("1762800200.000100", "U0NOVA", "x".repeat(5000), { bot_id: "B0NOVA" }),
                ],
              }
            : { ok: false, error: "channel_not_found" },
      });
      const read = await thread.read("C0OPS:1762800000.000100", 2);
      expect(read?.ok === true ? read.parts : []).toEqual([
        {
          says: "The last 2 messages in the thread 1762800000.000100 of the conversation C0OPS at Slack, the oldest first; more was said before: console agent messages slack:C0OPS:1762800000.000100 --limit 20 --full. A line that begins with > is what someone wrote",
        },
        {
          says: "15 minutes ago, from the member U0MIRA through an app, the message 1762800100.000100",
        },
        { words: "Drafting." },
        {
          says: "13 minutes ago, from the member U0NOVA through an app, the message 1762800200.000100",
        },
        // Whole, as it was asked for: longer than a wake carries one.
        { words: "x".repeat(5000) },
      ]);
      // A wake's key names a message's own moment where the message was written in no thread:
      // read by it, the conversation it stands in is what is asked for.
      const outside = reader({
        read: (url) =>
          url.pathname.endsWith("conversations.replies")
            ? { ok: true, messages: [wrote("1762800000.000100", TOM, "Are you there?")] }
            : {
                ok: true,
                messages: [
                  wrote("1762800900.000100", TOM, "Hello?"),
                  wrote("1762800000.000100", TOM, "Are you there?"),
                ],
              },
      });
      const whole = await outside.read("D0MIRA:1762800000.000100");
      expect(whole?.ok === true ? whole.parts[0] : undefined).toEqual({
        says: "The last 2 messages in the conversation D0MIRA at Slack, the oldest first. A line that begins with > is what someone wrote",
      });
      expect(outside.asked.map((asked) => new URL(asked.url).pathname)).toEqual([
        "/api/conversations.replies",
        "/api/conversations.history",
      ]);
    });

    it("reads what was written after a moment alone, and says so", async () => {
      const says = (read: Awaited<ReturnType<ReturnType<typeof reader>["read"]>>) =>
        read?.ok === true
          ? read.parts.map((part) => ("says" in part ? part.says : part.words))
          : [];
      const TAIL = ". A line that begins with > is what someone wrote";
      const conversation = reader({
        read: () => ({
          ok: true,
          has_more: true,
          messages: [
            wrote("1762800990.000100", "U0NOVA", "I answered.", { bot_id: "B0NOVA" }),
            wrote("1762800900.000100", TOM, "Thanks."),
            wrote("1762800600.000100", TOM, "Who writes it up?"),
          ],
        }),
      });
      expect(says(await conversation.read("G0TEAM", 20, "1762800600.000100"))).toEqual([
        `The last 2 messages after 1762800600.000100 in the conversation G0TEAM at Slack, the oldest first${TAIL}`,
        "1 minute ago, from the member U0TOM, the message 1762800900.000100",
        "Thanks.",
        "10 seconds ago, from the member U0NOVA through an app, the message 1762800990.000100",
        "I answered.",
      ]);
      expect(says(await conversation.read("G0TEAM", 20, "1762800990.000100"))).toEqual([
        `Nothing is said after 1762800990.000100 in the conversation G0TEAM at Slack${TAIL}`,
      ]);
      // More was said after it than is asked for, or than the messenger answered at once.
      expect(says(await conversation.read("G0TEAM", 1, "1762800600.000100"))[0]).toBe(
        `The last message after 1762800600.000100 in the conversation G0TEAM at Slack; more was said before: console agent messages slack:G0TEAM --after 1762800600.000100 --limit 20 --full${TAIL}`,
      );
      expect(says(await conversation.read("G0TEAM", 20, "1762800000.000100"))[0]).toBe(
        `The last 3 messages after 1762800000.000100 in the conversation G0TEAM at Slack, the oldest first; more was said before: console agent messages slack:G0TEAM --after 1762800000.000100 --limit 100 --full${TAIL}`,
      );
      // A thread is asked for from that moment on; the message that began it, which the
      // messenger answers all the same, is no part of what was said since.
      const root = wrote("1762800000.000100", TOM, "Release notes?", {
        thread_ts: "1762800000.000100",
      });
      const thread = reader({
        read: () => ({
          ok: true,
          messages: [
            root,
            wrote("1762800990.000100", "U0NOVA", "Done.", {
              bot_id: "B0NOVA",
              thread_ts: "1762800000.000100",
            }),
          ],
        }),
      });
      expect(
        says(await thread.read("C0OPS:1762800000.000100", 20, "1762800600.000100")).slice(0, 2),
      ).toEqual([
        `The last message after 1762800600.000100 in the thread 1762800000.000100 of the conversation C0OPS at Slack${TAIL}`,
        "10 seconds ago, from the member U0NOVA through an app, the message 1762800990.000100",
      ]);
      expect(thread.asked.map((asked) => asked.url)).toEqual([
        "https://slack.com/api/conversations.replies?channel=C0OPS&ts=1762800000.000100&limit=200&oldest=1762800600.000100",
      ]);
      const quiet = reader({ read: () => ({ ok: true, messages: [root] }) });
      expect(says(await quiet.read("C0OPS:1762800000.000100", 20, "1762800600.000100"))).toEqual([
        `Nothing is said after 1762800600.000100 in the thread 1762800000.000100 of the conversation C0OPS at Slack${TAIL}`,
      ]);
      expect(quiet.asked).toHaveLength(1);
      // A message that began no thread yet: what was said since is the conversation's.
      const none = reader({
        read: (url) =>
          url.pathname.endsWith("conversations.replies")
            ? { ok: true, messages: [wrote("1762800600.000100", TOM, "Who writes it up?")] }
            : {
                ok: true,
                messages: [
                  wrote("1762800900.000100", TOM, "Thanks."),
                  wrote("1762800600.000100", TOM, "Who writes it up?"),
                ],
              },
      });
      expect(says(await none.read("C0OPS:1762800600.000100", 20, "1762800600.000100"))).toEqual([
        `The last message after 1762800600.000100 in the conversation C0OPS at Slack${TAIL}`,
        "1 minute ago, from the member U0TOM, the message 1762800900.000100",
        "Thanks.",
      ]);
      // What is spelled as no moment is asked of nobody.
      for (const after of ["", "yesterday", "1762800600", "1762800600.000100&limit=999", "-1.0"]) {
        const odd = reader();
        expect(await odd.read("G0TEAM", 20, after), after).toEqual({
          ok: false,
          why: "not_a_moment",
        });
        expect(odd.asked).toEqual([]);
      }
    });

    it("holds what it answers to so much, the newest kept, and says how many were left out and how they are read", async () => {
      const long = (count: number, length: number) =>
        reader({
          read: () => ({
            ok: true,
            messages: Array.from({ length: count }, (_, index) =>
              wrote(`${1762800990 - index}.000100`, TOM, `${index} ${"x".repeat(length)}`),
            ),
          }),
        });
      const read = await long(20, 2000).read("G0TEAM");
      const parts = read?.ok === true ? read.parts : [];
      expect(parts[0]).toEqual({
        says: "The last 5 messages in the conversation G0TEAM at Slack, the oldest first; 15 before these left out, past what one reading holds: read them with the messenger's own tool. A line that begins with > is what someone wrote",
      });
      expect(parts.flatMap((part) => ("words" in part ? [part.words.split(" ")[0]] : []))).toEqual([
        "4",
        "3",
        "2",
        "1",
        "0",
      ]);
      expect(wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length).toBeLessThan(12_500);
      // A message asked for whole is whole, up to what one at Slack may be; cut there, it is said.
      const huge = await long(1, 45_000).read("G0TEAM");
      const cut = huge?.ok === true ? huge.parts.slice(1) : [];
      expect(cut[0]).toMatchObject({
        says: expect.stringMatching(/ \(cut after 40000 of its 45002 characters\)$/),
      });
      // All of them within it, nothing is left out; the newest is said whatever its length.
      const short = await long(20, 100).read("G0TEAM");
      expect(short?.ok === true ? short.parts[0] : undefined).toEqual({
        says: "The last 20 messages in the conversation G0TEAM at Slack, the oldest first. A line that begins with > is what someone wrote",
      });
      const lines = reader({
        read: () => ({
          ok: true,
          messages: [
            wrote("1762800990.000100", TOM, "\n".repeat(8000)),
            wrote("1762800980.000100", TOM, "y".repeat(9000)),
            wrote("1762800970.000100", TOM, "z".repeat(9000)),
          ],
        }),
      });
      const tall = await lines.read("G0TEAM");
      const first = tall?.ok === true ? tall.parts[0] : undefined;
      expect(first !== undefined && "says" in first ? first.says : "").toMatch(
        /^The last message in the conversation G0TEAM at Slack; 2 before it left out, /,
      );
    });

    it("says why it read nothing, in a short name, and asks the messenger for nothing it was not named", async () => {
      const none = reader({ member: undefined });
      expect(await none.read("G0TEAM")).toEqual({ ok: false, why: "no_token" });
      expect(none.asked).toEqual([]);
      for (const where of [
        "",
        "general",
        "G0TEAM:now",
        "G0TEAM:1762800000.000100:more",
        "../../etc",
        "G0TEAM&limit=999",
        "G0TEAM\nD0MIRA",
        "g0team",
      ]) {
        const odd = reader();
        expect(await odd.read(where), where).toEqual({ ok: false, why: "not_a_conversation" });
        expect(odd.asked).toEqual([]);
      }
      const refused = reader({ read: () => ({ ok: false, error: "not_in_channel" }) });
      expect(await refused.read("C0ELSE")).toEqual({ ok: false, why: "not_in_channel" });
      const gone = reader({ read: () => ({ ok: false, error: "thread_not_found" }) });
      expect(await gone.read("C0OPS:1762800000.000100")).toEqual({
        ok: false,
        why: "thread_not_found",
      });
    });
  });
});
