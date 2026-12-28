import type { WorkspaceRow } from "../db/control/workspaces.js";

/**
 * The words that finish a workspace whose making, or whose adoption (ADR-0370), stopped halfway:
 * each goes on with its own, and neither with the other's. Whole but for whom a new one is for:
 * the login a run before was given is kept nowhere at the deployment. The name stands between
 * quotes as a shell reads them, since it is whatever the operator called the board.
 */
export function wordsToFinish(
  row: Pick<WorkspaceRow, "slug" | "name" | "host" | "adoptedFrom">,
): string {
  if (row.adoptedFrom !== null) {
    return `admin workspace adopt ${row.slug} --host ${row.host}`;
  }
  const called = row.name === row.slug ? "" : ` --name '${row.name.replaceAll("'", "'\\''")}'`;
  return `admin workspace new ${row.slug} <login> --host ${row.host}${called}`;
}

/** What is said of such a workspace, `called` as the line names it. */
export function halfMade(
  row: Pick<WorkspaceRow, "slug" | "name" | "host" | "adoptedFrom">,
  called: string = row.slug,
): string {
  return `${called} is half ${row.adoptedFrom === null ? "made" : "taken in"}, and served to nobody: finish it with ${wordsToFinish(row)}`;
}
