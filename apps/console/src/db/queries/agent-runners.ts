import {
  type AgentState,
  type AgentStateReason,
  ERASED_AGENT,
  HOSTED_MACHINE,
  MAX_RUNNER_USAGE_WINDOWS,
  type RestRunnerHeartbeatInput,
  SIGN_IN_TOLD_DAYS,
  type SignalKind,
  type SignalSender,
  type SignalSource,
  type ToolCallsSaid,
  usageLimitWindow,
} from "@skillcdn/console/api";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { DomainError } from "../../errors.js";
import { type Database, type Drizzle, drizzleOf, type Transaction } from "../client.js";
import type { RunnerLoadKept, SignalName } from "../schema.js";
import { agentRunners, agentSignalFiles, agentSignals, events, people } from "../schema.js";
import { tellAgent } from "./changes.js";
import { type Actor, recordEvent } from "./events.js";
import { restsAtConsole } from "./hosting.js";
import { withoutRemoved } from "./outsiders-removed.js";
import {
  isErased,
  notErased,
  type PersonRecord,
  personColumns,
  stillIn,
  toPerson,
} from "./people.js";

// What the console knows of an agent account's runner, and what it sends it (ADR-0085): the
// heartbeat, which says how the agent stands; the signals, a record numbered per account; and
// the note of a runner not heard from. A change of state is an event of the workspace's feed;
// a signal is not, and wakes its account's stream alone.

/** The PostgreSQL channel a process listens on to learn that an agent account has something new: its payload is the account's id. */
export const AGENTS_CHANNEL = "console_agents";

/** The hour what a runner writes is counted over (ADR-0132). */
const HOUR_MS = 60 * 60_000;
/**
 * How far back the record is looked through for an hour's count: the last signals of an
 * account, and the last events of a workspace. More than an hour holds of either, and a bound
 * on what one count reads whatever the record holds.
 */
const SIGNALS_LOOKED_THROUGH = 20_000;
const EVENTS_LOOKED_THROUGH = 5000;
/** How long after a change of state the feed is looked at for whether it was told. */
const TOLD_WITHIN_MS = 2 * HOUR_MS;

/** What a runner asked for that the console refuses. `code` is what the API answers with. */
export class RunnerError extends DomainError {
  /** In how many seconds the hour has room again. */
  readonly retryAfter: number;

  constructor(code: "signal.too_many", retryAfter: number) {
    super(code, "the account's runner raised as many wakes within the hour as it may");
    this.retryAfter = retryAfter;
  }
}

/** What an account asked of itself while a supervisor's stop stands (ADR-0154). `code` is what the API answers with. */
export class StoppedError extends DomainError {
  constructor() {
    super("agent.stopped", "a supervisor's stop stands over what the account asks of itself");
  }
}

/** What the console has of a runner, as its row says. */
export interface RunnerRecord {
  readonly personId: string;
  readonly state: AgentState | undefined;
  readonly reason: string | undefined;
  readonly stateAt: Date | undefined;
  /** When the reason was said, where it is known: with the state, or later under a state that stayed. */
  readonly reasonAt: Date | undefined;
  /** Until when it stands so, where its runner said: when a usage limit resets (ADR-0150). */
  readonly stateUntil: Date | undefined;
  readonly heardAt: Date | undefined;
  readonly delivered: number;
  /** The number of the newest signal of the account; 0 for none. */
  readonly latest: number;
  readonly stopSignal: number | undefined;
  readonly sessionId: string | undefined;
  readonly machine: { name: string; os: string; user: string } | undefined;
  /** What keeps its runner running, as the runner last said (ADR-0292); none where it said none. */
  readonly kept: { readonly by: string | null; readonly login: boolean | null } | undefined;
  readonly runner: string | undefined;
  readonly product:
    | {
        driver: string;
        name: string;
        version: string | null;
        tried: boolean;
        tools?: ToolCallsSaid | undefined;
      }
    | undefined;
  readonly offers:
    | { models: string[]; efforts: string[]; steer: boolean; images: boolean; resume: boolean }
    | undefined;
  readonly running: { model: string | null; effort: string | null } | undefined;
  /** The wake sources its runner keeps beside the console's own, as it last said; none where it says none. */
  readonly sources:
    | readonly {
        name: string;
        state: string;
        since: string;
        why?: string;
        reason?: string;
        gathering?: { token: boolean; waiting: number; refused: number; at: string | null };
        outside?: {
          day: string;
          messages: number;
          wakes: number;
          left: number;
          waiting: number;
          most: { writer: string; messages: number }[];
        };
      }[]
    | undefined;
  /** The jobs its runner runs by itself, as it last said (ADR-0295); none where it says none. */
  readonly jobs:
    | readonly {
        name: string;
        every: number;
        command: string;
        wake: string;
        ranAt: string | null;
        ended: string | null;
        code?: number | null;
        since: string | null;
        skipped: number;
      }[]
    | undefined;
  /** What its product last said of what its subscription allows, a window each (ADR-0156); none where no runner has said any. */
  readonly usage: readonly UsageKept[] | undefined;
  /** When its product's sign-in ends, as its runner last said, and by whose word (ADR-0261); none where the runner knows none. */
  readonly signIn: { readonly endsAt: string; readonly by: string } | undefined;
  /** What its runner last measured of its machine (ADR-0293); none where no runner has said any. */
  readonly load: RunnerLoadKept | undefined;
  /** How many times the account said anew where it listens (ADR-0190). */
  readonly listens: number;
  /** What was chosen for it to run with; none each for the product's own. */
  readonly model: string | undefined;
  readonly effort: string | undefined;
  /** The hours its day starts and ends at, where the account keeps its own. */
  readonly dayStart: string | undefined;
  readonly dayEnd: string | undefined;
}

/** A window of an account's allowance as it is kept: as its runner said it. */
export interface UsageKept {
  readonly name: string;
  readonly used: number | null;
  readonly resetsAt: string | null;
  readonly near?: boolean | undefined;
  readonly at: string;
}

/**
 * What is kept of an account's allowance after a heartbeat (ADR-0156). A runner says what its
 * product told it since it started, and a product says a window at a time: so a window the
 * heartbeat names takes the place of the one kept under that name, and one it does not name
 * stands while its reset is still to come. One whose reset has passed, or that never named a
 * reset and is named no more, is let go: nothing says it is still so. A runner that just
 * started says an empty list, which lets go what named no reset and keeps the rest. A name is
 * kept once, as it was first said in the heartbeat.
 */
export function usageAfter(
  kept: readonly UsageKept[] | null,
  said: readonly UsageKept[],
  now: Date,
): UsageKept[] | null {
  const named = new Set<string>();
  const once = said.filter((window) => {
    if (named.has(window.name)) {
      return false;
    }
    named.add(window.name);
    return true;
  });
  const standing = (kept ?? []).filter(
    (window) =>
      !named.has(window.name) &&
      window.resetsAt !== null &&
      Date.parse(window.resetsAt) > now.getTime(),
  );
  const after = [...once, ...standing].slice(0, MAX_RUNNER_USAGE_WINDOWS);
  return after.length === 0 ? null : after;
}

type RunnerRow = typeof agentRunners.$inferSelect;

const toRunner = (row: RunnerRow): RunnerRecord => ({
  personId: row.personId,
  state: row.state ?? undefined,
  reason: row.reason ?? undefined,
  stateAt: row.stateAt ?? undefined,
  reasonAt: row.reasonAt ?? undefined,
  stateUntil: row.stateUntil ?? undefined,
  heardAt: row.heardAt ?? undefined,
  delivered: row.delivered,
  latest: row.nextSignal - 1,
  stopSignal: row.stopSignal ?? undefined,
  sessionId: row.sessionId ?? undefined,
  machine:
    row.machine === null
      ? undefined
      : { name: row.machine.name, os: row.machine.os, user: row.machine.user },
  kept: row.machine?.kept,
  runner: row.runner ?? undefined,
  product: row.product ?? undefined,
  offers: row.offers ?? undefined,
  running: row.running ?? undefined,
  sources: row.sources ?? undefined,
  jobs: row.jobs ?? undefined,
  usage: row.usage ?? undefined,
  signIn: row.signIn ?? undefined,
  load: row.load ?? undefined,
  listens: row.listens,
  model: row.model ?? undefined,
  effort: row.effort ?? undefined,
  dayStart: row.dayStart ?? undefined,
  dayEnd: row.dayEnd ?? undefined,
});

/** A signal as the record keeps it. */
export interface SignalRecord {
  readonly number: number;
  readonly kind: SignalKind;
  readonly by: PersonRecord | undefined;
  readonly agent: string | undefined;
  readonly plugin: string | undefined;
  readonly source: SignalSource;
  readonly key: string | undefined;
  readonly text: string;
  readonly set: { model: string | null; effort: string | null } | undefined;
  /** Whether it waits for the next signal that wakes the account (ADR-0214). */
  readonly waits: boolean;
  /** The pictures sent with it. */
  readonly attachments: readonly SignalFileRecord[];
  readonly at: Date;
}

/** A picture sent with a signal, as it is kept: what it is called, and the hash its bytes are under. */
export interface SignalFileRecord {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
  readonly sha256: string;
}

const signalColumns = {
  number: agentSignals.number,
  kind: agentSignals.kind,
  agent: agentSignals.agent,
  plugin: agentSignals.plugin,
  source: agentSignals.source,
  key: agentSignals.key,
  text: agentSignals.text,
  set: agentSignals.set,
  waits: agentSignals.waits,
  createdAt: agentSignals.createdAt,
  by: personColumns(people),
};

type SignalRow = {
  readonly number: number;
  readonly kind: SignalKind;
  readonly agent: string | null;
  readonly plugin: string | null;
  readonly source: SignalSource;
  readonly key: string | null;
  readonly text: string;
  readonly set: { model: string | null; effort: string | null } | null;
  readonly waits: boolean;
  readonly createdAt: Date;
  readonly by: Parameters<typeof toPerson>[0] | null;
};

const toSignal = (row: SignalRow, attachments: readonly SignalFileRecord[] = []): SignalRecord => ({
  attachments,
  number: row.number,
  kind: row.kind,
  by: row.by === null ? undefined : toPerson(row.by),
  agent: row.agent ?? undefined,
  plugin: row.plugin ?? undefined,
  source: row.source,
  key: row.key ?? undefined,
  text: row.text,
  set: row.set ?? undefined,
  waits: row.waits,
  at: row.createdAt,
});

/**
 * The account's row, made when there was none, and held for the change that follows. None is
 * made for an account that was erased (ADR-0352): asked first, before the row is held, so that
 * an erasure and a write to its account never wait for each other.
 */
export async function lockedRunner(
  tx: Transaction,
  personId: string,
  now: Date,
): Promise<RunnerRow> {
  await notErased(tx, personId);
  await tx.insert(agentRunners).values({ personId, updatedAt: now }).onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(agentRunners)
    .where(eq(agentRunners.personId, personId))
    .for("update");
  if (row === undefined) {
    throw new Error("agent runner row was not made");
  }
  return row;
}

/** Tells the workspace's feed that an agent account stands otherwise now. */
async function tellState(
  tx: Transaction,
  change: {
    readonly account: PersonRecord;
    readonly actor: Actor | undefined;
    readonly state: AgentState;
    readonly was: AgentState | null;
    readonly reason: string;
    /** Until when it stands so, where its runner said: a plugin that tells people says when the agent is back. */
    readonly until?: Date | undefined;
    /** The window a usage limit stands in, where its product said which (ADR-0232): a few hours, or the week. */
    readonly window?: string | undefined;
    readonly now: Date;
  },
): Promise<void> {
  await recordEvent(tx, {
    workspaceId: change.account.workspaceId,
    kind: "agent.state_changed",
    actor: change.actor,
    data: {
      login: change.account.login,
      personId: change.account.id,
      ...(change.account.handle === undefined ? {} : { handle: change.account.handle }),
      state: change.state,
      was: change.was,
      detail: change.reason,
      ...(change.until === undefined ? {} : { until: change.until.toISOString() }),
      ...(change.window === undefined ? {} : { window: change.window }),
    },
    now: change.now,
  });
}

export async function findRunner(
  database: Database,
  personId: string,
): Promise<RunnerRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select()
    .from(agentRunners)
    .where(eq(agentRunners.personId, personId))
    .limit(1);
  return row === undefined ? undefined : toRunner(row);
}

/** The runners of several accounts at once, by account: what a listing of agents reads. */
export async function runnersOf(
  database: Database,
  personIds: readonly string[],
): Promise<Map<string, RunnerRecord>> {
  if (personIds.length === 0) {
    return new Map();
  }
  const rows = await drizzleOf(database)
    .select()
    .from(agentRunners)
    .where(inArray(agentRunners.personId, [...personIds]));
  return new Map(rows.map((row) => [row.personId, toRunner(row)]));
}

/**
 * What the workspace's feed was told of an account's state: how many times within the hour,
 * and the state it was told last. Read from the workspace's last events, a bounded number of
 * them: a feed that took more than that since tells nothing of the account here, and nothing
 * more is told on its account.
 */
async function toldOf(
  tx: Transaction,
  account: PersonRecord,
  now: Date,
): Promise<{ readonly count: number; readonly last: string | undefined }> {
  const recent = tx
    .select({ id: events.id, kind: events.kind, data: events.data, createdAt: events.createdAt })
    .from(events)
    .where(eq(events.workspaceId, account.workspaceId))
    .orderBy(desc(events.id))
    .limit(EVENTS_LOOKED_THROUGH)
    .as("recent");
  const rows = await tx
    .select({ state: sql<string | null>`${recent.data}->>'state'`, createdAt: recent.createdAt })
    .from(recent)
    .where(
      and(
        eq(recent.kind, "agent.state_changed"),
        // By the account's id, which a line says since ADR-0352; one of before says its login.
        sql`(${recent.data}->>'personId' = ${account.id} or (not ${recent.data} ? 'personId' and ${recent.data}->>'login' = ${account.login}))`,
      ),
    )
    .orderBy(desc(recent.id));
  const since = now.getTime() - HOUR_MS;
  return {
    count: rows.filter((row) => row.createdAt.getTime() > since).length,
    last: rows[0]?.state ?? undefined,
  };
}

/**
 * Notes a heartbeat: when the runner was heard from, what it said of itself, and how its agent
 * stands. While a supervisor's `stop` stands the agent is `stopped` whatever the runner says,
 * since the runner may not have received it yet. A change of state is told to the workspace,
 * and so is a usage limit that comes, or whose moment moves, while the state stays, by the
 * account, whose runner reported it; so many times an hour and no more (ADR-0132),
 * where `changesPerHour` says how many: a change beyond that is kept with the account, which
 * its page reads, and told by a later heartbeat once the hour has room, as how the account
 * stands then, so that the feed's last word of an account is how it stands.
 *
 * When the reason was said is kept apart from when the state began, since a reason changes
 * under a state that stays: a turn completes, a new conversation begins, and the agent runs on.
 * With a change of state it is that moment. Under a state that stays it is what the runner says
 * (`reasonAt`), never before the state began nor after now.
 */
const DAY_MS = 86_400_000;

/**
 * Whether whom an agent account reports to is told now that its product's sign-in ends
 * (ADR-0261): the end is ahead and within the days the package names, they were not told of
 * this end, one less than a day from it being the same, and were told of none within a day,
 * which bounds a runner that changes its word.
 */
export function signInToTell(
  endsAt: string,
  told: { readonly end: string; readonly at: string } | null,
  now: Date,
): boolean {
  const end = Date.parse(endsAt);
  const left = end - now.getTime();
  if (!(left > 0 && left <= SIGN_IN_TOLD_DAYS * DAY_MS)) {
    return false;
  }
  return (
    told === null ||
    (Math.abs(end - Date.parse(told.end)) >= DAY_MS &&
      now.getTime() - Date.parse(told.at) >= DAY_MS)
  );
}

export async function recordHeartbeat(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly heartbeat: RestRunnerHeartbeatInput;
    /** How many changes of the account's state its runner has the feed told within an hour; unbounded where left out. */
    readonly changesPerHour?: number | undefined;
    /**
     * Whether the account is another runner's (ADR-0392): what this one says of itself is then
     * not taken for the account's, and it is answered how that stands.
     */
    readonly outOfTurn?: boolean | undefined;
    readonly now: Date;
  },
): Promise<RunnerRecord> {
  const { account, heartbeat, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    // The runner was decided before its body was read: asked again here (ADR-0352).
    await stillIn(tx, account.id);
    const before = await lockedRunner(tx, account.id, now);
    if (input.outOfTurn === true) {
      return toRunner(before);
    }
    const stopped = before.stopSignal !== null;
    const state: AgentState = stopped ? "stopped" : heartbeat.state;
    const reason: AgentStateReason = stopped ? "stop" : heartbeat.reason;
    // Until when the runner says its agent stands so (ADR-0150): its own word alone, and none
    // while a supervisor's stop stands, which no moment ends.
    const until =
      stopped || heartbeat.until === undefined || heartbeat.until === null
        ? undefined
        : new Date(heartbeat.until);
    const changed = before.state !== state;
    // A usage limit is told as it comes and as its moment moves, where the state itself stays
    // (ADR-0150): an account that stood as failed for another reason, or was refused again at
    // the reset with a later moment, the week's after the short window's say, would otherwise
    // leave whoever tells people with the moment of before. So is work that was cut once too
    // often (ADR-0321) by an account that stood so: whoever was told that its runner brings it
    // back by itself is told that it no longer does.
    const toldAnew =
      !changed &&
      state === "failed" &&
      ((reason === "cut_again" && before.reason !== "cut_again") ||
        (reason === "usage_limit" &&
          (before.reason !== "usage_limit" ||
            (until?.getTime() ?? null) !== (before.stateUntil?.getTime() ?? null))));
    const tell = changed || toldAnew;
    // When the reason was said, under a state that stays: the runner's own word for it, held
    // between the moment the state began and now, since its clock is another machine's. While a
    // supervisor's stop stands the reason is the console's: dated now where it is another than
    // the one kept, an agent that stood stopped by itself, and keeping its moment where not.
    const reasonAt = stopped
      ? before.reason === reason
        ? before.reasonAt
        : now
      : new Date(
          Math.min(
            now.getTime(),
            Math.max(before.stateAt?.getTime() ?? 0, Date.parse(heartbeat.reasonAt)),
          ),
        );
    // What was chosen is kept among what the product offers, as a `set` holds it: a runner that
    // says another product since, a desk whose driver changed, offers other models, and a model
    // it does not offer would be refused at every turn. Such a choice is the product's own again;
    // a runner that offers nothing to choose from takes nothing away.
    const gone = (chosen: string | null, offered: readonly string[]): boolean =>
      chosen !== null && offered.length > 0 && !offered.includes(chosen);
    // The product's sign-in (ADR-0261). Whom the account reports to is told once its end is close.
    const { signIn } = heartbeat;
    // Of one that runs at the console whoever linked the sign-in is told instead, by whoever
    // keeps it there (ADR-0389).
    const ending =
      signIn !== null &&
      heartbeat.machine.os !== HOSTED_MACHINE.os &&
      signInToTell(signIn.endsAt, before.signInTold, now);
    const [row] = await tx
      .update(agentRunners)
      .set({
        heardAt: now,
        // Never past what was sent, whatever the runner says it took: a runner whose state was
        // spoiled would otherwise have every later runner of the account begin past signals
        // that are still to come, and take none of them.
        delivered: Math.min(before.nextSignal - 1, Math.max(before.delivered, heartbeat.delivered)),
        sessionId: heartbeat.session,
        // What keeps the runner is kept with where it runs (ADR-0292): the word of this
        // heartbeat, and none where it says none, since what the one before it found is no
        // longer known of the one that runs now.
        machine:
          heartbeat.kept === undefined
            ? heartbeat.machine
            : { ...heartbeat.machine, kept: heartbeat.kept },
        runner: heartbeat.runner,
        product: heartbeat.product,
        offers: heartbeat.offers,
        running: heartbeat.running,
        // As the runner says them now: where it says none, none stand. So with the jobs it runs
        // by itself (ADR-0295).
        // Without a writer outside who was removed since (ADR-0354): the machine counts by
        // their id until the day turns, and the console does not take it back.
        sources:
          heartbeat.sources.length === 0
            ? null
            : withoutRemoved(heartbeat.sources, before.outsideRemoved, now),
        jobs: heartbeat.jobs === undefined || heartbeat.jobs.length === 0 ? null : heartbeat.jobs,
        // What was said of one product's allowance says nothing of another's: a desk whose
        // driver changed begins with none, as it does with the model chosen.
        usage: usageAfter(
          before.product === null ||
            (before.product.driver === heartbeat.product.driver &&
              before.product.name === heartbeat.product.name)
            ? before.usage
            : null,
          heartbeat.usage,
          now,
        ),
        ...(gone(before.model, heartbeat.offers.models) ? { model: null } : {}),
        ...(gone(before.effort, heartbeat.offers.efforts) ? { effort: null } : {}),
        ...(changed ? { state, reason, stateAt: now, reasonAt: now } : { reason, reasonAt }),
        stateUntil: until ?? null,
        signIn,
        // What the runner measured (ADR-0293): the word of this heartbeat, and where it says
        // none, what stood while the runner is on the machine it was measured on. A runner
        // that just started has not measured yet, and one on another machine says nothing of
        // the one before.
        ...(heartbeat.load === undefined
          ? before.machine?.name === heartbeat.machine.name
            ? {}
            : { load: null }
          : { load: heartbeat.load }),
        ...(ending && signIn !== null
          ? { signInTold: { end: signIn.endsAt, at: now.toISOString() } }
          : {}),
        updatedAt: now,
      })
      .where(eq(agentRunners.personId, account.id))
      .returning();
    if (row === undefined) {
      throw new Error("agent runner update returned no row");
    }
    // What a page of the account shows at once, that it waits to go on with work that was cut
    // among it (ADR-0321), and the session what it is at is read in (ADR-0332); what a heartbeat
    // says over and over, when it was heard and what is left of its allowance, a page reads on
    // its own beat.
    if (
      tell ||
      row.delivered !== before.delivered ||
      row.sessionId !== before.sessionId ||
      before.heardAt === null ||
      (reason === "was_cut") !== (before.reason === "was_cut")
    ) {
      await tellAgent(tx, account.id);
    }
    if (ending && signIn !== null) {
      // Told apart from how the account stands, and not within the hour's bound of that: once
      // for an end, and once a day at the most.
      await recordEvent(tx, {
        workspaceId: account.workspaceId,
        kind: "agent.sign_in_ending",
        actor: { id: account.id },
        data: {
          login: account.login,
          personId: account.id,
          ...(account.handle === undefined ? {} : { handle: account.handle }),
          until: signIn.endsAt,
          detail: signIn.by,
        },
        now,
      });
    }
    // Which window a usage limit stands in, from what the product said of its windows with this
    // heartbeat or before it (ADR-0232): whoever is told reads a few hours apart from the week.
    const window =
      reason === "usage_limit"
        ? usageLimitWindow(row.usage, until === undefined ? null : until.toISOString())
        : undefined;
    if (input.changesPerHour === undefined) {
      if (tell) {
        await tellState(tx, {
          account,
          actor: { id: account.id },
          state,
          was: before.state,
          reason,
          until,
          window,
          now,
        });
      }
      return toRunner(row);
    }
    // The feed is looked at where the state changed now, or changed a while ago and may not
    // have been told: a runner that says the same for hours costs the feed no look.
    const since = tell ? now : before.stateAt;
    if (since !== null && now.getTime() - since.getTime() <= TOLD_WITHIN_MS) {
      const told = await toldOf(tx, account, now);
      const untold = tell || (told.last !== undefined && told.last !== state);
      if (untold && told.count < input.changesPerHour) {
        await tellState(tx, {
          account,
          actor: { id: account.id },
          state,
          // What the feed said last, where a change before this one went untold.
          was: tell ? before.state : ((told.last as AgentState | undefined) ?? before.state),
          reason,
          until,
          window,
          now,
        });
      }
    }
    return toRunner(row);
  });
}

/**
 * Keeps the hours of an account's day (ADR-0085), and tells the board: an hour named
 * is kept, `null` is the usual start or no end again, one left out stays. What is already so
 * writes nothing. Answers the runner's row as it is from then on.
 */
export async function setAgentHours(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly actor: Actor;
    readonly dayStart?: string | null | undefined;
    readonly dayEnd?: string | null | undefined;
    readonly now: Date;
  },
): Promise<RunnerRecord> {
  const { account, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const before = await lockedRunner(tx, account.id, now);
    const fields = [
      ...(input.dayStart !== undefined && input.dayStart !== before.dayStart ? ["dayStart"] : []),
      ...(input.dayEnd !== undefined && input.dayEnd !== before.dayEnd ? ["dayEnd"] : []),
    ];
    if (fields.length === 0) {
      return toRunner(before);
    }
    const [row] = await tx
      .update(agentRunners)
      .set({
        ...(fields.includes("dayStart") ? { dayStart: input.dayStart } : {}),
        ...(fields.includes("dayEnd") ? { dayEnd: input.dayEnd } : {}),
        updatedAt: now,
      })
      .where(eq(agentRunners.personId, account.id))
      .returning();
    await recordEvent(tx, {
      workspaceId: account.workspaceId,
      kind: "person.updated",
      actor,
      data: { login: account.login, personId: account.id, handle: account.handle, fields },
      now,
    });
    return toRunner(row ?? before);
  });
}

/**
 * A member as the console's own words call them: by what they are found by, a login or an agent
 * account's handle, never by a name they chose, and with nothing in it that ends a word early.
 * The words are written with `as`, and the signal is sent with the whole.
 */
export const calledInWords = (
  person: Pick<PersonRecord, "id" | "login"> & { readonly handle?: string | null | undefined },
): SignalName => ({
  id: person.id,
  as: (person.handle ?? person.login).replaceAll(/[\s[\]]+/g, ""),
});

/** What a signal is sent with. */
export interface SignalInput {
  readonly account: PersonRecord;
  readonly kind: SignalKind;
  /** Who sends it; nobody for the console itself. */
  readonly by: Actor | undefined;
  readonly source: SignalSource;
  readonly key: string | undefined;
  readonly text: string;
  /**
   * The members the console's own words call by a login or a handle, as `calledInWords` has
   * them: none where the words are somebody else's. They are kept beside the words, by which an
   * erasure finds them (ADR-0352), and one erased since the words were put together refuses them.
   */
  readonly names: readonly SignalName[];
  /** For `set`: what to change, a field left out staying as it is, `null` for the product's own. */
  readonly set:
    | { model?: string | null | undefined; effort?: string | null | undefined }
    | undefined;
  /** The pictures sent with it, their bytes kept already. */
  readonly files?: readonly Omit<SignalFileRecord, "id">[] | undefined;
  /**
   * Whether it waits (ADR-0214): said by whoever raises it, of a `wake` or a `tell` alone.
   * Whatever else is sent changes what the account does, and never waits.
   */
  readonly waits?: boolean | undefined;
  /**
   * For a reset the account sends itself (ADR-0154), which a supervisor's stop that stands
   * refuses, `agent.stopped`, and which takes no stop away.
   */
  readonly own?: boolean | undefined;
  /**
   * For a wake the account's runner raises itself, or the account for itself (ADR-0145), and
   * for the account's own reset (ADR-0154): how many of them the record takes within an hour
   * (ADR-0132), counted among those of the same source, kind and sender. One more is
   * refused, `signal.too_many`. Unbounded where left out, as what a supervisor, the board
   * and the schedule send is.
   */
  readonly perHour?: number | undefined;
  /**
   * What is done with the signal, in its transaction, once the hour's bound let it through:
   * a wake kept for later is taken as it is raised, so that it is raised once and stays kept
   * where the hour refused it. Where it throws, nothing is sent.
   */
  readonly within?: ((tx: Transaction) => Promise<void>) | undefined;
  readonly now: Date;
}

/**
 * Sends a signal: the next number of the account's record, with who sent it. A `stop` stands
 * from then on, and the agent is `stopped` at once, by whoever sent it; a `restart` or a `reset`
 * takes the stop away, and the agent is as its runner next says. A `set` keeps the choice with
 * the account. A `reset` the account sends itself (`own`, ADR-0154) changes nothing of how it
 * stands: it takes no stop away, and is refused while one stands. The account's stream is
 * woken, in every process, through the database's own channel.
 */
export async function sendSignal(database: Database, input: SignalInput): Promise<SignalRecord> {
  const number = await drizzleOf(database).transaction((tx) => writeSignal(tx, input));
  const [signal] = await listSignalsAfter(database, input.account.id, number - 1, 1);
  if (signal === undefined) {
    throw new Error("the signal written was not found");
  }
  return signal;
}

/**
 * Writes a signal within a transaction that is under way, and answers its number: for what
 * is sent with something else or not at all, as the console's first message to an account is
 * with the account (ADR-0181). The account's stream is woken when the transaction commits.
 */
export async function writeSignal(tx: Transaction, input: SignalInput): Promise<number> {
  const { account, kind, by, now } = input;
  // Before any row is held. What a member sends is theirs only while they are in. What the board
  // tells was done while they were, whenever it is told, and names them by id: of one erased
  // since, the agent they did it through is no longer said.
  let agent = by?.agent ?? null;
  if (by !== undefined && input.source === "board") {
    if (agent !== null && (await isErased(tx, by.id))) {
      agent = ERASED_AGENT;
    }
  } else if (by !== undefined) {
    await stillIn(tx, by.id);
  }
  for (const named of input.names) {
    await notErased(tx, named.id);
  }
  const before = await lockedRunner(tx, account.id, now);
  const next = before.nextSignal;
  if (input.own === true && before.stopSignal !== null) {
    throw new StoppedError();
  }
  if (input.perHour !== undefined) {
    // The wake that would be one too many: the one that many before it is not an hour old.
    // Looked for among the account's last signals alone, under the row's lock, so that two
    // raised at once are counted one after the other.
    const [oldest] = await tx
      .select({ createdAt: agentSignals.createdAt })
      .from(agentSignals)
      .where(
        and(
          eq(agentSignals.personId, account.id),
          gt(agentSignals.number, next - 1 - SIGNALS_LOOKED_THROUGH),
          eq(agentSignals.source, input.source),
          // What the runner raises is by nobody; what the account raises for itself is its own.
          by === undefined ? isNull(agentSignals.byId) : eq(agentSignals.byId, by.id),
          eq(agentSignals.kind, kind),
          gt(agentSignals.createdAt, new Date(now.getTime() - HOUR_MS)),
        ),
      )
      .orderBy(desc(agentSignals.number))
      .limit(1)
      .offset(Math.max(0, input.perHour - 1));
    if (oldest !== undefined || input.perHour < 1) {
      throw new RunnerError(
        "signal.too_many",
        oldest === undefined
          ? HOUR_MS / 1000
          : Math.max(1, Math.ceil((oldest.createdAt.getTime() + HOUR_MS - now.getTime()) / 1000)),
      );
    }
  }
  await input.within?.(tx);
  const chosen =
    kind === "set" && input.set !== undefined
      ? {
          model: input.set.model === undefined ? before.model : input.set.model,
          effort: input.set.effort === undefined ? before.effort : input.set.effort,
        }
      : undefined;
  await tx.insert(agentSignals).values({
    personId: account.id,
    number: next,
    kind,
    byId: by?.id ?? null,
    agent,
    plugin: by?.plugin ?? null,
    source: input.source,
    key: input.key ?? null,
    text: input.text,
    set: chosen ?? null,
    waits: input.waits === true && (kind === "wake" || kind === "tell"),
    names: input.names,
    createdAt: now,
  });
  if (input.files !== undefined && input.files.length > 0) {
    await tx.insert(agentSignalFiles).values(
      input.files.map((file) => ({
        personId: account.id,
        number: next,
        name: file.name,
        size: file.size,
        contentType: file.contentType,
        sha256: file.sha256,
        createdAt: now,
      })),
    );
  }
  const stops = kind === "stop";
  const starts = (kind === "restart" || kind === "reset") && input.own !== true;
  const becomesStopped = stops && before.state !== "stopped";
  await tx
    .update(agentRunners)
    .set({
      nextSignal: next + 1,
      ...(stops ? { stopSignal: next } : {}),
      ...(starts ? { stopSignal: null } : {}),
      ...(becomesStopped
        ? { state: "stopped", reason: "stop", stateAt: now, reasonAt: now, stateUntil: null }
        : {}),
      ...(chosen === undefined ? {} : { model: chosen.model, effort: chosen.effort }),
      updatedAt: now,
    })
    .where(eq(agentRunners.personId, account.id));
  if (becomesStopped) {
    await tellState(tx, {
      account,
      actor: by,
      state: "stopped",
      was: before.state,
      reason: "stop",
      now,
    });
  }
  await tx.execute(sql`select pg_notify(${AGENTS_CHANNEL}, ${account.id})`);
  await tellAgent(tx, account.id);
  return next;
}

/** What the record says of a signal beside what a transcript names of it. */
export interface SignalRecorded {
  /** Whether it waited for another to be handed over with (ADR-0214). */
  readonly waits: boolean;
  /**
   * Whose word it was to the account, and what that member is called, where a member sent it; of
   * a wake of the board's, whose act there it is of, where it is a member's.
   */
  readonly sender: { readonly is: SignalSender; readonly name: string } | undefined;
}

/** What the record says of an account's signals of some numbers, by the number: none of one it does not hold. */
export async function signalsRecorded(
  db: Drizzle | Transaction,
  personId: string,
  numbers: readonly number[],
): Promise<ReadonlyMap<number, SignalRecorded>> {
  if (numbers.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      number: agentSignals.number,
      waits: agentSignals.waits,
      source: agentSignals.source,
      byId: people.id,
      kind: people.kind,
      login: people.login,
      handle: people.handle,
    })
    .from(agentSignals)
    .leftJoin(people, eq(people.id, agentSignals.byId))
    .where(and(eq(agentSignals.personId, personId), inArray(agentSignals.number, [...numbers])));
  return new Map(
    rows.map(({ number, waits, source, byId, kind, login, handle }) => [
      number,
      {
        waits,
        sender:
          (source !== "person" && source !== "board") || login === null
            ? undefined
            : {
                is: byId === personId ? "own" : kind === "agent" ? "agent" : "person",
                name: handle === null ? login : `@${handle}`,
              },
      },
    ]),
  );
}

/** The signals of an account after a number, in order: what its runner's stream sends next. */
/**
 * What of an account's record of signals a supervisor reads (ADR-0245): those the console
 * received from `from` on, and every one past `delivered`, the last its runner said was
 * delivered, since a signal not yet delivered is the account's work still, however old. Left
 * out, the whole record: what the account itself reads of what it was sent.
 */
export interface SignalsReadable {
  readonly from: Date;
  readonly delivered: number;
}

const readableSignal = (readable: SignalsReadable | undefined): SQL | undefined =>
  readable === undefined
    ? undefined
    : or(gte(agentSignals.createdAt, readable.from), gt(agentSignals.number, readable.delivered));

export async function listSignalsAfter(
  database: Database,
  personId: string,
  after: number,
  limit: number,
  readable?: SignalsReadable,
): Promise<SignalRecord[]> {
  const rows = await drizzleOf(database)
    .select(signalColumns)
    .from(agentSignals)
    .leftJoin(people, eq(people.id, agentSignals.byId))
    .where(
      and(
        eq(agentSignals.personId, personId),
        gt(agentSignals.number, after),
        readableSignal(readable),
      ),
    )
    .orderBy(asc(agentSignals.number))
    .limit(limit);
  return withFiles(database, personId, rows);
}

/** The signals of some rows, each with the pictures sent with it. */
async function withFiles(
  database: Database,
  personId: string,
  rows: readonly SignalRow[],
): Promise<SignalRecord[]> {
  if (rows.length === 0) {
    return [];
  }
  const files = await drizzleOf(database)
    .select()
    .from(agentSignalFiles)
    .where(
      and(
        eq(agentSignalFiles.personId, personId),
        inArray(
          agentSignalFiles.number,
          rows.map((row) => row.number),
        ),
      ),
    )
    .orderBy(asc(agentSignalFiles.id));
  return rows.map((row) =>
    toSignal(
      row,
      files
        .filter((file) => file.number === row.number)
        .map((file) => ({
          id: file.id,
          name: file.name,
          size: file.size,
          contentType: file.contentType,
          sha256: file.sha256,
        })),
    ),
  );
}

/** One picture of one signal of an account, or nothing: of that signal, never another's. */
export async function findSignalFile(
  database: Database,
  personId: string,
  number: number,
  fileId: string,
  readable?: SignalsReadable,
): Promise<SignalFileRecord | undefined> {
  const [found] = await drizzleOf(database)
    .select({ file: agentSignalFiles })
    .from(agentSignalFiles)
    .innerJoin(
      agentSignals,
      and(
        eq(agentSignals.personId, agentSignalFiles.personId),
        eq(agentSignals.number, agentSignalFiles.number),
      ),
    )
    .where(
      and(
        eq(agentSignalFiles.id, fileId),
        eq(agentSignalFiles.personId, personId),
        eq(agentSignalFiles.number, number),
        readableSignal(readable),
      ),
    )
    .limit(1);
  const file = found?.file;
  return file === undefined
    ? undefined
    : {
        id: file.id,
        name: file.name,
        size: file.size,
        contentType: file.contentType,
        sha256: file.sha256,
      };
}

/**
 * The account's record of signals, the newest first: a page of it, from before `before` on, of
 * what the reader reads (ADR-0245).
 */
export async function listSignals(
  database: Database,
  personId: string,
  page: { readonly before: number | undefined; readonly limit: number },
  readable?: SignalsReadable,
): Promise<{ readonly items: SignalRecord[]; readonly more: boolean }> {
  const rows = await drizzleOf(database)
    .select(signalColumns)
    .from(agentSignals)
    .leftJoin(people, eq(people.id, agentSignals.byId))
    .where(
      and(
        eq(agentSignals.personId, personId),
        page.before === undefined ? undefined : lt(agentSignals.number, page.before),
        readableSignal(readable),
      ),
    )
    .orderBy(desc(agentSignals.number))
    .limit(page.limit + 1);
  return {
    items: await withFiles(database, personId, rows.slice(0, page.limit)),
    more: rows.length > page.limit,
  };
}

/**
 * Notes the runners not heard from since `before` as `unheard`, and tells the workspace of each,
 * by nobody: what the worker does on a schedule. A runner never heard from is not noted, one
 * noted already is not noted again, and neither is one that rests at the console (ADR-0380).
 * How many were.
 */
export async function noteUnheardRunners(
  database: Database,
  input: { readonly before: Date; readonly now: Date },
): Promise<number> {
  const { before, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const quiet = await tx
      .select({ runner: agentRunners, account: personColumns(people) })
      .from(agentRunners)
      .innerJoin(people, eq(people.id, agentRunners.personId))
      .where(
        and(
          isNotNull(agentRunners.heardAt),
          lt(agentRunners.heardAt, before),
          or(sql`${agentRunners.state} is null`, ne(agentRunners.state, "unheard")),
          eq(people.status, "active"),
          // One the console let go of with nothing to do says nothing, and is not missed.
          notExists(restsAtConsole(tx)),
        ),
      )
      .for("update", { of: agentRunners });
    for (const { runner, account } of quiet) {
      await tx
        .update(agentRunners)
        .set({
          state: "unheard",
          reason: "no_heartbeat",
          stateAt: now,
          reasonAt: now,
          // What a runner said of a moment to come is no longer known to hold.
          stateUntil: null,
          updatedAt: now,
        })
        .where(eq(agentRunners.personId, runner.personId));
      await tellState(tx, {
        account: toPerson(account),
        actor: undefined,
        state: "unheard",
        was: runner.state,
        reason: "no_heartbeat",
        now,
      });
    }
    return quiet.length;
  });
}
