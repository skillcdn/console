import { type RunnerLeftState, runnerLeftStateOf } from "../agent-hosting.js";
import { type NumberRange, numbersIn, rangesOf } from "./ranges.js";
import type { RunnerState } from "./runner.js";

// What one runner of an account leaves the next (ADR-0392, docs/specs/runner/at-the-console.md),
// where one is on a machine and the other at the console: read by the schema the console holds
// it to, so that nothing leaves a machine that is not named there.

/** The most signals and ranges of them a state lists, as a runner writes it. */
const MAX_LISTED = 50;

/** Of a runner's state what the next one goes on with elsewhere: nothing of the place it is left at. */
export const leftOf = (state: RunnerState | undefined): RunnerLeftState | null =>
  // As it is written down, so that what is not there is left out.
  state === undefined ? null : runnerLeftStateOf(JSON.parse(JSON.stringify(state)));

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
  const unread = (behind?.kept ?? []).filter((number) => number <= after);
  const begun = upTo(
    rangesOf(
      [...(behind?.atWork?.signals ?? []), ...(behind?.cut?.signals ?? [])],
      [...(behind?.told?.unanswered ?? []), ...(behind?.told?.before ?? [])],
    ),
    after,
  );
  const doubt = upTo(behind?.unsure ?? [], after);
  if (behind === undefined || (unread.length === 0 && begun.length === 0 && doubt.length === 0)) {
    return at;
  }
  const kept = [...new Set([...(at.kept ?? []), ...unread])].sort((one, other) => one - other);
  // Past as many as are listed one by one they are said as ones a turn may have begun with, and
  // none is left out.
  const before = rangesOf(
    [...kept.slice(MAX_LISTED), ...numbersIn(begun, MAX_LISTED * MAX_LISTED)],
    at.told?.before ?? [],
  );
  const unsure = rangesOf([], [...(at.unsure ?? []), ...doubt]);
  const more = (at.unsureMore ?? 0) + (doubt.length === 0 ? 0 : (behind.unsureMore ?? 0));
  return {
    ...at,
    ...(kept.length === 0 ? {} : { kept: kept.slice(0, MAX_LISTED) }),
    ...(before.length === 0 ? {} : { told: { ...at.told, before } }),
    ...(unsure.length === 0 ? {} : { unsure }),
    ...(more === 0 ? {} : { unsureMore: more }),
  };
}
