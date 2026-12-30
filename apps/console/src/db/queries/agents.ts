import {
  type AgentSettings,
  hasLogin,
  noLoginOf,
  type ProviderKey,
  type RestAvatarParts,
} from "@skillcdn/console/api";
import { and, asc, eq, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { agentAccounts, listings, people, workspaces } from "../schema.js";
import { writeSignal } from "./agent-runners.js";
import { beginSettings } from "./agent-settings.js";
import { tellAgent } from "./changes.js";
import { handleDigest } from "./erasure.js";
import { type Actor, recordEvent } from "./events.js";
import { type PersonRecord, personColumns, toPerson } from "./people.js";
import { roomForMember } from "./usage.js";

// The agent accounts of the workspace (ADR-0084): members of their own, rows of the directory
// with `kind = 'agent'`, made by an administrator and bound to their provider's account at
// their first sign-in. Everything a member is, they are by the directory's own queries; what is
// here is what only an agent account has: how one is made, and how they are listed.

/** What is wrong with a change to an agent account. `code` is what the API answers with. */
export class AgentError extends DomainError {
  constructor(
    code:
      | "agent.not_found"
      | "agent.handle_taken"
      | "agent.exists"
      | "agent.login_is_member"
      | "agent.login_taken"
      | "agent.has_login"
      | "agent.invalid_manager"
      | "agent.too_many_accounts",
  ) {
    super(code, AGENT_ERROR_WORDS[code]);
  }
}

const AGENT_ERROR_WORDS = {
  "agent.not_found": "the agent account was not found",
  "agent.handle_taken": "another agent account has this handle",
  "agent.exists": "the login is an agent account already",
  "agent.login_is_member":
    "a member carries the login already; say convert to make that member the agent account",
  "agent.login_taken": "another member signs in with that login already",
  "agent.has_login": "the account has a login already, which is never changed here",
  "agent.invalid_manager":
    "the manager is not another active member of the workspace, or reports to this account",
  "agent.too_many_accounts": "the account records as many accounts held elsewhere as one may",
} as const;

/** An agent account with whom it reports to, as one asker reads it. */
export interface AgentRecord {
  readonly person: PersonRecord;
  /** Whom it reports to, where the asker may see them; an agent account always has a manager. */
  readonly manager: PersonRecord | undefined;
  /** Whether the asker supervises it (auth/policy.ts). */
  readonly supervised: boolean;
}

/** Who reads the agent accounts: the policy's conditions for the asker, each on a `people` row. */
export interface AgentReader {
  /** Whether the asker may see the member. */
  readonly visible: SQL;
  /** Whether the asker supervises the member. */
  readonly supervises: SQL;
}

/** The managers of the agent accounts read: `people` again, under another name. */
const managers = alias(people, "managers");

const sameLogin = (login: string): SQL => sql`lower(${people.login}) = lower(${login})`;

/** Whether `managerId` reports to `personId`, directly or through others: naming them its manager would close a loop. */
async function reportsTo(tx: Transaction, managerId: string, personId: string): Promise<boolean> {
  let above: string | null = managerId;
  for (let steps = 0; above !== null && steps < 1000; steps += 1) {
    if (above === personId) {
      return true;
    }
    const [next]: { managerId: string | null }[] = await tx
      .select({ managerId: people.managerId })
      .from(people)
      .where(eq(people.id, above))
      .limit(1);
    above = next?.managerId ?? null;
  }
  return false;
}

/**
 * Lets an account in as a listing lets a login in (ADR-0022), and the listing is the account's
 * from the start. One an administrator made for the login before is taken over; one bound to a
 * member who has since been renamed is spelled as they are called now, since the login is
 * theirs no longer.
 */
async function listAccount(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly host: ProviderKey;
    readonly login: string;
    readonly personId: string;
  },
): Promise<void> {
  const { workspaceId, actor, host, login, personId } = input;
  const spelledSo = [
    eq(listings.workspaceId, workspaceId),
    eq(listings.host, host),
    sql`lower(${listings.login}) = lower(${login})`,
  ];
  await tx
    .update(listings)
    .set({ login: sql`(select p.login from ${people} p where p.id = ${listings.personId})` })
    .where(and(...spelledSo, isNotNull(listings.personId)));
  const [listed] = await tx
    .update(listings)
    .set({ personId })
    .where(and(...spelledSo, isNull(listings.personId)))
    .returning({ id: listings.id });
  if (listed === undefined) {
    // A listing may still spell the login for a member bound to another account, whom the
    // console has not seen since the host gave the name away: it stays theirs, and none is
    // written beside it. The account is then let in by the organization, which is what said
    // whose the login is.
    await tx
      .insert(listings)
      .values({ workspaceId, host, login, personId, listedById: actor.id })
      .onConflictDoNothing();
  }
}

export interface AgentAccountInput {
  readonly workspaceId: string;
  readonly actor: Actor;
  /** How many agent accounts the workspace holds at most (ADR-0365); unbounded where left out. */
  readonly agentAccountsAtMost?: number | undefined;
  /**
   * The account it signs in with: the provider, and the login there, as the administrator
   * spelled it. None for one that signs in nowhere itself (ADR-0393): its handle stands where a
   * login would, nothing is listed, and nobody can sign in as it.
   */
  readonly at: { readonly host: ProviderKey; readonly login: string } | undefined;
  /** Where it runs and with which product, as whoever makes it said; empty where nothing was. */
  readonly settings: AgentSettings;
  /**
   * The host's immutable id of the account the login is, where the host said (ADR-0126): the
   * account is bound to it from the start. None where the host was not asked or did not say.
   */
  readonly hostAccountId?: string | undefined;
  readonly handle: string;
  readonly name: string;
  readonly title: string | undefined;
  readonly avatarSeed: string | undefined;
  readonly avatarParts: RestAvatarParts;
  /** Whom it reports to: an active member of the workspace. */
  readonly managerId: string;
  /**
   * The console's first message to the account (ADR-0181): its onboarding, in the words made
   * for the account as its row stands, under the reference its wake carries.
   */
  readonly firstMessage: (account: PersonRecord) => {
    readonly key: string;
    readonly text: string;
  };
  /** Whether the member who carries the login already is to become the account (ADR-0104). */
  readonly convert: boolean;
  readonly now: Date;
}

/**
 * Makes an agent account, and tells the board (ADR-0084). The member's row is written at once,
 * so that work can be assigned to it before anyone signed in with it, and the login is let in as
 * a listing lets one in. Where the host said which account the login is, the row is bound to
 * that account from the start, so that its first sign-in is that account's and nobody else's
 * who comes to carry the name (ADR-0126); where it did not, the first sign-in with that login
 * binds the provider's account to the row, where something vouches for it then (`savePerson`).
 * A login a member already carries, or an account a member already is under another name, is
 * made an agent account only where that
 * is asked for (`convert`, ADR-0104), once: the member's row becomes the account, with
 * everything it did and the role it has, an administrator's too, the only one's among them
 * (ADR-0180); unasked, it is refused, since a persona's proposed login may spell a colleague's
 * and `kind` never goes back. Where the host
 * said which account the login is, a member bound to another account is not that member,
 * whatever the console last saw them called, and stays as they are. Its manager is another
 * active member, who does not report to it. The account is made in no project (ADR-0181): it
 * is put in one later, as any member is. With it the console leaves its first message on the
 * account's record, a wake of the console's own that carries its onboarding and waits there
 * until a runner first connects: the account and the message are written together or neither.
 */
export async function createAgentAccount(
  database: Database,
  input: AgentAccountInput,
): Promise<AgentRecord> {
  const { workspaceId, actor, handle, name, title, avatarSeed, avatarParts, now } = input;
  const { hostAccountId } = input;
  const { host, login } = input.at ?? { host: "gh" as const, login: noLoginOf(handle) };
  return drizzleOf(database).transaction(async (tx) => {
    // The workspace's row first, as every change to the directory takes it.
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const [taken] = await tx
      .select({ id: people.id })
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          // An erased account's handle stays taken (ADR-0353): what was written to it is never
          // read as written to a later account.
          or(eq(people.handle, handle), eq(people.erasedHandle, handleDigest(handle))),
        ),
      )
      .limit(1);
    if (taken !== undefined) {
      throw new AgentError("agent.handle_taken");
    }
    const [manager] = await tx
      .select(personColumns(people))
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          eq(people.id, input.managerId),
          eq(people.status, "active"),
        ),
      )
      .limit(1);
    if (manager === undefined) {
      throw new AgentError("agent.invalid_manager");
    }
    // Whoever is the account already, whatever they are called here, then whoever carries the
    // login: a member in before one out, one signed in with before a row that waits for its
    // first sign-in. Where the host said which account the login is, a member bound to another
    // account is not the one named, whatever the console last saw them called: the name was
    // theirs, the host gave it to someone else since, and making them the agent account would
    // be for good. Only a row bound to no account is found by the login then.
    const [member] = await tx
      .select(personColumns(people))
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          eq(people.host, host),
          // An erased row is nobody's to become (ADR-0352).
          isNull(people.erasedAt),
          hostAccountId === undefined
            ? sameLogin(login)
            : or(
                eq(people.hostAccountId, hostAccountId),
                and(sameLogin(login), isNull(people.hostAccountId)),
              ),
        ),
      )
      .orderBy(
        ...(hostAccountId === undefined
          ? []
          : [asc(sql`${people.hostAccountId} is distinct from ${hostAccountId}`)]),
        asc(people.status),
        asc(sql`${people.lastLoginAt} is null`),
      )
      .limit(1);
    const persona = {
      kind: "agent" as const,
      handle,
      name,
      // The picture is drawn from the parts: none of the provider's is kept beside them.
      avatarUrl: null,
      avatarSeed: avatarSeed ?? null,
      avatarParts,
      managerId: manager.id,
      updatedAt: now,
    };
    let row: Parameters<typeof toPerson>[0] | undefined;
    if (member !== undefined) {
      if (member.kind === "agent") {
        throw new AgentError("agent.exists");
      }
      if (!input.convert) {
        throw new AgentError("agent.login_is_member");
      }
      // The role stays as it is: a conversion changes the kind, and an administrator made an
      // agent account administers still, the only one too (ADR-0180).
      if (await reportsTo(tx, manager.id, member.id)) {
        throw new AgentError("agent.invalid_manager");
      }
      // One agent account more where the workspace holds as many as it may (ADR-0365): asked
      // once everything else of the request stands, so that what is refused for itself says so.
      await roomForMember(tx, workspaceId, "agent", input.agentAccountsAtMost);
      [row] = await tx
        .update(people)
        .set({ ...persona, ...(title === undefined ? {} : { title }) })
        .where(eq(people.id, member.id))
        .returning(personColumns(people));
      await recordEvent(tx, {
        workspaceId,
        kind: "person.updated",
        actor,
        data: { login: member.login, personId: member.id, handle, fields: ["kind"] },
        now,
      });
    } else {
      await roomForMember(tx, workspaceId, "agent", input.agentAccountsAtMost);
      [row] = await tx
        .insert(people)
        .values({
          ...persona,
          workspaceId,
          host,
          // The account the host said the login is, which alone is let in as this one from now
          // on (ADR-0126); none where it did not say, and the first sign-in binds one.
          hostAccountId: hostAccountId ?? null,
          login,
          title: title ?? null,
          role: "member",
          source: "listed",
          // By the console's clock, as the events an account's date is read against are.
          createdAt: now,
          updatedAt: now,
          lastLoginAt: null,
        })
        .returning(personColumns(people));
      if (row !== undefined && input.at !== undefined) {
        await listAccount(tx, { workspaceId, actor, ...input.at, personId: row.id });
      }
      await recordEvent(tx, {
        workspaceId,
        kind: "person.listed",
        actor,
        data: { login, ...(row === undefined ? {} : { personId: row.id }), handle },
        now,
      });
    }
    if (row === undefined) {
      throw new Error("agent account write returned no row");
    }
    const person = toPerson(row);
    await beginSettings(tx, person.id, input.settings, now);
    // The console's own words, by nobody: whoever made the account is on the feed, and a
    // message under their name would read as a supervisor's.
    const first = input.firstMessage(person);
    await writeSignal(tx, {
      account: person,
      kind: "wake",
      by: undefined,
      source: "console",
      key: first.key,
      text: first.text,
      names: [],
      set: undefined,
      now,
    });
    // Made by an administrator, who supervises every agent account.
    return { person, manager: toPerson(manager), supervised: true };
  });
}

/** The account, its manager, whether the asker may see the manager (`visible`, read on the manager's own row), and whether they supervise the account. */
const agentColumns = (reader: AgentReader) => ({
  person: personColumns(people),
  manager: personColumns(managers),
  managerVisible: sql<boolean>`exists (select 1 from ${people} where ${people.id} = ${managers.id} and ${reader.visible})`,
  supervised: sql<boolean>`${reader.supervises}`,
});

type AgentRow = {
  readonly person: Parameters<typeof toPerson>[0];
  readonly manager: Parameters<typeof toPerson>[0] | null;
  readonly managerVisible: boolean;
  readonly supervised: boolean;
};

const toAgent = (row: AgentRow): AgentRecord => ({
  person: toPerson(row.person),
  manager: row.manager === null || !row.managerVisible ? undefined : toPerson(row.manager),
  supervised: row.supervised,
});

/** An agent account the asker may read: one they may see as a member, or one they supervise. */
const readable = (workspaceId: string, reader: AgentReader): SQL | undefined =>
  and(
    eq(people.workspaceId, workspaceId),
    eq(people.kind, "agent"),
    // An erased account has no page (ADR-0352).
    isNull(people.erasedAt),
    or(reader.visible, reader.supervises),
  );

/** The agent accounts of the workspace the asker may read, those in first, by handle. */
export async function listAgents(
  database: Database,
  workspaceId: string,
  reader: AgentReader,
): Promise<AgentRecord[]> {
  const rows = await drizzleOf(database)
    .select(agentColumns(reader))
    .from(people)
    .leftJoin(managers, eq(managers.id, people.managerId))
    .where(readable(workspaceId, reader))
    .orderBy(asc(people.status), asc(people.handle));
  return rows.map(toAgent);
}

/** One agent account by its handle, as the asker may read it, or nothing. */
export async function findAgent(
  database: Database,
  workspaceId: string,
  handle: string,
  reader: AgentReader,
): Promise<AgentRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(agentColumns(reader))
    .from(people)
    .leftJoin(managers, eq(managers.id, people.managerId))
    .where(and(readable(workspaceId, reader), eq(people.handle, handle)))
    .limit(1);
  return row === undefined ? undefined : toAgent(row);
}

/** The accounts an agent account holds elsewhere (ADR-0089): what it is called at each service, by the service's name. */
export async function accountsOfAgent(
  database: Database,
  personId: string,
): Promise<Record<string, string>> {
  const rows = await drizzleOf(database)
    .select({ service: agentAccounts.service, name: agentAccounts.name })
    .from(agentAccounts)
    .where(eq(agentAccounts.personId, personId))
    .orderBy(asc(agentAccounts.service));
  return Object.fromEntries(rows.map((row) => [row.service, row.name]));
}

/**
 * Records the accounts an agent account holds elsewhere, and tells the board: a service named
 * with a name is kept, one named with `null` is taken away, one left out stays as it is. What
 * is already so writes nothing. Answers the accounts as they are from then on.
 */
export async function recordAgentAccounts(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly account: PersonRecord;
    readonly accounts: Readonly<Record<string, string | null>>;
    /** How many an account records; the package's bound. */
    readonly limit: number;
    readonly now: Date;
  },
): Promise<Record<string, string>> {
  const { workspaceId, actor, account, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    // The account's row first: two who record at once count one after the other.
    await tx.select({ id: people.id }).from(people).where(eq(people.id, account.id)).for("update");
    const held = new Map(
      (
        await tx
          .select({ service: agentAccounts.service, name: agentAccounts.name })
          .from(agentAccounts)
          .where(eq(agentAccounts.personId, account.id))
      ).map((row) => [row.service, row.name]),
    );
    let changed = false;
    for (const [service, name] of Object.entries(input.accounts)) {
      if (name === null) {
        if (held.delete(service)) {
          await tx
            .delete(agentAccounts)
            .where(and(eq(agentAccounts.personId, account.id), eq(agentAccounts.service, service)));
          changed = true;
        }
        continue;
      }
      if (held.get(service) === name) {
        continue;
      }
      held.set(service, name);
      if (held.size > input.limit) {
        throw new AgentError("agent.too_many_accounts");
      }
      const row = { name, setById: actor.id, agent: actor.agent ?? null, setAt: now };
      await tx
        .insert(agentAccounts)
        .values({ personId: account.id, service, ...row })
        .onConflictDoUpdate({
          target: [agentAccounts.personId, agentAccounts.service],
          set: row,
        });
      changed = true;
    }
    if (changed) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.updated",
        actor,
        data: {
          login: account.login,
          personId: account.id,
          handle: account.handle,
          fields: ["accounts"],
        },
        now,
      });
    }
  });
  return accountsOfAgent(database, account.id);
}

/** Whether two avatars are made of the same parts, in whatever order each was written down. */
function sameParts(a: RestAvatarParts, b: RestAvatarParts | null): boolean {
  return (
    b !== null &&
    (Object.keys(a) as (keyof RestAvatarParts)[]).every((part) => a[part] === b[part]) &&
    Object.keys(a).length === Object.keys(b).length
  );
}

/** The handles the workspace's agent accounts have, whoever may see them: what a proposal must not repeat. */
export async function takenHandles(database: Database, workspaceId: string): Promise<string[]> {
  const rows = await drizzleOf(database)
    .select({ handle: people.handle })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), isNotNull(people.handle)));
  return rows.flatMap((row) => (row.handle === null ? [] : [row.handle]));
}

/**
 * Gives an account that was made with none the login it signs in with (ADR-0393), once: from
 * then on it is let in as one made with it is, and its first sign-in is held to the same. A
 * login another member signs in with is refused, and so is an account the host says is
 * another's: nobody becomes this account by it, and nothing of theirs changes.
 */
export async function giveAgentLogin(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly handle: string;
    readonly host: ProviderKey;
    readonly login: string;
    readonly hostAccountId?: string | undefined;
    readonly now: Date;
  },
): Promise<void> {
  const { workspaceId, actor, handle, host, login, hostAccountId, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const [current] = await tx
      .select(personColumns(people))
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          eq(people.kind, "agent"),
          eq(people.handle, handle),
        ),
      )
      .limit(1);
    if (current === undefined) {
      throw new AgentError("agent.not_found");
    }
    if (hasLogin(current.login)) {
      throw new AgentError("agent.has_login");
    }
    const [other] = await tx
      .select({ id: people.id })
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          eq(people.host, host),
          isNull(people.erasedAt),
          hostAccountId === undefined
            ? sameLogin(login)
            : or(
                eq(people.hostAccountId, hostAccountId),
                and(sameLogin(login), isNull(people.hostAccountId)),
              ),
        ),
      )
      .limit(1);
    if (other !== undefined) {
      throw new AgentError("agent.login_taken");
    }
    await tx
      .update(people)
      .set({ host, login, hostAccountId: hostAccountId ?? null, updatedAt: now })
      .where(eq(people.id, current.id));
    if (current.status === "active") {
      await listAccount(tx, { workspaceId, actor, host, login, personId: current.id });
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.updated",
      actor,
      data: { login, personId: current.id, handle, fields: ["login"] },
      now,
    });
    await tellAgent(tx, current.id);
  });
}

/**
 * Keeps an agent account's persona, and tells the board (ADR-0084): its name, its title, its
 * avatar, one or more; the handle never changes. For whoever supervises it (`reader.supervises`):
 * an account they do not is not found. What is already so writes nothing.
 */
export async function updateAgentPersona(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly handle: string;
    readonly reader: AgentReader;
    readonly name?: string | undefined;
    /** The title, or null for none. */
    readonly title?: string | null | undefined;
    readonly avatarParts?: RestAvatarParts | undefined;
    /** What the parts were rolled from, or null for parts chosen by hand; read only with the parts. */
    readonly avatarSeed?: string | null | undefined;
    readonly now: Date;
  },
): Promise<AgentRecord> {
  const { workspaceId, actor, handle, reader, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    const [current] = await tx
      .select(personColumns(people))
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          eq(people.kind, "agent"),
          eq(people.handle, handle),
          reader.supervises,
        ),
      )
      .limit(1);
    if (current === undefined) {
      throw new AgentError("agent.not_found");
    }
    const fields: string[] = [];
    if (input.name !== undefined && input.name !== current.name) {
      fields.push("name");
    }
    if (input.title !== undefined && input.title !== current.title) {
      fields.push("title");
    }
    if (input.avatarParts !== undefined && !sameParts(input.avatarParts, current.avatarParts)) {
      fields.push("avatar");
    }
    if (fields.length === 0) {
      return;
    }
    await tx
      .update(people)
      .set({
        ...(fields.includes("name") ? { name: input.name } : {}),
        ...(fields.includes("title") ? { title: input.title } : {}),
        ...(fields.includes("avatar")
          ? { avatarParts: input.avatarParts, avatarSeed: input.avatarSeed ?? null }
          : {}),
        updatedAt: now,
      })
      .where(eq(people.id, current.id));
    await recordEvent(tx, {
      workspaceId,
      kind: "person.updated",
      actor,
      data: { login: current.login, personId: current.id, handle, fields },
      now,
    });
  });
  const changed = await findAgent(database, workspaceId, handle, reader);
  if (changed === undefined) {
    throw new AgentError("agent.not_found");
  }
  return changed;
}
