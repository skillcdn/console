import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzleOf } from "../db/client.js";
import { buildIndexes } from "../db/indexes.js";
import { settledEnd } from "../db/queries/event-order.js";
import { recordEvent } from "../db/queries/events.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { gatewayOf } from "../testing/gateway.js";
import { CONSOLE_SCHEMAS, type PluginSqlOptions, PluginSqlService, sqlNameOf } from "./sql.js";

// A plugin's schema and role against a real database (docs/specs/plugins/records-and-sql.md,
// "SQL"): made with rights on its own schema alone, its migrations applied as the role, its
// statements bounded, its transactions its own, and nothing left after purge. The development
// database's user is a superuser, which may make roles. The role is the cluster's, not the
// database's: this file's plugin is named for this run, so that neither the files and the checkouts
// that run beside it meet it, nor a run after one that was stopped before it could take it away.

const tally = `tally${randomBytes(4).toString("hex")}`;
const role = sqlNameOf(tally);
/** The role's name as a text within a statement, where a parameter would have no type. */
const named = sql.raw(`'${role}'`);

let testDatabase: TestDatabase;
let service: PluginSqlService;
let migrations: string;
const logged: Record<string, unknown>[] = [];

/** The schemas the service said it closed to PUBLIC, since the last look. */
function closedSaid(): unknown[] {
  const said = logged
    .filter((line) => typeof line.msg === "string" && line.msg.startsWith("PUBLIC may no longer"))
    .map((line) => line.schemas);
  logged.length = 0;
  return said;
}

const serviceOf = (
  options: {
    readonly lockWaitMs?: number;
    readonly statementMs?: number;
    readonly migrationMs?: number;
    readonly connectionString?: string;
    readonly came?: PluginSqlOptions["came"];
  } = {},
) =>
  new PluginSqlService({
    database: testDatabase.database,
    connectionString: testDatabase.connectionString,
    ca: undefined,
    logger: pino(
      { level: "warn" },
      { write: (line: string) => void logged.push(JSON.parse(line) as Record<string, unknown>) },
    ),
    ...options,
  });

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  service = serviceOf();
  migrations = await mkdtemp(join(tmpdir(), "console-plugin-migrations-"));
  await writeFile(
    join(migrations, "0001-init.sql"),
    "create table things (id serial primary key, name text not null);\n",
  );
  await writeFile(join(migrations, "0002-more.sql"), "alter table things add column note text;\n");
  await writeFile(join(migrations, "notes.txt"), "not a migration\n");
});

afterAll(async () => {
  await service?.stop();
  await testDatabase?.drop();
  if (migrations !== undefined) {
    await rm(migrations, { recursive: true, force: true });
  }
});

describe("a plugin's schema", () => {
  it("is available where the console's user may make roles", async () => {
    expect(await service.available()).toBe(true);
    expect(sqlNameOf("leave-days")).toBe("plugin_leave_days");
  });

  it("is made with a role that reaches its own schema and nothing of the console's", async () => {
    await service.provision(tally);
    // A new database lets every role use `public`: provisioning took that from PUBLIC, and said so.
    expect(closedSaid()).toEqual([["public"]]);
    expect(await service.applyMigrations(tally, migrations)).toBe(2);
    expect(await service.applyMigrations(tally, migrations)).toBe(0);
    const inserted = await service.query(
      tally,
      "insert into things (name) values ($1) returning id, name",
      ["one"],
    );
    expect(inserted.rows).toEqual([{ id: 1, name: "one" }]);
    expect(inserted.rowCount).toBe(1);
    await expect(
      service.query(tally, "select id from public.workspaces limit 1", []),
    ).rejects.toMatchObject({
      code: "plugin.invalid_args",
      message: expect.stringContaining("permission denied"),
    });
    await expect(
      service.query(tally, "create table public.mine (id int)", []),
    ).rejects.toMatchObject({ code: "plugin.invalid_args" });
    const setting = await service.query(tally, "show statement_timeout", []);
    expect(setting.rows[0]).toEqual({ statement_timeout: "10s" });
    const path = await service.query(tally, "show search_path", []);
    expect(path.rows[0]).toEqual({ search_path: role });
    // As the console's own sessions (ADR-0277).
    const jit = await service.query(tally, "show jit", []);
    expect(jit.rows[0]).toEqual({ jit: "off" });
  });

  it("asks for the migrations' lock and waits for it in no statement, so that the run that holds it builds its index (ADR-0285)", async () => {
    const db = drizzleOf(testDatabase.database);
    // A run of `migrate` under way: it holds the migrations' lock, and has an index to build.
    const run = new Client({
      connectionString: testDatabase.connectionString,
      application_name: "console-migrate",
    });
    await run.connect();
    const hasty = serviceOf({ lockWaitMs: 1_000 });
    try {
      await run.query("select pg_advisory_lock(5434002)");
      await run.query("drop index public.events_task_order_idx");
      // With every migration in, as at a start after `migrate` ran, the lock is not asked for.
      expect(await hasty.applyMigrations(tally, migrations)).toBe(0);
      await writeFile(join(migrations, "0003-late.sql"), "create table late (id int);\n");
      // One to apply waits for the run and gives up as the console's own migrations do, saying
      // which session holds the lock.
      await expect(hasty.applyMigrations(tally, migrations)).rejects.toMatchObject({
        code: "plugin.unavailable",
        message: expect.stringMatching(
          /^another run of the migrations held their lock for more than 1 s: console-migrate, process \d+ at the database, there since \S+Z; try again once it has ended$/,
        ),
      });
      // The next plugin of the same start waits no second time: it asks once and is told the same.
      const asked = Date.now();
      await expect(hasty.applyMigrations(tally, migrations)).rejects.toMatchObject({
        code: "plugin.unavailable",
      });
      expect(Date.now() - asked).toBeLessThan(1_000);
      // A process that starts meanwhile applies the plugin's migrations, and is not given the lock.
      const applying = service.applyMigrations(tally, migrations).then(
        (applied) => applied,
        (error: unknown) => error,
      );
      await expect
        .poll(
          async () =>
            (
              await db.execute<{ n: number }>(
                sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and application_name = 'console-plugin-migrate' and query like '%advisory_lock%'`,
              )
            ).rows[0]?.n,
          { timeout: 5_000 },
        )
        .toBe(1);
      // A build waits for every snapshot older than its own, and a statement that waits holds
      // one: waited for so, the lock's holder and its waiter each waited for the other, until
      // the database ended one of them as a deadlock.
      expect(await buildIndexes(run)).toEqual({ built: ["events_task_order_idx"], failed: [] });
      await run.query("select pg_advisory_unlock(5434002)");
      expect(await applying).toBe(1);
    } finally {
      await hasty.stop();
      await run.end();
    }
  });

  it("uses no schema of the console's or of another plugin's, and is refused a table there before any lock (ADR-0133)", async () => {
    const db = drizzleOf(testDatabase.database);
    // What a keeper of the database opened to every role is closed again when a plugin is next
    // provisioned: the console's schemas, and another plugin's.
    await db.execute(sql`create schema plugin_elsewhere`);
    await db.execute(sql`create table plugin_elsewhere.kept (id int)`);
    await db.execute(sql`grant usage on schema public, transcript, plugin_elsewhere to public`);
    await service.provision(tally);
    expect(closedSaid()).toEqual([["plugin_elsewhere", "public", "transcript"]]);
    const schemas = await db.execute<{ schema: string; everyone: boolean; plugin: boolean }>(sql`
      select n.nspname as schema,
             exists (select 1 from aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
                     where a.grantee = 0) as everyone,
             has_schema_privilege(${named}, n.oid, 'USAGE, CREATE') as plugin
      from pg_namespace n
      where not starts_with(n.nspname, 'pg_temp_') and not starts_with(n.nspname, 'pg_toast_temp_')
      order by n.nspname`);
    expect(schemas.rows).toEqual([
      { schema: "drizzle", everyone: false, plugin: false },
      { schema: "feed_order", everyone: false, plugin: false },
      { schema: "information_schema", everyone: true, plugin: true },
      { schema: "pg_catalog", everyone: true, plugin: true },
      { schema: "pg_toast", everyone: false, plugin: false },
      { schema: "plugin_elsewhere", everyone: false, plugin: false },
      { schema: role, everyone: false, plugin: true },
      { schema: "public", everyone: false, plugin: false },
      { schema: "transcript", everyone: false, plugin: false },
    ]);
    // Every schema the migrations make is one the service closes: a new one is added there.
    expect(
      schemas.rows
        .map((row) => row.schema)
        .filter(
          (name) =>
            !name.startsWith("pg_") && !name.startsWith("plugin_") && name !== "information_schema",
        ),
    ).toEqual([...CONSOLE_SCHEMAS].sort());

    const toast = await db.execute<{ name: string }>(
      sql`select reltoastrelid::regclass::text as name from pg_class where oid = 'public.tasks'::regclass`,
    );
    // Each way of naming a table there is tried while the console holds the tables as a migration
    // would: a way that reached for a lock on one would wait for it until its statement's time.
    const blocker = new Client({ connectionString: testDatabase.connectionString });
    await blocker.connect();
    try {
      await blocker.query("begin");
      await blocker.query(
        "lock table public.tasks, transcript.events, drizzle.__drizzle_migrations, feed_order.events, plugin_elsewhere.kept in access exclusive mode",
      );
      const named: readonly (readonly [string, string])[] = [
        ["select 1 from public.tasks", "public"],
        ["select 1 from public.tasks for update", "public"],
        ["prepare held as select 1 from public.tasks for share", "public"],
        ["lock table public.tasks in access share mode", "public"],
        ["create table part partition of public.tasks for values in (1)", "public"],
        ["create table copied (like public.tasks)", "public"],
        ["create table kid () inherits (public.tasks)", "public"],
        ["alter table things inherit public.tasks", "public"],
        ["create table pointing (task uuid references public.tasks (id))", "public"],
        ["create view seen as select * from public.tasks", "public"],
        ["create materialized view kept as select * from public.tasks with no data", "public"],
        [
          "create function counted() returns bigint language sql begin atomic select count(*) from public.tasks; end",
          "public",
        ],
        [
          "create trigger watching before update on public.tasks for each row execute function suppress_redundant_updates_trigger()",
          "public",
        ],
        ["create rule never as on insert to public.tasks do instead nothing", "public"],
        ["create statistics together on title, body from public.tasks", "public"],
        ["create index on public.tasks (title)", "public"],
        ["alter table public.tasks add column mine int", "public"],
        ["comment on table public.tasks is 'mine'", "public"],
        ["analyze public.tasks", "public"],
        ["explain select 1 from public.tasks", "public"],
        ["grant select on public.tasks to public", "public"],
        ["select 'public.tasks'::regclass", "public"],
        ["select pg_relation_size('public.tasks')", "public"],
        ["select null::public.tasks", "public"],
        ["select 1 from transcript.events", "transcript"],
        [
          "create table part partition of transcript.events for values in ('2000-01')",
          "transcript",
        ],
        ["select 1 from drizzle.__drizzle_migrations", "drizzle"],
        ["select 1 from feed_order.events", "feed_order"],
        ["select 1 from plugin_elsewhere.kept", "plugin_elsewhere"],
        [`select 1 from ${toast.rows[0]?.name ?? "pg_toast.none"}`, "pg_toast"],
      ];
      const refusedAtOnce = async (statement: string, schema: string, tx?: string) => {
        const began = performance.now();
        await expect(service.query(tally, statement, [], tx), statement).rejects.toMatchObject({
          code: "plugin.invalid_args",
          message: expect.stringContaining(`permission denied for schema ${schema}`),
        });
        expect(performance.now() - began, statement).toBeLessThan(4_000);
      };
      for (const [statement, schema] of named) {
        const tx = await service.begin(tally);
        try {
          await refusedAtOnce(statement, schema, tx);
        } finally {
          await service.rollback(tally, tx);
        }
      }
      // A function of the plugin's own that names the table is refused when it runs.
      const tx = await service.begin(tally);
      try {
        await service.query(
          tally,
          "create function peeked() returns bigint language plpgsql as $$ begin return (select count(*) from public.tasks); end $$",
          [],
          tx,
        );
        await refusedAtOnce("select peeked()", "public", tx);
      } finally {
        await service.rollback(tally, tx);
      }
      // A vacuum runs outside a transaction.
      await refusedAtOnce("vacuum public.tasks", "public");
    } finally {
      await blocker.query("rollback");
      await blocker.end();
    }
  });

  it("holds up no event and no reader of the feed with a lock it may take (ADR-0125)", async () => {
    const workspace = await ensureWorkspace(testDatabase.database, {
      name: "Acme",
      now: new Date(),
    });
    const happen = () =>
      drizzleOf(testDatabase.database).transaction((tx) =>
        recordEvent(tx, {
          workspaceId: workspace.id,
          kind: "workspace.updated",
          actor: undefined,
          data: { fields: ["name"] },
          now: new Date(),
        }),
      );
    const before = await happen();
    // Any role may take an advisory lock, a plugin's among them. The feeds' order was held by
    // two of them once, under these keys: a plugin that took them alone stopped every write of
    // the board, and one that took them shared kept every feed from settling.
    const tx = await service.begin(tally);
    try {
      for (const key of [1, 2]) {
        const taken = await service.query(
          tally,
          "select pg_try_advisory_lock(1702261875, $1) as taken",
          [key],
          tx,
        );
        expect(taken.rows).toEqual([{ taken: true }]);
      }
      const began = performance.now();
      const written = await happen();
      expect(written).toBeGreaterThan(before);
      expect(performance.now() - began).toBeLessThan(4_000);
      expect(await settledEnd(testDatabase.database, "console")).toBe(written);
    } finally {
      await service.query(tally, "select pg_advisory_unlock_all()", [], tx);
      await service.rollback(tally, tx);
    }
  }, 20_000);

  it("is refused the lock of a feed's order, whichever way it asks for it, and holds up nobody asking (ADR-0125)", async () => {
    // The order is held by locks on two tables in a schema of their own, and by a function that
    // asks for them alone: the role may not so much as name any of the three. A role that may
    // name a table may lock it without a right on it: a statement prepared over it holds the
    // lock its reading would take until the transaction ends, and some statements queue for the
    // table alone before they are refused. Each way is tried while a writer of the feed is under
    // way, so that one that queued for the table would wait.
    const workspace = await ensureWorkspace(testDatabase.database, {
      name: "Acme",
      now: new Date(),
    });
    let numbered: () => void = () => {};
    let commit: () => void = () => {};
    const wasNumbered = new Promise<void>((resolve) => {
      numbered = resolve;
    });
    const mayCommit = new Promise<void>((resolve) => {
      commit = resolve;
    });
    const writer = drizzleOf(testDatabase.database).transaction(async (writing) => {
      await recordEvent(writing, {
        workspaceId: workspace.id,
        kind: "workspace.updated",
        actor: undefined,
        data: { fields: ["name"] },
        now: new Date(),
      });
      numbered();
      await mayCommit;
    });
    try {
      await wasNumbered;
      for (const statement of [
        "lock table feed_order.events in row share mode",
        "lock table feed_order.events in exclusive mode nowait",
        "lock table feed_order.plugin_events in access share mode",
        "select 1 from feed_order.plugin_events for share",
        "prepare held as select 1 from feed_order.events for share",
        "comment on table feed_order.events is 'mine'",
        "create table part partition of feed_order.events for values in (true)",
        "create table kid () inherits (feed_order.plugin_events)",
        "analyze feed_order.events",
        "select feed_order.writers_ended('console')",
      ]) {
        const tx = await service.begin(tally);
        const began = performance.now();
        try {
          await expect(service.query(tally, statement, [], tx), statement).rejects.toMatchObject({
            code: "plugin.invalid_args",
            message: expect.stringContaining("permission denied for schema feed_order"),
          });
          expect(performance.now() - began, statement).toBeLessThan(4_000);
        } finally {
          await service.rollback(tally, tx);
        }
      }
    } finally {
      commit();
      await writer;
    }
    // The schema and the tables are the console's own, and nobody was given anything on them;
    // neither may anyone but their owner call the function.
    const owned = await drizzleOf(testDatabase.database).execute<{
      table: string;
      ours: boolean;
      others: number;
      theirs: boolean;
    }>(sql`
      select c.relname as "table",
             pg_get_userbyid(c.relowner) = current_user
               and pg_get_userbyid(n.nspowner) = current_user as ours,
             ((select count(*) from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                 where a.grantee <> c.relowner)
              + (select count(*) from aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
                 where a.grantee <> n.nspowner))::int as others,
             has_schema_privilege(${named}, n.oid, 'usage')
               or has_table_privilege(${named}, c.oid, 'select, insert, update, delete, truncate, references, trigger, maintain') as theirs
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'feed_order' and c.relkind = 'r'
      order by c.relname`);
    expect(owned.rows).toEqual([
      { table: "events", ours: true, others: 0, theirs: false },
      { table: "plugin_events", ours: true, others: 0, theirs: false },
    ]);
    const callable = await drizzleOf(testDatabase.database).execute<{ theirs: boolean }>(
      sql`select has_function_privilege(${named}, 'feed_order.writers_ended(text)', 'execute') as theirs`,
    );
    expect(callable.rows).toEqual([{ theirs: false }]);
  });

  it("bounds a result, and refuses a statement that is not one", async () => {
    await expect(
      service.query(tally, "select generate_series(1, 20000) as n", []),
    ).rejects.toMatchObject({ code: "plugin.too_many" });
    await expect(service.query(tally, "select from nowhere", [])).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
    await expect(service.query(tally, "", [])).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
    // The role's own bound is ten seconds, as the tests around this one read it of the server;
    // here a process that gives a statement less.
    const hurried = serviceOf({ statementMs: 200 });
    try {
      await expect(hurried.query(tally, "select pg_sleep(5)", [])).rejects.toMatchObject({
        code: "plugin.timeout",
      });
    } finally {
      await hurried.stop();
    }
  });

  // The console's memory is every workspace's where a deployment holds several, and a result is
  // measured once it is there: what a statement answers without an end is cut off as it comes.
  describe("cuts off an answer as it comes", () => {
    /** Each answers for as long as it is listened to: past the time a statement has. */
    const WITHOUT_END: readonly [string, string, string][] = [
      ["of rows", "rows", "select generate_series(1, 1000000000) as n"],
      [
        "of rows with nothing in them",
        "rows",
        "select from (select generate_series(1, 1000000000)) as n",
      ],
      [
        "of notices",
        "bytes",
        "do $$ begin loop raise notice '%', repeat('x', 10000); end loop; end $$",
      ],
    ];
    let patient: PluginSqlService;
    beforeAll(() => {
      patient = serviceOf({ statementMs: 10_000, migrationMs: 10_000 });
    });
    afterAll(() => patient.stop());
    const refused = { code: "plugin.too_many", message: expect.stringMatching(/^a result holds /) };

    it.each(WITHOUT_END)("%s", async (_, what, statement) => {
      await expect(patient.query(tally, statement, [])).rejects.toMatchObject({
        code: "plugin.too_many",
        message: expect.stringMatching(new RegExp(`^a result holds \\d+ ${what} at most$`)),
      });
      expect((await patient.query(tally, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
    });

    it("and says what was read of each, whether it arrived, was refused or was cut off", async () => {
      const came: { key: string; bytes: number; rows?: number; values?: number }[] = [];
      const counting = serviceOf({ came: (key, what) => came.push({ key, ...what }) });
      const ask = async (rows: number): Promise<number> => {
        came.length = 0;
        const wide = `select n, n as m, n as o from generate_series(1, ${rows}) as n`;
        await counting.query(tally, wide, []).catch(() => undefined);
        await vi.waitFor(() => expect(came.length).toBeGreaterThan(0));
        const [first] = came;
        expect(first?.key).toBe(tally);
        expect(first?.values).toBe(3 * (first?.rows ?? 0));
        // Three numbers a row take more than twenty bytes, whoever counts them.
        expect(first?.bytes).toBeGreaterThan(20 * (first?.rows ?? 0));
        return first?.rows ?? 0;
      };
      try {
        // One that comes in a single piece too, with what says that it is over.
        expect(await ask(10)).toBe(10);
        expect(await ask(5_000)).toBe(5_000);
        expect(await ask(19_000)).toBe(19_000);
        // Not by how far past the bound the last piece went.
        expect(await ask(1_000_000)).toBeGreaterThan(20_000);
      } finally {
        await counting.stop();
      }
    });

    it("of each statement by itself, however much those before it answered", async () => {
      const tx = await service.begin(tally);
      for (let asked = 0; asked < 4; asked += 1) {
        const long = "select n, repeat('x', 300) as x from generate_series(1, 9000) n";
        expect((await service.query(tally, long, [], tx)).rowCount).toBe(9_000);
      }
      await service.commit(tally, tx);
    });

    it("of one value, before all of it is in memory", async () => {
      const before = process.memoryUsage().arrayBuffers;
      let most = 0;
      const looks = setInterval(() => {
        most = Math.max(most, process.memoryUsage().arrayBuffers - before);
      }, 1);
      try {
        await expect(
          patient.query(tally, "select repeat('x', 120000000) as x", []),
        ).rejects.toMatchObject(refused);
      } finally {
        clearInterval(looks);
      }
      expect(most).toBeLessThan(64 * 1024 * 1024);
    });

    it("in a transaction, which is over with it", async () => {
      const tx = await patient.begin(tally);
      await patient.query(tally, "insert into things (name) values ('never kept')", [], tx);
      await expect(
        patient.query(tally, "select generate_series(1, 1000000000) as n", [], tx),
      ).rejects.toMatchObject(refused);
      await expect(patient.query(tally, "select 1", [], tx)).rejects.toMatchObject({
        code: "plugin.not_found",
      });
      await expect(patient.commit(tally, tx)).rejects.toMatchObject({ code: "plugin.not_found" });
      // A commit sent behind the statement is refused as well, and nothing of it is committed.
      const second = await patient.begin(tally);
      const [cut, committed] = await Promise.allSettled([
        patient.query(tally, "select generate_series(1, 1000000000) as n", [], second),
        patient.commit(tally, second),
      ]);
      expect(cut).toMatchObject({ status: "rejected", reason: refused });
      expect(committed).toMatchObject({ status: "rejected", reason: { name: "PluginRefusal" } });
      const kept = await patient.query(tally, "select from things where name = 'never kept'", []);
      expect(kept.rowCount).toBe(0);
    });

    it("of an error, whose words are said to a bound", async () => {
      const failed = await patient
        .query(tally, "do $$ begin raise exception '%', repeat('x', 5000000); end $$", [])
        .then(
          () => undefined,
          (error: { readonly code: string; readonly message: string }) => error,
        );
      expect(failed?.code).toBe("plugin.invalid_args");
      expect(failed?.message).toMatch(/^the database refused the statement: x+…$/);
      expect(failed?.message.length).toBeLessThan(2_100);
    });

    it("of a migration at its own bound alone, far past any number of rows a workspace has, and says what to write instead", async () => {
      const dir = await mkdtemp(join(tmpdir(), "console-plugin-migrations-"));
      const long = serviceOf({ migrationMs: 120_000 });
      try {
        // Two statements in one file, each past what a result holds, and notices past its bytes.
        await writeFile(
          join(dir, "0003-touch.sql"),
          [
            "create table touched (id integer primary key, times integer not null default 0);",
            "insert into touched (id) select generate_series(1, 35000);",
            "create function touch(one integer) returns integer language sql as 'update touched set times = times + 1 where id = one returning times';",
            "select touch(id) from touched;",
            "select touch(id) from touched;",
            "do $$ declare one record; begin for one in select id from touched loop raise notice '% %', one.id, repeat('x', 300); end loop; end $$;",
            "",
          ].join("\n"),
        );
        const before = process.memoryUsage().heapUsed;
        expect(await long.applyMigrations(tally, dir)).toBe(1);
        expect((await long.query(tally, "select min(times) as n from touched", [])).rows).toEqual([
          { n: 2 },
        ]);
        // No row of theirs is kept, and the next statement on the session has a result's bound.
        expect(process.memoryUsage().heapUsed - before).toBeLessThan(200 * 1024 * 1024);
        await expect(
          long.query(tally, "select generate_series(1, 1000000000) as n", []),
        ).rejects.toMatchObject({ message: "a result holds 10000 rows at most" });
        await writeFile(
          join(dir, "0004-flood.sql"),
          "select repeat('x', 1000000), generate_series(1, 1000000000);\n",
        );
        await expect(long.applyMigrations(tally, dir)).rejects.toMatchObject({
          code: "plugin.failed",
          message: expect.stringMatching(
            /^the migration 0004-flood\.sql failed: its statements answer more than 268435456 bytes, .* write "perform" in a "do" block/,
          ),
        });
      } finally {
        await long.stop();
        await rm(dir, { recursive: true, force: true });
      }
    }, 180_000);
  });

  it("says the database did not answer where a connection died without a word, and asks the next on another", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, forget }) => {
      const through = serviceOf({ statementMs: 500, connectionString });
      try {
        expect((await through.query(tally, "select 1 as n", [])).rows).toEqual([{ n: 1 }]);
        forget();
        await expect(through.query(tally, "select 2 as n", [])).rejects.toMatchObject({
          code: "plugin.timeout",
          message: "the database did not answer the statement",
        });
        expect((await through.query(tally, "select 3 as n", [])).rows).toEqual([{ n: 3 }]);
      } finally {
        await through.stop();
      }
    }));

  it("gives a connection back to the pool as a new one: nothing a statement set or took for its session outlasts it", async () => {
    const console_ = drizzleOf(testDatabase.database);
    const free = async (key: number): Promise<boolean> => {
      const got = await console_.execute<{ got: boolean }>(
        sql`select pg_try_advisory_xact_lock(${key}) as got`,
      );
      return got.rows[0]?.got === true;
    };
    // A lock taken for the session is let go with the statement's connection: the pool hands
    // that very connection to the next call, and without the reset the lock stayed for as long
    // as the plugin kept asking, a migration's lock or another plugin's among them.
    await service.query(tally, "select pg_advisory_lock(424242)", []);
    expect(await free(424242)).toBe(true);
    // A timeout the role set to nothing is the role's own again at the next call.
    await service.query(tally, "set statement_timeout = 0", []);
    const timeout = await service.query(tally, "show statement_timeout", []);
    expect(timeout.rows).toEqual([{ statement_timeout: "10s" }]);
    // So is a transaction's connection, once the transaction ended.
    const tx = await service.begin(tally);
    await service.query(tally, "select pg_advisory_lock(424243)", [], tx);
    await service.query(tally, "set statement_timeout = 0", [], tx);
    await service.commit(tally, tx);
    expect(await free(424243)).toBe(true);
    expect((await service.query(tally, "show statement_timeout", [])).rows).toEqual([
      { statement_timeout: "10s" },
    ]);
    // A statement that opened a transaction and left it open has a connection that cannot be
    // reset: it is ended, and no session of the role stands inside a transaction afterwards.
    await service.query(tally, "begin", []);
    const inside = async (): Promise<number> => {
      const seen = await console_.execute<{ n: number }>(
        sql`select count(*)::int as n from pg_stat_activity where usename = ${named} and state like 'idle in transaction%'`,
      );
      return seen.rows[0]?.n ?? -1;
    };
    await expect.poll(inside, { timeout: 5_000 }).toBe(0);
    // The pool goes on with a connection of its own making.
    expect((await service.query(tally, "select 1 as one", [])).rows).toEqual([{ one: 1 }]);
  }, 20_000);

  it("takes one statement at a time, and runs none of a text that holds several", async () => {
    const before = await service.query(tally, "select count(*)::int as n from things", []);
    // With no parameters such a text once ran whole, a `begin` in it too, and answered nothing
    // a caller could read. The server now takes it for no statement at all.
    await expect(
      service.query(tally, "insert into things (name) values ('stray'); select 1", []),
    ).rejects.toMatchObject({ code: "plugin.invalid_args" });
    await expect(
      service.query(tally, "begin; select pg_advisory_xact_lock(424244)", []),
    ).rejects.toMatchObject({ code: "plugin.invalid_args" });
    const after = await service.query(tally, "select count(*)::int as n from things", []);
    expect(after.rows).toEqual(before.rows);
    // In a transaction of the plugin's too.
    const tx = await service.begin(tally);
    await expect(service.query(tally, "select 1; select 2", [], tx)).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
    await service.rollback(tally, tx);
  });

  it("runs a transaction as a unit, committed or rolled back", async () => {
    const tx = await service.begin(tally);
    await service.query(tally, "insert into things (name) values ($1)", ["two"], tx);
    await service.query(tally, "insert into things (name) values ($1)", ["three"], tx);
    await service.commit(tally, tx);
    const undone = await service.begin(tally);
    await service.query(tally, "insert into things (name) values ($1)", ["four"], undone);
    await service.rollback(tally, undone);
    await expect(service.query(tally, "select 1", [], undone)).rejects.toMatchObject({
      code: "plugin.not_found",
    });
    const counted = await service.query(tally, "select count(*)::int as n from things", []);
    expect(counted.rows).toEqual([{ n: 3 }]);
  });

  it("is brought to what it must be when provisioned again, and what is open goes on", async () => {
    const db = drizzleOf(testDatabase.database);
    // A power the role was given meanwhile is taken again.
    await db.execute(sql`alter role ${sql.identifier(role)} createdb`);
    // A transaction of the plugin's is open while the console provisions again, as another
    // process of the deployment does at its start: the role keeps its password, so nothing that
    // is open has to give way, and nothing signs in in vain afterwards (ADR-0148).
    const tx = await service.begin(tally);
    await service.query(tally, "insert into things (name) values ($1)", ["five"], tx);
    await service.provision(tally);
    const powers = await db.execute<{ createdb: boolean }>(
      sql`select rolcreatedb as createdb from pg_roles where rolname = ${named}`,
    );
    expect(powers.rows).toEqual([{ createdb: false }]);
    await service.query(tally, "insert into things (name) values ($1)", ["six"], tx);
    await service.rollback(tally, tx);
    // The role was given what the server keeps of its password, never the password, so the
    // statement a server may log holds no credential. A session made anew signs in with the
    // password itself, which proves the two belong together wherever the server asks for a
    // password, as the tests' own does: had the server taken what it was given for a password
    // and kept its own of that, the password itself would sign nobody in.
    await db.execute(
      sql`select pg_terminate_backend(pid, 5000) from pg_stat_activity where usename = ${named}`,
    );
    await expect
      .poll(
        () =>
          service.query(tally, "select count(*)::int as n from things", []).then(
            (counted) => counted.rows,
            () => undefined,
          ),
        { timeout: 5_000 },
      )
      .toEqual([{ n: 3 }]);
    expect(await service.applyMigrations(tally, migrations)).toBe(0);
    // What the console's user holds of the role: what the role holds, so that it may end the
    // role's sessions and drop what the role owns, and never the right to become it. The role
    // is a member of nothing.
    const held = await db.execute<{ inherits: boolean; becomes: boolean; member: number }>(sql`
      select bool_or(m.inherit_option) as inherits, bool_or(m.set_option) as becomes,
             (select count(*)::int from pg_auth_members o
               where o.member = (select oid from pg_roles where rolname = ${named})) as member
      from pg_auth_members m
      where m.roleid = (select oid from pg_roles where rolname = ${named})
        and m.member = (select oid from pg_roles where rolname = current_user)`);
    expect(held.rows).toEqual([{ inherits: true, becomes: false, member: 0 }]);
  });

  it("has its role given what is in the schema and is the console's user's, as a restore without owners leaves it", async () => {
    const db = drizzleOf(testDatabase.database);
    // One of each kind of thing a plugin's migrations make, a name that must be quoted among them.
    for (const statement of [
      `create type mood as enum ('good', 'bad')`,
      "create domain short as text check (length(value) < 9)",
      "create type pair as (a int, b int)",
      'create table "Told" (id int generated always as identity primary key, mood mood, word short)',
      "create sequence apart",
      `create view told as select word from "Told"`,
      "create function twice(n int, w short) returns int language sql as 'select n * 2'",
    ]) {
      await service.query(tally, statement, []);
    }
    const owners = async (): Promise<unknown[]> =>
      (
        await db.execute(sql`
          select distinct o.owner from (
            select pg_get_userbyid(c.relowner) as owner from pg_class c where c.relnamespace = ${role}::regnamespace
            union all select pg_get_userbyid(p.proowner) from pg_proc p where p.pronamespace = ${role}::regnamespace
            union all select pg_get_userbyid(t.typowner) from pg_type t where t.typnamespace = ${role}::regnamespace) o`)
      ).rows.map((row) => row.owner);
    expect(await owners()).toEqual([role]);
    await db.execute(sql`reassign owned by ${sql.identifier(role)} to current_user`);
    expect(await owners()).not.toContain(role);
    await expect(service.query(tally, "select name from things", [])).rejects.toMatchObject({
      message: expect.stringContaining("permission denied"),
    });

    await service.provision(tally);
    expect(await owners()).toEqual([role]);
    expect((await service.query(tally, "select count(*)::int as n from things", [])).rows).toEqual([
      { n: 3 },
    ]);
    await service.query(tally, `insert into "Told" (mood, word) values ('good', 'here')`, []);
    expect(
      (await service.query(tally, "select word, twice(2, word) as n from told", [])).rows,
    ).toEqual([{ word: "here", n: 4 }]);
    expect(await service.applyMigrations(tally, migrations)).toBe(0);
    // The console's user could become the role for as long as that took, and may no longer.
    const { rows } = await db.execute<{ becomes: boolean }>(sql`
      select bool_or(m.set_option) as becomes from pg_auth_members m
      where m.roleid = ${role}::regrole and m.member = (select oid from pg_roles where rolname = current_user)`);
    expect(rows).toEqual([{ becomes: false }]);
  });

  it("refuses a plugin nobody provisioned, and makes nothing on a statement's way", async () => {
    await expect(service.query("ghost", "select 1", [])).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
    await expect(service.begin("ghost")).rejects.toMatchObject({ code: "plugin.unavailable" });
    const made = await drizzleOf(testDatabase.database).execute<{ n: number }>(
      sql`select count(*)::int as n from pg_roles where rolname = 'plugin_ghost'`,
    );
    expect(made.rows).toEqual([{ n: 0 }]);
  });

  it("purges the schema and the role, leaving nothing", async () => {
    await service.purge(tally);
    const { drizzleOf } = await import("../db/client.js");
    const { sql } = await import("drizzle-orm");
    const db = drizzleOf(testDatabase.database);
    const schemas = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_namespace where nspname = ${named}`,
    );
    expect(schemas.rows[0]?.n).toBe(0);
    const roles = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_roles where rolname = ${named}`,
    );
    expect(roles.rows[0]?.n).toBe(0);
    await expect(service.query(tally, "select 1", [])).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
  });
});
