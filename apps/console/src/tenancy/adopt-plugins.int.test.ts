import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pluginPath, restPluginInvocationSchema } from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { systemClock } from "../adapters/system-clock.js";
import { createSecrets } from "../auth/secrets.js";
import { createDatabase } from "../db/client.js";
import { findWorkspaceRow, type WorkspaceRow } from "../db/control/workspaces.js";
import { migrateDatabase } from "../db/migrate.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { Outbound, type OutboundSend } from "../plugins/outbound.js";
import { PluginSqlService, sqlNameOf } from "../plugins/sql.js";
import { apiOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness } from "../testing/harness.js";
import { HOST_START_MS, KIOSK_CONSENT, SLOW, WAIT } from "../testing/kiosks.js";
import { startPlugins } from "../testing/plugin-console.js";
import {
  HOST_ENTRY,
  hostEnvironment,
  KIOSK_PLUGIN_DIR,
  writePluginsDir,
} from "../testing/plugins.js";
import { atWorkspace } from "../testing/workspace-jobs.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { runWorkspacesRole } from "./roles.js";

// The plugins of a single console that is taken in as a workspace (ADR-0370, ADR-0372), end to
// end: a plugin on there keeps something in every place it may, the console is taken in where it
// is, and the workspace's own plugin goes on from all of it, by a role of the workspace's, until
// it is purged there. The plugin is named for this run: a single console's role of a plugin is
// the server's, and other runs use the same one. Needs PostgreSQL and the compiled host.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const logger = pino({ level: "silent" });
const key = `stall${randomBytes(4).toString("hex")}`;
const HOST = "stall.example.org";
/** What the plugin's secret is, which the service outside knows the console's account by. */
const token = randomBytes(18).toString("base64url");
const sent: Parameters<OutboundSend>[0][] = [];
const outbound = {
  resolve: async () => ["93.184.216.34"],
  send: (async (input) => {
    sent.push(input);
    return {
      status: 200,
      headers: { "content-type": "application/json" },
      bytes: new TextEncoder().encode(
        JSON.stringify({ known: input.headers["x-token"] === token }),
      ),
    };
  }) satisfies OutboundSend,
};

/** The packages of both, the console's before and the workspace's after. */
let root: string;
/** The console's own user, which made the plugin's role. */
const single = {
  role: "",
  password: randomBytes(12).toString("base64url"),
  database: "",
  url: "",
  secret: randomBytes(36).toString("base64url"),
};
/** The token of the console's administrator, handed out before it was taken in. */
let bearer: string;
let row: WorkspaceRow;
let serving: Serving | undefined;

/** The kiosk under this run's key. */
async function packaged(): Promise<string> {
  const made = await writePluginsDir(await mkdtemp(join(tmpdir(), "console-plugins-")), [
    { name: `console-plugin-${key}`, dir: KIOSK_PLUGIN_DIR },
  ]);
  const its = join(made, "node_modules", `console-plugin-${key}`);
  for (const file of ["package.json", "console-plugin.json"]) {
    const text = await readFile(join(its, file), "utf8");
    await writeFile(
      join(its, file),
      text
        .replaceAll("console-plugin-kiosk", `console-plugin-${key}`)
        .replace('"key": "kiosk"', `"key": "${key}"`),
    );
  }
  return made;
}

/** A single console with the plugin on, used and stopped. */
async function used(): Promise<void> {
  const { admin, run } = deployment;
  single.role = `console_test_${run}_stall`;
  single.database = `console_test_${run}_stall`;
  // As a console's user that makes its plugins' roles itself.
  await admin.query(
    `create role "${single.role}" with login createrole password '${single.password}'`,
  );
  await admin.query(`create database "${single.database}" owner "${single.role}"`);
  deployment.dropLater("role", single.role);
  deployment.dropLater("role", sqlNameOf(key));
  deployment.dropLater("database", single.database);
  single.url = deployment.urlOf(single.database, single.role, single.password);
  await migrateDatabase(single.url);
  const database = createDatabase({
    connectionString: single.url,
    maxConnections: 4,
    connectTimeoutMs: 30_000,
  });
  const workspace = await ensureWorkspace(database, { name: "Acme", now: new Date() });
  const { plugins } = await startPlugins({
    database,
    workspace,
    root,
    env: process.env,
    clock: systemClock,
    logger,
    with: {
      secrets: createSecrets(single.secret),
      sql: new PluginSqlService({ database, connectionString: single.url, ca: undefined, logger }),
      outbound: new Outbound({ clock: systemClock, logger, ...outbound }),
    },
  });
  const h = createHarness(
    { database, connectionString: single.url, drop: () => Promise.resolve() },
    {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      listed: ["alice"],
      secret: single.secret,
      plugins,
    },
  );
  try {
    const { send, tokenOf } = apiOf(h);
    const alice = await h.signIn("alice");
    bearer = await tokenOf(alice, "test");
    const done = async (answer: Promise<Response>) => {
      const response = await answer;
      expect(response.ok, await response.clone().text()).toBe(true);
      return response;
    };
    await done(
      send(alice, "POST", pluginPath(key, "enable"), {
        consent: KIOSK_CONSENT,
        board: null,
        projects: "all",
        settings: { sign: "The old stall" },
      }),
    );
    await done(send(alice, "PUT", pluginPath(key, "secrets", "token"), { value: token }));
    for (const argv of [["keep", "from before"], ["visit", "nell"], ["ask"]]) {
      await done(send(alice, "POST", pluginPath(key, "invoke"), { argv }));
    }
  } finally {
    await plugins.stop();
    await h.close();
    await database.close();
  }
}

const ask = (method: string, path: string, body?: unknown) => {
  if (serving === undefined) {
    throw new Error("nothing serves the workspace");
  }
  return serving.ask(HOST, path, {
    method,
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
};
const dataOf = async (...argv: readonly string[]): Promise<unknown> => {
  const answered = await ask("POST", pluginPath(key, "invoke"), { argv });
  expect(answered.status, answered.text).toBe(200);
  return restPluginInvocationSchema.parse(answered.json()).data;
};
/** The roles of the server that are the plugin's, in the console before or in the workspace. */
const rolesOf = async (): Promise<readonly string[]> =>
  (
    await deployment.admin.query<{ name: string }>(
      "select rolname::text as name from pg_roles where rolname like $1 order by 1",
      [`%${key}`],
    )
  ).rows.map(({ name }) => name);

beforeAll(async () => {
  root = await packaged();
  await used();
  const { admin, controlRole } = deployment;
  await admin.query(`grant "${single.role}" to "${controlRole}" with inherit true, set false`);
  const adopt = async () => {
    const answered = await runWorkspacesRole(
      deployment.configWith({ ADOPT_DATABASE_URL: single.url, ADOPT_AUTH_SECRET: single.secret }),
      logger,
      "admin",
      ["workspace", "adopt", "stall", "--host", HOST],
    );
    if (!("said" in answered)) {
      throw new Error("the command's words were not read");
    }
    return answered;
  };
  // A console that made its plugins' roles itself may make roles, which no adoption opens it by:
  // what the refusal says is run, and it is taken in.
  const plain = `alter role "${single.role}" nocreaterole`;
  const beyond = await adopt();
  expect(beyond.refused, beyond.said).toBe(true);
  expect(beyond.said).toContain(`Have the server's first user run: ${plain};`);
  await admin.query(plain);
  const taken = await adopt();
  expect(taken.refused, taken.said).toBe(false);
  // Which role is left with nothing is told: whether anything else is its own is not known here.
  expect(taken.said).toMatch(
    new RegExp(`the roles? .*"${sqlNameOf(key)}".* nothing in it any longer: drop`),
  );
  await admin.query(`revoke "${single.role}" from "${controlRole}"`);
  const found = await findWorkspaceRow(deployment.control, { slug: "stall" });
  if (found === undefined) {
    throw new Error("the console is no workspace");
  }
  row = found;
  serving = await serveWorkspaces(
    deployment.configWith({
      ...hostEnvironment(process.env),
      PLUGINS_DIR: root,
      WORKER_IN_PROCESS: "true",
      SHUTDOWN_GRACE_SECONDS: "5",
    }),
    {
      plugins: { hostEntry: HOST_ENTRY, startMs: HOST_START_MS, outbound, scheduleEveryMs: 2_000 },
    },
  );
  await vi.waitFor(
    async () => expect((await serving?.ask("probe", "/readyz"))?.status).toBe(200),
    WAIT,
  );
}, 300_000);

afterAll(async () => {
  await serving?.stop();
  if (root !== undefined) {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);

it("goes on with everything it kept, as a role of the workspace's own", SLOW, async () => {
  expect(await dataOf("notes")).toEqual({ kept: ["The old stall: from before"] });
  // What stands in its schema was the console's user's, and then the workspace's: read and
  // written by the plugin's new role, the number its table draws among it.
  const role = `${row.databaseName}_p_${key}`;
  expect(await dataOf("visit", "stan")).toEqual({ visits: ["nell", "stan"], role });
  // What was sealed under the console's secret opens under the workspace's.
  sent.length = 0;
  expect(await dataOf("ask")).toEqual({ known: true });
  expect(sent).toHaveLength(1);
  expect(await dataOf("keep", "from after")).toMatchObject({
    kept: ["The old stall: from before", "The old stall: from after"],
  });
});

it("leaves the console's own role of the plugin with nothing, and no way in", SLOW, async () => {
  const before = sqlNameOf(key);
  expect(await rolesOf()).toEqual([`${row.databaseName}_p_${key}`, before].sort());
  const { rows } = await deployment.admin.query(
    "select has_database_privilege($1, $2, 'connect') as enters",
    [before, row.databaseName],
  );
  expect(rows).toEqual([{ enters: false }]);
  expect(
    await atWorkspace(
      deployment,
      row,
      async (session) =>
        (
          await session.query(
            "select 1 from pg_shdepend d join pg_roles r on r.oid = d.refobjid where r.rolname = $1 and d.dbid = (select oid from pg_database where datname = current_database())",
            [before],
          )
        ).rows,
    ),
  ).toEqual([]);
});

it("is purged as any other, with nothing left of its role or its schema", SLOW, async () => {
  expect((await ask("POST", pluginPath(key, "disable"))).status).toBe(200);
  const purged = await ask("POST", pluginPath(key, "purge"), { confirm: key });
  expect(purged.status, purged.text).toBe(204);
  expect(await rolesOf()).toEqual([sqlNameOf(key)]);
  const schemas = await atWorkspace(
    deployment,
    row,
    async (session) =>
      (await session.query("select 1 from pg_namespace where nspname = $1", [sqlNameOf(key)])).rows,
  );
  expect(schemas).toEqual([]);
});
