import { describe, expect } from "vitest";
import { createAcpDriver } from "./acp.js";
import { createClaudeCloudDriver } from "./claude-cloud.js";
import { createCodexCloudDriver } from "./codex-cloud.js";
import { fakeChild } from "./testing/child.js";
import { claudeCloud } from "./testing/claude-cloud.js";
import { codexCloud } from "./testing/codex-cloud.js";
import { it, ownClock, until } from "./testing/runner.js";
import type { Driver } from "./types.js";

// What a turn's end counts as read (ADR-0384): what the product was handed before the turn
// ended, by the driver's word, and not what it was handed by the time the runner reads that
// word. The runner reads what a driver says an event at a time, behind whatever it is at: a
// message handed over in between is the next turn's, and one the product then refuses is lost
// where the turn before counted it. Over the drivers as they ship, with their stand-ins.

ownClock();

/** How long a turn nothing reports the end of is waited for here: longer than any test runs. */
const LONG = [600_000, 600_000] as const;

/**
 * The driver, with every turn's end kept from the runner until the test lets it go, as a runner
 * that is busy reads it late. What was handed over is counted as it is handed over.
 */
function readLate(ships: Driver) {
  let letGo: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  const seen = { sent: 0, ends: 0 };
  const driver: Driver = {
    ...ships,
    start(options) {
      const session = ships.start(options);
      return {
        ...session,
        send: async (message) => {
          seen.sent += 1;
          await session.send(message);
        },
        events: (async function* () {
          for await (const event of session.events) {
            if (event.type === "turn_completed") {
              seen.ends += 1;
              await gate;
            }
            yield event;
          }
        })(),
      };
    },
  };
  return { driver, seen, letGo };
}

/** A report of a turn that did much: the runner reads its lines one by one before the turn's end. */
const longReport = (session: string): string =>
  JSON.stringify({
    session,
    key: "0199c4d8-0000-7000-8000-0000000000f4",
    over: true,
    events: Array.from({ length: 150 }, (_, step) => ({ kind: "assistant", text: `step ${step}` })),
  });

function claudeAway() {
  const world = claudeCloud();
  const kept = world.session();
  const cloud = { session: kept.id };
  const ships = createClaudeCloudDriver({
    spawn: world.spawn,
    cwd: "/home/mira/desk",
    cloud,
    timing: { reportMs: LONG },
  });
  return { world, kept, ships, config: { driver: "claude-cloud", cloud } };
}

describe.concurrent("what a turn's end counts as read", () => {
  it.for([
    [
      "a supervisor's interrupt",
      { kind: "interrupt", text: "STOP: do not deploy, roll back." },
      true,
    ],
    ["an ordinary tell", { text: "STOP: do not deploy, roll back." }, false],
  ] as const)(
    "is not %s that arrived with the report of the turn, where its call is refused: it is handed over again",
    async ([, signal, steers], { setup }) => {
      const { world, kept, ships, config } = claudeAway();
      const made = setup({ ships, config, coolDownMs: 20 });
      made.console.signal({ text: "Deploy it." });
      await until("the first to be counted", () => made.saved.at(-1)?.delivered === 1);
      world.state.signedIn = false;
      // Both at once, as one chunk of the stream brings them.
      made.console.report(longReport(kept.id));
      made.console.signal(signal);
      await until("the refusal", () => made.console.lines("not_signed_in").length >= 1);
      expect(made.saved.at(-1)?.delivered).toBe(1);
      expect(made.console.record()).toContain("status: The turn completed.");
      if (steers) {
        // What the runner hands over into a turn is on the record once the product took it.
        expect(made.console.record().join("\n")).not.toContain("STOP: do not deploy");
      }
      world.state.signedIn = true;
      await until("the second to be counted", () => made.saved.at(-1)?.delivered === 2);
      expect(kept.messages).toHaveLength(2);
      expect(kept.messages[1]).toContain("STOP: do not deploy, roll back.");
    },
  );

  it("is not one whose call ended with nothing that tells: it is named to the agent", async ({
    setup,
  }) => {
    const { world, kept, ships, config } = claudeAway();
    const made = setup({ ships, config, coolDownMs: 20 });
    made.console.signal({ text: "Deploy it." });
    await until("the first to be counted", () => made.saved.at(-1)?.delivered === 1);
    world.next({ lost: "Error: the connection was closed before an answer" });
    made.console.report(longReport(kept.id));
    made.console.signal({ text: "STOP: roll back." });
    await until("the line", () => made.console.lines("outcome_unknown").length === 1);
    expect(made.console.lines("outcome_unknown")).toEqual([{ numbers: "#2" }]);
    made.console.signal({ text: "And the docs." });
    await until("the third to be counted", () => made.saved.at(-1)?.delivered === 3);
    expect(kept.messages.at(-1)).toContain("Whether you took #2 is not known");
  });

  it("is not one handed to codex-cloud after the turn it began was over, where its call is refused", async ({
    setup,
  }) => {
    const world = codexCloud({ environments: ["env-desk-1"], exists: () => true });
    const cloud = { environment: "env-desk-1" };
    const { driver, seen, letGo } = readLate(
      createCodexCloudDriver({ spawn: world.spawn, cwd: "/home/mira/desk", cloud }),
    );
    const made = setup({
      ships: driver,
      config: { driver: "codex-cloud", cloud },
      coolDownMs: 20,
    });
    made.console.signal({ text: "Deploy it." });
    await until("the turn to be over", () => seen.ends === 1);
    world.state.signedIn = false;
    made.console.signal({ text: "STOP: roll back." });
    await until("the second to be handed over", () => seen.sent === 2);
    letGo();
    await until("the refusal", () => made.console.lines("not_signed_in").length >= 1);
    expect(made.saved.at(-1)?.delivered).toBe(1);
    world.state.signedIn = true;
    await until("the second to be counted", () => made.saved.at(-1)?.delivered === 2);
    const taken = [...world.threads.values()].flatMap((thread) => thread.turns);
    expect(taken.filter((turn) => turn.text.includes("STOP: roll back."))).toHaveLength(1);
    expect(taken.filter((turn) => turn.text.includes("Deploy it."))).toHaveLength(1);
  });

  it("is on the record once, in the turn that read it, under an agent that takes a message a turn", async ({
    setup,
  }) => {
    const answers: Readonly<Record<string, unknown>> = {
      initialize: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] },
      "session/new": { sessionId: "sess-1" },
      "session/prompt": { stopReason: "end_turn" },
    };
    const { driver, seen, letGo } = readLate(
      createAcpDriver({
        spawn: () => {
          const agent = fakeChild({
            written: (text) => {
              const line = JSON.parse(text) as { id?: number; method?: string };
              if (line.id !== undefined) {
                agent.says({
                  jsonrpc: "2.0",
                  id: line.id,
                  result: answers[line.method ?? ""] ?? {},
                });
              }
            },
            closed: () => agent.exits(0),
          });
          return agent.child;
        },
        cwd: "/home/mira/desk",
        command: "lathe",
      }),
    );
    const made = setup({ ships: driver });
    made.console.signal({ text: "Build it." });
    await until("the turn to be over", () => seen.ends === 1);
    made.console.signal({ text: "And test it." });
    await until("the second to be handed over", () => seen.sent === 2);
    letGo();
    await made.console.turnOver(2);
    expect(made.saved.at(-1)?.delivered).toBe(2);
    // The second stands after the end of the turn it had no part in.
    expect(made.console.record().filter((line) => !line.startsWith("status: The product"))).toEqual(
      [
        "person: Build it.",
        "status: The turn completed.",
        "person: And test it.",
        "status: The turn completed.",
      ],
    );
  });
});
