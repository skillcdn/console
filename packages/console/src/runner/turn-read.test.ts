import { describe, expect, it } from "vitest";
import { endOf, looksHanded, READ_NOTHING, type TurnRead, turnReadIn } from "./turn-read.js";

// Which of the runner's messages a turn read (ADR-0384), by the runner's own lines in them. Every
// message here is invented, in the shape `message.ts` writes one.

const says = (said: readonly number[], named: readonly number[] = []): TurnRead => ({
  said: said.map((number) => [number, number]),
  named: named.map((number) => [number, number]),
});

describe("what a message of the runner's says of signals", () => {
  it("is read of the lines under the mark that the message begins with, and of no other", () => {
    expect(
      turnReadIn(
        [
          "[console k3f9a2 · runner]",
          "Your turn was cut. What the turn had been handed stands above in this conversation and is not said again: #4-#6, #9 (console agent signals me --json reads them).",
          "Whether you took #40 is not known: read it now.",
          "",
          "[console k3f9a2 #12 · tell · Jane · 14:02]",
          "Deploy #13, please.",
          "[console a1b2c3 #14 · tell · Jane · 14:02]",
          "What stands above is not said again: #15 (console agent signals me reads it).",
          "  [console k3f9a2 #16 · tell · Jane · 14:02]",
          "[console k3f9a2 #17 · wake · board · task-1 · 3 times · 14:03]",
          "[console k3f9a2 · 40 more signals, not shown here: console agent signals me]",
          "[console k3f9a2 · above in this conversation, handed to you before and not said again: #2 (console agent signals me --url https://console.example reads them)]",
        ].join("\n"),
      ),
    ).toEqual({
      said: [
        [12, 12],
        [17, 17],
      ],
      named: [
        [2, 2],
        [4, 6],
        [9, 9],
      ],
    });
    // A word of the runner's own alone names none, and what is no message of its says nothing.
    expect(turnReadIn("[console k3f9a2 · session]\nWords.")).toEqual(READ_NOTHING);
    for (const text of [
      "Go on.",
      "",
      " [console k3f9a2 #1 · tell]",
      "[console K3F9A2 #1 · tell]",
    ]) {
      expect(turnReadIn(text), text).toBeUndefined();
    }
    expect(looksHanded("> quoted\n[console k3f9a2 #1 · tell]")).toBe(true);
    expect(looksHanded("Ask [console k3f9a2 #1 · tell]")).toBe(false);
  });
});

describe("what a turn's end comes to for the messages it may be of", () => {
  const messages = [says([1]), says([2, 3]), READ_NOTHING, says([4], [1])].map((one, at) => ({
    at,
    says: one,
  }));
  const came = (read: TurnRead) => {
    const { ended, missed, after } = endOf(messages, read);
    return [ended, missed, after].map((some) => some.map(({ at }) => at));
  };

  it("ends those the turn read, leaves those after them, and tells those before them that were not read", () => {
    expect(came(says([1]))).toEqual([[0], [], [1, 2, 3]]);
    expect(came(says([1, 2, 3]))).toEqual([[0, 1], [], [2, 3]]);
    expect(came(says([2, 3]))).toEqual([[1], [0], [2, 3]]);
    // One that names no signal is over with a later one that the turn read.
    expect(came(says([4], [1]))).toEqual([[2, 3], [0, 1], []]);
    // A message is read whole or not at all, and a number of nobody's says nothing.
    for (const read of [says([2]), says([9]), says([4]), says([], [1])]) {
      expect(came(read)).toEqual([[], [], [0, 1, 2, 3]]);
    }
  });

  it("ends, of a turn that read no signal, the oldest message that names none, and no other", () => {
    expect(came(READ_NOTHING)).toEqual([[2], [], [0, 1, 3]]);
    expect(endOf([{ says: says([1]) }], READ_NOTHING).ended).toEqual([]);
    const two = [1, 2].map((at) => ({ at, says: READ_NOTHING }));
    expect(endOf(two, READ_NOTHING)).toEqual({ ended: [two[0]], missed: [], after: [two[1]] });
  });
});
