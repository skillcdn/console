// The roles plugins sign in to the database as (ADR-0051, ADR-0148), apart from the schemas they
// work in: whoever makes a role is not always whoever owns the schema. A single console's
// database user makes both. Where a deployment holds several workspaces a workspace's own role
// makes no role, and its plugins' are made for it by the control database's role, each with a
// limit and let into that workspace's database alone (ADR-0372): the same port, handed in by
// whoever holds that database.
import { PluginRefusal } from "@skillcdn/console/plugin";
import { sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../db/client.js";

/** What a role may hold that a plugin's never does: the column that says so, and how it is taken. */
export const ROLE_POWERS = [
  ["rolsuper", "nosuperuser"],
  ["rolcreatedb", "nocreatedb"],
  ["rolcreaterole", "nocreaterole"],
  ["rolreplication", "noreplication"],
  ["rolbypassrls", "nobypassrls"],
] as const;

/** What a plugin's role is brought to. */
export interface PluginRoleShape {
  /** The schema it works in, which its search path names. */
  readonly schema: string;
  /** What the server keeps of its password (`scramVerifier`), and never the password. */
  readonly verifier: string;
  /** How many sessions it may hold at once, across every process. */
  readonly connections: number;
  /** How long one of its statements may run. */
  readonly statementMs: number;
}

/**
 * Who makes the roles of a database's plugins, and what they are called. Each step brings the
 * role to what it must be, whoever ran it last. What fails is thrown as a refusal that quotes no
 * statement, since one carries what the server keeps of a password; a step that met another
 * process's at the same moment throws {@link RoleChangedAtOnce}, and is to be tried again.
 */
export interface PluginRoles {
  /** What the role of a plugin is called at the server. */
  nameOf(key: string): string;
  /** Whether roles may be made here at all. Rejects where that could not be asked. */
  available(): Promise<boolean>;
  /**
   * Makes the role, unable to sign in, or brings the one there to its password, its limit and
   * its settings, with none of the powers no plugin's role holds; and lets whoever the console
   * signs in as hold what it holds. Whether it may sign in is as it was.
   */
  make(key: string, shape: PluginRoleShape): Promise<void>;
  /** Lets whoever the console signs in as hold what the role holds, and never become it. */
  hold(key: string): Promise<void>;
  /** Lets whoever the console signs in as become the role too, until it is held again (`hold`): only so may one role give another what is its own. */
  lend(key: string): Promise<void>;
  /** Takes the role out of another it was made a member of, where that may be done: what is left is read after it. */
  leave(key: string, above: string): Promise<void>;
  /** Lets the role sign in. */
  admit(key: string): Promise<void>;
  /** Keeps the role from signing in; what it has open stays open. */
  shut(key: string): Promise<void>;
  /** Drops the role, which owns nothing any more. One that is not there is dropped. */
  drop(key: string): Promise<void>;
}

/** The schema of a plugin, and its role where a console has its database to itself: its key, with `-` as `_`, after `plugin_`. */
export function sqlNameOf(key: string): string {
  return `plugin_${key.replaceAll("-", "_")}`;
}

/** An identifier quoted for a statement that cannot take it as a parameter. */
export function quoted(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

/** A literal quoted for a statement that cannot take it as a parameter: a role's verifier, a setting. */
function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Whether the database refused a statement for want of a right (`42501`): a revoke by a role that
 * holds nothing on the schema. The ORM throws an error of its own with the driver's as its cause.
 */
export function refusedForWantOfRight(error: unknown): boolean {
  for (let at: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof at !== "object" || at === null) {
      return false;
    }
    if ("code" in at && at.code === "42501") {
      return true;
    }
    at = "cause" in at ? at.cause : undefined;
  }
  return false;
}

/** What the server says where two sessions changed the same thing at one moment, or the name was taken meanwhile. */
export const metAnotherSaid = (code: unknown, message: string): boolean =>
  code === "23505" ||
  code === "42710" ||
  code === "42P06" ||
  code === "40001" ||
  code === "40P01" ||
  (code === "XX000" && /tuple concurrently (?:updated|deleted)/.test(message));

/**
 * Whether the database refused a statement because another session changed the same thing at
 * the same moment: two processes that start together provision the same plugins, and a role, a
 * schema or a grant changed by two at once is refused for one of them ("tuple concurrently
 * updated", or the name taken meanwhile). Whoever was refused goes round again and finds it made.
 */
export function metAnother(error: unknown): boolean {
  for (let at: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof at !== "object" || at === null) {
      return false;
    }
    const code = "code" in at ? at.code : undefined;
    const message = "message" in at && typeof at.message === "string" ? at.message : "";
    if (metAnotherSaid(code, message)) {
      return true;
    }
    at = "cause" in at ? at.cause : undefined;
  }
  return false;
}

/** The statement that gives a role its password met another process's: said without the statement. */
export class RoleChangedAtOnce extends Error {
  /** What the database said, as a refusal names it: its code and words, and never the statement. */
  readonly told: PluginRefusal;

  constructor(told: PluginRefusal) {
    super(told.message);
    this.told = told;
  }
}

/**
 * What a statement that gave the plugin's role its password failed with, as a refusal that names
 * the role and gives the database's code and words, and nothing of the statement: the ORM's error
 * quotes the statement whole, what it gave as the password in it, in its message, beside it and
 * in its stack, and whatever is thrown here goes on to the log and to the plugin's
 * `plugin.failed` event. The words are the driver's own error's, beneath the ORM's: its message
 * and its detail, which say why without quoting the statement, and are cleared of what was given
 * (`password`, which is the verifier the statement carried) all the same. Nothing of what was
 * thrown is kept as the refusal's cause.
 */
export function roleRefusal(
  name: string,
  doing: "made" | "changed",
  error: unknown,
  password: string,
): PluginRefusal {
  let driver: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    const cause =
      typeof driver === "object" && driver !== null && "cause" in driver ? driver.cause : undefined;
    if (typeof cause !== "object" || cause === null) {
      break;
    }
    driver = cause;
  }
  // The ORM's error with nothing beneath it says nothing: its message is the statement.
  const told = driver === error && error instanceof Error && "query" in error ? undefined : driver;
  const field = (key: string): string | undefined => {
    const value =
      typeof told === "object" && told !== null
        ? (told as Readonly<Record<string, unknown>>)[key]
        : undefined;
    return typeof value === "string" && value.length > 0
      ? value.replaceAll(password, "[password]").slice(0, 300)
      : undefined;
  };
  const code = field("code");
  const message = field("message");
  const detail = field("detail");
  const words =
    message === undefined ? "" : `, ${message}${detail === undefined ? "" : ` (${detail})`}`;
  return new PluginRefusal(
    "plugin.unavailable",
    `the role ${quoted(name)} could not be ${doing}: the database answered ${code ?? "without a code"}${words}`,
  );
}

/**
 * The roles of a console that has its database to itself, made by the user it signs in to that
 * database as, which holds `CREATEROLE`: each is called as its plugin's schema is.
 */
export class OwnPluginRoles implements PluginRoles {
  private readonly database: Database;

  constructor(database: Database) {
    this.database = database;
  }

  nameOf(key: string): string {
    return sqlNameOf(key);
  }

  async available(): Promise<boolean> {
    const result = await drizzleOf(this.database).execute<{ able: boolean }>(
      sql`select (rolcreaterole or rolsuper) as able from pg_roles where rolname = current_user`,
    );
    return result.rows[0]?.able === true;
  }

  async make(key: string, shape: PluginRoleShape): Promise<void> {
    const db = drizzleOf(this.database);
    const name = this.nameOf(key);
    const roles = await db.execute<Record<(typeof ROLE_POWERS)[number][0], boolean>>(
      sql`select ${sql.raw(ROLE_POWERS.map(([column]) => column).join(", "))} from pg_roles where rolname = ${name}`,
    );
    const role = roles.rows[0];
    // Only a power the role holds is named to be taken: a database user that is no superuser
    // may not name SUPERUSER at all, nor CREATEDB without holding it, even to say "no".
    const taken = ROLE_POWERS.filter(([column]) => role?.[column] === true).map(
      ([, without]) => without,
    );
    // The statement carries what the server keeps of the password, not the password: a server
    // that logs its statements writes this one down, and so does whatever the ORM throws.
    const statement =
      role !== undefined
        ? `alter role ${quoted(name)} with noinherit ${taken.join(" ")} connection limit ${shape.connections} password ${literal(shape.verifier)}`
        : `create role ${quoted(name)} with nologin noinherit nocreatedb nocreaterole nosuperuser connection limit ${shape.connections} password ${literal(shape.verifier)}`;
    try {
      await db.execute(sql.raw(statement));
    } catch (error) {
      // What the ORM throws quotes the statement whole, the verifier in it.
      const told = roleRefusal(
        name,
        role === undefined ? "made" : "changed",
        error,
        shape.verifier,
      );
      throw metAnother(error) ? new RoleChangedAtOnce(told) : told;
    }
    await this.hold(key);
    await db.execute(
      sql.raw(`alter role ${quoted(name)} set search_path = ${quoted(shape.schema)}`),
    );
    await db.execute(
      sql.raw(
        `alter role ${quoted(name)} set statement_timeout = ${literal(`${shape.statementMs}ms`)}`,
      ),
    );
  }

  /**
   * The console's user holds what the role holds, which whoever made a role may give itself:
   * only so may a user that is no superuser end the role's sessions, at purge and when a
   * transaction ran past its time, and drop what the role owns. Never the other way round: the
   * role is a member of nothing, and the console's user may not become it (`set false`).
   */
  async hold(key: string): Promise<void> {
    await this.run(
      `grant ${quoted(this.nameOf(key))} to current_user with inherit true, set false`,
    );
  }

  async lend(key: string): Promise<void> {
    await this.run(`grant ${quoted(this.nameOf(key))} to current_user with inherit true, set true`);
  }

  async leave(key: string, above: string): Promise<void> {
    try {
      await this.run(`revoke ${quoted(above)} from ${quoted(this.nameOf(key))}`);
    } catch (error) {
      if (!refusedForWantOfRight(error)) {
        throw error;
      }
    }
  }

  async admit(key: string): Promise<void> {
    await this.run(`alter role ${quoted(this.nameOf(key))} login`);
  }

  async shut(key: string): Promise<void> {
    await this.run(`alter role ${quoted(this.nameOf(key))} nologin`);
  }

  async drop(key: string): Promise<void> {
    await this.run(`drop role if exists ${quoted(this.nameOf(key))}`);
  }

  private async run(statement: string): Promise<void> {
    await drizzleOf(this.database).execute(sql.raw(statement));
  }
}
