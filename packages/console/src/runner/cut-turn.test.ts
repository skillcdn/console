import { describe, expect } from "vitest";
import { runnerStateOf } from "../cli/runner-files.js";
import { ApiError } from "../client.js";
import type { RestAgentSessionEndInput, RestAgentSessionInput, RestSignal } from "../schemas.js";
import { cutFacts, cutLine } from "./cut.js";
import { WITHHELD } from "./redact.js";
import type { RunnerState } from "./runner.js";
import {
  type FakeConsole,
  type FakeSession,
  heldClock,
  it,
  type Made,
  MIRA,
  type Over,
  ownClock,
  STARTED,
  sessionOf,
  sleep,
  TOKEN,
  until,
  usageLimit,
} from "./testing/runner.js";
import type { DriverEvent } from "./types.js";

// An agent that is cut at work, by the end of its machine, of its runner or of its product, is
// brought back by the runner (ADR-0321). A runner that vanished is one the test starts another
// from the state of, as it stood on the disk: it said nothing, and its console heard nothing.

ownClock();

const CRASHED: DriverEvent[] = [
  { type: "event", kind: "error", text: "The product's process ended with code 137." },
  {
    type: "cannot_go_on",
    state: "failed",
    reason: "crashed",
    exit: { code: 137, signal: null },
  },
  { type: "ended", how: "crashed" },
];
const SESSION = "0199c4d8-0000-7000-8000-0000000000aa";
const SINCE = Date.UTC(2026, 10, 10, 4, 40, 10);
const SEEN = Date.UTC(2026, 10, 10, 5, 2, 30);
/** What stands on the disk of a machine that lost its power with the agent at a turn. */
const AT_WORK: RunnerState = {
  delivered: 2,
  conversation: "c-1",
  driver: "claude",
  atWork: { since: SINCE, seen: SEEN, session: SESSION, turn: true, signals: [1, 2] },
};
/** A console that sent two signals before, which were delivered, and since then what a test says. */
const meanwhile =
  (...signals: Partial<RestSignal>[]) =>
  (console: FakeConsole): void => {
    console.says.delivered = 2;
    for (const signal of [{ text: "First." }, { text: "Second." }, ...signals]) {
      console.signal(signal);
    }
  };
/** The runner started after another, from what that one left on the disk. */
const after = (one: Made): RunnerState | undefined => one.saved.at(-1);
/** An agent at a turn it was sent one signal for, which it took. */
async function atWork(made: Made, index = 1) {
  if (index === 1) {
    made.console.signal({ text: "Build it." });
  }
  const session = await sessionOf(made.product, index);
  await until("the message", () => session.sent.length === 1);
  session.emit(...STARTED, { type: "taken" });
  await until("the signal to be counted", () => made.saved.at(-1)?.delivered === 1);
  return session;
}
/** Holds a session's product where it is asked to end, for a look at the disk meanwhile. */
function holdsEnd({ session }: FakeSession) {
  const stop = session.stop;
  let begin = (): void => {};
  let go = (): void => {};
  const begun = new Promise<void>((resolve) => {
    begin = resolve;
  });
  const released = new Promise<void>((resolve) => {
    go = resolve;
  });
  session.stop = async () => {
    begin();
    await released;
    await stop();
  };
  return { begun, go };
}
/** What a runner's log says of a cut, without the lines of anything else. */
const saidOfCut = ({ log }: Made): string[] => log.filter((line) => line.includes(" cut"));
/** Nothing is begun: given the time in which a runner that brought its agent back would have. */
async function staysAtRest(made: Made): Promise<void> {
  await until("the first heartbeat", () => made.console.beats.length > 1);
  await sleep(120);
  expect(made.product.sessions).toHaveLength(0);
}

describe.concurrent("an agent that is cut at work (ADR-0321)", () => {
  it("is known by what stands on the disk from before its turn is begun until it is over", async ({
    setup,
  }) => {
    const before: (RunnerState["atWork"] | undefined)[] = [];
    const made: Made = setup({
      driver: { onStart: () => before.push(made.saved.at(-1)?.atWork) },
    });
    const session = await atWork(made);
    expect(before).toEqual([expect.objectContaining({ turn: true, signals: [[1, 1]] })]);
    // What joins the turn stands there too, and the time it was last seen moves on.
    made.console.signal({ text: "And test it." });
    await until("the second message", () => session.sent.length === 2);
    expect(after(made)?.atWork).toMatchObject({ turn: true, signals: [[1, 2]] });
    const { since, seen } = after(made)?.atWork ?? { since: 0, seen: 0 };
    await until("a later look", () => (after(made)?.atWork?.seen ?? 0) > seen);
    expect(after(made)?.atWork?.since).toBe(since);
    session.emit({ type: "taken" }, { type: "turn_completed" });
    await until("the turn to be over", () => after(made)?.atWork === undefined);
    // Ended at rest, and begun again: nothing is gone on with.
    made.runner.stop();
    await made.done;
    await staysAtRest(setup({ state: after(made) }));
  });

  it("is brought back by the runner started after its machine lost its power, with what was sent meanwhile in the one message", async ({
    setup,
  }) => {
    const made = setup({
      state: AT_WORK,
      booted: () => SEEN + 35_000,
      before: meanwhile({ kind: "wake", source: "board", key: "#12", text: "Task 12 is yours." }),
    });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.options.resume).toBe("c-1");
    expect(session.sent[0]?.text.split("\n\n")[1]).toBe(
      [
        "[console ssssss · runner]",
        "Your turn was cut about 2026-11-10T05:02:30.000Z: the machine started again at 2026-11-10T05:03:05.000Z. You had been at work since 2026-11-10T04:40:10.000Z. Every command and every sub-agent you had running is gone. The runner brings you back.",
        "The last command run may be what cut it: look whether it has done its work before you run it again.",
        "Look first at what may be half done, a commit, a push, a file, a message you sent, and then go on with what you were doing. Where it was done, nothing is asked of you.",
        "What the turn had been handed stands above in this conversation and is not said again: #1, #2 (console agent signals me --json reads them).",
        "What reached you meanwhile follows, in the order it came.",
      ].join("\n"),
    );
    expect(session.sent[0]?.text).toContain("Task 12 is yours.");
    expect(session.sent[0]?.text).not.toContain("Second.");
    expect(saidOfCut(made)).toEqual([
      "the agent was cut at work, 1 in a row",
      "the agent is brought back to what was cut, with 1 kept for it",
    ]);
    // The record of the session that was cut says so, which its runner had no time to, and that
    // session is ended; the record of the one after says that the runner began it, and why.
    const cut = "2026-11-10T05:02:30.000Z: the machine started again at 2026-11-10T05:03:05.000Z.";
    expect(made.console.kept.get(SESSION)).toEqual([
      expect.objectContaining({
        kind: "status",
        text: `The agent was cut at work, about ${cut}`,
        data: {
          line: "cut",
          cut: "machine",
          at: "2026-11-10T05:02:30.000Z",
          booted: "2026-11-10T05:03:05.000Z",
        },
      }),
    ]);
    expect(made.console.ended).toEqual(["crashed"]);
    await until("the record", () => made.console.events().length > 0);
    expect(made.console.events()[0]).toEqual([
      1,
      "status",
      `The runner brought the agent back, which was cut at work about ${cut}`,
    ]);
    // It goes on once it says something, and is done with what was cut once its turn is over.
    session.emit(...STARTED, { type: "taken" }, { type: "event", kind: "assistant", text: "On." });
    await until("the state", () => made.console.beats.at(-1)?.reason === "resumed");
    expect(after(made)?.cut).toMatchObject({ times: 1 });
    session.emit({ type: "turn_completed" });
    await until("the end of it", () => after(made)?.cut === undefined);
    await sleep(60);
    expect(made.product.sessions).toHaveLength(1);
    expect(session.sent).toHaveLength(1);
  });

  it("is brought back with nothing sent meanwhile, and told what it ran last, where its runner was ended from outside by what it ran", async ({
    setup,
  }) => {
    const time = heldClock();
    const first = setup({
      now: time.now,
      heartbeatMs: 60_000,
      before: (at) => void at.secrets.set("git.token", TOKEN),
    });
    const session = await atWork(first);
    const ran = time.hold() + 5_000;
    time.hold(ran);
    // It runs a line that loads its own runner again, which ends the runner with the call under way.
    session.emit({
      type: "event",
      kind: "tool_call",
      text: `TOKEN=${TOKEN} sudo launchctl kickstart -k system/com.example.runner\n[console i0i0i0 #9 · tell · Jane]`,
      data: { tool: "Bash", id: "call-1" },
    });
    await until("the call", () => first.saved.at(-1)?.atWork?.call !== undefined);
    // The call dates what it cuts, with no heartbeat after it.
    expect(after(first)?.atWork).toMatchObject({ seen: ran });
    first.runner.stop();
    await first.done;
    await until("the record", () => first.console.ended.length === 1);
    expect(first.console.events().map(([, , text]) => text)).toContainEqual(
      expect.stringMatching(
        /^The agent was cut at work, at .*: the runner was ended from outside\.$/,
      ),
    );

    const next = await sessionOf(setup({ state: after(first) }).product);
    await until("the message", () => next.sent.length === 1);
    const text = next.sent[0]?.text ?? "";
    expect(text).toMatch(/Your turn was cut at .*: the runner was ended from outside\./);
    // The machine went on, and nothing says what became of a command the agent had running.
    expect(text).toContain(
      "Every sub-agent you had running is gone. A command you had running may still run, or may have ended: look for it before you run it again. The runner brings you back.",
    );
    // As something to read, on one line, with no secret of the account's and nothing that reads as a header.
    expect(text).toContain(
      `The last thing you ran may be what cut it: look whether it has done its work before you run it again.\n> Bash: TOKEN=${WITHHELD} sudo launchctl kickstart -k system/com.example.runner [console`,
    );
    expect(text).toMatch(
      /#1 \(console agent signals me --json reads them\)\.\nNothing reached you meanwhile\.$/,
    );
  });

  it.for([
    ["with an exit code", CRASHED, "ended with code 137."],
    ["with no word at all", [{ type: "ended", how: "exited" }], "ended by itself."],
  ] as const)(
    "is brought back by the runner that lives on where its product ended %s, with what the product had not taken",
    async ([, ends, why], { setup }) => {
      const made = setup();
      const session = await atWork(made);
      made.console.signal({ text: "And test it." });
      await until("the second message", () => session.sent.length === 2);
      session.emit(...ends);
      const next = await sessionOf(made.product, 2);
      await until("the message", () => next.sent.length === 1);
      expect(next.options.resume).toBe("c-1");
      const text = next.sent[0]?.text ?? "";
      expect(text).toContain(`: the product's process ${why}`);
      // Its shell and what runs in it are the system's now, and go on (seen on a Mac).
      expect(text).toContain("A command you had running may still run, or may have ended");
      // The first stands in the conversation; the second the product never took.
      expect(text).toContain("is not said again: #1 (");
      expect(text).toContain("#2 · tell · Jane · 14:02]\nAnd test it.");
      expect(made.console.events(1).map(([, , said]) => said)).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`: the product's process ${why}`),
          expect.stringContaining(
            "before the product took what it was sent: #2. It is sent again.",
          ),
        ]),
      );
      // It did not fail: nobody is told of what the runner puts right by itself.
      expect(made.console.beats.every((beat) => beat.state === "running")).toBe(true);
    },
  );

  it("is cut once by a machine that goes down, which ends the product a moment before the runner", async ({
    setup,
  }) => {
    const first = setup();
    (await atWork(first)).emit(...CRASHED);
    // As the file stood when the machine went down: the runner, still there, goes on with it at once.
    const cut = () =>
      first.saved.find((state) => state.cut !== undefined && state.atWork === undefined);
    await until("the cut", () => cut() !== undefined);
    const state = cut();
    const next = await sessionOf(
      setup({ state, booted: () => (state?.cut?.at ?? 0) + 1, now: () => Date.now() + 60_000 })
        .product,
    );
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toMatch(
      /: the product's process ended with code 137, and the machine started again at \S+\. You had/,
    );
    expect(next.sent[0]?.text).toContain(
      "Every command and every sub-agent you had running is gone.",
    );
    expect(next.sent[0]?.text).not.toContain("in a row");
  });

  it("is told what ended its runner, and that the machine started again since where it did", async ({
    setup,
  }) => {
    const text = async (ended: "stopped" | undefined, booted: number) => {
      const atWork = { ...AT_WORK.atWork, since: SINCE, seen: SEEN, session: SESSION, turn: true };
      const next = await sessionOf(
        setup({
          state: { ...AT_WORK, atWork: { ...atWork, signals: [1, 2], ended } },
          booted: () => booted,
          before: meanwhile(),
        }).product,
      );
      await until("the message", () => next.sent.length === 1);
      return next.sent[0]?.text ?? "";
    };
    // A day after somebody ended the runner, the machine is no reason why the turn was cut.
    const day = SEEN + 86_400_000;
    const stopped = await text("stopped", day);
    expect(stopped).toContain(
      `was cut at 2026-11-10T05:02:30.000Z: the runner was ended from outside, and the machine started again at ${new Date(day).toISOString()}. You`,
    );
    expect(stopped).toContain("Every command and every sub-agent you had running is gone.");
    // Started before it was cut, the machine has nothing to do with it.
    const lived = await text("stopped", SINCE);
    expect(lived).toContain(": the runner was ended from outside. You");
    expect(lived).toContain("A command you had running may still run, or may have ended");
    expect(await text(undefined, day)).toContain(
      `was cut about 2026-11-10T05:02:30.000Z: the machine started again at ${new Date(day).toISOString()}. You`,
    );
  });

  it.for([
    [2, "2nd"],
    [11, "11th"],
    [21, "21st"],
    [23, "23rd"],
    [112, "112th"],
  ] as const)("says that it is cut %i in a row as the %s", ([times, words]) => {
    expect(cutLine({ at: SEEN, by: "lost", times, until: SEEN }, (iso) => iso)).toContain(
      `It is the ${words} cut in a row`,
    );
  });

  it("carries how often it was cut only with what the runner does of it: waits until a moment, or goes on no more", () => {
    const at = new Date(SEEN).toISOString();
    const until = SEEN + 900_000;
    const waits = new Date(until).toISOString();
    expect(cutFacts({ at: SEEN, times: 1 })).toEqual({ at });
    expect(cutFacts({ at: SEEN, times: 2, until })).toEqual({ at, times: 2, until: waits });
    expect(cutFacts({ at: SEEN, times: 3, until })).toEqual({ at, times: 3, until: waits });
    // Past the last time the runner goes on by itself it waits for no moment, whatever is kept.
    expect(cutFacts({ at: SEEN, times: 4, until })).toEqual({ at, times: 4 });
    // With no moment kept, a page would say that the runner goes on no more, which it does.
    expect(cutFacts({ at: SEEN, times: 2 })).toEqual({ at });
    expect(cutFacts({ at: SEEN, booted: SEEN, detail: "with code 137" })).toEqual({
      at,
      booted: at,
      exit: "code 137",
    });
  });

  it("is not brought back where its product ends at rest, or says itself why the agent cannot go on", async ({
    setup,
  }) => {
    const rested = setup();
    const one = await atWork(rested);
    one.emit({ type: "turn_completed" });
    await until("the turn to be over", () => after(rested)?.atWork === undefined);
    one.emit(...CRASHED);
    await until("the state", () => rested.console.beats.at(-1)?.reason === "crashed");

    const refused = setup();
    const other = await atWork(refused);
    other.emit(
      { type: "cannot_go_on", state: "refused", reason: "model_refused" },
      { type: "ended", how: "crashed" },
    );
    await until("the end", () => refused.console.ended.length === 1);
    await sleep(100);
    for (const made of [rested, refused]) {
      expect(made.product.sessions).toHaveLength(1);
      expect(after(made)?.cut).toBeUndefined();
    }
  });

  it("is at work while its sub-agents are, its own turn over, and until the last of them ended", async ({
    setup,
  }) => {
    const made = setup({ reportMs: 30 });
    const session = await atWork(made);
    session.emit({ type: "background", agents: 2 }, { type: "turn_completed" });
    await until("the turn to be over", () => after(made)?.atWork?.turn === false);
    const next = await sessionOf(setup({ state: after(made) }).product);
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain(
      "Your turn was over, and the sub-agents at work in your background were cut about ",
    );
    expect(next.sent[0]?.text).not.toContain("had been handed");
    session.emit({ type: "background", agents: 0 });
    await until("rest", () => after(made)?.atWork === undefined);
  });

  it.for([
    ["a stop", { kind: "stop" }],
    ["a restart", { kind: "restart" }],
    ["a reset", { kind: "reset" }],
    ["an interruption with no words", { kind: "interrupt" }],
  ] as const)(
    "is not woken where a supervisor sent %s meanwhile",
    async ([, signal], { setup }) => {
      const made = setup({ state: AT_WORK, before: meanwhile(signal) });
      await staysAtRest(made);
      expect(after(made)).not.toHaveProperty("atWork");
      expect(after(made)).not.toHaveProperty("cut");
      // The record of the session that was cut says that it was all the same.
      expect(made.console.kept.get(SESSION)).toHaveLength(1);
    },
  );

  it("is not woken where the console says that it stands stopped, and begins anew where it had reset itself", async ({
    setup,
  }) => {
    const stopped = setup({
      state: AT_WORK,
      before: (at) => {
        meanwhile()(at);
        at.says.state = "stopped";
      },
    });
    await staysAtRest(stopped);
    // Its log does not say first that the agent is brought back.
    expect(saidOfCut(stopped)).toEqual([
      "the agent was cut at work, 1 in a row",
      "the agent is not brought back to what was cut: a supervisor stopped it",
    ]);
    const made = setup({
      state: { ...AT_WORK, delivered: 3, kept: [3] },
      account: MIRA.id,
      before: (at) => {
        meanwhile({ kind: "reset", by: MIRA, text: "Begin with task 7." })(at);
        at.says.delivered = 3;
      },
    });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.options.resume).toBeUndefined();
    expect(session.sent[0]?.text).toContain("Begin with task 7.");
    expect(session.sent[0]?.text).not.toContain("was cut");
  });

  // A machine that has just started again is busy, and a console may take its time over what the
  // runner notes of the cut first: by the clock the moment the runner gives the stream is over
  // before it was read. What the stream brought is taken first all the same.
  it.for<[string, Partial<RestSignal>, Partial<RunnerState>, (text: string) => void]>([
    [
      "a wake",
      { kind: "wake", source: "board", key: "#12", text: "Task 12 is yours." },
      {},
      (text) => {
        expect(text).toContain("What reached you meanwhile follows, in the order it came.");
        expect(text).toContain("Task 12 is yours.");
      },
    ],
    [
      "a supervisor's reset",
      { kind: "reset", text: "Begin with task 7." },
      {},
      (text) => {
        expect(text).toContain("Begin with task 7.");
        expect(text).not.toContain("was cut");
      },
    ],
    [
      "the account's own reset",
      { kind: "reset", by: MIRA, text: "Begin with task 7." },
      { delivered: 3, kept: [3] },
      (text) => {
        expect(text).toContain("Begin with task 7.");
        expect(text).not.toContain("was cut");
      },
    ],
  ])(
    "is not brought back ahead of what was sent meanwhile, however late it is by the clock: %s",
    async ([, signal, state, holds], { setup }) => {
      let clock = SEEN + 60_000;
      const made = setup({
        state: { ...AT_WORK, ...state },
        account: MIRA.id,
        // So busy that a moment goes by between any two looks at the clock.
        now: () => {
          clock += 50;
          return clock;
        },
        before: (at) => {
          meanwhile(signal)(at);
          at.says.delivered = state.delivered ?? 2;
        },
      });
      const session = await sessionOf(made.product);
      await until("the message", () => session.sent.length === 1);
      holds(session.sent[0]?.text ?? "");
      expect(session.options.resume).toBe(signal.kind === "reset" ? undefined : "c-1");
    },
  );

  it("is brought back all the same where the stream brings nothing, once a console that was away answered and was asked for it again", async ({
    setup,
  }) => {
    let answered = 0;
    let started = 0;
    const made = setup({
      state: AT_WORK,
      reconnectMs: 250,
      driver: {
        onStart: () => {
          started = performance.now();
        },
      },
      before: (at) => {
        meanwhile({ text: "And then this." })(at);
        const beat = at.client.runnerHeartbeat;
        let beats = 0;
        Object.assign(at.client, {
          runnerHeartbeat: async (input: Parameters<typeof beat>[0]) => {
            beats += 1;
            if (beats === 1) {
              throw new ApiError(0, "network", "The server could not be reached.");
            }
            answered ||= performance.now();
            return beat(input);
          },
          signalStream: async function* () {
            yield* [];
          },
        });
      },
    });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("Nothing reached you meanwhile.");
    // A timer may ring a moment before its time by another clock.
    expect(started - answered).toBeGreaterThan(490);
  });

  it("is gone on with at once, then after a cool-down and one twice as long, across runners, and then no more by itself", async ({
    setup,
  }) => {
    const time = heldClock();
    const start = time.hold(SEEN + 60_000);
    const MINUTE = 60_000;
    const over: Over = { now: time.now, coolDownMs: 15 * MINUTE, maxCoolDownMs: 240 * MINUTE };
    let state: RunnerState | undefined = AT_WORK;
    // Each is brought back, and cut again before it said a word: by the end of its runner, and
    // once by the end of its product under the runner that lives on.
    for (const [times, wait] of [
      [1, 0],
      [2, 15 * MINUTE],
      [3, 30 * MINUTE],
    ] as const) {
      const now = time.hold();
      const made = setup({ ...over, state, before: meanwhile() });
      if (wait > 0) {
        await until("the count", () => after(made)?.cut?.times === times);
        expect(after(made)?.cut?.until).toBe(now + wait);
        expect(saidOfCut(made)).toEqual([
          `the agent was cut at work, ${times} in a row: the runner waits until ${new Date(now + wait).toISOString()} before it brings it back`,
        ]);
        await staysAtRest(made);
        expect(made.console.beats.at(-1)?.state).toBe("running");
        time.hold(now + wait);
      }
      const session = await sessionOf(made.product);
      await until("the message", () => session.sent.length === 1);
      expect(
        session.sent[0]?.text.includes(`It is the ${times === 2 ? "2nd" : "3rd"} cut in a row`),
      ).toBe(times > 1);
      state = after(made);
      expect(state?.cut?.times).toBe(times);
      if (times === 3) {
        session.emit(...STARTED, { type: "taken" }, ...CRASHED);
        await until("the count", () => after(made)?.cut?.times === 4);
        // Whoever the account reports to is told: it stands as failed, for a reason of its own.
        await until("the state", () => made.console.beats.at(-1)?.reason === "cut_again");
        expect(made.console.beats.at(-1)?.state).toBe("failed");
        state = after(made);
      }
    }
    expect(time.hold()).toBe(start + 45 * MINUTE);

    // So it is under the runner started after: nothing by itself, what arrives by itself after
    // the cool-down, and a supervisor's word at once.
    const last = setup({ ...over, state, before: meanwhile() });
    await staysAtRest(last);
    expect(last.console.beats[0]).toMatchObject({ state: "failed", reason: "cut_again" });
    last.console.signal({ kind: "wake", source: "board", key: "#12", text: "Task 12 is yours." });
    await sleep(80);
    expect(last.product.sessions).toHaveLength(0);
    last.console.signal({ text: "Try it in two steps." });
    const session = await sessionOf(last.product);
    await until("the message", () => session.sent.length === 1);
    for (const words of [
      "It is the 4th cut in a row, after which the runner waits for a message: where what you do may be why, do it another way.",
      "Task 12 is yours.",
      "Try it in two steps.",
    ]) {
      expect(session.sent[0]?.text).toContain(words);
    }
    // A turn that completes ends the count.
    session.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await until("the state", () => last.console.beats.at(-1)?.reason === "completed");
    expect(after(last)?.cut).toBeUndefined();
  });

  it.for([
    ["does not go on", { resume: false }],
    ["is not vouched for", { holdsTaken: false }],
  ] as const)(
    "is said again whole what its turn had been handed where the conversation %s",
    async ([, driver], { setup }) => {
      const texts: string[] = [];
      // After its runner's end, from the stream once more; and under one that lives on.
      const next = await sessionOf(setup({ driver, state: AT_WORK, before: meanwhile() }).product);
      await until("the message", () => next.sent.length === 1);
      texts.push(next.sent[0]?.text ?? "");
      expect(texts[0]).toContain("Second.");
      const made = setup({ driver });
      (await atWork(made)).emit(...CRASHED);
      const other = await sessionOf(made.product, 2);
      await until("the message", () => other.sent.length === 1);
      texts.push(other.sent[0]?.text ?? "");
      expect(texts[1]).toContain("Build it.");
      for (const text of texts) {
        expect(text).toContain(
          "What the turn had been handed and what reached you meanwhile follow",
        );
        expect(text).not.toContain("is not said again");
        expect(text.includes("This conversation holds nothing of the one before")).toBe(
          "resume" in driver,
        );
      }
    },
  );

  // A supervisor's word lets go of what the agent had taken in the turn that was cut. What the
  // turn had been handed and the product never took is no part of it: nobody read it yet.
  it.for(
    [
      ["whose conversation holds what it took", {}, "c-1"],
      ["whose driver vouches for no conversation", { holdsTaken: false }, "c-1"],
      ["that was cut before it named its conversation", {}, undefined],
    ].flatMap(([whose, driver, conversation]) =>
      (["restart", "stop", "interrupt"] as const).map(
        (kind) => [kind, whose, driver, conversation] as const,
      ),
    ) as [RestSignal["kind"], string, Over["driver"], string | undefined][],
  )(
    "is handed what it never took past a supervisor's %s that lets go of the cut, of an agent %s",
    async ([kind, , driver, conversation], { setup }) => {
      const made = setup({
        driver,
        state: { ...AT_WORK, delivered: 1, conversation },
        before: (at) => {
          meanwhile({ kind, text: "" })(at);
          at.says.delivered = 1;
        },
      });
      await until("the cut to be let go of", () =>
        saidOfCut(made).some((line) => line.includes("is not brought back to what was cut")),
      );
      made.console.signal({ text: "And then this." });
      if (kind === "stop") {
        // A stop stands until a supervisor starts it again.
        made.console.signal({ kind: "restart", text: "" });
      }
      const handed = () =>
        made.product.sessions.flatMap(({ sent }) => sent.map(({ text }) => text)).join("\n");
      await until("what was sent after it", () => handed().includes("And then this."));
      expect(handed().split("Second.")).toHaveLength(2);
      expect(handed()).not.toContain("First.");
      expect(handed()).not.toContain("Your turn was cut");
    },
  );

  it("waits for its usage limit where it was cut as well, and is told then that it was cut alone", async ({
    setup,
  }) => {
    const time = heldClock();
    const now = time.hold(SEEN + 60_000);
    const made = setup({
      now: time.now,
      state: { ...AT_WORK, limited: { since: SINCE, until: now + 3_600_000 } },
      before: meanwhile(),
    });
    await staysAtRest(made);
    expect(made.console.beats.at(-1)).toMatchObject({ state: "failed", reason: "usage_limit" });
    time.hold(now + 3_600_100);
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("Your turn was cut about ");
    expect(session.sent[0]?.text).not.toContain("usage limit");
    // The limit stops it again before it read that: the word is owed still, and said at the reset.
    session.emit(...STARTED, {
      type: "cannot_go_on",
      state: "failed",
      reason: "usage_limit",
      until: now + 7_200_000,
    });
    await until("the limit", () => after(made)?.limited?.until === now + 7_200_000);
    expect(after(made)).toMatchObject({ cut: { times: 1 } });
    expect(after(made)).not.toHaveProperty("atWork");
    time.hold(now + 7_200_100);
    await until("the message", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("Your turn was cut about ");
  });

  it("is told of both again where its product ends before it read that it was cut and that the limit is over", async ({
    setup,
  }) => {
    const time = heldClock();
    const now = time.hold(SEEN + 60_000);
    const made = setup({
      now: time.now,
      state: { ...AT_WORK, limited: { since: SINCE, until: now - 1_000 } },
      before: meanwhile({ text: "Third." }),
    });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    const first = session.sent[0]?.text ?? "";
    expect(first).toContain("Your turn was cut about ");
    session.emit({ type: "ended", how: "exited" });
    await until("the session to end", () => made.console.ended.includes("exited"));
    expect(after(made)).toMatchObject({ cut: { times: 1 } });
    time.pass(60_000);
    const next = await sessionOf(made.product, 2);
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain("Your turn was cut about ");
    expect(next.sent[0]?.text).toContain("Third.");
    expect(next.sent[0]?.text).toContain("Look first at what may be half done");
  });

  it("is told of it no more once the turn that began with the word ended well, whatever is refused of what came after", async ({
    setup,
  }) => {
    const made = setup({ state: AT_WORK, coolDownMs: 20, before: meanwhile() });
    const session = await sessionOf(made.product);
    await until("the word of it", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain(" The runner brings you back.");
    session.emit(...STARTED, { type: "taken" });
    made.console.signal({ text: "Third." });
    await until("what came after", () => session.sent.length === 2);
    // Handed over before the end of the turn was read: the agent is at work all the while.
    session.emit(
      { type: "event", kind: "assistant", text: "It was done." },
      { type: "turn_completed", messages: 1 },
      { type: "taken" },
      { type: "cannot_go_on", state: "failed", reason: "sign_in" },
      { type: "ended", how: "exited" },
    );
    const next = await sessionOf(made.product, 2);
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain("Third.");
    expect(next.sent[0]?.text).not.toContain("The runner brings you back.");
    expect(next.sent[0]?.text).not.toContain("not said again");
  });

  it("is told of it by the runner started after one that ended before the product took the word, a turn having failed meanwhile", async ({
    setup,
  }) => {
    const made = setup({ state: AT_WORK, before: meanwhile() });
    const session = await sessionOf(made.product);
    await until("the word of it", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "cannot_go_on", state: "failed", reason: "crashed" });
    await until("the state", () => made.console.beats.at(-1)?.reason === "crashed");
    made.runner.stop();
    await made.done;
    expect(after(made)?.cut).toMatchObject({ signals: [[1, 2]] });
    const next = await sessionOf(setup({ state: after(made), before: meanwhile() }).product);
    await until("the word of it again", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain(" The runner brings you back.");
    expect(next.sent[0]?.text).toContain("not said again: #1, #2 ");
  });

  it("is said what its turn had been handed whole once more, and never as in doubt, where the conversation was put in fewer words before the word of it was read", async ({
    setup,
  }) => {
    const made = setup({ state: AT_WORK, before: meanwhile() });
    const session = await sessionOf(made.product);
    await until("the word of it", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("not said again: #1, #2 ");
    session.emit(...STARTED, usageLimit(Date.now() + 120), { type: "compacted" });
    await until("the word of it again", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain(" The runner brings you back.");
    expect(session.sent[1]?.text).not.toContain("not said again");
    expect(session.sent[1]?.text).not.toContain("is not known");
    expect(session.sent[1]?.text).toMatch(
      /What the turn had been handed [\s\S]* follow, [\s\S]*#1 [\s\S]*First\.[\s\S]*#2 [\s\S]*Second\./,
    );
  });

  it("is said it whole with the next message, where the product begins another conversation with the word of it", async ({
    setup,
  }) => {
    const made = setup({ state: AT_WORK, before: meanwhile() });
    const session = await sessionOf(made.product);
    await until("the word of it", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("not said again: #1, #2 ");
    session.emit(
      { type: "conversation", id: "c-2", anew: true },
      { type: "taken" },
      { type: "turn_completed" },
    );
    await until("what it had been handed", () => session.sent.length === 2);
    const text = session.sent[1]?.text ?? "";
    expect(text).toMatch(
      /A turn of yours had begun with #1, #2 already[\s\S]*First\.[\s\S]*Second\./,
    );
    expect(text).not.toContain("is not known");
  });

  it("is told it after the product did not start with the word of it, once the cool-down is over", async ({
    setup,
  }) => {
    const made = setup({ state: AT_WORK, before: meanwhile() });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    session.emit(
      { type: "cannot_go_on", state: "failed", reason: "sign_in" },
      { type: "ended", how: "crashed" },
    );
    const next = await sessionOf(made.product, 2);
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain("Your turn was cut about ");
    expect(after(made)?.cut?.times).toBe(1);
  });

  it("is brought back after an update of the command only where the runner waited for its sub-agents in vain", async ({
    setup,
  }) => {
    for (const vain of [false, true]) {
      let installed = "0.5.0";
      const made = setup({
        installed: async () => installed,
        ...(vain ? { subagentsMs: 40 } : { reportMs: 20 }),
      });
      const session = await atWork(made);
      session.emit({ type: "background", agents: vain ? 1 : 0 }, { type: "turn_completed" });
      installed = "0.5.1";
      expect(await made.done).toBe("updated");
      expect(after(made)?.atWork?.ended).toBe(vain ? "updated" : undefined);
      if (vain) {
        const next = await sessionOf(setup({ state: after(made) }).product);
        await until("the message", () => next.sent.length === 1);
        expect(next.sent[0]?.text).toContain("the runner ended for an update of its command.");
      }
    }
  });

  it("is counted where the turn that was cut had begun with the account's own reset, which is not taken a second time", async ({
    setup,
  }) => {
    const time = heldClock();
    time.hold(SEEN + 60_000);
    for (const [driver, conversation, delivered, signals] of [
      // An agent whose driver does not vouch for what was taken, and one that was cut before its
      // product named the conversation.
      [{ holdsTaken: false }, "c-1", 2, [1, 2]],
      [{}, undefined, 2, [2]],
    ] as const) {
      let state: RunnerState | undefined = {
        ...AT_WORK,
        delivered,
        conversation,
        kept: [2],
        atWork: {
          ...AT_WORK.atWork,
          since: SINCE,
          seen: SEEN,
          session: SESSION,
          turn: true,
          signals,
        },
      };
      for (const times of [1, 2, 3]) {
        const made = setup({
          now: time.now,
          state,
          driver,
          account: MIRA.id,
          coolDownMs: 60_000,
          maxCoolDownMs: 240_000,
          before: (at) => {
            at.says.delivered = 2;
            at.signal({ text: "First." });
            at.signal({ kind: "reset", by: MIRA, text: "A large task is done." });
          },
        });
        await until("the count", () => after(made)?.cut?.times === times);
        if (times > 1) {
          await staysAtRest(made);
          time.hold((after(made)?.cut?.until ?? 0) + 1);
        }
        const session = await sessionOf(made.product);
        await until("the message", () => session.sent.length === 1);
        // Its words are said again, as what the turn had been handed, in the conversation that
        // the reset began.
        expect(session.options.resume).toBe(conversation);
        expect(session.sent[0]?.text).toContain("Your turn was cut about ");
        expect(session.sent[0]?.text).toContain("A large task is done.");
        state = after(made);
      }
    }
  });

  it("begins anew at once where its product ends after it had reset itself, however often it was cut before", async ({
    setup,
  }) => {
    const made = setup({
      state: {
        ...AT_WORK,
        atWork: undefined,
        cut: { since: SINCE, at: SEEN, by: "product", turn: true, signals: [1, 2], times: 3 },
      },
      account: MIRA.id,
      coolDownMs: 60_000,
      maxCoolDownMs: 240_000,
      before: meanwhile(),
    });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "taken" });
    made.console.signal({ kind: "reset", by: MIRA, text: "Begin with task 7." });
    await until("the reset to be kept", () => `${after(made)?.kept}` === "3,3");
    session.emit(...CRASHED);
    const next = await sessionOf(made.product, 2);
    await until("the message", () => next.sent.length === 1);
    expect(next.options.resume).toBeUndefined();
    expect(next.sent[0]?.text).toContain("Begin with task 7.");
    expect(next.sent[0]?.text).not.toContain("was cut");
    // The record of the session that was cut says so, and nothing of a wait there is none of.
    expect(made.console.events(1).map(([, , text]) => text)).toContainEqual(
      expect.stringMatching(/^The agent was cut at work, at .*ended with code 137\.$/),
    );
    expect(made.console.beats.some((beat) => beat.state === "failed")).toBe(false);
  });

  it("waits out a usage limit that is ahead though it was cut too often to be brought back, and no limit that is over", async ({
    setup,
  }) => {
    const time = heldClock();
    const now = time.hold(SEEN + 60_000);
    const cut = {
      since: SINCE,
      at: SEEN,
      by: "lost",
      turn: true,
      signals: [1, 2],
      times: 4,
    } as const;
    const limited = { since: SINCE, until: now + 3_600_000 };
    // Stopped by the limit in the turn a supervisor's word began, and found so by another runner.
    const made = setup({
      now: time.now,
      state: { ...AT_WORK, atWork: undefined, cut, limited },
      before: meanwhile(),
    });
    await staysAtRest(made);
    expect(made.console.beats.at(-1)).toMatchObject({ state: "failed", reason: "usage_limit" });
    time.hold(now + 3_600_100);
    await sessionOf(made.product);

    // Cut in the runner's own try after the limit was over: that one is not tried for ever.
    const over = setup({
      now: time.now,
      state: { ...AT_WORK, cut: { ...cut, times: 3 }, limited },
      before: meanwhile(),
    });
    await staysAtRest(over);
    expect(over.console.beats.at(-1)).toMatchObject({ state: "failed", reason: "cut_again" });
  });

  it("was not cut where its turn completed in the time its product had to end with the runner", async ({
    setup,
  }) => {
    for (const [agents, cut] of [
      [0, false],
      [1, true],
    ] as const) {
      const made = setup({ reportMs: 60_000 });
      const session = await atWork(made);
      session.emit({ type: "background", agents });
      session.session.stop = async () => {
        session.emit({ type: "turn_completed" }, { type: "ended", how: "exited" });
      };
      made.runner.stop();
      await made.done;
      const said = made.console.events().map(([, , text]) => text);
      expect(said).toContain("The turn completed.");
      // Its sub-agents are cut all the same, where any was at work.
      expect(said.some((text) => String(text).startsWith("The agent was cut at work"))).toBe(cut);
      expect(after(made)?.atWork !== undefined).toBe(cut);
      if (!cut) {
        await staysAtRest(setup({ state: after(made) }));
      }
    }
  });

  it.for([
    [
      "words and an interruption with none",
      {},
      [{ text: "Look at X." }, { kind: "interrupt" }],
      true,
    ],
    [
      "an interruption with none ahead of words",
      {},
      [{ kind: "interrupt" }, { text: "Look at X." }],
      true,
    ],
    // Nothing says that the conversation holds what the turn was handed: said again with the word
    // of the cut, and let go with it.
    [
      "an interruption, its turn's own words not vouched for",
      { holdsTaken: false },
      [{ kind: "interrupt" }],
      false,
    ],
  ] as const)(
    "goes on with nothing of what was cut where a supervisor sent %s meanwhile",
    async ([, driver, signals, wakes], { setup }) => {
      const made = setup({ state: AT_WORK, driver, before: meanwhile(...signals) });
      if (!wakes) {
        await staysAtRest(made);
        expect(after(made)).not.toHaveProperty("kept");
        return;
      }
      const session = await sessionOf(made.product);
      await until("the message", () => session.sent.length === 1);
      expect(session.sent[0]?.text).toContain("Look at X.");
      expect(session.sent[0]?.text).not.toContain("was cut");
      expect(after(made)).not.toHaveProperty("cut");
    },
  );

  it.for(["runner", "product"] as const)(
    "is handed again what its product had put in fewer words since, where its %s ended",
    async (what, { setup }) => {
      const made = setup();
      const session = await atWork(made);
      session.emit({ type: "compacted" });
      // Handed over after that: it stands in the conversation as it was said.
      made.console.signal({ text: "And test it." });
      await until("the second message", () => session.sent.length === 2);
      session.emit({ type: "taken" });
      await until("the count", () => after(made)?.delivered === 2);
      session.emit(...(what === "product" ? CRASHED : []));
      const next =
        what === "product"
          ? await sessionOf(made.product, 2)
          : await sessionOf(
              setup({
                state: after(made),
                before: (at) => {
                  at.says.delivered = 2;
                  at.signal({ text: "Build it." });
                  at.signal({ text: "And test it." });
                },
              }).product,
            );
      await until("the message", () => next.sent.length === 1);
      expect(next.options.resume).toBe("c-1");
      expect(next.sent[0]?.text).toContain("and is not said again: #2 (");
      expect(next.sent[0]?.text).toContain("The rest of what the turn had been handed and");
      expect(next.sent[0]?.text).toContain("Build it.");
      expect(next.sent[0]?.text).not.toContain("And test it.");
    },
  );

  it.for([
    ["at a turn of its own", undefined],
    [
      "at a turn it was brought back for",
      { since: SINCE, at: SEEN, by: "machine", turn: true, signals: [], times: 1 },
    ],
  ] as const)(
    "was not cut where its session was ended for a new version of its product once its turn was over, %s",
    async ([, cut], { setup }) => {
      let installed = "2.1.0";
      const driver = { version: () => installed };
      const first: Made = setup({
        // Told under the version before to keep its product current: it is told again with the
        // signal, updates the product in the turn, and the turn ends.
        state: {
          delivered: 0,
          conversation: "c-1",
          product: { started: "2.1.0", said: Date.now(), under: "0.4.9" },
          ...(cut === undefined ? {} : { cut: { ...cut, signals: [] } }),
        },
        driver,
      });
      const session = await atWork(first);
      session.emit({ type: "event", kind: "assistant", text: "On." });
      const ends = holdsEnd(session);
      installed = "2.1.4";
      session.emit({ type: "turn_completed" });
      await ends.begun;
      // Its machine loses its power while the product is being ended, or any time after: what
      // stands on the disk says that it rested, and the runner started after goes on with nothing.
      const meanwhile = after(first);
      expect(meanwhile).toMatchObject({ delivered: 1, conversation: "c-1" });
      expect(meanwhile).not.toHaveProperty("atWork");
      expect(meanwhile).not.toHaveProperty("cut");
      ends.go();
      await until("the session to end", () => first.console.ended.length === 1);
      expect(first.console.ended).toEqual(["restarted"]);
      expect(after(first)).not.toHaveProperty("atWork");
      await staysAtRest(setup({ state: meanwhile, driver }));
    },
  );

  it("still begins anew where its machine loses its power while its session is ended for the reset it sent itself", async ({
    setup,
  }) => {
    const first = setup({ account: MIRA.id });
    const session = await atWork(first);
    first.console.signal({ kind: "reset", by: MIRA, text: "Begin with task 7." });
    await until("the reset to be kept", () => `${after(first)?.kept}` === "2,2");
    const ends = holdsEnd(session);
    session.emit({ type: "turn_completed" });
    await ends.begun;
    const meanwhile = after(first);
    expect(meanwhile).toMatchObject({ delivered: 2, kept: [[2, 2]] });
    expect(meanwhile).not.toHaveProperty("atWork");
    const next = await sessionOf(
      setup({
        state: meanwhile,
        account: MIRA.id,
        before: (at) => {
          at.says.delivered = 2;
          at.signal({ text: "Build it." });
          at.signal({ kind: "reset", by: MIRA, text: "Begin with task 7." });
        },
      }).product,
    );
    await until("the message", () => next.sent.length === 1);
    expect(next.options.resume).toBeUndefined();
    expect(next.sent[0]?.text).toContain("Begin with task 7.");
    expect(next.sent[0]?.text).not.toContain("was cut");
    ends.go();
  });

  it("names what it ran last whole to the character, however the line falls", async ({ setup }) => {
    const first = setup();
    const session = await atWork(first);
    // A character that takes two stands across the end of the line, and half of one in the text.
    const text = `echo \ud83d ${"x".repeat(146)}😀 and more`;
    session.emit({ type: "event", kind: "tool_call", text, data: { tool: "Bash", id: "call-1" } });
    await until("the call", () => first.saved.at(-1)?.atWork?.call !== undefined);
    const call = after(first)?.atWork?.call ?? "";
    expect(call).toMatch(/^Bash: echo .*x…$/);
    expect(call.isWellFormed()).toBe(true);
    expect(runnerStateOf(JSON.stringify(after(first)))?.atWork?.call).toBe(call);
  });

  it.for([
    ["takes no line of it", "transcript"],
    ["does not end it", "end"],
  ] as const)(
    "has the record of its session say once that it was cut, before the next session begins, where the console %s at first",
    async ([, what], { setup }) => {
      const order: string[] = [];
      const made = setup({
        state: AT_WORK,
        // Nothing but the start and the next session asks again.
        heartbeatMs: 60_000,
        before: (at) => {
          meanwhile()(at);
          const unwell = new ApiError(503, "unavailable", "Not now.");
          const { beginAgentSession, endAgentSession } = at.client;
          let refuses = what === "end";
          if (what === "transcript") {
            at.says.refuse = unwell;
          }
          Object.assign(at.client, {
            beginAgentSession: async (input: RestAgentSessionInput) => {
              order.push("begun");
              return beginAgentSession(input);
            },
            endAgentSession: async (id: string, input: RestAgentSessionEndInput) => {
              if (refuses) {
                refuses = false;
                throw unwell;
              }
              order.push(id === SESSION ? "ended" : "another ended");
              return endAgentSession(id, input);
            },
          });
        },
      });
      await sessionOf(made.product);
      expect(order).toEqual(["ended", "begun"]);
      expect(made.console.kept.get(SESSION)).toEqual([
        expect.objectContaining({
          n: 1,
          data: { line: "cut", cut: "lost", at: "2026-11-10T05:02:30.000Z" },
        }),
      ]);
    },
  );

  it("stands as cut for as long as its runner waits before it goes on, and as running from then on", async ({
    setup,
  }) => {
    const time = heldClock();
    const now = time.hold(SEEN + 60_000);
    const over: Over = { coolDownMs: 60_000, maxCoolDownMs: 240_000 };
    // Cut for the second time in a row, and found so by the runner started after.
    const cut = {
      since: SINCE,
      at: SINCE,
      by: "lost",
      turn: true,
      signals: [1],
      times: 1,
    } as const;
    const made = setup({
      ...over,
      now: time.now,
      state: { ...AT_WORK, cut },
      before: meanwhile(),
    });
    await staysAtRest(made);
    for (const beat of made.console.beats) {
      expect(beat).toMatchObject({
        state: "running",
        reason: "was_cut",
        reasonAt: new Date(SEEN).toISOString(),
        until: new Date(now + 60_000).toISOString(),
      });
    }
    // A supervisor's word is tried at once, and nothing waits any more.
    made.console.signal({ text: "Go on now." });
    const session = await sessionOf(made.product);
    await until("the message", () => session.sent.length === 1);
    await until("the session at the console", () => made.console.beats.at(-1)?.session !== null);
    expect(made.console.beats.at(-1)?.reason).not.toBe("was_cut");
    expect(made.console.beats.at(-1)).not.toHaveProperty("until");

    // Found by the runner that lives on: said at once, and not at the first cut, a few seconds long.
    const lives = setup({ ...over, heartbeatMs: 60_000 });
    (await atWork(lives)).emit(...CRASHED);
    const next = await sessionOf(lives.product, 2);
    await until("the message", () => next.sent.length === 1);
    expect(lives.console.beats.some((beat) => beat.reason === "was_cut")).toBe(false);
    next.emit(...STARTED, { type: "taken" }, ...CRASHED);
    await until("the state", () => lives.console.beats.at(-1)?.reason === "was_cut");
    expect(lives.console.beats.at(-1)).toMatchObject({ state: "running", session: null });
    expect(Date.parse(lives.console.beats.at(-1)?.until ?? "")).toBe(after(lives)?.cut?.until);
  });
});
