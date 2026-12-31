import type { WorkspacesConfig } from "../config/config.js";
import { createDatabase } from "../db/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { getSchemaStatus } from "../db/migrate.js";
import { takeStillnessOut } from "../db/queries/stillness.js";
import type { Logger } from "../logger.js";
import type { NotOpened } from "../operator/ports.js";
import { workspaceConfigOf } from "./unit-config.js";

// What is done inside a workspace that is opened again before the registry says that it is
// served (ADR-0407): the time it stood still is taken out of its dates, over a connection of its
// own that is closed after.

/**
 * Takes the time a workspace was not served, since `since`, out of its dates. Answers what kept
 * it from that, with nothing changed in the workspace, or nothing once it is so; never rejects.
 */
export type TakeStillnessOut = (
  row: WorkspaceRow,
  still: { readonly since: Date; readonly now: Date },
) => Promise<NotOpened | undefined>;

export function stillnessTaker(options: {
  readonly config: WorkspacesConfig;
  readonly logger: Logger;
  readonly applicationName: string;
  /** Aborted when the time the process has to end is over: what is asked of the workspace is cut off then. */
  readonly over?: AbortSignal | undefined;
}): TakeStillnessOut {
  const { config, logger, applicationName, over } = options;
  return async (row, still) => {
    const unit = workspaceConfigOf(config, row);
    if (unit === undefined) {
      return "keys";
    }
    const database = createDatabase({
      connectionString: unit.database.url,
      ca: unit.database.ca,
      maxConnections: 1,
      applicationName,
      over,
    });
    try {
      if (!(await database.ping())) {
        return "unreachable";
      }
      if (!(await getSchemaStatus(database)).current) {
        return "schema";
      }
      await takeStillnessOut(database, still);
      return undefined;
    } catch (error) {
      logger.warn({ err: error, workspace: row.id }, "a workspace's dates could not be moved on");
      return "unreachable";
    } finally {
      await database.close();
    }
  };
}
