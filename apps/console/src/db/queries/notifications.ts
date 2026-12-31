import {
  type ChosenNotifications,
  COUNT_LIMIT,
  type NotificationKind,
  type TaskFollowState,
} from "@skillcdn/console/api";
import type { PluginHookTold } from "@skillcdn/console/plugin";
import { and, count, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  configuresWorkspace,
  decisionReachableBy,
  decisionToldAbove,
  mayWorkIn,
  ofProjectInUse,
  projectVisibleTo,
  supervises,
} from "../../auth/policy.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  decisions,
  events,
  notifications,
  people,
  pluginInstalls,
  projects,
  taskFollows,
  workspaces,
} from "../schema.js";
import { tellPeople } from "./changes.js";
import { isErased, type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";

// What a member is told of what happens on the board (ADR-0157): the notifications the worker
// makes as it reads the feed, what a member made of one task for themselves, and what they
// chose to be told of. A notification is read by its member alone, and only while they may
// still see the thing it is of: whoever was taken off a private project reads nothing of what
// happened in it, told of it or not.

/** A notification as its row says. */
export interface NotificationRecord {
  readonly id: string;
  readonly personId: string;
  readonly eventId: number;
  readonly kind: NotificationKind;
  readonly followed: boolean;
  readonly woken: boolean;
  readonly projectId: string | undefined;
  readonly createdAt: Date;
  readonly readAt: Date | undefined;
}

type NotificationRow = typeof notifications.$inferSelect;

const toNotification = (row: NotificationRow): NotificationRecord => ({
  id: row.id,
  personId: row.personId,
  eventId: row.eventId,
  kind: row.kind,
  followed: row.followed,
  woken: row.woken,
  projectId: row.projectId ?? undefined,
  createdAt: row.createdAt,
  readAt: row.readAt ?? undefined,
});

/** A member a notification may be made for, with what they chose to be told of. */
export interface MemberToTell {
  readonly person: PersonRecord;
  readonly chosen: ChosenNotifications | undefined;
}

/** The members a notification is looked for among: the policy's conditions read `people` themselves. */
const told = alias(people, "told");

/**
 * Those of some members who may be told of a thing: the ones that are in, and, of a thing in a
 * project, those who may still work in it, as a worker of a task in it must (ADR-0035): a
 * notification names the task, and whoever was taken off a private project is told nothing of
 * what is in it. Each with what they chose to be told of.
 */
export async function membersToTell(
  database: Database,
  workspaceId: string,
  ids: readonly string[],
  projectId?: string,
): Promise<MemberToTell[]> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) {
    return [];
  }
  const rows = await drizzleOf(database)
    .select({ person: personColumns(told), chosen: told.notifications })
    .from(told)
    .where(
      and(
        eq(told.workspaceId, workspaceId),
        eq(told.status, "active"),
        inArray(told.id, wanted),
        projectId === undefined ? undefined : mayWorkIn(projectId, told.id),
      ),
    );
  return rows.map((row) => ({ person: toPerson(row.person), chosen: row.chosen ?? undefined }));
}

/** What each of the members who chose something of a task chose: its notifications on (`following`), or off (`muted`). */
export async function followsOfTask(
  database: Database,
  taskId: string,
): Promise<Map<string, TaskFollowState>> {
  const rows = await drizzleOf(database)
    .select({ personId: taskFollows.personId, state: taskFollows.state })
    .from(taskFollows)
    .where(eq(taskFollows.taskId, taskId));
  return new Map(rows.map((row) => [row.personId, row.state]));
}

/** What one member chose of a task: its notifications on, off, or nothing where they left it as their settings have it. */
export async function followOf(
  database: Database,
  taskId: string,
  personId: string,
): Promise<TaskFollowState | undefined> {
  const [row] = await drizzleOf(database)
    .select({ state: taskFollows.state })
    .from(taskFollows)
    .where(and(eq(taskFollows.taskId, taskId), eq(taskFollows.personId, personId)))
    .limit(1);
  return row?.state;
}

/** Keeps what a member chose of a task, or takes it back with nothing. */
export async function setFollow(
  database: Database,
  input: {
    readonly taskId: string;
    readonly personId: string;
    readonly state: TaskFollowState | undefined;
    readonly now: Date;
  },
): Promise<void> {
  const { taskId, personId, state, now } = input;
  if (state === undefined) {
    await drizzleOf(database)
      .delete(taskFollows)
      .where(and(eq(taskFollows.taskId, taskId), eq(taskFollows.personId, personId)));
    return;
  }
  await drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, personId);
    await tx
      .insert(taskFollows)
      .values({ taskId, personId, state, updatedAt: now })
      .onConflictDoUpdate({
        target: [taskFollows.taskId, taskFollows.personId],
        set: { state, updatedAt: now },
      });
  });
}

/** What a notification is made of. */
export interface NotificationToMake {
  readonly workspaceId: string;
  readonly personId: string;
  readonly eventId: number;
  readonly kind: NotificationKind;
  readonly followed: boolean;
  /** Whether the console tells the member itself, by a wake of its agent account. */
  readonly woken: boolean;
  readonly projectId: string | undefined;
  readonly taskId: string | undefined;
  readonly decisionId: string | undefined;
  /** Whom it is about: an agent account, for one of how it stands, or the member themselves, for one of a token of theirs. */
  readonly aboutId: string | undefined;
  readonly createdAt: Date;
}

/**
 * Makes a notification, once for a member and an event: whether it was made, false where the
 * member was told of that event already, by a pass that ended before it kept its place, or was
 * erased since the pass read whom to tell (ADR-0352).
 */
export async function makeNotification(
  tx: Transaction,
  input: NotificationToMake,
): Promise<boolean> {
  if (await isErased(tx, input.personId)) {
    return false;
  }
  const made = await tx
    .insert(notifications)
    .values({
      workspaceId: input.workspaceId,
      personId: input.personId,
      eventId: input.eventId,
      kind: input.kind,
      followed: input.followed,
      woken: input.woken,
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
      decisionId: input.decisionId ?? null,
      aboutId: input.aboutId ?? null,
      createdAt: input.createdAt,
      // What the console told the member itself, by a wake, is read as it is made.
      readAt: input.woken ? input.createdAt : null,
    })
    .onConflictDoNothing()
    .returning({ id: notifications.id });
  if (made.length > 0 && !input.woken) {
    await tellPeople(tx, [input.personId]);
  }
  return made.length > 0;
}

/**
 * On a `notifications` row: whether `person` may still read what it is of. A decision reaches
 * whom it reaches wherever it is (ADR-0068), and one an account under them asked of nobody is
 * read by whoever may see its project; anything else of a project is read by whoever may
 * see the project; how an agent account stands by whoever supervises it, and by itself; that a token of theirs ends by its holder; how the
 * workspace stands and who came in (ADR-0404) by an administrator; that notes wait on the skills (ADR-0178) by whoever keeps
 * them; and a plugin's notice (ADR-0337) while the plugin is on.
 */
function stillSeenBy(person: PersonRecord) {
  const administrator = configuresWorkspace(person) ? sql`true` : sql`false`;
  return sql`(case
    when ${notifications.decisionId} is not null and ${notifications.kind} = 'agent' then exists (select 1 from ${decisions} where ${decisions.id} = ${notifications.decisionId} and ${decisionToldAbove(person)})
    when ${notifications.decisionId} is not null then exists (select 1 from ${decisions} where ${decisions.id} = ${notifications.decisionId} and ${decisionReachableBy(person)})
    when ${notifications.projectId} is not null then exists (select 1 from ${projects} where ${projects.id} = ${notifications.projectId} and ${projectVisibleTo(person)})
    when ${notifications.aboutId} is not null then ${notifications.aboutId} = ${person.id} or exists (select 1 from ${people} where ${people.id} = ${notifications.aboutId} and ${supervises(person)})
    when ${notifications.kind} in ('workspace', 'joined') then ${administrator}
    when ${notifications.kind} = 'skills' then exists (select 1 from ${workspaces} where ${workspaces.id} = ${notifications.workspaceId} and ${workspaces.packKeeperId} = ${person.id})
    when ${notifications.kind} = 'plugin' then exists (
      select 1 from ${events} join ${pluginInstalls}
        on ${pluginInstalls.workspaceId} = ${events.workspaceId} and ${pluginInstalls.key} = ${events.plugin}
      where ${events.id} = ${notifications.eventId} and ${pluginInstalls.state} = 'enabled')
    else false end)`;
}

/** On a `notifications` row: whether `person` may still read it, whoever's row it is. */
const readable = (person: PersonRecord) =>
  and(stillSeenBy(person), ofProjectInUse(notifications.projectId));

/**
 * The notifications of one member that they may still read, those of an archived project left
 * out (ADR-0193): they are of work nobody does now, and are theirs again once it is restored.
 */
const of = (person: PersonRecord) =>
  and(
    eq(notifications.personId, person.id),
    eq(notifications.workspaceId, person.workspaceId),
    readable(person),
  );

/**
 * A page of a member's notifications, the newest first, whether there is more, and how many
 * they have, every page of it, counted up to `COUNT_LIMIT`, which reads as that many or more
 * (ADR-0275); with `unread`, those they have not read alone.
 */
export async function listNotificationsFor(
  database: Database,
  person: PersonRecord,
  page: { readonly unread: boolean; readonly limit: number; readonly offset: number },
): Promise<{
  readonly items: NotificationRecord[];
  readonly more: boolean;
  readonly total: number;
}> {
  const handle = drizzleOf(database);
  const where = and(of(person), page.unread ? isNull(notifications.readAt) : undefined);
  // Counted among those they may still read, newest first, up to one past the limit, as the
  // listing reads them (ADR-0279): the count stops where it passes the limit, and never says
  // more of what the member may no longer read.
  const readableNewest = handle
    .select({ one: sql`1` })
    .from(notifications)
    .where(where)
    .orderBy(desc(notifications.createdAt), desc(notifications.eventId))
    .limit(COUNT_LIMIT + 1)
    .as("readable");
  const [rows, [counted]] = await Promise.all([
    handle
      .select()
      .from(notifications)
      .where(where)
      .orderBy(desc(notifications.createdAt), desc(notifications.eventId))
      .limit(page.limit + 1)
      .offset(page.offset),
    handle.select({ kept: count() }).from(readableNewest),
  ]);
  return {
    items: rows.slice(0, page.limit).map(toNotification),
    more: rows.length > page.limit,
    total: Math.min(counted?.kept ?? 0, COUNT_LIMIT),
  };
}

/** How many notifications a member has not read, of those they may still read. */
export async function countUnreadNotifications(
  database: Database,
  person: PersonRecord,
): Promise<number> {
  const [row] = await drizzleOf(database)
    .select({ unread: sql<number | string>`count(*)` })
    .from(notifications)
    .where(and(of(person), isNull(notifications.readAt)));
  return Number(row?.unread ?? 0);
}

/**
 * Marks a member's notifications as read, those named or every one: how many were marked.
 * One that is another member's, read already, or of a thing they may no longer see is none of
 * them, so that what is counted as marked is what their list shows.
 */
export async function markNotificationsRead(
  database: Database,
  person: PersonRecord,
  which: { readonly ids: readonly string[] } | "all",
  now: Date,
): Promise<number> {
  const marked = await drizzleOf(database)
    .update(notifications)
    .set({ readAt: now })
    .where(
      and(
        of(person),
        isNull(notifications.readAt),
        which === "all" ? undefined : inArray(notifications.id, [...which.ids]),
      ),
    )
    .returning({ id: notifications.id });
  if (marked.length > 0) {
    await tellPeople(drizzleOf(database), [person.id]);
  }
  return marked.length;
}

/** Lets go of the notifications made before a moment: how many. The feed keeps what happened. */
export async function deleteNotificationsBefore(database: Database, before: Date): Promise<number> {
  const gone = await drizzleOf(database)
    .delete(notifications)
    .where(lt(notifications.createdAt, before))
    .returning({ id: notifications.id });
  return gone.length;
}

/** What a member chose to be told of, or nothing while they chose nothing. */
export async function chosenNotificationsOf(
  database: Database,
  personId: string,
): Promise<ChosenNotifications | undefined> {
  const [row] = await drizzleOf(database)
    .select({ chosen: people.notifications })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  return row?.chosen ?? undefined;
}

/**
 * Changes what a member chose to be told of: `change` is handed what they chose before and
 * answers what they choose now, or nothing for the defaults of what they are. The member's row
 * is held while it is read and written, so that two changes made at once, on a page and through
 * an agent say, are made one after the other and neither is lost. Theirs to say while they are in.
 */
export async function changeChosenNotifications(
  database: Database,
  personId: string,
  change: (before: ChosenNotifications | undefined) => ChosenNotifications | undefined,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .select({ chosen: people.notifications })
      .from(people)
      .where(eq(people.id, personId))
      .for("update");
    // Once the row is held: asked before, two changes at once would each wait for the other.
    await stillIn(tx, personId);
    await tx
      .update(people)
      .set({ notifications: change(row?.chosen ?? undefined) ?? null, updatedAt: now })
      .where(eq(people.id, personId));
  });
}

/**
 * Whom the console told of each of some events, and under which kind: what a plugin that
 * carries notifications elsewhere is handed with an event (ADR-0157), every member a
 * notification was made for, with whether the console woke them itself and whether they are
 * told because they turned the task on themselves. A member who turned the kind off has no
 * notification, but of such a task, and so is none of them; what a plugin sends of the rest is
 * the plugin's own setting to read.
 */
export async function notificationsOfEvents(
  database: Database,
  eventIds: readonly number[],
): Promise<Map<number, PluginHookTold[]>> {
  const found = new Map<number, PluginHookTold[]>();
  if (eventIds.length === 0) {
    return found;
  }
  const rows = await drizzleOf(database)
    .select({
      eventId: notifications.eventId,
      personId: notifications.personId,
      kind: notifications.kind,
      woken: notifications.woken,
      followed: notifications.followed,
    })
    .from(notifications)
    .where(inArray(notifications.eventId, [...eventIds]))
    .orderBy(notifications.eventId, notifications.personId);
  for (const row of rows) {
    const list = found.get(row.eventId) ?? [];
    list.push({
      personId: row.personId,
      kind: row.kind,
      woken: row.woken,
      followed: row.followed,
    });
    found.set(row.eventId, list);
  }
  return found;
}
