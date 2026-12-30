import { describe, expect } from "vitest";
import { runnerStateOf } from "../cli/runner-files.js";
import { createCodexCloudDriver } from "./codex-cloud.js";
import type { DriverHost } from "./registry.js";
import type { RunnerState } from "./runner.js";
import { codexCloud } from "./testing/codex-cloud.js";
import { namedIn } from "./testing/drawn.js";
import { type FakeConsole, it, type Made, MIRA, ownClock, sleep, until } from "./testing/runner.js";

// What the agent was told already, under a desk away (ADR-0384): a signal is said whole once in
// a conversation, whatever ended the turn that held it, the session or the runner; and none is
// left undone in silence. Over the `codex-cloud` driver as it ships and its stand-in, whose words
// of a limit, of a sign-in that ran out and of a failure are invented.

ownClock();

const ENVIRONMENT = "env-desk-1";
const LIMIT = "You've hit your usage limit. Try again later.";
const DENIED = "unexpected status 401 Unauthorized";
const FAILED = "stream disconnected before completion";
const GONE = "gRPC failed: RpcStatus { code: 14, .. }";
const ENDED = "Your turn ended before you were done with";
const BEGUN = "A turn of yours had begun with";
const DAY = {
  kind: "wake",
  by: null,
  source: "schedule",
  key: "day",
  text: "A new day.",
} as const;

function cloud(
  over: Partial<DriverHost> = {},
  world = codexCloud({ environments: [ENVIRONMENT], exists: () => true }),
) {
  const driver = createCodexCloudDriver({
    spawn: world.spawn,
    cwd: "/home/mira/desk",
    cloud: { environment: ENVIRONMENT },
    timing: { holdMs: [5], holdAtMostMs: 600_000 },
    ...over,
  });
  return {
    world,
    driver,
    calls: () => world.calls.filter((call) => call.args[0] === "exec"),
    /** The words of every turn the provider took, a thread each. */
    threads: () =>
      [...world.threads.values()].map((thread) => thread.turns.map(({ text }) => text)),
  };
}
const config = { driver: "codex-cloud" } as const;
/** A limit that is waited out for as long as the test runs. */
const LONG = { coolDownMs: 60_000, maxCoolDownMs: 60_000 };
const times = (turns: readonly string[], word: string): number =>
  turns.join("\n").split(word).length - 1;
const completed = (made: Made, turns: number): Promise<void> =>
  until(
    `${turns} turns to be over`,
    () =>
      [...made.console.kept.values()].flat().filter((event) => event.text === "The turn completed.")
        .length >= turns,
  );
/** The state as a runner started after reads it from the file. */
const stateOf = (made: Made): RunnerState | undefined =>
  runnerStateOf(JSON.stringify(made.saved.at(-1)));

describe.concurrent("a signal a turn began with, under a desk away", () => {
  for (const [how, fails, restarts] of [
    ["the sign-in failed in that turn", DENIED, false],
    ["the usage limit ended it and a supervisor restarts the agent", LIMIT, true],
  ] as const) {
    it(`begins no second conversation where it came with a new day and ${how}`, async ({
      setup,
    }) => {
      const c = cloud();
      const kept = c.world.thread({ environment: ENVIRONMENT });
      c.world.next({ fails });
      const made = setup({
        ships: c.driver,
        config: { ...config, conversation: "daily" },
        ...(restarts ? LONG : { coolDownMs: 60 }),
        state: { delivered: 0, conversation: kept.id, driver: "codex-cloud" },
      });
      made.console.signal(DAY);
      made.console.signal({ text: "DEPLOY-A" });
      await until("the turn to fail", () =>
        made.console.beats.some((beat) => beat.state === "failed"),
      );
      if (restarts) {
        made.console.signal({ kind: "restart", text: "" });
      }
      await completed(made, 1);
      expect(c.calls()).toHaveLength(2);
      const [before, day, ...more] = c.threads();
      expect(before).toEqual([]);
      expect(more).toEqual([]);
      expect(times(day ?? [], "DEPLOY-A")).toBe(1);
      expect(day?.[1]).toContain("#1, #2");
    });
  }

  it("is named and not said again after a supervisor's word was tried ahead of the limit's reset and its turn completed", async ({
    setup,
  }) => {
    const c = cloud();
    c.world.next({ fails: LIMIT });
    const made = setup({ ships: c.driver, config, ...LONG });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the limit", () => made.console.lines("limit_reached").length === 1);
    made.console.signal({ text: "ASK-B" });
    await completed(made, 2);
    expect(c.calls()).toHaveLength(3);
    const [turns = []] = c.threads();
    expect(times(turns, "DEPLOY-A")).toBe(1);
    expect(times(turns, "ASK-B")).toBe(1);
    // Nothing said yet that it was not done: the words of the limit went with the other's try.
    expect(turns[2]).toContain(`${ENDED} #1, above in this conversation.`);
    expect(turns[2]).toContain("not said again: #1");
  });

  for (const [how, stops] of [
    ["was told to stop", true],
    ["was gone with its machine", false],
  ] as const) {
    it(`is not said again by a runner started after one that ${how} in the turn of a word tried ahead of the reset`, async ({
      setup,
    }) => {
      const c = cloud();
      c.world.next({ fails: LIMIT }, { holds: true });
      const one = setup({ ships: c.driver, config, ...LONG });
      one.console.signal({ text: "DEPLOY-A" });
      await until("the limit", () => one.console.lines("limit_reached").length === 1);
      one.console.signal({ text: "ASK-B" });
      // The first waits still, so what is delivered does not pass it: the second stands beside.
      await until("the second to be written down", () =>
        JSON.stringify(stateOf(one)?.told).includes("[[1,2]]"),
      );
      if (stops) {
        one.runner.stop();
        await one.done;
      }
      const state = stateOf(one);
      const next = cloud({}, c.world);
      const two = setup({
        ships: next.driver,
        config,
        coolDownMs: 20,
        state,
        before: (at: FakeConsole) => {
          at.says.delivered = state?.delivered ?? 0;
          at.signal({ text: "DEPLOY-A" });
          at.signal({ text: "ASK-B" });
        },
      });
      c.calls()[1]?.finish("B is done");
      await completed(two, 1);
      const [turns = [], ...more] = c.threads();
      expect(more).toEqual([]);
      expect(times(turns, "DEPLOY-A")).toBe(1);
      expect(times(turns, "ASK-B")).toBe(1);
      expect(turns.at(-1)).toContain("#1");
      expect(turns.at(-1)).toContain("#2");
    });
  }

  it("is handed over by no runner started after where the agent was done with it and an earlier one waits", async ({
    setup,
  }) => {
    const c = cloud();
    const kept = c.world.thread({ environment: ENVIRONMENT });
    const made = setup({
      ships: c.driver,
      config,
      state: {
        delivered: 0,
        conversation: kept.id,
        driver: "codex-cloud",
        told: { done: [[2, 2]] },
      },
    });
    made.console.signal({ text: "DEPLOY-A" });
    made.console.signal({ text: "ASK-B" });
    await completed(made, 1);
    await until("both to be counted", () => stateOf(made)?.delivered === 2);
    expect(
      times(
        kept.turns.map(({ text }) => text),
        "DEPLOY-A",
      ),
    ).toBe(1);
    expect(
      times(
        kept.turns.map(({ text }) => text),
        "ASK-B",
      ),
    ).toBe(0);
    expect(stateOf(made)?.told).toBeUndefined();
  });

  for (const [how, fails] of [
    ["the sign-in failed in it", DENIED],
    ["it failed in the product's own words", FAILED],
  ] as const) {
    it(`is named after the cool-down with the word that part of it may be done where ${how}, a remark being no answer`, async ({
      setup,
    }) => {
      const c = cloud();
      c.world.next({ holds: true });
      const made = setup({ ships: c.driver, config, coolDownMs: 20 });
      made.console.signal({ text: "DEPLOY-A" });
      await until("its turn", () => stateOf(made)?.told?.unanswered !== undefined);
      c.calls()[0]?.child.says({
        type: "item.completed",
        item: { type: "agent_message", text: "Deployed; checking now." },
      });
      c.calls()[0]?.fail(fails);
      await completed(made, 1);
      const [turns = [], ...more] = c.threads();
      expect(more).toEqual([]);
      expect(turns).toHaveLength(2);
      expect(times(turns, "DEPLOY-A")).toBe(1);
      expect(turns[1]).toContain(
        `${ENDED} #1, above in this conversation. Part of it may be done: look at what is, and go on with it.`,
      );
      // Answered now: nothing of it is kept, for this runner or the next.
      await until("nothing to be kept", () => stateOf(made)?.kept === undefined);
      expect(stateOf(made)?.told).toBeUndefined();
    });
  }

  it("goes with what waited behind its turn, in the order they came, where that turn failed", async ({
    setup,
  }) => {
    const c = cloud();
    c.world.next({ holds: true });
    const made = setup({ ships: c.driver, config, coolDownMs: 60 });
    made.console.signal({ text: "DEPLOY-A" });
    await until("its turn", () => stateOf(made)?.delivered === 1);
    made.console.signal({ text: "ASK-B" });
    await until(
      "the second to be handed over",
      () => `${stateOf(made)?.atWork?.signals}` === "1,2",
    );
    c.calls()[0]?.fail(FAILED);
    await completed(made, 1);
    expect(c.calls()).toHaveLength(2);
    const [turns = []] = c.threads();
    expect(times(turns, "DEPLOY-A")).toBe(1);
    expect(turns[1]).toMatch(/not said again: #1 [\s\S]*ASK-B/);
  });

  it("is not named once it was answered, where the turn after it failed", async ({ setup }) => {
    const c = cloud();
    c.world.next({ holds: true }, { fails: DENIED });
    const made = setup({ ships: c.driver, config, coolDownMs: 20 });
    made.console.signal({ text: "FIRST-ANSWERED" });
    await until("the first turn", () => stateOf(made)?.delivered === 1);
    made.console.signal({ text: "SECOND-FAILED" });
    await until(
      "the second to be handed over",
      () => `${stateOf(made)?.atWork?.signals}` === "1,2",
    );
    c.calls()[0]?.finish("The first is done.");
    await completed(made, 2);
    const text = c.calls()[2]?.input ?? "";
    expect(text).toContain(`${ENDED} #2,`);
    expect(text).not.toContain("#1");
  });

  it("is said whole in a conversation begun since, with the word that a turn had begun with it", async ({
    setup,
  }) => {
    const c = cloud();
    c.world.next({ fails: LIMIT });
    const made = setup({ ships: c.driver, config, ...LONG });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the limit", () => made.console.lines("limit_reached").length === 1);
    made.console.signal({ kind: "reset", text: "" });
    made.console.signal({ text: "ASK-B" });
    await completed(made, 1);
    const [first = [], second = []] = c.threads();
    expect(times(first, "DEPLOY-A")).toBe(1);
    expect(times(second, "DEPLOY-A")).toBe(1);
    expect(second[0]).toContain(
      `${BEGUN} #1 already, and ended before you were done. Part of it may be done: look at what is before you begin it again.`,
    );
    expect(second[0]).not.toContain("not said again");
  });

  it("is said whole, with that word, under a driver the conversation was not begun under", async ({
    setup,
  }) => {
    const c = cloud();
    const made = setup({
      ships: c.driver,
      config,
      state: {
        delivered: 1,
        conversation: "a-session-of-another",
        driver: "claude-cloud",
        kept: [1],
        told: { unanswered: [[1, 1]] },
      },
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
      },
    });
    made.console.signal({ text: "ASK-B" });
    await completed(made, 1);
    const [turns = []] = c.threads();
    expect(turns[0]).toContain("DEPLOY-A");
    expect(turns[0]).toContain(`${BEGUN} #1 already`);
  });

  it("is not let go as one the product did not start with", async ({ setup }) => {
    const c = cloud();
    c.world.next(
      { refuses: `Error: thread/start failed: ${GONE}` },
      { fails: DENIED },
      { refuses: `Error: thread/resume failed: ${GONE}` },
    );
    const made = setup({ ships: c.driver, config, coolDownMs: 250 });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the refusal", () => made.console.ended.length === 1);
    made.console.signal({ kind: "reset", text: "" });
    await completed(made, 1);
    expect(c.calls()).toHaveLength(4);
    expect(
      [1, 2, 3, 4].flatMap((index) => made.console.lines("let_go_after_reset", index)),
    ).toEqual([]);
    expect(times(c.threads().flat(), "DEPLOY-A")).toBe(1);
  });

  it("is not taken for the account's reset a second time, where its words are kept for the agent", async ({
    setup,
  }) => {
    const c = cloud();
    const kept = c.world.thread({ environment: ENVIRONMENT });
    const made = setup({
      ships: c.driver,
      config,
      account: MIRA.id,
      state: {
        delivered: 1,
        conversation: kept.id,
        driver: "codex-cloud",
        kept: [1],
        told: { unanswered: [[1, 1]] },
      },
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ kind: "reset", by: MIRA, text: "The plan is in PLAN.md." });
      },
    });
    made.console.signal({ text: "ASK-B" });
    await completed(made, 1);
    expect(c.threads()).toHaveLength(1);
    expect(kept.turns[0]?.text).toContain("not said again: #1");
  });

  it("is named with the word that the agent was cut, said again, where the turn that brought it back failed after a remark", async ({
    setup,
  }) => {
    const c = cloud();
    c.world.next({ holds: true }, { holds: true });
    const made = setup({ ships: c.driver, config, coolDownMs: 20 });
    made.console.signal({ text: "DEPLOY-A" });
    await until("its turn", () => stateOf(made)?.delivered === 1);
    const [thread] = [...c.world.threads.values()];
    c.calls()[0]?.child.exits(1);
    if (thread !== undefined) {
      thread.active = false;
    }
    await until("the agent to be brought back", () => c.calls()[1]?.input.includes("#1") === true);
    c.calls()[1]?.child.says({
      type: "item.completed",
      item: { type: "agent_message", text: "Looking." },
    });
    await until("the remark", () =>
      [...made.console.kept.values()].flat().some((event) => event.text === "Looking."),
    );
    c.calls()[1]?.fail(DENIED);
    await completed(made, 1);
    const [turns = []] = c.threads();
    expect(times(turns, "DEPLOY-A")).toBe(1);
    expect(turns.at(-1)).toContain("Your runner lost sight of your turn");
    expect(turns.at(-1)).toContain("#1");
  });
});

describe.concurrent("what stands in a message that the product did not take, under a desk away", () => {
  it("is not done with as a supervisor restarts an agent that was cut, and is named after", async ({
    setup,
  }) => {
    const c = cloud();
    // The turn the runner lost sight of runs there still: every call is refused until it ends.
    const kept = c.world.thread({ environment: ENVIRONMENT, active: true });
    const made = setup({
      ships: c.driver,
      config,
      state: {
        delivered: 1,
        conversation: kept.id,
        driver: "codex-cloud",
        kept: [1],
        told: { unanswered: [[1, 1]] },
        atWork: {
          since: Date.now() - 60_000,
          seen: Date.now() - 1000,
          session: "0199c4d8-0000-7000-8000-0000000000aa",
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
    await until("the word that it was cut to be refused", () => c.calls().length > 1);
    made.console.signal({ kind: "restart", text: "" });
    await until("the session to end", () => made.console.ended.length === 1);
    kept.active = false;
    made.console.signal({ text: "ASK-B" });
    await completed(made, 1);
    const [turns = []] = c.threads();
    expect(turns).toHaveLength(1);
    // The conversation holds it from before, and it is not done: named, and not said again.
    expect(turns[0]).not.toContain("DEPLOY-A");
    expect(turns[0]).toContain(`${ENDED} #1, above in this conversation.`);
    expect(turns[0]).toContain("ASK-B");
  });
});

describe.concurrent("a signal a turn began with, in a message the driver holds or sends elsewhere", () => {
  it("is not said to be never taken as a supervisor restarts the agent, and is named after", async ({
    setup,
  }) => {
    const c = cloud();
    c.world.next({ fails: FAILED });
    const made = setup({ ships: c.driver, config, coolDownMs: 40, maxCoolDownMs: 40 });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the turn to fail", () => c.threads()[0]?.length === 1);
    const [thread] = [...c.world.threads.values()];
    if (thread !== undefined) {
      // A turn runs there still: the message that names the signal is refused and held.
      thread.active = true;
    }
    await until("the message to be refused", () => c.calls().length > 2);
    made.console.signal({ kind: "restart", text: "" });
    await until("the session to end", () => made.console.ended.length === 1);
    if (thread !== undefined) {
      thread.active = false;
    }
    made.console.signal({ text: "ASK-B" });
    await completed(made, 1);
    expect(made.console.lines("never_taken")).toEqual([]);
    const [turns = []] = c.threads();
    expect(times(turns, "DEPLOY-A")).toBe(1);
    expect(turns.at(-1)).toContain("not said again: #1");
    await until("nothing to be told of", () => stateOf(made)?.told === undefined);
  });

  it("is said whole after a message that only named it went to a new conversation", async ({
    setup,
  }) => {
    const c = cloud();
    // The provider keeps the thread of the state file no more, so the driver begins another.
    const made = setup({
      ships: c.driver,
      config,
      state: {
        delivered: 1,
        conversation: "0199c4d8-0000-7000-8000-0000000000bb",
        driver: "codex-cloud",
        kept: [1],
        told: { unanswered: [[1, 1]] },
      },
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
      },
    });
    made.console.signal({ text: "ASK-B" });
    await completed(made, 2);
    const [turns = [], ...more] = c.threads();
    expect(more).toEqual([]);
    expect(turns[0]).toContain("ASK-B");
    expect(turns[0]).not.toContain("DEPLOY-A");
    expect(turns[1]).toContain("DEPLOY-A");
    expect(turns[1]).toContain(`${BEGUN} #1 already`);
    expect(times(turns, "ASK-B")).toBe(1);
  });

  it("is said whole after a turn that failed where its message, past what one carries, only counted it", async ({
    setup,
  }) => {
    const c = cloud();
    c.world.next({ fails: FAILED });
    const made = setup({
      ships: c.driver,
      config,
      coolDownMs: 20,
      before: (console: FakeConsole) => {
        for (let number = 1; number <= 25; number += 1) {
          console.signal({ text: `ASK-${number}.` });
        }
      },
    });
    await completed(made, 1);
    const [[first = "", second = ""] = []] = c.threads();
    expect(first).toContain("5 more signals, not shown here");
    expect(first).not.toContain("ASK-21.");
    expect(second).toContain(`${ENDED} #1-#20, above in this conversation.`);
    expect(second).toContain(`${BEGUN} #21-#25 already`);
    for (let number = 1; number <= 25; number += 1) {
      expect(times([first, second], `ASK-${number}.`), `ASK-${number}`).toBe(1);
    }
    await until("nothing to be kept", () => stateOf(made)?.told === undefined);
  });

  it("is named after a cut however many there are, those of the cut before it too", async ({
    setup,
  }) => {
    const c = cloud();
    const kept = c.world.thread({ environment: ENVIRONMENT });
    const numbers = (from: number): number[] => Array.from({ length: 30 }, (_, at) => from + at);
    const made = setup({
      ships: c.driver,
      config,
      state: {
        delivered: 60,
        conversation: kept.id,
        driver: "codex-cloud",
        told: { unanswered: [[1, 60]] },
        cut: {
          since: Date.now() - 5000,
          at: Date.now() - 4000,
          by: "lost",
          turn: true,
          away: true,
          times: 1,
          signals: numbers(1),
        },
        atWork: {
          since: Date.now() - 3000,
          seen: Date.now() - 2000,
          session: "0199c4d8-0000-7000-8000-0000000000aa",
          turn: true,
          away: true,
          signals: numbers(31),
        },
      },
      before: (at: FakeConsole) => {
        at.says.delivered = 60;
        for (let number = 1; number <= 60; number += 1) {
          at.signal({ text: `SAID-${number}.` });
        }
      },
    });
    await completed(made, 1);
    const text = kept.turns[0]?.text ?? "";
    expect(text).not.toContain("SAID-");
    const named = namedIn(text);
    expect(numbers(1).filter((number) => !named.has(number))).toEqual([]);
    await until("nothing to be told of", () => stateOf(made)?.told === undefined);
  });
});

// A call may end with nothing said of its turn, and what it says then is all there is to know.
describe.concurrent("a message whose call somebody ends before a turn was said to begin", () => {
  const ASKED = "Error: turn/start failed: request outcome may be unknown";
  for (const [how, turn] of [
    ["its thread open", { opens: true }],
    ["the step that asks for a turn in its last words", { mute: ASKED, sent: true }],
  ] as const) {
    for (const act of ["stop", "restart", "reset", "the runner's end"] as const) {
      it(`is in doubt, and handed over by nobody again: ${how}, at ${act}`, async ({ setup }) => {
        const c = cloud();
        c.world.next(turn);
        const made = setup({ ships: c.driver, config, coolDownMs: 20 });
        made.console.signal({ text: "DEPLOY-A" });
        await until("the call", () => c.calls().length === 1);
        await sleep(100);
        let after = made;
        if (act === "the runner's end") {
          made.runner.stop();
          await made.done;
          after = setup({
            ships: cloud({}, c.world).driver,
            config,
            coolDownMs: 20,
            state: stateOf(made),
            before: (at: FakeConsole) => {
              at.says.delivered = stateOf(made)?.delivered ?? 0;
              at.signal({ text: "DEPLOY-A" });
            },
          });
        } else {
          made.console.signal({ kind: act, text: "" });
          await until("the session to end", () => made.console.ended.length === 1);
          if (act === "stop") {
            made.console.signal({ kind: "restart", text: "" });
          }
        }
        expect(made.console.lines("outcome_unknown")).toEqual([{ numbers: "#1" }]);
        c.calls()[0]?.finish();
        after.console.signal({ text: "ASK-B" });
        await completed(after, 1);
        const said = c
          .calls()
          .slice(1)
          .map(({ input }) => input)
          .join("\n");
        expect(said).toContain("ASK-B");
        expect(said).toContain("Whether you took #1 is not known");
        expect(said).not.toContain("DEPLOY-A");
      });
    }
  }
});

describe.concurrent("the word that nobody knows whether the agent took a signal, under a desk away", () => {
  it("is said again until a turn that began with it ended well, and then no more", async ({
    setup,
  }) => {
    const c = cloud();
    c.world.next({ lost: "Error: stream closed before the turn was accepted" });
    const made = setup({ ships: c.driver, config, coolDownMs: 20 });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the doubt", () => made.console.lines("outcome_unknown").length === 1);
    c.world.next({ fails: DENIED });
    made.console.signal({ text: "ASK-B" });
    await completed(made, 1);
    const DOUBT = "Whether you took #1 is not known";
    const [turns = []] = c.threads();
    expect(turns).toHaveLength(2);
    expect(turns[0]).toContain(DOUBT);
    expect(turns[1]).toContain(DOUBT);
    expect(turns[1]).toContain(`${ENDED} #2, above in this conversation.`);
    expect(times(turns, "DEPLOY-A")).toBe(0);
    await until("the doubt to be told", () => made.saved.at(-1)?.unsure === undefined);
    made.console.signal({ text: "ASK-C" });
    await completed(made, 2);
    expect(c.threads()[0]?.at(-1)).not.toContain("is not known");
  });
});

describe.concurrent("the model of a conversation begun elsewhere", () => {
  it("is not known to the console, whatever was chosen", async ({ setup }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread({ environment: ENVIRONMENT, model: "gpt-6-luna" });
    const c = cloud({ cloud: { environment: ENVIRONMENT, session: named.id } }, world);
    const made = setup({
      ships: c.driver,
      config,
      before: (at: FakeConsole) => {
        at.says.settings = { model: "gpt-6-sol", effort: null };
      },
    });
    made.console.signal({ text: "First." });
    await completed(made, 1);
    await made.console.quiet();
    expect(made.console.begun.map((begun) => begun.model)).toEqual([null]);
    expect(made.console.beats.at(-1)?.running).toEqual({ model: null, effort: null });
    // A reset begins one here, with the model chosen, which is known from then on.
    made.console.signal({ kind: "reset", text: "Anew." });
    await completed(made, 2);
    expect(made.console.begun.map((begun) => begun.model)).toEqual([null, "gpt-6-sol"]);
  });

  it("is not known of one the runner kept with no model either", async ({ setup }) => {
    const c = cloud();
    const kept = c.world.thread({ environment: ENVIRONMENT });
    const made = setup({
      ships: c.driver,
      config,
      state: { delivered: 0, conversation: kept.id, driver: "codex-cloud" },
      before: (at: FakeConsole) => {
        at.says.settings = { model: "gpt-6-sol", effort: null };
      },
    });
    made.console.signal({ text: "First." });
    await completed(made, 1);
    expect(made.console.begun.map((begun) => begun.model)).toEqual([null]);
  });
});
