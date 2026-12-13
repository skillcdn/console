import type { Database } from "../db/client.js";
import { listFormerAdmins, personAdministers } from "../db/queries/admins.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";

// What the `api` role says of the workspace's administrators when it starts (ADR-0244). They
// are the database's: the operator makes them with `admin grant`, run from the image, and an
// administrator on the People page. `ADMINS` is given up: the logins it still names that nobody
// signed in with are listed once, as `admin grant` lists them, and the setting is then said to
// be taken out at every start. Nothing here stops the process: it says what to do, and goes on.

export async function sayHowAdministratorsStand(options: {
  readonly database: Database;
  readonly workspaceId: () => Promise<string>;
  /** The logins `ADMINS` still names. */
  readonly formerAdmins: readonly string[];
  readonly clock: Clock;
  readonly logger: Logger;
}): Promise<void> {
  const { database, formerAdmins, clock, logger } = options;
  try {
    const workspaceId = await options.workspaceId();
    if (formerAdmins.length > 0) {
      const listed = await listFormerAdmins(database, {
        workspaceId,
        logins: formerAdmins,
        now: clock.now(),
      });
      logger.warn(
        listed === undefined ? {} : { listed },
        listed === undefined
          ? "ADMINS is no longer read: administrators are kept in the database (admin grant, the People page); take the setting out"
          : "ADMINS is no longer read: the logins it names that nobody had signed in with are listed as administrators, once; administrators are kept in the database (admin grant, the People page); take the setting out",
      );
    }
    if (!(await personAdministers(database, workspaceId))) {
      logger.warn(
        "no person administers the workspace yet: make the first with admin grant <login>, run from the image (deploy/README.md, The first administrator)",
      );
    }
  } catch (error) {
    logger.warn({ err: error }, "how the administrators stand could not be read");
  }
}
