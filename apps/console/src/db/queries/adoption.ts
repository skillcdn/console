import { hasLogin } from "@skillcdn/console/api";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { MADE_THERE } from "../made-there.js";
import { listings, people, pluginInstalls, workspaces } from "../schema.js";
import { sameLogin } from "./people.js";
import { DEFAULT_WORKSPACE_KEY } from "./workspaces.js";

// What is asked of a console's board as it becomes a workspace of a deployment that holds
// several, and what is changed in it (ADR-0370): what it is called, and that whoever is in stays
// in. Whether its files are where they will be looked for is asked by `kept-files.ts`.

/** What the board is called, or nothing where the database holds none. */
export async function boardName(database: Database): Promise<string | undefined> {
  const [row] = await drizzleOf(database)
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.key, DEFAULT_WORKSPACE_KEY))
    .limit(1);
  return row?.name;
}

/**
 * Calls the board `given`, and answers what it is called from here on: where that is the name it
 * was configured with, the one an administrator gave it since stands. What it was configured
 * with is left beside it, for a run that does this again, and goes with the first who comes in.
 */
export async function settleBoardName(
  database: Database,
  given: string,
  now: Date,
): Promise<string> {
  const board = eq(workspaces.key, DEFAULT_WORKSPACE_KEY);
  return drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .select({ name: workspaces.name, configuredName: workspaces.configuredName })
      .from(workspaces)
      .where(board)
      .for("update");
    if (row === undefined || row.name === given || row.configuredName === given) {
      return row?.name ?? given;
    }
    await tx
      .update(workspaces)
      .set({ name: given, configuredName: null, updatedAt: now })
      .where(board);
    return given;
  });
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
 * Every role beside its own and its plugins' that something made in a workspace's database
 * names still, with what does, as the server lists what is in the way of dropping one: whatever
 * kind of thing that is, one of a later server's among them.
 */
export async function stillNamed(
  database: Database,
): Promise<readonly { readonly role: string; readonly what: string }[]> {
  const { rows } = await drizzleOf(database).execute<{ role: string; what: string }>(
    sql`select r.rolname::text as role, pg_describe_object(s.classid, s.objid, s.objsubid) as what
      from pg_shdepend s join pg_roles r on r.oid = s.refobjid
      where s.refclassid = 'pg_authid'::regclass and s.dbid = (select oid from pg_database where datname = current_database())
        and r.rolname <> current_user and not starts_with(r.rolname::text, current_user::text || '_p_')
        and ${sql.raw(MADE_THERE)}
      order by 1, 2`,
  );
  return rows;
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
    // An account that has no login signs in nowhere, and is listed nowhere (ADR-0393).
    const active = kept.filter((person) => person.status === "active" && hasLogin(person.login));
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
