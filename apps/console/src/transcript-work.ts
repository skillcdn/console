import {
  type RestAgentWork,
  RUNNER_SOURCE,
  RUNNER_WAKES,
  type SignalSender,
  saysTurnOver,
  saysTurnUnheard,
  type TranscriptKind,
  type TurnWaker,
  wakerOfSource,
} from "@skillcdn/console/api";

// What an agent account is at (ADR-0332), kept with its session as its events arrive: the turn
// under way and the sub-agents at work, and when the last of either ended. A list of accounts
// reads it off one row an account and no event. Pure: it is folded from the kinds and the facts
// of the events, never from their words, and the moments are the console's own, of when it
// received them, since a list counts from them on the page's clock and a runner's may be off.

/** A sub-agent at work, by the call that started it, which its events name. */
export interface WorkingSubagent {
  readonly id: string;
  readonly at: string;
  /** Whether it goes on in the background, past the end of the turn it was started in (ADR-0161). */
  readonly on?: true;
}

/** What a session's events say its agent is at, as the session's row keeps it. */
export interface SessionWork {
  /** The turn under way: since when, and what began it. */
  readonly turn?: {
    readonly at: string;
    readonly by: TurnWaker;
    /** Whether all it was handed so far had waited for another signal (ADR-0214): the next one names what began it. */
    readonly waited?: true;
    /**
     * An error of the product's own came in it, and when the last was heard of it: where it says
     * no completion it ended then, and what is handed next begins another, hours after, where a
     * usage limit stopped it. A word of its runner's behind the error is none of it.
     */
    readonly failedAt?: string;
  };
  readonly agents: readonly WorkingSubagent[];
  /** When the last turn ended; and when the last of all it was at did, where nothing runs. */
  readonly turnEnded?: string;
  readonly ended?: string;
  /** The number of the last event it was folded from; none for a session that has none yet. */
  readonly upTo?: number;
}

/** An event as what an account is at is read off it: never its words. */
export interface WorkEvent {
  readonly kind: TranscriptKind;
  readonly data: Readonly<Record<string, string | number | boolean | null>>;
}

/** How many sub-agents a session's row names at the most: what a runner sends is held to a bound. */
export const SUBAGENTS_KEPT = 100;
const MAX_CALL_ID_LENGTH = 200;
/** The largest number a signal has: what the column that keeps it takes. */
const MAX_SIGNAL = 2_147_483_647;

/** What of the session's own begins a turn where none is under way: the product at work by itself. */
const AT_WORK: ReadonlySet<TranscriptKind> = new Set([
  "assistant",
  "thinking",
  "tool_call",
  "tool_result",
]);
/**
 * What of a sub-agent's says that it is at work, one that ended among them, which was started
 * again (ADR-0161). A tool's answer is none: a product that stops a sub-agent in the middle of
 * a call says first that it ended, and then what became of the call.
 */
const SUBAGENT_AT_WORK: ReadonlySet<TranscriptKind> = new Set([
  "assistant",
  "thinking",
  "tool_call",
  "status",
]);

/**
 * The id a fact names a call by, held to a length: nothing for a fact that is no such word. A
 * letter the length cuts in two is made whole, since the database takes no half of one.
 */
const callOf = (value: WorkEvent["data"][string] | undefined): string | undefined =>
  typeof value === "string" && value.length > 0
    ? value.slice(0, MAX_CALL_ID_LENGTH).toWellFormed()
    : undefined;

const isHanded = (event: WorkEvent): boolean =>
  (event.kind === "wake" || event.kind === "person") && event.data.unread !== true;

/** Whether an event is the runner's word that it began a turn itself (ADR-0237): after a usage limit or a cut, or as `woken` says. */
const isRunners = (event: WorkEvent): boolean =>
  event.kind === "status" &&
  (event.data.limit === "back" ||
    event.data.cut === "back" ||
    RUNNER_WAKES.some((wake) => wake === event.data.woken));

/** What an event that begins a turn, or joins one, says began it; whose word a signal was is its own record. */
const wakerOfEvent = (event: WorkEvent, senders: ReadonlyMap<number, SignalSender>): TurnWaker => {
  const { source, signal } = event.data;
  if (!isHanded(event)) {
    return wakerOfSource(RUNNER_SOURCE);
  }
  return wakerOfSource(
    typeof source === "string" ? source : null,
    typeof signal === "number" ? senders.get(signal) : undefined,
  );
};

/** Whether a number a fact says is one a signal can have: the database is asked for no other. */
export const isSignalNumber = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= MAX_SIGNAL;

/** The moment a fact of a runner's names, read as data: nothing for one that names none. */
export const momentOf = (value: unknown): Date | undefined => {
  const moment = new Date(typeof value === "string" ? value : Number.NaN);
  return Number.isNaN(moment.getTime()) ? undefined : moment;
};

/**
 * When what was cut ended (ADR-0332): as its runner says, which alone knows how long a command
 * that said nothing went on, held between the last that was heard and the line that says so. A
 * runner that names no moment knows of no more than was heard.
 */
export const cutEnd = (said: Date | undefined, heard: Date, line: Date): Date =>
  new Date(Math.max(heard.getTime(), Math.min((said ?? heard).getTime(), line.getTime())));

/** The numbers of the signals among events: whether each waited, and who sent it, is the signal's own record. */
export const signalsIn = (events: readonly WorkEvent[]): number[] =>
  events.flatMap((event) => {
    const { signal } = event.data;
    return isHanded(event) && isSignalNumber(signal) ? [signal] : [];
  });

/** The numbers of those among them the session ended on before the product took them: let go, and handed over no more. */
export const signalsUnreadIn = (events: readonly WorkEvent[]): number[] =>
  events.flatMap(({ kind, data: { signal, unread } }) =>
    (kind === "wake" || kind === "person") && unread === true && isSignalNumber(signal)
      ? [signal]
      : [],
  );

/** What an event says of the sub-agents of its session. */
export interface SubagentFacts {
  readonly kind: TranscriptKind;
  /** The call that started the sub-agent whose event it is; nothing for one of the session's own. */
  readonly parent: string | undefined;
  /** The call it makes or answers. */
  readonly call: string | undefined;
  /** A call that says it starts a sub-agent. */
  readonly starts: boolean;
  /** An answer that says the sub-agent goes on in the background (ADR-0161). */
  readonly background: boolean;
  /** A sub-agent's word that it ended. */
  readonly over: boolean;
}

/**
 * The sub-agents at work after an event: one that a call started is, until the call is
 * answered, or, where the answer says that it goes on in the background, until it says itself
 * that it ended. One that does something after it ended is at work again. `underWay` says
 * whether a turn is: a sub-agent nothing was known of that is at work with none goes on past
 * one, and one at work in a turn may be one a runner of before started, whose call did not say
 * so and whose answer ends it.
 */
export function subagentsAfter(
  agents: readonly WorkingSubagent[],
  facts: SubagentFacts,
  at: string,
  underWay: boolean,
): readonly WorkingSubagent[] {
  const { kind, parent, call } = facts;
  const without = (id: string): WorkingSubagent[] => agents.filter((one) => one.id !== id);
  const and = (id: string, on: boolean, others = agents): readonly WorkingSubagent[] =>
    [...others, { id, at, ...(on ? { on } : {}) }].slice(-SUBAGENTS_KEPT);
  let so = agents;
  if (parent !== undefined && kind === "status" && facts.over) {
    return without(parent);
  }
  if (
    parent !== undefined &&
    SUBAGENT_AT_WORK.has(kind) &&
    !agents.some((one) => one.id === parent)
  ) {
    so = and(parent, kind === "status" || !underWay);
  }
  if (call !== undefined && kind === "tool_call" && facts.starts) {
    return and(
      call,
      false,
      so.filter((one) => one.id !== call),
    );
  }
  if (call !== undefined && kind === "tool_result") {
    if (!facts.background) {
      return so.some((one) => one.id === call) ? so.filter((one) => one.id !== call) : so;
    }
    return so.some((one) => one.id === call)
      ? so.map((one) => (one.id === call ? { ...one, on: true as const } : one))
      : and(call, true, so);
  }
  return so;
}

/** What the signals' own record says of those among some events. */
interface SignalsRecorded {
  /** Those that waited for another to be handed over with (ADR-0214). */
  readonly waited: ReadonlySet<number>;
  /** Whose word each was that a member sent. */
  readonly senders: ReadonlyMap<number, SignalSender>;
}

/** The record of some signals, by their numbers, as `workAfter` takes it. */
export function signalsForWork(
  recorded: ReadonlyMap<
    number,
    { readonly waits: boolean; readonly sender: { readonly is: SignalSender } | undefined }
  >,
): SignalsRecorded {
  const waited = new Set<number>();
  const senders = new Map<number, SignalSender>();
  for (const [number, { waits, sender }] of recorded) {
    if (waits) {
      waited.add(number);
    }
    if (sender !== undefined) {
      senders.set(number, sender.is);
    }
  }
  return { waited, senders };
}

/**
 * One event taken into what the session's agent is at: received at `at`, and the one before it
 * at `before`.
 */
function taken(
  work: SessionWork,
  event: WorkEvent,
  { at, before }: { readonly at: string; readonly before: string },
  { waited, senders }: SignalsRecorded,
): SessionWork {
  let { turn, agents, turnEnded } = work;
  const { kind, data } = event;
  const parent = callOf(data.parent);
  // The line of a cut (ADR-0321) is written once its runner is back, which may be hours after
  // the machine went down, and nobody was at work meanwhile: all of it ended when it was cut.
  // The line that the agent is brought back to it says `back` there.
  const cut =
    kind === "status" &&
    parent === undefined &&
    typeof data.cut === "string" &&
    data.cut !== "back";
  const end = cut ? cutEnd(momentOf(data.at), new Date(before), new Date(at)).toISOString() : at;
  let last = end;
  /** What a turn started and did not see answered ends with it, but for what goes on past it. */
  const left = (): void => {
    agents = agents.filter((one) => one.on === true);
  };
  const over = (when: string): void => {
    if (turn !== undefined) {
      turnEnded = when;
    }
    turn = undefined;
    left();
  };
  if (parent === undefined) {
    const begins = isHanded(event) || isRunners(event);
    if (turn?.failedAt !== undefined && begins) {
      over(turn.failedAt);
    }
    if (turn === undefined && (begins || AT_WORK.has(kind))) {
      turn = { at, by: "itself" };
    }
    if (turn !== undefined && begins) {
      const waits = typeof data.signal === "number" && waited.has(data.signal);
      if (turn.by === "itself" || (turn.waited === true && !waits)) {
        const { waited: _, ...rest } = turn;
        turn = { ...rest, by: wakerOfEvent(event, senders), ...(waits ? { waited: true } : {}) };
      }
    }
    if ((kind === "status" && data.turn === "completed") || saysTurnUnheard(event)) {
      // Or let go, nobody having heard how it ended (ADR-0391): the account waits for nothing
      // of it any more, and what is handed next begins another.
      over(at);
    } else if (saysTurnOver(event)) {
      // The product's turn is over and the agent is not done: the next begins at once with what
      // waited, as after a stop for a message, so the account is at work without a pause.
      left();
    }
    if (cut || (kind === "status" && typeof data.ended === "string")) {
      const failedAt = turn?.failedAt;
      over(failedAt ?? end);
      if (failedAt !== undefined && agents.length === 0) {
        last = failedAt;
      }
      agents = [];
    }
  }
  // Not the error of a request the product makes again, whose fact says which try it is.
  const fails = kind === "error" && parent === undefined && data.attempt === undefined;
  const goesOn = turn?.failedAt !== undefined && (kind !== "status" || parent !== undefined);
  if (turn !== undefined && (fails || goesOn)) {
    turn = { ...turn, failedAt: at };
  }
  agents = subagentsAfter(
    agents,
    {
      kind,
      parent,
      call: callOf(data.id),
      starts: typeof data.starts === "string",
      background: data.background === true,
      over: typeof data.over === "string",
    },
    at,
    turn !== undefined,
  );
  const running = turn !== undefined || agents.length > 0;
  const ran = work.turn !== undefined || work.agents.length > 0;
  const ended = running ? undefined : ran ? last : work.ended;
  return {
    ...(turn === undefined ? {} : { turn }),
    agents,
    ...(turnEnded === undefined ? {} : { turnEnded }),
    ...(ended === undefined ? {} : { ended }),
  };
}

/** What a session with no event is at. */
export const NO_WORK: SessionWork = { agents: [] };

/**
 * What a session's agent is at after some more of its events, received at `now`: `before` is when
 * the last before them was, and `waited` and `senders` are what the record says of the signals
 * among them (`SignalsRecorded`).
 */
export function workAfter(
  work: SessionWork | undefined,
  events: readonly WorkEvent[],
  now: Date,
  more: { readonly before?: Date | undefined } & Partial<SignalsRecorded> = {},
): SessionWork {
  const {
    before = now,
    waited = new Set<number>(),
    senders = new Map<number, SignalSender>(),
  } = more;
  const at = now.toISOString();
  return events.reduce(
    (so, event, index) =>
      taken(
        so,
        event,
        { at, before: index === 0 ? before.toISOString() : at },
        { waited, senders },
      ),
    work ?? NO_WORK,
  );
}

/**
 * What a session's row keeps of its work, where that is of its last event: nothing where some
 * came that an image of before took, which counts them and folds none. What it kept until then
 * is an old word, and what comes next is folded on nothing.
 */
export const workKept = (work: SessionWork | null, events: number): SessionWork | undefined =>
  (work?.upTo ?? 0) === events ? (work ?? NO_WORK) : undefined;

/**
 * Whether a page that shows what an account is at shows it otherwise after some events: a turn
 * began or ended, or there are more sub-agents at work, or fewer, or nothing was said before.
 */
export const workShownAnew = (before: SessionWork | undefined, after: SessionWork): boolean =>
  before === undefined ||
  before.turn?.at !== after.turn?.at ||
  before.turn?.by !== after.turn?.by ||
  before.agents.length !== after.agents.length ||
  before.ended !== after.ended;

/** An account's last session, as far as what the account is at is read off it. */
export interface WorkedSession {
  readonly id: string;
  readonly endedAt: Date | undefined;
  readonly lastEventAt: Date | undefined;
  /** As `workKept` reads it off its row: nothing where what is kept is of no use. */
  readonly work: SessionWork | undefined;
}

/**
 * When the work of a session that goes on no more ended: its turn's end and the end of all of
 * it. What no event said the end of ended as the last was heard of it, and not when the console
 * noted that the session was over, which is when its runner came back; and a turn an error ended
 * then, whatever its runner said behind it.
 */
export function workEnded(
  session: Pick<WorkedSession, "endedAt" | "lastEventAt" | "work">,
): Pick<SessionWork, "turnEnded" | "ended"> {
  const work = session.work ?? NO_WORK;
  const end = (session.lastEventAt ?? session.endedAt)?.toISOString();
  const running = work.turn !== undefined || work.agents.length > 0;
  const failedAt = work.turn?.failedAt;
  const turnEnded = work.turn === undefined ? work.turnEnded : (failedAt ?? end);
  const ended = running ? (work.agents.length === 0 ? (failedAt ?? end) : end) : work.ended;
  return {
    ...(turnEnded === undefined ? {} : { turnEnded }),
    ...(ended === undefined ? {} : { ended }),
  };
}

/**
 * What an account is at, as it is answered (ADR-0332): nothing where its runner does not run it,
 * as the state says why, nor where the console does not know what its open session is at. A turn or a sub-agent is under way in the open session its runner
 * names, and nowhere else: a runner that died in the middle of one is noted as not heard from,
 * and one that came back names another session, or none yet. One whose work was cut waits to go
 * on with it (ADR-0321), so nothing of it runs.
 */
export function restWorkOf(
  runner: {
    readonly state: string | undefined;
    readonly reason: string | undefined;
    readonly sessionId: string | undefined;
  },
  session: WorkedSession | undefined,
): RestAgentWork | undefined {
  if (runner.state !== "running") {
    return undefined;
  }
  const goesOn =
    session !== undefined &&
    session.endedAt === undefined &&
    session.id === runner.sessionId &&
    runner.reason !== "was_cut";
  if (goesOn && session.work === undefined) {
    return undefined;
  }
  const work = session?.work ?? NO_WORK;
  const turn = goesOn ? work.turn : undefined;
  const agents = goesOn ? work.agents : [];
  const { turnEnded, ended } = goesOn || session === undefined ? work : workEnded(session);
  const oldest = agents.map((one) => one.at).sort()[0];
  return {
    turn: turn === undefined ? null : { since: turn.at, by: turn.by },
    subagents: oldest === undefined ? null : { count: agents.length, since: oldest },
    lastAt: session?.lastEventAt?.toISOString() ?? null,
    turnEndedAt: turnEnded ?? null,
    endedAt: turn !== undefined || oldest !== undefined ? null : (ended ?? null),
  };
}
