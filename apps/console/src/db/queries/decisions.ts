import { createHash } from "node:crypto";
import {
  MAX_DECIDERS,
  MAX_DECISIONS_PER_PROJECT,
  MAX_FILES_PER_DECISION,
  type RestDecisionOption,
} from "@skillcdn/console/api";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  decisionAddressedTo,
  decisionAnswerableBy,
  decisionOnPlateOf,
  decisionRaisedBy,
  decisionReachableBy,
  decisionWaitsFor,
  memberOfProject,
} from "../../auth/policy.js";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { decisionFiles, decisions, people, pluginLinks, projects, runs, tasks } from "../schema.js";
import { tellPeople } from "./changes.js";
import { recordLinks } from "./documents.js";
import { type Actor, recordEvent, type Scope } from "./events.js";
import {
  answerers,
  deciders,
  outcomeWriters,
  type PersonRecord,
  peopleFromJson,
  personColumns,
  personJson,
  raisers,
  toPerson,
} from "./people.js";
import { mayWorkIn, type ProjectRecord, projectIconOf, visibleTo } from "./projects.js";
import type { FileRecord } from "./runs.js";

// The questions that need a person. A decision is raised once and answered once; both are
// one transaction with the event that records them. Every read is scoped to the project, but
// for a person's own decisions, read across the projects they may see (ADR-0042). The files
// put on a decision when it is raised (ADR-0055) are rows that name a hash, as a comment's are;
// the bytes are the blob store's.

/** A file put on a decision when it was raised (ADR-0055): the bytes are in the blob store under the hash. */
export interface DecisionFileRecord {
  readonly id: string;
  readonly file: FileRecord;
}

export interface DecisionRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly taskId: string | undefined;
  /** The task's number, as people say it, when there is a task. */
  readonly taskNumber: number | undefined;
  readonly question: string;
  readonly body: string;
  readonly options: readonly RestDecisionOption[];
  readonly raisedBy: PersonRecord;
  /** The first of those to answer (ADR-0042): the raiser, unless others of the project were named. */
  readonly decider: PersonRecord;
  /** Everyone the decision is addressed to (ADR-0057), `decider` first: any of them may answer, and the first answer ends it. */
  readonly deciders: readonly PersonRecord[];
  /** The run that raised it, when an agent asked. */
  readonly run: { readonly id: string; readonly agent: string } | undefined;
  /** The plugin that raised it, by key (ADR-0052), or none. */
  readonly plugin: string | undefined;
  readonly answer:
    | {
        readonly option: string;
        /** The rationale given with the answer. */
        readonly note: string | undefined;
        readonly by: PersonRecord;
        readonly at: Date;
        /** The agent the answer came through (ADR-0056); none when the person answered themselves. */
        readonly agent: string | undefined;
      }
    | undefined;
  /** What followed the decision, written afterwards; nothing until someone does. */
  readonly outcome: string | undefined;
  /** Who wrote what followed, the agent they wrote it through, and when (ADR-0056); none until written. */
  readonly outcomeBy: PersonRecord | undefined;
  readonly outcomeAgent: string | undefined;
  readonly outcomeAt: Date | undefined;
  /** The files put on it when it was raised (ADR-0055), in the order they came. */
  readonly files: readonly DecisionFileRecord[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** What is wrong with a decision a person asked for. `code` is what the API answers with. */
export class DecisionError extends DomainError {
  /** With `decision.changed_meanwhile`: the decision as it asks now. */
  readonly decision: DecisionRecord | undefined;

  constructor(
    code:
      | "decision.not_found"
      | "decision.invalid_task"
      | "decision.answered"
      | "decision.changed_meanwhile"
      | "decision.no_such_option"
      | "decision.invalid_run"
      | "decision.invalid_decider"
      | "decision.too_many_deciders"
      | "decision.plugin_addressed"
      | "decision.too_many"
      | "decision.too_many_files",
    decision?: DecisionRecord | undefined,
  ) {
    super(code, DECISION_ERROR_WORDS[code]);
    this.decision = decision;
  }
}

const DECISION_ERROR_WORDS = {
  "decision.not_found": "the decision was not found",
  "decision.invalid_task": "the task is not one of the project",
  "decision.answered":
    "the decision has been answered and stays as it was asked: ask a new one for what else is to be decided",
  "decision.changed_meanwhile":
    "the decision asks something else than when it was read: read it again, then answer",
  "decision.no_such_option": "the option is not one of the decision's",
  "decision.invalid_run": "the run is not the asker's, or is over",
  "decision.invalid_decider": "the person named to decide may not work in the project",
  "decision.too_many_deciders": "more people were named to decide than one decision takes",
  "decision.plugin_addressed": "the decision is a plugin's, which says itself whom it is for",
  "decision.too_many": "the project holds as many decisions as one may",
  "decision.too_many_files": "the decision carries more files than one may",
} as const;

const decisionColumns = {
  id: decisions.id,
  workspaceId: decisions.workspaceId,
  projectId: decisions.projectId,
  taskId: decisions.taskId,
  taskNumber: tasks.number,
  question: decisions.question,
  body: decisions.body,
  options: decisions.options,
  answer: decisions.answer,
  answerNote: decisions.answerNote,
  answeredAt: decisions.answeredAt,
  outcome: decisions.outcome,
  createdAt: decisions.createdAt,
  updatedAt: decisions.updatedAt,
  raisedBy: personColumns(raisers),
  decider: personColumns(deciders),
  // Everyone the decision is addressed to (ADR-0057), in the order they were named, as one JSON
  // column, so that a listing reads one row per decision.
  deciders: sql<unknown>`(select coalesce(json_agg(${personJson(people)} order by named.ordinality), '[]'::json) from unnest(${decisions.deciderIds}) with ordinality as named(id, ordinality) join ${people} on ${people.id} = named.id)`,
  answeredBy: personColumns(answerers),
  answeredAgent: decisions.answeredAgent,
  outcomeBy: personColumns(outcomeWriters),
  outcomeAgent: decisions.outcomeAgent,
  outcomeAt: decisions.outcomeAt,
  runId: decisions.runId,
  runAgent: runs.agent,
  plugin: sql<
    string | null
  >`(select ${pluginLinks.pluginKey} from ${pluginLinks} where ${pluginLinks.targetKind} = 'decision' and ${pluginLinks.targetId} = ${decisions.id} and ${pluginLinks.recordId} is null limit 1)`,
  // The files put on it (ADR-0055), in the order they came, as one JSON column, so that a
  // listing reads one row per decision.
  files: sql<
    readonly {
      readonly id: string;
      readonly name: string;
      readonly size: number;
      readonly contentType: string;
      readonly sha256: string;
    }[]
  >`(select coalesce(json_agg(json_build_object('id', ${decisionFiles.id}, 'name', ${decisionFiles.fileName}, 'size', ${decisionFiles.fileSize}, 'contentType', ${decisionFiles.contentType}, 'sha256', ${decisionFiles.sha256}) order by ${decisionFiles.createdAt}, ${decisionFiles.id}), '[]'::json) from ${decisionFiles} where ${decisionFiles.decisionId} = ${decisions.id})`,
};

type Handle = Transaction | ReturnType<typeof drizzleOf>;
type DecisionRow = Awaited<ReturnType<typeof selectDecisions>>[number];

function selectDecisions(handle: Handle) {
  return handle
    .select(decisionColumns)
    .from(decisions)
    .innerJoin(raisers, eq(raisers.id, decisions.raisedById))
    .innerJoin(deciders, eq(deciders.id, decisions.deciderId))
    .leftJoin(answerers, eq(answerers.id, decisions.answeredById))
    .leftJoin(outcomeWriters, eq(outcomeWriters.id, decisions.outcomeById))
    .leftJoin(runs, eq(runs.id, decisions.runId))
    .leftJoin(tasks, eq(tasks.id, decisions.taskId));
}

function toDecision(row: DecisionRow): DecisionRecord {
  const answered =
    row.answer !== null && row.answeredAt !== null && row.answeredBy !== null
      ? {
          option: row.answer,
          note: row.answerNote ?? undefined,
          by: toPerson(row.answeredBy),
          at: row.answeredAt,
          agent: row.answeredAgent ?? undefined,
        }
      : undefined;
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    taskId: row.taskId ?? undefined,
    taskNumber: row.taskNumber ?? undefined,
    question: row.question,
    body: row.body,
    options: row.options,
    raisedBy: toPerson(row.raisedBy),
    decider: toPerson(row.decider),
    deciders: peopleFromJson(row.deciders),
    run:
      row.runId !== null && row.runAgent !== null
        ? { id: row.runId, agent: row.runAgent }
        : undefined,
    plugin: row.plugin ?? undefined,
    answer: answered,
    outcome: row.outcome ?? undefined,
    outcomeBy: row.outcomeBy === null ? undefined : toPerson(row.outcomeBy),
    outcomeAgent: row.outcomeAgent ?? undefined,
    outcomeAt: row.outcomeAt ?? undefined,
    files: row.files.map((file) => ({
      id: file.id,
      file: {
        name: file.name,
        size: file.size,
        contentType: file.contentType,
        sha256: file.sha256,
      },
    })),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function readDecision(
  handle: Handle,
  scope: Scope,
  decisionId: string,
): Promise<DecisionRecord | undefined> {
  const [row] = await selectDecisions(handle)
    .where(and(eq(decisions.projectId, scope.projectId), eq(decisions.id, decisionId)))
    .limit(1);
  return row === undefined ? undefined : toDecision(row);
}

/**
 * Raises a decision, with its options numbered from one and the files put on it, whose bytes
 * the blob store keeps already (ADR-0055), and tells the board. The task, when there is one,
 * must be the project's. Raised from a run, which must be the actor's and not over, the
 * decision is about the run's task and the run waits for the answer.
 */
export async function raiseDecision(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly decision: {
      readonly question: string;
      readonly body?: string;
      /** The options, each a label alone or with the key a program reads the answer by. */
      readonly options: readonly (
        | string
        | { readonly label: string; readonly key?: string | undefined }
      )[];
      readonly taskId?: string | null;
      readonly runId?: string | undefined;
      /** Who is to answer: a person who may work in the project; the actor when left out. */
      readonly deciderId?: string | undefined;
      /** Everyone to answer (ADR-0057), in place of `deciderId`: each a person who may work in the project, up to MAX_DECIDERS; the first answer ends the decision. */
      readonly deciderIds?: readonly string[] | undefined;
      /** The files put on it (ADR-0055), their bytes kept already; none when left out. */
      readonly files?: readonly FileRecord[] | undefined;
    };
    /** How many decisions the project may hold, this one included; the package's bound when left out. */
    readonly limit?: number | undefined;
    readonly now: Date;
  },
): Promise<DecisionRecord> {
  const { scope, actor, decision, now } = input;
  const files = decision.files ?? [];
  if (files.length > MAX_FILES_PER_DECISION) {
    throw new DecisionError("decision.too_many_files");
  }
  return drizzleOf(database).transaction(async (tx) => {
    // Counted under the lock on the project's row, so that two raised at once cannot both be the last one allowed.
    await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, scope.projectId))
      .for("update");
    const [held] = await tx
      .select({ count: count() })
      .from(decisions)
      .where(eq(decisions.projectId, scope.projectId));
    if ((held?.count ?? 0) >= (input.limit ?? MAX_DECISIONS_PER_PROJECT)) {
      throw new DecisionError("decision.too_many");
    }
    // Whom it is for (ADR-0042, ADR-0057): the people named, each once in the order named, else
    // the one person named, else the actor; everyone but the actor must be able to work here.
    const named =
      decision.deciderIds !== undefined && decision.deciderIds.length > 0
        ? decision.deciderIds
        : [decision.deciderId ?? actor.id];
    const deciderIds = [...new Set(named)];
    if (deciderIds.length > MAX_DECIDERS) {
      throw new DecisionError("decision.too_many_deciders");
    }
    const others = deciderIds.filter((id) => id !== actor.id);
    if (others.length > 0) {
      // A person named must be able to work here; a plugin's decision (ADR-0068) may address
      // anyone active of the workspace, who then reaches it where it is, outside the project too.
      const able = await tx
        .select({ id: deciders.id })
        .from(deciders)
        .where(
          and(
            inArray(deciders.id, others),
            actor.plugin === undefined
              ? mayWorkIn(scope.projectId, deciders.id)
              : and(eq(deciders.workspaceId, scope.workspaceId), eq(deciders.status, "active")),
          ),
        );
      if (able.length !== others.length) {
        throw new DecisionError("decision.invalid_decider");
      }
    }
    const deciderId = deciderIds[0] ?? actor.id;
    let runId: string | null = null;
    let agent: string | undefined;
    let taskOfRun: string | undefined;
    if (decision.runId !== undefined) {
      const [run] = await tx
        .select({
          id: runs.id,
          taskId: runs.taskId,
          personId: runs.personId,
          agent: runs.agent,
          status: runs.status,
        })
        .from(runs)
        .where(and(eq(runs.projectId, scope.projectId), eq(runs.id, decision.runId)))
        .for("update");
      if (
        run === undefined ||
        run.personId !== actor.id ||
        (run.status !== "running" && run.status !== "waiting")
      ) {
        throw new DecisionError("decision.invalid_run");
      }
      runId = run.id;
      agent = run.agent;
      taskOfRun = run.taskId;
      await tx
        .update(runs)
        .set({ status: "waiting", lastHeardAt: now, updatedAt: now })
        .where(eq(runs.id, run.id));
    }
    let taskId: string | null = null;
    let about: { readonly number: number; readonly title: string } | undefined;
    const wanted = decision.taskId ?? taskOfRun;
    if (wanted !== undefined && wanted !== null) {
      const [task] = await tx
        .select({ id: tasks.id, number: tasks.number, title: tasks.title })
        .from(tasks)
        .where(and(eq(tasks.projectId, scope.projectId), eq(tasks.id, wanted)))
        .limit(1);
      if (task === undefined) {
        throw new DecisionError("decision.invalid_task");
      }
      taskId = task.id;
      about = { number: task.number, title: task.title };
    }
    const options = decision.options.map((option, index) => {
      const given = typeof option === "string" ? { label: option } : option;
      return {
        id: String(index + 1),
        label: given.label,
        ...(given.key === undefined ? {} : { key: given.key }),
      };
    });
    const [inserted] = await tx
      .insert(decisions)
      .values({
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        taskId,
        runId,
        question: decision.question,
        body: decision.body ?? "",
        options,
        raisedById: actor.id,
        deciderId,
        deciderIds,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: decisions.id });
    if (inserted === undefined) {
      throw new Error("decision insert returned no row");
    }
    if (files.length > 0) {
      await tx.insert(decisionFiles).values(
        files.map((file) => ({
          decisionId: inserted.id,
          fileName: file.name,
          fileSize: file.size,
          contentType: file.contentType,
          sha256: file.sha256,
          createdAt: now,
        })),
      );
    }
    await recordLinks(tx, scope, { kind: "decision", id: inserted.id }, [decision.body ?? ""], now);
    await recordEvent(tx, {
      ...scope,
      kind: "decision.raised",
      // Asked from a run, the decision is the run's agent's doing.
      actor: agent === undefined ? actor : { id: actor.id, agent },
      taskId: taskId ?? undefined,
      decisionId: inserted.id,
      runId: runId ?? undefined,
      data: {
        question: decision.question,
        ...about,
        ...(agent === undefined ? {} : { agent }),
        ...(files.length === 0 ? {} : { files: files.length }),
      },
      now,
    });
    await tellPeople(tx, [actor.id, ...deciderIds]);
    const written = await readDecision(tx, scope, inserted.id);
    if (written === undefined) {
      throw new Error("the decision written was not found");
    }
    return written;
  });
}

/** Whose own decisions one is among: who raised it and whom it is for. Their windows are told when it changes (ADR-0316). */
const whoseOwn = (decision: {
  readonly raisedById: string;
  readonly deciderId: string;
  readonly deciderIds: readonly string[];
}): readonly string[] => [decision.raisedById, decision.deciderId, ...decision.deciderIds];

/**
 * A mark of what a decision asks, its question, its context and its options, and of nothing else
 * of it (ADR-0055): `updated_at` moves with whom it is for as well. Long enough that whoever
 * raises a decision finds no two texts of one mark.
 */
export function markOfAsked(
  decision: Pick<DecisionRecord, "question" | "body" | "options">,
): string {
  const { question, body, options } = decision;
  return createHash("sha256")
    .update(JSON.stringify([question, body, options.map(({ id, label, key }) => [id, label, key])]))
    .digest("base64url")
    .slice(0, 24);
}

/**
 * Answers a decision that waits, with one of its options or with the person's own words, and
 * tells the board. The person's own answer becomes one more option, numbered after the ones
 * given and marked `own`, and is the one chosen, so that every reader of the answer finds a
 * label as before. Rejects with a {@link DecisionError} for a decision that is not there, one
 * answered already, or an option that is not one of its.
 */
export async function answerDecision(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly decisionId: string;
    /** The id of the chosen option; nothing when the person wrote their own. */
    readonly option: string | undefined;
    /** The person's own answer, when none of the options is it. */
    readonly own: string | undefined;
    readonly note: string | undefined;
    /** The mark of what whoever answers read, to be refused where it asks something else by now; nothing where they name none. */
    readonly asked?: string | undefined;
    readonly now: Date;
  },
): Promise<DecisionRecord> {
  const { scope, actor, decisionId, option, own, note, asked, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [current] = await tx
      .select({
        question: decisions.question,
        body: decisions.body,
        options: decisions.options,
        answeredAt: decisions.answeredAt,
        taskId: decisions.taskId,
        runId: decisions.runId,
        outcome: decisions.outcome,
        raisedById: decisions.raisedById,
        deciderId: decisions.deciderId,
        deciderIds: decisions.deciderIds,
      })
      .from(decisions)
      .where(and(eq(decisions.projectId, scope.projectId), eq(decisions.id, decisionId)))
      .for("update");
    if (current === undefined) {
      throw new DecisionError("decision.not_found");
    }
    if (current.answeredAt !== null) {
      throw new DecisionError("decision.answered");
    }
    if (asked !== undefined && asked !== markOfAsked(current)) {
      throw new DecisionError(
        "decision.changed_meanwhile",
        await readDecision(tx, scope, decisionId),
      );
    }
    const options: RestDecisionOption[] =
      own === undefined
        ? current.options
        : [...current.options, { id: String(current.options.length + 1), label: own, own: true }];
    const chosen =
      own === undefined ? options.find((candidate) => candidate.id === option) : options.at(-1);
    if (chosen === undefined) {
      throw new DecisionError("decision.no_such_option");
    }
    await tx
      .update(decisions)
      .set({
        options,
        answer: chosen.id,
        answerNote: note ?? null,
        answeredById: actor.id,
        answeredAgent: actor.agent ?? null,
        answeredAt: now,
        updatedAt: now,
      })
      .where(eq(decisions.id, decisionId));
    await recordLinks(
      tx,
      scope,
      { kind: "decision", id: decisionId },
      [current.body, note ?? "", current.outcome ?? ""],
      now,
    );
    await recordEvent(tx, {
      ...scope,
      kind: "decision.answered",
      actor,
      taskId: current.taskId ?? undefined,
      decisionId,
      runId: current.runId ?? undefined,
      data: {
        question: current.question,
        option: chosen.label,
        ...(chosen.key === undefined ? {} : { optionKey: chosen.key }),
      },
      now,
    });
    await tellPeople(tx, whoseOwn(current));
    if (current.runId !== null) {
      // The run goes on, unless another decision of its still waits.
      await tx
        .update(runs)
        .set({ status: "running", updatedAt: now })
        .where(
          and(
            eq(runs.id, current.runId),
            eq(runs.status, "waiting"),
            sql`not exists (select 1 from ${decisions} where ${decisions.runId} = ${runs.id} and ${decisions.answeredAt} is null)`,
          ),
        );
    }
    const written = await readDecision(tx, scope, decisionId);
    if (written === undefined) {
      throw new DecisionError("decision.not_found");
    }
    return written;
  });
}

/**
 * Addresses a decision that waits anew (ADR-0096): the people named take the place of those it
 * was for, each once in the order named, each able to work in the project as at its raising,
 * and the board is told whom it is for now and who was named anew. Nothing else of it changes:
 * who raised it, what it asks, the run that waits. One addressed to the same people in the same
 * order writes nothing. Rejects with a {@link DecisionError} for a decision that is not there,
 * one answered already, one a plugin raised, which says itself whom it is for, and a person
 * named who may not work in the project.
 */
export async function addressDecision(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly decisionId: string;
    /** Everyone it is for from now on, the first being its `decider`. */
    readonly deciderIds: readonly string[];
    readonly now: Date;
  },
): Promise<DecisionRecord> {
  const { scope, actor, decisionId, now } = input;
  const deciderIds = [...new Set(input.deciderIds)];
  const first = deciderIds[0];
  if (first === undefined) {
    throw new DecisionError("decision.invalid_decider");
  }
  if (deciderIds.length > MAX_DECIDERS) {
    throw new DecisionError("decision.too_many_deciders");
  }
  return drizzleOf(database).transaction(async (tx) => {
    const [current] = await tx
      .select({
        question: decisions.question,
        answeredAt: decisions.answeredAt,
        taskId: decisions.taskId,
        runId: decisions.runId,
        raisedById: decisions.raisedById,
        deciderId: decisions.deciderId,
        deciderIds: decisions.deciderIds,
      })
      .from(decisions)
      .where(and(eq(decisions.projectId, scope.projectId), eq(decisions.id, decisionId)))
      .for("update");
    if (current === undefined) {
      throw new DecisionError("decision.not_found");
    }
    if (current.answeredAt !== null) {
      throw new DecisionError("decision.answered");
    }
    // Read by itself: a column of the one table selected is written without its table's name,
    // and would mean the link's own inside a query nested in this one.
    const [raisedByPlugin] = await tx
      .select({ key: pluginLinks.pluginKey })
      .from(pluginLinks)
      .where(
        and(
          eq(pluginLinks.targetKind, "decision"),
          eq(pluginLinks.targetId, decisionId),
          isNull(pluginLinks.recordId),
        ),
      )
      .limit(1);
    if (raisedByPlugin !== undefined) {
      throw new DecisionError("decision.plugin_addressed");
    }
    // A decision of before the list (ADR-0057) names its one decider alone.
    const before = current.deciderIds.length > 0 ? current.deciderIds : [current.deciderId];
    const same =
      before.length === deciderIds.length && before.every((id, index) => id === deciderIds[index]);
    if (!same) {
      const able = await tx
        .select({ id: deciders.id, login: deciders.login })
        .from(deciders)
        .where(and(inArray(deciders.id, deciderIds), mayWorkIn(scope.projectId, deciders.id)));
      if (able.length !== deciderIds.length) {
        throw new DecisionError("decision.invalid_decider");
      }
      const loginOf = new Map(able.map((person) => [person.id, person.login]));
      const added = deciderIds.filter((id) => !before.includes(id));
      await tx
        .update(decisions)
        .set({ deciderId: first, deciderIds, updatedAt: now })
        .where(eq(decisions.id, decisionId));
      await recordEvent(tx, {
        ...scope,
        kind: "decision.addressed",
        actor,
        taskId: current.taskId ?? undefined,
        decisionId,
        runId: current.runId ?? undefined,
        data: {
          question: current.question,
          deciders: deciderIds.flatMap((id) => loginOf.get(id) ?? []),
          // Each login's member, in the same order: what an erasure finds the name by (ADR-0352).
          deciderIds,
          ...(added.length === 0 ? {} : { decidersAdded: added }),
        },
        now,
      });
      await tellPeople(tx, [...whoseOwn(current), ...deciderIds]);
    }
    const written = await readDecision(tx, scope, decisionId);
    if (written === undefined) {
      throw new DecisionError("decision.not_found");
    }
    return written;
  });
}

/** Only what changes; a key that is absent leaves the field as it is. */
export interface DecisionPatch {
  /** Its context, while it waits: once it is answered, what was asked stays as it was. */
  readonly body?: string | undefined;
  /** What followed; empty clears it. */
  readonly outcome?: string | undefined;
}

/**
 * Grows the record of a decision (ADR-0009): its context while it waits, or what followed, and
 * tells the board which. Once it is answered nobody changes what was asked (ADR-0055): the answer
 * is to what whoever gave it read. The links its texts make are kept both ways. A patch that
 * changes nothing writes nothing.
 */
export async function updateDecision(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly decisionId: string;
    readonly patch: DecisionPatch;
    readonly now: Date;
  },
): Promise<DecisionRecord> {
  const { scope, actor, decisionId, patch, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const [current] = await tx
      .select({
        question: decisions.question,
        body: decisions.body,
        answerNote: decisions.answerNote,
        outcome: decisions.outcome,
        answeredAt: decisions.answeredAt,
        taskId: decisions.taskId,
        runId: decisions.runId,
        raisedById: decisions.raisedById,
        deciderId: decisions.deciderId,
        deciderIds: decisions.deciderIds,
      })
      .from(decisions)
      .where(and(eq(decisions.projectId, scope.projectId), eq(decisions.id, decisionId)))
      .for("update");
    if (current === undefined) {
      throw new DecisionError("decision.not_found");
    }
    const next = {
      body: patch.body ?? current.body,
      outcome:
        patch.outcome === undefined
          ? current.outcome
          : patch.outcome.trim().length === 0
            ? null
            : patch.outcome,
    };
    const changed = (["body", "outcome"] as const).filter(
      (field) => next[field] !== current[field],
    );
    if (changed.includes("body") && current.answeredAt !== null) {
      throw new DecisionError("decision.answered");
    }
    if (changed.length > 0) {
      // Who wrote what followed, through which agent, and when (ADR-0056): the record of the
      // outcome goes with the outcome, and clears with it.
      const wrote = !changed.includes("outcome")
        ? {}
        : next.outcome === null
          ? { outcomeById: null, outcomeAgent: null, outcomeAt: null }
          : { outcomeById: actor.id, outcomeAgent: actor.agent ?? null, outcomeAt: now };
      await tx
        .update(decisions)
        .set({ ...next, ...wrote, updatedAt: now })
        .where(eq(decisions.id, decisionId));
      await recordLinks(
        tx,
        scope,
        { kind: "decision", id: decisionId },
        [next.body, current.answerNote ?? "", next.outcome ?? ""],
        now,
      );
      await recordEvent(tx, {
        ...scope,
        kind: "decision.updated",
        actor,
        taskId: current.taskId ?? undefined,
        decisionId,
        runId: current.runId ?? undefined,
        data: {
          question: current.question,
          fields: changed,
        },
        now,
      });
      await tellPeople(tx, whoseOwn(current));
    }
    const written = await readDecision(tx, scope, decisionId);
    if (written === undefined) {
      throw new DecisionError("decision.not_found");
    }
    return written;
  });
}

export function getDecision(
  database: Database,
  scope: Scope,
  decisionId: string,
): Promise<DecisionRecord | undefined> {
  return readDecision(drizzleOf(database), scope, decisionId);
}

/** A file put on a decision of the project (ADR-0055), by the file's id. */
export async function findDecisionFile(
  database: Database,
  scope: Scope,
  fileId: string,
): Promise<DecisionFileRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select({
      id: decisionFiles.id,
      fileName: decisionFiles.fileName,
      fileSize: decisionFiles.fileSize,
      contentType: decisionFiles.contentType,
      sha256: decisionFiles.sha256,
    })
    .from(decisionFiles)
    .innerJoin(decisions, eq(decisions.id, decisionFiles.decisionId))
    .where(and(eq(decisions.projectId, scope.projectId), eq(decisionFiles.id, fileId)))
    .limit(1);
  return row === undefined
    ? undefined
    : {
        id: row.id,
        file: {
          name: row.fileName,
          size: row.fileSize,
          contentType: row.contentType,
          sha256: row.sha256,
        },
      };
}

/** One decision of the workspace by its id, whichever project it is in: how a plugin reads one it was told of. */
export async function findDecision(
  database: Database,
  workspaceId: string,
  decisionId: string,
): Promise<DecisionRecord | undefined> {
  const [row] = await selectDecisions(drizzleOf(database))
    .where(and(eq(decisions.workspaceId, workspaceId), eq(decisions.id, decisionId)))
    .limit(1);
  return row === undefined ? undefined : toDecision(row);
}

/**
 * A decision on the person's own plate, wherever it is (ADR-0068): addressed to them, or a
 * plugin's addressed to someone they manage, up the reporting line. Nothing of their
 * administration or of their membership of its project finds one: what a plugin answers for a
 * person (ADR-0072) is held to this.
 */
export async function findDecisionOnPlate(
  database: Database,
  workspaceId: string,
  decisionId: string,
  personId: string,
): Promise<DecisionRecord | undefined> {
  const [row] = await selectDecisions(drizzleOf(database))
    .where(
      and(
        eq(decisions.workspaceId, workspaceId),
        eq(decisions.id, decisionId),
        decisionOnPlateOf(personId),
      ),
    )
    .limit(1);
  return row === undefined ? undefined : toDecision(row);
}

/**
 * The decisions that wait for `person`'s answer (ADR-0042), the oldest first: what has waited
 * longest comes first on their own page of what is theirs to do. A plugin's decision addressed to
 * the person is theirs wherever it is, in a project they may see or not (ADR-0068); a person's own
 * while they are in its project (ADR-0077).
 */
export async function listWaitingDecisionsFor(
  database: Database,
  workspaceId: string,
  person: PersonRecord,
  limit: number,
): Promise<DecisionRecord[]> {
  const rows = await selectDecisions(drizzleOf(database))
    .where(
      and(
        eq(decisions.workspaceId, workspaceId),
        decisionWaitsFor(person),
        isNull(decisions.answeredAt),
      ),
    )
    .orderBy(asc(decisions.createdAt), asc(decisions.id))
    .limit(limit);
  return rows.map(toDecision);
}

/**
 * How many decisions wait for `person` (ADR-0042), wherever they are: what the pages say beside
 * My decisions, read with who is signed in.
 */
export async function countWaitingDecisionsFor(
  database: Database,
  workspaceId: string,
  person: PersonRecord,
): Promise<number> {
  const [row] = await drizzleOf(database)
    .select({ count: count() })
    .from(decisions)
    .where(
      and(
        eq(decisions.workspaceId, workspaceId),
        decisionWaitsFor(person),
        isNull(decisions.answeredAt),
      ),
    );
  return row?.count ?? 0;
}

/** A decision's id as the database keeps one; anything else names no decision. */
const DECISION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A decision as `person` reaches it (ADR-0068), with its project and whether they may answer
 * it: one of a project they may see, as before; or, wherever it is, one addressed to them, one
 * they raised, or a plugin's addressed to someone they manage, a person's own only while they
 * are a member of its project (ADR-0077). Nothing for a decision out of
 * their reach, which is not told apart from one that is not there, nor from text that is no id:
 * a plugin may name anything as the decision its command waits for.
 */
export async function findDecisionReachable(
  database: Database,
  workspaceId: string,
  decisionId: string,
  person: PersonRecord,
): Promise<
  | {
      readonly decision: DecisionRecord;
      readonly project: Pick<
        ProjectRecord,
        "id" | "key" | "name" | "color" | "symbol" | "glyph" | "icon"
      >;
      /** Whether the person may answer it: anyone who may work in the project, or whom it reaches past the project. */
      readonly mayAnswer: boolean;
      /** Whether its project is archived (ADR-0193): it is read, and answered by nobody. */
      readonly archived: boolean;
    }
  | undefined
> {
  if (!DECISION_ID.test(decisionId)) {
    return undefined;
  }
  const handle = drizzleOf(database);
  const [row] = await selectDecisions(handle)
    .innerJoin(projects, eq(projects.id, decisions.projectId))
    .where(
      and(
        eq(decisions.workspaceId, workspaceId),
        eq(decisions.id, decisionId),
        or(visibleTo(person), decisionReachableBy(person)),
      ),
    )
    .limit(1);
  if (row === undefined) {
    return undefined;
  }
  const [reach] = await handle
    .select({
      id: projects.id,
      key: projects.key,
      name: projects.name,
      color: projects.color,
      symbol: projects.symbol,
      glyph: projects.glyph,
      iconSha256: projects.iconSha256,
      iconContentType: projects.iconContentType,
      archivedAt: projects.archivedAt,
      member: sql<boolean>`${person.role === "admin" ? sql`true` : memberOfProject(person.id)}`,
      answerable: sql<boolean>`${decisionAnswerableBy(person)}`,
    })
    .from(decisions)
    .innerJoin(projects, eq(projects.id, decisions.projectId))
    .where(eq(decisions.id, decisionId))
    .limit(1);
  if (reach === undefined) {
    return undefined;
  }
  return {
    decision: toDecision(row),
    project: {
      id: reach.id,
      key: reach.key,
      name: reach.name,
      color: reach.color ?? undefined,
      symbol: reach.symbol ?? undefined,
      glyph: reach.glyph ?? undefined,
      icon: projectIconOf(reach),
    },
    mayAnswer: reach.archivedAt === null && (reach.member === true || reach.answerable === true),
    archived: reach.archivedAt !== null,
  };
}

/**
 * A page of the decisions addressed to `person` (ADR-0042), wherever they are (ADR-0068), or,
 * with `raised`, of those they raised, through their agent or not, for someone else: the ones
 * that wait first, oldest first among them, since those are the ones to answer; then the
 * answered, newest first, as the record. With `open`, only those that wait, or only the
 * answered, the last answered first, as a page that shows the two apart reads each and counts
 * each by itself (ADR-0291). And whether there is more, and how many there are, every page of
 * it (ADR-0275).
 */
export async function listDecisionsFor(
  database: Database,
  workspaceId: string,
  person: PersonRecord,
  filter: {
    /** Only those that wait, or (`false`) only the answered; left out, both, the waiting first. */
    readonly open?: boolean | undefined;
    /** The decisions the person raised for someone else, in place of those addressed to them. */
    readonly raised?: boolean | undefined;
    readonly limit: number;
    readonly offset?: number | undefined;
  },
): Promise<{ readonly items: DecisionRecord[]; readonly more: boolean; readonly total: number }> {
  const handle = drizzleOf(database);
  const where = and(
    eq(decisions.workspaceId, workspaceId),
    filter.raised === true
      ? and(decisionRaisedBy(person), sql`not ${decisionAddressedTo(person.id)}`)
      : decisionWaitsFor(person),
    filter.open === undefined
      ? undefined
      : filter.open
        ? isNull(decisions.answeredAt)
        : isNotNull(decisions.answeredAt),
  );
  const [rows, [counted]] = await Promise.all([
    selectDecisions(handle)
      .where(where)
      .orderBy(
        ...(filter.open === false
          ? // The record alone is read by when each was answered, as its page shows it.
            [desc(decisions.answeredAt), desc(decisions.id)]
          : [
              asc(sql`(${decisions.answeredAt} is not null)`),
              sql`case when ${decisions.answeredAt} is null then ${decisions.createdAt} end asc`,
              desc(decisions.createdAt),
              desc(decisions.id),
            ]),
      )
      .limit(filter.limit + 1)
      .offset(filter.offset ?? 0),
    handle.select({ total: count() }).from(decisions).where(where),
  ]);
  return {
    items: rows.slice(0, filter.limit).map(toDecision),
    more: rows.length > filter.limit,
    total: counted?.total ?? 0,
  };
}

/**
 * A page of the decisions of the project, the ones that wait first and newest first within
 * each; only those that wait, or only those answered, the record; whether there is more, and how
 * many the listing holds, for a page that turns the record a page at a time and says where it is.
 */
export async function listDecisions(
  database: Database,
  scope: Scope,
  filter: {
    readonly open?: boolean | undefined;
    readonly taskId?: string | undefined;
    readonly limit: number;
    readonly offset?: number | undefined;
  },
): Promise<{ readonly items: DecisionRecord[]; readonly more: boolean; readonly total: number }> {
  const where = and(
    eq(decisions.projectId, scope.projectId),
    filter.open === undefined
      ? undefined
      : filter.open
        ? isNull(decisions.answeredAt)
        : isNotNull(decisions.answeredAt),
    filter.taskId === undefined ? undefined : eq(decisions.taskId, filter.taskId),
  );
  const [rows, [counted]] = await Promise.all([
    selectDecisions(drizzleOf(database))
      .where(where)
      .orderBy(
        asc(sql`(${decisions.answeredAt} is not null)`),
        desc(decisions.createdAt),
        desc(decisions.id),
      )
      .limit(filter.limit + 1)
      .offset(filter.offset ?? 0),
    drizzleOf(database).select({ total: count() }).from(decisions).where(where),
  ]);
  return {
    items: rows.slice(0, filter.limit).map(toDecision),
    more: rows.length > filter.limit,
    total: counted?.total ?? 0,
  };
}
