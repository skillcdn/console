import { describe, expect, it } from "vitest";
import {
  NO_WORK,
  restWorkOf,
  type SessionWork,
  SUBAGENTS_KEPT,
  signalsIn,
  signalsUnreadIn,
  type WorkEvent,
  workAfter,
  workEnded,
  workKept,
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
    (work, one, index) =>
      workAfter(work, [one], at(index), {
        ...(index === 0 ? {} : { before: at(index - 1) }),
        ...(waited === undefined ? {} : { waited }),
      }),
    NO_WORK,
  );
/** The line of a cut as a runner of before writes it, which names no moment of it (ADR-0321). */
const cut = event("status", { line: "cut", cut: "machine" });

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

  it("is over where it was let go with nobody having heard how it ended (ADR-0391)", () => {
    for (const line of ["turn_unheard", "outcome_unknown"]) {
      const work = after([board(1), event("status"), event("status", { line })]);
      expect(work.turn, line).toBeUndefined();
      expect(work.turnEnded, line).toBe(iso(2));
    }
    // A line of another kind leaves it under way.
    expect(after([board(1), event("status", { line: "session_not_used" })]).turn).toBeDefined();
  });

  it("is one the product began by itself, and one its runner began", () => {
    expect(after([event("assistant")]).turn).toEqual({ at: iso(0), by: "itself" });
    expect(after([event("status", { woken: "newer" })]).turn).toEqual({ at: iso(0), by: "runner" });
    expect(after([event("status", { limit: "back" })]).turn?.by).toBe("runner");
    // Brought back to what was cut (ADR-0321), and handed with it what waited meanwhile.
    const brought = event("status", { line: "cut_back", cut: "back", by: "machine" });
    expect(after([event("status"), brought, board(4)]).turn).toEqual({ at: iso(1), by: "runner" });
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

  it("is begun by whose word it was, a person's, another agent account's or the account's own", () => {
    const word = event("person", { signal: 2, source: "person" });
    const by = (sender: "person" | "agent" | "own") =>
      workAfter(undefined, [word], at(0), { senders: new Map([[2, sender]]) }).turn?.by;
    expect([by("person"), by("agent"), by("own")]).toEqual(["person", "agent", "own"]);
    // Who sent what is no member's word is not what began the turn.
    const senders = new Map([[1, "agent" as const]]);
    expect(workAfter(undefined, [board(1)], at(0), { senders }).turn?.by).toBe("board");
  });

  it("is none of a signal the session ended on before the product took it", () => {
    expect(after([event("wake", { source: "board", unread: true })])).toEqual(NO_WORK);
    expect(
      signalsIn([board(4), event("wake", { signal: 5, unread: true }), event("status")]),
    ).toEqual([4]);
    // Those it ended on are told apart, for a wake of the account's own to say so (ADR-0397).
    expect(
      signalsUnreadIn([board(4), event("wake", { signal: 5, unread: true }), event("status")]),
    ).toEqual([5]);
    // A number no signal has is asked for nowhere: the column that keeps one takes none so large.
    const none = [3_000_000_000, -1, 0, 1.5, Number.NaN];
    expect(signalsIn([...none.map(board), board(2_147_483_647)])).toEqual([2_147_483_647]);
  });

  it("goes on past an error, and one that says no completion ends where the next is handed something", () => {
    const failed = [board(1), event("error"), event("assistant")];
    expect(after(failed).turn).toEqual({ at: iso(0), by: "board", failedAt: iso(2) });
    expect(after([...failed, event("person", { source: "person" })])).toEqual({
      turn: { at: iso(3), by: "person" },
      agents: [],
      turnEnded: iso(2),
    });
    // One that completes after all ends with that word.
    expect(after([...failed, done]).turnEnded).toBe(iso(3));
    // What it had started and did not see answered ended with it.
    const waiting = [board(1), starts("a"), event("error")];
    expect(after([...waiting, event("person", { source: "person" })]).agents).toEqual([]);
    // A sub-agent's error is none of the account's turn.
    const inside = [board(1), starts("a"), event("error", { parent: "a" })];
    expect(after(inside).turn).toEqual({ at: iso(0), by: "board" });
  });

  it("ended, where a usage limit stopped it, when it did, and not when the agent was back or its session over", () => {
    // Stopped by the limit at ten past, and brought back three hours after.
    const stopped = workAfter(
      after([board(1)]),
      [event("error", { line: "limit_reached" })],
      at(10),
    );
    // A word of its runner's meanwhile is none of it.
    const said = workAfter(stopped, [event("status", { line: "usage_near" })], at(90));
    const next = (one: WorkEvent) => workAfter(said, [one], at(200), { before: at(90) });
    expect(next(event("status", { limit: "back" }))).toEqual({
      turn: { at: iso(200), by: "runner" },
      agents: [],
      turnEnded: iso(10),
    });
    expect(next(event("status", { ended: "stopped" }))).toEqual({
      agents: [],
      turnEnded: iso(10),
      ended: iso(10),
    });
    // What it had started in the background went on until its session was over.
    const goes = after([board(1), starts("a"), goesOn("a"), event("error")]);
    const ended = event("status", { ended: "stopped" });
    expect(workAfter(goes, [ended], at(200), { before: at(30) })).toEqual({
      agents: [],
      turnEnded: iso(3),
      ended: iso(200),
    });
  });

  it("is not over for a request its product makes again, whatever it is handed then", () => {
    // By the fact a runner says it with, one of before that names no line among them.
    const tries: readonly Data[] = [{ line: "asking_again", attempt: 2 }, { attempt: null }];
    for (const again of tries) {
      const asked = [board(1), starts("a"), event("error", again)];
      expect(after([...asked, event("person", { source: "person" })])).toEqual({
        turn: { at: iso(0), by: "board" },
        agents: [{ id: "a", at: iso(1) }],
      });
    }
    // Nor does one begin a turn.
    expect(after([event("error", { attempt: 1 })])).toEqual(NO_WORK);
  });

  it("ends with its session, and all it was at", () => {
    const left = [board(1), starts("a"), goesOn("a"), event("status", { ended: "stopped" })];
    expect(after(left)).toEqual({ agents: [], turnEnded: iso(3), ended: iso(3) });
  });

  it("ended, where it was cut, when the last was heard before that, and so did all it was at", () => {
    // A machine that went down in the fifth minute and was back after ten hours: the runner
    // writes the line then, and nobody worked meanwhile.
    const back = at(600);
    const inTurn = after([board(1), starts("a"), goesOn("a"), event("assistant")]);
    expect(workAfter(inTurn, [cut], back, { before: at(3) })).toEqual({
      agents: [],
      turnEnded: iso(3),
      ended: iso(3),
    });
    // With the turn over and a sub-agent at work past it.
    const past = after([board(1), starts("a"), goesOn("a"), done]);
    expect(workAfter(past, [cut], back, { before: at(7) })).toEqual({
      agents: [],
      turnEnded: iso(3),
      ended: iso(7),
    });
    // The line of the session after it, that the agent is brought back to it, ends nothing.
    const brought = event("status", { line: "cut_back", cut: "back", by: "machine" });
    expect(workAfter(inTurn, [brought], back, { before: at(3) })).toEqual({
      ...inTurn,
      turn: { at: iso(0), by: "board" },
    });
    // With nothing under way it changes nothing.
    const free = after([board(1), done]);
    expect(workAfter(free, [cut], back, { before: at(4) })).toEqual(free);
    // Its product alone gone, the runner says so at once, behind what came with it.
    const gone = [event("error"), cut, event("status", { ended: "crashed" })];
    expect(workAfter(after([board(1)]), gone, at(5), { before: at(0) })).toEqual({
      agents: [],
      turnEnded: iso(5),
      ended: iso(5),
    });
  });

  it("ended, where its runner says when it was cut, at that moment, held between what was heard around it", () => {
    // Woken, and in one command from then on that said nothing, until the runner updated itself.
    const inTurn = after([board(1), starts("a"), goesOn("a")]);
    const endOf = (work: SessionWork, moment: Data[string]) =>
      workAfter(work, [event("status", { line: "cut", cut: "updated", at: moment })], at(40), {
        before: at(2),
      });
    const cutAt = (moment: Data[string]) => {
      const { turnEnded, ended } = endOf(inTurn, moment);
      return [turnEnded, ended];
    };
    expect(cutAt(iso(39))).toEqual([iso(39), iso(39)]);
    // A sub-agent past the turn too.
    expect(endOf(after([board(1), goesOn("a"), done]), iso(39))).toEqual({
      agents: [],
      turnEnded: iso(2),
      ended: iso(39),
    });
    // A runner whose clock is off, and a word that is no moment.
    expect(cutAt(iso(-90))).toEqual([iso(2), iso(2)]);
    expect(cutAt(iso(900))).toEqual([iso(40), iso(40)]);
    for (const none of ["yesterday", "", 7, Date.parse(iso(39)), null]) {
      expect(cutAt(none)).toEqual([iso(2), iso(2)]);
    }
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

  it("end where a turn is over with no word that it completed, as one stopped for a message is, but for what goes on past it", () => {
    const stopped = event("status", { line: "turn_stopped_for_message" });
    const both = [board(1), starts("a"), starts("b"), goesOn("b"), board(2)];
    expect(after(both).agents.map((one) => one.id)).toEqual(["a", "b"]);
    const next = after([...both, stopped]);
    // The next turn began with the message: the account is at work without a pause.
    expect(next.agents.map((one) => one.id)).toEqual(["b"]);
    expect(next.turn).toEqual({ at: iso(0), by: "board" });
    expect(next.turnEnded).toBeUndefined();
    // Not at such a line of a sub-agent's.
    const inside = event("error", { line: "turn_failed", parent: "a" });
    expect(after([...both, inside]).agents.map((one) => one.id)).toEqual(["a", "b"]);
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
    // What a sub-agent does past the turn begins none: nothing would ever complete it.
    expect(again.turn).toBeUndefined();
    expect(again.agents).toEqual([{ id: "a", at: iso(5), on: true }]);
    expect(again.ended).toBeUndefined();
    const calls = after([...ended, event("tool_call", { id: "a1", parent: "a" })]);
    expect(calls.turn).toBeUndefined();
    expect(calls.agents).toHaveLength(1);
  });

  it("are each one, however often it is told that they start or go on", () => {
    expect(after([board(1), starts("a"), starts("a")]).agents).toEqual([{ id: "a", at: iso(2) }]);
    // First heard of by the answer that it goes on, or by what it does with no turn under way:
    // it goes on past the turn that begins then.
    expect(after([board(1), goesOn("a"), done]).agents).toEqual([
      { id: "a", at: iso(1), on: true },
    ]);
    expect(after([event("thinking", { parent: "a" }), board(1), done]).agents).toEqual([
      { id: "a", at: iso(0), on: true },
    ]);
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
    const work = workAfter(undefined, many, at(0));
    expect(work.agents).toHaveLength(SUBAGENTS_KEPT);
    expect(JSON.stringify(work).length).toBeLessThan(30_000);
    // One cut between the halves of a letter is whole again: the database takes no half of one.
    const halved = workAfter(undefined, [starts(`${"x".repeat(199)}\u{1f600}`)], at(0));
    expect(halved.agents[0]?.id.isWellFormed()).toBe(true);
    // An id that is no word names no sub-agent.
    expect(
      workAfter(undefined, [starts("", {}), event("tool_call", { id: 4, starts: "x" })], at(0))
        .agents,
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

  it("says no moment that nothing told: no session yet, or one that is over of which nothing is known", () => {
    const none = { turn: null, subagents: null, turnEndedAt: null, endedAt: null };
    expect(restWorkOf(running, undefined)).toEqual({ ...none, lastAt: null });
    const over = session(undefined, { endedAt: at(12) });
    expect(restWorkOf(running, over)).toEqual({ ...none, lastAt: iso(9) });
  });

  it("is not said of a session whose last events the console that keeps this did not take", () => {
    // An image of before took them, with this one or after it: what was kept is an old word.
    expect(workKept({ ...atWork, upTo: 3 }, 3)).toEqual({ ...atWork, upTo: 3 });
    expect(workKept({ ...atWork, upTo: 3 }, 4)).toBeUndefined();
    expect(workKept(null, 4)).toBeUndefined();
    expect(restWorkOf(running, session(undefined))).toBeUndefined();
    // One with no event yet is at nothing, and says when the one before it ended.
    expect(workKept(null, 0)).toEqual(NO_WORK);
    expect(workKept({ ...NO_WORK, ended: iso(1) }, 0)).toEqual({ agents: [], ended: iso(1) });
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
    // A turn an error ended, and its session with it, but for what goes on past it.
    const failed = [board(1), starts("a"), goesOn("a"), event("error")];
    expect(workEnded(session(after([board(1), event("error")])))).toEqual({
      turnEnded: iso(1),
      ended: iso(1),
    });
    expect(workEnded(session(after(failed)))).toEqual({ turnEnded: iso(3), ended: iso(9) });
  });
});

describe("whether a page shows it otherwise", () => {
  it("is so where a turn began or ended and where there are more sub-agents, or fewer, and not for each event", () => {
    const turn = after([board(1)]);
    expect(workShownAnew(NO_WORK, turn)).toBe(true);
    // Of one nothing was said of before, anything is.
    expect(workShownAnew(undefined, NO_WORK)).toBe(true);
    // What began the turn is another once something came that did not wait.
    const waits = after([board(1)], new Set([1]));
    const person = event("person", { signal: 2, source: "person" });
    expect(workShownAnew(waits, workAfter(waits, [person], at(1)))).toBe(true);
    expect(workShownAnew(turn, workAfter(turn, [event("assistant")], at(3)))).toBe(false);
    const more = workAfter(turn, [starts("a")], at(3));
    expect(workShownAnew(turn, more)).toBe(true);
    expect(workShownAnew(more, workAfter(more, [goesOn("a")], at(4)))).toBe(false);
    // A turn that began and ended within one batch.
    const ended = workAfter(turn, [done], at(5));
    expect(workShownAnew(ended, workAfter(ended, [board(2), done], at(8)))).toBe(true);
  });
});
