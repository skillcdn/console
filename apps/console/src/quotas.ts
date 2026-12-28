import {
  MAX_AGENT_REPORTS_PER_HOUR,
  MAX_AGENT_SESSIONS_PER_HOUR,
  MAX_AGENT_STATE_CHANGES_PER_HOUR,
  MAX_DECISIONS_PER_PROJECT,
  MAX_DOCUMENTS_PER_PROJECT,
  MAX_GOALS_PER_PROJECT,
  MAX_OWN_RESETS_PER_HOUR,
  MAX_OWN_WAKES_PER_HOUR,
  MAX_PROJECTS_PER_WORKSPACE,
  MAX_RUNNER_WAKES_PER_HOUR,
  MAX_RUNS_PER_TASK,
  MAX_STREAMS,
  MAX_STREAMS_PER_PERSON,
  MAX_TASKS_PER_PROJECT,
  MAX_TRANSCRIPT_EVENTS_PER_HOUR,
  WORKSPACE_BOUNDS,
  type WorkspaceBound,
} from "@skillcdn/console/api";

// How much of the board a workspace, a project, a task or a person holds at once: the bounds
// the package publishes, which the server holds and the command's help says. Each count is of
// rows, those put away included, since nothing put away is deleted; a bound a runaway script
// meets, not real work. The tests narrow them to a few. The bytes of a project's files are the
// one bound the deployment sets itself, since what they cost is the deployment's to know.

export interface Quotas {
  readonly projectsPerWorkspace: number;
  readonly tasksPerProject: number;
  readonly goalsPerProject: number;
  readonly decisionsPerProject: number;
  readonly documentsPerProject: number;
  readonly runsPerTask: number;
  /** How many streams one person holds at once, across their windows in view and scripts: of the names of what changed, of an agent account's signals, of a session's transcript. */
  readonly streamsPerPerson: number;
  /** How many streams this process holds for everyone of the workspace: each is a connection held open, and written to on every change its person may hear of. */
  readonly streams: number;
  /**
   * What an agent account's runner writes in an hour (ADR-0132): the events one session's
   * transcript takes, the sessions the account begins, the wakes its runner raises itself, and
   * the changes of its state its runner has the workspace's feed told.
   */
  readonly transcriptEventsPerHour: number;
  readonly agentSessionsPerHour: number;
  readonly runnerWakesPerHour: number;
  /** The wakes an agent account raises for itself within an hour (ADR-0145). */
  readonly ownWakesPerHour: number;
  /** The new conversations an agent account begins for itself within an hour (ADR-0154). */
  readonly ownResetsPerHour: number;
  /** The reports of its turns an agent account's own session sends within an hour (ADR-0383). */
  readonly agentReportsPerHour: number;
  readonly agentStateChangesPerHour: number;
  /**
   * How many bytes the files of one project hold together: those runs hand in, those put in
   * comments and on decisions, and those attached to pages, each counted by its size. `Infinity` where the
   * deployment set no bound, which is the default.
   */
  readonly fileBytesPerProject: number;
  /**
   * What the workspace holds as a whole, where its deployment set a bound (ADR-0365), each
   * `Infinity` where it set none, which is the default: the people who are in; the agent
   * accounts that are in; the bytes of every project's files together; and the plugins that are
   * on. Each is counted in the workspace's own database by the request that would add one more,
   * which alone is refused: nothing that exists, and no read, is ever refused by a bound.
   */
  readonly people: number;
  readonly agentAccounts: number;
  readonly storedBytes: number;
  readonly plugins: number;
}

/**
 * The share of a bound at which a workspace's administrators are told, once a crossing, and from
 * which the usage page says it is nearly full (ADR-0365).
 */
export const NEAR_SHARE = 0.8;

/** Whether what there is stands at that share of the bound, or over; never where no bound is set. */
export const nearBound = (used: number, limit: number): boolean =>
  Number.isFinite(limit) && used >= limit * NEAR_SHARE;

/** The bound on one thing the workspace holds as a whole, by the name the usage page calls it. */
export const boundOf = (quotas: Quotas, bound: WorkspaceBound): number =>
  bound === "projects" ? quotas.projectsPerWorkspace : quotas[bound];

/**
 * Which of what the workspace holds stands near its bound, or over, by name: what its
 * administrators are told of. What it holds nothing of is none of them, whatever its bound:
 * where a deployment allows none, nobody is told that there are nearly as many as there may be.
 */
export const boundsNear = (
  quotas: Quotas,
  used: Readonly<Record<WorkspaceBound, number>>,
): WorkspaceBound[] =>
  WORKSPACE_BOUNDS.filter(
    (bound) => used[bound] > 0 && nearBound(used[bound], boundOf(quotas, bound)),
  );

export const DEFAULT_QUOTAS: Quotas = {
  projectsPerWorkspace: MAX_PROJECTS_PER_WORKSPACE,
  tasksPerProject: MAX_TASKS_PER_PROJECT,
  goalsPerProject: MAX_GOALS_PER_PROJECT,
  decisionsPerProject: MAX_DECISIONS_PER_PROJECT,
  documentsPerProject: MAX_DOCUMENTS_PER_PROJECT,
  runsPerTask: MAX_RUNS_PER_TASK,
  streamsPerPerson: MAX_STREAMS_PER_PERSON,
  streams: MAX_STREAMS,
  transcriptEventsPerHour: MAX_TRANSCRIPT_EVENTS_PER_HOUR,
  agentSessionsPerHour: MAX_AGENT_SESSIONS_PER_HOUR,
  runnerWakesPerHour: MAX_RUNNER_WAKES_PER_HOUR,
  ownWakesPerHour: MAX_OWN_WAKES_PER_HOUR,
  ownResetsPerHour: MAX_OWN_RESETS_PER_HOUR,
  agentReportsPerHour: MAX_AGENT_REPORTS_PER_HOUR,
  agentStateChangesPerHour: MAX_AGENT_STATE_CHANGES_PER_HOUR,
  fileBytesPerProject: Number.POSITIVE_INFINITY,
  people: Number.POSITIVE_INFINITY,
  agentAccounts: Number.POSITIVE_INFINITY,
  storedBytes: Number.POSITIVE_INFINITY,
  plugins: Number.POSITIVE_INFINITY,
};

/** What is said of some bounds: each a number, or left out or undefined for none said. */
export type QuotasSaid = { readonly [Bound in keyof Quotas]?: number | undefined };

/** The bounds that were said, those left undefined dropped. */
const said = (given: QuotasSaid | undefined): Partial<Quotas> =>
  Object.fromEntries(
    Object.entries(given ?? {}).filter(([, value]) => value !== undefined),
  ) as Partial<Quotas>;

/**
 * The quotas with what a deployment, or a test, set; a bound left out, or left undefined, keeps
 * its default. `own` is what one workspace's row says beyond its set (ADR-0365), which holds
 * until its moment and without end where it names none: each bound is then read by the clock as
 * it is asked, so that what a row gave for a time ends by itself, in a process that never reads
 * the row again.
 */
export function quotasOf(
  given: QuotasSaid | undefined,
  own?: { readonly quotas: QuotasSaid; readonly until: Date | undefined } | undefined,
  clock?: { now(): Date } | undefined,
): Quotas {
  const base: Quotas = { ...DEFAULT_QUOTAS, ...said(given) };
  const over = said(own?.quotas);
  if (own === undefined || Object.keys(over).length === 0) {
    return base;
  }
  const until = own.until;
  if (until === undefined) {
    return { ...base, ...over };
  }
  const now = clock ?? { now: () => new Date() };
  const holds = () => now.now().getTime() < until.getTime();
  const read = {} as Record<keyof Quotas, number>;
  for (const bound of Object.keys(base) as (keyof Quotas)[]) {
    Object.defineProperty(read, bound, {
      enumerable: true,
      get: () => (holds() ? (over[bound] ?? base[bound]) : base[bound]),
    });
  }
  return read;
}
