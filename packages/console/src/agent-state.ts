import { type TurnWaker, wakerNamed } from "./agent-turns.js";
import type { RestAgent, RestAgentState, RestAgentWork } from "./schemas.js";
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

/**
 * How an agent account is shown to stand. Three are words of the pages and the command, and no
 * state of the console's: `at_work` and `free` are what an account its runner runs is, by what
 * is under way in its session (ADR-0332), and `cut` is one whose work was cut (ADR-0321).
 * `running` is shown only where the console does not say what an account is at.
 */
export interface ShownState extends Omit<RestAgentState, "state"> {
  readonly state: AgentState | "at_work" | "free" | "cut";
}

/**
 * How long the line of what an account is at says that its work just ended (ADR-0332). The
 * word of its state is free from the moment the last of its work ended: a badge that said at
 * work beside a line that said just finished said two things of one account.
 */
export const JUST_ENDED_MS = 60_000;

/** How long nothing is heard of work under way before that is said beside it (ADR-0332): a word more, and no state. */
export const WORK_QUIET_MS = 10 * 60_000;

/** What of an agent account its state is read off. */
type Standing = Pick<RestAgent, "state"> & { readonly work?: RestAgent["work"] };

/**
 * Whether an account is on its way to its product's cloud: this console is to run it (ADR-0380)
 * and it never began. No runner is there for anybody to connect, and what is next is a step of
 * the page it is set up on (ADR-0393). It is told by where the account works, which whoever
 * supervises it reads. One that is out is on its way nowhere.
 */
export const isBeingSetUp = (agent: {
  readonly state?: RestAgent["state"] | undefined;
  readonly place?: RestAgent["place"];
  readonly person?: Pick<RestAgent["person"], "status"> | undefined;
}): boolean =>
  (agent.state ?? null) === null &&
  agent.place?.runner === "console" &&
  (agent.person === undefined || agent.person.status === "active");

/** Whether what an account was at ended so lately that its line says so. */
const justEnded = (work: RestAgentWork, now: number): boolean => {
  const ended = work.endedAt === null ? Number.NaN : Date.parse(work.endedAt);
  return now - ended < JUST_ENDED_MS;
};

/**
 * How an agent account stands, as the pages and the command show it; nothing where
 * no runner was heard from yet. As the console keeps it, but for one its runner runs: that is
 * at work while a turn or a sub-agent is under way, and free from the moment the last of them
 * ended. And one whose work was cut and whose runner waits before it goes
 * on with it (ADR-0321) stands as running, since its runner puts it right by itself and nobody
 * is told, and nothing runs all the same: it is shown as cut, since then. No clock is read:
 * the word is what the console last said, so that every reader of one answer says one word.
 */
export function shownState(agent: Standing): ShownState | undefined {
  const { state, work } = agent;
  if (state === null) {
    return undefined;
  }
  if (state.state !== "running") {
    return state;
  }
  if (state.reason === "was_cut") {
    return { ...state, state: "cut", since: state.reasonAt ?? state.since };
  }
  if (work === undefined) {
    return state;
  }
  const atWork = work.turn !== null || work.subagents !== null;
  return { ...state, state: atWork ? "at_work" : "free" };
}

/** After how long without a word of its runner the console says so of an account (ADR-0085). */
const UNHEARD_AFTER_MS = 5 * 60_000;

/**
 * Whether the runner of an account is not heard from. The console calls one so that is to run,
 * and leaves one a supervisor stopped as `stopped`: of that its runner's last word tells.
 */
export const isUnheard = (
  state: Pick<RestAgentState, "state" | "heardAt"> | null | undefined,
  now: number = Date.now(),
): boolean =>
  state?.state === "unheard" ||
  (state?.state === "stopped" &&
    state.heardAt !== null &&
    now - Date.parse(state.heardAt) > UNHEARD_AFTER_MS);

/**
 * Why an account does nothing it is asked for until something is done, where that is so: a
 * supervisor stopped it, and it takes nothing until one starts it, its machine on or off; or
 * nothing is heard of where it works.
 */
export const whyIdle = (
  state: Pick<RestAgentState, "state" | "heardAt"> | null | undefined,
): "stopped" | "unheard" | undefined =>
  state?.state === "stopped" ? "stopped" : isUnheard(state) ? "unheard" : undefined;

const LOOKED_AT: ReadonlySet<AgentState | undefined> = new Set(["refused", "failed", "unheard"]);

/**
 * Whether an account waits for someone to look at it: its runner said, or the console noted,
 * that it does not run. One a supervisor stopped stands as it was meant to until one starts it
 * again, and one no runner was ever heard from is not set up yet, which its card says.
 */
export const needsLook = (agent: Pick<RestAgent, "state">): boolean =>
  LOOKED_AT.has(agent.state?.state);

type Listed = Pick<RestAgent, "state"> & {
  readonly person: Pick<RestAgent["person"], "name" | "login" | "handle" | "status">;
};

/**
 * Agent accounts as a list of them stands (ADR-0332): those that need a look first, then the
 * rest, those that are out last, and by name within each. What an account is at has no part in
 * it, so that a card moves where its account needs a look, or none any more, and not with a turn.
 */
export function inOrder<Agent extends Listed>(agents: readonly Agent[]): readonly Agent[] {
  const place = (agent: Agent): number =>
    agent.person.status !== "active" ? 2 : needsLook(agent) ? 0 : 1;
  const nameOf = ({ person }: Agent): string => person.name ?? person.handle ?? person.login;
  return [...agents].sort(
    (one, other) => place(one) - place(other) || nameOf(one).localeCompare(nameOf(other)),
  );
}

/** What an account its runner runs is at, as a row of two lines says it (ADR-0332). */
export type ShownWork =
  /** A turn is under way, with sub-agents or none. */
  | {
      readonly at: "turn";
      readonly since: string;
      readonly by: TurnWaker;
      readonly subagents: number;
      readonly quiet: string | undefined;
    }
  /** The turn is over, and sub-agents it started go on. */
  | {
      readonly at: "subagents";
      readonly since: string;
      readonly subagents: number;
      readonly turnEnded: string | undefined;
      readonly quiet: string | undefined;
    }
  /** Nothing is under way, since less than a minute ago: the account is free, and its line says that it just finished. */
  | {
      readonly at: "ended";
      readonly since: string | undefined;
      readonly turnEnded: string | undefined;
    }
  /** Nothing is under way. */
  | {
      readonly at: "free";
      readonly since: string | undefined;
      readonly turnEnded: string | undefined;
    };

/** What an account is at, at a moment; nothing where the console does not say, or its state says why it is at nothing. */
export function shownWork(agent: Standing, now: number = Date.now()): ShownWork | undefined {
  const { work } = agent;
  const shown = shownState(agent)?.state;
  if (work === undefined || (shown !== "at_work" && shown !== "free")) {
    return undefined;
  }
  // Nothing heard for a while of work under way: a long command, or an agent that hangs.
  const heard = work.lastAt === null ? Number.NaN : Date.parse(work.lastAt);
  const quiet = now - heard > WORK_QUIET_MS ? (work.lastAt ?? undefined) : undefined;
  const turnEnded = work.turnEndedAt ?? undefined;
  if (work.turn !== null) {
    const { since, by } = work.turn;
    return { at: "turn", since, by: wakerNamed(by), subagents: work.subagents?.count ?? 0, quiet };
  }
  if (work.subagents !== null) {
    const { since, count } = work.subagents;
    return { at: "subagents", since, subagents: count, turnEnded, quiet };
  }
  return {
    at: justEnded(work, now) ? "ended" : "free",
    since: work.endedAt ?? undefined,
    turnEnded,
  };
}

/**
 * How long it is from a moment to another in the two largest parts that say it, days and
 * hours, hours and minutes, or minutes; nothing under a minute, or where either is no moment.
 */
export function lengthParts(
  from: string,
  now: number,
): { readonly days: number; readonly hours: number; readonly minutes: number } | undefined {
  const whole = Math.floor((now - Date.parse(from)) / 60_000);
  if (!(whole >= 1)) {
    return undefined;
  }
  const days = Math.floor(whole / 1_440);
  return {
    days,
    hours: Math.floor(whole / 60) % 24,
    minutes: days > 0 ? 0 : whole % 60,
  };
}

/**
 * How the accounts of a list stand, in the words a line over it counts them by, in its order:
 * each account under one of them, which its card says too, so that the line adds up to the list.
 * `look` is those that need one, by whatever state; `unset`, no runner heard from yet, and
 * `setting_up`, none of an account this console is to run.
 */
export const STANDINGS = [
  "at_work",
  "free",
  "running",
  "cut",
  "look",
  "stopped",
  "setting_up",
  "unset",
  "deactivated",
] as const;
export type AgentStanding = (typeof STANDINGS)[number];

/** How many of some accounts stand how. */
export function standingCounts(
  agents: readonly (Standing & {
    readonly person: Pick<RestAgent["person"], "status">;
    readonly place?: RestAgent["place"];
  })[],
): Readonly<Record<AgentStanding, number>> {
  const counts = Object.fromEntries(STANDINGS.map((one) => [one, 0])) as Record<
    AgentStanding,
    number
  >;
  for (const agent of agents) {
    const state = shownState(agent)?.state ?? (isBeingSetUp(agent) ? "setting_up" : "unset");
    if (agent.person.status !== "active") {
      counts.deactivated += 1;
    } else if (state === "refused" || state === "failed" || state === "unheard") {
      counts.look += 1;
    } else {
      counts[state] += 1;
    }
  }
  return counts;
}

/**
 * The tone of what one account uses of a machine, beside the machine's own meter (ADR-0350):
 * the meter's tone where the account uses more than half of what the machine has, and none
 * otherwise. So a colour in a list of a machine's accounts is on the one to look at, and on
 * none while the machine has room or no one account is most of its use.
 *
 * An account's figure may be of an older look than the machine's. It keeps the tone where the
 * machine's own figure still has room for it: where what the machine uses, less what the
 * accounts with newer looks use (`newer`, a share of the machine like the two others), is more
 * than half of the machine too. So an account that stopped is not marked for what another
 * does now, and one that holds a machine stays marked while the others' runners look. Of
 * memory, room for more than half of the figure is enough: accounts' memory adds up to more
 * than the machine lost for them, since what an account's processes share is listed for each
 * of them. No tone where `newer` is not known.
 */
export function accountUseTone(
  of: "work" | "memory",
  machine: number | undefined,
  account: number | undefined,
  newer: number | undefined,
): "warning" | "danger" | undefined {
  if (machine === undefined || account === undefined || newer === undefined) {
    return undefined;
  }
  const room = of === "memory" ? account / 2 : 0.5;
  return account > 0.5 && machine - newer > room ? machineUseTone(machine) : undefined;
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
