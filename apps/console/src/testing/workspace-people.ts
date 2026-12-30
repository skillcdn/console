import { MAX_TOKENS_PER_PERSON } from "@skillcdn/console/api";
import { browserSaidOf } from "@skillcdn/core";
import { pino } from "pino";
import { systemClock } from "../adapters/system-clock.js";
import { createSecrets } from "../auth/secrets.js";
import { Sessions } from "../auth/sessions.js";
import { Tokens } from "../auth/tokens.js";
import { createDatabase, type Database } from "../db/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { erasePerson } from "../db/queries/erasure.js";
import { type PersonRecord, savePerson } from "../db/queries/people.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { OperatorSessions } from "../operator/sessions.js";
import { openWorkspaceKeys } from "../tenancy/keys.js";
import { Visitors } from "../tenancy/visitors.js";
import type { Deployment } from "./workspaces.js";

// Test support: members of one workspace of a test's deployment, signed in by writing what a
// sign-in writes into that workspace's own database, as its own role. A deployment that holds
// several workspaces asks no provider in a workspace's unit. Not compiled.

/** A member signed in every way there is one. */
export interface SignedIn {
  readonly id: string;
  /** What a browser of theirs sends as its `cookie`. */
  readonly cookie: string;
  /** The secret of a token an agent of theirs works with. */
  readonly token: string;
  /** The secret of the command signed in as an agent account itself, which its runner presents; a person's lets nobody in. */
  readonly command: string;
}

/** Opens the workspace's own database for as long as `work` takes, as its own role. */
async function within<T>(
  deployment: Deployment,
  row: WorkspaceRow,
  work: (at: {
    readonly database: Database;
    readonly person: (login: string) => Promise<PersonRecord>;
    readonly sessions: Sessions;
    readonly tokens: Tokens;
  }) => Promise<T>,
): Promise<T> {
  const keys = openWorkspaceKeys(deployment.config, row);
  if (keys === undefined) {
    throw new Error(`what the control database keeps sealed of ${row.slug} did not open`);
  }
  const database = createDatabase({
    connectionString: keys.databaseUrl,
    maxConnections: 1,
    applicationName: "console-test",
    connectTimeoutMs: 30_000,
  });
  try {
    const logger = pino({ level: "silent" });
    return await work({
      database,
      // Lets a login in as a sign-in would; the workspace's first administrator, `ada` as a
      // test's deployment makes them, becomes one by it.
      person: async (login) => {
        const now = new Date();
        const board = await ensureWorkspace(database, { name: row.name, now, rename: false });
        const saved = await savePerson(database, {
          workspaceId: board.id,
          host: "gh",
          account: {
            hostAccountId: accountOf(login).accountId,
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
        return saved.person;
      },
      sessions: new Sessions({
        database,
        clock: systemClock,
        logger,
        ttlMs: deployment.config.auth.sessionTtlMs,
        historyMs: deployment.config.auth.sessionHistoryMs,
        secure: true,
      }),
      tokens: new Tokens({ database, clock: systemClock, logger, limit: MAX_TOKENS_PER_PERSON }),
    });
  } finally {
    await database.close();
  }
}

/** The account a login is at the provider, which is one whichever workspace asks. */
export const accountOf = (login: string) =>
  ({ provider: "gh", accountId: `account-of-${login}`, login }) as const;

const cookieIn = (setCookie: string): string => setCookie.slice(0, setCookie.indexOf(";"));

/** What a browser sends of whoever the provider said is at the front door (ADR-0368), a member of any workspace or of none. */
export const visitorAt = ({ config }: Deployment, login: string): string =>
  cookieIn(
    new Visitors({
      secrets: createSecrets(config.auth.secret),
      clock: systemClock,
      secure: true,
    }).begin(accountOf(login)),
  );

/** What a browser of an operator of the deployment sends (ADR-0367), whose login was granted that. */
export async function operatorAt({ control }: Deployment, login: string): Promise<string> {
  const started = await new OperatorSessions({ control, clock: systemClock, secure: true }).start(
    accountOf(login),
  );
  if (started === undefined) {
    throw new Error(`${login} was granted no operating of the deployment`);
  }
  return cookieIn(started);
}

/** A client that says nothing of itself. */
const CLIENT = { said: browserSaidOf(new Headers()), address: undefined };

/** Lets `login` into the workspace as a sign-in would, and answers a token of theirs: what a command presents. */
export function tokenIn(deployment: Deployment, row: WorkspaceRow, login = "ada"): Promise<string> {
  return within(deployment, row, async ({ person, tokens }) => {
    const { secret } = await tokens.issue(await person(login), { name: "test", ttlMs: undefined });
    return secret;
  });
}

/**
 * Lets `login` into the workspace, takes them out as `takeOut` does, and has `ada` erase them: the
 * first step of it alone, as where the request ended there. Answers their id.
 */
export const erasingIn = (
  deployment: Deployment,
  row: WorkspaceRow,
  login: string,
  takeOut: (id: string) => Promise<unknown>,
): Promise<string> =>
  within(deployment, row, async ({ database, person }) => {
    const ada = await person("ada");
    const { id } = await person(login);
    await takeOut(id);
    await erasePerson(database, {
      workspaceId: ada.workspaceId,
      actor: { id: ada.id },
      personId: id,
      now: new Date(),
    });
    return id;
  });

/** What a command signed in as the account itself presents: an agent account reads its secrets with it, and with no token. */
export const commandSessionIn = (
  deployment: Deployment,
  row: WorkspaceRow,
  login: string,
): Promise<string> =>
  within(
    deployment,
    row,
    async ({ person, sessions }) =>
      (await sessions.startCommand(await person(login), "test", CLIENT)).secret,
  );

/** Lets `login` into the workspace, and signs them in every way there is one. */
export function signedInTo(
  deployment: Deployment,
  row: WorkspaceRow,
  login = "ada",
): Promise<SignedIn> {
  return within(deployment, row, async ({ person, sessions, tokens }) => {
    const who = await person(login);
    const cookie = await sessions.start(who, CLIENT, "gh");
    const { secret } = await tokens.issue(who, { name: "test", ttlMs: undefined });
    const command = await sessions.startCommand(who, "console", CLIENT);
    return {
      id: who.id,
      cookie: cookieIn(cookie),
      token: secret,
      command: command.secret,
    };
  });
}
