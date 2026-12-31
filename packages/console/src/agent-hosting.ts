import * as z from "zod/mini";
import { MAX_OPEN_TURNS, MAX_RANGES } from "./runner/ranges.js";
import { hasForbiddenCodePoint } from "./text.js";

// An agent account that runs at the console (ADR-0380, docs/specs/runner/at-the-console.md): its
// runner is a role of the deployment's own, on no machine of anybody's, and its product works at
// its provider. Here are the words the console says of it.

/**
 * Why an account that is to run at the console does not, in one word: its product works on a
 * machine (`driver`); its runner on a machine still says that it runs (`machine`); no sign-in of
 * its product is linked, or the one that was is out (`sign_in`); its settings name no place for
 * its product to work in (`place`); the role has nowhere to keep the
 * product's command (`volume`), could not fetch it (`network`), runs on a system the product
 * ships no command for (`platform`), or holds one that is not what was fetched (`changed`); more
 * accounts are at work than the role runs at once (`room`); or it could not be begun, and is
 * tried again (`start`).
 */
export const HOSTED_WAITS = [
  "driver",
  "machine",
  "sign_in",
  "place",
  "volume",
  "network",
  "platform",
  "changed",
  "room",
  "start",
] as const;
export type HostedWait = (typeof HOSTED_WAITS)[number];

/** The drivers whose product works at its provider, which are those an account at the console runs with. */
export const HOSTED_DRIVERS = ["codex-cloud", "claude-cloud"] as const;
export type HostedDriver = (typeof HOSTED_DRIVERS)[number];

/** Whether a driver's product works in a session a person made at its page, so that nothing begins until the settings name one (`cloud.session`). */
export const needsCloudSession = (driver: string | undefined): boolean => driver === "claude-cloud";

/** Whether a driver's product works at its provider, and on no machine a runner is on. */
export const worksInCloud = (driver: string | undefined): driver is HostedDriver =>
  driver !== undefined && (HOSTED_DRIVERS as readonly string[]).includes(driver);

/**
 * Whether an account's settings name where its product works (ADR-0392): a session made at the
 * product's page for `claude-cloud`, an environment or a session for `codex-cloud`. Without one
 * the console begins no conversation: one that began where the product chose by itself stays
 * there, in a place its agent can write no file in.
 */
export const namesPlace = (
  driver: HostedDriver,
  cloud:
    | { readonly environment?: string | undefined; readonly session?: string | undefined }
    | undefined,
): boolean =>
  cloud?.session !== undefined || (driver === "codex-cloud" && cloud?.environment !== undefined);

/**
 * What a runner at the console says in the place of a machine: a system no machine calls itself
 * by, so that whoever reads the heartbeat tells the two apart.
 */
export const HOSTED_MACHINE = { name: "console", os: "hosted", user: "runner" } as const;

/** Where an agent account works: on the machine its runner is on, or in its product's cloud. */
export const AGENT_WORKPLACES = ["machine", "cloud"] as const;
/** Where its runner is: on a machine somebody keeps, or at the console. */
export const AGENT_RUNNER_PLACES = ["machine", "console"] as const;

/**
 * Where an agent account works and where its runner is (ADR-0391), as its settings and what its
 * runner last said tell it; and the address of the conversation at its product's page, where
 * one is known: `null` where none is, which is no word that there is no conversation.
 */
export const restAgentPlaceSchema = z.object({
  works: z.enum(AGENT_WORKPLACES),
  runner: z.enum(AGENT_RUNNER_PLACES),
  session: z.nullable(z.string()),
});
export type RestAgentPlace = z.infer<typeof restAgentPlaceSchema>;

const moment = z.nullable(z.iso.datetime());

/** How many names a wake source keeps of what it brought, and how long a name and what stands under it may be. */
export const MAX_SOURCE_KEPT = 2000;
export const MAX_SOURCE_KEPT_LENGTH = 200;

/** A signal's number, or a moment in milliseconds since the epoch, as a runner writes one down. */
const count = z.int().check(z.positive(), z.lt(1e14));
/** Signals as a runner lists them: as ranges, or one by one, as one before 0.9 did. As many as it reads of its own file. */
const range = z.tuple([count, count]);
const signals = z.array(z.union([count, range])).check(z.maxLength(MAX_RANGES));
const ranges = z.array(range).check(z.maxLength(MAX_RANGES));
/** A turn that is not known to be over (ADR-0384), by the numbers of what it was told. */
const openTurn = z.object({
  signals: ranges,
  says: z.object({ said: ranges, named: ranges }),
  doubt: z.optional(z.object({ ranges, more: z.int().check(z.nonnegative()) })),
  tells: z.optional(z.literal(true)),
  cut: z.optional(z.literal(true)),
  elsewhere: z.optional(z.literal(true)),
});
const word = (most: number) =>
  z.string().check(
    z.minLength(1),
    z.maxLength(most),
    z.refine((said) => !/[\r\n]/.test(said) && !hasForbiddenCodePoint(said)),
  );
/** The same as it is answered: by its bounds alone, since what was taken once was asked the rest then. */
const answered = (most: number) => z.string().check(z.minLength(1), z.maxLength(most));
/** What the agent was at when it was cut (ADR-0321), by numbers and moments: never by what it was doing. */
const work = {
  since: count,
  turn: z.boolean(),
  away: z.optional(z.literal(true)),
  signals,
  summed: z.optional(signals),
  session: z.optional(z.string().check(z.regex(/^[0-9a-f-]{1,64}$/i))),
};

/**
 * What a runner leaves the next one of its account (ADR-0392), where one is on a machine and the
 * other at the console: how far the account is in its signals, which it has not read, and the
 * conversation at the product. Numbers, moments and ids, and never a word of a message: of what
 * the agent was doing nothing is taken, and neither is what is of the place left, its product's
 * version, its sign-in, its processes and a usage limit of the sign-in there. This is how a runner
 * sends it.
 */
export const runnerLeftStateInputSchema = z.object({
  delivered: z.int().check(z.nonnegative()),
  conversation: z.optional(word(200)),
  driver: z.optional(z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/))),
  named: z.optional(z.nullable(word(100))),
  fresh: z.optional(z.literal(true)),
  begunWith: z.optional(z.nullable(word(200))),
  begunIn: z.optional(word(200)),
  unbegun: z.optional(z.literal(true)),
  began: z.optional(count),
  chat: z.optional(count),
  outside: z.optional(count),
  kept: z.optional(signals),
  told: z.optional(
    z.object({
      unanswered: z.optional(ranges),
      before: z.optional(ranges),
      done: z.optional(ranges),
    }),
  ),
  unsure: z.optional(ranges),
  unsureMore: z.optional(count),
  turns: z.optional(z.array(openTurn).check(z.maxLength(MAX_OPEN_TURNS))),
  newer: z.optional(word(64)),
  version: z.optional(word(64)),
  atWork: z.optional(z.object({ ...work, seen: count, ended: z.optional(word(20)) })),
  cut: z.optional(
    z.object({ ...work, at: count, by: word(20), times: count, until: z.optional(count) }),
  ),
});
export type RunnerLeftState = z.infer<typeof runnerLeftStateInputSchema>;

/**
 * What a runner wrote down, as the next one is left it: all that goes along of what a runner
 * reads of its own file. One word a release of another day bounds otherwise costs the account
 * that word alone, and never the signals its agent has not read. Nothing where it does not say
 * how far the account is.
 */
export function runnerLeftStateOf(written: unknown): RunnerLeftState | null {
  if (typeof written !== "object" || written === null) {
    return null;
  }
  const said = new Map(Object.entries(written));
  const read = runnerLeftStateInputSchema.safeParse(
    Object.fromEntries(
      Object.entries(runnerLeftStateInputSchema.shape).flatMap(([key, one]) => {
        const value = said.get(key);
        return value !== undefined && z.safeParse(one, value).success ? [[key, value]] : [];
      }),
    ),
  );
  return read.success ? read.data : null;
}

const machineSaid = (text: typeof word | typeof answered) =>
  z.object({ name: text(200), os: text(200), user: text(200) });

/** One thing a source brought: its name at the messenger, and what is kept of it. */
const keptPair = z.tuple([
  word(MAX_SOURCE_KEPT_LENGTH),
  z.string().check(
    z.maxLength(MAX_SOURCE_KEPT_LENGTH),
    z.refine((said) => !hasForbiddenCodePoint(said)),
  ),
]);

const answeredPair = z.tuple([
  answered(MAX_SOURCE_KEPT_LENGTH),
  z.string().check(z.maxLength(MAX_SOURCE_KEPT_LENGTH)),
]);

/**
 * What one source kept, as the next runner is left it: the last of it, without what does not
 * read, so that one name a messenger spelled badly does not hold up all the rest.
 */
export const sourceLeftOf = (kept: readonly (readonly [string, string])[]): [string, string][] =>
  kept
    .flatMap((pair) => {
      const read = keptPair.safeParse(pair);
      return read.success ? [read.data] : [];
    })
    .slice(-MAX_SOURCE_KEPT);

/** What the wake sources keep of what they brought, by the source's name: ids and moments. */
const keptBySources = (pair: typeof keptPair | typeof answeredPair) =>
  z
    .record(
      z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/)),
      z.array(pair).check(z.maxLength(MAX_SOURCE_KEPT)),
    )
    .check(z.refine((said) => Object.keys(said).length <= 20));

/**
 * `PUT /api/v1/agents/me/runner/left`: the runner of a machine that stands back leaves what it
 * keeps to the console's own (ADR-0392), with the machine it is on. `state` is `null` where it
 * kept none, which says that it let go all the same.
 */
export const restRunnerLeftInputSchema = z.object({
  machine: machineSaid(word),
  state: z.nullable(runnerLeftStateInputSchema),
  kept: keptBySources(keptPair),
});
export type RestRunnerLeftInput = z.infer<typeof restRunnerLeftInputSchema>;

/** Whether it was taken: not where the runner last heard of is another, or the console's own has begun. */
export const restRunnerLeaveSchema = z.object({ taken: z.boolean() });
export type RestRunnerLeave = z.infer<typeof restRunnerLeaveSchema>;

/**
 * `GET /api/v1/agents/me/runner/left`, for the runner of a machine that is to begin: whether the
 * console's own has the account still (`held`), and what it left, `null` where nothing it left
 * is newer than what a machine's runner has said since. `behind` is there where the console's own
 * began without what the runner of a machine kept, which was not heard of any more: which machine,
 * and the number of the signal the console's own began after. What that machine's runner had put
 * by up to there nobody handed over since.
 */
export const restRunnerLeftSchema = z.object({
  held: z.boolean(),
  // Read by whoever takes it as it reads a file of its own (`runnerStateOf`), and so not refused
  // whole for a word a later release writes another way.
  state: z.nullable(z.record(z.string(), z.unknown())),
  kept: keptBySources(answeredPair),
  behind: z.nullable(
    z.object({ machine: machineSaid(answered), after: z.int().check(z.nonnegative()) }),
  ),
});
export type RestRunnerLeft = z.infer<typeof restRunnerLeftSchema>;

/**
 * `GET /api/v1/agents/<handle>/hosting`: whether the console runs accounts itself (`up`), and of
 * this one, whether it is to run there by its settings (`hosted`), why it does not where it does
 * not (`waits`, of `HOSTED_WAITS`), since when it rests: let go of with nothing to do, and
 * begun again as soon as something waits for it; and since when a message of it waits for its
 * turn, where the console hands over as many at once as it does (`queuedAt`).
 */
export const restAgentHostingSchema = z.object({
  up: z.boolean(),
  hosted: z.boolean(),
  waits: z.nullable(z.string()),
  restingAt: moment,
  queuedAt: moment,
});
export type RestAgentHosting = z.infer<typeof restAgentHostingSchema>;

/**
 * `GET /api/v1/workspace/hosting`, for an administrator: whether the role that runs accounts at
 * the console is there, since when it has been without a gap (`null` where it is not, and where
 * that was not kept), when it last said so and at which version, how many accounts are to run
 * there, and how many of them wait for something.
 */
export const restHostingSchema = z.object({
  up: z.boolean(),
  since: z.optional(moment),
  heardAt: moment,
  version: z.nullable(z.string()),
  accounts: z.int().check(z.nonnegative()),
  waiting: z.int().check(z.nonnegative()),
});
export type RestHosting = z.infer<typeof restHostingSchema>;
