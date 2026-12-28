import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../db/client.js";
import { listOperatorActs } from "../db/control/audit.js";
import { readSchemaTarget, writeSchemaTarget } from "../db/control/meta.js";
import {
  findWorkspaceRow,
  insertWorkspaceRow,
  newWorkspaceId,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { getSchemaStatus, latestMigration } from "../db/migrate.js";
import { workspacesOf } from "../testing/workspaces.js";
import { runWorkspaceAdmin } from "./admin.js";
import { openWorkspaceKeys } from "./keys.js";
import { MIGRATE_USAGE, runWorkspacesRole } from "./roles.js";

// A rollout over the workspaces of a deployment (ADR-0369), against real databases: `migrate`
// brings each to this build's schema, leaves behind the one it cannot and says which, and goes on
// when it is run again; and no build but the one that rolls out makes a workspace.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex", "initech"]);
const LATEST = latestMigration()?.tag ?? "none";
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
    await writeSchemaTarget(control, "0000_before", new Date());

    const first = logged();
    expect(await runWorkspacesRole(config, first.logger, "migrate", [])).toEqual({ left: 1 });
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
    expect(first.lines.filter((line) => line.msg === "workspace left behind")).toMatchObject([
      { level: 50, slug: "globex", why: expect.stringContaining("55000") },
    ]);
    expect(first.lines.filter((line) => line.level === 40)).toMatchObject([
      {
        slug: "umbrella",
        msg: "workspace half made, and not migrated: admin workspace new with its name finishes it with this image",
      },
    ]);
    expect(first.lines.at(-1)).toMatchObject({
      level: 50,
      msg: "workspaces left behind",
      target: LATEST,
      workspaces: 5,
      migrated: 1,
      behind: ["globex"],
      making: ["umbrella"],
      deleting: 1,
      pluginUpgrades: "none: no plugin runs over several workspaces",
    });
    const acme = await rowOf("acme");
    expect(acme).toMatchObject({ schemaVersion: LATEST, state: "active" });
    expect(acme.migratedAt).not.toBeNull();
    expect(await rowOf("globex")).toMatchObject({ schemaVersion: "0000_before", migratedAt: null });
    expect(await rowOf("umbrella")).toMatchObject({ state: "making", schemaVersion: null });

    // Mended, and run again by two at once: the one left behind is migrated whole, once.
    await admin.query(`alter database ${name} allow_connections true`);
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
});

describe("the making of a workspace, beside a rollout", () => {
  const words = ["workspace", "new", "hooli", "ada", "--host", "hooli.console.example.com"];

  it("is refused by a build that is not the one the deployment's workspaces are brought to", async () => {
    const { config, control } = deployment;
    await writeSchemaTarget(control, "9999_another", new Date());
    expect(await runWorkspaceAdmin(config, words, { control })).toEqual({
      refused: true,
      said: `this image's schema (${LATEST}) is not the one the deployment's workspaces are being brought to (9999_another): run migrate with this image first, or make the workspace with the image migrate last ran with`,
    });
    // And before any rollout wrote one at all.
    await registry.query("delete from meta where key = 'schema_target'");
    expect(await runWorkspaceAdmin(config, words, { control })).toEqual({
      refused: true,
      said: "no rollout has run over this deployment yet: run migrate with this image first",
    });
    // Nothing was written of it but the refusals.
    expect(await findWorkspaceRow(control, { slug: "hooli" })).toBeUndefined();
    expect((await listOperatorActs(control, 2)).map((act) => [act.outcome, act.detail])).toEqual([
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
      turned ??= writeSchemaTarget(control, "9999_another", new Date());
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
