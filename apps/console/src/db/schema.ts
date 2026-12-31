import {
  AGENT_MOVES,
  AGENT_STATES,
  type AgentMoveTo,
  type AgentSettings,
  ARTIFACT_KINDS,
  CATEGORY_COLORS,
  type ChosenNotifications,
  COLOR_NAMES,
  CONNECT_AS,
  type CommentMention,
  DEFAULT_PACK_ROUND,
  GOAL_STATES,
  HOSTED_DRIVERS,
  LINK_SOURCES,
  LINK_STATES,
  type LinkProblem,
  MEMBERSHIP_SOURCES,
  NOTIFICATION_KINDS,
  PACK_NOTE_STATES,
  PEOPLE_VISIBILITIES,
  PERSON_KINDS,
  PERSON_ROLES,
  PERSON_STATUSES,
  PROJECT_ROLES,
  PROJECT_VISIBILITIES,
  PROVIDER_KEYS,
  type RestAvatarParts,
  type RestDecisionOption,
  type RestEventData,
  type RestHome,
  type RestRhythm,
  type RestTaskLink,
  RUN_STATUSES,
  type RunnerLeftState,
  SECRET_ACCESSES,
  SECRET_OFFER_STATES,
  SESSION_ENDS,
  SESSION_KINDS,
  SIGN_IN_ENDS,
  SIGN_IN_FORMS,
  SIGNAL_KINDS,
  SIGNAL_SOURCES,
  TASK_FOLLOW_STATES,
  TASK_PRIORITIES,
  TASK_STATES,
  type ToolCallsSaid,
  TRANSCRIPT_KINDS,
  WEEK_STARTS,
  WRITER_HOWS,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { PluginEnd } from "../plugins/ended.js";
import type { SessionWork } from "../transcript-work.js";

/**
 * What a session is made for where nobody signs in to it: the console's own runner of an agent
 * account (ADR-0390), or an environment an agent account's product works in.
 */
export const SESSIONS_MADE_FOR = ["runner", "environment"] as const;
export type SessionMadeFor = (typeof SESSIONS_MADE_FOR)[number];

// One file on purpose: drizzle-kit reads it directly. The data model is documented in the
// workspace's README.md; the vocabulary the constraints are made of is the package's.

const id = () => uuid().primaryKey().default(sql`uuidv7()`);
const instant = () => timestamp({ withTimezone: true, mode: "date" });
const createdAt = () => instant().notNull().defaultNow();
const updatedAt = () => instant().notNull().defaultNow();
/** Bytes as they are: the driver hands a `Buffer` in and out. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
/** The database's own text-search vector, which it fills in itself from the columns it is made of. */
const tsvector = customType<{ data: string; driverData: string }>({ dataType: () => "tsvector" });

/** `'a', 'b'`: a list of constants for a check constraint. They are the package's, never input. */
const literals = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

/**
 * An organization's board. A database holds one, found by its key: a deployment of several
 * workspaces has a database for each (ADR-0363). Every row that belongs to a board names it.
 */
export const workspaces = pgTable(
  "workspaces",
  {
    id: id(),
    key: text().notNull(),
    name: text().notNull(),
    /**
     * The name last taken from the configuration (`WORKSPACE_NAME`), kept since an administrator
     * first changed something: where `name` is another, it stands until the configuration says
     * something else than this. Null where `name` is the configuration's, and where a deployment
     * of several workspaces keeps it in the control database.
     */
    configuredName: text(),
    /**
     * Tasks were numbered per workspace until projects came (ADR-0008); the number is the
     * project's now, and nothing reads or writes this one. It is still named here, so a release
     * that drops it comes in two steps, as the rollout contract asks (expand, then contract): the
     * column out of this schema first, and the migration that drops it in the release after,
     * so that the image before still starts on the database the new one left.
     */
    nextTaskNumber: integer().notNull().default(1),
    /** When the organization at the git host was last read whole (ADR-0022); null until it is. */
    membersSyncedAt: instant(),
    /** Who sees whom on the People page (ADR-0035): everyone, or those one shares a project with. */
    peopleVisibility: text({ enum: PEOPLE_VISIBILITIES }).notNull().default("everyone"),
    /** The day the calendars begin a week on (ADR-0035): as the language has it, Monday or Sunday. */
    weekStart: text({ enum: WEEK_STARTS }).notNull().default("auto"),
    /** The workspace's time zone, an IANA name the command prints moments in; null for none. */
    timeZone: text(),
    /**
     * The workspace's language (ADR-0081), the tag of one the console speaks, for whoever has no
     * language of their own; null for none, English then.
     */
    language: text(),
    /**
     * The SkillCDN token the organization's pack is read with (ADR-0036), sealed with the
     * console's secret, and when it was set; null for none. A project that names no address and
     * holds no token of its own reads with it.
     */
    packToken: text(),
    packTokenSetAt: instant(),
    /**
     * The organization's short name and its mail and web domain (ADR-0089), from which a name at
     * a service is put together; and the services its agents work with, each its kind and a few
     * short parameters, no secret among them: the one it signs in through, its git host, and its
     * messengers as a list (ADR-0324). A row written before the list names one `messenger`,
     * which is read as the list of that one; a row written since keeps the list's first as
     * `messenger` beside it, for a console of before the list, and where the two differ, that
     * console wrote onto the row since and the one it names is what is read (`messengersOf`).
     */
    handle: text(),
    domain: text(),
    services: jsonb()
      .$type<{
        identity?: Record<string, string>;
        git?: Record<string, string>;
        messengers?: Record<string, string>[];
        messenger?: Record<string, string>;
      }>()
      .notNull()
      .default({}),
    /**
     * Who keeps the organization's skills (ADR-0178), the member the notes on the pack wait
     * for; null for nobody, when they wait for the administrators. The hour of the keeper's
     * round, `HH:MM` in the workspace's time zone, at which the console wakes a keeper that is
     * an agent account while a note is open (ADR-0262) and tells one who is a person, null for
     * no round; and when it last raised a round, null until it has.
     */
    packKeeperId: uuid().references((): AnyPgColumn => people.id, { onDelete: "set null" }),
    packRoundAt: text().default(DEFAULT_PACK_ROUND),
    packRoundedAt: instant(),
    /**
     * When the logins of `ADMINS` that nobody had signed in with were listed as administrators,
     * once, as the setting was given up (ADR-0244); null until they were.
     */
    adminsListedAt: instant(),
    /**
     * What the workspace says to whoever is not in, written by an administrator and read by
     * anyone, null each for none: a line for whoever cannot sign in and the `https` address it
     * leads to (ADR-0346), and whom to ask about what the console keeps with the `https`
     * address of the installation's own policy (ADR-0347). Text and addresses, never markup.
     */
    signInNote: text(),
    signInLink: text(),
    contact: text(),
    policyLink: text(),
    /**
     * Which of what the workspace holds stood at four fifths of its bound, or over, when the
     * worker last looked (ADR-0365), by the names of `WORKSPACE_BOUNDS`: what the next look is
     * compared with, so that its administrators are told once a crossing.
     */
    boundsNear: jsonb().$type<string[]>().notNull().default([]),
    /**
     * Until when the time the workspace was not served was taken out of its dates (ADR-0407),
     * written with them: an opening that was cut off before the registry said so, and is run
     * again, takes out what is left of it. Null until one was opened again.
     */
    stillUntil: instant(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("workspaces_key_key").on(table.key),
    check(
      "workspaces_people_visibility_check",
      sql`${table.peopleVisibility} in (${sql.raw(literals(PEOPLE_VISIBILITIES))})`,
    ),
    check(
      "workspaces_week_start_check",
      sql`${table.weekStart} in (${sql.raw(literals(WEEK_STARTS))})`,
    ),
    check(
      "workspaces_pack_token_check",
      sql`(${table.packToken} is null) = (${table.packTokenSetAt} is null)`,
    ),
    check(
      "workspaces_pack_round_at_check",
      sql`${table.packRoundAt} is null or ${table.packRoundAt} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
  ],
);

/**
 * A member of the workspace: someone who signed in through an identity provider, or an agent
 * account an administrator made (ADR-0084), which is a row before anyone signed in with it.
 */
export const people = pgTable(
  "people",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    /**
     * What the member is (ADR-0084): a person, or an agent account, a member of its own under the
     * same rules, an administrator's among them (ADR-0180), which always has a manager. It never
     * goes back.
     */
    kind: text({ enum: PERSON_KINDS }).notNull().default("person"),
    /**
     * The identity provider (`gh`, `google`), and its immutable id of the account: what a member is
     * known by. An agent account added at a git host carries the id from the start where the
     * organization said which account its login is (ADR-0126), so that its first sign-in is that
     * account's alone. The id is null where the host did not say, and at a provider that makes
     * its own addresses, until the first sign-in with the login it was made with binds the
     * provider's account to the row; `lastLoginAt` says whether anyone has signed in.
     */
    host: text().notNull(),
    hostAccountId: text(),
    /** As the provider spells it now (a login, an address); a renamed account stays the same person. */
    login: text().notNull(),
    /** As the provider says at each sign-in; an agent account's is the console's own, kept by its supervisors. */
    name: text(),
    /** The account's picture as the host serves it, an https URL; none for an agent account, whose picture is drawn from its parts. */
    avatarUrl: text(),
    /** An agent account's handle (ADR-0084): what the pages and the command call it by, one per workspace, immutable; null for a person. */
    handle: text(),
    /** What the member does, in a line: every member's, kept by an administrator; null for none. */
    title: text(),
    /** What an agent account's avatar was rolled from, and the parts it is drawn from (ADR-0084): indexes into a set of shapes of the package, with the set's version. Nothing drawn is kept. */
    avatarSeed: text(),
    avatarParts: jsonb().$type<RestAvatarParts>(),
    /** An administrator configures the board, a member works on it: the console's own record. */
    role: text({ enum: PERSON_ROLES }).notNull().default("member"),
    /** Whether they are in (ADR-0022): a deactivated person is kept, for what they did, and refused. */
    status: text({ enum: PERSON_STATUSES }).notNull().default("active"),
    /** What let them in at their last sign-in: the organization, the domain, or a listing. */
    source: text({ enum: MEMBERSHIP_SOURCES }).notNull().default("listed"),
    deactivatedAt: instant(),
    /** The language the person reads in (ADR-0065), a tag: the one they chose, else the one the pages first saw them in; null until then. */
    language: text(),
    /** Whom the person reports to, another person of the workspace, set by an administrator; null for nobody. */
    managerId: uuid().references((): AnyPgColumn => people.id),
    /**
     * The person's work email, lowercase, one per workspace: the address they sign in with at
     * Google, else what an administrator wrote; read by a plugin with `people:read:email` to
     * match them to an account elsewhere, and by nobody else but an administrator and
     * themselves. Null until known.
     */
    email: text(),
    /** The person's own front page (ADR-0061), what they took off it and what they arranged at each width; null while they have arranged nothing. */
    home: jsonb().$type<RestHome>(),
    /** Whether the person closed the line on connecting an agent that stands over a board while they have none (ADR-0348). */
    agentLineClosed: boolean().notNull().default(false),
    /** What the member chose to be told of (ADR-0157): the kinds, the projects turned off, whether their own agents count; null while they chose nothing, and what they did not choose follows the defaults. */
    notifications: jsonb().$type<ChosenNotifications>(),
    /** When the member last signed in; null for an agent account nobody has signed in with yet. */
    lastLoginAt: instant(),
    /**
     * When an agent account that signs in nowhere itself was first here as itself: by a run of
     * the console's own (ADR-0390), or by what an environment made for it asked (ADR-0393). It
     * stays when the session it came by ends. Apart from `lastLoginAt`, which says whether the
     * login the account is made for is anybody's yet. Null until then.
     */
    cameAt: instant(),
    /**
     * When a reading of the Workspace's directory at Google (ADR-0242) found the member out of
     * it, suspended, archived or gone, and deactivated them; null where none did. Only such a
     * member is let back in by a reading that finds them in again: one an administrator
     * deactivated stays so.
     */
    outOfDirectoryAt: instant(),
    /**
     * When the erasure an administrator asked for begins (ADR-0406), who asked and through which
     * agent: of a member who is out and not erased yet. Null where none waits. Whoever is taken
     * back in is erased no more. `erasePutOff` is whether it was found late and given a day more,
     * which is done once.
     */
    eraseAt: instant(),
    eraseById: uuid().references((): AnyPgColumn => people.id),
    eraseAgent: text(),
    erasePutOff: boolean().notNull().default(false),
    /**
     * When an administrator erased the member (ADR-0352); null for everyone else. The row stays
     * as what their writing is attributed to and holds nothing that says who they were: no
     * account, no name, no address, no handle, and `ERASED_LOGIN` where a login stood.
     */
    erasedAt: instant(),
    /**
     * For an erased agent account: the SHA-256 of the handle it had, so that the handle stays
     * taken and words written to it never read as written to a later account (ADR-0353).
     */
    erasedHandle: text(),
    /**
     * For an erased agent account: the months of its transcript, as `2026-11`, whose tables were
     * not in the database when its sessions were removed (ADR-0352). Kept here because the
     * session's row, the only other record of the month, goes in the same transaction: whoever
     * asks again is answered them, however the first asking ended. Null where there was none.
     */
    erasedMonthsAway: text().array(),
    /**
     * For an erased member: `true` where the console's own words that say the login or the
     * handle they carried were left as written, in the feed or in what it told an account,
     * because another member carries that name and nothing there says whose it is (ADR-0352).
     * Null where none was left.
     */
    erasedFeedLeft: boolean(),
    /**
     * For an erased member: which of the lines the workspace says to whoever is not in, by their
     * fields (`WORKSPACE_LINES`), held a name of theirs that no other member who was in went by
     * when they were erased, and were not changed since (ADR-0352). An administrator wrote those,
     * looks whether they mean them and changes them: the console says which, and rewrites none.
     * Null where none did.
     */
    erasedLinesLeft: text().array(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("people_host_account_key").on(table.workspaceId, table.host, table.hostAccountId),
    // A row bound to no account is found by its login at its first sign-in: one per login. An
    // erased row is bound to none and found by nothing.
    uniqueIndex("people_unbound_login_key")
      .on(table.workspaceId, table.host, sql`lower(${table.login})`)
      .where(sql`${table.hostAccountId} is null and ${table.erasedAt} is null`),
    uniqueIndex("people_erased_handle_key")
      .on(table.workspaceId, table.erasedHandle)
      .where(sql`${table.erasedHandle} is not null`),
    uniqueIndex("people_handle_key")
      .on(table.workspaceId, table.handle)
      .where(sql`${table.handle} is not null`),
    check("people_kind_check", sql`${table.kind} in (${sql.raw(literals(PERSON_KINDS))})`),
    // An agent account has a handle and a manager, in either role (ADR-0180); a person has signed
    // in. An erased member has none of it (ADR-0352).
    check(
      "people_agent_check",
      sql`${table.erasedAt} is not null or ((${table.kind} = 'agent') = (${table.handle} is not null) and (${table.kind} = 'agent') = (${table.avatarParts} is not null))`,
    ),
    check(
      "people_agent_standing_check",
      sql`${table.kind} <> 'agent' or ${table.managerId} is not null or ${table.erasedAt} is not null`,
    ),
    check(
      "people_signed_in_check",
      sql`${table.kind} = 'agent' or ${table.erasedAt} is not null or (${table.hostAccountId} is not null and ${table.lastLoginAt} is not null)`,
    ),
    // What an erased row may still hold is held by the database too: whatever writes one that
    // says who the member was is refused.
    check(
      "people_erased_check",
      sql`${table.erasedAt} is null or (${table.status} = 'deactivated' and ${table.role} = 'member' and ${table.hostAccountId} is null and ${table.name} is null and ${table.avatarUrl} is null and ${table.email} is null and ${table.handle} is null and ${table.title} is null and ${table.avatarSeed} is null and ${table.avatarParts} is null and ${table.managerId} is null and ${table.language} is null and ${table.home} is null and ${table.notifications} is null and ${table.lastLoginAt} is null)`,
    ),
    // What was closed says something of who closed it, and goes with them as the rest does.
    check(
      "people_erased_line_check",
      sql`${table.erasedAt} is null or not ${table.agentLineClosed}`,
    ),
    check(
      "people_erased_handle_check",
      sql`${table.erasedHandle} is null or ${table.erasedAt} is not null`,
    ),
    check(
      "people_erased_left_check",
      sql`(${table.erasedMonthsAway} is null and ${table.erasedFeedLeft} is null and ${table.erasedLinesLeft} is null) or ${table.erasedAt} is not null`,
    ),
    uniqueIndex("people_email_key")
      .on(table.workspaceId, table.email)
      .where(sql`${table.email} is not null`),
    index("people_manager_idx").on(table.managerId),
    index("people_erase_at_idx").on(table.eraseAt).where(sql`${table.eraseAt} is not null`),
    check("people_role_check", sql`${table.role} in (${sql.raw(literals(PERSON_ROLES))})`),
    check("people_status_check", sql`${table.status} in (${sql.raw(literals(PERSON_STATUSES))})`),
    check(
      "people_source_check",
      sql`${table.source} in (${sql.raw(literals(MEMBERSHIP_SOURCES))})`,
    ),
    check(
      "people_deactivated_check",
      sql`(${table.status} = 'deactivated') = (${table.deactivatedAt} is not null)`,
    ),
    // Nobody who is in waits to be erased, and nobody who is erased; and whoever does was asked for by somebody.
    check(
      "people_erase_at_check",
      sql`case when ${table.eraseAt} is null then ${table.eraseById} is null and ${table.eraseAgent} is null and not ${table.erasePutOff} else ${table.eraseById} is not null and ${table.status} = 'deactivated' and ${table.erasedAt} is null end`,
    ),
  ],
);

/**
 * The steps an erasure takes after the member's row, in their order (ADR-0352): the feed's
 * lines up to the one that says so, the newest first; what the console told the accounts; the
 * names of agents beside what the member did, and the lists kept for them; the wait for the
 * requests that were under way; the lines written meanwhile; the names and lists again; and the
 * records of an agent account, which may be all that is left.
 */
export const ERASURE_STEPS = [
  "feed",
  "signals",
  "labels",
  "settling",
  "lines_since",
  "labels_again",
  "records",
] as const;
export type ErasureStep = (typeof ERASURE_STEPS)[number];

/** What a member went by when they were erased. */
export interface CalledBy {
  readonly as: string;
  /** Whether another member goes by it too, as a login, a handle, a name or an address: then nothing says whose it is. */
  readonly shared: boolean;
  /** Whether it is a name as people write one, whose capitals tell it from a word; a login, a handle and an address are the same in any. */
  readonly written: boolean;
}

/**
 * An erasure under way (ADR-0352): how far each part of it is, so that whoever goes on with it
 * begins where the last left it. The row is there from the erasure's own transaction until
 * nothing of it is left to do. The names are what a step still reads by, and are answered by no
 * route: each goes from here as soon as the last step that reads by it is through.
 */
export const erasures = pgTable(
  "erasures",
  {
    personId: uuid()
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    login: text(),
    handle: text(),
    /** Whether another member carried the name when this one was erased: then no text is read by it. */
    loginShared: boolean().notNull(),
    handleShared: boolean().notNull(),
    /** Everything they went by, their name and their address among it, for the arguments of a plugin's command, which are words. */
    called: jsonb().$type<readonly CalledBy[]>(),
    /** The files sent to the account, by the hash of each, until its bytes have gone from the store or something else is found to name them. */
    files: text().array(),
    /** When they were let go: a line about a login let in since is about that login's next holder. */
    leftAt: instant(),
    /** The number of the line `person.erased`. */
    line: bigint({ mode: "number" }).notNull(),
    step: text({ enum: ERASURE_STEPS }).notNull(),
    /** Where the feed was read to: downwards from the line for `feed`, upwards from it for `lines_since`. */
    feedAt: bigint({ mode: "number" }).notNull(),
    /** Where the step is, for one that is no reading of the feed; null at its beginning. */
    reached: text(),
    /** When every request that was under way as they were erased has ended for certain. */
    settlesAt: instant().notNull(),
    /** When a pass last went on with it, so that the next begins with another. */
    triedAt: instant(),
  },
  (table) => [
    check("erasures_step_check", sql`${table.step} in (${sql.raw(literals(ERASURE_STEPS))})`),
    check(
      "erasures_names_check",
      sql`${table.step} in ('feed', 'signals') or (${table.login} is null and ${table.handle} is null)`,
    ),
    check("erasures_called_check", sql`${table.step} = 'feed' or ${table.called} is null`),
  ],
);

/**
 * A team of the workspace (ADR-0073): a name and its members, a unit to call people by and to
 * grant a plugin's role to; no head and no team above it, since the reporting line says who is
 * above whom.
 */
export const teams = pgTable(
  "teams",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    /**
     * What the team is called by in an address, a grant, a plugin and the command (ADR-0074):
     * lowercase letters, digits and hyphens, as a project's key is, and one per workspace among
     * the teams' keys and the projects' keys alike; immutable once the team is made.
     */
    key: text().notNull(),
    /** As the administrator spelled it; one per workspace without regard to case. */
    name: text().notNull(),
    createdAt: createdAt(),
    createdBy: uuid().references(() => people.id),
  },
  (table) => [
    uniqueIndex("teams_key_key").on(table.workspaceId, table.key),
    uniqueIndex("teams_name_key").on(table.workspaceId, sql`lower(${table.name})`),
  ],
);

/** Who is in a team: a person is in any number of them. */
export const teamMembers = pgTable(
  "team_members",
  {
    teamId: uuid()
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    addedAt: instant().notNull(),
    addedBy: uuid().references(() => people.id),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.personId] }),
    index("team_members_person_idx").on(table.personId),
  ],
);

/**
 * A login an administrator let in (ADR-0022): whoever signs in with that account at that host
 * becomes the person, and the row is bound to them from then on, so that a renamed account
 * stays let in and no other account can take the login. Deactivating a listed person takes the
 * row away with their standing; reactivating them lists them again. Rows go with their person.
 */
export const listings = pgTable(
  "listings",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    host: text().notNull(),
    /** As the administrator spelled it; compared without regard to case. */
    login: text().notNull(),
    /** The person who signed in with it, once someone has. */
    personId: uuid().references(() => people.id, { onDelete: "cascade" }),
    /** The administrator who listed it; nobody when the console listed a person again on their reactivation. */
    listedById: uuid().references(() => people.id),
    /**
     * The role the person is given when they first sign in with it (ADR-0244): `admin` where
     * the operator granted it before anyone had; null for a member. Given once, and cleared then.
     */
    role: text({ enum: ["admin"] }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("listings_login_key").on(table.workspaceId, table.host, sql`lower(${table.login})`),
    index("listings_person_idx").on(table.personId),
    check("listings_host_check", sql`${table.host} in (${sql.raw(literals(PROVIDER_KEYS))})`),
    check("listings_role_check", sql`${table.role} in ('admin')`),
  ],
);

/**
 * Where a member is signed in: a browser, by the SHA-256 of the cookie's token, or the command
 * signed in as the account itself (ADR-0084), by the SHA-256 of the secret it presents as a
 * token is presented; never the token or the secret. The end moves while the session is used,
 * and the member sees each of theirs, what it is and where it was last used from (board #309).
 * One that ended is kept for a while as a past sign-in (ADR-0256): when and how it ended, and no
 * hash, which goes with the end.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** What holds it: a browser, whose cookie carries it, or the command, which presents it in the authorization header. Neither is read as the other. */
    kind: text({ enum: SESSION_KINDS }).notNull().default("browser"),
    /** For the command's: what it called itself when it signed in, and where it runs; null for a browser's. */
    name: text(),
    /**
     * What a session was made for where nobody signed in to it (ADR-0390): `runner`, the
     * console's own runner of an agent account, which keeps its secret in its memory alone, or
     * `environment`, a place the account's product works at away from every machine. Its end is
     * the one it was made with, which no use moves; null for every sign-in.
     */
    madeFor: text({ enum: SESSIONS_MADE_FOR }),
    /** The person who made one for an environment (ADR-0390), who alone was shown its secret: it is good while they supervise the account. Null for every other. */
    madeById: uuid().references(() => people.id, { onDelete: "cascade" }),
    /** Null once the session ended: nothing a past sign-in keeps signs anybody in. */
    tokenHash: text(),
    /** When it ends unless it is used before; for one that ended, the moment it did, so that it is past its time to every read. */
    expiresAt: instant().notNull(),
    lastSeenAt: instant().notNull(),
    /** What the browser called itself when the session began, cut to a line; null for one begun before this was kept. */
    userAgent: text(),
    /**
     * The hints the browser sent unasked when the session began (ADR-0290), as SkillCDN's
     * `browserSaidOf` cuts them: the brands it goes by (`sec-ch-ua`), whether it asks for the
     * mobile pages (`sec-ch-ua-mobile`) and its platform (`sec-ch-ua-platform`); null each for a
     * browser that sends none, for the command's, and for a session begun before they were kept.
     */
    hintBrands: text(),
    hintMobile: boolean(),
    hintPlatform: text(),
    /** Where the browser last came from, as the server saw it (deploy/README.md); null until seen. */
    address: text(),
    /** The place of that address, as a trusted proxy named it (ADR-0241): a country code, a region and a city, each null when unknown. */
    country: text(),
    region: text(),
    city: text(),
    /** Where it signed in from, and that address's place, as above; null for a session begun before this was kept. */
    signedInAddress: text(),
    signedInCountry: text(),
    signedInRegion: text(),
    signedInCity: text(),
    /** The provider its person signed in through (ADR-0256); null for the command's, and for one begun before this was kept. */
    signedInWith: text({ enum: PROVIDER_KEYS }),
    /** When it ended and how (ADR-0256): null each while it lives, and while its time ran out and no sweep has said so yet. */
    endedAt: instant(),
    endedBy: text({ enum: SIGN_IN_ENDS }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_key").on(table.tokenHash),
    index("sessions_person_idx").on(table.personId),
    index("sessions_expires_idx").on(table.expiresAt),
    index("sessions_made_by_idx").on(table.madeById).where(sql`${table.madeById} is not null`),
    check("sessions_kind_check", sql`${table.kind} in (${sql.raw(literals(SESSION_KINDS))})`),
    check(
      "sessions_made_for_check",
      sql`${table.madeFor} in (${sql.raw(literals(SESSIONS_MADE_FOR))})`,
    ),
    check(
      "sessions_made_by_check",
      sql`(${table.madeById} is not null) = (${table.madeFor} is not distinct from 'environment')`,
    ),
    check(
      "sessions_signed_in_with_check",
      sql`${table.signedInWith} in (${sql.raw(literals(PROVIDER_KEYS))})`,
    ),
    check("sessions_ended_by_check", sql`${table.endedBy} in (${sql.raw(literals(SIGN_IN_ENDS))})`),
    // One that ended says how, and holds no hash; one that has not holds one.
    check(
      "sessions_ended_check",
      sql`(${table.endedAt} is null) = (${table.endedBy} is null) and (${table.endedAt} is null) = (${table.tokenHash} is not null)`,
    ),
  ],
);

/**
 * A token a person made for an agent, a script or a console of their own: the SHA-256 of the
 * secret, never the secret. It is its person for the board's purposes until it expires or is
 * taken away, which is its row going.
 */
export const tokens = pgTable(
  "tokens",
  {
    id: id(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** What the person calls it: the agent it is for, where it runs. */
    name: text().notNull(),
    tokenHash: text().notNull(),
    /** When it stops being good; null for one that does not expire. */
    expiresAt: instant(),
    /** When it was last presented; null until it is. */
    lastUsedAt: instant(),
    /** The version of the command that last presented it (ADR-0025); null when the last to present it named none. */
    client: text(),
    createdAt: createdAt(),
    /** When its holder last made another of the same name, which stays so whatever becomes of that one: its end is said no more, unless it is used since (ADR-0404). */
    replacedAt: instant(),
  },
  (table) => [
    uniqueIndex("tokens_token_hash_key").on(table.tokenHash),
    index("tokens_person_idx").on(table.personId),
    index("tokens_expires_idx").on(table.expiresAt),
  ],
);

/**
 * What a runner measured of its machine, as it is kept (ADR-0293): the OS account's share, the
 * memory in bytes and the work in hundredths of one core, with the processes that last by their
 * programs' names; and the machine as a whole, its cores' work in the same hundredths. Each
 * figure null where the runner's system gives none.
 */
export interface RunnerLoadKept {
  at: string;
  account: {
    processes: number | null;
    memory: number | null;
    cpu: number | null;
    lasting: {
      count: number;
      memory: number;
      named: { name: string; memory: number; days: number }[];
    } | null;
  };
  machine: {
    cores: number | null;
    cpu: number | null;
    load: number | null;
    memory: number | null;
    free: number | null;
    swap: number | null;
  };
}

/**
 * What the console knows of an agent account's runner (ADR-0085): how the agent stands and why,
 * when the runner was last heard from, the last signal it delivered, what it said of its machine
 * and its product, and what its supervisors chose for it to run with. A row from the first
 * heartbeat, or the first signal, on.
 */
/** A writer outside the workspace who was removed (ADR-0354): the digest that stands for them, and until when. */
export interface OutsiderRemoved {
  readonly digest: string;
  readonly until: string;
}

export const agentRunners = pgTable(
  "agent_runners",
  {
    personId: uuid()
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    /** How the agent stands; null until a runner has said, or the console has noted. */
    state: text({ enum: AGENT_STATES }),
    reason: text(),
    stateAt: instant(),
    /**
     * When the reason was said: with the state where the two came together, and later where the
     * reason changed under a state that stayed, a turn that completed or a new conversation
     * under `running`. Null for a row of before, whose reason no moment is known of.
     */
    reasonAt: instant(),
    /** Until when it stands so, where its runner said (ADR-0150): when a usage limit resets; null where nothing says. */
    stateUntil: instant(),
    heardAt: instant(),
    /** The number of the last signal the runner said was delivered: its product took it, or the record says what became of it. */
    delivered: integer().notNull().default(0),
    /** The number the next signal of the account takes. */
    nextSignal: integer().notNull().default(1),
    /** The number of a supervisor's `stop` that stands, until a `restart` or a `reset` is sent; null for none. */
    stopSignal: integer(),
    /** The open session, as the runner last said. */
    sessionId: uuid(),
    // With what the runner says keeps it, where it says (ADR-0292).
    machine: jsonb().$type<{
      name: string;
      os: string;
      user: string;
      kept?: { by: string | null; login: boolean | null };
    }>(),
    runner: text(),
    product: jsonb().$type<{
      driver: string;
      name: string;
      version: string | null;
      tried: boolean;
      tools?: ToolCallsSaid | undefined;
    }>(),
    offers: jsonb().$type<{
      models: string[];
      efforts: string[];
      steer: boolean;
      images: boolean;
      resume: boolean;
    }>(),
    running: jsonb().$type<{ model: string | null; effort: string | null }>(),
    /** The wake sources its runner keeps beside the console's own, as it last said (ADR-0144); null where it says none. */
    sources:
      jsonb().$type<
        {
          name: string;
          state: string;
          since: string;
          why?: string;
          reason?: string;
          places?: { name: string; state: string; reason?: string }[];
          gathering?: { token: boolean; waiting: number; refused: number; at: string | null };
          outside?: {
            day: string;
            messages: number;
            wakes: number;
            left: number;
            waiting: number;
            most: { writer: string; messages: number }[];
          };
        }[]
      >(),
    /**
     * The jobs its runner runs by itself, as it last said (ADR-0295): each with its command in a
     * line, when its last run ended and how, and since when what it wakes the agent for holds;
     * never a word a job wrote. Null where the runner says none.
     */
    jobs: jsonb().$type<
      {
        name: string;
        every: number;
        command: string;
        wake: string;
        ranAt: string | null;
        ended: string | null;
        code?: number | null;
        since: string | null;
        skipped: number;
      }[]
    >(),
    /**
     * What its product last said of what its subscription allows (ADR-0156), a window each: the
     * share used and when it resets, null each where the product does not say, and when it said
     * so; null while no runner has said any.
     */
    usage:
      jsonb().$type<
        { name: string; used: number | null; resetsAt: string | null; near?: boolean; at: string }[]
      >(),
    /**
     * When its product's sign-in ends, as its runner last said, and by whose word (ADR-0261):
     * the product's own, or the day of the secret the product signs in with; null where the
     * runner knows none, and while none has said.
     */
    signIn: jsonb().$type<{ endsAt: string; by: string }>(),
    /** Of before the console's own notices (ADR-0404), which keep whom they told by themselves: neither read nor written, and taken away in a later release. */
    signInTold: jsonb().$type<{ end: string; at: string }>(),
    /**
     * What its runner last measured of its machine (ADR-0293), and when: the OS account's
     * share and the machine's room, each figure null where the runner's system gives none;
     * null while no runner has said any.
     */
    load: jsonb().$type<RunnerLoadKept>(),
    /** What its supervisors or the account chose for it to run with; null each for the product's own. */
    model: text(),
    effort: text(),
    /**
     * The hours the account keeps (ADR-0085), `HH:MM` in the workspace's time zone:
     * when its day starts, the usual hour where null, and when it ends, with no end where null.
     */
    dayStart: text(),
    dayEnd: text(),
    /**
     * How many times the account said anew where it listens at a messenger (ADR-0190,
     * `agent_listens`): answered with the heartbeat, so that its runner reads the places again
     * only when they changed.
     */
    listens: integer().notNull().default(0),
    /**
     * Whom its runner is not heard of (ADR-0354): a writer outside the workspace whose words an
     * administrator removed, by a digest of the wake source and their id, which is not the id,
     * each until a moment two days on. The day's counts the runner says meanwhile are kept
     * without them, since the machine still counts by the id. Null where nobody was removed.
     */
    outsideRemoved: jsonb().$type<readonly OutsiderRemoved[]>(),
    /** The day its last briefing of a day's start was sent on, and its last wrap. */
    briefedOn: date({ mode: "string" }),
    wrappedOn: date({ mode: "string" }),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "agent_runners_state_check",
      sql`${table.state} is null or ${table.state} in (${sql.raw(literals(AGENT_STATES))})`,
    ),
    index("agent_runners_heard_idx").on(table.heardAt),
  ],
);

/**
 * A wake an agent account keeps for itself for later (ADR-0145): what it is called, of which
 * one stands for an account at a time, when it is raised and with what words, and the agent it
 * was kept through. The worker raises it as a signal when its moment has come, and the row
 * goes with it; of one that comes again (`every`, ADR-0397) the row stays, and moves to its next
 * time in the transaction that raises it.
 */
export const agentWakes = pgTable(
  "agent_wakes",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    key: text().notNull(),
    at: instant().notNull(),
    text: text().notNull(),
    agent: text(),
    createdAt: instant().notNull(),
    /** How often it comes again, and the zone `at` was counted in: none of one that is raised once. */
    every: jsonb().$type<RestRhythm>(),
    zone: text(),
    /** The number of the signal it was raised as last, and when. */
    raised: integer(),
    raisedAt: instant(),
    /** How many times came since without a wake of their own, that one waiting still, and the first of them. */
    passed: integer().notNull().default(0),
    passedSince: instant(),
    /** Where that signal was handed to the agent: the session, and the event of it that says so. */
    takenSession: uuid(),
    takenN: integer(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.key] }),
    index("agent_wakes_at_idx").on(table.at),
  ],
);

/** A member the console's own words of a signal call by name: whose name it is, and how it is written there. */
export interface SignalName {
  readonly id: string;
  readonly as: string;
}

/**
 * A signal (ADR-0085): what the console sends an agent account's runner, numbered per account,
 * with who sent it and where it came from. The account's record of what its agent was told;
 * not an event of the board's feed.
 */
export const agentSignals = pgTable(
  "agent_signals",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    kind: text({ enum: SIGNAL_KINDS }).notNull(),
    /** Who sent it; null for the console itself. */
    byId: uuid().references(() => people.id),
    agent: text(),
    plugin: text(),
    source: text({ enum: SIGNAL_SOURCES }).notNull(),
    key: text(),
    text: text().notNull().default(""),
    /** For `set`: the model and the effort to run with. */
    set: jsonb().$type<{ model: string | null; effort: string | null }>(),
    /**
     * Whether it waits (ADR-0214): handed to the agent with the next signal that wakes it,
     * and the beginning of no turn by itself. Said by whoever raises the signal.
     */
    waits: boolean().notNull().default(false),
    /**
     * Whom the console's own words in it call by name (ADR-0352), so that whose name it is
     * stands beside it, whoever carries it by the time a member is erased. Empty where they
     * call nobody; null in a row of before it was kept. Read by the erasure alone: no route
     * answers it.
     */
    names: jsonb().$type<readonly SignalName[]>(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.number] }),
    check("agent_signals_kind_check", sql`${table.kind} in (${sql.raw(literals(SIGNAL_KINDS))})`),
    check(
      "agent_signals_source_check",
      sql`${table.source} in (${sql.raw(literals(SIGNAL_SOURCES))})`,
    ),
  ],
);

/**
 * What a session of an agent account's product reported of one turn (ADR-0383), kept until
 * the account's runner read it: the account's own word of its own work, with its secrets out
 * of it as the console took it. `key` names the report, so that one sent twice is one; once
 * the runner was sent it (`sentAt`), its words are kept no longer.
 */
export const agentReports = pgTable(
  "agent_reports",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    key: text().notNull(),
    text: text().notNull(),
    sentAt: instant(),
    createdAt: instant().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.key] }),
    index("agent_reports_created_idx").on(table.personId, table.createdAt),
  ],
);

/**
 * The invitation that leads a machine to an agent account (ADR-0088): the hash of a code that
 * says which account a setup is for, and gives nobody the account. One per account, made again
 * in place of the one before, good until its day or until the account's command has signed in.
 */
export const agentInvitations = pgTable(
  "agent_invitations",
  {
    personId: uuid()
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    codeHash: text().notNull(),
    createdById: uuid()
      .notNull()
      .references(() => people.id),
    /** The agent whoever made it acted through, when with a token. */
    agent: text(),
    createdAt: createdAt(),
    expiresAt: instant().notNull(),
  },
  (table) => [uniqueIndex("agent_invitations_code_key").on(table.codeHash)],
);

/**
 * Where the board's wake rules have read the feed to (ADR-0157): the number of the
 * last event whose wakes were sent, a row for the workspace, which is also what one pass locks
 * against another.
 */
export const agentWakeCursors = pgTable("agent_wake_cursors", {
  workspaceId: uuid()
    .primaryKey()
    .references(() => workspaces.id),
  after: bigint({ mode: "number" }).notNull().default(0),
  updatedAt: updatedAt(),
});

/**
 * An account an agent account holds elsewhere (ADR-0089): what it is called at a service, by
 * the service's short name, and no secret. Recorded by the account or a supervisor, so that
 * taking the account out knows what to close.
 */
export const agentAccounts = pgTable(
  "agent_accounts",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The service's short name, spelled as a kind is: `github`, `slack`. */
    service: text().notNull(),
    /** What the agent is called there. */
    name: text().notNull(),
    setById: uuid().references(() => people.id),
    /** The agent whoever recorded it acted through, when with a token. */
    agent: text(),
    setAt: instant().notNull(),
  },
  (table) => [primaryKey({ columns: [table.personId, table.service] })],
);

/**
 * What an agent account said of where it listens at a messenger (ADR-0190, ADR-0216,
 * ADR-0323): a conversation it follows or left out of what is gathered for it, or a thread of
 * one it follows or let go, by the name of the wake source and the place as that source's keys
 * spell it, `<conversation>` or `<conversation>:<thread>`. Said by the account, read by its
 * runner and its supervisors. A conversation's row is one left out (`off`) or one followed,
 * which is what one put back is kept as; a thread let go is kept as such (`off`), since the
 * account's runner follows a thread by itself too. No row has a conversation heard whole.
 */
export const agentListens = pgTable(
  "agent_listens",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The wake source, as `runner.json` names one: `slack`. */
    source: text().notNull(),
    place: text().notNull(),
    /** Whether the word lets a thread go, or leaves a conversation out of what is gathered (ADR-0216); without it, the thread or the conversation is followed. */
    off: boolean().notNull().default(false),
    /** The agent the account said it through, when with a token. */
    agent: text(),
    setAt: instant().notNull(),
  },
  (table) => [primaryKey({ columns: [table.personId, table.source, table.place] })],
);

/**
 * How an agent account takes what a writer at a messenger says to it, by its own word
 * (ADR-0355): the wake source by its name, the writer by the account that messenger gives
 * them, an id and never a name, and how, at once, gathered or left. Said by the account, read
 * by its runner and its supervisors. No row for a writer is who they are deciding.
 */
export const agentWriters = pgTable(
  "agent_writers",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    source: text().notNull(),
    writer: text().notNull(),
    how: text().notNull(),
    /** The agent the account said it through, when with a token. */
    agent: text(),
    setAt: instant().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.source, table.writer] }),
    check("agent_writers_how_check", sql`${table.how} in (${sql.raw(literals(WRITER_HOWS))})`),
  ],
);

/**
 * An agent account's settings (ADR-0385): what the account is on whichever machine its runner
 * is, and where it has none. One small document an account, of names and never a secret, as
 * the package's schema reads it; how many times it was said anew, which the runner's heartbeat
 * is answered; and when a desk's `runner.json` was taken into it, after which no desk's file
 * counts for these keys: from the start for an account made since the console keeps them. No
 * row is one made before, every setting at its default and no file taken yet.
 */
export const agentSettings = pgTable("agent_settings", {
  personId: uuid()
    .primaryKey()
    .references(() => people.id, { onDelete: "cascade" }),
  settings: jsonb().$type<AgentSettings>().notNull(),
  revision: integer().notNull().default(0),
  movedAt: instant(),
  updatedAt: instant(),
});

/**
 * An agent account the console's own runner runs (ADR-0380), or waits to run: which process of
 * the role runs it, by the number it gave itself as it began, without which nothing of the
 * account is written or opened by it; what the runner keeps between two runs, which on a machine
 * is a file of the desk; what its wake sources keep; why it does not run, in one word, where it
 * does not; and since when it rests, let go of until something waits for it. No row is an
 * account the role never ran.
 */
export const agentHosted = pgTable("agent_hosted", {
  personId: uuid()
    .primaryKey()
    .references(() => people.id, { onDelete: "cascade" }),
  heldBy: uuid(),
  state: jsonb().$type<Record<string, unknown>>(),
  /** By the wake source's name: ids and moments, and never a word of a message. */
  kept: jsonb()
    .$type<Record<string, readonly (readonly [string, string])[]>>()
    .notNull()
    .default({}),
  waits: text(),
  restingAt: instant(),
  /** Since when a call of its product waits for its turn among everybody's (ADR-0380), once that takes more than a moment; null while none does. */
  queuedAt: instant(),
  /** When the runner of a machine left what stands here to the console's own (ADR-0392), and let the account go. */
  leftAt: instant(),
  /**
   * The machine whose runner was away as the console's own began without what it keeps, and the
   * last signal it was known to have; and what that one left since, until the console's own took it.
   */
  behind: jsonb().$type<{
    readonly machine: { readonly name: string; readonly os: string; readonly user: string };
    readonly after: number;
    readonly left?: RunnerLeftState | undefined;
  }>(),
  updatedAt: updatedAt(),
});

/**
 * What an account that moved was not told yet: that it works at `to` now, and what it left where
 * its runner last began (`from`): when it had said there that it is ready, and what it had asked
 * a hand for. The two are one place where it was moved back before it began elsewhere.
 */
export interface OwedOfMove {
  readonly to: AgentMoveTo;
  readonly from: AgentMoveTo;
  readonly saidAt: string | null;
  readonly needs: readonly string[];
}

/**
 * A move a supervisor asked an account to prepare and to make (ADR-0392): the last one, a row an
 * account. The account says how it stands with it in lines of its own (`brought`, `stays`,
 * `needs`), at `said_at`; where it worked on after it was ready it is asked to look once more
 * before it goes, at `again_at`, until it says so; the settings say when it is made, at
 * `moved_at`, by whichever way they were changed.
 *
 * From then until its runner there begins, `owes` is what its first word there says beside those
 * lines, whatever is asked meanwhile; from when that is written, `told` is the number of its
 * signal, and until that was read, what it said it brought and what stays stands. So one called
 * off before it was made stays where it has such lines, as one that goes nowhere (`to`), with
 * the word that names them as `told`. The row goes with whoever asked for it, nobody else having
 * pressed, but where it owes a first word.
 */
export const agentMoves = pgTable(
  "agent_moves",
  {
    personId: uuid()
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    to: text({ enum: AGENT_MOVES }),
    driver: text().notNull(),
    askedById: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    askedAt: instant().notNull(),
    brought: jsonb().$type<readonly string[]>().notNull().default([]),
    stays: jsonb().$type<readonly string[]>().notNull().default([]),
    needs: jsonb().$type<readonly string[]>().notNull().default([]),
    saidAt: instant(),
    againAt: instant(),
    movedAt: instant(),
    told: integer(),
    owes: jsonb().$type<OwedOfMove>(),
  },
  (table) => [
    index("agent_moves_asker_idx").on(table.askedById),
    check("agent_moves_to_check", sql`${table.to} in (${sql.raw(literals(AGENT_MOVES))})`),
    // A first word is to be written, or was: never both.
    check("agent_moves_word_check", sql`${table.told} is null or ${table.owes} is null`),
  ],
);

/**
 * The role that runs accounts at the console, as it last said it is there (ADR-0380): a row a
 * workspace, with until when its word holds, which it renews while it looks. Past it, or with
 * no row, no account is offered to run at the console.
 */
export const runnerRole = pgTable("runner_role", {
  workspaceId: uuid()
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  instance: uuid().notNull(),
  version: text().notNull(),
  /** Since when it is there without a gap, whichever process said so; null where that was not kept. */
  since: instant(),
  heardAt: instant().notNull(),
  until: instant().notNull(),
});

/** The ways a product's sign-in is linked, and where one that was begun stands (docs/specs/runner/at-the-console.md). */
const hostedSignIn = (table: { readonly driver: AnyPgColumn }) =>
  sql`${table.driver} in (${sql.raw(literals(HOSTED_DRIVERS))})`;

/**
 * The sign-in of its product an account at the console works with (ADR-0386, ADR-0387): one a
 * product, for that account alone. Its files are sealed with the account and the product in
 * them, so that a row moved to another opens for nobody; `version` is another number at every
 * writing, by which what a product wrote anew is kept over the writing it was handed and over
 * no other. `linked_by` is who linked it, for as long as whose supervision it is used; it goes
 * with them. `ends_at` is when the product says that it ends, `out_at` since when nobody is
 * signed in with it, and `told_days` the last of the days ahead that was told of (ADR-0389).
 */
export const agentProductSignIns = pgTable(
  "agent_product_sign_ins",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    driver: text().notNull(),
    version: bigint({ mode: "number" }).notNull(),
    sealed: text().notNull(),
    form: text({ enum: SIGN_IN_FORMS }).notNull(),
    linkedById: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    linkedAt: instant().notNull(),
    endsAt: instant(),
    outAt: instant(),
    /** Of before the console's own notices (ADR-0404): neither read nor written, and taken away in a later release. */
    toldDays: integer(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.driver] }),
    index("agent_product_sign_ins_linker_idx").on(table.linkedById),
    check("agent_product_sign_ins_driver_check", hostedSignIn(table)),
    check(
      "agent_product_sign_ins_form_check",
      sql`${table.form} in (${sql.raw(literals(SIGN_IN_FORMS))})`,
    ),
  ],
);

/**
 * A sign-in at a product's own page that a person began for an account and that is not linked
 * yet (ADR-0387): one an account, for fifteen minutes. The role runs the product's command for
 * it (`held_by`) and writes the link and the code the person is shown; `answer` is the code the
 * product's page gave, sealed, from when they hand it over until the command has it.
 */
export const agentProductLinks = pgTable(
  "agent_product_links",
  {
    personId: uuid()
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    /** Another at every beginning: what is written of one that was let go of is of none. */
    id: uuid().notNull(),
    driver: text().notNull(),
    state: text({ enum: LINK_STATES }).notNull(),
    startedById: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    startedAt: instant().notNull(),
    endsAt: instant().notNull(),
    heldBy: uuid(),
    link: text(),
    code: text(),
    takesCode: boolean().notNull().default(false),
    answer: text(),
    problem: text().$type<LinkProblem>(),
  },
  (table) => [
    uniqueIndex("agent_product_links_id_idx").on(table.id),
    index("agent_product_links_starter_idx").on(table.startedById),
    check("agent_product_links_driver_check", hostedSignIn(table)),
    check(
      "agent_product_links_state_check",
      sql`${table.state} in (${sql.raw(literals(LINK_STATES))})`,
    ),
    // One that came to nothing holds nothing to sign in with.
    check(
      "agent_product_links_failed_check",
      sql`${table.state} <> 'failed' or (${table.link} is null and ${table.code} is null and ${table.answer} is null)`,
    ),
  ],
);

/**
 * A file a supervisor sent with a tell (ADR-0095): of that signal, kept with the
 * account's record, its bytes among the board's files under their hash.
 */
export const agentSignalFiles = pgTable(
  "agent_signal_files",
  {
    id: id(),
    personId: uuid().notNull(),
    number: integer().notNull(),
    name: text().notNull(),
    size: integer().notNull(),
    contentType: text().notNull(),
    sha256: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "agent_signal_files_signal_fk",
      columns: [table.personId, table.number],
      foreignColumns: [agentSignals.personId, agentSignals.number],
    }).onDelete("cascade"),
    index("agent_signal_files_signal_idx").on(table.personId, table.number),
  ],
);

/**
 * The transcript's own schema (ADR-0086), apart from the board's. Its rows name what they are
 * about by id and reference nothing: a month of it is a table of its own, which whoever keeps the
 * database detaches, moves and attaches again with the database's own tools. `events`, `files`
 * and `blobs` are partitioned by the month their session began (`partition by list (month)`,
 * which the migration says and this file cannot); the console makes a month's partitions when a
 * session begins in it, and the worker ahead of time.
 */
export const transcript = pgSchema("transcript");

/**
 * A session of an agent account's runner: the lifetime of one process of its product. The row
 * stays whatever becomes of its month, and says what the session held.
 */
export const transcriptSessions = transcript.table(
  "sessions",
  {
    id: id(),
    workspaceId: uuid().notNull(),
    /** The agent account, by its id among the people. */
    personId: uuid().notNull(),
    /** The month it began in, `2026-11`: what its events, its pictures and their bytes are kept under. */
    month: text().notNull(),
    startedAt: instant().notNull(),
    endedAt: instant(),
    /** How it ended; null while it is open. */
    ended: text({ enum: SESSION_ENDS }),
    product: jsonb()
      .$type<{
        driver: string;
        name: string;
        version: string | null;
        tried: boolean;
        tools?: ToolCallsSaid | undefined;
      }>()
      .notNull(),
    model: text(),
    effort: text(),
    /** Whether the conversation of the session before was gone on with. */
    resumed: boolean().notNull(),
    machine: jsonb().$type<{ name: string; os: string; user: string }>().notNull(),
    /** The number of its last event; 0 for none. */
    events: integer().notNull().default(0),
    lastEventAt: instant(),
    /**
     * What its agent is at (ADR-0332), folded from its events as they arrive: the turn under
     * way, the sub-agents at work and when the last of either ended, and the number of the last
     * event it was folded from: another than `events`, and it is an old word. Null for a session
     * with no event since the console keeps it, and none to carry from the one before.
     */
    work: jsonb().$type<SessionWork>(),
    /**
     * The head of the chain its events' digests fold to (ADR-0090), by which a month that was
     * put away is checked when it is back; null for a session begun before the chain was kept.
     */
    chain: text(),
    /**
     * The numbers of its events that were sealed, in the order they were (ADR-0103): what a
     * month that was put away is held to when it is back, since a sealed event keeps nothing
     * its digest could be taken of again.
     */
    sealed: integer().array().notNull().default(sql`'{}'::integer[]`),
  },
  (table) => [
    index("sessions_person_idx").on(table.personId, table.startedAt),
    // One session of an account is open at a time: a new one takes the open one over.
    uniqueIndex("sessions_open_key").on(table.personId).where(sql`${table.endedAt} is null`),
    check(
      "sessions_ended_check",
      sql`(${table.endedAt} is null) = (${table.ended} is null) and (${table.ended} is null or ${table.ended} in (${sql.raw(literals(SESSION_ENDS))}))`,
    ),
    check("sessions_month_check", sql`${table.month} ~ '^[0-9]{4}-[0-9]{2}$'`),
  ],
);

/**
 * One event of a session's transcript: a whole block, numbered per session by the runner. The
 * row keeps the beginning of a long text and names the whole by its hash in the month's blobs.
 * A sealed event keeps its number, its kind and its time, and who sealed it, when and why in
 * place of what it held.
 */
const eventsNamed = (name: "events") =>
  transcript.table(
    name,
    {
      month: text().notNull(),
      sessionId: uuid().notNull(),
      n: integer().notNull(),
      /** The agent account, so that a month read alone says whose each event is. */
      personId: uuid().notNull(),
      kind: text({ enum: TRANSCRIPT_KINDS }).notNull(),
      /** When it happened, as the runner's clock had it; and when the console received it. */
      at: instant().notNull(),
      receivedAt: instant().notNull(),
      text: text().notNull(),
      /** The hash and the size of the whole text, where the row keeps its beginning alone. */
      textSha256: text(),
      textSize: integer(),
      data: jsonb().$type<Record<string, string | number | boolean | null>>().notNull(),
      /** The pictures of the block, as their uploads were kept. */
      files: jsonb()
        .$type<{ id: string; name: string; size: number; contentType: string; sha256: string }[]>()
        .notNull(),
      sealedAt: instant(),
      sealedById: uuid(),
      sealedReason: text(),
      /**
       * The digest of what the event held when it arrived (ADR-0090), a link of its session's
       * chain: kept when the event is sealed, so that the chain holds over what was taken out.
       */
      digest: text(),
    },
    (table) => [
      primaryKey({ columns: [table.month, table.sessionId, table.n] }),
      // Whether anything else of the month says the same long text, asked before its bytes go.
      index("events_text_idx").on(table.textSha256).where(sql`${table.textSha256} is not null`),
    ],
  );
export const transcriptEvents = eventsNamed("events");

/** A picture a session's runner handed in, before an event names it: of that session alone. */
const filesNamed = (name: "files") =>
  transcript.table(
    name,
    {
      month: text().notNull(),
      id: uuid().notNull(),
      sessionId: uuid().notNull(),
      personId: uuid().notNull(),
      name: text().notNull(),
      size: integer().notNull(),
      contentType: text().notNull(),
      sha256: text().notNull(),
      createdAt: instant().notNull(),
    },
    (table) => [
      primaryKey({ columns: [table.month, table.id] }),
      index("files_session_idx").on(table.month, table.sessionId, table.createdAt),
    ],
  );
export const transcriptFiles = filesNamed("files");

/**
 * The bytes of a month of the transcript, where the store is the database's: the long texts and
 * the pictures, under their hash, apart from the board's files (`blobs`).
 */
const blobsNamed = (name: "blobs") =>
  transcript.table(
    name,
    {
      month: text().notNull(),
      sha256: text().notNull(),
      size: integer().notNull(),
      bytes: bytea().notNull(),
      createdAt: instant().notNull(),
    },
    (table) => [primaryKey({ columns: [table.month, table.sha256] })],
  );
export const transcriptBlobs = blobsNamed("blobs");

/** The tables that hold the transcript of a month: those of every month together, or one month's own. */
export interface TranscriptTables {
  readonly events: typeof transcriptEvents;
  readonly files: typeof transcriptFiles;
  readonly blobs: typeof transcriptBlobs;
}

/**
 * The tables of one month under the names they have of their own (`events_2026_11`), by which a
 * month that was put away, detached and still in the database, is read and written as one that
 * is attached is.
 */
export const transcriptTablesNamed = (names: {
  readonly events: string;
  readonly files: string;
  readonly blobs: string;
}): TranscriptTables => ({
  events: eventsNamed(names.events as "events"),
  files: filesNamed(names.files as "files"),
  blobs: blobsNamed(names.blobs as "blobs"),
});

/**
 * A secret of an agent account's store (ADR-0087): a named value, sealed with the console's
 * key, which the account alone reads back; a supervisor seeds one write-only and removes one.
 * The value is never here in the clear, and never in a log.
 */
export const agentSecrets = pgTable(
  "agent_secrets",
  {
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** What the account calls it: lowercase letters, digits, dots, hyphens and underscores (`git.token`). */
    name: text().notNull(),
    /** The value, sealed for this account and this name: moved to another row, it opens for nobody. */
    sealed: text().notNull(),
    /** The day the value ends on, where it is known to: a product's long-lived token, say; null otherwise. */
    expiresOn: date(),
    /** Whether a supervisor set it, where the account did otherwise. */
    seeded: boolean().notNull().default(false),
    setById: uuid().references(() => people.id),
    setAt: instant().notNull(),
    /** The day the account was told that the value's day is near; null until then, and again when the value is set anew. */
    warnedOn: date({ mode: "string" }),
    /**
     * The host the secret belongs to (ADR-0208): the host of the page it was first typed into
     * or kept from, which the account's browser types it at and at no other; null until then.
     * It stays when the value is set anew, and the account alone says another.
     */
    host: text(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.personId, table.name] })],
);

/**
 * The account's record of its secret store (ADR-0087): every time a secret was set, read or
 * removed, and a sign-in with it approved or that approval taken back (ADR-0331), by whom and
 * through which agent, and whether it was seeded; the name, never the value. Read by the
 * account's supervisors. Not an event of the board's feed.
 */
export const agentSecretAccesses = pgTable(
  "agent_secret_accesses",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    name: text().notNull(),
    action: text({ enum: SECRET_ACCESSES }).notNull(),
    /** Who did it: the account itself, or a supervisor. */
    actorId: uuid().references(() => people.id),
    /** The agent a supervisor did it through, when they acted with a token (ADR-0056); null when they did it themselves. */
    agent: text(),
    seeded: boolean().notNull().default(false),
    /** The sign-in approved or taken back, as its approval says it; null for anything else done. */
    host: text(),
    within: text(),
    /** Where the value was said (ADR-0398): a project or a part of the console by its address, or a messenger; null for anything else done. */
    place: text(),
    /** The member it was said to there, where it was to one: kept as a reference, so that no name of them outlasts them (ADR-0352). */
    toId: uuid().references(() => people.id),
    createdAt: createdAt(),
  },
  (table) => [
    index("agent_secret_accesses_person_idx").on(table.personId, table.id),
    check(
      "agent_secret_accesses_action_check",
      sql`${table.action} in (${sql.raw(literals(SECRET_ACCESSES))})`,
    ),
  ],
);

/**
 * A sign-in a supervisor approved for an agent account (ADR-0331): the account's browser types
 * this secret into a frame of `host` within a page of `within`, and nothing wider. It goes with
 * the secret, stays when the secret's value is set anew, and is deleted when it is taken back.
 */
export const agentSecretApprovals = pgTable(
  "agent_secret_approvals",
  {
    id: id(),
    personId: uuid().notNull(),
    name: text().notNull(),
    host: text().notNull(),
    within: text().notNull(),
    /** Who approved it, and the agent they did it through when they acted with a token (ADR-0056). */
    approvedById: uuid().references(() => people.id),
    agent: text(),
    createdAt: instant().notNull(),
  },
  (table) => [
    foreignKey({
      name: "agent_secret_approvals_secret_fk",
      columns: [table.personId, table.name],
      foreignColumns: [agentSecrets.personId, agentSecrets.name],
    }).onDelete("cascade"),
    uniqueIndex("agent_secret_approvals_sign_in_key").on(
      table.personId,
      table.name,
      table.host,
      table.within,
    ),
  ],
);

/**
 * A secret a member offers an agent account (ADR-0169): kept apart from the account's store
 * until the account takes it or leaves it. The value is sealed for the account and this offer,
 * answered to nobody, and gone, `sealed` null, once the offer no longer waits: taken, left, or
 * its days run out. The row stays as the account's record of what it was offered, by whom and
 * what became of it, read by the account and its supervisors: the name and the note, never a
 * value. Not an event of the board's feed.
 */
export const agentSecretOffers = pgTable(
  "agent_secret_offers",
  {
    id: id(),
    /** The account it is offered to. */
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The name the offerer proposes: the account keeps it under this one, or under another it says. */
    name: text().notNull(),
    /** The value, sealed for this account and this offer; null once the offer no longer waits. */
    sealed: text(),
    /** What it is for, in a line of the offerer's own words; null where they said nothing. */
    note: text(),
    /** The day the value ends on, where the offerer says one; null otherwise. */
    expiresOn: date(),
    /** Who offered it, and the agent they did it through when they acted with a token (ADR-0056). */
    offeredById: uuid().references(() => people.id),
    agent: text(),
    state: text({ enum: SECRET_OFFER_STATES }).notNull().default("waiting"),
    /** The name the account keeps it under, once taken. */
    takenAs: text(),
    /** Until when it waits. */
    endsAt: instant().notNull(),
    /** When the account took or left it, or its days were found run out. */
    decidedAt: instant(),
    createdAt: instant().notNull(),
  },
  (table) => [
    index("agent_secret_offers_person_idx").on(table.personId, table.createdAt),
    check(
      "agent_secret_offers_state_check",
      sql`${table.state} in (${sql.raw(literals(SECRET_OFFER_STATES))})`,
    ),
    // Only an offer that waits holds a value.
    check(
      "agent_secret_offers_sealed_check",
      sql`(${table.state} = 'waiting') = (${table.sealed} is not null)`,
    ),
  ],
);

/**
 * The unit of work and of permission (ADR-0008): a project holds its board, names its skills,
 * and lists its people with a role each. Its key is what paths and the command say, and does
 * not change.
 */
export const projects = pgTable(
  "projects",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    key: text().notNull(),
    name: text().notNull(),
    description: text().notNull().default(""),
    /** Who is a member: every member of the workspace, or only those listed. */
    visibility: text({ enum: PROJECT_VISIBILITIES }).notNull().default("private"),
    /** The address of the project's skills at the SkillCDN deployment, canonical; null for the organization's. */
    skillsAddress: text(),
    /** The project's mark: a colour by name, and a symbol; null for the ones chosen from its key and its name. */
    color: text({ enum: COLOR_NAMES }),
    symbol: text(),
    /** An icon of the console's pack shown in the symbol's place (ADR-0142), by its name; null for none. */
    glyph: text(),
    /** The project's own image for its mark: the hash the blob store keeps it by, and its media type; null for none. */
    iconSha256: text(),
    iconContentType: text(),
    /** The pack token a person made at the deployment for a private pack (ADR-0028), sealed with the console's secret, and when it was set; null for none. */
    packToken: text(),
    packTokenSetAt: instant(),
    /** The number the next task gets: tasks are numbered per project, for people to say. */
    nextTaskNumber: integer().notNull().default(1),
    /** When the project was archived (ADR-0193): out of the listings and written in by nobody, its record and its key kept; null while it is in use. */
    archivedAt: instant(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("projects_key_key").on(table.workspaceId, table.key),
    check(
      "projects_visibility_check",
      sql`${table.visibility} in (${sql.raw(literals(PROJECT_VISIBILITIES))})`,
    ),
    check(
      "projects_color_check",
      sql`${table.color} is null or ${table.color} in (${sql.raw(literals(COLOR_NAMES))})`,
    ),
    check(
      "projects_icon_check",
      sql`(${table.iconSha256} is null) = (${table.iconContentType} is null)`,
    ),
    check(
      "projects_pack_token_check",
      sql`(${table.packToken} is null) = (${table.packTokenSetAt} is null)`,
    ),
  ],
);

/** A person listed in a project, with what they are in it. Rows go with their project or their person. */
export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** An owner configures the project, a member works on it. */
    role: text({ enum: PROJECT_ROLES }).notNull().default("member"),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ name: "project_members_pkey", columns: [table.projectId, table.personId] }),
    index("project_members_person_idx").on(table.personId),
    check(
      "project_members_role_check",
      sql`${table.role} in (${sql.raw(literals(PROJECT_ROLES))})`,
    ),
  ],
);

/**
 * A category tasks are sorted into (ADR-0019): the workspace's own word for a kind of work,
 * engineering, product, design, kept by an administrator. Its key is what the command and the
 * filters say, and does not change; a category no task uses may be removed.
 */
export const categories = pgTable(
  "categories",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    key: text().notNull(),
    name: text().notNull(),
    /** One of the names the pages paint a category in; never a value typed by hand. */
    color: text({ enum: CATEGORY_COLORS }).notNull().default("gray"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("categories_key_key").on(table.workspaceId, table.key),
    check("categories_color_check", sql`${table.color} in (${sql.raw(literals(CATEGORY_COLORS))})`),
  ],
);

/**
 * A goal of a project's roadmap (ADR-0019): what the project works towards, by when, and how it
 * stands; the tasks that work towards it say how far it is. Set and changed by an owner.
 */
export const goals = pgTable(
  "goals",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    title: text().notNull(),
    /** Markdown, bounded at the edge; shown as text, never as HTML. */
    body: text().notNull().default(""),
    state: text({ enum: GOAL_STATES }).notNull().default("planned"),
    /** The day the work towards the goal is meant to begin, or none: a goal is planned in days as a task is (ADR-0026). */
    startsOn: date({ mode: "string" }),
    /** The day the goal is meant to be reached by, or none: a plan is made in days. */
    dueOn: date({ mode: "string" }),
    /** The category the goal is sorted into, as a task is; null for none. */
    categoryId: uuid().references(() => categories.id),
    createdById: uuid()
      .notNull()
      .references(() => people.id),
    /** The agent the goal was set through (ADR-0056), or null when a person set it themselves. */
    agent: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("goals_project_state_idx").on(table.projectId, table.state),
    index("goals_category_idx").on(table.categoryId),
    check("goals_state_check", sql`${table.state} in (${sql.raw(literals(GOAL_STATES))})`),
  ],
);

/** A unit of work on the board of a project. */
export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    number: integer().notNull(),
    title: text().notNull(),
    /** Markdown, bounded at the edge; shown as text, never as HTML. */
    body: text().notNull().default(""),
    state: text({ enum: TASK_STATES }).notNull().default("idea"),
    priority: text({ enum: TASK_PRIORITIES }).notNull().default("normal"),
    /** The person the task is on, which is who wrote it unless it is handed over: one, where the workers (`task_workers`) are any number. */
    ownerId: uuid()
      .notNull()
      .references(() => people.id),
    /** The agent the task was written through (ADR-0056), or null when a person wrote it themselves; the owner may have changed since. */
    agent: text(),
    /**
     * The member who judges the task when it is up for review (ADR-0215), or null where none is
     * named, which leaves the verdict with its owner.
     */
    reviewerId: uuid().references(() => people.id),
    /** The task this one is part of, for a breakdown. */
    parentId: uuid().references((): AnyPgColumn => tasks.id),
    /** The category the task is sorted into, or none; a category in use cannot be removed. */
    categoryId: uuid().references(() => categories.id),
    /** The goal of the project's roadmap the task works towards, or none. */
    goalId: uuid().references(() => goals.id),
    /** The plan (ADR-0019): the day the work is meant to begin, and the day it is due, in days. */
    startsOn: date({ mode: "string" }),
    dueOn: date({ mode: "string" }),
    /**
     * What happened, kept by the board itself: when the task was first moved past ready, and
     * when it was moved to done, cleared when it is moved back out of done.
     */
    startedAt: instant(),
    doneAt: instant(),
    /** When the task was put away (ADR-0029): out of the listings, the board and the calendar, open by its number; null while current. */
    archivedAt: instant(),
    /** Repositories, pull requests, documents: `https` URLs with a label, as the API checked them. */
    links: jsonb().$type<RestTaskLink[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("tasks_project_number_key").on(table.projectId, table.number),
    index("tasks_project_state_idx").on(table.projectId, table.state),
    index("tasks_parent_idx").on(table.parentId),
    index("tasks_project_due_idx").on(table.projectId, table.dueOn),
    index("tasks_goal_idx").on(table.goalId),
    index("tasks_category_idx").on(table.categoryId),
    index("tasks_project_archived_idx").on(table.projectId, table.archivedAt),
    check("tasks_state_check", sql`${table.state} in (${sql.raw(literals(TASK_STATES))})`),
    check(
      "tasks_priority_check",
      sql`${table.priority} in (${sql.raw(literals(TASK_PRIORITIES))})`,
    ),
  ],
);

/**
 * The people at work on a task (ADR-0037): any number, each once, in the order they came to
 * it; the owner stays one, on the task's row. A person who may work in the project, checked
 * when they are put on the task; a run taking the task puts its person on it.
 */
export const taskWorkers = pgTable(
  "task_workers",
  {
    taskId: uuid()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    addedAt: createdAt(),
  },
  (table) => [
    primaryKey({ name: "task_workers_pkey", columns: [table.taskId, table.personId] }),
    index("task_workers_person_idx").on(table.personId),
  ],
);

/**
 * What a member made of one task for themselves (ADR-0157): `following`, told of everything
 * that happens on it whatever their settings say, or `muted`, told of nothing of it but a
 * comment that names them (ADR-0338). No row for a task they are told of as their settings say.
 */
export const taskFollows = pgTable(
  "task_follows",
  {
    taskId: uuid()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    state: text({ enum: TASK_FOLLOW_STATES }).notNull(),
    updatedAt: instant().notNull(),
  },
  (table) => [
    primaryKey({ name: "task_follows_pkey", columns: [table.taskId, table.personId] }),
    index("task_follows_person_idx").on(table.personId),
  ],
);

/**
 * Which account at a messenger is a member's (ADR-0164), as a plugin that holds
 * `people:accounts` said it: the messenger by its name (`slack`), the workspace there and the
 * account by the ids the messenger gives them. One member for an account, and one account of a
 * member in a workspace. The plugin that said it is kept with it, and it counts only while that
 * plugin is enabled and still holds the capability: an agent account's runner asks by it whether
 * a supervisor wrote, so nothing else writes a row here, a person, a message or a name least of
 * all. Every change is an event of the workspace.
 */
export const messengerAccounts = pgTable(
  "messenger_accounts",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    messenger: text().notNull(),
    /** The workspace at the messenger, by the messenger's id for it. */
    team: text().notNull(),
    /** The account there, by the messenger's id for it. */
    account: text().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The plugin that said it, by key. */
    plugin: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("messenger_accounts_account_key").on(
      table.workspaceId,
      table.messenger,
      table.team,
      table.account,
    ),
    uniqueIndex("messenger_accounts_person_key").on(
      table.workspaceId,
      table.messenger,
      table.team,
      table.personId,
    ),
    index("messenger_accounts_person_idx").on(table.personId),
  ],
);

/**
 * A notification (ADR-0157): one event of the feed that one member is told of, under the kind
 * that says why, made by the worker as it reads the feed, once for a member and an event.
 * What happened is the event's own; the row names the thing it is of, so that it is read only
 * while the member may still see that thing, and says whether they read it. `woken` is the
 * console having told the member itself, by a wake of its agent account: a plugin that carries
 * notifications elsewhere carries that one to nobody, and it is read as it is made, since the
 * wake said it. Kept for a time and then let go: the
 * record is the feed.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    eventId: bigint({ mode: "number" })
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
    /** Whether the member is told because they follow the task, whatever their settings say. */
    followed: boolean().notNull().default(false),
    woken: boolean().notNull().default(false),
    projectId: uuid().references(() => projects.id, { onDelete: "cascade" }),
    taskId: uuid().references(() => tasks.id, { onDelete: "cascade" }),
    decisionId: uuid().references(() => decisions.id, { onDelete: "cascade" }),
    /** Whom it is about: an agent account, for one of how it stands, or the member themselves, for one of a token of theirs. */
    aboutId: uuid().references(() => people.id, { onDelete: "cascade" }),
    createdAt: instant().notNull(),
    readAt: instant(),
  },
  (table) => [
    uniqueIndex("notifications_person_event_key").on(table.personId, table.eventId),
    index("notifications_person_idx").on(table.personId, table.createdAt),
    // Those a member has not read are counted with every answer of who is signed in.
    index("notifications_unread_idx").on(table.personId).where(sql`${table.readAt} is null`),
    index("notifications_event_idx").on(table.eventId),
    index("notifications_created_idx").on(table.createdAt),
  ],
);

/**
 * One agent at work on one task for one person: begun when the agent takes the task, grown by
 * what it reports and hands in, waiting while a decision it raised waits, and over when the
 * agent says so or a person gives up on it.
 */
export const runs = pgTable(
  "runs",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    taskId: uuid()
      .notNull()
      .references(() => tasks.id),
    /** The person the agent acts for. */
    personId: uuid()
      .notNull()
      .references(() => people.id),
    /** The token the agent presented, while it exists: which of the person's agents. */
    tokenId: uuid().references(() => tokens.id, { onDelete: "set null" }),
    /**
     * The session of an agent account's runner the run was begun in (ADR-0086), by its id in the
     * transcript's own schema: named, never referenced, so that a month of the transcript is
     * moved without the board.
     */
    sessionId: uuid(),
    /** What the agent calls itself. */
    agent: text().notNull(),
    status: text({ enum: RUN_STATUSES }).notNull().default("running"),
    /**
     * The state the take found the task in (ADR-0114): what a run given up puts the task back
     * to. A run that took another over keeps what that one found; a run from before the state
     * was kept has none, and gives the task back as ready.
     */
    taskStateBefore: text({ enum: TASK_STATES }),
    /** What the agent said when the run ended: Markdown. */
    summary: text(),
    startedAt: instant().notNull(),
    endedAt: instant(),
    /**
     * When the agent was last heard from: the start, a report, a hand-in, a question. The board
     * cannot know whether an agent still runs (ADR-0020); this is what it knows.
     */
    lastHeardAt: instant().notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("runs_task_idx").on(table.taskId),
    index("runs_project_status_idx").on(table.projectId, table.status),
    // And the newest first of a project, which `migrate` builds (`BUILT_INDEXES`, as below on `events`).
    check("runs_status_check", sql`${table.status} in (${sql.raw(literals(RUN_STATUSES))})`),
    check(
      "runs_task_state_before_check",
      sql`${table.taskStateBefore} in (${sql.raw(literals(TASK_STATES))})`,
    ),
  ],
);

/** What an agent reported while at work: Markdown, bounded at the edge. */
export const reports = pgTable(
  "reports",
  {
    id: id(),
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("reports_run_idx").on(table.runId)],
);

/**
 * What a run handed in: a link, as the API checked it, or a file the console keeps, whose bytes
 * are in the blob store under their hash. A link has its `url`; a file has its name, its size,
 * its media type and its hash, and nothing else.
 */
export const artifacts = pgTable(
  "artifacts",
  {
    id: id(),
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    kind: text({ enum: ARTIFACT_KINDS }).notNull().default("link"),
    url: text(),
    label: text(),
    fileName: text(),
    fileSize: integer(),
    contentType: text(),
    sha256: text(),
    createdAt: createdAt(),
  },
  (table) => [
    index("artifacts_run_idx").on(table.runId),
    check("artifacts_kind_check", sql`${table.kind} in (${sql.raw(literals(ARTIFACT_KINDS))})`),
    check(
      "artifacts_shape_check",
      sql`(${table.kind} = 'link' and ${table.url} is not null) or (${table.kind} = 'file' and ${table.fileName} is not null and ${table.fileSize} is not null and ${table.contentType} is not null and ${table.sha256} is not null)`,
    ),
  ],
);

/**
 * A word in the discussion on a task (ADR-0024): Markdown by a person, or by their agent, in
 * the task's project. Never rewritten and never deleted: a mistake is corrected in the next one.
 */
export const comments = pgTable(
  "comments",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    taskId: uuid()
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    authorId: uuid()
      .notNull()
      .references(() => people.id),
    /** The agent the author wrote through, when they did; null when a person wrote it themselves. */
    agent: text(),
    body: text().notNull(),
    /** Whom the body names (ADR-0338), as it was read when it was written: each spelling once, in order, and where it stands. */
    mentions: jsonb().$type<readonly CommentMention[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (table) => [index("comments_task_idx").on(table.taskId, table.createdAt)],
);

/** A file put in a comment, kept as a run's file is: its name, its size, its media type and its hash. */
export const commentFiles = pgTable(
  "comment_files",
  {
    id: id(),
    commentId: uuid()
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    fileName: text().notNull(),
    fileSize: integer().notNull(),
    contentType: text().notNull(),
    sha256: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("comment_files_comment_idx").on(table.commentId)],
);

/**
 * The bytes of files handed in, put in comments or on decisions, or attached to pages, under their SHA-256: the
 * PostgreSQL implementation of the blob-store port, for the smallest install. The rows that
 * name a hash are what refers to a row here; the table is not the model, and the bucket writes
 * nothing here, reading only what was kept before it (ADR-0016).
 */
export const blobs = pgTable("blobs", {
  sha256: text().primaryKey(),
  size: integer().notNull(),
  bytes: bytea().notNull(),
  createdAt: createdAt(),
});

/**
 * A question that needs a person: the options, who raised it, and the answer with who gave it
 * and when. A decision without an answer waits; the index finds those.
 */
export const decisions = pgTable(
  "decisions",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    /** The task the decision is about, when it is about one. */
    taskId: uuid().references(() => tasks.id),
    /** The run that raised it, when an agent asked; the run waits until the answer. */
    runId: uuid().references(() => runs.id),
    question: text().notNull(),
    /** Markdown: what a person needs to know to answer. */
    body: text().notNull().default(""),
    /** Each with an id an answer names and the label a person reads, as the API checked them. */
    options: jsonb().$type<RestDecisionOption[]>().notNull(),
    /** How often what it asks was changed while it waited: an answer names the one it is to. */
    revision: integer().notNull().default(0),
    /** What an agent account may not do on its own word (ADR-0374): what it costs, or what cannot be undone. Null on every other. */
    cost: text(),
    raisedById: uuid()
      .notNull()
      .references(() => people.id),
    /** The first of those to answer (ADR-0042): the raiser, unless others of the project were named. */
    deciderId: uuid()
      .notNull()
      .references(() => people.id),
    /** Everyone the decision is addressed to (ADR-0057), the first being `deciderId`: each finds it among their decisions, and the first answer ends it. */
    deciderIds: uuid().array().notNull().default(sql`'{}'::uuid[]`),
    answeredById: uuid().references(() => people.id),
    /** The agent the answer came through (ADR-0056), or null when the person answered themselves. */
    answeredAgent: text(),
    /** Whether the account that asked wrote down the answer it was given elsewhere (ADR-0374): `answeredById` is whose word it was. */
    answerRelayed: boolean().notNull().default(false),
    /** The id of the chosen option. */
    answer: text(),
    /** The rationale given with the answer: Markdown. */
    answerNote: text(),
    answeredAt: instant(),
    /** What followed the decision, written afterwards: Markdown; null until someone writes it (ADR-0009). */
    outcome: text(),
    /** Who wrote what followed, the agent they wrote it through (null when themselves) and when (ADR-0056); null until written, cleared with it. */
    outcomeById: uuid().references(() => people.id),
    outcomeAgent: text(),
    outcomeAt: instant(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("decisions_project_open_idx").on(table.projectId, table.answeredAt),
    index("decisions_decider_open_idx").on(table.deciderId, table.answeredAt),
    index("decisions_deciders_idx").using("gin", table.deciderIds),
    index("decisions_task_idx").on(table.taskId),
    index("decisions_run_idx").on(table.runId),
  ],
);

/**
 * A file put on a decision when it was raised (ADR-0055), kept as a comment's file is: its
 * name, its size, its media type and its hash. Rows go with their decision.
 */
export const decisionFiles = pgTable(
  "decision_files",
  {
    id: id(),
    decisionId: uuid()
      .notNull()
      .references(() => decisions.id, { onDelete: "cascade" }),
    fileName: text().notNull(),
    fileSize: integer().notNull(),
    contentType: text().notNull(),
    sha256: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("decision_files_decision_idx").on(table.decisionId)],
);

/**
 * A page of Markdown in a project (ADR-0009), under a path that is its address and does not
 * change. The row is the latest version, kept here so that a folder and a search read one
 * table; every version is in `document_versions`. Archived rather than deleted.
 */
export const documents = pgTable(
  "documents",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    /** The project the page belongs to; null for a page of the workspace's own, which is its rules alone (ADR-0023). */
    projectId: uuid().references(() => projects.id),
    /** Segments of lowercase letters, digits and hyphens, separated by slashes, as the package checks them. */
    path: text().notNull(),
    title: text().notNull(),
    /** Markdown, bounded at the edge; shown as text or rendered to elements, never as HTML. */
    body: text().notNull().default(""),
    /** The number of the latest version, from 1. */
    version: integer().notNull().default(1),
    createdById: uuid()
      .notNull()
      .references(() => people.id),
    /** Who wrote the latest version, and the agent they wrote it through, or null. */
    updatedById: uuid()
      .notNull()
      .references(() => people.id),
    agent: text(),
    /** When the page was archived; null while it is current. */
    archivedAt: instant(),
    /** The words of the title and the body, for the database's own search; the database keeps it. */
    search: tsvector()
      .notNull()
      .generatedAlwaysAs(sql`to_tsvector('simple', "title" || ' ' || "body")`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("documents_path_key").on(table.projectId, table.path),
    // One page of the workspace's own per path: the index above lets nulls repeat.
    uniqueIndex("documents_workspace_path_key")
      .on(table.workspaceId, table.path)
      .where(sql`${table.projectId} is null`),
    index("documents_project_archived_idx").on(table.projectId, table.archivedAt),
    index("documents_search_idx").using("gin", table.search),
    // The workspace's own pages are its rules, until a decision widens them.
    check(
      "documents_workspace_page_check",
      sql`${table.projectId} is not null or ${table.path} = 'rules'`,
    ),
  ],
);

/** Every version of a page: the title and the body as they were, who wrote them, through which agent, when. */
export const documentVersions = pgTable(
  "document_versions",
  {
    id: id(),
    documentId: uuid()
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    authorId: uuid()
      .notNull()
      .references(() => people.id),
    agent: text(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("document_versions_number_key").on(table.documentId, table.number)],
);

/**
 * A link to a page by its path, as a document, a task or a decision of the project made it in
 * its text: kept both ways, so that a page says what refers to it. The target is a path and
 * not a row, since a link may name a page that is not written yet. Rows are replaced whenever
 * the source's text is written.
 */
export const documentLinks = pgTable(
  "document_links",
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    sourceKind: text({ enum: LINK_SOURCES }).notNull(),
    sourceId: uuid().notNull(),
    targetPath: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      name: "document_links_pkey",
      columns: [table.projectId, table.sourceKind, table.sourceId, table.targetPath],
    }),
    index("document_links_target_idx").on(table.projectId, table.targetPath),
    check(
      "document_links_source_check",
      sql`${table.sourceKind} in (${sql.raw(literals(LINK_SOURCES))})`,
    ),
  ],
);

/** A file attached to a page, as a run hands one in: its name, size and type, and the hash its bytes are kept under. */
export const documentFiles = pgTable(
  "document_files",
  {
    id: id(),
    documentId: uuid()
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    label: text(),
    fileName: text().notNull(),
    fileSize: integer().notNull(),
    contentType: text().notNull(),
    sha256: text().notNull(),
    addedById: uuid()
      .notNull()
      .references(() => people.id),
    agent: text(),
    createdAt: createdAt(),
  },
  (table) => [index("document_files_document_idx").on(table.documentId)],
);

/**
 * An agent asking to connect (ADR-0011): the `code` a person approves, the SHA-256 of the
 * secret the command claims the token with (`secret_hash`), what the agent calls itself, the
 * address the request came from (`client_address`, as the trusted proxies resolve it; null when
 * the console could not tell), by whose network they are counted (ADR-0047), and the approval
 * once given: who, what the token is to be called, and for how many days (null, once approved,
 * for a token that does not expire). The row goes when the token is claimed or the request
 * expires; the token itself is never here.
 */
export const connectRequests = pgTable(
  "connect_requests",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    code: text().notNull(),
    secretHash: text().notNull(),
    agent: text().notNull(),
    /** What it asks to be (ADR-0084): an agent of whoever approves it, with a token of theirs, or the approver themselves, the command signed in as the account with a session of its own. */
    as: text({ enum: CONNECT_AS }).notNull().default("agent"),
    clientAddress: text(),
    /** The place of that address, as a trusted proxy named it, and what the client called itself (ADR-0240); each null when unknown. */
    clientCountry: text(),
    clientRegion: text(),
    clientCity: text(),
    userAgent: text(),
    approvedById: uuid().references(() => people.id, { onDelete: "cascade" }),
    name: text(),
    tokenDays: integer(),
    approvedAt: instant(),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("connect_requests_code_key").on(table.workspaceId, table.code),
    uniqueIndex("connect_requests_secret_hash_key").on(table.secretHash),
    index("connect_requests_expires_idx").on(table.expiresAt),
    check("connect_requests_as_check", sql`${table.as} in (${sql.raw(literals(CONNECT_AS))})`),
  ],
);

/**
 * The tickets the front door issued for this workspace and nobody read yet, where the deployment
 * holds several and people sign in at its front door (ADR-0362). A row is what its ticket is good
 * by: the front door has it written once a provider said who signed in, the first reading of the
 * ticket deletes it, and a ticket with no row signs nobody in, whatever sealed it. Nothing of who
 * signs in, and never the ticket. A row nobody read goes once past its end, when a later ticket is
 * issued or read.
 */
export const signInTickets = pgTable(
  "sign_in_tickets",
  {
    /** A digest of the ticket as it was sealed: the row is that ticket's, and no other's. */
    id: uuid().primaryKey(),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("sign_in_tickets_expires_idx").on(table.expiresAt)],
);

/**
 * A project's pack asking to be connected at the deployment (ADR-0036): what the person was
 * shown, the code and the page, the secret the deployment handed the console to claim the token
 * with, sealed with the console's secret, who asked, and until when. One at a time per project;
 * the row goes when the token is claimed, when the request ends, or when an owner gives it up.
 * The token goes to the project's row, sealed, and is never here.
 */
export const packConnects = pgTable(
  "pack_connects",
  {
    projectId: uuid()
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** The address asked to connect, canonical. */
    address: text().notNull(),
    code: text().notNull(),
    url: text().notNull(),
    secret: text().notNull(),
    intervalSeconds: integer().notNull(),
    startedById: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("pack_connects_expires_idx").on(table.expiresAt)],
);

/** The same for the workspace's own token (ADR-0036): one request at a time for the organization's pack. */
export const workspacePackConnects = pgTable(
  "workspace_pack_connects",
  {
    workspaceId: uuid()
      .primaryKey()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    address: text().notNull(),
    code: text().notNull(),
    url: text().notNull(),
    secret: text().notNull(),
    intervalSeconds: integer().notNull(),
    startedById: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("workspace_pack_connects_expires_idx").on(table.expiresAt)],
);

/**
 * Where the workspace reads who is in (ADR-0242, ADR-0243): a row per provider whose directory
 * is read, the organization at the git host from its first reading on, the Workspace's directory
 * at Google from when an administrator connects it or the console first tells them it is not
 * connected. How its readings stand: when it was last read whole and how many it listed, since
 * when every reading failed and why, and when the administrators were told of how it stands now.
 * For the Workspace's, the grant it is read with, Google's refresh token sealed with the
 * deployment's secret, never logged nor answered; the Google account that gave it; the domain
 * it was given for; who connected it and when.
 */
export const memberDirectories = pgTable(
  "member_directories",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    host: text({ enum: PROVIDER_KEYS }).notNull(),
    /** Google's refresh token, sealed for `directory-grant`; null while not connected. */
    token: text(),
    /** The address of the Google account that gave the grant. */
    account: text(),
    /** The Workspace domain the grant was given for. */
    domain: text(),
    connectedById: uuid().references(() => people.id, { onDelete: "set null" }),
    connectedAt: instant(),
    readAt: instant(),
    members: integer(),
    failingSince: instant(),
    failure: text(),
    /** When the administrators were told of how it stands now: a failing streak, a grant taken back, not being connected; null while nothing is told of it. */
    toldAt: instant(),
    updatedAt: instant().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.host] }),
    check(
      "member_directories_host_check",
      sql`${table.host} in (${sql.raw(literals(PROVIDER_KEYS))})`,
    ),
  ],
);

/**
 * The feeds' order (ADR-0125), a schema of its own that nobody but the console's role may use.
 * A role that may use a schema may lock a table in it without any right on the table: a
 * statement prepared over it holds a lock until its transaction ends, and some statements queue
 * for the table alone before they are refused. A plugin's role may use `public`; it cannot so
 * much as name what is in here.
 */
export const feedOrder = pgSchema("feed_order");

/**
 * The order of the board's feed (ADR-0125): a table that holds no row and never will, which its
 * constraint sees to. It is there to be locked. Whatever writes an event locks it shared, `ROW
 * SHARE`, until its transaction ends, and whoever reads the feed by number asks for it alone,
 * `EXCLUSIVE` and never waiting, which it is given only while no writer is under way. A table
 * and not an advisory lock, which any role of the database may take, a plugin's own among them.
 * Never altered while a console runs: a change of it would wait for the writers, and every
 * writer after it behind it.
 */
export const eventsOrder = feedOrder.table("events", { nothing: boolean() }, () => [
  check("events_empty", sql`false`),
]);

/**
 * Everything that happened to the board, in order: the live feed and the audit trail. Append
 * only, but for the names of a member who was erased, which the erasure takes out of `data`
 * (ADR-0352). Numbered rather than keyed by uuid, since the feed is read from a point on and a number
 * says where; the row's own time is kept for people.
 */
export const events = pgTable(
  "events",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    /** The project it happened in; null for what happened to the workspace itself. */
    projectId: uuid().references(() => projects.id),
    kind: text().notNull(),
    /** Who did it; nobody for the console itself. */
    actorId: uuid().references(() => people.id),
    /** The agent the actor acted as, when they acted with a token: what it calls itself. */
    agent: text(),
    taskId: uuid().references(() => tasks.id),
    decisionId: uuid().references(() => decisions.id),
    /** The run it is about, for what an agent did. */
    runId: uuid().references(() => runs.id),
    /** The document it is about. */
    documentId: uuid().references(() => documents.id),
    /** The goal it is about. */
    goalId: uuid().references(() => goals.id),
    /** The plugin that caused it (ADR-0052), by key; null for the console's own doing. */
    plugin: text(),
    /** The plugin the actor acted through (ADR-0072), by key, when one acted for them. */
    via: text(),
    /** What a feed shows without asking for the subject, as the API describes it. */
    data: jsonb().$type<RestEventData>().notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    index("events_workspace_idx").on(table.workspaceId, table.id),
    index("events_project_idx").on(table.projectId, table.id),
    index("events_task_idx").on(table.taskId),
    index("events_run_idx").on(table.runId),
    index("events_decision_idx").on(table.decisionId),
    index("events_document_idx").on(table.documentId),
    index("events_goal_idx").on(table.goalId),
    index("events_plugin_idx").on(table.workspaceId, table.plugin, table.id),
    // And `(task_id, id)`, which `migrate` builds concurrently beside the running console and
    // no migration may (`BUILT_INDEXES` in indexes.ts, ADR-0285): not declared here, so that the
    // generator never writes a migration that builds it in a transaction.
  ],
);

/**
 * A plugin an administrator enabled (ADR-0049, docs/specs/plugins/host-and-lifecycle.md,
 * "Lifecycle"): what the console keeps of it while the package comes and goes with the image. The
 * package itself is read from `PLUGINS_DIR` at boot; this row says whether it is enabled, what was
 * consented to, which board project and projects it is on, its settings without the secrets, and
 * the version and data version it was last brought to. An install whose package left the directory
 * is orphaned, and offered export and purge.
 */
export const pluginInstalls = pgTable(
  "plugin_installs",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    key: text().notNull(),
    /** The package's name on the registry, by which it is installed. */
    packageName: text().notNull(),
    /** The version last enabled or upgraded to, and the data version its records are at. */
    version: text().notNull(),
    dataVersion: integer().notNull().default(1),
    /** Enabled, disabled by an administrator, or waiting for consent to what a new version asks (checked). */
    state: text().notNull(),
    /** The capabilities consented to, as the manifest spells them. */
    consent: jsonb().$type<string[]>().notNull().default([]),
    /** The project the plugin's decisions, tasks and documents go to, or none. */
    boardProjectId: uuid().references(() => projects.id),
    /** The projects the plugin is on: `"all"`, or their keys. */
    projects: jsonb().$type<"all" | string[]>().notNull().default(sql`'"all"'::jsonb`),
    /** The settings' values, by key, without the secrets, which are in `plugin_secrets`. */
    settings: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    /** The notices that stand for everyone they are for (ADR-0337), by their keys, each by the items it stands for, with what the plugin said as it showed it. */
    notices: jsonb().$type<Record<string, NoticeItems>>().notNull().default({}),
    enabledAt: instant(),
    enabledBy: uuid().references(() => people.id),
    disabledAt: instant(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("plugin_installs_key_key").on(table.workspaceId, table.key),
    index("plugin_installs_board_idx").on(table.boardProjectId),
    check(
      "plugin_installs_state_check",
      sql`${table.state} in ('enabled', 'disabled', 'needs_consent')`,
    ),
  ],
);

/**
 * A role of a plugin given by an administrator (docs/specs/plugins/roles-and-settings.md, "Roles
 * and grants"): to a person, to the members of a project, which follows the membership, to another
 * plugin, which holds it as itself (ADR-0072), to the members of a team, which follows the
 * membership (ADR-0073), or to everyone of the workspace. Exactly one of the five, checked. A
 * plugin's grants are read on every call that names a role; an administrator holds every role
 * without a row.
 */
export const pluginGrants = pgTable(
  "plugin_grants",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    role: text().notNull(),
    personId: uuid().references(() => people.id, { onDelete: "cascade" }),
    projectId: uuid().references(() => projects.id, { onDelete: "cascade" }),
    /** The plugin the role went to (ADR-0072), by key: one that holds it as itself. */
    granteePluginKey: text(),
    /** The team the role went to (ADR-0073): its members hold it, following the membership. */
    teamId: uuid().references(() => teams.id, { onDelete: "cascade" }),
    everyone: boolean().notNull().default(false),
    createdAt: createdAt(),
    createdBy: uuid().references(() => people.id),
  },
  (table) => [
    index("plugin_grants_plugin_idx").on(table.workspaceId, table.pluginKey),
    index("plugin_grants_person_idx").on(table.personId),
    index("plugin_grants_project_idx").on(table.projectId),
    index("plugin_grants_grantee_idx").on(table.workspaceId, table.granteePluginKey),
    index("plugin_grants_team_idx").on(table.teamId),
    check(
      "plugin_grants_target_check",
      sql`((${table.personId} is not null)::int + (${table.projectId} is not null)::int + (${table.granteePluginKey} is not null)::int + (${table.teamId} is not null)::int + (${table.everyone})::int) = 1`,
    ),
  ],
);

/** What a plugin said as it showed a notice (ADR-0337): what it is about this time (`""` for nothing in particular), what stands in its words, and until when it stands, a moment as ISO 8601 writes one. */
export interface NoticeSaid {
  readonly occasion: string;
  readonly values?: Readonly<Record<string, string | number>> | undefined;
  readonly until?: string | undefined;
}

/** What a notice says to everyone it is for, by the item each is about (`""` for the one that is about none), and since when each stands. */
export type NoticeItems = Readonly<Record<string, NoticeSaid & { readonly shownAt: string }>>;

/**
 * How a member stands to a notice of a plugin (ADR-0337), for one item of it, which of several
 * things it is (`""` where the plugin names none), and one occasion of that: it was shown to
 * them by name (`shown_at`, with what it said); it is over for them, as the plugin said
 * (`cleared_at`); they closed it (`closed_at`); they were told of it, once, by the event
 * `told_event_id`, and when they last were, whatever it was about (`told_at`). No row says that
 * none of it happened. The notices themselves are the manifest's, and which stand for everyone the
 * install's (`notices`); the rows go with the plugin's purge. Under no plugin's key (`""`) are
 * the console's own (ADR-0404), told and closed the same way. The event is named by its number and
 * no reference: a constraint on `events` would hold the feed's writers while it is made.
 */
export const pluginNotices = pgTable(
  "plugin_notices",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    notice: text().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    item: text().notNull().default(""),
    occasion: text().notNull().default(""),
    shownAt: instant(),
    said: jsonb().$type<Omit<NoticeSaid, "occasion">>(),
    clearedAt: instant(),
    closedAt: instant(),
    toldEventId: bigint({ mode: "number" }),
    toldAt: instant(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.pluginKey, table.notice, table.personId, table.item],
    }),
    index("plugin_notices_person_idx").on(table.personId),
  ],
);

/**
 * What one of the console's own notices is of (ADR-0405), as the console last saw it: for which
 * reason it is broken (`what`), since when it has seen it so (`broken_at`), whatever tried again
 * or began anew meanwhile, since when it does not any more (`gone_at`), and since when it is well
 * (`well_at`), until that has lasted. One that is well, or there no more, has no row. It says neither that a notice stands nor whom
 * it is for: that is found each time it is asked.
 */
export const ownNotices = pgTable(
  "own_notices",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    notice: text().notNull(),
    item: text().notNull(),
    what: text().notNull(),
    brokenAt: instant().notNull(),
    goneAt: instant(),
    wellAt: instant(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.notice, table.item] })],
);

/**
 * A secret setting of a plugin, sealed with the deployment's secret under the purpose
 * `plugin-secret` (docs/specs/plugins/roles-and-settings.md, "Settings"): never returned by any
 * route, never handed to plugin code, used by the console where the plugin names it. Only whether
 * and when it was set is shown.
 */
export const pluginSecrets = pgTable(
  "plugin_secrets",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    name: text().notNull(),
    sealed: text().notNull(),
    setAt: instant().notNull(),
    setBy: uuid().references(() => people.id),
    /** When the secret expires, where the answer it was sealed from said so (ADR-0070); null for one that does not. */
    expiresAt: instant(),
    /** `administrator` for one an administrator set; the host of the answer it was sealed from otherwise. */
    source: text().notNull().default("administrator"),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.pluginKey, table.name] })],
);

/**
 * A value of a keyed secret setting of a plugin under one key (ADR-0111), sealed as a secret
 * setting is: the key is the plugin's or read from the answer it was sealed from, and no secret;
 * the value is never returned by any route, never handed to plugin code. A table of its own, so
 * that what a release before it reads and writes of `plugin_secrets` stands as it was.
 */
export const pluginKeyedSecrets = pgTable(
  "plugin_keyed_secrets",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    name: text().notNull(),
    /** The key the value is kept under, as `PLUGIN_SECRET_KEY_PATTERN` spells one. */
    key: text().notNull(),
    sealed: text().notNull(),
    setAt: instant().notNull(),
    setBy: uuid().references(() => people.id),
    /** When the value expires, where the answer it was sealed from said so; null for one that does not. */
    expiresAt: instant(),
    /** `administrator` for one an administrator set; the host of the answer it was sealed from otherwise. */
    source: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.pluginKey, table.name, table.key] })],
);

/**
 * A plugin's record (ADR-0051, docs/specs/plugins/records-and-sql.md, "Records"): one document of a
 * collection the plugin declared, kept by the console. `data` is the plugin's, checked against the
 * collection's schema in the plugin's thread on every write; `search_text` is what the
 * collection's search fields held at the write, which the database indexes; `project_id` is the
 * project the record is linked to, where the collection has one; `owner_id` the person the
 * collection's owner field names. `archived_at` keeps a record out of the lists; one is deleted by
 * its plugin's word, by its collection's retention and by a purge, and by nothing else.
 */
export const pluginRecords = pgTable(
  "plugin_records",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    collection: text().notNull(),
    projectId: uuid().references(() => projects.id),
    ownerId: uuid().references(() => people.id),
    data: jsonb().$type<Record<string, unknown>>().notNull(),
    searchText: text().notNull().default(""),
    search: tsvector().generatedAlwaysAs(sql`to_tsvector('simple', "search_text")`),
    version: integer().notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** Who caused the write, and through which agent; nobody for the console's own doing. */
    createdById: uuid().references(() => people.id),
    createdAgent: text(),
    updatedById: uuid().references(() => people.id),
    updatedAgent: text(),
    archivedAt: instant(),
  },
  (table) => [
    index("plugin_records_collection_idx").on(
      table.workspaceId,
      table.pluginKey,
      table.collection,
      table.id,
    ),
    index("plugin_records_project_idx").on(table.pluginKey, table.collection, table.projectId),
    index("plugin_records_owner_idx").on(table.pluginKey, table.collection, table.ownerId),
    index("plugin_records_data_idx").using("gin", sql`${table.data} jsonb_path_ops`),
    index("plugin_records_search_idx").using("gin", table.search),
  ],
);

/** A version of a record before a write, where the collection keeps history: the data as it was, when, and by whom. */
export const pluginRecordVersions = pgTable(
  "plugin_record_versions",
  {
    recordId: uuid()
      .notNull()
      .references(() => pluginRecords.id, { onDelete: "cascade" }),
    version: integer().notNull(),
    data: jsonb().$type<Record<string, unknown>>().notNull(),
    at: instant().notNull(),
    byId: uuid().references(() => people.id),
    agent: text(),
  },
  (table) => [primaryKey({ columns: [table.recordId, table.version] })],
);

/** A file on a record, as a run hands one in: its name, size and type, and the hash its bytes are kept under in the blob store. */
export const pluginRecordFiles = pgTable(
  "plugin_record_files",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    recordId: uuid()
      .notNull()
      .references(() => pluginRecords.id, { onDelete: "cascade" }),
    fileName: text().notNull(),
    fileSize: integer().notNull(),
    contentType: text().notNull(),
    sha256: text().notNull(),
    createdAt: createdAt(),
    createdById: uuid().references(() => people.id),
    agent: text(),
  },
  (table) => [
    index("plugin_record_files_record_idx").on(table.recordId),
    index("plugin_record_files_plugin_idx").on(table.workspaceId, table.pluginKey),
  ],
);

/**
 * A file uploaded for a plugin's command and not yet attached to a record: the handle a command
 * is given, good for an hour, by the person who uploaded it. The bytes are the blob store's;
 * the janitor removes what expired.
 */
export const pluginUploads = pgTable(
  "plugin_uploads",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    fileName: text().notNull(),
    fileSize: integer().notNull(),
    contentType: text().notNull(),
    sha256: text().notNull(),
    createdAt: createdAt(),
    expiresAt: instant().notNull(),
  },
  (table) => [
    index("plugin_uploads_expires_idx").on(table.expiresAt),
    index("plugin_uploads_plugin_idx").on(table.workspaceId, table.pluginKey),
  ],
);

/**
 * What a plugin's record refers to, and what a plugin made on the board (ADR-0052): a record to
 * a task, a decision, a document, a project, a run or a record of any plugin; or, with no record,
 * an item of the board the plugin made, by which the board shows "through <plugin>" and the plugin
 * is held to its own items.
 */
export const pluginLinks = pgTable(
  "plugin_links",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    recordId: uuid().references(() => pluginRecords.id, { onDelete: "cascade" }),
    targetKind: text().notNull(),
    targetId: uuid().notNull(),
    /** For a record of another plugin: whose, and which collection. */
    targetPlugin: text(),
    targetCollection: text(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("plugin_links_record_target_key").on(
      table.recordId,
      table.targetKind,
      table.targetId,
    ),
    /** An item of the board by its kind and id: whether, and which, plugin made it (ADR-0052). */
    index("plugin_links_item_idx").on(table.targetKind, table.targetId),
    index("plugin_links_target_idx").on(
      table.workspaceId,
      table.pluginKey,
      table.targetKind,
      table.targetId,
    ),
    check(
      "plugin_links_kind_check",
      sql`${table.targetKind} in ('task', 'decision', 'document', 'project', 'run', 'record')`,
    ),
  ],
);

/** The order of the plugins' events, held as the board's feed's is by `feed_order.events` (ADR-0125): no row, ever. */
export const pluginEventsOrder = feedOrder.table("plugin_events", { nothing: boolean() }, () => [
  check("plugin_events_empty", sql`false`),
]);

/**
 * An event a plugin emitted (`ctx.events.emit`, docs/specs/plugins/events-hooks-and-jobs.md,
 * "Events, hooks and jobs"): for the plugin's own frames and for other plugins' hooks, never the
 * board's feed. Numbered in one stream per workspace, which the dispatcher reads from a cursor;
 * 100,000 kept per plugin, for ninety days.
 */
export const pluginEvents = pgTable(
  "plugin_events",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    kind: text().notNull(),
    data: jsonb(),
    createdAt: createdAt(),
  },
  (table) => [index("plugin_events_plugin_idx").on(table.workspaceId, table.pluginKey, table.id)],
);

/**
 * Where a plugin's hooks are in the two streams, the console's events and the plugins' events
 * (docs/specs/plugins/events-hooks-and-jobs.md, "Events, hooks and jobs"): the number of the last
 * event delivered of each, and how the event at the head has gone so far, for the retries with
 * backoff. `ends` is how the plugin was ended at the tries so far, which is told once the event is
 * over, whichever process makes the last of them. One row per plugin, written by the one dispatcher
 * that holds the lock.
 */
export const pluginCursors = pgTable(
  "plugin_cursors",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    consoleAfter: bigint({ mode: "number" }).notNull().default(0),
    pluginAfter: bigint({ mode: "number" }).notNull().default(0),
    attempts: integer().notNull().default(0),
    nextAttemptAt: instant(),
    ends: jsonb().$type<readonly PluginEnd[]>(),
    updatedAt: updatedAt(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.pluginKey] })],
);

/**
 * A job of a plugin as the scheduler keeps it (docs/specs/plugins/events-hooks-and-jobs.md,
 * "Events, hooks and jobs"): when it last ran and how it went, when it runs next, when its failure
 * was last written as an event, so that one is written an hour at most, and since when it has
 * failed, run after run: the first failure after it went well, cleared when it goes well again, so
 * that a job that keeps failing is a problem of its plugin an administrator sees (ADR-0128).
 */
export const pluginJobs = pgTable(
  "plugin_jobs",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    pluginKey: text().notNull(),
    name: text().notNull(),
    lastRunAt: instant(),
    lastOutcome: text(),
    nextAt: instant(),
    failedEventAt: instant(),
    failedSince: instant(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.pluginKey, table.name] }),
    check("plugin_jobs_outcome_check", sql`${table.lastOutcome} in ('ok', 'failed')`),
  ],
);

/**
 * A note on the pack (ADR-0178): what a run showed a skill or a page of the pack to lack or to
 * say wrong, or, with no path, a job of a kind that comes again for which the pack has no skill.
 * Left by any member for whoever keeps the pack, and kept here, never in the pack, which may be
 * public. Open until the keeper, an administrator or its author closes it, with what became of
 * it. It is no event of the feed and tells nobody: the keeper's round reads what waits.
 */
export const packNotes = pgTable(
  "pack_notes",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    /** The address of the pack it is on, as the console read it when the note was left; null where it names none. */
    pack: text(),
    /** The skill or the page it is on, by its path in the pack; null for a job no skill fit. */
    path: text(),
    body: text().notNull(),
    authorId: uuid()
      .notNull()
      .references(() => people.id),
    /** The agent the author left it through, when they did; null when a person wrote it themselves. */
    agent: text(),
    /** The project it was left from, where the command named one. */
    projectId: uuid().references(() => projects.id, { onDelete: "set null" }),
    state: text({ enum: PACK_NOTE_STATES }).notNull().default("open"),
    /** What became of it, in its closer's words, who closed it, through which agent, and when; null each while it is open. */
    outcome: text(),
    closedById: uuid().references(() => people.id),
    closedAgent: text(),
    closedAt: instant(),
    createdAt: createdAt(),
  },
  (table) => [
    index("pack_notes_workspace_idx").on(table.workspaceId, table.state, table.createdAt),
    index("pack_notes_author_idx").on(table.authorId, table.state),
    check(
      "pack_notes_state_check",
      sql`${table.state} in (${sql.raw(literals(PACK_NOTE_STATES))})`,
    ),
    check(
      "pack_notes_closed_check",
      sql`(${table.state} = 'open') = (${table.closedAt} is null) and (${table.closedAt} is null) = (${table.outcome} is null)`,
    ),
  ],
);
