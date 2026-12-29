import { randomBytes } from "node:crypto";
import { Client } from "pg";
import type { WorkspaceRow } from "../db/control/workspaces.js";

// Test support: what the worker's jobs do to a workspace, read from its own database (ADR-0369).
// A request to connect that ended is what the sweep takes away at its next pass. Not compiled.

/** Runs statements at a workspace's database as the server's superuser. */
export async function atWorkspace<T>(
  deployment: { adminUrlOf(database: string): string },
  row: Pick<WorkspaceRow, "databaseName">,
  work: (session: Client) => Promise<T>,
): Promise<T> {
  const session = new Client({ connectionString: deployment.adminUrlOf(row.databaseName) });
  await session.connect();
  try {
    return await work(session);
  } finally {
    await session.end();
  }
}

/**
 * Holds every table of a board, but not what says its schema's version, as a migration that runs
 * long does while the processes of the release before are stopped: whatever a process asks of
 * them waits, until its own bounds or the server's end that. Lets go of them by what it answers.
 */
export async function tablesHeld(connectionString: string): Promise<() => Promise<void>> {
  const session = new Client({ connectionString });
  await session.connect();
  try {
    const { rows } = await session.query<{ name: string }>(
      "select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname = 'public' order by 1",
    );
    await session.query("begin");
    await session.query(
      `lock table ${rows.map((row) => row.name).join(", ")} in access exclusive mode`,
    );
  } catch (error) {
    await session.end();
    throw error;
  }
  return () => session.end();
}

/** Leaves in a workspace's database something its jobs take away: a request to connect that ended. */
export const plantFor = (
  deployment: { adminUrlOf(database: string): string },
  row: Pick<WorkspaceRow, "databaseName">,
): Promise<unknown> =>
  atWorkspace(deployment, row, (session) =>
    session.query(
      "insert into connect_requests (workspace_id, code, secret_hash, agent, expires_at) select id, $1, $2, 'fixture', now() - interval '1 day' from workspaces limit 1",
      [randomBytes(4).toString("hex"), randomBytes(16).toString("hex")],
    ),
  );

/** How much of that is still there. */
export const plantedAt = (
  deployment: { adminUrlOf(database: string): string },
  row: Pick<WorkspaceRow, "databaseName">,
): Promise<number> =>
  atWorkspace(
    deployment,
    row,
    async (session) =>
      (await session.query<{ left: number }>("select count(*)::int as left from connect_requests"))
        .rows[0]?.left ?? -1,
  );
