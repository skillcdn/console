import { eq } from "drizzle-orm";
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

/** Writes the rollout's target. A making that reads it while this is written waits for it, or is waited for. */
export function writeSchemaTarget(
  control: ControlDatabase,
  version: string,
  now: Date,
): Promise<void> {
  return writeMeta(control, SCHEMA_TARGET, version, now);
}

export async function readMeta(control: ControlDatabase, key: string): Promise<string | undefined> {
  const [row] = await controlDrizzleOf(control)
    .select({ value: controlMeta.value })
    .from(controlMeta)
    .where(eq(controlMeta.key, key))
    .limit(1);
  return row?.value;
}
