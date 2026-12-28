import { createHash } from "node:crypto";
import { once } from "node:events";
import { connect, type Socket } from "node:net";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { createBucketStore } from "../adapters/bucket.js";
import { listOperatorActs } from "../db/control/audit.js";
import { createControlDatabase } from "../db/control/client.js";
import { readDatabases } from "../db/control/cluster.js";
import { findWorkspaceRow, type WorkspaceRow } from "../db/control/workspaces.js";
import { bucketEnvironment, ensureBucket, keysUnder, testBucket } from "../testing/bucket.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type RemovalOptions, type RemovalStep, removeWorkspace } from "./removal.js";
import { runWorkspacesRole } from "./roles.js";
import { workspaceConfigOf } from "./unit-config.js";

// Taking a workspace away, and keeping one unchanged (ADR-0370), against a real server and a
// real bucket: what a deletion leaves is searched for over the whole server, the whole control
// database and the bucket, and not asked of a list somebody thought of; and a deletion that is
// stopped between any two of its steps, as a process that is killed stops, is finished by the
// same words.

const at = testBucket(process.env.TEST_S3_URL);
const files = `test-${createHash("sha256").update(`${process.pid} ${Date.now()}`).digest("hex").slice(0, 8)}/`;
const deployment = deploymentOf(process.env.TEST_DATABASE_URL, {
  environment: bucketEnvironment(at, files),
});
const logger = pino({ level: "silent" });

beforeAll(() => ensureBucket(at));

const say = (...words: string[]) =>
  runWorkspacesRole(deployment.config, logger, "admin", ["workspace", ...words]);

const remove = (slug: string, over: Partial<RemovalOptions> = {}) =>
  removeWorkspace(
    {
      config: deployment.config,
      control: deployment.control,
      logger,
      now: new Date(),
      settle: () => Promise.resolve(),
      ...over,
    },
    slug,
  );

const rowOf = async (slug: string): Promise<WorkspaceRow> => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row === undefined) {
    throw new Error(`no workspace is called ${slug}`);
  }
  return row;
};

/** What a workspace holds beyond its rows: files on both shelves, and a role made for a part of it. */
async function furnish(row: WorkspaceRow): Promise<void> {
  const config = workspaceConfigOf(deployment.config, row);
  if (config?.blobs.bucket === undefined) {
    throw new Error("the workspace keeps no files in the bucket");
  }
  const store = createBucketStore(config.blobs.bucket, { logger, userAgent: "console-test/0" });
  for (const text of ["one", "two", "three"]) {
    await store.put(new TextEncoder().encode(`${row.slug} ${text}`), new Date());
  }
  await store.put(new TextEncoder().encode("a turn"), new Date(), { transcript: "2026-11" });
  // As the control database's role makes one for a plugin's schema, with a table of its own.
  const part = `${row.databaseName}_p_notes`;
  const control = new Client({ connectionString: deployment.config.control.url });
  await control.connect();
  try {
    await control.query(`create role ${part} with nologin noinherit`);
  } finally {
    await control.end();
  }
  const session = new Client({ connectionString: deployment.adminUrlOf(row.databaseName) });
  await session.connect();
  try {
    await session.query(`create schema plugin_notes authorization ${row.databaseName}`);
    await session.query("create table plugin_notes.pages (id int)");
    await session.query(`alter table plugin_notes.pages owner to ${part}`);
  } finally {
    await session.end();
  }
}

/** Every place of the server, the control database and the bucket where something of a workspace is found. */
async function found(row: WorkspaceRow): Promise<string[]> {
  const places: string[] = [];
  const { rows: names } = await deployment.admin.query<{ what: string; name: string }>(
    "select 'role' as what, rolname::text as name from pg_roles union all select 'database', datname::text from pg_database",
  );
  places.push(
    ...names
      .filter((one) => one.name.includes(row.databaseName))
      .map((one) => `${one.what} ${one.name}`),
  );
  const session = new Client({
    connectionString: deployment.adminUrlOf(deployment.controlDatabase),
  });
  await session.connect();
  try {
    const { rows: tables } = await session.query<{ table: string }>(
      "select format('%I.%I', schemaname, tablename) as table from pg_tables where schemaname not in ('pg_catalog', 'information_schema')",
    );
    for (const { table } of tables) {
      const { rows } = await session.query<{ line: string }>(
        `select t::text as line from ${table} t where t::text ~ $1`,
        [[row.id, row.slug, row.host, row.databaseName].join("|").replaceAll(".", "\\.")],
      );
      places.push(...rows.map(({ line }) => `${table}: ${line}`));
    }
  } finally {
    await session.end();
  }
  places.push(...(await keysUnder(at, `${files}${row.blobPrefix}`)));
  return places;
}

/**
 * A connection that stands in the middle of its sign-in: the server asked for its password, and
 * waits. Every drop at the server waits with it, the other test files' too: a few seconds at most.
 */
async function signingInAt(address: string): Promise<Socket> {
  const url = new URL(address);
  const words = Buffer.from(
    `user\0${decodeURIComponent(url.username)}\0database\0${url.pathname.slice(1)}\0\0`,
  );
  const packet = Buffer.alloc(8 + words.length);
  packet.writeInt32BE(packet.length, 0);
  packet.writeInt32BE(3 << 16, 4);
  words.copy(packet, 8);
  const socket = connect(Number(url.port || 5432), url.hostname);
  socket.on("error", () => {});
  socket.write(packet);
  const [answered] = (await once(socket, "data")) as [Buffer];
  // "R" is about signing in, and any number but 0 after its length asks for something.
  if (answered[0] !== "R".charCodeAt(0) || answered.readInt32BE(5) === 0) {
    throw new Error("the server asked for no password");
  }
  return socket;
}

/** The lines of the operator's record are the one thing that names a workspace once it is gone. */
const beyondTheRecord = (places: readonly string[]): string[] =>
  places.filter((place) => !place.startsWith("public.operator_audit: "));

describe("keeping a workspace unchanged", () => {
  it("suspends one and serves it again, says one that stands so already, and refuses one half made or going", async () => {
    await deployment.make("paused");
    expect(await say("suspend", "paused")).toEqual({
      said: "paused is suspended: whoever is in it reads it, nothing in it is changed, no agent is woken and no job runs, once every process has read the registry again, within a minute. admin workspace resume paused serves it again",
      refused: false,
    });
    expect((await rowOf("paused")).state).toBe("suspended");
    expect(await say("suspend", "paused")).toEqual({
      said: "paused is suspended already",
      refused: false,
    });
    expect(await say("list")).toMatchObject({
      said: expect.stringContaining("paused (paused), paused.console.example.com, suspended"),
    });
    expect(await say("resume", "paused")).toEqual({
      said: "paused is served again, once every process has read the registry again, within a minute",
      refused: false,
    });
    expect((await rowOf("paused")).state).toBe("active");
    expect(await say("resume", "paused")).toEqual({
      said: "paused is not suspended",
      refused: false,
    });
    const acts = (await listOperatorActs(deployment.control))
      .filter((act) => act.act === "workspace suspend" || act.act === "workspace resume")
      .map((act) => [act.act, act.outcome, act.detail])
      .reverse();
    expect(acts).toEqual([
      ["workspace suspend", "done", { slug: "paused" }],
      ["workspace suspend", "done", { slug: "paused", already: true }],
      ["workspace resume", "done", { slug: "paused" }],
      ["workspace resume", "done", { slug: "paused", already: true }],
    ]);

    expect(await say("suspend", "nobody")).toEqual({
      said: "no workspace is called nobody: admin workspace list says which there are",
      refused: true,
    });
    const { id, host, name } = await rowOf("paused");
    const called = name === "paused" ? "" : ` --name '${name}'`;
    const session = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await session.connect();
    try {
      for (const [state, words] of [
        [
          "making",
          `paused is half made, and served to nobody: finish it with admin workspace new paused <login> --host ${host}${called}, or take it away with admin workspace delete paused --confirm paused`,
        ],
        [
          "deleting",
          "paused is being taken away: admin workspace delete paused --confirm paused goes on with it",
        ],
      ] as const) {
        await session.query("update workspaces set state = $1 where id = $2", [state, id]);
        expect(await say("suspend", "paused")).toEqual({ said: words, refused: true });
        expect(await say("resume", "paused")).toEqual({ said: words, refused: true });
        expect((await rowOf("paused")).state).toBe(state);
      }
    } finally {
      await session.end();
    }
  }, 90_000);
});

describe("taking a workspace away", () => {
  it("leaves nothing of it at the server, in the control database or in the bucket, and everything of another", async () => {
    const gone = await deployment.make("gone");
    const stays = await deployment.make("stays");
    await furnish(gone);
    await furnish(stays);
    expect(beyondTheRecord(await found(gone))).toHaveLength(3 + 1 + 4);
    const others = beyondTheRecord(await found(stays));
    // Somebody is in it still: a session of its own role, as a process that serves it holds.
    const open = new Client({ connectionString: deployment.adminUrlOf(gone.databaseName) });
    open.on("error", () => {});
    await open.connect();
    await open.query(`set role ${gone.databaseName}`);
    await open.end();
    const held = workspaceConfigOf(deployment.config, gone)?.database.url;
    const inside = new Client({ connectionString: held });
    const ended = new Promise<void>((resolve) => inside.on("error", () => resolve()));
    await inside.connect();

    expect(await remove("gone")).toEqual({
      said: "gone is deleted: its database, its 2 roles, 4 files in the bucket and its row are gone. What is left is the operator's record, whose earlier lines say its short name and its host, and whatever backups of the server and of the bucket you keep",
      refused: false,
    });
    await ended;
    expect(beyondTheRecord(await found(gone))).toEqual([]);
    expect(beyondTheRecord(await found(stays))).toEqual(others);

    // The line that outlives it: its id and the moment, and nothing else of it.
    const [last] = await listOperatorActs(deployment.control, 1);
    expect(last).toMatchObject({
      act: "workspace delete",
      outcome: "done",
      workspaceId: gone.id,
      detail: {},
    });
    expect(await say("check")).toMatchObject({ refused: false });
    expect(await say("delete", "gone", "--confirm", "gone")).toEqual({
      said: "no workspace is called gone: admin workspace list says which there are",
      refused: true,
    });
    // Its short name and its host are anybody's again.
    expect((await deployment.make("gone")).id).not.toBe(gone.id);
  }, 180_000);

  it("takes a database away whether it is the control database's role's or the workspace's own, and leaves one that is neither", async () => {
    const id = (name: string) => deployment.admin.escapeIdentifier(name);
    for (const [slug, owner] of [
      ["of-control", () => deployment.controlRole],
      ["of-its-own", (row: WorkspaceRow) => row.databaseName],
    ] as const) {
      const row = await deployment.make(slug);
      await furnish(row);
      await deployment.admin.query(
        `alter database ${id(row.databaseName)} owner to ${id(owner(row))}`,
      );
      await deployment.admin.query(
        `grant connect on database ${id(row.databaseName)} to ${id(row.databaseName)}`,
      );
      const inside = new Client({
        connectionString: workspaceConfigOf(deployment.config, row)?.database.url,
      });
      const ended = new Promise<void>((resolve) => inside.on("error", () => resolve()));
      await inside.connect();
      expect(await remove(slug), slug).toMatchObject({ refused: false });
      await ended;
      expect(beyondTheRecord(await found(row)), slug).toEqual([]);
    }
    const row = await deployment.make("of-another");
    const { rows } = await deployment.admin.query<{ name: string }>("select current_user as name");
    await deployment.admin.query(
      `alter database ${id(row.databaseName)} owner to ${id(rows[0]?.name ?? "")}`,
    );
    const refused = await remove("of-another");
    expect(refused.refused).toBe(true);
    expect(refused.said).toContain("the workspace's database is another role's");
    await deployment.admin.query(
      `alter database ${id(row.databaseName)} owner to ${id(deployment.controlRole)}`,
    );
    expect(await remove("of-another")).toMatchObject({ refused: false });
  }, 180_000);

  it("is finished by the same words after being killed between any two of its steps, and says meanwhile what is left", async () => {
    const row = await deployment.make("stopped");
    await furnish(row);
    const left: Record<RemovalStep, string> = {
      state: "its database and 2 roles, its files and its row are left",
      sessions: "its database and 2 roles, its files and its row are left",
      database: "2 roles, its files and its row are left",
      roles: "what is left is its files and its row",
      files: "what is left is its files and its row",
      row: "",
    };
    for (const step of ["state", "sessions", "database", "roles", "files"] as const) {
      // A process that is killed: it goes no further, none of its endings run, and the server
      // ends its sessions.
      const control = createControlDatabase({
        connectionString: deployment.config.control.url,
        applicationName: "console-admin",
        // As long as a server that every other file is loading may take to let it in.
        connectTimeoutMs: 30_000,
      });
      await new Promise<void>((resolve, reject) => {
        remove("stopped", {
          control,
          afterStep: (done) => {
            if (done !== step) {
              return Promise.resolve();
            }
            resolve();
            return new Promise<void>(() => {});
          },
        }).then((answered) => reject(new Error(`it was not stopped: ${answered.said}`)), reject);
      });
      await deployment.admin.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'console-admin' and datname = $1",
        [deployment.controlDatabase],
      );
      expect((await rowOf("stopped")).state, step).toBe("deleting");
      const checked = await say("check");
      expect("said" in checked && checked.said, step).toContain(
        `stopped is being taken away, and served to nobody: ${left[step]}: admin workspace delete stopped --confirm stopped goes on with it`,
      );
      expect(checked, step).toMatchObject({ refused: false });
    }
    expect(await say("list")).toMatchObject({
      said: expect.stringMatching(
        /stopped \(stopped\), .*: admin workspace delete stopped --confirm stopped goes on with it/,
      ),
    });
    expect(await remove("stopped")).toMatchObject({ refused: false });
    expect(beyondTheRecord(await found(row))).toEqual([]);
  }, 180_000);

  it("goes on with a database whose drop was cut short, and says what holds one up while it waits", async () => {
    const { databaseName } = await deployment.make("held-up");
    const lines: string[] = [];
    const telling = pino({ level: "info" }, { write: (line: string) => lines.push(line) });
    const { admin } = deployment;
    // Somebody who began to sign in, at another database, and never answers for the password.
    const signingIn = await signingInAt(deployment.adminUrlOf("postgres"));
    try {
      const cut = remove("held-up");
      await expect
        .poll(async () => {
          const { rows } = await admin.query<{ canceled: boolean }>(
            "select pg_cancel_backend(pid) as canceled from pg_stat_activity where query ilike $1 and wait_event = 'ProcSignalBarrier'",
            [`drop database "${databaseName}"%`],
          );
          return rows;
        })
        .toEqual([{ canceled: true }]);
      expect(await cut).toEqual({
        refused: true,
        said: "held-up is being deleted, and served to nobody: it stopped at its database: the workspace's database could not be dropped: the database answered 57014, canceling statement due to user request: one connection anywhere at the server that has begun to sign in and not ended it holds up every drop there, until the server ends it (authentication_timeout, a minute unless it is set). Still to go: its database, 1 role, its files and its row. Run the same words again once that is mended",
      });
      // The server lets nobody into it any more, and refuses every change of it but its drop.
      expect((await readDatabases(deployment.control)).get(databaseName)?.halfDropped).toBe(true);
      expect(await say("check")).toMatchObject({
        refused: false,
        said: expect.stringContaining(
          "held-up is being taken away, and served to nobody: its database and 1 role, its files and its row are left: admin workspace delete held-up --confirm held-up goes on with it",
        ),
      });
      const again = remove("held-up", { logger: telling });
      await expect
        .poll(() => lines.join(""), { timeout: 20_000 })
        .toContain("waiting for the server to drop the database: one connection anywhere");
      signingIn.destroy();
      expect(await again).toMatchObject({ refused: false });
    } finally {
      signingIn.destroy();
    }
    expect((await readDatabases(deployment.control)).has(databaseName)).toBe(false);
  }, 120_000);

  it("says what it could not take away and ends as a rollout that left one behind, then goes on", async () => {
    const row = await deployment.make("stuck");
    await furnish(row);
    // What a role of the workspace's holds elsewhere keeps the server from dropping it.
    const elsewhere = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await elsewhere.connect();
    try {
      await elsewhere.query("create table held (id int)");
      await elsewhere.query(`grant select on held to ${row.databaseName}`);
      const stopped = await remove("stuck");
      expect(stopped.refused).toBe(true);
      expect(stopped.said).toMatch(
        /^stuck is being deleted, and served to nobody: it stopped at its roles: the workspace's role could not be dropped: the database answered 2BP01, .*\. Still to go: 1 role, its files and its row\. Run the same words again once that is mended$/,
      );
      expect((await listOperatorActs(deployment.control, 1))[0]).toMatchObject({
        act: "workspace delete",
        outcome: "failed",
        detail: { slug: "stuck", step: "roles" },
      });
      await elsewhere.query("drop table held");
    } finally {
      await elsewhere.end();
    }
    // A bucket that is not there is no reason to say the files gone.
    const lost = await remove("stuck", {
      config: deployment.configWith({ S3_BUCKET: `${at.bucket}-nowhere` }),
    });
    expect(lost.said).toContain(
      "it stopped at its files: blob_store.bucket_not_found, there is no such bucket at the endpoint. Still to go: its files and its row.",
    );
    expect(lost.refused).toBe(true);
    expect(await remove("stuck")).toMatchObject({ refused: false });
    expect(beyondTheRecord(await found(row))).toEqual([]);
  }, 120_000);

  it("finds a file that arrives after the files were looked for, from a request let in before", async () => {
    const row = await deployment.make("late");
    await furnish(row);
    const waited: number[] = [];
    expect(
      await remove("late", {
        // While it waits for the last of them, the last of them arrives.
        settle: async (ms) => {
          waited.push(ms);
          expect(await keysUnder(at, `${files}${row.blobPrefix}`)).toEqual([]);
          const config = workspaceConfigOf(deployment.config, row);
          if (config?.blobs.bucket !== undefined) {
            await createBucketStore(config.blobs.bucket, {
              logger,
              userAgent: "console-test/0",
            }).put(new TextEncoder().encode("late"), new Date());
          }
        },
      }),
    ).toMatchObject({ said: expect.stringContaining("5 files in the bucket"), refused: false });
    // As long as the bucket is given to take a file, and as long again, from the drop on.
    expect(waited).toHaveLength(1);
    expect(waited[0]).toBeGreaterThan(60_000);
    expect(waited[0]).toBeLessThanOrEqual(120_000);
    expect(beyondTheRecord(await found(row))).toEqual([]);
  }, 60_000);

  it("takes a workspace that is half made away too, and leaves one kept at another server alone", async () => {
    const half = await deployment.make("half");
    const session = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await session.connect();
    try {
      await session.query("update workspaces set state = 'making' where id = $1", [half.id]);
      await deployment.admin.query(`drop database ${half.databaseName}`);
      expect(await remove("half")).toMatchObject({ refused: false });
      expect(beyondTheRecord(await found(half))).toEqual([]);

      const away = await deployment.make("away");
      await session.query("update workspaces set database_url_sealed = 'sealed' where id = $1", [
        away.id,
      ]);
      expect(await remove("away")).toEqual({
        said: "away keeps its database at another server, which this deployment's role may not take away",
        refused: true,
      });
      expect((await rowOf("away")).state).toBe("active");
    } finally {
      await session.end();
    }
  }, 90_000);

  it("waits for a making that is under way, and says so where it does not end", async () => {
    const holder = new Client({ connectionString: deployment.config.control.url });
    await holder.connect();
    try {
      await holder.query("select pg_advisory_lock(5434004)");
      expect(await remove("nobody", { lockWaitMs: 300 })).toEqual({
        said: expect.stringMatching(
          /^another workspace is being made or taken away at this deployment, and was for longer than 0\.3 s: .*process \d+ at the database.*; run the same words again once it has ended$/,
        ),
        refused: true,
      });
    } finally {
      await holder.end();
    }
  });
});
