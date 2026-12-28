import { lt } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { signInTickets } from "../schema.js";

// The tickets presented to this workspace (ADR-0362): a ticket is spent by the row it leaves,
// and one whose row is there already proves nothing.

/**
 * How long after its ticket's end a row is kept: far longer than the clocks of two processes
 * ever differ, so that none removes a row while another would still read its ticket.
 */
const KEPT_AFTER_END_MS = 60 * 60_000;

/**
 * Spends a ticket: true the first time its id is presented here, false every time after. Two
 * presentations at once meet at the row, and one of them is told false. The rows of tickets long
 * over go with it, so the table holds an hour of sign-ins and no more.
 */
export async function spendSignInTicket(
  database: Database,
  ticket: { readonly id: string; readonly expiresAt: Date; readonly now: Date },
): Promise<boolean> {
  const db = drizzleOf(database);
  await db
    .delete(signInTickets)
    .where(lt(signInTickets.expiresAt, new Date(ticket.now.getTime() - KEPT_AFTER_END_MS)));
  const spent = await db
    .insert(signInTickets)
    .values({ id: ticket.id, expiresAt: ticket.expiresAt })
    .onConflictDoNothing()
    .returning({ id: signInTickets.id });
  return spent.length === 1;
}
