import { EVENT_KINDS, type EventKind, type RestEventData } from "@skillcdn/console/api";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { pluginEventReadableBy, workspaceEventReadableBy } from "../../auth/policy.js";
import { ProjectArchivedError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { events, projects } from "../schema.js";
import { holdEventOrder, maybeShort, settledEnd } from "./event-order.js";
import { actors, type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";

// Everything that happened to the board, written in the same transaction as the change it
// records, and told to every process of the deployment through the database itself.

/** The PostgreSQL channel a process listens on to learn that the feed has grown. */
export const EVENTS_CHANNEL = "console_events";

/** Who makes a change: a person, and the agent they act as when they act with a token. */
export interface Actor {
  readonly id: string;
  /** What the agent calls itself, when the person acts through one; nothing when they act themselves. */
  readonly agent?: string | undefined;
  /** The plugin the change goes through (ADR-0052), by key, when one does: the event names it. */
  readonly plugin?: string | undefined;
  /** The plugin that acted for the person (ADR-0072), by key, when one did: the event says they acted through it. */
  readonly via?: string | undefined;
  /**
   * Said where the plugin acts of its own accord, in a job, a hook or as itself to another, and
   * for nobody: `id` is then the administrator who enabled it, under whom the act is recorded
   * and who does nothing by it, so nobody asks whether they are in (ADR-0352).
   */
  readonly itself?: true | undefined;
}

/** Where a change on the board belongs: the workspace, and the project within it. */
export interface Scope {
  readonly workspaceId: string;
  readonly projectId: string;
}

/**
 * What a read of the feed is narrowed to: the events of one project, or the workspace's own
 * (`projectId: null`, the ones about no project); and, within a project, those about one
 * task, one run, one decision or one document.
 */
export interface EventScope {
  readonly workspaceId: string;
  readonly projectId: string | null;
  readonly taskId?: string | undefined;
  readonly runId?: string | undefined;
  readonly decisionId?: string | undefined;
  readonly documentId?: string | undefined;
  readonly goalId?: string | undefined;
  /** Within a workspace: the events one plugin caused, by its key, whichever project they are in. */
  readonly plugin?: string | undefined;
  /**
   * Who reads the workspace's own events, of which some are an administrator's alone
   * (`workspaceEventReadableBy`), and a plugin's are among them: a plugin with no board project
   * leaves its events in no project, and a member reads of them only what the policy lets them
   * read of that plugin's events (`pluginEventReadableBy`, ADR-0128), their own doing and the
   * console's word of the plugin, never who else ran what with which arguments. Unset, every
   * event of the scope is read.
   */
  readonly readBy?: PersonRecord | undefined;
}

/** The kinds that are a plugin's, which a reader of the workspace's own events reads as the policy says. */
const PLUGIN_EVENT_KINDS: readonly EventKind[] = EVENT_KINDS.filter((kind) =>
  kind.startsWith("plugin."),
);

export interface EventRecord {
  readonly id: number;
  readonly workspaceId: string;
  readonly projectId: string | undefined;
  readonly kind: EventKind;
  readonly actor: PersonRecord | undefined;
  /** The agent the actor acted as, when they did through one. */
  readonly agent: string | undefined;
  readonly taskId: string | undefined;
  readonly decisionId: string | undefined;
  readonly runId: string | undefined;
  readonly documentId: string | undefined;
  readonly goalId: string | undefined;
  /** The plugin that caused it, by key (ADR-0052); none for the console's own doing. */
  readonly plugin: string | undefined;
  /** The plugin the actor acted through (ADR-0072), when one acted for them. */
  readonly via?: string | undefined;
  readonly data: RestEventData;
  readonly createdAt: Date;
}

/**
 * Refuses a change in a project that is archived (ADR-0193), in the transaction that makes it,
 * which then makes nothing. Every change of a project tells the board, so this is where the
 * rule holds whichever way the change came: a route, a plugin, another process. Three things
 * pass: the archiving and the restoring themselves; what the console does of its own accord with
 * nobody acting, a run it ends unheard or a task it puts away by its days, which keeps the
 * record true of a project nobody can report in; and what is said of a plugin (`plugin.*`),
 * which is a record of the workspace's install kept in the project that is the plugin's board
 * and no change of that project: refused, a new image could not bring the plugin's records on,
 * a failing job or hook could not be said to fail, and an administrator could not turn the
 * plugin off. What a plugin does on the board is a change, and is refused as anyone's is.
 *
 * The project's row is read with a lock that the archiving's own cannot be held beside, so a
 * change under way while a project is archived waits for the archiving and is then refused, and
 * an archiving waits for the changes that came before it: without the lock the change read the
 * project as in use and was written into an archived one.
 */
async function refuseInArchived(
  tx: Transaction,
  event: {
    readonly projectId?: string | undefined;
    readonly kind: EventKind;
    readonly actor: Actor | undefined;
    readonly plugin?: string | undefined;
    readonly data: RestEventData;
  },
): Promise<void> {
  if (
    event.projectId === undefined ||
    (event.kind === "project.updated" && event.data.archived !== undefined) ||
    (event.actor === undefined && event.plugin === undefined) ||
    event.kind.startsWith("plugin.")
  ) {
    return;
  }
  const [project] = await tx
    .select({ archivedAt: projects.archivedAt })
    .from(projects)
    .where(eq(projects.id, event.projectId))
    .limit(1)
    .for("key share");
  if (project !== undefined && project.archivedAt !== null) {
    throw new ProjectArchivedError();
  }
}

/**
 * Appends an event, inside the transaction that makes the change, so that nothing is recorded
 * that did not happen and nothing happens unrecorded; and nudges whoever listens, which the
 * database delivers when the transaction commits and not before. The one place an event of the
 * console is inserted: it holds the feed's order (ADR-0125) from before the event is numbered to
 * the end of the transaction, so that no reader by number passes over it. A change in a project
 * that is archived is refused here, before the order is held (ADR-0193). So is one by a member
 * who is out, by whom nothing happens any more (ADR-0352): whoever sent a request was decided
 * before its body was read, and every change of the board comes through here. What a plugin does
 * of its own accord goes on whoever enabled it is out or not, since they do nothing by it; and
 * a change of whether its own actor is in was asked about before it was made, and says so.
 */
export async function recordEvent(tx: Transaction, event: NewEvent): Promise<number> {
  if (event.actor !== undefined && event.actor.itself !== true && event.asked !== true) {
    await stillIn(tx, event.actor.id);
  }
  await refuseInArchived(tx, event);
  const id = await append(tx, [event]);
  if (id === undefined) {
    throw new Error("event insert returned no row");
  }
  return id;
}

/** An event as it is written. */
interface NewEvent {
  readonly workspaceId: string;
  /** The project it happened in; left out for what happened to the workspace itself. */
  readonly projectId?: string | undefined;
  readonly kind: EventKind;
  /** Who did it; nobody for the console itself. */
  readonly actor: Actor | undefined;
  readonly taskId?: string | undefined;
  readonly decisionId?: string | undefined;
  readonly runId?: string | undefined;
  readonly documentId?: string | undefined;
  readonly goalId?: string | undefined;
  /** The plugin that caused it, by key, where one did. */
  readonly plugin?: string | undefined;
  /** Whether the writer asked already that the actor is in, before it changed that itself. */
  readonly asked?: true | undefined;
  readonly data: RestEventData;
  readonly now: Date;
}

/**
 * The same for many events of one change that the console makes of its own accord, in the order
 * they are given, by one statement for hundreds of them: whoever waits for a row the change holds,
 * or writes an event meanwhile, waits for the whole of it and is refused after a few seconds. By
 * nobody and by no plugin, so that there is nobody to ask about and no project refuses it.
 */
export async function recordOwnEvents(
  tx: Transaction,
  many: readonly Omit<NewEvent, "actor" | "plugin" | "asked">[],
): Promise<void> {
  for (let at = 0; at < many.length; at += EVENTS_AT_ONCE) {
    await append(
      tx,
      many.slice(at, at + EVENTS_AT_ONCE).map((event) => ({ ...event, actor: undefined })),
    );
  }
}

/** How many events one statement writes: a statement takes 65,535 values, and an event is fourteen. */
const EVENTS_AT_ONCE = 500;

/** For this file only: writes what was asked about, and answers the last one's number. */
async function append(tx: Transaction, many: readonly NewEvent[]): Promise<number | undefined> {
  await holdEventOrder(tx, "console");
  const rows = await tx
    .insert(events)
    .values(
      many.map((event) => ({
        workspaceId: event.workspaceId,
        projectId: event.projectId ?? null,
        kind: event.kind,
        actorId: event.actor?.id ?? null,
        agent: event.actor?.agent ?? null,
        taskId: event.taskId ?? null,
        decisionId: event.decisionId ?? null,
        runId: event.runId ?? null,
        documentId: event.documentId ?? null,
        goalId: event.goalId ?? null,
        plugin: event.plugin ?? event.actor?.plugin ?? null,
        via: event.actor?.via ?? null,
        data: event.data,
        createdAt: event.now,
      })),
    )
    .returning({ id: events.id });
  // The payload says nothing: a listener asks for what is after the last number it saw.
  await tx.execute(sql`select pg_notify(${EVENTS_CHANNEL}, '')`);
  return rows.at(-1)?.id;
}

/**
 * Where a read of the feed by number ends (ADR-0125): the settled end the caller looked up,
 * for one that reads more than once from one look, else the feed's as it stands now; and the
 * beginning for a process that never saw the feed settle while a writer is under way, which
 * reads nothing and asks again. No read by number goes without it.
 */
async function endOf(database: Database, through: number | undefined): Promise<number> {
  return through ?? (await settledEnd(database, "console")) ?? 0;
}

/** For this file only: the select every read of the feed shares. */
function selectEvents(database: Database) {
  // Built per read: this module and the people's import each other, so nothing of theirs is called while the modules load.
  return drizzleOf(database)
    .select({
      id: events.id,
      workspaceId: events.workspaceId,
      projectId: events.projectId,
      kind: events.kind,
      agent: events.agent,
      taskId: events.taskId,
      decisionId: events.decisionId,
      runId: events.runId,
      documentId: events.documentId,
      goalId: events.goalId,
      plugin: events.plugin,
      via: events.via,
      data: events.data,
      createdAt: events.createdAt,
      actor: personColumns(actors),
    })
    .from(events)
    .leftJoin(actors, eq(actors.id, events.actorId));
}

type EventRow = Awaited<ReturnType<typeof selectEvents>>[number];

/** The events of one scope: the workspace's own, or a project's, narrowed to one subject when asked. */
function within(scope: EventScope) {
  return and(
    eq(events.workspaceId, scope.workspaceId),
    // What the console told a member is theirs, and is read where they are told (ADR-0404).
    ne(events.kind, "workspace.notified"),
    scope.projectId === null ? isNull(events.projectId) : eq(events.projectId, scope.projectId),
    scope.taskId === undefined ? undefined : eq(events.taskId, scope.taskId),
    scope.runId === undefined ? undefined : eq(events.runId, scope.runId),
    scope.decisionId === undefined ? undefined : eq(events.decisionId, scope.decisionId),
    scope.documentId === undefined ? undefined : eq(events.documentId, scope.documentId),
    scope.goalId === undefined ? undefined : eq(events.goalId, scope.goalId),
    scope.plugin === undefined ? undefined : eq(events.plugin, scope.plugin),
    scope.readBy === undefined
      ? undefined
      : and(
          workspaceEventReadableBy(scope.readBy),
          or(notInArray(events.kind, [...PLUGIN_EVENT_KINDS]), pluginEventReadableBy(scope.readBy)),
        ),
  );
}

function toEvent(row: EventRow): EventRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId ?? undefined,
    kind: row.kind as EventKind,
    actor: row.actor === null ? undefined : toPerson(row.actor),
    agent: row.agent ?? undefined,
    taskId: row.taskId ?? undefined,
    decisionId: row.decisionId ?? undefined,
    runId: row.runId ?? undefined,
    documentId: row.documentId ?? undefined,
    goalId: row.goalId ?? undefined,
    plugin: row.plugin ?? undefined,
    via: row.via ?? undefined,
    data: row.data,
    createdAt: row.createdAt,
  };
}

/**
 * What happened within `scope` after event number `after` and up to the feed's settled end
 * (`through`, or as it stands), oldest first, at most `limit` of it, and whether there is more
 * within that end. `0` is the beginning. Whoever comes back with the last number they were given
 * has passed over nothing: an event numbered below it that commits later is beyond the end
 * until it has (ADR-0125).
 */
export async function listEventsAfter(
  database: Database,
  scope: EventScope,
  after: number,
  limit: number,
  through?: number,
): Promise<{ readonly items: EventRecord[]; readonly more: boolean }> {
  const end = await endOf(database, through);
  const rows = await selectEvents(database)
    .where(and(within(scope), gt(events.id, after), lte(events.id, end)))
    .orderBy(asc(events.id))
    .limit(limit + 1);
  return { items: rows.slice(0, limit).map(toEvent), more: rows.length > limit };
}

/**
 * Every event of the workspace after number `after` and up to the feed's settled end
 * (`through`, or as it stands), whichever project it is in, oldest first: the stream the
 * board's wakes and the plugins' dispatcher read.
 */
export async function listAllEventsAfter(
  database: Database,
  workspaceId: string,
  after: number,
  limit: number,
  through?: number,
  kind?: EventKind,
): Promise<EventRecord[]> {
  const end = await endOf(database, through);
  const rows = await selectEvents(database)
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        gt(events.id, after),
        lte(events.id, end),
        kind === undefined ? undefined : eq(events.kind, kind),
      ),
    )
    .orderBy(asc(events.id))
    .limit(limit);
  return rows.map(toEvent);
}

/** Some events of the workspace by their numbers: what a member's notifications are of. */
export async function listEventsByIds(
  database: Database,
  workspaceId: string,
  ids: readonly number[],
): Promise<Map<number, EventRecord>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await selectEvents(database).where(
    and(eq(events.workspaceId, workspaceId), inArray(events.id, [...ids])),
  );
  return new Map(rows.map((row) => [row.id, toEvent(row)]));
}

/**
 * The newest `limit` events within `scope` up to the feed's settled end, oldest first, and
 * whether there are earlier ones: how a page shows the feed as it stands without reading it
 * from the beginning, which on a board with a long history was a round trip per hundred events.
 * The page's stream goes on from the last number it is given here, so that number is never
 * beyond the end. Of one thing's events, a task's, a run's, a decision's, a document's or a
 * goal's, also how many there are up to that end, this page and the earlier ones: what a page
 * that reads them a page at a time says is left (ADR-0275). The project's feed read whole is
 * counted by nobody: the page that shows it holds its newest and grows by no press.
 */
export async function listLatestEvents(
  database: Database,
  scope: EventScope,
  limit: number,
  through?: number,
): Promise<{
  readonly items: EventRecord[];
  readonly more: boolean;
  readonly total: number | undefined;
}> {
  const end = await endOf(database, through);
  const where = and(within(scope), lte(events.id, end));
  const one = scope.taskId ?? scope.runId ?? scope.decisionId ?? scope.documentId ?? scope.goalId;
  const [rows, total] = await Promise.all([
    selectEvents(database)
      .where(where)
      .orderBy(desc(events.id))
      .limit(limit + 1),
    one === undefined
      ? undefined
      : drizzleOf(database)
          .select({ total: count() })
          .from(events)
          .where(where)
          .then(([row]) => row?.total ?? 0),
  ]);
  return {
    items: rows.slice(0, limit).reverse().map(toEvent),
    more: rows.length > limit,
    total,
  };
}

/**
 * Whether something happened in `scope` that a read up to `through`, the settled end, does not
 * say: it is committed, and a change numbered before it may still be under way (ADR-0125). The
 * database is asked only where the end may be short, which is seldom.
 */
export async function happenedBeyond(
  database: Database,
  scope: EventScope,
  through: number,
): Promise<boolean> {
  if (!maybeShort(database, "console", through)) {
    return false;
  }
  const [row] = await drizzleOf(database)
    .select({ id: events.id })
    .from(events)
    .where(and(within(scope), gt(events.id, through)))
    .limit(1);
  return row !== undefined;
}

/** The number of the newest event of `scope` up to `through`, or `0` where nothing has happened in it yet. */
export async function latestEventOf(
  database: Database,
  scope: EventScope,
  through: number,
): Promise<number> {
  const [row] = await drizzleOf(database)
    .select({ latest: sql<number | string | null>`max(${events.id})` })
    .from(events)
    .where(and(within(scope), lte(events.id, through)));
  return Number(row?.latest ?? 0);
}

/**
 * The number of the workspace's newest event within the feed's settled end, or `0` when nothing
 * has happened yet: where whoever waits for what happens next begins, so that an event numbered
 * before it and committed after is theirs to hear of.
 */
export async function latestEventId(database: Database, workspaceId: string): Promise<number> {
  const end = await endOf(database, undefined);
  const [row] = await drizzleOf(database)
    .select({ latest: sql<number | string | null>`max(${events.id})` })
    .from(events)
    .where(and(eq(events.workspaceId, workspaceId), lte(events.id, end)));
  return Number(row?.latest ?? 0);
}

/**
 * The newest events one plugin caused in the workspace that `reader` may read, whichever project
 * they are in, newest first, a page at a time: what a plugin's settings page and
 * `GET /api/v1/plugins/<key>/events` show; of one kind where one is named, so that its failures
 * are read without the commands between them. Who reads which is the policy's
 * (`pluginEventReadableBy`), asked in the query itself: an event the reader may not read takes
 * no place in a page, and `more` counts none.
 */
export async function listEventsOfPlugin(
  database: Database,
  workspaceId: string,
  plugin: string,
  reader: PersonRecord,
  page: { readonly limit: number; readonly offset: number; readonly kind?: string | undefined },
): Promise<{ readonly items: EventRecord[]; readonly more: boolean }> {
  const rows = await selectEvents(database)
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        eq(events.plugin, plugin),
        page.kind === undefined ? undefined : eq(events.kind, page.kind),
        pluginEventReadableBy(reader),
      ),
    )
    .orderBy(desc(events.id))
    .limit(page.limit + 1)
    .offset(page.offset);
  return { items: rows.slice(0, page.limit).map(toEvent), more: rows.length > page.limit };
}
