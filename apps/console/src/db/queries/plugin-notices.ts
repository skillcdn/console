import type { RestEventData } from "@skillcdn/console/api";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  events,
  type NoticeSaid,
  notifications,
  people,
  pluginInstalls,
  pluginNotices,
  workspaces,
} from "../schema.js";
import { tellPeople } from "./changes.js";
import { recordEvent } from "./events.js";
import type { PersonRecord } from "./people.js";

// The notices of the plugins (ADR-0337): which stand here, for everyone they are for or for some
// by name, and how each member stands to them. What a notice is and whom it is for are the
// manifest's, which the registry reads; these keep what was said and what was done. The plugin
// shows a notice and clears it, the member closes it, and the console tells of it, once for each
// occasion of it. What is kept of a member is of one occasion: a mark of another says nothing.

export type { NoticeSaid };

/** The occasion of a notice that was shown for none. */
export const NO_OCCASION = "";

/** A notice of a plugin, in a workspace. */
export interface NoticeRef {
  readonly workspaceId: string;
  readonly plugin: string;
  readonly notice: string;
}

/** How a member stands to a notice, as their row says. */
export interface NoticeStanding {
  readonly personId: string;
  readonly occasion: string;
  /** Since when it is shown to them by name, and what it says to them; none where it never was. */
  readonly shownAt: Date | null;
  readonly said: Omit<NoticeSaid, "occasion"> | null;
  readonly clearedAt: Date | null;
  readonly closedAt: Date | null;
  /** The event they were told by, for this occasion. */
  readonly toldEventId: number | null;
  /** When they were last told of the notice, whatever it was about. */
  readonly toldAt: Date | null;
}

const standingColumns = {
  personId: pluginNotices.personId,
  occasion: pluginNotices.occasion,
  shownAt: pluginNotices.shownAt,
  said: pluginNotices.said,
  clearedAt: pluginNotices.clearedAt,
  closedAt: pluginNotices.closedAt,
  toldEventId: pluginNotices.toldEventId,
  toldAt: pluginNotices.toldAt,
};

/** On a `plugin_notices` row: whether it is of this plugin. */
const ofPlugin = (ref: Omit<NoticeRef, "notice">) =>
  and(eq(pluginNotices.workspaceId, ref.workspaceId), eq(pluginNotices.pluginKey, ref.plugin));

/** On a `plugin_notices` row: whether it is of this notice. */
const ofNotice = (ref: NoticeRef) => and(ofPlugin(ref), eq(pluginNotices.notice, ref.notice));

/** Whether the time a notice was shown for is up. */
export const isPast = (said: Pick<NoticeSaid, "until"> | null, now: Date): boolean =>
  said?.until !== undefined && new Date(said.until) <= now;

/** What must hold of a notice for it to be taken back, as it stands when it is: nothing said, whatever stands. */
export interface NoticeOnly {
  /** It stands for this occasion. */
  readonly occasion?: string | undefined;
  /** Its time is up: whoever read so before may find that the plugin showed it anew since. */
  readonly past?: boolean | undefined;
}

const fits = (said: NoticeSaid, { occasion, past }: NoticeOnly, now: Date): boolean =>
  (occasion === undefined || said.occasion === occasion) && (past !== true || isPast(said, now));

/**
 * What a notice says to a member where it stands for them, and nothing where it does not: it was
 * cleared, they closed it, or its time is up. `everyone` is what it says to everyone, where it
 * stands for them all; else it stands for whom it was shown to by name.
 */
export function standsFor(
  everyone: NoticeSaid | undefined,
  row: NoticeStanding | undefined,
  now: Date,
): NoticeSaid | undefined {
  const said =
    everyone ??
    (row === undefined || row.shownAt === null
      ? undefined
      : { ...row.said, occasion: row.occasion });
  if (said === undefined || isPast(said, now)) {
    return undefined;
  }
  const over =
    row !== undefined &&
    row.occasion === said.occasion &&
    (row.clearedAt !== null || row.closedAt !== null);
  return over ? undefined : said;
}

/** How long a member is told nothing more of a notice after they were told of it: another occasion of it stands on their front page meanwhile, and is told once this is over, so that what breaks and mends all day long is not told each time. */
const TOLD_AGAIN_AFTER_MS = 3_600_000;

/** Whether a member is to be told of a notice: it stands for them, and they were told neither of this occasion of it nor of any within the hour. */
export function isToTell(
  everyone: NoticeSaid | undefined,
  row: NoticeStanding | undefined,
  now: Date,
): boolean {
  const said = standsFor(everyone, row, now);
  return (
    said !== undefined &&
    (row === undefined ||
      ((row.occasion !== said.occasion || row.toldEventId === null) &&
        (row.toldAt === null || now.getTime() - row.toldAt.getTime() >= TOLD_AGAIN_AFTER_MS)))
  );
}

/**
 * Holds the workspace and then the plugin's install, in the order whatever changes an install
 * takes them, so that what is written of its notices never comes after a purge took them, and
 * what stands for everyone stays what it is meanwhile: the install as it stands, or nothing where
 * the plugin is not installed any more.
 */
async function holdInstall(
  tx: Transaction,
  ref: Omit<NoticeRef, "notice">,
  how: "share" | "update",
) {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, ref.workspaceId))
    .for("key share");
  const [install] = await tx
    .select({ notices: pluginInstalls.notices, state: pluginInstalls.state })
    .from(pluginInstalls)
    .where(and(eq(pluginInstalls.workspaceId, ref.workspaceId), eq(pluginInstalls.key, ref.plugin)))
    .for(how);
  return install;
}

/** Whether a plugin says the same again, so that nothing changes. */
export const saysTheSame = (one: NoticeSaid | undefined, other: NoticeSaid | undefined): boolean =>
  one === other ||
  (one !== undefined &&
    other !== undefined &&
    one.occasion === other.occasion &&
    one.until === other.until &&
    sameValues(one.values ?? {}, other.values ?? {}));

const sameValues = (
  one: NonNullable<NoticeSaid["values"]>,
  other: NonNullable<NoticeSaid["values"]>,
): boolean =>
  Object.keys(one).length === Object.keys(other).length &&
  Object.entries(one).every(([name, value]) => other[name] === value);

/**
 * What some members were told of a notice by these events is read: it is over for them, or about
 * something else now. Their windows are told that the bell is not marked for it any more.
 */
async function readWhatTold(
  tx: Transaction,
  rows: readonly Pick<NoticeStanding, "personId" | "toldEventId">[],
  now: Date,
): Promise<void> {
  const told = rows.filter((row) => row.toldEventId !== null);
  if (told.length === 0) {
    return;
  }
  const read = await tx
    .update(notifications)
    .set({ readAt: now })
    .where(
      and(
        inArray(
          notifications.personId,
          told.map((row) => row.personId),
        ),
        inArray(notifications.eventId, [...new Set(told.map((row) => row.toldEventId ?? 0))]),
        isNull(notifications.readAt),
      ),
    )
    .returning({ personId: notifications.personId });
  await tellPeople(
    tx,
    read.map((row) => row.personId),
  );
}

/**
 * Says what a notice says to everyone it is for, or, with nothing, that it stands for them no
 * more, where what stands is `only` that; said again as it stands, nothing changes. What told
 * anyone of the occasion before is read. `audience` is whom it is for, whose front page is
 * another now.
 */
export async function setNoticeForAll(
  database: Database,
  ref: NoticeRef,
  said: NoticeSaid | undefined,
  audience: readonly string[],
  now: Date,
  only: NoticeOnly = {},
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const before = (await holdInstall(tx, ref, "update"))?.notices;
    if (before === undefined || saysTheSame(before[ref.notice], said)) {
      return;
    }
    const { [ref.notice]: was, ...others } = before;
    if (was !== undefined && !fits(was, only, now)) {
      return;
    }
    await tx
      .update(pluginInstalls)
      .set({
        notices: said === undefined ? others : { ...others, [ref.notice]: said },
        updatedAt: now,
      })
      .where(
        and(eq(pluginInstalls.workspaceId, ref.workspaceId), eq(pluginInstalls.key, ref.plugin)),
      );
    if (was !== undefined && was.occasion !== said?.occasion) {
      await readWhatTold(
        tx,
        await tx
          .select({ personId: pluginNotices.personId, toldEventId: pluginNotices.toldEventId })
          .from(pluginNotices)
          .where(
            and(
              ofNotice(ref),
              eq(pluginNotices.occasion, was.occasion),
              isNotNull(pluginNotices.toldEventId),
            ),
          ),
        now,
      );
    }
    await tellPeople(tx, audience, ["plugins"]);
  });
}

/** Those of some people who are of the workspace, in one order whoever writes of them, so that two that write of the same people wait for each other. */
async function peopleHere(
  tx: Transaction,
  workspaceId: string,
  personIds: readonly string[],
): Promise<string[]> {
  const rows = await tx
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), inArray(people.id, [...personIds])))
    .orderBy(asc(people.id));
  return rows.map((row) => row.id);
}

/** How those of some members who have a row stand, their rows held, in the order they are written in. */
const holdRows = (
  tx: Transaction,
  ref: NoticeRef,
  personIds: readonly string[] | undefined,
): Promise<NoticeStanding[]> =>
  tx
    .select(standingColumns)
    .from(pluginNotices)
    .where(
      and(
        ofNotice(ref),
        personIds === undefined ? undefined : inArray(pluginNotices.personId, [...personIds]),
      ),
    )
    .orderBy(asc(pluginNotices.personId))
    .for("update");

/** In an upsert of a `plugin_notices` row: a mark of it, kept while the occasion stays what it was and none for another. */
const whileSame = (column: SQL | (typeof pluginNotices)[keyof typeof standingColumns]): SQL =>
  sql`case when ${pluginNotices.occasion} = excluded.occasion then ${column} end`;

const noticeKey = [
  pluginNotices.workspaceId,
  pluginNotices.pluginKey,
  pluginNotices.notice,
  pluginNotices.personId,
];

/**
 * Shows a notice to some members by name, an id of nobody of the workspace passed over. Shown
 * again for the same occasion it says what it says now, whoever closed it stays without it and
 * nobody is told twice; for another occasion it is a notice they never saw.
 */
export async function showNoticeTo(
  database: Database,
  ref: NoticeRef,
  personIds: readonly string[],
  { occasion, ...said }: NoticeSaid,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    if ((await holdInstall(tx, ref, "share")) === undefined) {
      return;
    }
    const here = await peopleHere(tx, ref.workspaceId, personIds);
    const rows = new Map((await holdRows(tx, ref, here)).map((row) => [row.personId, row]));
    const changed = here.filter((id) => {
      const row = rows.get(id);
      return (
        row === undefined ||
        row.shownAt === null ||
        row.clearedAt !== null ||
        !saysTheSame({ ...row.said, occasion: row.occasion }, { ...said, occasion })
      );
    });
    if (changed.length === 0) {
      return;
    }
    await tx
      .insert(pluginNotices)
      .values(
        changed.map((personId) => ({
          workspaceId: ref.workspaceId,
          pluginKey: ref.plugin,
          notice: ref.notice,
          personId,
          occasion,
          shownAt: now,
          said,
        })),
      )
      .onConflictDoUpdate({
        target: noticeKey,
        set: {
          occasion,
          shownAt: now,
          said,
          clearedAt: null,
          closedAt: whileSame(pluginNotices.closedAt),
          toldEventId: whileSame(pluginNotices.toldEventId),
        },
      });
    await readWhatTold(
      tx,
      changed.flatMap((id) => {
        const row = rows.get(id);
        return row === undefined || row.occasion === occasion ? [] : [row];
      }),
      now,
    );
    await tellPeople(tx, changed, ["plugins"]);
  });
}

/**
 * Takes a notice back from members it was shown to by name: from those named, or, with nobody,
 * from everyone it stands for so, where what stands for them is `only` that. With `closedAt`, as
 * the member themselves closes it.
 */
export async function takeNoticeBack(
  database: Database,
  ref: NoticeRef,
  personIds: readonly string[] | undefined,
  how: "clearedAt" | "closedAt",
  only: NoticeOnly,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    if ((await holdInstall(tx, ref, "share")) === undefined) {
      return;
    }
    const standing = (await holdRows(tx, ref, personIds)).filter(
      (row) =>
        row.shownAt !== null &&
        row[how] === null &&
        fits({ ...row.said, occasion: row.occasion }, only, now),
    );
    if (standing.length === 0) {
      return;
    }
    const persons = standing.map((row) => row.personId);
    await tx
      .update(pluginNotices)
      .set({ [how]: now })
      .where(and(ofNotice(ref), inArray(pluginNotices.personId, persons)));
    await readWhatTold(tx, standing, now);
    await tellPeople(tx, persons, ["plugins"]);
  });
}

/**
 * A notice for everyone is over for some members: they did what it asks, as the plugin says
 * (`clearedAt`), or closed it (`closedAt`), which one does of what stands alone. It is of the
 * occasion that stands. One named that is not that one changes nothing: a member's row is of one
 * occasion, and what it says of the one they are shown is not lost for another. Where none
 * stands, what the plugin says is of the one it names, so that it says who did a thing before it
 * shows it, and of the last there was where it names none: what they closed stays closed.
 */
export async function settleNotice(
  database: Database,
  ref: NoticeRef,
  personIds: readonly string[],
  how: "clearedAt" | "closedAt",
  occasion: string | undefined,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const install = await holdInstall(tx, ref, "share");
    if (install === undefined) {
      return;
    }
    const said = install.notices[ref.notice];
    // One closes what they were shown, its time up by now or not; to the plugin that is over.
    const past = how === "clearedAt" && said !== undefined && isPast(said, now);
    const standing = past ? undefined : said?.occasion;
    if (standing === undefined ? how === "closedAt" : (occasion ?? standing) !== standing) {
      return;
    }
    const here = await peopleHere(tx, ref.workspaceId, personIds);
    const rows = new Map((await holdRows(tx, ref, here)).map((row) => [row.personId, row]));
    // One whose time is up is the last that anybody was shown, whatever row a member has.
    const occasionOf = (id: string) =>
      occasion ?? said?.occasion ?? rows.get(id)?.occasion ?? NO_OCCASION;
    const changed = here.filter((id) => {
      const row = rows.get(id);
      return row === undefined || row.occasion !== occasionOf(id) || row[how] === null;
    });
    if (changed.length === 0) {
      return;
    }
    const other = how === "clearedAt" ? "closedAt" : "clearedAt";
    await tx
      .insert(pluginNotices)
      .values(
        changed.map((personId) => ({
          workspaceId: ref.workspaceId,
          pluginKey: ref.plugin,
          notice: ref.notice,
          personId,
          occasion: occasionOf(personId),
          [how]: now,
        })),
      )
      .onConflictDoUpdate({
        target: noticeKey,
        set: {
          occasion: sql`excluded.occasion`,
          [how]: now,
          [other]: whileSame(pluginNotices[other]),
          toldEventId: whileSame(pluginNotices.toldEventId),
        },
      });
    await readWhatTold(
      tx,
      changed.flatMap((id) => rows.get(id) ?? []),
      now,
    );
    await tellPeople(tx, changed, ["plugins"]);
  });
}

/** A notice for everyone that was cleared for these members stands for them again; that they closed it, or were told, stands. */
export async function unsettleNotice(
  database: Database,
  ref: NoticeRef,
  personIds: readonly string[],
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    // Held in the order they are written in, so that whoever writes of the same people waits.
    const cleared = (await holdRows(tx, ref, personIds)).filter((row) => row.clearedAt !== null);
    if (cleared.length === 0) {
      return;
    }
    const persons = cleared.map((row) => row.personId);
    await tx
      .update(pluginNotices)
      .set({ clearedAt: null })
      .where(and(ofNotice(ref), inArray(pluginNotices.personId, persons)));
    await tellPeople(tx, persons, ["plugins"]);
  });
}

/** Everyone who is in, as much of each as whom a notice is for is read of. */
export async function activeMembers(
  database: Database,
  workspaceId: string,
): Promise<readonly Pick<PersonRecord, "id" | "kind" | "role">[]> {
  return drizzleOf(database)
    .select({ id: people.id, kind: people.kind, role: people.role })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.status, "active")))
    .orderBy(asc(people.id));
}

/** How one member stands to each notice of a plugin, by its key; nothing of one that none of it happened to. */
export async function noticesOfMember(
  database: Database,
  workspaceId: string,
  plugin: string,
  personId: string,
): Promise<ReadonlyMap<string, NoticeStanding>> {
  const rows = await drizzleOf(database)
    .select({ notice: pluginNotices.notice, ...standingColumns })
    .from(pluginNotices)
    .where(and(ofPlugin({ workspaceId, plugin }), eq(pluginNotices.personId, personId)));
  return new Map(rows.map(({ notice, ...row }) => [notice, row]));
}

/** How everyone of whom anything is written stands to a notice, by their ids. */
export async function membersOfNotice(
  database: Database,
  ref: NoticeRef,
): Promise<ReadonlyMap<string, NoticeStanding>> {
  const rows = await drizzleOf(database)
    .select(standingColumns)
    .from(pluginNotices)
    .where(ofNotice(ref));
  return new Map(rows.map((row) => [row.personId, row]));
}

/** The notices of a plugin that stand for any member they were shown to by name, by their keys, whoever closed one. */
export async function noticesShownByName(
  database: Database,
  workspaceId: string,
  plugin: string,
  now: Date,
): Promise<ReadonlySet<string>> {
  const rows = await drizzleOf(database)
    .selectDistinct({ notice: pluginNotices.notice })
    .from(pluginNotices)
    .where(
      and(
        ofPlugin({ workspaceId, plugin }),
        isNotNull(pluginNotices.shownAt),
        isNull(pluginNotices.clearedAt),
        sql`coalesce((${pluginNotices.said}->>'until')::timestamptz > ${now}, true)`,
      ),
    );
  return new Set(rows.map((row) => row.notice));
}

/**
 * Tells some members of a notice, each once for an occasion however often it is called and by
 * however many processes: one event for all of them, which names nobody and says nothing the
 * notice was shown with, and with it who was told, by which the board's pass over the feed makes
 * their notifications. The install's row is held meanwhile, so that two passes at once tell one
 * after the other. How many were told.
 */
export async function tellOfNotice(
  database: Database,
  ref: NoticeRef,
  input: {
    readonly personIds: readonly string[];
    readonly notice: NonNullable<RestEventData["notice"]>;
    /** Whether it is a notice for everyone, and not one shown by name. */
    readonly everyone: boolean;
    readonly now: Date;
  },
): Promise<number> {
  const { now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const install = await holdInstall(tx, ref, "update");
    const everyone = install?.notices[ref.notice];
    if (install?.state !== "enabled" || input.everyone !== (everyone !== undefined)) {
      return 0;
    }
    const rows = new Map(
      (await holdRows(tx, ref, input.personIds)).map((row) => [row.personId, row]),
    );
    const personIds = input.personIds
      .filter((id) => isToTell(everyone, rows.get(id), now))
      .toSorted();
    if (personIds.length === 0) {
      return 0;
    }
    const toldEventId = await recordEvent(tx, {
      workspaceId: ref.workspaceId,
      kind: "plugin.notified",
      actor: undefined,
      plugin: ref.plugin,
      data: { key: ref.plugin, notice: input.notice, members: personIds.length },
      now,
    });
    await tx
      .insert(pluginNotices)
      .values(
        personIds.map((personId) => ({
          workspaceId: ref.workspaceId,
          pluginKey: ref.plugin,
          notice: ref.notice,
          personId,
          occasion: everyone?.occasion ?? rows.get(personId)?.occasion ?? NO_OCCASION,
          toldEventId,
          toldAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: noticeKey,
        set: {
          occasion: sql`excluded.occasion`,
          clearedAt: whileSame(pluginNotices.clearedAt),
          closedAt: whileSame(pluginNotices.closedAt),
          toldEventId,
          toldAt: now,
        },
      });
    return personIds.length;
  });
}

/** The notice a `plugin.notified` tells of; nothing of an event that tells of none. */
export function noticeToldOf(event: {
  readonly workspaceId: string;
  readonly plugin?: string | undefined;
  readonly data: RestEventData;
}): NoticeRef | undefined {
  const { workspaceId, plugin, data } = event;
  return plugin === undefined || data.notice === undefined
    ? undefined
    : { workspaceId, plugin, notice: data.notice.key };
}

/** An event that told of a notice: its number, and when it was, which is when those it told were. */
interface TellingEvent {
  readonly id: number;
  readonly createdAt: Date;
}

/** The rows of those an event told, one that is of another occasion since among them: it holds when they were told, and no event. */
const toldByEvent = (event: TellingEvent) =>
  or(
    eq(pluginNotices.toldEventId, event.id),
    and(isNull(pluginNotices.toldEventId), eq(pluginNotices.toldAt, event.createdAt)),
  );

/** Whom an event told of a notice: those it stands for still, and those for whom it is over since, everyone where the plugin is off. */
export async function toldBy(
  database: Database,
  ref: NoticeRef,
  event: TellingEvent,
  now: Date,
): Promise<{ readonly still: readonly string[]; readonly over: readonly string[] }> {
  const rows = await drizzleOf(database)
    .select({
      notices: pluginInstalls.notices,
      state: pluginInstalls.state,
      ...standingColumns,
    })
    .from(pluginNotices)
    .innerJoin(
      pluginInstalls,
      and(
        eq(pluginInstalls.workspaceId, pluginNotices.workspaceId),
        eq(pluginInstalls.key, pluginNotices.pluginKey),
      ),
    )
    .where(and(ofNotice(ref), toldByEvent(event)));
  const still = new Set(
    rows
      .filter(
        ({ notices, state, ...row }) =>
          state === "enabled" &&
          row.toldEventId === event.id &&
          isStillTold(notices[ref.notice], row, now),
      )
      .map((row) => row.personId),
  );
  return {
    still: [...still],
    over: rows.map((row) => row.personId).filter((id) => !still.has(id)),
  };
}

/** Whether what a member was told of still stands for them: the notice, for the occasion their row is of. */
const isStillTold = (everyone: NoticeSaid | undefined, row: NoticeStanding, now: Date): boolean =>
  standsFor(everyone, row, now)?.occasion === row.occasion;

/**
 * Whether the notice an event told a member of stands for them still, held until their
 * notification is written with it: whoever closes it meanwhile, or the plugin that clears it,
 * comes after, and finds the notification to read.
 */
export async function holdTold(
  tx: Transaction,
  ref: NoticeRef,
  eventId: number,
  personId: string,
  now: Date,
): Promise<boolean> {
  const install = await holdInstall(tx, ref, "share");
  if (install?.state !== "enabled") {
    return false;
  }
  const [row] = await tx
    .select(standingColumns)
    .from(pluginNotices)
    .where(
      and(
        ofNotice(ref),
        eq(pluginNotices.personId, personId),
        eq(pluginNotices.toldEventId, eventId),
      ),
    )
    .for("share");
  return row !== undefined && isStillTold(install.notices[ref.notice], row, now);
}

/**
 * Takes back that an event told these members of a notice, where it was over for them, or about
 * something else, or the plugin off, before their notification was made: standing for them again, it is told as one
 * nobody told them of. Whoever has the notification was told, and stays so.
 */
export async function forgetTelling(
  database: Database,
  ref: NoticeRef,
  event: TellingEvent,
  personIds: readonly string[],
): Promise<void> {
  if (personIds.length === 0) {
    return;
  }
  await drizzleOf(database).transaction(async (tx) => {
    const persons = (await holdRows(tx, ref, personIds)).map((row) => row.personId);
    await tx
      .update(pluginNotices)
      .set({ toldEventId: null, toldAt: null })
      .where(
        and(
          ofNotice(ref),
          inArray(pluginNotices.personId, persons),
          toldByEvent(event),
          notExists(
            tx
              .select({ id: notifications.id })
              .from(notifications)
              .where(
                and(
                  eq(notifications.personId, pluginNotices.personId),
                  eq(notifications.eventId, event.id),
                ),
              ),
          ),
        ),
      );
  });
}

/** Forgets how every member stands to the notices of a plugin, and what told them of one, as it is purged. */
export async function forgetNotices(
  tx: Transaction,
  input: { readonly workspaceId: string; readonly plugin: string },
): Promise<void> {
  await tx.delete(notifications).where(
    inArray(
      notifications.eventId,
      tx
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            eq(events.workspaceId, input.workspaceId),
            eq(events.plugin, input.plugin),
            eq(events.kind, "plugin.notified"),
          ),
        ),
    ),
  );
  await tx.delete(pluginNotices).where(ofPlugin(input));
}
