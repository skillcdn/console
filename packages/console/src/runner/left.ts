import { type RunnerLeftState, runnerLeftStateOf } from "../agent-hosting.js";
import { type NumberRange, rangesListed, rangesOf, rangesWithout } from "./ranges.js";
import type { RunnerState } from "./runner.js";

// What one runner of an account leaves the next (ADR-0392, docs/specs/runner/at-the-console.md),
// where one is on a machine and the other at the console: read by the schema the console holds
// it to, so that nothing leaves a machine that is not named there.

/** Of a runner's state what the next one goes on with elsewhere: nothing of the place it is left at. */
export const leftOf = (state: RunnerState | undefined): RunnerLeftState | null =>
  // As it is written down, so that what is not there is left out.
  state === undefined ? null : runnerLeftStateOf(JSON.parse(JSON.stringify(state)));

/**
 * The signals of a runner's state that nobody is known to have read the agent (ADR-0392): what
 * it had put by, what is in doubt, and what a turn that was cut, or is not known to be over, had
 * begun with.
 */
export const unreadOf = (state: RunnerState | undefined): NumberRange[] =>
  rangesWithout(
    rangesOf(
      [],
      [
        ...rangesListed(state?.kept),
        ...rangesListed(state?.atWork?.signals),
        ...rangesListed(state?.cut?.signals),
        ...(state?.unsure ?? []),
        ...(state?.turns ?? []).flatMap((turn) => [...turn.signals, ...(turn.doubt?.ranges ?? [])]),
      ],
    ),
    state?.told?.done ?? [],
  );

/** What a runner on a machine keeps of its own once the console took it: all but the signals the next one reads the agent. */
export function onceLeft(state: RunnerState): RunnerState {
  const {
    kept: _kept,
    unsure: _unsure,
    unsureMore: _more,
    turns: _turns,
    atWork: _atWork,
    cut: _cut,
    ...rest
  } = state;
  return rest;
}

/**
 * What a runner on a machine begins with of what the console's own left: that, with what the
 * machine's own file holds of the machine, its product's version, its sign-in and the processes
 * the agent was told of.
 */
export function takenOver(left: RunnerState, own: RunnerState | undefined): RunnerState {
  return {
    ...left,
    ...(own?.product === undefined ? {} : { product: own.product }),
    ...(own?.signIn === undefined ? {} : { signIn: own.signIn }),
    ...(own?.lasting === undefined ? {} : { lasting: own.lasting }),
    ...(own?.unknown === undefined ? {} : { unknown: own.unknown }),
  };
}

/** The ranges up to a number, that one among them. */
const upTo = (ranges: readonly NumberRange[], last: number): NumberRange[] =>
  ranges.flatMap(([from, to]): NumberRange[] => (from > last ? [] : [[from, Math.min(to, last)]]));

/**
 * What a runner goes on with once it holds what another had put by that was away as this one
 * began (ADR-0392): `after` is the last signal that one was known to have. Up to there it alone
 * knows what the agent was not handed, or was at work with as its machine went away; what came
 * after, this one handed over itself. The first is read now, and the second said whole with the
 * word that a turn had begun with it: the conversation that held it is another one.
 */
export function withLeftBehind(
  state: RunnerState | undefined,
  behind:
    | Pick<RunnerLeftState, "kept" | "told" | "atWork" | "cut" | "unsure" | "unsureMore">
    | undefined,
  after: number,
): RunnerState {
  const at = state ?? { delivered: after, conversation: undefined };
  const unread = upTo(rangesListed(behind?.kept), after);
  const begun = upTo(
    rangesOf(
      [],
      [
        ...rangesListed(behind?.atWork?.signals),
        ...rangesListed(behind?.cut?.signals),
        ...(behind?.told?.unanswered ?? []),
        ...(behind?.told?.before ?? []),
      ],
    ),
    after,
  );
  const doubt = upTo(behind?.unsure ?? [], after);
  if (behind === undefined || (unread.length === 0 && begun.length === 0 && doubt.length === 0)) {
    return at;
  }
  const kept = rangesOf([], [...rangesListed(at.kept), ...unread]);
  const before = rangesOf([], [...(at.told?.before ?? []), ...begun]);
  const unsure = rangesOf([], [...(at.unsure ?? []), ...doubt]);
  const more = (at.unsureMore ?? 0) + (doubt.length === 0 ? 0 : (behind.unsureMore ?? 0));
  return {
    ...at,
    ...(kept.length === 0 ? {} : { kept }),
    ...(before.length === 0 ? {} : { told: { ...at.told, before } }),
    ...(unsure.length === 0 ? {} : { unsure }),
    ...(more === 0 ? {} : { unsureMore: more }),
  };
}
