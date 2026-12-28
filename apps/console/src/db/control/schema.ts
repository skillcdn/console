import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// The control database of a deployment that holds several workspaces (ADR-0363): which
// workspaces there are, where each one's database is and what opens it, and what an operator did.
// No person, no session, no token and nothing a workspace holds is kept here. One file on
// purpose: drizzle-kit reads it directly (`drizzle-control.config.ts`), into `drizzle-control/`,
// a set of migrations of its own. The data model is documented in the workspace's README.md.

const id = () => uuid().primaryKey().default(sql`uuidv7()`);
const instant = () => timestamp({ withTimezone: true, mode: "date" });

/**
 * How a workspace stands: `making` until everything of it was made and read back, `active` while
 * it is served, `suspended` while it is kept and not served, `deleting` while it is taken away.
 */
export const WORKSPACE_STATES = ["making", "active", "suspended", "deleting"] as const;
export type WorkspaceState = (typeof WORKSPACE_STATES)[number];

/** How an operator's act ended: done, refused for what was asked, or failed at a step. */
export const AUDIT_OUTCOMES = ["done", "refused", "failed"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

/** `'a', 'b'`: a list of constants for a check constraint. They are this file's, never input. */
const literals = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

export const controlWorkspaces = pgTable(
  "workspaces",
  {
    id: id(),
    /** What an operator calls it by: lowercase letters, digits and hyphens, never changed. */
    slug: text().notNull(),
    /** What its board is called, on its pages. */
    name: text().notNull(),
    /** The host its requests come to, as `normalizeHost` writes one: its own, kept whatever the deployment's pattern says later. */
    host: text().notNull(),
    /**
     * Its database at the control database's server, and its role there, which carry one
     * name: `cw_` and sixteen hexadecimal digits drawn at random, so that neither says whose it is.
     */
    databaseName: text().notNull(),
    /** The role's password, sealed with the deployment's secret under `workspace-database`. */
    databasePasswordSealed: text(),
    /** The whole address of a database kept elsewhere, sealed the same way; null where it is the server's own. */
    databaseUrlSealed: text(),
    /**
     * The workspace's own secret, which seals what its database keeps and its sessions' cookies,
     * sealed with the deployment's under `workspace-secret`; and the one it had before, while a
     * rotation of it lasts.
     */
    secretSealed: text().notNull(),
    secretPreviousSealed: text(),
    /** What every key of its files begins with in the bucket, after the deployment's own prefix. */
    blobPrefix: text().notNull(),
    /**
     * What its database was called while it was a console's of its own (ADR-0370); null for a
     * workspace that was made here.
     */
    adoptedFrom: text(),
    state: text({ enum: WORKSPACE_STATES }).notNull(),
    /**
     * What it is held to (ADR-0365): the set of the deployment's `WORKSPACE_LIMIT_SETS` it is in,
     * by the name the operator gave that set, null for the one called `default`; bounds of its
     * own beyond that set, by the names a set says them with, null for none; and until when those
     * hold, null for without end. Numbers and a name: nothing of what a set costs or who pays.
     */
    limitSet: text(),
    limits: jsonb().$type<Record<string, number>>(),
    limitsUntil: instant(),
    /** The last migration of the board's schema applied to its database, and when; null until the first. */
    schemaVersion: text(),
    migratedAt: instant(),
    createdAt: instant().notNull(),
    lastActiveAt: instant(),
  },
  (table) => [
    uniqueIndex("workspaces_slug_key").on(table.slug),
    uniqueIndex("workspaces_host_key").on(table.host),
    uniqueIndex("workspaces_database_name_key").on(table.databaseName),
    check(
      "workspaces_state_check",
      sql`${table.state} in (${sql.raw(literals(WORKSPACE_STATES))})`,
    ),
    check(
      "workspaces_database_check",
      sql`${table.databasePasswordSealed} is not null or ${table.databaseUrlSealed} is not null`,
    ),
  ],
);

/** A fact of the deployment as a whole, by its key: the board's schema a rollout is bringing every workspace to. */
export const controlMeta = pgTable("meta", {
  key: text().primaryKey(),
  value: text().notNull(),
  updatedAt: instant().notNull(),
});

/**
 * What an operator did to the deployment's workspaces, a row an act, written once: a trigger the
 * first migration makes refuses every update, delete and truncate. `operator_id` is null for an
 * act run from the image's `admin` role; `workspace_id` references nothing, since the record
 * outlives its workspace. `detail` holds names and counts, never a secret.
 */
export const operatorAudit = pgTable(
  "operator_audit",
  {
    id: id(),
    at: instant().notNull(),
    operatorId: uuid(),
    act: text().notNull(),
    workspaceId: uuid(),
    outcome: text({ enum: AUDIT_OUTCOMES }).notNull(),
    detail: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    index("operator_audit_at_idx").on(table.at),
    index("operator_audit_workspace_idx").on(table.workspaceId, table.at),
    check(
      "operator_audit_outcome_check",
      sql`${table.outcome} in (${sql.raw(literals(AUDIT_OUTCOMES))})`,
    ),
  ],
);
