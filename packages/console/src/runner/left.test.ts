import { describe, expect, it } from "vitest";
import { restRunnerLeftInputSchema, runnerLeftStateInputSchema } from "../agent-hosting.js";
import { leftOf, takenOver, withLeftBehind } from "./left.js";
import type { RunnerState } from "./runner.js";

// What a runner leaves the next one of its account (ADR-0392): numbers, moments and ids of the
// account's, nothing of the place it is left at, and never a word of what the agent was doing.

const WORDS = "curl https://service.example/orders of a customer";
const EVERY: RunnerState = {
  delivered: 41,
  conversation: "0193-thread",
  driver: "codex-cloud",
  named: "0192-named",
  fresh: true,
  begunWith: null,
  began: 1_798_000_000_000,
  chat: 1_798_000_100_000,
  kept: [38, 40],
  told: { unanswered: [[38, 38]], before: [[30, 31]], done: [[43, 44]] },
  unsure: [[36, 37]],
  unsureMore: 2,
  newer: "0.9.1",
  version: "0.9.0",
  limited: { since: 1_798_000_000_000, until: undefined },
  product: { started: "2.1.358", said: 1_798_000_000_000 },
  signIn: { end: "2027-01-01T00:00:00.000Z", said: 7 },
  lasting: ["812:1798000000000"],
  unknown: ["a kind of the product's"],
  atWork: {
    since: 1_798_000_200_000,
    seen: 1_798_000_300_000,
    session: "0194-abc",
    turn: true,
    signals: [41],
    call: WORDS,
    ended: "changed",
  },
  cut: {
    since: 1_798_000_200_000,
    at: 1_798_000_300_000,
    by: "stopped",
    times: 1,
    turn: true,
    signals: [40],
    call: WORDS,
    detail: "exit code 1",
  },
};

describe("what a runner leaves the next one", () => {
  it("is how far the account is, what is not read and the conversation: nothing of the machine, and no word", () => {
    const left = leftOf(EVERY);
    expect(left).toEqual({
      delivered: 41,
      conversation: "0193-thread",
      driver: "codex-cloud",
      named: "0192-named",
      fresh: true,
      begunWith: null,
      began: 1_798_000_000_000,
      chat: 1_798_000_100_000,
      kept: [38, 40],
      told: { unanswered: [[38, 38]], before: [[30, 31]], done: [[43, 44]] },
      unsure: [[36, 37]],
      unsureMore: 2,
      newer: "0.9.1",
      version: "0.9.0",
      atWork: {
        since: 1_798_000_200_000,
        seen: 1_798_000_300_000,
        session: "0194-abc",
        turn: true,
        signals: [41],
        ended: "changed",
      },
      cut: {
        since: 1_798_000_200_000,
        at: 1_798_000_300_000,
        by: "stopped",
        times: 1,
        turn: true,
        signals: [40],
      },
    });
    expect(JSON.stringify(left)).not.toContain("curl");
  });

  it("is nothing where the runner kept nothing, and all the rest where one word of it does not read", () => {
    expect(leftOf(undefined)).toBeNull();
    const { version: _version, ...rest } = leftOf(EVERY) ?? { delivered: 0 };
    expect(leftOf({ ...EVERY, version: "a\nb" })).toEqual(rest);
  });

  it("is no more of each than is read back: the oldest unread, and what was told last", () => {
    const numbers = Array.from({ length: 80 }, (_, index) => 2 * index + 1);
    const ranges = numbers.map((number): [number, number] => [number, number]);
    const left = leftOf({
      delivered: 200,
      conversation: undefined,
      driver: "codex-cloud",
      kept: numbers,
      told: { done: ranges },
      unsure: ranges,
    });
    expect(left?.kept).toEqual(numbers.slice(0, 50));
    expect(left?.told?.done).toEqual(ranges.slice(-50));
    expect(left?.unsure).toEqual(ranges.slice(-50));
  });

  it("is added to by what a runner that was away had put by, up to where the other one began", () => {
    const left = leftOf(EVERY) ?? undefined;
    const at: RunnerState = {
      delivered: 60,
      conversation: "0195",
      driver: "codex-cloud",
      kept: [58],
      told: { before: [[20, 20]], done: [[62, 62]] },
    };
    expect(withLeftBehind(at, left, 40)).toEqual({
      ...at,
      // Never read on the machine: kept, and read here. The last of them came after.
      kept: [38, 40, 58],
      // A turn had begun with these, on a machine that went away, and none answered them.
      told: {
        before: [
          [20, 20],
          [30, 31],
          [38, 38],
          [40, 40],
        ],
        done: [[62, 62]],
      },
      unsure: [[36, 37]],
      unsureMore: 2,
    });
    // What came after the other one began it was handed by that one.
    expect(withLeftBehind(at, left, 29)).toEqual(at);
    expect(withLeftBehind(at, undefined, 40)).toEqual(at);
    expect(withLeftBehind(undefined, left, 40)).toMatchObject({ delivered: 40, kept: [38, 40] });
  });

  it("is taken over with what the machine's own file holds of the machine", () => {
    const left = { delivered: 60, conversation: undefined, driver: "codex-cloud", named: null };
    expect(takenOver(left, EVERY)).toEqual({
      ...left,
      product: EVERY.product,
      signIn: EVERY.signIn,
      lasting: EVERY.lasting,
      unknown: EVERY.unknown,
    });
    expect(takenOver(left, undefined)).toEqual(left);
  });

  it("is refused by the console where it is no such thing, and stripped of what is not named there", () => {
    const machine = { name: "mac-mini", os: "Darwin", user: "mira" };
    const read = (state: unknown, kept: unknown = {}) =>
      restRunnerLeftInputSchema.safeParse({ machine, state, kept });
    expect(read(null).success).toBe(true);
    expect(runnerLeftStateInputSchema.parse(JSON.parse(JSON.stringify(EVERY)))).toEqual(
      leftOf(EVERY),
    );
    for (const state of [
      {},
      { delivered: -1 },
      { delivered: 1, conversation: "a\nb" },
      { delivered: 1, kept: Array.from({ length: 51 }, (_, index) => index + 1) },
      { delivered: 1, driver: "Not a driver" },
    ]) {
      expect(read(state).success, JSON.stringify(state)).toBe(false);
    }
    expect(read(null, { slack: [["carried:C0OPS:1", "said"]] }).success).toBe(true);
    for (const kept of [
      { Slack: [] },
      { slack: [["one"]] },
      { slack: [["n".repeat(201), "said"]] },
      { slack: Array.from({ length: 2001 }, (_, index) => [`n${index}`, ""]) },
    ]) {
      expect(read(null, kept).success).toBe(false);
    }
  });
});
