import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { systemClock } from "../adapters/system-clock.js";
import { createControlDatabase } from "../db/control/client.js";
import { deploymentOf } from "../testing/workspaces.js";
import { createMakings } from "./makings.js";

// The makings of a process that is told to stop, over a real server (ADR-0367): what is under way
// when its grace is over ends at the server with the process, and is gone on with by asking again.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const within = { timeout: 30_000, interval: 50 };
/** What the making's statement waits for, in the workspace's own database. */
const HELD = 7302;

describe("one link that asks for a workspace more than once at a moment", () => {
  it("waits for the lock once, whatever that comes to, and holds up nobody else's link", async () => {
    let asked = 0;
    const open = Promise.withResolvers<void>();
    const makings = createMakings({
      config: deployment.config,
      control: deployment.control,
      logger: pino({ level: "silent" }),
      clock: systemClock,
      over: new AbortController().signal,
      takeLock: async () => {
        asked += 1;
        await open.promise;
        return { holder: "another process" };
      },
    });
    const by = { provider: "gh", accountId: "1002" } as const;
    const begin = (id: string) =>
      makings.begin(undefined, {
        slug: "hog",
        name: "Hog",
        host: "hog.example.test",
        administrator: "bob",
        goesOnWith: null,
        invitation: { id, by, limitSet: null },
      });
    const begun = Promise.all(["one", "one", "one", "another"].map(begin));
    open.resolve();
    expect((await begun).map((each) => ("why" in each ? each.why : undefined))).toEqual(
      Array.from({ length: 4 }, () => "busy"),
    );
    expect(asked).toBe(2);
    // Nor is the next press on it taken for the one that is over.
    await begin("one");
    expect(asked).toBe(3);
  });
});

describe("a making that the end of its process cuts off", () => {
  it("leaves no session at the server, whatever it stood on there, and is gone on with", async () => {
    const lines: string[] = [];
    const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });
    const { config, admin } = deployment;
    const row = await deployment.make("acme");
    const name = row.databaseName;
    const registry = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    const holder = new Client({ connectionString: deployment.adminUrlOf(name) });
    await Promise.all([registry.connect(), holder.connect()]);
    const over = new AbortController();
    const control = createControlDatabase({
      connectionString: config.control.url,
      connectTimeoutMs: 30_000,
      over: over.signal,
    });
    /** Its sessions: the workspace's own, and those beside the control database's pools. */
    const sessions = async (): Promise<(string | null)[]> =>
      (
        await admin.query<{ on: string | null }>(
          "select wait_event_type as on from pg_stat_activity where usename = $1 or (datname = $2 and application_name = 'console-admin')",
          [name, deployment.controlDatabase],
        )
      ).rows.map((session) => session.on);
    try {
      // Half made, as a run that ended before its schema leaves it; and the schema's first
      // statement waits for a lock that somebody holds, with no bound of its own.
      await registry.query("update workspaces set state = 'making' where id = $1", [row.id]);
      await holder.query("select pg_advisory_lock($1)", [HELD]);
      await holder.query(
        `create function stand() returns event_trigger language plpgsql as $$ begin
           perform set_config('lock_timeout', '0', false);
           perform pg_advisory_lock(${HELD});
         end $$`,
      );
      await holder.query(
        "create event trigger stand on ddl_command_start execute function stand()",
      );
      const makings = createMakings({
        config,
        control,
        logger,
        clock: systemClock,
        over: over.signal,
      });
      const begun = await makings.begin(undefined, {
        slug: "acme",
        name: "acme",
        host: row.host,
        administrator: "ada",
      });
      expect(begun).toMatchObject({ begun: { id: row.id } });
      await vi.waitFor(async () => expect(await sessions()).toContain("Lock"), within);

      const closing = makings.close();
      over.abort();
      await closing;
      await vi.waitFor(async () => expect(await sessions()).toEqual([]), within);
      await vi.waitFor(() => expect(lines.join("")).toContain("was cut off"), within);
      expect(lines.join("")).not.toContain("failed");

      // The lock of the making is free, and nothing of the statement was left behind.
      await holder.query("drop event trigger stand");
      await holder.query("drop function stand()");
      expect(await deployment.make("acme")).toMatchObject({ id: row.id, state: "active" });
    } finally {
      await Promise.all([control.close(), registry.end(), holder.end()]);
    }
  });
});
