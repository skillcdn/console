import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import { ConfigError } from "../config/config.js";
import { createDatabase } from "../db/client.js";
import { listOperatorActs } from "../db/control/audit.js";
import { createControlDatabase } from "../db/control/client.js";
import {
  ClusterRefusal,
  makeWorkspaceDatabase,
  makeWorkspaceRole,
  readControlServer,
  readLent,
  readRoles,
  WORKSPACE_DATABASE_NAME,
} from "../db/control/cluster.js";
import { readDoors } from "../db/control/doors.js";
import { holdMakingLock } from "../db/control/making.js";
import {
  findWorkspaceRow,
  listWorkspaceRows,
  setWorkspaceState,
} from "../db/control/workspaces.js";
import { getSchemaStatus, latestMigration } from "../db/migrate.js";
import { listAdministrators } from "../db/queries/admins.js";
import { savePerson } from "../db/queries/people.js";
import { ensureWorkspace, readWorkspaceSettings } from "../db/queries/workspaces.js";
import { scramVerifier } from "../plugins/sql.js";
import { deploymentOf } from "../testing/workspaces.js";
import { runWorkspaceAdmin } from "./admin.js";
import { openWorkspaceKeys, ownerDatabaseUrl, workspaceDatabaseUrl } from "./keys.js";
import { amissLine, doorAmiss, provisionWorkspace, workspaceAmiss } from "./provision.js";
import { removeWorkspace } from "./removal.js";
import { runControlMigrate } from "./roles.js";
import { rollOutWorkspaces } from "./rollout.js";

// The making of a workspace against a real server (ADR-0364), by a control database's role that
// is no superuser, as a managed database's is none: what is made, that every right holds where
// the catalogue is read by another, and that one workspace's role is refused wherever it is not
// its own.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
/** One whose role may make no database, and one whose role does not own its control database. */
const weak = deploymentOf(process.env.TEST_DATABASE_URL, { createdb: false });
const guest = deploymentOf(process.env.TEST_DATABASE_URL, { owner: false });
/** One whose role is a superuser of the server. */
const almighty = deploymentOf(process.env.TEST_DATABASE_URL, { superuser: true });
const now = new Date("2026-12-28T09:00:00Z");
/** A making runs every migration of the board, at a server every other test file works at. */
const MAKING_MS = 120_000;

/** What a connection as `url` is refused with, or nothing where it is let in. */
async function refusalAt(url: string): Promise<string | undefined> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 30_000 });
  try {
    await client.connect();
    return undefined;
  } catch (error) {
    return typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : String(error);
  } finally {
    await client.end().catch(() => {});
  }
}

/** What a statement run as `url` is refused with, or nothing where it runs. */
async function refusalOf(url: string, statement: string): Promise<string | undefined> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(statement);
    return undefined;
  } catch (error) {
    return typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "no code";
  } finally {
    await client.end();
  }
}

/**
 * Where the control database's role opens a workspace's database once, as it is made, and where
 * the workspace's own role does, with the password it was made with.
 */
const ownerAt = (name: string, password: string): { url: string; ownUrl: string } => ({
  url: ownerDatabaseUrl(deployment.config.control.url, name),
  ownUrl: workspaceDatabaseUrl(deployment.config.control.url, name, password),
});

/** What a line of the check says to run: by whom, where it says, and connected to which database. */
function mendsIn(line: string): {
  readonly by: string | undefined;
  readonly inside: string | undefined;
  readonly statements: readonly string[];
}[] {
  let by: string | undefined;
  return line
    .split(/; (?=(?:mend it|then)(?:,| with: ))/)
    .slice(1)
    .map((part) => {
      const at = part.indexOf(" with: ");
      const how = part.slice(0, at);
      by = /, as ([^,]+)/.exec(how)?.[1] ?? by;
      return {
        by,
        inside: /connected to "([^"]+)"/.exec(how)?.[1],
        statements: part.slice(at + " with: ".length).split("; "),
      };
    });
}

/** Runs what a line says, a statement at a time, as whom it says and where; as the server's superuser where it says neither. */
async function mendBy(line: string): Promise<void> {
  const { admin, adminUrlOf, config, controlDatabase } = deployment;
  for (const { by, inside, statements } of mendsIn(line)) {
    const asControl = by === "the control database's role";
    const client =
      !asControl && inside === undefined
        ? undefined
        : new Client({
            connectionString: asControl
              ? ownerDatabaseUrl(config.control.url, inside ?? controlDatabase)
              : adminUrlOf(inside ?? controlDatabase),
          });
    await client?.connect();
    try {
      for (const statement of statements) {
        await (client ?? admin).query(statement);
      }
    } finally {
      await client?.end();
    }
  }
}

/** The role that a superuser's grant is kept as given by: the first one of the server. */
async function firstRole(admin: Client): Promise<string> {
  const { rows } = await admin.query<{ name: string }>(
    "select rolname as name from pg_roles where oid = 10",
  );
  return rows[0]?.name ?? "";
}

/** The address of a database of the server, signed in as a workspace's role with what the registry keeps. */
function addressOf(slugKeysUrl: string, database: string): string {
  const url = new URL(slugKeysUrl);
  url.pathname = `/${database}`;
  return url.href;
}

describe("a workspace made by a role that is no superuser", () => {
  it("is a role and a database of one name drawn at random, closed to every other role, with its schema and its administrator", {
    timeout: MAKING_MS,
  }, async () => {
    const made = await provisionWorkspace(
      { config: deployment.config, control: deployment.control, now },
      {
        slug: "acme",
        name: "Acme Robotics",
        host: "acme.console.example.com",
        administrator: "ada",
      },
    );
    expect(made).toMatchObject({ outcome: "made", resumed: false, administrator: "listed" });
    if (made.outcome !== "made") {
      return;
    }
    const row = made.workspace;
    expect(row).toMatchObject({
      slug: "acme",
      name: "Acme Robotics",
      host: "acme.console.example.com",
      state: "active",
      schemaVersion: latestMigration()?.tag,
      blobPrefix: `w/${row.id}/`,
      databaseUrlSealed: null,
    });
    // Said made on its row and in the record by one transaction: neither is without the other.
    const registry = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await registry.connect();
    try {
      const { rows } = await registry.query(
        "select a.outcome, a.xmin = w.xmin as together from operator_audit a join workspaces w on w.id = a.workspace_id where w.id = $1",
        [row.id],
      );
      expect(rows).toEqual([{ outcome: "done", together: true }]);
    } finally {
      await registry.end();
    }
    // Nothing that was asked is in a name at the server.
    expect(row.databaseName).toMatch(WORKSPACE_DATABASE_NAME);
    expect(row.databaseName).not.toContain("acme");

    // The catalogue, read by the server's superuser and not by the code that made it.
    const { admin, controlRole, controlDatabase } = deployment;
    const { rows: databases } = await admin.query(
      "select pg_get_userbyid(d.datdba) as owner, d.datallowconn as open, exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0) as public from pg_database d where d.datname = $1",
      [row.databaseName],
    );
    expect(databases).toEqual([{ owner: controlRole, open: true, public: false }]);
    // Its own role holds what it works with there, and nothing it could give away.
    const { rows: held } = await admin.query(
      "select pg_get_userbyid(a.grantee) as role, array_agg(a.privilege_type order by a.privilege_type) as rights, bool_or(a.is_grantable) as gives from pg_database d cross join lateral aclexplode(d.datacl) a where d.datname = $1 group by a.grantee, d.datdba order by a.grantee = d.datdba",
      [row.databaseName],
    );
    expect(held).toEqual([
      { role: row.databaseName, rights: ["CONNECT", "CREATE", "TEMPORARY"], gives: false },
      { role: controlRole, rights: ["CONNECT", "CREATE", "TEMPORARY"], gives: false },
    ]);
    const { rows: roles } = await admin.query(
      "select rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin, rolconnlimit from pg_roles where rolname = $1",
      [row.databaseName],
    );
    expect(roles).toEqual([
      {
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
        rolcanlogin: true,
        rolconnlimit: deployment.config.control.connectionLimit,
      },
    ]);
    // The role is a member of nothing, and whoever made it may not act as it nor inherits it.
    const { rows: memberships } = await admin.query(
      "select pg_get_userbyid(m.member) as member, m.set_option, m.inherit_option from pg_auth_members m where m.roleid = (select oid from pg_roles where rolname = $1) or m.member = (select oid from pg_roles where rolname = $1)",
      [row.databaseName],
    );
    expect(memberships).toEqual([
      { member: controlRole, set_option: false, inherit_option: false },
    ]);
    // The control database is closed to every role but its own.
    const { rows: control } = await admin.query(
      "select exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0 and a.privilege_type = 'CONNECT') as public from pg_database d where d.datname = $1",
      [controlDatabase],
    );
    expect(control).toEqual([{ public: false }]);

    // What the registry keeps opens under the deployment's secret, and under no other.
    expect(row.databasePasswordSealed).toMatch(/^v1\./);
    expect(row.secretSealed).toMatch(/^v1\./);
    const keys = openWorkspaceKeys(deployment.config, row);
    expect(keys?.secret.length).toBeGreaterThanOrEqual(32);
    expect(
      openWorkspaceKeys(
        deployment.configWith({ AUTH_SECRET: randomBytes(36).toString("base64url") }),
        row,
      ),
    ).toBeUndefined();

    // Its role signs in with it, to a board with this build's schema, its name and its administrator.
    const board = createDatabase({ connectionString: keys?.databaseUrl ?? "", maxConnections: 1 });
    try {
      expect(await getSchemaStatus(board)).toMatchObject({ current: true });
      const workspace = await ensureWorkspace(board, { name: "unused", now, rename: false });
      expect((await readWorkspaceSettings(board, workspace.id)).name).toBe("Acme Robotics");
      expect(await listAdministrators(board, workspace.id)).toEqual({
        people: [],
        waiting: [{ host: "gh", login: "ada" }],
      });
    } finally {
      await board.close();
    }

    // The operator's record says what was done, and holds no login and no secret.
    const [act] = await listOperatorActs(deployment.control);
    expect(act).toMatchObject({
      act: "workspace new",
      workspaceId: row.id,
      outcome: "done",
      operatorId: null,
      detail: {
        slug: "acme",
        host: "acme.console.example.com",
        resumed: false,
        administrator: "listed",
      },
    });
    // As a word: a random id may hold the three letters.
    expect(JSON.stringify(act)).not.toMatch(/\bada\b/);
  });

  it("refuses what is asked again under the same short name, or at another's host, and makes nothing", async () => {
    const before = await listWorkspaceRows(deployment.control);
    const again = await provisionWorkspace(
      { config: deployment.config, control: deployment.control, now },
      { slug: "acme", name: "Acme", host: "other.console.example.com", administrator: "ada" },
    );
    expect(again).toMatchObject({ outcome: "refused", step: "row" });
    const elsewhere = await provisionWorkspace(
      { config: deployment.config, control: deployment.control, now },
      { slug: "initech", name: "Initech", host: "acme.console.example.com", administrator: "ada" },
    );
    expect(elsewhere).toMatchObject({
      outcome: "refused",
      step: "row",
      said: "acme.console.example.com is another workspace's host",
    });
    // The deployment's own host is its front door's, whatever port its address names: no
    // workspace is made there.
    expect(
      await runWorkspaceAdmin(
        deployment.configWith({ PUBLIC_URL: "https://Console.Example.com:8443" }),
        ["workspace", "new", "front", "ada", "--host", "console.example.com"],
        { control: deployment.control },
      ),
    ).toEqual({
      refused: true,
      said: "console.example.com is the deployment's own host (PUBLIC_URL), where its front door answers: a workspace answers at a host of its own",
    });
    expect(await findWorkspaceRow(deployment.control, { slug: "front" })).toBeUndefined();
    expect((await listOperatorActs(deployment.control))[0]).toMatchObject({
      act: "workspace new",
      outcome: "refused",
      detail: { slug: "front", host: "console.example.com", step: "row" },
    });
    expect(await listWorkspaceRows(deployment.control)).toEqual(before);
    const { rows } = await deployment.admin.query(
      "select count(*)::int as roles from pg_roles where rolname ~ '^cw_' and rolname = any($1)",
      [before.map((row) => row.databaseName)],
    );
    expect(rows).toEqual([{ roles: before.length }]);
  });
});

describe("the role of one workspace", () => {
  it("is refused at another's database and at the control database, and makes no role of its own", {
    timeout: MAKING_MS,
  }, async () => {
    const acme = await findWorkspaceRow(deployment.control, { slug: "acme" });
    const globex = await deployment.make("globex");
    const keys = acme === undefined ? undefined : openWorkspaceKeys(deployment.config, acme);
    if (acme === undefined || keys === undefined) {
      throw new Error("the first workspace is not there");
    }
    const own = keys.databaseUrl;
    expect(await refusalAt(own)).toBeUndefined();
    expect(await refusalAt(addressOf(own, globex.databaseName))).toBe("42501");
    expect(await refusalAt(addressOf(own, deployment.controlDatabase))).toBe("42501");

    // It makes no role: one it made would sign in under no limit of its own, and be one grant
    // away from another workspace's database. Nor may it give itself more than it has.
    const made = `console_test_${deployment.run}_made`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("role", made);
    for (const statement of [
      `create role "${made}" with login password '${password}'`,
      `create role "${made}"`,
      `set role "${globex.databaseName}"`,
      `grant "${globex.databaseName}" to "${acme.databaseName}"`,
      `grant "${deployment.controlRole}" to "${acme.databaseName}"`,
      `alter role "${globex.databaseName}" with password '${password}'`,
      `alter role "${acme.databaseName}" with createdb`,
      `alter role "${acme.databaseName}" with createrole`,
      `alter role "${acme.databaseName}" with connection limit 1000`,
      `create role "console_test_${deployment.run}_super" with superuser`,
      `create role "console_test_${deployment.run}_maker" with createdb`,
      `create database "console_test_${deployment.run}_stray"`,
      `drop database "${globex.databaseName}"`,
      `alter database "${globex.databaseName}" owner to "${acme.databaseName}"`,
    ]) {
      expect(await refusalOf(own, statement), statement).toBe("42501");
    }
    // A grant it may not make only warns: what it holds after it is what counts.
    await refusalOf(
      own,
      `grant connect on database "${globex.databaseName}" to "${acme.databaseName}"`,
    );
    await refusalOf(
      own,
      `grant connect on database "${deployment.controlDatabase}" to "${acme.databaseName}"`,
    );
    expect(await refusalAt(addressOf(own, deployment.controlDatabase))).toBe("42501");
    expect(await refusalAt(addressOf(own, globex.databaseName))).toBe("42501");
  });

  it("lets nobody into its own database, and gives nothing away that is not its own", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, controlRole, controlDatabase } = deployment;
    const acme = await findWorkspaceRow(deployment.control, { slug: "acme" });
    const globex = await findWorkspaceRow(deployment.control, { slug: "globex" });
    const keys = acme === undefined ? undefined : openWorkspaceKeys(deployment.config, acme);
    const others = globex === undefined ? undefined : openWorkspaceKeys(deployment.config, globex);
    if (acme === undefined || globex === undefined || keys === undefined || others === undefined) {
      throw new Error("the workspaces are not there");
    }
    // What the server keeps of who owns, who is let in and who may become whom.
    const names = [acme.databaseName, globex.databaseName, controlDatabase];
    const roles = [acme.databaseName, globex.databaseName, controlRole];
    const standing = async (): Promise<unknown> => [
      (
        await admin.query(
          "select datname, pg_get_userbyid(datdba) as owner, datacl::text as acl, datallowconn, datistemplate, datconnlimit from pg_database where datname = any($1) order by 1",
          [names],
        )
      ).rows,
      (
        await admin.query(
          "select rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin, rolconnlimit from pg_roles where rolname = any($1) order by 1",
          [roles],
        )
      ).rows,
      (
        await admin.query(
          "select pg_get_userbyid(roleid) as role, pg_get_userbyid(member) as member, admin_option, inherit_option, set_option from pg_auth_members where pg_get_userbyid(roleid) = any($1) or pg_get_userbyid(member) = any($1) order by 1, 2",
          [roles],
        )
      ).rows,
    ];
    const before = await standing();

    const own = new Client({ connectionString: keys.databaseUrl });
    await own.connect();
    const mine = `"${acme.databaseName}"`;
    const other = `"${globex.databaseName}"`;
    const control = `"${controlRole}"`;
    try {
      await own.query("create table public.console_test_own (id int)");
      for (const [statement, answer] of [
        // Said by a warning alone, which is why what stands is read after.
        [`grant connect on database ${mine} to ${other}`, undefined],
        [`grant all on database ${mine} to ${other} with grant option`, undefined],
        [`grant connect on database ${mine} to public`, undefined],
        [`grant usage on schema public to ${other}`, undefined],
        [`grant connect on database ${mine} to ${other} granted by ${control}`, "0A000"],
        [`alter database ${mine} owner to ${other}`, "42501"],
        [`alter database ${mine} rename to "console_test_${deployment.run}_renamed"`, "42501"],
        [`alter database ${mine} is_template true`, "42501"],
        [`alter database ${mine} allow_connections false`, "42501"],
        [`alter database ${mine} connection limit 0`, "42501"],
        [`alter database ${mine} set search_path = public`, "42501"],
        [`drop database ${mine}`, "42501"],
        [`create database "console_test_${deployment.run}_copy" template ${mine}`, "42501"],
        [`create database "console_test_${deployment.run}_copy" template ${other}`, "42501"],
        [`reassign owned by ${mine} to ${other}`, "42501"],
        [`reassign owned by ${control} to ${mine}`, "42501"],
        [`drop owned by ${control}`, "42501"],
        [`drop owned by ${other}`, "42501"],
        [`alter schema public owner to ${mine}`, "42501"],
        [`drop schema public cascade`, "42501"],
        [`alter table public.console_test_own owner to ${other}`, "42501"],
        [`grant ${mine} to ${other}`, "42501"],
        [`grant pg_database_owner to ${mine}`, "0A000"],
        [`set role ${control}`, "42501"],
        [`set role pg_database_owner`, "42501"],
        [`alter role ${control} in database ${mine} set search_path = public`, "42501"],
        [
          `alter default privileges for role ${control} grant select on tables to ${other}`,
          "42501",
        ],
        // Its own tables are its own to give, to a role that is let in at no door to them.
        [`grant select on table public.console_test_own to ${other}`, undefined],
        [`alter default privileges grant select on tables to ${other}`, undefined],
      ] as const) {
        const refusal = await own.query(statement).then(
          () => undefined,
          (error: unknown) => (error as { code?: string }).code ?? "no code",
        );
        expect(refusal, statement).toBe(answer);
      }
      expect(await standing()).toEqual(before);
      expect(await refusalAt(addressOf(others.databaseUrl, acme.databaseName))).toBe("42501");
    } finally {
      await own.query(
        `alter default privileges revoke select on tables from ${other}; drop table public.console_test_own`,
      );
      await own.end();
    }
  });
});

describe("a workspace's database", () => {
  it("is made from no database a workspace's role can open: a session of another's role at template1 does not stop the making", async () => {
    const acme = await findWorkspaceRow(deployment.control, { slug: "acme" });
    const keys = acme === undefined ? undefined : openWorkspaceKeys(deployment.config, acme);
    if (keys === undefined) {
      throw new Error("the first workspace is not there");
    }
    const name = `cw_${randomBytes(8).toString("hex")}`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("database", name);
    deployment.dropLater("role", name);
    await makeWorkspaceRole(deployment.control, {
      name,
      verifier: scramVerifier(password),
      connections: 4,
    });
    // Every role of the server may open template1, and a database copied from it waits for
    // whoever is there to leave, then gives up. The session is held for less long than the
    // server waits (5 s): another test file's `create database` waits for it, and does not fail.
    const held = new Client({ connectionString: addressOf(keys.databaseUrl, "template1") });
    await held.connect();
    let left = false;
    const leave = setTimeout(() => {
      left = true;
      void held.end().catch(() => {});
    }, 4000);
    try {
      await makeWorkspaceDatabase(deployment.control, name, ownerAt(name, password));
      // Made while the session was still there, and not once it had left.
      expect(left).toBe(false);
    } finally {
      clearTimeout(leave);
      if (!left) {
        await held.end();
      }
    }
    const { rows } = await deployment.admin.query(
      "select pg_get_userbyid(d.datdba) as owner, d.datallowconn as open from pg_database d where d.datname = $1",
      [name],
    );
    expect(rows).toEqual([{ owner: deployment.controlRole, open: true }]);

    // Asked again, as a making that goes on does, it is brought to what it must be: a right its
    // role could give away is taken from it, with whatever it gave. And no session of the
    // control database's role is opened where a workspace's role has been let in and has its
    // schema: the database takes none of that role's now, and the asking does not mind.
    const { admin } = deployment;
    const other = acme?.databaseName ?? "";
    await admin.query(`grant connect on database "${name}" to "${name}" with grant option`);
    await admin.query(
      `begin; set local role "${name}"; grant connect on database "${name}" to "${other}"; commit`,
    );
    const letIn = async (): Promise<unknown> =>
      (
        await admin.query(
          "select has_database_privilege($1, $2, 'connect') as other, exists (select 1 from pg_database d cross join lateral aclexplode(d.datacl) a where d.datname = $2 and a.is_grantable) as gives",
          [other, name],
        )
      ).rows;
    expect(await letIn()).toEqual([{ other: true, gives: true }]);
    await admin.query(`revoke connect on database "${name}" from "${deployment.controlRole}"`);
    expect(await refusalAt(ownerAt(name, password).url)).toBe("42501");
    await makeWorkspaceDatabase(deployment.control, name, ownerAt(name, password));
    expect(await letIn()).toEqual([{ other: false, gives: false }]);
  });

  it("gives its role the schema where that was let in without it, as a database handed over by another owner leaves it", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, control, controlRole } = deployment;
    const name = `cw_${randomBytes(8).toString("hex")}`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("database", name);
    deployment.dropLater("role", name);
    await makeWorkspaceRole(control, {
      name,
      verifier: scramVerifier(password),
      connections: 4,
    });
    // Half made when a workspace's role still owned its database, and handed over since: who is
    // let in is as it must be, and the schema `public` is the new owner's.
    await admin.query(`create database "${name}" owner "${name}" template template0`);
    await admin.query(`revoke all on database "${name}" from public`);
    await admin.query(`alter database "${name}" owner to "${controlRole}"`);
    await admin.query(`grant connect, create, temporary on database "${name}" to "${name}"`);
    const own = ownerAt(name, password);
    expect(await refusalOf(own.ownUrl, "create table public.first (id int)")).toBe("42501");
    await makeWorkspaceDatabase(control, name, own);
    expect(await refusalOf(own.ownUrl, "create table public.first (id int)")).toBeUndefined();
  });

  it("is not opened to its role where the schema is not the control database's role's to give", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, control, controlRole } = deployment;
    const name = `cw_${randomBytes(8).toString("hex")}`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("database", name);
    deployment.dropLater("role", name);
    await makeWorkspaceRole(control, {
      name,
      verifier: scramVerifier(password),
      connections: 4,
    });
    await admin.query(`create database "${name}" owner "${controlRole}" template template0`);
    const inside = new Client({ connectionString: deployment.adminUrlOf(name) });
    await inside.connect();
    try {
      await inside.query("alter schema public owner to current_user");
    } finally {
      await inside.end();
    }
    const own = ownerAt(name, password);
    // The server says of such a grant that it took, with a warning that nobody reads.
    await expect(makeWorkspaceDatabase(control, name, own)).rejects.toThrow(
      "the workspace's role could not be given its schema: the rights on the schema public did not take",
    );
    expect(await refusalAt(own.ownUrl)).toBe("42501");
  });

  it("takes no connection from the moment it is there until it is closed to every role", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, control } = deployment;
    const name = `cw_${randomBytes(8).toString("hex")}`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("database", name);
    deployment.dropLater("role", name);
    await makeWorkspaceRole(control, {
      name,
      verifier: scramVerifier(password),
      connections: 4,
    });
    // A database is made open to every role of the server, and is closed by a statement after
    // the one that made it. Every answer to the making waits here until the server's superuser
    // has read what the catalogue says by then, so that no state between two statements goes by
    // unseen. No lock is asked for: one on the catalogue of databases would have every other
    // test file's making at this server wait behind it.
    const query = Client.prototype.query;
    const seen = new Set<string>();
    const look = async (): Promise<void> => {
      const { rows } = await (Reflect.apply(query, admin, [
        "select datallowconn as open, has_database_privilege('public', oid, 'connect') as everyone from pg_database where datname = $1",
        [name],
      ]) as Promise<{ rows: { open: boolean; everyone: boolean }[] }>);
      for (const { open, everyone } of rows) {
        seen.add(`${open ? "open" : "closed"} to ${everyone ? "every role" : "its own"}`);
      }
    };
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (
      this: Client,
      ...asked: unknown[]
    ) {
      const told = asked.at(-1);
      if (typeof told !== "function") {
        const answer: unknown = Reflect.apply(query, this, asked);
        return Promise.resolve(answer).finally(look);
      }
      const answered = (...answer: unknown[]): void => {
        void look().finally(() => Reflect.apply(told, undefined, answer));
      };
      return Reflect.apply(query, this, [...asked.slice(0, -1), answered]);
    } as typeof query);
    try {
      await makeWorkspaceDatabase(control, name, ownerAt(name, password));
    } finally {
      spy.mockRestore();
    }
    // Open to every role only while it takes no connection, and never both at once.
    expect([...seen]).toEqual(["closed to every role", "open to its own"]);
  });
});

describe("a database that every role holds a right on, which the revoke does not take", () => {
  it("is left closed to everyone, and said, and opened once it is taken", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, control, controlRole, run } = deployment;
    const name = `cw_${randomBytes(8).toString("hex")}`;
    const lender = `console_test_${run}_lender`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("database", name);
    deployment.dropLater("role", name);
    deployment.dropLater("role", lender);
    await makeWorkspaceRole(control, {
      name,
      verifier: scramVerifier(password),
      connections: 4,
    });
    // As a making leaves it that stopped once the database was there; and then opened to every
    // role by one that may pass a right on. Its owner's revoke takes what the owner gave, and
    // the server does not say that something else is left.
    await admin.query(
      `create database "${name}" owner "${controlRole}" template template0 allow_connections false`,
    );
    await admin.query(`create role "${lender}"`);
    await admin.query(`grant connect on database "${name}" to "${lender}" with grant option`);
    await admin.query(`set role "${lender}"`);
    await admin.query(`grant connect on database "${name}" to public`);
    await admin.query("reset role");
    const standing = async (): Promise<unknown> =>
      (
        await admin.query(
          "select datallowconn as open, has_database_privilege('public', oid, 'connect') as everyone from pg_database where datname = $1",
          [name],
        )
      ).rows;
    // Whether it took no connection until now, or some already.
    for (const open of [false, true]) {
      await admin.query(`alter database "${name}" allow_connections ${open}`);
      await makeWorkspaceDatabase(control, name, ownerAt(name, password));
      expect(await standing()).toEqual([{ open: false, everyone: true }]);
    }
    expect(
      (await workspaceAmiss(control, { user: controlRole }, name)).map((one) => one.said),
    ).toContain("its database is open to every role of the server");

    await admin.query(`revoke all on database "${name}" from "${lender}" cascade`);
    await makeWorkspaceDatabase(control, name, ownerAt(name, password));
    expect(await standing()).toEqual([{ open: true, everyone: false }]);
  });
});

describe("a making that stops", () => {
  it("leaves the workspace half made and served to nobody, and the same words again make it whole", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, config, control } = deployment;
    // A database of the name it will draw, which is another role's: the making stops at it.
    const drawn = randomBytes(8);
    const name = `cw_${drawn.toString("hex")}`;
    deployment.dropLater("database", name);
    await admin.query(`create database "${name}"`);
    const random = (bytes: number): Buffer => (bytes === 8 ? drawn : randomBytes(bytes));
    const words = ["workspace", "new", "hooli", "grace", "--name", "Hooli"];
    const stopped = await runWorkspaceAdmin(
      config,
      [...words, "--host", "hooli.console.example.com"],
      { control, random },
    );
    expect(stopped).toEqual({
      refused: true,
      said: expect.stringMatching(
        /^hooli is half made, and served to nobody: it stopped at its database: its database belongs to the role "[^"]+", not to the control database's; mend it, as a superuser, with: begin; alter database "cw_[0-9a-f]{16}" owner to .*Run the same words again once that is mended$/,
      ),
    });
    const half = await findWorkspaceRow(control, { slug: "hooli" });
    expect(half).toMatchObject({
      state: "making",
      databaseName: name,
      schemaVersion: null,
      host: "hooli.console.example.com",
    });
    expect((await listOperatorActs(control))[0]).toMatchObject({
      act: "workspace new",
      workspaceId: half?.id,
      outcome: "failed",
      detail: { slug: "hooli", step: "database", resumed: false },
    });
    // The check says it of the workspace, and of the database of its name, which is another
    // role's and which every role of the server may open.
    const checked = await runWorkspaceAdmin(config, ["workspace", "check"], { control });
    expect(checked).toMatchObject({ refused: true });
    const said = "said" in checked ? checked.said : "";
    // Told with the words that finish it, whole but for the login, which is kept nowhere.
    const finish = `  hooli (${name}) is half made, and served to nobody: finish it with admin workspace new hooli <login> --host hooli.console.example.com --name 'Hooli'`;
    expect(said.split("\n")).toContain(finish);
    expect(said).toMatch(
      / {2}hooli \(cw_[0-9a-f]{16}\): its database belongs to the role "[^"]+", not to the control database's; mend it, as a superuser, with: /,
    );
    expect(said).toMatch(
      / {2}hooli \(cw_[0-9a-f]{16}\): its database is open to every role of the server; mend it with: /,
    );

    // Asked again at the deployment's own host, it is refused, and keeps the host it had.
    expect(
      await runWorkspaceAdmin(config, [...words, "--host", "console.example.com"], { control }),
    ).toEqual({
      refused: true,
      said: "console.example.com is the deployment's own host (PUBLIC_URL), where its front door answers: a workspace answers at a host of its own",
    });
    expect(await findWorkspaceRow(control, { slug: "hooli" })).toMatchObject({
      state: "making",
      host: "hooli.console.example.com",
    });

    // Mended, and asked again at another host: what was drawn is kept, the rest is as asked now.
    // A role that holds more than a workspace's may, as one made by a build before did, is
    // brought to what it must be by the same words.
    await admin.query(`drop database "${name}"`);
    // Not there yet is nothing amiss: the words that finish the workspace make it.
    const without = await runWorkspaceAdmin(config, ["workspace", "check"], { control });
    expect(
      ("said" in without ? without.said : "")
        .split("\n")
        .filter((line) => line.startsWith(`  hooli (${name})`)),
    ).toEqual([finish]);
    await admin.query(`alter role "${name}" with createrole createdb`);
    const whole = await runWorkspaceAdmin(
      config,
      [...words, "--host", "hooli-labs.console.example.com"],
      { control },
    );
    expect(whole).toEqual({
      refused: false,
      said: "hooli is made whole, and answers at hooli-labs.console.example.com: grace is let in, and made its administrator at the first sign-in",
    });
    const row = await findWorkspaceRow(control, { slug: "hooli" });
    expect(row).toMatchObject({
      id: half?.id,
      state: "active",
      databaseName: name,
      host: "hooli-labs.console.example.com",
      databasePasswordSealed: half?.databasePasswordSealed,
      schemaVersion: latestMigration()?.tag,
    });
    const keys = row === undefined ? undefined : openWorkspaceKeys(config, row);
    expect(await refusalAt(keys?.databaseUrl ?? "")).toBeUndefined();
    expect(
      (
        await admin.query("select rolcreaterole, rolcreatedb from pg_roles where rolname = $1", [
          name,
        ])
      ).rows,
    ).toEqual([{ rolcreaterole: false, rolcreatedb: false }]);
    // Once made, the same words are refused: nothing of a workspace that serves is made again.
    expect(
      await runWorkspaceAdmin(config, [...words, "--host", "hooli.console.example.com"], {
        control,
      }),
    ).toEqual({ refused: true, said: "a workspace is called hooli already, and it is active" });
  });
});

describe("the operator's words", () => {
  it("say which workspaces there are", async () => {
    const { config, control } = deployment;
    const listed = await runWorkspaceAdmin(config, ["workspace", "list"], { control });
    const tag = latestMigration()?.tag;
    const [acme, globex, hooli] = (await listWorkspaceRows(control)).map((row) => row.databaseName);
    expect(listed).toEqual({
      refused: false,
      said: [
        "workspaces:",
        `  acme (Acme Robotics), acme.console.example.com, active, schema ${tag}, database ${acme}`,
        `  globex (globex), globex.console.example.com, active, schema ${tag}, database ${globex}`,
        `  hooli (Hooli), hooli-labs.console.example.com, active, schema ${tag}, database ${hooli}`,
      ].join("\n"),
    });
    expect((await listOperatorActs(control))[0]).toMatchObject({
      act: "workspace list",
      outcome: "done",
      workspaceId: null,
      detail: { workspaces: 3 },
    });
  });

  it("read back what keeps one workspace from another, and say what does not hold and what mends it", {
    timeout: 3 * MAKING_MS,
  }, async () => {
    const { admin, config, control, controlDatabase, controlRole } = deployment;
    const acme = await findWorkspaceRow(control, { slug: "acme" });
    const globex = await findWorkspaceRow(control, { slug: "globex" });
    if (acme === undefined || globex === undefined) {
      throw new Error("the workspaces are not there");
    }
    const helper = `console_test_${deployment.run}_helper`;
    deployment.dropLater("role", helper);
    const check = async (): Promise<{ refused: boolean; lines: string[] }> => {
      const answered = await runWorkspaceAdmin(config, ["workspace", "check"], { control });
      if (!("said" in answered)) {
        throw new Error("the check was not read");
      }
      return { refused: answered.refused, lines: answered.said.split("\n") };
    };
    const holding = await check();
    expect(holding.refused).toBe(false);
    expect(holding.lines[0]).toBe(
      "3 workspaces: each one's database lets in its own role alone, and the control database is closed to them",
    );
    // What every role may still connect to is said, and is no breach: nothing of a workspace is there.
    // A server that other test files make their databases on has more of them than the line
    // names, and the line then says how many more in place of the last ones.
    expect(holding.lines.join("\n")).toMatch(
      /every role of the server, a workspace's among them, may connect to .*(\bpostgres\b| and [0-9]+ more\b)/,
    );
    expect((await listOperatorActs(control))[0]).toMatchObject({
      act: "workspace check",
      outcome: "done",
      detail: { workspaces: 3, amiss: 0, behind: 0 },
    });

    // Each thing the separation rests on, undone by the server's superuser, is found, and named
    // by the workspace and its database; and what the lines say to run mends it, whole.
    const a = `"${acme.databaseName}"`;
    const g = `"${globex.databaseName}"`;
    const registry = `"${controlDatabase}"`;
    const h = `"${helper}"`;
    const acmes = `acme (${acme.databaseName})`;
    const globexs = `globex (${globex.databaseName})`;
    const undone: [undo: string, line: string, after?: string][] = [
      [
        `grant connect on database ${a} to public`,
        `${acmes}: its database is open to every role of the server`,
      ],
      [
        `alter database ${a} with allow_connections false`,
        `${acmes}: its database takes no connection`,
      ],
      [`alter database ${a} with is_template true`, `${acmes}: its database is a template`],
      // Whoever owns a database, or may give a right on it away, lets in whom it likes.
      [
        `alter database ${a} owner to ${a}`,
        `${acmes}: its database belongs to its own role, which may let anyone in`,
      ],
      [
        `create role ${h}; alter database ${a} owner to ${h}`,
        `${acmes}: its database belongs to the role ${h}, not to the control database's`,
        `drop role ${h}`,
      ],
      [
        `grant create on database ${a} to ${a} with grant option`,
        `${acmes}: its database may be opened to others by its own role`,
      ],
      // The breach is the database's that lets another in, and not the one's let in.
      [
        `grant connect on database ${a} to ${g}`,
        `${acmes}: the role of ${globexs} may connect to its database`,
      ],
      [
        `grant connect on database ${registry} to ${g}`,
        `${globexs}: its role may connect to the control database`,
      ],
      // An owner may always connect, and a workspace's role is no owner of the registry.
      [
        `alter database ${registry} owner to ${a}`,
        `${acmes}: its role may connect to the control database`,
      ],
      // A role the registry does not name is let in as any other is: one a workspace's role
      // made while it could, or one that holds what a workspace's role holds.
      [
        `create role ${h} with login; grant connect on database ${g} to ${h}`,
        `${globexs}: the role ${h} may connect to its database`,
        `drop role ${h}`,
      ],
      [
        `create role ${h} with login; grant connect on database ${registry} to ${h}`,
        `the role ${h} may connect to the control database`,
        `drop role ${h}`,
      ],
      [
        `create role ${h} with login; grant ${g} to ${h} with inherit true, set false`,
        `${globexs}: the role ${h} may connect to its database, through a role it is a member of`,
        `drop role ${h}`,
      ],
      [
        `create role ${h}; grant connect on database ${a} to ${h}; grant ${h} to ${g} with inherit true, set false`,
        `${acmes}: the role of ${globexs} may connect to its database, through a role it is a member of`,
        `drop role ${h}`,
      ],
      [
        `grant connect on database ${registry} to public`,
        "the control database is open to every role of the server",
      ],
      [`alter role ${a} with nologin`, `${acmes}: its role may not sign in`],
      [`alter role ${a} with superuser`, `${acmes}: its role is a superuser`],
      [`alter role ${a} with createdb`, `${acmes}: its role may make databases`],
      [`alter role ${a} with createrole`, `${acmes}: its role may make roles`],
      [`alter role ${a} with replication`, `${acmes}: its role may replicate`],
      [`alter role ${a} with bypassrls`, `${acmes}: its role passes row security`],
      [
        // What a role it made itself would leave: a role it administers, and is so a member of.
        `create role ${h} with login; grant ${h} to ${a} with admin true, inherit false, set false`,
        `${acmes}: its role is a member of ${h}`,
        `drop role ${h}`,
      ],
      [
        `grant ${g} to ${a} with inherit false, set false`,
        `${acmes}: its role is a member of ${g}, and so reaches what no workspace's may: ${g}`,
      ],
      [
        `grant pg_read_all_data to ${a}`,
        `${acmes}: its role is a member of "pg_read_all_data", and so reaches what no workspace's may: "pg_read_all_data"`,
      ],
      // Whoever acts as a role opens what it opens: by becoming it, by inheriting what it holds,
      // or by administering it, which gives either with one statement.
      ...["inherit false, set true", "admin true, inherit false, set false"].map(
        (how): [string, string, string] => [
          `create role ${h} with login; grant ${a} to ${h} with ${how}`,
          `${acmes}: other roles may act as its role: ${h}`,
          `drop role ${h}`,
        ],
      ),
      ...["inherit false, set true", "inherit true, set false"].map(
        (how): [string, string, string] => [
          `create role ${h} with login; grant "${controlRole}" to ${h} with ${how}`,
          `other roles may act as the control database's role: ${h}`,
          `drop role ${h}`,
        ],
      ),
    ];
    for (const [undo, line, after] of undone) {
      await admin.query(undo);
      const found = await check();
      expect(found.refused, undo).toBe(true);
      expect(
        found.lines.map((one) => one.split("; mend it")[0]),
        undo,
      ).toContain(`  ${line}`);
      for (const one of found.lines) {
        await mendBy(one);
      }
      const mended = await check();
      expect(mended.refused, `${undo}\n${mended.lines.join("\n")}`).toBe(false);
      await admin.query(after ?? "select 1");
    }

    // A database handed back to its own role, as a build before this rule made each: whoever
    // hands it over again gives the role its schema with it, and the control database's role
    // does all of it, since a managed server has no superuser to lend.
    const inAcme = new Client({ connectionString: deployment.adminUrlOf(acme.databaseName) });
    await inAcme.connect();
    try {
      await inAcme.query(`revoke all on schema public from ${a}`);
      const shut = await check();
      expect(shut.lines).toContain(
        `  ${acmes}: its role may make nothing in the schema public of its database, and no migration goes through there; mend it, as the control database's role, connected to ${a}, with: grant usage, create on schema public to ${a}`,
      );
      await admin.query(`alter database ${a} owner to ${a}`);
      const owned = (await check()).lines.filter((one) => one.startsWith(`  ${acmes}`));
      expect(owned).toHaveLength(1);
      expect(owned[0]).toContain(
        "which may let anyone in; mend it, as the control database's role, with: ",
      );
      await mendBy(owned[0] ?? "");
      expect(await check()).toMatchObject({ refused: false });
      await inAcme.query(`revoke all on schema public from ${a}`);
      for (const one of (await check()).lines) {
        await mendBy(one);
      }
      expect(await check()).toMatchObject({ refused: false });
    } finally {
      await inAcme.end();
    }

    // What the control database's role gave, passed on by whoever got it: a superuser takes
    // back what the statement says somebody else gave, and all of it.
    const asControl = new Client({ connectionString: config.control.url });
    await asControl.connect();
    try {
      await admin.query(`create role ${h} with login`);
      await asControl.query(`grant ${a} to ${h} with admin true`);
      await admin.query(`grant ${a} to ${g} granted by ${h}`);
      const passed = await check();
      expect(passed.lines).toContain(
        `  ${acmes}: other roles may act as its role: ${[h, g].join(", ")}; mend it with: ${[
          [h, `"${controlRole}"`],
          [g, h],
        ]
          .sort(([one = ""], [other = ""]) => (one < other ? -1 : 1))
          .map(([to, by]) => `revoke ${a} from ${to} granted by ${by} cascade`)
          .join("; ")}`,
      );
      for (const one of passed.lines) {
        await mendBy(one);
      }
      expect(await check()).toMatchObject({ refused: false });
      await admin.query(`drop role ${h}`);
    } finally {
      await asControl.end();
    }

    // One who holds what the control database's role holds is let in everywhere, and is said once.
    await admin.query(`create role ${h} with login; grant "${controlRole}" to ${h}`);
    expect((await check()).lines.filter((one) => one.includes(h))).toEqual([
      `  other roles may act as the control database's role: ${h}; mend it with: revoke "${controlRole}" from ${h} granted by "${await firstRole(admin)}" cascade`,
    ]);
    // One who may only give that role away is a server's first user, where it made the role:
    // said, and no breach. So is what the role holds that the console has no use for.
    await admin.query(
      `grant "${controlRole}" to ${h} with admin true, inherit false, set false; alter role "${controlRole}" with bypassrls replication; grant pg_execute_server_program to "${controlRole}"`,
    );
    const noted = await check();
    expect(noted.refused).toBe(false);
    expect(noted.lines).toContain(
      `  ${h} may give the control database's role (${controlRole}) to whom it likes, itself among them: so may a server's first user with a role it made, and nobody else should`,
    );
    expect(noted.lines).toContain(
      `  the control database's role (${controlRole}) passes row security, may replicate the server, is a member of "pg_execute_server_program": the console needs none of it, and whoever took that role would hold it too`,
    );
    await admin.query(
      `revoke pg_execute_server_program from "${controlRole}"; alter role "${controlRole}" with nobypassrls noreplication`,
    );
    // The registry's database may be another role's, no workspace's, that closed it.
    await admin.query(
      `alter database ${registry} owner to ${h}; grant connect on database ${registry} to "${controlRole}"; revoke "${controlRole}" from ${h}`,
    );
    expect((await check()).refused).toBe(false);
    await admin.query(`alter database ${registry} owner to "${controlRole}"; drop role ${h}`);
    const after = await check();
    expect(after.refused).toBe(false);
    expect(after.lines.join("\n")).not.toContain("the control database's role");

    // How many connections a role may hold keeps nothing apart, and the setting reaches a
    // workspace when it is made: a deployment whose setting was changed since, or a role whose
    // limit somebody changed, is said to whoever reads the check, and nothing is amiss.
    const raised = await runWorkspaceAdmin(
      deployment.configWith({ WORKSPACE_CONNECTION_LIMIT: "40" }),
      ["workspace", "check"],
      { control },
    );
    expect(raised).toMatchObject({ refused: false });
    const raisedLines = ("said" in raised ? raised.said : "").split("\n");
    for (const slug of ["acme", "globex", "hooli"]) {
      expect(raisedLines).toContain(
        `  ${slug} (${(await findWorkspaceRow(control, { slug }))?.databaseName}): its role is held to ${config.control.connectionLimit} connections, where WORKSPACE_CONNECTION_LIMIT says 40: the setting reaches a workspace when it is made`,
      );
    }
    await admin.query(`alter role "${acme.databaseName}" with connection limit -1`);
    try {
      const unbound = await check();
      expect(unbound.refused).toBe(false);
      expect(unbound.lines).toContain(
        `  ${acmes}: its role is held to no limit of connections, where WORKSPACE_CONNECTION_LIMIT says ${config.control.connectionLimit}: the setting reaches a workspace when it is made`,
      );
    } finally {
      await admin.query(
        `alter role "${acme.databaseName}" with connection limit ${config.control.connectionLimit}`,
      );
    }
    expect((await check()).lines.join("\n")).not.toContain("WORKSPACE_CONNECTION_LIMIT");

    // Under another secret than the one its values were sealed with, nothing of it opens.
    const other = await runWorkspaceAdmin(
      deployment.configWith({ AUTH_SECRET: randomBytes(36).toString("base64url") }),
      ["workspace", "check"],
      { control },
    );
    expect(other).toMatchObject({ refused: true });
    expect("said" in other ? other.said : "").toContain(
      `  ${acmes}: what the control database keeps sealed of it does not open under the deployment's secret`,
    );

    // A deployment whose own address was moved to a workspace's host: its front door and the
    // workspace would answer at one name, and the check says so.
    const moved = await runWorkspaceAdmin(
      deployment.configWith({ PUBLIC_URL: "https://acme.console.example.com" }),
      ["workspace", "check"],
      { control },
    );
    expect(moved).toMatchObject({ refused: true });
    expect(("said" in moved ? moved.said : "").split("\n")).toContain(
      `  ${acmes}: its host is the deployment's own (PUBLIC_URL), where its front door answers`,
    );
  });
});

/** The check of the deployment's workspaces: the lines it says, and what its log said meanwhile. */
async function checked(): Promise<{
  readonly refused: boolean;
  readonly lines: readonly string[];
  readonly log: readonly Record<string, unknown>[];
}> {
  const { config, control } = deployment;
  const log: Record<string, unknown>[] = [];
  const logger = pino(
    { level: "info", base: undefined, timestamp: false },
    { write: (line: string) => void log.push(JSON.parse(line) as Record<string, unknown>) },
  );
  const answered = await runWorkspaceAdmin(config, ["workspace", "check"], { control, logger });
  if (!("said" in answered)) {
    throw new Error("the check was not read");
  }
  return { refused: answered.refused, lines: answered.said.split("\n"), log };
}

/** Waits until the server has ended these sessions, which it does after it answered that it will. */
async function gone(...pids: (number | undefined)[]): Promise<void> {
  const left = async (): Promise<unknown[]> =>
    (
      await deployment.admin.query("select pid from pg_stat_activity where pid = any($1::int[])", [
        pids,
      ])
    ).rows;
  await expect.poll(left, { timeout: 20_000, interval: 50 }).toEqual([]);
}

/** The first two workspaces of this file, and the address the first one's role signs in with. */
async function twoWorkspaces() {
  const { config, control } = deployment;
  const acme = await findWorkspaceRow(control, { slug: "acme" });
  const globex = await findWorkspaceRow(control, { slug: "globex" });
  const keys = acme === undefined ? undefined : openWorkspaceKeys(config, acme);
  if (acme === undefined || globex === undefined || keys === undefined) {
    throw new Error("the workspaces are not there");
  }
  return { acme, globex, url: keys.databaseUrl };
}

describe("a workspace whose schema the check may not read", () => {
  it("is no reason to say nothing of the others", async () => {
    const { acme } = await twoWorkspaces();
    const inAcme = new Client({ connectionString: deployment.adminUrlOf(acme.databaseName) });
    await inAcme.connect();
    const asked = "function pg_catalog.has_schema_privilege(oid, text)";
    try {
      await inAcme.query(`revoke execute on ${asked} from public`);
      expect(await checked()).toMatchObject({
        refused: false,
        lines: expect.arrayContaining([
          expect.stringMatching(
            /^[0-9]+ workspaces: each one's database lets in its own role alone/,
          ),
        ]),
      });
    } finally {
      await inAcme.query(`grant execute on ${asked} to public`);
      await inAcme.end();
    }
  });
});

describe("what a mend lends the control database's role", () => {
  it("is gone with a paste that was cut off, and named where a statement was run by itself", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, config, control, controlRole } = deployment;
    const { acme } = await twoWorkspaces();
    const role = `"${acme.databaseName}"`;
    const given = (await readRoles(control, [acme.databaseName])).get(acme.databaseName)?.given;
    expect(given).toHaveLength(1);
    /** Runs statements as the control database's role, on a session that ends after the last. */
    const pasted = async (...statements: readonly string[]): Promise<void> => {
      const session = new Client({ connectionString: config.control.url });
      await session.connect();
      try {
        for (const statement of statements) {
          await session.query(statement);
        }
      } finally {
        await session.end();
      }
    };
    const [door] = mendsIn(
      `  ${amissLine(doorAmiss({ role: acme.databaseName, id: 0, databases: ["postgres"], pids: [0], endedBy: "administrator" }, "it", []))}`,
    );
    const lends = door?.statements ?? [];
    expect(lends).toHaveLength(5);
    // Whichever statement is the last that arrived.
    for (const most of [2, 3, 4]) {
      await pasted(...lends.slice(0, most));
      expect(await readLent(control, [acme.databaseName]), String(most)).toEqual([]);
    }

    const holds = `  acme (${acme.databaseName}): the control database's role holds what its role ${role} holds, or may become it: it administers that role, and is lent the rest only for as long as a mend runs; mend it with: `;
    for (const how of ["inherit true, set false", "inherit false, set true"]) {
      await pasted(`grant ${role} to current_user with ${how}`);
      const found = await checked();
      const back = `revoke ${role} from "${controlRole}" granted by "${controlRole}"`;
      expect([found.refused, found.lines[1]], how).toEqual([true, `${holds}${back}`]);
      await pasted(back);
      expect(await checked(), how).toMatchObject({ refused: false });
    }

    // Given by a superuser it is the membership the role administers the workspace's with, which
    // it goes on doing once the rest is taken back.
    await admin.query(`grant ${role} to "${controlRole}" with inherit true, set true`);
    const found = await checked();
    const from = `${role} from "${controlRole}" granted by "${await firstRole(admin)}"`;
    expect(found.lines).toContain(
      `${holds}revoke inherit option for ${from}; revoke set option for ${from}`,
    );
    await mendBy(found.lines[1] ?? "");
    expect(await checked()).toMatchObject({ refused: false });
    expect((await readRoles(control, [acme.databaseName])).get(acme.databaseName)?.given).toEqual(
      given,
    );
    await pasted(...lends);
  });

  it("is not what a role gives itself where the server is set to give it to whoever makes one", async () => {
    const { admin, config, controlRole } = deployment;
    const name = `cw_${randomBytes(8).toString("hex")}`;
    deployment.dropLater("role", name);
    await admin.query(`alter role "${controlRole}" set createrole_self_grant = 'set, inherit'`);
    const maker = createControlDatabase({ connectionString: config.control.url });
    try {
      const verifier = scramVerifier(randomBytes(18).toString("base64url"));
      await makeWorkspaceRole(maker, { name, verifier, connections: 2 });
      expect((await readRoles(maker, [name])).get(name)?.given).toHaveLength(1);
      expect(await readLent(maker, [name])).toEqual([]);
    } finally {
      await maker.close();
      await admin.query(`alter role "${controlRole}" reset createrole_self_grant`);
    }
  });
});

/** The number of a role at the server. */
async function numberOf(role: string): Promise<number | undefined> {
  const { rows } = await deployment.admin.query<{ id: number }>(
    "select oid as id from pg_roles where rolname = $1",
    [role],
  );
  return rows[0]?.id;
}

/**
 * Somebody at a database's door, as whoever may sign in at the server stands there: one session
 * that changes a setting of its own role's in that database and leaves the transaction open, and
 * one that waits to drop the database, behind which everyone who connects there waits.
 */
async function standsAt(url: string, database: string) {
  const [holds, waits] = [url, url].map((connectionString) => new Client({ connectionString })) as [
    Client,
    Client,
  ];
  const pids: (number | undefined)[] = [];
  for (const session of [holds, waits]) {
    // Ended by the server while nothing is asked.
    session.on("error", () => {});
    await session.connect();
    const { rows } = await session.query<{ pid: number }>("select pg_backend_pid() as pid");
    pids.push(rows[0]?.pid);
  }
  await holds.query("begin");
  await holds.query(
    `alter role current_user in database ${holds.escapeIdentifier(database)} set work_mem = '4MB'`,
  );
  const dropping = waits
    .query(`drop database ${waits.escapeIdentifier(database)}`)
    .catch((error: { code?: string }) => error.code);
  const waiting = async (): Promise<unknown[]> =>
    (
      await deployment.admin.query("select 1 from pg_locks where pid = $1 and not granted", [
        pids[1],
      ])
    ).rows;
  await expect.poll(waiting, { timeout: 20_000, interval: 50 }).toHaveLength(1);
  return {
    pids,
    listed: [...pids].sort((one, other) => Number(one) - Number(other)).join(", "),
    dropping,
    leave: async (): Promise<void> => {
      await holds.end().catch(() => {});
      await dropping;
      await waits.end().catch(() => {});
    },
  };
}

/** A role of the server that is no workspace's, and where it signs in. */
async function plainRole(name: string): Promise<string> {
  const { admin, urlOf } = deployment;
  const password = randomBytes(18).toString("base64url");
  deployment.dropLater("role", name);
  await admin.query(
    `create role ${admin.escapeIdentifier(name)} login password ${admin.escapeLiteral(password)}`,
  );
  return urlOf("postgres", encodeURIComponent(name), password);
}

describe("whoever stands at a database's door", () => {
  it("is named by the check, a workspace's role by its workspace, and the control database's role ends its sessions with what the line says", {
    timeout: MAKING_MS,
  }, async () => {
    const { control } = deployment;
    const { acme, globex, url } = await twoWorkspaces();
    const [holds, waits] = [url, url].map(
      (connectionString) => new Client({ connectionString }),
    ) as [Client, Client];
    for (const session of [holds, waits]) {
      // Ended by the server while nothing is asked.
      session.on("error", () => {});
      await session.connect();
    }
    try {
      // Its own setting, in a database it may not open: allowed, and it holds that one's lock for
      // as long as the transaction is open. The drop is refused, once it has the lock.
      await holds.query("begin");
      await holds.query(
        `alter role "${acme.databaseName}" in database "${globex.databaseName}" set work_mem = '4MB'`,
      );
      const dropping = waits
        .query(`drop database "${globex.databaseName}"`)
        .catch((error: { code?: string }) => error.code);
      const { rows: sessions } = await deployment.admin.query<{ pid: number }>(
        "select pid from pg_stat_activity where usename = $1 and datname = $1 order by pid",
        [acme.databaseName],
      );
      const role = `"${acme.databaseName}"`;
      const line = `  acme (${acme.databaseName}): its role ${role} holds or waits for a lock on "${globex.databaseName}" (globex), and whoever connects there may wait for as long as it does; mend it, as the control database's role, with: begin; grant ${role} to current_user with inherit true, set false; select pg_terminate_backend(pid) from pg_stat_activity where usesysid = ${await numberOf(acme.databaseName)} and pid in (${sessions.map(({ pid }) => pid).join(", ")}); revoke ${role} from current_user; commit`;
      const { lines, log } = await checked();
      expect(lines).toContain(line);
      // Nobody new gets in to the other's database meanwhile: it is not waited for, and is said.
      expect(lines).toContain(
        `  globex (${globex.databaseName}): not signed in to while a lock on its database is held or waited for, as is said above: whether its role gets in, and how far its schema is, the check says once that has ended`,
      );
      expect(lines.join("\n")).not.toContain("let its role in");
      expect(lines.join("\n")).not.toContain("is not let in");
      // Said before any of them is signed in to: what is read, and how many are not waited for.
      expect(log[0]).toEqual({
        level: 30,
        workspaces: (await listWorkspaceRows(control)).length,
        held: 1,
        msg: "reading what keeps each workspace from the others",
      });
      expect(log).not.toContainEqual(expect.objectContaining({ slug: "globex" }));
      // Another deployment at the same server says nothing of a session that is not at its door.
      // Asked as of before this file's `now`: its line is not the newest of that one's record.
      const beside = await runWorkspaceAdmin(weak.config, ["workspace", "check"], {
        control: weak.control,
        clock: { now: () => new Date(now.getTime() - 60_000) },
      });
      expect("said" in beside ? beside.said : "").toMatch(/^[0-9]+ (?:workspaces?: each|of what)/);
      expect("said" in beside ? beside.said : "").not.toContain(acme.databaseName);
      await mendBy(line);
      // Both are ended. The one that holds the lock may be ended first, and then the drop has it a
      // moment before its own end comes, and is refused as what is not its role's to do.
      expect(["57P01", "42501"]).toContain(await dropping);
      await gone(...sessions.map(({ pid }) => pid));
      expect((await checked()).lines[0]).toMatch(/^[0-9]+ workspaces: each one's database lets in/);
      // What it lent itself for that, it has given back.
      expect(
        (await readRoles(control, [acme.databaseName])).get(acme.databaseName)?.given,
      ).toHaveLength(1);
    } finally {
      await holds.end().catch(() => {});
      await waits.end().catch(() => {});
    }
  });

  it("is named wherever it stands, and whoever stands at one of theirs as somebody at the server", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, control, run, urlOf } = deployment;
    const { acme, globex, url } = await twoWorkspaces();
    // As another deployment at the server has them: a role of a workspace's name, and a database.
    const other = `cw_${randomBytes(8).toString("hex")}`;
    const theirs = `console_test_${run}_theirs`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("role", other);
    deployment.dropLater("database", theirs);
    await admin.query(`create role "${other}" login password ${admin.escapeLiteral(password)}`);
    await admin.query(`create database "${theirs}"`);
    const [ours, stranger] = [url, urlOf(theirs, other, password)].map(
      (connectionString) => new Client({ connectionString }),
    ) as [Client, Client];
    const stands = (session: Client, role: string, ...databases: string[]): Promise<unknown> =>
      session.query(
        [
          "begin",
          ...databases.map(
            (one) => `alter role "${role}" in database "${one}" set work_mem = '4MB'`,
          ),
        ].join("; "),
      );
    const pidOf = async (session: Client): Promise<number | undefined> =>
      (await session.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid;
    for (const session of [ours, stranger]) {
      session.on("error", () => {});
      await session.connect();
    }
    try {
      const pids = { ours: await pidOf(ours), stranger: await pidOf(stranger) };
      await stands(ours, acme.databaseName, theirs);
      const held = [acme.databaseName, globex.databaseName].sort();
      await stands(stranger, other, ...held);
      const { lines } = await checked();
      const waits = "and whoever connects there may wait for as long as it does";
      expect(lines).toContainEqual(
        expect.stringMatching(
          `^  acme \\(${acme.databaseName}\\): its role "${acme.databaseName}" holds or waits for a lock on "${theirs}", ${waits}; mend it, as the control database's role, with: begin; .* in \\(${pids.ours}\\); `,
        ),
      );
      // Its rights are not this one's role's to lend itself.
      const slugs = held.map(
        (one) => `"${one}" (${one === acme.databaseName ? "acme" : "globex"})`,
      );
      const line = `  somebody at the server, the role "${other}", holds or waits for a lock on ${slugs.join(", ")}, ${waits}; mend it, as a superuser, with: select pg_terminate_backend(pid) from pg_stat_activity where usesysid = ${await numberOf(other)} and pid in (${pids.stranger})`;
      expect(lines).toContain(line);
      expect(lines).toContain(
        `  acme (${acme.databaseName}), globex (${globex.databaseName}): not signed in to while locks on their databases are held or waited for, as is said above: whether their roles get in, and how far their schemas are, the check says once that has ended`,
      );
      await mendBy(line);
      await gone(pids.stranger);
      await ours.query("rollback");
      expect(await checked()).toMatchObject({ refused: false });
    } finally {
      await ours.end().catch(() => {});
      await stranger.end().catch(() => {});
    }

    // Where nobody's workspace is, and every deployment's making passes: read and left at once,
    // since the server is the other test files' too, whose checks would name it.
    const passing = new Client({ connectionString: urlOf(theirs, other, password) });
    await passing.connect();
    try {
      const pid = await pidOf(passing);
      const always = [deployment.controlDatabase, "postgres", "template0", "template1"].sort();
      await stands(passing, other, ...always);
      const doors = await readDoors(control, [], { passingMs: 0 }).finally(() =>
        passing.query("rollback"),
      );
      expect(doors).toContainEqual({
        role: other,
        id: await numberOf(other),
        databases: always,
        pids: [pid],
        endedBy: "superuser",
      });
    } finally {
      await passing.end();
    }
  });

  it("is why a workspace is not signed in to where it came while the check was at the others", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, adminUrlOf } = deployment;
    const { acme, globex, url } = await twoWorkspaces();
    const [holds, waits, inAcme] = [url, url, adminUrlOf(acme.databaseName)].map(
      (connectionString) => new Client({ connectionString }),
    ) as [Client, Client, Client];
    for (const session of [holds, waits, inAcme]) {
      session.on("error", () => {});
      await session.connect();
    }
    let dropping: Promise<unknown> | undefined;
    try {
      // The check is at the first of them, whose schema it waits to read: the doors were read.
      await inAcme.query("begin; lock table drizzle.__drizzle_migrations in access exclusive mode");
      const check = checked();
      const waiting = async (): Promise<number | undefined> =>
        (
          await admin.query<{ waiting: number }>(
            "select count(*)::int as waiting from pg_stat_activity where datname = $1 and usename = $1 and application_name like '%-admin' and wait_event_type = 'Lock'",
            [acme.databaseName],
          )
        ).rows[0]?.waiting;
      await expect.poll(waiting, { timeout: 20_000, interval: 50 }).toBe(1);
      await holds.query(
        `begin; alter role "${acme.databaseName}" in database "${globex.databaseName}" set work_mem = '4MB'`,
      );
      dropping = waits.query(`drop database "${globex.databaseName}"`).catch(() => {});
      await inAcme.query("commit");
      const { lines, log } = await check;
      expect(log).toContainEqual({
        level: 30,
        slug: "globex",
        msg: "waiting for the workspace's database to let its role in",
      });
      // Why it was not let in, and not that what the control database keeps of it is wrong.
      expect(lines).toContainEqual(
        expect.stringContaining(
          `"${acme.databaseName}" holds or waits for a lock on "${globex.databaseName}" (globex)`,
        ),
      );
      expect(lines).toContainEqual(
        expect.stringContaining(`  globex (${globex.databaseName}): not signed in to while a lock`),
      );
      expect(lines.join("\n")).not.toContain("let its role in");
      expect(lines.join("\n")).not.toContain("is not let in");
    } finally {
      for (const session of [holds, waits, inAcme]) {
        await session.end().catch(() => {});
      }
      await dropping;
    }
  });

  it("is named at its own workspace's door too, and ended as anywhere else", {
    timeout: MAKING_MS,
  }, async () => {
    const { acme, url } = await twoWorkspaces();
    const there = await standsAt(url, acme.databaseName);
    try {
      const role = `"${acme.databaseName}"`;
      const line = `  acme (${acme.databaseName}): its role ${role} holds or waits for a lock on its own database, and whoever connects there may wait for as long as it does; mend it, as the control database's role, with: begin; grant ${role} to current_user with inherit true, set false; select pg_terminate_backend(pid) from pg_stat_activity where usesysid = ${await numberOf(acme.databaseName)} and pid in (${there.listed}); revoke ${role} from current_user; commit`;
      const { lines, log } = await checked();
      expect(lines).toContain(line);
      expect(lines).toContain(
        `  acme (${acme.databaseName}): not signed in to while a lock on its database is held or waited for, as is said above: whether its role gets in, and how far its schema is, the check says once that has ended`,
      );
      expect(log).not.toContainEqual(expect.objectContaining({ slug: "acme" }));
      await mendBy(line);
      await gone(...there.pids);
      expect(await checked()).toMatchObject({ refused: false });
    } finally {
      await there.leave();
    }
  });

  it("is named whatever its role is called, before any workspace is signed in to, by who may end it", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, control, controlRole, run } = deployment;
    const { acme } = await twoWorkspaces();
    const reports = `console_test_${run} o'hara "reports"`;
    const passes = `console_test_${run}_passes`;
    const there = await standsAt(await plainRole(reports), acme.databaseName);
    // One whose role goes while it waits there: its session goes on, under nobody's name.
    const nobody = new Client({ connectionString: await plainRole(passes) });
    nobody.on("error", () => {});
    await nobody.connect();
    const id = await numberOf(passes);
    const waiting = nobody.query(`drop database "${acme.databaseName}"`).catch(() => {});
    const { rows } = await admin.query<{ pid: number }>(
      "select pid from pg_stat_activity where usename = $1",
      [passes],
    );
    await expect
      .poll(
        async () =>
          (
            await admin.query("select 1 from pg_locks where pid = $1 and not granted", [
              rows[0]?.pid,
            ])
          ).rows,
        { timeout: 20_000, interval: 50 },
      )
      .toHaveLength(1);
    await admin.query(`drop role "${passes}"`);
    try {
      const waits = `holds or waits for a lock on "${acme.databaseName}" (acme), and whoever connects there may wait for as long as it does; mend it, as`;
      const ended = `with: select pg_terminate_backend(pid) from pg_stat_activity where usesysid = ${await numberOf(reports)} and pid in (${there.listed})`;
      const who = `  somebody at the server, the role "console_test_${run} o'hara ""reports""",`;
      const gonesLine = `  somebody at the server, a role that is gone (${id}), ${waits} a superuser, with: select pg_terminate_backend(pid) from pg_stat_activity where usesysid = ${id} and pid in (${rows[0]?.pid})`;
      const { lines, log } = await checked();
      expect(lines).toContain(`${who} ${waits} a superuser, ${ended}`);
      expect(lines).toContain(gonesLine);
      expect(lines).toContainEqual(
        expect.stringContaining(`  acme (${acme.databaseName}): not signed in to while a lock`),
      );
      expect(lines.join("\n")).not.toContain("is not let in");
      expect(log).not.toContainEqual(expect.objectContaining({ slug: "acme" }));
      await mendBy(gonesLine);
      await waiting;
      // Where the control database's role may end anybody's session, as a managed server's first
      // user may, no superuser is needed.
      await admin.query(`grant pg_signal_backend to "${controlRole}"`);
      try {
        const line = `${who} ${waits} the control database's role, ${ended}`;
        expect((await checked()).lines).toContain(line);
        await mendBy(line);
      } finally {
        await admin.query(`revoke pg_signal_backend from "${controlRole}"`);
      }
      await gone(...there.pids);
      expect(await checked()).toMatchObject({ refused: false });
      expect(await readDoors(control, [acme.databaseName])).toEqual([]);
    } finally {
      await nobody.end().catch(() => {});
      await there.leave();
    }
  });

  it("is named as this deployment's own where its workspace is gone, and ended without a superuser", {
    timeout: MAKING_MS,
  }, async () => {
    const { config, urlOf } = deployment;
    const { globex } = await twoWorkspaces();
    // As one that stayed, whose sessions a build before this one had left.
    const stayed = `cw_${randomBytes(8).toString("hex")}`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("role", stayed);
    const maker = new Client({ connectionString: config.control.url });
    await maker.connect();
    await maker.query(`create role "${stayed}" login password ${maker.escapeLiteral(password)}`);
    await maker.end();
    const there = await standsAt(urlOf("postgres", stayed, password), globex.databaseName);
    try {
      const { lines } = await checked();
      const line = lines.find((one) => one.includes(stayed)) ?? "";
      expect(line).toContain(
        `  the role "${stayed}" of a workspace that is gone holds or waits for a lock on "${globex.databaseName}" (globex), `,
      );
      expect(line).toContain("; mend it, as the control database's role, with: begin; ");
      await mendBy(line);
      await gone(...there.pids);
      expect(await checked()).toMatchObject({ refused: false });
    } finally {
      await there.leave();
    }
  });

  it("is not named where it only passes, as a grant or a rename does", async () => {
    const { control, urlOf, run } = deployment;
    const { acme } = await twoWorkspaces();
    const url = new URL(await plainRole(`console_test_${run}_grants`));
    const passing = new Client({ connectionString: urlOf("postgres", url.username, url.password) });
    await passing.connect();
    try {
      await passing.query(
        `begin; alter role current_user in database "${acme.databaseName}" set work_mem = '4MB'`,
      );
      const reading = readDoors(control, [acme.databaseName], { passingMs: 1_500 });
      setTimeout(() => void passing.query("rollback"), 500);
      expect(await reading).toEqual([]);
    } finally {
      await passing.end();
    }
  });

  it("is told from whoever waits behind it to sign in or to copy the database, and from one who came since", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, adminUrlOf, control, controlDatabase, run } = deployment;
    const { acme } = await twoWorkspaces();
    const [stands, comes] = [`console_test_${run}_stands`, `console_test_${run}_comes`];
    const late = new Client({ connectionString: await plainRole(comes) });
    const copies = new Client({ connectionString: adminUrlOf("postgres") });
    const signsIn = new Client({ connectionString: adminUrlOf(acme.databaseName) });
    for (const session of [late, copies, signsIn]) {
      session.on("error", () => {});
    }
    await late.connect();
    await copies.connect();
    const there = await standsAt(await plainRole(stands), acme.databaseName);
    const waitFor = (mode: string) =>
      expect
        .poll(
          async () =>
            (
              await admin.query(
                "select 1 from pg_locks where objid = (select oid from pg_database where datname = $1) and mode = $2 and not granted",
                [acme.databaseName, mode],
              )
            ).rows,
          { timeout: 20_000, interval: 50 },
        )
        .toHaveLength(1);
    const copying = copies
      .query(`create database "console_test_${run}_copy" template "${acme.databaseName}"`)
      .catch((error: { code?: string }) => error.code);
    await waitFor("ShareLock");
    const signingIn = signsIn.connect().catch(() => {});
    await waitFor("RowExclusiveLock");
    let coming: Promise<unknown> = Promise.resolve();
    try {
      const { rows } = await admin.query<{ now: string }>("select clock_timestamp()::text as now");
      const reading = readDoors(control, [acme.databaseName], { passingMs: 3_000 });
      // Looked at once by now: what comes to the door from here on was not seen there before.
      await expect
        .poll(
          async () =>
            (
              await admin.query(
                "select 1 from pg_stat_activity where datname = $1 and state = 'idle' and query like '%pg_locks%' and state_change > $2::timestamptz",
                [controlDatabase, rows[0]?.now],
              )
            ).rows,
          { timeout: 20_000, interval: 50 },
        )
        .toHaveLength(1);
      coming = late.query(
        `alter role current_user in database "${acme.databaseName}" set work_mem = '4MB'`,
      );
      await waitFor("AccessShareLock");
      // The server is other test files' too: only who is at this one's door is asked after.
      expect(
        (await reading).filter(({ databases }) => databases.includes(acme.databaseName)),
      ).toEqual([
        {
          role: stands,
          id: await numberOf(stands),
          databases: [acme.databaseName],
          pids: [...there.pids].sort((one, other) => Number(one) - Number(other)),
          endedBy: "superuser",
        },
      ]);
    } finally {
      await admin.query(
        "select pg_cancel_backend(pid) from pg_stat_activity where query like 'create database%' and query like $1",
        [`%console_test_${run}_copy%`],
      );
      expect(await copying).toBe("57014");
      await there.leave();
      await Promise.all([coming, signingIn]);
      await Promise.all([late, copies, signsIn].map((session) => session.end().catch(() => {})));
    }
  });

  it("is no process of the console's at its work, and is a superuser's to end where it is one", async () => {
    const { admin, adminUrlOf, config, control, controlRole } = deployment;
    const { acme } = await twoWorkspaces();
    const sessions: Client[] = [];
    // The setting of another role for each: two sessions that write one wait for each other.
    const standing = async (connectionString: string, application_name: string, of: string) => {
      const session = new Client({ connectionString, application_name });
      session.on("error", () => {});
      sessions.push(session);
      await session.connect();
      const { rows } = await session.query<{ role: string; pid: number }>(
        "select current_user::text as role, pg_backend_pid() as pid",
      );
      await session.query(
        `begin; alter role ${of} in database "${acme.databaseName}" set work_mem = '4MB'`,
      );
      return rows[0];
    };
    await admin.query(`grant pg_signal_backend to "${controlRole}"`);
    try {
      await standing(config.control.url, "console-worker", "current_user");
      const operator = await standing(config.control.url, "psql", `"${acme.databaseName}"`);
      const above = await standing(adminUrlOf("postgres"), "console-worker", "current_user");
      const doors = await readDoors(control, [acme.databaseName], { passingMs: 0 });
      const found = doors
        .filter(({ databases }) => databases.includes(acme.databaseName))
        .map(({ role, pids, endedBy }) => ({ role, pids, endedBy }));
      expect(found).toHaveLength(2);
      expect(found).toEqual(
        expect.arrayContaining([
          { role: controlRole, pids: [operator?.pid], endedBy: "asker" },
          { role: above?.role, pids: [above?.pid], endedBy: "superuser" },
        ]),
      );
    } finally {
      await Promise.all(sessions.map((session) => session.end()));
      await admin.query(`revoke pg_signal_backend from "${controlRole}"`);
    }
  });

  it("is what a rollout, a making and a deletion say that it stopped them", {
    timeout: 3 * MAKING_MS,
  }, async () => {
    const { config, control, make, run } = deployment;
    const row = await make("doorway");
    const reports = `console_test_${run}_doorway`;
    const there = await standsAt(await plainRole(reports), row.databaseName);
    const stands = `; somebody at the server, the role "${reports}", holds or waits for a lock on "${row.databaseName}" (doorway), and whoever connects there may wait for as long as it does; mend it, as a superuser, with: select pg_terminate_backend(pid) from pg_stat_activity where usesysid = ${await numberOf(reports)} and pid in (${there.listed})`;
    const asked = {
      slug: "doorway",
      name: row.name,
      host: row.host,
      administrator: "ada",
    };
    try {
      const log: Record<string, unknown>[] = [];
      const logger = pino(
        { base: undefined, timestamp: false },
        { write: (line: string) => void log.push(JSON.parse(line) as Record<string, unknown>) },
      );
      expect(await rollOutWorkspaces(config, logger)).toEqual({ left: 1 });
      expect(log.find((one) => one.msg === "workspace left behind")).toMatchObject({
        slug: "doorway",
        why: `the database did not take a connection within 15 s${stands}`,
      });

      await setWorkspaceState(control, row.id, "making");
      const stopped = await provisionWorkspace({ config, control, now }, asked);
      expect(stopped).toMatchObject({ outcome: "failed", step: "database" });
      expect("said" in stopped && stopped.said).toMatch(
        /^the workspace's database could not be closed to every role: the database answered 55P03, /,
      );
      expect("said" in stopped && stopped.said.endsWith(stands)).toBe(true);

      const kept = await removeWorkspace(
        { config, control, logger, now, settle: () => Promise.resolve() },
        "doorway",
      );
      expect(kept.refused).toBe(true);
      expect(kept.said).toContain(
        "it stopped at its database: the workspace's database could not be dropped: the database answered 55P03, ",
      );
      expect(kept.said).toContain(`${stands}. Still to go: its database, `);
    } finally {
      await there.leave();
    }
    const logger = pino({ level: "silent" });
    const last = await removeWorkspace(
      { config, control, logger, now, settle: () => Promise.resolve() },
      "doorway",
    );
    expect(last.refused, last.said).toBe(false);
  });
});

describe("a workspace whose role is not let in", () => {
  it("is said so in the server's own words, and of its password only where the server says so", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, config, control } = deployment;
    const { acme } = await twoWorkspaces();
    const keys = openWorkspaceKeys(config, acme);
    const role = `"${acme.databaseName}"`;
    const acmes = `  acme (${acme.databaseName}): its role is not let in to its database`;
    try {
      await admin.query(`alter role ${role} connection limit 0`);
      expect((await checked()).lines).toContain(
        `${acmes}: 53300, too many connections for role ${role}`,
      );
      await admin.query(`alter role ${role} password null`);
      expect((await checked()).lines).toContain(
        `${acmes} with what the control database keeps: 28P01, password authentication failed for user ${role}`,
      );
    } finally {
      const password = decodeURIComponent(new URL(keys?.databaseUrl ?? "").password);
      await makeWorkspaceRole(control, {
        name: acme.databaseName,
        verifier: scramVerifier(password),
        connections: config.control.connectionLimit,
      });
    }
    expect(await checked()).toMatchObject({ refused: false });
  });
});

describe("what another deployment at the server left lent", () => {
  it("is named by that one's check, and is nothing of this one's", async () => {
    const { config } = deployment;
    const { acme } = await twoWorkspaces();
    const role = `"${acme.databaseName}"`;
    const plugin = `${acme.databaseName}_p_club`;
    deployment.dropLater("role", plugin);
    const session = new Client({ connectionString: config.control.url });
    await session.connect();
    try {
      await session.query(`create role "${plugin}" nologin noinherit connection limit 2`);
      await session.query(`grant "${plugin}" to ${role} with inherit true, set true`);
      const [line = ""] = (await checked()).lines.filter((one) => one.includes(plugin));
      expect(line).toContain(
        `: the role ${role} may become its plugin's role "${plugin}": it holds what`,
      );
      const beside = await runWorkspaceAdmin(weak.config, ["workspace", "check"], {
        control: weak.control,
        clock: { now: () => new Date(now.getTime() - 60_000) },
      });
      expect("said" in beside ? beside.said : "").toMatch(/^[0-9]+ (?:workspaces?: each|of what)/);
      expect("said" in beside ? beside.said : "").not.toContain(acme.databaseName);
      await mendBy(line);
      expect(await checked()).toMatchObject({ refused: false });
    } finally {
      await session.query(`drop role if exists "${plugin}"`);
      await session.end();
    }
  });
});

describe("a making that goes on", () => {
  it("name a database that every role may open, whatever its workspace is doing", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, config, control } = deployment;
    const row = await deployment.make("wonka");
    const database = admin.escapeIdentifier(row.databaseName);
    const checked = async (): Promise<[refused: boolean, named: boolean]> => {
      const answered = await runWorkspaceAdmin(config, ["workspace", "check"], { control });
      if (!("said" in answered)) {
        throw new Error("the check said nothing");
      }
      const line = `wonka (${row.databaseName}): its database is open to every role of the server`;
      return [answered.refused, answered.said.includes(line)];
    };
    await admin.query(`grant connect on database ${database} to public`);
    try {
      for (const state of ["making", "active", "suspended", "deleting"] as const) {
        await setWorkspaceState(control, row.id, state);
        // Refused is the exit code trouble has.
        expect([state, ...(await checked())]).toEqual([state, true, true]);
      }
    } finally {
      await admin.query(`revoke connect on database ${database} from public`);
      await setWorkspaceState(control, row.id, "active");
    }
    expect((await checked())[1]).toBe(false);
  });

  it("stops at its last reading while a role is let in where it must not be, and lists the login asked for now alone", {
    timeout: 4 * MAKING_MS,
  }, async () => {
    const { admin, config, control, controlDatabase } = deployment;
    const acme = await findWorkspaceRow(control, { slug: "acme" });
    if (acme === undefined) {
      throw new Error("the first workspace is not there");
    }
    // Stopped at its database first, so that its role is there to be let in elsewhere.
    const drawn = randomBytes(8);
    const name = `cw_${drawn.toString("hex")}`;
    deployment.dropLater("database", name);
    await admin.query(`create database "${name}"`);
    const random = (bytes: number): Buffer => (bytes === 8 ? drawn : randomBytes(bytes));
    const words = (login: string): string[] => [
      "workspace",
      "new",
      "initech",
      login,
      "--host",
      "initech.console.example.com",
    ];
    expect(await runWorkspaceAdmin(config, words("alcie"), { control, random })).toMatchObject({
      refused: true,
      said: expect.stringContaining("it stopped at its database"),
    });
    await admin.query(`drop database "${name}"`);

    // Its role let in at the control database: everything is made, the login is listed, and the
    // last reading stops it.
    await admin.query(`grant connect on database "${controlDatabase}" to "${name}"`);
    expect(await runWorkspaceAdmin(config, words("alcie"), { control })).toEqual({
      refused: true,
      said: `initech is half made, and served to nobody: it stopped at its separation: its role may connect to the control database; mend it with: revoke connect on database "${controlDatabase}" from "${name}". Run the same words again once that is mended`,
    });
    await admin.query(`revoke connect on database "${controlDatabase}" from "${name}"`);
    // Another workspace's role let in at its database, which is there now.
    await admin.query(`grant connect on database "${name}" to "${acme.databaseName}"`);
    expect(await runWorkspaceAdmin(config, words("alcie"), { control })).toEqual({
      refused: true,
      said: `initech is half made, and served to nobody: it stopped at its separation: the role "${acme.databaseName}" may connect to its database; mend it with: revoke connect on database "${name}" from "${acme.databaseName}". Run the same words again once that is mended`,
    });
    await admin.query(`revoke connect on database "${name}" from "${acme.databaseName}"`);
    // And let in at another workspace's: that is the other's breach, whose database lets it in,
    // and it stops no making. The check names the one that is to be mended.
    await admin.query(`grant connect on database "${acme.databaseName}" to "${name}"`);
    expect(await findWorkspaceRow(control, { slug: "initech" })).toMatchObject({
      state: "making",
    });

    // Finished under the login as it was meant: the one of the runs before is listed no more.
    expect(await runWorkspaceAdmin(config, words("alice"), { control })).toEqual({
      refused: false,
      said: "initech is made whole, and answers at initech.console.example.com: alice is let in, and made its administrator at the first sign-in; alcie, listed by a run before, is listed no more",
    });
    const row = await findWorkspaceRow(control, { slug: "initech" });
    const keys = row === undefined ? undefined : openWorkspaceKeys(config, row);
    const board = createDatabase({ connectionString: keys?.databaseUrl ?? "", maxConnections: 1 });
    try {
      const workspace = await ensureWorkspace(board, { name: "unused", now, rename: false });
      expect(await listAdministrators(board, workspace.id)).toEqual({
        people: [],
        waiting: [{ host: "gh", login: "alice" }],
      });
    } finally {
      await board.close();
    }
    // The record says that one was taken away, and names no login.
    const [act] = await listOperatorActs(control);
    expect(act).toMatchObject({
      act: "workspace new",
      workspaceId: row?.id,
      outcome: "done",
      detail: { slug: "initech", resumed: true, administrator: "listed", unlisted: 1 },
    });
    expect(JSON.stringify(act)).not.toMatch(/alcie|alice/);
    const checked = await runWorkspaceAdmin(config, ["workspace", "check"], { control });
    expect(checked).toMatchObject({ refused: true });
    expect(("said" in checked ? checked.said : "").split("\n")).toContain(
      `  acme (${acme.databaseName}): the role of initech (${name}) may connect to its database; mend it with: revoke connect on database "${acme.databaseName}" from "${name}"`,
    );
    await admin.query(`revoke connect on database "${acme.databaseName}" from "${name}"`);
  });

  it("is one making at a time: of two runs of the same words, one makes and the other finds it made", {
    timeout: 2 * MAKING_MS,
  }, async () => {
    const { config, control } = deployment;
    const words = ["workspace", "new", "umbrella", "ada"];
    const hosted = [...words, "--host", "umbrella.console.example.com"];
    const answers = await Promise.all([
      runWorkspaceAdmin(config, hosted, { control }),
      runWorkspaceAdmin(config, hosted, { control }),
    ]);
    expect(answers).toContainEqual({
      refused: false,
      said: "umbrella is made, and answers at umbrella.console.example.com: ada is let in, and made its administrator at the first sign-in",
    });
    expect(answers).toContainEqual({
      refused: true,
      said: "a workspace is called umbrella already, and it is active",
    });
    const row = await findWorkspaceRow(control, { slug: "umbrella" });
    expect(row).toMatchObject({ state: "active" });
    // Said made once, in the record as on the row, and never half made.
    const acts = (await listOperatorActs(control)).filter(
      (act) => act.workspaceId === row?.id || act.detail?.slug === "umbrella",
    );
    expect(acts.map((act) => act.outcome).sort()).toEqual(["done", "refused"]);
  });

  it("gives up where another making holds on for longer than it waits, and says who holds on", async () => {
    const { config, control } = deployment;
    // The lock's own session, spied on as it connects: what it asked of the server is read there.
    const connect = vi.spyOn(Client.prototype, "connect");
    const held = await holdMakingLock(config.control.url, { waitMs: 1000 });
    const session = connect.mock.contexts[0] as Client;
    connect.mockRestore();
    if (!("release" in held)) {
      throw new Error("the lock was not free");
    }
    try {
      // The server lets go of a machine that is gone within a minute of its last word.
      const { rows } = await session.query(
        "select current_setting('tcp_keepalives_idle') as idle, current_setting('tcp_keepalives_interval') as every, current_setting('tcp_keepalives_count') as times",
      );
      expect(rows).toEqual([{ idle: "30", every: "10", times: "3" }]);
      expect(
        await provisionWorkspace(
          { config, control, now, lockWaitMs: 300 },
          {
            slug: "vandelay",
            name: "Vandelay",
            host: "vandelay.console.example.com",
            administrator: "ada",
          },
        ),
      ).toEqual({
        outcome: "refused",
        step: "control",
        said: expect.stringMatching(
          /^another workspace is being made or taken away at this deployment, and was for longer than 0\.3 s: console-admin, process \d+ at the database, there since \d{4}-[^;]+Z; run the same words again once it has ended$/,
        ),
        why: "busy",
      });
      // Nothing was begun, nor was anything asked for looked at: the record has no line of it.
      expect(JSON.stringify(await listOperatorActs(control))).not.toContain("vandelay");
      expect(await findWorkspaceRow(control, { slug: "vandelay" })).toBeUndefined();
    } finally {
      await held.release();
    }
  });

  it("stops where its role was changed under it, and where its lock was lost, and changes nobody another run let in", {
    timeout: 3 * MAKING_MS,
  }, async () => {
    const { admin, config, control, controlDatabase } = deployment;
    const drawn = randomBytes(8);
    const name = `cw_${drawn.toString("hex")}`;
    const random = (bytes: number): Buffer => (bytes === 8 ? drawn : randomBytes(bytes));
    const words = ["workspace", "new", "soylent", "ada", "--host", "soylent.console.example.com"];
    /** Has something happen as the workspace's role first signs in, midway in a making. */
    const midway = async (act: () => Promise<unknown>, run: () => Promise<void>): Promise<void> => {
      const connect = Client.prototype.connect;
      let done = false;
      const spy = vi.spyOn(Client.prototype, "connect").mockImplementation(function (
        this: Client,
        ...told: unknown[]
      ) {
        if (done || this.user !== name) {
          return Reflect.apply(connect, this, told);
        }
        done = true;
        return act().then(() => Reflect.apply(connect, this, told));
      } as typeof connect);
      try {
        await run();
        expect(done).toBe(true);
      } finally {
        spy.mockRestore();
      }
    };

    // Read once more at the end: what was so as the database was made is so no longer.
    const widened = () => admin.query(`alter role "${name}" with createdb`);
    await midway(widened, async () => {
      expect(await runWorkspaceAdmin(config, words, { control, random })).toEqual({
        refused: true,
        said: `soylent is half made, and served to nobody: it stopped at its separation: its role may make databases; mend it with: alter role "${name}" nocreatedb. Run the same words again once that is mended`,
      });
    });

    // The server gave up the session that held the lock, as it does a machine's that slept:
    // another run may have made the workspace meanwhile, so nobody is listed or taken away.
    const listed = async (): Promise<unknown> => {
      const row = await findWorkspaceRow(control, { slug: "soylent" });
      const keys = row === undefined ? undefined : openWorkspaceKeys(config, row);
      const board = createDatabase({
        connectionString: keys?.databaseUrl ?? "",
        maxConnections: 1,
      });
      try {
        const workspace = await ensureWorkspace(board, { name: "unused", now, rename: false });
        return (await listAdministrators(board, workspace.id)).waiting;
      } finally {
        await board.close();
      }
    };
    const other = words.map((word) => (word === "ada" ? "mallory" : word));
    const lost = () =>
      admin.query(
        "select pg_terminate_backend(l.pid) from pg_locks l join pg_database d on d.oid = l.database where l.locktype = 'advisory' and l.objid = 5434004 and d.datname = $1",
        [controlDatabase],
      );
    await midway(lost, async () => {
      expect(await runWorkspaceAdmin(config, other, { control })).toEqual({
        refused: true,
        said: "soylent is half made, and served to nobody: it stopped at its administrator: its connection to the control database was lost, and another run may be making it. Run the same words again once that is mended",
      });
    });
    expect(await listed()).toEqual([{ host: "gh", login: "ada" }]);

    // And where that other run has made it: its own, for whom it was asked to, and said so.
    const registry = new Client({ connectionString: deployment.adminUrlOf(controlDatabase) });
    await registry.connect();
    const said = (state: string) =>
      registry.query("update workspaces set state = $1 where slug = 'soylent'", [state]);
    try {
      await midway(
        async () => {
          await lost();
          await said("active");
        },
        async () => {
          expect(await runWorkspaceAdmin(config, other, { control })).toEqual({
            refused: true,
            said: "another run made soylent meanwhile, and it is active",
          });
        },
      );
      await said("making");
    } finally {
      await registry.end();
    }
    expect(await listed()).toEqual([{ host: "gh", login: "ada" }]);

    expect(await runWorkspaceAdmin(config, words, { control })).toMatchObject({
      refused: false,
      said: expect.stringContaining("soylent is made whole"),
    });
  });
});

describe("a making whose end is not what it looks like", () => {
  it("is said made where the answer to its last statement was lost, and once in the record", {
    timeout: MAKING_MS,
  }, async () => {
    const { config, control } = deployment;
    // Everything reaches the database, and is done there: the one answer lost on the way back is
    // the commit's of the transaction that says the workspace made.
    const query = Client.prototype.query;
    const marking = new WeakSet<Client>();
    let lost = 0;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (
      this: Client,
      ...asked: unknown[]
    ) {
      const [first] = asked;
      const text = String(
        typeof first === "object" && first !== null && "text" in first ? first.text : first,
      );
      const answer: unknown = Reflect.apply(query, this, asked);
      if (text.startsWith('update "workspaces" set "state"')) {
        marking.add(this);
      }
      if (text !== "commit" || !marking.has(this)) {
        return answer;
      }
      lost += 1;
      return Promise.resolve(answer).then(() => {
        throw new Error("Query read timeout");
      });
    } as typeof query);
    try {
      expect(
        await runWorkspaceAdmin(
          config,
          ["workspace", "new", "stark", "ada", "--host", "stark.console.example.com"],
          { control },
        ),
      ).toEqual({
        refused: false,
        said: "stark is made, and answers at stark.console.example.com: ada is let in, and made its administrator at the first sign-in",
      });
    } finally {
      spy.mockRestore();
    }
    expect(lost).toBe(1);
    const row = await findWorkspaceRow(control, { slug: "stark" });
    expect(row).toMatchObject({ state: "active" });
    const acts = (await listOperatorActs(control)).filter((act) => act.workspaceId === row?.id);
    expect(acts.map((act) => act.outcome)).toEqual(["done"]);
  });

  it("stops at a workspace somebody is in, and leaves who administers it to them", {
    timeout: MAKING_MS,
  }, async () => {
    const { config, control } = deployment;
    const row = await findWorkspaceRow(control, { slug: "globex" });
    const keys = row === undefined ? undefined : openWorkspaceKeys(config, row);
    if (row === undefined || keys === undefined) {
      throw new Error("the workspace is not there");
    }
    const board = createDatabase({ connectionString: keys.databaseUrl, maxConnections: 1 });
    const registry = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await registry.connect();
    try {
      const { id } = await ensureWorkspace(board, { name: "unused", now, rename: false });
      const waiting = (await listAdministrators(board, id)).waiting;
      expect(waiting).toHaveLength(1);
      await savePerson(board, {
        workspaceId: id,
        host: "gh",
        account: { hostAccountId: "77", login: "grace", name: undefined, avatarUrl: undefined },
        source: "listed",
        now,
      });
      // A row said half made by hand, over a workspace that people are in.
      await registry.query("update workspaces set state = 'making' where id = $1", [row.id]);
      expect(
        await runWorkspaceAdmin(
          config,
          ["workspace", "new", "globex", "mallory", "--host", row.host, "--name", row.name],
          { control },
        ),
      ).toEqual({
        refused: true,
        said: "globex is half made, and served to nobody: it stopped at its administrator: somebody is in it already, though it was never served: who administers it is not changed by a making. Run the same words again once that is mended",
      });
      expect((await listAdministrators(board, id)).waiting).toEqual(waiting);
    } finally {
      await registry.query("update workspaces set state = 'active' where id = $1", [row.id]);
      await registry.end();
      await board.close();
    }
  });
});

describe("a server the making is refused at", () => {
  it("makes nothing where the control database's role may make no database, and says what a superuser runs", async () => {
    const { config, control, controlRole } = weak;
    const refused = await provisionWorkspace(
      { config, control, now },
      { slug: "acme", name: "Acme", host: "acme.console.example.com", administrator: "ada" },
    );
    expect(refused).toEqual({
      outcome: "refused",
      step: "server",
      said: `the control database's role may not make databases: have a superuser run: alter role "${controlRole}" createdb createrole`,
    });
    expect(await listWorkspaceRows(control)).toEqual([]);
    expect((await listOperatorActs(control))[0]).toMatchObject({
      act: "workspace new",
      outcome: "refused",
      workspaceId: null,
      detail: { slug: "acme", step: "server" },
    });
  });

  it("says a statement the server refused by the server's own code and words, and never by the statement", async () => {
    const { control } = weak;
    const name = `cw_${randomBytes(8).toString("hex")}`;
    weak.dropLater("role", name);
    await makeWorkspaceRole(control, {
      name,
      verifier: scramVerifier(randomBytes(18).toString("base64url")),
      connections: 4,
    });
    const refused: unknown = await makeWorkspaceDatabase(control, name, {
      url: ownerDatabaseUrl(weak.config.control.url, name),
      ownUrl: workspaceDatabaseUrl(weak.config.control.url, name, "never-asked"),
    }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ClusterRefusal);
    expect(refused).toMatchObject({
      sqlState: "42501",
      message:
        "the workspace's database could not be made: the database answered 42501, permission denied to create database",
    });
    // What the ORM throws quotes the statement whole, in its message and so in its stack, and
    // is kept nowhere in what goes on to a log and to an operator's terminal.
    const all = JSON.stringify(
      refused,
      Object.getOwnPropertyNames(refused instanceof Error ? refused : {}),
    );
    expect(all).not.toContain(name);
    expect(all).not.toMatch(/template0|allow_connections|"cause"|"query"/);
  });

  it("makes nothing and migrates nothing where the control database's role is a superuser, and the check names it", async () => {
    const { config, control, controlDatabase } = almighty;
    const words = `the control database's role is a superuser, and what every process of the console holds would be the whole server's: have it sign in as a role that may make roles and databases and no more, which a superuser makes: create role <name> login createrole createdb password '<password>'; alter database "${controlDatabase}" owner to <name>`;
    expect(
      await provisionWorkspace(
        { config, control, now },
        { slug: "acme", name: "Acme", host: "acme.console.example.com", administrator: "ada" },
      ),
    ).toEqual({ outcome: "refused", step: "server", said: words });
    expect(await listWorkspaceRows(control)).toEqual([]);
    expect((await listOperatorActs(control))[0]).toMatchObject({
      act: "workspace new",
      outcome: "refused",
      detail: { slug: "acme", step: "server" },
    });
    const checked = await runWorkspaceAdmin(config, ["workspace", "check"], { control });
    expect(checked).toMatchObject({ refused: true });
    expect(("said" in checked ? checked.said : "").split("\n")).toContain(`  ${words}`);
    // The rollout's first step, before it writes anything: a setting at fault, said as one.
    const migrating = runControlMigrate(config, pino({ level: "silent" })).catch(
      (error: unknown) => error,
    );
    const refused = await migrating;
    expect(refused).toBeInstanceOf(ConfigError);
    expect(refused).toMatchObject({ problems: [`CONTROL_DATABASE_URL: ${words}`] });
  });

  it("makes nothing at a server older than 16, whose catalogue does not say what is asked of a later one", async () => {
    const { admin, config, controlDatabase, controlRole } = weak;
    // This server as an older one looks to whoever asks: its version, and what it keeps of a
    // membership, found before the catalogue's own by the role that asks.
    const session = new Client({ connectionString: weak.adminUrlOf(controlDatabase) });
    await session.connect();
    await session.query(
      `create schema older;
       create function older.current_setting(text) returns text language sql as $$ select case $1 when 'server_version_num' then '150012' else pg_catalog.current_setting($1) end $$;
       create view older.pg_auth_members as select roleid, member, grantor, admin_option from pg_catalog.pg_auth_members;
       grant usage on schema older to public; grant select on older.pg_auth_members to public;
       alter role "${controlRole}" set search_path = older, pg_catalog, public`,
    );
    const control = createControlDatabase({ connectionString: config.control.url });
    const words =
      "the server is older than PostgreSQL 16, and the console's schema needs 18: before 16 a role that may make roles, as the control database's must, may give itself any role of the server";
    try {
      expect(
        await provisionWorkspace(
          { config, control, now },
          { slug: "acme", name: "Acme", host: "acme.console.example.com", administrator: "ada" },
        ),
      ).toEqual({ outcome: "refused", step: "server", said: words });
      expect(await runWorkspaceAdmin(config, ["workspace", "check"], { control })).toEqual({
        refused: true,
        said: `1 of what keeps one workspace from another does not hold:\n  ${words}`,
      });
    } finally {
      await control.close();
      await admin.query(`alter role "${controlRole}" reset search_path`);
      await session.query("drop schema older cascade");
      await session.end();
    }
  });

  it("makes nothing where the control database's role may become a superuser, itself or through another role", async () => {
    const { admin, config, control, controlRole } = weak;
    const above = `console_test_${weak.run}_above`;
    const between = `console_test_${weak.run}_between`;
    weak.dropLater("role", above);
    weak.dropLater("role", between);
    const first = await firstRole(admin);
    const taken = (role: string, member: string): string =>
      `revoke "${role}" from "${member}" granted by "${first}"`;
    // A role the control database's made, as it makes each workspace's: it administers that one,
    // and has to, so that the way through it is closed at its other end.
    const made = `cw_${randomBytes(8).toString("hex")}`;
    weak.dropLater("role", made);
    await admin.query(`create role "${above}" superuser; create role "${between}"`);
    const asControl = new Client({ connectionString: config.control.url });
    await asControl.connect();
    await asControl.query(`create role "${made}"`);
    await asControl.end();
    for (const [grant, ways, mend] of [
      [
        `grant "${above}" to "${controlRole}" with inherit false, set true`,
        [taken(above, controlRole)],
        taken(above, controlRole),
      ],
      [
        `grant "${above}" to "${controlRole}" with admin true, inherit false, set false`,
        [taken(above, controlRole)],
        taken(above, controlRole),
      ],
      ...[taken(between, controlRole), taken(above, between)].map(
        (one): [string, string[], string] => [
          `grant "${above}" to "${between}"; grant "${between}" to "${controlRole}" with inherit true, set false`,
          [taken(between, controlRole), taken(above, between)],
          one,
        ],
      ),
      [`grant "${above}" to "${made}"`, [taken(above, made)], taken(above, made)],
    ] as [string, string[], string][]) {
      await admin.query(grant);
      const words = `the control database's role may become a superuser ("${above}"), and what every process of the console holds would be the whole server's: have a superuser take back one membership of each way there: ${ways.join("; ")}`;
      expect(
        await provisionWorkspace(
          { config, control, now },
          { slug: "acme", name: "Acme", host: "acme.console.example.com", administrator: "ada" },
        ),
        grant,
      ).toEqual({ outcome: "refused", step: "server", said: words });
      const checked = await runWorkspaceAdmin(config, ["workspace", "check"], { control });
      expect(("said" in checked ? checked.said : "").split("\n"), grant).toContain(`  ${words}`);
      await expect(
        runControlMigrate(config, pino({ level: "silent" })),
        grant,
      ).rejects.toMatchObject({ problems: [`CONTROL_DATABASE_URL: ${words}`] });
      await admin.query(mend);
      expect((await readControlServer(control)).superusers, mend).toEqual([]);
    }
  });

  it("makes nothing while the control database is open to every role, and goes on once its owner closed it", {
    timeout: MAKING_MS,
  }, async () => {
    const { admin, config, control, controlRole, controlDatabase } = guest;
    const asked = {
      slug: "acme",
      name: "Acme",
      host: "acme.console.example.com",
      administrator: "ada",
    };
    const refused = await provisionWorkspace({ config, control, now }, asked);
    expect(refused).toEqual({
      outcome: "refused",
      step: "control",
      said: `the control database is open to every role of the server, and its own role may not close it: have its owner run: grant connect on database "${controlDatabase}" to "${controlRole}"; revoke connect on database "${controlDatabase}" from public`,
    });
    expect(await listWorkspaceRows(control)).toEqual([]);
    // The owner's statements, as they were said.
    await admin.query(`grant connect on database "${controlDatabase}" to "${controlRole}"`);
    await admin.query(`revoke connect on database "${controlDatabase}" from public`);
    expect(await provisionWorkspace({ config, control, now }, asked)).toMatchObject({
      outcome: "made",
      workspace: { slug: "acme", state: "active" },
    });
  });
});
