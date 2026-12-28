import { MAX_TOKENS_PER_PERSON } from "@skillcdn/console/api";
import { browserSaidOf } from "@skillcdn/core";
import { pino } from "pino";
import { systemClock } from "../adapters/system-clock.js";
import { Sessions } from "../auth/sessions.js";
import { Tokens } from "../auth/tokens.js";
import { createDatabase, type Database } from "../db/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { type PersonRecord, savePerson } from "../db/queries/people.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { openWorkspaceKeys } from "../tenancy/keys.js";
import type { Deployment } from "./workspaces.js";

// Test support: a member of one workspace of a test's deployment, signed in by writing what a
// sign-in writes into that workspace's own database, as its own role. A deployment that holds
// several workspaces asks no provider in a workspace's unit. Not compiled.

/** Lets `login` into the workspace as a first sign-in would, and answers what is made for them there. */
async function letIn(
  deployment: Deployment,
  row: WorkspaceRow,
  login: string,
  make: (database: Database, person: PersonRecord) => Promise<string>,
): Promise<string> {
  const keys = openWorkspaceKeys(deployment.config, row);
  if (keys === undefined) {
    throw new Error(`what the control database keeps sealed of ${row.slug} did not open`);
  }
  const database = createDatabase({
    connectionString: keys.databaseUrl,
    maxConnections: 1,
    applicationName: "console-test",
  });
  try {
    const now = new Date();
    const board = await ensureWorkspace(database, { name: row.name, now, rename: false });
    const saved = await savePerson(database, {
      workspaceId: board.id,
      host: "gh",
      account: {
        // The account at the host is the login's own, whichever workspace asks.
        hostAccountId: `account-of-${login}`,
        login,
        name: undefined,
        avatarUrl: undefined,
      },
      source: "listed",
      now,
    });
    if (typeof saved === "string") {
      throw new Error(`${login} was not let into ${row.slug}: ${saved}`);
    }
    return await make(database, saved.person);
  } finally {
    await database.close();
  }
}

/**
 * A token of `login`'s in the workspace: what a command presents. The workspace's first
 * administrator (`ada`, as a test's deployment makes them) becomes one by it.
 */
export const tokenIn = (
  deployment: Deployment,
  row: WorkspaceRow,
  login = "ada",
): Promise<string> =>
  letIn(deployment, row, login, async (database, person) => {
    const tokens = new Tokens({
      database,
      clock: systemClock,
      logger: pino({ level: "silent" }),
      limit: MAX_TOKENS_PER_PERSON,
    });
    return (await tokens.issue(person, { name: "test", ttlMs: undefined })).secret;
  });

/** What a command signed in as the account itself presents: an agent account reads its secrets with it, and with no token. */
export const commandSessionIn = (
  deployment: Deployment,
  row: WorkspaceRow,
  login: string,
): Promise<string> =>
  letIn(deployment, row, login, async (database, person) => {
    const { sessionTtlMs, sessionHistoryMs } = deployment.config.auth;
    const sessions = new Sessions({
      database,
      clock: systemClock,
      logger: pino({ level: "silent" }),
      ttlMs: sessionTtlMs,
      historyMs: sessionHistoryMs,
      secure: true,
    });
    const client = { said: browserSaidOf(new Headers()), address: undefined };
    return (await sessions.startCommand(person, "test", client)).secret;
  });
