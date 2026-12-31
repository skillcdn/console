import { describe, expect, it } from "vitest";
import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { wakeTextOf } from "../wake-text.js";
import {
  GAP_AGAIN_MS,
  GAP_COOL_MS,
  GAP_LIMITED_MOST_MS,
  GAP_MISSED,
  GAP_PASSES,
  GAP_WAKES,
  KEPT_BEHIND,
  KEPT_LISTENED,
} from "./messenger-gap.js";
import { MAX_GATHER_PASSING, MAX_GATHER_READ } from "./messenger-gather.js";
import {
  SLACK_GAP_CONVERSATIONS,
  SLACK_GAP_DIRECT,
  SLACK_GAP_GROUPS,
  SLACK_GAP_HELD_S,
  SLACK_GAP_HOLDS,
  SLACK_GAP_MESSAGES,
  SLACK_GAP_PACE_MS,
  SLACK_GAP_THREADS,
  SLACK_GAP_UNANSWERED,
  SLACK_GATHER_HELD,
  SLACK_GATHER_LOOK_MS,
  SLACK_USER_TOKEN,
  slack,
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
    /**
     * The moment of a message written so many minutes after the source stopped listening: not a
     * whole second unless a test says so, so that a moment compared as a number of seconds, or
     * cut to one, fails the test that compares it.
     */
    const at = (minutes: number, counter = 123_456): string =>
      `${1_762_800_000 + minutes * 60}.${String(counter).padStart(6, "0")}`;
    /** Where a sweep of a gap that began at `T0` reads from: a minute before it. */
    const FROM = "1762799940.000000";
    /** A moment of the runner's clock as the messenger writes one. */
    const moment = (ms: number): string =>
      `${Math.floor(ms / 1000)}.${String(ms % 1000).padStart(3, "0")}000`;
    /** Up to where a sweep reads for a connection that stood three hours after `T0`: a minute past it. */
    const UNTIL = moment(T0 + 3 * HOUR + MINUTE);
    /** A conversation's read by a sweep, and a thread's, as `slackOf` writes down what was asked. */
    const history = (place: string, until = UNTIL, from = FROM): string =>
      `history ${place} after ${from} before ${until} ${SLACK_GAP_MESSAGES}`;
    const replies = (place: string, thread: string, until = UNTIL): string =>
      `replies ${place}:${thread} after ${FROM} before ${until}`;
    /** What the heading over what was said before adds where a line says that a message was said to the agent too. */
    const TOO =
      ', unless its line says "said to you too": such a message was said to you as the one that woke you was, and no wake of its own brings it';
    /** The messenger's first word on a connection. */
    const HELLO = { type: "hello", num_connections: 1 };
    const late = (ago: string): string =>
      `Written ${ago} ago: it reaches you late, after a while in which nothing listened at Slack for you`;
    /** The line of a message that comes late where nothing says why: a gather's, a wake raised again. */
    const lateOnly = (ago: string): string => `Written ${ago} ago: it reaches you late`;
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
        const ends = url.searchParams.get("inclusive") === "true";
        const within = (one: Record<string, unknown>): boolean =>
          (oldest === null || String(one.ts) > oldest || (ends && one.ts === oldest)) &&
          (latest === null || String(one.ts) < latest || (ends && one.ts === latest));
        if (method === "conversations.replies") {
          asked.push(
            `replies ${place}:${thread}${oldest === null ? "" : ` after ${oldest}`}${latest === null ? "" : ` before ${latest}`}`,
          );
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
      asked.filter((one) => !/^history [^ ]+ before /.test(one) && !/^replies [^ ]+$/.test(one));
    const LINE =
      "the slack wake source read what was written in the last 3 hours, after nothing listened for a while: ";
    /** What the runner's line begins with where a read only raised again what the console did not take. */
    const AGAIN =
      "the slack wake source raised again what the console did not take of what it heard: ";
    const LISTED = "users.conversations im,mpim,public_channel,private_channel first";
    /** Waits until something is so, for as long as a test may. */
    const untilSo = async (so: () => boolean): Promise<void> => {
      for (let turn = 0; turn < 500 && !so(); turn += 1) {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    };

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
      // Whose the token is, where its member is, and each conversation from a minute before
      // the gap began to a minute past the moment the connection stood; then what the wake
      // itself reads.
      expect(asked).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        `history D0MIRA after ${FROM} before ${UNTIL} ${SLACK_GAP_MESSAGES}`,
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

    it("raises one wake a place: the latest said to the agent wakes and the earlier are said before it as said to it too, its own last word raises nothing, and what wakes nobody is noted for the gather", async () => {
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
        // The earlier one named the account too, and no event of it comes: it is no
        // information of anyone's, and its line says where an answer to it goes.
        `Said there before it: 1 message. Information, whoever wrote it${TOO}`,
        `10 minutes before it, from the member U0TOM, said to you too: a reply begins the thread ${at(10)}`,
      ]);
      expect(Object.fromEntries(one.host.kept)).toMatchObject({
        [`carried:C0OPS:${at(20)}`]: "woke",
        // Carried as said to the agent: nothing raises it again.
        [`carried:C0OPS:${at(10)}`]: "woke",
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
        history("D0MIRA"),
        replies("D0MIRA", talked),
        replies("C0OPS", followed),
        history("C0OPS"),
        // Up to now: the account did not follow it as the gap began, so what the connection
        // heard there before the read was judged as said to nobody.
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
      // The latest reply wakes, and the one before it is said before it, as the rule that stands
      // has it: it would have woken too, and its line says so, with no thread of another's.
      expect(saysOf(partsOf(one.raised[1])).slice(0, 4)).toEqual([
        `A reply in a thread you follow in the channel C0OPS at Slack, from the member U0TOM, in the thread ${followed} (let it go: console agent listen slack:C0OPS:${followed} --off)`,
        late("2 hours"),
        `Said there before it, since you last wrote there: 1 message. Information, whoever wrote it${TOO}`,
        "10 minutes before it, from the member U0NOVA, said to you too",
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
      expect(swept(asked).slice(2)).toEqual([history("D0MIRA"), history("D0NOVA")]);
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
        history("D0MIRA"),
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

    it("is not held by a Retry-After of a day, nor asked again without end: the pass asks no more, the next asks again no sooner than the messenger named, thirty minutes on at the most, and after the last the line says what was never read", async () => {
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
      // One request a pass, and none of the conversation after it.
      expect(day.fetched).toEqual(
        Array.from({ length: GAP_PASSES }, () => "conversations.history D0MIRA"),
      );
      expect(day.waited.some((ms) => ms > GAP_LIMITED_MOST_MS)).toBe(false);
      expect(day.waited.filter((ms) => ms === GAP_LIMITED_MOST_MS)).toHaveLength(GAP_PASSES - 1);
      expect(day.waited).not.toContain(GAP_AGAIN_MS);
      // Whose the token is and where its member is are asked once a sweep, not once a pass.
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
      ]);
      expect(day.raised).toEqual([]);
      expect(day.log.filter((line) => line.startsWith(LINE))).toEqual([
        ...Array.from(
          { length: GAP_PASSES - 1 },
          () =>
            `${LINE}0 conversations and 0 threads, 0 wakes raised; it reads again in 30 minutes: 2 places it was not answered for`,
        ),
        `${LINE}0 conversations and 0 threads, 0 wakes raised; not read: 2 the messenger did not answer for (1 ratelimited, 1 not_asked)`,
      ]);
      // Let go after the last pass: what it left reaches the agent with the next message there.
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
      // A read is held three times, then the pass asks no more: four requests of the first
      // conversation a pass, none of the second.
      expect(always.fetched).toEqual(
        Array.from(
          { length: GAP_PASSES * (SLACK_GAP_HOLDS + 1) },
          () => "conversations.history D0MIRA",
        ),
      );
      expect(always.waited.filter((ms) => ms === 1000)).toHaveLength(GAP_PASSES * SLACK_GAP_HOLDS);
      expect(always.raised).toEqual([]);
    });

    it("counts the holds on a limit a read, and how long it was held a pass: a limit met at every conversation costs none of them", async () => {
      const many = Array.from({ length: 7 }, (_, index) => ({
        id: `D0L${index}`,
        ts: at(index + 1),
      }));
      const by = {
        conversations: many.map((dm) => im(dm.id)),
        messages: Object.fromEntries(
          many.map((dm) => [dm.id, [wrote(dm.ts, TOM, "Are you there?")]]),
        ),
      };
      const once = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(by),
        },
        (asking, times) =>
          asking.startsWith("conversations.history") && times === 1 ? "2" : undefined,
      );
      await run(once.host);
      // Seven holds in one pass, where five a sweep once ended it.
      expect(once.fetched).toHaveLength(7);
      expect(once.waited).not.toContain(GAP_AGAIN_MS);
      expect(once.raised.map((wake) => wake.key)).toEqual(
        many.map((dm) => `slack:${dm.id}:${dm.ts}`),
      );

      // Fifty seconds at each: six are held for, which is the five minutes a pass is held in
      // all, and the seventh is the next pass's.
      const long = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(by),
        },
        (asking, times) =>
          asking.startsWith("conversations.history") && times === 1 ? "50" : undefined,
      );
      await run(long.host);
      expect(SLACK_GAP_HELD_S).toBe(6 * 50);
      expect(long.waited.filter((ms) => ms === 50_000)).toHaveLength(6);
      expect(long.waited.filter((ms) => ms === GAP_AGAIN_MS)).toHaveLength(1);
      expect(long.raised.map((wake) => wake.key)).toEqual(
        many.map((dm) => `slack:${dm.id}:${dm.ts}`),
      );
      expect(long.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}6 conversations and 0 threads, 6 wakes raised; it reads again in 5 minutes: 1 place it was not answered for`,
        `${LINE}7 conversations and 0 threads, 7 wakes raised`,
      ]);
      expect(long.host.kept.has(KEPT_BEHIND)).toBe(false);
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

    it("raises for so many places a pass, the ones read first: a place past that gets its wake in the next pass, and is handed to the gather by nothing", async () => {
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
      // The twenty-first direct conversation and the one after it, and the thread followed:
      // each was said to the agent, and each wakes it, five minutes on.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        ...many.map((dm) => `slack:${dm.id}:${dm.ts}`),
        `slack:C0OPS:${followed}`,
      ]);
      expect(one.raised.every((wake) => saysOf(partsOf(wake))[1] === late("2 hours"))).toBe(true);
      // The gathered wake says that none of what it carries was said to the agent by name.
      expect([...one.host.kept.keys()].filter((name) => name.startsWith("fresh:"))).toEqual([]);
      expect(one.waited.filter((ms) => ms === GAP_AGAIN_MS)).toHaveLength(1);
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}${GAP_WAKES + 3} conversations and 1 thread, ${GAP_WAKES} wakes raised; it reads again in 5 minutes: 3 wakes not raised yet`,
        `${LINE}${GAP_WAKES + 3} conversations and 1 thread, ${GAP_WAKES + 3} wakes raised`,
      ]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("reads so many conversations and threads a sweep and no more, each kind of conversation its share, and says how many it left", async () => {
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
      // The direct conversations are read first and are more than a sweep reads, and the
      // channel is read all the same: its kind has a share of its own, and what the channels
      // and the group conversations leave of theirs goes to the direct ones.
      expect(asked.at(-1)).toBe(history("C0OPS"));
      expect(asked.filter((line) => line.startsWith("history D0B"))).toHaveLength(
        SLACK_GAP_CONVERSATIONS - 1,
      );
      // The threads heard in last are read first.
      expect(asked.filter((line) => line.startsWith("replies "))).toEqual(
        followed
          .toReversed()
          .slice(0, SLACK_GAP_THREADS)
          .map((thread) => replies("C0OPS", thread)),
      );
      expect(one.raised).toEqual([]);
      expect(one.log).toContain(
        `${LINE}${SLACK_GAP_CONVERSATIONS} conversations and ${SLACK_GAP_THREADS} threads, 0 wakes raised; not read: 8 past what one sweep reads`,
      );

      // More of every kind than its share: so many direct ones, so many group conversations,
      // and the channels the rest.
      const shared: string[] = [];
      await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(
          {
            conversations: [
              ...Array.from({ length: 150 }, (_, index) => channel(`C0C${index}`)),
              ...Array.from({ length: 150 }, (_, index) => ({ id: `G0G${index}`, is_mpim: true })),
              ...Array.from({ length: 150 }, (_, index) => im(`D0D${index}`)),
            ],
          },
          shared,
        ),
      });
      const read = (kind: string): number =>
        shared.filter((line) => line.startsWith(`history ${kind}`)).length;
      expect([read("D0D"), read("G0G"), read("C0C")]).toEqual([
        SLACK_GAP_DIRECT,
        SLACK_GAP_GROUPS,
        SLACK_GAP_CONVERSATIONS - SLACK_GAP_DIRECT - SLACK_GAP_GROUPS,
      ]);
    });

    it("reads of more threads begun in the gap than a sweep reads the one the account follows by then before the others", async () => {
      const begun = Array.from({ length: SLACK_GAP_THREADS + 5 }, (_, index) =>
        wrote(at(1 + index), TOM, index === 0 ? `<@${MEMBER}> look` : `Topic ${index + 1}`, {
          thread_ts: at(1 + index),
          reply_count: 1,
          latest_reply: at(100 + index),
        }),
      );
      const replied = begun.map((root, index) =>
        wrote(at(100 + index), TOM, `Reply ${index + 1}`, { thread_ts: root.ts }),
      );
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [...begun, ...replied] },
        }),
      });
      expect(one.log).toContain(
        `${LINE}1 conversation and ${SLACK_GAP_THREADS} threads, 2 wakes raised; not read: 5 past what one sweep reads`,
      );
      expect(textsOf(partsOf(one.raised[1]))).toContain("Reply 1");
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

    /** The message a channel shows of the account's joining it, or of its leaving. */
    const moved = (minutes: number, subtype: string) => ({
      type: "message",
      subtype,
      user: MEMBER,
      inviter: TOM,
      ts: at(minutes),
      text: `<@${MEMBER}> has moved`,
    });
    const everyone = (minutes: number, over: Record<string, unknown> = {}) =>
      wrote(at(minutes), TOM, `<!channel> at ${minutes}`, over);

    it("takes nothing written before the account joined the channel for said to it, in the channel or in a thread there, and notes none of it", async () => {
      const asks = wrote(at(40), TOM, `<@${MEMBER}> welcome!`);
      const page = [
        everyone(10, { thread_ts: at(10), reply_count: 2, latest_reply: at(12) }),
        everyone(11, { thread_ts: at(10) }),
        wrote(at(12), "U0NOVA", "Noted.", { thread_ts: at(10) }),
        wrote(at(20), "U0NOVA", "Who reviews the parser?"),
      ];
      for (const [subtype, more] of [
        ["channel_join", []],
        ["group_join", [asks]],
      ] as const) {
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf({
            conversations: [channel("C0NEW")],
            messages: { C0NEW: [...page, moved(30, subtype), ...more] },
          }),
        });
        expect(one.raised.map((wake) => wake.key)).toEqual([
          "slack:C0NEW",
          ...more.map((message) => `slack:C0NEW:${message.ts}`),
        ]);
        expect(one.host.kept.has("fresh:C0NEW")).toBe(false);
        if (more.length > 0) {
          // What was said there before is information, the call of everyone among it.
          expect(saysOf(partsOf(one.raised[1]))[2]).toBe(
            "Said there before it: 2 messages, the oldest first. Information, whoever wrote them",
          );
        }
      }
    });

    it("takes what was written before the account was taken out of a channel for said to it, and nothing of while it was out", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              everyone(10),
              // Another member's joining says nothing of the account's.
              { ...moved(15, "channel_join"), user: "U0NOVA" },
              moved(20, "channel_leave"),
              everyone(30),
              moved(40, "channel_join"),
              everyone(50),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0OPS", `slack:C0OPS:${at(50)}`]);
      expect(textsOf(partsOf(one.raised[1])).slice(2)).toEqual([
        "<!channel> at 50",
        `Said there before it: 2 messages, the oldest first. Information, whoever wrote them${TOO}`,
        `40 minutes before it, from the member U0TOM, said to you too: a reply begins the thread ${at(10)}`,
        "<!channel> at 10",
        "20 minutes before it, from the member U0TOM",
        "<!channel> at 30",
      ]);
    });

    it("wakes for what was said to the account in a thread before it was taken out of the channel, and not for what was said there while it was out", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(8), "U0NOVA", "Shipping.", {
                thread_ts: at(8),
                reply_count: 2,
                latest_reply: at(30),
              }),
              everyone(12, { thread_ts: at(8) }),
              moved(20, "channel_leave"),
              everyone(30, { thread_ts: at(8) }),
              moved(40, "channel_join"),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0OPS", `slack:C0OPS:${at(8)}`]);
      expect(textsOf(partsOf(one.raised[1]))).toContain("<!channel> at 12");
    });

    it("reads a followed thread after its channel where the account was added there since the gap began: the page says that it was there as the thread named it, and was taken out after", async () => {
      const thread = at(-20);
      // The page is answered at once, or in the second pass: the thread waits for it.
      for (const failing of [0, 1]) {
        const asked: string[] = [];
        let pages = 0;
        const answers = slackOf(
          {
            conversations: [channel("C0OPS")],
            messages: {
              C0OPS: [
                wrote(thread, "U0NOVA", "Shipping.", { thread_ts: thread }),
                wrote(at(10), TOM, `<@${MEMBER}> can you?`, { thread_ts: thread }),
                moved(20, "channel_leave"),
                wrote(at(30), TOM, `<@${MEMBER}> while out`, { thread_ts: thread }),
                moved(180, "channel_join"),
              ],
            },
          },
          asked,
        );
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          // The joining was heard on the connection before the read began.
          kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread, "joined:C0OPS": at(180) }),
          arrives: [HELLO],
          read: (url) => {
            pages += url.pathname.endsWith("conversations.history") ? 1 : 0;
            return url.pathname.endsWith("conversations.history") && pages <= failing
              ? { ok: false, error: "internal_error" }
              : answers(url);
          },
        });
        expect(swept(asked).slice(2)).toEqual([history("C0OPS"), replies("C0OPS", thread)]);
        expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
        expect(textsOf(partsOf(one.raised[0]))).toContain(`<@${MEMBER}> can you?`);
        expect(textsOf(partsOf(one.raised[0]))).not.toContain(`<@${MEMBER}> while out`);
      }
    });

    it("reads a followed thread of a channel the account was added to since the gap began in the last pass, where the messenger answered for the channel's page in none", async () => {
      const thread = at(-20);
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(thread, "U0NOVA", "Shipping.", { thread_ts: thread }),
            wrote(at(120), TOM, `<@${MEMBER}> can you?`, { thread_ts: thread }),
          ],
        },
      });
      let pages = 0;
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread, "joined:C0OPS": at(100) }),
        arrives: [HELLO],
        read: (url) => {
          if (url.pathname.endsWith("conversations.history")) {
            pages += 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      expect(pages).toBe(GAP_PASSES);
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
    });

    it("marks nothing as said to the agent of before the account's own later message, in a conversation begun anew that carries both", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // Begun after the first question was answered and before the second.
        began: T0 + 30 * MINUTE,
        kept: listened(T0, { [`carried:D0TOM:${at(5)}`]: "woke", "brought:D0TOM:": at(5) }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [im("D0TOM")],
          messages: {
            D0TOM: [
              wrote(at(5), TOM, "First question"),
              wrote(at(6), MEMBER, "Answered."),
              wrote(at(20), TOM, "Second question"),
              wrote(at(60), TOM, "Third question"),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0TOM:${at(60)}`]);
      const texts = textsOf(partsOf(one.raised[0]));
      expect(texts.slice(texts.indexOf("Third question") + 2)).toEqual([
        "55 minutes before it, from the member U0TOM",
        "First question",
        "54 minutes before it, from you",
        "Answered.",
        "40 minutes before it, from the member U0TOM, said to you too",
        "Second question",
      ]);
    });

    it("lets go of nothing said to the agent in a channel for its own later reply in a thread there, sent to the channel too", async () => {
      const thread = at(-20);
      const messages = [
        wrote(at(5), TOM, `<@${MEMBER}> first question`, { team: "T0ACME" }),
        wrote(at(6), MEMBER, "Released.", { thread_ts: thread, subtype: "thread_broadcast" }),
        wrote(at(60), TOM, `<@${MEMBER}> second question`, { team: "T0ACME" }),
      ];
      const raise = (more: { readonly began?: number }) =>
        ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: messages } }),
          ...more,
        });
      // The agent's conversation holds its own reply: nothing of before that is carried again,
      // and the message no wake came of is counted.
      const holds = await raise({});
      expect(holds.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(60)}`]);
      expect(saysOf(partsOf(holds.raised[0]))).toContain(
        "Of what was said there earlier, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS --limit 20",
      );
      // One begun anew since carries both, and the message is marked.
      const anew = await raise({ began: T0 + 30 * MINUTE });
      expect(anew.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(60)}`]);
      expect(saysOf(partsOf(anew.raised[0]))).toContain(
        `55 minutes before it, from the member U0TOM, said to you too: a reply begins the thread ${at(5)}`,
      );
    });

    it("goes by the messenger's clock in an event's wake while a gap is read, as the read does: with the machine's five minutes ahead, what was written first in the gap was said to the agent", async () => {
      // Written a minute after the source stopped, which is four before by the machine's clock.
      const first = wrote(at(-4), TOM, `<@${MEMBER}> first question`, { team: "T0ACME" });
      const second = wrote(at(174), TOM, `<@${MEMBER}> second question`, { team: "T0ACME" });
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: { C0OPS: [first, second] },
      });
      const asked: string[] = [];
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        ahead: -5 * MINUTE,
        kept: listened(T0),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload({ ...second, channel: "C0OPS", channel_type: "channel" }),
          },
        ],
        read: async (url) => {
          asked.push(url.pathname.replace("/api/", ""));
          if (url.searchParams.has("oldest")) {
            // The event's wake is raised before the read is at the channel.
            await untilSo(() => one.raised.length > 0);
          } else if (url.pathname.endsWith("conversations.history")) {
            // Its own read is answered once the messenger's clock is known.
            await untilSo(() => asked.includes("users.conversations"));
          }
          return answers(url);
        },
      });
      await run(one.host);
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(174)}`]);
      expect(textsOf(partsOf(one.raised[0])).slice(2, 4)).toEqual([
        `Said there before it: 1 message. Information, whoever wrote it${TOO}`,
        `2 hours before it, from the member U0TOM, said to you too: a reply begins the thread ${at(-4)}`,
      ]);
    });

    it("reads a stretch told of that ends after now as nothing kept, in a file written by hand say: what is written there wakes, in the gap and after it", async () => {
      const endless = "0.0-999999999999.9";
      for (const name of ["told:D0TOM:", "late:told:D0TOM:"]) {
        const live = wrote(at(181), TOM, "And now?");
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0 + 2 * HOUR, { [KEPT_BEHIND]: String(T0), [name]: endless }),
          arrives: [
            HELLO,
            () => {},
            {
              type: "events_api",
              envelope_id: "e-1",
              payload: payload({ ...live, channel: "D0TOM", channel_type: "im" }),
            },
          ],
          read: slackOf({
            conversations: [im("D0TOM")],
            messages: { D0TOM: [wrote(at(60), TOM, "Are you there?"), live] },
          }),
        });
        expect(
          one.raised.map((wake) => wake.key),
          name,
        ).toEqual([`slack:D0TOM:${at(60)}`, `slack:D0TOM:${at(181)}`]);
        expect([...one.host.kept.values()]).not.toContain(endless);
      }
    });

    it("goes by the joining the connection said where the read ends before it: a conversation listed after the account was added there", async () => {
      const joining = {
        type: "member_joined_channel",
        user: MEMBER,
        channel: "C0NEW",
        channel_type: "C",
        inviter: TOM,
        event_ts: at(183),
      };
      let clock = T0 + 3 * HOUR;
      const answers = slackOf({
        conversations: [channel("C0NEW")],
        messages: { C0NEW: [everyone(60), moved(183, "channel_join")] },
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => clock,
        kept: listened(T0),
        arrives: [HELLO, { type: "events_api", envelope_id: "e-1", payload: payload(joining) }],
        read: async (url) => {
          if (url.pathname.endsWith("users.conversations")) {
            await untilSo(() => one.raised.length > 0);
            clock = T0 + 184 * MINUTE;
          }
          return answers(url);
        },
      });
      await run(one.host);
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0NEW"]);
      expect(one.log).toContain(`${LINE}1 conversation and 0 threads, 0 wakes raised`);
    });

    it("takes nothing of while the account was out of a channel for said to it at a gather either: it is news there", async () => {
      let now = T0 + 3 * HOUR;
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: listened(now, { "fresh:C0OPS": at(170), "brought:C0OPS:": at(5), gathered: at(0) }),
        arrives: [
          HELLO,
          () => {
            now += 61 * MINUTE;
          },
        ],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              moved(20, "channel_leave"),
              everyone(30),
              moved(40, "channel_join"),
              wrote(at(170), "U0NOVA", "Lunch?"),
            ],
          },
        }),
      });
      await run(one.host);
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered"]);
      expect(textsOf(partsOf(one.raised[0]))).toEqual(
        expect.arrayContaining(["<!channel> at 30", "Lunch?"]),
      );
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
      // Five minutes, each kept as it passes, and then the messenger's word.
      const anew = fakeHost({
        member: TOKEN,
        now: () => now,
        arrives: [
          HELLO,
          ...Array.from({ length: 5 }, () => pass(MINUTE)),
          { type: "disconnect", reason: "refresh_requested" },
        ],
        next: [[HELLO]],
        read: slackOf({ conversations, messages }, asked),
      });
      await run(anew.host);
      expect(anew.sockets).toHaveLength(2);
      expect(asked).toEqual([]);
      expect(anew.host.kept.get(KEPT_LISTENED)).toBe(String(T0 + 5 * MINUTE));

      // The same word after five minutes of which none was kept, of a machine that slept and
      // woke to it before its minute came round: nothing says that the connection heard
      // meanwhile, and the next reads what was written since the last moment kept.
      now = T0;
      const slept = held({
        member: TOKEN,
        now: () => now,
        arrives: [HELLO, pass(5 * MINUTE), { type: "disconnect", reason: "refresh_requested" }],
        next: [[HELLO]],
        read: slackOf({ conversations, messages }, asked),
      });
      await run(slept.host);
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        history("D0MIRA", moment(T0 + 6 * MINUTE)),
      ]);
      expect(slept.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(1)}`]);
      asked.length = 0;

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
        history("D0MIRA", moment(T0 + 6 * MINUTE)),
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
        history("D0MIRA"),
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

    it("wakes by the latest message of a place that would have woken at once, whatever was said to others after it, and by the latest that waits where every one of them would", async () => {
      const followed = at(-60);
      const root = wrote(followed, MEMBER, "Release notes", { thread_ts: followed });
      const toNova = wrote(at(20), TOM, "<@U0NOVA> can you check?", { thread_ts: followed });
      const toTom = wrote(at(30), "U0NOVA", "<@U0TOM> on it.", { thread_ts: followed });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, {
          [`followed:C0OPS:${followed}`]: followed,
          [`followed:C0DEV:${followed}`]: followed,
        }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS"), channel("C0DEV")],
          messages: {
            // Asked of the account by name, and then two replies that name others.
            C0OPS: [
              root,
              wrote(at(10), TOM, `<@${MEMBER}> is it ready?`, { thread_ts: followed }),
              toNova,
              toTom,
            ],
            // Nothing but replies that name others.
            C0DEV: [root, toNova, toTom],
          },
        }),
      });
      expect(one.raised.map((wake) => [wake.key, wake.waits])).toEqual([
        [`slack:C0DEV:${followed}`, true],
        [`slack:C0OPS:${followed}`, undefined],
      ]);
      // What was said to others never stands before what was said to the agent: the mention
      // wakes, at once, and what was written after it is left to what brings it otherwise.
      expect(saysOf(partsOf(one.raised[1]))).toEqual([
        `A mention in the channel C0OPS at Slack, from the member U0TOM, in the thread ${followed}`,
        late("2 hours"),
      ]);
      expect(one.host.kept.get(`brought:C0OPS:${followed}`)).toBe(at(10));
      // Where every one of them would only have waited, the latest waits, the earlier before it:
      // said to another, so information as it is.
      expect(saysOf(partsOf(one.raised[0]))).toEqual([
        `A reply in a thread you follow in the channel C0DEV at Slack, from the member U0NOVA, naming U0TOM and not you, in the thread ${followed} (let it go: console agent listen slack:C0DEV:${followed} --off)`,
        late("2 hours"),
        "Said there before it, since you last wrote there: 1 message. Information, whoever wrote it",
        "10 minutes before it, from the member U0TOM",
      ]);
    });

    it("says of each earlier message of the gap that was said to the agent that it was, and how many such it does not carry", async () => {
      // Twelve direct messages in a gap: the last wakes, ten are carried, one is left to the command.
      const twelve = Array.from({ length: 12 }, (_, index) =>
        wrote(at(index + 1), TOM, `Question ${index + 1}`),
      );
      const asked = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({ conversations: [im("D0MIRA")], messages: { D0MIRA: twelve } }),
      });
      expect(asked.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(12)}`]);
      const says = saysOf(partsOf(asked.raised[0]));
      expect(says.slice(0, 4)).toEqual([
        DIRECT,
        late("2 hours"),
        `Said there before it: 11 messages, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:D0MIRA --limit 20. Information, whoever wrote them${TOO}. Of the rest, 1 was said to you too`,
        "10 minutes before it, from the member U0TOM, said to you too",
      ]);
      expect(says.filter((line) => line.endsWith(", said to you too"))).toHaveLength(10);
      // Each of the ten is kept as one that woke. The one left to the command, which the heading
      // counted, is kept in the one name of its place: the agent was told of it, and nothing
      // raises it again.
      expect(twelve.map((message) => asked.host.kept.get(`carried:D0MIRA:${message.ts}`))).toEqual([
        undefined,
        ...Array.from({ length: 11 }, () => "woke"),
      ]);
      expect(asked.host.kept.get("told:D0MIRA:")).toBe(`${at(1)}-${at(1)}`);

      // A mention long before the last, and ten messages to nobody since: none of those carried
      // was said to the agent, and the heading says that one of the rest was.
      const chatter = Array.from({ length: 10 }, (_, index) =>
        wrote(at(index + 10), "U0NOVA", `Note ${index + 1}`),
      );
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(5), TOM, `<@${MEMBER}> first question`),
              ...chatter,
              wrote(at(20), TOM, `<@${MEMBER}> second question`),
            ],
          },
        }),
      });
      expect(saysOf(partsOf(one.raised[0])).slice(2, 4)).toEqual([
        "Said there before it: 11 messages, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:C0OPS --limit 20. Information, whoever wrote them. Of the rest, 1 was said to you as the one that woke you was",
        "10 minutes before it, from the member U0NOVA",
      ]);
    });

    // What a wake counted as said to the agent without carrying it (ADR-0325) is kept as one
    // name of its place, between which moments it counted, and marked so while a gap is read.
    /** Two hundred direct messages of one minute of a gap, each at a moment of its own. */
    const twoHundred = Array.from({ length: 200 }, (_, index) =>
      wrote(at(30, 100_250 + index * 7), TOM, `Question ${index + 1}`),
    );
    const big = (index: number): string => twoHundred[index]?.ts ?? "";

    it("keeps what a wake counted and did not carry under one name of its place, however many: the marks of the other places' wakes stay, and so do the names kept before", async () => {
      // Ten direct conversations with a message each, one with two hundred, and one more.
      const few = Array.from({ length: 10 }, (_, index) => ({
        id: `D0F${String(index).padStart(2, "0")}`,
        ts: at(index + 1, 100_250 + index),
      }));
      // A thread followed long ago: the oldest of names enough that two hundred more let it go.
      const followed = at(-600, 250_000);
      const kept = new Map<string, string>([
        [KEPT_LISTENED, String(T0)],
        [`followed:C0DEV:${followed}`, followed],
        ...Array.from({ length: 1900 }, (_, index): [string, string] => [
          `carried:C0FILL:${at(-9000 - index)}`,
          "said",
        ]),
      ]);
      const marks: string[][] = [];
      const answers = slackOf({
        conversations: [...few.map((dm) => im(dm.id)), im("D0BIG"), im("D0LAST")],
        messages: {
          ...Object.fromEntries(few.map((dm) => [dm.id, [wrote(dm.ts, TOM, "Are you there?")]])),
          D0BIG: twoHundred,
          D0LAST: [wrote(at(40, 500_250), TOM, "And you?")],
        },
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept,
        arrives: [HELLO],
        takes: (raisedBefore) => {
          if (raisedBefore === 11) {
            // What is marked while the gap is read, once the long conversation's wake went.
            marks.push([...kept.keys()].filter((name) => name.startsWith("late:")));
          }
          return true;
        },
        read: (url) => {
          // The wake's own read of the long conversation is answered a page and no more, as
          // the messenger answers it: the read of the gap reached further back than it does.
          const answer = answers(url) as { messages?: unknown[] };
          return url.pathname === "/api/conversations.history" &&
            url.searchParams.get("channel") === "D0BIG" &&
            !url.searchParams.has("oldest")
            ? { ...answer, messages: answer.messages?.slice(0, 50), has_more: true }
            : answer;
        },
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        ...few.map((dm) => `slack:${dm.id}:${dm.ts}`),
        `slack:D0BIG:${big(199)}`,
        `slack:D0LAST:${at(40, 500_250)}`,
      ]);
      expect(saysOf(partsOf(one.raised[10]))[2]).toBe(
        `Said there before it: 50 messages and more, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:D0BIG --limit 51. Information, whoever wrote them${TOO}. Of the rest, 189 were said to you too`,
      );
      // The message that woke and the ten on its lines are kept each, as before, and the 189 it
      // counted as one name: from the first of them to the last.
      const names = [...kept.keys()].filter((name) => name.includes(":D0BIG:"));
      expect(names.filter((name) => name.startsWith("carried:")).toSorted()).toEqual(
        Array.from({ length: 11 }, (_, index) => `carried:D0BIG:${big(189 + index)}`),
      );
      expect(names.filter((name) => !name.startsWith("carried:")).toSorted()).toEqual([
        "answered:D0BIG:",
        "brought:D0BIG:",
        "told:D0BIG:",
      ]);
      expect(kept.get("told:D0BIG:")).toBe(`${big(0)}-${big(188)}`);
      // So with the marks: one for what was counted, and those of the ten wakes before it stand.
      expect(marks[0]?.toSorted()).toEqual(
        [
          ...few.map((dm) => `late:${dm.id}:${dm.ts}`),
          ...Array.from({ length: 11 }, (_, index) => `late:D0BIG:${big(189 + index)}`),
          "late:told:D0BIG:",
        ].toSorted(),
      );
      expect(kept.get(`followed:C0DEV:${followed}`)).toBe(followed);
    });

    it("raises and counts nothing again of what a wake counted, by the mark of its place, where a runner started again reads the gap anew after two thousand names more", async () => {
      // What is left of the wake above once its names were let go for others: the marks.
      const marked = (told = `${big(0)}-${big(188)}`): Map<string, string> =>
        new Map<string, string>([
          [KEPT_LISTENED, String(T0 + 3 * HOUR - 2000)],
          [KEPT_BEHIND, String(T0)],
          ...Array.from({ length: 11 }, (_, index): [string, string] => [
            `late:D0BIG:${big(189 + index)}`,
            "woke",
          ]),
          ["late:told:D0BIG:", told],
        ]);
      const again = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: marked(),
        arrives: [HELLO],
        read: slackOf({ conversations: [im("D0BIG")], messages: { D0BIG: twoHundred } }),
      });
      expect(again.raised).toEqual([]);
      expect(again.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}1 conversation and 0 threads, 0 wakes raised`,
      ]);
      // A mark that is no stretch between two moments of the messenger's tells of nothing.
      const hostile = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: marked("0-9999999999"),
        arrives: [HELLO],
        read: slackOf({ conversations: [im("D0BIG")], messages: { D0BIG: twoHundred } }),
      });
      expect(hostile.raised.map((wake) => wake.key)).toEqual([`slack:D0BIG:${big(188)}`]);

      // A message said there after it is owed a wake as before, and counts none of them.
      const later = wrote(at(45, 500_250), TOM, "One more");
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: marked(),
        arrives: [HELLO],
        read: slackOf({
          conversations: [im("D0BIG")],
          messages: { D0BIG: [...twoHundred, later] },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0BIG:${later.ts}`]);
      // What the earlier wake carried in lines is kept by its names alone, which are gone here,
      // so it is carried again: of the hundred and eighty-nine it counted, nothing is.
      expect(saysOf(partsOf(one.raised[0]))[2]).toBe(
        `Said there before it: 11 messages, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:D0BIG --limit 20. Information, whoever wrote them${TOO}. Of the rest, 1 was said to you too`,
      );
    });

    it("raises and counts nothing again at a gather of what a wake counted, by the name of its place, and wakes as before for a message said there after it", async () => {
      const now = T0 + 3 * HOUR;
      // A thread whose wake counted a reply that was sent to the channel too: the channel is
      // read from before it, and the reply is a message of it as a gather reads one.
      const thread = at(-40, 250_000);
      const root = wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 });
      const shown = wrote(at(-25, 500_250), TOM, `<@${MEMBER}> for everyone: are they out?`, {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const keptOf = (): Map<string, string> =>
        listened(now - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-31, 0),
          [`told:C0OPS:${thread}`]: `${at(-30, 250_000)}-${at(-20, 250_000)}`,
        });
      const none = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: keptOf(),
        arrives: [HELLO, () => undefined],
        read: slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: [root, shown] } }),
      });
      let seen = 0;
      await run({
        ...none.host,
        heard: () => {
          seen += 1;
          return () => undefined;
        },
      });
      // Nothing is raised, and nobody is shown that a message is on its way to the agent.
      expect(none.raised).toEqual([]);
      expect(seen).toBe(0);

      const later = wrote(at(-10, 500_250), TOM, `<@${MEMBER}> and now?`, {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: keptOf(),
        arrives: [HELLO, () => undefined],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [root, shown, later] },
        }),
      });
      // The wake carries nothing of it, in a line or in a count: the agent has it.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
      expect(textsOf(partsOf(one.raised[0]))).toContain(`<@${MEMBER}> and now?`);
      expect(saysOf(partsOf(one.raised[0])).slice(1)).toEqual([
        lateOnly("3 hours"),
        "Said there before it: 1 message. Information, whoever wrote it",
        "30 minutes before it, from the member U0TOM",
      ]);
    });

    it("keeps a reply sent to the channel too that the channel's wake counted by its own name as one that woke, and tells its thread of nothing: an earlier mention in the thread alone is owed its wake still", async () => {
      const thread = at(1, 250_000);
      const alone = wrote(at(5, 250_000), TOM, `<@${MEMBER}> one for you`, { thread_ts: thread });
      const shown = wrote(at(6, 750_000), TOM, `<@${MEMBER}> for everyone: are they out?`, {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const root = wrote(thread, TOM, "Release notes", {
        thread_ts: thread,
        reply_count: 2,
        latest_reply: shown.ts,
      });
      // Eleven messages to nobody since, so that the reply shown is past the lines of a wake.
      const chatter = Array.from({ length: 11 }, (_, index) =>
        wrote(at(index + 10, 250_000), "U0NOVA", `Note ${index + 1}`),
      );
      const last = wrote(at(50, 750_000), TOM, `<@${MEMBER}> and you?`);
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [root, alone, shown, ...chatter, last] },
        }),
      });
      // The channel's wake counts the reply shown there, and the thread's is for the mention
      // before it: the reply is no wake of its own any more, and counted by nothing twice.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${last.ts}`,
        `slack:C0OPS:${thread}`,
      ]);
      expect(saysOf(partsOf(one.raised[0]))[2]).toBe(
        "Said there before it: 13 messages, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:C0OPS --limit 20. Information, whoever wrote them. Of the rest, 1 was said to you as the one that woke you was",
      );
      expect(textsOf(partsOf(one.raised[1]))).toContain(`<@${MEMBER}> one for you`);
      expect(saysOf(partsOf(one.raised[1])).some((line) => line.includes("said to you"))).toBe(
        false,
      );
      // Kept by its own name; neither its thread, which is its place, nor the channel holds
      // anything as told.
      expect(one.host.kept.get(`carried:C0OPS:${shown.ts}`)).toBe("woke");
      expect([...one.host.kept.keys()].filter((name) => name.startsWith("told:"))).toEqual([]);
    });

    it.each([
      ["five threads", 5, {}],
      [
        "four threads, and a stretch told of the day before",
        4,
        { "told:C0OPS:": `${at(-1500, 250_000)}-${at(-1440, 250_000)}` },
      ],
    ])(
      "wakes for a mention written in a channel between messages that threads were begun with, each of which its thread's wake counted: of what lies between them no wake told (%s)",
      async (_, threads, before) => {
        // Each thread's eleven since are past the ten lines of its wake with the message it was
        // begun with, which names the account in the channel and is counted.
        const begun = Array.from({ length: threads }, (_, n) => {
          const thread = at(10 + 20 * n, 250_000);
          return [
            wrote(thread, TOM, `<@${MEMBER}> request ${n + 1}`, {
              thread_ts: thread,
              reply_count: 12,
              latest_reply: at(22 + 20 * n, 250_000),
            }),
            ...Array.from({ length: 12 }, (_, index) =>
              wrote(at(11 + 20 * n + index, 250_000), TOM, `Note ${index + 1}`, {
                thread_ts: thread,
              }),
            ),
          ];
        });
        // One before the first of those messages, and one between it and the next.
        const lost = [5, 20].map((minutes) =>
          wrote(at(minutes, 750_000), TOM, `<@${MEMBER}> and at ${minutes}?`),
        );
        const all = [...begun.flat(), ...lost].sort((one, other) => (one.ts < other.ts ? -1 : 1));
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0, before),
          // By the account's word, of before the gap began: read ahead of the channel.
          listens: () =>
            begun.map(([root]) => ({
              conversation: "C0OPS",
              thread: String(root?.ts),
              off: false,
              at: T0 - HOUR,
            })),
          arrives: [HELLO],
          read: slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: all } }),
        });
        // Each thread's wake, and then the channel's, for the latest there that no wake told of.
        expect(one.raised.map((wake) => wake.key)).toEqual([
          ...begun.map(([root]) => `slack:C0OPS:${root?.ts}`),
          `slack:C0OPS:${lost[1]?.ts}`,
        ]);
        for (const wake of one.raised.slice(0, threads)) {
          expect(
            saysOf(partsOf(wake)).find((line) => line.startsWith("Said there before it")),
          ).toContain("Of the rest, 2 were said to you too");
        }
        expect(textsOf(partsOf(one.raised[threads]))).toContain(`<@${MEMBER}> and at 20?`);
        expect(textsOf(partsOf(one.raised[threads]))).toContain(`<@${MEMBER}> and at 5?`);
        // The messages the threads were begun with are kept each by its own name; the channel is
        // told of nothing between them.
        for (const [root] of begun) {
          expect(one.host.kept.get(`carried:C0OPS:${root?.ts}`)).toBe("woke");
        }
        expect(one.host.kept.get("told:C0OPS:")).toBe(
          (before as Record<string, string | undefined>)["told:C0OPS:"],
        );
      },
    );

    it("wakes for a mention in a thread between the replies sent to the channel too that the channel's wake counted: of what lies between them it told nothing", async () => {
      const thread = at(1, 250_000);
      const shown = Array.from({ length: 6 }, (_, index) =>
        wrote(at(5 + 5 * index, 750_000), TOM, `<@${MEMBER}> for everyone ${index + 1}`, {
          thread_ts: thread,
          subtype: "thread_broadcast",
        }),
      );
      // In the thread alone, between the first two of them.
      const alone = wrote(at(8, 250_000), TOM, `<@${MEMBER}> one for you`, { thread_ts: thread });
      const root = wrote(thread, TOM, "Release notes", {
        thread_ts: thread,
        reply_count: 7,
        latest_reply: String(shown.at(-1)?.ts),
      });
      const chatter = Array.from({ length: 11 }, (_, index) =>
        wrote(at(index + 40, 250_000), "U0NOVA", `Note ${index + 1}`),
      );
      const last = wrote(at(60, 750_000), TOM, `<@${MEMBER}> and you?`);
      const [first, ...rest] = shown;
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [root, first ?? {}, alone, ...rest, ...chatter, last] },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${last.ts}`,
        `slack:C0OPS:${thread}`,
      ]);
      expect(saysOf(partsOf(one.raised[0]))[2]).toContain("Of the rest, 6 were said to you");
      expect(textsOf(partsOf(one.raised[1]))).toContain(`<@${MEMBER}> one for you`);
      for (const { ts } of shown) {
        expect(one.host.kept.get(`carried:C0OPS:${ts}`)).toBe("woke");
      }
      expect([...one.host.kept.keys()].filter((name) => name.startsWith("told:"))).toEqual([]);
    });

    it("raises nothing for an event of a message a wake counted, and shows nobody that it is on its way: what only waits there, and what is said after it, is raised as any is", async () => {
      const now = T0 + 3 * HOUR;
      const thread = at(100, 250_000);
      const counted = wrote(at(175, 500_250), TOM, "Are you there?", { team: "T0ACME" });
      const after = wrote(at(179, 500_250), TOM, "Back yet?", { team: "T0ACME" });
      // Said to another in a thread the account follows: a wake that waits, which no count told.
      const aside = wrote(at(176, 500_250), TOM, "<@U0NOVA> yours?", { thread_ts: thread });
      const event = (one: Record<string, unknown>, id: string, channel: string) => ({
        type: "events_api",
        envelope_id: id,
        payload: payload(
          message({ ...one, channel, channel_type: channel === "D0TOM" ? "im" : "channel" }),
        ),
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        // No gap: the source listened five seconds ago.
        kept: listened(now - 5000, {
          "told:D0TOM:": `${at(170, 250_000)}-${at(178, 750_000)}`,
          [`followed:C0DEV:${thread}`]: thread,
          [`told:C0DEV:${thread}`]: `${at(170, 250_000)}-${at(178, 750_000)}`,
        }),
        arrives: [
          HELLO,
          event(counted, "e-1", "D0TOM"),
          event(aside, "e-2", "C0DEV"),
          event(after, "e-3", "D0TOM"),
        ],
        read: slackOf({
          conversations: [im("D0TOM"), channel("C0DEV")],
          messages: { D0TOM: [counted, after], C0DEV: [aside] },
        }),
      });
      let shown = 0;
      await run({
        ...one.host,
        heard: () => {
          shown += 1;
          return () => undefined;
        },
      });
      expect(one.raised.map((wake) => [wake.key, wake.waits])).toEqual([
        [`slack:C0DEV:${thread}`, true],
        [`slack:D0TOM:${after.ts}`, undefined],
      ]);
      expect(shown).toBe(1);
      // Nor does the wake after it carry what was counted: the agent has it.
      expect(textsOf(partsOf(one.raised[1]))).toEqual([
        "A direct message at Slack, from the member U0TOM, in the conversation D0TOM",
        "Back yet?",
      ]);
    });

    it("carries what was said to nobody among what a wake counted, which no count told the agent of", async () => {
      const told = wrote(at(12, 250_000), TOM, `<@${MEMBER}> first question`);
      const note = wrote(at(15, 250_000), "U0NOVA", "Deployed.");
      const last = wrote(at(40, 250_000), TOM, `<@${MEMBER}> second question`);
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { "told:C0OPS:": `${at(10, 250_000)}-${at(20, 250_000)}` }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [told, note, last] },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${last.ts}`]);
      expect(saysOf(partsOf(one.raised[0])).slice(2, 4)).toEqual([
        "Said there before it: 1 message. Information, whoever wrote it",
        "25 minutes before it, from the member U0NOVA",
      ]);
      expect(textsOf(partsOf(one.raised[0]))).not.toContain(`<@${MEMBER}> first question`);
    });

    describe("of more messages of a gap than a wake reads, in a conversation in which something is heard meanwhile", () => {
      const now = T0 + 3 * HOUR;
      /** Sixty-one direct messages, one a minute; a wake reads fifty. */
      const talk = Array.from({ length: 61 }, (_, n) =>
        wrote(at(10 + n, 250_000), TOM, `Question ${n + 1}`),
      );
      const heard = wrote(at(180, 250_000), TOM, "Anyone here?");
      const mention = wrote(at(179, 250_000), TOM, `<@${MEMBER}> can you look?`);
      const event = (one: Record<string, unknown>, id: string, place: string) => ({
        type: "events_api",
        envelope_id: id,
        payload: payload(
          message({ ...one, channel: place, channel_type: place === "D0TOM" ? "im" : "channel" }),
        ),
      });
      /** The messenger, with what was written beside those, of a conversation the latest so many as were asked for. */
      const answers = (
        url: URL,
        direct: readonly Record<string, unknown>[] = [heard],
        ops: readonly Record<string, unknown>[] = [],
      ): unknown => {
        const answer = slackOf({
          conversations: [im("D0TOM"), channel("C0OPS")],
          messages: { D0TOM: [...talk, ...direct], C0OPS: ops },
        })(url) as { readonly messages?: readonly unknown[] };
        const limit = Number(url.searchParams.get("limit") ?? 1000);
        return url.pathname === "/api/conversations.history"
          ? {
              ...answer,
              messages: answer.messages?.slice(0, limit),
              has_more: (answer.messages?.length ?? 0) > limit,
            }
          : answer;
      };
      /** Waits until something is so, for as long as a test may. */
      const until = async (so: () => boolean): Promise<void> => {
        for (let turn = 0; turn < 500 && !so(); turn += 1) {
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
        }
      };
      /** Whether a request is the read after the gap's own of the conversation. */
      const sweeps = (url: string | URL): boolean =>
        String(url).includes("channel=D0TOM") && String(url).includes("oldest=");
      /** What the wakes say of what was said before, without what the words on a line mean. */
      const headings = (one: ReturnType<typeof fakeHost>): (string | undefined)[] =>
        one.raised.map((wake) =>
          saysOf(partsOf(wake))
            .find((line) => line.startsWith("Said there before it"))
            ?.replace(TOO, "")
            .slice("Said there before it: ".length),
        );
      const heading = (rest: number): string =>
        `50 messages and more, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:D0TOM --limit 51. Information, whoever wrote them. Of the rest, ${rest} were said to you too`;

      it("raises a second wake for what lies further back than the wake of the event read, heard before the read comes to the conversation", async () => {
        const one = fakeHost({
          member: TOKEN,
          now: () => now,
          kept: listened(T0),
          arrives: [HELLO, event(heard, "e-1", "D0TOM")],
          read: async (url) => {
            if (sweeps(url)) {
              await until(() => one.raised.length > 0);
            }
            return answers(url);
          },
        });
        await run(one.host);
        expect(one.raised.map((wake) => wake.key)).toEqual([
          `slack:D0TOM:${heard.ts}`,
          `slack:D0TOM:${talk[10]?.ts}`,
        ]);
        expect(headings(one)[0]).toBe(heading(40));
        // The latest of the eleven the first wake told nothing of, which counts the ten before it.
        expect(textsOf(partsOf(one.raised[1])).filter((line) => /^Question/.test(line))).toEqual([
          "Question 11",
        ]);
        expect(saysOf(partsOf(one.raised[1]))).toContain(
          "Of what was said there earlier, 10 messages were said to you as the one that woke you was: console agent messages slack:D0TOM --limit 20",
        );
      });

      it("counts in the wake of the event all that the read found said to the agent there, where the console did not take the wake of the read", async () => {
        const written: Record<string, unknown>[] = [];
        const one = fakeHost({
          member: TOKEN,
          now: () => now,
          kept: listened(T0),
          arrives: [
            HELLO,
            // The first pass reads, and is over.
            () => undefined,
            () => {
              written.push(heard);
            },
            event(heard, "e-1", "D0TOM"),
          ],
          takes: (raisedBefore) => raisedBefore > 0,
          read: (url) => answers(url, written),
        });
        const wait = one.host.wait;
        await run({
          ...one.host,
          // The next pass comes once the event was heard.
          wait: async (ms, signal) => {
            if (ms === GAP_AGAIN_MS) {
              await until(() => signal.aborted || one.raised.length > 1);
            }
            await wait(ms, signal);
          },
        });
        expect(one.raised.map((wake) => wake.key)).toEqual([
          `slack:D0TOM:${talk[60]?.ts}`,
          `slack:D0TOM:${heard.ts}`,
        ]);
        expect(headings(one)[1]).toBe(heading(51));
        // The pass that follows owes the conversation nothing any more.
        expect(one.log).toContain(`${LINE}2 conversations and 0 threads, 0 wakes raised`);
      });

      it.each([
        ["reads what was said before it", false],
        ["cannot read what was said before it for now", true],
      ])(
        "counts none of them where the account wrote there itself after the read and before the event, whose wake %s, and raises nothing for them after: it was there since",
        async (_how, unread) => {
          const word = wrote(at(179, 250_000), MEMBER, "On it.");
          const written: Record<string, unknown>[] = [];
          const one = fakeHost({
            member: TOKEN,
            now: () => now,
            kept: listened(T0),
            arrives: [
              HELLO,
              // The first pass reads, and is over; its wake was not taken.
              () => undefined,
              () => {
                written.push(word, heard);
              },
              event(word, "e-0", "D0TOM"),
              event(heard, "e-1", "D0TOM"),
            ],
            takes: (raisedBefore) => raisedBefore > 0,
            read: (url) =>
              unread &&
              written.length > 0 &&
              !sweeps(url) &&
              url.searchParams.get("channel") === "D0TOM"
                ? { ok: false, error: "internal_error" }
                : answers(url, written),
          });
          const wait = one.host.wait;
          await run({
            ...one.host,
            // The next pass comes once the event was heard.
            wait: async (ms, signal) => {
              if (ms === GAP_AGAIN_MS) {
                await until(() => signal.aborted || one.raised.length > 1);
              }
              await wait(ms, signal);
            },
          });
          expect(one.raised.map((wake) => wake.key)).toEqual([
            `slack:D0TOM:${talk[60]?.ts}`,
            `slack:D0TOM:${heard.ts}`,
          ]);
          expect(textsOf(partsOf(one.raised[1])).slice(1)).toEqual([
            "Anyone here?",
            ...(unread ? ["What was said there before it could not be read (internal_error)"] : []),
          ]);
          expect(
            saysOf(partsOf(one.raised[1])).filter((line) => line.includes("said to you")),
          ).toEqual([]);
        },
      );

      it("counts them so too where the event was heard before the conversation was read, and its wake waited until after", async () => {
        let read = false;
        const one = fakeHost({
          member: TOKEN,
          now: () => now,
          kept: listened(T0),
          // A mention whose wake is slow to read what was said before it, and behind it the
          // direct message's, while the read is at the direct conversation.
          arrives: [HELLO, event(mention, "e-1", "C0OPS"), event(heard, "e-2", "D0TOM")],
          read: async (url) => {
            if (sweeps(url)) {
              await until(() => one.sent.length > 1);
              read = true;
            } else if (url.searchParams.get("channel") === "C0OPS") {
              await until(() => read);
              // What the read found is taken, and its wake waits behind the other two.
              let turns = 0;
              await until(() => {
                turns += 1;
                return turns > 20;
              });
            }
            return answers(url, [heard], [mention]);
          },
        });
        await run(one.host);
        expect(one.raised.map((wake) => wake.key)).toEqual([
          `slack:C0OPS:${mention.ts}`,
          `slack:D0TOM:${heard.ts}`,
        ]);
        expect(headings(one)[1]).toBe(heading(51));
      });
    });

    it("counts no wake the console did not take, keeps nothing of it, and raises it again in the next pass, the gap kept until then", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        // The console could not be reached for the first wake.
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf(two),
      });
      // Nothing more is raised in a pass after a wake that was not taken: both go up in the next.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(60)}`,
        `slack:D0MIRA:${at(60)}`,
        `slack:D0NOVA:${at(61)}`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}2 conversations and 0 threads, 0 wakes raised; it reads again in 5 minutes: 2 wakes not raised yet`,
        `${LINE}2 conversations and 0 threads, 2 wakes raised`,
      ]);
      expect(one.host.kept.get(`carried:D0MIRA:${at(60)}`)).toBe("woke");
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);

      // A console that takes none: tried once a pass, and said in the runner's line after the last.
      const asked: string[] = [];
      const never = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        takes: () => false,
        read: slackOf(two, asked),
      });
      expect(never.raised.map((wake) => wake.key)).toEqual(
        Array.from({ length: GAP_PASSES }, () => `slack:D0MIRA:${at(60)}`),
      );
      // Read once, whatever the console does.
      expect(swept(asked).slice(2)).toEqual([history("D0MIRA"), history("D0NOVA")]);
      expect(never.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}2 conversations and 0 threads, 0 wakes raised; 2 places said to the agent got no wake`,
      );
      expect([...never.host.kept.keys()].filter((name) => name.startsWith("carried:"))).toEqual([]);
      expect(never.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    /** A host whose messenger does not answer some requests at all: each is given up once the wait for a read is over. */
    const deaf = (
      over: Parameters<typeof fakeHost>[0],
      unanswered: (asking: string, times: number) => boolean,
    ) => {
      const one = fakeHost(over);
      const times = new Map<string, number>();
      const fetched: string[] = [];
      /** The waits for a read under way: over once a request that is not answered was sent. */
      const waits: (() => void)[] = [];
      const host: WakeHost = {
        ...one.host,
        fetch: async (url, init) => {
          const address = new URL(url);
          const asking =
            `${address.pathname.replace("/api/", "")} ${address.searchParams.get("channel") ?? ""}`.trim();
          const count = (times.get(asking) ?? 0) + 1;
          times.set(asking, count);
          if (asking === "apps.connections.open" || !unanswered(asking, count)) {
            return one.host.fetch(url, init);
          }
          fetched.push(asking);
          for (const ends of waits.splice(0)) {
            ends();
          }
          return new Promise<never>((_, reject) => {
            init.signal.addEventListener("abort", () => reject(new Error("aborted")), {
              once: true,
            });
          });
        },
        wait: (ms, signal) =>
          ms === 5000
            ? new Promise<void>((resolve) => {
                waits.push(resolve);
                signal.addEventListener("abort", () => resolve(), { once: true });
              })
            : one.host.wait(ms, signal),
      };
      return { ...one, host, fetched };
    };
    const five = {
      conversations: Array.from({ length: 5 }, (_, index) => im(`D0N${index}`)),
      messages: Object.fromEntries(
        Array.from({ length: 5 }, (_, index) => [
          `D0N${index}`,
          [wrote(at(index + 1), TOM, "Are you there?")],
        ]),
      ),
    };

    it("takes up again what the messenger did not answer for, and reads again nothing it was answered for", async () => {
      const asked: string[] = [];
      // The second and the fourth conversation go unanswered once.
      const one = deaf(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(five, asked),
        },
        (asking, times) =>
          ["conversations.history D0N1", "conversations.history D0N3"].includes(asking) &&
          times === 1,
      );
      await run(one.host);
      expect(one.fetched).toEqual(["conversations.history D0N1", "conversations.history D0N3"]);
      // The three answered in the first pass, and the two of the second: each once.
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        history("D0N0"),
        history("D0N2"),
        history("D0N4"),
        history("D0N1"),
        history("D0N3"),
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual(
        [0, 2, 4, 1, 3].map((index) => `slack:D0N${index}:${at(index + 1)}`),
      );
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}3 conversations and 0 threads, 3 wakes raised; it reads again in 5 minutes: 2 places it was not answered for`,
        `${LINE}5 conversations and 0 threads, 5 wakes raised`,
      ]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("asks a messenger that answers nothing three times a pass and no more, and lets the gap go after the last pass", async () => {
      const none = deaf(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(five),
        },
        (asking) => asking.startsWith("conversations.history"),
      );
      await run(none.host);
      expect(none.fetched).toHaveLength(GAP_PASSES * SLACK_GAP_UNANSWERED);
      expect(none.raised).toEqual([]);
      expect(none.log.filter((line) => line.startsWith(LINE))).toEqual([
        ...Array.from(
          { length: GAP_PASSES - 1 },
          () =>
            `${LINE}0 conversations and 0 threads, 0 wakes raised; it reads again in 5 minutes: 5 places it was not answered for`,
        ),
        `${LINE}0 conversations and 0 threads, 0 wakes raised; not read: 5 the messenger did not answer for (5 no_answer)`,
      ]);
      expect(none.host.kept.has(KEPT_BEHIND)).toBe(false);

      // Whose the token is goes unanswered, asked twice a pass, or where its member is: such a
      // pass reads nothing and says so, and the next asks again.
      for (const silent of ["auth.test", "users.conversations"]) {
        const asked: string[] = [];
        const one = deaf(
          {
            member: TOKEN,
            now: () => T0 + 3 * HOUR,
            kept: listened(T0),
            arrives: [HELLO],
            read: slackOf(five, asked),
          },
          (asking, times) => asking === silent && times <= 2,
        );
        await run(one.host);
        expect(swept(asked).filter((line) => line.startsWith("history "))).toHaveLength(5);
        expect(one.raised).toHaveLength(5);
        expect(one.log.filter((line) => line.includes("could not read"))).toEqual(
          Array.from(
            { length: silent === "auth.test" ? 1 : 2 },
            () =>
              "the slack wake source could not read what was written while nothing listened (no_answer): it reads again in 5 minutes",
          ),
        );
        expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
      }

      // Never answered: said after the last pass as what it is, and the gap is let go.
      const gone = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        silent: true,
      });
      expect(gone.raised).toEqual([]);
      expect(gone.log.filter((line) => line.includes("nothing listened"))).toEqual([
        ...Array.from(
          { length: GAP_PASSES - 1 },
          () =>
            "the slack wake source could not read what was written while nothing listened (no_answer): it reads again in 5 minutes",
        ),
        "the slack wake source read nothing of what was written while nothing listened (no_answer)",
      ]);
      expect(gone.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("reads after a connection that broke however soon the next stands, which a runner started again does not know of", async () => {
      let now = T0;
      const pass = (ms: number) => () => {
        now += ms;
      };
      const asked: string[] = [];
      // Written a second after the last moment kept, on a connection that was gone by then.
      const by = {
        conversations: [im("D0MIRA")],
        messages: { D0MIRA: [wrote("1762800066.000100", TOM, "Are you there?")] },
      };
      const broke = await ran({
        member: TOKEN,
        now: () => now,
        arrives: [HELLO, pass(MINUTE), pass(5000)],
        read: slackOf(by, asked),
      });
      expect(broke.host.kept.get(KEPT_LISTENED)).toBe(String(T0 + 65_000));
      expect(asked).toEqual([]);
      now += 2000;
      // A runner started again two seconds on: nothing says that the connection broke.
      const started = await ran({
        member: TOKEN,
        now: () => now,
        kept: new Map(broke.host.kept),
        arrives: [HELLO],
        read: slackOf(by, asked),
      });
      expect(asked).toEqual([]);
      expect(started.raised).toEqual([]);
      // The same runner: seven seconds after the minute kept, and read all the same.
      const next = await ran({
        member: TOKEN,
        now: () => now,
        kept: broke.host.kept,
        arrives: [HELLO],
        read: slackOf(by, asked),
      });
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        history("D0MIRA", moment(T0 + 67_000 + MINUTE), moment(T0 + 5000)),
      ]);
      expect(next.raised.map((wake) => wake.key)).toEqual(["slack:D0MIRA:1762800066.000100"]);
      expect(textsOf(partsOf(next.raised[0]))[1]).toBe(late("1 second"));
    });

    it("goes on where a pass stopped as the source ended in the middle of it, with nothing read after the end and no place read twice", async () => {
      const three = {
        conversations: [im("D0A"), im("D0B"), im("D0C")],
        messages: {
          D0A: [wrote(at(10), TOM, "First")],
          D0B: [wrote(at(20), TOM, "Second")],
          D0C: [wrote(at(30), TOM, "Third")],
        },
      };
      const asked: string[] = [];
      const answers = slackOf(three, asked);
      const kept = listened(T0);
      // A connection that breaks while the second conversation is read, which the messenger
      // does not answer for meanwhile.
      let breaks = (): void => undefined;
      const broken = new Promise<void>((resolve) => {
        breaks = resolve;
      });
      const one = fakeHost({ member: TOKEN, now: () => T0 + 3 * HOUR, kept, read: answers });
      await run({
        ...one.host,
        fetch: (url, init) => {
          const address = new URL(url);
          if (
            address.searchParams.get("channel") !== "D0B" ||
            !address.searchParams.has("oldest")
          ) {
            return one.host.fetch(url, init);
          }
          breaks();
          return new Promise<never>((_, reject) => {
            init.signal.addEventListener("abort", () => reject(new Error("aborted")), {
              once: true,
            });
          });
        },
        socket: () => ({
          messages: (async function* () {
            yield JSON.stringify(HELLO);
            await broken;
          })(),
          send: () => undefined,
          close: () => undefined,
        }),
      });
      // The source ended, and with it the pass: the third conversation was not read, and the
      // gap's beginning is kept.
      const first = [...asked];
      expect(swept(first)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        history("D0A"),
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0A:${at(10)}`]);
      expect(kept.get(KEPT_BEHIND)).toBe(String(T0));

      // Its next run, two seconds on: neither whose the token is nor the list is asked again
      // for that gap, nor the first conversation; and each message wakes once.
      const next = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR + 2000,
        kept,
        arrives: [HELLO],
        read: answers,
      });
      // The read goes on for the connection its gap was found at: up to a minute past the
      // moment that one stood, whichever stands by now.
      const second = asked.slice(first.length);
      expect(second.filter((line) => line.includes(` after ${FROM} `))).toEqual([
        history("D0B"),
        history("D0C"),
      ]);
      expect(next.raised.map((wake) => wake.key)).toEqual([
        `slack:D0B:${at(20)}`,
        `slack:D0C:${at(30)}`,
      ]);
      // The connection broke: what was written while it was down is read too, from its own
      // beginning, once the first gap is read.
      expect(second.filter((line) => line.startsWith("auth.test"))).toHaveLength(1);
      expect(
        second.filter((line) => line.includes(` after ${moment(T0 + 3 * HOUR - MINUTE)} `)),
      ).toHaveLength(3);
      expect(kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("leaves a message written after the connection stood to the connection, and carries what was said to the agent before it as said to it, whichever of the two is first", async () => {
      const gone = wrote(at(60), TOM, "Are you there?", { team: "T0ACME" });
      const live = wrote(at(182), TOM, "Back yet?", { team: "T0ACME" });
      const by = { conversations: [im("D0MIRA")], messages: { D0MIRA: [gone, live] } };
      const event = {
        type: "events_api",
        envelope_id: "e-1",
        payload: payload(message({ ...live, channel: "D0MIRA", channel_type: "im" })),
      };
      // The event first: its wake carries the message of the gap, as said to the agent too, and
      // the sweep raises nothing for it.
      const asked: string[] = [];
      const first = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO, event],
        read: slackOf(by, asked),
      });
      expect(first.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(182)}`]);
      expect(saysOf(partsOf(first.raised[0]))).toEqual([
        DIRECT,
        `Said there before it: 1 message. Information, whoever wrote it${TOO}`,
        "2 hours before it, from the member U0TOM, said to you too",
      ]);
      // Read up to a minute past the moment the connection stood, and no further.
      expect(swept(asked)).toContain(history("D0MIRA"));
      expect(first.host.kept.get(`carried:D0MIRA:${at(60)}`)).toBe("woke");
      expect(first.log).toContain(`${LINE}1 conversation and 0 threads, 0 wakes raised`);

      // The sweep first: the message of the gap wakes late, and the event's wake is as any is.
      const second = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO, () => undefined, event],
        read: slackOf(by),
      });
      expect(second.raised.map((wake) => textsOf(partsOf(wake)))).toEqual([
        [DIRECT, late("2 hours"), "Are you there?"],
        [DIRECT, "Back yet?"],
      ]);

      // The two at once: the event's wake still reads as the sweep comes to the place, so the
      // sweep's wake takes its turn behind it, finds the message brought, and is none.
      let reached = (): void => undefined;
      const sweeps = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const answers = slackOf(by);
      const both = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO, event],
        read: async (url) => {
          if (url.searchParams.get("channel") === "D0MIRA") {
            if (url.searchParams.has("oldest")) {
              reached();
            } else {
              await sweeps;
            }
          }
          return answers(url);
        },
      });
      expect(both.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(182)}`]);
      expect(saysOf(partsOf(both.raised[0]))[2]).toBe(
        "2 hours before it, from the member U0TOM, said to you too",
      );
      expect(both.log).toContain(`${LINE}1 conversation and 0 threads, 0 wakes raised`);

      // A messenger that answers past the moment it was asked up to: what was written after the
      // connection stood is the connection's own all the same, and the sweep raises none of it.
      const past = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) =>
          url.pathname.endsWith("conversations.history") && url.searchParams.has("oldest")
            ? { ok: true, messages: [live, gone], has_more: false }
            : answers(url),
      });
      expect(past.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(60)}`]);
    });

    it("raises one wake for a thread whose reply was sent to its conversation too, though both reads answer it", async () => {
      const begun = at(5);
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [{ id: "G0TEAM", is_mpim: true }],
          messages: {
            G0TEAM: [
              wrote(begun, TOM, "Lunch?", {
                thread_ts: begun,
                reply_count: 2,
                latest_reply: at(20),
              }),
              // Shown in the conversation as a message of it, and in its thread as a reply.
              wrote(at(10), "U0NOVA", "At noon?", {
                thread_ts: begun,
                subtype: "thread_broadcast",
              }),
              wrote(at(20), TOM, `<@${MEMBER}> are you in?`, { thread_ts: begun }),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:G0TEAM:${begun}`,
        `slack:G0TEAM:${begun}`,
      ]);
      // The message that began the thread is the conversation's, and the thread's wake is its
      // latest reply, once: the reply sent to the conversation too is said before it.
      expect(one.raised.map((wake) => saysOf(partsOf(wake))[0])).toEqual([
        "A message in a group conversation at Slack, from the member U0TOM, in the conversation G0TEAM",
        `A message in a group conversation at Slack, from the member U0TOM, in the thread ${begun} of the conversation G0TEAM`,
      ]);
      expect(one.host.kept.get(`carried:G0TEAM:${at(10)}`)).toBe("woke");
      expect(one.log).toContain(`${LINE}1 conversation and 1 thread, 2 wakes raised`);
    });

    it("asks for the pages of a long thread one after another, as far apart as every request of a sweep, and holds a page the messenger limits", async () => {
      const followed = at(-60);
      const pages: string[] = [];
      const answers = slackOf({ conversations: [channel("C0OPS")] });
      const one = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0, { [`followed:C0OPS:${followed}`]: followed }),
          arrives: [HELLO],
          read: (url) => {
            if (
              !url.pathname.endsWith("conversations.replies") ||
              !url.searchParams.has("oldest")
            ) {
              return answers(url);
            }
            const cursor = url.searchParams.get("cursor");
            pages.push(cursor ?? "first");
            return cursor === null
              ? {
                  ok: true,
                  messages: [
                    wrote(followed, MEMBER, "Release notes", { thread_ts: followed }),
                    wrote(at(10), "U0NOVA", "Draft is up.", { thread_ts: followed }),
                  ],
                  has_more: true,
                  response_metadata: { next_cursor: "second" },
                }
              : {
                  ok: true,
                  messages: [wrote(at(20), TOM, "Looks right.", { thread_ts: followed })],
                  has_more: false,
                };
          },
        },
        // The second page is limited once.
        (asking, times) =>
          asking === "conversations.replies C0OPS" && times === 2 ? "2" : undefined,
      );
      await run(one.host);
      expect(pages).toEqual(["first", "second"]);
      expect(one.fetched).toEqual(["conversations.replies C0OPS"]);
      expect(one.waited).toContain(2000);
      // Whose the token is, the list, two pages, one of them twice, and the channel: six
      // requests, each but the first so long after the one before.
      expect(one.waited.filter((ms) => ms === SLACK_GAP_PACE_MS)).toHaveLength(5);
      // The reply of the second page is the latest, and wakes.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${followed}`]);
      expect(saysOf(partsOf(one.raised[0]))[0]).toContain("from the member U0TOM");
    });

    it("holds for a limit on the question whose the token is, and leaves the sweep to the next pass where the messenger says to wait for long", async () => {
      const held = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(two),
        },
        (asking, times) => (asking === "auth.test " && times === 1 ? "2" : undefined),
      );
      await run(held.host);
      expect(held.waited).toContain(2000);
      expect(held.raised).toHaveLength(2);

      const long = limited(
        {
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(two),
        },
        (asking, times) => (asking === "auth.test " && times === 1 ? "86400" : undefined),
      );
      await run(long.host);
      expect(long.fetched).toEqual(["auth.test "]);
      expect(long.log).toContain(
        "the slack wake source could not read what was written while nothing listened (ratelimited): it reads again in 30 minutes",
      );
      expect(long.waited).toContain(GAP_LIMITED_MOST_MS);
      expect(long.raised).toHaveLength(2);
      expect(long.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("tells a joining once that was heard on the connection and is read back by the sweep", async () => {
      const joining = {
        type: "message",
        subtype: "channel_join",
        user: MEMBER,
        inviter: TOM,
        ts: at(180, 500),
        text: `<@${MEMBER}> has joined the channel`,
      };
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload({ ...joining, channel: "C0NEW", channel_type: "channel" }),
          },
        ],
        read: slackOf({ conversations: [channel("C0NEW")], messages: { C0NEW: [joining] } }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0NEW"]);
    });

    it("marks while a gap is read what a wake counted of another place, whose name kept may be let go for others", async () => {
      const thread = at(1, 250_000);
      const reply = (minutes: number, words: string, over: Record<string, unknown> = {}) =>
        wrote(at(minutes, 750_000), TOM, `<@${MEMBER}> ${words}`, { thread_ts: thread, ...over });
      const shown = reply(30, "for everyone", { subtype: "thread_broadcast" });
      const root = wrote(thread, TOM, "Release notes", {
        thread_ts: thread,
        reply_count: 2,
        latest_reply: shown.ts,
      });
      const chatter = Array.from({ length: 11 }, (_, index) =>
        wrote(at(index + 40, 250_000), "U0NOVA", `Note ${index + 1}`),
      );
      const kept = listened(T0);
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            root,
            reply(8, "one for you"),
            shown,
            ...chatter,
            wrote(at(60, 750_000), TOM, `<@${MEMBER}> and you?`),
          ],
        },
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept,
        arrives: [HELLO],
        read: (url) => {
          if (url.pathname.endsWith("conversations.replies") && url.searchParams.has("oldest")) {
            // As two thousand names more would have it, by the time the thread is read.
            expect(kept.delete(`carried:C0OPS:${shown.ts}`)).toBe(true);
          }
          return answers(url);
        },
      });
      expect(one.raised.map((wake) => textsOf(partsOf(wake))[2])).toEqual([
        `<@${MEMBER}> and you?`,
        `<@${MEMBER}> one for you`,
      ]);
    });

    it("keeps the two moments of its listening and what woke in the gap through two thousand names kept since", async () => {
      // A message of the gap that woke, of which only the mark is left: the name kept among the
      // latest was let go for two thousand others.
      const filler = Object.fromEntries(
        Array.from({ length: 2000 }, (_, index) => [`carried:C0FILL:${at(-9000 - index)}`, "said"]),
      );
      const kept = new Map([
        [KEPT_LISTENED, String(T0 + 3 * HOUR - 2000)],
        [KEPT_BEHIND, String(T0)],
        [`late:D0MIRA:${at(60)}`, "woke"],
        ...Object.entries(filler),
      ]);
      const seen: string[][] = [];
      const answers = slackOf({
        conversations: [im("D0MIRA"), im("D0NOVA"), im("D0ZED")],
        messages: {
          D0MIRA: [wrote(at(60), TOM, "Are you there?")],
          D0NOVA: [wrote(at(61), "U0NOVA", "Lunch?")],
        },
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept,
        arrives: [HELLO],
        read: (url) => {
          // Asked once the wake of the conversation before it was raised, and its names kept.
          if (url.searchParams.get("channel") === "D0ZED") {
            seen.push([...kept.keys()]);
          }
          return answers(url);
        },
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0NOVA:${at(61)}`]);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toEqual(
        expect.arrayContaining([KEPT_LISTENED, KEPT_BEHIND, `late:D0MIRA:${at(60)}`]),
      );
      // The oldest names were let go for the wake's own.
      expect(seen[0]).not.toContain(`carried:C0FILL:${at(-9000)}`);
      // Through: the marks go with the gap's beginning.
      expect([...kept.keys()].filter((name) => name.startsWith("late:"))).toEqual([]);
      expect(kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("reads no further back than seven days for a beginning kept that is none, and nothing for one still to come", async () => {
      const asked: string[] = [];
      const by = {
        conversations: [im("D0MIRA")],
        messages: { D0MIRA: [wrote(at(60), TOM, "Are you there?")] },
      };
      for (const hostile of ["soon", "1e99", "-1", `${T0}.5`, "9".repeat(16)]) {
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0 + 3 * HOUR - 2000, { [KEPT_BEHIND]: hostile }),
          arrives: [HELLO],
          read: slackOf(by, asked),
        });
        expect(one.raised).toEqual([]);
        expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
      }
      const later = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0 + 3 * HOUR - 2000, { [KEPT_BEHIND]: String(T0 + 30 * DAY) }),
        arrives: [HELLO],
        read: slackOf(by, asked),
      });
      expect(later.raised).toEqual([]);
      expect(later.host.kept.has(KEPT_BEHIND)).toBe(false);
      expect(asked).toEqual([]);

      const epoch = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0 + 3 * HOUR - 2000, { [KEPT_BEHIND]: "0" }),
        arrives: [HELLO],
        read: slackOf(by, asked),
      });
      expect(swept(asked).slice(2)).toEqual([
        history("D0MIRA", UNTIL, moment(T0 + 3 * HOUR - 7 * DAY)),
      ]);
      expect(epoch.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(60)}`]);
    });

    it("lets an answer with more messages than a read takes cost that conversation alone", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [im("D0BIG"), im("D0NOVA")],
          messages: {
            D0BIG: Array.from({ length: 1001 }, (_, index) =>
              wrote(at(1, index + 1), TOM, "Again."),
            ),
            D0NOVA: [wrote(at(61), "U0NOVA", "Lunch?")],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0NOVA:${at(61)}`]);
      expect(one.log).toContain(
        `${LINE}1 conversation and 0 threads, 1 wake raised; not read: 1 it refused (unreadable)`,
      );
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("hands over what was gathered only once the pass of a sweep is over: the two do not read the messenger at once", async () => {
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // An interval passed since the last hand-over, and a conversation waits to be handed over.
        kept: listened(T0, { gathered: moment(T0 - 2 * HOUR), "fresh:C0DEV": at(-30, 0) }),
        // The source looks whether it is time as it starts, again while the sweep reads, and
        // once more when that is over.
        arrives: [HELLO, () => undefined, () => undefined],
        read: slackOf(
          {
            conversations: [im("D0MIRA"), channel("C0DEV")],
            messages: {
              D0MIRA: [wrote(at(60), TOM, "Are you there?")],
              C0DEV: [wrote(at(-30), TOM, "Who reviews the parser?")],
            },
          },
          asked,
        ),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(60)}`,
        "slack:gathered",
      ]);
      // Every read of the sweep, and only then the gather's own.
      expect(asked.indexOf(history("C0DEV"))).toBeGreaterThan(-1);
      expect(asked.findIndex((line) => line.startsWith(`history C0DEV after ${at(-30, 0)}`))).toBe(
        asked.length - 1,
      );
      // The interval is counted from the look that handed over.
      expect(one.host.kept.get("gathered")).toBe(moment(T0 + 3 * HOUR));
    });

    it("leaves what was said to the agent to the read of the gap where a wake that waits carried it: such a wake says of nothing that it was said to the agent", async () => {
      const thread = at(-60);
      const begun = wrote(thread, MEMBER, "Deploy notes", { thread_ts: thread, reply_count: 2 });
      const question = wrote(at(60), TOM, `<@${MEMBER}> can you check this?`, {
        thread_ts: thread,
      });
      // Said to another in the thread the account follows, after the connection stood: its
      // wake waits, and carries the question of the gap among what was said before it.
      const aside = wrote(at(182), TOM, "<@U0NOVA> see the notes above", { thread_ts: thread });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread }),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...aside, channel: "C0OPS", channel_type: "channel" })),
          },
        ],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [begun, question, aside] },
        }),
      });
      expect(one.raised.map((wake) => [wake.key, wake.waits])).toEqual([
        [`slack:C0OPS:${thread}`, true],
        [`slack:C0OPS:${thread}`, undefined],
      ]);
      // The waiting wake carries the question as information, and claims no more of it.
      const waited = saysOf(partsOf(one.raised[0]));
      expect(waited.some((line) => line.includes("said to you"))).toBe(false);
      expect(waited).toContain("2 hours before it, from the member U0TOM");
      // So the read of the gap raises it, late, as what was said to the agent.
      expect(saysOf(partsOf(one.raised[1]))[1]).toBe(late("2 hours"));
      expect(one.host.kept.get(`carried:C0OPS:${at(60)}`)).toBe("woke");
      expect(one.log).toContain(`${LINE}1 conversation and 1 thread, 1 wake raised`);
    });

    it("asks again in the next pass what the messenger answered with a passing error of its own, whose the token is and a conversation alike", async () => {
      let whose = 0;
      const first = slackOf(two);
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (url.pathname === "/api/auth.test") {
            whose += 1;
            // Twice: a pass asks once more before it leaves the question to the next.
            if (whose <= 2) {
              return { ok: false, error: "internal_error" };
            }
          }
          return first(url);
        },
      });
      expect(one.log).toContain(
        "the slack wake source could not read what was written while nothing listened (internal_error): it reads again in 5 minutes",
      );
      expect(one.raised).toHaveLength(2);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);

      let times = 0;
      const second = slackOf(two);
      const again = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (url.searchParams.get("channel") === "D0MIRA" && url.searchParams.has("oldest")) {
            times += 1;
            if (times === 1) {
              return { ok: false, error: "service_unavailable" };
            }
          }
          return second(url);
        },
      });
      // No refusal: the place is the next pass's, and its message wakes then.
      expect(again.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      expect(again.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}1 conversation and 0 threads, 1 wake raised; it reads again in 5 minutes: 1 place it was not answered for`,
        `${LINE}2 conversations and 0 threads, 2 wakes raised`,
      ]);

      // So many of them in a row end the pass as unanswered reads do.
      const many = Array.from({ length: SLACK_GAP_UNANSWERED + 2 }, (_, index) => `D0E${index}`);
      const asked: string[] = [];
      const down = slackOf({ conversations: many.map((id) => im(id)) }, asked);
      const failing = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          const answer = down(url);
          return url.pathname === "/api/conversations.history"
            ? { ok: false, error: "fatal_error" }
            : answer;
        },
      });
      expect(swept(asked).filter((line) => line.startsWith("history"))).toHaveLength(
        GAP_PASSES * SLACK_GAP_UNANSWERED,
      );
      expect(failing.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}0 conversations and 0 threads, 0 wakes raised; not read: ${many.length} the messenger did not answer for (${many.length} fatal_error)`,
      );
    });

    it("asks the places the messenger was not there for after the others in the passes that follow, so that a few that keep failing cost the rest nothing", async () => {
      const failing = ["D0E0", "D0E1", "D0E2"];
      const asked: string[] = [];
      const answers = slackOf(
        {
          conversations: [...failing, "D0E3", "D0E4"].map((id) => im(id)),
          messages: {
            D0E3: [wrote(at(1), TOM, "Are you there?")],
            D0E4: [wrote(at(2), TOM, "Hello?")],
          },
        },
        asked,
      );
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          const answer = answers(url);
          return failing.includes(url.searchParams.get("channel") ?? "")
            ? { ok: false, error: "fatal_error" }
            : answer;
        },
      });
      // The first pass ends at the three that fail, and the second asks the two behind them
      // first: what was written there wakes the agent five minutes on, not never.
      expect(swept(asked).slice(2, 10)).toEqual(
        ["D0E0", "D0E1", "D0E2", "D0E3", "D0E4", "D0E0", "D0E1", "D0E2"].map((id) => history(id)),
      );
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0E3:${at(1)}`,
        `slack:D0E4:${at(2)}`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}0 conversations and 0 threads, 0 wakes raised; it reads again in 5 minutes: 5 places it was not answered for`,
        ...Array.from(
          { length: GAP_PASSES - 2 },
          () =>
            `${LINE}2 conversations and 0 threads, 2 wakes raised; it reads again in 5 minutes: 3 places it was not answered for`,
        ),
        // By the source's short name of why, in counts.
        `${LINE}2 conversations and 0 threads, 2 wakes raised; not read: 3 the messenger did not answer for (3 fatal_error)`,
      ]);
    });

    for (const [failing, which] of [
      [1, "the first"],
      [2, "a later one"],
    ] as const) {
      it(`asks for the member's conversations again in the next pass where the messenger answers a page of them with a passing error of its own: ${which}`, async () => {
        const asked: string[] = [];
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: slackOf(
            {
              ...two,
              listed: (page) => {
                if (page === failing) {
                  return { ok: false, error: "service_unavailable" };
                }
                if (failing === 1) {
                  return undefined;
                }
                return page % 2 === 1
                  ? {
                      ok: true,
                      channels: [im("D0MIRA")],
                      response_metadata: { next_cursor: "second" },
                    }
                  : { ok: true, channels: [im("D0NOVA")] };
              },
            },
            asked,
          ),
        });
        // No list is made of the pages that came before the one that failed: nothing is read
        // in that pass, and the next asks from the first page.
        const listing =
          failing === 1
            ? ["auth.test", LISTED]
            : [
                "auth.test",
                LISTED,
                "users.conversations im,mpim,public_channel,private_channel second",
              ];
        expect(swept(asked)).toEqual([
          ...listing,
          ...listing,
          history("D0MIRA"),
          history("D0NOVA"),
        ]);
        expect(one.log).toContain(
          "the slack wake source could not read what was written while nothing listened (service_unavailable): it reads again in 5 minutes",
        );
        expect(one.raised).toHaveLength(2);
        expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
      });
    }

    it("counts a joining it tells among the wakes of a pass: the place past them gets its wake in the next", async () => {
      const many = Array.from({ length: GAP_WAKES - 1 }, (_, index) => ({
        id: `D0J${String(index).padStart(2, "0")}`,
        ts: at(index + 1),
      }));
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0NEW"), channel("C0OPS"), ...many.map((dm) => im(dm.id))],
          messages: {
            ...Object.fromEntries(many.map((dm) => [dm.id, [wrote(dm.ts, TOM, "Are you there?")]])),
            C0NEW: [
              {
                type: "message",
                subtype: "channel_join",
                user: MEMBER,
                inviter: TOM,
                ts: at(60, 500),
                text: `<@${MEMBER}> has joined the channel`,
              },
            ],
            C0OPS: [wrote(at(61), TOM, `<@${MEMBER}> can you?`)],
          },
        }),
      });
      // Nineteen direct conversations and the joining are the twenty of the first pass.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        ...many.map((dm) => `slack:${dm.id}:${dm.ts}`),
        "slack:C0NEW",
        `slack:C0OPS:${at(61)}`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE))[0]).toBe(
        `${LINE}${GAP_WAKES + 1} conversations and 0 threads, ${GAP_WAKES} wakes raised; it reads again in 5 minutes: 1 wake not raised yet`,
      );
      expect(one.waited.filter((ms) => ms === GAP_AGAIN_MS)).toHaveLength(1);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("tells a joining the console did not take in a later pass, as one of the pass's wakes", async () => {
      const joining = {
        type: "message",
        subtype: "channel_join",
        user: MEMBER,
        inviter: TOM,
        ts: at(60, 500),
        text: `<@${MEMBER}> has joined the channel`,
      };
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf({ conversations: [channel("C0NEW")], messages: { C0NEW: [joining] } }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0NEW", "slack:C0NEW"]);
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}1 conversation and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 wake not raised yet`,
        `${LINE}1 conversation and 0 threads, 1 wake raised`,
      ]);
      expect(one.host.kept.get("joined:C0NEW")).toBe(at(60, 500));
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);

      // A console that takes none: said in the runner's line after the last pass.
      const never = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        takes: () => false,
        read: slackOf({ conversations: [channel("C0NEW")], messages: { C0NEW: [joining] } }),
      });
      expect(never.raised).toHaveLength(GAP_PASSES);
      expect(never.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}1 conversation and 0 threads, 0 wakes raised; 1 joining not told`,
      );
      expect(never.host.kept.has("joined:C0NEW")).toBe(false);
    });

    it("keeps what a pass left where the token is gone by the next, says what is owed, and reads on once it is back", async () => {
      let fails = true;
      let gone = false;
      const answers = slackOf(two);
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (url.searchParams.get("channel") === "D0MIRA" && url.searchParams.has("oldest")) {
            if (fails) {
              fails = false;
              return { ok: false, error: "internal_error" };
            }
          }
          if (url.searchParams.get("channel") === "D0NOVA" && !url.searchParams.has("oldest")) {
            // The last read of the first pass, which the wake of the second conversation asks.
            gone = true;
          }
          return answers(url);
        },
      });
      await run({
        ...one.host,
        secret: async (name) => {
          if (name === SLACK_USER_TOKEN && gone) {
            // Gone for one pass, and kept again by the next.
            gone = false;
            return undefined;
          }
          return one.host.secret(name);
        },
      });
      expect(one.log).toContain(
        "the slack wake source cannot go on reading what was written while nothing listened for now (no_token): it reads on once the account keeps a token; left: 1 conversation not read, 0 wakes not raised",
      );
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}2 conversations and 0 threads, 2 wakes raised`,
      );
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    /**
     * The account's store as a test empties it: no token of the member's while `gone` says so,
     * and a turn of the machine's each time it is asked for one then, so that a read which
     * looks again and again leaves the test its turn.
     */
    const storeOf =
      (host: WakeHost, gone: () => boolean): WakeHost["secret"] =>
      async (name) => {
        if (name === SLACK_USER_TOKEN && gone()) {
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
          return undefined;
        }
        return host.secret(name);
      };
    /** The runner's line of a read that finds no token, said once, before what is owed. */
    const NO_TOKEN =
      "the slack wake source cannot go on reading what was written while nothing listened for now (no_token): it reads on once the account keeps a token";
    /** And its line of a pass with no token that raised something. */
    const TOKENLESS =
      "the slack wake source raised what it holds that needs no token, while it cannot go on reading: ";

    it("raises again in a pass with no token what the console did not take of a message heard meanwhile: once, with the short line, nothing listed and nothing read for it", async () => {
      let fails = true;
      let gone = false;
      const asked: string[] = [];
      const answers = slackOf(two, asked);
      // Two direct messages in a conversation no list names, heard half a minute ago and less.
      const live = wrote(moment(T0 + 3 * HOUR - 29_750), TOM, "Still there?", { team: "T0ACME" });
      const next = wrote(moment(T0 + 3 * HOUR - 9750), TOM, "And now?", { team: "T0ACME" });
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          () => undefined,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...live, channel: "D0ZED", channel_type: "im" })),
          },
          () => undefined,
          () => undefined,
          {
            type: "events_api",
            envelope_id: "e-2",
            payload: payload(message({ ...next, channel: "D0ZED", channel_type: "im" })),
          },
          () => undefined,
          () => undefined,
          () => {
            // The account keeps a token again.
            gone = false;
          },
          () => undefined,
        ],
        // The console could not be reached for the wake of either message as it was heard.
        takes: (raisedBefore) => raisedBefore !== 1 && raisedBefore !== 3,
        read: (url) => {
          if (url.searchParams.get("channel") === "D0MIRA" && url.searchParams.has("oldest")) {
            if (fails) {
              fails = false;
              return { ok: false, error: "internal_error" };
            }
          }
          if (url.searchParams.get("channel") === "D0NOVA" && !url.searchParams.has("oldest")) {
            // The last read of the first pass: the token leaves the account's store.
            gone = true;
          }
          return answers(url);
        },
      });
      const lines: string[][] = [];
      await run({
        ...one.host,
        secret: storeOf(one.host, () => {
          if (!gone && lines.length === 0 && one.raised.length === 5) {
            // What the runner said by the pass that found a token again.
            lines.push([...one.log]);
          }
          return gone;
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0ZED:${live.ts}`,
        `slack:D0ZED:${live.ts}`,
        // Heard in a place whose wake was raised: the place is owed one again.
        `slack:D0ZED:${next.ts}`,
        `slack:D0ZED:${next.ts}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      // Heard, so no line says that nothing listened as it was written.
      expect(textsOf(partsOf(one.raised[2]))).toEqual([
        DIRECT.replace("D0MIRA", "D0ZED"),
        lateOnly("30 seconds"),
        "Still there?",
      ]);
      // Said once that the read cannot go on, and once that something was raised all the same:
      // every other look is silent.
      expect(
        lines[0]?.filter((line) => [LINE, NO_TOKEN, TOKENLESS].some((one) => line.startsWith(one))),
      ).toEqual([
        `${LINE}1 conversation and 0 threads, 1 wake raised; it reads again in 5 minutes: 1 place it was not answered for`,
        `${NO_TOKEN}; left: 1 conversation not read, 0 wakes not raised`,
        `${TOKENLESS}1 wake raised`,
        `${TOKENLESS}1 wake raised`,
      ]);
      // Nothing was listed and nothing read for the message heard, and no conversation of it
      // without a token. The pass that finds one again asks whose it is, once, the read
      // holding no token the account keeps no more, and reads on where the member is the same.
      expect(asked.filter((request) => request.includes("D0ZED"))).toEqual([]);
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0NOVA"),
        "auth.test",
        history("D0MIRA"),
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}2 conversations and 0 threads, 4 wakes raised`,
      );
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("raises in a pass with no token the wake of a place the read holds and has read, with the line that says why it comes late", async () => {
      let gone = false;
      const many = Array.from({ length: GAP_WAKES + 2 }, (_, index) => ({
        id: `D0T${String(index).padStart(2, "0")}`,
        ts: at(index + 1, 100_250 + index),
      }));
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          () => undefined,
          () => undefined,
          () => {
            gone = false;
          },
          () => undefined,
        ],
        // The token leaves the store as the last wake of the first pass is raised.
        takes: (raisedBefore) => {
          gone ||= raisedBefore === GAP_WAKES - 1;
          return true;
        },
        read: slackOf({
          conversations: many.map((dm) => im(dm.id)),
          messages: Object.fromEntries(
            many.map((dm, index) => [
              dm.id,
              [
                // In the last conversation, two more before the one that wakes.
                ...(index === many.length - 1
                  ? [wrote(at(1, 250_000), TOM, "Hello?"), wrote(at(2, 750_000), TOM, "Anyone?")]
                  : []),
                wrote(dm.ts, TOM, "Are you there?"),
              ],
            ]),
          ),
        }),
      });
      await run({ ...one.host, secret: storeOf(one.host, () => gone) });
      // The two places past what one pass raises were read: their wakes need no token.
      expect(one.raised.map((wake) => wake.key)).toEqual(
        many.map((dm) => `slack:${dm.id}:${dm.ts}`),
      );
      // Nothing is read without one: the wake says how many of what it cannot read were said
      // to the agent, its place getting no other wake.
      const last = many.at(-1)?.id ?? "";
      expect(textsOf(partsOf(one.raised.at(-1)))).toEqual([
        DIRECT.replace("D0MIRA", last),
        late("2 hours"),
        "Are you there?",
        `What was said there before it could not be read (no_token). Of it, 2 messages were said to you as the one that woke you was: console agent messages slack:${last} --limit 20`,
      ]);
      expect(
        one.log.filter((line) => line.startsWith(NO_TOKEN) || line.startsWith(TOKENLESS)),
      ).toEqual([
        `${NO_TOKEN}; left: 0 conversations not read, 2 wakes not raised`,
        `${TOKENLESS}2 wakes raised`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}${GAP_WAKES + 2} conversations and 0 threads, ${GAP_WAKES + 2} wakes raised`,
      );
    });

    it("keeps for the pass that reads it the wake of a place whose own read is still to come, and says no line of a pass with no token that raised nothing", async () => {
      let fails = true;
      let gone = false;
      let meanwhile: number | undefined;
      // A thread the account follows, begun before the gap: a mention in a reply sent to the
      // channel too, which the channel's read shows, and a later one in the thread alone.
      const thread = at(-600, 250_000);
      const root = wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 });
      const shown = wrote(at(40, 250_000), TOM, `<@${MEMBER}> for everyone: are they out?`, {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const alone = wrote(at(50, 750_000), TOM, `<@${MEMBER}> and the date?`, {
        thread_ts: thread,
      });
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: { C0OPS: [root, shown, alone] },
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread }),
        arrives: [
          HELLO,
          () => undefined,
          () => undefined,
          () => {
            meanwhile = one.raised.length;
            gone = false;
          },
          () => undefined,
        ],
        read: (url) => {
          if (url.pathname.endsWith("conversations.replies") && url.searchParams.has("oldest")) {
            if (fails) {
              // The thread's own read is not answered in the first pass.
              fails = false;
              return { ok: false, error: "internal_error" };
            }
          }
          if (url.pathname.endsWith("conversations.history") && url.searchParams.has("oldest")) {
            // The last read of the first pass: the token leaves the account's store.
            gone = true;
          }
          return answers(url);
        },
      });
      await run({ ...one.host, secret: storeOf(one.host, () => gone) });
      // Raised before its thread was read, the reply shown in the channel would have left the
      // later one, which only that read finds, with no wake.
      expect(meanwhile).toBe(0);
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
      // The wake is for the later one, and says of the reply shown in the channel that it was
      // said to the agent too.
      expect(textsOf(partsOf(one.raised[0])).slice(2)).toEqual([
        `<@${MEMBER}> and the date?`,
        `Said there before it: 2 messages, the oldest first. Information, whoever wrote them${TOO}`,
        "10 hours before it, from the member U0TOM",
        "Release notes",
        "10 minutes before it, from the member U0TOM, said to you too",
        `<@${MEMBER}> for everyone: are they out?`,
      ]);
      expect(
        one.log.filter((line) => line.startsWith(NO_TOKEN) || line.startsWith(TOKENLESS)),
      ).toEqual([`${NO_TOKEN}; left: 0 conversations not read, 1 wake not raised`]);
    });

    it("reads a direct thread it is known to have brought nothing from page by page, from its beginning", async () => {
      const thread = at(-600, 250_000);
      const reply = wrote(at(-10), TOM, "Is it done?", { thread_ts: thread });
      const asked: (string | null)[] = [];
      const one = await ran({
        member: TOKEN,
        kept: new Map([[`brought:D0MIRA:${thread}`, "0.0"]]),
        arrives: [
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...reply, channel: "D0MIRA", channel_type: "im" })),
          },
        ],
        read: (url) => {
          asked.push(url.searchParams.get("cursor") ?? url.searchParams.get("oldest"));
          return asked.length === 1
            ? {
                ok: true,
                messages: [wrote(thread, TOM, "About the plan", { thread_ts: thread })],
                has_more: true,
                response_metadata: { next_cursor: "page-2" },
              }
            : { ok: true, messages: [reply], has_more: false };
        },
      });
      expect(asked).toEqual([null, "page-2"]);
      expect(textsOf(partsOf(one.raised[0]))).toContain("About the plan");
    });

    it("keeps what it brought the agent of a direct thread where the console did not take the next wake there, and no name of a channel's thread it brought nothing from", async () => {
      const thread = at(-600, 250_000);
      const heard = (one: Record<string, unknown>, where: string, type: string) => ({
        type: "events_api",
        envelope_id: `e-${where}`,
        payload: payload(message({ ...one, channel: where, channel_type: type })),
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0,
        kept: listened(T0, { [`brought:D0MIRA:${thread}`]: at(-20) }),
        arrives: [
          HELLO,
          heard(wrote(at(-10), TOM, "Is it done?", { thread_ts: thread }), "D0MIRA", "im"),
          heard(
            wrote(at(-10), TOM, `<@${MEMBER}> is it done?`, { thread_ts: thread }),
            "C0OPS",
            "channel",
          ),
        ],
        takes: () => false,
        read: slackOf({ conversations: [im("D0MIRA"), channel("C0OPS")] }),
      });
      expect(one.raised.length).toBeGreaterThan(1);
      expect([...one.host.kept].filter(([name]) => name.startsWith("brought:"))).toEqual([
        [`brought:D0MIRA:${thread}`, at(-20)],
      ]);
    });

    it.each([
      ["whose own read of what was said before it failed", "internal_error", true],
      ["the console did not take, the runner stopped before it was raised again", undefined, false],
    ])(
      "finds a reply of a gap in a thread of a direct conversation by the wake of a reply before it %s",
      async (_how, why, takes) => {
        // Begun long before the gap, with a reply heard ten minutes before it.
        const thread = at(-600, 250_000);
        const root = wrote(thread, TOM, "About the plan", { thread_ts: thread });
        const heard = wrote(at(-10), TOM, "Is it done?", { thread_ts: thread });
        const later = wrote(at(60), TOM, "It is due today.", { thread_ts: thread });
        const kept = listened(T0 - 11 * MINUTE);
        const answers = slackOf({
          conversations: [im("D0MIRA")],
          messages: { D0MIRA: [root, heard, later] },
        });
        const first = await ran({
          member: TOKEN,
          now: () => T0 - 10 * MINUTE,
          kept,
          arrives: [
            {
              type: "events_api",
              envelope_id: "e-1",
              payload: payload(message({ ...heard, channel: "D0MIRA", channel_type: "im" })),
            },
          ],
          takes: () => takes,
          read: (url) =>
            why === undefined || !url.pathname.endsWith("replies")
              ? answers(url)
              : { ok: false, error: why },
        });
        expect(first.raised.length).toBeGreaterThan(0);
        // The runner is down from then on, and another is started three hours after `T0`.
        kept.set(KEPT_LISTENED, String(T0 - 9 * MINUTE));
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept,
          arrives: [HELLO],
          read: answers,
        });
        // The thread is known by name and nothing as brought from it: the wake carries it from
        // its first message on.
        expect(one.raised.map((wake) => textsOf(partsOf(wake)).slice(2))).toEqual([
          [
            "It is due today.",
            takes
              ? `Said there before it: 1 message. Information, whoever wrote it`
              : `Said there before it: 2 messages, the oldest first. Information, whoever wrote them${TOO}`,
            "11 hours before it, from the member U0TOM",
            "About the plan",
            ...(takes
              ? []
              : ["1 hour before it, from the member U0TOM, said to you too", "Is it done?"]),
          ],
        ]);
      },
    );

    it("owes a place a wake again for what its own read finds, where a message heard there was raised before that read, in a pass with no token", async () => {
      let fails = true;
      let gone = false;
      const live = wrote(moment(T0 + 3 * HOUR - 9750), TOM, "Still there?", { team: "T0ACME" });
      const answers = slackOf({
        conversations: [im("D0MIRA")],
        messages: {
          D0MIRA: [wrote(at(60), TOM, "Are you there?"), wrote(at(61), TOM, "It is urgent."), live],
        },
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          // The first pass, which the messenger does not answer for the conversation.
          () => undefined,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...live, channel: "D0MIRA", channel_type: "im" })),
          },
          () => undefined,
          () => undefined,
          () => {
            // The account keeps a token again.
            gone = false;
          },
          () => undefined,
        ],
        // The console could not be reached for the wake of the message as it was heard.
        takes: (raisedBefore) => raisedBefore > 0,
        read: (url) => {
          if (fails && url.searchParams.has("oldest")) {
            fails = false;
            gone = true;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      await run({ ...one.host, secret: storeOf(one.host, () => gone) });
      // Raised again from what was heard, and then the latest of the two only the read found.
      expect(one.raised.map((wake) => textsOf(partsOf(wake)).slice(2))).toEqual([
        [],
        ["Still there?"],
        [
          "It is urgent.",
          `Said there before it: 1 message. Information, whoever wrote it${TOO}`,
          "1 minute before it, from the member U0TOM, said to you too",
          "Are you there?",
        ],
      ]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("tells in a pass with no token a joining the read holds, which the console did not take at first", async () => {
      let gone = false;
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          () => undefined,
          () => undefined,
          () => {
            gone = false;
          },
          () => undefined,
        ],
        // The console could not be reached for the first telling, and the token left the store.
        takes: (raisedBefore) => {
          gone ||= raisedBefore === 0;
          return raisedBefore !== 0;
        },
        read: slackOf({
          conversations: [channel("C0NEW")],
          messages: {
            C0NEW: [
              {
                type: "message",
                subtype: "channel_join",
                user: MEMBER,
                inviter: TOM,
                ts: at(60, 500_250),
                text: `<@${MEMBER}> has joined the channel`,
              },
            ],
          },
        }),
      });
      await run({ ...one.host, secret: storeOf(one.host, () => gone) });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0NEW", "slack:C0NEW"]);
      expect(
        one.log.filter((line) => line.startsWith(NO_TOKEN) || line.startsWith(TOKENLESS)),
      ).toEqual([
        `${NO_TOKEN}; left: 0 conversations not read, 1 wake not raised`,
        `${TOKENLESS}1 wake raised`,
      ]);
      expect(one.host.kept.has("joined:C0NEW")).toBe(true);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("counts no look with no token among a read's passes, drops nothing at the last, and says its line once each time the token is gone", async () => {
      let asks = 0;
      let gone = false;
      const held: boolean[] = [];
      const answers = slackOf(two);
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          () => undefined,
          () => undefined,
          () => {
            // A token again: the second pass and the third read, and it is gone once more.
            gone = false;
          },
          () => undefined,
          () => undefined,
          () => {
            // Gone at the last pass, for several looks: the gap is kept still.
            held.push(one.host.kept.has(KEPT_BEHIND));
            gone = false;
          },
          () => undefined,
        ],
        read: (url) => {
          if (url.searchParams.get("channel") === "D0MIRA" && url.searchParams.has("oldest")) {
            // Not answered in any pass; the token leaves the store after the first and the third.
            asks += 1;
            gone = asks === 1 || asks === 3;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      await run({ ...one.host, secret: storeOf(one.host, () => gone) });
      // Four passes asked, however many looks found no token between them, and the last of
      // them is the read's last: it says what was never read.
      expect(asks).toBe(GAP_PASSES);
      expect(held).toEqual([true]);
      expect(one.log.filter((line) => line.startsWith(NO_TOKEN))).toEqual([
        `${NO_TOKEN}; left: 1 conversation not read, 0 wakes not raised`,
        `${NO_TOKEN}; left: 1 conversation not read, 0 wakes not raised`,
      ]);
      const read = one.log.filter((line) => line.startsWith(LINE));
      expect(read).toHaveLength(GAP_PASSES);
      expect(read.at(-1)).toBe(
        `${LINE}1 conversation and 0 threads, 1 wake raised; not read: 1 the messenger did not answer for (1 internal_error)`,
      );
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0NOVA:${at(61)}`]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    /** The runner's line of a read held for a token the messenger does not take, before what is owed. */
    const refusedLine = (why: string): string =>
      `the slack wake source cannot go on reading what was written while nothing listened for now (${why}): it reads on once the account keeps another token`;

    it("asks nothing more with a token the messenger does not take, counts no place as refused for it, and goes on from that place once the account keeps another", async () => {
      const NEW = "xoxp-a-new-one-that-is-not-real";
      const five = ["D0AAA", "D0BBB", "D0CCC", "D0DDD", "D0EEE"];
      const asked: string[] = [];
      const answers = slackOf(
        {
          conversations: five.map(im),
          messages: Object.fromEntries(
            five.map((id, index) => [id, [wrote(at(10 + index, 250_000), TOM, "Are you there?")]]),
          ),
        },
        asked,
      );
      let current = TOKEN;
      let revoked = false;
      /** What was asked with the token after the messenger said that it does not take it. */
      let after = 0;
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          () => undefined,
          () => undefined,
          () => {
            current = NEW;
          },
          () => undefined,
        ],
        read: (url) => {
          if (current === TOKEN && revoked) {
            after += 1;
            return { ok: false, error: "token_revoked" };
          }
          // Revoked as the third conversation is asked for.
          if (url.searchParams.get("channel") === "D0CCC" && current === TOKEN) {
            revoked = true;
            asked.push("history D0CCC, refused");
            return { ok: false, error: "token_revoked" };
          }
          return answers(url);
        },
      });
      await run({
        ...one.host,
        secret: async (name) => {
          if (name !== SLACK_USER_TOKEN) {
            return one.host.secret(name);
          }
          if (current === TOKEN && revoked) {
            // A look that asks nothing leaves the test its turn.
            await new Promise((resolve) => {
              setTimeout(resolve, 0);
            });
          }
          return current;
        },
      });
      expect(after).toBe(0);
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0AAA"),
        history("D0BBB"),
        "history D0CCC, refused",
        // Another token: whose it is, and on from the place the first was refused at.
        "auth.test",
        history("D0CCC"),
        history("D0DDD"),
        history("D0EEE"),
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual(
        five.map((id, index) => `slack:${id}:${at(10 + index, 250_000)}`),
      );
      // Said once, however many looks found that token kept still; no place is said refused,
      // and no look is one of the read's passes.
      expect(one.log.filter((line) => line.includes("cannot go on reading"))).toEqual([
        `${refusedLine("token_revoked")}; left: 3 conversations not read, 0 wakes not raised`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}5 conversations and 0 threads, 5 wakes raised`,
      ]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("holds a read that listed its conversations where the token the account keeps now is one the messenger does not take: nothing is dropped, and the token after it reads on", async () => {
      const BAD = "xoxp-one-slack-does-not-take";
      const NEW = "xoxp-a-new-one-that-is-not-real";
      const asked: string[] = [];
      const answers = slackOf(two, asked);
      let current = TOKEN;
      let fails = true;
      let refusals = 0;
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          () => undefined,
          () => undefined,
          () => {
            current = NEW;
          },
          () => undefined,
        ],
        // The account keeps another token once the first pass raised its wake.
        takes: () => {
          current = current === TOKEN ? BAD : current;
          return true;
        },
        read: (url) => {
          if (url.searchParams.get("channel") === "D0MIRA" && url.searchParams.has("oldest")) {
            if (fails) {
              // Not answered for now: the first pass leaves it to the next.
              fails = false;
              return { ok: false, error: "internal_error" };
            }
          }
          return answers(url);
        },
      });
      await run({
        ...one.host,
        secret: async (name) => {
          if (name !== SLACK_USER_TOKEN) {
            return one.host.secret(name);
          }
          if (current === BAD && refusals > 0) {
            await new Promise((resolve) => {
              setTimeout(resolve, 0);
            });
          }
          return current;
        },
        // The messenger answers by the token a request was asked with.
        fetch: async (url, init) => {
          const answered = await one.host.fetch(url, init);
          if (init.headers.authorization !== `Bearer ${BAD}`) {
            return answered;
          }
          refusals += 1;
          return { ...answered, json: async () => ({ ok: false, error: "invalid_auth" }) };
        },
      });
      // Asked whose it is once, and nothing after that answer.
      expect(refusals).toBe(1);
      expect(one.log.filter((line) => line.includes("cannot go on reading"))).toEqual([
        `${refusedLine("invalid_auth")}; left: 1 conversation not read, 0 wakes not raised`,
      ]);
      expect(one.log.some((line) => line.includes("read nothing more"))).toBe(false);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("begins the read anew where the token is another member's than the passes before read with", async () => {
      const OTHER = "xoxp-another-that-is-not-real";
      let fails = true;
      let swapped = false;
      const asked: string[] = [];
      const answers = slackOf(two, asked);
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (url.searchParams.get("channel") === "D0MIRA" && url.searchParams.has("oldest")) {
            if (fails) {
              fails = false;
              return { ok: false, error: "internal_error" };
            }
          }
          if (url.searchParams.get("channel") === "D0NOVA" && !url.searchParams.has("oldest")) {
            swapped = true;
          }
          return answers(url);
        },
      });
      await run({
        ...one.host,
        secret: async (name) =>
          name === SLACK_USER_TOKEN && swapped ? OTHER : one.host.secret(name),
        fetch: async (url, init) => {
          const answered = await one.host.fetch(url, init);
          return url.includes("/api/auth.test") && init.headers.authorization === `Bearer ${OTHER}`
            ? {
                ...answered,
                json: async () => ({ ok: true, user_id: "U0OTHER", team_id: "T0ACME" }),
              }
            : answered;
        },
      });
      expect(one.log).toContain(
        "the slack wake source reads what was written while nothing listened anew: the token the account keeps is another member's than the read began with",
      );
      // Whose the token is and where its member is are asked again, and each conversation read
      // again as that member's; what woke already wakes nobody twice.
      expect(swept(asked)).toEqual([
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        history("D0NOVA"),
        "auth.test",
        "users.conversations im,mpim,public_channel,private_channel first",
        history("D0MIRA"),
        history("D0NOVA"),
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}2 conversations and 0 threads, 1 wake raised`,
      );
    });

    it("counts the passes of a read begun anew for another member's token from the pass that began it: the last of the read before is patient, drops nothing, and three more follow it", async () => {
      const OTHER = "xoxp-another-that-is-not-real";
      // The first conversation's read fails for now, pass after pass, and answers at the seventh.
      let failed = 0;
      const asked: string[] = [];
      const answers = slackOf(two, asked);
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (
            url.searchParams.get("channel") === "D0MIRA" &&
            url.searchParams.has("oldest") &&
            failed < GAP_PASSES + 2
          ) {
            failed += 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      await run({
        ...one.host,
        // Another member's token from the fourth pass on, which is the last of the read.
        secret: async (name) =>
          name === SLACK_USER_TOKEN && failed >= GAP_PASSES - 1 ? OTHER : one.host.secret(name),
        fetch: async (url, init) => {
          const answered = await one.host.fetch(url, init);
          return url.includes("/api/auth.test") && init.headers.authorization === `Bearer ${OTHER}`
            ? {
                ...answered,
                json: async () => ({ ok: true, user_id: "U0OTHER", team_id: "T0ACME" }),
              }
            : answered;
        },
      });
      const again = "; it reads again in 5 minutes: 1 place it was not answered for";
      expect(one.log.slice(1)).toEqual([
        // Three passes of the read that began with the first member's token.
        ...Array.from(
          { length: GAP_PASSES - 1 },
          () => `${LINE}1 conversation and 0 threads, 1 wake raised${again}`,
        ),
        // The fourth, which would be its last, begins the read anew: patient as a first pass
        // is, with what it could not read kept for the next.
        "the slack wake source reads what was written while nothing listened anew: the token the account keeps is another member's than the read began with",
        ...Array.from(
          { length: GAP_PASSES - 1 },
          () => `${LINE}1 conversation and 0 threads, 0 wakes raised${again}`,
        ),
        // And the fourth from there is answered.
        `${LINE}2 conversations and 0 threads, 1 wake raised`,
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0NOVA"),
        "auth.test",
        LISTED,
        history("D0NOVA"),
        history("D0MIRA"),
      ]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("holds the pass that begins a read anew for no last pass wherever it asks what a last pass would: a list not answered, a wake whose own read fails, a thread not read", async () => {
      const OTHER = "xoxp-another-that-is-not-real";
      /**
       * A read whose first conversation is not answered in its first three passes, and whose
       * fourth, the last, finds another member's token: what else is not answered, by the pass.
       */
      const anewAtTheLast = async (
        by: Parameters<typeof slackOf>[0],
        unanswered: (url: URL, pass: number) => string | undefined,
      ) => {
        const answers = slackOf(by);
        const one = fakeHost({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          read: (url) => {
            const pass = 1 + one.log.filter((line) => line.startsWith(LINE)).length;
            const why =
              pass < GAP_PASSES &&
              url.searchParams.get("channel") === "D0MIRA" &&
              url.searchParams.has("oldest")
                ? "internal_error"
                : unanswered(url, pass);
            return why === undefined ? answers(url) : { ok: false, error: why };
          },
        });
        const passes = (): number => one.log.filter((line) => line.startsWith(LINE)).length;
        await run({
          ...one.host,
          secret: async (name) =>
            name === SLACK_USER_TOKEN && passes() >= GAP_PASSES - 1 ? OTHER : one.host.secret(name),
          fetch: async (url, init) => {
            const answered = await one.host.fetch(url, init);
            return url.includes("/api/auth.test") &&
              init.headers.authorization === `Bearer ${OTHER}`
              ? {
                  ...answered,
                  json: async () => ({ ok: true, user_id: "U0OTHER", team_id: "T0ACME" }),
                }
              : answered;
          },
        });
        // What the runner said from the line of a read begun anew on, and what was raised.
        const from = one.log.findIndex((line) =>
          line.includes("anew: the token the account keeps"),
        );
        return { said: one.log.slice(from + 1), raised: one.raised };
      };

      // The list is not answered for now: the next pass asks again, and nothing is let go.
      let listed = 0;
      const unlisted = await anewAtTheLast(two, (url, pass) => {
        if (pass < GAP_PASSES || !url.pathname.endsWith("users.conversations")) {
          return undefined;
        }
        listed += 1;
        return listed === 1 ? "internal_error" : undefined;
      });
      expect(unlisted.said).toEqual([
        "the slack wake source could not read what was written while nothing listened (internal_error): it reads again in 5 minutes",
        `${LINE}2 conversations and 0 threads, 1 wake raised`,
      ]);
      expect(unlisted.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);

      // The wake's own read of what was said before fails for now: not raised in that pass.
      let read = 0;
      const unread = await anewAtTheLast(two, (url, pass) => {
        if (
          pass < GAP_PASSES ||
          url.searchParams.get("channel") !== "D0MIRA" ||
          url.searchParams.has("oldest")
        ) {
          return undefined;
        }
        read += 1;
        return read === 1 ? "ratelimited" : undefined;
      });
      expect(unread.said).toEqual([
        `${LINE}2 conversations and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 wake not raised yet`,
        `${LINE}2 conversations and 0 threads, 1 wake raised`,
      ]);
      expect(unread.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      expect(
        saysOf(partsOf(unread.raised[1])).some((line) => line.includes("could not be read")),
      ).toBe(false);

      // A thread a reply of which was shown in its channel is not read: its wake waits for the
      // pass that reads it.
      const thread = at(30, 250_000);
      // Said to the member the read is begun anew as.
      const shown = wrote(at(31, 250_000), TOM, "<@U0OTHER> for everyone: are they out?", {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const root = wrote(thread, TOM, "Release notes", {
        thread_ts: thread,
        reply_count: 1,
        latest_reply: shown.ts,
      });
      const threaded = await anewAtTheLast(
        {
          conversations: [im("D0MIRA"), channel("C0OPS")],
          messages: { D0MIRA: two.messages?.D0MIRA ?? [], C0OPS: [root, shown] },
        },
        (url, pass) =>
          // The read's own, which goes up to now, and not a wake's of what was said before.
          pass <= GAP_PASSES &&
          url.pathname.endsWith("conversations.replies") &&
          url.searchParams.has("oldest")
            ? "internal_error"
            : undefined,
      );
      expect(threaded.said).toEqual([
        `${LINE}2 conversations and 0 threads, 1 wake raised; it reads again in 5 minutes: 1 place it was not answered for`,
        `${LINE}2 conversations and 1 thread, 2 wakes raised`,
      ]);
      expect(threaded.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(60)}`,
        `slack:C0OPS:${thread}`,
      ]);
    });

    it("goes on with the read where the token is a new one of the same member's", async () => {
      const NEW = "xoxp-a-new-one-that-is-not-real";
      let fails = true;
      let swapped = false;
      const asked: string[] = [];
      const answers = slackOf(two, asked);
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (url.searchParams.get("channel") === "D0MIRA" && url.searchParams.has("oldest")) {
            if (fails) {
              fails = false;
              return { ok: false, error: "internal_error" };
            }
          }
          if (url.searchParams.get("channel") === "D0NOVA" && !url.searchParams.has("oldest")) {
            // The last read of the first pass: the account keeps another token from here on.
            swapped = true;
          }
          return answers(url);
        },
      });
      await run({
        ...one.host,
        secret: async (name) =>
          name === SLACK_USER_TOKEN && swapped ? NEW : one.host.secret(name),
      });
      // Whose the new token is is asked once, and nothing read is read again.
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0NOVA"),
        "auth.test",
        history("D0MIRA"),
      ]);
      expect(
        one.asked
          .filter((request) => request.url.includes("channel=D0MIRA"))
          .map((request) => request.headers.authorization),
      ).toEqual([`Bearer ${TOKEN}`, `Bearer ${NEW}`, `Bearer ${NEW}`]);
      expect(one.log.some((line) => line.includes("anew"))).toBe(false);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0NOVA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE)).at(-1)).toBe(
        `${LINE}2 conversations and 0 threads, 2 wakes raised`,
      );
    });

    it("says in a line of the runner's that the machine's clock and the messenger's are more than a day apart, which no read corrects for", async () => {
      const APART =
        "the slack wake source finds the machine's clock and Slack's more than 1 day apart: it reads what was written while nothing listened by the machine's clock alone, and may not find it";
      for (const [ahead, said] of [
        [25 * HOUR, 1],
        [-25 * HOUR, 1],
        [2 * MINUTE, 0],
        [null, 0],
      ] as const) {
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0),
          arrives: [HELLO],
          ahead,
          read: slackOf(two),
        });
        // Once a read, at the answer that says whose the token is.
        expect(one.log.filter((line) => line === APART)).toHaveLength(said);
        expect(one.log.some((line) => line.startsWith(LINE))).toBe(true);
      }
    });

    it("reads the gap's last minutes by a clock two minutes behind the messenger's, further back by one ahead of it, and to no upper moment where the messenger says none", async () => {
      // Written just past the messenger's minute 181, which is the machine's 179: before the
      // connection stood, and past the upper moment the machine's own clock would put.
      const by = {
        conversations: [im("D0MIRA")],
        messages: { D0MIRA: [wrote(at(181, 500_000), TOM, "Are you there?")] },
      };
      const asked: string[] = [];
      const behind = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        ahead: 2 * MINUTE,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(by, asked),
      });
      expect(swept(asked)).toContain(history("D0MIRA", moment(T0 + 3 * HOUR + 3 * MINUTE)));
      expect(behind.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(181, 500_000)}`]);

      // A machine's clock ahead of the messenger's: the gap began earlier by the messenger's.
      const early: string[] = [];
      await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        ahead: -2 * MINUTE,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(by, early),
      });
      expect(swept(early)).toContain(history("D0MIRA", UNTIL, moment(T0 - 3 * MINUTE)));

      // No moment said: nothing tells how the clocks stand, and no upper moment is put.
      const unsaid: string[] = [];
      const none = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        ahead: null,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(by, unsaid),
      });
      expect(swept(unsaid)).toContain(`history D0MIRA after ${FROM} ${SLACK_GAP_MESSAGES}`);
      expect(none.raised).toHaveLength(1);
    });

    it("holds for a limit on the question whose the token is though its body reads as nothing", async () => {
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(two),
      });
      let asked = 0;
      await run({
        ...one.host,
        fetch: async (url, init) => {
          if (!url.includes("/api/auth.test")) {
            return one.host.fetch(url, init);
          }
          asked += 1;
          return asked > 1
            ? one.host.fetch(url, init)
            : {
                status: 429,
                headers: { get: (name) => (name.toLowerCase() === "retry-after" ? "2" : null) },
                json: async () => {
                  throw new SyntaxError("no JSON");
                },
              };
        },
      });
      expect(asked).toBe(2);
      expect(one.waited).toContain(2000);
      expect(one.raised).toHaveLength(2);
    });

    it("leaves to the next read what the console did not take while a read that begins asks for the account's token: raised again from what was heard, nothing read to find it", async () => {
      const live = wrote(moment(T0 + 3 * HOUR - 9750), TOM, "Still there?", { team: "T0ACME" });
      const asked: string[] = [];
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let asks = 0;
      const meanwhile: { asked: string[]; raised: number }[] = [];
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...live, channel: "D0ZED", channel_type: "im" })),
          },
          () => undefined,
          () => {
            meanwhile.push({ asked: [...asked], raised: one.raised.length });
            release();
          },
          () => undefined,
        ],
        // The console could not be reached for the wake of the message heard.
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf(two, asked),
      });
      await run({
        ...one.host,
        secret: async (name) => {
          const found = one.host.kept.has(KEPT_BEHIND);
          asks += name === SLACK_USER_TOKEN && found ? 1 : 0;
          if (name === SLACK_USER_TOKEN && found && asks === 1) {
            // The read begins as the gap is found, the first to ask for the token from then
            // on, and is answered only once the wake of the message heard meanwhile was not
            // taken.
            await released;
          }
          return one.host.secret(name);
        },
      });
      // By then the read had asked nothing, and the wake of the message heard was not taken.
      expect(meanwhile).toEqual([{ asked: [`history D0ZED before ${live.ts} 50`], raised: 1 }]);
      // The read that had begun is for what was not taken before it began: the message heard
      // since is the next read's, which the watch begins for it, and that one finds it held.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0ZED:${live.ts}`,
        `slack:D0MIRA:${at(60)}`,
        `slack:D0NOVA:${at(61)}`,
        `slack:D0ZED:${live.ts}`,
      ]);
      expect(one.log.filter((line) => line.startsWith(LINE) || line.startsWith(AGAIN))).toEqual([
        `${LINE}2 conversations and 0 threads, 2 wakes raised`,
        `${AGAIN}1 wake raised`,
      ]);
      // Listed once and each conversation read once: nothing is read to find the message heard.
      expect(swept(asked)).toEqual(["auth.test", LISTED, history("D0MIRA"), history("D0NOVA")]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("raises again what the console did not take of a wake heard on the connection, from what it heard: nothing is listed and nothing read to find it", async () => {
      const heard = wrote(at(4), TOM, "Are you there?", { team: "T0ACME" });
      const event = {
        type: "events_api",
        envelope_id: "e-1",
        payload: payload(message({ ...heard, channel: "D0MIRA", channel_type: "im" })),
      };
      const by = { conversations: [im("D0MIRA")], messages: { D0MIRA: [heard] } };
      /** What a wake of the message reads itself: what was said before it. */
      const own = `history D0MIRA before ${at(4)} 50`;
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 5 * MINUTE,
        // No gap before this connection: the source listened five seconds ago.
        kept: listened(T0 + 5 * MINUTE - 5000),
        arrives: [HELLO, event],
        // The console could not be reached for the wake of the event.
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf(by, asked),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(4)}`,
        `slack:D0MIRA:${at(4)}`,
      ]);
      expect(textsOf(partsOf(one.raised[1]))).toEqual([
        DIRECT,
        lateOnly("1 minute"),
        "Are you there?",
      ]);
      // Whose the token is, where its member is and what was written since are asked of
      // nobody: each of the two wakes reads what was said before its message, and that is all.
      expect(asked).toEqual([own, own]);
      expect(one.log).toContain(`${AGAIN}1 wake raised`);
      expect(one.host.kept.get(`carried:D0MIRA:${at(4)}`)).toBe("woke");
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);

      // A console that takes none: tried once a pass, so many passes and no more, and the
      // runner's line says after the last that the place got no wake.
      const never: string[] = [];
      const none = await ran({
        member: TOKEN,
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0 + 5 * MINUTE - 5000),
        arrives: [HELLO, event],
        takes: () => false,
        read: slackOf(by, never),
      });
      expect(none.raised).toHaveLength(1 + GAP_PASSES);
      expect(never).toEqual(Array.from({ length: 1 + GAP_PASSES }, () => own));
      expect(none.log.filter((line) => line.startsWith(AGAIN))).toEqual([
        ...Array.from(
          { length: GAP_PASSES - 1 },
          () => `${AGAIN}0 wakes raised; it tries again in 5 minutes: 1 wake not raised yet`,
        ),
        `${AGAIN}0 wakes raised; 1 place said to the agent got no wake`,
      ]);
      expect(none.waited.filter((ms) => ms === GAP_AGAIN_MS)).toHaveLength(GAP_PASSES - 1);
      expect([...none.host.kept.keys()].filter((name) => name.startsWith("carried:"))).toEqual([]);
      expect(none.host.kept.has(KEPT_BEHIND)).toBe(false);

      // An account that keeps no token of the member's reads nothing, and is raised for again
      // all the same: what was heard needs no read.
      const tokenless = await ran({
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0 + 5 * MINUTE - 5000),
        arrives: [HELLO, event],
        takes: (raisedBefore) => raisedBefore !== 0,
      });
      expect(tokenless.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(4)}`,
        `slack:D0MIRA:${at(4)}`,
      ]);
      expect(
        tokenless.asked.filter((request) => !request.url.includes("apps.connections.open")),
      ).toEqual([]);
      expect(tokenless.log).toContain(`${AGAIN}1 wake raised`);
    });

    /** A direct message of a second of the fourth minute, as the connection brings it. */
    const asksAt = (channel: string, second: number) => ({
      type: "events_api",
      envelope_id: `e-${channel}-${second}`,
      payload: payload(
        message({
          ...wrote(at(4, second), TOM, "Are you there?", { team: "T0ACME" }),
          channel,
          channel_type: "im",
        }),
      ),
    });

    it("lets go of what the console did not take after the last pass: no read for another place raises it", async () => {
      const one = await ran({
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0 + 5 * MINUTE - 5000),
        arrives: [
          HELLO,
          asksAt("D0MIRA", 1),
          () => undefined,
          asksAt("D0NOVA", 2),
          () => undefined,
        ],
        // None of the first through all its passes, nor the second at first.
        takes: (raisedBefore) => raisedBefore > 1 + GAP_PASSES,
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        ...Array.from({ length: 1 + GAP_PASSES }, () => `slack:D0MIRA:${at(4, 1)}`),
        `slack:D0NOVA:${at(4, 2)}`,
        `slack:D0NOVA:${at(4, 2)}`,
      ]);
    });

    it("holds for the next read what the console did not take in a place as the read for that place began", async () => {
      // More places than a read is handed by name: it asks for the account's token first.
      const places = Array.from({ length: GAP_MISSED + 2 }, (_, index) => `D0P${10 + index}`);
      let takes = false;
      let open = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const took: number[] = [];
      const one = fakeHost({
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0 + 5 * MINUTE - 5000),
        arrives: [
          HELLO,
          ...places.map((place) => asksAt(place, 1)),
          () => undefined,
          // The read for the first place ends, and the one for the others begins.
          () => {
            takes = true;
            open();
          },
          asksAt("D0P11", 2),
          ...hours(6, () => undefined),
        ],
        takes: (raisedBefore) => {
          took.push(...(takes ? [raisedBefore] : []));
          return takes;
        },
      });
      const heard = () => one.raised.some((wake) => wake.key === `slack:D0P11:${at(4, 2)}`);
      let asked = false;
      await run({
        ...one.host,
        wait: (ms, signal) => (ms === GAP_AGAIN_MS ? gate : one.host.wait(ms, signal)),
        secret: async (name) => {
          if (name === SLACK_USER_TOKEN && took.length === 1 && !asked) {
            asked = true;
            takes = false;
            await untilSo(heard);
            takes = true;
          }
          return one.host.secret(name);
        },
      });
      expect(took.map((index) => one.raised[index]?.key).toSorted()).toEqual(
        [
          ...places.map((place) => `slack:${place}:${at(4, 1)}`),
          `slack:D0P11:${at(4, 2)}`,
        ].toSorted(),
      );
    });

    it("tells again a joining heard on the connection that the console did not take, with nothing listed and nothing read", async () => {
      const joining = {
        type: "message",
        subtype: "channel_join",
        user: MEMBER,
        inviter: TOM,
        ts: at(4, 500),
        text: `<@${MEMBER}> has joined the channel`,
      };
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0 + 5 * MINUTE - 5000),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload({ ...joining, channel: "C0NEW", channel_type: "channel" }),
          },
        ],
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf({ conversations: [channel("C0NEW")], messages: { C0NEW: [joining] } }, asked),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:C0NEW", "slack:C0NEW"]);
      expect(asked).toEqual([]);
      expect(one.log).toContain(`${AGAIN}1 wake raised`);
      expect(one.host.kept.get("joined:C0NEW")).toBe(at(4, 500));
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);

      // A console that takes none: said in the runner's line after the last pass.
      const never = await ran({
        member: TOKEN,
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0 + 5 * MINUTE - 5000),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload({ ...joining, channel: "C0NEW", channel_type: "channel" }),
          },
        ],
        takes: () => false,
      });
      expect(never.raised).toHaveLength(1 + GAP_PASSES);
      expect(never.log.filter((line) => line.startsWith(AGAIN)).at(-1)).toBe(
        `${AGAIN}0 wakes raised; 1 joining not told`,
      );
      expect(never.host.kept.has("joined:C0NEW")).toBe(false);
    });

    /** A reply in a thread of a direct conversation that began long before: no list of the messenger's names the thread, and nothing was brought from it. */
    const THREAD = at(-600);
    const old = {
      root: wrote(THREAD, TOM, "The plan", { thread_ts: THREAD, reply_count: 1 }),
      reply: wrote(at(4), TOM, "Still on?", { thread_ts: THREAD }),
    };
    const replied = {
      type: "events_api",
      envelope_id: "e-1",
      payload: payload(message({ ...old.reply, channel: "D0MIRA", channel_type: "im" })),
    };

    it("reads everything where a gap was found beside a wake the console did not take, and raises that wake's message though no list names its place", async () => {
      const cases = [
        { member: TOKEN, refused: false },
        { member: undefined, refused: false },
        // A token the messenger refuses, where it is asked whose it is.
        { member: TOKEN, refused: true },
        // A reply whose moment is a whole second, as the messenger's seldom are: heard all the same.
        { member: TOKEN, refused: false, counter: 0 },
      ];
      for (const { member, refused, counter } of cases) {
        const reply =
          counter === undefined
            ? old.reply
            : wrote(at(4, counter), TOM, "Still on?", { thread_ts: THREAD });
        const heard =
          counter === undefined
            ? replied
            : {
                type: "events_api",
                envelope_id: "e-1",
                payload: payload(message({ ...reply, channel: "D0MIRA", channel_type: "im" })),
              };
        let now = T0 + 5 * MINUTE;
        let open = (): void => undefined;
        const gate = new Promise<void>((resolve) => {
          open = resolve;
        });
        const asked: string[] = [];
        const one = fakeHost({
          member,
          now: () => now,
          kept: listened(now - 5000),
          // The messenger asks for a new connection while the wake of the reply is on its way
          // to the console, and the next one stands a minute later: a gap.
          arrives: [HELLO, heard, { type: "disconnect", reason: "refresh_requested" }],
          next: [
            [
              () => {
                now += MINUTE;
                open();
              },
              HELLO,
            ],
          ],
          takes: (raisedBefore) => raisedBefore !== 0,
          // The member's list names no conversation at all.
          read: slackOf(
            {
              conversations: [],
              messages: { D0MIRA: [old.root, reply] },
              ...(refused ? { whose: { ok: false, error: "invalid_auth" } } : {}),
            },
            asked,
          ),
        });
        await run({
          ...one.host,
          raise: async (wake) => {
            if (one.raised.length === 0) {
              await gate;
            }
            return one.host.raise(wake);
          },
        });
        expect(one.raised.map((wake) => wake.key)).toEqual([
          `slack:D0MIRA:${THREAD}`,
          `slack:D0MIRA:${THREAD}`,
        ]);
        expect(saysOf(partsOf(one.raised[1]))[1]).toBe(lateOnly("2 minutes"));
        // With the member's token everything is read, which is nothing here, and the reply
        // is raised from what was heard; without one, or with one the messenger refuses,
        // nothing is read, and it is raised so too.
        expect(swept(asked)).toEqual(
          member === undefined ? [] : refused ? ["auth.test"] : ["auth.test", LISTED],
        );
        expect(one.log.at(-1)).toBe(
          member === undefined || refused
            ? `${AGAIN}1 wake raised`
            : // The read begins a minute before the reply: thousandths short of three minutes, where the reply's moment has them.
              `the slack wake source read what was written in the last ${counter === undefined ? 2 : 3} minutes, after nothing listened for a while: 0 conversations and 0 threads, 1 wake raised`,
        );
        expect(
          one.log.includes(
            "the slack wake source read nothing of what was written while nothing listened (invalid_auth)",
          ),
        ).toBe(refused);
        expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
      }
    });

    it("keeps the beginning where the console did not take a wake raised as the source ended, and the next run reads the message's thread by its own read, which no list names", async () => {
      const now = T0 + 5 * MINUTE;
      const kept = listened(now - 5000);
      const by = { conversations: [im("D0MIRA")], messages: { D0MIRA: [old.root, old.reply] } };
      const first = fakeHost({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [HELLO, replied],
        takes: () => false,
        read: slackOf(by),
      });
      await run({
        ...first.host,
        // The wake's own read is not answered while the source runs: the wake is raised as
        // the source ends, with nothing read, and the console does not take it.
        fetch: async (url, init) => {
          if (url.includes("conversations.replies")) {
            await new Promise<void>((resolve) => {
              init.signal.addEventListener("abort", () => resolve(), { once: true });
            });
          }
          return first.host.fetch(url, init);
        },
      });
      expect(first.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${THREAD}`]);
      // The beginning kept is the reply's own moment, to the thousandth of a second.
      const written = T0 + 4 * MINUTE + 123;
      expect(kept.get(KEPT_BEHIND)).toBe(String(written));

      // The next run of the source in the same runner holds nothing of what that one heard:
      // it reads from a minute before the reply, and the reply's thread with the rest.
      const asked: string[] = [];
      const next = await ran({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [HELLO],
        read: slackOf(by, asked),
      });
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0MIRA", moment(T0 + 6 * MINUTE), moment(written - MINUTE)),
        `replies D0MIRA:${THREAD} after ${moment(written - MINUTE)} before ${moment(T0 + 6 * MINUTE)}`,
      ]);
      expect(next.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${THREAD}`]);
      // Heard by the run before, so written while the source listened: the line names no cause.
      expect(saysOf(partsOf(next.raised[0]))[1]).toBe(lateOnly("1 minute"));
      expect(kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("reads everything at a gap found in the minutes after a read that only raised again what the console did not take", async () => {
      const heard = wrote(at(4), TOM, "Are you there?", { team: "T0ACME" });
      let now = T0 + 5 * MINUTE;
      const asked: string[] = [];
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000),
        arrives: [
          HELLO,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...heard, channel: "D0MIRA", channel_type: "im" })),
          },
          // The console does not take the wake, and the read that raises it again is through
          // before the messenger asks for a new connection.
          () => undefined,
          { type: "disconnect", reason: "refresh_requested" },
        ],
        // The next connection stands a minute later.
        next: [
          [
            () => {
              now += MINUTE;
            },
            HELLO,
          ],
        ],
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf(
          {
            conversations: [im("D0MIRA"), im("D0NOVA")],
            messages: { D0MIRA: [heard], D0NOVA: [wrote(at(5.5), "U0NOVA", "Lunch?")] },
          },
          asked,
        ),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(4)}`,
        `slack:D0MIRA:${at(4)}`,
        `slack:D0NOVA:${at(5.5)}`,
      ]);
      // The gap is read whole, from a minute before the connection ended, once ten minutes
      // have passed since the read before it began.
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0MIRA", moment(T0 + 7 * MINUTE), moment(T0 + 4 * MINUTE)),
        history("D0NOVA", moment(T0 + 7 * MINUTE), moment(T0 + 4 * MINUTE)),
      ]);
      expect(one.waited).toContain(GAP_COOL_MS - MINUTE);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("notes for the gather nothing a wake brought the agent already, where the read of a gap reads it again", async () => {
      // Written half a minute before the source stopped listening, and handed over gathered
      // then: the read of the gap, which begins a minute before, reads it again.
      const before = `${1_762_800_000 - 30}.000100`;
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { "brought:C0DEV:": before }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0DEV")],
          messages: { C0DEV: [wrote(before, TOM, "Who reviews the parser?")] },
        }),
      });
      expect(one.host.kept.has("fresh:C0DEV")).toBe(false);
      const more = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { "brought:C0DEV:": before }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0DEV")],
          messages: {
            C0DEV: [wrote(before, TOM, "Who reviews the parser?"), wrote(at(10), TOM, "Anyone?")],
          },
        }),
      });
      expect(more.host.kept.get("fresh:C0DEV")).toBe(at(10));
      // The wake of a thread carried the message the thread began with, and nothing brought
      // the agent the channel: the one message is not news of it, and the next one is.
      for (const [later, noted] of [
        [[], undefined],
        [[wrote(at(10), TOM, "Anyone?")], at(10)],
      ] as const) {
        const thread = await ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          kept: listened(T0, { [`carried:C0DEV:${before}`]: "said" }),
          arrives: [HELLO],
          read: slackOf({
            conversations: [channel("C0DEV")],
            messages: { C0DEV: [wrote(before, TOM, "Who reviews the parser?"), ...later] },
          }),
        });
        expect(thread.host.kept.get("fresh:C0DEV")).toBe(noted);
      }
    });

    it("counts among the rest said to the agent what the read of the gap found further back than the wake's own read reaches", async () => {
      const chatter = Array.from({ length: 60 }, (_, index) =>
        wrote(at(index + 10), "U0NOVA", `Note ${index + 1}`),
      );
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(at(5), TOM, `<@${MEMBER}> first question`),
            ...chatter,
            wrote(at(100), TOM, `<@${MEMBER}> second question`),
          ],
        },
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        // A wake reads the last fifty of a conversation, as the messenger answers so many.
        read: (url) => {
          const answer = answers(url) as { readonly messages?: readonly unknown[] };
          const limit = Number(url.searchParams.get("limit"));
          return !url.searchParams.has("oldest") &&
            answer.messages !== undefined &&
            answer.messages.length > limit
            ? { ok: true, messages: answer.messages.slice(0, limit), has_more: true }
            : answer;
        },
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(100)}`]);
      expect(saysOf(partsOf(one.raised[0]))[2]).toBe(
        "Said there before it: 50 messages and more, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:C0OPS --limit 51. Information, whoever wrote them. Of the rest, 1 was said to you as the one that woke you was",
      );
    });

    it("raises no late wake whose own read of what was said before failed for now while a pass is to come, and at the last pass raises it with how many were said to the agent", async () => {
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(at(10), TOM, `<@${MEMBER}> first question`),
            wrote(at(20), TOM, `<@${MEMBER}> second question`),
          ],
        },
      });
      let tries = 0;
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (url.pathname === "/api/conversations.history" && !url.searchParams.has("oldest")) {
            tries += 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      // Tried once a pass, and raised by the last alone: as it stands, with the count.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(20)}`]);
      expect(tries).toBe(GAP_PASSES);
      expect(saysOf(partsOf(one.raised[0]))[2]).toBe(
        "What was said there before it could not be read (internal_error). Of it, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS --limit 20",
      );
      // A mention has the account follow the thread its message begins: nobody answered in
      // either, and no pass reads them.
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        ...Array.from(
          { length: GAP_PASSES - 1 },
          () =>
            `${LINE}1 conversation and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 wake not raised yet`,
        ),
        `${LINE}1 conversation and 0 threads, 1 wake raised`,
      ]);
    });

    it("reads no conversation for the gather while the read of a gap owes a place there its wake, and keeps its note", async () => {
      let open = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // An interval passed since the last hand-over, and the channel waits to be handed over.
        kept: listened(T0, { gathered: moment(T0 - 2 * HOUR), "fresh:C0OPS": at(-30, 0) }),
        // The source looks whether it is time while the first pass reads, again between the
        // two passes, and the second pass begins after that.
        arrives: [HELLO, () => undefined, () => undefined, () => open()],
        // The console could not be reached for the first wake.
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(-30), TOM, "Who reviews the parser?"),
              wrote(at(60), TOM, `<@${MEMBER}> can you?`),
            ],
          },
        }),
      });
      await run({
        ...one.host,
        wait: (ms, signal) => (ms === GAP_AGAIN_MS ? gate : one.host.wait(ms, signal)),
      });
      // The mention is raised by the read of the gap, twice tried, and by nothing else: no
      // gathered wake carries it between the two passes as said to nobody by name.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(60)}`,
        `slack:C0OPS:${at(60)}`,
      ]);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(-30, 0));
    });

    it.each([
      ["once both were noted", false],
      ["between the read that failed and the next, which then finds the first", true],
    ])(
      "hands over from the oldest message noted in a conversation nothing was brought from yet, where a read of the gap finds one older than what the connection brought: handed over %s",
      async (_, early) => {
        let now = T0 + 3 * HOUR;
        const hour = (): void => {
          now += HOUR;
        };
        let open = (): void => undefined;
        const gate = new Promise<void>((resolve) => {
          open = resolve;
        });
        const missed = wrote(at(60), TOM, "Who reviews the parser?");
        const live = wrote(at(180), "U0NOVA", "I can, tomorrow.");
        const answers = slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [missed, live] },
        });
        let failed = false;
        const one = fakeHost({
          member: TOKEN,
          now: () => now,
          kept: listened(T0, { gathered: moment(T0 + 3 * HOUR) }),
          // The first pass is not answered for the channel, and the next begins at the gate.
          arrives: [
            HELLO,
            () => undefined,
            chat(live, "e-1"),
            ...(early ? [hour] : []),
            () => open(),
            hour,
            hour,
          ],
          read: (url) => {
            if (url.searchParams.get("channel") === "C0OPS" && !failed) {
              failed = true;
              return { ok: false, error: "internal_error" };
            }
            return answers(url);
          },
        });
        await run({
          ...one.host,
          wait: (ms, signal) => (ms === GAP_AGAIN_MS ? gate : one.host.wait(ms, signal)),
        });
        const told = one.raised.flatMap((wake) => textsOf(partsOf(wake)));
        for (const { text } of [missed, live]) {
          expect(told.filter((line) => line === text)).toHaveLength(1);
        }
        expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
      },
    );

    it("owes a read nothing while no connection stands: the gather reads the conversation and raises what was said to the agent there itself, and the read that goes on raises nothing twice", async () => {
      let now = T0 + 3 * HOUR;
      const kept = listened(T0, { gathered: moment(T0 - 2 * HOUR), "fresh:C0OPS": at(-30, 0) });
      const by = {
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(at(-30), TOM, "Who reviews the parser?"),
            wrote(at(60), TOM, `<@${MEMBER}> can you?`),
          ],
        },
      };
      // The first run: the console does not take the mention's wake, and the source ends with
      // the next pass of the read still to come.
      const first = fakeHost({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [HELLO],
        takes: () => false,
        read: slackOf(by),
      });
      await run({
        ...first.host,
        wait: (ms, signal) =>
          ms === GAP_AGAIN_MS
            ? new Promise<void>((resolve) => {
                signal.addEventListener("abort", () => resolve(), { once: true });
              })
            : first.host.wait(ms, signal),
      });
      expect(first.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(60)}`]);
      expect(kept.has(KEPT_BEHIND)).toBe(true);
      expect(kept.get("fresh:C0OPS")).toBe(at(-30, 0));

      // The next run: the messenger says no word on its connection for two hours.
      const seen: string[][] = [];
      const next = fakeHost({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [
          () => undefined,
          () => {
            now += 2 * HOUR;
          },
          () => {
            seen.push(next.raised.map((wake) => wake.key));
          },
          HELLO,
        ],
        read: slackOf(by),
      });
      await run(next.host);
      // Raised by the gather before any connection stood, with what was written before it,
      // which is no news after that.
      expect(seen).toEqual([[`slack:C0OPS:${at(60)}`]]);
      // The read goes on at the messenger's first word, and finds the mention woken.
      expect(next.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(60)}`]);
      expect(kept.get(`carried:C0OPS:${at(-30)}`)).toBe("said");
      expect(kept.get(`carried:C0OPS:${at(60)}`)).toBe("woke");
      expect(kept.has("fresh:C0OPS")).toBe(false);
      expect(kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("says of a message of the gap that a gather's wake carries that it was said to the agent, though it was written before the first noted", async () => {
      let now = T0 + 3 * HOUR;
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        // A gap a run before left open, whose read goes on once the messenger says a word on
        // its connection, which it does not before the gather.
        kept: listened(T0, {
          [KEPT_BEHIND]: String(T0),
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(50, 0),
        }),
        arrives: [
          () => undefined,
          () => {
            now += 2 * HOUR;
          },
          HELLO,
        ],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(10), TOM, `<@${MEMBER}> is the parser yours?`),
              wrote(at(50), TOM, "Shipped."),
              wrote(at(60), TOM, `<@${MEMBER}> can you?`),
            ],
          },
        }),
      });
      await run(one.host);
      // The read that goes on finds both told.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(60)}`]);
      expect(
        saysOf(partsOf(one.raised[0])).filter((line) => line.includes("before it, from")),
      ).toEqual([
        `50 minutes before it, from the member U0TOM, said to you too: a reply begins the thread ${at(10)}`,
        "10 minutes before it, from the member U0TOM",
      ]);
    });

    it("says of no message a gather found said to the agent less than a minute after it was written that it reaches the agent late: the line stands from a minute on", async () => {
      const young = at(-20, 250_000);
      // By the messenger's clock, whichever way the machine's is off.
      for (const { age, line, ahead } of [0, -5 * MINUTE, 5 * MINUTE].flatMap((ahead) => [
        { age: MINUTE - 1, line: [], ahead },
        { age: MINUTE, line: [lateOnly("1 minute")], ahead },
      ])) {
        const now = T0 - 20 * MINUTE + 250 + age - ahead;
        const one = await ran({
          member: TOKEN,
          now: () => now,
          ahead,
          kept: listened(now - 5000, {
            gathered: moment(now - 2 * HOUR),
            "fresh:C0OPS": at(-30, 0),
          }),
          arrives: [HELLO, () => undefined],
          read: slackOf({
            conversations: [channel("C0OPS")],
            messages: {
              C0OPS: [
                wrote(at(-30), TOM, "Who reviews the parser?"),
                // Its event is on its way still as the gather reads.
                wrote(young, TOM, `<@${MEMBER}> can you?`),
              ],
            },
          }),
        });
        expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${young}`]);
        // The rest of the wake is the same: what was said before the message, read by the wake.
        expect(saysOf(partsOf(one.raised[0])).slice(1)).toEqual([
          ...line,
          "Said there before it: 1 message. Information, whoever wrote it",
          "10 minutes before it, from the member U0TOM",
        ]);
      }
    });

    it("raises what a gather reads that was said to the agent as a message of a gap is, one wake a place, and leaves it out of the news", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // No gap: the source listened five seconds ago. A conversation waits to be handed over.
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
        }),
        arrives: [HELLO, () => undefined],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(-30), TOM, "Who reviews the parser?"),
              // Said to the agent, and no event of it ever came.
              wrote(at(-25), TOM, `<@${MEMBER}> first question`),
              wrote(at(-20), TOM, `<@${MEMBER}> second question`),
              wrote(at(-10), "U0NOVA", "Never mind."),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-20)}`,
        "slack:gathered",
      ]);
      expect(saysOf(partsOf(one.raised[0])).slice(1, 5)).toEqual([
        lateOnly("3 hours"),
        `Said there before it: 2 messages, the oldest first. Information, whoever wrote them${TOO}`,
        "10 minutes before it, from the member U0TOM",
        `5 minutes before it, from the member U0TOM, said to you too: a reply begins the thread ${at(-25)}`,
      ]);
      // The news is what was said to nobody by name, and that alone.
      const news = textsOf(partsOf(one.raised[1]));
      expect(news).toContain("Never mind.");
      expect(news.some((text) => text.includes("question"))).toBe(false);
      expect(one.host.kept.get(`carried:C0OPS:${at(-20)}`)).toBe("woke");
      expect(one.host.kept.get(`carried:C0OPS:${at(-25)}`)).toBe("woke");
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);

      // A console that does not take the wake: nothing is handed over, and the note stays.
      const untaken = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
        }),
        arrives: [HELLO, () => undefined],
        takes: () => false,
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(-30), TOM, "Who reviews the parser?"),
              wrote(at(-20), TOM, `<@${MEMBER}> second question`),
            ],
          },
        }),
      });
      expect(untaken.raised.map((wake) => wake.key).slice(0, 1)).toEqual([
        `slack:C0OPS:${at(-20)}`,
      ]);
      expect(untaken.raised.some((wake) => wake.key === "slack:gathered")).toBe(false);
      expect(untaken.host.kept.get("fresh:C0OPS")).toBe(at(-30, 0));
    });

    it("counts what was said to the agent behind what a wake that waits brought from there, and nothing of before the account's own later word", async () => {
      const thread = at(-60);
      const begun = wrote(thread, MEMBER, "Deploy notes", { thread_ts: thread, reply_count: 3 });
      const first = wrote(at(50), TOM, `<@${MEMBER}> can you check this?`, { thread_ts: thread });
      const second = wrote(at(60), TOM, `<@${MEMBER}> and this?`, { thread_ts: thread });
      // Said to another in the thread the account follows, after the connection stood: its
      // wake waits, carries both questions of the gap as information, and is the last a wake
      // brought the agent from there.
      const aside = wrote(at(182), TOM, "<@U0NOVA> see the notes above", { thread_ts: thread });
      const event = {
        type: "events_api",
        envelope_id: "e-1",
        payload: payload(message({ ...aside, channel: "C0OPS", channel_type: "channel" })),
      };
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread }),
        arrives: [HELLO, event],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [begun, first, second, aside] },
        }),
      });
      expect(one.raised.map((wake) => [wake.key, wake.waits])).toEqual([
        [`slack:C0OPS:${thread}`, true],
        [`slack:C0OPS:${thread}`, undefined],
      ]);
      expect(saysOf(partsOf(one.raised[0])).some((line) => line.includes("said to you"))).toBe(
        false,
      );
      // The later question wakes, late; the earlier is behind the mark, carried by nothing that
      // woke, and counted all the same, with the command that reads it.
      expect(saysOf(partsOf(one.raised[1])).slice(0, 3)).toEqual([
        `A mention in the channel C0OPS at Slack, from the member U0TOM, in the thread ${thread}`,
        late("2 hours"),
        `Of what was said there earlier, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS:${thread} --limit 20`,
      ]);
      // Told of, so kept as told in the one name of its place: nothing raises it again.
      expect(one.host.kept.get(`told:C0OPS:${thread}`)).toBe(`${at(50)}-${at(50)}`);
      expect(one.host.kept.get(`carried:C0OPS:${at(60)}`)).toBe("woke");
      expect(one.log).toContain(`${LINE}1 conversation and 1 thread, 1 wake raised`);

      // The account wrote there between the two: it was there since the first, which is let go.
      const between = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread }),
        arrives: [HELLO, event],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              begun,
              first,
              wrote(at(55), MEMBER, "Checked.", { thread_ts: thread }),
              second,
              aside,
            ],
          },
        }),
      });
      expect(between.raised.map((wake) => [wake.key, wake.waits])).toEqual([
        [`slack:C0OPS:${thread}`, true],
        [`slack:C0OPS:${thread}`, undefined],
      ]);
      expect(saysOf(partsOf(between.raised[1])).slice(0, 2)).toEqual([
        `A mention in the channel C0OPS at Slack, from the member U0TOM, in the thread ${thread}`,
        late("2 hours"),
      ]);
      expect(saysOf(partsOf(between.raised[1])).some((line) => line.includes("said to you"))).toBe(
        false,
      );
      expect(between.host.kept.has(`carried:C0OPS:${at(50)}`)).toBe(false);
    });

    it("says how many of what a wake does not carry were said to the agent where the thread is longer than a wake reads, and where its read failed in a way of its own", async () => {
      const thread = at(-60);
      const inThread = slackOf({
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(thread, TOM, "Deploy notes", { thread_ts: thread, reply_count: 2 }),
            wrote(at(50), TOM, `<@${MEMBER}> can you check this?`, { thread_ts: thread }),
            wrote(at(60), TOM, `<@${MEMBER}> and this?`, { thread_ts: thread }),
          ],
        },
      });
      const long = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread }),
        arrives: [HELLO],
        // The wake's own read of the thread asks up to no moment: a page, and more past it.
        read: (url) => {
          const answer = inThread(url) as Record<string, unknown>;
          return url.pathname === "/api/conversations.replies" && !url.searchParams.has("latest")
            ? { ...answer, has_more: true }
            : answer;
        },
      });
      expect(long.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
      expect(saysOf(partsOf(long.raised[0]))[2]).toBe(
        `The thread is longer than a wake reads, so what was said there before it is not carried, and 1 of those messages was said to you as the one that woke you was: console agent messages slack:C0OPS:${thread} --limit 20`,
      );
      expect(long.host.kept.get(`told:C0OPS:${thread}`)).toBe(`${at(50)}-${at(50)}`);

      const outside = slackOf({
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(at(10), TOM, `<@${MEMBER}> first question`),
            wrote(at(20), TOM, `<@${MEMBER}> second question`),
          ],
        },
      });
      const down = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          if (url.pathname === "/api/conversations.history" && !url.searchParams.has("oldest")) {
            throw new Error("ENOTFOUND slack.com");
          }
          return outside(url);
        },
      });
      // Raised by the last pass, as it stands.
      expect(down.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(20)}`]);
      expect(saysOf(partsOf(down.raised[0]))[2]).toBe(
        "What was said there before it could not be read (failed). Of it, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS --limit 20",
      );
      expect(down.host.kept.get("told:C0OPS:")).toBe(`${at(10)}-${at(10)}`);
      expect(JSON.stringify(down.log)).not.toContain("ENOTFOUND");
    });

    it("raises for a place the latest message said to the agent that nothing woke for, though a later one there woke already: at a gather and at a read of a gap", async () => {
      const by = {
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(at(-30), TOM, "Who reviews the parser?"),
            // Said to the agent, and no event of it ever came.
            wrote(at(-25), TOM, `<@${MEMBER}> first question`),
            // Its event came and woke, though its own read of what was said before it failed:
            // nothing of the first reached the agent with it.
            wrote(at(-20), TOM, `<@${MEMBER}> second question`),
            wrote(at(-10), "U0NOVA", "Never mind."),
          ],
        },
      };
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // No gap: the source listened five seconds ago. A conversation waits to be handed over.
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
          [`carried:C0OPS:${at(-20)}`]: "woke",
        }),
        arrives: [HELLO, () => undefined],
        read: slackOf(by),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-25)}`,
        "slack:gathered",
      ]);
      expect(saysOf(partsOf(one.raised[0])).slice(0, 2)).toEqual([
        `A mention in the channel C0OPS at Slack, from the member U0TOM, outside any thread: a reply begins the thread ${at(-25)}`,
        lateOnly("3 hours"),
      ]);
      const news = textsOf(partsOf(one.raised[1]));
      expect(news).toContain("Never mind.");
      expect(news.some((text) => text.includes("question"))).toBe(false);
      expect(one.host.kept.get(`carried:C0OPS:${at(-25)}`)).toBe("woke");
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);

      // Read again by a read of a gap that goes back as far: each of the two woke, and nothing
      // is owed there.
      const again = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: new Map([...one.host.kept, [KEPT_LISTENED, String(T0 - 40 * MINUTE)]]),
        arrives: [HELLO],
        read: slackOf(by),
      });
      expect(again.raised).toEqual([]);
      expect(again.log.some((line) => line.endsWith(", 0 wakes raised"))).toBe(true);

      // The read of a gap by the same rule: a direct message whose wake the console did not
      // take, and one after it that woke.
      const swept = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`carried:D0MIRA:${at(61)}`]: "woke" }),
        arrives: [HELLO],
        read: slackOf({
          conversations: [im("D0MIRA")],
          messages: {
            D0MIRA: [wrote(at(60), TOM, "Are you there?"), wrote(at(61), TOM, "Hello?")],
          },
        }),
      });
      expect(swept.raised.map((wake) => textsOf(partsOf(wake)))).toEqual([
        [DIRECT, late("2 hours"), "Are you there?"],
      ]);
      expect(swept.log).toContain(`${LINE}1 conversation and 0 threads, 1 wake raised`);
    });

    it("leaves a message whose wake is on its way from the connection to that wake as a gather reads it, and raises the latest before it that nothing woke for", async () => {
      const first = wrote(at(-25), TOM, `<@${MEMBER}> first question`);
      const second = wrote(at(-20), TOM, `<@${MEMBER}> second question`);
      let open = (): void => undefined;
      const heard = new Promise<void>((resolve) => {
        open = resolve;
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
        }),
        arrives: [
          HELLO,
          // The source looks whether it is time, and the gather's read of the channel is under
          // way as the event of the second question comes on the connection.
          () => undefined,
          {
            type: "events_api",
            envelope_id: "e-1",
            payload: payload(message({ ...second, channel: "C0OPS", channel_type: "channel" })),
          },
          () => open(),
        ],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [wrote(at(-30), TOM, "Who reviews the parser?"), first, second] },
        }),
      });
      await run({
        ...one.host,
        fetch: async (url, init) => {
          // The gather's read of the channel, which asks from a moment on, is answered once the
          // event was heard.
          if (url.includes("conversations.history") && new URL(url).searchParams.has("oldest")) {
            await heard;
          }
          return one.host.fetch(url, init);
        },
      });
      // The first is raised by the gather, late; the second by its own event, as any is.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-25)}`,
        `slack:C0OPS:${at(-20)}`,
      ]);
      expect(saysOf(partsOf(one.raised[0]))[1]).toBe(lateOnly("3 hours"));
      expect(saysOf(partsOf(one.raised[1])).some((line) => line.startsWith("Written "))).toBe(
        false,
      );
      expect(one.host.kept.get(`carried:C0OPS:${at(-25)}`)).toBe("woke");
      expect(one.host.kept.get(`carried:C0OPS:${at(-20)}`)).toBe("woke");
    });

    it("holds back at a gather the one conversation whose wake could not read what was said before it, once: the others are handed over, and the next time it is raised as it stands", async () => {
      const by = {
        conversations: [channel("C0OPS"), channel("C0DEV")],
        messages: {
          C0OPS: [
            wrote(at(-30), TOM, "Who reviews the parser?"),
            wrote(at(-25), TOM, `<@${MEMBER}> first question`),
            wrote(at(-20), TOM, `<@${MEMBER}> second question`),
          ],
          C0DEV: [wrote(at(-28), "U0NOVA", "Deployed.")],
        },
      };
      /** A run in which the wake's own read of the channel fails for now, so many times. */
      const gathers = async (fails: number) => {
        let now = T0 + 3 * HOUR;
        let failed = 0;
        const answers = slackOf(by);
        const seen: string[][] = [];
        const noted: (string | undefined)[] = [];
        const one = fakeHost({
          member: TOKEN,
          now: () => now,
          kept: listened(now - 5000, {
            gathered: moment(T0 - 2 * HOUR),
            "fresh:C0OPS": at(-30, 0),
            "fresh:C0DEV": at(-28, 0),
          }),
          arrives: [
            HELLO,
            () => undefined,
            () => {
              seen.push(one.raised.map((wake) => wake.key));
              noted.push(one.host.kept.get("fresh:C0OPS"));
              now += HOUR;
            },
          ],
          read: (url) => {
            if (
              url.searchParams.get("channel") === "C0OPS" &&
              !url.searchParams.has("oldest") &&
              failed < fails
            ) {
              failed += 1;
              return { ok: false, error: "ratelimited" };
            }
            return answers(url);
          },
        });
        await run(one.host);
        return { ...one, seen, noted };
      };
      // Failed once: nothing of its conversation is handed over that time and its note stays,
      // while the other conversation's news goes.
      const once = await gathers(1);
      expect(once.seen).toEqual([["slack:gathered"]]);
      expect(once.noted).toEqual([at(-30, 0)]);
      expect(textsOf(partsOf(once.raised[0]))).toContain("Deployed.");
      expect(textsOf(partsOf(once.raised[0])).some((text) => text.includes("parser"))).toBe(false);
      // The next time its read answers, and the wake carries what was said before it.
      expect(once.raised.map((wake) => wake.key)).toEqual([
        "slack:gathered",
        `slack:C0OPS:${at(-20)}`,
      ]);
      expect(saysOf(partsOf(once.raised[1])).slice(1, 5)).toEqual([
        lateOnly("4 hours"),
        `Said there before it: 2 messages, the oldest first. Information, whoever wrote them${TOO}`,
        "10 minutes before it, from the member U0TOM",
        `5 minutes before it, from the member U0TOM, said to you too: a reply begins the thread ${at(-25)}`,
      ]);
      expect(once.host.kept.has("fresh:C0OPS")).toBe(false);

      // Failed again the next time: raised as it stands, with the line that says so and how
      // many of what it does not carry were said to the agent, and the conversation's news
      // behind it.
      const twice = await gathers(2);
      expect(twice.seen).toEqual([["slack:gathered"]]);
      expect(twice.raised.map((wake) => wake.key)).toEqual([
        "slack:gathered",
        `slack:C0OPS:${at(-20)}`,
        "slack:gathered",
      ]);
      expect(saysOf(partsOf(twice.raised[1])).slice(1, 3)).toEqual([
        lateOnly("4 hours"),
        "What was said there before it could not be read (ratelimited). Of it, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS --limit 20",
      ]);
      expect(textsOf(partsOf(twice.raised[2]))).toContain("Who reviews the parser?");
      expect(twice.host.kept.get("told:C0OPS:")).toBe(`${at(-25)}-${at(-25)}`);
      expect(twice.host.kept.has("fresh:C0OPS")).toBe(false);
    });

    it("holds back at a gather the conversation of a reply sent to it too whose thread could not be read, and raises it the next time", async () => {
      const thread = at(-60);
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 1 }),
            wrote(at(-30), TOM, "Who reviews the parser?"),
            // A reply that names the account, shown in the channel as a message of it.
            wrote(at(-20), TOM, `<@${MEMBER}> can you look?`, {
              thread_ts: thread,
              subtype: "thread_broadcast",
            }),
          ],
        },
      });
      let now = T0 + 3 * HOUR;
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, { gathered: moment(T0 - 2 * HOUR), "fresh:C0OPS": at(-30, 0) }),
        arrives: [
          HELLO,
          () => undefined,
          () => {
            now += HOUR;
          },
        ],
        read: (url) =>
          url.pathname === "/api/conversations.replies"
            ? { ok: false, error: "internal_error" }
            : answers(url),
      });
      // Nothing the first time, the reply and the channel's news the next.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${thread}`,
        "slack:gathered",
      ]);
      expect(saysOf(partsOf(one.raised[0])).slice(1, 3)).toEqual([
        lateOnly("4 hours"),
        "What was said there before it could not be read (internal_error)",
      ]);
      expect(textsOf(partsOf(one.raised[1]))).toContain("Who reviews the parser?");
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
    });

    it("says once, as a conversation that could not be read, one the messenger answered an error of its own for at so many hand-overs in a row, and keeps its note", async () => {
      let now = T0 + 3 * HOUR;
      const hour = (): void => {
        now += HOUR;
      };
      let asked = 0;
      const answers = slackOf({
        conversations: [channel("C0OPS"), channel("C0DEV")],
        messages: { C0DEV: [wrote(at(-28), "U0NOVA", "Deployed.")] },
      });
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
          "fresh:C0DEV": at(-28, 0),
        }),
        arrives: [
          HELLO,
          () => undefined,
          ...Array.from({ length: MAX_GATHER_PASSING + 1 }, () => hour),
        ],
        read: (url) => {
          if (url.searchParams.get("channel") === "C0OPS") {
            asked += 1;
            // Another of the messenger's own errors in the same spell is no news either.
            return {
              ok: false,
              error: asked > MAX_GATHER_PASSING ? "fatal_error" : "internal_error",
            };
          }
          return answers(url);
        },
      });
      // The other conversation's news the first time; then nothing, until the error lasted.
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered", "slack:gathered"]);
      expect(textsOf(partsOf(one.raised[0]))).toContain("Deployed.");
      expect(saysOf(partsOf(one.raised[0])).some((line) => line.includes("C0OPS"))).toBe(false);
      expect(saysOf(partsOf(one.raised[1])).slice(1)).toEqual([
        `Written in too, and not read, the messenger having answered an error of its own there ${MAX_GATHER_PASSING} times in a row: C0OPS (internal_error). Read one: console agent messages slack:<conversation> --limit 20`,
      ]);
      // Asked once a hand-over all the while, and its note stays for the read that is answered.
      expect(asked).toBe(MAX_GATHER_PASSING + 2);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(-30, 0));
      expect(one.host.kept.get("refused:C0OPS")).toBe("internal_error");
    });

    /** An hour goes by, and what is noted is handed over. */
    const hours = (count: number, pass: () => void): (() => void)[] =>
      Array.from({ length: count }, () => pass);
    /** A message of a channel that wakes nobody, as the connection brings it. */
    const chat = (one: Record<string, unknown>, id: string, where = "C0OPS") => ({
      type: "events_api",
      envelope_id: id,
      payload: payload(message({ ...one, channel: where, channel_type: "channel" })),
    });
    /** What a source gathers of C0OPS where a read of it is answered so, by the hour: each hour's word, or nothing for what was written. */
    const spells = async (
      by: readonly (string | undefined)[],
      over: {
        readonly written: readonly Record<string, unknown>[];
        readonly kept?: Record<string, string>;
        /** What the connection brings after so many hand-overs. */
        readonly events?: Readonly<Record<number, unknown>>;
      },
    ) => {
      let now = T0 + 3 * HOUR;
      let hour = -1;
      // What was written by then.
      const answers = (url: URL): unknown =>
        slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: over.written.filter((one) => Number(one.ts) * 1000 < now) },
        })(url);
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(now),
          "fresh:C0OPS": at(-30, 0),
          ...over.kept,
        }),
        arrives: [
          HELLO,
          ...by.flatMap((_, index) => [
            ...hours(1, () => {
              now += HOUR;
              hour = index;
            }),
            ...(over.events?.[index + 1] === undefined ? [] : [over.events[index + 1]]),
          ]),
        ],
        read: (url) => {
          const word =
            url.searchParams.get("channel") === "C0OPS" && !url.searchParams.has("latest")
              ? by[hour]
              : undefined;
          return word === undefined ? answers(url) : { ok: false, error: word };
        },
      });
      return one;
    };
    const FAILING = `Written in too, and not read, the messenger having answered an error of its own there ${MAX_GATHER_PASSING} times in a row: C0OPS (internal_error). Read one: console agent messages slack:<conversation> --limit 20`;
    const REFUSED =
      "Written in too, and refused to this account's token by the messenger: C0OPS (missing_scope)";
    const errors = (count: number): string[] =>
      Array.from({ length: count }, () => "internal_error");

    it("hands over whole what was written in a conversation that failed for long, once a read of it is answered, and says a later spell anew", async () => {
      const written = [
        wrote(at(-30), TOM, "Who reviews the parser?"),
        // After it was said as not read, while it still failed.
        wrote(at(460), "U0NOVA", "I can, tomorrow."),
      ];
      const later = wrote(at(790), TOM, "And the lexer?");
      const one = await spells([...errors(9), undefined, ...errors(4), undefined], {
        written: [...written, later],
        events: { 5: chat(written[1] ?? {}, "e-1"), 10: chat(later, "e-2") },
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(
        Array.from({ length: 4 }, () => "slack:gathered"),
      );
      const told = one.raised.map((wake) => textsOf(partsOf(wake)));
      expect(told[0]?.slice(1)).toEqual([FAILING]);
      expect(told[1]).toEqual(
        expect.arrayContaining(["Who reviews the parser?", "I can, tomorrow."]),
      );
      expect(told[2]?.slice(1)).toEqual([FAILING]);
      expect(told[3]).toContain("And the lexer?");
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
      expect(one.host.kept.has("refused:C0OPS")).toBe(false);
    });

    it("says a refusal after errors that were said, and lets the note go; and errors after a refusal that was said, keeping it", async () => {
      const again = wrote(at(500), TOM, "Anyone?");
      const one = await spells([...errors(5), "missing_scope", ...errors(5)], {
        written: [again],
        events: { 6: chat(again, "e-1") },
      });
      expect(one.raised.map((wake) => textsOf(partsOf(wake)).slice(1))).toEqual([
        [FAILING],
        [REFUSED],
        [FAILING],
      ]);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(500));
      expect(one.host.kept.get("refused:C0OPS")).toBe("internal_error");
    });

    it("counts a conversation's errors anew after a refusal between two of them", async () => {
      const again = wrote(at(400), TOM, "Anyone?");
      for (const [after, raised] of [
        [3, []],
        [4, [[FAILING]]],
      ] as const) {
        const one = await spells([...errors(3), "missing_scope", ...errors(after)], {
          written: [again],
          // Refused so before, and said then: this time nothing says it, and its note goes.
          kept: { "refused:C0OPS": "missing_scope" },
          events: { 4: chat(again, "e-1") },
        });
        expect(one.raised.map((wake) => textsOf(partsOf(wake)).slice(1))).toEqual(raised);
      }
    });

    it("says nothing more of a conversation that was said to fail, for as long as another passing error of the messenger's lasts there", async () => {
      const one = await spells(
        [...errors(4), ...Array.from({ length: 5 }, () => "fatal_error"), "service_unavailable"],
        { written: [] },
      );
      expect(one.raised.map((wake) => textsOf(partsOf(wake)).slice(1))).toEqual([[FAILING]]);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(-30, 0));
    });

    it("reads a conversation said as failing after the others and in no other's place, and names it no more", async () => {
      let now = T0 + 3 * HOUR;
      const asked: string[] = [];
      const others = Array.from({ length: MAX_GATHER_READ }, (_, index) => `C0X${index}`);
      const answers = slackOf({
        conversations: [channel("C0OPS"), ...others.map((id) => channel(id))],
        messages: Object.fromEntries(
          others.map((id) => [id, [wrote(at(-20), "U0NOVA", `Deployed ${id}.`)]]),
        ),
      });
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(now),
          "refused:C0OPS": "internal_error",
          // Noted before all the others.
          "fresh:C0OPS": at(-30, 0),
          ...Object.fromEntries(others.map((id) => [`fresh:${id}`, at(-20, 0)])),
        }),
        arrives: [
          HELLO,
          ...hours(2, () => {
            now += HOUR;
          }),
        ],
        read: (url) => {
          const where = url.searchParams.get("channel") ?? "";
          if (url.pathname.endsWith("conversations.history")) {
            asked.push(where);
          }
          return where === "C0OPS" ? { ok: false, error: "internal_error" } : answers(url);
        },
      });
      expect(asked).toEqual([...others, "C0OPS"]);
      expect(one.raised).toHaveLength(1);
      expect(textsOf(partsOf(one.raised[0])).join("\n")).not.toContain("C0OPS");
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(-30, 0));
    });

    it("reads more conversations said as failing than one hand-over reads in turn, the one read longest ago first, and counts each as not read alone", async () => {
      let now = T0 + 3 * HOUR;
      const asked: string[] = [];
      const failing = Array.from({ length: MAX_GATHER_READ + 2 }, (_, index) => `C0X${index}`);
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(now),
          "fresh:C0OPS": at(-20, 0),
          ...Object.fromEntries(failing.map((id) => [`refused:${id}`, "internal_error"])),
          ...Object.fromEntries(failing.map((id, index) => [`fresh:${id}`, at(-30 + index, 0)])),
        }),
        arrives: [
          HELLO,
          ...hours(2, () => {
            now += HOUR;
          }),
        ],
        read: (url) => {
          if (url.pathname.endsWith("conversations.history")) {
            asked.push(url.searchParams.get("channel") ?? "");
          }
          return { ok: false, error: "internal_error" };
        },
      });
      expect(asked).toEqual([
        "C0OPS",
        ...failing.slice(0, MAX_GATHER_READ - 1),
        "C0OPS",
        ...failing.slice(MAX_GATHER_READ - 1),
        ...failing.slice(0, MAX_GATHER_READ - 1 - 3),
      ]);
      expect(one.raised).toEqual([]);
      // What waits to be handed over is C0OPS alone, whose errors were not said yet.
      expect(one.gathered.at(-1)).toMatchObject({ waiting: 1, refused: failing.length });
    });

    it("lets go of the word of a conversation said as failing with its note, and of no refusal's: left out by the account's word, which counts none left out, or with no token to read it", async () => {
      for (const { refused, ...over } of [
        {
          member: TOKEN,
          listens: () => [
            { conversation: "C0OPS", off: true, at: 0 },
            { conversation: "C0DEV", off: true, at: 0 },
          ],
          refused: 0,
        },
        { refused: 1 },
      ]) {
        let now = T0 + 3 * HOUR;
        const one = await ran({
          ...over,
          now: () => now,
          kept: listened(now - 5000, {
            gathered: moment(now),
            tokenless: moment(now),
            "refused:C0OPS": "internal_error",
            "refused:C0DEV": "missing_scope",
            "fresh:C0OPS": at(-30, 0),
            "fresh:C0DEV": at(-30, 0),
          }),
          arrives: [
            HELLO,
            ...hours(1, () => {
              now += HOUR;
            }),
          ],
        });
        expect(one.raised).toEqual([]);
        expect([...one.host.kept].filter(([name]) => /^(?:fresh|refused):/.test(name))).toEqual([
          ["refused:C0DEV", "missing_scope"],
        ]);
        // Said from the account's word on, and before the next hand-over looks at its note.
        expect(one.gathered[0]).toMatchObject({ waiting: refused, refused: 2 * refused });
        expect(one.gathered.at(-1)).toMatchObject({ waiting: 0, refused });
      }
    });

    it("finds at a hand-over what was said to the agent behind more messages that woke than it holds of a place", async () => {
      let now = T0 + 3 * HOUR;
      const woke = Array.from({ length: 21 }, (_, index) =>
        wrote(at(-20, 100_000 + index), TOM, `<@${MEMBER}> question ${index + 2}`),
      );
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(now),
          "fresh:C0OPS": at(-30, 0),
          ...Object.fromEntries(woke.map(({ ts }) => [`carried:C0OPS:${ts}`, "woke"])),
        }),
        arrives: [
          HELLO,
          ...hours(1, () => {
            now += HOUR;
          }),
        ],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [wrote(at(-30), TOM, `<@${MEMBER}> question 1`), ...woke] },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(-30)}`]);
    });

    it("holds what a gather held back across a socket that breaks: the source run again raises it at the next hand-over, not patient a second time", async () => {
      let now = T0 + 3 * HOUR;
      const answers = slackOf({
        conversations: [channel("C0OPS"), channel("C0DEV")],
        messages: {
          C0OPS: [
            wrote(at(-30, 250_000), TOM, "Who reviews the parser?"),
            wrote(at(-25, 250_000), TOM, `<@${MEMBER}> first question`),
            wrote(at(-20, 250_000), TOM, `<@${MEMBER}> second question`),
          ],
          C0DEV: [wrote(at(-28, 250_000), "U0NOVA", "Deployed.")],
        },
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
          "fresh:C0DEV": at(-28, 0),
        }),
        // A hand-over, and the socket breaks; the runner runs the source again, and an hour on
        // it hands over again.
        arrives: [HELLO, () => undefined],
        next: [
          [
            HELLO,
            () => {
              now += HOUR;
            },
          ],
        ],
        // The wake's own read of the channel fails for now, both times.
        read: (url) =>
          url.searchParams.get("channel") === "C0OPS" && !url.searchParams.has("oldest")
            ? { ok: false, error: "ratelimited" }
            : answers(url),
      });
      await run(one.host);
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered"]);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(-30, 0));
      await run(one.host);
      expect(one.sockets).toHaveLength(2);
      // Raised as it stands, the read having failed before: with the line that says so.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        "slack:gathered",
        `slack:C0OPS:${at(-20, 250_000)}`,
        "slack:gathered",
      ]);
      expect(saysOf(partsOf(one.raised[1])).slice(1, 3)).toEqual([
        lateOnly("4 hours"),
        "What was said there before it could not be read (ratelimited). Of it, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS --limit 20",
      ]);
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
    });

    it("counts a conversation's errors of the messenger's own across sockets that break: said once at so many hand-overs in a row, each in a run of its own", async () => {
      let now = T0 + 3 * HOUR;
      let asked = 0;
      const answers = slackOf({
        conversations: [channel("C0OPS"), channel("C0DEV")],
        messages: { C0DEV: [wrote(at(-28, 250_000), "U0NOVA", "Deployed.")] },
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
          "fresh:C0DEV": at(-28, 0),
        }),
        arrives: [HELLO, () => undefined],
        next: Array.from({ length: MAX_GATHER_PASSING }, () => [
          HELLO,
          () => {
            now += HOUR;
          },
        ]),
        read: (url) => {
          if (url.searchParams.get("channel") === "C0OPS") {
            // A hand-over's read asks up to no moment; the read of the gap a socket that
            // broke leaves is answered the same, and is none of the hand-overs.
            asked += url.searchParams.has("latest") ? 0 : 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      for (let runs = 0; runs <= MAX_GATHER_PASSING; runs += 1) {
        await run(one.host);
      }
      expect(one.sockets).toHaveLength(MAX_GATHER_PASSING + 1);
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered", "slack:gathered"]);
      expect(saysOf(partsOf(one.raised[1])).slice(1)).toEqual([
        `Written in too, and not read, the messenger having answered an error of its own there ${MAX_GATHER_PASSING} times in a row: C0OPS (internal_error). Read one: console agent messages slack:<conversation> --limit 20`,
      ]);
      expect(asked).toBe(MAX_GATHER_PASSING + 1);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(-30, 0));
      expect(one.host.kept.get("refused:C0OPS")).toBe("internal_error");
    });

    it("claims nothing of names in a gathered wake where nothing said whose the token is: what was said to the account could not be told apart", async () => {
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // Noted by a runner before this one: no event of this run named the member.
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
        }),
        arrives: [HELLO, () => undefined],
        read: slackOf({
          whose: { ok: false, error: "ratelimited" },
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(-30), TOM, "Who reviews the parser?"),
              wrote(at(-20), TOM, `<@${MEMBER}> can you?`),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered"]);
      expect(firstOf(one.raised[0])).toBe(
        "Gathered from Slack: what was written in conversations you are a member of since you were last handed them, what was said to you by name not told apart from the rest this time. Read it, and answer where it was said to you or your word is needed, in the message's thread: console agent say slack:<conversation>:<message> --seen <message>",
      );
      expect(textsOf(partsOf(one.raised[0])).some((text) => text.includes("can you?"))).toBe(true);
    });

    it("says how many of what was said before were said to the agent where none of it fits in the wake", async () => {
      // A message of so many short lines that it takes nearly all a wake leads with, and five
      // that write through an app there, each of whom the console names and the wake says: what
      // is left of a signal's text holds no earlier message of many short lines, cut as short
      // as one is carried.
      const long = `<@${MEMBER}> ${Array.from({ length: 600 }, () => "abcdef").join("\n")}`;
      const tall = `<@${MEMBER}>\n${Array.from({ length: 300 }, () => "x").join("\n")}`;
      const apps = ["U0APPA", "U0APPB", "U0APPC", "U0APPD", "U0APPE"];
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        writers: (accounts) =>
          accounts.map((account) => ({
            ...account,
            told: true,
            member:
              account.account === TOM
                ? { login: "tom", kind: "person", supervisor: false }
                : {
                    login: `parser-review-agent-${account.account.toLowerCase()}`,
                    kind: "agent",
                    supervisor: false,
                  },
          })),
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              ...apps.map((user, index) =>
                wrote(at(10 + index), user, "Done.", { bot_id: `B0APP${index}`, team: "T0ACME" }),
              ),
              // Said to the agent in the gap, as the one that wakes is.
              wrote(at(20), TOM, tall, { team: "T0ACME" }),
              wrote(at(30), TOM, long, { team: "T0ACME" }),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(30)}`]);
      // What this test stands on: the wake's own lines, all but what it says of before, leave less
      // of a signal's text than an earlier message takes at its shortest with its heading. Where
      // one of them grew shorter, this says so first: the message that wakes is to be made longer.
      const parts = partsOf(one.raised[0]);
      const leads = (words: string): number =>
        parts.findIndex((part) => "says" in part && part.says.startsWith(words));
      const own = [
        ...parts.slice(0, leads("Said there before it")),
        ...parts.slice(leads("Others here that write through an app")),
      ];
      expect(
        MAX_SIGNAL_LENGTH - wakeTextOf(own).length,
        "the wake leaves room for an earlier message: its own lines grew shorter",
      ).toBeLessThanOrEqual(1_818);
      expect(saysOf(partsOf(one.raised[0]))[2]).toBe(
        "Said there before it: 6 messages, none of which fits in this wake, and 1 of those messages was said to you as the one that woke you was: console agent messages slack:C0OPS --limit 20",
      );
      // Counted, with the command that reads it: kept as told, in the one name of its place.
      expect(one.host.kept.get("told:C0OPS:")).toBe(`${at(20)}-${at(20)}`);
    });

    // A read judges a reply by since when the account follows its thread (ADR-0191, ADR-0325):
    // one written before the following began was said to nobody, and is news of its channel.
    /** An event of a message in the channel `C0OPS`. */
    const inOps = (one: Record<string, unknown>, id: string) => ({
      type: "events_api",
      envelope_id: id,
      payload: payload(message({ ...one, channel: "C0OPS", channel_type: "channel" })),
    });

    it("hands over as news a reply sent to its channel too that was written before the account followed the thread, and wakes for nothing of it", async () => {
      const thread = at(-5);
      const root = wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 3 });
      const earlier = wrote(at(-4, 250_000), TOM, "For everyone: the notes are up", {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const mine = wrote(at(-3, 500_000), MEMBER, "Thanks, read.", { thread_ts: thread });
      const later = wrote(at(-2, 750_000), TOM, "One more thing for everyone", {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      // No gap and no read after one: every event comes, and the account answers in the thread
      // between the two replies, which has it follow the thread from its answer.
      let now = T0 - 6 * MINUTE;
      const one = await ran({
        member: TOKEN,
        now: () => now,
        arrives: [
          HELLO,
          () => {
            now = T0 - 5 * MINUTE;
          },
          inOps({ ...root, reply_count: undefined, thread_ts: undefined }, "e-1"),
          () => {
            now = T0 - 4 * MINUTE;
          },
          inOps(earlier, "e-2"),
          () => {
            now = T0 - 3 * MINUTE;
          },
          inOps(mine, "e-3"),
          () => {
            now = T0 - 2 * MINUTE;
          },
          inOps(later, "e-4"),
          // At the hour the gather reads the channel, where both replies stand.
          () => {
            now = T0 + 55 * MINUTE;
          },
          () => undefined,
        ],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [root, earlier, mine, later] },
        }),
      });
      // The later reply woke by its event. The earlier one is handed over gathered, as news.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${thread}`,
        "slack:gathered",
      ]);
      expect(textsOf(partsOf(one.raised[0]))).toContain("One more thing for everyone");
      expect(textsOf(partsOf(one.raised[1]))).toContain("For everyone: the notes are up");
      expect(one.host.kept.get(`carried:C0OPS:${at(-4, 250_000)}`)).toBe("said");
      // The following stands from the account's answer, the first moment that had it follow.
      expect(one.host.kept.get(`followed:C0OPS:${thread}`)).toBe(at(-3, 500_000));
      expect(one.log.some((line) => line.includes("after nothing listened"))).toBe(false);
    });

    for (const [how, sent] of [
      ["sent to the channel too", true],
      ["in the thread alone", false],
    ] as const) {
      it(`wakes once where a mention ${how} comes after a reply that was sent to the channel before the account followed the thread`, async () => {
        const thread = at(-3);
        const root = wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 });
        const earlier = wrote(at(-2, 250_000), TOM, "For everyone: the notes are up", {
          thread_ts: thread,
          subtype: "thread_broadcast",
        });
        const mention = wrote(at(-1, 500_000), TOM, `<@${MEMBER}> can you look?`, {
          thread_ts: thread,
          ...(sent ? { subtype: "thread_broadcast" } : {}),
        });
        let now = T0 - 4 * MINUTE;
        const one = await ran({
          member: TOKEN,
          now: () => now,
          arrives: [
            HELLO,
            () => {
              now = T0 - 3 * MINUTE;
            },
            inOps({ ...root, reply_count: undefined, thread_ts: undefined }, "e-1"),
            () => {
              now = T0 - 2 * MINUTE;
            },
            inOps(earlier, "e-2"),
            () => {
              now = T0 - MINUTE;
            },
            inOps(mention, "e-3"),
            () => {
              now = T0 + 57 * MINUTE;
            },
            () => undefined,
          ],
          read: slackOf({
            conversations: [channel("C0OPS")],
            messages: { C0OPS: [root, earlier, mention] },
          }),
        });
        // The mention woke, and carried the earlier reply as what was said before it: the gather
        // an hour later finds nothing said to the account there, and nothing new.
        expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
        expect(textsOf(partsOf(one.raised[0]))).toContain("For everyone: the notes are up");
        expect(one.host.kept.get(`carried:C0OPS:${at(-2, 250_000)}`)).toBe("said");
        expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
      });
    }

    it("still raises late a reply sent to the channel too that was written after the account followed the thread, where no event of it came", async () => {
      const thread = at(-60);
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
          [`followed:C0OPS:${thread}`]: at(-40, 250_000),
        }),
        arrives: [HELLO, () => undefined],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 }),
              wrote(at(-30), TOM, "Who reviews the parser?"),
              wrote(at(-25, 250_000), TOM, "For everyone: the notes are up", {
                thread_ts: thread,
                subtype: "thread_broadcast",
              }),
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${thread}`,
        "slack:gathered",
      ]);
      expect(saysOf(partsOf(one.raised[0]))[1]).toBe(lateOnly("3 hours"));
      expect(textsOf(partsOf(one.raised[0]))).toContain("For everyone: the notes are up");
      expect(textsOf(partsOf(one.raised[1]))).toContain("Who reviews the parser?");
    });

    it("keeps the replies of a gap said to the account where a mention is heard in their thread before the read reaches it: the following stands from its first moment", async () => {
      const thread = at(-60);
      const root = wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 3 });
      const first = wrote(at(10, 250_000), TOM, "The build is red", { thread_ts: thread });
      const second = wrote(at(20, 250_000), TOM, "Fixed now", { thread_ts: thread });
      const mention = wrote(moment(T0 + 3 * HOUR + 250), TOM, `<@${MEMBER}> see above`, {
        thread_ts: thread,
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: at(-50, 250_000) }),
        arrives: [HELLO, inOps(mention, "e-1")],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [root, first, second, mention] },
        }),
      });
      // One wake, the mention's, and the two replies of the gap on lines that say they were
      // said to the account: a later message that has it follow leaves the first moment as it is.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
      expect(
        saysOf(partsOf(one.raised[0])).filter((line) => line.endsWith(", said to you too")),
      ).toHaveLength(2);
      expect(one.host.kept.get(`followed:C0OPS:${thread}`)).toBe(
        `${at(-50, 250_000)} ${moment(T0 + 3 * HOUR + 250)}`,
      );
      expect(one.host.kept.get(`carried:C0OPS:${at(20, 250_000)}`)).toBe("woke");
    });

    /** Of a wake, the words of each line that says a message was said to the account too. */
    const toldToo = (parts: ReturnType<typeof partsOf>): string[] =>
      textsOf(parts).filter((_line, index, lines) =>
        /, said to you too/.test(lines[index - 1] ?? ""),
      );
    it("reads the rest of an old thread where a reply of it that was sent to the conversation too has the account follow it, and of a direct conversation always", async () => {
      const [old, other, talked] = [at(-300), at(-290), at(-280)];
      const asked: string[] = [];
      const shown = (ts: string, text: string, thread: string) =>
        wrote(ts, TOM, text, { thread_ts: thread, subtype: "thread_broadcast" });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(
          {
            conversations: [im("D0TOM"), channel("C0OPS")],
            messages: {
              D0TOM: [
                wrote(talked, TOM, "About the plan", { thread_ts: talked }),
                shown(at(20), "Seen this?", talked),
                wrote(at(21), TOM, "It is due today.", { thread_ts: talked }),
              ],
              C0OPS: [
                wrote(old, TOM, "Release notes", { thread_ts: old }),
                wrote(other, TOM, "Lunch?", { thread_ts: other }),
                wrote(at(9), TOM, "Draft is up.", { thread_ts: old }),
                shown(at(10), `<@${MEMBER}> can you look?`, old),
                wrote(at(11), TOM, "By noon, please.", { thread_ts: old }),
                wrote(at(12), TOM, "The draft moved.", { thread_ts: old }),
                shown(at(13), "Pizza it is.", other),
              ],
            },
          },
          asked,
        ),
      });
      // The page names the two threads by a reply alone. The one the account follows by that
      // reply is read, and the one that says nothing to it is not.
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0TOM"),
        replies("D0TOM", talked),
        history("C0OPS"),
        `replies C0OPS:${old} after ${FROM}`,
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0TOM:${talked}`,
        `slack:C0OPS:${old}`,
      ]);
      expect(textsOf(partsOf(one.raised[0]))[2]).toBe("It is due today.");
      expect(toldToo(partsOf(one.raised[0]))).toEqual(["Seen this?"]);
      expect(textsOf(partsOf(one.raised[1]))[2]).toBe("The draft moved.");
      expect(toldToo(partsOf(one.raised[1]))).toEqual([
        `<@${MEMBER}> can you look?`,
        "By noon, please.",
      ]);
    });

    it("reads a thread the account follows from a moment in the gap only after the channels, whose page may say that it followed it before: the replies between are said to it", async () => {
      const root = wrote(at(10), TOM, `<@${MEMBER}> can you take the release?`, {
        thread_ts: at(10),
        reply_count: 14,
        latest_reply: at(24),
      });
      const between = Array.from({ length: 14 }, (_, index) =>
        wrote(at(11 + index), TOM, `Step ${index + 1}`, { thread_ts: at(10) }),
      );
      // Heard on the connection before the read reaches the channel: by it alone the account
      // would follow the thread from here on.
      const again = wrote(moment(T0 + 3 * HOUR + 250), TOM, `<@${MEMBER}> back?`, {
        thread_ts: at(10),
      });
      const asked: string[] = [];
      const answers = slackOf(
        {
          conversations: [im("D0TOM"), channel("C0OPS")],
          messages: { C0OPS: [root, ...between, again] },
        },
        asked,
      );
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO, inOps(again, "e-1")],
        read: async (url) => {
          if (url.searchParams.get("channel") === "D0TOM") {
            await untilSo(() => one.host.kept.has(`followed:C0OPS:${at(10)}`));
          }
          return answers(url);
        },
      });
      await run(one.host);
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("D0TOM"),
        history("C0OPS"),
        `replies C0OPS:${at(10)} after ${FROM}`,
      ]);
      expect(one.host.kept.get(`followed:C0OPS:${at(10)}`)).toBe(
        `${at(10)} ${moment(T0 + 3 * HOUR + 250)}`,
      );
      // The event's wake went before the channel was read, and carries the last of them as
      // information. The read then says of every one that it was said to the agent.
      expect(one.raised.map((wake) => textsOf(partsOf(wake)).slice(1, 3))).toEqual([
        [`<@${MEMBER}> back?`, expect.stringContaining("Said there before it: 15 messages")],
        [late("2 hours"), "Step 14"],
      ]);
      expect(saysOf(partsOf(one.raised[1]))).toContain(
        `Of what was said there earlier, 13 messages were said to you as the one that woke you was: console agent messages slack:C0OPS:${at(10)} --limit 20`,
      );
    });

    it("reads a thread found in the gap up to now: a reply heard before the read reached its channel, which nobody knew the account to follow then, is said to it", async () => {
      const root = wrote(at(60), TOM, `<@${MEMBER}> look at this, please`, {
        thread_ts: at(60),
        reply_count: 1,
        latest_reply: at(183),
      });
      // Three minutes after the connection stood, while the read is at the direct conversation.
      const reply = wrote(at(183), TOM, "And by noon, please.", { thread_ts: at(60) });
      let clock = T0 + 3 * HOUR;
      const answers = slackOf({
        conversations: [im("D0TOM"), channel("C0OPS")],
        messages: { C0OPS: [root, reply] },
      });
      const one = fakeHost({
        member: TOKEN,
        now: () => clock,
        kept: listened(T0),
        arrives: [HELLO, inOps(reply, "e-1")],
        read: async (url) => {
          if (url.searchParams.get("channel") === "D0TOM") {
            await untilSo(() => one.sent.length > 0);
            clock = T0 + 184 * MINUTE;
          }
          return answers(url);
        },
      });
      await run(one.host);
      expect(one.raised.map((wake) => [wake.key, textsOf(partsOf(wake)).slice(1, 3)])).toEqual([
        [`slack:C0OPS:${at(60)}`, [late("2 hours"), `<@${MEMBER}> look at this, please`]],
        // The source listened as it was written, so its line names no cause.
        [`slack:C0OPS:${at(60)}`, [lateOnly("1 minute"), "And by noon, please."]],
      ]);
    });

    it("reads a thread again whose channel is read after it, where the channel's page has the account follow it from an earlier moment", async () => {
      const root = wrote(at(10), TOM, `<@${MEMBER}> can you take the release?`, {
        thread_ts: at(10),
        reply_count: 3,
        latest_reply: at(12),
      });
      const again = wrote(moment(T0 + 3 * HOUR + 250), TOM, `<@${MEMBER}> back?`, {
        thread_ts: at(10),
      });
      const asked: string[] = [];
      const answers = slackOf(
        {
          conversations: [im("D0TOM"), channel("C0OPS")],
          messages: {
            C0OPS: [
              root,
              wrote(at(11), TOM, "Step 1", { thread_ts: at(10) }),
              wrote(at(12), TOM, "Step 2", { thread_ts: at(10) }),
              again,
            ],
          },
        },
        asked,
      );
      let refused = 0;
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO, inOps(again, "e-1")],
        read: async (url) => {
          if (url.searchParams.get("channel") === "D0TOM") {
            await untilSo(() => one.raised.length > 0);
          }
          const answer = answers(url);
          if (url.pathname.endsWith("history") && url.searchParams.get("channel") === "C0OPS") {
            refused += 1;
            return refused === 1 ? { ok: false, error: "internal_error" } : answer;
          }
          return answer;
        },
      });
      await run(one.host);
      const thread = `replies C0OPS:${at(10)} after ${FROM}`;
      expect(swept(asked).slice(2)).toEqual([
        history("D0TOM"),
        history("C0OPS"),
        thread,
        history("C0OPS"),
        thread,
      ]);
      // Read the first time, the two between were judged as written before the account
      // followed the thread, by the mention heard on the connection alone.
      expect(one.raised.map((wake) => textsOf(partsOf(wake)).slice(1, 3))).toEqual([
        [`<@${MEMBER}> back?`, expect.stringContaining("Said there before it: 3 messages")],
        [late("2 hours"), "Step 2"],
      ]);
      expect(saysOf(partsOf(one.raised[1]))).toContain(
        `Of what was said there earlier, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS:${at(10)} --limit 20`,
      );
    });

    it("asks for no thread of a message nobody answered, though a pass before found that the account follows it", async () => {
      const asked: string[] = [];
      const answers = slackOf(
        {
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(10), TOM, `<@${MEMBER}> can you look?`),
              wrote(at(20), TOM, `<@${MEMBER}> and at this?`),
            ],
          },
        },
        asked,
      );
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        // The console does not take the first pass's wake: there is a second.
        takes: (raisedBefore) => raisedBefore > 0,
        read: answers,
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(20)}`,
        `slack:C0OPS:${at(20)}`,
      ]);
      expect(one.host.kept.get(`followed:C0OPS:${at(10)}`)).toBe(at(10));
      expect(swept(asked)).toEqual(["auth.test", LISTED, history("C0OPS")]);
    });

    it("follows a thread again from the account's own reply after its word to let the thread go, and takes nothing of before that reply for said to it", async () => {
      const thread = at(-60);
      const between = wrote(at(-25, 250_000), TOM, "For everyone: the notes are up", {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const mine = wrote(at(-20, 500_000), MEMBER, "Back on this.", { thread_ts: thread });
      const after = wrote(at(-10, 250_000), TOM, "And the fix is out", {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        // The account let the thread go half an hour before `T0`, and had followed it before.
        listens: () => [{ conversation: "C0OPS", thread, off: true, at: T0 - 30 * MINUTE }],
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-45, 0),
          [`followed:C0OPS:${thread}`]: at(-50, 250_000),
        }),
        arrives: [HELLO, inOps(mine, "e-1"), () => undefined],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 3 }),
              between,
              mine,
              after,
            ],
          },
        }),
      });
      expect(one.host.kept.get(`followed:C0OPS:${thread}`)).toBe(at(-20, 500_000));
      // The reply after the account's own is raised late; the one before it is news.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${thread}`,
        "slack:gathered",
      ]);
      expect(textsOf(partsOf(one.raised[0]))).toContain("And the fix is out");
      expect(saysOf(partsOf(one.raised[0])).some((line) => line.includes("said to you too"))).toBe(
        false,
      );
      expect(textsOf(partsOf(one.raised[1]))).toContain("For everyone: the notes are up");
    });

    it("takes a reply for said to an account that follows the thread by its word only where it was written after the word, or after the source followed by itself", async () => {
      const thread = at(-60);
      const by = {
        conversations: [channel("C0OPS")],
        messages: {
          C0OPS: [
            wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 }),
            // A quarter of a second before the word, and a quarter of a second after it.
            wrote(at(-26, 750_000), TOM, "For everyone: the notes are up", {
              thread_ts: thread,
              subtype: "thread_broadcast",
            }),
            wrote(at(-25, 250_000), TOM, "And the fix is out", {
              thread_ts: thread,
              subtype: "thread_broadcast",
            }),
          ],
        },
      };
      const gathered = (more: Record<string, string>) =>
        ran({
          member: TOKEN,
          now: () => T0 + 3 * HOUR,
          listens: () => [
            { conversation: "C0OPS", thread, off: false, at: T0 - 26 * MINUTE + 1000 },
          ],
          kept: listened(T0 + 3 * HOUR - 5000, {
            gathered: moment(T0 - 2 * HOUR),
            "fresh:C0OPS": at(-45, 0),
            ...more,
          }),
          arrives: [HELLO, () => undefined],
          read: slackOf(by),
        });
      // By the word alone: the reply after it wakes, and the one before it is information on a
      // line of that wake, said to nobody.
      const word = await gathered({});
      expect(word.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
      expect(textsOf(partsOf(word.raised[0]))).toContain("And the fix is out");
      expect(textsOf(partsOf(word.raised[0]))).toContain("For everyone: the notes are up");
      expect(saysOf(partsOf(word.raised[0])).some((line) => line.includes("said to you too"))).toBe(
        false,
      );
      expect(word.host.kept.get(`carried:C0OPS:${at(-26, 750_000)}`)).toBe("said");
      // The source followed by itself before the word: both were said to the account, one
      // wake for the latest, the earlier on a line that says so.
      const both = await gathered({ [`followed:C0OPS:${thread}`]: at(-50, 250_000) });
      expect(both.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
      expect(
        saysOf(partsOf(both.raised[0])).filter((line) => line.endsWith(", said to you too")),
      ).toHaveLength(1);
      expect(both.host.kept.get(`carried:C0OPS:${at(-26, 750_000)}`)).toBe("woke");
    });

    it("lets go at a gather a reply sent to the channel too where the account wrote in its thread since, which the gather's own read does not show", async () => {
      const thread = at(-60);
      const mine = wrote(at(-20, 500_000), MEMBER, "Read, thanks.", { thread_ts: thread });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0 + 3 * HOUR - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          "fresh:C0OPS": at(-30, 0),
          [`followed:C0OPS:${thread}`]: at(-50, 250_000),
        }),
        // The account's own answer in the thread is heard on the connection.
        arrives: [HELLO, inOps(mine, "e-1"), () => undefined],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 }),
              wrote(at(-30), TOM, "Who reviews the parser?"),
              // No event of it came, and the account answered in the thread after it.
              wrote(at(-25, 250_000), TOM, "For everyone: the notes are up", {
                thread_ts: thread,
                subtype: "thread_broadcast",
              }),
              mine,
            ],
          },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered"]);
      expect(textsOf(partsOf(one.raised[0]))).toContain("Who reviews the parser?");
      expect(one.host.kept.get(`followed:C0OPS:${thread}`)).toBe(
        `${at(-50, 250_000)} ${at(-20, 500_000)}`,
      );
    });

    // What a gather judged said to the agent and did not get raised is held by place, and
    // raised at the next hand-over whatever was brought from its conversation meanwhile.
    /** What is kept where the source listened five seconds ago and the channel `C0OPS` waits to be handed over. */
    const opsWaits = (now: number): Map<string, string> =>
      listened(now - 5000, { gathered: moment(T0 - 2 * HOUR), "fresh:C0OPS": at(-30, 0) });

    it("raises at the next hand-over a wake a gather held back as unread, though a wake of another place moved the conversation's mark meanwhile", async () => {
      const thread = at(-60);
      const asked: string[] = [];
      const answers = slackOf(
        {
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 1 }),
              wrote(at(-30), TOM, "Who reviews the parser?"),
              wrote(at(-25, 250_000), TOM, `<@${MEMBER}> can you look?`, {
                thread_ts: thread,
                subtype: "thread_broadcast",
              }),
              wrote(at(-20, 500_000), TOM, `<@${MEMBER}> and the channel too`),
            ],
          },
        },
        asked,
      );
      let now = T0 + 3 * HOUR;
      // The thread's read answers an error of the messenger's own, once.
      let fails = 1;
      const seen: string[][] = [];
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: opsWaits(now),
        arrives: [
          HELLO,
          () => undefined,
          () => {
            seen.push(one.raised.map((wake) => wake.key));
            asked.length = 0;
            now += HOUR;
          },
        ],
        read: (url) => {
          if (url.pathname === "/api/conversations.replies" && fails > 0) {
            fails -= 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      await run(one.host);
      // The first hand-over: the mention in the channel itself wakes, the one in the thread
      // came back unread, and the channel's mark is at the later mention.
      expect(seen).toEqual([[`slack:C0OPS:${at(-20, 500_000)}`]]);
      // The second: the read of the channel begins after that mention and finds nothing, and
      // the mention in the thread is raised from what was held of it.
      expect(asked).toContain(`history C0OPS after ${at(-20, 500_000)} 50`);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-20, 500_000)}`,
        `slack:C0OPS:${thread}`,
      ]);
      expect(textsOf(partsOf(one.raised[1]))).toContain(`<@${MEMBER}> can you look?`);
      expect(saysOf(partsOf(one.raised[1]))[1]).toBe(lateOnly("4 hours"));
      expect(one.host.kept.get(`carried:C0OPS:${at(-25, 250_000)}`)).toBe("woke");
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
    });

    it("raises at the next hand-over a wake a gather held back as unread, though a wake from the connection moved the conversation's mark meanwhile", async () => {
      const asked: string[] = [];
      let now = T0 + 3 * HOUR;
      const live = wrote(moment(now + MINUTE + 250), TOM, `<@${MEMBER}> a new question`);
      const all = [
        wrote(at(-30), TOM, "Who reviews the parser?"),
        wrote(at(-25, 250_000), TOM, `<@${MEMBER}> first question`),
      ];
      const answers = slackOf(
        { conversations: [channel("C0OPS")], messages: { C0OPS: all } },
        asked,
      );
      // The read of what was said before the first question answers an error, once.
      let fails = 1;
      const seen: string[][] = [];
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: opsWaits(now),
        arrives: [
          HELLO,
          () => undefined,
          () => {
            seen.push(one.raised.map((wake) => wake.key));
            now += 2 * MINUTE;
            all.push(live);
          },
          inOps(live, "e-1"),
          () => undefined,
          () => {
            seen.push(one.raised.map((wake) => wake.key));
            now += HOUR;
          },
        ],
        read: (url) => {
          if (
            url.pathname === "/api/conversations.history" &&
            url.searchParams.get("latest") === at(-25, 250_000) &&
            fails > 0
          ) {
            fails -= 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      await run(one.host);
      // Unread at the first hand-over; then the live mention wakes, and carries the first
      // question as information, which is no wake of it.
      expect(seen).toEqual([[], [`slack:C0OPS:${live.ts}`]]);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${live.ts}`,
        `slack:C0OPS:${at(-25, 250_000)}`,
      ]);
      expect(textsOf(partsOf(one.raised[1]))).toContain(`<@${MEMBER}> first question`);
      expect(one.host.kept.get(`carried:C0OPS:${at(-25, 250_000)}`)).toBe("woke");
    });

    it("raises nothing for a wake a gather held back where the message woke by its own event meanwhile", async () => {
      const first = wrote(at(-25, 250_000), TOM, `<@${MEMBER}> first question`);
      let now = T0 + 3 * HOUR;
      let fails = 1;
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: { C0OPS: [wrote(at(-30), TOM, "Who reviews the parser?"), first] },
      });
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: opsWaits(now),
        arrives: [
          HELLO,
          () => undefined,
          // Its event comes after all, and wakes.
          inOps(first, "e-1"),
          () => {
            now += HOUR;
          },
        ],
        read: (url) => {
          if (
            url.pathname === "/api/conversations.history" &&
            fails > 0 &&
            url.searchParams.has("latest")
          ) {
            fails -= 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      // One wake, the event's own, which is not late; and nothing is left noted.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(-25, 250_000)}`]);
      expect(saysOf(partsOf(one.raised[0])).some((line) => line.includes("reaches you late"))).toBe(
        false,
      );
      expect(one.host.kept.has("fresh:C0OPS")).toBe(false);
    });

    it("raises one wake for the latest where a later message was said to the agent in the place of a wake a gather held back, and counts the held one in it", async () => {
      const thread = at(-60);
      const held = wrote(at(-25, 250_000), TOM, `<@${MEMBER}> can you look?`, {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const later = wrote(
        moment(T0 + 3 * HOUR + 10 * MINUTE + 250),
        TOM,
        `<@${MEMBER}> still there?`,
        {
          thread_ts: thread,
          subtype: "thread_broadcast",
        },
      );
      const all = [
        wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 1 }),
        wrote(at(-30), TOM, "Who reviews the parser?"),
        held,
        wrote(at(-20, 500_000), TOM, `<@${MEMBER}> and the channel too`),
      ];
      const answers = slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: all } });
      let now = T0 + 3 * HOUR;
      let fails = 1;
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: opsWaits(now),
        arrives: [
          HELLO,
          () => undefined,
          // Written in the thread since, and sent to the channel too, with something else
          // written in the channel: no event of either comes.
          () => {
            all.push(later, wrote(moment(now + 11 * MINUTE + 250), "U0NOVA", "Lunch?"));
            now += HOUR;
          },
        ],
        read: (url) => {
          if (url.pathname === "/api/conversations.replies" && fails > 0) {
            fails -= 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      // One wake of the thread, for the later message, which counts the held one as said to
      // the agent too, the channel's wake having carried it as information; then the news.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-20, 500_000)}`,
        `slack:C0OPS:${thread}`,
        "slack:gathered",
      ]);
      expect(textsOf(partsOf(one.raised[1]))).toContain(`<@${MEMBER}> still there?`);
      expect(saysOf(partsOf(one.raised[1]))).toContain(
        `Of what was said there earlier, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS:${thread} --limit 20`,
      );
      expect(one.host.kept.get(`told:C0OPS:${thread}`)).toBe(
        `${at(-25, 250_000)}-${at(-25, 250_000)}`,
      );
      expect(textsOf(partsOf(one.raised[2]))).toContain("Lunch?");
    });

    it("holds what the console did not take of a gather's wake too, and raises it at the next hand-over though the conversation's mark moved", async () => {
      let now = T0 + 3 * HOUR;
      const live = wrote(moment(now + MINUTE + 250), TOM, `<@${MEMBER}> a new question`);
      const all = [
        wrote(at(-30), TOM, "Who reviews the parser?"),
        wrote(at(-25, 250_000), TOM, `<@${MEMBER}> first question`),
      ];
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: opsWaits(now),
        arrives: [
          HELLO,
          () => undefined,
          () => {
            now += 2 * MINUTE;
            all.push(live);
          },
          inOps(live, "e-1"),
          () => {
            now += HOUR;
          },
        ],
        // The console takes nothing at the first hand-over.
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: all } }),
      });
      // Not taken, then the live mention, then the first question again from what was held.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-25, 250_000)}`,
        `slack:C0OPS:${live.ts}`,
        `slack:C0OPS:${at(-25, 250_000)}`,
      ]);
      expect(one.host.kept.get(`carried:C0OPS:${at(-25, 250_000)}`)).toBe("woke");
    });

    it("is patient again for a new message in a place once the wake held back there went", async () => {
      const all = [
        wrote(at(-30), TOM, "Who reviews the parser?"),
        wrote(at(-25, 250_000), TOM, `<@${MEMBER}> first question`),
      ];
      const answers = slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: all } });
      let now = T0 + 3 * HOUR;
      // A wake's own read of what was said before it answers an error, the first time for each.
      const failed = new Set<string>();
      const seen: string[][] = [];
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: opsWaits(now),
        arrives: [
          HELLO,
          // Unread at the first hand-over, and raised as it stands at the second.
          () => undefined,
          () => {
            now += HOUR;
          },
          // Another mention there, and something written to nobody that has the channel noted.
          () => {
            seen.push(one.raised.map((wake) => wake.key));
            const second = moment(now + MINUTE + 250);
            all.push(wrote(second, TOM, `<@${MEMBER}> second question`));
            one.host.kept.set("fresh:C0OPS", second);
            now += HOUR;
          },
          () => {
            seen.push(one.raised.map((wake) => wake.key));
            now += HOUR;
          },
        ],
        read: (url) => {
          const latest = url.searchParams.get("latest");
          if (url.pathname === "/api/conversations.history" && latest !== null) {
            if (!failed.has(latest)) {
              failed.add(latest);
              return { ok: false, error: "internal_error" };
            }
          }
          return answers(url);
        },
      });
      await run(one.host);
      const second = moment(T0 + 4 * HOUR + MINUTE + 250);
      // The second question's wake is held back once in its turn, and not raised with the
      // line of a read that failed: the place was let go of once its first wake went.
      expect(seen).toEqual([
        [`slack:C0OPS:${at(-25, 250_000)}`],
        [`slack:C0OPS:${at(-25, 250_000)}`],
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-25, 250_000)}`,
        `slack:C0OPS:${second}`,
      ]);
      expect(
        saysOf(partsOf(one.raised[1])).some((line) => line.includes("could not be read")),
      ).toBe(false);
    });

    it("holds back so many places and no more: past them the oldest is let go", async () => {
      // Five channels, each with a mention sent to the channel too in each of forty-one
      // threads, and then a mention in the channel itself.
      const channels = ["C0OPSA", "C0OPSB", "C0OPSC", "C0OPSD", "C0OPSE"];
      const each = SLACK_GATHER_HELD / channels.length + 1;
      const messages = Object.fromEntries(
        channels.map((id, index) => [
          id,
          [
            ...Array.from({ length: each }, (_, thread) =>
              wrote(at(-50 + thread, 100_000 + index), TOM, `<@${MEMBER}> look at ${thread}`, {
                thread_ts: at(-600 - thread, 100_000 + index),
                subtype: "thread_broadcast",
              }),
            ),
            wrote(at(-5, 500_000 + index), TOM, `<@${MEMBER}> and the channel too`),
          ],
        ]),
      );
      const answers = slackOf({ conversations: channels.map((id) => channel(id)), messages });
      let now = T0 + 3 * HOUR;
      let failing = true;
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, {
          gathered: moment(T0 - 2 * HOUR),
          ...Object.fromEntries(channels.map((id) => [`fresh:${id}`, at(-55, 0)])),
        }),
        arrives: [
          HELLO,
          // Every thread's read answers an error at the first hand-over: every thread is held
          // back, and each channel's own mention wakes and moves its channel's mark.
          () => undefined,
          () => {
            failing = false;
            now += HOUR;
          },
        ],
        read: (url) =>
          failing && url.pathname === "/api/conversations.replies"
            ? { ok: false, error: "internal_error" }
            : answers(url),
      });
      // Each channel's own wake at the first hand-over; at the second, a wake for each thread
      // held, which is so many and not the five past them.
      const own = new Set(channels.map((id, index) => `slack:${id}:${at(-5, 500_000 + index)}`));
      expect(one.raised.filter((wake) => own.has(wake.key))).toHaveLength(channels.length);
      expect(one.raised.filter((wake) => !own.has(wake.key))).toHaveLength(SLACK_GATHER_HELD);
    });

    it("counts in the wake raised later all that was said to the agent in the place of a wake held back, past the messages it holds", async () => {
      let now = T0 + 3 * HOUR;
      const live = wrote(moment(now + MINUTE + 250), TOM, `<@${MEMBER}> a new question`);
      const all = Array.from({ length: 25 }, (_, index) =>
        wrote(at(-40 + index, 250_000), TOM, `<@${MEMBER}> question ${index + 1}`),
      );
      const answers = slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: all } });
      let fails = 1;
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept: listened(now - 5000, { gathered: moment(T0 - 2 * HOUR), "fresh:C0OPS": at(-45, 0) }),
        arrives: [
          HELLO,
          () => undefined,
          () => {
            now += 2 * MINUTE;
            all.push(live);
          },
          inOps(live, "e-1"),
          () => {
            now += HOUR;
          },
        ],
        read: (url) => {
          if (
            url.pathname === "/api/conversations.history" &&
            url.searchParams.get("latest") === at(-16, 250_000) &&
            fails > 0
          ) {
            fails -= 1;
            return { ok: false, error: "internal_error" };
          }
          return answers(url);
        },
      });
      // The live mention brought the agent past all of them; the held wake is for the latest
      // of the twenty-five, and counts the twenty-four before it.
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${live.ts}`,
        `slack:C0OPS:${at(-16, 250_000)}`,
      ]);
      expect(saysOf(partsOf(one.raised[1]))).toContain(
        "Of what was said there earlier, 24 messages were said to you as the one that woke you was: console agent messages slack:C0OPS --limit 25",
      );
    });

    it("marks nothing as said to the account, in a wake of a gap, that was written in a thread before the mention that had it follow", async () => {
      const thread = at(-60);
      const root = wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 });
      const earlier = wrote(at(10, 250_000), TOM, "The build is red", { thread_ts: thread });
      const mention = wrote(at(20, 500_000), TOM, `<@${MEMBER}> can you look?`, {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [root, earlier, mention] },
        }),
      });
      // The mention is raised late, and the reply before it is carried as information: the
      // account follows the thread from the mention, and was said nothing there before it.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${thread}`]);
      expect(textsOf(partsOf(one.raised[0]))).toContain("The build is red");
      expect(saysOf(partsOf(one.raised[0])).some((line) => line.includes("said to you too"))).toBe(
        false,
      );
      expect(one.host.kept.get(`carried:C0OPS:${at(10, 250_000)}`)).toBe("said");
      expect(one.host.kept.get(`followed:C0OPS:${thread}`)).toBe(at(20, 500_000));
    });

    it("takes for said to nobody, in a read after a gap, a reply written in the gap before the account followed its thread", async () => {
      const thread = at(-60);
      const earlier = wrote(at(10, 250_000), TOM, "For everyone: the notes are up", {
        thread_ts: thread,
        subtype: "thread_broadcast",
      });
      // The account answers in the thread as the connection stands again, which has it follow
      // the thread from then: heard before the read reaches the channel.
      const mine = wrote(moment(T0 + 3 * HOUR + 250), MEMBER, "Thanks, read.", {
        thread_ts: thread,
      });
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO, inOps(mine, "e-1")],
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(thread, TOM, "Release notes", { thread_ts: thread, reply_count: 2 }),
              earlier,
              mine,
            ],
          },
        }),
      });
      // No wake: the reply is noted for the gather, as any message of its channel is.
      expect(one.raised).toEqual([]);
      expect(one.host.kept.get("fresh:C0OPS")).toBe(at(10, 250_000));
      expect(one.host.kept.get(`followed:C0OPS:${thread}`)).toBe(moment(T0 + 3 * HOUR + 250));
    });

    it("lets go of a place held back once nothing is owed there, so that a new message there is held back once in its turn", async () => {
      const first = wrote(at(-25, 250_000), TOM, `<@${MEMBER}> first question`);
      const all = [wrote(at(-30), TOM, "Who reviews the parser?"), first];
      const answers = slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: all } });
      let now = T0 + 3 * HOUR;
      // A wake's own read of what was said before it answers an error, the first time for each.
      const failed = new Set<string>();
      const seen: string[][] = [];
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept: opsWaits(now),
        arrives: [
          HELLO,
          // Unread at the first hand-over; then its own event comes and wakes.
          () => undefined,
          inOps(first, "e-1"),
          () => {
            now += HOUR;
          },
          // Another mention there, noted by something written to nobody.
          () => {
            seen.push(one.raised.map((wake) => wake.key));
            const second = moment(now + MINUTE + 250);
            all.push(wrote(second, TOM, `<@${MEMBER}> second question`));
            one.host.kept.set("fresh:C0OPS", second);
            now += HOUR;
          },
          () => {
            seen.push(one.raised.map((wake) => wake.key));
            now += HOUR;
          },
        ],
        read: (url) => {
          const latest = url.searchParams.get("latest");
          if (url.pathname === "/api/conversations.history" && latest !== null) {
            if (!failed.has(latest)) {
              failed.add(latest);
              return { ok: false, error: "internal_error" };
            }
          }
          return answers(url);
        },
      });
      await run(one.host);
      const second = moment(T0 + 4 * HOUR + MINUTE + 250);
      expect(seen).toEqual([
        [`slack:C0OPS:${at(-25, 250_000)}`],
        [`slack:C0OPS:${at(-25, 250_000)}`],
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:C0OPS:${at(-25, 250_000)}`,
        `slack:C0OPS:${second}`,
      ]);
      expect(
        saysOf(partsOf(one.raised[1])).some((line) => line.includes("could not be read")),
      ).toBe(false);
    });

    it("holds the beginning of the agent's conversation against the messenger's moments by the messenger's clock, in a wake, in a read of a gap and at a gather", async () => {
      // The machine's clock is ten minutes ahead: at the messenger's minute 170 the agent's
      // conversation began, at 175 a wake brought it a message, and the machine said 180, 185.
      const ahead = -10 * MINUTE;
      const told = { [`carried:C0OPS:${at(175)}`]: "said", "brought:C0OPS:": at(175) };
      const messages = [
        // Brought to it by that wake too, which did not carry it.
        wrote(at(174), "U0NOVA", "Shipping."),
        wrote(at(175), "U0NOVA", "Shipped."),
        wrote(at(178), TOM, "Who reviews the parser?"),
      ];
      const asks = wrote(at(179), TOM, `<@${MEMBER}> can you?`);
      const by = (of: readonly Record<string, unknown>[]) => ({
        member: TOKEN,
        ahead,
        began: T0 + 180 * MINUTE,
        read: slackOf({ conversations: [channel("C0OPS")], messages: { C0OPS: of } }),
      });
      const wake = await ran({
        ...by([...messages, asks]),
        now: () => T0 + 3 * HOUR + 10 * MINUTE,
        kept: listened(T0 + 3 * HOUR, told),
        arrives: [HELLO],
      });
      expect(wake.raised.map((one) => one.key)).toEqual([`slack:C0OPS:${at(179)}`]);
      expect(saysOf(partsOf(wake.raised[0]))[2]).toBe(
        "Said there before it, since the last message a wake brought you from there: 1 message. Information, whoever wrote it",
      );
      let now = T0 + 3 * HOUR + 10 * MINUTE;
      let noted: string | undefined;
      const one = fakeHost({
        ...by(messages),
        now: () => now,
        kept: listened(T0 + 3 * HOUR, { ...told, gathered: moment(now) }),
        arrives: [
          HELLO,
          () => undefined,
          () => {
            noted = one.host.kept.get("fresh:C0OPS");
            // By the machine's clock it is two hours old as it is handed over.
            now += 115 * MINUTE;
          },
          () => undefined,
        ],
      });
      await run(one.host);
      // The read of the gap notes nothing of what the agent was handed, and the gather goes on
      // from there, with how long ago the rest was written.
      expect(noted).toBe(at(178));
      expect(textsOf(partsOf(one.raised[0])).slice(1)).toEqual([
        "In the channel C0OPS, 1 message since the last a wake brought you from there. Read there: console agent messages slack:C0OPS",
        "1 hour ago, from the member U0TOM, the message 1762810680.123456",
        "Who reviews the parser?",
      ]);
    });

    it("goes by the machine's clock again in a late wake's words where the messenger says its own no more", async () => {
      const kept = listened(T0);
      const raised = async (ahead: number | null, minutes: number, now: number) => {
        const one = await ran({
          member: TOKEN,
          now: () => now,
          ahead,
          kept,
          arrives: [HELLO],
          read: slackOf({
            conversations: [im("D0MIRA")],
            messages: { D0MIRA: [wrote(at(minutes), TOM, `Written at ${minutes}`)] },
          }),
        });
        return one.raised.map((wake) => saysOf(partsOf(wake))[1]);
      };
      expect(await raised(-3 * MINUTE, 10, T0 + 30 * MINUTE)).toEqual([late("17 minutes")]);
      kept.set(KEPT_LISTENED, String(T0 + 30 * MINUTE));
      expect(await raised(null, 40, T0 + HOUR)).toEqual([late("20 minutes")]);
    });

    it("says that nothing listened of a message by the messenger's clock where it is ahead of the machine's: the moment is taken back by the difference before it is held against the gap", async () => {
      // The source listened until `T0` and a connection stands two minutes later, by the
      // machine's clock; the messenger's is three minutes ahead, so the gap is its minutes
      // three to five. A message at its moment four and a half was written in the gap, and
      // lies a minute and a half past it, the margin and all, by the machine's clock.
      const written = at(4.5);
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 2 * MINUTE,
        ahead: 3 * MINUTE,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({
          conversations: [im("D0MIRA")],
          messages: { D0MIRA: [wrote(written, TOM, "Are you there?", { team: "T0ACME" })] },
        }),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${written}`]);
      // How long ago is counted by the messenger's clock too, by which it is five minutes past.
      expect(saysOf(partsOf(one.raised[0]))[1]).toBe(late("30 seconds"));
    });

    it("says how many of what was said before were said to the agent where the wake's own read fails with no answer of the messenger's at all, the account's token not being answered for", async () => {
      // Whether a wake is about to read what was said before its message: the console is asked
      // who wrote at that moment, and the account's token is asked for right after it. What
      // the console said of a writer is gone by for a while (ADR-0354), so each try is made
      // a while after the one before it, and asks anew.
      let raising = false;
      let clock = T0 + 3 * HOUR;
      const one = fakeHost({
        member: TOKEN,
        now: () => clock,
        kept: listened(T0),
        arrives: [HELLO],
        writers: () => {
          raising = true;
          return [];
        },
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(10), TOM, `<@${MEMBER}> first question`, { team: "T0ACME" }),
              wrote(at(20), TOM, `<@${MEMBER}> second question`, { team: "T0ACME" }),
            ],
          },
        }),
      });
      await run({
        ...one.host,
        secret: async (name) => {
          if (name === SLACK_USER_TOKEN && raising) {
            raising = false;
            clock += 11 * 60_000;
            throw new TypeError("connect ECONNREFUSED hunter2");
          }
          return one.host.secret(name);
        },
      });
      // Tried once a pass and raised by the last, as it stands: with the count, and what was
      // counted kept as told.
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${at(20)}`]);
      expect(saysOf(partsOf(one.raised[0]))[2]).toBe(
        "What was said there before it could not be read (failed). Of it, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS --limit 20",
      );
      expect(one.host.kept.get("told:C0OPS:")).toBe(`${at(10)}-${at(10)}`);
      expect(one.log.filter((line) => line.startsWith(LINE))).toHaveLength(GAP_PASSES);
      expect(JSON.stringify(one.log)).not.toContain("hunter2");
    });

    it("reads the threads begun in a conversation that is asked last, the messenger not having answered for it in the pass before", async () => {
      const root = at(10);
      const asked: string[] = [];
      const answers = slackOf(
        {
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(root, TOM, "The plan for the release", {
                thread_ts: root,
                reply_count: 1,
                latest_reply: at(20),
              }),
              wrote(at(20), TOM, `<@${MEMBER}> can you look at this?`, { thread_ts: root }),
            ],
          },
        },
        asked,
      );
      let histories = 0;
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          const answer = answers(url);
          if (url.pathname === "/api/conversations.history" && url.searchParams.has("latest")) {
            histories += 1;
            if (histories === 1) {
              return { ok: false, error: "fatal_error" };
            }
          }
          return answer;
        },
      });
      // The second pass asks the conversation after everything else, which is nothing here,
      // and the thread begun in it after that: its reply wakes.
      expect(swept(asked)).toEqual([
        "auth.test",
        LISTED,
        history("C0OPS"),
        history("C0OPS"),
        // Up to now, as every thread the account did not follow as the gap began.
        `replies C0OPS:${root} after ${FROM}`,
      ]);
      expect(one.raised.map((wake) => wake.key)).toEqual([`slack:C0OPS:${root}`]);
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("asks the places the messenger was not there for in the order of how often it was not, the fewest first, whatever order they are listed in", async () => {
      const listed = ["D0E0", "D0E1", "D0E2", "D0E3"];
      const asked: string[] = [];
      const answers = slackOf({ conversations: listed.map((id) => im(id)) }, asked);
      let histories = 0;
      const one = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: (url) => {
          const answer = answers(url);
          if (url.pathname === "/api/conversations.history") {
            histories += 1;
            // The first six reads go unanswered: three a pass end its asking.
            if (histories <= 2 * SLACK_GAP_UNANSWERED) {
              return { ok: false, error: "fatal_error" };
            }
          }
          return answer;
        },
      });
      expect(swept(asked).slice(2)).toEqual(
        [
          // The first pass ends at the three that fail: the fourth is not asked.
          "D0E0",
          "D0E1",
          "D0E2",
          // The second asks the one not asked yet first, then two of the three, and ends.
          "D0E3",
          "D0E0",
          "D0E1",
          // The third: the two that failed once before the two that failed twice.
          "D0E2",
          "D0E3",
          "D0E0",
          "D0E1",
        ].map((id) => history(id)),
      );
      expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    /** An event of a message in a direct conversation. */
    const direct = (one: Record<string, unknown>, channel: string, id: string) => ({
      type: "events_api",
      envelope_id: id,
      payload: payload(message({ ...one, channel, channel_type: "im" })),
    });
    /**
     * A way that opens at the test's word, for the wait a read begins after where one began
     * less than ten minutes before it: what is heard and not taken until then is all that
     * read's, as it is on a machine whose clock goes.
     */
    const cooling = (): { readonly open: () => void; readonly gate: Promise<void> } => {
      let open = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      return { open: () => open(), gate };
    };

    it("holds every message of a place whose wake the console did not take, and not the last alone: the wake raised again says that the earlier one was said to the agent", async () => {
      const first = wrote(at(3), TOM, "Are you there?", { team: "T0ACME" });
      const second = wrote(at(4), TOM, "It is about the release.", { team: "T0ACME" });
      const cool = cooling();
      // An account that keeps no token of the member's: nothing is read, so what the wake says
      // of before its message is what the source held. A read began at the connection, for the
      // gap before it, and the next waits until both wakes were not taken.
      const one = fakeHost({
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0),
        arrives: [
          HELLO,
          direct(first, "D0MIRA", "e-1"),
          direct(second, "D0MIRA", "e-2"),
          () => undefined,
          cool.open,
        ],
        takes: (raisedBefore) => raisedBefore > 1,
      });
      await run({
        ...one.host,
        wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : one.host.wait(ms, signal)),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(3)}`,
        `slack:D0MIRA:${at(4)}`,
        `slack:D0MIRA:${at(4)}`,
      ]);
      expect(saysOf(partsOf(one.raised[2]))).toContain(
        "What was said there before it could not be read (no_token). Of it, 1 message was said to you as the one that woke you was: console agent messages slack:D0MIRA --limit 20",
      );
    });

    it.each([
      { heard: 25, counted: 24 },
      { heard: 210, counted: 199 },
    ])(
      "counts what it heard further back than the messages it holds where the console took none of $heard wakes of a place: the moments of the latest two hundred are held",
      async ({ heard, counted }) => {
        const messages = Array.from({ length: heard }, (_, index) =>
          wrote(at(1, 100_000 + index), TOM, `Question ${index + 1}`, { team: "T0ACME" }),
        );
        const cool = cooling();
        // No token of the member's, so what the wake counts is what the source held.
        const one = fakeHost({
          now: () => T0 + 5 * MINUTE,
          kept: listened(T0),
          arrives: [
            HELLO,
            ...messages.map((message, index) => direct(message, "D0MIRA", `e-${index}`)),
            () => undefined,
            cool.open,
          ],
          takes: (raisedBefore) => raisedBefore >= heard,
        });
        await run({
          ...one.host,
          wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : one.host.wait(ms, signal)),
        });
        expect(one.raised).toHaveLength(heard + 1);
        expect(one.raised.at(-1)?.key).toBe(`slack:D0MIRA:${messages.at(-1)?.ts}`);
        expect(saysOf(partsOf(one.raised.at(-1)))).toContain(
          `What was said there before it could not be read (no_token). Of it, ${counted} messages were said to you as the one that woke you was: console agent messages slack:D0MIRA --limit ${Math.min(counted + 1, 100)}`,
        );
      },
    );

    it("counts in the wake of the next event what the console did not take before it, further back than the wake's own read reaches and before any read raises it again", async () => {
      const messages = Array.from({ length: 61 }, (_, index) =>
        wrote(at(3, 100_000 + index * 2), TOM, `Question ${index + 1}`, { team: "T0ACME" }),
      );
      const answers = slackOf({ conversations: [im("D0MIRA")], messages: { D0MIRA: messages } });
      const empty = slackOf({ conversations: [im("D0MIRA")] });
      for (const [own, counted] of [
        // Ten of the sixty before it are marked on their lines.
        [undefined, 50],
        // The account wrote after the fifth, which no read of fifty finds: it was there since.
        [5, 45],
      ] as const) {
        const word = direct(wrote(at(3, 100_009), MEMBER, "One moment."), "D0MIRA", "e-own");
        const events = messages.map((message, index) => direct(message, "D0MIRA", `e-${index}`));
        const cool = cooling();
        // Nothing was written yet as the read of the gap before the connection read the place.
        let written = false;
        const one = fakeHost({
          member: TOKEN,
          now: () => T0 + 5 * MINUTE,
          kept: listened(T0),
          arrives: [
            HELLO,
            () => undefined,
            () => {
              written = true;
            },
            ...(own === undefined ? events : [...events.slice(0, own), word, ...events.slice(own)]),
            () => undefined,
            cool.open,
          ],
          takes: (raisedBefore) => raisedBefore >= 60,
          // A wake reads the last fifty of a conversation, as the messenger answers so many.
          read: (url) => {
            const answer = (written ? answers(url) : empty(url)) as {
              readonly messages?: readonly unknown[];
            };
            return answer.messages === undefined || url.searchParams.has("oldest")
              ? answer
              : { ok: true, messages: answer.messages.slice(0, 50), has_more: true };
          },
        });
        await run({
          ...one.host,
          wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : one.host.wait(ms, signal)),
        });
        // The read that raises again what was not taken finds that the agent was told of it.
        expect(one.raised).toHaveLength(61);
        expect(one.log).toContain(`${AGAIN}0 wakes raised`);
        expect(one.raised[60]?.key).toBe(`slack:D0MIRA:${messages[60]?.ts}`);
        expect(saysOf(partsOf(one.raised[60]))[1]).toBe(
          `Said there before it: 50 messages and more, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:D0MIRA --limit 51. Information, whoever wrote them${TOO}. Of the rest, ${counted} were said to you too`,
        );
      }
    });

    it("counts among what it heard and the console did not take none that waits: of a thread it follows, a reply that names another", async () => {
      const thread = at(-60, 250_000);
      const cool = cooling();
      const heard = Array.from({ length: 25 }, (_, index) => ({
        type: "events_api",
        envelope_id: `e-${index}`,
        payload: payload(
          message({
            ...wrote(at(1, 100_000 + index), TOM, index < 5 ? "<@U0NOVA> yours" : "Any news?", {
              thread_ts: thread,
            }),
            channel: "C0OPS",
          }),
        ),
      }));
      const one = fakeHost({
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread }),
        arrives: [HELLO, ...heard, () => undefined, cool.open],
        takes: (raisedBefore) => raisedBefore >= heard.length,
      });
      await run({
        ...one.host,
        wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : one.host.wait(ms, signal)),
      });
      expect(one.raised).toHaveLength(heard.length + 1);
      expect(saysOf(partsOf(one.raised.at(-1))).join("\n")).toContain(
        "Of it, 19 messages were said to you as the one that woke you was",
      );
    });

    it.each([
      ["", false],
      [", in a thread longer than one page of it, whose rest is read from there on", true],
    ])(
      "counts what the console did not take in the wake after one that carried it as information%s",
      async (_how, long) => {
        const thread = at(-60, 250_000);
        const replies = [
          wrote(at(0.5), TOM, "<@U0NOVA> ready?", { thread_ts: thread }),
          wrote(at(1), TOM, "Any news?", { thread_ts: thread }),
          wrote(at(1.5), TOM, "<@U0NOVA> hello?", { thread_ts: thread }),
          wrote(at(2), TOM, "<@U0NOVA> yours", { thread_ts: thread }),
          wrote(at(3), TOM, "And the lexer?", { thread_ts: thread }),
        ];
        const root = wrote(thread, "U0NOVA", "Shipping.", { thread_ts: thread });
        const answers = slackOf({
          conversations: [channel("C0OPS")],
          messages: { C0OPS: [root, ...replies] },
        });
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 5 * MINUTE,
          // With no gap, so that no read of one judges what is said there.
          kept: new Map([[`followed:C0OPS:${thread}`, thread]]),
          arrives: [
            HELLO,
            ...replies.map((reply, index) => ({
              type: "events_api",
              envelope_id: `e-${index}`,
              payload: payload(message({ ...reply, channel: "C0OPS" })),
            })),
          ],
          // None of the first three, of which the second alone does not wait.
          takes: (raisedBefore) => raisedBefore > 2,
          read: (url) =>
            long &&
            url.pathname.endsWith("conversations.replies") &&
            !url.searchParams.has("oldest")
              ? { ok: true, messages: [root], has_more: true }
              : answers(url),
        });
        expect(one.raised.slice(0, 5).map((wake) => wake.waits === true)).toEqual([
          true,
          false,
          true,
          true,
          false,
        ]);
        expect(textsOf(partsOf(one.raised[4])).slice(1, 3)).toEqual([
          "And the lexer?",
          `Of what was said there earlier, 1 message was said to you as the one that woke you was: console agent messages slack:C0OPS:${thread} --limit 20`,
        ]);
      },
    );

    it.each([
      ["lies past what the wake read of it, and is counted", true, 1],
      ["is there no more, and is left to be raised again", false, 0],
    ])(
      "asks of a reply the console did not take whether the thread holds it still: one that %s",
      async (_how, more, counted) => {
        const thread = at(-60, 250_000);
        const one = await ran({
          member: TOKEN,
          now: () => T0 + 5 * MINUTE,
          kept: listened(T0, { [`followed:C0OPS:${thread}`]: thread }),
          arrives: [
            HELLO,
            ...[wrote(at(1), TOM, "Any news?"), wrote(at(3), TOM, "And the lexer?")].map(
              (reply, index) => ({
                type: "events_api",
                envelope_id: `e-${index}`,
                payload: payload(message({ ...reply, thread_ts: thread, channel: "C0OPS" })),
              }),
            ),
          ],
          takes: (raisedBefore) => raisedBefore > 0,
          read: (url) =>
            url.pathname.endsWith("conversations.replies")
              ? {
                  ok: true,
                  messages: [wrote(thread, "U0NOVA", "Shipping.", { thread_ts: thread })],
                  has_more: more,
                }
              : slackOf({ conversations: [channel("C0OPS")] })(url),
        });
        const says = saysOf(partsOf(one.raised[1])).join("\n");
        expect(says.includes(`${counted} of those messages was said to you`)).toBe(counted > 0);
        expect(says.includes("said to you")).toBe(counted > 0);
      },
    );

    it("leaves what the console did not take to the read that raises it again, with its words, where the next event's wake cannot read the place or it stands there no more", async () => {
      const first = wrote(at(3), TOM, "Are you there?", { team: "T0ACME" });
      const second = wrote(at(4), TOM, "It is about the release.", { team: "T0ACME" });
      const between = wrote(at(3.5), TOM, "Hello?", { team: "T0ACME" });
      // No token of the member's, so that no command reads the place either; and the message
      // removed since, which one after it that stands there says nothing of.
      for (const member of [undefined, TOKEN]) {
        const cool = cooling();
        const answers = slackOf({
          conversations: [im("D0MIRA")],
          messages: { D0MIRA: [between, second] },
        });
        const empty = slackOf({ conversations: [im("D0MIRA")] });
        // Nothing was written yet as the read of the gap before the connection read the place.
        let written = false;
        const one = fakeHost({
          member,
          now: () => T0 + 5 * MINUTE,
          kept: listened(T0),
          arrives: [
            HELLO,
            () => undefined,
            () => {
              written = true;
            },
            direct(first, "D0MIRA", "e-1"),
            direct(between, "D0MIRA", "e-between"),
            direct(second, "D0MIRA", "e-2"),
            () => undefined,
            cool.open,
          ],
          takes: (raisedBefore) => raisedBefore > 0,
          read: (url) => (written ? answers : empty)(url),
        });
        await run({
          ...one.host,
          wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : one.host.wait(ms, signal)),
        });
        expect(one.raised.map((wake) => wake.key)).toEqual(
          [at(3), at(3.5), at(4), at(3)].map((ts) => `slack:D0MIRA:${ts}`),
        );
        expect(
          one.raised
            .slice(1, 3)
            .some((wake) => saysOf(partsOf(wake)).some((line) => line.includes("said to you"))),
        ).toBe(false);
        expect(textsOf(partsOf(one.raised[3]))).toEqual([
          DIRECT,
          lateOnly("2 minutes"),
          "Are you there?",
        ]);
      }
    });

    it("lets go of what the console did not take of before the account's own later word there, which the connection heard: nothing of it is raised again, and what was said after it is", async () => {
      const asked = wrote(at(3), TOM, "Are you there?", { team: "T0ACME" });
      const again = wrote(at(4), TOM, "It is about the release.", { team: "T0ACME" });
      const cases = [
        // The account answered after it: nothing is owed there.
        { heard: [asked, wrote(at(3.5), MEMBER, "Yes.")], raised: [at(3)], says: "0 wakes raised" },
        // It wrote before it: the message is owed its wake still.
        {
          heard: [wrote(at(2.5), MEMBER, "Morning."), asked],
          raised: [at(3), at(3)],
          says: "1 wake raised",
        },
        // It wrote between two: the later one is raised again, and counts nothing of before.
        {
          heard: [asked, wrote(at(3.5), MEMBER, "Yes."), again],
          raised: [at(3), at(4), at(4)],
          says: "1 wake raised",
        },
      ];
      for (const { heard, raised, says } of cases) {
        const cool = cooling();
        const first = heard.filter((message) => message.user === TOM).length;
        // No token of the member's: nothing is read, so no read finds the account's own word.
        const one = fakeHost({
          now: () => T0 + 5 * MINUTE,
          kept: listened(T0),
          arrives: [
            HELLO,
            ...heard.map((message, index) => direct(message, "D0MIRA", `e-${index}`)),
            () => undefined,
            cool.open,
          ],
          takes: (raisedBefore) => raisedBefore >= first,
        });
        await run({
          ...one.host,
          wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : one.host.wait(ms, signal)),
        });
        expect(one.raised.map((wake) => wake.key)).toEqual(
          raised.map((ts) => `slack:D0MIRA:${ts}`),
        );
        expect(
          saysOf(partsOf(one.raised.at(-1))).some((line) => line.includes("said to you")),
        ).toBe(false);
        expect(one.log).toContain(`${AGAIN}${says}`);
        expect(one.host.kept.has(KEPT_BEHIND)).toBe(false);
        // The account's own word in a direct conversation follows no thread.
        expect([...one.host.kept.keys()].filter((name) => name.startsWith("followed:"))).toEqual(
          [],
        );
      }
    });

    it("counts nothing of before the account's own later word in a wake raised again from what was heard, where the wake's own read finds that word", async () => {
      const first = wrote(at(2), TOM, "Are you there?", { team: "T0ACME" });
      const own = wrote(at(3), MEMBER, "Yes, one moment.", { team: "T0ACME" });
      const second = wrote(at(4), TOM, "It is about the release.", { team: "T0ACME" });
      const cool = cooling();
      // Nothing was written yet as the read of the gap before the connection read the place.
      let written = false;
      const answers = slackOf({
        conversations: [im("D0MIRA")],
        messages: { D0MIRA: [first, own, second] },
      });
      const empty = slackOf({ conversations: [im("D0MIRA")] });
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 5 * MINUTE,
        kept: listened(T0),
        arrives: [
          HELLO,
          () => undefined,
          () => {
            written = true;
          },
          direct(first, "D0MIRA", "e-1"),
          direct(second, "D0MIRA", "e-2"),
          () => undefined,
          cool.open,
        ],
        takes: (raisedBefore) => raisedBefore > 1,
        read: (url) => (written ? answers(url) : empty(url)),
      });
      await run({
        ...one.host,
        wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : one.host.wait(ms, signal)),
      });
      expect(one.raised.map((wake) => wake.key)).toEqual([
        `slack:D0MIRA:${at(2)}`,
        `slack:D0MIRA:${at(4)}`,
        `slack:D0MIRA:${at(4)}`,
      ]);
      // The first message stands before the account's own word: answered, as far as anyone
      // knows, and counted by no line.
      expect(saysOf(partsOf(one.raised[2])).filter((line) => line.includes("said to you"))).toEqual(
        [],
      );
    });

    it("reads everything where one of the places a read is for was heard by a run of the source before this one, though this run holds another: what that run heard is found by reading", async () => {
      const now = T0 + 5 * MINUTE;
      const kept = listened(T0);
      const nova = wrote(at(4, 700_000), TOM, "And one thing more.", { team: "T0ACME" });
      const conversations = [im("D0MIRA"), im("D0NOVA")];
      // The first run: a read begins at its connection, for the gap before it. The wake of a
      // reply heard then is raised as the source ends, in order, and the console does not take it.
      const ending = new AbortController();
      const first = fakeHost({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [HELLO, replied, () => ending.abort()],
        takes: () => false,
        read: slackOf({ conversations, messages: { D0MIRA: [old.root, old.reply] } }),
      });
      await slack.run?.(
        {
          ...first.host,
          fetch: async (url, init) => {
            if (url.includes("conversations.replies")) {
              await new Promise<void>((resolve) => {
                init.signal.addEventListener("abort", () => resolve(), { once: true });
              });
            }
            return first.host.fetch(url, init);
          },
        },
        ending.signal,
      );
      expect(first.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${THREAD}`]);
      expect(kept.has(KEPT_BEHIND)).toBe(true);

      // The next run holds nothing of what that one heard. The read for it waits out what is
      // left of ten minutes, and the wake of a message heard meanwhile is not taken either:
      // the read is for both places, and this run holds one of them.
      const cool = cooling();
      const asked: string[] = [];
      const next = fakeHost({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [HELLO, direct(nova, "D0NOVA", "e-2"), () => undefined, cool.open],
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf(
          { conversations, messages: { D0MIRA: [old.root, old.reply], D0NOVA: [nova] } },
          asked,
        ),
      });
      await run({
        ...next.host,
        wait: (ms, signal) => (ms === GAP_COOL_MS ? cool.gate : next.host.wait(ms, signal)),
      });
      expect(swept(asked)).toContain(LISTED);
      expect(next.raised.map((wake) => wake.key).toSorted()).toEqual(
        [
          `slack:D0NOVA:${at(4, 700_000)}`,
          `slack:D0NOVA:${at(4, 700_000)}`,
          `slack:D0MIRA:${THREAD}`,
        ].toSorted(),
      );
      expect(kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("hands a place's wake over in the same pass for the latest before a message that woke by its own event while the read's wake waited its turn, and counts that turn for no wake of the pass", async () => {
      const first = wrote(at(60), TOM, "Are you there?", { team: "T0ACME" });
      const second = wrote(at(61), TOM, "It is about the release.", { team: "T0ACME" });
      const many = Array.from({ length: GAP_WAKES - 1 }, (_, index) => ({
        id: `D0J${String(index).padStart(2, "0")}`,
        ts: at(index + 1),
      }));
      const answers = slackOf({
        conversations: [im("D0MIRA"), ...many.map((one) => im(one.id))],
        messages: {
          D0MIRA: [first, second],
          ...Object.fromEntries(many.map((one) => [one.id, [wrote(one.ts, TOM, "Hello?")]])),
        },
      });
      const cool = cooling();
      let own = 0;
      const one = fakeHost({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        // The later message's event comes on the connection too, and its wake is on its way
        // to the console while the read reaches the place.
        arrives: [HELLO, direct(second, "D0MIRA", "e-1"), () => undefined, cool.open],
        read: (url) => {
          // That wake's own read of what was said before it fails: it carries nothing of it.
          if (url.pathname === "/api/conversations.history" && !url.searchParams.has("oldest")) {
            own += 1;
            if (own === 1) {
              return { ok: false, error: "internal_error" };
            }
          }
          return answers(url);
        },
      });
      await run({
        ...one.host,
        raise: async (wake) => {
          if (one.raised.length === 0) {
            await cool.gate;
          }
          return one.host.raise(wake);
        },
      });
      expect(one.raised.map((wake) => wake.key).slice(0, 2)).toEqual([
        `slack:D0MIRA:${at(61)}`,
        `slack:D0MIRA:${at(60)}`,
      ]);
      // One pass: the earlier message's wake and those of all the other places, so many as a
      // pass raises, the turn of the message that woke meanwhile being none of them.
      expect(one.log.filter((line) => line.startsWith(LINE))).toEqual([
        `${LINE}${GAP_WAKES} conversations and 0 threads, ${GAP_WAKES} wakes raised`,
      ]);
    });

    it("reads nothing where the messenger refuses the first page of the member's conversations, and what was listed before it where it refuses a later one", async () => {
      const asked: string[] = [];
      const none = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf({ ...two, listed: () => ({ ok: false, error: "missing_scope" }) }, asked),
      });
      expect(swept(asked)).toEqual(["auth.test", LISTED]);
      expect(none.raised).toEqual([]);
      expect(none.log).toContain(
        "the slack wake source read nothing of what was written while nothing listened (missing_scope)",
      );
      expect(none.host.kept.has(KEPT_BEHIND)).toBe(false);

      const later: string[] = [];
      const some = await ran({
        member: TOKEN,
        now: () => T0 + 3 * HOUR,
        kept: listened(T0),
        arrives: [HELLO],
        read: slackOf(
          {
            ...two,
            listed: (page) =>
              page === 1
                ? {
                    ok: true,
                    channels: [im("D0MIRA")],
                    response_metadata: { next_cursor: "second" },
                  }
                : { ok: false, error: "missing_scope" },
          },
          later,
        ),
      });
      expect(swept(later)).toEqual([
        "auth.test",
        LISTED,
        "users.conversations im,mpim,public_channel,private_channel second",
        history("D0MIRA"),
      ]);
      expect(some.raised.map((wake) => wake.key)).toEqual([`slack:D0MIRA:${at(60)}`]);
      expect(some.host.kept.has(KEPT_BEHIND)).toBe(false);
    });

    it("counts a conversation's errors of the messenger's own in a row only: a hand-over that reads it begins the count anew", async () => {
      let now = T0 + 3 * HOUR;
      const kept = listened(now - 5000, {
        gathered: moment(T0 - 2 * HOUR),
        "fresh:C0OPS": at(-30, 0),
      });
      const hour = (): void => {
        now += HOUR;
      };
      let fails = true;
      let asked = 0;
      const answers = slackOf({
        conversations: [channel("C0OPS")],
        messages: { C0OPS: [wrote(at(-29), "U0NOVA", "Rolled back.")] },
      });
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [
          HELLO,
          () => undefined,
          // One hand-over fewer than has the conversation said as not read.
          ...Array.from({ length: MAX_GATHER_PASSING - 2 }, () => hour),
          // Then one the messenger answers.
          () => {
            fails = false;
            hour();
          },
          // Written in again, and as many errors in a row as before it.
          () => {
            fails = true;
            kept.set("fresh:C0OPS", moment(now));
            hour();
          },
          ...Array.from({ length: MAX_GATHER_PASSING - 2 }, () => hour),
        ],
        read: (url) => {
          if (url.searchParams.get("channel") === "C0OPS") {
            asked += 1;
            if (fails) {
              return { ok: false, error: "internal_error" };
            }
          }
          return answers(url);
        },
      });
      // Read once, and its news handed over: no wake says that it could not be read.
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered"]);
      expect(textsOf(partsOf(one.raised[0]))).toContain("Rolled back.");
      expect(asked).toBe(2 * (MAX_GATHER_PASSING - 1) + 1);
      expect(kept.has("refused:C0OPS")).toBe(false);
      expect(kept.has("fresh:C0OPS")).toBe(true);
    });

    it("goes on with that count over a limit between two errors, which neither counts nor begins it anew", async () => {
      let now = T0 + 3 * HOUR;
      const kept = listened(now - 5000, {
        gathered: moment(T0 - 2 * HOUR),
        "fresh:C0OPS": at(-30, 0),
      });
      const hour = (): void => {
        now += HOUR;
      };
      // One limit after each error but the last, which is the one that has it said.
      const errors = Array.from({ length: MAX_GATHER_PASSING }, () => "internal_error");
      const said = errors.flatMap((error) => [error, "ratelimited"]).slice(0, -1);
      let asked = 0;
      const answers = slackOf({ conversations: [channel("C0OPS")] });
      const one = await ran({
        member: TOKEN,
        now: () => now,
        kept,
        arrives: [HELLO, () => undefined, ...said.slice(1).map(() => hour)],
        read: (url) => {
          if (url.searchParams.get("channel") === "C0OPS") {
            asked += 1;
            return { ok: false, error: said[asked - 1] ?? "no_more_was_meant" };
          }
          return answers(url);
        },
      });
      expect(asked).toBe(said.length);
      expect(one.raised.map((wake) => wake.key)).toEqual(["slack:gathered"]);
      expect(kept.get("refused:C0OPS")).toBe("internal_error");
      expect(kept.has("fresh:C0OPS")).toBe(true);
    });

    it("owes a read nothing once the connection it read on ended: the gather reads the conversation and raises what was said to the agent there itself, before the next stands", async () => {
      let now = T0 + 3 * HOUR;
      const kept = listened(T0, { gathered: moment(T0 - 2 * HOUR), "fresh:C0OPS": at(-30, 0) });
      const seen: string[][] = [];
      const one = fakeHost({
        member: TOKEN,
        now: () => now,
        kept,
        // The console does not take the mention's wake, and the messenger asks for a new
        // connection with the next pass of the read still to come.
        arrives: [HELLO, () => undefined, { type: "disconnect", reason: "refresh_requested" }],
        // It says no word on that connection for two hours.
        next: [
          [
            () => undefined,
            () => {
              now += 2 * HOUR;
            },
            () => {
              seen.push(one.raised.map((wake) => wake.key));
            },
            HELLO,
          ],
        ],
        takes: (raisedBefore) => raisedBefore !== 0,
        read: slackOf({
          conversations: [channel("C0OPS")],
          messages: {
            C0OPS: [
              wrote(at(-30), TOM, "Who reviews the parser?"),
              wrote(at(60), TOM, `<@${MEMBER}> can you?`),
            ],
          },
        }),
      });
      await run({
        ...one.host,
        wait: (ms, signal) =>
          ms === GAP_AGAIN_MS
            ? new Promise<void>((resolve) => {
                signal.addEventListener("abort", () => resolve(), { once: true });
              })
            : one.host.wait(ms, signal),
      });
      // Raised by the gather while no connection stood, the read's own wake not taken before it.
      expect(seen).toEqual([[`slack:C0OPS:${at(60)}`, `slack:C0OPS:${at(60)}`]]);
      expect(kept.has("fresh:C0OPS")).toBe(false);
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
