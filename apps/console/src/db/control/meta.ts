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

export async function readMeta(control: ControlDatabase, key: string): Promise<string | undefined> {
  const [row] = await controlDrizzleOf(control)
    .select({ value: controlMeta.value })
    .from(controlMeta)
    .where(eq(controlMeta.key, key))
    .limit(1);
  return row?.value;
}
