import { open, rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { WorkspacesConfig } from "../config/config.js";
import { recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import { openWorkspaceKeys } from "./keys.js";
import { workspaceNamed } from "./unit-config.js";

// What a workspace takes along when it leaves (ADR-0370): `admin workspace export` says what of
// it is where, how each part is copied, and writes the one part no copy carries, the secret its
// sealed values open under, to a file its owner alone reads. A single console on the copy is
// given that secret as the one before its own, and seals the values again. Nothing the workspace
// holds is read here, and nothing of it is changed.

/** The page an operator follows, as the repository and the bundle carry it. */
const PAGE = 'deploy/moving.md, "A workspace becomes a console of its own"';

export interface ExportOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly now: Date;
}

/** Why a file could not be written, in words, by the system's own code. */
function unwritten(error: unknown): string {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  switch (code) {
    case "EEXIST":
      return "it is there already, and is not written over";
    case "ENOENT":
      return "its directory is not there";
    case "EACCES":
    case "EPERM":
    case "EROFS":
      return "it may not be written there";
    default:
      return code === "" ? "it could not be written" : `the system answered ${code}`;
  }
}

/**
 * `admin workspace export <slug> --to <file>`. Refused while a rotation of the workspace's
 * secret lasts, whose values open under two: one line would carry one of them. The secret is in
 * the file and nowhere else: not in what is said, nor in the operator's record, which says that
 * it was written out.
 */
export async function exportWorkspace(
  options: ExportOptions,
  slug: string,
  to: string,
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { config, control, now } = options;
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
  const file = resolve(to);
  try {
    // Made by this and by nobody before it, a link among them, and its owner's alone from its
    // first moment.
    const handle = await open(file, "wx", 0o600);
    try {
      await handle.writeFile(`AUTH_SECRET_PREVIOUS=${keys.secret}\n`);
    } finally {
      await handle.close();
    }
  } catch (error) {
    return refused(
      `the workspace's secret was not written to ${file}: ${unwritten(error)}`,
      row.id,
    );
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
    await rm(file, { force: true });
    throw error;
  }
  const { bucket } = config.blobs;
  return {
    said: [
      row.state === "suspended"
        ? `${slug} is suspended, so that nothing changes after its copy. To copy it:`
        : `${slug} is served, and what is written after its copy is not in it: admin workspace suspend ${slug} first, where it is to leave. To copy it:`,
      `  its rows: the database ${row.databaseName}${
        row.databaseUrlSealed === null ? "" : ", at the server its row names"
      }: pg_dump --format=custom --no-owner --no-privileges --username=${slug.replaceAll("-", "_")}_copy --dbname=${row.databaseName} > console-backup-${slug}.dump, by a role that is made for it, holds what the workspace's own holds and nothing beside, and is dropped after it`,
      bucket === undefined
        ? "  its files: rows of that database, copied with it"
        : `  its files: every object of the bucket ${bucket.bucket} under ${bucket.keyPrefix}${row.blobPrefix}, by the store's own means`,
      `  its secret: written to ${file}, which its owner alone reads: one line, for the settings of the console on the copy until migrate reseal has run there`,
      `${PAGE}, says the steps in order, and what a copy does not hold`,
    ].join("\n"),
    refused: false,
  };
}
