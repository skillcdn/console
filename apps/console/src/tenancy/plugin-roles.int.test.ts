import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_SQL_CONNECTIONS } from "@skillcdn/console/plugin";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type Database } from "../db/client.js";
import { createControlDatabase } from "../db/control/client.js";
import { isPluginRoleOf, readLent, readPluginRoles, readRoles } from "../db/control/cluster.js";
import { pluginRoleName } from "../db/control/plugin-roles.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { PluginSqlService, rolePassword, sqlNameOf } from "../plugins/sql.js";
import { workspacesOf } from "../testing/workspaces.js";
import { checkWorkspaces } from "./check.js";
import { openWorkspaceKeys } from "./keys.js";
import { pluginRolesOf } from "./plugin-roles.js";
import { unservedOver } from "./unserved.js";

// The schemas of the plugins of two workspaces (ADR-0372): the one plugin on in both, its roles
// made by the control database's role, each let into its own workspace's database alone, and what
// the check, the unit's own reading and an attempt from outside say of them.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["north", "south"]);

const open: { close(): Promise<void> }[] = [];
const services: PluginSqlService[] = [];
let migrations: string;
/** Every line the services logged. */
const lines: string[] = [];
const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });

interface Held {
  readonly row: WorkspaceRow;
  readonly url: string;
  readonly database: Database;
  readonly service: PluginSqlService;
}
const held = new Map<string, Held>();

const serviceOf = (row: WorkspaceRow, database: Database, url: string, keepsFit = false) => {
  const service = new PluginSqlService({
    database,
    connectionString: url,
    ca: undefined,
    logger,
    roles: pluginRolesOf(deployment.control, row, logger),
    keepsFit,
  });
  services.push(service);
  return service;
};

const of = (slug: string): Held => {
  const found = held.get(slug);
  if (found === undefined) {
    throw new Error(`no workspace is called ${slug} here`);
  }
  return found;
};

/** What a session signed in as a role at a database is told, or that it was let in. */
const signIn = async (database: string, role: string, password: string): Promise<string> => {
  const client = new Client({
    connectionString: deployment.urlOf(database, role, password),
    connectionTimeoutMillis: 10_000,
  });
  client.on("error", () => {});
  try {
    await client.connect();
    return "let in";
  } catch (error) {
    return String((error as { code?: unknown }).code);
  } finally {
    await client.end().catch(() => undefined);
  }
};

beforeAll(async () => {
  migrations = await mkdtemp(join(tmpdir(), "console-ws-sql-"));
  await writeFile(
    join(migrations, "0001-kept.sql"),
    "create table kept (id bigint generated always as identity primary key, word text not null);",
  );
  for (const row of deployment.workspaces) {
    const keys = openWorkspaceKeys(deployment.config, row);
    if (keys === undefined) {
      throw new Error("the workspace's keys do not open");
    }
    const database = createDatabase({ connectionString: keys.databaseUrl, maxConnections: 4 });
    open.push(database);
    held.set(row.slug, {
      row,
      url: keys.databaseUrl,
      database,
      service: serviceOf(row, database, keys.databaseUrl),
    });
    deployment.dropLater("role", pluginRoleName(row.databaseName, "leave-days"));
    deployment.dropLater("role", pluginRoleName(row.databaseName, "tally"));
    deployment.dropLater("role", pluginRoleName(row.databaseName, "moved"));
  }
}, 60_000);

afterAll(async () => {
  for (const service of services) {
    await service.stop();
  }
  for (const one of open) {
    await one.close();
  }
  await rm(migrations, { recursive: true, force: true });
});

describe("one plugin with a schema in two workspaces", () => {
  it("has a role of each workspace's, made by the control database's role, and keeps each one's rows apart", async () => {
    for (const slug of ["north", "south"]) {
      const { service } = of(slug);
      expect(await service.available()).toBe(true);
      await service.provision("leave-days");
      expect(await service.applyMigrations("leave-days", migrations)).toBe(1);
      await service.query("leave-days", "insert into kept (word) values ($1)", [slug]);
    }
    for (const slug of ["north", "south"]) {
      const { row, service } = of(slug);
      const answered = await service.query(
        "leave-days",
        "select word, current_user::text as role, current_database()::text as database from kept",
        [],
      );
      const role = `${row.databaseName}_p_leave_days`;
      expect(answered.rows).toEqual([{ word: slug, role, database: row.databaseName }]);
      // Of the server, and not of this database: made by the control database's role alone.
      const roles = await readPluginRoles(deployment.control, row.databaseName);
      expect(roles).toEqual([
        {
          name: role,
          superuser: false,
          createdb: false,
          createrole: false,
          replication: false,
          bypassrls: false,
          canLogin: true,
          connectionLimit: PLUGIN_SQL_CONNECTIONS,
          memberOf: [],
          reaches: [],
          // The workspace's own role holds what it holds, and may not become it.
          setBy: [row.databaseName],
          administeredBy: [],
          // By PostgreSQL to whoever makes a role, and by that one to the workspace's: no other.
          given: [
            { role, member: deployment.controlRole, by: expect.any(String) },
            { role, member: row.databaseName, by: deployment.controlRole },
          ],
        },
      ]);
      const own = (await readRoles(deployment.control, [row.databaseName])).get(row.databaseName);
      expect(own?.memberOf).toEqual([role]);
      expect(own?.reaches).toEqual([]);
      expect(own?.createrole).toBe(false);
    }
  });

  it("is held apart, as the operator's check and the unit's own reading say", async () => {
    const checked = await checkWorkspaces(deployment.config, deployment.control, logger);
    expect(checked.amiss).toEqual([]);
    for (const slug of ["north", "south"]) {
      const { row, database } = of(slug);
      expect(await unservedOver(deployment.config, row, database)).toBeUndefined();
    }
  });

  it("is refused at the other workspace's database and at the control database", async () => {
    const { row, url } = of("north");
    const role = pluginRoleName(row.databaseName, "leave-days");
    const password = rolePassword(url, role) ?? "";
    expect(await signIn(row.databaseName, role, password)).toBe("let in");
    expect(await signIn(of("south").row.databaseName, role, password)).toBe("42501");
    expect(await signIn(deployment.controlDatabase, role, password)).toBe("42501");
  });

  it("reaches no schema of the console's in its own workspace's database, the schema public among them", async () => {
    const { service } = of("north");
    for (const table of ["public.people", "drizzle.__drizzle_migrations", "transcript.turns"]) {
      await expect(
        service.query("leave-days", `select 1 from ${table}`, []),
        table,
      ).rejects.toMatchObject({ message: expect.stringContaining("permission denied for schema") });
    }
    await expect(
      service.query("leave-days", "create table public.planted (id int)", []),
    ).rejects.toMatchObject({ message: expect.stringContaining("permission denied for schema") });
    // What a plugin may do on a console of its own it may do here: a table of its session's.
    await service.query("leave-days", "create temporary table for_a_while (id int)", []);
  });

  it("asks nothing of the control database where the role is what it must be, and signs in", async () => {
    const { row, database, url } = of("north");
    // A control database that is away: whatever is asked of it is refused.
    const away = createControlDatabase({ connectionString: deployment.config.control.url });
    await away.close();
    const kept = new PluginSqlService({
      database,
      connectionString: url,
      ca: undefined,
      logger,
      roles: pluginRolesOf(away, row, logger),
      keepsFit: true,
    });
    services.push(kept);
    await kept.provision("leave-days");
    const { rows } = await kept.query("leave-days", "select word from kept", []);
    expect(rows).toEqual([{ word: "north" }]);
    // One that is not there yet is asked for, and refused in words that name no server.
    await expect(kept.provision("tally")).rejects.toMatchObject({
      code: "plugin.unavailable",
      message:
        "the deployment's database, which makes a plugin's role, did not answer; it is tried again as the plugin is next brought up",
    });
  });

  it("is brought to what it must be where it is not, by a service that leaves a fit one alone", async () => {
    const { row, database, url } = of("north");
    const role = pluginRoleName(row.databaseName, "leave-days");
    const service = serviceOf(row, database, url, true);
    // Another password, as a role whose workspace was given another would have.
    await deployment.admin.query(
      `alter role ${deployment.admin.escapeIdentifier(role)} password 'an old one of its'`,
    );
    await service.provision("leave-days");
    expect((await service.query("leave-days", "select word from kept", [])).rows).toEqual([
      { word: "north" },
    ]);
    await deployment.admin.query(`alter role ${deployment.admin.escapeIdentifier(role)} nologin`);
    const again = serviceOf(row, database, url, true);
    await again.provision("leave-days");
    expect((await again.query("leave-days", "select word from kept", [])).rows).toEqual([
      { word: "north" },
    ]);
  });

  it("has its sessions ended by its workspace's own role once the process's grace is over", async () => {
    const { row, database, url } = of("north");
    const over = new AbortController();
    const service = new PluginSqlService({
      database,
      connectionString: url,
      ca: undefined,
      logger,
      roles: pluginRolesOf(deployment.control, row, logger),
      keepsFit: true,
      over: over.signal,
    });
    services.push(service);
    await service.provision("leave-days");
    const asleep = async () => {
      const { rowCount } = await deployment.admin.query(
        "select 1 from pg_stat_activity where usename = $1 and query like '%pg_sleep%'",
        [pluginRoleName(row.databaseName, "leave-days")],
      );
      return rowCount;
    };
    const tx = await service.begin("leave-days");
    await service.query("leave-days", "set local statement_timeout = 0", [], tx);
    const asked = service.query("leave-days", "select pg_sleep(120)", [], tx).then(
      () => "answered",
      () => "cut off",
    );
    await expect.poll(asleep).toBe(1);
    over.abort();
    await expect.poll(asleep, { timeout: 10_000 }).toBe(0);
    expect(await asked).toBe("cut off");
  });

  it("is purged in one workspace and stays in the other, with nothing left of it at the server", async () => {
    const north = of("north");
    await north.service.query("leave-days", "select pg_catalog.lo_create(0)", []);
    await north.service.purge("leave-days");
    expect(await readPluginRoles(deployment.control, north.row.databaseName)).toEqual([]);
    const session = new Client({ connectionString: north.url });
    await session.connect();
    try {
      const { rows } = await session.query(
        "select 1 from pg_namespace where nspname = $1 union all select 1 from pg_largeobject_metadata",
        [sqlNameOf("leave-days")],
      );
      expect(rows).toEqual([]);
    } finally {
      await session.end();
    }
    expect(
      (await of("south").service.query("leave-days", "select word from kept", [])).rows,
    ).toEqual([{ word: "south" }]);
    // Purged twice is purged.
    await north.service.purge("leave-days");
  });
});

describe("a plugin's role that is not what the control database's role left", () => {
  const TALLY = "tally";

  it("is named by the check with what mends it, and neither workspace is served until it is mended", async () => {
    const north = of("north");
    const south = of("south");
    await north.service.provision(TALLY);
    const role = pluginRoleName(north.row.databaseName, TALLY);
    const foreign = pluginRoleName(south.row.databaseName, "leave-days");
    const { admin, config, control } = deployment;
    const id = (name: string): string => admin.escapeIdentifier(name);
    expect(await unservedOver(config, north.row, north.database)).toBeUndefined();

    // Let into another workspace's database, given a power and no limit of its connections; and
    // its workspace's role made to hold what another workspace's plugin's holds.
    await admin.query(`grant connect on database ${id(south.row.databaseName)} to ${id(role)}`);
    await admin.query(`alter role ${id(role)} createdb connection limit -1`);
    await admin.query(`grant ${id(foreign)} to ${id(north.row.databaseName)}`);
    const { amiss } = await checkWorkspaces(config, control, logger);
    const said = amiss.map((line) => line.split("; mend it with: "));
    const ofNorth = `north (${north.row.databaseName})`;
    const ofSouth = `south (${south.row.databaseName})`;
    const both = [role, foreign].sort().map((one) => JSON.stringify(one));
    expect(said.map(([line]) => line).sort()).toEqual(
      [
        `${ofNorth}: its role is a member of "${foreign}", and so reaches what no workspace's may: ${both.join(", ")}`,
        `${ofNorth}: its plugin's role "${role}" may make databases`,
        `${ofNorth}: its plugin's role "${role}" is held to no limit of connections`,
        `${ofSouth}: other roles may act as its plugin's role "${foreign}": "${north.row.databaseName}"`,
        `${ofSouth}: the role "${role}" may connect to its database`,
        `${ofSouth}: the role of ${ofNorth} may connect to its database, through a role it is a member of`,
      ].sort(),
    );
    for (const { row, database } of [north, south]) {
      expect(await unservedOver(config, row, database), row.slug).toMatchObject({
        reason: "separation",
      });
    }

    for (const [, mend] of said) {
      if (mend !== undefined) {
        await admin.query(mend);
      }
    }
    expect((await checkWorkspaces(config, control, logger)).amiss).toEqual([]);
    for (const { row, database } of [north, south]) {
      expect(await unservedOver(config, row, database), row.slug).toBeUndefined();
    }
  });
});

describe("what a plugin's role is lent for", () => {
  it("is named where it did not end, and taken back by what the line says, with the rest left as it is", async () => {
    const { row, service } = of("south");
    const { config, control, controlRole } = deployment;
    const own = `"${row.databaseName}"`;
    const role = `"${pluginRoleName(row.databaseName, "leave-days")}"`;
    await service.provision("leave-days");
    const session = new Client({ connectionString: config.control.url });
    await session.connect();
    /** What the check says is amiss, mended as the control database's role. */
    const mended = async (): Promise<readonly string[]> => {
      const { amiss } = await checkWorkspaces(config, control, logger);
      for (const line of amiss) {
        await session.query(line.split("; mend it with: ")[1] ?? "");
      }
      return amiss;
    };
    try {
      // As a process leaves it that ended while it gave the role what came with the database.
      await pluginRolesOf(control, row, logger)?.lend("leave-days");
      expect(await mended()).toEqual([
        `south (${row.databaseName}): the role ${own} may become its plugin's role ${role}: it holds what that role holds, and is lent the rest only for as long as it takes to give that role what came with the database; mend it with: revoke set option for ${role} from ${own} granted by "${controlRole}"`,
      ]);
      await session.query(`grant ${role} to current_user with inherit true, set false`);
      expect(await mended()).toEqual([
        `south (${row.databaseName}): the control database's role holds what its plugin's role ${role} holds, or may become it: it administers that role, and is lent the rest only for as long as a mend runs; mend it with: revoke ${role} from "${controlRole}" granted by "${controlRole}"`,
      ]);
      expect(await mended()).toEqual([]);
      const { rows } = await session.query(
        "select inherit_option as holds, set_option as becomes from pg_auth_members where roleid = $1::regrole and member = $2::regrole",
        [role, own],
      );
      expect(rows).toEqual([{ holds: true, becomes: false }]);
    } finally {
      await session.end();
    }
  });

  it("is nothing its maker is given, where the server is set to give a role to whoever makes it", async () => {
    const { admin, config, control, controlRole } = deployment;
    const { row, url, database } = of("north");
    deployment.dropLater("role", pluginRoleName(row.databaseName, "given"));
    await admin.query(`alter role "${controlRole}" set createrole_self_grant = 'set, inherit'`);
    const maker = createControlDatabase({ connectionString: config.control.url });
    try {
      const service = new PluginSqlService({
        database,
        connectionString: url,
        ca: undefined,
        logger,
        roles: pluginRolesOf(maker, row, logger),
      });
      services.push(service);
      await service.provision("given");
      expect(await readLent(control, [row.databaseName])).toEqual([]);
      await service.purge("given");
    } finally {
      await maker.close();
      await admin.query(`alter role "${controlRole}" reset createrole_self_grant`);
    }
  });
});

describe("a plugin's schema that came with its workspace's database", () => {
  it("is taken up by a role of the plugin's, which the workspace's own role may become no longer than that takes", async () => {
    const { row, url, database, service } = of("south");
    // As a console that was taken in leaves it: all of it the workspace's own role's.
    const session = new Client({ connectionString: url });
    await session.connect();
    try {
      await session.query("create schema plugin_moved");
      await session.query(
        "create table plugin_moved.kept (id bigint generated always as identity primary key, word text not null)",
      );
      await session.query("insert into plugin_moved.kept (word) values ('before')");
    } finally {
      await session.end();
    }
    await service.provision("moved");
    await service.query("moved", "insert into kept (word) values ($1)", ["after"]);
    expect((await service.query("moved", "select word from kept order by id", [])).rows).toEqual([
      { word: "before" },
      { word: "after" },
    ]);
    const { rows } = await deployment.admin.query(
      "select m.inherit_option as holds, m.set_option as becomes from pg_auth_members m where m.roleid = $1::regrole and m.member = $2::regrole",
      [pluginRoleName(row.databaseName, "moved"), row.databaseName],
    );
    expect(rows).toEqual([{ holds: true, becomes: false }]);
    expect((await checkWorkspaces(deployment.config, deployment.control, logger)).amiss).toEqual(
      [],
    );
    expect(await unservedOver(deployment.config, row, database)).toBeUndefined();
  });
});

describe("the names of a workspace's plugins' roles", () => {
  it("are the workspace's own, whatever a plugin is called, and fit what the server keeps of a name", () => {
    const database = "cw_0123456789abcdef";
    expect(pluginRoleName(database, "leave-days")).toBe(`${database}_p_leave_days`);
    // The longest key a plugin may have.
    expect(pluginRoleName(database, "k".repeat(32)).length).toBeLessThanOrEqual(63);
    expect(isPluginRoleOf(database, `${database}_p_leave_days`)).toBe(true);
    for (const other of [
      database,
      `${database}_p_`,
      `${database}_p_Leave`,
      `${database}_p_a"b`,
      `${database}_q_leave`,
      "cw_fedcba9876543210_p_leave_days",
      `x${database}_p_leave_days`,
      `${database}_p_leave_days\n`,
    ]) {
      expect(isPluginRoleOf(database, other), JSON.stringify(other)).toBe(false);
    }
    for (const [name, key] of [
      ["cw_0123456789abcde", "leave"],
      ["postgres", "leave"],
      [database, 'x"; drop role y; --'],
      [database, ""],
      [database, "k".repeat(41)],
    ] as const) {
      expect(() => pluginRoleName(name, key), `${name} ${key}`).toThrow(TypeError);
    }
  });

  it("are nobody's to make for a workspace whose database is kept at another server", () => {
    const { row } = of("north");
    expect(pluginRolesOf(deployment.control, row, logger)).toBeDefined();
    const elsewhere = { databaseName: row.databaseName, databaseUrlSealed: "v1.sealed" };
    expect(pluginRolesOf(deployment.control, elsewhere, logger)).toBeUndefined();
  });
});
