import { describe, expect } from "vitest";
import { runnerStateOf } from "../cli/runner-files.js";
import { CLOUD_SETUP } from "../setup-guide.js";
import { createCodexCloudDriver } from "./codex-cloud.js";
import { leftOf } from "./left.js";
import { BEGINS_AWAY } from "./message.js";
import type { DriverHost } from "./registry.js";
import { CLOUD_REFUSALS, type CloudTurn, codexCloud } from "./testing/codex-cloud.js";
import {
  type FakeConsole,
  it,
  type Made,
  type Over,
  ownClock,
  sessionOf,
  TOKEN,
  until,
} from "./testing/runner.js";
import type { Driver, DriverMessage } from "./types.js";

// The runner over the `codex-cloud` driver as it ships, with a stand-in for the product's
// command (`testing/codex-cloud.ts`): what becomes of a signal where a message is a call, and a
// turn runs where neither the runner nor its driver reaches.

ownClock();

const ENVIRONMENT = "env-desk-1";
const FILE = "0199c4d8-0000-7000-8000-0000000000a1";

function cloud(
  over: Partial<DriverHost> = {},
  world = codexCloud({ environments: [ENVIRONMENT], exists: () => true }),
) {
  const ships = createCodexCloudDriver({
    spawn: world.spawn,
    cwd: "/home/mira/desk",
    cloud: { environment: ENVIRONMENT },
    // A message that is held is tried again at once.
    timing: { holdMs: [5], holdAtMostMs: 600_000 },
    ...over,
  });
  // What the runner handed the driver, whatever the driver then did with it: a test waits for
  // a message to be in the driver's hands, and not for a while.
  const sent: DriverMessage[] = [];
  const driver: Driver = {
    ...ships,
    start(options) {
      const session = ships.start(options);
      return {
        ...session,
        send: async (message) => {
          sent.push(message);
          await session.send(message);
        },
      };
    },
  };
  return {
    world,
    driver,
    sent,
    calls: () => world.calls.filter((call) => call.args[0] === "exec"),
    /** The words of every turn the provider took, in every thread. */
    turns: () =>
      [...world.threads.values()].flatMap((thread) => thread.turns.map((turn) => turn.text)),
  };
}
/**
 * Waits until so many turns are over on the record, in whichever session: a product that
 * could not go on ended one, and how many sessions a message then takes is the machine's pace.
 */
const turnsOver = (made: { readonly console: FakeConsole }, turns: number): Promise<void> =>
  until(
    `${turns} turns to be over`,
    () =>
      [...made.console.kept.values()].flat().filter((event) => event.text === "The turn completed.")
        .length >= turns,
  );
/** How many times a word stands in what the provider took. */
const times = (turns: readonly string[], word: string): number =>
  turns.join("\n").split(word).length - 1;

describe.concurrent("a runner over the codex-cloud driver", () => {
  it("hands a signal over as one call, counts it delivered when a turn began with it, and writes nothing where it runs", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud", secrets: { env: { GIT_TOKEN: "git.token" }, files: {} } },
      before: (at: FakeConsole) => {
        at.secrets.set("git.token", TOKEN);
      },
    });
    made.console.signal({
      text: "Read this.",
      attachments: [{ id: FILE, name: "plan.pdf", size: 2048, contentType: "application/pdf" }],
    });
    await until("the signal to be counted", () => made.saved.at(-1)?.delivered === 1);
    await made.console.turnOver();
    expect(calls()).toHaveLength(1);
    const text = calls()[0]?.input ?? "";
    expect(text).toContain("Read this.");
    // The file is named with what writes it where the agent works, and written nowhere here.
    expect(text).toContain("console agent signals me --files 1]");
    expect(made.files.written).toEqual([]);
    // No secret of the account's is the call's.
    expect(calls()[0]?.env).toEqual({});
    expect(JSON.stringify(calls()[0]?.args)).not.toContain(TOKEN);
    expect(made.console.record()).toContain("assistant: ready");
    const [thread] = [...world.threads.values()];
    expect(made.saved.at(-1)?.conversation).toBe(thread?.id);
    expect(made.saved.at(-1)?.driver).toBe("codex-cloud");
  });

  it("has a new conversation bring its desk up first of all, under the session's mark, and one that goes on do nothing", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    const one = setup({ ships: driver, config: { driver: "codex-cloud" } });
    one.console.signal({ text: "Read this." });
    await turnsOver(one, 1);
    one.console.signal({ text: "And this." });
    await turnsOver(one, 2);
    one.console.signal({ kind: "reset", text: "Anew." });
    await turnsOver(one, 3);
    const says = calls().map((call) => call.input ?? "");
    expect(says).toHaveLength(3);
    const heads = says.map((text) => text.slice(0, text.indexOf("\n\n")));
    const [first, second, third] = heads;
    const head = /^\[console (\w+) · runner\]\n(.*)$/s;
    for (const [at, begun] of [
      [0, first],
      [2, third],
    ] as const) {
      const [, mark, words] = head.exec(begun ?? "") ?? [];
      expect(words).toBe(BEGINS_AWAY);
      // The session's own words follow, which say what the mark is.
      expect(says[at]).toContain(`\n\n[console ${mark} · session]\n`);
    }
    expect(second).not.toContain(BEGINS_AWAY);
    expect(says[1]).not.toContain(CLOUD_SETUP);
    expect(world.threads.size).toBe(2);
    // A runner started after goes on with the thread, and says nothing of a desk that is there.
    const state = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    const two = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      ...(state === undefined ? {} : { state }),
      before: (at: FakeConsole) => {
        at.says.delivered = 3;
        for (const text of ["Read this.", "And this.", "Anew.", "Go on."]) {
          at.signal({ text });
        }
      },
    });
    await turnsOver(two, 1);
    expect(calls()).toHaveLength(4);
    expect(calls()[3]?.input).toContain("Go on.");
    expect(calls()[3]?.input).toContain("· session]");
    expect(calls()[3]?.input).not.toContain(CLOUD_SETUP);
  });

  it("holds a signal while a turn runs where the product works, says so, and delivers it once that turn is over", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    const kept = world.thread({ active: true });
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      state: { delivered: 0, conversation: kept.id, driver: "codex-cloud" },
    });
    made.console.signal({ text: "Deploy it." });
    await until("the wait to be said", () => made.console.lines("turn_waits").length === 1);
    await until("a second try", () => calls().length >= 2);
    // Nothing was sent: the signal is not counted, and nothing is said of it as lost.
    expect(made.saved.at(-1)?.delivered ?? 0).toBe(0);
    expect(made.console.lines("outcome_unknown")).toEqual([]);
    expect(kept.turns).toEqual([]);
    kept.active = false;
    await until("the signal to be counted", () => made.saved.at(-1)?.delivered === 1);
    await made.console.turnOver();
    expect(kept.turns).toHaveLength(1);
    expect(kept.turns[0]?.text).toContain("Deploy it.");
    expect(made.console.lines("turn_waits")).toHaveLength(1);
  });

  it("names a signal of which nothing tells with the next message, and sends it no second time", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    world.next({ lost: "Error: stream closed before the turn was accepted" });
    made.console.signal({ text: "Deploy it." });
    await until("the line", () => made.console.lines("outcome_unknown").length === 1);
    expect(made.console.lines("outcome_unknown")).toEqual([{ numbers: "#1" }]);
    expect(made.saved.at(-1)?.delivered).toBe(1);
    expect(made.saved.at(-1)?.unsure).toEqual([[1, 1]]);
    made.console.signal({ text: "And the docs." });
    await until("the second signal to be counted", () => made.saved.at(-1)?.delivered === 2);
    await made.console.turnOver();
    expect(calls()).toHaveLength(2);
    const text = calls()[1]?.input ?? "";
    expect(text).toContain("Whether you took #1 is not known");
    expect(text).toContain("console agent signals me --json --before 2 --limit 1");
    expect(text).toContain("And the docs.");
    expect(text).not.toContain("Deploy it.");
    // One thread, and one turn in it: the first message was not sent a second time.
    expect(world.threads.size).toBe(1);
    expect([...world.threads.values()][0]?.turns).toHaveLength(1);
  });
});

// A message the product took is never the runner's to send again (ADR-0384): under a desk
// away the driver says a turn over only once nothing waits, so what was sent since the agent
// was last done holds messages whose turns are long over.
describe.concurrent("a message whose turn began, under the codex-cloud driver", () => {
  const refusals: readonly (readonly [string, CloudTurn])[] = [
    [
      "the service could not be reached for the next",
      { refuses: "Error: thread/resume failed: gRPC failed: RpcStatus { code: 14, .. }" },
    ],
    ["nobody is signed in for the next", { refuses: CLOUD_REFUSALS.signedOut }],
  ];
  for (const [how, refusal] of refusals) {
    it(`is sent no second time where ${how}`, async ({ setup }) => {
      const { world, driver, calls, sent, turns } = cloud();
      const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
      world.next({ holds: true }, refusal);
      made.console.signal({ text: "DEPLOY-A" });
      await until("the first to be taken", () => made.saved.at(-1)?.delivered === 1);
      made.console.signal({ text: "ASK-B" });
      await until("the second to wait with the driver", () => sent.length === 2);
      calls()[0]?.finish("A is deployed");
      await until("the second to be taken", () => made.saved.at(-1)?.delivered === 2);
      await turnsOver(made, 1);
      // Three calls: the first's turn, the refusal, and the second's turn after the cool-down.
      expect(calls()).toHaveLength(3);
      expect(times(turns(), "DEPLOY-A")).toBe(1);
      expect(times(turns(), "ASK-B")).toBe(1);
    });
  }

  it("is sent no second time where the next was held for as long as the driver holds one", async ({
    setup,
  }) => {
    const { world, driver, calls, sent, turns } = cloud({
      timing: { holdMs: [5], holdAtMostMs: 0 },
    });
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    world.next({ holds: true });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be taken", () => made.saved.at(-1)?.delivered === 1);
    made.console.signal({ text: "ASK-B" });
    await until("the second to wait with the driver", () => sent.length === 2);
    const [thread] = [...world.threads.values()];
    calls()[0]?.finish("A is deployed");
    // A turn of somebody else's runs in the thread at once, and the driver gives the message back.
    if (thread !== undefined) {
      thread.active = true;
    }
    await until("the message to be the runner's again", () =>
      made.console.record().some((line) => line.includes("The product refused the turn.")),
    );
    if (thread !== undefined) {
      thread.active = false;
    }
    await until("the second to be taken", () => made.saved.at(-1)?.delivered === 2);
    await turnsOver(made, 1);
    expect(times(turns(), "DEPLOY-A")).toBe(1);
    expect(times(turns(), "ASK-B")).toBe(1);
  });

  it("is sent no second time where its turn said something and then failed for the sign-in, and is named as unfinished", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    world.next({ holds: true });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the first to be taken", () => made.saved.at(-1)?.delivered === 1);
    calls()[0]?.child.says({
      type: "item.completed",
      item: { type: "agent_message", text: "Deployed; checking now." },
    });
    calls()[0]?.fail("unexpected status 401 Unauthorized");
    await until("the session to end", () => made.console.ended.length === 1);
    // What comes next is handed over without the message that turn began with, with the word that
    // brings the agent back after the cool-down or behind it.
    made.console.signal({ text: "ASK-B" });
    const later = (): string[] => calls().flatMap((call, at) => (at === 0 ? [] : [call.input]));
    await until("what came next", () => later().some((input) => input.includes("ASK-B")));
    expect(later().join("\n")).not.toContain("DEPLOY-A");
    // What the agent said on the way is no answer: the message stands open, and is named so.
    expect(later()[0]).toContain(
      "Your turn ended before you were done with #1, above in this conversation.",
    );
  });
});

// A turn that began holds what it was handed, whatever ended it before the agent answered: the
// driver prints nothing of what the agent ran there, so no answer is not nothing done
// (ADR-0384). The signal is kept for the agent to come back to, and named as standing above:
// its words are in no later call, of this session, of one begun after, or of a runner started
// after. The limit's words and the sign-in's are invented: neither was seen of the real command.
describe.concurrent("a message whose turn began and was never answered, under the codex-cloud driver", () => {
  const LIMIT = "You've hit your usage limit. Try again later.";
  const ABOVE = "above in this conversation, handed to you before and not said again: #1";

  it("is named and not said again after the usage limit, in the session a supervisor's restart begins", async ({
    setup,
  }) => {
    const { world, driver, calls, turns } = cloud();
    world.next({ fails: LIMIT });
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 60_000,
      maxCoolDownMs: 60_000,
    });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the limit to be said", () => made.console.lines("limit_reached").length === 1);
    made.console.signal({ kind: "restart", text: "" });
    await until("a second call", () => calls().length === 2);
    await turnsOver(made, 1);
    const [thread] = [...world.threads.values()];
    expect(calls()[1]?.args.slice(2, 4)).toEqual(["resume", thread?.id]);
    expect(calls()[1]?.input).toContain(ABOVE);
    expect(times(turns(), "DEPLOY-A")).toBe(1);
  });

  it("is named and not said again after the usage limit, by a runner started after", async ({
    setup,
  }) => {
    const first = cloud();
    first.world.next({ fails: LIMIT });
    const one = setup({
      ships: first.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 60_000,
      maxCoolDownMs: 60_000,
    });
    one.console.signal({ text: "DEPLOY-A" });
    await until("the limit to be said", () => one.console.lines("limit_reached").length === 1);
    one.runner.stop();
    await one.done;
    const kept = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    expect(kept).toMatchObject({ kept: [[1, 1]], told: { unanswered: [[1, 1]] } });
    // The limit is over by the time the next runner starts: it brings the agent back at once.
    const next = cloud({}, first.world);
    const two = setup({
      ships: next.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 20,
      state: {
        ...kept,
        delivered: 1,
        conversation: kept?.conversation,
        limited: { since: Date.now() - 1000, until: Date.now() - 10 },
      },
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
      },
    });
    await until("a call of the runner after", () => first.calls().length === 2);
    await turnsOver(two, 1);
    const [thread] = [...first.world.threads.values()];
    expect(first.calls()[1]?.args.slice(2, 4)).toEqual(["resume", thread?.id]);
    expect(first.calls()[1]?.input).toContain(ABOVE);
    expect(times(first.turns(), "DEPLOY-A")).toBe(1);
  });

  it("is said whole in a conversation begun since, by a runner started between that one's thread and its turn", async ({
    setup,
  }) => {
    const first = cloud();
    // The limit in the first thread; then a reset, and a call that opens a second and says no more.
    first.world.next({ fails: LIMIT }, { opens: true });
    const one = setup({
      ships: first.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 60_000,
      maxCoolDownMs: 60_000,
    });
    one.console.signal({ text: "DEPLOY-A" });
    await until("the limit to be said", () => one.console.lines("limit_reached").length === 1);
    one.console.signal({ kind: "reset", text: "Anew." });
    await until("the second thread to be kept", () => {
      const [, second] = [...first.world.threads.values()];
      return second !== undefined && one.saved.at(-1)?.conversation === second.id;
    });
    // The runner is gone here, as with its machine: the state stands as it was last written.
    const kept = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    expect(kept?.told).toEqual({ before: [[1, 1]] });
    const next = cloud({}, first.world);
    setup({
      ships: next.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 20,
      state: kept,
      before: (at: FakeConsole) => {
        at.says.delivered = kept?.delivered ?? 0;
        at.signal({ text: "DEPLOY-A" });
        at.signal({ kind: "reset", text: "Anew." });
      },
    });
    await until("a call of the runner after", () => first.calls().length === 3);
    // The thread begun since holds nothing of it: named as standing there, it would be in no turn.
    expect(first.calls()[2]?.input).toContain("DEPLOY-A");
    expect(first.calls()[2]?.input).not.toContain(ABOVE);
  });

  it("is said by the runner of a machine to be of a turn that may run still, and never of one that ended", async ({
    setup,
  }) => {
    const { world, driver } = cloud();
    world.next({ holds: true });
    const away = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    away.console.signal({ text: "DEPLOY-A" });
    await until("the turn to be under way", () => away.saved.at(-1)?.delivered === 1);
    away.runner.stop();
    await away.done;
    // As the console's own leaves it, whether the account moved or its driver changed.
    const left = runnerStateOf(JSON.stringify(leftOf(away.saved.at(-1))));
    expect(left).toMatchObject({ atWork: { away: true } });
    const here = setup({
      config: { driver: "claude" },
      coolDownMs: 20,
      ...(left === undefined ? {} : { state: left }),
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
      },
    });
    const session = await sessionOf(here.product);
    await until("the message", () => session.sent.length === 1);
    const text = session.sent[0]?.text ?? "";
    expect(text).toContain("Your runner lost sight of your turn");
    expect(text).toContain(
      "A turn of yours had begun with #1 already, and nothing says that it is over.",
    );
    expect(text).toContain("DEPLOY-A");
    expect(text).not.toContain("ended before you were done");
    expect(text).not.toContain("is gone");
  });

  it("is named with the next message after its turn failed for the sign-in, which the cool-down's end brings by itself", async ({
    setup,
  }) => {
    const { world, driver, calls, turns } = cloud();
    world.next({ fails: "unexpected status 401 Unauthorized" });
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    made.console.signal({ text: "DEPLOY-A" });
    await until("a second call, by itself", () => calls().length === 2);
    await turnsOver(made, 1);
    expect(calls()[1]?.input).toContain(ABOVE);
    expect(times(turns(), "DEPLOY-A")).toBe(1);
    // And a runner started meanwhile would have known as much.
    expect(
      made.saved.some((state) => state.told?.unanswered?.some(([from]) => from === 1) === true),
    ).toBe(true);
  });

  it("is of a turn that is over once another began in its thread, however that one ends", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    world.next({ holds: true });
    const one = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    one.console.signal({ text: "DEPLOY-A" });
    await until("the first to be counted", () => one.saved.at(-1)?.delivered === 1);
    one.runner.stop();
    await one.done;
    // Its turn runs on where the product works, and is over before the next runner's message.
    for (const thread of world.threads.values()) {
      thread.active = false;
    }
    const before = calls().length;
    world.next({ fails: "unexpected status 401 Unauthorized" });
    const state = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    const two = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 20,
      ...(state === undefined ? {} : { state }),
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
        at.signal({ text: "ASK-B" });
      },
    });
    await until("the call after the one that failed", () => calls().length === before + 2);
    const [failed, after] = calls()
      .slice(before)
      .map((call) => call.input);
    expect(failed).toContain("Your runner lost sight of your turn");
    expect(after).toContain("Your turn ended before you were done with #2, above");
    expect(after).not.toContain("Nothing says that your turn");
    // The one the thread was at before is written as under way no more, from the next one's beginning on.
    const begun = two.saved.find(({ turns }) => turns?.at(-1)?.says.said[0]?.[0] === 2);
    expect(begun?.turns).toHaveLength(1);
  });

  it("is named after its turn failed for the sign-in, in the session a supervisor's restart begins", async ({
    setup,
  }) => {
    const { world, driver, calls, turns } = cloud();
    world.next({ fails: "unexpected status 401 Unauthorized" });
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 60_000,
      maxCoolDownMs: 60_000,
    });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the session to end", () => made.console.ended.length === 1);
    made.console.signal({ kind: "restart", text: "" });
    await until("a second call", () => calls().length === 2);
    await turnsOver(made, 1);
    expect(calls()[1]?.input).toContain(ABOVE);
    expect(times(turns(), "DEPLOY-A")).toBe(1);
  });
});

// What a cut had been handed is kept so that the agent is told it stands above, or is handed
// it again (ADR-0321). A signal of which nothing tells is neither's (ADR-0384): it is named
// as in doubt, and no word of the runner's says more of it.
describe.concurrent("a signal in doubt that a cut had been handed, under the codex-cloud driver", () => {
  /** A runner died with #1 handed over, a minute ago: the next one brings the agent back with it. */
  const cutAt = (conversation: string | undefined) => {
    const at = Date.now() - 60_000;
    return {
      delivered: 0,
      conversation,
      driver: "codex-cloud",
      atWork: { since: at, seen: at, session: "s", turn: true, signals: [1] },
    };
  };

  it("is not said to stand above in the conversation", async ({ setup }) => {
    const { world, driver, calls } = cloud();
    const kept = world.thread();
    world.next({ lost: "Error: stream closed before the turn was accepted" });
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 20,
      state: cutAt(kept.id),
      before: (at: FakeConsole) => {
        at.signal({ text: "DEPLOY-A" });
      },
    });
    await until("the line", () => made.console.lines("outcome_unknown").length === 1);
    // Owed the word of the cut still, the agent is brought back after the cool-down.
    await until("a second call", () => calls().length >= 2);
    expect(kept.turns.some((turn) => turn.text.includes("DEPLOY-A"))).toBe(false);
    const text = calls()[1]?.input ?? "";
    expect(text).toContain("Whether you took #1 is not known");
    expect(text).not.toContain("stands above in this conversation");
    expect(text).not.toContain("DEPLOY-A");
  });

  it("is not handed over by a runner started after, where the product named no conversation", async ({
    setup,
  }) => {
    const first = cloud();
    // The call names the step that asks for a turn, and printed no thread: nothing tells.
    first.world.next({
      refuses: "Error: turn/start failed: gRPC failed; request outcome may be unknown",
    });
    const one = setup({
      ships: first.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 60_000,
      state: cutAt(undefined),
      before: (at: FakeConsole) => {
        at.signal({ text: "DEPLOY-A" });
      },
    });
    await until("the line", () => one.console.lines("outcome_unknown").length === 1);
    await until("the signal to be counted", () => one.saved.at(-1)?.delivered === 1);
    one.runner.stop();
    await one.done;
    // What that runner kept, as the command reads it from the file.
    const kept = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    expect(kept?.unsure).toEqual([[1, 1]]);
    const next = cloud();
    const two = setup({
      ships: next.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 20,
      state: kept,
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "DEPLOY-A" });
      },
    });
    // The agent is brought back with word of the cut, and of the signal in doubt by its number.
    await until("a call of the second runner", () => next.calls().length >= 1);
    const text = next.calls()[0]?.input ?? "";
    expect(text).toContain("Whether you took #1 is not known");
    expect(text).not.toContain("DEPLOY-A");
    expect(first.calls()).toHaveLength(1);
    await until("the turn", () => two.console.record().includes("status: The turn completed."));
  });
});

// `cloud.session` of the settings is where the account's conversation begins, and not what it
// is for ever (ADR-0382): the runner goes on with the conversation it keeps, and a reset
// begins a new thread, as the message after it tells the agent.
describe.concurrent("a conversation that the account's settings name, under the codex-cloud driver", () => {
  it("is gone on with where the runner keeps none, and left for a new thread at a reset", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread({ environment: ENVIRONMENT });
    const { driver, calls } = cloud(
      { cloud: { environment: ENVIRONMENT, session: named.id } },
      world,
    );
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    made.console.signal({ text: "First." });
    await made.console.turnOver();
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", named.id]);
    expect(made.saved.at(-1)?.conversation).toBe(named.id);
    made.console.signal({ kind: "reset", text: "Begin anew." });
    await until("a second call", () => calls().length === 2);
    await turnsOver(made, 2);
    // A thread of its own, in the same environment: the one named holds the first turn alone.
    expect(calls()[1]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", ENVIRONMENT]);
    expect(calls()[1]?.input).toContain("this is a new conversation");
    expect(named.turns).toHaveLength(1);
    const begun = [...world.threads.values()].find((thread) => thread.id !== named.id);
    expect(begun?.turns).toHaveLength(1);
    expect(made.saved.at(-1)?.conversation).toBe(begun?.id);
    // And the runner goes on with the one it keeps from there on.
    made.console.signal({ text: "Third." });
    await until("a third call", () => calls().length === 3);
    expect(calls()[2]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", begun?.id]);
  });

  it("is not gone back to by a runner started after a reset, before the product named a thread", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread({ environment: ENVIRONMENT });
    const first = cloud({ cloud: { environment: ENVIRONMENT, session: named.id } }, world);
    const one = setup({
      ships: first.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 60_000,
      state: { delivered: 0, conversation: named.id, driver: "codex-cloud" },
    });
    // The call after the reset is refused: no thread was named when the runner is stopped.
    world.next({ refuses: "Error: thread/start failed: gRPC failed: RpcStatus { code: 14, .. }" });
    one.console.signal({ kind: "reset", text: "Begin anew." });
    await until("the refusal", () => first.calls().length === 1);
    await until("the session to end", () => one.console.ended.length === 1);
    one.runner.stop();
    await one.done;
    const kept = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    expect(kept?.conversation).toBeUndefined();
    const next = cloud({ cloud: { environment: ENVIRONMENT, session: named.id } }, world);
    const two = setup({
      ships: next.driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 20,
      state: kept,
    });
    two.console.signal({ text: "Go on." });
    await until("a call of the second runner", () => next.calls().length === 2);
    expect(next.calls()[1]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", ENVIRONMENT]);
    expect(named.turns).toEqual([]);
  });

  it("is gone on with by a runner whose state is of another driver's conversation", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread({ environment: ENVIRONMENT });
    const { driver, calls } = cloud(
      { cloud: { environment: ENVIRONMENT, session: named.id } },
      world,
    );
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      state: { delivered: 0, conversation: "a-conversation-of-codex", driver: "codex" },
    });
    made.console.signal({ text: "First." });
    await made.console.turnOver();
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", named.id]);
  });

  it("is gone on with where another driver's conversation was let go and none was named since", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread({ environment: ENVIRONMENT });
    const { driver, calls } = cloud(
      { cloud: { environment: ENVIRONMENT, session: named.id } },
      world,
    );
    // The reset was of a conversation under `claude`: nothing was let go under this driver.
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      state: { delivered: 0, conversation: undefined, driver: "claude", fresh: true },
    });
    made.console.signal({ text: "First." });
    await made.console.turnOver();
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", named.id]);
  });

  for (const [when, conversation, key] of [
    ["day", "daily", "day"],
    ["week", "weekly", "week"],
  ] as const) {
    it(`is gone on with where the first signal ever is the ${when}'s, and left for a new thread at the next`, async ({
      setup,
    }) => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const named = world.thread({ environment: ENVIRONMENT });
      const { driver, calls } = cloud(
        { cloud: { environment: ENVIRONMENT, session: named.id } },
        world,
      );
      const made = setup({ ships: driver, config: { driver: "codex-cloud", conversation } });
      made.console.signal({
        kind: "wake",
        by: null,
        source: "schedule",
        key,
        text: `A new ${when}.`,
      });
      await made.console.turnOver();
      expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", named.id]);
      made.console.signal({
        kind: "wake",
        by: null,
        source: "schedule",
        key,
        text: `Another new ${when}.`,
      });
      await until("a second call", () => calls().length === 2);
      expect(calls()[1]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", ENVIRONMENT]);
    });
  }

  it("is not gone on with at a new day where a reset let the conversation go and no thread was named since", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread({ environment: ENVIRONMENT });
    const { driver, calls } = cloud(
      { cloud: { environment: ENVIRONMENT, session: named.id } },
      world,
    );
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud", conversation: "daily" },
      state: { delivered: 0, conversation: undefined, driver: "codex-cloud", fresh: true },
    });
    made.console.signal({
      kind: "wake",
      by: null,
      source: "schedule",
      key: "day",
      text: "A new day.",
    });
    await made.console.turnOver();
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", ENVIRONMENT]);
    expect(named.turns).toEqual([]);
  });

  it("is gone to as another is named, once, and a new conversation after does not go back (ADR-0392)", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const before = world.thread({ environment: ENVIRONMENT });
    const named = world.thread({ environment: ENVIRONMENT });
    const settings = { environment: ENVIRONMENT, session: named.id };
    const { driver, calls } = cloud({ cloud: settings }, world);
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud", cloud: settings },
      state: {
        delivered: 0,
        conversation: before.id,
        driver: "codex-cloud",
        began: 1,
        named: null,
      },
    });
    made.console.signal({ text: "First." });
    await turnsOver(made, 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", named.id]);
    expect(before.turns).toEqual([]);
    expect(made.console.lines("session_not_used")).toEqual([]);
    expect(made.saved.at(-1)).toMatchObject({ named: named.id, conversation: named.id });
    // Its word is spent: the reset begins a thread of its own, and a runner started after keeps to it.
    made.console.signal({ kind: "reset", text: "Begin anew." });
    made.console.signal({ text: "Second." });
    await until("a second call", () => calls().length === 2);
    expect(calls()[1]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", ENVIRONMENT]);
    await turnsOver(made, 2);
    const kept = made.saved.at(-1);
    expect(kept?.conversation).not.toBe(named.id);
    const next = cloud({ cloud: settings }, world);
    const after = setup({
      ships: next.driver,
      config: { driver: "codex-cloud", cloud: settings },
      // How far it was is of the console before: this one numbers its signals anew.
      state: {
        ...runnerStateOf(JSON.stringify(kept)),
        conversation: kept?.conversation,
        delivered: 0,
      },
    });
    after.console.signal({ text: "Third." });
    // The provider's calls are counted, whichever runner made them.
    await until("a third call", () => next.calls().length === 3);
    expect(next.calls()[2]?.args.slice(0, 4)).toEqual([
      "exec",
      "--cloud",
      "resume",
      kept?.conversation,
    ]);
  });

  it("is let go of as another environment is named, once, and one begins there, which the record says (ADR-0409)", async ({
    setup,
  }) => {
    const other = "env-desk-2";
    const world = codexCloud({ environments: [ENVIRONMENT, other] });
    const before = world.thread({ environment: ENVIRONMENT });
    const { driver, calls } = cloud({ cloud: { environment: other } }, world);
    const config = { driver: "codex-cloud", cloud: { environment: other } } as const;
    const kept = { delivered: 0, conversation: before.id, driver: "codex-cloud", began: 1 };
    const made = setup({ ships: driver, config, state: { ...kept, begunIn: ENVIRONMENT } });
    made.console.signal({ text: "First." });
    await turnsOver(made, 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", other]);
    // It is new there: its desk is brought up first of all.
    expect(calls()[0]?.input).toContain(BEGINS_AWAY);
    expect(before.turns).toEqual([]);
    expect(made.console.lines("conversation_anew")).toEqual([
      expect.objectContaining({ by: "environment" }),
    ]);
    const begun = [...world.threads.values()].find((thread) => thread.id !== before.id);
    const stands = made.saved.at(-1);
    expect(stands).toMatchObject({ begunIn: other, conversation: begun?.id });
    // A runner started after goes on with it.
    const next = cloud({ cloud: { environment: other } }, world);
    const state = runnerStateOf(JSON.stringify({ ...stands, delivered: 0 }));
    const after = setup({ ships: next.driver, config, ...(state === undefined ? {} : { state }) });
    after.console.signal({ text: "Second." });
    await turnsOver(after, 1);
    expect(next.calls()[1]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", begun?.id]);
    expect(after.console.lines("conversation_anew")).toEqual([]);
  });

  it("is gone on with where its own environment is named again before one began in the other", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const before = world.thread({ environment: ENVIRONMENT });
    const slip = { environment: "env-pasted-wrong" };
    const kept = { delivered: 0, conversation: before.id, driver: "codex-cloud", began: 1 };
    const made = setup({
      ships: cloud({ cloud: slip }, world).driver,
      config: { driver: "codex-cloud", cloud: slip },
      state: { ...kept, begunIn: ENVIRONMENT },
    });
    made.console.signal({ text: "First." });
    await until("a refusal", () => made.console.lines("no_session").length === 1);
    // None began there, so the record says of none that it did.
    expect(made.console.lines("conversation_anew")).toEqual([]);
    const state = runnerStateOf(JSON.stringify({ ...made.saved.at(-1), delivered: 0 }));
    const { driver, calls } = cloud({}, world);
    const after = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      ...(state === undefined ? {} : { state }),
    });
    after.console.signal({ text: "First." });
    await turnsOver(after, 1);
    expect(calls().at(-1)?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", before.id]);
    expect(after.console.lines("conversation_anew")).toEqual([]);
  });

  it.for([
    ["none", undefined],
    ["half of one", `asenvcfg_${"0a".repeat(16)}`],
  ])(
    "is let go of for no environment that a thread could begin in: the settings name %s",
    async ([, environment], { setup }) => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const before = world.thread({ environment: ENVIRONMENT });
      const settings = environment === undefined ? {} : { environment };
      const { driver, calls } = cloud({ cloud: settings }, world);
      const kept = { delivered: 0, conversation: before.id, driver: "codex-cloud", began: 1 };
      const made = setup({
        ships: driver,
        config: { driver: "codex-cloud", cloud: settings },
        state: { ...kept, begunIn: ENVIRONMENT },
      });
      made.console.signal({ text: "First." });
      await turnsOver(made, 1);
      expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", before.id]);
      // Which it began in is kept: another one named later is another one still.
      expect(made.saved.at(-1)).toMatchObject({ begunIn: ENVIRONMENT, conversation: before.id });
    },
  );

  it("stays where the state does not say which environment it began in, and is taken to have begun in the one that is named", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const before = world.thread({ environment: ENVIRONMENT });
    const { driver, calls } = cloud({}, world);
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      state: { delivered: 0, conversation: before.id, driver: "codex-cloud", began: 1 },
    });
    await until("the state to be written", () => made.saved.at(-1)?.begunIn === ENVIRONMENT);
    made.console.signal({ text: "First." });
    await turnsOver(made, 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", before.id]);
    expect(made.console.lines("conversation_anew")).toEqual([]);
  });

  it("is the one that is named where another environment is named with it, and none is said to begin", async ({
    setup,
  }) => {
    const other = "env-desk-2";
    const world = codexCloud({ environments: [ENVIRONMENT, other] });
    const before = world.thread({ environment: ENVIRONMENT });
    const named = world.thread({ environment: other });
    const settings = { environment: other, session: named.id };
    const { driver, calls } = cloud({ cloud: settings }, world);
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud", cloud: settings },
      state: {
        delivered: 0,
        conversation: before.id,
        driver: "codex-cloud",
        began: 1,
        named: null,
        begunIn: ENVIRONMENT,
      },
    });
    made.console.signal({ text: "First." });
    await turnsOver(made, 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", named.id]);
    expect(made.console.lines("conversation_anew")).toEqual([]);
    expect(made.saved.at(-1)).toMatchObject({ begunIn: other, conversation: named.id });
  });

  it("is told of its desk by the first turn that begins in it, whichever session opened it", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    // The thread opens, and the call ends for a sign-in that is over: no turn began.
    world.next({ lost: CLOUD_REFUSALS.signedOut });
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    made.console.signal({ text: "Read this." });
    await turnsOver(made, 1);
    expect(made.console.begun).toHaveLength(2);
    const [thread] = [...world.threads.values()];
    expect(world.threads.size).toBe(1);
    expect(calls()[1]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", thread?.id]);
    expect(calls()[1]?.input).toContain(BEGINS_AWAY);
    // And by a runner started in between, from what the one before it kept.
    const opened = made.saved.find((state) => state.unbegun === true);
    const state = runnerStateOf(JSON.stringify({ ...opened, delivered: 0 }));
    const next = cloud({}, world);
    const after = setup({
      ships: next.driver,
      config: { driver: "codex-cloud" },
      ...(state === undefined ? {} : { state }),
    });
    after.console.signal({ text: "Read this." });
    await turnsOver(after, 1);
    expect(next.calls().at(-1)?.args.slice(0, 4)).toEqual([
      "exec",
      "--cloud",
      "resume",
      thread?.id,
    ]);
    expect(next.calls().at(-1)?.input).toContain(BEGINS_AWAY);
    // Told once: the session after finds a conversation that is under way.
    made.console.signal({ kind: "restart", text: "" });
    made.console.signal({ text: "Go on." });
    await turnsOver(made, 2);
    expect(calls().at(-1)?.input).toContain("Go on.");
    expect(calls().at(-1)?.input).not.toContain(BEGINS_AWAY);
  });

  it("is not gone to by a runner whose state does not say what was named before, which takes it as it stands", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const before = world.thread({ environment: ENVIRONMENT });
    const named = world.thread({ environment: ENVIRONMENT });
    const settings = { environment: ENVIRONMENT, session: named.id };
    const { driver, calls } = cloud({ cloud: settings }, world);
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud", cloud: settings },
      state: { delivered: 0, conversation: before.id, driver: "codex-cloud", began: 1 },
    });
    made.console.signal({ text: "First." });
    await turnsOver(made, 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", before.id]);
    expect(made.saved.at(-1)).toMatchObject({ named: named.id, conversation: before.id });
  });

  it("is said on the record not to be the one in use where the runner keeps another, once, with that one and since when", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread({ environment: ENVIRONMENT });
    const kept = world.thread({ environment: ENVIRONMENT });
    const { driver, calls } = cloud(
      { cloud: { environment: ENVIRONMENT, session: named.id } },
      world,
    );
    const began = Date.UTC(2026, 10, 2, 8, 0);
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      state: { delivered: 0, conversation: kept.id, driver: "codex-cloud", began },
    });
    made.console.signal({ text: "First." });
    await turnsOver(made, 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", kept.id]);
    expect(made.console.lines("session_not_used")).toEqual([
      expect.objectContaining({
        named: named.id,
        session: kept.id,
        since: new Date(began).toISOString(),
      }),
    ]);
    // A session begun after says it no more.
    made.console.signal({ kind: "restart", text: "" });
    made.console.signal({ text: "Second." });
    await until("a second session", () => made.console.begun.length === 2);
    await turnsOver(made, 2);
    expect(made.console.lines("session_not_used")).toHaveLength(1);
  });
});

// The signals in doubt are kept and named as ranges (ADR-0384): those that waited together are
// one range, however many they are, and none is counted delivered and then named to nobody.
describe.concurrent("signals in doubt, however many, under the codex-cloud driver", () => {
  it("are all kept, and named with the command that reads them, where sixty went in one call", async ({
    setup,
  }) => {
    const { world, driver, calls, sent } = cloud();
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    world.next({ holds: true }, { lost: "Error: stream closed before the turn was accepted" });
    made.console.signal({ text: "First." });
    await until("the first to be taken", () => made.saved.at(-1)?.delivered === 1);
    for (let number = 2; number <= 61; number += 1) {
      made.console.signal({ text: `Signal ${number}.` });
    }
    // One message of the runner's: it shows the first of them and counts the rest.
    await until("all of them to wait with the driver", () =>
      sent.some((message) => message.text.includes("40 more signals, not shown here")),
    );
    calls()[0]?.finish("Done.");
    await until("all of them to be counted", () => made.saved.at(-1)?.delivered === 61);
    expect(made.saved.at(-1)?.unsure).toEqual([[2, 61]]);
    expect(made.saved.at(-1)?.unsureMore).toBeUndefined();
    made.console.signal({ text: "And the docs." });
    await until("the next to be taken", () => made.saved.at(-1)?.delivered === 62);
    const text = calls().at(-1)?.input ?? "";
    expect(text).toContain("Whether you took #2-#61 is not known");
    expect(text).toContain("console agent signals me --json --before 62 --limit 60\n");
    expect(text).not.toContain("Signal 2.");
  });
});

// "The thread was printed" is a `thread.started` line of the call, and no other line
// (ADR-0382): a notice of the command's own ahead of a refusal makes nothing unknown.
describe.concurrent("a refusal behind a line that is no thread, under the codex-cloud driver", () => {
  it("leaves the signal the runner's to send again, and counts nothing delivered", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const { driver, calls } = cloud(
      {
        spawn: (command, args, options) => {
          const child = world.spawn(command, args, options);
          return args[0] !== "exec"
            ? child
            : {
                ...child,
                lines: (async function* () {
                  yield "A newer version of the command is there.";
                  yield* child.lines;
                })(),
              };
        },
        cloud: { environment: "env-mistyped" },
      },
      world,
    );
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    made.console.signal({ text: "Deploy it." });
    // Tried again after the cool-down, as what a product refused is.
    await until("a second try", () => calls().length >= 2);
    expect(made.saved.at(-1)?.delivered ?? 0).toBe(0);
    expect(made.saved.at(-1)?.unsure).toBeUndefined();
    expect(made.console.lines("outcome_unknown")).toEqual([]);
    expect(calls()[1]?.input).toContain("Deploy it.");
  });
});

// The product keeps the model a thread began with and does not say which one a thread runs
// (ADR-0382): the driver says it as it begins a thread, and the runner keeps it with the
// conversation, so that a session after knows what a choice is compared with.
describe.concurrent("the model a thread was begun with, under the codex-cloud driver", () => {
  it("is kept with the conversation, and a session after says that another is chosen", async ({
    setup,
  }) => {
    const first = cloud();
    const one = setup({
      ships: first.driver,
      config: { driver: "codex-cloud" },
      before: (at: FakeConsole) => {
        at.says.settings = { model: "gpt-6-luna", effort: null };
      },
    });
    one.console.signal({ text: "First." });
    await one.console.turnOver();
    expect(one.saved.at(-1)?.begunWith).toBe("gpt-6-luna");
    one.runner.stop();
    await one.done;
    const kept = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    expect(kept?.begunWith).toBe("gpt-6-luna");
    // Another model is chosen while no session is open: the thread does not take it.
    const next = cloud({}, first.world);
    const two = setup({
      ships: next.driver,
      config: { driver: "codex-cloud" },
      state: kept,
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "First." });
        at.says.settings = { model: "gpt-6-sol", effort: null };
      },
    });
    two.console.signal({ text: "Second." });
    await two.console.turnOver();
    expect(two.console.lines("model_kept")).toEqual([{ model: "gpt-6-sol" }]);
    expect(next.calls().at(-1)?.args).not.toContain("-m");
    // A reset lets the model go with the conversation: the next thread begins with the one chosen.
    two.console.signal({ kind: "reset", text: "Begin anew." });
    await turnsOver(two, 2);
    expect(next.calls().at(-1)?.args).toContain("gpt-6-sol");
    expect(two.saved.at(-1)?.begunWith).toBe("gpt-6-sol");
  });
});

// A thread keeps the model it began with (ADR-0382): what the console is told the agent runs is
// that model, whatever was chosen since, in the session as it begins and with every heartbeat.
describe.concurrent("the model the console is told of, under the codex-cloud driver", () => {
  it("is the one the thread was begun with, none said among it, where another was chosen before the session began", async ({
    setup,
  }) => {
    const first = cloud();
    const one = setup({ ships: first.driver, config: { driver: "codex-cloud" } });
    one.console.signal({ text: "First." });
    await turnsOver(one, 1);
    one.runner.stop();
    await one.done;
    const kept = runnerStateOf(JSON.stringify(one.saved.at(-1)));
    expect(kept?.begunWith).toBe(null);
    const next = cloud({}, first.world);
    const two = setup({
      ships: next.driver,
      config: { driver: "codex-cloud" },
      state: kept,
      before: (at: FakeConsole) => {
        at.says.delivered = 1;
        at.signal({ text: "First." });
        at.says.settings = { model: "gpt-6-sol", effort: null };
      },
    });
    two.console.signal({ text: "Second." });
    await turnsOver(two, 1);
    await two.console.quiet();
    expect(two.console.lines("model_kept")).toHaveLength(1);
    expect(two.console.begun.map((begun) => begun.model)).toEqual([null]);
    expect(two.console.beats.some((beat) => beat.running?.model === "gpt-6-sol")).toBe(false);
    expect(two.console.beats.at(-1)?.running?.model).toBe(null);
  });

  it("is the one chosen where the provider has the thread no more and one is begun with it", async ({
    setup,
  }) => {
    const { driver, world } = cloud();
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      state: {
        delivered: 0,
        conversation: "0199c4d8-0000-7000-8000-00000000beef",
        driver: "codex-cloud",
        begunWith: "gpt-6-luna",
      },
      before: (at: FakeConsole) => {
        at.says.settings = { model: "gpt-6-sol", effort: null };
      },
    });
    made.console.signal({ text: "First." });
    await turnsOver(made, 1);
    await until(
      "the console to be told",
      () => made.console.beats.at(-1)?.running?.model === "gpt-6-sol",
    );
    expect([...world.threads.values()].map((thread) => thread.model)).toEqual(["gpt-6-sol"]);
    expect(made.saved.at(-1)?.begunWith).toBe("gpt-6-sol");
  });
});

// A call that prints nothing and does not end holds nothing up for ever (ADR-0382): an
// interrupt ends it, which the record says, and what it was handed is the runner's again.
describe.concurrent("a call that names no thread, under the codex-cloud driver", () => {
  /** A driver whose n-th call of a turn opens and says nothing, as the real one does for half a minute. */
  const slowAt = (nth: number, world = codexCloud({ environments: [ENVIRONMENT] })) => {
    let turn = 0;
    return cloud(
      {
        spawn: (command, args, options) => {
          const child = world.spawn(command, args, options);
          if (args[0] !== "exec") {
            return child;
          }
          turn += 1;
          return turn === nth ? { ...child, end: () => undefined } : child;
        },
      },
      world,
    );
  };

  it("is ended at a supervisor's interrupt, and hands over at once what it carried, the supervisor's words first", async ({
    setup,
  }) => {
    const { driver, calls, turns } = slowAt(1);
    // A cool-down no test waits out: nothing here is left to one.
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 600_000,
      maxCoolDownMs: 600_000,
    });
    made.console.signal({ text: "Deploy it." });
    await until("the call", () => calls().length === 1);
    made.console.signal({ kind: "interrupt", text: "Not that one: deploy the other." });
    await until("both to be taken", () => made.saved.at(-1)?.delivered === 2);
    await made.console.turnOver();
    expect(calls()).toHaveLength(2);
    expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
    const words = calls()[1]?.input ?? "";
    expect(words.indexOf("Not that one: deploy the other.")).toBeGreaterThan(-1);
    expect(words.indexOf("Deploy it.")).toBeGreaterThan(
      words.indexOf("Not that one: deploy the other."),
    );
    expect(times(turns(), "Deploy it.")).toBe(1);
    // The record says what was done, in true words: the runner ended the call, the product
    // refused nothing, and nothing of its version is guessed at.
    expect(made.console.lines("call_interrupted")).toHaveLength(1);
    expect(made.console.record().join("\n")).toContain("ended at an interrupt");
    expect(made.console.lines("turn_refused")).toEqual([]);
    expect(made.console.lines("version_untried")).toEqual([]);
    expect(made.console.lines("outcome_unknown")).toEqual([]);
    // One session, which never stood as failed.
    expect(made.console.ended).toEqual([]);
    expect(made.console.beats.some((beat) => beat.state === "failed")).toBe(false);
  });

  it("says nothing of the product's version where one that was not tried is interrupted so", async ({
    setup,
  }) => {
    const at = slowAt(1);
    const driver: Driver = { ...at.driver, product: { ...at.driver.product, tried: ["0.1.0"] } };
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 600_000 });
    made.console.signal({ text: "Deploy it." });
    await until("the call", () => at.calls().length === 1);
    made.console.signal({ kind: "interrupt", text: "Stop." });
    await until("both to be taken", () => made.saved.at(-1)?.delivered === 2);
    await made.console.turnOver();
    expect(made.console.lines("call_interrupted")).toHaveLength(1);
    expect(made.console.lines("version_untried")).toEqual([]);
    expect(made.console.beats.some((beat) => beat.state === "failed")).toBe(false);
  });

  it("keeps a signal the runner's where the one more try a reset gave it is ended at an interrupt", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    // The first call is refused, and the second, the try the reset gives, opens slowly.
    const { driver, calls, turns } = slowAt(2, world);
    world.next({ refuses: "Error: thread/start failed: gRPC failed: RpcStatus { code: 14, .. }" });
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud" },
      coolDownMs: 600_000,
      maxCoolDownMs: 600_000,
    });
    made.console.signal({ text: "DEPLOY-A" });
    await until("the refusal", () => made.console.ended.length === 1);
    made.console.signal({ kind: "reset", text: "" });
    await until("the try the reset gives", () => calls().length === 2);
    made.console.signal({ kind: "interrupt", text: "WAIT-C" });
    await until("a third call", () => calls().length === 3);
    await turnsOver(made, 1);
    // The runner ended that call itself: the product refused nothing a second time, so the
    // signal is not let go, and reaches a turn once.
    expect(made.console.lines("let_go_after_reset")).toEqual([]);
    expect(calls()[2]?.input).toContain("WAIT-C");
    expect(calls()[2]?.input).toContain("DEPLOY-A");
    expect(times(turns(), "DEPLOY-A")).toBe(1);
  });
});

// A picture is a file the command reads on the runner's machine (ADR-0382). The message says
// "shown to you" of exactly the pictures the call hands over, and of every other that it was
// not shown, with the command that writes it where the agent works.
describe.concurrent("pictures, under the codex-cloud driver", () => {
  const FOLDER = "/tmp/console-runner-b2";
  /** A folder of the driver's own, with what was written in it; one file cannot be written, by its turn, where the test says. */
  const scratch = (refused?: number) => {
    const written: string[] = [];
    let asked = 0;
    return {
      written,
      make: async () => ({
        path: FOLDER,
        write: async (name: string) => {
          asked += 1;
          if (asked === refused) {
            throw new Error("ENOSPC: no space left on device");
          }
          written.push(name);
          return `${FOLDER}/${name}`;
        },
        remove: async () => undefined,
      }),
    };
  };
  const pictures = (which: string, count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `0199c4d8-0000-7000-8000-0000000000${index + 10}`,
      name: `${which}-${index + 1}.png`,
      size: 3,
      contentType: "image/png",
    }));
  const flags = (args: readonly string[] | undefined): number =>
    (args ?? []).filter((word) => word === "-i").length;

  it("are all handed over where two signals of six went in one call, and each is said to be shown", async ({
    setup,
  }) => {
    const { world, driver, calls, sent } = cloud({ scratch: scratch().make });
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    world.next({ holds: true });
    made.console.signal({ text: "First." });
    await until("the first to be taken", () => made.saved.at(-1)?.delivered === 1);
    made.console.signal({ text: "Look at one.", attachments: pictures("one", 6) });
    made.console.signal({ text: "Look at two.", attachments: pictures("two", 6) });
    await until("both to wait with the driver", () =>
      sent.some((message) => message.text.includes("Look at two.")),
    );
    calls()[0]?.finish("Done.");
    await until("both to be taken", () => made.saved.at(-1)?.delivered === 3);
    const call = calls()[1];
    expect(flags(call?.args)).toBe(12);
    expect((call?.input ?? "").split("attached picture, shown to you").length - 1).toBe(12);
    expect(call?.cwd).toBe(FOLDER);
  });

  it("says of a picture whose file could not be written that it was not shown, with the command, and marks it on the record", async ({
    setup,
  }) => {
    const { driver, calls } = cloud({ scratch: scratch(2).make });
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    made.console.signal({ text: "Look.", attachments: pictures("one", 3) });
    await made.console.turnOver();
    const text = calls()[0]?.input ?? "";
    expect(flags(calls()[0]?.args)).toBe(2);
    expect(text.split("attached picture, shown to you").length - 1).toBe(2);
    expect(text).toContain(
      "attached picture, not shown to you: one-2.png · image/png · 3 B · not on your machine, this writes it to work/inbox/1/: console agent signals me --files 1]",
    );
    const sent = [...made.console.kept.values()].flat().find((event) => event.text === "Look.");
    expect(sent?.data?.unseen).toBe("one-2.png");
  });

  /** The signals on the record, each by its words, with the pictures of it that were not shown. */
  const recorded = (made: { readonly console: FakeConsole }, text: string) =>
    [...made.console.kept.values()]
      .flat()
      .filter((event) => event.text === text)
      .map((event) => event.data?.unseen);

  // At the console a call waits for its process to begin and takes along what came meanwhile, but
  // for a picture, which is an argument of the call (ADR-0380). What the record holds as read, what
  // is counted and what is said again are of what the call carried, whatever becomes of the next.
  describe.concurrent("behind a call that waits for its process", () => {
    /** One signal in the call, one with a picture after it and an interrupt after that, and the process begun. */
    const behind = async (setup: (over: Over) => Made, ...turns: readonly CloudTurn[]) => {
      const world = codexCloud({ environments: [ENVIRONMENT], exists: () => true });
      const begins = Promise.withResolvers<boolean>();
      const at = cloud(
        {
          scratch: scratch().make,
          spawn: (command, args, options) => {
            const child = world.spawn(command, args, options);
            return args[0] === "exec" ? { ...child, started: begins.promise } : child;
          },
        },
        world,
      );
      world.next(...turns);
      const made = setup({ ships: at.driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
      made.console.signal({ text: "ONE-A" });
      await until("the call", () => at.calls().length === 1);
      made.console.signal({ text: "SEE-B", attachments: pictures("one", 1) });
      // By itself: two that come at once are one message of the runner's.
      await until("the picture to be with the driver", () => at.sent.length === 2);
      expect(at.sent[1]?.images).toHaveLength(1);
      made.console.signal({ kind: "interrupt", text: "STOP-C" });
      await until("all three to be with the driver", () => at.sent.length === 3);
      begins.resolve(true);
      return { ...at, made };
    };

    it("are said once each where the next call is refused, and none is counted that no call carried", async ({
      setup,
    }) => {
      const { made, calls, turns } = await behind(
        setup,
        { holds: true },
        { refuses: CLOUD_REFUSALS.signedOut },
      );
      await until("the turn to begin", () => (made.saved.at(-1)?.delivered ?? 0) > 0);
      expect(made.saved.at(-1)?.delivered).toBe(1);
      expect(calls()[0]?.input).not.toContain("STOP-C");
      calls()[0]?.finish("done with the first");
      await until("the rest to be taken", () => made.saved.at(-1)?.delivered === 3);
      await until("the turn with them", () => times(turns(), "STOP-C") > 0);
      for (const word of ["ONE-A", "SEE-B", "STOP-C"]) {
        expect([word, times(turns(), word)]).toEqual([word, 1]);
      }
    });

    it("are left to the runner started after where this one is stopped in the turn", async ({
      setup,
    }) => {
      const { made } = await behind(setup, { holds: true });
      await until("the turn to begin", () => (made.saved.at(-1)?.delivered ?? 0) > 0);
      made.runner.stop();
      await made.done;
      expect(made.saved.at(-1)?.delivered).toBe(1);
      expect(made.saved.at(-1)?.unsure ?? []).toEqual([]);
      expect(recorded(made, "SEE-B")).toEqual([]);
      expect(recorded(made, "STOP-C")).toEqual([]);
    });

    it("are not in doubt where nothing tells whether the call before them was taken", async ({
      setup,
    }) => {
      const { made, turns } = await behind(setup, {
        lost: "Error: stream closed before the turn was accepted",
      });
      await until("all to be counted", () => made.saved.at(-1)?.delivered === 3);
      await until("the turn with the rest", () => times(turns(), "STOP-C") > 0);
      expect(made.console.lines("outcome_unknown")).toEqual([{ numbers: "#1" }]);
      expect(times(turns(), "SEE-B")).toBe(1);
      expect(times(turns(), "STOP-C")).toBe(1);
    });
  });

  for (const [which, words, others] of [
    ["is no picture to it", CLOUD_REFUSALS.notAPicture, true],
    ["it cannot decode", CLOUD_REFUSALS.brokenPicture, true],
    ["it refuses in words never seen", "Error: image too large: 9000 px on its longest side", true],
    ["it cannot read as a file", CLOUD_REFUSALS.noPicture, false],
  ] as const) {
    it(`hold up no message where the product is handed one that ${which}: it is named with the command, and marked on the record`, async ({
      setup,
    }) => {
      // The first picture alone is one the product does not take.
      let bad = true;
      const world = codexCloud({
        environments: [ENVIRONMENT],
        exists: () => true,
        refusesPicture: () => (bad ? words : undefined),
      });
      const { driver, calls } = cloud({ scratch: scratch().make }, world);
      // A cool-down no test waits out: nothing here is left to one.
      const made = setup({
        ships: driver,
        config: { driver: "codex-cloud" },
        coolDownMs: 600_000,
        maxCoolDownMs: 600_000,
      });
      made.console.signal({ text: "Look.", attachments: pictures("one", 2) });
      await until("the signal to be taken", () => made.saved.at(-1)?.delivered === 1);
      await turnsOver(made, 1);
      expect(calls().map((call) => flags(call.args))).toEqual([2, 0]);
      // The words the agent reads never say of either that it was shown.
      const read = calls()[1]?.input ?? "";
      expect(read).toContain("Look.");
      expect(read).not.toContain("attached picture, shown to you");
      for (const name of ["one-1.png", "one-2.png"]) {
        expect(read).toContain(
          `attached picture, not shown to you: ${name} · image/png · 3 B · not on your machine, this writes it to work/inbox/1/: console agent signals me --files 1]`,
        );
      }
      // On the record once, with what the agent was not shown, and with the product's own words.
      expect(recorded(made, "Look.")).toEqual(["one-1.png, one-2.png"]);
      expect(made.console.lines("pictures_refused")).toHaveLength(1);
      expect(made.console.record().join("\n")).toContain(words.split("\n")[0] ?? words);
      expect(made.console.ended).toEqual([]);
      expect(made.console.beats.some((beat) => beat.state === "failed")).toBe(false);
      // What came after is not held behind it. A picture the product takes is shown, but where
      // the product could read none as a file.
      bad = false;
      made.console.signal({ text: "And this.", attachments: pictures("two", 1) });
      await until("the next to be taken", () => made.saved.at(-1)?.delivered === 2);
      await turnsOver(made, 2);
      expect(calls()).toHaveLength(3);
      expect(flags(calls()[2]?.args)).toBe(others ? 1 : 0);
      expect(calls()[2]?.input).toContain(
        others ? "attached picture, shown to you: two-1.png" : "not shown to you: two-1.png",
      );
      expect(recorded(made, "And this.")).toEqual([others ? undefined : "two-1.png"]);
    });
  }
});

// What the driver says as its session is ended is heard behind whatever ended it (ADR-0384):
// a runner stopped while a call had opened its thread, and the product had said no turn began.
describe.concurrent("a runner stopped between the thread and the turn, under the codex-cloud driver", () => {
  it("says that nothing tells whether the product took the message, counts it, and keeps its number for the runner after", async ({
    setup,
  }) => {
    const { world, driver, calls } = cloud();
    world.next({ opens: true });
    const made = setup({ ships: driver, config: { driver: "codex-cloud" }, coolDownMs: 20 });
    made.console.signal({ text: "Deploy it." });
    // The thread is named, and the runner keeps it: the call says no more.
    await until("the thread to be kept", () => made.saved.at(-1)?.conversation !== undefined);
    expect(calls()).toHaveLength(1);
    made.runner.stop();
    await made.done;
    expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
    expect(made.console.lines("outcome_unknown")).toEqual([{ numbers: "#1" }]);
    expect(made.console.lines("never_taken")).toEqual([]);
    expect(made.saved.at(-1)?.delivered).toBe(1);
    expect(made.saved.at(-1)?.unsure).toEqual([[1, 1]]);
  });
});
