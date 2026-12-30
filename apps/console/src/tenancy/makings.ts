import type { WorkspacesConfig } from "../config/config.js";
import { type ControlDatabase, controlAs } from "../db/control/client.js";
import { holdMakingLock, oneAtATime, type TakeMakingLock } from "../db/control/making.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import type { MakingBegun, OperatorPorts } from "../operator/ports.js";
import type { Clock } from "../ports/clock.js";
import type { Stop } from "../stop.js";
import { type NewWorkspace, type Provisioned, provisionWorkspace } from "./provision.js";
import { removeWorkspace } from "./removal.js";

// The making of a workspace asked for from a page (ADR-0367): the same making as the operator's
// word runs (`provision.ts`), begun in this process and watched from any. Whoever asked is
// answered once the workspace has a row, or with why none was made; how it goes from there is
// read from the row. A process that ends in the middle leaves the workspace half made, as a
// word that was interrupted does, and asking again goes on with it: where the grace of its end
// is over, every session of the making ends at the server too, and nothing goes on there.

/** How long a making asked for from a page waits for another's end before it says so. */
const PAGE_LOCK_WAIT_MS = 10_000;
/** How long what was cut off is waited for, its sessions at the server among it: less than a process whose grace is over has left (`stop.ts`). */
const CUT_MS = 400;

export interface Makings {
  /** Begins a making in the name of an operator, or of nobody: whoever was invited is no operator. */
  begin(
    operatorId: string | undefined,
    asked: NewWorkspace,
    ended?: (made: Provisioned) => Promise<void>,
  ): Promise<MakingBegun>;
  /**
   * Begins to take a workspace away in the name of an operator, or goes on with one that stopped
   * half-way: resolves once it is served to nobody, or with why nothing was begun.
   */
  readonly remove: OperatorPorts["remove"];
  /** Resolves once the makings under way have ended, of themselves or cut off at the end of the process's grace. */
  close(): Promise<void>;
}

export function createMakings(options: {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly clock: Clock;
  /** When the time of the process is over, which `control` was handed as well. */
  readonly over: Stop["over"];
  readonly lockWaitMs?: number | undefined;
  /** How the making's lock is come by; left out, at the control database, one at a time of this process. */
  readonly takeLock?: TakeMakingLock | undefined;
}): Makings {
  const { config, control, logger, clock, over } = options;
  const underWay = new Set<Promise<void>>();
  const takeLock = oneAtATime(
    options.takeLock ??
      ((waitMs) => holdMakingLock(config.control.url, { ca: config.database.ca, waitMs, over })),
  );
  /** The invitations a making is being begun by, each until it has begun or did not. */
  const begins = new Map<string, Promise<unknown>>();
  /** Says why one ended with nothing answered: cut off, it is the next process's, and no failure. */
  const sayEnded = (what: string, error: unknown): void => {
    if (over.aborted) {
      logger.warn(`${what} was cut off as the process ended: asking again goes on with it`);
    } else {
      logger.error({ err: error }, `${what} failed`);
    }
  };

  return {
    async begin(operatorId, asked, ended) {
      const invited = asked.invitation?.id;
      const first = invited === undefined ? undefined : begins.get(invited);
      if (first !== undefined) {
        // One link asks for one workspace, however often it is asked with: what the first comes to is read by all of them.
        await first.catch(() => {});
        return {
          refused: "it was asked for by the same invitation at the same moment",
          step: "control",
          why: "busy",
        };
      }
      const begin = new Promise<MakingBegun>((resolve, reject) => {
        const making = provisionWorkspace(
          {
            config,
            control: operatorId === undefined ? control : controlAs(control, operatorId),
            now: clock.now(),
            clock,
            lockWaitMs: options.lockWaitMs ?? PAGE_LOCK_WAIT_MS,
            takeLock,
            over,
            onBegun: (workspace: WorkspaceRow) => resolve({ begun: workspace }),
          },
          asked,
        )
          .then(async (made) => {
            if (made.outcome === "refused") {
              // The page answers that the log has why: what is said names things of the server's.
              logger.warn(
                { slug: asked.slug, step: made.step, said: made.said },
                "a workspace was not begun",
              );
              resolve({ refused: made.said, step: made.step, why: made.why });
            } else if (made.outcome === "failed") {
              logger.warn(
                { workspace: made.workspaceId, step: made.step },
                "the making of a workspace stopped at a step",
              );
            } else {
              logger.info({ workspace: made.workspace.id }, "a workspace is made");
            }
            await ended?.(made);
          })
          .catch((error: unknown) => {
            sayEnded("the making of a workspace", error);
            // Where it has begun already this says nothing: the row stays as it stood.
            reject(error);
          })
          .finally(() => underWay.delete(making));
        underWay.add(making);
      });
      if (invited === undefined) {
        return await begin;
      }
      begins.set(invited, begin);
      try {
        return await begin;
      } finally {
        begins.delete(invited);
      }
    },
    remove(operatorId, slug, seen) {
      return new Promise((resolve, reject) => {
        const removal = removeWorkspace(
          {
            config,
            control: controlAs(control, operatorId),
            logger,
            now: clock.now(),
            lockWaitMs: options.lockWaitMs ?? PAGE_LOCK_WAIT_MS,
            takeLock,
            over,
            afterStep: async (step) => {
              if (step === "state") {
                resolve({ begun: true });
              }
            },
          },
          slug,
          seen,
        )
          .then(({ said, refused, why }) => {
            if (refused) {
              logger.warn({ said }, "a workspace was not taken away");
              // Where it has begun already this says nothing: the row stays as it stood.
              resolve({ refused: said, why });
            } else {
              logger.info("a workspace is taken away");
              // One whose taking in stopped before anything was handed over is given up in one
              // step, and never comes to be served to nobody: it was so all along.
              resolve({ begun: true });
            }
          })
          .catch((error: unknown) => {
            sayEnded("the taking away of a workspace", error);
            reject(error);
          })
          .finally(() => underWay.delete(removal));
        underWay.add(removal);
      });
    },
    async close() {
      if (underWay.size === 0) {
        return;
      }
      logger.info({ makings: underWay.size }, "waiting for the workspaces that are being made");
      await new Promise<void>((resolve) => {
        const done = (): void => resolve();
        const cut = (): void => void setTimeout(done, CUT_MS).unref();
        void Promise.all(underWay).then(done);
        if (over.aborted) {
          cut();
        } else {
          over.addEventListener("abort", cut, { once: true });
        }
      });
    },
  };
}
