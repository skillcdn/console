import { describe, expect } from "vitest";
import { runnerStateOf } from "../cli/runner-files.js";
import type { RunnerState } from "./runner.js";
import {
  type FakeConsole,
  type FakeSession,
  it,
  type Made,
  type Over,
  ownClock,
  STARTED,
  sessionOf,
  until,
  usageLimit,
} from "./testing/runner.js";
import type { DriverEvent } from "./types.js";

// What a product says late (ADR-0131, ADR-0384): as its session is ended, of the message a call
// was under way with; of a turn that is over, once the next message was handed over; and between
// its refusal and the end of its process. A session ends in one order, whoever ends it: the
// product is stopped, its last words are heard, and what it was handed is settled by them.

ownClock();

/** The drivers as the runner tells them apart: by where the product works, and by whether it holds what it took. */
const PRODUCTS = {
  "claude and codex": {},
  acp: { holdsTaken: false, steer: false },
  "the cloud drivers": { desk: "away", steer: false },
} as const satisfies Readonly<Record<string, NonNullable<Over["driver"]>>>;
type Product = keyof typeof PRODUCTS;

type Setup = (over: Over) => Made;
/** What the state file holds, as a runner started after reads it. */
const stateOf = (made: Made): RunnerState | undefined =>
  runnerStateOf(JSON.stringify(made.saved.at(-1)));
/** What the record of the session begun `index`th holds of a signal, and the lines that name it. */
const recordOf = (made: Made, signal: number) =>
  [...made.console.kept.values()]
    .flat()
    .filter(({ data }) => data?.signal === signal || data?.numbers === `#${signal}`)
    .map(({ data = {} }) => data.line ?? (data.unread === true ? "unread" : "read"));

/** A runner whose session took a message and was done with it, with a second one handed over that the product says nothing of, until it is ended. */
async function handedOver(setup: Setup, product: Product, last: readonly DriverEvent[]) {
  const made = setup({
    driver: {
      ...PRODUCTS[product],
      onStart: (session: FakeSession) => {
        session.emit(...STARTED);
        session.session.stop = async () => {
          session.state.stopped = true;
          session.emit(...(session === made.product.sessions[0] ? last : []), {
            type: "ended",
            how: "exited",
          });
        };
      },
    },
  });
  const session = await made.begun("SAID-ONE");
  session.emit({ type: "taken" }, { type: "turn_completed", messages: 1 });
  await until("the first turn to be over", () =>
    made.console.record().includes("status: The turn completed."),
  );
  made.console.signal({ text: "SAID-TWO" });
  await until("the second message", () => session.sent.length === 2);
  return { made, session };
}

describe.concurrent("what a product says as its session is ended, of a message its call was under way with", () => {
  for (const product of Object.keys(PRODUCTS) as Product[]) {
    for (const act of ["stop", "restart", "reset"] as const) {
      it(`is heard before that message is settled, at a supervisor's ${act}: ${product}`, async ({
        setup,
      }) => {
        for (const [last, record] of [
          [[{ type: "taken" }], ["read"]],
          [[{ type: "outcome_unknown", what: "" }], ["read", "outcome_unknown"]],
          // The record holds it since it was handed over, and a line says that it was not taken.
          [[], ["read", "never_taken"]],
        ] as const satisfies readonly (readonly [readonly DriverEvent[], readonly string[]])[]) {
          const { made } = await handedOver(setup, product, last);
          made.console.signal({ kind: act, text: "" });
          await until("the session to end", () => made.console.ended.length === 1);
          if (act === "stop") {
            made.console.signal({ kind: "restart", text: "" });
          }
          made.console.signal({ text: "SAID-THREE" });
          const after = await sessionOf(made.product, 2);
          await until("the third message", () => after.sent.length === 1);
          await made.console.quiet();
          const what = last[0]?.type ?? "nothing";
          // Handed over again by nobody, and on the record as what became of it.
          expect(after.sent[0]?.text, what).toContain("SAID-THREE");
          expect(after.sent[0]?.text, what).not.toContain("SAID-TWO");
          expect(after.sent[0]?.text.includes("Whether you took #2 is not known"), what).toBe(
            what === "outcome_unknown",
          );
          expect(recordOf(made, 2).toSorted(), what).toEqual([...record].toSorted());
        }
      });
    }

    it(`is heard before that message is left to the runner started after, as the runner ends: ${product}`, async ({
      setup,
    }) => {
      for (const [last, delivered, record] of [
        [[{ type: "taken" }], 2, ["read"]],
        [[{ type: "outcome_unknown", what: "" }], 2, ["read", "outcome_unknown"]],
        [[], 1, ["read", "sent_again"]],
      ] as const satisfies readonly (readonly [
        readonly DriverEvent[],
        number,
        readonly string[],
      ])[]) {
        const { made } = await handedOver(setup, product, last);
        made.runner.stop();
        await made.done;
        const what = last[0]?.type ?? "nothing";
        expect(stateOf(made)?.delivered, what).toBe(delivered);
        expect(recordOf(made, 2).toSorted(), what).toEqual([...record].toSorted());
        expect(stateOf(made)?.unsure, what).toEqual(
          what === "outcome_unknown" ? [[2, 2]] : undefined,
        );
      }
    });
  }
});

describe.concurrent("a message the product refuses as its session is ended, under a desk away", () => {
  for (const [why, reason] of [
    ["the usage limit", "usage_limit"],
    ["its sign-in", "sign_in"],
  ] as const) {
    it(`is handed over after, and is not read by the end of a turn before it: ${why}`, async ({
      setup,
    }) => {
      const { made } = await handedOver(setup, "the cloud drivers", [
        { type: "cannot_go_on", state: "failed", reason, messages: 2 },
        // An end for all whose calls have their answer, the one refused among them.
        { type: "turn_completed", messages: 2 },
      ]);
      made.console.signal({ kind: "stop", text: "" });
      await until("the session to end", () => made.console.ended.length === 1);
      made.console.signal({ kind: "restart", text: "" });
      const after = await sessionOf(made.product, 2);
      await until("the message again", () => after.sent.length === 1);
      expect(after.sent[0]?.text).toContain("SAID-TWO");
      expect(after.sent[0]?.text).not.toContain("SAID-ONE");
    });
  }
});

describe.concurrent("a turn whose end is read once the next message was handed over", () => {
  for (const product of Object.keys(PRODUCTS) as Product[]) {
    it(`is no part of what the agent is at, nor of what a runner started after it is cut says: ${product}`, async ({
      setup,
    }) => {
      const made = setup({ driver: PRODUCTS[product] });
      const session = await made.begun("SAID-ONE");
      session.emit(...STARTED, { type: "taken" });
      await until("the first to be counted", () => stateOf(made)?.delivered === 1);
      made.console.signal({ text: "SAID-TWO" });
      await until("the second message", () => session.sent.length === 2);
      expect(stateOf(made)?.atWork?.signals).toEqual([[1, 2]]);
      session.emit({ type: "turn_completed", messages: 1 });
      await until("the end to be read", () =>
        made.console.record().includes("status: The turn completed."),
      );
      expect(stateOf(made)?.atWork?.signals).toEqual([[2, 2]]);
      session.emit({ type: "taken" });
      await until("the second to be counted", () => stateOf(made)?.delivered === 2);
      const state = stateOf(made);
      const after = setup({
        driver: PRODUCTS[product],
        state,
        before: (at: FakeConsole) => {
          at.says.delivered = 2;
          at.signal({ text: "SAID-ONE" });
          at.signal({ text: "SAID-TWO" });
        },
      });
      const next = await sessionOf(after.product);
      await until("the word of the cut", () => next.sent.length === 1);
      expect(next.sent[0]?.text).toContain("#2");
      expect(next.sent[0]?.text).not.toContain("#1");
      expect(next.sent[0]?.text).not.toContain("SAID-ONE");
    });
  }
});

describe.concurrent("a message taken behind a turn that failed", () => {
  it("has the agent at work, so that a runner started after one that was gone names it", async ({
    setup,
  }) => {
    const made = setup({});
    const session = await made.begun("SAID-ONE");
    session.emit(...STARTED, { type: "taken" });
    await until("the first to be counted", () => stateOf(made)?.delivered === 1);
    made.console.signal({ text: "SAID-TWO" });
    await until("the second message", () => session.sent.length === 2);
    session.emit({ type: "cannot_go_on", state: "failed", reason: "model_refused" });
    await until("the failure", () => made.console.beats.some(({ state }) => state === "failed"));
    await until("nothing to be at work", () => stateOf(made)?.atWork === undefined);
    session.emit({ type: "taken" });
    await until("the second to be counted", () => stateOf(made)?.delivered === 2);
    await until("the agent to be at work", () => stateOf(made)?.atWork !== undefined);
    expect(stateOf(made)?.atWork?.signals).toEqual([[2, 2]]);
  });
});

describe.concurrent("a word that comes between a product's refusal and the end of its process", () => {
  for (const product of Object.keys(PRODUCTS) as Product[]) {
    it(`leaves the moment standing at which the runner tries again: ${product}`, async ({
      setup,
    }) => {
      const made = setup({
        coolDownMs: 1500,
        driver: {
          ...PRODUCTS[product],
          onStart: (session) => {
            if (session === made.product.sessions[0]) {
              // Its input is closed as it refuses, and its process takes a while to end.
              const { send } = session.session;
              session.session.send = async (message) => {
                if (session.sent.length > 0) {
                  throw new Error("the process takes no more input");
                }
                await send(message);
                session.emit({ type: "cannot_go_on", state: "failed", reason: "sign_in" });
              };
            } else {
              session.emit(...STARTED);
            }
          },
        },
      });
      const session = await made.begun("SAID-ONE");
      await until("the refusal", () => made.console.beats.some(({ state }) => state === "failed"));
      made.console.signal({ text: "SAID-TWO" });
      await made.console.quiet();
      session.emit({ type: "ended", how: "crashed" });
      const next = await sessionOf(made.product, 2);
      await until("both", () => next.sent.length === 1);
      expect(next.sent[0]?.text).toContain("SAID-ONE");
      expect(next.sent[0]?.text).toContain("SAID-TWO");
    });
  }
});

describe.concurrent("a product that ends in the runner's try after a usage limit, having taken what it was handed", () => {
  for (const product of Object.keys(PRODUCTS) as Product[]) {
    it(`has that said again with the word that it is back: ${product}`, async ({ setup }) => {
      const made = setup({
        coolDownMs: 100,
        driver: { ...PRODUCTS[product], onStart: (session) => session.emit(...STARTED) },
      });
      const session = await made.begun("SAID-ONE");
      session.emit(usageLimit(Date.now() + 200));
      await until("the try", () => session.sent.length === 2);
      expect(session.sent[1]?.text).toContain("SAID-ONE");
      session.emit({ type: "taken" });
      await until("it to be counted", () => stateOf(made)?.delivered === 1);
      session.emit({ type: "ended", how: "crashed" });
      const next = await sessionOf(made.product, 2);
      await until("the second try", () => next.sent.length === 1);
      const text = next.sent[0]?.text ?? "";
      expect(text).toContain("usage limit");
      // Where the product works elsewhere the conversation holds it: named, and not said again.
      expect(text).toContain(product === "the cloud drivers" ? "#1" : "SAID-ONE");
      expect(text.includes("SAID-ONE")).toBe(product !== "the cloud drivers");
    });
  }
});
