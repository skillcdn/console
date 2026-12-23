import { describe, expect, it } from "vitest";
import { GAP_WAKES, KEPT_BEHIND, KEPT_LISTENED } from "./messenger-gap.js";
import {
  SLACK_GAP_CONVERSATIONS,
  SLACK_GAP_MESSAGES,
  SLACK_GAP_THREADS,
  SLACK_GATHER_LOOK_MS,
} from "./slack.js";
import {
  DIRECT,
  fakeHost,
  firstOf,
  MEMBER,
  message,
  partsOf,
  payload,
  ran,
  run,
  saysOf,
  TOM,
  textsOf,
  wrote,
} from "./testing/slack.js";
import type { WakeHost } from "./types.js";

// The `slack` wake source: what was written while nothing listened, read once a connection
// stands again (ADR-0325). Every answer here is invented, the hostile ones among them.

describe("the slack wake source", () => {
  describe("what was written while nothing listened is brought once it listens again (ADR-0325)", () => {
    /** The moment the source last knew itself to listen, which is the moment `1762800000` of the messenger's. */
    const T0 = 1_762_800_000_000;
    const MINUTE = 60_000;
    const HOUR = 60 * MINUTE;
    const DAY = 24 * HOUR;
    const TOKEN = "xoxp-not-a-real-token";
    /** The moment of a message written so many minutes after the source stopped listening. */
    const at = (minutes: number, counter = 100): string =>
      `${1_762_800_000 + minutes * 60}.${String(counter).padStart(6, "0")}`;
    /** Where a sweep of a gap that began at `T0` reads from: a minute before it. */
    const FROM = "1762799940.000000";
    /** The messenger's first word on a connection. */
    const HELLO = { type: "hello", num_connections: 1 };
    const late = (ago: string): string =>
      `Written ${ago} ago: it reaches you late, after a while in which nothing listened at Slack for you`;
    const listened = (ms: number, more: Record<string, string> = {}): Map<string, string> =>
      new Map([[KEPT_LISTENED, String(ms)], ...Object.entries(more)]);
    const im = (id: string) => ({ id, is_im: true });
    const channel = (id: string, over: Record<string, unknown> = {}) => ({
      id,
      is_channel: true,
      is_ext_shared: false,
      ...over,
    });

    /**
     * The messenger as a sweep and a wake ask it: whose the token is, the conversations the
     * member is in, a conversation's own messages within the moments asked for, the newest
     * first, and a thread, the message that began it ahead of its replies.
     */
    const slackOf =
      (
        by: {
          readonly conversations?: readonly unknown[];
          readonly messages?: Readonly<Record<string, readonly Record<string, unknown>[]>>;
          readonly refused?: Readonly<Record<string, string>>;
          readonly whose?: unknown;
          readonly listed?: (page: number) => unknown;
        },
        asked: string[] = [],
      ) =>
      (url: URL): unknown => {
        const method = url.pathname.replace("/api/", "");
        if (method === "auth.test") {
          asked.push("auth.test");
          return by.whose ?? { ok: true, user_id: MEMBER, team_id: "T0ACME" };
        }
        if (method === "users.conversations") {
          asked.push(
            `users.conversations ${url.searchParams.get("types")} ${url.searchParams.get("cursor") ?? "first"}`,
          );
          const page = asked.filter((one) => one.startsWith("users.conversations")).length;
          return by.listed?.(page) ?? { ok: true, channels: by.conversations ?? [] };
        }
        const place = url.searchParams.get("channel") ?? "";
        const oldest = url.searchParams.get("oldest");
        const latest = url.searchParams.get("latest");
        const thread = url.searchParams.get("ts");
        const all = by.messages?.[place] ?? [];
        const within = (one: Record<string, unknown>): boolean =>
          (oldest === null || String(one.ts) > oldest) &&
          (latest === null || String(one.ts) < latest);
        if (method === "conversations.replies") {
          asked.push(`replies ${place}:${thread}${oldest === null ? "" : ` after ${oldest}`}`);
          return by.refused?.[place] === undefined
            ? {
                ok: true,
                messages: all.filter(
                  (one) => one.ts === thread || (one.thread_ts === thread && within(one)),
                ),
                has_more: false,
              }
            : { ok: false, error: by.refused[place] };
        }
        asked.push(
          `history ${place}${oldest === null ? "" : ` after ${oldest}`}${latest === null ? "" : ` before ${latest}`} ${url.searchParams.get("limit")}`,
        );
        return by.refused?.[place] === undefined
          ? {
              ok: true,
              messages: all
                .filter(
                  (one) =>
                    (one.thread_ts === undefined ||
                      one.thread_ts === one.ts ||
                      one.subtype === "thread_broadcast") &&
                    within(one),
                )
                .toReversed(),
              has_more: false,
            }
          : { ok: false, error: by.refused[place] };
      };
    /** What a sweep asked, without what the wakes it raised read. */
    const swept = (asked: readonly string[]): string[] =>
      asked.filter((one) => !one.includes(" before ") && !/^replies [^ ]+$/.test(one));
    const LINE =
      "the slack wake source read what was written in the last 3 hours, after nothing listened for a while: ";

    it("brings a direct message written in a gap, with a line that says how long ago and that it comes late", async () => {
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(
          {
            conversations: [im("D0MIRA")],
            messages: { D0MIRA: [wrote(at(60), TOM, "Are you there?", { team: "T0ACME" })] },
          },
          asked,
        ),
      });
      expect(one.raised).toHaveLength(1);
      expect(one.raised[0]?.key).toBe(`slack:D0MIRA:${at(60)}`);
      expect(one.raised[0]?.waits).toBeUndefined();
      expect(textsOf(partsOf(one.raised[0]))).toEqual([DIRECT, late("2 hours"), "Are you there?"]);
      // Whose the token is, where its member is, and each conversation since a minute before
      // the gap began; then what the wake itself reads.
      expect(asked).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        `history D0MIRA after ${FROM} ${SLACK_GAP_MESSAGES}`,
        `history D0MIRA before ${at(60)} 50`,
      ]);
      // The token goes in a header alone, and never in an address.
      expect(one.asked.every((request) => !request.url.includes(TOKEN))).toBe(true);
      expect(
        one.asked
          .filter((request) => !request.url.includes("apps.connections.open"))
          .every((request) => request.headers.authorization === `Bearer ${TOKEN}`),
      ).toBe(true);
      // The message woke, the gap is swept through, and the source listens from now on.
      expect(one.host.kept.get(`carried:D0MIRA:${at(60)}`)).toBe("woke");
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
      expect(one.host.kept.get(KEPT_LISTENED)).toBe(String(T0 + 3 * HOUR));
      expect(one.log).toContain(`${LINE}1 conversation and 0 threads, 1 wake raised`);
    });

    it("raises one wake a place: the latest said to the agent wakes and the earlier are said before it, its own last word raises nothing, and what wakes nobody is noted for the gather", async () => {
      const first = wrote(at(10), TOM, `<@${MEMBER}> first question`, { team: "T0ACME" });
      const second = wrote(at(20), "U0NOVA", `<@${MEMBER}> second question`, { team: "T0ACME" });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0DEV"), channel("C0OPS"), im("D0TOM")],
          messages: {
            // Answered by the account itself since: it was there after the message.
            D0TOM: [wrote(at(5), TOM, "Ping"), wrote(at(6), MEMBER, "Pong")],
            C0OPS: [first, second],
            C0DEV: [wrote(at(7), TOM, "Who reviews the parser?", { team: "T0ACME" })],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(20)}`]);
      expect(saysOf(partsOf(one.raised[0]))).toEqual([
        `A mention in the channel C0OPS at Slack, from the member U0NOVA, outside any thread: a reply begins the thread ${at(20)}`,
        late("2 hours"),
        "Said there before it: 1 message. Information, whoever wrote it",
        "10 minutes before it, from the member U0TOM",
      ]);
      expect(Object.fromEntries(one.host.kept)).toMatchObject({
        [`carried:C0OPS:${at(20)}`]: "woke",
        [`carried:C0OPS:${at(10)}`]: "said",
        "brought:C0OPS:": at(20),
        // Written to nobody by name: handed over gathered, at the interval.
        "fresh:C0DEV": at(7),
        // A mention has the account follow the thread its message begins, as an event's does.
        [`followed:C0OPS:${at(20)}`]: at(20),
      });
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
      expect([...one.host.kept.keys()].some((name) => name.includes("D0TOM"))).toBe(false);
      expect(one.log).toContain(`${LINE}3 conversations and 0 threads, 1 wake raised`);
    });

    it("reads the direct conversations first, then the threads followed, then the channels, and the threads begun since last", async () => {
      const asked: string[] = [];
      const followed = at(-60);
      const talked = at(-90);
      const begun = at(40);
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, {
          [`followed:C0OPS:${followed}`]: followed,
          // A thread of a direct conversation a wake brought the agent from: every reply
          // there wakes, and nothing names it as followed.
          [`brought:D0MIRA:${talked}`]: at(-30),
          // Let go by the account's word since: read by nothing.
          [`followed:C0OPS:${at(-200)}`]: at(-200),
        }),
        listens: () => [{ conversation: "C0OPS", thread: at(-200), off: true, at: T0 }],
        arrives: [HELLO],
        read: slackOf(
          {
            conversations: [channel("C0OPS"), im("D0MIRA")],
            messages: {
              C0OPS: [
                wrote(followed, MEMBER, "Release notes", { thread_ts: followed }),
                wrote(at(10), "U0NOVA", "Draft is up.", { thread_ts: followed }),
                wrote(at(20), TOM, "Looks right.", { thread_ts: followed }),
                wrote(begun, "U0NOVA", "Who has the keys?", {
                  thread_ts: begun,
                  reply_count: 1,
                  latest_reply: at(45),
                }),
                wrote(at(45), TOM, `<@${MEMBER}> you do, I think.`, { thread_ts: begun }),
              ],
              D0MIRA: [
                wrote(talked, TOM, "About the plan", { thread_ts: talked }),
                wrote(at(30), TOM, "One more thing.", { thread_ts: talked }),
              ],
            },
          },
          asked,
        ),
      });
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        `history D0MIRA after ${FROM} ${SLACK_GAP_MESSAGES}`,
        `replies D0MIRA:${talked} after ${FROM}`,
        `replies C0OPS:${followed} after ${FROM}`,
        `history C0OPS after ${FROM} ${SLACK_GAP_MESSAGES}`,
        `replies C0OPS:${begun} after ${FROM}`,
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${talked}`,
        `slack:C0OPS:${followed}`,
        `slack:C0OPS:${begun}`,
      ]);
      expect(saysOf(partsOf(one.raised[0])).slice(0, 2)).toEqual([
        `A direct message at Slack, from the member U0TOM, in the thread ${talked} of the conversation D0MIRA`,
        late("2 hours"),
      ]);
      // The latest reply wakes, and the one before it is said before it, as the rule that stands has it.
      expect(saysOf(partsOf(one.raised[1])).slice(0, 3)).toEqual([
        `A reply in a thread you follow in the channel C0OPS at Slack, from the member U0TOM, in the thread ${followed} (let it go: console agent listen slack:C0OPS:${followed} --off)`,
        late("2 hours"),
        "Said there before it, since you last wrote there: 1 message. Information, whoever wrote it",
      ]);
      // A message that began a thread since, which wakes nobody, and a reply under it that names the account.
      expect(saysOf(partsOf(one.raised[2])).slice(0, 2)).toEqual([
        `A mention in the channel C0OPS at Slack, from the member U0TOM, in the thread ${begun}`,
        late("2 hours"),
      ]);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(begun);
      expect(one.host.kept.get(`followed:C0OPS:${begun}`)).toBe(at(45));
      expect(one.log).toContain(`${LINE}2 conversations and 3 threads, 3 wakes raised`);
    });

    it("wakes nobody twice: a message that woke already is raised by nothing, and one heard as the connection stood is raised once, as an event's", async () => {
      const again = wrote(at(60), TOM, "Are you there?", { team: "T0ACME" });
      const fresh = wrote(at(179), TOM, "Back yet?", { team: "T0ACME" });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`carried:D0MIRA:${at(60)}`]: "woke" }),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...fresh, channel: "D0TOM", channel_type: "im" })),
          },
        ],
        read: slackOf({
          conversations: [im("D0MIRA"), im("D0TOM")],
          messages: { D0MIRA: [again], D0TOM: [fresh] },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0TOM:${at(179)}`]);
      // Heard on the connection, and raised as that: nothing says it comes late.
      expect(textsOf(partsOf(one.raised[0]))).toEqual([
        "A direct message at Slack, from the member U0TOM, in the conversation D0TOM",
        "Back yet?",
      ]);
    });

    it("goes on from the same beginning where a runner was started again in the middle of a sweep", async () => {
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // The runner before this one listened until two seconds ago, its sweep not through.
        kept: listened(T0 + 3 * HOUR - 2000, {
          [KEPT_BEHIND]: String(T0),
          [`carried:D0MIRA:${at(60)}`]: "woke",
        }),
        arrives: [HELLO],
        read: slackOf(
          {
            conversations: [im("D0MIRA"), im("D0NOVA")],
            messages: {
              D0MIRA: [wrote(at(60), TOM, "Are you there?")],
              D0NOVA: [wrote(at(61), "U0NOVA", "Lunch?")],
            },
          },
          asked,
        ),
      });
      expect(swept(asked).slice(2)).toEqual([
        `history D0MIRA after ${FROM} ${SLACK_GAP_MESSAGES}`,
        `history D0NOVA after ${FROM} ${SLACK_GAP_MESSAGES}`,
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0NOVA:${at(61)}`]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("sweeps nothing at a first run, at a clock set back, without the member's token, or where the messenger does not say whose the token is", async () => {
      const conversations = [im("D0MIRA")];
      const messages = { D0MIRA: [wrote(at(60), TOM, "Are you there?")] };
      const never: string[] = [];
      const first = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        arrives: [HELLO],
        read: slackOf({ conversations, messages }, never),
      });
      expect(first.host.kept.get(KEPT_LISTENED)).toBe(String(T0 + 3 * HOUR));

      const back = await ran({
        member: TOKEN,
        now: () => T0 - DAY,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({ conversations, messages }, never),
      });
      expect(back.host.kept.get(KEPT_LISTENED)).toBe(String(T0 - DAY));

      const tokenless = await ran({
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({ conversations, messages }, never),
      });
      // Nothing is read without the token, and the gap is not kept for a token of later.
      expect(tokenless.host.kept.has(KEPT_BEHIND)).toBe(false);
      expect(never).toEqual([]);
      for (const one of [first, back, tokenless]) {
        expect(one.raised).toEqual([]);
        expect(one.log.filter((line) => line.includes("nothing listened"))).toEqual([]);
      }

      const asked: string[] = [];
      const refused = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(
          { conversations, messages, whose: { ok: false, error: "invalid_auth" } },
          asked,
        ),
      });
      expect(asked).toEqual(["auth.test"]);
      expect(refused.raised).toEqual([]);
      expect(refused.log).toContain(
        "the slack wake source read nothing of what was written while nothing listened (invalid_auth)",
      );
      // Not taken up again: a moment kept for long would read what woke long since.
      expect(refused.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("reads a list that never ends over so many pages and no more, a conversation listed twice once, and hears nothing in an answer that is no message", async () => {
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(
          {
            listed: () => ({
              ok: true,
              channels: [
                im("D0MIRA"),
                im("D0MIRA"),
                { id: "no id of the messenger's", is_im: true },
                { is_im: true },
                7,
                null,
                "D0MIRA",
              ],
              response_metadata: { next_cursor: "again" },
            }),
            messages: {
              D0MIRA: [
                { type: "message", user: TOM, text: "No moment at all." },
                { type: "message", user: TOM, text: "A moment that is none.", ts: "soon" },
                { type: "message", user: TOM, text: "x".repeat(200_000), ts: at(50) },
                { type: "message", user: "not a member", text: "Whose?", ts: at(51) },
                { type: "message", subtype: "channel_join", user: MEMBER, inviter: 7, ts: at(52) },
                wrote(at(55), TOM, "Still there?"),
              ],
            },
          },
          asked,
        ),
      });
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        ...Array.from(
          { length: 4 },
          () => "users.conversations im,mpim,public_channel,private_channel again",
        ),
        `history D0MIRA after ${FROM} ${SLACK_GAP_MESSAGES}`,
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(55)}`]);
      expect(one.log).toContain(
        `${LINE}1 conversation and 0 threads, 1 wake raised; not read: the conversations past what one sweep lists`,
      );
    });

    /** A host whose messenger limits requests: `limit` answers the `Retry-After` of a request, by how often it was asked, or nothing where it is answered. */
    const limited = (
      over: Parameters<typeof fakeHost>[0],
      limit: (asking: string, times: number) => string | null | undefined,
    ) => {
      const one = fakeHost(over);
      const times = new Map<string, number>();
      const fetched: string[] = [];
      const host: WakeHost = {
        ...one.host,
        fetch: async (url, init) => {
          const address = new URL(url);
          const asking = `${address.pathname.replace("/api/", "")} ${address.searchParams.get("channel") ?? ""}`;
          const count = (times.get(asking) ?? 0) + 1;
          times.set(asking, count);
          const after = address.hostname === "slack.com" ? limit(asking, count) : undefined;
          if (after === undefined) {
            return one.host.fetch(url, init);
          }
          fetched.push(asking);
          return {
            status: 429,
            headers: { get: (name) => (name.toLowerCase() === "retry-after" ? after : null) },
            json: async () => ({ ok: false, error: "ratelimited" }),
          };
        },
      };
      return { ...one, host, fetched };
    };
    const two = {
      conversations: [im("D0MIRA"), im("D0NOVA")],
      messages: {
        D0MIRA: [wrote(at(60), TOM, "Are you there?")],
        D0NOVA: [wrote(at(61), "U0NOVA", "Lunch?")],
      },
    };

    it("keeps to the messenger's limit on requests: it waits for as long as the messenger says, and asks again", async () => {
      const said = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(two),
        },
        (asking, times) =>
          asking === "conversations.history D0MIRA" && times === 1 ? "2" : undefined,
      );
      await run(said.host);
      expect(said.fetched).toEqual(["conversations.history D0MIRA"]);
      expect(said.waited).toContain(2000);
      expect(said.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(60)}`,
        `slack:D0NOVA:${at(61)}`,
      ]);

      // Where the messenger says no time, or one that reads as none, it waits half a minute.
      for (const unsaid of [null, "soon", "-5", "1e3", ""]) {
        const silent = limited(
          {
            member: TOKEN,
            now: () => T0 + 3 * HOUR,
            kept: listened(T0),
            arrives: [HELLO],
            read: slackOf(two),
          },
          (asking, times) =>
            asking === "conversations.history D0MIRA" && times === 1 ? unsaid : undefined,
        );
        await run(silent.host);
        expect(silent.waited).toContain(30_000);
        expect(silent.raised).toHaveLength(2);
      }
    });

    it("is not held by a Retry-After of a day, nor asked again without end: the sweep reads no more, and says what it left in counts", async () => {
      const asked: string[] = [];
      const day = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(two, asked),
        },
        (asking) => (asking === "conversations.history D0MIRA" ? "86400" : undefined),
      );
      await run(day.host);
      expect(day.fetched).toEqual(["conversations.history D0MIRA"]);
      expect(day.waited.some((ms) => ms > MINUTE)).toBe(false);
      // Nothing is asked of the conversation after it either.
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
      ]);
      expect(day.raised).toEqual([]);
      expect(day.log).toContain(
        `${LINE}0 conversations and 0 threads, 0 wakes raised; not read: 2 the messenger did not answer for`,
      );
      // Through all the same: what it left reaches the agent with the next message there.
      expect(day.host.kept.has(KEPT_BEHIND)).toBe(false);

      const always = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(two),
        },
        (asking) => (asking.startsWith("conversations.history") ? "1" : undefined),
      );
      await run(always.host);
      // Held five times, then no more: six requests of the first conversation, none of the second.
      expect(always.fetched).toEqual(
        Array.from({ length: 6 }, () => "conversations.history D0MIRA"),
      );
      expect(always.waited.filter((ms) => ms === 1000)).toHaveLength(5);
      expect(always.raised).toEqual([]);
    });

    it("lets a conversation the messenger refuses cost that conversation alone", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          ...two,
          conversations: [im("D0MIRA"), channel("C0PRIV", { is_private: true }), im("D0NOVA")],
          refused: { D0MIRA: "missing_scope", C0PRIV: "not_in_channel" },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0NOVA:${at(61)}`]);
      expect(one.log).toContain(
        `${LINE}1 conversation and 0 threads, 1 wake raised; not read: 2 it refused (missing_scope, not_in_channel)`,
      );
      // Said in the runner's line, and to the agent by nothing.
      expect(one.host.kept.has("refused:D0MIRA")).toBe(false);
    });

    it("raises for so many places a sweep, the direct ones first: past that a conversation is noted for the gather, and a thread left to its next message", async () => {
      const followed = at(-60);
      const many = Array.from({ length: GAP_WAKES + 2 }, (_, index) => ({
        id: `D0A${String(index).padStart(2, "0")}`,
        ts: at(index + 1),
      }));
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${followed}`]: followed }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS"), ...many.map((dm) => im(dm.id))],
          messages: {
            ...Object.fromEntries(many.map((dm) => [dm.id, [wrote(dm.ts, TOM, "Are you there?")]])),
            C0OPS: [
              wrote(followed, MEMBER, "Release notes", { thread_ts: followed }),
              wrote(at(30), TOM, "Looks right.", { thread_ts: followed }),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(
        many.slice(0, GAP_WAKES).map((dm) => `slack:${dm.id}:${dm.ts}`),
      );
      expect(
        [...one.host.kept]
          .filter(([name]) => name.startsWith("fresh:"))
          .map(([name, ts]) => [name, ts]),
      ).toEqual(many.slice(GAP_WAKES).map((dm) => [`fresh:${dm.id}`, dm.ts]));
      expect(one.log).toContain(
        `${LINE}${GAP_WAKES + 3} conversations and 1 thread, ${GAP_WAKES} wakes raised; 2 more places noted for the gather; 1 more place left to the next message there`,
      );
    });

    it("reads so many conversations and threads a sweep and no more, and says how many it left", async () => {
      const followed = Array.from({ length: SLACK_GAP_THREADS + 3 }, (_, index) =>
        at(-600 - index),
      );
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(
          T0,
          Object.fromEntries(followed.map((thread) => [`followed:C0OPS:${thread}`, thread])),
        ),
        arrives: [HELLO],
        read: slackOf(
          {
            conversations: [
              channel("C0OPS"),
              ...Array.from({ length: SLACK_GAP_CONVERSATIONS + 4 }, (_, index) =>
                im(`D0B${String(index).padStart(3, "0")}`),
              ),
            ],
          },
          asked,
        ),
      });
      expect(asked.filter((line) => line.startsWith("history "))).toHaveLength(
        SLACK_GAP_CONVERSATIONS,
      );
      // The direct conversations come first, so the channel is among what is left.
      expect(asked).not.toContain(`history C0OPS after ${FROM} ${SLACK_GAP_MESSAGES}`);
      // The threads heard in last are read first.
      expect(asked.filter((line) => line.startsWith("replies "))).toEqual(
        followed
          .toReversed()
          .slice(0, SLACK_GAP_THREADS)
          .map((thread) => `replies C0OPS:${thread} after ${FROM}`),
      );
      expect(one.raised).toEqual([]);
      expect(one.log).toContain(
        `${LINE}${SLACK_GAP_CONVERSATIONS} conversations and ${SLACK_GAP_THREADS} threads, 0 wakes raised; not read: 8 past what one sweep reads`,
      );
    });

    it("tells the agent that it was added to a channel in a gap, and hears what is said to it where it left the channel out of what is gathered", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        listens: () => [{ conversation: "C0LOUD", off: true, at: 0 }],
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0LOUD"), channel("C0NEW")],
          messages: {
            C0NEW: [
              {
                type: "message",
                subtype: "channel_join",
                user: MEMBER,
                inviter: TOM,
                ts: at(30),
                text: `<@${MEMBER}> has joined the channel`,
              },
            ],
            C0LOUD: [
              wrote(at(40), "U0NOVA", "Anyone for lunch?"),
              wrote(at(50), TOM, `<@${MEMBER}> the build is red.`),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0NEW", `slack:C0LOUD:${at(50)}`]);
      expect(saysOf(partsOf(one.raised[0]))[0]).toBe(
        "You were added to the channel C0NEW at Slack by the member U0TOM",
      );
      expect(saysOf(partsOf(one.raised[1])).slice(0, 2)).toEqual([
        `A mention in the channel C0LOUD at Slack, from the member U0TOM, outside any thread: a reply begins the thread ${at(50)}`,
        late("2 hours"),
      ]);
      // Left out of what is gathered by the account's word: noted by nothing.
      expect(one.host.kept.has("fresh:C0LOUD")).toBe(false);
    });

    it("says of a message read what its event would have said: a group conversation, a channel shared with another organization, a writer of another workspace", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [
            { id: "G0TEAM", is_mpim: true },
            channel("C0SHARED", { is_ext_shared: true }),
          ],
          messages: {
            G0TEAM: [wrote(at(30), TOM, "Lunch?", { team: "T0ACME" })],
            C0SHARED: [
              wrote(at(40), "U0GUEST", `<@${MEMBER}> a question`, {
                team: "T0OTHER",
                user_team: "T0OTHER",
              }),
            ],
          },
        }),
      });
      // The kind of a conversation and whether it is shared are the list's word, and the
      // account's own workspace the messenger's word of whose the token is.
      expect(one.raised.map(firstOf)).toEqual([
        "A message in a group conversation at Slack, from the member U0TOM, in the conversation G0TEAM",
        `A mention in the externally shared channel C0SHARED at Slack, from the member U0GUEST of another workspace (T0OTHER), outside any thread: a reply begins the thread ${at(40)}`,
      ]);
    });

    it("shows whoever wrote that the agent has the message, as an event's wake does, and lets a wake wait that an event's would", async () => {
      const followed = at(-60);
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${followed}`]: followed }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS"), im("D0MIRA")],
          messages: {
            D0MIRA: [wrote(at(60), TOM, "Are you there?")],
            C0OPS: [
              wrote(followed, MEMBER, "Release notes", { thread_ts: followed }),
              // Said to another by name in a thread the account follows: its wake waits.
              wrote(at(20), TOM, "<@U0NOVA> can you check?", { thread_ts: followed }),
            ],
          },
        }),
      });
      const shown: string[] = [];
      await run({
        ...one.host,
        heard: () => {
          shown.push(`shown with ${one.raised.length} raised`);
          return () => {
            shown.push(`over with ${one.raised.length} raised`);
          };
        },
      });
      expect(one.raised.map((wake) => [wake.key, wake.waits])).toEqual([
        [`slack:D0MIRA:${at(60)}`, undefined],
        [`slack:C0OPS:${followed}`, true],
      ]);
      expect(shown).toEqual(["shown with 0 raised", "over with 1 raised"]);
    });

    it("takes a connection opened anew at the messenger's word for no gap, and one that broke for one from the last moment kept", async () => {
      const conversations = [im("D0MIRA")];
      const messages = { D0MIRA: [wrote(at(1), TOM, "Are you there?")] };
      /** A host whose minute never passes by itself: the moment kept is the one a connection stood or ended at. */
      const held = (over: Parameters<typeof fakeHost>[0]) => {
        const one = fakeHost(over);
        const host: WakeHost = {
          ...one.host,
          wait: (ms, signal) =>
            ms === SLACK_GATHER_LOOK_MS
              ? new Promise<void>((resolve) => {
                  signal.addEventListener("abort", () => resolve(), { once: true });
                })
              : one.host.wait(ms, signal),
        };
        return { ...one, host };
      };
      let now = T0;
      const pass = (ms: number) => () => {
        now += ms;
      };
      const asked: string[] = [];
      const anew = held({
        member: TOKEN,
        now: () => now,
        arrives: [HELLO, pass(5 * MINUTE), { type: "disconnect", reason: "refresh_requested" }],
        next: [[HELLO]],
        read: slackOf({ conversations, messages }, asked),
      });
      await run(anew.host);
      expect(anew.sockets).toHaveLength(2);
      expect(asked).toEqual([]);
      expect(anew.host.kept.get(KEPT_LISTENED)).toBe(String(T0 + 5 * MINUTE));

      // The same, but the connection ends with no word of the messenger's: it listened for
      // certain at the moment it stood, and what was written since is read at the next.
      now = T0;
      const broke = held({
        member: TOKEN,
        now: () => now,
        arrives: [HELLO, pass(5 * MINUTE)],
        read: slackOf({ conversations, messages }, asked),
      });
      await run(broke.host);
      expect(broke.host.kept.get(KEPT_LISTENED)).toBe(String(T0));
      const again = held({
        member: TOKEN,
        now: () => now,
        kept: broke.host.kept,
        arrives: [HELLO],
        read: slackOf({ conversations, messages }, asked),
      });
      await run(again.host);
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        `history D0MIRA after ${FROM} ${SLACK_GAP_MESSAGES}`,
      ]);
      expect(again.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(1)}`]);
      expect(textsOf(partsOf(again.raised[0]))[1]).toBe(late("4 minutes"));
    });

    it("takes a minute that comes hours late for a machine that slept, and reads what was written meanwhile at the messenger's next word, on that connection or on the next", async () => {
      const conversations = [im("D0MIRA")];
      const messages = { D0MIRA: [wrote(at(60), TOM, "Are you there?")] };
      const reads = [
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        `history D0MIRA after ${FROM} ${SLACK_GAP_MESSAGES}`,
      ];
      let now = T0;
      const pass = (ms: number) => () => {
        now += ms;
      };
      // The connection lived through it: the messenger's next word says so, and the gap is
      // the one from before the sleep, whatever the connection heard since.
      const asked: string[] = [];
      const lived = await ran({
        member: TOKEN,
        now: () => now,
        arrives: [HELLO, pass(3 * HOUR), { type: "disconnect", reason: "refresh_requested" }],
        next: [[HELLO]],
        read: slackOf({ conversations, messages }, asked),
      });
      expect(swept(asked)).toEqual(reads);
      expect(lived.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(60)}`]);
      expect(textsOf(partsOf(lived.raised[0]))[1]).toBe(late("2 hours"));
      expect(lived.host.kept.has(KEPT_BEHIND)).toBe(false);
      expect(lived.host.kept.get(KEPT_LISTENED)).toBe(String(T0 + 3 * HOUR));

      // The connection did not: it ends with no word, the moment kept is the one before the
      // sleep, and the connection that stands next reads from it.
      now = T0;
      const dead = await ran({
        member: TOKEN,
        now: () => now,
        arrives: [HELLO, pass(3 * HOUR)],
        read: slackOf({ conversations, messages }, asked),
      });
      expect(dead.raised).toEqual([]);
      expect(dead.host.kept.get(KEPT_LISTENED)).toBe(String(T0));
      asked.length = 0;
      const next = await ran({
        member: TOKEN,
        now: () => now,
        kept: dead.host.kept,
        arrives: [HELLO],
        read: slackOf({ conversations, messages }, asked),
      });
      expect(swept(asked)).toEqual(reads);
      expect(next.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(60)}`]);
    });

    it("keeps no moment before the messenger said a word on a connection", async () => {
      const one = await ran({ member: TOKEN, now: () => T0, arrives: [] });
      expect(one.sockets).toHaveLength(1);
      expect(one.host.kept.has(KEPT_LISTENED)).toBe(false);
      const unreadable = await ran({ member: TOKEN, now: () => T0, arrives: ["{ no json", "7"] });
      expect(unreadable.host.kept.has(KEPT_LISTENED)).toBe(false);
    });
  });
});
