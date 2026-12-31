import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { connect, type Socket } from "node:net";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { WORKSPACE_CLOSED_DAYS } from "@skillcdn/console/api";
import { Client } from "pg";
import { pino } from "pino";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createBucketStore } from "../adapters/bucket.js";
import { listOperatorActs } from "../db/control/audit.js";
import { createControlDatabase } from "../db/control/client.js";
import { readDatabases, readRoles } from "../db/control/cluster.js";
import {
  findWorkspaceRow,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { bucketEnvironment, ensureBucket, keysUnder, testBucket } from "../testing/bucket.js";
import { deploymentOf } from "../testing/workspaces.js";
import { drawWorkspaceName } from "./provision.js";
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

/** A deletion as the words at the server ask for one, of a workspace however it stands. */
const ask = (slug: string, over: Partial<RemovalOptions> = {}) =>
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

const DAY = 86_400_000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY);

/** A deletion of one that has been closed for long enough, where it is served. */
const remove = async (slug: string, over: Partial<RemovalOptions> = {}) => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row?.state === "active") {
    await setWorkspaceState(
      deployment.control,
      row.id,
      "closed",
      daysAgo(WORKSPACE_CLOSED_DAYS + 1),
    );
  }
  return ask(slug, over);
};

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
    await control.query(`create role ${part} with nologin noinherit connection limit 4`);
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

/** A session of whoever got a workspace's password, in no database of its. */
async function signedInAs(row: WorkspaceRow): Promise<Client> {
  const address = new URL(workspaceConfigOf(deployment.config, row)?.database.url ?? "");
  address.pathname = "/postgres";
  const session = new Client({ connectionString: address.href });
  session.on("error", () => {});
  await session.connect();
  return session;
}

/** The lines of the operator's record are the one thing that names a workspace once it is gone. */
const beyondTheRecord = (places: readonly string[]): string[] =>
  places.filter((place) => !place.startsWith("public.operator_audit: "));

describe("keeping a workspace unchanged", () => {
  it("suspends one and serves it again, says one that stands so already, and refuses one half made or going", async () => {
    await deployment.make("paused");
    expect(await say("suspend", "paused")).toEqual({
      said: "paused is suspended: whoever is in it reads it, nothing in it is changed, no agent is woken and no job runs but the erasure of a member that was begun, once every process has read the registry again, within a minute. admin workspace resume paused serves it again",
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
      said: "paused is served again, once every process has read the registry again, within a minute: its sign-ins, its open runs and whoever waits to be erased have the time they had left",
      refused: false,
    });
    expect((await rowOf("paused")).state).toBe("active");
    expect(await say("resume", "paused")).toEqual({
      said: "paused is served already",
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
        for (const word of ["suspend", "close", "resume"]) {
          expect(await say(word, "paused"), word).toEqual({ said: words, refused: true });
        }
        expect((await rowOf("paused")).state).toBe(state);
      }
    } finally {
      await session.end();
    }
  }, 90_000);
});

describe("closing a workspace", () => {
  it("keeps it whole and says since when, and has it opened again from there", async () => {
    const row = await deployment.make("shut");
    await furnish(row);
    const before = beyondTheRecord(await found(row));
    const said = await say("close", "shut");
    expect(said).toEqual({
      said: expect.stringMatching(
        /^shut is closed: it is opened by nobody, no agent is woken and no job runs but the erasure of a member that was begun, .*\. Everything in it is kept, and its short name and its host stay its own\. admin workspace resume shut serves it again as it was; admin workspace delete takes it away for good, from \S+ on, and nothing does by itself$/,
      ),
      refused: false,
    });
    const closed = await rowOf("shut");
    expect(closed.state).toBe("closed");
    const since = closed.closedAt ?? new Date(0);
    expect(Math.abs(Date.now() - since.getTime())).toBeLessThan(60_000);
    const from = new Date(since.getTime() + WORKSPACE_CLOSED_DAYS * DAY).toISOString();
    expect("said" in said && said.said).toContain(`from ${from} on`);
    // Said again, it is closed since then and no later.
    expect(await say("close", "shut")).toEqual({ said: "shut is closed already", refused: false });
    expect((await rowOf("shut")).closedAt).toEqual(since);
    // How long, and what may be done with it, wherever the workspaces are looked at.
    const noted = `: closed since ${since.toISOString()}, and admin workspace delete shut --confirm shut deletes it for good from ${from} on`;
    expect(await say("list")).toMatchObject({ said: expect.stringContaining(noted) });
    expect(await say("check")).toMatchObject({
      said: expect.stringContaining(`shut${noted}`),
      refused: false,
    });
    await setWorkspaceState(
      deployment.control,
      row.id,
      "closed",
      daysAgo(WORKSPACE_CLOSED_DAYS + 1),
    );
    expect(await say("list")).toMatchObject({
      said: expect.stringContaining(
        "admin workspace delete shut --confirm shut deletes it for good now",
      ),
    });
    // Neither its short name nor its host is anybody else's meanwhile.
    expect(await say("new", "shut", "alice", "--host", "elsewhere.example.org")).toEqual({
      said: "a workspace is called shut already, and it is closed",
      refused: true,
    });
    expect(await say("new", "other", "alice", "--host", row.host)).toMatchObject({ refused: true });
    // Its people may be let read it again, and it is served again, from either.
    expect(await say("suspend", "shut")).toMatchObject({ refused: false });
    expect(await rowOf("shut")).toMatchObject({ state: "suspended", closedAt: null });
    expect(await say("close", "shut")).toMatchObject({ refused: false });
    expect(await say("resume", "shut")).toMatchObject({ refused: false });
    const again = await rowOf("shut");
    expect(again).toEqual({ ...row, state: "active", closedAt: null });
    expect(beyondTheRecord(await found(again))).toEqual(before);
  }, 90_000);

  it("is what comes before a deletion, thirty days before, unless the words say at once", async () => {
    const row = await deployment.make("early");
    const { control } = deployment;
    const first = (state: string) => ({
      said: `early is ${state}, and only a closed workspace is deleted: close it with admin workspace close early, which keeps everything in it, and delete it once nobody misses it`,
      refused: true,
    });
    // However it is said: a workspace people are in is deleted by no one word.
    for (const atOnce of [false, true]) {
      expect(await ask("early", { atOnce })).toEqual(first("served"));
      await setWorkspaceState(control, row.id, "suspended");
      expect(await ask("early", { atOnce })).toEqual(first("suspended"));
      await setWorkspaceState(control, row.id, "active");
    }
    const since = daysAgo(WORKSPACE_CLOSED_DAYS - 1);
    await setWorkspaceState(control, row.id, "closed", since);
    expect(await ask("early")).toEqual({
      said: `early is closed since ${since.toISOString()}, and may be deleted from ${new Date(since.getTime() + WORKSPACE_CLOSED_DAYS * DAY).toISOString()} on, ${WORKSPACE_CLOSED_DAYS} days after: run the same words again then, or with --now to delete it at once`,
      refused: true,
    });
    expect(await rowOf("early")).toMatchObject({ state: "closed", closedAt: since });
    expect((await listOperatorActs(control, 1))[0]).toMatchObject({
      act: "workspace delete",
      outcome: "refused",
      detail: { slug: "early" },
    });
    // The moment it has been closed for as long, and not before.
    const now = new Date();
    const due = new Date(now.getTime() - WORKSPACE_CLOSED_DAYS * DAY);
    await setWorkspaceState(control, row.id, "closed", new Date(due.getTime() + 1));
    expect(await ask("early", { now })).toMatchObject({ refused: true });
    await setWorkspaceState(control, row.id, "closed", due);
    expect(await ask("early", { now })).toMatchObject({ refused: false });
    expect(beyondTheRecord(await found(row))).toEqual([]);

    const soon = await deployment.make("soon");
    await say("close", "soon");
    expect(await say("delete", "soon", "--confirm", "soon")).toMatchObject({ refused: true });
    expect(await ask("soon", { atOnce: true })).toMatchObject({ refused: false });
    expect(beyondTheRecord(await found(soon))).toEqual([]);
  }, 180_000);
});

describe("taking a workspace away", () => {
  // Made first and asked about last: the server's own worker comes to it once in a minute or
  // later, and is at work in it from then on, as slowly as a table may have it.
  beforeAll(async () => {
    const { databaseName } = await deployment.make("cleaned");
    const session = new Client({ connectionString: deployment.adminUrlOf(databaseName) });
    await session.connect();
    await session.query(
      "create table slow (id int, words text) with (autovacuum_vacuum_threshold = 1, autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_cost_delay = 100, autovacuum_vacuum_cost_limit = 1)",
    );
    await session.query(
      "insert into slow select n, repeat('x', 500) from generate_series(1, 30000) n",
    );
    await session.query("delete from slow where id % 2 = 0");
    await session.end();
  });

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

  it("ends its roles' sessions wherever they stand, and what they held of another's goes with them", async () => {
    const leaves = await deployment.make("leaves");
    const beside = await deployment.make("beside");
    const address = new URL(workspaceConfigOf(deployment.config, leaves)?.database.url ?? "");
    address.pathname = "/postgres";
    // Whoever got its password: in no database of its, at its own door and at another's.
    const [holds, waits] = [address.href, address.href].map(
      (connectionString) => new Client({ connectionString }),
    ) as [Client, Client];
    for (const session of [holds, waits]) {
      session.on("error", () => {});
      await session.connect();
    }
    try {
      await holds.query("begin");
      for (const { databaseName } of [leaves, beside]) {
        await holds.query(
          `alter role current_user in database ${databaseName} set work_mem = '4MB'`,
        );
      }
      const dropping = waits
        .query(`drop database ${beside.databaseName}`)
        .catch((error: { code?: string }) => error.code);
      expect(await remove("leaves")).toEqual({
        said: "leaves is deleted: its database, its role, 0 files in the bucket and its row are gone. What is left is the operator's record, whose earlier lines say its short name and its host, and whatever backups of the server and of the bucket you keep",
        refused: false,
      });
      // One waits no longer than the other's end, and is then refused what is not its role's to do.
      expect(["57P01", "42501"]).toContain(await dropping);
      const { rows } = await deployment.admin.query(
        "select 1 from pg_locks l join pg_database d on d.oid = l.objid where l.classid = 'pg_database'::regclass and d.datname = $1",
        [beside.databaseName],
      );
      expect(rows).toEqual([]);
      expect(beyondTheRecord(await found(leaves))).toEqual([]);
      const checked = await say("check");
      expect(checked).toMatchObject({ refused: false });
      expect("said" in checked && checked.said).not.toContain(leaves.databaseName);
    } finally {
      await holds.end().catch(() => {});
      await waits.end().catch(() => {});
    }
  }, 180_000);

  it("waits a while for a session in a database that it may not end, and says what ends it", async () => {
    const { databaseName } = await deployment.make("visited");
    const connectionString = deployment.adminUrlOf(databaseName);
    const [stays, leaves] = [new Client({ connectionString }), new Client({ connectionString })];
    for (const superusers of [stays, leaves]) {
      superusers.on("error", () => {});
      await superusers.connect();
    }
    try {
      expect(await remove("visited")).toEqual({
        said: `visited is being deleted, and served to nobody: it stopped at its database: the workspace's database could not be dropped: the database answered 42501, permission denied to terminate process: a session in it is not the control database's role's to end; mend it, as a superuser, with: select pg_terminate_backend(pid) from pg_stat_activity where datname = '${databaseName}'. Still to go: its database, 1 role, its files and its row. Run the same words again once that is mended`,
        refused: true,
      });
      await stays.end();
      // Asked again before the last of them has left.
      const leaving = sleep(1_000).then(() => leaves.end());
      const { said, refused } = await remove("visited");
      expect(refused, said).toBe(false);
      await leaving;
    } finally {
      await stays.end().catch(() => {});
      await leaves.end().catch(() => {});
    }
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

  it("is not done where its database or its role came back while its files were taken away", async () => {
    const { databaseName } = await deployment.make("returns");
    const { admin, controlRole } = deployment;
    const again = await remove("returns", {
      afterStep: async (step) => {
        if (step === "files") {
          await admin.query(`set role ${controlRole}`);
          await admin.query(`create role ${databaseName}`);
          await admin.query(`create database ${databaseName}`);
          await admin.query("reset role");
        }
      },
    });
    expect(again).toEqual({
      refused: true,
      said: "returns is being deleted, and served to nobody: it stopped at its row: its database and 1 role came back meanwhile. Still to go: its database, 1 role, its files and its row. Run the same words again once that is mended",
    });
    expect((await rowOf("returns")).state).toBe("deleting");
    expect(await remove("returns")).toMatchObject({ refused: false });
    expect((await readRoles(deployment.control, [databaseName])).size).toBe(0);
  }, 120_000);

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

  it("says what it could not take away and goes on by the same words, is done though another workspace names its role, which is shut for good, and drops that once nothing does", async () => {
    const acme = await deployment.make("naming");
    const globex = await deployment.make("named");
    await furnish(globex);
    const { admin, control } = deployment;
    const own = globex.databaseName;
    const part = `${own}_p_notes`;
    // A right somebody gave it at another database, and somebody it was lent to.
    const lent = `console_test_${deployment.run}_lent`;
    await admin.query(`create role ${lent} with login password 'fixture'`);
    deployment.dropLater("role", lent);
    const asControl = new Client({ connectionString: deployment.config.control.url });
    await asControl.connect();
    await asControl.query(`grant ${own} to ${lent} with inherit true, set true`);
    await asControl.query(`grant connect on database ${acme.databaseName} to ${own}`);
    await asControl.end();
    // What any role of the server may do in a database of its own, as acme's does here.
    const inAcme = new Client({
      connectionString: workspaceConfigOf(deployment.config, acme)?.database.url,
    });
    await inAcme.connect();
    try {
      await inAcme.query("create table mine as select 7 as id");
      await inAcme.query(`grant select on mine to ${own}`);
      await inAcme.query(`create policy theirs on mine to ${own}`);
      await inAcme.query(`alter default privileges grant select on tables to ${own}`);
      await inAcme.query("begin");
      await inAcme.query(`grant select on mine to ${part}`);

      const stays = [
        `the role "${own}" stays at the server, shut for good, for as long as it is named by 3 things in the database "${acme.databaseName}" (naming): drop owned by "${own}" ends that, run in that database by a superuser, or by a role that inherits both it and the role whose things they are`,
        `the role "${part}" stays at the server, shut for good: what named it is gone, or is a transaction that has not ended`,
      ];
      const then =
        "each admin workspace delete tries such a role again, whichever workspace it names, one that is gone already among them";
      // A bucket that is not there is no reason to say the files gone.
      const lost = await remove("named", {
        config: deployment.configWith({ S3_BUCKET: `${at.bucket}-nowhere` }),
      });
      expect(lost.said).toMatch(
        /^named is being deleted, and served to nobody: it stopped at its files: blob_store\.bucket_not_found, there is no such bucket at the endpoint\. Still to go: 2 roles, its files and its row\. Run the same words again once that is mended$/,
      );
      expect(lost.refused).toBe(true);
      expect((await listOperatorActs(control, 1))[0]).toMatchObject({
        act: "workspace delete",
        outcome: "failed",
        detail: { slug: "named", step: "files" },
      });
      expect(await remove("named")).toEqual({
        said: [
          "named is deleted: its database, 4 files in the bucket and its row are gone. What is left is the operator's record, whose earlier lines say its short name and its host, and whatever backups of the server and of the bucket you keep",
          ...stays,
          then,
        ].join("; "),
        refused: false,
      });
      expect(beyondTheRecord(await found(globex)).sort()).toEqual([`role ${own}`, `role ${part}`]);
      const { rows: standing } = await admin.query(
        "select r.rolname::text as name, r.rolcanlogin as signs_in, r.rolconnlimit as sessions, r.rolpassword is null as no_password, array(select m.member::regrole::text from pg_auth_members m where m.roleid = r.oid and (m.inherit_option or m.set_option)) as acting, array(select d.datname::text from pg_database d cross join lateral aclexplode(d.datacl) a where a.grantee = r.oid) as databases from pg_authid r where r.rolname = any($1) order by 1",
        [[own, part]],
      );
      expect(standing).toEqual(
        [own, part].map((name) => ({
          name,
          signs_in: false,
          sessions: 0,
          no_password: true,
          acting: [],
          databases: [],
        })),
      );
      const checked = await say("check");
      expect(checked).toMatchObject({ refused: false });
      for (const line of [...stays, then]) {
        expect("said" in checked && checked.said).toContain(line);
      }
      expect(await say("delete", "named", "--confirm", "named")).toEqual({
        said: [
          "no workspace is called named: admin workspace list says which there are",
          ...stays,
        ].join("; "),
        refused: true,
      });

      // Neither its name nor any other that a role at the server carries is a new one's.
      const fresh = randomBytes(8);
      const drawn = [own, acme.databaseName].map((name) => Buffer.from(name.slice(3), "hex"));
      expect(await drawWorkspaceName(control, () => drawn.shift() ?? fresh)).toBe(
        `cw_${fresh.toString("hex")}`,
      );
      await expect(
        drawWorkspaceName(control, () => Buffer.from(own.slice(3), "hex")),
      ).rejects.toThrow("every name drawn for the workspace is another role's at the server");

      // The statement it says, by each who may run it.
      await inAcme.query("commit");
      const both = `console_test_${deployment.run}_both`;
      await admin.query(`create role ${both} with login password 'fixture'`);
      deployment.dropLater("role", both);
      await admin.query(`grant ${acme.databaseName}, ${part} to ${both} with inherit true`);
      await admin.query(`grant connect on database ${acme.databaseName} to ${both}`);
      for (const [address, role] of [
        [deployment.adminUrlOf(acme.databaseName), own],
        [deployment.urlOf(acme.databaseName, both, "fixture"), part],
      ] as const) {
        const session = new Client({ connectionString: address });
        await session.connect();
        await session.query(`drop owned by "${role}"`);
        await session.end();
      }
      await admin.query(`revoke connect on database ${acme.databaseName} from ${both}`);
      await admin.query(`revoke ${acme.databaseName} from ${both}`);
      expect(await remove("named")).toEqual({
        said: "no workspace is called named: admin workspace list says which there are; of workspaces deleted before, 2 roles that stayed are gone now",
        refused: true,
      });
      expect(beyondTheRecord(await found(globex))).toEqual([]);
      const { rows } = await inAcme.query("select id from mine");
      expect(rows).toEqual([{ id: 7 }]);
      const last = await say("check");
      expect(last).toMatchObject({ refused: false });
      expect("said" in last && last.said).not.toContain("stays at the server");
    } finally {
      await inAcme.end();
    }
  }, 180_000);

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
      expect((await rowOf("away")).state).toBe("closed");
    } finally {
      await session.end();
    }
  }, 180_000);

  it("waits for a making that is under way, and says so where it does not end", async () => {
    const holder = new Client({ connectionString: deployment.config.control.url });
    await holder.connect();
    const lastLine = async () => (await listOperatorActs(deployment.control, 1))[0]?.id;
    const written = await lastLine();
    try {
      await holder.query("select pg_advisory_lock(5434004)");
      expect(await remove("nobody", { lockWaitMs: 300 })).toEqual({
        said: expect.stringMatching(
          /^another workspace is being made or taken away at this deployment, and was for longer than 0\.3 s: .*process \d+ at the database.*; run the same words again once it has ended$/,
        ),
        refused: true,
      });
      expect(await lastLine()).toBe(written);
    } finally {
      await holder.end();
    }
  });

  it("ends its role's sessions before it shuts the role, which one of them may hold", async () => {
    const holds = await deployment.make("holds");
    const session = await signedInAs(holds);
    try {
      await session.query("begin");
      await session.query(`alter role current_user password '${randomBytes(16).toString("hex")}'`);
      const { said, refused } = await remove("holds");
      expect(refused, said).toBe(false);
      expect(beyondTheRecord(await found(holds))).toEqual([]);
    } finally {
      await session.end().catch(() => {});
    }
  }, 180_000);

  it("ends a session that came in after the last look and before its role was shut", async () => {
    const row = await deployment.make("between");
    const query = Client.prototype.query;
    let came: Promise<Client> | undefined;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (
      this: Client,
      ...asked: unknown[]
    ) {
      const [first] = asked;
      const text = String(
        typeof first === "object" && first !== null && "text" in first ? first.text : first,
      );
      const ask = (): unknown => Reflect.apply(query, this, asked);
      if (came !== undefined || !text.startsWith(`alter role "${row.databaseName}" with nologin`)) {
        return ask();
      }
      // It stands at the door of its database, where the drop would wait for it.
      came = signedInAs(row).then(async (session) => {
        await Reflect.apply(query, session, [
          `begin; alter role current_user in database "${row.databaseName}" set work_mem = '4MB'`,
        ]);
        return session;
      });
      return came.then(ask, ask);
    } as typeof query);
    try {
      const { said, refused } = await remove("between");
      expect(refused, said).toBe(false);
      expect(await came).toBeDefined();
      expect(beyondTheRecord(await found(row))).toEqual([]);
    } finally {
      spy.mockRestore();
      await came?.then((session) => session.end()).catch(() => {});
    }
  }, 180_000);

  it("ends them again where one came back while the role was not to be shut yet, and says who holds it where it stays so", async () => {
    const row = await deployment.make("returns");
    const { admin } = deployment;
    const { rows } = await admin.query<{ id: number }>(
      "select oid::int as id from pg_roles where rolname = $1",
      [row.databaseName],
    );
    const sessions = async () =>
      (
        await admin.query<{ pid: number }>(
          "select pid from pg_stat_activity where usesysid = $1 order by 1",
          [rows[0]?.id],
        )
      ).rows.map(({ pid }) => pid);
    // Whoever has its password, and signs in again half a second after each end.
    let open: Client | undefined;
    let over = true;
    const returns = async () => {
      over = false;
      while (!over) {
        open = await signedInAs(row).catch(() => undefined);
        // Ended with the server's word for it, which is an error of the session's.
        await (open === undefined ? undefined : once(open, "end").catch(() => {}));
        await sleep(500);
      }
    };
    let returning: Promise<void> | undefined;
    // Somebody else keeps the role from being changed for a while.
    const other = new Client({ connectionString: deployment.adminUrlOf("postgres") });
    other.on("error", () => {});
    await other.connect();
    const hold = async () => {
      await other.query("begin");
      await other.query(`alter role ${row.databaseName} connection limit 7`);
    };
    try {
      await hold();
      const alone = await remove("returns");
      expect(alone.refused).toBe(true);
      expect(alone.said).toContain(
        "it stopped at its sessions: the workspace's role could not be shut (somebody at the server holds it by a change of it that has not ended): the database answered 55P03, ",
      );
      returning = returns();
      await expect.poll(sessions, { timeout: 20_000 }).toHaveLength(1);
      const kept = await remove("returns");
      expect(kept.refused).toBe(true);
      expect(kept.said).toMatch(
        /^returns is being deleted, and served to nobody: it stopped at its sessions: the workspace's role could not be shut \(its own sessions come back as often as they are ended, by process and database: \d+ in "postgres"\): the database answered 55P03, /,
      );
      // What the control database's role lent itself to end them is given back all the same.
      const { rows: lent } = await admin.query(
        "select 1 from pg_auth_members where roleid = $1 and (inherit_option or set_option)",
        [rows[0]?.id],
      );
      expect(lent).toEqual([]);
      // Let go once the first shutting has waited in vain, and the session is back at the second.
      const waited = new Set<string>();
      const letGo = (async () => {
        await expect
          .poll(
            async () => {
              const { rows } = await admin.query<{ since: string }>(
                "select query_start::text as since from pg_stat_activity where query like $1 and wait_event_type = 'Lock'",
                [`alter role "${row.databaseName}" with nologin%`],
              );
              for (const { since } of rows) {
                waited.add(since);
              }
              return waited.size;
            },
            { timeout: 60_000, interval: 50 },
          )
          .toBe(2);
        await expect.poll(sessions, { timeout: 4_000, interval: 50 }).toHaveLength(1);
        await other.query("rollback");
      })();
      const { said, refused } = await remove("returns");
      expect(refused, said).toBe(false);
      await letGo;
      expect(await sessions()).toEqual([]);
      expect(beyondTheRecord(await found(row))).toEqual([]);
    } finally {
      over = true;
      await open?.end().catch(() => {});
      await other.end().catch(() => {});
      await returning;
    }
  }, 180_000);

  it("takes a database away though a worker of the server's own is in it", async () => {
    const { databaseName } = await rowOf("cleaned");
    await expect
      .poll(
        async () =>
          (
            await deployment.admin.query(
              "select backend_type from pg_stat_activity where datname = $1 and query like '%public.slow%'",
              [databaseName],
            )
          ).rows,
        { timeout: 240_000, interval: 100 },
      )
      .toEqual([{ backend_type: "autovacuum worker" }]);
    const { said, refused } = await remove("cleaned");
    expect(refused, said).toBe(false);
    expect((await readDatabases(deployment.control)).has(databaseName)).toBe(false);
  }, 300_000);

  it("takes away the workspace that was meant, and none that came to its short name while it waited", async () => {
    const plum = await deployment.make("plum");
    // Its row goes at the end, and with it what says that these are to be dropped.
    deployment.dropLater("database", plum.databaseName);
    deployment.dropLater("role", plum.databaseName);
    const registry = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await registry.connect();
    /** What is answered to a deletion asked for now, where `meanwhile` happened as it waited for the lock. */
    const whileItWaits = async (
      asked: () => ReturnType<typeof removeWorkspace>,
      meanwhile: () => Promise<unknown>,
    ) => {
      const holder = new Client({ connectionString: deployment.config.control.url });
      await holder.connect();
      try {
        await holder.query("select pg_advisory_lock(5434004)");
        const removed = asked();
        await vi.waitFor(async () => {
          const { rows } = await registry.query(
            "select from pg_stat_activity where datname = current_database() and application_name = 'console-admin'",
          );
          expect(rows).toHaveLength(1);
        }, 20_000);
        await meanwhile();
        await holder.end();
        return await removed;
      } finally {
        await holder.end().catch(() => {});
      }
    };
    try {
      // Another is made under its short name: every word of the row is that one's but the name.
      const another = await whileItWaits(
        () => remove("plum"),
        () => registry.query("update workspaces set id = uuidv7() where id = $1", [plum.id]),
      );
      expect(another.refused).toBe(true);
      expect(another.said).toMatch(/^plum is another workspace than when this was asked/);
      const { id } = await rowOf("plum");

      // One that is opened again as it waits stays, and so does one opened and closed anew.
      const opened = await whileItWaits(
        () => remove("plum"),
        () => setWorkspaceState(deployment.control, id, "active"),
      );
      expect(opened.refused).toBe(true);
      expect(opened.said).toMatch(/^plum was closed when this was asked and is active now/);
      const anew = await whileItWaits(
        () => remove("plum"),
        () => setWorkspaceState(deployment.control, id, "closed"),
      );
      expect(anew.refused).toBe(true);
      expect(anew.said).toMatch(/^plum is closed since .* and may be deleted from /);

      // One that was half made is finished, and people come into it.
      await setWorkspaceState(deployment.control, id, "making");
      const finished = await whileItWaits(
        () => remove("plum"),
        () => setWorkspaceState(deployment.control, id, "active"),
      );
      expect(finished.refused).toBe(true);
      expect(finished.said).toMatch(/^plum was making when this was asked and is active now/);
      expect((await rowOf("plum")).state).toBe("active");
      expect(await found(plum)).toContain(`database ${plum.databaseName}`);

      // And where another run took it away meanwhile, what was asked for is so.
      expect(
        await whileItWaits(
          () => remove("plum"),
          () => registry.query("delete from workspaces where id = $1", [id]),
        ),
      ).toEqual({ said: "plum is gone already: another run took it away", refused: false });
    } finally {
      await registry.end();
    }
  }, 120_000);
});
