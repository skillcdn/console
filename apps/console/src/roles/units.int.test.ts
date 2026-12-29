import { randomBytes } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { ERASED_AGENT, ERASED_LOGIN, REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { Client, Pool } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Config, ConfigError, loadConfig } from "../config/config.js";
import { AGENTS_CHANNEL } from "../db/queries/agent-runners.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { BoardWakes } from "../jobs/board-wakes.js";
import { Janitor } from "../jobs/janitor.js";
import { RunnerWatch } from "../jobs/runner-watch.js";
import { PluginDispatcher } from "../plugins/dispatcher.js";
import { PluginNotices } from "../plugins/notices.js";
import { PluginSqlService } from "../plugins/sql.js";
import { PREVIEW_WORKER, Previews } from "../previews/previews.js";
import { PreviewThread } from "../previews/thread.js";
import { shutdownSignal } from "../stop.js";
import { gatewayOf } from "../testing/gateway.js";
import { tablesHeld } from "../testing/workspace-jobs.js";
import { type ApiUnit, buildApiUnit, runApi } from "./api.js";
import { runRunner } from "./runner.js";
import { buildWorkerUnit, runWorker, type WorkerUnit } from "./worker.js";

// Two units in one process (ADR-0360), each over a database of its own: what the `api` and the
// `worker` roles build for a workspace, built twice, both used, and one closed while the other
// serves. A unit holds nothing in a module's scope, and its end leaves no connection at its
// database, which the server itself is asked.

const adminUrl = process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL;
const silent = pino({ level: "silent" });

let admin: Client;
let acme: TestDatabase;
let globex: TestDatabase;
/** A directory of plugins with none in it: whoever is given it runs what plugins need. */
let noPlugins: string;

const nameOf = (testDatabase: TestDatabase): string =>
  new URL(testDatabase.connectionString).pathname.slice(1);

/** The sessions the server holds at a database, by what each called itself. */
async function sessionsAt(testDatabase: TestDatabase): Promise<string[]> {
  const { rows } = await admin.query<{ name: string }>(
    "select application_name as name from pg_stat_activity where datname = $1 and backend_type = 'client backend' order by 1",
    [nameOf(testDatabase)],
  );
  return rows.map((row) => row.name);
}

/** The configuration of a console over one database, whose process carries the worker's jobs too. */
const configOf = (testDatabase: TestDatabase, name: string): Config =>
  loadConfig({
    DATABASE_URL: testDatabase.connectionString,
    WORKSPACE_NAME: name,
    WORKER_IN_PROCESS: "true",
  });

const ask = async (unit: ApiUnit, path: string): Promise<Response> =>
  unit.fetch(new Request(`http://console.test${path}`));

const workspaceOf = async (unit: ApiUnit): Promise<string> =>
  restMeSchema.parse(await (await ask(unit, REST_ROUTES.me)).json()).workspace.name;

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  acme = await createTestDatabase(adminUrl);
  globex = await createTestDatabase(adminUrl);
  noPlugins = await mkdtemp(join(tmpdir(), "console-no-plugins-"));
  await writeFile(join(noPlugins, "package.json"), "{}");
});

afterAll(async () => {
  await acme?.drop();
  await globex?.drop();
  await admin?.end();
  if (noPlugins !== undefined) {
    await rm(noPlugins, { recursive: true, force: true });
  }
});

describe("two units of the api role in one process", () => {
  it("answer each from its own database, and one closed leaves the other serving and no connection behind", async () => {
    // The thread of previews is the process's here, as where it holds several units.
    const previewThread = new PreviewThread({ worker: PREVIEW_WORKER, logger: silent });
    const closed = vi.spyOn(previewThread, "close");
    const one = await buildApiUnit(configOf(acme, "Acme"), silent, { previewThread });
    const other = await buildApiUnit(configOf(globex, "Globex"), silent, { previewThread });
    try {
      expect(await workspaceOf(one)).toBe("Acme");
      expect(await workspaceOf(other)).toBe("Globex");
      expect((await ask(one, "/readyz")).status).toBe(200);
      expect((await ask(other, "/readyz")).status).toBe(200);
      // Each listens on its own database's channel, on a connection beside its pool.
      await vi.waitFor(async () => {
        expect(await sessionsAt(acme)).toEqual(
          expect.arrayContaining(["console-api", "console-listener"]),
        );
        expect(await sessionsAt(globex)).toEqual(
          expect.arrayContaining(["console-api", "console-listener"]),
        );
      }, 10_000);

      one.drain();
      expect((await ask(one, "/readyz")).status).toBe(503);
      expect((await ask(other, "/readyz")).status).toBe(200);
      await one.close();

      // The server ends a session a moment after its client left.
      await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
      expect(await workspaceOf(other)).toBe("Globex");
      expect((await ask(other, "/readyz")).status).toBe(200);
      expect(await sessionsAt(globex)).toEqual(
        expect.arrayContaining(["console-api", "console-listener"]),
      );
      // What the process shares is not a unit's to end.
      expect(closed).not.toHaveBeenCalled();
    } finally {
      other.drain();
      await other.close();
      await previewThread.close();
    }
    await vi.waitFor(async () => expect(await sessionsAt(globex)).toEqual([]), 10_000);
  });

  it("builds a unit again over a database whose unit was closed", async () => {
    const first = await buildApiUnit(configOf(acme, "Acme"), silent);
    first.drain();
    await first.close();
    const again = await buildApiUnit(configOf(acme, "Acme"), silent);
    try {
      expect(await workspaceOf(again)).toBe("Acme");
      expect((await ask(again, "/readyz")).status).toBe(200);
    } finally {
      again.drain();
      await again.close();
    }
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });
});

describe("a unit of the api role whose connections die without a word", () => {
  it(
    "answers whoever asked that it failed, and the next from another connection",
    {
      timeout: 120_000,
    },
    () =>
      // A gateway forgets the connections there are: a request asked on one waited for as long as
      // the system took to give the connection up.
      gatewayOf(acme.connectionString, async ({ connectionString, forget }) => {
        const unit = await buildApiUnit(
          loadConfig({ DATABASE_URL: connectionString, WORKSPACE_NAME: "Acme" }),
          silent,
        );
        try {
          expect(await workspaceOf(unit)).toBe("Acme");
          forget();
          const answer = await Promise.race([
            ask(unit, REST_ROUTES.me).then((response) => response.status),
            sleep(60_000, "no answer", { ref: false }),
          ]);
          expect(answer).toBeGreaterThanOrEqual(500);
          await vi.waitFor(async () => expect(await workspaceOf(unit)).toBe("Acme"), 60_000);
        } finally {
          unit.drain();
          await unit.close();
        }
      }),
  );
});

describe("a unit of the api role that is told to stop as its connections died", () => {
  it("closes, its listener's connection among them", () =>
    gatewayOf(acme.connectionString, async ({ connectionString, forget }) => {
      const unit = await buildApiUnit(
        loadConfig({ DATABASE_URL: connectionString, WORKSPACE_NAME: "Acme" }),
        silent,
      );
      expect(await workspaceOf(unit)).toBe("Acme");
      // It listens, and from then on nothing is under way on that connection.
      await vi.waitFor(async () => {
        const { rows } = await admin.query(
          "select query from pg_stat_activity where datname = $1 and application_name = 'console-listener' and state = 'idle'",
          [nameOf(acme)],
        );
        expect(rows).toEqual([{ query: `listen ${AGENTS_CHANNEL}` }]);
      }, 20_000);
      forget();
      unit.drain();
      const left = await Promise.race([
        unit.close().then(() => "closed"),
        sleep(45_000, "still open", { ref: false }),
      ]);
      expect(left).toBe("closed");
    }));
});

describe("a unit of the api role that cannot be built", () => {
  it("leaves no pool and no thread of previews open behind it", async () => {
    // The driver's own pool and the unit's own previews, watched and never replaced: a unit
    // fails to be built over a directory of plugins that is not there, after its pool was made.
    const ended = vi.spyOn(Pool.prototype, "end");
    const closed = vi.spyOn(Previews.prototype, "close");
    try {
      const config = loadConfig({
        DATABASE_URL: acme.connectionString,
        WORKSPACE_NAME: "Acme",
        PLUGINS_DIR: join(tmpdir(), `console-test-${randomBytes(6).toString("hex")}-none`),
      });
      await expect(buildApiUnit(config, silent)).rejects.toBeInstanceOf(ConfigError);
      expect(ended).toHaveBeenCalledTimes(1);
      expect(closed).toHaveBeenCalledTimes(1);
    } finally {
      ended.mockRestore();
      closed.mockRestore();
    }
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });
});

describe("two units of the worker role in one process", () => {
  it("sweep each its own database, and one closed leaves the other's pool and no connection behind", async () => {
    const one = await buildWorkerUnit(configOf(acme, "Acme"), silent);
    const other = await buildWorkerUnit(configOf(globex, "Globex"), silent);
    try {
      // The first pass of each job ran as the unit was built, over the unit's own pool.
      expect(await sessionsAt(acme)).toContain("console-worker");
      expect(await sessionsAt(globex)).toContain("console-worker");
      await one.close();
      await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
      expect(await sessionsAt(globex)).toContain("console-worker");
    } finally {
      await other.close();
    }
    await vi.waitFor(async () => expect(await sessionsAt(globex)).toEqual([]), 10_000);
  });

  it("begin every other job while an erasure is under way, and end with the step it is at", async () => {
    // A member erased (ADR-0352) whose next step rewrites a row that somebody holds, and a
    // request to connect that ended, which another job of the worker takes away.
    const board = new Client({ connectionString: acme.connectionString });
    await board.connect();
    const one = async (statement: string, values: unknown[] = []): Promise<string> =>
      (await board.query<{ id: string }>(statement, values)).rows[0]?.id ?? "";
    const workspace = await one("select id from workspaces limit 1");
    const member = await one(
      "insert into people (workspace_id, host, login, status, erased_at, deactivated_at) values ($1, 'gh', $2, 'deactivated', now(), now()) returning id",
      [workspace, ERASED_LOGIN],
    );
    const note = await one(
      "insert into pack_notes (workspace_id, body, author_id, agent) values ($1, 'A note', $2, 'their laptop') returning id",
      [workspace, member],
    );
    await board.query(
      "insert into erasures (person_id, workspace_id, login_shared, handle_shared, line, step, feed_at, reached, settles_at) values ($1, $2, false, false, 1, 'labels', 1, 'pack_notes.agent', now() + interval '1 hour')",
      [member, workspace],
    );
    await board.query(
      "insert into connect_requests (workspace_id, code, secret_hash, agent, expires_at) values ($1, 'ABCD-EFGH', 'a hash', 'fixture', now() - interval '1 day')",
      [workspace],
    );
    const waiting = async () =>
      (
        await admin.query(
          "select 1 from pg_stat_activity where datname = $1 and application_name = 'console-worker' and wait_event_type = 'Lock'",
          [nameOf(acme)],
        )
      ).rows.length;
    await board.query("begin");
    await board.query("select id from pack_notes where id = $1 for update", [note]);
    let ended = false;
    let unit: WorkerUnit | undefined;
    let closing: Promise<void> | undefined;
    try {
      unit = await buildWorkerUnit(
        loadConfig({ DATABASE_URL: acme.connectionString, WORKSPACE_NAME: "Acme" }),
        silent,
      );
      void unit.passed().then(() => {
        ended = true;
      });
      // Built, with every other job's first pass over, and the erasure still at its step.
      expect(await waiting()).toBe(1);
      expect(ended).toBe(false);
      expect((await board.query("select 1 from connect_requests")).rows).toEqual([]);
      closing = unit.close();
    } finally {
      // Whatever was found, nothing is left open for the tests after this one.
      await board.query("commit");
      await (closing ?? unit?.close());
    }
    const { rows } = await board.query("select agent from pack_notes").finally(() => board.end());
    expect(ended).toBe(true);
    expect(rows).toEqual([{ agent: ERASED_AGENT }]);
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });
});

describe("the jobs of a worker that is told to stop", () => {
  it("begin no other sweep of the first pass, and are all told at once", async () => {
    const asked = new AbortController();
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The signal comes while the first of them sweeps, which then takes its time to end.
    vi.spyOn(Janitor.prototype, "sweep").mockImplementation(async () => asked.abort());
    vi.spyOn(Janitor.prototype, "close").mockImplementation(() => held);
    const swept = [RunnerWatch, BoardWakes].map((job) => vi.spyOn(job.prototype, "sweep"));
    const told = [RunnerWatch, BoardWakes, PluginDispatcher, PluginNotices].map((job) =>
      vi.spyOn(job.prototype, "close"),
    );
    let closing: Promise<void> | undefined;
    try {
      const unit = await buildWorkerUnit(
        loadConfig({
          DATABASE_URL: acme.connectionString,
          WORKSPACE_NAME: "Acme",
          PLUGINS_DIR: noPlugins,
        }),
        silent,
        { asked: asked.signal },
      );
      closing = unit.close();
      for (const sweep of swept) {
        expect(sweep).not.toHaveBeenCalled();
      }
      for (const close of told) {
        expect(close).toHaveBeenCalledTimes(1);
      }
    } finally {
      release();
      await closing;
      vi.restoreAllMocks();
    }
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });
});

describe("a unit whose process may wait no longer", () => {
  it("has its pool cut off, whichever role's it is, before anything closes it", async () => {
    const over = new AbortController();
    const sql = vi.spyOn(PluginSqlService.prototype, "available");
    const api = await buildApiUnit(
      loadConfig({
        DATABASE_URL: acme.connectionString,
        WORKSPACE_NAME: "Acme",
        PLUGINS_DIR: noPlugins,
      }),
      silent,
      { over: over.signal },
    );
    const worker = await buildWorkerUnit(
      loadConfig({
        DATABASE_URL: globex.connectionString,
        WORKSPACE_NAME: "Globex",
        PLUGINS_DIR: noPlugins,
      }),
      silent,
      { over: over.signal },
    );
    // The plugins' sessions are cut off with it (sql-processes.int.test.ts): each role's service
    // was handed the same end.
    const services = new Set<unknown>(sql.mock.contexts);
    sql.mockRestore();
    try {
      await vi.waitFor(async () => expect((await ask(api, "/readyz")).status).toBe(200), 60_000);
      expect(await sessionsAt(globex)).toContain("console-worker");
      expect(services.size).toBe(2);
      for (const service of services) {
        expect(service).toHaveProperty("options.over", over.signal);
      }
      over.abort();
      expect(await (await ask(api, "/readyz")).json()).toEqual({ status: "database_unreachable" });
      // Sooner than a pool lets go of a connection nobody uses, which is half a minute.
      await vi.waitFor(async () => expect(await sessionsAt(globex)).toEqual([]), 20_000);
    } finally {
      await api.close();
      await worker.close();
    }
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });
});

describe("a role that is told to stop", () => {
  /** A logger whose lines are kept, each by what it says. */
  const kept = () => {
    const said: string[] = [];
    const logger = pino(
      { level: "info" },
      { write: (line: string) => void said.push(String(JSON.parse(line).msg)) },
    );
    return { logger, said };
  };

  /** A port of this machine that nothing listens on. */
  const freePort = (): Promise<number> =>
    new Promise((resolve, reject) => {
      const probe = createServer();
      probe.once("error", reject);
      probe.listen(0, "127.0.0.1", () => {
        const address = probe.address();
        probe.close(() =>
          resolve(typeof address === "object" && address !== null ? address.port : 0),
        );
      });
    });

  /** How many sessions of a role wait for a lock at a database. */
  const waitingAt = async (testDatabase: TestDatabase, role: string): Promise<number> =>
    (
      await admin.query(
        "select 1 from pg_stat_activity where datname = $1 and application_name = $2 and wait_event_type = 'Lock'",
        [nameOf(testDatabase), role],
      )
    ).rows.length;

  /**
   * Has a role wait for tables that are held, tells it to stop, and answers how long its end
   * took, which each wait alone would make five seconds of.
   */
  const endWhileHeld = async (
    testDatabase: TestDatabase,
    role: string,
    run: (
      logger: ReturnType<typeof kept>["logger"],
      stopped: ReturnType<typeof shutdownSignal>,
    ) => Promise<void>,
    ask: () => void = () => {},
  ): Promise<{ readonly tookMs: number; readonly said: readonly string[] }> => {
    const { logger, said } = kept();
    const signals = new EventEmitter();
    const stopped = shutdownSignal(signals);
    let letGo: (() => Promise<void>) | undefined;
    let ran: Promise<void> | undefined;
    try {
      letGo = await tablesHeld(testDatabase.connectionString);
      ran = run(logger, stopped);
      await vi.waitFor(
        async () => {
          ask();
          expect(await waitingAt(testDatabase, role)).toBeGreaterThan(0);
        },
        { timeout: 60_000, interval: 50 },
      );
      const from = performance.now();
      signals.emit("SIGTERM");
      await ran;
      return { tookMs: performance.now() - from, said };
    } finally {
      signals.emit("SIGTERM");
      await letGo?.();
      await ran;
    }
  };
  /** A grace of one second, and what a machine that has other work takes beside it. */
  const GRACE = { SHUTDOWN_GRACE_SECONDS: "1" };
  const WITHIN_MS = 3_500;
  const CUT_OFF = "grace period over: what is still under way is cut off";

  it("ends the worker within its grace, whatever its first pass waits for", async () => {
    const { tookMs, said } = await endWhileHeld(acme, "console-worker", (logger, stopped) =>
      runWorker(
        loadConfig({
          DATABASE_URL: acme.connectionString,
          WORKSPACE_NAME: "Acme",
          ...GRACE,
        }),
        logger,
        stopped,
      ),
    );
    expect(tookMs).toBeLessThan(WITHIN_MS);
    expect(said).toContain(CUT_OFF);
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });

  it("ends the api within its grace, whatever a request of its waits for", async () => {
    const port = await freePort();
    const { tookMs, said } = await endWhileHeld(
      globex,
      "console-api",
      (logger, stopped) =>
        runApi(
          loadConfig({
            DATABASE_URL: globex.connectionString,
            WORKSPACE_NAME: "Globex",
            HOST: "127.0.0.1",
            PORT: String(port),
            ...GRACE,
          }),
          logger,
          stopped,
        ),
      // Readiness asks for the workspace, which is among what is held.
      () => void fetch(`http://127.0.0.1:${port}/readyz`).catch(() => undefined),
    );
    expect(tookMs).toBeLessThan(WITHIN_MS);
    expect(said).toContain(CUT_OFF);
    await vi.waitFor(async () => expect(await sessionsAt(globex)).toEqual([]), 10_000);
  });

  it("ends the runner within its grace, whatever its first look at the accounts waits for", async () => {
    const { tookMs, said } = await endWhileHeld(acme, "console-runner", (logger, stopped) =>
      runRunner(
        loadConfig({
          DATABASE_URL: acme.connectionString,
          WORKSPACE_NAME: "Acme",
          PUBLIC_URL: "https://console.example.com",
          AUTH_SECRET: "a".repeat(32),
          GITHUB_CLIENT_ID: "client-id-of-the-app",
          GITHUB_CLIENT_SECRET: "client-secret-of-the-app",
          ...GRACE,
        }),
        logger,
        stopped,
      ),
    );
    expect(tookMs).toBeLessThan(WITHIN_MS);
    expect(said).toContain(CUT_OFF);
    // The lock of the role among them: the next process has it once this one is over.
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });

  it("begins no other sweep in an api that does the worker's work, whoever still holds a connection to it", async () => {
    // A browser opens a connection ahead of use and says nothing on it, which the closing of the
    // server waits for as long as the grace lasts: the jobs' timers went on meanwhile, and what
    // they began last was cut off. The first job to be told takes its time to end, and the
    // others are told all the same, the plugins' among them.
    const { logger } = kept();
    const signals = new EventEmitter();
    const port = await freePort();
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const close = Janitor.prototype.close;
    vi.spyOn(Janitor.prototype, "close").mockImplementation(async function (this: Janitor) {
      await Reflect.apply(close, this, []);
      await held;
    });
    const told = [Janitor, RunnerWatch, BoardWakes, PluginDispatcher, PluginNotices].map((job) =>
      vi.spyOn(job.prototype, "close"),
    );
    const ran = runApi(
      loadConfig({
        DATABASE_URL: globex.connectionString,
        WORKSPACE_NAME: "Globex",
        HOST: "127.0.0.1",
        PORT: String(port),
        WORKER_IN_PROCESS: "true",
        PLUGINS_DIR: noPlugins,
        SHUTDOWN_GRACE_SECONDS: "60",
      }),
      logger,
      shutdownSignal(signals),
    );
    ran.catch(() => undefined);
    let browser: Socket | undefined;
    try {
      browser = await vi.waitFor(async () => {
        const socket = connect({ host: "127.0.0.1", port });
        await once(socket, "connect");
        return socket;
      }, 60_000);
      for (const job of told) {
        expect(job).not.toHaveBeenCalled();
      }
      signals.emit("SIGTERM");
      await vi.waitFor(() => {
        for (const job of told) {
          expect(job).toHaveBeenCalledTimes(1);
        }
      }, 10_000);
      expect(browser.readyState).toBe("open");
    } finally {
      signals.emit("SIGTERM");
      release();
      browser?.destroy();
      await ran;
      vi.restoreAllMocks();
    }
    await vi.waitFor(async () => expect(await sessionsAt(globex)).toEqual([]), 10_000);
  });

  it("ends the worker told so before its modules were loaded, with every connection it opened closed", async () => {
    const { logger, said } = kept();
    // The entry point listens before it loads the role, and hands on what it heard (stop.ts).
    await runWorker(
      loadConfig({ DATABASE_URL: acme.connectionString, WORKSPACE_NAME: "Acme" }),
      logger,
      Promise.resolve({ signal: "SIGTERM", at: performance.now() }),
    );
    expect(said.slice(-2)).toEqual(["shutting down", "shutdown complete"]);
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });

  it("ends the api told so before its modules were loaded once it listens, with every connection it opened closed", async () => {
    const { logger, said } = kept();
    await runApi(
      loadConfig({
        DATABASE_URL: globex.connectionString,
        WORKSPACE_NAME: "Globex",
        HOST: "127.0.0.1",
        PORT: String(await freePort()),
      }),
      logger,
      Promise.resolve({ signal: "SIGINT", at: performance.now() }),
    );
    expect(said).toContain("api listening");
    expect(said.slice(-2)).toEqual(["shutting down", "shutdown complete"]);
    await vi.waitFor(async () => expect(await sessionsAt(globex)).toEqual([]), 10_000);
  });

  it("ends the api whose port is taken with what the system said, and nothing left open behind it", async () => {
    // What stays open keeps the process: one that neither serves nor ends is never started again.
    const ended = vi.spyOn(Pool.prototype, "end");
    const closed = vi.spyOn(Previews.prototype, "close");
    const holder = createServer();
    await new Promise<void>((resolve, reject) => {
      holder.once("error", reject);
      holder.listen(0, "127.0.0.1", resolve);
    });
    try {
      const { logger, said } = kept();
      const address = holder.address();
      await expect(
        runApi(
          loadConfig({
            DATABASE_URL: globex.connectionString,
            WORKSPACE_NAME: "Globex",
            HOST: "127.0.0.1",
            PORT: String(typeof address === "object" ? address?.port : address),
          }),
          logger,
          // Nobody stops it: it ends by itself.
          shutdownSignal(new EventEmitter()),
        ),
      ).rejects.toMatchObject({ code: "EADDRINUSE" });
      expect(said).not.toContain("api listening");
      expect(ended).toHaveBeenCalledTimes(1);
      expect(closed).toHaveBeenCalledTimes(1);
      await vi.waitFor(async () => expect(await sessionsAt(globex)).toEqual([]), 10_000);
    } finally {
      ended.mockRestore();
      closed.mockRestore();
      await new Promise<void>((resolve) => {
        holder.close(() => resolve());
      });
    }
  });
});
