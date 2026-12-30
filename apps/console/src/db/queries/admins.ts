import { hostOfLogin, type ProviderKey, type RestEventData } from "@skillcdn/console/api";
import { and, asc, eq, isNull, ne, or, type SQL } from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { listings, people, workspaces } from "../schema.js";
import { recordEvent } from "./events.js";
import {
  lastAdministrator,
  listingColumns,
  type PersonRecord,
  personColumns,
  sameLogin,
  toListing,
  toPerson,
} from "./people.js";

// Who administers the workspace, as the operator keeps it from the image (ADR-0244): `admin
// list`, `admin grant` and `admin revoke`, run where the database is reachable, and the logins
// `ADMINS` named listed once as that setting is given up. A login nobody has signed in with is
// granted by a listing that carries the role, which lets it in and makes its person an
// administrator at that first sign-in, once. Every change is told to the board as the operator's,
// who acts from outside the console: no member did it, nor the console of its own accord.

/**
 * A listing whose role waits for a first sign-in: bound to nobody, or to an agent account an
 * administrator made for the login since, which has not signed in yet. Read with `people` joined
 * on the listing's person.
 */
const waitingListing = (): SQL | undefined =>
  or(isNull(listings.personId), and(eq(people.id, listings.personId), isNull(people.lastLoginAt)));

/** Whom an event about a listing is of: its login, and the person it is bound to, whose page hears of it by that. */
const ofListing = (listing: { readonly login: string; readonly personId: string | null }) => ({
  login: listing.login,
  ...(listing.personId === null ? {} : { personId: listing.personId }),
});

/** What an event says of a change the operator made, whom no member is. */
const byOperator = (data: RestEventData): RestEventData => ({ ...data, by: "operator" });

/** An administrator as the command lists one. */
export interface AdministratorRow {
  readonly host: ProviderKey;
  readonly login: string;
  readonly kind: PersonRecord["kind"];
  readonly status: PersonRecord["status"];
}

/** What the command lists: who administers, and the logins granted that nobody signed in with yet. */
export interface Administrators {
  readonly people: readonly AdministratorRow[];
  readonly waiting: readonly { readonly host: ProviderKey; readonly login: string }[];
}

export async function listAdministrators(
  database: Database,
  workspaceId: string,
): Promise<Administrators> {
  const handle = drizzleOf(database);
  const admins = await handle
    .select({ host: people.host, login: people.login, kind: people.kind, status: people.status })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.role, "admin")))
    .orderBy(asc(people.login));
  const waiting = await handle
    .select({ host: listings.host, login: listings.login })
    .from(listings)
    .leftJoin(people, eq(people.id, listings.personId))
    .where(and(eq(listings.workspaceId, workspaceId), eq(listings.role, "admin"), waitingListing()))
    .orderBy(asc(listings.login));
  return {
    people: admins.map((row) => ({
      host: row.host as ProviderKey,
      login: row.login,
      kind: row.kind as PersonRecord["kind"],
      status: row.status as PersonRecord["status"],
    })),
    waiting: waiting.map((row) => ({ host: row.host as ProviderKey, login: row.login })),
  };
}

/** Whether anybody who is in, a person or an agent account, administers the workspace. */
export async function anybodyAdministers(
  database: Database,
  workspaceId: string,
): Promise<boolean> {
  const [row] = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.role, "admin"),
        eq(people.status, "active"),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * What a grant did: made a member an administrator; found them one already; listed a login
 * nobody signed in with, or gave a listing waiting for one the role; or refused a person
 * deactivated, whom the People page takes back in first, or a login two members carry, one of
 * whom has not signed in since the host gave it to the other (`ambiguous`).
 */
export type GrantOutcome = "granted" | "already" | "listed" | "deactivated" | "ambiguous";

/**
 * The members who carry the login as the board last saw it. More than one can: a person renamed
 * at the host is renamed here at their next sign-in, and whoever took up the name meanwhile may
 * have signed in under it first.
 */
async function carriersOf(
  tx: Transaction,
  workspaceId: string,
  host: ProviderKey,
  login: string,
): Promise<PersonRecord[]> {
  const rows = await tx
    .select(personColumns(people))
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.host, host),
        isNull(people.erasedAt),
        sameLogin(people.login, login),
      ),
    );
  return rows.map(toPerson);
}

/**
 * Makes the person with the login an administrator, or, where nobody has signed in with it,
 * lists it with the role for its first sign-in. Under the lock on the workspace's row, as every
 * change to the directory is.
 */
export async function grantAdministrator(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly login: string;
    readonly now: Date;
  },
): Promise<GrantOutcome> {
  const { workspaceId, host, login, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const carriers = await carriersOf(tx, workspaceId, host, login);
    const active = carriers.filter((carrier) => carrier.status === "active");
    if (active.length > 1) {
      return "ambiguous";
    }
    if (active.length === 0 && carriers.length > 0) {
      return "deactivated";
    }
    const person = active[0];
    if (person !== undefined) {
      if (person.role === "admin") {
        return "already";
      }
      await tx
        .update(people)
        .set({ role: "admin", updatedAt: now })
        .where(eq(people.id, person.id));
      await recordEvent(tx, {
        workspaceId,
        kind: "person.role_changed",
        actor: undefined,
        data: byOperator({ login: person.login, personId: person.id, role: "admin" }),
        now,
      });
      return "granted";
    }
    const [listed] = await tx
      .select(listingColumns)
      .from(listings)
      .where(
        and(
          eq(listings.workspaceId, workspaceId),
          eq(listings.host, host),
          sameLogin(listings.login, login),
        ),
      )
      .limit(1);
    if (listed !== undefined) {
      if (toListing(listed).role !== "admin") {
        await tx.update(listings).set({ role: "admin" }).where(eq(listings.id, listed.id));
        await recordEvent(tx, {
          workspaceId,
          kind: "person.role_changed",
          actor: undefined,
          data: byOperator({ ...ofListing(listed), role: "admin" }),
          now,
        });
      }
      return "listed";
    }
    await tx.insert(listings).values({
      workspaceId,
      host,
      login,
      personId: null,
      listedById: null,
      role: "admin",
      createdAt: now,
    });
    await recordEvent(tx, {
      workspaceId,
      kind: "person.listed",
      actor: undefined,
      data: byOperator({ login }),
      now,
    });
    return "listed";
  });
}

/**
 * Lists a login as the administrator of a workspace that is still being made, and as the only
 * one: whatever a run before listed with the role is taken away with it, so that a making which
 * goes on under a corrected login leaves nobody let in who was not meant. Nothing is changed
 * where somebody is in the workspace already (`peopled`): nobody signs in to one that is being
 * made, and whoever administers one that people are in is theirs to change. Answers the logins
 * it took away. Under the lock on the workspace's row, as every change to the directory is.
 */
export async function listAdministratorAlone(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly login: string;
    readonly now: Date;
  },
): Promise<
  | { readonly outcome: "listed"; readonly unlisted: readonly string[] }
  | { readonly outcome: "peopled" }
> {
  const { workspaceId, host, login, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const [somebody] = await tx
      .select({ id: people.id })
      .from(people)
      .where(eq(people.workspaceId, workspaceId))
      .limit(1);
    if (somebody !== undefined) {
      return { outcome: "peopled" };
    }
    const [asked] = await tx
      .select(listingColumns)
      .from(listings)
      .where(
        and(
          eq(listings.workspaceId, workspaceId),
          eq(listings.host, host),
          sameLogin(listings.login, login),
        ),
      )
      .limit(1);
    const others = await tx
      .delete(listings)
      .where(
        and(
          eq(listings.workspaceId, workspaceId),
          eq(listings.role, "admin"),
          asked === undefined ? undefined : ne(listings.id, asked.id),
        ),
      )
      .returning({ login: listings.login });
    for (const other of others) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.unlisted",
        actor: undefined,
        data: byOperator({ login: other.login }),
        now,
      });
    }
    if (asked === undefined) {
      await tx.insert(listings).values({
        workspaceId,
        host,
        login,
        personId: null,
        listedById: null,
        role: "admin",
        createdAt: now,
      });
      await recordEvent(tx, {
        workspaceId,
        kind: "person.listed",
        actor: undefined,
        data: byOperator({ login }),
        now,
      });
    } else if (toListing(asked).role !== "admin") {
      await tx.update(listings).set({ role: "admin" }).where(eq(listings.id, asked.id));
      await recordEvent(tx, {
        workspaceId,
        kind: "person.role_changed",
        actor: undefined,
        data: byOperator({ ...ofListing(asked), role: "admin" }),
        now,
      });
    }
    return { outcome: "listed", unlisted: others.map((other) => other.login).sort() };
  });
}

/**
 * What a revocation did: made an administrator a member; took back a grant nobody had signed in
 * with; found nothing to take; or refused, since the workspace keeps an administrator
 * (ADR-0180), or since two administrators carry the login (`ambiguous`).
 */
export type RevokeOutcome = "revoked" | "unlisted" | "none" | "last" | "ambiguous";

export async function revokeAdministrator(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly login: string;
    readonly now: Date;
  },
): Promise<RevokeOutcome> {
  const { workspaceId, host, login, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const admins = (await carriersOf(tx, workspaceId, host, login)).filter(
      (carrier) => carrier.role === "admin",
    );
    if (admins.length > 1) {
      return "ambiguous";
    }
    const person = admins[0];
    if (person !== undefined) {
      if (await lastAdministrator(tx, workspaceId, person)) {
        return "last";
      }
      await tx
        .update(people)
        .set({ role: "member", updatedAt: now })
        .where(eq(people.id, person.id));
      await recordEvent(tx, {
        workspaceId,
        kind: "person.role_changed",
        actor: undefined,
        data: byOperator({ login: person.login, personId: person.id, role: "member" }),
        now,
      });
      return "revoked";
    }
    const [listed] = await tx
      .select({ ...listingColumns, listedById: listings.listedById })
      .from(listings)
      .leftJoin(people, eq(people.id, listings.personId))
      .where(
        and(
          eq(listings.workspaceId, workspaceId),
          eq(listings.host, host),
          eq(listings.role, "admin"),
          sameLogin(listings.login, login),
          waitingListing(),
        ),
      )
      .limit(1);
    if (listed === undefined) {
      return "none";
    }
    if (listed.listedById !== null || listed.personId !== null) {
      // An administrator let the login in, or made an agent account of it: the operator's grant
      // alone is taken back.
      await tx.update(listings).set({ role: null }).where(eq(listings.id, listed.id));
      await recordEvent(tx, {
        workspaceId,
        kind: "person.role_changed",
        actor: undefined,
        data: byOperator({ ...ofListing(listed), role: "member" }),
        now,
      });
      return "unlisted";
    }
    await tx.delete(listings).where(eq(listings.id, listed.id));
    await recordEvent(tx, {
      workspaceId,
      kind: "person.unlisted",
      actor: undefined,
      data: byOperator({ login: listed.login }),
      now,
    });
    return "unlisted";
  });
}

/**
 * Lists as administrators, once, the logins `ADMINS` named that nobody has signed in with and
 * nothing lists (ADR-0244), as that setting is given up: those who signed in are what the
 * board says they are, an administrator on the People page included. How many were listed, or
 * nothing where it was done before, by this process or another.
 */
export async function listFormerAdmins(
  database: Database,
  input: { readonly workspaceId: string; readonly logins: readonly string[]; readonly now: Date },
): Promise<number | undefined> {
  const { workspaceId, logins, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [claimed] = await tx
      .update(workspaces)
      .set({ adminsListedAt: now })
      .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.adminsListedAt)))
      .returning({ id: workspaces.id });
    if (claimed === undefined) {
      return undefined;
    }
    let listed = 0;
    for (const login of logins) {
      const host = hostOfLogin(login);
      const [person] = await tx
        .select({ id: people.id })
        .from(people)
        .where(
          and(
            eq(people.workspaceId, workspaceId),
            eq(people.host, host),
            isNull(people.erasedAt),
            sameLogin(people.login, login),
          ),
        )
        .limit(1);
      if (person !== undefined) {
        continue;
      }
      const [inserted] = await tx
        .insert(listings)
        .values({
          workspaceId,
          host,
          login,
          personId: null,
          listedById: null,
          role: "admin",
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: listings.id });
      if (inserted !== undefined) {
        listed += 1;
        await recordEvent(tx, {
          workspaceId,
          kind: "person.listed",
          actor: undefined,
          data: byOperator({ login }),
          now,
        });
      }
    }
    return listed;
  });
}
