import { describe, expect, it } from "vitest";
import { SLACK_APP_TOKEN, slack, slackWakeOf } from "./slack.js";
import {
  arrives,
  direct,
  fakeHost,
  MEMBER,
  message,
  missesFirst,
  payload,
  run,
  TOM,
  wholeOf,
} from "./testing/slack.js";
import type { RaisedWake, WakeListen } from "./types.js";

// The `slack` wake source: how it keeps its socket, what it raises of what arrives there, and
// which threads it follows. What it says, reads and gathers is in the files beside this one.

describe("the slack wake source", () => {
  it("asks for a connection with the app's token, acknowledges what arrives, and raises what is said to the agent", async () => {
    expect(SLACK_APP_TOKEN).toBe("slack.app_token");
    const at = fakeHost({
      token: "xapp-not-a-real-token",
      arrives: [
        { type: "hello", num_connections: 1, connection_info: { app_id: "A0WAKE" } },
        { type: "events_api", envelope_id: "e-1", payload: payload(message()) },
        // Talk that names nobody is acknowledged, and wakes nobody.
        { type: "events_api", envelope_id: "e-2", payload: payload(message({ text: "Noon." })) },
        "not json at all",
        ["no", "envelope"],
        { type: "events_api", envelope_id: 7 },
        { type: "interactive", envelope_id: "e-3", payload: {} },
        { type: "disconnect", reason: "refresh_requested" },
        { type: "events_api", envelope_id: "e-4", payload: payload(message()) },
      ],
    });
    await run(at.host);
    const opened = {
      url: "https://slack.com/api/apps.connections.open",
      method: "POST",
      headers: {
        authorization: "Bearer xapp-not-a-real-token",
        "content-type": "application/x-www-form-urlencoded",
      },
    };
    // Asked for a new connection in the place of one, it opens it, a moment later.
    expect(at.asked).toEqual([opened, opened]);
    expect(at.sockets).toEqual([
      "wss://wss.slack.com/link/?ticket=1",
      "wss://wss.slack.com/link/?ticket=1",
    ]);
    expect(at.waited).toEqual([5000, 1000]);
    // Every envelope is acknowledged by its id, before the disconnect ends the connection.
    expect(at.sent.map((text) => JSON.parse(text))).toEqual([
      { envelope_id: "e-1" },
      { envelope_id: "e-2" },
      { envelope_id: "e-3" },
    ]);
    expect(at.raised.map((wake) => wake.key)).toEqual(["slack:C0OPS:1762800000.000100"]);
    expect(at.closed()).toBeGreaterThan(0);
    // Its line says that it is connected, and nothing of what was said.
    expect(at.log).toEqual([
      "the slack wake source is connected",
      "the slack wake source is connected",
    ]);
    // How it stands is said for the account's page (ADR-0144).
    expect(at.stood).toEqual(["connected", "waiting", "connected"]);
    expect(JSON.stringify(at.log)).not.toContain("xapp-");
  });

  it("raises a reply in a thread the account follows by its own word, and none once it let the thread go (ADR-0190)", async () => {
    const reply = (ts: string, thread: string) =>
      payload(message({ channel: "C0ELSE", text: "And the notes?", ts, thread_ts: thread }));
    const FOLLOWED = "1762800000.000100";
    // Asked at every event: the account says where it listens while the source runs.
    let listens: WakeListen[] = [{ conversation: "C0ELSE", thread: FOLLOWED, off: false, at: 1 }];
    const asked: number[] = [];
    const at = fakeHost({
      token: "xapp-not-a-real-token",
      listens: () => {
        asked.push(listens.length);
        const now = listens;
        // Let go after the second event was heard.
        if (asked.length === 2) {
          listens = [{ conversation: "C0ELSE", thread: FOLLOWED, off: true, at: 2 }];
        }
        return now;
      },
      arrives: arrives(
        reply("1762800060.000100", FOLLOWED),
        // Another thread of the same channel is none of it, and neither is the channel itself.
        reply("1762800120.000100", "1762700000.000100"),
        reply("1762800180.000100", FOLLOWED),
      ),
    });
    await run(at.host);
    expect(asked).toHaveLength(3);
    expect(at.raised.map((wake) => wake.key)).toEqual([`slack:C0ELSE:${FOLLOWED}`]);
    // A message outside the thread wakes nobody by the following; an app's post in the thread
    // wakes as anyone's reply does (ADR-0191).
    const following = [{ conversation: "C0ELSE", thread: FOLLOWED, off: false, at: 1 }];
    expect(
      slackWakeOf(payload(message({ channel: "C0ELSE", text: "Lunch?" })), following),
    ).toBeUndefined();
    expect(
      slackWakeOf(
        payload(
          message({
            channel: "C0ELSE",
            text: "Build 14 passed.",
            ts: "1762800240.000100",
            thread_ts: FOLLOWED,
            user: undefined,
            subtype: "bot_message",
            bot_id: "B0BUILD",
          }),
        ),
        following,
      )?.parts[0],
    ).toEqual({
      says: `A reply in a thread you follow in the channel C0ELSE at Slack, from an app (B0BUILD), in the thread ${FOLLOWED} (let it go: console agent listen slack:C0ELSE:${FOLLOWED} --off)`,
    });
  });

  it("follows a thread by itself where the account began it, answered in it or was named in it (ADR-0191)", async () => {
    const BEGUN = "1762800000.000100";
    const NAMED = "1762801000.000100";
    const ANSWERED = "1762802000.000100";
    const said = (over: Record<string, unknown>, member: string | null = MEMBER) =>
      payload(message({ channel: "C0ELSE", text: "And the notes?", ...over }), member);
    const mine = { user: MEMBER, bot_id: "B0MIRA" };
    const kept = new Map<string, string>();
    const events = [
      // Its own message outside any thread begins one: a reply to it wakes the agent.
      said({ ...mine, text: "The notes are up.", ts: BEGUN }),
      said({ ts: "1762800060.000100", thread_ts: BEGUN }),
      // Named in a thread, it follows it: the next reply there names nobody, and wakes it.
      said({ text: `<@${MEMBER}> see this`, ts: "1762801060.000100", thread_ts: NAMED }),
      said({ ts: "1762801120.000100", thread_ts: NAMED }),
      // A thread it has no part in wakes it by nothing, until it answers there: then whoever
      // replies does, another agent account as a person.
      said({ ts: "1762802060.000100", thread_ts: ANSWERED }),
      said({ ...mine, text: "On it.", ts: "1762802120.000100", thread_ts: ANSWERED }),
      said({ user: "U0ERATO", bot_id: "B0ERATO", ts: "1762802180.000100", thread_ts: ANSWERED }),
      // What is written in the channel itself is no reply, and wakes nobody there.
      said({ ts: "1762803000.000100" }),
      // Nothing is kept of a direct conversation, where everything wakes, nor of a message whose
      // event does not say which member it was delivered for: it cannot be told to be its own.
      payload(direct({ ...mine, ts: "1762803100.000100" })),
      said({ ...mine, ts: "1762803200.000100" }, null),
      // An edit of its own message is no message of its own.
      said({ ...mine, subtype: "message_changed", ts: "1762803300.000100" }),
    ];
    const at = fakeHost({
      token: "xapp-not-a-real-token",
      kept,
      arrives: arrives(...events),
    });
    await run(at.host);
    expect(at.sent).toHaveLength(events.length);
    expect(at.raised.map((wake) => wake.key)).toEqual([
      `slack:C0ELSE:${BEGUN}`,
      `slack:C0ELSE:${NAMED}`,
      `slack:C0ELSE:${NAMED}`,
      `slack:C0ELSE:${ANSWERED}`,
    ]);
    // The line says why it woke, with the line that lets the thread go; a mention is said as one.
    const first = (wake: RaisedWake | undefined) => wholeOf(wake)[0];
    expect(first(at.raised[0])).toEqual({
      says: `A reply in a thread you follow in the channel C0ELSE at Slack, from the member U0TOM, in the thread ${BEGUN} (let it go: console agent listen slack:C0ELSE:${BEGUN} --off)`,
    });
    expect(first(at.raised[1])).toEqual({
      says: `A mention in the channel C0ELSE at Slack, from the member U0TOM, in the thread ${NAMED}`,
    });
    // Kept by the thread, with the moment of the message that had the account follow it, and
    // nothing of what was said.
    expect([...kept].filter(([name]) => name.startsWith("followed:"))).toEqual([
      [`followed:C0ELSE:${BEGUN}`, BEGUN],
      [`followed:C0ELSE:${NAMED}`, "1762801060.000100"],
      [`followed:C0ELSE:${ANSWERED}`, "1762802120.000100"],
    ]);
    // Let go by the account's word (ADR-0190), a thread is followed no more by what was before
    // that word, and again by what the account does there or is called to there after it.
    const letGo = [{ conversation: "C0ELSE", thread: BEGUN, off: true, at: 1_762_800_100_000 }];
    const reply = said({ ts: "1762800200.000100", thread_ts: BEGUN });
    expect(slackWakeOf(reply, [], kept)).toBeDefined();
    expect(slackWakeOf(reply, letGo, kept)).toBeUndefined();
    expect(
      slackWakeOf(reply, letGo, new Map([[`followed:C0ELSE:${BEGUN}`, "1762800150.000100"]])),
    ).toBeDefined();
    // What is kept is compared as a moment of the messenger's, or not at all.
    for (const none of ["Infinity", "1e99", "", "soon", "1762800000"]) {
      expect(
        slackWakeOf(reply, [], new Map([[`followed:C0ELSE:${BEGUN}`, none]])),
        none,
      ).toBeUndefined();
    }
  });

  it("keeps a thread it follows while it is heard in it, whatever else it keeps since (ADR-0191)", async () => {
    // The names kept are the latest so many, and a thread followed was kept as of the day the
    // account wrote there: a thread still answered was let go for the wakes raised since, the
    // one raised by following it among them, and its next reply woke nobody.
    const THREAD = "1762800000.000100";
    const kept = new Map<string, string>([
      [`followed:C0ELSE:${THREAD}`, THREAD],
      ...Array.from(
        { length: 1999 },
        (_, index) => [`carried:C0OLD:${index}.1`, "woke"] as [string, string],
      ),
    ]);
    const reply = (ts: string) =>
      payload(message({ channel: "C0ELSE", text: "And the notes?", ts, thread_ts: THREAD }));
    const at = fakeHost({
      token: "xapp-not-a-real-token",
      kept,
      arrives: arrives(reply("1762800060.000100"), reply("1762800120.000100")),
    });
    await run(at.host);
    expect(at.raised.map((wake) => wake.key)).toEqual([
      `slack:C0ELSE:${THREAD}`,
      `slack:C0ELSE:${THREAD}`,
    ]);
    // With the moment it was followed from, which the account's word to let it go is held to.
    expect(kept.get(`followed:C0ELSE:${THREAD}`)).toBe(THREAD);
    expect(kept.size).toBeLessThanOrEqual(2000);
    expect(slackWakeOf(reply("1762800180.000100"), [], kept)).toBeDefined();
  });

  it("tells the agent that it was added to a channel, by whom and what wakes it there, once, and tells nobody else (ADR-0191)", async () => {
    /** A member joining a channel, as the messenger's event says it. */
    const joined = (over: Record<string, unknown> = {}) => ({
      ...payload({
        type: "member_joined_channel",
        user: MEMBER,
        channel: "C0NEW",
        channel_type: "C",
        team: "T0ACME",
        inviter: TOM,
        event_ts: "1762800300.000100",
        ...over,
      }),
      is_ext_shared_channel: false,
    });
    /** The message a channel shows of a joining, which arrives with the channel's messages. */
    const shown = (over: Record<string, unknown> = {}) =>
      payload(
        message({
          subtype: "channel_join",
          channel: "C0NEW",
          user: MEMBER,
          inviter: TOM,
          text: `<@${MEMBER}> has joined the channel`,
          ts: "1762800300.000200",
          ...over,
        }),
      );
    const events = [
      joined(),
      // The same joining said the other way, and said again: the agent is told once.
      shown(),
      joined(),
      // Another member's joining is not the agent's. And what the agent did itself it knows:
      // joined by itself, or added by nobody an id names.
      joined({ user: "U0NOOR" }),
      joined({ channel: "C0SELF", inviter: undefined }),
      joined({ channel: "C0SELF", inviter: "" }),
      joined({ channel: "C0SELF", inviter: MEMBER }),
      joined({ channel: "C0SELF", inviter: `<@${TOM}>` }),
      joined({ channel: "C0SELF", inviter: 42 }),
      joined({ channel: "C0SELF", inviter: { id: TOM } }),
      // Where the messenger sends the message alone, that tells it.
      shown({ channel: "G0PLAN", channel_type: "group", ts: "1762800400.000100" }),
      // Without a moment of its own, the event's is the second it was sent in.
      joined({ channel: "C0LATE", event_ts: undefined }),
      joined({ channel: "C0ODD", event_ts: "soon" }),
      // Where the event does not say which member it was delivered for, nobody is told.
      { ...joined({ channel: "C0WHO" }), authorizations: [] },
      // A channel shared with another organization is said to be one.
      { ...joined({ channel: "C0EXT" }), is_ext_shared_channel: true },
      // Added again later, it is told again.
      joined({ event_ts: "1762809999.000100" }),
    ];
    const kept = new Map<string, string>();
    const at = fakeHost({
      token: "xapp-not-a-real-token",
      member: "xoxp-not-a-real-token",
      kept,
      writers: (accounts) =>
        accounts.map((one) => ({
          ...one,
          told: true,
          member: { login: "tom", kind: "person", supervisor: true, line: "manager" },
        })),
      arrives: arrives(...events),
    });
    await run(at.host);
    expect(at.sent).toHaveLength(events.length);
    const told = (channel: string, by: string, shared = "") => ({
      key: `slack:${channel}`,
      parts: [
        { says: `You were added to the ${shared}channel ${channel} at Slack by ${by}` },
        {
          says: `There a mention of you, a call of everyone and a reply in a thread you follow wake you; what else is written there you are handed gathered, with every other conversation you are in, about once an hour. Leave it out of that: console agent listen slack:${channel} --off. What is said there: console agent messages slack:${channel}`,
        },
      ],
    });
    const manager = "the member U0TOM (@tom in the console, a supervisor of yours: your manager)";
    expect(at.raised).toEqual([
      told("C0NEW", manager),
      // Of whoever added it the console is asked only where the event says whose workspace
      // the account is of: elsewhere the line names the account, and no more.
      told("G0PLAN", "the member U0TOM"),
      told("C0LATE", manager),
      told("C0ODD", manager),
      told("C0EXT", "the member U0TOM", "externally shared "),
      told("C0NEW", manager),
    ]);
    expect(at.askedOf).toEqual(
      Array.from({ length: 4 }, () => [{ workspace: "T0ACME", account: TOM }]),
    );
    // Kept by the channel, with the moment of the joining it told of.
    expect(Object.fromEntries(kept)).toEqual({
      "joined:C0NEW": "1762809999.000100",
      "joined:G0PLAN": "1762800400.000100",
      "joined:C0LATE": "1762800000.000000",
      "joined:C0ODD": "1762800000.000000",
      "joined:C0EXT": "1762800300.000100",
    });
    // A joining wakes nobody as a message does: said without the source, it is no wake.
    expect(slackWakeOf(joined())).toBeUndefined();
    expect(slackWakeOf(shown())).toBeUndefined();
    // Where the console did not take the wake, nothing is kept of it.
    const refused = fakeHost({
      token: "xapp-not-a-real-token",
      takes: () => false,
      arrives: arrives(joined()),
    });
    await run(refused.host);
    expect(refused.raised).toHaveLength(1);
    expect([...refused.host.kept]).toEqual([]);
    // The interval is said as the desk has it (ADR-0216), never shorter than the least.
    for (const [every, words] of [
      [30 * 60_000, "about every 30 minutes"],
      [120 * 60_000, "about every 2 hours"],
      [60_000, "about every 15 minutes"],
    ] as const) {
      const desk = fakeHost({
        token: "xapp-not-a-real-token",
        member: "xoxp-not-a-real-token",
        every,
        arrives: arrives(joined()),
      });
      await run(desk.host);
      expect(desk.raised[0]).toMatchObject({
        parts: [
          {},
          { says: expect.stringContaining(`with every other conversation you are in, ${words}.`) },
        ],
      });
    }
    // Where the account keeps no token to read with, nothing is gathered, and the line says so.
    const unread = fakeHost({
      token: "xapp-not-a-real-token",
      arrives: arrives(joined()),
    });
    await run(unread.host);
    expect(unread.raised[0]).toMatchObject({
      parts: [
        {},
        {
          says: "There a mention of you, a call of everyone and a reply in a thread you follow wake you. What else is written there reaches you gathered once your store keeps slack.user_token, your member's own token, to read it with: the skill running-an-agent says how (references/slack-app.md)",
        },
      ],
    });
  });

  it.for([
    ["a message", payload(message()), "slack:C0OPS:1762800000.000100"],
    [
      "that it was added to a channel",
      payload({
        type: "member_joined_channel",
        user: MEMBER,
        channel: "C0NEW",
        channel_type: "C",
        team: "T0ACME",
        inviter: TOM,
        event_ts: "1762800300.000100",
      }),
      "slack:C0NEW",
    ],
  ] as const)(
    "raises %s again where the console could not be told of it, and once where it was, and says why by the error's name alone",
    async ([, event, key]) => {
      const [first, second, third] = arrives(event, event, event);
      const at = fakeHost({
        token: "xapp-not-a-real-token",
        takes: missesFirst,
        // Each once the one before it is done with, as the messenger sends an event again.
        arrives: [first, () => undefined, second, () => undefined, third],
      });
      await run(at.host);
      expect(at.sent).toHaveLength(3);
      expect(at.raised.map((wake) => wake.key)).toEqual([key, key]);
      expect(at.log).toContain("a wake from slack was not raised (TypeError)");
      expect(at.log.join("\n")).not.toContain("hunter2");
    },
  );

  it("names a place as its wakes' keys do, for the account's own word of where it listens (ADR-0190)", () => {
    expect(slack.place?.("C0OPS")).toEqual({ conversation: "C0OPS" });
    expect(slack.place?.("C0OPS:1762800000.000100")).toEqual({
      conversation: "C0OPS",
      thread: "1762800000.000100",
    });
    // A name is listened to by nobody, and neither is anything a key would not spell.
    for (const none of [
      "",
      "#ops",
      "ops",
      "c0ops",
      "C0OPS:",
      "C0OPS:yesterday",
      "C0OPS:1762800000.000100:1",
      "C0OPS\nC0ELSE",
      " C0OPS",
      `C${"0".repeat(40)}`,
      "C0OPS:1762800000.000100\n",
    ]) {
      expect(slack.place?.(none), JSON.stringify(none)).toBeUndefined();
    }
  });

  it("raises nothing for what is written in a channel to nobody by name, whatever the account said of listening there (ADR-0216)", async () => {
    const talk = (channel: string) => payload(message({ channel, text: "Shipping at noon." }));
    const at = fakeHost({
      token: "xapp-not-a-real-token",
      member: "xoxp-not-a-real-token",
      channels: ["C0OPS"],
      arrives: arrives(talk("C0OPS"), talk("C0ELSE")),
    });
    await run(at.host);
    // Acknowledged, and nothing read or raised: a host that says no moment gathers nothing.
    expect(at.sent).toHaveLength(2);
    expect(at.raised).toEqual([]);
    expect(at.asked.map((one) => new URL(one.url).pathname)).toEqual([
      "/api/apps.connections.open",
    ]);
    expect([...at.host.kept.keys()]).toEqual([]);
  });

  it("waits where the account keeps no token for it, and asks nothing of the messenger", async () => {
    const at = fakeHost({ token: undefined });
    await run(at.host);
    expect(at.asked).toEqual([]);
    expect(at.sockets).toEqual([]);
    expect(at.waited).toEqual([5 * 60_000]);
    expect(at.log).toEqual([
      "the slack wake source finds no slack.app_token in the account's store",
    ]);
    expect(at.stood).toEqual(["waiting: no slack.app_token in the account's store"]);
  });

  it("ends with the messenger's word when no connection is opened, and opens no address that is not the messenger's", async () => {
    const refused = fakeHost({ token: "xapp-x", opened: { ok: false, error: "invalid_auth" } });
    await expect(run(refused.host)).rejects.toMatchObject({ name: "slack.invalid_auth" });
    const odd = fakeHost({ token: "xapp-x", opened: { ok: false, error: "<b>Nope</b>" } });
    await expect(run(odd.host)).rejects.toMatchObject({ name: "slack.refused" });
    // Refused with no word of why, or opened with no address: there is nothing to connect to.
    for (const opened of [{ ok: false }, { ok: true }]) {
      const silent = fakeHost({ token: "xapp-x", opened });
      await expect(run(silent.host)).rejects.toMatchObject({ name: "slack.no_address" });
    }
    const unreadable = fakeHost({ token: "xapp-x", opened: "<html>" });
    await expect(run(unreadable.host)).rejects.toMatchObject({ name: "slack.unreadable" });
    for (const url of [
      "wss://wss.slack.com.attacker.example/link",
      "ws://wss.slack.com/link",
      "https://slack.com/link",
      "wss://notslack.com/link",
      "not an address",
    ]) {
      const foreign = fakeHost({ token: "xapp-x", opened: { ok: true, url } });
      await expect(run(foreign.host), url).rejects.toMatchObject({ name: "slack.foreign_address" });
      expect(foreign.sockets).toEqual([]);
    }
  });
});
