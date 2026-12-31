import { randomBytes } from "node:crypto";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createControlDatabase } from "../db/control/client.js";
import { writeSchemaTarget } from "../db/control/meta.js";
import {
  CONTROL_CHANNEL,
  findWorkspaceRow,
  insertWorkspaceRow,
  markWorkspaceMade,
  newWorkspaceId,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { gatewayOf } from "../testing/gateway.js";
import { deploymentOf } from "../testing/workspaces.js";
import { openRegistry, type RegistryChange, type WorkspaceRegistry } from "./registry.js";

// The registry of workspaces a process holds (ADR-0363), against a real control database: what it
// answers from memory, how it hears of a change, and that it goes on answering while the control
// database is away. Its rows are written as they are kept; no workspace is made at the server.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const silent = pino({ level: "silent" });
const now = new Date("2026-12-28T09:00:00Z");
const opened: WorkspaceRegistry[] = [];
const UNTOLD = "console-test-untold";
/** A session of the server's superuser at the control database, for a change nobody is told of. */
let untold: Client;

/** A workspace's row, written as the making writes one and said made. */
async function rowOf(slug: string): Promise<WorkspaceRow> {
  const { control } = deployment;
  const id = await newWorkspaceId(control);
  expect(
    await insertWorkspaceRow(control, {
      id,
      slug,
      name: slug,
      host: `${slug}.console.example.com`,
      databaseName: `cw_${randomBytes(8).toString("hex")}`,
      databasePasswordSealed: `v1.sealed-password-of-${slug}`,
      secretSealed: `v1.sealed-secret-of-${slug}`,
      blobPrefix: `w/${id}/`,
      now,
    }),
  ).toBe("inserted");
  await writeSchemaTarget(control, "0001_fixture", now);
  expect(await markWorkspaceMade(control, id, { schemaVersion: "0001_fixture", now })).toBe("made");
  const row = await findWorkspaceRow(control, { id });
  if (row === undefined) {
    throw new Error("the row is not there");
  }
  return row;
}

async function registryOf(
  options: Partial<Parameters<typeof openRegistry>[0]> = {},
): Promise<WorkspaceRegistry> {
  const registry = await openRegistry({
    control: deployment.control,
    connectionString: deployment.config.control.url,
    logger: silent,
    // Nothing is read on a timer unless a test asks for it.
    refreshEveryMs: 3_600_000,
    reconnectDelayMs: 20,
    ...options,
  });
  opened.push(registry);
  return registry;
}

let acme: WorkspaceRow;

beforeAll(async () => {
  acme = await rowOf("acme");
  untold = new Client({
    connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    application_name: UNTOLD,
  });
  await untold.connect();
});

afterAll(async () => {
  for (const registry of opened) {
    await registry.close();
  }
  await untold?.end().catch(() => {});
});

describe("the registry of workspaces", () => {
  it("answers a workspace by the host a request names, from memory, with what it keeps sealed still sealed", async () => {
    const registry = await registryOf();
    for (const header of [
      "acme.console.example.com",
      "ACME.Console.Example.com",
      "acme.console.example.com:443",
      "acme.console.example.com.",
    ]) {
      expect(registry.byHost(header), header).toEqual(acme);
    }
    expect(registry.byId(acme.id)).toEqual(acme);
    expect(registry.all()).toEqual([acme]);
    expect(acme.secretSealed).toBe("v1.sealed-secret-of-acme");
    expect(acme.databasePasswordSealed).toBe("v1.sealed-password-of-acme");
    // What is not one name is nobody's, and the control database is not asked for it.
    for (const header of [undefined, "", "127.0.0.1", "[::1]:443", "acme.console.example.com, x"]) {
      expect(registry.byHost(header)).toBeUndefined();
    }
    expect(registry.status()).toMatchObject({ reachable: true });
  });

  it("hears of a change with its commit, and tells whoever listens what changed", async () => {
    const registry = await registryOf();
    const heard: RegistryChange[] = [];
    const stop = registry.onChange((changes) => {
      heard.push(...changes);
    });
    await setWorkspaceState(deployment.control, acme.id, "suspended");
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("suspended"), {
      timeout: 20_000,
    });
    const suspended = { ...acme, state: "suspended", stillSince: expect.any(Date) };
    expect(heard).toEqual([{ id: acme.id, before: acme, after: suspended }]);
    expect(registry.byHost("acme.console.example.com")?.state).toBe("suspended");

    // One made after it was opened is found by its host as soon as it is told.
    const globex = await rowOf("globex");
    await vi.waitFor(() => expect(registry.byId(globex.id)).toEqual(globex), { timeout: 20_000 });
    expect(registry.byHost("globex.console.example.com")).toEqual(globex);
    expect(heard.at(-1)).toMatchObject({ id: globex.id, after: globex });

    // A listener that throws keeps neither the others from hearing nor the registry from reading.
    const failing = registry.onChange(() => {
      throw new Error("a listener of the test's that fails");
    });
    const after: RegistryChange[] = [];
    const later = registry.onChange((changes) => {
      after.push(...changes);
    });
    await setWorkspaceState(deployment.control, globex.id, "suspended");
    await vi.waitFor(() => expect(registry.byId(globex.id)?.state).toBe("suspended"), {
      timeout: 20_000,
    });
    expect(after).toMatchObject([{ id: globex.id, after: { state: "suspended" } }]);
    await setWorkspaceState(deployment.control, globex.id, "active");
    await vi.waitFor(() => expect(registry.byId(globex.id)?.state).toBe("active"), {
      timeout: 20_000,
    });
    failing();
    later();

    // And nobody is told once they stopped listening.
    stop();
    const told = heard.length;
    await setWorkspaceState(deployment.control, acme.id, "active");
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("active"), {
      timeout: 20_000,
    });
    expect(heard).toHaveLength(told);
  });

  it("reads again on its timer what nobody told it", async () => {
    const registry = await registryOf({ refreshEveryMs: 40 });
    await untold.query("update workspaces set name = 'Acme Renamed' where id = $1", [acme.id]);
    await vi.waitFor(() => expect(registry.byId(acme.id)?.name).toBe("Acme Renamed"), {
      timeout: 20_000,
    });
    await untold.query("update workspaces set name = 'acme' where id = $1", [acme.id]);
    await vi.waitFor(() => expect(registry.byId(acme.id)?.name).toBe("acme"), { timeout: 20_000 });
  });

  it("asks the control database nothing for a host it does not know, however many a stranger sends", {
    timeout: 90_000,
  }, async () => {
    // A control database of the registry's own, under a name of its own at the server: what
    // its sessions last ran, and when, is the server's to say, and a question asked over it
    // would change that, whether it was answered, failed or said nothing.
    const own = createControlDatabase({
      connectionString: deployment.config.control.url,
      applicationName: "console-test-registry",
    });
    const sessions = async (): Promise<unknown[]> =>
      (
        await untold.query(
          "select pid, state_change, query from pg_stat_activity where application_name = 'console-test-registry' order by pid",
        )
      ).rows;
    const said: unknown[][] = [];
    const logger = pino({ level: "silent" });
    for (const level of ["warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...line: unknown[]) => {
        said.push(line);
      });
    }
    try {
      const registry = await registryOf({ control: own, logger });
      // It reads as it opens, and once more the moment its listener is connected, which on a
      // busy machine is seconds later: the registry says when it last read, and the count
      // begins once that second reading is over. From there, what the server remembers of the
      // handle stays as it is.
      const opened = registry.status().readAt.getTime();
      await vi.waitFor(() => expect(registry.status().readAt.getTime()).toBeGreaterThan(opened), {
        timeout: 60_000,
        interval: 20,
      });
      const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 300));
      const asked = await sessions();
      expect(asked.length).toBeGreaterThan(0);
      const before = registry.status();
      for (let host = 0; host < 5_000; host += 1) {
        expect(registry.byHost(`stranger-${host}.console.example.com`)).toBeUndefined();
      }
      expect(registry.byHost("acme.console.example.com")).toMatchObject({ id: acme.id });
      // Long enough for a question asked beside the answer to have reached the server.
      await pause();
      expect(await sessions()).toEqual(asked);
      expect(said).toEqual([]);
      expect(registry.status()).toEqual(before);
    } finally {
      await own.close();
    }
  });

  it("finds a workspace nobody told it of once it has read again, and not before", async () => {
    const registry = await registryOf();
    await untold.query(
      "insert into workspaces (slug, name, host, database_name, database_password_sealed, secret_sealed, blob_prefix, state, created_at) values ('initech', 'Initech', 'initech.console.example.com', $1, 'v1.x', 'v1.y', 'w/initech/', 'active', $2)",
      [`cw_${randomBytes(8).toString("hex")}`, now],
    );
    expect(registry.byHost("initech.console.example.com")).toBeUndefined();
    await registry.refresh();
    const found = registry.byHost("initech.console.example.com");
    expect(found).toMatchObject({ slug: "initech", state: "active" });
    expect(registry.byId(found?.id ?? "")).toEqual(found);
    expect(registry.all().map((row) => row.slug)).toContain("initech");
  });

  it("goes on answering from memory while the control database is away, and reads what changed once it is back", async () => {
    const registry = await registryOf({
      refreshEveryMs: 50,
      reconnectDelayMs: 20,
      askEveryMs: 50,
      answerWithinMs: 2_000,
    });
    const { admin, control, controlDatabase } = deployment;
    const before = registry.all();
    expect(before.length).toBeGreaterThanOrEqual(2);
    expect(registry.byId(acme.id)?.state).toBe("active");
    // Away: it takes no connection, and every session at it is ended, the registry's own among them.
    await admin.query(`alter database "${controlDatabase}" allow_connections false`);
    try {
      await admin.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and application_name <> $2",
        [controlDatabase, UNTOLD],
      );
      await expect(registry.refresh()).rejects.toBeDefined();
      expect(registry.status().reachable).toBe(false);
      expect(registry.byHost("acme.console.example.com")).toMatchObject({ id: acme.id });
      expect(registry.all()).toEqual(before);
      // A name it does not know is nobody's, and nothing is thrown at a request.
      expect(registry.byHost("nobody.console.example.com")).toBeUndefined();
    } finally {
      await admin.query(`alter database "${controlDatabase}" allow_connections true`);
    }
    // Back, and changed while the registry's connection was still being made again.
    await vi.waitFor(
      async () => {
        await setWorkspaceState(control, acme.id, "suspended");
      },
      { timeout: 20_000 },
    );
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("suspended"), {
      timeout: 10_000,
    });
    expect(registry.status().reachable).toBe(true);
    await setWorkspaceState(control, acme.id, "active");
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("active"), {
      timeout: 20_000,
    });
  });

  it(
    "says it is not read where its connections die without a word, reads again on others, and closes",
    {
      timeout: 90_000,
    },
    () =>
      gatewayOf(deployment.config.control.url, async ({ connectionString, forget }) => {
        // What the registry said of itself as it wrote that it could not be read. Asked then, and
        // not again and again: the reading behind that one is of another connection, and is done
        // within milliseconds.
        const unread: boolean[] = [];
        const listeners = async (): Promise<number> =>
          (
            await deployment.admin.query(
              "select count(*)::int as n from pg_stat_activity where datname = $1 and state = 'idle' and query = $2",
              [deployment.controlDatabase, `listen ${CONTROL_CHANNEL}`],
            )
          ).rows[0].n;
        const before = await listeners();
        const control = createControlDatabase({ connectionString, statementTimeoutMs: 500 });
        const registry: WorkspaceRegistry = await openRegistry({
          control,
          connectionString,
          logger: pino(
            { level: "warn" },
            {
              write: (line: string) => {
                if (line.includes("the registry could not be read")) {
                  unread.push(registry.status().reachable);
                }
              },
            },
          ),
          refreshEveryMs: 100,
          reconnectDelayMs: 20,
        });
        try {
          await registry.refresh();
          expect(registry.status().reachable).toBe(true);
          // The connection it listens on among them, once it listens: nothing is under way on that
          // one from then on, and it says nothing of its end until it is asked.
          await vi.waitFor(async () => expect(await listeners()).toBe(before + 1), {
            timeout: 20_000,
          });
          // Neither end is told: what the registry asks now is answered by nobody, and every
          // reading after it waits its turn behind that one.
          forget();
          await untold.query("update workspaces set state = 'suspended' where id = $1", [acme.id]);
          await vi.waitFor(() => expect(unread).toContain(false), {
            timeout: 30_000,
            interval: 20,
          });
          await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("suspended"), {
            timeout: 30_000,
            interval: 20,
          });
          expect(registry.status().reachable).toBe(true);
          // Asked to close while a reading waits for an answer that never comes, it closes.
          forget();
          const reading = registry.refresh().then(
            () => "read",
            () => "not read",
          );
          const left = await Promise.race([
            registry.close().then(() => "closed"),
            sleep(30_000, "still open", { ref: false }),
          ]);
          expect(left).toBe("closed");
          expect(["read", "not read"]).toContain(await reading);
        } finally {
          await registry.close();
          await control.close();
          await untold.query("update workspaces set state = 'active' where id = $1", [acme.id]);
        }
      }),
  );

  it("holds no connection once it is closed, and answers what it has", async () => {
    const registry = await registryOf();
    const sessions = async (): Promise<number> =>
      (
        await deployment.admin.query(
          "select count(*)::int as n from pg_stat_activity where datname = $1 and application_name = 'console-registry'",
          [deployment.controlDatabase],
        )
      ).rows[0].n;
    await vi.waitFor(async () => expect(await sessions()).toBeGreaterThan(0), { timeout: 20_000 });
    for (const one of opened.splice(0)) {
      await one.close();
    }
    await vi.waitFor(async () => expect(await sessions()).toBe(0), { timeout: 20_000 });
    expect(registry.byHost("acme.console.example.com")).toMatchObject({ id: acme.id });
    expect(registry.byHost("never.console.example.com")).toBeUndefined();
  });
});
