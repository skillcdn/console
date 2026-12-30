import { setTimeout as after } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Client, type ClientConfig, Pool, type PoolClient } from "pg";
import * as schema from "./schema.js";

export type Drizzle = NodePgDatabase<typeof schema>;
/** What a function that must compose with others runs in. For this directory only. */
export type Transaction = Parameters<Parameters<Drizzle["transaction"]>[0]>[0];

export interface DatabaseOptions {
  /** Passed in by the caller: the config module, or a test. Nothing here reads the environment. */
  readonly connectionString: string;
  /** The authority the server's certificate is checked against, as PEM. See {@link sslOf}. */
  readonly ca?: string | undefined;
  readonly maxConnections?: number;
  /** Shows up in `pg_stat_activity`. */
  readonly applicationName?: string;
  readonly statementTimeoutMs?: number;
  /**
   * How long a connection may take to open: {@link CONNECT_MS} unless said, so that no word of
   * an operator's has to ask for it. What requests and jobs wait on says {@link SERVING_CONNECT_MS}.
   */
  readonly connectTimeoutMs?: number;
  /**
   * How long a transaction may sit idle before the server ends its session: thirty seconds unless
   * said. A transaction that holds a lock across slow work sets its own, longer, for itself.
   */
  readonly idleInTransactionMs?: number;
  /**
   * Aborted when the time its process has to end is over (`stop.ts`): every connection is hung up
   * on then, whatever is asked on it, which fails, and none is made any more. The server ends the
   * sessions too: a statement that waits for a lock is not left behind to get it once nobody is
   * there, and a transaction under way is undone. Until then `close` waits for what is under way,
   * and with none it waits as long as a question may.
   */
  readonly over?: AbortSignal | undefined;
}

/**
 * An open connection pool. Deliberately opaque: the rest of the app holds it and passes it to
 * the functions under `db/queries/`; nothing outside this directory sees the ORM or SQL.
 */
export interface Database {
  /** The most connections the pool opens at once, for what sizes its own work to the pool. */
  readonly maxConnections: number;
  /** True when a query reaches the server. Never throws. */
  ping(): Promise<boolean>;
  /** Waits for checked-out connections to come back, or to be cut off (`over`), then closes the pool. */
  close(): Promise<void>;
}

const handles = new WeakMap<Database, Drizzle>();

/**
 * How a connection checks the server's certificate when the operator hands in the authority that
 * signed it (`DATABASE_CA`): the chain against that authority, and the name against the host, which
 * is what `sslmode=verify-full` means. Without one, nothing is said here and the URL's own
 * parameters decide, as the driver reads them.
 */
export function sslOf(
  ca: string | undefined,
): { readonly ca: string; readonly rejectUnauthorized: true } | undefined {
  return ca === undefined ? undefined : { ca, rejectUnauthorized: true };
}

/**
 * What a session the console opens asks of the server as it begins: no JIT compilation
 * (ADR-0277), for the board's pool and for a plugin's role alike. A query that asks of each row
 * whether its reader may still see it is estimated by its rows, a member's long record of
 * notifications among them, and past `jit_above_cost` the server spent a second and more
 * compiling what then ran in milliseconds. Sent where the session starts, so it costs no round
 * trip; a pooler in between lets it through or ignores it. An `options` parameter of the
 * database's address is read over this one, and the environment's `PGOPTIONS` not at all
 * (ADR-0280).
 */
export const SESSION_OPTIONS = "-c jit=off";

/** How much longer than the server's own bound on a statement a client waits for its answer. */
const ANSWER_GRACE_MS = 5_000;
/** How long a client that says goodbye waits for the server to hang up. */
const GOODBYE_MS = 5_000;
/** How long the server is waited for, to connect and to answer, as it is told to end the sessions of a pool that is cut off. */
const END_SESSIONS_MS = 5_000;
/** How much of that `close` waits for: less than a process whose grace is over has left (`stop.ts`). */
const SESSIONS_END_MS = 300;
/** What the driver says of a question nothing answered in `query_timeout`: it gives the error no code. */
const UNANSWERED = "Query read timeout";

/**
 * How long the server has to take a connection that an operator's word waits for, be it of
 * `admin`, `migrate` or `verify`: the time every pool gives that names none, and every
 * connection beside the pools.
 */
export const CONNECT_MS = 15_000;
/** The same for the pools the `api`, the `worker` and the `runner` serve with: a request does not wait as long, and a job runs again. */
export const SERVING_CONNECT_MS = 5_000;
/** What the driver says of a connection that was not made in `connectionTimeoutMillis`. */
const UNTAKEN = "timeout expired";

/** Whether a question failed because nothing answered it in time, and not by what the database said. */
export const unanswered = (error: unknown): boolean =>
  error instanceof Error && error.message === UNANSWERED;

/** What the pool says to whoever waited `connectionTimeoutMillis` for one of its connections, each at something. */
const NONE_FREE = "timeout exceeded when trying to connect";
/** The `SQLSTATE` of a statement the server ended before it was done, as it does with one past its time. */
const ENDED = "57014";

/**
 * Whether a question failed for time alone: the server ended it as it ran past its bound, nothing
 * answered it, or no connection came free for it. What a read that takes too long comes to, and
 * no fault of anything: the ORM says it as the cause of its own error.
 */
export function tookTooLong(error: unknown): boolean {
  for (let one = error, deep = 0; one instanceof Error && deep < 5; one = one.cause, deep += 1) {
    if (
      unanswered(one) ||
      one.message === NONE_FREE ||
      (one as { readonly code?: unknown }).code === ENDED
    ) {
      return true;
    }
  }
  return false;
}

/**
 * A connection that is let go as soon as a question on it was not answered. The driver
 * alone only fails the question: the connection still waits for the answer, and whatever is
 * asked on it next waits behind it, a transaction's `rollback` first, after which the pool would
 * hand it to the next one who asks. Ended, it fails what waits on it at once, and the pool drops
 * it where it comes back. One whose server is silent is hung up on after its goodbye too, which
 * would else keep the process for as long as the system goes on asking, and at once where the
 * time of whoever holds it is `over`.
 */
export class AnsweredClient extends Client {
  #unanswered = 0;

  /** Whether something asked on it was not answered yet. */
  get asking(): boolean {
    return this.#unanswered > 0;
  }

  constructor(config?: string | (ClientConfig & Pick<DatabaseOptions, "over">)) {
    super(config);
    const over = typeof config === "object" ? config.over : undefined;
    if (over !== undefined) {
      const hangUp = (): void => void this.connection.stream.destroy();
      over.addEventListener("abort", hangUp, { once: true });
      this.connection.once("end", () => over.removeEventListener("abort", hangUp));
    }
  }

  override query: Client["query"] = ((...asked: Parameters<Client["query"]>): unknown => {
    const answer: unknown = super.query(...asked);
    if (answer instanceof Promise) {
      this.#unanswered += 1;
      answer
        .catch((error: unknown) => {
          if (unanswered(error)) {
            void this.end();
          }
        })
        .finally(() => {
          this.#unanswered -= 1;
        });
    }
    return answer;
  }) as Client["query"];

  override end: Client["end"] = ((told?: (error: Error) => void): unknown => {
    const { connection } = this;
    // Not what keeps a process: a connection that is open does, and one that is gone needs no end.
    const hangUp = setTimeout(() => connection.stream.destroy(), GOODBYE_MS).unref();
    connection.once("end", () => clearTimeout(hangUp));
    return told === undefined ? super.end() : super.end(told);
  }) as Client["end"];
}

/**
 * How a pool of the console bounds a question, at both ends: the server ends a statement that
 * runs longer than `statementMs`, and the process waits a little longer than that for an answer
 * and no more. A connection dies without a word where a server failed over or a gateway forgot
 * it, and what waits for its answer would wait for as long as the system takes to give it up, a
 * quarter of an hour and more. A session without a bound on its statements has none here
 * either: the migrations', which run as long as they run (`migrate.ts`, `indexes.ts`).
 *
 * The driver counts from the asking, not from the start: a question asked of a connection that
 * is still at another has that one's time in its own. The console asks one after another within a
 * transaction, and what it asks together it asks of a pool, a connection each. A question that
 * is allowed more than its pool's statements, a plugin's migration or one in a plugin's
 * transaction, takes a `query_timeout` of its own along ({@link queryTimeoutOf}).
 */
export function answeredWithin(statementMs: number): {
  readonly Client: typeof AnsweredClient;
  readonly statement_timeout: number;
  readonly query_timeout?: number;
} {
  return {
    Client: AnsweredClient,
    statement_timeout: statementMs,
    ...(statementMs > 0 ? { query_timeout: queryTimeoutOf(statementMs) } : {}),
  };
}

/** How long the process waits for the answer to a question that is allowed `ms`, as the driver's `query_timeout`. */
export const queryTimeoutOf = (ms: number): number => ms + ANSWER_GRACE_MS;

/**
 * Opens a connection of the console's own beside its pools, for what a pool's connection is not
 * for: the migrations, a lock held while other work is done. It gives up connecting after a
 * bound and says so, and is hung up on after its goodbye (`AnsweredClient`): neither waits for a
 * server that says nothing. `statementMs` bounds its questions as {@link answeredWithin} does,
 * and nothing does where it is 0: the system then asks after thirty seconds without a word
 * whether the other side is there still, so that a migration does not wait on a connection
 * that a gateway forgot. Where the time of its process is `over` it is hung up on, whatever is
 * asked on it: at rest, the server lets go of the lock it held; at a statement, the server is told
 * to end the session, as a pool's is, and `end` waits for that as `close` does there.
 */
export async function openClient(
  options: {
    readonly connectionString: string;
    readonly ca: string | undefined;
    readonly applicationName: string;
    readonly statementMs: number;
  } & Pick<ClientConfig, "lock_timeout"> &
    Pick<DatabaseOptions, "over">,
): Promise<Client> {
  const { over } = options;
  const { Client: Answered, ...bounds } = answeredWithin(options.statementMs);
  const client = new Answered({
    connectionString: options.connectionString,
    ssl: sslOf(options.ca),
    application_name: options.applicationName,
    connectionTimeoutMillis: CONNECT_MS,
    keepAlive: true,
    keepAliveInitialDelayMillis: 30_000,
    ...bounds,
    ...(options.lock_timeout === undefined ? {} : { lock_timeout: options.lock_timeout }),
    ...(over === undefined ? {} : { over }),
  });
  // A connection the server ends while nothing is asked says so at the next question, not as an
  // event that nobody hears, which would end the process.
  client.on("error", () => {});
  try {
    await client.connect();
  } catch (error) {
    if (error instanceof Error && error.message === UNTAKEN) {
      throw new Error(`the database did not take a connection within ${CONNECT_MS / 1000} s`, {
        cause: error,
      });
    }
    throw error;
  }
  if (over !== undefined) {
    let cut: Promise<unknown> | undefined;
    const stop = (): void => {
      if (client.asking) {
        cut = sessionsEnded(options, [processOf(client)]);
      }
    };
    over.addEventListener("abort", stop, { once: true });
    const end = client.end.bind(client);
    client.end = (async () => {
      over.removeEventListener("abort", stop);
      await end();
      await cut;
    }) as Client["end"];
  }
  return client;
}

/** How a pool is ended (`poolEnd`), and whose its sessions are: the user's of the address where no role is named. */
type PoolEnd = Pick<DatabaseOptions, "connectionString" | "ca" | "applicationName" | "over"> & {
  readonly role?: string | undefined;
};

/** The process at the server that a connection is, which the driver keeps and does not say. */
const processOf = (client: Client): number =>
  (client as unknown as { readonly processID: number }).processID;

/**
 * Has the server end sessions of one user's at this database, by their processes: one whose
 * client hung up goes on with its statement to the end, and only then finds nobody there. Asked
 * on a connection of its own; a server that takes none, or does not answer, ends them by the
 * bounds they were opened with. Never throws.
 */
async function endSessions(options: PoolEnd, processes: readonly number[]): Promise<void> {
  const client = new AnsweredClient({
    connectionString: options.connectionString,
    ssl: sslOf(options.ca),
    application_name: options.applicationName ?? "console",
    connectionTimeoutMillis: END_SESSIONS_MS,
    query_timeout: END_SESSIONS_MS,
  });
  client.on("error", () => {});
  try {
    await client.connect();
    await client.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where pid = any($1) and usename = coalesce($2, current_user) and datname = current_database()",
      [processes, options.role],
    );
  } catch {
    // Said by nobody: what is cut off is said where the grace ended.
  }
  await client.end().catch(() => undefined);
}

/** The same, waited for no longer than a process whose grace is over has. */
const sessionsEnded = (options: PoolEnd, processes: readonly number[]): Promise<unknown> =>
  Promise.race([endSessions(options, processes), after(SESSIONS_END_MS)]);

/**
 * How a pool the console makes ends, a plugin's role's too: by `close`, more than once if need be,
 * and by the end of the time it is given (`over`). Its connections, each handed the same, hang up
 * then, and the sessions that were at something are ended at the server, asked at the address in
 * `options`, whose user may end those of the role that is named. To be called before the pool
 * makes a connection. `out` is what somebody holds of the pool just now.
 */
export function poolEnd(
  pool: Pool,
  options: PoolEnd,
): { readonly out: ReadonlySet<PoolClient>; close(): Promise<void> } {
  const { over } = options;
  const out = new Set<PoolClient>();
  pool.on("acquire", (client) => out.add(client));
  pool.on("release", (_error, client) => out.delete(client));
  let ended: Promise<void> | undefined;
  let cut: Promise<unknown> | undefined;
  const close = async (): Promise<void> => {
    ended ??= pool.end().finally(() => over?.removeEventListener("abort", stop));
    await ended;
    await cut;
  };
  // Registered before any connection's own: the pool makes none in place of those cut, and which
  // sessions were at something is read before they come back.
  const stop = (): void => {
    const processes = [...out].map(processOf);
    if (processes.length > 0) {
      cut = sessionsEnded(options, processes);
    }
    void close();
  };
  if (over?.aborted === true) {
    stop();
  } else {
    over?.addEventListener("abort", stop, { once: true });
  }
  return { out, close };
}

/**
 * For this directory only: the pool every handle of it is made over, the board's and the control
 * database's alike (ADR-0363), with the same bounds and the same deaf ear to a connection lost.
 * It is closed by `close`, more than once if need be, and by the end of the time it is given.
 */
export function openPool(options: DatabaseOptions): {
  readonly pool: Pool;
  close(): Promise<void>;
} {
  const maxConnections = options.maxConnections ?? 10;
  const { over } = options;
  const pool = new Pool({
    connectionString: options.connectionString,
    ssl: sslOf(options.ca),
    options: SESSION_OPTIONS,
    max: maxConnections,
    application_name: options.applicationName ?? "console",
    connectionTimeoutMillis: options.connectTimeoutMs ?? CONNECT_MS,
    idleTimeoutMillis: 30_000,
    ...answeredWithin(options.statementTimeoutMs ?? 15_000),
    lock_timeout: 5000,
    idle_in_transaction_session_timeout: options.idleInTransactionMs ?? 30_000,
    // Handed to each connection as the pool makes it.
    ...(over === undefined ? {} : { over }),
  });
  // An idle client that loses its connection emits "error"; without a listener that is fatal.
  // The pool replaces the client on its own, so there is nothing to do here.
  pool.on("error", () => {});
  // So does a client checked out of the pool, which the pool listens for no longer: a session the
  // server ends while its transaction waits on other work (a timeout, a restart, a failover) would
  // end the process. The holder's next query fails instead, and the pool drops the client when it
  // comes back.
  // And one that ended goes back by itself. The ORM asks a transaction's `begin` before it has
  // anything that gives its client back: where that failed, nobody would, and the pool would count
  // the dead client among its connections for as long as it is open, and wait for it as it closes.
  const { out, close } = poolEnd(pool, options);
  pool.on("connect", (client) => {
    client.on("error", () => {});
    client.on("end", () => {
      if (out.has(client)) {
        client.release(true);
        // Whoever holds it gives it back too, where it comes to that, and the pool takes none twice.
        client.release = () => {};
      }
    });
  });
  return { pool, close };
}

export function createDatabase(options: DatabaseOptions): Database {
  const maxConnections = options.maxConnections ?? 10;
  const { pool, close } = openPool(options);

  const database: Database = Object.freeze({
    maxConnections,
    ping: async () => {
      try {
        await pool.query("select 1");
        return true;
      } catch {
        return false;
      }
    },
    close,
  });
  handles.set(database, drizzle({ client: pool, schema, casing: "snake_case" }));
  return database;
}

/** What kept a question from reaching a database, as the driver threw it; nothing where it answers. */
export async function unreached(
  database: Database,
): Promise<{ readonly error: unknown } | undefined> {
  try {
    await drizzleOf(database).execute(sql`select 1`);
    return undefined;
  } catch (error) {
    return { error };
  }
}

/** For this directory only: the ORM behind a {@link Database}. */
export function drizzleOf(database: Database): Drizzle {
  const handle = handles.get(database);
  if (handle === undefined) {
    throw new TypeError("not a Database created by createDatabase");
  }
  return handle;
}
