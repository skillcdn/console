import { describe, expect, it } from "vitest";
import {
  EVENT_KINDS,
  RUN_STATUSES,
  RUNNER_LINES,
  type RunnerLine,
  saysTurnOver,
  saysTurnUnheard,
  TASK_PRIORITIES,
  TASK_STATES,
  type TranscriptKind,
  TURN_OVER_LINES,
  TURN_UNHEARD_LINES,
} from "./vocabulary.js";

/**
 * Whether each line of a runner's is where a turn ends with no word that it completed. A line
 * that is new is asked about here: one that ends a turn and is not in the list leaves the calls
 * the turn cut as running, on the page and in what an account is said to be at.
 */
const ENDS_A_TURN: Readonly<Record<RunnerLine, boolean>> = {
  // Before any turn.
  not_started: false,
  no_session: false,
  not_signed_in: false,
  started: false,
  goes_on: false,
  conversation_anew: false,
  no_browser: false,
  other_browser_off: false,
  own_mode: false,
  // In one that goes on.
  compacted: false,
  not_compacted: false,
  asking_again: false,
  subagent_over: false,
  subagent_again: false,
  leave_allowed: false,
  leave_denied: false,
  leave_unanswered: false,
  plan: false,
  usage_near: false,
  update_told: false,
  unknown_output: false,
  // A turn where the product works, which the product goes on with whatever is done here.
  turn_waits: false,
  turn_goes_on: false,
  call_interrupted: false,
  pictures_refused: false,
  model_kept: false,
  session_kept: false,
  session_not_used: false,
  report_cut: false,
  report_elsewhere: false,
  // Where the product, or whoever stopped it, ended one.
  model_refused: true,
  turn_refused: true,
  turn_failed: true,
  process_ended: true,
  turn_stopped: true,
  turn_stopped_for_message: true,
  turn_without_leave: true,
  turn_at_length: true,
  turn_at_requests: true,
  limit_met: true,
  limit_reached: true,
  // Nothing says that a turn began with what was sent, and none is waited for (ADR-0384).
  outcome_unknown: true,
  // Nothing was heard of the turn from where the product works, and it is waited for no longer (ADR-0383).
  turn_unheard: true,
  // The session's own end, which a fact says (`ended`), and a cut, which one says too (`cut`).
  session_ended: false,
  cut: false,
  // What ends a session once no turn is under way, or begins a turn.
  waits_for_subagents: false,
  waited_for_subagents: false,
  product_updated: false,
  signed_anew: false,
  runner_updated: false,
  runner_changed: false,
  settings_changed: false,
  woken: false,
  limit_back: false,
  cut_back: false,
  own_reset_stopped: false,
  own_reset_replaced: false,
  // What was sent, what the record lacks, and what may be why.
  sent_again: false,
  never_taken: false,
  let_go_after_reset: false,
  unsent: false,
  version_untried: false,
  product_changed: false,
};

describe("the vocabulary", () => {
  it("names the states a task moves through, ending in done or dropped", () => {
    expect(TASK_STATES.slice(-2)).toEqual(["done", "dropped"]);
    expect(new Set(TASK_STATES).size).toBe(TASK_STATES.length);
  });

  it("names what a run is doing, with one state for waiting on a person", () => {
    expect(RUN_STATUSES).toContain("waiting");
    expect(new Set(RUN_STATUSES).size).toBe(RUN_STATUSES.length);
  });

  it("says of every line of a runner's whether a turn ends by it with no word that it completed", () => {
    expect(RUNNER_LINES.filter((line) => ENDS_A_TURN[line])).toEqual([...TURN_OVER_LINES]);
    expect(new Set(TURN_OVER_LINES).size).toBe(TURN_OVER_LINES.length);
    // A runner writes its lines as one of its own kinds: the same word in what an agent said is none.
    const said = (kind: TranscriptKind, line: string) => saysTurnOver({ kind, data: { line } });
    expect(said("status", "turn_stopped")).toBe(true);
    expect(said("error", "turn_refused")).toBe(true);
    expect(said("assistant", "turn_stopped")).toBe(false);
    expect(said("status", "compacted")).toBe(false);
  });

  it("says which of those lines let a turn go with nobody having heard how it ended", () => {
    const said = (kind: TranscriptKind, line: string) => saysTurnUnheard({ kind, data: { line } });
    expect(TURN_OVER_LINES.filter((line) => said("status", line))).toEqual([...TURN_UNHEARD_LINES]);
    // An agent that writes the same word said nothing of a turn.
    expect(said("assistant", TURN_UNHEARD_LINES[0])).toBe(false);
  });

  it("names the priorities in rising order, and every kind of event once", () => {
    expect(TASK_PRIORITIES[0]).toBe("low");
    expect(TASK_PRIORITIES.at(-1)).toBe("urgent");
    expect(new Set(EVENT_KINDS).size).toBe(EVENT_KINDS.length);
    for (const kind of EVENT_KINDS) {
      expect(kind).toMatch(
        /^(person|agent|team|workspace|category|project|goal|task|decision|run|document|plugin)\.[a-z_]+$/,
      );
    }
  });
});
