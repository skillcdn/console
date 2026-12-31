import {
  hasLogin,
  isProviderKey,
  type MembershipSource,
  type PersonKind,
  type PersonRole,
  type PersonStatus,
  type ProviderKey,
  type RestAvatarParts,
  type RestHome,
} from "@skillcdn/console/api";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import * as z from "zod";
import { DomainError, MemberOutError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { listings, people, workspaces } from "../schema.js";
import { administratorsWaiting, lastAdministrator } from "./administering.js";
import { tellPeople } from "./changes.js";
import { type Actor, recordEvent } from "./events.js";
import { BoundError, roomForMember } from "./usage.js";
import { addressAnew, whereAnswerersMove } from "./who-answers.js";

// The people of the workspace: everyone who signed in through an identity provider and was let
// in, and the logins an administrator let in that nobody has signed in with yet (ADR-0022).
// Identity data: every query names the person, or the workspace they are all in.

export interface PersonRecord {
  readonly id: string;
  readonly workspaceId: string;
  /** What the member is (ADR-0084): a person, or an agent account. */
  readonly kind: PersonKind;
  /**
   * The identity provider, and its immutable id of the account: what a person is known by. An
   * agent account carries the id from the day it is added where the host said which account its
   * login is (ADR-0126), and none until its first sign-in where the host did not.
   */
  readonly host: ProviderKey;
  readonly hostAccountId: string | undefined;
  /** Whether anyone has signed in as the member: always for a person, and not yet for an agent account just added. */
  readonly signedIn: boolean;
  readonly login: string;
  readonly name: string | undefined;
  readonly avatarUrl: string | undefined;
  /** An administrator configures the board, a member works on it. */
  readonly role: PersonRole;
  /** Whether they are in; a deactivated person is kept and refused. */
  readonly status: PersonStatus;
  /** What let them in at their last sign-in. */
  readonly source: MembershipSource;
  readonly deactivatedAt: Date | undefined;
  /** The id of the person they report to, set by an administrator; none for nobody. */
  readonly managerId: string | undefined;
  /** The language the person reads in (ADR-0065), a tag: the one they chose, else the one the pages first saw them in; none until then. */
  readonly language: string | undefined;
  /** The person's work email, lowercase: Google's at sign-in, else an administrator's word; none until known. */
  readonly email: string | undefined;
  /** An agent account's handle (ADR-0084), which never changes; none for a person. */
  readonly handle: string | undefined;
  /** What the member does, in a line; none until an administrator says. */
  readonly title: string | undefined;
  /** What an agent account's avatar is drawn from; none for a person. */
  readonly avatarParts: RestAvatarParts | undefined;
  /**
   * Whether an administrator erased the member (ADR-0352): the row is what their writing is
   * attributed to, and says nothing of who they were. Left out for everyone else.
   */
  readonly erased?: boolean | undefined;
  /** When the erasure an administrator asked for begins (ADR-0406); left out where none waits. */
  readonly eraseAt?: Date | undefined;
}

/**
 * Whether nobody has signed in with the account yet: an agent account an administrator made,
 * until its first sign-in. One made with no login waits for none (ADR-0393).
 */
export const isInvited = (person: PersonRecord): boolean =>
  !person.signedIn && person.erased !== true && hasLogin(person.login);

/** What is wrong with a change to a person. `code` is what the API answers with. */
export class PersonError extends DomainError {
  /** With `person.last_admin`: who is named an administrator too and never came, by handle or login. */
  readonly waiting: readonly string[];

  constructor(
    code:
      | "person.not_found"
      | "person.last_admin"
      | "person.of_organization"
      | "person.invalid_manager"
      | "person.email_taken"
      | "person.manager_required"
      | "person.still_in",
    waiting: readonly string[] = [],
  ) {
    super(
      code,
      waiting.length === 0
        ? PERSON_ERROR_WORDS[code]
        : `${PERSON_ERROR_WORDS[code]} who has signed in: ${waiting.join(", ")} never did`,
    );
    this.waiting = waiting;
  }
}

const PERSON_ERROR_WORDS = {
  "person.not_found": "the person was not found",
  "person.last_admin": "the board would be left without an administrator",
  "person.of_organization": "the organization says who is in; the person cannot be changed here",
  "person.invalid_manager":
    "the manager is not another active person of the workspace, or reports to this person already",
  "person.email_taken": "the address is another person's in this workspace",
  "person.manager_required":
    "an agent account always has a manager: name another, the manager is never taken away",
  "person.still_in": "the member is still in: let them go first, then erase them",
} as const;

/** What is wrong with a listing. `code` is what the API answers with. */
export class ListingError extends DomainError {
  constructor(code: "listing.not_found" | "listing.exists") {
    super(
      code,
      code === "listing.not_found"
        ? "the listing was not found"
        : "the login is let in already, or is a member's",
    );
  }
}

/** A person as their provider told it at sign-in: what is written down about them. */
export interface HostAccount {
  readonly hostAccountId: string;
  readonly login: string;
  readonly name: string | undefined;
  readonly avatarUrl: string | undefined;
  /** The account's verified address, where the provider vouches for one (Google); kept as the person's work email at every sign-in. */
  readonly email?: string | undefined;
}

/** A login an administrator let in, bound to the person once someone signed in with it. */
export interface ListingRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly host: ProviderKey;
  readonly login: string;
  readonly personId: string | undefined;
  /** The role its person is given at their first sign-in with it (ADR-0244); none for a member. */
  readonly role: "admin" | undefined;
  readonly createdAt: Date;
}

/** The `people` table, or an alias of it joined under another name. */
interface PersonTable {
  readonly id: AnyPgColumn;
  readonly workspaceId: AnyPgColumn;
  readonly kind: AnyPgColumn;
  readonly host: AnyPgColumn;
  readonly hostAccountId: AnyPgColumn;
  readonly login: AnyPgColumn;
  readonly name: AnyPgColumn;
  readonly avatarUrl: AnyPgColumn;
  readonly role: AnyPgColumn;
  readonly status: AnyPgColumn;
  readonly source: AnyPgColumn;
  readonly deactivatedAt: AnyPgColumn;
  readonly managerId: AnyPgColumn;
  readonly language: AnyPgColumn;
  readonly email: AnyPgColumn;
  readonly handle: AnyPgColumn;
  readonly title: AnyPgColumn;
  readonly avatarParts: AnyPgColumn;
  readonly lastLoginAt: AnyPgColumn;
  readonly erasedAt: AnyPgColumn;
  readonly eraseAt: AnyPgColumn;
}

/** For this directory only: the columns a {@link PersonRecord} is made of, from `table`. */
export const personColumns = <T extends PersonTable>(
  table: T,
): { [Column in keyof PersonTable]: T[Column] } => ({
  id: table.id,
  workspaceId: table.workspaceId,
  kind: table.kind,
  host: table.host,
  hostAccountId: table.hostAccountId,
  login: table.login,
  name: table.name,
  avatarUrl: table.avatarUrl,
  role: table.role,
  status: table.status,
  source: table.source,
  deactivatedAt: table.deactivatedAt,
  managerId: table.managerId,
  language: table.language,
  email: table.email,
  handle: table.handle,
  title: table.title,
  avatarParts: table.avatarParts,
  lastLoginAt: table.lastLoginAt,
  erasedAt: table.erasedAt,
  eraseAt: table.eraseAt,
});

type PersonRow = {
  readonly id: string;
  readonly workspaceId: string;
  readonly kind: string;
  readonly host: string;
  readonly hostAccountId: string | null;
  readonly login: string;
  readonly name: string | null;
  readonly avatarUrl: string | null;
  readonly role: string;
  readonly status: string;
  readonly source: string;
  readonly deactivatedAt: Date | null;
  readonly managerId: string | null;
  readonly language: string | null;
  readonly email: string | null;
  readonly handle: string | null;
  readonly title: string | null;
  readonly avatarParts: RestAvatarParts | null;
  /** When the member last signed in, as the column or as JSON carries it: only whether it is there is read. */
  readonly lastLoginAt: Date | string | null;
  /** When the member was erased, as the column or as JSON carries it: only whether it is there is read. */
  readonly erasedAt?: Date | string | null | undefined;
  /** When an erasure begins; left out by what reads a person out of JSON, for whom nothing shows it. */
  readonly eraseAt?: Date | null | undefined;
};

export const toPerson = (row: PersonRow): PersonRecord => ({
  id: row.id,
  workspaceId: row.workspaceId,
  kind: row.kind as PersonKind,
  host: row.host as ProviderKey,
  hostAccountId: row.hostAccountId ?? undefined,
  signedIn: row.lastLoginAt !== null,
  login: row.login,
  name: row.name ?? undefined,
  avatarUrl: row.avatarUrl ?? undefined,
  role: row.role as PersonRole,
  status: row.status as PersonStatus,
  source: row.source as MembershipSource,
  deactivatedAt: row.deactivatedAt ?? undefined,
  managerId: row.managerId ?? undefined,
  language: row.language ?? undefined,
  email: row.email ?? undefined,
  handle: row.handle ?? undefined,
  title: row.title ?? undefined,
  avatarParts: row.avatarParts ?? undefined,
  ...(row.erasedAt === null || row.erasedAt === undefined ? {} : { erased: true }),
  ...(row.eraseAt === null || row.eraseAt === undefined ? {} : { eraseAt: row.eraseAt }),
});

/** What stands on the row of a member no erasure waits for (ADR-0406): whoever is back in is erased no more. */
export const NO_ERASURE_WAITS = {
  eraseAt: null,
  eraseById: null,
  eraseAgent: null,
  erasePutOff: false,
} as const;

/** Calls the erasure off that waits for the member (ADR-0406), and tells the board. */
export async function noLongerErased(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly person: { readonly id: string; readonly login: string };
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, person, now } = input;
  const [row] = await tx
    .update(people)
    .set({ ...NO_ERASURE_WAITS, updatedAt: now })
    .where(eq(people.id, person.id))
    .returning(personColumns(people));
  if (row === undefined) {
    throw new PersonError("person.not_found");
  }
  await recordEvent(tx, {
    workspaceId,
    kind: "person.erasure_called_off",
    actor,
    data: { login: person.login, personId: person.id },
    now,
  });
  return toPerson(row);
}

/**
 * A person as one JSON object, for a query that reads several people inside one row: the workers
 * of a task, whom a decision is addressed to. The columns of {@link personColumns}, under the same
 * names; read back with {@link peopleFromJson}.
 */
export const personJson = (table: PersonTable): SQL =>
  sql`json_build_object('id', ${table.id}, 'workspaceId', ${table.workspaceId}, 'kind', ${table.kind}, 'host', ${table.host}, 'hostAccountId', ${table.hostAccountId}, 'login', ${table.login}, 'name', ${table.name}, 'avatarUrl', ${table.avatarUrl}, 'role', ${table.role}, 'status', ${table.status}, 'source', ${table.source}, 'deactivatedAt', ${table.deactivatedAt}, 'managerId', ${table.managerId}, 'language', ${table.language}, 'email', ${table.email}, 'handle', ${table.handle}, 'title', ${table.title}, 'avatarParts', ${table.avatarParts}, 'lastLoginAt', ${table.lastLoginAt}, 'erasedAt', ${table.erasedAt})`;

const avatarPartsRow = z.object({
  set: z.number(),
  palette: z.number(),
  ground: z.number(),
  form: z.number(),
  material: z.number(),
  accent: z.number(),
  vein: z.number(),
});

const personJsonRow = z.object({
  id: z.string(),
  workspaceId: z.string(),
  kind: z.string(),
  host: z.string(),
  hostAccountId: z.nullable(z.string()),
  login: z.string(),
  name: z.nullable(z.string()),
  avatarUrl: z.nullable(z.string()),
  role: z.string(),
  status: z.string(),
  source: z.string(),
  deactivatedAt: z.nullable(z.string()),
  managerId: z.nullable(z.string()),
  language: z.nullable(z.string()),
  email: z.nullable(z.string()),
  handle: z.nullable(z.string()),
  title: z.nullable(z.string()),
  avatarParts: z.nullable(avatarPartsRow),
  lastLoginAt: z.nullable(z.string()),
  erasedAt: z.optional(z.nullable(z.string())),
});
const personJsonRows = z.array(personJsonRow);

/** The people a row carries as JSON ({@link personJson}), in the order the query gave them. */
export function peopleFromJson(value: unknown): PersonRecord[] {
  const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value;
  return personJsonRows.parse(parsed ?? []).map((row) =>
    toPerson({
      ...row,
      deactivatedAt: row.deactivatedAt === null ? null : new Date(row.deactivatedAt),
    }),
  );
}

export const listingColumns = {
  id: listings.id,
  workspaceId: listings.workspaceId,
  host: listings.host,
  login: listings.login,
  personId: listings.personId,
  role: listings.role,
  createdAt: listings.createdAt,
};

export const toListing = (row: {
  readonly id: string;
  readonly workspaceId: string;
  readonly host: string;
  readonly login: string;
  readonly personId: string | null;
  readonly role: string | null;
  readonly createdAt: Date;
}): ListingRecord => ({
  id: row.id,
  workspaceId: row.workspaceId,
  host: row.host as ProviderKey,
  login: row.login,
  personId: row.personId ?? undefined,
  role: row.role === "admin" ? "admin" : undefined,
  createdAt: row.createdAt,
});

/** Tables joined for the owner and the workers of a task, the raiser, the decider and the answerer of a decision. */
export const owners = alias(people, "owners");
export const workers = alias(people, "workers");
/** Who judges a task when it is up for review (ADR-0215). */
export const reviewers = alias(people, "reviewers");
export const raisers = alias(people, "raisers");
export const deciders = alias(people, "deciders");
export const answerers = alias(people, "answerers");
/** Who wrote what followed a decision (ADR-0056). */
export const outcomeWriters = alias(people, "outcome_writers");
export const actors = alias(people, "actors");

/** Logins are compared as the hosts compare them: without regard to case. */
export const sameLogin = (column: AnyPgColumn, login: string) =>
  sql`lower(${column}) = lower(${login})`;

/**
 * The listing that admits an account signing in, or nothing: one bound to this very account,
 * whatever it is called now, else one nobody has signed in with that is spelled as the
 * account's login. A listing bound to another account admits nobody else: a login the host let
 * someone else take is not theirs here. An agent account's listing is bound from the day the
 * account is added where the host said which account its login is (ADR-0126), and admits that
 * account alone, before its first sign-in as after.
 */
export async function findListingFor(
  database: Database,
  workspaceId: string,
  host: ProviderKey,
  account: { readonly accountId: string; readonly login: string },
): Promise<ListingRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(listingColumns)
    .from(listings)
    .leftJoin(people, eq(people.id, listings.personId))
    .where(
      and(
        eq(listings.workspaceId, workspaceId),
        eq(listings.host, host),
        or(
          eq(people.hostAccountId, account.accountId),
          // Bound to no account: a login an administrator let in, or an agent account an
          // administrator made (ADR-0084) whose account the host did not say, which waits for
          // its first sign-in; whether that sign-in may bind it is `savePerson`'s to say.
          and(
            or(isNull(listings.personId), isNull(people.hostAccountId)),
            sameLogin(listings.login, account.login),
          ),
        ),
      ),
    )
    // A listing bound to the account before one merely spelled as its login.
    .orderBy(asc(sql`${people.hostAccountId} is null`))
    .limit(1);
  return row === undefined ? undefined : toListing(row);
}

/** The grants (ADR-0244) a login is given the role by at its first sign-in: spelled as it and bound to nobody, or bound to its member. */
const grantsOf = (
  workspaceId: string,
  of: {
    readonly host: ProviderKey;
    readonly login: string;
    /** The member's, where there is one. */
    readonly id: string | undefined;
  },
): SQL | undefined =>
  and(
    eq(listings.workspaceId, workspaceId),
    eq(listings.host, of.host),
    eq(listings.role, "admin"),
    or(
      and(isNull(listings.personId), sameLogin(listings.login, of.login)),
      of.id === undefined ? undefined : eq(listings.personId, of.id),
    ),
  );

/**
 * Takes back the grant that waits for a member's first sign-in, as the role is taken from them:
 * left where it is, it would make them an administrator again as they sign in. The listing still
 * lets them in. Answers whether there was one. Under the lock on the workspace's row, as a
 * sign-in reads it.
 */
export async function takeBackGrant(
  tx: Transaction,
  workspaceId: string,
  person: PersonRecord,
): Promise<boolean> {
  const taken = await tx
    .update(listings)
    .set({ role: null })
    .where(grantsOf(workspaceId, person))
    .returning({ id: listings.id });
  return taken.length > 0;
}

/**
 * The administrator's role the operator granted a login nobody had signed in with yet
 * (ADR-0244): a listing spelled as the login, bound to nobody, that carries the role. It lets
 * the login in as any listing does, and its person is made an administrator at that first
 * sign-in, whatever else admits them. An agent account an administrator made for the login
 * after the grant took the listing over, and its first sign-in is given the role as well
 * (`waiting`, the account's row). Read under the lock on the workspace's row, as `admin grant`
 * and `admin revoke` change it: a grant taken back while someone signs in is not given.
 */
async function waitingAdminGrant(
  tx: Transaction,
  workspaceId: string,
  host: ProviderKey,
  login: string,
  waiting: string | undefined,
): Promise<ListingRecord | undefined> {
  const [row] = await tx
    .select(listingColumns)
    .from(listings)
    .where(grantsOf(workspaceId, { host, login, id: waiting }))
    .limit(1);
  return row === undefined ? undefined : toListing(row);
}

/**
 * Binds the listing the person came in on to them, or lists them when the operator's own
 * naming let them in: from then on the listing is theirs, under whatever login they carry.
 */
async function bindListing(
  tx: Transaction,
  person: PersonRecord,
  listing: ListingRecord | undefined,
): Promise<void> {
  if (listing !== undefined) {
    if (listing.personId === undefined) {
      await tx
        .update(listings)
        .set({ personId: person.id })
        .where(and(eq(listings.id, listing.id), isNull(listings.personId)));
    }
    return;
  }
  const [bound] = await tx
    .select({ id: listings.id })
    .from(listings)
    .where(eq(listings.personId, person.id))
    .limit(1);
  if (bound !== undefined) {
    return;
  }
  await tx
    .insert(listings)
    .values({
      workspaceId: person.workspaceId,
      host: person.host,
      login: person.login,
      personId: person.id,
      listedById: null,
    })
    .onConflictDoNothing();
}

/**
 * Records that a person signed in: keyed by the provider's immutable id, so a renamed account
 * stays the same person, with the login, the name and the picture as the provider says now, and
 * what let them in this time. The first time is a joining, which the board is told about. A
 * `role` given is written; left out, a person keeps what they are, and a new one is a member.
 * A listing the person came in on is bound to them. A person deactivated by an administrator
 * stays out while their domain is what admits them (`"deactivated"`, and nothing is written);
 * one a listing admits again is reactivated, since an administrator listed them again. The
 * address the provider vouches for is the person's work email, written at every sign-in
 * (ADR-0069): whoever else of the workspace held it gives it up, and the board is told of each
 * address that changed, as an administrator's change tells it, by nobody.
 *
 * An agent account is bound to its account at the host when it is added, where the host said
 * which account its login is, and is then found here by that account as any member is
 * (ADR-0126). Whoever signs in under its login as another account, while it waits for its first
 * sign-in, is not let in (`"another_account"`). One the host did not say the account of is bound
 * here by its login, unless `bindsByLogin` says that nothing vouches for the login at this
 * sign-in (`"unconfirmed"`). Neither writes anything.
 */
export async function savePerson(
  database: Database,
  login: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly account: HostAccount;
    readonly role?: PersonRole | undefined;
    readonly source: MembershipSource;
    readonly listing?: ListingRecord | undefined;
    /**
     * Whether an agent account whose account the host never said may be bound by its login at
     * this sign-in (ADR-0126); it may where left out.
     */
    readonly bindsByLogin?: boolean | undefined;
    /**
     * How many people, and how many agent accounts, the workspace holds at most (ADR-0365);
     * unbounded where left out. Asked only where this sign-in would add one: someone new, or
     * someone taken out who comes back in.
     */
    readonly atMost?:
      | { readonly people?: number | undefined; readonly agentAccounts?: number | undefined }
      | undefined;
    readonly now: Date;
  },
): Promise<
  | { readonly person: PersonRecord; readonly joined: boolean }
  | "deactivated"
  | "another_account"
  | "unconfirmed"
  | "full"
> {
  const { workspaceId, host, account, role, source, listing, now } = login;
  const { email } = account;
  return drizzleOf(database).transaction(async (tx) => {
    // The workspace's row before any person's, as every change to the directory takes it: a
    // sign-in and an administrator writing an address come one after the other, and neither
    // holds a row the other waits for. `no key update`, on it and on the person, holds up
    // nothing that merely refers to them, an event, a task, a session, and waits on none.
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("no key update");
    const known = and(
      eq(people.workspaceId, workspaceId),
      eq(people.host, host),
      eq(people.hostAccountId, account.hostAccountId),
    );
    const read = () =>
      tx
        .select({
          id: people.id,
          status: people.status,
          email: people.email,
          kind: people.kind,
          lastLoginAt: people.lastLoginAt,
          login: people.login,
          name: people.name,
          avatarUrl: people.avatarUrl,
        })
        .from(people)
        .where(known)
        .for("no key update");
    let [before] = await read();
    if (before === undefined) {
      // Nobody is known by this account. The login may be an agent account's that waits for its
      // first sign-in bound to another account of the host (ADR-0126): whoever has come to
      // carry the name since is not that account, and is let in as nobody while it waits.
      const [waiting] = await tx
        .select({ id: people.id })
        .from(people)
        .where(
          and(
            eq(people.workspaceId, workspaceId),
            eq(people.host, host),
            eq(people.kind, "agent"),
            eq(people.status, "active"),
            isNotNull(people.hostAccountId),
            isNull(people.lastLoginAt),
            isNull(people.erasedAt),
            sameLogin(people.login, account.login),
          ),
        )
        .limit(1);
      if (waiting !== undefined) {
        return "another_account";
      }
      // An agent account an administrator made (ADR-0084) whose account the host did not say is
      // a row bound to none: its first sign-in with the login it was made with binds the
      // provider's account to it, where something vouches for the login at this sign-in, and
      // from then on it is known by that account, whatever the login becomes.
      const unbound = and(
        eq(people.workspaceId, workspaceId),
        eq(people.host, host),
        isNull(people.hostAccountId),
        // An erased row is bound to no account and is nobody's to become (ADR-0352).
        isNull(people.erasedAt),
        sameLogin(people.login, account.login),
      );
      if (login.bindsByLogin === false) {
        const [held] = await tx.select({ id: people.id }).from(people).where(unbound).limit(1);
        if (held !== undefined) {
          return "unconfirmed";
        }
      } else {
        const [bound] = await tx
          .update(people)
          .set({ hostAccountId: account.hostAccountId })
          .where(unbound)
          .returning({ id: people.id });
        if (bound !== undefined) {
          [before] = await read();
        }
      }
    }
    const agent = before?.kind === "agent";
    const first = before === undefined || before.lastLoginAt === null;
    const reactivated = before?.status === "deactivated";
    if (reactivated && source === "domain") {
      return "deactivated";
    }
    // One more who is in, where the workspace holds as many as it may (ADR-0365): refused before
    // anything is written. Whoever is in already signs in as ever.
    if (before === undefined || reactivated) {
      try {
        await roomForMember(
          tx,
          workspaceId,
          agent ? "agent" : "person",
          agent ? login.atMost?.agentAccounts : login.atMost?.people,
        );
      } catch (error) {
        if (error instanceof BoundError) {
          return "full";
        }
        throw error;
      }
    }
    // The operator's grant of an administrator's role to this login (ADR-0244), given here and
    // once: bound to the person where it is what let them in, and otherwise given up, since what
    // admits them is the organization's or the domain's.
    const grant = await waitingAdminGrant(
      tx,
      workspaceId,
      host,
      account.login,
      first ? before?.id : undefined,
    );
    const granted = role ?? (grant === undefined ? undefined : "admin");
    // The address the provider vouches for is this person's, one per workspace: whoever else
    // holds it gives it up, whether an administrator wrote it on them or they are the person of
    // an account the provider has since made again under another id.
    const gaveUp =
      email === undefined
        ? []
        : await tx
            .update(people)
            .set({ email: null, updatedAt: now })
            .where(
              and(
                eq(people.workspaceId, workspaceId),
                eq(people.email, email),
                // Told apart with `is distinct from`: a row nobody has signed in with has no account.
                or(
                  ne(people.host, host),
                  sql`${people.hostAccountId} is distinct from ${account.hostAccountId}`,
                ),
              ),
            )
            .returning({ id: people.id, login: people.login });
    const [row] = await tx
      .insert(people)
      .values({
        workspaceId,
        host,
        hostAccountId: account.hostAccountId,
        login: account.login,
        name: account.name ?? null,
        avatarUrl: account.avatarUrl ?? null,
        role: granted ?? "member",
        source,
        // The address the provider vouches for is the person's work email, kept at every sign-in.
        ...(email === undefined ? {} : { email }),
        // By the console's clock, as an event or a project is dated: what a member's date is
        // read against is, and the database's clock need not agree with it.
        createdAt: now,
        lastLoginAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [people.workspaceId, people.host, people.hostAccountId],
        set: {
          login: account.login,
          // An agent account's name and picture are the console's own (ADR-0084), where a
          // person's are the provider's at each sign-in. The role the operator's naming gives
          // its login is written as a person's is (ADR-0180).
          ...(agent ? {} : { name: account.name ?? null, avatarUrl: account.avatarUrl ?? null }),
          ...(email === undefined ? {} : { email }),
          ...(granted === undefined ? {} : { role: granted }),
          source,
          status: "active",
          deactivatedAt: null,
          ...NO_ERASURE_WAITS,
          lastLoginAt: now,
          updatedAt: now,
        },
      })
      .returning(personColumns(people));
    if (row === undefined) {
      throw new Error("person upsert returned no row");
    }
    const person = toPerson(row);
    if (source === "listed") {
      await bindListing(tx, person, listing);
    }
    if (grant !== undefined) {
      if (grant.personId !== undefined || (source === "listed" && listing?.id === grant.id)) {
        await tx.update(listings).set({ role: null }).where(eq(listings.id, grant.id));
      } else {
        await tx.delete(listings).where(and(eq(listings.id, grant.id), isNull(listings.personId)));
      }
    }
    // Said as the PATCH says it, the login and whether an address is set, never the address:
    // what a plugin that matches people by address needs to match them again.
    for (const other of gaveUp) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.email_changed",
        actor: undefined,
        data: { login: other.login, personId: other.id, set: false },
        now,
      });
    }
    // One deactivated before they ever signed in is back as well, by the organization's word.
    if (reactivated) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.reactivated",
        actor: undefined,
        data: { login: person.login, personId: person.id },
        now,
      });
    }
    // The first sign-in is the joining: of a row written now, or of an agent account's, written
    // when an administrator made it.
    if (first) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.joined",
        actor: { id: person.id },
        data: {},
        now,
      });
    } else {
      // What the provider calls them by, which the pages show wherever they stand: said once it
      // is another, since a page that is told of nothing goes on showing what they were called.
      const fields = [
        ...(before?.login === row.login ? [] : ["login"]),
        ...(before?.name === row.name ? [] : ["name"]),
        ...(before?.avatarUrl === row.avatarUrl ? [] : ["avatar"]),
      ];
      if (fields.length > 0) {
        await recordEvent(tx, {
          workspaceId,
          kind: "person.updated",
          actor: undefined,
          data: {
            login: person.login,
            personId: person.id,
            fields,
            ...(person.handle === undefined ? {} : { handle: person.handle }),
          },
          now,
        });
      }
      if (email !== undefined && before?.email !== email) {
        await recordEvent(tx, {
          workspaceId,
          kind: "person.email_changed",
          actor: undefined,
          data: { login: person.login, personId: person.id, set: true },
          now,
        });
      }
    }
    // Somebody back in, or an administrator from now on, may stand over an account that answered
    // for itself while nobody did.
    if (reactivated || granted !== undefined) {
      await addressAnew(tx, { workspaceId, now });
    }
    return { person, joined: first };
  });
}

/**
 * The member an account of a provider is known as, or nothing: the row that carries the
 * provider's own id of the account, whatever the account is called now. Read, and nothing is
 * written: what a sign-in that may write nothing of a person is decided by (ADR-0361). An erased
 * row is bound to no account, and is nobody's to be found as.
 */
export async function findPersonOfAccount(
  database: Database,
  workspaceId: string,
  host: ProviderKey,
  hostAccountId: string,
): Promise<PersonRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(personColumns(people))
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.host, host),
        eq(people.hostAccountId, hostAccountId),
        isNull(people.erasedAt),
      ),
    )
    .limit(1);
  return row === undefined ? undefined : toPerson(row);
}

/**
 * The accounts at a provider that are in the workspace now, by the provider's own ids: whoever
 * signed in once and is still in. Nobody deactivated, erased, or listed and not signed in yet,
 * and no agent account that signs in as itself.
 */
export async function listSignInAccounts(
  database: Database,
  workspaceId: string,
): Promise<{ readonly provider: ProviderKey; readonly accountId: string }[]> {
  const rows = await drizzleOf(database)
    .select({ host: people.host, accountId: people.hostAccountId })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.status, "active"),
        isNull(people.erasedAt),
        isNotNull(people.lastLoginAt),
        isNotNull(people.hostAccountId),
      ),
    );
  return rows.flatMap(({ host, accountId }) =>
    accountId !== null && isProviderKey(host) ? [{ provider: host, accountId }] : [],
  );
}

export async function findPerson(
  database: Database,
  workspaceId: string,
  personId: string,
): Promise<PersonRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(personColumns(people))
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.id, personId)))
    .limit(1);
  return row === undefined ? undefined : toPerson(row);
}

/**
 * The person as the transaction sees them, under the lock on the workspace row: `for no key
 * update`, as a sign-in takes it, which holds every other change of the people and no insert
 * that refers to the workspace. A member who was erased (ADR-0352) is not found, since nothing
 * of them is changed any more; the erasure itself asks for them with `erased`.
 */
export async function lockedPerson(
  tx: Transaction,
  workspaceId: string,
  personId: string,
  erased?: "erased",
): Promise<PersonRecord> {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for("no key update");
  const [current] = await tx
    .select(personColumns(people))
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.id, personId)))
    .limit(1);
  if (current === undefined || (current.erasedAt !== null && erased === undefined)) {
    throw new PersonError("person.not_found");
  }
  return toPerson(current);
}

/**
 * Asks again, in the transaction that writes, whether the member is in (ADR-0352). Whoever
 * sends a request was decided before its body was read, and may have been let go and erased
 * since: what a runner or a session writes for its account asks here first, before any other
 * row is held, and is refused for a member who is deactivated or erased. The member's row is
 * held `for key share`, the lock every row that refers to it takes anyway, which an erasure
 * waits for and holds off: a write under way is in before the erasure removes, and one that
 * comes after finds the member erased.
 */
export async function stillIn(tx: Transaction, personId: string): Promise<void> {
  const [row] = await tx
    .select({ status: people.status, erasedAt: people.erasedAt })
    .from(people)
    .where(eq(people.id, personId))
    .for("key share");
  if (row === undefined || row.erasedAt !== null) {
    throw new MemberOutError("erased", personId);
  }
  if (row.status !== "active") {
    throw new MemberOutError("deactivated", personId);
  }
}

/**
 * Refuses a write of a row kept for a member who was erased (ADR-0352), as `stillIn` does and
 * under the same lock, and lets one for a member who is let go through: what others write to
 * an account that is out is theirs to write, and nothing is kept for one that is erased.
 */
export async function notErased(tx: Transaction, personId: string): Promise<void> {
  if (await isErased(tx, personId)) {
    throw new MemberOutError("erased", personId);
  }
}

/** Whether the member was erased, under the lock `notErased` asks under: for a writer that goes on without who they were. */
export async function isErased(tx: Transaction, personId: string): Promise<boolean> {
  const [row] = await tx
    .select({ erasedAt: people.erasedAt })
    .from(people)
    .where(eq(people.id, personId))
    .for("key share");
  return row === undefined || row.erasedAt !== null;
}

/** Whether the member is in, read once and with no lock: what a writer asks before it stores bytes, which no transaction takes back. */
export async function refuseOut(database: Database, personId: string): Promise<void> {
  const [row] = await drizzleOf(database)
    .select({ status: people.status, erasedAt: people.erasedAt })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  if (row === undefined || row.erasedAt !== null) {
    throw new MemberOutError("erased", personId);
  }
  if (row.status !== "active") {
    throw new MemberOutError("deactivated", personId);
  }
}

/** Refuses to take the last administrator away, or out, and says who is named one and never came. */
async function keepAdministrator(
  tx: Transaction,
  workspaceId: string,
  person: PersonRecord,
): Promise<void> {
  if (await lastAdministrator(tx, workspaceId, person)) {
    throw new PersonError("person.last_admin", await administratorsWaiting(tx, workspaceId));
  }
}

/**
 * Says what a person is and tells the board. The board keeps at least one administrator who
 * has been here as themselves (`administering.ts`): the count is taken under the lock on the
 * workspace row, so that two changes at once cannot both take the last one away. The role taken
 * away takes a grant with it that waits for the member's first sign-in. A change to what is
 * already so writes nothing.
 */
export async function updatePersonRole(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly role: PersonRole;
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, personId, role, now } = input;
  return whereAnswerersMove(database, { workspaceId, now }, async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId);
    const waited = role === "member" && (await takeBackGrant(tx, workspaceId, person));
    if (person.role === role && !waited) {
      return person;
    }
    // An agent account is made an administrator, and kept as the last one, as a person is
    // (ADR-0180).
    await keepAdministrator(tx, workspaceId, person);
    const [row] = await tx
      .update(people)
      .set({ role, updatedAt: now })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.role_changed",
      actor,
      data: { login: person.login, personId, role },
      now,
    });
    return toPerson(row);
  });
}

/**
 * Names whom a person reports to, or nobody, and tells the board: the reporting line of the
 * directory, which the plugins read as a default (`managerId` on a person) in place of a line of
 * their own. The manager is another active person of the workspace who does not report to this
 * person, directly or through others, so that the line never loops. What is already so writes
 * nothing.
 */
export async function updatePersonManager(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    /** The manager's id, or null for nobody. */
    readonly managerId: string | null;
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, personId, managerId, now } = input;
  return whereAnswerersMove(database, { workspaceId, now }, async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId);
    if ((person.managerId ?? null) === managerId) {
      return person;
    }
    // An agent account always has someone answerable for it: its manager is replaced, never
    // taken away (ADR-0084).
    if (person.kind === "agent" && managerId === null) {
      throw new PersonError("person.manager_required");
    }
    let managerLogin: string | null = null;
    if (managerId !== null) {
      if (managerId === personId) {
        throw new PersonError("person.invalid_manager");
      }
      const [manager] = await tx
        .select(personColumns(people))
        .from(people)
        .where(
          and(
            eq(people.workspaceId, workspaceId),
            eq(people.id, managerId),
            eq(people.status, "active"),
          ),
        )
        .limit(1);
      if (manager === undefined) {
        throw new PersonError("person.invalid_manager");
      }
      // Up the line from the manager: meeting the person again would close a loop.
      let above = manager.managerId;
      for (let steps = 0; above !== null && steps < 1000; steps += 1) {
        if (above === personId) {
          throw new PersonError("person.invalid_manager");
        }
        const [next] = await tx
          .select({ managerId: people.managerId })
          .from(people)
          .where(eq(people.id, above))
          .limit(1);
        above = next?.managerId ?? null;
      }
      managerLogin = manager.login;
    }
    const [row] = await tx
      .update(people)
      .set({ managerId, updatedAt: now })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.manager_changed",
      actor,
      data: {
        login: person.login,
        personId,
        manager: managerLogin,
        ...(managerId === null ? {} : { managerId }),
      },
      now,
    });
    return toPerson(row);
  });
}

/**
 * Writes a person's work email, or clears it, and tells the board that it changed, never what
 * it is: the address is read by an administrator, the person and a plugin with
 * `people:read:email`, and by nobody from the feed. Lowercase, one per workspace
 * (`person.email_taken`). What is already so writes nothing.
 */
export async function updatePersonEmail(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    /** The address, or null for none. */
    readonly email: string | null;
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, personId, now } = input;
  const email = input.email === null ? null : input.email.trim().toLowerCase();
  return drizzleOf(database).transaction(async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId);
    if ((person.email ?? null) === email) {
      return person;
    }
    if (email !== null) {
      const [other] = await tx
        .select({ id: people.id })
        .from(people)
        .where(
          and(
            eq(people.workspaceId, workspaceId),
            eq(people.email, email),
            sql`${people.id} <> ${personId}`,
          ),
        )
        .limit(1);
      if (other !== undefined) {
        throw new PersonError("person.email_taken");
      }
    }
    const [row] = await tx
      .update(people)
      .set({ email, updatedAt: now })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.email_changed",
      actor,
      data: { login: person.login, personId, set: email !== null },
      now,
    });
    return toPerson(row);
  });
}

/**
 * Says what a member does, in a line, or clears it, and tells the board (ADR-0084): every
 * member's, a person's as an agent account's. What is already so writes nothing.
 */
export async function updatePersonTitle(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    /** The title, or null for none. */
    readonly title: string | null;
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, personId, title, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId);
    if ((person.title ?? null) === title) {
      return person;
    }
    const [row] = await tx
      .update(people)
      .set({ title, updatedAt: now })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.updated",
      actor,
      data: {
        login: person.login,
        personId,
        fields: ["title"],
        ...(person.handle === undefined ? {} : { handle: person.handle }),
      },
      now,
    });
    return toPerson(row);
  });
}

/** Whether `asker` supervises the member (`supervises`, the policy's condition on a `people` row): an agent account they administer or are above. */
export async function isSupervised(
  database: Database,
  workspaceId: string,
  personId: string,
  supervises: SQL,
): Promise<boolean> {
  const [row] = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.id, personId), supervises))
    .limit(1);
  return row !== undefined;
}

/** Whether someone active reports to the person: what a plugin's role that follows the reporting line is held by (ADR-0068). */
export async function hasActiveReports(
  database: Database,
  workspaceId: string,
  personId: string,
): Promise<boolean> {
  const [row] = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.managerId, personId),
        eq(people.status, "active"),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** The ids of everyone someone active reports to: who holds a plugin's role that follows the reporting line (ADR-0068). */
export async function peopleWithReports(
  database: Database,
  workspaceId: string,
): Promise<ReadonlySet<string>> {
  const rows = await drizzleOf(database)
    .selectDistinct({ id: people.managerId })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.status, "active"),
        sql`${people.managerId} is not null`,
      ),
    );
  return new Set(rows.flatMap((row) => (row.id === null ? [] : [row.id])));
}

/**
 * Takes a person out, or back in, and tells the board (ADR-0022). Only a person the domain or
 * a listing let in: one the organization let in comes and goes with it, while the deployment
 * reads an organization at their provider (`organization`). Where it reads none any more,
 * nothing says who of them is in, every request of theirs is refused, and an administrator
 * lets them go here as anyone else, which is what erasing them asks first. Deactivating takes
 * the listing they came in on away, so that signing in again admits nobody; reactivating lists
 * them again. The board keeps at least one administrator who has been here as themselves. What is
 * already so writes nothing.
 * Whether who asks is in is asked before the change (ADR-0352), which may be of themselves: one
 * who takes themselves out was in until then, and one who was let go takes nobody back in.
 */
export async function updatePersonStatus(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly status: PersonStatus;
    /** The organization the deployment reads who is in from, where it names one. */
    readonly organization?: { readonly host: ProviderKey } | undefined;
    /** How many people, and how many agent accounts, the workspace holds at most (ADR-0365); unbounded where left out. */
    readonly atMost?:
      | { readonly people?: number | undefined; readonly agentAccounts?: number | undefined }
      | undefined;
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, personId, status, now } = input;
  return whereAnswerersMove(database, { workspaceId, now }, async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId);
    if (person.source === "organization" && input.organization?.host === person.host) {
      throw new PersonError("person.of_organization");
    }
    if (person.status === status) {
      return person;
    }
    await stillIn(tx, actor.id);
    if (status === "active") {
      await roomForMember(
        tx,
        workspaceId,
        person.kind,
        person.kind === "agent" ? input.atMost?.agentAccounts : input.atMost?.people,
      );
    }
    if (status === "deactivated") {
      await keepAdministrator(tx, workspaceId, person);
      await tx.delete(listings).where(eq(listings.personId, personId));
    }
    const [row] = await tx
      .update(people)
      .set({
        status,
        deactivatedAt: status === "deactivated" ? now : null,
        ...NO_ERASURE_WAITS,
        // An administrator's word is theirs from now on: no reading of the Workspace's
        // directory lets back in someone they deactivated (ADR-0242).
        outOfDirectoryAt: null,
        updatedAt: now,
      })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    const changed = toPerson(row);
    if (status === "active" && changed.source === "listed" && hasLogin(changed.login)) {
      // Listed again, under the login they carry: an unbound listing spelled so is theirs now.
      const [spelled] = await tx
        .update(listings)
        .set({ personId })
        .where(
          and(
            eq(listings.workspaceId, workspaceId),
            eq(listings.host, changed.host),
            isNull(listings.personId),
            sameLogin(listings.login, changed.login),
          ),
        )
        .returning({ id: listings.id });
      if (spelled === undefined) {
        await tx.insert(listings).values({
          workspaceId,
          host: changed.host,
          login: changed.login,
          personId,
          listedById: actor.id,
        });
      }
    }
    await recordEvent(tx, {
      workspaceId,
      kind: status === "deactivated" ? "person.deactivated" : "person.reactivated",
      actor,
      asked: true,
      data: { login: person.login, personId },
      now,
    });
    return changed;
  });
}

/**
 * Keeps the people the organization let in as the organization has them (ADR-0022): those not
 * in `members` any more are deactivated, those in it again reactivated, by the account's id,
 * and the board is told of each, by nobody. People let in by a listing or a domain are not
 * looked at. The time the organization was read is written on the workspace.
 */
export async function syncOrganization(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly members: readonly { readonly accountId: string }[];
    readonly now: Date;
  },
): Promise<{ readonly deactivated: string[]; readonly reactivated: string[] }> {
  const { workspaceId, host, members, now } = input;
  const ids = members.map((member) => member.accountId);
  return whereAnswerersMove(database, { workspaceId, now }, async (tx) => {
    const ofOrganization = and(
      eq(people.workspaceId, workspaceId),
      eq(people.host, host),
      eq(people.source, "organization"),
    );
    const gone =
      ids.length === 0
        ? []
        : await tx
            .update(people)
            .set({ status: "deactivated", deactivatedAt: now, updatedAt: now })
            .where(
              and(
                ofOrganization,
                eq(people.status, "active"),
                notInArray(people.hostAccountId, ids),
              ),
            )
            .returning({ id: people.id, login: people.login });
    const back =
      ids.length === 0
        ? []
        : await tx
            .update(people)
            .set({ status: "active", deactivatedAt: null, ...NO_ERASURE_WAITS, updatedAt: now })
            .where(
              and(
                ofOrganization,
                eq(people.status, "deactivated"),
                inArray(people.hostAccountId, ids),
              ),
            )
            .returning({ id: people.id, login: people.login });
    for (const row of gone) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.deactivated",
        actor: undefined,
        data: { login: row.login, personId: row.id },
        now,
      });
    }
    for (const row of back) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.reactivated",
        actor: undefined,
        data: { login: row.login, personId: row.id },
        now,
      });
    }
    await tx
      .update(workspaces)
      .set({ membersSyncedAt: now, updatedAt: now })
      .where(eq(workspaces.id, workspaceId));
    return {
      deactivated: gone.map((row) => row.login),
      reactivated: back.map((row) => row.login),
    };
  });
}

/** The administrators of the workspace who are in, by login: whom anyone may turn to. */
export async function listAdministrators(
  database: Database,
  workspaceId: string,
): Promise<PersonRecord[]> {
  const rows = await drizzleOf(database)
    .select(personColumns(people))
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.role, "admin"),
        eq(people.status, "active"),
      ),
    )
    .orderBy(asc(sql`lower(${people.login})`), asc(people.id));
  return rows.map(toPerson);
}

/**
 * What a person keeps of the pages: their own front page (ADR-0061), or nothing while they have
 * arranged nothing, and whether they closed the board's line on connecting an agent (ADR-0348).
 */
export async function ownPagesOf(
  database: Database,
  personId: string,
): Promise<{ readonly home: RestHome | undefined; readonly agentLineClosed: boolean }> {
  const [row] = await drizzleOf(database)
    .select({ home: people.home, agentLineClosed: people.agentLineClosed })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  return { home: row?.home ?? undefined, agentLineClosed: row?.agentLineClosed === true };
}

/** Keeps what the person arranged of the front page, or nothing; theirs to say while they are in. */
export async function setHome(
  database: Database,
  personId: string,
  home: RestHome | undefined,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, personId);
    await tx
      .update(people)
      .set({ home: home ?? null, updatedAt: now })
      .where(eq(people.id, personId));
    await tellPeople(tx, [personId]);
  });
}

/** Keeps whether the person closed the board's line on connecting an agent (ADR-0348). */
export async function setAgentLineClosed(
  database: Database,
  personId: string,
  closed: boolean,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, personId);
    await tx
      .update(people)
      .set({ agentLineClosed: closed, updatedAt: now })
      .where(eq(people.id, personId));
    await tellPeople(tx, [personId]);
  });
}

/** The language the person reads in, or nothing until the pages have seen them. */
export async function languageOf(
  database: Database,
  personId: string,
): Promise<string | undefined> {
  const [row] = await drizzleOf(database)
    .select({ language: people.language })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  return row?.language ?? undefined;
}

/** Keeps the person's language, or none; theirs to say while they are in. */
export async function setLanguage(
  database: Database,
  personId: string,
  language: string | undefined,
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, personId);
    await tx
      .update(people)
      .set({ language: language ?? null, updatedAt: now })
      .where(eq(people.id, personId));
    await tellPeople(tx, [personId]);
  });
}

/** What narrows the people read: the policy's condition, and a login looked up. */
export interface PeopleQuery {
  /** On a `people` row: whether the asker may see the person (auth/policy.ts). */
  readonly visible: SQL;
  /** One person, by their exact login, compared without regard to case. */
  readonly login?: string | undefined;
  /** One agent account, by its handle (ADR-0084): what the command takes as `@mira` wherever it takes a login. */
  readonly handle?: string | undefined;
}

/** The people of the workspace the asker may see, those in first, by login. */
export async function listPeople(
  database: Database,
  workspaceId: string,
  query: PeopleQuery,
): Promise<PersonRecord[]> {
  const rows = await drizzleOf(database)
    .select(personColumns(people))
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        // An erased member is on no list (ADR-0352): the row is there for what they wrote.
        isNull(people.erasedAt),
        query.visible,
        query.login === undefined ? undefined : sql`lower(${people.login}) = lower(${query.login})`,
        query.handle === undefined ? undefined : eq(people.handle, query.handle),
      ),
    )
    .orderBy(asc(people.status), asc(sql`lower(${people.login})`), asc(people.id));
  return rows.map(toPerson);
}

/** The logins let in that nobody has signed in with yet, by login. */
export async function listListings(
  database: Database,
  workspaceId: string,
): Promise<ListingRecord[]> {
  const rows = await drizzleOf(database)
    .select(listingColumns)
    .from(listings)
    .where(and(eq(listings.workspaceId, workspaceId), isNull(listings.personId)))
    .orderBy(asc(sql`lower(${listings.login})`), asc(listings.id));
  return rows.map(toListing);
}

/**
 * Lets a login in and tells the board: whoever signs in with that account at that host becomes
 * a person. A login listed already, or one an active person signs in as, is `listing.exists`:
 * a person in needs no listing, and one out is reactivated instead. Whoever carries the login
 * and waits to be erased waits no longer: an administrator's word to let them in takes them back
 * (ADR-0406), and the answer says so.
 */
export async function createListing(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly host: ProviderKey;
    readonly login: string;
    readonly now: Date;
  },
): Promise<ListingRecord & { readonly erasureCalledOff: boolean }> {
  const { workspaceId, actor, host, login, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const [listed] = await tx
      .select({ id: listings.id })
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
      throw new ListingError("listing.exists");
    }
    const [member] = await tx
      .select({ id: people.id })
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          eq(people.host, host),
          eq(people.status, "active"),
          isNull(people.erasedAt),
          sameLogin(people.login, login),
        ),
      )
      .limit(1);
    if (member !== undefined) {
      throw new ListingError("listing.exists");
    }
    const [row] = await tx
      .insert(listings)
      // Dated by the console's clock, as the day a member was let go is: an erasure reads the
      // one against the other (ADR-0352).
      .values({ workspaceId, host, login, personId: null, listedById: actor.id, createdAt: now })
      .returning(listingColumns);
    if (row === undefined) {
      throw new Error("listing insert returned no row");
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.listed",
      actor,
      data: { login },
      now,
    });
    const waiting = await tx
      .select({ id: people.id, login: people.login })
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          eq(people.host, host),
          isNotNull(people.eraseAt),
          sameLogin(people.login, login),
        ),
      );
    for (const person of waiting) {
      await noLongerErased(tx, { workspaceId, actor, person, now });
    }
    return { ...toListing(row), erasureCalledOff: waiting.length > 0 };
  });
}

/**
 * Takes a listing away before anyone signed in with it, and tells the board. One somebody
 * signed in with is the person's, and goes with their deactivation, not here.
 */
export async function deleteListing(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly listingId: string;
    readonly now: Date;
  },
): Promise<void> {
  const { workspaceId, actor, listingId, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .delete(listings)
      .where(
        and(
          eq(listings.workspaceId, workspaceId),
          eq(listings.id, listingId),
          isNull(listings.personId),
        ),
      )
      .returning({ login: listings.login });
    if (row === undefined) {
      throw new ListingError("listing.not_found");
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.unlisted",
      actor,
      data: { login: row.login },
      now,
    });
  });
}
