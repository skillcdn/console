import { and, eq, inArray, ne } from "drizzle-orm";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";
import { controlMeta } from "./schema.js";

// A fact of the deployment as a whole, by its key (ADR-0363).

/** The version of the board's schema a rollout is bringing every workspace to, which `migrate` writes as it begins. */
export const SCHEMA_TARGET = "schema_target";

export async function writeMeta(
  control: ControlDatabase,
  key: string,
  value: string,
  now: Date,
): Promise<void> {
  await controlDrizzleOf(control)
    .insert(controlMeta)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: controlMeta.key, set: { value, updatedAt: now } });
}

/**
 * The version of the board's schema a rollout is bringing every workspace to, written as it
 * begins (ADR-0369); nothing before the first rollout of a build that writes one.
 */
export function readSchemaTarget(control: ControlDatabase): Promise<string | undefined> {
  return readMeta(control, SCHEMA_TARGET);
}

/**
 * Writes the target outright, whatever was written: what stands for a rollout in a fixture. A
 * rollout moves it with `moveSchemaTarget`, which never moves it back.
 */
export function writeSchemaTarget(
  control: ControlDatabase,
  version: string,
  now: Date,
): Promise<void> {
  return writeMeta(control, SCHEMA_TARGET, version, now);
}

/**
 * Moves the rollout's target to the newest of the migrations a build ships (`ships`, oldest
 * first), and answers the target as it stands after. Forward only: where the one written is no
 * migration of that build's, a later build wrote it, and it is left and answered as it is, so
 * that an older image run late takes nothing back (ADR-0369). One statement reads the target
 * and writes it, so that it is compared as whatever run wrote last left it; and that statement
 * waits for a making that is saying a workspace made, which reads the target under a lock.
 */
export async function moveSchemaTarget(
  control: ControlDatabase,
  move: { readonly ships: readonly string[]; readonly now: Date },
): Promise<string> {
  const to = move.ships.at(-1) ?? "none";
  return controlDrizzleOf(control).transaction(async (tx) => {
    // Written where there is none: two first rollouts at once wait for each other here.
    await tx
      .insert(controlMeta)
      .values({ key: SCHEMA_TARGET, value: to, updatedAt: move.now })
      .onConflictDoNothing();
    await tx
      .update(controlMeta)
      .set({ value: to, updatedAt: move.now })
      .where(
        and(
          eq(controlMeta.key, SCHEMA_TARGET),
          ne(controlMeta.value, to),
          inArray(controlMeta.value, [...move.ships]),
        ),
      );
    const [written] = await tx
      .select({ value: controlMeta.value })
      .from(controlMeta)
      .where(eq(controlMeta.key, SCHEMA_TARGET));
    if (written === undefined) {
      throw new Error(
        "the rollout's target was taken away while it was written: run migrate again",
      );
    }
    return written.value;
  });
}

export async function readMeta(control: ControlDatabase, key: string): Promise<string | undefined> {
  const [row] = await controlDrizzleOf(control)
    .select({ value: controlMeta.value })
    .from(controlMeta)
    .where(eq(controlMeta.key, key))
    .limit(1);
  return row?.value;
}
