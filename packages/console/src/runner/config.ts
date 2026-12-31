import * as z from "zod/mini";
import {
  type AgentSettings,
  MAX_SETTING_ENTRIES,
  MOVED_SETTING_KEYS,
  type RestAgentSettingsMovedInput,
  restAgentSettingsMovedInputSchema,
  SETTING_WORDS,
} from "../agent-settings.js";
import { MAX_RUNNER_JOB_EVERY, MAX_RUNNER_JOBS, MIN_RUNNER_JOB_EVERY } from "../limits.js";
import { hasForbiddenCodePoint } from "../text.js";
import { RUNNER_JOB_WAKES } from "../vocabulary.js";

export {
  cloudEnvironmentOf,
  cloudSessionOf,
  MAX_GATHER_EVERY,
  MAX_OUTSIDERS_A_DAY,
  MAX_OUTSIDERS_AN_HOUR,
  MIN_GATHER_EVERY,
  STATUS_AFTER,
} from "../agent-settings.js";

// `runner.json` (docs/specs/runner/runner-json.md): in the desk, the working directory the runner
// is started in; written by setup, the agent's from then on. It names things and holds no secret. A
// file the agent wrote is read as any input is: by schema, bounded, and refused whole when it does
// not read. It says what is of this machine: where the product's command is, its permission
// mode, the browser, whether the desk is saved by itself, the jobs. What the account is on any
// machine, its driver, its wake sources, its conversation, the secrets a session is handed, its
// status, what is gathered and where a product works that works elsewhere, the console keeps
// (ADR-0385, `../agent-settings.ts`): a desk written before names those too, and they are read
// here only until the console took them.

/**
 * A channel of a messenger, by the id the messenger gives it, capital letters and digits as
 * `C0123ABCD`: never its name, which changes, and which would be listened to by nobody while
 * the file read as right. Of the key `channels`, which a desk of before 0.6.5 holds.
 */
const channel = z
  .string()
  .check(
    z.regex(/^[A-Z0-9]{2,24}$/, "is a channel's id at the messenger, as C0123ABCD, never its name"),
  );
/**
 * The browsers a desk may name (ADR-0151): `headless`, a Google Chrome with no window and a
 * profile of its own, driven by a program the product is started with; `window`, the same
 * browser and profile with its window, for when someone is to see it; `chrome`, the product's
 * own browser tool, in the Chrome of the OS account with its window; and `none`, for an agent
 * that is to have no browser.
 */
export const RUNNER_BROWSERS = ["headless", "window", "chrome", "none"] as const;
export type RunnerBrowser = (typeof RUNNER_BROWSERS)[number];
/**
 * The seconds a run of a job is given (ADR-0295): where the entry says none, and the least and
 * the most it may say. Past them the runner ends the run with whatever it started.
 */
export const JOB_TIMEOUT = 60;
const MIN_JOB_TIMEOUT = 1;
export const MAX_JOB_TIMEOUT = 600;
/**
 * The minutes after which a job wakes its agent again for what still holds, where the entry
 * says so: the least and the most. Left out, a job wakes once, and again only when what it
 * woke for was over and holds anew.
 */
export const MIN_JOB_AGAIN = 15;
export const MAX_JOB_AGAIN = 7 * 24 * 60;
/** The words a job's command is made of, the command first: how many, and how long each. */
const MAX_JOB_WORDS = 40;
const MAX_JOB_WORD_LENGTH = 400;
/**
 * A job's name: a few lowercase letters, digits and hyphens. What the agent reads its wake
 * under, and what the console lists it by; short enough to be the name of a wake of the
 * account's own with `job-` before it.
 */
const JOB_NAME_WORDS = "is a short name of lowercase letters, digits and hyphens, as probe";
const jobName = z
  .string(JOB_NAME_WORDS)
  .check(z.regex(/^[a-z0-9][a-z0-9-]{0,31}$/, JOB_NAME_WORDS));
/** A word of a job's command: handed to the program as it is written, with no shell between. */
const JOB_WORD_WORDS = `is one word of the command, ${MAX_JOB_WORD_LENGTH} characters at the most, with no control character`;
const jobWord = z
  .string(JOB_WORD_WORDS)
  .check(
    z.refine(
      (word) => word.length <= MAX_JOB_WORD_LENGTH && !hasForbiddenCodePoint(word),
      JOB_WORD_WORDS,
    ),
  );
/**
 * A job (ADR-0295): a command the runner runs by itself every so many minutes, in the desk and
 * without a shell, which costs the agent no turn; the agent is woken only where what the entry
 * names holds. Of the desk's own writing, so read as any input is: a key it does not know is
 * refused with the file, and so is a number outside its bounds. What is refused is said in
 * words the agent can act on, the keys a job has and the shape of its command, and never with a
 * word of the file's own.
 */
const job = z.strictObject(
  {
    name: jobName,
    /** The command and its words, as a list: the program first. */
    run: z
      .array(jobWord, 'is a list, the program first and then its words, as ["node", "probe.mjs"]')
      .check(
        z.minLength(1, "names the program first, then its words"),
        z.maxLength(MAX_JOB_WORDS, `is ${MAX_JOB_WORDS} words at the most`),
        z.refine((words) => (words[0] ?? "").trim().length > 0, "names the program first"),
      ),
    /** The minutes from one run's start to the next. */
    every: z
      .int("is a whole number of minutes")
      .check(
        z.gte(MIN_RUNNER_JOB_EVERY, `is ${MIN_RUNNER_JOB_EVERY} minute at the least`),
        z.lte(MAX_RUNNER_JOB_EVERY, `is ${MAX_RUNNER_JOB_EVERY} minutes at the most`),
      ),
    /** The seconds a run is given. */
    timeout: z._default(
      z
        .int("is a whole number of seconds")
        .check(
          z.gte(MIN_JOB_TIMEOUT, `is ${MIN_JOB_TIMEOUT} second at the least`),
          z.lte(MAX_JOB_TIMEOUT, `is ${MAX_JOB_TIMEOUT} seconds at the most`),
        ),
      JOB_TIMEOUT,
    ),
    /** What the agent is woken for: a run that failed, one that wrote on its standard output, or either. */
    wake: z._default(z.enum(RUNNER_JOB_WAKES, "is failure, output or either"), "failure"),
    /** The minutes after which the agent is woken again for what still holds; left out, once. */
    again: z.optional(
      z
        .int("is a whole number of minutes")
        .check(
          z.gte(MIN_JOB_AGAIN, `is ${MIN_JOB_AGAIN} minutes at the least`),
          z.lte(MAX_JOB_AGAIN, `is ${MAX_JOB_AGAIN} minutes at the most`),
        ),
    ),
  },
  "is a job of the keys name, run, every, timeout, wake and again, and no other",
);
export type RunnerJob = z.infer<typeof job>;

export const runnerConfigSchema = z.object({
  /**
   * The product's driver; `claude` where nothing names one. The account's setting at the
   * console (ADR-0385): read from the file while the console holds none of the file's, and from
   * then on for one thing alone, which product `product` and `permissions` here are for.
   */
  driver: z._default(SETTING_WORDS.driver, "claude"),
  /** The wake sources beside the console's own. The account's setting at the console, as `driver` is. */
  wake: z._default(SETTING_WORDS.wake, ["console"]),
  /**
   * Whether the conversation goes on from one session to the next, or begins anew when the
   * session is idle at the day's or the week's start. The account's setting at the console.
   */
  conversation: z._default(SETTING_WORDS.conversation, "continuous"),
  /**
   * Which secrets of the account's store a session is handed: as environment variables, and as
   * files of mode 600 under `work/`. The account's setting at the console.
   */
  secrets: z._default(
    z.object({
      env: z._default(SETTING_WORDS.secretsEnv, {}),
      files: z._default(SETTING_WORDS.secretsFiles, {}),
    }),
    { env: {}, files: {} },
  ),
  autosave: z._default(z.boolean(), true),
  /**
   * The product's command, where it is another than the driver's own, and the words it is
   * started with, for a driver that has none of its own: `acp`, whose product is whichever
   * program speaks the protocol. Of the product `driver` here names, and of no other.
   */
  product: z.optional(
    z.object({
      command: z.string().check(z.minLength(1), z.maxLength(400)),
      args: z._default(z.array(z.string().check(z.maxLength(400))).check(z.maxLength(40)), []),
    }),
  ),
  /**
   * The permission mode the product is started in, in the product's own word: what runs without
   * asking. Left out, the driver's own for a run nobody attends. Of the product `driver` here
   * names, and of no other.
   */
  permissions: z.optional(z.string().check(z.regex(/^[A-Za-z][A-Za-z0-9-]{0,39}$/))),
  /**
   * The agent's browser, for a driver that starts its product with one (ADR-0140, ADR-0151): a
   * name of a short list, and never words for the product's command line. `headless` where the
   * file names none, a desk written before the name was there among them; `none` is said, and
   * never meant by saying nothing.
   */
  browser: z._default(z.enum(RUNNER_BROWSERS), "headless"),
  /**
   * What a desk written before 0.6.5 names as the channels the agent listens to. Where it
   * listens is the account's own word at the console since (ADR-0190, `console agent listen`),
   * and no conversation is heard whole (ADR-0216): the key is read as it was, so that a file
   * that holds it is not refused, and nothing is done with what it names.
   */
  channels: z.optional(z.array(channel).check(z.maxLength(MAX_SETTING_ENTRIES))),
  /**
   * How the agent stands to whoever waits for it, shown where a wake source has a place for it
   * (ADR-0170): that it is thinking over what was said to it there, that it has been at work
   * for longer than `after` seconds, and that the usage limit of its product stopped it, until
   * when. Each with an emoji and words of the account's own, or the source's where it says
   * none; `false` shows nothing at all. Left out, it is shown in the source's own way, and a
   * turn is given `STATUS_AFTER` seconds. The account's setting at the console.
   */
  status: z.optional(SETTING_WORDS.status),
  /**
   * How what wakes nobody is handed over (ADR-0216): `every` so many minutes, one wake of a
   * wake source carries what was written in the conversations the account is a member of and
   * said to nobody it wakes. Left out, every sixty minutes; never more often than the least,
   * which keeps a busy conversation from waking the agent a message at a time. Under
   * `outsiders`, what people outside the console write to the account (ADR-0354), which costs
   * turns nobody of the team asked for: `every` so many minutes it is handed over in one wake,
   * left out every thirty; `hour` is how many wakes at once one such writer causes within an
   * hour, in a conversation the account answered in or by its own word, left out twenty; and
   * `day` how many all of them cause within a day, left out a hundred. Past either bound what
   * they write is handed over gathered, and with 0 it always is. The account's setting at the
   * console, which its supervisors say, since it is cost.
   */
  gather: z.optional(SETTING_WORDS.gather),
  /**
   * Where a product works that works on a machine the runner cannot reach (ADR-0381), for a
   * driver of such a product: the `environment` the provider keeps for the account's work, by
   * the id the provider gives it; a `session` there for the account's conversation to begin
   * from, by its id, gone on with while the runner keeps none of its own and let go at a
   * reset; and the `repository` the desk is checked out from there.
   * Each is a name and no secret. A driver whose product works in the desk takes nothing of
   * it; left out, the product's own. The account's setting at the console.
   */
  cloud: z.optional(SETTING_WORDS.cloud),
  /**
   * The jobs the runner runs by itself (ADR-0295): each a command at an interval, which costs
   * no turn and wakes the agent only where what it names holds. The account's own to write, as
   * its `browser` is. Left out, as in every desk written so far, there is none.
   */
  jobs: z.optional(
    z.array(job).check(
      z.maxLength(MAX_RUNNER_JOBS, `holds ${MAX_RUNNER_JOBS} jobs at the most`),
      z.refine(
        (jobs) => new Set(jobs.map((one) => one.name)).size === jobs.length,
        "names each job once",
      ),
    ),
  ),
});

export type RunnerConfig = z.infer<typeof runnerConfigSchema> & {
  /** Who decides what costs money (ADR-0374): the settings' word alone, and no key of the file. */
  readonly costs?: AgentSettings["costs"];
};
/** Where a product works that works elsewhere, as `runner.json` names it (ADR-0381). */
export type RunnerCloud = NonNullable<RunnerConfig["cloud"]>;

/** What a runner runs with where there is no `runner.json`: the defaults, and no secret handed to a session. */
export const DEFAULT_RUNNER_CONFIG: RunnerConfig = runnerConfigSchema.parse({});

/** The most a `runner.json` is: it names a few things. */
const MAX_CONFIG_LENGTH = 64 * 1024;

/**
 * `runner.json` as its text says, or what is wrong with it in a few words. Nothing of a file
 * that does not read is used: a runner that guessed would hand a session the wrong secret.
 */
export function parseRunnerConfig(
  text: string,
):
  | { readonly ok: true; readonly config: RunnerConfig }
  | { readonly ok: false; readonly problem: string } {
  if (text.length > MAX_CONFIG_LENGTH) {
    return { ok: false, problem: "runner.json is larger than it may be" };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problem: "runner.json is not readable JSON" };
  }
  const parsed = runnerConfigSchema.safeParse(json);
  if (!parsed.success) {
    const issue = nearest(parsed.error.issues[0]);
    const path = (issue?.path ?? []).map(String).join(".");
    return {
      ok: false,
      problem: `runner.json: ${path.length === 0 ? "" : `${path}: `}${issue?.message ?? "does not read"}`,
    };
  }
  return { ok: true, config: parsed.data };
}

/** What is wrong, as the schema says it, and where. */
interface Problem {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

/**
 * The problem as said nearest to what is wrong. A value that may be one of several shapes is
 * refused as none of them, which names the key and not the word under it that does not read:
 * where one of the shapes was read further in before it failed, its own problem is the one said.
 */
function nearest(issue: z.core.$ZodIssue | undefined): Problem | undefined {
  if (issue === undefined || issue.code !== "invalid_union") {
    return issue;
  }
  const within = issue.errors
    .map((problems) => nearest(problems[0]))
    .filter((inner) => inner !== undefined && inner.path.length > 0)
    .sort((one, other) => (other?.path.length ?? 0) - (one?.path.length ?? 0))[0];
  return within === undefined
    ? issue
    : { path: [...issue.path, ...within.path], message: within.message };
}

/** The keys of `runner.json` that are of the machine, and stay the file's (ADR-0385). */
export const MACHINE_CONFIG_KEYS = [
  "product",
  "permissions",
  "browser",
  "autosave",
  "jobs",
] as const satisfies readonly (keyof RunnerConfig)[];

/**
 * The keys a `runner.json` holds that are the console's to keep (ADR-0385), by name, as the
 * file's own text says them: what a runner hands the console once, and names to the account as
 * no longer read from the file. Nothing for a text that is no JSON object.
 */
export function movedKeysOf(text: string): readonly (typeof MOVED_SETTING_KEYS)[number][] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return [];
  }
  if (json === null || typeof json !== "object" || Array.isArray(json)) {
    return [];
  }
  return MOVED_SETTING_KEYS.filter((key) => Object.hasOwn(json, key));
}

/**
 * What a desk's file says of the settings the console keeps: each key the file's text names,
 * as the file read (`config`), and none it leaves out, so that a default the file never said
 * is not handed over as its word. What the console is handed once (ADR-0385).
 */
export function movedSettingsOf(
  text: string,
  config: RunnerConfig,
): RestAgentSettingsMovedInput["settings"] {
  const keys = movedKeysOf(text);
  const parsed = restAgentSettingsMovedInputSchema.safeParse({
    settings: Object.fromEntries(keys.map((key) => [key, config[key]])),
  });
  return parsed.success ? parsed.data.settings : {};
}

/**
 * What a runner runs with (ADR-0385): of the desk's file what is of the machine, and of the
 * account's settings at the console everything else, a setting left out being the default. No
 * key of the file that the console keeps is read, but for one thing `driver` says of the
 * machine: which product the file's `product` and `permissions` were written for, `claude`
 * where it names none. Under another driver neither is that product's, and both are left out:
 * its command is then its ordinary one, and its permission mode the driver's own.
 */
export function runnerConfigOf(file: RunnerConfig, settings: AgentSettings): RunnerConfig {
  const forIt = file.driver === (settings.driver ?? DEFAULT_RUNNER_CONFIG.driver);
  return {
    ...DEFAULT_RUNNER_CONFIG,
    autosave: file.autosave,
    browser: file.browser,
    ...(forIt && file.product !== undefined ? { product: file.product } : {}),
    ...(forIt && file.permissions !== undefined ? { permissions: file.permissions } : {}),
    ...(file.jobs === undefined ? {} : { jobs: file.jobs }),
    ...(file.channels === undefined ? {} : { channels: file.channels }),
    ...(settings.driver === undefined ? {} : { driver: settings.driver }),
    ...(settings.wake === undefined ? {} : { wake: settings.wake }),
    ...(settings.conversation === undefined ? {} : { conversation: settings.conversation }),
    secrets: { env: settings.secrets?.env ?? {}, files: settings.secrets?.files ?? {} },
    ...(settings.status === undefined ? {} : { status: settings.status }),
    ...(settings.gather === undefined ? {} : { gather: settings.gather }),
    ...(settings.cloud === undefined ? {} : { cloud: settings.cloud }),
    ...(settings.costs === undefined ? {} : { costs: settings.costs }),
  };
}
