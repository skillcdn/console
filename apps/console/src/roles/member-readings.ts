import { createGoogleDirectory } from "../adapters/google-directory.js";
import type { Secrets } from "../auth/secrets.js";
import { DirectoryConnect } from "../auth/workspace-directory.js";
import type { Config } from "../config/config.js";
import type { Database } from "../db/client.js";
import type { MemberReadings } from "../http/directory-rest.js";
import { WorkspaceDirectorySync } from "../jobs/directory-sync.js";
import { OrganizationSync } from "../jobs/organization-sync.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { OrganizationDirectory } from "../ports/organization.js";
import type { WorkspaceDirectory } from "../ports/workspace-directory.js";

/** The passes of {@link MemberReadings}, as the roles start them on their timers. */
export interface MemberReadingJobs extends MemberReadings {
  readonly organization: OrganizationSync | undefined;
  readonly directory: WorkspaceDirectorySync | undefined;
}

/** The Workspace's directory at Google, where a Workspace domain is named: through the client people sign in with. */
export function workspaceDirectoryOf(
  config: Config,
  userAgent: string,
): WorkspaceDirectory | undefined {
  const google = config.auth?.google;
  if (google?.domain === undefined) {
    return undefined;
  }
  return createGoogleDirectory({
    clientId: google.clientId,
    clientSecret: google.clientSecret,
    userAgent,
  });
}

export function memberReadingsOf(input: {
  readonly database: Database;
  readonly workspaceId: () => Promise<string>;
  readonly organization: OrganizationDirectory | undefined;
  readonly directory: WorkspaceDirectory | undefined;
  /** The Workspace domain the deployment names, if it names one. */
  readonly domain: string | undefined;
  /** What the grant is sealed with; nothing where nobody signs in, and then nothing is read of Google. */
  readonly secrets: Secrets | undefined;
  /** Where people sign in, for the `api` role to connect the directory; left out by the worker. */
  readonly signIn?: { readonly origin: string; readonly secure: boolean } | undefined;
  readonly clock: Clock;
  readonly logger: Logger;
}): MemberReadingJobs {
  const { database, workspaceId, clock, logger, directory, domain, secrets } = input;
  const organization =
    input.organization === undefined
      ? undefined
      : new OrganizationSync({
          database,
          organization: input.organization,
          workspaceId,
          clock,
          logger,
        });
  if (directory === undefined || domain === undefined || secrets === undefined) {
    return { organization, directory: undefined, connect: undefined };
  }
  return {
    organization,
    directory: new WorkspaceDirectorySync({
      database,
      directory,
      domain,
      secrets,
      workspaceId,
      clock,
      logger,
    }),
    connect:
      input.signIn === undefined
        ? undefined
        : new DirectoryConnect({
            database,
            workspaceId,
            directory,
            domain,
            secrets,
            clock,
            logger,
            origin: input.signIn.origin,
            secure: input.signIn.secure,
          }),
  };
}
