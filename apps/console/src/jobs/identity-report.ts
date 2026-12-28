import type { ProviderKey } from "@skillcdn/console/api";
import type { Database } from "../db/client.js";
import { listSignInAccounts } from "../db/queries/people.js";
import type { Logger } from "../logger.js";

/** How often a workspace that is in use says again which accounts are in it. */
export const IDENTITY_REPORT_INTERVAL_MS = 5 * 60_000;

/** An account a member signs in with: the provider, and the provider's own id for it. */
export interface MemberAccount {
  readonly provider: ProviderKey;
  readonly accountId: string;
}

/**
 * Says which accounts are in this workspace, where the deployment holds several and its front
 * door lists somebody's workspaces for them (ADR-0368). Whole every time, and by a pass and not
 * by whoever removes a member: a member leaves by a page, by the organization at the git host,
 * by a directory or by an erasure, and each of those is told with this one reading of who is
 * left. It is handed to `tell`; where it is kept is nothing a workspace knows.
 */
export class IdentityReport {
  readonly #options: {
    readonly database: Database;
    readonly workspaceId: () => Promise<string>;
    readonly tell: (accounts: readonly MemberAccount[]) => Promise<void>;
    readonly logger: Logger;
  };
  #timer: ReturnType<typeof setInterval> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly database: Database;
    readonly workspaceId: () => Promise<string>;
    readonly tell: (accounts: readonly MemberAccount[]) => Promise<void>;
    readonly logger: Logger;
  }) {
    this.#options = options;
  }

  /** One pass. Resolves when it is done, or given up on: a failed pass is the next one's work. */
  sweep(): Promise<void> {
    this.#running = this.#running.then(async () => {
      const { database, workspaceId, tell, logger } = this.#options;
      try {
        await tell(await listSignInAccounts(database, await workspaceId()));
      } catch (error) {
        logger.warn({ err: error }, "which accounts are in the workspace was not said");
      }
    });
    return this.#running;
  }

  start(intervalMs: number = IDENTITY_REPORT_INTERVAL_MS): void {
    if (this.#timer === undefined) {
      this.#timer = setInterval(() => void this.sweep(), intervalMs);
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
