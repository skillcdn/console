import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pluginPath, REST_ROUTES, restErrorSchema, restPluginsSchema } from "@skillcdn/console/api";
import { eq, sql } from "drizzle-orm";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type Database, drizzleOf } from "../db/client.js";
import { enableInstall, findInstall } from "../db/queries/plugins.js";
import { pluginInstalls } from "../db/schema.js";
import { discoverPlugins } from "../plugins/discovery.js";
import type { Invoker, Plugins } from "../plugins/registry.js";
import { PluginSqlService } from "../plugins/sql.js";
import { apiOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness, type Harness } from "../testing/harness.js";
import { pluginApiOf, pluginsOn, startPlugins } from "../testing/plugin-console.js";
import { SQL_PLUGIN_DIR } from "../testing/plugins.js";

// A plugin with a schema of its own, end to end: enabled with consent to storage:sql, its schema
// and role made and its migrations applied, its commands running statements as the role through
// ctx.sql, held to the role's rights and the bounds, and nothing left of the schema after purge.

/** The command that writes most is given longer: its statements run as the plugin's role. */
const TIMEOUTS = { command: 15_000, query: 10_000, lifecycle: 10_000 };
const logger = pino({ level: "silent" });
const h = pluginsOn(
  process.env,
  { tally: SQL_PLUGIN_DIR },
  { plugins: ({ testDatabase }) => ({ sql: sqlOn(testDatabase), timeouts: TIMEOUTS }) },
);
const { get, send, readAs } = apiOf(h);
const { callerOf, enable } = pluginApiOf(h);
let admin: string;
let alice: Invoker;

async function schemaExists(): Promise<boolean> {
  const result = await drizzleOf(h.database).execute<{ n: number }>(
    sql`select count(*)::int as n from pg_namespace where nspname = 'plugin_tally'`,
  );
  return result.rows[0]?.n === 1;
}

/** The plugin enabled before, on a console that could: the start that comes after is the next boot. */
async function enabledBefore(): Promise<void> {
  const tally = (await discoverPlugins(h.root)).plugins.find((plugin) => plugin.key === "tally");
  if (tally === undefined) {
    throw new Error("the fixture is not there");
  }
  await enableInstall(h.database, {
    workspaceId: h.workspace.id,
    key: "tally",
    packageName: tally.packageName,
    version: tally.version,
    dataVersion: tally.manifest.dataVersion,
    consent: ["storage:sql"],
    boardProjectId: undefined,
    projects: "all",
    settings: {},
    name: "Tally",
    actor: alice.actor,
    now: new Date(),
  });
}

/** What makes the plugins' schemas, by a connection of its own. */
const sqlOn = (
  on: { readonly database: Database; readonly connectionString: string },
  options: { readonly lockWaitMs?: number } = {},
) => new PluginSqlService({ ...on, ca: undefined, logger, ...options });

/** The plugins of a console whose plugins' schemas are made by `sqlService`, in a host of their own, started. */
const pluginsWith = async (
  sqlService: PluginSqlService,
  options: { readonly schemaRetryMs?: number } = {},
): Promise<Plugins> =>
  (
    await startPlugins({
      database: h.database,
      workspace: h.workspace,
      root: h.root,
      env: process.env,
      clock: { now: () => new Date() },
      logger,
      with: { ...options, sql: sqlService, timeouts: TIMEOUTS },
    })
  ).plugins;

beforeAll(async () => {
  admin = await h.signIn("alice");
  alice = await callerOf(admin);
}, 120_000);

describe("a plugin with a schema of its own, where the console may not close the schema public", () => {
  // As an operator may set a console up: the database is another's, and the console's user may
  // make roles and use `public` through PUBLIC, which only the schema's owner may take from it
  // (ADR-0133). It runs first, while the database is as it was made; its role is this run's.
  const run = randomBytes(4).toString("hex");
  const user = `console_test_${run}_user`;
  const password = randomBytes(18).toString("base64url");
  const statement = `GRANT USAGE, CREATE ON SCHEMA "public" TO "${user}"; REVOKE ALL ON SCHEMA "public" FROM PUBLIC;`;
  let userDatabase: Database | undefined;
  let refusing: Plugins | undefined;
  let refusingHarness: Harness | undefined;

  beforeAll(async () => {
    const operator = drizzleOf(h.database);
    await operator.execute(
      sql.raw(`create role "${user}" with login createrole password '${password}'`),
    );
    await operator.execute(sql.raw(`grant create on schema public to "${user}"`));
    const url = new URL(h.testDatabase.connectionString);
    url.username = user;
    url.password = password;
    userDatabase = createDatabase({ connectionString: url.href, maxConnections: 2 });
    await enabledBefore();
    refusing = await pluginsWith(sqlOn({ database: userDatabase, connectionString: url.href }));
    refusingHarness = createHarness(h.testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      plugins: refusing,
    });
  }, 120_000);

  afterAll(async () => {
    await refusing?.stop();
    await refusingHarness?.close();
    await userDatabase?.close();
    const operator = drizzleOf(h.database);
    await operator.execute(sql.raw(`revoke all on schema public from "${user}"`));
    await operator.execute(sql.raw(`drop role if exists "${user}"`));
  });

  it("holds an enabled plugin failed at start, with what the database's owner runs as its problem", async () => {
    const detail = await refusing?.get("tally", alice.person);
    expect(detail?.problems).toEqual([expect.stringContaining(`once: ${statement}`)]);
    const failed = await drizzleOf(h.database).execute<{ problem: string }>(
      sql`select data->>'problem' as problem from events where kind = 'plugin.failed' and data->>'key' = 'tally'`,
    );
    expect(failed.rows).toEqual([{ problem: expect.stringContaining(`once: ${statement}`) }]);
    expect(await schemaExists()).toBe(false);
    await expect(refusing?.invoke("tally", "command", "count", {}, alice)).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
  });

  it("is refused enabling in the same words, and left disabled with nothing made", async () => {
    if (refusingHarness === undefined) {
      throw new Error("the console that may not is not there");
    }
    const refused = await apiOf(refusingHarness).send(
      await refusingHarness.signIn("alice"),
      "POST",
      pluginPath("tally", "enable"),
      { consent: ["storage:sql"], board: null, projects: "all" },
    );
    expect(refused.status).toBe(503);
    const body = restErrorSchema.parse(await refused.json());
    expect(body.error.code).toBe("plugin.unavailable");
    expect(body.error.message).toContain(`The database's owner runs, once: ${statement}`);
    expect(await schemaExists()).toBe(false);
    expect((await findInstall(h.database, h.workspace.id, "tally"))?.state).toBe("disabled");
    const usage = await drizzleOf(h.database).execute<{ everyone: boolean }>(sql`
      select exists (select 1 from aclexplode(n.nspacl) a where a.grantee = 0) as everyone
      from pg_namespace n where n.nspname = 'public'`);
    expect(usage.rows).toEqual([{ everyone: true }]);
  });
});

describe("a plugin with a schema of its own", () => {
  it("says the deployment may give one, and is enabled only with consent to storage:sql", async () => {
    const listed = await readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
    expect(listed.sql).toBe(true);
    expect(listed.items.map((plugin) => [plugin.key, plugin.capabilities])).toEqual([
      ["tally", ["storage:sql"]],
    ]);
    const refused = await send(admin, "POST", pluginPath("tally", "enable"), {
      consent: [],
      board: null,
      projects: "all",
    });
    expect(refused.status).toBe(409);
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.needs_consent");
    expect(await schemaExists()).toBe(false);
    await enable(admin, "tally", { consent: ["storage:sql"] });
    expect(await schemaExists()).toBe(true);
  });

  it("runs the plugin's statements as its role, within its schema and the bounds", async () => {
    expect((await h.plugins.invoke("tally", "command", "tally", {}, alice)).text).toBe("tallied 1");
    expect((await h.plugins.invoke("tally", "command", "count", {}, alice)).text).toBe("1");
    expect((await h.plugins.invoke("tally", "command", "both", {}, alice)).text).toBe("3");
    await expect(h.plugins.invoke("tally", "command", "peek", {}, alice)).rejects.toMatchObject({
      code: "plugin.invalid_args",
      message: expect.stringContaining("permission denied"),
    });
    await expect(h.plugins.invoke("tally", "command", "flood", {}, alice)).rejects.toMatchObject({
      code: "plugin.too_many",
    });
    const events = (await (await get(admin, pluginPath("tally", "events"))).json()) as {
      items: { kind: string; data: { command?: string; outcome?: string } }[];
    };
    const outcomes = events.items
      .filter((event) => event.kind === "plugin.command")
      .map((event) => [event.data.command, event.data.outcome]);
    expect(outcomes).toEqual(
      expect.arrayContaining([
        ["tally", "ok"],
        ["peek", "refused"],
        ["flood", "refused"],
      ]),
    );
  });

  it("reaches its schema no more once its consent to storage:sql is gone, from its next call on", async () => {
    // As an administrator's change leaves it, or a version before that asked for less.
    const consented = (consent: readonly string[]) =>
      drizzleOf(h.database)
        .update(pluginInstalls)
        .set({ consent: [...consent] })
        .where(eq(pluginInstalls.key, "tally"));
    await consented([]);
    await expect(h.plugins.invoke("tally", "command", "count", {}, alice)).rejects.toMatchObject({
      code: "plugin.forbidden",
      message: expect.stringContaining("storage:sql"),
    });
    await consented(["storage:sql"]);
    expect((await h.plugins.invoke("tally", "command", "count", {}, alice)).text).toBe("3");
  });

  it("drops the schema and the role on purge", async () => {
    expect((await send(admin, "POST", pluginPath("tally", "disable"), {})).status).toBe(200);
    expect(await schemaExists()).toBe(true);
    expect(
      (await send(admin, "POST", pluginPath("tally", "purge"), { confirm: "tally" })).status,
    ).toBe(204);
    expect(await schemaExists()).toBe(false);
    const roles = await drizzleOf(h.database).execute<{ n: number }>(
      sql`select count(*)::int as n from pg_roles where rolname = 'plugin_tally'`,
    );
    expect(roles.rows[0]?.n).toBe(0);
  });

  it("stays enabled while another run holds the migrations' lock, and has the problem no more once tried again by itself or enabled again", async () => {
    await enabledBefore();
    const run = new Client({
      connectionString: h.testDatabase.connectionString,
      application_name: "console-migrate",
    });
    await run.connect();
    const started: Plugins[] = [];
    const start = async (options: { readonly schemaRetryMs?: number }): Promise<Plugins> => {
      const made = await pluginsWith(sqlOn(h.testDatabase, { lockWaitMs: 100 }), options);
      started.push(made);
      return made;
    };
    const problems = async (of: Plugins) => (await of.get("tally", alice.person))?.problems;
    const held = [
      expect.stringMatching(/: console-migrate, .*, which the console does by itself$/),
    ];
    try {
      await run.query("select pg_advisory_lock(5434002)");
      // Two processes that start while a run of `migrate` holds the lock: one tries again soon.
      const soon = await start({ schemaRetryMs: 100 });
      const late = await start({});
      expect(await problems(soon)).toEqual(held);
      expect(await problems(late)).toEqual(held);
      // Enabled again meanwhile, as an administrator who reads the problem does, it is refused
      // and stays as it was: turned off, it was tried again by nobody once the lock was let go.
      await expect(
        soon.enable("tally", { consent: ["storage:sql"], board: null, projects: [] }, alice),
      ).rejects.toMatchObject({
        code: "plugin.unavailable",
        message: expect.stringMatching(
          /: console-migrate, .*; the plugin stays enabled as it was, and the console tries its migrations again by itself$/,
        ),
      });
      expect(await problems(soon)).toEqual(held);
      expect(await findInstall(h.database, h.workspace.id, "tally")).toMatchObject({
        state: "enabled",
        projects: "all",
      });
      // The migrate role goes on with no plugin whose migrations it could not apply: the api and
      // the worker try those again and never the upgrades of its records.
      await expect(late.upgrade()).rejects.toThrow(
        /^the migrations of the plugin tally were not applied, nor its records upgraded: .*: console-migrate, .*; run migrate again, which goes on from where this run stopped$/,
      );
      await run.end();
      await expect.poll(() => problems(soon), { timeout: 10_000 }).toEqual([]);
      expect((await soon.invoke("tally", "command", "count", {}, alice)).text).toBe("0");
      // The other has nothing left to apply, and names the problem until it is brought to look.
      expect(await problems(late)).toEqual(held);
      expect(
        await late.enable(
          "tally",
          { consent: ["storage:sql"], board: null, projects: "all" },
          alice,
        ),
      ).toMatchObject({ state: "enabled", problems: [] });
    } finally {
      await run.end();
      for (const made of started) {
        await made.stop();
      }
    }
  });

  it("stops at once while a later try applies a migration that takes long, which is left for the next start", async () => {
    await enabledBefore();
    const slow = await mkdtemp(join(tmpdir(), "console-migrations-"));
    await writeFile(
      join(slow, "0009-slow.sql"),
      "set local statement_timeout = 0;\nselect pg_sleep(60);\n",
    );
    /** The plugin's own migrations are in already: one that takes long is given in their place. */
    class SlowMigrations extends PluginSqlService {
      override applyMigrations(key: string): Promise<number> {
        return super.applyMigrations(key, slow);
      }
    }
    const run = new Client({ connectionString: h.testDatabase.connectionString });
    await run.connect();
    let made: Plugins | undefined;
    try {
      await run.query("select pg_advisory_lock(5434002)");
      made = await pluginsWith(
        new SlowMigrations({
          database: h.database,
          connectionString: h.testDatabase.connectionString,
          ca: undefined,
          logger,
          lockWaitMs: 100,
        }),
        { schemaRetryMs: 100 },
      );
      await run.query("select pg_advisory_unlock(5434002)");
      const sleeping = async () =>
        (
          await drizzleOf(h.database).execute(
            sql`select 1 from pg_stat_activity where datname = current_database() and state = 'active' and usename = 'plugin_tally' and query like '%pg_sleep%'`,
          )
        ).rows.length;
      await expect.poll(sleeping, { timeout: 5_000 }).toBe(1);
      const began = performance.now();
      await made.stop();
      expect(performance.now() - began).toBeLessThan(5_000);
      expect(await sleeping()).toBe(0);
      const failed = await drizzleOf(h.database).execute(
        sql`select 1 from events where kind = 'plugin.failed' and data->>'problem' like '%0009-slow%'`,
      );
      expect(failed.rows).toEqual([]);
    } finally {
      await run.end();
      await made?.stop();
      await rm(slow, { recursive: true, force: true });
    }
  }, 90_000);
});
