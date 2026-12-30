import {
  DEFAULT_PACK_ROUND,
  messengersOf,
  type PeopleVisibility,
  type RestWorkspaceServices,
  serviceAsKept,
  servicesAnswerOf,
  type WeekStart,
  WORKSPACE_LINES,
} from "@skillcdn/console/api";
import { and, eq, sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { people, workspaces } from "../schema.js";
import { seedCategories } from "./categories.js";
import { type Actor, recordEvent } from "./events.js";

/** The one board of this deployment, until a second workspace is needed. */
export const DEFAULT_WORKSPACE_KEY = "default";

export interface WorkspaceRecord {
  readonly id: string;
  readonly name: string;
}

/**
 * What an administrator keeps on the Settings page (ADR-0035), as the row has it: read on every
 * request that depends on it, never kept, so that a change holds from the next request on.
 */
export interface WorkspaceSettings {
  /** Who sees whom on the People page: everyone, or those one shares a project with. */
  readonly peopleVisibility: PeopleVisibility;
  /** The day the calendars begin a week on: as the language has it, Monday or Sunday. */
  readonly weekStart: WeekStart;
  /** The workspace's time zone, an IANA name, which the command prints moments in; null for none. */
  readonly timeZone: string | null;
  /**
   * The workspace's language (ADR-0081), for whoever has no language of their own: the pages',
   * where the browser asks for none the console speaks, and the plugins' calls'; null for none.
   */
  readonly language: string | null;
  /**
   * When the SkillCDN token the organization's pack is read with was set (ADR-0036); null for
   * none. The token itself is {@link readWorkspacePackToken}'s to read, where it is needed.
   */
  readonly packTokenSetAt: Date | null;
  /** The organization's short name and its domain (ADR-0089); null each for none. */
  readonly handle: string | null;
  readonly domain: string | null;
  /**
   * The services its agents work with, as the console answers them (ADR-0089, ADR-0324): a kind
   * and a few short parameters each, the one it signs in through, its git host and its
   * messengers, always as a list here, with the first of them as `messenger` too.
   */
  readonly services: RestWorkspaceServices;
  /**
   * Who keeps the organization's skills (ADR-0178), by their id, null for nobody; and the hour
   * of the keeper's round, `HH:MM` in the workspace's time zone, null for no round.
   */
  readonly packKeeperId: string | null;
  readonly packRoundAt: string | null;
  /**
   * What the workspace says to whoever is not in, null each for none: a line for whoever cannot
   * sign in and the address it leads to (ADR-0346), and whom to ask about what the console
   * keeps with the address of the installation's own policy (ADR-0347).
   */
  readonly signInNote: string | null;
  readonly signInLink: string | null;
  readonly contact: string | null;
  readonly policyLink: string | null;
}

/** What a workspace is set to until an administrator says otherwise. */
export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  peopleVisibility: "everyone",
  weekStart: "auto",
  timeZone: null,
  language: null,
  packTokenSetAt: null,
  handle: null,
  domain: null,
  services: { messengers: [] },
  packKeeperId: null,
  packRoundAt: DEFAULT_PACK_ROUND,
  signInNote: null,
  signInLink: null,
  contact: null,
  policyLink: null,
};

/** The settings an administrator changes on the form; the token has routes of its own. */
const PATCHABLE = [
  "peopleVisibility",
  "weekStart",
  "timeZone",
  "language",
  "handle",
  "domain",
  "packKeeperId",
  "packRoundAt",
  "signInNote",
  "signInLink",
  "contact",
  "policyLink",
] as const;
export type WorkspaceSettingsPatch = Partial<
  Pick<WorkspaceSettings, (typeof PATCHABLE)[number]>
> & {
  /**
   * The services named anew: `identity` and `git` by role, one left out stays and null takes
   * one away; `messengers` the list of them anew (ADR-0324), left out for the list as it is.
   */
  readonly services?:
    | {
        readonly identity?: Service | null | undefined;
        readonly git?: Service | null | undefined;
        readonly messengers?: readonly Service[] | undefined;
      }
    | undefined;
};

/** A service as it is kept: its kind and a few short parameters. */
type Service = Readonly<Record<string, string>>;

const settingsColumns = {
  peopleVisibility: workspaces.peopleVisibility,
  weekStart: workspaces.weekStart,
  timeZone: workspaces.timeZone,
  language: workspaces.language,
  packTokenSetAt: workspaces.packTokenSetAt,
  handle: workspaces.handle,
  domain: workspaces.domain,
  services: workspaces.services,
  packKeeperId: workspaces.packKeeperId,
  packRoundAt: workspaces.packRoundAt,
  signInNote: workspaces.signInNote,
  signInLink: workspaces.signInLink,
  contact: workspaces.contact,
  policyLink: workspaces.policyLink,
};

/** The same parameters under the same names, whatever order they were written in. */
const sameService = (a: Service | undefined, b: Service | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([name, value]) => b[name] === value));

/** The same messengers in the same order. */
const sameMessengers = (a: readonly Service[], b: readonly Service[]): boolean =>
  a.length === b.length && a.every((one, index) => sameService(one, b[index]));

/**
 * A row's settings as the rest of the console reads them: the services in the shape they are
 * answered in, whichever shape the row was written in. Its messengers are read by the one rule
 * an answer's are (`messengersOf` in the package, ADR-0324): the list where its first reads as
 * the `messenger` beside it, and otherwise the one `messenger` names, or none, since a console
 * of before the list wrote onto such a row. It is written as a list the next time an
 * administrator changes a service. Each service is read as its kind takes it
 * (`serviceAsKept`): a row may hold, under a kind the console learned since, what was named
 * while that kind was any word.
 */
const settingsOf = (
  row: Omit<WorkspaceSettings, "services"> & {
    readonly services: (typeof workspaces.$inferSelect)["services"];
  },
): WorkspaceSettings => ({
  ...row,
  services: servicesAnswerOf({
    identity:
      row.services.identity === undefined ? undefined : serviceAsKept(row.services.identity),
    git: row.services.git === undefined ? undefined : serviceAsKept(row.services.git),
    messengers: messengersOf(row.services).map(serviceAsKept),
  }),
});

/** The SkillCDN token the organization's pack is read with (ADR-0036), sealed, and when it was set. */
export interface WorkspacePackToken {
  readonly sealed: string;
  readonly setAt: Date;
}

/** The token as the row holds it, for a read of the organization's pack; nothing where none is held. */
export async function readWorkspacePackToken(
  database: Database,
  workspaceId: string,
): Promise<WorkspacePackToken | undefined> {
  const [row] = await drizzleOf(database)
    .select({ sealed: workspaces.packToken, setAt: workspaces.packTokenSetAt })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return row?.sealed != null && row.setAt != null
    ? { sealed: row.sealed, setAt: row.setAt }
    : undefined;
}

/**
 * Keeps the token, sealed, or takes it away with nothing, and tells the board which field
 * changed and never the token; taking away what is not there writes nothing. Answers the
 * settings as they stand.
 */
export async function setWorkspacePackToken(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    /** The token, sealed with the console's secret; nothing to take it away. */
    readonly sealed: string | undefined;
    readonly now: Date;
  },
): Promise<WorkspaceSettings> {
  const { workspaceId, actor, sealed, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [current] = await tx
      .select(settingsColumns)
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    if (current === undefined) {
      throw new Error("the workspace was not found");
    }
    if (current.packTokenSetAt === null && sealed === undefined) {
      return settingsOf(current);
    }
    const setAt = sealed === undefined ? null : now;
    await tx
      .update(workspaces)
      .set({ packToken: sealed ?? null, packTokenSetAt: setAt, updatedAt: now })
      .where(eq(workspaces.id, workspaceId));
    await recordEvent(tx, {
      workspaceId,
      kind: "workspace.updated",
      actor,
      data: { fields: ["packToken"] },
      now,
    });
    return settingsOf({ ...current, packTokenSetAt: setAt });
  });
}

/**
 * The workspace the deployment runs, made at boot by whichever role comes first and renamed by
 * configuration since. Several replicas starting together all upsert the same row. A workspace
 * made here starts with its categories (ADR-0019); the ones the migration found were seeded then.
 * A role that is configured with no name, as `migrate` is, says `rename: false`: the workspace
 * that is there keeps the name it has, and only one made here takes the name given. One that is
 * there and called so already is read and not written.
 */
export async function ensureWorkspace(
  database: Database,
  workspace: {
    readonly name: string;
    readonly now: Date;
    readonly rename?: boolean | undefined;
  },
): Promise<WorkspaceRecord> {
  const handle = drizzleOf(database);
  const [there] = await handle
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.key, DEFAULT_WORKSPACE_KEY))
    .limit(1);
  if (there !== undefined && (workspace.rename === false || there.name === workspace.name)) {
    return there;
  }
  const [row] = await handle
    .insert(workspaces)
    .values({ key: DEFAULT_WORKSPACE_KEY, name: workspace.name, updatedAt: workspace.now })
    .onConflictDoUpdate({
      target: [workspaces.key],
      // An update that changes nothing still answers the row, which doing nothing would not.
      set:
        workspace.rename === false
          ? { key: DEFAULT_WORKSPACE_KEY }
          : { name: workspace.name, updatedAt: workspace.now },
    })
    .returning({
      id: workspaces.id,
      name: workspaces.name,
      // A row an upsert inserted has no transaction that ever updated it.
      inserted: sql<boolean>`(xmax = 0)`,
    });
  if (row === undefined) {
    throw new Error("workspace upsert returned no row");
  }
  if (row.inserted) {
    await seedCategories(handle, row.id, workspace.now);
  }
  return { id: row.id, name: row.name };
}

/** When the organization at the git host was last read whole, or nothing (ADR-0022). */
export async function membersSyncedAt(
  database: Database,
  workspaceId: string,
): Promise<Date | undefined> {
  const [row] = await drizzleOf(database)
    .select({ syncedAt: workspaces.membersSyncedAt })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return row?.syncedAt ?? undefined;
}

/** The settings as the row has them now; the defaults for a row that is not there, which a person signed in never meets. */
export async function readWorkspaceSettings(
  database: Database,
  workspaceId: string,
): Promise<WorkspaceSettings> {
  const [row] = await drizzleOf(database)
    .select(settingsColumns)
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return row === undefined ? DEFAULT_WORKSPACE_SETTINGS : settingsOf(row);
}

/**
 * Changes the settings an administrator keeps, and tells the board which; what is already so
 * writes nothing.
 */
export async function updateWorkspaceSettings(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly patch: WorkspaceSettingsPatch;
    readonly now: Date;
  },
): Promise<WorkspaceSettings> {
  const { workspaceId, actor, patch, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .select(settingsColumns)
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    if (row === undefined) {
      throw new Error("the workspace was not found");
    }
    const current = settingsOf(row);
    const named = patch.services ?? {};
    const identity = named.identity === undefined ? current.services.identity : named.identity;
    const git = named.git === undefined ? current.services.git : named.git;
    const next: WorkspaceSettings = {
      peopleVisibility: patch.peopleVisibility ?? current.peopleVisibility,
      weekStart: patch.weekStart ?? current.weekStart,
      timeZone: patch.timeZone === undefined ? current.timeZone : patch.timeZone,
      language: patch.language === undefined ? current.language : patch.language,
      packTokenSetAt: current.packTokenSetAt,
      handle: patch.handle === undefined ? current.handle : patch.handle,
      domain: patch.domain === undefined ? current.domain : patch.domain,
      packKeeperId: patch.packKeeperId === undefined ? current.packKeeperId : patch.packKeeperId,
      packRoundAt: patch.packRoundAt === undefined ? current.packRoundAt : patch.packRoundAt,
      signInNote: patch.signInNote === undefined ? current.signInNote : patch.signInNote,
      signInLink: patch.signInLink === undefined ? current.signInLink : patch.signInLink,
      contact: patch.contact === undefined ? current.contact : patch.contact,
      policyLink: patch.policyLink === undefined ? current.policyLink : patch.policyLink,
      services: servicesAnswerOf({
        identity: identity ?? undefined,
        git: git ?? undefined,
        messengers: named.messengers ?? messengersOf(current.services),
      }),
    };
    const fields: string[] = [
      ...PATCHABLE.filter((field) => next[field] !== current[field]),
      // A service that changed is said by its role, `services.git`, and the messengers, whose
      // list changed, by theirs.
      ...(
        [
          ["git", sameService(current.services.git, next.services.git)],
          ["identity", sameService(current.services.identity, next.services.identity)],
          [
            "messenger",
            sameMessengers(messengersOf(current.services), messengersOf(next.services)),
          ],
        ] as const
      )
        .filter(([, same]) => !same)
        .map(([role]) => `services.${role}`),
    ];
    if (fields.length === 0) {
      return next;
    }
    await tx
      .update(workspaces)
      .set({
        peopleVisibility: next.peopleVisibility,
        weekStart: next.weekStart,
        timeZone: next.timeZone,
        language: next.language,
        handle: next.handle,
        domain: next.domain,
        // The services are written where one of them changed, and left as the row has them
        // otherwise. Written, they are as they are answered: the list, and its first beside it
        // as `messenger`, which is all a console of before the list reads of them. A release
        // takes away nothing the one before it reads, so that going back loses no messenger
        // that one knew; `apps/console/README.md` says when the key may go.
        ...(fields.some((field) => field.startsWith("services."))
          ? { services: next.services }
          : {}),
        packKeeperId: next.packKeeperId,
        packRoundAt: next.packRoundAt,
        signInNote: next.signInNote,
        signInLink: next.signInLink,
        contact: next.contact,
        policyLink: next.policyLink,
        updatedAt: now,
      })
      .where(eq(workspaces.id, workspaceId));
    // A line that named somebody who was erased, and was written anew, is no longer among what
    // their erasure answers as left (ADR-0352).
    for (const line of WORKSPACE_LINES.filter((one) => fields.includes(one))) {
      const without = sql`array_remove(${people.erasedLinesLeft}, ${line}::text)`;
      await tx
        .update(people)
        .set({ erasedLinesLeft: sql`nullif(${without}, '{}')` })
        .where(
          and(
            eq(people.workspaceId, workspaceId),
            sql`${people.erasedLinesLeft} @> array[${line}]::text[]`,
          ),
        );
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "workspace.updated",
      actor,
      data: { fields },
      now,
    });
    return next;
  });
}
