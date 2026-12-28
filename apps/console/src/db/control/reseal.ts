import { and, asc, eq, gt, isNotNull } from "drizzle-orm";
import type { Rotation, SealPurpose } from "../../auth/secrets.js";
import { type ResealCount, resealKind, type SealedStore } from "../queries/reseal.js";
import { type ControlDatabase, type ControlDrizzle, controlDrizzleOf } from "./client.js";
import { controlWorkspaces } from "./schema.js";

// The rotation of the deployment's secret where it holds several workspaces (ADR-0127,
// ADR-0363): what the control database keeps sealed under it, a workspace's database password
// or address and its own secrets, read under the two secrets and written again under the current
// one. What a workspace's database keeps is sealed under the workspace's own secret, and is no
// part of this.

/** The kinds of sealed value the control database keeps, as the step names them in its answer. */
export const CONTROL_SEALED_KINDS = [
  "workspaceDatabasePasswords",
  "workspaceDatabaseAddresses",
  "workspaceSecrets",
  "workspaceSecretsBefore",
] as const;

export type ControlSealedKind = (typeof CONTROL_SEALED_KINDS)[number];

/** The purposes whose values the control database keeps in rows, and this step reads. */
export const CONTROL_RESEALED_PURPOSES: readonly SealPurpose[] = [
  "workspace-database",
  "workspace-secret",
];

type Column =
  | typeof controlWorkspaces.databasePasswordSealed
  | typeof controlWorkspaces.databaseUrlSealed
  | typeof controlWorkspaces.secretSealed
  | typeof controlWorkspaces.secretPreviousSealed;

/** One sealed column of the workspaces' rows, by the row's id. */
function storeOf(
  kind: ControlSealedKind,
  purpose: SealPurpose,
  column: Column,
  written: (next: string) => Partial<typeof controlWorkspaces.$inferInsert>,
): SealedStore<string, ControlDrizzle, ControlSealedKind> {
  return {
    kind,
    purpose,
    page: async (db, after, limit) =>
      (
        await db
          .select({ key: controlWorkspaces.id, sealed: column })
          .from(controlWorkspaces)
          .where(
            and(
              isNotNull(column),
              after === undefined ? undefined : gt(controlWorkspaces.id, after),
            ),
          )
          .orderBy(asc(controlWorkspaces.id))
          .limit(limit)
      ).flatMap((row) => (row.sealed === null ? [] : [{ key: row.key, sealed: row.sealed }])),
    write: async (db, key, was, next) =>
      (
        await db
          .update(controlWorkspaces)
          .set(written(next))
          .where(and(eq(controlWorkspaces.id, key), eq(column, was)))
          .returning({ key: controlWorkspaces.id })
      ).length === 1,
  };
}

const STORES = [
  storeOf(
    "workspaceDatabasePasswords",
    "workspace-database",
    controlWorkspaces.databasePasswordSealed,
    (next) => ({ databasePasswordSealed: next }),
  ),
  storeOf(
    "workspaceDatabaseAddresses",
    "workspace-database",
    controlWorkspaces.databaseUrlSealed,
    (next) => ({ databaseUrlSealed: next }),
  ),
  storeOf("workspaceSecrets", "workspace-secret", controlWorkspaces.secretSealed, (next) => ({
    secretSealed: next,
  })),
  storeOf(
    "workspaceSecretsBefore",
    "workspace-secret",
    controlWorkspaces.secretPreviousSealed,
    (next) => ({ secretPreviousSealed: next }),
  ),
];

/**
 * Seals again, under the deployment's current secret, every value of the control database that
 * only the secret before opens, kind by kind, and answers what it found of each. Run again, it
 * finds nothing to do. No process is told of it: a sealed value written again opens to the same.
 */
export async function resealControl(
  control: ControlDatabase,
  rotation: Rotation,
  limit?: number,
): Promise<ResealCount<ControlSealedKind>[]> {
  const db = controlDrizzleOf(control);
  const counts: ResealCount<ControlSealedKind>[] = [];
  for (const store of STORES) {
    counts.push(await resealKind(db, rotation, store, limit));
  }
  return counts;
}
