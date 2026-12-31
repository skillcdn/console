import {
  notificationSettingsOf,
  type PackNoteState,
  usageDrawnOn,
  usageNear,
  usageStanding,
} from "@skillcdn/console/api";
import { isUnheard } from "@skillcdn/console/front-door/api";
import { and, asc, count, eq, gt, isNull, like, or, type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentRunners,
  agentSignals,
  notifications,
  packNotes,
  people,
  projects,
  workspaces,
} from "../schema.js";
import { type Actor, recordEvent } from "./events.js";
import { type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";

// The notes on the pack (ADR-0178): what a run showed a skill or a page of the pack to lack or
// to say wrong, and the jobs the pack has no skill for, left by whoever met them for whoever
// keeps the pack. They are kept here and never in the pack, which may be public; they are no
// events of the feed and tell nobody, so that a note costs its reader nothing until the keeper's
// round reads what waits. A note is written once and closed once, with what became of it.

/** A note as its listing says it. */
export interface PackNoteRecord {
  readonly id: string;
  /** The address of the pack it is on, as the console read it when the note was left. */
  readonly pack: string | undefined;
  /** The skill or the page it is on; none for a job no skill fit. */
  readonly path: string | undefined;
  readonly body: string;
  readonly state: PackNoteState;
  readonly author: PersonRecord;
  /** Whether the reader may see the author: where not, neither they nor their agent is named. */
  readonly authorVisible: boolean;
  /** The agent the author left it through, when they did. */
  readonly agent: string | undefined;
  /** The project it was left from, where the command named one. */
  readonly project: { readonly id: string; readonly key: string } | undefined;
  readonly at: Date;
  readonly outcome: string | undefined;
  readonly closedBy: PersonRecord | undefined;
  /** Whether the reader may see whoever closed it. */
  readonly closerVisible: boolean;
  readonly closedAgent: string | undefined;
  readonly closedAt: Date | undefined;
}

/** What is wrong with what was asked of a note. `code` is what the API answers with. */
export class PackNoteError extends DomainError {
  constructor(code: keyof typeof PACK_NOTE_ERROR_WORDS) {
    super(code, PACK_NOTE_ERROR_WORDS[code]);
  }
}

const PACK_NOTE_ERROR_WORDS = {
  "note.not_found": "no such note is there, or it is not the asker's to read",
  "note.too_many":
    "the member has as many notes open as one may, which the keeper closes some of first, or left as many within the hour",
  "note.closed": "the note is closed already",
} as const;

const authors = alias(people, "note_authors");
const closers = alias(people, "note_closers");

/**
 * Who reads the notes: the policy's conditions for the asker (`auth/policy.ts`), so that what
 * a listing, a count and a close decide is decided in one place.
 */
export interface PackNoteReader {
  /** On a `pack_notes` row: whether the asker reads the note (`packNoteReadableBy`). */
  readonly readable: SQL;
  /** On a `people` row: whether the asker may see the member (`personVisibleTo`). */
  readonly visible: SQL;
}

/** Whether the reader may see a member a note names, read on the member's own row. */
const seen = (reader: PackNoteReader, id: AnyPgColumn): SQL<boolean> =>
  sql<boolean>`exists (select 1 from ${people} where ${people.id} = ${id} and ${reader.visible})`;

const columnsFor = (reader: PackNoteReader) => ({
  id: packNotes.id,
  pack: packNotes.pack,
  path: packNotes.path,
  body: packNotes.body,
  state: packNotes.state,
  agent: packNotes.agent,
  projectId: packNotes.projectId,
  projectKey: projects.key,
  outcome: packNotes.outcome,
  closedAgent: packNotes.closedAgent,
  closedAt: packNotes.closedAt,
  createdAt: packNotes.createdAt,
  author: personColumns(authors),
  authorVisible: seen(reader, authors.id),
  closer: personColumns(closers),
  closerVisible: seen(reader, closers.id),
});

type Row = {
  readonly id: string;
  readonly pack: string | null;
  readonly path: string | null;
  readonly body: string;
  readonly state: PackNoteState;
  readonly agent: string | null;
  readonly projectId: string | null;
  readonly projectKey: string | null;
  readonly outcome: string | null;
  readonly closedAgent: string | null;
  readonly closedAt: Date | null;
  readonly createdAt: Date;
  readonly author: Parameters<typeof toPerson>[0];
  readonly authorVisible: boolean;
  readonly closer: Parameters<typeof toPerson>[0] | null;
  readonly closerVisible: boolean;
};

const toRecord = (row: Row): PackNoteRecord => ({
  id: row.id,
  pack: row.pack ?? undefined,
  path: row.path ?? undefined,
  body: row.body,
  state: row.state,
  author: toPerson(row.author),
  authorVisible: row.authorVisible,
  agent: row.agent ?? undefined,
  project:
    row.projectId === null || row.projectKey === null
      ? undefined
      : { id: row.projectId, key: row.projectKey },
  at: row.createdAt,
  outcome: row.outcome ?? undefined,
  // A left join answers a row of nulls for nobody: a closer is there where their id is.
  closedBy: row.closer === null || row.closer.id === null ? undefined : toPerson(row.closer),
  closerVisible: row.closerVisible,
  closedAgent: row.closedAgent ?? undefined,
  closedAt: row.closedAt ?? undefined,
});

type Handle = Pick<ReturnType<typeof drizzleOf>, "select">;

const selectNotes = (handle: Handle, reader: PackNoteReader) =>
  handle
    .select(columnsFor(reader))
    .from(packNotes)
    .innerJoin(authors, eq(authors.id, packNotes.authorId))
    .leftJoin(closers, eq(closers.id, packNotes.closedById))
    .leftJoin(projects, eq(projects.id, packNotes.projectId));

/** `%` and `_` mean themselves in a path that is matched from its start. */
const likeLiteral = (text: string): string => text.replaceAll(/[\\%_]/g, (found) => `\\${found}`);

const HOUR_MS = 60 * 60_000;

/**
 * Leaves a note. The author's own row is locked while their notes are counted, so that two left
 * at once do not take them past a bound together: how many they have open, and how many they
 * left within the hour, the closed among them, which is the bound a script that leaves and
 * takes back in a loop meets. No event tells the board of it.
 */
export async function leavePackNote(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly pack: string | undefined;
    readonly path: string | undefined;
    readonly body: string;
    readonly projectId: string | undefined;
    /** How many notes one member has open at once. */
    readonly limit: number;
    /** How many notes one member leaves within an hour, whatever became of them. */
    readonly perHour: number;
    /** Who reads the answer: the author, who sees themselves. */
    readonly reader: PackNoteReader;
    readonly now: Date;
  },
): Promise<PackNoteRecord> {
  const { workspaceId, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await tx.select({ id: people.id }).from(people).where(eq(people.id, actor.id)).for("update");
    await stillIn(tx, actor.id);
    const [held] = await tx
      .select({ count: count() })
      .from(packNotes)
      .where(
        and(
          eq(packNotes.workspaceId, workspaceId),
          eq(packNotes.authorId, actor.id),
          eq(packNotes.state, "open"),
        ),
      );
    if ((held?.count ?? 0) >= input.limit) {
      throw new PackNoteError("note.too_many");
    }
    // By the console's clock on both sides: a note is dated by it when it is written.
    const [lately] = await tx
      .select({ count: count() })
      .from(packNotes)
      .where(
        and(
          eq(packNotes.workspaceId, workspaceId),
          eq(packNotes.authorId, actor.id),
          gt(packNotes.createdAt, new Date(now.getTime() - HOUR_MS)),
        ),
      );
    if ((lately?.count ?? 0) >= input.perHour) {
      throw new PackNoteError("note.too_many");
    }
    const [written] = await tx
      .insert(packNotes)
      .values({
        workspaceId,
        pack: input.pack ?? null,
        path: input.path ?? null,
        body: input.body,
        authorId: actor.id,
        agent: actor.agent ?? null,
        projectId: input.projectId ?? null,
        createdAt: now,
      })
      .returning({ id: packNotes.id });
    if (written === undefined) {
      throw new Error("note insert returned no row");
    }
    const [row] = await selectNotes(tx, input.reader).where(eq(packNotes.id, written.id)).limit(1);
    if (row === undefined) {
      throw new Error("the note written was not found");
    }
    return toRecord(row);
  });
}

/**
 * A page of the notes the reader reads, the oldest first, so that what waited longest is read
 * first: all of them, or one author's alone; the open ones, or all; and those on a path or
 * under a folder. With how many of the same reader's are open, whatever the page and the path,
 * and how many the listing holds, every page of it (ADR-0275).
 */
export async function listPackNotes(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly reader: PackNoteReader;
    /** The one author whose notes are read; every note the reader reads where left out. */
    readonly authorId?: string | undefined;
    readonly state: "open" | "all";
    /** A path, or a folder the paths begin with. */
    readonly path?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  },
): Promise<{ readonly items: PackNoteRecord[]; readonly open: number; readonly total: number }> {
  const handle = drizzleOf(database);
  const theirs = and(
    eq(packNotes.workspaceId, input.workspaceId),
    input.reader.readable,
    input.authorId === undefined ? undefined : eq(packNotes.authorId, input.authorId),
  );
  const folder = input.path?.replace(/\/+$/, "");
  const listed = and(
    theirs,
    input.state === "open" ? eq(packNotes.state, "open") : undefined,
    folder === undefined || folder.length === 0
      ? undefined
      : or(eq(packNotes.path, folder), like(packNotes.path, `${likeLiteral(folder)}/%`)),
  );
  const [rows, [open], [counted]] = await Promise.all([
    selectNotes(handle, input.reader)
      .where(listed)
      .orderBy(asc(packNotes.createdAt), asc(packNotes.id))
      .limit(input.limit)
      .offset(input.offset),
    handle
      .select({ count: count() })
      .from(packNotes)
      .where(and(theirs, eq(packNotes.state, "open"))),
    handle.select({ count: count() }).from(packNotes).where(listed),
  ]);
  return { items: rows.map(toRecord), open: open?.count ?? 0, total: counted?.count ?? 0 };
}

/**
 * Closes a note with what became of it. Whoever keeps the pack closes any they read; anyone
 * else closes their own alone, which takes it back. A note the actor does not read is not
 * found, whoever they are: the one condition a listing reads by decides it here too.
 */
export async function closePackNote(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly id: string;
    readonly actor: Actor;
    readonly reader: PackNoteReader;
    /** Whether the actor keeps the pack: a note they read is theirs to close. */
    readonly keeps: boolean;
    readonly state: "done" | "dropped";
    readonly outcome: string;
    readonly now: Date;
  },
): Promise<PackNoteRecord> {
  const { workspaceId, id, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, actor.id);
    const [found] = await tx
      .select({ authorId: packNotes.authorId, state: packNotes.state })
      .from(packNotes)
      .where(
        and(eq(packNotes.workspaceId, workspaceId), eq(packNotes.id, id), input.reader.readable),
      )
      .for("update");
    if (found === undefined || (!input.keeps && found.authorId !== actor.id)) {
      throw new PackNoteError("note.not_found");
    }
    if (found.state !== "open") {
      throw new PackNoteError("note.closed");
    }
    await tx
      .update(packNotes)
      .set({
        // What an author says of their own note takes it back, whatever word they chose.
        state: input.keeps ? input.state : "dropped",
        outcome: input.outcome,
        closedById: actor.id,
        closedAgent: actor.agent ?? null,
        closedAt: now,
      })
      .where(eq(packNotes.id, id));
    const [row] = await selectNotes(tx, input.reader).where(eq(packNotes.id, id)).limit(1);
    if (row === undefined) {
      throw new Error("the note closed was not found");
    }
    return toRecord(row);
  });
}

/**
 * Who keeps the organization's skills, where the workspace names a member who is still in, and
 * whether the asker may see them (`visible`, the policy's condition on a `people` row): that
 * someone keeps the skills is said to every member, and who it is to whoever may see them.
 */
export async function readPackKeeper(
  database: Database,
  workspaceId: string,
  visible: SQL,
): Promise<{ readonly keeper: PersonRecord; readonly visible: boolean } | undefined> {
  const [row] = await drizzleOf(database)
    .select({ keeper: personColumns(people), visible: sql<boolean>`(${visible})` })
    .from(workspaces)
    .innerJoin(people, eq(people.id, workspaces.packKeeperId))
    .where(and(eq(workspaces.id, workspaceId), eq(people.status, "active")))
    .limit(1);
  return row === undefined ? undefined : { keeper: toPerson(row.keeper), visible: row.visible };
}

/** The keeper as the worker reads it for a round (ADR-0262). */
export interface PackRoundKeeper {
  /** The keeper, who is in. */
  readonly keeper: PersonRecord;
  /** Whether the round is a wake of the schedule's: an agent account's whose runner this console heard from, once at least. */
  readonly woken: boolean;
  /**
   * Whether it is told by a notification: to a person, and to an agent account that no runner
   * here wakes now, by what its runner at another console goes by (ADR-0394). One heard no more
   * may be a machine that is off for the night, or an account that moved: its wake stands in
   * its record for the one, and the notification tells the other.
   */
  readonly told: boolean;
  /** The hour of the round, `HH:MM` in the workspace's time zone. */
  readonly roundAt: string;
  /** When the console last raised a round. */
  readonly roundedAt: Date | undefined;
  /** The hour the keeper's day starts at, where it keeps one of its own. */
  readonly dayStart: string | undefined;
  /** Whether a window of its product's allowance that still stands, of those its model draws on, is near its limit: never of a keeper no runner here wakes. */
  readonly short: boolean;
}

/**
 * Whom a round is for, at a moment: nobody where the workspace names no keeper, keeps no hour
 * for a round, or the keeper is out or, woken by no runner here, turned the notification of it
 * off: for them nothing is written night after night.
 */
export async function packRoundKeeper(
  database: Database,
  workspaceId: string,
  now: Date,
): Promise<PackRoundKeeper | undefined> {
  const [row] = await drizzleOf(database)
    .select({
      keeper: personColumns(people),
      roundAt: workspaces.packRoundAt,
      roundedAt: workspaces.packRoundedAt,
      dayStart: agentRunners.dayStart,
      heardAt: agentRunners.heardAt,
      state: agentRunners.state,
      usage: agentRunners.usage,
      running: agentRunners.running,
      chosen: people.notifications,
    })
    .from(workspaces)
    .innerJoin(people, eq(people.id, workspaces.packKeeperId))
    .leftJoin(agentRunners, eq(agentRunners.personId, people.id))
    .where(and(eq(workspaces.id, workspaceId), eq(people.status, "active")))
    .limit(1);
  if (row === undefined || row.roundAt === null) {
    return undefined;
  }
  const keeper = toPerson(row.keeper);
  const round = { keeper, roundAt: row.roundAt, roundedAt: row.roundedAt ?? undefined };
  const kind = keeper.kind === "agent" ? "agent" : "person";
  const told = notificationSettingsOf(kind, row.chosen).kinds.skills;
  if (kind === "person" || row.heardAt === null) {
    return told ? { ...round, woken: false, told, dayStart: undefined, short: false } : undefined;
  }
  const { state } = row;
  const heardAt = row.heardAt.toISOString();
  return {
    ...round,
    woken: true,
    told: told && isUnheard(state === null ? null : { state, heardAt }, now.getTime()),
    dayStart: row.dayStart ?? undefined,
    // Near by its share, or because the product says so itself, as every page reads a window;
    // of the windows the model it runs with draws on (ADR-0262): the week of another model
    // counts none of its requests, and holds nothing of its round back.
    short: usageStanding(row.usage ?? [], now.getTime())
      .filter((window) => usageDrawnOn(window, row.running?.model))
      .some(usageNear),
  };
}

/**
 * How many notes are open of those a reader reads (`readable`, the policy's condition on a
 * `pack_notes` row), and how many of them were left after a moment: all of them where none is
 * said. Counted as the keeper would list them, so that a round is raised for what its keeper
 * can read and says the number its list will show.
 */
export async function packNotesWaiting(
  database: Database,
  workspaceId: string,
  since: Date | undefined,
  readable: SQL,
): Promise<{ readonly open: number; readonly fresh: number }> {
  const [counted] = await drizzleOf(database)
    .select({
      open: count(),
      fresh:
        since === undefined
          ? count()
          : sql<number>`(count(*) filter (where ${gt(packNotes.createdAt, since)}))::int`,
    })
    .from(packNotes)
    .where(and(eq(packNotes.workspaceId, workspaceId), eq(packNotes.state, "open"), readable));
  return { open: counted?.open ?? 0, fresh: counted?.fresh ?? 0 };
}

/**
 * How many rounds the console raised for a keeper since a note they read was last left or
 * closed (ADR-0262): the schedule's wakes under the round's key, counted in the account's own
 * record of signals from the latest of those moments, and all of them where there is no note.
 * Those told by a notification are the notifications of them. Read from what is kept already, so that the count is
 * a new keeper's from nothing and a wake the account kept for itself under the same key, which
 * it sent, is none of them. Asked only
 * where notes are open and none is new: a new note is a moment after every round before it.
 */
export async function packRoundsStill(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly keeper: PersonRecord;
    /** Whether a round of theirs is a wake (`PackRoundKeeper`). */
    readonly woken: boolean;
    /** The key the round's wake is sent under. */
    readonly key: string;
    readonly readable: SQL;
  },
): Promise<number> {
  const moved = sql`(select max(greatest(${packNotes.createdAt}, ${packNotes.closedAt})) from ${packNotes} where ${and(eq(packNotes.workspaceId, input.workspaceId), input.readable)})`;
  const since = (raised: AnyPgColumn) =>
    sql`${raised} > coalesce(${moved}, '-infinity'::timestamptz)`;
  const rounds = drizzleOf(database).select({ still: count() });
  const [counted] = input.woken
    ? await rounds
        .from(agentSignals)
        .where(
          and(
            eq(agentSignals.personId, input.keeper.id),
            eq(agentSignals.source, "schedule"),
            eq(agentSignals.key, input.key),
            isNull(agentSignals.byId),
            since(agentSignals.createdAt),
          ),
        )
    : await rounds
        .from(notifications)
        .where(
          and(
            eq(notifications.personId, input.keeper.id),
            eq(notifications.kind, "skills"),
            since(notifications.createdAt),
          ),
        );
  return counted?.still ?? 0;
}

/**
 * Notes the moment the console woke the keeper for a round, in the transaction that sends the
 * wake: what is left after it is the next one's, and the two are written together or neither,
 * since a moment noted for a wake that was never sent would leave the notes before it waiting
 * for a new one to raise the next round.
 */
export async function notePackRounded(
  tx: Transaction,
  workspaceId: string,
  now: Date,
): Promise<void> {
  await tx.update(workspaces).set({ packRoundedAt: now }).where(eq(workspaces.id, workspaceId));
}

/**
 * Raises the round of a keeper no runner here wakes, with its moment: an event of the workspace,
 * by which the feed's next pass makes their notification as it makes any (ADR-0157). It says
 * that notes wait and nothing more, neither for whom nor how many: every member reads the
 * workspace's feed.
 */
export async function recordPackRound(
  tx: Transaction,
  workspaceId: string,
  now: Date,
): Promise<void> {
  await notePackRounded(tx, workspaceId, now);
  await recordEvent(tx, {
    workspaceId,
    kind: "workspace.notes_waiting",
    actor: undefined,
    data: {},
    now,
  });
}
