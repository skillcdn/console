import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { and, eq } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, drizzleOf } from "../db/client.js";
import { readJobs } from "../db/queries/plugin-board.js";
import { ensureWorkspace, type WorkspaceRecord } from "../db/queries/workspaces.js";
import { pluginJobs, workspaces } from "../db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { EndedWithThread } from "./ended.js";
import { NO_PLACE, WORK_ENDED } from "./host-room.js";
import { failsRepeatedly, PluginScheduler, type Scheduling } from "./scheduler.js";

// The scheduler against a real database: a job's lock held for as long as the job runs, whatever
// the server lets a transaction idle, so that two processes never run one job at once.

let testDatabase: TestDatabase;
let workspace: WorkspaceRecord;

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  workspace = await ensureWorkspace(testDatabase.database, { name: "Acme", now: new Date() });
});

afterAll(async () => {
  await testDatabase?.drop();
});

/** What one side waits for and the other opens. */
function gate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open() };
}

describe("the scheduler", () => {
  it("holds a job's lock for as long as the job runs, past the server's idle timeout", async () => {
    // Two processes, each with a pool whose idle transactions the server ends after a moment,
    // and a job that runs longer: the lock went with the session, and the second process ran the
    // job again while the first was still at it.
    const first = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 4,
      idleInTransactionMs: 200,
    });
    const second = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 4,
      idleInTransactionMs: 200,
    });
    try {
      let running = 0;
      let overlapped = false;
      let ran = 0;
      const jobs: Scheduling = {
        jobTargets: async () => [
          { key: "long", boardProjectId: undefined, jobs: { report: { every: "PT5M", at: null } } },
        ],
        runJob: async () => {
          running += 1;
          overlapped ||= running > 1;
          await sleep(700);
          ran += 1;
          running -= 1;
          return { ok: true, value: null };
        },
        recordFailure: async () => {},
        tellEnd: async () => {},
      };
      const warnings: string[] = [];
      const logger = pino(
        { level: "warn" },
        { write: (line: string) => warnings.push((JSON.parse(line) as { msg: string }).msg) },
      );
      let at = new Date("2026-11-08T09:00:00.000Z");
      const clock = { now: () => at };
      const one = new PluginScheduler({
        database: first,
        workspace: async () => workspace,
        plugins: jobs,
        clock,
        logger,
      });
      const two = new PluginScheduler({
        database: second,
        workspace: async () => workspace,
        plugins: jobs,
        clock,
        logger,
      });
      // The job is seen, and runs a period later.
      await one.tick();
      at = new Date(at.getTime() + 5 * 60_000);
      const ticking = one.tick();
      await sleep(450);
      await two.tick();
      await ticking;
      expect(overlapped).toBe(false);
      expect(ran).toBe(1);
      expect(warnings).toEqual([]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("runs a job once when another process ran it while this one was at the job before", async () => {
    // Each process reads a plugin's jobs once, then runs them one after another. One was at a
    // long job while the other ran the next one; it came to that job with what it had read
    // before, took the lock the other had let go, and ran it a second time.
    const first = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 4,
    });
    const second = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 4,
    });
    try {
      let quickRuns = 0;
      const atTheLongJob = gate();
      const longJobMayEnd = gate();
      const jobs: Scheduling = {
        jobTargets: async () => [
          {
            key: "twice",
            boardProjectId: undefined,
            jobs: { long: { every: "PT5M", at: null }, quick: { every: "PT5M", at: null } },
          },
        ],
        runJob: async (_key, name) => {
          if (name === "long") {
            atTheLongJob.open();
            await longJobMayEnd.opened;
          } else {
            quickRuns += 1;
          }
          return { ok: true, value: null };
        },
        recordFailure: async () => {},
        tellEnd: async () => {},
      };
      let at = new Date("2026-11-16T09:00:00.000Z");
      const clock = { now: () => at };
      const logger = pino({ level: "silent" });
      const one = new PluginScheduler({
        database: first,
        workspace: async () => workspace,
        plugins: jobs,
        clock,
        logger,
      });
      const two = new PluginScheduler({
        database: second,
        workspace: async () => workspace,
        plugins: jobs,
        clock,
        logger,
      });
      await one.tick();
      at = new Date(at.getTime() + 5 * 60_000);
      // The first is at the long job; the second finds it taken and runs the quick one.
      const ticking = one.tick();
      await atTheLongJob.opened;
      await two.tick();
      expect(quickRuns).toBe(1);
      longJobMayEnd.open();
      await ticking;
      expect(quickRuns).toBe(1);
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("keeps a job's period whatever its run takes, and skips the periods it was away for", async () => {
    // The scheduler looks once a minute, and a run ends after the tick that began it. Counted
    // from the end of the run, the next time fell just past the tick a period on, and a job of
    // five minutes ran every six, one of an hour every sixty-one.
    const started: string[] = [];
    let at = new Date("2026-11-14T09:00:30.000Z");
    const jobs: Scheduling = {
      jobTargets: async () => [
        { key: "steady", boardProjectId: undefined, jobs: { sync: { every: "PT5M", at: null } } },
      ],
      runJob: async () => {
        started.push(at.toISOString().slice(11, 19));
        at = new Date(at.getTime() + 5_000);
        return { ok: true, value: null };
      },
      recordFailure: async () => {},
      tellEnd: async () => {},
    };
    const scheduler = new PluginScheduler({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: jobs,
      clock: { now: () => at },
      logger: pino({ level: "silent" }),
    });
    // Seen at 09:00:30, so first due at 09:05:30; then a tick every minute, half past.
    await scheduler.tick();
    for (let minute = 1; minute <= 16; minute += 1) {
      at = new Date(Date.parse("2026-11-14T09:00:30.000Z") + minute * 60_000);
      await scheduler.tick();
    }
    expect(started).toEqual(["09:05:30", "09:10:30", "09:15:30"]);
    // Away for a quarter of an hour: one run when it is back, and the period goes on from the
    // time the job was due, not from the run.
    at = new Date("2026-11-14T09:33:30.000Z");
    await scheduler.tick();
    expect(started).toHaveLength(4);
    const row = (await readJobs(testDatabase.database, workspace.id, "steady")).find(
      (candidate) => candidate.name === "sync",
    );
    expect(row?.nextAt).toEqual(new Date("2026-11-14T09:35:30.000Z"));
  });

  it("runs a job at a time of day once, on the nights its hour is skipped and said twice", async () => {
    const zone = async (timeZone: string | null) =>
      await drizzleOf(testDatabase.database)
        .update(workspaces)
        .set({ timeZone })
        .where(eq(workspaces.id, workspace.id));
    const day = 24 * 60 * 60_000;
    /** When a job ran in the two days around a night, a pass every ten minutes but while the console was away. */
    const runsAround = async (key: string, night: string, away?: readonly [string, string]) => {
      const ran: string[] = [];
      let at = new Date(Date.parse(night) - day);
      const scheduler = new PluginScheduler({
        database: testDatabase.database,
        workspace: async () => workspace,
        plugins: {
          jobTargets: async () => [
            { key, boardProjectId: undefined, jobs: { nightly: { every: "P1D", at: "02:30" } } },
          ],
          runJob: async () => {
            ran.push(at.toISOString().slice(0, 16));
            return { ok: true, value: null };
          },
          recordFailure: async () => {},
          tellEnd: async () => {},
        },
        clock: { now: () => at },
        logger: pino({ level: "silent" }),
      });
      for (let minute = 0; minute <= 2 * 24 * 60; minute += 10) {
        at = new Date(Date.parse(night) - day + minute * 60_000);
        const time = at.toISOString().slice(11, 16);
        const isAway = away !== undefined && time > away[0] && time < away[1];
        if (!isAway || at.getTime() < Date.parse(night)) {
          await scheduler.tick();
        }
      }
      return ran;
    };
    await zone("Europe/Berlin");
    try {
      // From two to three on 28 March: just past the hour, and not at each pass before it.
      expect(await runsAround("spring", "2027-03-28T00:00:00.000Z")).toEqual([
        "2027-03-27T01:30",
        "2027-03-28T01:30",
      ]);
      // From three back to two on 31 October, which says half past two twice.
      expect(await runsAround("autumn", "2027-10-31T00:00:00.000Z")).toEqual([
        "2027-10-30T00:30",
        "2027-10-31T01:30",
      ]);
      // Also where the console came back between the two.
      expect(await runsAround("away", "2027-10-31T00:00:00.000Z", ["00:25", "01:05"])).toHaveLength(
        2,
      );
    } finally {
      await zone(null);
    }
  });

  it("leaves a job due that had no turn, with no failure written, and runs it on the next tick (ADR-0372)", async () => {
    const ends = [NO_PLACE, WORK_ENDED];
    let ran = 0;
    const failures: string[] = [];
    const jobs: Scheduling = {
      jobTargets: async () => [
        { key: "patient", boardProjectId: undefined, jobs: { sync: { every: "PT5M", at: null } } },
      ],
      runJob: async () => {
        const error = ends.shift();
        if (error !== undefined) {
          return { ok: false, error };
        }
        ran += 1;
        return { ok: true, value: null };
      },
      recordFailure: async (_key, _projectId, problem) => {
        failures.push(problem);
      },
      tellEnd: async () => {},
    };
    let at = new Date("2026-11-14T09:00:00.000Z");
    const scheduler = new PluginScheduler({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: jobs,
      clock: { now: () => at },
      logger: pino({ level: "silent" }),
    });
    const row = async () =>
      (await readJobs(testDatabase.database, workspace.id, "patient")).find(
        (candidate) => candidate.name === "sync",
      );
    await scheduler.tick();
    const due = (await row())?.nextAt;
    at = new Date("2026-11-14T09:05:00.000Z");
    for (let tick = 1; tick <= 2; tick += 1) {
      await scheduler.tick();
      expect(ran).toBe(0);
      expect(await row()).toMatchObject({
        nextAt: due,
        lastRunAt: undefined,
        failedSince: undefined,
      });
    }
    await scheduler.tick();
    expect(ran).toBe(1);
    expect((await row())?.lastOutcome).toBe("ok");
    expect(failures).toEqual([]);
  });

  it("tells of a job that ended with its plugin's thread why it was ended, by an event of its own or, where none is due, as of any other end", async () => {
    const said: unknown[][] = [];
    const told: unknown[][] = [];
    let at = new Date("2026-11-12T02:00:00.000Z");
    const scheduler = new PluginScheduler({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        jobTargets: async () => [
          { key: "greedy", boardProjectId: undefined, jobs: { sync: { every: "PT5M", at: null } } },
        ],
        runJob: async () => ({
          ok: false,
          error: new EndedWithThread("plugin.unavailable", { why: "memory", memoryMb: 64 }),
        }),
        recordFailure: async (...failure) => {
          said.push(failure);
        },
        tellEnd: async (...end) => {
          told.push(end);
        },
      },
      clock: { now: () => at },
      logger: pino({ level: "silent" }),
    });
    await scheduler.tick();
    at = new Date(at.getTime() + 5 * 60_000);
    await scheduler.tick();
    expect(said).toEqual([
      [
        "greedy",
        undefined,
        "the job sync failed (plugin.unavailable): the plugin was ended, it held more than the 64 MB of memory it may",
        { ended: { why: "memory", memoryMb: 64 }, during: { kind: "job", name: "sync" } },
      ],
    ]);
    expect(told).toEqual([]);
    // Within the hour of that one, which might have said anything of the job.
    at = new Date(at.getTime() + 5 * 60_000);
    await scheduler.tick();
    expect(said).toHaveLength(1);
    expect(told).toEqual([["greedy", { why: "memory", memoryMb: 64 }]]);
  });

  it("keeps since when a job has failed, run after run, and forgets it when the job goes well (ADR-0128)", async () => {
    // What the plugin's problems are read from: the first failure after the job went well is
    // where the run of failures began, a second failure running is one that keeps failing, and
    // one run that goes well ends it.
    const outcomes = [false, false, false, true, false];
    const jobs: Scheduling = {
      jobTargets: async () => [
        { key: "flaky", boardProjectId: undefined, jobs: { sync: { every: "PT5M", at: null } } },
      ],
      runJob: async () =>
        outcomes.shift() === true
          ? { ok: true, value: null }
          : { ok: false, error: { code: "plugin.failed", message: "it failed" } },
      recordFailure: async () => {},
      tellEnd: async () => {},
    };
    let at = new Date("2026-11-10T02:00:00.000Z");
    const scheduler = new PluginScheduler({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: jobs,
      clock: { now: () => at },
      logger: pino({ level: "silent" }),
    });
    const job = async () =>
      (await readJobs(testDatabase.database, workspace.id, "flaky")).find(
        (row) => row.name === "sync",
      );
    const next = async () => {
      at = new Date(at.getTime() + 5 * 60_000);
      await scheduler.tick();
      const row = await job();
      if (row === undefined) {
        throw new Error("the job has no row");
      }
      return row;
    };
    // Seen for the first time: nothing ran, nothing failed.
    await scheduler.tick();
    expect(await job()).toMatchObject({ lastOutcome: undefined, failedSince: undefined });

    const firstFailure = new Date(at.getTime() + 5 * 60_000);
    const once = await next();
    expect(once).toMatchObject({ lastOutcome: "failed", failedSince: firstFailure });
    expect(failsRepeatedly(once)).toBe(false);

    const twice = await next();
    expect(twice).toMatchObject({ lastOutcome: "failed", failedSince: firstFailure });
    expect(twice.lastRunAt?.getTime()).toBe(firstFailure.getTime() + 5 * 60_000);
    expect(failsRepeatedly(twice)).toBe(true);

    const thrice = await next();
    expect(thrice.failedSince).toEqual(firstFailure);
    expect(failsRepeatedly(thrice)).toBe(true);

    // It went well: the run of failures is over, and the next failure begins another.
    const well = await next();
    expect(well).toMatchObject({ lastOutcome: "ok", failedSince: undefined });
    expect(failsRepeatedly(well)).toBe(false);

    const again = await next();
    expect(again).toMatchObject({ lastOutcome: "failed", failedSince: again.lastRunAt });
    expect(failsRepeatedly(again)).toBe(false);
  });

  it("begins a run of failures at its first failure, whatever a worker of the version before left in the row (ADR-0128)", async () => {
    // While a deployment moves to this version, a worker of the one before still runs jobs: it
    // writes a run that went well as it always did, and knows nothing of `failed_since`, which
    // stays as the run of failures before it left it. The job's next failure is the first of a
    // new run, not one more of the run that ended: one failure, and no problem of its plugin.
    const outcomes = [false, false, false];
    const jobs: Scheduling = {
      jobTargets: async () => [
        { key: "rolling", boardProjectId: undefined, jobs: { sync: { every: "PT5M", at: null } } },
      ],
      runJob: async () =>
        outcomes.shift() === true
          ? { ok: true, value: null }
          : { ok: false, error: { code: "plugin.failed", message: "it failed" } },
      recordFailure: async () => {},
      tellEnd: async () => {},
    };
    let at = new Date("2026-11-12T02:00:00.000Z");
    const scheduler = new PluginScheduler({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: jobs,
      clock: { now: () => at },
      logger: pino({ level: "silent" }),
    });
    const job = async () => {
      const row = (await readJobs(testDatabase.database, workspace.id, "rolling")).find(
        (candidate) => candidate.name === "sync",
      );
      if (row === undefined) {
        throw new Error("the job has no row");
      }
      return row;
    };
    const next = async () => {
      at = new Date(at.getTime() + 5 * 60_000);
      await scheduler.tick();
      return job();
    };
    await scheduler.tick();
    const firstFailure = new Date(at.getTime() + 5 * 60_000);
    await next();
    const failing = await next();
    expect(failing.failedSince).toEqual(firstFailure);
    expect(failsRepeatedly(failing)).toBe(true);

    // The worker of before runs it, and it goes well: the row as that version writes it, the
    // last run, its outcome and the next time, and not a word of since when it failed.
    at = new Date(at.getTime() + 5 * 60_000);
    const wentWell = at;
    await drizzleOf(testDatabase.database)
      .update(pluginJobs)
      .set({
        lastRunAt: wentWell,
        lastOutcome: "ok",
        nextAt: new Date(wentWell.getTime() + 5 * 60_000),
        updatedAt: wentWell,
      })
      .where(
        and(
          eq(pluginJobs.workspaceId, workspace.id),
          eq(pluginJobs.pluginKey, "rolling"),
          eq(pluginJobs.name, "sync"),
        ),
      );
    expect(await job()).toMatchObject({ lastOutcome: "ok", failedSince: firstFailure });
    expect(failsRepeatedly(await job())).toBe(false);

    // Hours later it fails once, under this version.
    at = new Date(wentWell.getTime() + 6 * 60 * 60_000);
    const once = await next();
    expect(once.lastOutcome).toBe("failed");
    expect(once.failedSince).toEqual(once.lastRunAt);
    expect(once.failedSince?.getTime()).toBeGreaterThan(wentWell.getTime());
    expect(failsRepeatedly(once)).toBe(false);
  });
});
