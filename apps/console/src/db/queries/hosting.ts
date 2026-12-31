import {
  type AgentSettings,
  HOSTED_MACHINE,
  type HostedWait,
  type RestRunnerLeftInput,
  type RunnerLeftState,
  readAgentSettings,
} from "@skillcdn/console/api";
import { and, eq, gt, inArray, isNotNull, ne, notInArray, or, sql } from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentHosted,
  agentRunners,
  agentSecrets,
  agentSettings,
  people,
  runnerRole,
  sessions,
} from "../schema.js";
import { noteCame } from "./administering.js";
import { isKeptSignIn } from "./agent-secrets.js";
import { tellAgent } from "./changes.js";
import { isErased, type PersonRecord, personColumns, toPerson } from "./people.js";

// What the console keeps of the accounts it runs itself (ADR-0380): that the role is there,
// which accounts are to run at it, and of each what its runner keeps between two runs. One
// process of the role works at a time, by its lock; and whatever it writes or opens of an
// account names the number the process gave itself, so that one that lost the lock and does not
// know it yet writes nothing over the one that has it, and hands nothing on.

/** An account whose settings say that it runs at the console, and what waits for it. */
export interface HostedRow {
  readonly person: PersonRecord;
  readonly driver: string | undefined;
  /** Where its product works, as its settings name it. */
  readonly cloud: AgentSettings["cloud"];
  /** The wake sources it listens to beside the console's own, which a runner at rest hears nothing of. */
  readonly wake: readonly string[];
  /** Whether it keeps a sign-in at another console, which no signal here tells of either (ADR-0394). */
  readonly elsewhere: boolean;
  /** Whether a signal waits that its runner did not take, and that no supervisor's stop holds back. */
  readonly waiting: boolean;
  /**
   * Whether its runner left something it goes on with by itself: a turn at the product, work
   * that was cut, a usage limit it brings the agent back from, or what was not read for one.
   */
  readonly unfinished: boolean;
  /** The runner last heard of, by the machine it said it is on, and when. */
  readonly heard: { readonly os: string; readonly at: Date } | undefined;
  /** When the runner of a machine left what it keeps to the console's own, and let the account go. */
  readonly leftAt: Date | undefined;
  readonly waits: string | undefined;
  readonly restingAt: Date | undefined;
}

/** The accounts of the workspace that run at the console, by their settings: agent accounts that are in, and no other. */
export async function hostedAccounts(database: Database): Promise<HostedRow[]> {
  const rows = await drizzleOf(database)
    .select({
      person: personColumns(people),
      settings: agentSettings.settings,
      delivered: agentRunners.delivered,
      nextSignal: agentRunners.nextSignal,
      stopSignal: agentRunners.stopSignal,
      machine: agentRunners.machine,
      heardAt: agentRunners.heardAt,
      waits: agentHosted.waits,
      restingAt: agentHosted.restingAt,
      leftAt: agentHosted.leftAt,
      elsewhere: sql<boolean>`exists (select 1 from ${agentSecrets} where ${agentSecrets.personId} = ${people.id} and ${isKeptSignIn})`,
      unfinished: sql<boolean>`coalesce(${agentHosted.state} ?| array['limited', 'atWork', 'cut'] or jsonb_array_length(coalesce(${agentHosted.state} -> 'kept', '[]'::jsonb)) > 0, false) or coalesce(${agentHosted.behind} ? 'left', false)`,
    })
    .from(agentSettings)
    .innerJoin(people, eq(people.id, agentSettings.personId))
    .leftJoin(agentRunners, eq(agentRunners.personId, agentSettings.personId))
    .leftJoin(agentHosted, eq(agentHosted.personId, agentSettings.personId))
    .where(
      and(
        sql`${agentSettings.settings} ->> 'runs' = 'hosted'`,
        eq(people.kind, "agent"),
        eq(people.status, "active"),
      ),
    )
    .orderBy(people.id);
  return rows.map((row) => {
    const { settings } = readAgentSettings(row.settings);
    return {
      person: toPerson(row.person),
      driver: settings.driver,
      cloud: settings.cloud,
      wake: settings.wake ?? [],
      elsewhere: row.elsewhere,
      waiting:
        row.nextSignal !== null &&
        row.stopSignal === null &&
        row.nextSignal - 1 > (row.delivered ?? 0),
      unfinished: row.unfinished && row.stopSignal === null,
      heard:
        row.machine === null || row.heardAt === null
          ? undefined
          : { os: row.machine.os, at: row.heardAt },
      waits: row.waits ?? undefined,
      restingAt: row.restingAt ?? undefined,
      leftAt: row.leftAt ?? undefined,
    };
  });
}

/**
 * Of accounts that run here, those whose settings say a machine by now and that are in still:
 * their runner here ends by itself, between two turns, as at any change of the settings.
 */
export async function movedAway(
  database: Database,
  personIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (personIds.length === 0) {
    return new Set();
  }
  const rows = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .innerJoin(agentSettings, eq(agentSettings.personId, people.id))
    .where(
      and(
        inArray(people.id, [...personIds]),
        eq(people.kind, "agent"),
        eq(people.status, "active"),
        sql`${agentSettings.settings} ->> 'runs' is distinct from 'hosted'`,
      ),
    );
  return new Set(rows.map(({ id }) => id));
}

/** A machine as a runner names it, and nothing of what the console keeps with it. */
interface Machine {
  readonly name: string;
  readonly os: string;
  readonly user: string;
}

/**
 * Which runner had the account last (ADR-0392), by the one that was last heard of: what every
 * change of who runs it goes by, here and nowhere else.
 *
 * - `console`: the console's own. What stands here is its, and a machine's runner has no turn
 *   before it asked for it.
 * - `machine`: one on a machine, and whether it `left` what it keeps since. What stands here is
 *   then its, and before that of longer ago than what its own file holds.
 * - `nobody`: none was heard of yet, or a machine's runner asked for what the console's own left
 *   and was not heard of since. What stands here is what it goes on from.
 */
type Had =
  | { readonly by: "console" }
  | { readonly by: "machine"; readonly machine: Machine; readonly left: boolean }
  | { readonly by: "nobody" };
const hadBy = (
  runner: { readonly machine: Machine | null; readonly heardAt: Date | null } | undefined,
  leftAt: Date | null | undefined,
): Had => {
  if (runner === undefined || runner.machine === null || runner.heardAt === null) {
    return { by: "nobody" };
  }
  const { name, os, user } = runner.machine;
  return os === HOSTED_MACHINE.os
    ? { by: "console" }
    : {
        by: "machine",
        machine: { name, os, user },
        left: (leftAt?.getTime() ?? 0) >= runner.heardAt.getTime(),
      };
};
/** Whether what stands at the console is the newest there is: all but where a machine's runner has the account, and left nothing since. */
const standsHere = (had: Had): boolean => had.by !== "machine" || had.left;
const sameMachine = (one: Machine, other: Machine): boolean =>
  one.name === other.name && one.os === other.os && one.user === other.user;

const lastHeardOf = async (tx: Pick<Transaction, "select">, personId: string) => {
  const [row] = await tx
    .select({
      machine: agentRunners.machine,
      heardAt: agentRunners.heardAt,
      delivered: agentRunners.delivered,
    })
    .from(agentRunners)
    .where(eq(agentRunners.personId, personId));
  return row;
};

/** Says that the role is there, and until when its word holds. */
export async function sayRole(
  database: Database,
  said: {
    readonly workspaceId: string;
    readonly instance: string;
    readonly version: string;
    readonly now: Date;
    readonly until: Date;
  },
): Promise<void> {
  const row = {
    instance: said.instance,
    version: said.version,
    heardAt: said.now,
    until: said.until,
  };
  const now = sql`${said.now.toISOString()}::timestamptz`;
  await drizzleOf(database)
    .insert(runnerRole)
    .values({ workspaceId: said.workspaceId, since: said.now, ...row })
    .onConflictDoUpdate({
      target: runnerRole.workspaceId,
      set: {
        ...row,
        // While its word before still holds it goes on from when it began, whichever process
        // said it; past that word nothing was there, and it begins now.
        since: sql`case when ${runnerRole.until} > ${now} then ${runnerRole.since} else ${now} end`,
      },
    });
}

/** The role says that it ends: only its own word, and never the one of a process that came after it. */
export async function endRole(database: Database, instance: string, now: Date): Promise<void> {
  await drizzleOf(database)
    .update(runnerRole)
    .set({ until: now })
    .where(eq(runnerRole.instance, instance));
}

/** Whether the role is there for the workspace, and what it last said of itself. */
export interface RoleRecord {
  readonly up: boolean;
  /** Since when, where it is there and that was kept. */
  readonly since: Date | undefined;
  readonly heardAt: Date | undefined;
  readonly version: string | undefined;
}

export async function roleOf(
  database: Database,
  workspaceId: string,
  now: Date,
): Promise<RoleRecord> {
  const [row] = await drizzleOf(database)
    .select()
    .from(runnerRole)
    .where(eq(runnerRole.workspaceId, workspaceId));
  const up = row !== undefined && row.until.getTime() > now.getTime();
  return {
    up,
    since: up ? (row.since ?? undefined) : undefined,
    heardAt: row?.heardAt,
    version: row?.version,
  };
}

/** What a runner of an account begins with at the console. */
export interface HostedBegun {
  readonly sessionId: string;
  readonly state: Record<string, unknown> | undefined;
  readonly kept: Readonly<Record<string, readonly (readonly [string, string])[]>>;
}

/**
 * Begins the run of an account by a process of the role: the account is that process's from
 * here on, every session a run before had is gone, and one is made for this run (ADR-0390),
 * by the hash of a secret the process alone holds. Nothing where the account is out, or its
 * settings say another place by now.
 */
export async function beginHosted(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly tokenHash: string;
    readonly expiresAt: Date;
    readonly now: Date;
  },
): Promise<HostedBegun | undefined> {
  const { personId, instance, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [account] = await tx
      .select({ settings: agentSettings.settings })
      .from(people)
      .innerJoin(agentSettings, eq(agentSettings.personId, people.id))
      .where(and(eq(people.id, personId), eq(people.kind, "agent"), eq(people.status, "active")))
      .for("update", { of: people });
    if (account?.settings.runs !== "hosted") {
      return undefined;
    }
    const mine = {
      heldBy: instance,
      waits: null,
      restingAt: null,
      queuedAt: null,
      updatedAt: now,
    };
    const [stood] = await tx
      .select({ leftAt: agentHosted.leftAt })
      .from(agentHosted)
      .where(eq(agentHosted.personId, personId));
    const last = await lastHeardOf(tx, personId);
    const had = hadBy(last, stood?.leftAt);
    // What a run of before left, and a machine's runner went on from since, is let go of: it
    // would hand over again what that one did. The run goes on from the console's own record,
    // and what that machine's runner put by for its agent is asked for once it is back.
    const old =
      had.by !== "machine" || had.left
        ? {}
        : {
            state: null,
            kept: {},
            behind: { machine: had.machine, after: last?.delivered ?? 0 },
          };
    const [row] = await tx
      .insert(agentHosted)
      .values({ personId, ...mine, ...old })
      .onConflictDoUpdate({ target: agentHosted.personId, set: { ...mine, ...old } })
      .returning();
    if (row === undefined) {
      throw new Error("hosted account upsert returned no row");
    }
    await tx.delete(sessions).where(and(eq(sessions.personId, personId), runners));
    const [session] = await tx
      .insert(sessions)
      .values({
        personId,
        kind: "command",
        madeFor: "runner",
        name: HOSTED_SESSION_NAME,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        lastSeenAt: now,
      })
      .returning({ id: sessions.id });
    if (session === undefined) {
      throw new Error("session insert returned no row");
    }
    // The run ends with the session, at every rest; that the account was here does not.
    await noteCame(tx, personId, now);
    await tellAgent(tx, personId);
    return { sessionId: session.id, state: row.state ?? undefined, kept: row.kept };
  });
}

/** Whether a run of the account is under way at the console, by the session made for it. */
const underWay = async (
  tx: Pick<Transaction, "select">,
  personId: string,
  now: Date,
): Promise<boolean> => {
  const rows = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.personId, personId), runners, gt(sessions.expiresAt, now)));
  return rows.length > 0;
};

/**
 * Whether the account is the console's own runner's while another command of it asks as its
 * runner would, by its `session` (ADR-0392): the console's own is under way, or had the account
 * last, or is to go on from what the machine left. A machine that slept through a move wakes so,
 * or through two, the settings a machine's again: it is handed nothing, and what it says of
 * itself is not taken for the account's, until it asked for what the console's own left.
 */
export async function runsAtConsole(
  database: Database,
  asks: {
    readonly personId: string;
    readonly workspaceId: string;
    readonly session: string;
    readonly now: Date;
  },
): Promise<boolean> {
  const { personId, now } = asks;
  const db = drizzleOf(database);
  const [[row], runs] = await Promise.all([
    db
      .select({
        hosted: sql<boolean>`coalesce(${agentSettings.settings} ->> 'runs' = 'hosted', false)`,
        machine: agentRunners.machine,
        heardAt: agentRunners.heardAt,
        leftAt: agentHosted.leftAt,
      })
      .from(people)
      .leftJoin(agentSettings, eq(agentSettings.personId, people.id))
      .leftJoin(agentRunners, eq(agentRunners.personId, people.id))
      .leftJoin(agentHosted, eq(agentHosted.personId, people.id))
      .where(eq(people.id, personId)),
    db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.personId, personId), runners, gt(sessions.expiresAt, now))),
  ]);
  if (row === undefined || runs.some(({ id }) => id === asks.session)) {
    return false;
  }
  if (runs.length > 0 && (row.hosted || (await roleOf(database, asks.workspaceId, now)).up)) {
    return true;
  }
  const had = hadBy(row, row.leftAt);
  return had.by === "console" || (row.hosted && had.by === "machine" && had.left);
}

/**
 * Takes what the runner of a machine leaves to the console's own (ADR-0392), and that it let
 * the account go, where the settings say the console. Of the machine that had the account last
 * it is all there is to go on from, and replaces what stands, once: not heard of since, it has
 * nothing newer to leave. Of one the console's own began without, since it was not heard of any
 * more, it is put beside what stands, once: of it the console's own takes what nobody else knows
 * of. False where it is otherwise: another machine's file, or one of before, is older than what
 * stands.
 */
export async function takeRunnerLeft(
  database: Database,
  input: RestRunnerLeftInput & { readonly personId: string; readonly now: Date },
): Promise<boolean> {
  const { personId, machine, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [account] = await tx
      .select({ settings: agentSettings.settings })
      .from(people)
      .innerJoin(agentSettings, eq(agentSettings.personId, people.id))
      .where(and(eq(people.id, personId), eq(people.kind, "agent"), eq(people.status, "active")))
      .for("update", { of: people });
    if (account?.settings.runs !== "hosted") {
      return false;
    }
    const last = await lastHeardOf(tx, personId);
    const [stood] = await tx
      .select({ behind: agentHosted.behind, leftAt: agentHosted.leftAt })
      .from(agentHosted)
      .where(eq(agentHosted.personId, personId));
    const had = hadBy(last, stood?.leftAt);
    const behind = stood?.behind ?? undefined;
    // Never before it was last heard of, whichever process of the console says so: the clocks
    // of two are not the same, and what was left before it was heard is of before.
    const leftAt = new Date(Math.max(now.getTime(), last?.heardAt?.getTime() ?? 0));
    let left: Partial<typeof agentHosted.$inferInsert>;
    // Asked first: what the console began without at a move of before says nothing of this one.
    if (had.by === "machine" && !(await underWay(tx, personId, now))) {
      if (!sameMachine(had.machine, machine)) {
        return false;
      }
      // Left already, by the same one, started again before the console's own began: its file is
      // without what was taken of it by then, and what stands holds that still.
      if (had.left) {
        return true;
      }
      left = { state: input.state, kept: input.kept, behind: null, leftAt, updatedAt: now };
    } else if (
      behind !== undefined &&
      behind.left === undefined &&
      sameMachine(behind.machine, machine)
    ) {
      left = {
        behind: input.state === null ? null : { ...behind, left: input.state },
        leftAt,
        updatedAt: now,
      };
    } else {
      return false;
    }
    await tx
      .insert(agentHosted)
      .values({ personId, ...left })
      .onConflictDoUpdate({ target: agentHosted.personId, set: left });
    await tellAgent(tx, personId);
    return true;
  });
}

/** What stands at the console of a runner's, as it was written: read by whoever answers it. */
export interface LeftStanding {
  readonly held: boolean;
  readonly state: Record<string, unknown> | undefined;
  readonly kept: Readonly<Record<string, readonly (readonly [string, string])[]>>;
  readonly behind: BehindRecord | undefined;
}

/** What the console's own runner began without: whose it is, after which signal, and what was left of it since. */
export interface BehindRecord {
  readonly machine: Machine;
  readonly after: number;
  readonly left?: RunnerLeftState | undefined;
}

/** What a machine left that was away as the console's own began, for that one to take; nothing while it left nothing. */
export async function leftBehind(
  database: Database,
  personId: string,
): Promise<{ readonly after: number; readonly left: RunnerLeftState } | undefined> {
  const [row] = await drizzleOf(database)
    .select({ behind: agentHosted.behind })
    .from(agentHosted)
    .where(eq(agentHosted.personId, personId));
  const behind = row?.behind ?? undefined;
  return behind?.left === undefined ? undefined : { after: behind.after, left: behind.left };
}

/**
 * Says that the console's own runner has the account no more, a machine's having asked for what
 * it left: the machine last heard of is none, until that one is heard. Nothing where the
 * settings say the console, or another was heard of meanwhile.
 */
const letGoOf = async (db: Pick<Transaction, "update">, personId: string): Promise<void> => {
  await db
    .update(agentRunners)
    .set({ machine: null })
    .where(
      and(
        eq(agentRunners.personId, personId),
        sql`${agentRunners.machine} ->> 'os' = ${HOSTED_MACHINE.os}`,
        sql`exists (select 1 from ${agentSettings} where ${agentSettings.personId} = ${personId} and ${agentSettings.settings} ->> 'runs' is distinct from 'hosted')`,
      ),
    );
};

/**
 * What a runner on a machine begins with (ADR-0392): whether the console's own has the account
 * still, and what it left where that is newer than what a machine's runner was heard to go on
 * from. A run of a role that is gone is nobody's: its session ends by itself. Once that one let
 * go and the settings say a machine, whoever asked has the turn, and what stands is answered
 * until it is heard: one cut before it wrote it down asks once more.
 */
export async function runnerLeft(
  database: Database,
  input: { readonly personId: string; readonly workspaceId: string; readonly now: Date },
): Promise<LeftStanding> {
  const { personId, now } = input;
  const db = drizzleOf(database);
  const [role, held, [row], runner] = await Promise.all([
    roleOf(database, input.workspaceId, now),
    underWay(db, personId, now),
    db
      .select({
        state: agentHosted.state,
        kept: agentHosted.kept,
        leftAt: agentHosted.leftAt,
        behind: agentHosted.behind,
      })
      .from(agentHosted)
      .where(eq(agentHosted.personId, personId)),
    lastHeardOf(db, personId),
  ]);
  const had = hadBy(runner, row?.leftAt);
  const isHeld = held && role.up;
  if (had.by === "console" && !isHeld) {
    await letGoOf(db, personId);
  }
  const newest = row !== undefined && row.state !== null && standsHere(had) ? row : undefined;
  return {
    held: isHeld,
    state: newest?.state ?? undefined,
    kept: newest?.kept ?? {},
    behind: newest?.behind ?? undefined,
  };
}

/** The session the console's own runner holds of an account, in the record of what is done with it. */
export const HOSTED_SESSION_NAME = "console";

const runners = eq(sessions.madeFor, "runner");

/** The account is this process's still: what every word it writes of one is held to. */
const heldBy = (personId: string, instance: string) =>
  and(eq(agentHosted.personId, personId), eq(agentHosted.heldBy, instance));

/** Whether an account is this process's still: asked before anything of it is handed to a product. */
export async function holdsHosted(
  database: Database,
  personId: string,
  instance: string,
): Promise<boolean> {
  const rows = await drizzleOf(database)
    .select({ personId: agentHosted.personId })
    .from(agentHosted)
    .where(heldBy(personId, instance));
  return rows.length > 0;
}

/** Moves the end of a run's session, by the process that holds the account; false where it does not any more. */
export async function extendHosted(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly sessionId: string;
    readonly now: Date;
    readonly expiresAt: Date;
  },
): Promise<boolean> {
  const rows = await drizzleOf(database)
    .update(sessions)
    .set({ expiresAt: input.expiresAt, lastSeenAt: input.now })
    .where(
      and(
        eq(sessions.id, input.sessionId),
        eq(sessions.personId, input.personId),
        runners,
        sql`exists (select 1 from ${agentHosted} where ${heldBy(input.personId, input.instance)})`,
      ),
    )
    .returning({ id: sessions.id });
  return rows.length > 0;
}

/** Keeps what the runner keeps between two runs, `took` where what a machine left beside it is in it by now; false where the account is another process's by now. */
export async function saveHostedState(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly state: Record<string, unknown>;
    readonly took?: boolean | undefined;
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await drizzleOf(database)
    .update(agentHosted)
    .set({
      state: input.state,
      ...(input.took === true ? { behind: null } : {}),
      updatedAt: input.now,
    })
    .where(heldBy(input.personId, input.instance))
    .returning({ personId: agentHosted.personId });
  return rows.length > 0;
}

/** Keeps what one wake source keeps, beside what the others do. */
export async function saveHostedKept(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly source: string;
    readonly kept: readonly (readonly [string, string])[];
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await drizzleOf(database)
    .update(agentHosted)
    .set({
      kept: sql`${agentHosted.kept} || ${JSON.stringify({ [input.source]: input.kept })}::jsonb`,
      updatedAt: input.now,
    })
    .where(heldBy(input.personId, input.instance))
    .returning({ personId: agentHosted.personId });
  return rows.length > 0;
}

/** Says since when a message of an account under way waits for its turn (ADR-0380), or that none does. */
export async function sayQueued(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly since: Date | undefined;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const rows = await tx
      .update(agentHosted)
      .set({ queuedAt: input.since ?? null, updatedAt: input.now })
      .where(heldBy(input.personId, input.instance))
      .returning({ personId: agentHosted.personId });
    if (rows.length > 0) {
      await tellAgent(tx, input.personId);
    }
  });
}

/** The end of a run: its session goes, and the account rests, waits for what is named, or neither. */
export async function endHosted(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly sessionId: string;
    readonly rests: boolean;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await tx.delete(sessions).where(and(eq(sessions.id, input.sessionId), runners));
    const rows = await tx
      .update(agentHosted)
      .set({
        restingAt: input.rests ? input.now : null,
        queuedAt: null,
        updatedAt: input.now,
      })
      .where(heldBy(input.personId, input.instance))
      .returning({ personId: agentHosted.personId });
    if (rows.length > 0) {
      await tellAgent(tx, input.personId);
    }
  });
}

/**
 * Says of accounts that do not run why they do not, or that they rest; written and told only
 * where it is another word than the one that stands.
 */
export async function sayHosted(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly waits: HostedWait | undefined;
    readonly rests: boolean;
    readonly now: Date;
  },
): Promise<void> {
  const { personId, instance, now } = input;
  const waits = input.waits ?? null;
  await drizzleOf(database).transaction(async (tx) => {
    // Read to be run before it was erased, perhaps: nothing is kept for one that is (ADR-0352).
    if (await isErased(tx, personId)) {
      return;
    }
    await tx.insert(agentHosted).values({ personId, updatedAt: now }).onConflictDoNothing();
    const rows = await tx
      .update(agentHosted)
      .set({
        heldBy: instance,
        waits,
        restingAt: input.rests
          ? sql`coalesce(${agentHosted.restingAt}, ${now.toISOString()}::timestamptz)`
          : null,
        queuedAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(agentHosted.personId, personId),
          or(
            sql`${agentHosted.waits} is distinct from ${waits}::text`,
            sql`(${agentHosted.restingAt} is not null) <> ${input.rests}::boolean`,
            // Left by a process that was cut while a call of it waited.
            isNotNull(agentHosted.queuedAt),
          ),
        ),
      )
      .returning({ personId: agentHosted.personId });
    if (rows.length > 0) {
      await tellAgent(tx, personId);
    }
  });
}

/** Lets go of the accounts that run elsewhere by now: whose they were, why they waited, and the session of a run that was cut. */
export async function forgetUnhosted(database: Database, hosted: readonly string[]): Promise<void> {
  const others = (column: typeof agentHosted.personId | typeof sessions.personId) =>
    hosted.length === 0 ? undefined : notInArray(column, [...hosted]);
  const db = drizzleOf(database);
  await db.delete(sessions).where(and(runners, others(sessions.personId)));
  await db
    .update(agentHosted)
    .set({ heldBy: null, waits: null, restingAt: null, queuedAt: null })
    .where(
      and(
        others(agentHosted.personId),
        or(
          isNotNull(agentHosted.heldBy),
          isNotNull(agentHosted.waits),
          isNotNull(agentHosted.restingAt),
          isNotNull(agentHosted.queuedAt),
        ),
      ),
    );
}

/** How an account stands at the console, for its page. */
export interface HostedRecord {
  readonly waits: string | undefined;
  readonly restingAt: Date | undefined;
  /** Since when a message of it waits for its turn among everybody's. */
  readonly queuedAt: Date | undefined;
}

export async function hostedOf(database: Database, personId: string): Promise<HostedRecord> {
  const [row] = await drizzleOf(database)
    .select({
      waits: agentHosted.waits,
      restingAt: agentHosted.restingAt,
      queuedAt: agentHosted.queuedAt,
    })
    .from(agentHosted)
    .where(eq(agentHosted.personId, personId));
  return {
    waits: row?.waits ?? undefined,
    restingAt: row?.restingAt ?? undefined,
    queuedAt: row?.queuedAt ?? undefined,
  };
}

/**
 * How many accounts of the workspace run at the console, and how many of them wait for
 * something, for an administrator. One that never began waits for the step of its page that is
 * next (ADR-0393), and nobody is told that it stands still.
 */
export async function countHosted(
  database: Database,
): Promise<{ readonly accounts: number; readonly waiting: number }> {
  const [row] = await drizzleOf(database)
    .select({
      accounts: sql<number>`count(*)::int`,
      waiting: sql<number>`(count(${agentHosted.waits}) filter (where ${agentRunners.state} is not null))::int`,
    })
    .from(agentSettings)
    .innerJoin(people, eq(people.id, agentSettings.personId))
    .leftJoin(agentHosted, eq(agentHosted.personId, agentSettings.personId))
    .leftJoin(agentRunners, eq(agentRunners.personId, agentSettings.personId))
    .where(
      and(
        sql`${agentSettings.settings} ->> 'runs' = 'hosted'`,
        eq(people.kind, "agent"),
        ne(people.status, "deactivated"),
      ),
    );
  return { accounts: row?.accounts ?? 0, waiting: row?.waiting ?? 0 };
}

/** Whether an account rests at the console, for the watch on runners: a runner let go of is not one that went silent. */
export const restsAtConsole = (tx: Pick<Transaction, "select">) =>
  tx
    .select({ one: sql`1` })
    .from(agentHosted)
    .where(and(eq(agentHosted.personId, agentRunners.personId), isNotNull(agentHosted.restingAt)));
