import { and, eq, isNull, ne, type SQL, sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import {
  artifacts,
  blobs,
  commentFiles,
  decisionFiles,
  documentFiles,
  listings,
  people,
  pluginInstalls,
  pluginRecordFiles,
  transcriptBlobs,
  transcriptFiles,
  workspaces,
} from "../schema.js";
import { sameLogin } from "./people.js";
import { DEFAULT_WORKSPACE_KEY } from "./workspaces.js";

// What is asked of a console's board as it becomes a workspace of a deployment that holds
// several, and what is changed in it (ADR-0370): what it is called, whether its files are where
// they will be looked for, and that whoever is in stays in.

/** What the board is called, or nothing where the database holds none. */
export async function boardName(database: Database): Promise<string | undefined> {
  const [row] = await drizzleOf(database)
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.key, DEFAULT_WORKSPACE_KEY))
    .limit(1);
  return row?.name;
}

/** A file the board names: the hash its bytes are kept under, and its month where it is the transcript's. */
export interface KeptFile {
  readonly sha256: string;
  readonly month: string | undefined;
}

/**
 * A few files the board names that no row of its database holds, some of each place a file is
 * handed in at: none where the database keeps every file itself.
 */
export async function filesKeptElsewhere(
  database: Database,
  ofEach: number,
): Promise<readonly KeptFile[]> {
  const db = drizzleOf(database);
  const named: readonly SQL[] = [
    artifacts,
    commentFiles,
    decisionFiles,
    documentFiles,
    pluginRecordFiles,
  ].map(
    (table) =>
      sql`(select ${table.sha256} as sha256, null as month from ${table} where ${table.sha256} is not null and not exists (select 1 from ${blobs} where ${blobs.sha256} = ${table.sha256}) order by ${table.createdAt} desc limit ${ofEach})`,
  );
  const pictures = sql`(select ${transcriptFiles.sha256} as sha256, ${transcriptFiles.month} as month from ${transcriptFiles} where not exists (select 1 from ${transcriptBlobs} where ${transcriptBlobs.month} = ${transcriptFiles.month} and ${transcriptBlobs.sha256} = ${transcriptFiles.sha256}) order by ${transcriptFiles.createdAt} desc limit ${ofEach})`;
  const { rows } = await db.execute<{ sha256: string; month: string | null }>(
    sql`select distinct sha256, month from (${sql.join([...named, pictures], sql` union all `)}) named order by 1`,
  );
  return rows.map((row) => ({ sha256: row.sha256, month: row.month ?? undefined }));
}

/** Whether a plugin is enabled on the board: it goes on where the deployment's image carries it (ADR-0372). */
export async function pluginsEnabled(database: Database): Promise<boolean> {
  const [row] = await drizzleOf(database)
    .select({ key: pluginInstalls.key })
    .from(pluginInstalls)
    .where(eq(pluginInstalls.state, "enabled"))
    .limit(1);
  return row !== undefined;
}

/**
 * Lists everybody who is in by the organization at the git host or by a domain, as an
 * administrator who let them in would have: where a deployment holds several workspaces, who is
 * in one is listed in it, and neither setting is read. A listing that waited for their login is
 * theirs from here on, so that it goes with them once they are deactivated and lets nobody back
 * in. Whoever is deactivated already stays so, and is given none. Safe to run again; answers how
 * many it listed.
 */
export async function listEverybody(database: Database): Promise<number> {
  return drizzleOf(database).transaction(async (tx) => {
    const kept = await tx
      .update(people)
      .set({ source: "listed" })
      .where(ne(people.source, "listed"))
      .returning({
        id: people.id,
        workspaceId: people.workspaceId,
        host: people.host,
        login: people.login,
        status: people.status,
      });
    const active = kept.filter((person) => person.status === "active");
    for (const person of active) {
      const [bound] = await tx
        .select({ id: listings.id })
        .from(listings)
        .where(eq(listings.personId, person.id))
        .limit(1);
      if (bound !== undefined) {
        continue;
      }
      const [spelled] = await tx
        .update(listings)
        .set({ personId: person.id })
        .where(
          and(
            eq(listings.workspaceId, person.workspaceId),
            eq(listings.host, person.host),
            isNull(listings.personId),
            isNull(listings.role),
            sameLogin(listings.login, person.login),
          ),
        )
        .returning({ id: listings.id });
      if (spelled === undefined) {
        // Where one is there still, it carries the role the operator granted the login: it
        // waits for their next sign-in, which gives them that.
        await tx
          .insert(listings)
          .values({
            workspaceId: person.workspaceId,
            host: person.host,
            login: person.login,
            personId: person.id,
            listedById: null,
          })
          .onConflictDoNothing();
      }
    }
    return active.length;
  });
}
