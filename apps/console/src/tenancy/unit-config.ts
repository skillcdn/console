import type { Config, WorkspacesConfig } from "../config/config.js";
import { createDatabase } from "../db/client.js";
import type { ControlDatabase } from "../db/control/client.js";
import { getControlSchemaStatus } from "../db/control/migrate.js";
import { findWorkspaceRow, type WorkspaceRow } from "../db/control/workspaces.js";
import { getSchemaStatus } from "../db/migrate.js";
import { workspaceOriginOf } from "./host.js";
import { openWorkspaceKeys } from "./keys.js";

// One workspace of a deployment that holds several, as a role of the image reads a console
// (ADR-0360, ADR-0369): the deployment's configuration with the workspace's own database, secret,
// name, host and place among the files in place of the deployment's. What a role does over a
// console's one database it then does over a workspace's, by the code a single console runs.

/**
 * The configuration of one workspace: nothing where what its row keeps sealed does not open under
 * the deployment's secret. The secrets it carries are the workspace's own, held in memory only as
 * a console's are: none of the deployment's, and none that opens the control database.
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
      // People sign in at the front door, which is the process's: a workspace signs in nobody by
      // itself, and what is made of this configuration is handed no provider's credential.
      github: undefined,
      google: undefined,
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

/**
 * How a workspace's own database stands to this build's schema, asked of the database itself on
 * a connection that is closed after: what the registry's row says is what a rollout wrote, and
 * a database put back from a copy is not where its row says. `away` where it holds less than
 * the build's because it did not answer at all.
 */
export async function workspaceSchemaOf(
  unit: Config,
  applicationName: string,
): Promise<{ readonly current: boolean; readonly expected: string; readonly away: boolean }> {
  const database = createDatabase({
    connectionString: unit.database.url,
    ca: unit.database.ca,
    maxConnections: 1,
    applicationName,
  });
  try {
    const schema = await getSchemaStatus(database);
    return { ...schema, away: !schema.current && !(await database.ping()) };
  } finally {
    await database.close();
  }
}

/** A workspace an operator's word names, with the configuration a role reads of it. */
export interface NamedWorkspace {
  readonly row: WorkspaceRow;
  readonly unit: Config;
}

/** Why a word that names a workspace is refused, in the words said to whoever asked. */
export interface WorkspaceRefusal {
  readonly said: string;
  /**
   * What is amiss: the control database's `schema`, behind this build's, where nothing is
   * written to it, the refusal neither; `nobody` called so; a workspace `making` or `deleting`;
   * or what its row keeps `sealed`, which does not open.
   */
  readonly why: "schema" | "nobody" | "making" | "deleting" | "sealed";
}

/**
 * The words that finish a workspace half made, whole but for whom it is for: the login a run
 * before was given is kept nowhere at the deployment. The name stands between quotes as a shell
 * reads them, since it is whatever the operator called the board.
 */
export function wordsToFinish(row: Pick<WorkspaceRow, "slug" | "name" | "host">): string {
  const called = row.name === row.slug ? "" : ` --name '${row.name.replaceAll("'", "'\\''")}'`;
  return `admin workspace new ${row.slug} <login> --host ${row.host}${called}`;
}

/**
 * The workspace a word names by its short name, or why the word is refused: the control database
 * is not at this build's schema, nobody is called so, it is half made or being taken away, or
 * what its row keeps sealed does not open. A suspended one is found: what an operator does to
 * one is not serving it. Rejects where the control database does not answer: that refuses no
 * word, and a role ends there as it does where a console's one database is away.
 */
export async function workspaceNamed(
  config: WorkspacesConfig,
  control: ControlDatabase,
  slug: string,
): Promise<NamedWorkspace | WorkspaceRefusal> {
  const schema = await getControlSchemaStatus(control);
  if (!schema.current) {
    if (!(await control.ping())) {
      throw new Error("the control database does not answer");
    }
    return {
      why: "schema",
      said: `the control database does not hold this build's schema yet (${schema.expected}): run migrate first`,
    };
  }
  const row = await findWorkspaceRow(control, { slug });
  if (row === undefined) {
    return {
      why: "nobody",
      said: `no workspace is called ${slug}: admin workspace list says which there are`,
    };
  }
  if (row.state === "making") {
    return {
      why: "making",
      said: `${slug} is half made, and served to nobody: finish it with ${wordsToFinish(row)}`,
    };
  }
  if (row.state === "deleting") {
    return { why: "deleting", said: `${slug} is being taken away` };
  }
  const unit = workspaceConfigOf(config, row);
  if (unit === undefined) {
    return {
      why: "sealed",
      said: `what the control database keeps sealed of ${slug} does not open under the deployment's secret`,
    };
  }
  return { row, unit };
}
