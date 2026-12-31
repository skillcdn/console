// The mini build of zod: these schemas also run in the browser, where the full build would be
// most of what a page downloads. The server validates what it is sent with the input schemas
// and builds the output shapes; the pages and a custom console parse answers with the rest.
// Absent values are `null` on the wire, never missing keys. Changes within a version are additive.

import { parseRepoPath } from "@skillcdn/core/address";
import {
  restBrowseSchema as packBrowseSchema,
  restCodeSchema as packCodeSchema,
  restFileSchema as packFileSchema,
  restFindSchema as packFindSchema,
  restMountSchema as packMountSchema,
  restRowsSchema as packRowsSchema,
  restSkillSchema as packSkillSchema,
} from "@skillcdn/core/rest";
import * as z from "zod/mini";
import { restAgentPlaceSchema } from "./agent-hosting.js";
import { AGENT_RUNS, SETTING_WORDS } from "./agent-settings.js";
import { isDocumentPath } from "./documents.js";
import { isIconName } from "./icons/index.js";
import {
  MAX_AGENT_ELSEWHERE,
  MAX_AGENT_LENGTH,
  MAX_AGENT_LISTENED,
  MAX_AGENT_SECRET_BYTES,
  MAX_AGENT_WORDS,
  MAX_AGENT_WRITERS,
  MAX_BODY_LENGTH,
  MAX_CATEGORY_KEY_LENGTH,
  MAX_CATEGORY_NAME_LENGTH,
  MAX_DECIDERS,
  MAX_DOCUMENT_LENGTH,
  MAX_DOCUMENT_PATH_LENGTH,
  MAX_ELSEWHERE_NAME_LENGTH,
  MAX_FILE_NAME_LENGTH,
  MAX_HANDLE_LENGTH,
  MAX_HOME_ROW,
  MAX_HOME_TILES,
  MAX_LANGUAGE_TAG_LENGTH,
  MAX_LINK_LABEL_LENGTH,
  MAX_LINKS,
  MAX_LOGIN_LENGTH,
  MAX_MESSENGERS,
  MAX_NOTE_LENGTH,
  MAX_NOTIFICATION_KIND_LENGTH,
  MAX_OPTION_LABEL_LENGTH,
  MAX_OPTIONS,
  MAX_PACK_NOTE_LENGTH,
  MAX_PACK_NOTE_OUTCOME_LENGTH,
  MAX_PACK_NOTE_PATH_LENGTH,
  MAX_PERSON_NAME_LENGTH,
  MAX_PERSON_TITLE_LENGTH,
  MAX_PROJECT_DESCRIPTION_LENGTH,
  MAX_PROJECT_KEY_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_PROJECT_SYMBOL_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_REPORT_EVENTS,
  MAX_REPORT_RANGES,
  MAX_REPORT_TEXT_LENGTH,
  MAX_RULES_LENGTH,
  MAX_RUNNER_GATHER_COUNT,
  MAX_RUNNER_JOB_COMMAND_LENGTH,
  MAX_RUNNER_JOB_EVERY,
  MAX_RUNNER_JOB_SKIPPED,
  MAX_RUNNER_JOBS,
  MAX_RUNNER_LASTING,
  MAX_RUNNER_LINE_LENGTH,
  MAX_RUNNER_OFFERS,
  MAX_RUNNER_OUTSIDE_NAMED,
  MAX_RUNNER_PLACES,
  MAX_RUNNER_PROGRAM_LENGTH,
  MAX_RUNNER_SOURCES,
  MAX_RUNNER_USAGE_WINDOWS,
  MAX_SEAL_REASON_LENGTH,
  MAX_SECRET_HOST_LENGTH,
  MAX_SECRET_LENGTH,
  MAX_SECRET_OFFER_NOTE_LENGTH,
  MAX_SERVICE_PARAMETERS,
  MAX_SERVICE_VALUE_LENGTH,
  MAX_SIGNAL_KEY_LENGTH,
  MAX_SIGNAL_LENGTH,
  MAX_SKILLS_ADDRESS_LENGTH,
  MAX_SUMMARY_LENGTH,
  MAX_TEAM_KEY_LENGTH,
  MAX_TEAM_NAME_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_TOKEN_DAYS,
  MAX_TOKEN_NAME_LENGTH,
  MAX_TRANSCRIPT_ATTACHMENTS,
  MAX_TRANSCRIPT_BATCH,
  MAX_TRANSCRIPT_FACT_LENGTH,
  MAX_TRANSCRIPT_FACT_NAME_LENGTH,
  MAX_TRANSCRIPT_FACTS,
  MAX_TRANSCRIPT_TEXT_BYTES,
  MAX_URL_LENGTH,
  MAX_USAGE_WINDOW_NAME_LENGTH,
  MAX_WAKE_EVERY_HOURS,
  MAX_WORKERS,
  MAX_WORKSPACE_LINE_LENGTH,
  MAX_WORKSPACE_NAME_LENGTH,
  MIN_HANDLE_LENGTH,
  MIN_OPTIONS,
  MIN_RUNNER_JOB_EVERY,
} from "./limits.js";
import { MAX_NOTIFICATION_PROJECTS_OFF, MAX_NOTIFICATIONS_READ } from "./notifications.js";
import { PLUGIN_WIDGET_SIZE_NAMES } from "./plugin/manifest.js";
import { restPluginReasonSchema } from "./plugin/rest-schemas.js";
import { isSecretHost } from "./secret-host.js";
import { isSecretName } from "./secret-name.js";
import { notRefused, takenText, takenTrimmed } from "./text.js";
import {
  AGENT_STATE_REASONS,
  AGENT_STATES,
  ARTIFACT_KINDS,
  CATEGORY_COLORS,
  COLOR_NAMES,
  CONSOLE_LANGUAGES,
  DIRECTORY_STATES,
  FIRST_SIGN_INS,
  GOAL_STATES,
  LINK_SOURCES,
  MEMBERSHIP_SOURCES,
  PACK_CONNECT_ENDINGS,
  PACK_NOTE_STATES,
  PEOPLE_VISIBILITIES,
  PERSON_KINDS,
  PERSON_ROLES,
  PERSON_STATUSES,
  PLUGIN_COMMAND_OUTCOMES,
  PROJECT_ICON_TYPES,
  PROJECT_ROLES,
  PROJECT_VISIBILITIES,
  PROVIDER_KEYS,
  type ProviderKey,
  RULES_SOURCES,
  RUN_ENDINGS,
  RUN_STATUSES,
  RUNNER_JOB_ENDS,
  RUNNER_JOB_WAKES,
  SECRET_ACCESSES,
  SECRET_OFFER_STATES,
  SERVICE_ROLES,
  SESSION_DEVICES,
  SESSION_ENDS,
  SESSION_KINDS,
  type ServiceRole,
  SIGN_IN_ENDS,
  SIGNAL_KINDS,
  SIGNAL_SOURCES,
  SKILLS_STATUSES,
  TASK_PRIORITIES,
  TASK_STATES,
  TASK_VERDICTS,
  TOOL_CALLS_SAID,
  TRANSCRIPT_KINDS,
  TURN_ENDS,
  UNKNOWN_WRITERS,
  WAKE_DAYS,
  WAKE_ENDS,
  WAKE_PLACE,
  WAKE_SOURCE_STATES,
  WEEK_STARTS,
  WRITER_HOWS,
} from "./vocabulary.js";
import { outsideHref, publicWordsProblem, WORKSPACE_LINES } from "./workspace-lines.js";

const lineOf = (kind: "key" | "line", maxLength: number) =>
  z
    .string()
    .check(
      z.superRefine(takenTrimmed(kind, maxLength)),
      z.trim(),
      z.minLength(1),
      z.maxLength(maxLength),
    );

/** A line of words, a title or a name: trimmed, bounded, and free of characters that hide (ADR-0358). */
const line = (maxLength: number) => lineOf("line", maxLength);

/** A line a program says or compares, a path, a file's name or a version: as {@link line}, and with none of the joiners a word may be spelled with. */
const plainLine = (maxLength: number) => lineOf("key", maxLength);

/** A text of a few lines somebody reads: bounded, with its line breaks and its joined emoji, and otherwise the same rule. */
const paragraphs = (maxLength: number) =>
  z.string().check(z.maxLength(maxLength), z.superRefine(takenText("text")));

/** A body in Markdown. */
const body = paragraphs(MAX_BODY_LENGTH);

/**
 * An address of the web someone sent, of the schemes named: trimmed, bounded, and with nothing
 * in it a reader does not see. A control character is run by the terminal a link is printed in,
 * and an invisible one makes an address read as another, so neither is taken, a tab, a line break
 * and a soft hyphen among them, which an address has no use for: a browser writes one that is
 * part of a page's name in percents.
 */
const link = (protocol: RegExp) =>
  z
    .string()
    .check(
      z.superRefine(takenTrimmed("address", MAX_URL_LENGTH)),
      z.trim(),
      z.maxLength(MAX_URL_LENGTH),
      z.url({ protocol }),
    );

/** A link a person adds to a task: the web, over https, and nothing that runs. */
const url = link(/^https$/);

/**
 * A line a workspace says to anyone (ADR-0346, ADR-0347): a line, with something in it a reader
 * sees and no character that hides, since nobody signed in is shown it under the console's
 * name. Asked of the function the form and the command ask before they send
 * (`publicWordsProblem`), so that the three cannot differ.
 */
const publicLineOf = (maxLength: number) =>
  line(maxLength).check(
    z.refine((value) => publicWordsProblem(value) === undefined, {
      error: "must hold something a reader sees and no character that hides",
      when: notRefused,
    }),
  );
const publicLine = publicLineOf(MAX_WORKSPACE_LINE_LENGTH);

/**
 * The address beside it: one the pages show, asked of the function they show it with
 * (`outsideHref`), so that none is kept that no page shows, and none with a user or a password
 * in it, which anyone would be shown.
 */
const publicAddress = url.check(
  z.refine((value) => outsideHref(value) !== undefined, {
    error:
      "must be an https address with a host written plainly, no space and no user or password in it",
    when: notRefused,
  }),
);

const uuid = z.uuid();
/** An id a request names, taken in any case and read in the one the database writes, which it is compared with. */
const namedId = z.uuid().check(z.toLowerCase());
/** An ISO 8601 instant, as the server writes it. */
const instant = z.iso.datetime();
/** A moment as an agent account's machine says one: none before 1970, where every clock begins, since a database keeps not all of what an instant can spell. */
const machineInstant = instant.check(z.refine((at) => at >= "1970", "is before any clock began"));
/** A calendar day (`2026-10-20`): a plan is made in days, wherever the people are (ADR-0019). */
const day = z.iso.date();
const count = z.int().check(z.nonnegative());
/** An hour and a minute of the day, as `09:00`. */
const clockTime = z.string().check(z.regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/));

/** A person of the workspace, as the pages show them. Nothing here is a secret. */
/** A language tag as a browser sends one (`en`, `ko-KR`). */
const languageTag = z
  .string()
  .check(
    z.maxLength(MAX_LANGUAGE_TAG_LENGTH),
    z.regex(/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/, "must be a language tag"),
  );

/** One part of an avatar: which of the set's choices of that part, by its place in the set. */
const avatarPart = z.int().check(z.gte(0), z.lte(255));

/**
 * What an agent account's avatar is made of (ADR-0084, ADR-0097): a small planet, its body, what
 * lies on its surface, the ramp of colours both are drawn in, and one thing beside it or
 * nothing, on a ground; each a place in the set the package ships, with that set's version, and
 * the seed the squares on the ground are strewn by. The names of the parts are older than the
 * planets and say which list of a set each is a place in. Nothing drawn is kept or sent: whoever
 * shows the picture draws it from these, with the package's own function. A released set never
 * changes, so an avatar keeps the look it was made with.
 */
export const restAvatarPartsSchema = z.object({
  /** The version of the set the places are in. */
  set: z.int().check(z.gte(1), z.lte(9999)),
  /** The ramp of colours: a place among the set's `ramps`. */
  palette: avatarPart,
  /** The colour behind everything: a place among the set's `grounds`. */
  ground: avatarPart,
  /** The body: a place among the set's `bodies`. */
  form: avatarPart,
  /** What lies on the body: a place among the set's `surfaces`. */
  material: avatarPart,
  /** What stands beside the body, a place among the set's `accents`: `0` for nothing. */
  accent: avatarPart,
  /** The seed of the squares strewn over the ground: two avatars alike in every other part differ in them. */
  vein: avatarPart,
});
export type RestAvatarParts = z.infer<typeof restAvatarPartsSchema>;

/**
 * What `GET /api/v1/plugins/<key>/people/<id>/picture` answers for an agent account, in place of
 * the bytes of a picture (ADR-0063): the parts whoever shows it draws it from. It is answered to
 * who names `application/json` in `accept`; to anyone else such an account has no picture.
 */
export const restDrawnPictureSchema = z.object({ avatarParts: restAvatarPartsSchema });
export type RestDrawnPicture = z.infer<typeof restDrawnPictureSchema>;

export const restPersonSchema = z.object({
  id: uuid,
  /** What the account is called at its provider: a login at the git host, an address at Google. */
  login: z.string(),
  /** The name the account goes by at the host, or `null`. */
  name: z.nullable(z.string()),
  /** The account's picture as the host serves it: an https URL loaded by the browser, or `null`. */
  avatar: z.nullable(z.string()),
  /** An administrator configures the board; a member works on it. */
  role: z.enum(PERSON_ROLES),
  /** Whether they are in: `active`, or `deactivated`, kept for what they did and shown as such (ADR-0022). */
  status: z.enum(PERSON_STATUSES),
  /** What let them in: the organization, the domain, or an administrator's listing. */
  source: z.enum(MEMBERSHIP_SOURCES),
  /** When they were deactivated, or `null`. */
  deactivatedAt: z.nullable(instant),
  /**
   * The id of the person they report to, the reporting line of the directory an administrator
   * keeps, or `null` for nobody; what a plugin reads as the default approver, the default
   * assignee, in place of a line of its own.
   */
  managerId: z.nullable(uuid),
  /** The teams the person is in (ADR-0073), by their keys (ADR-0074): on the people listing and to a plugin, and left out everywhere else. */
  teams: z.optional(z.array(z.string())),
  /**
   * The language the person reads in (ADR-0065), a tag: the one they chose, else the one the pages
   * first saw them in; `null` until they have opened the pages. What a plugin or an agent writes
   * for them in.
   */
  language: z.nullable(languageTag),
  /**
   * The person's work email, lowercase: the address they sign in with at Google, else what an
   * administrator wrote; `null` until known. Answered to an administrator and to the person
   * themselves alone, and left out everywhere else, so that a task's owner or a comment's author
   * carries none.
   */
  email: z.optional(z.nullable(z.string())),
  /** What the member is (ADR-0084): a person, or an agent account, a member of its own under the same rules. */
  kind: z.enum(PERSON_KINDS),
  /**
   * An agent account's handle, what the pages and the command call it by (`mira`, addressed as
   * `@mira`); it never changes. `null` for a person.
   */
  handle: z.nullable(z.string()),
  /**
   * What the member does, in a line (`Release engineer`): every member's, a person's as an agent
   * account's, kept by an administrator; `null` for none. It is not `role`.
   */
  title: z.nullable(z.string()),
  /**
   * What an agent account's avatar is drawn from, where the picture of a person is `avatar`,
   * the provider's; `null` for a person.
   */
  avatarParts: z.nullable(restAvatarPartsSchema),
  /**
   * `true` for an agent account nobody has signed in with yet: made by an administrator, so that
   * work can be assigned to it, and "invited" on the pages until its first sign-in. Not a status
   * of the directory. Left out otherwise.
   */
  invited: z.optional(z.boolean()),
  /**
   * `true` for a member an administrator erased (ADR-0352): what they wrote is still theirs, by
   * this `id`, and nothing says who they were; `login` is `ERASED_LOGIN`, every name is `null`,
   * and whoever shows them says "a removed member" in the reader's language. Such a member is on
   * no list of people. Left out otherwise.
   */
  erased: z.optional(z.boolean()),
  /**
   * When a member who is out is erased, once an administrator asked for it (ADR-0406): until then
   * it can be called off, and nothing of theirs has gone. Answered to an administrator, and left
   * out otherwise.
   */
  eraseAt: z.optional(instant),
});
export type RestPerson = z.infer<typeof restPersonSchema>;

/** The provider a login belongs to, by its shape: an address is Google's, anything else the git host's. */
export function hostOfLogin(login: string): ProviderKey {
  return login.includes("@") ? "google" : "gh";
}

/** Whether `login` is spelled as the host spells one: a login at the git host, an address at Google. */
export function isLoginAt(host: ProviderKey, login: string): boolean {
  return host === "gh"
    ? /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login)
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login);
}

/**
 * What stands in the place of a login for an agent account that has none (ADR-0393), one that
 * works in its product's cloud and signs in nowhere itself: its handle, as it is called. No
 * provider spells a login so, so nobody can sign in as the account.
 */
export const noLoginOf = (handle: string): string => `@${handle}`;

/** Whether a member's login is one at a provider, and not what stands for an account that has none. */
export const hasLogin = (login: string): boolean => !login.startsWith("@");

/**
 * A login an administrator let in, which has not signed in yet (ADR-0022): whoever signs in
 * with that account at that host becomes the person.
 */
export const restListingSchema = z.object({
  id: uuid,
  host: z.enum(PROVIDER_KEYS),
  /** The login at the host, as the administrator spelled it. */
  login: z.string(),
  createdAt: instant,
  /**
   * In the answer that makes it alone: `true` where a member who carries the login waited to be
   * erased (ADR-0406), which letting them in again called off.
   */
  erasureCalledOff: z.optional(z.boolean()),
});
export type RestListing = z.infer<typeof restListingSchema>;

/** The organization at the git host whose members are in (ADR-0022), and when it was last read whole. */
export const restOrganizationSchema = z.object({
  host: z.enum(PROVIDER_KEYS),
  /** What the organization is called at the host. */
  name: z.string(),
  /** When the worker last read it whole, or `null` until it has. */
  syncedAt: z.nullable(instant),
});
export type RestOrganization = z.infer<typeof restOrganizationSchema>;

/** What `POST /api/v1/listings` is sent: a login at one of the providers the deployment has. */
export const restListingInputSchema = z
  .object({
    host: z.enum(PROVIDER_KEYS),
    login: plainLine(MAX_LOGIN_LENGTH),
  })
  .check(z.refine((input) => isLoginAt(input.host, input.login), "must be a login at the host"));
export type RestListingInput = z.infer<typeof restListingInputSchema>;

/**
 * A team's key (ADR-0074): what its addresses, a grant, a plugin and the command call it. A
 * project key's shape, one name among the teams' keys and the projects' keys of a workspace;
 * immutable once the team is made.
 */
const teamKey = z.string().check(
  z.maxLength(MAX_TEAM_KEY_LENGTH),
  z.regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, "must be lowercase letters, digits and hyphens"),
  z.refine((key) => key !== "new", "is a word the pages reserve"),
);

/** A team of the workspace (ADR-0073): its key, its name and who is in it, among the people the asker may see. */
export const restTeamSchema = z.object({
  id: uuid,
  key: z.string(),
  name: z.string(),
  memberIds: z.array(uuid),
  createdAt: instant,
});
export type RestTeam = z.infer<typeof restTeamSchema>;

export const restTeamsSchema = z.object({ items: z.array(restTeamSchema) });
export type RestTeams = z.infer<typeof restTeamsSchema>;

/** What `POST /api/v1/teams` is sent: the key, which stays, and the name. */
export const restTeamInputSchema = z.object({
  key: teamKey,
  name: line(MAX_TEAM_NAME_LENGTH),
});
export type RestTeamInput = z.infer<typeof restTeamInputSchema>;

/** What `PATCH /api/v1/teams/<key>` is sent: the name; the key never changes. */
export const restTeamPatchSchema = z.object({
  name: line(MAX_TEAM_NAME_LENGTH),
});
export type RestTeamPatch = z.infer<typeof restTeamPatchSchema>;

/** What `POST /api/v1/teams/<key>/members` is sent. */
export const restTeamMemberInputSchema = z.object({ personId: uuid });
export type RestTeamMemberInput = z.infer<typeof restTeamMemberInputSchema>;

/** An identity provider people may sign in through, as the pages offer it. */
export const restProviderSchema = z.object({
  key: z.enum(PROVIDER_KEYS),
  /** What people read on the button. */
  label: z.string(),
  /**
   * Who this way in lets in, for the line under the button: the organization at the git host
   * whose members are in, the Workspace domains whose accounts are, or neither, where only the
   * logins an administrator listed get in.
   */
  admits: z.object({
    organization: z.nullable(z.string()),
    domains: z.array(z.string()),
  }),
});
export type RestProvider = z.infer<typeof restProviderSchema>;

/**
 * A time zone's name as the IANA database spells one (`Asia/Seoul`, `UTC`): its shape here; the
 * server knows which names are zones.
 */
export const timeZoneName = z
  .string()
  .check(
    z.minLength(1),
    z.maxLength(64),
    z.regex(/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/, "must be a time zone name"),
  );

/** What `PATCH /api/v1/me` is sent: the language the person chose, or `null` to choose none. */
/** The sizes of a tile on the front page (ADR-0061): a project's icon, and the widgets' family. */
export const HOME_TILE_SIZES = ["icon", ...PLUGIN_WIDGET_SIZE_NAMES] as const;

/** A tile by what it is: a project by its id, a widget by its plugin's key and its own. */
const homeTileId = z
  .string()
  .check(
    z.regex(
      /^(?:project:[0-9a-f-]{36}|widget:[a-z][a-z0-9-]{0,31}:[a-z][a-z0-9-]{0,31})$/,
      "must name a project or a widget",
    ),
  );

/** One tile of a person's own front page, at a place of the grid and at a size. */
export const restHomeTileSchema = z.object({
  tile: homeTileId,
  x: z.int().check(z.gte(0), z.lte(11)),
  y: z.int().check(z.gte(0), z.lte(MAX_HOME_ROW)),
  size: z.enum(HOME_TILE_SIZES),
});
export type RestHomeTile = z.infer<typeof restHomeTileSchema>;

const homeLayoutSchema = z.array(restHomeTileSchema).check(z.maxLength(MAX_HOME_TILES));

/**
 * A person's own front page (ADR-0061): the tiles they took off it, which stay off, and what
 * they arranged at each width of the grid, by its columns; what they have not seen yet takes
 * the first room.
 */
export const restHomeSchema = z.object({
  hidden: z.array(homeTileId).check(z.maxLength(MAX_HOME_TILES)),
  layouts: z.object({
    12: z.optional(homeLayoutSchema),
    8: z.optional(homeLayoutSchema),
    6: z.optional(homeLayoutSchema),
    4: z.optional(homeLayoutSchema),
  }),
});
export type RestHome = z.infer<typeof restHomeSchema>;

/**
 * What `PATCH /api/v1/me` is sent: the language, the front page, whether the board's line on
 * connecting an agent is closed, one of them or several; `null` lets the console choose.
 */
export const restMePatchSchema = z
  .object({
    language: z.optional(z.nullable(languageTag)),
    home: z.optional(z.nullable(restHomeSchema)),
    agentLineClosed: z.optional(z.boolean()),
  })
  .check(
    z.refine(
      (patch) =>
        patch.language !== undefined ||
        patch.home !== undefined ||
        patch.agentLineClosed !== undefined,
      "must name a language, the front page or the line on connecting an agent",
    ),
  );
export type RestMePatch = z.infer<typeof restMePatchSchema>;

/**
 * The workspace as `GET /api/v1/me` describes it, and as `PATCH /api/v1/workspace` answers: what
 * the board is called, what the deployment's configuration says of it, and the settings an
 * administrator keeps on the Settings page (ADR-0035).
 */
const DOMAIN =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Whether `value` is spelled as a mail and web domain is, in small letters (`acme.example`). */
export function isDomain(value: string): boolean {
  return DOMAIN.test(value);
}

const SERVICE_KIND = /^[a-z][a-z0-9-]{0,39}$/;
const SERVICE_PARAMETER = /^[a-z][A-Za-z0-9]{0,39}$/;
/** A name's template: what a name is made of, and the three places. */
const SERVICE_TEMPLATE = /^(?:[A-Za-z0-9._@-]|\{(?:workspace|agent|domain)\})+$/;
/** An organization or an account as a git host spells one. */
const HOST_ACCOUNT = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
/** A group as a git host that nests them spells one: `acme`, or `acme/platform`. */
const HOST_GROUP =
  /^(?=.{1,200}$)[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*){0,7}$/;
/** The forms of account a git host has: a person's, and the one it has for a machine. */
const ACCOUNT_FORM = /^(?:user|service)$/;
/** An account at a messenger as any spells one: letters, digits and three marks, never a name with a space. */
const WRITER_ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** How a parameter is spelled: a pattern, or a rule a pattern does not say. */
interface Spelling {
  readonly test: (value: string) => boolean;
}
/**
 * An id as Discord spells one, a server's here: seventeen to nineteen digits, and no greater
 * than 2^63 - 1, past which no number is an id of Discord's. It is the rule the runner holds
 * every id to (`isSnowflake`), and a test holds the two together. The server a workspace names
 * is said in the lines of the guide and the onboarding that name it, and put into the link an
 * agent account adds its bot by, which would name no server with anything else.
 */
const SNOWFLAKE_DIGITS = /^[0-9]{17,19}$/;
const LAST_SNOWFLAKE = "9223372036854775807";
const SNOWFLAKE: Spelling = {
  // Of as many digits as the last id, the text is compared as the number is.
  test: (value) =>
    SNOWFLAKE_DIGITS.test(value) &&
    (value.length < LAST_SNOWFLAKE.length || value <= LAST_SNOWFLAKE),
};
/** Whether a text is an id as Discord spells one: a server's, a channel's, a thread's. */
export const isDiscordId = (value: string): boolean => SNOWFLAKE.test(value);

/**
 * How each messenger the package ships a wake source for spells whoever writes there, by the
 * source's name: at Slack a member's id or, where an app posts in nobody's name, the app's,
 * each with a letter of its own that no conversation's has; at Discord an id like any other's,
 * whose digits do not say what it is of. One rule for whoever takes a writer by an id: the
 * account's word of one (ADR-0355), and the removal of what one wrote (ADR-0357).
 */
const WRITER_SHAPES: Readonly<Record<string, { readonly id: Spelling; readonly says: string }>> = {
  slack: {
    id: /^[UWB][A-Z0-9]{1,23}$/,
    says: "a member's (U0123ABCD) or an app's (B0123ABCD)",
  },
  discord: { id: SNOWFLAKE, says: "an account's, seventeen to nineteen digits" },
};
/** How a day is written, which no id begins as. */
const DATE_BEGUN = /^[0-9]{4}[._-][0-9]{2}[._-][0-9]{2}(?![0-9])/;
const writerShapeOf = (source: string) =>
  Object.hasOwn(WRITER_SHAPES, source) ? WRITER_SHAPES[source] : undefined;
/** Whether an id is spelled as a wake source's messenger spells a writer's: of a source the package does not ship, as any does. */
export const isWriterId = (source: string, id: string): boolean =>
  (writerShapeOf(source)?.id ?? WRITER_ACCOUNT).test(id);
/**
 * Why an id is taken for no writer's by the removal of what one wrote, or nothing where it is:
 * it is searched for in every text, so it is held to its source's spelling and, whatever the
 * source, to eight characters or more that begin as no date does. A date, a word, a
 * conversation or a thread of Slack would be found in what others wrote. Of a source whose
 * spelling is not known a digit is asked for too, which a word has none of; an id of Slack's
 * may have none.
 */
export function writerIdProblem(source: string, id: string): string | undefined {
  return isWriterId(source, id) &&
    id.length >= 8 &&
    (writerShapeOf(source) !== undefined || /[0-9]/.test(id)) &&
    !DATE_BEGUN.test(id)
    ? undefined
    : `is no writer's id at ${source}: one is ${
        writerShapeOf(source)?.says ?? "eight characters or more, a digit among them"
      }, as a wake says who wrote, never a name, a conversation or a date`;
}

/**
 * The parameters the kinds the package knows take, in the order a form asks for them, and the
 * roles each may be named for (ADR-0089). A kind that is not here is kept with whatever short
 * parameters it came with. What a kind says of itself is its module's (`services.ts`), under
 * the same name.
 */
const SERVICE_SHAPES: Readonly<
  Record<
    string,
    {
      readonly roles: readonly ServiceRole[];
      readonly parameters: Readonly<Record<string, Spelling>>;
    }
  >
> = {
  github: {
    roles: ["identity", "git"],
    parameters: { organization: HOST_ACCOUNT, account: SERVICE_TEMPLATE },
  },
  gitlab: {
    roles: ["git"],
    parameters: {
      group: HOST_GROUP,
      host: DOMAIN,
      form: ACCOUNT_FORM,
      account: SERVICE_TEMPLATE,
    },
  },
  "google-workspace": { roles: ["identity"], parameters: { account: SERVICE_TEMPLATE } },
  slack: { roles: ["messenger"], parameters: { workspace: DOMAIN } },
  discord: { roles: ["messenger"], parameters: { server: SNOWFLAKE } },
};

/** The kinds the package knows the parameters of, in the order they are offered. */
export const SERVICE_KINDS: readonly string[] = Object.keys(SERVICE_SHAPES);

/**
 * The roles a kind the package knows may be named for, and the parameters it takes, in the
 * order a form asks for them; nothing for a kind it does not know.
 */
export function serviceShapeOf(
  kind: string,
): { readonly roles: readonly ServiceRole[]; readonly parameters: readonly string[] } | undefined {
  const shape = Object.hasOwn(SERVICE_SHAPES, kind) ? SERVICE_SHAPES[kind] : undefined;
  return shape === undefined
    ? undefined
    : { roles: shape.roles, parameters: Object.keys(shape.parameters) };
}

/**
 * What is wrong with a service named for a role, as a fact a page puts into its own words: its
 * kind is no kind, it has more parameters than one may or one that is no word, it is named for
 * a role it may not have, or a parameter is one the kind does not take, is the link of an
 * invitation, which names nothing a console could keep, or is not spelled as one.
 */
export type ServiceProblem =
  | { readonly what: "kind" | "parameters" | "role" }
  | { readonly what: "unknown" | "invitation" | "spelling"; readonly parameter: string };

/**
 * What is wrong with a service named for a role, or nothing: a kind the package knows takes its
 * own parameters, spelled as they are, and is named for a role it may have.
 */
export function serviceProblemOf(
  role: ServiceRole,
  service: Readonly<Record<string, string>>,
): ServiceProblem | undefined {
  const kind = service.kind;
  if (kind === undefined || !SERVICE_KIND.test(kind)) {
    return { what: "kind" };
  }
  const names = Object.keys(service).filter((name) => name !== "kind");
  if (
    names.length > MAX_SERVICE_PARAMETERS ||
    names.some((name) => !SERVICE_PARAMETER.test(name))
  ) {
    return { what: "parameters" };
  }
  // An entry of its own alone: a kind spelled as something every object has is none the package knows.
  const shape = Object.hasOwn(SERVICE_SHAPES, kind) ? SERVICE_SHAPES[kind] : undefined;
  if (shape === undefined) {
    return undefined;
  }
  if (!shape.roles.includes(role)) {
    return { what: "role" };
  }
  for (const name of names) {
    // An entry of its own alone, as the kind's is: a parameter spelled as something every
    // object has is one the kind does not take.
    const spelled = Object.hasOwn(shape.parameters, name) ? shape.parameters[name] : undefined;
    if (spelled === undefined) {
      return { what: "unknown", parameter: name };
    }
    const value = service[name] ?? "";
    if (!spelled.test(value)) {
      const invites = Object.hasOwn(INVITATIONS, kind) && INVITATIONS[kind]?.[name]?.test(value);
      return { what: invites === true ? "invitation" : "spelling", parameter: name };
    }
  }
  return undefined;
}

/**
 * A service as it is read from where it was kept: of a kind the package knows, its kind and the
 * parameters that kind takes, spelled as they are, and nothing besides; of a kind it does not
 * know, as it is. A kind is any word until the package knows it, so a row may hold under it
 * what was named before, a parameter the kind does not take or a value that is not spelled as
 * one: left out here, it reaches no line an agent reads and no form that has no field for it.
 */
export function serviceAsKept(service: Readonly<Record<string, string>>): Record<string, string> {
  const kind = service.kind;
  const shape =
    kind !== undefined && Object.hasOwn(SERVICE_SHAPES, kind) ? SERVICE_SHAPES[kind] : undefined;
  if (shape === undefined) {
    return { ...service };
  }
  return Object.fromEntries(
    Object.entries(service).filter(
      ([name, value]) =>
        name === "kind" ||
        (Object.hasOwn(shape.parameters, name) &&
          typeof value === "string" &&
          shape.parameters[name]?.test(value) === true),
    ),
  );
}

/** What Slack keeps for itself under slack.com, pages and services of its own: no workspace is there. */
export const SLACK_OWN_HOSTS: readonly string[] = [
  "api",
  "app",
  "blog",
  "edgeapi",
  "email",
  "files",
  "help",
  "hooks",
  "join",
  "my",
  "oauth",
  "status",
  "wss-primary",
  "www",
];

/**
 * The links a value is had from by copying one, by the kind and the parameter: the first group
 * is the value. A link of any channel or message of a Discord server holds the server's id,
 * which Discord shows only to who turns its developer mode on; one of a Slack workspace begins
 * with its address, unless what it begins with is Slack's own (`SLACK_OWN_HOSTS`).
 */
const SERVICE_LINKS: Readonly<Record<string, Readonly<Record<string, RegExp>>>> = {
  slack: {
    workspace: new RegExp(
      `^(?:https?://)?((?!(?:${SLACK_OWN_HOSTS.join("|")})\\.)[a-z0-9-]+(?:\\.enterprise)?\\.slack\\.com)(?:[/?#].*)?$`,
      "i",
    ),
  },
  discord: {
    server:
      /^(?:https?:\/\/)?(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/channels\/([0-9]+)(?:[/?#].*)?$/i,
  },
};

/**
 * The links that let a person in, by the kind and the parameter they are pasted for: of all a
 * person has at hand, and it says of the server only that there is one. What is said of it is
 * what to paste in its place.
 */
const INVITATIONS: Readonly<Record<string, Readonly<Record<string, RegExp>>>> = {
  discord: {
    server:
      /^(?:https?:\/\/)?(?:(?:www|canary|ptb)\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/\S+$/i,
  },
};

/**
 * A service as a person typed it, read as what is meant: its kind and a host in small letters,
 * as the workspace's own names are taken, since a phone's keyboard begins with a large one; and
 * each value that came as a link put as the value the link holds, where it holds one the kind
 * takes. Everything else stays as it came, for `serviceProblemOf` to judge. It is for the edges
 * a person types at, the form and the command: what a program sends is the value itself.
 * Nothing is asked of the service.
 */
export function serviceAsTyped(service: Readonly<Record<string, string>>): Record<string, string> {
  const read = { ...service };
  const small = service.kind?.toLowerCase() ?? "";
  if (SERVICE_KIND.test(small)) {
    read.kind = small;
  }
  const kind = read.kind ?? "";
  const shape = Object.hasOwn(SERVICE_SHAPES, kind) ? SERVICE_SHAPES[kind] : undefined;
  for (const [name, spelled] of Object.entries(shape?.parameters ?? {})) {
    const host = read[name]?.toLowerCase() ?? "";
    if (spelled === DOMAIN && DOMAIN.test(host)) {
      read[name] = host;
    }
  }
  const links = Object.hasOwn(SERVICE_LINKS, kind) ? SERVICE_LINKS[kind] : undefined;
  for (const [name, link] of Object.entries(links ?? {})) {
    const value = link.exec(service[name] ?? "")?.[1]?.toLowerCase();
    if (value !== undefined && SERVICE_SHAPES[kind]?.parameters[name]?.test(value) === true) {
      read[name] = value;
    }
  }
  return read;
}

/** What is wrong with a service named for a role, in a few English words for a program, or nothing. */
export function serviceProblem(
  role: ServiceRole,
  service: Readonly<Record<string, string>>,
): string | undefined {
  const problem = serviceProblemOf(role, service);
  if (problem === undefined) {
    return undefined;
  }
  switch (problem.what) {
    case "kind":
      return "names no kind";
    case "parameters":
      return "has more parameters than one may, or one that is no word";
    case "role":
      return `is no ${role} service`;
    case "unknown":
      return `takes no ${problem.parameter}`;
    case "invitation":
      return `${problem.parameter} is an invitation's link, which names no ${problem.parameter}: the link of a channel or a message there does`;
    case "spelling":
      return `${problem.parameter} is not spelled as one is`;
  }
}

/**
 * A service a workspace's agents work with (ADR-0089), as it is answered: its `kind`, and its
 * parameters as short strings. No secret is among them.
 */
export const restWorkspaceServiceSchema = z.record(z.string(), z.string());
export type RestWorkspaceService = z.infer<typeof restWorkspaceServiceSchema>;

/**
 * The services of a workspace, by what each is to its agents; a role with none is left out. A
 * workspace names one service to sign in through and one git host, and its messengers as a list
 * (ADR-0324), `messengers`, in the order an administrator named them: `messenger` is the first
 * of them, for whoever reads one. A console of before the list answers `messenger` alone, so
 * the list is read through `messengersOf` and never by its name, which also says what is read
 * where the two disagree.
 */
export const restWorkspaceServicesSchema = z.object({
  identity: z.optional(restWorkspaceServiceSchema),
  git: z.optional(restWorkspaceServiceSchema),
  messenger: z.optional(restWorkspaceServiceSchema),
  messengers: z.optional(z.array(restWorkspaceServiceSchema)),
});
export type RestWorkspaceServices = z.infer<typeof restWorkspaceServicesSchema>;

/**
 * What is wrong with the messengers a workspace is to name (ADR-0324), in a few English words
 * for a program, or nothing: more of them than a workspace names, one that does not read as a
 * messenger, with which of them it is, or a kind named twice, since an agent account is one
 * member at a messenger and is woken by one source of a kind.
 */
export function messengersProblem(
  messengers: readonly Readonly<Record<string, string>>[],
): string | undefined {
  if (messengers.length > MAX_MESSENGERS) {
    return `names more than ${MAX_MESSENGERS} messengers`;
  }
  const kinds = new Set<string>();
  for (const [index, messenger] of messengers.entries()) {
    const problem = serviceProblem("messenger", messenger);
    if (problem !== undefined) {
      return messengers.length === 1 ? problem : `the ${ORDINALS[index] ?? "last"} ${problem}`;
    }
    const kind = messenger.kind ?? "";
    if (kinds.has(kind)) {
      return `names ${kind} twice`;
    }
    kinds.add(kind);
  }
  return undefined;
}
const ORDINALS = ["first", "second", "third", "fourth", "fifth"] as const;

/** A service as an administrator names one: a kind and a few parameters, each a short line. */
const serviceInput = z.record(z.string(), plainLine(MAX_SERVICE_VALUE_LENGTH));

/**
 * The workspace: its name, its language and what it says to whoever is not in to anyone, and
 * the rest to who is signed in. What is optional here is what nobody signed in is not told
 * (`restMeSchema`), but for the four lines below, which a console of before them does not say.
 */
export const restWorkspaceSchema = z.object({
  name: z.string(),
  /**
   * What an administrator tells whoever cannot sign in (ADR-0346), under the sign-in page's
   * words of who may and on the refusal of an account that is not in: one line, and an `https`
   * address it leads to; `null` each for none. Told to anyone, as text and a link alone.
   */
  signInNote: z.optional(z.nullable(z.string())),
  signInLink: z.optional(z.nullable(z.string())),
  /**
   * What the installation adds to the page of what the console keeps (ADR-0347): whom to ask
   * about it, in a line, and the `https` address of a policy of its own; `null` each for none.
   * Told to anyone.
   */
  contact: z.optional(z.nullable(z.string())),
  policyLink: z.optional(z.nullable(z.string())),
  /**
   * The organization's short name (`acme`) and its mail and web domain (ADR-0089), from which
   * with an agent account's handle a name at a service is put together; `null` each for none.
   * And the services its agents work with.
   */
  handle: z.optional(z.nullable(z.string())),
  domain: z.optional(z.nullable(z.string())),
  services: z.optional(restWorkspaceServicesSchema),
  /** The most days a token may be good for here, or `null` when a person chooses. */
  tokenDaysAtMost: z.nullable(z.int().check(z.positive())),
  /**
   * The organization's skills: the origin of the SkillCDN deployment they are read through,
   * and the address a project without one of its own reads, canonical, or `null` for none.
   */
  skills: z.object({
    source: z.string(),
    address: z.nullable(z.string()),
    /**
     * The SkillCDN token the organization's pack is read with, by a project that names no
     * address and holds no token of its own (ADR-0036): when it was set, never the token; `null`
     * for none.
     */
    packToken: z.optional(z.nullable(z.object({ setAt: instant }))),
    /**
     * Who keeps the organization's skills (ADR-0178), the member the notes on them wait for, by
     * their id; `null` for nobody, when they wait for the administrators. And the hour of the
     * keeper's round, in the workspace's time zone, at which the console wakes a keeper that is
     * an agent account while a note is open (ADR-0262), and notifies one who is a person;
     * `null` for no round. `keeperId` is left
     * out to a member who may not see the keeper too.
     */
    keeperId: z.optional(z.nullable(uuid)),
    roundAt: z.optional(z.nullable(clockTime)),
  }),
  /** Who sees whom on the People page (ADR-0035): everyone, or the people one shares a project with. */
  peopleVisibility: z.optional(z.enum(PEOPLE_VISIBILITIES)),
  /** The day the calendars begin a week on: the language's, Monday or Sunday. */
  weekStart: z.optional(z.enum(WEEK_STARTS)),
  /**
   * The workspace's time zone, an IANA name, in which the command prints moments; `null` for
   * none, when they stay as the API gives them, in UTC.
   */
  timeZone: z.optional(z.nullable(timeZoneName)),
  /**
   * The workspace's language (ADR-0081), one the console speaks: the pages speak it to whoever
   * has no language of their own and a browser that asks for none the console speaks, and a
   * plugin writes to whoever has none in it; `null` for none set, English then.
   */
  language: z.nullable(languageTag),
});
export type RestWorkspace = z.infer<typeof restWorkspaceSchema>;

/** What `PATCH /api/v1/workspace` is sent, by an administrator: the settings to change, at least one. */
export const restWorkspacePatchSchema = z
  .object({
    /**
     * What the workspace is called from now on, with the name whoever asks read: called
     * something else by then, it is refused with `workspace.changed_meanwhile`, and nothing of
     * the patch is kept.
     */
    name: z.optional(z.object({ from: z.string(), to: publicLineOf(MAX_WORKSPACE_NAME_LENGTH) })),
    peopleVisibility: z.optional(z.enum(PEOPLE_VISIBILITIES)),
    weekStart: z.optional(z.enum(WEEK_STARTS)),
    /** A zone's name, or `null` for none. */
    timeZone: z.optional(z.nullable(timeZoneName)),
    /** One of the languages the console speaks, or `null` for none. */
    language: z.optional(z.nullable(z.enum(CONSOLE_LANGUAGES))),
    /** The organization's short name, spelled as an agent account's handle is; `null` for none. */
    handle: z.optional(z.nullable(z.string().check(z.refine(isHandle, "is a short name")))),
    /** Its mail and web domain, in small letters; `null` for none. */
    domain: z.optional(z.nullable(z.string().check(z.refine(isDomain, "is a domain")))),
    /** Who keeps the organization's skills (ADR-0178), a member by their id; `null` for nobody. */
    packKeeperId: z.optional(z.nullable(uuid)),
    /** The hour of the keeper's round, `HH:MM` in the workspace's time zone; `null` for no round. */
    packRoundAt: z.optional(z.nullable(clockTime)),
    /**
     * What whoever cannot sign in is told (ADR-0346): a line, and the `https` address it leads
     * to; `null` for none. Read by anyone, so text and an address over `https` alone.
     */
    signInNote: z.optional(z.nullable(publicLine)),
    signInLink: z.optional(z.nullable(publicAddress)),
    /** Whom to ask about what the console keeps (ADR-0347), in a line, and the `https` address of the installation's own policy; `null` for none. */
    contact: z.optional(z.nullable(publicLine)),
    policyLink: z.optional(z.nullable(publicAddress)),
    /**
     * The services named anew, by role: one left out stays as it is, `null` takes one away.
     * `messengers` is the list of them named anew (ADR-0324), an empty one for none.
     * `messenger` names one alone, as a client of before the list does: the list of that one,
     * or of none for `null`. Where both are sent the list is what is kept, so a client says the
     * first of its list as `messenger` too, for a console of before the list.
     */
    services: z.optional(
      z.object({
        identity: z.optional(z.nullable(serviceInput)),
        git: z.optional(z.nullable(serviceInput)),
        messenger: z.optional(z.nullable(serviceInput)),
        messengers: z.optional(z.array(serviceInput)),
      }),
    ),
  })
  .check(
    z.refine((patch) => Object.values(patch).some((value) => value !== undefined), {
      message: "names nothing to change",
    }),
    z.refine(
      (patch) =>
        SERVICE_ROLES.every((role) => {
          const service = patch.services?.[role];
          return (
            service === undefined || service === null || serviceProblem(role, service) === undefined
          );
        }) &&
        (patch.services?.messengers === undefined ||
          messengersProblem(patch.services.messengers) === undefined),
      { message: "names a service that does not read" },
    ),
  );
export type RestWorkspacePatch = z.infer<typeof restWorkspacePatchSchema>;

/**
 * How a directory of who is in is read (ADR-0242, ADR-0243): when it was last read whole and how
 * many it listed then, each `null` until it is; and since when every reading failed and why,
 * `null` while the last one did not. A failure is one of `DIRECTORY_FAILURES`, read as a word,
 * so that one a newer console adds is read too.
 */
const directoryReading = {
  readAt: z.nullable(instant),
  members: z.nullable(count),
  failingSince: z.nullable(instant),
  failure: z.nullable(z.string()),
};

/**
 * `GET /api/v1/workspace/directory`, an administrator's: how who is in is read where the
 * deployment names a directory for it. The organization at the git host (ADR-0022), `null`
 * where none is named; the Workspace's directory at Google (ADR-0242), `null` where no
 * Workspace domain is named, and otherwise whether an administrator connected it, which
 * Google account granted the reading and who connected it.
 */
export const restMemberDirectoriesSchema = z.object({
  organization: z.nullable(z.object({ name: z.string(), ...directoryReading })),
  google: z.nullable(
    z.object({
      domain: z.string(),
      /** Whether it is connected: while it is not, the domain's accounts are vouched for at sign-in alone. */
      connected: z.boolean(),
      /** The address of the Google account that granted the reading; `null` while not connected. */
      account: z.nullable(z.string()),
      connectedAt: z.nullable(instant),
      /** The member who connected it, by their id; `null` while not connected. */
      connectedById: z.nullable(uuid),
      ...directoryReading,
    }),
  ),
});
export type RestMemberDirectories = z.infer<typeof restMemberDirectoriesSchema>;

/**
 * What the workspace holds against what it may (ADR-0365), for an administrator: one item a
 * thing counted, each with how much there is, the bound where the deployment set one and `null`
 * where it set none, and whether what there is stands at four fifths of the bound or over. The
 * names are `WORKSPACE_BOUNDS`; one this version does not know is shown by its name.
 */
export const restWorkspaceUsageSchema = z.object({
  items: z.array(
    z.object({
      bound: z.string(),
      used: z.number().check(z.nonnegative()),
      limit: z.nullable(z.number().check(z.nonnegative())),
      near: z.boolean(),
    }),
  ),
});
export type RestWorkspaceUsage = z.infer<typeof restWorkspaceUsageSchema>;

/**
 * `GET /api/v1/me`: the workspace, who the session cookie says is signed in (or `null`), the
 * language they chose (or `null`), and the identity providers people sign in through, none
 * where nobody can. Nobody signed in is told the workspace's name and its language alone: the
 * most days of a token is `null` then, the skills' source is empty and their address `null`,
 * and everything optional of the workspace is left out.
 */
export const restMeSchema = z.object({
  workspace: restWorkspaceSchema,
  person: z.nullable(restPersonSchema),
  /**
   * What the token asking is called by its person, when a token asks: how a console of a
   * person's own knows it holds one. `null` on a session, and for nobody.
   */
  agent: z.nullable(z.string()),
  /**
   * The session asking, when a session asks (ADR-0084): a browser's, or the command's, signed in
   * as the account itself, with what it called itself. A console served through the command is
   * told a command's session by it, as it is told a token by `agent`, and offers nothing either
   * cannot do. `null` on a token, and for nobody.
   */
  session: z.nullable(z.object({ kind: z.enum(SESSION_KINDS), name: z.nullable(z.string()) })),
  /** The language the person reads in (ADR-0065): the one they chose, else the one the pages first saw them in; `null` until then. */
  language: z.nullable(languageTag),
  /** The person's own front page (ADR-0061), or `null` while they have arranged nothing. */
  home: z.nullable(restHomeSchema),
  /**
   * Whether the person closed the line on connecting an agent that stands over a board while they
   * have none (ADR-0348). Left out for nobody, and by a console that does not keep it.
   */
  agentLineClosed: z.optional(z.boolean()),
  signIn: z.array(restProviderSchema),
  /**
   * The console's version and the range of command versions it takes, as npm spells one
   * (ADR-0025): what a console of a person's own compares the package it was built on with.
   */
  console: z.object({ version: z.string(), clientRange: z.string() }),
  /**
   * How many decisions wait for the person's answer across the projects they may see
   * (ADR-0042), for the pages to say beside My decisions; `null` for nobody.
   */
  decisions: z.nullable(z.object({ waiting: count })),
  /**
   * How many notifications the person has not read (ADR-0157), for the pages to say beside
   * Notifications; `null` for nobody.
   */
  notifications: z.nullable(z.object({ unread: count })),
  /**
   * Where whoever is in several workspaces of one deployment finds the others (ADR-0368): a page
   * of the deployment's own address. Left out on a console installed by itself, which has none.
   */
  workspacesUrl: z.optional(z.string()),
});
export type RestMe = z.infer<typeof restMeSchema>;

/**
 * A member found by their exact login whom the asker sees by no other rule (ADR-0035): what
 * listing them in a project needs, and nothing else of them. Their id, their login, the name
 * and the picture they go by, and whether the member is a person or an agent account, with its
 * handle. Never their role, whether they are in, what let them in, their language, their title,
 * whom they report to or their teams.
 */
export const restPersonFoundSchema = z.pick(restPersonSchema, {
  id: true,
  login: true,
  name: true,
  avatar: true,
  kind: true,
  handle: true,
  avatarParts: true,
});
export type RestPersonFound = z.infer<typeof restPersonFoundSchema>;

/**
 * `GET /api/v1/people`: everyone who has signed in, by login, the logins let in that have not,
 * and the organization that says who is in, where the deployment names one. With `login`, an
 * owner of a project in a workspace that narrows who sees whom is answered the one member they
 * do not otherwise see as `found`, beside an empty `items`.
 */
export const restPeopleSchema = z.object({
  items: z.array(restPersonSchema),
  listed: z.array(restListingSchema),
  organization: z.nullable(restOrganizationSchema),
  found: z.optional(restPersonFoundSchema),
});
export type RestPeople = z.infer<typeof restPeopleSchema>;

/**
 * What `PATCH /api/v1/people/<id>` is sent, by an administrator: what the person is to be, and
 * whether they are in; either, or both.
 */
export const restPersonPatchSchema = z
  .object({
    role: z.optional(z.enum(PERSON_ROLES)),
    status: z.optional(z.enum(PERSON_STATUSES)),
    /** Whom the person reports to: another active person of the workspace, or `null` for nobody. */
    managerId: z.optional(z.nullable(uuid)),
    /** The person's work email, one per workspace, or `null` for none; an administrator's to write. */
    email: z.optional(z.nullable(z.email().check(z.maxLength(254)))),
    /**
     * What the member does, in a line, or `null` for none (ADR-0084): an administrator's to write
     * of anyone, and of an agent account its supervisors' too.
     */
    title: z.optional(z.nullable(line(MAX_PERSON_TITLE_LENGTH))),
  })
  .check(
    z.refine(
      (patch) =>
        patch.role !== undefined ||
        patch.status !== undefined ||
        patch.managerId !== undefined ||
        patch.email !== undefined ||
        patch.title !== undefined,
      "must name a role, a status, a manager, an email or a title",
    ),
  );
export type RestPersonPatch = z.infer<typeof restPersonPatchSchema>;

/**
 * What `POST /api/v1/people/<id>/erase` is sent: `{}` to erase the member in seven days
 * (ADR-0406), or `now` to begin at once, whether or not they waited.
 */
export const restEraseInputSchema = z.object({ now: z.optional(z.literal(true)) });
export type RestEraseInput = z.infer<typeof restEraseInputSchema>;

/**
 * What `POST /api/v1/people/<id>/erase` answers (ADR-0352), the same however often it is asked:
 * the member as they stand now, waiting with the day in their `eraseAt` or erased; once they are,
 * whether what the console wrote and keeps of them is gone or still going; how many sessions of
 * an agent account are among it; the months of its transcript that were not with the database, so
 * that whoever keeps them elsewhere removes the account's sessions there; whether words that say their login or handle
 * were left as written; and which of the workspace's own lines name them.
 */
export const restErasedSchema = z.object({
  person: restPersonSchema,
  /** When they were erased; `null` while that waits. */
  erasedAt: z.nullable(instant),
  /**
   * `waiting` until the day in the member's `eraseAt`: nothing has gone, and
   * `DELETE /api/v1/people/<id>/erase` calls it off (ADR-0406). `going` while a line of the feed
   * or a message to an account may still say what they were called, or records of theirs or files
   * that were sent to them are still there: the console goes on by itself, however much there is,
   * and asking again goes on too and says how it stands. `gone` once none is left.
   */
  stands: z.enum(["waiting", "going", "gone"]),
  /** How many sessions of an agent account are still to be removed. None for a person. */
  sessionsLeft: count,
  /** The months, as `2026-11`, whose events were moved out of the database: what they hold of the account is not the console's to reach. Empty for a person. */
  monthsAway: z.array(z.string()),
  /**
   * Whether words with a name in them that may be theirs were left as written: a line of the feed
   * from before the console said whom it is about, or a message to an account, where another
   * member carries the same login or handle; and what a plugin's command was asked with, where
   * somebody else goes by the name too, or nothing tells it from a longer word.
   */
  namesLeft: z.boolean(),
  /**
   * Which of the lines the workspace says to whoever is not in, by their fields, held the login,
   * the handle, the address or the name they had when they were erased, where no other member who
   * was in went by it: the same letters, which may mean somebody else or be a word. An
   * administrator wrote them, looks at them and changes them, `PATCH /api/v1/workspace`: a line
   * that was changed since is not among them. Left out by a console that does not look.
   */
  linesLeft: z.optional(z.array(z.enum(WORKSPACE_LINES))),
});
export type RestErased = z.infer<typeof restErasedSchema>;

/**
 * The words that are the console's own, which no agent account may be called: what stands under
 * `/agents/` and `/api/v1/agents/` in an address, and what follows `console agent` in the
 * command, where a handle stands too.
 */
export const RESERVED_HANDLES: readonly string[] = [
  "new",
  "me",
  "proposals",
  "setup",
  "invite",
  "secret",
  "secrets",
  "signals",
  "record",
  "turns",
  "messages",
  "say",
  "listen",
  "hear",
  "settings",
  "move",
  "tell",
  "interrupt",
  "stop",
  "restart",
  "reset",
  "set",
  "wake",
];

/** Whether `value` is spelled as a handle is: lowercase letters, digits and hyphens, a letter or a digit first and last, of the length one may be. */
export function isHandle(value: string): boolean {
  return (
    value.length >= MIN_HANDLE_LENGTH &&
    value.length <= MAX_HANDLE_LENGTH &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(value)
  );
}

/**
 * An agent account's handle (ADR-0084): what the pages and the command call it by, `@mira`. One
 * among the workspace's agent accounts, and immutable once the account is made.
 */
const handle = z.string().check(
  z.refine(isHandle, "must be 2 to 39 lowercase letters, digits and hyphens"),
  z.refine((value) => !RESERVED_HANDLES.includes(value), "is a word the addresses use"),
);

/** A line a runner says: bounded, without characters that hide. */
const runnerLine = plainLine(MAX_RUNNER_LINE_LENGTH);
/**
 * How a model or a level of effort is spelled for the console to take it: letters, digits and a
 * few marks, beginning with a letter or a digit. The runner holds what a product says of itself
 * to the same rule before it says it on, so that one name the console would refuse does not
 * cost the account its heartbeat.
 */
export const RUNNER_CHOICE = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]*$/;
/** A model or a level of effort, as the product spells one. */
const runnerChoice = z
  .string()
  .check(z.minLength(1), z.maxLength(MAX_RUNNER_LINE_LENGTH), z.regex(RUNNER_CHOICE));

/** The model and the level of effort an agent runs with, or is to; `null` each for "as the product has it". */
export const restAgentChoiceSchema = z.object({
  model: z.nullable(z.string()),
  effort: z.nullable(z.string()),
});
export type RestAgentChoice = z.infer<typeof restAgentChoiceSchema>;

/** A count a runner measured: a whole number that is not below nought, or `null` where its system gives none. */
const measured = z.nullable(z.int().check(z.gte(0), z.lte(Number.MAX_SAFE_INTEGER)));
/** A process that lasts, as a runner says it: its program's name alone, the memory it holds in bytes, and for how many whole days it has run. */
const runnerLasting = z.object({
  name: plainLine(MAX_RUNNER_PROGRAM_LENGTH),
  memory: z.int().check(z.gte(0), z.lte(Number.MAX_SAFE_INTEGER)),
  days: z.int().check(z.gte(0), z.lte(100_000)),
});
/**
 * What a runner measured of its machine (ADR-0293, ADR-0298): the OS account's share, its
 * processes with the memory they hold in bytes and the work they did since the look before in
 * hundredths of one core, and those that last, outside the runner's own tree, the largest by
 * name; and the machine as a whole, its cores and the work they did since the look before, in
 * hundredths of one core as the account's, the load of the last minute, the memory there is
 * and what of it is free to use, and the swap in use. Each figure `null` where the system
 * gives none.
 */
const runnerLoad = z.object({
  at: instant,
  account: z.object({
    processes: measured,
    memory: measured,
    cpu: measured,
    lasting: z.nullable(
      z.object({
        count: z.int().check(z.gte(0), z.lte(1_000_000)),
        memory: z.int().check(z.gte(0), z.lte(Number.MAX_SAFE_INTEGER)),
        named: z.array(runnerLasting).check(z.maxLength(MAX_RUNNER_LASTING)),
      }),
    ),
  }),
  machine: z.object({
    cores: measured,
    cpu: measured,
    load: z.nullable(z.number().check(z.gte(0), z.lte(1_000_000))),
    memory: measured,
    free: measured,
    swap: measured,
  }),
});

/** Where a runner runs: the machine as it calls itself, its operating system, and the OS account. */
const machineWords = line(MAX_RUNNER_LINE_LENGTH);
const runnerMachine = z.object({ name: machineWords, os: machineWords, user: machineWords });
/**
 * The product a runner starts: the driver, what the product is called, its version, and whether
 * the driver was tried with it; and what the driver knows of the tools the product calls, where
 * it does not say each as it is called (ADR-0391).
 */
const runnerProduct = z.object({
  driver: runnerLine,
  name: runnerLine,
  version: z.nullable(runnerLine),
  tried: z.boolean(),
  tools: z.optional(z.enum(TOOL_CALLS_SAID)),
});
/** How many conversations a wake source counts, held to what a runner says at most. */
const gatherCount = z.int().check(z.gte(0), z.lte(MAX_RUNNER_GATHER_COUNT));
/**
 * How a wake source's gathering stands (ADR-0216): whether the account's store keeps the token
 * the source reads a conversation with, how many conversations hold something that waits to be
 * read, how many could not be read, the messenger refusing the read or failing at it
 * (`refused`), and when it last gathered or began to. Counts and a moment, never a conversation.
 */
const runnerGathering = z.object({
  token: z.boolean(),
  waiting: gatherCount,
  refused: gatherCount,
  at: z.nullable(instant),
});
/** A count of messages or of wakes a runner says of a day: held to a number no day reaches. */
const outsideCount = z.int().check(z.gte(0), z.lte(9_999_999));
/** An account at a messenger, as that messenger spells its id: never a name. */
const writerAccount = z.string().check(z.regex(WRITER_ACCOUNT));
/**
 * What people outside the console wrote to the account at a wake source's messenger in a day
 * (ADR-0354), as its runner counts it: when the day began, how many messages they said to it,
 * how many wakes those caused, a hand-over counted as one, how many were left by the account's
 * own word, how many wait to be handed over, and who wrote most, by the account the messenger
 * gives them. Counts and ids, never a word of a message nor a name.
 */
const runnerOutside = z.object({
  day: instant,
  messages: outsideCount,
  wakes: outsideCount,
  left: outsideCount,
  waiting: outsideCount,
  most: z
    .array(z.object({ writer: writerAccount, messages: outsideCount }))
    .check(z.maxLength(MAX_RUNNER_OUTSIDE_NAMED)),
});
/** The name of a reason of one, or of a place it listens at. */
const sourceReason = z.string().check(z.regex(/^[a-z][a-z0-9_]{0,39}$/));
/**
 * A wake source as its runner says it stands: by its module's name, since when, and why where it
 * does not listen, in the source's own words and by the name of the reason (`WAKE_SOURCE_REASONS`)
 * where it has one. A name this version does not know is taken too: a newer runner may say one.
 */
const runnerSource = z.object({
  name: z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/)),
  state: z.enum(WAKE_SOURCE_STATES),
  since: machineInstant,
  why: z.optional(runnerLine),
  reason: z.optional(sourceReason),
  /** How each place stands that it listens at, by its host, where there may be several and one can fail alone (ADR-0404). */
  places: z.optional(
    z
      .array(
        z.object({
          name: z.string().check(z.regex(WAKE_PLACE)),
          state: z.enum(WAKE_SOURCE_STATES),
          reason: z.optional(sourceReason),
        }),
      )
      .check(z.maxLength(MAX_RUNNER_PLACES)),
  ),
  /** How its gathering stands, where it gathers and listens; left out otherwise. */
  gathering: z.optional(runnerGathering),
  /** What outsiders wrote to the account there that day, where its source counts it; left out otherwise. */
  outside: z.optional(runnerOutside),
});
/**
 * A job as its runner says it (ADR-0295): what the desk's `runner.json` names, a command the
 * runner runs by itself every so many minutes. Its name, the minutes between two runs, its
 * command in a line with the account's secrets out, what it wakes the agent for, when its last
 * run ended and how, since when what it wakes for holds, and how many runs were skipped because
 * the one before was still going. Never a word a run wrote.
 */
const runnerJob = z.object({
  name: z.string().check(z.regex(/^[a-z0-9][a-z0-9-]{0,31}$/)),
  every: z.int().check(z.gte(MIN_RUNNER_JOB_EVERY), z.lte(MAX_RUNNER_JOB_EVERY)),
  command: plainLine(MAX_RUNNER_JOB_COMMAND_LENGTH),
  wake: z.enum(RUNNER_JOB_WAKES),
  ranAt: z.nullable(instant),
  ended: z.nullable(z.enum(RUNNER_JOB_ENDS)),
  /** The exit code of its last run, where it ended by itself. */
  code: z.optional(z.nullable(z.int())),
  since: z.nullable(instant),
  skipped: z.int().check(z.gte(0), z.lte(MAX_RUNNER_JOB_SKIPPED)),
});
/**
 * A window of what the product's subscription allows, as its runner last heard of it (ADR-0156):
 * what the driver calls it, how much of it is used where the product says, when it resets where
 * it says, whether the product itself calls it near its limit, and when the product said so.
 */
const runnerUsageWindow = z.object({
  name: plainLine(MAX_USAGE_WINDOW_NAME_LENGTH),
  used: z.nullable(z.number().check(z.gte(0), z.lte(1))),
  resetsAt: z.nullable(instant),
  near: z.optional(z.boolean()),
  at: instant,
});
/** What an account's own wake to come is called: a short name of lowercase letters, digits and hyphens. */
const ownWakeKey = z.string().check(z.regex(/^[a-z0-9][a-z0-9-]{0,39}$/));
/** A signal by its number alone: what an answer names one by where the record holds the rest. */
const restSignalRef = z.object({ number: z.int().check(z.positive()) });
/** What the product offers to choose from, and what the driver can do. */
const runnerOffers = z.object({
  models: z.array(runnerChoice).check(z.maxLength(MAX_RUNNER_OFFERS)),
  efforts: z.array(runnerChoice).check(z.maxLength(MAX_RUNNER_OFFERS)),
  steer: z.boolean(),
  images: z.boolean(),
  resume: z.boolean(),
});

/**
 * What `PUT /api/v1/agents/me/runner` is sent (ADR-0085, docs/specs/runner/the-heartbeat.md): the
 * runner's heartbeat, every thirty seconds and when the agent's state changes.
 */
export const restRunnerHeartbeatInputSchema = z.object({
  /** How the runner says its agent stands; `unheard` is the console's word, never the runner's. */
  state: z.enum(["running", "stopped", "refused", "failed"]),
  reason: z.enum(AGENT_STATE_REASONS),
  /** The number of the last signal delivered, every one before it too: the product took it, or the record says what became of it; `0` for none. */
  delivered: z.int().check(z.gte(0)),
  /** The open session, or `null`. */
  session: z.nullable(uuid),
  machine: runnerMachine,
  /** The package's version the runner runs from. */
  runner: runnerLine,
  product: runnerProduct,
  offers: runnerOffers,
  /** What the open session runs with; `null` each where the product's own choice stands. */
  running: z.object({ model: z.nullable(runnerChoice), effort: z.nullable(runnerChoice) }),
  /** The wake sources the runner keeps beside the console's own, and how each stands (ADR-0144). */
  sources: z.array(runnerSource).check(z.maxLength(MAX_RUNNER_SOURCES)),
  /**
   * Until when the agent stands so, where the runner knows (ADR-0150): for `usage_limit`, when
   * the product says its limit resets, which is when the runner brings the agent back. `null`
   * or left out where nothing says.
   */
  until: z.optional(z.nullable(machineInstant)),
  /** What the product last said of what its subscription allows (ADR-0156), a window each; empty where it has said nothing. */
  usage: z.array(runnerUsageWindow).check(z.maxLength(MAX_RUNNER_USAGE_WINDOWS)),
  /**
   * When the runner said the reason, by its machine's clock: a reason changes under a state
   * that stays, a turn completes or a new conversation begins while the agent runs on, and is
   * said again the same, so the console cannot tell a turn that just completed from one that
   * did an hour ago.
   */
  reasonAt: instant,
  /**
   * When the product's sign-in ends, where the runner knows, and by whose word (ADR-0261): the
   * product's own, or the day of the secret the product is handed as its sign-in. `null` where
   * the runner knows none.
   */
  signIn: z.nullable(z.object({ endsAt: machineInstant, by: z.enum(["product", "secret"]) })),
  /**
   * What keeps the runner running, as it finds of itself (ADR-0292): the service by its name,
   * `null` where none of the command's does, and whether what keeps it ends with a login
   * session of its OS account, `null` where nothing says. Left out where the runner cannot
   * tell.
   */
  kept: z.optional(z.object({ by: z.nullable(runnerLine), login: z.nullable(z.boolean()) })),
  /**
   * The jobs the runner runs by itself, as the desk's `runner.json` names them, and how each
   * stands (ADR-0295); empty or left out where the desk names none.
   */
  jobs: z.optional(z.array(runnerJob).check(z.maxLength(MAX_RUNNER_JOBS))),
  /**
   * What the runner last measured of its machine (ADR-0293), a few minutes apart: its OS
   * account's share and the machine's room. Left out until it has measured and where it
   * cannot; the console keeps what was last said.
   */
  load: z.optional(runnerLoad),
});
export type RestRunnerHeartbeatInput = z.infer<typeof restRunnerHeartbeatInputSchema>;

/**
 * How often a wake of an agent account's own comes again (ADR-0397): every so many `hours`; or
 * at the hour `at` of the workspace's clock, on each of `days`, on the day `monthDay` of each
 * month, the month's last where it has no such day, or every day where it names neither.
 */
export const restRhythmSchema = z.object({
  days: z.optional(z.array(z.enum(WAKE_DAYS)).check(z.minLength(1), z.maxLength(7))),
  monthDay: z.optional(z.int().check(z.gte(1), z.lte(31))),
  at: z.optional(z.string().check(z.regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/))),
  hours: z.optional(z.int().check(z.gte(1), z.lte(MAX_WAKE_EVERY_HOURS))),
});
export type RestRhythm = z.infer<typeof restRhythmSchema>;

/**
 * A wake an agent account raises for itself (ADR-0145), by its own command: now, or at a moment
 * to come, under a name of which one stands at a time. Its words are the account's own.
 */
export const restOwnWakeInputSchema = z.object({
  /** Left out of one that comes again and is kept already, its words stay. */
  text: z.optional(paragraphs(MAX_SIGNAL_LENGTH)),
  /** When it is raised; left out, now. Of one that comes again every so many hours, the first time. */
  at: z.optional(instant),
  /** What a wake to come is called: a second under the name takes the first one's place. */
  key: z.optional(ownWakeKey),
  /** How often it comes again (ADR-0397), under a name of its own; left out, it is raised once. */
  every: z.optional(
    restRhythmSchema.check(
      z.refine(
        (every) =>
          every.hours === undefined
            ? every.at !== undefined && (every.days === undefined || every.monthDay === undefined)
            : every.at === undefined && every.days === undefined && every.monthDay === undefined,
        "either hours alone, or an hour of the clock (at) with days, with monthDay or with neither",
      ),
    ),
  ),
});
export type RestOwnWakeInput = z.infer<typeof restOwnWakeInputSchema>;

/**
 * A wake an agent account keeps for later: what it is called, when it is raised, and its words.
 * Of one that comes again (ADR-0397), `at` is the next time, and what the console knows of the
 * last is said: when it was raised, as which signal, and how the turn that took it ended.
 */
export const restOwnWakeSchema = z.object({
  key: z.string(),
  at: instant,
  text: z.string(),
  createdAt: instant,
  every: z.optional(restRhythmSchema),
  /** The last time it was raised; left out before the first. `how` is `null` where the console does not know. */
  last: z.optional(
    z.object({
      signal: z.int().check(z.positive()),
      at: instant,
      how: z.nullable(z.enum(WAKE_ENDS)),
    }),
  ),
  /** How many times came while the last one raised waited, and the first of them. */
  passed: z.optional(z.object({ times: z.int().check(z.positive()), since: instant })),
});
export type RestOwnWake = z.infer<typeof restOwnWakeSchema>;

/** What raising one answers: the signal, for one raised now; the wake kept, for one to come. */
export const restOwnWakeRaisedSchema = z.object({
  signal: z.nullable(restSignalRef),
  kept: z.nullable(restOwnWakeSchema),
  /** The wake whose place the one kept took: the account kept it under the same name. */
  replaced: z.optional(restOwnWakeSchema),
  /** The signal that one was raised as last, where it still waits for the agent, with the new words. */
  waiting: z.optional(z.number()),
});
export type RestOwnWakeRaised = z.infer<typeof restOwnWakeRaisedSchema>;

/** How many accounts at a messenger one asking names. */
export const MAX_WRITERS_ASKED = 100;
const messengerId = z.string().check(z.regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/), z.maxLength(64));

/**
 * What `POST /api/v1/agents/me/writers` is sent, by an agent account for itself (ADR-0164), or by
 * any other member, an agent account of another console say (ADR-0394):
 * accounts at a messenger, each by the messenger's ids for its workspace and for itself, as a
 * message there names whoever wrote it.
 */
export const restWritersInputSchema = z.object({
  messenger: z.string().check(z.regex(/^[a-z][a-z0-9-]{1,31}$/)),
  accounts: z
    .array(z.object({ workspace: messengerId, account: messengerId }))
    .check(z.minLength(1), z.maxLength(MAX_WRITERS_ASKED)),
});
export type RestWritersInput = z.infer<typeof restWritersInputSchema>;

/**
 * Who an account at a messenger is to the agent account that asks (ADR-0164). `told` is whether
 * the console is told the accounts of that workspace at all, by a plugin that is enabled and
 * holds `people:accounts`: where it is not, nothing is known there, and `member` is `null` for
 * every account. `member` is the active member whose account it is, by their login, `null` for
 * one the account that asks may not see (ADR-0035), with what kind of member they are and
 * whether they supervise the account; `null` itself for an account that is no member's as far as
 * the console is told.
 *
 * `supervisor` is the whole of ADR-0084: an administrator, or anyone above the asker
 * in the reporting line, its manager and every level above. `administrator` and `line` say
 * which, and the other way too: `line` is where the member stands in the asker's line,
 * `manager` whom it reports to, `above` anyone further up, `report` whoever reports to it,
 * `below` anyone further down, `null` nowhere in it. An administrator may stand anywhere in
 * the line, below the asker too, and supervises it all the same.
 *
 * Any member but the account itself on its own session is told of no supervisor and of no line
 * (`false` and `null`), and of an administrator only where it sees the member (ADR-0394).
 */
export const restWriterSchema = z.object({
  workspace: z.string(),
  account: z.string(),
  told: z.boolean(),
  member: z.nullable(
    z.object({
      login: z.nullable(z.string()),
      kind: z.enum(PERSON_KINDS),
      supervisor: z.boolean(),
      administrator: z.boolean(),
      line: z.nullable(z.enum(["manager", "above", "report", "below"])),
    }),
  ),
});
export type RestWriter = z.infer<typeof restWriterSchema>;

/** What `POST /api/v1/agents/me/writers` answers: the accounts asked of, in the order asked. */
export const restWritersSchema = z.object({ items: z.array(restWriterSchema) });
export type RestWriters = z.infer<typeof restWritersSchema>;

/**
 * `GET /api/v1/agents/<handle>/wakes`: the wakes the account keeps for later, the soonest first.
 * The answer to one that was taken away says `waiting` where the last one it raised still waits
 * for the agent: the number of its signal, whose words say that it is not to be done.
 */
export const restOwnWakesSchema = z.object({
  items: z.array(restOwnWakeSchema),
  waiting: z.optional(z.number()),
});
export type RestOwnWakes = z.infer<typeof restOwnWakesSchema>;

/** A wake source by its name, as an account's settings name one and a wake's key begins with it. */
const listenSource = z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/));

/**
 * A place an agent account listens at (ADR-0190), as a wake's key names one after its source: a
 * conversation, or a thread of one after a colon, each spelled as a messenger spells an id or a
 * moment. What a part means is the wake source's own, which holds it to its shape before the
 * console is asked; the console keeps it as a name and reads nothing in it.
 */
const listenPlace = z
  .string()
  .check(z.regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(?::[A-Za-z0-9][A-Za-z0-9._-]{0,63})?$/));

/**
 * What `POST /api/v1/agents/me/listens` is sent, by an agent account for itself (ADR-0190,
 * ADR-0216, ADR-0323): what it says of where it listens at a messenger from now on. A
 * conversation said with `off` is left out of what its runner gathers for it, and said without
 * is followed, which puts back one left out: no conversation is heard whole, and what
 * following one means is its wake source's to say. A thread of one is followed, and with `off`
 * let go, which is kept as said, since the account's runner follows a thread by itself too.
 */
export const restListensInputSchema = z.object({
  listens: z.optional(
    z
      .array(
        z.object({
          source: listenSource,
          place: listenPlace,
          off: z.optional(z.boolean()),
        }),
      )
      .check(z.minLength(1), z.maxLength(MAX_AGENT_LISTENED)),
  ),
  /**
   * What the account says of a writer at a messenger (ADR-0355), by the account that
   * messenger gives them: how it takes what they say to it from now on. `now` wakes it at
   * once, `gathered` has it handed over at an interval, `off` leaves it with a count, and
   * `default` takes the word back, so that who they are decides again. `*` in a writer's
   * place is everyone there the console can say nothing of (`UNKNOWN_WRITERS`), whom no word
   * leaves. One of the two lists is sent at the least.
   */
  writers: z.optional(
    z
      .array(
        z
          .object({
            source: listenSource,
            writer: z.union([writerAccount, z.literal(UNKNOWN_WRITERS)]),
            how: z.enum([...WRITER_HOWS, "default"]),
          })
          .check(
            z.refine(({ writer, how }) => writer !== UNKNOWN_WRITERS || how !== "off", {
              path: ["how"],
              error: "Whoever the console can say nothing of is never left: say now or gathered.",
            }),
          ),
      )
      .check(z.minLength(1), z.maxLength(MAX_AGENT_WRITERS)),
  ),
});
export type RestListensInput = z.infer<typeof restListensInputSchema>;

/**
 * A place an agent account said a word of, as it is kept: the source, the place, whether the
 * word lets a thread go or leaves a conversation out of what is gathered (`off`), a thread or
 * a conversation it follows otherwise, and when it was said.
 */
export const restListenSchema = z.object({
  source: z.string(),
  place: z.string(),
  off: z.boolean(),
  at: instant,
});
export type RestListen = z.infer<typeof restListenSchema>;

/**
 * `GET /api/v1/agents/<handle>/listens`, and what saying one answers: where the account
 * listens by its own word, by source and place, and how many times that was said anew, which
 * the heartbeat answers too, so that a runner reads this again only when it changed.
 */
export const restListensSchema = z.object({
  items: z.array(restListenSchema),
  revision: z.int().check(z.gte(0)),
  /**
   * What the account said of writers (ADR-0355), by source and account, or `*` for everyone
   * there the console can say nothing of: how it takes each, and when it said so. How is read as a word, so that one a newer console keeps is shown as it
   * came. Left out by a console of before these words.
   */
  writers: z.optional(
    z.array(z.object({ source: z.string(), writer: z.string(), how: z.string(), at: instant })),
  ),
  /**
   * Whose words an administrator removed within the last two days (ADR-0357), the oldest
   * first, each by the digest of the wake source and their account there,
   * `sha256("<source>\n<account>")`, and the moment it is said until: the account's runner
   * lets go of what it holds of them, once for each such moment. Said to the account itself
   * alone, and left out where nobody was.
   */
  removed: z.optional(
    z.array(z.object({ digest: z.string().check(z.regex(/^[0-9a-f]{64}$/)), until: instant })),
  ),
});
export type RestListens = z.infer<typeof restListensSchema>;

/**
 * What `POST /api/v1/outsiders/erase` is sent (ADR-0354, ADR-0357): the wake source someone
 * outside the workspace wrote through, by its name, and the account that source's messenger
 * gives them. The console finds what it keeps of them by that id in a text, so it is held to
 * what a writer's is there (`writerIdProblem`). `cursor` is what the call before answered,
 * left out at the first.
 */
export const restOutsiderEraseInputSchema = z
  .object({
    source: listenSource,
    writer: writerAccount,
    cursor: z.optional(z.string().check(z.regex(/^[a-z-]{1,20}(?:\.[0-9a-f-]{1,36}){0,3}$/))),
  })
  .check((context) => {
    const { source, writer } = context.value;
    const problem = writerIdProblem(source, writer);
    if (problem !== undefined) {
      context.issues.push({
        code: "custom",
        message: problem,
        path: ["writer"],
        input: writer,
      });
    }
  });
export type RestOutsiderEraseInput = z.infer<typeof restOutsiderEraseInputSchema>;

/**
 * What it answers, in counts and never the account: how many of the agent accounts' words of the
 * writer went, in how many accounts' counts of a day they were named, how many wakes lost what
 * they carried, and how many events of a transcript were sealed, each by this call. `more` where
 * something is left to read: asked again with `cursor`, it goes on from there. All zero from the
 * first call to the one with no more, with no text left on the way, is what nothing being kept
 * of them reads as.
 */
export const restOutsiderErasedSchema = z.object({
  words: z.int().check(z.gte(0)),
  counts: z.int().check(z.gte(0)),
  signals: z.int().check(z.gte(0)),
  events: z.int().check(z.gte(0)),
  /** The months of the accounts' records whose tables are no longer in the console's database: not reached, as of a member erased. */
  monthsAway: z.array(z.string()),
  /**
   * How many long texts of a month this call passed over, since the store did not hand them out
   * or let them go: each stays as it was, whether it names the writer or not. The console says
   * it in every answer; the shape is one the answer gained after it first had one.
   */
  textsLeft: z.optional(z.array(z.object({ month: z.string(), texts: z.int().check(z.gte(1)) }))),
  more: z.boolean(),
  cursor: z.optional(z.string()),
});
export type RestOutsiderErased = z.infer<typeof restOutsiderErasedSchema>;

/**
 * What `POST /api/v1/agents/me/reset` is sent (ADR-0154): an agent account begins a new
 * conversation for itself, when the turn it asks in is over. Its words say why, which its
 * record keeps, and are what the new conversation reads first: they are needed.
 */
export const restOwnResetInputSchema = z.object({
  text: paragraphs(MAX_SIGNAL_LENGTH).check(
    z.refine((value) => value.trim().length > 0, "an account that begins anew says why"),
  ),
});
export type RestOwnResetInput = z.infer<typeof restOwnResetInputSchema>;

/** What the heartbeat is answered: where the account's record of signals stands, what its supervisors chose, and how the console has the agent. */
export const restRunnerHeartbeatSchema = z.object({
  latest: z.int().check(z.gte(0)),
  /** The number of the last signal the console has as delivered: where a runner that lost its own count goes on from. */
  delivered: z.int().check(z.gte(0)),
  settings: restAgentChoiceSchema,
  state: z.enum(AGENT_STATES),
  /**
   * How many times the account said anew where it listens (ADR-0190): a runner reads the
   * places again when the number is another than it last read.
   */
  listens: count,
  /**
   * How many times the account's settings were said anew (ADR-0385): a runner reads them
   * again when the number is another than the one it was started with. Left out by a console
   * of before 0.9.
   */
  settingsRevision: z.optional(count),
  /**
   * That the account is another runner's (ADR-0392): the console's own has it, or had it last
   * and what it left was not asked for since. Nothing this one said was taken: it stands back,
   * and whoever started it asks for what was left before the next begins. Left out otherwise.
   */
  elsewhere: z.optional(z.literal(true)),
});
export type RestRunnerHeartbeat = z.infer<typeof restRunnerHeartbeatSchema>;

/** How an agent account stands (ADR-0085), for whoever sees it: the state, why, since when, and when its runner was last heard from. */
export const restAgentStateSchema = z.object({
  state: z.enum(AGENT_STATES),
  reason: z.nullable(z.string()),
  /** Since when the state stands: not when the reason was said, which changes under a state that stays. */
  since: instant,
  /**
   * When the reason was said: the same moment as `since` where the two came together, a later
   * one where the reason changed under the state. `null` where the console keeps no moment for
   * it: the reason is then shown with none.
   */
  reasonAt: z.nullable(instant),
  heardAt: z.nullable(instant),
  /** Until when it stands so, where its runner said (ADR-0150): when a usage limit resets; `null` where nothing says. */
  until: z.nullable(instant),
});
export type RestAgentState = z.infer<typeof restAgentStateSchema>;

/**
 * What an agent account its runner runs is at (ADR-0332), read off its session as its events
 * arrive: the turn under way, the sub-agents at work, and when the last of either ended. The
 * moments are the console's own, of when it received what says so. How long an account is still
 * called at work after its work ended is whoever shows it's to say, and the pages and the
 * command say a minute.
 */
export const restAgentWorkSchema = z.object({
  /** The turn under way: since when, and what began it, a signal's source, `agent` or `own` where that is `person` and another agent account or the account itself sent it, `runner`, `itself` or `other`; `null` for none. */
  turn: z.nullable(z.object({ since: instant, by: z.string() })),
  /** The sub-agents at work, in the turn or past the end of the one that started them: how many, and since when the first of them is; `null` for none. */
  subagents: z.nullable(z.object({ count, since: instant })),
  /** When the console last received anything of its session; `null` where it never did. */
  lastAt: z.nullable(instant),
  /** When its last turn ended, the one before where one is under way; `null` where nothing says. */
  turnEndedAt: z.nullable(instant),
  /** When the last of its work ended, a turn or a sub-agent; `null` while any is under way, and where nothing says. */
  endedAt: z.nullable(instant),
});
export type RestAgentWork = z.infer<typeof restAgentWorkSchema>;

/** What a runner last said of itself, for the account's supervisors and for the account: where it runs, with what, what it offers and runs with, and what was chosen for it. */
export const restAgentRunnerSchema = z.object({
  delivered: z.int(),
  latest: z.int(),
  session: z.nullable(uuid),
  machine: z.nullable(z.object({ name: z.string(), os: z.string(), user: z.string() })),
  runner: z.nullable(z.string()),
  product: z.nullable(
    z.object({
      driver: z.string(),
      name: z.string(),
      version: z.nullable(z.string()),
      tried: z.boolean(),
      /** As a session's `product` has it. */
      tools: z.optional(z.enum(TOOL_CALLS_SAID)),
    }),
  ),
  offers: z.nullable(
    z.object({
      models: z.array(z.string()),
      efforts: z.array(z.string()),
      steer: z.boolean(),
      images: z.boolean(),
      resume: z.boolean(),
    }),
  ),
  running: z.nullable(restAgentChoiceSchema),
  settings: restAgentChoiceSchema,
  /**
   * When its product's sign-in ends, as its runner last said, and by whose word (ADR-0261);
   * left out where the runner knows none. `by` is read as a word, so that one a newer runner
   * says is shown as it came.
   */
  signIn: z.optional(z.object({ endsAt: instant, by: z.string() })),
  /**
   * What keeps its runner running, as the runner last said (ADR-0292): the service by its
   * name, `null` for none of the command's, and whether it ends with a login session of its OS
   * account, `null` where nothing says. Left out where the runner said none.
   */
  kept: z.optional(z.object({ by: z.nullable(z.string()), login: z.nullable(z.boolean()) })),
  /**
   * What its runner last measured of its machine (ADR-0293, ADR-0298), and when: the OS
   * account's share, for whoever reads the runner, and the machine as a whole, for an
   * administrator alone. The work, `cpu`, is in hundredths of one core in both; the memory in
   * use is `memory` less `free`. Each figure `null` where the runner's system gives none; left
   * out where the runner said none.
   */
  load: z.optional(
    z.object({
      at: instant,
      account: z.object({
        processes: z.nullable(z.int()),
        memory: z.nullable(z.int()),
        cpu: z.nullable(z.int()),
        lasting: z.nullable(
          z.object({
            count: z.int(),
            memory: z.int(),
            named: z.array(z.object({ name: z.string(), memory: z.int(), days: z.int() })),
          }),
        ),
      }),
      machine: z.optional(
        z.object({
          cores: z.nullable(z.int()),
          cpu: z.nullable(z.int()),
          load: z.nullable(z.number()),
          memory: z.nullable(z.int()),
          free: z.nullable(z.int()),
          swap: z.nullable(z.int()),
        }),
      ),
    }),
  ),
  /**
   * The wake sources its runner keeps beside the console's own, as it last said (ADR-0144);
   * left out where the runner says none. The state is read as a word, so that one a newer
   * runner says is shown as it came.
   */
  sources: z.optional(
    z.array(
      z.object({
        name: z.string(),
        state: z.string(),
        since: instant,
        why: z.optional(z.string()),
        /** The name of the reason (`WAKE_SOURCE_REASONS`), where the source has one: a word, as a newer runner may say another. */
        reason: z.optional(z.string()),
        /** How each place stands that it listens at, by its host, where its runner said it of each. */
        places: z.optional(
          z.array(
            z.object({ name: z.string(), state: z.string(), reason: z.optional(z.string()) }),
          ),
        ),
        /** How its gathering stands (ADR-0216), where its runner said: left out otherwise. */
        gathering: z.optional(
          z.object({
            token: z.boolean(),
            waiting: z.int(),
            refused: z.int(),
            at: z.nullable(instant),
          }),
        ),
        /** What outsiders wrote to the account there in a day (ADR-0354), where its runner said: left out otherwise. */
        outside: z.optional(
          z.object({
            day: instant,
            messages: z.int(),
            wakes: z.int(),
            left: z.int(),
            waiting: z.int(),
            most: z.array(z.object({ writer: z.string(), messages: z.int() })),
          }),
        ),
      }),
    ),
  ),
  /**
   * The jobs its runner runs by itself, as it last said (ADR-0295): each with its command in a
   * line, when it last ran and how, and since when what it wakes the agent for holds. Left out
   * where the runner says none. What it wakes for and how a run ended are read as words, so
   * that one a newer runner says is shown as it came.
   */
  jobs: z.optional(
    z.array(
      z.object({
        name: z.string(),
        every: z.int(),
        command: z.string(),
        wake: z.string(),
        ranAt: z.nullable(instant),
        ended: z.nullable(z.string()),
        code: z.optional(z.nullable(z.int())),
        since: z.nullable(instant),
        skipped: z.int(),
      }),
    ),
  ),
});
export type RestAgentRunner = z.infer<typeof restAgentRunnerSchema>;

/**
 * A signal (ADR-0085): what the console sends an agent account's runner, a record numbered per
 * account, with who sent it and where it came from.
 */
export const restSignalSchema = z.object({
  number: z.int().check(z.positive()),
  kind: z.enum(SIGNAL_KINDS),
  /** Who sent it, with the agent and the plugin they acted through; `null` for the console itself. */
  by: z.nullable(restPersonSchema),
  agent: z.nullable(z.string()),
  plugin: z.nullable(z.string()),
  source: z.enum(SIGNAL_SOURCES),
  /** What it refers to: a task (`#412`), a briefing (`day`), a thread; `null` for a supervisor's own. */
  key: z.nullable(z.string()),
  text: z.string(),
  /** For `set`: the model and the effort to run with from then on, the whole choice, `null` each for the product's own. */
  set: z.nullable(restAgentChoiceSchema),
  attachments: z.array(
    z.object({ id: uuid, name: z.string(), size: count, contentType: z.string() }),
  ),
  /**
   * Whether it waits (ADR-0214): it begins no turn by itself, and is handed to the agent with
   * the next signal that wakes it, or joins a turn under way as any other does. Left out of a
   * signal that wakes.
   */
  waits: z.optional(z.boolean()),
  at: instant,
});
export type RestSignal = z.infer<typeof restSignalSchema>;

/**
 * `GET /api/v1/agents/<handle>/signals?before=&limit=`: the record, the newest first, and whether
 * there is more before; and `delivered`, the number of the last signal delivered, every one
 * before it too (ADR-0131), as the account's runner last said, `0` for none: a signal of the
 * record is delivered where its number is no more than that.
 */
export const restSignalsSchema = z.object({
  items: z.array(restSignalSchema),
  more: z.boolean(),
  delivered: count,
});
export type RestSignals = z.infer<typeof restSignalsSchema>;

/**
 * What `POST /api/v1/agents/<handle>/signals` is sent, by a supervisor: the kind, the words for
 * the agent, and for `set` the model or the effort. A `tell` needs words; an `interrupt` takes
 * them, and without any stops the turn under way so that what the agent was sent and has not
 * taken is read now; `set` needs one of its two, a field left out staying as it is and `null`
 * meaning the product's own. A `tell` may wait (`waits`, ADR-0214): a word that changes nothing
 * of what the account does now, read with whatever wakes it next; no other kind may.
 */
export const restSignalInputSchema = z
  .object({
    kind: z.enum(SIGNAL_KINDS),
    text: z.optional(paragraphs(MAX_SIGNAL_LENGTH)),
    waits: z.optional(z.boolean()),
    set: z.optional(
      z.object({
        model: z.optional(z.nullable(runnerChoice)),
        effort: z.optional(z.nullable(runnerChoice)),
      }),
    ),
  })
  .check(
    z.refine(
      (input) => input.kind !== "tell" || (input.text ?? "").trim().length > 0,
      "a tell needs words",
    ),
    z.refine(
      (input) =>
        input.kind !== "set" ||
        (input.set !== undefined &&
          (input.set.model !== undefined || input.set.effort !== undefined)),
      "a set names a model or an effort",
    ),
    z.refine((input) => input.waits !== true || input.kind === "tell", "only a tell may wait"),
  );
export type RestSignalInput = z.infer<typeof restSignalInputSchema>;

/** What an event of a session's report is: what the agent said or thought, a tool it called, and what the tool answered. */
export const REPORT_EVENT_KINDS = ["assistant", "thinking", "tool_call", "tool_result"] as const;
/** A count of tokens in a report: a turn that read nothing counted nothing, and says none (ADR-0391). */
const reportCount = z.int().check(z.positive(), z.lte(Number.MAX_SAFE_INTEGER));
/** Signals in a report, by their numbers: ranges, each from a number to one. */
const reportRanges = z
  .array(z.tuple([reportCount, reportCount]).check(z.refine(([from, to]) => from <= to)))
  .check(z.maxLength(MAX_REPORT_RANGES));
/**
 * What a product's own session reports of one turn through the console (ADR-0383), where the
 * product works on a machine the account's runner cannot reach: written by `console agent
 * record` there, from the product's own record of the turn, and read by the account's runner
 * as the record's lines. `session` is the session at the product's provider that the report is
 * of, as the product names it to itself: the account's runner reads the reports of the one it
 * speaks to, and of no other. `key` names the report, so that one sent twice is one; `over` says
 * that the turn ended with it; `tokens` is what the turn read, where the product counted it,
 * and is left out where it counted nothing, never zero; `events` is what the agent did, in
 * order and each within a bound, and `left` how many more the report holds no room for. `read`
 * says which messages of the account's runner the turn read (ADR-0384), by the numbers of the
 * signals in the lines the runner wrote into them: `said` under a header of their own, `named`
 * as standing above; it is left out where the product's record does not tell. All of it comes
 * from a machine nobody here controls: data, parsed here and bounded, and never run.
 */
export const agentReportSchema = z.object({
  session: z
    .string()
    .check(z.regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/), z.maxLength(MAX_SIGNAL_KEY_LENGTH)),
  key: z
    .string()
    .check(z.regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/), z.maxLength(MAX_SIGNAL_KEY_LENGTH)),
  over: z.boolean(),
  /** The model and the effort the session ran the turn with, and the product's version, each where it said. */
  model: z.optional(runnerChoice),
  effort: z.optional(runnerChoice),
  version: z.optional(runnerChoice),
  tokens: z.optional(
    z.object({
      read: reportCount,
      cached: z.optional(count),
      written: z.optional(count),
      context: z.optional(reportCount),
    }),
  ),
  read: z.optional(z.object({ said: reportRanges, named: reportRanges })),
  events: z
    .array(
      z.object({
        kind: z.enum(REPORT_EVENT_KINDS),
        text: z.string().check(z.maxLength(MAX_REPORT_TEXT_LENGTH)),
        /** For a call: the tool, and the id its answer names it by. For an answer: that id, and whether the tool failed. */
        tool: z.optional(runnerChoice),
        id: z.optional(runnerChoice),
        error: z.optional(z.boolean()),
      }),
    )
    .check(z.maxLength(MAX_REPORT_EVENTS)),
  left: z.optional(count),
});
export type AgentReport = z.infer<typeof agentReportSchema>;

/**
 * What `POST /api/v1/agents/me/reports` is sent (ADR-0383): one report of a turn, by the
 * account's own command where its product works. The console takes the account's secrets out
 * of it, keeps it until the account's runner read it, and sends it on the runner's stream.
 */
export const restAgentReportInputSchema = agentReportSchema;
export type RestAgentReportInput = z.infer<typeof restAgentReportInputSchema>;

/** What that route answers: whether the console had a report of that name already, which changes nothing. */
export const restAgentReportKeptSchema = z.object({ known: z.boolean() });
export type RestAgentReportKept = z.infer<typeof restAgentReportKeptSchema>;

/**
 * What `POST /api/v1/agents/me/signals` is sent, by an account's own runner (ADR-0085): a wake
 * one of its wake sources raised on the machine, from the messenger, with what it is about as
 * its `key`, a thread say, and someone else's words as its `text`. Nothing else is raised this
 * way: a runner tells its own agent nothing in anyone's name. The source says whether what it
 * raises waits (`waits`, ADR-0214).
 */
export const restRunnerWakeSchema = z.object({
  kind: z.literal("wake"),
  source: z.literal("messenger"),
  key: plainLine(MAX_SIGNAL_KEY_LENGTH),
  text: z.optional(paragraphs(MAX_SIGNAL_LENGTH)),
  waits: z.optional(z.boolean()),
});
export type RestRunnerWake = z.infer<typeof restRunnerWakeSchema>;

/**
 * The invitation that leads a machine to an agent account (ADR-0088), as it stands: when it was
 * made, by whom, and when it ends. Never its code, which is shown once, when it is made.
 */
export const restAgentInvitationSchema = z.object({
  createdAt: instant,
  expiresAt: instant,
  by: z.nullable(restPersonSchema),
});
export type RestAgentInvitation = z.infer<typeof restAgentInvitationSchema>;

/** `GET /api/v1/agents/<handle>/invitation`: the invitation, or `null` where none stands. */
export const restAgentInvitationStateSchema = z.object({
  invitation: z.nullable(restAgentInvitationSchema),
});
export type RestAgentInvitationState = z.infer<typeof restAgentInvitationStateSchema>;

/**
 * What making an invitation answers, this once: the code, and the command that sets a machine
 * up with it. The code is no credential: it says which account a setup is for.
 */
export const restAgentInvitationMadeSchema = z.object({
  invitation: restAgentInvitationSchema,
  code: z.string(),
  command: z.string(),
});
export type RestAgentInvitationMade = z.infer<typeof restAgentInvitationMadeSchema>;

/**
 * `GET /api/v1/setup/<code>`: what an invitation's code opens, for whoever holds it, signed in or
 * not: the account a setup is for, with the login it signs in with; its workspace, with the
 * services its agents work with; the driver the account's settings name (ADR-0385), `null` where
 * they name none, so that a machine is looked at for that product before anyone signs in; and
 * the console to come back to. Nothing secret.
 */
export const restAgentSetupSchema = z.object({
  account: z.object({
    handle: z.string(),
    name: z.nullable(z.string()),
    title: z.nullable(z.string()),
    login: z.string(),
    host: z.enum(PROVIDER_KEYS),
    avatarParts: z.nullable(restAvatarPartsSchema),
  }),
  workspace: z.object({
    name: z.string(),
    handle: z.nullable(z.string()),
    domain: z.nullable(z.string()),
    services: restWorkspaceServicesSchema,
  }),
  driver: z._default(z.nullable(z.string()), null),
  console: z.object({ url: z.string() }),
  expiresAt: instant,
});
export type RestAgentSetup = z.infer<typeof restAgentSetupSchema>;

/** How many bytes of UTF-8 a text is, without encoding one that cannot be over or under the bound anyway. */
function utf8Within(value: string, bytes: number): boolean {
  if (value.length > bytes) {
    return false;
  }
  return value.length * 3 <= bytes || new TextEncoder().encode(value).byteLength <= bytes;
}

/**
 * What `POST /api/v1/agents/me/sessions` is sent (ADR-0085, docs/specs/runner.md): what the
 * session the runner begins runs, and where.
 */
export const restAgentSessionInputSchema = z.object({
  product: runnerProduct,
  model: z.nullable(runnerChoice),
  effort: z.nullable(runnerChoice),
  /** Whether the conversation of the session before is gone on with. */
  resumed: z.boolean(),
  machine: runnerMachine,
});
export type RestAgentSessionInput = z.infer<typeof restAgentSessionInputSchema>;

/**
 * A session of an agent account's runner (ADR-0086): the lifetime of one process of its product,
 * which leaves a transcript. The row stays, and says what the session held, whatever becomes of
 * the month its events are kept under. A runner of the line before reads it too, of the session it
 * has open while it is updated (ADR-0025): what that line reads of it is answered for one line
 * more, and may go with the next.
 */
export const restAgentSessionSchema = z.object({
  id: uuid,
  /** The month it began in, as `2026-11`: what its events and its pictures are kept under. */
  month: z.string(),
  startedAt: instant,
  /** When it ended, and how; `null` each while it is open. */
  endedAt: z.nullable(instant),
  ended: z.nullable(z.enum(SESSION_ENDS)),
  product: z.object({
    driver: z.string(),
    name: z.string(),
    version: z.nullable(z.string()),
    tried: z.boolean(),
    /**
     * What is known of the tools the product calls, where its record does not hold each as it is
     * called (ADR-0391): `reported`, the product's own session says them once a turn is over;
     * `unsaid`, it tells none. Left out where each call is an event.
     */
    tools: z.optional(z.enum(TOOL_CALLS_SAID)),
  }),
  model: z.nullable(z.string()),
  effort: z.nullable(z.string()),
  resumed: z.boolean(),
  machine: z.object({ name: z.string(), os: z.string(), user: z.string() }),
  /** The number of its last event; `0` for none. */
  events: count,
  lastEventAt: z.nullable(instant),
  /**
   * Whether its events are put away: the month they are kept under is not with the database now,
   * or every one of them is past thirty days, which nobody reads through the console (ADR-0230).
   */
  away: z.boolean(),
  /**
   * What of its events the asker does not read through the console (ADR-0230): the event `upTo`
   * and those before it, which the console received over a week ago and an administrator alone
   * reads (`kept: "administrators"`), or over thirty days ago and nobody reads through the
   * console, put away (`kept: "away"`). `null` where the asker reads every one.
   */
  older: z.nullable(z.object({ upTo: count, kept: z.enum(["administrators", "away"]) })),
});
export type RestAgentSession = z.infer<typeof restAgentSessionSchema>;

/** `GET /api/v1/agents/<handle>/sessions?before=&limit=`: the sessions, the newest first, whether there are more before, and how many. */
export const restAgentSessionsSchema = z.object({
  items: z.array(restAgentSessionSchema),
  more: z.boolean(),
  /**
   * How many there are from where this page begins (`before`), it and every older page after
   * it: what a page that grows the list by a press says is left (ADR-0275).
   */
  total: count,
});
export type RestAgentSessions = z.infer<typeof restAgentSessionsSchema>;

/**
 * A signal a turn of an agent account was handed (ADR-0233), as its transcript names it beside
 * its words, which are not read for it: its number, where it came from, its kind and its key,
 * each `null` where the transcript names none, and whether it waited to be handed with the
 * next signal that woke the agent (ADR-0214).
 */
export const restTurnSignalSchema = z.object({
  number: z.nullable(count),
  source: z.nullable(z.string()),
  kind: z.nullable(z.string()),
  key: z.nullable(z.string()),
  waited: z.boolean(),
  /**
   * Of a member's word (`source` `person`), whose it was as the signal's record says: `person`,
   * `agent` for another agent account, or `own` for a wake or a reset the account sent itself,
   * and what that member is called, a login, or a handle as `@mira`. Of a wake of the board's
   * (`source` `board`), whose act there it is of, whoever wrote the comment say. Left out of any
   * other, and where no member did it.
   */
  sender: z.optional(z.object({ is: z.string(), name: z.string() })),
});
export type RestTurnSignal = z.infer<typeof restTurnSignalSchema>;

/**
 * A turn of an agent account, read off its transcript without its content (ADR-0233): from what
 * it was handed, or from what the product began by itself, to the `status` that says it
 * completed. What it cost is said in tokens, the product's own count (ADR-0265).
 */
export const restAgentTurnSchema = z.object({
  /** The session it is of, and the number of its first event there. */
  session: uuid,
  n: count,
  /** When its first event was and when its last was, as the runner said them. */
  begun: instant,
  last: instant,
  /** When the console received its first event: what `since` and `before` are held to. */
  received: instant,
  how: z.enum(TURN_ENDS),
  /** What it was handed, in the order the agent took it; none where the product began it by itself. */
  woke: z.array(restTurnSignalSchema),
  /**
   * The tools the account called in it, and the tools its sub-agents called for it: those that
   * were heard of, where `unknown` says that they may not be all.
   */
  tools: count,
  subagentTools: count,
  /**
   * What is not known of it, a word each of `TURN_UNKNOWNS` (ADR-0391), and left out where all
   * is: the product tells no tool calls, or nobody heard how it ended, whose `last` is then the
   * last that was heard of it. A word that is none of them is passed over: a later console may
   * say one more.
   */
  unknown: z.optional(z.array(z.string())),
  /** The tokens its requests read over it, the conversation whole at each; `null` where the product counted none. */
  read: z.nullable(count),
  /** Of `read`, the tokens the product read from its cache; `null` where it did not say. */
  cached: z.nullable(count),
  /** The tokens its requests wrote, thoughts among them; `null` where the product did not say. */
  written: z.nullable(count),
  /** The conversation as the last of its requests read it, in tokens; `null` where the product did not say. */
  context: z.nullable(count),
  /**
   * Where sub-agents of its session were at work after it ended and before the next turn began
   * (ADR-0332), as the runner said the moments: left out where none was. With the turn itself it
   * is the time the account worked, however many sub-agents ran at once.
   */
  subagentsAfter: z.optional(z.array(z.object({ from: instant, to: instant }))),
});
export type RestAgentTurn = z.infer<typeof restAgentTurnSchema>;

/**
 * An agent account's conversation as it stands (ADR-0233, ADR-0265): since when it is counted
 * and why from then, through how many sessions, and the last turn the product counted, whose
 * `context` is how large the conversation is where that turn completed in it.
 */
export const restAgentConversationSchema = z.object({
  /**
   * Since when it is counted: `begun`, from the session that began it; `compacted`, from the
   * product's last compaction of it; `kept`, from the oldest of it the database keeps, where
   * what began it is put away.
   */
  since: instant,
  from: z.enum(["begun", "compacted", "kept"]),
  /** The sessions it went on through, the one it is counted from among them. */
  sessions: count,
  /**
   * The last turn the product counted, of this conversation or one before: when it completed,
   * the tokens it read, and the conversation as its last request read it. `context` is `null`
   * where the product said none, and where the turn lies before the session that began this
   * conversation or before its last compaction: the console tells which by the turn's place in
   * the transcript, so a reader compares no `at`, the runner's clock, with `since`. `null`
   * where none was counted, or none the asker reads that far back.
   */
  last: z.nullable(z.object({ at: instant, read: count, context: z.nullable(count) })),
});
export type RestAgentConversation = z.infer<typeof restAgentConversationSchema>;

/**
 * `GET /api/v1/agents/<handle>/turns?since=&before=&limit=`: the turns that began from `since`
 * on, the newest first, whether there are more before, and the conversation as it stands; for
 * whoever reads the account's transcript, as far back as they read it (ADR-0230).
 */
export const restAgentTurnsSchema = z.object({
  items: z.array(restAgentTurnSchema),
  more: z.boolean(),
  /** Where the turns were read from: `since`, or as far back as the asker reads where that is later. */
  since: instant,
  conversation: z.nullable(restAgentConversationSchema),
});
export type RestAgentTurns = z.infer<typeof restAgentTurnsSchema>;

/**
 * What `POST /api/v1/agents/me/sessions/<id>/end` is sent: how the session ended, as the runner
 * saw it. A runner of the line before sends it too, for the session it has open while it is
 * updated (ADR-0025): what that line sends is taken for one line more, and goes with the next.
 */
export const restAgentSessionEndInputSchema = z.object({
  how: z.enum(["stopped", "restarted", "reset", "crashed", "exited"]),
});
export type RestAgentSessionEndInput = z.infer<typeof restAgentSessionEndInputSchema>;

/** A fact about a block of a transcript: a word, a number, a yes or a no. Shown as text, never run. */
const transcriptFact = z.union([
  z.string().check(z.maxLength(MAX_TRANSCRIPT_FACT_LENGTH)),
  z.number(),
  z.boolean(),
  z.null(),
]);

/**
 * One event of a session's transcript as its runner reports it (ADR-0086): a whole block,
 * numbered per session from 1, with what a person reads of it as text and a few facts about it.
 * The text is whatever the product said, control characters and all: it is kept as data and
 * shown as text, so nothing of it is refused but its length.
 */
export const restTranscriptEventInputSchema = z.object({
  n: z.int().check(z.positive()),
  kind: z.enum(TRANSCRIPT_KINDS),
  /** When it happened, as the runner's clock had it. */
  at: instant,
  text: z
    .string()
    .check(z.refine((value) => utf8Within(value, MAX_TRANSCRIPT_TEXT_BYTES), "is too long")),
  data: z.optional(
    z
      .record(
        z.string().check(z.minLength(1), z.maxLength(MAX_TRANSCRIPT_FACT_NAME_LENGTH)),
        transcriptFact,
      )
      .check(
        z.refine((data) => Object.keys(data).length <= MAX_TRANSCRIPT_FACTS, "has too many facts"),
      ),
  ),
  /** The pictures of the block, by the ids their upload answered, of this session. */
  files: z.optional(z.array(uuid).check(z.maxLength(MAX_TRANSCRIPT_ATTACHMENTS))),
});
export type RestTranscriptEventInput = z.infer<typeof restTranscriptEventInputSchema>;

/**
 * What `POST /api/v1/agents/me/sessions/<id>/events` is sent: a batch, in order. The same number
 * sent again changes nothing. A runner of the line before sends it too, for the session it has
 * open while it is updated (ADR-0025): what that line sends, an event's own shape with it, is
 * taken for one line more, and goes with the next.
 */
export const restTranscriptBatchInputSchema = z.object({
  events: z
    .array(restTranscriptEventInputSchema)
    .check(z.minLength(1), z.maxLength(MAX_TRANSCRIPT_BATCH)),
});
export type RestTranscriptBatchInput = z.infer<typeof restTranscriptBatchInputSchema>;

/** What a batch is answered: the number of the session's last event now, which the next batch goes on from. */
export const restTranscriptBatchSchema = z.object({ last: count });
export type RestTranscriptBatch = z.infer<typeof restTranscriptBatchSchema>;

/** A picture of a transcript, as its upload answers it and as an event names it. */
export const restTranscriptFileSchema = z.object({
  id: uuid,
  name: z.string(),
  size: count,
  contentType: z.string(),
});
export type RestTranscriptFile = z.infer<typeof restTranscriptFileSchema>;

/**
 * One event of a session's transcript as it is read (ADR-0086). `text` is the whole text, or its
 * beginning where `whole` says how many bytes the whole is, which is read apart. A sealed event
 * keeps its number, its kind and its time, and says who sealed it, when and why in place of what
 * it held.
 */
export const restTranscriptEventSchema = z.object({
  n: z.int().check(z.positive()),
  kind: z.enum(TRANSCRIPT_KINDS),
  at: instant,
  text: z.string(),
  whole: z.nullable(count),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  files: z.array(restTranscriptFileSchema),
  sealed: z.nullable(
    z.object({ by: z.nullable(restPersonSchema), at: instant, reason: z.string() }),
  ),
});
export type RestTranscriptEvent = z.infer<typeof restTranscriptEventSchema>;

/** `GET /api/v1/agents/<handle>/sessions/<id>/events?after=&limit=`: the events after a number, in order, and whether there are more. */
export const restTranscriptEventsSchema = z.object({
  items: z.array(restTranscriptEventSchema),
  more: z.boolean(),
});
export type RestTranscriptEvents = z.infer<typeof restTranscriptEventsSchema>;

/** `GET /api/v1/agents/<handle>/sessions/<id>/events/<n>/text`: the whole text of one event, where its row keeps the beginning alone. */
export const restTranscriptTextSchema = z.object({
  n: z.int().check(z.positive()),
  text: z.string(),
});
export type RestTranscriptText = z.infer<typeof restTranscriptTextSchema>;

/** What sealing an event is sent: why, in a line, which stays on the record in place of what the event held. */
export const restTranscriptSealInputSchema = z.object({ reason: line(MAX_SEAL_REASON_LENGTH) });
export type RestTranscriptSealInput = z.infer<typeof restTranscriptSealInputSchema>;

export { isSecretName };

/**
 * A secret of an agent account's store as a listing says it (ADR-0087): its name, when it was
 * set, whether a supervisor seeded it, and the day its value ends on where one is known. Never
 * its value.
 */
export const restAgentSecretSchema = z.object({
  name: z.string(),
  setAt: instant,
  seeded: z.boolean(),
  expiresOn: z.nullable(day),
  /**
   * The host the secret belongs to (ADR-0208), the page's it was first typed into or kept
   * from; `null` until then, as for a secret kept before a console kept hosts.
   */
  host: z.nullable(z.string()),
});
export type RestAgentSecret = z.infer<typeof restAgentSecretSchema>;

/** `GET /api/v1/agents/me/secrets` and `GET /api/v1/agents/<handle>/secrets`: the names, by name. */
export const restAgentSecretsSchema = z.object({ items: z.array(restAgentSecretSchema) });
export type RestAgentSecrets = z.infer<typeof restAgentSecretsSchema>;

/** `GET /api/v1/agents/me/secrets/<name>`: the secret with its value, for the account itself alone. */
export const restAgentSecretValueSchema = z.object({
  name: z.string(),
  setAt: instant,
  seeded: z.boolean(),
  expiresOn: z.nullable(day),
  host: z.nullable(z.string()),
  value: z.string(),
});
export type RestAgentSecretValue = z.infer<typeof restAgentSecretValueSchema>;

/**
 * What `PUT .../secrets/<name>` is sent: the value, up to `MAX_AGENT_SECRET_BYTES` of UTF-8,
 * and optionally the day it ends on, a product's long-lived token say, `null` for none.
 */
export const restAgentSecretInputSchema = z.object({
  value: z.string().check(z.minLength(1), z.maxLength(MAX_AGENT_SECRET_BYTES)),
  expiresOn: z.optional(z.nullable(day)),
});
export type RestAgentSecretInput = z.infer<typeof restAgentSecretInputSchema>;

/** A host as the console keeps one (ADR-0208): as a browser says a page's. */
const secretHost = z.string().check(
  z.maxLength(MAX_SECRET_HOST_LENGTH),
  z.refine((value) => isSecretHost(value)),
);

/**
 * What `PUT .../secrets/<name>/host` is sent (ADR-0208): the host the secret belongs to from
 * now on, as a browser says a page's host (`github.com`, `localhost:8080`), or `null` for none,
 * so that its next use says it. `first` is a first use's: the host is taken only where the
 * secret has none yet, so that of two first uses at once one alone takes it, and the answer
 * says where it belongs either way.
 */
export const restAgentSecretHostInputSchema = z.object({
  host: z.nullable(secretHost),
  first: z.optional(z.boolean()),
});
export type RestAgentSecretHostInput = z.infer<typeof restAgentSecretHostInputSchema>;

/**
 * What `POST /api/v1/agents/<handle>/secret-approvals` is sent (ADR-0331): a secret of the
 * account's; the host of the sign-in it is typed into, which stands in a frame; and the host of
 * the page that frame is in, another one.
 */
export const restAgentSecretApprovalInputSchema = z
  .object({ name: z.string().check(z.refine(isSecretName)), host: secretHost, within: secretHost })
  .check(z.refine(({ host, within }) => host !== within));
export type RestAgentSecretApprovalInput = z.infer<typeof restAgentSecretApprovalInputSchema>;

/**
 * A sign-in a supervisor approved for an agent account (ADR-0331): this secret of the
 * account's, into a frame of this host, within a page of that one, and no other.
 */
export const restAgentSecretApprovalSchema = z.object({
  id: uuid,
  name: z.string(),
  host: z.string(),
  within: z.string(),
  /** Who approved it; `null` for someone who is no longer there. */
  by: z.nullable(restPersonSchema),
  /** The agent they did it through, when they acted with a token; `null` when they did it themselves. */
  agent: z.nullable(z.string()),
  at: instant,
});
export type RestAgentSecretApproval = z.infer<typeof restAgentSecretApprovalSchema>;

/**
 * `GET /api/v1/agents/<handle>/secret-approvals` for a supervisor, and
 * `GET /api/v1/agents/me/secret-approvals` for the account itself: the sign-ins approved, the
 * newest first.
 */
export const restAgentSecretApprovalsSchema = z.object({
  items: z.array(restAgentSecretApprovalSchema),
});
export type RestAgentSecretApprovals = z.infer<typeof restAgentSecretApprovalsSchema>;

/** One line of the account's record of its store (ADR-0087): what was done to which secret, by whom and through which agent; never a value. */
export const restAgentSecretAccessSchema = z.object({
  id: z.int().check(z.positive()),
  name: z.string(),
  action: z.enum(SECRET_ACCESSES),
  /** Who did it: the account itself, or a supervisor; `null` for someone who is no longer there. */
  by: z.nullable(restPersonSchema),
  /** The agent they did it through, when they acted with a token; `null` when they did it themselves. */
  agent: z.nullable(z.string()),
  /** Whether a supervisor's doing, where the account's own otherwise. */
  seeded: z.boolean(),
  /** The sign-in that was approved or taken back, as its approval says it; `null` for anything else done. */
  host: z.nullable(z.string()),
  within: z.nullable(z.string()),
  /** Where a value was `said` (ADR-0398): `/projects/<key>` or another part of the console, or a messenger; `null` for anything else done. */
  place: z.nullable(z.string()),
  /** The member it was said to there; `null` where it was to nobody alone, and for anything else done. */
  to: z.nullable(restPersonSchema),
  at: instant,
});
export type RestAgentSecretAccess = z.infer<typeof restAgentSecretAccessSchema>;

/** `GET /api/v1/agents/<handle>/secret-accesses?before=&limit=`: the record, the newest first, whether there is more before, and how many lines. */
export const restAgentSecretAccessesSchema = z.object({
  items: z.array(restAgentSecretAccessSchema),
  more: z.boolean(),
  /**
   * How many there are from where this page begins (`before`), it and every older page after
   * it: what a page that grows the list by a press says is left (ADR-0275).
   */
  total: count,
});
export type RestAgentSecretAccesses = z.infer<typeof restAgentSecretAccessesSchema>;

/**
 * What `POST /api/v1/agents/me/words` is sent (ADR-0398): words the account is about to say
 * where the console does not carry them, at a messenger; and, where it lets secrets of its own
 * through in them, which, by name, where it says them, and the login of the member it says them to.
 */
export const restAgentWordsInputSchema = z.object({
  /** Each looked through for itself: the words, and the name of the thread they open. */
  texts: z.array(z.string()).check(z.minLength(1), z.maxLength(MAX_AGENT_WORDS)),
  said: z.optional(
    z.object({
      secrets: z.array(z.string().check(z.refine(isSecretName))).check(z.minLength(1)),
      /** The messenger, by its wake source's name. */
      place: listenSource,
      to: z.optional(plainLine(MAX_LOGIN_LENGTH)),
    }),
  ),
});
export type RestAgentWordsInput = z.infer<typeof restAgentWordsInputSchema>;

/**
 * What is held in such words: each secret they hold that was not named, by its name in the
 * account's store or by what its form says it is (`github-token`), and as a sentence calls it;
 * never a value. None, and they may be said.
 */
export const restAgentWordsSchema = z.object({
  held: z.array(z.object({ name: z.string(), what: z.string() })),
});
export type RestAgentWords = z.infer<typeof restAgentWordsSchema>;

/**
 * What `POST /api/v1/agents/<handle>/secret-offers` is sent (ADR-0169): the name the offerer
 * proposes, the value, up to `MAX_AGENT_SECRET_BYTES` of UTF-8, what it is for in a line, and
 * optionally the day the value ends on.
 */
export const restAgentSecretOfferInputSchema = z.object({
  name: z.string().check(z.refine(isSecretName)),
  value: z.string().check(z.minLength(1), z.maxLength(MAX_AGENT_SECRET_BYTES)),
  note: z.optional(z.nullable(line(MAX_SECRET_OFFER_NOTE_LENGTH))),
  expiresOn: z.optional(z.nullable(day)),
});
export type RestAgentSecretOfferInput = z.infer<typeof restAgentSecretOfferInputSchema>;

/**
 * A secret offered to an agent account (ADR-0169), as its listing says it: never its value. The
 * name the offerer proposed, what they said it is for, who offered it and through which agent,
 * how it stands, until when it waits, and, once the account took it, the name it keeps it under.
 */
export const restAgentSecretOfferSchema = z.object({
  id: uuid,
  name: z.string(),
  note: z.nullable(z.string()),
  /** Who offered it; `null` for someone who is no longer there. */
  by: z.nullable(restPersonSchema),
  /** The agent they offered it through, when they acted with a token; `null` when they did it themselves. */
  agent: z.nullable(z.string()),
  expiresOn: z.nullable(day),
  state: z.enum(SECRET_OFFER_STATES),
  at: instant,
  /** Until when it waits: past it, the offer is gone as one left is. */
  endsAt: instant,
  /** When the account took or left it, or its days ran out; `null` while it waits. */
  decidedAt: z.nullable(instant),
  /** The name the account keeps it under, once taken; `null` otherwise. */
  takenAs: z.nullable(z.string()),
});
export type RestAgentSecretOffer = z.infer<typeof restAgentSecretOfferSchema>;

/**
 * `GET /api/v1/agents/me/secret-offers`, the offers that wait for the account itself, and
 * `GET /api/v1/agents/<handle>/secret-offers`, the account's record of them for a supervisor,
 * the newest first.
 */
export const restAgentSecretOffersSchema = z.object({
  items: z.array(restAgentSecretOfferSchema),
});
export type RestAgentSecretOffers = z.infer<typeof restAgentSecretOffersSchema>;

/**
 * What `POST /api/v1/agents/me/secret-offers/<id>/take` is sent: the name to keep the value
 * under, where another than the one offered, and whether it takes the place of a secret the
 * account keeps under that name already.
 */
export const restAgentSecretOfferTakeInputSchema = z.object({
  as: z.optional(z.string().check(z.refine(isSecretName))),
  replace: z.optional(z.boolean()),
});
export type RestAgentSecretOfferTakeInput = z.infer<typeof restAgentSecretOfferTakeInputSchema>;

/**
 * `GET /api/v1/me/manager`: whom whoever asks reports to, a person or an agent account, `null`
 * for nobody; and the administrators of the workspace, who stand in where there is nobody, or
 * the manager is out (ADR-0084), whoever asks left out where they are one (ADR-0180). A manager
 * is whom a member turns to first, not a rule of the board: a decision is addressed to whomever
 * the asker names.
 */
export const restManagerSchema = z.object({
  manager: z.nullable(restPersonSchema),
  administrators: z.array(restPersonSchema),
});
export type RestManager = z.infer<typeof restManagerSchema>;

/**
 * A note on the pack (ADR-0178): what a run showed a skill, or a page of the pack, to lack or to
 * say wrong, left by whoever met it for whoever keeps the pack; or, with no path, a job of a kind
 * that comes again for which the pack has no skill. Kept by the console and never in the pack,
 * which may be public. Who left it and through which agent, the project it was left from where
 * one was named, how it stands, and, once closed, what became of it and who said so.
 */
export const restPackNoteSchema = z.object({
  id: uuid,
  /** The address of the pack it is on, as the console read it then; `null` where it names none. */
  pack: z.nullable(z.string()),
  /** The skill or the page it is on, by its path in the pack; `null` for a job no skill fit. */
  path: z.nullable(z.string()),
  body: z.string(),
  /** One of `PACK_NOTE_STATES`. */
  state: z.enum(PACK_NOTE_STATES),
  /** Who left it; `null` for a member the asker may not see (ADR-0035). */
  by: z.nullable(restPersonSchema),
  /** The agent they left it through, when they acted with a token; `null` when they did it themselves, or the asker may not see them. */
  agent: z.nullable(z.string()),
  /** The key of the project it was left from; `null` where none was named, or the asker may not see it. */
  project: z.nullable(z.string()),
  at: instant,
  /** What became of it, in its closer's words; `null` while it is open. */
  outcome: z.nullable(z.string()),
  /** Who closed it, and the agent they closed it through; `null` while it is open, and for a member the asker may not see. */
  closedBy: z.nullable(restPersonSchema),
  closedAgent: z.nullable(z.string()),
  closedAt: z.nullable(instant),
});
export type RestPackNote = z.infer<typeof restPackNoteSchema>;

/**
 * `GET /api/v1/pack-notes`: a page of the notes the asker reads, the oldest first, everyone's
 * for whoever keeps the pack and for an administrator (`everyones`), their own for anyone else;
 * how many of all of them are open; whether a member keeps the pack (`kept`), and who, `null`
 * for nobody and for a keeper the asker may not see; and the hour of their round, `null` for
 * none.
 */
export const restPackNotesSchema = z.object({
  items: z.array(restPackNoteSchema),
  open: count,
  /** How many the listing holds, every page of it: what a page that grows it by a press says is left (ADR-0275). */
  total: count,
  everyones: z.boolean(),
  kept: z.boolean(),
  keeper: z.nullable(restPersonSchema),
  roundAt: z.nullable(clockTime),
});
export type RestPackNotes = z.infer<typeof restPackNotesSchema>;

/** What a note's text is: a few sentences, with their line breaks, and something in them. */
const packNoteText = (maxLength: number) =>
  z
    .string()
    .check(
      z.superRefine(takenTrimmed("text", maxLength)),
      z.trim(),
      z.minLength(1),
      z.maxLength(maxLength),
    );

/**
 * Whether a note may be on this path: a path of the pack from its root, as the pack's own
 * reads hold one (`parseRepoPath` of @skillcdn/core), with no slash at either end and no `.`
 * or `..` among its parts, or `.` alone, a pack that is one skill at its root. A note names
 * what it is on and reads nothing there, yet what is listed as a path is one.
 */
export const isPackNotePath = (path: string): boolean =>
  path === "." || (path.length > 0 && parseRepoPath(path).ok && !path.endsWith("/"));

/**
 * What `POST /api/v1/pack-notes` is sent: what the note says; the path of the skill or the page
 * it is on, left out or `null` for a job no skill fit; and the key of the project it is left
 * from, where the command names one, whose pack it is then on.
 */
export const restPackNoteInputSchema = z.object({
  path: z.optional(
    z.nullable(
      plainLine(MAX_PACK_NOTE_PATH_LENGTH).check(
        z.refine(
          isPackNotePath,
          "is a path of the pack from its root, with no slash at either end, no backslash and no . or .. among its parts",
        ),
      ),
    ),
  ),
  body: packNoteText(MAX_PACK_NOTE_LENGTH),
  project: z.optional(z.string().check(z.minLength(1), z.maxLength(MAX_PROJECT_KEY_LENGTH))),
});
export type RestPackNoteInput = z.infer<typeof restPackNoteInputSchema>;

/**
 * What leaving a note answers: the note, whether a member keeps the pack it waits for (`kept`),
 * and who, `null` for nobody and for a keeper the asker may not see.
 */
export const restPackNoteLeftSchema = z.object({
  note: restPackNoteSchema,
  kept: z.boolean(),
  keeper: z.nullable(restPersonSchema),
});
export type RestPackNoteLeft = z.infer<typeof restPackNoteLeftSchema>;

/**
 * What `POST /api/v1/pack-notes/<id>/close` is sent: how the note ends, `done` where what it
 * asked for is in the pack or before a person as a proposal and `dropped` where nothing follows
 * from it, and what became of it, in a sentence or two.
 */
export const restPackNoteCloseInputSchema = z.object({
  state: z.enum(["done", "dropped"]),
  outcome: packNoteText(MAX_PACK_NOTE_OUTCOME_LENGTH),
});
export type RestPackNoteCloseInput = z.infer<typeof restPackNoteCloseInputSchema>;

/** What an avatar's parts were rolled from: a short text of letters, digits, hyphens and underscores. */
const avatarSeed = z.string().check(z.minLength(1), z.maxLength(64), z.regex(/^[A-Za-z0-9_-]+$/));

/**
 * A persona proposed for an agent account (ADR-0084): the seed it was rolled from, a name in the
 * language asked for, the handle the name gives where nobody has it, and the parts of an avatar.
 * A suggestion, edited freely by whoever makes the account.
 */
export const restAgentProposalSchema = z.object({
  seed: z.string(),
  name: z.string(),
  handle: z.string(),
  avatarParts: restAvatarPartsSchema,
});
export type RestAgentProposal = z.infer<typeof restAgentProposalSchema>;

/** `GET /api/v1/agents/proposals?count=&lang=`: a few personas to choose from, rolled again at each asking. */
export const restAgentProposalsSchema = z.object({ items: z.array(restAgentProposalSchema) });
export type RestAgentProposals = z.infer<typeof restAgentProposalsSchema>;

/** The short name of a service an account is held at, spelled as a kind is: `github`, `slack`. */
const elsewhereService = z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/));
/** What the agent is called at a service: a line, and no secret. */
const elsewhereName = line(MAX_ELSEWHERE_NAME_LENGTH);
/**
 * The hours an agent account keeps (ADR-0085), in the workspace's time zone: when its
 * day starts, which is when its day's briefing is sent, and when it ends, with a wrap then, or
 * `null` for a day with no end.
 */
export const restAgentHoursSchema = z.object({
  dayStart: clockTime,
  dayEnd: z.nullable(clockTime),
});
export type RestAgentHours = z.infer<typeof restAgentHoursSchema>;

/**
 * The accounts an agent account holds elsewhere (ADR-0089), as they are read: what it is called
 * at each, by service. The names are held to a line's rule where they are sent, not here, so that
 * one kept before the rule was stricter is read as it stands.
 */
export const restAgentElsewhereSchema = z.record(
  elsewhereService,
  z.string().check(z.minLength(1), z.maxLength(MAX_ELSEWHERE_NAME_LENGTH)),
);
export type RestAgentElsewhere = z.infer<typeof restAgentElsewhereSchema>;

/** The login of an account as it is typed: what is around it is no part of it. */
const accountLogin = plainLine(MAX_LOGIN_LENGTH);
/** Whether the provider and the login are named together, the login as that provider spells one, or neither. */
const loginAtItsHost = (input: {
  readonly host?: ProviderKey | undefined;
  readonly login?: string | undefined;
}): boolean =>
  input.host === undefined || input.login === undefined
    ? input.host === input.login
    : isLoginAt(input.host, input.login);
const LOGIN_AT_HOST_WORDS = "must be a login at the host, the two named together";

/**
 * What `PATCH /api/v1/agents/<handle>` is sent: by a supervisor, the persona to keep, one or
 * more of its name, its title (`null` for none) and its avatar; by a supervisor or the account
 * itself, the accounts it holds elsewhere and the hours of its day. The handle never changes.
 */
export const restAgentPatchSchema = z
  .object({
    /** When its day starts, `null` for the hour an account starts at where it says none; and when it ends, `null` for no end. */
    dayStart: z.optional(z.nullable(clockTime)),
    dayEnd: z.optional(z.nullable(clockTime)),
    /** The accounts it holds elsewhere, by service: one left out stays as it is, `null` takes one away. */
    accounts: z.optional(
      z
        .record(elsewhereService, z.nullable(elsewhereName))
        .check(
          z.refine(
            (accounts) => Object.keys(accounts).length <= MAX_AGENT_ELSEWHERE,
            "names more accounts than one may hold",
          ),
        ),
    ),
    name: z.optional(line(MAX_PERSON_NAME_LENGTH)),
    title: z.optional(z.nullable(line(MAX_PERSON_TITLE_LENGTH))),
    /** The parts of the avatar, and optionally the seed they were rolled from, `null` for parts chosen by hand. */
    avatarParts: z.optional(restAvatarPartsSchema),
    avatarSeed: z.optional(z.nullable(avatarSeed)),
    /**
     * The login of an account that was made with none (ADR-0393), by an administrator and once:
     * the provider and the login there, the two together. What moves it to a machine needs one.
     */
    host: z.optional(z.enum(PROVIDER_KEYS)),
    login: z.optional(accountLogin),
  })
  .check(
    z.refine(loginAtItsHost, LOGIN_AT_HOST_WORDS),
    z.refine(
      (patch) =>
        patch.name !== undefined ||
        patch.title !== undefined ||
        patch.login !== undefined ||
        patch.avatarParts !== undefined ||
        patch.dayStart !== undefined ||
        patch.dayEnd !== undefined ||
        (patch.accounts !== undefined && Object.keys(patch.accounts).length > 0),
      "must name a name, a title, a login, the parts of an avatar, an hour of its day or an account held elsewhere",
    ),
  );
export type RestAgentPatch = z.infer<typeof restAgentPatchSchema>;

/** A window of an agent account's allowance as it is answered (ADR-0156); the name is read as it came. */
export const restAgentUsageWindowSchema = z.object({
  name: z.string(),
  used: z.nullable(z.number()),
  resetsAt: z.nullable(instant),
  near: z.optional(z.boolean()),
  at: instant,
});
export type RestAgentUsageWindow = z.infer<typeof restAgentUsageWindowSchema>;

/**
 * An agent account as its own listing answers it (ADR-0084): the member it is, and whom it
 * reports to.
 */
export const restAgentSchema = z.object({
  /** The account as a member: `kind: "agent"`, with its handle, its title and what its avatar is drawn from. */
  person: restPersonSchema,
  /** Whom it reports to, as the asker may see them; `null` where they may not. */
  manager: z.nullable(restPersonSchema),
  /**
   * Whether the asker supervises it (ADR-0084): an administrator, or above it in the reporting
   * line. What a supervisor may do of it, nobody else may.
   */
  supervised: z.boolean(),
  /** How it stands, as its runner last said or the console noted (ADR-0085); `null` while no runner has ever said. */
  state: z.nullable(restAgentStateSchema),
  /** What it is at (ADR-0332), for whoever sees how it stands; left out where its runner does not run it, as its state says why, and while the console does not know. */
  work: z.optional(restAgentWorkSchema),
  /** What its runner last said of itself and what was chosen for it: answered to its supervisors and to the account, `null` to anyone else and while there is none. */
  runner: z.nullable(restAgentRunnerSchema),
  /** Where it works and where its runner is (ADR-0391), for whoever reads its runner; left out while nothing says. */
  place: z.optional(restAgentPlaceSchema),
  /**
   * What its product last said of what its subscription allows (ADR-0156), a window each: its
   * name as the driver calls it, the share used from 0 to 1 and when it resets, `null` each
   * where the product does not say, whether the product calls it near its limit, and when it
   * said so. Answered to whoever sees how the account stands, and left out where its runner
   * has said none. A window whose reset has passed is of a window that is over.
   */
  usage: z.optional(z.array(restAgentUsageWindowSchema)),
  /**
   * The accounts it holds elsewhere (ADR-0089), what it is called at each by the service's short
   * name, and no secret: answered where one account is read, so that taking it out knows what
   * to close.
   */
  accounts: z.optional(restAgentElsewhereSchema),
  /** The hours it keeps: answered where one account is read, to its supervisors and to the account. */
  hours: z.optional(restAgentHoursSchema),
  /**
   * What its first sign-in is held to (ADR-0126), while nobody has signed in with it under a
   * sign-in at a git host: `account` where the host said which account its login is, so that
   * only that account is let in; `member` and `login` where the host did not, which the pages
   * and the command say as not confirmed. Left out once it has signed in, and under a provider
   * that makes its own addresses.
   */
  firstSignIn: z.optional(z.enum(FIRST_SIGN_INS)),
});
export type RestAgent = z.infer<typeof restAgentSchema>;

/** `GET /api/v1/agents`: the agent accounts the asker may see, by handle. */
export const restAgentsSchema = z.object({ items: z.array(restAgentSchema) });
export type RestAgents = z.infer<typeof restAgentsSchema>;

/**
 * What `POST /api/v1/agents` is sent, by an administrator: the account the agent will sign in
 * with, at one of the providers the deployment has, as a listing names one; its persona; its
 * manager, whoever makes it where none is named. A login a member already carries is made an
 * agent account only where `convert` asks for it, once (ADR-0104). An account is made in no
 * project (ADR-0181): it is put in one later, as any member is. One that is to run at the
 * console (`settings.runs`) may be made with no login (ADR-0393): it signs in nowhere itself.
 */
export const restAgentInputSchema = z
  .object({
    /** The provider and the login there, the two together; left out for an account with none. */
    host: z.optional(z.enum(PROVIDER_KEYS)),
    login: z.optional(accountLogin),
    /** Where it runs and with which product, from the start (ADR-0393); left out, a machine, whose setup says the product. */
    settings: z.optional(
      z.strictObject({
        runs: z.optional(z.enum(AGENT_RUNS)),
        driver: z.optional(SETTING_WORDS.driver),
      }),
    ),
    handle,
    name: line(MAX_PERSON_NAME_LENGTH),
    title: z.optional(z.nullable(line(MAX_PERSON_TITLE_LENGTH))),
    /** What the proposals rolled the parts from, kept beside them; left out where they were chosen by hand. */
    avatarSeed: z.optional(avatarSeed),
    /** Left out, the console rolls them: from the seed where one is given, from one of its own otherwise. */
    avatarParts: z.optional(restAvatarPartsSchema),
    managerId: z.optional(uuid),
    /**
     * `true` says that the member who carries the login already is to become the account, for
     * good (ADR-0104); left out, such a login is refused (`agent.login_is_member`). It asks
     * nothing of a login nobody carries.
     */
    convert: z.optional(z.boolean()),
  })
  .check(
    z.refine(loginAtItsHost, LOGIN_AT_HOST_WORDS),
    z.refine(
      (input) => input.login !== undefined || input.settings?.runs === "hosted",
      "must name the login the account signs in with, but for one that runs at the console",
    ),
  );
export type RestAgentInput = z.infer<typeof restAgentInputSchema>;

/** The words under `/projects/` that are the pages' own, which no project may be called. */
export const RESERVED_PROJECT_KEYS: readonly string[] = ["new"];

/**
 * A project's key: what its addresses and the command say. Lowercase letters, digits and
 * hyphens, beginning and ending with a letter or a digit, not a word the pages reserve;
 * immutable once the project is made.
 */
const projectKey = z.string().check(
  z.maxLength(MAX_PROJECT_KEY_LENGTH),
  z.regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, "must be lowercase letters, digits and hyphens"),
  z.refine((key) => !RESERVED_PROJECT_KEYS.includes(key), "is a word the pages reserve"),
);

/** The address of a project's skills, as the standard spells one; the console checks it as one. */
const skillsAddress = plainLine(MAX_SKILLS_ADDRESS_LENGTH);

/** A project's mark: a letter or two, or a symbol, with no space in it; shown on the project's colour. */
const projectSymbol = plainLine(MAX_PROJECT_SYMBOL_LENGTH).check(
  z.refine((value) => !/\s/.test(value), "must have no space in it"),
);

/**
 * An icon of the pack by its name (ADR-0142), which a project's mark shows in its symbol's place:
 * a name of the pack this console was built with, and nothing else.
 */
const projectGlyph = z
  .string()
  .check(z.refine((value) => isIconName(value), "must be the name of an icon of the pack"));

/** A project of the workspace, as the asker sees it: with what they are in it. */
/** A project's own image for its mark: the hash it is kept by, which `projectIconPath` reads it with, and its kind. */
export const restProjectIconSchema = z.object({
  sha256: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
  contentType: z.enum(PROJECT_ICON_TYPES),
});
export type RestProjectIcon = z.infer<typeof restProjectIconSchema>;

/** How many tasks a goal, or a project's board, has in each state: what its progress is read from, live. */
export const restTaskCountsSchema = z.object({
  idea: count,
  ready: count,
  in_progress: count,
  in_review: count,
  done: count,
  dropped: count,
});
export type RestTaskCounts = z.infer<typeof restTaskCountsSchema>;

export const restProjectSchema = z.object({
  id: uuid,
  key: projectKey,
  name: z.string(),
  description: z.string(),
  /** Who is a member: every member of the workspace, or only those listed. */
  visibility: z.enum(PROJECT_VISIBILITIES),
  /** The address of the project's skills at the SkillCDN deployment, canonical, or `null` for the organization's. */
  skillsAddress: z.nullable(z.string()),
  /** The colour of the project's mark, one of the names, or `null` for one chosen from its key. */
  color: z.nullable(z.enum(COLOR_NAMES)),
  /** The project's mark, a letter or two or a symbol, or `null` for the first letter of its name. */
  symbol: z.nullable(z.string()),
  /**
   * The icon of the pack the mark shows in the symbol's place (ADR-0142), by its name, or `null`
   * for none; a name the reader's pack lacks is read as none.
   */
  glyph: z.nullable(z.string()),
  /** The project's own image for its mark, shown in place of the symbol and of the icon, or `null` for none. */
  icon: z.nullable(restProjectIconSchema),
  /** The pack token the project reads a private pack with (ADR-0028): when it was set, never the token; `null` for none. */
  packToken: z.nullable(z.object({ setAt: instant })),
  /** What the asker is in it: an owner configures the project, a member works on it. */
  role: z.enum(PROJECT_ROLES),
  /** How many decisions in it wait for a person. */
  openDecisions: count,
  /** How many agents are at work in it, or waiting. */
  openRuns: count,
  /**
   * When the project was archived (ADR-0193): out of the listings and written in by nobody, its
   * record read as before; `null` while it is in use.
   */
  archivedAt: z.nullable(instant),
  createdAt: instant,
  updatedAt: instant,
});
export type RestProject = z.infer<typeof restProjectSchema>;

/** `GET /api/v1/projects`: the projects the asker may see that are in use, by name; with `archived=true`, those archived alone (ADR-0193). */
export const restProjectsSchema = z.object({ items: z.array(restProjectSchema) });
export type RestProjects = z.infer<typeof restProjectsSchema>;

/** What `POST /api/v1/projects` is sent: the key and the name; the rest has a default. */
export const restProjectInputSchema = z.object({
  key: projectKey,
  name: line(MAX_PROJECT_NAME_LENGTH),
  description: z.optional(paragraphs(MAX_PROJECT_DESCRIPTION_LENGTH)),
  /** Left out: `private`. */
  visibility: z.optional(z.enum(PROJECT_VISIBILITIES)),
  /** Left out or `null`: the organization's skills. */
  skillsAddress: z.optional(z.nullable(skillsAddress)),
  /** Left out or `null`: a colour chosen from the key, and the first letter of the name. */
  color: z.optional(z.nullable(z.enum(COLOR_NAMES))),
  symbol: z.optional(z.nullable(projectSymbol)),
  /** Left out or `null`: no icon of the pack, and the mark is the symbol. */
  glyph: z.optional(z.nullable(projectGlyph)),
});
export type RestProjectInput = z.infer<typeof restProjectInputSchema>;

/** What `PATCH /api/v1/projects/<key>` is sent: only what changes; the key does not. */
export const restProjectPatchSchema = z.object({
  name: z.optional(line(MAX_PROJECT_NAME_LENGTH)),
  description: z.optional(paragraphs(MAX_PROJECT_DESCRIPTION_LENGTH)),
  visibility: z.optional(z.enum(PROJECT_VISIBILITIES)),
  skillsAddress: z.optional(z.nullable(skillsAddress)),
  color: z.optional(z.nullable(z.enum(COLOR_NAMES))),
  symbol: z.optional(z.nullable(projectSymbol)),
  glyph: z.optional(z.nullable(projectGlyph)),
});
export type RestProjectPatch = z.infer<typeof restProjectPatchSchema>;

/**
 * A member of a project, with what they are in it: a person listed in it, or, in a project open
 * to the workspace, anyone of the workspace, who is a member of it without a listing (ADR-0035).
 */
export const restMemberSchema = z.object({
  person: restPersonSchema,
  /** What they are in it: an owner as listed or as an administrator, else a member. */
  role: z.enum(PROJECT_ROLES),
  /** Since when: the listing's day, or, for a member without one, the later of the project's making and their joining. */
  addedAt: instant,
  /** Whether a listing holds them in the project. */
  listed: z.boolean(),
});
export type RestMember = z.infer<typeof restMemberSchema>;

/** `GET /api/v1/projects/<key>/members`: the members, by login; everyone of the workspace in a project open to it. */
export const restMembersSchema = z.object({ items: z.array(restMemberSchema) });
export type RestMembers = z.infer<typeof restMembersSchema>;

/** What `POST /api/v1/projects/<key>/members` is sent: a person of the workspace, and what they are to be. */
export const restMemberInputSchema = z.object({
  personId: uuid,
  /** Left out: `member`. */
  role: z.optional(z.enum(PROJECT_ROLES)),
});
export type RestMemberInput = z.infer<typeof restMemberInputSchema>;

/** What `PATCH /api/v1/projects/<key>/members/<person id>` is sent. */
export const restMemberPatchSchema = z.object({ role: z.enum(PROJECT_ROLES) });
export type RestMemberPatch = z.infer<typeof restMemberPatchSchema>;

export const restTaskLinkSchema = z.object({
  url: z.string(),
  label: z.nullable(z.string()),
});
export type RestTaskLink = z.infer<typeof restTaskLinkSchema>;

/**
 * A category's key: what the command and the filters say, as a project's key is. Lowercase
 * letters, digits and hyphens; immutable once the category is made.
 */
const categoryKey = z
  .string()
  .check(
    z.maxLength(MAX_CATEGORY_KEY_LENGTH),
    z.regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, "must be lowercase letters, digits and hyphens"),
  );

/** A category tasks are sorted into (ADR-0019): the workspace's own word for a kind of work. */
export const restCategorySchema = z.object({
  key: categoryKey,
  name: z.string(),
  /** One of the names the pages paint a category in. */
  color: z.enum(CATEGORY_COLORS),
  createdAt: instant,
  updatedAt: instant,
});
export type RestCategory = z.infer<typeof restCategorySchema>;

/** `GET /api/v1/categories`: the workspace's categories, by name. */
export const restCategoriesSchema = z.object({ items: z.array(restCategorySchema) });
export type RestCategories = z.infer<typeof restCategoriesSchema>;

/** What `POST /api/v1/categories` is sent, by an administrator: the key, the name, and a colour or the plain one. */
export const restCategoryInputSchema = z.object({
  key: categoryKey,
  name: line(MAX_CATEGORY_NAME_LENGTH),
  /** Left out: `gray`. */
  color: z.optional(z.enum(CATEGORY_COLORS)),
});
export type RestCategoryInput = z.infer<typeof restCategoryInputSchema>;

/** What `PATCH /api/v1/categories/<key>` is sent: only what changes; the key does not. */
export const restCategoryPatchSchema = z.object({
  name: z.optional(line(MAX_CATEGORY_NAME_LENGTH)),
  color: z.optional(z.enum(CATEGORY_COLORS)),
});
export type RestCategoryPatch = z.infer<typeof restCategoryPatchSchema>;

/**
 * Whose word a task is to the agent account that reads it (ADR-0260), as the feed has it. First
 * who put it to work on the task, or, where nobody else did, who wrote it; then who changed what
 * the task says since, its title, its text or its links, where they do not supervise it. Nothing
 * of what the account did itself.
 */
export const restTaskSaidBySchema = z.object({
  did: z.enum(["gave", "wrote", "changed"]),
  /** Who; `null` where a plugin did it, which `plugin` then names. */
  by: z.nullable(restPersonSchema),
  plugin: z.nullable(z.string()),
  /** Whether they supervise the account that reads (ADR-0084), now; a plugin supervises nobody. */
  supervisor: z.boolean(),
});
export type RestTaskSaidBy = z.infer<typeof restTaskSaidBySchema>;

export const restTaskSchema = z.object({
  id: uuid,
  /** The task's number in its project, the one people say out loud. */
  number: z.int().check(z.positive()),
  title: z.string(),
  /** Markdown. Shown as text or rendered to elements, never as HTML. */
  body: z.string(),
  state: z.enum(TASK_STATES),
  priority: z.enum(TASK_PRIORITIES),
  /** Whose task it is: one person, whoever wrote it. */
  owner: restPersonSchema,
  /** The plugin that made it, by key (ADR-0052), or `null`. */
  plugin: z.nullable(z.string()),
  /** The agent the task was written through, or `null` when a person wrote it themselves (ADR-0056); the owner may have changed since. */
  agent: z.nullable(z.string()),
  /** The people at work on it (ADR-0037), in the order they came to it; `[]` while nobody is. */
  workers: z.array(restPersonSchema),
  /**
   * Who judges it when it is up for review (ADR-0215), or `null` where it names nobody and its
   * owner does, which is also where the member named may no longer work in the project.
   */
  reviewer: z.nullable(restPersonSchema),
  /** The task this one is part of, or `null`. */
  parentId: z.nullable(uuid),
  /** The category the task is sorted into, as the workspace keeps it, or `null`. */
  category: z.nullable(
    z.object({ key: z.string(), name: z.string(), color: z.enum(CATEGORY_COLORS) }),
  ),
  /** The goal of the project's roadmap the task works towards, or `null`. */
  goalId: z.nullable(uuid),
  /** The plan (ADR-0019): the day the work is meant to begin, and the day it is due, each or `null`. */
  startsOn: z.nullable(day),
  dueOn: z.nullable(day),
  /** What happened: when the task was first moved past ready, and when it was moved to done; each or `null`. The board keeps both. */
  startedAt: z.nullable(instant),
  doneAt: z.nullable(instant),
  /** When the last of its runs to end ended, or `null` where none has (ADR-0159). */
  lastRunEndedAt: z.nullable(instant),
  /** When the task was put away (ADR-0029): out of the listings, the board and the calendar, open by its number; `null` while current. */
  archivedAt: z.nullable(instant),
  links: z.array(restTaskLinkSchema),
  /** How many decisions about this task wait for a person. */
  openDecisions: count,
  /** How many runs are at work on it, or waiting. */
  openRuns: count,
  /** To an agent account that reads the task by itself (`GET .../tasks/<ref>`), and to nobody else: whose word it is. */
  saidBy: z.optional(z.array(restTaskSaidBySchema)),
  createdAt: instant,
  updatedAt: instant,
});
export type RestTask = z.infer<typeof restTaskSchema>;

/** `POST .../tasks/archive`: every done or dropped task of a goal put away at once (ADR-0029). */
export const restArchiveTasksInputSchema = z.object({ goalId: uuid });
export type RestArchiveTasksInput = z.infer<typeof restArchiveTasksInputSchema>;
/** What it answers: how many were put away. */
export const restArchivedTasksSchema = z.object({ archived: count });
export type RestArchivedTasks = z.infer<typeof restArchivedTasksSchema>;

/**
 * Where it is asked for: the number of the project's last event that what is listed is no older
 * than, from which a reader that keeps it goes on (`GET .../events?after=&tasks=true`, ADR-0317).
 */
const through = z.optional(count);

/** `GET /api/v1/projects/<key>/tasks`: a page of the board, newest first, whether there is more after it, and how many. */
export const restTasksSchema = z.object({
  items: z.array(restTaskSchema),
  more: z.boolean(),
  /** How many the listing holds, every page of it: what a page that grows it by a press says is left (ADR-0275). */
  total: count,
  through,
});
export type RestTasks = z.infer<typeof restTasksSchema>;

const taskLinkInput = z.object({
  url,
  label: z.optional(z.nullable(line(MAX_LINK_LABEL_LENGTH))),
});

/** What `POST /api/v1/projects/<key>/tasks` is sent. Everything but the title has a default. */
export const restTaskInputSchema = z.object({
  title: line(MAX_TITLE_LENGTH),
  body: z.optional(body),
  state: z.optional(z.enum(TASK_STATES)),
  priority: z.optional(z.enum(TASK_PRIORITIES)),
  /** The people to be at work on it, each one who may work in the project, in place of those there were; `[]` for nobody. */
  workerIds: z.optional(z.array(uuid).check(z.maxLength(MAX_WORKERS))),
  /** Who judges it when it is up for review (ADR-0215), one who may work in the project, or `null` for its owner. */
  reviewerId: z.optional(z.nullable(uuid)),
  parentId: z.optional(z.nullable(uuid)),
  /** The key of a category of the workspace, or `null` for none. */
  category: z.optional(z.nullable(categoryKey)),
  /** A goal of the project, or `null` for none. */
  goalId: z.optional(z.nullable(uuid)),
  /** The plan, in days; the due day is not before the start. */
  startsOn: z.optional(z.nullable(day)),
  dueOn: z.optional(z.nullable(day)),
  links: z.optional(z.array(taskLinkInput).check(z.maxLength(MAX_LINKS))),
});
export type RestTaskInput = z.infer<typeof restTaskInputSchema>;

/** What `PATCH /api/v1/projects/<key>/tasks/<id>` is sent: only what changes. */
export const restTaskPatchSchema = z.object({
  title: z.optional(line(MAX_TITLE_LENGTH)),
  body: z.optional(body),
  state: z.optional(z.enum(TASK_STATES)),
  priority: z.optional(z.enum(TASK_PRIORITIES)),
  workerIds: z.optional(z.array(uuid).check(z.maxLength(MAX_WORKERS))),
  reviewerId: z.optional(z.nullable(uuid)),
  parentId: z.optional(z.nullable(uuid)),
  category: z.optional(z.nullable(categoryKey)),
  goalId: z.optional(z.nullable(uuid)),
  startsOn: z.optional(z.nullable(day)),
  dueOn: z.optional(z.nullable(day)),
  links: z.optional(z.array(taskLinkInput).check(z.maxLength(MAX_LINKS))),
});
export type RestTaskPatch = z.infer<typeof restTaskPatchSchema>;

/**
 * A goal of a project's roadmap (ADR-0019): what the project works towards, with the day it is
 * meant to be reached by, and how far the tasks under it are.
 */
export const restGoalSchema = z.object({
  id: uuid,
  title: z.string(),
  /** Markdown: what reaching the goal means. Shown as text or rendered to elements, never as HTML. */
  body: z.string(),
  state: z.enum(GOAL_STATES),
  /** The category the goal is sorted into, as the workspace keeps it, or `null` (ADR-0026). */
  category: z.nullable(
    z.object({ key: z.string(), name: z.string(), color: z.enum(CATEGORY_COLORS) }),
  ),
  /** The plan (ADR-0026): the day the work towards the goal is meant to begin, or `null`. */
  startsOn: z.nullable(day),
  /** The day the goal is meant to be reached by, or `null`. */
  dueOn: z.nullable(day),
  createdBy: restPersonSchema,
  /** The agent the goal was set through, or `null` when a person set it themselves (ADR-0056). */
  agent: z.nullable(z.string()),
  /** The tasks that work towards it, counted by state. */
  taskCounts: restTaskCountsSchema,
  createdAt: instant,
  updatedAt: instant,
});
export type RestGoal = z.infer<typeof restGoalSchema>;

/** `GET /api/v1/projects/<key>/goals`: a page of the roadmap, the active goals first, whether there is more after it, and how many. */
export const restGoalsSchema = z.object({
  items: z.array(restGoalSchema),
  more: z.boolean(),
  /** How many the listing holds, every page of it: what a page that grows it by a press says is left (ADR-0275). */
  total: count,
  through,
});
export type RestGoals = z.infer<typeof restGoalsSchema>;

/** A task as a project's glance shows it (ADR-0107): its title, its day and who is at work on it. */
export const restGlanceTaskSchema = z.pick(restTaskSchema, {
  id: true,
  number: true,
  title: true,
  state: true,
  dueOn: true,
  workers: true,
});
export type RestGlanceTask = z.infer<typeof restGlanceTaskSchema>;

/** A goal as a project's glance shows it: its title, its day and its tasks counted by state. */
export const restGlanceGoalSchema = z.pick(restGoalSchema, {
  id: true,
  title: true,
  state: true,
  dueOn: true,
  taskCounts: true,
});
export type RestGlanceGoal = z.infer<typeof restGlanceGoalSchema>;

/**
 * `GET /api/v1/projects/<key>/glance`: what a project's tile at a glance shows (ADR-0105), read
 * at one moment so that its figures and its rows agree (ADR-0107). Each list is ordered and cut
 * by the console, `GLANCE_ROWS` at most, and says how many it has in all.
 */
export const restProjectGlanceSchema = z.object({
  /** The tasks on its board, those put away left out, counted by state. */
  taskCounts: restTaskCountsSchema,
  /** How many decisions in it wait for a person. */
  openDecisions: count,
  /** Its tasks in progress, the sooner due first and those due on no day after. */
  inProgress: z.object({ items: z.array(restGlanceTaskSchema), total: count }),
  /** Its tasks waiting for review, in the same order. */
  inReview: z.object({ items: z.array(restGlanceTaskSchema), total: count }),
  /** Its goals ahead, the active and the planned, as the roadmap orders them. */
  goals: z.object({ items: z.array(restGlanceGoalSchema), total: count }),
});
export type RestProjectGlance = z.infer<typeof restProjectGlanceSchema>;

/** What `POST /api/v1/projects/<key>/goals` is sent: the title, and the rest with defaults. */
export const restGoalInputSchema = z.object({
  title: line(MAX_TITLE_LENGTH),
  body: z.optional(body),
  /** Left out: `planned`. */
  state: z.optional(z.enum(GOAL_STATES)),
  /** The key of a category of the workspace, or `null` for none. */
  category: z.optional(z.nullable(categoryKey)),
  startsOn: z.optional(z.nullable(day)),
  dueOn: z.optional(z.nullable(day)),
});
export type RestGoalInput = z.infer<typeof restGoalInputSchema>;

/** What `PATCH /api/v1/projects/<key>/goals/<id>` is sent: only what changes. */
export const restGoalPatchSchema = z.object({
  title: z.optional(line(MAX_TITLE_LENGTH)),
  body: z.optional(body),
  state: z.optional(z.enum(GOAL_STATES)),
  category: z.optional(z.nullable(categoryKey)),
  startsOn: z.optional(z.nullable(day)),
  dueOn: z.optional(z.nullable(day)),
});
export type RestGoalPatch = z.infer<typeof restGoalPatchSchema>;

/** A file a run handed in, as the console keeps it; its bytes are at `projectPath(key, "files", <artifact id>)`. */
export const restFileSchema = z.object({
  /** What the agent called it: one line, without a path. */
  name: z.string(),
  /** In bytes. */
  size: count,
  /** The media type the agent said, or `application/octet-stream`. */
  contentType: z.string(),
  /** The SHA-256 of the bytes, in hex: what the console keeps them under. */
  sha256: z.string(),
});
export type RestFile = z.infer<typeof restFileSchema>;

/** A file put on a decision when it was raised (ADR-0055), kept as a run's file is; its bytes are at `projectPath(key, "files", <id>)`. */
export const restDecisionFileSchema = z.object({
  id: uuid,
  file: restFileSchema,
});
export type RestDecisionFile = z.infer<typeof restDecisionFileSchema>;

/**
 * The key a raiser may give an option, for a program to read the answer by instead of
 * comparing labels: spelled as a plugin's key is.
 */
export const OPTION_KEY_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;
const optionKey = z
  .string()
  .check(
    z.regex(
      OPTION_KEY_PATTERN,
      "must be a key: a lowercase letter, then lowercase letters, digits and hyphens, 2 to 32 long",
    ),
  );

export const restDecisionOptionSchema = z.object({
  /** What an answer names: stable once given. */
  id: z.string(),
  label: z.string(),
  /**
   * The key the raiser gave the option, for a program to read the answer by (`optionKey` on the
   * `decision.answered` event) without comparing labels; none on an option given without one,
   * and none on the person's own answer.
   */
  key: z.optional(z.string()),
  /**
   * On the one option a person's own answer became, when they gave an answer of their own
   * instead of choosing (`POST .../answer` with `own`): added then, after the options given,
   * which carry no `own`.
   */
  own: z.optional(z.literal(true)),
});
export type RestDecisionOption = z.infer<typeof restDecisionOptionSchema>;

export const restDecisionSchema = z.object({
  id: uuid,
  question: z.string(),
  /** Markdown: what a person needs to know to answer. */
  body: z.string(),
  options: z.array(restDecisionOptionSchema),
  /**
   * While it waits, how often what it asks was changed since it was asked, and nothing where it
   * never was. An answer says it back (ADR-0055).
   */
  revision: z.optional(z.int()),
  /**
   * On what an agent account may not do on its own word (ADR-0374), and on no other: what it
   * costs or what cannot be undone, in a line (`for`), and, while it waits and to whoever reads
   * it as themselves, whether they answer it: a supervisor of the account, or whom they named.
   */
  cost: z.optional(z.object({ for: z.string(), mayAnswer: z.optional(z.boolean()) })),
  /** The task the decision is about, or `null`. */
  taskId: z.nullable(uuid),
  /** The task's number, when there is a task, or `null`. */
  taskNumber: z.nullable(z.int()),
  raisedBy: restPersonSchema,
  /** The first of those to answer (ADR-0042): the raiser, unless others of the project were named. */
  decider: restPersonSchema,
  /**
   * Everyone the decision is addressed to (ADR-0057), `decider` first: each finds it among their
   * decisions, any of them may answer, and the first answer ends it.
   */
  deciders: z.array(restPersonSchema),
  /** The run that raised it, as the agent asked, or `null` when a person did. */
  run: z.nullable(z.object({ id: uuid, agent: z.string() })),
  /** The plugin that raised it, by key (ADR-0052), or `null`. */
  plugin: z.nullable(z.string()),
  /** The answer, with who gave it and when; `null` while the decision waits. */
  answer: z.nullable(
    z.object({
      /** The id of the chosen option. */
      option: z.string(),
      /** The rationale given with the answer, or `null`. */
      note: z.nullable(z.string()),
      by: restPersonSchema,
      at: instant,
      /**
       * The agent the answer came through, when the person's agent wrote it in their name
       * (`console answer`, ADR-0021), or the agent account that asked, when it wrote down an
       * answer it was given elsewhere (ADR-0374), or `null` when they answered themselves
       * (ADR-0056).
       */
      agent: z.nullable(z.string()),
      /**
       * To an agent account that reads the decision by itself or writes on it, and to nobody
       * else: whether whoever answered, where that is another, supervises it (ADR-0084), now.
       * Of a `cost` too, which a member its supervisors named may have answered.
       */
      supervisor: z.optional(z.boolean()),
    }),
  ),
  /** What followed the decision, in Markdown, written afterwards; `null` until someone does. */
  outcome: z.nullable(z.string()),
  /**
   * Who wrote what followed, the agent they wrote it through (`null` when themselves) and when
   * (ADR-0056); each `null` until someone does.
   */
  outcomeBy: z.nullable(restPersonSchema),
  outcomeAgent: z.nullable(z.string()),
  outcomeAt: z.nullable(instant),
  /** As `answer.supervisor`, of whoever wrote what followed. */
  outcomeSupervisor: z.optional(z.boolean()),
  /**
   * The files put on it when it was raised (ADR-0055), in the order they came; a picture among
   * them is shown where the context names it as `![words](its name)`, else after it.
   */
  files: z.array(restDecisionFileSchema),
  createdAt: instant,
  updatedAt: instant,
});
export type RestDecision = z.infer<typeof restDecisionSchema>;

/** `GET /api/v1/projects/<key>/decisions`: a page, the ones that wait first, newest first within each, and whether there is more. */
export const restDecisionsSchema = z.object({
  items: z.array(restDecisionSchema),
  more: z.boolean(),
  /** How many decisions the listing holds, every page of it: what a page that turns the record says it is a page of. */
  total: count,
  through,
});
export type RestDecisions = z.infer<typeof restDecisionsSchema>;

/** The project a thing on a person's plate belongs to, named and marked for the page to say, link and show it. */
const projectRef = z.object({
  key: projectKey,
  name: z.string(),
  color: z.nullable(z.enum(COLOR_NAMES)),
  symbol: z.nullable(z.string()),
  /** The icon of the pack on the mark, as a project says it. */
  glyph: z.nullable(z.string()),
  icon: z.nullable(restProjectIconSchema),
});

/**
 * A run open on a task of a plate: whose it is, by which agent, and the decision it waits for,
 * or `null`.
 */
const plateRun = z.object({
  taskId: uuid,
  person: restPersonSchema,
  agent: z.string(),
  waitingFor: z.nullable(uuid),
});

/**
 * `GET /api/v1/work`: what is on the asker's plate across the projects they may see (ADR-0019):
 * the open tasks they work on, and the decisions that wait for their answer (ADR-0042), each
 * with its project; and, for the week on the plate, `closed`, the tasks they work on that are
 * done or dropped and not yet put away. `reviews` is the tasks that are up for the asker's
 * verdict (ADR-0215): in review, and theirs to judge as the reviewer a task names or, where it
 * names none who may judge it, as its owner; the longest in review first. What the asker
 * reviews later is answered in the brief form alone (`restWorkBriefSchema`). `runs` is the runs
 * open on those tasks, the first to begin first: a plate says what is at work with no read of
 * each task. A console of before 0.9 says none.
 */
export const restWorkSchema = z.object({
  tasks: z.array(z.object({ project: projectRef, task: restTaskSchema })),
  closed: z.array(z.object({ project: projectRef, task: restTaskSchema })),
  reviews: z.array(z.object({ project: projectRef, task: restTaskSchema })),
  decisions: z.array(z.object({ project: projectRef, decision: restDecisionSchema })),
  runs: z.optional(z.array(plateRun)),
});
export type RestWork = z.infer<typeof restWorkSchema>;

/**
 * `GET /api/v1/decisions`: a page of the decisions addressed to the asker (ADR-0042) across the
 * projects they may see, each with its project: the ones that wait first, oldest first among
 * them, then the answered, newest first; whether there is more, and how many.
 */
export const restMyDecisionsSchema = z.object({
  items: z.array(z.object({ project: projectRef, decision: restDecisionSchema })),
  more: z.boolean(),
  /** How many the listing holds, every page of it: what a page that grows it by a press says is left (ADR-0275). */
  total: count,
});
export type RestMyDecisions = z.infer<typeof restMyDecisionsSchema>;

/**
 * `GET /api/v1/decisions/<id>`: one decision wherever it is (ADR-0068), in a project the asker
 * may see or one that reaches them from elsewhere, with its project and whether they may answer
 * it (`mayAnswer`).
 */
export const restReachedDecisionSchema = z.object({
  project: projectRef,
  decision: restDecisionSchema,
  mayAnswer: z.boolean(),
});
export type RestReachedDecision = z.infer<typeof restReachedDecisionSchema>;

/**
 * What `GET /api/v1/people/<id>/work` answers: another person's open tasks, their closed ones
 * for the week, and `reviews`, the tasks that are up for their verdict (ADR-0253), as the plate
 * of one's own has them; within the projects the asker may see, for whoever oversees them. No
 * decisions, which wait for anyone.
 */
export const restPersonWorkSchema = z.object({
  tasks: restWorkSchema.shape.tasks,
  closed: restWorkSchema.shape.closed,
  reviews: restWorkSchema.shape.reviews,
  runs: restWorkSchema.shape.runs,
});
export type RestPersonWork = z.infer<typeof restPersonWorkSchema>;

/** A task as the plate's page asks for it: everything but its body, which the page does not show. */
export const restTaskBriefSchema = z.omit(restTaskSchema, { body: true });
export type RestTaskBrief = z.infer<typeof restTaskBriefSchema>;

/**
 * `GET /api/v1/projects/<key>/tasks?brief=true`: a page of the board as `.../tasks` answers it,
 * the tasks without their bodies, for whatever lists tasks and shows no body: a listing of
 * the command, a desk's pages.
 */
export const restTaskBriefsSchema = z.object({
  items: z.array(restTaskBriefSchema),
  more: z.boolean(),
  total: restTasksSchema.shape.total,
});
export type RestTaskBriefs = z.infer<typeof restTaskBriefsSchema>;

/** A decision as the plate's page asks for it: everything but its body. */
export const restDecisionBriefSchema = z.omit(restDecisionSchema, { body: true });
export type RestDecisionBrief = z.infer<typeof restDecisionBriefSchema>;

/**
 * `GET /api/v1/work?brief=true`: the plate as `GET /api/v1/work` answers it, the tasks and the
 * decisions without their bodies, which the plate's page does not show and which weigh more
 * than the rest of the plate together. What the pages read; the command reads the plate whole.
 * `reviewing` is answered in this form alone, for the week on the plate (ADR-0253): the open
 * tasks that name the asker their reviewer and are not up for review yet, the sooner due
 * first, so that a member sees on its days what will ask for their verdict.
 */
export const restWorkBriefSchema = z.object({
  tasks: z.array(z.object({ project: projectRef, task: restTaskBriefSchema })),
  closed: z.array(z.object({ project: projectRef, task: restTaskBriefSchema })),
  reviews: z.array(z.object({ project: projectRef, task: restTaskBriefSchema })),
  reviewing: z.array(z.object({ project: projectRef, task: restTaskBriefSchema })),
  decisions: z.array(z.object({ project: projectRef, decision: restDecisionBriefSchema })),
});
export type RestWorkBrief = z.infer<typeof restWorkBriefSchema>;

/** `GET /api/v1/people/<id>/work?brief=true`: another person's plate without the tasks' bodies. */
export const restPersonWorkBriefSchema = z.object({
  tasks: restWorkBriefSchema.shape.tasks,
  closed: restWorkBriefSchema.shape.closed,
  reviews: restWorkBriefSchema.shape.reviews,
  reviewing: restWorkBriefSchema.shape.reviewing,
});
export type RestPersonWorkBrief = z.infer<typeof restPersonWorkBriefSchema>;

/**
 * What `POST /api/v1/projects/<key>/decisions` is sent: the question, its context, and the
 * options. As JSON; or, with files put on the decision (ADR-0055), as the part `decision` of a
 * form, with a part `file` for each file.
 */
export const restDecisionInputSchema = z.object({
  question: line(MAX_QUESTION_LENGTH),
  body: z.optional(body),
  /** Each a label, and optionally a key a program reads the answer by, each key once. */
  options: z
    .array(z.object({ label: line(MAX_OPTION_LABEL_LENGTH), key: z.optional(optionKey) }))
    .check(
      z.minLength(MIN_OPTIONS),
      z.maxLength(MAX_OPTIONS),
      z.refine((options) => {
        const keys = options.flatMap((option) => (option.key === undefined ? [] : [option.key]));
        return new Set(keys).size === keys.length;
      }, "each key once"),
    ),
  taskId: z.optional(z.nullable(uuid)),
  /** The run that asks, when an agent does: the decision is about its task, and it waits for the answer. */
  runId: z.optional(z.nullable(uuid)),
  /**
   * Who is to answer (ADR-0042), where it is one: a person who may work in the project; when left
   * out, the asker, and for an agent account whoever answers for it. The command and the pages send `deciderIds`; a page of 0.7 left open in
   * a browser while its console moves to 0.8 sends this for one person.
   */
  deciderId: z.optional(namedId),
  /**
   * Several to answer (ADR-0057), in place of `deciderId`: each a person who may work in the
   * project, up to `MAX_DECIDERS`; any of them may answer, and the first answer ends the decision.
   */
  deciderIds: z.optional(z.array(namedId).check(z.minLength(1), z.maxLength(MAX_DECIDERS))),
  /**
   * What the agent account that asks may not do on its own word (ADR-0374), in a line: how much
   * and for what, or what cannot be undone. Who answers it is the console's to hold, so that
   * `deciderIds` may be left out, and names nobody else. Of an agent account alone: what a
   * person's own agent costs is that person's.
   */
  cost: z.optional(line(MAX_OPTION_LABEL_LENGTH)),
});
export type RestDecisionInput = z.infer<typeof restDecisionInputSchema>;

/** What `PATCH .../decisions/<id>` is sent: the record growing, its context or what followed; only what changes. */
export const restDecisionPatchSchema = z.object({
  /** Its context, while it waits: once it is answered, what was asked stays as it was (`decision.answered`). */
  body: z.optional(body),
  /** What followed the decision; empty clears it. */
  outcome: z.optional(body),
});
export type RestDecisionPatch = z.infer<typeof restDecisionPatchSchema>;

/**
 * What `PUT .../decisions/<id>/deciders` is sent (ADR-0096): everyone a decision that waits is
 * for from now on, each once in the order named, in place of those it was for.
 */
export const restDecisionDecidersSchema = z.object({
  deciderIds: z.array(namedId).check(z.minLength(1), z.maxLength(MAX_DECIDERS)),
});
export type RestDecisionDeciders = z.infer<typeof restDecisionDecidersSchema>;

/**
 * What `POST .../decisions/<id>/answer` is sent: one of the options by its id, or the person's
 * own answer in a line, one of the two; and a word about either.
 */
export const restAnswerInputSchema = z
  .object({
    /** The id of the chosen option. */
    option: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
    /** The person's own answer, when none of the options is it: one line, worded as an option is. */
    own: z.optional(line(MAX_OPTION_LABEL_LENGTH)),
    note: z.optional(paragraphs(MAX_NOTE_LENGTH)),
    /**
     * Whose answer it is, by id, where the agent account that asked writes down what it was told
     * elsewhere, of a `cost` alone (ADR-0374): somebody who answers it.
     */
    by: z.optional(namedId),
    /**
     * The decision's `revision` as whoever answers read it, 0 where it had none: refused with
     * `decision.changed_meanwhile` where it asks something else by now. Left out, the answer is
     * to whatever it asks.
     */
    revision: z.optional(z.int().check(z.gte(0))),
  })
  .check(
    z.refine(
      (input) => (input.option === undefined) !== (input.own === undefined),
      "must name an option or give an answer of its own, one of the two",
    ),
  );
export type RestAnswerInput = z.infer<typeof restAnswerInputSchema>;

/** What a field of a task was and what it became. */
const changeOf = <Value extends z.ZodMiniType>(value: Value) =>
  z.object({ from: value, to: value });

/**
 * What a `task.updated` changed (ADR-0257): for each field its `fields` names, what it was and
 * what it became, read where the change was made, so that whoever is told of the change says it
 * without reading the task, which may have changed again since. `links` is named in `fields`
 * alone. An event the board kept before it said so has none.
 */
export const restTaskChangesSchema = z.object({
  title: z.optional(changeOf(z.string())),
  priority: z.optional(changeOf(z.enum(TASK_PRIORITIES))),
  startsOn: z.optional(changeOf(z.nullable(day))),
  dueOn: z.optional(changeOf(z.nullable(day))),
  /** The category's key, or `null` for none. */
  category: z.optional(changeOf(z.nullable(z.string()))),
  /** The ids of the goal and of the task it is part of, or `null` for none. */
  goalId: z.optional(changeOf(z.nullable(uuid))),
  parentId: z.optional(changeOf(z.nullable(uuid))),
  /** The id of who judges it as the task named them, or `null` where it named nobody who may. */
  reviewer: z.optional(changeOf(z.nullable(uuid))),
  /** The ids of whom the change put to work on it, and of whom it took off it. */
  workers: z.optional(z.object({ added: z.array(uuid), removed: z.array(uuid) })),
  /**
   * The lines of the body that changed, as a unified diff spells them: a head
   * `@@ -<line>,<lines> +<line>,<lines> @@` for each run of changes, then each line after a
   * space where it stayed, `-` where it was taken out and `+` where it was put in, a line of
   * context around a change. Within `MAX_BODY_DIFF_LENGTH` characters, a line within
   * `MAX_BODY_DIFF_LINE_LENGTH` and ending in `…` past it; `cut` says that a bound cut it.
   * `added` and `removed` count the lines of the whole change, whatever `diff` holds.
   */
  body: z.optional(
    z.object({
      diff: z.string(),
      added: z.int(),
      removed: z.int(),
      cut: z.optional(z.boolean()),
    }),
  ),
});
export type RestTaskChanges = z.infer<typeof restTaskChangesSchema>;

/**
 * A notice of the console's own (ADR-0404): something the asker, or whoever they look after, was
 * connected with broke or is about to end. `NOTICE_KEYS` says of what, `what` in which way, by a
 * word the packs have a sentence for (`noticeWords`), and what the sentence is put together of is
 * beside it. Every code is read as a word, since a later console may add one.
 */
const standing = {
  key: z.string(),
  /** Which of several things it is about, by an id of the console's: named again to close it. */
  item: z.string(),
  /** Whether it stands (`stands`), is mended (`over`), or is said once and stands nowhere (`news`). */
  state: z.string(),
  what: z.string(),
  /** What it is to its reader, as a plugin's notice has it: `warning`, `todo` or `info`. */
  tone: z.string(),
  /** What the thing is called, where it has a name: a text, or one by language. */
  name: z.optional(z.union([z.string(), z.record(z.string(), z.string())])),
  /** Where the account it is of runs, `machine` or `console`, where what to do differs by it. */
  place: z.optional(z.string()),
  /** Since when it stands, and until when what ends is good, or what stopped waits. */
  since: z.optional(instant),
  until: z.optional(instant),
  /** The window of a usage limit, by the name its product gave it. */
  window: z.optional(z.string()),
  /** What is wrong with a plugin, as the list of the plugins has it (`problems`). */
  problems: z.optional(z.array(z.string())),
  /** The same as reasons the pages have words of their own for, one for each of the problems. */
  reasons: z.optional(z.array(restPluginReasonSchema)),
  /** How many came in, for `joined`. */
  count: z.optional(z.int()),
};
export const restStandingSchema = z.object(standing);
export type RestStanding = z.infer<typeof restStandingSchema>;

export const restNoticeSchema = z.object({
  ...standing,
  /** What it is about this time: named again to close it, so that what came in its place meanwhile is not closed unseen. */
  occasion: z.string(),
  /** The agent account it is of, by its handle; `null` where it is of none. */
  account: z.nullable(z.string()),
  /** Whether it may be closed before it is mended. */
  closes: z.boolean(),
});
export type RestNotice = z.infer<typeof restNoticeSchema>;

/** `GET /api/v1/notices`: what stands for the asker, the gravest first, and how many more there are than are answered. */
export const restNoticesSchema = z.object({ items: z.array(restNoticeSchema), more: z.int() });
export type RestNotices = z.infer<typeof restNoticesSchema>;

/** What `POST /api/v1/notices/close` is sent: the notice the asker was shown, by its key, its item and its occasion. */
export const restNoticeCloseInputSchema = z.object({
  key: z.string().check(z.maxLength(60)),
  item: z.string().check(z.maxLength(200)),
  occasion: z.string().check(z.maxLength(200)),
});
export type RestNoticeCloseInput = z.infer<typeof restNoticeCloseInputSchema>;

/**
 * What an event says about its subject, so that a feed can show a line without asking for the
 * task or the decision: every field is there only when the kind has it.
 */
export const restEventDataSchema = z.object({
  number: z.optional(z.int()),
  title: z.optional(z.string()),
  /** For `task.updated`, `project.updated`, `goal.updated`, `decision.updated` and `person.updated`: which fields changed. */
  fields: z.optional(z.array(z.string())),
  /** For `task.updated`: what each field named was and became (ADR-0257). */
  changes: z.optional(restTaskChangesSchema),
  /** For a `project.updated` whose `fields` are `archived` (ADR-0193): whether the project was archived, or restored. */
  archived: z.optional(z.boolean()),
  /** For a `task.updated` that put anyone to work on the task: their ids. */
  workersAdded: z.optional(z.array(uuid)),
  /**
   * For `task.commented`, and for the `task.moved` of a verdict that came with words: the ids of
   * whom the words name (ADR-0338), where they name anyone.
   */
  mentioned: z.optional(z.array(uuid)),
  /**
   * For `decision.addressed` (ADR-0096): the logins of everyone the decision is for now, the id
   * of each in the same order (ADR-0352; a line of before has none), and the ids of those named
   * anew.
   */
  deciders: z.optional(z.array(z.string())),
  deciderIds: z.optional(z.array(uuid)),
  decidersAdded: z.optional(z.array(uuid)),
  /** For the events about a document: its path, and the version written. */
  path: z.optional(z.string()),
  version: z.optional(z.int()),
  /** For `task.moved`. */
  from: z.optional(z.enum(TASK_STATES)),
  to: z.optional(z.enum(TASK_STATES)),
  /**
   * For the `task.commented` and the `task.moved` of a verdict (ADR-0215): which it was. The
   * move keeps the first words of the comment in `excerpt` where the verdict came with words.
   */
  verdict: z.optional(z.enum(TASK_VERDICTS)),
  question: z.optional(z.string()),
  /**
   * For `decision.answered`: the label of the chosen option, and its key where the raiser gave
   * one. Where the agent account that asked wrote down an answer it was given elsewhere
   * (ADR-0374), `login` and `personId` are whose it was.
   */
  option: z.optional(z.string()),
  optionKey: z.optional(z.string()),
  /**
   * For what no member did and the console did not do of its own accord either: `operator`, whoever
   * runs the console, who names and takes back an administrator with the image's `admin` role or on
   * the operator's pages (ADR-0244).
   */
  by: z.optional(z.string()),
  /** For `person.role_changed` and the events about a project's members: whose role, and what it became. */
  login: z.optional(z.string()),
  role: z.optional(z.string()),
  /** For `project.member_added` and `project.member_removed`: the id of whoever was put in the project, whom the board tells of it (ADR-0348), or taken out of it. */
  memberId: z.optional(uuid),
  /** For `person.manager_changed`: the login of whom the person reports to now, or `null` for nobody; and their id, where there is one (ADR-0352). */
  manager: z.optional(z.nullable(z.string())),
  managerId: z.optional(uuid),
  /** For the events about a team (ADR-0073), and for a role granted to one: its name; `team.renamed` holds the name before in `name`, and each event of a team its `key` (ADR-0074). */
  team: z.optional(z.string()),
  /**
   * The id of the member a line is about, beside the `login` it calls them by (ADR-0352): what
   * tells two members apart who carried one login, and what an erasure finds their lines by. A
   * line written before the console said it has none, and neither has one about a login nobody
   * has signed in with. For `person.erased` it is all the console still says of the member.
   */
  personId: z.optional(uuid),
  /** For `person.email_changed`: whether the person has an address now; never the address itself. */
  set: z.optional(z.boolean()),
  /**
   * For a `person.updated` whose `fields` are `account` (ADR-0164), which says that a plugin
   * said an account at a messenger is the member's (`set`) or is theirs no longer: the messenger
   * by its name, the workspace there and the account, by the ids the messenger gives them; the
   * member is `login`, and the plugin that said it the event's own `plugin`.
   */
  messenger: z.optional(z.string()),
  workspace: z.optional(z.string()),
  account: z.optional(z.string()),
  /** For `person.updated` of an agent account and for `agent.state_changed`: the account's handle. */
  handle: z.optional(z.string()),
  /**
   * For `agent.state_changed` (ADR-0085): how the agent account stands now; how it stood before,
   * `null` where nothing had been said of it; and why, in a few words, where the runner or the
   * console said.
   */
  state: z.optional(z.enum(AGENT_STATES)),
  was: z.optional(z.nullable(z.enum(AGENT_STATES))),
  detail: z.optional(z.string()),
  /**
   * For `workspace.directory_changed` (ADR-0242, ADR-0243): the provider whose directory it is
   * of, and how its reading stands; why it failed is `detail`, one of `DIRECTORY_FAILURES`.
   */
  host: z.optional(z.enum(PROVIDER_KEYS)),
  directory: z.optional(z.enum(DIRECTORY_STATES)),
  /**
   * For `workspace.bound_near` (ADR-0365): which of what the workspace holds came to four fifths
   * of what it may, by its name, one of `WORKSPACE_BOUNDS`.
   */
  bound: z.optional(z.string()),
  /**
   * For `agent.state_changed`: until when the account stands so, where its runner said, as when a
   * usage limit resets (ADR-0150). For `person.erasure_asked`: when the member is erased.
   */
  until: z.optional(instant),
  /**
   * For `agent.state_changed` of a usage limit (ADR-0232): the window it stands in, by the name
   * its product gave it (`5-hour`, `weekly`), where the product said which; left out where not.
   */
  window: z.optional(z.string()),
  /** For the events about a project: its key and its name. */
  key: z.optional(z.string()),
  name: z.optional(z.string()),
  /** For what an agent did: what it calls itself. */
  agent: z.optional(z.string()),
  /** For `run.ended`: how, and, when the console ended the run itself, why (ADR-0041). */
  status: z.optional(z.enum(RUN_STATUSES)),
  reason: z.optional(z.literal("unheard")),
  /** For `run.handed_in`: what the artifact is called. */
  label: z.optional(z.string()),
  /**
   * For `run.reported` and `task.commented`: the first words of what was written. For a
   * `task.moved` out of review by a verdict that came with words, theirs; and for a
   * `task.moved` that the end of a run made (the event's `runId` names the run) where it put
   * the task up for review and the run ended with words, the first of those.
   */
  excerpt: z.optional(z.string()),
  /**
   * For `task.commented`, and for the `task.moved` of a verdict that came with words: the id
   * of the comment, which is the one to read where the excerpt is not enough.
   */
  commentId: z.optional(uuid),
  /** For `task.commented`, and for `decision.raised` when any came: how many files came with it. */
  files: z.optional(z.int()),
  /** For `plugin.command`: the command, how it ended, the refusal's code where it was refused, how long it ran, and the arguments, a secret one as `[hidden]`. */
  command: z.optional(z.string()),
  outcome: z.optional(z.enum(PLUGIN_COMMAND_OUTCOMES)),
  code: z.optional(z.string()),
  durationMs: z.optional(z.int()),
  args: z.optional(z.record(z.string(), z.unknown())),
  /** For `plugin.enabled` and `plugin.configured`: the capabilities consented to. */
  capabilities: z.optional(z.array(z.string())),
  /** For `plugin.configured` of a secret: `administrator`, or the host of the answer it was sealed from (ADR-0070). */
  source: z.optional(z.string()),
  /** For `plugin.configured` of a keyed secret: the key its value was set, removed or moved under (ADR-0111). */
  under: z.optional(z.string()),
  /** For `plugin.granted` and `plugin.revoked`: the plugin the role went to, by key, where one did (ADR-0072). */
  grantee: z.optional(z.string()),
  /** For `plugin.granted` and `plugin.revoked`: whether the role went to everyone. */
  everyone: z.optional(z.boolean()),
  /** For `plugin.failed`: what went wrong, in words for a person. */
  problem: z.optional(z.string()),
  /** For `plugin.failed` where the plugin was ended: why, and the job or the hook it was ended in, if one. */
  ended: z.optional(z.lazy(() => restPluginEndSchema)),
  /** For `plugin.failed` where the plugin does not run: why, each by its reason. */
  reasons: z.optional(z.array(restPluginReasonSchema)),
  during: z.optional(z.object({ kind: z.string(), name: z.string() })),
  /**
   * For `plugin.notified` (ADR-0337): the notice of the plugin the console told members of, its
   * name by language, and the plugin's page or command it is seen to with, never the values it
   * was shown with; and how many were told, none of them named.
   */
  notice: z.optional(
    z.object({
      key: z.string(),
      name: z.record(z.string(), z.string()),
      page: z.optional(z.string()),
      command: z.optional(z.string()),
    }),
  ),
  members: z.optional(z.int()),
  /**
   * For `workspace.notified` (ADR-0404): what the console told members of, whose account it is of
   * in `personId`. Read by those it told, in their own notifications, and in no feed.
   */
  standing: z.optional(restStandingSchema),
});
export type RestEventData = z.infer<typeof restEventDataSchema>;

export const restEventSchema = z.object({
  /** Events are numbered in the order they were written; the feed is read from a number on. */
  id: z.int().check(z.positive()),
  /** What happened, one of `EVENT_KINDS`; read as a word, so that a kind a newer console adds is read too. */
  kind: z.string(),
  /** Who did it; `null` for the console itself. */
  actor: z.nullable(restPersonSchema),
  /** The agent the actor acted as, when they acted with a token; `null` when a person did it themselves. */
  agent: z.nullable(z.string()),
  /** The project it happened in, or `null` for what happened to the workspace itself. */
  projectId: z.nullable(uuid),
  taskId: z.nullable(uuid),
  decisionId: z.nullable(uuid),
  runId: z.nullable(uuid),
  /** The document it is about, or `null`. */
  documentId: z.nullable(uuid),
  /** The goal it is about, or `null`. */
  goalId: z.nullable(uuid),
  /** The plugin that caused it, by key, or `null` (ADR-0052). */
  plugin: z.nullable(z.string()),
  /** The plugin the person acted through (ADR-0072), by key, when one acted for them. */
  via: z.nullable(z.string()),
  data: restEventDataSchema,
  createdAt: instant,
});
export type RestEvent = z.infer<typeof restEventSchema>;

/**
 * A notification (ADR-0157): one thing that happened on the board that the member asking is
 * told of, with why and whether they read it. What happened is the feed's own event, said as
 * the feed says it; the project is named for the page to link the thing.
 */
export const restNotificationSchema = z.object({
  id: uuid,
  /** Why they are told, one of `NOTIFICATION_KINDS`; read as a word, so that a kind a newer console adds is read too. */
  kind: z.string(),
  /** Whether they are told because they turned the task's notifications on themselves, whatever their settings say. */
  followed: z.boolean(),
  /**
   * When they read it; `null` while they have not. Whoever opens their list reads all of it at
   * one moment, the `at` marking as read answers: a notification read at that moment was new
   * to them until then, and one read before it was not.
   */
  readAt: z.nullable(instant),
  createdAt: instant,
  event: restEventSchema,
  /** The project it happened in; `null` for what happened to the workspace itself, an agent account's standing say. */
  project: z.nullable(projectRef),
});
export type RestNotification = z.infer<typeof restNotificationSchema>;

/** `GET /api/v1/notifications`: a page of the asker's notifications, the newest first, whether there is more, how many, and how many they have not read. */
export const restNotificationsSchema = z.object({
  items: z.array(restNotificationSchema),
  more: z.boolean(),
  /**
   * How many the listing holds, every page of it, counted up to `COUNT_LIMIT`: that many reads
   * as that many or more. What a page that grows it by a press says is left (ADR-0275).
   */
  total: count,
  unread: count,
});
export type RestNotifications = z.infer<typeof restNotificationsSchema>;

/** What `POST /api/v1/notifications/read` is sent: the notifications read, by their ids, or `all` for every one. */
export const restNotificationsReadInputSchema = z
  .object({
    ids: z.optional(z.array(uuid).check(z.minLength(1), z.maxLength(MAX_NOTIFICATIONS_READ))),
    all: z.optional(z.literal(true)),
  })
  .check(
    z.refine(
      (input) => (input.ids === undefined) !== (input.all === undefined),
      "must name the notifications read, or all of them",
    ),
  );
export type RestNotificationsReadInput = z.infer<typeof restNotificationsReadInputSchema>;

/**
 * What marking as read answers: how many were marked, how many are still not read, and the
 * moment those marked were read at, which is their `readAt` from now on.
 */
export const restNotificationsReadSchema = z.object({ read: count, unread: count, at: instant });
export type RestNotificationsRead = z.infer<typeof restNotificationsReadSchema>;

/**
 * What a member is told of (ADR-0157): each kind on or off, by its name, with what it would
 * be had they chosen nothing; the projects they are told nothing of; and whether they are told
 * of what an agent of their own did as them. A map by name, so that a kind a newer console
 * adds is read. It is of everything a member is told: what a plugin that carries notifications
 * elsewhere sends of it is that plugin's own setting, and none of the console's.
 */
export const restNotificationSettingsSchema = z.object({
  kinds: z.record(z.string(), z.boolean()),
  defaults: z.record(z.string(), z.boolean()),
  projectsOff: z.array(z.object({ key: projectKey, name: z.string() })),
  ownAgents: z.boolean(),
});
export type RestNotificationSettings = z.infer<typeof restNotificationSettingsSchema>;

/**
 * What `PUT /api/v1/notifications/settings` is sent: the kinds turned on or off, by name, the
 * others staying as they are; the projects told nothing of, by their keys, the whole list;
 * whether one's own agents count; or `reset`, alone, for what a member who chose nothing has.
 */
export const restNotificationSettingsInputSchema = z
  .object({
    kinds: z.optional(z.record(plainLine(MAX_NOTIFICATION_KIND_LENGTH), z.boolean())),
    projectsOff: z.optional(z.array(projectKey).check(z.maxLength(MAX_NOTIFICATION_PROJECTS_OFF))),
    ownAgents: z.optional(z.boolean()),
    reset: z.optional(z.literal(true)),
  })
  .check(
    z.refine(
      (input) =>
        input.reset === true
          ? input.kinds === undefined &&
            input.projectsOff === undefined &&
            input.ownAgents === undefined
          : input.kinds !== undefined ||
            input.projectsOff !== undefined ||
            input.ownAgents !== undefined,
      "must name something to change, or reset alone",
    ),
  );
export type RestNotificationSettingsInput = z.infer<typeof restNotificationSettingsInputSchema>;

/**
 * Whether one task tells the asker anything (ADR-0157): `on`, as it stands, and `usual`, as
 * their settings have it where they chose nothing of the task, on for a task that is theirs
 * and that a kind they have on would tell them of. A task turned on where `usual` is off
 * tells them of everything on it, which `all` says, and goes on doing so whatever their
 * settings come to say; one turned off tells them nothing but a comment that names them
 * (ADR-0338); one left as usual tells them by their kinds. The answer of `GET` and `PUT
 * .../tasks/<id>/follow`.
 */
export const restTaskFollowSchema = z.object({
  on: z.boolean(),
  usual: z.boolean(),
  all: z.boolean(),
});
export type RestTaskFollow = z.infer<typeof restTaskFollowSchema>;

/** What `PUT .../tasks/<id>/follow` is sent: the task's notifications on, or off. */
export const restTaskFollowInputSchema = z.object({
  on: z.boolean(),
});
export type RestTaskFollowInput = z.infer<typeof restTaskFollowInputSchema>;

/** What an agent reported while at work: Markdown, shown as text or rendered to elements. */
export const restReportSchema = z.object({
  id: uuid,
  body: z.string(),
  createdAt: instant,
});
export type RestReport = z.infer<typeof restReportSchema>;

/** What a run handed in: a link to a branch, a pull request, a page; or a file the console keeps. */
export const restArtifactSchema = z.object({
  id: uuid,
  kind: z.enum(ARTIFACT_KINDS),
  /** The link, for a link; `null` for a file. */
  url: z.nullable(z.string()),
  label: z.nullable(z.string()),
  /** The file, for a file; `null` for a link. */
  file: z.nullable(restFileSchema),
  createdAt: instant,
});
export type RestArtifact = z.infer<typeof restArtifactSchema>;

/** One agent at work on one task for one person: what it did, and what it waits for. */
export const restRunSchema = z.object({
  id: uuid,
  taskId: uuid,
  /** The task's number, as people say it. */
  taskNumber: z.int().check(z.positive()),
  /** The person the agent acts for. */
  person: restPersonSchema,
  /** What the agent calls itself. */
  agent: z.string(),
  status: z.enum(RUN_STATUSES),
  startedAt: instant,
  endedAt: z.nullable(instant),
  /**
   * When the agent was last heard from on this run: when it began, reported, handed in or
   * asked. The board cannot know whether an agent still runs; this is what it knows.
   */
  lastHeardAt: instant,
  /** What the agent said when the run ended, in Markdown, or `null`. */
  summary: z.nullable(z.string()),
  /** Oldest first. */
  reports: z.array(restReportSchema),
  artifacts: z.array(restArtifactSchema),
  /** The id of the decision the run waits for, or `null`. */
  waitingFor: z.nullable(uuid),
  /** The session of an agent account's runner the run was begun in (ADR-0086), or `null`. */
  sessionId: z.nullable(uuid),
});
export type RestRun = z.infer<typeof restRunSchema>;

/** `GET /api/v1/projects/<key>/runs`: a page of the runs, newest first, and whether there is more. */
export const restRunsSchema = z.object({ items: z.array(restRunSchema), more: z.boolean() });
export type RestRuns = z.infer<typeof restRunsSchema>;

/**
 * A run as a listing asks for it: everything but its reports, of which it says how many. The
 * reports are what a run says as it goes, and weigh more than the rest of a listing together.
 */
export const restRunBriefSchema = z.extend(z.omit(restRunSchema, { reports: true }), {
  /** How many reports the run has. */
  reportCount: count,
});
export type RestRunBrief = z.infer<typeof restRunBriefSchema>;

/** `GET /api/v1/projects/<key>/runs?brief=true`: a page of the runs as `.../runs` answers it, without their reports. */
export const restRunBriefsSchema = z.object({
  items: z.array(restRunBriefSchema),
  more: z.boolean(),
});
export type RestRunBriefs = z.infer<typeof restRunBriefsSchema>;

/** A file put in a comment, kept as a run's file is; its bytes are at `projectPath(key, "files", <id>)`. */
export const restCommentFileSchema = z.object({
  id: uuid,
  file: restFileSchema,
});
export type RestCommentFile = z.infer<typeof restCommentFileSchema>;

/**
 * A member a comment names (ADR-0338): who they are, how the comment's body calls them, the words
 * after the `@` as they were written, and where in the body each such call begins, at its `@`.
 */
export const restMentionSchema = z.object({
  ...z.pick(restPersonSchema, { id: true, login: true, handle: true, name: true }).shape,
  as: z.string(),
  at: z.array(count),
});
export type RestMention = z.infer<typeof restMentionSchema>;

/**
 * A word in the discussion on a task (ADR-0024): by a person, or by their agent, with the
 * files put in it. Never rewritten: a mistake is corrected in the next one.
 */
export const restCommentSchema = z.object({
  id: uuid,
  taskId: uuid,
  author: restPersonSchema,
  /** The agent the author wrote through, or `null` when a person wrote it themselves. */
  agent: z.nullable(z.string()),
  /** Markdown. A picture among the files is placed in it as `![words](its name)`. */
  body: z.string(),
  files: z.array(restCommentFileSchema),
  /**
   * Whom the body names (ADR-0338), as it was read when it was written: each spelling once, in
   * the order they come, so that a member named in two ways is there twice. Left out by a
   * console that read none.
   */
  mentions: z.optional(z.array(restMentionSchema)),
  createdAt: instant,
});
export type RestComment = z.infer<typeof restCommentSchema>;

/** `GET .../tasks/<id>/comments`: the discussion on a task, oldest first, whole. */
export const restCommentsSchema = z.object({ items: z.array(restCommentSchema) });
export type RestComments = z.infer<typeof restCommentsSchema>;

/** `GET .../events?after=`: what happened after that number, oldest first. */
export const restEventsSchema = z.object({
  items: z.array(restEventSchema),
  /** True when there is more after the last item than one page carries. */
  more: z.boolean(),
  /**
   * On a read of the newest (`latest`) of one thing's events, a task's, a run's, a decision's,
   * a document's or a goal's: how many there are up to where the page ends, it and the earlier
   * ones, what a page that reads them a page at a time says is left (ADR-0275). Left out
   * elsewhere, where nothing is counted.
   */
  total: z.optional(count),
  /**
   * With `tasks=true`: the tasks these events are about, as they are now, those put away among
   * them (ADR-0317). Left out where there is more than one page of events, or where the console
   * never gave the number they are asked for after: the reader reads the board whole.
   */
  tasks: z.optional(z.array(restTaskSchema)),
  /**
   * More happened than is said here: an event of what was asked for is committed, and this
   * process of the console cannot tell it yet, while a change numbered before it is under way
   * (ADR-0125). Its reader asks again a few seconds later. Left out where there is none.
   */
  behind: z.optional(z.boolean()),
});
export type RestEvents = z.infer<typeof restEventsSchema>;

/**
 * What a message of the stream of names carries (`GET /api/v1/changes`, ADR-0316): the names of
 * what changed (`ChangeName`), never what it changed to, and none of a thing its reader may
 * not see. A name a reader does not know is of a console newer than it, and is let pass.
 */
export const restChangesSchema = z.object({
  names: z.array(z.string()),
  /** On the first message: more changed while its reader was away than is told by name, so that everything is read again. */
  all: z.optional(z.boolean()),
  /** On the first message: the names this reader is never told, who sees a part of what they stand for: read now and then in place of it. */
  untold: z.optional(z.array(z.string())),
  /** On the first message: the console's version, which is another than `me` said where it was updated under an open page. */
  version: z.optional(z.string()),
});
export type RestChanges = z.infer<typeof restChangesSchema>;

/**
 * A token a person made for an agent, a script or a console of their own, as their own page
 * lists it. The secret itself is answered once, when the token is made, and never kept.
 */
export const restTokenSchema = z.object({
  id: uuid,
  /** What the person calls it: the agent it is for, where it runs. */
  name: z.string(),
  createdAt: instant,
  /** When it stops being good, or `null` for a token that does not expire. */
  expiresAt: z.nullable(instant),
  /** When it was last presented, or `null` if never. */
  lastUsedAt: z.nullable(instant),
  /** The version of the command that last presented it (`0.1.18`), or `null` when the last to present it named none. */
  client: z.nullable(z.string()),
});
export type RestToken = z.infer<typeof restTokenSchema>;

/** `GET /api/v1/tokens`: the tokens of whoever asks, newest first. */
export const restTokensSchema = z.object({ items: z.array(restTokenSchema) });
export type RestTokens = z.infer<typeof restTokensSchema>;

/**
 * Where a client was (ADR-0240, ADR-0241): its address as the console saw it, and the place of
 * that address as the proxy in front named it, a country as its ISO 3166-1 alpha-2 code and a
 * region and a city as text; each `null` when not known. The place is the proxy's word and
 * decides nothing.
 */
export const restPlaceSchema = z.object({
  address: z.nullable(z.string().check(z.maxLength(64))),
  country: z.nullable(z.string().check(z.maxLength(2))),
  region: z.nullable(z.string().check(z.maxLength(80))),
  city: z.nullable(z.string().check(z.maxLength(80))),
});
export type RestPlace = z.infer<typeof restPlaceSchema>;

/**
 * A browser a person is signed in on, as their own page lists it (board #309): what the browser
 * said of itself, read as a browser and a platform, where it last came from and when; never the
 * cookie's token. The browser's facts are its own word, read from the hints it sends unasked
 * and from its user agent as SkillCDN reads them (ADR-0290), each `null` where it did not say,
 * and decide nothing.
 */
export const restSessionSchema = z.object({
  id: uuid,
  /** Whether it is the session the request was made on: the browser the person looks from. */
  current: z.boolean(),
  createdAt: instant,
  /** When the session was last used, noted at most hourly. */
  lastSeenAt: instant,
  /** When it ends unless it is used before: the idle limit from the last use. */
  expiresAt: instant,
  /** The browser by family (`Chrome`), or `null` when what it called itself names none the console knows. */
  browser: z.nullable(z.string()),
  /** The platform by family (`Windows`), or `null`. */
  platform: z.nullable(z.string()),
  /** Where the browser last came from, as the server saw it, or `null` until seen. */
  address: z.nullable(z.string()),
  /** What holds the session (ADR-0084): a browser, or the command signed in as the account itself. */
  kind: z.enum(SESSION_KINDS),
  /** For the command's: what it called itself when it signed in, and where it runs; `null` for a browser's. */
  name: z.nullable(z.string()),
  /** The browser's major version, as what it called itself states it (ADR-0241), or `null`. */
  browserVersion: z.nullable(z.string()),
  /** What the browser runs on, as what it called itself says, or `null`. */
  device: z.nullable(z.enum(SESSION_DEVICES)),
  /**
   * The system's version where the browser states one that tells systems apart (`14` of
   * Android, `17.4` of iOS, `8.1` of Windows), or `null`: most browsers state none.
   */
  platformVersion: z.nullable(z.string()),
  /** The device's model where the browser names one, as an Android browser may, or `null`. */
  model: z.nullable(z.string()),
  /** Where it was last seen: the address above, with its place. */
  seenFrom: restPlaceSchema,
  /** Where it signed in from; every part `null` for a session begun before the console kept it. */
  signedInFrom: restPlaceSchema,
  /**
   * The provider its person signed in through (ADR-0256), or `null`: for the command's, which a
   * browser signed in already approved, and for a session begun before the console kept it.
   */
  signedInWith: z.nullable(z.enum(PROVIDER_KEYS)),
});
export type RestSession = z.infer<typeof restSessionSchema>;

/**
 * A session that ended, kept as a past sign-in for the deployment's `SESSION_HISTORY_DAYS`
 * (ADR-0256): what a living session says of itself, with when and how it ended. Its token is
 * gone with its end, and what the browser called itself is answered as read, never as sent.
 */
export const restPastSessionSchema = z.object({
  id: uuid,
  createdAt: instant,
  /** When it was last used, noted at most hourly. */
  lastSeenAt: instant,
  /** When it ended; for one left unused, when its time ran out. */
  endedAt: instant,
  /** How it ended: signed out there, ended from another session, ended by a supervisor, or left unused. */
  endedBy: z.enum(SIGN_IN_ENDS),
  kind: z.enum(SESSION_KINDS),
  /** For the command's: what it called itself when it signed in; `null` for a browser's. */
  name: z.nullable(z.string()),
  browser: z.nullable(z.string()),
  browserVersion: z.nullable(z.string()),
  platform: z.nullable(z.string()),
  device: z.nullable(z.enum(SESSION_DEVICES)),
  /** The system's version and the device's model, as a living session says them. */
  platformVersion: z.nullable(z.string()),
  model: z.nullable(z.string()),
  /** Where it was last seen, and where it signed in from: each part `null` when unknown. */
  seenFrom: restPlaceSchema,
  signedInFrom: restPlaceSchema,
  /** The provider its person signed in through, or `null`, as a living session says it. */
  signedInWith: z.nullable(z.enum(PROVIDER_KEYS)),
});
export type RestPastSession = z.infer<typeof restPastSessionSchema>;

/**
 * `GET /api/v1/sessions`: the sessions of whoever asks, the current first and then the last used
 * first, and how long one lives unused; and their past sign-ins, the last ended first.
 */
export const restSessionsSchema = z.object({
  items: z.array(restSessionSchema),
  /** How many days a session lasts without being used: the deployment's `SESSION_TTL_DAYS`. */
  idleDays: z.int(),
  /**
   * The sessions of whoever asks that ended (ADR-0256), the last ended first and
   * `PAST_SIGN_INS_LISTED` at most; none where the deployment keeps none.
   */
  past: z.array(restPastSessionSchema),
  /** How many days a past sign-in is kept: the deployment's `SESSION_HISTORY_DAYS`, `0` where none is. */
  historyDays: z.int(),
});
export type RestSessions = z.infer<typeof restSessionsSchema>;

/** `GET /api/v1/agents/<handle>/sign-ins`: where an agent account is signed in, for its supervisors; its past sign-ins are its own to read. */
export const restAgentSignInsSchema = z.omit(restSessionsSchema, { past: true, historyDays: true });
export type RestAgentSignIns = z.infer<typeof restAgentSignInsSchema>;

/** What `POST /api/v1/tokens` is sent: a name, and for how many days it is good. */
export const restTokenInputSchema = z.object({
  name: line(MAX_TOKEN_NAME_LENGTH),
  /** Left out: `DEFAULT_TOKEN_DAYS`. `null`: the token does not expire. */
  expiresInDays: z.optional(z.nullable(z.int().check(z.gte(1), z.lte(MAX_TOKEN_DAYS)))),
});
export type RestTokenInput = z.infer<typeof restTokenInputSchema>;

/** What `POST /api/v1/tokens` answers: the token, and its secret, this once. */
export const restTokenCreatedSchema = z.object({
  token: restTokenSchema,
  /** Presented as `Authorization: Bearer <secret>`. The server keeps its hash, and never shows it again. */
  secret: z.string(),
});
export type RestTokenCreated = z.infer<typeof restTokenCreatedSchema>;

/**
 * What a connection asks to be (ADR-0011, ADR-0084): an agent of whoever approves it, which holds
 * a token of theirs, or the approver themselves, where the command is signed in as the account
 * and holds a session of its own.
 */
export const CONNECT_AS = ["agent", "self"] as const;
export type ConnectAs = (typeof CONNECT_AS)[number];

/**
 * What `POST /api/v1/connect` is sent by the command: what the agent calls itself, and where it
 * runs; and what it asks to be, an agent where nothing is said.
 */
export const restConnectInputSchema = z.object({
  agent: plainLine(MAX_TOKEN_NAME_LENGTH),
  as: z.optional(z.enum(CONNECT_AS)),
});
export type RestConnectInput = z.infer<typeof restConnectInputSchema>;

/**
 * What `POST /api/v1/connect` answers (ADR-0011): the code a person approves, the address of the
 * console's own page for it, and the secret the command claims the token with, shown nowhere.
 * Bounded, each no wider than the command's credentials file reads back (`cli/credentials.ts`),
 * since the route answers nobody and the command keeps the answer while it waits (ADR-0129):
 * a console answers a code of nine characters and a wait of a few seconds.
 */
export const restConnectionSchema = z.object({
  code: z.string().check(z.minLength(1), z.maxLength(64)),
  url: z.string().check(z.minLength(1), z.maxLength(MAX_URL_LENGTH)),
  /** As long as the claim takes one. */
  secret: z.string().check(z.minLength(1), z.maxLength(MAX_SECRET_LENGTH)),
  expiresAt: z.iso.datetime().check(z.maxLength(40)),
  /** How many seconds the command waits between claims: ten minutes at most. */
  interval: z.int().check(z.positive(), z.lte(600)),
});
export type RestConnection = z.infer<typeof restConnectionSchema>;

/** `GET /api/v1/connect/<code>`: what asks to connect, for the person who approves it. */
export const restConnectRequestSchema = z.object({
  code: z.string(),
  /** What the agent calls itself, and where it runs. */
  agent: z.string(),
  createdAt: instant,
  expiresAt: instant,
  approved: z.boolean(),
  /** What it asks to be: an agent of the approver's, or the approver themselves. */
  as: z.enum(CONNECT_AS),
  /** Where the request came from: the address and its place (ADR-0240). */
  from: restPlaceSchema,
  /**
   * The console command that sent it, by the version and the system its user agent names, or
   * `null` for anything else that asked. Its own word, as the request's name is.
   */
  command: z.nullable(
    z.object({ version: z.nullable(z.string()), platform: z.nullable(z.string()) }),
  ),
  /**
   * Whether the request came from the address the person's browser asks from: `null` when
   * either is not known.
   */
  sameAddress: z.nullable(z.boolean()),
});
export type RestConnectRequest = z.infer<typeof restConnectRequestSchema>;

/** What `POST /api/v1/connect/claim` is sent: the secret the connection began with. */
export const restClaimInputSchema = z.object({
  secret: z.string().check(z.minLength(1), z.maxLength(MAX_SECRET_LENGTH)),
});
export type RestClaimInput = z.infer<typeof restClaimInputSchema>;

/**
 * What the claim answers: wait; or the token this once, with its secret; or, for a connection
 * that asked to be the account itself, the command's session this once, with its secret, which is
 * presented as a token's is (ADR-0084).
 */
export const restClaimSchema = z.union([
  z.object({ status: z.literal("pending"), expiresAt: instant }),
  z.object({ status: z.literal("connected"), token: restTokenSchema, secret: z.string() }),
  z.object({ status: z.literal("signed_in"), session: restSessionSchema, secret: z.string() }),
]);
export type RestClaim = z.infer<typeof restClaimSchema>;

/** Why a pack did not answer a read: the code and the words the deployment, or the console reading a directory, gave, as the main repository's API spells them. */
export const restPackRefusalSchema = z.object({
  code: z.string(),
  message: z.string(),
  /** With a file the pack will not carry: where it is at its source, or `null`. */
  sourceUrl: z.nullable(z.string()),
  /** With `skill.ambiguous`: the directories to choose from. */
  directories: z.array(z.string()),
});
export type RestPackRefusal = z.infer<typeof restPackRefusalSchema>;

/** What every answer about a pack says first: its address, where it is read, and how the read went. */
const packEnvelope = {
  /** The address, canonical, or `null` when neither the project nor the console names one. */
  address: z.nullable(z.string()),
  /** The origin of the SkillCDN deployment the pack is read at; `null` for a pack read from a directory on the console's machine (ADR-0031). */
  source: z.nullable(z.string()),
  /** Where a person browses the address at the deployment, or `null` without one. */
  page: z.nullable(z.string()),
  status: z.enum(SKILLS_STATUSES),
  /** Why the read did not happen, in the pack's own words, when `status` says it did not; `null` otherwise. */
  refusal: z.nullable(restPackRefusalSchema),
};

/** One of the project's skills, as the pack lists it: what the repository says of it, where a person reads it, what an agent loads it by. */
export const restSkillSchema = z.object({
  name: z.string(),
  description: z.string(),
  /** The skill's folder in the repository (`""` for the root), and the path of its `SKILL.md`. */
  directory: z.string(),
  path: z.string(),
  /** Where a person reads the skill: its page at the deployment, or `null` for a pack read from a directory. */
  page: z.nullable(z.string()),
  /** What an agent loads the skill by, through its own SkillCDN connection; `null` when the path is not one. */
  uri: z.nullable(z.string()),
  /** The title and the description in other languages, by language tag, as the repository gives them. */
  translations: z.record(
    z.string(),
    z.object({ title: z.nullable(z.string()), description: z.nullable(z.string()) }),
  ),
});
export type RestSkill = z.infer<typeof restSkillSchema>;

/** `GET /api/v1/projects/<key>/skills`: the project's pack, read by address (ADR-0028, ADR-0031). */
export const restSkillsSchema = z.object({
  ...packEnvelope,
  /** The pack as its manifest or its README names it, when `ready`: what it is called, what it is for, the language it is written in. */
  pack: z.optional(
    z.object({
      name: z.nullable(z.string()),
      description: z.nullable(z.string()),
      language: z.nullable(z.string()),
    }),
  ),
  /** How many skills and documents the index found at the address, when `ready`. */
  counts: z.optional(z.object({ skills: count, documents: count })),
  /** The skills, when `ready`; empty otherwise. */
  items: z.array(restSkillSchema),
  /** What the address serves, as the main repository's REST API answers it (`RestMount` of `@skillcdn/core`), for a program that renders what a model is given; `null` when nothing was answered. */
  mount: z.nullable(packMountSchema),
});
export type RestSkills = z.infer<typeof restSkillsSchema>;

/** `PUT .../pack-token`: the token a person made at the deployment for the project's pack (ADR-0028); from a field or standard input, never an argument. */
export const restPackTokenInputSchema = z.object({
  token: z
    .string()
    .check(z.minLength(8), z.maxLength(1024), z.regex(/^\S+$/, "must have no space in it")),
});
export type RestPackTokenInput = z.infer<typeof restPackTokenInputSchema>;

/**
 * `POST .../pack-token/connect` (ADR-0036): what the person is shown, as the deployment said it,
 * the code and the page to approve it on, until when, and how often the console asks again. The
 * secret the console claims the token with stays with the console.
 */
export const restPackConnectStartedSchema = z.object({
  code: z.string(),
  url: z.string(),
  expiresAt: instant,
  intervalSeconds: z.int().check(z.positive()),
});
export type RestPackConnectStarted = z.infer<typeof restPackConnectStartedSchema>;

/**
 * `GET .../pack-token/connect` and `POST .../pack-token/connect/claim`: how the connection
 * stands. Nothing asked; waiting for the person, with what they were shown; connected, which
 * only the claim answers (ADR-0046), the token kept and the project as it stands; or ended
 * short of a token, and why.
 */
const packConnectNone = z.object({ status: z.literal("none") });
const packConnectPending = z.object({
  status: z.literal("pending"),
  code: z.string(),
  url: z.string(),
  expiresAt: instant,
  intervalSeconds: z.int().check(z.positive()),
});
const packConnectEnded = z.object({
  status: z.literal("ended"),
  reason: z.enum(PACK_CONNECT_ENDINGS),
});
export const restPackConnectSchema = z.union([
  packConnectNone,
  packConnectPending,
  z.object({ status: z.literal("connected"), project: restProjectSchema }),
  packConnectEnded,
]);
export type RestPackConnect = z.infer<typeof restPackConnectSchema>;

/** `GET /api/v1/workspace/pack-token/connect` and `POST .../connect/claim`: the same, for the workspace's token, with the workspace as it stands once connected. */
export const restWorkspacePackConnectSchema = z.union([
  packConnectNone,
  packConnectPending,
  z.object({ status: z.literal("connected"), workspace: restWorkspaceSchema }),
  packConnectEnded,
]);
export type RestWorkspacePackConnect = z.infer<typeof restWorkspacePackConnectSchema>;

/** `GET .../skills/one?path=&cursor=`: a page of a skill's context, as the pack answers `load_skill` (`RestSkill` of `@skillcdn/core`); `read` is `null` unless `ready`. */
export const restSkillLoadSchema = z.object({
  ...packEnvelope,
  read: z.nullable(packSkillSchema),
});
export type RestSkillLoad = z.infer<typeof restSkillLoadSchema>;

/** `GET .../skills/file?path=&offset=&limit=`: a page of a file, or what a folder holds, as the pack answers `read_repo_file` (`RestFile` of `@skillcdn/core`); `read` is `null` unless `ready`. */
export const restSkillFileSchema = z.object({
  ...packEnvelope,
  read: z.nullable(packFileSchema),
});
export type RestSkillFile = z.infer<typeof restSkillFileSchema>;

/** `GET .../skills/browse?path=&cursor=&limit=`: what a folder holds, a page of it, as the pack answers `browse_repo` (`RestBrowse` of `@skillcdn/core`); `read` is `null` unless `ready`. */
export const restSkillBrowseSchema = z.object({
  ...packEnvelope,
  read: z.nullable(packBrowseSchema),
});
export type RestSkillBrowse = z.infer<typeof restSkillBrowseSchema>;

/** `GET .../skills/find?query=&path=&cursor=&limit=`: what words find, a page of it in relevance order, as the pack answers `search_repo` (`RestFind` of `@skillcdn/core`); `read` is `null` unless `ready`. */
export const restSkillFindSchema = z.object({
  ...packEnvelope,
  read: z.nullable(packFindSchema),
});
export type RestSkillFind = z.infer<typeof restSkillFindSchema>;

/**
 * `GET .../skills/rows?path=&heading=&cursor=&limit=`: the tables of a document, or of every
 * document under a folder, as data, a page of them by whole files, as the pack answers its
 * `rows` read (`RestRows` of `@skillcdn/core`); `read` is `null` unless `ready` (ADR-0100).
 */
export const restSkillRowsSchema = z.object({
  ...packEnvelope,
  read: z.nullable(packRowsSchema),
});
export type RestSkillRows = z.infer<typeof restSkillRowsSchema>;

/**
 * `GET .../skills/code?path=&heading=&cursor=&limit=`: the fenced code blocks of a document, or
 * of every document under a folder, as data, a page of them, as the pack answers its `code`
 * read (`RestCode` of `@skillcdn/core`); `read` is `null` unless `ready` (ADR-0100).
 */
export const restSkillCodeSchema = z.object({
  ...packEnvelope,
  read: z.nullable(packCodeSchema),
});
export type RestSkillCode = z.infer<typeof restSkillCodeSchema>;

/**
 * A document's path (ADR-0009): segments of lowercase letters, digits and hyphens, separated
 * by slashes, as a repository keeps files; the document's address, which does not change.
 */
const documentPath = z
  .string()
  .check(
    z.maxLength(MAX_DOCUMENT_PATH_LENGTH),
    z.refine(
      isDocumentPath,
      "must be segments of lowercase letters, digits and hyphens, separated by slashes",
    ),
  );

/** A document as a folder or a search lists it: everything but the body. */
export const restDocumentSummarySchema = z.object({
  id: uuid,
  path: documentPath,
  title: z.string(),
  /** The number of the latest version, from 1. */
  version: z.int().check(z.positive()),
  /** Who wrote the latest version, and the agent they wrote it through, or `null`. */
  updatedBy: restPersonSchema,
  agent: z.nullable(z.string()),
  /** The plugin that wrote it, by key (ADR-0052), or `null`. */
  plugin: z.nullable(z.string()),
  /** When the document was archived, or `null` while it is current. */
  archivedAt: z.nullable(instant),
  createdAt: instant,
  updatedAt: instant,
});
export type RestDocumentSummary = z.infer<typeof restDocumentSummarySchema>;

/** `GET /api/v1/projects/<key>/docs?folder=`: a folder's pages and folders; with `q=`, the pages found. */
export const restDocumentsSchema = z.object({
  /** The folder listed, `""` for the root; `""` for a search. */
  folder: z.string(),
  /** The folders in it, as paths, by name; none for a search. */
  folders: z.array(z.string()),
  /** The pages in it, by title; or the pages found, the best first. */
  items: z.array(restDocumentSummarySchema),
});
export type RestDocuments = z.infer<typeof restDocumentsSchema>;

/** A document the document links to: its path, and its title when there is a document there yet. */
export const restDocumentLinkSchema = z.object({
  path: z.string(),
  title: z.nullable(z.string()),
});
export type RestDocumentLink = z.infer<typeof restDocumentLinkSchema>;

/** What refers to the document: another document, a task, or a decision, each by what people call it. */
export const restBacklinkSchema = z.object({
  kind: z.enum(LINK_SOURCES),
  id: uuid,
  /** The document's path, for a document. */
  path: z.nullable(z.string()),
  /** The task's number, for a task. */
  number: z.nullable(z.int()),
  /** The document's title, the task's title, or the decision's question. */
  title: z.string(),
});
export type RestBacklink = z.infer<typeof restBacklinkSchema>;

/** A file attached to a document; its bytes are at `projectPath(key, "docs", path)/files/<id>`. */
export const restDocumentFileSchema = z.object({
  id: uuid,
  label: z.nullable(z.string()),
  file: restFileSchema,
  addedBy: restPersonSchema,
  agent: z.nullable(z.string()),
  createdAt: instant,
});
export type RestDocumentFile = z.infer<typeof restDocumentFileSchema>;

/** A document in full: its latest version, what it links to, what refers to it, and its files. */
export const restDocumentSchema = z.object({
  ...restDocumentSummarySchema.shape,
  /** Markdown. Shown as text or rendered to elements, never as HTML. */
  body: z.string(),
  createdBy: restPersonSchema,
  /** The documents it links to, by path. */
  links: z.array(restDocumentLinkSchema),
  /** What links to it. */
  backlinks: z.array(restBacklinkSchema),
  files: z.array(restDocumentFileSchema),
});
export type RestDocument = z.infer<typeof restDocumentSchema>;

/** What `PUT /api/v1/projects/<key>/docs/<path>` is sent: the page as it is to be. */
export const restDocumentInputSchema = z.object({
  title: line(MAX_TITLE_LENGTH),
  body: paragraphs(MAX_DOCUMENT_LENGTH),
  /** The version the writer started from, `0` for no page; the write is refused when the document has moved on, or when one stands there. */
  baseVersion: z.optional(z.int().check(z.nonnegative())),
});
export type RestDocumentInput = z.infer<typeof restDocumentInputSchema>;

/**
 * A plugin named after the rules (docs/specs/plugins/rest-and-command.md, "The command"): one the
 * asker may use, bound to the project where the rules are a project's; what agents are told of it,
 * in the manifest's languages, and the asker's roles in it.
 */
export const restRulesPluginSchema = z.object({
  key: z.string(),
  name: z.record(z.string(), z.string()),
  /** The sentence agents read, by language; `null` for the description. */
  agentNote: z.nullable(z.record(z.string(), z.string())),
  description: z.record(z.string(), z.string()),
  roles: z.array(z.string()),
});
export type RestRulesPlugin = z.infer<typeof restRulesPluginSchema>;

/**
 * `GET /api/v1/rules`, and each half of a project's (ADR-0023, ADR-0120): the rules that hold,
 * and what stands beside the console's. At the workspace, `reference`: the console's rules
 * alone, since the organization adds nothing; `written`: something is added, on its page. In
 * a project's own half, `written`: the page the project wrote; `none`: it adds none.
 */
export const restRulesSchema = z.object({
  source: z.enum(RULES_SOURCES),
  /**
   * The rules as they hold, Markdown. At the workspace, whole: the console's, then what the
   * organization adds under a heading of its own. `null` for a project that adds none.
   */
  body: z.nullable(z.string()),
  /** The page what is added is written on, or `null` where nothing is added. */
  page: z.nullable(restDocumentSummarySchema),
  /** At the workspace: the console's rules by themselves, as they always hold; a project's own half has none, nor `added`. */
  own: z.optional(z.string()),
  /** At the workspace: what the organization adds, with its page; `null` where it adds nothing. */
  added: z.optional(z.nullable(z.object({ body: z.string(), page: restDocumentSummarySchema }))),
  /** At the workspace: every plugin the asker may use, by key; left out in the halves of a project's answer. */
  plugins: z.optional(z.array(restRulesPluginSchema)),
});
export type RestRules = z.infer<typeof restRulesSchema>;

/** `GET /api/v1/projects/<key>/rules`: the workspace's rules, and what the project adds to them. */
export const restProjectRulesSchema = z.object({
  workspace: restRulesSchema,
  project: restRulesSchema,
  /** The plugins bound to the project, as its board project or on it, that the asker holds a role in. */
  plugins: z.array(restRulesPluginSchema),
});
export type RestProjectRules = z.infer<typeof restProjectRulesSchema>;

/**
 * What `PUT /api/v1/rules` is sent: what the organization adds, as it is to be. A body that
 * carries the console's rules whole, as a read of them answers the two, is taken for what
 * stands before and after them.
 */
export const restRulesInputSchema = z.object({
  body: paragraphs(MAX_RULES_LENGTH),
  /** The version the writer started from, `0` for nothing added; the write is refused when the rules have moved on, or when something is added. */
  baseVersion: z.optional(z.int().check(z.nonnegative())),
});
export type RestRulesInput = z.infer<typeof restRulesInputSchema>;

/** One version of a document, as the list of them says it: who wrote it, through which agent, when. */
export const restVersionSummarySchema = z.object({
  number: z.int().check(z.positive()),
  title: z.string(),
  author: restPersonSchema,
  agent: z.nullable(z.string()),
  createdAt: instant,
});
export type RestVersionSummary = z.infer<typeof restVersionSummarySchema>;

/** `GET .../docs/<path>/versions`: newest first. */
export const restVersionsSchema = z.object({ items: z.array(restVersionSummarySchema) });
export type RestVersions = z.infer<typeof restVersionsSchema>;

/** `GET .../docs/<path>/versions/<number>`: the version with its body. */
export const restVersionSchema = z.object({
  ...restVersionSummarySchema.shape,
  body: z.string(),
});
export type RestVersion = z.infer<typeof restVersionSchema>;

/**
 * Why the console ended what ran of a plugin: `memory`, it held more than the `memoryMb` it may;
 * `time`, a call into it ran past its `seconds`; `stray`, it worked on for `seconds` with no call to
 * answer; `itself`, it crashed or stopped by itself. Read as a word, so that a reason a newer
 * console adds is read too.
 */
export const restPluginEndSchema = z.object({
  why: z.string(),
  memoryMb: z.optional(count),
  seconds: z.optional(count),
});
export type RestPluginEnd = z.infer<typeof restPluginEndSchema>;

export const restErrorSchema = z.object({
  error: z.object({
    /** Stable; what a client branches on. */
    code: z.string(),
    /** For a person, in English. */
    message: z.string(),
    /**
     * With `request.invalid`, where a text was refused for a character that does not show
     * (ADR-0358): which one, and where it stands as a reader counts, the line and the character
     * of it, each from one, and in which field of what was sent, by its path (`options.1.label`).
     * What the pages say it in their reader's language from.
     */
    character: z.optional(
      z.object({ codePoint: z.string(), line: count, at: count, field: z.optional(z.string()) }),
    ),
    /** With `plugin.unavailable` and `plugin.timeout`, where the call ended because the plugin was ended: why. */
    ended: z.optional(restPluginEndSchema),
    /** With `decision.changed_meanwhile`, the decision as it asks now, and with `decision.for_supervisors`, whom it waits for. */
    decision: z.optional(restDecisionSchema),
    /** With `person.last_admin`: who is named an administrator and never signed in, by handle or login, a few at most. */
    waiting: z.optional(z.array(z.string())),
  }),
});
export type RestError = z.infer<typeof restErrorSchema>;

/** What an agent says when it ends a run: Markdown, bounded. */
const summary = paragraphs(MAX_SUMMARY_LENGTH);

/** What `POST /api/v1/projects/<key>/runs` is sent: the task to take, and what the agent calls itself. */
export const restRunInputSchema = z.object({
  taskId: uuid,
  /** Left out, the agent is called what its person called the token, or by the person's login. */
  agent: z.optional(plainLine(MAX_AGENT_LENGTH)),
});
export type RestRunInput = z.infer<typeof restRunInputSchema>;

/** What `POST .../runs/<id>/reports` is sent: how the work goes, in Markdown. */
export const restReportInputSchema = z.object({
  body: body.check(z.refine((value) => value.trim().length > 0, "must say something")),
});
export type RestReportInput = z.infer<typeof restReportInputSchema>;

/**
 * What `POST .../tasks/<id>/comments` is sent as JSON: the word, in Markdown. As a form, the
 * part `body` says the same and the parts `file` carry the files; then the body may be blank.
 */
export const restCommentInputSchema = z.object({
  body,
});
export type RestCommentInput = z.infer<typeof restCommentInputSchema>;

/**
 * What `POST .../tasks/<id>/verdict` is sent (ADR-0215): the verdict on a task that is up for
 * review, and the words it is given with, which become a comment of the member's. A task sent
 * back says what is wanted: `back` without words is refused.
 */
export const restVerdictInputSchema = z
  .object({
    verdict: z.enum(TASK_VERDICTS),
    /** Markdown, as a comment's body. */
    words: z.optional(body),
  })
  .check(
    z.refine(
      (input) => input.verdict !== "back" || (input.words ?? "").trim().length > 0,
      "a task sent back says what is wanted",
    ),
  );
export type RestVerdictInput = z.infer<typeof restVerdictInputSchema>;

/** What a verdict answers: the task as it stands, and the comment its words were written as, or `null` where it came with none. */
export const restVerdictSchema = z.object({
  task: restTaskSchema,
  comment: z.nullable(restCommentSchema),
});
export type RestVerdict = z.infer<typeof restVerdictSchema>;

/**
 * What `POST .../runs/<id>/artifacts` is sent: a link to what was made. Over https; over plain
 * http the console takes an address of its own alone, which a console on one machine is served
 * at (`http://127.0.0.1:11199`), and refuses any other, so the schema lets both schemes through
 * and the console says which.
 */
export const restArtifactInputSchema = z.object({
  url: link(/^https?$/),
  label: z.optional(line(MAX_LINK_LABEL_LENGTH)),
});
export type RestArtifactInput = z.infer<typeof restArtifactInputSchema>;

/** A media type as a client says one: `type/subtype`, lowercase, without parameters. */
const mediaType = z
  .string()
  .check(
    z.trim(),
    z.toLowerCase(),
    z.maxLength(120),
    z.regex(/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/, "must be a media type"),
  );

/**
 * What `POST .../runs/<id>/files` is sent beside the bytes, as the parts of a form: the
 * file's name and media type come with the `file` part, the `label` is a part of its own.
 */
export const restFileInputSchema = z.object({
  name: plainLine(MAX_FILE_NAME_LENGTH).check(
    z.refine(
      (value) => !/[\\/]/.test(value) && value !== "." && value !== "..",
      "must be a file name, not a path",
    ),
  ),
  contentType: z.optional(mediaType),
  label: z.optional(line(MAX_LINK_LABEL_LENGTH)),
});
export type RestFileInput = z.infer<typeof restFileInputSchema>;

/** What `POST .../runs/<id>/end` is sent: how the run ended, and what was done and left. */
export const restRunEndInputSchema = z.object({
  status: z.enum(RUN_ENDINGS),
  summary: z.optional(summary),
});
export type RestRunEndInput = z.infer<typeof restRunEndInputSchema>;

// The plugins' routes (docs/specs/plugins/rest-and-command.md, "REST"), beside the board's.
export * from "./agent-hosting.js";
export * from "./agent-settings.js";
export * from "./plugin/rest-schemas.js";
