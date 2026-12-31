import type { ControlDatabase } from "../db/control/client.js";
import { isOperatorAccount } from "../db/control/operators.js";
import type { Logger } from "../logger.js";
import type { OperatesDeployment } from "../ports/operators.js";

// Whether a member of a workspace operates the deployment it is one of (ADR-0367): what no
// workspace's database says, asked of the control database for what an administrator may do only
// where they operate it too (ADR-0406).

/** How long it is waited for: a page an administrator opens asks, and is not held up by a control database that is away. */
const ANSWERED_WITHIN_MS = 1_000;

/**
 * Asks the control database, by the account and never by a login. Where it does not answer in
 * time, or at all, the account operates nothing: that is said in the log, and nothing fails.
 */
export function operatesThrough(
  control: ControlDatabase,
  logger: Pick<Logger, "warn">,
  withinMs: number = ANSWERED_WITHIN_MS,
): OperatesDeployment {
  return async (account) => {
    const late = Promise.withResolvers<never>();
    const timer = setTimeout(
      () => late.reject(new Error("the control database did not answer in time")),
      withinMs,
    );
    try {
      return await Promise.race([isOperatorAccount(control, account), late.promise]);
    } catch (error) {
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
