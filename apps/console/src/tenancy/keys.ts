import { randomBytes } from "node:crypto";
import { createSecrets } from "../auth/secrets.js";
import type { WorkspacesConfig } from "../config/config.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";

// What the control database keeps sealed of a workspace (ADR-0363, ADR-0364), made and opened:
// the password of its database's role and its own secret, each sealed under the deployment's
// secret for a purpose of its own. They are opened where a workspace is served or worked on, and
// held in memory only; `migrate reseal` reads them when the deployment's secret is rotated.

/** What a workspace is made with: what its role signs in with, and what its own values are sealed under. */
export interface NewWorkspaceKeys {
  readonly databasePassword: string;
  readonly databasePasswordSealed: string;
  readonly secretSealed: string;
}

/** Random bytes, as many as asked: `randomBytes`, or what a test draws them from. */
export type Random = (bytes: number) => Buffer;

/** Draws a workspace's password and its secret, and seals both: neither is ever written as it is. */
export function drawWorkspaceKeys(
  config: WorkspacesConfig,
  random: Random = randomBytes,
): NewWorkspaceKeys {
  const secrets = createSecrets(config.auth.secret, config.auth.previousSecret);
  // Letters, digits, `-` and `_`: an address carries them as they are.
  const databasePassword = random(32).toString("base64url");
  return {
    databasePassword,
    databasePasswordSealed: secrets.seal("workspace-database", databasePassword),
    secretSealed: secrets.seal("workspace-secret", random(48).toString("base64url")),
  };
}

/**
 * Draws a workspace a new secret of its own, sealed under the deployment's: what a rotation of
 * one workspace's secret turns it to (ADR-0369).
 */
export function drawWorkspaceSecret(
  config: WorkspacesConfig,
  random: Random = randomBytes,
): string {
  const secrets = createSecrets(config.auth.secret, config.auth.previousSecret);
  return secrets.seal("workspace-secret", random(48).toString("base64url"));
}

/** What a workspace's row keeps sealed, opened. */
export interface WorkspaceKeys {
  /** The address of its database, signed in as its own role. */
  readonly databaseUrl: string;
  /** Its own secret, and the one it had before while a rotation of it lasts. */
  readonly secret: string;
  readonly previousSecret: string | undefined;
}

/**
 * The address of a workspace's database at the control database's server: the control database's
 * own, with the workspace's database and role in place of its own. A user or a password among
 * the address's parameters is taken out, which the driver would read over the ones written here,
 * and sign in to the workspace's database as the control database's role. The configuration
 * holds the control database's address to a form this can rewrite (`CONTROL_DATABASE_URL`); one
 * that is not, where the user or the password would not take, is refused here too, with nothing
 * of the address in what is thrown: Node's own error for an address it does not read carries it
 * whole.
 */
export function workspaceDatabaseUrl(controlUrl: string, name: string, password: string): string {
  let url: URL | undefined;
  try {
    url = new URL(controlUrl);
  } catch {
    url = undefined;
  }
  if (url !== undefined) {
    url.username = name;
    url.password = password;
    url.pathname = `/${name}`;
    url.searchParams.delete("user");
    url.searchParams.delete("password");
  }
  // An address with no host in its authority takes no user: it is left signed in as nobody,
  // which the driver reads as whoever the environment names.
  if (
    url === undefined ||
    url.hostname === "" ||
    url.hostname.includes(",") ||
    url.searchParams.has("host") ||
    url.username !== name ||
    decodeURIComponent(url.password) !== password
  ) {
    throw new TypeError(
      "the control database's address is not one a workspace's can be made from: it names one host, with a user and a password before it",
    );
  }
  return url.href;
}

/**
 * The address of a workspace's database signed in as the control database's own role, which owns
 * it: for the one session that role opens there, as the database is made (`openPublicSchema`),
 * and for no other. Everything else done in a workspace's database is done as its own role.
 */
export function ownerDatabaseUrl(controlUrl: string, name: string): string {
  const url = new URL(controlUrl);
  url.pathname = `/${name}`;
  return url.href;
}

/**
 * Opens what a workspace's row keeps sealed, under the deployment's secret or the one before.
 * Nothing where one of them does not open: the deployment's secret is not the one they were
 * sealed under, and the workspace cannot be served until it is.
 */
export function openWorkspaceKeys(
  config: WorkspacesConfig,
  row: Pick<
    WorkspaceRow,
    | "databaseName"
    | "databasePasswordSealed"
    | "databaseUrlSealed"
    | "secretSealed"
    | "secretPreviousSealed"
  >,
): WorkspaceKeys | undefined {
  const secrets = createSecrets(config.auth.secret, config.auth.previousSecret);
  const secret = secrets.open("workspace-secret", row.secretSealed);
  if (secret === undefined) {
    return undefined;
  }
  let previousSecret: string | undefined;
  if (row.secretPreviousSealed !== null) {
    previousSecret = secrets.open("workspace-secret", row.secretPreviousSealed);
    if (previousSecret === undefined) {
      return undefined;
    }
  }
  let databaseUrl: string | undefined;
  if (row.databaseUrlSealed !== null) {
    // A database kept elsewhere: its whole address.
    databaseUrl = secrets.open("workspace-database", row.databaseUrlSealed);
  } else if (row.databasePasswordSealed !== null) {
    const password = secrets.open("workspace-database", row.databasePasswordSealed);
    databaseUrl =
      password === undefined
        ? undefined
        : workspaceDatabaseUrl(config.control.url, row.databaseName, password);
  }
  return databaseUrl === undefined ? undefined : { databaseUrl, secret, previousSecret };
}

/** The password of a workspace's role as its row keeps it, opened; nothing where it does not open, or the row keeps an address. */
export function openDatabasePassword(
  config: WorkspacesConfig,
  row: Pick<WorkspaceRow, "databasePasswordSealed">,
): string | undefined {
  if (row.databasePasswordSealed === null) {
    return undefined;
  }
  const secrets = createSecrets(config.auth.secret, config.auth.previousSecret);
  return secrets.open("workspace-database", row.databasePasswordSealed);
}
