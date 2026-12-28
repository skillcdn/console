import { setTimeout as sleep } from "node:timers/promises";
import { createBucketStore } from "../adapters/bucket.js";
import { BUCKET_TIMEOUT_MS } from "../adapters/s3-blob-store.js";
import type { WorkspacesConfig } from "../config/config.js";
import { recordOperatorAct } from "../db/control/audit.js";
import { type ControlDatabase, createControlDatabase } from "../db/control/client.js";
import {
  ClusterRefusal,
  dropWorkspaceDatabase,
  dropWorkspaceRoles,
  readDatabases,
  readWorkspaceRoles,
  shutWorkspaceDatabase,
} from "../db/control/cluster.js";
import { holdMakingLock, lockedOut, MAKING_LOCK_WAIT_MS } from "../db/control/making.js";
import {
  findWorkspaceRow,
  giveUpAdoptionRow,
  moveWorkspaceState,
  removeWorkspaceRow,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { adoptionStands } from "./adopt.js";
import { halfMade } from "./half-made.js";
import { wordsOf } from "./provision.js";

// The taking away of a workspace (ADR-0370): served to nobody first, then its database, its
// roles, its files and its row, in that order, so that the registry names it for as long as
// anything of it is left. Every step finds what is still there and goes on from it, so that a
// run that stopped anywhere is finished by running it again, and a workspace is said deleted
// only once nothing of it is found. Nothing it holds is read.

/**
 * How long one statement of it may take: a large database is dropped file by file, and a drop
 * waits for whoever is signing in (`HELD_UP`), which the server bounds by itself.
 */
const STATEMENT_MS = 600_000;

/** How long the server may take to let its session in: an operator waits for it, and no request does. */
const CONNECT_MS = 15_000;

/**
 * How long after its database is gone the last file of a workspace may still arrive. A process
 * begins to write one only while the database answers it (`roles/api.ts`), and gives the bucket
 * so long to take it; as long again for a bucket that takes one the process has given up.
 */
const LAST_FILE_MS = 2 * BUCKET_TIMEOUT_MS;

/** How long the server may take to drop the database before it is said what it may be waiting for. */
const DROP_SAID_AFTER_MS = 5_000;

/** What keeps every drop at a server waiting, whichever database it is of and forced or not. */
const HELD_UP =
  "one connection anywhere at the server that has begun to sign in and not ended it holds up every drop there, until the server ends it (authentication_timeout, a minute unless it is set)";

export type RemovalStep = "state" | "sessions" | "database" | "roles" | "files" | "row";

export interface RemovalOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly now: Date;
  /** How long it waits for a making at the deployment to end, before it says so. */
  readonly lockWaitMs?: number | undefined;
  /**
   * Waits so long for the last file a request may still be writing, between the two times the
   * files are looked for; what a test has happen meanwhile, where it says.
   */
  readonly settle?: ((ms: number) => Promise<unknown>) | undefined;
  /** Awaited after each step has ended, where a test stops it. */
  readonly afterStep?: ((step: RemovalStep) => Promise<void>) | undefined;
}

/** What is found at the server of a workspace that is being taken away, in words; empty where nothing is. */
export async function leftAtServer(control: ControlDatabase, name: string): Promise<string[]> {
  const database = (await readDatabases(control)).has(name);
  const roles = (await readWorkspaceRoles(control, name)).length;
  return [
    database ? "its database" : undefined,
    roles === 0 ? undefined : `${roles} ${roles === 1 ? "role" : "roles"}`,
  ].filter((one) => one !== undefined);
}

/**
 * `admin workspace delete <slug> --confirm <slug>`. A workspace whose database is kept at
 * another server is not this one's to take away, and is refused before anything is changed.
 */
export async function removeWorkspace(
  options: RemovalOptions,
  slug: string,
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { config, control, now } = options;
  const waitMs = options.lockWaitMs ?? MAKING_LOCK_WAIT_MS;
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
  const lock = await holdMakingLock(config.control.url, { ca: config.database.ca, waitMs });
  if ("holder" in lock) {
    return refused(lockedOut(lock, waitMs));
  }
  // Statements that end sessions and drop a database, on a connection that waits for them.
  const server = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    maxConnections: 1,
    statementTimeoutMs: STATEMENT_MS,
    connectTimeoutMs: CONNECT_MS,
    applicationName: `${APP_NAME}-admin`,
  });
  try {
    const row = await findWorkspaceRow(control, { slug });
    if (row === undefined) {
      return await refused(
        `no workspace is called ${slug}: admin workspace list says which there are`,
      );
    }
    if (row.databaseUrlSealed !== null) {
      return await refused(
        `${slug} keeps its database at another server, which this deployment's role may not take away`,
        row.id,
      );
    }
    if (row.state === "making" && row.adoptedFrom !== null) {
      const stands = await adoptionStands(server, row);
      if (stands === "begun") {
        return await refused(
          `${halfMade(row)}: what its console kept is handed over in part, and is taken away once it is whole`,
          row.id,
        );
      }
      if (stands === "untouched") {
        return await giveUp(options, server, row, row.adoptedFrom);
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
  from: string,
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { slug } = row;
  try {
    await dropWorkspaceRoles(server, row.databaseName);
  } catch (error) {
    return {
      said: `${halfMade(row)}: the role made for it could not be taken away: ${wordsOf(error)}`,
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
  return gone
    ? {
        said: `${slug} is given up: the role made for it and its row are gone. The console's database ${JSON.stringify(from)} and its files are as they were, and it runs on them as it did`,
        refused: false,
      }
    : { said: `${slug} was changed meanwhile: run the same words again`, refused: true };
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
  let step: RemovalStep = "state";
  let roles = 0;
  let files = 0;
  try {
    // Served to nobody from here on: every process is told, and answers for its host as for one
    // it never heard of. A run that goes on finds it so.
    if (row.state !== "deleting") {
      await moveWorkspaceState(control, row.id, {
        from: ["making", "active", "suspended"],
        to: "deleting",
      });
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
    if (bucket !== undefined) {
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
        const left = Math.max(0, goneAt + LAST_FILE_MS - Date.now());
        logger.info(
          { slug, seconds: Math.ceil(left / 1000) },
          "waiting for the last file a request may still be writing",
        );
        await (options.settle ?? sleep)(left);
        await empty();
      }
    }
    await after("files");

    step = "row";
    const still = await leftAtServer(server, name);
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
    return {
      said: `${slug} is deleted: its database, ${
        roles === 0 ? "its roles" : roles === 1 ? "its role" : `its ${roles} roles`
      }${
        bucket === undefined ? "" : `, ${files} ${files === 1 ? "file" : "files"} in the bucket`
      } and its row are gone. What is left is the operator's record, whose earlier lines say its short name and its host, and whatever backups of the server and of the bucket you keep`,
      refused: false,
    };
  } catch (error) {
    const canceled = error instanceof ClusterRefusal && error.sqlState === "57014";
    const why = `${wordsOf(error)}${canceled && step === "database" ? `: ${HELD_UP}` : ""}`;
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
      said: `${slug} is being deleted, and served to nobody: it stopped at its ${step}: ${why}. Still to go: ${[...still, "its files and its row"].join(", ")}. Run the same words again once that is mended`,
      refused: true,
    };
  }
}

/** What stopped a step with words of its own, which `wordsOf` says as they are. */
class Unfinished extends Error {}
