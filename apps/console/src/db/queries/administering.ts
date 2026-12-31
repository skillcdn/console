import { and, eq, inArray, isNull, ne, not, or, type SQL, sql } from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { listings, people } from "../schema.js";

// Whether an administrator is left (ADR-0180): the one answer everything asks that takes the role
// away, takes a member out, or says of a workspace that nobody administers it.

/** The most names a refusal says of who is listed and never came. */
const WAITING_SAID = 5;

/**
 * Whether a member has been here as themselves, so that what their role lets them do can be done:
 * they signed in, or, as an agent account that signs in nowhere itself (ADR-0393), came another
 * way (`noteCame`). Of the row alone: a session that ended takes nothing of it away.
 */
const hasCome = (): SQL => sql`(coalesce(${people.lastLoginAt}, ${people.cameAt}) is not null)`;

/**
 * Notes that an agent account is here as itself without a sign-in: a run of it begins at the
 * console, or an environment made for it asks something. Once: what is noted stands.
 */
export async function noteCame(
  handle: Database | Transaction,
  personId: string,
  now: Date,
): Promise<void> {
  const on = "select" in handle ? handle : drizzleOf(handle);
  await on
    .update(people)
    .set({ cameAt: now })
    .where(and(eq(people.id, personId), isNull(people.cameAt), isNull(people.erasedAt)));
}

/** Who has the role and is in, whether or not they ever came. */
const named = (workspaceId: string): SQL | undefined =>
  and(eq(people.workspaceId, workspaceId), eq(people.role, "admin"), eq(people.status, "active"));

/** Who administers the workspace: with the role, in, and here once as themselves; a person or an agent account alike. */
const administering = (workspaceId: string): SQL | undefined => and(named(workspaceId), hasCome());

/**
 * A listing whose role waits for a first sign-in: bound to nobody, or to an agent account an
 * administrator made for the login since, which has not signed in yet and was not given the role
 * meanwhile: one that was is an administrator already. Read with `people` joined on the
 * listing's person.
 */
export const waitingListing = (): SQL | undefined =>
  or(
    isNull(listings.personId),
    and(eq(people.id, listings.personId), isNull(people.lastLoginAt), ne(people.role, "admin")),
  );

/**
 * Whether taking this administrator away, or out, would leave the workspace without one who can
 * do anything in it: one who is only listed, and never came, is not another, and is no loss
 * themselves. Under the lock on the workspace's row.
 */
export async function lastAdministrator(
  tx: Transaction,
  workspaceId: string,
  person: { readonly id: string },
): Promise<boolean> {
  const administrators = await tx
    .select({ id: people.id })
    .from(people)
    .where(administering(workspaceId))
    .limit(2);
  return administrators.length === 1 && administrators[0]?.id === person.id;
}

/** Whether anybody administers the workspace, a person or an agent account. */
export async function anybodyAdministers(
  database: Database,
  workspaceId: string,
): Promise<boolean> {
  const [row] = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(administering(workspaceId))
    .limit(1);
  return row !== undefined;
}

/** Of some members, by their ids, those who have been here as themselves. */
export async function cameAmong(database: Database, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set();
  }
  const rows = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(and(inArray(people.id, [...ids]), hasCome()));
  return new Set(rows.map(({ id }) => id));
}

/**
 * Who is named an administrator and never came, for whoever is told that the last one stays: an
 * agent account by its handle, a login that waits for its first sign-in as it is spelled.
 */
export async function administratorsWaiting(
  handle: Database | Transaction,
  workspaceId: string,
): Promise<string[]> {
  const on = "select" in handle ? handle : drizzleOf(handle);
  const members = await on
    .select({ login: people.login, handle: people.handle })
    .from(people)
    .where(and(named(workspaceId), not(hasCome())));
  const logins = await on
    .select({ login: listings.login, handle: people.handle })
    .from(listings)
    .leftJoin(people, eq(people.id, listings.personId))
    .where(
      and(
        eq(listings.workspaceId, workspaceId),
        eq(listings.role, "admin"),
        waitingListing(),
        not(hasCome()),
      ),
    );
  return [...new Set([...members, ...logins].map((one) => one.handle ?? one.login))]
    .sort()
    .slice(0, WAITING_SAID);
}
