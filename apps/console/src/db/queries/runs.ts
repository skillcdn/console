import {
  type ArtifactKind,
  firstOf,
  MAX_RUNS_PER_TASK,
  type RunEnding,
  type RunStatus,
  type TaskState,
} from "@skillcdn/console/api";
import { and, asc, count, desc, eq, inArray, lt, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { artifacts, decisions, people, reports, runs, tasks } from "../schema.js";
import { type Actor, recordEvent, type Scope } from "./events.js";
import { type PersonRecord, personColumns, toPerson } from "./people.js";
import { updateTaskIn, workerIdsOf } from "./tasks.js";

// One agent at work on one task for one person: started when the agent takes the task, grown
// by what it reports and hands in, waiting while a decision it raised waits, and over when the
// agent says so or a person gives up on it. Every change is one transaction with its event,
// and every read is scoped to the project.

export interface ReportRecord {
  readonly id: string;
  readonly body: string;
  readonly createdAt: Date;
}

/** A file a run handed in, as the console keeps it: the bytes are in the blob store under the hash. */
export interface FileRecord {
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
  readonly sha256: string;
}

/** What a run handed in: a link to the web, or a file. */
export interface ArtifactRecord {
  readonly id: string;
  readonly kind: ArtifactKind;
  /** The link, for a link. */
  readonly url: string | undefined;
  readonly label: string | undefined;
  /** The file, for a file. */
  readonly file: FileRecord | undefined;
  readonly createdAt: Date;
}

/** What is handed in: a link, or a file whose bytes the blob store keeps already. */
export type HandedIn =
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "file"; readonly file: FileRecord };

export interface RunRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly taskId: string;
  /** The task's number, as people say it. */
  readonly taskNumber: number;
  /** The person the agent acts for. */
  readonly person: PersonRecord;
  /** The token the agent presented, while it exists. */
  readonly tokenId: string | undefined;
  /** What the agent calls itself. */
  readonly agent: string;
  readonly status: RunStatus;
  readonly summary: string | undefined;
  readonly startedAt: Date;
  readonly endedAt: Date | undefined;
  /** When the agent was last heard from on this run: its start, a report, a hand-in, a question. */
  readonly lastHeardAt: Date;
  readonly reports: readonly ReportRecord[];
  /** How many reports the run has, where a listing asked for them counted and not read; `reports` is empty then. */
  readonly reportCount?: number | undefined;
  readonly artifacts: readonly ArtifactRecord[];
  /** The decision the run waits for, while one does. */
  readonly waitingFor: string | undefined;
  /** The session of an agent account's runner the run was begun in (ADR-0086), where it was in one. */
  readonly sessionId: string | undefined;
}

/** What is wrong with a run an agent or a person asked for. `code` is what the API answers with. */
export class RunError extends DomainError {
  constructor(
    code:
      | "run.not_found"
      | "run.task_not_found"
      | "run.task_closed"
      | "run.not_yours"
      | "run.over"
      | "run.too_many"
      | "run.too_many_reports"
      | "run.too_many_artifacts",
  ) {
    super(code, RUN_ERROR_WORDS[code]);
  }
}

const RUN_ERROR_WORDS = {
  "run.not_found": "the run was not found",
  "run.task_not_found": "the task is not one of the project",
  "run.task_closed": "the task is done or dropped",
  "run.not_yours": "the run is another person's",
  "run.over": "the run is over",
  "run.too_many": "the task has been taken as many times as one may",
  "run.too_many_reports": "the run carries as many reports as one may",
  "run.too_many_artifacts": "the run carries as many artifacts as one may",
} as const;

/** The statuses of a run that is not over. */
export const OPEN_RUN_STATUSES: readonly RunStatus[] = ["running", "waiting"];
/** How many characters of a report the feed shows. */
const EXCERPT_LENGTH = 140;

const runners = alias(people, "runners");

const waitingForOf = sql<
  string | null
>`(select ${decisions.id} from ${decisions} where ${decisions.runId} = ${runs.id} and ${decisions.answeredAt} is null order by ${decisions.createdAt} desc limit 1)`;

const runColumns = {
  id: runs.id,
  workspaceId: runs.workspaceId,
  projectId: runs.projectId,
  taskId: runs.taskId,
  taskNumber: tasks.number,
  tokenId: runs.tokenId,
  agent: runs.agent,
  status: runs.status,
  summary: runs.summary,
  startedAt: runs.startedAt,
  endedAt: runs.endedAt,
  lastHeardAt: runs.lastHeardAt,
  person: personColumns(runners),
  waitingFor: waitingForOf,
  sessionId: runs.sessionId,
};

const artifactColumns = {
  id: artifacts.id,
  runId: artifacts.runId,
  kind: artifacts.kind,
  url: artifacts.url,
  label: artifacts.label,
  fileName: artifacts.fileName,
  fileSize: artifacts.fileSize,
  contentType: artifacts.contentType,
  sha256: artifacts.sha256,
  createdAt: artifacts.createdAt,
};

type Handle = Transaction | ReturnType<typeof drizzleOf>;
type RunRow = Awaited<ReturnType<typeof selectRuns>>[number];
type ArtifactRow = Awaited<ReturnType<typeof selectArtifacts>>[number];

function selectArtifacts(handle: Handle) {
  return handle.select(artifactColumns).from(artifacts);
}

function toArtifact(row: ArtifactRow): ArtifactRecord {
  const file =
    row.fileName !== null &&
    row.fileSize !== null &&
    row.contentType !== null &&
    row.sha256 !== null
      ? { name: row.fileName, size: row.fileSize, contentType: row.contentType, sha256: row.sha256 }
      : undefined;
  return {
    id: row.id,
    kind: row.kind,
    url: row.url ?? undefined,
    label: row.label ?? undefined,
    file,
    createdAt: row.createdAt,
  };
}

function selectRuns(handle: Handle) {
  return handle
    .select(runColumns)
    .from(runs)
    .innerJoin(runners, eq(runners.id, runs.personId))
    .innerJoin(tasks, eq(tasks.id, runs.taskId));
}

/** The rows as records, with what each run reported and handed in, oldest first. */
async function attach(
  handle: Handle,
  rows: readonly RunRow[],
  /** Whether the reports are counted and not read: what a listing in the brief form asks for. */
  counted = false,
): Promise<RunRecord[]> {
  const ids = rows.map((row) => row.id);
  // One after the other, not side by side: the handle may be a transaction, which is one
  // connection, and a connection takes one query at a time.
  const counts =
    !counted || ids.length === 0
      ? []
      : await handle
          .select({ runId: reports.runId, count: count() })
          .from(reports)
          .where(inArray(reports.runId, ids))
          .groupBy(reports.runId);
  const reported =
    counted || ids.length === 0
      ? []
      : await handle
          .select({
            id: reports.id,
            runId: reports.runId,
            body: reports.body,
            createdAt: reports.createdAt,
          })
          .from(reports)
          .where(inArray(reports.runId, ids))
          .orderBy(asc(reports.createdAt), asc(reports.id));
  const handedIn =
    ids.length === 0
      ? []
      : await selectArtifacts(handle)
          .where(inArray(artifacts.runId, ids))
          .orderBy(asc(artifacts.createdAt), asc(artifacts.id));
  return rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    taskId: row.taskId,
    taskNumber: row.taskNumber,
    person: toPerson(row.person),
    tokenId: row.tokenId ?? undefined,
    agent: row.agent,
    status: row.status,
    summary: row.summary ?? undefined,
    startedAt: row.startedAt,
    endedAt: row.endedAt ?? undefined,
    lastHeardAt: row.lastHeardAt,
    reports: reported
      .filter((report) => report.runId === row.id)
      .map((report) => ({ id: report.id, body: report.body, createdAt: report.createdAt })),
    ...(counted
      ? { reportCount: counts.find((counted) => counted.runId === row.id)?.count ?? 0 }
      : {}),
    artifacts: handedIn.filter((artifact) => artifact.runId === row.id).map(toArtifact),
    waitingFor: row.waitingFor ?? undefined,
    sessionId: row.sessionId ?? undefined,
  }));
}

async function readRun(
  handle: Handle,
  scope: Scope,
  runId: string,
): Promise<RunRecord | undefined> {
  const rows = await selectRuns(handle)
    .where(and(eq(runs.projectId, scope.projectId), eq(runs.id, runId)))
    .limit(1);
  return (await attach(handle, rows))[0];
}

/**
 * A line with every picture, `![words](source)`, said by its words. The line is walked once: a
 * pattern tried from every `![` reads on from each to the first `]` after it or to the line's
 * end, and a body made of them, which whoever may write a report or a comment can send, held
 * the process for half a second each time its first words were said.
 */
function picturesAsWords(line: string): string {
  let said = "";
  let from = 0;
  let at = line.indexOf("![");
  while (at !== -1) {
    // The words end at the first `]`, and the source at the first `)` after its `(`. Where
    // either is missing, nothing further on is a picture; where no `(` follows the words, no
    // `![` before their `]` begins one, for its words would end there too.
    const close = line.indexOf("]", at + 2);
    if (close === -1) {
      break;
    }
    if (line.charAt(close + 1) !== "(") {
      at = line.indexOf("![", close + 1);
      continue;
    }
    const end = line.indexOf(")", close + 2);
    if (end === -1) {
      break;
    }
    said += line.slice(from, at) + line.slice(at + 2, close);
    from = end + 1;
    at = line.indexOf("![", from);
  }
  return said + line.slice(from);
}

/**
 * The first words of a report or a comment, for the feed: one line, bounded, a picture said by
 * its words and the marks of emphasis dropped, since a feed's line is read as text.
 */
export function excerptOf(body: string): string {
  const line = body
    .split("\n")
    .map((part) =>
      picturesAsWords(part.replace(/^[#>*\-\s]+/, ""))
        .replaceAll(/\*\*|__/g, "")
        .trim(),
    )
    .find((part) => part.length > 0);
  if (line === undefined) {
    return "";
  }
  const words = line.replaceAll(/\s+/g, " ");
  return words.length > EXCERPT_LENGTH ? `${firstOf(words, EXCERPT_LENGTH - 1)}…` : words;
}

/**
 * A run that is the actor's and not over, with the task it is on, locked for the change that
 * follows. A run that is another person's is `run.not_yours`, even to look at: an agent works
 * on its own runs, and a person on their own, unless `anyone` says an administrator asks.
 */
async function lockRun(
  tx: Transaction,
  scope: Scope,
  runId: string,
  actorId: string,
  anyone = false,
) {
  const [run] = await tx
    .select({
      id: runs.id,
      taskId: runs.taskId,
      personId: runs.personId,
      agent: runs.agent,
      status: runs.status,
      taskStateBefore: runs.taskStateBefore,
    })
    .from(runs)
    .where(and(eq(runs.projectId, scope.projectId), eq(runs.id, runId)))
    .for("update");
  if (run === undefined) {
    throw new RunError("run.not_found");
  }
  if (run.personId !== actorId && !anyone) {
    throw new RunError("run.not_yours");
  }
  if (!OPEN_RUN_STATUSES.includes(run.status)) {
    throw new RunError("run.over");
  }
  const [task] = await tx
    .select({ number: tasks.number, title: tasks.title, state: tasks.state })
    .from(tasks)
    .where(eq(tasks.id, run.taskId))
    .limit(1);
  if (task === undefined) {
    throw new RunError("run.task_not_found");
  }
  return { ...run, task };
}

/** What a run's event names as its actor: the person, as the agent of the run. */
const asAgent = (actor: Actor, agent: string): Actor => ({ id: actor.id, agent });

/**
 * What a run says of itself once another took its task over. It names nobody: who took it is
 * said by the feed's line, by id, and read as they are called now (ADR-0352).
 */
export const TAKEN_OVER = "Taken over.";

/**
 * Where the end of a run leaves its task (ADR-0114), so that no run leaves a task at work
 * behind it with nobody at it: a finished or a failed run puts it up for review, where a person
 * looks at what the run ended with; a run given up puts it back as the take found it, ready
 * where the run is from before that was kept. Only a task still at work: one a person moved
 * meanwhile is theirs to place. And not while another run is open on it. The caller holds the
 * lock on the task's row, and has ended the run already.
 */
async function placeTask(
  tx: Transaction,
  input: {
    readonly scope: Scope;
    /** Who ended the run; nobody for the console itself. */
    readonly actor: Actor | undefined;
    readonly taskId: string;
    /** The task's state as it stands, read under the lock. */
    readonly taskState: TaskState;
    /** The state the take found, as the run keeps it. */
    readonly stateBefore: TaskState | null;
    readonly status: RunEnding;
    /** The run that ended, which the move then names. */
    readonly runId: string;
    /** The words the run ended with, where it ended with any. */
    readonly summary: string | undefined;
    readonly now: Date;
  },
): Promise<void> {
  const { scope, actor, taskId, status, now } = input;
  if (input.taskState !== "in_progress") {
    return;
  }
  const to = status === "abandoned" ? (input.stateBefore ?? "ready") : "in_review";
  if (to === "in_progress" || to === "done" || to === "dropped") {
    return;
  }
  const [open] = await tx
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.taskId, taskId), inArray(runs.status, [...OPEN_RUN_STATUSES])))
    .limit(1);
  if (open !== undefined) {
    return;
  }
  // The move names the run whose end made it, and quotes how the run ended where it puts the
  // task up for review: whoever is told that a task waits for their verdict reads what was
  // left for them, as whoever is told of a verdict reads the words it came with.
  const words = input.summary?.trim() ?? "";
  await updateTaskIn(tx, {
    scope,
    actor,
    taskId,
    patch: { state: to },
    closing: {
      runId: input.runId,
      excerpt: to === "in_review" && words.length > 0 ? excerptOf(words) : undefined,
    },
    now,
  });
}

/**
 * Locks a task's row before a run on it is locked: the order a take locks them in, so that the
 * end of a run and a take of its task never wait on each other.
 */
async function lockTaskOf(tx: Transaction, projectId: string, runId: string): Promise<void> {
  const [at] = await tx
    .select({ taskId: runs.taskId })
    .from(runs)
    .where(and(eq(runs.projectId, projectId), eq(runs.id, runId)))
    .limit(1);
  if (at !== undefined) {
    await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, at.taskId)).for("update");
  }
}

/**
 * An agent takes a task for its person: the run begins, the task is at work and the person's,
 * and the board is told. A task that is done or dropped cannot be taken. A run open on the
 * task is taken over (ADR-0020): the board cannot know whether its agent still runs, so the
 * person taking the task is the one who decides; the old run ends as abandoned, with a word
 * that says so, and the feed says who took over from which agent.
 */
export async function startRun(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly tokenId: string | undefined;
    readonly taskId: string;
    readonly agent: string;
    /** The session of an agent account's runner the run is begun in, where it is in one. */
    readonly sessionId?: string | undefined;
    /** How many runs the task may carry, this one included; the package's bound when left out. */
    readonly limit?: number | undefined;
    readonly now: Date;
  },
): Promise<RunRecord> {
  const { scope, actor, tokenId, taskId, agent, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [task] = await tx
      .select({ id: tasks.id, number: tasks.number, title: tasks.title, state: tasks.state })
      .from(tasks)
      .where(and(eq(tasks.projectId, scope.projectId), eq(tasks.id, taskId)))
      .for("update");
    if (task === undefined) {
      throw new RunError("run.task_not_found");
    }
    if (task.state === "done" || task.state === "dropped") {
      throw new RunError("run.task_closed");
    }
    // Counted under the lock on the task's row taken above.
    const [held] = await tx.select({ count: count() }).from(runs).where(eq(runs.taskId, taskId));
    if ((held?.count ?? 0) >= (input.limit ?? MAX_RUNS_PER_TASK)) {
      throw new RunError("run.too_many");
    }
    const runner = asAgent(actor, agent);
    const open = await tx
      .select({ id: runs.id, agent: runs.agent, taskStateBefore: runs.taskStateBefore })
      .from(runs)
      .where(and(eq(runs.taskId, taskId), inArray(runs.status, [...OPEN_RUN_STATUSES])))
      .for("update");
    // What this run gives the task back to when it is given up (ADR-0114): the state the take
    // finds, and, where it takes over a run that has the task at work, the state that run
    // found, which is the one no run had touched.
    const stateBefore =
      task.state === "in_progress" && open.length > 0
        ? (open.find((previous) => previous.taskStateBefore !== null)?.taskStateBefore ?? null)
        : task.state;
    for (const previous of open) {
      await tx
        .update(runs)
        .set({
          status: "abandoned",
          summary: TAKEN_OVER,
          endedAt: now,
          updatedAt: now,
        })
        .where(eq(runs.id, previous.id));
      await recordEvent(tx, {
        ...scope,
        kind: "run.taken_over",
        actor: runner,
        taskId,
        runId: previous.id,
        data: { number: task.number, title: task.title, agent: previous.agent },
        now,
      });
    }
    const [inserted] = await tx
      .insert(runs)
      .values({
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        taskId,
        personId: actor.id,
        tokenId: tokenId ?? null,
        sessionId: input.sessionId ?? null,
        agent,
        status: "running",
        taskStateBefore: stateBefore,
        startedAt: now,
        lastHeardAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: runs.id });
    if (inserted === undefined) {
      throw new Error("run insert returned no row");
    }
    await recordEvent(tx, {
      ...scope,
      kind: "run.started",
      actor: runner,
      taskId,
      runId: inserted.id,
      data: { number: task.number, title: task.title, agent },
      now,
    });
    // The person the agent works for is at work on the task now, beside whoever was already.
    await updateTaskIn(tx, {
      scope,
      actor: runner,
      taskId,
      patch: { state: "in_progress", workerIds: [...(await workerIdsOf(tx, taskId)), actor.id] },
      now,
    });
    const written = await readRun(tx, scope, inserted.id);
    if (written === undefined) {
      throw new Error("the run written was not found");
    }
    return written;
  });
}

/** The agent says how its work goes. */
export async function addReport(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly runId: string;
    readonly body: string;
    readonly limit: number;
    readonly now: Date;
  },
): Promise<RunRecord> {
  const { scope, actor, runId, body, limit, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const run = await lockRun(tx, scope, runId, actor.id);
    const [held] = await tx
      .select({ count: count() })
      .from(reports)
      .where(eq(reports.runId, runId));
    if ((held?.count ?? 0) >= limit) {
      throw new RunError("run.too_many_reports");
    }
    await tx.insert(reports).values({ runId, body, createdAt: now });
    await tx.update(runs).set({ lastHeardAt: now, updatedAt: now }).where(eq(runs.id, runId));
    await recordEvent(tx, {
      ...scope,
      kind: "run.reported",
      actor: asAgent(actor, run.agent),
      taskId: run.taskId,
      runId,
      data: {
        number: run.task.number,
        title: run.task.title,
        agent: run.agent,
        excerpt: excerptOf(body),
      },
      now,
    });
    const written = await readRun(tx, scope, runId);
    if (written === undefined) {
      throw new RunError("run.not_found");
    }
    return written;
  });
}

/**
 * The agent hands something in: a link (a branch, a pull request, a page), or a file, whose
 * bytes the blob store keeps already under the hash given here.
 */
export async function addArtifact(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly runId: string;
    readonly handedIn: HandedIn;
    readonly label: string | undefined;
    readonly limit: number;
    readonly now: Date;
  },
): Promise<RunRecord> {
  const { scope, actor, runId, handedIn, label, limit, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const run = await lockRun(tx, scope, runId, actor.id);
    const [held] = await tx
      .select({ count: count() })
      .from(artifacts)
      .where(eq(artifacts.runId, runId));
    if ((held?.count ?? 0) >= limit) {
      throw new RunError("run.too_many_artifacts");
    }
    await tx.insert(artifacts).values(
      handedIn.kind === "link"
        ? { runId, kind: "link", url: handedIn.url, label: label ?? null, createdAt: now }
        : {
            runId,
            kind: "file",
            label: label ?? null,
            fileName: handedIn.file.name,
            fileSize: handedIn.file.size,
            contentType: handedIn.file.contentType,
            sha256: handedIn.file.sha256,
            createdAt: now,
          },
    );
    await tx.update(runs).set({ lastHeardAt: now, updatedAt: now }).where(eq(runs.id, runId));
    await recordEvent(tx, {
      ...scope,
      kind: "run.handed_in",
      actor: asAgent(actor, run.agent),
      taskId: run.taskId,
      runId,
      data: {
        number: run.task.number,
        title: run.task.title,
        agent: run.agent,
        label: label ?? (handedIn.kind === "link" ? excerptOf(handedIn.url) : handedIn.file.name),
      },
      now,
    });
    const written = await readRun(tx, scope, runId);
    if (written === undefined) {
      throw new RunError("run.not_found");
    }
    return written;
  });
}

/**
 * The run is over: the agent finished, failed, or a person gave up on it. A finished or a
 * failed run puts a task at work up for review, and a run given up puts it back as the take
 * found it (ADR-0114). The agent's own run, or any run for `anyone`, which is an owner.
 */
export async function endRun(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly runId: string;
    readonly status: RunEnding;
    readonly summary: string | undefined;
    readonly anyone?: boolean | undefined;
    readonly now: Date;
  },
): Promise<RunRecord> {
  const { scope, actor, runId, status, summary, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await lockTaskOf(tx, scope.projectId, runId);
    const run = await lockRun(tx, scope, runId, actor.id, input.anyone === true);
    await tx
      .update(runs)
      .set({ status, summary: summary ?? null, endedAt: now, updatedAt: now })
      .where(eq(runs.id, runId));
    // A person who gives up on a run does so themselves, and an owner's agent on another's run
    // as that agent (ADR-0021); an agent ends its own run as itself, by the name the run gave it.
    const ender =
      status === "abandoned" && (actor.agent === undefined || run.personId !== actor.id)
        ? actor
        : asAgent(actor, run.agent);
    await recordEvent(tx, {
      ...scope,
      kind: "run.ended",
      actor: ender,
      taskId: run.taskId,
      runId,
      data: { number: run.task.number, title: run.task.title, agent: run.agent, status },
      now,
    });
    await placeTask(tx, {
      scope,
      actor: ender,
      taskId: run.taskId,
      taskState: run.task.state,
      stateBefore: run.taskStateBefore,
      status,
      runId,
      summary,
      now,
    });
    const written = await readRun(tx, scope, runId);
    if (written === undefined) {
      throw new RunError("run.not_found");
    }
    return written;
  });
}

/** How many runs one pass ends: a pass stays quick, and the next one takes the rest. */
const END_PASS_LIMIT = 200;

/**
 * What the console ends by itself (ADR-0041): every run open, not waiting for an answer, and
 * not changed since `before`, which is the last it was heard from or the answer to what it
 * asked, across the projects, a bounded number per pass, each ended as abandoned with the
 * summary given and an event that names no actor and the reason; its task goes back as the
 * take found it (ADR-0114), moved by nobody. Answers how many were ended.
 */
export async function endUnheardRuns(
  database: Database,
  input: { readonly before: Date; readonly now: Date; readonly summary: string },
): Promise<number> {
  const { before, now, summary } = input;
  const unheard = and(eq(runs.status, "running"), lt(runs.updatedAt, before));
  return drizzleOf(database).transaction(async (tx) => {
    // Found first and locked after, each task before its run, in the order a take locks them.
    const found = await tx
      .select({ id: runs.id, taskId: runs.taskId })
      .from(runs)
      .where(unheard)
      .orderBy(runs.updatedAt)
      .limit(END_PASS_LIMIT);
    let ended = 0;
    for (const candidate of found) {
      const [task] = await tx
        .select({ number: tasks.number, title: tasks.title, state: tasks.state })
        .from(tasks)
        .where(eq(tasks.id, candidate.taskId))
        .for("update");
      const [run] = await tx
        .select({
          workspaceId: runs.workspaceId,
          projectId: runs.projectId,
          agent: runs.agent,
          taskStateBefore: runs.taskStateBefore,
        })
        .from(runs)
        .where(and(eq(runs.id, candidate.id), unheard))
        .for("update");
      // Heard from, or ended, between the look and the lock: it is not this pass's to end.
      if (task === undefined || run === undefined) {
        continue;
      }
      await tx
        .update(runs)
        .set({ status: "abandoned", summary, endedAt: now, updatedAt: now })
        .where(eq(runs.id, candidate.id));
      const scope = { workspaceId: run.workspaceId, projectId: run.projectId };
      await recordEvent(tx, {
        ...scope,
        kind: "run.ended",
        actor: undefined,
        taskId: candidate.taskId,
        runId: candidate.id,
        data: {
          number: task.number,
          title: task.title,
          agent: run.agent,
          status: "abandoned",
          reason: "unheard",
        },
        now,
      });
      await placeTask(tx, {
        scope,
        actor: undefined,
        taskId: candidate.taskId,
        taskState: task.state,
        stateBefore: run.taskStateBefore,
        status: "abandoned",
        runId: candidate.id,
        // The console's own sentence for a run it had not heard from says nothing of the work.
        summary: undefined,
        now,
      });
      ended += 1;
    }
    return ended;
  });
}

export function getRun(
  database: Database,
  scope: Scope,
  runId: string,
): Promise<RunRecord | undefined> {
  return readRun(drizzleOf(database), scope, runId);
}

/** One run of the workspace by its id, whichever project it is in: how a plugin reads one it was told of. */
export async function findRun(
  database: Database,
  workspaceId: string,
  runId: string,
): Promise<RunRecord | undefined> {
  const handle = drizzleOf(database);
  const rows = await selectRuns(handle)
    .where(and(eq(runs.workspaceId, workspaceId), eq(runs.id, runId)))
    .limit(1);
  return (await attach(handle, rows))[0];
}

/** One artifact of the project, by its id: how the bytes of a file handed in are found. */
export async function findArtifact(
  database: Database,
  scope: Scope,
  artifactId: string,
): Promise<ArtifactRecord | undefined> {
  const [row] = await selectArtifacts(drizzleOf(database))
    .innerJoin(runs, eq(runs.id, artifacts.runId))
    .where(and(eq(runs.projectId, scope.projectId), eq(artifacts.id, artifactId)))
    .limit(1);
  return row === undefined ? undefined : toArtifact(row);
}

/** The runs open on some tasks, whatever their projects, the first to begin first: whose each is and what it waits for. */
export async function listOpenRunsOn(
  database: Database,
  workspaceId: string,
  taskIds: readonly string[],
): Promise<
  readonly {
    readonly taskId: string;
    readonly person: PersonRecord;
    readonly agent: string;
    readonly waitingFor: string | undefined;
  }[]
> {
  if (taskIds.length === 0) {
    return [];
  }
  const rows = await selectRuns(drizzleOf(database))
    .where(
      and(
        eq(runs.workspaceId, workspaceId),
        inArray(runs.taskId, [...taskIds]),
        inArray(runs.status, [...OPEN_RUN_STATUSES]),
      ),
    )
    .orderBy(asc(runs.startedAt), asc(runs.id));
  return rows.map((row) => ({
    taskId: row.taskId,
    person: toPerson(row.person),
    agent: row.agent,
    waitingFor: row.waitingFor ?? undefined,
  }));
}

/**
 * A page of the runs of the project, newest first: all of them, those on one task, those that
 * are open or over, those for one person, those begun with one token (which is one agent's
 * own); and whether there is more after the page.
 */
export async function listRuns(
  database: Database,
  scope: Scope,
  filter: {
    readonly taskId?: string | undefined;
    readonly open?: boolean | undefined;
    readonly personId?: string | undefined;
    readonly tokenId?: string | undefined;
    /** True for the brief form: the reports counted, their bodies never read. */
    readonly brief?: boolean | undefined;
    readonly limit: number;
    readonly offset?: number | undefined;
  },
): Promise<{ readonly items: RunRecord[]; readonly more: boolean }> {
  const handle = drizzleOf(database);
  const rows = await selectRuns(handle)
    .where(
      and(
        eq(runs.projectId, scope.projectId),
        filter.taskId === undefined ? undefined : eq(runs.taskId, filter.taskId),
        filter.open === undefined
          ? undefined
          : filter.open
            ? inArray(runs.status, [...OPEN_RUN_STATUSES])
            : notInArray(runs.status, [...OPEN_RUN_STATUSES]),
        filter.personId === undefined ? undefined : eq(runs.personId, filter.personId),
        filter.tokenId === undefined ? undefined : eq(runs.tokenId, filter.tokenId),
      ),
    )
    .orderBy(desc(runs.startedAt), desc(runs.id))
    .limit(filter.limit + 1)
    .offset(filter.offset ?? 0);
  return {
    items: await attach(handle, rows.slice(0, filter.limit), filter.brief === true),
    more: rows.length > filter.limit,
  };
}
