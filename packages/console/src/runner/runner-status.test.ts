import { describe, expect } from "vitest";
import {
  type FakeConsole,
  heldClock,
  it,
  type Made,
  MIRA,
  STARTED,
  sessionOf,
  sleep,
  until,
} from "./testing/runner.js";
import type { AgentStatus, DriverEvent, WakeHost, WakeSource } from "./types.js";

// The runner and how its agent stands: at work, waiting for sub-agents, stopped.

// What goes on in a session once the agent's own turn is over (ADR-0162): sub-agents at work in
// the background, as a driver says how many, and the turn the product starts to hand the agent
// a report.
describe.concurrent("the runner, with sub-agents at work in the background", () => {
  const background = (agents: number): DriverEvent => ({ type: "background", agents });
  const BEGAN: DriverEvent = { type: "turn_started" };
  const DONE: DriverEvent = { type: "turn_completed" };
  const said = (text: string): DriverEvent => ({ type: "event", kind: "assistant", text });
  /** A session whose agent started sub-agents in the background and ended its turn. */
  async function atWork(made: Made, agents = 1) {
    made.console.signal({ text: "Begin." });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, ...(agents === 0 ? [] : [background(agents)]), said("Started."), DONE);
    await until("the turn to be over", () =>
      made.console.events().some(([, , text]) => text === "The turn completed."),
    );
    return session;
  }
  /** A model chosen, which the product takes when it starts: what ends a session that is idle. */
  async function choose(made: Made, session: Awaited<ReturnType<typeof sessionOf>>) {
    made.console.signal({ kind: "set", set: { model: "sonnet", effort: "low" } });
    await until("the driver to be asked", () => session.state.set.length === 1);
  }
  const recordOf = (console: FakeConsole, index = 1) =>
    console.events(index).map(([, kind, text]) => `${kind}: ${text}`);

  it("holds a model chosen until no sub-agent is at work and its report was read, and says on the record that it waits", async ({
    setup,
  }) => {
    const made = setup({ reportMs: 60 });
    const { console, product } = made;
    const session = await atWork(made, 2);
    await choose(made, session);
    await sleep(120);
    // No turn is under way, and the session is not ended under its sub-agents.
    expect(console.ended).toEqual([]);
    expect(session.state.stopped).toBe(false);
    expect(recordOf(console)).toContain(
      "status: The session is to end for the model or the effort chosen, with 2 sub-agents at work in the background: the runner waits until none is at work, 60 minutes at most.",
    );
    // One ended, one at work still.
    session.emit(background(1));
    await sleep(120);
    expect(console.ended).toEqual([]);
    // The last one ended: the product hands the agent its report in a turn it starts itself,
    // which the runner started none of, and the session is not ended in the middle of it,
    // however long the model takes for its first word.
    session.emit(background(0), BEGAN);
    await sleep(150);
    expect(console.ended).toEqual([]);
    session.emit(said("Both are done."), DONE);
    await until("the session to end", () => console.ended.length === 1);
    expect(console.ended).toEqual(["restarted"]);
    // Said once, however long it waited.
    expect(
      recordOf(console).filter((line) => line.includes("the runner waits until")),
    ).toHaveLength(1);
    console.signal({ text: "Go on." });
    const second = await sessionOf(product, 2);
    expect(second.options).toMatchObject({ model: "sonnet", effort: "low", resume: "c-1" });
  });

  it("ends the session a moment after the last sub-agent ended where the product starts no turn for its report", async ({
    setup,
  }) => {
    // Longer than a busy machine stretches a short wait by, so that the moment is seen to hold.
    const made = setup({ reportMs: 400 });
    const session = await atWork(made);
    await choose(made, session);
    session.emit(background(0));
    await sleep(30);
    expect(made.console.ended).toEqual([]);
    await until("the session to end", () => made.console.ended.length === 1);
    expect(made.console.ended).toEqual(["restarted"]);
  });

  it("leaves the product its moment after a turn too, for the report that came while the turn was under way", async ({
    setup,
  }) => {
    const made = setup({ reportMs: 400 });
    const session = await atWork(made);
    made.console.signal({ text: "And this?" });
    await until("the second message", () => session.sent.length === 2);
    await choose(made, session);
    session.emit({ type: "taken" }, background(0));
    await sleep(450);
    session.emit(DONE);
    await sleep(40);
    expect(made.console.ended).toEqual([]);
    session.emit(BEGAN);
    await sleep(450);
    expect(made.console.ended).toEqual([]);
    session.emit(said("It is done."), DONE);
    await until("the session to end", () => made.console.ended.length === 1);
  });

  it("waits for a sub-agent that is started again before it does anything", async ({ setup }) => {
    const made = setup({ account: MIRA.id, reportMs: 20 });
    const session = await atWork(made);
    session.emit(background(0), BEGAN, said("It is done."), DONE);
    await sleep(80);
    // In a turn of its own the agent sends the sub-agent more, resets itself, and is done.
    made.console.signal({ text: "Have it go on." });
    await until("the second message", () => session.sent.length === 2);
    session.emit({ type: "taken" }, BEGAN, background(1));
    made.console.signal({ kind: "reset", by: MIRA, text: "Begin anew." });
    await sleep(40);
    session.emit(DONE);
    await sleep(120);
    expect(made.console.ended).toEqual([]);
    session.emit(background(0));
    await until("the session to end", () => made.console.ended.length === 1);
    expect(made.console.ended).toEqual(["reset"]);
  });

  it("holds the account's own reset for its sub-agents, and no longer than it waits: the session then ends with them at work, and the record says so", async ({
    setup,
  }) => {
    // A wait far longer than any pause of the test's, which the test passes by moving the clock.
    const time = heldClock();
    const made = setup({ account: MIRA.id, subagentsMs: 20_000, reportMs: 20, now: time.now });
    const { console, product, log } = made;
    await atWork(made);
    console.signal({ kind: "reset", by: MIRA, text: "The work is handed over. Begin anew." });
    // The pause gives an early end its chance to come: none does.
    await sleep(80);
    expect(console.ended).toEqual([]);
    time.runFrom(time.now() + 21_000);
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(console.ended).toEqual(["reset"]);
    expect(second.options.resume).toBeUndefined();
    expect(second.sent[0]?.text).toContain("The work is handed over. Begin anew.");
    expect(recordOf(console)).toContain(
      "status: The runner waited 0 minutes for the sub-agents in the background, and waits no longer: the session ends for the account's own reset, with 1 sub-agent at work in the background.",
    );
    expect(log.some((line) => line.includes("waited for long enough"))).toBe(true);
  });

  it("ends the session at once for a supervisor's stop, restart and reset, and for the runner's own stop, whatever is at work", async ({
    setup,
  }) => {
    for (const kind of ["stop", "restart", "reset"] as const) {
      const made = setup({ account: MIRA.id });
      const session = await atWork(made);
      made.console.signal({ kind });
      await until(`the ${kind}`, () => made.console.ended.length === 1);
      expect(made.console.ended).toEqual([
        kind === "stop" ? "stopped" : kind === "restart" ? "restarted" : "reset",
      ]);
      expect(session.state.stopped).toBe(true);
      // Nothing was waited for, and nothing says so.
      expect(recordOf(made.console).some((line) => line.includes("the runner waits"))).toBe(false);
    }
    const made = setup();
    await atWork(made);
    made.runner.stop();
    expect(await made.done).toBe("stopped");
    expect(made.console.ended).toEqual(["exited"]);
  });

  it("holds an update for its sub-agents and goes on handing over what arrives meanwhile, then ends for it", async ({
    setup,
  }) => {
    let version = "0.5.0";
    const made = setup({ installed: async () => version, reportMs: 20 });
    const { console, done, log } = made;
    const session = await atWork(made);
    version = "0.5.1";
    await until("the update to be seen", () =>
      log.some((line) => line.startsWith("the command the runner runs from is 0.5.1 now")),
    );
    await sleep(80);
    expect(console.ended).toEqual([]);
    // An hour may pass so: the agent reads what it is sent meanwhile, in a turn of its own.
    console.signal({ text: "And then this." });
    await until("the message", () => session.sent.length === 2);
    session.emit({ type: "taken" }, DONE);
    await sleep(80);
    expect(console.ended).toEqual([]);
    session.emit(background(0), BEGAN, DONE);
    expect(await done).toBe("updated");
    expect(console.ended).toEqual(["restarted"]);
    const record = recordOf(console);
    expect(record).toContain(
      "status: The session is to end for an update of the command the runner runs from, with 1 sub-agent at work in the background: the runner waits until none is at work, 60 minutes at most.",
    );
    expect(record.at(-1)).toBe("status: The session ended: restarted.");
  });

  it("holds a runner.json that changed for its sub-agents, and counts anew where the file was put back meanwhile", async ({
    setup,
  }) => {
    let now: "same" | "changed" = "same";
    // A wait far longer than any pause of the test's, which the test passes by moving the clock:
    // how long the runner has waited is decided by the clock alone, however slowly the test runs.
    const time = heldClock();
    const made = setup({
      reconfigured: async () => now,
      subagentsMs: 20_000,
      reportMs: 20,
      now: time.now,
    });
    const { console, done, log } = made;
    const session = await atWork(made);
    now = "changed";
    await until("the change to be seen", () =>
      log.some((line) => line.startsWith("runner.json changed since the runner started")),
    );
    // The pauses give an early end its chance to come: none does.
    await sleep(60);
    expect(console.ended).toEqual([]);
    // Put back: nothing is to end the session, and what it waited is not counted on.
    now = "same";
    await until("the file to be seen as before", () =>
      log.some((line) => line.startsWith("runner.json is as the runner was started with it")),
    );
    time.runFrom(time.now() + 15_000);
    await sleep(60);
    expect(console.ended).toEqual([]);
    now = "changed";
    await until(
      "the change to be seen again",
      () => log.filter((line) => line.startsWith("runner.json changed since")).length === 2,
    );
    // Counted from the second change, short of what the runner waits: from the first, past it.
    time.runFrom(time.now() + 10_000);
    await sleep(60);
    expect(console.ended).toEqual([]);
    session.emit(background(0));
    expect(await done).toBe("changed");
    expect(console.ended).toEqual(["restarted"]);
  });

  it("goes on with the conversation at a new day where sub-agents are at work, as it does under a turn", async ({
    setup,
  }) => {
    const made = setup({ config: { conversation: "daily" } });
    const { console, product } = made;
    const session = await atWork(made);
    console.signal({
      kind: "wake",
      by: null,
      source: "schedule",
      key: "day",
      text: "The day's briefing.",
    });
    await until("the briefing", () => session.sent.length === 2);
    expect(console.ended).toEqual([]);
    expect(product.sessions).toHaveLength(1);
  });

  it("waits for nothing in a session whose driver said no sub-agent is in the background, whatever it writes after its turn", async ({
    setup,
  }) => {
    let version = "0.5.0";
    const made = setup({ installed: async () => version });
    const { console, done, log } = made;
    const session = await atWork(made, 0);
    // A sub-agent in the foreground ended with its turn, and something of the product's comes late.
    session.emit(
      {
        type: "event",
        kind: "status",
        text: "The sub-agent is done.",
        data: { parent: "call-9", over: "completed" },
      },
      { type: "event", kind: "tool_call", text: "late", data: { id: "x", tool: "execute" } },
    );
    await choose(made, session);
    await until("the session to end", () => console.ended.length === 1);
    expect(console.ended).toEqual(["restarted"]);
    console.signal({ text: "Go on." });
    const second = await sessionOf(made.product, 2);
    await until("the message", () => second.sent.length === 1);
    second.emit({ type: "taken" }, said("On it."), DONE, said("And one more thing."));
    version = "0.5.1";
    await until("the update to be seen", () =>
      log.some((line) => line.startsWith("the command the runner runs from is 0.5.1 now")),
    );
    expect(await done).toBe("updated");
  });

  it("ends a session for a model chosen in a turn only where the turn completed: not on a usage limit, and a crash is a crash", async ({
    setup,
  }) => {
    const crashed = setup();
    const first = await atWork(crashed, 0);
    crashed.console.signal({ text: "Go on." });
    await until("the message", () => first.sent.length === 2);
    await choose(crashed, first);
    first.emit(
      { type: "taken" },
      { type: "cannot_go_on", state: "failed", reason: "crashed" },
      { type: "ended", how: "crashed" },
    );
    await until("the session to end", () => crashed.console.ended.length === 1);
    expect(crashed.console.ended).toEqual(["crashed"]);

    const limited = setup();
    const second = await atWork(limited, 0);
    limited.console.signal({ text: "Go on." });
    await until("the message", () => second.sent.length === 2);
    await choose(limited, second);
    second.emit(
      { type: "taken" },
      {
        type: "cannot_go_on",
        state: "failed",
        reason: "usage_limit",
        until: Date.now() + 60_000,
      },
    );
    await until("the state to be said", () =>
      limited.console.beats.some((beat) => beat.reason === "usage_limit"),
    );
    await sleep(80);
    expect(limited.console.ended).toEqual([]);
  });
});

describe.concurrent("how the agent stands, as a wake source shows it (ADR-0170)", () => {
  /** A wake source that listens to nothing, raises what the test has it raise, and notes what it is told to show. */
  function chat(over: { readonly fails?: boolean } = {}) {
    const shown: AgentStatus[] = [];
    const handed: {
      readonly words: unknown;
      readonly language: string | undefined;
      readonly near: string;
      readonly far: string;
    }[] = [];
    const hosts: WakeHost[] = [];
    const source: WakeSource = {
      name: "chat",
      async run(host, signal) {
        hosts.push(host);
        await host.wait(60_000, signal);
      },
      show: async (host, status, options) => {
        shown.push(status);
        handed.push({
          words: options.words,
          language: options.language,
          near: options.time(options.now() + 3_600_000),
          far: options.time(Date.UTC(2031, 0, 5, 6, 7)),
        });
        // Said with the host the source runs with, the same one every time.
        expect(host).toBe(hosts[0]);
        if (over.fails === true) {
          throw new Error("the messenger is away");
        }
      },
    };
    return {
      source,
      shown,
      handed,
      /** Raises a wake as the source does for a message, once the runner keeps it listening. */
      async raise(key = "chat:ops:17", text = "Tom: can you look?"): Promise<boolean> {
        await until("the source to listen", () => hosts.length > 0);
        return (await hosts[0]?.raise({ key, text })) ?? false;
      },
      /** Says that the source took a message, as it does before it reads anything for the wake: what ends that word. */
      async hear(): Promise<() => void> {
        await until("the source to listen", () => hosts.length > 0);
        const over = hosts[0]?.heard?.();
        if (over === undefined) {
          throw new Error("the host takes no such word");
        }
        return over;
      },
      /** What it was told to show, one after another, each once however often it was said again. */
      states(): string[] {
        const said = shown.map((status) =>
          status.state === "idle" && status.last === true ? "last" : status.state,
        );
        return said.filter((state, index) => state !== said[index - 1]);
      },
    };
  }
  /** A clock the test moves on, so that the half minute a turn is given passes when the test says so. */
  function clock() {
    let ahead = 0;
    return {
      now: () => Date.now() + ahead,
      pass(ms: number): void {
        ahead += ms;
      },
    };
  }
  /** Past the half minute a turn is given before the agent is said to be at work. */
  const HALF_MINUTE = 31_000;

  it("shows nothing of a message whose wake the console takes none of for a while, which is let go", async ({
    setup,
  }) => {
    const at = chat();
    // The clock stands still, so that the while the runner holds the rest back for is not over
    // before the test is: however slowly the test runs, the hold is decided by the clock alone.
    const { console } = setup({ sources: [at.source], now: () => 1_762_800_000_000 });
    await until("the first word", () => at.shown.length > 0);
    // As many as an hour takes: the console refuses the next, and the runner holds the rest.
    console.says.full.wakes = true;
    expect(await at.raise()).toBe(false);
    expect(console.says.asked.wakes).toBe(1);
    // Nothing is on its way to the agent from here: whatever is shown is that it is idle.
    const from = at.shown.length;
    // The source takes a message: its wake will be let go, and nobody is shown a thought. The
    // pause gives a wrong show its chance to come; nothing that should come waits on it.
    const over = await at.hear();
    await sleep(60);
    expect(at.shown.slice(from).map((status) => status.state)).not.toContain("thinking");
    over();
    // Let go here, while the hold lasts: the console is not asked again.
    expect(await at.raise("chat:ops:18")).toBe(false);
    expect(console.says.asked.wakes).toBe(1);
  });

  it("shows that the agent thinks over what the source raised, from when it reached the runner until the turn it began is over", async ({
    setup,
  }) => {
    const at = chat();
    const { product } = setup({ sources: [at.source] });
    // It begins with nothing to show, which the source is told.
    await until("the first word", () => at.shown.length > 0);
    expect(at.states()).toEqual(["idle"]);
    expect(await at.raise()).toBe(true);
    const session = await sessionOf(product);
    await until("the wake to reach the agent", () => session.sent.length === 1);
    await until("the source to be told", () => at.states().at(-1) === "thinking");
    expect(at.states()).toEqual(["idle", "thinking"]);
    session.emit(...STARTED, { type: "taken" });
    await sleep(60);
    expect(at.states()).toEqual(["idle", "thinking"]);
    session.emit({ type: "turn_completed" });
    await until("the turn's end to be shown", () => at.states().at(-1) === "idle");
    // A turn shorter than the half minute is never one the agent is said to be at work in.
    expect(at.states()).toEqual(["idle", "thinking", "idle"]);
  });

  it("shows nothing for what the board, a supervisor or another source woke it for, until the turn has gone on for longer than runner.json gives one", async ({
    setup,
  }) => {
    const at = chat();
    const time = clock();
    const { console, product } = setup({ sources: [at.source], now: time.now });
    console.signal({ text: "Begin." });
    console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    // A wake another source raised, which is none of this one's.
    console.signal({ kind: "wake", by: null, source: "messenger", key: "pager:9", text: "Up?" });
    const session = await sessionOf(product);
    await until("the messages", () => session.sent.length >= 1);
    await sleep(60);
    expect(at.states()).toEqual(["idle"]);
    time.pass(HALF_MINUTE);
    await until("the agent to be shown at work", () => at.states().at(-1) === "working");
    expect(at.states()).toEqual(["idle", "working"]);
    session.emit(...STARTED, { type: "turn_completed" });
    await until("the turn's end to be shown", () => at.states().at(-1) === "idle");
    expect(at.states()).toEqual(["idle", "working", "idle"]);
  });

  it("shows the agent at work once the turn a message began goes on, and leaves it so when another arrives meanwhile", async ({
    setup,
  }) => {
    const at = chat();
    const time = clock();
    const { product } = setup({ sources: [at.source], now: time.now });
    await at.raise();
    const session = await sessionOf(product);
    await until("the wake to reach the agent", () => session.sent.length === 1);
    await until("the source to be told", () => at.states().at(-1) === "thinking");
    time.pass(HALF_MINUTE);
    await until("the agent to be shown at work", () => at.states().at(-1) === "working");
    expect(at.states()).toEqual(["idle", "thinking", "working"]);
    await at.raise("chat:ops:18", "Tom: and the report?");
    await until("the second wake to reach the agent", () => session.sent.length === 2);
    await sleep(60);
    expect(at.states()).toEqual(["idle", "thinking", "working"]);
    session.emit(...STARTED, { type: "turn_completed" });
    await until("the turn's end to be shown", () => at.states().at(-1) === "idle");
    expect(at.states()).toEqual(["idle", "thinking", "working", "idle"]);
  });

  it("keeps the agent shown as at work while sub-agents work on in its background, and until the turn that hands in what they did may begin", async ({
    setup,
  }) => {
    const at = chat();
    const time = clock();
    const { console, product } = setup({ sources: [at.source], now: time.now, reportMs: 40 });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "background", agents: 2 }, { type: "turn_completed" });
    await until("the turn's end", () =>
      console.events().some(([, , said]) => said === "The turn completed."),
    );
    expect(at.states()).toEqual(["idle"]);
    time.pass(HALF_MINUTE);
    await until("the agent to be shown at work", () => at.states().at(-1) === "working");
    // The turn is over, and two sub-agents work on: at work still, for as long as they do.
    await sleep(150);
    expect(at.states()).toEqual(["idle", "working"]);
    session.emit({ type: "background", agents: 0 });
    await until("the end of it to be shown", () => at.states().at(-1) === "idle");
    expect(at.states()).toEqual(["idle", "working", "idle"]);
  });

  it("shows that the usage limit stopped the agent, until the moment the product named, and nothing from then on", async ({
    setup,
  }) => {
    const at = chat();
    const time = clock();
    const { console, product } = setup({ sources: [at.source], now: time.now });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const resets = time.now() + 30_000;
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: resets },
    );
    await until("the limit to be shown", () => at.states().at(-1) === "limited");
    expect(at.shown.at(-1)).toEqual({ state: "limited", until: resets });
    // What reaches the agent meanwhile is kept, and is nothing it thinks over.
    await at.raise();
    await sleep(60);
    expect(at.states()).toEqual(["idle", "limited"]);
    // Past the moment the runner brings the agent back, in a turn as any other: it holds what
    // the source raised meanwhile, which the agent thinks over from then on.
    time.pass(HALF_MINUTE);
    await until("the agent to be brought back", () => session.sent.length === 2);
    await until("the turn to be shown", () => at.states().at(-1) === "thinking");
    session.emit({ type: "taken" }, { type: "event", kind: "assistant", text: "Back." });
    session.emit({ type: "turn_completed" });
    await until("the turn's end to be shown", () => at.states().at(-1) === "idle");
    // Between the moment and the turn, nothing: the status ended by itself at the moment.
    expect(at.states().filter((state) => state !== "idle")).toEqual(["limited", "thinking"]);
  });

  it("shows a usage limit of no known end until the agent is back from it", async ({ setup }) => {
    const at = chat();
    const { console, product } = setup({ sources: [at.source] });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit" },
    );
    await until("the limit to be shown", () => at.states().at(-1) === "limited");
    expect(at.shown.at(-1)).toEqual({ state: "limited" });
    // A supervisor's word is tried at once, and the agent answers: the limit is over.
    console.signal({ text: "Are you back?" });
    await until("the try", () => session.sent.length === 2);
    expect(at.states()).toEqual(["idle", "limited"]);
    session.emit({ type: "taken" }, { type: "event", kind: "assistant", text: "Back." });
    session.emit({ type: "turn_completed" });
    await until("the limit's end to be shown", () => at.states().at(-1) === "idle");
    expect(at.states()).toEqual(["idle", "limited", "idle"]);
  });

  it("keeps a usage limit, and shows it, where a turn the runner began none of ends before the moment the product named", async ({
    setup,
  }) => {
    // What an account met on a machine: the limit stopped it mid-turn with a sub-agent at work
    // in its background, a turn ended three minutes later, and the account stood as running,
    // shown as at work, an hour and a half before the product took a request again.
    const at = chat();
    const time = clock();
    const { console, product, saved } = setup({
      sources: [at.source],
      now: time.now,
      reportMs: 40,
    });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const resets = time.now() + 91 * 60_000;
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      { type: "background", agents: 1 },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: resets },
    );
    await until("the limit to be shown", () => at.states().at(-1) === "limited");
    // Three minutes on the sub-agent is done, and the product begins a turn of its own for
    // what it left: refused in words the driver reads no limit in, the turn ends. The runner
    // handed nothing for it.
    time.pass(3 * 60_000);
    session.emit(
      { type: "turn_started" },
      { type: "event", kind: "error", text: "The turn ended with an error." },
      { type: "turn_completed" },
    );
    await until("the turn's end", () =>
      console.events().some(([, , said]) => said === "The turn completed."),
    );
    await sleep(120);
    expect(console.beats.at(-1)).toMatchObject({
      state: "failed",
      reason: "usage_limit",
      until: new Date(resets).toISOString(),
    });
    expect(console.beats.some((beat) => beat.reason === "completed")).toBe(false);
    // Kept in the state file too, so that a runner started meanwhile waits the limit out.
    expect(saved.at(-1)?.limited).toMatchObject({ until: resets });
    expect(at.shown.at(-1)).toEqual({ state: "limited", until: resets });
    // What arrives meanwhile is kept, and well past what a turn is given the agent is shown
    // as stopped by its limit, never as at work, though a sub-agent is still counted.
    await at.raise();
    time.pass(26 * 60_000);
    await sleep(120);
    expect(at.states()).toEqual(["idle", "limited"]);
    expect(session.sent).toHaveLength(1);
    // At the moment the runner brings the agent back by itself, with what was kept.
    time.pass(63 * 60_000);
    await until("the agent to be brought back", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("Your product's usage limit stopped you at");
    expect(session.sent[1]?.text).toContain("chat:ops:17");
    session.emit({ type: "taken" }, { type: "event", kind: "assistant", text: "Back." });
    await until("the state", () => console.beats.at(-1)?.state === "running");
    expect(console.beats.at(-1)).toMatchObject({ state: "running", reason: "resumed" });
    expect(saved.at(-1)?.limited).toBeUndefined();
  });

  it("shows nothing once the session fails for another reason, or is stopped", async ({
    setup,
  }) => {
    const failing = chat();
    const failed = setup({ sources: [failing.source] });
    await failing.raise();
    const session = await sessionOf(failed.product);
    await until("the wake to reach the agent", () => session.sent.length === 1);
    await until("the source to be told", () => failing.states().at(-1) === "thinking");
    session.emit(...STARTED, { type: "cannot_go_on", state: "failed", reason: "crashed" });
    await until("the failure to be shown", () => failing.states().at(-1) === "idle");
    expect(failing.states()).toEqual(["idle", "thinking", "idle"]);
    // A supervisor's stop: what was raised meanwhile waits, and nobody thinks it over.
    const stopping = chat();
    const stopped = setup({ sources: [stopping.source] });
    await stopping.raise();
    const other = await sessionOf(stopped.product);
    await until("the wake to reach the agent", () => other.sent.length === 1);
    await until("the source to be told", () => stopping.states().at(-1) === "thinking");
    stopped.console.signal({ kind: "stop" });
    await until("the stop", () => other.state.interrupted > 0 || other.state.stopped);
    other.emit({ type: "turn_completed" });
    await stopping.raise("chat:ops:18", "Tom: hello?");
    await until("the stop to be shown", () => stopping.states().at(-1) === "idle");
    await sleep(60);
    expect(stopping.states()).toEqual(["idle", "thinking", "idle"]);
  });

  it("has the source take back what it showed as the runner stops, as the last thing it is said", async ({
    setup,
  }) => {
    const at = chat();
    const { product, runner, done } = setup({ sources: [at.source] });
    await at.raise();
    const session = await sessionOf(product);
    await until("the wake to reach the agent", () => session.sent.length === 1);
    await until("the source to be told", () => at.states().at(-1) === "thinking");
    runner.stop();
    await done;
    expect(at.shown.at(-1)).toEqual({ state: "idle", last: true });
    expect(at.states()).toEqual(["idle", "thinking", "last"]);
  });

  it("says nothing to a source where runner.json turned the status off", async ({ setup }) => {
    const at = chat();
    const { console, product, runner, done } = setup({
      sources: [at.source],
      config: { status: false },
    });
    await at.raise();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the messages", () => session.sent.length >= 1);
    await sleep(100);
    session.emit(...STARTED, { type: "turn_completed" });
    runner.stop();
    await done;
    expect(at.shown).toEqual([]);
  });

  it("says it again every heartbeat while it stands, with the desk's words, the workspace's language and a moment as a status says one", async ({
    setup,
  }) => {
    const at = chat();
    const status = {
      after: 30,
      thinking: { emoji: ":eyes:", text: "Reading" },
      limited: { back: "until {time}" },
    };
    const { product } = setup({ sources: [at.source], config: { status }, language: "ko" });
    await at.raise();
    const session = await sessionOf(product);
    await until("the wake to reach the agent", () => session.sent.length === 1);
    // Every forty milliseconds here: a source keeps what it shows from lapsing by it.
    await until(
      "the source to be told again",
      () => at.shown.filter((one) => one.state === "thinking").length >= 3,
    );
    expect(at.states().at(-1)).toBe("thinking");
    expect(at.handed.at(-1)).toEqual({
      words: status,
      language: "ko",
      // The hour and the minute, as a header says them; and with its day where the moment is
      // most of a day away, as the command writes one: in UTC where it knows no zone.
      near: "14:02",
      far: "01-05 06:07 UTC",
    });
  });

  it("goes on as it would where a source cannot show how the agent stands, and says so once", async ({
    setup,
  }) => {
    const at = chat({ fails: true });
    const { product, log, runner, done } = setup({ sources: [at.source] });
    await at.raise();
    const session = await sessionOf(product);
    await until("the wake to reach the agent", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "turn_completed" });
    await until("the turn's end to be said", () => at.states().at(-1) === "idle");
    runner.stop();
    await done;
    expect(at.states()).toEqual(["idle", "thinking", "idle", "last"]);
    expect(log.filter((line) => line.includes("could not show how the agent stands"))).toEqual([
      "the wake source chat could not show how the agent stands (Error)",
    ]);
  });

  it("shows nothing for a wake the console did not take", async ({ setup }) => {
    const at = chat();
    const { console, product } = setup({ sources: [at.source] });
    console.says.full.wakes = true;
    expect(await at.raise()).toBe(false);
    await sleep(80);
    expect(product.sessions).toHaveLength(0);
    expect(at.states().at(-1)).toBe("idle");
  });

  it("shows that the agent thinks from the moment the source says it took a message, before any wake went up, and on through the wake with no gap", async ({
    setup,
  }) => {
    const at = chat();
    const { console, product } = setup({ sources: [at.source] });
    await until("the first word", () => at.shown.length > 0);
    // The source took a message and reads for its wake: nothing was raised, and it is shown.
    const over = await at.hear();
    await until("the source to be told", () => at.states().at(-1) === "thinking");
    expect(console.raised).toEqual([]);
    expect(product.sessions).toHaveLength(0);
    // The wake goes up, and the word of the message taken ends: shown still, as a wake on its way is.
    expect(await at.raise()).toBe(true);
    over();
    const session = await sessionOf(product);
    await until("the wake to reach the agent", () => session.sent.length === 1);
    await sleep(60);
    expect(at.states()).toEqual(["idle", "thinking"]);
    session.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await until("the turn's end to be shown", () => at.states().at(-1) === "idle");
    expect(at.states()).toEqual(["idle", "thinking", "idle"]);
  });

  it("leaves nothing shown for a message whose wake never went up, whether the console did not take it or the source raised none", async ({
    setup,
  }) => {
    const at = chat();
    const { console, product } = setup({ sources: [at.source] });
    await until("the first word", () => at.shown.length > 0);
    // Not raised at all: the source ends its word, twice for all the runner minds.
    const first = await at.hear();
    await until("the source to be told", () => at.states().at(-1) === "thinking");
    first();
    first();
    await until("it to be taken back", () => at.states().at(-1) === "idle");
    // Raised, and let go by the console.
    console.says.full.wakes = true;
    const second = await at.hear();
    await until("the source to be told", () => at.states().at(-1) === "thinking");
    expect(await at.raise()).toBe(false);
    second();
    await until("it to be taken back", () => at.states().at(-1) === "idle");
    await sleep(60);
    expect(at.states()).toEqual(["idle", "thinking", "idle", "thinking", "idle"]);
    expect(product.sessions).toHaveLength(0);
  });

  it("shows nothing for a message taken while a supervisor's stop stands", async ({ setup }) => {
    const at = chat();
    const { console, product } = setup({
      sources: [at.source],
      before: (one) => {
        one.says.state = "stopped";
      },
    });
    await until("the first word", () => at.shown.length > 0);
    await until("the stop to stand", () => console.beats.at(-1)?.state === "stopped");
    const over = await at.hear();
    await sleep(80);
    expect(at.states()).toEqual(["idle"]);
    over();
    expect(product.sessions).toHaveLength(0);
  });
});
