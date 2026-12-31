import { sayWhereNobodyIsLeft } from "../auth/administrators.js";
import type { Secrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import {
  findMemberDirectory,
  noteDirectoryFailed,
  noteDirectoryRead,
  noteDirectoryUnconnected,
  syncWorkspaceDirectory,
} from "../db/queries/member-directories.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { DirectoryError, type WorkspaceDirectory } from "../ports/workspace-directory.js";

/** How often the Workspace's directory is read, as often as the organization at the git host is. */
export const DIRECTORY_SYNC_INTERVAL_MS = 10 * 60_000;

/**
 * Keeps the people a Workspace domain let in as the Workspace's directory has them (ADR-0242):
 * read whole on a schedule with the grant an administrator connected, those suspended,
 * archived or gone are deactivated, and those a reading had out and that are in again let back
 * in, by the account's id. Where the deployment names a domain and nobody connected the
 * directory, the administrators are told once. A pass that cannot read the directory, or reads
 * nobody in, changes nothing and is kept, and told after hours of it (ADR-0243); one pass runs
 * at a time. The worker runs it, and so does the `api` role when told to carry the worker's
 * work; an administrator's "read now" runs a pass too. The grant is opened for the pass and
 * never logged.
 */
export class WorkspaceDirectorySync {
  readonly #database: Database;
  readonly #directory: WorkspaceDirectory;
  readonly #domain: string;
  readonly #secrets: Secrets;
  readonly #workspaceId: () => Promise<string>;
  readonly #clock: Clock;
  readonly #logger: Logger;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly database: Database;
    readonly directory: WorkspaceDirectory;
    /** The Workspace domain the deployment names. */
    readonly domain: string;
    readonly secrets: Secrets;
    readonly workspaceId: () => Promise<string>;
    readonly clock: Clock;
    readonly logger: Logger;
  }) {
    this.#database = options.database;
    this.#directory = options.directory;
    this.#domain = options.domain;
    this.#secrets = options.secrets;
    this.#workspaceId = options.workspaceId;
    this.#clock = options.clock;
    this.#logger = options.logger;
  }

  /** One pass. Resolves when it is done, or given up on. */
  sync(): Promise<void> {
    this.#running = this.#running.then(async () => {
      try {
        await this.#pass();
      } catch (error) {
        this.#logger.warn(
          { err: error, domain: this.#domain },
          "the Workspace's directory could not be read; nothing changed",
        );
      }
    });
    return this.#running;
  }

  async #pass(): Promise<void> {
    const database = this.#database;
    const domain = this.#domain;
    const workspaceId = await this.#workspaceId();
    const now = this.#clock.now();
    const row = await findMemberDirectory(database, workspaceId, "google");
    if (row === undefined || row.token === null) {
      // Members of the domain are vouched for at sign-in alone, and nobody who left is put out.
      if (await noteDirectoryUnconnected(database, { workspaceId, domain, now })) {
        this.#logger.info(
          { domain },
          "the Workspace's directory is not connected; the administrators were told",
        );
      }
      return;
    }
    const grant = this.#secrets.open("directory-grant", row.token);
    if (grant === undefined) {
      // Sealed under a secret this deployment does not have: as good as taken back.
      await noteDirectoryFailed(database, { workspaceId, host: "google", failure: "revoked", now });
      this.#logger.warn(
        { domain },
        "the grant of the Workspace's directory does not open with this deployment's secret; connect it again",
      );
      return;
    }
    try {
      const accounts = await this.#directory.listUsers(
        await this.#directory.accessFor(grant),
        domain,
      );
      const activeIds = accounts.filter((account) => account.active).map((one) => one.accountId);
      if (activeIds.length === 0) {
        // A Workspace has its administrators at least: nobody in is a reading gone wrong.
        const told = await noteDirectoryFailed(database, {
          workspaceId,
          host: "google",
          failure: "empty",
          now,
        });
        this.#logger.warn(
          { domain, listed: accounts.length, told },
          "the Workspace's directory listed nobody in; nothing changed",
        );
        return;
      }
      const changed = await syncWorkspaceDirectory(database, {
        workspaceId,
        domain,
        activeIds,
        now,
      });
      await noteDirectoryRead(database, {
        workspaceId,
        host: "google",
        members: activeIds.length,
        now,
      });
      this.#logger.info(
        {
          domain,
          members: activeIds.length,
          deactivated: changed.deactivated.length,
          reactivated: changed.reactivated.length,
        },
        "the Workspace's directory was read",
      );
      await sayWhereNobodyIsLeft(database, workspaceId, changed, this.#logger);
    } catch (error) {
      if (!(error instanceof DirectoryError)) {
        throw error;
      }
      const told = await noteDirectoryFailed(database, {
        workspaceId,
        host: "google",
        failure: error.kind,
        now,
      });
      this.#logger.warn(
        { err: error, kind: error.kind, domain, told },
        "the Workspace's directory could not be read; nothing changed",
      );
    }
  }

  start(intervalMs: number): void {
    if (this.#timer === undefined) {
      this.#timer = setInterval(() => void this.sync(), intervalMs);
      this.#timer.unref();
    }
  }

  /** Stops the timer and waits for a pass that is under way. */
  async close(): Promise<void> {
    clearInterval(this.#timer);
    this.#timer = undefined;
    await this.#running;
  }
}
