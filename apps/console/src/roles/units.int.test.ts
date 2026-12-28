import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { Client, Pool } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Config, ConfigError, loadConfig } from "../config/config.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { PREVIEW_WORKER, Previews } from "../previews/previews.js";
import { gatewayOf } from "../testing/gateway.js";
import { type ApiUnit, buildApiUnit, runApi } from "./api.js";
import { buildWorkerUnit, runWorker } from "./worker.js";

// Two units in one process (ADR-0360), each over a database of its own: what the `api` and the
// `worker` roles build for a workspace, built twice, both used, and one closed while the other
// serves. A unit holds nothing in a module's scope, and its end leaves no connection at its
// database, which the server itself is asked.

const adminUrl = process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL;
const silent = pino({ level: "silent" });

let admin: Client;
let acme: TestDatabase;
let globex: TestDatabase;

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
});

afterAll(async () => {
  await acme?.drop();
  await globex?.drop();
  await admin?.end();
});

describe("two units of the api role in one process", () => {
  it("answer each from its own database, and one closed leaves the other serving and no connection behind", async () => {
    // The thread of previews is the process's here, as where it holds several units.
    const previews = new Previews({ worker: PREVIEW_WORKER, logger: silent });
    const closed = vi.spyOn(previews, "close");
    const one = await buildApiUnit(configOf(acme, "Acme"), silent, { previews });
    const other = await buildApiUnit(configOf(globex, "Globex"), silent, { previews });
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
      await previews.close();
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
});

describe("a role that was told to stop before its modules were loaded", () => {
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

  it("ends the worker once its first passes ran, with every connection it opened closed", async () => {
    const { logger, said } = kept();
    // The entry point listens before it loads the role, and hands on what it heard (stop.ts).
    await runWorker(
      loadConfig({ DATABASE_URL: acme.connectionString, WORKSPACE_NAME: "Acme" }),
      logger,
      Promise.resolve("SIGTERM"),
    );
    expect(said.slice(-2)).toEqual(["shutting down", "shutdown complete"]);
    await vi.waitFor(async () => expect(await sessionsAt(acme)).toEqual([]), 10_000);
  });

  it("ends the api once it listens, with every connection it opened closed", async () => {
    const { logger, said } = kept();
    await runApi(
      loadConfig({
        DATABASE_URL: globex.connectionString,
        WORKSPACE_NAME: "Globex",
        HOST: "127.0.0.1",
        PORT: String(await freePort()),
      }),
      logger,
      Promise.resolve("SIGINT"),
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
          new Promise<string>(() => {}),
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
