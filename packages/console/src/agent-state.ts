import type { RestAgentState } from "./schemas.js";
import type { AgentState } from "./vocabulary.js";

// How an agent account stands (ADR-0085), as the pages and the command read it: the state has
// a moment, since when it stands, and the reason may have another, when it was said. A reason
// changes under a state that stays, a turn completes or a new conversation begins while the
// agent runs on, so the one is never shown as the other's.

/**
 * How far apart the two moments are before the reason's is shown beside it: a reason said
 * within a minute of its state is the state's own, and the pages show a moment to the minute.
 * The runner's clock and the console's are two machines', a few seconds apart.
 */
const OWN_MOMENT_MS = 60_000;

/**
 * When the reason was said, where that is a moment of its own to show beside it: one the
 * console keeps, and another than the state's. A reason that came with its state is of the
 * state's moment, which stands with the state; one of before the console kept such a moment
 * has none. Either is shown without one, and never beside the state's as if it were its own.
 */
export function reasonMoment(
  state: Pick<RestAgentState, "since" | "reasonAt">,
): string | undefined {
  const at = state.reasonAt;
  if (at === null) {
    return undefined;
  }
  const said = Date.parse(at);
  const since = Date.parse(state.since);
  return Number.isNaN(said) || Number.isNaN(since) || Math.abs(said - since) < OWN_MOMENT_MS
    ? undefined
    : at;
}

/** How an agent account is shown to stand: `waiting` is a word of the pages and the command, and no state of the console's. */
export interface ShownState extends Omit<RestAgentState, "state"> {
  readonly state: AgentState | "waiting";
}

/**
 * How an agent account stands, as the pages and the command show it: as the console keeps it,
 * but for one whose work was cut and whose runner waits before it goes on with it (ADR-0321).
 * It stands as running, since its runner puts it right by itself and nobody is told, and
 * nothing runs all the same: it is waiting, since it was cut.
 */
export function shownState(state: RestAgentState): ShownState {
  return state.state === "running" && state.reason === "was_cut"
    ? { ...state, state: "waiting", since: state.reasonAt ?? state.since }
    : state;
}

/**
 * Work as the pages and the command say it, in cores (ADR-0298): what a runner counts in
 * hundredths of one core, with two decimals below one core and one from there on (`0.07`,
 * `1.3`).
 */
export function coresWords(hundredths: number): string {
  return (hundredths / 100).toFixed(hundredths < 100 ? 2 : 1);
}

/** The hundredths of a machine's cores or memory in use from which a meter of them warns (ADR-0301). */
export const MACHINE_USE_NEAR = 80;

/** The hundredths from which a meter of them says the machine is as good as full (ADR-0301). */
export const MACHINE_USE_FULL = 90;

/**
 * The tone a meter of a machine's cores or memory takes (ADR-0301), from the share in use of
 * what the machine has: the warning from `MACHINE_USE_NEAR` hundredths, the danger from
 * `MACHINE_USE_FULL`, and none below or where the share is not known. It is read in whole
 * hundredths, as the figure beside the bar is, so that two meters that say one figure take
 * one colour.
 */
export function machineUseTone(share: number | undefined): "warning" | "danger" | undefined {
  if (share === undefined || Number.isNaN(share)) {
    return undefined;
  }
  const hundredths = Math.round(share * 100);
  return hundredths >= MACHINE_USE_FULL
    ? "danger"
    : hundredths >= MACHINE_USE_NEAR
      ? "warning"
      : undefined;
}
