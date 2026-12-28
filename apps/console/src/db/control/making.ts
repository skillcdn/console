import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";
import { sslOf } from "../client.js";

// One making of a workspace at a time in a deployment (ADR-0364): every step of a making brings
// a thing to what it must be, whoever ran it last, but two runs at once would each take for its
// own what the other is in the middle of, and one would say a workspace half made that the other
// is about to say made. The lock is a session's at the control database, on a connection of its
// own: a run that ends, however it ends, gives it up with its connection.

/** Arbitrary constant, the control database's own beside its migrations' lock (`migrate.ts`). */
const MAKING_LOCK_KEY = 5_434_004;
/** How often a run that waits asks again. */
const ASK_AGAIN_MS = 250;

/**
 * Takes the making's lock, asking again while another run holds it, for `waitMs` at most.
 * Answers what gives it up, or nothing where another run held it for all that time.
 */
export async function holdMakingLock(
  connectionString: string,
  options: { readonly ca?: string | undefined; readonly waitMs: number },
): Promise<{ release(): Promise<void> } | undefined> {
  const client = new Client({
    connectionString,
    ssl: sslOf(options.ca),
    application_name: "console-admin",
  });
  // A connection the server ends while it waits says so at the next statement, not as a fatal event.
  client.on("error", () => {});
  await client.connect();
  try {
    for (const since = Date.now(); ; ) {
      const { rows } = await client.query<{ locked: boolean }>(
        "select pg_try_advisory_lock($1) as locked",
        [MAKING_LOCK_KEY],
      );
      if (rows[0]?.locked === true) {
        return { release: () => client.end() };
      }
      if (Date.now() - since >= options.waitMs) {
        await client.end();
        return undefined;
      }
      await sleep(ASK_AGAIN_MS);
    }
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}
