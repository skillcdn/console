import type { ControlDatabase } from "../db/control/client.js";
import { isOperatorAccount } from "../db/control/operators.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { OperatesDeployment } from "../ports/operators.js";

// Whether a member of a workspace operates the deployment it is one of (ADR-0367): what no
// workspace's database says, asked of the control database for what an administrator may do only
// where they operate it too (ADR-0406).

/** How long it is waited for where something is to be done by it. */
const ANSWERED_WITHIN_MS = 1_000;
/** How long where a page only says it: every page an administrator opens asks, and none is held up. */
const BRIEFLY_WITHIN_MS = 200;
/** For how long a page is told no, and nothing is asked for it, after a question that was not answered. */
const SILENT_FOR_MS = 15_000;

/**
 * Asks the control database, by the account and never by a login. Where it does not answer in
 * time, or at all, the account operates nothing: that is said in the log, and nothing fails.
 * What is to be done by the answer asks anew each time, whatever was not answered before.
 */
export function operatesThrough(
  control: ControlDatabase,
  logger: Pick<Logger, "warn">,
  clock: Clock,
  withinMs: number = ANSWERED_WITHIN_MS,
): OperatesDeployment {
  let silentUntil = 0;
  return async (account, briefly) => {
    if (briefly === true && clock.now().getTime() < silentUntil) {
      return false;
    }
    const late = Promise.withResolvers<never>();
    const timer = setTimeout(
      () => late.reject(new Error("the control database did not answer in time")),
      briefly === true ? Math.min(withinMs, BRIEFLY_WITHIN_MS) : withinMs,
    );
    try {
      const operates = await Promise.race([isOperatorAccount(control, account), late.promise]);
      silentUntil = 0;
      return operates;
    } catch (error) {
      silentUntil = clock.now().getTime() + SILENT_FOR_MS;
      logger.warn(
        { err: error },
        "whether a member operates the deployment could not be read: they are answered as one who does not",
      );
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
}
