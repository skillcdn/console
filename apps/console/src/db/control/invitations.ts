import type { ProviderKey } from "@skillcdn/console/api";
import {
  and,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { writeOperatorAct } from "./audit.js";
import { type ControlDatabase, type ControlTransaction, controlDrizzleOf } from "./client.js";
import {
  controlWorkspaces,
  type InvitationRefusal,
  type WorkspaceState,
  workspaceIdentities,
  workspaceInvitations,
} from "./schema.js";

// An invitation to make a workspace (ADR-0368): a code kept as its hash, good once and until its
// end. It is spent with the row of the workspace it makes, in one transaction, so that one
// invitation never makes two; and whoever spent it holds it from then on, so that they go on with
// a making that stopped, and nobody else does.
//
// Of people it keeps what is still compared with somebody and no longer: the login it is for while
// it opens, and the account that spent it until that account signs in to the workspace, or the
// workspace is gone. Each goes in the transaction that ends its use, and the worker's sweep takes
// what none did: a login is over by the clock alone.

/** Who uses an invitation: an account at a provider, and the login it has there now. */
export interface Invited {
  readonly provider: ProviderKey;
  readonly accountId: string;
  readonly login: string;
}

export type InvitationRow = typeof workspaceInvitations.$inferSelect;

/** For how long the same refusal of an invitation is no news. */
const REFUSED_AGAIN_MS = 60_000;

/** An invitation made for one login is that login's at the provider it was made for, however either writes it. */
const meantFor = (who: Invited) =>
  or(
    isNull(workspaceInvitations.forProvider),
    and(
      eq(workspaceInvitations.forProvider, who.provider),
      sql`lower(${workspaceInvitations.forLogin}) = lower(${who.login})`,
    ),
  );

/** Whether an invitation still makes a workspace, at a moment. */
const opens = (now: Date) =>
  and(
    isNull(workspaceInvitations.revokedAt),
    isNull(workspaceInvitations.workspaceId),
    gt(workspaceInvitations.expiresAt, now),
  );

const isPast = (now: Date): SQL => sql`not (${opens(now)})`;

/**
 * What an invitation that opens no more keeps of the login it was for. The provider stays, by
 * which it was for one login and is nobody's now: a process whose clock is behind the one that
 * found it over does not take it for one that whoever has the link may use.
 */
const FOR_NOBODY = { forLogin: null } as const;
/** And of the account that used it, once nothing asks for that. */
const USED_BY_NOBODY = { usedByProvider: null, usedByAccountId: null } as const;

/** Whether an account signs in to the workspace an invitation made, by the provider's id for it. */
const signsInThere = (provider: SQL | string, accountId: SQL | string) => sql`exists (
  select from ${workspaceIdentities}
  where ${workspaceIdentities.workspaceId} = ${workspaceInvitations.workspaceId}
    and ${workspaceIdentities.provider} = ${provider}
    and ${workspaceIdentities.accountId} = ${accountId}
)`;
/** Whether the account an invitation says it was used by does. */
const userSignsInThere = () =>
  signsInThere(
    sql`${workspaceInvitations.usedByProvider}`,
    sql`${workspaceInvitations.usedByAccountId}`,
  );

/**
 * Makes an invitation, written in the record with the set and the end, and never for whom nor with
 * what was noted on it: the record is kept for good, and a note goes with its invitation.
 */
export async function makeInvitation(
  control: ControlDatabase,
  input: {
    readonly codeHash: string;
    readonly limitSet: string | null;
    readonly meantFor: { readonly provider: ProviderKey; readonly login: string } | undefined;
    readonly note?: string | undefined;
    readonly expiresAt: Date;
    readonly now: Date;
  },
): Promise<InvitationRow> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [row] = await tx
      .insert(workspaceInvitations)
      .values({
        codeHash: input.codeHash,
        limitSet: input.limitSet,
        forProvider: input.meantFor?.provider,
        forLogin: input.meantFor?.login,
        note: input.note,
        createdAt: input.now,
        expiresAt: input.expiresAt,
      })
      .returning();
    if (row === undefined) {
      throw new Error("the invitation was not written");
    }
    await writeOperatorAct(control, tx, {
      act: "invitation new",
      outcome: "done",
      detail: { set: input.limitSet ?? "default", until: input.expiresAt.toISOString() },
      now: input.now,
    });
    return row;
  });
}

/** An invitation, with the workspace it made while there is one. */
export interface InvitationRead {
  readonly invitation: InvitationRow;
  readonly workspace: { readonly slug: string; readonly state: WorkspaceState } | null;
}

const readInvitations = (control: ControlDatabase, which: SQL | undefined) =>
  controlDrizzleOf(control)
    .select({
      invitation: workspaceInvitations,
      workspace: { slug: controlWorkspaces.slug, state: controlWorkspaces.state },
    })
    .from(workspaceInvitations)
    .leftJoin(controlWorkspaces, eq(controlWorkspaces.id, workspaceInvitations.workspaceId))
    .where(which)
    .orderBy(desc(workspaceInvitations.id));

/** Every invitation that still makes a workspace, the newest first: each may be taken back, however old it is. */
export async function listOpenInvitations(
  control: ControlDatabase,
  now: Date,
): Promise<InvitationRead[]> {
  return await readInvitations(control, opens(now));
}

/** The invitations that make none any more, the newest first, `limit` at most and from before one of them. */
export async function listPastInvitations(
  control: ControlDatabase,
  asked: { readonly now: Date; readonly limit: number; readonly before?: string | undefined },
): Promise<InvitationRead[]> {
  const { before, limit, now } = asked;
  const isBefore = before === undefined ? undefined : lt(workspaceInvitations.id, before);
  return await readInvitations(control, and(isPast(now), isBefore)).limit(limit);
}

/**
 * Writes on an invitation that somebody who used it was sent away, and why, for the operator who
 * gave it: they are the one who can do something about it. Answers whether that is news, and not
 * the same again within a minute: whoever has a link may press as often as they like.
 */
export async function noteInvitationRefused(
  control: ControlDatabase,
  id: string,
  why: InvitationRefusal,
  now: Date,
): Promise<boolean> {
  const rows = await controlDrizzleOf(control)
    .update(workspaceInvitations)
    .set({ lastRefusedAt: now, lastRefusedWhy: why })
    .where(
      and(
        eq(workspaceInvitations.id, id),
        or(
          isNull(workspaceInvitations.lastRefusedAt),
          ne(workspaceInvitations.lastRefusedWhy, why),
          lte(workspaceInvitations.lastRefusedAt, new Date(now.getTime() - REFUSED_AGAIN_MS)),
        ),
      ),
    )
    .returning({ id: workspaceInvitations.id });
  return rows.length === 1;
}

/** What came of taking an invitation back: it is taken back now, it was used or taken back before, or there is none of that id. */
export type TakenBack = "done" | "not_open" | "unknown";

/** Takes an invitation back, where it has made no workspace: whoever opens it is told it is over. */
export async function revokeInvitation(
  control: ControlDatabase,
  id: string,
  now: Date,
): Promise<TakenBack> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [row] = await tx
      .update(workspaceInvitations)
      .set({ revokedAt: now, ...FOR_NOBODY })
      .where(
        and(
          eq(workspaceInvitations.id, id),
          isNull(workspaceInvitations.revokedAt),
          isNull(workspaceInvitations.workspaceId),
        ),
      )
      .returning({ limitSet: workspaceInvitations.limitSet });
    if (row === undefined) {
      const kept = await tx
        .select({ id: workspaceInvitations.id })
        .from(workspaceInvitations)
        .where(eq(workspaceInvitations.id, id));
      return kept.length === 0 ? "unknown" : "not_open";
    }
    await writeOperatorAct(control, tx, {
      act: "invitation revoke",
      outcome: "done",
      detail: { set: row.limitSet ?? "default" },
      now,
    });
    return "done";
  });
}

/**
 * The invitation a code opens for somebody: one that still makes a workspace and is meant for
 * them, or the one that made the workspace they began or sign in to, for as long as it is kept. Nothing for every other
 * code, whichever way it is none, so that no answer says a code was ever good.
 */
export async function findInvitation(
  control: ControlDatabase,
  codeHash: string,
  who: Invited,
  now: Date,
): Promise<InvitationRow | undefined> {
  const [row] = await controlDrizzleOf(control)
    .select()
    .from(workspaceInvitations)
    .where(
      and(
        eq(workspaceInvitations.codeHash, codeHash),
        or(
          and(opens(now), meantFor(who)),
          and(
            isNotNull(workspaceInvitations.workspaceId),
            or(
              and(
                eq(workspaceInvitations.usedByProvider, who.provider),
                eq(workspaceInvitations.usedByAccountId, who.accountId),
              ),
              // Whoever made it signs in there since: the workspace says that it is theirs, and
              // everybody else in it knows where it is.
              signsInThere(who.provider, who.accountId),
            ),
          ),
        ),
      ),
    )
    .limit(1);
  return row;
}

/** Whether a workspace is the one an invitation made: whoever holds the invitation may go on with that one alone. */
export async function isMadeByInvitation(
  control: ControlDatabase,
  id: string,
  workspaceId: string,
): Promise<boolean> {
  const [row] = await controlDrizzleOf(control)
    .select({ workspaceId: workspaceInvitations.workspaceId })
    .from(workspaceInvitations)
    .where(eq(workspaceInvitations.id, id))
    .limit(1);
  return row?.workspaceId === workspaceId;
}

/** Whether a workspace was begun by whoever was invited to make one, as long as its invitation is kept. */
export async function isBegunByInvitation(
  control: ControlDatabase,
  workspaceId: string,
): Promise<boolean> {
  const rows = await controlDrizzleOf(control)
    .select({ id: workspaceInvitations.id })
    .from(workspaceInvitations)
    .where(eq(workspaceInvitations.workspaceId, workspaceId))
    .limit(1);
  return rows.length > 0;
}

/**
 * Writes on an invitation the workspace it makes and who makes it, and takes from it the login it
 * was for, in the transaction that writes the workspace's row; `false` where it made one already,
 * was taken back or is over, and that row is then not written. For this directory only.
 */
export async function spendInvitation(
  tx: ControlTransaction,
  spent: { readonly id: string; readonly by: Pick<Invited, "provider" | "accountId"> },
  workspaceId: string,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(workspaceInvitations)
    .set({
      workspaceId,
      usedByProvider: spent.by.provider,
      usedByAccountId: spent.by.accountId,
      ...FOR_NOBODY,
    })
    .where(and(eq(workspaceInvitations.id, spent.id), opens(now)))
    .returning({ id: workspaceInvitations.id });
  return rows.length === 1;
}

/** Takes from the invitation that made a workspace the account that used it, once that account signs in there. For this directory only. */
export async function forgetWhoSignsIn(tx: ControlTransaction, workspaceId: string): Promise<void> {
  await tx
    .update(workspaceInvitations)
    .set(USED_BY_NOBODY)
    .where(and(eq(workspaceInvitations.workspaceId, workspaceId), userSignsInThere()));
}

/**
 * Takes from the invitation that made a workspace all it keeps of anybody, in the transaction
 * that takes the workspace's row, with what was noted on it, which may name whoever it was for:
 * it stays used, by its hash and an id of nothing. For this directory only.
 */
export async function forgetInvited(tx: ControlTransaction, workspaceId: string): Promise<void> {
  await tx
    .update(workspaceInvitations)
    .set({ ...FOR_NOBODY, ...USED_BY_NOBODY, note: null })
    .where(eq(workspaceInvitations.workspaceId, workspaceId));
}

/**
 * Takes from every invitation what it keeps of somebody and nothing asks for any more: the login
 * of one that is over, and what a version before this one left where a transaction takes it now.
 * Answers how many it changed.
 */
export async function forgetInvitedOver(control: ControlDatabase, now: Date): Promise<number> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const logins = await tx
      .update(workspaceInvitations)
      .set(FOR_NOBODY)
      .where(and(isNotNull(workspaceInvitations.forLogin), isPast(now)))
      .returning({ id: workspaceInvitations.id });
    const accounts = await tx
      .update(workspaceInvitations)
      .set(USED_BY_NOBODY)
      .where(
        and(
          isNotNull(workspaceInvitations.usedByAccountId),
          or(
            userSignsInThere(),
            not(
              sql`exists (select from ${controlWorkspaces} where ${controlWorkspaces.id} = ${workspaceInvitations.workspaceId})`,
            ),
          ),
        ),
      )
      .returning({ id: workspaceInvitations.id });
    return logins.length + accounts.length;
  });
}

/** Takes away the invitations that ended before a moment, with what they keep; answers how many. */
export async function sweepInvitations(control: ControlDatabase, before: Date): Promise<number> {
  const gone = await controlDrizzleOf(control)
    .delete(workspaceInvitations)
    .where(lt(workspaceInvitations.expiresAt, before))
    .returning({ id: workspaceInvitations.id });
  return gone.length;
}
