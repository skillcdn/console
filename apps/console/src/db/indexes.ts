import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "pg";
import { MARK_OF_EVENT } from "./transcript-marks.js";

/**
 * An index `migrate` builds beside a running console, after the migrations, rather than in one
 * (ADR-0285). A migration runs in a transaction, and an index built there holds the table shared
 * for as long as it takes, so that every write to it waits: on `events`, every write of the board.
 * Built `concurrently`, outside any transaction as PostgreSQL requires, it waits for the writers
 * under way and holds none that comes after. Until it is there, the queries run on the indexes the
 * migrations made, as they did before it. The schema's generator does not know it, and must not:
 * it would write a migration that builds it again in a transaction.
 */
export interface BuiltIndex {
  /** Its name, in `public`. */
  readonly name: string;
  /**
   * The statement that builds it, run where it is missing. Written out whole: nothing of it is a
   * value. Without `if not exists`, which would take a relation of the name for the index and
   * say nothing: under the migrations' lock nobody else builds it, so what is there was looked at.
   */
  readonly create: string;
  /** The statement that takes away what a build that ended halfway left of it. */
  readonly drop: string;
}

export const BUILT_INDEXES: readonly BuiltIndex[] = [
  {
    // A task's events newest first: the first page of what happened to a task, which on a task
    // whose events are old was read back through the newer events of the whole feed (ADR-0285).
    name: "events_task_order_idx",
    create:
      "create index concurrently events_task_order_idx on public.events using btree (task_id, id)",
    drop: "drop index concurrently if exists public.events_task_order_idx",
  },
  {
    // A project's runs newest first, everybody's or one member's: a page of either sorted every
    // run they had, and the page of a member's work asks one of each of their projects. The member
    // comes last, so that somebody who has few runs in a project, or none, is looked for in the
    // index alone, and a page of everybody's is still its first entries.
    name: "runs_project_start_idx",
    create:
      "create index concurrently runs_project_start_idx on public.runs using btree (project_id, started_at desc, id desc, person_id)",
    drop: "drop index concurrently if exists public.runs_project_start_idx",
  },
];

/**
 * An index of the same kind on a table that is partitioned, which PostgreSQL builds beside its
 * writers a partition at a time and never whole: each partition's own is built `concurrently`
 * and then made a part of the table's, which reads no row, and waits for whoever read or wrote
 * the partition in a transaction still open while everybody who comes after stands behind it. A
 * partition made since has its own from the table (`ensureMonths`), and one brought back is given
 * it as it is attached.
 */
export interface BuiltPartitionedIndex {
  readonly schema: string;
  readonly table: string;
  /** Its name, in the table's schema; a partition's own is the partition's name and this behind it. */
  readonly name: string;
  /**
   * What it is made with, behind the table's name. Written out whole, as nothing of it is a
   * value. One that changes is another index, under another name.
   */
  readonly shape: string;
}

export const BUILT_PARTITIONED_INDEXES: readonly BuiltPartitionedIndex[] = [
  {
    // The events by which an account's turns, its conversation and its sub-agents are told, by
    // what each says (ADR-0233): a page of turns from weeks ago went through every event since,
    // and through every one of the conversation before it.
    schema: "transcript",
    table: "events",
    name: "events_marks_idx",
    shape: `using btree (month, session_id, ${MARK_OF_EVENT}, n) where ${MARK_OF_EVENT} is not null`,
  },
];

/**
 * How long a build waits for a lock, the waits for the transactions under way among them: longer
 * than any transaction of the console's own that writes may last (the pool ends one idle for
 * thirty seconds), so that only something else holding the table makes a build give up, and the
 * next run of `migrate` builds it.
 */
const BUILD_LOCK_WAIT = "60s";
/** How long an entry of the catalog waits for whoever is at the table, or at a partition of it: those that come after stand behind it meanwhile. */
const ENTRY_LOCK_WAIT = "2s";
/** How often a partition's own index is tried to be made a part of the table's, and the pause between, in which whoever stood behind goes on: the queries use the index meanwhile, a part or not. */
const ENTRY_TRIES = 5;
const ENTRY_PAUSE_MS = 1_000;

export interface IndexesBuilt {
  /** The indexes this run built, anew or again. */
  readonly built: readonly string[];
  /** The indexes it could not build, with what the database said: the next run tries again. */
  readonly failed: readonly { readonly name: string; readonly reason: string }[];
}

/**
 * Builds every index of `BUILT_INDEXES` and `BUILT_PARTITIONED_INDEXES` that is missing, or that a build that ended halfway left
 * not valid, on `client`, a connection outside any transaction that holds the migrations' lock, so
 * that no other run builds at the same time. One that fails is said, and the others are built: an
 * index is a way to read faster, and a run of the migrations that went through is not undone for it.
 */
export async function buildIndexes(
  client: Client,
  /** How long a build waits for a lock; shorter only in a test that sees one give up. */
  lockWait: string = BUILD_LOCK_WAIT,
): Promise<IndexesBuilt> {
  const wait = async (how: string) =>
    await client.query("select set_config('lock_timeout', $1, false)", [how]);
  await wait(lockWait);
  const built: string[] = [];
  const failed: { name: string; reason: string }[] = [];
  for (const index of BUILT_INDEXES) {
    try {
      const { rows } = await client.query<{ valid: boolean }>(
        "select indisvalid as valid from pg_index where indexrelid = to_regclass($1)",
        [`public.${index.name}`],
      );
      if (rows[0]?.valid === true) {
        continue;
      }
      if (rows[0] !== undefined) {
        // Left by a build that ended halfway, its session gone: never one under way, since only
        // the holder of the migrations' lock builds. No query reads it, and writes may still keep it up.
        await client.query(index.drop);
      }
      await client.query(index.create);
      built.push(index.name);
    } catch (error) {
      failed.push({
        name: index.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  for (const index of BUILT_PARTITIONED_INDEXES) {
    try {
      if (await buildPartitioned(client, index, wait, lockWait)) {
        built.push(index.name);
      }
    } catch (error) {
      failed.push({
        name: index.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
    await wait(lockWait);
  }
  return { built, failed };
}

/** Makes a partition's own index a part of the table's: waits for no lock longer than an entry does, and tries again. */
async function attached(client: Client, statement: string): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      await client.query(statement);
      return;
    } catch (error) {
      const waited = (error as { readonly code?: unknown }).code === "55P03";
      if (!waited || tries === ENTRY_TRIES) {
        throw error;
      }
      await sleep(ENTRY_PAUSE_MS);
    }
  }
}

/**
 * Builds what is missing of one partitioned table's index, and says whether anything was. A
 * partition that cannot have its own now keeps none of the others from it, and is said at the end.
 */
async function buildPartitioned(
  client: Client,
  index: BuiltPartitionedIndex,
  wait: (how: string) => Promise<unknown>,
  lockWait: string,
): Promise<boolean> {
  const named = (name: string) =>
    `${client.escapeIdentifier(index.schema)}.${client.escapeIdentifier(name)}`;
  const whole = named(index.name);
  const there = await client.query<{ there: boolean }>(
    "select to_regclass($1) is not null as there",
    [whole],
  );
  let built = false;
  if (there.rows[0]?.there !== true) {
    // Of the table alone: no row is read, and it is not valid until every partition has its own.
    await wait(ENTRY_LOCK_WAIT);
    await client.query(
      `create index ${client.escapeIdentifier(index.name)} on only ${named(index.table)} ${index.shape}`,
    );
    await wait(lockWait);
    built = true;
  }
  const without = await client.query<{ name: string }>(
    `select child.relname as name
     from pg_inherits join pg_class child on child.oid = pg_inherits.inhrelid
     where pg_inherits.inhparent = to_regclass($1) and not pg_inherits.inhdetachpending
       and not exists (
         select 1 from pg_inherits part join pg_index on pg_index.indexrelid = part.inhrelid
         where part.inhparent = to_regclass($2) and pg_index.indrelid = child.oid)
     order by child.relname`,
    [named(index.table), whole],
  );
  const buildOwn = async (name: string): Promise<void> => {
    const own = `${name}_${index.name}`;
    const left = await client.query<{ valid: boolean }>(
      "select indisvalid as valid from pg_index where indexrelid = to_regclass($1)",
      [named(own)],
    );
    if (left.rows[0]?.valid === false) {
      // Left by a build that ended halfway, as above.
      await client.query(`drop index concurrently if exists ${named(own)}`);
    }
    if (left.rows[0]?.valid !== true) {
      await client.query(
        `create index concurrently ${client.escapeIdentifier(own)} on ${named(name)} ${index.shape}`,
      );
    }
    await wait(ENTRY_LOCK_WAIT);
    await attached(client, `alter index ${whole} attach partition ${named(own)}`);
  };
  const failures: unknown[] = [];
  for (const { name } of without.rows) {
    try {
      await buildOwn(name);
      built = true;
    } catch (error) {
      failures.push(error);
    }
    await wait(lockWait);
  }
  if (failures.length > 0) {
    throw failures[0];
  }
  return built;
}
