import * as z from "zod/mini";
import { MAX_RUNNER_JOB_EVERY, MAX_RUNNER_JOBS, MIN_RUNNER_JOB_EVERY } from "../limits.js";
import { isSecretName } from "../schemas.js";
import { hasForbiddenCodePoint } from "../text.js";
import { RUNNER_JOB_WAKES } from "../vocabulary.js";

// `runner.json` (docs/specs/runner/runner-json.md): in the desk, the working directory the runner
// is started in; written by setup, the agent's from then on. It names things and holds no secret. A
// file the agent wrote is read as any input is: by schema, bounded, and refused whole when it does
// not read.

/** A module's name, as a registry spells one. */
const moduleName = z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/));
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
const MAX_ENTRIES = 50;
/**
 * An emoji of a status (ADR-0170), by its name between colons as a messenger spells one: never
 * the character itself, and nothing a messenger would read as words.
 */
const statusEmoji = z
  .string()
  .check(
    z.regex(/^:[a-z0-9_+-]{1,64}:$/, "is an emoji by its name between colons, as :hourglass:"),
  );
/** The words of a status: one line of plain words, within what a messenger shows of one. */
const statusText = (most: number) =>
  z
    .string()
    .check(
      z.refine(
        (text) =>
          text.length > 0 &&
          text.length <= most &&
          text.trim() === text &&
          !hasForbiddenCodePoint(text),
        `is one line of plain words, ${most} characters at the most`,
      ),
    );
/** The most a status says: what the messenger of the one source that shows one takes. */
const MAX_STATUS_TEXT = 100;
/**
 * What the words of the usage limit go on with where the moment is known: `{time}` stands for
 * it. Short enough that the two together, with the longest moment, stay within a status.
 */
const MAX_STATUS_LIMITED_TEXT = 60;
const MAX_STATUS_BACK = 24;
const statusBack = z
  .string()
  .check(
    z.refine(
      (text) =>
        text.length <= MAX_STATUS_BACK &&
        text.trim() === text &&
        !hasForbiddenCodePoint(text) &&
        text.split("{time}").length === 2,
      `is a few plain words with {time} in them once, ${MAX_STATUS_BACK} characters at the most`,
    ),
  );
/** The seconds a turn is given before the agent is shown as at work: where the desk says none, and the least and the most it may say. */
export const STATUS_AFTER = 30;
const MIN_STATUS_AFTER = 5;
const MAX_STATUS_AFTER = 600;
/**
 * The minutes between two times a wake source hands over what it gathered (ADR-0216): the least
 * and the most a desk may say. Where it says none, the source's own, sixty.
 */
export const MIN_GATHER_EVERY = 15;
export const MAX_GATHER_EVERY = 24 * 60;
/**
 * The most wakes at once a desk may let one outsider cause within an hour, and outsiders
 * altogether within a day (ADR-0354). Where it says none, the source's own: twenty and a hundred.
 */
export const MAX_OUTSIDERS_AN_HOUR = 600;
export const MAX_OUTSIDERS_A_DAY = 10_000;
/** How a status is shown: its emoji and its words, each the source's own where left out. */
const statusLook = (most: number) =>
  z.optional(
    z.strictObject({ emoji: z.optional(statusEmoji), text: z.optional(statusText(most)) }),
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
const bounded = <T extends Record<string, string>>(entries: T): boolean =>
  Object.keys(entries).length <= MAX_ENTRIES;
/**
 * A name a provider gives something of the account's on its own machines (ADR-0381), an
 * environment or a conversation there: one word, handed to the product's command as one, so
 * nothing a command line would read as an option or as more than a word.
 */
const CLOUD_WORD_WORDS =
  "is one name of letters, digits, dots, hyphens and underscores, as the provider gives it, 100 characters at the most";
const cloudWord = z
  .string(CLOUD_WORD_WORDS)
  .check(z.regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, CLOUD_WORD_WORDS));
/**
 * A conversation there by its address at the product's page, which names it last (ADR-0383):
 * what a person copies from a browser. Its host is the product's own, written here and never
 * read from the file, and what follows the name, a query, is let go.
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
const CLOUD_REPOSITORY_WORDS = "is a repository as owner/name";
const cloudRepository = z
  .string(CLOUD_REPOSITORY_WORDS)
  .check(
    z.regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9._-]{1,100}$/, CLOUD_REPOSITORY_WORDS),
  );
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
  /** The product's driver; `claude` where the file names none. */
  driver: z._default(moduleName, "claude"),
  /** The wake sources beside the console's own. */
  wake: z._default(z.array(moduleName).check(z.maxLength(10)), ["console"]),
  /** Whether the conversation goes on from one session to the next, or begins anew when the session is idle at the day's or the week's start. */
  conversation: z._default(z.enum(["continuous", "daily", "weekly"]), "continuous"),
  /** Which secrets of the account's store a session is handed: as environment variables, and as files of mode 600 under `work/`. */
  secrets: z._default(
    z.object({
      env: z._default(z.record(variable, secretName).check(z.refine(bounded, "too many")), {}),
      files: z._default(z.record(workFile, secretName).check(z.refine(bounded, "too many")), {}),
    }),
    { env: {}, files: {} },
  ),
  autosave: z._default(z.boolean(), true),
  /**
   * The product's command, where it is another than the driver's own, and the words it is
   * started with, for a driver that has none of its own: `acp`, whose product is whichever
   * program speaks the protocol.
   */
  product: z.optional(
    z.object({
      command: z.string().check(z.minLength(1), z.maxLength(400)),
      args: z._default(z.array(z.string().check(z.maxLength(400))).check(z.maxLength(40)), []),
    }),
  ),
  /**
   * The permission mode the product is started in, in the product's own word: what runs without
   * asking. Left out, the driver's own for a run nobody attends.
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
  channels: z.optional(z.array(channel).check(z.maxLength(MAX_ENTRIES))),
  /**
   * How the agent stands to whoever waits for it, shown where a wake source has a place for it
   * (ADR-0170): that it is thinking over what was said to it there, that it has been at work
   * for longer than `after` seconds, and that the usage limit of its product stopped it, until
   * when. Each with an emoji and words of the desk's own, or the source's where it says none;
   * `false` shows nothing at all. Left out, as in a desk written before there was such a key
   * and in a config put together by hand, it is shown in the source's own way, and a turn is
   * given `STATUS_AFTER` seconds.
   */
  status: z.optional(
    z.union(
      [
        z.literal(false),
        z.strictObject({
          after: z.optional(
            z
              .int("is a whole number of seconds")
              .check(
                z.gte(MIN_STATUS_AFTER, `is ${MIN_STATUS_AFTER} seconds at the least`),
                z.lte(MAX_STATUS_AFTER, `is ${MAX_STATUS_AFTER} seconds at the most`),
              ),
          ),
          thinking: statusLook(MAX_STATUS_TEXT),
          working: statusLook(MAX_STATUS_TEXT),
          limited: z.optional(
            z.strictObject({
              emoji: z.optional(statusEmoji),
              text: z.optional(statusText(MAX_STATUS_LIMITED_TEXT)),
              back: z.optional(statusBack),
            }),
          ),
        }),
      ],
      "is false, or what is shown: after, thinking, working, limited",
    ),
  ),
  /**
   * How what wakes nobody is handed over (ADR-0216): `every` so many minutes, one wake of a
   * wake source carries what was written in the conversations the account is a member of and
   * said to nobody it wakes. Left out, every sixty minutes; never more often than the least,
   * which keeps a busy conversation from waking the agent a message at a time.
   */
  gather: z.optional(
    z.strictObject({
      every: z.optional(
        z
          .int("is a whole number of minutes")
          .check(
            z.gte(MIN_GATHER_EVERY, `is ${MIN_GATHER_EVERY} minutes at the least`),
            z.lte(MAX_GATHER_EVERY, `is ${MAX_GATHER_EVERY} minutes at the most`),
          ),
      ),
      /**
       * What people outside the console write to the account (ADR-0354), which costs its
       * manager turns nobody of the team asked for: `every` so many minutes it is handed
       * over in one wake, left out every thirty; `hour` is how many wakes at once one such
       * writer causes within an hour, in a conversation the account answered in or by its own
       * word, left out twenty; and `day` how many all of them cause within a day, left out a
       * hundred. Past either bound what they write is handed over gathered, and with 0 it
       * always is. Whom the account takes how is its own to say, and no setting of the desk.
       */
      outsiders: z.optional(
        z.strictObject({
          every: z.optional(
            z
              .int("is a whole number of minutes")
              .check(
                z.gte(MIN_GATHER_EVERY, `is ${MIN_GATHER_EVERY} minutes at the least`),
                z.lte(MAX_GATHER_EVERY, `is ${MAX_GATHER_EVERY} minutes at the most`),
              ),
          ),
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
        }),
      ),
    }),
  ),
  /**
   * Where a product works that works on a machine the runner cannot reach (ADR-0381), for a
   * driver of such a product: the `environment` the provider keeps for the account's work, by
   * the id the provider gives it; a `session` there for the account's conversation to begin
   * from, by its id, gone on with while the runner keeps none of its own and let go at a
   * reset; and the `repository` the desk is checked out from there.
   * Each is a name and no secret. A driver whose product works in the desk takes nothing of
   * it; left out, as in every desk written so far, the product's own.
   */
  cloud: z.optional(
    z.strictObject(
      {
        environment: z.optional(cloudWord),
        session: z.optional(cloudSession),
        repository: z.optional(cloudRepository),
      },
      "is of the keys environment, session and repository, and no other",
    ),
  ),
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
export type RunnerConfig = z.infer<typeof runnerConfigSchema>;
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
