import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import {
  pluginPath,
  projectPath,
  REST_ROUTES,
  restPluginFileHandleSchema,
  restPluginInvocationSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CONNECT_MS } from "../db/client.js";
import { setWorkspaceState, type WorkspaceRow } from "../db/control/workspaces.js";
import { NOTICES_AFTER_START_MS } from "../plugins/notices.js";
import type { OutboundSend } from "../plugins/outbound.js";
import { connections } from "../testing/connections.js";
import {
  HOST_ENTRY,
  hostEnvironment,
  hostsUp,
  KIOSK_PLUGIN_DIR,
  writePluginsDir,
} from "../testing/plugins.js";
import { atWorkspace } from "../testing/workspace-jobs.js";
import { tokenIn } from "../testing/workspace-people.js";
import { answered, workspacesOf } from "../testing/workspaces.js";
import { type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { removeWorkspace } from "./removal.js";
import { rollOutWorkspaces } from "./rollout.js";

// One plugin on in two workspaces of a deployment (ADR-0372), through the whole of it: the api
// that serves both and does the worker's work, each workspace's own database, and hosts of their
// own. What the one is told, keeps, sends and does is read back in it and looked for in the
// other. The plugin (`fixtures/plugin-kiosk`) keeps something in every place a plugin may.
// Needs PostgreSQL and the compiled host.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["north", "south"]);
/** Two workspaces' hosts, jobs and databases on a machine that has other work. */
const SLOW = { timeout: 300_000 };
const WAIT = { timeout: 120_000, interval: 200 };
const CONSENT = [
  "board:read",
  "endpoints",
  "events:console",
  "files",
  "jobs",
  "outbound:api.example.test",
  "storage:sql",
];
/** A host is up in a moment, and in half a minute on a machine that runs forty others' tests. */
const HOST_START_MS = 60_000;
/** A deployment with room for three hosts: two workspaces' of one plugin, in the api and in its jobs. */
const HOSTS_AT_MOST = 3;

interface Side {
  readonly row: WorkspaceRow;
  /** The token of the workspace's administrator, which is this workspace's alone. */
  readonly bearer: string;
  /** What the plugin's secret is here. */
  readonly secret: string;
  readonly sign: string;
}

let root: string;
let north: Side;
let south: Side;
let serving: Serving;
/** What the service outside was sent, in order. */
const sent: Parameters<OutboundSend>[0][] = [];
/** How far ahead of the machine the clock of the jobs stands. */
let ahead = 0;

const environment = () => ({
  ...hostEnvironment(process.env),
  PLUGINS_DIR: root,
  WORKSPACES_PLUGIN_HOSTS_AT_MOST: String(HOSTS_AT_MOST),
  SHUTDOWN_GRACE_SECONDS: "5",
});
const outbound = {
  resolve: async () => ["93.184.216.34"],
  send: (async (input) => {
    sent.push(input);
    return {
      status: 200,
      headers: { "content-type": "application/json" },
      // A service that tells its accounts apart, and names whose the request was.
      bytes: new TextEncoder().encode(
        JSON.stringify({
          account: createHmac("sha256", "accounts")
            .update(input.headers["x-token"] ?? "")
            .digest("hex")
            .slice(0, 12),
        }),
      ),
    };
  }) satisfies OutboundSend,
};
const accountOf = (side: Side): string =>
  createHmac("sha256", "accounts").update(side.secret).digest("hex").slice(0, 12);

/** Asks a workspace's console as its administrator, or as nobody. */
const ask = (
  side: Side,
  method: string,
  path: string,
  body?: unknown,
  headers: Readonly<Record<string, string>> = { authorization: `Bearer ${side.bearer}` },
) =>
  serving.ask(side.row.host, path, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const run = (side: Side, argv: readonly string[], more: Record<string, unknown> = {}) =>
  ask(side, "POST", pluginPath("kiosk", "invoke"), { argv, ...more });
/** What a command that went well answered with. */
async function dataOf<T>(side: Side, argv: readonly string[], more?: Record<string, unknown>) {
  const answered = await run(side, argv, more);
  expect(answered.status, answered.text).toBe(200);
  return restPluginInvocationSchema.parse(answered.json()).data as T;
}
const notesOf = async (side: Side): Promise<readonly string[]> =>
  (await dataOf<{ kept: string[] }>(side, ["notes"])).kept;

/** Runs a statement at a workspace's database as the server's superuser. */
const at = async <T extends Record<string, unknown>>(
  side: Side,
  statement: string,
  values: readonly unknown[] = [],
): Promise<T[]> =>
  atWorkspace(
    deployment,
    side.row,
    async (session) => (await session.query<T>(statement, [...values])).rows,
  );
/** The sessions of the server that hold a workspace's plugin's role. */
const pluginSessions = async (side: Side): Promise<number> => {
  const { rows } = await deployment.admin.query<{ n: number }>(
    "select count(*)::int as n from pg_stat_activity where usename like $1",
    [`${side.row.databaseName}\\_p\\_%`],
  );
  return rows[0]?.n ?? -1;
};

/** The roles the server has of a workspace, its own and its plugins'. */
const rolesOf = async (side: Side): Promise<readonly string[]> => {
  const { rows } = await deployment.admin.query<{ name: string }>(
    "select rolname::text as name from pg_roles where starts_with(rolname, $1) order by 1",
    [side.row.databaseName],
  );
  return rows.map((row) => row.name);
};

const serve = (worker: Parameters<typeof serveWorkspaces>[1] = {}): Promise<Serving> =>
  serveWorkspaces(deployment.configWith({ ...environment(), WORKER_IN_PROCESS: "true" }), {
    plugins: { hostEntry: HOST_ENTRY, startMs: HOST_START_MS, outbound },
    ...worker,
  });
const ready = () =>
  vi.waitFor(async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200), WAIT);

/** What the process says of a workspace it does not serve, but that the server was late to answer. */
const unserved = (): readonly unknown[] =>
  serving.lines.filter(
    ({ msg }) =>
      String(msg).startsWith("a workspace is not served") &&
      msg !== "a workspace is not served: its database did not answer",
  );

beforeAll(async () => {
  root = await writePluginsDir(await mkdtemp(join(tmpdir(), "console-plugins-")), [
    { name: "console-plugin-kiosk", dir: KIOSK_PLUGIN_DIR },
  ]);
  const [first, second] = deployment.workspaces as [WorkspaceRow, WorkspaceRow];
  const sideOf = async (row: WorkspaceRow, sign: string): Promise<Side> => ({
    row,
    sign,
    bearer: await tokenIn(deployment, row),
    secret: randomBytes(18).toString("base64url"),
  });
  north = await sideOf(first, "North's kiosk");
  south = await sideOf(second, "South's kiosk");
  // Nobody is ever in use as the jobs see it, so that every pass is a quiet workspace's.
  serving = await serve({
    worker: {
      awakeForMs: 0,
      quietPassEveryMs: 3_000,
      clock: { now: () => new Date(Date.now() + ahead) },
    },
  });
  await ready();
  for (const side of [north, south]) {
    const enabled = await ask(side, "POST", pluginPath("kiosk", "enable"), {
      consent: CONSENT,
      board: null,
      projects: "all",
      settings: { sign: side.sign },
    });
    expect(enabled.status, enabled.text).toBe(200);
    const sealed = await ask(side, "PUT", pluginPath("kiosk", "secrets", "token"), {
      value: side.secret,
    });
    expect(sealed.status, sealed.text).toBe(204);
  }
}, 240_000);

afterAll(async () => {
  await serving?.stop();
  await rm(root, { recursive: true, force: true });
}, 60_000);

describe("one plugin on in two workspaces", () => {
  it(
    "is each workspace's own: its settings, its records, its schema and its files",
    SLOW,
    async () => {
      expect((await dataOf<{ kept: string[] }>(north, ["keep", "from the north"])).kept).toEqual([
        "North's kiosk: from the north",
      ]);
      expect((await dataOf<{ kept: string[] }>(south, ["keep", "from the south"])).kept).toEqual([
        "South's kiosk: from the south",
      ]);
      expect(await notesOf(north)).toEqual(["North's kiosk: from the north"]);

      // Its schema, through a role of its own at its own database.
      expect(await dataOf(north, ["visit", "nora"])).toEqual({
        visits: ["nora"],
        role: `${north.row.databaseName}_p_kiosk`,
      });
      expect(await dataOf(south, ["visit", "sami"])).toEqual({
        visits: ["sami"],
        role: `${south.row.databaseName}_p_kiosk`,
      });

      // A file kept with a record: at the other's address it is nothing.
      const boundary = "kiosk-boundary";
      const uploaded = await serving.ask(north.row.host, pluginPath("kiosk", "files"), {
        method: "POST",
        headers: {
          authorization: `Bearer ${north.bearer}`,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        body: `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="plan.txt"\r\ncontent-type: text/plain\r\n\r\nthe north's plan\r\n--${boundary}--\r\n`,
      });
      expect(uploaded.status, uploaded.text).toBe(201);
      const { handle } = restPluginFileHandleSchema.parse(uploaded.json());
      const taken = await run(south, ["keep", "not mine"], { files: [handle] });
      expect(taken.status, taken.text).toBe(400);
      const { file } = await dataOf<{ file: string }>(north, ["keep", "with a plan"], {
        files: [handle],
      });
      const path = pluginPath("kiosk", "files", file);
      const read = await ask(north, "GET", path);
      expect([read.status, read.text]).toEqual([200, "the north's plan"]);
      expect((await ask(south, "GET", path)).status).toBe(404);
    },
  );

  it(
    "asks a service outside with its own secret, and answers a webhook signed with it",
    SLOW,
    async () => {
      sent.length = 0;
      const [mine, theirs] = await Promise.all([dataOf(north, ["ask"]), dataOf(south, ["ask"])]);
      expect(mine).toEqual({ account: accountOf(north) });
      expect(theirs).toEqual({ account: accountOf(south) });
      expect(sent.map((request) => request.headers["x-token"]).sort()).toEqual(
        [north.secret, south.secret].sort(),
      );

      const body = JSON.stringify({ event: "opened" });
      const signature = createHmac("sha256", north.secret).update(body).digest("hex");
      const hook = (side: Side) =>
        serving.ask(side.row.host, pluginPath("kiosk", "x", "inbound"), {
          method: "POST",
          headers: { "content-type": "application/json", "x-signature": signature },
          body,
        });
      const accepted = await hook(north);
      expect([accepted.status, accepted.json()]).toEqual([202, { sign: north.sign }]);
      expect((await hook(south)).status).toBe(401);
    },
  );

  it(
    "frames its pages at each workspace's own address, for that workspace's own pages",
    SLOW,
    async () => {
      const path = `${pluginPath("kiosk", "frame")}?page=counter`;
      for (const [side, other] of [
        [north, south],
        [south, north],
      ] as const) {
        const own = `https://${side.row.host}`;
        const framed = await ask(side, "GET", path, undefined, { referer: `${own}/plugins/kiosk` });
        expect(framed.status, framed.text).toBe(200);
        expect(framed.text).toContain(`src="${own}${pluginPath("kiosk")}/web/`);
        expect(framed.headers["content-security-policy"]).toContain(`frame-ancestors ${own};`);
        expect(framed.text).not.toContain(other.row.host);
        const elsewhere = { referer: `https://${other.row.host}/plugins/kiosk` };
        expect((await ask(side, "GET", path, undefined, elsewhere)).status).toBe(404);
      }
    },
  );

  it(
    "has its hooks, its jobs and its notices in a workspace nobody uses, each for its own",
    SLOW,
    async () => {
      const project = await ask(north, "POST", REST_ROUTES.projects, { key: "ops", name: "Ops" });
      expect(project.status, project.text).toBe(201);
      // Told of nothing from before it was on: its place in the feed is where the first pass found it.
      for (const side of [north, south]) {
        await vi.waitFor(async () => {
          const rows = await at(side, "select 1 from plugin_cursors where plugin_key = 'kiosk'");
          expect(rows).toHaveLength(1);
          expect(
            await at(side, "select 1 from plugin_jobs where next_at is not null"),
          ).toHaveLength(1);
        }, WAIT);
      }
      const task = await ask(north, "POST", projectPath("ops", "tasks"), {
        title: "Open the door",
      });
      expect(task.status, task.text).toBe(201);
      await at(north, "update plugin_jobs set next_at = now() - interval '1 second'");
      await dataOf(north, ["open"]);
      const told = (side: Side) =>
        at(side, "select 1 from plugin_notices where notice = 'opening' and told_at is not null");

      await vi.waitFor(async () => {
        expect(await notesOf(north)).toEqual(
          expect.arrayContaining(["heard: Open the door", `worked: ${north.sign}`]),
        );
      }, WAIT);
      // A process tells of notices from three minutes after its start, whoever it tells.
      expect(await told(north)).toHaveLength(0);
      ahead = NOTICES_AFTER_START_MS;
      await vi.waitFor(async () => expect(await told(north)).toHaveLength(1), WAIT);

      expect(await notesOf(south)).toEqual(["South's kiosk: from the south"]);
      expect(await told(south)).toHaveLength(0);
      const [job] = await at<{ outcome: string }>(
        north,
        "select last_outcome as outcome from plugin_jobs where name = 'count'",
      );
      expect(job?.outcome).toBe("ok");
    },
  );

  it(
    "costs another workspace nothing where it floods the console or ends its host",
    SLOW,
    async () => {
      const timed = async (side: Side): Promise<number> => {
        const began = performance.now();
        expect((await run(side, ["notes"])).status).toBe(200);
        return performance.now() - began;
      };
      await timed(south);
      const alone = Math.max(await timed(south), await timed(south), await timed(south));
      // Four calls that each ask for its notes three hundred times, over the pool of one workspace.
      let flooding = true;
      const floods = Promise.all(
        Array.from({ length: 4 }, () => run(north, ["flood", "--times", "300"])),
      ).finally(() => {
        flooding = false;
      });
      const beside: number[] = [];
      let mostConnections = 0;
      while (flooding) {
        beside.push(await timed(south));
        const { rows } = await deployment.admin.query<{ n: number }>(
          "select count(*)::int as n from pg_stat_activity where datname = $1 and application_name = 'console-api'",
          [north.row.databaseName],
        );
        mostConnections = Math.max(mostConnections, rows[0]?.n ?? 0);
      }
      for (const flooded of await floods) {
        // Answered, or ended with the time a call has, and the others in its thread with it.
        expect([200, 503, 504]).toContain(flooded.status);
      }
      // The flood stays in its own workspace's pool, and nobody else's call waits for it: a call
      // that did would take as long as the flood.
      expect(mostConnections).toBeLessThanOrEqual(deployment.config.control.poolMax);
      expect(beside.length).toBeGreaterThan(0);
      expect(Math.min(...beside)).toBeLessThan(Math.max(1_000, alone * 5));

      // It ends its own host: its next calls are refused for a moment, the other's go on.
      await run(north, ["crash"]);
      await vi.waitFor(
        () =>
          expect(serving.lines).toContainEqual(
            expect.objectContaining({
              msg: "the plugin's host ended; the plugin is unavailable until it is back",
              workspace: north.row.id,
            }),
          ),
        WAIT,
      );
      expect(await notesOf(south)).toEqual(["South's kiosk: from the south"]);
      await vi.waitFor(async () => expect((await run(north, ["notes"])).status).toBe(200), WAIT);
      expect(await hostsUp()).toBeLessThanOrEqual(HOSTS_AT_MOST);
    },
  );

  it("is turned off in one and goes on in the other", SLOW, async () => {
    const off = await ask(north, "POST", pluginPath("kiosk", "disable"));
    expect(off.status, off.text).toBe(200);
    const refused = await run(north, ["notes"]);
    expect([refused.status, refused.json()]).toMatchObject([
      409,
      { error: { code: "plugin.disabled" } },
    ]);
    expect(await notesOf(south)).toEqual(["South's kiosk: from the south"]);
    expect(await dataOf(south, ["visit", "sara"])).toMatchObject({ visits: ["sami", "sara"] });
    const on = await ask(north, "POST", pluginPath("kiosk", "enable"), {
      consent: CONSENT,
      board: null,
      projects: "all",
    });
    expect(on.status, on.text).toBe(200);
    expect(await dataOf(north, ["visit", "nils"])).toMatchObject({ visits: ["nora", "nils"] });
  });

  it("has its records upgraded by a rollout, a workspace's failure its own", SLOW, async () => {
    await serving.stop();
    expect(await hostsUp()).toBe(0);
    // Both as an image with the plugin's first version left them, one with a note no upgrade reads.
    const words = [
      [north, "refuse the upgrade"],
      [south, "from the south"],
    ] as const;
    const lines: Record<string, unknown>[] = [];
    const logger = pino(
      { level: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    );
    // From the same start again where the server was late to a workspace, and for nothing else.
    const opened: ReturnType<typeof connections>[number][] = [];
    const outcome = await answered(async () => {
      for (const [side, said] of words) {
        await at(side, "update plugin_installs set version = '0.0.0', data_version = 1");
        await at(side, "delete from plugin_records where data->>'how' in ('heard', 'worked')");
        await at(
          side,
          `update plugin_records set data = jsonb_set(data, '{words}', '${JSON.stringify(said)}')`,
        );
      }
      lines.length = 0;
      const asked = connections();
      const rolled = await rollOutWorkspaces(deployment.configWith(environment()), logger, {
        plugins: { hostEntry: HOST_ENTRY, startMs: HOST_START_MS },
      }).finally(() => vi.restoreAllMocks());
      opened.push(...asked);
      const behind = lines.find((line) => line.msg === "workspace left behind");
      if (behind !== undefined) {
        throw new Error(String(behind.why));
      }
      return rolled;
    });
    expect(outcome).toEqual({ left: 0 });
    // A plugin's role waits as long to be let in as whoever runs the word does (words-wait.int.test.ts).
    expect(opened).toContainEqual({ as: "console-plugin_kiosk", waits: CONNECT_MS });
    expect(opened.filter(({ waits }) => waits < CONNECT_MS)).toEqual([]);
    const upgrades = lines.filter((line) => line.msg === "plugin upgrades applied");
    expect(upgrades).toHaveLength(2);
    expect(upgrades).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: "north", level: 50, steps: 0, behind: ["kiosk"] }),
        expect.objectContaining({ slug: "south", level: 30, steps: 1, failed: 0 }),
      ]),
    );
    expect(lines.at(-1)).toMatchObject({
      msg: "workspaces migrated",
      behind: [],
      pluginUpgrades: { steps: 1, behind: { north: ["kiosk"] } },
    });
    expect(await hostsUp()).toBe(0);

    // Served again, by a process whose jobs keep running for a workspace in use.
    serving = await serve();
    await ready();
    await vi.waitFor(async () => {
      expect((await run(south, ["notes"])).status).toBe(200);
      expect((await run(north, ["notes"])).status).toBe(200);
    }, WAIT);
    expect(unserved()).toEqual([]);
    expect(await notesOf(south)).toEqual(["South's kiosk: from the south, upgraded"]);
    // The two it had kept, as the upgrade that was refused found them.
    const untouched = Array.from({ length: 2 }, () => "North's kiosk: refuse the upgrade");
    expect(await notesOf(north)).toEqual(untouched);
    const project = await ask(south, "POST", REST_ROUTES.projects, { key: "ops", name: "Ops" });
    expect(project.status, project.text).toBe(201);
    await vi.waitFor(
      () =>
        expect(serving.lines).toContainEqual(
          expect.objectContaining({ msg: "workspace awake: its jobs run", slug: "south" }),
        ),
      WAIT,
    );
    const task = await ask(south, "POST", projectPath("ops", "tasks"), { title: "Sweep the shop" });
    expect(task.status, task.text).toBe(201);
    await vi.waitFor(
      async () => expect(await notesOf(south)).toContain("heard: Sweep the shop"),
      WAIT,
    );
    expect(await notesOf(north)).toEqual(untouched);
  });

  it(
    "leaves no process, no role and no schema of a workspace that is deleted, and the other's as they were",
    SLOW,
    async () => {
      expect(await dataOf(south, ["visit", "stan"])).toMatchObject({ role: expect.any(String) });
      // What it was asked in is given back two seconds later: counted as soon as it answered.
      await vi.waitFor(async () => {
        expect(await dataOf(north, ["visit", "nell"])).toMatchObject({ role: expect.any(String) });
        expect(await pluginSessions(north)).toBeGreaterThan(0);
      }, WAIT);
      const before = await hostsUp();
      expect(await rolesOf(north)).toEqual([
        north.row.databaseName,
        `${north.row.databaseName}_p_kiosk`,
      ]);
      const removed = await removeWorkspace(
        {
          config: deployment.config,
          control: deployment.control,
          logger: pino({ level: "silent" }),
          now: new Date(),
          settle: async () => {},
        },
        north.row.slug,
      );
      expect(removed.refused, removed.said).toBe(false);
      await vi.waitFor(async () => {
        expect((await run(north, ["notes"])).status).toBe(404);
        expect(await hostsUp()).toBeLessThan(before);
      }, WAIT);
      expect(await pluginSessions(north)).toBe(0);
      expect(await rolesOf(north)).toEqual([]);
      const { rows } = await deployment.admin.query(
        "select 1 from pg_database where datname = $1",
        [north.row.databaseName],
      );
      expect(rows).toHaveLength(0);
      expect(await rolesOf(south)).toHaveLength(2);
      expect(await notesOf(south)).toContain("heard: Sweep the shop");
    },
  );

  it("runs no code in a workspace that is suspended, and writes nothing there", SLOW, async () => {
    const asked = async (): Promise<readonly unknown[]> => {
      const answered = await ask(south, "GET", pluginPath("kiosk", "queries", "kept"));
      return [answered.status, answered.json()];
    };
    const states = async () => {
      const rows = await at<{ state: string }>(south, "select state from plugin_installs");
      return rows.map((row) => row.state);
    };
    expect((await asked())[0]).toBe(200);
    // As a new version of the plugin that asks more would find its consent: whoever takes stock
    // of the plugins writes that it waits.
    await at(south, "update plugin_installs set consent = consent - 'jobs'");
    await setWorkspaceState(deployment.control, south.row.id, "suspended");
    await vi.waitFor(async () => expect((await run(south, ["notes"])).status).toBe(403), WAIT);
    // Read as it stands by the unit built of it now, and nothing written of that.
    expect(await asked()).toMatchObject([409, { error: { code: "plugin.needs_consent" } }]);
    expect(await states()).toEqual(["enabled"]);

    await at(south, "update plugin_installs set consent = consent || '[\"jobs\"]'");
    expect(await asked()).toMatchObject([403, { error: { code: "workspace.suspended" } }]);
    const listed = await ask(south, "GET", REST_ROUTES.plugins);
    expect(listed.json()).toMatchObject({ items: [{ key: "kiosk", state: "enabled" }] });
  });
});
