import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { PluginRefusal } from "@skillcdn/console/plugin";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type Database, drizzleOf } from "../db/client.js";
import { migrateDatabase } from "../db/migrate.js";
import { DEV_DATABASE_URL } from "../db/testing.js";
import { gatewayOf } from "../testing/gateway.js";
import { MigrationsWaitRefusal, type PluginSqlOptions, PluginSqlService } from "./sql.js";

// A plugin's role between the processes of one deployment (ADR-0148): the `api`, the `worker` and
// the `migrate` role each make a service of their own over one database, and each provisions the
// plugins it finds enabled. The role has one password whichever of them provisioned it last; a
// process that provisioned nothing uses what another made; purge ends what another process still
// holds; and a transaction past its minute is ended with the statement it runs. The console's
// user here is no superuser, as a managed database's is not: it may make roles and owns its
// database. Roles are the cluster's, so every name is this run's own.

const adminUrl = process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL;
const run = randomBytes(4).toString("hex");
const owner = `console_test_${run}_procs`;
const databaseName = `console_test_${run}_procsdb`;
const password = randomBytes(18).toString("base64url");
const silent = pino({ level: "silent" });

let admin: Client;
let url: string;
let console_: Database;
const opened: Database[] = [];
const services: PluginSqlService[] = [];
const keys: string[] = [];

/** The address of a database of the server, as its administrator. */
function urlOf(database: string): string {
  const address = new URL(adminUrl);
  address.pathname = `/${database}`;
  return address.href;
}

/** A key of this run's own, whose role is dropped at the end whatever the test left. */
function keyOf(name: string): string {
  const key = `${name}${run}`;
  keys.push(key);
  return key;
}

/** One process of the deployment: a pool of the console's own and a service over it. */
function processOf(
  options: Partial<
    Pick<
      PluginSqlOptions,
      | "connectionString"
      | "transactionMs"
      | "migrationMs"
      | "statementMs"
      | "idleSessionMs"
      | "sessionWaitsMs"
      | "over"
      | "logger"
    >
  > = {},
): PluginSqlService {
  const database = createDatabase({
    connectionString: url,
    maxConnections: 2,
    over: options.over,
  });
  const service = new PluginSqlService({
    database,
    connectionString: url,
    ca: undefined,
    logger: silent,
    ...options,
  });
  opened.push(database);
  services.push(service);
  return service;
}

/** The sessions of a plugin's role the server holds. */
async function sessionsOf(key: string): Promise<number> {
  const seen = await drizzleOf(console_).execute<{ n: number }>(
    sql`select count(*)::int as n from pg_stat_activity where usename = ${`plugin_${key}`}`,
  );
  return seen.rows[0]?.n ?? -1;
}

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create role "${owner}" with login createrole password '${password}'`);
  await admin.query(`create database "${databaseName}" owner "${owner}"`);
  const address = new URL(adminUrl);
  address.pathname = `/${databaseName}`;
  address.username = owner;
  address.password = password;
  url = address.href;
  await migrateDatabase(url);
  console_ = createDatabase({ connectionString: url, maxConnections: 2 });
  opened.push(console_);
});

afterAll(async () => {
  for (const service of services) {
    await service.stop();
  }
  for (const database of opened) {
    await database.close();
  }
  if (admin !== undefined) {
    await admin.query(`drop database if exists "${databaseName}" with (force)`);
    for (const key of keys) {
      await admin.query(`drop role if exists "plugin_${key}"`);
    }
    await admin.query(`drop role if exists "${owner}"`);
    await admin.end();
  }
});

describe("a plugin's role between the processes of one deployment", () => {
  it("has one password, whichever process provisioned it last", async () => {
    const key = keyOf("one");
    const api = processOf();
    const worker = processOf();
    const migrate = processOf();
    await api.provision(key);
    // The worker starts beside the api and provisions what it finds enabled. The api's pool is
    // made at its first statement, after that: with a password of each process's own, the role
    // then answered the worker's alone, and the api was refused (`28P01`).
    await worker.provision(key);
    expect((await api.query(key, "select current_user::text as who", [])).rows).toEqual([
      { who: `plugin_${key}` },
    ]);
    // A rollout runs the migrate role while the processes of the version before still serve. The
    // api holds its one connection in a transaction, so its next statement signs in anew.
    const tx = await api.begin(key);
    try {
      await migrate.provision(key);
      expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
      expect((await worker.query(key, "select 2 as n", [])).rows).toEqual([{ n: 2 }]);
      expect((await migrate.query(key, "select 3 as n", [])).rows).toEqual([{ n: 3 }]);
    } finally {
      await api.rollback(key, tx);
    }
  });

  it("is used by a process that provisioned nothing, once another process did", async () => {
    const key = keyOf("late");
    const worker = processOf();
    // Nobody made it yet: the worker makes nothing on a statement's way.
    await expect(worker.query(key, "select 1", [])).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
    expect(await sessionsOf(key)).toBe(0);
    const made = await drizzleOf(console_).execute<{ n: number }>(
      sql`select count(*)::int as n from pg_roles where rolname = ${`plugin_${key}`}`,
    );
    expect(made.rows).toEqual([{ n: 0 }]);
    // An administrator enables the plugin: the api provisions it. The worker, started before
    // that, runs the plugin's jobs from then on, and their statements with them.
    const api = processOf();
    await api.provision(key);
    expect((await worker.query(key, "select current_user::text as who", [])).rows).toEqual([
      { who: `plugin_${key}` },
    ]);
    const tx = await worker.begin(key);
    await worker.query(key, "create table kept (id int)", [], tx);
    await worker.commit(key, tx);
    expect((await api.query(key, "select count(*)::int as n from kept", [])).rows).toEqual([
      { n: 0 },
    ]);
  });

  it("is refused to a process that provisioned nothing while the role may use a schema of the console's", async () => {
    const key = keyOf("open");
    const api = processOf();
    await api.provision(key);
    // The database's owner gave the role a schema of the console's by name since.
    await drizzleOf(console_).execute(sql.raw(`grant usage on schema public to "plugin_${key}"`));
    const worker = processOf();
    await expect(worker.query(key, "select 1", [])).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
    await expect(worker.begin(key)).rejects.toMatchObject({ code: "plugin.unavailable" });
    expect(await sessionsOf(key)).toBe(0);
    // Provisioning takes it back, and the process goes on.
    await api.provision(key);
    expect((await worker.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
  });

  it("is refused to a process that provisioned nothing while the role holds a power no plugin's role does", async () => {
    const key = keyOf("power");
    const api = processOf();
    await api.provision(key);
    // Given by whoever may, since: the console's own user here may not so much as name it.
    await admin.query(`alter role "plugin_${key}" createdb`);
    const worker = processOf();
    await expect(worker.query(key, "select 1", [])).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
    expect(await sessionsOf(key)).toBe(0);
    await admin.query(`alter role "plugin_${key}" nocreatedb`);
    expect((await worker.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
  });

  it("says so where the role answers another password, and has its own again when provisioned", async () => {
    const key = keyOf("other");
    const api = processOf();
    await api.provision(key);
    // A role may change its own password, and a plugin written to do so shuts itself out: no
    // process arrives at the password it chose, the one that ran the statement neither.
    await api.query(
      key,
      `alter role current_user password '${randomBytes(9).toString("hex")}'`,
      [],
    );
    await admin.query(
      "select pg_terminate_backend(pid, 5000) from pg_stat_activity where usename = $1",
      [`plugin_${key}`],
    );
    await expect
      .poll(
        () =>
          api.query(key, "select 1", []).then(
            () => "signed in",
            (error: unknown) => (error as Error).message,
          ),
        { timeout: 5_000 },
      )
      .toContain("its password is not the one this process arrives at");
    await expect(api.begin(key)).rejects.toMatchObject({ code: "plugin.unavailable" });
    await api.provision(key);
    expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
  });

  it("comes through where several processes provision it at one moment", async () => {
    const key = keyOf("many");
    const processes = Array.from({ length: 6 }, () => processOf());
    // A deployment starts its roles together, and each provisions the same plugins: two
    // statements that change one role, one schema or one grant at once are refused by the
    // database ("tuple concurrently updated"), and whoever was refused goes round again.
    const outcomes = await Promise.allSettled(processes.map((one) => one.provision(key)));
    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toEqual([]);
    // The role has four connections, and a process keeps the one it signed in with a while.
    for (const [index, one] of processes.slice(0, 4).entries()) {
      expect((await one.query(key, "select $1::int as n", [index])).rows).toEqual([{ n: index }]);
    }
    // And again, the role being there now.
    const again = await Promise.allSettled(processes.map((one) => one.provision(key)));
    expect(again.filter((outcome) => outcome.status === "rejected")).toEqual([]);
    expect((await processes[0]?.query(key, "select 1 as n", []))?.rows).toEqual([{ n: 1 }]);
  });
});

describe("purging a plugin's schema", () => {
  it("leaves nothing of a role that made a large object and default privileges, and ends what another process holds", async () => {
    const key = keyOf("gone");
    const api = processOf();
    const worker = processOf();
    await api.provision(key);
    // What a role owns outside its schema: a large object, which any role may make, and the
    // privileges it set for what it makes later. Either kept the role from being dropped.
    const made = await api.query(key, "select lo_from_bytea(0, $1)::int as id", [
      Buffer.from("kept outside the schema"),
    ]);
    const id = made.rows[0]?.id;
    expect(typeof id).toBe("number");
    await api.query(key, "alter default privileges grant select on tables to public", []);
    await api.query(key, "create table things (id int)", []);
    // The worker holds a session of the role, inside a transaction of the plugin's.
    const tx = await worker.begin(key);
    await worker.query(key, "insert into things values (1)", [], tx);
    expect(await sessionsOf(key)).toBeGreaterThan(0);

    await api.purge(key);

    const left = await drizzleOf(console_).execute<{
      roles: number;
      schemas: number;
      objects: number;
    }>(sql`
      select (select count(*)::int from pg_roles where rolname = ${`plugin_${key}`}) as roles,
             (select count(*)::int from pg_namespace where nspname = ${`plugin_${key}`}) as schemas,
             (select count(*)::int from pg_largeobject_metadata where oid = ${id}::oid) as objects`);
    expect(left.rows).toEqual([{ roles: 0, schemas: 0, objects: 0 }]);
    expect(await sessionsOf(key)).toBe(0);
    // The worker's transaction went with its session, and the plugin is nobody's to use.
    await expect(worker.query(key, "select 1", [], tx)).rejects.toMatchObject({
      code: expect.stringMatching(/^plugin\./),
    });
    await worker.rollback(key, tx).catch(() => undefined);
    await expect(api.query(key, "select 1", [])).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
    // Purged twice is purged.
    await api.purge(key);
    // And enabled again it is made anew, for every process.
    await api.provision(key);
    expect((await worker.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
    await api.purge(key);
  });

  it("is done where another database of the server holds the plugin too, whose role stays and signs in nowhere", async () => {
    const key = keyOf("aside");
    const name = `plugin_${key}`;
    const api = processOf();
    await api.provision(key);
    await api.query(key, "create table things (id int)", []);
    // As a restore leaves it: the board that was live stands beside the one restored.
    const aside = `${databaseName}_aside`;
    await admin.query(`create database "${aside}"`);
    const there = new Client({ connectionString: urlOf(aside) });
    await there.connect();
    const left = async () =>
      (
        await admin.query(
          "select (select rolcanlogin from pg_roles where rolname = $1) as signs_in",
          [name],
        )
      ).rows[0];
    const schemas = async () =>
      (
        await drizzleOf(console_).execute(
          sql`select nspname from pg_namespace where nspname = ${name}`,
        )
      ).rows;
    try {
      await there.query(`create schema "${name}"`);
      await there.query(`create table "${name}".things (id int)`);
      await there.query(`alter table "${name}".things owner to "${name}"`);

      await api.purge(key);
      expect(await schemas()).toEqual([]);
      expect(await left()).toEqual({ signs_in: false });
      // Purged twice is purged, and enabled again the role is the plugin's again.
      await api.purge(key);
      await api.provision(key);
      expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
      await api.purge(key);
      expect((await there.query(`select count(*)::int as n from "${name}".things`)).rows).toEqual([
        { n: 0 },
      ]);
    } finally {
      await there.end();
      await admin.query(`drop database "${aside}" with (force)`);
    }
    // Once the one put aside is gone, so is what was left for it.
    await api.provision(key);
    await api.purge(key);
    expect(await left()).toEqual({ signs_in: null });
  });
});

describe("a transaction of a plugin's", () => {
  it("answers the plugin that opened it, and is not found by any other name or plugin", async () => {
    const mine = keyOf("mine");
    const theirs = keyOf("theirs");
    const api = processOf();
    await api.provision(mine);
    await api.provision(theirs);
    await api.query(theirs, "create table kept (id int)", []);
    const tx = await api.begin(theirs);
    await api.query(theirs, "insert into kept values (1)", [], tx);
    // The name of a transaction comes from a plugin's own thread, which may send any: with
    // another plugin's, a statement ran as that plugin's role, in what that plugin had open.
    await expect(api.query(mine, "select current_user::text as who", [], tx)).rejects.toMatchObject(
      { code: "plugin.not_found" },
    );
    await expect(api.query(mine, "delete from kept", [], tx)).rejects.toMatchObject({
      code: "plugin.not_found",
    });
    await expect(api.commit(mine, tx)).rejects.toMatchObject({ code: "plugin.not_found" });
    await expect(api.rollback(mine, tx)).rejects.toMatchObject({ code: "plugin.not_found" });
    for (const name of [
      "",
      tx.toUpperCase(),
      `${tx} `,
      `${theirs}:0`,
      `${mine}:1`,
      "__proto__",
      "constructor",
      "x".repeat(100_000),
    ]) {
      await expect(
        api.query(theirs, "select 1", [], name),
        name.slice(0, 40),
      ).rejects.toMatchObject({ code: "plugin.not_found" });
      await expect(api.commit(theirs, name), name.slice(0, 40)).rejects.toMatchObject({
        code: "plugin.not_found",
      });
    }
    // It is as its plugin left it, and its plugin ends it.
    expect((await api.query(theirs, "select count(*)::int as n from kept", [], tx)).rows).toEqual([
      { n: 1 },
    ]);
    await api.commit(theirs, tx);
    expect((await api.query(theirs, "select count(*)::int as n from kept", [])).rows).toEqual([
      { n: 1 },
    ]);
  });
});

describe("a transaction of a plugin's past its time", () => {
  it("is ended with the statement it runs, whatever timeout the statement set itself", async () => {
    const key = keyOf("slow");
    const api = processOf({ transactionMs: 500 });
    await api.provision(key);
    const free = async (): Promise<boolean> => {
      const got = await drizzleOf(console_).execute<{ got: boolean }>(
        sql`select pg_try_advisory_xact_lock(515151) as got`,
      );
      return got.rows[0]?.got === true;
    };
    const tx = await api.begin(key);
    // A transaction may set its own timeout, to none: its statement then ran for as long as it
    // liked, and the rollback of the minute waited behind it with the lock it held.
    await api.query(key, "set local statement_timeout = 0", [], tx);
    await api.query(key, "select pg_advisory_xact_lock(515151)", [], tx);
    expect(await free()).toBe(false);
    const began = performance.now();
    await expect(api.query(key, "select pg_sleep(120)", [], tx)).rejects.toMatchObject({
      code: "plugin.timeout",
    });
    expect(performance.now() - began).toBeLessThan(10_000);
    await expect.poll(free, { timeout: 5_000 }).toBe(true);
    await expect.poll(() => sessionsOf(key), { timeout: 5_000 }).toBe(0);
    // The transaction is over for its plugin, and the role's pool goes on.
    await expect(api.query(key, "select 1", [], tx)).rejects.toMatchObject({
      code: "plugin.not_found",
    });
    await expect(api.commit(key, tx)).rejects.toMatchObject({ code: "plugin.not_found" });
    expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
  });

  it("is rolled back where it runs nothing, and its connection kept", async () => {
    const key = keyOf("idle");
    // Time enough for the two statements below on a machine at work: one sent past the
    // transaction's time is refused, which is not what this test holds. And the session is
    // looked at after it was handed back, for longer than one at rest is kept.
    const api = processOf({ transactionMs: 1_500, idleSessionMs: 60_000 });
    await api.provision(key);
    await api.query(key, "create table things (id int)", []);
    const tx = await api.begin(key);
    await api.query(key, "insert into things values (1)", [], tx);
    const pid = await api.query(key, "select pg_backend_pid() as pid", [], tx);
    const session = (pid.rows[0] as { pid: number }).pid;
    // Nothing is sent on the transaction while its time runs out: a statement in flight at that
    // moment is ended with its session, which is another case, and a test that asked "is it
    // over?" on the transaction itself met that case whenever the machine was slow. The database
    // says when the session was rolled back and handed back: it is there still, idle, and the
    // last it ran is what a connection is cleaned with.
    await expect
      .poll(
        async () => {
          const seen = await drizzleOf(console_).execute<{ state: string; query: string }>(
            sql`select state, query from pg_stat_activity where pid = ${session} and usename = ${`plugin_${key}`}`,
          );
          return seen.rows[0];
        },
        { timeout: 10_000 },
      )
      .toEqual({ state: "idle", query: "discard all" });
    await expect(api.query(key, "select 1", [], tx)).rejects.toThrow();
    expect((await api.query(key, "select count(*)::int as n from things", [])).rows).toEqual([
      { n: 0 },
    ]);
    // The same session serves the next statement: nothing had to be ended.
    expect((await api.query(key, "select pg_backend_pid() as pid", [])).rows).toEqual(pid.rows);
  });

  it("ends what is open when the process stops, a running statement with it", async () => {
    const key = keyOf("stop");
    const api = processOf();
    await api.provision(key);
    const tx = await api.begin(key);
    await api.query(key, "set local statement_timeout = 0", [], tx);
    const running = api.query(key, "select pg_sleep(120)", [], tx).then(
      () => "done",
      (error: unknown) => (error as { code?: string }).code,
    );
    await expect
      .poll(async () => {
        const seen = await drizzleOf(console_).execute<{ n: number }>(
          sql`select count(*)::int as n from pg_stat_activity where usename = ${`plugin_${key}`} and state = 'active'`,
        );
        return seen.rows[0]?.n;
      })
      .toBe(1);
    const began = performance.now();
    await api.stop();
    expect(performance.now() - began).toBeLessThan(10_000);
    expect(await running).toBe("plugin.unavailable");
    await expect.poll(() => sessionsOf(key), { timeout: 5_000 }).toBe(0);
  });
});

describe("a plugin's sessions whose process may wait no longer", () => {
  /** What runs in the sessions of a role at the server, and in those of the migrations' lock for a plugin. */
  const at = async (key: string): Promise<string[]> => {
    const seen = await drizzleOf(console_).execute<{ query: string }>(
      sql`select query from pg_stat_activity where datname = current_database() and (usename = ${`plugin_${key}`} or application_name = 'console-plugin-migrate') and pid <> pg_backend_pid()`,
    );
    return seen.rows.map((row) => row.query);
  };
  const sleeping = (key: string, count: number): Promise<void> =>
    expect
      .poll(async () => (await at(key)).filter((query) => query.includes("pg_sleep")).length)
      .toBe(count);
  /** A process whose end the test says, and what it said that nobody should have to read. */
  const ending = () => {
    const over = new AbortController();
    const said: string[] = [];
    const logger = pino(
      { level: "warn" },
      { write: (line: string) => void said.push(String(JSON.parse(line).msg)) },
    );
    return { over, said, api: processOf({ over: over.signal, logger }) };
  };

  it("are ended at the server, a transaction's too, whatever timeout its statement set itself, and none is made again", async () => {
    const key = keyOf("cut");
    const { over, said, api } = ending();
    await api.provision(key);
    await api.query(key, "create table things (id int)", []);
    const tx = await api.begin(key);
    await api.query(key, "set local statement_timeout = 0", [], tx);
    await api.query(key, "insert into things values (1)", [], tx);
    const asked = api.query(key, "select pg_sleep(120)", [], tx).then(
      () => "answered",
      (error: unknown) => error,
    );
    await sleeping(key, 1);
    over.abort();
    await expect.poll(() => at(key), { timeout: 10_000 }).toEqual([]);
    expect(await asked).toBeInstanceOf(PluginRefusal);
    await expect(api.query(key, "select 1", [])).rejects.toBeInstanceOf(PluginRefusal);
    await api.stop();
    // Nothing of it is said to go on at the database.
    expect(said).toEqual([]);
    const other = processOf();
    expect((await other.query(key, "select id from things", [])).rows).toEqual([]);
  });

  it("are ended in the middle of a migration, and the migrations' lock with them", async () => {
    const key = keyOf("cutmig");
    const { over, api } = ending();
    await api.provision(key);
    const dir = await mkdtemp(join(tmpdir(), "console-migrations-"));
    try {
      await writeFile(
        join(dir, "0001-slow.sql"),
        "set local statement_timeout = 0;\ncreate table things (id int);\nselect pg_sleep(120);\n",
      );
      const applying = api.applyMigrations(key, dir).then(
        () => "applied",
        (error: unknown) => error,
      );
      await sleeping(key, 1);
      expect(await at(key)).toHaveLength(2);
      over.abort();
      await expect.poll(() => at(key), { timeout: 10_000 }).toEqual([]);
      expect(await applying).toBeInstanceOf(MigrationsWaitRefusal);
      const other = processOf();
      expect(
        (await other.query(key, "select to_regclass('things') is null as gone", [])).rows,
      ).toEqual([{ gone: true }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the connections of a plugin's role across processes", () => {
  it("serves a second process once the first is done with its connections, though it used every one", async () => {
    const key = keyOf("share");
    // Given back sooner than in a deployment, for the test's sake: how the two times stand to
    // each other there is held in sql.test.ts.
    const api = processOf({ idleSessionMs: 200 });
    const worker = processOf();
    await api.provision(key);
    // The role may hold four sessions in the whole deployment, and one process may open as
    // many: four transactions at once in the api take every one of them. Counted while they are
    // open, since one that is done is given back whenever the others are.
    const open = await Promise.all(Array.from({ length: 4 }, () => api.begin(key)));
    expect(await sessionsOf(key)).toBe(4);
    await Promise.all(open.map((transaction) => api.rollback(key, transaction)));
    // The api is done with them. A statement of the worker's that comes now, a job's say, is
    // run: the sessions are not kept from another process by one that only holds them idle.
    const began = performance.now();
    expect((await worker.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
    expect(performance.now() - began).toBeLessThan(8_000);
  });

  it("says that every connection is taken where they stay taken, and serves again once one is free", async () => {
    const key = keyOf("taken");
    const api = processOf({ idleSessionMs: 100 });
    const worker = processOf({ sessionWaitsMs: [50, 100, 400] });
    await api.provision(key);
    // Four transactions the api holds open: every session of the role is at work.
    const held = await Promise.all(Array.from({ length: 4 }, () => api.begin(key)));
    const refused = await worker.query(key, "select 1 as n", []).then(
      () => undefined,
      (error: unknown) => error as { code?: string; message?: string },
    );
    expect(refused?.code).toBe("plugin.unavailable");
    expect(refused?.message).toContain("every connection of the plugin's role is taken");
    // Nothing of the database's own words for it, which name the role's limit to whoever asked.
    expect(refused?.message).not.toContain("too many connections");
    // One is let go: the worker's next statement finds it.
    await api.rollback(key, held[0] ?? "");
    expect((await worker.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
    for (const tx of held.slice(1)) {
      await api.rollback(key, tx);
    }
  });
});

describe("a transaction of a plugin's", () => {
  it("has its statements answered for as long as it has left, and its commit behind one of them", async () => {
    const key = keyOf("left");
    // The process waits five seconds longer for an answer than a statement may take.
    const api = processOf({ statementMs: 1_000 });
    await api.provision(key);
    await api.query(key, "create table things (id int)", []);
    const tx = await api.begin(key);
    await api.query(key, "set local statement_timeout = 0", [], tx);
    // Sent and not waited for: the commit waits behind it, on a clock that began as it was asked.
    await Promise.all([
      api.query(key, "insert into things select 1 from pg_sleep(7)", [], tx),
      api.commit(key, tx),
    ]);
    expect((await api.query(key, "select count(*)::int as n from things", [])).rows).toEqual([
      { n: 1 },
    ]);
  });
});

describe("a migration of a plugin's", () => {
  it("may take longer than a statement may, where it says so to the database, and so may its commit", async () => {
    const key = keyOf("long");
    const migrate = processOf({ statementMs: 1_000 });
    await migrate.provision(key);
    const dir = await mkdtemp(join(tmpdir(), "console-migrations-"));
    try {
      // The whole file is one question to the driver, which waits for the end of all it does.
      await writeFile(
        join(dir, "0001-long.sql"),
        "set local statement_timeout = 0;\ncreate table things (id int);\nselect pg_sleep(7);\n",
      );
      // What is deferred to the commit is done by the commit.
      await writeFile(
        join(dir, "0002-deferred.sql"),
        `set local statement_timeout = 0;
create function slowly() returns trigger language plpgsql as $$ begin perform pg_sleep(7); return null; end $$;
create constraint trigger slowly after insert on things deferrable initially deferred for each row execute function slowly();
insert into things values (1);
`,
      );
      expect(await migrate.applyMigrations(key, dir)).toBe(2);
      expect((await migrate.query(key, "select count(*)::int as n from things", [])).rows).toEqual([
        { n: 1 },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("is given up past its time where its connections died without a word, the lock's among them", () =>
    gatewayOf(url, async ({ connectionString, forget }) => {
      const key = keyOf("mute");
      const migrate = processOf({ migrationMs: 3_000, connectionString });
      await migrate.provision(key);
      const dir = await mkdtemp(join(tmpdir(), "console-migrations-"));
      try {
        await writeFile(
          join(dir, "0001-slow.sql"),
          "set local statement_timeout = 0;\nselect pg_sleep(120);\n",
        );
        const applying = migrate.applyMigrations(key, dir).then(
          () => "applied",
          (error: unknown) => error,
        );
        await expect
          .poll(async () => {
            const { rows } = await drizzleOf(console_).execute(
              sql`select 1 from pg_stat_activity where usename = ${`plugin_${key}`} and state = 'active' and query like '%pg_sleep%'`,
            );
            return rows.length;
          })
          .toBe(1);
        forget();
        expect(
          await Promise.race([applying, sleep(40_000, "still waiting", { ref: false })]),
        ).toMatchObject({
          code: "plugin.timeout",
          message: "the migration 0001-slow.sql ran past its time",
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }));

  it("is ended where it runs past the time a step of a plugin's life has, and lets the console's migration lock go", async () => {
    const key = keyOf("mig");
    const migrate = processOf({ migrationMs: 500 });
    await migrate.provision(key);
    const dir = await mkdtemp(join(tmpdir(), "console-migrations-"));
    try {
      // A migration is the plugin's own text: it may set itself any timeout, and ran for as
      // long as it liked under the lock every migration of the console waits for.
      await writeFile(join(dir, "0001-first.sql"), "create table things (id int);\n");
      await writeFile(
        join(dir, "0002-slow.sql"),
        "set local statement_timeout = 0;\ninsert into things values (1);\nselect pg_sleep(120);\n",
      );
      const began = performance.now();
      await expect(migrate.applyMigrations(key, dir)).rejects.toMatchObject({
        code: "plugin.timeout",
        message: "the migration 0002-slow.sql ran past its time",
      });
      expect(performance.now() - began).toBeLessThan(10_000);
      // The console's migrations go on: the lock is free, and the role's session is gone.
      const lock = await drizzleOf(console_).execute<{ got: boolean }>(
        sql`select pg_try_advisory_xact_lock(5434002) as got`,
      );
      expect(lock.rows[0]?.got).toBe(true);
      // What the migration before it made stands, and nothing of the one that was ended.
      expect(
        (await migrate.query(key, "select name from _migrations order by name", [])).rows,
      ).toEqual([{ name: "0001-first.sql" }]);
      expect((await migrate.query(key, "select count(*)::int as n from things", [])).rows).toEqual([
        { n: 0 },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("is not committed once the session that held the migrations' lock has ended, which ends no process", async () => {
    const key = keyOf("lost");
    const api = processOf();
    await api.provision(key);
    const dir = await mkdtemp(join(tmpdir(), "console-migrations-"));
    try {
      await writeFile(
        join(dir, "0001-slow.sql"),
        "create table things (id int);\nselect pg_sleep(1);\n",
      );
      const applying = api.applyMigrations(key, dir).then(
        (applied) => applied,
        (error: unknown) => error,
      );
      // Ended while the migration runs, by whoever keeps the database or as it fails over: the
      // process ended by an error nobody heard, or, where it lived, committed without the lock.
      const end = async (): Promise<boolean | undefined> =>
        (
          await drizzleOf(console_).execute<{ ended: boolean }>(
            sql`select pg_terminate_backend(l.pid) as ended from pg_stat_activity l where l.application_name = 'console-plugin-migrate' and exists (select 1 from pg_stat_activity m where m.usename = ${`plugin_${key}`} and m.state = 'active' and m.query like '%pg_sleep%')`,
          )
        ).rows[0]?.ended;
      await expect.poll(end, { timeout: 5_000 }).toBe(true);
      expect(await applying).toMatchObject({
        code: "plugin.unavailable",
        message: expect.stringMatching(
          /^the session of the migrations' lock ended at the database before 0001-slow\.sql was in \(.+\); try again$/,
        ),
      });
      expect(
        (await api.query(key, "select to_regclass('things') is null as gone", [])).rows,
      ).toEqual([{ gone: true }]);
      expect(await api.applyMigrations(key, dir)).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  /** A process that waits for the migrations' lock, which another run holds, with one to apply. */
  async function waitingForTheLock(
    name: string,
    work: (waiting: {
      readonly key: string;
      readonly api: PluginSqlService;
      readonly applying: Promise<unknown>;
      again(): Promise<number>;
    }) => Promise<void>,
  ): Promise<void> {
    const key = keyOf(name);
    const api = processOf();
    await api.provision(key);
    const dir = await mkdtemp(join(tmpdir(), "console-migrations-"));
    const run = new Client({ connectionString: url });
    await run.connect();
    try {
      await writeFile(join(dir, "0001-first.sql"), "create table things (id int);\n");
      await run.query("select pg_advisory_lock(5434002)");
      const applying = api.applyMigrations(key, dir).then(
        (applied) => applied,
        (error: unknown) => error,
      );
      await expect.poll(() => lockSessions(), { timeout: 5_000 }).toBe(1);
      const again = async (): Promise<number> => {
        await run.query("select pg_advisory_unlock(5434002)");
        return api.applyMigrations(key, dir);
      };
      await work({ key, api, applying, again });
    } finally {
      await run.end();
      await rm(dir, { recursive: true, force: true });
    }
  }
  /** The sessions that asked for the migrations' lock for a plugin; ended by the server where `end` says so. */
  const lockSessions = async (end = false): Promise<number> =>
    (
      await drizzleOf(console_).execute(
        sql`select case when ${end} then pg_terminate_backend(pid) end from pg_stat_activity where application_name = 'console-plugin-migrate' and datname = current_database() and query like '%advisory%'`,
      )
    ).rows.length;

  it(
    "waits to be tried again where the session that waits for the lock is ended, as where the lock was lost",
    () =>
      waitingForTheLock("cutoff", async ({ applying, again }) => {
        expect(await lockSessions(true)).toBe(1);
        const refused = await applying;
        // By this kind of refusal an enabled plugin stays enabled, and a start tries it again.
        expect(refused).toBeInstanceOf(MigrationsWaitRefusal);
        expect(refused).toMatchObject({
          message: expect.stringMatching(
            /^the session of the migrations' lock ended at the database before 0001-first\.sql was in \(.+\); try again$/,
          ),
        });
        expect(await again()).toBe(1);
      }),
    30_000,
  );

  it(
    "ends its wait for the lock with the process, and leaves no session of the role",
    () =>
      waitingForTheLock("halted", async ({ key, api, applying, again }) => {
        const began = performance.now();
        await api.stop();
        const refused = await applying;
        expect(performance.now() - began).toBeLessThan(5_000);
        expect(refused).toBeInstanceOf(MigrationsWaitRefusal);
        expect(refused).toMatchObject({
          message: "the console stopped before 0001-first.sql was in; try again",
        });
        // Nor does what comes after the stop open one, which nobody would end.
        await expect(again()).rejects.toBeInstanceOf(MigrationsWaitRefusal);
        expect(await sessionsOf(key)).toBe(0);
      }),
    30_000,
  );
});

describe("ending a transaction of a plugin's", () => {
  it("keeps it under its time while the commit waits behind a statement that still runs", async () => {
    const key = keyOf("late");
    const api = processOf({ transactionMs: 500 });
    await api.provision(key);
    const free = async (): Promise<boolean> => {
      const got = await drizzleOf(console_).execute<{ got: boolean }>(
        sql`select pg_try_advisory_xact_lock(616161) as got`,
      );
      return got.rows[0]?.got === true;
    };
    const tx = await api.begin(key);
    await api.query(key, "set local statement_timeout = 0", [], tx);
    await api.query(key, "select pg_advisory_xact_lock(616161)", [], tx);
    // A plugin may send a statement and not wait for it, and then the commit: the commit waits
    // behind the statement at the database. The transaction was forgotten as the commit was
    // sent, its time with it, and the statement ran for as long as it liked with what it held.
    const running = api.query(key, "select pg_sleep(120)", [], tx).then(
      () => "done",
      (error: unknown) => (error as { code?: string }).code,
    );
    const began = performance.now();
    await expect(api.commit(key, tx)).rejects.toMatchObject({ code: "plugin.timeout" });
    expect(performance.now() - began).toBeLessThan(10_000);
    expect(await running).toBe("plugin.timeout");
    await expect.poll(free, { timeout: 5_000 }).toBe(true);
    await expect.poll(() => sessionsOf(key), { timeout: 5_000 }).toBe(0);
    // It took no statement and no second end once the commit was sent, and the pool goes on.
    await expect(api.rollback(key, tx)).rejects.toMatchObject({ code: "plugin.not_found" });
    expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
  });

  it("is found by a stop while its commit waits, and the process stops", async () => {
    const key = keyOf("halt");
    const api = processOf();
    await api.provision(key);
    const tx = await api.begin(key);
    await api.query(key, "set local statement_timeout = 0", [], tx);
    const running = api.query(key, "select pg_sleep(120)", [], tx).then(
      () => "done",
      (error: unknown) => (error as { code?: string }).code,
    );
    const committed = api.commit(key, tx).then(
      () => "done",
      (error: unknown) => (error as { code?: string }).code,
    );
    await expect
      .poll(async () => {
        const seen = await drizzleOf(console_).execute<{ n: number }>(
          sql`select count(*)::int as n from pg_stat_activity where usename = ${`plugin_${key}`} and state = 'active'`,
        );
        return seen.rows[0]?.n;
      })
      .toBe(1);
    const began = performance.now();
    await api.stop();
    expect(performance.now() - began).toBeLessThan(10_000);
    expect(await running).toBe("plugin.unavailable");
    expect(await committed).toBe("plugin.unavailable");
  });
});

describe("a plugin's role that is not what provisioning leaves", () => {
  it("is refused while it is a member of another role, by a process that provisioned nothing and by provisioning", async () => {
    const key = keyOf("member");
    const other = `console_test_${run}_other`;
    const api = processOf();
    await api.provision(key);
    // Given by whoever may, since: a role the plugin's may become, whatever that one holds.
    await admin.query(`create role "${other}" with nologin`);
    try {
      await admin.query(`grant "${other}" to "plugin_${key}" with inherit false, set true`);
      const worker = processOf();
      await expect(worker.query(key, "select 1", [])).rejects.toMatchObject({
        code: "plugin.unavailable",
      });
      // Provisioning may not take it back here, the console's user holding nothing of that
      // role: it refuses, in words that give the statement, and the role signs in nowhere.
      const refused = await processOf()
        .provision(key)
        .then(
          () => undefined,
          (error: unknown) => error as { code?: string; message?: string },
        );
      expect(refused?.code).toBe("plugin.unavailable");
      expect(refused?.message).toContain(`is a member of "${other}"`);
      expect(refused?.message).toContain(`REVOKE "${other}" FROM "plugin_${key}";`);
      const login = async (): Promise<boolean | undefined> =>
        (
          await drizzleOf(console_).execute<{ rolcanlogin: boolean }>(
            sql`select rolcanlogin from pg_roles where rolname = ${`plugin_${key}`}`,
          )
        ).rows[0]?.rolcanlogin;
      expect(await login()).toBe(false);
      await expect.poll(() => sessionsOf(key), { timeout: 5_000 }).toBe(0);
      // The process that held it ready is refused as well: its sessions were ended, and the
      // role may not sign in.
      await expect(api.query(key, "select 1", [])).rejects.toMatchObject({
        code: "plugin.unavailable",
      });
      // The owner takes the membership away, and provisioning lets the role sign in again,
      // last of all it does.
      await admin.query(`revoke "${other}" from "plugin_${key}"`);
      await api.provision(key);
      expect(await login()).toBe(true);
      expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
      expect((await worker.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
    } finally {
      await admin.query(`revoke "${other}" from "plugin_${key}"`).catch(() => undefined);
      await admin.query(`drop role if exists "${other}"`);
    }
  });

  it("stays unable to sign in through a provisioning that is refused again", async () => {
    const key = keyOf("shut");
    const api = processOf();
    await api.provision(key);
    // Made a member of a role the console's user holds nothing of, by whoever may: provisioning
    // cannot take that back, and refuses.
    const other = `console_test_${run}_held`;
    await admin.query(`create role "${other}" with nologin`);
    try {
      await admin.query(`grant "${other}" to "plugin_${key}" with inherit false, set true`);
      await expect(processOf().provision(key)).rejects.toMatchObject({
        code: "plugin.unavailable",
      });
      // Refused once, the role is shut. Every later start of a process provisions it again, and
      // is refused again: at no moment of that may the role sign in.
      const seen: boolean[] = [];
      let watching = true;
      const watch = (async () => {
        while (watching) {
          const row = await drizzleOf(console_).execute<{ rolcanlogin: boolean }>(
            sql`select rolcanlogin from pg_roles where rolname = ${`plugin_${key}`}`,
          );
          seen.push(row.rows[0]?.rolcanlogin === true);
        }
      })();
      for (let boot = 0; boot < 5; boot += 1) {
        await expect(processOf().provision(key)).rejects.toMatchObject({
          code: "plugin.unavailable",
        });
      }
      watching = false;
      await watch;
      expect(seen.length).toBeGreaterThan(5);
      expect(seen.includes(true)).toBe(false);
    } finally {
      await admin.query(`revoke "${other}" from "plugin_${key}"`).catch(() => undefined);
      await admin.query(`drop role if exists "${other}"`);
    }
  });

  it("is asked about again by a process that held it ready, once it was shut and provisioned anew", async () => {
    const key = keyOf("reopen");
    const api = processOf();
    await api.provision(key);
    expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
    // Another process refused the role and shut it: it may not sign in, and its sessions ended.
    await drizzleOf(console_).execute(sql.raw(`alter role "plugin_${key}" nologin`));
    await admin.query(
      "select pg_terminate_backend(pid, 5000) from pg_stat_activity where usename = $1",
      [`plugin_${key}`],
    );
    await expect
      .poll(
        () =>
          api.query(key, "select 1", []).then(
            () => "signed in",
            (error: unknown) => (error as Error).message,
          ),
        { timeout: 5_000 },
      )
      .toContain("may not sign in to the database");
    // Provisioned again elsewhere: the process that was refused finds the role fit by itself.
    await processOf().provision(key);
    expect((await api.query(key, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
  });
});

describe("purging a plugin's schema whose role was made before the console's user held what it holds", () => {
  it("gives itself what the role holds first, and leaves nothing", async () => {
    const key = keyOf("old");
    const api = processOf();
    await api.provision(key);
    await api.query(key, "create table things (id int)", []);
    await api.query(key, "select lo_create(0)", []);
    // As a release before left it: the console's user is no member of the role.
    await drizzleOf(console_).execute(sql.raw(`revoke "plugin_${key}" from current_user`));
    await api.purge(key);
    const left = await drizzleOf(console_).execute<{ roles: number; schemas: number }>(
      sql`select (select count(*)::int from pg_roles where rolname = ${`plugin_${key}`}) as roles,
                 (select count(*)::int from pg_namespace where nspname = ${`plugin_${key}`}) as schemas`,
    );
    expect(left.rows[0]).toEqual({ roles: 0, schemas: 0 });
  });
});
