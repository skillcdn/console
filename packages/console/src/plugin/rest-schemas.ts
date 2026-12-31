// The REST shapes of the plugins' routes (docs/specs/plugins/rest-and-command.md, "REST"): what the
// console answers about its plugins and what an administrator sends to enable, configure and grant.
// In the mini build of zod, as every REST schema is, and part of the snapshot the contract is held
// to (ADR-0043). What a plugin's own command or query carries is the plugin's, and not here.
import * as z from "zod/mini";
import { isIconName } from "../icons/index.js";
import {
  MAX_PROJECT_DESCRIPTION_LENGTH,
  MAX_PROJECT_KEY_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_TEAM_KEY_LENGTH,
} from "../limits.js";
import { takenText } from "../text.js";
import { COLOR_NAMES, PLUGIN_STATES } from "../vocabulary.js";
import { ARG_TYPES } from "./args.js";
import {
  MAX_NOTICE_ITEM_LENGTH,
  MAX_NOTICE_OCCASION_LENGTH,
  MAX_PLUGIN_ARGV_WORD_LENGTH,
  MAX_PLUGIN_ARGV_WORDS,
  MAX_PLUGIN_COMMAND_FILES,
} from "./limits.js";
import {
  PLUGIN_BOARD_NEEDS,
  PLUGIN_KEY_PATTERN,
  PLUGIN_PAGE_LEVELS,
  PLUGIN_SETTING_TYPES,
  PLUGIN_WIDGET_PLACES,
  PLUGIN_WIDGET_SIZE_NAMES,
  PLUGIN_WIDGET_SIZES,
  SETTING_KEY_PATTERN,
} from "./manifest.js";

/** How long a secret an administrator sets for a plugin may be. */
export const MAX_PLUGIN_SECRET_LENGTH = 4096;
/** How many grants one plugin holds. */
export const MAX_PLUGIN_GRANTS = 1000;

const uuid = z.uuid();
const instant = z.iso.datetime();
const pluginKey = z.string().check(z.regex(PLUGIN_KEY_PATTERN));
const settingKey = z.string().check(z.regex(SETTING_KEY_PATTERN));
const projectKey = z.string().check(z.minLength(1), z.maxLength(MAX_PROJECT_KEY_LENGTH));
/** A text per language, as the manifest has it. */
const localized = z.record(z.string(), z.string());

/** An argument of a command or a query, as the console describes it for help and forms. */
export const restPluginArgSchema: z.ZodMiniType<RestPluginArg> = z.object({
  type: z.enum(ARG_TYPES),
  about: z.optional(z.string()),
  optional: z.boolean(),
  positional: z.boolean(),
  secret: z.optional(z.boolean()),
  max: z.optional(z.number()),
  min: z.optional(z.number()),
  integer: z.optional(z.boolean()),
  options: z.optional(z.array(z.string())),
  collection: z.optional(z.string()),
  anyone: z.optional(z.boolean()),
  get of() {
    return z.optional(restPluginArgSchema);
  },
});
export interface RestPluginArg {
  readonly type: (typeof ARG_TYPES)[number];
  readonly about?: string | undefined;
  readonly optional: boolean;
  readonly positional: boolean;
  readonly secret?: boolean | undefined;
  readonly max?: number | undefined;
  readonly min?: number | undefined;
  readonly integer?: boolean | undefined;
  readonly options?: readonly string[] | undefined;
  readonly collection?: string | undefined;
  /** A person who may be anyone of the workspace, for whoever holds a role the operation names (ADR-0185). */
  readonly anyone?: boolean | undefined;
  readonly of?: RestPluginArg | undefined;
}

/** A command or a query of a plugin, as `GET /api/v1/plugins/<key>` lists them. */
export const restPluginOperationSchema = z.object({
  name: z.string(),
  kind: z.enum(["command", "query"]),
  about: z.string(),
  args: z.record(z.string(), restPluginArgSchema),
  /** The roles that may run it, or `null` for every member. */
  roles: z.nullable(z.array(z.string())),
});
export type RestPluginOperation = z.infer<typeof restPluginOperationSchema>;

export const restPluginPageSchema = z.object({
  key: z.string(),
  name: localized,
  level: z.enum(PLUGIN_PAGE_LEVELS),
  wide: z.boolean(),
});
export type RestPluginPage = z.infer<typeof restPluginPageSchema>;

export const restPluginWidgetSchema = z.object({
  key: z.string(),
  name: localized,
  place: z.enum(PLUGIN_WIDGET_PLACES),
  /**
   * One of the sizes from before the family (ADR-0054), nearest to the one it starts at. Read by
   * nothing here: a page of 0.7 left open in a browser while its console moves to 0.8 refuses a
   * list without it. Once the console no longer moves up from 0.7, it goes.
   */
  size: z.optional(z.enum(PLUGIN_WIDGET_SIZES)),
  /** The sizes the widget comes in (ADR-0059) and the one it starts at. */
  sizes: z.array(z.enum(PLUGIN_WIDGET_SIZE_NAMES)),
  defaultSize: z.enum(PLUGIN_WIDGET_SIZE_NAMES),
});
export type RestPluginWidget = z.infer<typeof restPluginWidgetSchema>;

/**
 * A notice of a plugin that stands for the asker (ADR-0337): what it says, the values the plugin
 * gave in it, what it is to them (`tone`, read as a word, since a later console may add one), the
 * word on its button and the icon beside it, each `null` for the console's own, and where it is
 * seen to, by the ways the asker may use alone, neither where it is only read. A notice about
 * several things stands once for each, the one shown last first.
 */
export const restPluginNoticeSchema = z.object({
  key: z.string(),
  /** Which of several things it is about, by the plugin's own id, empty where it is about one at a time: named again to close it. */
  item: z.string(),
  /** What it is about this time, the plugin's own word for it, empty where it said none: named again to close it. */
  occasion: z.string(),
  tone: z.string(),
  name: localized,
  description: localized,
  action: z.nullable(localized),
  glyph: z.nullable(z.string()),
  /** The path of a picture the plugin ships, shown in the icon's place, or `null`. */
  image: z.nullable(z.string()),
  /** The plugin's page of the workspace a person sees to it on, or `null`. */
  page: z.nullable(z.string()),
  /** The plugin's command an agent account sees to it with, or `null`. */
  command: z.nullable(z.string()),
});
export type RestPluginNotice = z.infer<typeof restPluginNoticeSchema>;

/**
 * What `POST /api/v1/plugins/<key>/notices/<notice>/close` is sent: the item and the occasion of
 * the notice the member was shown, so that one that came beside it, or in its place, meanwhile is
 * not closed unseen.
 */
export const restPluginNoticeCloseInputSchema = z.object({
  item: z.string().check(z.maxLength(MAX_NOTICE_ITEM_LENGTH)),
  occasion: z.string().check(z.maxLength(MAX_NOTICE_OCCASION_LENGTH)),
});
export type RestPluginNoticeCloseInput = z.infer<typeof restPluginNoticeCloseInputSchema>;

/**
 * Why a plugin does not run, or what is wrong in one that runs, as a page says it in its own
 * language. Read as a word, so that a reason a newer console adds is read too:
 * - `console`: this version takes the consoles of `range`, and this one is `version`;
 * - `plugin_api`: it was written against a plugin API this console does not serve;
 * - `package`: something in its package is wrong;
 * - `not_installed`: its package is not there;
 * - `same_key`: the package named `other` has its key as well;
 * - `requires_missing`, `requires_failed`: `other`, a plugin it needs, is not installed, or failed;
 * - `load`: its module did not load; `load_time`: not in time; `load_memory`: it held more than it may;
 * - `host`: the console could not start it just now, and tries again by itself;
 * - `schema`: its place in the database could not be made ready; `schema_waits`: it waits for another
 *   run that does that, and the console tries again by itself;
 * - `consent`: its new version asks for `capabilities` nobody consented to yet;
 * - `records_behind`: its records were not brought to this version;
 * - `job_failing`: its job `job` has failed run after run since `since`.
 *
 * Why the last two came to be is an event of the plugin's; `project` names the project whose
 * members read it, for a reader who is none of them.
 */
export const restPluginReasonSchema = z.object({
  why: z.string(),
  range: z.optional(z.string()),
  version: z.optional(z.string()),
  other: z.optional(z.string()),
  capabilities: z.optional(z.array(z.string())),
  job: z.optional(z.string()),
  since: z.optional(instant),
  project: z.optional(z.string()),
  /** What the plugin's own code said, as it said it. */
  said: z.optional(z.string()),
  /** What the console or its database has to say of it beyond the reason, in English. */
  detail: z.optional(z.string()),
});
export type RestPluginReason = z.infer<typeof restPluginReasonSchema>;

/** A plugin as a member may know of it: what it is, how it stands, and what the member may do with it. */
export const restPluginSchema = z.object({
  key: z.string(),
  name: localized,
  description: localized,
  /** The sentence agents read with the rules, or `null` for the description. */
  agentNote: z.nullable(localized),
  version: z.string(),
  /**
   * The consoles the plugin declares it runs on, a semver range of the console's version, or
   * `null` where the manifest names none; a console outside it fails the plugin with the reason
   * in `problems`.
   */
  console: z.nullable(z.string()),
  state: z.enum(PLUGIN_STATES),
  /** Why the plugin does not run, or what is wrong in one that runs, in English; empty otherwise. */
  problems: z.array(z.string()),
  /** The same in the same order, each by its reason; left out by a console of before them. */
  reasons: z.optional(z.array(restPluginReasonSchema)),
  /** The asker's roles in the plugin; every role for an administrator. */
  roles: z.array(z.string()),
  /** The roles the plugin declares, by key, with their names. */
  declaredRoles: z.array(
    z.object({
      key: z.string(),
      name: localized,
      description: localized,
      /** What the role follows, held with no grant: `reports`, whoever manages someone (ADR-0068). */
      follows: z.nullable(z.literal("reports")),
    }),
  ),
  /** The role every member holds without a grant, or `null` where the manifest names none. */
  defaultRole: z.nullable(z.string()),
  menu: z.nullable(z.object({ group: z.string(), order: z.int(), name: z.nullable(localized) })),
  /** The pages and widgets the asker may see. */
  pages: z.array(restPluginPageSchema),
  widgets: z.array(restPluginWidgetSchema),
  /** The notices that stand for the asker; left out by a console of before them. */
  notices: z.optional(z.array(restPluginNoticeSchema)),
  /** The board project, or `null` for none. */
  board: z.nullable(z.object({ key: z.string(), name: z.string() })),
  boardNeeds: z.enum(PLUGIN_BOARD_NEEDS),
  /** What the plugin asks, and what was consented to; `consent` is `null` to a member. */
  capabilities: z.array(z.string()),
  /** What it can go without (ADR-0060), an administrator's to turn on. */
  optionalCapabilities: z.array(z.string()),
  consent: z.nullable(z.array(z.string())),
  /** The projects the plugin is on: all, their keys, or `null` to a member. */
  projects: z.nullable(z.union([z.literal("all"), z.array(z.string())])),
  requires: z.record(z.string(), z.string()),
  dataVersion: z.int(),
  /** When it was enabled, by the state kept for every process of the console; `null` where there is nothing to disable. */
  enabledAt: z.nullable(instant),
});
export type RestPlugin = z.infer<typeof restPluginSchema>;

export const restPluginsSchema = z.object({
  items: z.array(restPluginSchema),
  /** Whether this deployment can give a plugin a schema of its own (`storage:sql`). */
  sql: z.boolean(),
});
export type RestPlugins = z.infer<typeof restPluginsSchema>;

/** The value of a keyed secret under one key (ADR-0111), as the pages show it: never the value. */
export const restPluginSecretKeySchema = z.object({
  key: z.string(),
  setAt: instant,
  /** When it expires, or `null`. */
  expiresAt: z.nullable(instant),
  /** `administrator`, or the host of the answer it was sealed from. */
  source: z.string(),
});
export type RestPluginSecretKey = z.infer<typeof restPluginSecretKeySchema>;

/** A setting as the pages draw its form: the manifest's declaration, and whether and what it holds. */
export const restPluginSettingSchema = z.object({
  key: z.string(),
  type: z.enum(PLUGIN_SETTING_TYPES),
  name: localized,
  description: z.nullable(localized),
  required: z.boolean(),
  default: z.nullable(z.unknown()),
  min: z.nullable(z.number()),
  max: z.nullable(z.number()),
  options: z.nullable(z.array(z.object({ value: z.string(), name: localized }))),
  of: z.nullable(z.string()),
  /** The group the setting is shown under, or `null` for above every group. */
  group: z.nullable(z.string()),
  /** Whether a value is set; a secret's value is never here. */
  set: z.boolean(),
  value: z.nullable(z.unknown()),
  /** When a secret was set, or `null`. */
  setAt: z.nullable(instant),
  /** When a secret expires, or `null` (ADR-0070). */
  expiresAt: z.nullable(instant),
  /** `administrator` for a secret an administrator set, the host of the answer it was sealed from otherwise, `null` while unset. */
  source: z.nullable(z.string()),
  /** The hosts a secret is pinned to, or `null` for any the plugin reaches. */
  hosts: z.nullable(z.array(z.string())),
  /** `verify` for a secret that verifies and signs nothing, or `null`. */
  use: z.nullable(z.literal("verify")),
  /** For a secret that keeps a value per key (ADR-0111), how many keys it may keep; `null` otherwise. */
  keyed: z.nullable(z.object({ max: z.int() })),
  /**
   * For a keyed secret, the keys it keeps a value under, each with when and from where it was set
   * and when it expires, never the value; `null` otherwise.
   */
  keys: z.nullable(z.array(restPluginSecretKeySchema)),
});
export type RestPluginSetting = z.infer<typeof restPluginSettingSchema>;

/** A grant of a role: to a person, to the members of a project, or to everyone. */
export const restPluginGrantSchema = z.object({
  id: uuid,
  role: z.string(),
  person: z.nullable(
    z.object({
      id: uuid,
      login: z.string(),
      name: z.nullable(z.string()),
      /** An agent account's handle; `null` for a person, and left out by a console of before. */
      handle: z.optional(z.nullable(z.string())),
    }),
  ),
  project: z.nullable(z.object({ key: z.string(), name: z.string() })),
  everyone: z.boolean(),
  /** The plugin the role went to (ADR-0072), by key, or `null`. */
  plugin: z.nullable(z.string()),
  /** The team the role went to (ADR-0073), whose members hold it, or `null`. */
  team: z.nullable(z.object({ key: z.string(), name: z.string() })),
  createdAt: instant,
});
export type RestPluginGrant = z.infer<typeof restPluginGrantSchema>;

export const restPluginGrantsSchema = z.object({ items: z.array(restPluginGrantSchema) });
export type RestPluginGrants = z.infer<typeof restPluginGrantsSchema>;

/**
 * A job of a plugin as its scheduler keeps it (ADR-0128): how often it runs, how its last run
 * went, when it runs next, and since when it has failed where it failed run after run.
 */
export const restPluginJobSchema = z.object({
  name: z.string(),
  /** How often it runs, an ISO 8601 duration. */
  every: z.string(),
  /** The time of day it runs at, `HH:MM` in the workspace's time zone, or `null`. */
  at: z.nullable(z.string()),
  /** When it last ran, or `null` before its first run. */
  lastRunAt: z.nullable(instant),
  /** How its last run went, or `null` before its first run. */
  lastOutcome: z.nullable(z.enum(["ok", "failed"])),
  /** When it runs next; `null` where the plugin is not enabled with its `jobs` capability, or the scheduler has not seen the job yet. */
  nextAt: z.nullable(instant),
  /** Its first failure since it last went well, or `null` while it goes well: a job that failed twice running is among the plugin's `problems`. */
  failedSince: z.nullable(instant),
});
export type RestPluginJob = z.infer<typeof restPluginJobSchema>;

/** One plugin whole, for `GET /api/v1/plugins/<key>`: the listing's fields, and what agents and administrators need. */
export const restPluginDetailSchema = z.extend(restPluginSchema, {
  operations: z.array(restPluginOperationSchema),
  /** Where the plugin's skills are read, or `null` for none. */
  skills: z.nullable(z.string()),
  /**
   * The board project the manifest proposes, for an administrator who makes it; `null` where it
   * proposes none. `color` and `glyph` are its mark (ADR-0155), each `null` for none, the icon
   * one of this console's pack.
   */
  boardDefaults: z.nullable(
    z.object({
      key: z.string(),
      name: localized,
      description: localized,
      color: z.nullable(z.enum(COLOR_NAMES)),
      glyph: z.nullable(z.string()),
    }),
  ),
  settings: z.array(restPluginSettingSchema),
  /** The groups the settings form is divided into, in the manifest's order. */
  settingGroups: z.array(
    z.object({ key: z.string(), name: localized, description: z.nullable(localized) }),
  ),
  /** The grants, to an administrator; `null` to a member. */
  grants: z.nullable(z.array(restPluginGrantSchema)),
  /** The plugin's own events are at this path. */
  events: z.string(),
  /**
   * Whether the plugin reads a time of day (a job at a time, a `time` setting) while the
   * workspace has no time zone, so that its times run on UTC with nobody having said so: the
   * pages and the command tell an administrator to set one.
   */
  needsTimeZone: z.boolean(),
  /** The collections the plugin keeps for a while only, each with its days, so that an administrator reads what it forgets. */
  keeps: z.array(z.object({ collection: z.string(), days: z.int() })),
  /**
   * What the manifest asks of other plugins (ADR-0072): a role of a plugin, why, and how it
   * stands: granted, not yet, or the plugin is not enabled. To an administrator alone; left out
   * for anyone else.
   */
  asks: z.optional(
    z.array(
      z.object({
        plugin: z.string(),
        role: z.string(),
        why: localized,
        state: z.enum(["granted", "ungranted", "unavailable"]),
      }),
    ),
  ),
  /** The jobs the plugin's module declares, each as its scheduler keeps it (ADR-0128). */
  jobs: z.array(restPluginJobSchema),
});
export type RestPluginDetail = z.infer<typeof restPluginDetailSchema>;

/** What `POST /api/v1/plugins/<key>/enable` is sent. */
export const restPluginEnableInputSchema = z.object({
  /** Every capability the manifest requires, named again, and the optional ones to turn on: consent. */
  consent: z.array(z.string().check(z.maxLength(300))).check(z.maxLength(50)),
  /** The board project: one to make, one that exists, or none. */
  board: z.nullable(
    z.union([
      z.object({
        create: z.object({
          key: z.string().check(z.minLength(1), z.maxLength(MAX_PROJECT_KEY_LENGTH)),
          name: z
            .string()
            .check(
              z.minLength(1),
              z.maxLength(MAX_PROJECT_NAME_LENGTH),
              z.superRefine(takenText("line")),
            ),
          description: z
            .string()
            .check(z.maxLength(MAX_PROJECT_DESCRIPTION_LENGTH), z.superRefine(takenText("text"))),
          /** The project's mark (ADR-0155): left out or `null`, a colour from its key and its symbol. */
          color: z.optional(z.nullable(z.enum(COLOR_NAMES))),
          glyph: z.optional(
            z.nullable(
              z
                .string()
                .check(
                  z.refine((value) => isIconName(value), "must be the name of an icon of the pack"),
                ),
            ),
          ),
        }),
      }),
      z.object({ project: projectKey }),
    ]),
  ),
  /** The projects the plugin is on. */
  projects: z.union([z.literal("all"), z.array(projectKey).check(z.maxLength(500))]),
  /** The settings' values, without secrets. */
  settings: z.optional(z.record(settingKey, z.unknown())),
});
export type RestPluginEnableInput = z.infer<typeof restPluginEnableInputSchema>;

/** What `PATCH /api/v1/plugins/<key>/settings` is sent: the values that change; `null` clears one. */
export const restPluginSettingsPatchSchema = z.object({
  values: z.record(settingKey, z.unknown()),
});
export type RestPluginSettingsPatch = z.infer<typeof restPluginSettingsPatchSchema>;

/**
 * What `PATCH /api/v1/plugins/<key>/consent` is sent: `consent`, all the plugin holds from now
 * on, those it requires named again; or `optional`, those of the optional ones that change, each
 * `true` to be held and `false` to be held no more, laid on what the plugin holds as it is
 * written, so that of two administrators at it neither takes back what the other did.
 */
export const restPluginConsentPatchSchema = z
  .object({
    consent: z.optional(z.array(z.string().check(z.maxLength(300))).check(z.maxLength(50))),
    optional: z.optional(
      z
        .record(z.string().check(z.maxLength(300)), z.boolean())
        .check(z.refine((named) => Object.keys(named).length <= 50, "names too many capabilities")),
    ),
  })
  .check(
    z.refine(
      (patch) => (patch.consent === undefined) !== (patch.optional === undefined),
      "must name either all the plugin holds or the optional ones that change",
    ),
  );
export type RestPluginConsentPatch = z.infer<typeof restPluginConsentPatchSchema>;

/** What `PUT /api/v1/plugins/<key>/secrets/<name>` is sent. */
export const restPluginSecretInputSchema = z.object({
  value: z.string().check(z.minLength(1), z.maxLength(MAX_PLUGIN_SECRET_LENGTH)),
});
export type RestPluginSecretInput = z.infer<typeof restPluginSecretInputSchema>;

/** What `POST /api/v1/plugins/<key>/grants` is sent: a role, and exactly one of whom. */
export const restPluginGrantInputSchema = z
  .object({
    role: pluginKey,
    person: z.optional(uuid),
    project: z.optional(projectKey),
    /** A plugin, by key, to hold the role as itself (ADR-0072). */
    plugin: z.optional(pluginKey),
    /** A team, by its key (ADR-0074), whose members hold the role (ADR-0073). */
    team: z.optional(z.string().check(z.minLength(1), z.maxLength(MAX_TEAM_KEY_LENGTH))),
    everyone: z.optional(z.literal(true)),
  })
  .check(
    z.refine(
      (input) =>
        [
          input.person !== undefined,
          input.project !== undefined,
          input.plugin !== undefined,
          input.team !== undefined,
          input.everyone === true,
        ].filter(Boolean).length === 1,
      "names a person, a project, a plugin, a team or everyone, one of the five",
    ),
  );
export type RestPluginGrantInput = z.infer<typeof restPluginGrantInputSchema>;

/** A file a person uploaded for a command (`POST .../files`): the handle a `file` argument takes, good for an hour. */
export const restPluginFileHandleSchema = z.object({
  handle: z.string(),
  name: z.string(),
  type: z.string(),
  bytes: z.int(),
});
export type RestPluginFileHandle = z.infer<typeof restPluginFileHandleSchema>;

/** A handle as a command line names one: what `POST .../files` answered. */
const handle = z.string().check(z.minLength(1), z.maxLength(254));

/**
 * What `POST /api/v1/plugins/<key>/invoke` is sent: the words as typed, the command's or the
 * query's name first, the handles of the files uploaded for it, the project the call is on, and
 * the run it is for where the caller has several open.
 */
export const restPluginInvokeInputSchema = z.object({
  argv: z
    .array(z.string().check(z.maxLength(MAX_PLUGIN_ARGV_WORD_LENGTH)))
    .check(z.minLength(1), z.maxLength(MAX_PLUGIN_ARGV_WORDS)),
  files: z.optional(z.array(handle).check(z.maxLength(MAX_PLUGIN_COMMAND_FILES))),
  project: z.optional(projectKey),
  run: z.optional(uuid),
});
export type RestPluginInvokeInput = z.infer<typeof restPluginInvokeInputSchema>;

/** What `POST /api/v1/plugins/<key>/commands/<name>` is sent: the arguments as JSON, by name. */
export const restPluginCommandInputSchema = z.object({
  args: z.record(z.string(), z.unknown()),
  project: z.optional(projectKey),
  run: z.optional(uuid),
});
export type RestPluginCommandInput = z.infer<typeof restPluginCommandInputSchema>;

/**
 * What a command or a query answered: `text` is what the command prints, `data` what `--json`
 * prints (a query's whole answer), `waiting` the id of a decision the caller now waits for.
 */
export const restPluginInvocationSchema = z.object({
  kind: z.enum(["command", "query"]),
  text: z.string(),
  data: z.unknown(),
  waiting: z.nullable(z.string()),
  /**
   * The key of the project the decision in `waiting` waits in, the one it was raised in, where
   * the caller reaches it, else `null`; with nothing waiting, the plugin's board project's, or
   * `null`.
   */
  project: z.nullable(z.string()),
});
export type RestPluginInvocation = z.infer<typeof restPluginInvocationSchema>;

/** A record of a plugin's collection, as `GET .../records/<collection>` lists them. */
export const restPluginRecordSchema = z.object({
  id: uuid,
  collection: z.string(),
  /** The id of the project the record is linked to, or `null`. */
  project: z.nullable(z.string()),
  /** The id of the person the record is about, where the collection has an owner. */
  owner: z.nullable(z.string()),
  data: z.record(z.string(), z.unknown()),
  version: z.int(),
  createdAt: instant,
  updatedAt: instant,
  createdBy: z.nullable(z.string()),
  updatedBy: z.nullable(z.string()),
  archivedAt: z.nullable(instant),
});
export type RestPluginRecord = z.infer<typeof restPluginRecordSchema>;

/** A page of records, and the cursor `after` continues with, or `null` on the last. */
export const restPluginRecordPageSchema = z.object({
  items: z.array(restPluginRecordSchema),
  after: z.nullable(z.string()),
});
export type RestPluginRecordPage = z.infer<typeof restPluginRecordPageSchema>;

/** One version of a record, as it was. */
export const restPluginRecordVersionSchema = z.object({
  version: z.int(),
  data: z.record(z.string(), z.unknown()),
  at: instant,
  by: z.nullable(z.string()),
});
export type RestPluginRecordVersion = z.infer<typeof restPluginRecordVersionSchema>;

/** What `GET .../records/<collection>/<id>[?version=]` answers: the record, or one version of it. */
export const restPluginRecordReadSchema = z.union([
  restPluginRecordSchema,
  restPluginRecordVersionSchema,
]);
export type RestPluginRecordRead = z.infer<typeof restPluginRecordReadSchema>;

export const restPluginRecordVersionsSchema = z.object({
  items: z.array(restPluginRecordVersionSchema),
});
export type RestPluginRecordVersions = z.infer<typeof restPluginRecordVersionsSchema>;

/** An event a plugin emitted (`ctx.events.emit`), as `GET .../plugin-events?after=` lists them for its frames: its number in the stream, its kind, its data, when. */
export const restPluginEventSchema = z.object({
  id: z.int(),
  kind: z.string(),
  data: z.unknown(),
  at: instant,
});
export type RestPluginEvent = z.infer<typeof restPluginEventSchema>;

export const restPluginEventsSchema = z.object({
  items: z.array(restPluginEventSchema),
  more: z.boolean(),
  /**
   * The number of the plugin's newest event, 0 where it has none: where the stream stands, for
   * a frame that reads it from now.
   */
  newest: z.int().check(z.nonnegative()),
  /** The plugin emitted more than is said here, which this process of the console cannot tell yet (ADR-0125): its reader asks again a few seconds later. */
  behind: z.optional(z.boolean()),
});
export type RestPluginEvents = z.infer<typeof restPluginEventsSchema>;

/** What `POST /api/v1/plugins/<key>/purge` is sent: the key again. */
export const restPluginPurgeInputSchema = z.object({ confirm: pluginKey });
export type RestPluginPurgeInput = z.infer<typeof restPluginPurgeInputSchema>;
