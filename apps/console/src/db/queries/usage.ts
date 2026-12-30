import type { WorkspaceBound } from "@skillcdn/console/api";
import { and, count, eq, inArray, isNull, sql, sum } from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentSignalFiles,
  artifacts,
  commentFiles,
  comments,
  decisionFiles,
  decisions,
  documentFiles,
  documents,
  people,
  pluginInstalls,
  pluginRecordFiles,
  pluginUploads,
  projects,
  runs,
  transcriptFiles,
  workspaces,
} from "../schema.js";
import { recordEvent } from "./events.js";

// What a workspace holds as a whole (ADR-0365): what its bounds are held to, and what its
// administrators are shown. Every count is of the workspace's own database at the moment it is
// asked; nothing is kept of a count but which bounds stood near when the worker last looked.

/**
 * A request that would add to what the workspace holds past a bound its deployment set
 * (ADR-0365). Only such a request meets one: nothing that exists is refused, and no read.
 */
export class BoundError extends Error {
  readonly code:
    | "workspace.too_many_people"
    | "workspace.too_many_agents"
    | "workspace.too_many_bytes"
    | "workspace.too_many_plugins";

  constructor(code: BoundError["code"]) {
    super(WORDS[code]);
    this.name = "BoundError";
    this.code = code;
  }
}

const WORDS = {
  "workspace.too_many_people": "the workspace holds as many people as it may",
  "workspace.too_many_agents": "the workspace holds as many agent accounts as it may",
  "workspace.too_many_bytes": "the workspace's files hold as many bytes together as they may",
  "workspace.too_many_plugins": "the workspace has as many plugins on as it may",
} as const;

/** The states of an install that is on: running, or waiting for consent to what a new version asks. */
const ON = ["enabled", "needs_consent"];

type Handle = ReturnType<typeof drizzleOf> | Transaction;

/** How many members of one kind are in: active, and not erased. */
async function membersIn(
  handle: Handle,
  workspaceId: string,
  kind: "person" | "agent",
): Promise<number> {
  const [row] = await handle
    .select({ count: count() })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.kind, kind),
        eq(people.status, "active"),
        isNull(people.erasedAt),
      ),
    );
  return row?.count ?? 0;
}

/**
 * Holds the workspace's row, as every change to who is in does, so that two requests that would
 * each add the last one allowed come one after the other.
 */
async function held(tx: Transaction, workspaceId: string): Promise<void> {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for("no key update");
}

/**
 * Refuses one member more of a kind where the workspace holds as many as it may: asked in the
 * transaction that would add them, after the workspace's row is held. Nothing is asked of the
 * database where no bound is set.
 */
export async function roomForMember(
  tx: Transaction,
  workspaceId: string,
  kind: "person" | "agent",
  atMost: number | undefined,
): Promise<void> {
  if (atMost === undefined || !Number.isFinite(atMost)) {
    return;
  }
  await held(tx, workspaceId);
  if ((await membersIn(tx, workspaceId, kind)) >= atMost) {
    throw new BoundError(
      kind === "agent" ? "workspace.too_many_agents" : "workspace.too_many_people",
    );
  }
}

/** How many plugins are on in the workspace. */
async function pluginsOn(handle: Handle, workspaceId: string): Promise<number> {
  const [row] = await handle
    .select({ count: count() })
    .from(pluginInstalls)
    .where(and(eq(pluginInstalls.workspaceId, workspaceId), inArray(pluginInstalls.state, ON)));
  return row?.count ?? 0;
}

/**
 * Refuses one plugin more turned on where the workspace has as many on as it may; a plugin that
 * is on already takes no room again. Nothing is asked where no bound is set.
 */
export async function roomForPlugin(
  database: Database,
  workspaceId: string,
  key: string,
  atMost: number | undefined,
): Promise<void> {
  if (atMost === undefined || !Number.isFinite(atMost)) {
    return;
  }
  const db = drizzleOf(database);
  const [own] = await db
    .select({ state: pluginInstalls.state })
    .from(pluginInstalls)
    .where(and(eq(pluginInstalls.workspaceId, workspaceId), eq(pluginInstalls.key, key)))
    .limit(1);
  if (own !== undefined && ON.includes(own.state)) {
    return;
  }
  if ((await pluginsOn(db, workspaceId)) >= atMost) {
    throw new BoundError("workspace.too_many_plugins");
  }
}

/**
 * What the files of a workspace hold, by the table that names them: every way a file comes in
 * and is kept. A test holds a table that keeps a file to standing here.
 */
export const FILES_HELD = {
  // Handed in by a run, put in a comment or on a decision, attached to a page.
  artifacts: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(artifacts.fileSize) })
      .from(artifacts)
      .innerJoin(runs, eq(runs.id, artifacts.runId))
      .where(and(eq(runs.workspaceId, workspaceId), eq(artifacts.kind, "file"))),
  comment_files: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(commentFiles.fileSize) })
      .from(commentFiles)
      .innerJoin(comments, eq(comments.id, commentFiles.commentId))
      .where(eq(comments.workspaceId, workspaceId)),
  decision_files: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(decisionFiles.fileSize) })
      .from(decisionFiles)
      .innerJoin(decisions, eq(decisions.id, decisionFiles.decisionId))
      .where(eq(decisions.workspaceId, workspaceId)),
  document_files: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(documentFiles.fileSize) })
      .from(documentFiles)
      .innerJoin(documents, eq(documents.id, documentFiles.documentId))
      .where(eq(documents.workspaceId, workspaceId)),
  // Sent to an agent account with a message, and handed in for the transcript of its session.
  agent_signal_files: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(agentSignalFiles.size) })
      .from(agentSignalFiles)
      .innerJoin(people, eq(people.id, agentSignalFiles.personId))
      .where(eq(people.workspaceId, workspaceId)),
  transcript_files: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(transcriptFiles.size) })
      .from(transcriptFiles)
      .innerJoin(people, eq(people.id, transcriptFiles.personId))
      .where(eq(people.workspaceId, workspaceId)),
  // On a plugin's records, and uploaded for one within the last hour.
  plugin_record_files: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(pluginRecordFiles.fileSize) })
      .from(pluginRecordFiles)
      .where(eq(pluginRecordFiles.workspaceId, workspaceId)),
  plugin_uploads: (db: Handle, workspaceId: string) =>
    db
      .select({ bytes: sum(pluginUploads.fileSize) })
      .from(pluginUploads)
      .where(eq(pluginUploads.workspaceId, workspaceId)),
};

/**
 * How many bytes the files of the workspace hold together, each file counted by its own size, as
 * a project's bound counts it (`fileBytesOf`), the same bytes in two files twice. One statement,
 * so that a file that goes from one table to another while it is counted is counted once.
 */
export async function storedBytesOf(database: Database, workspaceId: string): Promise<number> {
  const db = drizzleOf(database);
  // A sum is nothing where there is no row.
  const sums = Object.values(FILES_HELD).map((of) => sql`coalesce((${of(db, workspaceId)}), 0)`);
  const {
    rows: [held],
  } = await db.execute<{ bytes: string }>(sql`select ${sql.join(sums, sql` + `)} as bytes`);
  return Number(held?.bytes ?? 0);
}

/** What the workspace holds, by the names of its bounds. */
export type WorkspaceUsage = Readonly<Record<WorkspaceBound, number>>;

/** What the workspace holds now: its projects, those put away included, as their bound counts them. */
export async function workspaceUsageOf(
  database: Database,
  workspaceId: string,
): Promise<WorkspaceUsage> {
  const db = drizzleOf(database);
  const [held] = await db
    .select({ count: count() })
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId));
  return {
    projects: held?.count ?? 0,
    people: await membersIn(db, workspaceId, "person"),
    agentAccounts: await membersIn(db, workspaceId, "agent"),
    storedBytes: await storedBytesOf(database, workspaceId),
    plugins: await pluginsOn(db, workspaceId),
  };
}

/**
 * Keeps which bounds stand near, and writes down each one that was not near when last kept
 * (ADR-0365): one event a crossing, by which the workspace's administrators are told once. A
 * bound that fell back under and comes near again is a crossing again. Answers the bounds newly
 * near. Two passes at once keep the same and tell once: the row is held while it is compared.
 */
export async function noteBoundsNear(
  database: Database,
  input: { readonly workspaceId: string; readonly near: readonly string[]; readonly now: Date },
): Promise<string[]> {
  return drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .select({ boundsNear: workspaces.boundsNear })
      .from(workspaces)
      .where(eq(workspaces.id, input.workspaceId))
      .for("no key update");
    if (row === undefined) {
      return [];
    }
    const before = new Set(row.boundsNear);
    const near = [...new Set(input.near)].sort();
    const crossed = near.filter((bound) => !before.has(bound));
    if (crossed.length === 0 && near.length === before.size) {
      return [];
    }
    await tx
      .update(workspaces)
      .set({ boundsNear: near })
      .where(eq(workspaces.id, input.workspaceId));
    for (const bound of crossed) {
      await recordEvent(tx, {
        workspaceId: input.workspaceId,
        kind: "workspace.bound_near",
        // The console's own word: nobody did this.
        actor: undefined,
        data: { bound },
        now: input.now,
      });
    }
    return crossed;
  });
}
