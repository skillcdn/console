import { EventEmitter } from "node:events";
import { connect } from "node:net";
import process from "node:process";
import { REST_ROUTES } from "@skillcdn/console/api";
import { pino } from "pino";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { PreviewThread } from "../previews/thread.js";
import { buildApiUnit } from "../roles/api.js";
import type { buildWorkerUnit } from "../roles/worker.js";
import { shutdownSignal } from "../stop.js";
import { atWorkspace, plantedAt, plantFor, tablesHeld } from "../testing/workspace-jobs.js";
import { workspacesOf } from "../testing/workspaces.js";
import { type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { runWorkspacesWorker } from "./worker.js";

// An `api` over several workspaces that carries the worker's work (`WORKER_IN_PROCESS`,
// ADR-0369), over real databases: every workspace's jobs run in the process that serves them,
// one that is asked something keeps them running, and all of it ends with the process. What a
// job did is read from the workspace's own database.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"]);
const WAIT = { timeout: 30_000, interval: 50 };
/** A whole start, its passes over real databases and an end, on a machine that has other work. */
const SERVING = { timeout: 120_000 };
/** Ends within a grace no test uses up: what is held here is let go of by the test. */
const carrying = { SHUTDOWN_GRACE_SECONDS: "60", WORKER_IN_PROCESS: "true" };

let acme: WorkspaceRow;
let globex: WorkspaceRow;

/** The api's sessions at the databases named, by what each called itself: the test's own are left out. */
async function sessionsAt(...databases: readonly string[]): Promise<string[]> {
  const { rows } = await deployment.admin.query<{ name: string }>(
    "select distinct application_name as name from pg_stat_activity where datname = any($1) and application_name like 'console-%' and application_name not in ('console-test', 'console-control') order by 1",
    [databases],
  );
  return rows.map((row) => row.name);
}

/** Waits until the jobs' side listens for workspaces that wake: one told of before is found when the registry is read again, half a minute later. */
const listening = (): Promise<void> =>
  vi.waitFor(async () => {
    const { rows } = await deployment.admin.query(
      "select 1 from pg_stat_activity where datname = $1 and application_name = 'console-awake' and state = 'idle' and query <> ''",
      [deployment.controlDatabase],
    );
    expect(rows).toHaveLength(1);
  }, WAIT);
const ready = (serving: Serving): Promise<void> =>
  vi.waitFor(async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200), WAIT);
const said = (serving: Serving, msg: string): Record<string, unknown>[] =>
  serving.lines.filter((line) => line.msg === msg);

beforeAll(() => {
  [acme, globex] = deployment.workspaces as [WorkspaceRow, WorkspaceRow];
});

beforeEach(async () => {
  // Used by nobody yet, and with nothing left for a job, whatever the test before did.
  for (const row of [acme, globex]) {
    await atWorkspace(deployment, row, (session) => session.query("delete from connect_requests"));
  }
  await atWorkspace(deployment, { databaseName: deployment.controlDatabase }, (session) =>
    session.query("update workspaces set last_active_at = null"),
  );
});

describe("an api that carries the worker's work for the workspaces it serves", () => {
  it(
    "does every workspace's jobs, keeps them running for one that is asked something, and leaves nothing open",
    SERVING,
    async () => {
      await plantFor(deployment, acme);
      await plantFor(deployment, globex);
      const serving = await serveWorkspaces(deployment.configWith(carrying), {
        // A database that does not answer in time is left for the next pass.
        worker: { quietPassEveryMs: 1_000, lookEveryMs: 50 },
      });
      try {
        await ready(serving);
        expect(said(serving, "api listening for the workspaces of the deployment")).toMatchObject([
          { worker: true },
        ]);
        // Nobody asked anything of either: each has its first pass, and no jobs that run.
        await vi.waitFor(async () => {
          expect(await plantedAt(deployment, acme)).toBe(0);
          expect(await plantedAt(deployment, globex)).toBe(0);
          expect(await sessionsAt(acme.databaseName, globex.databaseName)).toEqual([]);
        }, WAIT);

        // Asked something, the one wakes: the jobs' own pool is beside the one that serves it.
        await listening();
        await plantFor(deployment, acme);
        expect((await serving.ask(acme.host, REST_ROUTES.me)).status).toBe(200);
        await vi.waitFor(async () => {
          expect(said(serving, "workspace awake: its jobs run")).toMatchObject([{ slug: "acme" }]);
          expect(await plantedAt(deployment, acme)).toBe(0);
        }, WAIT);
        expect(await sessionsAt(acme.databaseName)).toEqual([
          "console-api",
          "console-listener",
          "console-worker",
        ]);
        // The other holds none between two passes.
        await vi.waitFor(
          async () => expect(await sessionsAt(globex.databaseName)).toEqual([]),
          WAIT,
        );
      } finally {
        await serving.stop();
      }
      await vi.waitFor(
        async () =>
          expect(
            await sessionsAt(deployment.controlDatabase, acme.databaseName, globex.databaseName),
          ).toEqual([]),
        WAIT,
      );
    },
  );

  /** Each role that does the workspaces' jobs, begun: what ends it, and resolves as it has ended. */
  const doing = {
    "an api": async () => {
      const serving = await serveWorkspaces(
        deployment.configWith({ ...carrying, SHUTDOWN_GRACE_SECONDS: "1" }),
      );
      return () => serving.stop();
    },
    "a worker": async () => {
      const signals = new EventEmitter();
      const ran = runWorkspacesWorker(
        deployment.configWith({ SHUTDOWN_GRACE_SECONDS: "1" }),
        pino({ level: "silent" }),
        shutdownSignal(signals),
      );
      ran.catch(() => undefined);
      return () => {
        signals.emit("SIGTERM");
        return ran;
      };
    },
  } as const;

  it.each(["an api", "a worker"] as const)(
    "ends %s within its grace while a workspace's tables are held, and what it was cut off from is done by the next",
    SERVING,
    async (role) => {
      await plantFor(deployment, acme);
      const letGo = await tablesHeld(deployment.adminUrlOf(acme.databaseName));
      const waiting = async (): Promise<number> =>
        (
          await deployment.admin.query(
            "select 1 from pg_stat_activity where datname = $1 and application_name = 'console-worker' and wait_event_type = 'Lock'",
            [acme.databaseName],
          )
        ).rows.length;
      try {
        const stop = await doing[role]();
        let tookMs = Number.NaN;
        try {
          await vi.waitFor(async () => expect(await waiting()).toBeGreaterThan(0), WAIT);
        } finally {
          const from = performance.now();
          await stop();
          tookMs = performance.now() - from;
        }
        // The grace is a second; each sweep alone may wait for a table for five.
        expect(tookMs).toBeLessThan(3_500);
      } finally {
        await letGo();
      }
      expect(await plantedAt(deployment, acme)).toBe(1);
      // Passed over more than once: one whose database does not answer in time is left for the next.
      const next = await serveWorkspaces(deployment.configWith(carrying), {
        worker: { quietPassEveryMs: 1_000 },
      });
      try {
        await vi.waitFor(async () => expect(await plantedAt(deployment, acme)).toBe(0), WAIT);
      } finally {
        await next.stop();
      }
    },
  );

  it(
    "is at no job any more while a request it was asked before its end is still to be answered",
    SERVING,
    async () => {
      const serving = await serveWorkspaces(deployment.configWith(carrying), {
        worker: { quietPassEveryMs: 20, lookEveryMs: 20 },
      });
      let ended = false;
      let stopped: Promise<void> | undefined;
      // Half of a request: a server that ends waits for the rest of it.
      const asking = connect({ host: "127.0.0.1", port: serving.port });
      const answered = new Promise<string>((resolve) => {
        let text = "";
        asking.on("data", (part) => {
          text += part.toString("utf8");
        });
        asking.on("error", () => resolve(text));
        asking.on("close", () => resolve(text));
      });
      try {
        await ready(serving);
        await listening();
        asking.write("GET /healthz HTTP/1.1\r\nhost: probe\r\n");
        // Read by the server before it is told to end: what is asked after it is on a connection made later.
        expect((await serving.ask("probe", "/healthz")).status).toBe(200);
        stopped = serving.stop().then(() => {
          ended = true;
        });
        await vi.waitFor(
          async () =>
            expect(await sessionsAt(deployment.controlDatabase)).not.toContain("console-awake"),
          WAIT,
        );
        expect(ended).toBe(false);
        asking.write("\r\n");
        expect(await answered).toMatch(/^HTTP\/1\.1 200 /);
      } finally {
        asking.destroy();
        await (stopped ?? serving.stop());
      }
    },
  );

  it("does no job where it is not told to", SERVING, async () => {
    await plantFor(deployment, acme);
    const serving = await serveWorkspaces(deployment.configWith({ SHUTDOWN_GRACE_SECONDS: "5" }));
    try {
      await ready(serving);
      expect((await serving.ask(acme.host, REST_ROUTES.me)).status).toBe(200);
      await vi.waitFor(
        async () =>
          expect(await sessionsAt(acme.databaseName)).toEqual(["console-api", "console-listener"]),
        WAIT,
      );
      expect(await sessionsAt(deployment.controlDatabase)).not.toContain("console-awake");
    } finally {
      await serving.stop();
    }
    expect(said(serving, "worker running over the workspaces")).toEqual([]);
    expect(said(serving, "api listening for the workspaces of the deployment")).toMatchObject([
      { worker: false },
    ]);
    expect(await plantedAt(deployment, acme)).toBe(1);
  });

  it(
    "draws with one thread, and ends with the pass under way and none begun after",
    SERVING,
    async () => {
      const events: string[] = [];
      /** The thread of previews each unit was handed: those that serve, and those that work. */
      const threads: { serve?: unknown; work?: unknown } = {};
      /** When what each does over its database is cut off, as it was handed it. */
      const overs: { serve?: AbortSignal | undefined; work?: AbortSignal | undefined } = {};
      let release = (): void => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const build: typeof buildWorkerUnit = async (config, _logger, shared) => {
        events.push(`built ${config.workspace.name}`);
        threads.work = shared?.previewThread;
        overs.work = shared?.over;
        if (events.length === 1) {
          await held;
        }
        return {
          passed: () => Promise.resolve(),
          close: async () => void events.push(`closed ${config.workspace.name}`),
        };
      };
      // The first set of jobs built is held, and with it the pass it is of: the next would follow it.
      const serving = await serveWorkspaces(deployment.configWith(carrying), {
        worker: { quietPassEveryMs: 20, lookEveryMs: 20, build },
        units: {
          build: (config, logger, shared) => {
            threads.serve = shared?.previewThread;
            overs.serve = shared?.over;
            return buildApiUnit(config, logger, shared);
          },
        },
      });
      let ended = false;
      try {
        await ready(serving);
        await vi.waitFor(() => expect(events.length).toBeGreaterThan(0), WAIT);
        expect((await serving.ask(acme.host, REST_ROUTES.me)).status).toBe(200);
        expect(threads.work).toBeInstanceOf(PreviewThread);
        expect(threads.serve).toBe(threads.work);
        // The process's own, for both, and not come: the end below waits for what is held.
        expect(overs.work?.aborted).toBe(false);
        expect(overs.serve).toBe(overs.work);
        const stopped = serving.stop().then(() => {
          ended = true;
        });
        // Told to end, the server no longer accepts; the pass is still held, and so is the end.
        await vi.waitFor(
          () => expect(serving.ask("probe", "/healthz")).rejects.toThrow("ECONNREFUSED"),
          WAIT,
        );
        // What serves is closed; what the jobs read while they end is not, however long they take.
        await vi.waitFor(
          () => expect(said(serving, "a workspace's unit is closed")).toHaveLength(1),
          WAIT,
        );
        for (let look = 0; look < 20; look += 1) {
          expect(await sessionsAt(deployment.controlDatabase)).toContain("console-registry");
        }
        expect(ended).toBe(false);
        const begun = events.filter((event) => event.startsWith("built")).length;
        release();
        await stopped;
        expect(events.filter((event) => event.startsWith("built"))).toHaveLength(begun);
        expect(events.filter((event) => event.startsWith("closed"))).toHaveLength(begun);
      } finally {
        release();
        if (!ended) {
          await serving.stop();
        }
      }
      await vi.waitFor(
        async () => expect(await sessionsAt(deployment.controlDatabase)).toEqual([]),
        WAIT,
      );
    },
  );
});
