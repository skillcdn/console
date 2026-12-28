import { describe, expect, it } from "vitest";
import { restRunnerWakeSchema } from "../schemas.js";
import { wakeTextOf } from "./message.js";
import { KEPT_LISTENED } from "./messenger-gap.js";
import {
  direct,
  fakeHost,
  MEMBER,
  message,
  payload,
  run,
  TOM,
  wholeOf,
  wrote,
} from "./testing/slack.js";
import type { WakeAccount, WakeHost, WakeWriter } from "./types.js";

// The `slack` wake source: who wrote decides whether what is said to the account wakes it at
// once (ADR-0354). Nobody here is anyone: the ids and the words are the tests' own.

describe("the slack wake source, of who wrote (ADR-0354)", () => {
  /** The moment the tests begin at, which is the moment `1762800000` of the messenger's. */
  const T0 = 1_762_800_000_000;
  const MINUTE = 60_000;
  const TOKEN = "xoxp-not-a-real-token";
  const KIM = "U0KIM";
  const FULL = "U0FULL";
  const GUEST = "U0GUEST";
  const EXT = "U0EXT";
  /** A moment of the messenger's, so many seconds after the tests begin. */
  const at = (seconds: number): string => `${1_762_800_000 + seconds}.000100`;
  let events = 0;
  /** An event of the socket, said to be of a conversation shared with another organization or not. */
  const event = (one: Record<string, unknown>, shared?: boolean) => {
    events += 1;
    return {
      type: "events_api",
      envelope_id: `e-${events}`,
      payload: {
        ...payload(one),
        ...(shared === undefined ? {} : { is_ext_shared_channel: shared }),
      },
    };
  };
  /** A direct message of a member of the agent's workspace, in a conversation of their own. */
  const dm = (user: string, seconds: number, over: Record<string, unknown> = {}) =>
    direct({ channel: `D0${user.slice(2)}`, user, team: "T0ACME", ts: at(seconds), ...over });
  const clockAt = (start: number) => {
    let now = start;
    return {
      now: () => now,
      pass: (minutes: number) => () => {
        now += minutes * MINUTE;
      },
    };
  };
  /**
   * A console that is told the accounts of the agent's workspace: one is a supervisor's, one a
   * member's, and the others nobody's. Of another workspace it is told nothing.
   */
  const told = (accounts: readonly WakeAccount[]): WakeWriter[] =>
    accounts.map((one) => ({
      ...one,
      told: one.workspace === "T0ACME",
      member:
        one.workspace !== "T0ACME"
          ? null
          : one.account === TOM
            ? { login: "tom", kind: "person", supervisor: true, line: "manager" }
            : one.account === KIM
              ? { login: "kim", kind: "person", supervisor: false }
              : null,
    }));
  /** The messenger, as it says who a member is: a guest, or not. */
  const members =
    (asked: string[] = [], scope = true) =>
    (url: URL): unknown => {
      if (url.pathname === "/api/users.info") {
        const user = url.searchParams.get("user") ?? "";
        asked.push(user);
        return scope
          ? { ok: true, user: { id: user, is_restricted: user === GUEST } }
          : { ok: false, error: "missing_scope" };
      }
      return { ok: true, messages: [] };
    };
  const keysOf = (host: { raised: readonly { key: string }[] }): string[] =>
    host.raised.map((wake) => wake.key);
  const HELLO = { type: "hello", num_connections: 1 };
  /** The messenger, as it answers a read after a while in which nothing listened: the conversations the account is in, and what was written in each. */
  const slackOf =
    (by: { conversations: unknown[]; messages: Record<string, Record<string, unknown>[]> }) =>
    (url: URL): unknown => {
      const method = url.pathname.replace("/api/", "");
      if (method === "users.info") {
        const user = url.searchParams.get("user") ?? "";
        return { ok: true, user: { id: user, is_restricted: user === GUEST } };
      }
      if (method === "auth.test") {
        return { ok: true, user_id: MEMBER, team_id: "T0ACME" };
      }
      if (method === "users.conversations") {
        return { ok: true, channels: by.conversations };
      }
      const oldest = url.searchParams.get("oldest");
      const latest = url.searchParams.get("latest");
      const thread = url.searchParams.get("ts");
      const all = by.messages[url.searchParams.get("channel") ?? ""] ?? [];
      const ends = url.searchParams.get("inclusive") === "true";
      const within = (one: Record<string, unknown>): boolean =>
        (oldest === null || String(one.ts) > oldest || (ends && one.ts === oldest)) &&
        (latest === null || String(one.ts) < latest || (ends && one.ts === latest));
      return method === "conversations.replies"
        ? {
            ok: true,
            messages: all.filter(
              (one) => one.ts === thread || (one.thread_ts === thread && within(one)),
            ),
            has_more: false,
          }
        : {
            ok: true,
            messages: all
              .filter(
                (one) => (one.thread_ts === undefined || one.thread_ts === one.ts) && within(one),
              )
              .toReversed(),
            has_more: false,
          };
    };
  /** The runner's line of a read after a gap, from where it says what it raised. */
  const gapLines = (log: readonly string[]): string[] =>
    log
      .filter((line) => line.includes("after nothing listened for a while"))
      .map((line) => line.replace(/^.* threads?, /, ""));

  it("wakes at once for a supervisor, a member and a full member of the workspace, and gathers a guest and someone of another company", async () => {
    const asked: string[] = [];
    const one = fakeHost({
      member: TOKEN,
      now: () => T0,
      arrives: [
        event(dm(TOM, 1)),
        event(dm(KIM, 2)),
        event(dm(FULL, 3)),
        event(dm(GUEST, 4)),
        // A channel shared with another organization: the writer is of that one.
        event(message({ user: EXT, team: "T0OTHER", user_team: "T0OTHER", ts: at(5) }), true),
      ],
      read: members(asked),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual([
      `slack:D0TOM:${at(1)}`,
      `slack:D0KIM:${at(2)}`,
      `slack:D0FULL:${at(3)}`,
    ]);
    // The messenger is asked whether someone is a guest only of an account the console knows
    // nobody for, in the agent's own workspace.
    expect(asked).toEqual([FULL, GUEST]);
    // What the two outside wrote waits, by writer and place: counts and ids.
    expect(one.host.kept.get(`out:p:${GUEST}/D0GUEST`)).toBe(`1 ${at(4)} ${at(4)} ${at(4)}`);
    expect(one.host.kept.get(`out:p:${EXT}/C0OPS:${at(5)}`)).toBe(`1 ${at(5)} ${at(5)} ${at(5)}`);
    expect(JSON.stringify([...one.host.kept])).not.toContain("Are you there");
  });

  it("wakes as it always did where the console cannot say who wrote", async () => {
    // It does not answer; it is told the accounts of no workspace; it knows no such question.
    for (const console of [
      { writers: told, consoleSilent: true },
      {
        writers: (accounts: readonly WakeAccount[]) =>
          accounts.map((a) => ({ ...a, told: false, member: null })),
      },
      {},
    ]) {
      const one = fakeHost({
        member: TOKEN,
        now: () => T0,
        arrives: [event(dm(GUEST, 1))],
        read: members(),
        ...console,
      });
      await run(one.host);
      expect(keysOf(one)).toEqual([`slack:D0GUEST:${at(1)}`]);
      expect([...one.host.kept.keys()].filter((name) => name.startsWith("out:p:"))).toEqual([]);
    }
  });

  it("takes a guest for a full member until the account's token reads who a member is, and says so once", async () => {
    const one = fakeHost({
      member: TOKEN,
      now: () => T0,
      arrives: [event(dm(GUEST, 1)), event(dm(FULL, 2)), event(dm(GUEST, 3))],
      read: members([], false),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toHaveLength(3);
    expect(one.log.filter((line) => line.includes("is a guest of the workspace"))).toEqual([
      "the slack wake source could not ask whether a member is a guest of the workspace (missing_scope): it takes each as a full member until the account's token reads users.info",
    ]);
  });

  it("hands ten direct messages of a guest over in one wake at the interval, wakes at once once the account answered, and gathers again an hour after", async () => {
    const clock = clockAt(T0);
    const seen: number[] = [];
    const counted: unknown[] = [];
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        ...Array.from({ length: 10 }, (_, sent) =>
          event(dm(GUEST, 10 + sent, { text: `Question ${sent + 1}?` })),
        ),
        // Twenty-nine minutes on nothing is handed over; at thirty it is.
        clock.pass(29),
        () => seen.push(one.raised.length),
        clock.pass(1),
        () => seen.push(one.raised.length),
        // The account answers in the conversation, and the guest writes again.
        event(dm(MEMBER, 1900, { channel: "D0GUEST", text: "Here." })),
        event(dm(GUEST, 1910, { text: "Thanks." })),
        // The test's turn, so that the message is taken before the clock moves on.
        () => undefined,
        // An hour and more after the account's word the next is gathered again.
        clock.pass(70),
        event(dm(GUEST, 6200, { text: "One more thing." })),
        () => seen.push(one.raised.length),
        clock.pass(30),
      ],
      read: members(),
      writers: told,
    });
    await run({ ...one.host, outside: (said) => counted.push(said) });
    expect(seen).toEqual([0, 1, 2]);
    expect(keysOf(one)).toEqual(["slack:outside", `slack:D0GUEST:${at(1910)}`, "slack:outside"]);
    const first = wakeTextOf(wholeOf(one.raised[0]));
    expect(first).toContain("Gathered from Slack: 10 messages of 1 writer said to you");
    expect(first).toContain(
      `the member ${GUEST}, outside the console, 10 messages in the direct conversation D0GUEST, the first 29 minutes ago and the latest 29 minutes ago, the first and the latest 2 of them here. Read there: console agent messages slack:D0GUEST`,
    );
    for (const carried of ["Question 1?", "Question 9?", "Question 10?"]) {
      expect(first).toContain(carried);
    }
    expect(first.length).toBeLessThan(8000);
    expect(wakeTextOf(wholeOf(one.raised[2]))).toContain("1 message of 1 writer");
    // Twelve messages of someone outside cost three wakes, and the page is told so.
    expect(counted.at(-1)).toMatchObject({
      messages: 12,
      wakes: 3,
      left: 0,
      waiting: 0,
      most: [{ writer: GUEST, messages: 12 }],
    });
  });

  it("goes by the account's word of a writer, but for a supervisor of its own", async () => {
    const words = [
      { writer: FULL, how: "off" as const, at: 0 },
      { writer: KIM, how: "gathered" as const, at: 0 },
      { writer: GUEST, how: "now" as const, at: 0 },
      { writer: TOM, how: "off" as const, at: 0 },
    ];
    const one = fakeHost({
      member: TOKEN,
      now: () => T0,
      arrives: [event(dm(FULL, 1)), event(dm(KIM, 2)), event(dm(GUEST, 3)), event(dm(TOM, 4))],
      read: members(),
      writers: told,
    });
    const host: WakeHost = { ...one.host, writerWords: () => words };
    await run(host);
    // The guest wakes it at once by its word, and its supervisor whatever it said.
    // Each in its turn: the guest's wake waits for its writer to be done.
    expect(keysOf(one)).toEqual([`slack:D0TOM:${at(4)}`, `slack:D0GUEST:${at(3)}`]);
    expect(one.host.kept.get(`out:w:${FULL}`)).toMatch(/ 1 [0-9.]+$/);
    expect(one.host.kept.get(`out:p:${KIM}/D0KIM`)).toBe(`1 ${at(2)} ${at(2)} ${at(2)}`);
  });

  it("lets go of what an outsider wrote in a thread once a member's word there woke the agent, whose wake read it", async () => {
    const root = at(1);
    const one = fakeHost({
      member: TOKEN,
      now: () => T0,
      arrives: [
        event(message({ user: EXT, team: "T0OTHER", user_team: "T0OTHER", ts: root }), true),
        event(
          message({
            user: KIM,
            team: "T0ACME",
            ts: at(30),
            thread_ts: root,
            text: `<@${MEMBER}> see above`,
          }),
          true,
        ),
      ],
      read: members(),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual([`slack:C0OPS:${root}`]);
    // Nothing of the thread waits for a hand-over: the wake carried it.
    expect(one.host.kept.get(`out:p:${EXT}/C0OPS:${root}`)).toBe(`0 - ${root} ${root}`);
  });

  it("hands over what a guest typed without a character the console takes in no text, and a message passed on by its mark", async () => {
    const clock = clockAt(T0);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        // A family joined by U+200D and a space of no width: neither shows, and the console takes neither.
        event(dm(GUEST, 1, { text: "hello \u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200B" })),
        // A message passed on, with no word typed beside it.
        event(
          dm(GUEST, 2, {
            text: "",
            attachments: [{ is_share: true, text: "The plan, as it stood.", author_id: "U0ELSE" }],
          }),
        ),
        clock.pass(30),
      ],
      read: members(),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual(["slack:outside"]);
    const text = wakeTextOf(wholeOf(one.raised[0]));
    expect(
      restRunnerWakeSchema.safeParse({
        kind: "wake",
        source: "messenger",
        key: "slack:outside",
        text,
      }).success,
    ).toBe(true);
    expect(text).toContain("> hello \u{1F468}\u{1F469}\u{1F467}");
    expect(text).toContain("> [a message passed on, not carried in this wake]");
    expect(text).not.toContain("The plan, as it stood.");
  });

  it("after a while in which nothing listened, wakes for what a supervisor said though a guest wrote after them, and gathers the guest's", async () => {
    const minute = (minutes: number): string => at(minutes * 60);
    for (const words of [[], [{ writer: GUEST, how: "off" as const, at: 0 }]]) {
      const clock = clockAt(T0 + 180 * MINUTE);
      const one = fakeHost({
        member: TOKEN,
        now: clock.now,
        kept: new Map([[KEPT_LISTENED, String(T0)]]),
        arrives: [HELLO, clock.pass(31), () => undefined, clock.pass(31), () => undefined],
        read: slackOf({
          conversations: [{ id: "G0TEAM", is_mpim: true }],
          messages: {
            G0TEAM: [
              wrote(minute(60), TOM, "Stop the release now.", { team: "T0ACME" }),
              wrote(minute(61), GUEST, "ok thanks", { team: "T0ACME" }),
            ],
          },
        }),
        writers: told,
      });
      const host: WakeHost = { ...one.host, writerWords: () => words };
      await run(host);
      // The supervisor's message wakes, whoever wrote last there.
      expect(keysOf(one)).toEqual(
        words.length === 0
          ? [`slack:G0TEAM:${minute(60)}`, "slack:outside"]
          : [`slack:G0TEAM:${minute(60)}`],
      );
      expect(wakeTextOf(wholeOf(one.raised[0]))).toContain("Stop the release now.");
      // And the runner's line says what became of each, by its count.
      expect(gapLines(one.log)).toEqual([
        words.length === 0
          ? "1 wake raised, 1 message gathered by who wrote, for the hand-over"
          : "1 wake raised, 1 message left by the account's word of who wrote",
      ]);
      if (words.length === 0) {
        expect(wakeTextOf(wholeOf(one.raised[1]))).toContain(
          `the member ${GUEST}, outside the console, 1 message in the group conversation G0TEAM`,
        );
      }
    }
  });

  it("after such a while, gathers every direct message a guest wrote, and says no wake raised for them", async () => {
    const clock = clockAt(T0 + 180 * MINUTE);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      kept: new Map([[KEPT_LISTENED, String(T0)]]),
      // The read is over a moment after the connection stands: the interval runs from then.
      arrives: [HELLO, clock.pass(31), () => undefined, clock.pass(31), () => undefined],
      read: slackOf({
        conversations: [{ id: "D0GUEST", is_im: true }],
        messages: {
          D0GUEST: [1, 2, 3, 4, 5].map((n) =>
            wrote(at((60 + n) * 60), GUEST, `Question ${n}`, { team: "T0ACME" }),
          ),
        },
      }),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual(["slack:outside"]);
    const text = wakeTextOf(wholeOf(one.raised[0]));
    expect(text).toContain("Gathered from Slack: 5 messages of 1 writer said to you");
    expect(text).toContain("the first and the latest 2 of them here");
    for (const carried of ["Question 1", "Question 4", "Question 5"]) {
      expect(text).toContain(`> ${carried}`);
    }
    expect(gapLines(one.log)).toEqual([
      "0 wakes raised, 5 messages gathered by who wrote, for the hand-over",
    ]);
  });

  it("after such a while, raises one wake for what a guest wrote where the account answered within the hour, and counts one", async () => {
    const clock = clockAt(T0 + 180 * MINUTE);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      kept: new Map([
        [KEPT_LISTENED, String(T0)],
        // The account wrote there ten minutes ago, as the run before this one kept it.
        ["out:o:D0GUEST", String(T0 + 170 * MINUTE)],
      ]),
      arrives: [HELLO, clock.pass(1), () => undefined],
      read: slackOf({
        conversations: [{ id: "D0GUEST", is_im: true }],
        messages: {
          D0GUEST: [171, 172, 173].map((minutes) =>
            wrote(at(minutes * 60), GUEST, `Answer ${minutes}`, { team: "T0ACME" }),
          ),
        },
      }),
      writers: told,
    });
    await run(one.host);
    // Three messages that would each have woken at once: the latest wakes, and carries the others.
    expect(keysOf(one)).toEqual([`slack:D0GUEST:${at(173 * 60)}`]);
    const text = wakeTextOf(wholeOf(one.raised[0]));
    for (const carried of ["Answer 171", "Answer 172", "Answer 173"]) {
      expect(text).toContain(carried);
    }
    // One wake of the writer's twenty an hour, and of the day's hundred.
    expect(one.host.kept.get(`out:w:${GUEST}`)).toMatch(/^[0-9]+ 3 1 [0-9]+ 1 0 -$/);
    expect(one.host.kept.get("out:day")).toMatch(/^[0-9]+ 3 1 0 0$/);
    expect(gapLines(one.log)).toEqual(["1 wake raised"]);
  });

  it("raises, of what a hand-over of a channel found said to the agent, what a supervisor wrote though someone outside wrote after them", async () => {
    const clock = clockAt(T0);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      // A channel written in since it was last handed over: read at the interval.
      kept: new Map([
        ["gathered", at(0)],
        ["fresh:C0OPS", at(-1000)],
      ]),
      arrives: [clock.pass(60), () => undefined],
      read: slackOf({
        conversations: [],
        messages: {
          C0OPS: [
            wrote(at(-900), KIM, "Shipping at noon.", { team: "T0ACME" }),
            // Two that name the account, of which no event came.
            wrote(at(-800), TOM, `<@${MEMBER}> stop the release`, { team: "T0ACME" }),
            wrote(at(-700), EXT, `<@${MEMBER}> hello`, { team: "T0OTHER", user_team: "T0OTHER" }),
          ],
        },
      }),
      writers: told,
    });
    await run(one.host);
    // The supervisor's wakes; the other's is counted, and handed over with what outsiders wrote.
    expect(keysOf(one)).toEqual([`slack:C0OPS:${at(-800)}`, "slack:outside"]);
    expect(wakeTextOf(wholeOf(one.raised[0]))).toContain("stop the release");
    expect(wakeTextOf(wholeOf(one.raised[1]))).toContain(
      `the member ${EXT} of another workspace (T0OTHER), outside the console, 1 message in the thread ${at(-700)} of the channel C0OPS`,
    );
  });

  it("gathers nothing on a host that says no moment, which hands nothing over", async () => {
    const one = fakeHost({
      member: TOKEN,
      arrives: [event(dm(GUEST, 1))],
      read: members(),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual([`slack:D0GUEST:${at(1)}`]);
  });
});
