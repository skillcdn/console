import type { Client } from "pg";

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
 * How long a build waits for a lock, the waits for the transactions under way among them: longer
 * than any transaction of the console's own that writes may last (the pool ends one idle for
 * thirty seconds), so that only something else holding the table makes a build give up, and the
 * next run of `migrate` builds it.
 */
const BUILD_LOCK_WAIT = "60s";

export interface IndexesBuilt {
  /** The indexes this run built, anew or again. */
  readonly built: readonly string[];
  /** The indexes it could not build, with what the database said: the next run tries again. */
  readonly failed: readonly { readonly name: string; readonly reason: string }[];
}

/**
 * Builds every index of `BUILT_INDEXES` that is missing, or that a build that ended halfway left
 * not valid, on `client`, a connection outside any transaction that holds the migrations' lock, so
 * that no other run builds at the same time. One that fails is said, and the others are built: an
 * index is a way to read faster, and a run of the migrations that went through is not undone for it.
 */
export async function buildIndexes(
  client: Client,
  /** How long a build waits for a lock; shorter only in a test that sees one give up. */
  lockWait: string = BUILD_LOCK_WAIT,
): Promise<IndexesBuilt> {
  await client.query("select set_config('lock_timeout', $1, false)", [lockWait]);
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
  return { built, failed };
}
