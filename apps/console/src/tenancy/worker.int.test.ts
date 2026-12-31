import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { REST_ROUTES } from "@skillcdn/console/api";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listWorkspacesOf, settleIdentities } from "../db/control/identities.js";
import { makeInvitation } from "../db/control/invitations.js";
import {
  findWorkspaceRow,
  noteWorkspaceSchema,
  setWorkspaceLimits,
  setWorkspaceState,
  WORKSPACE_AWAKE_CHANNEL,
  type WorkspaceRow,
  workspaceNameOf,
} from "../db/control/workspaces.js";
import { latestMigration } from "../db/migrate.js";
import { openPluginCatalogue } from "../plugins/catalogue.js";
import { buildApiUnit } from "../roles/api.js";
import { buildWorkerUnit, passErasures } from "../roles/worker.js";
import { writePluginsDir } from "../testing/plugins.js";
import { atWorkspace, plantedAt, plantFor } from "../testing/workspace-jobs.js";
import { accountOf, erasingIn, signedInTo } from "../testing/workspace-people.js";
import { workspacesOf } from "../testing/workspaces.js";
import { runWorkspacesRole } from "./roles.js";
import { NO_JOB, startWorkspacesWorker, type WorkspacesWorker } from "./worker.js";

// The `worker` role over the workspaces of a deployment (ADR-0369), against real databases: the
// jobs of a workspace that is awake run and stay, a quiet one gets its pass and keeps no pool, a
// suspended one's erasures go on and nothing else, a notification wakes one at once, one that fails keeps no other
// waiting, and nothing is left at any database once it is closed. What a job did is read from
// the workspace's own database: a request to connect that ended, which the sweep takes away.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["awake", "quiet", "held"]);
/** A making runs every migration, and so does the first pass of a workspace's jobs its queries. */
const WORKING_MS = 120_000;
const within = { timeout: 60_000, interval: 50 };
const LATEST = latestMigration()?.tag ?? "none";

/** A session of the server's superuser at the control database, for what only a test writes. */
let registry: Client;
let workers: WorkspacesWorker[] = [];

beforeAll(async () => {
  registry = new Client({ connectionString: deployment.adminUrlOf(deployment.controlDatabase) });
  await registry.connect();
});

beforeEach(async () => {
  // Each test begins from the same registry, whatever the one before it left there, a test
  // that failed halfway among them: every workspace served, used by nobody, its row saying
  // this build's schema.
  await registry.query(
    "update workspaces set state = 'active', last_active_at = null, schema_version = $1",
    [LATEST],
  );
});

afterEach(async () => {
  for (const worker of workers) {
    await worker.close();
  }
  workers = [];
});

afterAll(async () => {
  await registry?.end();
});

const rowOf = async (slug: string): Promise<WorkspaceRow> => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row === undefined) {
    throw new Error(`no workspace is called ${slug}`);
  }
  return row;
};

const at = <T>(row: WorkspaceRow, work: (session: Client) => Promise<T>): Promise<T> =>
  atWorkspace(deployment, row, work);
const plant = (row: WorkspaceRow): Promise<unknown> => plantFor(deployment, row);
const planted = (row: WorkspaceRow): Promise<number> => plantedAt(deployment, row);

/** The sessions the worker holds at the databases of the deployment, by what each called itself. */
async function sessions(): Promise<string[]> {
  const rows = await Promise.all(["awake", "quiet", "held"].map(rowOf));
  const { rows: found } = await deployment.admin.query<{ name: string }>(
    "select application_name as name from pg_stat_activity where datname = any($1) and application_name in ('console-worker', 'console-awake', 'console-registry') order by 1",
    [[deployment.controlDatabase, ...rows.map((row) => row.databaseName)]],
  );
  return found.map((row) => row.name);
}

/**
 * Waits until the worker listens for workspaces that wake. It connects for that behind its
 * start, and what is told on the channel before it listens is told to nobody: the session is
 * there, and the statement that made it listen has ended.
 */
const listening = (): Promise<void> =>
  vi.waitFor(async () => {
    const { rows } = await deployment.admin.query(
      "select 1 from pg_stat_activity where datname = $1 and application_name = 'console-awake' and state = 'idle' and query <> ''",
      [deployment.controlDatabase],
    );
    expect(rows).toHaveLength(1);
  }, within);

/** Says when each workspace was last used, as a process that serves it does; never, where no time is given. */
const used = (slug: string, when: "now" | "never"): Promise<unknown> =>
  registry.query(
    `update workspaces set last_active_at = ${when === "now" ? "now()" : "null"} where slug = $1`,
    [slug],
  );

/** What is said of a workspace that gets no job, by its level and why, in the order it was said. */
const refusedOf = (lines: readonly Record<string, unknown>[], slug: string): string[] =>
  lines
    .filter((line) => line.slug === slug && line.msg === NO_JOB)
    .map((line) => `${line.level} ${line.why}`);
/** Said of a database that took longer to answer than a connection waits: a server with other work is that late now and then, and the next look asks it again. */
const LATE = "40 its database did not answer";
/** Why a workspace gets no job, a server that was late now and then left out. */
const reasonsOf = (lines: readonly Record<string, unknown>[], slug: string): string[] => [
  ...new Set(refusedOf(lines, slug).filter((one) => one !== LATE)),
];
/** What was said twice running: a reason is said once, until it changes. */
const repeated = (said: readonly string[]): string[] =>
  said.filter((one, index) => one === said[index - 1]);

/**
 * A worker over the deployment, with what it logged and which databases it built jobs over. One
 * whose control database is late to answer does not start, and is started again, as a platform
 * does; one that finds a workspace's database late looks again soon.
 */
async function working(
  options: Partial<Parameters<typeof startWorkspacesWorker>[0]> = {},
): Promise<{
  worker: WorkspacesWorker;
  lines: Record<string, unknown>[];
  built: string[];
  stopped: string[];
}> {
  const lines: Record<string, unknown>[] = [];
  const built: string[] = [];
  const stopped: string[] = [];
  const start = () =>
    startWorkspacesWorker({
      config: deployment.config,
      logger: pino(
        { level: "info" },
        { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
      ),
      // The worker's own unit, over the real database, with which one it was built over kept.
      build: async (config, logger, shared) => {
        const name = new URL(config.database.url).pathname.slice(1);
        const unit = await buildWorkerUnit(config, logger, shared);
        built.push(name);
        return {
          passed: () => unit.passed(),
          close: async () => {
            await unit.close();
            stopped.push(name);
          },
        };
      },
      lookEveryMs: 100,
      quietPassEveryMs: 1_000,
      tryAgainAfterMs: 500,
      ...options,
    });
  const worker = await vi.waitFor(start, within);
  workers.push(worker);
  return { worker, lines, built, stopped };
}

describe("the worker, over the workspaces of a deployment", () => {
  it("runs the jobs of a workspace that is awake, passes over a quiet one, and runs no job in a suspended one", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, quiet, held] = await Promise.all(["awake", "quiet", "held"].map(rowOf));
    if (awake === undefined || quiet === undefined || held === undefined) {
      throw new Error("the workspaces are not there");
    }
    await setWorkspaceState(deployment.control, held.id, "suspended");
    await used("awake", "now");
    await used("held", "now");
    await Promise.all([awake, quiet, held].map(plant));
    // An invitation that is over by the clock alone, for which somebody's login is kept until now.
    const { id: over } = await makeInvitation(deployment.control, {
      codeHash: "f".repeat(64),
      limitSet: null,
      meantFor: { provider: "gh", login: "bob" },
      expiresAt: new Date(Date.now() - 1_000),
      now: new Date(Date.now() - 60_000),
    });

    const { worker, lines, built, stopped } = await working();
    await vi.waitFor(async () => {
      const { rows } = await registry.query(
        "select for_provider, for_login from workspace_invitations where id = $1",
        [over],
      );
      expect(rows).toEqual([{ for_provider: "gh", for_login: null }]);
    }, within);
    // The awake one keeps its jobs, once they are built: its first passes are run while they
    // are, so what they took away is gone a moment before. The quiet one has its passes, and its
    // pool is closed after each.
    await vi.waitFor(async () => {
      expect(await planted(awake)).toBe(0);
      expect(await planted(quiet)).toBe(0);
      expect(stopped).toContain(quiet.databaseName);
      expect(worker.awake()).toEqual([awake.id]);
    }, within);
    expect(new Set(built)).toEqual(new Set([awake.databaseName, quiet.databaseName]));
    expect(built.filter((name) => name === awake.databaseName)).toHaveLength(1);
    expect(stopped).not.toContain(awake.databaseName);
    expect(lines.filter((line) => line.msg === "worker running").map((line) => line.slug)).toEqual(
      expect.arrayContaining(["awake", "quiet"]),
    );
    // The suspended one got none, though it was used a moment ago.
    expect(await planted(held)).toBe(1);
    expect(lines.some((line) => line.slug === "held")).toBe(false);

    // Suspended, an awake workspace loses its jobs at once; taken back in, it has them again.
    await setWorkspaceState(deployment.control, awake.id, "suspended");
    // Its jobs are no longer the worker's at once, and stopped once they have ended.
    await vi.waitFor(() => {
      expect(worker.awake()).toEqual([]);
      expect(stopped.filter((name) => name === awake.databaseName)).toHaveLength(1);
    }, within);
    await setWorkspaceState(deployment.control, awake.id, "active");
    await vi.waitFor(() => expect(worker.awake()).toEqual([awake.id]), within);

    // Its secret turned, its jobs are built again from the row as it is now.
    expect(
      await runWorkspacesRole(deployment.config, pino({ level: "silent" }), "admin", [
        "workspace",
        "rotate",
        "awake",
      ]),
    ).toMatchObject({ refused: false });
    await vi.waitFor(() => {
      expect(built.filter((name) => name === awake.databaseName)).toHaveLength(3);
      expect(stopped.filter((name) => name === awake.databaseName)).toHaveLength(2);
      expect(worker.awake()).toEqual([awake.id]);
    }, within);

    // A rollout that writes another schema into its row has its database asked again, its jobs
    // stopped meanwhile: here the database holds this build's schema, and they are back.
    expect(await noteWorkspaceSchema(deployment.control, awake.id, "0000_before")).toBe(true);
    await vi.waitFor(() => {
      expect(built.filter((name) => name === awake.databaseName)).toHaveLength(4);
      expect(stopped.filter((name) => name === awake.databaseName)).toHaveLength(3);
      expect(worker.awake()).toEqual([awake.id]);
    }, within);

    // Closed, it leaves no session at any database of the deployment.
    await worker.close();
    await vi.waitFor(async () => expect(await sessions()).toEqual([]), within);
  });

  it("goes on with an erasure in a suspended workspace, says who is in it, and does nothing else there", {
    timeout: WORKING_MS,
  }, async () => {
    const held = await rowOf("held");
    const gus = await erasingIn(deployment, held, "gus", (id) =>
      at(held, (session) =>
        session.query(
          "update people set status = 'deactivated', deactivated_at = now() where id = $1",
          [id],
        ),
      ),
    );
    await plant(held);
    const others = await planted(held);
    // The front door's list, as the workspace said it while they were in.
    await registry.query(
      "insert into workspace_identities (workspace_id, provider, account_id) values ($1, 'gh', 'account-of-gus')",
      [held.id],
    );
    await registry.query("update workspaces set name = 'Called anew' where id = $1", [held.id]);
    const nameAt = () =>
      at(held, async (session) => (await session.query("select name from workspaces")).rows);
    const name = await nameAt();
    await setWorkspaceState(deployment.control, held.id, "suspended");
    const erasure = () =>
      at(
        held,
        async (session) =>
          (
            await session.query("select step, login from erasures where person_id = $1::uuid", [
              gus,
            ])
          ).rows,
      );
    expect(await erasure()).toEqual([{ step: "feed", login: "gus" }]);

    let begun = 0;
    let ended = 0;
    const { worker, lines, built } = await working({
      quietPassEveryMs: 200,
      passSuspended: async (...given) => {
        begun += 1;
        const mine = begun;
        try {
          return await passErasures(...given);
        } finally {
          ended = mine;
        }
      },
    });
    // Every step but the one that waits its hour: nothing says any more what they were called.
    await vi.waitFor(async () => {
      expect(await erasure()).toEqual([{ step: "settling", login: null }]);
      const { rows } = await registry.query<{ account: string }>(
        "select account_id as account from workspace_identities where workspace_id = $1",
        [held.id],
      );
      expect(rows).toEqual([{ account: "account-of-ada" }]);
    }, within);
    // The hour over, it is through.
    await at(held, (session) =>
      session.query("update erasures set settles_at = now() - interval '1 second'"),
    );
    await vi.waitFor(async () => expect(await erasure()).toEqual([]), within);
    // One who waits to be erased is not begun, though their day has come, in a workspace that is
    // suspended or closed: its time stands still, and nobody in it could call it off (ADR-0407).
    await at(held, (session) =>
      session.query(
        `insert into people (id, workspace_id, host, host_account_id, login, status, last_login_at, deactivated_at, erase_at, erase_by_id)
         select gen_random_uuid(), workspace_id, 'gh', 'account-of-hal', 'hal', 'deactivated', now(), now(), now() - interval '1 minute', id
         from people where login = 'ada'`,
      ),
    );
    const hal = () =>
      at(
        held,
        async (session) =>
          (
            await session.query(
              "select login, erase_at is not null as waits from people where login = 'hal'",
            )
          ).rows,
      );
    for (const state of ["suspended", "closed"] as const) {
      const before = begun;
      await setWorkspaceState(deployment.control, held.id, state);
      await vi.waitFor(() => expect(ended).toBeGreaterThan(before), within);
      expect(await hal(), state).toEqual([{ login: "hal", waits: true }]);
    }
    expect(await erasure()).toEqual([]);
    // No other job ran, no unit was built, and the workspace is called what it was.
    expect(await planted(held)).toBe(others);
    expect(built).not.toContain(held.databaseName);
    expect(worker.awake()).toEqual([]);
    expect(await nameAt()).toEqual(name);
    expect(lines.filter((line) => line.slug === "held").map((line) => line.msg)).toEqual([]);
    await worker.close();
    await vi.waitFor(async () => expect(await sessions()).toEqual([]), within);
  });

  it("starts the jobs of a workspace it is told awake at once, and stops them when it falls quiet", {
    timeout: WORKING_MS,
  }, async () => {
    const quiet = await rowOf("quiet");
    let ahead = 0;
    let asked = 0;
    const { worker, built, stopped } = await working({
      clock: {
        now: () => {
          asked += 1;
          return new Date(Date.now() + ahead);
        },
      },
      lookEveryMs: 50,
    });
    // Every workspace is quiet: each has its passes, and none keeps its jobs.
    await vi.waitFor(() => expect(new Set(stopped).size).toBe(3), within);
    expect(worker.awake()).toEqual([]);

    // Told on the channel alone, once the worker listens: the registry's row still says it was
    // never used.
    await listening();
    await registry.query("select pg_notify($1, $2)", [WORKSPACE_AWAKE_CHANNEL, quiet.id]);
    await vi.waitFor(() => expect(worker.awake()).toEqual([quiet.id]), within);
    const timesOf = (names: readonly string[]): number =>
      names.filter((name) => name === quiet.databaseName).length;
    expect(timesOf(built)).toBe(timesOf(stopped) + 1);
    // What is told there is an id, or it is not read.
    await registry.query("select pg_notify($1, $2)", [WORKSPACE_AWAKE_CHANNEL, "quiet'; --"]);

    // Ten minutes on, nobody having used it, its jobs stop and its pool closes.
    ahead = 9 * 60_000;
    const before = asked;
    // The clock is read at every look: a few of them later, it is awake still.
    await vi.waitFor(() => expect(asked).toBeGreaterThan(before + 3), within);
    expect(worker.awake()).toEqual([quiet.id]);
    ahead = 11 * 60_000;
    await vi.waitFor(() => {
      expect(worker.awake()).toEqual([]);
      expect(timesOf(stopped)).toBe(timesOf(built));
    }, within);
    await worker.close();
    await vi.waitFor(async () => expect(await sessions()).toEqual([]), within);
  });

  it("tells the front door of each workspace who is in that one: its own people are listed it, and nobody else", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, quiet] = [await rowOf("awake"), await rowOf("quiet")];
    await signedInTo(deployment, awake, "amy");
    await signedInTo(deployment, quiet, "quinn");
    // Of both, and one who has left by now, whom the front door was told of before.
    for (const row of [awake, quiet]) {
      await signedInTo(deployment, row, "bea");
    }
    await signedInTo(deployment, awake, "lee");
    await settleIdentities(deployment.control, awake.id, [accountOf("lee")]);
    await at(awake, (session) =>
      session.query(
        "update people set status = 'deactivated', deactivated_at = now() where login = 'lee'",
      ),
    );
    await used("awake", "now");
    await working();
    const listed = async (login: string): Promise<string[]> =>
      (await listWorkspacesOf(deployment.control, accountOf(login))).map((row) => row.host).sort();
    await vi.waitFor(async () => {
      expect(await listed("bea")).toEqual([awake.host, quiet.host].sort());
      expect([await listed("amy"), await listed("quinn"), await listed("lee")]).toEqual([
        [awake.host],
        [quiet.host],
        [],
      ]);
    }, within);
  });

  it("goes on with the others while one workspace's database is away", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, quiet] = await Promise.all(["awake", "quiet"].map(rowOf));
    if (awake === undefined || quiet === undefined) {
      throw new Error("the workspaces are not there");
    }
    await Promise.all([awake, quiet].map(plant));
    const name = deployment.admin.escapeIdentifier(quiet.databaseName);
    await deployment.admin.query(`alter database ${name} allow_connections false`);
    try {
      const { worker, lines, built } = await working({ quietPassEveryMs: 200 });
      // The one that is away is asked first what schema it holds, and does not answer: no job
      // is built over it, which is said; the other's pass is done.
      const away = (): string[] => refusedOf(lines, "quiet");
      await vi.waitFor(async () => {
        expect(away()).toEqual([LATE]);
        expect(await planted(awake)).toBe(0);
      }, within);
      expect(built).not.toContain(quiet.databaseName);
      // And a workspace told awake has its jobs, the other still away.
      await listening();
      await registry.query("select pg_notify($1, $2)", [WORKSPACE_AWAKE_CHANNEL, awake.id]);
      await vi.waitFor(() => expect(worker.awake()).toEqual([awake.id]), within);
      // Passed over at every quiet pass since, it was said once.
      expect(away()).toEqual([LATE]);
    } finally {
      await deployment.admin.query(`alter database ${name} allow_connections true`);
    }
    // Back, it gets the pass it missed.
    await vi.waitFor(async () => expect(await planted(quiet)).toBe(0), within);
  });

  it("waits for the erasures of a quiet workspace's pass, and no longer once it wakes or the worker stops", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, quiet, held] = await Promise.all(["awake", "quiet", "held"].map(rowOf));
    if (awake === undefined || quiet === undefined || held === undefined) {
      throw new Error("the workspaces are not there");
    }
    for (const slug of ["awake", "quiet", "held"]) {
      await used(slug, "never");
    }
    // Units whose erasures go on until the test says that they are through (ADR-0352).
    const through = new Map<string, () => void>();
    const closed: string[] = [];
    const { worker } = await working({
      build: async (config) => {
        const name = new URL(config.database.url).pathname.slice(1);
        const passed = new Promise<void>((resolve) => through.set(name, resolve));
        return { passed: () => passed, close: async () => void closed.push(name) };
      },
      lookEveryMs: 50,
      // One pass each: nobody has a second while this looks.
      quietPassEveryMs: 2 * WORKING_MS,
    });
    await vi.waitFor(() => expect(through.size).toBe(3), within);
    expect(closed).toEqual([]);
    through.get(held.databaseName)?.();
    await vi.waitFor(() => expect(closed).toEqual([held.databaseName]), within);
    // One that wakes gets its jobs at once, its pass ended for them. Told until it is heard:
    // units as quick as these are there before the worker listens.
    await vi.waitFor(async () => {
      await registry.query("select pg_notify($1, $2)", [WORKSPACE_AWAKE_CHANNEL, quiet.id]);
      expect(worker.awake()).toEqual([quiet.id]);
    }, within);
    expect(closed).toEqual([held.databaseName, quiet.databaseName]);
    // And the worker stops without the erasures of the third, which the next pass goes on with.
    await worker.close();
    expect(closed.slice(2).sort()).toEqual([awake.databaseName, quiet.databaseName].sort());
  });

  it("waits for the erasures of a suspended workspace no longer once it is served or the worker stops", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, held] = await Promise.all(["awake", "held"].map(rowOf));
    if (awake === undefined || held === undefined) {
      throw new Error("the workspaces are not there");
    }
    for (const { id } of [awake, held]) {
      await setWorkspaceState(deployment.control, id, "suspended");
    }
    // Passes that go on until they are told to end, as over a feed of many years.
    const going = new Set<string>();
    const ended: string[] = [];
    const { worker } = await working({
      passSuspended: (config, _logger, { ending }) => {
        const name = new URL(config.database.url).pathname.slice(1);
        going.add(name);
        return new Promise((resolve) => {
          ending.addEventListener("abort", () => {
            ended.push(name);
            resolve(true);
          });
        });
      },
      lookEveryMs: 50,
      quietPassEveryMs: 2 * WORKING_MS,
    });
    await vi.waitFor(() => expect(going.size).toBe(2), within);
    expect(ended).toEqual([]);
    await used("held", "now");
    await setWorkspaceState(deployment.control, held.id, "active");
    await vi.waitFor(() => expect(worker.awake()).toEqual([held.id]), within);
    expect(ended).toEqual([held.databaseName]);
    await worker.close();
    expect(ended).toEqual([held.databaseName, awake.databaseName]);
  });

  it("passes over a closed workspace until nothing is left to do in it, and not again until its row changes", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, held] = await Promise.all(["awake", "held"].map(rowOf));
    if (awake === undefined || held === undefined) {
      throw new Error("the workspaces are not there");
    }
    await setWorkspaceState(deployment.control, awake.id, "suspended");
    await setWorkspaceState(deployment.control, held.id, "closed");
    const passes = new Map<string, number>();
    const { worker, built } = await working({
      // The closed one's third pass finds nothing left; the suspended one's finds nothing at any.
      passSuspended: async (config) => {
        const name = new URL(config.database.url).pathname.slice(1);
        const pass = (passes.get(name) ?? 0) + 1;
        passes.set(name, pass);
        return name === held.databaseName && pass < 3;
      },
      lookEveryMs: 50,
      quietPassEveryMs: 100,
    });
    const of = (row: WorkspaceRow): number => passes.get(row.databaseName) ?? 0;
    await vi.waitFor(() => expect(of(held)).toBe(3), within);
    const then = of(awake);
    await vi.waitFor(() => expect(of(awake)).toBeGreaterThan(then + 4), within);
    expect(of(held)).toBe(3);
    expect(built).not.toContain(held.databaseName);
    // Closed anew, it is looked at anew.
    await setWorkspaceState(deployment.control, held.id, "active");
    await setWorkspaceState(deployment.control, held.id, "closed");
    await vi.waitFor(() => expect(of(held)).toBe(4), within);
    await worker.close();
    for (const { id } of [awake, held]) {
      await setWorkspaceState(deployment.control, id, "active");
    }
  });

  it("begins no pass over a suspended workspace that was served again while its database was asked", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, held] = await Promise.all(["awake", "held"].map(rowOf));
    if (awake === undefined || held === undefined) {
      throw new Error("the workspaces are not there");
    }
    for (const { id } of [awake, held]) {
      await setWorkspaceState(deployment.control, id, "suspended");
    }
    const going = new Set<string>();
    const ended: string[] = [];
    await at(held, async (session) => {
      await session.query("begin");
      await session.query("lock table drizzle.__drizzle_migrations in access exclusive mode");
      const { worker } = await working({
        passSuspended: (config, _logger, { ending }) => {
          const name = new URL(config.database.url).pathname.slice(1);
          going.add(name);
          return new Promise((resolve) => {
            ending.addEventListener("abort", () => {
              ended.push(name);
              resolve(true);
            });
          });
        },
        lookEveryMs: 50,
        quietPassEveryMs: 2 * WORKING_MS,
      });
      // The one's pass goes on; the other's database is asked and has not answered.
      await vi.waitFor(async () => {
        const { rows } = await session.query(
          "select 1 from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))",
        );
        expect(rows).toHaveLength(1);
        expect([...going]).toEqual([awake.databaseName]);
      }, within);
      await used("held", "now");
      await used("awake", "now");
      await setWorkspaceState(deployment.control, held.id, "active");
      // The worker hears of the changes in their order: with this one it has heard of that one.
      await setWorkspaceState(deployment.control, awake.id, "active");
      await vi.waitFor(() => expect(ended).toEqual([awake.databaseName]), within);
      await session.query("commit");
      // A pass begun now would be told by nobody to end, and its jobs would wait behind it.
      await vi.waitFor(
        () => expect(going.has(held.databaseName) || worker.awake().includes(held.id)).toBe(true),
        within,
      );
      expect([...going]).toEqual([awake.databaseName]);
    });
  });

  it("runs no job for a workspace that is not held apart from the others, until it is, and goes on for the others", {
    timeout: WORKING_MS,
  }, async () => {
    const [awake, quiet] = await Promise.all(["awake", "quiet"].map(rowOf));
    if (awake === undefined || quiet === undefined) {
      throw new Error("the workspaces are not there");
    }
    await Promise.all([awake, quiet].map(plant));
    // The role of the one is let into the other's database: somebody else may read what a job
    // writes there. That is the second's to be refused for, and no job of the first's.
    const pair = `connect on database ${deployment.admin.escapeIdentifier(awake.databaseName)}`;
    const role = deployment.admin.escapeIdentifier(quiet.databaseName);
    await deployment.admin.query(`grant ${pair} to ${role}`);
    try {
      const { lines, built } = await working({ quietPassEveryMs: 50 });
      const apart = "50 it is not held apart from the others: admin workspace check reads the same";
      await vi.waitFor(async () => {
        expect(reasonsOf(lines, "awake")).toEqual([apart]);
        expect(await planted(quiet)).toBe(0);
      }, within);
      expect(reasonsOf(lines, "quiet")).toEqual([]);
      expect(built).not.toContain(awake.databaseName);
      expect(await planted(awake)).toBe(1);
      await deployment.admin.query(`revoke ${pair} from ${role}`);
      // Held apart again, the next pass is run.
      await vi.waitFor(async () => expect(await planted(awake)).toBe(0), within);
    } finally {
      await deployment.admin.query(`revoke ${pair} from ${role}`);
    }
  });

  it("asks a workspace's database what schema it holds, whatever its row says: one behind the build's gets no job, quiet or awake, and it is said once", {
    timeout: WORKING_MS,
  }, async () => {
    const held = await rowOf("held");
    // Its database holds nothing, as one put back from a copy made before it was migrated; its
    // row says this build's schema still.
    expect(held.schemaVersion).toBe(LATEST);
    await at(held, async (session) => {
      const { rows } = await session.query<{ name: string }>(
        "select nspname as name from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema'",
      );
      for (const { name } of rows) {
        await session.query(`drop schema ${session.escapeIdentifier(name)} cascade`);
      }
      await session.query("create schema public authorization pg_database_owner");
    });
    let asked = 0;
    const { worker, lines, built } = await working({
      clock: {
        now: () => {
          asked += 1;
          return new Date();
        },
      },
      lookEveryMs: 50,
      quietPassEveryMs: 50,
      tryAgainAfterMs: 0,
    });
    const why = "its database is behind this build's schema, until migrate brings it there";
    // Quiet, it gets no pass, and why is said.
    await vi.waitFor(() => expect(reasonsOf(lines, "held")).toEqual([`40 ${why}`]), within);
    expect(lines.find((line) => line.why === why)).toMatchObject({ expected: LATEST });
    // Awake, it is looked at again and again, the clock read at every look, and still given
    // none; the others have their passes meanwhile.
    await listening();
    await registry.query("select pg_notify($1, $2)", [WORKSPACE_AWAKE_CHANNEL, held.id]);
    const before = asked;
    await vi.waitFor(() => {
      expect(asked).toBeGreaterThan(before + 20);
      expect(built.length).toBeGreaterThanOrEqual(2);
    }, within);
    expect(built).not.toContain(held.databaseName);
    expect(worker.awake()).not.toContain(held.id);
    expect(lines.some((line) => line.slug === "held" && line.msg === "worker running")).toBe(false);
    expect(reasonsOf(lines, "held")).toEqual([`40 ${why}`]);
    expect(repeated(refusedOf(lines, "held"))).toEqual([]);
  });

  it("builds a workspace's jobs again where what it is held to changes (ADR-0365)", {
    timeout: WORKING_MS,
  }, async () => {
    const row = await rowOf("awake");
    await used("awake", "now");
    /** The people its jobs were built to hold it to, a build an entry. */
    const held: (number | undefined)[] = [];
    const { worker } = await working({
      build: async (config, logger, shared) => {
        const unit = await buildWorkerUnit(config, logger, shared);
        if (new URL(config.database.url).pathname.slice(1) === row.databaseName) {
          held.push(config.limits.own?.quotas.people);
        }
        return unit;
      },
    });
    await vi.waitFor(() => expect(worker.awake()).toContain(row.id), within);
    expect(held).toEqual([undefined]);
    // The operator gives it a bound of its own: told on the registry's channel, its jobs are
    // built again from the row as it now is, and it stays awake.
    await setWorkspaceLimits(deployment.control, row.id, { limits: { people: 3 } });
    await vi.waitFor(() => expect(held).toEqual([undefined, 3]), within);
    await vi.waitFor(() => expect(worker.awake()).toContain(row.id), within);
    await setWorkspaceLimits(deployment.control, row.id, { limits: null });
    await vi.waitFor(() => expect(held).toEqual([undefined, 3, undefined]), within);
  });

  it("calls a workspace what it is called as its jobs begin, and by no name its row had before", {
    timeout: WORKING_MS,
  }, async () => {
    const row = await rowOf("awake");
    const elsewhere = workspaceNameOf(deployment.control, row, () => new Date());
    const nameNow = () =>
      at(row, async (session) => (await session.query("select name from workspaces")).rows);
    await used("awake", "now");
    const seen: unknown[] = [];
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    await working({
      build: async (config, logger, shared) => {
        const its = new URL(config.database.url).pathname.slice(1) === row.databaseName;
        if (its && seen.length === 0) {
          // An administrator changes it between the reading of its row and what is built from it.
          expect(config.workspace.name).toBe(row.name);
          await elsewhere.change({ from: row.name, to: "Awake Harbor" });
          await at(row, (session) => session.query("update workspaces set name = 'Awake Harbor'"));
        }
        const unit = await buildWorkerUnit(config, logger, shared);
        if (its && seen.length === 0) {
          seen.push(await nameNow());
          // What serves its pages, built from the same reading, writes no older name either: nor
          // do its plugins, which are the first there to ask which workspace it is.
          const plugins = { ...config.plugins, dir: await writePluginsDir(root, []) };
          const catalogue = await openPluginCatalogue({ plugins, hostsAtMost: 1, logger });
          const pages = await buildApiUnit({ ...config, plugins }, logger, {
            signInElsewhere: true,
            nameElsewhere: elsewhere,
            plugins: { catalogue, holder: row.id },
          });
          seen.push(await nameNow());
          await pages.fetch(new Request(`${config.auth?.publicUrl}${REST_ROUTES.me}`));
          seen.push(await nameNow());
          await pages.close();
          await catalogue.close();
        }
        return unit;
      },
    });
    await vi.waitFor(() => expect(seen).toHaveLength(3), within);
    expect(seen).toEqual(Array.from({ length: 3 }, () => [{ name: "Awake Harbor" }]));
    await elsewhere.change({ from: "Awake Harbor", to: row.name });
    await rm(root, { recursive: true, force: true });
  });
});
