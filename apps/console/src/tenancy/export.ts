import { resolve } from "node:path";
import { createBucketStore } from "../adapters/bucket.js";
import type { WorkspacesConfig } from "../config/config.js";
import { CONNECT_MS, createDatabase, type Database } from "../db/client.js";
import { recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import { plainly } from "../db/control/cluster.js";
import { anyErasureGoing } from "../db/queries/erasure.js";
import { type AroundACopy, aroundACopy } from "../db/queries/row-security.js";
import type { Logger } from "../logger.js";
import { BlobStoreError } from "../ports/blob-store.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { openWorkspaceKeys } from "./keys.js";
import { wordsOf } from "./provision.js";
import { workspaceNamed } from "./unit-config.js";
import { Unwritten, type Writing, writeOut } from "./written-out.js";

// What a workspace takes along when it leaves (ADR-0370): `admin workspace export` says what of
// it is where, how each part is copied, and writes the one part no copy carries, the secret its
// sealed values open under, to a file its owner alone reads. A single console on the copy is
// given that secret as the one before its own, and seals the values again. Nothing the workspace
// holds is read here but the names of its files and, where those are objects, whether an erasure
// goes on that takes some of them away (ADR-0352), and nothing of it is changed: of its database
// the catalogue alone is asked beside that, as its own role, for what a copy would stop at.
//
// Its files in a bucket are said one by one, in a list beside that file, and never as a prefix:
// the files of a console that was taken in lie at the prefix it had, which may be the
// deployment's own, with those of every other workspace in folders under it. The list is found
// as a deletion finds what it takes away, for one workspace as for any other.

/** The page an operator follows, as the repository and the bundle carry it. */
const PAGE = 'deploy/moving.md, "A workspace becomes a console of its own"';

export interface ExportOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly now: Date;
}

/**
 * Whether the erasure of a member goes on in the workspace, asked of its own database;
 * `undefined` where that did not say, which holds up no copy.
 */
async function erasureGoesOn(database: Database, logger: Logger): Promise<boolean | undefined> {
  try {
    return await anyErasureGoing(database);
  } catch (error) {
    logger.warn({ err: error }, "whether an erasure goes on in a workspace was not read");
    return undefined;
  }
}

/** What is said of an erasure beside the list of the files: it takes objects away while they are copied. */
const ERASING = {
  goesOn:
    "  wait first: the erasure of a member goes on in it, and takes objects of theirs away as it goes. Say the same words again, to another file, until they no longer say this, and copy by that list; an object a list names and the store no longer has is one the erasure took",
  unread:
    "  whether the erasure of a member goes on in it was not read: one takes objects away as it goes, so an object the list names and the store no longer has may be one it took",
} as const;

/**
 * `admin workspace export <slug> --to <file>`. Refused while a rotation of the workspace's
 * secret lasts, whose values open under two: one line would carry one of them. The secret is in
 * the file and nowhere else: not in what is said, nor in the operator's record, which says that
 * it was written out. The files' list is that file's name and `.keys`; both are written, or
 * neither.
 */
export async function exportWorkspace(
  options: ExportOptions,
  slug: string,
  to: string,
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { config, control, logger, now } = options;
  const refused = async (
    said: string,
    workspaceId?: string,
  ): Promise<{ readonly said: string; readonly refused: true }> => {
    await recordOperatorAct(control, {
      act: "workspace export",
      workspaceId,
      outcome: "refused",
      detail: { slug },
      now,
    });
    return { said, refused: true };
  };
  const named = await workspaceNamed(config, control, slug);
  if ("said" in named) {
    // A control database behind this build's schema is written nothing, the refusal neither.
    return named.why === "schema" ? { said: named.said, refused: true } : refused(named.said);
  }
  const { row } = named;
  const keys = openWorkspaceKeys(config, row);
  if (keys === undefined || keys.previousSecret !== undefined) {
    return refused(
      `${slug} keeps a secret before its own, and what it sealed opens under two: migrate reseal --workspace ${slug}, then admin workspace rotate ${slug} --forget, end that first`,
      row.id,
    );
  }
  const { bucket } = config.blobs;
  let around: AroundACopy;
  let erasing: boolean | undefined = false;
  const database = createDatabase({
    connectionString: keys.databaseUrl,
    ca: config.database.ca,
    maxConnections: 1,
    connectTimeoutMs: CONNECT_MS,
    applicationName: `${APP_NAME}-admin`,
  });
  try {
    around = await aroundACopy(database);
    if (bucket !== undefined) {
      // Before the list is read: one that ends meanwhile took objects the list may name.
      erasing = await erasureGoesOn(database, logger);
    }
  } catch (error) {
    return refused(
      `what a copy of ${slug}'s database would stop at was not read, and nothing was written: ${wordsOf(error)}`,
      row.id,
    );
  } finally {
    await database.close();
  }
  const file = resolve(to);
  const list = `${file}.keys`;
  const from = bucket === undefined ? "" : `${bucket.keyPrefix}${row.blobPrefix}`;
  let objects = 0;
  async function* lines(pages: AsyncIterable<readonly string[]>): AsyncGenerator<string> {
    for await (const page of pages) {
      objects += page.length;
      yield page.map((key) => `${key}\n`).join("");
    }
  }
  const writings: Writing[] = [{ file, holds: `AUTH_SECRET_PREVIOUS=${keys.secret}\n` }];
  if (bucket !== undefined) {
    const store = createBucketStore(
      { ...bucket, keyPrefix: from },
      { logger, userAgent: `${APP_NAME}/${APP_VERSION}` },
    );
    // Before the secret, so that a file with a secret in it is always a whole export's.
    writings.unshift({ file: list, holds: lines(store.keys()) });
  }
  let takeBack: () => Promise<void>;
  try {
    takeBack = await writeOut(writings);
  } catch (error) {
    if (error instanceof Unwritten) {
      return refused(
        `${error.file} was not written, and nothing else was: ${error.message}`,
        row.id,
      );
    }
    if (error instanceof BlobStoreError) {
      return refused(
        `which files are ${slug}'s was not read, and nothing was written: ${error.message}`,
        row.id,
      );
    }
    throw error;
  }
  try {
    await recordOperatorAct(control, {
      act: "workspace export",
      workspaceId: row.id,
      outcome: "done",
      detail: { slug },
      now,
    });
  } catch (error) {
    // A secret taken out that no record tells of is taken back.
    await takeBack();
    throw error;
  }
  return {
    said: [
      row.state === "suspended"
        ? `${slug} is suspended: once that is two minutes old, nobody writes anything after its copy. To copy it:`
        : `${slug} is served, and what is written after its copy is not in it: admin workspace suspend ${slug} first, where it is to leave. To copy it:`,
      `  its rows: the database ${row.databaseName}${
        row.databaseUrlSealed === null ? "" : ", at the server its row names"
      }: pg_dump --format=custom --no-owner --no-privileges --username=${slug.replaceAll("-", "_")}_copy --dbname=${row.databaseName} > console-backup-${slug}.dump, by a role that is made for it, holds what the workspace's own holds and nothing beside, and is dropped after it`,
      ...(around.before.length === 0
        ? []
        : [
            `  before that, as the same role in the same database, since a plugin keeps rows there under row security, which the copy or its restore would stop at: ${plainly(around.before.join(" "))}`,
          ]),
      ...(around.after.length === 0
        ? []
        : [
            `  once it is restored, in the copy, and here too where ${slug} stays: ${plainly(around.after.join(" "))}`,
          ]),
      bucket === undefined
        ? "  its files: rows of that database, copied with it"
        : `  its files: ${objects} ${objects === 1 ? "object" : "objects"} of the bucket ${bucket.bucket}, whose keys are written to ${list}, one to a line: those and no other, since what lies beside them may be another workspace's; by the store's own means, each under ${from === "" ? "its key" : `the rest of its key after ${from}`}`,
      ...(erasing === false ? [] : [erasing === true ? ERASING.goesOn : ERASING.unread]),
      `  its secret: written to ${file}, which its owner alone reads: one line, for the settings of the console on the copy until migrate reseal has run there`,
      `${PAGE}, says the steps in order, and what a copy does not hold`,
    ].join("\n"),
    refused: false,
  };
}
