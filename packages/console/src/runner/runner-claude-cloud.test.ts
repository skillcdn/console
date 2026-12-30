import { describe, expect } from "vitest";
import { runnerStateOf } from "../cli/runner-files.js";
import { createClaudeCloudDriver } from "./claude-cloud.js";
import { leftOf } from "./left.js";
import { isIn, rangesListed } from "./ranges.js";
import type { Scratch } from "./registry.js";
import type { RunnerState } from "./runner.js";
import { CLAUDE_CLOUD_REFUSALS, claudeCloud } from "./testing/claude-cloud.js";
import { type FakeConsole, it, type Made, MIRA, ownClock, TOKEN, until } from "./testing/runner.js";
import type { Driver } from "./types.js";

// The runner over the `claude-cloud` driver as it ships, with a stand-in for the product's
// command (`testing/claude-cloud.ts`): what becomes of a signal where a message is a call that
// ends as soon as it was taken, and the turn runs where neither the runner nor its driver reads.

ownClock();

/** For a test that waits for a turn to be let go: every step of it then waits for what it speaks of, and none for the time. */
const SOON = [30, 30] as const;
const FILE = "0199c4d8-0000-7000-8000-0000000000a1";
const PICTURE = "0199c4d8-0000-7000-8000-0000000000a2";

function cloud(
  over: Parameters<typeof claudeCloud>[0] = {},
  named = true,
  /** How long a turn nothing reports the end of is waited for: past any pause of the machine's, unless a test waits for that end. */
  reportMs: readonly [number, number] = [600_000, 600_000],
  /** Where the sessions are: one more is made there for this driver. */
  world = claudeCloud(over),
  /** Makes the folder of a call, where a test holds it back. */
  scratch?: () => Promise<Scratch>,
) {
  const kept = world.session();
  const driver = createClaudeCloudDriver({
    spawn: world.spawn,
    cwd: "/home/mira/desk",
    ...(named ? { cloud: { session: kept.id } } : {}),
    timing: { reportMs },
    scratch,
  });
  return {
    world,
    kept,
    driver,
    config: { driver: "claude-cloud", ...(named ? { cloud: { session: kept.id } } : {}) },
    calls: () => world.calls.filter((call) => call.args.includes("--cloud")),
  };
}

/** The first session a stand-in makes: the one the settings name here. */
const FIRST = "cse_01ABCDEFGHJKLMNPQRSTUVW2";
/** A report of a turn, as `console agent record` makes one and the console sends it on the stream. */
const reported = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    session: FIRST,
    key: "0199c4d8-0000-7000-8000-0000000000f4",
    over: true,
    model: "claude-opus-5-6",
    effort: "xhigh",
    version: "2.1.358",
    tokens: { read: 2313, cached: 2200, written: 28, context: 1203 },
    events: [
      { kind: "thinking", text: "I will run it." },
      { kind: "tool_call", text: `echo ${TOKEN}`, tool: "Bash", id: "toolu_01A" },
      { kind: "tool_result", text: `${TOKEN}\n`, id: "toolu_01A" },
      { kind: "assistant", text: "Deployed." },
    ],
    ...over,
  });

describe.concurrent("a runner over the claude-cloud driver", () => {
  it("writes what the session reported of a turn on the record, the secrets out of it, and ends the turn with what it read", async ({
    setup,
  }) => {
    const { kept, driver, config, calls } = cloud();
    expect(kept.id).toBe(FIRST);
    const made = setup({
      ships: driver,
      config,
      before: (at: FakeConsole) => {
        at.secrets.set("git.token", TOKEN);
      },
    });
    made.console.signal({ text: "Deploy it." });
    await until("the signal to be counted", () => made.saved.at(-1)?.delivered === 1);
    made.console.report(reported());
    await made.console.turnOver();
    const record = made.console.record();
    expect(record.slice(-5)).toEqual([
      "thinking: I will run it.",
      "tool_call: echo [withheld]",
      "tool_result: [withheld]\n",
      "assistant: Deployed.",
      "status: The turn completed.",
    ]);
    expect(JSON.stringify(made.console.kept)).not.toContain(TOKEN);
    expect(made.console.lines("turn_unheard")).toEqual([]);
    // What the turn read, as the session counted it, and what it ran with.
    const facts = [...made.console.kept.values()].flat().at(-1)?.data;
    expect(facts).toMatchObject({ read: 2313, cached: 2200, written: 28, context: 1203 });
    await until("the heartbeat to say the model", () =>
      made.console.beats.some((beat) => beat.running?.model === "claude-opus-5-6"),
    );
    // The same report sent again, by a stream that broke say, is read once.
    made.console.report(reported());
    // What nobody here controls is read by a schema, and never becomes a line as it stands.
    made.console.report("<script>alert(1)</script>");
    made.console.report(reported({ key: "x y" }));
    made.console.signal({ text: "And the docs." });
    await until("the second signal to be counted", () => made.saved.at(-1)?.delivered === 2);
    expect(calls()).toHaveLength(2);
    const after = made.console.record();
    expect(after.filter((line) => line === "status: The turn completed.")).toHaveLength(1);
    expect(JSON.stringify(after)).not.toContain("<script>");
  });

  it("holds a report that comes while no session is open for the next one, which reads it first", async ({
    setup,
  }) => {
    const { kept, driver, config, calls } = cloud();
    const made = setup({ ships: driver, config });
    await until("the stream", () => made.console.streams.length === 1);
    made.console.report(reported());
    made.console.report(reported({ key: "another", events: [{ kind: "assistant", text: "Ok." }] }));
    await until("the log", () =>
      made.log.some((line) => line.includes("reported while no session")),
    );
    expect(made.log.filter((line) => line.includes("reported while no session"))).toHaveLength(1);
    // Nothing begins for it: a session is opened for what the agent is to be told.
    expect(made.console.begun).toEqual([]);
    expect(calls()).toEqual([]);
    made.console.signal({ text: "And the docs." });
    await until("the message", () => kept.messages.length === 1);
    const record = made.console.record();
    expect(record.indexOf("assistant: Deployed.")).toBeGreaterThan(-1);
    expect(record.indexOf("assistant: Ok.")).toBeGreaterThan(
      record.indexOf("assistant: Deployed."),
    );
    expect(record.indexOf("person: And the docs.")).toBeGreaterThan(
      record.indexOf("assistant: Ok."),
    );
  });

  it("holds the newest of many such reports, and says in its log what it left", async ({
    setup,
  }) => {
    const { kept, driver, config } = cloud();
    const made = setup({ ships: driver, config });
    await until("the stream", () => made.console.streams.length === 1);
    const said = (at: number): string => `Report ${at}.`;
    for (let at = 1; at <= 18; at += 1) {
      made.console.report(
        reported({ key: `key-${at}`, events: [{ kind: "assistant", text: said(at) }] }),
      );
    }
    await until(
      "both to be left",
      () => made.log.filter((l) => l.includes("was left")).length === 2,
    );
    made.console.signal({ text: "And the docs." });
    await until("the message", () => kept.messages.length === 1);
    const record = made.console.record();
    expect([1, 2, 3, 18].map((at) => record.includes(`assistant: ${said(at)}`))).toEqual([
      false,
      false,
      true,
      true,
    ]);
    // By their length too, whatever their number.
    const long = cloud();
    const holds = setup({ ships: long.driver, config: long.config });
    await until("the third's stream", () => holds.console.streams.length === 1);
    const words = "w".repeat(1_900);
    const events = Array.from({ length: 24 }, () => ({ kind: "assistant" as const, text: words }));
    for (let at = 1; at <= 13; at += 1) {
      holds.console.report(reported({ key: `key-${at}`, events }));
    }
    const isLeft = (line: string): boolean => line.includes("the oldest report was left");
    await until("two of them to be left", () => holds.log.filter(isLeft).length === 2);
    // And what is held as the runner ends is left, and said to be.
    const other = cloud();
    const ends = setup({ ships: other.driver, config: other.config });
    await until("the other's stream", () => ends.console.streams.length === 1);
    ends.console.report(reported());
    await until("it to be held", () => ends.log.some((line) => line.includes("is held")));
    ends.runner.stop();
    await ends.done;
    expect(
      ends.log.some((line) => line.includes("1 report of the product's own session was left")),
    ).toBe(true);
  });

  it("hands a signal over as one call, counts it delivered once the session took it, and writes nothing where it runs", async ({
    setup,
  }) => {
    const { kept, driver, config, calls } = cloud();
    const made = setup({
      ships: driver,
      config: { ...config, secrets: { env: { GIT_TOKEN: "git.token" }, files: {} } },
      before: (at: FakeConsole) => {
        at.secrets.set("git.token", TOKEN);
      },
    });
    made.console.signal({
      text: "Read this.",
      attachments: [
        { id: FILE, name: "plan.pdf", size: 2048, contentType: "application/pdf" },
        { id: PICTURE, name: "board.png", size: 1024, contentType: "image/png" },
      ],
    });
    await until("the signal to be counted", () => made.saved.at(-1)?.delivered === 1);
    expect(calls()).toHaveLength(1);
    expect(calls()[0]?.args).toEqual(["-p", "--cloud", kept.id, "--output-format", "json"]);
    const text = calls()[0]?.input ?? "";
    expect(text).toContain("Read this.");
    // A file and a picture are named with what writes them where the agent works: the command
    // takes words alone, and nothing is written here.
    expect(text).toContain("console agent signals me --files 1]");
    expect(text).toContain("plan.pdf");
    expect(text).toContain("board.png");
    expect(made.files.written).toEqual([]);
    // No secret of the account's is the call's, and no variable at all.
    expect(calls()[0]?.env).toEqual({});
    expect(JSON.stringify(calls()[0]?.args)).not.toContain(TOKEN);
    expect(text).not.toContain(TOKEN);
    expect(kept.messages).toEqual([text]);
    // The conversation is the session the settings name.
    expect(made.saved.at(-1)?.conversation).toBe(kept.id);
    expect(made.saved.at(-1)?.driver).toBe("claude-cloud");
    // The record is written a little after: the first session of a desk goes on with the
    // session the settings name, and says once that it is chosen at the product's page.
    await until("the line", () => made.console.lines("session_kept").length === 1);
    expect(made.console.record()).toContain("person: Read this.");
  });

  it("lets a turn go that nothing reports the end of, with no word that it completed, and hands the next signal over", async ({
    setup,
  }) => {
    const { kept, driver, config, calls } = cloud({}, true, SOON);
    const made = setup({ ships: driver, config });
    made.console.signal({ text: "Deploy it." });
    await until("the turn to be let go", () => made.console.lines("turn_unheard").length === 1);
    expect(made.console.record()).not.toContain("status: The turn completed.");
    expect(made.saved.at(-1)?.delivered).toBe(1);
    made.console.signal({ text: "And the docs." });
    await until("the second signal to be counted", () => made.saved.at(-1)?.delivered === 2);
    await until("its turn to be let go", () => made.console.lines("turn_unheard").length === 2);
    expect(calls()).toHaveLength(2);
    expect(kept.messages).toHaveLength(2);
    expect(kept.messages[1]).toContain("And the docs.");
    expect(kept.messages[1]).not.toContain("Deploy it.");
    expect(made.console.record()).not.toContain("status: The turn completed.");
  });

  it("names a signal of which nothing tells with the next message, and sends it no second time", async ({
    setup,
  }) => {
    const { world, kept, driver, config, calls } = cloud();
    const made = setup({ ships: driver, config, coolDownMs: 20 });
    world.next({ lost: "Error: the connection was closed before an answer" });
    made.console.signal({ text: "Deploy it." });
    await until("the line", () => made.console.lines("outcome_unknown").length === 1);
    expect(made.console.lines("outcome_unknown")).toEqual([{ numbers: "#1" }]);
    expect(made.saved.at(-1)?.delivered).toBe(1);
    expect(made.saved.at(-1)?.unsure).toEqual([[1, 1]]);
    made.console.signal({ text: "And the docs." });
    await until("the second signal to be counted", () => made.saved.at(-1)?.delivered === 2);
    expect(calls()).toHaveLength(2);
    const text = calls()[1]?.input ?? "";
    expect(text).toContain("Whether you took #1 is not known");
    expect(text).toContain("console agent signals me --json --before 2 --limit 1");
    expect(text).toContain("And the docs.");
    expect(text).not.toContain("Deploy it.");
    // One message reached the session: the first was not sent a second time.
    expect(kept.messages).toHaveLength(1);
  });

  it("keeps a signal whose call was never begun, as the runner stopped while its folder was made, whatever end it heard", async ({
    setup,
  }) => {
    let folder: ((made: Scratch) => void) | undefined;
    const { kept, driver, config, calls } = cloud(
      {},
      true,
      undefined,
      undefined,
      () =>
        new Promise((resolve) => {
          folder = resolve;
        }),
    );
    let stopped = false;
    const made = setup({
      ships: {
        ...driver,
        start: (options) => {
          const session = driver.start(options);
          return {
            ...session,
            stop: () => {
              stopped = true;
              return session.stop();
            },
          };
        },
      },
      config,
    });
    made.console.signal({ text: "Deploy it." });
    await until("the folder to be asked for", () => folder !== undefined);
    // The report of a turn the session ran before: an end of nothing that was handed over here.
    made.console.report(reported());
    await until("the report's words", () => made.console.record().includes("assistant: Deployed."));
    made.runner.stop();
    await until("the driver to be told", () => stopped);
    folder?.({
      path: "/tmp/console-runner-a1",
      write: async (name) => `/tmp/console-runner-a1/${name}`,
      remove: async () => undefined,
    });
    await made.done;
    // The session was sent nothing, so the signal is the runner's still: not delivered, and the
    // record says that it is sent again. A runner started after hands it over.
    expect(calls()).toEqual([]);
    expect(kept.messages).toEqual([]);
    expect(made.saved.at(-1)?.delivered ?? 0).toBe(0);
    expect(made.console.lines("sent_again")).toHaveLength(1);
    expect(made.console.lines("outcome_unknown")).toEqual([]);
  });

  it("keeps a signal the session did not take, says why in the product's words, and counts nothing", async ({
    setup,
  }) => {
    const { world, kept, driver, config, calls } = cloud();
    world.sessions.delete(kept.id);
    const made = setup({ ships: driver, config, coolDownMs: 60_000 });
    made.console.signal({ text: "Deploy it." });
    await until("the refusal", () => made.console.lines("no_session").length === 1);
    expect(made.console.record().join("\n")).toContain(`Session not found: ${kept.id}`);
    expect(calls()).toHaveLength(1);
    expect(made.saved.at(-1)?.delivered ?? 0).toBe(0);
    expect(made.console.lines("outcome_unknown")).toEqual([]);
  });

  it("starts nothing where the settings name no session, and says what is needed", async ({
    setup,
  }) => {
    const { driver, config, calls } = cloud({}, false);
    const made = setup({ ships: driver, config, coolDownMs: 60_000 });
    made.console.signal({ text: "Deploy it." });
    await until("the line", () => made.console.lines("no_session").length === 1);
    expect(made.console.lines("no_session")).toEqual([{ why: "unset" }]);
    expect(calls()).toEqual([]);
    expect(made.saved.at(-1)?.delivered ?? 0).toBe(0);
  });

  it("says a product nobody is signed in to as that, and sends the signal once somebody is", async ({
    setup,
  }) => {
    const { world, kept, driver, config } = cloud({ signedIn: false });
    const made = setup({ ships: driver, config, coolDownMs: 20 });
    made.console.signal({ text: "Deploy it." });
    await until("the line", () => made.console.lines("not_signed_in").length >= 1);
    expect(made.saved.at(-1)?.delivered ?? 0).toBe(0);
    expect(kept.messages).toEqual([]);
    world.state.signedIn = true;
    await until("the signal to be counted", () => made.saved.at(-1)?.delivered === 1);
    expect(kept.messages).toHaveLength(1);
    expect(kept.messages[0]).toContain("Deploy it.");
  });

  it("sends a message the session took no second time, where the next one is refused and handed over again", async ({
    setup,
  }) => {
    // The first message's turn runs on where the product works, and nothing ends it here.
    const { world, kept, driver, config, calls } = cloud();
    const made = setup({ ships: driver, config, coolDownMs: 20 });
    made.console.signal({ text: "Deploy it." });
    await until("the first to be counted", () => made.saved.at(-1)?.delivered === 1);
    // Nobody is signed in by the time the second is called.
    world.state.signedIn = false;
    made.console.signal({ text: "And tag it." });
    await until("the refusal", () => made.console.lines("not_signed_in").length >= 1);
    expect(made.saved.at(-1)?.delivered).toBe(1);
    world.state.signedIn = true;
    await until("the second to be counted", () => made.saved.at(-1)?.delivered === 2);
    // The first is in the one call that took it, and in none after: the runner hands over
    // again what is still in the driver's hands, and the driver said `taken` of the first.
    expect(calls().filter((call) => call.input.includes("Deploy it."))).toHaveLength(1);
    expect(calls().filter((call) => call.input.includes("And tag it.")).length).toBeGreaterThan(1);
    expect(kept.messages).toHaveLength(2);
    expect(kept.messages[1]).toContain("And tag it.");
    expect(kept.messages[1]).not.toContain("Deploy it.");
    expect(made.console.lines("outcome_unknown")).toEqual([]);
  });

  it("goes on in the same session after a reset, and tells the agent and the record so, never that the conversation is new", async ({
    setup,
  }) => {
    const { kept, driver, config, calls } = cloud();
    const made = setup({
      ships: driver,
      config,
      state: { delivered: 0, conversation: kept.id, driver: "claude-cloud" },
    });
    made.console.signal({ text: "Deploy it." });
    await until("the first signal to be counted", () => made.saved.at(-1)?.delivered === 1);
    made.console.signal({ kind: "reset", text: "Start over with the docs." });
    await until("the reset to be counted", () => made.saved.at(-1)?.delivered === 2);
    expect(calls()).toHaveLength(2);
    const text = calls()[1]?.input ?? "";
    expect(text).toContain("and this is the conversation you were in");
    expect(text).toContain("your driver begins none from here");
    expect(text).not.toContain("this is a new conversation");
    expect(text).not.toContain("nothing of the one before");
    expect(text).toContain("Start over with the docs.");
    // The conversation is kept, the console is told that the session goes on with one, and
    // whoever reset the account reads on the record that it did.
    expect(made.saved.at(-1)?.conversation).toBe(kept.id);
    expect(made.console.begun.map((begun) => begun.resumed)).toEqual([true, true]);
    await until("the record's line", () => made.console.lines("session_kept", 2).length === 1);
    expect(kept.messages).toHaveLength(2);
  });

  it("says the same of a new conversation the account asked for itself", async ({ setup }) => {
    const { kept, driver, config, calls } = cloud();
    const made = setup({
      ships: driver,
      config,
      account: MIRA.id,
      state: { delivered: 0, conversation: kept.id, driver: "claude-cloud" },
    });
    made.console.signal({ kind: "reset", by: MIRA, text: "The thread grew long." });
    // Its own reset is counted as soon as the runner keeps it, and handed over after.
    await until("its words to be handed over", () => calls().length === 1);
    const text = calls()[0]?.input ?? "";
    expect(text).toContain(
      "You asked for a new conversation (console agent reset me), and this is the one you were in",
    );
    expect(text).not.toContain("it is a new one");
    expect(made.saved.at(-1)?.conversation).toBe(kept.id);
  });

  it("begins nothing anew for a new day, where the desk asks for a conversation a day", async ({
    setup,
  }) => {
    const { kept, driver, config, calls } = cloud({}, true, SOON);
    const made = setup({ ships: driver, config: { ...config, conversation: "daily" } });
    made.console.signal({ text: "Deploy it." });
    await until("the turn to be let go", () => made.console.lines("turn_unheard").length === 1);
    made.console.signal({ kind: "wake", source: "schedule", key: "day", text: "A new day." });
    await until("the wake to be counted", () => made.saved.at(-1)?.delivered === 2);
    // One session of the runner's still: the wake went into it, with no words of a session begun.
    expect(made.console.begun).toHaveLength(1);
    expect(calls()).toHaveLength(2);
    expect(calls()[1]?.input ?? "").not.toContain("· session]");
    expect(kept.messages).toHaveLength(2);
  });
});

const LIMIT = "You've hit your usage limit. Try again later.";
const SHORT = { coolDownMs: 50, maxCoolDownMs: 50 };
/** A limit that is waited out for as long as the test runs. */
const LONG = { coolDownMs: 60_000, maxCoolDownMs: 60_000 };
/** What the state file holds, as a runner started after reads it. */
const stateOf = (made: Made): RunnerState | undefined =>
  runnerStateOf(JSON.stringify(made.saved.at(-1)));

// A message is taken here while the turn of the one before it runs still, and that turn's end is
// reported whatever became of the call: what the record holds of the first is its own (ADR-0384).
describe.concurrent("a turn that runs where the claude-cloud product works, as the message after it goes another way", () => {
  for (const [how, answer, line] of [
    ["is lost", { lost: "Error: the connection was closed before an answer" }, "outcome_unknown"],
    ["meets the usage limit", { refuses: LIMIT }, "limit_reached"],
  ] as const) {
    it(`is done with once its end is reported, where that message ${how}`, async ({ setup }) => {
      const { world, kept, driver, config } = cloud();
      const made = setup({ ships: driver, config, ...SHORT });
      made.console.signal({ text: "DEPLOY-A" });
      await until("the first to be counted", () => stateOf(made)?.delivered === 1);
      world.next(answer);
      made.console.signal({ text: "ASK-B" });
      await until("the line", () => made.console.lines(line).length === 1);
      expect(stateOf(made)?.told).toEqual({ unanswered: [[1, 1]] });
      made.console.report(reported());
      await made.console.turnOver();
      await until("nothing to be told of", () => stateOf(made)?.told === undefined);
      made.console.signal({ text: "ASK-C" });
      await until("the third", () => kept.messages.join().includes("ASK-C"));
      expect(kept.messages.slice(1).join()).not.toMatch(/turn with #1|done with #1|begun with #1/);
      expect(kept.messages.slice(1).join()).not.toContain("DEPLOY-A");
    });
  }

  // What the turn began with is not all it settles: the word of a cut it read, and what it was
  // told is in doubt, are the agent's too, also where a message behind it was refused meanwhile.
  it("is an end for the word of a cut it began with, where the message after it met the limit", async ({
    setup,
  }) => {
    const { world, kept, driver, config } = cloud();
    const made = setup({
      ships: driver,
      config,
      ...LONG,
      state: {
        delivered: 1,
        conversation: kept.id,
        driver: "claude-cloud",
        told: { unanswered: [[1, 1]] },
        atWork: {
          since: Date.now() - 60_000,
          seen: Date.now(),
          session: "s",
          turn: true,
          away: true,
          signals: [1],
        },
      },
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
      },
    });
    await until("the word of the cut", () => kept.messages.length === 1);
    expect(kept.messages[0]).toMatch(/lost sight of your turn[\s\S]*not said again: #1 /);
    world.next({ refuses: LIMIT });
    made.console.signal({ text: "ASK-B" });
    await until("the limit", () => made.console.lines("limit_reached").length === 1);
    made.console.report(reported());
    await made.console.turnOver();
    await until("nothing to be told of", () => stateOf(made)?.told === undefined);
    expect(stateOf(made)?.cut).toBeUndefined();
    made.console.signal({ text: "ASK-C" });
    await until("the third", () => kept.messages.join().includes("ASK-C"));
    expect(kept.messages.slice(1).join()).not.toMatch(/lost sight of your turn|#1\b/);
  });

  it("is an end for the doubt it was told of, where the message after it met the limit", async ({
    setup,
  }) => {
    const { world, kept, driver, config } = cloud();
    world.next({ lost: "Error: the connection was closed before an answer" });
    const made = setup({ ships: driver, config, ...LONG });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the line", () => made.console.lines("outcome_unknown").length === 1);
    made.console.signal({ text: "ASK-B" });
    await until("the second", () => kept.messages.length === 1);
    expect(kept.messages[0]).toContain("Whether you took #1 is not known");
    world.next({ refuses: LIMIT });
    made.console.signal({ text: "ASK-C" });
    await until("the limit", () => made.console.lines("limit_reached").length === 1);
    made.console.report(reported());
    await made.console.turnOver();
    await until("no doubt to be kept", () => stateOf(made)?.unsure === undefined);
    made.console.signal({ text: "ASK-D" });
    await until("the last", () => kept.messages.join().includes("ASK-D"));
    expect(kept.messages.slice(1).join()).not.toContain("Whether you took");
  });

  it("is over for a message on its way that names what it began with, also where that one is lost", async ({
    setup,
  }) => {
    const { world, kept, driver, config, calls } = cloud();
    const made = setup({ ships: driver, config, ...SHORT });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    world.next({ refuses: LIMIT });
    made.console.signal({ text: "ASK-B" });
    await until("the limit", () => made.console.lines("limit_reached").length === 1);
    world.next({ holds: true });
    // Handed over anew with the first, which it names, and the call is under way.
    await until("the third call", () => (calls()[2]?.input ?? "") !== "");
    expect(calls()[2]?.input).toContain("not said again: #1 ");
    made.console.report(reported());
    await made.console.turnOver();
    calls()[2]?.answer({ lost: "Error: the connection was closed before an answer" });
    await until("the line", () => made.console.lines("outcome_unknown").length === 1);
    // The second alone: the agent is done with the first, and nothing of it is in doubt.
    expect(stateOf(made)?.unsure).toEqual([[2, 2]]);
    expect(made.console.lines("outcome_unknown")[0]).toMatchObject({ numbers: "#2" });
    made.console.signal({ text: "ASK-C" });
    await until("the next", () => kept.messages.join().includes("ASK-C"));
    expect(kept.messages.at(-1)).toContain("Whether you took #2 is not known");
  });

  it("is over for what a lost message named and put in doubt, where its end is told of after", async ({
    setup,
  }) => {
    const { world, kept, driver, config, calls } = cloud();
    const made = setup({ ships: driver, config, ...SHORT });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    world.next({ refuses: LIMIT }, { lost: "Error: the connection was closed before an answer" });
    made.console.signal({ text: "ASK-B" });
    await until("the line", () => made.console.lines("outcome_unknown").length === 1);
    expect(calls()[2]?.input).toContain("not said again: #1 ");
    expect(stateOf(made)?.unsure).toEqual([[1, 2]]);
    made.console.report(reported());
    await made.console.turnOver();
    await until("the first to be done with", () => stateOf(made)?.unsure?.[0]?.[0] === 2);
    made.console.signal({ text: "ASK-C" });
    await until("the next", () => kept.messages.join().includes("ASK-C"));
    expect(kept.messages.at(-1)).toContain("Whether you took #2 is not known");
  });

  it("is not said to have ended while nothing says so, where that message is refused", async ({
    setup,
  }) => {
    const { world, kept, driver, config } = cloud();
    const made = setup({ ships: driver, config, ...SHORT });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    world.next({ refuses: CLAUDE_CLOUD_REFUSALS.signedOut });
    made.console.signal({ text: "ASK-B" });
    await until("the second", () => kept.messages.length === 2);
    expect(kept.messages[1]).toContain(
      "Nothing says that your turn with #1, above in this conversation, is over.",
    );
    expect(kept.messages[1]).not.toContain("Your turn ended");
    expect(kept.messages[1]).not.toContain("DEPLOY-A");
  });

  it("is no part of a usage limit the driver said before it was handed over, and is handed over once", async ({
    setup,
  }) => {
    const { world, kept, driver, config, calls } = cloud();
    world.next({ holds: true });
    let limits: (() => void) | undefined;
    const made = setup({
      ships: driver,
      config,
      ...SHORT,
      // The runner writes down that it is at the second message before it hands it over: the
      // driver says the limit of the first meanwhile, which the runner reads once that is done.
      saveMs: ({ atWork }) => {
        if (limits === undefined || !isIn(rangesListed(atWork?.signals), 2)) {
          return 0;
        }
        limits();
        limits = undefined;
        return 20;
      },
    });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first call", () => calls().length === 1);
    limits = () => calls()[0]?.answer({ refuses: LIMIT });
    made.console.signal({ text: "ASK-B" });
    await until("the first after the limit", () => kept.messages.join().includes("DEPLOY-A"));
    await until("both to be counted", () => stateOf(made)?.delivered === 2);
    expect(made.console.lines("limit_reached")).toHaveLength(1);
    expect(kept.messages.join().split("ASK-B")).toHaveLength(2);
    expect(kept.messages.join().split("DEPLOY-A")).toHaveLength(2);
  });

  it("is over by a report that came while no session was open, after a refusal that ended it", async ({
    setup,
  }) => {
    const { world, kept, driver, config } = cloud();
    const made = setup({ ships: driver, config, coolDownMs: 60, maxCoolDownMs: 60 });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    world.next({ refuses: CLAUDE_CLOUD_REFUSALS.signedOut });
    made.console.signal({ text: "ASK-B" });
    await until("the refusal", () =>
      made.console.record().some((line) => line.startsWith("error:")),
    );
    made.console.report(reported({ read: { said: [[1, 1]], named: [] } }));
    await until("the second", () => kept.messages.length === 2);
    expect(made.log.some((line) => line.includes("is held for the next one"))).toBe(true);
    expect(kept.messages[1]).toContain("ASK-B");
    expect(kept.messages[1]).not.toContain("#1");
    await until("its lines", () =>
      [...made.console.kept.values()].flat().some(({ text }) => text === "Deployed."),
    );
  });

  it("is over by a report that waited for the runner started after, which says nothing of it to the agent", async ({
    setup,
  }) => {
    const one = cloud();
    const made = setup({ ships: one.driver, config: one.config });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    made.runner.stop();
    await made.done;
    const state = stateOf(made);
    expect(state?.turns).toEqual([
      { signals: [[1, 1]], says: { said: [[1, 1]], named: [] }, cut: true },
    ]);
    const after = setup({
      ships: one.driver,
      config: one.config,
      state,
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
        at.report(reported({ read: { said: [[1, 1]], named: [] } }));
      },
    });
    await after.console.turnOver();
    await until("nothing to be told of", () => stateOf(after)?.cut === undefined);
    expect(stateOf(after)).not.toHaveProperty("turns");
    expect(stateOf(after)).not.toHaveProperty("told");
    // No turn is spent on it, and what comes next says nothing of it.
    expect(one.kept.messages).toHaveLength(1);
    after.console.signal({ text: "ASK-B" });
    await until("the next", () => one.kept.messages.length === 2);
    expect(one.kept.messages[1]).not.toContain("#1");
  });

  it("is over by such a report before a message is made of what came with it", async ({
    setup,
  }) => {
    const one = cloud();
    const made = setup({ ships: one.driver, config: one.config });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    made.runner.stop();
    await made.done;
    // A person's word reaches the runner as the session begins, with the report not heard yet: an
    // agent that was cut before too waits, and is handed such a word at once.
    const since = Date.now() - 5000;
    const before = { since, at: since, by: "lost", turn: true, away: true, times: 1, signals: [1] };
    let begins = (): void => {};
    const driver: Driver = {
      ...one.driver,
      start(options) {
        begins();
        return one.driver.start(options);
      },
    };
    const after = setup({
      ships: driver,
      config: one.config,
      coolDownMs: 20,
      state: runnerStateOf(JSON.stringify({ ...stateOf(made), cut: before })),
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
        at.report(reported({ read: { said: [[1, 1]], named: [] } }));
        at.signal({ text: "ASK-B" });
        begins = () => at.signal({ text: "ASK-C" });
      },
    });
    await until("what came", () => one.kept.messages.slice(1).join().includes("ASK-C"));
    await until("nothing to be told of", () => stateOf(after)?.cut === undefined);
    expect(one.kept.messages.slice(1).join()).not.toMatch(/lost sight of your turn|#1\b/);
  });

  it("is over by a report to the runner started after, as the word of its cut is lost", async ({
    setup,
  }) => {
    const one = cloud();
    const made = setup({ ships: one.driver, config: one.config });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    made.runner.stop();
    await made.done;
    one.world.next({ lost: "Error: the connection was closed before an answer" });
    const after = setup({
      ships: one.driver,
      config: one.config,
      state: stateOf(made),
      coolDownMs: 60,
      maxCoolDownMs: 60,
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
      },
    });
    await until("the line", () => after.console.lines("outcome_unknown").length === 1);
    after.console.report(reported({ read: { said: [[1, 1]], named: [] } }));
    await after.console.turnOver();
    await until("nothing to be told of", () => stateOf(after)?.cut === undefined);
    after.console.signal({ text: "ASK-B" });
    await until("the next", () => one.kept.messages.length === 2);
    expect(one.kept.messages[1]).toContain("ASK-B");
    expect(one.kept.messages[1]).not.toContain("#1");
  });

  it.for([
    ["on the same machine", (state: RunnerState | undefined) => state],
    // As the account moves between a machine and the console (ADR-0392), going on in one session.
    [
      "at the place the account moved to",
      (state: RunnerState | undefined) => runnerStateOf(JSON.stringify(leftOf(state))),
    ],
  ] as const)(
    "is not said to have ended by the runner started after %s, where the one before it would not",
    async ([, next], { setup }) => {
      const one = cloud();
      const made = setup({ ships: one.driver, config: one.config, coolDownMs: 600_000 });
      made.console.signal({ text: "DEPLOY-A" });
      await until("the first to be counted", () => stateOf(made)?.delivered === 1);
      one.world.next({ refuses: CLAUDE_CLOUD_REFUSALS.signedOut });
      made.console.signal({ text: "ASK-B" });
      await until("the refusal", () =>
        made.console.record().some((line) => line.startsWith("error:")),
      );
      made.runner.stop();
      await made.done;
      const after = setup({
        ships: one.driver,
        config: one.config,
        state: next(stateOf(made)),
        before: (at: FakeConsole) => {
          at.says.delivered = 1;
          at.signal({ text: "DEPLOY-A" });
          at.signal({ text: "ASK-B" });
        },
      });
      await until("the second", () => one.kept.messages.length === 2);
      expect(one.kept.messages[1]).toContain(
        "Nothing says that your turn with #1, above in this conversation, is over.",
      );
      expect(one.kept.messages[1]).not.toContain("ended before you were done");
      after.console.report(reported({ read: { said: [[2, 2]], named: [[1, 1]] } }));
      await after.console.turnOver();
      await until("both to be done with", () => stateOf(after)?.told === undefined);
    },
  );

  it("is not called ended at a usage limit of the call behind it, nor its sub-agents", async ({
    setup,
  }) => {
    const { world, kept, driver, config } = cloud();
    const made = setup({ ships: driver, config, ...SHORT });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    world.next({ refuses: LIMIT });
    made.console.signal({ text: "ASK-B" });
    await until("the second", () => kept.messages.length === 2);
    const said = kept.messages[1] ?? "";
    expect(said).toContain("Your product's usage limit stopped you at");
    expect(said).toContain("what you were being handed was refused");
    expect(said).toContain(
      "Nothing says that your turn with #1, above in this conversation, is over.",
    );
    for (const word of ["ended where it was", "sub-agent", "Go on with what you were doing"]) {
      expect(said).not.toContain(word);
    }
    // Nor where it had ended well before, or none had run: then no word is of a turn at all.
    for (const isAnswered of [true, false]) {
      const at = cloud();
      const next = setup({ ships: at.driver, config: at.config, ...SHORT });
      if (isAnswered) {
        next.console.signal({ text: "DEPLOY-A" });
        await until("the first to be counted", () => stateOf(next)?.delivered === 1);
        next.console.report(reported({ session: at.kept.id }));
        await next.console.turnOver();
      }
      at.world.next({ refuses: LIMIT });
      next.console.signal({ text: "ASK-B" });
      await until("the message", () => at.kept.messages.join().includes("ASK-B"));
      const text = at.kept.messages.at(-1) ?? "";
      expect(text).toContain("what you were being handed was refused");
      expect(text).not.toContain("ended where it was");
      expect(text).not.toContain("Nothing says");
    }
  });

  it("ends for the messages it read, and the next turn's stay the agent's to answer", async ({
    setup,
  }) => {
    const { world, kept, driver, config } = cloud();
    const made = setup({ ships: driver, config, ...SHORT });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    made.console.signal({ text: "ASK-B" });
    await until("the second to be counted", () => stateOf(made)?.delivered === 2);
    // The report of the first turn is read once the second was taken.
    made.console.report(reported({ read: { said: [[1, 1]], named: [] } }));
    await made.console.turnOver();
    await until("the first to be done with", () => stateOf(made)?.turns?.length === 1);
    expect(stateOf(made)).toMatchObject({
      told: { unanswered: [[2, 2]] },
      atWork: { signals: [[2, 2]] },
    });
    // The turn of the second dies, and nothing reports it: it is named with the next message.
    world.next({ refuses: LIMIT });
    made.console.signal({ text: "ASK-C" });
    await until("the third", () => kept.messages.length === 3);
    expect(kept.messages[2]).toContain("Nothing says that your turn with #2, above in this");
    expect(kept.messages[2]).not.toContain("#1");
  });

  it("is over with nobody told how, where a turn after it is reported and it never was", async ({
    setup,
  }) => {
    const { kept, driver, config } = cloud();
    const made = setup({ ships: driver, config });
    for (const [at, text] of ["DEPLOY-A", "ASK-B"].entries()) {
      made.console.signal({ text });
      await until(text, () => stateOf(made)?.delivered === at + 1);
    }
    made.console.report(reported({ read: { said: [[2, 2]], named: [] } }));
    await until("the first to be named", () => kept.messages.length === 3);
    expect(kept.messages[2]).toContain("Nothing says that your turn with #1, above in this");
    expect(kept.messages[2]).not.toContain("DEPLOY-A");
    // What an outsider or the agent wrote as a number nobody was handed settles nothing.
    made.console.report(reported({ key: "b", read: { said: [[9, 9]], named: [] } }));
    await until("the end to be heard", () => {
      const ends = made.console.record().filter((line) => line === "status: The turn completed.");
      return ends.length === 2;
    });
    expect(stateOf(made)?.told).toEqual({ unanswered: [[1, 1]] });
  });

  it("is not named as above where the settings name another session since", async ({ setup }) => {
    for (const how of ["at the limit", "cut"] as const) {
      const one = cloud();
      const made = setup({ ships: one.driver, config: one.config, ...SHORT });
      made.console.signal({ text: "DEPLOY-A" });
      await until("the first to be counted", () => stateOf(made)?.delivered === 1);
      if (how === "at the limit") {
        one.world.next({ refuses: LIMIT });
        made.console.signal({ text: "ASK-B" });
        await until("the limit", () => made.console.lines("limit_reached").length === 1);
        made.runner.stop();
        await made.done;
      }
      const state = stateOf(made);
      expect(state?.atWork === undefined).toBe(how === "at the limit");
      const other = cloud({}, true, undefined, one.world);
      expect(other.kept.id).not.toBe(one.kept.id);
      const after = setup({
        ships: other.driver,
        config: other.config,
        state,
        before: (at: FakeConsole) => {
          at.says.delivered = 1;
          at.signal({ text: "DEPLOY-A" });
          at.signal({ text: "ASK-B" });
        },
      });
      await until("both to be counted", () => stateOf(after)?.delivered === 2);
      const said = other.kept.messages.join();
      expect(said.split("DEPLOY-A"), how).toHaveLength(2);
      expect(said, how).toContain("ASK-B");
      expect(said, how).not.toContain("above in this conversation");
    }
  });
});
