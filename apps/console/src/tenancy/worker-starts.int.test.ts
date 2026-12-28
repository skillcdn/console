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
import { PREVIEW_WORKER, Previews } from "../previews/previews.js";
import type { buildWorkerUnit } from "../roles/worker.js";
import { workspacesOf } from "../testing/workspaces.js";
import { drawWorkspaceKeys, openWorkspaceKeys } from "./keys.js";
import { openRegistry, type WorkspaceRegistry } from "./registry.js";
import { NO_ROOM, startWorkspacesWorker, type WorkspacesWorker } from "./worker.js";

// How the `worker` starts and ends the jobs of many workspaces at once (ADR-0369): a few sets of
// jobs are started at a time and the others wait their turn, and a workspace is read again when
// its turn comes; closing waits for what is under way, builds nothing more, and ends things in
// an order. The workspaces here are rows of the registry and no more: each names the one
// database this file made, so that the worker asks a real database what schema it holds, and a
// stand-in takes the place of the jobs, which says when each was built and closed.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["base"]);
const NEVER_MS = 3_600_000;
const within = { timeout: 20_000, interval: 20 };

/** A session of the server's superuser at the control database, for what only a test writes. */
let superuser: Client;
let workers: WorkspacesWorker[] = [];
let registries: WorkspaceRegistry[] = [];
/** What lets go every build a test still holds, so that one that failed halfway closes too. */
let releases: (() => void)[] = [];

beforeAll(async () => {
  superuser = new Client({ connectionString: deployment.adminUrlOf(deployment.controlDatabase) });
  await superuser.connect();
  // The one made here is served to nobody in this file: its database is what the others name.
  const [base] = deployment.workspaces;
  if (base === undefined) {
    throw new Error("the workspace is not there");
  }
  await setWorkspaceState(deployment.control, base.id, "suspended");
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const release of releases) {
    release();
  }
  releases = [];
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
    const id = await newWorkspaceId(deployment.control);
    const drawn = drawWorkspaceKeys(deployment.config);
    expect(
      await insertWorkspaceRow(deployment.control, {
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
  const build: typeof buildWorkerUnit = async (config, _logger, shared = {}) => {
    const { name } = config.workspace;
    begun.push(name);
    const thread = shared.previews;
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
  // One whose control database is late to answer does not start, and is started again.
  const worker = await vi.waitFor(
    () =>
      startWorkspacesWorker({
        config: deployment.config,
        logger: pino({ level: "silent" }),
        lookEveryMs: NEVER_MS,
        quietPassEveryMs: NEVER_MS,
        ...options,
      }),
    within,
  );
  workers.push(worker);
  return worker;
}

/** The registry as a process holds it, opened by the test so that it knows what the worker has read. */
async function registryOpened(): Promise<WorkspaceRegistry> {
  const registry = await openRegistry({
    control: deployment.control,
    connectionString: deployment.config.control.url,
    logger: pino({ level: "silent" }),
  });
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
 */
function sayEnds(events: string[]): void {
  const end = Client.prototype.end;
  vi.spyOn(Client.prototype, "end").mockImplementation(function (this: Client, ...args) {
    const asked: unknown = Reflect.get(this, "connectionParameters");
    if (typeof asked === "object" && asked !== null) {
      const name: unknown = Reflect.get(asked, "application_name");
      if (
        Reflect.get(asked, "database") === deployment.controlDatabase &&
        typeof name === "string" &&
        name.startsWith("console-")
      ) {
        events.push(`end ${name}`);
      }
    }
    return Reflect.apply(end, this, args);
  });
}

/**
 * An answer of the server after a closing was asked for: whatever the closing does without
 * waiting for what the test holds has been done, or begun, by then.
 */
const closingBegun = (): Promise<unknown> => superuser.query("select 1");

describe("the worker's starts, over many workspaces", () => {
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
    await setWorkspaceState(deployment.control, suspended.id, "suspended");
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
    expect([...jobs.threads][0]).toBeInstanceOf(Previews);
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
    expect(jobs.events.slice(8)).toEqual(["previews", "end console-awake", "closed"]);
    expect(worker.awake()).toEqual([]);
    // The registry it was handed is its owner's still, and open.
    expect(registry.all().length).toBeGreaterThan(0);
    expect(await sessions()).toEqual(["console-registry"]);
  });

  it("passes over four quiet workspaces at once, and closed in a pass keeps the control database to the end", async () => {
    await invent(["q1", "q2", "q3", "q4", "q5", "q6"], "never");
    const jobs = standIn();
    jobs.hold();
    const worker = await working({ build: jobs.build });
    await vi.waitFor(() => expect(jobs.begun).toHaveLength(4), within);
    await listening();

    sayEnds(jobs.events);
    const closing = worker.close().then(() => void jobs.events.push("closed"));
    await closingBegun();
    // The pass under way is waited for: nothing is closed yet, the registry it reads least of all.
    expect(jobs.events).toEqual([]);
    jobs.release();
    await closing;

    // The two the pass had not come to are not built; the four are closed, each after its pass.
    // Then the thread of previews, the listening connection, the registry, and the control
    // database last.
    expect(jobs.begun).toHaveLength(4);
    expect(jobs.most()).toBe(4);
    expect(jobs.events.slice(0, 4).sort()).toEqual(jobs.begun.map((name) => `unit ${name}`).sort());
    expect(jobs.events.slice(4, 7)).toEqual([
      "previews",
      "end console-awake",
      "end console-registry",
    ]);
    const last = jobs.events.slice(7);
    expect(last.length).toBeGreaterThan(1);
    expect(last.at(-1)).toBe("closed");
    expect(new Set(last.slice(0, -1))).toEqual(new Set(["end console-worker"]));
    await vi.waitFor(async () => expect(await sessions()).toEqual([]), within);
  });

  it("runs the jobs of as many workspaces as a process keeps, passes over the others in use, and hands on a place given up", async () => {
    const rows = await invent(["w1", "w2", "w3", "w4"], "now");
    const registry = await registryOpened();
    const jobs = standIn();
    const { logger, lines } = logged();
    const previews = new Previews({ worker: PREVIEW_WORKER, logger });
    let worker: WorkspacesWorker | undefined;
    let most = 0;
    let looks = 0;
    worker = await working({
      config: {
        ...deployment.config,
        control: { ...deployment.config.control, awakeAtMost: 2 },
      },
      registry,
      previews,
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
    await vi.waitFor(() => expect(new Set(jobs.closed())).toEqual(new Set(others)), within);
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
    await setWorkspaceState(deployment.control, first?.id ?? "", "suspended");
    await vi.waitFor(() => {
      const now = worker?.awake().map(slugOf) ?? [];
      expect(now).toHaveLength(2);
      expect(now).toContain(kept[1]);
      expect(others).toContain(now.find((slug) => slug !== kept[1]));
    }, within);
    expect(most).toBe(2);
    await worker.close();
    // The thread of previews it was handed is its owner's to close, as the registry is.
    expect([...jobs.threads]).toEqual([previews]);
    expect(jobs.events).not.toContain("previews");
    expect(registry.all().length).toBeGreaterThan(0);
    await previews.close();
  });

  it("leaves a workspace whose jobs could not be started for a while, and tries again after it", async () => {
    await invent(["sound", "broken"], "now");
    const jobs = standIn(["broken"]);
    let ahead = 0;
    let asked = 0;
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
    const tries = (): number => jobs.begun.filter((name) => name === "broken").length;
    await vi.waitFor(() => {
      expect(worker.awake()).toHaveLength(1);
      expect(tries()).toBe(1);
    }, within);
    // Looked at again and again, it is not tried: the clock is read at every look.
    const before = asked;
    await vi.waitFor(() => expect(asked).toBeGreaterThan(before + 20), within);
    expect(tries()).toBe(1);
    expect(
      lines.filter((line) => line.msg === "a workspace's jobs could not be started"),
    ).toMatchObject([{ slug: "broken", level: 50 }]);
    // A minute on, once: and then left again.
    ahead = 61_000;
    await vi.waitFor(() => expect(tries()).toBe(2), within);
    const after = asked;
    await vi.waitFor(() => expect(asked).toBeGreaterThan(after + 20), within);
    expect(tries()).toBe(2);
    expect(worker.awake()).toHaveLength(1);
  });
});
