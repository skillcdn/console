import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createRotation, createSecrets } from "../../auth/secrets.js";
import { deploymentOf } from "../../testing/workspaces.js";
import { getSchemaStatus, MigrationLockHeldError, shippedMigrations } from "../migrate.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../testing.js";
import { listOperatorActs, recordOperatorAct } from "./audit.js";
import {
  moveSchemaTarget,
  readMeta,
  readSchemaTarget,
  SCHEMA_TARGET,
  writeMeta,
  writeSchemaTarget,
} from "./meta.js";
import {
  getControlSchemaStatus,
  latestControlMigration,
  migrateControlDatabase,
} from "./migrate.js";
import { CONTROL_RESEALED_PURPOSES, CONTROL_SEALED_KINDS, resealControl } from "./reseal.js";
import {
  beginWorkspaceRotation,
  CONTROL_CHANNEL,
  findWorkspaceRow,
  forgetWorkspaceSecretBefore,
  insertWorkspaceRow,
  listWorkspaceRows,
  markWorkspaceMade,
  moveWorkspaceState,
  type NewWorkspaceRow,
  newWorkspaceId,
  reviseUnmadeWorkspace,
  setWorkspaceState,
  type WorkspaceRow,
} from "./workspaces.js";

// The control database of a deployment that holds several workspaces (ADR-0363), against a real
// server: its own set of migrations and their lock, what its tables refuse, the record that is
// written once, and the rotation of what it keeps sealed. Its role is no superuser and owns it.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const empty = deploymentOf(process.env.TEST_DATABASE_URL, { migrated: false });
const now = new Date("2026-12-28T09:00:00Z");
const LATEST = latestControlMigration()?.tag ?? "none";
/** How many this build ships. */
const SHIPPED = shippedMigrations(
  fileURLToPath(new URL("../../../drizzle-control", import.meta.url)),
).length;
/** What stands for a sealed value where a test opens none. */
const SEALED = "v1.fixture";

/** The code a statement is refused with, or nothing where it runs. */
async function refusalOf(client: Client, statement: string): Promise<string | undefined> {
  try {
    await client.query(statement);
    return undefined;
  } catch (error) {
    return typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "no code";
  }
}

async function newRow(slug: string, over: Partial<NewWorkspaceRow> = {}): Promise<NewWorkspaceRow> {
  const id = await newWorkspaceId(deployment.control);
  return {
    id,
    slug,
    name: slug,
    host: `${slug}.console.example.com`,
    databaseName: `cw_${randomBytes(8).toString("hex")}`,
    databasePasswordSealed: SEALED,
    secretSealed: SEALED,
    blobPrefix: `w/${id}/`,
    now,
    ...over,
  };
}

/** A session at the control database: its own role's, or the server's superuser's. */
let own: Client;
let superuser: Client;

beforeAll(async () => {
  own = new Client({ connectionString: deployment.config.control.url });
  superuser = new Client({ connectionString: deployment.adminUrlOf(deployment.controlDatabase) });
  await own.connect();
  await superuser.connect();
});

afterAll(async () => {
  await own?.end();
  await superuser?.end();
});

describe("the migrations of the control database", () => {
  it("are a set of their own, applied once by however many runs", async () => {
    const url = empty.config.control.url;
    expect(await getControlSchemaStatus(empty.control)).toEqual({
      current: false,
      expected: LATEST,
    });
    expect(await Promise.all([migrateControlDatabase(url), migrateControlDatabase(url)])).toEqual([
      { latest: LATEST },
      { latest: LATEST },
    ]);
    expect(await migrateControlDatabase(url)).toEqual({ latest: LATEST });
    expect(await getControlSchemaStatus(empty.control)).toEqual({
      current: true,
      expected: LATEST,
    });
    const session = new Client({ connectionString: url });
    await session.connect();
    try {
      const { rows: tables } = await session.query(
        "select table_schema || '.' || table_name as name from information_schema.tables where table_schema in ('public', 'drizzle') order by 1",
      );
      expect(tables.map((table) => table.name)).toEqual([
        "drizzle.__drizzle_control_migrations",
        "public.meta",
        "public.operator_audit",
        "public.operator_sessions",
        "public.operators",
        "public.workspace_identities",
        "public.workspace_invitations",
        "public.workspaces",
      ]);
      const { rows: applied } = await session.query(
        "select count(*)::int as n from drizzle.__drizzle_control_migrations",
      );
      expect(applied).toEqual([{ n: SHIPPED }]);
    } finally {
      await session.end();
    }
  });

  it("wait for a lock of their own, and not for the board's", async () => {
    const url = empty.config.control.url;
    const holder = new Client({ connectionString: url, application_name: "console-test-holder" });
    await holder.connect();
    try {
      // The board's migrations' lock, held at this database, is nothing to this set.
      await holder.query("select pg_advisory_lock(5434002)");
      expect(await migrateControlDatabase(url, { lock: { waitMs: 200 } })).toEqual({
        latest: LATEST,
      });
      await holder.query("select pg_advisory_unlock(5434002)");
      await holder.query("select pg_advisory_lock(5434003)");
      const waited: (string | undefined)[] = [];
      await expect(
        migrateControlDatabase(url, {
          // Long enough that the first look, on a busy machine, is not already the last.
          lock: { waitMs: 3000, onWait: (who) => void waited.push(who) },
        }),
      ).rejects.toBeInstanceOf(MigrationLockHeldError);
      expect(waited).toEqual([expect.stringContaining("console-test-holder")]);
    } finally {
      await holder.end();
    }
    expect(await migrateControlDatabase(url, { lock: { waitMs: 200 } })).toEqual({
      latest: LATEST,
    });
  });

  it("are refused at a board's database, whose tables stay as they are", async () => {
    let board: TestDatabase | undefined;
    try {
      board = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
      await expect(migrateControlDatabase(board.connectionString)).rejects.toBeDefined();
      expect(await getSchemaStatus(board.database)).toMatchObject({ current: true });
      const session = new Client({ connectionString: board.connectionString });
      await session.connect();
      try {
        const { rows } = await session.query(
          "select (select count(*)::int from information_schema.tables where table_schema = 'public' and table_name in ('meta', 'operator_audit')) as made, (select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'workspaces' and column_name in ('key', 'database_name')) as columns",
        );
        // The board's own table of the name is there with its own columns, and none of this set's.
        expect(rows).toEqual([{ made: 0, columns: 1 }]);
      } finally {
        await session.end();
      }
    } finally {
      await board?.drop();
    }
  });
});

describe("a workspace's row", () => {
  it("is refused under a short name or a host another has, and tells of every change with its commit", async () => {
    const { control } = deployment;
    const listener = new Client({ connectionString: deployment.config.control.url });
    await listener.connect();
    const told: string[] = [];
    listener.on("notification", (message) => {
      if (message.channel === CONTROL_CHANNEL) {
        told.push(message.payload ?? "");
      }
    });
    await listener.query(`listen ${CONTROL_CHANNEL}`);
    try {
      const acme = await newRow("acme");
      expect(await insertWorkspaceRow(control, acme)).toBe("inserted");
      expect(
        await insertWorkspaceRow(control, await newRow("acme", { host: "x.example.com" })),
      ).toBe("slug_taken");
      expect(await insertWorkspaceRow(control, await newRow("other", { host: acme.host }))).toBe(
        "host_taken",
      );
      const globex = await newRow("globex");
      expect(await insertWorkspaceRow(control, globex)).toBe("inserted");
      expect(await findWorkspaceRow(control, { slug: "acme" })).toMatchObject({
        id: acme.id,
        state: "making",
        schemaVersion: null,
        createdAt: now,
      });
      expect((await findWorkspaceRow(control, { host: globex.host }))?.id).toBe(globex.id);
      expect(await findWorkspaceRow(control, { slug: "nobody" })).toBeUndefined();
      expect((await listWorkspaceRows(control)).map((row) => row.slug)).toEqual(["acme", "globex"]);

      // Half made, it may be called otherwise; made, it keeps what it has.
      expect(
        await reviseUnmadeWorkspace(control, acme.id, { name: "Acme", host: globex.host }),
      ).toBe("host_taken");
      expect(
        await reviseUnmadeWorkspace(control, acme.id, { name: "Acme", host: "acme.example.org" }),
      ).toBe("revised");
      // Made at the version the rollout brings every workspace to, and at no other.
      expect(await markWorkspaceMade(control, acme.id, { schemaVersion: "0001_x", now })).toBe(
        "off_target",
      );
      await writeSchemaTarget(control, "0001_x", now);
      expect(await markWorkspaceMade(control, acme.id, { schemaVersion: "0002_y", now })).toBe(
        "off_target",
      );
      expect((await findWorkspaceRow(control, { id: acme.id }))?.state).toBe("making");
      expect(await markWorkspaceMade(control, acme.id, { schemaVersion: "0001_x", now })).toBe(
        "made",
      );
      expect(await markWorkspaceMade(control, acme.id, { schemaVersion: "0001_x", now })).toBe(
        "not_making",
      );
      expect(
        await reviseUnmadeWorkspace(control, acme.id, { name: "Other", host: "other.example.org" }),
      ).toBe("made");
      await setWorkspaceState(control, acme.id, "suspended");
      expect(await findWorkspaceRow(control, { id: acme.id })).toMatchObject({
        name: "Acme",
        host: "acme.example.org",
        state: "suspended",
        schemaVersion: "0001_x",
        migratedAt: now,
      });
      // A round trip on the listening session: what was told before it has arrived.
      await listener.query("select 1");
      expect(told).toEqual([acme.id, globex.id, acme.id, acme.id, acme.id]);
    } finally {
      await listener.end();
    }
  });

  it("is moved only from how it was read: one that was opened since, or opened and closed again, is left as it is", async () => {
    const { control } = deployment;
    const later = (days: number) => new Date(now.getTime() + days * 86_400_000);
    const read = async (): Promise<WorkspaceRow> => {
      const row = await findWorkspaceRow(control, { slug: "acme" });
      if (row === undefined) {
        throw new Error("no such row");
      }
      return row;
    };
    await setWorkspaceState(control, (await read()).id, "active");
    const served = await read();
    expect(await moveWorkspaceState(control, served, "closed", later(1))).toBe(true);
    const closed = await read();
    expect(closed).toMatchObject({ state: "closed", closedAt: later(1) });
    // Somebody opened it while whoever takes it away waited: it is served, and stays.
    expect(await moveWorkspaceState(control, closed, "active", later(2))).toBe(true);
    expect(await moveWorkspaceState(control, closed, "deleting", later(40))).toBe(false);
    expect(await read()).toMatchObject({ state: "active", closedAt: null });
    // Closed again, it is in the same state and not the same closing: its thirty days are new.
    expect(await moveWorkspaceState(control, await read(), "closed", later(39))).toBe(true);
    expect(await moveWorkspaceState(control, closed, "deleting", later(40))).toBe(false);
    expect(await read()).toMatchObject({ state: "closed", closedAt: later(39) });
    expect(await moveWorkspaceState(control, await read(), "active", later(41))).toBe(true);
  });

  it("is known to stand still since it was suspended, where it was before the row said so", async () => {
    const { control } = deployment;
    const day = (n: number) => new Date(now.getTime() - (10 - n) * 86_400_000);
    const ids = new Map<string, string>();
    for (const slug of ["said", "again", "unsaid", "served"]) {
      const row = await newRow(slug);
      await insertWorkspaceRow(control, row);
      ids.set(slug, row.id);
      await setWorkspaceState(control, row.id, slug === "served" ? "active" : "suspended");
    }
    const suspended = (slug: string, on: number, detail: object = {}, outcome = "done" as const) =>
      recordOperatorAct(control, {
        act: "workspace suspend",
        workspaceId: ids.get(slug),
        outcome,
        detail: { slug, ...detail },
        now: day(on),
      });
    await suspended("said", 1);
    // Asked for once more, it stood so already, and since when is what it was.
    await suspended("said", 4, { already: true });
    // Suspended a second time, it was served between the two.
    await suspended("again", 2);
    await suspended("again", 5);
    await suspended("served", 3);
    await own.query("update workspaces set still_since = null");
    const migration = await readFile(
      new URL("../../../drizzle-control/0008_still_since.sql", import.meta.url),
      "utf8",
    );
    const began = Date.now();
    await own.query(migration.slice(migration.indexOf("--> statement-breakpoint")));
    const since = async (slug: string) =>
      (await findWorkspaceRow(control, { slug }))?.stillSince ?? null;
    expect(await since("said")).toEqual(day(1));
    expect(await since("again")).toEqual(day(5));
    // Where the record says nothing, from now on, and none of its dates moves for what was before.
    expect(Math.abs(((await since("unsaid"))?.getTime() ?? 0) - began)).toBeLessThan(60_000);
    expect(await since("served")).toBeNull();
    await own.query("delete from workspaces where slug = any($1)", [[...ids.keys()]]);
  });

  it("is held to the states there are, to something that opens its database, and to names of its own", async () => {
    const [row] = await listWorkspaceRows(deployment.control);
    const id = row?.id ?? "";
    expect(await refusalOf(own, `update workspaces set state = 'gone' where id = '${id}'`)).toBe(
      "23514",
    );
    expect(
      await refusalOf(
        own,
        `update workspaces set database_password_sealed = null where id = '${id}'`,
      ),
    ).toBe("23514");
    expect(
      await refusalOf(
        own,
        `update workspaces set database_name = (select database_name from workspaces where id <> '${id}' limit 1) where id = '${id}'`,
      ),
    ).toBe("23505");
  });
});

describe("the operator's record", () => {
  it("keeps what was done, bounded, and nothing that is neither a word nor a number", async () => {
    const { control } = deployment;
    const workspaceId = await newWorkspaceId(control);
    await recordOperatorAct(control, {
      act: "workspace new",
      workspaceId,
      outcome: "failed",
      detail: {
        slug: "acme",
        step: "database",
        resumed: false,
        count: 3,
        nothing: null,
        long: "x".repeat(1000),
        // An error's words, cut within a character by whoever said them, or by the bound here.
        words: "relation \u0000\uD83D",
        cut: `${"x".repeat(299)}\u{1F600}`,
        list: Array.from({ length: 30 }, (_, index) => `n${index}`),
        nested: { secret: "never kept" },
        made: () => "nor this",
      },
      now,
    });
    const [act] = await listOperatorActs(control, 1);
    expect(act).toEqual({
      id: expect.any(String),
      at: now,
      operatorId: null,
      act: "workspace new",
      workspaceId,
      outcome: "failed",
      detail: {
        slug: "acme",
        step: "database",
        resumed: false,
        count: 3,
        nothing: null,
        long: `${"x".repeat(300)}...`,
        words: "relation \uFFFD",
        cut: `${"x".repeat(299)}...`,
        list: Array.from({ length: 20 }, (_, index) => `n${index}`),
      },
    });
  });

  it("is written once: no row of it is changed, removed or emptied, by its owner or by a superuser", async () => {
    const before = await listOperatorActs(deployment.control);
    expect(before.length).toBeGreaterThan(0);
    for (const session of [own, superuser]) {
      for (const statement of [
        "update operator_audit set act = 'workspace list'",
        "update operator_audit set detail = '{}'",
        "delete from operator_audit",
        "truncate operator_audit",
        "truncate operator_audit, meta",
      ]) {
        expect(await refusalOf(session, statement), statement).toBe("23001");
      }
    }
    expect(
      await refusalOf(
        own,
        "insert into operator_audit (at, act, outcome) values (now(), 'x', 'won')",
      ),
    ).toBe("23514");
    expect(await listOperatorActs(deployment.control)).toEqual(before);
  });
});

describe("a fact of the deployment", () => {
  it("is kept by its key, and written over", async () => {
    const { control } = deployment;
    expect(await readMeta(control, "a_fact")).toBeUndefined();
    await writeMeta(control, "a_fact", "0001_x", now);
    await writeMeta(control, "a_fact", "0002_y", new Date(now.getTime() + 1000));
    expect(await readMeta(control, "a_fact")).toBe("0002_y");
    // The rollout's target is one of them, by a key of its own.
    await writeSchemaTarget(control, "0003_z", now);
    expect(await readSchemaTarget(control)).toBe("0003_z");
    expect(await readMeta(control, SCHEMA_TARGET)).toBe("0003_z");
  });
});

describe("the rotation of the deployment's secret, over the control database", () => {
  it("seals again what only the secret before opens, of every kind it keeps, and finds nothing the second time", async () => {
    const { control } = deployment;
    const before = randomBytes(36).toString("base64url");
    const current = randomBytes(36).toString("base64url");
    const old = createSecrets(before);
    const fresh = createSecrets(current);
    const rows = await listWorkspaceRows(control);
    const [first, second] = rows;
    if (first === undefined || second === undefined) {
      throw new Error("the rows of the tests before are not there");
    }
    // One workspace wholly under the secret before, with an address and a secret before of its
    // own; the other under the current one, but for a value neither secret opens.
    await own.query(
      "update workspaces set database_password_sealed = $2, database_url_sealed = $3, secret_sealed = $4, secret_previous_sealed = $5 where id = $1",
      [
        first.id,
        old.seal("workspace-database", "the password"),
        old.seal("workspace-database", "postgres://elsewhere.example.com/board"),
        old.seal("workspace-secret", "the secret"),
        old.seal("workspace-secret", "the secret before"),
      ],
    );
    await own.query(
      "update workspaces set database_password_sealed = $2, secret_sealed = $3 where id = $1",
      [second.id, fresh.seal("workspace-database", "another password"), "v1.not-a-sealed-value"],
    );
    const counts = await resealControl(control, createRotation(current, before), 1);
    expect(counts).toEqual([
      { kind: "workspaceDatabasePasswords", values: 2, resealed: 1, unopened: 0, left: 0 },
      { kind: "workspaceDatabaseAddresses", values: 1, resealed: 1, unopened: 0, left: 0 },
      { kind: "workspaceSecrets", values: 2, resealed: 1, unopened: 1, left: 0 },
      { kind: "workspaceSecretsBefore", values: 1, resealed: 1, unopened: 0, left: 0 },
    ]);
    expect(counts.map((count) => count.kind)).toEqual([...CONTROL_SEALED_KINDS]);
    const after = await findWorkspaceRow(control, { id: first.id });
    expect(fresh.open("workspace-database", after?.databasePasswordSealed ?? "")).toBe(
      "the password",
    );
    expect(fresh.open("workspace-database", after?.databaseUrlSealed ?? "")).toBe(
      "postgres://elsewhere.example.com/board",
    );
    expect(fresh.open("workspace-secret", after?.secretSealed ?? "")).toBe("the secret");
    expect(fresh.open("workspace-secret", after?.secretPreviousSealed ?? "")).toBe(
      "the secret before",
    );
    // A purpose opens only what was sealed for it.
    expect(fresh.open("workspace-secret", after?.databasePasswordSealed ?? "")).toBeUndefined();
    expect((await findWorkspaceRow(control, { id: second.id }))?.secretSealed).toBe(
      "v1.not-a-sealed-value",
    );
    expect(
      (await resealControl(control, createRotation(current, before))).map(
        ({ resealed, left }) => resealed + left,
      ),
    ).toEqual([0, 0, 0, 0]);
    expect([...CONTROL_RESEALED_PURPOSES].sort()).toEqual([
      "workspace-database",
      "workspace-secret",
    ]);
  });
});

describe("the rotation of one workspace's secret, as its row is written", () => {
  it("is begun from the secret its caller read, with none kept before it, and ended for the one its caller read", async () => {
    const { control } = deployment;
    const row = await newRow("umbrella", { secretSealed: "v1.first" });
    const other = await newRow("wonka", { secretSealed: "v1.first" });
    expect(await insertWorkspaceRow(control, row)).toBe("inserted");
    expect(await insertWorkspaceRow(control, other)).toBe("inserted");
    const done = {
      act: "workspace rotate",
      workspaceId: row.id,
      outcome: "done",
      detail: { slug: "umbrella" },
      now,
    } as const;
    const secrets = async (id = row.id): Promise<(string | null | undefined)[]> => {
      const found = await findWorkspaceRow(control, { id });
      return [found?.secretSealed, found?.secretPreviousSealed];
    };
    const turns = async (): Promise<number> =>
      (await listOperatorActs(control)).filter((act) => act.workspaceId === row.id).length;

    // Read before another run turned it: nothing is written, the record neither. Were it, the
    // secret in the row would be kept nowhere, and what it sealed would open under nothing.
    expect(
      await beginWorkspaceRotation(control, row.id, { was: "v1.older", next: "v1.second", done }),
    ).toBe(false);
    expect(await secrets()).toEqual(["v1.first", null]);
    expect(await turns()).toBe(0);
    expect(
      await beginWorkspaceRotation(control, row.id, { was: "v1.first", next: "v1.second", done }),
    ).toBe(true);
    expect(await secrets()).toEqual(["v1.second", "v1.first"]);
    expect(await turns()).toBe(1);
    // While one is kept before it, the secret is not turned again: the first would be lost.
    expect(
      await beginWorkspaceRotation(control, row.id, { was: "v1.second", next: "v1.third", done }),
    ).toBe(false);
    expect(await secrets()).toEqual(["v1.second", "v1.first"]);
    expect(await turns()).toBe(1);

    // Ended for the secret before its caller found nothing under, and for no other.
    expect(await forgetWorkspaceSecretBefore(control, row.id, "v1.older")).toBe(false);
    expect(await secrets()).toEqual(["v1.second", "v1.first"]);
    expect(await forgetWorkspaceSecretBefore(control, row.id, "v1.first")).toBe(true);
    expect(await secrets()).toEqual(["v1.second", null]);
    expect(await forgetWorkspaceSecretBefore(control, row.id, "v1.first")).toBe(false);
    // Another workspace whose row says the same is no part of any of it.
    expect(await secrets(other.id)).toEqual(["v1.first", null]);
  });
});

describe("the rollout's target", () => {
  /** When the target was last written, as the row says. */
  const writtenAt = async (): Promise<Date | undefined> =>
    (
      await own.query<{ at: Date }>("select updated_at as at from meta where key = $1", [
        SCHEMA_TARGET,
      ])
    ).rows[0]?.at;
  /** Waits until a statement at the control database waits for a lock another session holds. */
  const waiting = (): Promise<void> =>
    vi.waitFor(
      async () => {
        const { rows } = await superuser.query(
          "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
        );
        expect(rows).toHaveLength(1);
      },
      { timeout: 10_000, interval: 20 },
    );

  it("is moved to a build's newest migration from one before it, and never from a later build's", async () => {
    const { control } = deployment;
    const later = new Date(now.getTime() + 60_000);
    await own.query("delete from meta where key = $1", [SCHEMA_TARGET]);
    // The first rollout writes it.
    expect(await moveSchemaTarget(control, { ships: ["0001_x", "0002_y"], now })).toBe("0002_y");
    expect(await readSchemaTarget(control)).toBe("0002_y");
    // The same build again finds it there.
    expect(await moveSchemaTarget(control, { ships: ["0001_x", "0002_y"], now: later })).toBe(
      "0002_y",
    );
    expect(await writtenAt()).toEqual(now);
    // A build that ships more moves it on.
    expect(
      await moveSchemaTarget(control, { ships: ["0001_x", "0002_y", "0003_z"], now: later }),
    ).toBe("0003_z");
    expect(await readSchemaTarget(control)).toBe("0003_z");
    expect(await writtenAt()).toEqual(later);
    // The build before, run after it, does not know the target, and leaves it: answered as it
    // stands, not as that build would have it.
    expect(await moveSchemaTarget(control, { ships: ["0001_x", "0002_y"], now })).toBe("0003_z");
    expect(await readSchemaTarget(control)).toBe("0003_z");
    expect(await writtenAt()).toEqual(later);
  });

  it("is compared as the run before left it: an older build that began while a later one wrote takes nothing back, and a making and a rollout wait for each other", async () => {
    const { control } = deployment;
    await writeSchemaTarget(control, "0002_y", now);
    // A later build's rollout has written its target and not yet committed, when the build
    // before begins its own: it waits, and then finds a target it does not know.
    await own.query("begin");
    try {
      await own.query("update meta set value = '0003_z' where key = $1", [SCHEMA_TARGET]);
      const moved = moveSchemaTarget(control, { ships: ["0001_x", "0002_y"], now });
      await waiting();
      await own.query("commit");
      expect(await moved).toBe("0003_z");
    } finally {
      await own.query("rollback");
    }
    expect(await readSchemaTarget(control)).toBe("0003_z");

    // A workspace being made at that version is said made, or not, by the target as a rollout
    // under way leaves it: the making's last reading waits for the rollout's write.
    const row = await newRow("initech");
    expect(await insertWorkspaceRow(control, row)).toBe("inserted");
    await own.query("begin");
    try {
      await own.query("update meta set value = '0004_w' where key = $1", [SCHEMA_TARGET]);
      const marked = markWorkspaceMade(control, row.id, { schemaVersion: "0003_z", now });
      await waiting();
      await own.query("commit");
      expect(await marked).toBe("off_target");
    } finally {
      await own.query("rollback");
    }
    expect((await findWorkspaceRow(control, { id: row.id }))?.state).toBe("making");
    // And a rollout's write waits for a making that is saying its workspace made.
    await own.query("begin");
    try {
      await own.query("select value from meta where key = $1 for share", [SCHEMA_TARGET]);
      const moved = moveSchemaTarget(control, { ships: ["0004_w", "0005_v"], now });
      await waiting();
      await own.query("commit");
      expect(await moved).toBe("0005_v");
    } finally {
      await own.query("rollback");
    }
  });
});
