import type { ProviderKey } from "@skillcdn/console/api";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";
import { forgetWhoSignsIn } from "./invitations.js";
import { controlWorkspaces, workspaceIdentities } from "./schema.js";
import { KEPT_STATES, type KeptState, type WorkspaceRow } from "./workspaces.js";

// Which accounts sign in to which workspace (ADR-0368), so that the front door can list
// somebody's workspaces for them: a provider and its own id for the account, and no login, name
// or address. Who is let in is each workspace's to say, at every request: a row here opens
// nothing, and one that is stale lists a workspace that then lets nobody in.

/** An account at an identity provider, by the provider's own id for it. */
export interface ControlIdentity {
  readonly provider: ProviderKey;
  readonly accountId: string;
}

/**
 * Writes down that an account signs in to a workspace; nothing where the workspace is gone
 * meanwhile. Whoever made the workspace by an invitation is known by this from here on, and by
 * the invitation no more: who leaves the workspace leaves both.
 */
export async function noteIdentity(
  control: ControlDatabase,
  workspaceId: string,
  identity: ControlIdentity,
): Promise<void> {
  await controlDrizzleOf(control).transaction(async (tx) => {
    // From the workspace's own row, so that one taken away in this moment fails no reference.
    await tx.execute(sql`
      insert into ${workspaceIdentities} (provider, account_id, workspace_id)
      select ${identity.provider}, ${identity.accountId}, ${controlWorkspaces.id}
        from ${controlWorkspaces} where ${controlWorkspaces.id} = ${workspaceId}
      on conflict do nothing`);
    await forgetWhoSignsIn(tx, workspaceId);
  });
}

/** The workspaces an account signs in to, one that is suspended or closed among them, by their names. */
export async function listWorkspacesOf(
  control: ControlDatabase,
  identity: ControlIdentity,
): Promise<(Pick<WorkspaceRow, "name" | "host"> & { readonly state: KeptState })[]> {
  const rows = await controlDrizzleOf(control)
    .select({
      name: controlWorkspaces.name,
      host: controlWorkspaces.host,
      state: controlWorkspaces.state,
    })
    .from(workspaceIdentities)
    .innerJoin(controlWorkspaces, eq(controlWorkspaces.id, workspaceIdentities.workspaceId))
    .where(
      and(
        eq(workspaceIdentities.provider, identity.provider),
        eq(workspaceIdentities.accountId, identity.accountId),
        inArray(controlWorkspaces.state, [...KEPT_STATES]),
      ),
    )
    .orderBy(asc(sql`lower(${controlWorkspaces.name})`), asc(controlWorkspaces.host));
  return rows.flatMap((row) => {
    const state = KEPT_STATES.find((one) => one === row.state);
    return state === undefined ? [] : [{ ...row, state }];
  });
}

const keyOf = (identity: ControlIdentity): string => `${identity.provider}:${identity.accountId}`;

/**
 * Has the rows of a workspace say what the workspace itself says: the accounts that are in it
 * now and no others. Whoever left it, or was erased from it, by whatever way, is gone from here
 * with it. Answers how many rows it changed; none where they said so already.
 */
export async function settleIdentities(
  control: ControlDatabase,
  workspaceId: string,
  inside: readonly ControlIdentity[],
): Promise<number> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [workspace] = await tx
      .select({ id: controlWorkspaces.id })
      .from(controlWorkspaces)
      .where(eq(controlWorkspaces.id, workspaceId))
      // One settling of a workspace at a time, and none beside its end.
      .for("update");
    if (workspace === undefined) {
      return 0;
    }
    const kept = await tx
      .select({ provider: workspaceIdentities.provider, accountId: workspaceIdentities.accountId })
      .from(workspaceIdentities)
      .where(eq(workspaceIdentities.workspaceId, workspaceId));
    const wanted = new Map(inside.map((identity) => [keyOf(identity), identity]));
    const gone = kept.filter((row) => !wanted.delete(`${row.provider}:${row.accountId}`));
    for (const row of gone) {
      await tx
        .delete(workspaceIdentities)
        .where(
          and(
            eq(workspaceIdentities.workspaceId, workspaceId),
            eq(workspaceIdentities.provider, row.provider),
            eq(workspaceIdentities.accountId, row.accountId),
          ),
        );
    }
    const missing = [...wanted.values()];
    for (let at = 0; at < missing.length; at += 500) {
      await tx
        .insert(workspaceIdentities)
        .values(missing.slice(at, at + 500).map((identity) => ({ ...identity, workspaceId })))
        .onConflictDoNothing();
    }
    await forgetWhoSignsIn(tx, workspaceId);
    return gone.length + missing.length;
  });
}
