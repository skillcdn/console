import type { SecretAccess } from "@skillcdn/console/api";
import { and, asc, count, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Secrets } from "../../auth/secrets.js";
import { DomainError, MemberOutError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { agentSecretAccesses, agentSecrets, people } from "../schema.js";
import type { Actor } from "./events.js";
import { type PersonRecord, personColumns, sameLogin, stillIn, toPerson } from "./people.js";

// An agent account's secret store (ADR-0087): named values, sealed with the console's key, which
// the account alone reads back. A supervisor seeds one, write-only, and removes one. Every time
// a secret is set, read or removed is written on the account's record, with who did it, and the
// name, never the value. The value is opened here and nowhere else, and is never logged.

/** What is wrong with what was asked of a secret. `code` is what the API answers with. */
export class SecretError extends DomainError {
  constructor(code: keyof typeof SECRET_ERROR_WORDS) {
    super(code, SECRET_ERROR_WORDS[code]);
  }
}

const SECRET_ERROR_WORDS = {
  "secret.not_found": "the account keeps no secret of that name",
  "secret.too_many": "the account keeps as many secrets as one may",
  "secret.unreadable":
    "the value cannot be opened with this deployment's key; it is set again by whoever has it",
  "secret.exists":
    "the account keeps a secret of that name already; it is taken under another name, or in its place where that is asked",
  "secret.offer_not_found": "no such offer waits for the account",
  "secret.too_many_offers":
    "as many offers wait for the account as may; one is taken, left or runs out first",
  "secret.approval_elsewhere": "the secret belongs to another host than the sign-in's",
  "secret.approval_not_found": "no such approval stands for the account",
  "secret.too_many_approvals":
    "the account has as many sign-ins approved as one may; one is revoked first",
} as const;

/** A secret as its listing says it: never its value. */
export interface SecretRecord {
  readonly name: string;
  /** The day the value ends on, where it is known to (`2027-11-10`); none otherwise. */
  readonly expiresOn: string | undefined;
  /** Whether a supervisor set it, where the account did otherwise. */
  readonly seeded: boolean;
  readonly setAt: Date;
  /** The host it belongs to (ADR-0208); none until it was first used at a page. */
  readonly host: string | undefined;
}

/** One line of the account's record of its store. */
export interface SecretAccessRecord {
  readonly id: number;
  readonly name: string;
  readonly action: SecretAccess;
  /** Who did it; nobody for one whose account is gone. */
  readonly by: PersonRecord | undefined;
  /** The agent they did it through, when they acted with a token. */
  readonly agent: string | undefined;
  readonly seeded: boolean;
  /** The sign-in approved or taken back (ADR-0331); none for anything else done. */
  readonly signIn: SignInAt | undefined;
  /** Where the account let the value through in words of its own (ADR-0398); none for anything else done. */
  readonly place: string | undefined;
  /** The member it was said to there, where it was to one. */
  readonly to: PersonRecord | undefined;
  readonly at: Date;
}

/** A sign-in a page of another host shows (ADR-0331): a frame of `host` within a page of `within`. */
export interface SignInAt {
  readonly host: string;
  readonly within: string;
}

/** Whom a value was said to, beside who said it. */
const readers = alias(people, "readers");

const columns = {
  name: agentSecrets.name,
  expiresOn: agentSecrets.expiresOn,
  seeded: agentSecrets.seeded,
  setAt: agentSecrets.setAt,
  host: agentSecrets.host,
};

const toRecord = (row: {
  readonly name: string;
  readonly expiresOn: string | null;
  readonly seeded: boolean;
  readonly setAt: Date;
  readonly host: string | null;
}): SecretRecord => ({
  name: row.name,
  expiresOn: row.expiresOn ?? undefined,
  seeded: row.seeded,
  setAt: row.setAt,
  host: row.host ?? undefined,
});

/** What is sealed: the value with the account and the name it is for, so that a row moved to another opens for nobody. */
export const sealedFor = (accountId: string, name: string, value: string): string =>
  JSON.stringify({ a: accountId, n: name, v: value });

/** The value a sealed row holds, when it was sealed for this account and this name under this key. */
function opened(
  secrets: Secrets,
  accountId: string,
  name: string,
  sealed: string,
): string | undefined {
  const text = secrets.open("agent-secret", sealed);
  if (text === undefined) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" &&
      parsed !== null &&
      "a" in parsed &&
      parsed.a === accountId &&
      "n" in parsed &&
      parsed.n === name &&
      "v" in parsed &&
      typeof parsed.v === "string"
      ? parsed.v
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Writes a line of the account's record, in the transaction that does what it says, which does
 * nothing for a member who is out (ADR-0352).
 */
export async function note(
  tx: Transaction,
  access: {
    readonly accountId: string;
    readonly name: string;
    readonly action: SecretAccess;
    readonly actor: Actor;
    readonly seeded: boolean;
    readonly signIn?: SignInAt | undefined;
    readonly place?: string | undefined;
    readonly toId?: string | undefined;
    readonly now: Date;
  },
): Promise<void> {
  await stillIn(tx, access.actor.id);
  await tx.insert(agentSecretAccesses).values({
    personId: access.accountId,
    name: access.name,
    action: access.action,
    actorId: access.actor.id,
    agent: access.actor.agent ?? null,
    seeded: access.seeded,
    host: access.signIn?.host ?? null,
    within: access.signIn?.within ?? null,
    place: access.place ?? null,
    toId: access.toId ?? null,
    createdAt: access.now,
  });
}

/** The names of the account's secrets, with when each was set, by name: no value, and nothing noted. */
export async function listSecrets(database: Database, accountId: string): Promise<SecretRecord[]> {
  const rows = await drizzleOf(database)
    .select(columns)
    .from(agentSecrets)
    .where(eq(agentSecrets.personId, accountId))
    .orderBy(asc(agentSecrets.name));
  return rows.map(toRecord);
}

/** A value of an account's store, opened, under its name. */
export interface OpenedSecret {
  readonly name: string;
  readonly value: string;
}

/**
 * The values of the account's secrets, opened to be taken out of what the account's own session
 * sent the console (ADR-0383), or looked for in what the account writes (ADR-0398): answered to
 * nobody and kept nowhere, so nothing is noted on the account's record, which is of values set,
 * read, removed and said. One this deployment's key does not open is passed over.
 */
export async function secretValuesOf(
  database: Database,
  secrets: Secrets,
  accountId: string,
): Promise<OpenedSecret[]> {
  const rows = await drizzleOf(database)
    .select({ name: agentSecrets.name, sealed: agentSecrets.sealed })
    .from(agentSecrets)
    .where(eq(agentSecrets.personId, accountId));
  return rows.flatMap(({ name, sealed }) => {
    const value = opened(secrets, accountId, name, sealed);
    return value === undefined ? [] : [{ name, value }];
  });
}

/** Whom a member is named by where a secret is said to them: an agent account's handle, or a login. */
export type SaidTo = { readonly handle: string } | { readonly login: string };

/** The one member of the workspace so named; nobody where two of different providers go by the login. */
async function memberNamed(
  tx: Transaction,
  workspaceId: string,
  to: SaidTo,
): Promise<string | undefined> {
  const rows = await tx
    .select({ id: people.id })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        isNull(people.erasedAt),
        "handle" in to ? eq(people.handle, to.handle) : sameLogin(people.login, to.login),
      ),
    )
    .limit(2);
  return rows.length === 1 ? rows[0]?.id : undefined;
}

/**
 * Notes that the account let secrets through in words of its own (ADR-0398): each by its name, or
 * by what its form says it is where the store keeps none such, and where and to whom it said them.
 */
export async function noteSaid(
  database: Database,
  said: {
    readonly account: Pick<PersonRecord, "id" | "workspaceId">;
    readonly names: readonly string[];
    readonly actor: Actor;
    readonly place: string;
    readonly to?: SaidTo | undefined;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const toId =
      said.to === undefined ? undefined : await memberNamed(tx, said.account.workspaceId, said.to);
    for (const name of said.names) {
      await note(tx, {
        accountId: said.account.id,
        name,
        action: "said",
        actor: said.actor,
        seeded: false,
        place: said.place,
        toId,
        now: said.now,
      });
    }
  });
}

/** Which of its secrets are an account's sign-ins at other consoles, by their names: the package says of each whether it is one. */
export const isKeptSignIn = sql`${agentSecrets.name} like 'console.%' and not ${agentSecrets.seeded}`;

/**
 * The sign-ins an account keeps at other consoles (ADR-0394), opened for its own runner at the
 * console, which asks those consoles with them. As with a product's sign-in, that is what the
 * account keeps them for: nobody reads one, and nothing is noted.
 */
export async function keptSignInsOf(
  database: Database,
  secrets: Secrets,
  accountId: string,
): Promise<(SecretRecord & { readonly value: string })[]> {
  const rows = await drizzleOf(database)
    .select({ ...columns, sealed: agentSecrets.sealed })
    .from(agentSecrets)
    .where(and(eq(agentSecrets.personId, accountId), isKeptSignIn))
    .orderBy(asc(agentSecrets.name));
  return rows.flatMap(({ sealed, ...row }) => {
    const value = opened(secrets, accountId, row.name, sealed);
    return value === undefined ? [] : [{ ...toRecord(row), value }];
  });
}

/**
 * Sets a secret, a new one or over the one there was, and notes it on the account's record:
 * by the account itself, or seeded by a supervisor. An account keeps a bounded number.
 */
export async function setSecret(
  database: Database,
  secrets: Secrets,
  input: {
    readonly accountId: string;
    readonly name: string;
    readonly value: string;
    /** The day the value ends on, or null for none. */
    readonly expiresOn: string | null;
    readonly actor: Actor;
    /** Whether a supervisor sets it, where the account does otherwise. */
    readonly seeded: boolean;
    readonly limit: number;
    readonly now: Date;
  },
): Promise<SecretRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockStore(tx, input.accountId);
    return keepSecret(tx, secrets, input);
  });
}

/**
 * What a supervisor's seeding does (ADR-0087): `setSecret` as seeded, and whether the account
 * kept a secret of that name already, read under the lock the write holds. The account is told
 * of a secret put in and of a value changed in words of their own (ADR-0196), and two seedings
 * at once are told one after the other, the second as a change.
 */
export async function seedSecret(
  database: Database,
  secrets: Secrets,
  input: {
    readonly accountId: string;
    readonly name: string;
    readonly value: string;
    /** The day the value ends on, or null for none. */
    readonly expiresOn: string | null;
    readonly actor: Actor;
    readonly limit: number;
    readonly now: Date;
  },
): Promise<{ readonly secret: SecretRecord; readonly replaced: boolean }> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockStore(tx, input.accountId);
    const [there] = await tx
      .select({ name: agentSecrets.name })
      .from(agentSecrets)
      .where(and(eq(agentSecrets.personId, input.accountId), eq(agentSecrets.name, input.name)))
      .limit(1);
    const secret = await keepSecret(tx, secrets, { ...input, seeded: true });
    return { secret, replaced: there !== undefined };
  });
}

/**
 * The account's row, so that two secrets set at once cannot both be the last one allowed. An
 * account that was erased keeps no store (ADR-0352): a write that was under way while it was
 * erased is refused here, under the lock the erasure held.
 */
export async function lockStore(tx: Transaction, accountId: string): Promise<void> {
  const [row] = await tx
    .select({ erasedAt: people.erasedAt })
    .from(people)
    .where(eq(people.id, accountId))
    .for("update");
  if (row === undefined || row.erasedAt !== null) {
    throw new MemberOutError("erased", accountId);
  }
}

/**
 * What `setSecret` does, in a transaction that holds the account's row (`lockStore`): for the
 * store's own routes, and for an offer the account takes (ADR-0169), whose value is moved into
 * the store in the transaction that ends the offer. With `fresh`, a name the account keeps
 * already is refused, `secret.exists`, and nothing is written.
 */
export async function keepSecret(
  tx: Transaction,
  secrets: Secrets,
  input: {
    readonly accountId: string;
    readonly name: string;
    readonly value: string;
    readonly expiresOn: string | null;
    readonly actor: Actor;
    readonly seeded: boolean;
    readonly limit: number;
    readonly fresh?: boolean | undefined;
    readonly now: Date;
  },
): Promise<SecretRecord> {
  const { accountId, name, actor, seeded, now } = input;
  const [held] = await tx
    .select({ count: count() })
    .from(agentSecrets)
    .where(eq(agentSecrets.personId, accountId));
  const [there] = await tx
    .select({ name: agentSecrets.name })
    .from(agentSecrets)
    .where(and(eq(agentSecrets.personId, accountId), eq(agentSecrets.name, name)))
    .limit(1);
  if (there !== undefined && input.fresh === true) {
    throw new SecretError("secret.exists");
  }
  if (there === undefined && (held?.count ?? 0) >= input.limit) {
    throw new SecretError("secret.too_many");
  }
  const written = {
    sealed: secrets.seal("agent-secret", sealedFor(accountId, name, input.value)),
    expiresOn: input.expiresOn,
    seeded,
    setById: actor.id,
    setAt: now,
    // A value set anew has a day of its own to be told of.
    warnedOn: null,
  };
  const [row] = await tx
    .insert(agentSecrets)
    .values({ personId: accountId, name, ...written, createdAt: now })
    .onConflictDoUpdate({ target: [agentSecrets.personId, agentSecrets.name], set: written })
    .returning(columns);
  if (row === undefined) {
    throw new Error("secret upsert returned no row");
  }
  await note(tx, { accountId, name, action: "set", actor, seeded, now });
  return toRecord(row);
}

/**
 * The value of a secret, for the account itself, and the reading noted on its record. A value
 * this deployment's key does not open, or one sealed for another account or name, is
 * `secret.unreadable`, and nothing is read.
 */
export async function readSecret(
  database: Database,
  secrets: Secrets,
  input: {
    readonly accountId: string;
    readonly name: string;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<SecretRecord & { readonly value: string }> {
  const { accountId, name, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .select({ ...columns, sealed: agentSecrets.sealed })
      .from(agentSecrets)
      .where(and(eq(agentSecrets.personId, accountId), eq(agentSecrets.name, name)))
      .limit(1);
    if (row === undefined) {
      throw new SecretError("secret.not_found");
    }
    const value = opened(secrets, accountId, name, row.sealed);
    if (value === undefined) {
      throw new SecretError("secret.unreadable");
    }
    await note(tx, { accountId, name, action: "read", actor, seeded: row.seeded, now });
    return { ...toRecord(row), value };
  });
}

/**
 * Says the host a secret belongs to (ADR-0208), or none with `null`: the account's own word, by
 * its browser's first use of the secret or by its command. A first use (`first`) takes the host
 * only where the secret has none yet, in the one statement, so that of two at once one alone
 * takes it; the secret is answered as it is either way. The value is not opened and nothing is
 * noted on the record, which is of values set, read and removed; `secret.not_found` for one that
 * is not there.
 */
export async function bindSecret(
  database: Database,
  input: {
    readonly accountId: string;
    readonly name: string;
    readonly host: string | null;
    readonly first?: boolean | undefined;
  },
): Promise<SecretRecord> {
  const db = drizzleOf(database);
  const named = and(eq(agentSecrets.personId, input.accountId), eq(agentSecrets.name, input.name));
  const [row] = await db
    .update(agentSecrets)
    .set({ host: input.host })
    .where(input.first === true ? and(named, isNull(agentSecrets.host)) : named)
    .returning(columns);
  if (row !== undefined) {
    return toRecord(row);
  }
  // A first use that found a host said before it: the secret as it is, which says where.
  const [kept] =
    input.first === true ? await db.select(columns).from(agentSecrets).where(named).limit(1) : [];
  if (kept === undefined) {
    throw new SecretError("secret.not_found");
  }
  return toRecord(kept);
}

/** Removes a secret, and notes it on the account's record; `secret.not_found` for one that is not there. */
export async function removeSecret(
  database: Database,
  input: {
    readonly accountId: string;
    readonly name: string;
    readonly actor: Actor;
    /** Whether a supervisor removes it, where the account does otherwise. */
    readonly seeded: boolean;
    readonly now: Date;
  },
): Promise<void> {
  const { accountId, name, actor, seeded, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .delete(agentSecrets)
      .where(and(eq(agentSecrets.personId, accountId), eq(agentSecrets.name, name)))
      .returning({ name: agentSecrets.name });
    if (row === undefined) {
      throw new SecretError("secret.not_found");
    }
    await note(tx, { accountId, name, action: "removed", actor, seeded, now });
  });
}

/**
 * The account's record of its store, the newest first: a page of it, from before `before` on,
 * and how many lines there are from there on, this page and every one after it (ADR-0275).
 */
export async function listSecretAccesses(
  database: Database,
  accountId: string,
  page: { readonly before: number | undefined; readonly limit: number },
): Promise<{
  readonly items: SecretAccessRecord[];
  readonly more: boolean;
  readonly total: number;
}> {
  const handle = drizzleOf(database);
  const where = and(
    eq(agentSecretAccesses.personId, accountId),
    page.before === undefined ? undefined : lt(agentSecretAccesses.id, page.before),
  );
  const [rows, [counted]] = await Promise.all([
    handle
      .select({
        id: agentSecretAccesses.id,
        name: agentSecretAccesses.name,
        action: agentSecretAccesses.action,
        agent: agentSecretAccesses.agent,
        seeded: agentSecretAccesses.seeded,
        host: agentSecretAccesses.host,
        within: agentSecretAccesses.within,
        place: agentSecretAccesses.place,
        createdAt: agentSecretAccesses.createdAt,
        by: personColumns(people),
        to: personColumns(readers),
      })
      .from(agentSecretAccesses)
      .leftJoin(people, eq(people.id, agentSecretAccesses.actorId))
      .leftJoin(readers, eq(readers.id, agentSecretAccesses.toId))
      .where(where)
      .orderBy(desc(agentSecretAccesses.id))
      .limit(page.limit + 1),
    handle.select({ total: count() }).from(agentSecretAccesses).where(where),
  ]);
  return {
    items: rows.slice(0, page.limit).map((row) => ({
      id: row.id,
      name: row.name,
      action: row.action,
      by: row.by === null ? undefined : toPerson(row.by),
      agent: row.agent ?? undefined,
      seeded: row.seeded,
      signIn:
        row.host === null || row.within === null
          ? undefined
          : { host: row.host, within: row.within },
      place: row.place ?? undefined,
      to: row.to === null ? undefined : toPerson(row.to),
      at: row.createdAt,
    })),
    more: rows.length > page.limit,
    total: counted?.total ?? 0,
  };
}
