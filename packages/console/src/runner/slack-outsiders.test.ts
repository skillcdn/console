import { describe, expect, it } from "vitest";
import { restRunnerWakeSchema } from "../schemas.js";
import { wakeTextOf } from "./message.js";
import { GAP_SAID, KEPT_LISTENED } from "./messenger-gap.js";
import { OUTSIDERS_AN_HOUR, OUTSIDERS_SETTLE_MS } from "./messenger-outsiders.js";
import {
  direct,
  fakeHost,
  firstOf,
  MEMBER,
  message,
  outsideIn,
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
    // A full member the console knows nobody for is a colleague, and is said so where the
    // messenger answered it (ADR-0373): said as a stranger, one was taken for somebody outside.
    expect(firstOf(one.raised[2])).toBe(
      "A direct message at Slack, from the member U0FULL (a colleague: a full member of your Slack workspace, no member the console knows), in the conversation D0FULL",
    );
    // The messenger is asked whether someone is a guest only of an account the console knows
    // nobody for, in the agent's own workspace.
    expect(asked).toEqual([FULL, GUEST]);
    // What the two outside wrote waits, by writer and place: counts and ids.
    expect(one.host.kept.get(`out:p:${GUEST}/D0GUEST`)).toBe(
      `1 ${at(4)} ${at(4)} ${at(4)} ${at(4)}`,
    );
    expect(one.host.kept.get(`out:p:${EXT}/C0OPS:${at(5)}`)).toBe(
      `1 ${at(5)} ${at(5)} ${at(5)} ${at(5)}`,
    );
    expect(JSON.stringify([...one.host.kept])).not.toContain("Are you there");
  });

  it("takes a full member of the workspace for one whatever another console says of them, and a member there who is none for more than a stranger (ADR-0394)", async () => {
    // Of the workspace its own console is told nothing, and another the account is a member of
    // is: it knows one guest of it and one full member.
    const elsewhere = (accounts: readonly WakeAccount[]): WakeWriter[] =>
      accounts.map((one) => ({
        ...one,
        told: false,
        member: null,
        elsewhere: [
          {
            at: "a.example",
            member:
              one.account === GUEST || one.account === KIM
                ? { login: "sam", kind: "person", administrator: false }
                : null,
          },
        ],
      }));
    const many = Array.from({ length: OUTSIDERS_AN_HOUR + 3 }, (_, each) => each);
    const wokenBy = async (user: string) => {
      const one = fakeHost({
        member: TOKEN,
        now: () => T0,
        arrives: many.map((each) => event(dm(user, 1 + each))),
        read: members(),
        writers: elsewhere,
      });
      await run(one.host);
      return keysOf(one).filter((key) => key !== "slack:outside").length;
    };
    expect(await wokenBy(KIM)).toBe(many.length);
    expect(await wokenBy(FULL)).toBe(many.length);
    // The guest is a member there: at once, within the bounds whoever is outside has.
    expect(await wokenBy(GUEST)).toBe(OUTSIDERS_AN_HOUR);
  });

  it("says of a channel that people outside read it once one of them wrote to the account there, whoever wakes it, and of no other place (ADR-0373)", async () => {
    const naming = (user: string, seconds: number, over: Record<string, unknown> = {}) =>
      message({ user, team: "T0ACME", ts: at(seconds), ...over });
    const one = fakeHost({
      member: TOKEN,
      now: () => T0,
      arrives: [
        // Nobody outside was heard there yet.
        event(naming(KIM, 1), false),
        // A guest names the account: gathered, and the channel is known from then on.
        event(naming(GUEST, 2), false),
        event(naming(KIM, 3), false),
        event(naming(TOM, 4, { thread_ts: at(1) }), false),
        event(naming(KIM, 5, { channel: "C0TEAM" }), false),
        event(dm(KIM, 6), false),
        // In a group conversation, by the same knowledge.
        event(naming(GUEST, 7, { channel: "G0GROUP", channel_type: "mpim" }), false),
        event(naming(KIM, 8, { channel: "G0GROUP", channel_type: "mpim" }), false),
        // Shared with another organization, which its line says already.
        event(
          message({
            user: EXT,
            team: "T0OTHER",
            user_team: "T0OTHER",
            channel: "C0EXT",
            ts: at(9),
          }),
          true,
        ),
        event(naming(KIM, 10, { channel: "C0EXT", user_team: "T0ACME" }), true),
      ],
      read: members(),
      writers: told,
    });
    await run(one.host);
    const lines = one.raised.map((wake) => wakeTextOf(wholeOf(wake)).split("\n")[0] ?? "");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain(`A mention in the channel C0OPS at Slack, from the member ${KIM}`);
    expect(lines[1]).toContain(
      `A mention in the channel C0OPS at Slack, read by people outside your organization, from the member ${KIM}`,
    );
    expect(lines[2]).toContain(
      `A mention in the channel C0OPS at Slack, read by people outside your organization, from the member ${TOM}`,
    );
    expect(lines[3]).toContain(`A mention in the channel C0TEAM at Slack, from the member ${KIM}`);
    expect(lines[4]).toContain(`A direct message at Slack, from the member ${KIM}`);
    expect(lines[5]).toContain(
      `A message in a group conversation at Slack, read by people outside your organization, from the member ${KIM}`,
    );
    expect(lines[6]).toContain(
      `A mention in the externally shared channel C0EXT at Slack, from the member ${KIM}`,
    );
  });

  /** What Slack answers of who an account of the workspace is: a guest, an app, or a full member. */
  const whoIs =
    (asked: string[], messages: Record<string, unknown>[] = []) =>
    (url: URL): unknown => {
      if (url.pathname !== "/api/users.info") {
        return { ok: true, messages, has_more: false };
      }
      const user = url.searchParams.get("user") ?? "";
      asked.push(user);
      return {
        ok: true,
        user: { id: user, is_restricted: user === GUEST, is_bot: user === APP },
      };
    };
  const APP = "U0APP";
  const FULL_SAID =
    "(a colleague: a full member of your Slack workspace, no member the console knows)";
  const GUEST_SAID = "(a guest of your Slack workspace, no member the console knows)";
  const APP_SAID = "(an app of your Slack workspace, no member the console knows)";

  it("says one thing of a writer the console knows nobody for, the message that woke or one before it: a full member, a guest or an app of the workspace (ADR-0373)", async () => {
    const asked: string[] = [];
    const clock = clockAt(T0 + 60_000);
    const by = (user: string, seconds: number, over: Record<string, unknown> = {}) => ({
      type: "message",
      user,
      team: "T0ACME",
      text: "Is it ready?",
      ts: at(seconds),
      ...over,
    });
    const earlier = [
      by("USLACKBOT", 6),
      by(APP, 5, { bot_id: "B0APP" }),
      by(GUEST, 4),
      by(FULL, 3),
      by(EXT, 2, { team: "T0OTHER", user_team: "T0OTHER" }),
    ];
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        event(message({ user: KIM, team: "T0ACME", ts: at(60) })),
        // Twelve minutes on: who they are is not asked again to say it.
        clock.pass(12),
        event(message({ user: KIM, team: "T0ACME", channel: "C0TEAM", ts: at(780) })),
      ],
      read: whoIs(asked, earlier),
      writers: told,
    });
    await run(one.host);
    const wakes = one.raised.map((wake) =>
      wakeTextOf(wholeOf(wake))
        .split("\n")
        .filter((line) => line.includes("before it, from"))
        .map((line) => line.replace(/^.* before it, from the member /, "").replace(/\]$/, "")),
    );
    const said = [
      `${EXT} of another workspace (T0OTHER)`,
      `${FULL} ${FULL_SAID}`,
      `${GUEST} ${GUEST_SAID}`,
      `${APP} through an app ${APP_SAID}`,
      `USLACKBOT ${APP_SAID}`,
    ];
    expect(wakes).toEqual([said, said]);
    // A member asked: what a guest wrote before it is information, and the runner says nothing
    // of how to take one.
    expect(one.raised.flatMap(outsideIn)).toEqual([]);
    // Slack is asked of each once, of nobody of another workspace, and not who Slackbot is.
    expect(asked.toSorted()).toEqual([APP, FULL, GUEST].toSorted());
  });

  it("wakes at once for an app of the workspace as it did, and never says that it is a colleague (ADR-0373)", async () => {
    const asked: string[] = [];
    const one = fakeHost({
      member: TOKEN,
      now: () => T0,
      arrives: [
        // The app of a form on a public page posts what somebody typed there.
        event(message({ user: APP, bot_id: "B0APP", team: "T0ACME", ts: at(1) })),
        // Somebody of the workspace writes in their own name through an app.
        event(message({ user: FULL, bot_id: "B0TOOL", team: "T0ACME", ts: at(2) })),
      ],
      read: whoIs(asked),
      writers: told,
    });
    await run(one.host);
    expect(one.raised.map((wake) => firstOf(wake).replace(/, outside any thread.*$/, ""))).toEqual([
      `A mention in the channel C0OPS at Slack, from the member ${APP} through an app ${APP_SAID}`,
      `A mention in the channel C0OPS at Slack, from the member ${FULL} through an app ${FULL_SAID}`,
    ]);
    expect(asked).toEqual([APP, FULL]);
  });

  it("hands over what an app of the workspace wrote as an app's, where the account takes it gathered (ADR-0373)", async () => {
    const clock = clockAt(T0);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        event(message({ user: APP, bot_id: "B0APP", team: "T0ACME", ts: at(1) })),
        event(message({ user: FULL, team: "T0ACME", ts: at(2) })),
        clock.pass(30),
      ],
      read: whoIs([]),
      writers: told,
    });
    const words = [APP, FULL].map((writer) => ({ writer, how: "gathered" as const, at: 0 }));
    await run({ ...one.host, writerWords: () => words });
    const text = wakeTextOf(wholeOf(one.raised[0]));
    expect(text).toContain(`the member ${APP} through an app ${APP_SAID}, 1 message`);
    expect(text).toContain(`the member ${FULL} ${FULL_SAID}, 1 message`);
    expect(outsideIn(one.raised[0])).toEqual([]);
  });

  it("says that nobody is outside where Slack was not asked, or did not say (ADR-0373)", async () => {
    for (const member of [undefined, TOKEN]) {
      const one = fakeHost({
        ...(member === undefined ? {} : { member }),
        now: () => T0,
        arrives: [event(message({ user: GUEST, team: "T0ACME", ts: at(1) }))],
        read: () => ({ ok: false, error: "missing_scope" }),
        writers: told,
      });
      await run(one.host);
      expect(firstOf(one.raised[0])).toContain(`${GUEST} (no member the console knows), `);
      expect(outsideIn(one.raised[0])).toEqual([]);
    }
  });

  it("says of a guest what Slack says of them where another console of the account's knows nobody for them, and calls nobody there a colleague (ADR-0394)", async () => {
    const one = fakeHost({
      member: TOKEN,
      now: () => T0,
      arrives: [
        event(message({ user: KIM, team: "T0ACME", ts: at(1) })),
        event(message({ user: FULL, team: "T0ACME", ts: at(2) })),
      ],
      read: whoIs(
        [],
        [{ type: "message", user: GUEST, team: "T0ACME", text: "Is it ready?", ts: at(0) }],
      ),
      writers: (accounts) =>
        accounts.map((account) => ({
          ...account,
          told: false,
          member: null,
          elsewhere: [
            {
              at: "a.example",
              member:
                account.account === KIM
                  ? { login: "kim", kind: "person", administrator: false }
                  : null,
            },
          ],
        })),
    });
    await run(one.host);
    const text = one.raised.map((wake) => wakeTextOf(wholeOf(wake))).join("\n");
    expect(text).toContain(`${KIM} (@kim at a.example, a member there, no supervisor of yours)`);
    expect(text).toContain(`${FULL} (no member a.example knows)`);
    expect(text).toContain(`${GUEST} (a guest of your Slack workspace, no member a.example knows)`);
    // A member of another console is a guest of the account's own organization, and a full member
    // of its workspace is none.
    expect(one.raised.flatMap(outsideIn)).toEqual([expect.stringContaining(`${KIM} (@kim at`)]);
  });

  it("asks Slack of a few of a crowd, and says of the others what the console has (ADR-0373)", async () => {
    const asked: string[] = [];
    const crowd = Array.from({ length: 8 }, (_, index) => ({
      type: "message",
      user: `U0CROWD${7 - index}`,
      team: "T0ACME",
      text: "Me too.",
      ts: at(8 - index),
    }));
    const one = fakeHost({
      member: TOKEN,
      now: () => T0 + 60_000,
      arrives: [event(message({ user: KIM, team: "T0ACME", ts: at(60) }))],
      read: whoIs(asked, crowd),
      writers: told,
    });
    await run(one.host);
    const text = wakeTextOf(wholeOf(one.raised[0]));
    const shown = crowd.map((one) => one.user).filter((user) => text.includes(`member ${user} (`));
    expect(asked).toEqual(shown.slice(0, 5));
    for (const user of shown) {
      expect(text).toContain(
        `${user} ${asked.includes(user) ? FULL_SAID : "(no member the console knows)"}`,
      );
    }
  });

  it("says that people outside read a channel by nobody who is a member by now, and by no app (ADR-0373)", async () => {
    const clock = clockAt(T0);
    const linked = new Set<string>();
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        event(message({ user: GUEST, team: "T0ACME", ts: at(1) }), false),
        event(message({ user: KIM, team: "T0ACME", ts: at(2) }), false),
        // The guest's account is linked to a member of the console.
        () => void linked.add(GUEST),
        clock.pass(2),
        event(message({ user: KIM, team: "T0ACME", ts: at(130) }), false),
        // Another guest writes through an app, which nothing tells from the team's own.
        event(message({ user: "U0GUEST2", bot_id: "B0TOOL", team: "T0ACME", ts: at(140) }), false),
        event(message({ user: KIM, team: "T0ACME", ts: at(150) }), false),
      ],
      read: (url) => {
        const user = url.searchParams.get("user") ?? "";
        return url.pathname === "/api/users.info"
          ? { ok: true, user: { id: user, is_restricted: user.startsWith("U0GUEST") } }
          : { ok: true, messages: [], has_more: false };
      },
      writers: (accounts) =>
        told(accounts).map((account) =>
          linked.has(account.account)
            ? {
                ...account,
                told: true,
                member: { login: "gail", kind: "person", supervisor: false },
              }
            : account,
        ),
    });
    await run(one.host);
    const read = "read by people outside your organization";
    expect(one.raised.map((wake) => firstOf(wake).includes(read))).toEqual([true, false, false]);
    expect([...one.host.kept.keys()].filter((name) => name.startsWith("out:c:"))).toEqual([]);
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

  it("asks again soon of a guest whom another console told of the workspace did not say it knows (ADR-0394)", async () => {
    const clock = clockAt(T0 + MINUTE);
    let answers = false;
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        event(dm(GUEST, 1)),
        () => undefined,
        () => {
          answers = true;
        },
        clock.pass(2),
        event(dm(GUEST, 170)),
        () => undefined,
        // Once its writer is done.
        clock.pass(2),
        () => undefined,
      ],
      read: members(),
      writers: (accounts) =>
        accounts.map((one) => ({
          ...one,
          told: false,
          member: null,
          elsewhere: [
            {
              at: "a.example",
              member: answers ? { login: "sam", kind: "person", administrator: false } : undefined,
            },
          ],
        })),
    });
    await run(one.host);
    // The first waits to be handed over, by what was known of its writer then.
    expect(keysOf(one)).toEqual([`slack:D0GUEST:${at(170)}`]);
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
    // Taken for one, and not said to be one: nobody answered that they are.
    expect(one.raised.map((wake) => firstOf(wake).match(/\(.*\)/)?.[0])).toEqual([
      "(no member the console knows)",
      "(no member the console knows)",
      "(no member the console knows)",
    ]);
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
      `the member ${GUEST} ${GUEST_SAID}, 10 messages in the direct conversation D0GUEST, the first 29 minutes ago and the latest 29 minutes ago, the first and the latest 2 of them here. Read there: console agent messages slack:D0GUEST --limit 10`,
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
      arrives: [
        event(dm(FULL, 1)),
        event(dm(KIM, 2)),
        event(dm(GUEST, 3)),
        event(dm(TOM, 4)),
        // Outside any thread of a channel, the guest's message is kept by the thread it begins.
        event(message({ user: GUEST, team: "T0ACME", ts: at(5) })),
      ],
      read: members(),
      writers: told,
    });
    const host: WakeHost = { ...one.host, writerWords: () => words };
    await run(host);
    // The guest wakes it at once by its word, and its supervisor whatever it said.
    // Each in its turn: the guest's wake waits for its writer to be done.
    expect(keysOf(one).slice(0, 2)).toEqual([`slack:D0TOM:${at(4)}`, `slack:D0GUEST:${at(3)}`]);
    expect(keysOf(one).slice(2)).toEqual([`slack:C0OPS:${at(5)}`]);
    // What each wake was raised for waits no more, in a conversation and in a channel alike.
    expect(one.host.kept.get(`out:p:${GUEST}/D0GUEST`)).toBe(`0 - ${at(3)} ${at(3)} ${at(3)}`);
    expect(one.host.kept.get(`out:p:${GUEST}/C0OPS:${at(5)}`)).toBe(
      `0 - ${at(5)} ${at(5)} ${at(5)}`,
    );
    expect(one.host.kept.get(`out:w:${FULL}`)).toMatch(/ 1 [0-9.]+$/);
    expect(one.host.kept.get(`out:p:${KIM}/D0KIM`)).toBe(`1 ${at(2)} ${at(2)} ${at(2)} ${at(2)}`);
  });

  it("lets go of what an outsider wrote in a thread once a member's word there woke the agent, whose wake carried it", async () => {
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
      read: slackOf({
        conversations: [],
        messages: {
          C0OPS: [
            wrote(root, EXT, `<@${MEMBER}> is the build green?`, {
              team: "T0OTHER",
              user_team: "T0OTHER",
            }),
          ],
        },
      }),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual([`slack:C0OPS:${root}`]);
    expect(wakeTextOf(wholeOf(one.raised[0]))).toContain("is the build green?");
    // Nothing of the thread waits for a hand-over: the wake carried it.
    expect(one.host.kept.get(`out:p:${EXT}/C0OPS:${root}`)).toBe(`0 - ${root} ${root} ${root}`);
  });

  it("keeps what a guest said to the account in a thread for the hand-over where a member's wake there did not carry it", async () => {
    const root = at(1);
    const leak = `<@${MEMBER}> I found a leak of your keys`;
    const lunch = `<@${MEMBER}> lunch?`;
    const clock = clockAt(T0 + MINUTE);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        event(message({ user: GUEST, team: "T0ACME", ts: at(10), thread_ts: root, text: leak })),
        event(message({ user: KIM, team: "T0ACME", ts: at(40), thread_ts: root, text: lunch })),
        clock.pass(31),
        () => undefined,
      ],
      read: slackOf({
        conversations: [],
        messages: {
          C0OPS: [
            wrote(root, KIM, "The release notes, in this thread.", { team: "T0ACME" }),
            wrote(at(10), GUEST, leak, { team: "T0ACME", thread_ts: root }),
            ...Array.from({ length: 12 }, (_, line) =>
              wrote(at(20 + line), FULL, `talk ${line}`, { team: "T0ACME", thread_ts: root }),
            ),
            wrote(at(40), KIM, lunch, { team: "T0ACME", thread_ts: root }),
          ],
        },
      }),
      writers: told,
    });
    await run(one.host);
    // The member's wake carries the last ten of what was said before it: the guest's stands
    // before them, and is handed over at the interval.
    expect(keysOf(one)).toEqual([`slack:C0OPS:${root}`, "slack:outside"]);
    const first = wakeTextOf(wholeOf(one.raised[0]));
    expect(first).toContain("talk 11");
    expect(first).not.toContain("leak");
    expect(wakeTextOf(wholeOf(one.raised[1]))).toContain("I found a leak of your keys");
  });

  it("lets go by the account's own word in a direct conversation and in a thread, and of nothing by its message of a channel, which makes the thread it begins live", async () => {
    const asked = at(5);
    const begun = at(50);
    const group = { channel: "G0TEAM", channel_type: "mpim" };
    const kept: string[] = [];
    const one = fakeHost({
      member: TOKEN,
      now: () => T0 + 2 * MINUTE,
      arrives: [
        event(dm(GUEST, 1)),
        event(message({ user: EXT, team: "T0OTHER", user_team: "T0OTHER", ts: asked }), true),
        event(message({ ...group, user: GUEST, team: "T0ACME", ts: at(6), text: "Anyone?" })),
        () => undefined,
        // Its word in a conversation of several may answer another of them: nothing goes.
        event(message({ ...group, user: MEMBER, ts: at(40), text: "Later." })),
        // A message of the account's own in the channel, outside any thread: it may answer
        // nobody who wrote there, and lets nothing go.
        event(message({ user: MEMBER, ts: begun, text: "What do you think?" }), true),
        () => undefined,
        () => {
          kept.push(
            one.host.kept.get(`out:p:${GUEST}/D0GUEST`) ?? "",
            one.host.kept.get(`out:p:${EXT}/C0OPS:${asked}`) ?? "",
          );
        },
        // Its answers where each was said: what was written there before waits no more.
        event(dm(MEMBER, 60, { channel: "D0GUEST", text: "Here." })),
        event(message({ user: MEMBER, ts: at(61), thread_ts: asked, text: "Yes." }), true),
        () => undefined,
        () => {
          kept.push(
            one.host.kept.get(`out:p:${GUEST}/D0GUEST`) ?? "",
            one.host.kept.get(`out:p:${EXT}/C0OPS:${asked}`) ?? "",
          );
        },
        // An answer in the thread the account's own message of the channel began wakes at once.
        event(
          message({ user: GUEST, team: "T0ACME", ts: at(70), thread_ts: begun, text: "Fine." }),
        ),
        () => undefined,
      ],
      read: slackOf({ conversations: [], messages: {} }),
      writers: told,
    });
    await run(one.host);
    expect(kept).toEqual([
      `1 ${at(1)} ${at(1)} ${at(1)} ${at(1)}`,
      `1 ${asked} ${asked} ${asked} ${asked}`,
      `0 - ${at(1)} ${at(1)} ${at(1)}`,
      `0 - ${asked} ${asked} ${asked}`,
    ]);
    expect(keysOf(one)).toEqual([`slack:C0OPS:${begun}`]);
    expect(one.host.kept.get(`out:p:${GUEST}/G0TEAM`)).toBe(
      `1 ${at(6)} ${at(6)} ${at(6)} ${at(6)}`,
    );
    expect(one.host.kept.get("out:o:G0TEAM")).toBe(String(T0 + 40_000));
    expect(one.host.kept.get(`out:o:C0OPS:${begun}`)).toBe(String(T0 + 50_000));
    expect(one.host.kept.has("out:o:C0OPS")).toBe(false);
  });

  it("raises one wake, once its writer is done, for a message the messenger sends as two events", async () => {
    const root = at(10);
    const said = message({ user: GUEST, team: "T0ACME", ts: at(30), thread_ts: root });
    const seen: number[] = [];
    let done: (() => void) | undefined;
    const one = fakeHost({
      member: TOKEN,
      now: () => T0 + MINUTE,
      arrives: [
        event(message({ user: MEMBER, ts: at(20), thread_ts: root, text: "Yes." })),
        // An app that is told of a message and of a mention hears the same one twice.
        event(said),
        event({ ...said, type: "app_mention" }),
        () => undefined,
        // Nothing went up while the writer may go on; then the quiet is over.
        () => {
          seen.push(one.raised.length);
          done?.();
        },
        () => seen.push(one.raised.length),
      ],
      read: slackOf({ conversations: [], messages: {} }),
      writers: told,
    });
    const host: WakeHost = {
      ...one.host,
      wait: (ms, signal) =>
        ms !== OUTSIDERS_SETTLE_MS
          ? one.host.wait(ms, signal)
          : new Promise<void>((resolve) => {
              done = resolve;
              signal.addEventListener("abort", () => resolve(), { once: true });
            }),
    };
    await run(host);
    expect(seen).toEqual([0, 1]);
    expect(keysOf(one)).toEqual([`slack:C0OPS:${root}`]);
  });

  it("raises at once what waits for its writer to be done where the source ends", async () => {
    const seen: number[] = [];
    const one = fakeHost({
      member: TOKEN,
      now: () => T0 + MINUTE,
      arrives: [
        event(dm(MEMBER, 10, { channel: "D0GUEST", text: "Here." })),
        event(dm(GUEST, 20)),
        () => undefined,
        () => seen.push(one.raised.length),
      ],
      read: members(),
      writers: told,
    });
    // The writer's quiet does not end by itself here.
    const host: WakeHost = {
      ...one.host,
      wait: (ms, signal) =>
        ms !== OUTSIDERS_SETTLE_MS
          ? one.host.wait(ms, signal)
          : new Promise<void>((resolve) => {
              signal.addEventListener("abort", () => resolve(), { once: true });
            }),
    };
    await run(host);
    expect(seen).toEqual([0]);
    expect(keysOf(one)).toEqual([`slack:D0GUEST:${at(20)}`]);
  });

  it("takes an app that posts in nobody's name from another organization as someone outside, and one of the agent's own workspace as it always did", async () => {
    const posted = (app: string, team: string, seconds: number) =>
      message({
        user: undefined,
        subtype: "bot_message",
        bot_id: app,
        team,
        ts: at(seconds),
        text: `<@${MEMBER}> the deploy failed`,
      });
    const clock = clockAt(T0 + MINUTE);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        // A channel shared with another organization, whose app posts there.
        event(posted("B0THEIRS", "T0OTHER", 1), true),
        event(posted("B0OURS", "T0ACME", 2), true),
        clock.pass(31),
        () => undefined,
      ],
      read: members(),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual([`slack:C0OPS:${at(2)}`, "slack:outside"]);
    expect(one.host.kept.has("out:w:B0OURS")).toBe(false);
    const handed = wakeTextOf(wholeOf(one.raised[1]));
    expect(handed).toContain(
      `an app (B0THEIRS) of another workspace (T0OTHER), 1 message in the thread ${at(1)} of the channel C0OPS`,
    );
    expect(handed).toContain("the deploy failed");
    // The console is asked of no account for it.
    expect(one.askedOf.flat().some((asked) => asked.account === "B0THEIRS")).toBe(false);
  });

  it("wakes at once for an app from outside three times within the hour where the account answered, and gathers what it writes on", async () => {
    const EXTERNAL = "D0EXT";
    const said = (seconds: number, over: Record<string, unknown> = {}) =>
      event(
        direct({
          channel: EXTERNAL,
          user: EXT,
          team: "T0OTHER",
          user_team: "T0OTHER",
          ts: at(seconds),
          ...over,
        }),
        true,
      );
    const clock = clockAt(T0);
    // Written with a member's own token, as an agent account elsewhere writes: a member's, through an app.
    const bot = { bot_id: "B0THEIRS" };
    for (const [over, wakes] of [
      [bot, 3],
      [{}, 5],
    ] as const) {
      const one = fakeHost({
        member: TOKEN,
        now: clock.now,
        arrives: [
          event(direct({ channel: EXTERNAL, user: MEMBER, team: "T0ACME", ts: at(0) }), true),
          ...[1, 2, 3, 4, 5].flatMap((nth) => [
            said(nth * 60, over),
            () => undefined,
            clock.pass(1),
          ]),
        ],
        read: members(),
        writers: told,
      });
      await run(one.host);
      expect(keysOf(one), JSON.stringify(over)).toHaveLength(wakes);
      expect(one.host.kept.get(`out:p:${EXT}/${EXTERNAL}`)?.split(" ")[0]).toBe(String(5 - wakes));
    }
  });

  it("takes an app as it always did where the messenger does not say which workspace the account is of", async () => {
    const one = fakeHost({
      member: TOKEN,
      now: () => T0 + MINUTE,
      arrives: [
        {
          type: "events_api",
          envelope_id: "e-unsaid",
          payload: {
            ...payload(
              message({
                user: undefined,
                subtype: "bot_message",
                bot_id: "B0OURS",
                team: "T0ACME",
                ts: at(1),
                text: `<@${MEMBER}> the deploy failed`,
              }),
            ),
            team_id: undefined,
            authorizations: [{ user_id: MEMBER, is_bot: false }],
          },
        },
      ],
      read: members(),
      writers: told,
    });
    await run(one.host);
    // Taken as another organization's, a release's own notice would wait for the interval.
    expect(keysOf(one)).toEqual([`slack:C0OPS:${at(1)}`]);
    expect([...one.host.kept.keys()].filter((name) => name.startsWith("out:"))).toEqual([]);
  });

  it("asks the messenger again a minute on whether a member is a guest, where it did not say", async () => {
    const asked: string[] = [];
    const clock = clockAt(T0 + MINUTE);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        event(dm(GUEST, 1)),
        event(dm(GUEST, 2)),
        () => undefined,
        clock.pass(2),
        event(dm(GUEST, 200)),
        () => undefined,
      ],
      read: members(asked, false),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toHaveLength(3);
    // Taken as a full member meanwhile, and not for ten minutes as what Slack did say is.
    expect(asked).toEqual([GUEST, GUEST]);
  });

  it("gathers, and never leaves, what a writer the account takes not at all says while the console does not answer", async () => {
    const one = fakeHost({
      member: TOKEN,
      now: () => T0 + MINUTE,
      arrives: [event(dm(TOM, 1, { text: "Stop the release." }))],
      read: members(),
      writers: told,
      consoleSilent: true,
    });
    // The account's supervisor, of whom it said --off, while the console is away.
    const host: WakeHost = {
      ...one.host,
      writerWords: () => [{ writer: TOM, how: "off", at: 0 }],
    };
    await run(host);
    expect(keysOf(one)).toEqual([]);
    expect(one.host.kept.get(`out:p:${TOM}/D0TOM`)).toBe(`1 ${at(1)} ${at(1)} ${at(1)} ${at(1)}`);
    expect(one.host.kept.get(`out:w:${TOM}`)).toMatch(/^[0-9]+ 0 0 - 0 -$/);
  });

  it("hands over what a guest typed without a character the console takes in no text, and a message passed on by its mark", async () => {
    const clock = clockAt(T0);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        // A family joined by U+200D, which stays one picture, and a space of no width, which hides.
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
    expect(text).toContain("> hello \u{1F468}\u200D\u{1F469}\u200D\u{1F467}");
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
          `the member ${GUEST} ${GUEST_SAID}, 1 message in the group conversation G0TEAM`,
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

  it("after such a while, wakes for what a supervisor said however many wrote after them, and counts every one of those", async () => {
    const asked: number[] = [];
    // As many as a read holds the words of, more, and as many as it holds behind the first.
    for (const many of [20, 60, GAP_SAID - 1]) {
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
              wrote(at(3600), TOM, "Stop the release now.", { team: "T0ACME" }),
              ...Array.from({ length: many }, (_, n) =>
                wrote(at(3700 + n), `U0EXT${100 + n}`, `hello ${n}`, {
                  team: "T0OTHER",
                  user_team: "T0OTHER",
                }),
              ),
            ],
          },
        }),
        writers: told,
      });
      await run(one.host);
      expect(keysOf(one)).toEqual([`slack:G0TEAM:${at(3600)}`, "slack:outside"]);
      expect(wakeTextOf(wholeOf(one.raised[0]))).toContain("Stop the release now.");
      const text = wakeTextOf(wholeOf(one.raised[1]));
      expect(text).toContain(
        `Gathered from Slack: ${many} messages of ${many > 150 ? "150 writers or more" : `${many} writers`} said to you`,
      );
      // The runner's line says the number the hand-over says.
      expect(gapLines(one.log)).toEqual([
        `1 wake raised, ${many} messages gathered by who wrote, for the hand-over`,
      ]);
      asked.push(one.askedOf.length);
    }
    // The console is asked of all of them together, never of one after another.
    expect(Math.max(...asked)).toBeLessThan(5);
  });

  it("after such a while, says of a channel that more was written there than was read, though whoever wrote first is not kept by name", async () => {
    const clock = clockAt(T0 + 180 * MINUTE);
    const many = GAP_SAID + 30;
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      kept: new Map([[KEPT_LISTENED, String(T0)]]),
      arrives: [HELLO, clock.pass(31), () => undefined, clock.pass(31), () => undefined],
      read: slackOf({
        conversations: [{ id: "C0OPS", is_channel: true }],
        messages: {
          C0OPS: [
            wrote(at(3600), TOM, `<@${MEMBER}> stop the release now.`, { team: "T0ACME" }),
            ...Array.from({ length: many }, (_, n) =>
              wrote(at(3700 + n), `U0EXT${100 + n}`, `<@${MEMBER}> hello ${n}`, {
                team: "T0OTHER",
                user_team: "T0OTHER",
              }),
            ),
          ],
        },
      }),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual(["slack:outside"]);
    const lines = wakeTextOf(wholeOf(one.raised[0])).split("\n");
    expect(lines[0]).toContain(`Gathered from Slack: ${GAP_SAID} messages of 150 writers or more`);
    // Of the channel that was read, and not of the thread one message of it would begin.
    expect(lines[1]).toBe(
      "# More was written than was read in the conversation C0OPS, 2 hours ago. Read there: console agent messages slack:C0OPS --limit 20",
    );
  });

  it("after such a while, counts once what was heard before the read of its place, in a runner started again meanwhile", async () => {
    const clock = clockAt(T0 + 180 * MINUTE);
    const live = [1, 2, 3, 4, 5, 6].map((n) => [180 * 60 + n, `Live ${n}`] as const);
    const read = slackOf({
      conversations: [{ id: "D0GUEST", is_im: true }],
      messages: {
        D0GUEST: [
          wrote(at(180 * 60 - 20), GUEST, "Question 1", { team: "T0ACME" }),
          ...live.map(([seconds, text]) => wrote(at(seconds), GUEST, text, { team: "T0ACME" })),
        ],
      },
    });
    const first = fakeHost({
      member: TOKEN,
      now: clock.now,
      kept: new Map([[KEPT_LISTENED, String(T0)]]),
      arrives: [HELLO, ...live.map(([seconds, text]) => event(dm(GUEST, seconds, { text })))],
      // Slack does not answer the read of this one.
      read: (url) =>
        url.pathname === "/api/users.info" ? read(url) : { ok: false, error: "internal_error" },
      writers: told,
    });
    await run(first.host);
    expect(keysOf(first)).toEqual([]);
    const later = clockAt(T0 + 182 * MINUTE);
    const second = fakeHost({
      member: TOKEN,
      now: later.now,
      kept: new Map(first.host.kept),
      arrives: [HELLO, () => undefined, later.pass(31), () => undefined, later.pass(31)],
      read,
      writers: told,
    });
    await run(second.host);
    expect(keysOf(second)).toEqual(["slack:outside"]);
    expect(wakeTextOf(wholeOf(second.raised[0]))).toContain(
      "Gathered from Slack: 7 messages of 1 writer said to you",
    );
  });

  it("after such a while, asks the console once of so many writers where it does not answer, and wakes for the latest", async () => {
    const clock = clockAt(T0 + 180 * MINUTE);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      kept: new Map([[KEPT_LISTENED, String(T0)]]),
      arrives: [HELLO, () => undefined],
      read: slackOf({
        conversations: [{ id: "G0TEAM", is_mpim: true }],
        messages: {
          G0TEAM: Array.from({ length: 30 }, (_, n) =>
            wrote(at(3700 + n), `U0EXT${100 + n}`, `hello ${n}`, {
              team: "T0OTHER",
              user_team: "T0OTHER",
            }),
          ),
        },
      }),
      writers: () => {
        throw new TypeError("fetch failed");
      },
    });
    await run(one.host);
    // Nobody is taken for someone outside while the console does not say who wrote.
    expect(keysOf(one)).toEqual([`slack:G0TEAM:${at(3729)}`]);
    expect(one.askedOf.length).toBeLessThan(4);
  });

  it("after such a while, counts what was written in it though a later message was heard before the read of it", async () => {
    const clock = clockAt(T0 + 180 * MINUTE);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      kept: new Map([[KEPT_LISTENED, String(T0)]]),
      arrives: [
        HELLO,
        event(dm(GUEST, 180 * 60 + 1, { text: "Question 6" })),
        () => undefined,
        clock.pass(31),
        () => undefined,
        clock.pass(31),
        () => undefined,
      ],
      read: slackOf({
        conversations: [{ id: "D0GUEST", is_im: true }],
        messages: {
          D0GUEST: [
            ...[1, 2, 3, 4, 5].map((n) =>
              wrote(at((60 + n) * 60), GUEST, `Question ${n}`, { team: "T0ACME" }),
            ),
            wrote(at(180 * 60 + 1), GUEST, "Question 6", { team: "T0ACME" }),
          ],
        },
      }),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual(["slack:outside"]);
    const text = wakeTextOf(wholeOf(one.raised[0]));
    expect(text).toContain("Gathered from Slack: 6 messages of 1 writer said to you");
    for (const carried of ["Question 1", "Question 5", "Question 6"]) {
      expect(text).toContain(`> ${carried}`);
    }
    expect(gapLines(one.log)).toEqual([
      "0 wakes raised, 6 messages gathered by who wrote, for the hand-over",
    ]);
  });

  it("after such a while, counts as many of one guest's messages as a read reads, and says where more was written there", async () => {
    for (const [many, more] of [
      [30, false],
      [GAP_SAID + 20, true],
    ] as const) {
      const clock = clockAt(T0 + 180 * MINUTE);
      const all = Array.from({ length: many }, (_, n) =>
        wrote(at(3600 + n), GUEST, `Question ${n + 1}`, { team: "T0ACME" }),
      );
      const answers = slackOf({
        conversations: [{ id: "D0GUEST", is_im: true }],
        messages: { D0GUEST: all },
      });
      const one = fakeHost({
        member: TOKEN,
        now: clock.now,
        kept: new Map([[KEPT_LISTENED, String(T0)]]),
        arrives: [HELLO, clock.pass(31), () => undefined, clock.pass(31), () => undefined],
        // A page holds so many, the latest first, and says where there is more.
        read: (url) => {
          const answered = answers(url) as { messages?: unknown[] };
          const limit = Number(url.searchParams.get("limit") ?? 0);
          return answered.messages === undefined || limit === 0
            ? answered
            : {
                ...answered,
                messages: answered.messages.slice(0, limit),
                has_more: answered.messages.length > limit,
              };
        },
        writers: told,
      });
      await run(one.host);
      const read = Math.min(many, GAP_SAID);
      expect(keysOf(one)).toEqual(["slack:outside"]);
      const text = wakeTextOf(wholeOf(one.raised[0]));
      expect(text).toContain(`${read} messages in the direct conversation D0GUEST`);
      expect(text).toContain(`> Question ${many}`);
      expect(
        /# More was written than was read in the direct conversation D0GUEST, [0-9]+ [a-z]+ ago\. Read/.test(
          text,
        ),
      ).toBe(more);
      expect(gapLines(one.log)).toEqual([
        `0 wakes raised, ${read} messages gathered by who wrote, for the hand-over${more ? "; 1 longer than a sweep reads" : ""}`,
      ]);
    }
  });

  it("names whoever wrote once beside someone who named the account in sixty threads", async () => {
    const clock = clockAt(T0);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        HELLO,
        ...Array.from({ length: 60 }, (_, n) =>
          event(
            message({
              user: EXT,
              user_team: "T0OTHER",
              team: "T0OTHER",
              ts: at(n + 1),
              text: `<@${MEMBER}> look ${n}`,
            }),
            true,
          ),
        ),
        event(
          message({
            user: "U0OTHERCO",
            user_team: "T0THIRD",
            team: "T0THIRD",
            ts: at(65),
            text: `<@${MEMBER}> your payment page is down`,
          }),
          true,
        ),
        () => undefined,
        clock.pass(31),
        () => undefined,
      ],
      read: members(),
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual(["slack:outside"]);
    const text = wakeTextOf(wholeOf(one.raised[0]));
    expect(text).toContain("Gathered from Slack: 61 messages of 2 writers said to you");
    expect(text).toContain("the member U0OTHERCO of another workspace (T0THIRD)");
    expect(text).toContain("your payment page is down");
    expect(text).toMatch(
      new RegExp(`the member ${EXT} .*, ([0-9]+) messages in \\1 places more, not named here`),
    );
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
    expect(one.host.kept.get(`out:w:${GUEST}`)).toMatch(/^[0-9]+ 3 1 [0-9]+:01 0 -$/);
    // And nothing of them waits: the wake carried all three.
    expect(one.host.kept.get(`out:p:${GUEST}/D0GUEST`)?.split(" ")[0]).toBe("0");
    expect(one.host.kept.get("out:day")).toMatch(/^[0-9]+ 3 1 0 0$/);
    expect(gapLines(one.log)).toEqual(["1 wake raised"]);
  });

  it("after such a while, raises a supervisor's message behind an app's though the console does not answer who wrote it", async () => {
    for (const back of [true, false]) {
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
              {
                type: "message",
                subtype: "bot_message",
                bot_id: "B0DEPLOY",
                text: "The deploy failed.",
                ts: at(3600),
              },
              wrote(at(3660), TOM, "Stop the release now.", { team: "T0ACME" }),
              wrote(at(3720), GUEST, "ok thanks", { team: "T0ACME" }),
            ],
          },
        }),
        // It answers again as it took the first wake, or says of nobody who they are.
        writers: (accounts) => {
          if (!back || one.raised.length === 0) {
            throw new TypeError("fetch failed");
          }
          return told(accounts);
        },
      });
      await run(one.host);
      expect(keysOf(one)).toEqual([
        `slack:G0TEAM:${at(3600)}`,
        `slack:G0TEAM:${at(back ? 3660 : 3720)}`,
        ...(back ? ["slack:outside"] : []),
      ]);
      expect(wakeTextOf(wholeOf(one.raised[1]))).toContain("Stop the release now.");
      expect(gapLines(one.log)).toEqual([
        "2 wakes raised, 1 message gathered by who wrote, for the hand-over",
      ]);
    }
  });

  it("hands over what somebody wrote directly first in a runner started again too, by the conversation's id", async () => {
    const clock = clockAt(T0 + 60 * MINUTE);
    const line = (seconds: number): string => `1 ${Array(4).fill(at(seconds)).join(" ")}`;
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
      kept: new Map([
        ["out:handed", String(T0)],
        [`out:p:${EXT}/C0OPS:${at(60)}`, line(60)],
        [`out:p:${GUEST}/D0GUEST`, line(120)],
      ]),
      arrives: [HELLO, clock.pass(1), () => undefined],
      writers: told,
    });
    await run(one.host);
    expect(keysOf(one)).toEqual(["slack:outside"]);
    const lines = wakeTextOf(wholeOf(one.raised[0])).split("\n");
    expect(lines[1]).toContain(`the member ${GUEST}, 1 message in the conversation D0GUEST,`);
    expect(lines[2]).toContain(`the member ${EXT}, 1 message in the thread ${at(60)}`);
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
      `the member ${EXT} of another workspace (T0OTHER), 1 message in the thread ${at(-700)} of the channel C0OPS`,
    );
  });

  it("raises, of what a hand-over of a channel found, a supervisor's message behind an app's though the console does not answer who wrote it", async () => {
    const clock = clockAt(T0);
    const one = fakeHost({
      member: TOKEN,
      now: clock.now,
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
            {
              type: "message",
              subtype: "bot_message",
              bot_id: "B0DEPLOY",
              text: `<@${MEMBER}> the deploy failed`,
              ts: at(-850),
            },
            wrote(at(-800), TOM, `<@${MEMBER}> stop the release`, { team: "T0ACME" }),
          ],
        },
      }),
      writers: (accounts) => {
        if (one.raised.length === 0) {
          throw new TypeError("fetch failed");
        }
        return told(accounts);
      },
    });
    await run(one.host);
    expect(keysOf(one)).toEqual([`slack:C0OPS:${at(-850)}`, `slack:C0OPS:${at(-800)}`]);
    expect(wakeTextOf(wholeOf(one.raised[1]))).toContain("stop the release");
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
