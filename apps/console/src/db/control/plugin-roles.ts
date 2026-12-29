import { sql } from "drizzle-orm";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";
import {
  made,
  pluginRolePattern,
  readRoles,
  roleNamed,
  roleStatement,
  VERIFIER,
  WORKSPACE_DATABASE_NAME,
} from "./cluster.js";

// What the control database's role makes for the plugins of a workspace (ADR-0372): a role each,
// called after the workspace's database, held to a number of connections and let into that
// database alone. The workspace's own role makes none: one it made would sign in under no limit
// but its own, and be one grant away from another workspace's database. Every name here is held
// to its one shape before a statement carries it, and every step brings the role to what it must
// be, whoever ran it last.

/** What a workspace's plugin's role is called: the workspace's database's name, `_p_`, and the plugin's key with `-` as `_`. */
export function pluginRoleName(database: string, key: string): string {
  const name = `${database}_p_${key.replaceAll("-", "_")}`;
  if (
    !WORKSPACE_DATABASE_NAME.test(database) ||
    !new RegExp(pluginRolePattern(database)).test(name)
  ) {
    throw new TypeError("not the name of a workspace's plugin's role");
  }
  return name;
}

/** A plugin's role, named by the database it is for and the plugin it is. */
export interface PluginRoleOf {
  readonly database: string;
  readonly key: string;
}

const nameOf = (role: PluginRoleOf): string => pluginRoleName(role.database, role.key);

/**
 * Makes the role, unable to sign in, or brings the one there to its password, its limit and its
 * settings; lets it into the workspace's database, and the workspace's role hold what it holds.
 * It is given nothing at any other database and is no member of anything. Whether it may sign in
 * is as it was.
 */
export async function makePluginRole(
  control: ControlDatabase,
  role: PluginRoleOf & {
    /** The plugin's schema in the workspace's database, which its search path names. */
    readonly schema: string;
    /** What the server keeps of its password, and never the password. */
    readonly verifier: string;
    readonly connections: number;
    readonly statementMs: number;
  },
): Promise<void> {
  if (!VERIFIER.test(role.verifier)) {
    throw new TypeError("not a password as the server keeps one");
  }
  for (const number of [role.connections, role.statementMs]) {
    if (!Number.isInteger(number) || number < 1) {
      throw new TypeError("not a number of connections, or of milliseconds");
    }
  }
  if (!/^plugin_[a-z0-9_]{1,40}$/.test(role.schema)) {
    throw new TypeError("not the name of a plugin's schema");
  }
  const db = controlDrizzleOf(control);
  const name = nameOf(role);
  const limit = sql.raw(String(role.connections));
  const password = sql.raw(`'${role.verifier}'`);
  const there = (await readRoles(control, [name])).has(name);
  // As for a workspace's role: the two powers this role holds itself are named, and the others,
  // which it could not take away, are read by the check.
  await made(
    there ? "the plugin's role could not be changed" : "the plugin's role could not be made",
    () =>
      roleStatement(
        control,
        there
          ? sql`alter role ${roleNamed(name)} with noinherit nocreatedb nocreaterole connection limit ${limit} password ${password}`
          : sql`create role ${roleNamed(name)} with nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit ${limit} password ${password}`,
      ),
    role.verifier,
  );
  await holdPluginRole(control, role);
  await made("the plugin's role could not be given its settings", async () => {
    await db.execute(
      sql`alter role ${roleNamed(name)} set search_path = ${sql.identifier(role.schema)}`,
    );
    await db.execute(
      sql`alter role ${roleNamed(name)} set statement_timeout = ${sql.raw(`'${role.statementMs}ms'`)}`,
    );
  });
  // What every role holds on a console's own database through `PUBLIC`, which holds nothing on a
  // workspace's: to connect, and to make a table for a session's own time.
  await made("the plugin's role could not be let into its workspace's database", () =>
    db.execute(
      sql`grant connect, temporary on database ${roleNamed(role.database)} to ${roleNamed(name)}`,
    ),
  );
}

/**
 * Lets the workspace's role hold what its plugin's role holds, and never become it: only so may
 * it end that role's sessions and drop what it owns, without this database being asked.
 */
export async function holdPluginRole(control: ControlDatabase, role: PluginRoleOf): Promise<void> {
  await made("the plugin's role could not be given to its workspace's", () =>
    controlDrizzleOf(control).execute(
      sql`grant ${roleNamed(nameOf(role))} to ${roleNamed(role.database)} with inherit true, set false`,
    ),
  );
}

/**
 * Lets the workspace's role become its plugin's too, until it is held again (`holdPluginRole`):
 * only so may it give that role what is its own in its database.
 */
export async function lendPluginRole(control: ControlDatabase, role: PluginRoleOf): Promise<void> {
  await made("the plugin's role could not be lent to its workspace's", () =>
    controlDrizzleOf(control).execute(
      sql`grant ${roleNamed(nameOf(role))} to ${roleNamed(role.database)} with inherit true, set true`,
    ),
  );
}

/** Lets a plugin's role sign in, or keeps it from it. What it has open stays open. */
export async function letPluginRoleIn(
  control: ControlDatabase,
  role: PluginRoleOf,
  signsIn: boolean,
): Promise<void> {
  await made("whether the plugin's role signs in could not be changed", () =>
    controlDrizzleOf(control).execute(
      sql`alter role ${roleNamed(nameOf(role))} with ${sql.raw(signsIn ? "login" : "nologin")}`,
    ),
  );
}

/** Takes a plugin's role out of a role it was made a member of. */
export async function takePluginRoleOut(
  control: ControlDatabase,
  role: PluginRoleOf,
  above: string,
): Promise<void> {
  await made("the plugin's role could not be taken out of another", () =>
    controlDrizzleOf(control).execute(
      sql`revoke ${sql.identifier(above)} from ${roleNamed(nameOf(role))}`,
    ),
  );
}

/** Drops a plugin's role, which owns nothing any more, and what it was let into with it. One that is not there is dropped. */
export async function dropPluginRole(control: ControlDatabase, role: PluginRoleOf): Promise<void> {
  const name = nameOf(role);
  if (!(await readRoles(control, [name])).has(name)) {
    return;
  }
  const db = controlDrizzleOf(control);
  await made("the plugin's role could not be dropped", async () => {
    await db.execute(
      sql`revoke all on database ${roleNamed(role.database)} from ${roleNamed(name)}`,
    );
    await db.execute(sql`drop role if exists ${roleNamed(name)}`);
  });
}
