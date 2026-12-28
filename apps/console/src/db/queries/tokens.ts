import { and, count, desc, eq, gt, inArray, isNull, lte, or } from "drizzle-orm";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf } from "../client.js";
import { people, tokens } from "../schema.js";
import { tellPeople } from "./changes.js";
import { type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";

// The tokens people made for their agents, scripts and consoles of their own. The holder
// presents the secret and the database holds its hash, as with sessions, so that any replica
// answers any request. A token is its person until it expires, if it does, or is taken away.

export interface TokenRecord {
  readonly id: string;
  readonly personId: string;
  /** What the person calls it: the agent it is for, where it runs. */
  readonly name: string;
  readonly createdAt: Date;
  /** When it stops being good; nothing for a token that does not expire. */
  readonly expiresAt: Date | undefined;
  /** When it was last presented, if ever. */
  readonly lastUsedAt: Date | undefined;
  /** The version of the command that last presented it, when it named one. */
  readonly client: string | undefined;
}

/** What is wrong with a token a person asked for. `code` is what the API answers with. */
export class TokenError extends DomainError {
  constructor(code: "token.not_found" | "token.too_many" | "token.expiry_at_most", days?: number) {
    super(
      code,
      code === "token.not_found"
        ? "the token was not found"
        : code === "token.too_many"
          ? "the person holds as many tokens as one may"
          : `a token must expire within ${days ?? 0} days here`,
    );
  }
}

const tokenColumns = {
  id: tokens.id,
  personId: tokens.personId,
  name: tokens.name,
  createdAt: tokens.createdAt,
  expiresAt: tokens.expiresAt,
  lastUsedAt: tokens.lastUsedAt,
  client: tokens.client,
};

interface TokenRow {
  readonly id: string;
  readonly personId: string;
  readonly name: string;
  readonly createdAt: Date;
  readonly expiresAt: Date | null;
  readonly lastUsedAt: Date | null;
  readonly client: string | null;
}

const toToken = (row: TokenRow): TokenRecord => ({
  id: row.id,
  personId: row.personId,
  name: row.name,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt ?? undefined,
  lastUsedAt: row.lastUsedAt ?? undefined,
  client: row.client ?? undefined,
});

/** A token still good at `now`: one that does not expire, or one that has not yet. */
const live = (now: Date) => or(isNull(tokens.expiresAt), gt(tokens.expiresAt, now));

/**
 * Writes a token down for a person, unless they hold as many as one may. The count and the
 * insert happen under the lock on the person's row, so that two made at once cannot both be
 * the last one allowed.
 */
export async function createToken(
  database: Database,
  token: {
    readonly personId: string;
    readonly name: string;
    readonly tokenHash: string;
    /** Left out, the token does not expire. */
    readonly expiresAt: Date | undefined;
    readonly now: Date;
    /** How many live tokens the person may hold, this one included. */
    readonly limit: number;
  },
): Promise<TokenRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    const [person] = await tx
      .select({ id: people.id })
      .from(people)
      .where(eq(people.id, token.personId))
      .for("update");
    if (person === undefined) {
      throw new Error("the person was not found");
    }
    await stillIn(tx, token.personId);
    const [held] = await tx
      .select({ count: count() })
      .from(tokens)
      .where(and(eq(tokens.personId, token.personId), live(token.now)));
    if ((held?.count ?? 0) >= token.limit) {
      throw new TokenError("token.too_many");
    }
    const [row] = await tx
      .insert(tokens)
      .values({
        personId: token.personId,
        name: token.name,
        tokenHash: token.tokenHash,
        expiresAt: token.expiresAt ?? null,
        createdAt: token.now,
      })
      .returning(tokenColumns);
    if (row === undefined) {
      throw new Error("token insert returned no row");
    }
    await tellPeople(tx, [token.personId], ["tokens"]);
    return toToken(row);
  });
}

/** The token a hash names, with its person, while it is good. */
export async function findToken(
  database: Database,
  tokenHash: string,
  now: Date,
): Promise<{ readonly token: TokenRecord; readonly person: PersonRecord } | undefined> {
  const [row] = await drizzleOf(database)
    .select({ token: tokenColumns, person: personColumns(people) })
    .from(tokens)
    .innerJoin(people, eq(people.id, tokens.personId))
    .where(and(eq(tokens.tokenHash, tokenHash), live(now)))
    .limit(1);
  return row === undefined
    ? undefined
    : { token: toToken(row.token), person: toPerson(row.person) };
}

/** Of some tokens, by their ids, those that are still good, each with whose it is: what a stream is held to while it lasts (ADR-0316). */
export async function findTokensStanding(
  database: Database,
  ids: readonly string[],
  now: Date,
): Promise<{ readonly id: string; readonly person: PersonRecord }[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await drizzleOf(database)
    .select({ id: tokens.id, person: personColumns(people) })
    .from(tokens)
    .innerJoin(people, eq(people.id, tokens.personId))
    .where(and(inArray(tokens.id, [...ids]), live(now)));
  return rows.map((row) => ({ id: row.id, person: toPerson(row.person) }));
}

/** Notes that a token was presented, and by which version of the command when one said. */
export async function touchToken(
  database: Database,
  tokenId: string,
  now: Date,
  client?: string,
): Promise<void> {
  await drizzleOf(database)
    .update(tokens)
    .set({ lastUsedAt: now, client: client ?? null })
    .where(eq(tokens.id, tokenId));
}

/** The live tokens of a person, newest first. */
export async function listTokensOf(
  database: Database,
  personId: string,
  now: Date,
): Promise<TokenRecord[]> {
  const rows = await drizzleOf(database)
    .select(tokenColumns)
    .from(tokens)
    .where(and(eq(tokens.personId, personId), live(now)))
    .orderBy(desc(tokens.createdAt), desc(tokens.id));
  return rows.map(toToken);
}

/** Takes a token away. True when it was the person's and there. */
export async function deleteToken(
  database: Database,
  personId: string,
  tokenId: string,
): Promise<boolean> {
  const rows = await drizzleOf(database)
    .delete(tokens)
    .where(and(eq(tokens.id, tokenId), eq(tokens.personId, personId)))
    .returning({ id: tokens.id });
  if (rows.length > 0) {
    await tellPeople(drizzleOf(database), [personId], ["tokens"]);
  }
  return rows.length > 0;
}

/**
 * Removes what time has ended; every read checks the time itself, so this only keeps the table
 * small. A token that does not expire is never time's to end.
 */
export async function deleteExpiredTokens(database: Database, now: Date): Promise<number> {
  const rows = await drizzleOf(database)
    .delete(tokens)
    .where(lte(tokens.expiresAt, now))
    .returning({ id: tokens.id });
  return rows.length;
}
