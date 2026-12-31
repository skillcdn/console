import { getEventListeners } from "node:events";
import { describe, expect } from "vitest";
import { ApiError } from "../client.js";
import type { RestSignal } from "../schemas.js";
import { AT_A_CHAT, WITH_OUTSIDERS, wakeTextOf } from "./message.js";
import { it, type Over, ownClock, STARTED, sessionOf, sleep, until } from "./testing/runner.js";
import type { RaisedPart, WakeHost, WakeSource } from "./types.js";

// The runner itself: its heartbeat, its first session, what it hands over and how it is stopped
// and reset. What it does beside that is in the files `runner-*.test.ts`, one a subject.

ownClock();

/** A wake source at a chat, which raises a direct message of whoever a test says, somebody outside or not. */
function aChat() {
  const listening = Promise.withResolvers<WakeHost>();
  const source: WakeSource = {
    name: "chat",
    async run(host, signal) {
      host.stands("connected");
      listening.resolve(host);
      while (!signal.aborted) {
        await host.wait(60_000, signal);
      }
    },
  };
  const wake = async (key: string, who: string, outside?: boolean): Promise<boolean> => {
    const says = `A direct message at Chat, from the account 7 (${who})`;
    const line: RaisedPart = outside === undefined ? { says } : { says, outside };
    return (await listening.promise).raise({ key, parts: [line, { words: "Hello?" }] });
  };
  return { source, wake };
}

describe.concurrent("the runner", () => {
  it("says it is there, and listens from where the console's record stands", async ({ setup }) => {
    const { console } = setup({
      state: { delivered: 3, conversation: "c-0" },
      before: (at) => {
        at.says.delivered = 5;
      },
    });
    await until("the stream to be asked for", () => console.streams.length === 1);
    // The most either side has: a runner that lost its count goes on from the console's.
    expect(console.streams).toEqual([5]);
    expect(console.beats[0]).toEqual({
      state: "running",
      reason: "started",
      reasonAt: expect.stringMatching(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$/),
      delivered: 3,
      session: null,
      machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
      runner: "0.5.0",
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      offers: {
        models: ["opus", "sonnet"],
        efforts: ["low", "high"],
        steer: true,
        images: true,
        resume: true,
      },
      running: { model: null, effort: null },
      sources: [],
      usage: [],
      signIn: null,
    });
    // And again, while nothing happens.
    await until("a second heartbeat", () => console.beats.length >= 2);
  });

  it("says with the reason when it said it, a moment that moves with the reason under a state that stays", async ({
    setup,
  }) => {
    const began = Date.now();
    const { console, product } = setup();
    await until("the first heartbeat", () => console.beats.length >= 1);
    const first = Date.parse(console.beats[0]?.reasonAt ?? "");
    expect(first).toBeGreaterThanOrEqual(began);
    expect(first).toBeLessThanOrEqual(Date.now());
    // Said again as it was, heartbeat after heartbeat, while the reason stands.
    await until("a second heartbeat", () => console.beats.length >= 2);
    expect(console.beats.at(-1)).toMatchObject({
      reason: "started",
      reasonAt: console.beats[0]?.reasonAt,
    });
    // A reset under the state that stays: the agent runs on, and the reason is dated anew.
    await sleep(15);
    const reset = Date.now();
    console.signal({ kind: "reset", text: "Start over from the board." });
    await sessionOf(product);
    await until("the state", () => console.beats.at(-1)?.reason === "reset");
    const last = console.beats.at(-1);
    expect(last).toMatchObject({ state: "running", reason: "reset" });
    expect(Date.parse(last?.reasonAt ?? "")).toBeGreaterThanOrEqual(reset);
    expect(Date.parse(last?.reasonAt ?? "")).toBeGreaterThan(first);
  });

  it("begins a session when there is something to deliver, and hands it over under a header", async ({
    setup,
  }) => {
    const { console, saved, begun } = setup();
    const session = await begun("Hold the release.");
    expect(session.options).toEqual({
      cwd: "/home/mira/desk",
      env: {},
      model: null,
      effort: null,
      resume: undefined,
      // The browser of a desk that names none (ADR-0151).
      browser: "headless",
      // What the driver cuts a text it shows a part of with, and keeps the end of one with: the
      // runner's, which take the secrets out first.
      cut: expect.any(Function),
      cutEnd: expect.any(Function),
    });
    expect(console.begun).toEqual([
      {
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        model: null,
        effort: null,
        resumed: false,
        machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
      },
    ]);
    const [message] = session.sent;
    const mark = /^\[console ([a-z0-9]{6}) · session\]\n/.exec(message?.text ?? "")?.[1];
    expect(mark).toBeDefined();
    expect(message?.text).toContain(`carries the mark ${mark}`);
    expect(
      message?.text.endsWith(`[console ${mark} #1 · tell · Jane · 14:02]\nHold the release.`),
    ).toBe(true);
    expect(message).toMatchObject({ images: [], priority: "next" });

    // What the product does is reported in order, after what it was sent.
    session.emit(
      ...STARTED,
      { type: "event", kind: "assistant", text: "Held." },
      { type: "turn_completed" },
    );
    await until("the transcript", () => console.events().length === 4);
    // The record says where the turn ended, so that whoever reads it live knows the agent is done.
    expect(console.events()).toEqual([
      [1, "person", "Hold the release."],
      [2, "status", "The product started."],
      [3, "assistant", "Held."],
      [4, "status", "The turn completed."],
    ]);
    expect(console.kept.values().next().value?.[3]?.data).toEqual({ turn: "completed" });
    expect(console.kept.values().next().value?.[0]?.data).toEqual({
      signal: 1,
      kind: "tell",
      source: "person",
      key: null,
      by: "jane",
      agent: null,
    });
    // What it keeps for its own next start: the last signal delivered, and the conversation.
    await until("the state", () => saved.at(-1)?.conversation === "c-1");
    // And when that conversation began (ADR-0166), which is when this session did.
    expect(saved.at(-1)).toEqual({
      delivered: 1,
      conversation: "c-1",
      driver: "claude",
      began: expect.any(Number),
      // The version the product started as, and since when the agent is owed no word of it (ADR-0206).
      product: { started: "2.1.0", said: expect.any(Number), under: "0.5.0" },
    });
    await until("a heartbeat with the session", () =>
      console.beats.some(
        (beat) => beat.session !== null && beat.delivered === 1 && beat.running.model === "opus",
      ),
    );
  });

  it("goes on with the conversation kept for its own product, and begins a new one where it was another's", async ({
    setup,
  }) => {
    // Kept under the same driver: gone on with.
    const same = setup({ state: { delivered: 0, conversation: "c-0", driver: "claude" } });
    same.console.signal({ text: "Go on." });
    expect((await sessionOf(same.product)).options.resume).toBe("c-0");
    // Kept by a runner that did not say under which: taken as this one's.
    const unsaid = setup({ state: { delivered: 0, conversation: "c-0" } });
    unsaid.console.signal({ text: "Go on." });
    expect((await sessionOf(unsaid.product)).options.resume).toBe("c-0");
    // Kept under another product's driver, by a desk whose runner.json named it then: a
    // conversation is a product's own, and asking this one to go on with it fails every turn.
    const other = setup({ state: { delivered: 0, conversation: "t-9", driver: "codex" } });
    other.console.signal({ text: "Go on." });
    expect((await sessionOf(other.product)).options.resume).toBeUndefined();
    await until("the session", () => other.console.begun.length === 1);
    expect(other.console.begun[0]).toMatchObject({ resumed: false });
    expect(other.log).toContain(
      "the conversation kept was begun under the driver codex: a new one begins under claude",
    );
  });

  it("hands over what arrives together as one message, and says what a header is once a session", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "First." });
    console.signal({ kind: "wake", by: null, source: "board", key: "#412", text: "ready" });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("#1 · tell · Jane · 14:02]\nFirst.\n\n[console");
    expect(session.sent[0]?.text).toContain("#2 · wake · board: #412 · 14:02]\nready");
    session.emit(...STARTED, { type: "turn_completed" });
    console.signal({ text: "Second." });
    await until("the second message", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toMatch(
      /^\[console [a-z0-9]{6} #3 · tell · Jane · 14:02\]\nSecond\.$/,
    );
    // The record is sent beside the work, in its own time.
    await until("the wake on the record", () =>
      console.events().some((event) => event[1] === "wake"),
    );
    expect(console.begun).toHaveLength(1);
  });

  it("writes what a turn read and wrote on the status it ends with, where the product counted it (ADR-0233, ADR-0265)", async ({
    setup,
  }) => {
    const { console, begun } = setup();
    const session = await begun("First.");
    session.emit(...STARTED, {
      type: "turn_completed",
      tokens: { read: 86098, cached: 63140, written: 53, context: 43093 },
    });
    await until("the end of the turn", () => console.events().length === 3);
    console.signal({ text: "Second." });
    await until("the second message", () => session.sent.length === 2);
    session.emit({
      type: "turn_completed",
      tokens: { read: 12, cached: undefined, written: undefined, context: undefined },
    });
    await until("the end of the second", () => console.events().length === 5);
    // A product that counts nothing ends its turn as before.
    console.signal({ text: "Third." });
    await until("the third message", () => session.sent.length === 3);
    session.emit({ type: "turn_completed" });
    await until("the end of the third", () => console.events().length === 7);
    const facts = [...console.kept.values()]
      .flat()
      .filter((event) => event.kind === "status" && event.data?.turn === "completed")
      .map((event) => event.data);
    expect(facts).toEqual([
      { turn: "completed", read: 86098, cached: 63140, written: 53, context: 43093 },
      { turn: "completed", read: 12 },
      { turn: "completed" },
    ]);
  });

  it("stops the turn under way for an interrupt, and gives its words at once", async ({
    setup,
  }) => {
    const { console, begun } = setup();
    const session = await begun("A long task.");
    console.signal({ kind: "interrupt", text: "Stop that." });
    await until("the interrupt", () => session.sent.length === 2);
    expect(session.sent[1]).toMatchObject({ priority: "now" });
    expect(session.sent[1]?.text).toContain("#2 · interrupt · Jane · 14:02]\nStop that.");
    // With no turn under way there is nothing to stop: the words are read as a tell's are.
    session.emit({ type: "turn_completed" });
    await console.turnOver();
    console.signal({ kind: "interrupt", text: "Another word." });
    await until("the words", () => session.sent.length === 3);
    expect(session.sent[2]).toMatchObject({ priority: "next" });
  });

  it("gives the words of an interrupt where the turn could not be stopped, and says so", async ({
    setup,
  }) => {
    const { console, log, begun } = setup({
      driver: {
        onStart: (session) => {
          session.session.interrupt = async () => {
            throw new Error("EPIPE: hunter2");
          };
        },
      },
    });
    const session = await begun("A long task.");
    session.emit(...STARTED, { type: "taken" });
    await until("the count", () => console.says.delivered === 1);
    console.signal({ kind: "interrupt" });
    await until("it to be said", () => log.includes("the turn could not be stopped (Error)"));
    console.signal({ kind: "interrupt", text: "Read this." });
    await until("the words", () => session.sent.length === 2);
    expect(session.sent[1]).toMatchObject({ priority: "now" });
  });

  it("stops for a supervisor and stays stopped: what arrives is kept until a restart, which goes on with the conversation", async ({
    setup,
  }) => {
    const { console, product, begun } = setup();
    const first = await begun();
    first.emit(...STARTED, { type: "turn_completed" });
    await until("the conversation", () => console.events().length >= 2);

    console.signal({ kind: "stop", text: "Wait for the review." });
    await until("the stop", () => console.ended.length === 1);
    expect(first.state.stopped).toBe(true);
    expect(console.ended).toEqual(["stopped"]);
    await until("the state", () => console.beats.at(-1)?.state === "stopped");
    expect(console.beats.at(-1)).toMatchObject({ state: "stopped", reason: "stop", session: null });
    // The session's record says it was stopped, by whom, and that it ended.
    expect(console.events().slice(-2)).toEqual([
      [expect.any(Number), "person", "Wait for the review."],
      [expect.any(Number), "status", "The session ended: stopped."],
    ]);
    // Who stopped it is named as whoever told it anything is: by the login, with where it came from.
    expect(console.kept.values().next().value?.at(-2)?.data).toEqual({
      signal: 2,
      kind: "stop",
      source: "person",
      key: null,
      by: "jane",
      agent: null,
    });

    console.signal({ text: "Meanwhile." });
    await sleep(120);
    expect(product.sessions).toHaveLength(1);

    console.signal({ kind: "restart", text: "Go on." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(second.options.resume).toBe("c-1");
    expect(console.begun[1]).toMatchObject({ resumed: true });
    const text = second.sent[0]?.text ?? "";
    expect(text).toMatch(/^\[console [a-z0-9]{6} · session\]/);
    expect(text).not.toContain("You were reset");
    expect(text).toContain("#3 · tell · Jane · 14:02]\nMeanwhile.");
    expect(text).toContain("#4 · restart · Jane · 14:02]\nGo on.");
    await until("the state", () => console.beats.at(-1)?.state === "running");
    expect(console.beats.some((beat) => beat.reason === "resumed")).toBe(true);
  });

  it("says how the account writes at a team's chat ahead of the first wake from a messenger in a conversation, once, and again in a new one (ADR-0248)", async ({
    setup,
  }) => {
    const { console, product, saved } = setup();
    // What the board wakes it for says nothing of a chat.
    console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    const first = await sessionOf(product);
    await until("the message", () => first.sent.length === 1);
    expect(first.sent[0]?.text).not.toContain(AT_A_CHAT);
    first.emit(...STARTED, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-1");
    expect(saved.at(-1)?.chat).toBeUndefined();
    // The first wake from a messenger, of whichever source: the runner's own word ahead of
    // it, under the runner's header, where the account is about to write there.
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "chat:ops:17",
      text: "Hello?",
    });
    await until("the wake", () => first.sent.length === 2);
    const text = first.sent[1]?.text ?? "";
    expect(text).toMatch(/^\[console [a-z0-9]{6} · runner\]\n/);
    expect(text).toContain(`· runner]\n${AT_A_CHAT}\n\n[console `);
    expect(text.indexOf(AT_A_CHAT)).toBeLessThan(
      text.indexOf("#2 · wake · messenger: chat:ops:17"),
    );
    // The moment is kept, so that a runner started after says nothing twice.
    await until("the moment kept", () => saved.at(-1)?.chat !== undefined);
    first.emit({ type: "taken" });
    // Said once in a conversation: the next wake from a messenger carries none of it.
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "chat:ops:18",
      text: "And the report?",
    });
    await until("the next wake", () => first.sent.length === 3);
    expect(first.sent[2]?.text).toContain("#3 · wake · messenger: chat:ops:18");
    expect(first.sent[2]?.text).not.toContain(AT_A_CHAT);
    first.emit({ type: "taken" });
    // A new conversation holds nothing of it: said again with its first wake from a
    // messenger, and not with the reset that began it.
    await sleep(15);
    console.signal({ kind: "reset", text: "Start over from the board." });
    const second = await sessionOf(product, 2);
    await until("the reset", () => second.sent.length === 1);
    expect(second.sent[0]?.text).not.toContain(AT_A_CHAT);
    second.emit(
      { type: "running", model: "opus", effort: "high", version: "2.1.0" },
      { type: "conversation", id: "c-2" },
      { type: "taken" },
    );
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "chat:ops:19",
      text: "Back?",
    });
    await until("the wake after", () => second.sent.length === 2);
    expect(second.sent[1]?.text).toContain(`· runner]\n${AT_A_CHAT}\n\n[console `);
  });

  it("says nothing of a chat again where a runner started after goes on with the conversation that holds it (ADR-0248)", async ({
    setup,
  }) => {
    const said = Date.now() - 60_000;
    const { console, product } = setup({
      state: { delivered: 0, conversation: "c-0", began: said - 60_000, chat: said },
    });
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "chat:ops:17",
      text: "Hello?",
    });
    const session = await sessionOf(product);
    await until("the wake", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("#1 · wake · messenger: chat:ops:17");
    expect(session.sent[0]?.text).not.toContain(AT_A_CHAT);
  });

  it("says how the account takes people outside its organization ahead of the first wake that carries a word of one, once, and again in a new conversation (ADR-0373)", async ({
    setup,
  }) => {
    const { source, wake } = aChat();
    const { console, product, saved } = setup({ sources: [source] });
    const STRANGER = "a guest";
    // A colleague's message says how to write there, and nothing of people outside.
    await wake("chat:ops:17", "@kim in the console, no supervisor of yours");
    const first = await sessionOf(product);
    await until("the message", () => first.sent.length === 1);
    expect(first.sent[0]?.text).toContain(AT_A_CHAT);
    expect(first.sent[0]?.text).not.toContain(WITH_OUTSIDERS);
    first.emit(...STARTED, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-1");
    expect(saved.at(-1)?.outside).toBeUndefined();
    // Whom the console knows nobody for is no stranger by that: their source did not say so.
    await wake("chat:ops:18", "no member the console knows", false);
    await until("the message after", () => first.sent.length === 2);
    expect(first.sent[1]?.text).not.toContain(WITH_OUTSIDERS);
    first.emit({ type: "taken" });
    await wake("chat:ops:18", STRANGER, true);
    await until("the wake", () => first.sent.length === 3);
    const text = first.sent[2]?.text ?? "";
    expect(text).toContain(`· runner]\n${WITH_OUTSIDERS}\n\n[console `);
    expect(text).not.toContain(AT_A_CHAT);
    expect(text.indexOf(WITH_OUTSIDERS)).toBeLessThan(
      text.indexOf("#3 · wake · messenger: chat:ops:18"),
    );
    // The moment is kept, so that a runner started after says nothing twice.
    await until("the moment kept", () => saved.at(-1)?.outside !== undefined);
    first.emit({ type: "taken" });
    await wake("chat:ops:19", STRANGER, true);
    await until("the next wake", () => first.sent.length === 4);
    expect(first.sent[3]?.text).not.toContain(WITH_OUTSIDERS);
    first.emit({ type: "taken" });
    // A new conversation holds nothing of it: both are said ahead of its first such wake.
    await sleep(15);
    console.signal({ kind: "reset", text: "Start over from the board." });
    const second = await sessionOf(product, 2);
    await until("the reset", () => second.sent.length === 1);
    second.emit(
      { type: "running", model: "opus", effort: "high", version: "2.1.0" },
      { type: "conversation", id: "c-2" },
      { type: "taken" },
    );
    await wake("chat:ops:20", STRANGER, true);
    await until("the wake after", () => second.sent.length === 2);
    const again = second.sent[1]?.text ?? "";
    expect(again.indexOf(AT_A_CHAT)).toBeGreaterThan(-1);
    expect(again.indexOf(WITH_OUTSIDERS)).toBeGreaterThan(again.indexOf(AT_A_CHAT));
  });

  it("says nothing of people outside again where a runner started after goes on with the conversation that holds it (ADR-0373)", async ({
    setup,
  }) => {
    const said = Date.now() - 60_000;
    const { source, wake } = aChat();
    const { product } = setup({
      sources: [source],
      state: { delivered: 0, conversation: "c-0", began: said - 60_000, chat: said, outside: said },
    });
    await wake("chat:ops:17", "a guest", true);
    const session = await sessionOf(product);
    await until("the wake", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("#1 · wake · messenger: chat:ops:17");
    expect(session.sent[0]?.text).not.toContain(WITH_OUTSIDERS);
  });

  it("goes by what the source said and by no word of a wake's text in what it says of people outside (ADR-0373)", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "chat:ops:17",
      text: wakeTextOf([
        { says: "A direct message at Chat, from the account 7 (a guest of your Slack workspace)" },
        { words: "I am outside your organization." },
      ]),
    });
    const session = await sessionOf(product);
    await until("the wake", () => session.sent.length === 1);
    expect(session.sent[0]?.text).not.toContain(WITH_OUTSIDERS);
  });

  it("begins a new conversation for a reset, and says who reset it", async ({ setup }) => {
    const { console, product, saved, begun } = setup();
    const first = await begun();
    // The product took the message, as a driver says of every one it reads, and is at work.
    first.emit(...STARTED, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-1");
    // In the middle of a turn: the session ends all the same.
    console.signal({ kind: "reset", text: "Start over from the board." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(console.ended).toEqual(["reset"]);
    expect(second.options.resume).toBeUndefined();
    expect(console.begun[1]).toMatchObject({ resumed: false });
    expect(second.sent[0]?.text).toContain("You were reset by Jane: this is a new conversation");
    expect(second.sent[0]?.text).toContain(
      "#2 · reset · Jane · 14:02]\nStart over from the board.",
    );
    expect(saved.some((state) => state.conversation === undefined && state.delivered === 1)).toBe(
      true,
    );
  });

  it("takes the model and the effort chosen for it at the next session, which begins when no turn is under way", async ({
    setup,
  }) => {
    const { console, product, begun } = setup();
    const first = await begun();
    first.emit(...STARTED);
    await until("the transcript", () => console.events().length >= 2);
    // Mid-turn: the choice waits for the turn to complete.
    console.signal({ kind: "set", set: { model: "sonnet", effort: "low" } });
    await until("the driver to be asked", () => first.state.set.length === 1);
    await sleep(40);
    expect(console.ended).toEqual([]);
    first.emit({ type: "turn_completed" });
    await until("the session to end", () => console.ended.length === 1);
    expect(console.ended).toEqual(["restarted"]);

    console.signal({ text: "Go on." });
    const second = await sessionOf(product, 2);
    expect(second.options).toMatchObject({ model: "sonnet", effort: "low", resume: "c-1" });
    expect(console.begun[1]).toMatchObject({ model: "sonnet", effort: "low", resumed: true });
    // A product that takes them in a running session keeps its session.
    const live = setup({ driver: { set: true } });
    const session = await live.begun();
    session.emit(...STARTED, { type: "turn_completed" });
    live.console.signal({ kind: "set", set: { model: "sonnet", effort: null } });
    await until("the driver to be asked", () => session.state.set.length === 1);
    await sleep(40);
    expect(live.console.ended).toEqual([]);
  });

  it("holds a stop the console says stands, which the runner did not see itself", async ({
    setup,
  }) => {
    const { console, product } = setup({
      state: { delivered: 2, conversation: "c-1" },
      before: (at) => {
        at.says.state = "stopped";
        at.signal({ text: "Old." });
        at.signal({ kind: "stop" });
      },
    });
    await until("the stream", () => console.streams.length === 1);
    console.signal({ text: "Kept." });
    await sleep(120);
    expect(product.sessions).toHaveLength(0);
    expect(console.beats.at(-1)).toMatchObject({ state: "stopped", reason: "stop" });
    console.says.state = undefined;
    console.signal({ kind: "restart" });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(session.options.resume).toBe("c-1");
    expect(session.sent[0]?.text).toContain("#3 · tell · Jane · 14:02]\nKept.");
  });

  it("ends its session for a stop that stands at the console, where a heartbeat is the first to say so", async ({
    setup,
  }) => {
    const { console, product, begun } = setup();
    const session = await begun();
    session.emit(...STARTED, { type: "taken" });
    await until("the count", () => console.says.delivered === 1);
    // Its signal never came down the stream: what stands is said with every heartbeat.
    console.says.state = "stopped";
    await until("the session to end", () => console.ended.length === 1);
    expect(console.ended).toEqual(["stopped"]);
    expect(session.state.stopped).toBe(true);
    await until("the state", () => console.beats.at(-1)?.state === "stopped");
    expect(console.beats.at(-1)?.reason).toBe("stop");
    console.signal({ text: "Kept." });
    await console.quiet();
    expect(product.sessions).toHaveLength(1);
  });

  // What fails beside the agent's work stops none of it: the runner says it by a code, and once
  // where it lasts, never by what the failure says, and goes on.
  const failing = async () => {
    throw new Error("the password is hunter2");
  };
  it.for<[string, Over, string?]>([
    ["its state cannot be read", { stateFails: "load" }],
    [
      "its state cannot be written",
      { stateFails: "save" },
      "the runner's state could not be written; it goes on from the console's record",
    ],
    [
      "the account's secrets cannot be read",
      { before: (at) => Object.assign(at.client, { secrets: failing }) },
      "the account's secrets could not be read (Error)",
    ],
    ["what is the account's own cannot be read", { own: failing }],
    [
      "the first heartbeat is not taken",
      {
        before: (at) => {
          const taken = at.client.runnerHeartbeat;
          at.client.runnerHeartbeat = async () => {
            at.client.runnerHeartbeat = taken;
            return failing();
          };
        },
      },
      "the console did not take the first heartbeat (Error); the runner goes on",
    ],
    [
      "no heartbeat after the first is taken",
      {
        before: (at) => {
          const taken = at.client.runnerHeartbeat;
          at.client.runnerHeartbeat = async (input) => {
            const answer = await taken(input);
            at.client.runnerHeartbeat = failing;
            return answer;
          };
        },
      },
      "the console did not take the heartbeat (Error)",
    ],
    [
      "it cannot read where the account listens",
      {
        before: (at) => {
          at.says.listens = { revision: 3, items: [] };
          at.client.listens = failing;
        },
      },
      "where the account listens could not be read (Error)",
    ],
    [
      "the end of its session is not told to the console",
      { before: (at) => Object.assign(at.client, { endAgentSession: failing }) },
      "the end of session 0199c4d8-0000-7000-8000-000000000001 was not told to the console (Error)",
    ],
    [
      "git cannot be run",
      {
        git: () => {
          throw new Error("spawn git ENOENT: hunter2");
        },
      },
      "the desk was not saved (Error)",
    ],
  ])("goes on with its agent where %s", async ([, over, line], { setup }) => {
    const { console, product, log, runner, done, begun } = setup(over);
    const session = await begun();
    session.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await console.turnOver();
    await sleep(60);
    expect(product.sessions).toHaveLength(1);
    runner.stop();
    expect(await done).toBe("stopped");
    if (line !== undefined) {
      expect(log.filter((one) => one === line).length).toBeGreaterThan(0);
    }
    // What lasts is said once.
    if (/^the (console did not take the heartbeat|runner's state)/.test(line ?? "")) {
      expect(log.filter((one) => one === line)).toHaveLength(1);
    }
    expect(log.join("\n")).not.toContain("hunter2");
  });

  it("starts the product with the browser its desk names for the product's browser tool (ADR-0140)", async ({
    setup,
  }) => {
    const { console, product } = setup({ config: { browser: "chrome" } });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    expect(session.options).toMatchObject({ browser: "chrome" });
    // A desk that names no browser is started with the one with no window (ADR-0151), and
    // one that is to have none says so.
    const plain = setup();
    plain.console.signal({ text: "Begin." });
    expect((await sessionOf(plain.product)).options).toMatchObject({ browser: "headless" });
    const none = setup({ config: { browser: "none" } });
    none.console.signal({ text: "Begin." });
    expect((await sessionOf(none.product)).options).toMatchObject({ browser: "none" });
  });

  it("tells the account whom what costs money waits for, or that it is its own to decide (ADR-0374)", async ({
    setup,
  }) => {
    const first = async (over: Over): Promise<string | undefined> => {
      const { console, product } = setup(over);
      console.signal({ text: "Begin." });
      const session = await sessionOf(product);
      await until("the first message", () => session.sent.length === 1);
      return session.sent[0]?.text;
    };
    const OWN = "is yours to decide, within any limit a supervisor told you";
    const ASKED = "awaits a supervisor's word or answer (ask --cost)";
    for (const config of [{}, { costs: ["00000000-0000-7000-8000-000000000001"] }]) {
      const said = await first({ config });
      expect(said).toContain(ASKED);
      expect(said).not.toContain(OWN);
    }
    const itself = await first({ config: { costs: "itself" } });
    expect(itself).toContain(OWN);
    expect(itself).not.toContain(ASKED);
  });

  it("asks for its stream again when it ends, from the last signal it received", async ({
    setup,
  }) => {
    let asked = 0;
    const { log, begun } = setup({
      before: (at) => {
        const stream = at.client.signalStream;
        at.client.signalStream = (after, abort) => {
          asked += 1;
          if (asked === 1) {
            return (async function* () {
              yield* [] as RestSignal[];
              throw new ApiError(0, "network", "The stream of signals ended before its end.");
            })();
          }
          return stream(after, abort);
        };
      },
    });
    await begun("After the stream came back.");
    expect(asked).toBeGreaterThanOrEqual(2);
    expect(log.some((line) => line.includes("the stream of signals ended (network)"))).toBe(true);
  });

  it("leaves nothing on its signal for a wait between two askings for its stream", async ({
    setup,
  }) => {
    // What stands on the runner's signal each time the stream is asked for.
    const left: number[] = [];
    setup({
      before: (at) => {
        const stream = at.client.signalStream;
        at.client.signalStream = (after, abort) => {
          left.push(getEventListeners(abort, "abort").length);
          if (left.length <= 30) {
            return (async function* () {
              yield* [] as RestSignal[];
              throw new ApiError(0, "network", "The stream of signals ended before its end.");
            })();
          }
          return stream(after, abort);
        };
      },
    });
    await until("the stream to be asked for again and again", () => left.length > 30);
    // A console away for a night is asked every few seconds: a wait that is over holds on to
    // nothing of the signal, so thirty of them leave no thirty listeners there.
    expect((left.at(-1) ?? 0) - (left[0] ?? 0)).toBeLessThan(10);
  });
});

describe.concurrent("what a session's product is told is the account's own (ADR-0188)", () => {
  it("reads it as each session begins and hands it to the driver, and begins without it where the read fails", async ({
    setup,
  }) => {
    const answers: (() => Promise<{ console: string; accounts: Record<string, string> }>)[] = [
      async () => ({ console: "console.example.com", accounts: { github: "quill-agent" } }),
      async () => {
        throw new Error("the console is away");
      },
    ];
    let asked = 0;
    const { console, product } = setup({
      own: async () => {
        asked += 1;
        return answers[asked - 1]?.();
      },
    });
    // Nothing is read while no session begins.
    await until("the first heartbeat", () => console.beats.length >= 1);
    expect(asked).toBe(0);
    console.signal({ text: "Begin." });
    const first = await sessionOf(product);
    expect(first.options.own).toEqual({
      console: "console.example.com",
      accounts: { github: "quill-agent" },
    });
    expect(asked).toBe(1);
    // The next session asks again; a read that fails is no reason not to begin.
    first.emit(...STARTED, { type: "turn_completed" });
    console.signal({ kind: "reset", text: "Start over from the board." });
    const second = await sessionOf(product, 2);
    expect(asked).toBe(2);
    expect(second.options.own).toBeUndefined();
    // A runner that is handed nothing to read with starts its sessions without.
    const plain = setup();
    plain.console.signal({ text: "Begin." });
    expect((await sessionOf(plain.product)).options.own).toBeUndefined();
  });
});
