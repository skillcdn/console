import { randomBytes } from "node:crypto";
import { hasForbiddenCodePoint } from "@skillcdn/console/api";
import { createBucketStore } from "../adapters/bucket.js";
import { createProbe, createSecrets } from "../auth/secrets.js";
import type { WorkspacesConfig } from "../config/config.js";
import { createDatabase, type Database } from "../db/client.js";
import { type OperatorAct, recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  type ControlServer,
  makeWorkspaceRole,
  readControlServer,
  readDatabases,
  readRoles,
  WORKSPACE_DATABASE_NAME,
} from "../db/control/cluster.js";
import {
  holdMakingLock,
  lockedOut,
  MAKING_LOCK_WAIT_MS,
  type MakingLock,
} from "../db/control/making.js";
import {
  atOwnServer,
  type FormerDatabase,
  type FormerSession,
  lendWorkspaceRole,
  lentToControl,
  type OwnerHand,
  openFormer,
  ownedBy,
  ownerHandOf,
  renameDatabase,
  settleDatabase,
  takeDatabase,
  takeWorkspaceRoleBack,
} from "../db/control/takeover.js";
import {
  findWorkspaceRow,
  forgetWorkspaceSecretBefore,
  insertWorkspaceRow,
  listWorkspaceRows,
  markWorkspaceMade,
  newWorkspaceId,
  reviseUnmadeWorkspace,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { latestMigration, migrateDatabase } from "../db/migrate.js";
import { personAdministers } from "../db/queries/admins.js";
import {
  boardName,
  filesKeptElsewhere,
  type KeptFile,
  listEverybody,
  pluginsEnabled,
} from "../db/queries/adoption.js";
import { resealAll } from "../db/queries/reseal.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import type { Logger } from "../logger.js";
import { scramVerifier } from "../plugins/sql.js";
import { runReseal } from "../roles/reseal.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { halfMade } from "./half-made.js";
import {
  drawWorkspaceKeys,
  openDatabasePassword,
  type Random,
  workspaceDatabaseUrl,
} from "./keys.js";
import {
  type Amiss,
  amissLine,
  deploymentAmiss,
  drawWorkspaceName,
  quoted,
  roleAmiss,
  saidNames,
  separationAmiss,
  wordsOf,
  workspaceAmiss,
} from "./provision.js";
import { workspaceConfigOf } from "./unit-config.js";

// A single console that becomes a workspace of a deployment that holds several (ADR-0370):
// `admin workspace adopt`. Its database stays where it is, at the control database's server, and
// is taken over there: everything in it the new workspace's role's, the database the control
// database's role's, as a workspace that was made here is, with nothing left of what anybody was
// granted before. Whoever is in stays in, and is signed in, since what a session and a token are
// kept as is no secret of the deployment's; what is sealed is sealed again, under a secret drawn
// for the workspace, and the secret it came with is forgotten. Everything that can refuse it is
// read before anything is written. A run that stopped at a step is finished by the same words:
// each step brings a thing to what it must be, and where the database stands says how far a run
// before came. Until the last of them it is served to nobody.

/** What the operator asks for, each already read at the edge (`tenancy/admin.ts`). */
export interface AdoptedWorkspace {
  readonly slug: string;
  /** The host its people have reached it at, kept: their sessions are that host's. */
  readonly host: string;
  /** What its board is called; its own name where none is said. */
  readonly name: string | undefined;
  /** What the keys of its files begin with in the bucket, as its `S3_KEY_PREFIX` had it; the deployment's own prefix where it is not said. */
  readonly files: string | undefined;
  /** How many of its sealed values the operator knows to open under no secret there is any longer. */
  readonly unopened: number | undefined;
}

export type AdoptionStep =
  | "row"
  | "role"
  | "objects"
  | "owner"
  | "rights"
  | "name"
  | "schema"
  | "people"
  | "seal"
  | "separation"
  | "made";

export interface AdoptionOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly now: Date;
  /** Random bytes, for the name and the secrets; a test's own where it must know them. */
  readonly random?: Random | undefined;
  /** How long it waits for another making at the deployment to end, before it says so. */
  readonly lockWaitMs?: number | undefined;
  /** Awaited after each step has ended, where a test stops it. */
  readonly afterStep?: ((step: AdoptionStep) => Promise<void>) | undefined;
}

type Answer = { readonly said: string; readonly refused: boolean };

/** What stopped it, with words of its own. */
class Stopped extends Error {}

/** How long a connection to the console's database may take to open. */
const CONNECT_MS = 15_000;

/** How many files of each place are looked for in the bucket before anything is changed. */
const FILES_LOOKED_FOR = 5;

/**
 * Where the console's database stands: its former owner's, with what is in it theirs still
 * (`former`) or the workspace's role's already (`handed`); the control database's role's
 * (`taken`); by its new name (`named`); or not at the server at all.
 */
type Standing = "former" | "handed" | "taken" | "named" | "gone";

/** The most characters a board's name has, as `WORKSPACE_NAME` reads one. */
const NAME_CHARACTERS_AT_MOST = 100;

const counted = (count: number, one: string, more = `${one}s`): string =>
  `${count} ${count === 1 ? one : more}`;

/** `admin workspace adopt <slug> --host <host>`. */
export async function adoptWorkspace(
  options: AdoptionOptions,
  asked: AdoptedWorkspace,
): Promise<Answer> {
  const { config, control, now } = options;
  const waitMs = options.lockWaitMs ?? MAKING_LOCK_WAIT_MS;
  const lock = await holdMakingLock(config.control.url, { ca: config.database.ca, waitMs });
  if ("holder" in lock) {
    await recordOperatorAct(control, {
      act: "workspace adopt",
      outcome: "refused",
      detail: { slug: asked.slug, host: asked.host },
      now,
    });
    return { said: lockedOut(lock, waitMs), refused: true };
  }
  try {
    return await takeIn(options, asked, lock);
  } finally {
    await lock.release();
  }
}

/** Where the database of an adoption that was begun stands, read from the catalogue. */
async function standingOf(
  control: ControlDatabase,
  server: Pick<ControlServer, "user">,
  row: Pick<WorkspaceRow, "databaseName" | "adoptedFrom">,
): Promise<Standing> {
  const databases = await readDatabases(control);
  if (databases.has(row.databaseName)) {
    return "named";
  }
  const former = row.adoptedFrom === null ? undefined : databases.get(row.adoptedFrom);
  if (former === undefined) {
    return "gone";
  }
  if (former.owner === server.user) {
    return "taken";
  }
  return (await ownedBy(control, row.databaseName)) > 0 ? "handed" : "former";
}

/**
 * Whether an adoption that stopped is given up by taking its row and its role away: nothing of
 * the console was touched yet. `begun` where some of it was handed over, and only going on makes
 * it whole; `past` where the database is the workspace's, and is taken away as any other's is.
 */
export async function adoptionStands(
  control: ControlDatabase,
  row: Pick<WorkspaceRow, "databaseName" | "adoptedFrom">,
): Promise<"untouched" | "begun" | "past"> {
  const standing = await standingOf(control, await readControlServer(control), row);
  if (standing === "named") {
    return "past";
  }
  return standing === "taken" || standing === "handed" ? "begun" : "untouched";
}

/** What was found of the console before anything was changed. */
interface Found {
  readonly former: FormerDatabase;
  readonly hand: OwnerHand;
  /** What its board is called; nothing where its row says so already. */
  readonly name: string | undefined;
  /** Where its files lie after the deployment's own prefix; nothing where it keeps none in a bucket. */
  readonly blobPrefix: string | undefined;
  /** What is worth knowing at the end. */
  readonly notes: readonly string[];
}

/** The adoption itself, under the lock of `adoptWorkspace`. */
async function takeIn(
  options: AdoptionOptions,
  asked: AdoptedWorkspace,
  lock: MakingLock,
): Promise<Answer> {
  const { config, control, now } = options;
  const { slug, host } = asked;
  const { databaseUrl: address, secret: carried } = config.control.adopt;
  const random = options.random ?? randomBytes;
  const after = options.afterStep ?? (async () => {});
  const actOf = (
    outcome: OperatorAct["outcome"],
    workspaceId: string | undefined,
    detail: Record<string, unknown> = {},
  ): OperatorAct => ({
    act: "workspace adopt",
    workspaceId,
    outcome,
    detail: { slug, host, ...detail },
    now,
  });
  let row = await findWorkspaceRow(control, { slug });
  const resumed = row !== undefined;
  const refused = async (said: string): Promise<Answer> => {
    await recordOperatorAct(control, actOf("refused", row?.id));
    return { said, refused: true };
  };

  const server = await readControlServer(control);
  const amiss = await deploymentAmiss(options, server, host);
  if (amiss !== undefined) {
    return refused(amiss.said);
  }
  if (row !== undefined && row.state !== "making") {
    return refused(`a workspace is called ${slug} already, and it is ${row.state}`);
  }
  if (row !== undefined && row.adoptedFrom === null) {
    return refused(halfMade(row));
  }

  const stands = row === undefined ? "former" : await standingOf(control, server, row);
  let session: FormerSession | undefined;
  let found: Found | undefined;
  try {
    if (stands === "former" || stands === "handed") {
      if (address === undefined) {
        return await refused(
          "ADOPT_DATABASE_URL: the address of the console's database at the control database's server, signed in as the role that owns it or as a superuser, is read from the environment of this one run, and is not set",
        );
      }
      if (row === undefined && carried === undefined) {
        return await refused(
          "ADOPT_AUTH_SECRET: the AUTH_SECRET the console ran with is read from the environment of this one run, and is not set",
        );
      }
      try {
        session = await openFormer(address, {
          ca: config.database.ca,
          tag: `console-adopt-${randomBytes(8).toString("hex")}`,
        });
        found = await look(options, asked, { server, session, address, row, stands });
      } catch (error) {
        // Nothing was written yet: whatever could not be read refuses it.
        return await refused(error instanceof Stopped ? error.message : wordsOf(error));
      }
    }
    if (row === undefined) {
      if (found?.name === undefined || carried === undefined) {
        throw new Error("a console is taken in only once it was looked at");
      }
      const keys = drawWorkspaceKeys(config, random);
      const id = await newWorkspaceId(control);
      const inserted = await insertWorkspaceRow(control, {
        id,
        slug,
        name: found.name,
        host,
        databaseName: await drawWorkspaceName(control, random),
        databasePasswordSealed: keys.databasePasswordSealed,
        secretSealed: keys.secretSealed,
        blobPrefix: found.blobPrefix ?? `w/${id}/`,
        adopted: {
          from: found.former.name,
          // Never the workspace's own: a secret another console was given, or the deployment
          // itself has, opens what is there until it is sealed again, and is then kept no more.
          secretPreviousSealed: createSecrets(config.auth.secret, config.auth.previousSecret).seal(
            "workspace-secret",
            carried,
          ),
        },
        now,
      });
      if (inserted !== "inserted") {
        return await refused(
          inserted === "slug_taken"
            ? `a workspace is called ${slug} already`
            : `${host} is another workspace's host`,
        );
      }
      row = await findWorkspaceRow(control, { id });
    } else if (row.host !== host || (asked.name !== undefined && row.name !== asked.name)) {
      const revised = await reviseUnmadeWorkspace(control, row.id, {
        name: asked.name ?? row.name,
        host,
      });
      if (revised !== "revised") {
        return await refused(
          revised === "host_taken"
            ? `${host} is another workspace's host`
            : `${slug} was changed meanwhile: run the same words again`,
        );
      }
      row = await findWorkspaceRow(control, { id: row.id });
    }
    if (row === undefined) {
      throw new Error("the workspace's row is gone while its console was being taken in");
    }
    return await takeOver(options, {
      row,
      server,
      stands,
      session,
      found,
      resumed,
      lock,
      after,
      actOf,
    });
  } finally {
    await session?.end();
  }
}

/**
 * Reads everything that can refuse the console, before anything of it or of the deployment is
 * changed: whose database it is and where, that it is a console's of this build, stopped, and
 * nothing else's; that the secret opens what it keeps; and that its files are where they will be
 * looked for. Counts and names are read, and nothing of what anybody wrote.
 */
async function look(
  options: AdoptionOptions,
  asked: AdoptedWorkspace,
  at: {
    readonly server: ControlServer;
    readonly session: FormerSession;
    readonly address: string;
    readonly row: WorkspaceRow | undefined;
    readonly stands: Standing;
  },
): Promise<Found> {
  const { control } = options;
  const { server, session, row } = at;
  const former = await session.read();
  const called = quoted(former.name);
  if (!(await atOwnServer(control, { tag: session.tag, database: former.name }))) {
    throw new Stopped(
      `the database ${called} is not at the control database's server, or is reached through a pooler: a console is taken in where the deployment is. Restore a copy of it there, as deploy/moving.md says, and give the copy's own address`,
    );
  }
  if (former.name === server.database) {
    throw new Stopped(`the database ${called} is the deployment's control database`);
  }
  const rows = await listWorkspaceRows(control);
  const whose = rows.find((one) => one.databaseName === former.name);
  if (whose !== undefined || WORKSPACE_DATABASE_NAME.test(former.name)) {
    throw new Stopped(
      `the database ${called} is a workspace's already${whose === undefined ? "" : `, ${whose.slug}'s`}`,
    );
  }
  if (row !== undefined && row.adoptedFrom !== former.name) {
    throw new Stopped(
      `${row.slug} is half taken in from the database ${quoted(row.adoptedFrom ?? "")}, and ADOPT_DATABASE_URL names ${called}`,
    );
  }
  if (former.servers) {
    throw new Stopped(
      `the database ${called} is one the server keeps for itself, and is not given away: restore a copy of the console into a database of its own, and give that one's address`,
    );
  }
  if (former.user === server.user) {
    throw new Stopped(
      `ADOPT_DATABASE_URL signs in as the control database's own role, which opens no session in a console's database: have the database and what is in it be another role's, and sign in as that one`,
    );
  }
  if (!former.owns) {
    throw new Stopped(
      `ADOPT_DATABASE_URL signs in as ${quoted(former.user)}, and the database ${called} is ${quoted(former.owner)}'s: sign in as that role, or as a superuser`,
    );
  }
  if (!former.board) {
    throw new Stopped(
      `the database ${called} holds no console: no board, or no record of its migrations`,
    );
  }
  // What is the workspace's role's already was read by the run that handed it over, and is the
  // former owner's to read no more.
  const handed = at.stands === "handed";
  const latest = latestMigration();
  const target = latest?.when ?? 0;
  const migratedTo = handed ? target : ((await session.migratedTo()) ?? 0);
  const behind = migratedTo < target;
  // One a run before began on may be behind by now, and is brought on by the step that migrates.
  if (migratedTo > target || (behind && row === undefined)) {
    throw new Stopped(
      behind
        ? `the console's schema is behind this image's (${latest?.tag ?? "none"}): run migrate with this image over its database first, as the single console it still is`
        : `the console's schema is a later image's than this one (${latest?.tag ?? "none"}): move the deployment to that image first`,
    );
  }
  if (former.sessions > 0) {
    throw new Stopped(
      `${counted(former.sessions, "session is", "sessions are")} open in the database ${called}: stop the console first, its api and its worker, and whoever else is in it`,
    );
  }
  if (former.foreign.length > 0) {
    throw new Stopped(
      `the database ${called} holds what no console puts there, and what would not be taken over with it: ${saidNames(former.foreign)}: drop that first`,
    );
  }
  const withheld = former.withheld.filter((role) => role !== row?.databaseName);
  if (withheld.length > 0) {
    throw new Stopped(
      `some of what is in the database ${called} is the roles' ${saidNames(withheld)}, which ${quoted(former.user)} does not hold: sign in as a superuser, or have the server's first user run: ${withheld
        .map((role) => `grant ${quoted(role)} to ${quoted(former.user)} with inherit true;`)
        .join(" ")}`,
    );
  }
  const hand = await ownerHandOf(control, former);
  if (hand === undefined) {
    throw new Stopped(
      `nobody here may make the control database's role the owner of the database ${called}: have the server's first user, or whoever made the role ${quoted(former.owner)}, run: grant ${quoted(former.owner)} to ${quoted(server.user)} with inherit true, set false; and take it back once the workspace answers: revoke ${quoted(former.owner)} from ${quoted(server.user)}`,
    );
  }
  if (handed) {
    return { former, hand, name: undefined, blobPrefix: undefined, notes: [] };
  }
  return { former, hand, ...(await lookAtBoard(options, asked, at.address, row, rows)) };
}

/**
 * The address again, for reading what the console's own queries read: read only, and with the
 * catalogue looked up before anything in the database, whatever was set for its sessions.
 */
function readingAddress(address: string): string {
  const url = new URL(address);
  // Beside what the address says itself, which may be how its server is told which one is meant.
  const own = url.searchParams.get("options");
  url.searchParams.set(
    "options",
    `${own === null ? "" : `${own} `}-c jit=off -c search_path=pg_catalog,public -c default_transaction_read_only=on`,
  );
  return url.href;
}

/** What the board keeps that must still open and be found once it is a workspace. */
async function lookAtBoard(
  { config, logger }: AdoptionOptions,
  asked: AdoptedWorkspace,
  address: string,
  row: WorkspaceRow | undefined,
  rows: readonly WorkspaceRow[],
): Promise<Omit<Found, "former" | "hand">> {
  const notes: string[] = [];
  const { bucket } = config.blobs;
  const database = createDatabase({
    connectionString: readingAddress(address),
    ca: config.database.ca,
    maxConnections: 1,
    connectTimeoutMs: CONNECT_MS,
    applicationName: `${APP_NAME}-admin`,
  });
  try {
    const name = asked.name ?? row?.name ?? (await boardName(database));
    if (name === undefined) {
      throw new Stopped(
        "the console was never started on its database: there is no board in it to take in",
      );
    }
    if (name.length > NAME_CHARACTERS_AT_MOST || hasForbiddenCodePoint(name)) {
      throw new Stopped(
        "the board's name is not one a workspace is called by: say one with --name",
      );
    }
    if (row === undefined) {
      await holdSecret(database, config.control.adopt.secret ?? "", asked.unopened, notes);
    }

    const kept = await filesKeptElsewhere(database, FILES_LOOKED_FOR);
    if (bucket === undefined) {
      if (kept.length > 0) {
        throw new Stopped(
          "the console keeps files in a bucket, and this deployment has none: give it the same one first, with S3_ENDPOINT and S3_BUCKET",
        );
      }
      return { name, blobPrefix: undefined, notes };
    }
    if (row === undefined && asked.files === undefined && kept.length === 0) {
      // Every file is in its rows, where the bucket's store looks last: a place of its own.
      return { name, blobPrefix: undefined, notes };
    }
    const prefix =
      row === undefined
        ? (asked.files ?? bucket.keyPrefix)
        : `${bucket.keyPrefix}${row.blobPrefix}`;
    if (row !== undefined && asked.files !== undefined && asked.files !== prefix) {
      throw new Stopped(
        `${row.slug} is half taken in with its files under ${shown(prefix)}, not under ${shown(asked.files)}`,
      );
    }
    if (!prefix.startsWith(bucket.keyPrefix)) {
      throw new Stopped(
        `the console's files lie under ${shown(prefix)}, outside what the deployment keeps under ${shown(bucket.keyPrefix)} (S3_KEY_PREFIX): copy them there, and say where with --files`,
      );
    }
    const blobPrefix = prefix.slice(bucket.keyPrefix.length);
    const other = rows.find((one) => one.blobPrefix === blobPrefix && one.id !== row?.id);
    if (other !== undefined) {
      throw new Stopped(
        `the files of ${other.slug} lie under ${shown(prefix)}: say where the console's own are with --files, as its S3_KEY_PREFIX had it`,
      );
    }
    const store = createBucketStore(
      { ...bucket, keyPrefix: prefix },
      { logger, userAgent: `${APP_NAME}/${APP_VERSION}` },
    );
    const there = await Promise.all(kept.map((file) => holds(store, file)));
    const missing = there.filter((one) => !one).length;
    if (missing > 0 && missing === kept.length) {
      throw new Stopped(
        `the console's files are not in the bucket ${bucket.bucket} under ${shown(prefix)}: none of the ${kept.length} looked for is. Say where they are with --files, as its S3_KEY_PREFIX had it`,
      );
    }
    if (missing > 0) {
      notes.push(
        `${missing} of the ${kept.length} files looked for are not in the bucket under ${shown(prefix)}: a file copied there under its own key is found from then on`,
      );
    }
    return { name, blobPrefix, notes };
  } finally {
    await database.close();
  }
}

const holds = (store: ReturnType<typeof createBucketStore>, file: KeptFile): Promise<boolean> =>
  store.holds(file.sha256, file.month === undefined ? undefined : { transcript: file.month });

/** A prefix in the bucket as it is said: none is said so. */
const shown = (prefix: string): string => (prefix === "" ? "no prefix" : prefix);

/**
 * Refuses where the secret handed over does not open what the console keeps sealed: values that
 * open under neither secret after an adoption are lost to it. None is opened for anything but
 * the answer whether it opens, and none is written.
 */
async function holdSecret(
  database: Database,
  secret: string,
  known: number | undefined,
  notes: string[],
): Promise<void> {
  const counts = await resealAll(database, createProbe(secret));
  const values = counts.reduce((total, count) => total + count.values, 0);
  const unopened = counts.reduce((total, count) => total + count.unopened, 0);
  if (unopened === (known ?? 0)) {
    if (unopened > 0) {
      notes.push(
        unopened === 1
          ? "1 sealed value that opened under no secret before is as it was: whoever set it sets it again"
          : `${unopened} sealed values that opened under no secret before are as they were: whoever set them sets them again`,
      );
    }
    return;
  }
  throw new Stopped(
    unopened === 0
      ? `ADOPT_AUTH_SECRET opens every one of the ${counted(values, "value")} the console keeps sealed: run the words again without --unopened`
      : `ADOPT_AUTH_SECRET opens ${values - unopened} of the ${counted(values, "value")} the console keeps sealed. Check that it is the AUTH_SECRET the console ran with, in the same form; where the console also had an AUTH_SECRET_PREVIOUS, run migrate reseal there first. Where the rest were lost before, say so with --unopened ${unopened}, and they stay as they are`,
  );
}

/** Every step from the row on, each brought to what it must be, whoever ran it last. */
async function takeOver(
  options: AdoptionOptions,
  at: {
    readonly row: WorkspaceRow;
    readonly server: ControlServer;
    readonly stands: Standing;
    readonly session: FormerSession | undefined;
    readonly found: Found | undefined;
    readonly resumed: boolean;
    readonly lock: MakingLock;
    readonly after: (step: AdoptionStep) => Promise<void>;
    readonly actOf: (
      outcome: OperatorAct["outcome"],
      workspaceId: string | undefined,
      detail?: Record<string, unknown>,
    ) => OperatorAct;
  },
): Promise<Answer> {
  const { config, control, logger, now } = options;
  const { row, server, stands, session, found, after, actOf } = at;
  const { slug, databaseName: name, adoptedFrom } = row;
  const connections = config.control.connectionLimit;
  const notes = [...(found?.notes ?? [])];
  const stop = (amiss: readonly (Amiss | string)[]): void => {
    if (amiss.length > 0) {
      throw new Stopped(
        amiss.map((one) => (typeof one === "string" ? one : amissLine(one))).join("; "),
      );
    }
  };
  let step: AdoptionStep = "row";
  try {
    const password = openDatabasePassword(config, row);
    if (password === undefined || adoptedFrom === null) {
      throw new Stopped(
        "what the control database keeps of its role's password does not open under the deployment's secret",
      );
    }
    if (stands === "gone") {
      throw new Stopped(
        `neither the database ${quoted(adoptedFrom)} it came with nor one of its own is at the server`,
      );
    }
    await after("row");

    step = "role";
    await makeWorkspaceRole(control, { name, verifier: scramVerifier(password), connections });
    // A run before may have stopped while it was lent to the console's.
    await takeWorkspaceRoleBack(control, name);
    stop(roleAmiss((await readRoles(control, [name])).get(name), connections));
    await after("role");

    if (stands === "former" || stands === "handed") {
      if (session === undefined || found === undefined) {
        throw new Error("a console's database is handed over by a session of its owner");
      }
      const { former, hand } = found;
      step = "objects";
      if (!former.superuser) {
        await lendWorkspaceRole(control, name, former.user);
      }
      let left: readonly string[];
      try {
        left = await session.handOver(name);
      } catch (error) {
        // What stopped it is what is said; a role still lent is taken back by the next run.
        await takeWorkspaceRoleBack(control, name).catch(() => {});
        throw error;
      }
      await takeWorkspaceRoleBack(control, name);
      stop(left);
      await after("objects");

      step = "owner";
      if (hand === "control") {
        await takeDatabase(control, former);
      } else {
        await session.giveDatabase(former.name, server.user, hand);
      }
      if ((await readDatabases(control)).get(former.name)?.owner !== server.user) {
        throw new Stopped("its database is still its former owner's");
      }
      await after("owner");
      // Its last session: a database is given its name only while nobody is in it.
      await session.end();
    }

    if (stands !== "named") {
      step = "rights";
      stop(await settleDatabase(control, { database: adoptedFrom, role: name }));
      await after("rights");
      step = "name";
      await renameDatabase(control, adoptedFrom, name);
      await after("name");
    }
    stop(await workspaceAmiss(control, server, name, connections));

    // From here on everything is done as the workspace's own role, which is how every process
    // will reach it: that it signs in, and may change its schema, is proved by doing it.
    step = "schema";
    const url = workspaceDatabaseUrl(config.control.url, name, password);
    const { latest } = await migrateDatabase(url, { ca: config.database.ca });
    await after("schema");

    step = "people";
    // As a making does: a run whose machine slept through the migrations may have lost its lock.
    if (!(await at.lock.held())) {
      throw new Stopped(
        "its connection to the control database was lost, and another run may be taking it in",
      );
    }
    const database = createDatabase({
      connectionString: url,
      ca: config.database.ca,
      maxConnections: 1,
      connectTimeoutMs: CONNECT_MS,
      applicationName: `${APP_NAME}-admin`,
    });
    let listed: number;
    try {
      const board = await ensureWorkspace(database, { name: row.name, now, rename: true });
      listed = await listEverybody(database);
      if (!(await personAdministers(database, board.id))) {
        notes.push(
          `no person administers it: admin grant <login> --workspace ${slug} gives it an administrator`,
        );
      }
      if (await pluginsEnabled(database)) {
        notes.push(
          "its plugins do not run where a deployment holds several workspaces: what they keep stays in its database",
        );
      }
    } finally {
      await database.close();
    }
    await after("people");

    step = "seal";
    if (row.secretPreviousSealed !== null) {
      const unit = workspaceConfigOf(config, row);
      if (unit === undefined) {
        throw new Stopped(
          "what the control database keeps of its secrets does not open under the deployment's secret",
        );
      }
      const { left } = await runReseal(unit, logger.child({ slug }));
      if (left > 0) {
        throw new Stopped(
          `${counted(left, "value")} changed while ${left === 1 ? "it was" : "they were"} sealed again: somebody is in its database`,
        );
      }
      if (!(await forgetWorkspaceSecretBefore(control, row.id, row.secretPreviousSealed))) {
        throw new Stopped("another run changed it meanwhile");
      }
    }
    await after("seal");

    step = "separation";
    stop(await separationAmiss(control, server, name, connections));
    await after("separation");

    step = "made";
    const marked = await markWorkspaceMade(
      control,
      row.id,
      { schemaVersion: latest, now },
      actOf("done", row.id, { resumed: at.resumed, listed }),
    );
    if (marked !== "made") {
      throw new Stopped(
        marked === "off_target"
          ? "a rollout to another version began while it was being taken in: the image that rolls out finishes it"
          : "another run finished it, or took it away, meanwhile",
      );
    }
    await after("made");
    const lent = await lentToControl(control);
    if (lent.length > 0) {
      notes.push(
        `the control database's role still holds what ${saidNames(lent)} ${lent.length === 1 ? "holds" : "hold"}: have whoever lent it take it back: ${lent.map((role) => `revoke ${quoted(role)} from ${quoted(server.user)};`).join(" ")}`,
      );
    }
    const idle = found === undefined ? [] : idleRoles(found.former);
    if (idle.length > 0) {
      notes.push(
        `${idle.length === 1 ? "the role" : "the roles"} ${saidNames(idle)} ${idle.length === 1 ? "owns" : "own"} nothing in it any longer: drop ${idle.length === 1 ? "it" : "them"} where nothing else is ${idle.length === 1 ? "its" : "theirs"}`,
      );
    }
    return {
      said: [
        `${slug} is taken in, and answers at ${row.host}: its database ${quoted(adoptedFrom)} is ${name} from now on, its role's and nobody else's; whoever was signed in stays so${
          listed === 0
            ? ""
            : `, and ${counted(listed, "person", "people")} the organization or a domain had let in ${listed === 1 ? "is" : "are"} listed`
        }; what it keeps sealed opens under a secret of its own, and the one it came with is kept no more`,
        ...(notes.length === 0 ? [] : ["to know:", ...notes.map((note) => `  ${note}`)]),
      ].join("\n"),
      refused: false,
    };
  } catch (error) {
    // One that is served is said so, whatever failed after its row said it.
    const standing = await findWorkspaceRow(control, { id: row.id }).catch(() => undefined);
    if (standing?.state === "active") {
      return { said: `${slug} is taken in, and answers at ${row.host}`, refused: false };
    }
    const why = error instanceof Stopped ? error.message : wordsOf(error);
    await recordOperatorAct(control, actOf("failed", row.id, { step, said: why }));
    const untouched =
      stands !== "gone" &&
      (await adoptionStands(control, row).catch(() => undefined)) === "untouched";
    return {
      said: `${slug} is half taken in, and served to nobody: it stopped at its ${step}: ${why}. Run the same words again once that is mended${
        untouched
          ? `; until then the console's database is as it was, and admin workspace delete ${slug} --confirm ${slug} gives the adoption up and leaves it so`
          : ""
      }`,
      refused: true,
    };
  }
}

/** The roles that owned the console and are nobody's now: never a superuser the operator signs in with. */
const idleRoles = (former: FormerDatabase): string[] =>
  [...new Set([former.owner, ...former.others])].filter(
    (role) => !(former.superuser && role === former.user),
  );
