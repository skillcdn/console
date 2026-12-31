import { randomBytes } from "node:crypto";
import { hasForbiddenCodePoint } from "@skillcdn/console/api";
import { createBucketStore } from "../adapters/bucket.js";
import { createProbe, createSecrets } from "../auth/secrets.js";
import type { WorkspacesConfig } from "../config/config.js";
import { CONNECT_MS, createDatabase, type Database } from "../db/client.js";
import { type OperatorAct, recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  type ControlServer,
  makeWorkspaceRole,
  plainly,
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
  databaseNamedIn,
  type FormerDatabase,
  type FormerSession,
  type FormerSigner,
  lendWorkspaceRole,
  lentToControl,
  mayTakeFrom,
  openFormer,
  ownedBy,
  type PoweredRole,
  readSigner,
  renameDatabase,
  roleNamedIn,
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
import { anybodyAdministers } from "../db/queries/administering.js";
import {
  boardName,
  listEverybody,
  pluginsEnabled,
  settleBoardName,
  stillNamed,
} from "../db/queries/adoption.js";
import { type FilesCounted, filesElsewhere } from "../db/queries/kept-files.js";
import { resealAll } from "../db/queries/reseal.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import type { Logger } from "../logger.js";
import { scramVerifier } from "../plugins/sql.js";
import { BlobStoreError } from "../ports/blob-store.js";
import { runReseal } from "../roles/reseal.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { halfMade } from "./half-made.js";
import {
  drawWorkspaceKeys,
  openDatabasePassword,
  openWorkspaceKeys,
  type Random,
  workspaceDatabaseUrl,
} from "./keys.js";
import {
  type Amiss,
  amissLine,
  deploymentAmiss,
  drawWorkspaceName,
  quoted,
  revoked,
  roleAmiss,
  saidNames,
  separationAmiss,
  wordsAtTheDoor,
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
//
// What was left in the database may run for whoever opens a session there, so nobody does who
// may do more than the console's own plain role: an address that signs in as more is refused
// before anything signs in with it.

/** What the operator asks for, each already read at the edge (`tenancy/admin.ts`). */
export interface AdoptedWorkspace {
  readonly slug: string;
  /** The host its people have reached it at, kept: their sessions are that host's. */
  readonly host: string;
  /** What its board is called; its own name where none is said, or where this is the one it was configured with and an administrator named it since. */
  readonly name: string | undefined;
  /** What the keys of its files begin with in the bucket, as its `S3_KEY_PREFIX` had it; the deployment's own prefix where it is not said. */
  readonly files: string | undefined;
  /** How many of its sealed values the operator knows to open under no secret there is any longer. */
  readonly unopened: number | undefined;
  /** How many of the files it names were lost before, where any were. */
  readonly missing: number | undefined;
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

/** How long one reading of what the board keeps may take: every row that names a file is read. */
const LOOK_MS = 600_000;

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
  const { config } = options;
  const waitMs = options.lockWaitMs ?? MAKING_LOCK_WAIT_MS;
  const lock = await holdMakingLock(config.control.url, { ca: config.database.ca, waitMs });
  if ("holder" in lock) {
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
  // What is in it is handed over in one act, before the database is: where none of it is the
  // workspace's, the database was made the control database's role's by somebody's own hand.
  if ((await ownedBy(control, row.databaseName)) === 0) {
    return "former";
  }
  return former.owner === server.user ? "taken" : "handed";
}

/**
 * Whether an adoption that stopped is given up by taking its row and its role away: nothing of
 * the console was touched yet. `begun` where some of it was handed over, and only going on makes
 * it whole; `past` where the database is the workspace's, and is taken away as any other's is;
 * `gone` where neither is at the server any longer, and there is nothing to go on with.
 */
export async function adoptionStands(
  control: ControlDatabase,
  row: Pick<WorkspaceRow, "databaseName" | "adoptedFrom">,
): Promise<"untouched" | "begun" | "past" | "gone"> {
  const standing = await standingOf(control, await readControlServer(control), row);
  if (standing === "named") {
    return "past";
  }
  if (standing === "gone") {
    return "gone";
  }
  return standing === "taken" || standing === "handed" ? "begun" : "untouched";
}

/**
 * Refuses a database that another workspace is half taken in from: it is that one's to finish,
 * whatever a run before left of it, and by no other name. One that has its new name already left
 * the old one free for whatever stands under it now, and is what is meant where nothing does.
 */
async function holdFree(
  control: ControlDatabase,
  database: string,
  row: WorkspaceRow | undefined,
): Promise<void> {
  const [rows, databases] = [await listWorkspaceRows(control), await readDatabases(control)];
  const other = rows.find(
    (one) =>
      one.id !== row?.id &&
      one.state === "making" &&
      one.adoptedFrom === database &&
      !(databases.has(one.databaseName) && databases.has(database)),
  );
  if (other === undefined) {
    return;
  }
  const untouched = (await adoptionStands(control, other)) === "untouched";
  throw new Stopped(
    `the database ${quoted(database)} is being taken in under another name: ${halfMade(other)}${
      untouched
        ? `, or give it up with admin workspace delete ${other.slug} --confirm ${other.slug}, which leaves the console as it was`
        : ""
    }`,
  );
}

/** What was found of the console before anything was changed. */
interface Found {
  readonly former: FormerDatabase;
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
  // The secret the run before was given, for as long as anything is sealed under it.
  const kept = row === undefined ? undefined : openWorkspaceKeys(config, row)?.previousSecret;
  const another = carried !== undefined && carried !== kept ? carried : undefined;
  if (
    another !== undefined &&
    kept !== undefined &&
    (stands === "handed" || stands === "taken" || stands === "named")
  ) {
    return refused(
      `ADOPT_AUTH_SECRET is another than the one ${slug} was handed over with, which can be changed no more. Say that one, in the same form, or leave the line out. Where that one was wrong, what this one opens is kept only by going back to the backup (deploy/moving.md)`,
    );
  }
  const sealing = (secret: string): string =>
    createSecrets(config.auth.secret, config.auth.previousSecret).seal("workspace-secret", secret);
  let session: FormerSession | undefined;
  let found: Found | undefined;
  try {
    if (stands === "former" || stands === "handed") {
      if (address === undefined) {
        return await refused(
          "ADOPT_DATABASE_URL: the address of the console's database at the control database's server, signed in as the plain role that owns it, is read from the environment of this one run, and is not set",
        );
      }
      if (row === undefined && carried === undefined) {
        return await refused(
          "ADOPT_AUTH_SECRET: the AUTH_SECRET the console ran with is read from the environment of this one run, and is not set",
        );
      }
      try {
        // Asked of its name first: the role it was may open it no longer, once a run got that far.
        await holdFree(control, databaseNamedIn(address), row);
        // Before the address is used at all: signing in is enough for what was left there to run.
        await holdPlain(control, server, roleNamedIn(address), row);
        session = await openFormer(address, {
          ca: config.database.ca,
          tag: `console-adopt-${randomBytes(8).toString("hex")}`,
        });
        found = await look(options, asked, {
          server,
          session,
          address,
          row,
          stands,
          secret: carried ?? kept,
        });
      } catch (error) {
        // Nothing was written yet: whatever could not be read refuses it.
        return await refused(
          error instanceof Stopped
            ? error.message
            : await wordsAtTheDoor(
                control,
                [decodeURIComponent(new URL(address).pathname.slice(1))],
                error,
              ),
        );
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
          secretPreviousSealed: sealing(carried),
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
    } else if (
      row.host !== host ||
      (asked.name !== undefined && row.name !== asked.name) ||
      (stands === "former" && another !== undefined)
    ) {
      const revised = await reviseUnmadeWorkspace(control, row.id, {
        name: asked.name ?? row.name,
        host,
        // The one that was held to every value just now, in place of the one a run before was given.
        secretPreviousSealed:
          stands === "former" && another !== undefined ? sealing(another) : undefined,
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
    await lock.isAt(row.id);
    return await takeOver(options, {
      row,
      server,
      stands,
      session,
      found,
      resumed,
      unopened: asked.unopened ?? 0,
      lock,
      after,
      actOf,
    });
  } finally {
    await session?.end();
  }
}

/** What a console's own role never needs, and whoever may open a session in its database never has. */
const powersOf = (role: PoweredRole): string[] =>
  [
    role.superuser ? "is a superuser" : undefined,
    role.createrole ? "may make roles" : undefined,
    role.bypassrls ? "passes row security" : undefined,
    role.replication ? "may replicate the server" : undefined,
  ].filter((one) => one !== undefined);

/**
 * Why a session of whoever signed in opens nothing in the console's database, or nothing where
 * they are a plain role: what was left in it may run for them, with every right they hold or may
 * give themselves. `own` is the workspace's role this adoption made, lent for as long as it runs.
 */
function beyondPlain(signer: FormerSigner, own: string | undefined): string | undefined {
  const { role, memberOf, given } = signer;
  const as = `ADOPT_DATABASE_URL signs in as ${quoted(role.name)}`;
  const why =
    "what was left in the console's database would run with all of that, and nothing in it was read";
  if (role.superuser) {
    return `${as}, which is a superuser: ${why}. Sign in as the plain role that owns the database; where a superuser does, restore a copy of it as deploy/moving.md says under "A copy under a plain role", and give the copy's address`;
  }
  const others = memberOf.filter(
    (one) =>
      one.name !== own &&
      (powersOf(one).length > 0 ||
        ANY_WORKSPACES_ROLE.test(one.name) ||
        // What the owner of a database is in it by itself is no membership anybody gave.
        (one.name.startsWith("pg_") && one.name !== "pg_database_owner")),
  );
  const powers = powersOf(role);
  // Only what it holds is named: a server's first user may not name every power, even to take it.
  const without = [
    role.createrole ? "nocreaterole" : undefined,
    role.bypassrls ? "nobypassrls" : undefined,
    role.replication ? "noreplication" : undefined,
  ].filter((one) => one !== undefined);
  if (powers.length === 0 && others.length === 0) {
    return undefined;
  }
  const names = others.map((one) => one.name);
  const said = [
    ...powers,
    ...(names.length === 0 ? [] : [`is a member of ${saidNames(names)}, or may be`]),
  ].join(", ");
  // One that is reached through another role is no membership of its own to take from it.
  const ways = given.filter(({ leadsTo }) => leadsTo.some((one) => names.includes(one)));
  const mend = [
    ...(powers.length === 0 ? [] : [`alter role ${quoted(role.name)} ${without.join(" ")}`]),
    ...(ways.length === 0 ? [] : [revoked(ways)]),
  ].join("; ");
  return `${as}, which ${said}: ${why}. Have the server's first user run: ${mend}; or restore a copy of it under a plain role of its own, as deploy/moving.md says under "A copy under a plain role", and give the copy's address`;
}

/** Refuses an address that signs in as more than a plain role, read at the control database's server. */
async function holdPlain(
  control: ControlDatabase,
  server: ControlServer,
  named: string,
  row: WorkspaceRow | undefined,
): Promise<void> {
  if (named === server.user) {
    throw new Stopped(
      "ADOPT_DATABASE_URL signs in as the control database's own role, which opens no session in a console's database: have the database and what is in it be another role's, a plain one, and sign in as that one",
    );
  }
  const signer = await readSigner(control, named);
  if (signer === undefined) {
    throw new Stopped(
      `ADOPT_DATABASE_URL signs in as ${quoted(named)}, and the control database's server has no such role: a console is taken in where the deployment is. Restore a copy of it there, as deploy/moving.md says, and give the copy's own address`,
    );
  }
  const beyond = beyondPlain(signer, row?.databaseName);
  if (beyond !== undefined) {
    throw new Stopped(beyond);
  }
  const keeps = (await readDatabases(control)).get(server.database)?.owner;
  if ([signer.role, ...signer.memberOf].some((one) => one.name === keeps)) {
    throw new Stopped(
      `ADOPT_DATABASE_URL signs in as ${quoted(named)}, which holds the deployment's control database: what was left in the console's database would run with that, and nothing in it was read. Restore a copy of it under a plain role of its own, as deploy/moving.md says under "A copy under a plain role", and give the copy's address`,
    );
  }
}

/** The role of any workspace, or one made for a part of it. */
const ANY_WORKSPACES_ROLE = /^cw_[0-9a-f]{16}/;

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
    /** What its values are sealed under: as it was handed over now, or as the run before was given it. */
    readonly secret: string | undefined;
  },
): Promise<Found> {
  const { control } = options;
  const { server, session, row } = at;
  const { role, database } = await session.where();
  const called = quoted(database);
  if (!(await atOwnServer(control, { tag: session.tag, database }))) {
    throw new Stopped(
      `the database ${called} is not at the control database's server, or is reached through a pooler: a console is taken in where the deployment is. Restore a copy of it there, as deploy/moving.md says, and give the copy's own address`,
    );
  }
  if (role !== roleNamedIn(at.address)) {
    throw new Stopped(
      `ADOPT_DATABASE_URL names the role ${quoted(roleNamedIn(at.address))} and signs in as ${quoted(role)}: give the address of the server itself, and no pooler's`,
    );
  }
  const former = await session.read();
  if (former.name === server.database) {
    throw new Stopped(`the database ${called} is the deployment's control database`);
  }
  if (former.name !== databaseNamedIn(at.address)) {
    await holdFree(control, former.name, row);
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
  if (former.owner === server.user) {
    // No console's is, and one that is half taken in is only once what is in it was handed over.
    throw new Stopped(
      `the database ${called} is the control database's role's already, with what is in it another's: have the server's first user run: alter database ${called} owner to ${quoted(former.user)}; and run the same words again`,
    );
  }
  if (!former.owns) {
    throw new Stopped(
      `ADOPT_DATABASE_URL signs in as ${quoted(former.user)}, and the database ${called} is ${quoted(former.owner)}'s: sign in as that role`,
    );
  }
  if (!former.board) {
    throw new Stopped(
      `the database ${called} holds no console: no board, or no record of its migrations`,
    );
  }
  // Before any table of it is read: what is said here would run as one is.
  if (former.foreign.length > 0) {
    throw new Stopped(
      `the database ${called} holds what no console puts there, and what would not be taken over with it: ${saidNames(former.foreign)}: drop that first`,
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
  if (former.slots.length > 0) {
    throw new Stopped(
      `${counted(former.slots.length, "replication slot reads", "replication slots read")} the database ${called}, whose reader may not connect once it is a workspace's, and ${former.slots.length === 1 ? "keeps" : "keep"} the server's log for good: have the server's first user run: ${former.slots.map((slot) => `select pg_drop_replication_slot('${slot}');`).join(" ")}`,
    );
  }
  if (former.sessions > 0) {
    throw new Stopped(
      `${counted(former.sessions, "session is", "sessions are")} open in the database ${called}: stop the console first, its api, its worker and its runner, and whoever else is in it`,
    );
  }
  const withheld = former.withheld.filter((role) => role !== row?.databaseName);
  if (withheld.length > 0) {
    throw new Stopped(
      `some of what is in the database ${called} is the roles' ${saidNames(withheld)}, which ${quoted(former.user)} does not hold: have the server's first user run: ${withheld
        .map((role) => `grant ${quoted(role)} to ${quoted(former.user)} with inherit true;`)
        .join(" ")}`,
    );
  }
  if (!(await mayTakeFrom(control, former.owner))) {
    throw new Stopped(
      `nobody here may make the control database's role the owner of the database ${called}: have the server's first user, or whoever made the role ${quoted(former.owner)}, run: grant ${quoted(former.owner)} to ${quoted(server.user)} with inherit true, set false; and take it back once the workspace answers: revoke ${quoted(former.owner)} from ${quoted(server.user)}`,
    );
  }
  if (handed) {
    return { former, name: undefined, blobPrefix: undefined, notes: [] };
  }
  return { former, ...(await lookAtBoard(options, asked, at, rows)) };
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

/** Refuses a name that is not one a workspace has: the board's is whatever its database says. */
function holdName(name: string): void {
  if (name.length > NAME_CHARACTERS_AT_MOST || hasForbiddenCodePoint(name, "line")) {
    throw new Stopped(
      "the board's name is not one a workspace is called by: say another with --name",
    );
  }
}

/** What the board keeps that must still open and be found once it is a workspace. */
async function lookAtBoard(
  { config, logger }: AdoptionOptions,
  asked: AdoptedWorkspace,
  { address, row, secret }: Pick<Parameters<typeof look>[2], "address" | "row" | "secret">,
  rows: readonly WorkspaceRow[],
): Promise<Omit<Found, "former">> {
  const notes: string[] = [];
  const { bucket } = config.blobs;
  const database = createDatabase({
    connectionString: readingAddress(address),
    ca: config.database.ca,
    maxConnections: 1,
    connectTimeoutMs: CONNECT_MS,
    statementTimeoutMs: LOOK_MS,
    applicationName: `${APP_NAME}-admin`,
  });
  try {
    const name = asked.name ?? row?.name ?? (await boardName(database));
    if (name === undefined) {
      throw new Stopped(
        "the console was never started on its database: there is no board in it to take in",
      );
    }
    holdName(name);
    // Each time, for as long as the console is its former owner's: it may have run on since, and
    // turned its secret. One the control database cannot open is said as the taking over begins.
    if (secret !== undefined) {
      const given = config.control.adopt.secret !== undefined;
      await holdSecret(database, secret, asked.unopened, given ? undefined : row?.slug);
    }

    const named = await filesElsewhere(database);
    if (bucket === undefined) {
      if (named.files > 0) {
        throw new Stopped(
          "the console keeps files in a bucket, and this deployment has none: give it the same one first, with S3_ENDPOINT and S3_BUCKET",
        );
      }
      return { name, blobPrefix: undefined, notes };
    }
    if (row === undefined && asked.files === undefined && named.files === 0) {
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
    const where = `${bucket.bucket} under ${shown(prefix)}`;
    const missing = await named.missingOf(store.files()).catch((error: unknown) => {
      throw error instanceof BlobStoreError
        ? new Stopped(`which files are in the bucket ${where} was not read: ${error.message}`)
        : error;
    });
    // Answered for as it began, where it is gone on with.
    holdFiles(named, missing, {
      where,
      known: row === undefined ? (asked.missing ?? 0) : undefined,
      notes,
    });
    return { name, blobPrefix, notes };
  } finally {
    await database.close();
  }
}

/**
 * Refuses where a file the console names is not where it will be looked for, by how many and by
 * what they are: one that is found nowhere after an adoption is lost to the workspace without a
 * word. How many were lost before is said by whoever runs it, and is not asked again where a run
 * goes on.
 */
function holdFiles(
  named: FilesCounted,
  missing: FilesCounted,
  at: { readonly where: string; readonly known: number | undefined; readonly notes: string[] },
): void {
  const of = `of the ${counted(named.files, "file")} the console names`;
  if (at.known !== undefined && missing.files !== at.known) {
    if (missing.files === 0) {
      throw new Stopped(
        `every one ${of} is in the bucket ${at.where}: run the words again without --missing`,
      );
    }
    const kinds = [...missing.kinds].map(([what, files]) => `${what} (${files})`).join(", ");
    const [are, these] = missing.files === 1 ? ["is", "it"] : ["are", "them"];
    throw new Stopped(
      `${missing.files} ${of} ${are} not in the bucket ${at.where}: ${kinds}. Say where the console's files are with --files, as its S3_KEY_PREFIX had it; where they lie in another bucket, copy ${these} here first, each under that prefix and the rest of its key, as deploy/moving.md says. Only for what was lost before there is --missing ${missing.files}: it stays lost`,
    );
  }
  if (missing.files > 0) {
    at.notes.push(
      `${missing.files} ${of} ${missing.files === 1 ? "is" : "are"} not in the bucket ${at.where}: one copied there under its own key is found from then on`,
    );
  }
}

/** A prefix in the bucket as it is said: none is said so. */
export const shown = (prefix: string): string => (prefix === "" ? "no prefix" : prefix);

/** How many values a database keeps sealed, and how many of them a secret does not open. None is opened for anything but that, and none is written. */
async function countSealed(
  database: Database,
  secret: string,
): Promise<{ readonly values: number; readonly unopened: number }> {
  const counts = await resealAll(database, createProbe(secret));
  return {
    values: counts.reduce((total, count) => total + count.values, 0),
    unopened: counts.reduce((total, count) => total + count.unopened, 0),
  };
}

/**
 * Refuses where the secret does not open what the console keeps sealed: values that open under
 * neither secret after an adoption are lost to it. It is the one handed over now, or, where
 * none was, the one the adoption of `begun` was given by a run before.
 */
async function holdSecret(
  database: Database,
  secret: string,
  known: number | undefined,
  begun: string | undefined,
): Promise<void> {
  const { values, unopened } = await countSealed(database, secret);
  if (unopened === (known ?? 0)) {
    return;
  }
  const which = begun === undefined ? "ADOPT_AUTH_SECRET" : `the secret ${begun} was begun with`;
  const mend =
    begun === undefined
      ? "Check that it is the AUTH_SECRET the console ran with, in the same form"
      : "Where the console was given another since, say that one with ADOPT_AUTH_SECRET";
  throw new Stopped(
    unopened === 0
      ? `${which} opens every one of the ${counted(values, "value")} the console keeps sealed: run the words again without --unopened`
      : `${which} opens ${values - unopened} of the ${counted(values, "value")} the console keeps sealed. ${mend}; where the console also had an AUTH_SECRET_PREVIOUS, run migrate reseal there first. Where the rest were lost before, say so with --unopened ${unopened}, and they stay as they are`,
  );
}

/** What is said at the end of the sealed values that open under no secret there is, of which `known` were said to be lost. */
const lostLine = (unopened: number, known: number): string => {
  const set = unopened === 1 ? "whoever set it sets it again" : "whoever set them sets them again";
  if (unopened <= known) {
    return unopened === 1
      ? `1 sealed value that opened under no secret before is as it was: ${set}`
      : `${unopened} sealed values that opened under no secret before are as they were: ${set}`;
  }
  return `${counted(unopened, "sealed value opens", "sealed values open")} under no secret there is, ${unopened - known} more than this run was told: ${set}`;
};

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
    /** How many sealed values were said to be lost before. */
    readonly unopened: number;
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
        amiss.map((one) => (typeof one === "string" ? plainly(one) : amissLine(one))).join("; "),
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
        `neither the database ${quoted(adoptedFrom)} it came with nor one of its own is at the server: where neither comes back, admin workspace delete ${slug} --confirm ${slug} gives the adoption up`,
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
      const { former } = found;
      step = "objects";
      await lendWorkspaceRole(control, name, former.user);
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
      await takeDatabase(control, former);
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
    const asItself = () =>
      createDatabase({
        connectionString: url,
        ca: config.database.ca,
        maxConnections: 1,
        connectTimeoutMs: CONNECT_MS,
        applicationName: `${APP_NAME}-admin`,
      });
    const database = asItself();
    let listed: number;
    let named: Awaited<ReturnType<typeof stillNamed>>;
    try {
      named = await stillNamed(database);
      const board = await ensureWorkspace(database, { name: row.name, now, rename: false });
      // The one name the deployment and the board both have of it: an administrator's change of
      // it later is of the one they read, and is refused where the two are not the same.
      const called = await settleBoardName(database, row.name, now);
      if (called !== row.name) {
        holdName(called);
        const { id, host } = row;
        if ((await reviseUnmadeWorkspace(control, id, { name: called, host })) !== "revised") {
          throw new Stopped("another run changed it meanwhile");
        }
        notes.push(
          `it is called ${quoted(called)}, as an administrator of it named it, and not ${quoted(row.name)}, as it was configured before`,
        );
      }
      listed = await listEverybody(database);
      if (!(await anybodyAdministers(database, board.id))) {
        notes.push(
          `nobody administers it: admin grant <login> --workspace ${slug} gives it an administrator`,
        );
      }
      if (await pluginsEnabled(database)) {
        notes.push(
          "its plugins go on where the deployment's PLUGINS_DIR has them: what they keep stays in its database either way",
        );
      }
    } finally {
      await database.close();
    }
    await after("people");

    step = "seal";
    const unit = workspaceConfigOf(config, row);
    if (unit?.auth === undefined) {
      throw new Stopped(
        "what the control database keeps of its secrets does not open under the deployment's secret",
      );
    }
    if (row.secretPreviousSealed !== null) {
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
    // Asked of the values themselves, by a run that finds them sealed again too: what opens under
    // the workspace's own secret is all that is not lost.
    const sealed = asItself();
    const { unopened } = await countSealed(sealed, unit.auth.secret).finally(() => sealed.close());
    if (unopened > 0) {
      notes.push(lostLine(unopened, at.unopened));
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
    for (const [role, things] of Map.groupBy(named, (one) => one.role)) {
      const [first, ...more] = things.map((one) => plainly(one.what));
      notes.push(
        `the role ${saidNames([role])} is named in it still, by ${first}${more.length === 0 ? "" : ` and ${counted(more.length, "thing")} more`}: it opens nothing by that, and is not dropped while that is so`,
      );
    }
    const idle = (found === undefined ? [] : idleRoles(found.former, name)).filter(
      (role) => !named.some((one) => one.role === role),
    );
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
        }; what it keeps sealed opens under a secret of its own${
          unopened === 0 ? "" : `, all but ${counted(unopened, "value")}`
        }, and the one it came with is kept no more`,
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
    const why =
      error instanceof Stopped
        ? error.message
        : await wordsAtTheDoor(control, [name, adoptedFrom ?? name], error);
    await recordOperatorAct(control, actOf("failed", row.id, { step, said: why }));
    const untouched = (await adoptionStands(control, row).catch(() => undefined)) === "untouched";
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

/** The roles that owned the console and are nobody's now: never the workspace's own, which owns it where a run before handed it over. */
const idleRoles = (former: FormerDatabase, own: string): string[] =>
  [...new Set([former.owner, ...former.others])].filter((role) => role !== own);
