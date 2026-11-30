import { type PackNoteState, USAGE_NEAR, usageStanding } from "@skillcdn/console/api";
import { and, asc, count, eq, gt, like, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf } from "../client.js";
import { agentRunners, packNotes, people, projects, workspaces } from "../schema.js";
import type { Actor } from "./events.js";
import { type PersonRecord, personColumns, toPerson } from "./people.js";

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
  /** The agent the author left it through, when they did. */
  readonly agent: string | undefined;
  /** The project it was left from, where the command named one. */
  readonly project: { readonly id: string; readonly key: string } | undefined;
  readonly at: Date;
  readonly outcome: string | undefined;
  readonly closedBy: PersonRecord | undefined;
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
  "note.too_many": "the member has as many notes open as one may; the keeper closes some first",
  "note.closed": "the note is closed already",
} as const;

const authors = alias(people, "note_authors");
const closers = alias(people, "note_closers");

const columns = {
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
  closer: personColumns(closers),
};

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
  readonly closer: Parameters<typeof toPerson>[0] | null;
};

const toRecord = (row: Row): PackNoteRecord => ({
  id: row.id,
  pack: row.pack ?? undefined,
  path: row.path ?? undefined,
  body: row.body,
  state: row.state,
  author: toPerson(row.author),
  agent: row.agent ?? undefined,
  project:
    row.projectId === null || row.projectKey === null
      ? undefined
      : { id: row.projectId, key: row.projectKey },
  at: row.createdAt,
  outcome: row.outcome ?? undefined,
  // A left join answers a row of nulls for nobody: a closer is there where their id is.
  closedBy: row.closer === null || row.closer.id === null ? undefined : toPerson(row.closer),
  closedAgent: row.closedAgent ?? undefined,
  closedAt: row.closedAt ?? undefined,
});

type Handle = Pick<ReturnType<typeof drizzleOf>, "select">;

const selectNotes = (handle: Handle) =>
  handle
    .select(columns)
    .from(packNotes)
    .innerJoin(authors, eq(authors.id, packNotes.authorId))
    .leftJoin(closers, eq(closers.id, packNotes.closedById))
    .leftJoin(projects, eq(projects.id, packNotes.projectId));

/** `%` and `_` mean themselves in a path that is matched from its start. */
const likeLiteral = (text: string): string => text.replaceAll(/[\\%_]/g, (found) => `\\${found}`);

/**
 * Leaves a note. The author's own row is locked while their open notes are counted, so that two
 * left at once do not take them past the bound together. No event tells the board of it.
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
    readonly now: Date;
  },
): Promise<PackNoteRecord> {
  const { workspaceId, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await tx.select({ id: people.id }).from(people).where(eq(people.id, actor.id)).for("update");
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
    const [row] = await selectNotes(tx).where(eq(packNotes.id, written.id)).limit(1);
    if (row === undefined) {
      throw new Error("the note written was not found");
    }
    return toRecord(row);
  });
}

/**
 * A page of the notes, the oldest first, so that what waited longest is read first: everyone's,
 * or one author's alone; the open ones, or all; and those on a path or under a folder. With how
 * many of the same reader's are open, whatever the page and the path.
 */
export async function listPackNotes(
  database: Database,
  input: {
    readonly workspaceId: string;
    /** The one author whose notes are read; everyone's where left out. */
    readonly authorId?: string | undefined;
    readonly state: "open" | "all";
    /** A path, or a folder the paths begin with. */
    readonly path?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  },
): Promise<{ readonly items: PackNoteRecord[]; readonly open: number }> {
  const handle = drizzleOf(database);
  const theirs = and(
    eq(packNotes.workspaceId, input.workspaceId),
    input.authorId === undefined ? undefined : eq(packNotes.authorId, input.authorId),
  );
  const folder = input.path?.replace(/\/+$/, "");
  const [rows, [open]] = await Promise.all([
    selectNotes(handle)
      .where(
        and(
          theirs,
          input.state === "open" ? eq(packNotes.state, "open") : undefined,
          folder === undefined || folder.length === 0
            ? undefined
            : or(eq(packNotes.path, folder), like(packNotes.path, `${likeLiteral(folder)}/%`)),
        ),
      )
      .orderBy(asc(packNotes.createdAt), asc(packNotes.id))
      .limit(input.limit)
      .offset(input.offset),
    handle
      .select({ count: count() })
      .from(packNotes)
      .where(and(theirs, eq(packNotes.state, "open"))),
  ]);
  return { items: rows.map(toRecord), open: open?.count ?? 0 };
}

/**
 * Closes a note with what became of it. Whoever keeps the pack closes any; anyone else closes
 * their own alone, which takes it back, and a note that is not theirs is not found.
 */
export async function closePackNote(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly id: string;
    readonly actor: Actor;
    /** Whether the actor keeps the pack: any note is theirs to close. */
    readonly keeps: boolean;
    readonly state: "done" | "dropped";
    readonly outcome: string;
    readonly now: Date;
  },
): Promise<PackNoteRecord> {
  const { workspaceId, id, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [found] = await tx
      .select({ authorId: packNotes.authorId, state: packNotes.state })
      .from(packNotes)
      .where(and(eq(packNotes.workspaceId, workspaceId), eq(packNotes.id, id)))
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
    const [row] = await selectNotes(tx).where(eq(packNotes.id, id)).limit(1);
    if (row === undefined) {
      throw new Error("the note closed was not found");
    }
    return toRecord(row);
  });
}

/** Who keeps the organization's skills, where the workspace names a member who is still in. */
export async function readPackKeeper(
  database: Database,
  workspaceId: string,
): Promise<PersonRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(personColumns(people))
    .from(workspaces)
    .innerJoin(people, eq(people.id, workspaces.packKeeperId))
    .where(and(eq(workspaces.id, workspaceId), eq(people.status, "active")))
    .limit(1);
  return row === undefined ? undefined : toPerson(row);
}

/** The keeper as the worker reads it for a round (ADR-0178, point 4). */
export interface PackRoundKeeper {
  /** The keeper: an agent account that is in and whose runner was heard from. */
  readonly keeper: PersonRecord;
  /** The hour of the round, `HH:MM` in the workspace's time zone. */
  readonly roundAt: string;
  /** When the console last woke the keeper for a round. */
  readonly roundedAt: Date | undefined;
  /** The hour the keeper's day starts at, where it keeps one of its own. */
  readonly dayStart: string | undefined;
  /** Whether a window of its product's allowance that still stands is near its limit. */
  readonly short: boolean;
}

/**
 * Whom a round would wake, at a moment: nobody where the workspace names no keeper, keeps no
 * hour for a round, or the keeper is a person, is out, or has a runner nobody heard from. A
 * person who keeps the pack is woken by nothing: they read the notes where they look.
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
      usage: agentRunners.usage,
    })
    .from(workspaces)
    .innerJoin(people, eq(people.id, workspaces.packKeeperId))
    .innerJoin(agentRunners, eq(agentRunners.personId, people.id))
    .where(
      and(eq(workspaces.id, workspaceId), eq(people.kind, "agent"), eq(people.status, "active")),
    )
    .limit(1);
  if (row === undefined || row.roundAt === null || row.heardAt === null) {
    return undefined;
  }
  return {
    keeper: toPerson(row.keeper),
    roundAt: row.roundAt,
    roundedAt: row.roundedAt ?? undefined,
    dayStart: row.dayStart ?? undefined,
    short: usageStanding(row.usage, now.getTime()).some(
      (window) => window.used !== null && window.used >= USAGE_NEAR,
    ),
  };
}

/** How many notes are open, and how many of them were left after a moment: all of them where none is said. */
export async function packNotesWaiting(
  database: Database,
  workspaceId: string,
  since: Date | undefined,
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
    .where(and(eq(packNotes.workspaceId, workspaceId), eq(packNotes.state, "open")));
  return { open: counted?.open ?? 0, fresh: counted?.fresh ?? 0 };
}

/** Notes the moment the console woke the keeper for a round: what is left after it is the next one's. */
export async function notePackRounded(
  database: Database,
  workspaceId: string,
  now: Date,
): Promise<void> {
  await drizzleOf(database)
    .update(workspaces)
    .set({ packRoundedAt: now })
    .where(eq(workspaces.id, workspaceId));
}
