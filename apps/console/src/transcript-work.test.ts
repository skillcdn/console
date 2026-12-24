import { describe, expect, it } from "vitest";
import {
  NO_WORK,
  restWorkOf,
  type SessionWork,
  SUBAGENTS_KEPT,
  signalsIn,
  type WorkEvent,
  workAfter,
  workEnded,
  workShownAnew,
} from "./transcript-work.js";

// What an agent account is at, folded from its session's events as they arrive (ADR-0332).

const T0 = Date.parse("2031-03-02T09:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000);
const iso = (minutes: number) => at(minutes).toISOString();

type Data = WorkEvent["data"];
const event = (kind: WorkEvent["kind"], data: Data = {}): WorkEvent => ({ kind, data });
const board = (signal: number) => event("wake", { signal, source: "board", kind: "wake" });
const done = event("status", { turn: "completed" });
const starts = (id: string, data: Data = {}) =>
  event("tool_call", { tool: "Agent", id, starts: "Explore", ...data });
const goesOn = (id: string) => event("tool_result", { id, error: false, background: true });
const answered = (id: string) => event("tool_result", { id, error: false });
const over = (parent: string) => event("status", { parent, over: "completed" });

/** The events of a session, a minute apart, and what it is at after the last. */
const after = (events: readonly WorkEvent[], waited?: ReadonlySet<number>): SessionWork =>
  events.reduce<SessionWork>(
    (work, one, index) => workAfter(work, [one], at(index), waited),
    NO_WORK,
  );

describe("a turn under way", () => {
  it("is from what the agent was handed to the word that it completed", () => {
    expect(after([event("status"), board(1), event("thinking")])).toEqual({
      turn: { at: iso(1), by: "board" },
      agents: [],
    });
    expect(after([board(1), event("assistant"), done])).toEqual({
      agents: [],
      turnEnded: iso(2),
      ended: iso(2),
    });
  });

  it("is one the product began by itself, and one its runner began", () => {
    expect(after([event("assistant")]).turn).toEqual({ at: iso(0), by: "itself" });
    expect(after([event("status", { woken: "newer" })]).turn).toEqual({ at: iso(0), by: "runner" });
    expect(after([event("status", { limit: "back" })]).turn?.by).toBe("runner");
    // A word of the runner's that begins nothing, a source this console does not know.
    expect(after([event("status", { woken: "a word of a later runner" })]).turn).toBeUndefined();
    expect(after([event("wake", { source: "pager" })]).turn?.by).toBe("other");
    expect(after([event("wake", { source: 7 })]).turn?.by).toBe("other");
  });

  it("is begun by the first of what it was handed that did not wait", () => {
    const person = event("person", { signal: 2, source: "person" });
    expect(after([board(1), person]).turn?.by).toBe("board");
    expect(after([board(1), person], new Set([1])).turn).toEqual({ at: iso(0), by: "person" });
    // Where all waited, the first of them.
    expect(after([board(1), person], new Set([1, 2])).turn).toEqual({
      at: iso(0),
      by: "board",
      waited: true,
    });
  });

  it("is none of a signal the session ended on before the product took it", () => {
    expect(after([event("wake", { source: "board", unread: true })])).toEqual(NO_WORK);
    expect(
      signalsIn([board(4), event("wake", { signal: 5, unread: true }), event("status")]),
    ).toEqual([4]);
  });

  it("goes on past an error, and one that says no completion ends where the next is handed something", () => {
    const failed = [board(1), event("error"), event("assistant")];
    expect(after(failed).turn).toEqual({ at: iso(0), by: "board", failed: true });
    expect(after([...failed, event("person", { source: "person" })])).toEqual({
      turn: { at: iso(3), by: "person" },
      agents: [],
      turnEnded: iso(3),
    });
  });
});

describe("the sub-agents at work", () => {
  it("are those of a turn until each is answered, and none after the turn", () => {
    const two = [board(1), starts("a"), starts("b")];
    expect(after(two).agents).toEqual([
      { id: "a", at: iso(1) },
      { id: "b", at: iso(2) },
    ]);
    expect(after([...two, answered("a")]).agents.map((one) => one.id)).toEqual(["b"]);
    expect(after([...two, done])).toEqual({ agents: [], turnEnded: iso(3), ended: iso(3) });
  });

  it("go on past the turn in the background, until each says that it ended", () => {
    const left = [board(1), starts("a"), goesOn("a"), starts("b"), goesOn("b"), done];
    expect(after(left)).toEqual({
      agents: [
        { id: "a", at: iso(1), on: true },
        { id: "b", at: iso(3), on: true },
      ],
      turnEnded: iso(5),
    });
    expect(after([...left, over("a")]).ended).toBeUndefined();
    expect(after([...left, over("a"), over("b")])).toEqual({
      agents: [],
      turnEnded: iso(5),
      ended: iso(7),
    });
  });

  it("are at work again where one is started again, and not for the answer of a call it was stopped in", () => {
    const ended = [board(1), starts("a"), goesOn("a"), done, over("a")];
    expect(after([...ended, event("tool_result", { id: "a1", parent: "a" })]).agents).toEqual([]);
    const again = after([...ended, event("status", { parent: "a" })]);
    expect(again.agents).toEqual([{ id: "a", at: iso(5), on: true }]);
    expect(again.ended).toBeUndefined();
    expect(after([...ended, event("tool_call", { id: "a1", parent: "a" })]).agents).toHaveLength(1);
  });

  it("may start sub-agents of their own, and be of a runner whose calls do not say that they start one", () => {
    const nested = [board(1), starts("a"), starts("b", { parent: "a" })];
    expect(after(nested).agents.map((one) => one.id)).toEqual(["a", "b"]);
    const before = [
      board(1),
      event("tool_call", { tool: "Task", id: "a" }),
      event("thinking", { parent: "a" }),
    ];
    expect(after(before).agents).toEqual([{ id: "a", at: iso(2) }]);
    expect(after([...before, answered("a")]).agents).toEqual([]);
  });

  it("are held to a bound, however many a runner names and however long their ids", () => {
    const many = Array.from({ length: SUBAGENTS_KEPT + 20 }, (_, n) =>
      starts(`${n}-${"x".repeat(5_000)}`),
    );
    const work = workAfter(null, many, at(0));
    expect(work.agents).toHaveLength(SUBAGENTS_KEPT);
    expect(JSON.stringify(work).length).toBeLessThan(30_000);
    // An id that is no word names no sub-agent.
    expect(
      workAfter(null, [starts("", {}), event("tool_call", { id: 4, starts: "x" })], at(0)).agents,
    ).toEqual([]);
  });
});

describe("what an account is answered to be at", () => {
  const running = { state: "running", reason: "completed", sessionId: "s1" };
  const session = (work: SessionWork | undefined, more: { endedAt?: Date; id?: string } = {}) => ({
    id: more.id ?? "s1",
    endedAt: more.endedAt,
    lastEventAt: at(9),
    work,
  });
  const atWork = after([board(1), starts("a"), starts("b")]);

  it("is the turn under way and how many sub-agents, since the oldest of them began", () => {
    expect(restWorkOf(running, session(atWork))).toEqual({
      turn: { since: iso(0), by: "board" },
      subagents: { count: 2, since: iso(1) },
      lastAt: iso(9),
      turnEndedAt: null,
      endedAt: null,
    });
    expect(restWorkOf(running, session(after([board(1), done])))).toEqual({
      turn: null,
      subagents: null,
      lastAt: iso(9),
      turnEndedAt: iso(1),
      endedAt: iso(1),
    });
  });

  it("is nothing of a runner that does not run it, and nothing under way of one whose work was cut", () => {
    for (const state of ["stopped", "refused", "failed", "unheard", undefined]) {
      expect(restWorkOf({ ...running, state }, session(atWork))).toBeUndefined();
    }
    expect(restWorkOf({ ...running, reason: "was_cut" }, session(atWork))).toMatchObject({
      turn: null,
      subagents: null,
      endedAt: iso(9),
    });
  });

  it("is nothing under way in a session its runner does not name, or one that is over", () => {
    // Its runner died in the middle of a turn and came back: the session it left stays open
    // until the next begins, and nothing of it runs.
    for (const sessionId of [undefined, "s2"]) {
      expect(restWorkOf({ ...running, sessionId }, session(atWork))).toMatchObject({
        turn: null,
        subagents: null,
        turnEndedAt: iso(9),
        endedAt: iso(9),
      });
    }
    expect(restWorkOf(running, session(atWork, { endedAt: at(12) }))).toMatchObject({
      turn: null,
      endedAt: iso(9),
    });
  });

  it("says no moment that nothing told: no session yet, or one begun before the console kept this", () => {
    const none = { turn: null, subagents: null, turnEndedAt: null, endedAt: null };
    expect(restWorkOf(running, undefined)).toEqual({ ...none, lastAt: null });
    expect(restWorkOf(running, session(undefined))).toEqual({ ...none, lastAt: iso(9) });
  });

  it("is carried to the next session: when the last turn and the last work of the one before ended", () => {
    // Its runner died at work, and came back a while later: it ended when last heard of.
    expect(workEnded(session(atWork, { endedAt: at(12) }))).toEqual({
      turnEnded: iso(9),
      ended: iso(9),
    });
    expect(workEnded(session(after([board(1), done]), { endedAt: at(12) }))).toEqual({
      turnEnded: iso(1),
      ended: iso(1),
    });
    expect(workEnded(session(undefined))).toEqual({});
  });
});

describe("whether a page shows it otherwise", () => {
  it("is so where a turn began or ended and where there are more sub-agents, or fewer, and not for each event", () => {
    const turn = after([board(1)]);
    expect(workShownAnew(null, turn)).toBe(true);
    expect(workShownAnew(turn, workAfter(turn, [event("assistant")], at(3)))).toBe(false);
    const more = workAfter(turn, [starts("a")], at(3));
    expect(workShownAnew(turn, more)).toBe(true);
    expect(workShownAnew(more, workAfter(more, [goesOn("a")], at(4)))).toBe(false);
    // A turn that began and ended within one batch.
    const ended = workAfter(turn, [done], at(5));
    expect(workShownAnew(ended, workAfter(ended, [board(2), done], at(8)))).toBe(true);
  });
});
