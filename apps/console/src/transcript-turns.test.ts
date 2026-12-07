import type { TranscriptKind } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import { readTurns, type TurnEvent, type TurnSession } from "./transcript-turns.js";

// The turns of an agent account, read off its transcript without its content (ADR-0233): kinds,
// facts, moments and sizes in, turns and the conversation out.

const T0 = Date.parse("2031-03-02T09:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000);

/** An event of the session's own, a minute after the one before, `size` bytes long unless said. */
function events(...said: (readonly [TranscriptKind, Partial<TurnEvent>?])[]): TurnEvent[] {
  return said.map(([kind, more], index) => ({
    n: index + 1,
    kind,
    at: at(index),
    receivedAt: at(index),
    size: 100,
    parent: undefined,
    call: undefined,
    unread: false,
    completed: false,
    read: undefined,
    context: undefined,
    compacted: false,
    signal:
      kind === "wake" || kind === "person"
        ? { number: index + 1, source: "board", kind: "tell", key: `ACME-${index + 1}` }
        : undefined,
    runner: undefined,
    ...more,
  }));
}
const session = (id: string, more: Partial<TurnSession> = {}): TurnSession => ({
  id,
  startedAt: at(0),
  ended: false,
  resumed: false,
  ...more,
});
const done = (read?: number, context?: number): readonly [TranscriptKind, Partial<TurnEvent>] => [
  "status",
  { completed: true, read, context },
];

describe("an account's turns", () => {
  it("reads a turn from what it was handed to the status that says it completed, with what it read", () => {
    const { turns, conversation } = readTurns([
      {
        session: session("s1"),
        events: events(
          ["status"],
          ["wake"],
          ["thinking", { size: 5_000 }],
          ["tool_call", { call: "c1" }],
          ["tool_result"],
          ["tool_call", { call: "c2" }],
          ["tool_call", { parent: "c2", call: "c3" }],
          ["tool_result", { parent: "c2", size: 7_000 }],
          ["tool_result"],
          ["assistant"],
          done(86_098, 43_093),
          ["wake", { unread: true, size: 900 }],
        ),
      },
    ]);
    expect(turns).toEqual([
      {
        session: "s1",
        n: 2,
        begun: at(1),
        last: at(10),
        received: at(1),
        how: "completed",
        woke: [{ number: 2, source: "board", kind: "tell", key: "ACME-2" }],
        tools: 2,
        subagentTools: 1,
        size: 0,
        read: 86_098,
        context: 43_093,
      },
    ]);
    // A thought, a sub-agent's events, a status and what the product never took are not what it reads again.
    expect(conversation).toEqual({
      since: at(0),
      from: "begun",
      size: 600,
      sessions: 1,
      last: { at: at(10), received: at(10), read: 86_098, context: 43_093 },
    });
  });

  it("begins a turn the product began by itself, takes what it was handed meanwhile into it, and counts a sub-agent's calls to the turn that started it", () => {
    const { turns } = readTurns([
      {
        session: session("s1"),
        events: events(
          ["person"],
          ["tool_call", { call: "bg" }],
          ["tool_result"],
          done(),
          ["tool_call", { parent: "bg" }],
          ["tool_call", { parent: "bg" }],
          ["assistant"],
          ["wake"],
          ["assistant"],
          done(12),
        ),
      },
    ]);
    expect(
      turns.map((turn) => ({
        n: turn.n,
        size: turn.size,
        woke: turn.woke.map((signal) => signal.number),
        tools: turn.tools,
        sub: turn.subagentTools,
        how: turn.how,
        read: turn.read,
      })),
    ).toEqual([
      { n: 1, size: 0, woke: [1], tools: 1, sub: 2, how: "completed", read: undefined },
      { n: 7, size: 300, woke: [8], tools: 0, sub: 0, how: "completed", read: 12 },
    ]);
  });

  it("begins a turn its runner began with a word of its own, names that word among what woke it, and ends a failed turn there (ADR-0237)", () => {
    const { turns } = readTurns([
      {
        session: session("s1"),
        events: events(
          ["status", { runner: "product" }],
          ["assistant"],
          ["tool_call", { call: "c1" }],
          ["tool_result"],
          done(9_000),
          ["status", { runner: "back" }],
          ["wake"],
          ["assistant"],
          ["error"],
          ["status", { runner: "newer" }],
          ["assistant"],
          done(),
        ),
      },
    ]);
    expect(turns.map((turn) => ({ n: turn.n, how: turn.how, woke: turn.woke }))).toEqual([
      {
        n: 1,
        how: "completed",
        woke: [{ number: undefined, source: "runner", kind: "product", key: undefined }],
      },
      {
        n: 6,
        how: "failed",
        woke: [
          { number: undefined, source: "runner", kind: "back", key: undefined },
          { number: 7, source: "board", kind: "tell", key: "ACME-7" },
        ],
      },
      {
        n: 10,
        how: "completed",
        woke: [{ number: undefined, source: "runner", kind: "newer", key: undefined }],
      },
    ]);
    // A status of the runner's that says nothing of the kind begins nothing.
    const plain = readTurns([
      { session: session("s1"), events: events(["status"], ["wake"], ["assistant"], done()) },
    ]).turns.map((turn) => turn.n);
    expect(plain).toEqual([2]);
  });

  it("ends a turn on the product's error where no completion follows, and says how a turn left open stands", () => {
    const failed = readTurns([
      {
        session: session("s1", { ended: true }),
        events: events(
          ["wake"],
          ["assistant"],
          ["error"],
          done(),
          ["wake"],
          ["error"],
          ["wake"],
          ["assistant"],
        ),
      },
    ]).turns.map((turn) => [turn.n, turn.how]);
    expect(failed).toEqual([
      [1, "completed"],
      [5, "failed"],
      [7, "ended"],
    ]);
    const open = readTurns([
      { session: session("s1"), events: events(["wake"], ["tool_call"]) },
    ]).turns.map((turn) => turn.how);
    expect(open).toEqual(["under_way"]);
    const cut = readTurns([
      { session: session("s1"), events: events(["wake"], ["error"]) },
    ]).turns.map((turn) => turn.how);
    expect(cut).toEqual(["failed"]);
  });

  it("counts the conversation through the sessions that went on with it, and from where it began anew or was compacted", () => {
    const one = { session: session("s1"), events: events(["wake"], ["assistant"], done()) };
    const resumed = {
      session: session("s2", { startedAt: at(60), resumed: true }),
      events: events(["wake", { size: 50 }], done()),
    };
    const carried = readTurns([one, resumed]);
    expect(carried.turns.map((turn) => turn.size)).toEqual([0, 200]);
    expect(carried.conversation).toMatchObject({
      since: at(0),
      from: "begun",
      size: 250,
      sessions: 2,
    });

    const anew = readTurns([one, { ...resumed, session: { ...resumed.session, resumed: false } }]);
    expect(anew.turns.map((turn) => turn.size)).toEqual([0, 0]);
    expect(anew.conversation).toMatchObject({
      since: at(60),
      from: "begun",
      size: 50,
      sessions: 1,
    });

    const compacted = readTurns([
      one,
      {
        session: resumed.session,
        events: events(
          ["wake", { size: 50 }],
          ["status", { compacted: true }],
          ["assistant", { size: 30 }],
          done(),
          ["wake", { size: 20 }],
        ),
      },
    ]);
    // The turn under way when the product compacted began before it, at the size it had then.
    expect(compacted.turns.map((turn) => turn.size)).toEqual([0, 200, 30]);
    expect(compacted.conversation).toMatchObject({
      since: at(1),
      from: "compacted",
      size: 50,
      sessions: 1,
    });

    const kept = readTurns([resumed], true);
    expect(kept.conversation).toMatchObject({ since: at(60), from: "kept", size: 50 });
  });

  it("reads from a turn's boundary inside a session as the whole read does, and past the last turn only what a sub-agent called", () => {
    const all = events(
      ["wake"],
      ["tool_call", { call: "c1" }],
      // A sub-agent at work in the background of the first turn after it completed.
      ["tool_call", { parent: "c1", call: "c2" }],
      done(10),
      ["wake"],
      ["tool_call", { parent: "c1", call: "c3" }],
      ["tool_call", { parent: "c3" }],
      ["tool_call", { call: "c4" }],
      done(20, 9),
      ["wake"],
      ["tool_call", { parent: "c4" }],
      ["tool_call", { parent: "c1" }],
      ["assistant"],
    );
    const whole = readTurns([{ session: session("s1"), events: all }]);
    // From after the first turn's end, with the conversation as it stood there and the calls
    // above it that a call below names.
    const midway = readTurns([{ session: session("s1"), events: all.slice(4) }], false, {
      conversation: { since: at(0), from: "begun", size: 200, sessions: 1 },
      calls: ["c1"],
    });
    expect(midway.turns).toEqual(whole.turns.slice(1));
    expect(midway.conversation).toEqual(whole.conversation);
    // To the second turn's end, the rest read for a sub-agent's calls alone: those in the
    // background of the turns read count to them, and the turn they were made in is none.
    const upTo = readTurns([
      { session: session("s1"), events: all.slice(0, 9), after: all.slice(9) },
    ]);
    expect(upTo.turns).toEqual(whole.turns.slice(0, 2));
    expect(whole.turns.map((turn) => [turn.tools, turn.subagentTools])).toEqual([
      [1, 4],
      [1, 1],
      [0, 0],
    ]);
  });
});
