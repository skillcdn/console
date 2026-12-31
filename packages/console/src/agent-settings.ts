import * as z from "zod/mini";
import { restAvatarPartsSchema } from "./avatar-parts.js";
import { MAX_DECIDERS } from "./limits.js";
import { isSecretName } from "./secret-name.js";
import { takenText } from "./text.js";
import { PERSON_KINDS } from "./vocabulary.js";

// An agent account's settings (ADR-0385, docs/specs/runner/settings.md): what the account is,
// whichever machine its runner is on and where it has none. The console keeps them, one small
// document an account; the account reads them and so do its supervisors, and its runner works
// by them. They name things and hold no secret. What is of one machine, where a product's
// command is, its permission mode, the browser, the jobs, stays in the desk's `runner.json`
// (`runner/config.ts`), which reads the same words for the keys it still takes from a desk
// written before.

/** A module's name, as a registry spells one. */
export const moduleName = z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/));
/** The name of an environment variable. */
const variable = z.string().check(z.regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/));
/** A file under the desk's ignored `work/`: a name or a few folders deep, never out of it. */
const workFile = z.string().check(
  z.minLength(1),
  z.maxLength(200),
  z.regex(/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/),
  z.refine(
    (path) => !path.split("/").some((part) => part === "." || part === ".."),
    "stays in work/",
  ),
);
const secretName = z.string().check(z.refine(isSecretName, "is the name of a secret"));
/** How many names a list of them holds at the most. */
export const MAX_SETTING_ENTRIES = 50;
const bounded = <T extends Record<string, string>>(entries: T): boolean =>
  Object.keys(entries).length <= MAX_SETTING_ENTRIES;
/** The wake sources an account names beside the console's own, at the most. */
export const MAX_WAKE_SOURCES = 10;

/**
 * An emoji of a status (ADR-0170), by its name between colons as a messenger spells one: never
 * the character itself, and nothing a messenger would read as words.
 */
const statusEmoji = z
  .string()
  .check(
    z.regex(/^:[a-z0-9_+-]{1,64}:$/, "is an emoji by its name between colons, as :hourglass:"),
  );
const ONE_LINE = /^[^\r\n]+$/;
/** The words of a status as they were kept: one line within what a messenger shows of one, read by its bounds alone (ADR-0358). */
const keptText = (most: number) =>
  z
    .string()
    .check(
      z.refine(
        (text) => ONE_LINE.test(text) && text.length <= most && text.trim() === text,
        `is one line of plain words, ${most} characters at the most`,
      ),
    );
/** The same as somebody says them: with no character that hides. */
const statusText = (most: number) => keptText(most).check(z.superRefine(takenText("line")));
/** The most a status says: what the messenger of the one source that shows one takes. */
const MAX_STATUS_TEXT = 100;
/**
 * What the words of the usage limit go on with where the moment is known: `{time}` stands for
 * it. Short enough that the two together, with the longest moment, stay within a status.
 */
const MAX_STATUS_LIMITED_TEXT = 60;
const MAX_STATUS_BACK = 24;
const keptBack = z
  .string()
  .check(
    z.refine(
      (text) =>
        ONE_LINE.test(text) &&
        text.length <= MAX_STATUS_BACK &&
        text.trim() === text &&
        text.split("{time}").length === 2,
      `is a few plain words with {time} in them once, ${MAX_STATUS_BACK} characters at the most`,
    ),
  );
const statusBack = keptBack.check(z.superRefine(takenText("line")));
/** The seconds a turn is given before the agent is shown as at work: where nothing says, and the least and the most that may be said. */
export const STATUS_AFTER = 30;
const MIN_STATUS_AFTER = 5;
const MAX_STATUS_AFTER = 600;
/**
 * The minutes between two times a wake source hands over what it gathered (ADR-0216): the least
 * and the most that may be said. Where nothing says, the source's own, sixty.
 */
export const MIN_GATHER_EVERY = 15;
export const MAX_GATHER_EVERY = 24 * 60;
/**
 * The most wakes at once one outsider may be let cause within an hour, and outsiders altogether
 * within a day (ADR-0354). Where nothing says, the source's own: twenty and a hundred.
 */
export const MAX_OUTSIDERS_AN_HOUR = 600;
export const MAX_OUTSIDERS_A_DAY = 10_000;

// What a page offers to choose from and shows where nothing is said. The runner's modules and
// its wake sources are the word on each (`runner/modules.ts`), which a page does not load: a test
// there holds these to them.
/** The drivers the package ships, the one an account runs with where none is named first. */
export const SHIPPED_DRIVERS = ["claude", "codex", "acp", "claude-cloud", "codex-cloud"] as const;
/** The wake sources the package ships beside the console's own. */
export const SHIPPED_WAKE_SOURCES = ["slack", "discord"] as const;
/** What a source gathers by where the settings say nothing: minutes, and the wakes of outsiders. */
export const GATHERED_UNLESS_SAID = {
  every: 60,
  outsiders: { every: 30, hour: 20, day: 100 },
} as const;

const statusAfter = z
  .int("is a whole number of seconds")
  .check(
    z.gte(MIN_STATUS_AFTER, `is ${MIN_STATUS_AFTER} seconds at the least`),
    z.lte(MAX_STATUS_AFTER, `is ${MAX_STATUS_AFTER} seconds at the most`),
  );
/** How a status is shown: its emoji and its words, each the source's own where left out. */
const statusLook = z.strictObject({
  emoji: z.optional(statusEmoji),
  text: z.optional(statusText(MAX_STATUS_TEXT)),
});
const statusLimited = z.strictObject({
  emoji: z.optional(statusEmoji),
  text: z.optional(statusText(MAX_STATUS_LIMITED_TEXT)),
  back: z.optional(statusBack),
});
const statusShown = z.strictObject({
  after: z.optional(statusAfter),
  thinking: z.optional(statusLook),
  working: z.optional(statusLook),
  limited: z.optional(statusLimited),
});
const STATUS_WORDS = "is false, or what is shown: after, thinking, working, limited";

const gatherEvery = z
  .int("is a whole number of minutes")
  .check(
    z.gte(MIN_GATHER_EVERY, `is ${MIN_GATHER_EVERY} minutes at the least`),
    z.lte(MAX_GATHER_EVERY, `is ${MAX_GATHER_EVERY} minutes at the most`),
  );
const outsiders = z.strictObject({
  every: z.optional(gatherEvery),
  hour: z.optional(
    z
      .int("is a whole number of wakes")
      .check(
        z.gte(0, "is 0 at the least"),
        z.lte(MAX_OUTSIDERS_AN_HOUR, `is ${MAX_OUTSIDERS_AN_HOUR} at the most`),
      ),
  ),
  day: z.optional(
    z
      .int("is a whole number of wakes")
      .check(
        z.gte(0, "is 0 at the least"),
        z.lte(MAX_OUTSIDERS_A_DAY, `is ${MAX_OUTSIDERS_A_DAY} at the most`),
      ),
  ),
});
const gather = z.strictObject({ every: z.optional(gatherEvery), outsiders: z.optional(outsiders) });

/**
 * A name a provider gives something of the account's on its own machines (ADR-0381), an
 * environment or a conversation there: one word, handed to the product's command as one, so
 * nothing a command line would read as an option or as more than a word. An environment's is two
 * ids of the provider's with a tilde between them, and is good whole alone.
 */
const CLOUD_ENVIRONMENT = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,199}$/;
const CLOUD_ENVIRONMENT_WORDS =
  "is one name of letters, digits, dots, hyphens, underscores and tildes, as the provider gives it, 200 characters at the most";
const cloudEnvironment = z
  .string(CLOUD_ENVIRONMENT_WORDS)
  .check(z.regex(CLOUD_ENVIRONMENT, CLOUD_ENVIRONMENT_WORDS));
/** The name a `cloud.environment` gives, where it reads as one: nothing for any other, which never becomes a word of a command line. */
export const cloudEnvironmentOf = (environment: string | undefined): string | undefined =>
  environment !== undefined && CLOUD_ENVIRONMENT.test(environment) ? environment : undefined;
const CLOUD_WORD_WORDS =
  "is one name of letters, digits, dots, hyphens and underscores, as the provider gives it, 100 characters at the most";
/**
 * A conversation there by its address at the product's page, which names it last (ADR-0383):
 * what a person copies from a browser. Its host is the product's own, written here and never
 * read from what is said, and what follows the name, a query, is let go.
 */
const CLOUD_SESSION_ADDRESS =
  /^https:\/\/claude\.ai\/code\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})(?:[?#][A-Za-z0-9._~%&=+-]{0,200})?$/;
const CLOUD_SESSION_WORDS = `${CLOUD_WORD_WORDS}, or its address at the product's page, https://claude.ai/code/ and that name`;
const cloudSession = z
  .string(CLOUD_SESSION_WORDS)
  .check(
    z.refine(
      (value) =>
        /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value) || CLOUD_SESSION_ADDRESS.test(value),
      CLOUD_SESSION_WORDS,
    ),
  );
/** The name of the conversation a `cloud.session` names: the name itself, or the one its address ends with. */
export const cloudSessionOf = (session: string | undefined): string | undefined =>
  session === undefined ? undefined : (CLOUD_SESSION_ADDRESS.exec(session)?.[1] ?? session);
/**
 * The address of the conversation at its product's page, where the settings tell one: as a
 * person pasted it, or by a name the product's own addresses end with. Nothing for any other
 * name, whose address nobody knows (ADR-0391).
 */
export const cloudSessionAddress = (session: string | undefined): string | undefined => {
  const name = cloudSessionOf(session);
  return name !== undefined && (name !== session || name.startsWith("session_"))
    ? `https://claude.ai/code/${name}`
    : undefined;
};
const CLOUD_REPOSITORY_WORDS = "is a repository as owner/name";
const cloudRepository = z
  .string(CLOUD_REPOSITORY_WORDS)
  .check(
    z.regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9._-]{1,100}$/, CLOUD_REPOSITORY_WORDS),
  );
const CLOUD_WORDS = "is of the keys environment, session and repository, and no other";
const cloudShape = {
  environment: z.optional(cloudEnvironment),
  session: z.optional(cloudSession),
  repository: z.optional(cloudRepository),
};

const secretsEnv = z.record(variable, secretName).check(z.refine(bounded, "too many"));
const secretsFiles = z.record(workFile, secretName).check(z.refine(bounded, "too many"));

/** How a conversation goes on from one session to the next. */
export const AGENT_CONVERSATIONS = ["continuous", "daily", "weekly"] as const;
/**
 * Where an account's runner is: on a `machine` somebody keeps for it, or `hosted`, kept by the
 * deployment itself for an account with no machine. Left out, a machine.
 */
export const AGENT_RUNS = ["machine", "hosted"] as const;
export type AgentRuns = (typeof AGENT_RUNS)[number];
/** The word of `costs` that leaves what costs money to the account itself. */
export const COSTS_ITSELF = "itself";
/** How many members `costs` names beside the account's supervisors: with its manager, as many as one decision is for. */
export const MAX_COST_MEMBERS = MAX_DECIDERS - 1;
/** Taken in any case and kept in the one the database writes an id in, which these are compared with. */
const costMember = z.uuid().check(z.toLowerCase());
const costs = z.union(
  [
    z.literal(COSTS_ITSELF),
    z.array(costMember).check(z.minLength(1), z.maxLength(MAX_COST_MEMBERS)),
  ],
  `is ${COSTS_ITSELF}, or the ids of one to ${MAX_COST_MEMBERS} members`,
);

/** The words `runner.json` and the settings share, each as one key reads: for the file's own schema. */
export const SETTING_WORDS = {
  driver: moduleName,
  wake: z.array(moduleName).check(z.maxLength(MAX_WAKE_SOURCES)),
  conversation: z.enum(AGENT_CONVERSATIONS),
  secretsEnv,
  secretsFiles,
  /** `false` shows nothing at all; else what is shown, each part the source's own where left out. */
  status: z.union([z.literal(false), statusShown], STATUS_WORDS),
  gather,
  cloud: z.strictObject(cloudShape, CLOUD_WORDS),
} as const;

/**
 * An account's settings as the console keeps and takes them: every key may be left out, which
 * is the default, and a key or a word under one that is not known is refused whole, so that a
 * mistyped name is said and never dropped.
 *
 * - `driver`: the product's driver; `claude` where none is named.
 * - `wake`: the wake sources beside the console's own.
 * - `conversation`: whether the conversation goes on from one session to the next, or begins
 *   anew when the session is idle at the day's or the week's start.
 * - `secrets`: which secrets of the account's store a session is handed, as environment
 *   variables (`env`) and as files of mode 600 under the desk's `work/` (`files`). Names, never
 *   a value.
 * - `status`: how the agent stands to whoever waits for it at a messenger (ADR-0170).
 * - `gather`: how often what wakes nobody is handed over (ADR-0216), and what people outside
 *   the console may cost (ADR-0354).
 * - `cloud`: where a product works that works on its provider's machines (ADR-0381).
 * - `runs`: where the account's runner is.
 * - `costs`: who decides what costs money, beside its supervisors, or that it does itself
 *   (ADR-0374).
 */
export const agentSettingsSchema = z.strictObject({
  driver: z.optional(SETTING_WORDS.driver),
  wake: z.optional(SETTING_WORDS.wake),
  conversation: z.optional(SETTING_WORDS.conversation),
  secrets: z.optional(
    z.strictObject({ env: z.optional(secretsEnv), files: z.optional(secretsFiles) }),
  ),
  status: z.optional(SETTING_WORDS.status),
  gather: z.optional(SETTING_WORDS.gather),
  cloud: z.optional(SETTING_WORDS.cloud),
  runs: z.optional(z.enum(AGENT_RUNS)),
  costs: z.optional(costs),
});
export type AgentSettings = z.infer<typeof agentSettingsSchema>;
export type AgentSettingKey = keyof AgentSettings;

/** Every setting by its key, in the order a listing says them. */
export const AGENT_SETTING_KEYS = [
  "runs",
  "driver",
  "cloud",
  "wake",
  "conversation",
  "costs",
  "gather",
  "status",
  "secrets",
] as const satisfies readonly AgentSettingKey[];

/**
 * The settings that were keys of a desk's `runner.json` before the console kept them: what a
 * runner hands the console once, from a desk written before (ADR-0385).
 */
export const MOVED_SETTING_KEYS = [
  "driver",
  "wake",
  "conversation",
  "secrets",
  "status",
  "gather",
  "cloud",
] as const satisfies readonly AgentSettingKey[];

/**
 * Whose word a setting is (ADR-0385). Most are the account's own to say, as its supervisors
 * may. Which secrets a session is handed is the account's alone, as its store is (ADR-0087):
 * a supervisor reads the names and changes none. What bounds cost, who decides it and where the
 * account runs are its supervisors' alone (ADR-0354, ADR-0374): the account reads them.
 */
export const OWN_SETTING_KEYS: readonly AgentSettingKey[] = ["secrets"];
export const SUPERVISED_SETTING_KEYS: readonly AgentSettingKey[] = ["costs", "gather", "runs"];

/** Whether a setting is `who`'s to change: the account itself, or a supervisor of it. */
export function maySetSetting(who: "account" | "supervisor", key: AgentSettingKey): boolean {
  return who === "account"
    ? !SUPERVISED_SETTING_KEYS.includes(key)
    : !OWN_SETTING_KEYS.includes(key);
}

/** The most an account's settings are, as JSON: they name a few things. */
export const MAX_AGENT_SETTINGS_LENGTH = 32 * 1024;
/** The most words of them somebody names as not read, and the most the path of one is. */
const MAX_NOT_READ = 1000;
const MAX_NOT_READ_LENGTH = 512;

// What the console answers is read by a command that may be older than the console, and what it
// keeps by a release that may be older than the one that wrote it: a word that is not known there
// is passed over, each for itself (`readAgentSettings`), and never refuses the whole.
// The words of a status are read by their bounds alone: what was kept before the rule on
// characters grew stricter is no reason to lose what an account is.
const answeredLook = z.object({
  ...statusLook.shape,
  text: z.optional(keptText(MAX_STATUS_TEXT)),
});
/** What is shown, as it is read of an answer: an object under `status` is read by this alone, so that a word of another type is left out by its own path and not with all beside it. */
const answeredStatus = z.object({
  after: z.optional(statusAfter),
  thinking: z.optional(answeredLook),
  working: z.optional(answeredLook),
  limited: z.optional(
    z.object({
      ...statusLimited.shape,
      text: z.optional(keptText(MAX_STATUS_LIMITED_TEXT)),
      back: z.optional(keptBack),
    }),
  ),
});
const answeredSettings = z.object({
  driver: z.optional(SETTING_WORDS.driver),
  wake: z.optional(SETTING_WORDS.wake),
  conversation: z.optional(SETTING_WORDS.conversation),
  secrets: z.optional(z.object({ env: z.optional(secretsEnv), files: z.optional(secretsFiles) })),
  status: z.optional(z.union([z.literal(false), answeredStatus])),
  gather: z.optional(
    z.object({
      every: z.optional(gatherEvery),
      outsiders: z.optional(z.object(outsiders.shape)),
    }),
  ),
  cloud: z.optional(z.object(cloudShape)),
  runs: z.optional(z.enum(AGENT_RUNS)),
  costs: z.optional(costs),
});

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** What `said` holds that is not in what was `read` of it, by its path. */
const passedOver = (said: unknown, read: unknown, path: string): string[] =>
  !isObject(said) || !isObject(read)
    ? []
    : Object.entries(said).flatMap(([name, inner]) =>
        Object.hasOwn(read, name)
          ? passedOver(inner, read[name], `${path}${name}.`)
          : [`${path}${name}`],
      );

/** `said` without the word at `path`, a list whole and not its entry: nothing where `path` is `said` itself. */
function without(said: unknown, path: readonly PropertyKey[]): unknown {
  const [name, ...further] = path;
  if (name === undefined || !isObject(said)) {
    return undefined;
  }
  if (!Object.hasOwn(said, name)) {
    return said;
  }
  const { [name as string]: there, ...rest } = said;
  const inner = without(there, further);
  return inner === undefined ? rest : inner === there ? said : { ...rest, [name]: inner };
}

/** What `schema` takes of a value, each word under it that it does not take left out alone. */
function readOf(schema: z.core.$ZodType, value: unknown): unknown {
  let said = value;
  while (said !== undefined) {
    const read = z.safeParse(schema, said);
    if (read.success) {
      return read.data;
    }
    const before: unknown = said;
    said = read.error.issues.reduce<unknown>((left, issue) => without(left, issue.path), said);
    if (said === before) {
      return undefined;
    }
  }
  return undefined;
}

/** What this release reads of a document, key by key: `{}` for one of which it reads no word. */
const readKeys = (document: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(answeredSettings.shape).flatMap(([key, schema]) => {
      const said = Object.hasOwn(document, key) ? document[key] : undefined;
      const read = readOf(key === "status" && isObject(said) ? answeredStatus : schema, said);
      return read === undefined ? [] : [[key, read]];
    }),
  );

/**
 * Settings as they stand somewhere, in the console's own store or in its answer, read word by
 * word (ADR-0385): a key this release does not know, or whose value it does not take, or such a
 * word under a key, is left out alone, so that one word of a later release costs an account
 * nothing else of what it is. What was left out is named (`notRead`) by its path, and never its
 * value: a key that holds nothing else is at its default. What is no document of settings at all
 * is none.
 */
export function readAgentSettings(document: unknown): {
  readonly settings: AgentSettings;
  readonly notRead: readonly string[];
} {
  if (!isObject(document)) {
    return { settings: {}, notRead: [] };
  }
  const read = readKeys(document);
  return { settings: pruned(read) as AgentSettings, notRead: passedOver(document, read, "") };
}

const count = z.int().check(z.nonnegative());

/**
 * A member `costs` names, as whoever reads the settings is told who that is (ADR-0418), also one
 * they see by no other rule: as a member found by their login is answered, and whether their
 * answer counts now (`answers`), which it does not for one who left, or who reports to the
 * account and does not administer.
 */
export const restCostMemberSchema = z.object({
  id: z.uuid(),
  login: z.string(),
  name: z.nullable(z.string()),
  avatar: z.nullable(z.string()),
  kind: z.enum(PERSON_KINDS),
  handle: z.nullable(z.string()),
  avatarParts: z.nullable(restAvatarPartsSchema),
  answers: z.boolean(),
});
export type RestCostMember = z.infer<typeof restCostMemberSchema>;

/**
 * `GET /api/v1/agents/<handle>/settings`: the account's settings as the console keeps them, a
 * key left out being the default; who the members are that `costs` names, in its order; how many
 * times they were said anew, which the runner's
 * heartbeat is answered too; whether a desk's `runner.json` was taken into them already, after
 * which no desk's file counts for these keys; when they were last changed, `null` for never;
 * and what the console keeps of them and does not read, by name (`notRead`), with what the
 * reader of the answer does not read itself added to it.
 */
export const restAgentSettingsSchema = z.pipe(
  z.transform((answer: unknown): unknown => {
    if (!isObject(answer) || !isObject(answer.settings)) {
      return answer;
    }
    const { settings, notRead } = readAgentSettings(answer.settings);
    const there = Array.isArray(answer.notRead) ? (answer.notRead as unknown[]) : [];
    return { ...answer, settings, notRead: [...new Set([...there, ...notRead])] };
  }),
  z.object({
    settings: answeredSettings,
    costMembers: z._default(z.array(restCostMemberSchema), []),
    revision: count,
    moved: z.boolean(),
    updatedAt: z.nullable(z.iso.datetime()),
    notRead: z._default(z.array(z.string()), []),
  }),
);
export type RestAgentSettings = z.infer<typeof restAgentSettingsSchema>;

/**
 * What `PATCH /api/v1/agents/<handle>/settings` takes: the keys to change, each whole, `null`
 * for one put back to its default, `{}` for one emptied of all that is read of it, a key left
 * out staying as it is; and, where whoever asks read them first, the `revision` they read, so
 * that a change made meanwhile is not written over, and what they were answered and did not
 * read (`notRead`), which stays as it stands: they may be older than the console they ask
 * (`settingsSaid`).
 */
export const restAgentSettingsInputSchema = z.strictObject({
  settings: z.strictObject({
    driver: z.optional(z.nullable(SETTING_WORDS.driver)),
    wake: z.optional(z.nullable(SETTING_WORDS.wake)),
    conversation: z.optional(z.nullable(SETTING_WORDS.conversation)),
    secrets: z.optional(
      z.nullable(z.strictObject({ env: z.optional(secretsEnv), files: z.optional(secretsFiles) })),
    ),
    status: z.optional(z.nullable(SETTING_WORDS.status)),
    gather: z.optional(z.nullable(SETTING_WORDS.gather)),
    cloud: z.optional(z.nullable(SETTING_WORDS.cloud)),
    runs: z.optional(z.nullable(z.enum(AGENT_RUNS))),
    costs: z.optional(z.nullable(costs)),
  }),
  revision: z.optional(count),
  notRead: z.optional(
    z.array(z.string().check(z.maxLength(MAX_NOT_READ_LENGTH))).check(z.maxLength(MAX_NOT_READ)),
  ),
});
export type RestAgentSettingsInput = z.infer<typeof restAgentSettingsInputSchema>;

/**
 * What `POST /api/v1/agents/me/settings/moved` takes, from the account's runner: the keys a
 * desk's `runner.json` held that the console keeps now. Taken once an account: each fills
 * what the console holds no word of, and from then on no desk's file counts.
 */
export const restAgentSettingsMovedInputSchema = z.strictObject({
  settings: z.strictObject({
    driver: z.optional(SETTING_WORDS.driver),
    wake: z.optional(SETTING_WORDS.wake),
    conversation: z.optional(SETTING_WORDS.conversation),
    secrets: z.optional(
      z.strictObject({ env: z.optional(secretsEnv), files: z.optional(secretsFiles) }),
    ),
    status: z.optional(SETTING_WORDS.status),
    gather: z.optional(SETTING_WORDS.gather),
    cloud: z.optional(SETTING_WORDS.cloud),
  }),
});
export type RestAgentSettingsMovedInput = z.infer<typeof restAgentSettingsMovedInputSchema>;

/** A setting with nothing under it is none: `{}` reads as left out, so that an emptied key is the default again. */
const isEmpty = (value: unknown): boolean =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.values(value).every((inner) => inner === undefined || isEmpty(inner));

/** Whether two values say the same, in whatever order each has its keys: a store keeps an order of its own. */
const alike = (one: unknown, other: unknown): boolean =>
  isObject(one) && isObject(other)
    ? Object.keys(one).length === Object.keys(other).length &&
      Object.entries(one).every(
        ([name, inner]) => Object.hasOwn(other, name) && alike(inner, other[name]),
      )
    : JSON.stringify(one) === JSON.stringify(other);

/**
 * What is kept in place of `held` where `next` is said of it, or no word any more
 * (`undefined`). What this release did not read of it (`read` is what it did) is left standing,
 * at every depth, so an object goes only when nothing at all is left in it.
 */
function written(held: unknown, read: unknown, next: unknown): unknown {
  if (next !== undefined && !isObject(next)) {
    return next;
  }
  const said = next ?? {};
  const [kept, known] = isObject(held) && isObject(read) ? [held, read] : [{}, {}];
  // What an object has of itself: every one answers to `toString`, which a variable may be called.
  const at = (from: Readonly<Record<string, unknown>>, name: string): unknown =>
    Object.hasOwn(from, name) ? from[name] : undefined;
  const left = [...new Set([...Object.keys(kept), ...Object.keys(said)])]
    .map((name): readonly [string, unknown] => [
      name,
      Object.hasOwn(known, name)
        ? written(at(kept, name), known[name], at(said, name))
        : (at(said, name) ?? at(kept, name)),
    ])
    .filter(([, inner]) => inner !== undefined);
  return left.length === 0 ? undefined : Object.fromEntries(left);
}

/**
 * The settings with `change` taken into them: a key that is `null` is left out from then on, as
 * is one emptied with nothing left in it, and one not named stays. `before` may be the document
 * as it is kept, with what a later release wrote into it: that stays as it is, a word under a key
 * that is changed or emptied among it, until the key is put back to its default (`null`). So does
 * what whoever says the change did not read (`notRead`), who is older than this release.
 * Answers which keys are another than they were.
 */
export function changedSettings(
  before: AgentSettings | Readonly<Record<string, unknown>>,
  change: RestAgentSettingsInput["settings"],
  notRead: readonly string[] = [],
): { readonly settings: AgentSettings; readonly keys: readonly AgentSettingKey[] } {
  const held = before as Readonly<Record<string, unknown>>;
  const read = notRead.reduce<Readonly<Record<string, unknown>>>((left, path) => {
    const known = without(left, partsOf(path));
    return isObject(known) ? known : left;
  }, readKeys(held));
  const next: Record<string, unknown> = { ...held };
  const keys: AgentSettingKey[] = [];
  for (const key of AGENT_SETTING_KEYS) {
    const said = change[key];
    if (said === undefined) {
      continue;
    }
    const value = said === null ? undefined : written(held[key], read[key], pruned(said));
    if (alike(value, held[key])) {
      continue;
    }
    keys.push(key);
    if (value === undefined) {
      delete next[key];
    } else {
      next[key] = value;
    }
  }
  return { settings: next as AgentSettings, keys };
}

/** A value without what is empty under it, so that the same settings are always written the same way. */
function pruned(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const kept = Object.entries(value)
    .filter(([, inner]) => inner !== undefined && !isEmpty(inner))
    .map(([name, inner]) => [name, pruned(inner)] as const);
  return Object.fromEntries(kept);
}

/**
 * What a desk's file fills of the settings (ADR-0385): each key the console holds no word of
 * takes the file's, and one it holds stays, also one this release does not read. Answers which
 * keys were filled.
 */
export function filledSettings(
  before: AgentSettings | Readonly<Record<string, unknown>>,
  file: RestAgentSettingsMovedInput["settings"],
): { readonly settings: AgentSettings; readonly keys: readonly AgentSettingKey[] } {
  const unset: Partial<Record<AgentSettingKey, unknown>> = {};
  for (const key of MOVED_SETTING_KEYS) {
    if (!Object.hasOwn(before, key) && file[key] !== undefined) {
      unset[key] = file[key];
    }
  }
  return changedSettings(before, unset as RestAgentSettingsInput["settings"]);
}

/**
 * A change as whoever read the settings says it: only on what they read, and with what they did
 * not read of it named, so that the console keeps that also where it reads it itself.
 */
export function settingsSaid(
  read: Pick<RestAgentSettings, "revision" | "notRead">,
  settings: RestAgentSettingsInput["settings"],
): RestAgentSettingsInput {
  return {
    settings,
    revision: read.revision,
    ...(read.notRead.length === 0 ? {} : { notRead: read.notRead }),
  };
}

/** A path's parts. Under `secrets.env` and `secrets.files` what follows is one name, dots and all: a file's name has them. */
function partsOf(path: string): string[] {
  const parts = path.split(".");
  return parts[0] === "secrets" && parts.length > 3
    ? [...parts.slice(0, 2), parts.slice(2).join(".")]
    : parts;
}

/**
 * One setting read or changed by a path of its keys with dots between, as the command and a
 * page name one: `driver`, `gather.outsiders.day`, `secrets.env.GH_TOKEN`. `settingAt` answers
 * what stands there, nothing where nothing does.
 */
export function settingAt(settings: AgentSettings, path: string): unknown {
  let at: unknown = settings;
  for (const part of partsOf(path)) {
    if (at === null || typeof at !== "object" || Array.isArray(at)) {
      return undefined;
    }
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

/**
 * The whole of a setting's key with `value` put at `path` under it, or taken away there with
 * `undefined`: what a change of one word sends, since a key is changed whole. The last word under
 * a key taken away leaves it emptied (`{}`), and not at its default (`null`), which takes what a
 * later release wrote there too. Nothing for a path that names no setting.
 */
export function settingWith(
  settings: AgentSettings,
  path: string,
  value: unknown,
): { readonly key: AgentSettingKey; readonly whole: unknown } | undefined {
  const [first, ...rest] = partsOf(path);
  const key = AGENT_SETTING_KEYS.find((one) => one === first);
  if (key === undefined || rest.some((part) => part.length === 0)) {
    return undefined;
  }
  if (rest.length === 0) {
    return { key, whole: value === undefined ? null : value };
  }
  const put = (under: unknown, parts: readonly string[]): unknown => {
    const [part, ...further] = parts;
    if (part === undefined) {
      return value;
    }
    const held =
      under !== null && typeof under === "object" && !Array.isArray(under)
        ? { ...(under as Record<string, unknown>) }
        : {};
    const inner = put(held[part], further);
    if (inner === undefined) {
      delete held[part];
    } else {
      held[part] = inner;
    }
    return held;
  };
  const whole = put(settings[key], rest);
  return { key, whole: isEmpty(whole) ? {} : whole };
}

/**
 * One word said of the settings, as the command's `--set` and `--default` say it and a link to
 * the account's page carries it: the path of a setting, and what it is to be as text, or nothing
 * where it is put back to its default. A list, `wake` or `costs`, is said whole (`kim,lee`), or
 * one by one, which leaves the rest as it stands: `+kim` puts one on it and `-lee` takes one off.
 */
export interface SettingSaid {
  readonly path: string;
  readonly value: string | undefined;
}

/** What `<path>=<value>` says, or nothing where it is no such word or names no setting. */
export function settingSaidOf(word: string): SettingSaid | undefined {
  const at = word.indexOf("=");
  const said = { path: word.slice(0, Math.max(at, 0)).trim(), value: word.slice(at + 1).trim() };
  return said.value !== "" && isSettingPath(said.path) ? said : undefined;
}

/** Whether a path names a setting, or a word under one. */
export const isSettingPath = (path: string): boolean => settingWith({}, path, 0) !== undefined;

/** The settings that are lists, each with what it stands at where nothing is said of it. */
const LISTS: ReadonlyMap<string, readonly string[]> = new Map([
  ["wake", ["console"]],
  ["costs", []],
]);

/** The words of a list as it was said: between commas, or spaces, which a shell that takes a comma for its own puts in the place of one. */
const listWords = (value: string): readonly string[] => value.trim().split(/\s*,\s*|\s+/);

/** What of a list is said: all of it, or what is put on it and what is taken off. Nothing for a word that mixes the two, or lacks one between its commas. */
function listSaid(
  value: string,
):
  | { readonly whole: readonly string[] }
  | { readonly on: readonly string[]; readonly off: readonly string[] }
  | undefined {
  const words = listWords(value);
  const signed = (sign: string) =>
    words.filter((word) => word.startsWith(sign)).map((word) => word.slice(1));
  const [on, off] = [signed("+"), signed("-")];
  const one = on.length + off.length > 0;
  return [...words, ...on, ...off].includes("") || (one && on.length + off.length < words.length)
    ? undefined
    : one
      ? { on, off }
      : { whole: [...new Set(words)] };
}

/** Whether a word is laid on what stands, whatever that is by then: what somebody else changed meanwhile is no reason to refuse it. */
export const isLaidOnWhatStands = ({ path, value }: SettingSaid): boolean =>
  LISTS.has(path) && value !== undefined && "on" in (listSaid(value) ?? {});

/** The members a word names for `costs`, as it names them, with no sign: a login, a handle or an id. */
export function membersSaid({ path, value }: SettingSaid): readonly string[] {
  const said =
    path !== "costs" || value === undefined || value === COSTS_ITSELF ? undefined : listSaid(value);
  return said === undefined ? [] : "whole" in said ? said.whole : [...said.on, ...said.off];
}

/** The same word with each member it names by their id, as the console keeps them. */
export const withMemberIds = (said: SettingSaid, idOf: (named: string) => string): SettingSaid =>
  said.value === undefined || membersSaid(said).length === 0
    ? said
    : {
        path: said.path,
        value: listWords(said.value)
          .map((word) => (/^[+-]/.test(word) ? `${word[0]}${idOf(word.slice(1))}` : idOf(word)))
          .join(","),
      };

/** What a word may mean for its key, the likeliest first: a list for one that is one, what reads as JSON, and the word itself. */
function settingValues(
  settings: AgentSettings,
  { path, value }: SettingSaid,
): readonly unknown[] | string {
  if (value === undefined) {
    return [undefined];
  }
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    // No JSON: a name, taken as it is written.
  }
  const values = json === undefined ? [value] : [json, value];
  const stands = LISTS.get(path);
  if (stands === undefined || value === COSTS_ITSELF || Array.isArray(json)) {
    return values;
  }
  const said = listSaid(value);
  if (said === undefined) {
    return "is said whole, as a,b, or one by one, as +a,-b";
  }
  if ("whole" in said) {
    return [said.whole];
  }
  const kept = settingAt(settings, path) ?? stands;
  if (!Array.isArray(kept)) {
    return `is ${String(kept)} now, and no list to put one on or to take one off: say all of it`;
  }
  const left = [...new Set([...kept.filter((one) => !said.off.includes(one)), ...said.on])];
  return [left.every((one) => stands.includes(one)) ? undefined : left];
}

/** What a change said word by word comes to: the keys it changes, each whole, and the settings with it in them; or the word that is not taken, and why. */
export type SettingsLaid =
  | {
      readonly change: RestAgentSettingsInput["settings"];
      readonly settings: AgentSettings;
    }
  | { readonly refused: SettingSaid; readonly why: string };

/**
 * A change laid on the settings as they were read: each word is put into the whole of its key,
 * one after the other, and read by the settings' own schema before anything is sent. The members
 * `costs` names are said by their ids (`withMemberIds`).
 */
export function settingsLaid(
  kept: Pick<RestAgentSettings, "settings" | "notRead">,
  said: readonly SettingSaid[],
): SettingsLaid {
  let settings = kept.settings;
  const change: Record<string, unknown> = {};
  for (const word of said) {
    // What is there and was not read is no list to add to: it would be written over.
    const values =
      isLaidOnWhatStands(word) && kept.notRead.includes(word.path)
        ? "was written by a later version and is not read here: say all of it"
        : settingValues(settings, word);
    if (typeof values === "string") {
      return { refused: word, why: values };
    }
    let taken: ReturnType<typeof settingWith>;
    // Read as what it looks like first, and then as text: what the first reading lacked is why.
    let why: string | undefined;
    for (const value of values) {
      const put = settingWith(settings, word.path, value);
      if (put === undefined) {
        continue;
      }
      const parsed = restAgentSettingsInputSchema.safeParse({ settings: { [put.key]: put.whole } });
      if (parsed.success) {
        taken = put;
        break;
      }
      why ??= parsed.error.issues[0]?.message;
    }
    if (taken === undefined) {
      return { refused: word, why: why ?? "it does not read" };
    }
    change[taken.key] = taken.whole;
    settings = changedSettings(settings, { [taken.key]: taken.whole }).settings;
  }
  return { change: change as RestAgentSettingsInput["settings"], settings };
}

/** The words that are its supervisors' to say (`SUPERVISED_SETTING_KEYS`), each with what holds where nobody said it. */
const SUPERVISED_WORDS: readonly (readonly [path: string, unlessSaid: unknown])[] = [
  ["runs", "machine"],
  ["gather.every", GATHERED_UNLESS_SAID.every],
  ["gather.outsiders.every", GATHERED_UNLESS_SAID.outsiders.every],
  ["gather.outsiders.hour", GATHERED_UNLESS_SAID.outsiders.hour],
  ["gather.outsiders.day", GATHERED_UNLESS_SAID.outsiders.day],
  ["costs", []],
];

/** One of these words that comes to something else: what holds before it and after, a default as what it is. */
export interface SupervisedChange {
  readonly path: string;
  readonly from: unknown;
  readonly to: unknown;
}

/**
 * What of a supervisor's words is another in `after` than in `before`, by what holds and not by
 * how it is kept: a default said in so many words is no change, and neither is `costs` with the
 * same members in another order. Whoever is asked for a change is shown these, and an account
 * whose change comes to none of them needs nobody.
 */
export function supervisedChanges(
  before: AgentSettings,
  after: AgentSettings,
): readonly SupervisedChange[] {
  return SUPERVISED_WORDS.flatMap(([path, unlessSaid]) => {
    const [from, to] = [before, after].map((one) => settingAt(one, path) ?? unlessSaid);
    // Those who stay keep their place, and whoever is put on comes after them.
    const next =
      Array.isArray(from) && Array.isArray(to)
        ? [...from.filter((one) => to.includes(one)), ...to.filter((one) => !from.includes(one))]
        : to;
    return JSON.stringify(from) === JSON.stringify(next) ? [] : [{ path, from, to: next }];
  });
}

/**
 * A change of these words and of nothing else, each put into the whole of its key: one that is a
 * default again is taken away alone, as a field that is cleared is, so that what a later release
 * wrote beside it stays.
 */
export function supervisedChangeOf(
  settings: AgentSettings,
  changes: readonly SupervisedChange[],
): RestAgentSettingsInput["settings"] {
  let next = settings;
  const change: Record<string, unknown> = {};
  for (const { path, to } of changes) {
    const [, unlessSaid] = SUPERVISED_WORDS.find(([one]) => one === path) ?? [];
    const isDefault = JSON.stringify(to) === JSON.stringify(unlessSaid);
    const put = settingWith(next, path, isDefault ? undefined : to);
    if (put !== undefined) {
      change[put.key] = put.whole;
      next = changedSettings(next, { [put.key]: put.whole }).settings;
    }
  }
  return change as RestAgentSettingsInput["settings"];
}
