import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { writeSchemaTarget } from "../db/control/meta.js";
import {
  findWorkspaceRow,
  insertWorkspaceRow,
  markWorkspaceMade,
  newWorkspaceId,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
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
      expect(await registry.byHost(header), header).toEqual(acme);
    }
    expect(registry.byId(acme.id)).toEqual(acme);
    expect(registry.all()).toEqual([acme]);
    expect(acme.secretSealed).toBe("v1.sealed-secret-of-acme");
    expect(acme.databasePasswordSealed).toBe("v1.sealed-password-of-acme");
    // What is not one name is nobody's, and the control database is not asked for it.
    for (const header of [undefined, "", "127.0.0.1", "[::1]:443", "acme.console.example.com, x"]) {
      expect(await registry.byHost(header)).toBeUndefined();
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
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("suspended"));
    expect(heard).toEqual([{ id: acme.id, before: acme, after: { ...acme, state: "suspended" } }]);
    expect((await registry.byHost("acme.console.example.com"))?.state).toBe("suspended");

    // One made after it was opened is found by its host as soon as it is told.
    const globex = await rowOf("globex");
    await vi.waitFor(() => expect(registry.byId(globex.id)).toEqual(globex));
    expect(await registry.byHost("globex.console.example.com")).toEqual(globex);
    expect(heard.at(-1)).toMatchObject({ id: globex.id, after: globex });

    // And nobody is told once they stopped listening.
    stop();
    const told = heard.length;
    await setWorkspaceState(deployment.control, acme.id, "active");
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("active"));
    expect(heard).toHaveLength(told);
  });

  it("reads again on its timer what nobody told it", async () => {
    const registry = await registryOf({ refreshEveryMs: 40 });
    await untold.query("update workspaces set name = 'Acme Renamed' where id = $1", [acme.id]);
    await vi.waitFor(() => expect(registry.byId(acme.id)?.name).toBe("Acme Renamed"));
    await untold.query("update workspaces set name = 'acme' where id = $1", [acme.id]);
    await vi.waitFor(() => expect(registry.byId(acme.id)?.name).toBe("acme"));
  });

  it("remembers for a while that a host names no workspace, and asks again after it", async () => {
    let at = now.getTime();
    const registry = await registryOf({ clock: { now: () => new Date(at) }, unknownForMs: 10_000 });
    expect(await registry.byHost("initech.console.example.com")).toBeUndefined();
    // Made meanwhile, and nobody told: the belief stands until it is old.
    await untold.query(
      "insert into workspaces (slug, name, host, database_name, database_password_sealed, secret_sealed, blob_prefix, state, created_at) values ('initech', 'Initech', 'initech.console.example.com', $1, 'v1.x', 'v1.y', 'w/initech/', 'active', $2)",
      [`cw_${randomBytes(8).toString("hex")}`, now],
    );
    at += 9_999;
    expect(await registry.byHost("initech.console.example.com")).toBeUndefined();
    at += 2;
    const found = await registry.byHost("initech.console.example.com");
    expect(found).toMatchObject({ slug: "initech", state: "active" });
    // Found once, it is in memory as every other.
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
      expect(await registry.byHost("acme.console.example.com")).toMatchObject({ id: acme.id });
      expect(registry.all()).toEqual(before);
      // A name it does not know is nobody's for now, and nothing is thrown at a request.
      expect(await registry.byHost("nobody.console.example.com")).toBeUndefined();
    } finally {
      await admin.query(`alter database "${controlDatabase}" allow_connections true`);
    }
    // Back, and changed while the registry's connection was still being made again.
    await vi.waitFor(async () => {
      await setWorkspaceState(control, acme.id, "suspended");
    });
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("suspended"), {
      timeout: 10_000,
    });
    expect(registry.status().reachable).toBe(true);
    await setWorkspaceState(control, acme.id, "active");
    await vi.waitFor(() => expect(registry.byId(acme.id)?.state).toBe("active"));
  });

  it("holds no connection once it is closed, and answers what it has", async () => {
    const registry = await registryOf();
    const sessions = async (): Promise<number> =>
      (
        await deployment.admin.query(
          "select count(*)::int as n from pg_stat_activity where datname = $1 and application_name = 'console-registry'",
          [deployment.controlDatabase],
        )
      ).rows[0].n;
    await vi.waitFor(async () => expect(await sessions()).toBeGreaterThan(0));
    for (const one of opened.splice(0)) {
      await one.close();
    }
    await vi.waitFor(async () => expect(await sessions()).toBe(0));
    expect(await registry.byHost("acme.console.example.com")).toMatchObject({ id: acme.id });
    expect(await registry.byHost("never.console.example.com")).toBeUndefined();
  });
});
