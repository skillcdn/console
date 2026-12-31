// The plugins of a console (docs/specs/plugins.md): what is installed, what an administrator
// enabled and consented to, what each person may do with each, and the one way plugin code is
// called and answered. The registry holds the host, decides every call on `ctx` by the
// capabilities consented to and the caller's roles, and leaves the record: an event for every
// administrative act and every command, a log line for the rest.
import { createHmac, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import {
  COLOR_NAMES,
  CONSOLE_LANGUAGES,
  type ColorName,
  isIconName,
  LIST_LIMIT,
  type PluginState,
  pluginPath,
  type RestAvatarParts,
  type RestPlugin,
  type RestPluginConsentPatch,
  type RestPluginDetail,
  type RestPluginEnableInput,
  type RestPluginGrant,
  type RestPluginJob,
  type RestPluginNotice,
  type RestPluginOperation,
  type RestPluginSetting,
  type RestPlugins,
  type RestRulesPlugin,
  takenTrimmed,
  textProblem,
  textProblemWords,
  withoutForbiddenCodePoints,
  withoutRepeatedJoiners,
} from "@skillcdn/console/api";
import {
  type ArgDescription,
  argsFault,
  type CollectionDescription,
  capabilitiesAsked,
  type EndpointRequest,
  type EndpointResponse,
  isCalendarDay,
  isPluginSecretKey,
  type LinkTarget,
  legacyWidgetSize,
  MAX_NOTICE_ITEM_LENGTH,
  MAX_NOTICE_OCCASION_LENGTH,
  MAX_NOTICE_PEOPLE,
  MAX_NOTICE_VALUES,
  MAX_PLUGIN_EVENT_BYTES,
  noticeTextWith,
  noticeValueOf,
  noticeValuesIn,
  PLUGIN_COMMAND_MS,
  PLUGIN_ENDPOINT_MS,
  PLUGIN_HOOK_MS,
  PLUGIN_JOB_MS,
  PLUGIN_KEY_PATTERN,
  PLUGIN_LIFECYCLE_MS,
  PLUGIN_QUERY_MS,
  PLUGIN_WEBHOOKS_PER_MINUTE,
  type PluginCaller,
  type PluginDescription,
  type PluginFetchInit,
  type PluginFileHandle,
  type PluginHookEvent,
  type PluginInfo,
  type PluginManifest,
  type PluginNotice,
  type PluginRecord,
  PluginRefusal,
  type PluginSetting,
  parseArgv,
  type RecordAggregation,
  type RecordPage,
  type RecordQuery,
  type RecordVersion,
  satisfiesRange,
  TIME_OF_DAY,
  widgetSizesOf,
  withinConsent,
} from "@skillcdn/console/plugin";
import { sql } from "drizzle-orm";
import * as z from "zod";
import { configuresPlugins, personVisibleTo } from "../auth/policy.js";
import type { Secrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import { keptAsJson, NOT_KEPT_AS_JSON } from "../db/kept-as-json.js";
import { findDecisionReachable } from "../db/queries/decisions.js";
import { highestCommitted, settledEnd, settledEndOrRefused } from "../db/queries/event-order.js";
import { type Actor, type EventRecord, listEventsOfPlugin } from "../db/queries/events.js";
import { lookAtPlugins } from "../db/queries/own-notices.js";
import {
  findPerson,
  hasActiveReports,
  languageOf,
  listPeople,
  type PersonRecord,
  peopleWithReports,
} from "../db/queries/people.js";
import {
  beginCursor,
  emitPluginEvent,
  emittedBeyond,
  listPluginEventsOf,
  newestPluginEventOf,
  type PluginJobRecord,
  purgePluginStreams,
  readAllJobs,
  readCursor,
  readJobs,
} from "../db/queries/plugin-board.js";
import {
  activeMembers,
  clearNoticeForAll,
  forgetOld,
  type ItemsForAll,
  isPast,
  itemsOf,
  itemsToTell,
  NO_ITEM,
  NO_OCCASION,
  type NoticeRef,
  type NoticeSaid,
  noticesOfMember,
  noticesShownByName,
  saysTheSame,
  settleNotice,
  showNoticeTo,
  showNoticeToAll,
  standingItems,
  takeNoticeBack,
  tellingsOfNotice,
  tellOfNotice,
  unsettleNotice,
} from "../db/queries/plugin-notices.js";
import {
  addGrant,
  disableInstall,
  enableInstall,
  findInstall,
  findProjectBrief,
  grantedRoles,
  grantsHeldByPlugin,
  holdForConsent,
  listGrants,
  listInstalls,
  listKeyedSecrets,
  listSecrets,
  moveSecretUnderKey,
  type PluginGrantRecord,
  type PluginInstallRecord,
  type PluginSecretSummary,
  peopleGranted,
  purgeInstall,
  readKeyedSecret,
  readSecret,
  recordPluginCommand,
  recordPluginFailure,
  recordPluginRecovery,
  removeGrant,
  removeKeyedSecret,
  removeSecret,
  rolesGrantedApart,
  rolesGrantedByPerson,
  rolesGrantedToPlugin,
  setKeyedSecret,
  setSecret,
  settingsWith,
  updateInstallConsent,
  updateInstallSettings,
} from "../db/queries/plugins.js";
import {
  createProject,
  findProjectFor,
  type ProjectView,
  seesProject,
} from "../db/queries/projects.js";
import { listRuns } from "../db/queries/runs.js";
import { findTeam } from "../db/queries/teams.js";
import { roomForPlugin } from "../db/queries/usage.js";
import { readWorkspaceSettings, type WorkspaceRecord } from "../db/queries/workspaces.js";
import { ProjectArchivedError } from "../errors.js";
import type { Problem } from "../http/problem.js";
import type { Logger } from "../logger.js";
import { type PluginKept, SETTLES_MS } from "../own-notices.js";
import type { BlobStore } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";
import type { Previews } from "../previews/previews.js";
import { PluginBoard } from "./board.js";
import { FAILED_FOR_MS, hostPluginOf } from "./catalogue.js";
import { type Discovery, type InstalledPlugin, unreadOf } from "./discovery.js";
import type { DispatchTarget } from "./dispatcher.js";
import { type EndedDuring, endInWords, type PluginEnd, type Running, refusalOf } from "./ended.js";
import { carriesConsoleCredential } from "./endpoint-headers.js";
import { type FrameHolds, frameHoldsOf } from "./frame-holds.js";
import type { ContextCall, PluginHost } from "./host.js";
import { HOST_PLACE_WAIT_MS } from "./host-room.js";
import {
  isForMember,
  NOTICE_EVENTS_A_PASS,
  NOTICE_TOLD_AT_ONCE,
  type NoticeMember,
  waysOf,
} from "./notices.js";
import { type OpenedSecret, Outbound } from "./outbound.js";
import { saidFromThere } from "./paths.js";
import {
  loadProblems,
  PACKAGE_GONE,
  type PluginProblem,
  packageProblem,
  problemTold,
  schemaProblem,
} from "./problems.js";
import {
  type CallKind,
  type CallResult,
  measure,
  type PluginCall,
  UNAVAILABLE,
} from "./protocol.js";
import { createRateLimiter, type RateLimiter } from "./rate.js";
import type { RecordScope, RecordStore, Visibility, Writer } from "./records.js";
import { type SweepTarget, sweepCollections } from "./retention.js";
import { mayUse, namesAnyone, rolesHeld } from "./roles.js";
import { failsRepeatedly, type JobTarget } from "./scheduler.js";
import { MigrationsWaitRefusal, type PluginSqlService } from "./sql.js";
import { Told } from "./told.js";
import { runPluginUpgrades, type UpgradeOutcome } from "./upgrades.js";

/** How often a process tries again the plugins whose migrations another run's lock kept from it. */
const SCHEMA_RETRY_MS = 30_000;
/** How often a process looks for hosts of plugins that are off, whoever turned them off. */
const OFF_LOOK_MS = 10_000;
/** How long a job of a plugin fails before the administrators are told: the next run of one that runs often may go well. */
const JOB_SETTLES_MS = 3_600_000;

/** The kinds of a call that has somebody here who says why its plugin was ended, or tells it on. */
const SAID_BY_ITSELF: ReadonlySet<CallKind> = new Set([
  "hook",
  "job",
  "upgrade",
  "enable",
  "disable",
]);

/** A plugin as the registry knows it at runtime: the package read, and the module loaded or not. */
interface Entry {
  readonly key: string;
  readonly packageName: string;
  readonly version: string;
  readonly dir: string | undefined;
  readonly manifest: PluginManifest | undefined;
  description: PluginDescription | undefined;
  /** Why the plugin cannot run, or not as it says: the package did not read, or its two halves differ. */
  problems: PluginProblem[];
  /** Why the module did not load, and when it is asked for again; nothing once it did. */
  notLoaded?:
    | {
        readonly said: readonly PluginProblem[];
        readonly againAt: number;
        readonly since: Date;
      }
    | undefined;
  /** The attempt under way for a module that did not load, which all who ask meanwhile wait for. */
  loading?: Promise<void> | undefined;
  /** Whether the log says that the hooks and jobs of a module that did not load wait. */
  waitingSaid?: boolean | undefined;
  /**
   * Why its schema is not what it must be, until provisioning goes through; `waits` where only
   * the migrations' lock was in the way, and the process tries again by itself.
   */
  schemaProblem?: { readonly said: PluginProblem; readonly waits: boolean } | undefined;
}

/** Why a plugin that is not enabled answers nothing: one that waits for consent says so, for that is what mends it. */
const notEnabled = (
  install: PluginInstallRecord | undefined,
  named = "the plugin",
): PluginRefusal =>
  install?.state === "needs_consent"
    ? new PluginRefusal(
        "plugin.needs_consent",
        `${named} asks for more than was consented to; an administrator enables it again, with consent`,
      )
    : new PluginRefusal("plugin.disabled", `${named} is not enabled`);

/** The capabilities the plugin's version here requires that its install was not consented to. */
const unconsentedOf = (
  manifest: PluginManifest | undefined,
  install: PluginInstallRecord,
): readonly string[] =>
  (manifest?.capabilities ?? []).filter((capability) => !install.consent.includes(capability));

const noticePeople = z.array(z.uuid()).max(MAX_NOTICE_PEOPLE).optional();
const noticeLine = (max: number) =>
  z.string().superRefine(takenTrimmed("line", max)).trim().min(1).max(max);
const noticeOccasion = noticeLine(MAX_NOTICE_OCCASION_LENGTH).optional();
/** It stands in the address of the notice's page, where a dot or two are no name. */
const noticeItem = noticeLine(MAX_NOTICE_ITEM_LENGTH)
  .refine((text) => text !== "." && text !== "..", "is no name in an address")
  .optional();
const noticeValue = z.string().transform(noticeValueOf);
/** Until when a notice stands, as the console keeps it: in UTC, and of a year its database reads too. */
const noticeUntil = z.iso
  .datetime({ offset: true })
  .transform((text) => new Date(text))
  .refine(
    (at) => at.getUTCFullYear() >= 1 && at.getUTCFullYear() <= 9999,
    "is of no year from 1 to 9999",
  )
  .transform((at) => at.toISOString())
  .optional();
/** What a plugin says as it shows a notice, and as it clears one (ADR-0337). */
const noticeShown = z.strictObject({
  item: noticeItem,
  people: noticePeople,
  occasion: noticeOccasion,
  values: z
    .record(z.string(), z.union([z.number(), noticeValue]))
    .refine((values) => Object.keys(values).length <= MAX_NOTICE_VALUES, "holds too many values")
    .optional(),
  until: noticeUntil,
});
const noticeCleared = z.strictObject({
  item: noticeItem,
  people: noticePeople,
  occasion: noticeOccasion,
});
type NoticeShown = z.infer<typeof noticeShown>;

/** A description of a notice with the values it was shown with, in each language. */
const describedWith = (
  description: PluginNotice["description"],
  values: NoticeSaid["values"],
): PluginNotice["description"] =>
  values === undefined
    ? description
    : Object.fromEntries(
        Object.entries(description).map(([language, text]) => [
          language,
          noticeTextWith(text, values),
        ]),
      );

/** What a notice says to everyone it is for, by the items it stands for: one the manifest has for those the plugin names never does. */
const saidToAll = (notice: PluginNotice, install: PluginInstallRecord): ItemsForAll =>
  notice.to === "named" ? new Map() : itemsOf(install.notices, notice.key);

/** Everything the registry has to say against a plugin, to anybody: the log alone says where things are. */
const problemsOf = (entry: Entry, { folders = [] }: Discovery): PluginProblem[] =>
  [
    ...entry.problems,
    ...(entry.notLoaded?.said ?? []),
    ...(entry.schemaProblem === undefined ? [] : [entry.schemaProblem.said]),
  ].map((problem) => problemTold(problem, (words) => saidFromThere(words, folders, entry)));

/** What there is of a plugin whose package this image does not carry: what its install says. */
const goneOf = ({ key, version }: PluginInstallRecord): Entry => ({
  key,
  packageName: key,
  version,
  dir: undefined,
  manifest: undefined,
  description: undefined,
  problems: [PACKAGE_GONE],
});

const inWords = (problems: readonly PluginProblem[]): string =>
  problems.map(({ words }) => words).join("; ");

/** What is said of a plugin whose version here asks for more than was consented to: it runs again once an administrator consents. */
function unconsented(
  manifest: PluginManifest | undefined,
  install: PluginInstallRecord | undefined,
): PluginProblem[] {
  const capabilities =
    install?.state === "needs_consent" ? [...unconsentedOf(manifest, install)] : [];
  return capabilities.length === 0
    ? []
    : [
        {
          words: `this version asks for more than was consented to (${capabilities.join(", ")}): an administrator enables it again, with consent`,
          reason: { why: "consent", capabilities },
        },
      ];
}

/** Refuses what would run a plugin's code in a workspace that is suspended (ADR-0361). */
export class PluginsSuspendedError extends Error {
  readonly code = "workspace.suspended";

  constructor() {
    super("This workspace is suspended: it can be read, and no plugin runs in it.");
    this.name = "PluginsSuspendedError";
  }
}

export interface PluginsOptions {
  readonly database: Database;
  readonly workspace: () => Promise<WorkspaceRecord>;
  /** The host plugin code runs in; none where the deployment has no plugins directory. */
  readonly host: PluginHost | undefined;
  /**
   * Whether the workspace is suspended (ADR-0361): the installs are read as they stand, with
   * nothing written of them, and what would run a plugin's code is refused.
   */
  readonly suspended?: boolean | undefined;
  readonly discovery: Discovery;
  /** The memory a plugin's thread may hold, in megabytes. */
  readonly memoryMb: number;
  /** Seals the secrets; none where the deployment keeps no secret, and then no plugin secret can be set. */
  readonly secrets: Secrets | undefined;
  readonly clock: Clock;
  readonly logger: Logger;
  /** Whether a plugin may have a schema of its own (`storage:sql`); not yet. */
  readonly sqlAvailable?: boolean | undefined;
  /** How many plugins the workspace has on at most (ADR-0365), read as one is turned on; unbounded where left out. */
  readonly pluginsAtMost?: (() => number) | undefined;
  /** Where the plugins' records live; none, and every record is unavailable, where left out. */
  readonly records?: RecordStore | undefined;
  /** Where the board's files are kept, for a plugin that reads a file put on a decision; none, and such a read is unavailable, where left out. */
  readonly blobs?: BlobStore | undefined;
  /** The previews of pictures (ADR-0287), for a plugin that reads a file's; none is drawn where left out. */
  readonly previews?: Previews | undefined;
  /** The schemas and roles plugins may have of their own (`storage:sql`); none where left out. */
  readonly sql?: PluginSqlService | undefined;
  /** How long plugin code gets, in milliseconds; the package's bounds when left out, shorter in tests. */
  readonly timeouts?:
    | {
        readonly command?: number;
        readonly query?: number;
        readonly endpoint?: number;
        readonly hook?: number;
        readonly job?: number;
        readonly lifecycle?: number;
      }
    | undefined;
  /** The plugins' outbound requests; one on the system's resolver and https when left out. */
  readonly outbound?: Outbound | undefined;
  /** The webhook requests one plugin takes a minute; the package's bound when left out, lower in tests. */
  readonly webhooksPerMinute?: number | undefined;
  /** How often the plugins whose migrations wait for another run's lock are tried again; half a minute unless a test says otherwise. */
  readonly schemaRetryMs?: number | undefined;
  /** How often a process looks for hosts of plugins that are off; `OFF_LOOK_MS` unless a test says otherwise. */
  readonly offLookMs?: number | undefined;
  /** How long a module that did not load is not asked for again; a minute unless a test says otherwise. */
  readonly failedForMs?: number | undefined;
  /**
   * What the workspace's board was told of its plugins, and by which name each is remembered,
   * where the process serves several and takes stock of a workspace's plugins each time it is
   * used (ADR-0372): it is not told each time, and the log's lines on the plugins' code are the
   * process's own. Left out, a start says and tells everything, once a process.
   */
  readonly told?: { readonly by: Told; readonly as: (key: string) => string } | undefined;
  /**
   * The console's public origin (`PUBLIC_URL`), which a plugin's server reads as
   * `ctx.console.workspace().url` and in `ctx.endpoints.url(name)`, to register a callback with a
   * service elsewhere or to write a link to the console; none where the deployment names none.
   */
  readonly publicUrl?: string | undefined;
  /**
   * A console a plugin is rebuilt on under one version, the preview of `pnpm dev:plugins`: its
   * bundles are kept by no browser, or one that saw a build goes on running it against a server
   * that answers something else.
   */
  readonly previewing?: boolean | undefined;
}

/** Who presents a request: the person, and the token where an agent acts. */
export interface Caller {
  readonly person: PersonRecord;
  readonly token: { readonly id: string; readonly name: string } | undefined;
}

/** Who asks for something administrative: the person, and how the change is attributed. */
export interface Administrator {
  readonly person: PersonRecord;
  readonly actor: Actor;
}

/** Who runs a command or a query: the person, with what, where. */
export interface Invoker {
  readonly person: PersonRecord;
  readonly actor: Actor;
  /** The agent's name, where a token acts. */
  readonly agent: string | undefined;
  /** The caller's open run in the board project, where there is one. */
  readonly run: { readonly id: string; readonly taskNumber: number | null } | undefined;
  /** The project the call is on, where it is. */
  readonly project: ProjectView | undefined;
  readonly language: string;
}

export interface Invocation {
  readonly kind: "command" | "query";
  readonly text: string;
  readonly data: unknown;
  readonly waiting: string | null;
  /**
   * The key of the project the decision a command raised waits in, where the caller reaches it;
   * with nothing waiting, of the plugin's board project; `null` for none.
   */
  readonly project: string | null;
}

const EMPTY_DISCOVERY: Discovery = { plugins: [], failed: [] };

/** A colour of the console's vocabulary by its name, or none: one a manifest names and this console does not know is none. */
const colorOf = (name: string | undefined): ColorName | null =>
  name !== undefined && (COLOR_NAMES as readonly string[]).includes(name)
    ? (name as ColorName)
    : null;
/** An id as the console keeps one: what plugin code names otherwise is refused before a query. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The headers an endpoint may set on its answer. */
const RESPONSE_HEADERS: ReadonlySet<string> = new Set([
  "content-type",
  "location",
  "cache-control",
]);

/** What an endpoint answered, held to its shape: a status, the headers the contract allows, a body of text or JSON. */
function responseOf(value: unknown): EndpointResponse {
  const answer = (typeof value === "object" && value !== null ? value : {}) as {
    status?: unknown;
    headers?: unknown;
    body?: unknown;
  };
  if (
    typeof answer.status !== "number" ||
    !Number.isInteger(answer.status) ||
    answer.status < 200 ||
    answer.status > 599
  ) {
    throw new PluginRefusal("plugin.failed", "the endpoint answered without a status");
  }
  const headers: Record<string, string> = {};
  if (typeof answer.headers === "object" && answer.headers !== null) {
    for (const [header, text] of Object.entries(answer.headers as Record<string, unknown>)) {
      if (
        RESPONSE_HEADERS.has(header) &&
        typeof text === "string" &&
        /^[\x20-\x7e]{1,500}$/.test(text)
      ) {
        headers[header] = text;
      }
    }
  }
  const body = answer.body;
  return {
    status: answer.status,
    headers,
    ...(body === undefined || body === null
      ? {}
      : typeof body === "string" || typeof body === "object"
        ? { body: body as string | Record<string, unknown> | unknown[] }
        : { body: String(body) }),
  };
}
/** The arguments as the event keeps them: a secret one as `[hidden]`. */
function hiddenArgs(
  args: Readonly<Record<string, ArgDescription>>,
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      args[name]?.secret === true ? "[hidden]" : value,
    ]),
  );
}

/** The commands and queries of a plugin as the API answers them, from what its module says of them. */
export function operationsOf(
  description: Pick<PluginDescription, "commands" | "queries"> | undefined,
): RestPluginOperation[] {
  if (description === undefined) {
    return [];
  }
  const of = (kind: "command" | "query", operations: PluginDescription["commands"]) =>
    Object.entries(operations).map(([name, operation]) => ({
      name,
      kind,
      // The plugin's own words, said at run time and not by its manifest: what a page draws of
      // them is what an agent reads.
      about: withoutForbiddenCodePoints(operation.about, "line"),
      args: Object.fromEntries(
        Object.entries(operation.args).map(([key, arg]) => [
          key,
          arg.about === undefined
            ? arg
            : { ...arg, about: withoutForbiddenCodePoints(arg.about, "line") },
        ]),
      ),
      roles: operation.roles === null ? null : [...operation.roles],
    }));
  return [...of("command", description.commands), ...of("query", description.queries)];
}

/** A value with one joiner wherever its words were typed with several (ADR-0358), as every other text the console takes. */
const asTaken = (value: unknown): unknown =>
  typeof value === "string"
    ? withoutRepeatedJoiners(value)
    : Array.isArray(value)
      ? value.map(asTaken)
      : value;

/** What a text is refused for by its characters (ADR-0358), after its name; nothing where it is taken. */
function hiddenIn(name: string, value: string): Problem | undefined {
  const character = textProblem(value, "text");
  return character === undefined
    ? undefined
    : {
        message: `${name} ${textProblemWords(character)}`,
        character: { ...character, field: name },
      };
}

/** A value refused before the plugin is asked: whoever answers it says the character too, where that is why (ADR-0358). */
export class RefusedValue extends PluginRefusal {
  readonly problem: Problem;

  constructor(problem: string | Problem) {
    const said = typeof problem === "string" ? { message: problem } : problem;
    super("plugin.invalid_args", said.message);
    this.problem = said;
  }
}

/** The problem with a value for a setting, or nothing; secrets are set through their own route. */
export function settingProblem(
  setting: PluginSetting,
  value: unknown,
): string | Problem | undefined {
  const name = setting.key;
  if (value === null || value === undefined) {
    return undefined;
  }
  const fits = (type: string, candidate: unknown): string | Problem | undefined => {
    switch (type) {
      case "text":
      case "markdown":
        if (typeof candidate !== "string") {
          return `${name} is text`;
        }
        if (setting.max !== undefined && candidate.length > setting.max) {
          return `${name} is over ${setting.max} characters`;
        }
        if (setting.min !== undefined && candidate.length < setting.min) {
          return `${name} is under ${setting.min} characters`;
        }
        if (type === "text" && /[\r\n]/.test(candidate)) {
          return `${name} is one line`;
        }
        return hiddenIn(name, candidate);
      case "number":
        if (typeof candidate !== "number" || !Number.isFinite(candidate)) {
          return `${name} is a number`;
        }
        if (setting.min !== undefined && candidate < setting.min) {
          return `${name} is below ${setting.min}`;
        }
        return setting.max !== undefined && candidate > setting.max
          ? `${name} is above ${setting.max}`
          : undefined;
      case "boolean":
        return typeof candidate === "boolean" ? undefined : `${name} is true or false`;
      case "enum":
        return typeof candidate === "string" &&
          (setting.options ?? []).some((option) => option.value === candidate)
          ? undefined
          : `${name} is one of ${(setting.options ?? []).map((option) => option.value).join(", ")}`;
      case "day":
        return isCalendarDay(candidate) ? undefined : `${name} is a day as YYYY-MM-DD`;
      case "time":
        return typeof candidate === "string" && TIME_OF_DAY.test(candidate)
          ? undefined
          : `${name} is a time of day as HH:MM`;
      case "person":
      case "project":
        return typeof candidate === "string" && candidate.length > 0 && candidate.length <= 254
          ? undefined
          : `${name} is not valid`;
      default:
        return `${name} has a type the console does not know`;
    }
  };
  if (setting.type === "secret") {
    return `${name} is a secret, set with its own route`;
  }
  if (setting.type === "list") {
    if (!Array.isArray(value)) {
      return `${name} is a list`;
    }
    if (setting.max !== undefined && value.length > setting.max) {
      return `${name} has more than ${setting.max} items`;
    }
    for (const item of value) {
      const problem = fits(setting.of ?? "text", item);
      if (problem !== undefined) {
        return problem;
      }
    }
    return undefined;
  }
  return fits(setting.type, value);
}
/**
 * What is said of an enabled plugin whose records are behind its code: its upgrades did not
 * run, or one of them failed. It is loaded all the same, since a plugin is written to read the
 * records of the version before; an administrator is told, and so is whoever lists the plugins.
 * Why one failed is the `plugin.failed` event, written in the plugin's board project as a
 * job's is: `hidden` names that project to a reader who may not read it (`saidOfFailing`).
 */
function recordsBehind(
  manifest: PluginManifest | undefined,
  install: PluginInstallRecord | undefined,
  hidden?: string | undefined,
): PluginProblem[] {
  if (
    manifest === undefined ||
    install === undefined ||
    install.state !== "enabled" ||
    install.dataVersion >= manifest.dataVersion
  ) {
    return [];
  }
  const behind = `its records are at data version ${install.dataVersion} and its code at ${manifest.dataVersion}: the upgrades did not run, or one failed; the migrate role runs them`;
  return [
    {
      words:
        hidden === undefined
          ? `${behind}, and plugin.failed in the feed says why one failed`
          : `${behind}, and why one failed is said in its board project ${hidden}, which you are not in; a member of it or an administrator reads plugin.failed among its events`,
      reason: { why: "records_behind", ...(hidden === undefined ? {} : { project: hidden }) },
    },
  ];
}

/** Whether the scheduler runs the plugin's jobs: it is enabled, loaded, and holds `jobs`. */
const runsJobs = (entry: Entry, install: PluginInstallRecord | undefined): boolean =>
  install?.state === "enabled" &&
  entry.description !== undefined &&
  install.consent.includes("jobs");

/**
 * The jobs that failed twice running or more (ADR-0128). One failure is not among them, since a
 * host away for a moment or a deploy in the way fails a run and the next goes well; a job that
 * keeps failing does its plugin's work no more, and until it was said nobody saw it. Gone with
 * the job's next run that goes well; not said of a job the code no longer declares, nor of a
 * plugin whose jobs are not run.
 */
function jobsFailing(
  entry: Entry,
  install: PluginInstallRecord | undefined,
  rows: readonly PluginJobRecord[],
): PluginJobRecord[] {
  if (!runsJobs(entry, install)) {
    return [];
  }
  const declared = entry.description?.jobs ?? {};
  return rows.filter((row) => Object.hasOwn(declared, row.name) && failsRepeatedly(row));
}

/**
 * What is said of such a job: since when, and where the reason is, in words a page shows a
 * person as they are; the command names the way to read it beside the jobs it prints. The
 * reason is the `plugin.failed` event, written in the plugin's board project where it has one
 * and read by whoever may see that project (`pluginEventReadableBy`): `hidden` names the
 * project to a reader who may not, so that nobody is sent to an event they cannot read. The
 * reason itself is never said here: it is what the plugin's code said, about a project's work.
 */
function saidOfFailing(row: PluginJobRecord, hidden: string | undefined): PluginProblem {
  const since = (row.failedSince ?? new Date(0)).toISOString().replace(/\.\d{3}Z$/, "Z");
  return {
    words:
      hidden === undefined
        ? `the job ${row.name} has failed since ${since}: plugin.failed among its events says why`
        : `the job ${row.name} has failed since ${since}: why is said in its board project ${hidden}, which you are not in; a member of it or an administrator reads plugin.failed among its events`,
    reason: {
      why: "job_failing",
      job: row.name,
      since,
      ...(hidden === undefined ? {} : { project: hidden }),
    },
  };
}

export class Plugins {
  private readonly options: PluginsOptions;
  private readonly entries = new Map<string, Entry>();
  private started = false;
  private ending: Promise<void> | undefined;
  private stopped = false;
  /** The next try of the plugins whose migrations wait for a lock, and the one under way. */
  private schemaRetry: NodeJS.Timeout | undefined;
  /** Looks for hosts of plugins that are off. */
  private offLook: NodeJS.Timeout | undefined;
  private retrying: Promise<void> = Promise.resolve();
  /** The events of ends that are being written, one after another. */
  private telling: Promise<void> = Promise.resolve();
  /** Whether each plugin there is was read and asked for: before that nothing is known to be missing. */
  private stockTaken = false;
  /** Whether this deployment gives a plugin a schema of its own: the SQL service, and a database user that may make roles. */
  private sqlAvailable = false;
  /** The webhook requests each plugin took this minute. */
  private readonly webhooks: RateLimiter;
  /** The board as plugins reach it through ctx.console (ADR-0052). */
  private readonly board: PluginBoard;
  /** The plugins' outbound requests (ctx.fetch). */
  private readonly outbound: Outbound;
  /** What the board was told of the plugins that failed. */
  private readonly told: { readonly by: Told; readonly as: (key: string) => string };

  constructor(options: PluginsOptions) {
    this.options = options;
    this.told = options.told ?? { by: new Told(), as: (key) => key };
    this.webhooks = createRateLimiter({
      perMinute: options.webhooksPerMinute ?? PLUGIN_WEBHOOKS_PER_MINUTE,
      clock: options.clock,
    });
    this.board = new PluginBoard({
      database: options.database,
      workspace: options.workspace,
      clock: options.clock,
      records: options.records,
      blobs: options.blobs,
      previews: options.previews,
      publicUrl: options.publicUrl,
      loaded: () => this.loaded(),
    });
    this.outbound =
      options.outbound ?? new Outbound({ clock: options.clock, logger: options.logger });
  }

  /** A console without plugins: nothing installed, no host, every plugin not found. */
  static none(
    database: Database,
    workspace: () => Promise<WorkspaceRecord>,
    clock: Clock,
    logger: Logger,
  ): Plugins {
    return new Plugins({
      database,
      workspace,
      host: undefined,
      discovery: EMPTY_DISCOVERY,
      memoryMb: 0,
      secrets: undefined,
      clock,
      logger,
    });
  }

  /** The workspace whose plugins these are, found once and kept. */
  workspace(): Promise<WorkspaceRecord> {
    return this.options.workspace();
  }

  /** The handler every call on `ctx` goes through: who may, and what the console does. */
  readonly contextHandler = (call: ContextCall): Promise<unknown> => this.context(call);

  /**
   * Reads the plugins into the host and takes stock: what loaded, what failed, which installs
   * wait for consent to what a new version asks. The console serves while this runs.
   */
  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;
    const { discovery, host, logger } = this.options;
    this.sqlAvailable = (await this.options.sql?.available()) ?? false;
    for (const failed of discovery.failed) {
      this.entries.set(failed.key, {
        key: failed.key,
        packageName: failed.packageName,
        version: failed.version ?? "0.0.0",
        dir: failed.dir,
        manifest: undefined,
        description: undefined,
        problems: [...failed.problems],
      });
      if (this.options.told === undefined) {
        logger.warn(
          { plugin: failed.key, problems: failed.problems.map(({ words }) => words) },
          "a plugin failed to read",
        );
      }
    }
    for (const plugin of discovery.plugins) {
      const entry: Entry = {
        key: plugin.key,
        packageName: plugin.packageName,
        version: plugin.version,
        dir: plugin.dir,
        manifest: plugin.manifest,
        description: undefined,
        problems: [],
      };
      this.entries.set(plugin.key, entry);
      if (host === undefined) {
        entry.problems.push({
          words: "the console has no plugin host",
          reason: { why: "host" },
        });
        continue;
      }
      await this.load(entry, plugin, host);
    }
    this.stockTaken = true;
    if (this.options.suspended === true) {
      return;
    }
    if (host !== undefined) {
      this.offLook = setInterval(() => {
        this.restOff(host).catch((error: unknown) => {
          logger.warn({ err: error }, "the hosts of plugins that are off could not be looked for");
        });
      }, this.options.offLookMs ?? OFF_LOOK_MS);
      this.offLook.unref();
    }
    // The installs: a new version that asks more than was consented to waits; a plugin that
    // failed while enabled is said so on the board.
    let workspace: WorkspaceRecord;
    try {
      workspace = await this.options.workspace();
    } catch (error) {
      logger.warn(
        { err: error },
        "the plugins' installs could not be read at start; they are read with the first request",
      );
      return;
    }
    for (const listed of await listInstalls(this.options.database, workspace.id)) {
      this.named(listed);
      const entry = this.entries.get(listed.key);
      if (entry === undefined || listed.state !== "enabled") {
        continue;
      }
      const install = await this.heldToConsent(workspace.id, entry);
      if (install === undefined) {
        continue;
      }
      if (entry.manifest !== undefined && install.consent.includes("storage:sql")) {
        // Every boot brings the schema and its role to what they must be; one not there is made.
        await this.bringSchema(entry as Entry & { manifest: PluginManifest });
      }
      await this.tell(workspace.id, entry, install);
    }
    this.retrySchemasLater();
  }

  /**
   * An enabled plugin's install as this start comes to it, and nothing where it is enabled no
   * more. Where the version here requires more than was consented to, it is written that the
   * plugin waits. Read as its turn comes, since those before it may have waited long for their
   * schemas, and written only where it is still what was read: what an administrator consents
   * to or disables meanwhile stands, and is what this start then goes by.
   */
  private async heldToConsent(
    workspaceId: string,
    entry: Entry,
  ): Promise<PluginInstallRecord | undefined> {
    const { database, clock, logger } = this.options;
    for (;;) {
      const install = await findInstall(database, workspaceId, entry.key);
      if (install?.state !== "enabled") {
        return undefined;
      }
      const unconsented = unconsentedOf(entry.manifest, install);
      if (unconsented.length === 0) {
        return install;
      }
      if (await holdForConsent(database, install, clock.now())) {
        logger.warn(
          { plugin: entry.key, capabilities: unconsented },
          "the plugin's new version asks capabilities not consented to; it waits",
        );
        return install;
      }
    }
  }

  /** Has the host load a plugin's module, and keeps what it declares, or why it did not load. */
  private async load(entry: Entry, plugin: InstalledPlugin, host: PluginHost): Promise<void> {
    const { logger, memoryMb } = this.options;
    const { key, version, manifest } = plugin;
    const reply = await host.load(hostPluginOf(plugin, memoryMb));
    if (reply.ok) {
      entry.notLoaded = undefined;
      entry.waitingSaid = undefined;
      entry.description = reply.description;
      if (reply.description.pluginApi !== manifest.pluginApi) {
        entry.problems.push(
          packageProblem(
            `the server module was built against plugin API ${reply.description.pluginApi}; the manifest says ${manifest.pluginApi}`,
          ),
        );
      }
      if (this.options.told === undefined) {
        logger.info({ plugin: key, version }, "plugin loaded");
      }
      return;
    }
    entry.notLoaded = {
      said: loadProblems(reply),
      againAt: Date.now() + (this.options.failedForMs ?? FAILED_FOR_MS),
      since: entry.notLoaded?.since ?? this.options.clock.now(),
    };
    if (this.options.told === undefined && !this.stopped) {
      logger.warn(
        { plugin: key, error: reply.error, problems: reply.problems },
        "a plugin failed to load",
      );
    }
  }

  /**
   * Asks again for a module that did not load, once its minute is over: one attempt for all who
   * ask at that moment, whose end is answered, and nothing where there is nothing to wait for. A
   * host may only have been late on a machine that had much to do, and this console's plugins
   * are not taken stock of again for as long as it is in use.
   */
  private loadedAgain(entry: Entry): Promise<void> | undefined {
    const { host, discovery, logger } = this.options;
    if (entry.loading !== undefined) {
      return entry.loading;
    }
    const plugin = discovery.plugins.find((one) => one.key === entry.key);
    if (
      this.stopped ||
      host === undefined ||
      plugin === undefined ||
      entry.notLoaded === undefined ||
      Date.now() < entry.notLoaded.againAt
    ) {
      return undefined;
    }
    entry.loading = this.load(entry, plugin, host)
      .then(() => {
        // Asked of nothing after the end, which waits for what is under way before it.
        if (this.stopped || this.options.suspended === true) {
          return;
        }
        // The end of these waits for what is written of it, and never for a module.
        const telling = this.tellOf(entry);
        this.retrying = Promise.allSettled([this.retrying, telling]).then(() => undefined);
        return telling;
      })
      .catch((error: unknown) => {
        logger.warn({ err: error, plugin: entry.key }, "what became of a plugin was not told");
      })
      .finally(() => {
        entry.loading = undefined;
      });
    return entry.loading;
  }

  private async tellOf(entry: Entry): Promise<void> {
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, entry.key);
    if (install?.state === "enabled") {
      await this.tell(workspace.id, entry, install);
    }
  }

  /**
   * Tells the board of an enabled plugin what it has not been told: what is wrong with it, or
   * that nothing is any more. Nothing once this process ends: a module it was loading then, or a
   * migration it was at, was cut off by that and by no fault of the plugin's, and the next start
   * goes on with it.
   */
  private async tell(
    workspaceId: string,
    entry: Entry,
    install: PluginInstallRecord,
  ): Promise<void> {
    if (this.stopped) {
      return;
    }
    const said = {
      workspaceId,
      key: entry.key,
      projectId: install.boardProjectId,
      now: this.options.clock.now(),
    };
    const what = this.told.as(entry.key);
    const problems = problemsOf(entry, this.options.discovery);
    const problem = inWords(problems);
    if (problem === "") {
      if (this.told.by.over(what)) {
        await recordPluginRecovery(this.options.database, said);
      }
    } else if (this.told.by.first(what, problem)) {
      await recordPluginFailure(this.options.database, {
        ...said,
        problem,
        reasons: problems.map(({ reason }) => reason),
      });
    }
  }

  /**
   * Whether a plugin that is on runs its hooks and jobs. One whose module did not load is asked
   * for again, which nobody waits for here: what is due stays due, events and jobs alike, and the
   * log says once that they wait.
   */
  private runsUnasked(entry: Entry): boolean {
    if (entry.description !== undefined) {
      return true;
    }
    if (entry.notLoaded !== undefined) {
      void this.loadedAgain(entry);
      if (entry.waitingSaid !== true) {
        entry.waitingSaid = true;
        this.options.logger.warn(
          { plugin: entry.key },
          "the hooks and jobs of a plugin wait until its module loads",
        );
      }
    }
    return false;
  }

  /** Provisions the schema of a plugin that is enabled; what keeps it from that is its problem until it goes through. */
  private async bringSchema(entry: Entry & { manifest: PluginManifest }): Promise<void> {
    try {
      await this.provisionSql(entry);
    } catch (error) {
      this.keepSchemaProblem(entry, error);
    }
  }

  private keepSchemaProblem(entry: Entry, error: unknown): void {
    const waits = error instanceof MigrationsWaitRefusal;
    // One that waits still is told once and not at every try.
    if (!waits || entry.schemaProblem?.waits !== true) {
      this.options.logger.error(
        { err: error, plugin: entry.key },
        "the plugin's schema could not be provisioned",
      );
    }
    // A refusal of the console's own says what to do; what the database said stays in the log.
    const said = schemaProblem(error instanceof PluginRefusal ? error.message : undefined, waits);
    entry.schemaProblem = { said, waits };
  }

  /**
   * Tries again, by one timer, the plugins whose migrations only another run's lock kept from
   * this process: that run may have applied them, and this one would go on naming a problem
   * nobody has any more. It ends where none waits, and with the process.
   */
  private retrySchemasLater(): void {
    if (
      this.stopped ||
      this.schemaRetry !== undefined ||
      ![...this.entries.values()].some((entry) => entry.schemaProblem?.waits)
    ) {
      return;
    }
    this.schemaRetry = setTimeout(() => {
      this.retrying = this.retrySchemas()
        .catch((error: unknown) => {
          this.options.logger.warn({ err: error }, "the plugins' migrations were not tried again");
        })
        .then(() => {
          this.schemaRetry = undefined;
          this.retrySchemasLater();
        });
    }, this.options.schemaRetryMs ?? SCHEMA_RETRY_MS);
    this.schemaRetry.unref();
  }

  private async retrySchemas(): Promise<void> {
    const { logger } = this.options;
    const workspace = await this.options.workspace();
    for (const entry of this.entries.values()) {
      if (this.stopped || entry.schemaProblem?.waits !== true) {
        continue;
      }
      const install = await this.installOf(workspace.id, entry.key);
      if (install?.state !== "enabled") {
        // Disabled meanwhile: enabling it again provisions it.
        entry.schemaProblem = undefined;
        continue;
      }
      await this.bringSchema(entry as Entry & { manifest: PluginManifest });
      if (entry.schemaProblem === undefined) {
        logger.info({ plugin: entry.key }, "the plugin's schema was provisioned at a later try");
      }
      await this.tell(workspace.id, entry, install);
    }
  }

  /**
   * Ends the hosts of plugins that are not on: a plugin turned off by another process, whose
   * hooks and jobs or commands had a host in this one, and one that was read and never turned on.
   */
  private async restOff(host: PluginHost): Promise<void> {
    const there = host.there();
    if (this.stopped || there.size === 0) {
      return;
    }
    const workspace = await this.options.workspace();
    const installs = await this.installsOf(workspace.id);
    const on = new Set(installs.filter(({ state }) => state === "enabled").map(({ key }) => key));
    // One that was called since for a later time it was turned on is not what was looked at.
    const now = host.there();
    await Promise.all(
      [...there]
        .filter(([key, since]) => !on.has(key) && now.has(key) && now.get(key) === since)
        .map(([key]) => host.rest(key)),
    );
  }

  /** Calls into a plugin as it is turned on: a host that was up before that is not the one that answers. */
  private callInto(install: PluginInstallRecord, call: PluginCall): Promise<CallResult> {
    return this.host().call(install.key, call, install.enabledAt?.getTime());
  }

  /** Ends the hosts and the plugins' sessions; resolves once they are gone, for whoever asks. */
  stop(): Promise<void> {
    this.stopped = true;
    this.ending ??= this.end();
    return this.ending;
  }

  private async end(): Promise<void> {
    clearTimeout(this.schemaRetry);
    clearInterval(this.offLook);
    // The hosts before the sessions: what runs in them is cut off by its own process and known by
    // that, where a statement refused under it would read as the plugin's own failure.
    const hosts = this.options.host?.stop();
    // A try of the migrations that is under way ends by this, and else in minutes.
    await this.options.sql?.stop();
    await this.retrying;
    await this.telling;
    await hosts;
  }

  /**
   * The upgrades of the plugins' records (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle"),
   * for the migrate role: every enabled plugin behind its manifest's data version runs its upgrades
   * in the host, with `ctx` as a job has it. Nothing is taken stock of and nothing else is started:
   * the plugins are known by their manifests, and by what their modules declare as each is
   * loaded for its upgrades.
   */
  async upgrade(): Promise<UpgradeOutcome> {
    const { discovery, host } = this.options;
    if (host === undefined) {
      return { steps: 0, failed: [] };
    }
    this.sqlAvailable = (await this.options.sql?.available()) ?? false;
    for (const plugin of discovery.plugins) {
      if (!this.entries.has(plugin.key)) {
        this.entries.set(plugin.key, {
          key: plugin.key,
          packageName: plugin.packageName,
          version: plugin.version,
          dir: plugin.dir,
          manifest: plugin.manifest,
          description: undefined,
          problems: [],
        });
      }
    }
    return runPluginUpgrades({
      database: this.options.database,
      workspace: await this.options.workspace(),
      host,
      discovery,
      memoryMb: this.options.memoryMb,
      clock: this.options.clock,
      logger: this.options.logger,
      sql: this.sqlAvailable ? this.options.sql : undefined,
      onLoaded: (key, description) => {
        const entry = this.entries.get(key);
        if (entry !== undefined) {
          entry.description = description;
        }
      },
    });
  }

  /**
   * Makes the plugin's schema and role, or brings them to what they must be, and applies the
   * plugin's migrations as the role (docs/specs/plugins/records-and-sql.md, "SQL"). Needs the SQL
   * service and `storage:sql`.
   */
  private async provisionSql(entry: Entry & { manifest: PluginManifest }): Promise<void> {
    const sql = this.options.sql;
    if (sql === undefined || !this.sqlAvailable) {
      throw new PluginRefusal(
        "plugin.unavailable",
        "storage:sql is not available in this deployment",
      );
    }
    await sql.provision(entry.key);
    if (entry.manifest.migrations !== undefined && entry.dir !== undefined) {
      const applied = await sql.applyMigrations(
        entry.key,
        join(entry.dir, entry.manifest.migrations),
      );
      if (applied > 0) {
        this.options.logger.info(
          { plugin: entry.key, applied },
          "the plugin's migrations were applied",
        );
      }
    }
    entry.schemaProblem = undefined;
  }

  /**
   * The plugins enabled whose packages this console has and reads, by key: what any other said
   * counts for nothing, one that waits for consent among them, whoever enabled it.
   */
  async loaded(): Promise<readonly string[]> {
    if (!this.any) {
      return [];
    }
    const workspace = await this.options.workspace();
    return (await this.installsOf(workspace.id))
      .filter(
        ({ key, state }) => state === "enabled" && this.entries.get(key)?.manifest !== undefined,
      )
      .map(({ key }) => key);
  }

  /** Whether this console has any plugin at all. */
  get any(): boolean {
    return this.entries.size > 0;
  }

  private entryOf(key: string): Entry {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      throw new PluginRefusal("plugin.not_found", "no plugin has this key");
    }
    return entry;
  }

  /**
   * Keeps a package whose manifest says no key under the key of the plugin installed from it:
   * it is that plugin, and no second one that goes by the package's name.
   */
  private named(install: PluginInstallRecord): void {
    const unread = this.entries.has(install.key)
      ? undefined
      : unreadOf(this.options.discovery, install);
    const entry = unread && this.entries.get(unread.key);
    if (entry !== undefined) {
      this.entries.delete(entry.key);
      this.entries.set(install.key, { ...entry, key: install.key });
    }
  }

  /**
   * An install as the plugin's version here meets it: one that is enabled with less than this
   * version requires waits for consent, whenever it came to be so. Another process may enable
   * the plugin, or change what it holds, by the version before while this one runs, as a
   * deployment's replicas do as they are replaced; at start alone it is not seen.
   */
  private met(install: PluginInstallRecord): PluginInstallRecord {
    this.named(install);
    return install.state === "enabled" &&
      unconsentedOf(this.entries.get(install.key)?.manifest, install).length > 0
      ? { ...install, state: "needs_consent" }
      : install;
  }

  private async installOf(
    workspaceId: string,
    key: string,
  ): Promise<PluginInstallRecord | undefined> {
    const install = await findInstall(this.options.database, workspaceId, key);
    return install === undefined ? undefined : this.met(install);
  }

  private async installsOf(workspaceId: string): Promise<readonly PluginInstallRecord[]> {
    return (await listInstalls(this.options.database, workspaceId)).map((one) => this.met(one));
  }

  private stateOf(entry: Entry, install: PluginInstallRecord | undefined): PluginState {
    if (entry.manifest === undefined || entry.description === undefined) {
      return install === undefined && entry.dir === undefined ? "orphaned" : "failed";
    }
    if (install === undefined) {
      return "installed";
    }
    return install.state;
  }

  /** The roles a person holds in a plugin, from the grants and the manifest. */
  async rolesOf(
    key: string,
    person: PersonRecord,
    asAdmin = configuresPlugins(person),
  ): Promise<string[]> {
    const entry = this.entries.get(key);
    if (entry?.manifest === undefined) {
      return [];
    }
    const workspace = await this.options.workspace();
    const granted = await grantedRoles(this.options.database, workspace.id, key, person);
    return rolesHeld({
      admin: asAdmin,
      declared: Object.keys(entry.manifest.roles),
      defaultRole: entry.manifest.defaultRole,
      granted,
      followed: await this.followedBy(entry.manifest, workspace.id, person),
    });
  }

  /**
   * Which of some members read the plugin's own events, as its route decides of one who asks:
   * whoever holds a role in it, everyone where it declares none. Asked of all whose windows
   * listen at once, when the plugin said something (ADR-0316).
   */
  async readersOf(key: string, members: readonly PersonRecord[]): Promise<ReadonlySet<string>> {
    const manifest = this.entries.get(key)?.manifest;
    const readers = new Set(members.filter(configuresPlugins).map((member) => member.id));
    if (manifest === undefined || readers.size === members.length) {
      return readers;
    }
    const roles = Object.values(manifest.roles);
    if (roles.length === 0 || manifest.defaultRole !== undefined) {
      return new Set(members.map((member) => member.id));
    }
    const workspace = await this.options.workspace();
    const { database } = this.options;
    const [granted, managing] = await Promise.all([
      peopleGranted(database, workspace.id, key),
      roles.some((role) => role.follows === "reports")
        ? peopleWithReports(database, workspace.id)
        : undefined,
    ]);
    for (const { id } of members) {
      if (granted.has(id) || managing?.has(id) === true) {
        readers.add(id);
      }
    }
    return readers;
  }

  /**
   * The roles a person holds by what they are (ADR-0068): a role that follows the reporting
   * line is held by whoever manages someone, read from the directory on every call, so that it
   * comes and goes with the line.
   */
  private async followedBy(
    manifest: PluginManifest,
    workspaceId: string,
    person: PersonRecord,
  ): Promise<string[]> {
    const following = Object.entries(manifest.roles)
      .filter(([, role]) => role.follows === "reports")
      .map(([role]) => role);
    return following.length > 0 &&
      (await hasActiveReports(this.options.database, workspaceId, person.id))
      ? following
      : [];
  }

  /**
   * The roles a person holds in a plugin apart from what every member holds (ADR-0185): granted
   * to them by name, to a team they are in or to the members of a private project that lists
   * them, or held by the reporting line. Never the default role, never a grant to everyone, and
   * nothing by administering: who administers is asked beside it.
   */
  private async rolesApart(key: string, person: PersonRecord): Promise<string[]> {
    const entry = this.entries.get(key);
    if (entry?.manifest === undefined) {
      return [];
    }
    const workspace = await this.options.workspace();
    return rolesHeld({
      admin: false,
      declared: Object.keys(entry.manifest.roles),
      defaultRole: undefined,
      granted: await rolesGrantedApart(this.options.database, workspace.id, key, person),
      followed: await this.followedBy(entry.manifest, workspace.id, person),
    });
  }

  /**
   * The roles a plugin holds in another (ADR-0072): those granted to it by key, and the callee's
   * default role, as a member holds it; never an administrator's standing, never a grant to everyone.
   */
  private async rolesOfPlugin(key: string, grantee: string): Promise<string[]> {
    const entry = this.entries.get(key);
    if (entry?.manifest === undefined) {
      return [];
    }
    const workspace = await this.options.workspace();
    return rolesHeld({
      admin: false,
      declared: Object.keys(entry.manifest.roles),
      defaultRole: entry.manifest.defaultRole,
      granted: await rolesGrantedToPlugin(this.options.database, workspace.id, key, grantee),
    });
  }

  /**
   * What the manifest asks of other plugins (ADR-0072), each role with how it stands, for the
   * administrator's pages and command: granted where the plugin holds it, by a grant to it or as
   * the callee's default role, which it holds as a member does.
   */
  private async asksOf(entry: Entry, workspaceId: string): Promise<RestPluginDetail["asks"]> {
    const asks: NonNullable<RestPluginDetail["asks"]> = [];
    for (const [other, asked] of Object.entries(entry.manifest?.grants ?? {})) {
      const install = await this.installOf(workspaceId, other);
      const available =
        install?.state === "enabled" && this.entries.get(other)?.manifest !== undefined;
      const held = available ? await this.rolesOfPlugin(other, entry.key) : [];
      for (const role of asked.roles) {
        asks.push({
          plugin: other,
          role,
          why: asked.why,
          state: !available ? "unavailable" : held.includes(role) ? "granted" : "ungranted",
        });
      }
    }
    return asks;
  }

  /**
   * The jobs the plugin's module declares, each as the scheduler keeps it (ADR-0128): the next
   * time only where the scheduler runs them, since a time kept from before the plugin was
   * disabled is no promise.
   */
  private jobsOf(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    rows: readonly PluginJobRecord[],
  ): RestPluginJob[] {
    const scheduled = runsJobs(entry, install);
    return Object.entries(entry.description?.jobs ?? {}).map(([name, job]) => {
      const row = rows.find((candidate) => candidate.name === name);
      return {
        name,
        every: job.every,
        at: job.at,
        lastRunAt: row?.lastRunAt?.toISOString() ?? null,
        lastOutcome: row?.lastOutcome ?? null,
        nextAt: scheduled ? (row?.nextAt?.toISOString() ?? null) : null,
        failedSince: row?.failedSince?.toISOString() ?? null,
      };
    });
  }

  private async restOf(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    person: PersonRecord,
    jobs: readonly PluginJobRecord[],
  ): Promise<RestPlugin> {
    const workspace = await this.options.workspace();
    const admin = configuresPlugins(person);
    const manifest = entry.manifest;
    const consent = install?.consent ?? [];
    const held = manifest === undefined ? [] : await this.rolesOf(entry.key, person);
    const declared = manifest === undefined ? [] : Object.keys(manifest.roles);
    const board =
      install?.boardProjectId === undefined
        ? undefined
        : await findProjectBrief(this.options.database, workspace.id, install.boardProjectId);
    // Whether this reader may read why a job or an upgrade failed is asked only where one did.
    const failing = jobsFailing(entry, install, jobs);
    const hidden =
      (failing.length > 0 || recordsBehind(manifest, install).length > 0) &&
      board !== undefined &&
      install?.boardProjectId !== undefined &&
      !(await seesProject(this.options.database, workspace.id, install.boardProjectId, person))
        ? board.key
        : undefined;
    const problems = [
      ...problemsOf(entry, this.options.discovery),
      ...unconsented(manifest, install),
      ...recordsBehind(manifest, install, hidden),
      ...failing.map((row) => saidOfFailing(row, hidden)),
    ];
    return {
      key: entry.key,
      name: manifest?.name ?? { en: entry.key },
      description: manifest?.description ?? { en: "" },
      agentNote: manifest?.agentNote ?? null,
      version: entry.version,
      console: manifest?.console ?? null,
      state: this.stateOf(entry, install),
      problems: problems.map(({ words }) => words),
      reasons: problems.map(({ reason }) => reason),
      roles: held,
      declaredRoles: Object.entries(manifest?.roles ?? {}).map(([key, role]) => ({
        key,
        name: role.name,
        description: role.description,
        follows: role.follows ?? null,
      })),
      defaultRole: manifest?.defaultRole ?? null,
      menu:
        manifest?.menu === undefined
          ? null
          : {
              group: manifest.menu.group,
              order: manifest.menu.order ?? 100,
              name: manifest.menu.name ?? null,
            },
      pages: (manifest?.pages ?? [])
        .filter(
          (page) => withinConsent(page, consent) && mayUse(page.roles ?? null, held, declared),
        )
        .map((page) => ({
          key: page.key,
          name: page.name,
          level: page.level,
          wide: page.wide ?? false,
        })),
      widgets: (manifest?.widgets ?? [])
        .filter(
          (widget) =>
            withinConsent(widget, consent) && mayUse(widget.roles ?? null, held, declared),
        )
        .map((widget) => {
          const { sizes, defaultSize } = widgetSizesOf(widget);
          return {
            key: widget.key,
            name: widget.name,
            place: widget.place,
            size: legacyWidgetSize(defaultSize),
            sizes: [...sizes],
            defaultSize,
          };
        }),
      notices: await this.noticesOf(entry, install, person, held),
      board: board === undefined ? null : { key: board.key, name: board.name },
      boardNeeds: manifest?.board.needs ?? "none",
      capabilities: [...(manifest?.capabilities ?? [])],
      optionalCapabilities: [...(manifest?.optionalCapabilities ?? [])],
      // What this version asks of it: the form sends this back, and a capability no version
      // asks is refused there.
      consent: admin
        ? (install?.consent ?? []).filter(
            (capability) =>
              manifest === undefined || capabilitiesAsked(manifest).includes(capability),
          )
        : null,
      projects: admin
        ? install?.projects === "all"
          ? "all"
          : [...(install?.projects ?? [])]
        : null,
      requires: { ...(manifest?.requires ?? {}) },
      dataVersion: install?.dataVersion ?? manifest?.dataVersion ?? 1,
      enabledAt: install?.state === "disabled" ? null : (install?.enabledAt?.toISOString() ?? null),
    };
  }

  /**
   * The notices that stand for a member (ADR-0337): those the plugin shows here, to everyone or
   * to them by name, that are for them (`isForMember`), and that are not over for them. `uses` is
   * the roles they use the plugin with.
   */
  private async noticesOf(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    person: PersonRecord,
    uses: readonly string[],
  ): Promise<RestPluginNotice[]> {
    const { manifest, description } = entry;
    if (manifest === undefined || description === undefined || install?.state !== "enabled") {
      return [];
    }
    const candidates = manifest.notices.filter(
      (notice) => notice.to === "named" || saidToAll(notice, install).size > 0,
    );
    if (candidates.length === 0) {
      return [];
    }
    const rows = await noticesOfMember(
      this.options.database,
      install.workspaceId,
      entry.key,
      person.id,
    );
    const administers = configuresPlugins(person);
    const held = administers ? await this.rolesOf(entry.key, person, false) : uses;
    const member = { kind: person.kind, administers, held, uses };
    const plugin = { manifest, commands: description.commands, consent: install.consent };
    const now = this.options.clock.now();
    return candidates.flatMap((notice) => {
      if (!isForMember(notice, member, plugin)) {
        return [];
      }
      return standingItems(saidToAll(notice, install), rows.get(notice.key), now).map(
        ({ item, said }) => ({
          key: notice.key,
          item,
          occasion: said.occasion,
          tone: notice.tone,
          name: notice.name,
          description: describedWith(notice.description, said.values),
          action: notice.action ?? null,
          glyph: isIconName(notice.glyph) ? notice.glyph : null,
          image:
            notice.image === undefined || entry.version === undefined
              ? null
              : pluginPath(entry.key, "web", entry.version, ...notice.image.split("/")),
          ...waysOf(notice, member, plugin),
        }),
      );
    });
  }

  /**
   * A member closes a notice of an enabled plugin, of the item and for the occasion they were
   * shown it for: one that stands for another by now is one they have not seen, and stays. Answers
   * whether the manifest declares it.
   */
  async closeNotice(
    key: string,
    noticeKey: string,
    { item, occasion }: { readonly item: string; readonly occasion: string },
    person: PersonRecord,
  ): Promise<boolean> {
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    const notice = this.entries.get(key)?.manifest?.notices.find((one) => one.key === noticeKey);
    if (install?.state !== "enabled" || notice === undefined) {
      return false;
    }
    const { database } = this.options;
    const ref = { workspaceId: workspace.id, plugin: key, notice: noticeKey };
    const now = this.options.clock.now();
    if (notice.to === "named") {
      await takeNoticeBack(database, ref, [person.id], "closedAt", { item, occasion }, now);
    } else {
      await settleNotice(database, ref, [person.id], "closedAt", { item, occasion }, now);
    }
    return true;
  }

  /**
   * How each plugin that is to be on stands, for the console's own notices (ADR-0404): one that
   * was turned off on purpose is none of them. Nothing before stock was taken of them all.
   */
  async standing(): Promise<readonly PluginKept[] | undefined> {
    if (!this.stockTaken) {
      return undefined;
    }
    const { database } = this.options;
    const workspace = await this.options.workspace();
    const installs = (await this.installsOf(workspace.id)).filter(
      (install) => install.state !== "disabled",
    );
    const jobs = installs.length === 0 ? undefined : await readAllJobs(database, workspace.id);
    return installs.map((install): PluginKept => {
      const entry = this.entries.get(install.key);
      const plugin = {
        key: install.key,
        name: entry?.manifest?.name ?? { en: install.key },
        version: entry?.version ?? install.version,
      };
      const broken = (
        what: PluginKept["what"],
        problems: readonly PluginProblem[],
        since?: Date,
        settlesMs?: number,
      ): PluginKept => ({ ...plugin, what, problems, since, settlesMs, unsure: false });
      if (entry === undefined) {
        return broken("missing", []);
      }
      if (install.state === "needs_consent") {
        return broken("needs_consent", []);
      }
      const problems = problemsOf(entry, this.options.discovery);
      if (problems.length > 0) {
        // Its module is asked for again, and its migrations wait for another's, by the console itself.
        return {
          ...broken(
            "failed",
            problems,
            entry.notLoaded?.since,
            entry.notLoaded === undefined ? undefined : SETTLES_MS,
          ),
          ...(entry.schemaProblem?.waits === true ? { unsure: true } : {}),
        };
      }
      const behind = recordsBehind(entry.manifest, install);
      if (behind.length > 0) {
        return broken("behind", behind);
      }
      const [failing] = jobsFailing(entry, install, jobs?.get(install.key) ?? []).toSorted(
        (one, other) => (one.failedSince?.getTime() ?? 0) - (other.failedSince?.getTime() ?? 0),
      );
      return failing === undefined
        ? broken(undefined, [])
        : broken("job", [], failing.failedSince, JOB_SETTLES_MS);
    });
  }

  /**
   * Tells of what of the plugins is broken to the administrators, and that it is mended, by the
   * console's own notices: how many events it wrote.
   */
  private async tellOfPlugins(now: Date): Promise<number> {
    const plugins = await this.standing();
    if (plugins === undefined) {
      return 0;
    }
    const { id: workspaceId } = await this.options.workspace();
    const { database, logger } = this.options;
    return lookAtPlugins(database, {
      workspaceId,
      plugins,
      now,
      failed: ({ item }, error) =>
        logger.warn({ err: error, plugin: item }, "how a plugin stands was not kept or told"),
    });
  }

  /**
   * Tells of the notices that stand, each member one is for who was not told of this occasion of
   * it, once for all the items that are new to them, takes back those whose time is up, and
   * forgets what was over long ago: how many were told. One that fails keeps none of the others
   * waiting.
   */
  async tellOfNotices(now: Date): Promise<number> {
    const { database, logger } = this.options;
    const workspace = await this.options.workspace();
    let told = 0;
    try {
      told += await this.tellOfPlugins(now);
    } catch (error) {
      logger.warn({ err: error }, "nobody was told how the plugins stand");
    }
    for (const install of await this.installsOf(workspace.id)) {
      const { manifest, description } = this.entries.get(install.key) ?? {};
      if (
        install.state !== "enabled" ||
        manifest === undefined ||
        description === undefined ||
        manifest.notices.length === 0
      ) {
        continue;
      }
      const plugin = { manifest, commands: description.commands, consent: install.consent };
      // Read once for all the notices of a plugin, and not at all where none asks for them.
      let read: ReturnType<typeof this.noticeMembers> | undefined;
      const membersFor = async (notice: PluginNotice) => {
        read ??= this.noticeMembers(workspace.id, install.key, manifest);
        return (await read).filter((member) => isForMember(notice, member, plugin));
      };
      const at = { workspaceId: workspace.id, plugin: install.key };
      for (const notice of manifest.notices) {
        const items = itemsOf(install.notices, notice.key);
        const ref = { ...at, notice: notice.key };
        try {
          told += await this.tellOfOne(ref, notice, items, () => membersFor(notice), now);
        } catch (error) {
          logger.warn(
            { err: error, plugin: install.key, notice: notice.key },
            "members were not told of a plugin's notice",
          );
        }
      }
      try {
        await forgetOld(database, at);
      } catch (error) {
        logger.warn({ err: error, plugin: install.key }, "a plugin's old notices were kept");
      }
    }
    return told;
  }

  /** Tells of one notice, by what it says to everyone and whom it is for, and takes back what of it has its time up: how many were told. */
  private async tellOfOne(
    ref: NoticeRef,
    notice: PluginNotice,
    said: ItemsForAll,
    membersFor: () => Promise<readonly { readonly id: string }[]>,
    now: Date,
  ): Promise<number> {
    const { database } = this.options;
    const isOver = (one: Pick<NoticeSaid, "until"> | null) => isPast(one, now);
    const items = new Map([...said].filter(([, one]) => notice.to !== "named" && !isOver(one)));
    if (items.size < said.size) {
      // Its time is up, unless the plugin showed it anew since this was read; or a version
      // before showed it to everyone and this one names whom.
      const audience = (await membersFor()).map((member) => member.id);
      await clearNoticeForAll(database, ref, audience, now, { past: notice.to !== "named" });
    }
    if (notice.to !== "named" && items.size === 0) {
      return 0;
    }
    const tellings = await tellingsOfNotice(database, ref, items, now);
    if (notice.to === "named") {
      const over = [...tellings.rows].flatMap(([id, rows]) =>
        [...rows.values()].some((row) => isOver(row.said)) ? [id] : [],
      );
      if (over.length > 0) {
        await takeNoticeBack(database, ref, over, "clearedAt", { past: true }, now);
      }
    }
    const among = (id: string) => itemsToTell(tellings, id, now).length > 0;
    // Whom it was shown to by name is read of the rows alone: nobody else is asked about.
    if (!notice.tell || (notice.to === "named" && ![...tellings.rows.keys()].some(among))) {
      return 0;
    }
    const crowd = (await membersFor())
      .filter((member) => among(member.id))
      .slice(0, NOTICE_TOLD_AT_ONCE * NOTICE_EVENTS_A_PASS)
      .map((member) => member.id);
    let told = 0;
    for (let event = 0; event * NOTICE_TOLD_AT_ONCE < crowd.length; event += 1) {
      told += await tellOfNotice(database, ref, {
        personIds: crowd.slice(event * NOTICE_TOLD_AT_ONCE, (event + 1) * NOTICE_TOLD_AT_ONCE),
        everyone: items.size > 0,
        notice: {
          key: notice.key,
          name: notice.name,
          ...(notice.page === undefined ? {} : { page: notice.page }),
          ...(notice.command === undefined ? {} : { command: notice.command }),
        },
        // Whom an event told is found by its moment too, so each has one of its own.
        now: new Date(now.getTime() + event),
      });
    }
    return told;
  }

  /** Everyone who is in, with the roles each holds in a plugin as a member and uses it with (`NoticeMember`), read at once. */
  private async noticeMembers(
    workspaceId: string,
    key: string,
    manifest: PluginManifest,
  ): Promise<readonly (NoticeMember & { readonly id: string })[]> {
    const { database } = this.options;
    const declared = Object.keys(manifest.roles);
    const following = declared.filter((role) => manifest.roles[role]?.follows === "reports");
    const [people, granted, managing] = await Promise.all([
      activeMembers(database, workspaceId),
      rolesGrantedByPerson(database, workspaceId, key),
      following.length > 0 ? peopleWithReports(database, workspaceId) : undefined,
    ]);
    return people.map((person) => {
      const roles = {
        declared,
        defaultRole: manifest.defaultRole,
        granted: granted.get(person.id) ?? [],
        followed: managing?.has(person.id) === true ? following : [],
      };
      const administers = configuresPlugins(person);
      const held = rolesHeld({ ...roles, admin: false });
      const uses = administers ? rolesHeld({ ...roles, admin: true }) : held;
      return { id: person.id, kind: person.kind, administers, held, uses };
    });
  }

  /**
   * The plugins a member may know of: the enabled ones for a member, and every one for an
   * administrator, one that is on and whose package this image does not carry among them.
   */
  async list(person: PersonRecord): Promise<RestPlugins> {
    const workspace = await this.options.workspace();
    const installs = new Map(
      (await this.installsOf(workspace.id)).map((install) => [install.key, install]),
    );
    const admin = configuresPlugins(person);
    const jobs = await readAllJobs(this.options.database, workspace.id);
    const items: RestPlugin[] = [];
    const gone = [...installs.values()].filter(
      ({ key, state }) => admin && state !== "disabled" && !this.entries.has(key),
    );
    const entries = [...this.entries.values(), ...gone.map(goneOf)];
    for (const entry of entries.sort((a, b) => a.key.localeCompare(b.key))) {
      const install = installs.get(entry.key);
      if (!admin && install?.state !== "enabled") {
        continue;
      }
      // Whoever looks at a plugin whose module did not load may be the only one who asks for it.
      void this.loadedAgain(entry);
      items.push(await this.restOf(entry, install, person, jobs.get(entry.key) ?? []));
    }
    return { items, sql: this.sqlAvailable };
  }

  private async settingsOf(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    admin: boolean,
  ): Promise<RestPluginSetting[]> {
    const manifest = entry.manifest;
    if (manifest === undefined) {
      return [];
    }
    const workspace = await this.options.workspace();
    const secrets = new Map(
      (await listSecrets(this.options.database, workspace.id, entry.key)).map((secret) => [
        secret.name,
        secret,
      ]),
    );
    const keyed = await listKeyedSecrets(this.options.database, workspace.id, entry.key);
    return manifest.settings.map((setting) => {
      const value = install?.settings[setting.key];
      const secret = setting.type === "secret";
      // A keyed secret (ADR-0111) stands set where it keeps a value under any key, each said apart.
      const keys =
        setting.keyed === undefined
          ? null
          : keyed
              .filter((kept) => kept.name === setting.key)
              .map((kept) => ({
                key: kept.key,
                setAt: kept.setAt.toISOString(),
                expiresAt: kept.expiresAt?.toISOString() ?? null,
                source: kept.source,
              }));
      const kept = keys === null ? secrets.get(setting.key) : undefined;
      const setAt = kept?.setAt;
      return {
        key: setting.key,
        type: setting.type,
        name: setting.name,
        description: setting.description ?? null,
        required: setting.required ?? false,
        default: setting.default ?? null,
        min: setting.min ?? null,
        max: setting.max ?? null,
        options: setting.options ?? null,
        of: setting.of ?? null,
        group: setting.group ?? null,
        set: secret
          ? keys === null
            ? setAt !== undefined
            : keys.length > 0
          : value !== undefined && value !== null,
        value: secret || !admin ? null : (value ?? null),
        setAt: setAt?.toISOString() ?? null,
        expiresAt: kept?.expiresAt?.toISOString() ?? null,
        source: kept?.source ?? null,
        hosts: setting.hosts ?? null,
        use: setting.use ?? null,
        keyed: setting.keyed ?? null,
        keys,
      };
    });
  }

  private restGrant(grant: PluginGrantRecord): RestPluginGrant {
    return {
      id: grant.id,
      role: grant.role,
      person:
        grant.person === undefined
          ? null
          : {
              id: grant.person.id,
              login: grant.person.login,
              name: grant.person.name ?? null,
              handle: grant.person.handle ?? null,
            },
      project:
        grant.project === undefined ? null : { key: grant.project.key, name: grant.project.name },
      everyone: grant.everyone,
      plugin: grant.plugin ?? null,
      team: grant.team === undefined ? null : { key: grant.team.key, name: grant.team.name },
      createdAt: grant.createdAt.toISOString(),
    };
  }

  /** One plugin whole, or none for a key no plugin has, or one a member may not know of. */
  async get(key: string, person: PersonRecord): Promise<RestPluginDetail | undefined> {
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    const admin = configuresPlugins(person);
    const known = this.entries.get(key);
    const entry = known ?? (admin && install !== undefined ? goneOf(install) : undefined);
    if (entry === undefined || (!admin && install?.state !== "enabled")) {
      return undefined;
    }
    const jobs = await readJobs(this.options.database, workspace.id, key);
    void this.loadedAgain(entry);
    const listing = await this.restOf(entry, install, person, jobs);
    return {
      ...listing,
      operations: operationsOf(entry.description).filter((operation) =>
        admin
          ? true
          : mayUse(
              operation.roles,
              listing.roles,
              listing.declaredRoles.map((role) => role.key),
            ),
      ),
      skills: entry.manifest?.skills === undefined ? null : `/api/v1/plugins/${key}/skills`,
      boardDefaults:
        entry.manifest?.board.defaults === undefined
          ? null
          : {
              key: entry.manifest.board.defaults.key,
              name: entry.manifest.board.defaults.name,
              description: entry.manifest.board.defaults.description,
              // The mark the manifest names for it (ADR-0155): an icon this console's pack does
              // not have, or a colour it does not know, is none here, a plugin written for a
              // later console say.
              color: colorOf(entry.manifest.board.defaults.color),
              glyph: isIconName(entry.manifest.board.defaults.glyph)
                ? entry.manifest.board.defaults.glyph
                : null,
            },
      settings: await this.settingsOf(entry, install, admin),
      settingGroups: (entry.manifest?.settingGroups ?? []).map((group) => ({
        key: group.key,
        name: group.name,
        description: group.description ?? null,
      })),
      grants: admin
        ? (await listGrants(this.options.database, workspace.id, key)).map((grant) =>
            this.restGrant(grant),
          )
        : null,
      // How the grants a plugin asks for stand is the administrator's to read, as the grants are.
      ...(admin ? { asks: await this.asksOf(entry, workspace.id) } : {}),
      events: `/api/v1/plugins/${key}/events`,
      needsTimeZone: await this.needsTimeZone(entry, workspace),
      // What the plugin forgets, and when, for the administrator who turns it on to read.
      keeps: (entry.description?.collections ?? []).flatMap((collection) =>
        collection.retention === null || collection.retention === undefined
          ? []
          : [{ collection: collection.name, days: collection.retention.days }],
      ),
      jobs: this.jobsOf(entry, install, jobs),
    };
  }

  /**
   * Whether the plugin reads a time of day while the workspace has no time zone: a job at a
   * time, or a `time` setting, which then run on UTC with nobody having said so.
   */
  private async needsTimeZone(entry: Entry, workspace: WorkspaceRecord): Promise<boolean> {
    const readsTime =
      Object.values(entry.description?.jobs ?? {}).some((job) => job.at !== null) ||
      (entry.manifest?.settings ?? []).some((setting) => setting.type === "time");
    if (!readsTime) {
      return false;
    }
    const settings = await readWorkspaceSettings(this.options.database, workspace.id);
    return settings.timeZone === null;
  }

  /** The plugin, able to run, its module asked for once more where it did not load and its minute is over. */
  private async loadedFor(
    key: string,
  ): Promise<Entry & { manifest: PluginManifest; description: PluginDescription }> {
    const attempt = this.loadedAgain(this.entryOf(key));
    if (attempt !== undefined) {
      // As long as a call waits for a place among the hosts; the attempt goes on beside it.
      const enough = Promise.withResolvers<void>();
      const timer = setTimeout(enough.resolve, HOST_PLACE_WAIT_MS);
      await Promise.race([attempt, enough.promise]);
      clearTimeout(timer);
    }
    return this.runnable(key);
  }

  /** The plugin, able to run: read, loaded, and with the key given. */
  private runnable(
    key: string,
  ): Entry & { manifest: PluginManifest; description: PluginDescription } {
    const entry = this.entryOf(key);
    if (entry.manifest === undefined || entry.description === undefined) {
      throw new PluginRefusal(
        "plugin.unavailable",
        `the plugin cannot run: ${inWords(problemsOf(entry, this.options.discovery))}`,
      );
    }
    return entry as Entry & { manifest: PluginManifest; description: PluginDescription };
  }

  /** The values as they are kept, once each is one that the settings the manifest declares take. */
  private takenSettings(
    manifest: PluginManifest,
    sent: Readonly<Record<string, unknown>>,
  ): Readonly<Record<string, unknown>> {
    const values = Object.fromEntries(
      Object.entries(sent).map(([key, value]) => [key, asTaken(value)]),
    );
    for (const [key, value] of Object.entries(values)) {
      const setting = manifest.settings.find((candidate) => candidate.key === key);
      if (setting === undefined) {
        throw new PluginRefusal("plugin.invalid_args", `${key} is not a setting of the plugin`);
      }
      const problem = settingProblem(setting, value);
      if (problem !== undefined) {
        throw new RefusedValue(problem);
      }
    }
    return values;
  }

  /** What a required setting that is not set, nor defaulted, is called; nothing when all are there. */
  private async missingRequired(
    entry: Entry & { manifest: PluginManifest },
    settings: Readonly<Record<string, unknown>>,
  ): Promise<string | undefined> {
    const workspace = await this.options.workspace();
    const secrets = new Set(
      (await listSecrets(this.options.database, workspace.id, entry.key)).map(
        (secret) => secret.name,
      ),
    );
    for (const setting of entry.manifest.settings) {
      if (setting.required !== true) {
        continue;
      }
      if (
        setting.type === "secret"
          ? !secrets.has(setting.key)
          : settings[setting.key] === undefined && setting.default === undefined
      ) {
        return setting.key;
      }
    }
    return undefined;
  }

  private consoleCaller(entry: Entry & { manifest: PluginManifest }): PluginCaller {
    return { kind: "console", roles: Object.keys(entry.manifest.roles), project: null };
  }

  /** The language an administrator set for the workspace (ADR-0081); `null` where none is set. */
  private async workspaceLanguageSet(): Promise<string | null> {
    const workspace = await this.options.workspace();
    return (await readWorkspaceSettings(this.options.database, workspace.id)).language;
  }

  /**
   * The language a call runs in for whoever has none of their own, the console's own calls
   * included (ADR-0081): the workspace's, else the first the console speaks.
   */
  private async workspaceLanguage(): Promise<string> {
    return (await this.workspaceLanguageSet()) ?? CONSOLE_LANGUAGES[0];
  }

  private async infoOf(entry: Entry, install: PluginInstallRecord): Promise<PluginInfo> {
    const workspace = await this.options.workspace();
    const board =
      install.boardProjectId === undefined
        ? undefined
        : await findProjectBrief(this.options.database, workspace.id, install.boardProjectId);
    const settings: Record<string, unknown> = {};
    for (const setting of entry.manifest?.settings ?? []) {
      if (setting.type === "secret") {
        continue;
      }
      const value = install.settings[setting.key] ?? setting.default;
      if (value !== undefined) {
        settings[setting.key] = value;
      }
    }
    return {
      key: entry.key,
      version: entry.version,
      dataVersion: install.dataVersion,
      settings,
      capabilities: [...install.consent],
      board: board === undefined ? null : { id: board.id, key: board.key },
      projects: install.projects === "all" ? "all" : [...install.projects],
      grants: await grantsHeldByPlugin(this.options.database, workspace.id, entry.key),
    };
  }

  private host(): PluginHost {
    if (this.options.suspended === true) {
      throw new PluginsSuspendedError();
    }
    const host = this.options.host;
    if (host === undefined) {
      throw new PluginRefusal("plugin.unavailable", "the console has no plugin host");
    }
    return host;
  }

  /** Consent holds every capability the plugin requires, and nothing it does not ask (ADR-0060). */
  private checkConsent(
    manifest: PluginManifest,
    consent: readonly string[],
    named: readonly string[] = consent,
  ): void {
    const missing = manifest.capabilities.filter((capability) => !consent.includes(capability));
    if (missing.length > 0) {
      throw new PluginRefusal(
        "plugin.needs_consent",
        `consent names every capability the plugin requires; missing: ${missing.join(", ")}`,
      );
    }
    const asked = capabilitiesAsked(manifest);
    const unknown = named.filter((capability) => !asked.includes(capability));
    if (unknown.length > 0) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `consent names ${unknown.join(", ")}, which the plugin does not ask`,
      );
    }
  }

  /** Enables a plugin: consent, the board, the projects, the settings, then `onEnable`. An administrator's. */
  async enable(
    key: string,
    input: RestPluginEnableInput,
    by: Administrator,
  ): Promise<RestPluginDetail> {
    const entry = await this.loadedFor(key);
    const { manifest } = entry;
    const workspace = await this.options.workspace();
    const database = this.options.database;
    const now = this.options.clock.now();
    this.checkConsent(manifest, input.consent);
    // One plugin more turned on, where the workspace has as many on as it may (ADR-0365).
    await roomForPlugin(database, workspace.id, key, this.options.pluginsAtMost?.());
    if (manifest.capabilities.includes("storage:sql") && !this.sqlAvailable) {
      throw new PluginRefusal(
        "plugin.unavailable",
        "storage:sql is not available in this deployment",
      );
    }
    for (const [required, range] of Object.entries(manifest.requires)) {
      const other = this.entries.get(required);
      const install = await this.installOf(workspace.id, required);
      if (other === undefined || install?.state !== "enabled") {
        throw new PluginRefusal(
          "plugin.requires",
          `the plugin requires ${required}, which is not enabled`,
        );
      }
      if (!satisfiesRange(other.version, range)) {
        throw new PluginRefusal(
          "plugin.requires",
          `the plugin requires ${required} ${range}; ${other.version} is installed`,
        );
      }
    }
    let boardProjectId: string | undefined;
    if (manifest.board.needs === "none") {
      if (input.board !== null) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          "the plugin puts nothing on a board; board is null",
        );
      }
    } else if (input.board === null) {
      if (manifest.board.needs === "required") {
        throw new PluginRefusal(
          "plugin.invalid_args",
          "the plugin needs a board project: one to make, or one that exists",
        );
      }
    } else if ("create" in input.board) {
      const project = await createProject(database, {
        workspaceId: workspace.id,
        actor: by.actor,
        person: by.person,
        project: { ...input.board.create, visibility: "private" },
        now,
      });
      boardProjectId = project.id;
    } else {
      const project = await findProjectFor(database, workspace.id, input.board.project, by.person);
      if (project === undefined) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          `the project ${input.board.project} was not found`,
        );
      }
      // A plugin is given no board it could not write on (ADR-0193): the refusal is the one a
      // write there has, whose words say what brings the project back.
      if (project.archivedAt !== undefined) {
        throw new ProjectArchivedError();
      }
      boardProjectId = project.id;
    }
    if (input.projects !== "all") {
      for (const projectKey of input.projects) {
        if ((await findProjectFor(database, workspace.id, projectKey, by.person)) === undefined) {
          throw new PluginRefusal("plugin.invalid_args", `the project ${projectKey} was not found`);
        }
      }
    }
    const current = await this.installOf(workspace.id, key);
    const given = this.takenSettings(manifest, input.settings ?? {});
    const settings = settingsWith(current?.settings ?? {}, given);
    const required = await this.missingRequired(entry, settings);
    if (required !== undefined) {
      throw new PluginRefusal("plugin.invalid_args", `the setting ${required} is required`);
    }
    const enabled = current?.state === "enabled";
    const provision = async (): Promise<void> => {
      try {
        await this.provisionSql(entry);
      } catch (error) {
        // One that is enabled answers on the schema it has, and a lock is no reason to end that.
        if (enabled && error instanceof MigrationsWaitRefusal) {
          this.keepSchemaProblem(entry, error);
          this.retrySchemasLater();
          throw new MigrationsWaitRefusal(
            error.code,
            `${error.message}; the plugin stays enabled as it was, and the console tries its migrations again by itself`,
          );
        }
        await disableInstall(database, {
          workspaceId: workspace.id,
          key,
          actor: by.actor,
          now: this.options.clock.now(),
        });
        throw error;
      }
    };
    // Before anything of a plugin that is enabled changes, so that refused it is as it was; one
    // that is not is kept as an install first, which says what became of it.
    const schema = input.consent.includes("storage:sql");
    if (schema && enabled) {
      await provision();
    }
    const install = await enableInstall(database, {
      workspaceId: workspace.id,
      key,
      packageName: entry.packageName,
      version: entry.version,
      dataVersion: current?.dataVersion ?? manifest.dataVersion,
      consent: input.consent,
      boardProjectId,
      projects: input.projects,
      settings,
      name: manifest.name.en ?? key,
      actor: by.actor,
      now,
    });
    if (schema && !enabled) {
      await provision();
    }
    // Its hooks begin at the end of the streams: a plugin is not told of everything that ever
    // happened. The settled end (ADR-0125), so that an event under way now is its to hear of;
    // where this process never saw a stream settle and a writer is under way, the dispatcher's
    // next pass begins it. One that was on before keeps its place in the console's stream, from
    // which it is told of the members erased meanwhile (ADR-0353), and is never forgotten there.
    const stood = await readCursor(database, workspace.id, key);
    const consoleAfter = stood?.consoleAfter ?? (await settledEnd(database, "console"));
    const pluginAfter =
      (await settledEnd(database, "plugin")) ??
      (stood === undefined ? undefined : await highestCommitted(database, "plugin"));
    if (consoleAfter !== undefined && pluginAfter !== undefined) {
      await beginCursor(database, {
        workspaceId: workspace.id,
        key,
        consoleAfter,
        pluginAfter,
        now: this.options.clock.now(),
      });
    }
    if (entry.description.onEnable) {
      const result = await this.callInto(install, {
        kind: "enable",
        payload: null,
        info: await this.infoOf(entry, install),
        caller: this.consoleCaller(entry),
        language: await this.workspaceLanguage(),
        timeoutMs: this.options.timeouts?.lifecycle ?? PLUGIN_LIFECYCLE_MS,
      });
      if (!result.ok) {
        await disableInstall(database, {
          workspaceId: workspace.id,
          key,
          actor: by.actor,
          now: this.options.clock.now(),
        });
        throw new PluginRefusal(
          result.error.code,
          `the plugin could not be enabled: ${result.error.message}`,
        );
      }
    }
    // Whatever its board was told before is over with this.
    this.told.by.over(this.told.as(key));
    this.options.logger.info({ person: by.person.id, plugin: key }, "plugin enabled");
    const detail = await this.get(key, by.person);
    if (detail === undefined) {
      throw new Error("the plugin vanished while being enabled");
    }
    return detail;
  }

  /**
   * Disables a plugin: `onDisable` runs, then nothing of it does; its data stays. An
   * administrator's. The state is the one kept, not the one `met` here: a plugin that waits for
   * consent in this process may run in another, by the version before, and is ended there too.
   */
  async disable(key: string, by: Administrator): Promise<RestPluginDetail> {
    const workspace = await this.options.workspace();
    const install = await findInstall(this.options.database, workspace.id, key);
    // One whose package is gone is turned off as any other: it is on for a process that has it.
    const entry =
      this.entries.get(key) ?? (install === undefined ? this.entryOf(key) : goneOf(install));
    if (install === undefined || install.state === "disabled") {
      throw new PluginRefusal("plugin.disabled", "the plugin is not enabled");
    }
    for (const [required, other] of this.entries) {
      if (required !== key && other.manifest !== undefined && key in other.manifest.requires) {
        const dependent = await findInstall(this.options.database, workspace.id, required);
        if (dependent?.state === "enabled") {
          throw new PluginRefusal(
            "plugin.required_by",
            `the plugin ${required} requires this one; disable it first`,
          );
        }
      }
    }
    if (
      entry.description?.onDisable &&
      this.options.host !== undefined &&
      install.state === "enabled"
    ) {
      const result = await this.callInto(install, {
        kind: "disable",
        payload: null,
        info: await this.infoOf(entry, install),
        caller: this.consoleCaller(entry as Entry & { manifest: PluginManifest }),
        language: await this.workspaceLanguage(),
        timeoutMs: this.options.timeouts?.lifecycle ?? PLUGIN_LIFECYCLE_MS,
      });
      if (!result.ok) {
        this.options.logger.warn(
          { plugin: key, code: result.error.code },
          "onDisable failed; the plugin is disabled all the same",
        );
      }
    }
    await disableInstall(this.options.database, {
      workspaceId: workspace.id,
      key,
      actor: by.actor,
      now: this.options.clock.now(),
    });
    this.told.by.over(this.told.as(key));
    // Whatever became of `onDisable`: nothing of a plugin that is off is left in memory or goes on.
    await this.options.host?.rest(key);
    this.options.logger.info({ person: by.person.id, plugin: key }, "plugin disabled");
    const detail = await this.get(key, by.person);
    if (detail === undefined) {
      throw new Error("the plugin vanished while being disabled");
    }
    return detail;
  }

  /**
   * Changes which of the optional capabilities an enabled plugin holds (ADR-0060); those it
   * requires stay. The ones named to change are laid on what it holds as that is written. What it
   * no longer holds is refused from its next call on. An administrator's.
   */
  async updateConsent(
    key: string,
    change: RestPluginConsentPatch,
    by: Administrator,
  ): Promise<RestPluginDetail> {
    const { manifest } = this.runnable(key);
    const turned = new Map(Object.entries(change.optional ?? {}));
    const consentOn = (held: readonly string[]): readonly string[] => {
      const consent = change.consent ?? [
        // One no version asks any more goes with the first change, as it does where all are named.
        ...held.filter((one) => turned.get(one) ?? capabilitiesAsked(manifest).includes(one)),
        ...[...turned].flatMap(([one, on]) => (on && !held.includes(one) ? [one] : [])),
      ];
      this.checkConsent(manifest, consent, [...consent, ...turned.keys()]);
      return consent;
    };
    if (change.consent !== undefined) {
      consentOn([]);
    }
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (install?.state !== "enabled") {
      throw new PluginRefusal(
        "plugin.disabled",
        "the plugin is not enabled; what it holds is said when enabling it",
      );
    }
    await updateInstallConsent(this.options.database, {
      workspaceId: workspace.id,
      key,
      consentOn,
      actor: by.actor,
      now: this.options.clock.now(),
    });
    const detail = await this.get(key, by.person);
    if (detail === undefined) {
      throw new Error("the plugin vanished while its capabilities changed");
    }
    return detail;
  }

  /** Changes the settings an administrator may set; `null` clears one. */
  async updateSettings(
    key: string,
    sent: Readonly<Record<string, unknown>>,
    by: Administrator,
  ): Promise<RestPluginDetail> {
    const entry = this.entryOf(key);
    if (entry.manifest === undefined) {
      throw new PluginRefusal(
        "plugin.unavailable",
        `the plugin cannot be configured: ${inWords(problemsOf(entry, this.options.discovery))}`,
      );
    }
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (install === undefined) {
      throw new PluginRefusal(
        "plugin.disabled",
        "the plugin has not been enabled yet; enable it with its settings",
      );
    }
    const values = this.takenSettings(entry.manifest, sent);
    if (Object.keys(values).length > 0) {
      await updateInstallSettings(this.options.database, {
        workspaceId: workspace.id,
        key,
        values,
        actor: by.actor,
        now: this.options.clock.now(),
      });
    }
    const detail = await this.get(key, by.person);
    if (detail === undefined) {
      throw new Error("the plugin vanished while being configured");
    }
    return detail;
  }

  private secretSetting(entry: Entry, name: string): PluginSetting {
    const setting = entry.manifest?.settings.find((candidate) => candidate.key === name);
    if (setting === undefined || setting.type !== "secret") {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `${name} is not a secret setting of the plugin`,
      );
    }
    return setting;
  }

  /**
   * A secret setting named with the key of its value where it keeps one per key (ADR-0111), and
   * with none where it keeps one value: the key as it is spelled, or the call is refused.
   */
  private keyedSetting(
    entry: Entry,
    name: string,
    key: unknown,
  ): { readonly setting: PluginSetting; readonly key: string | undefined } {
    const setting = this.secretSetting(entry, name);
    if (setting.keyed === undefined) {
      if (key !== undefined) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          `the secret ${name} keeps one value, under no key`,
        );
      }
      return { setting, key: undefined };
    }
    if (key === undefined) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `the secret ${name} keeps a value per key: name the key`,
      );
    }
    if (!isPluginSecretKey(key)) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `the key of ${name} is letters, digits, _ and -, up to 64`,
      );
    }
    return { setting, key };
  }

  /**
   * Seals a secret for the plugin, under `under` for a keyed one (ADR-0111); its value is never
   * read back by any route. A key the secret does not keep, where it keeps as many as its bound,
   * is refused.
   */
  async setSecret(
    key: string,
    name: string,
    value: string,
    by: Administrator,
    under?: string,
  ): Promise<void> {
    const entry = this.entryOf(key);
    const named = this.keyedSetting(entry, name, under);
    const secrets = this.options.secrets;
    if (secrets === undefined) {
      throw new PluginRefusal(
        "plugin.unavailable",
        "this deployment keeps no secret to seal with (AUTH_SECRET)",
      );
    }
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    const input = {
      workspaceId: workspace.id,
      key,
      name,
      sealed: secrets.seal("plugin-secret", value),
      actor: by.actor,
      now: this.options.clock.now(),
      boardProjectId: install?.boardProjectId,
    };
    if (named.key === undefined || named.setting.keyed === undefined) {
      await setSecret(this.options.database, input);
      return;
    }
    const kept = await setKeyedSecret(this.options.database, {
      ...input,
      under: named.key,
      max: named.setting.keyed.max,
    });
    if (!kept) {
      throw new PluginRefusal(
        "plugin.too_many",
        `the secret ${name} keeps ${named.setting.keyed.max} keys at most`,
      );
    }
  }

  async removeSecret(key: string, name: string, by: Administrator, under?: string): Promise<void> {
    const entry = this.entryOf(key);
    const named = this.keyedSetting(entry, name, under);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    const input = {
      workspaceId: workspace.id,
      key,
      name,
      actor: by.actor,
      now: this.options.clock.now(),
      boardProjectId: install?.boardProjectId,
    };
    const removed =
      named.key === undefined
        ? await removeSecret(this.options.database, input)
        : await removeKeyedSecret(this.options.database, { ...input, under: named.key });
    if (!removed) {
      throw new PluginRefusal(
        "plugin.not_found",
        named.key === undefined
          ? `the secret ${name} is not set`
          : `the secret ${name} keeps nothing under ${named.key}`,
      );
    }
  }

  async grants(key: string): Promise<RestPluginGrant[]> {
    this.entryOf(key);
    const workspace = await this.options.workspace();
    return (await listGrants(this.options.database, workspace.id, key)).map((grant) =>
      this.restGrant(grant),
    );
  }

  /** Grants a role of the plugin to a person, to a project's members, or to everyone. */
  async grant(
    key: string,
    input: {
      readonly role: string;
      readonly person?: string | undefined;
      readonly project?: string | undefined;
      /** Another plugin, by key, to hold the role as itself (ADR-0072). */
      readonly plugin?: string | undefined;
      /** A team, by id, whose members hold the role (ADR-0073). */
      readonly team?: string | undefined;
      readonly everyone?: boolean | undefined;
    },
    by: Administrator,
  ): Promise<RestPluginGrant> {
    const entry = this.entryOf(key);
    if (entry.manifest === undefined || !(input.role in entry.manifest.roles)) {
      throw new PluginRefusal("plugin.invalid_args", `${input.role} is not a role of the plugin`);
    }
    const workspace = await this.options.workspace();
    let projectId: string | undefined;
    if (input.project !== undefined) {
      const project = await findProjectFor(
        this.options.database,
        workspace.id,
        input.project,
        by.person,
      );
      if (project === undefined) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          `the project ${input.project} was not found`,
        );
      }
      projectId = project.id;
    }
    if (input.plugin !== undefined && (input.plugin === key || !this.entries.has(input.plugin))) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        input.plugin === key
          ? "a plugin holds its own roles already"
          : `the plugin ${input.plugin} is not installed`,
      );
    }
    // A team is named by its key (ADR-0074), and held by its id.
    let teamId: string | undefined;
    if (input.team !== undefined) {
      const team = await findTeam(this.options.database, workspace.id, input.team);
      if (team === undefined) {
        throw new PluginRefusal("plugin.invalid_args", `the team ${input.team} was not found`);
      }
      teamId = team.id;
    }
    const install = await this.installOf(workspace.id, key);
    const grant = await addGrant(this.options.database, {
      workspaceId: workspace.id,
      key,
      role: input.role,
      personId: input.person,
      projectId,
      grantee: input.plugin,
      teamId,
      everyone: input.everyone === true,
      actor: by.actor,
      now: this.options.clock.now(),
      boardProjectId: install?.boardProjectId,
    });
    return this.restGrant(grant);
  }

  async revoke(key: string, grantId: string, by: Administrator): Promise<RestPluginGrant> {
    this.entryOf(key);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    const grant = await removeGrant(this.options.database, {
      workspaceId: workspace.id,
      key,
      grantId,
      actor: by.actor,
      now: this.options.clock.now(),
      boardProjectId: install?.boardProjectId,
    });
    return this.restGrant(grant);
  }

  /**
   * The plugin's events as `reader` may read them (`pluginEventReadableBy`), newest first; of
   * one kind where one is named.
   */
  async events(
    key: string,
    reader: PersonRecord,
    page: { readonly limit: number; readonly offset: number; readonly kind?: string | undefined },
  ): Promise<{ readonly items: EventRecord[]; readonly more: boolean }> {
    // Of one whose package is gone too: what it did stands, and why it stopped is among it.
    const workspace = await this.options.workspace();
    return listEventsOfPlugin(this.options.database, workspace.id, key, reader, page);
  }

  /**
   * Runs a command or a query as a person: the plugin enabled, the person in a role it names,
   * the arguments as the definition has them; a command leaves its event however it ends.
   */
  async invoke(
    key: string,
    kind: "command" | "query",
    name: string,
    sent: Readonly<Record<string, unknown>>,
    by: Invoker,
  ): Promise<Invocation> {
    const entry = await this.loadedFor(key);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (install?.state !== "enabled") {
      throw notEnabled(install);
    }
    const operation = (kind === "command" ? entry.description.commands : entry.description.queries)[
      name
    ];
    if (operation === undefined) {
      throw new PluginRefusal("plugin.not_found", `the plugin has no ${kind} ${name}`);
    }
    const held = await this.rolesOf(key, by.person);
    if (!mayUse(operation.roles, held, Object.keys(entry.manifest.roles))) {
      throw new PluginRefusal(
        "plugin.forbidden",
        `the ${kind} ${name} needs a role you do not hold in the plugin`,
      );
    }
    // A secret is what it is: what it holds is nobody's to mend.
    const args = Object.fromEntries(
      Object.entries(sent).map(([name, value]) => [
        name,
        Object.hasOwn(operation.args, name) && operation.args[name]?.secret === true
          ? value
          : asTaken(value),
      ]),
    );
    const problem = argsFault(operation.args, args);
    if (problem !== undefined) {
      throw new RefusedValue(problem);
    }
    // A person who may be anyone (ADR-0185) is one for whoever holds a role the operation
    // names by more than every member does, in a plugin that holds the whole directory now;
    // asked only where an argument says so, and decided before any login is looked up.
    const anyone =
      Object.values(operation.args).some((one) => one.anyone === true || one.of?.anyone === true) &&
      namesAnyone({
        consent: install.consent,
        required: operation.roles,
        apart: await this.rolesApart(key, by.person),
        admin: configuresPlugins(by.person),
      });
    const payload = await this.resolveArgs(key, operation.args, args, by, anyone);
    const info = await this.infoOf(entry, install);
    const caller: PluginCaller = {
      kind: "person",
      person: {
        id: by.person.id,
        login: by.person.login,
        name: by.person.name ?? null,
        language: by.language,
        admin: configuresPlugins(by.person),
      },
      agent: by.agent ?? null,
      roles: held,
      run: by.run ?? null,
      project:
        by.project === undefined
          ? null
          : { id: by.project.id, key: by.project.key, name: by.project.name },
    };
    const call: PluginCall = {
      kind,
      name,
      payload,
      info,
      caller,
      language: by.language,
      timeoutMs:
        kind === "command"
          ? (this.options.timeouts?.command ?? PLUGIN_COMMAND_MS)
          : (this.options.timeouts?.query ?? PLUGIN_QUERY_MS),
    };
    const startedAt = performance.now();
    const result = await this.callInto(install, call);
    const durationMs = performance.now() - startedAt;
    const outcome = this.outcomeOf(result);
    this.options.logger.info(
      {
        plugin: key,
        kind,
        name,
        person: by.person.id,
        agent: by.agent,
        outcome,
        code: result.ok ? undefined : result.error.code,
        durationMs: Math.round(durationMs),
      },
      "plugin call",
    );
    if (kind === "command") {
      await recordPluginCommand(this.options.database, {
        workspaceId: workspace.id,
        key,
        projectId: install.boardProjectId,
        actor: by.actor,
        runId: by.run?.id,
        command: name,
        outcome,
        code: result.ok ? undefined : result.error.code,
        durationMs,
        args: hiddenArgs(operation.args, args),
        now: this.options.clock.now(),
      });
    }
    if (!result.ok) {
      throw refusalOf(result.error);
    }
    const board =
      install.boardProjectId === undefined
        ? undefined
        : await findProjectBrief(this.options.database, workspace.id, install.boardProjectId);
    const project = board?.key ?? null;
    if (kind === "query") {
      return { kind, text: "", data: result.value, waiting: null, project };
    }
    const value = (result.value ?? {}) as { text?: unknown; data?: unknown; waiting?: unknown };
    const waiting = typeof value.waiting === "string" ? value.waiting : null;
    // A decision waits in the project it was raised in, the board or another the plugin is on,
    // told as the caller reaches the decision (ADR-0068); nowhere where they do not reach it, or
    // where what the plugin named is no decision.
    const reached =
      waiting === null
        ? undefined
        : await findDecisionReachable(this.options.database, workspace.id, waiting, by.person);
    return {
      kind,
      text: typeof value.text === "string" ? value.text : "",
      data: value.data ?? null,
      waiting,
      project: waiting === null ? project : (reached?.project.key ?? null),
    };
  }

  /**
   * A command or a query by the words as typed (docs/specs/plugins/rest-and-command.md, "The
   * command"): the first word names it, among the commands and the queries alike; the rest is
   * parsed against its arguments, with the handles of the files uploaded for it, and then checked
   * as any call is.
   */
  async invokeArgv(
    key: string,
    argv: readonly string[],
    files: readonly string[],
    by: Invoker,
  ): Promise<Invocation> {
    const [name, ...words] = argv;
    if (name === undefined || name.startsWith("-")) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        "the first word names the command or the query",
      );
    }
    const entry = await this.loadedFor(key);
    const commands = entry.description.commands;
    const queries = entry.description.queries;
    const found = Object.hasOwn(commands, name)
      ? { kind: "command" as const, operation: commands[name] }
      : Object.hasOwn(queries, name)
        ? { kind: "query" as const, operation: queries[name] }
        : undefined;
    if (found?.operation === undefined) {
      throw new PluginRefusal("plugin.not_found", `the plugin has no command or query ${name}`);
    }
    const parsed = parseArgv(found.operation.args, words, files);
    if (parsed.problem !== undefined) {
      throw new PluginRefusal("plugin.invalid_args", parsed.problem);
    }
    return this.invoke(key, found.kind, name, parsed.values ?? {}, by);
  }

  /**
   * The arguments as `run` receives them: a person by login, or `me`, as one the caller may see,
   * or as anyone of the workspace where the argument says so and `anyone` holds for this caller
   * (ADR-0185); a project by key as one they may see; a file by the handle of an upload of
   * theirs for this plugin; everything else as checked. The first that resolves to nothing is
   * the refusal.
   */
  private async resolveArgs(
    key: string,
    definitions: Readonly<Record<string, ArgDescription>>,
    values: Readonly<Record<string, unknown>>,
    by: Invoker,
    anyone: boolean,
  ): Promise<Record<string, unknown>> {
    const resolved: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(values)) {
      const description = definitions[name];
      if (description === undefined || value === undefined) {
        continue;
      }
      const of = description.of;
      resolved[name] =
        description.type === "list" && of !== undefined && Array.isArray(value)
          ? await Promise.all(
              value.map((item, index) =>
                this.resolveArg(key, `${name}[${index}]`, of, item, by, anyone),
              ),
            )
          : await this.resolveArg(key, name, description, value, by, anyone);
    }
    return resolved;
  }

  private async resolveArg(
    key: string,
    name: string,
    description: ArgDescription,
    value: unknown,
    by: Invoker,
    anyone: boolean,
  ): Promise<unknown> {
    const workspace = await this.options.workspace();
    switch (description.type) {
      case "person": {
        const login = typeof value === "string" ? value : "";
        if (login === "me") {
          return { id: by.person.id, login: by.person.login, name: by.person.name ?? null };
        }
        // Among everyone only where the argument says so and the caller's role opens the
        // directory (ADR-0185); else in the caller's view, where a login nobody has and one the
        // caller may not see are refused in the same words.
        const wide = anyone && description.anyone === true;
        const settings = await readWorkspaceSettings(this.options.database, workspace.id);
        const [person] = await listPeople(this.options.database, workspace.id, {
          visible: wide ? sql`true` : personVisibleTo(by.person, settings),
          login,
        });
        if (person === undefined) {
          throw new PluginRefusal(
            "plugin.invalid_args",
            wide
              ? `${name}: no person ${login} in the workspace`
              : `${name}: no person ${login} you may see`,
          );
        }
        return { id: person.id, login: person.login, name: person.name ?? null };
      }
      case "project": {
        const projectKey = typeof value === "string" ? value : "";
        const project = await findProjectFor(
          this.options.database,
          workspace.id,
          projectKey,
          by.person,
        );
        if (project === undefined) {
          throw new PluginRefusal(
            "plugin.invalid_args",
            `${name}: no project ${projectKey} you may see`,
          );
        }
        return { id: project.id, key: project.key, name: project.name };
      }
      case "file": {
        const handle = typeof value === "string" ? value : "";
        const upload = await this.store().uploadOf(workspace.id, key, handle, by.person.id);
        if (upload === undefined) {
          throw new PluginRefusal(
            "plugin.invalid_args",
            `${name}: not a file you uploaded for this plugin within the hour`,
          );
        }
        return upload;
      }
      default:
        return value;
    }
  }

  /**
   * An inbound request to an endpoint of the plugin (docs/specs/plugins/server-module.md, "The
   * server module"): a person's, held to the roles the endpoint names; or a webhook's, run as the
   * console with every role, which the plugin verifies itself with the secret the definition names,
   * and held to the rate bound. The request's headers are cut to the content type and those the
   * definition names before anything reaches the plugin.
   */
  async callEndpoint(
    key: string,
    name: string,
    request: EndpointRequest,
    by: Invoker | undefined,
  ): Promise<EndpointResponse> {
    const entry = await this.loadedFor(key);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (install?.state !== "enabled") {
      throw notEnabled(install);
    }
    if (!install.consent.includes("endpoints")) {
      throw new PluginRefusal(
        "plugin.forbidden",
        "the plugin has not been given the capability endpoints",
      );
    }
    const endpoint = entry.description.endpoints[name];
    if (endpoint === undefined) {
      throw new PluginRefusal("plugin.not_found", `the plugin has no endpoint ${name}`);
    }
    if (!endpoint.methods.includes(request.method)) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `the endpoint ${name} takes ${endpoint.methods.join(", ")}`,
      );
    }
    let caller: PluginCaller;
    if (endpoint.auth === "person") {
      if (by === undefined) {
        throw new PluginRefusal(
          "plugin.forbidden",
          "the endpoint takes a person's request: sign in, or present a token",
        );
      }
      const held = await this.rolesOf(key, by.person);
      if (!mayUse(endpoint.roles, held, Object.keys(entry.manifest.roles))) {
        throw new PluginRefusal(
          "plugin.forbidden",
          `the endpoint ${name} needs a role you do not hold in the plugin`,
        );
      }
      caller = {
        kind: "person",
        person: {
          id: by.person.id,
          login: by.person.login,
          name: by.person.name ?? null,
          language: by.language,
          admin: configuresPlugins(by.person),
        },
        agent: by.agent ?? null,
        roles: held,
        run: by.run ?? null,
        project:
          by.project === undefined
            ? null
            : { id: by.project.id, key: by.project.key, name: by.project.name },
      };
    } else {
      if (!this.webhooks.take(key)) {
        throw new PluginRefusal(
          "plugin.rate_limited",
          `the plugin takes ${this.options.webhooksPerMinute ?? PLUGIN_WEBHOOKS_PER_MINUTE} webhook requests a minute`,
        );
      }
      caller = this.consoleCaller(entry);
    }
    const kept = new Set(["content-type", ...endpoint.headers]);
    const headers = Object.fromEntries(
      Object.entries(request.headers).filter(
        ([header, value]) =>
          kept.has(header.toLowerCase()) && !carriesConsoleCredential(header, value),
      ),
    );
    const info = await this.infoOf(entry, install);
    const call: PluginCall = {
      kind: "endpoint",
      name,
      payload: { ...request, headers },
      info,
      caller,
      language: by?.language ?? (await this.workspaceLanguage()),
      timeoutMs: this.options.timeouts?.endpoint ?? PLUGIN_ENDPOINT_MS,
    };
    const startedAt = performance.now();
    const result = await this.callInto(install, call);
    this.options.logger.info(
      {
        plugin: key,
        kind: "endpoint",
        name,
        method: request.method,
        auth: endpoint.auth,
        person: by?.person.id,
        agent: by?.agent,
        outcome: this.outcomeOf(result),
        code: result.ok ? undefined : result.error.code,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "plugin call",
    );
    if (!result.ok) {
      throw refusalOf(result.error);
    }
    return responseOf(result.value);
  }

  /**
   * Who runs a command (docs/specs/plugins/context.md, "The context"): the person, the agent where
   * a token acts, the project the call is on as the caller may see it, their open run in the
   * plugin's board project, and their language. One open run there is theirs; with several,
   * `run` says which, else none is named. A plugin with no board project is told of no run: the
   * project a call is on is one it may not be placed on, and a call takes it nowhere it is not
   * (ADR-0080).
   */
  async invokerOf(
    key: string,
    caller: Caller,
    options: { readonly project?: string | undefined; readonly run?: string | undefined } = {},
  ): Promise<Invoker> {
    const workspace = await this.options.workspace();
    const { person, token } = caller;
    let project: ProjectView | undefined;
    if (options.project !== undefined) {
      project = await findProjectFor(this.options.database, workspace.id, options.project, person);
      if (project === undefined) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          `project: no project ${options.project} you may see`,
        );
      }
    }
    const install = await this.installOf(workspace.id, key);
    const board = install?.boardProjectId;
    let run: Invoker["run"];
    if (board !== undefined) {
      const { items } = await listRuns(
        this.options.database,
        { workspaceId: workspace.id, projectId: board },
        {
          open: true,
          ...(token === undefined ? { personId: person.id } : { tokenId: token.id }),
          brief: true,
          limit: LIST_LIMIT,
        },
      );
      const chosen =
        options.run === undefined
          ? items.length === 1
            ? items[0]
            : undefined
          : items.find((candidate) => candidate.id === options.run);
      if (options.run !== undefined && chosen === undefined) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          "run: not an open run of yours in the plugin's board project",
        );
      }
      run = chosen === undefined ? undefined : { id: chosen.id, taskNumber: chosen.taskNumber };
    } else if (options.run !== undefined) {
      throw new PluginRefusal("plugin.invalid_args", "run: the plugin has no board project");
    }
    return {
      person,
      actor: token === undefined ? { id: person.id } : { id: person.id, agent: token.name },
      agent: token?.name,
      run,
      project,
      language:
        (await languageOf(this.options.database, person.id)) ?? (await this.workspaceLanguage()),
    };
  }

  /**
   * The plugins named after the rules (docs/specs/plugins/rest-and-command.md, "The command"): in a
   * project, the enabled plugins bound to it, as their board project or on it, that the person
   * holds a role in; at the workspace, every enabled plugin they may use. By key.
   */
  async forRules(
    person: PersonRecord,
    project: { readonly id: string; readonly key: string } | undefined,
  ): Promise<RestRulesPlugin[]> {
    if (this.entries.size === 0) {
      return [];
    }
    const workspace = await this.options.workspace();
    const named: RestRulesPlugin[] = [];
    for (const install of await this.installsOf(workspace.id)) {
      const entry = this.entries.get(install.key);
      if (install.state !== "enabled" || entry?.manifest === undefined) {
        continue;
      }
      if (
        project !== undefined &&
        install.boardProjectId !== project.id &&
        install.projects !== "all" &&
        !install.projects.includes(project.key)
      ) {
        continue;
      }
      const held = await this.rolesOf(install.key, person);
      if (!mayUse(null, held, Object.keys(entry.manifest.roles))) {
        continue;
      }
      named.push({
        key: install.key,
        name: entry.manifest.name,
        agentNote: entry.manifest.agentNote ?? null,
        description: entry.manifest.description,
        roles: held,
      });
    }
    return named.sort((a, b) => a.key.localeCompare(b.key));
  }

  /**
   * The web bundle of an enabled plugin (ADR-0054): the directory of its files, its version, which
   * the files are served under, and the keys of its pages and widgets that are there with the
   * capabilities it holds; nothing for a plugin without pages, or not enabled.
   */
  async webOf(key: string): Promise<
    | {
        readonly dir: string;
        readonly version: string;
        readonly pages: readonly string[];
        readonly widgets: readonly string[];
        readonly holds: FrameHolds;
        /** Whether a browser may keep the files for the version: not on the preview console. */
        readonly kept: boolean;
      }
    | undefined
  > {
    const entry = this.entries.get(key);
    if (entry?.manifest?.web === undefined || entry.dir === undefined) {
      return undefined;
    }
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (install?.state !== "enabled") {
      return undefined;
    }
    return {
      dir: join(entry.dir, entry.manifest.web),
      version: entry.version,
      pages: entry.manifest.pages
        .filter((page) => withinConsent(page, install.consent))
        .map((page) => page.key),
      widgets: entry.manifest.widgets
        .filter((widget) => withinConsent(widget, install.consent))
        .map((widget) => widget.key),
      holds: frameHoldsOf(entry.manifest, install.consent),
      kept: this.options.previewing !== true,
    };
  }

  /** Where a plugin's skills are read from: its package, for a plugin that ships skills; nothing otherwise. */
  skillsRootOf(key: string): string | undefined {
    const entry = this.entries.get(key);
    return entry?.manifest?.skills === undefined ? undefined : entry.dir;
  }

  private outcomeOf(result: CallResult): "ok" | "refused" | "waiting" | "failed" {
    if (result.ok) {
      const waiting = (result.value as { waiting?: unknown } | null)?.waiting;
      return typeof waiting === "string" ? "waiting" : "ok";
    }
    return result.error.code === "plugin.failed" ||
      result.error.code === "plugin.timeout" ||
      result.error.code === "plugin.unavailable"
      ? "failed"
      : "refused";
  }

  /**
   * A call on `ctx.console.notices` (ADR-0337): what the plugin says of its own notices. No
   * capability opens it, as none opens its pages: a notice is the manifest's words, with a few
   * values in one of them, to people who may use the plugin, on the console's own page.
   */
  private async noticeCall(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    method: string,
    args: readonly unknown[],
  ): Promise<unknown> {
    const { manifest, description } = entry;
    if (install === undefined || manifest === undefined) {
      throw notEnabled(install);
    }
    const refused = (why: string) => new PluginRefusal("plugin.invalid_args", why);
    const { database } = this.options;
    if (method === "list") {
      const now = this.options.clock.now();
      const named = await noticesShownByName(database, install.workspaceId, install.key, now);
      return manifest.notices.map((notice) => ({
        key: notice.key,
        shown:
          notice.to === "named"
            ? named.has(notice.key)
            : [...saidToAll(notice, install).values()].some((said) => !isPast(said, now)),
      }));
    }
    if (method !== "show" && method !== "clear") {
      throw refused(`notices.${method} is not a call`);
    }
    const notice = manifest.notices.find((one) => one.key === args[0]);
    if (notice === undefined) {
      throw refused("a notice is named by its key, as notices in the manifest declares it");
    }
    const given = (method === "show" ? noticeShown : noticeCleared).safeParse(args[1] ?? {});
    if (!given.success) {
      const [issue] = given.error.issues;
      throw refused(`notices.${method}: ${issue?.path.join(".") ?? ""}: ${issue?.message ?? ""}`);
    }
    const said: NoticeShown = given.data;
    const { item, people, occasion } = said;
    const now = this.options.clock.now();
    const ref = { workspaceId: install.workspaceId, plugin: install.key, notice: notice.key };
    if (method === "clear") {
      if (notice.to === "named") {
        await takeNoticeBack(database, ref, people, "clearedAt", { item, occasion }, now);
      } else if (people !== undefined) {
        await settleNotice(database, ref, people, "clearedAt", { item, occasion }, now);
      } else if (saidToAll(notice, install).size > 0) {
        const audience = await this.audienceOf(notice, install, description);
        await clearNoticeForAll(database, ref, audience, now, { item, occasion });
      }
      return null;
    }
    if (notice.to !== "named" && people !== undefined) {
      if ([occasion, said.values, said.until].some((one) => one !== undefined)) {
        throw refused(
          `the notice ${notice.key} says one thing to all it is for: with people, it stands for them again, and nothing else is said but which item`,
        );
      }
      await unsettleNotice(database, ref, people, item);
      return { gaveWay: 0 };
    }
    const wanted = new Set(
      Object.values(notice.description).flatMap((text) => noticeValuesIn(text ?? "")),
    );
    const values = said.values ?? {};
    const missing = [...wanted].filter((name) => !Object.hasOwn(values, name));
    const unknown = Object.keys(values).filter((name) => !wanted.has(name));
    if (missing.length > 0 || unknown.length > 0) {
      throw refused(
        missing.length > 0
          ? `the description of the notice ${notice.key} has room for ${missing.join(", ")}, which values does not give`
          : `the description of the notice ${notice.key} has no room for ${unknown.join(", ")}`,
      );
    }
    const shown: NoticeSaid = {
      occasion: occasion ?? NO_OCCASION,
      ...(wanted.size === 0 ? {} : { values }),
      ...(said.until === undefined ? {} : { until: said.until }),
    };
    if (notice.to !== "named") {
      if (saysTheSame(saidToAll(notice, install).get(item ?? NO_ITEM), shown)) {
        return { gaveWay: 0 };
      }
      const audience = await this.audienceOf(notice, install, description);
      const gaveWay = await showNoticeToAll(database, ref, item ?? NO_ITEM, shown, audience, now);
      return { gaveWay };
    }
    if (people === undefined) {
      throw refused(`the notice ${notice.key} is for those the plugin names: people says whom`);
    }
    return { gaveWay: await showNoticeTo(database, ref, item ?? NO_ITEM, people, shown, now) };
  }

  /** Whom a notice for everyone, or for the administrators, is for now: their front page is another once it changes. */
  private async audienceOf(
    notice: PluginNotice,
    install: PluginInstallRecord,
    description: PluginDescription | undefined,
  ): Promise<readonly string[]> {
    const { manifest } = this.entries.get(install.key) ?? {};
    if (manifest === undefined || description === undefined) {
      return [];
    }
    const plugin = { manifest, commands: description.commands, consent: install.consent };
    const members = await this.noticeMembers(install.workspaceId, install.key, manifest);
    return members
      .filter((member) => isForMember(notice, member, plugin))
      .map((member) => member.id);
  }

  /** Decides and performs a call on `ctx`: by the capabilities consented to, then by what is built. */
  private async context(call: ContextCall): Promise<unknown> {
    const entry = this.entries.get(call.plugin);
    if (entry?.manifest === undefined) {
      throw new PluginRefusal("plugin.unavailable", "the plugin is not available");
    }
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, call.plugin);
    const consent = install?.consent ?? [];
    const needs = (capability: string) => {
      if (!consent.includes(capability)) {
        throw new PluginRefusal(
          "plugin.forbidden",
          `the plugin has not been given the capability ${capability}`,
        );
      }
    };
    const notYet = (what: string): never => {
      throw new PluginRefusal("plugin.unavailable", `${what} is not available in this console yet`);
    };
    const { member, method, args } = call;
    switch (member) {
      case "secrets":
        return this.secretCall(entry, install, call, workspace.id, method, args);
      case "records":
        return this.recordCall(entry, install, call);
      case "console.notices":
        return this.noticeCall(entry, install, method, args);
      case "events": {
        if (method !== "emit") {
          throw new PluginRefusal("plugin.invalid_args", `events.${method} is not a call`);
        }
        const kind = typeof args[0] === "string" ? args[0] : "";
        if (!PLUGIN_KEY_PATTERN.test(kind)) {
          throw new PluginRefusal("plugin.invalid_args", "an event's kind is named as a key");
        }
        const data = args[1] ?? null;
        const bytes = measure(data);
        if (bytes === undefined || bytes > MAX_PLUGIN_EVENT_BYTES) {
          throw new PluginRefusal(
            "plugin.invalid_args",
            `an event's data is JSON up to ${MAX_PLUGIN_EVENT_BYTES} bytes`,
          );
        }
        if (!keptAsJson(data)) {
          throw new PluginRefusal("plugin.invalid_args", `an event's data: ${NOT_KEPT_AS_JSON}`);
        }
        await emitPluginEvent(this.options.database, {
          workspaceId: workspace.id,
          key: call.plugin,
          kind,
          data,
          now: this.options.clock.now(),
        });
        return null;
      }
      case "sql": {
        needs("storage:sql");
        const sql = this.options.sql;
        if (sql === undefined || !this.sqlAvailable) {
          return notYet("SQL");
        }
        switch (method) {
          case "query":
            return sql.query(
              call.plugin,
              typeof args[0] === "string" ? args[0] : "",
              Array.isArray(args[1]) ? args[1] : [],
              typeof args[2] === "string" ? args[2] : undefined,
            );
          case "begin":
            return sql.begin(call.plugin);
          case "commit":
            await sql.commit(call.plugin, typeof args[0] === "string" ? args[0] : "");
            return null;
          case "rollback":
            await sql.rollback(call.plugin, typeof args[0] === "string" ? args[0] : "");
            return null;
          default:
            throw new PluginRefusal("plugin.invalid_args", `sql.${method} is not a call`);
        }
      }
      case "fetch":
        return this.outbound.fetch(
          call.plugin,
          consent,
          typeof args[0] === "string" ? args[0] : "",
          (typeof args[1] === "object" && args[1] !== null ? args[1] : {}) as PluginFetchInit,
          {
            // The hosts a secret goes to are the hosts whose answers it is sealed from (ADR-0070).
            sealable: async (name) => {
              const setting = this.secretSetting(entry, name);
              return {
                hosts: setting.hosts,
                keyed:
                  setting.keyed === undefined
                    ? undefined
                    : {
                        max: setting.keyed.max,
                        keys: new Set(
                          (
                            await listKeyedSecrets(
                              this.options.database,
                              workspace.id,
                              entry.key,
                              name,
                            )
                          ).map((kept) => kept.key),
                        ),
                      },
              };
            },
            open: (name, key) => this.openSecret(entry, workspace.id, name, key),
            seal: (name, key, value, expiresAt, host) =>
              this.sealFromAnswer(entry, install, call, name, key, value, expiresAt, host),
          },
        );
      case "plugins":
        return this.otherPlugin(call, consent, method, args);
      case "endpoints": {
        if (method !== "url") {
          throw new PluginRefusal("plugin.invalid_args", `endpoints.${method} is not a call`);
        }
        const name = typeof args[0] === "string" ? args[0] : "";
        if (entry.description?.endpoints[name] === undefined) {
          throw new PluginRefusal("plugin.not_found", `the plugin defines no endpoint ${name}`);
        }
        const origin = this.options.publicUrl;
        if (origin === undefined) {
          throw new PluginRefusal(
            "plugin.unavailable",
            "this console has no public address (PUBLIC_URL) to reach its endpoints at",
          );
        }
        return `${origin}${pluginPath(call.plugin, "x", name)}`;
      }
      case "console.workspace":
      case "console.people":
      case "console.accounts":
      case "console.notifications":
      case "console.teams":
      case "console.projects":
      case "console.tasks":
      case "console.decisions":
      case "console.documents":
      case "console.runs":
      case "console.comments": {
        if (install === undefined) {
          throw new PluginRefusal("plugin.disabled", "the plugin is not enabled");
        }
        return this.board.call(
          {
            key: call.plugin,
            manifest: entry.manifest,
            install,
            collections: entry.description?.collections ?? [],
            caller: call.call.caller,
            consent,
          },
          member,
          method,
          args,
        );
      }
      default:
        throw new PluginRefusal("plugin.invalid_args", `${member}.${method} is not a call on ctx`);
    }
  }

  private store(): RecordStore {
    const store = this.options.records;
    if (store === undefined) {
      throw new PluginRefusal("plugin.unavailable", "this console keeps no records for plugins");
    }
    return store;
  }

  private collectionOf(entry: Entry, name: unknown): CollectionDescription {
    const found =
      typeof name === "string"
        ? entry.description?.collections.find((candidate) => candidate.name === name)
        : undefined;
    if (found === undefined) {
      throw new PluginRefusal(
        "plugin.not_found",
        `the plugin defines no collection ${String(name)}`,
      );
    }
    return found;
  }

  /** A plugin's own call on its records: the collection named first, then what the method takes. */
  private async recordCall(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    call: ContextCall,
  ): Promise<unknown> {
    const store = this.store();
    const workspace = await this.options.workspace();
    const [name, ...rest] = call.args;
    const collection = this.collectionOf(entry, name);
    const scope: RecordScope = { workspaceId: workspace.id, plugin: entry.key, collection };
    const caller = call.call.caller;
    const writer: Writer =
      caller.kind === "person"
        ? { personId: caller.person.id, agent: caller.agent ?? undefined }
        : caller.kind === "plugin" && caller.for !== null
          ? { personId: caller.for.id, agent: undefined }
          : { personId: undefined, agent: undefined };
    const text = (value: unknown, what: string): string => {
      if (typeof value !== "string") {
        throw new PluginRefusal("plugin.invalid_args", `${what} is text`);
      }
      return value;
    };
    const object = (value: unknown): Record<string, unknown> =>
      typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
    const files = () => {
      if (!(install?.consent ?? []).includes("files")) {
        throw new PluginRefusal(
          "plugin.forbidden",
          "the plugin has not been given the capability files",
        );
      }
    };
    switch (call.method) {
      case "create":
        return store.create(
          scope,
          object(rest[0]),
          object(rest[1]) as { project?: string; owner?: string },
          writer,
        );
      case "get":
        return (await store.get(scope, text(rest[0], "id"))) ?? null;
      case "update": {
        const id = text(rest[0], "id");
        const options = object(rest[2]) as { baseVersion?: number };
        const current = await store.get(scope, id);
        if (current === undefined) {
          throw new PluginRefusal("plugin.not_found", `${collection.name}: no record ${id}`);
        }
        if (options.baseVersion !== undefined && options.baseVersion !== current.version) {
          throw new PluginRefusal(
            "plugin.conflict",
            `${collection.name}: the record is at version ${current.version}, not ${options.baseVersion}`,
          );
        }
        // The merged record goes back to the plugin's thread to be checked against the schema.
        const checked = await this.host().call(entry.key, {
          kind: "validate",
          name: collection.name,
          payload: { collection: collection.name, data: { ...current.data, ...object(rest[1]) } },
          info: call.call.info,
          caller,
          language: call.call.language,
          timeoutMs: this.options.timeouts?.query ?? PLUGIN_QUERY_MS,
        });
        if (!checked.ok) {
          throw new PluginRefusal(checked.error.code, checked.error.message, checked.error.data);
        }
        return store.update(
          scope,
          id,
          object(checked.value),
          { baseVersion: current.version },
          writer,
        );
      }
      case "archive":
        await store.archive(scope, text(rest[0], "id"));
        return null;
      case "restore":
        await store.restore(scope, text(rest[0], "id"));
        return null;
      case "remove":
        await store.remove(scope, text(rest[0], "id"));
        return null;
      case "list":
        return store.list(scope, object(rest[0]) as RecordQuery);
      case "search":
        return store.search(
          scope,
          text(rest[0], "words"),
          object(rest[1]) as Pick<RecordQuery, "where" | "limit" | "project">,
        );
      case "aggregate":
        return store.aggregate(scope, object(rest[0]) as RecordAggregation);
      case "versions":
        return store.versions(scope, text(rest[0], "id"));
      case "link":
        await store.link(scope, text(rest[0], "id"), rest[1] as LinkTarget);
        return null;
      case "unlink":
        await store.unlink(scope, text(rest[0], "id"), rest[1] as LinkTarget);
        return null;
      case "links":
        return store.links(scope, text(rest[0], "id"));
      case "files.attach":
        files();
        return store.attachFile(
          scope,
          text(rest[0], "id"),
          rest[1] as PluginFileHandle | string,
          object(rest[2]) as { name?: string; type?: string },
          writer,
        );
      case "files.list":
        files();
        return store.listFiles(scope, text(rest[0], "id"));
      case "files.remove":
        files();
        await store.removeFile(scope, text(rest[0], "id"), text(rest[1], "fileId"));
        return null;
      default:
        throw new PluginRefusal("plugin.invalid_args", `records.${call.method} is not a call`);
    }
  }

  /** The plugin, enabled, as a person's read of its records needs it. */
  private async enabledFor(
    key: string,
    person: PersonRecord,
  ): Promise<{
    entry: Entry & { manifest: PluginManifest; description: PluginDescription };
    install: PluginInstallRecord;
  }> {
    const entry = await this.loadedFor(key);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (install?.state !== "enabled") {
      if (configuresPlugins(person)) {
        throw notEnabled(install);
      }
      throw new PluginRefusal("plugin.not_found", "no plugin has this key");
    }
    return { entry, install };
  }

  /**
   * What a person may read of a collection through the console's routes: everything, with a
   * `read` role or as an administrator; their own records, with a `readOwn` role; else nothing.
   * Within the projects they may see, always.
   */
  private async visibilityOf(
    entry: Entry & { manifest: PluginManifest },
    collection: CollectionDescription,
    person: PersonRecord,
  ): Promise<Visibility> {
    if (configuresPlugins(person)) {
      return {};
    }
    const held = await this.rolesOf(entry.key, person);
    if (collection.read.some((role) => held.includes(role))) {
      return { person };
    }
    if (collection.readOwn.some((role) => held.includes(role))) {
      return { ownOnly: person.id, person };
    }
    throw new PluginRefusal(
      "plugin.forbidden",
      `reading ${collection.name} needs a role you do not hold in the plugin`,
    );
  }

  /** A page of a collection, as a person may read it. */
  async readRecords(
    key: string,
    collectionName: string,
    query: RecordQuery & { readonly q?: string | undefined },
    person: PersonRecord,
  ): Promise<RecordPage<Record<string, unknown>>> {
    const { entry } = await this.enabledFor(key, person);
    const collection = this.collectionOf(entry, collectionName);
    const visibility = await this.visibilityOf(entry, collection, person);
    const workspace = await this.options.workspace();
    const scope: RecordScope = { workspaceId: workspace.id, plugin: key, collection };
    if (query.q !== undefined) {
      return this.store().search(scope, query.q, query, visibility);
    }
    return this.store().list(scope, query, visibility);
  }

  /** One record, or one version of it, as a person may read it; none when there is none they may. */
  async readRecord(
    key: string,
    collectionName: string,
    id: string,
    version: number | undefined,
    person: PersonRecord,
  ): Promise<PluginRecord | RecordVersion | undefined> {
    const { entry } = await this.enabledFor(key, person);
    const collection = this.collectionOf(entry, collectionName);
    const visibility = await this.visibilityOf(entry, collection, person);
    const workspace = await this.options.workspace();
    const scope: RecordScope = { workspaceId: workspace.id, plugin: key, collection };
    return version === undefined
      ? this.store().get(scope, id, visibility)
      : this.store().version(scope, id, version, visibility);
  }

  async readVersions(
    key: string,
    collectionName: string,
    id: string,
    person: PersonRecord,
  ): Promise<RecordVersion[]> {
    const { entry } = await this.enabledFor(key, person);
    const collection = this.collectionOf(entry, collectionName);
    const visibility = await this.visibilityOf(entry, collection, person);
    const workspace = await this.options.workspace();
    return this.store().versions(
      { workspaceId: workspace.id, plugin: key, collection },
      id,
      visibility,
    );
  }

  /** Keeps a file a person uploads for a command of the plugin, and answers its handle. */
  async upload(
    key: string,
    person: PersonRecord,
    bytes: Uint8Array,
    name: string,
    contentType: string,
  ): Promise<PluginFileHandle> {
    const { entry, install } = await this.enabledFor(key, person);
    if (!install.consent.includes("files")) {
      throw new PluginRefusal(
        "plugin.forbidden",
        "the plugin has not been given the capability files",
      );
    }
    const held = await this.rolesOf(key, person);
    if (!mayUse(null, held, Object.keys(entry.manifest.roles))) {
      throw new PluginRefusal(
        "plugin.forbidden",
        "uploading a file for the plugin needs a role in it",
      );
    }
    const workspace = await this.options.workspace();
    return this.store().upload(workspace.id, key, person.id, bytes, name, contentType);
  }

  /**
   * A member's picture, for a frame of the plugin (ADR-0063): where a person's is, or the parts an
   * agent account's is drawn from, by whoever shows it. For someone in a role of the plugin, of the
   * people they may see through it; none for anyone else, or a person with no picture.
   */
  async pictureOf(
    key: string,
    personId: string,
    person: PersonRecord,
  ): Promise<
    { readonly avatarUrl: string } | { readonly avatarParts: RestAvatarParts } | undefined
  > {
    const { entry, install } = await this.enabledFor(key, person);
    const everyone = install.consent.includes("people:read:all");
    if (!everyone && !install.consent.includes("people:read")) {
      throw new PluginRefusal(
        "plugin.forbidden",
        "the plugin has not been given the capability people:read",
      );
    }
    const held = await this.rolesOf(key, person);
    if (!mayUse(null, held, Object.keys(entry.manifest.roles))) {
      throw new PluginRefusal(
        "plugin.forbidden",
        "reading a person's picture for the plugin needs a role in it",
      );
    }
    const workspace = await this.options.workspace();
    const settings = await readWorkspaceSettings(this.options.database, workspace.id);
    const visible = everyone ? sql`true` : personVisibleTo(person, settings);
    const found = await listPeople(this.options.database, workspace.id, { visible });
    const { avatarUrl, avatarParts } = found.find((candidate) => candidate.id === personId) ?? {};
    if (avatarParts !== undefined) {
      return { avatarParts };
    }
    return avatarUrl === undefined ? undefined : { avatarUrl };
  }

  /** A file on a record, read under the record's rule: its bytes, name and type, or none. */
  async fileFor(
    key: string,
    fileId: string,
    person: PersonRecord,
  ): Promise<
    { readonly name: string; readonly contentType: string; readonly bytes: Uint8Array } | undefined
  > {
    const { entry, install } = await this.enabledFor(key, person);
    // What it no longer holds is refused from its next call on (ADR-0060), a frame's read too.
    if (!install.consent.includes("files")) {
      throw new PluginRefusal(
        "plugin.forbidden",
        "the plugin has not been given the capability files",
      );
    }
    const workspace = await this.options.workspace();
    const file = await this.store().fileOf(workspace.id, key, fileId);
    if (file === undefined) {
      return undefined;
    }
    const collection = this.collectionOf(entry, file.collection);
    const visibility = await this.visibilityOf(entry, collection, person);
    const record = await this.store().get(
      { workspaceId: workspace.id, plugin: key, collection },
      file.recordId,
      visibility,
    );
    if (record === undefined) {
      return undefined;
    }
    const bytes = await this.store().bytesOf(file.sha256);
    return bytes === undefined
      ? undefined
      : { name: file.name, contentType: file.contentType, bytes };
  }

  /** Everything the console keeps of the plugin, as JSON Lines: the install, the grants, then the records. An administrator's. */
  async *exportLines(key: string): AsyncGenerator<string> {
    this.entryOf(key);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (install !== undefined) {
      yield `${JSON.stringify({ type: "install", key, version: install.version, dataVersion: install.dataVersion, state: install.state, consent: install.consent, projects: install.projects, settings: install.settings, enabledAt: install.enabledAt?.toISOString() ?? null })}\n`;
    }
    for (const grant of await listGrants(this.options.database, workspace.id, key)) {
      yield `${JSON.stringify({ type: "grant", ...this.restGrant(grant) })}\n`;
    }
    if (this.options.records !== undefined) {
      yield* this.options.records.exportLines(workspace.id, key);
    }
  }

  /**
   * Removes everything the console keeps of the plugin: its records with their versions, files
   * and links, its uploads, its grants, its secrets and its install. The plugin must be disabled,
   * for every process (`disable`), and the key named again. What it put on the board stays, marked.
   */
  async purge(key: string, confirm: string, by: Administrator): Promise<void> {
    this.entryOf(key);
    if (confirm !== key) {
      throw new PluginRefusal("plugin.invalid_args", "confirm names the plugin's key again");
    }
    const workspace = await this.options.workspace();
    const install = await findInstall(this.options.database, workspace.id, key);
    if (install?.state === "enabled") {
      throw new PluginRefusal("plugin.conflict", "the plugin is enabled; disable it first");
    }
    await this.options.host?.rest(key);
    const removed = await this.options.records?.purge(workspace.id, key);
    await purgePluginStreams(this.options.database, workspace.id, key);
    if (this.options.sql !== undefined && this.sqlAvailable) {
      await this.options.sql.purge(key);
    }
    await purgeInstall(this.options.database, {
      workspaceId: workspace.id,
      key,
      boardProjectId: install?.boardProjectId,
      actor: by.actor,
      now: this.options.clock.now(),
    });
    this.options.logger.info({ person: by.person.id, plugin: key, ...removed }, "plugin purged");
  }

  /** A secret's value, opened for the console's own use and never handed over; nothing where it is not set or cannot be opened. */
  /**
   * A secret as a request needs it: its value opened for the console's own use and never handed
   * over, when it expires, and the hosts its setting pins it to. A secret that verifies goes into
   * no request. Nothing where it is not set or cannot be opened.
   */
  private async openSecret(
    entry: Entry,
    workspaceId: string,
    name: string,
    under: string | undefined,
  ): Promise<OpenedSecret | undefined> {
    const { setting, key } = this.keyedSetting(entry, name, under);
    if (setting.use === "verify") {
      throw new PluginRefusal(
        "plugin.forbidden",
        `the secret ${name} verifies and goes into no request`,
      );
    }
    const row =
      key === undefined
        ? await readSecret(this.options.database, workspaceId, entry.key, name)
        : await readKeyedSecret(this.options.database, workspaceId, entry.key, name, key);
    const secrets = this.options.secrets;
    const value =
      row === undefined || secrets === undefined
        ? undefined
        : secrets.open("plugin-secret", row.sealed);
    return value === undefined
      ? undefined
      : { value, expiresAt: row?.expiresAt, hosts: setting.hosts };
  }

  /**
   * Seals a value the plugin named of an answer it received (ADR-0070), as the secret setting it
   * named, which the manifest declares: the plugin never holds it. The answer came from a host
   * the setting's `hosts` name, if it names any: `sealable` answered them, and the request was
   * refused before it went out otherwise. Recorded as the setting's change by the caller, or by
   * the administrator who enabled the plugin where the console's own call made the request, as
   * the board attributes those; with the host the answer came from as its source, and never its
   * value. A keyed secret's value goes under its key (ADR-0111), and a key past the secret's
   * bound is not kept: answers whether the value was.
   */
  private async sealFromAnswer(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    call: ContextCall,
    name: string,
    under: string | undefined,
    value: string,
    expiresAt: Date | undefined,
    host: string,
  ): Promise<boolean> {
    const { setting, key } = this.keyedSetting(entry, name, under);
    const secrets = this.options.secrets;
    if (secrets === undefined) {
      throw new PluginRefusal(
        "plugin.unavailable",
        "this deployment keeps no secret to seal with (AUTH_SECRET)",
      );
    }
    const workspace = await this.options.workspace();
    const input = {
      workspaceId: workspace.id,
      key: entry.key,
      name,
      sealed: secrets.seal("plugin-secret", value),
      actor: this.pluginActor(entry, install, call),
      now: this.options.clock.now(),
      boardProjectId: install?.boardProjectId,
      expiresAt,
      source: host,
    };
    let kept = true;
    if (key === undefined || setting.keyed === undefined) {
      await setSecret(this.options.database, input);
    } else {
      kept = await setKeyedSecret(this.options.database, {
        ...input,
        under: key,
        max: setting.keyed.max,
      });
    }
    this.options.logger.info(
      { plugin: entry.key, setting: name, key, kept, source: host, expiresAt },
      "plugin secret sealed from an answer",
    );
    return kept;
  }

  /**
   * Who a change the plugin made to its own secrets is recorded by: the caller whose command made
   * it, or the administrator who enabled the plugin where the console's own job or hook did, as
   * the board attributes those, through the plugin.
   */
  private pluginActor(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    call: ContextCall,
  ): Actor {
    const caller = call.call.caller;
    const actorId = caller.kind === "person" ? caller.person.id : install?.enabledBy;
    if (actorId === undefined) {
      throw new PluginRefusal("plugin.disabled", "the plugin is not enabled");
    }
    return {
      id: actorId,
      ...(caller.kind === "person" && caller.agent !== null ? { agent: caller.agent } : {}),
      plugin: entry.key,
      ...(caller.kind === "person" ? {} : { itself: true as const }),
    };
  }

  /**
   * Another plugin's API, with `plugins:<key>` (docs/specs/plugins/server-module.md, "Between
   * plugins"): what it offers, and one call of it, the caller passed through so that the callee's
   * roles decide again.
   */
  private async otherPlugin(
    call: ContextCall,
    consent: readonly string[],
    method: string,
    args: readonly unknown[],
  ): Promise<unknown> {
    const other = typeof args[0] === "string" ? args[0] : "";
    if (other === call.plugin) {
      // A plugin runs its own code directly; through its api it would call itself as another,
      // and with `people:act` make every call of its own for anyone.
      throw new PluginRefusal("plugin.forbidden", "a plugin calls no api of its own");
    }
    if (!consent.includes(`plugins:${other}`)) {
      throw new PluginRefusal(
        "plugin.forbidden",
        `the plugin has not been given the capability plugins:${other}`,
      );
    }
    const callee = await this.loadedFor(other);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, other);
    if (install?.state !== "enabled") {
      throw notEnabled(install, `the plugin ${other}`);
    }
    if (method === "get") {
      return { version: callee.version, api: Object.keys(callee.description.api) };
    }
    if (method !== "call") {
      throw new PluginRefusal("plugin.invalid_args", `plugins.${method} is not a call`);
    }
    const name = typeof args[1] === "string" ? args[1] : "";
    if (!Object.hasOwn(callee.description.api, name)) {
      throw new PluginRefusal("plugin.not_found", `the plugin ${other} has no api call ${name}`);
    }
    const caller = call.call.caller;
    const asked = args[3];
    const forId =
      typeof asked === "object" &&
      asked !== null &&
      typeof (asked as { readonly for?: unknown }).for === "string"
        ? (asked as { readonly for: string }).for
        : undefined;
    let passed: PluginCaller;
    let language = call.call.language;
    if (forId !== undefined) {
      // For a person who did something elsewhere (ADR-0072): the roles the plugin and the person
      // both hold in the callee, in the person's language, never the person's administration.
      if (!consent.includes("people:act")) {
        throw new PluginRefusal(
          "plugin.forbidden",
          "the plugin has not been given the capability people:act",
        );
      }
      const person = UUID.test(forId)
        ? await findPerson(this.options.database, workspace.id, forId)
        : undefined;
      if (person === undefined || person.status !== "active") {
        throw new PluginRefusal(
          "plugin.not_found",
          "the person to act for is not an active person of the workspace",
        );
      }
      const theirs = await this.rolesOf(other, person, false);
      passed = {
        kind: "plugin",
        plugin: call.plugin,
        roles: (await this.rolesOfPlugin(other, call.plugin)).filter((role) =>
          theirs.includes(role),
        ),
        for: {
          id: person.id,
          login: person.login,
          name: person.name ?? null,
          language: person.language ?? (await this.workspaceLanguageSet()) ?? call.call.language,
          admin: false,
        },
        project: caller.kind === "console" ? null : caller.project,
      };
      language = person.language ?? (await this.workspaceLanguageSet()) ?? call.call.language;
    } else if (caller.kind === "person") {
      const person = await findPerson(this.options.database, workspace.id, caller.person.id);
      passed = { ...caller, roles: person === undefined ? [] : await this.rolesOf(other, person) };
    } else if (caller.kind === "plugin" && caller.for !== null) {
      // A call for a person goes on for them down the chain, with the roles this plugin and the person both hold.
      const person = await findPerson(this.options.database, workspace.id, caller.for.id);
      const theirs =
        person === undefined || person.status !== "active"
          ? []
          : await this.rolesOf(other, person, false);
      passed = {
        kind: "plugin",
        plugin: call.plugin,
        roles: (await this.rolesOfPlugin(other, call.plugin)).filter((role) =>
          theirs.includes(role),
        ),
        for: caller.for,
        project: caller.project,
      };
    } else {
      // The plugin as itself, from its job, hook or webhook: the roles granted to it, and no more (ADR-0072).
      passed = {
        kind: "plugin",
        plugin: call.plugin,
        roles: await this.rolesOfPlugin(other, call.plugin),
        for: null,
        project: caller.project,
      };
    }
    const result = await this.callInto(install, {
      kind: "api",
      name,
      payload: args[2],
      info: await this.infoOf(callee, install),
      caller: passed,
      language,
      timeoutMs: this.options.timeouts?.query ?? PLUGIN_QUERY_MS,
    });
    this.options.logger.info(
      {
        plugin: other,
        kind: "api",
        name,
        by: call.plugin,
        as: passed.kind,
        ...(forId === undefined ? {} : { for: forId }),
        outcome: this.outcomeOf(result),
        code: result.ok ? undefined : result.error.code,
      },
      "plugin call",
    );
    if (!result.ok) {
      throw refusalOf(result.error);
    }
    return result.value;
  }

  /** The enabled, loaded plugins with their hooks, as the dispatcher delivers to them. */
  async hookTargets(): Promise<DispatchTarget[]> {
    const workspace = await this.options.workspace();
    const targets: DispatchTarget[] = [];
    for (const install of await this.installsOf(workspace.id)) {
      const entry = this.entries.get(install.key);
      if (
        install.state !== "enabled" ||
        entry === undefined ||
        !this.runsUnasked(entry) ||
        entry.description === undefined
      ) {
        continue;
      }
      targets.push({
        key: install.key,
        hooks: [...entry.description.hooks],
        consent: [...install.consent],
        boardProjectId: install.boardProjectId,
        projects: install.projects === "all" ? "all" : [...install.projects],
      });
    }
    return targets;
  }

  /** The enabled, loaded plugins with the `jobs` capability and their jobs, as the scheduler runs them. */
  async jobTargets(): Promise<JobTarget[]> {
    const workspace = await this.options.workspace();
    const targets: JobTarget[] = [];
    for (const install of await this.installsOf(workspace.id)) {
      const entry = this.entries.get(install.key);
      if (
        install.state !== "enabled" ||
        entry === undefined ||
        !install.consent.includes("jobs") ||
        !this.runsUnasked(entry) ||
        entry.description === undefined
      ) {
        continue;
      }
      targets.push({
        key: install.key,
        boardProjectId: install.boardProjectId,
        jobs: Object.fromEntries(
          Object.entries(entry.description.jobs).map(([name, job]) => [
            name,
            { every: job.every, at: job.at },
          ]),
        ),
      });
    }
    return targets;
  }

  /** One hook of the plugin, run as the console with every role, within its time. */
  runHook(key: string, name: string, event: PluginHookEvent): Promise<CallResult> {
    return this.runAsConsole(
      key,
      "hook",
      name,
      event,
      this.options.timeouts?.hook ?? PLUGIN_HOOK_MS,
    );
  }

  /** One job of the plugin, run as the console with every role, within its time. */
  runJob(key: string, name: string): Promise<CallResult> {
    return this.runAsConsole(key, "job", name, null, this.options.timeouts?.job ?? PLUGIN_JOB_MS);
  }

  private async runAsConsole(
    key: string,
    kind: "hook" | "job",
    name: string,
    payload: unknown,
    timeoutMs: number,
  ): Promise<CallResult> {
    const entry = this.entries.get(key);
    const workspace = await this.options.workspace();
    const install = await this.installOf(workspace.id, key);
    if (
      entry?.manifest === undefined ||
      entry.description === undefined ||
      install?.state !== "enabled"
    ) {
      return { ok: false, error: UNAVAILABLE };
    }
    try {
      const startedAt = performance.now();
      const result = await this.callInto(install, {
        kind,
        name,
        payload,
        info: await this.infoOf(entry, install),
        caller: this.consoleCaller(entry as Entry & { manifest: PluginManifest }),
        language: await this.workspaceLanguage(),
        timeoutMs,
      });
      this.options.logger.info(
        {
          plugin: key,
          kind,
          name,
          outcome: this.outcomeOf(result),
          code: result.ok ? undefined : result.error.code,
          durationMs: Math.round(performance.now() - startedAt),
        },
        "plugin call",
      );
      return result;
    } catch (error) {
      if (error instanceof PluginRefusal) {
        return { ok: false, error: { code: error.code, message: error.message } };
      }
      throw error;
    }
  }

  /**
   * Removes what is past its retention in every enabled plugin's collections
   * (docs/specs/plugins/records-and-sql.md, "Records"): the sweep the worker runs on its schedule,
   * each collection apart from the others, a step at a time until `more` says the pass's time is
   * up. Answers how many records went, by plugin.
   */
  async sweepExpired(now: Date, more: () => boolean = () => true): Promise<Record<string, number>> {
    const store = this.options.records;
    if (store === undefined) {
      return {};
    }
    const workspace = await this.options.workspace();
    const targets: SweepTarget[] = [];
    for (const install of await this.installsOf(workspace.id)) {
      const entry = this.entries.get(install.key);
      if (install.state !== "enabled" || entry?.description === undefined) {
        continue;
      }
      for (const collection of entry.description.collections) {
        if ((collection.retention ?? null) !== null) {
          targets.push({ plugin: install.key, collection });
        }
      }
    }
    return sweepCollections(
      targets,
      (target) =>
        store.sweepExpired(
          { workspaceId: workspace.id, plugin: target.plugin, collection: target.collection },
          now,
          { more },
        ),
      { logger: this.options.logger, more },
    );
  }

  /** Writes that the plugin failed, as a `plugin.failed` event in its board project. */
  async recordFailure(
    key: string,
    projectId: string | undefined,
    problem: string,
    ended?: EndedDuring | undefined,
  ): Promise<void> {
    const workspace = await this.options.workspace();
    const now = this.options.clock.now();
    await recordPluginFailure(this.options.database, {
      workspaceId: workspace.id,
      key,
      projectId,
      problem,
      ended,
      now,
    });
    if (ended !== undefined) {
      // Told with it: no other event for the same reason is due for a while.
      this.told.by.endTold(this.told.as(key), ended.ended.why, now.getTime());
    }
  }

  /**
   * A plugin's thread was ended while `during` ran in it. Those who called are told by their
   * refusals; whoever looks after the plugin by an event. Where a job or a hook ran, that is for
   * whoever ran it: its own event says it, or `tellEnd` where it writes none. Whoever turns a
   * plugin on or off is told there.
   */
  threadEnded(key: string, end: PluginEnd, during: readonly Running[]): void {
    if (!this.stopped && !during.some(({ kind }) => SAID_BY_ITSELF.has(kind))) {
      void this.tellEnd(key, end);
    }
  }

  /**
   * Writes that a plugin was ended as an event, once an hour for each reason, whichever event told
   * it last. Resolves once it is written, and all the same where it could not be: the log says so,
   * and the hook or the job whose end it was goes on.
   */
  tellEnd(key: string, end: PluginEnd): Promise<void> {
    const write = async () => {
      const now = this.options.clock.now().getTime();
      if (!this.told.by.endDue(this.told.as(key), end.why, now)) {
        return;
      }
      const workspace = await this.options.workspace();
      const install = await this.installOf(workspace.id, key);
      if (install?.state === "enabled") {
        const problem = `the plugin was ended: ${endInWords(end)}`;
        await this.recordFailure(key, install.boardProjectId, problem, { ended: end });
      }
    };
    // One after another: the second of two for one reason finds the first one told.
    this.telling = this.telling.then(write).catch((error: unknown) => {
      this.options.logger.warn(
        { err: error, plugin: key },
        "that a plugin was ended could not be written down",
      );
    });
    return this.telling;
  }

  /** A page of the events the plugin emitted, after number `after`: for its frames and its tests. */
  async pluginEvents(
    key: string,
    page: { readonly after: number; readonly limit: number },
  ): Promise<{
    readonly items: { id: number; kind: string; data: unknown; at: string }[];
    readonly more: boolean;
    /** The number of the newest event, 0 where there is none: where the stream stands. */
    readonly newest: number;
    /** Whether it emitted more that this process cannot tell yet (ADR-0125). */
    readonly behind?: true;
  }> {
    this.entryOf(key);
    const workspace = await this.options.workspace();
    // One look for both: the page and where the stream stands end at the same number. Refused
    // where this process knows no settled end: `newest` would be 0, and a frame would go on from
    // the stream's beginning.
    const through = await settledEndOrRefused(this.options.database, "plugin");
    const [read, newest, behind] = await Promise.all([
      listPluginEventsOf(this.options.database, workspace.id, key, page, through),
      newestPluginEventOf(this.options.database, workspace.id, key, through),
      emittedBeyond(this.options.database, workspace.id, key, through),
    ]);
    return {
      items: read.items.map((event) => ({
        id: event.id,
        kind: event.kind,
        data: event.data ?? null,
        at: event.createdAt.toISOString(),
      })),
      more: read.more,
      newest,
      ...(behind ? { behind } : {}),
    };
  }

  private async secretCall(
    entry: Entry,
    install: PluginInstallRecord | undefined,
    call: ContextCall,
    workspaceId: string,
    method: string,
    args: readonly unknown[],
  ): Promise<unknown> {
    const key = entry.key;
    const name = typeof args[0] === "string" ? args[0] : "";
    const setting = entry.manifest?.settings.find((s) => s.key === name && s.type === "secret");
    const now = this.options.clock.now();
    const standing = (row: PluginSecretSummary | undefined) => {
      const expired = row?.expiresAt !== undefined && row.expiresAt.getTime() <= now.getTime();
      return {
        set: row !== undefined && !expired,
        setAt: row?.setAt.toISOString() ?? null,
        expiresAt: row?.expiresAt?.toISOString() ?? null,
        source: row?.source ?? null,
      };
    };
    // A keyed secret (ADR-0111) answers by key: what it keeps, and what the plugin forgets or
    // moves under a key, never a value.
    if (method === "keys" || method === "forget" || method === "move") {
      if (setting?.keyed === undefined) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          `${name} is not a secret setting of the plugin that keeps a value per key`,
        );
      }
      if (method === "keys") {
        return (await listKeyedSecrets(this.options.database, workspaceId, key, name)).map(
          (row) => ({ key: row.key, ...standing(row) }),
        );
      }
      const { key: under } = this.keyedSetting(entry, name, args[1]);
      const input = {
        workspaceId,
        key,
        name,
        under: under as string,
        actor: this.pluginActor(entry, install, call),
        now,
        boardProjectId: install?.boardProjectId,
      };
      if (method === "forget") {
        return removeKeyedSecret(this.options.database, input);
      }
      const moved = await moveSecretUnderKey(this.options.database, {
        ...input,
        max: setting.keyed.max,
      });
      if (moved === "too_many") {
        throw new PluginRefusal(
          "plugin.too_many",
          `the secret ${name} keeps ${setting.keyed.max} keys at most`,
        );
      }
      return moved === "moved";
    }
    if (method === "has" || method === "status") {
      const under = args[1];
      // Without a key, the one value: for a keyed secret, the value it kept from before it was
      // keyed, which `move` puts under a key. A key of a secret that keeps one value, or a key
      // not spelled as one, stands unset, as a name that is no secret setting does.
      const row =
        under === undefined
          ? await readSecret(this.options.database, workspaceId, key, name)
          : setting?.keyed !== undefined && isPluginSecretKey(under)
            ? await readKeyedSecret(this.options.database, workspaceId, key, name, under)
            : undefined;
      return method === "has" ? standing(row).set : standing(row);
    }
    if (method !== "sign" && method !== "verify") {
      throw new PluginRefusal("plugin.invalid_args", `secrets.${method} is not a call`);
    }
    const algorithm = args[method === "sign" ? 2 : 3];
    if (algorithm !== "hmac-sha256") {
      throw new PluginRefusal("plugin.invalid_args", "the algorithm is hmac-sha256");
    }
    // A secret for verifying signs nothing, so that a request cannot be forged with it; a keyed
    // one goes into requests alone.
    if (setting?.keyed !== undefined) {
      throw new PluginRefusal(
        "plugin.forbidden",
        `the secret ${name} keeps a value per key and signs nothing`,
      );
    }
    // A name the manifest does not have is the plugin's mistake, as it is in a request, and no
    // secret for an administrator to set.
    if (method === "sign" && this.secretSetting(entry, name).use === "verify") {
      throw new PluginRefusal("plugin.forbidden", `the secret ${name} verifies and signs nothing`);
    }
    const row = await readSecret(this.options.database, workspaceId, key, name);
    const expired = row?.expiresAt !== undefined && row.expiresAt.getTime() <= now.getTime();
    const secrets = this.options.secrets;
    const value =
      row === undefined || expired || secrets === undefined
        ? undefined
        : secrets.open("plugin-secret", row.sealed);
    if (value === undefined) {
      if (method === "verify") {
        return false;
      }
      throw new PluginRefusal(
        "plugin.secret_unset",
        expired ? `the secret ${name} expired` : `the secret ${name} is not set`,
        { secret: name },
      );
    }
    const payload = args[1];
    const bytes =
      typeof payload === "string"
        ? Buffer.from(payload, "utf8")
        : payload instanceof Uint8Array
          ? Buffer.from(payload)
          : undefined;
    if (bytes === undefined) {
      throw new PluginRefusal("plugin.invalid_args", "the payload is text or bytes");
    }
    const signature = createHmac("sha256", value).update(bytes).digest("hex");
    if (method === "sign") {
      return signature;
    }
    const given = typeof args[2] === "string" ? args[2].toLowerCase() : "";
    return (
      given.length === signature.length &&
      timingSafeEqual(Buffer.from(given, "utf8"), Buffer.from(signature, "utf8"))
    );
  }
}
