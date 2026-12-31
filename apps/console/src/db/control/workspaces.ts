import { WORKSPACE_CLOSED_DAYS } from "@skillcdn/console/api";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { NameElsewhere } from "../queries/workspaces.js";
import { type OperatorAct, writeOperatorAct } from "./audit.js";
import {
  type ControlDatabase,
  type ControlDrizzle,
  type ControlTransaction,
  controlDrizzleOf,
} from "./client.js";
import { forgetInvited, type Invited, spendInvitation } from "./invitations.js";
import { SCHEMA_TARGET } from "./meta.js";
import { controlMeta, controlWorkspaces, type WorkspaceState } from "./schema.js";

// The workspaces of a deployment, as the control database keeps them (ADR-0363). What a row
// keeps sealed comes and goes sealed: nothing here opens a value. Every change is told on the
// control database's own channel with its commit, so that every process reads the registry
// again.

/** The channel a change of the registry is told on; the payload is the workspace's id. */
export const CONTROL_CHANNEL = "control_changed";

/**
 * The channel a workspace that was just used is told on, by whoever serves it, as it writes
 * `last_active_at`; the payload is the workspace's id. The `worker` starts its jobs at once.
 */
export const WORKSPACE_AWAKE_CHANNEL = "workspace_awake";

/** A workspace as its row has it, the sealed values still sealed. */
export type WorkspaceRow = typeof controlWorkspaces.$inferSelect;

/** How a workspace may stand that was made and is not being taken away. */
export const KEPT_STATES = ["active", "suspended", "closed"] as const;
export type KeptState = (typeof KEPT_STATES)[number];

/** How long a workspace is kept closed before it may be deleted for good (ADR-0370). */
const CLOSED_MS = WORKSPACE_CLOSED_DAYS * 24 * 60 * 60_000;

/** Since when a workspace is closed, from when it may be deleted for good, and whether that is by now; nothing where it is not closed. */
export function closedOf(
  row: Pick<WorkspaceRow, "state" | "closedAt">,
  now: Date,
): { readonly since: Date; readonly deletableAt: Date; readonly deletable: boolean } | undefined {
  if (row.state !== "closed" || row.closedAt === null) {
    return undefined;
  }
  const deletableAt = new Date(row.closedAt.getTime() + CLOSED_MS);
  return { since: row.closedAt, deletableAt, deletable: deletableAt <= now };
}

/** What a new workspace's row is made of; it is `making` until `markWorkspaceMade`. */
export interface NewWorkspaceRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly host: string;
  readonly databaseName: string;
  readonly databasePasswordSealed: string;
  readonly secretSealed: string;
  readonly blobPrefix: string;
  /**
   * For a console of its own that is taken in (ADR-0370): what its database is called at the
   * server until it has the workspace's name, and the secret its values are sealed under, sealed
   * as the workspace's own, which is kept beside it until they are sealed again.
   */
  readonly adopted?: { readonly from: string; readonly secretPreviousSealed: string } | undefined;
  /** The set of limits it is in from the start; left out, the deployment's `default`. */
  readonly limitSet?: string | null | undefined;
  readonly now: Date;
}

/** An invitation and whoever uses it: what a workspace made by one is made with (ADR-0368). */
export interface InvitationUsed {
  readonly id: string;
  readonly by: Pick<Invited, "provider" | "accountId">;
}

/** Thrown to undo the writing of a row whose invitation makes no workspace any more. */
class InvitationSpent extends Error {}

/** Thrown where a workspace is to be moved while somebody opens it, who holds its row for as long as its own database is asked (ADR-0407). */
export class BeingOpened extends Error {
  constructor(options?: ErrorOptions) {
    super("the workspace is being opened by somebody else just now", options);
  }
}

/** The code and the constraint of what the database refused, wherever the ORM wrapped it. */
function refusalOf(error: unknown): { code: string; constraint: string | undefined } | undefined {
  for (let at: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof at !== "object" || at === null) {
      return undefined;
    }
    if ("code" in at && typeof at.code === "string") {
      return {
        code: at.code,
        constraint:
          "constraint" in at && typeof at.constraint === "string" ? at.constraint : undefined,
      };
    }
    at = "cause" in at ? at.cause : undefined;
  }
  return undefined;
}

/** Which of a workspace's own names another already has, where an insert or an update met one. */
function takenOf(error: unknown): "slug_taken" | "host_taken" | undefined {
  const refusal = refusalOf(error);
  if (refusal?.code !== "23505") {
    return undefined;
  }
  if (refusal.constraint === "workspaces_slug_key") {
    return "slug_taken";
  }
  return refusal.constraint === "workspaces_host_key" ? "host_taken" : undefined;
}

const told = (handle: ControlDrizzle | ControlTransaction, id: string) =>
  handle.execute(sql`select pg_notify(${CONTROL_CHANNEL}, ${id})`);

/** Every workspace, by its short name. */
export function listWorkspaceRows(control: ControlDatabase): Promise<WorkspaceRow[]> {
  return controlDrizzleOf(control)
    .select()
    .from(controlWorkspaces)
    .orderBy(asc(controlWorkspaces.slug));
}

/** One workspace by its short name, its host or its id, or nothing. */
export async function findWorkspaceRow(
  control: ControlDatabase,
  by: { readonly slug: string } | { readonly host: string } | { readonly id: string },
): Promise<WorkspaceRow | undefined> {
  const [row] = await controlDrizzleOf(control)
    .select()
    .from(controlWorkspaces)
    .where(
      "slug" in by
        ? eq(controlWorkspaces.slug, by.slug)
        : "host" in by
          ? eq(controlWorkspaces.host, by.host)
          : eq(controlWorkspaces.id, by.id),
    )
    .limit(1);
  return row;
}

/** An id for a workspace to be, drawn by the database as every id of it is, before its row: its files' prefix is made of it. */
export async function newWorkspaceId(control: ControlDatabase): Promise<string> {
  const { rows } = await controlDrizzleOf(control).execute<{ id: string }>(
    sql`select uuidv7() as id`,
  );
  const id = rows[0]?.id;
  if (id === undefined) {
    throw new Error("the control database drew no id");
  }
  return id;
}

/**
 * Writes the row of a workspace that is being made; refused where its short name or its host is
 * another's. One made by an invitation spends it with the same transaction, and is not written
 * where the invitation made one already, was taken back or is over (`invitation_spent`).
 */
export async function insertWorkspaceRow(
  control: ControlDatabase,
  row: NewWorkspaceRow,
  invitation?: InvitationUsed,
): Promise<"inserted" | "slug_taken" | "host_taken" | "invitation_spent"> {
  try {
    await controlDrizzleOf(control).transaction(async (tx) => {
      await tx.insert(controlWorkspaces).values({
        id: row.id,
        slug: row.slug,
        name: row.name,
        host: row.host,
        databaseName: row.databaseName,
        databasePasswordSealed: row.databasePasswordSealed,
        secretSealed: row.secretSealed,
        secretPreviousSealed: row.adopted?.secretPreviousSealed,
        blobPrefix: row.blobPrefix,
        adoptedFrom: row.adopted?.from,
        limitSet: row.limitSet ?? null,
        state: "making",
        createdAt: row.now,
      });
      if (invitation !== undefined && !(await spendInvitation(tx, invitation, row.id, row.now))) {
        throw new InvitationSpent();
      }
      await told(tx, row.id);
    });
    return "inserted";
  } catch (error) {
    if (error instanceof InvitationSpent) {
      return "invitation_spent";
    }
    const taken = takenOf(error);
    if (taken === undefined) {
      throw error;
    }
    return taken;
  }
}

/**
 * Calls a workspace that is still being made by another name and host, as a run that makes it
 * again asks: nothing was served under the ones before. One that was made keeps its own.
 * `secretPreviousSealed` is what a console that is taken in was told to have since, sealed as
 * the row keeps it; the one it has stays where none is given.
 */
export async function reviseUnmadeWorkspace(
  control: ControlDatabase,
  id: string,
  revised: {
    readonly name: string;
    readonly host: string;
    readonly secretPreviousSealed?: string | undefined;
  },
): Promise<"revised" | "host_taken" | "made"> {
  try {
    return await controlDrizzleOf(control).transaction(async (tx) => {
      const changed = await tx
        .update(controlWorkspaces)
        .set({
          name: revised.name,
          host: revised.host,
          secretPreviousSealed: revised.secretPreviousSealed,
        })
        .where(and(eq(controlWorkspaces.id, id), eq(controlWorkspaces.state, "making")))
        .returning({ id: controlWorkspaces.id });
      if (changed.length === 0) {
        return "made";
      }
      await told(tx, id);
      return "revised";
    });
  } catch (error) {
    if (takenOf(error) === "host_taken") {
      return "host_taken";
    }
    throw error;
  }
}

/**
 * Says a workspace made: `active`, with the version its database was migrated to. Only one that
 * is `making` is (`not_making` otherwise), and only at the version the deployment's rollout is
 * bringing every workspace to (ADR-0369): the target is read under a lock the rollout's own
 * write waits for, so that a workspace is either made before a rollout began, and migrated by
 * it, or refused here (`off_target`) and finished by the build that rolls out. Never made at a
 * version no rollout will look at again. `act` is what the operator's record says of it, written
 * with the row or not at all: a workspace is never made with nothing in the record that says so.
 */
export async function markWorkspaceMade(
  control: ControlDatabase,
  id: string,
  made: { readonly schemaVersion: string; readonly now: Date },
  act?: OperatorAct,
): Promise<"made" | "not_making" | "off_target"> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [target] = await tx
      .select({ value: controlMeta.value })
      .from(controlMeta)
      .where(eq(controlMeta.key, SCHEMA_TARGET))
      .for("share");
    if (target?.value !== made.schemaVersion) {
      return "off_target";
    }
    const changed = await tx
      .update(controlWorkspaces)
      .set({
        state: "active",
        schemaVersion: made.schemaVersion,
        migratedAt: made.now,
        makingStep: null,
        makingAt: null,
        makingStoppedAt: null,
      })
      .where(and(eq(controlWorkspaces.id, id), eq(controlWorkspaces.state, "making")))
      .returning({ id: controlWorkspaces.id });
    if (changed.length === 0) {
      return "not_making";
    }
    if (act !== undefined) {
      await writeOperatorAct(control, tx, act);
    }
    await told(tx, id);
    return "made";
  });
}

/**
 * Writes where the making of a workspace stands, for whoever watches it from another process
 * (ADR-0367): the step that begins, or that it stopped at the one under way. Told on no
 * channel: a workspace that is being made is served to nobody.
 */
export async function noteMaking(
  control: ControlDatabase,
  id: string,
  stands: { readonly step: string } | { readonly stopped: true },
  now: Date,
): Promise<void> {
  await controlDrizzleOf(control)
    .update(controlWorkspaces)
    .set(
      "step" in stands
        ? { makingStep: stands.step, makingAt: now, makingStoppedAt: null }
        : { makingStoppedAt: now },
    )
    .where(and(eq(controlWorkspaces.id, id), eq(controlWorkspaces.state, "making")));
}

/**
 * Changes what a workspace is called on its pages (ADR-0367), where it is still called what the
 * caller read; answers whether it did. Written with what the record says of it.
 */
export async function changeWorkspaceName(
  control: ControlDatabase,
  id: string,
  name: { readonly from: string; readonly to: string },
  act: OperatorAct,
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const changed = await tx
      .update(controlWorkspaces)
      .set({ name: name.to })
      .where(
        and(
          eq(controlWorkspaces.id, id),
          eq(controlWorkspaces.name, name.from),
          inArray(controlWorkspaces.state, ["active", "suspended"]),
        ),
      )
      .returning({ id: controlWorkspaces.id });
    if (changed.length === 0) {
      return false;
    }
    await writeOperatorAct(control, tx, act);
    await told(tx, id);
    return true;
  });
}

/**
 * A workspace's name, here where the deployment keeps it (ADR-0367), for that workspace alone:
 * what it is, and what its own administrators change it with, false where an operator gave it
 * another by then. The record says that an administrator did it, and not which: who that is stays
 * in the workspace.
 */
export const workspaceNameOf = (
  control: ControlDatabase,
  row: Pick<WorkspaceRow, "id" | "slug">,
  now: () => Date,
): NameElsewhere => ({
  standing: async () => (await findWorkspaceRow(control, { id: row.id }))?.name,
  change: (name) =>
    changeWorkspaceName(control, row.id, name, {
      act: "workspace name",
      workspaceId: row.id,
      outcome: "done",
      detail: { slug: row.slug, before: name.from, after: name.to, administrator: true },
      now: now(),
    }),
});

/**
 * Has a workspace answer at another host (ADR-0367), where it still answers at the one the
 * caller read: `moved` where it does not any more, or is being made or taken away, and
 * `host_taken` where the host is another's. Written with what the record says of it.
 */
export async function changeWorkspaceHost(
  control: ControlDatabase,
  id: string,
  host: { readonly from: string; readonly to: string },
  act: OperatorAct,
): Promise<"changed" | "host_taken" | "moved"> {
  try {
    return await controlDrizzleOf(control).transaction(async (tx) => {
      const changed = await tx
        .update(controlWorkspaces)
        .set({ host: host.to })
        .where(
          and(
            eq(controlWorkspaces.id, id),
            eq(controlWorkspaces.host, host.from),
            inArray(controlWorkspaces.state, ["active", "suspended"]),
          ),
        )
        .returning({ id: controlWorkspaces.id });
      if (changed.length === 0) {
        return "moved";
      }
      await writeOperatorAct(control, tx, act);
      await told(tx, id);
      return "changed";
    });
  } catch (error) {
    if (takenOf(error) === "host_taken") {
      return "host_taken";
    }
    throw error;
  }
}

/**
 * Writes the version a rollout brought a workspace's database to, and when, where it is not the
 * one written already: answers whether it wrote. A run that finds nothing to do tells nobody.
 */
export async function noteWorkspaceMigrated(
  control: ControlDatabase,
  id: string,
  migrated: { readonly schemaVersion: string; readonly now: Date },
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const changed = await tx
      .update(controlWorkspaces)
      .set({ schemaVersion: migrated.schemaVersion, migratedAt: migrated.now })
      .where(
        and(
          eq(controlWorkspaces.id, id),
          sql`${controlWorkspaces.schemaVersion} is distinct from ${migrated.schemaVersion}`,
        ),
      )
      .returning({ id: controlWorkspaces.id });
    if (changed.length === 0) {
      return false;
    }
    await told(tx, id);
    return true;
  });
}

/**
 * Writes the schema a workspace's database was found at, where a rollout could not bring it to
 * its build's (ADR-0369): what the registry says of one left behind is then what its database
 * says, `null` for one that holds no schema. When it was last migrated stays as it was. Answers
 * whether it wrote.
 */
export async function noteWorkspaceSchema(
  control: ControlDatabase,
  id: string,
  schemaVersion: string | null,
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const changed = await tx
      .update(controlWorkspaces)
      .set({ schemaVersion })
      .where(
        and(
          eq(controlWorkspaces.id, id),
          sql`${controlWorkspaces.schemaVersion} is distinct from ${schemaVersion}`,
        ),
      )
      .returning({ id: controlWorkspaces.id });
    if (changed.length === 0) {
      return false;
    }
    await told(tx, id);
    return true;
  });
}

/**
 * Begins a rotation of a workspace's own secret (ADR-0369): the secret it has becomes the one
 * before, and `next`, sealed already, the one it has. Only where no secret before is kept, and
 * the secret is still the one the caller read (`was`): a rotation under way is finished first.
 * What the operator's record says of it (`done`) is written with it or not at all: the record
 * is where the end of the rotation reads when it began.
 */
export async function beginWorkspaceRotation(
  control: ControlDatabase,
  id: string,
  rotation: { readonly was: string; readonly next: string; readonly done: OperatorAct },
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const changed = await tx
      .update(controlWorkspaces)
      .set({ secretSealed: rotation.next, secretPreviousSealed: rotation.was })
      .where(
        and(
          eq(controlWorkspaces.id, id),
          eq(controlWorkspaces.secretSealed, rotation.was),
          isNull(controlWorkspaces.secretPreviousSealed),
        ),
      )
      .returning({ id: controlWorkspaces.id });
    if (changed.length === 0) {
      return false;
    }
    await writeOperatorAct(control, tx, rotation.done);
    await told(tx, id);
    return true;
  });
}

/** Ends a rotation of a workspace's secret: the one before, still the one the caller read, is kept no more. */
export async function forgetWorkspaceSecretBefore(
  control: ControlDatabase,
  id: string,
  was: string,
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const changed = await tx
      .update(controlWorkspaces)
      .set({ secretPreviousSealed: null })
      .where(and(eq(controlWorkspaces.id, id), eq(controlWorkspaces.secretPreviousSealed, was)))
      .returning({ id: controlWorkspaces.id });
    if (changed.length === 0) {
      return false;
    }
    await told(tx, id);
    return true;
  });
}

/** What a workspace is held to, changed only in what is said: `null` for the deployment's `default`, for no bound of its own, and for without end. */
export interface LimitsSaid {
  readonly limitSet?: string | null;
  readonly limits?: Readonly<Record<string, number>> | null;
  readonly limitsUntil?: Date | null;
}

/**
 * Changes what a workspace is held to (ADR-0365), as `decide` makes of what it is held to at
 * that moment: its row is locked, read, changed and written down in the operator's record in one
 * transaction, so that no change comes between what the record says was before and what is after.
 * What `decide` refuses is handed back, with nothing changed. Told with its commit, so that
 * whoever serves the workspace reads its row again. Nothing where the workspace is there no more.
 */
export async function changeWorkspaceLimitsRow<Refused>(
  control: ControlDatabase,
  id: string,
  decide: (
    row: WorkspaceRow,
  ) =>
    | { readonly to: LimitsSaid; readonly act: (changed: WorkspaceRow) => OperatorAct }
    | { readonly refused: Refused },
): Promise<{ readonly row: WorkspaceRow } | { readonly refused: Refused } | undefined> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(controlWorkspaces)
      .where(eq(controlWorkspaces.id, id))
      .for("update");
    if (before === undefined) {
      return undefined;
    }
    const decided = decide(before);
    if ("refused" in decided) {
      return decided;
    }
    const { to, act } = decided;
    const row: WorkspaceRow = {
      ...before,
      ...(to.limitSet === undefined ? {} : { limitSet: to.limitSet }),
      ...(to.limits === undefined ? {} : { limits: to.limits }),
      ...(to.limitsUntil === undefined ? {} : { limitsUntil: to.limitsUntil }),
    };
    await tx
      .update(controlWorkspaces)
      .set({ limitSet: row.limitSet, limits: row.limits, limitsUntil: row.limitsUntil })
      .where(eq(controlWorkspaces.id, id));
    await writeOperatorAct(control, tx, act(row));
    await told(tx, id);
    return { row };
  });
}

/** What a workspace is held to, set as it is said, with no line of it in the record: for a test. */
export async function setWorkspaceLimits(
  control: ControlDatabase,
  id: string,
  said: LimitsSaid,
): Promise<WorkspaceRow | undefined> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [row] = await tx
      .update(controlWorkspaces)
      .set({
        ...(said.limitSet === undefined ? {} : { limitSet: said.limitSet }),
        ...(said.limits === undefined ? {} : { limits: said.limits }),
        ...(said.limitsUntil === undefined ? {} : { limitsUntil: said.limitsUntil }),
      })
      .where(eq(controlWorkspaces.id, id))
      .returning();
    if (row !== undefined) {
      await told(tx, id);
    }
    return row;
  });
}

/**
 * Moves a workspace from how the caller read it to another state, and writes what the operator's
 * record says of it with the row or not at all. Answers whether it moved: one that stands
 * otherwise by now, one that was opened and closed again since among them, is left as it is, and
 * nothing is written. One that is closed says since when, for as long as it is, and one that is
 * suspended or closed since when it is not served, whichever of the two came first (ADR-0407).
 *
 * `first` is what is done elsewhere before the row says the new state, while nobody else moves
 * it, told since when the workspace was not served: where it answers `false`, the row stays as it
 * is. Whoever comes meanwhile waits for it as long as the pool waits for a lock, and is thrown
 * `BeingOpened` where it takes longer.
 */
export async function moveWorkspaceState(
  control: ControlDatabase,
  row: Pick<WorkspaceRow, "id" | "state" | "closedAt">,
  to: WorkspaceState,
  now: Date,
  act?: OperatorAct,
  first?: (stillSince: Date | null) => Promise<boolean>,
): Promise<boolean> {
  const { id } = row;
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [held] = await tx
      .select({ stillSince: controlWorkspaces.stillSince })
      .from(controlWorkspaces)
      .where(
        and(
          eq(controlWorkspaces.id, id),
          eq(controlWorkspaces.state, row.state),
          row.closedAt === null
            ? isNull(controlWorkspaces.closedAt)
            : eq(controlWorkspaces.closedAt, row.closedAt),
        ),
      )
      .for("update")
      .catch((error: unknown) => {
        throw refusalOf(error)?.code === "55P03" ? new BeingOpened({ cause: error }) : error;
      });
    if (held === undefined || (first !== undefined && !(await first(held.stillSince)))) {
      return false;
    }
    // An image of before the column may have left it on a row it served again: read of one that
    // is served, it says nothing.
    const stood = row.state === "active" ? null : held.stillSince;
    await tx
      .update(controlWorkspaces)
      .set({
        state: to,
        closedAt: to === "closed" ? now : null,
        stillSince: to === "suspended" || to === "closed" ? (stood ?? now) : null,
      })
      .where(eq(controlWorkspaces.id, id));
    if (act !== undefined) {
      await writeOperatorAct(control, tx, act);
    }
    await told(tx, id);
    return true;
  });
}

/**
 * Takes the row of a workspace that was taken away, and with it whatever the control database
 * keeps by it, whoever made it by an invitation among that, and writes the line of the operator's
 * record that outlives it. Only one that is `deleting` goes; answers whether it did.
 */
export async function removeWorkspaceRow(
  control: ControlDatabase,
  id: string,
  act: OperatorAct,
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const gone = await tx
      .delete(controlWorkspaces)
      .where(and(eq(controlWorkspaces.id, id), eq(controlWorkspaces.state, "deleting")))
      .returning({ id: controlWorkspaces.id });
    if (gone.length === 0) {
      return false;
    }
    await forgetInvited(tx, id);
    await writeOperatorAct(control, tx, act);
    await told(tx, id);
    return true;
  });
}

/**
 * Takes the row of an adoption that is given up before the console's database was touched, and
 * writes the operator's line of it: the console goes on as the single one it is. Answers whether
 * it did; one that was finished meanwhile keeps its row.
 */
export async function giveUpAdoptionRow(
  control: ControlDatabase,
  id: string,
  act: OperatorAct,
): Promise<boolean> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const gone = await tx
      .delete(controlWorkspaces)
      .where(
        and(
          eq(controlWorkspaces.id, id),
          eq(controlWorkspaces.state, "making"),
          isNotNull(controlWorkspaces.adoptedFrom),
        ),
      )
      .returning({ id: controlWorkspaces.id });
    if (gone.length === 0) {
      return false;
    }
    await writeOperatorAct(control, tx, act);
    await told(tx, id);
    return true;
  });
}

/** How a workspace stands, set as it is, whatever it was, and since when it is so where it is not served: for a test. */
export async function setWorkspaceState(
  control: ControlDatabase,
  id: string,
  state: WorkspaceState,
  since: Date = new Date(),
): Promise<void> {
  await controlDrizzleOf(control).transaction(async (tx) => {
    await tx
      .update(controlWorkspaces)
      .set({
        state,
        closedAt: state === "closed" ? since : null,
        stillSince: state === "closed" || state === "suspended" ? since : null,
      })
      .where(eq(controlWorkspaces.id, id));
    await told(tx, id);
  });
}

/**
 * Writes down that a workspace was asked something at `now`, and tells it on a channel of its
 * own, so that whoever works for the workspaces works for this one soon. Not a change of the
 * registry, and not told as one: no process reads it again for this. Whoever calls it keeps to
 * once a minute a workspace.
 */
export async function noteWorkspaceActive(
  control: ControlDatabase,
  id: string,
  now: Date,
): Promise<void> {
  await controlDrizzleOf(control).transaction(async (tx) => {
    await tx
      .update(controlWorkspaces)
      .set({ lastActiveAt: now })
      .where(eq(controlWorkspaces.id, id));
    await tx.execute(sql`select pg_notify(${WORKSPACE_AWAKE_CHANNEL}, ${id})`);
  });
}
