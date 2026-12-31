import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createBucketStore } from "../adapters/bucket.js";
import { type Config, loadConfig } from "../config/config.js";
import { listOperatorActs } from "../db/control/audit.js";
import { findWorkspaceRow, type WorkspaceRow } from "../db/control/workspaces.js";
import { buildApiUnit } from "../roles/api.js";
import { runMigrate } from "../roles/migrate.js";
import { runReseal } from "../roles/reseal.js";
import {
  bucketEnvironment,
  ensureBucket,
  keysUnder,
  sendSigned,
  testBucket,
} from "../testing/bucket.js";
import { allOf, readAtHost, readWork, rowsOf, type Work, workOn } from "../testing/moved.js";
import { erasingIn } from "../testing/workspace-people.js";
import { type Deployment, deploymentOf } from "../testing/workspaces.js";
import { openWorkspaceKeys } from "./keys.js";
import { runWorkspacesRole } from "./roles.js";
import { workspaceConfigOf } from "./unit-config.js";
import { writeOut } from "./written-out.js";

// The files are written as they are, and who is asked to write them says in which order.
vi.mock("./written-out.js", async (original) => {
  const real = await original<typeof import("./written-out.js")>();
  return { ...real, writeOut: vi.fn(real.writeOut) };
});

// A workspace that leaves with everything (ADR-0370): work put in it through the API, copied out
// as `admin workspace export` says, and a single console started on the copy by the steps of
// deploy/moving.md: the rows, the files, whoever was signed in, the tokens and what was sealed.
// The copy of the database is the server's own, handed to another role as a restore with no
// owner makes one, so that the tests need no program beside the server.

const at = testBucket(process.env.TEST_S3_URL);
const run = createHash("sha256").update(randomBytes(8)).digest("hex").slice(0, 8);
const files = `test-${run}/`;
const inBucket = deploymentOf(process.env.TEST_DATABASE_URL, {
  environment: bucketEnvironment(at, files),
});
const inRows = deploymentOf(process.env.TEST_DATABASE_URL);
const logger = pino({ level: "silent" });
let out: string;

beforeAll(async () => {
  await ensureBucket(at);
  out = await mkdtemp(join(tmpdir(), "console-export-"));
});
afterAll(() => rm(out, { recursive: true, force: true }));

const say = (deployment: Deployment, ...words: string[]) =>
  runWorkspacesRole(deployment.config, logger, "admin", ["workspace", ...words]);

const configOf = (deployment: Deployment, row: WorkspaceRow): Config => {
  const config = workspaceConfigOf(deployment.config, row);
  if (config === undefined) {
    throw new Error("the workspace's keys do not open");
  }
  return config;
};

const secretOf = (deployment: Deployment, row: WorkspaceRow): string =>
  openWorkspaceKeys(deployment.config, row)?.secret ?? "";

const work = (deployment: Deployment, row: WorkspaceRow): Promise<Work> => {
  const config = configOf(deployment, row);
  return workOn({
    connectionString: config.database.url,
    secret: secretOf(deployment, row),
    blobs:
      config.blobs.bucket === undefined
        ? undefined
        : createBucketStore(config.blobs.bucket, { logger, userAgent: "console-test/0" }),
  });
};

/**
 * The copy a restore with no owner makes: the same rows in another database, everything of it
 * the role's that restored it. Answers its address.
 */
async function restored(deployment: Deployment, row: WorkspaceRow): Promise<string> {
  const name = `console_test_${deployment.run}_left_${row.slug}`;
  const password = randomBytes(12).toString("base64url");
  const { admin } = deployment;
  const id = (identifier: string) => admin.escapeIdentifier(identifier);
  await admin.query(`create role ${id(name)} with login password ${admin.escapeLiteral(password)}`);
  deployment.dropLater("role", name);
  await admin.query(
    `create database ${id(name)} owner ${id(name)} template ${id(row.databaseName)}`,
  );
  deployment.dropLater("database", name);
  const session = new Client({ connectionString: deployment.adminUrlOf(name) });
  await session.connect();
  try {
    const { rows } = await session.query<{ statement: string }>(
      `select format('alter schema %I owner to %I', nspname, $2::text) as statement
         from pg_namespace n join pg_roles r on r.oid = n.nspowner where r.rolname = $1
       union all
       select format('alter %s %s owner to %I', case c.relkind when 'v' then 'view' when 'S' then 'sequence' else 'table' end, c.oid::regclass, $2::text)
         from pg_class c join pg_roles r on r.oid = c.relowner
        where r.rolname = $1 and c.relkind in ('r', 'p', 'v', 'S')
          and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('a', 'i') and d.refobjsubid > 0)
       union all
       select format('alter routine %s owner to %I', p.oid::regprocedure, $2::text)
         from pg_proc p join pg_roles r on r.oid = p.proowner where r.rolname = $1
       union all
       select format('alter type %s owner to %I', t.oid::regtype, $2::text)
         from pg_type t join pg_roles r on r.oid = t.typowner where r.rolname = $1 and t.typtype in ('e', 'd')`,
      [row.databaseName, name],
    );
    for (const { statement } of rows) {
      await session.query(statement);
    }
  } finally {
    await session.end();
  }
  return deployment.urlOf(name, name, password);
}

/** A console of its own on the copy, by the page's steps, answering at the host it had. */
async function onTheCopy(
  row: WorkspaceRow,
  databaseUrl: string,
  settings: Readonly<Record<string, string>>,
  previous: string | undefined,
): Promise<Config> {
  return loadConfig({
    DATABASE_URL: databaseUrl,
    PUBLIC_URL: `https://${row.host}`,
    WORKSPACE_NAME: row.name,
    GITHUB_CLIENT_ID: "another-app",
    GITHUB_CLIENT_SECRET: "another-secret",
    ...settings,
    ...(previous === undefined ? {} : { AUTH_SECRET_PREVIOUS: previous }),
  });
}

async function readOn(config: Config, row: WorkspaceRow, of: Work): Promise<unknown> {
  const unit = await buildApiUnit(config, logger);
  try {
    return await readWork(
      async (path, headers) =>
        unit.fetch(new Request(`https://${row.host}${path}`, { headers: { ...headers } })),
      of,
    );
  } finally {
    unit.drain();
    await unit.close();
  }
}

describe("a workspace that leaves with everything", () => {
  it("runs as a console of its own on the copy: the rows, the files of the bucket, whoever was signed in, the tokens and what was sealed", async () => {
    const row = await inBucket.make("leaves");
    const of = await work(inBucket, row);
    expect(await say(inBucket, "suspend", "leaves")).toMatchObject({ refused: false });
    const file = join(out, "leaves.env");
    const said = await say(inBucket, "export", "leaves", "--to", file);
    expect(said).toEqual({
      refused: false,
      said: [
        "leaves is suspended: once that is two minutes old, nothing in it is changed after its copy but by the erasure of a member that was begun, which goes on in the copy too. To copy it:",
        `  its rows: the database ${row.databaseName}: pg_dump --format=custom --no-owner --no-privileges --username=leaves_copy --dbname=${row.databaseName} > console-backup-leaves.dump, by a role that is made for it, holds what the workspace's own holds and nothing beside, and is dropped after it`,
        `  its files: 1 object of the bucket ${at.bucket}, whose keys are written to ${file}.keys, one to a line: those and no other, since what lies beside them may be another workspace's; by the store's own means, each under the rest of its key after ${files}${row.blobPrefix}`,
        `  its secret: written to ${file}, which its owner alone reads: one line, for the settings of the console on the copy until migrate reseal has run there`,
        'deploy/moving.md, "A workspace becomes a console of its own", says the steps in order, and what a copy does not hold',
      ].join("\n"),
    });
    const secret = secretOf(inBucket, row);
    expect(await readFile(file, "utf8")).toBe(`AUTH_SECRET_PREVIOUS=${secret}\n`);
    // Put there in this order, so that a run that was killed leaves no secret without its list.
    expect(vi.mocked(writeOut).mock.lastCall?.[0].map((one) => one.file)).toEqual([
      `${file}.keys`,
      file,
    ]);
    if (process.platform !== "win32") {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }
    const from = `${files}${row.blobPrefix}`;
    const listed = await readFile(`${file}.keys`, "utf8");
    expect(listed).toBe((await keysUnder(at, from)).map((key) => `${key}\n`).join(""));
    // In the file and nowhere else: not in the words, nor in the operator's record.
    const [act] = await listOperatorActs(inBucket.control, 1);
    expect(act).toMatchObject({
      act: "workspace export",
      outcome: "done",
      workspaceId: row.id,
      detail: { slug: "leaves" },
    });
    expect(JSON.stringify([said, await listOperatorActs(inBucket.control)])).not.toContain(secret);

    // The copy: the rows as they are, and the objects the list names under a prefix of the new
    // console's own.
    const databaseUrl = await restored(inBucket, row);
    const copied = `test-${run}-copy/`;
    const keys = listed.split("\n").filter((key) => key !== "");
    expect(keys).toHaveLength(1);
    for (const key of keys) {
      const object = await sendSigned(at, "GET", key);
      const bytes = new Uint8Array(await object.arrayBuffer());
      expect(
        (await sendSigned(at, "PUT", `${copied}${key.slice(from.length)}`, bytes)).status,
      ).toBe(200);
    }
    const own = configOf(inBucket, row).database.url;
    expect(await rowsOf(databaseUrl)).toEqual(await rowsOf(own));

    // The steps of the page: its own secret beside the one from the file, the schema, the values
    // sealed again, and then its own secret alone.
    const settings = {
      ...bucketEnvironment(at, copied),
      AUTH_SECRET: randomBytes(36).toString("base64url"),
    };
    const between = await onTheCopy(row, databaseUrl, settings, secret);
    await runMigrate(between, logger);
    expect(await runReseal(between, logger)).toMatchObject({ left: 0 });
    const after = await onTheCopy(row, databaseUrl, settings, undefined);
    expect(await readOn(after, row, of)).toEqual(allOf(of));
    // The workspace it was copied from is read as before, suspended as it is, and hands out no
    // secret: the agent works with it on the copy now.
    expect(await readAtHost(inBucket.config, row.host, of)).toEqual({
      ...allOf(of),
      secret: expect.stringContaining("workspace.suspended"),
    });
  }, 180_000);

  it("takes its files along as rows where the deployment keeps no bucket, and what a console without the secret loses is what was sealed", async () => {
    const row = await inRows.make("rows");
    const of = await work(inRows, row);
    const file = join(out, "rows.env");
    const said = await say(inRows, "export", "rows", "--to", file);
    expect("said" in said && said.said).toMatch(
      /^rows is served, and what is written after its copy is not in it: admin workspace suspend rows first, where it is to leave\. To copy it:\n/,
    );
    expect("said" in said && said.said).toContain(
      "its files: rows of that database, copied with it",
    );
    const databaseUrl = await restored(inRows, row);
    const settings = { AUTH_SECRET: randomBytes(36).toString("base64url") };
    // Started without the line of the file: nobody is signed out, and what was sealed is shut.
    const without = await onTheCopy(row, databaseUrl, settings, undefined);
    expect(await readOn(without, row, of)).toEqual({
      ...allOf(of),
      secret: expect.stringContaining("secret.unreadable"),
    });
    const line = (await readFile(file, "utf8")).trim().split("=").slice(1).join("=");
    const between = await onTheCopy(row, databaseUrl, settings, line);
    expect(await runReseal(between, logger)).toMatchObject({ left: 0 });
    expect(await readOn(without, row, of)).toEqual(allOf(of));
    // The workspace itself is what it was: an export takes nothing from it.
    expect(await findWorkspaceRow(inRows.control, { slug: "rows" })).toEqual(row);
  }, 180_000);

  it("is copied by a role made for that alone, by the page's own statements, whoever the server's first user is", async () => {
    const { databaseName } = await inRows.make("lent");
    const { admin } = inRows;
    const page = await readFile(new URL("../../../../deploy/moving.md", import.meta.url), "utf8");
    const block = /```sql\n(\s*CREATE ROLE acme_copy[^`]*)```/.exec(page)?.[1];
    const dropping = /`(DROP ROLE acme_copy;)`/.exec(page)?.[1];
    if (block === undefined || dropping === undefined) {
      throw new Error("deploy/moving.md says no longer how the copy's role is made and dropped");
    }
    // Who made the control database's role administers it, as at a managed server, and is no superuser.
    const managed = `console_test_${inRows.run}_first`;
    await admin.query(`create role ${managed} with login createdb createrole password 'fixture'`);
    inRows.dropLater("role", managed);
    await admin.query(
      `grant ${inRows.controlRole} to ${managed} with admin true, inherit false, set false`,
    );
    for (const [called, url] of [
      ["managed", inRows.urlOf("postgres", managed, "fixture")],
      ["own", inRows.adminUrlOf("postgres")],
    ] as const) {
      const copier = `console_test_${inRows.run}_${called}_copy`;
      const said = (statements: string) =>
        statements
          .replaceAll("console_control", inRows.controlRole)
          .replaceAll("cw_0123456789abcdef", databaseName)
          .replaceAll("acme_copy", copier)
          .replaceAll("<password>", "fixture");
      const session = new Client({ connectionString: url });
      await session.connect();
      try {
        await session.query(said(block));
        const copying = new Client({
          connectionString: inRows.urlOf(databaseName, copier, "fixture"),
        });
        await copying.connect();
        const { rows } = await copying.query(
          "select (select count(*)::int from workspaces) as boards, r.rolsuper or r.rolcreaterole or r.rolcreatedb as powers from pg_roles r where r.rolname = session_user",
        );
        await copying.end();
        expect(rows, called).toEqual([{ boards: 1, powers: false }]);
        expect(await say(inRows, "check"), called).toMatchObject({
          refused: true,
          said: expect.stringContaining(copier),
        });
        await session.query(said(dropping));
        expect(await say(inRows, "check"), called).toMatchObject({ refused: false });
      } finally {
        await session.end();
      }
    }
  }, 120_000);
});

describe("a workspace whose plugin keeps rows under row security", () => {
  it("is copied and restored once the statements the words say were run, and is as it was after the last of them", async () => {
    const row = await inRows.make("shielded");
    const { databaseName: name } = row;
    const { admin, controlRole } = inRows;
    const [plugin, reader, copier] = [
      `${name}_p_notes`,
      `console_test_${inRows.run}_reads`,
      `console_test_${inRows.run}_shielded_copy`,
    ];
    await admin.query(`set role ${controlRole}`);
    await admin.query(`create role ${plugin} nologin noinherit`);
    await admin.query(`grant ${plugin} to ${name} with inherit true, set false`);
    await admin.query("reset role");
    await admin.query(`create role ${reader}`);
    inRows.dropLater("role", reader);
    await admin.query(`create role ${copier} login password 'fixture'`);
    inRows.dropLater("role", copier);
    await admin.query(`grant ${name} to ${copier} with inherit true, set false`);
    const within = async (url: string, ...statements: string[]) => {
      const session = new Client({ connectionString: url });
      await session.connect();
      try {
        let rows: unknown[] = [];
        for (const statement of statements) {
          ({ rows } = await session.query(statement));
        }
        return rows;
      } finally {
        await session.end();
      }
    };
    const asAdmin = (...statements: string[]) => within(inRows.adminUrlOf(name), ...statements);
    const asCopier = (...statements: string[]) =>
      within(inRows.urlOf(name, copier, "fixture"), ...statements);
    await asAdmin(
      `create schema plugin_notes authorization ${plugin}`,
      `set role ${plugin}`,
      "create table plugin_notes.pages (id int)",
      "insert into plugin_notes.pages values (1)",
      'create table plugin_notes."Its own" (id int)',
      `create policy own on plugin_notes.pages to ${plugin} using (true)`,
      `create policy "Of both" on plugin_notes.pages for select to ${plugin}, ${reader} using (true)`,
      `create policy ours on plugin_notes.pages for select to ${name} using (true)`,
      `create policy theirs on plugin_notes.pages for select to ${reader} using (true)`,
      "create policy everyones on plugin_notes.pages for select using (true)",
      "alter table plugin_notes.pages enable row level security",
      "alter table plugin_notes.pages force row level security",
      // Not held to it, or not to be asked: neither is in the way.
      'alter table plugin_notes."Its own" enable row level security',
      "create table plugin_notes.quiet (id int)",
      "alter table plugin_notes.quiet force row level security",
    );
    const state = async () => ({
      policies: await asAdmin(
        "select p.polname::text as policy, array(select r.rolname::text from pg_roles r where r.oid = any(p.polroles)) as roles from pg_policy p order by 1",
      ),
      forced: await asAdmin(
        "select relname::text as table from pg_class where relforcerowsecurity order by 1",
      ),
    });
    // What the copy asks of each table, and is refused.
    const copying = ["set row_security = off", "select id from plugin_notes.pages"];
    await expect(asCopier(...copying)).rejects.toThrow(/would be affected by row-level security/);

    const lines = async (file: string): Promise<string[]> => {
      const said = await say(inRows, "export", "shielded", "--to", join(out, file));
      return "said" in said ? said.said.split("\n").slice(2) : [];
    };
    const before = [
      'alter policy "Of both" on plugin_notes.pages to public;',
      "alter policy ours on plugin_notes.pages to public;",
      "alter policy own on plugin_notes.pages to public;",
      "drop policy theirs on plugin_notes.pages;",
      "alter table plugin_notes.pages no force row level security;",
    ];
    const after = "alter table plugin_notes.pages force row level security;";
    const restored =
      "  once it is restored, in the copy, and here too where shielded stays, handed to psql the same way:";
    const files = "  its files: rows of that database, copied with it";
    expect((await lines("shielded.env")).slice(0, 11)).toEqual([
      "  before that, as the same role in the same database, since a plugin keeps rows there under row security, which the copy or its restore would stop at, these lines as they are, so that no name in them is the shell's to read:",
      `psql --set=ON_ERROR_STOP=1 --username=shielded_copy --dbname=${name} <<'END'`,
      ...before,
      "END",
      restored,
      after,
      files,
    ]);
    await asCopier(before.join(" "));
    expect(await asCopier(...copying)).toEqual([{ id: 1 }]);
    const open = ["Of both", "everyones", "ours", "own"].map((policy) => ({ policy, roles: [] }));
    expect(await state()).toEqual({ policies: open, forced: [{ table: "quiet" }] });
    // Asked again, it says what has to be put back still, however often, and nothing else: a table
    // that was never held to it for its owner is none of that.
    for (const file of ["shielded-2.env", "shielded-3.env"]) {
      expect((await lines(file)).slice(0, 3), file).toEqual([restored, after, files]);
    }
    await asCopier(after);
    expect(await state()).toEqual({
      policies: open,
      forced: [{ table: "pages" }, { table: "quiet" }],
    });
    // It is as it was, and is taken out for the next copy alone.
    expect((await lines("shielded-4.env")).slice(1, 7)).toEqual([
      `psql --set=ON_ERROR_STOP=1 --username=shielded_copy --dbname=${name} <<'END'`,
      "alter table plugin_notes.pages no force row level security;",
      "END",
      restored,
      after,
      files,
    ]);

    // Whatever a plugin calls a thing is a line of what psql reads, and neither ends that nor is
    // the shell's; and more tables than the record has room for are said again all the same.
    const many = Array.from({ length: 90 }, (_, at) => `"${"a table of many ".repeat(3)}${at}"`);
    const [ends, breaks] = ["';touch taken;:'", "own\nEND\ntouch taken"];
    await asAdmin(
      `set role ${plugin}`,
      `create policy "${ends}" on plugin_notes.pages to ${plugin} using (true)`,
      `create policy "${breaks}" on plugin_notes.pages to ${plugin} using (true)`,
      ...many.flatMap((table) => [
        `create table plugin_notes.${table} (id int)`,
        `alter table plugin_notes.${table} enable row level security, force row level security`,
      ]),
    );
    const told = await lines("shielded-5.env");
    const start = told.findIndex((line) => line.endsWith("<<'END'"));
    const end = told.indexOf("END");
    const handed = told.slice(start + 1, end);
    expect(handed).toHaveLength(2 + 1 + many.length);
    expect(handed).toContain(`alter policy "${ends}" on plugin_notes.pages to public;`);
    expect(handed).toContain('alter policy "own?END?touch taken" on plugin_notes.pages to public;');
    expect(handed.every((line) => line.startsWith("alter ") && line.endsWith(";"))).toBe(true);
    await asCopier(...handed.filter((line) => !line.includes("own?END")));
    const back = (await lines("shielded-6.env")).filter((line) =>
      /(?<! no) force row level/.test(line),
    );
    expect(back).toEqual(
      // Every table that is under row security at all, where the record names only the first of them.
      expect.arrayContaining([
        after,
        ...many.map((table) => `alter table plugin_notes.${table} force row level security;`),
      ]),
    );
  }, 180_000);

  it("puts back what the record could hold of it, and nothing that was never taken out", async () => {
    const { databaseName } = await inRows.make("shielding");
    const within = async (...statements: string[]) => {
      const session = new Client({ connectionString: inRows.adminUrlOf(databaseName) });
      await session.connect();
      try {
        for (const statement of statements) {
          await session.query(statement);
        }
      } finally {
        await session.end();
      }
    };
    const tables = Array.from({ length: 24 }, (_, at) => `plugin_notes.one_${at}`).sort();
    await within(
      "create schema plugin_notes",
      ...tables.flatMap((table) => [
        `create table ${table} (id int)`,
        `alter table ${table} enable row level security, force row level security`,
      ]),
      "create table plugin_notes.open (id int)",
      "alter table plugin_notes.open enable row level security",
    );
    const back = async (file: string) => {
      const said = await say(inRows, "export", "shielding", "--to", join(out, file));
      return "said" in said
        ? said.said.split("\n").filter((line) => /(?<! no) force row level/.test(line))
        : [];
    };
    const every = tables.map((table) => `alter table ${table} force row level security;`);
    expect(await back("shielding.env")).toEqual(every);
    await within(...tables.map((table) => `alter table ${table} no force row level security`));
    expect(await back("shielding-2.env")).toEqual(every);
    const [act] = await listOperatorActs(inRows.control, 1);
    expect(act?.detail).toEqual({
      slug: "shielding",
      forced: expect.any(Array),
      forced_in_all: tables.length,
    });
  }, 120_000);

  it("is said nothing of, and no secret is handed out, where its database does not answer", async () => {
    const { databaseName } = await inRows.make("silent");
    await inRows.admin.query(`alter role ${databaseName} nologin`);
    const file = join(out, "silent.env");
    expect(await say(inRows, "export", "silent", "--to", file)).toEqual({
      refused: true,
      said: `what a copy of silent's database would stop at was not read, and nothing was written: 28000, role "${databaseName}" is not permitted to log in`,
    });
    expect((await readdir(out)).filter((name) => name.startsWith("silent"))).toEqual([]);
    await inRows.admin.query(`alter role ${databaseName} login`);
  }, 60_000);
});

describe("an export while a member is erased", () => {
  const GOES_ON =
    "  wait first: the erasure of a member goes on in it, and takes objects of theirs away as it goes. Say the same words again, to another file, until they no longer say this, and copy by that list; an object a list names and the store no longer has is one the erasure took";

  /** What the export says, a line each. */
  const told = async (deployment: Deployment, slug: string, file: string) => {
    const answer = await say(deployment, "export", slug, "--to", join(out, file));
    return "said" in answer ? answer.said.split("\n") : [];
  };

  it("says to wait for its end before the list of the objects, and says it no more once it is through", async () => {
    const row = await inBucket.make("erasing");
    const at = async (statement: string) => {
      const session = new Client({ connectionString: inBucket.adminUrlOf(row.databaseName) });
      await session.connect();
      try {
        await session.query(statement);
      } finally {
        await session.end();
      }
    };
    await erasingIn(inBucket, row, "gus", (id) =>
      at(`update people set status = 'deactivated', deactivated_at = now() where id = '${id}'`),
    );
    expect(await say(inBucket, "suspend", "erasing")).toMatchObject({ refused: false });
    const lines = (file: string) => told(inBucket, "erasing", file);
    const going = await lines("erasing-1.env");
    expect(going[2]).toMatch(/^ {2}its files: 0 objects /);
    expect(going[3]).toBe(GOES_ON);
    // Waiting its hour it takes no object away any more, but for a record that is still there.
    await at("update erasures set step = 'settling', login = null, handle = null, called = null");
    expect(await lines("erasing-2.env")).not.toContain(GOES_ON);
    await at(
      `insert into transcript.sessions (id, workspace_id, person_id, month, started_at, product, resumed, machine)
         select gen_random_uuid(), workspace_id, id, '2031-03', now(), '{}', false, '{}' from people where erased_at is not null`,
    );
    expect(await lines("erasing-3.env")).toContain(GOES_ON);
    // A database that does not say it holds up no copy, and what is said is true of that too.
    await at("alter table erasures rename to erasures_away");
    const unread = await lines("erasing-4.env");
    expect(unread[3]).toMatch(/^ {2}whether the erasure of a member goes on in it was not read: /);
    expect(await readFile(join(out, "erasing-4.env.keys"), "utf8")).toBe("");
    await at("alter table erasures_away rename to erasures");
  }, 120_000);

  it("says nothing of it where the files are rows, which a copy of the database holds as they are", async () => {
    const row = await inRows.make("erasing-rows");
    await erasingIn(inRows, row, "gus", async (id) => {
      const session = new Client({ connectionString: inRows.adminUrlOf(row.databaseName) });
      await session.connect();
      await session
        .query("update people set status = 'deactivated', deactivated_at = now() where id = $1", [
          id,
        ])
        .finally(() => session.end());
    });
    const said = await told(inRows, "erasing-rows", "erasing-rows.env");
    expect(said[2]).toBe("  its files: rows of that database, copied with it");
    expect(said.join("\n")).not.toContain("erasure");
  }, 120_000);
});

describe("an export that is refused", () => {
  it("hands out no secret where which files are the workspace's cannot be read, nor writes over a list that is there", async () => {
    await inBucket.make("unread");
    const file = join(out, "unread.env");
    const nowhere = inBucket.configWith({ S3_BUCKET: "no-such-bucket-here" });
    expect(
      await runWorkspacesRole(nowhere, logger, "admin", [
        "workspace",
        "export",
        "unread",
        "--to",
        file,
      ]),
    ).toEqual({
      refused: true,
      said: "which files are unread's was not read, and nothing was written: there is no such bucket at the endpoint",
    });
    await writeFile(`${file}.keys`, "mine\n");
    expect(await say(inBucket, "export", "unread", "--to", file)).toEqual({
      refused: true,
      said: `${file}.keys was not written, and nothing else was: it is there already, and is not written over`,
    });
    expect((await readdir(out)).filter((name) => name.startsWith("unread"))).toEqual([
      "unread.env.keys",
    ]);
  }, 60_000);

  it("writes over no file, writes none where it refuses, and says why", async () => {
    await inRows.make("kept");
    const there = join(out, "there.env");
    await writeFile(there, "mine\n");
    expect(await say(inRows, "export", "kept", "--to", there)).toEqual({
      refused: true,
      said: `${there} was not written, and nothing else was: it is there already, and is not written over`,
    });
    expect(await readFile(there, "utf8")).toBe("mine\n");
    const nowhere = join(out, "nowhere", "kept.env");
    expect(await say(inRows, "export", "kept", "--to", nowhere)).toEqual({
      refused: true,
      said: `${nowhere} was not written, and nothing else was: its directory is not there`,
    });
    expect(await say(inRows, "export", "nobody", "--to", join(out, "nobody.env"))).toEqual({
      refused: true,
      said: "no workspace is called nobody: admin workspace list says which there are",
    });
    // A secret that was written out and that no record tells of is taken back.
    const server = new Client({ connectionString: inRows.adminUrlOf(inRows.controlDatabase) });
    await server.connect();
    try {
      await server.query("alter table operator_audit rename to operator_audit_away");
      await expect(say(inRows, "export", "kept", "--to", join(out, "kept.env"))).rejects.toThrow(
        /operator_audit/,
      );
    } finally {
      await server.query("alter table operator_audit_away rename to operator_audit");
      await server.end();
    }
    // Two secrets open it while a rotation lasts, and one line carries one.
    expect(await say(inRows, "rotate", "kept")).toMatchObject({ refused: false });
    expect(await say(inRows, "export", "kept", "--to", join(out, "kept.env"))).toEqual({
      refused: true,
      said: "kept keeps a secret before its own, and what it sealed opens under two: migrate reseal --workspace kept, then admin workspace rotate kept --forget, end that first",
    });
    expect(await say(inRows, "close", "kept")).toMatchObject({ refused: false });
    expect(await say(inRows, "delete", "kept", "--confirm", "kept", "--now")).toMatchObject({
      refused: false,
    });
    expect((await readdir(out)).filter((name) => /^(kept|nobody)/.test(name))).toEqual([]);
    expect(
      (await listOperatorActs(inRows.control))
        .filter((act) => act.act === "workspace export" && act.outcome === "refused")
        .map((act) => act.detail)
        .filter((detail) => /^(kept|nobody)$/.test(String(detail.slug))),
    ).toEqual([{ slug: "kept" }, { slug: "nobody" }, { slug: "kept" }, { slug: "kept" }]);
  }, 120_000);
});
