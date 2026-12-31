import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import {
  PLUGIN_CAPABILITIES,
  type PluginHookEvent,
  type PluginHookNotice,
} from "@skillcdn/console/plugin";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type Database, drizzleOf } from "../db/client.js";
import { moveWakeCursor, takeWakeCursor } from "../db/queries/board-wakes.js";
import { holdEventOrder, settledEnd } from "../db/queries/event-order.js";
import { recordEvent } from "../db/queries/events.js";
import { makeNotification } from "../db/queries/notifications.js";
import { beginCursor, emitPluginEvent, readCursor } from "../db/queries/plugin-board.js";
import { ensureWorkspace, type WorkspaceRecord } from "../db/queries/workspaces.js";
import { people, pluginEvents, projects } from "../db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import type { Logger } from "../logger.js";
import { type Dispatching, type DispatchTarget, PluginDispatcher } from "./dispatcher.js";
import { EndedWithThread } from "./ended.js";
import { NO_PLACE, WORK_ENDED } from "./host-room.js";
import type { CallResult } from "./protocol.js";
import { PluginScheduler } from "./scheduler.js";

// The dispatcher against a real database, with plugins of its own making: a few delivered to at
// a time, so that more plugins than the pool has connections are all delivered to and the pool
// keeps room for the rest; each plugin's lock held for as long as its delivery takes, whatever
// the server lets a transaction idle; and that lock apart from every job's.

let testDatabase: TestDatabase;
let workspace: WorkspaceRecord;

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  workspace = await ensureWorkspace(testDatabase.database, { name: "Acme", now: new Date() });
});

afterAll(async () => {
  await testDatabase?.drop();
});

const clock = { now: () => new Date() };
const delivered: CallResult = { ok: true, value: null };

/** A plugin that hears `ping` from `source`, and nothing else. */
function target(key: string, source: string): DispatchTarget {
  return {
    key,
    hooks: [`plugin:${source}:ping`],
    consent: ["events:plugins"],
    boardProjectId: undefined,
    projects: [],
  };
}

function plugins(
  targets: readonly DispatchTarget[],
  hook: (key: string, event: PluginHookEvent) => Promise<CallResult>,
): Dispatching {
  return {
    hookTargets: async () => [...targets],
    runHook: (key, _name, event) => hook(key, event),
    recordFailure: async () => {},
    tellEnd: async () => {},
  };
}

/** A logger whose warnings the test reads. */
function capture(): { logger: Logger; warnings: () => string[] } {
  const lines: { msg?: string }[] = [];
  const logger = pino(
    { level: "warn" },
    { write: (line: string) => lines.push(JSON.parse(line) as { msg?: string }) },
  );
  return { logger, warnings: () => lines.map((line) => line.msg ?? "") };
}

async function ping(source: string): Promise<number> {
  return emitPluginEvent(testDatabase.database, {
    workspaceId: workspace.id,
    key: source,
    kind: "ping",
    data: null,
    now: new Date(),
  });
}

function dispatcherOn(database: Database, through: Dispatching, logger: Logger): PluginDispatcher {
  return new PluginDispatcher({
    database,
    workspace: async () => workspace,
    plugins: through,
    clock,
    logger,
  });
}

/**
 * A change that is given its event's number and is slow to commit: resolves `numbered` once the
 * number is given, and commits when `commit` is called.
 */
function slowChange(write: (tx: Parameters<typeof recordEvent>[0]) => Promise<unknown>) {
  let commit: () => void = () => {};
  let wasNumbered: () => void = () => {};
  const mayCommit = new Promise<void>((resolve) => {
    commit = resolve;
  });
  const numbered = new Promise<void>((resolve) => {
    wasNumbered = resolve;
  });
  const done = drizzleOf(testDatabase.database).transaction(async (tx) => {
    await write(tx);
    wasNumbered();
    await mayCommit;
  });
  return { numbered, commit, done };
}

describe("the order of the streams the dispatcher reads (ADR-0125)", () => {
  it("delivers a plugin's event numbered before another and committed after it, in the order they were numbered", async () => {
    const heard: unknown[] = [];
    const { logger } = capture();
    const dispatcher = dispatcherOn(
      testDatabase.database,
      plugins([target("order-listener", "order-source")], async (_key, event) => {
        heard.push(event.data);
        return delivered;
      }),
      logger,
    );
    await dispatcher.dispatch();
    // As `emitPluginEvent` writes one, in a transaction held open past the next event's.
    const slow = slowChange(async (tx) => {
      await holdEventOrder(tx, "plugin");
      await tx.insert(pluginEvents).values({
        workspaceId: workspace.id,
        pluginKey: "order-source",
        kind: "ping",
        data: "numbered first",
        createdAt: new Date(),
      });
    });
    try {
      await slow.numbered;
      await emitPluginEvent(testDatabase.database, {
        workspaceId: workspace.id,
        key: "order-source",
        kind: "ping",
        data: "numbered second",
        now: new Date(),
      });
      await dispatcher.dispatch();
      // Nothing yet: the second is committed, and beyond what has settled.
      expect(heard).toEqual([]);
    } finally {
      slow.commit();
      await slow.done;
    }
    await dispatcher.dispatch();
    await dispatcher.dispatch();
    expect(heard).toEqual(["numbered first", "numbered second"]);
  });

  it("delivers a console event numbered before another and committed after it, the same", async () => {
    const heard: string[] = [];
    const { logger } = capture();
    const listener: DispatchTarget = {
      key: "order-console",
      hooks: ["console:plugin.failed"],
      consent: ["events:console"],
      boardProjectId: undefined,
      projects: [],
    };
    const dispatcher = dispatcherOn(
      testDatabase.database,
      plugins([listener], async (_key, event) => {
        heard.push(event.id);
        return delivered;
      }),
      logger,
    );
    await dispatcher.dispatch();
    // Two events the plugin itself caused, which concern it whatever it may read.
    const failure = (tx: Parameters<typeof recordEvent>[0], problem: string) =>
      recordEvent(tx, {
        workspaceId: workspace.id,
        kind: "plugin.failed",
        actor: undefined,
        plugin: "order-console",
        data: { key: "order-console", problem },
        now: new Date(),
      });
    let first = 0;
    const slow = slowChange(async (tx) => {
      first = await failure(tx, "numbered first");
    });
    let second = 0;
    try {
      await slow.numbered;
      second = await drizzleOf(testDatabase.database).transaction((tx) =>
        failure(tx, "numbered second"),
      );
      expect(second).toBeGreaterThan(first);
      await dispatcher.dispatch();
      expect(heard).toEqual([]);
    } finally {
      slow.commit();
      await slow.done;
    }
    await dispatcher.dispatch();
    await dispatcher.dispatch();
    expect(heard).toEqual([`console:${first}`, `console:${second}`]);
  });

  it("counts a hook the console could not call as a try that failed, and skips the event after the last with the failure recorded", async () => {
    const failures: string[] = [];
    const heard: unknown[] = [];
    const { logger, warnings } = capture();
    const dispatcher = new PluginDispatcher({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        hookTargets: async () => [target("gone-listener", "gone-source")],
        runHook: async (_key, _name, event) => {
          if (event.data === "never ready") {
            throw new Error("the host is gone");
          }
          heard.push(event.data);
          return delivered;
        },
        recordFailure: async (_key, _projectId, problem) => {
          failures.push(problem);
        },
        tellEnd: async () => {},
      },
      clock,
      logger,
      retries: 2,
      backoffMs: () => 0,
    });
    await dispatcher.dispatch();
    for (const data of ["never ready", "after it"]) {
      await emitPluginEvent(testDatabase.database, {
        workspaceId: workspace.id,
        key: "gone-source",
        kind: "ping",
        data,
        now: new Date(),
      });
    }
    // The first try leaves the plugin at the event; the second skips it and goes on.
    await dispatcher.dispatch();
    expect([heard, failures]).toEqual([[], []]);
    await dispatcher.dispatch();
    expect(heard).toEqual(["after it"]);
    expect(failures).toEqual([
      expect.stringMatching(
        /^the hook plugin:gone-source:ping failed 2 times on plugin event \d+ \(plugin\.failed\); the event was skipped$/,
      ),
    ]);
    expect(warnings().filter((line) => line === "a hook could not be called")).toHaveLength(2);
  });
});

describe("a hook that ended with its plugin's thread", () => {
  it("is told of with why the thread was ended, once its event is skipped", async () => {
    const said: unknown[][] = [];
    const { logger } = capture();
    const dispatcher = new PluginDispatcher({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        hookTargets: async () => [target("greedy-listener", "greedy-source")],
        runHook: async () => ({
          ok: false,
          error: new EndedWithThread("plugin.timeout", { why: "time", seconds: 30 }),
        }),
        recordFailure: async (_key, _projectId, ...failure) => {
          said.push(failure);
        },
        tellEnd: async () => {},
      },
      clock,
      logger,
      retries: 1,
    });
    await dispatcher.dispatch();
    await emitPluginEvent(testDatabase.database, {
      workspaceId: workspace.id,
      key: "greedy-source",
      kind: "ping",
      data: "too much",
      now: new Date(),
    });
    await dispatcher.dispatch();
    expect(said).toEqual([
      [
        expect.stringMatching(
          /^the hook plugin:greedy-source:ping failed 1 times on plugin event \d+ \(plugin\.timeout\); the event was skipped: the plugin was ended, a call into it ran past its 30 seconds$/,
        ),
        {
          ended: { why: "time", seconds: 30 },
          during: { kind: "hook", name: "plugin:greedy-source:ping" },
        },
      ],
    ]);
  });

  it("is told of as any other end once its event is over, where a later try goes well, whoever makes that, and not before", async () => {
    const memory = { why: "memory", memoryMb: 64 } as const;
    const tries: CallResult[] = [
      { ok: false, error: new EndedWithThread("plugin.unavailable", memory) },
      { ok: false, error: { code: "plugin.unavailable", message: "Its host is let be." } },
      delivered,
      delivered,
    ];
    const told: unknown[][] = [];
    const failures: string[] = [];
    const { logger } = capture();
    const options = {
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        hookTargets: async () => [target("mending-listener", "mending-source")],
        runHook: async () => tries.shift() ?? delivered,
        recordFailure: async (_key, _projectId, problem) => {
          failures.push(problem);
        },
        tellEnd: async (...end) => {
          told.push(end);
        },
      } satisfies Dispatching,
      clock,
      logger,
      backoffMs: () => 0,
    };
    // Each by a process of its own, which knows of the tries before what stands in the database.
    const pass = () => new PluginDispatcher(options).dispatch();
    await pass();
    await ping("mending-source");
    await pass();
    await pass();
    expect([tries.length, told]).toEqual([2, []]);
    await pass();
    expect(told).toEqual([["mending-listener", memory]]);
    // Once: the next event goes well by itself.
    await ping("mending-source");
    await pass();
    expect([tries.length, told.length, failures]).toEqual([0, 1, []]);
  });
});

describe("a hook that had no turn (ADR-0372)", () => {
  it("is called again by the next pass, with no try counted and nothing recorded", async () => {
    // More such ends than a hook has tries, and no wait between them: the event is not skipped.
    const ends = [NO_PLACE, WORK_ENDED, NO_PLACE];
    const heard: unknown[] = [];
    const failures: string[] = [];
    const { logger, warnings } = capture();
    const dispatcher = new PluginDispatcher({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        hookTargets: async () => [target("turn-listener", "turn-source")],
        runHook: async (_key, _name, event) => {
          const error = ends.shift();
          if (error !== undefined) {
            return { ok: false, error };
          }
          heard.push(event.data);
          return delivered;
        },
        recordFailure: async (_key, _projectId, problem) => {
          failures.push(problem);
        },
        tellEnd: async () => {},
      },
      clock,
      logger,
      retries: 2,
    });
    await dispatcher.dispatch();
    await emitPluginEvent(testDatabase.database, {
      workspaceId: workspace.id,
      key: "turn-source",
      kind: "ping",
      data: "still to hear",
      now: new Date(),
    });
    for (let pass = 1; pass <= 3; pass += 1) {
      await dispatcher.dispatch();
      expect(heard).toEqual([]);
    }
    await dispatcher.dispatch();
    expect(heard).toEqual(["still to hear"]);
    expect(failures).toEqual([]);
    expect(warnings()).toEqual([]);
  });
});

describe("the dispatcher", () => {
  it("delivers to more plugins with hooks than the pool has connections, each hook free to use the pool", async () => {
    // Six plugins on a pool of four. Side by side, each held a connection for its lock and waited
    // for another for its queries, until every one of them ran out of time.
    const keys = ["pool-a", "pool-b", "pool-c", "pool-d", "pool-e", "pool-f"];
    const heard: string[] = [];
    const { logger, warnings } = capture();
    const dispatcher = dispatcherOn(
      testDatabase.database,
      plugins(
        keys.map((key) => target(key, "pool-source")),
        async (key) => {
          // A hook's calls on ctx take connections of the same pool.
          if (await testDatabase.database.ping()) {
            heard.push(key);
          }
          return delivered;
        },
      ),
      logger,
    );
    await dispatcher.dispatch();
    await ping("pool-source");
    await dispatcher.dispatch();
    expect(heard.sort()).toEqual(keys);
    expect(warnings()).toEqual([]);
  });

  it("delivers to a quarter of the pool's connections at once, at least one", async () => {
    const keys = ["lane-a", "lane-b", "lane-c", "lane-d", "lane-e", "lane-f"];
    for (const [connections, lanes] of [
      [4, 1],
      [10, 2],
    ] as const) {
      const database = createDatabase({
        connectionString: testDatabase.connectionString,
        maxConnections: connections,
      });
      try {
        let inFlight = 0;
        let most = 0;
        const { logger } = capture();
        const dispatcher = dispatcherOn(
          database,
          plugins(
            keys.map((key) => target(`${key}-${connections}`, `lane-source-${connections}`)),
            async () => {
              inFlight += 1;
              most = Math.max(most, inFlight);
              // Stays until as many as may are under way, however slowly the machine begins the
              // next one, and a moment longer, in which one too many would show.
              const deadline = Date.now() + 10_000;
              while (most < lanes && Date.now() < deadline) await sleep(5);
              await sleep(50);
              inFlight -= 1;
              return delivered;
            },
          ),
          logger,
        );
        await dispatcher.dispatch();
        await ping(`lane-source-${connections}`);
        await dispatcher.dispatch();
        expect({ connections, most }).toEqual({ connections, most: lanes });
      } finally {
        await database.close();
      }
    }
  });

  it("holds a plugin's lock for as long as its delivery takes, past the server's idle timeout", async () => {
    // Two processes, each with a pool whose idle transactions the server ends after a moment,
    // and a hook that takes longer: the lock went with the session, and the second process
    // delivered the same event while the first was still at it.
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
      const heard: string[] = [];
      const through = plugins([target("slow", "slow-source")], async (_key, event) => {
        running += 1;
        overlapped ||= running > 1;
        await sleep(700);
        heard.push(event.id);
        running -= 1;
        return delivered;
      });
      const { logger, warnings } = capture();
      const one = dispatcherOn(first, through, logger);
      const two = dispatcherOn(second, through, logger);
      await one.dispatch();
      const id = await ping("slow-source");
      const delivering = one.dispatch();
      await sleep(450);
      await two.dispatch();
      await delivering;
      expect(overlapped).toBe(false);
      expect(heard).toEqual([`plugin:${id}`]);
      expect(warnings()).toEqual([]);
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("delivers to a plugin while its job named dispatch runs: no job shares a plugin's lock", async () => {
    const heard: string[] = [];
    let entered: () => void = () => {};
    const jobEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let finish: () => void = () => {};
    const jobDone = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let at = new Date("2026-11-08T09:00:00.000Z");
    const { logger, warnings } = capture();
    const scheduler = new PluginScheduler({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        jobTargets: async () => [
          {
            key: "both",
            boardProjectId: undefined,
            jobs: { dispatch: { every: "PT5M", at: null } },
          },
        ],
        runJob: async () => {
          entered();
          await jobDone;
          return delivered;
        },
        recordFailure: async () => {},
        tellEnd: async () => {},
      },
      clock: { now: () => at },
      logger,
    });
    const dispatcher = dispatcherOn(
      testDatabase.database,
      plugins([target("both", "both-source")], async (_key, event) => {
        heard.push(event.id);
        return delivered;
      }),
      logger,
    );
    await dispatcher.dispatch();
    // The scheduler sees the job, which runs a period later, and holds its lock while it runs.
    await scheduler.tick();
    at = new Date(at.getTime() + 5 * 60_000);
    const running = scheduler.tick();
    await jobEntered;
    const id = await ping("both-source");
    await dispatcher.dispatch();
    finish();
    await running;
    expect(heard).toEqual([`plugin:${id}`]);
    expect(warnings()).toEqual([]);
  });
});

describe("the projects a plugin is on", () => {
  it("are those the administrator named, and it hears what happens there with no page of its own in one", async () => {
    const database = testDatabase.database;
    const made = await drizzleOf(database)
      .insert(projects)
      .values(
        ["placed-on", "elsewhere"].map((key) => ({
          workspaceId: workspace.id,
          key,
          name: key,
        })),
      )
      .returning({ id: projects.id, key: projects.key });
    const idOf = (key: string) => made.find((project) => project.key === key)?.id ?? "";
    const heard = new Map<string, string[]>();
    const { logger, warnings } = capture();
    // A target names no page and no collection: where the plugin is placed is all there is.
    const listener = (key: string, on: DispatchTarget["projects"]): DispatchTarget => ({
      key,
      hooks: ["console:task.created"],
      consent: ["events:console"],
      boardProjectId: undefined,
      projects: on,
    });
    const dispatcher = dispatcherOn(
      database,
      plugins(
        [listener("on-all", "all"), listener("on-one", ["placed-on"]), listener("on-none", [])],
        async (key, event) => {
          heard.set(key, [...(heard.get(key) ?? []), event.id]);
          return delivered;
        },
      ),
      logger,
    );
    await dispatcher.dispatch();
    const created = (key: string) =>
      drizzleOf(database).transaction((tx) =>
        recordEvent(tx, {
          workspaceId: workspace.id,
          projectId: idOf(key),
          kind: "task.created",
          actor: undefined,
          data: {},
          now: new Date(),
        }),
      );
    const here = await created("placed-on");
    const there = await created("elsewhere");
    await dispatcher.dispatch();
    expect(heard.get("on-all")).toEqual([`console:${here}`, `console:${there}`]);
    expect(heard.get("on-one")).toEqual([`console:${here}`]);
    expect(heard.get("on-none")).toBeUndefined();
    expect(warnings()).toEqual([]);
  });
});

describe("an erasure that was asked for (ADR-0406)", () => {
  it("is told to a plugin that reads the directory, and to no other, whatever else it holds", async () => {
    const hooks = ["console:person.erasure_asked", "console:person.erasure_called_off"];
    const others = PLUGIN_CAPABILITIES.filter((one) => one !== "people:read:all");
    const heard: string[] = [];
    const { logger } = capture();
    const dispatcher = new PluginDispatcher({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        ...plugins([], async (key, event) => {
          heard.push(`${key} ${event.kind}`);
          return delivered;
        }),
        hookTargets: async () =>
          [
            { key: "reads-everyone", consent: ["events:console", "people:read:all"] },
            { key: "reads-no-directory", consent: others },
          ].map((one) => ({ ...one, hooks, boardProjectId: undefined, projects: "all" as const })),
      },
      clock,
      logger,
    });
    await dispatcher.dispatch();
    let last = 0;
    for (const kind of ["person.erasure_asked", "person.erasure_called_off"] as const) {
      last = await drizzleOf(testDatabase.database).transaction((tx) =>
        recordEvent(tx, {
          workspaceId: workspace.id,
          kind,
          actor: undefined,
          data: { login: "bob" },
          now: new Date(),
        }),
      );
    }
    // One that hears whom the console told of an event waits for the board's own pass to have read it.
    await drizzleOf(testDatabase.database).transaction(async (tx) => {
      await takeWakeCursor(tx, workspace.id, new Date());
      await moveWakeCursor(tx, workspace.id, last, new Date());
    });
    await dispatcher.dispatch();
    expect(
      (await readCursor(testDatabase.database, workspace.id, "reads-no-directory"))?.consoleAfter,
    ).toBe(last);
    expect(heard).toEqual(hooks.map((hook) => `reads-everyone ${hook}`));
  });
});

describe("a plugin enabled again (ADR-0353)", () => {
  /** What the board's feed says of it, or of a member erased; answers the line's number. */
  const said = (
    kind: "plugin.enabled" | "plugin.disabled" | "person.erased" | "person.updated",
    plugin?: string,
  ) =>
    drizzleOf(testDatabase.database).transaction((tx) =>
      recordEvent(tx, {
        workspaceId: workspace.id,
        kind,
        actor: undefined,
        plugin,
        data: {},
        now: new Date(),
      }),
    );
  /** A plugin that hears of erasures and of members changed, told by `answer` how its hook goes. */
  const hearing = (key: string, answer: (event: PluginHookEvent) => CallResult) => {
    const heard: string[] = [];
    const failures: string[] = [];
    let on = true;
    const listener: DispatchTarget = {
      key,
      hooks: ["console:person.erased", "console:person.updated"],
      consent: ["events:console", "people:read:all"],
      boardProjectId: undefined,
      projects: "all",
    };
    const { logger } = capture();
    const dispatcher = new PluginDispatcher({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins: {
        ...plugins([], async (_key, event) => {
          heard.push(`${event.id} ${event.attempt}`);
          return answer(event);
        }),
        hookTargets: async () => (on ? [listener] : []),
        recordFailure: async (_key, _projectId, problem) => {
          failures.push(problem);
        },
      },
      clock,
      logger,
      retries: 2,
      backoffMs: () => 0,
    });
    return {
      heard,
      failures,
      turn: (to: boolean) => {
        on = to;
      },
      pass: () => dispatcher.dispatch(),
      /** As many passes as there is something to do in, and one more. */
      settle: async () => {
        for (let pass = 0; pass < 6; pass += 1) {
          await dispatcher.dispatch();
        }
      },
    };
  };

  it("is told of the members erased while it was off, in their order and with the tries of any event, and of nothing else that passed", async () => {
    const key = "off-and-on";
    let refused: string | undefined;
    const plugin = hearing(key, (event) =>
      event.id === refused
        ? { ok: false, error: { code: "plugin.failed", message: "not today" } }
        : delivered,
    );
    await said("plugin.enabled", key);
    await plugin.settle();
    const before = await said("person.erased");
    await plugin.settle();
    expect(plugin.heard).toEqual([`console:${before} 1`]);

    await said("plugin.disabled", key);
    plugin.turn(false);
    await said("person.updated");
    const first = await said("person.erased");
    await said("person.updated");
    const second = await said("person.erased");
    await said("person.updated");
    refused = `console:${first}`;
    // Enabled again, with its cursor where it stood, and something happens before the next pass.
    await said("plugin.enabled", key);
    plugin.turn(true);
    const change = await said("person.updated");
    const third = await said("person.erased");
    plugin.heard.length = 0;
    await plugin.settle();
    expect(plugin.heard).toEqual([
      `console:${first} 1`,
      `console:${first} 2`,
      `console:${second} 1`,
      `console:${change} 1`,
      `console:${third} 1`,
    ]);
    expect(plugin.failures).toEqual([
      `the hook console:person.erased failed 2 times on event ${first} (plugin.failed); the event was skipped`,
    ]);
  });

  it("hears of what happened since it is on again in the pass that tells it of the erased", async () => {
    const key = "off-and-on-in-one";
    const plugin = hearing(key, () => delivered);
    await said("plugin.enabled", key);
    await plugin.settle();
    await said("plugin.disabled", key);
    plugin.turn(false);
    const erased = await said("person.erased");
    await said("person.updated");
    await said("plugin.enabled", key);
    plugin.turn(true);
    const change = await said("person.updated");
    await plugin.pass();
    expect(plugin.heard).toEqual([`console:${erased} 1`, `console:${change} 1`]);
  });

  it("goes on where it was enabled again once nobody was erased meanwhile", async () => {
    const key = "off-for-nothing";
    const plugin = hearing(key, () => delivered);
    await said("plugin.enabled", key);
    await plugin.settle();
    await said("plugin.disabled", key);
    plugin.turn(false);
    await said("person.updated");
    await said("plugin.enabled", key);
    plugin.turn(true);
    await plugin.settle();
    expect(plugin.heard).toEqual([]);
    const cursor = await readCursor(testDatabase.database, workspace.id, key);
    const newest = await said("person.updated");
    // Its place is behind what passed, so that no pass looks through it again.
    expect(cursor?.consoleAfter).toBe(newest - 1);
    await plugin.settle();
    expect(plugin.heard).toEqual([`console:${newest} 1`]);
  });

  it("is told once of an erasure that a pass told it of while its enabling was being written", async () => {
    const key = "on-beside-a-pass";
    const plugin = hearing(key, () => delivered);
    await said("plugin.enabled", key);
    await plugin.settle();
    await said("plugin.disabled", key);
    const erased = await said("person.erased");
    await said("plugin.enabled", key);
    // As enabling writes it: the place is read, and a pass comes before it is written.
    const stood = await readCursor(testDatabase.database, workspace.id, key);
    await plugin.settle();
    await beginCursor(testDatabase.database, {
      workspaceId: workspace.id,
      key,
      consoleAfter: stood?.consoleAfter ?? 0,
      pluginAfter: 0,
      now: new Date(),
    });
    await plugin.settle();
    expect(plugin.heard).toEqual([`console:${erased} 1`]);
  });

  it("is told of an erasure under way as it is enabled again before one that is there already and numbered behind it", async () => {
    const key = "on-beside-an-erasure";
    const plugin = hearing(key, () => delivered);
    await said("plugin.enabled", key);
    await plugin.settle();
    await said("plugin.disabled", key);
    // The stream settles behind its place, so that there is something to read before the change.
    expect(await settledEnd(testDatabase.database, "console")).toBeDefined();
    let under = 0;
    const change = slowChange(async (tx) => {
      under = await recordEvent(tx, {
        workspaceId: workspace.id,
        kind: "person.erased",
        actor: undefined,
        data: {},
        now: new Date(),
      });
    });
    await change.numbered;
    const second = await said("person.erased");
    await said("plugin.enabled", key);
    await plugin.settle();
    const early = [...plugin.heard];
    change.commit();
    await change.done;
    expect(early).toEqual([]);
    await plugin.settle();
    expect(plugin.heard).toEqual([`console:${under} 1`, `console:${second} 1`]);
  });

  it("enabled for the first time, hears of a change that was under way then, numbered before its enabling", async () => {
    const key = "on-at-first";
    const plugin = hearing(key, () => delivered);
    // Nothing before it began is its to hear of, an erasure neither.
    await said("person.erased");
    await plugin.settle();
    let under = 0;
    const change = slowChange(async (tx) => {
      under = await recordEvent(tx, {
        workspaceId: workspace.id,
        kind: "person.updated",
        actor: undefined,
        data: {},
        now: new Date(),
      });
    });
    await change.numbered;
    await said("plugin.enabled", key);
    change.commit();
    await change.done;
    await plugin.settle();
    expect(plugin.heard).toEqual([`console:${under} 1`]);
  });
});

describe("whom the console told of an event, for a plugin that carries it elsewhere (ADR-0157)", () => {
  it("hands it with the event once the board's pass has read it, and hears nothing of it before", async () => {
    const database = testDatabase.database;
    const [person] = await drizzleOf(database)
      .insert(people)
      .values({
        workspaceId: workspace.id,
        host: "gh",
        hostAccountId: "9001",
        login: "told-of-it",
        lastLoginAt: new Date(),
      })
      .returning({ id: people.id });
    const personId = person?.id ?? "";
    const heard = new Map<string, unknown[]>();
    const { logger, warnings } = capture();
    const listener = (key: string, consent: readonly string[]): DispatchTarget => ({
      key,
      hooks: ["console:plugin.enabled"],
      consent: [...consent],
      boardProjectId: undefined,
      projects: [],
    });
    const dispatcher = dispatcherOn(
      database,
      plugins(
        [
          listener("told-carrier", ["events:console", "notifications:read"]),
          listener("told-plain", ["events:console"]),
        ],
        async (key, event) => {
          heard.set(key, [...(heard.get(key) ?? []), event.data]);
          return delivered;
        },
      ),
      logger,
    );
    // The first pass begins each plugin at the end of the streams.
    await dispatcher.dispatch();
    const happened = (key: string) =>
      drizzleOf(database).transaction((tx) =>
        recordEvent(tx, {
          workspaceId: workspace.id,
          kind: "plugin.enabled",
          actor: undefined,
          plugin: key,
          data: {},
          now: new Date(),
        }),
      );
    const first = await happened("told-carrier");
    const second = await happened("told-plain");
    await dispatcher.dispatch();
    // The one that is handed whom the console told waits for the board's pass; the other does not.
    expect(heard.get("told-carrier")).toBeUndefined();
    expect(heard.get("told-plain")).toEqual([{}]);
    // The board's pass reads the first event, and tells someone of it: woken by the console
    // itself, and told because they turned the thing on themselves, which the list says too.
    await drizzleOf(database).transaction(async (tx) => {
      await takeWakeCursor(tx, workspace.id, new Date());
      await makeNotification(tx, {
        workspaceId: workspace.id,
        personId,
        eventId: first,
        kind: "agent",
        followed: true,
        woken: true,
        projectId: undefined,
        taskId: undefined,
        decisionId: undefined,
        aboutId: undefined,
        createdAt: new Date(),
      });
      await moveWakeCursor(tx, workspace.id, first, new Date());
    });
    await dispatcher.dispatch();
    expect(heard.get("told-carrier")).toEqual([
      { told: [{ personId, kind: "agent", woken: true, followed: true }] },
    ]);
    // The next waits for the pass in its turn, and is handed an empty list where nobody was
    // told of it: a list, and not one left out.
    await drizzleOf(database).transaction((tx) =>
      moveWakeCursor(tx, workspace.id, second, new Date()),
    );
    const third = await happened("told-carrier");
    await dispatcher.dispatch();
    expect(heard.get("told-carrier")).toHaveLength(1);
    await drizzleOf(database).transaction((tx) =>
      moveWakeCursor(tx, workspace.id, third, new Date()),
    );
    await dispatcher.dispatch();
    expect(heard.get("told-carrier")?.[1]).toEqual({ told: [] });
    // Whoever is not handed it is handed none, whatever the pass has read.
    expect(heard.get("told-plain")).toEqual([{}]);
    expect(warnings()).toEqual([]);
  });

  it("hands it the events of no project that members are told of, and to no plugin that does not carry", async () => {
    const database = testDatabase.database;
    const heard = new Map<string, string[]>();
    const { logger, warnings } = capture();
    const KINDS = [
      "plugin.notified",
      "workspace.notified",
      // Whoever is to act on it is told by the one before (ADR-0404); it is heard as it was.
      "workspace.directory_changed",
      "agent.state_changed",
    ] as const;
    const listener = (key: string, consent: readonly string[]): DispatchTarget => ({
      key,
      hooks: KINDS.map((kind) => `console:${kind}` as const),
      consent: [...consent],
      boardProjectId: undefined,
      projects: "all",
    });
    const dispatcher = dispatcherOn(
      database,
      plugins(
        [
          listener("carries", ["events:console", "notifications:read"]),
          listener("listens", ["events:console"]),
        ],
        async (key, event) => {
          heard.set(key, [...(heard.get(key) ?? []), event.kind]);
          return delivered;
        },
      ),
      logger,
    );
    await dispatcher.dispatch();
    await drizzleOf(database).transaction(async (tx) => {
      let last = 0;
      for (const kind of KINDS) {
        // Another plugin's own step among them: whom the console told is not the asking plugin's alone.
        last = await recordEvent(tx, {
          workspaceId: workspace.id,
          kind,
          actor: undefined,
          ...(kind === "plugin.notified" ? { plugin: "another" } : {}),
          data: {},
          now: new Date(),
        });
      }
      await takeWakeCursor(tx, workspace.id, new Date());
      await moveWakeCursor(tx, workspace.id, last, new Date());
    });
    await dispatcher.dispatch();
    // How an agent account stands is a member's directory to read, and no part of this.
    expect(heard.get("carries")).toEqual([
      "console:plugin.notified",
      "console:workspace.notified",
      "console:workspace.directory_changed",
    ]);
    expect(heard.get("listens")).toBeUndefined();
    expect(warnings()).toEqual([]);
  });

  it("hands it what the console itself tells whole, in each language (ADR-0404)", async () => {
    const database = testDatabase.database;
    const heard: PluginHookEvent[] = [];
    const { logger } = capture();
    const kind = "workspace.notified";
    const dispatcher = dispatcherOn(
      database,
      plugins(
        [
          {
            key: "carries",
            hooks: [`console:${kind}`],
            consent: ["events:console", "notifications:read"],
            boardProjectId: undefined,
            projects: "all",
          },
        ],
        async (_, event) => {
          heard.push(event);
          return delivered;
        },
      ),
      logger,
    );
    await dispatcher.dispatch();
    await drizzleOf(database).transaction(async (tx) => {
      const last = await recordEvent(tx, {
        workspaceId: workspace.id,
        kind,
        actor: undefined,
        data: {
          standing: {
            key: "plugin",
            item: "club",
            state: "stands",
            what: "failed",
            tone: "warning",
            name: "Club",
            since: "2026-11-10T00:30:00.000Z",
            problems: ["it did not load: Error: no such file"],
            reasons: [{ why: "load", said: "Error: no such file" }],
          },
          members: 1,
        },
        now: new Date(),
      });
      await takeWakeCursor(tx, workspace.id, new Date());
      await moveWakeCursor(tx, workspace.id, last, new Date());
    });
    await dispatcher.dispatch();
    expect(heard).toHaveLength(1);
    expect(heard[0]?.project).toBeNull();
    const { notice } = (heard[0]?.data ?? {}) as { readonly notice?: PluginHookNotice };
    expect(notice).toMatchObject({
      key: "plugin",
      item: "club",
      state: "stands",
      tone: "warning",
      page: "/settings/plugins/club",
      name: { en: "A plugin does not work", ko: "플러그인이 작동하지 않습니다" },
      action: { en: "Open the plugin", ko: "플러그인 열기" },
    });
    // Why, in each language and without what its code said.
    expect(notice?.description?.en).toMatch(/^Club does not work\. It could not start\. /);
    expect(notice?.description?.ko).toMatch(
      /^Club[이가] 작동하지 않습니다\. 시작하지 못했습니다\. /,
    );
    expect(JSON.stringify(notice)).not.toContain("no such file");
  });

  it("hands it what it tells of an agent account whole as well, to whoever hears how those stand (ADR-0404)", async () => {
    const database = testDatabase.database;
    const heard: PluginHookEvent[] = [];
    const { logger } = capture();
    const KINDS = ["agent.state_changed", "agent.move_changed"] as const;
    const dispatcher = dispatcherOn(
      database,
      plugins(
        [
          {
            key: "carries-accounts",
            hooks: KINDS.map((kind) => `console:${kind}` as const),
            consent: ["events:console", "notifications:read", "people:read:all"],
            boardProjectId: undefined,
            projects: "all",
          },
          {
            key: "reads-accounts",
            hooks: KINDS.map((kind) => `console:${kind}` as const),
            consent: ["events:console", "people:read:all"],
            boardProjectId: undefined,
            projects: "all",
          },
        ],
        async (key, event) => {
          if (key === "carries-accounts") {
            heard.push(event);
          } else {
            expect(event.data).not.toHaveProperty("notice");
          }
          return delivered;
        },
      ),
      logger,
    );
    await dispatcher.dispatch();
    const of = {
      personId: "0197c1de-0000-7000-8000-000000000001",
      login: "acme-mira",
      handle: "mira",
    };
    await drizzleOf(database).transaction(async (tx) => {
      let last = 0;
      for (const [kind, data] of [
        ["agent.state_changed", { state: "stopped", was: "running", detail: "stop" }],
        ["agent.state_changed", { state: "failed", was: "running", detail: "crashed" }],
        ["agent.move_changed", { detail: "help", name: "cloud" }],
      ] as const) {
        last = await recordEvent(tx, {
          workspaceId: workspace.id,
          kind,
          actor: undefined,
          data: { ...of, ...data },
          now: new Date(),
        });
      }
      await takeWakeCursor(tx, workspace.id, new Date());
      await moveWakeCursor(tx, workspace.id, last, new Date());
    });
    await dispatcher.dispatch();
    const notices = heard.map(({ data }) => (data as { notice?: PluginHookNotice }).notice);
    expect(notices).toHaveLength(3);
    expect(notices[0]).toMatchObject({
      key: "account",
      item: of.personId,
      state: "stands",
      page: "/agents/mira",
      description: {
        en: "@mira stopped: a supervisor stopped it.",
        ko: "@mira가 정지했습니다: 감독자가 멈췄습니다.",
      },
    });
    // What broke of it is told by the console's own notice.
    expect(notices[1]).toBeUndefined();
    expect(notices[2]).toMatchObject({
      key: "account",
      item: of.personId,
      state: "news",
      tone: "todo",
      page: "/agents/mira/cloud",
    });
  });
});
