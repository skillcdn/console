import type { WorkspacesConfig } from "../config/config.js";
import { type ControlDatabase, controlAs } from "../db/control/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import type { MakingBegun } from "../operator/ports.js";
import type { Clock } from "../ports/clock.js";
import type { Stop } from "../stop.js";
import { type NewWorkspace, type Provisioned, provisionWorkspace } from "./provision.js";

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
