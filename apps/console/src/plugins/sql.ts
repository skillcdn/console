// A schema and a login role of a plugin's own (ADR-0051, docs/specs/plugins/records-and-sql.md,
// "SQL"): what the capability `storage:sql` opens. Enabling creates `plugin_<key>` and the role of
// the same name, with rights on that schema and nothing else, a search path of its own, a statement
// timeout and a connection limit. The role's password is a keyed hash every process of the
// deployment arrives at by itself, kept nowhere (ADR-0148): the `api`, the `worker` and the
// `migrate` role each provision what they find enabled, and none of them takes the role from
// another. The plugin's migrations are applied as the role, and `ctx.sql` runs on a pool of the
// role in the parent, its results bounded. Purge drops the schema and the role with whatever the
// role owns.
//
// The role may use no schema of the console's (ADR-0133): a role that may use a schema may name a
// table in it, and naming a table takes a lock on it before any right on the table is asked for.
// What every role holds through PUBLIC is taken from PUBLIC, which only a schema's owner may do;
// where the console's role may not, provisioning is refused with what the owner runs.
import { createHash, createHmac, pbkdf2Sync, randomBytes, randomInt } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { Socket } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  MAX_PLUGIN_SQL_ROWS,
  PLUGIN_LIFECYCLE_MS,
  PLUGIN_SQL_CONNECTIONS,
  PLUGIN_SQL_STATEMENT_MS,
  PluginRefusal,
} from "@skillcdn/console/plugin";
import { sql } from "drizzle-orm";
import { type Client, Pool, type PoolClient, Query, type QueryConfig } from "pg";
import {
  answeredWithin,
  type Database,
  drizzleOf,
  openClient,
  poolEnd,
  queryTimeoutOf,
  SERVING_CONNECT_MS,
  SESSION_OPTIONS,
  sslOf,
  unanswered,
} from "../db/client.js";
import { MigrationLockHeldError, takeMigrationLock } from "../db/migrate.js";
import { NAMING_POLICIES, type NamingPolicy, turnedTo } from "../db/policies.js";
import type { Logger } from "../logger.js";
import type { Came } from "./host-share.js";
import {
  metAnother,
  OwnPluginRoles,
  type PluginRoles,
  quoted,
  ROLE_POWERS,
  RoleChangedAtOnce,
  refusedForWantOfRight,
  sqlNameOf,
} from "./sql-roles.js";

export { roleRefusal, sqlNameOf } from "./sql-roles.js";

/** The bytes a result may hold as JSON: `MAX_PLUGIN_MESSAGE_BYTES`, measured before it crosses to the host. */
const RESULT_BYTES_AT_MOST = 4 * 1024 * 1024;
/**
 * What the database may send for one statement of a plugin's before its connection is ended: twice
 * what its result may hold, in rows and in bytes. A result is measured once it is whole, in the
 * memory of a process every workspace shares, and a statement makes one as long as it likes, of
 * rows, of one value, of notices or of an error's words. So what comes is counted as it comes.
 */
const ANSWER_ROWS_AT_MOST = 2 * MAX_PLUGIN_SQL_ROWS;
const ANSWER_BYTES_AT_MOST = 2 * RESULT_BYTES_AT_MOST;
/**
 * What the statements of one migration's file may answer together, in bytes. Nobody reads it, and
 * it is dropped as it comes, so that a migration is not refused for how many rows a workspace has:
 * this is only the end of an answer that has none.
 */
const MIGRATION_ANSWER_BYTES_AT_MOST = 256 * 1024 * 1024;
/** What is said of the words of an error the database answered, in characters: a statement writes them as long as it likes. */
const ERROR_CHARS_AT_MOST = 2_000;
/** How long an open transaction waits for its plugin before it is ended. */
const TRANSACTION_TTL_MS = 60_000;
/** How long purge waits for a session of the role to be gone, once it told the server to end it. */
const SESSION_END_MS = 5_000;
/** How often provisioning goes round again where another process changed the same thing at once. */
const PROVISION_ATTEMPTS = 8;
/**
 * How long a session of the role a process is done with stays in that process's pool. The role's
 * sessions are the deployment's, four in all, and each process may open as many: a session kept
 * idle for long is one another process's statement is refused for. Long enough for the
 * statements of one command to share a session, short enough to give it back between two.
 */
export const IDLE_SESSION_MS = 2_000;
/**
 * How long a statement waits, step by step, where the server said every session of the role is
 * taken: past the time an idle one is given back in, so that a process that is only done with
 * its sessions holds nobody up, and no longer than a caller waits for a connection anyway.
 */
export const SESSION_WAITS_MS: readonly number[] = [100, 200, 400, 800, 1_600, 1_600];
/** What a statement is told once it waited that long and every session was still taken. */
const SESSIONS_TAKEN =
  "every connection of the plugin's role is taken, across the processes of the deployment, and stayed so while this statement waited for one: fewer of the plugin's statements at once, or shorter transactions, leave one free";
/**
 * How long a wait for the migrations' lock that ran out is gone on from: whoever asks within it
 * asks once and waits no more. Past it the lock may be another run's, and is waited for anew.
 */
const LOCK_WAIT_KEPT_MS = 60_000;
/** What is asked on the session of that lock is answered from memory, or not at all. */
const LOCK_STATEMENT_MS = 10_000;
const MIGRATION_NAME = /^\d{4}-[a-z0-9-]+\.sql$/;
export interface PluginSqlOptions {
  readonly database: Database;
  /**
   * The console's own connection string and authority, from which the role's connections are
   * made, and whose password the role's is derived from (ADR-0148).
   */
  readonly connectionString: string;
  readonly ca: string | undefined;
  readonly logger: Logger;
  /**
   * Who makes the plugins' roles, where the console's own user may not: left out, that user does
   * (`CREATEROLE`), in its own database.
   */
  readonly roles?: PluginRoles | undefined;
  /**
   * Whether a role that is what provisioning leaves is left as it is: for a process that is
   * built and taken down as its workspace is used, whose roles are made at another database,
   * which it is then not asked. Left out, every start brings each role to what it must be.
   */
  readonly keepsFit?: boolean | undefined;
  /** Told what the driver read for a plugin, once a statement, whatever became of it. */
  readonly came?: ((key: string, what: Came) => void) | undefined;
  /** How long an open transaction waits for its plugin; a minute unless a test says otherwise. */
  readonly transactionMs?: number | undefined;
  /** How long one migration of a plugin's may run; what a step of a plugin's life has unless a test says otherwise. */
  readonly migrationMs?: number | undefined;
  /** How long a run waits for the migrations' lock: a moment where left out, since the process serves, and longer for the `migrate` role. */
  readonly lockWaitMs?: number | undefined;
  /** How long a session of a plugin's role waits to be let in: {@link SERVING_CONNECT_MS} where left out, and longer for the `migrate` role. */
  readonly connectTimeoutMs?: number | undefined;
  /** How long one statement may run; the package's bound unless a test says otherwise. */
  readonly statementMs?: number | undefined;
  /** How long a session the process is done with stays in its pool; {@link IDLE_SESSION_MS} unless a test says otherwise. */
  readonly idleSessionMs?: number | undefined;
  /** The steps a statement waits in for a session of the role; {@link SESSION_WAITS_MS} unless a test says otherwise. */
  readonly sessionWaitsMs?: readonly number[] | undefined;
  /**
   * Aborted when the time the process has to end is over (`stop.ts`): every session of a plugin's
   * is ended then, whatever it runs and whatever timeout it set itself, and the migrations' lock
   * is let go of.
   */
  readonly over?: AbortSignal | undefined;
}

/** The refusal of a statement whose answer was cut off, and its connection with it. */
class AnswerWithoutEnd extends PluginRefusal {}

/** A text of statements whose rows nobody reads: the driver drops each as it comes, and keeps none. */
class Unread extends Query {
  // What the driver calls with a row, which its types leave out.
  handleDataRow(): void {}
}

/** Runs a migration's text on a connection within its time, and resolves once it is through. */
function runUnread(
  client: PoolClient,
  text: string,
  within: ReturnType<typeof answeredUntil>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    client.query(
      Object.assign(
        new Unread(text, (error: Error | undefined) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        }),
        within,
      ),
    );
  });
}

/** How what comes on a connection is bounded. */
interface Answers {
  /** Whether a migration runs on the connection, whose answers nobody reads. */
  unread: boolean;
}

/** What an error of the database says, cut to what is worth reading. */
function wordsOf(error: unknown): string {
  const words = error instanceof Error ? error.message : String(error);
  return words.length > ERROR_CHARS_AT_MOST ? `${words.slice(0, ERROR_CHARS_AT_MOST)}…` : words;
}

/**
 * Counts what comes on a connection of a plugin's role since the last statement was answered, and
 * ends the connection past {@link ANSWER_BYTES_AT_MOST} or {@link ANSWER_ROWS_AT_MOST}: whatever
 * waits on it is refused with that, and the server ends the statement as it finds nobody there.
 * `came` is told of all of it, an answer that is cut off or refused after it too: it was read.
 * Where a migration runs its rows are not counted, and its bytes have a bound of their own.
 */
function boundAnswers(client: PoolClient, came: (what: Came) => void): Answers {
  const answers: Answers = { unread: false };
  // The driver's own connection, which its types do not name.
  const { connection } = client as unknown as {
    readonly connection: NodeJS.EventEmitter & { readonly stream: Socket };
  };
  const { stream } = connection;
  let bytes = 0;
  let rows = 0;
  let values = 0;
  const over = (): void => {
    if (bytes > 0) {
      came({ bytes, rows, values });
    }
    bytes = 0;
    rows = 0;
    values = 0;
  };
  const end = (words: string): void => {
    stream.destroy(new AnswerWithoutEnd("plugin.too_many", words));
  };
  // Before the driver reads the piece, which may say that the statement is over: its bytes are that one's.
  stream.prependListener("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (answers.unread) {
      if (bytes > MIGRATION_ANSWER_BYTES_AT_MOST) {
        end(
          `its statements answer more than ${MIGRATION_ANSWER_BYTES_AT_MOST} bytes, which nobody reads; write "perform" in a "do" block in place of a "select" that is run for what it does`,
        );
      }
    } else if (bytes > ANSWER_BYTES_AT_MOST) {
      end(`a result holds ${RESULT_BYTES_AT_MOST} bytes at most`);
    }
  });
  connection.on("dataRow", (row: { readonly fields: { readonly length: number } }) => {
    rows += 1;
    values += row.fields.length;
    if (rows > ANSWER_ROWS_AT_MOST && !answers.unread) {
      end(`a result holds ${MAX_PLUGIN_SQL_ROWS} rows at most`);
    }
  });
  connection.on("readyForQuery", over);
  stream.once("close", over);
  return answers;
}

export interface SqlResult {
  readonly rows: readonly Record<string, unknown>[];
  readonly rowCount: number;
}

/**
 * The console's own schemas: its tables, the record of its migrations, the transcript and the
 * feeds' order. No plugin's role may use any of them, nor another plugin's schema (ADR-0133).
 */
export const CONSOLE_SCHEMAS: readonly string[] = ["public", "drizzle", "transcript", "feed_order"];

/** Schemas as a refusal names them. */
function schemasNamed(schemas: readonly string[]): string {
  return `${schemas.length === 1 ? "the schema" : "the schemas"} ${schemas.map(quoted).join(", ")}`;
}

/**
 * What the database's owner runs, once, where the console's role may not take from PUBLIC what
 * it holds on the schemas named: the console's role is given by name what it may have had through
 * PUBLIC, then PUBLIC loses it.
 */
export function closingStatement(schemas: readonly string[], consoleUser: string): string {
  return schemas
    .map(
      (schema) =>
        `GRANT USAGE, CREATE ON SCHEMA ${quoted(schema)} TO ${quoted(consoleUser)}; REVOKE ALL ON SCHEMA ${quoted(schema)} FROM PUBLIC;`,
    )
    .join(" ");
}

/** How many rounds a verifier's key is derived with: what PostgreSQL derives its own with. */
const SCRAM_ITERATIONS = 4096;

/**
 * A password as PostgreSQL keeps one (SCRAM-SHA-256, RFCs 5802 and 7677): a salt, and two keys
 * derived from the password, by which the server tells that a login knows it and from which the
 * password cannot be had. A plugin's role is given its password in this form, never as it is: a
 * server that logs its statements (`log_statement` of `ddl` or more) writes the statement down
 * whole, and what stands in it then is no credential. The password is drawn here from letters,
 * digits, `-` and `_`, which the preparation the protocol asks of a password leaves as they are.
 */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16)): string {
  const salted = pbkdf2Sync(password, salt, SCRAM_ITERATIONS, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

/** What the derivation is for: nothing else hashes these words with the database's password. */
const ROLE_PASSWORD_LABEL = "skillcdn-console plugin role password v1";

/**
 * The password of a plugin's role (ADR-0148): a keyed hash of the role's name, keyed with the
 * password the console itself signs in to the database with. Every process of a deployment holds
 * that one, the `migrate` role and a `worker` given nothing but the database's address among
 * them, so each arrives at the same password with nothing kept anywhere and nothing passed
 * between them. Whoever holds the key may give the role any password already, so the hash hands
 * nobody a power they lacked, and it says nothing of the key to whoever learned its result.
 * Nothing where the address carries no password: no plugin gets a schema there. Letters, digits,
 * `-` and `_`, which the preparation the protocol asks of a password leaves as they are.
 */
export function rolePassword(connectionString: string, name: string): string | undefined {
  let key: string;
  try {
    const { password, searchParams } = new URL(connectionString);
    // The driver lets a user or a password among an address's parameters win over the ones
    // before the host: the console would then sign in with another password than the key read
    // here, and a plugin's pool, made from the same address, as the console's own user.
    if (searchParams.has("user") || searchParams.has("password")) {
      return undefined;
    }
    try {
      // As the driver reads it, so that one password written two ways is one key.
      key = decodeURIComponent(password);
    } catch {
      key = password;
    }
  } catch {
    return undefined;
  }
  if (key.length === 0) {
    return undefined;
  }
  // The label and the name are two fields: a zero byte, which neither holds, stands between them.
  return createHmac("sha256", key)
    .update(ROLE_PASSWORD_LABEL)
    .update(Buffer.from([0]))
    .update(name)
    .digest("base64url");
}

/** What a deployment whose database address carries no password is told. */
const NO_PASSWORD =
  "storage:sql needs the database's address to carry its user and password before the host (postgres://user:password@host/database), and neither among its parameters: a plugin's role is given a password derived from it, which every process of the deployment arrives at";

/**
 * What the process waits for an answer to a question that may take all the time left to what it is
 * asked in, on the clock of `performance.now()`: a plugin's migration, or a transaction of a
 * plugin's. Either may set its statements any timeout, or none, and is ended at the server once
 * its time is over; the bound of the pool's statements is not theirs. Questions asked together
 * wait for each other within the same time, since each may take all that is left.
 */
const answeredUntil = (until: number): { readonly query_timeout: number } => ({
  query_timeout: queryTimeoutOf(Math.max(0, until - performance.now())),
});

/** A transaction a plugin opened and has not ended. */
interface OpenTransaction {
  /** The plugin that opened it, and the only one it answers. */
  readonly key: string;
  readonly client: PoolClient;
  /** When its time is over, on the clock of `performance.now()`. */
  readonly until: number;
  timer: NodeJS.Timeout | undefined;
  /** How many of its statements are with the database now, the one that ends it among them. */
  running: number;
  /** Its commit or its rollback was sent and has not come back: it takes nothing more. */
  closing: boolean;
  /** Why the console ended it, where it did: what a statement cut short is told. */
  over: "time" | "stopped" | undefined;
}

/** What a plugin's migrations are refused with where only the migrations' lock was in their way, held by another run or lost, or the process stopped: tried again later, they go through. */
export class MigrationsWaitRefusal extends PluginRefusal {}

export class PluginSqlService {
  private readonly options: PluginSqlOptions;
  private readonly roles: PluginRoles;
  /**
   * The plugins whose role this process found fit to sign in as: provisioned here, or made by
   * another process of the deployment and seen to reach nothing of the console's.
   */
  private readonly ready = new Set<string>();
  /** The sessions that apply a migration now, each with its plugin: what a stop ends. */
  private readonly migrating = new Map<PoolClient, string>();
  /** How what comes on each session of a plugin's role is bounded. */
  private readonly answers = new WeakMap<PoolClient, Answers>();
  private readonly stopping = new AbortController();
  private readonly pools = new Map<string, { readonly pool: Pool; close(): Promise<void> }>();
  private readonly transactions = new Map<string, OpenTransaction>();
  private counter = 0;
  private saidNoPassword = false;
  /** The last wait for the migrations' lock that ran out: when it began and when it was given up. */
  private lockWait: { readonly since: number; readonly gaveUpAt: number } | undefined;

  constructor(options: PluginSqlOptions) {
    this.options = options;
    this.roles = options.roles ?? new OwnPluginRoles(options.database);
  }

  /**
   * Whether a plugin may get a schema here: roles may be made for it, by the console's database
   * user (`CREATEROLE`) unless others are its to ask, and the database's address carries the
   * password a plugin's role's is derived from.
   */
  async available(): Promise<boolean> {
    if (rolePassword(this.options.connectionString, "plugin_") === undefined) {
      if (!this.saidNoPassword) {
        this.saidNoPassword = true;
        this.options.logger.warn(NO_PASSWORD);
      }
      return false;
    }
    try {
      return await this.roles.available();
    } catch (error) {
      this.options.logger.warn(
        { err: error },
        "whether plugins may have schemas could not be read",
      );
      return false;
    }
  }

  /**
   * The console's schemas and the plugins' that PUBLIC holds a right on: every role may use
   * such a schema, a plugin's among them.
   */
  private async openToPublic(): Promise<string[]> {
    const result = await drizzleOf(this.options.database).execute<{ schema: string }>(sql`
      select n.nspname as schema from pg_namespace n
      where (n.nspname in (${sql.join(
        CONSOLE_SCHEMAS.map((schema) => sql`${schema}`),
        sql`, `,
      )}) or starts_with(n.nspname, 'plugin_'))
        and exists (
          select 1 from aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
          where a.grantee = 0)
      order by n.nspname`);
    return result.rows.map((row) => row.schema);
  }

  /**
   * The console's schemas and the other plugins' that the plugin's role may use or create in,
   * by a grant of its own or through PUBLIC: none, once it is provisioned.
   */
  private async reachableBy(key: string): Promise<string[]> {
    const schema = sqlNameOf(key);
    const role = this.roles.nameOf(key);
    const result = await drizzleOf(this.options.database).execute<{ schema: string }>(sql`
      select n.nspname as schema from pg_namespace n
      where (n.nspname in (${sql.join(
        CONSOLE_SCHEMAS.map((schema) => sql`${schema}`),
        sql`, `,
      )}) or (starts_with(n.nspname, 'plugin_') and n.nspname <> ${schema}))
        and has_schema_privilege(${role}::name, n.oid, 'USAGE, CREATE')
      order by n.nspname`);
    return result.rows.map((row) => row.schema);
  }

  /**
   * Takes from PUBLIC what it holds on the console's schemas and the plugins', so that no
   * plugin's role can name a table there (ADR-0133). Only a schema's owner may: where the
   * console's role is not, and PUBLIC keeps its right, `storage:sql` is refused with the statement
   * the database's owner runs. Every role of the database loses what it had through PUBLIC, which
   * the log says.
   */
  private async closeToPublic(): Promise<void> {
    const open = await this.openToPublic();
    if (open.length === 0) {
      return;
    }
    const db = drizzleOf(this.options.database);
    for (const schema of open) {
      try {
        await db.execute(sql.raw(`revoke all on schema ${quoted(schema)} from public`));
      } catch (error) {
        // A role with no right on the schema is refused outright; one with a right it may not
        // pass on is only warned, and nothing is revoked. Both are seen below.
        if (!refusedForWantOfRight(error)) {
          throw error;
        }
      }
    }
    const still = await this.openToPublic();
    const closed = open.filter((schema) => !still.includes(schema));
    if (closed.length > 0) {
      this.options.logger.warn(
        { schemas: closed },
        "PUBLIC may no longer use these schemas, so that no plugin's role can name a table of the console's; a role of this database that used them through PUBLIC is to be granted USAGE by name",
      );
    }
    if (still.length > 0) {
      const user = await db.execute<{ user: string }>(sql`select current_user as user`);
      throw new PluginRefusal(
        "plugin.unavailable",
        `storage:sql needs ${schemasNamed(still)} closed to every role not granted it by name, and only a schema's owner may close it, which the console's database user is not. The database's owner runs, once: ${closingStatement(still, user.rows[0]?.user ?? "")}`,
      );
    }
  }

  /**
   * Makes the plugin's schema and role, or brings them to what they must be, the role's password
   * among it: the one every process of the deployment arrives at (ADR-0148), so that a process
   * that provisions takes the role from no other. The role may use and create in its schema and
   * use no other of the console's or the plugins'; its statements time out and its connections
   * are few. Refused, with nothing made, where the console's schemas cannot be closed to PUBLIC.
   * Where another process changed the same role, schema or grant at the same moment, it goes
   * round again: every statement here brings a thing to what it must be, whoever ran it last.
   */
  async provision(key: string): Promise<void> {
    const password = rolePassword(this.options.connectionString, this.roles.nameOf(key));
    if (password === undefined) {
      throw new PluginRefusal("plugin.unavailable", NO_PASSWORD);
    }
    if (this.options.keepsFit === true && (await this.kept(key))) {
      return;
    }
    for (let attempt = 1; ; attempt += 1) {
      try {
        await this.provisionOnce(key, password);
        return;
      } catch (error) {
        const again = error instanceof RoleChangedAtOnce || metAnother(error);
        if (again && attempt < PROVISION_ATTEMPTS) {
          await delay(randomInt(10, 60 * attempt));
          continue;
        }
        if (error instanceof RoleChangedAtOnce) {
          throw new PluginRefusal(
            "plugin.unavailable",
            `${error.told.message}; it was tried ${PROVISION_ATTEMPTS} times, and other processes kept changing the role at the same moment`,
          );
        }
        throw error;
      }
    }
  }

  /**
   * Whether the plugin's role is what provisioning leaves and signs in with the password this
   * process arrives at, so that there is nothing to bring about.
   */
  private async kept(key: string): Promise<boolean> {
    try {
      await this.fit(key);
      const client = await this.pool(key).connect();
      client.release();
      return true;
    } catch (error) {
      if ((error as { code?: unknown }).code === "53300") {
        // Every session of the role is taken, which is asked once who signs in is known.
        return true;
      }
      this.ready.delete(key);
      return false;
    }
  }

  private async provisionOnce(key: string, password: string): Promise<void> {
    await this.closeToPublic();
    const db = drizzleOf(this.options.database);
    const schema = sqlNameOf(key);
    const role = this.roles.nameOf(key);
    await db.execute(sql.raw(`create schema if not exists ${quoted(schema)}`));
    // The schema is its role's alone, whatever default privileges the database's keeper set.
    await db.execute(sql.raw(`revoke all on schema ${quoted(schema)} from public`));
    await this.roles.make(key, {
      schema,
      verifier: scramVerifier(password),
      connections: PLUGIN_SQL_CONNECTIONS,
      statementMs: this.options.statementMs ?? PLUGIN_SQL_STATEMENT_MS,
    });
    await db.execute(sql.raw(`grant usage, create on schema ${quoted(schema)} to ${quoted(role)}`));
    await this.giveOwn(key);
    // What the role was given by name elsewhere, by whoever gave it.
    for (const other of await this.reachableBy(key)) {
      try {
        await db.execute(sql.raw(`revoke all on schema ${quoted(other)} from ${quoted(role)}`));
      } catch (error) {
        if (!refusedForWantOfRight(error)) {
          throw error;
        }
      }
    }
    // And what it was made a member of: a role it may become, whatever rights that one holds.
    for (const granted of await this.memberOf(role)) {
      await this.roles.leave(key, granted);
    }
    const reachable = await this.reachableBy(key);
    const member = await this.memberOf(role);
    if (reachable.length > 0 || member.length > 0) {
      // Refused for every process of the deployment, not for this one alone: the role signs in
      // nowhere until it is provisioned again, and what it holds open is ended.
      this.ready.delete(key);
      await this.shut(key);
      const undo = [
        ...reachable.map((other) => `REVOKE ALL ON SCHEMA ${quoted(other)} FROM ${quoted(role)};`),
        ...member.map((granted) => `REVOKE ${quoted(granted)} FROM ${quoted(role)};`),
      ];
      const holds = [
        ...(reachable.length > 0 ? [`may use ${schemasNamed(reachable)}`] : []),
        ...(member.length > 0 ? [`is a member of ${member.map(quoted).join(", ")}`] : []),
      ];
      throw new PluginRefusal(
        "plugin.unavailable",
        `the role ${quoted(role)} ${holds.join(" and ")}, which no plugin's role may, and the console's database user may not take it back. The database's owner runs, once: ${undo.join(" ")}`,
      );
    }
    // Only now may the role sign in. It is made unable to, and one that was shut after a refusal
    // stays shut through every statement above: no process comes back as a role that is not yet
    // seen to be fit.
    await this.roles.admit(key);
    this.ready.add(key);
  }

  /**
   * Gives the plugin's role what is in its schema and is the console's user's: as a backup
   * restored without its owners leaves it, or a console taken in as a workspace (ADR-0370). The
   * role would be refused all of it. The row policies of those tables that named whoever the
   * plugin worked as there name the role instead: where row security holds for a table's owner
   * too, the plugin would find it empty. The console's user may become the role for as long as
   * this takes, and becomes it for nothing.
   */
  private async giveOwn(key: string): Promise<void> {
    const db = drizzleOf(this.options.database);
    const schema = sqlNameOf(key);
    // What a table brings with it, a type of its rows, a sequence of its own, goes with the table.
    // What a range brings, the functions that make one, is the server's own whoever made the range:
    // given to the role, it would be in the way of dropping what the role owns, at a purge.
    const { rows } = await db.execute<{ one: string }>(sql`
      select 'table ' || format('%I.%I', n.nspname, c.relname) as one
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = ${schema} and pg_get_userbyid(c.relowner) = current_user
        and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
        and not exists (
          select 1 from pg_depend d
          where d.classid = 'pg_class'::regclass and d.objid = c.oid
            and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0 and d.deptype in ('a', 'i'))
      union all
      select 'routine ' || p.oid::regprocedure::text
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = ${schema} and pg_get_userbyid(p.proowner) = current_user
        and not exists (
          select 1 from pg_depend d
          where d.classid = 'pg_proc'::regclass and d.objid = p.oid
            and d.refclassid = 'pg_type'::regclass and d.deptype = 'i')
      union all
      select 'type ' || format('%I.%I', n.nspname, t.typname)
      from pg_type t join pg_namespace n on n.oid = t.typnamespace
        left join pg_class r on r.oid = t.typrelid
      where n.nspname = ${schema} and pg_get_userbyid(t.typowner) = current_user
        and t.typtype <> 'm' and (t.typrelid = 0 or r.relkind = 'c')
        and not exists (select 1 from pg_type e where e.typarray = t.oid)
      order by 1`);
    if (rows.length === 0) {
      return;
    }
    const role = quoted(this.roles.nameOf(key));
    const { rows: policies } = await db.execute<NamingPolicy & Record<string, unknown>>(
      sql.raw(NAMING_POLICIES),
    );
    const turned = policies
      .filter((one) => one.schema === schema)
      .flatMap((one) => {
        const roles = turnedTo(one, this.roles.nameOf(key));
        return roles === undefined
          ? []
          : [`alter policy ${one.policy} to ${roles.map(quoted).join(", ")}`];
      });
    await this.roles.lend(key);
    try {
      await db.transaction(async (tx) => {
        for (const { one } of rows) {
          // As the server itself writes the name, quoted where it must be.
          await tx.execute(sql.raw(`alter ${one} owner to ${role}`));
        }
        for (const policy of turned) {
          await tx.execute(sql.raw(policy));
        }
      });
    } catch (error) {
      if (refusedForWantOfRight(error)) {
        // Another process that provisions took back what this one was lent.
        throw new RoleChangedAtOnce(
          new PluginRefusal(
            "plugin.unavailable",
            `what is in the schema ${quoted(schema)} belongs to the console's database user, which could not give it to the role ${role}`,
          ),
        );
      }
      throw error;
    } finally {
      await this.roles.hold(key);
    }
    this.options.logger.info(
      { plugin: key, given: rows.length },
      "what was in the plugin's schema belonged to the console's database user, and is its role's now",
    );
  }

  /** The roles a plugin's role was made a member of, which it never is by the console's doing. */
  private async memberOf(name: string): Promise<string[]> {
    const result = await drizzleOf(this.options.database).execute<{ granted: string }>(sql`
      select g.rolname as granted
      from pg_auth_members m
      join pg_roles r on r.oid = m.member
      join pg_roles g on g.oid = m.roleid
      where r.rolname = ${name}
      order by g.rolname`);
    return result.rows.map((row) => row.granted);
  }

  /**
   * Keeps a role that may not be used from signing in, in this process and in every other, and
   * ends the sessions it has: what a refusal of provisioning leaves behind it. What cannot be
   * done of it is said in the log, and the refusal stands either way.
   */
  private async shut(key: string): Promise<void> {
    const pool = this.pools.get(key);
    if (pool !== undefined) {
      this.pools.delete(key);
      void pool.close().catch(() => undefined);
    }
    try {
      await this.roles.shut(key);
      await drizzleOf(this.options.database).execute(
        sql`select pg_terminate_backend(pid) from pg_stat_activity where usename = ${this.roles.nameOf(key)} and pid <> pg_backend_pid()`,
      );
    } catch (error) {
      this.options.logger.error(
        { err: error, plugin: key },
        "a plugin's role that may not be used could not be kept from signing in",
      );
    }
  }

  /**
   * Whether this process may sign in as the plugin's role: it provisioned the plugin itself, or
   * another process of the deployment did, a `worker` started before an administrator enabled the
   * plugin in the `api` say, and the role is seen here to be what provisioning leaves: one that
   * signs in, holds no power, has its schema and may use none of the console's. Nothing is made
   * or changed on this way; a role that is not so waits for whoever provisions it.
   */
  private async fit(key: string): Promise<void> {
    if (this.ready.has(key)) {
      return;
    }
    const role = this.roles.nameOf(key);
    if (rolePassword(this.options.connectionString, role) === undefined) {
      throw new PluginRefusal("plugin.unavailable", NO_PASSWORD);
    }
    const found = await drizzleOf(this.options.database).execute<{ fit: boolean }>(
      sql`select (r.rolcanlogin
                  and not (${sql.raw(ROLE_POWERS.map(([column]) => `r.${column}`).join(" or "))})
                  and not exists (select 1 from pg_auth_members m where m.member = r.oid)
                  and exists (select 1 from pg_namespace n where n.nspname = ${sqlNameOf(key)})) as fit
          from pg_roles r where r.rolname = ${role}`,
    );
    if (found.rows[0]?.fit !== true || (await this.reachableBy(key)).length > 0) {
      throw new PluginRefusal("plugin.unavailable", "the plugin's schema is not provisioned");
    }
    this.ready.add(key);
  }

  /** The pool of the plugin's role, signed in with the password every process arrives at. */
  private pool(key: string): Pool {
    const made = this.pools.get(key);
    if (made !== undefined) {
      return made.pool;
    }
    if (this.stopping.signal.aborted) {
      // Made now, it would be nobody's to end; what a migration needs it for waits for the next start.
      throw new MigrationsWaitRefusal("plugin.unavailable", "the console is stopping; try again");
    }
    const role = this.roles.nameOf(key);
    const password = rolePassword(this.options.connectionString, role);
    if (password === undefined) {
      throw new PluginRefusal("plugin.unavailable", NO_PASSWORD);
    }
    const { connectionString, ca, over } = this.options;
    const applicationName = `console-${sqlNameOf(key)}`;
    const url = new URL(connectionString);
    url.username = role;
    // No parameter of the address says who signs in, which the driver would take over these:
    // an address that has one gives no password to derive from, and never comes this far.
    url.password = password;
    const pool = new Pool({
      connectionString: url.href,
      ssl: sslOf(ca),
      options: SESSION_OPTIONS,
      max: PLUGIN_SQL_CONNECTIONS,
      application_name: applicationName,
      connectionTimeoutMillis: this.options.connectTimeoutMs ?? SERVING_CONNECT_MS,
      idleTimeoutMillis: this.options.idleSessionMs ?? IDLE_SESSION_MS,
      ...answeredWithin(this.options.statementMs ?? PLUGIN_SQL_STATEMENT_MS),
      // Handed to each connection as the pool makes it.
      ...(over === undefined ? {} : { over }),
    });
    pool.on("error", () => {});
    // A session ended at the server, at purge by another process or past a transaction's time,
    // says so to whoever ran a statement on it, and as an event of its connection as well. The
    // pool hears that event only of a connection that is idle: one a statement or a transaction
    // holds has nobody listening, and an event nobody hears ends the process.
    pool.on("connect", (client) => {
      client.on("error", () => {});
      this.answers.set(
        client,
        boundAnswers(client, (what) => this.options.came?.(key, what)),
      );
    });
    // Its sessions are ended by the console's own user, which holds what the role holds.
    const { close } = poolEnd(pool, { connectionString, ca, applicationName, over, role });
    this.pools.set(key, { pool, close });
    return pool;
  }

  private bounded(result: { rows: unknown[]; rowCount: number | null }): SqlResult {
    if (result.rows.length > MAX_PLUGIN_SQL_ROWS) {
      throw new PluginRefusal(
        "plugin.too_many",
        `a result holds ${MAX_PLUGIN_SQL_ROWS} rows at most`,
      );
    }
    if (Buffer.byteLength(JSON.stringify(result.rows), "utf8") > RESULT_BYTES_AT_MOST) {
      throw new PluginRefusal(
        "plugin.too_many",
        `a result holds ${RESULT_BYTES_AT_MOST} bytes at most`,
      );
    }
    return {
      rows: result.rows as Record<string, unknown>[],
      rowCount: result.rowCount ?? result.rows.length,
    };
  }

  /** What the database said of a statement, as the plugin may read it; its own schema is its own business. */
  private refusal(error: unknown): PluginRefusal {
    const code = (error as { code?: unknown }).code;
    const message = wordsOf(error);
    if (code === "57014") {
      return new PluginRefusal("plugin.timeout", "the statement ran past its time");
    }
    if (unanswered(error)) {
      return new PluginRefusal("plugin.timeout", "the database did not answer the statement");
    }
    return new PluginRefusal(
      "plugin.invalid_args",
      `the database refused the statement: ${message}`,
    );
  }

  /**
   * Gives a connection of the plugin's role back to its pool as a new one would be (`DISCARD
   * ALL`): what a statement set for its session, its timeout among it, is the role's own again,
   * and what it took for its session, an advisory lock, a temporary table, a listen, is let go.
   * The pool hands the connection it was given last to the next call, so without this a lock
   * taken for a session was held for as long as the plugin kept asking, and a timeout set to
   * nothing stayed set. A connection that cannot be reset, inside a transaction a statement of
   * the plugin's opened and left, is ended, and the server lets go of all it held.
   */
  private async giveBack(client: PoolClient): Promise<void> {
    try {
      await client.query("discard all");
      client.release();
    } catch (error) {
      client.release(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Sends one statement of a plugin's, as a statement with its parameters whether it has any
   * or not: the server then takes a text that holds several for none of them, and refuses it
   * before any ran. Sent as plain text, a text with no parameters ran every statement in it,
   * a `begin` that left the pool's connection inside a transaction among them, and answered a
   * list no caller could read. One of a transaction may take until that one is over.
   */
  private one(
    client: PoolClient,
    text: string,
    params: readonly unknown[],
    until?: number,
  ): Promise<{ rows: unknown[]; rowCount: number | null }> {
    // The driver reads `queryMode`; its types do not name it yet.
    const statement: QueryConfig & { readonly queryMode: "extended" } = {
      text,
      values: [...params],
      queryMode: "extended",
      ...(until === undefined ? {} : answeredUntil(until)),
    };
    return client.query(statement);
  }

  /** Runs a statement as the plugin's role, in a transaction of the plugin's where `tx` names one. */
  async query(
    key: string,
    text: string,
    params: readonly unknown[],
    tx?: string,
  ): Promise<SqlResult> {
    if (typeof text !== "string" || text.length === 0 || text.length > 100_000) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        "a statement is text, up to 100,000 characters",
      );
    }
    if (tx !== undefined) {
      const open = this.opened(key, tx);
      open.running += 1;
      try {
        return this.bounded(await this.one(open.client, text, params, open.until));
      } catch (error) {
        // It ended with its connection, which is not one to hand to the next statement; a commit
        // that waits behind this one finds that by itself.
        if (error instanceof AnswerWithoutEnd && !open.closing && this.transactions.delete(tx)) {
          clearTimeout(open.timer);
          open.client.release(error);
        }
        throw this.cutShort(open) ?? (error instanceof PluginRefusal ? error : this.refusal(error));
      } finally {
        open.running -= 1;
      }
    }
    const client = await this.connect(key);
    try {
      return this.bounded(await this.one(client, text, params));
    } catch (error) {
      throw error instanceof PluginRefusal ? error : this.refusal(error);
    } finally {
      await this.giveBack(client);
    }
  }

  /** A connection of the plugin's role, for a process that may sign in as it. */
  private async connect(key: string): Promise<PoolClient> {
    await this.fit(key);
    for (const wait of this.options.sessionWaitsMs ?? SESSION_WAITS_MS) {
      try {
        return await this.pool(key).connect();
      } catch (error) {
        // The role's limit of sessions is the deployment's: another process holds them, and one
        // that is only done with them gives them back shortly. Anything else is said below.
        if ((error as { code?: unknown }).code !== "53300") {
          throw this.notConnected(key, error);
        }
        await delay(wait);
      }
    }
    try {
      return await this.pool(key).connect();
    } catch (error) {
      throw this.notConnected(key, error);
    }
  }

  /** Why a connection of the plugin's role could not be had, as the plugin is told. */
  private notConnected(key: string, error: unknown): PluginRefusal {
    if (error instanceof PluginRefusal) {
      return error;
    }
    const code = (error as { code?: unknown }).code;
    // Taken at the server, by any process, or in this process's own pool, whose wait for one
    // ran out: the database's words for the first name the role's limit, and are not said.
    if (
      code === "53300" ||
      (error instanceof Error && error.message === "timeout exceeded when trying to connect")
    ) {
      return new PluginRefusal("plugin.unavailable", SESSIONS_TAKEN);
    }
    if (code === "28P01") {
      // The role answers another password than the one this process arrives at: the role
      // changed it itself, or a process reaches the database with another password.
      return new PluginRefusal(
        "plugin.unavailable",
        "the plugin's role could not sign in to the database: its password is not the one this process arrives at. Every process of a deployment reaches the database with one address, and the role is given its password again when a process starts or the plugin is enabled",
      );
    }
    if (code === "28000") {
      // The role was shut meanwhile: whether it is fit is asked again at the next statement.
      this.ready.delete(key);
      return new PluginRefusal(
        "plugin.unavailable",
        "the plugin's role may not sign in to the database: its schema waits to be provisioned again",
      );
    }
    return this.refusal(error);
  }

  /**
   * The transaction a plugin names, where that plugin opened it and it is still open. The name
   * comes from the plugin's own thread, which may send any: another plugin's transaction is not
   * found, as one that never was.
   */
  private opened(key: string, id: string): OpenTransaction {
    const open = this.transactions.get(id);
    if (open === undefined || open.key !== key || open.closing) {
      throw new PluginRefusal("plugin.not_found", "the transaction is not open");
    }
    return open;
  }

  /** What a statement is told that failed because the console ended its transaction, or nothing. */
  private cutShort(open: OpenTransaction): PluginRefusal | undefined {
    if (open.over === "time") {
      return new PluginRefusal("plugin.timeout", "the transaction ran past its time");
    }
    if (open.over === "stopped") {
      return new PluginRefusal(
        "plugin.unavailable",
        "the transaction was ended by the console, which stops or purges the plugin's schema",
      );
    }
    return undefined;
  }

  /**
   * Opens a transaction on a connection of the plugin's role. One its plugin does not end is
   * ended after a minute, with the statement it runs.
   */
  async begin(key: string): Promise<string> {
    const client = await this.connect(key);
    try {
      await client.query("begin");
    } catch (error) {
      client.release();
      throw this.refusal(error);
    }
    this.counter += 1;
    const id = `${key}:${this.counter}`;
    const transactionMs = this.options.transactionMs ?? TRANSACTION_TTL_MS;
    const open: OpenTransaction = {
      key,
      client,
      until: performance.now() + transactionMs,
      timer: undefined,
      running: 0,
      closing: false,
      over: undefined,
    };
    open.timer = setTimeout(() => {
      void this.expire(id, "time").catch(() => undefined);
    }, transactionMs);
    open.timer.unref();
    this.transactions.set(id, open);
    return id;
  }

  /**
   * Commits or rolls back. The transaction takes nothing more from here on, and stays known,
   * with its time running, until the database answered: a commit waits behind whatever
   * statement of the transaction still runs, which its plugin may have sent and not waited for,
   * and may itself be slow, under any timeout the transaction set. A transaction forgotten as
   * its commit was sent had neither its minute nor anybody to end it when the process stopped.
   */
  private async end(key: string, id: string, statement: "commit" | "rollback"): Promise<void> {
    const open = this.opened(key, id);
    open.closing = true;
    open.running += 1;
    let failed: { readonly error: unknown } | undefined;
    try {
      await open.client.query({ text: statement, ...answeredUntil(open.until) });
    } catch (error) {
      failed = { error };
    } finally {
      open.running -= 1;
    }
    if (open.over !== undefined) {
      // Ended by the console meanwhile, past its time or at a stop: its connection went with
      // that, and what the database answered before it stands.
      if (failed === undefined) {
        return;
      }
      throw this.cutShort(open) ?? this.refusal(failed.error);
    }
    this.transactions.delete(id);
    clearTimeout(open.timer);
    if (failed !== undefined) {
      const { error } = failed;
      open.client.release(error instanceof Error ? error : new Error(String(error)));
      throw this.refusal(error);
    }
    await this.giveBack(open.client);
  }

  commit(key: string, id: string): Promise<void> {
    return this.end(key, id, "commit");
  }

  rollback(key: string, id: string): Promise<void> {
    return this.end(key, id, "rollback");
  }

  /**
   * Ends a transaction its plugin did not end: past its minute, or because the process stops or
   * the plugin is purged. Where it runs nothing it is rolled back and its connection kept. Where
   * a statement of it is with the database, the rollback would wait behind that statement, which
   * may have set itself any timeout: the session is ended at the server instead, which rolls
   * back and lets go of every lock at once, and the statement is told why. The console's user
   * may end the role's sessions since provisioning gave it what the role holds.
   */
  private async expire(id: string, why: "time" | "stopped"): Promise<void> {
    const open = this.transactions.get(id);
    if (open === undefined) {
      return;
    }
    // No statement is taken for it from here on.
    this.transactions.delete(id);
    clearTimeout(open.timer);
    open.over = why;
    if (open.running === 0) {
      try {
        await open.client.query("rollback");
      } catch (error) {
        open.client.release(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      await this.giveBack(open.client);
      return;
    }
    try {
      await this.endSession(open.key, open.client, "a transaction");
    } finally {
      // Its connection is not one to hand to the next statement.
      open.client.release(new Error("the transaction was ended by the console"));
    }
  }

  /**
   * Ends the session a connection of the plugin's role holds, at the server: whatever it runs
   * stops, what it changed is rolled back and every lock it held is let go, at once and whatever
   * timeout its statements set themselves. The console's user may, since provisioning gave it
   * what the role holds. What could not be done is said in the log, and the statement then runs
   * until it ends by itself.
   */
  private async endSession(key: string, client: PoolClient, what: string): Promise<void> {
    // The driver knows the number of the session's process at the server; its types do not say so.
    const pid = (client as unknown as { readonly processID?: unknown }).processID;
    if (typeof pid !== "number") {
      return;
    }
    try {
      // By its number and its role both: a number is given to another session once one ended.
      const ended = await drizzleOf(this.options.database).execute<{ ended: boolean }>(
        sql`select pg_terminate_backend(pid) as ended from pg_stat_activity where pid = ${pid} and usename = ${this.roles.nameOf(key)}`,
      );
      if (ended.rows[0]?.ended !== true) {
        // Something between the console and the database, a pooler, gives a session another
        // number than the driver knows it by: nothing was ended, and that must be seen.
        this.options.logger.error(
          { plugin: key },
          `${what} of a plugin's was not ended at the database: no session of its role answers to the number its connection has; its statement runs until it ends by itself`,
        );
      }
    } catch (error) {
      if (this.options.over?.aborted === true) {
        // Ended with its pool, as every connection of the process was, the one this asked on too.
        return;
      }
      this.options.logger.error(
        { err: error, plugin: key },
        `${what} of a plugin's could not be ended at the database; its statement runs until it ends by itself`,
      );
    }
  }

  /** The names of the migrations applied, and none where nothing was yet; `make` makes the table they are kept in, under the lock alone. */
  private async appliedOf(key: string, make = false): Promise<ReadonlySet<string>> {
    // A session of the role as a statement gets one: waited for where another process holds
    // them all, as several do that start together.
    const book = await this.connect(key);
    try {
      if (make) {
        await book.query(
          "create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())",
        );
      } else {
        const { rows } = await book.query<{ there: boolean }>(
          "select to_regclass('_migrations') is not null as there",
        );
        if (rows[0]?.there !== true) {
          return new Set();
        }
      }
      const { rows } = await book.query<{ name: string }>("select name from _migrations");
      return new Set(rows.map((row) => row.name));
    } finally {
      await this.giveBack(book);
    }
  }

  /**
   * Takes the migrations' lock for a plugin. The plugins of one start are brought up one after
   * another, before the process listens: where the wait ran out for one, the next goes on from
   * that wait and asks once, so that a start waits once, however many have a migration to apply,
   * and so does the process as it tries them again.
   */
  private async takeLock(key: string, lock: Client): Promise<void> {
    const last = this.lockWait;
    const goesOn = last !== undefined && Date.now() - last.gaveUpAt < LOCK_WAIT_KEPT_MS;
    const since = goesOn ? last.since : Date.now();
    try {
      await takeMigrationLock(lock, {
        waitMs: this.options.lockWaitMs,
        since,
        onWait: (holder) =>
          this.options.logger.info({ plugin: key, holder }, "waiting for the migrations' lock"),
        signal: this.stopping.signal,
      });
      this.lockWait = undefined;
    } catch (error) {
      if (!(error instanceof MigrationLockHeldError)) {
        throw error;
      }
      this.lockWait = { since, gaveUpAt: Date.now() };
      throw new MigrationsWaitRefusal("plugin.unavailable", error.message);
    }
  }

  /**
   * Applies the plugin's migrations, in the order of their names, as the plugin's role, under the
   * console's migration lock; those applied are recorded in the schema's own `_migrations`.
   * Nothing is committed once the session that holds the lock has ended.
   * Answers how many were applied now. Where none is left to apply, as at every start after
   * `migrate` ran, the lock is not asked for: no run elsewhere holds up a process that starts.
   */
  async applyMigrations(key: string, dir: string): Promise<number> {
    const names = (await readdir(dir)).filter((name) => MIGRATION_NAME.test(name)).sort();
    await this.fit(key);
    const before = await this.appliedOf(key);
    if (names.every((name) => before.has(name))) {
      return 0;
    }
    const lock = await openClient({
      connectionString: this.options.connectionString,
      ca: this.options.ca,
      applicationName: "console-plugin-migrate",
      statementMs: LOCK_STATEMENT_MS,
      over: this.options.over,
    });
    // The session may be ended at the database, by whoever keeps it or as it fails over. The
    // driver says so as an event, which ends the process where nobody hears it, and the lock is
    // another run's to take from then on.
    let lost: Error | undefined;
    lock.on("error", (error) => {
      lost ??= error;
    });
    const refuseIfOver = (name: string): void => {
      if (this.stopping.signal.aborted || this.options.over?.aborted === true) {
        throw new MigrationsWaitRefusal(
          "plugin.unavailable",
          `the console stopped before ${name} was in; try again`,
        );
      }
      if (lost !== undefined) {
        throw new MigrationsWaitRefusal(
          "plugin.unavailable",
          `the session of the migrations' lock ended at the database before ${name} was in (${lost.message}); try again`,
        );
      }
    };
    let applied = 0;
    try {
      // The console's own migration lock, never asked for in a statement that waits: an index a
      // run of `migrate` builds under the lock would wait for that statement, which waits for
      // the run (ADR-0285).
      let done: ReadonlySet<string>;
      try {
        await this.takeLock(key, lock);
        // Read again under the lock: the run that held it may have applied them.
        done = await this.appliedOf(key, true);
      } catch (error) {
        // A question the session was ended under fails before the driver says that it ended.
        lost ??= await lock.query("select 1").then(
          () => undefined,
          (gone: Error) => gone,
        );
        refuseIfOver(names.find((name) => !before.has(name)) ?? "the first");
        throw error;
      }
      for (const name of names) {
        if (done.has(name)) {
          continue;
        }
        const text = await readFile(join(dir, name), "utf8");
        const client = await this.connect(key);
        // A migration is the plugin's own text and may set itself any timeout, and it runs under
        // the lock every migration of the console's waits for: one that runs past the time a
        // step of a plugin's life has is ended at the server, and the lock goes on to the next.
        let late = false;
        const migrationMs = this.options.migrationMs ?? PLUGIN_LIFECYCLE_MS;
        const until = performance.now() + migrationMs;
        const timer = setTimeout(() => {
          late = true;
          void this.endSession(key, client, "a migration");
        }, migrationMs);
        timer.unref();
        this.migrating.set(client, key);
        const answers = this.answers.get(client);
        if (answers !== undefined) {
          answers.unread = true;
        }
        try {
          refuseIfOver(name);
          await client.query("begin");
          await runUnread(client, text, answeredUntil(until));
          await client.query("insert into _migrations (name) values ($1)", [name]);
          refuseIfOver(name);
          // What the migration deferred is done by its commit, under the timeout it set.
          await client.query({ text: "commit", ...answeredUntil(until) });
        } catch (error) {
          await client.query("rollback").catch(() => undefined);
          refuseIfOver(name);
          throw late
            ? new PluginRefusal("plugin.timeout", `the migration ${name} ran past its time`)
            : new PluginRefusal("plugin.failed", `the migration ${name} failed: ${wordsOf(error)}`);
        } finally {
          clearTimeout(timer);
          this.migrating.delete(client);
          if (answers !== undefined) {
            answers.unread = false;
          }
          // A migration is the plugin's own text: what it set or took for its session goes too.
          await this.giveBack(client);
        }
        applied += 1;
      }
    } finally {
      await lock.end();
    }
    return applied;
  }

  /**
   * Drops the plugin's schema with everything in it, and the role with everything it owns. The
   * role is first kept from signing in, so that no process of the deployment comes back as it,
   * and its sessions are ended, another process's among them. What the role owns outside its
   * schema goes before the role does: a large object, which any role may make, and the privileges
   * it set for what it makes later each keep a role from being dropped, and no right keeps a role
   * from either. The console's user may do all of it since it holds what the role holds, which a
   * role made before that was given to it is given here. Purged twice is purged.
   *
   * A role is the server's and not the database's, and the server drops none that owns something
   * in another database: the board a restore put aside holds this plugin too. There it stays,
   * and signs in nowhere until the plugin is provisioned again.
   */
  async purge(key: string): Promise<void> {
    const role = this.roles.nameOf(key);
    for (const [id, open] of [...this.transactions]) {
      if (open.key === key) {
        await this.expire(id, "stopped").catch(() => undefined);
      }
    }
    const pool = this.pools.get(key);
    this.pools.delete(key);
    this.ready.delete(key);
    await pool?.close().catch(() => undefined);
    const db = drizzleOf(this.options.database);
    const found = await db.execute(sql`select 1 from pg_roles where rolname = ${role}`);
    if (found.rows.length > 0) {
      await this.roles.shut(key);
      await this.roles.hold(key);
      // Waited for: what a session holds open is in the way of dropping it.
      await db.execute(
        sql`select pg_terminate_backend(pid, ${SESSION_END_MS}::bigint) from pg_stat_activity where usename = ${role} and pid <> pg_backend_pid()`,
      );
      await db.execute(sql.raw(`drop owned by ${quoted(role)}`));
    }
    await db.execute(sql.raw(`drop schema if exists ${quoted(sqlNameOf(key))} cascade`));
    if (!(await this.keptElsewhere(role))) {
      await this.roles.drop(key);
    }
  }

  /** Whether another database of the server holds something that is a role's, or that names it. */
  private async keptElsewhere(role: string): Promise<boolean> {
    const found = await drizzleOf(this.options.database).execute(sql`
      select 1
      from pg_shdepend d
      join pg_roles r on r.oid = d.refobjid and d.refclassid = 'pg_authid'::regclass
      join pg_database other on other.oid = d.dbid
      where r.rolname = ${role} and other.datname <> current_database()
      limit 1`);
    return found.rows.length > 0;
  }

  /** Ends what is open, a statement that still runs with it, and every pool. */
  async stop(): Promise<void> {
    this.stopping.abort();
    for (const [client, key] of this.migrating) {
      await this.endSession(key, client, "a migration");
    }
    for (const id of [...this.transactions.keys()]) {
      await this.expire(id, "stopped").catch(() => undefined);
    }
    for (const [key, pool] of this.pools) {
      this.pools.delete(key);
      await pool.close().catch(() => undefined);
    }
  }
}
