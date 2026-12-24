import {
  RUNNER_SOURCE,
  type RunnerWake,
  type TranscriptKind,
  type TurnEnd,
} from "@skillcdn/console/api";
import { cutEnd, subagentsAfter, type WorkingSubagent } from "./transcript-work.js";

// The turns of an agent account, read off its transcript without its content (ADR-0233): what
// each was handed, that its runner began it with a word of its own (ADR-0237), or that the
// product began it by itself, how many tools the account and its sub-agents called in it, and
// what it cost in tokens where the product counted (ADR-0265): what it read, how much of that
// from the product's cache, what it wrote, and the conversation as its last request read it.
// Pure: the events come in as kinds, facts and moments, a session's in order and the sessions
// in the order they began, and nothing they said is read here.

/** A session as its turns are read: when it began, whether it is over, and whether it went on with the conversation of the one before. */
export interface TurnSession {
  readonly id: string;
  readonly startedAt: Date;
  readonly ended: boolean;
  readonly resumed: boolean;
}

/** A signal as an event of the transcript names it, beside its words, which are not read. */
export interface TurnSignal {
  readonly number: number | undefined;
  readonly source: string | undefined;
  readonly kind: string | undefined;
  readonly key: string | undefined;
}

/** One event as a turn is read off it: never its words. */
export interface TurnEvent {
  readonly n: number;
  readonly kind: TranscriptKind;
  readonly at: Date;
  readonly receivedAt: Date;
  /** The call that started the sub-agent whose event it is; nothing for one of the session's own. */
  readonly parent: string | undefined;
  /** The id of a tool call, which a sub-agent it starts names as its `parent`. */
  readonly call: string | undefined;
  /** The id of the call a `tool_result` answers. */
  readonly answers: string | undefined;
  /** What it says of a sub-agent (ADR-0161): that the call starts one, that the one it answers for goes on in the background, that it ended. */
  readonly starts: boolean;
  readonly background: boolean;
  readonly over: boolean;
  /**
   * The line of a cut (ADR-0321), which its runner writes once it is back: hours after a machine
   * went down, and nobody was at work meanwhile. `at` is when it was cut, where it says so.
   */
  readonly cut: { readonly at: Date | undefined } | undefined;
  /** An error of a request the product makes again: the turn goes on. */
  readonly again: boolean;
  /** A signal the session ended on before the product took it. */
  readonly unread: boolean;
  /** A `status` that says a turn completed, and what that turn cost where the product counted it. */
  readonly completed: boolean;
  readonly read: number | undefined;
  readonly cached: number | undefined;
  readonly written: number | undefined;
  readonly context: number | undefined;
  /** A `status` that says the product compacted the conversation. */
  readonly compacted: boolean;
  /** What a `wake` or a `person` names of its signal. */
  readonly signal: TurnSignal | undefined;
  /** A `status` that says the runner began a turn with a word of its own, and what for (ADR-0237). */
  readonly runner: RunnerWake | undefined;
}

export interface ReadTurn {
  readonly session: string;
  readonly n: number;
  readonly begun: Date;
  last: Date;
  readonly received: Date;
  how: TurnEnd;
  readonly woke: TurnSignal[];
  tools: number;
  subagentTools: number;
  read: number | undefined;
  cached: number | undefined;
  written: number | undefined;
  context: number | undefined;
  /** Where sub-agents were at work after it ended and before the next began (ADR-0332). */
  subagentsAfter: { readonly from: Date; to: Date }[];
}

/** What a turn the product counted cost: every count but `read` where the product said it. */
export interface TurnCost {
  readonly read: number;
  /** Of `read`, what came from the product's cache: never more than it. */
  readonly cached: number | undefined;
  readonly written: number | undefined;
  readonly context: number | undefined;
}

export interface CountedTurn extends TurnCost {
  readonly at: Date;
  readonly received: Date;
}

/**
 * A turn's cost as its `status` said it, the runner's word read as data: nothing where it
 * counted nothing read, and what it read from the cache held to what it read.
 */
export function turnCost(counts: {
  readonly read: number | undefined;
  readonly cached: number | undefined;
  readonly written: number | undefined;
  readonly context: number | undefined;
}): TurnCost | undefined {
  return counts.read === undefined
    ? undefined
    : {
        read: counts.read,
        cached: counts.cached === undefined ? undefined : Math.min(counts.cached, counts.read),
        written: counts.written,
        context: counts.context,
      };
}

export interface ReadConversation {
  since: Date;
  from: "begun" | "compacted" | "kept";
  sessions: number;
  /**
   * The last turn the product counted: when it completed, and what it cost. Its `context` is
   * said where the turn is of the conversation as it stands, and is none for a turn that lies
   * before where the conversation began anew or was compacted (ADR-0270).
   */
  last: CountedTurn | undefined;
}

/**
 * A counted turn that lies before where the conversation as it stands began or was compacted:
 * what it read stands, and it says nothing of how large what came after it is. Which turn that
 * is is told by where it lies among the events, never by its moment: a turn's moment is its
 * runner's clock, and the moment a session began the console's.
 */
export const countedEarlier = (turn: CountedTurn | undefined): CountedTurn | undefined =>
  turn === undefined ? undefined : { ...turn, context: undefined };

/** What of the session's own begins a turn where none is under way: the product at work by itself. */
const AT_WORK: ReadonlySet<TranscriptKind> = new Set([
  "assistant",
  "thinking",
  "tool_call",
  "tool_result",
]);
const handed = (event: TurnEvent): boolean =>
  (event.kind === "wake" || event.kind === "person") && !event.unread;
/** What begins a turn as something handed does: a signal, or a word of the runner's own (ADR-0237). */
const begins = (event: TurnEvent): boolean => handed(event) || event.runner !== undefined;

/**
 * Where a read begins inside its first session, after a `status` that said a turn completed:
 * the conversation as it stood there, what it last counted left out, or none where the read
 * counts it anew; and the tool calls above it that a sub-agent's call below names, which count
 * to a turn before.
 */
export interface TurnsMidway {
  readonly conversation?: Omit<ReadConversation, "last"> | undefined;
  readonly calls: readonly string[];
  /** The calls whose sub-agents were at work in the background there. */
  readonly running?: readonly string[] | undefined;
}

/** A turn that is not read, which what a read counts to one before it is counted to. */
const EARLIER: Omit<ReadTurn, "woke" | "subagentsAfter"> = {
  session: "",
  n: 0,
  begun: new Date(0),
  last: new Date(0),
  received: new Date(0),
  how: "completed",
  tools: 0,
  subagentTools: 0,
  read: undefined,
  cached: undefined,
  written: undefined,
  context: undefined,
};

/**
 * The turns of sessions that follow one another, in the order they began, and the conversation
 * as the last of them leaves it. The first session's events are read from a turn's boundary:
 * from its beginning, or from after a `status` that said a turn completed, as `midway` says. `kept`
 * says that what began the conversation of the first is not among them, put away with its month.
 * A session's `after` are its events past the last turn read, which end none and begin none: a
 * sub-agent's call among them counts to the turn of the call it names, as one in the background
 * of a turn that completed does. `beyond` are the events from the end of the last turn read to
 * the one the next begins with: how long sub-agents went on past it.
 */
export function readTurns(
  sessions: readonly {
    readonly session: TurnSession;
    readonly events: readonly TurnEvent[];
    readonly after?: readonly TurnEvent[] | undefined;
    readonly beyond?: readonly TurnEvent[] | undefined;
  }[],
  kept = false,
  midway?: TurnsMidway,
): { readonly turns: ReadTurn[]; readonly conversation: ReadConversation | undefined } {
  const turns: ReadTurn[] = [];
  let conversation: ReadConversation | undefined =
    midway?.conversation === undefined ? undefined : { ...midway.conversation, last: undefined };
  for (const [index, { session, events, after, beyond }] of sessions.entries()) {
    // Read from inside the session, the conversation stands as it stood there.
    const inside = index === 0 && midway?.conversation !== undefined;
    if (conversation === undefined || (!inside && !session.resumed)) {
      conversation = {
        since: session.startedAt,
        from: conversation === undefined && kept ? "kept" : "begun",
        sessions: 1,
        last: countedEarlier(conversation?.last),
      };
    } else if (!inside) {
      conversation.sessions += 1;
    }
    let open: ReadTurn | undefined;
    // An error of the product's own under way: a turn that says no completion ends with it.
    let failed = false;
    // The turn each tool call was made in, by its id: a sub-agent's calls are counted to it.
    const calls = new Map<string, ReadTurn>();
    // The sub-agents at work, as the account's row folds them, and the turn that ended last,
    // which what they do before the next begins is said with (ADR-0332).
    let agents: readonly WorkingSubagent[] = [];
    let ended: ReadTurn | undefined;
    let stretch: { readonly from: Date; to: Date } | undefined;
    const ranOn = (event: TurnEvent): void => {
      const ran = agents.length > 0;
      if (event.cut !== undefined) {
        if (stretch !== undefined && ran) {
          stretch.to = cutEnd(event.cut.at, stretch.to, event.at);
        }
        agents = [];
        stretch = undefined;
        return;
      }
      agents = subagentsAfter(
        agents,
        {
          kind: event.kind,
          parent: event.parent,
          call: event.call ?? event.answers,
          starts: event.starts,
          background: event.background,
          over: event.over,
        },
        "",
        open !== undefined,
      );
      if (open !== undefined || ended === undefined) {
        return;
      }
      if (stretch !== undefined && ran) {
        stretch.to = event.at;
      }
      if (agents.length === 0) {
        stretch = undefined;
      } else if (stretch === undefined) {
        stretch = { from: event.at, to: event.at };
        ended.subagentsAfter.push(stretch);
      }
    };
    /** The turn under way is over: what it did not see answered ends with it, but for what goes on past it. */
    const close = (turn: ReadTurn): void => {
      agents = agents.filter((one) => one.on === true);
      ended = turn;
      stretch = agents.length === 0 ? undefined : { from: turn.last, to: turn.last };
      if (stretch !== undefined) {
        turn.subagentsAfter.push(stretch);
      }
    };
    if (index === 0) {
      agents = (midway?.running ?? []).map((id) => ({ id, at: "", on: true }));
      // Calls of a turn before, which is not read: what is counted to it is counted to none.
      const before = { ...EARLIER, woke: [], subagentsAfter: [] };
      for (const call of midway?.calls ?? []) {
        calls.set(call, before);
      }
    }
    for (const event of events) {
      const own = event.parent === undefined;
      if (own && event.compacted) {
        conversation.since = event.at;
        conversation.from = "compacted";
        conversation.sessions = 1;
        conversation.last = countedEarlier(conversation.last);
      }
      if (open !== undefined && failed && own && begins(event)) {
        open.how = "failed";
        close(open);
        open = undefined;
        failed = false;
      }
      if (open === undefined && own && (begins(event) || AT_WORK.has(event.kind))) {
        open = {
          session: session.id,
          n: event.n,
          begun: event.at,
          last: event.at,
          received: event.receivedAt,
          how: "under_way",
          woke: [],
          tools: 0,
          subagentTools: 0,
          read: undefined,
          cached: undefined,
          written: undefined,
          context: undefined,
          subagentsAfter: [],
        };
        turns.push(open);
        // Those at work as it begins were so until then.
        if (stretch !== undefined && agents.length > 0) {
          stretch.to = event.at;
        }
        stretch = undefined;
      }
      ranOn(event);
      if (event.cut !== undefined && open !== undefined) {
        if (!failed) {
          open.last = cutEnd(event.cut.at, open.last, event.at);
        }
        open.how = failed ? "failed" : "ended";
        ended = open;
        open = undefined;
        failed = false;
      }
      // What an error ended is over with the last that was heard of it: a word of its runner's
      // behind that, its session's end hours after a usage limit say, is none of it.
      if (open !== undefined && !(failed && own && event.kind === "status" && !event.completed)) {
        open.last = event.at;
      }
      if (own && handed(event) && open !== undefined && event.signal !== undefined) {
        open.woke.push(event.signal);
      }
      // The runner's own word is named among what woke the turn, from a source no signal has.
      if (own && open !== undefined && event.runner !== undefined) {
        open.woke.push({
          number: undefined,
          source: RUNNER_SOURCE,
          kind: event.runner,
          key: undefined,
        });
      }
      if (event.kind === "tool_call") {
        const turn = own ? open : (calls.get(event.parent ?? "") ?? open);
        if (turn !== undefined) {
          if (own) {
            turn.tools += 1;
          } else {
            turn.subagentTools += 1;
          }
          if (event.call !== undefined) {
            calls.set(event.call, turn);
          }
        }
      }
      if (own && event.kind === "error" && !event.again && open !== undefined) {
        failed = true;
      }
      if (own && event.completed && open !== undefined) {
        open.how = "completed";
        const cost = turnCost(event);
        if (cost !== undefined) {
          open.read = cost.read;
          open.cached = cost.cached;
          open.written = cost.written;
          open.context = cost.context;
          conversation.last = { at: event.at, received: event.receivedAt, ...cost };
        }
        close(open);
        open = undefined;
        failed = false;
      }
    }
    if (open !== undefined) {
      open.how = failed ? "failed" : session.ended ? "ended" : "under_way";
    } else {
      for (const event of beyond ?? []) {
        ranOn(event);
      }
    }
    for (const event of after ?? []) {
      const turn = event.kind === "tool_call" ? calls.get(event.parent ?? "") : undefined;
      if (event.parent !== undefined && turn !== undefined) {
        turn.subagentTools += 1;
        if (event.call !== undefined) {
          calls.set(event.call, turn);
        }
      }
    }
  }
  for (const turn of turns) {
    // One of which nothing was heard after the turn's end is no stretch.
    turn.subagentsAfter = turn.subagentsAfter.filter((one) => one.to > one.from);
  }
  return { turns, conversation };
}
