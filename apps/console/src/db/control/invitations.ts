import type { ProviderKey } from "@skillcdn/console/api";
import { and, desc, eq, gt, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { writeOperatorAct } from "./audit.js";
import { type ControlDatabase, type ControlTransaction, controlDrizzleOf } from "./client.js";
import { controlWorkspaces, type WorkspaceState, workspaceInvitations } from "./schema.js";

// An invitation to make a workspace (ADR-0368): a code kept as its hash, good once and until its
// end. It is spent with the row of the workspace it makes, in one transaction, so that one
// invitation never makes two; and whoever spent it holds it from then on, so that they go on with
// a making that stopped, and nobody else does.

/** Who uses an invitation: an account at a provider, and the login it has there now. */
export interface Invited {
  readonly provider: ProviderKey;
  readonly accountId: string;
  readonly login: string;
}

export type InvitationRow = typeof workspaceInvitations.$inferSelect;

/** An invitation made for one login is that login's at the provider it was made for, however either writes it. */
const meantFor = (who: Invited) =>
  or(
    isNull(workspaceInvitations.forLogin),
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

/** The invitations, the newest first. */
export function listInvitations(
  control: ControlDatabase,
  limit: number,
): Promise<InvitationRead[]> {
  return controlDrizzleOf(control)
    .select({
      invitation: workspaceInvitations,
      workspace: { slug: controlWorkspaces.slug, state: controlWorkspaces.state },
    })
    .from(workspaceInvitations)
    .leftJoin(controlWorkspaces, eq(controlWorkspaces.id, workspaceInvitations.workspaceId))
    .orderBy(desc(workspaceInvitations.id))
    .limit(limit);
}

/** Takes an invitation back, where it has made no workspace: whoever opens it is told it is over. */
export async function revokeInvitation(
  control: ControlDatabase,
  id: string,
  now: Date,
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [row] = await tx
      .update(workspaceInvitations)
      .set({ revokedAt: now })
      .where(
        and(
          eq(workspaceInvitations.id, id),
          isNull(workspaceInvitations.revokedAt),
          isNull(workspaceInvitations.workspaceId),
        ),
      )
      .returning({ limitSet: workspaceInvitations.limitSet });
    if (row === undefined) {
      return false;
    }
    await writeOperatorAct(control, tx, {
      act: "invitation revoke",
      outcome: "done",
      detail: { set: row.limitSet ?? "default" },
      now,
    });
    return true;
  });
}

/**
 * The invitation a code opens for somebody: one that still makes a workspace and is meant for
 * them, or the one they made theirs with, for as long as it is kept. Nothing for every other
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
            eq(workspaceInvitations.usedByProvider, who.provider),
            eq(workspaceInvitations.usedByAccountId, who.accountId),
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
 * Writes on an invitation the workspace it makes and who makes it, in the transaction that
 * writes the workspace's row; `false` where it made one already, was taken back or is over, and
 * that row is then not written. For this directory only.
 */
export async function spendInvitation(
  tx: ControlTransaction,
  spent: { readonly id: string; readonly by: Pick<Invited, "provider" | "accountId"> },
  workspaceId: string,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(workspaceInvitations)
    .set({ workspaceId, usedByProvider: spent.by.provider, usedByAccountId: spent.by.accountId })
    .where(and(eq(workspaceInvitations.id, spent.id), opens(now)))
    .returning({ id: workspaceInvitations.id });
  return rows.length === 1;
}

/** Takes away the invitations that ended before a moment, and who used one with it; answers how many. */
export async function sweepInvitations(control: ControlDatabase, before: Date): Promise<number> {
  const gone = await controlDrizzleOf(control)
    .delete(workspaceInvitations)
    .where(lt(workspaceInvitations.expiresAt, before))
    .returning({ id: workspaceInvitations.id });
  return gone.length;
}
