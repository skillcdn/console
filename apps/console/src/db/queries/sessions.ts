import type { SessionKind } from "@skillcdn/console/api";
import { and, desc, eq, gt, lte, ne } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { people, sessions } from "../schema.js";
import { type PersonRecord, personColumns, toPerson } from "./people.js";

/** An address and its place, as kept with a session (ADR-0241): each part null when unknown. */
export interface SessionPlace {
  readonly address: string | null;
  readonly country: string | null;
  readonly region: string | null;
  readonly city: string | null;
}

// Where members are signed in: the browsers, each by its cookie's token, and the commands
// signed in as an account itself (ADR-0084), each by the secret it presents. The database holds
// the hash, so the `api` role keeps no session of its own and any replica answers any request.

export interface SessionRecord {
  readonly id: string;
  readonly person: PersonRecord;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
  /** Where the browser last came from, as the server saw it; null until seen. */
  readonly address: string | null;
  /** For the command's: what it called itself when it signed in; null for a browser's. */
  readonly name: string | null;
}

/** One of a person's sessions as the table has it, for the person's own view of them (board #309). */
export interface SessionRow {
  readonly id: string;
  readonly tokenHash: string;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  /** What the browser called itself when the session began; null for one begun before that was kept. */
  readonly userAgent: string | null;
  readonly address: string | null;
  /** What holds it: a browser, or the command signed in as the account itself. */
  readonly kind: SessionKind;
  /** For the command's: what it called itself when it signed in; null for a browser's. */
  readonly name: string | null;
  /** Where it was last seen: the address above, and its place. */
  readonly seen: SessionPlace;
  /** Where it signed in from; every part null for a session begun before this was kept. */
  readonly signedIn: SessionPlace;
}

const selected = {
  id: sessions.id,
  tokenHash: sessions.tokenHash,
  createdAt: sessions.createdAt,
  lastSeenAt: sessions.lastSeenAt,
  expiresAt: sessions.expiresAt,
  userAgent: sessions.userAgent,
  address: sessions.address,
  kind: sessions.kind,
  name: sessions.name,
  country: sessions.country,
  region: sessions.region,
  city: sessions.city,
  signedInAddress: sessions.signedInAddress,
  signedInCountry: sessions.signedInCountry,
  signedInRegion: sessions.signedInRegion,
  signedInCity: sessions.signedInCity,
};

const toRow = (row: {
  readonly id: string;
  readonly tokenHash: string;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly userAgent: string | null;
  readonly address: string | null;
  readonly kind: SessionKind;
  readonly name: string | null;
  readonly country: string | null;
  readonly region: string | null;
  readonly city: string | null;
  readonly signedInAddress: string | null;
  readonly signedInCountry: string | null;
  readonly signedInRegion: string | null;
  readonly signedInCity: string | null;
}): SessionRow => ({
  id: row.id,
  tokenHash: row.tokenHash,
  createdAt: row.createdAt,
  lastSeenAt: row.lastSeenAt,
  expiresAt: row.expiresAt,
  userAgent: row.userAgent,
  address: row.address,
  kind: row.kind,
  name: row.name,
  seen: { address: row.address, country: row.country, region: row.region, city: row.city },
  signedIn: {
    address: row.signedInAddress,
    country: row.signedInCountry,
    region: row.signedInRegion,
    city: row.signedInCity,
  },
});

export async function createSession(
  database: Database,
  session: {
    readonly personId: string;
    readonly tokenHash: string;
    readonly expiresAt: Date;
    readonly now: Date;
    readonly userAgent: string | null;
    /** Where it signs in from: its address and the place of it, each part null when unknown. */
    readonly from: SessionPlace;
    /** A browser's when left out. */
    readonly kind?: SessionKind | undefined;
    readonly name?: string | null | undefined;
  },
): Promise<SessionRow> {
  const [row] = await drizzleOf(database)
    .insert(sessions)
    .values({
      personId: session.personId,
      tokenHash: session.tokenHash,
      expiresAt: session.expiresAt,
      lastSeenAt: session.now,
      userAgent: session.userAgent,
      // Where it signs in from is where it was last seen, until it is seen again.
      address: session.from.address,
      country: session.from.country,
      region: session.from.region,
      city: session.from.city,
      signedInAddress: session.from.address,
      signedInCountry: session.from.country,
      signedInRegion: session.from.region,
      signedInCity: session.from.city,
      kind: session.kind ?? "browser",
      name: session.name ?? null,
    })
    .returning(selected);
  if (row === undefined) {
    throw new Error("session insert returned no row");
  }
  return toRow(row);
}

/**
 * The session of one kind a token names, with its member, while it has not expired. A browser's
 * token is no command's and a command's no browser's: each is read only where its kind is
 * presented, a cookie or an authorization header.
 */
export async function findSession(
  database: Database,
  tokenHash: string,
  now: Date,
  kind: SessionKind = "browser",
): Promise<SessionRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      address: sessions.address,
      sessionName: sessions.name,
      ...personColumns(people),
    })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.personId))
    .where(
      and(eq(sessions.tokenHash, tokenHash), eq(sessions.kind, kind), gt(sessions.expiresAt, now)),
    )
    .limit(1);
  return row === undefined
    ? undefined
    : {
        id: row.sessionId,
        person: toPerson(row),
        expiresAt: row.expiresAt,
        lastSeenAt: row.lastSeenAt,
        address: row.address,
        name: row.sessionName,
      };
}

/** Ends one session by its id, whoever holds it: what a command does of its own when it signs out. True when it was there. */
export async function deleteSessionById(database: Database, sessionId: string): Promise<boolean> {
  const rows = await drizzleOf(database)
    .delete(sessions)
    .where(eq(sessions.id, sessionId))
    .returning({ id: sessions.id });
  return rows.length > 0;
}

/**
 * Notes that a session was used, and moves its end when the caller keeps it alive by use; and
 * from where, when the request said: an address goes with its place, so that a new address is
 * never shown with the place of the one before it.
 */
export async function touchSession(
  database: Database,
  sessionId: string,
  seen: { readonly now: Date; readonly expiresAt: Date; readonly from: SessionPlace | undefined },
): Promise<void> {
  await drizzleOf(database)
    .update(sessions)
    .set({
      lastSeenAt: seen.now,
      expiresAt: seen.expiresAt,
      ...(seen.from === undefined
        ? {}
        : {
            address: seen.from.address,
            country: seen.from.country,
            region: seen.from.region,
            city: seen.from.city,
          }),
    })
    .where(eq(sessions.id, sessionId));
}

/** True when the session was there. */
export async function deleteSession(database: Database, tokenHash: string): Promise<boolean> {
  const rows = await drizzleOf(database)
    .delete(sessions)
    .where(eq(sessions.tokenHash, tokenHash))
    .returning({ id: sessions.id });
  return rows.length > 0;
}

/** Every session of a person: what signing them out of everything means. */
export async function deleteSessionsOf(database: Database, personId: string): Promise<number> {
  const rows = await drizzleOf(database)
    .delete(sessions)
    .where(eq(sessions.personId, personId))
    .returning({ id: sessions.id });
  return rows.length;
}

/** The live sessions of a person, the last used first (board #309). */
export async function listSessionsOf(
  database: Database,
  personId: string,
  now: Date,
): Promise<SessionRow[]> {
  const rows = await drizzleOf(database)
    .select(selected)
    .from(sessions)
    .where(and(eq(sessions.personId, personId), gt(sessions.expiresAt, now)))
    .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt));
  return rows.map(toRow);
}

/**
 * Ends one session of a person, by its id: the hash of its token when it was there, so that
 * the caller knows whether it was the one the request came on; nothing for another person's,
 * which is as if it were not there, and nothing for one whose time ended, which ended already
 * and goes with the sweep.
 */
export async function deleteSessionOf(
  database: Database,
  personId: string,
  sessionId: string,
  now: Date,
): Promise<string | undefined> {
  const rows = await drizzleOf(database)
    .delete(sessions)
    .where(
      and(eq(sessions.id, sessionId), eq(sessions.personId, personId), gt(sessions.expiresAt, now)),
    )
    .returning({ tokenHash: sessions.tokenHash });
  return rows[0]?.tokenHash;
}

/** Ends every session of a person but the one whose token hashes to `keptTokenHash`; all of them when none is kept. */
export async function deleteOtherSessionsOf(
  database: Database,
  personId: string,
  keptTokenHash: string | undefined,
): Promise<number> {
  const rows = await drizzleOf(database)
    .delete(sessions)
    .where(
      and(
        eq(sessions.personId, personId),
        keptTokenHash === undefined ? undefined : ne(sessions.tokenHash, keptTokenHash),
      ),
    )
    .returning({ id: sessions.id });
  return rows.length;
}

/** Removes what time has ended; every read checks the time itself, so this only keeps the table small. */
export async function deleteExpiredSessions(database: Database, now: Date): Promise<number> {
  const rows = await drizzleOf(database)
    .delete(sessions)
    .where(lte(sessions.expiresAt, now))
    .returning({ id: sessions.id });
  return rows.length;
}
