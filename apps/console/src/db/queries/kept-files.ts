import { type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { ShelvedFile } from "../../ports/blob-store.js";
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
  type TranscriptTables,
  transcriptSessions,
  transcriptTablesNamed,
} from "../schema.js";
import { ATTACHED, attachedMonths, monthTables } from "./transcript.js";

// Every place where the database names bytes it leaves to the blob store (ADR-0016), in one list:
// a console that is taken in is held to every file of each before it is a workspace (ADR-0370),
// and what is written here is what a test holds the erasure of a member and the sealing of an
// event to, and the removal of a workspace. A column, a document or a way in that names bytes and
// is not here fails `kept-files.test.ts`: what this list leaves out is a file nobody looks for.

/** What a file is, as whoever runs a deployment is told of one that is not there. */
interface FilesNamed {
  readonly what: string;
  readonly table: PgTable;
  /** The hash the bytes are kept under. */
  readonly sha256: PgColumn;
  /** The month whose shelf they are on, for what a transcript holds; the board's files have none. */
  readonly month?: PgColumn;
}

/** What a transcript names, in the tables a month of it stands in. */
const ofMonths = ({ files, events }: TranscriptTables) =>
  [
    { what: "a session's picture", table: files, sha256: files.sha256, month: files.month },
    {
      what: "a session's long text",
      table: events,
      sha256: events.textSha256,
      month: events.month,
    },
  ] as const satisfies readonly FilesNamed[];

export const FILES_NAMED = [
  { what: "a file a run handed in", table: artifacts, sha256: artifacts.sha256 },
  { what: "a comment's file", table: commentFiles, sha256: commentFiles.sha256 },
  { what: "a decision's file", table: decisionFiles, sha256: decisionFiles.sha256 },
  { what: "a page's file", table: documentFiles, sha256: documentFiles.sha256 },
  { what: "a project's mark", table: projects, sha256: projects.iconSha256 },
  {
    what: "a file sent to an agent account",
    table: agentSignalFiles,
    sha256: agentSignalFiles.sha256,
  },
  { what: "a plugin's upload", table: pluginUploads, sha256: pluginUploads.sha256 },
  { what: "a plugin's file", table: pluginRecordFiles, sha256: pluginRecordFiles.sha256 },
  ...ofMonths(ATTACHED),
] as const satisfies readonly FilesNamed[];

/** One kind of file the database names, by its words. */
export type FileNamed = (typeof FILES_NAMED)[number]["what"];

/**
 * Which of the board's files among these something still names, but for what was sent to one
 * agent account (ADR-0352): their bytes stay when that account is erased.
 */
export async function filesNamedStill(
  database: Database,
  files: readonly string[],
  { butSentTo }: { readonly butSentTo: string },
): Promise<ReadonlySet<string>> {
  const naming = FILES_NAMED.filter((one) => !("month" in one)).map(({ table, sha256 }) => {
    const another =
      table === agentSignalFiles
        ? sql`${agentSignalFiles.personId} <> ${butSentTo}::uuid`
        : sql`true`;
    return sql`exists (select 1 from ${table} where ${sha256} = file.sha256 and ${another})`;
  });
  const { rows } = await drizzleOf(database).execute<{ sha256: string }>(sql`
    select file.sha256 from unnest(${sql.param(files)}::text[]) as file(sha256)
    where ${sql.join(naming, sql` or `)}`);
  return new Set(rows.map((row) => row.sha256));
}

/** How many files, each counted once however many rows name it, and how many of each kind. */
export interface FilesCounted {
  readonly files: number;
  /** Of every kind there is any of; one that is of two kinds is counted in both. */
  readonly kinds: ReadonlyMap<FileNamed, number>;
}

/** The files the database names and keeps no bytes of itself. */
export interface FilesElsewhere extends FilesCounted {
  /**
   * How many of them a store has not, by its listing of what it keeps, a page at a time and in any
   * order. None of it is read where there is no such file, and no more than `atOnce` of its files
   * and a page are kept at a time, whatever its size.
   */
  missingOf(listed: AsyncIterable<readonly ShelvedFile[]>, atOnce?: number): Promise<FilesCounted>;
}

/** How many files of a listing are held against the database at once, which reads every row that names one each time. */
const FILES_AT_ONCE = 100_000;

/** The files a table names whose bytes no row of `kept` holds. */
const elsewhere = ({ what, table, sha256, month }: FilesNamed, kept: TranscriptTables["blobs"]) => {
  const here =
    month === undefined
      ? sql`select 1 from ${blobs} where ${blobs.sha256} = ${sha256}`
      : sql`select 1 from ${kept} where ${kept.month} = ${month} and ${kept.sha256} = ${sha256}`;
  return sql`(select ${what}::text as what, ${sha256} as sha256, ${month ?? sql`''`}::text as month from ${table} where ${sha256} is not null and not exists (${here}))`;
};

/** Every row that names a file whose bytes are not in the database, the months put away there among them. */
async function rowsNaming(database: Database): Promise<SQL> {
  const named = FILES_NAMED.map((one) => elsewhere(one, ATTACHED.blobs));
  const months = await drizzleOf(database)
    .selectDistinct({ month: transcriptSessions.month })
    .from(transcriptSessions);
  const attached = await attachedMonths(database);
  for (const { month } of months) {
    // A month the console put away is in tables of its own (ADR-0230), and its files where they were.
    const own = attached.has(month) ? undefined : await monthTables(database, month);
    if (own !== undefined) {
      const tables = transcriptTablesNamed(own);
      named.push(...ofMonths(tables).map((one) => elsewhere(one, tables.blobs)));
    }
  }
  return sql.join(named, sql` union all `);
}

async function counted(database: Database, rowsOf: SQL, among: SQL): Promise<FilesCounted> {
  const { rows } = await drizzleOf(database).execute<{ what: FileNamed | null; files: number }>(
    sql`select named.what, count(distinct (named.month, named.sha256))::int as files from (${rowsOf}) named ${among} group by grouping sets ((named.what), ()) order by 1`,
  );
  const kinds = new Map<FileNamed, number>();
  let files = 0;
  for (const row of rows) {
    if (row.what === null) {
      files = row.files;
    } else {
      kinds.set(row.what, row.files);
    }
  }
  return { files, kinds };
}

/** Every file the database names and does not keep itself, for a store to be held to. */
export async function filesElsewhere(database: Database): Promise<FilesElsewhere> {
  const rowsOf = await rowsNaming(database);
  const named = await counted(database, rowsOf, sql``);
  return {
    ...named,
    async missingOf(listed, atOnce = FILES_AT_ONCE) {
      let { files } = named;
      const kinds = new Map(named.kinds);
      if (files === 0) {
        return { files, kinds };
      }
      const find = async (some: readonly ShelvedFile[]): Promise<void> => {
        const list = (values: readonly string[]) => sql`${sql.param(values)}::text[]`;
        const found = await counted(
          database,
          rowsOf,
          sql`join unnest(${list(some.map((one) => one.month ?? ""))}, ${list(some.map((one) => one.sha256))}) as there (month, sha256) on there.month = named.month and there.sha256 = named.sha256`,
        );
        files -= found.files;
        for (const [what, count] of found.kinds) {
          kinds.set(what, (kinds.get(what) ?? 0) - count);
        }
      };
      let some: ShelvedFile[] = [];
      for await (const page of listed) {
        some.push(...page);
        if (some.length >= atOnce) {
          await find(some);
          some = [];
        }
      }
      if (some.length > 0) {
        await find(some);
      }
      return { files, kinds: new Map([...kinds].filter(([, count]) => count > 0)) };
    },
  };
}
