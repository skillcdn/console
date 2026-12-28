import type { WorkspacesConfig } from "../config/config.js";
import { type ControlDatabase, controlAs } from "../db/control/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import type { MakingBegun } from "../operator/ports.js";
import type { Clock } from "../ports/clock.js";
import type { Stop } from "../stop.js";
import { type NewWorkspace, type Provisioned, provisionWorkspace } from "./provision.js";
import { removeWorkspace } from "./removal.js";

// The making of a workspace asked for from a page (ADR-0367): the same making as the operator's
// word runs (`provision.ts`), begun in this process and watched from any. Whoever asked is
// answered once the workspace has a row, or with why none was made; how it goes from there is
// read from the row. A process that ends in the middle leaves the workspace half made, as a
// word that was interrupted does, and asking again goes on with it.

/** How long a making asked for from a page waits for another's end before it says so. */
const PAGE_LOCK_WAIT_MS = 10_000;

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
  remove(
    operatorId: string,
    slug: string,
  ): Promise<{ readonly begun: true } | { readonly refused: string }>;
  /** Resolves once the makings under way have ended, or the process's grace is `over`, whichever is first. */
  close(over: Stop["over"]): Promise<void>;
}

export function createMakings(options: {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly clock: Clock;
  readonly lockWaitMs?: number | undefined;
}): Makings {
  const { config, control, logger, clock } = options;
  const underWay = new Set<Promise<void>>();

  return {
    begin(operatorId, asked, ended) {
      return new Promise<MakingBegun>((resolve, reject) => {
        const making = provisionWorkspace(
          {
            config,
            control: operatorId === undefined ? control : controlAs(control, operatorId),
            now: clock.now(),
            clock,
            lockWaitMs: options.lockWaitMs ?? PAGE_LOCK_WAIT_MS,
            onBegun: (workspace: WorkspaceRow) => resolve({ begun: workspace }),
          },
          asked,
        )
          .then(async (made) => {
            if (made.outcome === "refused") {
              resolve({ refused: made.said, step: made.step });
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
            logger.error({ err: error }, "the making of a workspace failed");
            // Where it has begun already this says nothing: the row stays as it stood.
            reject(error);
          })
          .finally(() => underWay.delete(making));
        underWay.add(making);
      });
    },
    remove(operatorId, slug) {
      return new Promise((resolve, reject) => {
        const removal = removeWorkspace(
          {
            config,
            control: controlAs(control, operatorId),
            logger,
            now: clock.now(),
            lockWaitMs: options.lockWaitMs ?? PAGE_LOCK_WAIT_MS,
            afterStep: async (step) => {
              if (step === "state") {
                resolve({ begun: true });
              }
            },
          },
          slug,
        )
          .then(({ said, refused }) => {
            if (refused) {
              logger.warn({ said }, "a workspace was not taken away");
              // Where it has begun already this says nothing: the row stays as it stood.
              resolve({ refused: said });
            } else {
              logger.info("a workspace is taken away");
              // One whose taking in stopped before anything was handed over is given up in one
              // step, and never comes to be served to nobody: it was so all along.
              resolve({ begun: true });
            }
          })
          .catch((error: unknown) => {
            logger.error({ err: error }, "the taking away of a workspace failed");
            reject(error);
          })
          .finally(() => underWay.delete(removal));
        underWay.add(removal);
      });
    },
    async close(over) {
      if (underWay.size === 0) {
        return;
      }
      logger.info({ makings: underWay.size }, "waiting for the workspaces that are being made");
      await new Promise<void>((resolve) => {
        const done = (): void => resolve();
        over.addEventListener("abort", done, { once: true });
        void Promise.all(underWay).then(done);
        if (over.aborted) {
          done();
        }
      });
    },
  };
}
