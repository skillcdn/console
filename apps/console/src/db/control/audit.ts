import { firstOf, withoutForbiddenCodePoints } from "@skillcdn/console/api";
import { and, desc, eq, lt } from "drizzle-orm";
import {
  type ControlDatabase,
  type ControlDrizzle,
  type ControlTransaction,
  controlDrizzleOf,
  operatorIdOf,
} from "./client.js";
import { type AuditOutcome, controlWorkspaces, operatorAudit, operators } from "./schema.js";

// What an operator did to the deployment's workspaces (ADR-0363): written once, an act a row,
// and never changed, which the table's own trigger holds. Names and counts, never a secret.

/** The most characters of one string the record keeps of what was typed or answered. */
const DETAIL_STRING_MAX = 300;

export interface OperatorAct {
  /** What was done, in the words that ask for it: `workspace new`, `workspace list`, `workspace check`. */
  readonly act: string;
  /** The workspace it was done to, where it was done to one. */
  readonly workspaceId?: string | undefined;
  readonly outcome: AuditOutcome;
  /** What it was asked with and what came of it: short strings, numbers, flags and lists of them. */
  readonly detail?: Readonly<Record<string, unknown>> | undefined;
  readonly now: Date;
}

/**
 * A value of the detail as it is kept: a string cut to its bound and without what the database
 * would refuse the act for, an error's words say, a list to twenty of them.
 */
function bounded(value: unknown): unknown {
  if (typeof value === "string") {
    const words = withoutForbiddenCodePoints(value, "text");
    return words.length > DETAIL_STRING_MAX ? `${firstOf(words, DETAIL_STRING_MAX)}...` : words;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map(bounded);
  }
  return typeof value === "number" || typeof value === "boolean" || value === null
    ? value
    : undefined;
}

/**
 * Writes what an operator did: whoever the handle is in the hands of (`controlAs`), or nobody
 * for an act run from the image's `admin` role.
 */
export async function recordOperatorAct(control: ControlDatabase, act: OperatorAct): Promise<void> {
  await writeOperatorAct(control, controlDrizzleOf(control), act);
}

/**
 * Writes an act with the change it tells of, in that change's own transaction: what the record
 * says was done is then never something the row does not show, nor the other way round. For
 * this directory only.
 */
export async function writeOperatorAct(
  control: ControlDatabase,
  handle: ControlDrizzle | ControlTransaction,
  act: OperatorAct,
): Promise<void> {
  const detail: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(act.detail ?? {})) {
    const kept = bounded(value);
    if (kept !== undefined) {
      detail[key] = kept;
    }
  }
  await handle.insert(operatorAudit).values({
    at: act.now,
    operatorId: operatorIdOf(control),
    act: act.act,
    workspaceId: act.workspaceId,
    outcome: act.outcome,
    detail,
  });
}

/** Whether the last that was written of a workspace is that it stopped at this step, for this. */
export async function isLastFailure(
  control: ControlDatabase,
  workspaceId: string,
  step: string,
  said: string,
): Promise<boolean> {
  const [last] = await controlDrizzleOf(control)
    .select({ outcome: operatorAudit.outcome, detail: operatorAudit.detail })
    .from(operatorAudit)
    .where(eq(operatorAudit.workspaceId, workspaceId))
    .orderBy(desc(operatorAudit.at), desc(operatorAudit.id))
    .limit(1);
  return (
    last?.outcome === "failed" && last.detail.step === step && last.detail.said === bounded(said)
  );
}

/** The latest acts, newest first. */
export function listOperatorActs(
  control: ControlDatabase,
  limit = 100,
): Promise<(typeof operatorAudit.$inferSelect)[]> {
  return controlDrizzleOf(control)
    .select()
    .from(operatorAudit)
    .orderBy(desc(operatorAudit.at), desc(operatorAudit.id))
    .limit(limit);
}

/** When an act was last done to a workspace, and with what, as the record has it; nothing where it holds none. */
export async function lastDone(
  control: ControlDatabase,
  act: string,
  workspaceId: string,
): Promise<{ readonly at: Date; readonly detail: Readonly<Record<string, unknown>> } | undefined> {
  const [row] = await controlDrizzleOf(control)
    .select({ at: operatorAudit.at, detail: operatorAudit.detail })
    .from(operatorAudit)
    .where(
      and(
        eq(operatorAudit.workspaceId, workspaceId),
        eq(operatorAudit.act, act),
        eq(operatorAudit.outcome, "done"),
      ),
    )
    .orderBy(desc(operatorAudit.at), desc(operatorAudit.id))
    .limit(1);
  return row;
}

/** One act of the record as an operator reads it: who did it, and what the workspace is called now. */
export interface ActRead {
  readonly id: string;
  readonly at: Date;
  /** The operator's login; null for an act run from the image's `admin` role. */
  readonly operator: string | null;
  readonly act: string;
  readonly workspaceId: string | null;
  /** The workspace's short name while there is such a workspace. */
  readonly workspace: string | null;
  readonly outcome: AuditOutcome;
  readonly detail: Readonly<Record<string, unknown>>;
}

/**
 * A page of the record, the latest written first, after the act `before` where one is named; of
 * one workspace where one is.
 */
export function readOperatorActs(
  control: ControlDatabase,
  page: {
    readonly limit: number;
    readonly before?: string | undefined;
    readonly workspaceId?: string | undefined;
  },
): Promise<ActRead[]> {
  return controlDrizzleOf(control)
    .select({
      id: operatorAudit.id,
      at: operatorAudit.at,
      operator: operators.login,
      act: operatorAudit.act,
      workspaceId: operatorAudit.workspaceId,
      workspace: controlWorkspaces.slug,
      outcome: operatorAudit.outcome,
      detail: operatorAudit.detail,
    })
    .from(operatorAudit)
    .leftJoin(operators, eq(operators.id, operatorAudit.operatorId))
    .leftJoin(controlWorkspaces, eq(controlWorkspaces.id, operatorAudit.workspaceId))
    .where(
      and(
        page.before === undefined ? undefined : lt(operatorAudit.id, page.before),
        page.workspaceId === undefined
          ? undefined
          : eq(operatorAudit.workspaceId, page.workspaceId),
      ),
    )
    .orderBy(desc(operatorAudit.id))
    .limit(page.limit);
}
