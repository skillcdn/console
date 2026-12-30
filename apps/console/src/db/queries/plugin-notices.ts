import type { RestEventData } from "@skillcdn/console/api";
import { MAX_NOTICE_ITEMS } from "@skillcdn/console/plugin";
import {
  and,
  asc,
  type Column,
  eq,
  gt,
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
  type NoticeItems,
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
// occasion of it. A notice may be about several things at once, its items, each of which stands,
// is closed and is over on its own. What is kept of a member is of one occasion of an item: a mark
// of another says nothing.

export type { NoticeItems, NoticeSaid };

/** The occasion of a notice that was shown for none. */
export const NO_OCCASION = "";
/** The item of a notice that was shown for none: it says one thing at a time. */
export const NO_ITEM = "";

/**
 * How many items of a notice are kept of a member once they are over, of those they closed and of
 * the others each: that one was closed, or told, is known when the plugin shows it again, and of
 * what was over long before it is not.
 */
const ITEMS_KEPT = 100;
/** How many rows of a notice a member has before those of what was over long ago are looked for: more than are kept and may stand, so that a member is not looked through again and again. */
const ROWS_AT_MOST = 3 * ITEMS_KEPT;
/**
 * How long whoever writes of a plugin's notices waits for its turn, in place of the pool's five
 * seconds: a call that shows one to thousands takes a second or two, and a plugin makes a few at
 * once. Under the time a statement has, which would end the wait with less of a reason.
 */
const TURN_MS = 12_000;
/** How many members' rows are looked through for that at once. */
const MEMBERS_LOOKED_THROUGH = 50;

/** A notice of a plugin, in a workspace. */
export interface NoticeRef {
  readonly workspaceId: string;
  readonly plugin: string;
  readonly notice: string;
}

/** What a notice says to everyone it is for, by its items. */
export type ItemsForAll = ReadonlyMap<string, NoticeItems[string]>;

/** What a notice says to everyone it is for, as an install keeps it: nothing where it stands for nobody, or for those it was shown to by name. */
export const itemsOf = (
  notices: Readonly<Record<string, NoticeItems>>,
  notice: string,
): ItemsForAll =>
  new Map(Object.hasOwn(notices, notice) ? Object.entries(notices[notice] ?? {}) : []);

/** How a member stands to an item of a notice, as their row says. */
export interface NoticeStanding {
  readonly personId: string;
  readonly item: string;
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
  item: pluginNotices.item,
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

/** On a `plugin_notices` row: whether it stands for the member by name, unless its time is up. */
const standsByName = and(
  isNotNull(pluginNotices.shownAt),
  isNull(pluginNotices.clearedAt),
  isNull(pluginNotices.closedAt),
);

/** On a `plugin_notices` row: whether it is one of these, whatever their number: each list is one parameter. */
const amongRows = (rows: readonly Pick<NoticeStanding, "personId" | "item">[]): SQL =>
  sql`(${pluginNotices.personId}, ${pluginNotices.item}) in (select * from unnest(${sql.param(
    rows.map((row) => row.personId),
  )}::uuid[], ${sql.param(rows.map((row) => row.item))}::text[]))`;

/** Whether the time a notice was shown for is up. */
export const isPast = (said: Pick<NoticeSaid, "until"> | null, now: Date): boolean =>
  said?.until !== undefined && new Date(said.until) <= now;

/** What must hold of a notice for it to be taken back, as it stands when it is: nothing said, whatever stands. */
export interface NoticeOnly {
  /** It is about this item; about any, where none is named. */
  readonly item?: string | undefined;
  /** It stands for this occasion. */
  readonly occasion?: string | undefined;
  /** Its time is up: whoever read so before may find that the plugin showed it anew since. */
  readonly past?: boolean | undefined;
}

const fits = (
  item: string,
  said: NoticeSaid,
  { item: wanted, occasion, past }: NoticeOnly,
  now: Date,
): boolean =>
  (wanted === undefined || item === wanted) &&
  (occasion === undefined || said.occasion === occasion) &&
  (past !== true || isPast(said, now));

/**
 * What an item of a notice says to a member where it stands for them, and nothing where it does
 * not: it was cleared, they closed it, or its time is up. `everyone` is what it says to everyone,
 * where it stands for them all; else it stands for whom it was shown to by name.
 */
function standsFor(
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

/** What of a notice stands for a member, by its items, the one they were shown last first. `items` is what it says to everyone, and `rows` how the member stands to each. */
export function standingItems(
  items: ItemsForAll,
  rows: ReadonlyMap<string, NoticeStanding> | undefined,
  now: Date,
): readonly { readonly item: string; readonly said: NoticeSaid }[] {
  const all =
    items.size > 0
      ? [...items].map(([item, everyone]) => ({
          item,
          said: standsFor(everyone, rows?.get(item), now),
          since: Date.parse(everyone.shownAt),
        }))
      : [...(rows?.values() ?? [])].map((row) => ({
          item: row.item,
          said: standsFor(undefined, row, now),
          since: row.shownAt?.getTime() ?? 0,
        }));
  return all
    .flatMap(({ item, said, since }) => (said === undefined ? [] : [{ item, said, since }]))
    .sort((one, other) => other.since - one.since);
}

/** How long a member is told nothing more of an item of a notice after they were told of it: another occasion of it stands on their front page meanwhile, and is told once this is over, so that what breaks and mends all day long is not told each time. */
const TOLD_AGAIN_AFTER_MS = 3_600_000;
/** How long a member is told of no other item of a notice after they were told of one: what comes meanwhile is on their front page, and is told together once this is over. */
const TOLD_NEXT_AFTER_MS = 300_000;

/** Whether a member is to be told of an item of a notice: it stands for them, and they were told neither of this occasion of it nor of any within the hour. */
function isToTell(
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

/** How the members stand to a notice as far as whom to tell of it is read of that. */
export interface NoticeTellings {
  /** What it says to everyone, by its items; nothing for one that is shown by name. */
  readonly items: ItemsForAll;
  /** How each member of whom anything is written stands to what stands of it, by the items. */
  readonly rows: ReadonlyMap<string, ReadonlyMap<string, NoticeStanding>>;
  /** Who was told of it a moment ago, whatever it was about, and is told of no more of it yet. */
  readonly justTold: ReadonlySet<string>;
}

/** The items of a notice that a member is to be told of now, all by one telling. */
export function itemsToTell(
  { items, rows, justTold }: NoticeTellings,
  personId: string,
  now: Date,
): string[] {
  if (justTold.has(personId)) {
    return [];
  }
  const theirs = rows.get(personId);
  return items.size > 0
    ? [...items].flatMap(([item, said]) => (isToTell(said, theirs?.get(item), now) ? [item] : []))
    : [...(theirs?.values() ?? [])].flatMap((row) =>
        isToTell(undefined, row, now) ? [row.item] : [],
      );
}

/** The rows of a notice by whose they are, and by the item each is of. */
function byMember(
  rows: readonly NoticeStanding[],
): ReadonlyMap<string, ReadonlyMap<string, NoticeStanding>> {
  const members = new Map<string, Map<string, NoticeStanding>>();
  for (const row of rows) {
    const theirs = members.get(row.personId) ?? new Map<string, NoticeStanding>();
    members.set(row.personId, theirs.set(row.item, row));
  }
  return members;
}

/**
 * Holds the workspace and then the plugin's install, in the order whatever changes an install
 * takes them, so that what is written of its notices never comes after a purge took them, and
 * what stands for everyone stays what it is meanwhile: the install as it stands, or nothing where
 * the plugin is not installed any more. Whoever writes of a notice holds it alone (`update`):
 * two items of a member that are over at once, or shown at once, are over and shown one after the
 * other, and the second finds what the first left.
 */
async function holdInstall(
  tx: Transaction,
  ref: Omit<NoticeRef, "notice">,
  how: "share" | "update",
) {
  await tx
    .select({
      id: workspaces.id,
      // For the locks after this one, with no statement of its own.
      turn: sql`set_config('lock_timeout', ${String(TURN_MS)}, true)`,
    })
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
 * What some members were told of a notice by the events their rows name is read, where all that
 * the event told them of is over for them, or about something else now: one telling is of every
 * item that was new to them. `items` is what the notice says to everyone by now. Their windows are
 * told that the bell is not marked for it any more.
 */
async function readWhatTold(
  tx: Transaction,
  ref: NoticeRef,
  rows: readonly Pick<NoticeStanding, "personId" | "toldEventId">[],
  items: ItemsForAll,
  now: Date,
): Promise<void> {
  const telling = (row: Pick<NoticeStanding, "personId" | "toldEventId">): string =>
    `${row.personId} ${row.toldEventId}`;
  const told = new Map(
    rows.filter((row) => row.toldEventId !== null).map((row) => [telling(row), row]),
  );
  if (told.size === 0) {
    return;
  }
  /** On a row that names a member and an event: whether it is one of those. */
  const among = (person: SQL | Column, event: SQL | Column) =>
    sql`(${person}, ${event}) in (select * from unnest(${sql.param(
      [...told.values()].map((one) => one.personId),
    )}::uuid[], ${sql.param([...told.values()].map((one) => one.toldEventId))}::bigint[]))`;
  const left = await tx
    .select(standingColumns)
    .from(pluginNotices)
    .where(and(ofNotice(ref), among(pluginNotices.personId, pluginNotices.toldEventId)));
  for (const row of left) {
    if (isStillTold(items, row, now)) {
      told.delete(telling(row));
    }
  }
  if (told.size === 0) {
    return;
  }
  const read = await tx
    .update(notifications)
    .set({ readAt: now })
    .where(and(among(notifications.personId, notifications.eventId), isNull(notifications.readAt)))
    .returning({ personId: notifications.personId });
  await tellPeople(
    tx,
    read.map((row) => row.personId),
  );
}

/**
 * Changes what a notice says to everyone it is for, by its items; where nothing is another by it,
 * nothing changes. What told anyone of an occasion that is gone is read. `audience` is whom it is
 * for, whose front page is another now.
 */
async function setItems(
  database: Database,
  ref: NoticeRef,
  audience: readonly string[],
  now: Date,
  next: (before: ItemsForAll) => ItemsForAll,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const install = await holdInstall(tx, ref, "update");
    if (install === undefined) {
      return;
    }
    const before = itemsOf(install.notices, ref.notice);
    const after = next(before);
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (item) => !saysTheSame(before.get(item), after.get(item)),
    );
    if (changed.length === 0) {
      return;
    }
    const others = Object.entries(install.notices).filter(([other]) => other !== ref.notice);
    await tx
      .update(pluginInstalls)
      .set({
        notices: Object.fromEntries(
          after.size === 0 ? others : [...others, [ref.notice, Object.fromEntries(after)]],
        ),
        updatedAt: now,
      })
      .where(
        and(eq(pluginInstalls.workspaceId, ref.workspaceId), eq(pluginInstalls.key, ref.plugin)),
      );
    const over = changed.flatMap((item) => {
      const was = before.get(item);
      return was === undefined || was.occasion === after.get(item)?.occasion
        ? []
        : [and(eq(pluginNotices.item, item), eq(pluginNotices.occasion, was.occasion))];
    });
    const toldOf = {
      personId: pluginNotices.personId,
      toldEventId: pluginNotices.toldEventId,
    };
    const gone =
      over.length === 0
        ? []
        : await tx
            .select(toldOf)
            .from(pluginNotices)
            .where(and(ofNotice(ref), or(...over), isNotNull(pluginNotices.toldEventId)));
    // A version before may have shown it by name: what stands for everyone stands for nobody so.
    const named =
      after.size === 0
        ? []
        : await tx
            .update(pluginNotices)
            .set({ shownAt: null, said: null })
            .where(and(ofNotice(ref), isNotNull(pluginNotices.shownAt)))
            .returning(toldOf);
    await readWhatTold(tx, ref, [...gone, ...named], after, now);
    await tellPeople(tx, audience, ["plugins"]);
  });
}

/**
 * Says what an item of a notice says to everyone the notice is for; said again as it stands,
 * nothing changes. Of more items than stand at once, one whose time is up gives way, and then the
 * one that was shown first: how many that stood did.
 */
export async function showNoticeToAll(
  database: Database,
  ref: NoticeRef,
  item: string,
  said: NoticeSaid,
  audience: readonly string[],
  now: Date,
): Promise<number> {
  let gaveWay = 0;
  await setItems(database, ref, audience, now, (before) => {
    const was = before.get(item);
    if (saysTheSame(was, said)) {
      return before;
    }
    const shownAt =
      was?.occasion === said.occasion && !isPast(was, now) ? was.shownAt : now.toISOString();
    const others = [...before]
      .filter(([other]) => other !== item)
      .sort(
        ([, one], [, other]) =>
          Number(isPast(one, now)) - Number(isPast(other, now)) ||
          Date.parse(other.shownAt) - Date.parse(one.shownAt),
      );
    // One whose time was up as it was said stands for nobody, and nothing gives way to it.
    const room = isPast(said, now) ? MAX_NOTICE_ITEMS : MAX_NOTICE_ITEMS - 1;
    gaveWay = others.slice(room).filter(([, one]) => !isPast(one, now)).length;
    return new Map([[item, { ...said, shownAt }], ...others.slice(0, room)]);
  });
  return gaveWay;
}

/** A notice stands for everyone no more, of what stands so `only` that. */
export async function clearNoticeForAll(
  database: Database,
  ref: NoticeRef,
  audience: readonly string[],
  now: Date,
  only: NoticeOnly = {},
): Promise<void> {
  await setItems(
    database,
    ref,
    audience,
    now,
    (before) => new Map([...before].filter(([item, said]) => !fits(item, said, only, now))),
  );
}

/**
 * Those of some people who are of the workspace, in one order whoever writes of them, so that two
 * that write of the same people wait for each other. A member who was erased is none of them
 * (ADR-0352): a plugin may name for as long as it likes the id it knew them by, and no row is
 * written for it.
 */
async function peopleHere(
  tx: Transaction,
  workspaceId: string,
  personIds: readonly string[],
): Promise<string[]> {
  const rows = await tx
    .select({ id: people.id })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        inArray(people.id, [...personIds]),
        isNull(people.erasedAt),
      ),
    )
    .orderBy(asc(people.id));
  return rows.map((row) => row.id);
}

/** How the members stand by the rows of a notice that are these, held in the order they are written in, whoever writes of them. */
const holdRows = (
  tx: Transaction,
  ref: NoticeRef,
  which: SQL | undefined,
): Promise<NoticeStanding[]> =>
  tx
    .select(standingColumns)
    .from(pluginNotices)
    .where(and(ofNotice(ref), which))
    .orderBy(asc(pluginNotices.personId), asc(pluginNotices.item))
    .for("update");

/** On a `plugin_notices` row: whether it is of one of these members, and of this item where one is named. */
const ofMembers = (personIds: readonly string[], item?: string) =>
  and(
    inArray(pluginNotices.personId, [...personIds]),
    item === undefined ? undefined : eq(pluginNotices.item, item),
  );

/** Some of a list at a time, in its order. */
const inParts = <One>(all: readonly One[], size: number): One[][] =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, at) =>
    all.slice(at * size, (at + 1) * size),
  );

/** Of rows of a notice, those of each member beyond the `most` that come first by `since`, the latest first. Reckoned here and not by the database, whose plan for as much of so many members at once is a guess. */
const beyond = (
  rows: readonly NoticeStanding[],
  most: number,
  since: (row: NoticeStanding) => number,
): NoticeStanding[] =>
  [...byMember(rows).values()].flatMap((theirs) =>
    theirs.size <= most
      ? []
      : [...theirs.values()].sort((one, other) => since(other) - since(one)).slice(most),
  );

/** Whether a row stands for its member by name, its time up or not. */
const standsSo = (row: NoticeStanding): boolean =>
  row.shownAt !== null && row.clearedAt === null && row.closedAt === null;

/** When the last of what a row says of its member happened. */
const lastOf = (row: NoticeStanding): number =>
  Math.max(
    ...[row.shownAt, row.clearedAt, row.closedAt, row.toldAt].map((at) => at?.getTime() ?? 0),
  );

/** Whether a row says nothing that a member's having none would not: it was shown to them by name, and is over, and they neither closed it nor were told of it. */
const saysNothing = (row: NoticeStanding): boolean =>
  row.shownAt !== null && row.closedAt === null && row.toldEventId === null && row.toldAt === null;

/**
 * Forgets what was over long ago of the items of a plugin's notices, of whoever has many: of
 * those a member closed the last `ITEMS_KEPT` stay, and as many of the others, so that a plugin
 * that shows item after item makes nothing of what they closed come back. What stands stays.
 */
export async function forgetOld(database: Database, ref: Omit<NoticeRef, "notice">): Promise<void> {
  const many = await drizzleOf(database)
    .select({ notice: pluginNotices.notice, personId: pluginNotices.personId })
    .from(pluginNotices)
    .where(ofPlugin(ref))
    .groupBy(pluginNotices.notice, pluginNotices.personId)
    .having(sql`count(*) > ${ROWS_AT_MOST}`);
  const whose = Map.groupBy(many, (one) => one.notice);
  for (const [notice, members] of whose) {
    for (const some of inParts(members, MEMBERS_LOOKED_THROUGH)) {
      await drizzleOf(database).transaction(async (tx) => {
        const install = await holdInstall(tx, ref, "update");
        const of = { ...ref, notice };
        const items = itemsOf(install?.notices ?? {}, notice);
        const over = (await holdRows(tx, of, ofMembers(some.map((one) => one.personId)))).filter(
          (row) => !standsSo(row) && !items.has(row.item),
        );
        const kept = over.filter((row) => !saysNothing(row));
        const old = [
          ...over.filter(saysNothing),
          ...[true, false].flatMap((closed) =>
            beyond(
              kept.filter((row) => (row.closedAt !== null) === closed),
              ITEMS_KEPT,
              lastOf,
            ),
          ),
        ];
        if (old.length > 0) {
          await tx.delete(pluginNotices).where(and(ofNotice(of), amongRows(old)));
        }
      });
    }
  }
}

/** Rows of some members, once these of them were written: what is written and what else was held. */
const withWritten = (
  held: readonly NoticeStanding[],
  written: readonly NoticeStanding[],
): NoticeStanding[] => {
  const rows = byMember(written);
  return [...written, ...held.filter((row) => rows.get(row.personId)?.has(row.item) === false)];
};

/** In an upsert of a `plugin_notices` row: a mark of it, kept while the occasion stays what it was and none for another. */
const whileSame = (column: SQL | (typeof pluginNotices)[keyof typeof standingColumns]): SQL =>
  sql`case when ${pluginNotices.occasion} = excluded.occasion then ${column} end`;

const noticeKey = [
  pluginNotices.workspaceId,
  pluginNotices.pluginKey,
  pluginNotices.notice,
  pluginNotices.personId,
  pluginNotices.item,
];

/**
 * Shows an item of a notice to some members by name, an id of nobody of the workspace passed
 * over. Shown again for the same occasion it says what it says now, whoever closed it stays
 * without it and nobody is told twice; for another occasion it is one they never saw. The other
 * items they were shown stand beside it, but the first of more than stand at once: how many gave
 * way so, of all the members.
 */
export async function showNoticeTo(
  database: Database,
  ref: NoticeRef,
  item: string,
  personIds: readonly string[],
  { occasion, ...said }: NoticeSaid,
  now: Date,
): Promise<number> {
  return drizzleOf(database).transaction(async (tx) => {
    const install = await holdInstall(tx, ref, "update");
    if (install === undefined) {
      return 0;
    }
    const here = await peopleHere(tx, ref.workspaceId, personIds);
    // What stands for them is held with it, since those that give way are written too.
    const held = await holdRows(
      tx,
      ref,
      and(ofMembers(here), or(eq(pluginNotices.item, item), standsByName)),
    );
    const rows = new Map(
      held.filter((row) => row.item === item).map((row) => [row.personId, row] as const),
    );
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
      return 0;
    }
    const written = await tx
      .insert(pluginNotices)
      .values(
        changed.map((personId) => ({
          workspaceId: ref.workspaceId,
          pluginKey: ref.plugin,
          notice: ref.notice,
          personId,
          item,
          occasion,
          shownAt: now,
          said,
        })),
      )
      .onConflictDoUpdate({
        target: noticeKey,
        set: {
          occasion,
          // It stands since it was shown for this occasion, whatever it says of it since, and
          // anew where its time was up.
          shownAt: sql`coalesce(case when ${pluginNotices.clearedAt} is null and not ${isPastRow(now)} then ${whileSame(pluginNotices.shownAt)} end, excluded.shown_at)`,
          said,
          clearedAt: null,
          closedAt: whileSame(pluginNotices.closedAt),
          toldEventId: whileSame(pluginNotices.toldEventId),
        },
      })
      .returning(standingColumns);
    // Of more than stand at once, those shown first give way, as if the plugin had cleared them;
    // one whose time is up stands no more, and nothing gives way to it.
    const gone = beyond(
      withWritten(held, written).filter((row) => standsSo(row) && !isPast(row.said, now)),
      MAX_NOTICE_ITEMS,
      (row) => row.shownAt?.getTime() ?? 0,
    );
    if (gone.length > 0) {
      await tx
        .update(pluginNotices)
        .set({ clearedAt: now })
        .where(and(ofNotice(ref), amongRows(gone)));
    }
    await readWhatTold(
      tx,
      ref,
      [
        ...changed.flatMap((id) => {
          const row = rows.get(id);
          return row === undefined || row.occasion === occasion ? [] : [row];
        }),
        ...gone,
      ],
      itemsOf(install.notices, ref.notice),
      now,
    );
    await tellPeople(tx, changed, ["plugins"]);
    return gone.length;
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
  { item, occasion, past }: NoticeOnly,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const install = await holdInstall(tx, ref, "update");
    if (install === undefined) {
      return;
    }
    const standing = await holdRows(
      tx,
      ref,
      and(
        personIds === undefined ? undefined : ofMembers(personIds),
        item === undefined ? undefined : eq(pluginNotices.item, item),
        occasion === undefined ? undefined : eq(pluginNotices.occasion, occasion),
        past === true ? isPastRow(now) : undefined,
        // To the plugin that clears it, what they closed is over already; what the plugin cleared
        // as they closed it is closed too, and stays so where it is shown again.
        how === "clearedAt"
          ? standsByName
          : and(isNotNull(pluginNotices.shownAt), isNull(pluginNotices.closedAt)),
      ),
    );
    if (standing.length === 0) {
      return;
    }
    await tx
      .update(pluginNotices)
      .set({ [how]: now })
      .where(and(ofNotice(ref), amongRows(standing)));
    await readWhatTold(tx, ref, standing, itemsOf(install.notices, ref.notice), now);
    await tellPeople(
      tx,
      standing.map((row) => row.personId),
      ["plugins"],
    );
  });
}

/** On a `plugin_notices` row: whether the time it was shown for is up. */
const isPastRow = (now: Date): SQL =>
  sql`coalesce((${pluginNotices.said}->>'until')::timestamptz <= ${now}, false)`;

/**
 * A notice for everyone is over for some members: they did what it asks, as the plugin says
 * (`clearedAt`), or closed it (`closedAt`), which one does of what stands alone. It is of the
 * item named, or of each that stands where none is, and of the occasion that stands. One named
 * that is not that one changes nothing: a member's row is of one occasion, and what it says of the
 * one they are shown is not lost for another. Where none stands, what the plugin says is of the
 * one it names, so that it says who did a thing before it shows it, and of the last there was
 * where it names none: what they closed stays closed.
 */
export async function settleNotice(
  database: Database,
  ref: NoticeRef,
  personIds: readonly string[],
  how: "clearedAt" | "closedAt",
  { item, occasion }: Pick<NoticeOnly, "item" | "occasion">,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const install = await holdInstall(tx, ref, "update");
    if (install === undefined) {
      return;
    }
    const items = itemsOf(install.notices, ref.notice);
    const here = await peopleHere(tx, ref.workspaceId, personIds);
    const wanted = item !== undefined ? [item] : items.size > 0 ? [...items.keys()] : [NO_ITEM];
    const rows = byMember(
      await holdRows(tx, ref, and(ofMembers(here), inArray(pluginNotices.item, wanted))),
    );
    const settled = wanted.flatMap((one) => {
      const said = items.get(one);
      // One closes what they were shown, its time up by now or not; to the plugin that is over.
      const past = how === "clearedAt" && said !== undefined && isPast(said, now);
      const standing = past ? undefined : said?.occasion;
      if (standing === undefined ? how === "closedAt" : (occasion ?? standing) !== standing) {
        return [];
      }
      return here.flatMap((personId) => {
        const row = rows.get(personId)?.get(one);
        // One whose time is up is the last that anybody was shown, whatever row a member has.
        const of = occasion ?? said?.occasion ?? row?.occasion ?? NO_OCCASION;
        return row !== undefined && row.occasion === of && row[how] !== null && row.shownAt === null
          ? []
          : [{ personId, item: one, occasion: of, toldEventId: row?.toldEventId ?? null }];
      });
    });
    if (settled.length === 0) {
      return;
    }
    const other = how === "clearedAt" ? "closedAt" : "clearedAt";
    // Each list is one parameter, however many members and items there are.
    const list = (values: readonly string[], type: SQL) => sql`${sql.param(values)}::${type}[]`;
    await tx
      .insert(pluginNotices)
      .select(
        sql`select ${ref.workspaceId}::uuid, ${ref.plugin}::text, ${ref.notice}::text, person, item, occasion,
          null::timestamptz, null::jsonb,
          ${how === "clearedAt" ? now : null}::timestamptz, ${how === "closedAt" ? now : null}::timestamptz,
          null::bigint, null::timestamptz
        from unnest(${list(
          settled.map((one) => one.personId),
          sql`uuid`,
        )}, ${list(
          settled.map((one) => one.item),
          sql`text`,
        )}, ${list(
          settled.map((one) => one.occasion),
          sql`text`,
        )}) as settled (person, item, occasion)`,
      )
      .onConflictDoUpdate({
        target: noticeKey,
        set: {
          occasion: sql`excluded.occasion`,
          // A version before may have shown it to them by name, which is over with this.
          shownAt: null,
          said: null,
          [how]: now,
          [other]: whileSame(pluginNotices[other]),
          toldEventId: whileSame(pluginNotices.toldEventId),
        },
      });
    await readWhatTold(tx, ref, settled, items, now);
    await tellPeople(
      tx,
      settled.map((one) => one.personId),
      ["plugins"],
    );
  });
}

/** A notice for everyone that was cleared for these members stands for them again, of the item named or of each; that they closed it, or were told, stands. */
export async function unsettleNotice(
  database: Database,
  ref: NoticeRef,
  personIds: readonly string[],
  item: string | undefined,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    if ((await holdInstall(tx, ref, "update")) === undefined) {
      return;
    }
    // Held in the order they are written in, so that whoever writes of the same people waits.
    const cleared = await holdRows(
      tx,
      ref,
      and(ofMembers(personIds, item), isNotNull(pluginNotices.clearedAt)),
    );
    if (cleared.length === 0) {
      return;
    }
    await tx
      .update(pluginNotices)
      .set({ clearedAt: null })
      .where(and(ofNotice(ref), amongRows(cleared)));
    await tellPeople(
      tx,
      cleared.map((row) => row.personId),
      ["plugins"],
    );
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

/** How one member stands to each notice of a plugin, by its key and then by the item, as what stands for them is read of that: nothing of one that none of it happened to, nor of one that was shown to them by name and is over. */
export async function noticesOfMember(
  database: Database,
  workspaceId: string,
  plugin: string,
  personId: string,
): Promise<ReadonlyMap<string, ReadonlyMap<string, NoticeStanding>>> {
  const rows = await drizzleOf(database)
    .select({ notice: pluginNotices.notice, ...standingColumns })
    .from(pluginNotices)
    .where(
      and(
        ofPlugin({ workspaceId, plugin }),
        eq(pluginNotices.personId, personId),
        or(isNull(pluginNotices.shownAt), standsByName),
      ),
    );
  const notices = new Map<string, Map<string, NoticeStanding>>();
  for (const { notice, ...row } of rows) {
    const items = notices.get(notice) ?? new Map<string, NoticeStanding>();
    notices.set(notice, items.set(row.item, row));
  }
  return notices;
}

/**
 * The rows of a notice that whom to tell of it is read of: of what stands, for everyone or by
 * name, and none of the many that are over.
 */
const ofStanding = (items: ItemsForAll) =>
  items.size === 0 ? standsByName : inArray(pluginNotices.item, [...items.keys()]);

/** Since when whoever was told of a notice is told nothing more of it yet. */
const toldLately = (now: Date): Date => new Date(now.getTime() - TOLD_NEXT_AFTER_MS);

/** How the members stand to a notice, as whom to tell of it is read of that. */
export async function tellingsOfNotice(
  database: Database,
  ref: NoticeRef,
  items: ItemsForAll,
  now: Date,
): Promise<NoticeTellings> {
  const handle = drizzleOf(database);
  const [rows, justTold] = await Promise.all([
    handle
      .select(standingColumns)
      .from(pluginNotices)
      .where(and(ofNotice(ref), ofStanding(items))),
    handle
      .selectDistinct({ personId: pluginNotices.personId })
      .from(pluginNotices)
      .where(and(ofNotice(ref), gt(pluginNotices.toldAt, toldLately(now)))),
  ]);
  return {
    items,
    rows: byMember(rows),
    justTold: new Set(justTold.map((row) => row.personId)),
  };
}

/** The notices of a plugin that stand for any member they were shown to by name, by their keys. */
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
        standsByName,
        sql`coalesce((${pluginNotices.said}->>'until')::timestamptz > ${now}, true)`,
      ),
    );
  return new Set(rows.map((row) => row.notice));
}

/**
 * Tells some members of a notice, each once for an occasion of an item however often it is called
 * and by however many processes: one event for all of them and for every item that is new to each,
 * which names nobody and says nothing the notice was shown with, and with it who was told, by
 * which the board's pass over the feed makes their notifications. The install's row is held
 * meanwhile, so that two passes at once tell one after the other. How many were told.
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
    const items = itemsOf(install?.notices ?? {}, ref.notice);
    if (install?.state !== "enabled" || input.everyone !== items.size > 0) {
      return 0;
    }
    // Read as members by whoever asks, and perhaps erased since.
    const personIds = await peopleHere(tx, ref.workspaceId, input.personIds);
    const held = await holdRows(
      tx,
      ref,
      and(ofMembers(personIds), or(ofStanding(items), gt(pluginNotices.toldAt, toldLately(now)))),
    );
    const tellings: NoticeTellings = {
      items,
      rows: byMember(held),
      justTold: new Set(
        held
          .filter((row) => row.toldAt !== null && row.toldAt > toldLately(now))
          .map((row) => row.personId),
      ),
    };
    const told = personIds.flatMap((personId) => {
      const theirs = itemsToTell(tellings, personId, now);
      return theirs.length === 0 ? [] : [{ personId, items: theirs }];
    });
    if (told.length === 0) {
      return 0;
    }
    const toldEventId = await recordEvent(tx, {
      workspaceId: ref.workspaceId,
      kind: "plugin.notified",
      actor: undefined,
      plugin: ref.plugin,
      data: { key: ref.plugin, notice: input.notice, members: told.length },
      now,
    });
    await tx
      .insert(pluginNotices)
      .values(
        told.flatMap(({ personId, items: theirs }) =>
          theirs.map((item) => ({
            workspaceId: ref.workspaceId,
            pluginKey: ref.plugin,
            notice: ref.notice,
            personId,
            item,
            occasion:
              (items.get(item) ?? tellings.rows.get(personId)?.get(item))?.occasion ?? NO_OCCASION,
            toldEventId,
            toldAt: now,
          })),
        ),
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
    return told.length;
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

/** Whom an event told of a notice: those for whom any of what it told them of stands still, and those for whom all of it is over since, everyone where the plugin is off. */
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
          isStillTold(itemsOf(notices, ref.notice), row, now),
      )
      .map((row) => row.personId),
  );
  return {
    still: [...still],
    over: [...new Set(rows.map((row) => row.personId))].filter((id) => !still.has(id)),
  };
}

/** Whether what a member was told of still stands for them: the item their row is of, for the occasion it is of. */
const isStillTold = (items: ItemsForAll, row: NoticeStanding, now: Date): boolean =>
  standsFor(items.get(row.item), row, now)?.occasion === row.occasion;

/**
 * Whether any of what an event told a member of a notice stands for them still, held until their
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
  const rows = await tx
    .select(standingColumns)
    .from(pluginNotices)
    .where(
      and(
        ofNotice(ref),
        eq(pluginNotices.personId, personId),
        eq(pluginNotices.toldEventId, eventId),
      ),
    )
    .orderBy(asc(pluginNotices.item))
    .for("share");
  const items = itemsOf(install.notices, ref.notice);
  return rows.some((row) => isStillTold(items, row, now));
}

/**
 * Takes back that an event told these members of a notice, where it was over for them, or about
 * something else, or the plugin off, before their notification was made: standing for them again,
 * it is told as one nobody told them of. Whoever has the notification was told, and stays so.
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
    const told = await holdRows(tx, ref, and(ofMembers(personIds), toldByEvent(event)));
    await tx
      .update(pluginNotices)
      .set({ toldEventId: null, toldAt: null })
      .where(
        and(
          ofNotice(ref),
          amongRows(told),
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
