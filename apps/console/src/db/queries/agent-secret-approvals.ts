import { and, count, desc, eq } from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { agentSecretApprovals, agentSecrets, people } from "../schema.js";
import { lockStore, note, SecretError, type SignInAt } from "./agent-secrets.js";
import type { Actor } from "./events.js";
import { type PersonRecord, personColumns, toPerson } from "./people.js";

// The sign-ins a supervisor approved for an agent account (ADR-0331): the account's browser
// types one secret into a frame of one host within a page of another, and into nothing wider.
// Whoever asks here was found to supervise the account already. Each approval, and each one
// taken back, is a line of the account's record of its store; none holds or opens a value.

/** An approval, as its listing says it. */
export interface SecretApprovalRecord extends SignInAt {
  readonly id: string;
  /** The secret it is for, by its name. */
  readonly name: string;
  /** Who approved it; nobody for one whose account is gone. */
  readonly by: PersonRecord | undefined;
  /** The agent they did it through, when they acted with a token. */
  readonly agent: string | undefined;
  readonly at: Date;
}

const columns = {
  id: agentSecretApprovals.id,
  name: agentSecretApprovals.name,
  host: agentSecretApprovals.host,
  within: agentSecretApprovals.within,
  agent: agentSecretApprovals.agent,
  createdAt: agentSecretApprovals.createdAt,
  by: personColumns(people),
};

const toRecord = (row: {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly within: string;
  readonly agent: string | null;
  readonly createdAt: Date;
  readonly by: Parameters<typeof toPerson>[0] | null;
}): SecretApprovalRecord => ({
  id: row.id,
  name: row.name,
  host: row.host,
  within: row.within,
  by: row.by === null ? undefined : toPerson(row.by),
  agent: row.agent ?? undefined,
  at: row.createdAt,
});

/** The sign-ins approved for the account, the newest first. */
export async function listSecretApprovals(
  database: Database,
  accountId: string,
): Promise<SecretApprovalRecord[]> {
  const rows = await drizzleOf(database)
    .select(columns)
    .from(agentSecretApprovals)
    .leftJoin(people, eq(people.id, agentSecretApprovals.approvedById))
    .where(eq(agentSecretApprovals.personId, accountId))
    .orderBy(desc(agentSecretApprovals.createdAt), desc(agentSecretApprovals.id));
  return rows.map(toRecord);
}

/** The approval of one secret for one sign-in, where there is one. */
async function standing(
  tx: Transaction,
  accountId: string,
  name: string,
  signIn: SignInAt,
): Promise<SecretApprovalRecord | undefined> {
  const [row] = await tx
    .select(columns)
    .from(agentSecretApprovals)
    .leftJoin(people, eq(people.id, agentSecretApprovals.approvedById))
    .where(
      and(
        eq(agentSecretApprovals.personId, accountId),
        eq(agentSecretApprovals.name, name),
        eq(agentSecretApprovals.host, signIn.host),
        eq(agentSecretApprovals.within, signIn.within),
      ),
    )
    .limit(1);
  return row === undefined ? undefined : toRecord(row);
}

/**
 * Approves a sign-in for a secret the account keeps, and notes it on the account's record. One
 * that stands already is answered as it is, `made` false, and nothing is written. Refused for a
 * name the account keeps nothing under, for a secret that belongs to another host than the
 * sign-in's (ADR-0208), and past the bound.
 */
export async function approveSecret(
  database: Database,
  input: {
    readonly accountId: string;
    readonly name: string;
    readonly signIn: SignInAt;
    /** The supervisor who approves it, and the agent they do it through. */
    readonly actor: Actor;
    readonly limit: number;
    readonly now: Date;
  },
): Promise<{ readonly approval: SecretApprovalRecord; readonly made: boolean }> {
  const { accountId, name, signIn, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await lockStore(tx, accountId);
    const [secret] = await tx
      .select({ host: agentSecrets.host })
      .from(agentSecrets)
      .where(and(eq(agentSecrets.personId, accountId), eq(agentSecrets.name, name)))
      .for("key share");
    if (secret === undefined) {
      throw new SecretError("secret.not_found");
    }
    if (secret.host !== null && secret.host !== signIn.host) {
      throw new SecretError("secret.approval_elsewhere");
    }
    const there = await standing(tx, accountId, name, signIn);
    if (there !== undefined) {
      return { approval: there, made: false };
    }
    const [held] = await tx
      .select({ count: count() })
      .from(agentSecretApprovals)
      .where(eq(agentSecretApprovals.personId, accountId));
    if ((held?.count ?? 0) >= input.limit) {
      throw new SecretError("secret.too_many_approvals");
    }
    await tx.insert(agentSecretApprovals).values({
      personId: accountId,
      name,
      host: signIn.host,
      within: signIn.within,
      approvedById: actor.id,
      agent: actor.agent ?? null,
      createdAt: now,
    });
    await note(tx, { accountId, name, action: "approved", actor, seeded: true, signIn, now });
    const approval = await standing(tx, accountId, name, signIn);
    if (approval === undefined) {
      throw new Error("the approval written was not found");
    }
    return { approval, made: true };
  });
}

/** Takes an approval back, and notes it on the account's record; `secret.approval_not_found` for one that is not there. */
export async function revokeSecretApproval(
  database: Database,
  input: {
    readonly accountId: string;
    readonly approvalId: string;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<SignInAt & { readonly name: string }> {
  const { accountId, approvalId, actor, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .delete(agentSecretApprovals)
      .where(
        and(eq(agentSecretApprovals.id, approvalId), eq(agentSecretApprovals.personId, accountId)),
      )
      .returning({
        name: agentSecretApprovals.name,
        host: agentSecretApprovals.host,
        within: agentSecretApprovals.within,
      });
    if (row === undefined) {
      throw new SecretError("secret.approval_not_found");
    }
    const { name, ...signIn } = row;
    await note(tx, { accountId, name, action: "revoked", actor, seeded: true, signIn, now });
    return row;
  });
}
