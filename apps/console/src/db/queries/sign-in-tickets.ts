import { and, eq, gt, inArray, lte } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { signInTickets } from "../schema.js";

// The tickets the front door issued for this workspace and nobody read yet (ADR-0362). A ticket
// signs nobody in by its seal: it needs its row here, which the front door has written once the
// provider's flow succeeded, and which the first reading takes away. So whoever learned the
// deployment's secret can seal a ticket and still has no row for it.

/** How many rows of tickets nobody read are removed in one call, once past their end. */
const REMOVED_A_CALL = 100;

/** Removes rows of tickets that ended and were never read, some at a time: the table stays a minute's worth. */
async function removeEnded(database: Database, now: Date): Promise<void> {
  const db = drizzleOf(database);
  await db
    .delete(signInTickets)
    .where(
      inArray(
        signInTickets.id,
        db
          .select({ id: signInTickets.id })
          .from(signInTickets)
          .where(lte(signInTickets.expiresAt, now))
          .limit(REMOVED_A_CALL),
      ),
    );
}

/**
 * Writes down that a ticket was issued for this workspace: the row it is good by, until it is
 * read or its time is over. Called by the front door's side alone, after a provider said who
 * signed in.
 */
export async function issueSignInTicket(
  database: Database,
  ticket: { readonly id: string; readonly expiresAt: Date; readonly now: Date },
): Promise<void> {
  await removeEnded(database, ticket.now);
  await drizzleOf(database)
    .insert(signInTickets)
    .values({ id: ticket.id, expiresAt: ticket.expiresAt });
}

/**
 * Spends a ticket by taking its row away: true where the front door issued it, its time is not
 * over and nobody read it before, false otherwise, with nothing of which. Two presentations at
 * once meet at the row, which is deleted once, in whatever process each arrived.
 */
export async function spendSignInTicket(
  database: Database,
  ticket: { readonly id: string; readonly now: Date },
): Promise<boolean> {
  const spent = await drizzleOf(database)
    .delete(signInTickets)
    .where(and(eq(signInTickets.id, ticket.id), gt(signInTickets.expiresAt, ticket.now)))
    .returning({ id: signInTickets.id });
  await removeEnded(database, ticket.now);
  return spent.length === 1;
}
