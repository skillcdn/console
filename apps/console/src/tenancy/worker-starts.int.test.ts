import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import {
  insertWorkspaceRow,
  newWorkspaceId,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { latestMigration } from "../db/migrate.js";
import { PREVIEW_WORKER } from "../previews/previews.js";
import { PreviewThread } from "../previews/thread.js";
import type { buildWorkerUnit } from "../roles/worker.js";
import { answered, workspacesOf } from "../testing/workspaces.js";
import { drawWorkspaceKeys, openWorkspaceKeys } from "./keys.js";
import { openRegistry, type WorkspaceRegistry } from "./registry.js";
import { NO_ROOM, startWorkspacesWorker, type WorkspacesWorker } from "./worker.js";

// How the `worker` starts and ends the jobs of many workspaces at once (ADR-0369): a few sets of
// jobs are started at a time and the others wait their turn, and a workspace is read again when
// its turn comes; closing waits for what is under way, builds nothing more, and ends things in
// an order. The workspaces here are rows of the registry and no more: each names the one
// database this file made, so that the worker asks a real database what schema it holds, and a
// stand-in takes the place of the jobs, which says when each was built and closed. That
// database answers late where its server has other work: a workspace it was late for gets its
// jobs at a later look, so no test here rests on the first one.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["base"]);
const NEVER_MS = 3_600_000;
const within = { timeout: 60_000, interval: 20 };
/** What a test may take whose waits follow one another, where the server is late for each. */
const WORKING_MS = 240_000;
/** Longer than any one start or pass takes to be answered, or to be given up on. */
const soon = { timeout: 15_000, interval: 20 };

/** A session of the server's superuser at the control database, for what only a test writes. */
let superuser: Client;
let workers: WorkspacesWorker[] = [];
let registries: WorkspaceRegistry[] = [];
/** What lets go every build a test still holds, so that one that failed halfway closes too. */
let releases: (() => void)[] = [];
/** The sessions that hold a lock a worker waits for. */
let holders: Client[] = [];

beforeAll(async () => {
  superuser = new Client({ connectionString: deployment.adminUrlOf(deployment.controlDatabase) });
  await superuser.connect();
  // The one made here is served to nobody in this file: its database is what the others name.
  const [base] = deployment.workspaces;
  if (base === undefined) {
    throw new Error("the workspace is not there");
  }
  await suspend(base.id);
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const release of releases) {
    release();
  }
  releases = [];
  for (const holder of holders) {
    await holder.end();
  }
  holders = [];
  for (const worker of workers) {
    await worker.close();
  }
  workers = [];
  for (const registry of registries) {
    await registry.close();
  }
  registries = [];
  await superuser.query("delete from workspaces where slug <> 'base'");
});

afterAll(async () => {
  await superuser?.end();
});

const suspend = (id: string): Promise<unknown> =>
  answered(() => setWorkspaceState(deployment.control, id, "suspended"));

/**
 * Writes the rows of workspaces that are made and served, each at the database of the one this
 * file made: used a moment ago, or never.
 */
async function invent(slugs: readonly string[], used: "now" | "never"): Promise<WorkspaceRow[]> {
  const [base] = deployment.workspaces;
  const keys = base === undefined ? undefined : openWorkspaceKeys(deployment.config, base);
  if (keys === undefined) {
    throw new Error("the workspace's keys do not open");
  }
  const { auth } = deployment.config;
  const address = createSecrets(auth.secret, auth.previousSecret).seal(
    "workspace-database",
    keys.databaseUrl,
  );
  const rows: WorkspaceRow[] = [];
  for (const slug of slugs) {
    const id = await answered(() => newWorkspaceId(deployment.control));
    const drawn = drawWorkspaceKeys(deployment.config);
    expect(
      await answered(() =>
        insertWorkspaceRow(deployment.control, {
          id,
          slug,
          name: slug,
          host: `${slug}.console.example.com`,
          databaseName: `cw_${randomBytes(8).toString("hex")}`,
          databasePasswordSealed: drawn.databasePasswordSealed,
          secretSealed: drawn.secretSealed,
          blobPrefix: `w/${id}/`,
          now: new Date(),
        }),
      ),
    ).toBe("inserted");
    const { rows: written } = await superuser.query<{ id: string }>(
      `update workspaces set database_url_sealed = $1, schema_version = $2, migrated_at = now(), last_active_at = ${
        used === "now" ? "now()" : "null"
      }, state = 'active' where id = $3 returning id`,
      [address, latestMigration()?.tag ?? "none", id],
    );
    expect(written).toHaveLength(1);
    rows.push({ id, slug } as WorkspaceRow);
  }
  return rows;
}

/** Makes a workspace awake and tells it, as whoever serves it does. */
async function wake(slug: string): Promise<void> {
  await superuser.query("update workspaces set last_active_at = now() where slug = $1", [slug]);
  await superuser.query(
    "select pg_notify('control_changed', id::text) from workspaces where slug = $1",
    [slug],
  );
}

/**
 * What stands for a workspace's jobs: it says which were built, in what order, how many were
 * being built at once, and which were closed; and it holds every build until it is released.
 */
function standIn(fails: readonly string[] = []) {
  const begun: string[] = [];
  const events: string[] = [];
  const threads = new Set<unknown>();
  let building = 0;
  let most = 0;
  let held: Promise<void> | undefined;
  let free = (): void => {};
  let erasing: Promise<void> = Promise.resolve();
  const build: typeof buildWorkerUnit = async (config, _logger, shared = {}) => {
    const { name } = config.workspace;
    begun.push(name);
    const thread = shared.previewThread;
    if (thread !== undefined && !threads.has(thread)) {
      // The thread of previews the process made, with its end said among the others'.
      const close = thread.close.bind(thread);
      thread.close = async () => {
        events.push("previews");
        await close();
      };
    }
    threads.add(thread);
    building += 1;
    most = Math.max(most, building);
    try {
      await held;
      if (fails.includes(name)) {
        throw new Error("fixture: jobs that cannot be built");
      }
    } finally {
      building -= 1;
    }
    return {
      passed: () => erasing,
      close: async () => {
        events.push(`unit ${name}`);
      },
    };
  };
  const release = (): void => {
    held = undefined;
    free();
  };
  releases.push(release);
  return {
    build,
    begun,
    events,
    threads,
    most: () => most,
    closed: () =>
      events.filter((event) => event.startsWith("unit ")).map((event) => event.slice(5)),
    hold(): void {
      held = new Promise((resolve) => {
        free = resolve;
      });
    },
    release,
    /** Lets no pass of the erasures end by itself (ADR-0352). */
    erase(): void {
      erasing = new Promise(() => {});
    },
  };
}

const logged = (): { logger: pino.Logger; lines: Record<string, unknown>[] } => {
  const lines: Record<string, unknown>[] = [];
  return {
    lines,
    logger: pino(
      { level: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    ),
  };
};

async function working(
  options: Partial<Parameters<typeof startWorkspacesWorker>[0]>,
): Promise<WorkspacesWorker> {
  // One whose control database is late to answer does not start, and is started again; one that
  // finds a workspace's database late looks again soon.
  const worker = await vi.waitFor(
    () =>
      startWorkspacesWorker({
        config: deployment.config,
        logger: pino({ level: "silent" }),
        lookEveryMs: 100,
        tryAgainAfterMs: 500,
        quietPassEveryMs: NEVER_MS,
        ...options,
      }),
    within,
  );
  workers.push(worker);
  return worker;
}

/**
 * A worker that came to what a test goes on from. One the server was late for may have left a
 * workspace alone for longer than a test waits: it is closed, and another one begins.
 */
const begun = <T extends { worker: WorkspacesWorker; jobs: ReturnType<typeof standIn> }>(
  begin: () => Promise<T>,
  there: (one: T) => void | Promise<void>,
): Promise<T> =>
  vi.waitFor(async () => {
    const one = await begin();
    try {
      await vi.waitFor(() => there(one), soon);
    } catch (error) {
      one.jobs.release();
      await one.worker.close();
      throw error;
    }
    return one;
  }, within);

/** The registry as a process holds it, opened by the test so that it knows what the worker has read. */
async function registryOpened(): Promise<WorkspaceRegistry> {
  const registry = await answered(() =>
    openRegistry({
      control: deployment.control,
      connectionString: deployment.config.control.url,
      logger: pino({ level: "silent" }),
    }),
  );
  registries.push(registry);
  return registry;
}

/** The sessions a worker holds at the control database, by what each called itself. */
async function sessions(): Promise<string[]> {
  const { rows } = await deployment.admin.query<{ name: string }>(
    "select application_name as name from pg_stat_activity where datname = $1 and application_name in ('console-worker', 'console-awake', 'console-registry') order by 1",
    [deployment.controlDatabase],
  );
  return rows.map((row) => row.name);
}

/** Waits until the connections that listen are made: a worker and a registry connect behind their start. */
async function listening(): Promise<void> {
  await vi.waitFor(
    async () =>
      expect(await sessions()).toEqual(
        expect.arrayContaining(["console-awake", "console-registry"]),
      ),
    within,
  );
}

/**
 * Says into `events` when a session at the control database is ended, by what it called itself:
 * the worker's listening connection, the registry's, and those of the control database's pool.
 * Each is said once, the first time: a connection that is ended while it is still being made is
 * ended again by what was making it, whenever that comes to know.
 */
function sayEnds(events: string[]): void {
  const end = Client.prototype.end;
  const ended = new WeakSet<Client>();
  vi.spyOn(Client.prototype, "end").mockImplementation(function (this: Client, ...args) {
    const asked: unknown = Reflect.get(this, "connectionParameters");
    if (typeof asked === "object" && asked !== null) {
      const name: unknown = Reflect.get(asked, "application_name");
      if (
        Reflect.get(asked, "database") === deployment.controlDatabase &&
        typeof name === "string" &&
        name.startsWith("console-") &&
        !ended.has(this)
      ) {
        ended.add(this);
        events.push(`end ${name}`);
      }
    }
    return Reflect.apply(end, this, args);
  });
}

/**
 * What happened, in its order, with what happened several times running said once: how many
 * sessions a pool or a listener held as it was ended is not what a closing promises, and one that
 * is ended after the next thing's turn has come shows as a second time.
 */
const turnsOf = (events: readonly string[]): string[] =>
  events.filter((event, index) => event !== events[index - 1]);

/**
 * An answer of the server after a closing was asked for: whatever the closing does without
 * waiting for what the test holds has been done, or begun, by then.
 */
const closingBegun = (): Promise<unknown> => superuser.query("select 1");

/**
 * Holds what the worker asks a workspace's database before it builds anything: the record of its
 * migrations is locked, so that the question is asked and not answered. `asked` holds that so many
 * wait for it at once; `answer` lets them have it, and `over` waits until none is left open.
 */
async function questionsHeld(): Promise<{
  asked(count: number): Promise<void>;
  answer(): Promise<void>;
  over(): Promise<void>;
}> {
  const [base] = deployment.workspaces;
  const databaseName = base?.databaseName ?? "";
  const holder = new Client({ connectionString: deployment.adminUrlOf(databaseName) });
  await holder.connect();
  holders.push(holder);
  await holder.query("begin");
  await holder.query("lock table drizzle.__drizzle_migrations in access exclusive mode");
  const sessionsOf = async (waiting: boolean): Promise<number> => {
    const { rows } = await deployment.admin.query(
      `select 1 from pg_stat_activity where datname = $1 and application_name = 'console-worker'${
        waiting ? " and wait_event_type = 'Lock'" : ""
      }`,
      [databaseName],
    );
    return rows.length;
  };
  return {
    asked: async (count) => expect(await sessionsOf(true)).toBeGreaterThanOrEqual(count),
    answer: async () => void (await holder.query("rollback")),
    over: () => vi.waitFor(async () => expect(await sessionsOf(false)).toBe(0), within),
  };
}

describe("the worker's starts, over many workspaces", { timeout: WORKING_MS }, () => {
  it("starts four sets of jobs at once, and reads a workspace again when its turn comes", async () => {
    const rows = await invent(["w1", "w2", "w3", "w4", "w5", "w6"], "now");
    const registry = await registryOpened();
    const jobs = standIn();
    jobs.hold();
    const { logger, lines } = logged();
    const worker = await working({ registry, logger, build: jobs.build });
    await vi.waitFor(() => expect(jobs.begun).toHaveLength(4), within);

    // Two wait their turn. One is suspended meanwhile, and the other taken out of the registry.
    const waiting = rows.filter((row) => !jobs.begun.includes(row.slug));
    const [suspended, gone] = waiting;
    if (waiting.length !== 2 || suspended === undefined || gone === undefined) {
      throw new Error("two workspaces were to wait their turn");
    }
    await suspend(suspended.id);
    await superuser.query("delete from workspaces where id = $1", [gone.id]);
    await superuser.query("select pg_notify('control_changed', $1)", [gone.id]);
    await vi.waitFor(() => {
      expect(registry.byId(suspended.id)?.state).toBe("suspended");
      expect(registry.byId(gone.id)).toBeUndefined();
    }, within);

    // Their turn comes: neither is built, and the four that were are awake.
    jobs.release();
    await vi.waitFor(() => expect(worker.awake()).toHaveLength(4), within);
    await worker.close();
    expect(jobs.begun).toHaveLength(4);
    expect(jobs.begun).not.toContain(suspended.slug);
    expect(jobs.begun).not.toContain(gone.slug);
    expect(jobs.most()).toBe(4);
    const awake = lines.filter((line) => line.msg === "workspace awake: its jobs run");
    expect(awake.map((line) => line.slug).sort()).toEqual([...jobs.begun].sort());
    expect(lines.some((line) => line.slug === "base")).toBe(false);
    // One thread of previews for all of them, the process's own.
    expect(jobs.threads.size).toBe(1);
    expect([...jobs.threads][0]).toBeInstanceOf(PreviewThread);
  });

  it("closes without building what still waited, after what was being built, and leaves none of it open", async () => {
    await invent(["w1", "w2", "w3", "w4"], "now");
    const registry = await registryOpened();
    const jobs = standIn();
    const worker = await working({ registry, build: jobs.build });
    await vi.waitFor(() => expect(worker.awake()).toHaveLength(4), within);
    // Four run; six more wake together, of which four are being built and two wait.
    jobs.hold();
    const late = await invent(["w5", "w6", "w7", "w8", "w9", "w10"], "never");
    for (const row of late) {
      await wake(row.slug);
    }
    await vi.waitFor(() => expect(jobs.begun).toHaveLength(8), within);
    await listening();

    sayEnds(jobs.events);
    const closing = worker.close().then(() => void jobs.events.push("closed"));
    await closingBegun();
    // It waits for the four being built: nothing that runs is closed yet, nothing it listens
    // with is ended, and it has not answered.
    expect(jobs.events).toEqual([]);
    jobs.release();
    await closing;

    // None was built after it was called. Those built while it closed are closed as each is
    // done; then the four that ran, the thread they drew with, and what it listened with.
    expect(jobs.begun).toHaveLength(8);
    const units = (names: readonly string[]): string[] =>
      names.map((name) => `unit ${name}`).sort();
    expect(jobs.events.slice(0, 4).sort()).toEqual(units(jobs.begun.slice(4)));
    expect(jobs.events.slice(4, 8).sort()).toEqual(units(["w1", "w2", "w3", "w4"]));
    expect(turnsOf(jobs.events.slice(8))).toEqual(["previews", "end console-awake", "closed"]);
    expect(worker.awake()).toEqual([]);
    // The registry it was handed is its owner's still, and open.
    expect(registry.all().length).toBeGreaterThan(0);
    await vi.waitFor(async () => expect(await sessions()).toEqual(["console-registry"]), within);
  });

  it("builds nothing where it is closed while it still asks their databases whether it may", async () => {
    await invent(["w1", "w2", "w3", "w4", "w5"], "now");
    await invent(["q1", "q2", "q3", "q4", "q5"], "never");
    const questions = await questionsHeld();
    // Four starts and four quiet ones' passes, each at the question it asks before its jobs are.
    const { worker, jobs } = await begun(
      async () => {
        const jobs = standIn();
        return { jobs, worker: await working({ build: jobs.build }) };
      },
      () => questions.asked(8),
    );
    const closing = worker.close();
    await closingBegun();
    await questions.answer();
    await closing;
    expect(jobs.begun).toEqual([]);
    expect(worker.awake()).toEqual([]);
  });

  it("builds no jobs for a workspace suspended while its database is asked, nor from a row that changed meanwhile", async () => {
    const rows = await invent(["held", "named"], "now");
    const quiet = await invent(["quiet"], "never");
    const [held, named] = rows;
    if (held === undefined || named === undefined || quiet[0] === undefined) {
      throw new Error("the workspaces are not there");
    }
    const registry = await registryOpened();
    const questions = await questionsHeld();
    const { worker, jobs, lines } = await begun(
      async () => {
        const jobs = standIn();
        const { logger, lines } = logged();
        // A start that failed is left alone for longer than the test takes: one whose row
        // changed did not fail.
        const worker = await working({
          registry,
          logger,
          build: jobs.build,
          tryAgainAfterMs: NEVER_MS,
        });
        return { worker, jobs, lines };
      },
      () => questions.asked(3),
    );
    await suspend(held.id);
    await suspend(quiet[0].id);
    await superuser.query("update workspaces set name = 'renamed' where id = $1", [named.id]);
    await superuser.query("select pg_notify('control_changed', $1)", [named.id]);
    await vi.waitFor(() => {
      expect(registry.byId(held.id)?.state).toBe("suspended");
      expect(registry.byId(quiet[0]?.id ?? "")?.state).toBe("suspended");
      expect(registry.byId(named.id)?.name).toBe("renamed");
    }, within);
    await questions.answer();
    // The one that is served still has its jobs, built once and from its row as it is now.
    await vi.waitFor(() => expect(worker.awake()).toEqual([named.id]), within);
    await questions.over();
    expect(jobs.begun).toEqual(["renamed"]);
    // Nothing is wrong with the others, and nothing is said to be, but of a server that was late.
    expect(
      lines.filter((line) => line.level !== 30 && line.why !== "its database did not answer"),
    ).toEqual([]);
  });

  it("passes over four quiet workspaces at once, and closed in a pass keeps the control database to the end", async () => {
    await invent(["q1", "q2", "q3", "q4", "q5", "q6"], "never");
    const { worker, jobs } = await begun(
      async () => {
        const jobs = standIn();
        jobs.hold();
        return { jobs, worker: await working({ build: jobs.build }) };
      },
      (one) => expect(one.jobs.begun).toHaveLength(4),
    );
    // Asked for a reading of the registry, it holds a session of the control database too.
    await vi.waitFor(async () => {
      await superuser.query("select pg_notify('control_changed', '')");
      expect(await sessions()).toEqual(
        expect.arrayContaining(["console-awake", "console-registry", "console-worker"]),
      );
    }, within);

    sayEnds(jobs.events);
    const closing = worker.close().then(() => void jobs.events.push("closed"));
    await closingBegun();
    // The pass under way is waited for: nothing is closed yet, the registry it reads least of all.
    expect(jobs.events).toEqual([]);
    jobs.release();
    await closing;

    // The two the pass had not come to are not built; the four are closed, each after its pass.
    // Then the thread of previews, the listening connection, the registry whole, and the control
    // database last: nothing of the registry is ended once the control database's turn has come.
    expect(jobs.begun).toHaveLength(4);
    expect(jobs.most()).toBe(4);
    expect(jobs.events.slice(0, 4).sort()).toEqual(jobs.begun.map((name) => `unit ${name}`).sort());
    expect(turnsOf(jobs.events.slice(4))).toEqual([
      "previews",
      "end console-awake",
      "end console-registry",
      "end console-worker",
      "closed",
    ]);
    await vi.waitFor(async () => expect(await sessions()).toEqual([]), within);
  });

  it("does not pass over a quiet workspace that woke while the pass had others before it", async () => {
    const quiet = await invent(["q1", "q2", "q3", "q4", "q5", "q6"], "never");
    // The passes follow one another, so that the second says that the first one is over.
    const { worker, jobs } = await begun(
      async () => {
        const jobs = standIn();
        jobs.hold();
        return { jobs, worker: await working({ build: jobs.build, quietPassEveryMs: 100 }) };
      },
      (one) => expect(one.jobs.begun).toHaveLength(4),
    );
    const [woken, still] = quiet.filter((row) => !jobs.begun.includes(row.slug));
    if (woken === undefined || still === undefined) {
      throw new Error("two quiet workspaces were to wait their turn");
    }
    // It has its jobs at once, which are being built, before its turn in the pass has come.
    await listening();
    await wake(woken.slug);
    await vi.waitFor(() => expect(jobs.begun).toContain(woken.slug), within);
    jobs.release();
    const times = (slug: string): number => jobs.begun.filter((name) => name === slug).length;
    await vi.waitFor(() => expect(times(still.slug)).toBeGreaterThanOrEqual(2), within);
    // Its turn came and went: no other set of its jobs was built beside those that run.
    expect(times(woken.slug)).toBe(1);
    expect(jobs.closed()).not.toContain(woken.slug);
    expect(worker.awake()).toEqual([woken.id]);
  });

  it("runs the jobs of as many workspaces as a process keeps, passes over the others in use, and hands on a place given up", async () => {
    const rows = await invent(["w1", "w2", "w3", "w4"], "now");
    const registry = await registryOpened();
    const jobs = standIn();
    const { logger, lines } = logged();
    const previewThread = new PreviewThread({ worker: PREVIEW_WORKER, logger });
    let worker: WorkspacesWorker | undefined;
    let most = 0;
    let looks = 0;
    worker = await working({
      config: {
        ...deployment.config,
        control: { ...deployment.config.control, awakeAtMost: 2 },
      },
      registry,
      previewThread,
      logger,
      build: jobs.build,
      // Read at every look and as each step is decided: how many are kept is counted at each.
      clock: {
        now: () => {
          looks += 1;
          most = Math.max(most, worker?.awake().length ?? 0);
          return new Date();
        },
      },
      lookEveryMs: 10,
      quietPassEveryMs: 20,
    });
    const slugOf = (id: string): string => rows.find((row) => row.id === id)?.slug ?? "";
    await vi.waitFor(() => expect(worker?.awake()).toHaveLength(2), within);
    const kept = worker.awake().map(slugOf);
    const others = rows.map((row) => row.slug).filter((slug) => !kept.includes(slug));
    // The two there is no room for have their passes, each set of jobs closed after it.
    const passed = jobs.closed().length;
    await vi.waitFor(
      () => expect(new Set(jobs.closed().slice(passed))).toEqual(new Set(others)),
      within,
    );
    expect(lines.find((line) => line.msg === NO_ROOM)).toMatchObject({
      level: 40,
      awakeAtMost: 2,
      passedOver: 2,
    });
    // Looked at again and again, a place is not taken from one that is in use: every such turn
    // would start its jobs anew.
    const before = looks;
    await vi.waitFor(() => expect(looks).toBeGreaterThan(before + 100), within);
    expect(worker.awake().map(slugOf)).toEqual(kept);
    // One gives its place up: another in use has it, and the third waits still.
    const [first] = rows.filter((row) => row.slug === kept[0]);
    await suspend(first?.id ?? "");
    await vi.waitFor(() => {
      const now = worker?.awake().map(slugOf) ?? [];
      expect(now).toHaveLength(2);
      expect(now).toContain(kept[1]);
      expect(others).toContain(now.find((slug) => slug !== kept[1]));
    }, within);
    expect(most).toBe(2);
    await worker.close();
    // The thread of previews it was handed is its owner's to close, as the registry is.
    expect([...jobs.threads]).toEqual([previewThread]);
    expect(jobs.events).not.toContain("previews");
    expect(registry.all().length).toBeGreaterThan(0);
    await previewThread.close();
  });

  it("goes on with the erasures of a workspace in use that has no room, until there is room for it", async () => {
    const rows = await invent(["w1", "w2"], "now");
    const registry = await registryOpened();
    const jobs = standIn();
    jobs.erase();
    let looks = 0;
    const worker = await working({
      config: {
        ...deployment.config,
        control: { ...deployment.config.control, awakeAtMost: 1 },
      },
      registry,
      build: jobs.build,
      clock: {
        now: () => {
          looks += 1;
          return new Date();
        },
      },
      lookEveryMs: 10,
      quietPassEveryMs: 20,
    });
    await vi.waitFor(() => expect(jobs.begun).toHaveLength(2), within);
    // Every look finds it in use with its jobs not running: its pass is not cut short for that.
    const before = looks;
    await vi.waitFor(() => expect(looks).toBeGreaterThan(before + 50), within);
    expect(worker.awake()).toHaveLength(1);
    expect(jobs.closed()).toEqual([]);
    // The other gives its place up: the pass ends for the jobs that are to run now.
    const [kept] = rows.filter((row) => worker.awake().includes(row.id));
    const [other] = rows.filter((row) => !worker.awake().includes(row.id));
    await setWorkspaceState(deployment.control, kept?.id ?? "", "suspended");
    await vi.waitFor(() => expect(worker.awake()).toEqual([other?.id]), within);
    expect(jobs.closed()).toEqual([kept?.slug, other?.slug]);
  });

  it("leaves a workspace whose jobs could not be started for a while, and tries again after it", async () => {
    await invent(["sound", "broken"], "now");
    let ahead = 0;
    let asked = 0;
    const { worker, jobs, lines } = await begun(
      async () => {
        const jobs = standIn(["broken"]);
        const { logger, lines } = logged();
        const worker = await working({
          logger,
          build: jobs.build,
          clock: {
            now: () => {
              asked += 1;
              return new Date(Date.now() + ahead);
            },
          },
          lookEveryMs: 10,
          tryAgainAfterMs: 60_000,
        });
        return { worker, jobs, lines };
      },
      (one) => {
        expect(one.worker.awake()).toHaveLength(1);
        expect(one.jobs.begun).toContain("broken");
      },
    );
    const tries = (): number => jobs.begun.filter((name) => name === "broken").length;
    expect(tries()).toBe(1);
    // Looked at again and again, it is not tried: the clock is read at every look.
    const before = asked;
    await vi.waitFor(() => expect(asked).toBeGreaterThan(before + 20), within);
    expect(tries()).toBe(1);
    expect(
      lines.filter((line) => line.msg === "a workspace's jobs could not be started"),
    ).toMatchObject([{ slug: "broken", level: 50 }]);
    // A minute on, once: and then left again. A try the server was late for is one too, and
    // another minute passes.
    await vi.waitFor(async () => {
      ahead += 61_000;
      await vi.waitFor(() => expect(tries()).toBe(2), soon);
    }, within);
    const after = asked;
    await vi.waitFor(() => expect(asked).toBeGreaterThan(after + 20), within);
    expect(tries()).toBe(2);
    expect(worker.awake()).toHaveLength(1);
  });

  it("tries one whose jobs could not be started again as soon as its row changed, whatever is left of that while", async () => {
    const [row] = await invent(["broken"], "now");
    if (row === undefined) {
      throw new Error("the workspace is not there");
    }
    const { worker, jobs } = await begun(
      async () => {
        const jobs = standIn(["broken"]);
        return { jobs, worker: await working({ build: jobs.build, tryAgainAfterMs: NEVER_MS }) };
      },
      (one) => expect(one.jobs.begun).toEqual(["broken"]),
    );
    await listening();
    expect(worker.awake()).toEqual([]);
    // Mended, by whoever keeps it. A try the server was late for fails too, and is made again as
    // the row changes again.
    await superuser.query("update workspaces set name = 'mended' where id = $1", [row.id]);
    await vi.waitFor(async () => {
      await wake(row.slug);
      await vi.waitFor(() => expect(worker.awake()).toEqual([row.id]), soon);
    }, within);
    expect(new Set(jobs.begun)).toEqual(new Set(["broken", "mended"]));
  });
});
