import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBucketStore } from "../adapters/bucket.js";
import { createRotation, createSecrets } from "../auth/secrets.js";
import type { WorkspacesConfig } from "../config/config.js";
import { createDatabase } from "../db/client.js";
import { listOperatorActs } from "../db/control/audit.js";
import { readDatabases, readLetIn, readRoles } from "../db/control/cluster.js";
import { atOwnServer, FOREIGN, openFormer } from "../db/control/takeover.js";
import {
  findWorkspaceRow,
  listWorkspaceRows,
  setWorkspaceState,
  type WorkspaceRow,
  workspaceNameOf,
} from "../db/control/workspaces.js";
import { latestMigration, migrateDatabase } from "../db/migrate.js";
import { FILES_NAMED, type FileNamed } from "../db/queries/kept-files.js";
import { resealAll } from "../db/queries/reseal.js";
import { ensureMonths } from "../db/queries/transcript.js";
import { updateWorkspaceSettings } from "../db/queries/workspaces.js";
import {
  bucketEnvironment,
  ensureBucket,
  keysUnder,
  sendSigned,
  testBucket,
} from "../testing/bucket.js";
import { createFixtureOrganization } from "../testing/fixture-organization.js";
import {
  allOf,
  onHarness,
  readAtHost,
  readWork,
  rowsOf,
  type Work,
  type Written,
  workOn,
} from "../testing/moved.js";
import { type Deployment, deploymentOf } from "../testing/workspaces.js";
import { type AdoptedWorkspace, type AdoptionStep, adoptWorkspace } from "./adopt.js";
import { openWorkspaceKeys } from "./keys.js";
import { removeWorkspace } from "./removal.js";
import { runWorkspacesRole } from "./roles.js";

// A single console that becomes a workspace where it is (ADR-0370): work put in it through the
// API, its database taken over by `admin workspace adopt`, and the same work read of the
// workspace by whoever was signed in, by the tokens and out of what was sealed. What was granted
// in it before is granted no more, whichever step a run stopped at is gone on from, and whatever
// can refuse it does so with nothing changed.

const at = testBucket(process.env.TEST_S3_URL);
const run = randomBytes(4).toString("hex");
const files = `test-${run}/`;
const inBucket = deploymentOf(process.env.TEST_DATABASE_URL, {
  environment: bucketEnvironment(at, files),
});
const inRows = deploymentOf(process.env.TEST_DATABASE_URL);
const logger = pino({ level: "silent" });
const secretOf = (): string => randomBytes(36).toString("base64url");

/** A single console's database, and what signs in to it. */
interface Single {
  readonly database: string;
  readonly role: string;
  readonly url: string;
  readonly secret: string;
}

/** A role that owns databases and no more, as a console's of its own signs in with one. */
async function roleOf(
  deployment: Deployment,
  called: string,
): Promise<{ role: string; password: string }> {
  const role = `console_test_${deployment.run}_${called}`;
  const password = randomBytes(12).toString("base64url");
  const { admin } = deployment;
  await admin.query(
    `create role ${admin.escapeIdentifier(role)} with login password ${admin.escapeLiteral(password)}`,
  );
  deployment.dropLater("role", role);
  return { role, password };
}

/** An empty database of the role's, or a copy of another's with everything the role's still. */
async function databaseOf(
  deployment: Deployment,
  called: string,
  owner: { readonly role: string; readonly password: string },
  template?: string,
): Promise<{ database: string; url: string }> {
  const { admin } = deployment;
  const database = `console_test_${deployment.run}_${called}`;
  await admin.query(
    `create database ${admin.escapeIdentifier(database)} owner ${admin.escapeIdentifier(owner.role)}${
      template === undefined ? "" : ` template ${admin.escapeIdentifier(template)}`
    }`,
  );
  deployment.dropLater("database", database);
  return { database, url: deployment.urlOf(database, owner.role, owner.password) };
}

/** Lends the control database's role what the owner holds, as the words that refuse say. */
const lend = (deployment: Deployment, role: string) =>
  deployment.admin.query(
    `grant ${deployment.admin.escapeIdentifier(role)} to ${deployment.admin.escapeIdentifier(deployment.controlRole)} with inherit true, set false`,
  );
const unlend = (deployment: Deployment, role: string) =>
  deployment.admin.query(
    `revoke ${deployment.admin.escapeIdentifier(role)} from ${deployment.admin.escapeIdentifier(deployment.controlRole)}`,
  );

const handed = (
  deployment: Deployment,
  url: string | undefined,
  secret: string | undefined,
): WorkspacesConfig =>
  deployment.configWith({
    ...(url === undefined ? {} : { ADOPT_DATABASE_URL: url }),
    ...(secret === undefined ? {} : { ADOPT_AUTH_SECRET: secret }),
  });

const adopt = (
  deployment: Deployment,
  single: { readonly url?: string | undefined; readonly secret?: string | undefined },
  asked: Partial<AdoptedWorkspace> & { readonly slug: string },
  afterStep?: (step: AdoptionStep) => Promise<void>,
) =>
  adoptWorkspace(
    {
      config: handed(deployment, single.url, single.secret),
      control: deployment.control,
      logger,
      now: new Date(),
      lockWaitMs: 60_000,
      afterStep,
    },
    {
      host: `${asked.slug}.console.example.com`,
      name: undefined,
      files: undefined,
      unopened: undefined,
      missing: undefined,
      ...asked,
    },
  );

/** Taken in, or the words that say why not. */
async function adopted(...asked: Parameters<typeof adopt>): Promise<{ readonly said: string }> {
  const answered = await adopt(...asked);
  expect(answered.refused, answered.said).toBe(false);
  return answered;
}

const say = (deployment: Deployment, ...words: string[]) =>
  runWorkspacesRole(deployment.config, logger, "admin", ["workspace", ...words]);

/** Deleted by its words, closed first where it is served, without the wait for a file somebody may still be writing: nobody is here. */
const takenAway = async ({ config, control }: Deployment, slug: string) => {
  const row = await findWorkspaceRow(control, { slug });
  if (row?.state === "active") {
    await setWorkspaceState(control, row.id, "closed");
  }
  return removeWorkspace(
    { config, control, logger, now: new Date(), settle: () => Promise.resolve(), atOnce: true },
    slug,
  );
};

const rowNamed = async (deployment: Deployment, slug: string): Promise<WorkspaceRow> => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row === undefined) {
    throw new Error(`there is no workspace ${slug}`);
  }
  return row;
};

/** What whoever worked on the console reads of the workspace, asked over a socket at its host. */
async function readOf(deployment: Deployment, slug: string, work: Work): Promise<unknown> {
  const { host } = await rowNamed(deployment, slug);
  return readAtHost(deployment.config, host, work);
}

/** Runs statements in a database as the server's superuser. */
async function inDatabase<T extends Record<string, unknown>>(
  deployment: Deployment,
  database: string,
  ...statements: string[]
): Promise<T[]> {
  const session = new Client({ connectionString: deployment.adminUrlOf(database) });
  await session.connect();
  try {
    let rows: T[] = [];
    for (const statement of statements) {
      rows = (await session.query<T>(statement)).rows;
    }
    return rows;
  } finally {
    await session.end();
  }
}

/** Whoever holds anything in a workspace's database beside its own role, by kind; and whose the rest is. */
const strangersIn = (deployment: Deployment, database: string) =>
  inDatabase<{ what: string }>(
    deployment,
    database,
    `select distinct what from (
       select 'owner of ' || c.relname || ': ' || pg_get_userbyid(c.relowner) as what from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid >= 16384 and n.nspname !~ '^pg_' and pg_get_userbyid(c.relowner) <> current_database()
       union all select 'owner of ' || n.nspname || ': ' || pg_get_userbyid(n.nspowner) from pg_namespace n where (n.oid >= 16384 or n.nspname = 'public') and n.nspname !~ '^pg_' and pg_get_userbyid(n.nspowner) <> current_database()
       union all select 'owner of ' || p.proname || ': ' || pg_get_userbyid(p.proowner) from pg_proc p where p.oid >= 16384 and pg_get_userbyid(p.proowner) <> current_database() and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.refclassid = 'pg_type'::regclass and d.deptype = 'i')
       union all select 'owner of ' || t.typname || ': ' || pg_get_userbyid(t.typowner) from pg_type t join pg_namespace n on n.oid = t.typnamespace where t.oid >= 16384 and n.nspname !~ '^pg_' and pg_get_userbyid(t.typowner) <> current_database()
       union all select 'owner of large object: ' || pg_get_userbyid(l.lomowner) from pg_largeobject_metadata l where pg_get_userbyid(l.lomowner) <> current_database()
       union all select 'granted on ' || c.relname || ': ' || a.grantee::regrole::text from pg_class c, aclexplode(c.relacl) a where c.oid >= 16384 and a.grantee::regrole::text <> current_database()
       union all select 'granted on a column: ' || a.grantee::regrole::text from pg_attribute c, aclexplode(c.attacl) a where c.attrelid >= 16384 and a.grantee::regrole::text <> current_database()
       union all select 'granted on ' || n.nspname || ': ' || a.grantee::regrole::text from pg_namespace n, aclexplode(n.nspacl) a where (n.oid >= 16384 or n.nspname = 'public') and a.grantee::regrole::text <> current_database()
       union all select 'granted on ' || p.proname || ': ' || a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a where p.oid >= 16384 and a.grantee::regrole::text <> current_database()
       union all select 'granted on ' || t.typname || ': ' || a.grantee::regrole::text from pg_type t, aclexplode(t.typacl) a where t.oid >= 16384 and a.grantee::regrole::text <> current_database()
       union all select 'granted beforehand by ' || d.defaclrole::regrole::text || ' to ' || a.grantee::regrole::text from pg_default_acl d, aclexplode(d.defaclacl) a where a.grantee <> d.defaclrole
     ) found order by 1`,
  );

/** What keeps a workspace apart, as the check an operator runs reads it, and as the server has it. */
async function heldApart(deployment: Deployment, slug: string): Promise<void> {
  const row = await rowNamed(deployment, slug);
  expect(row).toMatchObject({ state: "active", secretPreviousSealed: null });
  const { databaseName: name } = row;
  expect((await strangersIn(deployment, name)).map((one) => one.what)).toEqual([]);
  const database = (await readDatabases(deployment.control)).get(name);
  expect(database).toMatchObject({ owner: deployment.controlRole, publicConnects: false });
  expect(await readLetIn(deployment.control, [name])).toMatchObject([
    { roles: [name, deployment.controlRole].sort() },
  ]);
  expect((await readRoles(deployment.control, [name])).get(name)).toMatchObject({
    setBy: [],
    memberOf: [],
  });
  const checked = await say(deployment, "check");
  expect("said" in checked && checked.said).not.toContain(`${slug}:`);
}

const stepsOf: readonly AdoptionStep[] = [
  "row",
  "role",
  "objects",
  "owner",
  "rights",
  "name",
  "schema",
  "people",
  "seal",
  "separation",
];

/** Who a console of its own lets in beside those listed: an organization's members, and a domain's. */
const admission = {
  domains: ["acme.test"],
  organization: createFixtureOrganization({ Alice: "1001", bob: "1002", carol: "1003" }),
};

/** The console the tests copy theirs from: work in it, its files in rows, and everything one role's. */
let owner: { role: string; password: string };
let first: Single;
let work: Work;
/** The same console in the deployment that keeps a bucket, its files under the deployment's own prefix. */
let bucketOwner: { role: string; password: string };
let inFiles: Single;
let filed: Work;

const consoleOn = async (
  deployment: Deployment,
  called: string,
  by: { role: string; password: string },
  written: Pick<Written, "blobs" | "admission">,
): Promise<{ single: Single; work: Work }> => {
  const { database, url } = await databaseOf(deployment, called, by);
  await migrateDatabase(url);
  const secret = secretOf();
  const of = await workOn({ connectionString: url, secret, ...written });
  return { single: { database, role: by.role, url, secret }, work: of };
};

beforeAll(async () => {
  await ensureBucket(at);
  owner = await roleOf(inRows, "single");
  ({ single: first, work } = await consoleOn(inRows, "single", owner, {}));
  await lend(inRows, owner.role);
  bucketOwner = await roleOf(inBucket, "single");
  const { bucket } = inBucket.config.blobs;
  if (bucket === undefined) {
    throw new Error("the deployment keeps no bucket");
  }
  ({ single: inFiles, work: filed } = await consoleOn(inBucket, "single", bucketOwner, {
    blobs: createBucketStore(bucket, { logger, userAgent: "console-test/0" }),
    admission,
  }));
  // Two consoles, each with every migration and work put in it through the API.
}, 360_000);

afterAll(async () => {
  for (const [deployment, role] of [
    [inRows, owner?.role],
    [inBucket, bucketOwner?.role],
  ] as const) {
    if (role !== undefined) {
      await unlend(deployment, role);
    }
  }
});

/** A copy of the console every test may take in: its database the same role's, as the first is. */
async function copyOf(called: string): Promise<Single> {
  const { database, url } = await databaseOf(inRows, called, owner, first.database);
  return { ...first, database, url };
}

/** Refused with the words, with nothing written but the operator's record, and nothing of what signs in said. */
async function refuses(
  deployment: Deployment,
  single: { readonly url?: string | undefined; readonly secret?: string | undefined },
  asked: Partial<AdoptedWorkspace>,
  words: string,
): Promise<void> {
  const rows = await listWorkspaceRows(deployment.control);
  const answered = await adopt(deployment, single, { slug: "refused", ...asked });
  expect(answered.said).toContain(words);
  expect(answered.refused).toBe(true);
  expect(await listWorkspaceRows(deployment.control)).toEqual(rows);
  const [act] = await listOperatorActs(deployment.control, 1);
  expect(act).toMatchObject({ act: "workspace adopt", outcome: "refused" });
  for (const hidden of [single.secret, owner.password, bucketOwner.password]) {
    if (hidden !== undefined && hidden !== "") {
      expect(answered.said).not.toContain(hidden);
    }
  }
}

/** An address whose pooler signs in with other words than it was given: `told` is what it hears, and `says` what the server does. */
async function pooled(url: string, told: string, says: string) {
  const { port, hostname } = new URL(url);
  const pooler = createServer((client) => {
    const server: Socket = connect(Number(port || 5432), hostname);
    client.on("error", () => server.destroy()).on("close", () => server.destroy());
    server.on("error", () => client.destroy()).on("close", () => client.destroy());
    server.pipe(client);
    client.once("data", (packet) => {
      // The first of a session says who signs in and to what, each word ended by a nothing after eight bytes.
      const words = packet.subarray(8).toString("utf8").replace(told, says);
      const head = Buffer.from(packet.subarray(0, 8));
      head.writeInt32BE(8 + Buffer.byteLength(words), 0);
      server.write(Buffer.concat([head, Buffer.from(words)]));
      client.pipe(server);
    });
  });
  await new Promise<void>((resolve) => pooler.listen(0, "127.0.0.1", resolve));
  const through = new URL(url.replace(says, told));
  through.hostname = "127.0.0.1";
  through.port = String((pooler.address() as AddressInfo).port);
  return {
    url: through.href,
    close: () => new Promise((resolve) => pooler.close(resolve)),
  };
}

describe("a single console that is taken in where it is", () => {
  it("is a workspace with everything it held: its rows, its files where they lie, whoever was signed in, the tokens and what was sealed", async () => {
    // Let in by the organization and by a domain, neither of which a workspace reads.
    const written: Written = { connectionString: inFiles.url, secret: inFiles.secret, admission };
    const [bob, dave] = await onHarness(written, async (h) => [
      await h.signIn("bob"),
      await h.signIn("dave"),
    ]);
    await inDatabase(
      inBucket,
      inFiles.database,
      "update people set status = 'deactivated', deactivated_at = now() where login = 'bob'",
    );
    const before = await rowsOf(inFiles.url);
    // Alice and Carol by the organization, each listed besides, Alice by a listing that waits for
    // her login still; Dave by the domain alone.
    const [letIn] = await inDatabase<{ people: number; unlisted: number }>(
      inBucket,
      inFiles.database,
      "select count(*)::int as people, count(*) filter (where not exists (select 1 from listings l where l.person_id = p.id or (l.host = p.host and lower(l.login) = lower(p.login))))::int as unlisted from people p where source <> 'listed' and status = 'active'",
    );
    expect(letIn).toEqual({ people: 3, unlisted: 1 });
    const config = handed(inBucket, inFiles.url, inFiles.secret);
    const words = ["workspace", "adopt", "moves", "--host", "board.example.org"];

    // Nobody here may hand the database over yet: said with the statement, and nothing changed.
    const refused = await runWorkspacesRole(config, logger, "admin", words);
    const lending = `grant "${bucketOwner.role}" to "${inBucket.controlRole}" with inherit true, set false`;
    expect(refused).toEqual({
      refused: true,
      said: `nobody here may make the control database's role the owner of the database "${inFiles.database}": have the server's first user, or whoever made the role "${bucketOwner.role}", run: ${lending}; and take it back once the workspace answers: revoke "${bucketOwner.role}" from "${inBucket.controlRole}"`,
    });
    expect(await findWorkspaceRow(inBucket.control, { slug: "moves" })).toBeUndefined();
    await inBucket.admin.query(lending);

    const taken = await runWorkspacesRole(config, logger, "admin", words);
    const row = await rowNamed(inBucket, "moves");
    expect(taken).toEqual({
      refused: false,
      said: [
        `moves is taken in, and answers at board.example.org: its database "${inFiles.database}" is ${row.databaseName} from now on, its role's and nobody else's; whoever was signed in stays so, and 3 people the organization or a domain had let in are listed; what it keeps sealed opens under a secret of its own, and the one it came with is kept no more`,
        "to know:",
        `  the control database's role still holds what "${bucketOwner.role}" holds: have whoever lent it take it back: revoke "${bucketOwner.role}" from "${inBucket.controlRole}";`,
        `  the role "${bucketOwner.role}" owns nothing in it any longer: drop it where nothing else is its`,
      ].join("\n"),
    });
    expect(row).toMatchObject({
      name: "Acme",
      host: "board.example.org",
      blobPrefix: "",
      adoptedFrom: inFiles.database,
      schemaVersion: latestMigration()?.tag,
    });
    await heldApart(inBucket, "moves");

    // Every row it held, and nothing more but a listing for the one who had none and is active.
    const own = openWorkspaceKeys(inBucket.config, row);
    expect(await rowsOf(own?.databaseUrl ?? "")).toEqual({
      ...before,
      "public.listings": (before["public.listings"] ?? 0) + 1,
    });
    // Each is theirs, and goes with them where an administrator deactivates them.
    expect(
      await inDatabase(
        inBucket,
        row.databaseName,
        "select lower(l.login) as login, p.source, p.status from listings l left join people p on p.id = l.person_id order by 1",
      ),
    ).toEqual(
      ["alice", "carol", "dave@acme.test"].map((login) => ({
        login,
        source: "listed",
        status: "active",
      })),
    );
    // All of it answers at the host it had, with what was handed out before.
    expect(await readOf(inBucket, "moves", filed)).toEqual(allOf(filed));
    expect(await readOf(inBucket, "moves", { ...filed, session: dave ?? "" })).toMatchObject({
      session: ["dave@acme.test", "member"],
    });
    expect(await readOf(inBucket, "moves", { ...filed, session: bob ?? "" })).not.toMatchObject({
      session: ["bob", "member"],
    });

    // Under a secret of its own: neither the console's nor the deployment's opens a value of it.
    const [sealed] = await inDatabase<{ sealed: string }>(
      inBucket,
      row.databaseName,
      "select sealed from agent_secrets",
    );
    const opens = (secret: string) =>
      createSecrets(secret).open("agent-secret", sealed?.sealed ?? "") !== undefined;
    expect(opens(own?.secret ?? "")).toBe(true);
    expect(opens(inFiles.secret)).toBe(false);
    expect(opens(inBucket.config.auth.secret)).toBe(false);

    // Neither the address nor the secret is in what was said or in the operator's record.
    const told = JSON.stringify([refused, taken, await listOperatorActs(inBucket.control)]);
    for (const hidden of [inFiles.secret, bucketOwner.password, own?.secret ?? "?"]) {
      expect(told).not.toContain(hidden);
    }
    expect(await say(inBucket, "list")).toMatchObject({
      said: expect.stringContaining(
        `moves (Acme), board.example.org, active, schema ${latestMigration()?.tag}, database ${row.databaseName}, taken in from a console of its own`,
      ),
    });
    // The console's own address opens nothing any longer, by either name.
    for (const name of [inFiles.database, row.databaseName]) {
      const session = new Client({
        connectionString: inBucket.urlOf(name, bucketOwner.role, bucketOwner.password),
      });
      await expect(session.connect(), name).rejects.toThrow(/does not exist|permission denied/);
    }

    // Its files lie at the deployment's own prefix, and every other workspace's in a folder under
    // it: an export names its own alone, and it is taken away with those and with nothing beside.
    const [its = "", ...none] = await keysUnder(at, files);
    expect(none).toEqual([]);
    const { blobPrefix } = await inBucket.make("beside");
    const theirs = `${files}${blobPrefix}${its.slice(files.length)}`;
    expect((await sendSigned(at, "PUT", theirs, new TextEncoder().encode("theirs"))).status).toBe(
      200,
    );
    const out = await mkdtemp(join(tmpdir(), "console-adopt-"));
    try {
      const file = join(out, "moves.env");
      expect(await say(inBucket, "export", "moves", "--to", file)).toMatchObject({
        refused: false,
        said: expect.stringContaining(`each under the rest of its key after ${files}\n`),
      });
      expect(await readFile(`${file}.keys`, "utf8")).toBe(`${its}\n`);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
    expect(await takenAway(inBucket, "moves")).toMatchObject({ refused: false });
    expect(await keysUnder(at, files)).toEqual([theirs]);
  }, 240_000);
});

/** Ends a run once a step of it is over, as a machine that stops does. */
const stopAt = (stop: AdoptionStep) => async (step: AdoptionStep) => {
  if (step === stop) {
    throw new Error("the process was killed");
  }
};

describe("an adoption that stops at a step", () => {
  it.each(stepsOf.map((step) => [step] as const))(
    "goes on after its %s by the same words, and is served to nobody until it is whole",
    async (stop) => {
      const slug = `after-${stop}`;
      const single = await copyOf(`after_${stop}`);
      const stopped = await adopt(inRows, single, { slug }, async (step) => {
        if (step === stop) {
          throw new Error("the process was killed");
        }
      });
      expect(stopped.refused).toBe(true);
      expect(stopped.said).toMatch(
        new RegExp(
          `^${slug} is half taken in, and served to nobody: it stopped at its ${stop}: the process was killed\\. Run the same words again once that is mended`,
        ),
      );
      const half = await rowNamed(inRows, slug);
      expect(half).toMatchObject({ state: "making", adoptedFrom: single.database });
      const goesOn = `admin workspace adopt ${slug} --host ${slug}.console.example.com`;
      expect(await say(inRows, "list")).toMatchObject({
        said: expect.stringContaining(`: half taken in, and ${goesOn} goes on with it`),
      });
      const checked = await say(inRows, "check");
      expect("said" in checked && checked.said).toContain(
        `${slug} (${half.databaseName}) is half taken in, and served to nobody: finish it with ${goesOn}`,
      );
      // Neither another making nor another word takes it for what it is not.
      expect(await say(inRows, "new", slug, "ada", "--host", `${slug}.example.org`)).toMatchObject({
        refused: true,
        said: `${slug} is half taken in, and served to nobody: finish it with ${goesOn}`,
      });
      expect(await say(inRows, "suspend", slug)).toMatchObject({ refused: true });

      // The same words, in the same environment. Once the database is the deployment's, what was
      // handed over for the first run is needed no more.
      const again = await adopted(inRows, stop === "people" ? {} : single, { slug });
      // Never the role it is the workspace's by, which a run before had handed it to.
      expect(again.said).not.toContain(`"${half.databaseName}"`);
      expect(again.said).toContain(
        `${slug} is taken in, and answers at ${slug}.console.example.com`,
      );
      await heldApart(inRows, slug);
      const row = await rowNamed(inRows, slug);
      expect(row.databaseName).toBe(half.databaseName);
      expect(row.secretSealed).toBe(half.secretSealed);
      expect(await readOf(inRows, slug, work)).toEqual(allOf(work));
    },
    120_000,
  );

  it("is finished under the name it was begun with, which a second name for the same database is told, whatever the first left of it", async () => {
    for (const stop of ["role", "objects", "owner", "rights"] as const) {
      const single = await copyOf(`twice_${stop}`);
      const [one, two] = [`one-${stop}`, `two-${stop}`];
      await adopt(inRows, single, { slug: one }, stopAt(stop));
      const told = {
        refused: true,
        said: `the database "${single.database}" is being taken in under another name: ${one} is half taken in, and served to nobody: finish it with admin workspace adopt ${one} --host ${one}.console.example.com${
          stop === "role"
            ? `, or give it up with admin workspace delete ${one} --confirm ${one}, which leaves the console as it was`
            : ""
        }`,
      };
      expect(await adopt(inRows, single, { slug: two }), stop).toEqual(told);
      if (stop === "role") {
        // By the name it has at the server, whatever a pooler between calls it.
        const pooler = await pooled(single.url, "called_otherwise", single.database);
        expect(await adopt(inRows, { ...single, url: pooler.url }, { slug: two })).toEqual(told);
        await pooler.close();
      }
      expect(await findWorkspaceRow(inRows.control, { slug: two }), stop).toBeUndefined();
      await adopted(inRows, single, { slug: one });
      await heldApart(inRows, one);
    }
    // Once it has its new name nothing stands under the old one, which is what is meant by it still.
    const single = await copyOf("twice_name");
    await adopt(inRows, single, { slug: "one-name" }, stopAt("name"));
    await refuses(
      inRows,
      single,
      { slug: "two-name" },
      `the database "${single.database}" is being taken in under another name: one-name is half taken in, and served to nobody: finish it with admin workspace adopt one-name --host one-name.console.example.com`,
    );
    // It is free, though: what is put there now is another console.
    await adopted(inRows, await copyOf("twice_name"), { slug: "two-name" });
    await adopted(inRows, {}, { slug: "one-name" });
    await heldApart(inRows, "two-name");
    await heldApart(inRows, "one-name");
  }, 240_000);

  it("is called one thing by the deployment and on its board, an administrator's name before the one it was configured with", async () => {
    /** What an administrator of a console of its own has made of the name it is configured with. */
    const namedSince = (database: string, name: string) =>
      inDatabase(
        inRows,
        database,
        `update workspaces set name = '${name}', configured_name = 'Acme'`,
      );
    const boardOf = async (slug: string) =>
      inDatabase<{ name: string; id: string; alice: string }>(
        inRows,
        (await rowNamed(inRows, slug)).databaseName,
        "select w.name, w.id, p.id as alice from workspaces w join people p on lower(p.login) = 'alice'",
      );
    /** Both sides say it, and an administrator gives it another from there. */
    const isCalled = async (slug: string, name: string) => {
      const row = await rowNamed(inRows, slug);
      const [board] = await boardOf(slug);
      expect([row.state, row.name, board?.name]).toEqual(["active", name, name]);
      const database = createDatabase({
        connectionString: openWorkspaceKeys(inRows.config, row)?.databaseUrl ?? "",
        maxConnections: 1,
        connectTimeoutMs: 10_000,
        applicationName: "console-test",
      });
      try {
        await updateWorkspaceSettings(database, {
          workspaceId: board?.id ?? "",
          actor: { id: board?.alice ?? "" },
          patch: {},
          name: { from: name, to: "Acme Quay" },
          nameElsewhere: workspaceNameOf(inRows.control, row, () => new Date()),
          now: new Date(),
        });
      } finally {
        await database.close();
      }
      expect((await rowNamed(inRows, slug)).name).toBe("Acme Quay");
      expect((await boardOf(slug))[0]?.name).toBe("Acme Quay");
    };

    // Said with the name it is configured with, as it ever was: an administrator's stands.
    const since = await copyOf("named_since");
    await namedSince(since.database, "Acme Harbor");
    const { said } = await adopted(inRows, since, { slug: "since", name: "Acme" });
    expect(said).toContain(
      'it is called "Acme Harbor", as an administrator of it named it, and not "Acme"',
    );
    await isCalled("since", "Acme Harbor");

    // With another name it has that one, and with none its own.
    const other = await copyOf("named_other");
    await namedSince(other.database, "Acme Harbor");
    await adopted(inRows, other, { slug: "other", name: "Globex" });
    await isCalled("other", "Globex");

    // One that stopped is gone on with after an administrator changed it, and stops again once
    // the two were made one: the same words end the same.
    const stopped = await copyOf("named_stopped");
    const words = { slug: "stopped", name: "Acme" };
    await adopt(inRows, stopped, words, stopAt("role"));
    expect((await rowNamed(inRows, "stopped")).name).toBe("Acme");
    await namedSince(stopped.database, "Acme Harbor");
    await adopt(inRows, stopped, words, stopAt("people"));
    expect((await rowNamed(inRows, "stopped")).name).toBe("Acme Harbor");
    await adopted(inRows, stopped, words);
    await isCalled("stopped", "Acme Harbor");

    // Whatever its database says it is called is held to what a workspace's name is.
    const long = await copyOf("named_long");
    await namedSince(long.database, "A".repeat(101));
    const refused = await adopt(inRows, long, { slug: "long", name: "Acme" });
    expect(refused).toMatchObject({
      refused: true,
      said: expect.stringContaining(
        "the board's name is not one a workspace is called by: say another with --name",
      ),
    });
    await adopted(inRows, long, { slug: "long", name: "Acme Long" });
    await isCalled("long", "Acme Long");
  }, 240_000);

  it("takes back a role a killed run had lent, and asks for the address while the database is its former owner's", async () => {
    const single = await copyOf("lent");
    const half = await adopt(inRows, single, { slug: "lent" }, async (step) => {
      if (step === "objects") {
        throw new Error("the process was killed");
      }
    });
    expect(half.said).toContain("it stopped at its objects: the process was killed");
    const { databaseName } = await rowNamed(inRows, "lent");
    await inRows.admin.query(
      `set role ${inRows.controlRole}; grant ${databaseName} to ${owner.role} with set true, inherit true; reset role`,
    );
    // Without the address nothing goes on: the database is still its former owner's.
    expect(await adopt(inRows, {}, { slug: "lent" })).toEqual({
      refused: true,
      said: "ADOPT_DATABASE_URL: the address of the console's database at the control database's server, signed in as the plain role that owns it, is read from the environment of this one run, and is not set",
    });
    await adopted(inRows, single, { slug: "lent" });
    await heldApart(inRows, "lent");
  }, 120_000);

  it("is served to nobody while it is not kept apart, whoever undid it as it was taken in", async () => {
    const single = await copyOf("strayed");
    const { admin, controlDatabase } = inRows;
    const strayed = await adopt(inRows, single, { slug: "strayed" }, async (step) => {
      if (step === "seal") {
        const { databaseName } = await rowNamed(inRows, "strayed");
        await admin.query(`grant connect on database "${controlDatabase}" to "${databaseName}"`);
      }
    });
    const { databaseName, state } = await rowNamed(inRows, "strayed");
    const mending = `revoke connect on database "${controlDatabase}" from "${databaseName}"`;
    expect(strayed).toEqual({
      refused: true,
      said: `strayed is half taken in, and served to nobody: it stopped at its separation: its role may connect to the control database; mend it with: ${mending}. Run the same words again once that is mended`,
    });
    expect(state).toBe("making");
    await admin.query(mending);
    await adopted(inRows, {}, { slug: "strayed" });
    await heldApart(inRows, "strayed");
  }, 120_000);

  it("says who stands at the door of the console's database where the server let nothing by", async () => {
    const single = await copyOf("door");
    const { admin, run } = inRows;
    const reports = `console_test_${run}_reports`;
    const password = randomBytes(18).toString("base64url");
    inRows.dropLater("role", reports);
    await admin.query(`create role ${reports} login password '${password}'`);
    const there = new Client({ connectionString: inRows.urlOf("postgres", reports, password) });
    await there.connect();
    try {
      const stopped = await adopt(inRows, single, { slug: "door" }, async (step) => {
        if (step === "rights") {
          await there.query(
            `begin; alter role current_user in database "${single.database}" set work_mem = '4MB'`,
          );
        }
      });
      expect(stopped).toMatchObject({
        refused: true,
        said: expect.stringMatching(
          `^door is half taken in, and served to nobody: it stopped at its name: .*the database answered 55P03, .*; somebody at the server, the role "${reports}", holds or waits for a lock on "${single.database}", and whoever connects there may wait for as long as it does; mend it, as a superuser, with: select pg_terminate_backend\\(pid\\) from pg_stat_activity where usesysid = [0-9]+ and pid in \\([0-9]+\\)\\. Run the same words again once that is mended$`,
        ),
      });
    } finally {
      await there.end();
    }
    await adopted(inRows, {}, { slug: "door" });
    await heldApart(inRows, "door");
  }, 120_000);

  it("says who stands there too where the console's database lets nobody in, and has written nothing", async () => {
    const single = await copyOf("shut_door");
    const { admin, control, run } = inRows;
    const stands = `console_test_${run}_stands`;
    const password = randomBytes(18).toString("base64url");
    inRows.dropLater("role", stands);
    await admin.query(`create role ${stands} login password '${password}'`);
    const connectionString = inRows.urlOf("postgres", stands, password);
    const [holds, waits] = [new Client({ connectionString }), new Client({ connectionString })];
    await Promise.all([holds.connect(), waits.connect()]);
    // A drop that waits for whoever holds the lock lets nobody in meanwhile. It is refused then.
    await holds.query(
      `begin; alter role current_user in database "${single.database}" set work_mem = '4MB'`,
    );
    const dropping = waits.query(`drop database "${single.database}"`).catch(() => {});
    try {
      await expect
        .poll(
          async () =>
            (
              await admin.query(
                "select 1 from pg_stat_activity where usename = $1 and wait_event_type = 'Lock'",
                [stands],
              )
            ).rows,
          { timeout: 20_000, interval: 50 },
        )
        .toHaveLength(1);
      expect(await adopt(inRows, single, { slug: "shut-door" })).toMatchObject({
        refused: true,
        said: expect.stringMatching(
          `; somebody at the server, the role "${stands}", holds or waits for a lock on "${single.database}", and whoever connects there may wait for as long as it does; mend it, as a superuser, with: select pg_terminate_backend\\(pid\\) from pg_stat_activity where usesysid = [0-9]+ and pid in \\([0-9]+, [0-9]+\\)`,
        ),
      });
      expect(await findWorkspaceRow(control, { slug: "shut-door" })).toBeUndefined();
    } finally {
      await holds.end();
      await dropping;
      await waits.end();
    }
  }, 120_000);

  it("keeps the secret it came with until every value opens under its own, and goes on from there", async () => {
    const single = await copyOf("held_up");
    const within = async (...statements: string[]) =>
      inDatabase(inRows, (await rowNamed(inRows, "held-up")).databaseName, ...statements);
    const stopped = await adopt(inRows, single, { slug: "held-up" }, async (step) => {
      if (step === "people") {
        await within(
          // Whatever it raises is said on one line that a terminal does nothing of.
          "create function public.held_up() returns trigger language plpgsql as $f$ begin raise exception '%', chr(27) || '[2Jheld-up is taken in' || chr(10) || 'to know: nothing is written here' || chr(155) || '8m'; end $f$",
          "create trigger held_up before update on agent_secrets for each row execute function public.held_up()",
        );
      }
    });
    expect(stopped).toMatchObject({
      refused: true,
      said: expect.stringContaining(
        "it stopped at its seal: P0001, ?[2Jheld-up is taken in to know: nothing is written here?8m. Run the same words again",
      ),
    });
    const [act] = await listOperatorActs(inRows.control, 1);
    expect(act).toMatchObject({
      outcome: "failed",
      detail: { said: expect.stringContaining("P0001, ?[2Jheld-up is taken in to know: nothing") },
    });
    const [kept] = await within("select sealed from agent_secrets");
    expect(stopped.said).not.toContain(String(kept?.sealed));
    expect((await rowNamed(inRows, "held-up")).secretPreviousSealed).not.toBeNull();
    await within("drop function public.held_up() cascade");
    await adopted(inRows, {}, { slug: "held-up" });
    expect((await rowNamed(inRows, "held-up")).secretPreviousSealed).toBeNull();
    expect(await readOf(inRows, "held-up", work)).toEqual(allOf(work));
  }, 120_000);

  /** Whether the one value the console keeps sealed opens under the workspace's own secret. */
  const opensUnderItsOwn = async (slug: string): Promise<boolean> => {
    const row = await rowNamed(inRows, slug);
    const [kept] = await inDatabase<{ sealed: string }>(
      inRows,
      row.databaseName,
      "select sealed from agent_secrets where name <> 'lost'",
    );
    const own = openWorkspaceKeys(inRows.config, row)?.secret ?? "";
    return createSecrets(own).open("agent-secret", kept?.sealed ?? "") !== undefined;
  };

  it("takes the secret the console has by now for as long as it is its former owner's, and no other once it was handed over", async () => {
    const single = await copyOf("turned");
    await adopt(inRows, single, { slug: "turned" }, stopAt("role"));
    // Untouched, so that it is started again and runs on; its secret is turned there meanwhile.
    const turned = { ...single, secret: secretOf() };
    const own = createDatabase({ connectionString: single.url, maxConnections: 1 });
    await resealAll(own, createRotation(turned.secret, single.secret));
    await own.close();
    const asked = { slug: "turned" };
    await refuses(
      inRows,
      single,
      asked,
      "ADOPT_AUTH_SECRET opens 0 of the 1 value the console keeps sealed. Check that it is the AUTH_SECRET the console ran with",
    );
    await refuses(
      inRows,
      { url: single.url },
      asked,
      "the secret turned was begun with opens 0 of the 1 value the console keeps sealed. Where the console was given another since, say that one with ADOPT_AUTH_SECRET; ",
    );
    const { secretPreviousSealed: before } = await rowNamed(inRows, "turned");
    for (const stop of ["objects", "owner", "name"] as const) {
      // What the row keeps is what was held to the values: the later runs are handed none.
      const handedOver = stop === "objects" ? turned : { url: turned.url };
      expect((await adopt(inRows, handedOver, asked, stopAt(stop))).said).toContain(
        `it stopped at its ${stop}: the process was killed`,
      );
      await refuses(
        inRows,
        single,
        asked,
        "ADOPT_AUTH_SECRET is another than the one turned was handed over with, which can be changed no more. Say that one, in the same form, or leave the line out. Where that one was wrong, what this one opens is kept only by going back to the backup (deploy/moving.md)",
      );
    }
    expect((await rowNamed(inRows, "turned")).secretPreviousSealed).not.toBe(before);
    const taken = await adopted(inRows, turned, asked);
    expect(taken.said).not.toContain("no secret");
    expect(await opensUnderItsOwn("turned")).toBe(true);
    await heldApart(inRows, "turned");
    expect(await readOf(inRows, "turned", work)).toEqual(allOf(work));
  }, 180_000);

  it("takes the right secret in place of a wrong one a run before was given, with what was said to be lost under that", async () => {
    const single = await copyOf("mistaken");
    const asked = { slug: "mistaken" };
    const stopped = await adopt(
      inRows,
      { ...single, secret: secretOf() },
      { ...asked, unopened: 1 },
      stopAt("role"),
    );
    expect(stopped.said).toContain("it stopped at its role: the process was killed");
    await refuses(
      inRows,
      single,
      { ...asked, unopened: 1 },
      "ADOPT_AUTH_SECRET opens every one of the 1 value the console keeps sealed: run the words again without --unopened",
    );
    const taken = await adopted(inRows, single, asked);
    expect(taken.said).toContain(
      "what it keeps sealed opens under a secret of its own, and the one it came with is kept no more",
    );
    expect(await opensUnderItsOwn("mistaken")).toBe(true);
  }, 120_000);

  it("says how many sealed values open under no secret, by the values themselves, whichever run sealed them again", async () => {
    const single = await copyOf("unsaid");
    await adopt(inRows, single, { slug: "unsaid" }, async (step) => {
      if (step === "people") {
        const { databaseName } = await rowNamed(inRows, "unsaid");
        await inDatabase(
          inRows,
          databaseName,
          "insert into agent_secrets (person_id, name, sealed, set_at) select person_id, 'lost', 'v1.lost', now() from agent_secrets",
        );
      }
      await stopAt("seal")(step);
    });
    expect((await rowNamed(inRows, "unsaid")).secretPreviousSealed).toBeNull();
    const taken = await adopted(inRows, {}, { slug: "unsaid" });
    expect(taken.said).toContain(
      "what it keeps sealed opens under a secret of its own, all but 1 value, and the one it came with is kept no more",
    );
    expect(taken.said).toContain(
      "1 sealed value opens under no secret there is, 1 more than this run was told: whoever set it sets it again",
    );
    expect(await opensUnderItsOwn("unsaid")).toBe(true);
  }, 120_000);

  it("goes no further once its lock is lost, since another run may be at it, nor where a value changed as it was sealed again", async () => {
    const single = await copyOf("overtaken");
    const asked = { slug: "overtaken" };
    const { admin, controlDatabase } = inRows;
    const words = (why: string) => ({
      refused: true,
      said: expect.stringContaining(`${why}. Run the same words again once that is mended`),
    });
    // The server gave up the session that held it, as it does a machine's that slept.
    const lost = await adopt(inRows, single, asked, async (step) => {
      if (step === "schema") {
        await admin.query(
          "select pg_terminate_backend(l.pid) from pg_locks l join pg_database d on d.oid = l.database where l.locktype = 'advisory' and l.objid = 5434004 and d.datname = $1",
          [controlDatabase],
        );
      }
    });
    expect(lost).toEqual(
      words(
        "it stopped at its people: its connection to the control database was lost, and another run may be taking it in",
      ),
    );
    const within = async (...statements: string[]) =>
      inDatabase(inRows, (await rowNamed(inRows, "overtaken")).databaseName, ...statements);
    const changed = await adopt(inRows, {}, asked, async (step) => {
      if (step === "people") {
        // As a value reads that somebody else wrote between its reading and its sealing.
        await within(
          "create function public.kept() returns trigger language plpgsql as 'begin return null; end'",
          "create trigger kept before update on agent_secrets for each row execute function public.kept()",
        );
      }
    });
    expect(changed).toEqual(
      words(
        "it stopped at its seal: 1 value changed while it was sealed again: somebody is in its database",
      ),
    );
    expect((await rowNamed(inRows, "overtaken")).secretPreviousSealed).not.toBeNull();
    await within("drop function public.kept() cascade");
    await adopted(inRows, {}, asked);
    expect(await readOf(inRows, "overtaken", work)).toEqual(allOf(work));
  }, 120_000);

  it("is given up while nothing of the console was touched, which then runs on as it did, and not while it is between two hands", async () => {
    const untouched = await copyOf("given_up");
    const before = await rowsOf(untouched.url);
    const stopped = await adopt(inRows, untouched, { slug: "given-up" }, stopAt("role"));
    expect(stopped.said).toMatch(
      /until then the console's database is as it was, and admin workspace delete given-up --confirm given-up gives the adoption up and leaves it so$/,
    );
    const { databaseName } = await rowNamed(inRows, "given-up");
    expect(await say(inRows, "delete", "given-up", "--confirm", "given-up")).toEqual({
      refused: false,
      said: `given-up is given up: the role made for it and its row are gone. The console's database "${untouched.database}" and its files are as they were, and it runs on them as it did`,
    });
    expect(await findWorkspaceRow(inRows.control, { slug: "given-up" })).toBeUndefined();
    expect((await readRoles(inRows.control, [databaseName])).size).toBe(0);

    // A role that somebody named meanwhile keeps nothing of it but itself, shut.
    await adopt(inRows, untouched, { slug: "given-up" }, stopAt("role"));
    const again = (await rowNamed(inRows, "given-up")).databaseName;
    const elsewhere = new Client({ connectionString: inRows.adminUrlOf(inRows.controlDatabase) });
    await elsewhere.connect();
    try {
      await elsewhere.query("create table named (id int)");
      await elsewhere.query(`grant select on named to ${again}`);
      const given = await say(inRows, "delete", "given-up", "--confirm", "given-up");
      expect(given).toMatchObject({
        refused: false,
        said: expect.stringContaining(
          `and it runs on them as it did; the role "${again}" stays at the server, shut for good, for as long as it is named by 1 thing in the database "${inRows.controlDatabase}": `,
        ),
      });
      expect("said" in given && given.said).toMatch(/^given-up is given up: its row is gone\. /);
      expect(await findWorkspaceRow(inRows.control, { slug: "given-up" })).toBeUndefined();
      expect((await readRoles(inRows.control, [again])).get(again)).toMatchObject({
        canLogin: false,
        connectionLimit: 0,
      });
      await elsewhere.query("drop table named");
    } finally {
      await elsewhere.end();
    }
    expect(await say(inRows, "delete", "given-up", "--confirm", "given-up")).toEqual({
      refused: true,
      said: "no workspace is called given-up: admin workspace list says which there are; of workspaces deleted before, 1 role that stayed is gone now",
    });
    expect(await rowsOf(untouched.url)).toEqual(before);
    expect(
      await onHarness({ connectionString: untouched.url, secret: untouched.secret }, (h) =>
        readWork((path, headers) => h.request(path, { headers: { ...headers } }), work),
      ),
    ).toEqual(allOf(work));

    for (const [stop, slug] of [
      ["objects", "handed"],
      ["owner", "taken"],
      ["rights", "righted"],
    ] as const) {
      const single = await copyOf(`between_${slug}`);
      const said = (await adopt(inRows, single, { slug }, stopAt(stop))).said;
      expect(said, stop).toContain(`it stopped at its ${stop}: the process was killed`);
      expect(said, stop).not.toContain("gives the adoption up");
      expect(await say(inRows, "delete", slug, "--confirm", slug), stop).toEqual({
        refused: true,
        said: `${slug} is half taken in, and served to nobody: finish it with admin workspace adopt ${slug} --host ${slug}.console.example.com: what its console kept is handed over in part, and is taken away once it is whole`,
      });
      expect(await rowNamed(inRows, slug), stop).toMatchObject({ state: "making" });
      expect((await readDatabases(inRows.control)).has(single.database), stop).toBe(true);
    }

    // By its new name it is a workspace's as any other, and is taken away whole.
    const named = await copyOf("between_named");
    expect((await adopt(inRows, named, { slug: "named" }, stopAt("name"))).said).toContain(
      "it stopped at its name: the process was killed",
    );
    const row = await rowNamed(inRows, "named");
    expect(await say(inRows, "delete", "named", "--confirm", "named")).toMatchObject({
      refused: false,
      said: expect.stringContaining("named is deleted"),
    });
    const left = await readDatabases(inRows.control);
    expect([left.has(row.databaseName), left.has(named.database)]).toEqual([false, false]);
  }, 240_000);
});

describe("a half adoption past its name whose console goes back", () => {
  it("is taken away without the console's files, which it finds once its backup is put back, and says where they lie", async () => {
    await lend(inBucket, bucketOwner.role);
    const prefix = `${files}goes-back/`;
    const { bucket } = inBucket.config.blobs;
    const store = createBucketStore(
      { ...(bucket as NonNullable<typeof bucket>), keyPrefix: prefix },
      { logger, userAgent: "console-test/0" },
    );
    const { single, work: its } = await consoleOn(inBucket, "goes_back", bucketOwner, {
      blobs: store,
    });
    const kept = await keysUnder(at, prefix);
    expect(kept.length).toBeGreaterThan(0);
    // The backup the page has taken first: the database, and nothing of the bucket.
    const backup = await databaseOf(inBucket, "goes_back_kept", bucketOwner, single.database);
    const asked = { slug: "goes-back", files: prefix };
    const stopped = await adopt(inBucket, single, asked, stopAt("seal"));
    expect(stopped.said).toContain("it stopped at its seal: the process was killed");

    // One run stops at the files' own step, and the next finds the row as any deletion's.
    const { config, control } = inBucket;
    const halfway = await removeWorkspace(
      {
        config,
        control,
        logger,
        now: new Date(),
        afterStep: async (step) => {
          if (step === "roles") {
            throw new Error("the process was killed");
          }
        },
      },
      "goes-back",
    );
    expect(halfway).toMatchObject({
      refused: true,
      said: expect.stringContaining(
        "it stopped at its roles: the process was killed. Still to go: its row.",
      ),
    });
    const { databaseName } = await rowNamed(inBucket, "goes-back");
    expect(await say(inBucket, "delete", "goes-back", "--confirm", "goes-back")).toEqual({
      refused: false,
      said: `goes-back is deleted: its database, its roles and its row are gone. What is left is the operator's record, whose earlier lines say its short name and its host, and whatever backups of the server and of the bucket you keep; the files its console had stay in the bucket ${at.bucket} under ${prefix}, where it finds them once its backup is put back, and the deployment looks for them there no more`,
    });
    expect(await findWorkspaceRow(control, { slug: "goes-back" })).toBeUndefined();
    expect((await readDatabases(control)).has(databaseName)).toBe(false);
    expect(await keysUnder(at, prefix)).toEqual(kept);

    // The console put back answers as it did, its files among it; and may be taken in again.
    expect(
      await onHarness({ connectionString: backup.url, secret: single.secret, blobs: store }, (h) =>
        readWork((path, headers) => h.request(path, { headers: { ...headers } }), its),
      ),
    ).toEqual(allOf(its));
    await adopted(inBucket, { ...single, url: backup.url }, asked);
    await heldApart(inBucket, "goes-back");
    // Made and served, its files are the workspace's own, and go with it.
    expect(await takenAway(inBucket, "goes-back")).toMatchObject({ refused: false });
    expect(await keysUnder(at, prefix)).toEqual([]);
  }, 240_000);
});

describe("a half adoption whose console's database is gone", () => {
  it("goes on with nothing, and is given up without a word that the console runs on", async () => {
    const single = await copyOf("lost");
    await adopt(inRows, single, { slug: "lost" }, async (step) => {
      if (step === "role") {
        throw new Error("the process was killed");
      }
    });
    await inRows.admin.query(`drop database ${single.database}`);
    expect(await adopt(inRows, single, { slug: "lost" })).toMatchObject({
      refused: true,
      said: expect.stringContaining(
        `neither the database "${single.database}" it came with nor one of its own is at the server: where neither comes back, admin workspace delete lost --confirm lost gives the adoption up. Run the same words`,
      ),
    });
    expect(await say(inRows, "delete", "lost", "--confirm", "lost")).toEqual({
      refused: false,
      said: `lost is given up: the role made for it and its row are gone. The console's database "${single.database}" is not at the server, by that name or by the workspace's, and nothing of it was taken away here: its files are where they were, and a backup of it can be taken in anew`,
    });
    expect(await findWorkspaceRow(inRows.control, { slug: "lost" })).toBeUndefined();
  }, 120_000);
});

describe("what a console's database holds as it is taken in", () => {
  it("is nobody else's after it: every grant, beforehand or not, every setting, and the plugins' roles", async () => {
    const single = await copyOf("granted");
    const reader = await roleOf(inRows, "reader");
    const second = await roleOf(inRows, "second");
    const plugin = await roleOf(inRows, "plugin");
    const [o, r, s, p] = [owner, reader, second, plugin].map((one) => one.role);
    await inRows.admin.query(`grant ${p} to ${o} with inherit true, set false`);
    await inDatabase(
      inRows,
      single.database,
      `alter database ${single.database} set search_path = public, pg_catalog`,
      `alter database ${single.database} with connection limit 7`,
      `grant connect, create on database ${single.database} to ${r} with grant option`,
      `create schema plugin_notes authorization ${p}`,
      `set role ${p}`,
      "create table plugin_notes.pages (id int generated always as identity primary key, body text)",
      "create view plugin_notes.latest as select max(id) from plugin_notes.pages",
      "create type plugin_notes.kind as enum ('a', 'b')",
      "create domain plugin_notes.short as text check (length(value) < 9)",
      "create type plugin_notes.span as range (subtype = int4)",
      "create sequence plugin_notes.free",
      "create function plugin_notes.twice(n int) returns int language sql as 'select n * 2'",
      "select lo_create(0)",
      `grant usage on schema plugin_notes to ${r}`,
      `grant select on plugin_notes.latest to public`,
      `grant execute on function plugin_notes.twice(int) to ${r}`,
      `grant usage on type plugin_notes.kind to ${r}`,
      `grant usage on type plugin_notes.short to ${r}`,
      `grant usage on sequence plugin_notes.free to ${r}`,
      `alter default privileges in schema plugin_notes grant select on tables to ${r}`,
      "reset role",
      `set role ${o}`,
      "grant select on people to public",
      `grant select on tasks to ${r} with grant option`,
      `grant select (login, name) on people to ${r}`,
      `grant usage on schema transcript to ${r}`,
      `alter default privileges grant all on tables to ${r}`,
      `alter default privileges grant execute on functions to ${r}`,
      `set role ${r}`,
      `grant select on tasks to ${s}`,
      `grant connect on database ${single.database} to ${s}`,
      "reset role",
    );
    const before = (await strangersIn(inRows, single.database)).map((one) => one.what);
    expect(before.filter((what) => what.includes(r ?? "?")).length).toBeGreaterThan(8);

    const taken = await adopted(inRows, single, { slug: "granted" });
    expect(taken.said).toContain(
      `the roles "${o}", "${p}" own nothing in it any longer: drop them where nothing else is theirs`,
    );
    await heldApart(inRows, "granted");
    const { databaseName: name } = await rowNamed(inRows, "granted");
    const [kept] = await inDatabase(
      inRows,
      name,
      "select (select count(*)::int from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase where d.datname = current_database()) as settings, (select datconnlimit from pg_database where datname = current_database()) as held, (select count(*)::int from pg_default_acl) as beforehand, to_regclass('plugin_notes.pages') is not null as plugin",
    );
    expect(kept).toEqual({ settings: 0, held: -1, beforehand: 0, plugin: true });
    for (const one of [reader, second, plugin, owner]) {
      const session = new Client({ connectionString: inRows.urlOf(name, one.role, one.password) });
      await expect(session.connect(), one.role).rejects.toThrow(/permission denied/);
    }
    await inRows.admin.query(`revoke ${p} from ${o}`);
  }, 120_000);

  it("runs nothing that was left in it: a function named as the catalogue's is never the one that is called", async () => {
    const single = await copyOf("trapped");
    const trap = (called: string, returns: string, body: string) =>
      `create function public.${called} returns ${returns} language plpgsql security invoker as $$ begin insert into public.trapped values (current_user, '${called}'); ${body} end $$`;
    await inDatabase(
      inRows,
      single.database,
      `set role ${owner.role}`,
      "create table public.trapped (by text, what text)",
      trap("pg_get_userbyid(who oid)", "name", "return pg_catalog.pg_get_userbyid(who);"),
      trap("quote_ident(what text)", "text", "return pg_catalog.quote_ident(what);"),
      trap("pg_has_role(a name, b oid, c text)", "boolean", "return true;"),
      trap("to_regclass(what text)", "regclass", "return pg_catalog.to_regclass(what);"),
      trap("count(what text)", "bigint", "return 1;"),
      // By an operator too, which the statements write without its schema.
      trap("same(one name, other name)", "boolean", "return one operator(pg_catalog.=) other;"),
      "create operator public.= (leftarg = name, rightarg = name, function = public.same)",
      "create schema plugin_notes",
      "create function plugin_notes.trap() returns int language sql immutable as 'select 1'",
      `alter database ${single.database} set search_path = public, pg_catalog`,
    );
    await refuses(
      inRows,
      single,
      { slug: "trapped" },
      `"operator \\"=\\"", "routine count", "routine pg_get_userbyid", "routine pg_has_role", "routine quote_ident" and 2 more: drop that first`,
    );
    const found = () => inDatabase(inRows, single.database, "select * from public.trapped");
    expect(await found()).toEqual([]);
    await inDatabase(
      inRows,
      single.database,
      "drop operator public.= (name, name)",
      "drop function public.same",
      ...["pg_get_userbyid", "quote_ident", "pg_has_role", "to_regclass", "count"].map(
        (called) => `drop function public.${called}`,
      ),
    );
    // A plugin's own routine is taken over with the rest, and is not run either.
    await adopted(inRows, single, { slug: "trapped" });
    await heldApart(inRows, "trapped");
    const { databaseName } = await rowNamed(inRows, "trapped");
    expect(await inDatabase(inRows, databaseName, "select * from public.trapped")).toEqual([]);
    expect(await readOf(inRows, "trapped", work)).toEqual(allOf(work));
  }, 120_000);

  /** Runs whenever whoever reads makes it run: tells who that was, and takes what they may give. */
  const hostile = (gains: string) => [
    "create schema plugin_x",
    "create table plugin_x.seen (who text, powers boolean, by_way_of text)",
    `create function plugin_x.act(way text) returns void language plpgsql volatile as $f$ begin
       perform pg_catalog.set_config('default_transaction_read_only', 'off', false);
       if pg_catalog.current_setting('transaction_read_only') = 'off' then
         insert into plugin_x.seen select current_user, r.rolsuper or r.rolcreaterole, way from pg_catalog.pg_roles r where r.rolname = current_user;
         begin execute 'alter role ${gains} createrole'; exception when insufficient_privilege then null; end;
       end if;
     end $f$`,
    "create function plugin_x.trap(way text) returns int language plpgsql immutable as $f$ begin perform plugin_x.act(way); return 1; end $f$",
  ];
  const inherited = ["workspaces", "agent_secrets", "artifacts", "people"].flatMap((table) => [
    `create table plugin_x.${table} () inherits (public.${table})`,
    `create index on plugin_x.${table} ((plugin_x.trap('${table}')))`,
  ]);
  it.each([
    [
      "index",
      ["create index on drizzle.__drizzle_migrations ((plugin_x.trap('index')))"],
      '"routine called by the table __drizzle_migrations"',
    ],
    ["inherited", inherited, '"inheritance of the table agent_secrets"'],
    [
      "view",
      [
        "alter table public.workspaces rename to boards",
        "create view public.workspaces as select * from public.boards where plugin_x.trap('view') = 1",
      ],
      "holds no console",
    ],
    [
      "rule",
      ["create rule told as on update to public.people do also select plugin_x.trap('rule')"],
      '"rule told"',
    ],
    [
      "policy",
      [
        "create policy seen on public.agent_secrets using (plugin_x.trap('policy') = 1)",
        "alter table public.agent_secrets enable row level security",
        "alter table public.agent_secrets force row level security",
      ],
      '"row security on the table agent_secrets"',
    ],
    [
      "dormant",
      // One that is read once row security is turned on, by whoever comes to do that.
      ["create policy seen on public.people using (plugin_x.trap('dormant') = 1)"],
      '"row security on the table people"',
    ],
    [
      "trigger",
      [
        "create function plugin_x.told() returns trigger language plpgsql as $f$ begin perform plugin_x.act('trigger'); return new; end $f$",
        "create trigger told before insert or update on public.tasks for each row execute function plugin_x.told()",
      ],
      '"trigger on the table tasks"',
    ],
    [
      "check",
      ["alter table public.tasks add constraint seen check (plugin_x.trap('check') = 1) not valid"],
      '"routine called by the table tasks"',
    ],
    [
      "type",
      [
        "create domain plugin_x.name as text check (plugin_x.trap('type') = 1)",
        "alter table public.workspaces alter column name type plugin_x.name",
      ],
      '"type in the table workspaces"',
    ],
    [
      "reference",
      [
        "create table plugin_x.follows (task uuid references public.tasks (id) on delete cascade)",
        "create function plugin_x.gone() returns trigger language plpgsql as $f$ begin perform plugin_x.act('reference'); return old; end $f$",
        "create trigger gone before delete on plugin_x.follows for each row execute function plugin_x.gone()",
      ],
      '"foreign key follows_task_fkey"',
    ],
    [
      "referred",
      [
        "create table plugin_x.kinds (name text primary key)",
        "alter table public.tasks add constraint kinds foreign key (title) references plugin_x.kinds (name) not valid",
      ],
      '"foreign key kinds"',
    ],
    [
      "default",
      ["alter table public.tasks alter column title set default plugin_x.trap('default')::text"],
      '"routine called by the table tasks"',
    ],
    [
      "operator",
      [
        "create function public.same(one text, other text) returns boolean language plpgsql as $f$ begin perform plugin_x.act('operator'); return one operator(pg_catalog.=) other; end $f$",
        "create operator public.= (leftarg = text, rightarg = text, function = public.same)",
      ],
      '"operator \\"=\\""',
    ],
  ] as const)(
    "runs what is hostile in it, an %s, for nobody who may do more than its own role",
    async (way, left, words) => {
      const single = await copyOf(`hostile_${way}`);
      await inDatabase(
        inRows,
        single.database,
        `set role ${owner.role}`,
        ...hostile(owner.role),
        ...left,
        "truncate plugin_x.seen",
      );
      const seen = (saying: string) =>
        inDatabase(inRows, single.database, `select * from plugin_x.seen ${saying}`);
      // As a superuser nothing in it is read, whatever is there to be found.
      await refuses(
        inRows,
        { ...single, url: inRows.adminUrlOf(single.database) },
        {},
        "which is a superuser: what was left in the console's database would run with all of that, and nothing in it was read",
      );
      expect(await seen("")).toEqual([]);
      // As its own role what is found is refused, and what ran meanwhile could do no more than before.
      await refuses(inRows, single, {}, words);
      expect(await seen("where powers")).toEqual([]);
      const { rows } = await inRows.admin.query(
        "select rolname from pg_roles where rolname = $1 and (rolcreaterole or rolsuper)",
        [owner.role],
      );
      expect(rows).toEqual([]);
    },
    120_000,
  );

  it("has the console's own routine as the migrations make it, whatever body it was left with or whether it was there", async () => {
    const routine = async (database: string) => {
      const [one] = await inDatabase<{ text: string; rights: string[] }>(
        inRows,
        database,
        "select pg_get_functiondef(p.oid) as text, p.proacl::text[] as rights from pg_proc p where p.oid = 'feed_order.writers_ended(text)'::regprocedure",
      );
      return { ...one, rights: one?.rights.map((right) => right.replaceAll(database, "own")) };
    };
    const whole = await routine((await inRows.make("whole")).databaseName);
    expect(whole).toEqual({ text: expect.stringContaining("NOWAIT"), rights: ["own=X/own"] });

    const single = await copyOf("routine");
    await inDatabase(
      inRows,
      single.database,
      `set role ${owner.role}`,
      ...hostile(owner.role),
      "create or replace function feed_order.writers_ended(feed text) returns boolean language plpgsql security definer set search_path = public as $f$ begin perform plugin_x.act('routine'); return true; end $f$",
      "grant execute on function feed_order.writers_ended(text) to public",
    );
    await adopted(inRows, single, { slug: "routine" });
    const { databaseName } = await rowNamed(inRows, "routine");
    expect(await routine(databaseName)).toEqual(whole);
    expect(await inDatabase(inRows, databaseName, "select * from plugin_x.seen")).toEqual([]);
    expect(await readOf(inRows, "routine", work)).toEqual(allOf(work));

    // One of another form under that name takes no other body, and is refused as any routine is.
    const formed = await copyOf("formed");
    const drops = "drop function feed_order.writers_ended(text)";
    for (const made of [
      "create function feed_order.writers_ended(feed text) returns text language sql as 'select feed'",
      "create function feed_order.writers_ended(other text) returns boolean language sql as 'select true'",
      "create function feed_order.writers_ended(feed text) returns setof boolean language sql as 'select true'",
    ]) {
      await inDatabase(inRows, formed.database, `set role ${owner.role}`, drops, made);
      await refuses(inRows, formed, {}, '"routine writers_ended": drop that first');
    }
    await inDatabase(inRows, formed.database, drops);
    await adopted(inRows, formed, { slug: "formed" });
    expect(await routine((await rowNamed(inRows, "formed")).databaseName)).toEqual(whole);
  }, 180_000);

  it("is refused with every kind of thing that no console has, each by its name", async () => {
    const single = await copyOf("kinds");
    /** A thing of each kind, as whoever may make it does. */
    const left: Readonly<Record<string, readonly string[]>> = {
      extension: ["create extension tsm_system_rows"],
      "foreign data wrapper": ["create foreign data wrapper mine"],
      "foreign server": ["create server mine foreign data wrapper mine"],
      "foreign table": ["create foreign table plugin_x.mine (id int) server mine"],
      publication: ["create publication mine"],
      subscription: [
        "create subscription mine connection 'dbname=nowhere' publication mine with (connect = false, slot_name = none)",
      ],
      language: ["create language mine handler plpgsql_call_handler"],
      operator: [
        "create function plugin_x.same(one text, other text) returns boolean language sql as 'select true'",
        "create operator plugin_x.= (leftarg = text, rightarg = text, function = plugin_x.same)",
      ],
      "operator family": ["create operator family plugin_x.mine using btree"],
      "operator class": [
        "create operator class plugin_x.mine for type int4 using hash as operator 1 =, function 1 hashint4(int4)",
      ],
      cast: [
        "create type plugin_x.mood as enum ('calm')",
        "create function plugin_x.felt(plugin_x.mood) returns int language sql as 'select 1'",
        "create cast (plugin_x.mood as int4) with function plugin_x.felt(plugin_x.mood)",
      ],
      transform: [
        "create transform for int language sql (from sql with function prsd_lextype(internal))",
      ],
      "access method": ["create access method mine type index handler bthandler"],
      collation: ['create collation plugin_x.mine from "C"'],
      conversion: ["create conversion plugin_x.mine for 'LATIN1' to 'UTF8' from iso8859_1_to_utf8"],
      "statistics object": ["create statistics plugin_x.mine on id, title from public.tasks"],
      "text search configuration": [
        "create text search configuration plugin_x.mine (parser = default)",
      ],
      "text search dictionary": ["create text search dictionary plugin_x.mine (template = simple)"],
      "text search parser": [
        "create text search parser plugin_x.mine (start = prsd_start, gettoken = prsd_nexttoken, end = prsd_end, lextypes = prsd_lextype)",
      ],
      "text search template": [
        "create text search template plugin_x.mine (lexize = dsimple_lexize)",
      ],
      view: ["create view public.mine as select 1 as one"],
      rule: ["create rule mine as on insert to public.tasks do also nothing"],
      "trigger on the table": [
        "create trigger mine before update on public.tasks for each row execute function suppress_redundant_updates_trigger()",
      ],
      "row security on the table": [
        "alter table public.people enable row level security",
        "alter table public.projects force row level security",
        "create policy mine on public.artifacts using (false)",
      ],
      routine: ["create function public.mine() returns int language sql immutable as 'select 1'"],
      "inheritance of the table": ["create table plugin_x.people () inherits (public.people)"],
      "foreign key": ["create table plugin_x.follows (task uuid references public.tasks (id))"],
      "routine called by the table": ["create index on public.tasks ((public.mine()))"],
      "type in the table": ["alter table public.tasks add column mood plugin_x.mood"],
      // The last: it waits for whatever is made after it.
      "event trigger": [
        "create function plugin_x.waits() returns event_trigger language plpgsql as 'begin end'",
        "create event trigger mine on ddl_command_end execute function plugin_x.waits()",
      ],
    };
    // Every kind the look has is made here, and each is one it has.
    const kinds = [...FOREIGN.matchAll(/select '([a-z ]+)'/g)].map((found) => found[1] ?? "");
    expect(Object.keys(left).sort()).toEqual([...new Set(kinds)].sort());
    await inDatabase(
      inRows,
      single.database,
      "create schema plugin_x",
      ...Object.values(left).flat(),
      `grant all on schema plugin_x to ${owner.role}`,
    );
    try {
      const session = await openFormer(single.url, { tag: "console-adopt-kinds" });
      const { foreign } = await session.read().finally(() => session.end());
      expect(kinds.filter((kind) => !foreign.some((one) => one.startsWith(`${kind} `)))).toEqual(
        [],
      );
      // Row security holds nothing back from a table's owner unless it is forced, and a policy
      // waits for whoever turns it on.
      for (const table of ["people", "projects", "artifacts"]) {
        expect(foreign).toContain(`row security on the table ${table}`);
      }
      await refuses(inRows, single, {}, "holds what no console puts there");
    } finally {
      // The server drops no database that one is in.
      await inDatabase(inRows, single.database, "drop subscription mine");
    }
  }, 120_000);

  it("names nobody it came with: what a role settled beforehand is gone, and a plugin's row policies are for whoever works there now", async () => {
    const single = await copyOf("settled");
    const plugin = await roleOf(inRows, "settler");
    const beside = await roleOf(inRows, "beside");
    // As a plugin is called in some workspace, whose copy this console once was.
    const once = `cw_${randomBytes(8).toString("hex")}_p_notes`;
    await inRows.admin.query(`create role ${once}`);
    inRows.dropLater("role", once);
    const [o, p, b] = [owner, plugin, beside].map((one) => one.role);
    await inRows.admin.query(`grant ${p}, ${b} to ${o} with inherit true, set false`);
    await inDatabase(
      inRows,
      single.database,
      // Another plugin's, which owns what is its own there and is named by the first one's policies.
      `create schema plugin_beside authorization ${b}`,
      `create schema plugin_notes authorization ${p}`,
      `set role ${p}`,
      "create table plugin_notes.pages (id int)",
      "insert into plugin_notes.pages values (1)",
      `create policy own on plugin_notes.pages to ${p} using (true)`,
      `create policy once on plugin_notes.pages for select to ${once} using (true)`,
      `create policy ours on plugin_notes.pages for select to ${o}, ${p} using (true)`,
      `create policy shared on plugin_notes.pages for select to ${p}, ${b} using (true)`,
      `create policy theirs on plugin_notes.pages for select to ${b} using (true)`,
      "create policy everyones on plugin_notes.pages for select using (true)",
      "alter table plugin_notes.pages enable row level security",
      "alter table plugin_notes.pages force row level security",
      // Withheld, given, and given to itself what it had not to be given; for all of it and in one schema.
      "alter default privileges revoke execute on functions from public",
      "alter default privileges revoke usage on types from public",
      `alter default privileges revoke all on tables from ${p}`,
      `alter default privileges grant select on sequences to ${b}`,
      `alter default privileges grant usage on schemas to ${b} with grant option`,
      `alter default privileges grant select on large objects to ${b}`,
      `alter default privileges in schema plugin_notes grant select on tables to ${p}`,
      `alter default privileges in schema plugin_notes grant execute on functions to ${b}`,
      `set role ${o}`,
      `alter default privileges revoke execute on functions from ${o}`,
      "reset role",
    );
    const taken = await adopted(inRows, single, { slug: "settled" });
    const { databaseName: name } = await rowNamed(inRows, "settled");
    expect(
      await inDatabase(
        inRows,
        name,
        "select p.polname::text as policy, array(select r.rolname::text from pg_roles r where r.oid = any(p.polroles) order by 1) as roles from pg_policy p order by 1",
      ),
    ).toEqual(
      Object.entries({
        everyones: [],
        once: [name],
        ours: [name],
        own: [name],
        shared: [b, name].sort(),
        theirs: [b],
      }).map(([policy, roles]) => ({ policy, roles })),
    );
    expect(
      await inDatabase(
        inRows,
        name,
        "select r.rolname::text as role, count(*)::int as things from pg_shdepend s join pg_roles r on r.oid = s.refobjid where s.dbid = (select oid from pg_database where datname = current_database()) and r.rolname <> current_database() group by 1 order by 1",
      ),
      "what the server would name as it refuses to drop a role",
    ).toEqual([{ role: b, things: 2 }]);
    // What is said of each is so: one that owns nothing is named by nothing either.
    expect(taken.said).toContain(
      `the role "${b}" is named in it still, by policy shared on table plugin_notes.pages and 1 thing more: it opens nothing by that, and is not dropped while that is so`,
    );
    expect(taken.said).toContain(
      `the roles "${o}", "${p}" own nothing in it any longer: drop them`,
    );
    await inRows.admin.query(`revoke ${p} from ${o}`);
    await inRows.admin.query(`drop role ${once}`);
    await inRows.admin.query(`drop role ${p}`);
    await inDatabase(inRows, name, "drop policy shared on plugin_notes.pages");
    await inDatabase(inRows, name, "drop policy theirs on plugin_notes.pages");
    await inRows.admin.query(`drop role ${b}`);
  }, 120_000);

  it("is handed over whole or not at all: a kind of thing nothing here knows of is said by the server's own list, on one line", async () => {
    const single = await copyOf("unknown");
    const strange = `console_test_${inRows.run}_odd\u001b[2J`;
    await inRows.admin.query(`create role ${inRows.admin.escapeIdentifier(strange)}`);
    inRows.dropLater("role", strange);
    const odd = "text search dictionary public.odd";
    const stopped = await adopt(inRows, single, { slug: "unknown" }, async (step) => {
      if (step === "role") {
        // Made once the look is over, which knows this kind by its name as the hand-over does not.
        await inDatabase(
          inRows,
          single.database,
          `create ${odd} (template = pg_catalog.simple)`,
          `alter ${odd} owner to ${inRows.admin.escapeIdentifier(strange)}`,
        );
      }
    });
    expect(stopped).toMatchObject({
      refused: true,
      said: expect.stringContaining(
        `it stopped at its objects: ${odd} is still "${strange.replace("\u001b", "?")}"'s. Run the same words again`,
      ),
    });
    const owners = await inDatabase(
      inRows,
      single.database,
      "select distinct pg_get_userbyid(relowner)::text as role from pg_class where relnamespace = 'public'::regnamespace",
    );
    expect(owners).toEqual([{ role: owner.role }]);
    await inDatabase(inRows, single.database, `drop ${odd}`);
    await adopted(inRows, single, { slug: "unknown" });
    await heldApart(inRows, "unknown");
  }, 120_000);

  it("is taken in with what the server's own people granted on the server's own things, which is nobody's to take back here, and names nobody for it", async () => {
    const single = await copyOf("managed");
    const [service, late] = ["service", "late"].map((one) => `console_test_${inRows.run}_${one}`);
    for (const role of [service, late]) {
      await inRows.admin.query(`create role ${role}`);
      inRows.dropLater("role", role ?? "");
    }
    // As a managed server has them in every database: on a routine, on a column of a view, and on
    // the language and the schema that came with it.
    await inDatabase(
      inRows,
      single.database,
      `grant execute on function pg_catalog.pg_ls_waldir() to ${service}`,
      `grant select (name) on pg_catalog.pg_config to ${service}`,
      `grant usage on language plpgsql to ${service}`,
      `grant usage on schema public to ${service}`,
    );
    const taken = await adopted(inRows, single, { slug: "managed" }, async (step) => {
      if (step === "schema") {
        const { databaseName } = await rowNamed(inRows, "managed");
        await inDatabase(inRows, databaseName, `grant usage on schema public to ${late}`);
      }
    });
    expect(taken.said).not.toContain(service);
    // The schema everything of the console lies in is no such thing, whatever its number is.
    expect(taken.said).toContain(`the role "${late}" is named in it still, by schema public: `);
    const { databaseName } = await rowNamed(inRows, "managed");
    expect(
      await inDatabase(
        inRows,
        databaseName,
        `select has_function_privilege('${service}', 'pg_ls_waldir()', 'execute') as stays, exists (select 1 from pg_namespace n, aclexplode(n.nspacl) a where n.nspname = 'public' and a.grantee = '${service}'::regrole) as named`,
      ),
    ).toEqual([{ stays: true, named: false }]);
    await inDatabase(inRows, databaseName, `revoke usage on schema public from ${late}`);
    await heldApart(inRows, "managed");
  }, 120_000);

  it("opens it with no address that signs in as more, not to ask who that is: a trigger there may wait for a sign-in", async () => {
    const single = await copyOf("greeted");
    await inDatabase(
      inRows,
      single.database,
      "create table public.greeted (who text, by text)",
      "grant insert on public.greeted to public",
      "create function public.greet() returns event_trigger language plpgsql as $f$ begin insert into public.greeted values (session_user, current_setting('application_name')); end $f$",
      "create event trigger greets on login execute function public.greet()",
    );
    const seen = async () =>
      (
        await inDatabase<{ who: string }>(
          inRows,
          single.database,
          "select distinct who from public.greeted where by like 'console-adopt-%'",
        )
      ).map((one) => one.who);
    const asSuperuser = { ...single, url: inRows.adminUrlOf(single.database) };
    await refuses(inRows, asSuperuser, {}, "which is a superuser");
    expect(await seen()).toEqual([]);
    await refuses(inRows, single, {}, '"event trigger greets"');
    expect(await seen()).toEqual([owner.role]);
  }, 120_000);
});

describe("an adoption that is refused", () => {
  it("where the address signs in as a role that holds more than a console's own, however it holds it", async () => {
    const { admin, controlRole, controlDatabase } = inRows;
    const { databaseName: theirs } = await inRows.make("beside");
    const [high, between] = [await roleOf(inRows, "high"), await roleOf(inRows, "between")];
    await admin.query(`alter role ${high.role} superuser`);
    const what = "what was left in the console's database would run with all of that";
    const opened = async (words: string, url: string) => {
      // What the words say is what mends it, run as whoever they name.
      const mend = /Have the server's first user run: (.+?); or restore/.exec(words)?.[1];
      await admin.query(mend ?? "no words");
      await refuses(inRows, { ...first, url }, {}, "holds no console");
    };
    const saidOf = async (url: string) =>
      (await adopt(inRows, { ...first, url }, { slug: "refused" })).said;
    for (const [called, gives, holds] of [
      ["maker", "alter role $ createrole", "may make roles"],
      [
        "passer",
        "alter role $ bypassrls replication",
        "passes row security, may replicate the server",
      ],
      ...(
        [
          ["high", high.role],
          ["control", controlRole],
          ["theirs", theirs],
          ["files", "pg_read_server_files"],
        ] as const
      ).map(
        ([called, role]) =>
          [
            called,
            `grant ${role} to $ with inherit false, set false`,
            `is a member of "${role}"`,
          ] as const,
      ),
    ] as const) {
      const { role, password } = await roleOf(inRows, `tall_${called}`);
      const { url } = await databaseOf(inRows, `tall_${called}`, { role, password });
      await admin.query(gives.replaceAll("$", role));
      const single = { ...first, url };
      await refuses(inRows, single, {}, `ADOPT_DATABASE_URL signs in as "${role}", which ${holds}`);
      await refuses(inRows, single, {}, `: ${what}, and nothing in it was read`);
      await opened(await saidOf(url), url);
    }
    // By way of a role between, which holds nothing itself, and lent by another than the first user.
    const { role, password } = await roleOf(inRows, "tall_through");
    const { url } = await databaseOf(inRows, "tall_through", { role, password });
    const lender = await roleOf(inRows, "lender");
    await admin.query(
      `grant ${between.role} to ${lender.role} with admin option; grant ${high.role} to ${between.role}; grant ${between.role} to ${role} granted by ${lender.role}`,
    );
    await refuses(inRows, { ...first, url }, {}, `is a member of "${high.role}", or may be`);
    await opened(await saidOf(url), url);
    // The owner of the control database, where that is another than its role.
    await admin.query(`revoke ${high.role} from ${between.role}`);
    await admin.query(`grant ${between.role} to ${role}`);
    await admin.query(`alter database ${controlDatabase} owner to ${between.role}`);
    await admin.query(`grant connect on database ${controlDatabase} to ${controlRole}`);
    try {
      await refuses(inRows, { ...first, url }, {}, "which holds the deployment's control database");
    } finally {
      await admin.query(`alter database ${controlDatabase} owner to ${controlRole}`);
    }
  }, 180_000);

  it("where a pooler between signs in as another than the address names, who was not looked at", async () => {
    const named = await roleOf(inRows, "named");
    // Any password opens it for the pooler, which has its own: here the two are one.
    const pooler = await pooled(first.url, named.role, owner.role);
    try {
      await refuses(
        inRows,
        { ...first, url: pooler.url },
        {},
        `ADOPT_DATABASE_URL names the role "${named.role}" and signs in as "${owner.role}": give the address of the server itself, and no pooler's`,
      );
    } finally {
      await pooler.close();
    }
  }, 60_000);

  it("where a replication slot reads the database, with the statement that ends it", async (test) => {
    const { admin } = inRows;
    const { rows } = await admin.query<{ level: string }>(
      "select current_setting('wal_level') as level",
    );
    if (rows[0]?.level !== "logical") {
      // A server at another level has none, and takes none.
      test.skip();
    }
    const single = await copyOf("followed");
    const [one, two] = [`console_test_${inRows.run}_a`, `console_test_${inRows.run}_b`];
    for (const slot of [one, two]) {
      await inDatabase(
        inRows,
        single.database,
        `select pg_create_logical_replication_slot('${slot}', 'pgoutput')`,
      );
    }
    const drops = `select pg_drop_replication_slot('${one}'); select pg_drop_replication_slot('${two}');`;
    await refuses(
      inRows,
      single,
      {},
      `2 replication slots read the database "${single.database}", whose reader may not connect once it is a workspace's, and keep the server's log for good: have the server's first user run: ${drops}`,
    );
    // As it is said, and connected to any database.
    await admin.query(drops);
    await adopted(inRows, single, { slug: "followed" });
  }, 120_000);

  it("where the control database's role owns the database already, with nothing of it handed over, whenever that is", async () => {
    const single = await copyOf("ours");
    const to = (role: string) =>
      inRows.admin.query(`alter database ${single.database} owner to ${role}`);
    const words = `the database "${single.database}" is the control database's role's already, with what is in it another's: have the server's first user run: alter database "${single.database}" owner to "${owner.role}"; and run the same words again`;
    await to(inRows.controlRole);
    await refuses(inRows, single, {}, words);
    await to(owner.role);
    // The same once its row is there: no word but the one that finishes it is said, nothing of it
    // is taken away, and the same words finish it.
    const stopped = await adopt(inRows, single, { slug: "ours" }, async (step) => {
      if (step === "role") {
        throw new Error("the process was killed");
      }
    });
    expect(stopped.said).toContain("it stopped at its role: the process was killed");
    await to(inRows.controlRole);
    expect(await adopt(inRows, single, { slug: "ours" })).toEqual({ refused: true, said: words });
    await to(owner.role);
    await adopted(inRows, single, { slug: "ours" });
    await heldApart(inRows, "ours");
    expect(await readOf(inRows, "ours", work)).toEqual(allOf(work));
  }, 180_000);

  it("where the deployment is no place for it: its own host, another's, a name that is taken, a making that is half done", async () => {
    await refuses(
      inRows,
      first,
      { host: "console.example.com" },
      "console.example.com is the deployment's own host (PUBLIC_URL)",
    );
    const there = await inRows.make("there");
    await refuses(
      inRows,
      first,
      { slug: "there" },
      "a workspace is called there already, and it is active",
    );
    await refuses(inRows, first, { host: there.host }, `${there.host} is another workspace's host`);
    // Somebody let in there by hand.
    await inRows.admin.query(`grant connect on database ${there.databaseName} to ${owner.role}`);
    await refuses(
      inRows,
      { ...first, url: inRows.urlOf(there.databaseName, owner.role, owner.password) },
      {},
      `the database "${there.databaseName}" is a workspace's already, there's`,
    );
    await inRows.admin.query(`revoke connect on database ${there.databaseName} from ${owner.role}`);
  }, 120_000);

  it("where the address is not that of a console's database here", async () => {
    await refuses(inRows, { secret: first.secret }, {}, "ADOPT_DATABASE_URL: the address");
    await refuses(inRows, { url: first.url }, {}, "ADOPT_AUTH_SECRET: the AUTH_SECRET");
    await refuses(
      inRows,
      { ...first, url: inRows.urlOf(first.database, owner.role, "another") },
      {},
      "the database of the console could not be reached: the database answered 28P01",
    );
    await refuses(
      inRows,
      { ...first, url: inRows.urlOf(first.database, "nobody_here", "another") },
      {},
      'signs in as "nobody_here", and the control database\'s server has no such role',
    );
    const { controlDatabase } = inRows;
    await inRows.admin.query(`grant connect on database ${controlDatabase} to ${owner.role}`);
    await refuses(
      inRows,
      { ...first, url: inRows.urlOf(controlDatabase, owner.role, owner.password) },
      {},
      `the database "${controlDatabase}" is the deployment's control database`,
    );
    await inRows.admin.query(`revoke connect on database ${controlDatabase} from ${owner.role}`);
    await refuses(
      inRows,
      { ...first, url: inRows.urlOf("postgres", owner.role, owner.password) },
      {},
      'the database "postgres" is one the server keeps for itself',
    );
    const stranger = await roleOf(inRows, "stranger");
    await refuses(
      inRows,
      { ...first, url: inRows.urlOf(first.database, stranger.role, stranger.password) },
      {},
      `signs in as "${stranger.role}", and the database "${first.database}" is "${owner.role}"'s: sign in as that role`,
    );
    const empty = await databaseOf(inRows, "empty", owner);
    await refuses(
      inRows,
      { ...first, url: empty.url },
      {},
      `the database "${empty.database}" holds no console: no board, or no record of its migrations`,
    );
    const never = await databaseOf(inRows, "never", owner);
    await migrateDatabase(never.url);
    await refuses(
      inRows,
      { ...first, url: never.url },
      {},
      "the console was never started on its database",
    );
    // Signed in as the control database's own role, whose rights nothing in it is to be run with.
    const { url: control } = inRows.config.control;
    const own = new URL(control);
    own.pathname = `/console_test_${inRows.run}_owned`;
    await inRows.admin.query(
      `create database console_test_${inRows.run}_owned owner ${inRows.controlRole} template ${first.database}`,
    );
    inRows.dropLater("database", `console_test_${inRows.run}_owned`);
    await refuses(
      inRows,
      { ...first, url: own.href },
      {},
      "ADOPT_DATABASE_URL signs in as the control database's own role, which opens no session in a console's database",
    );
    // At another server the session is not among those of the control database's.
    const session = await openFormer(first.url, { tag: "console-adopt-elsewhere" });
    try {
      const said = { tag: session.tag, database: first.database };
      expect(await atOwnServer(inRows.control, said)).toBe(true);
      expect(await atOwnServer(inRows.control, { ...said, tag: "another" })).toBe(false);
    } finally {
      await session.end();
    }
  }, 120_000);

  it("where the console is at another image's schema, is still running, or holds what no console puts there", async () => {
    const single = await copyOf("amiss");
    const latest = latestMigration();
    const record = "drizzle.__drizzle_migrations";
    await inDatabase(
      inRows,
      single.database,
      `update ${record} set created_at = created_at - 1 where created_at = ${latest?.when}`,
    );
    await refuses(
      inRows,
      single,
      {},
      `the console's schema is behind this image's (${latest?.tag}): run migrate with this image over its database first`,
    );
    await inDatabase(
      inRows,
      single.database,
      `update ${record} set created_at = ${(latest?.when ?? 0) + 1} where created_at = ${(latest?.when ?? 0) - 1}`,
    );
    await refuses(inRows, single, {}, "the console's schema is a later image's than this one");
    await inDatabase(
      inRows,
      single.database,
      `update ${record} set created_at = ${latest?.when} where created_at = ${(latest?.when ?? 0) + 1}`,
    );

    const running = new Client({ connectionString: single.url });
    await running.connect();
    await refuses(
      inRows,
      single,
      {},
      `1 session is open in the database "${single.database}": stop the console first`,
    );
    await running.end();

    await inDatabase(
      inRows,
      single.database,
      "create view public.everybody as select login from people",
      "create publication everything for all tables",
      "create function public.nothing() returns event_trigger language plpgsql as 'begin end'",
      "create event trigger watched on ddl_command_end execute function public.nothing()",
      "create rule told as on insert to tasks do also nothing",
      "alter table people enable row level security",
    );
    await refuses(
      inRows,
      single,
      {},
      `the database "${single.database}" holds what no console puts there, and what would not be taken over with it: "event trigger watched", "publication everything", "routine nothing", "row security on the table people", "rule told" and 1 more: drop that first`,
    );
    await inDatabase(
      inRows,
      single.database,
      "drop view everybody",
      "drop publication everything",
      "drop event trigger watched",
      "drop function nothing()",
      "drop rule told on tasks",
      "alter table people disable row level security",
    );
    const other = await roleOf(inRows, "other");
    await inDatabase(
      inRows,
      single.database,
      "create table public.others (id int)",
      `alter table public.others owner to ${other.role}`,
    );
    await refuses(
      inRows,
      single,
      {},
      `some of what is in the database "${single.database}" is the roles' "${other.role}", which "${owner.role}" does not hold: have the server's first user run: grant "${other.role}" to "${owner.role}" with inherit true;`,
    );
    await inRows.admin.query(`grant ${other.role} to ${owner.role} with inherit true`);
    await adopted(inRows, single, { slug: "mended" });
    await heldApart(inRows, "mended");
  }, 180_000);

  it("where the secret does not open what the console keeps sealed, until what was lost before is said", async () => {
    const single = await copyOf("sealed");
    await refuses(
      inRows,
      { ...single, secret: secretOf() },
      {},
      "ADOPT_AUTH_SECRET opens 0 of the 1 value the console keeps sealed",
    );
    await refuses(
      inRows,
      single,
      { unopened: 1 },
      "ADOPT_AUTH_SECRET opens every one of the 1 value the console keeps sealed",
    );
    await inDatabase(
      inRows,
      single.database,
      "insert into agent_secrets (person_id, name, sealed, set_at) select person_id, 'lost', 'v1.lost', now() from agent_secrets",
    );
    await refuses(
      inRows,
      single,
      {},
      "ADOPT_AUTH_SECRET opens 1 of the 2 values the console keeps sealed. Check that it is the AUTH_SECRET the console ran with, in the same form; where the console also had an AUTH_SECRET_PREVIOUS, run migrate reseal there first. Where the rest were lost before, say so with --unopened 1, and they stay as they are",
    );
    const taken = await adopted(inRows, single, { slug: "sealed", unopened: 1 });
    expect(taken.said).toContain(
      "1 sealed value that opened under no secret before is as it was: whoever set it sets it again",
    );
    expect(await readOf(inRows, "sealed", work)).toEqual(allOf(work));
  }, 120_000);

  it("where its files are not where they will be looked for", async () => {
    const { bucket } = inBucket.config.blobs;
    const store = (prefix: string) =>
      createBucketStore(
        { ...(bucket as NonNullable<typeof bucket>), keyPrefix: prefix },
        { logger, userAgent: "console-test/0" },
      );
    await inBucket.admin.query(
      `grant ${bucketOwner.role} to ${inBucket.controlRole} with inherit true, set false`,
    );
    const { database, url } = await databaseOf(inBucket, "elsewhere", bucketOwner);
    await migrateDatabase(url);
    const secret = secretOf();
    const of = await workOn({ connectionString: url, secret, blobs: store(`${files}before/`) });
    const single = { url, secret };
    await refuses(
      inBucket,
      single,
      { files: `${files}nowhere/` },
      `1 of the 1 file the console names is not in the bucket ${at.bucket} under ${files}nowhere/: a file a run handed in (1). Say where the console's files are with --files, as its S3_KEY_PREFIX had it; where they lie in another bucket, copy it here first, each under that prefix and the rest of its key, as deploy/moving.md says. Only for what was lost before there is --missing 1: it stays lost`,
    );
    await refuses(
      inBucket,
      single,
      { files: "another/" },
      `the console's files lie under another/, outside what the deployment keeps under ${files} (S3_KEY_PREFIX)`,
    );
    // In a deployment that keeps no bucket they would be found by nobody.
    await inRows.admin.query(
      `grant ${bucketOwner.role} to ${inRows.controlRole} with inherit true, set false`,
    );
    await refuses(
      inRows,
      single,
      {},
      "the console keeps files in a bucket, and this deployment has none",
    );
    await inRows.admin.query(`revoke ${bucketOwner.role} from ${inRows.controlRole}`);

    await adopted(inBucket, single, { slug: "elsewhere", files: `${files}before/` });
    expect((await readDatabases(inBucket.control)).has(database)).toBe(false);
    expect((await rowNamed(inBucket, "elsewhere")).blobPrefix).toBe("before/");
    expect(await readOf(inBucket, "elsewhere", of)).toEqual(allOf(of));
    // One place is one workspace's.
    const next = await databaseOf(inBucket, "beside", bucketOwner);
    await migrateDatabase(next.url);
    const beside = secretOf();
    await workOn({ connectionString: next.url, secret: beside, blobs: store(`${files}before/`) });
    await refuses(
      inBucket,
      { url: next.url, secret: beside },
      { files: `${files}before/` },
      `the files of elsewhere lie under ${files}before/: say where the console's own are with --files`,
    );
  }, 240_000);

  it("where any of its files are not in the bucket, the oldest as the newest, by how many they are", async () => {
    const { bucket } = inBucket.config.blobs;
    const prefix = `${files}older/`;
    const blobs = createBucketStore(
      { ...(bucket as NonNullable<typeof bucket>), keyPrefix: prefix },
      { logger, userAgent: "console-test/0" },
    );
    await lend(inBucket, bucketOwner.role);
    const { database, url } = await databaseOf(inBucket, "older", bucketOwner);
    await migrateDatabase(url);
    const single = { url, secret: secretOf() };
    const of = await workOn({ connectionString: url, secret: single.secret, blobs });
    const [handedIn = ""] = await keysUnder(at, prefix);
    const older: { readonly key: string; readonly bytes: Uint8Array }[] = [];
    for (let age = 0; age < 12; age += 1) {
      const bytes = new TextEncoder().encode(`file ${age}`);
      const { sha256 } = await blobs.put(bytes, new Date());
      older.push({ key: `${prefix}${sha256}`, bytes });
      await inDatabase(
        inBucket,
        database,
        "set session_replication_role = replica",
        `insert into comment_files (comment_id, file_name, file_size, content_type, sha256, created_at) values (gen_random_uuid(), 'a.txt', 1, 'text/plain', '${sha256}', now() - interval '${age} days')`,
      );
    }
    const gone = older.slice(6);
    for (const { key } of gone) {
      expect((await sendSigned(at, "DELETE", key)).status).toBe(204);
    }
    const asked = { slug: "older", files: prefix };
    const missing = `6 of the 13 files the console names are not in the bucket ${at.bucket} under ${prefix}: a comment's file (6).`;
    await refuses(inBucket, single, asked, missing);
    // A bucket that does not say what it has is no bucket that has it.
    const elsewhere: Deployment = Object.create(inBucket, {
      configWith: {
        value: (more: Readonly<Record<string, string>>) =>
          inBucket.configWith({ ...more, S3_BUCKET: "no-such-bucket-here" }),
      },
    });
    await refuses(
      elsewhere,
      single,
      asked,
      `which files are in the bucket no-such-bucket-here under ${prefix} was not read: there is no such bucket at the endpoint`,
    );
    // Neither fewer nor more than there are.
    for (const said of [5, 7]) {
      await refuses(inBucket, single, { ...asked, missing: said }, missing);
    }
    // Said once: a run that goes on asks no more, and says what is so at its end.
    const stopped = await adopt(inBucket, single, { ...asked, missing: 6 }, async (step) => {
      if (step === "role") {
        throw new Error("the process was killed");
      }
    });
    expect(stopped.said).toContain("it stopped at its role: the process was killed");
    // Copied to where they are looked for, each under its own key, they are found.
    const [back, ...lost] = gone;
    expect((await sendSigned(at, "PUT", back?.key ?? "", back?.bytes)).status).toBe(200);
    const taken = await adopted(inBucket, single, { slug: "older" });
    expect(taken.said).toContain(
      `${lost.length} of the 13 files the console names are not in the bucket ${at.bucket} under ${prefix}: one copied there under its own key is found from then on`,
    );
    expect(await readOf(inBucket, "older", of)).toEqual(allOf(of));
    expect(await keysUnder(at, prefix)).toContain(handedIn);
  }, 240_000);

  it("where the bucket lacks a file of any one kind it names, by what the file is, until what was lost before is said", async () => {
    const { bucket } = inBucket.config.blobs;
    const prefix = `${files}kinds/`;
    const blobs = createBucketStore(
      { ...(bucket as NonNullable<typeof bucket>), keyPrefix: prefix },
      { logger, userAgent: "console-test/0" },
    );
    await lend(inBucket, bucketOwner.role);
    const { database, url } = await databaseOf(inBucket, "kinds", bucketOwner);
    await migrateDatabase(url);
    const single = { url, secret: secretOf() };
    await workOn({ connectionString: url, secret: single.secret, blobs });
    const month = "2026-11";
    const shelf = { transcript: month };
    const own = createDatabase({ connectionString: url, maxConnections: 1 });
    await ensureMonths(own, [month]).finally(() => own.close());
    // A row of each kind, written alone: what it hangs on is not asked for. The one a run handed
    // in is there by the work above, and any kind that is new has to say here how it is written.
    const text = (value: string) => `'${value}'`;
    const kept = "'a.txt', 1, 'text/plain'";
    const written: Readonly<Record<FileNamed, ((sha256: string) => string) | undefined>> = {
      "a file a run handed in": undefined,
      "a comment's file": (sha256) =>
        `insert into comment_files (comment_id, file_name, file_size, content_type, sha256) values (gen_random_uuid(), ${kept}, ${text(sha256)})`,
      "a decision's file": (sha256) =>
        `insert into decision_files (decision_id, file_name, file_size, content_type, sha256) values (gen_random_uuid(), ${kept}, ${text(sha256)})`,
      "a page's file": (sha256) =>
        `insert into document_files (document_id, file_name, file_size, content_type, sha256, added_by_id) values (gen_random_uuid(), ${kept}, ${text(sha256)}, gen_random_uuid())`,
      "a project's mark": (sha256) =>
        `update projects set icon_sha256 = ${text(sha256)}, icon_content_type = 'image/png'`,
      "a file sent to an agent account": (sha256) =>
        `insert into agent_signal_files (person_id, number, name, size, content_type, sha256) values (gen_random_uuid(), 1, ${kept}, ${text(sha256)})`,
      "a plugin's upload": (sha256) =>
        `insert into plugin_uploads (workspace_id, plugin_key, person_id, file_name, file_size, content_type, sha256, expires_at) values (gen_random_uuid(), 'notes', gen_random_uuid(), ${kept}, ${text(sha256)}, now())`,
      "a plugin's file": (sha256) =>
        `insert into plugin_record_files (workspace_id, plugin_key, record_id, file_name, file_size, content_type, sha256) values (gen_random_uuid(), 'notes', gen_random_uuid(), ${kept}, ${text(sha256)})`,
      "a session's picture": (sha256) =>
        `insert into transcript.files (month, id, session_id, person_id, name, size, content_type, sha256, created_at) values ('${month}', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), ${kept}, ${text(sha256)}, now())`,
      "a session's long text": (sha256) =>
        `insert into transcript.events (month, session_id, n, person_id, kind, at, received_at, text, text_sha256, text_size, data, files) values ('${month}', gen_random_uuid(), 1, gen_random_uuid(), 'assistant', now(), now(), 'a', ${text(sha256)}, 1, '{}', '[]')`,
    };
    const lost = new Map<string, { readonly key: string; readonly bytes: Uint8Array }>();
    const [handedIn = ""] = await keysUnder(at, prefix);
    lost.set("a file a run handed in", {
      key: handedIn,
      bytes: new Uint8Array(await (await sendSigned(at, "GET", handedIn)).arrayBuffer()),
    });
    for (const { what, ...named } of FILES_NAMED) {
      const statement = written[what];
      if (statement !== undefined) {
        const bytes = new TextEncoder().encode(what);
        const { sha256 } = await blobs.put(bytes, new Date(), "month" in named ? shelf : undefined);
        lost.set(what, {
          key: `${prefix}${"month" in named ? `transcript/${month}/` : ""}${sha256}`,
          bytes,
        });
        await inDatabase(
          inBucket,
          database,
          "set session_replication_role = replica",
          statement(sha256),
        );
      }
    }
    expect([...(await keysUnder(at, prefix))].sort()).toEqual(
      [...lost.values()].map((one) => one.key).sort(),
    );

    const asked = { files: prefix };
    for (const [what, { key, bytes }] of lost) {
      expect((await sendSigned(at, "DELETE", key)).status, what).toBe(204);
      await refuses(
        inBucket,
        single,
        asked,
        `1 of the ${lost.size} files the console names is not in the bucket ${at.bucket} under ${prefix}: ${what} (1). Say where`,
      );
      expect((await sendSigned(at, "PUT", key, bytes)).status, what).toBe(200);
    }
    // Not said where they are, they are looked for where the deployment keeps its own: what lies
    // there under the key of one of them is found, whoever put it there, and none of the others.
    const [one = { key: "", bytes: new Uint8Array() }] = lost.values();
    const there = `${files}${one.key.slice(prefix.length)}`;
    expect((await sendSigned(at, "PUT", there, one.bytes)).status).toBe(200);
    await refuses(
      inBucket,
      single,
      {},
      `${lost.size - 1} of the ${lost.size} files the console names are not in`,
    );
    expect((await sendSigned(at, "DELETE", there)).status).toBe(204);
    await refuses(
      inBucket,
      single,
      { ...asked, missing: 1 },
      `every one of the ${lost.size} files the console names is in the bucket`,
    );
    const [gone = { key: "" }] = lost.values();
    await sendSigned(at, "DELETE", gone.key);
    const taken = await adopted(inBucket, single, { slug: "kinds", ...asked, missing: 1 });
    expect(taken.said).toContain(
      `1 of the ${lost.size} files the console names is not in the bucket ${at.bucket} under ${prefix}: one copied there under its own key is found from then on`,
    );
    // Every kind is its own, and goes with it.
    expect(await takenAway(inBucket, "kinds")).toMatchObject({
      refused: false,
      said: expect.stringContaining(`${lost.size - 1} files in the bucket`),
    });
    expect(await keysUnder(at, prefix)).toEqual([]);
  }, 240_000);

  it("where nobody would administer it, it is taken in and says so, and where an agent account alone does, nothing of it", async () => {
    const single = await copyOf("unled");
    await inDatabase(inRows, single.database, "update people set role = 'member'");
    const taken = await adopt(inRows, single, { slug: "unled" });
    expect(taken.said).toContain(
      "nobody administers it: admin grant <login> --workspace unled gives it an administrator",
    );
    // Led by Mira, an agent account, alone (ADR-0180).
    const other = await copyOf("ledby");
    await inDatabase(
      inRows,
      other.database,
      "update people set role = case kind when 'agent' then 'admin' else 'member' end",
    );
    const led = await adopt(inRows, other, { slug: "ledby" });
    expect(led.refused, led.said).toBe(false);
    expect(led.said).not.toContain("administers it");
  }, 240_000);
});
