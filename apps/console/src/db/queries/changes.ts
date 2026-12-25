import type { EventKind, RestEventData } from "@skillcdn/console/api";
import { and, asc, eq, gt, gte, inArray, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { projectVisibleToMember, supervisedBy } from "../../auth/policy.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { events, people, projects } from "../schema.js";
import { EVENTS_CHANNEL } from "./events.js";

// What the stream of names reads (ADR-0316): the events of the workspace as far as they say
// what changed and never what they say of it, and who of the people whose windows listen may
// hear of a project or of an agent account. One read serves every stream of the process.

/** An event as far as a name is made of it: what kind it is and what it is about. */
export interface ChangeRecord {
  readonly id: number;
  readonly kind: EventKind;
  readonly projectId: string | undefined;
  readonly decisionId: string | undefined;
  readonly data: RestEventData;
}

const changeColumns = {
  id: events.id,
  kind: events.kind,
  projectId: events.projectId,
  decisionId: events.decisionId,
  data: events.data,
};

const toChange = (row: {
  readonly id: number;
  readonly kind: string;
  readonly projectId: string | null;
  readonly decisionId: string | null;
  readonly data: RestEventData;
}): ChangeRecord => ({
  id: row.id,
  kind: row.kind as EventKind,
  projectId: row.projectId ?? undefined,
  decisionId: row.decisionId ?? undefined,
  data: row.data,
});

/**
 * What happened in the workspace after event number `after` and up to `through`, the feed's
 * settled end (ADR-0125), oldest first and at most `limit` of it; whether there is more.
 */
export async function listChangesAfter(
  database: Database,
  workspaceId: string,
  after: number,
  through: number,
  limit: number,
): Promise<{ readonly items: ChangeRecord[]; readonly more: boolean }> {
  const rows = await drizzleOf(database)
    .select(changeColumns)
    .from(events)
    .where(and(eq(events.workspaceId, workspaceId), gt(events.id, after), lte(events.id, through)))
    .orderBy(asc(events.id))
    .limit(limit + 1);
  return { items: rows.slice(0, limit).map(toChange), more: rows.length > limit };
}

/**
 * What happened in the workspace since a moment, up to `through`: looked for among the last
 * `within` numbers alone, so that a window that was away for a day costs no more than one that
 * was away for a minute. `far` says that more happened since than those numbers hold.
 */
export async function listChangesSince(
  database: Database,
  workspaceId: string,
  since: Date,
  through: number,
  within: number,
): Promise<{ readonly items: ChangeRecord[]; readonly far: boolean }> {
  const handle = drizzleOf(database);
  const from = through - within;
  const recent = and(
    eq(events.workspaceId, workspaceId),
    gt(events.id, from),
    lte(events.id, through),
  );
  const [rows, [oldest]] = await Promise.all([
    handle
      .select(changeColumns)
      .from(events)
      .where(and(recent, gte(events.createdAt, since)))
      .orderBy(asc(events.id)),
    from <= 0
      ? []
      : handle
          .select({ createdAt: events.createdAt })
          .from(events)
          .where(recent)
          .orderBy(asc(events.id))
          .limit(1),
  ]);
  return {
    items: rows.map(toChange),
    far: oldest !== undefined && oldest.createdAt >= since,
  };
}

/** Which of some projects each of some people may see at this moment, with the projects' keys. */
export async function projectsSeenBy(
  database: Database,
  personIds: readonly string[],
  projectIds: readonly string[],
): Promise<{ readonly personId: string; readonly projectId: string; readonly key: string }[]> {
  if (personIds.length === 0 || projectIds.length === 0) {
    return [];
  }
  return drizzleOf(database)
    .select({ personId: people.id, projectId: projects.id, key: projects.key })
    .from(people)
    .innerJoin(projects, eq(projects.workspaceId, people.workspaceId))
    .where(
      and(
        inArray(people.id, [...personIds]),
        inArray(projects.id, [...projectIds]),
        projectVisibleToMember(),
      ),
    );
}

/** Which of some agent accounts each of some people supervises, or is, with the accounts' handles. */
export async function accountsWatchedBy(
  database: Database,
  personIds: readonly string[],
  accountIds: readonly string[],
): Promise<{ readonly personId: string; readonly accountId: string; readonly handle: string }[]> {
  if (personIds.length === 0 || accountIds.length === 0) {
    return [];
  }
  const watchers = alias(people, "watchers");
  const rows = await drizzleOf(database)
    .select({ personId: watchers.id, accountId: people.id, handle: people.handle })
    .from(people)
    .innerJoin(watchers, eq(watchers.workspaceId, people.workspaceId))
    .where(
      and(
        inArray(people.id, [...accountIds]),
        inArray(watchers.id, [...personIds]),
        supervisedBy(watchers),
      ),
    );
  return rows.flatMap((row) => (row.handle === null ? [] : [{ ...row, handle: row.handle }]));
}

/**
 * Tells the windows of some people that something of their own changed that no event says
 * (ADR-0316): a notification made or read, a token, their profile, a session that ended. It is
 * the feed's own notification, with whom it is for and the names of what changed, which every
 * process of the deployment hears; within a transaction it goes out with the commit.
 */
export async function tellPeople(
  handle: Pick<Transaction, "execute">,
  personIds: readonly string[],
  names: readonly OwnChange[] = ["me"],
): Promise<void> {
  const told = [...new Set(personIds)].map((id) => [id, ...names].join(" "));
  if (told.length > 0) {
    await handle.execute(
      sql`select pg_notify(${EVENTS_CHANNEL}, told) from unnest(array[${sql.join(
        told.map((one) => sql`${one}`),
        sql`, `,
      )}]::text[]) as told`,
    );
  }
}

/** What a person's own windows are told of apart from the feed. */
export type OwnChange = "me" | "tokens" | "plugins";

/** Tells the windows that show an agent account that what its page says of it changed: how it stands, its sessions, what was sent to it. */
export async function tellAgent(
  handle: Pick<Transaction, "execute">,
  accountId: string,
): Promise<void> {
  await handle.execute(sql`select pg_notify(${EVENTS_CHANNEL}, ${`agent:${accountId}`})`);
}

/** Tells the windows that show a plugin that it said something: the plugin's events are no board's. */
export async function tellPlugin(tx: Pick<Transaction, "execute">, key: string): Promise<void> {
  await tx.execute(sql`select pg_notify(${EVENTS_CHANNEL}, ${`plugin:${key}`})`);
}
