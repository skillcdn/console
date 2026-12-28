import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll } from "vitest";
import { holdsWorkspaces, loadDeployment, type WorkspacesConfig } from "../config/config.js";
import { type ControlDatabase, createControlDatabase } from "../db/control/client.js";
import { writeSchemaTarget } from "../db/control/meta.js";
import { migrateControlDatabase } from "../db/control/migrate.js";
import { listWorkspaceRows, type WorkspaceRow } from "../db/control/workspaces.js";
import { latestMigration } from "../db/migrate.js";
import { DEV_DATABASE_URL, dropDatabase } from "../db/testing.js";
import { type NewWorkspace, provisionWorkspace, wordsOf } from "../tenancy/provision.js";
import { lazily } from "./api.js";

// Test support: a deployment that holds several workspaces (ADR-0363), on a control database of
// the test file's own at the tests' server, under a role of its own that is no superuser, as a
// managed database's is none. Roles are the server's: every one made here is named for this run
// or drawn at random, and taken away at the end with its database. Not compiled.

/**
 * How long the hook that makes a deployment may take: its control database, and each workspace
 * it is asked for. A making runs every migration of the board, seconds each alone and several
 * times that at a server every other test file is loading, so the hook is given a minute a
 * workspace beside its own, and never the one bound every hook has.
 */
const SETUP_MS = 60_000;
const MAKING_MS = 60_000;

export interface DeploymentOptions {
  /** Whether the control database's role may make databases and roles: both, unless said. */
  readonly createdb?: boolean | undefined;
  readonly createrole?: boolean | undefined;
  /** Whether it is a superuser of the server, which no control database's role may be: it is none, unless said. */
  readonly superuser?: boolean | undefined;
  /** Whether it owns the control database, which lets it close it to the other roles: it does, unless said. */
  readonly owner?: boolean | undefined;
  /** Whether the control database holds its schema before the first test: it does, unless said. */
  readonly migrated?: boolean | undefined;
  /** Settings beside the ones made here, as the environment gives them. */
  readonly environment?: Readonly<Record<string, string>> | undefined;
}

export interface Deployment {
  /** What every role and database this file makes by name carries, so that no other file meets it. */
  readonly run: string;
  /** A session of the server's superuser at its maintenance database: for what only a test does. */
  readonly admin: Client;
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly controlRole: string;
  readonly controlDatabase: string;
  /** The workspaces `workspacesOf` made, in the order asked. */
  readonly workspaces: readonly WorkspaceRow[];
  /** The address of a database of the server, signed in as a role. */
  urlOf(database: string, role: string, password: string): string;
  /** The address of a database, signed in as the server's superuser. */
  adminUrlOf(database: string): string;
  /** The configuration again, with other settings: another secret, a pattern for hosts. */
  configWith(environment: Readonly<Record<string, string>>): WorkspacesConfig;
  /** Makes a workspace as the operator's word does: called `slug`, at `<slug>.console.example.com`, administered by `ada`. */
  make(slug: string, over?: Partial<NewWorkspace>): Promise<WorkspaceRow>;
  /** Names what a test made at the server itself, to be taken away at the end. */
  dropLater(kind: "role" | "database", name: string): void;
}

/**
 * A deployment for a test file: its control database and role made before the first test, and
 * everything of it taken away after the last, every workspace's role and database with it. `url`
 * is TEST_DATABASE_URL, the tests' own server when it is not set; it names a superuser.
 */
export function deploymentOf(url: string | undefined, options: DeploymentOptions = {}): Deployment {
  return workspacesOf(url, [], options);
}

/**
 * Runs a step again where the server took longer to answer than a connection waits, which one
 * that has other work does now and then. Each step given here may be run twice: a migration, a
 * value written over itself, and a making, which the same words finish as an operator's do. A
 * connection that was not made in time has carried nothing, so one statement of its own may be too.
 */
export async function answered<T>(step: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await step();
    } catch (error) {
      if (tries === 4 || !LATE.test(wordsOf(error))) {
        throw error;
      }
    }
  }
}
const LATE = /connection timeout|timeout exceeded when trying to connect/;

/** A deployment with workspaces made before the first test, one for each short name. */
export function workspacesOf(
  url: string | undefined,
  slugs: readonly string[],
  options: DeploymentOptions = {},
): Deployment {
  const adminUrl = url ?? DEV_DATABASE_URL;
  const run = randomBytes(4).toString("hex");
  const controlRole = `console_test_${run}_control`;
  const controlDatabase = `console_test_${run}_control`;
  const password = randomBytes(18).toString("base64url");
  const laterRoles: string[] = [];
  const laterDatabases: string[] = [];
  let deployment: Deployment | undefined;
  let admin: Client | undefined;
  let control: ControlDatabase | undefined;

  const urlOf = (database: string, role: string, secret: string): string => {
    const address = new URL(adminUrl);
    address.pathname = `/${database}`;
    address.username = role;
    address.password = secret;
    return address.href;
  };
  const adminUrlOf = (database: string): string => {
    const address = new URL(adminUrl);
    address.pathname = `/${database}`;
    return address.href;
  };

  const setUp = async (): Promise<void> => {
    const session = new Client({ connectionString: adminUrl });
    try {
      await session.connect();
    } catch (error) {
      throw new Error(
        "integration tests need PostgreSQL: run `docker compose -f deploy/compose.dev.yaml up -d`, or point TEST_DATABASE_URL at a server",
        { cause: error },
      );
    }
    admin = session;
    const name = (identifier: string): string => session.escapeIdentifier(identifier);
    await session.query(
      `create role ${name(controlRole)} with login ${options.createdb === false ? "nocreatedb" : "createdb"} ${
        options.createrole === false ? "nocreaterole" : "createrole"
      } ${options.superuser === true ? "superuser" : "nosuperuser"} password ${session.escapeLiteral(password)}`,
    );
    await session.query(
      options.owner === false
        ? `create database ${name(controlDatabase)}`
        : `create database ${name(controlDatabase)} owner ${name(controlRole)}`,
    );
    const controlUrl = urlOf(controlDatabase, controlRole, password);
    if (options.migrated !== false) {
      if (options.owner === false) {
        // Another role's database: its owner makes the schema, and hands the role what it works with.
        await answered(() => migrateControlDatabase(adminUrlOf(controlDatabase)));
        const owner = new Client({ connectionString: adminUrlOf(controlDatabase) });
        await owner.connect();
        try {
          await owner.query(`grant usage on schema drizzle to ${name(controlRole)}`);
          await owner.query(`grant select on all tables in schema drizzle to ${name(controlRole)}`);
          await owner.query(
            `grant select, insert, update, delete on all tables in schema public to ${name(controlRole)}`,
          );
        } finally {
          await owner.end();
        }
      } else {
        await answered(() => migrateControlDatabase(controlUrl));
      }
    }
    const environment = {
      CONTROL_DATABASE_URL: controlUrl,
      PUBLIC_URL: "https://console.example.com",
      AUTH_SECRET: randomBytes(36).toString("base64url"),
      GITHUB_CLIENT_ID: "fixture-client",
      GITHUB_CLIENT_SECRET: randomBytes(18).toString("base64url"),
      ...options.environment,
    };
    const configWith = (more: Readonly<Record<string, string>>): WorkspacesConfig => {
      const loaded = loadDeployment({ ...environment, ...more });
      if (!holdsWorkspaces(loaded)) {
        throw new Error("the test's configuration names no control database");
      }
      return loaded;
    };
    const config = configWith({});
    const pool = createControlDatabase({
      connectionString: controlUrl,
      // As long as a server that every other file is loading may take to let it in.
      connectTimeoutMs: 30_000,
    });
    control = pool;
    if (options.migrated !== false) {
      // As `migrate` leaves it: the version this build brings every workspace to, without which
      // none is made (ADR-0369).
      await answered(() => writeSchemaTarget(pool, latestMigration()?.tag ?? "none", new Date()));
    }
    const made: WorkspaceRow[] = [];
    const make = (slug: string, over: Partial<NewWorkspace> = {}): Promise<WorkspaceRow> =>
      answered(async () => {
        const provisioned = await provisionWorkspace(
          { config, control: pool, now: new Date() },
          {
            slug,
            name: slug,
            host: `${slug}.console.example.com`,
            administrator: "ada",
            ...over,
          },
        );
        if (provisioned.outcome !== "made") {
          throw new Error(
            `the workspace ${slug} was not made: ${provisioned.step}: ${provisioned.said}`,
          );
        }
        return provisioned.workspace;
      });
    deployment = {
      run,
      admin: session,
      config,
      control: pool,
      controlRole,
      controlDatabase,
      workspaces: made,
      urlOf,
      adminUrlOf,
      configWith,
      make,
      dropLater: (kind, later) => {
        (kind === "role" ? laterRoles : laterDatabases).push(later);
      },
    };
    for (const slug of slugs) {
      made.push(await make(slug));
    }
  };
  beforeAll(setUp, SETUP_MS + slugs.length * MAKING_MS);

  afterAll(async () => {
    if (admin === undefined) {
      return;
    }
    const session = admin;
    const name = (identifier: string): string => session.escapeIdentifier(identifier);
    // What the registry names is what provisioning made, whatever a test asked for.
    let names: string[] = [];
    try {
      const { rows } = await session.query<{ one: number }>(
        "select 1 as one from pg_database where datname = $1",
        [controlDatabase],
      );
      if (rows.length > 0 && control !== undefined && options.migrated !== false) {
        const registry = control;
        names = (await answered(() => listWorkspaceRows(registry))).map((row) => row.databaseName);
      }
    } catch {
      // A control database a test took away or closed: its workspaces are named by the test.
    }
    await control?.close();
    // Databases first: what a role holds on one goes with it, and a role that holds nothing goes.
    for (const database of [...laterDatabases, ...names, controlDatabase]) {
      await dropDatabase(session, database);
    }
    // The plugins' roles of each workspace (ADR-0372) are named after it: found by search, as
    // the taking away of a workspace finds them.
    const { rows: ofPlugins } = await session.query<{ name: string }>(
      "select rolname as name from pg_roles where rolname ~ '^cw_[0-9a-f]{16}_p_' and left(rolname, 19) = any($1)",
      [names],
    );
    for (const role of [
      ...laterRoles,
      ...ofPlugins.map((row) => row.name),
      ...names,
      controlRole,
    ]) {
      await session.query(`drop role if exists ${name(role)}`);
    }
    await session.end();
  });

  return lazily(() => deployment);
}
