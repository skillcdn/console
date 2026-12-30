import { type HostedWait, readAgentSettings } from "@skillcdn/console/api";
import { and, eq, isNotNull, ne, notInArray, or, sql } from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentHosted,
  agentRunners,
  agentSettings,
  people,
  runnerRole,
  sessions,
} from "../schema.js";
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
  /** The session at the product that its settings name. */
  readonly session: string | undefined;
  /** The wake sources it listens to beside the console's own, which a runner at rest hears nothing of. */
  readonly wake: readonly string[];
  /** Whether a signal waits that its runner did not take, and that no supervisor's stop holds back. */
  readonly waiting: boolean;
  /**
   * Whether its runner left something it goes on with by itself: a turn at the product, work
   * that was cut, a usage limit it brings the agent back from, or what was not read for one.
   */
  readonly unfinished: boolean;
  /** The runner last heard of, by the machine it said it is on, and when. */
  readonly heard: { readonly os: string; readonly at: Date } | undefined;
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
      unfinished: sql<boolean>`coalesce(${agentHosted.state} ?| array['limited', 'atWork', 'cut'] or jsonb_array_length(coalesce(${agentHosted.state} -> 'kept', '[]'::jsonb)) > 0, false)`,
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
      session: settings.cloud?.session,
      wake: settings.wake ?? [],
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
    };
  });
}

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
    const mine = { heldBy: instance, waits: null, restingAt: null, updatedAt: now };
    const [row] = await tx
      .insert(agentHosted)
      .values({ personId, ...mine })
      .onConflictDoUpdate({ target: agentHosted.personId, set: mine })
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
    await tellAgent(tx, personId);
    return { sessionId: session.id, state: row.state ?? undefined, kept: row.kept };
  });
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

/** Keeps what the runner keeps between two runs; false where the account is another process's by now. */
export async function saveHostedState(
  database: Database,
  input: {
    readonly personId: string;
    readonly instance: string;
    readonly state: Record<string, unknown>;
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await drizzleOf(database)
    .update(agentHosted)
    .set({ state: input.state, updatedAt: input.now })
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
      .set({ restingAt: input.rests ? input.now : null, updatedAt: input.now })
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
        updatedAt: now,
      })
      .where(
        and(
          eq(agentHosted.personId, personId),
          or(
            sql`${agentHosted.waits} is distinct from ${waits}::text`,
            sql`(${agentHosted.restingAt} is not null) <> ${input.rests}::boolean`,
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
    .set({ heldBy: null, waits: null, restingAt: null })
    .where(
      and(
        others(agentHosted.personId),
        or(
          isNotNull(agentHosted.heldBy),
          isNotNull(agentHosted.waits),
          isNotNull(agentHosted.restingAt),
        ),
      ),
    );
}

/** How an account stands at the console, for its page. */
export interface HostedRecord {
  readonly waits: string | undefined;
  readonly restingAt: Date | undefined;
}

export async function hostedOf(database: Database, personId: string): Promise<HostedRecord> {
  const [row] = await drizzleOf(database)
    .select({ waits: agentHosted.waits, restingAt: agentHosted.restingAt })
    .from(agentHosted)
    .where(eq(agentHosted.personId, personId));
  return { waits: row?.waits ?? undefined, restingAt: row?.restingAt ?? undefined };
}

/** How many accounts of the workspace run at the console, and how many of them wait for something, for an administrator. */
export async function countHosted(
  database: Database,
): Promise<{ readonly accounts: number; readonly waiting: number }> {
  const [row] = await drizzleOf(database)
    .select({
      accounts: sql<number>`count(*)::int`,
      waiting: sql<number>`count(${agentHosted.waits})::int`,
    })
    .from(agentSettings)
    .innerJoin(people, eq(people.id, agentSettings.personId))
    .leftJoin(agentHosted, eq(agentHosted.personId, agentSettings.personId))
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
