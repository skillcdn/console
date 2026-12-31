import { hostOfLogin } from "@skillcdn/console/api";
import { systemClock } from "../adapters/system-clock.js";
import { unofferedSaid } from "../auth/offered.js";
import type { Config } from "../config/config.js";
import { createDatabase, type DatabaseOptions } from "../db/client.js";
import { getSchemaStatus } from "../db/migrate.js";
import { administratorsWaiting } from "../db/queries/administering.js";
import {
  grantAdministrator,
  listAdministrators,
  revokeAdministrator,
} from "../db/queries/admins.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { APP_NAME } from "../version.js";

/**
 * Who administers the workspace, kept by the operator from the image (ADR-0244): `admin list`,
 * `admin grant <login>` and `admin revoke <login>`, run by hand where the database is reachable,
 * as `migrate` and `verify` are. The first administrator is made so, and one put back where
 * nobody who administers can sign in any more; everyone else is the People page's. A login at
 * the git host, or an address at Google, as `ADMINS` named them: one nobody has signed in with is
 * let in and made an administrator at its first sign-in. Every change is told to the board, by
 * nobody. What it did is written for whoever runs it, one line, on the standard output; a
 * refusal on the standard error, and answered `refused`.
 */
export const ADMIN_USAGE = "admin list | admin grant <login> | admin revoke <login>";

/** A login at the git host, or an address at Google, as `ADMINS` read one. */
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$|^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

export type AdminAnswer =
  { readonly usage: string } | { readonly said: string; readonly refused: boolean };

/** What the words after `admin` ask for, or why they are not read. */
export function adminStep(
  args: readonly string[],
):
  | { readonly step: "list" }
  | { readonly step: "grant" | "revoke"; readonly login: string }
  | { readonly usage: string } {
  const [step, login, ...rest] = args;
  if (step === "list" && login === undefined) {
    return { step: "list" };
  }
  if ((step === "grant" || step === "revoke") && login !== undefined && rest.length === 0) {
    return LOGIN.test(login)
      ? { step, login }
      : { usage: `${login} is no login at the git host and no address at Google` };
  }
  return { usage: ADMIN_USAGE };
}

export async function runAdmin(
  config: Config,
  args: readonly string[],
  {
    over,
    signIn = config.auth,
  }: Pick<DatabaseOptions, "over"> & {
    /** Where people sign in: a workspace's own configuration names no provider, since its deployment's front door signs in for it. */
    readonly signIn?: Parameters<typeof unofferedSaid>[0];
  } = {},
): Promise<AdminAnswer> {
  const asked = adminStep(args);
  if ("usage" in asked) {
    return asked;
  }
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: 2,
    applicationName: `${APP_NAME}-admin`,
    over,
  });
  try {
    // Before anything is written: a database that `migrate` has not brought to this build is
    // said so, and not answered by a query that fails on a column it lacks.
    const schema = await getSchemaStatus(database);
    if (!schema.current) {
      return {
        said: `the database is not reachable, or does not hold this build's schema yet (${schema.expected}): run migrate first`,
        refused: true,
      };
    }
    const now = systemClock.now();
    // The workspace as the `api` role makes it, and its name left as it is.
    const workspace = await ensureWorkspace(database, {
      name: config.workspace.name,
      now,
      rename: false,
    });
    if (asked.step === "list") {
      const { people, waiting } = await listAdministrators(database, workspace.id);
      const lines = [
        // Nobody, where a grant waits, is said so as not to send whoever reads it to grant again.
        ...(people.length === 0
          ? [
              waiting.length === 0
                ? "nobody administers the workspace: make the first with admin grant <login>"
                : "no administrator has signed in yet",
            ]
          : [
              "administrators:",
              ...people.map(
                (one) =>
                  `  ${one.login} (${one.host}, ${one.kind === "agent" ? "agent account" : "person"}${
                    one.status === "active" ? "" : `, ${one.status}`
                  }${one.came ? "" : ", never signed in"})`,
              ),
            ]),
        ...(waiting.length === 0
          ? []
          : [
              "made administrators at their first sign-in:",
              ...waiting.map((one) => `  ${one.login} (${one.host})`),
            ]),
      ];
      return { said: lines.join("\n"), refused: false };
    }
    const host = hostOfLogin(asked.login);
    const input = { workspaceId: workspace.id, host, login: asked.login, now };
    if (asked.step === "grant") {
      const nobodys = unofferedSaid(signIn, asked.login);
      if (nobodys !== undefined) {
        return { said: nobodys, refused: true };
      }
      const outcome = await grantAdministrator(database, input);
      switch (outcome) {
        case "granted":
          return { said: `${asked.login} administers the workspace now`, refused: false };
        case "already":
          return { said: `${asked.login} administers the workspace already`, refused: false };
        case "listed":
          return {
            said: `${asked.login} is let in, and made an administrator at the first sign-in`,
            refused: false,
          };
        case "deactivated":
          return {
            said: `${asked.login} is deactivated: an administrator takes them back in on the People page first`,
            refused: true,
          };
        case "ambiguous":
          return {
            said: `two members carry ${asked.login}, one renamed at the host since their last sign-in: grant it once they have signed in again, or on the People page`,
            refused: true,
          };
      }
    }
    const outcome = await revokeAdministrator(database, input);
    switch (outcome) {
      case "revoked":
        return { said: `${asked.login} is a member now`, refused: false };
      case "unlisted":
        return {
          said: `the grant to ${asked.login}, who never signed in, is taken back`,
          refused: false,
        };
      case "none":
        return { said: `${asked.login} administers nothing here`, refused: true };
      case "last": {
        const waiting = await administratorsWaiting(database, workspace.id);
        return {
          said: `${asked.login} is the last who administers the workspace: grant another first${
            waiting.length === 0
              ? ""
              : `, who then signs in (${waiting.join(", ")} never did, and does not count)`
          }`,
          refused: true,
        };
      }
      case "ambiguous":
        return {
          said: `two administrators carry ${asked.login}, one renamed at the host since their last sign-in: take the role back on the People page`,
          refused: true,
        };
    }
  } finally {
    await database.close();
  }
}
