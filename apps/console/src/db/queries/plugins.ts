import {
  firstOf,
  type PluginCommandOutcome,
  type RestPluginEnd,
  type RestPluginReason,
  withoutForbiddenCodePoints,
} from "@skillcdn/console/api";
import { and, asc, eq, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { listedInPrivateProject, memberOfProject } from "../../auth/policy.js";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  people,
  pluginGrants,
  pluginInstalls,
  pluginKeyedSecrets,
  pluginSecrets,
  projects,
  teamMembers,
  teams,
  workspaces,
} from "../schema.js";
import { type Actor, recordEvent } from "./events.js";
import { forgetMessengerAccounts, holdMessengerAccounts } from "./messenger-accounts.js";
import type { PersonRecord } from "./people.js";
import { forgetNotices, type NoticeItems } from "./plugin-notices.js";

// What the console keeps of its plugins (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle" and
// docs/specs/plugins/roles-and-settings.md, "Roles and grants" and "Settings"): the installs an
// administrator enabled, the grants of their roles, and their secrets, sealed. Every change is one
// transaction with the event that records it, in the board project's feed where the plugin has one,
// the plugin's key on every event.

export type PluginInstallState = "enabled" | "disabled" | "needs_consent";

export interface PluginInstallRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly key: string;
  readonly packageName: string;
  readonly version: string;
  readonly dataVersion: number;
  readonly state: PluginInstallState;
  readonly consent: readonly string[];
  readonly boardProjectId: string | undefined;
  readonly projects: "all" | readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
  /** The notices that stand for everyone they are for (ADR-0337), by their keys and the items each is about, with what the plugin said of each. */
  readonly notices: Readonly<Record<string, NoticeItems>>;
  readonly enabledAt: Date | undefined;
  readonly enabledBy: string | undefined;
  readonly disabledAt: Date | undefined;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PluginGrantRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly pluginKey: string;
  readonly role: string;
  readonly person:
    | {
        readonly id: string;
        readonly login: string;
        readonly name: string | undefined;
        /** An agent account's handle; none for a person. */
        readonly handle: string | undefined;
      }
    | undefined;
  readonly project:
    | { readonly id: string; readonly key: string; readonly name: string }
    | undefined;
  readonly everyone: boolean;
  /** The plugin the role went to (ADR-0072), by key, where it went to one. */
  readonly plugin: string | undefined;
  /** The team the role went to (ADR-0073), whose members hold it, where it went to one. */
  readonly team: { readonly id: string; readonly key: string; readonly name: string } | undefined;
  readonly createdAt: Date;
  readonly createdBy: string | undefined;
}

export interface PluginSecretSummary {
  readonly name: string;
  readonly setAt: Date;
  /** When it expires, or none. */
  readonly expiresAt: Date | undefined;
  /** `administrator`, or the host of the answer it was sealed from. */
  readonly source: string;
}

/** A sealed secret as the console reads it to use it: never for a plugin. */
export interface PluginSecretRow extends PluginSecretSummary {
  readonly sealed: string;
}

/** The value of a keyed secret under one key (ADR-0111), as the pages may show it: never the value. */
export interface PluginKeyedSecretSummary extends PluginSecretSummary {
  readonly key: string;
}

/** The value of a keyed secret under one key, sealed, as the console reads it to use it: never for a plugin. */
export interface PluginKeyedSecretRow extends PluginKeyedSecretSummary {
  readonly sealed: string;
}

/** What is wrong with a change to what the console keeps of a plugin. `code` is what the API answers with. */
export class PluginStoreError extends DomainError {
  constructor(
    code: "plugin.not_found" | "plugin.conflict" | "plugin.too_many" | "plugin.invalid_args",
    message: string,
  ) {
    super(code, message);
  }
}

const installColumns = {
  id: pluginInstalls.id,
  workspaceId: pluginInstalls.workspaceId,
  key: pluginInstalls.key,
  packageName: pluginInstalls.packageName,
  version: pluginInstalls.version,
  dataVersion: pluginInstalls.dataVersion,
  state: pluginInstalls.state,
  consent: pluginInstalls.consent,
  boardProjectId: pluginInstalls.boardProjectId,
  projects: pluginInstalls.projects,
  settings: pluginInstalls.settings,
  notices: pluginInstalls.notices,
  enabledAt: pluginInstalls.enabledAt,
  enabledBy: pluginInstalls.enabledBy,
  disabledAt: pluginInstalls.disabledAt,
  createdAt: pluginInstalls.createdAt,
  updatedAt: pluginInstalls.updatedAt,
};

type InstallRow = {
  [K in keyof typeof installColumns]: (typeof installColumns)[K]["_"]["data"] | null;
} & {
  id: string;
  workspaceId: string;
  key: string;
  packageName: string;
  version: string;
  dataVersion: number;
  state: string;
  createdAt: Date;
  updatedAt: Date;
};

function toInstall(row: InstallRow): PluginInstallRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    key: row.key,
    packageName: row.packageName,
    version: row.version,
    dataVersion: row.dataVersion,
    state: row.state as PluginInstallState,
    consent: (row.consent as string[] | null) ?? [],
    boardProjectId: row.boardProjectId ?? undefined,
    projects: (row.projects as "all" | string[] | null) ?? "all",
    settings: (row.settings as Record<string, unknown> | null) ?? {},
    notices: (row.notices as Record<string, NoticeItems> | null) ?? {},
    enabledAt: row.enabledAt ?? undefined,
    enabledBy: row.enabledBy ?? undefined,
    disabledAt: row.disabledAt ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

type Handle = Transaction | ReturnType<typeof drizzleOf>;

async function readInstall(
  handle: Handle,
  workspaceId: string,
  key: string,
): Promise<PluginInstallRecord | undefined> {
  const [row] = await handle
    .select(installColumns)
    .from(pluginInstalls)
    .where(and(eq(pluginInstalls.workspaceId, workspaceId), eq(pluginInstalls.key, key)))
    .limit(1);
  return row === undefined ? undefined : toInstall(row);
}

/** A project by its id, as a plugin's board is named: its key and name, or none. */
export async function findProjectBrief(
  database: Database,
  workspaceId: string,
  projectId: string,
): Promise<{ readonly id: string; readonly key: string; readonly name: string } | undefined> {
  const [row] = await drizzleOf(database)
    .select({ id: projects.id, key: projects.key, name: projects.name })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
    .limit(1);
  return row;
}

/** Every install of the workspace, by key. */
export async function listInstalls(
  database: Database,
  workspaceId: string,
): Promise<PluginInstallRecord[]> {
  const rows = await drizzleOf(database)
    .select(installColumns)
    .from(pluginInstalls)
    .where(eq(pluginInstalls.workspaceId, workspaceId))
    .orderBy(asc(pluginInstalls.key));
  return rows.map(toInstall);
}

export function findInstall(
  database: Database,
  workspaceId: string,
  key: string,
): Promise<PluginInstallRecord | undefined> {
  return readInstall(drizzleOf(database), workspaceId, key);
}

/** The workspace row, locked for the length of the transaction: every change to a plugin's install goes under it. */
async function lockWorkspace(tx: Transaction, workspaceId: string): Promise<void> {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for("update");
}

export interface EnableInput {
  readonly workspaceId: string;
  readonly key: string;
  readonly packageName: string;
  readonly version: string;
  readonly dataVersion: number;
  readonly consent: readonly string[];
  readonly boardProjectId: string | undefined;
  readonly projects: "all" | readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
  /** The plugin's name in English, for the event. */
  readonly name: string;
  readonly actor: Actor;
  readonly now: Date;
}

/** Enables a plugin: makes its install, or brings one back, and tells the board project. */
export async function enableInstall(
  database: Database,
  input: EnableInput,
): Promise<PluginInstallRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const values = {
      workspaceId: input.workspaceId,
      key: input.key,
      packageName: input.packageName,
      version: input.version,
      dataVersion: input.dataVersion,
      state: "enabled",
      consent: [...input.consent],
      boardProjectId: input.boardProjectId ?? null,
      projects: input.projects === "all" ? ("all" as const) : [...input.projects],
      settings: { ...input.settings },
      enabledAt: input.now,
      enabledBy: input.actor.id,
      disabledAt: null,
      updatedAt: input.now,
    };
    const [row] = await tx
      .insert(pluginInstalls)
      .values({ ...values, createdAt: input.now })
      .onConflictDoUpdate({ target: [pluginInstalls.workspaceId, pluginInstalls.key], set: values })
      .returning(installColumns);
    if (row === undefined) {
      throw new Error("plugin install upsert returned no row");
    }
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.enabled",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, name: input.name, capabilities: [...input.consent] },
      now: input.now,
    });
    return toInstall(row);
  });
}

/** Disables a plugin: its install stays with everything in it, and nothing of it runs. */
export async function disableInstall(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<PluginInstallRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const [row] = await tx
      .update(pluginInstalls)
      .set({ state: "disabled", disabledAt: input.now, updatedAt: input.now })
      .where(
        and(eq(pluginInstalls.workspaceId, input.workspaceId), eq(pluginInstalls.key, input.key)),
      )
      .returning(installColumns);
    if (row === undefined) {
      throw new PluginStoreError("plugin.not_found", "the plugin is not enabled");
    }
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: row.boardProjectId ?? undefined,
      kind: "plugin.disabled",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key },
      now: input.now,
    });
    return toInstall(row);
  });
}

/** The settings with some of them given a value, `null` for none any more. */
export function settingsWith(
  current: Readonly<Record<string, unknown>>,
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries({ ...current, ...values }).filter(
      ([, value]) => value !== null && value !== undefined,
    ),
  );
}

/**
 * Gives some of the settings a value, `null` for none any more, and tells the board which. They
 * are laid on the settings as they stand in the transaction, so that of two saved at once
 * neither takes back the other's.
 */
export async function updateInstallSettings(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly values: Readonly<Record<string, unknown>>;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<PluginInstallRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const install = and(
      eq(pluginInstalls.workspaceId, input.workspaceId),
      eq(pluginInstalls.key, input.key),
    );
    const [current] = await tx
      .select({ settings: pluginInstalls.settings })
      .from(pluginInstalls)
      .where(install)
      .for("update");
    const [row] =
      current === undefined
        ? []
        : await tx
            .update(pluginInstalls)
            .set({
              settings: settingsWith(current.settings, input.values),
              updatedAt: input.now,
            })
            .where(install)
            .returning(installColumns);
    if (row === undefined) {
      throw new PluginStoreError("plugin.not_found", "the plugin has no install");
    }
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: row.boardProjectId ?? undefined,
      kind: "plugin.configured",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, fields: Object.keys(input.values) },
      now: input.now,
    });
    return toInstall(row);
  });
}

/**
 * Writes what the install holds now, an optional capability turned on or off, and tells the
 * board; nothing where it holds just that. What it is to hold is said of what it holds in the
 * transaction, so that of two changes at once neither takes back the other's.
 */
export async function updateInstallConsent(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    /** What it is to hold, by what it holds; a refusal it throws leaves all as it is. */
    readonly consentOn: (held: readonly string[]) => readonly string[];
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const at = and(
      eq(pluginInstalls.workspaceId, input.workspaceId),
      eq(pluginInstalls.key, input.key),
    );
    const [current] = await tx.select(installColumns).from(pluginInstalls).where(at).for("update");
    if (current === undefined) {
      throw new PluginStoreError("plugin.not_found", "the plugin has no install");
    }
    const held = toInstall(current).consent;
    const consent = input.consentOn(held);
    if (consent.length === held.length && consent.every((one) => held.includes(one))) {
      return;
    }
    const [row] = await tx
      .update(pluginInstalls)
      .set({ consent: [...consent], updatedAt: input.now })
      .where(at)
      .returning(installColumns);
    if (row === undefined) {
      throw new PluginStoreError("plugin.not_found", "the plugin has no install");
    }
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: row.boardProjectId ?? undefined,
      kind: "plugin.configured",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, capabilities: [...consent] },
      now: input.now,
    });
  });
}

/**
 * Writes that an enabled plugin waits for consent to what its new version asks, without anyone
 * doing it. Answers whether it did: one that is enabled no more, or was consented to otherwise
 * since it was read, is left as it is.
 */
export async function holdForConsent(
  database: Database,
  read: Pick<PluginInstallRecord, "id" | "consent">,
  now: Date,
): Promise<boolean> {
  const changed = await drizzleOf(database)
    .update(pluginInstalls)
    .set({ state: "needs_consent", updatedAt: now })
    .where(
      and(
        eq(pluginInstalls.id, read.id),
        eq(pluginInstalls.state, "enabled"),
        eq(pluginInstalls.consent, [...read.consent]),
      ),
    )
    .returning({ id: pluginInstalls.id });
  return changed.length > 0;
}

/** Records that the migrate role brought the plugin's records to a version, and tells the board. */
export async function upgradeInstall(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly version: string;
    readonly dataVersion: number;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .update(pluginInstalls)
      .set({ version: input.version, dataVersion: input.dataVersion, updatedAt: input.now })
      .where(
        and(eq(pluginInstalls.workspaceId, input.workspaceId), eq(pluginInstalls.key, input.key)),
      )
      .returning(installColumns);
    if (row === undefined) {
      return;
    }
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: row.boardProjectId ?? undefined,
      kind: "plugin.upgraded",
      actor: undefined,
      plugin: input.key,
      data: { key: input.key, version: input.dataVersion },
      now: input.now,
    });
  });
}

/** Whether any plugin of the database's workspace is on, or was until its new version asked for more, of which the administrators are told (ADR-0404). */
export async function anyPluginOn(database: Database): Promise<boolean> {
  const rows = await drizzleOf(database)
    .select({ key: pluginInstalls.key })
    .from(pluginInstalls)
    .where(ne(pluginInstalls.state, "disabled"))
    .limit(1);
  return rows.length > 0;
}

/** The plugins that are on in the database's workspace, by key. */
export async function enabledPlugins(database: Database): Promise<string[]> {
  const rows = await drizzleOf(database)
    .select({ key: pluginInstalls.key })
    .from(pluginInstalls)
    .where(eq(pluginInstalls.state, "enabled"))
    .orderBy(pluginInstalls.key);
  return rows.map(({ key }) => key);
}

/** How much of what went wrong with a plugin its event keeps. */
const MAX_PLUGIN_PROBLEM_LENGTH = 500;
/** And how many reasons of one that does not run. */
const MAX_PLUGIN_REASONS = 5;

/** A plugin failed in a way a person should see: the event says what went wrong. */
export async function recordPluginFailure(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly projectId?: string | undefined;
    readonly problem: string;
    /** Why it does not run, where it does not. */
    readonly reasons?: readonly RestPluginReason[] | undefined;
    /** Why it was ended and in which of its parts, where it was. */
    readonly ended?:
      | {
          readonly ended: RestPluginEnd;
          readonly during?: { kind: string; name: string } | undefined;
        }
      | undefined;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      kind: "plugin.failed",
      actor: undefined,
      plugin: input.key,
      // Somebody else's words, an error of the plugin's or of what it called: whatever they hold,
      // the event is kept, and the run that says it goes on.
      data: {
        key: input.key,
        problem: firstOf(
          withoutForbiddenCodePoints(input.problem, "text"),
          MAX_PLUGIN_PROBLEM_LENGTH,
        ),
        ...(input.reasons === undefined
          ? {}
          : { reasons: input.reasons.slice(0, MAX_PLUGIN_REASONS) }),
        ...input.ended,
      },
      now: input.now,
    });
  });
}

/** A plugin its board was told had failed works again: whoever read the one reads this after it. */
export async function recordPluginRecovery(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly projectId?: string | undefined;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      kind: "plugin.recovered",
      actor: undefined,
      plugin: input.key,
      data: { key: input.key },
      now: input.now,
    });
  });
}

/** Every command a plugin ran leaves an event: who, which, with what, and how it ended. */
export async function recordPluginCommand(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly projectId: string | undefined;
    readonly actor: Actor;
    readonly runId?: string | undefined;
    readonly command: string;
    readonly outcome: PluginCommandOutcome;
    readonly code?: string | undefined;
    readonly durationMs: number;
    readonly args: Readonly<Record<string, unknown>>;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      kind: "plugin.command",
      actor: input.actor,
      runId: input.runId,
      plugin: input.key,
      data: {
        key: input.key,
        command: input.command,
        outcome: input.outcome,
        ...(input.code === undefined ? {} : { code: input.code }),
        durationMs: Math.round(input.durationMs),
        args: { ...input.args },
      },
      now: input.now,
    });
  });
}

const grantColumns = {
  id: pluginGrants.id,
  workspaceId: pluginGrants.workspaceId,
  pluginKey: pluginGrants.pluginKey,
  role: pluginGrants.role,
  personId: pluginGrants.personId,
  personLogin: people.login,
  personName: people.name,
  personHandle: people.handle,
  projectId: pluginGrants.projectId,
  projectKey: projects.key,
  projectName: projects.name,
  everyone: pluginGrants.everyone,
  granteePluginKey: pluginGrants.granteePluginKey,
  teamId: pluginGrants.teamId,
  teamKey: teams.key,
  teamName: teams.name,
  createdAt: pluginGrants.createdAt,
  createdBy: pluginGrants.createdBy,
};

function toGrant(row: {
  id: string;
  workspaceId: string;
  pluginKey: string;
  role: string;
  personId: string | null;
  personLogin: string | null;
  personName: string | null;
  personHandle: string | null;
  projectId: string | null;
  projectKey: string | null;
  projectName: string | null;
  everyone: boolean;
  granteePluginKey: string | null;
  teamId: string | null;
  teamKey: string | null;
  teamName: string | null;
  createdAt: Date;
  createdBy: string | null;
}): PluginGrantRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    pluginKey: row.pluginKey,
    role: row.role,
    person:
      row.personId === null
        ? undefined
        : {
            id: row.personId,
            login: row.personLogin ?? "",
            name: row.personName ?? undefined,
            handle: row.personHandle ?? undefined,
          },
    project:
      row.projectId === null
        ? undefined
        : { id: row.projectId, key: row.projectKey ?? "", name: row.projectName ?? "" },
    everyone: row.everyone,
    plugin: row.granteePluginKey ?? undefined,
    team:
      row.teamId === null
        ? undefined
        : { id: row.teamId, key: row.teamKey ?? "", name: row.teamName ?? "" },
    createdAt: row.createdAt,
    createdBy: row.createdBy ?? undefined,
  };
}

function selectGrants(handle: Handle) {
  return handle
    .select(grantColumns)
    .from(pluginGrants)
    .leftJoin(people, eq(people.id, pluginGrants.personId))
    .leftJoin(projects, eq(projects.id, pluginGrants.projectId))
    .leftJoin(teams, eq(teams.id, pluginGrants.teamId));
}

/** The grants of one plugin, oldest first. */
export async function listGrants(
  database: Database,
  workspaceId: string,
  key: string,
): Promise<PluginGrantRecord[]> {
  const rows = await selectGrants(drizzleOf(database))
    .where(and(eq(pluginGrants.workspaceId, workspaceId), eq(pluginGrants.pluginKey, key)))
    .orderBy(asc(pluginGrants.createdAt), asc(pluginGrants.id));
  return rows.map(toGrant);
}

/** How many grants one plugin may hold. */
export const MAX_GRANTS_PER_PLUGIN = 1000;

export interface GrantInput {
  readonly workspaceId: string;
  readonly key: string;
  readonly role: string;
  readonly personId?: string | undefined;
  readonly projectId?: string | undefined;
  /** A plugin, by key, to hold the role as itself (ADR-0072). */
  readonly grantee?: string | undefined;
  /** A team, by id, whose members hold the role (ADR-0073). */
  readonly teamId?: string | undefined;
  readonly everyone: boolean;
  readonly actor: Actor;
  readonly now: Date;
  /** The board project, for the event. */
  readonly boardProjectId: string | undefined;
}

/**
 * Gives a role to a person, to the members of a project, or to everyone, once; tells the board.
 * A person is a member of the workspace who was not erased (ADR-0352), in or let go.
 */
export async function addGrant(database: Database, input: GrantInput): Promise<PluginGrantRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    if (input.personId !== undefined) {
      const [person] = await tx
        .select({ id: people.id })
        .from(people)
        .where(
          and(
            eq(people.workspaceId, input.workspaceId),
            eq(people.id, input.personId),
            isNull(people.erasedAt),
          ),
        );
      if (person === undefined) {
        throw new PluginStoreError("plugin.invalid_args", "the member was not found");
      }
    }
    const same = await tx
      .select({ id: pluginGrants.id })
      .from(pluginGrants)
      .where(
        and(
          eq(pluginGrants.workspaceId, input.workspaceId),
          eq(pluginGrants.pluginKey, input.key),
          eq(pluginGrants.role, input.role),
          input.personId === undefined
            ? sql`${pluginGrants.personId} is null`
            : eq(pluginGrants.personId, input.personId),
          input.projectId === undefined
            ? sql`${pluginGrants.projectId} is null`
            : eq(pluginGrants.projectId, input.projectId),
          input.grantee === undefined
            ? sql`${pluginGrants.granteePluginKey} is null`
            : eq(pluginGrants.granteePluginKey, input.grantee),
          input.teamId === undefined
            ? sql`${pluginGrants.teamId} is null`
            : eq(pluginGrants.teamId, input.teamId),
          eq(pluginGrants.everyone, input.everyone),
        ),
      )
      .limit(1);
    if (same.length > 0) {
      throw new PluginStoreError("plugin.conflict", "the role is granted so already");
    }
    const counted = await tx
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(pluginGrants)
      .where(
        and(eq(pluginGrants.workspaceId, input.workspaceId), eq(pluginGrants.pluginKey, input.key)),
      );
    if ((counted[0]?.count ?? 0) >= MAX_GRANTS_PER_PLUGIN) {
      throw new PluginStoreError(
        "plugin.too_many",
        `the plugin holds ${MAX_GRANTS_PER_PLUGIN} grants already`,
      );
    }
    const [inserted] = await tx
      .insert(pluginGrants)
      .values({
        workspaceId: input.workspaceId,
        pluginKey: input.key,
        role: input.role,
        personId: input.personId ?? null,
        projectId: input.projectId ?? null,
        granteePluginKey: input.grantee ?? null,
        teamId: input.teamId ?? null,
        everyone: input.everyone,
        createdAt: input.now,
        createdBy: input.actor.id,
      })
      .returning({ id: pluginGrants.id });
    if (inserted === undefined) {
      throw new Error("plugin grant insert returned no row");
    }
    const [row] = await selectGrants(tx).where(eq(pluginGrants.id, inserted.id)).limit(1);
    if (row === undefined) {
      throw new Error("plugin grant not found after insert");
    }
    const grant = toGrant(row);
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.granted",
      actor: input.actor,
      plugin: input.key,
      data: {
        role: grant.role,
        ...(grant.person === undefined
          ? {}
          : { login: grant.person.login, personId: grant.person.id }),
        ...(grant.project === undefined
          ? {}
          : { key: grant.project.key, name: grant.project.name }),
        ...(grant.plugin === undefined ? {} : { grantee: grant.plugin }),
        ...(grant.team === undefined ? {} : { team: grant.team.name }),
        everyone: grant.everyone,
      },
      now: input.now,
    });
    return grant;
  });
}

/** Takes a grant back, and tells the board. */
export async function removeGrant(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly grantId: string;
    readonly actor: Actor;
    readonly now: Date;
    readonly boardProjectId: string | undefined;
  },
): Promise<PluginGrantRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockWorkspace(tx, input.workspaceId);
    const [row] = await selectGrants(tx)
      .where(
        and(
          eq(pluginGrants.id, input.grantId),
          eq(pluginGrants.workspaceId, input.workspaceId),
          eq(pluginGrants.pluginKey, input.key),
        ),
      )
      .limit(1);
    if (row === undefined) {
      throw new PluginStoreError("plugin.not_found", "the grant was not found");
    }
    await tx.delete(pluginGrants).where(eq(pluginGrants.id, input.grantId));
    const grant = toGrant(row);
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.revoked",
      actor: input.actor,
      plugin: input.key,
      data: revokedData(grant),
      now: input.now,
    });
    return grant;
  });
}

/** What `plugin.revoked` says of a grant taken away: the role, and whom it had gone to. */
function revokedData(grant: PluginGrantRecord) {
  return {
    role: grant.role,
    ...(grant.person === undefined ? {} : { login: grant.person.login, personId: grant.person.id }),
    ...(grant.project === undefined ? {} : { key: grant.project.key, name: grant.project.name }),
    ...(grant.plugin === undefined ? {} : { grantee: grant.plugin }),
    ...(grant.team === undefined ? {} : { team: grant.team.name }),
    everyone: grant.everyone,
  };
}

/**
 * Takes away the grants of the workspace the condition names, in the caller's transaction, and
 * tells each plugin's board project as a revoke does: what goes with a team removed (ADR-0073),
 * and the roles a purged plugin held in other plugins (ADR-0072), so that neither stays behind
 * nor goes unsaid. The caller holds the workspace's row.
 */
export async function revokeGrantsWhere(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly where: SQL;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<void> {
  const rows = await selectGrants(tx).where(
    and(eq(pluginGrants.workspaceId, input.workspaceId), input.where),
  );
  if (rows.length === 0) {
    return;
  }
  const installs = await tx
    .select({ key: pluginInstalls.key, boardProjectId: pluginInstalls.boardProjectId })
    .from(pluginInstalls)
    .where(
      and(
        eq(pluginInstalls.workspaceId, input.workspaceId),
        inArray(pluginInstalls.key, [...new Set(rows.map((row) => row.pluginKey))]),
      ),
    );
  const boardOf = new Map(installs.map((install) => [install.key, install.boardProjectId]));
  await tx.delete(pluginGrants).where(
    inArray(
      pluginGrants.id,
      rows.map((row) => row.id),
    ),
  );
  for (const row of rows) {
    const grant = toGrant(row);
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: boardOf.get(grant.pluginKey) ?? undefined,
      kind: "plugin.revoked",
      actor: input.actor,
      plugin: grant.pluginKey,
      data: revokedData(grant),
      now: input.now,
    });
  }
}

/**
 * The roles granted to a person in a plugin: to them, to everyone, or to the members of a project
 * they are in, decided as membership is everywhere (auth/policy.ts).
 */
export async function grantedRoles(
  database: Database,
  workspaceId: string,
  key: string,
  person: PersonRecord,
): Promise<string[]> {
  const rows = await drizzleOf(database)
    .selectDistinct({ role: pluginGrants.role })
    .from(pluginGrants)
    .where(
      and(
        eq(pluginGrants.workspaceId, workspaceId),
        eq(pluginGrants.pluginKey, key),
        or(
          eq(pluginGrants.personId, person.id),
          eq(pluginGrants.everyone, true),
          sql`exists (select 1 from ${projects} where ${projects.id} = ${pluginGrants.projectId} and ${memberOfProject(person.id)})`,
          sql`exists (select 1 from ${teamMembers} where ${teamMembers.teamId} = ${pluginGrants.teamId} and ${teamMembers.personId} = ${person.id})`,
        ),
      ),
    );
  return rows.map((row) => row.role).sort();
}

/**
 * The roles granted to a person in a plugin apart from what every member is granted (ADR-0185):
 * to them by name, to a team they are in, or to the members of a private project that lists
 * them. A grant to everyone, and one to a project open to the workspace, which has everyone in
 * it, are every member's and say nothing of this person.
 */
export async function rolesGrantedApart(
  database: Database,
  workspaceId: string,
  key: string,
  person: PersonRecord,
): Promise<string[]> {
  const rows = await drizzleOf(database)
    .selectDistinct({ role: pluginGrants.role })
    .from(pluginGrants)
    .where(
      and(
        eq(pluginGrants.workspaceId, workspaceId),
        eq(pluginGrants.pluginKey, key),
        or(
          eq(pluginGrants.personId, person.id),
          sql`exists (select 1 from ${projects} where ${projects.id} = ${pluginGrants.projectId} and ${listedInPrivateProject(person.id)})`,
          sql`exists (select 1 from ${teamMembers} where ${teamMembers.teamId} = ${pluginGrants.teamId} and ${teamMembers.personId} = ${person.id})`,
        ),
      ),
    );
  return rows.map((row) => row.role).sort();
}

/**
 * On a `plugin_grants` row beside a `people` row: whether the role went to the person, by name,
 * with everyone, or as a member of a project or a team, decided as membership is everywhere
 * (auth/policy.ts).
 */
const grantReaches = () =>
  sql`(${pluginGrants.personId} = ${people.id} or ${pluginGrants.everyone} or exists (select 1 from ${projects} where ${projects.id} = ${pluginGrants.projectId} and ${memberOfProject(people.id)}) or exists (select 1 from ${teamMembers} where ${teamMembers.teamId} = ${pluginGrants.teamId} and ${teamMembers.personId} = ${people.id}))`;

/**
 * The people a role of a plugin was granted to, or any role where none is named (`grantReaches`).
 * An administrator's holding every role is no grant.
 */
export async function peopleGranted(
  database: Database,
  workspaceId: string,
  key: string,
  role?: string,
): Promise<ReadonlySet<string>> {
  const ofRole = role === undefined ? sql`true` : sql`${pluginGrants.role} = ${role}`;
  const rows = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        sql`exists (select 1 from ${pluginGrants} where ${pluginGrants.workspaceId} = ${workspaceId} and ${pluginGrants.pluginKey} = ${key} and ${ofRole} and ${grantReaches()})`,
      ),
    );
  return new Set(rows.map((row) => row.id));
}

/**
 * The roles of a plugin granted to each of the people, by their id; nobody without one is among
 * them. The grants to people by name are read apart: each of the others is looked at for everyone,
 * and as many of these as there are people would be as many looks as the square of that.
 */
export async function rolesGrantedByPerson(
  database: Database,
  workspaceId: string,
  key: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const handle = drizzleOf(database);
  const ofPlugin = and(eq(pluginGrants.workspaceId, workspaceId), eq(pluginGrants.pluginKey, key));
  const granted = { id: people.id, role: pluginGrants.role };
  const read = await Promise.all([
    handle
      .select(granted)
      .from(pluginGrants)
      .innerJoin(people, eq(people.id, pluginGrants.personId))
      .where(and(ofPlugin, eq(people.workspaceId, workspaceId))),
    handle
      .selectDistinct(granted)
      .from(pluginGrants)
      .innerJoin(people, and(eq(people.workspaceId, workspaceId), grantReaches()))
      .where(and(ofPlugin, isNull(pluginGrants.personId))),
  ]);
  const roles = new Map<string, Set<string>>();
  for (const { id, role } of read.flat()) {
    roles.set(id, (roles.get(id) ?? new Set()).add(role));
  }
  return new Map([...roles].map(([id, held]) => [id, [...held]]));
}

/**
 * The roles a plugin was granted in another plugin (ADR-0072): those given to it by key. A grant
 * to everyone is every member's and not a plugin's; the callee's default role is added by the
 * registry, as for a member.
 */
export async function rolesGrantedToPlugin(
  database: Database,
  workspaceId: string,
  key: string,
  grantee: string,
): Promise<string[]> {
  const rows = await drizzleOf(database)
    .selectDistinct({ role: pluginGrants.role })
    .from(pluginGrants)
    .where(
      and(
        eq(pluginGrants.workspaceId, workspaceId),
        eq(pluginGrants.pluginKey, key),
        eq(pluginGrants.granteePluginKey, grantee),
      ),
    );
  return rows.map((row) => row.role).sort();
}

/** Every role a plugin holds in other plugins by a grant to it, for `ctx.plugin.grants`. */
export async function grantsHeldByPlugin(
  database: Database,
  workspaceId: string,
  grantee: string,
): Promise<{ readonly plugin: string; readonly role: string }[]> {
  return drizzleOf(database)
    .select({ plugin: pluginGrants.pluginKey, role: pluginGrants.role })
    .from(pluginGrants)
    .where(
      and(eq(pluginGrants.workspaceId, workspaceId), eq(pluginGrants.granteePluginKey, grantee)),
    )
    .orderBy(asc(pluginGrants.pluginKey), asc(pluginGrants.role));
}

/**
 * Sets a secret, sealed by the caller, in place of what was there: an administrator's, or one
 * the console sealed from an answer a plugin received (ADR-0070), with the host it came from as
 * its source and its expiry where the answer said one. Tells the board which setting and from
 * where, never its value.
 */
export async function setSecret(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly name: string;
    readonly sealed: string;
    readonly actor: Actor;
    readonly now: Date;
    readonly boardProjectId: string | undefined;
    readonly expiresAt?: Date | undefined;
    /** `administrator` when left out. */
    readonly source?: string | undefined;
  },
): Promise<void> {
  const source = input.source ?? "administrator";
  await drizzleOf(database).transaction(async (tx) => {
    await tx
      .insert(pluginSecrets)
      .values({
        workspaceId: input.workspaceId,
        pluginKey: input.key,
        name: input.name,
        sealed: input.sealed,
        setAt: input.now,
        setBy: input.actor.id,
        expiresAt: input.expiresAt ?? null,
        source,
      })
      .onConflictDoUpdate({
        target: [pluginSecrets.workspaceId, pluginSecrets.pluginKey, pluginSecrets.name],
        set: {
          sealed: input.sealed,
          setAt: input.now,
          setBy: input.actor.id,
          expiresAt: input.expiresAt ?? null,
          source,
        },
      });
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.configured",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, fields: [input.name], source },
      now: input.now,
    });
  });
}

export async function removeSecret(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly name: string;
    readonly actor: Actor;
    readonly now: Date;
    readonly boardProjectId: string | undefined;
  },
): Promise<boolean> {
  return drizzleOf(database).transaction(async (tx) => {
    const removed = await tx
      .delete(pluginSecrets)
      .where(
        and(
          eq(pluginSecrets.workspaceId, input.workspaceId),
          eq(pluginSecrets.pluginKey, input.key),
          eq(pluginSecrets.name, input.name),
        ),
      )
      .returning({ name: pluginSecrets.name });
    if (removed.length === 0) {
      return false;
    }
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.configured",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, fields: [input.name] },
      now: input.now,
    });
    return true;
  });
}

/** The sealed secret with how it stands, for the console to open where the plugin names it; never for the plugin. */
export async function readSecret(
  database: Database,
  workspaceId: string,
  key: string,
  name: string,
): Promise<PluginSecretRow | undefined> {
  const [row] = await drizzleOf(database)
    .select({
      name: pluginSecrets.name,
      sealed: pluginSecrets.sealed,
      setAt: pluginSecrets.setAt,
      expiresAt: pluginSecrets.expiresAt,
      source: pluginSecrets.source,
    })
    .from(pluginSecrets)
    .where(
      and(
        eq(pluginSecrets.workspaceId, workspaceId),
        eq(pluginSecrets.pluginKey, key),
        eq(pluginSecrets.name, name),
      ),
    )
    .limit(1);
  return row === undefined ? undefined : { ...row, expiresAt: row.expiresAt ?? undefined };
}

/**
 * Removes what the console keeps of a plugin beside its records: the grants, the secrets and the
 * install, in one transaction with the event, which goes to the board project the install had.
 */
export async function purgeInstall(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly boardProjectId: string | undefined;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await holdMessengerAccounts(tx, input.workspaceId);
    await lockWorkspace(tx, input.workspaceId);
    await tx
      .delete(pluginGrants)
      .where(
        and(eq(pluginGrants.workspaceId, input.workspaceId), eq(pluginGrants.pluginKey, input.key)),
      );
    // The roles the plugin held in other plugins (ADR-0072) go too, said on their boards, so that
    // a package installed later under the same key holds nothing it was not granted.
    await revokeGrantsWhere(tx, {
      workspaceId: input.workspaceId,
      where: eq(pluginGrants.granteePluginKey, input.key),
      actor: input.actor,
      now: input.now,
    });
    await tx
      .delete(pluginSecrets)
      .where(
        and(
          eq(pluginSecrets.workspaceId, input.workspaceId),
          eq(pluginSecrets.pluginKey, input.key),
        ),
      );
    await tx
      .delete(pluginKeyedSecrets)
      .where(
        and(
          eq(pluginKeyedSecrets.workspaceId, input.workspaceId),
          eq(pluginKeyedSecrets.pluginKey, input.key),
        ),
      );
    // And whose accounts at a messenger it said they are (ADR-0164).
    await forgetMessengerAccounts(tx, { workspaceId: input.workspaceId, plugin: input.key });
    // And how its members stand to its notices (ADR-0337).
    await forgetNotices(tx, { workspaceId: input.workspaceId, plugin: input.key });
    await tx
      .delete(pluginInstalls)
      .where(
        and(eq(pluginInstalls.workspaceId, input.workspaceId), eq(pluginInstalls.key, input.key)),
      );
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.purged",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key },
      now: input.now,
    });
  });
}

/** Which secrets are set, when, from where and until when: what the pages may show of them. */
export async function listSecrets(
  database: Database,
  workspaceId: string,
  key: string,
): Promise<PluginSecretSummary[]> {
  const rows = await drizzleOf(database)
    .select({
      name: pluginSecrets.name,
      setAt: pluginSecrets.setAt,
      expiresAt: pluginSecrets.expiresAt,
      source: pluginSecrets.source,
    })
    .from(pluginSecrets)
    .where(and(eq(pluginSecrets.workspaceId, workspaceId), eq(pluginSecrets.pluginKey, key)))
    .orderBy(asc(pluginSecrets.name));
  return rows.map((row) => ({ ...row, expiresAt: row.expiresAt ?? undefined }));
}

/** The lock under which a keyed secret's keys are counted and one is added, so that two seals at once keep its bound. */
async function lockKeyedSecret(
  tx: Transaction,
  workspaceId: string,
  key: string,
  name: string,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`plugin-keyed-secret:${workspaceId}:${key}:${name}`}))`,
  );
}

/**
 * Sets the value of a keyed secret under one key (ADR-0111), sealed by the caller, in place of
 * what the key held: an administrator's, or one sealed from an answer a plugin received, with its
 * host as its source. A key the secret does not keep yet is added only below `max`: answers
 * `false`, and changes nothing, where the secret keeps as many already. Tells the board which
 * setting, under which key and from where, never its value.
 */
export async function setKeyedSecret(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly name: string;
    /** The key the value is kept under. */
    readonly under: string;
    readonly max: number;
    readonly sealed: string;
    readonly actor: Actor;
    readonly now: Date;
    readonly boardProjectId: string | undefined;
    readonly expiresAt?: Date | undefined;
    /** `administrator` when left out. */
    readonly source?: string | undefined;
  },
): Promise<boolean> {
  const source = input.source ?? "administrator";
  return drizzleOf(database).transaction(async (tx) => {
    await lockKeyedSecret(tx, input.workspaceId, input.key, input.name);
    const kept = await tx
      .select({ key: pluginKeyedSecrets.key })
      .from(pluginKeyedSecrets)
      .where(
        and(
          eq(pluginKeyedSecrets.workspaceId, input.workspaceId),
          eq(pluginKeyedSecrets.pluginKey, input.key),
          eq(pluginKeyedSecrets.name, input.name),
        ),
      );
    if (!kept.some((row) => row.key === input.under) && kept.length >= input.max) {
      return false;
    }
    await tx
      .insert(pluginKeyedSecrets)
      .values({
        workspaceId: input.workspaceId,
        pluginKey: input.key,
        name: input.name,
        key: input.under,
        sealed: input.sealed,
        setAt: input.now,
        setBy: input.actor.id,
        expiresAt: input.expiresAt ?? null,
        source,
      })
      .onConflictDoUpdate({
        target: [
          pluginKeyedSecrets.workspaceId,
          pluginKeyedSecrets.pluginKey,
          pluginKeyedSecrets.name,
          pluginKeyedSecrets.key,
        ],
        set: {
          sealed: input.sealed,
          setAt: input.now,
          setBy: input.actor.id,
          expiresAt: input.expiresAt ?? null,
          source,
        },
      });
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.configured",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, fields: [input.name], under: input.under, source },
      now: input.now,
    });
    return true;
  });
}

/** Removes the value of a keyed secret under one key; answers whether there was one, and tells the board where there was. */
export async function removeKeyedSecret(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly name: string;
    readonly under: string;
    readonly actor: Actor;
    readonly now: Date;
    readonly boardProjectId: string | undefined;
  },
): Promise<boolean> {
  return drizzleOf(database).transaction(async (tx) => {
    const removed = await tx
      .delete(pluginKeyedSecrets)
      .where(
        and(
          eq(pluginKeyedSecrets.workspaceId, input.workspaceId),
          eq(pluginKeyedSecrets.pluginKey, input.key),
          eq(pluginKeyedSecrets.name, input.name),
          eq(pluginKeyedSecrets.key, input.under),
        ),
      )
      .returning({ key: pluginKeyedSecrets.key });
    if (removed.length === 0) {
      return false;
    }
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.configured",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, fields: [input.name], under: input.under },
      now: input.now,
    });
    return true;
  });
}

/**
 * Moves the value a secret setting kept from before it was keyed under one key (ADR-0111), in
 * place of what the key held, in one transaction with the event: the value goes as it was sealed,
 * with when, by whom and from where it was set, and is never opened. Answers `moved`, `none`
 * where there was none, or `too_many`, nothing moved, where the key is new and the secret keeps
 * `max` keys already.
 */
export async function moveSecretUnderKey(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly key: string;
    readonly name: string;
    readonly under: string;
    readonly max: number;
    readonly actor: Actor;
    readonly now: Date;
    readonly boardProjectId: string | undefined;
  },
): Promise<"moved" | "none" | "too_many"> {
  return drizzleOf(database).transaction(async (tx) => {
    await lockKeyedSecret(tx, input.workspaceId, input.key, input.name);
    const kept = await tx
      .select({ key: pluginKeyedSecrets.key })
      .from(pluginKeyedSecrets)
      .where(
        and(
          eq(pluginKeyedSecrets.workspaceId, input.workspaceId),
          eq(pluginKeyedSecrets.pluginKey, input.key),
          eq(pluginKeyedSecrets.name, input.name),
        ),
      );
    const theOneValue = and(
      eq(pluginSecrets.workspaceId, input.workspaceId),
      eq(pluginSecrets.pluginKey, input.key),
      eq(pluginSecrets.name, input.name),
    );
    if (!kept.some((row) => row.key === input.under) && kept.length >= input.max) {
      // The value stays where it was, unmoved and unread.
      const [waiting] = await tx
        .select({ name: pluginSecrets.name })
        .from(pluginSecrets)
        .where(theOneValue)
        .limit(1);
      return waiting === undefined ? "none" : "too_many";
    }
    const [moved] = await tx.delete(pluginSecrets).where(theOneValue).returning({
      sealed: pluginSecrets.sealed,
      setAt: pluginSecrets.setAt,
      setBy: pluginSecrets.setBy,
      expiresAt: pluginSecrets.expiresAt,
      source: pluginSecrets.source,
    });
    if (moved === undefined) {
      return "none";
    }
    await tx
      .insert(pluginKeyedSecrets)
      .values({
        workspaceId: input.workspaceId,
        pluginKey: input.key,
        name: input.name,
        key: input.under,
        ...moved,
      })
      .onConflictDoUpdate({
        target: [
          pluginKeyedSecrets.workspaceId,
          pluginKeyedSecrets.pluginKey,
          pluginKeyedSecrets.name,
          pluginKeyedSecrets.key,
        ],
        set: moved,
      });
    await recordEvent(tx, {
      workspaceId: input.workspaceId,
      projectId: input.boardProjectId,
      kind: "plugin.configured",
      actor: input.actor,
      plugin: input.key,
      data: { key: input.key, fields: [input.name], under: input.under },
      now: input.now,
    });
    return "moved";
  });
}

/** The value of a keyed secret under one key, sealed, with how it stands, for the console to open where the plugin names it; never for the plugin. */
export async function readKeyedSecret(
  database: Database,
  workspaceId: string,
  key: string,
  name: string,
  under: string,
): Promise<PluginKeyedSecretRow | undefined> {
  const [row] = await drizzleOf(database)
    .select({
      name: pluginKeyedSecrets.name,
      key: pluginKeyedSecrets.key,
      sealed: pluginKeyedSecrets.sealed,
      setAt: pluginKeyedSecrets.setAt,
      expiresAt: pluginKeyedSecrets.expiresAt,
      source: pluginKeyedSecrets.source,
    })
    .from(pluginKeyedSecrets)
    .where(
      and(
        eq(pluginKeyedSecrets.workspaceId, workspaceId),
        eq(pluginKeyedSecrets.pluginKey, key),
        eq(pluginKeyedSecrets.name, name),
        eq(pluginKeyedSecrets.key, under),
      ),
    )
    .limit(1);
  return row === undefined ? undefined : { ...row, expiresAt: row.expiresAt ?? undefined };
}

/** The keys a plugin's keyed secrets keep a value under, by setting and key: what the pages and `keys` may say of them, never a value. */
export async function listKeyedSecrets(
  database: Database,
  workspaceId: string,
  key: string,
  name?: string,
): Promise<PluginKeyedSecretSummary[]> {
  const rows = await drizzleOf(database)
    .select({
      name: pluginKeyedSecrets.name,
      key: pluginKeyedSecrets.key,
      setAt: pluginKeyedSecrets.setAt,
      expiresAt: pluginKeyedSecrets.expiresAt,
      source: pluginKeyedSecrets.source,
    })
    .from(pluginKeyedSecrets)
    .where(
      and(
        eq(pluginKeyedSecrets.workspaceId, workspaceId),
        eq(pluginKeyedSecrets.pluginKey, key),
        ...(name === undefined ? [] : [eq(pluginKeyedSecrets.name, name)]),
      ),
    )
    .orderBy(asc(pluginKeyedSecrets.name), asc(pluginKeyedSecrets.key));
  return rows.map((row) => ({ ...row, expiresAt: row.expiresAt ?? undefined }));
}
