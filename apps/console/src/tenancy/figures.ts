import { TROUBLE_DAYS } from "@skillcdn/console/front-door/api";
import type { WorkspacesConfig } from "../config/config.js";
import { createDatabase, SERVING_CONNECT_MS } from "../db/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { readFigures } from "../db/queries/figures.js";
import { RUNNER_UNHEARD_MS } from "../jobs/runner-watch.js";
import type { Logger } from "../logger.js";
import type { WorkspaceFigures } from "../operator/ports.js";
import type { Clock } from "../ports/clock.js";
import { APP_NAME } from "../version.js";
import { openWorkspaceKeys } from "./keys.js";
import { atMost } from "./several.js";
import { unservedOver } from "./unserved.js";

// The numbers of a workspace, read for its deployment's operator (ADR-0367): one short
// connection as the workspace's own role, a few statements over it, and the connection closed.
// It wakes nothing: no unit is built, no job starts and the workspace is not written down as
// used, so that looking at a workspace is never mistaken for somebody using it. What is
// answered is `WorkspaceFigures`, which holds counts and versions and nothing else.

const DAY_MS = 86_400_000;
/** How long an answer is given again before the workspace is read anew. */
const FIGURES_KEPT_MS = 30_000;
/** How many workspaces are read at once in a process: a page asks for each it lists. */
const READ_AT_ONCE = 4;
/** How long one statement of the reading may take: a page waits for it. */
const STATEMENT_MS = 5_000;
/** How many workspaces' answers are kept at most; the oldest goes first. */
const KEPT_AT_MOST = 1_000;

export interface FiguresOptions {
  readonly config: WorkspacesConfig;
  readonly logger: Logger;
  readonly clock: Clock;
  /** Aborted when the time the process has to end is over: a reading under way is hung up on then. */
  readonly over?: AbortSignal | undefined;
}

export function createFigures(
  options: FiguresOptions,
): (workspace: WorkspaceRow) => Promise<WorkspaceFigures> {
  const { config, logger, clock } = options;
  const reading = atMost(READ_AT_ONCE);
  const kept = new Map<
    string,
    { readonly at: number; readonly figures: Promise<WorkspaceFigures> }
  >();

  const read = async (row: WorkspaceRow): Promise<WorkspaceFigures> => {
    const now = clock.now();
    const unread = (served: WorkspaceFigures["served"]): WorkspaceFigures => ({
      readAt: now,
      served,
      held: undefined,
      runners: [],
      troubles: [],
    });
    const keys = openWorkspaceKeys(config, row);
    if (keys === undefined) {
      return unread("keys");
    }
    const database = createDatabase({
      connectionString: keys.databaseUrl,
      ca: config.database.ca,
      maxConnections: 1,
      connectTimeoutMs: SERVING_CONNECT_MS,
      applicationName: `${APP_NAME}-operator`,
      statementTimeoutMs: STATEMENT_MS,
      over: options.over,
    });
    try {
      const stopped = await unservedOver(config, row, database);
      if (stopped !== undefined) {
        return unread(stopped.reason);
      }
      const figures = await readFigures(database, {
        heardSince: new Date(now.getTime() - RUNNER_UNHEARD_MS),
        endedSince: new Date(now.getTime() - TROUBLE_DAYS * DAY_MS),
      });
      return figures === undefined
        ? unread("served")
        : { readAt: now, served: "served", ...figures };
    } catch (error) {
      logger.warn({ err: error, workspace: row.id }, "a workspace's figures could not be read");
      return unread("unreachable");
    } finally {
      await database.close();
    }
  };

  return (row) => {
    const now = clock.now().getTime();
    const before = kept.get(row.id);
    if (before !== undefined && now - before.at < FIGURES_KEPT_MS) {
      return before.figures;
    }
    const figures = reading(() => read(row));
    kept.delete(row.id);
    kept.set(row.id, { at: now, figures });
    if (kept.size > KEPT_AT_MOST) {
      const oldest = kept.keys().next();
      if (!oldest.done) {
        kept.delete(oldest.value);
      }
    }
    return figures;
  };
}
