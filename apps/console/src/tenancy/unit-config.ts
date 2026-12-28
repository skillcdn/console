import type { Config, WorkspacesConfig } from "../config/config.js";
import type { ControlDatabase } from "../db/control/client.js";
import { getControlSchemaStatus } from "../db/control/migrate.js";
import { findWorkspaceRow, type WorkspaceRow } from "../db/control/workspaces.js";
import { workspaceOriginOf } from "./host.js";
import { openWorkspaceKeys } from "./keys.js";

// One workspace of a deployment that holds several, as a role of the image reads a console
// (ADR-0360, ADR-0369): the deployment's configuration with the workspace's own database, secret,
// name, host and place among the files in place of the deployment's. What a role does over a
// console's one database it then does over a workspace's, by the code a single console runs.

/**
 * The configuration of one workspace: nothing where what its row keeps sealed does not open under
 * the deployment's secret. The secrets it carries are held in memory only, as a console's are.
 */
export function workspaceConfigOf(
  config: WorkspacesConfig,
  row: Pick<
    WorkspaceRow,
    | "name"
    | "host"
    | "blobPrefix"
    | "databaseName"
    | "databasePasswordSealed"
    | "databaseUrlSealed"
    | "secretSealed"
    | "secretPreviousSealed"
  >,
): Config | undefined {
  const keys = openWorkspaceKeys(config, row);
  if (keys === undefined) {
    return undefined;
  }
  const { control: _control, ...deployment } = config;
  const bucket = config.blobs.bucket;
  return {
    ...deployment,
    database: { ...config.database, url: keys.databaseUrl },
    workspace: { name: row.name },
    auth: {
      ...config.auth,
      // Its own origin: the deployment's, at the host the workspace answers at.
      publicUrl: workspaceOriginOf(config.auth.publicUrl, row.host),
      secret: keys.secret,
      previousSecret: keys.previousSecret,
    },
    blobs: {
      bucket:
        bucket === undefined
          ? undefined
          : { ...bucket, keyPrefix: `${bucket.keyPrefix}${row.blobPrefix}` },
    },
  };
}

/** A workspace an operator's word names, with the configuration a role reads of it. */
export interface NamedWorkspace {
  readonly row: WorkspaceRow;
  readonly unit: Config;
}

/**
 * The workspace a word names by its short name, or why the word is refused: the control database
 * is not at this build's schema, nobody is called so, it is half made or being taken away, or
 * what its row keeps sealed does not open. A suspended one is found: what an operator does to
 * one is not serving it.
 */
export async function workspaceNamed(
  config: WorkspacesConfig,
  control: ControlDatabase,
  slug: string,
): Promise<NamedWorkspace | { readonly said: string }> {
  const schema = await getControlSchemaStatus(control);
  if (!schema.current) {
    return {
      said: `the control database is not reachable, or does not hold this build's schema yet (${schema.expected}): run migrate first`,
    };
  }
  const row = await findWorkspaceRow(control, { slug });
  if (row === undefined) {
    return { said: `no workspace is called ${slug}: admin workspace list says which there are` };
  }
  if (row.state === "making") {
    return {
      said: `${slug} is half made, and served to nobody: admin workspace new with its name finishes it`,
    };
  }
  if (row.state === "deleting") {
    return { said: `${slug} is being taken away` };
  }
  const unit = workspaceConfigOf(config, row);
  if (unit === undefined) {
    return {
      said: `what the control database keeps sealed of ${slug} does not open under the deployment's secret`,
    };
  }
  return { row, unit };
}
