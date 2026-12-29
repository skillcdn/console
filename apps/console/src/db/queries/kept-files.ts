import { type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { type Database, drizzleOf } from "../client.js";
import {
  agentSignalFiles,
  artifacts,
  blobs,
  commentFiles,
  decisionFiles,
  documentFiles,
  pluginRecordFiles,
  pluginUploads,
  projects,
  transcriptBlobs,
  transcriptEvents,
  transcriptFiles,
} from "../schema.js";

// Every place where the database names bytes it leaves to the blob store (ADR-0016), in one list:
// a console that is taken in is asked for a file of each before it is a workspace (ADR-0370), and
// what is written here is what a test holds the erasure of a member and the sealing of an event
// to, and the removal of a workspace. A column, a document or a way in that names bytes and is
// not here fails `kept-files.test.ts`: what this list leaves out is a file nobody looks for.

/** What a file is, as whoever runs a deployment is told of one that is not there. */
interface FilesNamed {
  readonly what: string;
  readonly table: PgTable;
  /** The hash the bytes are kept under. */
  readonly sha256: PgColumn;
  /** The month whose shelf they are on, for what a transcript holds; the board's files have none. */
  readonly month?: PgColumn;
  /** When a row was written, or a newer one: the newest are looked for. */
  readonly at: PgColumn;
}

export const FILES_NAMED = [
  {
    what: "a file a run handed in",
    table: artifacts,
    sha256: artifacts.sha256,
    at: artifacts.createdAt,
  },
  {
    what: "a comment's file",
    table: commentFiles,
    sha256: commentFiles.sha256,
    at: commentFiles.createdAt,
  },
  {
    what: "a decision's file",
    table: decisionFiles,
    sha256: decisionFiles.sha256,
    at: decisionFiles.createdAt,
  },
  {
    what: "a page's file",
    table: documentFiles,
    sha256: documentFiles.sha256,
    at: documentFiles.createdAt,
  },
  {
    what: "a project's mark",
    table: projects,
    sha256: projects.iconSha256,
    at: projects.createdAt,
  },
  {
    what: "a file sent to an agent account",
    table: agentSignalFiles,
    sha256: agentSignalFiles.sha256,
    at: agentSignalFiles.createdAt,
  },
  {
    what: "a plugin's upload",
    table: pluginUploads,
    sha256: pluginUploads.sha256,
    at: pluginUploads.createdAt,
  },
  {
    what: "a plugin's file",
    table: pluginRecordFiles,
    sha256: pluginRecordFiles.sha256,
    at: pluginRecordFiles.createdAt,
  },
  {
    what: "a session's picture",
    table: transcriptFiles,
    sha256: transcriptFiles.sha256,
    month: transcriptFiles.month,
    at: transcriptFiles.createdAt,
  },
  {
    what: "a session's long text",
    table: transcriptEvents,
    sha256: transcriptEvents.textSha256,
    month: transcriptEvents.month,
    at: transcriptEvents.receivedAt,
  },
] as const satisfies readonly FilesNamed[];

/** One kind of file the database names, by its words. */
export type FileNamed = (typeof FILES_NAMED)[number]["what"];

/** A file the board names: what it is, the hash its bytes are kept under, and its month where it is the transcript's. */
export interface KeptFile {
  readonly what: FileNamed;
  readonly sha256: string;
  readonly month: string | undefined;
}

/**
 * The newest few files of each kind that no row of the database holds the bytes of: none where it
 * keeps every file itself.
 */
export async function filesKeptElsewhere(
  database: Database,
  ofEach: number,
): Promise<readonly KeptFile[]> {
  const of = (named: FilesNamed): SQL => {
    const { what, table, sha256, month, at } = named;
    const here =
      month === undefined
        ? sql`select 1 from ${blobs} where ${blobs.sha256} = ${sha256}`
        : sql`select 1 from ${transcriptBlobs} where ${transcriptBlobs.month} = ${month} and ${transcriptBlobs.sha256} = ${sha256}`;
    return sql`(select ${what}::text as what, ${sha256} as sha256, ${month ?? sql`null`}::text as month from ${table} where ${sha256} is not null and not exists (${here}) order by ${at} desc limit ${ofEach})`;
  };
  const { rows } = await drizzleOf(database).execute<{
    what: FileNamed;
    sha256: string;
    month: string | null;
  }>(
    sql`select distinct what, sha256, month from (${sql.join(FILES_NAMED.map(of), sql` union all `)}) named order by what, sha256, month`,
  );
  return rows.map((row) => ({ ...row, month: row.month ?? undefined }));
}
