import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabase } from "../db/client.js";
import { listOperatorActs } from "../db/control/audit.js";
import { readSchemaTarget, writeSchemaTarget } from "../db/control/meta.js";
import {
  findWorkspaceRow,
  insertWorkspaceRow,
  listWorkspaceRows,
  newWorkspaceId,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { getSchemaStatus, shippedMigrations } from "../db/migrate.js";
import { workspacesOf } from "../testing/workspaces.js";
import { runWorkspaceAdmin } from "./admin.js";
import { openWorkspaceKeys } from "./keys.js";
import { MIGRATE_USAGE, runWorkspacesRole } from "./roles.js";
import { REACHED_BY_LATER, ROLLED_OUT_BY_LATER, rollOutWorkspaces } from "./rollout.js";

// A rollout over the workspaces of a deployment (ADR-0369), against real databases: `migrate`
// brings each to this build's schema, leaves behind the one it cannot and says which, and goes on
// when it is run again; and no build but the one that rolls out makes a workspace.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex", "initech"]);
/** This build's newest migration of the board, and the one before it. */
const [PREVIOUS = "none", LATEST = "none"] = shippedMigrations().slice(-2);
/** What the image before this one ships: every migration but the newest. */
const OLDER = shippedMigrations().slice(0, -1);
/** A run migrates a database whole here, at a server every other test file works at. */
const ROLLOUT_MS = 240_000;

/** A session of the server's superuser at the control database, for what only a test writes. */
let registry: Client;

beforeAll(async () => {
  registry = new Client({ connectionString: deployment.adminUrlOf(deployment.controlDatabase) });
  await registry.connect();
});

afterAll(async () => {
  await registry?.end();
});

/** A logger that keeps what it was told, a line an entry. */
function logged(): { logger: pino.Logger; lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  return {
    lines,
    logger: pino(
      { level: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    ),
  };
}

const rowOf = async (slug: string): Promise<WorkspaceRow> => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row === undefined) {
    throw new Error(`no workspace is called ${slug}`);
  }
  return row;
};

/** Whether a workspace's database holds this build's schema, asked as its own role. */
async function currentAt(row: WorkspaceRow): Promise<boolean> {
  const keys = openWorkspaceKeys(deployment.config, row);
  if (keys === undefined) {
    throw new Error("the workspace's keys do not open");
  }
  const database = createDatabase({ connectionString: keys.databaseUrl, maxConnections: 1 });
  try {
    return (await getSchemaStatus(database)).current;
  } finally {
    await database.close();
  }
}

/** Empties a workspace's database of the board's schema and of the record of its migrations. */
async function emptied(databaseName: string): Promise<void> {
  const session = new Client({ connectionString: deployment.adminUrlOf(databaseName) });
  await session.connect();
  try {
    // Every schema the migrations made: the board's, the transcript's, and their own record.
    const { rows } = await session.query<{ name: string }>(
      "select nspname as name from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema'",
    );
    for (const { name } of rows) {
      await session.query(`drop schema ${session.escapeIdentifier(name)} cascade`);
    }
    await session.query("create schema public authorization pg_database_owner");
    // As the making leaves it: the database is the control database's role's, not its own role's.
    await session.query(
      `grant usage, create on schema public to ${session.escapeIdentifier(databaseName)}`,
    );
  } finally {
    await session.end();
  }
}

/** A row as the making writes one, with nothing made at the server for it. */
async function rowOnly(slug: string): Promise<string> {
  const id = await newWorkspaceId(deployment.control);
  expect(
    await insertWorkspaceRow(deployment.control, {
      id,
      slug,
      name: slug,
      host: `${slug}.console.example.com`,
      databaseName: `cw_${randomBytes(8).toString("hex")}`,
      databasePasswordSealed: `v1.sealed-password-of-${slug}`,
      secretSealed: `v1.sealed-secret-of-${slug}`,
      blobPrefix: `w/${id}/`,
      now: new Date(),
    }),
  ).toBe("inserted");
  return id;
}

describe("migrate, over the workspaces of a deployment", () => {
  it("brings each to this build's schema, leaves behind the one it cannot and names it, and goes on when run again, by two at once", {
    timeout: ROLLOUT_MS,
  }, async () => {
    const { config, control, admin } = deployment;
    const globex = await rowOf("globex");
    const name = admin.escapeIdentifier(globex.databaseName);
    // Two are said to be at a schema before this one, one of them with a database that holds
    // nothing and takes no connection; a third is suspended; one more is half made, and another
    // being taken away, with nothing at the server.
    await registry.query(
      "update workspaces set schema_version = '0000_before', migrated_at = null where slug in ('acme', 'globex')",
    );
    await emptied(globex.databaseName);
    await admin.query(`alter database ${name} allow_connections false`);
    await setWorkspaceState(control, (await rowOf("initech")).id, "suspended");
    await rowOnly("umbrella");
    await setWorkspaceState(control, await rowOnly("vandelay"), "deleting");
    // And one is made, with nothing of it that opens under the deployment's secret.
    const wonka = await rowOnly("wonka");
    await setWorkspaceState(control, wonka, "active");
    // The image before this one rolled out last.
    await writeSchemaTarget(control, PREVIOUS, new Date());

    const first = logged();
    expect(await runWorkspacesRole(config, first.logger, "migrate", [])).toEqual({ left: 2 });
    expect(await readSchemaTarget(control)).toBe(LATEST);
    const migrated = first.lines.filter((line) => line.msg === "workspace migrated");
    expect(migrated.map((line) => line.slug).sort()).toEqual(["acme", "initech"]);
    expect(migrated.find((line) => line.slug === "acme")).toMatchObject({
      latest: LATEST,
      from: "0000_before",
      failed: 0,
    });
    // One that was there already is said so: nothing is written of it.
    expect(migrated.find((line) => line.slug === "initech")).not.toHaveProperty("from");
    // One line for each left behind, with why: what its database said, or that it was not
    // reached at all.
    expect(
      first.lines
        .filter((line) => line.msg === "workspace left behind")
        .sort((one, other) => String(one.slug).localeCompare(String(other.slug))),
    ).toMatchObject([
      { level: 50, slug: "globex", why: expect.stringContaining("55000") },
      {
        level: 50,
        slug: "wonka",
        why: "what the control database keeps sealed of it does not open under the deployment's secret",
      },
    ]);
    expect(first.lines.filter((line) => line.level === 50)).toHaveLength(3);
    expect(first.lines.filter((line) => line.level === 40)).toMatchObject([
      {
        slug: "umbrella",
        msg: "workspace half made, and not migrated: `finish` says the words that finish it, with this image",
        finish: "admin workspace new umbrella <login> --host umbrella.console.example.com",
      },
    ]);
    expect(first.lines.at(-1)).toMatchObject({
      level: 50,
      msg: "workspaces left behind",
      target: LATEST,
      workspaces: 6,
      migrated: 1,
      behind: ["globex", "wonka"],
      making: ["umbrella"],
      deleting: 1,
    });
    // This image carries no plugin: the line says nothing of any.
    expect(first.lines.at(-1)).not.toHaveProperty("pluginUpgrades");
    const acme = await rowOf("acme");
    expect(acme).toMatchObject({ schemaVersion: LATEST, state: "active" });
    expect(acme.migratedAt).not.toBeNull();
    expect(await rowOf("globex")).toMatchObject({ schemaVersion: "0000_before", migratedAt: null });
    expect(await rowOf("umbrella")).toMatchObject({ state: "making", schemaVersion: null });

    // Mended, and run again by two at once: the one left behind is migrated whole, once.
    await admin.query(`alter database ${name} allow_connections true`);
    await setWorkspaceState(control, wonka, "deleting");
    const again = [logged(), logged()] as const;
    expect(
      await Promise.all(
        again.map(({ logger }) => runWorkspacesRole(config, logger, "migrate", [])),
      ),
    ).toEqual([{ left: 0 }, { left: 0 }]);
    expect(await currentAt(await rowOf("globex"))).toBe(true);
    const both = again.flatMap(({ lines }) =>
      lines.filter((line) => line.msg === "workspace migrated" && line.slug === "globex"),
    );
    expect(both).toHaveLength(2);
    expect(both.filter((line) => line.from === "0000_before")).toHaveLength(1);
    for (const { lines } of again) {
      expect(lines.at(-1)).toMatchObject({ level: 30, msg: "workspaces migrated", behind: [] });
    }
    const after = await Promise.all(["acme", "globex", "initech"].map(rowOf));
    expect(after.map((row) => row.schemaVersion)).toEqual([LATEST, LATEST, LATEST]);
    expect(after[2]?.state).toBe("suspended");

    // And once more, with nothing left to do: nothing is written.
    const last = logged();
    expect(await runWorkspacesRole(config, last.logger, "migrate", [])).toEqual({ left: 0 });
    expect(last.lines.at(-1)).toMatchObject({ msg: "workspaces migrated", migrated: 0 });
    expect(await Promise.all(["acme", "globex", "initech"].map(rowOf))).toEqual(after);
    expect(await runWorkspacesRole(config, last.logger, "migrate", ["everything"])).toEqual({
      usage: MIGRATE_USAGE,
    });
  });

  it("writes into the row of a workspace it leaves behind the schema its database holds", {
    timeout: ROLLOUT_MS,
  }, async () => {
    const { config, control, admin } = deployment;
    await writeSchemaTarget(control, LATEST, new Date());
    const acme = await rowOf("acme");
    expect(acme.schemaVersion).toBe(LATEST);
    const name = admin.escapeIdentifier(acme.databaseName);
    // Its database is at the migration before this build's last, as one put back from a copy
    // made before the rollout is, and takes no change; its row still says this build's schema.
    const session = new Client({ connectionString: deployment.adminUrlOf(acme.databaseName) });
    await session.connect();
    try {
      const {
        rows: [newest],
      } = await session.query<{ hash: string; created_at: string }>(
        "delete from drizzle.__drizzle_migrations where created_at = (select max(created_at) from drizzle.__drizzle_migrations) returning hash, created_at",
      );
      if (newest === undefined) {
        throw new Error("the database holds no migration");
      }
      // While another run holds its migrations' lock, it is left behind and nothing is written
      // of it: what that run brings it to is that run's to write.
      await session.query("select pg_advisory_lock(5434002)");
      const waited = logged();
      expect(await rollOutWorkspaces(config, waited.logger, { lockWaitMs: 0 })).toEqual({
        left: 1,
      });
      expect(waited.lines.filter((line) => line.msg === "workspace left behind")).toMatchObject([
        { slug: "acme", why: expect.stringContaining("held their lock") },
      ]);
      expect(await rowOf("acme")).toEqual(acme);
      await session.query("select pg_advisory_unlock(5434002)");

      await admin.query(`alter database ${name} set default_transaction_read_only = on`);
      try {
        const { logger, lines } = logged();
        expect(await runWorkspacesRole(config, logger, "migrate", [])).toEqual({ left: 1 });
        expect(lines.filter((line) => line.msg === "workspace left behind")).toMatchObject([
          { level: 50, slug: "acme", why: expect.stringContaining("25006") },
        ]);
        // Its row says what its database says, and when it was last migrated stays.
        expect(await rowOf("acme")).toEqual({ ...acme, schemaVersion: PREVIOUS });
        // So the list and the check say one thing of it.
        expect(await runWorkspaceAdmin(config, ["workspace", "list"], { control })).toMatchObject({
          said: expect.stringContaining(
            `acme (acme), acme.console.example.com, active, schema ${PREVIOUS}`,
          ),
        });
        expect(await runWorkspaceAdmin(config, ["workspace", "check"], { control })).toMatchObject({
          said: expect.stringContaining(`acme is behind this build's schema (${LATEST})`),
        });
        // Run again with nothing mended, it is left behind again, and nothing is written.
        expect(await runWorkspacesRole(config, logged().logger, "migrate", [])).toEqual({
          left: 1,
        });
        expect(await rowOf("acme")).toEqual({ ...acme, schemaVersion: PREVIOUS });
        // Where its database holds a migration this build does not ship, a later build's, this
        // one has no name for where it stands, and writes none.
        await session.query(
          "insert into drizzle.__drizzle_migrations (hash, created_at) values ('later', 99999999999999)",
        );
        expect(await runWorkspacesRole(config, logged().logger, "migrate", [])).toEqual({
          left: 1,
        });
        expect(await rowOf("acme")).toEqual({ ...acme, schemaVersion: PREVIOUS });
      } finally {
        await admin.query(`alter database ${name} reset default_transaction_read_only`);
        await session.query("delete from drizzle.__drizzle_migrations where hash = 'later'");
        await session.query(
          "insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)",
          [newest.hash, newest.created_at],
        );
      }
    } finally {
      await session.end();
    }
    // Mended, the next run finds it where the build is, and writes that.
    expect(await runWorkspacesRole(config, logged().logger, "migrate", [])).toEqual({ left: 0 });
    expect(await rowOf("acme")).toMatchObject({ schemaVersion: LATEST, state: "active" });
  });

  it("moves the target before it reads which workspaces there are: one said made while it waited is migrated by it", {
    timeout: ROLLOUT_MS,
  }, async () => {
    const { config, control } = deployment;
    // The image before rolled out last, and is saying a workspace made: its last step holds
    // the target, as the making's does, and has not committed.
    await writeSchemaTarget(control, PREVIOUS, new Date());
    await registry.query(
      "update workspaces set state = 'making', schema_version = null where slug = 'acme'",
    );
    const { logger, lines } = logged();
    let rolling: Promise<{ readonly left: number }> | undefined;
    await registry.query("begin");
    try {
      await registry.query("select value from meta where key = 'schema_target' for share");
      rolling = rollOutWorkspaces(config, logger);
      // The rollout waits for it at the target, and has read no workspace yet.
      await vi.waitFor(
        async () => {
          const { rows } = await deployment.admin.query(
            "select 1 from pg_stat_activity where datname = $1 and application_name = 'console-migrate' and wait_event_type = 'Lock'",
            [deployment.controlDatabase],
          );
          expect(rows).toHaveLength(1);
        },
        { timeout: 10_000, interval: 20 },
      );
      await registry.query(
        "update workspaces set state = 'active', schema_version = $1 where slug = 'acme'",
        [PREVIOUS],
      );
      await registry.query("commit");
    } finally {
      await registry.query("rollback");
    }
    expect(await rolling).toEqual({ left: 0 });
    // Made at the version before as the rollout began, it is in the rollout's list.
    expect(
      lines.filter((line) => line.msg === "workspace migrated" && line.slug === "acme"),
    ).toMatchObject([{ from: PREVIOUS, latest: LATEST }]);
    expect(lines.at(-1)).toMatchObject({ msg: "workspaces migrated", target: LATEST });
    expect(lines.at(-1)?.making).not.toContain("acme");
    expect(await rowOf("acme")).toMatchObject({ state: "active", schemaVersion: LATEST });
  });

  it("writes nothing of a workspace a later image's rollout reached while this one waited for its migrations' lock", {
    timeout: ROLLOUT_MS,
  }, async () => {
    const { config, control } = deployment;
    const LATER = "9999_later";
    await writeSchemaTarget(control, LATEST, new Date());
    const acme = await rowOf("acme");
    const { migratedAt } = await rowOf("globex");
    const session = new Client({ connectionString: deployment.adminUrlOf(acme.databaseName) });
    await session.connect();
    try {
      // The later image's run holds the workspace's migrations; this one's has begun, read which
      // workspaces there are, and waits for them.
      await session.query("select pg_advisory_lock(5434002)");
      const { logger, lines } = logged();
      const rolling = rollOutWorkspaces(config, logger);
      await vi.waitFor(
        () =>
          expect(
            lines.find((line) => line.msg === "waiting for the migrations' lock"),
          ).toMatchObject({ slug: "acme" }),
        { timeout: 60_000, interval: 20 },
      );
      // It brings the workspace to its own schema, writes that, and lets go of the lock.
      await session.query(
        "insert into drizzle.__drizzle_migrations (hash, created_at) values ('later', 99999999999999)",
      );
      const { rowCount } = await registry.query(
        "update workspaces set schema_version = $1, migrated_at = now() where slug = 'acme'",
        [LATER],
      );
      expect(rowCount).toBe(1);
      const written = await rowOf("acme");
      await session.query("select pg_advisory_unlock(5434002)");

      // This one's goes on, finds nothing to apply, and leaves the row as the later one wrote it.
      expect(await rolling).toEqual({ left: 0 });
      expect(await rowOf("acme")).toEqual(written);
      expect(written.schemaVersion).toBe(LATER);
      expect(lines.filter((line) => line.slug === "acme").at(-1)).toMatchObject({
        level: 40,
        msg: REACHED_BY_LATER,
        latest: LATEST,
      });
      // The others are this image's to say, and were there already.
      expect(await rowOf("globex")).toMatchObject({ schemaVersion: LATEST, migratedAt });
      expect(lines.at(-1)).toMatchObject({ msg: "workspaces migrated", migrated: 0, behind: [] });
    } finally {
      await session.query("delete from drizzle.__drizzle_migrations where hash = 'later'");
      await session.end();
      await registry.query("update workspaces set schema_version = $1 where slug = 'acme'", [
        LATEST,
      ]);
    }
  });

  it("takes nothing back where the image before runs after this one's rollout, and makes no workspace", {
    timeout: ROLLOUT_MS,
  }, async () => {
    const { config, control } = deployment;
    // This image's rollout, then the one before's: a container of the older version that
    // starts late, or an operator who runs what a refusal told them to.
    expect(await runWorkspacesRole(config, logged().logger, "migrate", [])).toEqual({ left: 0 });
    expect(await readSchemaTarget(control)).toBe(LATEST);
    const rows = await listWorkspaceRows(control);
    const acts = await listOperatorActs(control, 1);
    const { logger, lines } = logged();
    expect(await rollOutWorkspaces(config, logger, { ships: OLDER })).toEqual({ left: 0 });
    // One line, and nothing else: no workspace is read, migrated or written.
    expect(lines).toMatchObject([
      { level: 40, msg: ROLLED_OUT_BY_LATER, target: LATEST, latest: PREVIOUS },
    ]);
    expect(lines).toHaveLength(1);
    expect(await readSchemaTarget(control)).toBe(LATEST);
    expect(await listWorkspaceRows(control)).toEqual(rows);
    // It makes no workspace either, and is not told to run its own migrate, which would do
    // nothing: the image that rolled out makes it.
    const words = ["workspace", "new", "stark", "ada", "--host", "stark.console.example.com"];
    expect(await runWorkspaceAdmin(config, words, { control, ships: OLDER })).toEqual({
      refused: true,
      said: `the deployment's workspaces are at a later image's schema (${LATEST}) than this image's (${PREVIOUS}): make the workspace with the image migrate last ran with`,
    });
    expect(await findWorkspaceRow(control, { slug: "stark" })).toBeUndefined();
    expect(await readSchemaTarget(control)).toBe(LATEST);
    expect((await listOperatorActs(control, 2))[1]).toEqual(acts[0]);
  });
});

describe("the making of a workspace, beside a rollout", () => {
  const words = ["workspace", "new", "hooli", "ada", "--host", "hooli.console.example.com"];

  it("is refused by a build that is not the one the deployment's workspaces are brought to", async () => {
    const { config, control } = deployment;
    // The image before rolled out last: this one's migrate has not run yet.
    await writeSchemaTarget(control, PREVIOUS, new Date());
    expect(await runWorkspaceAdmin(config, words, { control })).toEqual({
      refused: true,
      said: `this image's schema (${LATEST}) is not the one the deployment's workspaces are being brought to (${PREVIOUS}): run migrate with this image first, or make the workspace with the image migrate last ran with`,
    });
    // A later image did: its migrate is not this one's to run again.
    await writeSchemaTarget(control, "9999_later", new Date());
    expect(await runWorkspaceAdmin(config, words, { control })).toEqual({
      refused: true,
      said: `the deployment's workspaces are at a later image's schema (9999_later) than this image's (${LATEST}): make the workspace with the image migrate last ran with`,
    });
    // And before any rollout wrote one at all.
    await registry.query("delete from meta where key = 'schema_target'");
    expect(await runWorkspaceAdmin(config, words, { control })).toEqual({
      refused: true,
      said: "no rollout has run over this deployment yet: run migrate with this image first",
    });
    // Nothing was written of it but the refusals.
    expect(await findWorkspaceRow(control, { slug: "hooli" })).toBeUndefined();
    expect((await listOperatorActs(control, 3)).map((act) => [act.outcome, act.detail])).toEqual([
      ["refused", { slug: "hooli", host: "hooli.console.example.com", step: "version" }],
      ["refused", { slug: "hooli", host: "hooli.console.example.com", step: "version" }],
      ["refused", { slug: "hooli", host: "hooli.console.example.com", step: "version" }],
    ]);
  });

  it("stays half made where a rollout to another version began meanwhile, and is finished by the build that rolls out", {
    timeout: ROLLOUT_MS,
  }, async () => {
    const { config, control } = deployment;
    await writeSchemaTarget(control, LATEST, new Date());
    // The target turns once the making is past its first reading of it: as its name is drawn.
    let turned: Promise<void> | undefined;
    const random = (bytes: number): Buffer => {
      turned ??= writeSchemaTarget(control, PREVIOUS, new Date());
      return randomBytes(bytes);
    };
    expect(await runWorkspaceAdmin(config, words, { control, random })).toEqual({
      refused: true,
      said: "hooli is half made, and served to nobody: it stopped at its version: a rollout to another version began while it was being made: the image that rolls out finishes it. Run the same words again once that is mended",
    });
    await turned;
    expect(await rowOf("hooli")).toMatchObject({ state: "making", schemaVersion: null });

    // The rollout of this build leaves it to the word that makes it, which then finishes it.
    const { logger, lines } = logged();
    expect(await runWorkspacesRole(config, logger, "migrate", [])).toEqual({ left: 0 });
    expect(lines.at(-1)).toMatchObject({ making: expect.arrayContaining(["hooli"]) });
    expect(await rowOf("hooli")).toMatchObject({ state: "making" });
    expect(await runWorkspaceAdmin(config, words, { control })).toEqual({
      refused: false,
      said: expect.stringContaining(
        "hooli is made whole, and answers at hooli.console.example.com",
      ),
    });
    expect(await rowOf("hooli")).toMatchObject({ state: "active", schemaVersion: LATEST });
  });
});
