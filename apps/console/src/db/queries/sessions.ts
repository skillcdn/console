import type { ProviderKey, SessionKind, SignInEnd } from "@skillcdn/console/api";
import { and, desc, eq, gt, inArray, isNull, lte, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { answersFor } from "../../auth/policy.js";
import { ENVIRONMENT_ENDED_WITHIN_MS } from "../../own-notices.js";
import { type Database, drizzleOf } from "../client.js";
import { people, type SessionMadeFor, sessions } from "../schema.js";
import { tellAgent, tellPeople } from "./changes.js";
import { type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";

/** An address and its place, as kept with a session (ADR-0241): each part null when unknown. */
export interface SessionPlace {
  readonly address: string | null;
  readonly country: string | null;
  readonly region: string | null;
  readonly city: string | null;
}

/**
 * The hints a browser sent of itself when its session began (ADR-0290), as they were cut then:
 * each null where the browser sent none, and for a session begun before they were kept.
 */
export interface SessionHints {
  /** `sec-ch-ua`: the brands it goes by. */
  readonly brands: string | null;
  /** `sec-ch-ua-mobile`: whether it asks for the mobile pages. */
  readonly mobile: boolean | null;
  /** `sec-ch-ua-platform`. */
  readonly platform: string | null;
}

// Where members are signed in: the browsers, each by its cookie's token, and the commands
// signed in as an account itself (ADR-0084), each by the secret it presents. The database holds
// the hash, so the `api` role keeps no session of its own and any replica answers any request.
// A session that ended is kept for a while as a past sign-in (ADR-0256), with when and how it
// ended and without its hash, which goes with the end: nothing a past sign-in keeps signs
// anybody in, and no lookup by a hash finds one.

export interface SessionRecord {
  readonly id: string;
  readonly person: PersonRecord;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
  /** Where the browser last came from, as the server saw it; null until seen. */
  readonly address: string | null;
  /** For the command's: what it called itself when it signed in; null for a browser's. */
  readonly name: string | null;
  /** What it was made for, where nobody signed in to it: its end is its own, and no use moves it. */
  readonly madeFor: SessionMadeFor | null;
}

/** One of a person's sessions as the table has it, for the person's own view of them (board #309). */
export interface SessionRow {
  readonly id: string;
  /** The hash of its token; null for one that ended, whose hash went with its end. */
  readonly tokenHash: string | null;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  /** What the browser called itself when the session began; null for one begun before that was kept. */
  readonly userAgent: string | null;
  /** The hints it sent with that. */
  readonly hints: SessionHints;
  readonly address: string | null;
  /** What holds it: a browser, or the command signed in as the account itself. */
  readonly kind: SessionKind;
  /** For the command's: what it called itself when it signed in; null for a browser's. */
  readonly name: string | null;
  /** Where it was last seen: the address above, and its place. */
  readonly seen: SessionPlace;
  /** Where it signed in from; every part null for a session begun before this was kept. */
  readonly signedIn: SessionPlace;
  /** The provider its person signed in through; null for the command's, and for one begun before this was kept. */
  readonly signedInWith: ProviderKey | null;
}

/** A session that ended, as its person's past sign-ins list it (ADR-0256). */
export interface PastSessionRow extends Omit<SessionRow, "tokenHash" | "expiresAt"> {
  /** When it ended; for one left unused, when its time ran out. */
  readonly endedAt: Date;
  readonly endedBy: SignInEnd;
}

/**
 * How a session is ended (ADR-0256): at which moment, and whether it is kept as a past sign-in
 * or removed, as a deployment that keeps no history has it.
 */
export interface SessionEnding {
  readonly now: Date;
  readonly keep: boolean;
}

const selected = {
  id: sessions.id,
  tokenHash: sessions.tokenHash,
  createdAt: sessions.createdAt,
  lastSeenAt: sessions.lastSeenAt,
  expiresAt: sessions.expiresAt,
  userAgent: sessions.userAgent,
  hintBrands: sessions.hintBrands,
  hintMobile: sessions.hintMobile,
  hintPlatform: sessions.hintPlatform,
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
  signedInWith: sessions.signedInWith,
};

const toRow = (row: {
  readonly id: string;
  readonly tokenHash: string | null;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly userAgent: string | null;
  readonly hintBrands: string | null;
  readonly hintMobile: boolean | null;
  readonly hintPlatform: string | null;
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
  readonly signedInWith: ProviderKey | null;
}): SessionRow => ({
  id: row.id,
  tokenHash: row.tokenHash,
  createdAt: row.createdAt,
  lastSeenAt: row.lastSeenAt,
  expiresAt: row.expiresAt,
  userAgent: row.userAgent,
  hints: { brands: row.hintBrands, mobile: row.hintMobile, platform: row.hintPlatform },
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
  signedInWith: row.signedInWith,
});

/**
 * What ending writes on a row: when and how, the hash gone with it, and its time over from that
 * moment, so that every read that asks for a session still in its time passes it by, the
 * previous release's among them.
 */
const ended = (now: Date, by: SignInEnd | SQL<SignInEnd>) => ({
  endedAt: now,
  endedBy: by,
  expiresAt: now,
  tokenHash: null,
});

/**
 * A session that lives at `now`: not ended, and within its time. A command's is an agent
 * account's alone (ADR-0084): a person's, which only a process of the version before still makes,
 * lets nobody in and is listed nowhere.
 */
const living = (now: Date) =>
  and(
    isNull(sessions.endedAt),
    gt(sessions.expiresAt, now),
    or(
      ne(sessions.kind, "command"),
      sql`exists (select 1 from ${people} as holder where holder.id = ${sessions.personId} and holder.kind = 'agent')`,
    ),
  );

/**
 * Tells whoever is shown that members' sign-ins ended: their own windows, and the page of an
 * agent account, whose sign-ins its supervisors see there. No event says it.
 */
async function tellOfEnd(
  handle: Parameters<typeof tellPeople>[0],
  personIds: readonly string[],
): Promise<void> {
  await tellPeople(handle, personIds);
  for (const personId of new Set(personIds)) {
    await tellAgent(handle, personId);
  }
}

/**
 * A session somebody signed in to: not the one the console's own runner holds of an account
 * (ADR-0390), which nobody lists or ends as a sign-in, and which goes with its runner.
 */
const signedInTo = isNull(sessions.madeFor);

export async function createSession(
  database: Database,
  session: {
    readonly personId: string;
    readonly tokenHash: string;
    readonly expiresAt: Date;
    readonly now: Date;
    readonly userAgent: string | null;
    /** The hints the browser sent of itself; none where left out, as for the command's. */
    readonly hints?: SessionHints | undefined;
    /** Where it signs in from: its address and the place of it, each part null when unknown. */
    readonly from: SessionPlace;
    /** A browser's when left out. */
    readonly kind?: SessionKind | undefined;
    readonly name?: string | null | undefined;
    /** What it is made for, where nobody signs in to it; left out for a sign-in. */
    readonly madeFor?: SessionMadeFor | undefined;
    /** The provider the person signed in through, for a browser's; none for the command's. */
    readonly signedInWith?: ProviderKey | null | undefined;
  },
): Promise<SessionRow> {
  const [row] = await drizzleOf(database).transaction(async (tx) => {
    // A sign-in that was under way as its member was let go, or erased, is none (ADR-0352).
    await stillIn(tx, session.personId);
    return await tx
      .insert(sessions)
      .values({
        personId: session.personId,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
        lastSeenAt: session.now,
        userAgent: session.userAgent,
        hintBrands: session.hints?.brands ?? null,
        hintMobile: session.hints?.mobile ?? null,
        hintPlatform: session.hints?.platform ?? null,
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
        madeFor: session.madeFor ?? null,
        signedInWith: session.signedInWith ?? null,
      })
      .returning(selected);
  });
  if (row === undefined) {
    throw new Error("session insert returned no row");
  }
  // An agent account's page waits for its first sign-in; nobody else's is told of by this.
  await tellAgent(drizzleOf(database), session.personId);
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
      madeFor: sessions.madeFor,
      ...personColumns(people),
    })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.personId))
    .where(and(eq(sessions.tokenHash, tokenHash), eq(sessions.kind, kind), living(now)))
    .limit(1);
  if (row === undefined) {
    return undefined;
  }
  // One made for an environment is asked about once more, and no other: every request of a
  // browser's comes by here.
  return row.madeFor === "environment" &&
    !(await answeredFor(database, [row.sessionId])).has(row.sessionId)
    ? undefined
    : {
        id: row.sessionId,
        person: toPerson(row),
        expiresAt: row.expiresAt,
        lastSeenAt: row.lastSeenAt,
        address: row.address,
        name: row.sessionName,
        madeFor: row.madeFor,
      };
}

/** Of some sessions, by their ids, those that still stand, each with whose it is: what a stream is held to while it lasts (ADR-0316). */
export async function findSessionsStanding(
  database: Database,
  ids: readonly string[],
  now: Date,
): Promise<{ readonly id: string; readonly person: PersonRecord }[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await drizzleOf(database)
    .select({ id: sessions.id, madeFor: sessions.madeFor, person: personColumns(people) })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.personId))
    .where(and(inArray(sessions.id, [...ids]), living(now)));
  const made = rows.filter((row) => row.madeFor === "environment").map((row) => row.id);
  const good = await answeredFor(database, made);
  return rows
    .filter((row) => row.madeFor !== "environment" || good.has(row.id))
    .map((row) => ({ id: row.id, person: toPerson(row.person) }));
}

/** Whoever made a session for an environment, beside the account it is of. */
const makers = alias(people, "makers");

/** Of sessions made for an environment (ADR-0390), by their ids, those whose maker supervises the account still: the others let nobody in. */
export async function answeredFor(
  database: Database,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (ids.length === 0) {
    return new Set();
  }
  const rows = await drizzleOf(database)
    .select({ id: sessions.id })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.personId))
    .innerJoin(makers, eq(makers.id, sessions.madeById))
    .where(and(inArray(sessions.id, [...ids]), answersFor(makers)));
  return new Set(rows.map((row) => row.id));
}

/**
 * Ends one session by its id, whoever holds it: what a command does of its own when it signs
 * out, which is how the row says it ended. True when it was there.
 */
export async function endSessionById(
  database: Database,
  sessionId: string,
  ending: SessionEnding,
): Promise<boolean> {
  const rows = ending.keep
    ? await drizzleOf(database)
        .update(sessions)
        .set(ended(ending.now, "sign_out"))
        .where(and(eq(sessions.id, sessionId), living(ending.now)))
        .returning({ personId: sessions.personId })
    : await drizzleOf(database)
        .delete(sessions)
        .where(eq(sessions.id, sessionId))
        .returning({ personId: sessions.personId });
  await tellOfEnd(
    drizzleOf(database),
    rows.map((row) => row.personId),
  );
  return rows.length > 0;
}

/**
 * Notes that a session was used, and moves its end when the caller keeps it alive by use; and
 * from where, when the request said: an address goes with its place, so that a new address is
 * never shown with the place of the one before it. Nothing for one that ended: the note waits
 * for no answer and may land after the end, and an ended row's time is the moment it ended.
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
    .where(and(eq(sessions.id, sessionId), isNull(sessions.endedAt)));
}

/** Ends the session a token's hash names, signed out by whoever holds it. True when it was there. */
export async function endSession(
  database: Database,
  tokenHash: string,
  ending: SessionEnding,
): Promise<boolean> {
  const rows = ending.keep
    ? await drizzleOf(database)
        .update(sessions)
        .set(ended(ending.now, "sign_out"))
        // One whose time ran out ended then, and the sweep says so.
        .where(and(eq(sessions.tokenHash, tokenHash), living(ending.now)))
        .returning({ personId: sessions.personId })
    : await drizzleOf(database)
        .delete(sessions)
        .where(eq(sessions.tokenHash, tokenHash))
        .returning({ personId: sessions.personId });
  await tellOfEnd(
    drizzleOf(database),
    rows.map((row) => row.personId),
  );
  return rows.length > 0;
}

/** Removes every session of a person, the past sign-ins with them. */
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
    .where(and(eq(sessions.personId, personId), signedInTo, living(now)))
    .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt));
  return rows.map(toRow);
}

/**
 * The past sign-ins of a person (ADR-0256), the last ended first: the sessions that ended, and
 * those whose time ran out that no sweep has marked yet, which ended when it ran out. None that
 * ended at `since` or before, and `limit` at most. An ended row's time is the moment it ended,
 * so the one column orders and bounds both.
 */
export async function listPastSessionsOf(
  database: Database,
  personId: string,
  window: { readonly now: Date; readonly since: Date; readonly limit: number },
): Promise<PastSessionRow[]> {
  const rows = await drizzleOf(database)
    .select({ ...selected, endedAt: sessions.endedAt, endedBy: sessions.endedBy })
    .from(sessions)
    .where(
      and(
        eq(sessions.personId, personId),
        signedInTo,
        lte(sessions.expiresAt, window.now),
        gt(sessions.expiresAt, window.since),
      ),
    )
    .orderBy(desc(sessions.expiresAt), desc(sessions.createdAt))
    .limit(window.limit);
  return rows.map((row) => {
    const { tokenHash: _hash, expiresAt, ...kept } = toRow(row);
    return { ...kept, endedAt: row.endedAt ?? expiresAt, endedBy: row.endedBy ?? "expired" };
  });
}

/**
 * Ends one living session of a person, by its id, and says whether it was the one whose token
 * hashes to `currentTokenHash`, the one the request came on: that one signed out, and any other
 * was ended `by` its member from elsewhere, or by a supervisor. Nothing for another person's,
 * which is as if it were not there, and nothing for one that ended or whose time ran out.
 */
export async function endSessionOf(
  database: Database,
  session: {
    readonly personId: string;
    readonly sessionId: string;
    readonly currentTokenHash: string | undefined;
    readonly by: Extract<SignInEnd, "ended" | "supervisor">;
  },
  ending: SessionEnding,
): Promise<{ readonly current: boolean } | undefined> {
  const { personId, sessionId, currentTokenHash: current, by } = session;
  const mine = and(
    eq(sessions.id, sessionId),
    eq(sessions.personId, personId),
    signedInTo,
    living(ending.now),
  );
  if (!ending.keep) {
    const [gone] = await drizzleOf(database)
      .delete(sessions)
      .where(mine)
      .returning({ tokenHash: sessions.tokenHash });
    if (gone === undefined) {
      return undefined;
    }
    await tellOfEnd(drizzleOf(database), [personId]);
    return { current: current !== undefined && gone.tokenHash === current };
  }
  const [row] = await drizzleOf(database)
    .update(sessions)
    .set(
      ended(
        ending.now,
        // The hash is read as it was before this statement took it away.
        current === undefined
          ? by
          : sql<SignInEnd>`case when ${sessions.tokenHash} = ${current} then 'sign_out' else ${by} end`,
      ),
    )
    .where(mine)
    .returning({ endedBy: sessions.endedBy });
  if (row === undefined) {
    return undefined;
  }
  await tellOfEnd(drizzleOf(database), [personId]);
  return { current: current !== undefined && row.endedBy === "sign_out" };
}

/**
 * Ends every session of a person but the one whose token hashes to `keptTokenHash`, all of them
 * when none is kept: ended from another session of theirs. How many went.
 */
export async function endOtherSessionsOf(
  database: Database,
  personId: string,
  keptTokenHash: string | undefined,
  ending: SessionEnding,
): Promise<number> {
  const others = and(
    eq(sessions.personId, personId),
    signedInTo,
    keptTokenHash === undefined ? undefined : ne(sessions.tokenHash, keptTokenHash),
  );
  const rows = ending.keep
    ? await drizzleOf(database)
        .update(sessions)
        .set(ended(ending.now, "ended"))
        .where(and(others, living(ending.now)))
        .returning({ personId: sessions.personId })
    : await drizzleOf(database)
        .delete(sessions)
        .where(others)
        .returning({ personId: sessions.personId });
  await tellOfEnd(
    drizzleOf(database),
    rows.map((row) => row.personId),
  );
  return rows.length;
}

/**
 * What time has ended (ADR-0256). The sessions whose time ran out are marked as past sign-ins,
 * expired at the moment it ran out, their hashes removed; the past sign-ins that ended
 * `historyMs` ago or longer are removed. With a history of nothing, both are removed as they
 * were before any was kept. Every read checks the time itself, so this only says how a session
 * ended and keeps the table small.
 */
export async function sweepSessions(
  database: Database,
  now: Date,
  historyMs: number,
): Promise<{ readonly expired: number; readonly removed: number }> {
  const db = drizzleOf(database);
  // The session of a runner the console ran, or of an environment, is no sign-in, and none of the
  // past. That of an environment is kept a while, good for nothing, so that whoever made it is
  // told that it ended for as long as it stands (ADR-0404).
  await db
    .delete(sessions)
    .where(
      or(
        and(eq(sessions.madeFor, "runner"), lte(sessions.expiresAt, now)),
        and(
          eq(sessions.madeFor, "environment"),
          lte(sessions.expiresAt, new Date(now.getTime() - ENVIRONMENT_ENDED_WITHIN_MS)),
        ),
      ),
    );
  if (historyMs <= 0) {
    const removed = await db
      .delete(sessions)
      .where(and(signedInTo, lte(sessions.expiresAt, now)))
      .returning({ id: sessions.id });
    return { expired: 0, removed: removed.length };
  }
  const expired = await db
    .update(sessions)
    .set({ endedAt: sql`${sessions.expiresAt}`, endedBy: "expired", tokenHash: null })
    .where(and(signedInTo, isNull(sessions.endedAt), lte(sessions.expiresAt, now)))
    .returning({ id: sessions.id });
  const removed = await db
    .delete(sessions)
    .where(lte(sessions.endedAt, new Date(now.getTime() - historyMs)))
    .returning({ id: sessions.id });
  return { expired: expired.length, removed: removed.length };
}
