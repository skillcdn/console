import { describe, expect } from "vitest";
import { createCodexCloudDriver } from "./codex-cloud.js";
import type { DriverHost } from "./registry.js";
import { CLOUD_REFUSALS, type CloudTurn, codexCloud } from "./testing/codex-cloud.js";
import { type FakeConsole, it, TOKEN, until } from "./testing/runner.js";
import type { Driver, DriverMessage } from "./types.js";

// The runner over the `codex-cloud` driver as it ships, with a stand-in for the product's
// command (`testing/codex-cloud.ts`): what becomes of a signal where a message is a call, and a
// turn runs where neither the runner nor its driver reaches.

const ENVIRONMENT = "env-desk-1";
const FILE = "0199c4d8-0000-7000-8000-0000000000a1";

function cloud(over: Partial<DriverHost> = {}) {
  const world = codexCloud({ environments: [ENVIRONMENT], exists: () => true });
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
/** Waits until a turn is over on the record of the session begun `index`th. */
const turnOver = (made: { readonly console: FakeConsole }, index: number): Promise<void> =>
  until(`a turn of session ${index} to be over`, () =>
    made.console.record(index).includes("status: The turn completed."),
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
    expect(made.saved.at(-1)?.unsure).toEqual([1]);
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
      await turnOver(made, 2);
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
    await turnOver(made, 2);
    expect(times(turns(), "DEPLOY-A")).toBe(1);
    expect(times(turns(), "ASK-B")).toBe(1);
  });

  it("is sent no second time where its turn answered and then failed for the sign-in", async ({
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
    // What comes next is handed over after the cool-down, without the message that turn began with.
    made.console.signal({ text: "ASK-B" });
    await until("a second call", () => calls().length >= 2);
    expect(calls()[1]?.input).toContain("ASK-B");
    expect(calls()[1]?.input).not.toContain("DEPLOY-A");
  });
});
