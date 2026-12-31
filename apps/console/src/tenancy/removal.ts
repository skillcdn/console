import { setTimeout as sleep } from "node:timers/promises";
import { WORKSPACE_CLOSED_DAYS } from "@skillcdn/console/api";
import { createBucketStore } from "../adapters/bucket.js";
import { BUCKET_TIMEOUT_MS } from "../adapters/s3-blob-store.js";
import type { WorkspacesConfig } from "../config/config.js";
import { CONNECT_MS } from "../db/client.js";
import { recordOperatorAct } from "../db/control/audit.js";
import { type ControlDatabase, createControlDatabase } from "../db/control/client.js";
import {
  ClusterRefusal,
  dropLeftRoles,
  dropWorkspaceDatabase,
  dropWorkspaceRoles,
  type HeldRole,
  type RolesDropped,
  readDatabases,
  readWorkspaceRoles,
  shutWorkspaceDatabase,
} from "../db/control/cluster.js";
import {
  holdMakingLock,
  lockedOut,
  MAKING_LOCK_WAIT_MS,
  type TakeMakingLock,
} from "../db/control/making.js";
import {
  closedOf,
  findWorkspaceRow,
  giveUpAdoptionRow,
  listWorkspaceRows,
  moveWorkspaceState,
  removeWorkspaceRow,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import type { Stop } from "../stop.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { adoptionStands, shown } from "./adopt.js";
import { halfMade } from "./half-made.js";
import { quoted, wordsAtTheDoor } from "./provision.js";

// The taking away of a workspace for good (ADR-0370), which only the words at the server do and
// only of one that is closed: nobody's name first, then its database, its
// roles, its files and its row, in that order, so that the registry names it for as long as
// anything of it is left. Every step finds what is still there and goes on from it, so that a
// run that stopped anywhere is finished by running it again, and a workspace is said deleted
// only once nothing of it is found. Nothing it holds is read.
//
// One thing may stay, and holds nothing up: a role is shut for good before anything else goes,
// and the server drops it only once nothing in any database names it, which any other role of
// the server may do for as long as it likes. It is said with what names it, and every later
// deletion tries it again.

/**
 * How long one statement of it may take: a large database is dropped file by file, and a drop
 * waits for whoever is signing in (`HELD_UP`), which the server bounds by itself.
 */
const STATEMENT_MS = 600_000;

/**
 * How long after its database is gone the last file of a workspace may still arrive. A process
 * begins to write one only while the database answers it (`roles/api.ts`), and gives the bucket
 * so long to take it; as long again for a bucket that takes one the process has given up.
 */
const LAST_FILE_MS = 2 * BUCKET_TIMEOUT_MS;

/**
 * How long the server may take to drop the database before it is said what it may be waiting for:
 * longer than whoever is in the database has to leave it, which its refusal says.
 */
const DROP_SAID_AFTER_MS = 8_000;

/** What keeps every drop at a server waiting, whichever database it is of and forced or not. */
const HELD_UP =
  "one connection anywhere at the server that has begun to sign in and not ended it holds up every drop there, until the server ends it (authentication_timeout, a minute unless it is set)";

/** What keeps one database from being dropped by a role that is no superuser, and what ends it. */
const stayedIn = (name: string): string =>
  `a session in it is not the control database's role's to end; mend it, as a superuser, with: select pg_terminate_backend(pid) from pg_stat_activity where datname = '${name}'`;

export type RemovalStep = "state" | "sessions" | "database" | "roles" | "files" | "row";

export interface RemovalOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly now: Date;
  /** How long it waits for a making at the deployment to end, before it says so. */
  readonly lockWaitMs?: number | undefined;
  /** How it comes by the making's lock, where a process has several that may ask for it. */
  readonly takeLock?: TakeMakingLock | undefined;
  /**
   * Waits so long for the last file a request may still be writing, between the two times the
   * files are looked for; what a test has happen meanwhile, where it says.
   */
  readonly settle?: ((ms: number) => Promise<unknown>) | undefined;
  /**
   * Aborted where the time of the process it is done in is over (`stop.ts`), as `control` is
   * told: every session of it ends then, at the server too, and the same words go on with it.
   */
  readonly over?: Stop["over"] | undefined;
  /** Whether one that is closed goes at once, however short a while it has been. */
  readonly atOnce?: boolean | undefined;
  /** Awaited after each step has ended, where a test stops it. */
  readonly afterStep?: ((step: RemovalStep) => Promise<void>) | undefined;
}

/**
 * What is found at the server of a workspace that is being taken away, in words; empty where
 * nothing is. The roles in `held` are known to stay.
 */
export async function leftAtServer(
  control: ControlDatabase,
  name: string,
  held: readonly HeldRole[] = [],
): Promise<string[]> {
  const database = (await readDatabases(control)).has(name);
  const roles = (await readWorkspaceRoles(control, name)).filter(
    (role) => !held.some((one) => one.name === role),
  ).length;
  return [
    database ? "its database" : undefined,
    roles === 0 ? undefined : `${roles} ${roles === 1 ? "role" : "roles"}`,
  ].filter((one) => one !== undefined);
}

/** How many of the places that name a role a line says. */
const PLACES_SAID = 5;

/**
 * What is said of a role that stays at the server when its workspace is gone: what names it
 * there, and the statement that ends that. The control database's role may not run it, since what
 * names it is another's; `rows` say whose, where it is a workspace's.
 */
export function heldLine(
  held: HeldRole,
  rows: readonly Pick<WorkspaceRow, "slug" | "databaseName">[],
): string {
  const role = quoted(held.name);
  const places = [
    ...held.databases.map(({ name, things }) => {
      const whose = rows.find((row) => row.databaseName === name);
      return `${things} ${things === 1 ? "thing" : "things"} in the database ${quoted(name)}${
        whose === undefined ? "" : ` (${whose.slug})`
      }`;
    }),
    ...held.shared.map((one) => `the rights on the ${one.replace(/[^\x20-\x7e]/g, "?")}`),
  ];
  const stays = `the role ${role} stays at the server, shut for good`;
  if (places.length === 0) {
    return `${stays}: what named it is gone, or is a transaction that has not ended`;
  }
  const more = places.length - PLACES_SAID;
  return `${stays}, for as long as it is named by ${places.slice(0, PLACES_SAID).join(", ")}${
    more > 0 ? ` and ${more} more` : ""
  }: drop owned by ${role} ends that, run ${
    held.databases.length > 1
      ? "in each of those databases"
      : `in ${held.databases.length === 1 ? "that" : "any"} database`
  } by a superuser, or by a role that inherits both it and the role whose things they are`;
}

/** How a role that stayed is taken away in the end. */
export const HELD_THEN =
  "each admin workspace delete tries such a role again, whichever workspace it names, one that is gone already among them";

/**
 * Tries again the roles that stayed of workspaces that are gone, under the lock of
 * `removeWorkspace`. What fails here is no failure of the deletion it is done beside, which is
 * answered nothing then: only a shut role is left of those workspaces, and the next one tries again.
 */
async function sweep(
  { control, logger }: Pick<RemovalOptions, "control" | "logger">,
  server: ControlDatabase,
): Promise<(RolesDropped & { readonly rows: readonly WorkspaceRow[] }) | undefined> {
  try {
    const rows = await listWorkspaceRows(control);
    const kept = rows.map((row) => row.databaseName);
    return { ...(await dropLeftRoles(server, kept)), rows };
  } catch (error) {
    logger.warn({ err: error }, "the roles that stayed of deleted workspaces could not be tried");
    return undefined;
  }
}

/** What came of a taking away. */
export interface Removed {
  readonly said: string;
  readonly refused: boolean;
}

/**
 * Why a workspace is not taken away as it stands (ADR-0370), or nothing where it may be: one that
 * is served, or suspended, is closed first, and one that is closed has been for thirty days, or
 * goes `atOnce` by a word that says so. One that was never made whole held nobody's work.
 */
function keptAs(row: WorkspaceRow, { atOnce = false, now }: RemovalOptions): string | undefined {
  const { slug, state } = row;
  if (state === "active" || state === "suspended") {
    return `${slug} is ${state === "active" ? "served" : "suspended"}, and only a closed workspace is deleted: close it with admin workspace close ${slug}, which keeps everything in it, and delete it once nobody misses it`;
  }
  const closed = closedOf(row, now);
  return closed === undefined || closed.deletable || atOnce
    ? undefined
    : `${slug} is closed since ${closed.since.toISOString()}, and may be deleted from ${closed.deletableAt.toISOString()} on, ${WORKSPACE_CLOSED_DAYS} days after: run the same words again then, or with --now to delete it at once`;
}

/**
 * `admin workspace delete <slug> --confirm <slug> [--now]`. A workspace whose database is kept
 * at another server is not this one's to take away, and is refused before anything is changed;
 * so is one that is not closed, or not for long enough (`keptAs`).
 *
 * What is taken away is the workspace that is called so as the words are run, and as it stood
 * then: a short name is free the moment its workspace is gone, and while this waits for the lock
 * another may be made under it, or people come into one that was half made.
 */
export async function removeWorkspace(options: RemovalOptions, slug: string): Promise<Removed> {
  const { config, control, now } = options;
  const waitMs = options.lockWaitMs ?? MAKING_LOCK_WAIT_MS;
  const meant = await findWorkspaceRow(control, { slug });
  const refused = async (
    said: string,
    workspaceId?: string,
  ): Promise<{ readonly said: string; readonly refused: true }> => {
    await recordOperatorAct(control, {
      act: "workspace delete",
      workspaceId,
      outcome: "refused",
      detail: { slug },
      now,
    });
    return { said, refused: true };
  };
  const { ca } = config.database;
  const take: TakeMakingLock =
    options.takeLock ??
    ((ms) => holdMakingLock(config.control.url, { ca, waitMs: ms, over: options.over }));
  const lock = await take(waitMs);
  if ("holder" in lock) {
    return { said: lockedOut(lock, waitMs), refused: true };
  }
  // Statements that end sessions and drop a database, on a connection that waits for them.
  const server = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    maxConnections: 1,
    statementTimeoutMs: STATEMENT_MS,
    connectTimeoutMs: CONNECT_MS,
    applicationName: `${APP_NAME}-admin`,
    over: options.over,
  });
  try {
    const row = await findWorkspaceRow(control, { slug });
    if (row === undefined && meant !== undefined) {
      return { said: `${slug} is gone already: another run took it away`, refused: false };
    }
    if (
      row !== undefined &&
      !(row.id === meant?.id && (row.state === meant.state || row.state === "deleting"))
    ) {
      return await refused(
        row.id === meant?.id
          ? `${slug} was ${meant.state} when this was asked and is ${row.state} now: look at it, and run the same words again if it is still to go`
          : `${slug} is another workspace than when this was asked: look at it, and run the same words again if it is to go`,
        row.id,
      );
    }
    if (row === undefined) {
      const { dropped = 0, held = [], rows = [] } = (await sweep(options, server)) ?? {};
      return await refused(
        [
          `no workspace is called ${slug}: admin workspace list says which there are`,
          ...(dropped === 0
            ? []
            : [
                `of workspaces deleted before, ${dropped === 1 ? "1 role that stayed is" : `${dropped} roles that stayed are`} gone now`,
              ]),
          ...held.map((one) => heldLine(one, rows)),
        ].join("; "),
      );
    }
    await lock.isAt(row.id);
    if (row.databaseUrlSealed !== null) {
      return await refused(
        `${slug} keeps its database at another server, which this deployment's role may not take away`,
        row.id,
      );
    }
    const kept = keptAs(row, options);
    if (kept !== undefined) {
      return await refused(kept, row.id);
    }
    if (row.state === "making" && row.adoptedFrom !== null) {
      const stands = await adoptionStands(server, row);
      if (stands === "begun") {
        return await refused(
          `${halfMade(row)}: what its console kept is handed over in part, and is taken away once it is whole`,
          row.id,
        );
      }
      if (stands === "untouched" || stands === "gone") {
        return await giveUp(options, server, row, {
          name: row.adoptedFrom,
          there: stands === "untouched",
        });
      }
    }
    return await takeAway(options, server, row);
  } finally {
    await server.close();
    await lock.release();
  }
}

/**
 * Gives up an adoption that stopped before anything of its console was handed over: the role
 * that was made for it and its row go, and the console's database and its files are the ones it
 * runs on, and are left.
 */
async function giveUp(
  { control, now }: RemovalOptions,
  server: ControlDatabase,
  row: WorkspaceRow,
  from: { readonly name: string; readonly there: boolean },
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { slug } = row;
  let held: readonly HeldRole[];
  try {
    ({ held } = await dropWorkspaceRoles(server, row.databaseName));
  } catch (error) {
    return {
      said: `${halfMade(row)}: the role made for it could not be taken away: ${await wordsAtTheDoor(server, [row.databaseName], error)}`,
      refused: true,
    };
  }
  const gone = await giveUpAdoptionRow(control, row.id, {
    act: "workspace delete",
    workspaceId: row.id,
    outcome: "done",
    detail: { slug, given_up: true },
    now,
  });
  if (!gone) {
    return { said: `${slug} was changed meanwhile: run the same words again`, refused: true };
  }
  const rows = held.length === 0 ? [] : await listWorkspaceRows(control);
  return {
    said: [
      `${slug} is given up: ${held.length === 0 ? "the role made for it and its row are gone" : "its row is gone"}. The console's database ${quoted(from.name)} ${
        from.there
          ? "and its files are as they were, and it runs on them as it did"
          : "is not at the server, by that name or by the workspace's, and nothing of it was taken away here: its files are where they were, and a backup of it can be taken in anew"
      }`,
      ...held.map((one) => heldLine(one, rows)),
      ...(held.length === 0 ? [] : [HELD_THEN]),
    ].join("; "),
    refused: false,
  };
}

/**
 * Where in the bucket the files lie that a workspace leaves there as it is taken away; nothing
 * where it takes them along, as every other does. One that was still being taken in was never
 * served, and its files are its console's, where that console put them: whoever goes back puts
 * its backup back, which is its database, and lives on those. A run that goes on with this finds
 * the row `deleting` whatever it was before: that it was never made is that `migratedAt` is null.
 */
function filesLeft({ config }: Pick<RemovalOptions, "config">, row: WorkspaceRow) {
  const { bucket } = config.blobs;
  const isTakenIn = row.adoptedFrom !== null && row.migratedAt === null;
  // A folder of its own was made for one whose console kept no file in a bucket.
  return bucket === undefined || !isTakenIn || row.blobPrefix === `w/${row.id}/`
    ? undefined
    : { bucket: bucket.bucket, prefix: `${bucket.keyPrefix}${row.blobPrefix}` };
}

/** The taking away itself, under the lock of `removeWorkspace`. */
async function takeAway(
  options: RemovalOptions,
  server: ControlDatabase,
  row: WorkspaceRow,
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { config, control, logger, now } = options;
  const { slug, databaseName: name } = row;
  const after = options.afterStep ?? (async () => {});
  const left = filesLeft(options, row);
  let step: RemovalStep = "state";
  let roles: RolesDropped = { dropped: 0, held: [] };
  let files = 0;
  try {
    // Nobody's name from here on: every process is told, and answers for its host as for one it
    // never heard of. A run that goes on finds it so. One that was opened since it was read, or
    // made whole, is touched no further.
    if (row.state !== "deleting" && !(await moveWorkspaceState(control, row, "deleting", now))) {
      await recordOperatorAct(control, {
        act: "workspace delete",
        workspaceId: row.id,
        outcome: "refused",
        detail: { slug },
        now,
      });
      return {
        said: `${slug} was changed meanwhile: look at it, and run the same words again if it is still to go`,
        refused: true,
      };
    }
    await after("state");
    step = "sessions";
    await shutWorkspaceDatabase(server, name);
    await after("sessions");
    step = "database";
    const saying = setTimeout(
      () => logger.info({ slug }, `waiting for the server to drop the database: ${HELD_UP}`),
      DROP_SAID_AFTER_MS,
    );
    try {
      await dropWorkspaceDatabase(server, name);
    } finally {
      clearTimeout(saying);
    }
    const goneAt = Date.now();
    await after("database");
    step = "roles";
    roles = await dropWorkspaceRoles(server, name);
    await after("roles");

    step = "files";
    const { bucket } = config.blobs;
    if (bucket !== undefined && left === undefined) {
      const store = createBucketStore(
        { ...bucket, keyPrefix: `${bucket.keyPrefix}${row.blobPrefix}` },
        { logger, userAgent: `${APP_NAME}/${APP_VERSION}` },
      );
      const empty = async (): Promise<void> => {
        const emptied = await store.empty();
        files += emptied.removed;
        if (emptied.refused > 0) {
          throw new Unfinished(
            `the bucket would not take ${emptied.refused} of its files away: ${emptied.why}`,
          );
        }
      };
      await empty();
      if (row.state !== "making") {
        // One begun before the database was gone is written before its request finds it so:
        // looked for again once the last of them must have ended.
        const wait = Math.max(0, goneAt + LAST_FILE_MS - Date.now());
        logger.info(
          { slug, seconds: Math.ceil(wait / 1000) },
          "waiting for the last file a request may still be writing",
        );
        await (options.settle ?? sleep)(wait);
        await empty();
      }
    }
    await after("files");

    step = "row";
    const still = await leftAtServer(server, name, roles.held);
    if (still.length > 0) {
      throw new Unfinished(`${still.join(" and ")} came back meanwhile`);
    }
    // The line that outlives it names its id and the moment, and nothing else of it.
    const gone = await removeWorkspaceRow(control, row.id, {
      act: "workspace delete",
      workspaceId: row.id,
      outcome: "done",
      now,
    });
    if (!gone) {
      throw new Unfinished("another run took it away, or changed it, meanwhile");
    }
    await after("row");
    // Nothing rests on this any more. Its own are among them, tried once again.
    const { held, rows } = (await sweep(options, server)) ?? { held: roles.held, rows: [] };
    const { dropped } = roles;
    const said = [
      "its database",
      dropped > 1
        ? `its ${dropped} roles`
        : dropped === 1
          ? "its role"
          : roles.held.length > 0
            ? undefined
            : "its roles",
      bucket === undefined || left !== undefined
        ? undefined
        : `${files} ${files === 1 ? "file" : "files"} in the bucket`,
    ].filter((one) => one !== undefined);
    return {
      said: [
        `${slug} is deleted: ${said.join(", ")} and its row are gone. What is left is the operator's record, whose earlier lines say its short name and its host, and whatever backups of the server and of the bucket you keep`,
        ...(left === undefined
          ? []
          : [
              `the files its console had stay in the bucket ${left.bucket} under ${shown(left.prefix)}, where it finds them once its backup is put back, and the deployment looks for them there no more`,
            ]),
        ...held.map((one) => heldLine(one, rows)),
        ...(held.length === 0 ? [] : [HELD_THEN]),
      ].join("; "),
      refused: false,
    };
  } catch (error) {
    const answered =
      step === "database" && error instanceof ClusterRefusal ? error.sqlState : undefined;
    const more = answered === "57014" ? HELD_UP : answered === "42501" ? stayedIn(name) : undefined;
    const why = `${await wordsAtTheDoor(server, [name], error)}${more === undefined ? "" : `: ${more}`}`;
    await recordOperatorAct(control, {
      act: "workspace delete",
      workspaceId: row.id,
      outcome: "failed",
      detail: { slug, step, said: why },
      now,
    });
    // A server that does not answer now says nothing of what is left there, and neither does this.
    const still = await leftAtServer(server, name).catch(() => ["what the server has of it"]);
    return {
      said: `${slug} is being deleted, and served to nobody: it stopped at its ${step}: ${why}. Still to go: ${[...still, left === undefined ? "its files and its row" : "its row"].join(", ")}. Run the same words again once that is mended`,
      refused: true,
    };
  }
}

/** What stopped a step with words of its own, which `wordsOf` says as they are. */
class Unfinished extends Error {}
