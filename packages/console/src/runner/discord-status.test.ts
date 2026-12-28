import { describe, expect, it } from "vitest";
import { discordGateway } from "./discord-gateway.js";
import { discordClient } from "./discord-rest.js";
import {
  DISCORD_TYPING_MOST_MS,
  discordPresenceOf,
  discordShowsAgain,
  discordTypingOf,
  showDiscordStatus,
} from "./discord-status.js";
import {
  CHANNEL,
  DIRECT,
  dispatch,
  fakeDiscord,
  hello,
  ready,
  THREAD,
  TOKEN,
} from "./testing/discord.js";
import type { AgentStatus, WakeSource } from "./types.js";

// Discord's side is the test's own: a connection that takes what it is sent, and answers to
// the call for the typing sign as its documentation describes them. Nothing calls Discord.

type Options = Parameters<NonNullable<WakeSource["show"]>>[2];

/** A machine that listens at Discord, begun as the source begins a connection. */
function listening(over: Parameters<typeof fakeDiscord>[0] = {}) {
  const machine = fakeDiscord(over);
  const stop = new AbortController();
  const client = discordClient(machine.host, TOKEN);
  const ended = discordGateway(machine.host, TOKEN, {
    client,
    signal: stop.signal,
    random: () => 0.5,
    presence: () => discordPresenceOf(machine.kept),
    resumed: () => discordShowsAgain(machine.kept),
    event: () => {},
  });
  const options = (more: Partial<Options> = {}): Options => ({
    words: {},
    now: machine.now,
    time: () => "05:40",
    signal: stop.signal,
    ...more,
  });
  return {
    ...machine,
    stop,
    /** The calls the source listens with. */
    client,
    options,
    show: (status: AgentStatus, more: Partial<Options> = {}) =>
      showDiscordStatus(machine.host, status, options(more)),
    /** The words of every presence sent on the socket opened last, none as the empty text. */
    presences: (): string[] =>
      machine
        .socket()
        .sent.filter((frame) => frame.op === 3)
        .map((frame) => {
          const d = frame.d as { activities: { state?: string }[] };
          return d.activities[0]?.state ?? "";
        }),
    /** The channels the typing sign was asked for, in order. */
    typed: (): string[] =>
      machine.asked
        .filter((one) => one.method === "POST" && one.path.endsWith("/typing"))
        .map((one) => one.path.split("/")[2] ?? ""),
    end: async () => {
      stop.abort();
      await ended;
    },
  };
}

/** One whose session stands. */
async function connected(over: Parameters<typeof fakeDiscord>[0] = {}) {
  const t = listening(over);
  await t.settle();
  t.socket().say(hello());
  t.socket().say(ready());
  await t.settle();
  return t;
}

describe("showDiscordStatus: the words beside the bot's name", () => {
  it("shows each state with the source's words, and nothing for an agent with nothing to show", async () => {
    const t = await connected();
    await t.show({ state: "thinking" });
    await t.show({ state: "working" });
    await t.show({ state: "limited" });
    await t.show({ state: "idle" });
    expect(t.presences()).toEqual([
      "💭 Thinking",
      "🛠\ufe0f Working · a bit slow to reply",
      "🪫 Recharging",
      "",
    ]);
    expect(t.socket().sent.at(-1)).toEqual({
      op: 3,
      d: { since: null, activities: [], status: "online", afk: false },
    });
    expect(t.socket().sent.at(-2)).toEqual({
      op: 3,
      d: {
        since: null,
        activities: [{ type: 4, name: "Custom Status", state: "🪫 Recharging" }],
        status: "online",
        afk: false,
      },
    });
    await t.end();
  });

  it("says when the agent is back, where the product named the moment", async () => {
    const t = await connected();
    await t.show({ state: "limited", until: t.now() + 60 * 60_000 });
    expect(t.presences()).toEqual(["🪫 Recharging · back at 05:40"]);
    // A moment that is past is none to say.
    await t.show({ state: "limited", until: t.now() - 1 });
    expect(t.presences()).toEqual(["🪫 Recharging · back at 05:40", "🪫 Recharging"]);
    await t.end();
  });

  it("speaks the workspace's language where the package does", async () => {
    for (const language of ["ko", "ko-KR", "KO"]) {
      const t = await connected();
      await t.show({ state: "thinking" }, { language });
      await t.show({ state: "limited", until: t.now() + 60_000 }, { language });
      expect(t.presences(), language).toEqual(["💭 생각 중", "🪫 충전 중 · 05:40에 돌아와요"]);
      await t.end();
    }
    const t = await connected();
    await t.show({ state: "thinking" }, { language: "fr" });
    expect(t.presences()).toEqual(["💭 Thinking"]);
    await t.end();
  });

  it("shows the desk's words, behind the desk's emoji as a character and in no field of its own", async () => {
    const t = await connected();
    const words = {
      thinking: { emoji: ":brain:", text: "Reading" },
      working: { emoji: ":hammer:" },
      limited: { emoji: ":zzz:", text: "Out", back: "until {time}" },
    };
    await t.show({ state: "thinking" }, { words });
    await t.show({ state: "working" }, { words });
    await t.show({ state: "limited", until: t.now() + 60_000 }, { words });
    expect(t.presences()).toEqual([
      "🧠 Reading",
      "🔨 Working · a bit slow to reply",
      "💤 Out · until 05:40",
    ]);
    expect(JSON.stringify(t.socket().sent)).not.toContain(":brain:");
    expect(JSON.stringify(t.socket().sent)).not.toContain("emoji");
    await t.end();
  });

  it("shows the source's emoji for a name it does not know, and none before words that begin with one", async () => {
    const t = await connected();
    for (const words of [
      { thinking: { emoji: ":our_own_logo:" } },
      { thinking: { emoji: ":constructor:", text: "Reading" } },
      { thinking: { emoji: ":brain:", text: "🛠\ufe0f Reading" } },
      { thinking: { text: "🇰🇷 Reading" } },
    ]) {
      await t.show({ state: "thinking" }, { words });
    }
    expect(t.presences()).toEqual(["💭 Thinking", "💭 Reading", "🛠\ufe0f Reading", "🇰🇷 Reading"]);
    await t.end();
  });

  it("holds the words to one line of what a status holds", async () => {
    const t = await connected();
    await t.show(
      { state: "thinking" },
      { words: { thinking: { text: `  line one\nline two\u0000\u202e\t${"x".repeat(200)}` } } },
    );
    const [words] = t.presences();
    expect(words).toBe(`line oneline two${"x".repeat(84)}`);
    expect([...(words ?? "")]).toHaveLength(100);
    // The moment is left out where the two together are more than a status holds, and the emoji.
    for (const [length, shown] of [
      [95, `🪫 ${"y".repeat(95)}`],
      [99, "y".repeat(99)],
    ] as const) {
      await t.show(
        { state: "limited", until: t.now() + 60_000 },
        { words: { limited: { text: "y".repeat(length) } } },
      );
      expect(t.presences().at(-1)).toBe(shown);
    }
    // Words that come to nothing show nothing.
    await t.show({ state: "working" }, { words: { working: { text: " \n " } } });
    expect(t.presences().at(-1)).toBe("");
    await t.end();
  });

  it("sends nothing for what is shown already", async () => {
    const t = await connected();
    await t.show({ state: "idle" });
    expect(t.presences()).toEqual([]);
    await t.show({ state: "thinking" });
    await t.show({ state: "thinking" });
    await t.show({ state: "thinking" });
    expect(t.presences()).toEqual(["💭 Thinking"]);
    await t.end();
  });

  it("sends a few within twenty seconds, and then the latest of what was said", async () => {
    const t = await connected();
    await t.show({ state: "thinking" });
    await t.show({ state: "working" });
    await t.show({ state: "idle" });
    await t.show({ state: "thinking" });
    expect(t.presences()).toHaveLength(4);
    // What is said from here waits for its turn, and what was said meanwhile is never sent.
    const waiting = [
      t.show({ state: "working" }),
      t.show({ state: "limited" }),
      t.show({ state: "idle" }),
      t.show({ state: "limited" }),
    ];
    await t.pass(19_999);
    expect(t.presences()).toHaveLength(4);
    await t.pass(1);
    await Promise.all(waiting);
    expect(t.presences()).toEqual([
      "💭 Thinking",
      "🛠\ufe0f Working · a bit slow to reply",
      "",
      "💭 Thinking",
      "🪫 Recharging",
    ]);
    await t.end();
  });

  it("sends nothing after a wait where what stands is what is to be shown again", async () => {
    const t = await connected();
    for (const state of ["thinking", "working", "thinking", "working"] as const) {
      await t.show({ state });
    }
    const waiting = [t.show({ state: "idle" }), t.show({ state: "working" })];
    await t.pass(20_000);
    await Promise.all(waiting);
    expect(t.presences()).toHaveLength(4);
    await t.end();
  });

  it("takes nothing back as the runner ends: the connection ends, and the presence with it", async () => {
    const t = await connected();
    await t.show({ state: "working" });
    await t.show({ state: "idle", last: true });
    expect(t.presences()).toEqual(["🛠\ufe0f Working · a bit slow to reply"]);
    await t.end();
  });

  it("sends nothing once the runner stopped", async () => {
    const t = await connected();
    await t.end();
    await t.show({ state: "working" });
    expect(t.presences()).toEqual([]);
    expect(t.log).not.toContain(
      "the discord wake source shows no status while it is not connected to Discord",
    );
  });
});

describe("showDiscordStatus: a connection that is not there, or is another", () => {
  it("shows nothing while the source is not connected, and says so once", async () => {
    const t = listening();
    await t.settle();
    await t.show({ state: "idle" });
    expect(t.log).toEqual([]);
    await t.show({ state: "thinking" });
    await t.show({ state: "working" });
    await t.show({ state: "working" });
    expect(t.log).toEqual([
      "the discord wake source shows no status while it is not connected to Discord",
    ]);
    // The connection begins with what is to be shown, and nothing more is sent for it.
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent[0]).toHaveProperty("d.presence", {
      since: null,
      activities: [
        { type: 4, name: "Custom Status", state: "🛠\ufe0f Working · a bit slow to reply" },
      ],
      status: "online",
      afk: false,
    });
    // Offered to Discord, and not yet shown: nothing says so before the session stands.
    await t.show({ state: "working" });
    expect(t.log).toHaveLength(1);
    t.socket().say(ready());
    await t.settle();
    await t.show({ state: "working" });
    await t.show({ state: "working" });
    expect(t.presences()).toEqual([]);
    expect(t.log).toEqual([
      "the discord wake source shows no status while it is not connected to Discord",
      "the discord wake source is connected",
      "the discord wake source shows the agent's status again",
    ]);
    await t.end();
  });

  it("takes no status for shown that Discord took no session with", async () => {
    const t = listening();
    await t.settle();
    await t.show({ state: "thinking" });
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent[0]).toHaveProperty("d.presence.activities.0.state", "💭 Thinking");
    // Discord takes the session not: nothing is shown, and nothing says that it is.
    t.socket().say({ op: 9, d: false });
    await t.settle();
    await t.show({ state: "thinking" });
    expect(t.log).toEqual([
      "the discord wake source shows no status while it is not connected to Discord",
      "the discord wake source's session was ended by Discord (9); it begins another",
    ]);
    // The next session is begun with it again, and once that stands it is shown.
    await t.pass(3000 + 2500);
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent[0]).toHaveProperty("d.presence.activities.0.state", "💭 Thinking");
    t.socket().say(ready());
    await t.settle();
    await t.show({ state: "thinking" });
    expect(t.presences()).toEqual([]);
    expect(t.log).toEqual([
      "the discord wake source shows no status while it is not connected to Discord",
      "the discord wake source's session was ended by Discord (9); it begins another",
      "the discord wake source is connected",
      "the discord wake source shows the agent's status again",
    ]);
    await t.end();
  });

  it("says once that nothing is shown while a connection is away, and once that it is again", async () => {
    const t = await connected();
    await t.show({ state: "thinking" });
    expect(t.presences()).toEqual(["💭 Thinking"]);
    t.socket().end(4000);
    await t.settle();
    await t.show({ state: "thinking" });
    await t.show({ state: "thinking" });
    await t.pass(3000);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 2));
    await t.settle();
    // Said again once the session was gone on with, and by nobody twice.
    expect(t.presences()).toEqual(["💭 Thinking"]);
    await t.show({ state: "thinking" });
    await t.show({ state: "thinking" });
    expect(t.presences()).toEqual(["💭 Thinking"]);
    expect(t.log).toEqual([
      "the discord wake source is connected",
      "the discord wake source's connection was closed (4000); it connects again",
      "the discord wake source shows no status while it is not connected to Discord",
      "the discord wake source is connected again, with what it missed",
      "the discord wake source shows the agent's status again",
    ]);
    await t.end();
  });

  it("shows on a session begun anew what that session was begun with, and sends it no second time", async () => {
    const t = await connected();
    await t.show({ state: "thinking" });
    t.socket().say({ op: 9, d: false });
    await t.settle();
    await t.show({ state: "working" });
    await t.pass(3000 + 2500);
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent[0]).toHaveProperty(
      "d.presence.activities.0.state",
      "🛠\ufe0f Working · a bit slow to reply",
    );
    t.socket().say(ready(1, { session_id: "session-two" }));
    await t.settle();
    await t.show({ state: "working" });
    expect(t.presences()).toEqual([]);
    // What the session was not begun with is sent over it.
    await t.show({ state: "idle" });
    expect(t.presences()).toEqual([""]);
    await t.end();
  });

  it("begins a connection with no words where the runner said nothing of the agent", async () => {
    const t = listening();
    expect(discordPresenceOf(t.kept)).toBeUndefined();
    expect(discordPresenceOf({})).toBeUndefined();
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent[0]).not.toHaveProperty("d.presence");
    await t.end();
  });

  it("begins one with the bot there and no words where the agent has nothing to show", async () => {
    const t = listening();
    await t.show({ state: "idle" });
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent[0]).toHaveProperty("d.presence", {
      since: null,
      activities: [],
      status: "online",
      afk: false,
    });
    await t.end();
  });

  it("says again what is to be shown once a session was gone on with", async () => {
    const t = await connected();
    await t.show({ state: "thinking" });
    t.socket().end(4000);
    await t.settle();
    // Meanwhile the agent has nothing to show, and no connection to say it over.
    await t.show({ state: "idle" });
    expect(t.log).not.toContain(
      "the discord wake source shows no status while it is not connected to Discord",
    );
    await t.pass(3000);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 2));
    await t.settle();
    // On the connection that goes on, the words are taken away.
    expect(t.presences()).toEqual([""]);
    await t.show({ state: "idle" });
    expect(t.presences()).toEqual([""]);
    await t.end();
  });

  it("says it again in the same count as every other: nothing before the twenty seconds allow it", async () => {
    const t = await connected();
    for (const state of ["thinking", "working", "thinking", "working"] as const) {
      await t.show({ state });
    }
    expect(t.presences()).toHaveLength(4);
    // The connection ends and the session is gone on with, three seconds on.
    t.socket().end(4000);
    await t.settle();
    await t.show({ state: "thinking" });
    await t.pass(3000);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 2));
    await t.settle();
    // Four were sent within the twenty seconds: the fifth waits for its turn, whatever opened the connection.
    expect(t.presences()).toEqual([]);
    await t.pass(16_999);
    expect(t.presences()).toEqual([]);
    // What the runner says meanwhile is not sent either, and the latest is when the turn comes.
    const said = t.show({ state: "limited" });
    await t.settle();
    expect(t.presences()).toEqual([]);
    await t.pass(1);
    await said;
    expect(t.presences()).toEqual(["🪫 Recharging"]);
    await t.end();
  });

  it("says nothing again where the runner never said how the agent stands, nor once it stopped", async () => {
    const quiet = await connected();
    quiet.socket().end(4000);
    await quiet.pass(3000);
    quiet.socket().say(hello());
    quiet.socket().say(dispatch("RESUMED", {}, 2));
    await quiet.settle();
    discordShowsAgain({});
    expect(quiet.presences()).toEqual([]);
    await quiet.end();

    const t = await connected();
    await t.show({ state: "thinking" });
    await t.end();
    discordShowsAgain(t.kept);
    await t.settle();
    expect(t.presences()).toEqual(["💭 Thinking"]);
  });

  it("keeps the status of two accounts apart", async () => {
    const one = await connected();
    const other = await connected();
    await one.show({ state: "thinking" });
    expect(one.presences()).toEqual(["💭 Thinking"]);
    expect(other.presences()).toEqual([]);
    await one.end();
    await other.end();
  });
});

describe("the sign that the bot types", () => {
  it("is sent where a message was heard, every few seconds, half a minute at the most", async () => {
    const t = await connected();
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    expect(t.typed()).toEqual([]);
    await t.show({ state: "thinking" });
    await t.settle();
    expect(t.typed()).toEqual([CHANNEL]);
    const asked = t.asked.at(-1);
    expect(asked).toMatchObject({ method: "POST", path: `/channels/${CHANNEL}/typing` });
    expect(asked?.headers.authorization).toBe(`Bot ${TOKEN}`);
    expect(asked?.body).toBeUndefined();
    await t.pass(7999);
    expect(t.typed()).toHaveLength(1);
    await t.pass(1);
    expect(t.typed()).toHaveLength(2);
    await t.pass(8000);
    expect(t.typed()).toHaveLength(3);
    // The last so that it stands no longer than the half minute, with a second for its way there.
    await t.pass(2999);
    expect(t.typed()).toHaveLength(3);
    await t.pass(1);
    expect(t.typed()).toHaveLength(4);
    await t.pass(DISCORD_TYPING_MOST_MS);
    expect(t.typed()).toHaveLength(4);
    expect(t.log).toEqual(["the discord wake source is connected"]);
    await t.end();
  });

  it("stands no longer than the half minute: a call that does not answer is given up at the moment its sign would", async () => {
    let silent = true;
    const t = await connected({
      rest: (asked) => (silent && asked.path.endsWith("/typing") ? { silent: true } : undefined),
    });
    const typing = discordTypingOf(t.kept);
    // Heard nineteen and a half seconds ago: a sign Discord takes within half a second stands in time.
    typing.said(CHANNEL, t.now() - 19_500);
    await t.show({ state: "thinking" });
    await t.settle();
    expect(t.typed()).toEqual([CHANNEL]);
    // While that call is under way nothing else is asked; half a second on, it is given up.
    silent = false;
    typing.said(THREAD, t.now());
    await t.pass(499);
    expect(t.typed()).toEqual([CHANNEL]);
    await t.pass(1);
    expect(t.typed()).toEqual([CHANNEL, THREAD]);
    // And the place is let go: no sign of it is asked late.
    await t.pass(8000);
    expect(t.typed()).toEqual([CHANNEL, THREAD, THREAD]);
    await t.end();
  });

  it("begins at once for a message heard while the agent thinks one over already", async () => {
    const t = await connected();
    await t.show({ state: "thinking" });
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    await t.settle();
    expect(t.typed()).toEqual([CHANNEL]);
    await t.pass(4000);
    discordTypingOf(t.kept).said(THREAD, t.now());
    await t.settle();
    expect(t.typed()).toEqual([CHANNEL, THREAD]);
    await t.pass(4000);
    expect(t.typed()).toEqual([CHANNEL, THREAD, CHANNEL]);
    await t.pass(4000);
    expect(t.typed()).toEqual([CHANNEL, THREAD, CHANNEL, THREAD]);
    await t.end();
  });

  it("counts the half minute anew from another message in the same place", async () => {
    const t = await connected();
    const typing = discordTypingOf(t.kept);
    typing.said(CHANNEL, t.now());
    await t.show({ state: "thinking" });
    await t.pass(15_000);
    expect(t.typed()).toHaveLength(2);
    typing.said(CHANNEL, t.now());
    await t.settle();
    expect(t.typed()).toHaveLength(3);
    await t.pass(20_000);
    expect(t.typed()).toHaveLength(6);
    await t.pass(DISCORD_TYPING_MOST_MS);
    expect(t.typed()).toHaveLength(6);
    await t.end();
  });

  it("ends with whatever else the runner says of the agent", async () => {
    for (const status of [
      { state: "working" },
      { state: "limited" },
      { state: "idle" },
      { state: "idle", last: true },
    ] as const) {
      const t = await connected();
      discordTypingOf(t.kept).said(CHANNEL, t.now());
      await t.show({ state: "thinking" });
      await t.pass(8000);
      expect(t.typed(), status.state).toHaveLength(2);
      await t.show(status);
      await t.pass(DISCORD_TYPING_MOST_MS);
      expect(t.typed(), status.state).toHaveLength(2);
      // And is not taken up again for what was heard before.
      await t.show({ state: "thinking" });
      await t.pass(1000);
      expect(t.typed(), status.state).toHaveLength(2);
      await t.end();
    }
  });

  it("is sent no more where the bot wrote", async () => {
    const t = await connected();
    const typing = discordTypingOf(t.kept);
    typing.said(CHANNEL, t.now());
    typing.said(DIRECT, t.now());
    await t.show({ state: "thinking" });
    await t.settle();
    expect(t.typed()).toEqual([CHANNEL, DIRECT]);
    typing.wrote(CHANNEL);
    await t.pass(8000);
    expect(t.typed()).toEqual([CHANNEL, DIRECT, DIRECT]);
    typing.wrote(DIRECT);
    typing.wrote("never said");
    await t.pass(DISCORD_TYPING_MOST_MS);
    expect(t.typed()).toHaveLength(3);
    await t.end();
  });

  it("is not sent for a message heard too long ago for it", async () => {
    const t = await connected();
    discordTypingOf(t.kept).said(CHANNEL, t.now() - 20_000);
    discordTypingOf(t.kept).said(DIRECT, t.now() - 25_000);
    // Past the moment its last sign was due at, and before the one a sign would stand too long from.
    discordTypingOf(t.kept).said(THREAD, t.now() - 19_999);
    await t.show({ state: "thinking" });
    await t.pass(DISCORD_TYPING_MOST_MS);
    expect(t.typed()).toEqual([THREAD]);
    await t.end();
  });

  it("is shown while the agent thinks, and not while it is only said to have been written to", async () => {
    const t = await connected();
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    await t.pass(5000);
    expect(t.typed()).toEqual([]);
    await t.show({ state: "idle" });
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    await t.pass(5000);
    expect(t.typed()).toEqual([]);
    await t.show({ state: "thinking" });
    await t.settle();
    expect(t.typed()).toEqual([CHANNEL]);
    await t.end();
  });

  it("lets a place go where Discord refuses the sign, and says nothing of it", async () => {
    for (const answer of [
      { status: 403, json: { message: "Missing Access", code: 50001 } },
      { status: 404, json: { message: "Unknown Channel", code: 10003 } },
    ]) {
      const t = await connected({
        rest: (asked) => (asked.path === `/channels/${CHANNEL}/typing` ? answer : undefined),
      });
      const typing = discordTypingOf(t.kept);
      typing.said(CHANNEL, t.now());
      typing.said(THREAD, t.now());
      await t.show({ state: "thinking" });
      await t.pass(8000);
      expect(t.typed()).toEqual([CHANNEL, THREAD, THREAD]);
      expect(t.log).toEqual(["the discord wake source is connected"]);
      await t.end();
    }
  });

  it("asks for no sign more with a token Discord refused, in any place", async () => {
    const t = await connected({
      rest: (asked) =>
        asked.path === `/channels/${CHANNEL}/typing`
          ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
          : undefined,
    });
    const typing = discordTypingOf(t.kept);
    typing.said(CHANNEL, t.now());
    typing.said(THREAD, t.now());
    await t.show({ state: "thinking" });
    await t.pass(DISCORD_TYPING_MOST_MS);
    // Both were asked at once; the calls ask nothing after what Discord answered the first.
    expect(t.typed()).toEqual([CHANNEL, THREAD]);
    expect(t.log).toEqual(["the discord wake source is connected"]);
    await t.end();
  });

  it("asks again at the next sign past a limit, a failure and an answer that never came", async () => {
    for (const answer of [
      { status: 429, json: { message: "slow down", retry_after: 1, global: false } },
      { status: 429, json: { message: "slow down", retry_after: 1, code: 20028 } },
      { status: 502, json: {} },
      { fails: true },
      { silent: true },
    ]) {
      let calls = 0;
      const t = await connected({
        rest: (asked) => {
          if (!asked.path.endsWith("/typing")) {
            return undefined;
          }
          calls += 1;
          return calls === 1 ? answer : undefined;
        },
      });
      discordTypingOf(t.kept).said(CHANNEL, t.now());
      await t.show({ state: "thinking" });
      await t.pass(8000);
      expect(t.typed(), JSON.stringify(answer)).toHaveLength(2);
      await t.pass(8000);
      expect(t.typed(), JSON.stringify(answer)).toHaveLength(3);
      expect(t.log).toEqual(["the discord wake source is connected"]);
      await t.end();
    }
  });

  it("asks nothing for what is no channel", async () => {
    const t = await connected();
    const typing = discordTypingOf(t.kept);
    for (const channel of [
      "",
      "general",
      "../../users/@me",
      `${CHANNEL}/messages`,
      `${CHANNEL}?x=1`,
      "7".repeat(21),
      `${CHANNEL}\n`,
    ]) {
      typing.said(channel, t.now());
    }
    typing.said(CHANNEL, Number.NaN);
    typing.said(CHANNEL, Number.POSITIVE_INFINITY);
    await t.show({ state: "thinking" });
    await t.pass(1000);
    expect(t.typed()).toEqual([]);
    await t.end();
  });

  it("is sent in the latest places only", async () => {
    const t = await connected();
    const typing = discordTypingOf(t.kept);
    const places = Array.from({ length: 25 }, (_, at) => String(700000000000001000n + BigInt(at)));
    for (const place of places) {
      typing.said(place, t.now());
    }
    await t.show({ state: "thinking" });
    await t.settle();
    expect(t.typed()).toEqual(places.slice(5));
    await t.end();
  });

  it("is asked for with the calls the source listens with: a limit Discord named to those holds it too", async () => {
    const t = await connected({
      rest: (asked) =>
        asked.path === "/users/@me"
          ? { status: 429, json: { message: "slow down", retry_after: 60, global: true } }
          : undefined,
    });
    // Discord tells whoever listens to leave the bot's calls alone for a minute.
    expect(await t.client.me({ until: t.stop.signal })).toMatchObject({ why: "ratelimited" });
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    await t.show({ state: "thinking" });
    await t.pass(DISCORD_TYPING_MOST_MS);
    expect(t.typed()).toEqual([]);
    await t.end();
  });

  it("is asked for with calls of its own where the source listens with none", async () => {
    const machine = fakeDiscord();
    const stop = new AbortController();
    const options: Options = {
      words: {},
      now: machine.now,
      time: () => "05:40",
      signal: stop.signal,
    };
    discordTypingOf(machine.kept).said(CHANNEL, machine.now());
    await showDiscordStatus(machine.host, { state: "thinking" }, options);
    await machine.settle();
    expect(machine.asked.map((one) => one.path)).toEqual([`/channels/${CHANNEL}/typing`]);
    expect(machine.asked[0]?.headers.authorization).toBe(`Bot ${TOKEN}`);
    stop.abort();
    await machine.settle();
  });

  it("is not sent by an account that keeps no token, nor where the runner shows no status", async () => {
    const none = fakeDiscord({ token: undefined });
    const stop = new AbortController();
    discordTypingOf(none.kept).said(CHANNEL, none.now());
    await showDiscordStatus(
      none.host,
      { state: "thinking" },
      { words: {}, now: none.now, time: () => "05:40", signal: stop.signal },
    );
    await none.pass(8000);
    expect(none.asked).toEqual([]);
    stop.abort();
    await none.settle();

    // `"status": false`: the runner says nothing, and nothing is carried out.
    const quiet = await connected();
    discordTypingOf(quiet.kept).said(CHANNEL, quiet.now());
    await quiet.pass(8000);
    expect(quiet.typed()).toEqual([]);
    expect(quiet.presences()).toEqual([]);
    await quiet.end();
  });

  it("ends with the runner", async () => {
    const t = await connected();
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    await t.show({ state: "thinking" });
    await t.settle();
    await t.end();
    await t.pass(DISCORD_TYPING_MOST_MS);
    expect(t.typed()).toEqual([CHANNEL]);
  });

  it("keeps the token out of every line", async () => {
    const t = await connected({
      rest: (asked) =>
        asked.path.endsWith("/typing")
          ? { status: 403, json: { message: `no: ${TOKEN}`, code: 50001 } }
          : undefined,
    });
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    await t.show({ state: "thinking" });
    await t.pass(1000);
    await t.end();
    expect(t.log.join("\n")).not.toContain(TOKEN);
    expect(t.stood.join("\n")).not.toContain(TOKEN);
    expect([...t.kept.values()].join("\n")).not.toContain(TOKEN);
  });
});
