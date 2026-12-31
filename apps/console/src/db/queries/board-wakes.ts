import {
  AGENT_STATE_REASONS,
  firstOf,
  isDirectoryFailure,
  type NotificationKind,
  notificationKindFor,
  notificationSettingsOf,
  notificationWaits,
  type TaskFollowState,
  wakePartsOf,
  wakeTextOf,
} from "@skillcdn/console/api";
import { and, desc, eq, gt, isNotNull, isNull, lt, lte, or, type SQL, sql } from "drizzle-orm";
import { decisionReachableBy, decisionToldAbove, projectInUse } from "../../auth/policy.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentRunners,
  agentSecrets,
  agentWakeCursors,
  comments,
  decisions,
  events,
  people,
  projects,
  runs,
  type SignalName,
  tasks,
  taskWorkers,
  workspaces,
} from "../schema.js";
import { moveAskerOf } from "./agent-moves.js";
import { calledInWords } from "./agent-runners.js";
import { listWaitingDecisionsFor } from "./decisions.js";
import type { EventRecord } from "./events.js";
import { followsOfTask, type MemberToTell, membersToTell } from "./notifications.js";
import { actors, type PersonRecord, personColumns, toPerson } from "./people.js";
import { forgetTelling, noticeToldOf, toldBy } from "./plugin-notices.js";
import { linkerOf } from "./product-sign-ins.js";
import { excerptOf } from "./runs.js";
import { type Doer, doerOf, doerTo, givenOf, known, namesOf, supervisionOf } from "./standing.js";
import { judgeOfTask, listReviewsFor, listTasksOf } from "./tasks.js";

// Whom the board tells of what happens on it (ADR-0157):
// what an event of the feed means to the members it concerns, a person and an agent account by
// the same rules. Read by the worker from a cursor over the feed, as the plugins' hooks are.
// Each becomes a notification, which the member reads in the console, and for an agent account
// a signal on its record, which is how it learns of anything. What a member does themselves
// tells them nothing, and a task planned for a later day is ready to begin for nobody.

/** A wake the console raises for one agent account of its own accord: housekeeping, and no notification. */
export interface BoardWake {
  readonly account: PersonRecord;
  readonly source: "console";
  /** What it is about, by which wakes of one thing are told apart: `services`. */
  readonly key: string;
  readonly text: string;
}

/** What an event means to one member: the notification to make, and the words an agent account is woken with. */
export interface BoardTelling {
  readonly person: PersonRecord;
  /** Why they are told. */
  readonly kind: NotificationKind;
  /** Whether they are told because they follow the task, whatever their settings say. */
  readonly followed: boolean;
  /** What it is about, by which wakes of one thing are told apart: `ops#412`, `decision:<id>`, `agent:<handle>`. */
  readonly key: string;
  /** What an agent account is told, in a line with the command that reads the thing. */
  readonly text: string;
  /**
   * Whether an agent account's signal for it waits (ADR-0214): news that asks nothing of the
   * account begins no turn, and is read with what wakes it next. A person's notification is
   * the same whichever.
   */
  readonly waits: boolean;
  readonly projectId: string | undefined;
  readonly taskId: string | undefined;
  readonly decisionId: string | undefined;
  /** The agent account it is about, for one of how an account stands. */
  readonly aboutId: string | undefined;
  /** Whom its words call by name, for the signal to keep beside them (ADR-0352): the account it is about, and whoever did what it tells of. */
  readonly names: readonly SignalName[];
}

/** A line of the board inside a sentence of the console's: on one line, and bounded. */
const said = (text: string, most = 200): string => {
  const line = text.replaceAll(/\s+/g, " ").trim();
  return line.length > most ? `${firstOf(line, most - 1)}…` : line;
};

/**
 * The most of a comment a wake carries (ADR-0166): what most comments are within, so that the
 * agent reads what was said where it is woken, and the rest of a long one on the board.
 */
export const MAX_WAKE_COMMENT = 2000;

/**
 * The words of the comment an event says was written (ADR-0166), or nothing. The event names
 * no comment: it is the one its author wrote on that task at that moment, and of those, where
 * a clock gave several the same moment, the one whose first words the event keeps. A comment
 * of files alone has no words to carry.
 */
async function commentOf(
  database: Database,
  event: EventRecord,
  taskId: string,
): Promise<string | undefined> {
  if (event.actor === undefined) {
    return undefined;
  }
  const written = await drizzleOf(database)
    .select({ body: comments.body })
    .from(comments)
    .where(
      and(
        eq(comments.taskId, taskId),
        eq(comments.authorId, event.actor.id),
        eq(comments.createdAt, event.createdAt),
      ),
    )
    .orderBy(desc(comments.id))
    .limit(20);
  const body = written
    .find((comment) => excerptOf(comment.body) === (event.data.excerpt ?? ""))
    ?.body.trim();
  return body === undefined || body.length === 0 ? undefined : body;
}

/**
 * A wake that carries what a member wrote as the one text a signal carries (ADR-0166): the
 * console's own lines apart from the member's words, written as a wake source writes what
 * someone said at a messenger, so that the agent reads the console's lines under its session's
 * mark and the words in a block, as their writer's and never the console's. So much of them,
 * and where they are longer the first line says so, since a line after the words would read
 * as theirs. `last` is the console's closing line, by whether the words were cut, and
 * `answer` one more after it, for whom the words name: how they answer there.
 */
function wordsWake(
  first: string,
  body: string,
  last: (cut: boolean) => string,
  answer?: string,
): string {
  const cut =
    body.length > MAX_WAKE_COMMENT
      ? `, cut here after ${MAX_WAKE_COMMENT} of its ${body.length} characters`
      : "";
  return wakeTextOf([
    { says: `${first}${cut}` },
    { words: cut === "" ? body : `${firstOf(body, MAX_WAKE_COMMENT)}…` },
    { says: last(cut !== "") },
    ...(answer === undefined ? [] : [{ says: answer }]),
  ]);
}

/** How a run ended, as the wake for the review of its task says it. */
const RUN_ENDED: Readonly<Record<string, string>> = {
  finished: "finished",
  failed: "failed",
  abandoned: "was given up",
};

/** The first line of a wake for a comment: on which task, whether it names whom it wakes, and by whom. */
const commentOn = (named: string, by: string, names: boolean): string =>
  `A comment on ${named}${names ? " that names you" : ""}${by === "" ? "" : `${names ? "," : ""} by ${by}`}`;

/**
 * A wake for a comment, with the comment in it (ADR-0166) and whose it is; where the comment
 * names whom it wakes (ADR-0338), it says so, and `answer` how they answer.
 */
const commentWake = (
  named: string,
  by: string,
  read: string,
  body: string,
  answer?: string,
): string =>
  wordsWake(
    commentOn(named, by, answer !== undefined),
    body,
    (cut) =>
      `The task, with ${cut ? "the comment whole" : "the rest of what was said on it"}: ${read}`,
    answer,
  );

/** On an `events` row: a move of the task up for review. */
const movedUp = (): SQL | undefined =>
  and(eq(events.kind, "task.moved"), sql`${events.data}->>'to' = 'in_review'`);

/**
 * The run whose end put a task up for review (ADR-0215), with the words it ended with, or
 * nothing. The move names no run: the console moves a task in the transaction that ends its
 * run (ADR-0114), so it is the run whose end the feed records on that task at that moment by
 * that member, before the move. The move is the event itself or, for a change of who judges
 * a task that is up for review already, the last move that put it there, since whoever
 * becomes its judge is told as if it had just gone up. A task moved by hand has none, and a
 * run that ended without a word has none to carry.
 */
async function closingOf(
  database: Database,
  event: EventRecord,
  taskId: string,
): Promise<
  { readonly status: string; readonly words: string; readonly by: Doer | undefined } | undefined
> {
  const [move] =
    event.kind === "task.moved"
      ? [{ id: event.id, actorId: event.actor?.id ?? null, createdAt: event.createdAt }]
      : await drizzleOf(database)
          .select({ id: events.id, actorId: events.actorId, createdAt: events.createdAt })
          .from(events)
          .where(and(eq(events.taskId, taskId), movedUp(), lt(events.id, event.id)))
          .orderBy(desc(events.id))
          .limit(1);
  if (move === undefined || move.actorId === null) {
    return undefined;
  }
  const [ended] = await drizzleOf(database)
    .select({ status: runs.status, summary: runs.summary, by: personColumns(actors) })
    .from(events)
    .innerJoin(runs, eq(runs.id, events.runId))
    .innerJoin(actors, eq(actors.id, events.actorId))
    .where(
      and(
        eq(events.taskId, taskId),
        eq(events.kind, "run.ended"),
        eq(events.actorId, move.actorId),
        eq(events.createdAt, move.createdAt),
        lt(events.id, move.id),
      ),
    )
    .orderBy(desc(events.id))
    .limit(1);
  const words = ended?.summary?.trim();
  return ended === undefined || words === undefined || words.length === 0
    ? undefined
    : { status: ended.status, words, by: { person: toPerson(ended.by) } };
}

/**
 * Whether a later event of the feed says that a task is up for review, so that this one does
 * not say it again: a move of the task up for review after it, or a change of who judges it,
 * either of which is then the one whoever judges the task is told by. A task is read as it
 * stands, so without this a task put up for review and given its reviewer, by one act or by
 * two a moment apart, with the board reading both at once, would ask its judge twice. The
 * feed's order decides, and never a moment: the last of them says it.
 */
async function wentUpElsewhere(
  database: Database,
  event: EventRecord,
  taskId: string,
): Promise<boolean> {
  const [later] = await drizzleOf(database)
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.taskId, taskId),
        gt(events.id, event.id),
        or(
          movedUp(),
          and(
            eq(events.kind, "task.updated"),
            sql`${events.data}->'fields' @> '["reviewer"]'::jsonb`,
          ),
        ),
      ),
    )
    .limit(1);
  return later !== undefined;
}

/**
 * A wake with what someone else wrote of what happened carried apart (ADR-0260, ADR-0272): the
 * answer a decision was given, the window a usage limit stands in, ahead of everything the
 * console says, each under a line of the console's that says what it is and that it is its
 * writer's words, on one line, bounded, and with no character of it replaced. No sentence of the
 * console's then holds a word of theirs: the agent reads the console's lines under its session's
 * mark and these in a block, as it reads a comment (ADR-0166). They go first so that the wake
 * ends on a line of the console's, with the command that reads the thing. `text` is the wake as
 * the console says it, one sentence.
 */
function carrying(
  apart: readonly (readonly [says: string, words: string])[],
  text: string,
): string {
  const carried = apart
    .map(([says, words]) => [says, said(words)] as const)
    .filter(([, words]) => words !== "");
  return carried.length === 0
    ? text
    : wakeTextOf([
        ...carried.flatMap(([says, words]) => [{ says }, { words }]),
        ...(wakePartsOf(text) ?? [{ says: text }]),
      ]);
}

/** The fields of a task whose change its people are told of: what it says and when it is planned. */
const TOLD_OF_FIELDS: readonly string[] = ["title", "body", "startsOn", "dueOn"];

/** What a member is to an event by the kinds it may be told to them under, the one that says most first. */
class Concerned {
  readonly #kinds = new Map<string, NotificationKind[]>();

  add(ids: readonly (string | undefined)[], kind: NotificationKind): void {
    for (const id of ids) {
      if (id === undefined) {
        continue;
      }
      const kinds = this.#kinds.get(id) ?? [];
      if (!kinds.includes(kind)) {
        kinds.push(kind);
      }
      this.#kinds.set(id, kinds);
    }
  }

  ids(): string[] {
    return [...this.#kinds.keys()];
  }

  of(id: string): readonly NotificationKind[] {
    return this.#kinds.get(id) ?? [];
  }
}

/**
 * Whether an event tells the member who did it: never, but for a person whose own agent did it
 * as them and who chose to be told of that. An agent account is told nothing of what it does.
 */
function tellsItsActor(event: EventRecord, member: MemberToTell): boolean {
  return (
    member.person.kind !== "agent" && event.agent !== undefined && member.chosen?.ownAgents === true
  );
}

/**
 * The tellings of an event for the members it concerns: each told under the first kind they
 * have on, under the first of all where they follow the task, and not at all where they turned
 * its project off, did the thing themselves, or muted the task and are not named (ADR-0338).
 */
function tellingsOf(
  event: EventRecord,
  members: readonly MemberToTell[],
  concerned: Concerned,
  follows: ReadonlyMap<string, TaskFollowState>,
  thing: {
    readonly key: string;
    /** What they are told, by why and by who is told: one told only because it follows the task (`followed`) is told as such. */
    readonly words: (kind: NotificationKind, followed: boolean, member: MemberToTell) => string;
    /** Whose doing the words say, by whom an account is told who did it. */
    readonly doers?: readonly (Doer | undefined)[] | undefined;
    /** Whether it waits, by why and by who is told (ADR-0214, ADR-0234); by the kind alone where left out. */
    readonly waits?:
      | ((kind: NotificationKind, member: MemberToTell, followed: boolean) => boolean)
      | undefined;
    readonly projectId?: string | undefined;
    readonly taskId?: string | undefined;
    readonly decisionId?: string | undefined;
    /** The agent account it is about, which its words call by name. */
    readonly about?: SignalName | undefined;
  },
): BoardTelling[] {
  const tellings: BoardTelling[] = [];
  for (const member of members) {
    if (member.person.id === event.actor?.id && !tellsItsActor(event, member)) {
      continue;
    }
    const settings = notificationSettingsOf(
      member.person.kind === "agent" ? "agent" : "person",
      member.chosen,
    );
    const candidates = concerned.of(member.person.id);
    const follow = follows.get(member.person.id);
    const kind = notificationKindFor({ candidates, settings, follow, projectId: thing.projectId });
    if (kind === undefined) {
      continue;
    }
    const followed =
      follow === "following" &&
      notificationKindFor({
        candidates,
        settings,
        follow: undefined,
        projectId: thing.projectId,
      }) === undefined;
    const text = thing.words(kind, followed, member);
    tellings.push({
      person: member.person,
      kind,
      followed,
      key: thing.key,
      text,
      waits:
        thing.waits === undefined ? notificationWaits(kind) : thing.waits(kind, member, followed),
      projectId: thing.projectId,
      taskId: thing.taskId,
      decisionId: thing.decisionId,
      aboutId: thing.about?.id,
      names: [
        ...(thing.about === undefined ? [] : [thing.about]),
        ...namesOf(thing.doers ?? []).filter(({ as }) => text.includes(`@${as}`)),
      ],
    });
  }
  return tellings;
}

/** What a pass over the feed keeps of whom it told that a task is theirs: `<member's id>:<task's id>`. */
export const begunKey = (personId: string, taskId: string): string => `${personId}:${taskId}`;

/**
 * What a task's event tells: by the task as it stands now, which is what whoever is told will
 * find. So an event read in one pass with a later one of the same task is read with the later
 * one's change in it already: whoever an earlier event of the pass told that the task is
 * theirs to begin, or that it was given to them (`begun`), is told neither again by this one.
 * A task written and changed in one moment is one act, told once.
 */
async function taskTellings(
  database: Database,
  event: EventRecord,
  today: string,
  begun: ReadonlySet<string>,
): Promise<BoardTelling[]> {
  if (event.taskId === undefined) {
    return [];
  }
  /** Whom the words of a comment name, or those a verdict was given with (ADR-0338). */
  const mentioned = event.data.mentioned ?? [];
  const [task] = await drizzleOf(database)
    .select({
      id: tasks.id,
      number: tasks.number,
      state: tasks.state,
      archivedAt: tasks.archivedAt,
      dueOn: tasks.dueOn,
      ownerId: tasks.ownerId,
      judgeId: judgeOfTask,
      projectId: tasks.projectId,
      project: projects.key,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(tasks.id, event.taskId),
        eq(tasks.workspaceId, event.workspaceId),
        // A task put away says so, and nothing after that but to whom a comment on it names.
        event.kind === "task.archived"
          ? isNotNull(tasks.archivedAt)
          : event.kind === "task.commented" && mentioned.length > 0
            ? undefined
            : isNull(tasks.archivedAt),
      ),
    )
    .limit(1);
  if (task === undefined) {
    return [];
  }
  // A task the console itself gave back, ending a run it had not heard from (ADR-0114), tells
  // nobody: an agent whose run dies in silence would be sent to take it again every twelve hours.
  // Whose run it was is told by the run's own end, in news that begins no turn (`unheardTellings`).
  if (event.kind === "task.moved" && event.actor === undefined && event.plugin === undefined) {
    return [];
  }
  // The words of a verdict are told with the move they were given with (ADR-0215), once.
  if (event.kind === "task.commented" && event.data.verdict !== undefined) {
    return [];
  }
  const workers = (
    await drizzleOf(database)
      .select({ personId: taskWorkers.personId })
      .from(taskWorkers)
      .where(eq(taskWorkers.taskId, task.id))
  ).map((row) => row.personId);
  const follows = await followsOfTask(database, task.id);
  const fields = event.data.fields ?? [];
  // Work to begin: a ready task that is not planned for a later day.
  const begins = task.state === "ready" && (task.dueOn === null || task.dueOn <= today);
  /** Those of some members no earlier event of the pass told that the task is theirs. */
  const untold = (ids: readonly string[]): string[] =>
    ids.filter((id) => !begun.has(begunKey(id, task.id)));
  // Who judges the task when it is up for review (ADR-0215): its reviewer while they may work
  // in its project, or its owner.
  const judge = task.judgeId;
  const { from, to } = event.data;
  /** The task came out of review, and whether to where there is work on it again. */
  const out = event.kind === "task.moved" && from === "in_review";
  const back = out && (to === "ready" || to === "in_progress");
  /**
   * Whether there is work on it still, as it stands: a task sent back and moved on before the
   * board read it, dropped or put up again, has none for its workers to wake to.
   */
  const atWork = back && (task.state === "ready" || task.state === "in_progress");
  /**
   * The event says that the task is up for review, to whoever judges it: it was written there,
   * it went there, or whoever judges it changed while it was there; and it is there still, with
   * no other event of the feed to say so in this one's place.
   */
  const up =
    task.state === "in_review" &&
    (event.kind === "task.created" ||
      (event.kind === "task.moved" && to === "in_review") ||
      (event.kind === "task.updated" && fields.includes("reviewer"))) &&
    !(await wentUpElsewhere(database, event, task.id));
  /**
   * The event ends the work on the task, as it stands: it went up for review, was done or was
   * dropped, and is there still. To whoever follows the task on purpose it asks (ADR-0234): the
   * end is what they followed it for. A run given up ends nothing: the task waits to be taken.
   */
  const ends =
    event.kind === "task.moved" &&
    (to === "in_review" || to === "done" || to === "dropped") &&
    task.state === to;
  const concerned = new Concerned();
  /** What the event is to whoever follows the task and is nothing else to it. */
  let followed: NotificationKind | undefined;
  switch (event.kind) {
    case "task.created":
      if (begins) {
        concerned.add(untold(workers), "ready");
      }
      // Written up for review: its judge is told as of one that went there.
      if (up) {
        concerned.add([judge], "review");
      }
      concerned.add(untold([task.ownerId, ...workers]), "assigned");
      break;
    case "task.updated": {
      // Made a worker of it: those the change added, and nobody who was at it already.
      const added = fields.includes("workers")
        ? (event.data.workersAdded ?? []).filter((id) => workers.includes(id))
        : [];
      if (begins) {
        concerned.add(untold(added), "ready");
        // Its day moved to today or before, or taken away: everyone at work on it.
        if (fields.includes("dueOn")) {
          concerned.add(untold(workers), "ready");
        }
      }
      // Whoever became the judge of a task that is up for review already, named its reviewer
      // or left its judge when the reviewer was taken off: told as if it had just gone up. Before
      // they are told that the task is theirs, which waits, where the verdict is asked of them now.
      if (up) {
        concerned.add([judge], "review");
      }
      concerned.add(untold(added), "assigned");
      if (fields.some((field) => TOLD_OF_FIELDS.includes(field))) {
        concerned.add([task.ownerId, ...workers], "changed");
      }
      followed = "changed";
      break;
    }
    case "task.moved":
      // Out of review: whoever is at work on it, and its owner where another member judges it.
      if (out) {
        concerned.add(workers, "review");
        if (judge !== task.ownerId) {
          concerned.add([task.ownerId], "review");
        }
      }
      // Up for review, and there still: whoever judges it.
      if (up) {
        concerned.add([judge], "review");
      }
      // Whom the words of a verdict name (ADR-0338): after a review, which says those words too,
      // and before what tells of the move without them.
      concerned.add(mentioned, "mentioned");
      if (begins && to === "ready") {
        concerned.add(untold(workers), "ready");
      }
      concerned.add([task.ownerId], "moved");
      followed = "moved";
      break;
    case "task.commented":
      concerned.add(mentioned, "mentioned");
      if (task.archivedAt === null) {
        concerned.add([task.ownerId, ...workers], "commented");
        followed = "commented";
      }
      break;
    case "task.archived":
      concerned.add([task.ownerId, ...workers], "archived");
      followed = "archived";
      break;
    default:
      return [];
  }
  if (followed !== undefined) {
    // Whoever follows the task is told of everything that happens on it.
    concerned.add(
      [...follows].filter(([, state]) => state === "following").map(([id]) => id),
      followed,
    );
  }
  const read = `console task ${task.number} --project ${task.project}`;
  // Whoever is named may be nothing to the task, and the one who named them too, who is then told
  // of an answer only where it names them in turn.
  const answer = `To answer there, naming them with @: console comment ${task.number} --project ${task.project} "<words>"`;
  // The task as the console's sentence names it, and as the command reads it: by its number and
  // its project, and never by its title (ADR-0272). A title names the thing and is not what
  // happened, and an agent read the tasks a wake named as often with their titles as without.
  const named = `#${task.number} in ${task.project}`;
  const changed = fields.length === 0 ? "" : ` (${said(fields.join(", "), 80)})`;
  // What a comment says goes with the wake for it (ADR-0166): read where the agent is woken,
  // it costs no reading of the task whole to learn what was said.
  const comment =
    event.kind === "task.commented" ? await commentOf(database, event, task.id) : undefined;
  // What a review carries (ADR-0215): to the judge of a task a run's end put up, the words
  // the run ended with, whether it went up by this event or the judge was named after; to
  // whoever is told of a verdict, the words it was given with.
  const closing =
    up && event.kind !== "task.created" ? await closingOf(database, event, task.id) : undefined;
  const verdict =
    out && event.data.verdict !== undefined && event.data.excerpt !== undefined
      ? await commentOf(database, event, task.id)
      : undefined;
  const members = await membersToTell(database, event.workspaceId, concerned.ids(), task.projectId);
  // Whose word each account is told (ADR-0260): who did this, whose words the run ended with, and
  // who gave the task to an account that is told it is theirs, which another event may have done.
  const accounts = members.flatMap(({ person }) => (person.kind === "agent" ? [person.id] : []));
  const given = await givenOf(
    database,
    { id: task.id, workers },
    accounts.filter((id) => concerned.of(id).some((one) => one === "ready" || one === "assigned")),
  );
  const doer = doerOf(event);
  const doers = [doer, closing?.by, ...[...given.values()].map((one) => one.doer)];
  const supervises = await supervisionOf(
    database,
    doers.map((one) => one?.person?.id),
    accounts,
  );
  /** Who did a thing, as the member is told it, after the words that lead to it; nothing where nobody did. */
  const by = (member: MemberToTell, one: Doer | undefined = doer, lead = " by "): string =>
    one === undefined ? "" : `${lead}${doerTo(one, member.person.id, supervises)}`;
  /** That an account was given the task and by whom, where somebody gave it. */
  const givenTo = (member: MemberToTell): string | undefined => {
    const one = given.get(member.person.id);
    return one?.gave === true ? `given to you${by(member, one.doer)}` : undefined;
  };
  // A task sent back is said as it stands, which is what its workers will find.
  const stands =
    task.state === "ready"
      ? "ready again"
      : task.state === "in_progress"
        ? "at work again"
        : `${task.state} now`;
  /** What came of a task that is out of review, and by whom. */
  const outcome = (member: MemberToTell): string =>
    to === "done"
      ? `passed review${by(member)}, and is done`
      : back
        ? `came back from review${by(member)}, and is ${stands}`
        : `came out of review${by(member)}, and is ${to ?? "elsewhere"} now`;
  /** That the run whose end put the task up ended, and whose words follow. */
  const endedWith = (member: MemberToTell, ended: NonNullable<typeof closing>): string =>
    `Its run ${RUN_ENDED[ended.status] ?? "ended"}, and ended with these words${ended.by?.person?.id === member.person.id ? " of yours" : by(member, ended.by, " of ")}`;
  const review = (member: MemberToTell): string => {
    if (!out) {
      const asked = `${named} is up for review, and its verdict is yours`;
      return closing !== undefined
        ? wordsWake(
            `${asked}. ${endedWith(member, closing)}`,
            closing.words,
            () => `The task, with its runs and what was handed in: ${read}`,
          )
        : `${asked}. Read it: ${read}`;
    }
    return verdict !== undefined
      ? wordsWake(
          `${named} ${outcome(member)}. ${back ? "What is wanted" : "What was said"}`,
          verdict,
          (cut) => `The task${cut ? ", with those words whole" : ""}: ${read}`,
        )
      : `${named} ${outcome(member)}. Read it: ${read}`;
  };
  /**
   * What whoever follows the task on purpose is told of its end (ADR-0234): what came of it,
   * with the words it came with, as its judge or its workers are told them (ADR-0215).
   */
  const followedEnd = (member: MemberToTell): string => {
    const of = `${named}, which you follow,`;
    if (to === "in_review" && closing !== undefined) {
      return wordsWake(
        `${of} is up for review. ${endedWith(member, closing)}`,
        closing.words,
        () => `The task, with its runs and what was handed in: ${read}`,
      );
    }
    const came =
      to === "in_review"
        ? "is up for review"
        : to === "done"
          ? out
            ? `passed review${by(member)}, and is done`
            : "is done"
          : out
            ? `came out of review${by(member)}, and is dropped`
            : "was dropped";
    return verdict !== undefined
      ? wordsWake(
          `${of} ${came}. What was said`,
          verdict,
          (cut) => `The task${cut ? ", with those words whole" : ""}: ${read}`,
        )
      : `${of} ${came}. Read it: ${read}`;
  };
  const words = (kind: NotificationKind, followed: boolean, member: MemberToTell): string => {
    switch (kind) {
      case "ready": {
        const one = givenTo(member);
        return `${named} is ready, and ${one === undefined ? "you are at work on it" : `was ${one}`}. Read it: ${read}`;
      }
      case "review":
        return review(member);
      case "assigned":
        return `${named} was ${givenTo(member) ?? "given to you"}. Read it: ${read}`;
      case "mentioned":
        // Named in the words of a verdict: what came of the task with them, to whom the review
        // is not told.
        return verdict !== undefined
          ? wordsWake(
              `${named} ${outcome(member)}. What was said names you`,
              verdict,
              (cut) => `The task${cut ? ", with those words whole" : ""}: ${read}`,
              answer,
            )
          : comment !== undefined
            ? commentWake(named, by(member, doer, ""), read, comment, answer)
            : `${commentOn(named, by(member, doer, ""), true)}. Read it: ${read}`;
      case "commented":
        return comment !== undefined
          ? commentWake(named, by(member, doer, ""), read, comment)
          : `${commentOn(named, by(member, doer, ""), false)}. Read it: ${read}`;
      case "moved":
        return followed && ends
          ? followedEnd(member)
          : `${named} went from ${from ?? "one state"} to ${to ?? "another"}. Read it: ${read}`;
      case "archived":
        return `${named} was put away. Read it: ${read}`;
      default:
        return `${named} was changed${changed}${by(member)}. Read it: ${read}`;
    }
  };
  return tellingsOf(event, members, concerned, follows, {
    key: `${task.project}#${task.number}`,
    words,
    doers,
    // A task given is news, but where it is also the member's to begin now; and one that came
    // out of review is news but to whoever is at work on it where work came back with it: an
    // owner who neither judges it nor works on it reads a return with what wakes them next.
    // The end of the work wakes whoever follows the task on purpose (ADR-0234), and words that
    // name the member wake it whatever it is told of them (ADR-0338).
    waits: (kind, member, followed) =>
      notificationWaits(kind, {
        toBegin: begins && workers.includes(member.person.id),
        asksNothing: out && !(atWork && workers.includes(member.person.id)),
        ends: ends && followed,
        named: mentioned.includes(member.person.id),
      }),
    projectId: task.projectId,
    taskId: task.id,
  });
}

const HOUR_MS = 3_600_000;

/**
 * What the end of a run the console ended for silence tells (ADR-0299): the member whose run it
 * was, and nobody else, that it is over, why, and how its task stands, which is what they will
 * find. They hold no run on the task any more, and nothing else says so before a command of
 * theirs is refused on it. Told as work that is theirs to begin (`ready`), which an agent
 * account is told of where it chose nothing and a person where they turned it on, and as news
 * that begins no turn (ADR-0214), read with what wakes the account next: a turn begun for it
 * would take the task, fall silent and be begun again every twelve hours, with nobody looking
 * (ADR-0114). The feed holds one end of a run, so it is said once.
 */
async function unheardTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  if (
    event.data.reason !== "unheard" ||
    event.actor !== undefined ||
    event.runId === undefined ||
    event.taskId === undefined
  ) {
    return [];
  }
  const [ended] = await drizzleOf(database)
    .select({
      personId: runs.personId,
      lastHeardAt: runs.lastHeardAt,
      endedAt: runs.endedAt,
      taskId: tasks.id,
      number: tasks.number,
      state: tasks.state,
      projectId: tasks.projectId,
      project: projects.key,
    })
    .from(runs)
    .innerJoin(tasks, eq(tasks.id, runs.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(runs.id, event.runId),
        eq(runs.workspaceId, event.workspaceId),
        eq(tasks.id, event.taskId),
        isNull(tasks.archivedAt),
      ),
    )
    .limit(1);
  if (ended === undefined) {
    return [];
  }
  const concerned = new Concerned();
  concerned.add([ended.personId], "ready");
  const members = await membersToTell(
    database,
    event.workspaceId,
    concerned.ids(),
    ended.projectId,
  );
  // For how long it was not heard from, in whole hours: from its last word to its end.
  const hours = Math.max(
    1,
    Math.floor(
      ((ended.endedAt ?? event.createdAt).getTime() - ended.lastHeardAt.getTime()) / HOUR_MS,
    ),
  );
  // The task as it stands, and what there is to do about it: one that is ready is taken again.
  const stands =
    ended.state === "ready"
      ? "ready again"
      : ended.state === "in_progress"
        ? "at work still"
        : `${ended.state} now`;
  const next =
    ended.state === "ready"
      ? `When you go on with it, take it again: console take ${ended.number} --project ${ended.project}`
      : `Read it: console task ${ended.number} --project ${ended.project}`;
  const text = `The console ended your run on #${ended.number} in ${ended.project}, which it had not heard from for ${hours === 1 ? "an hour" : `${hours} hours`}. What it reported and handed in is kept, and the task is ${stands}. ${next}`;
  return tellingsOf(event, members, concerned, await followsOfTask(database, ended.taskId), {
    key: `${ended.project}#${ended.number}`,
    words: () => text,
    waits: (kind) => notificationWaits(kind, { asksNothing: true }),
    projectId: ended.projectId,
    taskId: ended.taskId,
  });
}

/** Those of some members a decision still reaches (ADR-0068, ADR-0077): a telling says its question, and its answer. */
async function reachedBy(
  database: Database,
  decisionId: string,
  members: readonly MemberToTell[],
  reaches: (person: PersonRecord) => SQL = decisionReachableBy,
): Promise<MemberToTell[]> {
  const reached: MemberToTell[] = [];
  for (const member of members) {
    const [found] = await drizzleOf(database)
      .select({ id: decisions.id })
      .from(decisions)
      .where(and(eq(decisions.id, decisionId), reaches(member.person)))
      .limit(1);
    if (found !== undefined) {
      reached.push(member);
    }
  }
  return reached;
}

/** What a decision's event tells: whom it is addressed to when raised, whoever is named anew when it is addressed anew (ADR-0096), whoever raised it when answered, and whose answer it was where the account that asked wrote it down (ADR-0374). */
async function decisionTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  if (event.decisionId === undefined) {
    return [];
  }
  const [decision] = await drizzleOf(database)
    .select({
      id: decisions.id,
      question: decisions.question,
      raisedById: decisions.raisedById,
      deciderIds: decisions.deciderIds,
      projectId: decisions.projectId,
      cost: decisions.cost,
    })
    .from(decisions)
    .where(and(eq(decisions.id, event.decisionId), eq(decisions.workspaceId, event.workspaceId)))
    .limit(1);
  if (decision === undefined) {
    return [];
  }
  const concerned = new Concerned();
  let nobodyElse = false;
  // Whose answer it was by the word of the agent account that asked, which the console cannot
  // check: they are told, wherever the decision is and whatever project they turned off, since
  // it stands in their name.
  const said = event.kind === "decision.answered" ? event.data.personId : undefined;
  if (event.kind === "decision.answered") {
    concerned.add([decision.raisedById], "answered");
    concerned.add(said === undefined ? [] : [said], "agent");
  } else {
    // Raised: whom it is for. Addressed anew: those the change named and nobody it was for
    // already, and only where they are still among those it is for.
    const asked =
      event.kind === "decision.raised"
        ? decision.deciderIds
        : (event.data.decidersAdded ?? []).filter((id) => decision.deciderIds.includes(id));
    concerned.add(asked, "decision");
    // What an agent account asks of its own manager is news of that account too (ADR-0158):
    // a manager who is told of their agent accounts and of no decision learns of it under
    // that kind, since it is how the account tells them of what it will not do by itself. A
    // project they turned off tells them nothing of it, as it tells them nothing else.
    const [raiser] = await drizzleOf(database)
      .select({ kind: people.kind, managerId: people.managerId })
      .from(people)
      .where(eq(people.id, decision.raisedById))
      .limit(1);
    if (raiser?.kind === "agent" && raiser.managerId !== null) {
      // One it raised for itself alone waits for whom nobody attends: its manager is the one
      // there is to answer it.
      nobodyElse = asked.length > 0 && asked.every((id) => id === decision.raisedById);
      concerned.add(
        nobodyElse ? [raiser.managerId] : asked.filter((id) => id === raiser.managerId),
        "agent",
      );
    }
  }
  const read = `console decision ${decision.id}`;
  const members = await reachedBy(
    database,
    decision.id,
    await membersToTell(database, event.workspaceId, concerned.ids()),
    nobodyElse ? decisionToldAbove : decisionReachableBy,
  );
  const doer = doerOf(event);
  const supervises = await supervisionOf(
    database,
    [doer?.person?.id],
    members.flatMap(({ person }) => (person.kind === "agent" ? [person.id] : [])),
  );
  // A decision is named by its id and its question is said by none of its wakes (ADR-0272):
  // whoever is asked reads it to answer, its question with it, and whoever raised it wrote it.
  // What happened to one raised is its answer, carried apart as its writer's words (ADR-0260),
  // and with whose it is: whoever may work in the project answers (ADR-0042), a supervisor of the
  // account that asked or not.
  return tellingsOf(event, members, concerned, new Map(), {
    key: `decision:${decision.id}`,
    doers: [doer],
    words: (kind, _followed, member) => {
      if (kind === "answered") {
        const who =
          doer === undefined
            ? undefined
            : doerTo(doer, member.person.id, supervises, decision.cost !== null);
        return (event.data.option ?? "").trim() !== ""
          ? carrying(
              [
                [
                  `The answer to a decision you raised, in ${who === undefined ? "its writer's words" : `the words of ${who}`}:`,
                  event.data.option ?? "",
                ],
              ],
              `That decision is answered. Read it: ${read}`,
            )
          : `The decision you raised is answered${who === undefined ? "" : ` by ${who}`}. Read it: ${read}`;
      }
      if (said !== undefined && doer?.person !== undefined) {
        return `${known(doer.person)} wrote down an answer of yours to what it asked for a cost. If you gave none, tell ${known(doer.person)} and whoever is above you. Read it: ${read}`;
      }
      return `A decision waits for you. Read it and answer: ${read}`;
    },
    waits: (kind) => notificationWaits(kind, { asksNothing: said !== undefined }),
    projectId: said === undefined ? decision.projectId : undefined,
    decisionId: decision.id,
  });
}

/**
 * What an agent account's standing tells: whom it reports to, when it stops, is refused, fails
 * or is not heard from, and when it runs again after.
 */
async function agentTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const { login, state, was } = event.data;
  if (
    login === undefined ||
    state === undefined ||
    (state === "running" && (was ?? null) === null)
  ) {
    return [];
  }
  const [account] = await drizzleOf(database)
    .select({ id: people.id, handle: people.handle, managerId: people.managerId })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, event.workspaceId),
        // By the account's id, which a line says since ADR-0352; one of before says its login.
        event.data.personId === undefined
          ? eq(people.login, login)
          : eq(people.id, event.data.personId),
        eq(people.kind, "agent"),
        isNull(people.erasedAt),
      ),
    )
    .limit(1);
  if (account === undefined || account.managerId === null) {
    return [];
  }
  const concerned = new Concerned();
  concerned.add([account.managerId], "agent");
  const about = calledInWords({ ...account, login });
  const called = `@${about.as}`;
  // A usage limit says in its own words which window it stands in and until when, where the
  // console knows (ADR-0232): a manager who reads the week where a few hours stand plans again.
  const limited = state === "failed" && event.data.detail === "usage_limit";
  const { window } = event.data;
  const limitOf = (inWindow: string | undefined): string =>
    [
      "stopped at its product's usage limit",
      ...(inWindow === undefined ? [] : [inWindow]),
      ...(event.data.until === undefined ? [] : [`until ${event.data.until}`]),
    ].join(", ");
  // Why it stands so is one of the words the console keeps for it, which a heartbeat is held to
  // where it is taken in: anything else is no word of the console's, and no sentence says it.
  const reason = (AGENT_STATE_REASONS as readonly string[]).includes(event.data.detail ?? "")
    ? event.data.detail
    : undefined;
  // Its work was cut each time its runner brought it back (ADR-0321): what that means and what
  // its manager can do about it stand in no word of the list.
  const cut = state === "failed" && reason === "cut_again";
  // One that its runner goes on with by itself is running and does nothing until then.
  const waiting = state === "running" && reason === "was_cut";
  const detail = limited || cut || waiting || reason === undefined ? "" : ` (${reason})`;
  const sentence = (inWindow: string | undefined): string => {
    const stands = waiting
      ? `waits: its work was cut, and its runner goes on with it by itself${event.data.until === undefined ? "" : ` at ${event.data.until}`}`
      : state === "running"
        ? "runs again"
        : state === "unheard"
          ? "is not heard from"
          : state === "refused"
            ? "was refused"
            : limited
              ? `${limitOf(inWindow)}; its runner brings it back by itself`
              : cut
                ? "was cut in the middle of its work each time its runner brought it back, by the end of its machine, its runner or its product. Its runner no longer brings it back by itself, and tries a message of yours at once"
                : state;
    return `The agent account ${called}, which reports to you, ${stands}${detail}. See how it stands: console agent ${about.as}`;
  };
  const members = await membersToTell(database, event.workspaceId, concerned.ids());
  // The window is the runner's word, by the name its product gave it: carried apart, and the
  // console's sentence says "that window" (ADR-0260, ADR-0272).
  return tellingsOf(event, members, concerned, new Map(), {
    key: `agent:${about.as}`,
    words: () =>
      !limited || window === undefined
        ? sentence(undefined)
        : carrying(
            [["The window of a usage limit, in its runner's words:", window]],
            sentence("in that window"),
          ),
    // What the account gets over by itself asks nothing of its manager: it runs again, or
    // it stopped at its product's limit, which its runner waits out (ADR-0150).
    waits: (kind) =>
      notificationWaits(kind, {
        asksNothing:
          state === "running" || (state === "failed" && event.data.detail === "usage_limit"),
      }),
    about,
  });
}

/**
 * Whom an agent account reports to is told that its product's sign-in ends within days
 * (ADR-0261): the account was woken to renew it and does what it can itself, and a person may
 * have to take a step of it, so it does not wait as what asks nothing does.
 */
async function signInTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const { login, until } = event.data;
  if (login === undefined || until === undefined) {
    return [];
  }
  const [account] = await drizzleOf(database)
    .select({ id: people.id, handle: people.handle, managerId: people.managerId })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, event.workspaceId),
        // By the account's id, which a line says since ADR-0352; one of before says its login.
        event.data.personId === undefined
          ? eq(people.login, login)
          : eq(people.id, event.data.personId),
        eq(people.kind, "agent"),
        isNull(people.erasedAt),
      ),
    )
    .limit(1);
  if (account === undefined) {
    return [];
  }
  // At the console it is a sign-in of their own that somebody linked (ADR-0389): they are told of
  // it, whoever the account reports to, since nobody else can link it again as theirs.
  const { detail } = event.data;
  const linked = detail === "linked" || detail === "ended";
  const told = linked
    ? await linkerOf(database, account.id, event.data.name ?? "")
    : account.managerId;
  if (told === undefined || told === null) {
    return [];
  }
  const concerned = new Concerned();
  concerned.add([told], "agent");
  const about = calledInWords({ ...account, login });
  const called = `@${about.as}`;
  const by = detail === "secret" ? "by the day its secret carries" : "as its product says";
  const said =
    detail === "ended"
      ? `The sign-in you linked for the agent account ${called} has ended: what comes for it waits in order until one is linked again, on the account's page, under Settings.`
      : detail === "linked"
        ? `The sign-in you linked for the agent account ${called} ends ${until}. Link it again before then, on the account's page, under Settings, and it works on without a pause.`
        : `The agent account ${called}, which reports to you, is signed in to its product until ${until} (${by}). It was woken to renew it, and asks you only for a step a person must take. See how it stands: console agent ${about.as}`;
  return tellingsOf(
    event,
    await membersToTell(database, event.workspaceId, concerned.ids()),
    concerned,
    new Map(),
    {
      key: `sign-in:${about.as}`,
      words: () => said,
      about,
    },
  );
}

/**
 * Whoever asked an account to move is told where it needs a hand, where it is ready and its place
 * is not, and that it moved (ADR-0392): they pressed once and went on with something else.
 */
async function moveTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const { login, personId, detail, name } = event.data;
  if (login === undefined || personId === undefined) {
    return [];
  }
  const about = calledInWords({ id: personId, login, handle: event.data.handle });
  const there = name === "machine" ? "a machine" : "its product's cloud";
  const how = `console agent move ${about.as}`;
  const said = new Map([
    ["help", `needs a hand before it moves to ${there}. What with: ${how}`],
    [
      "place",
      `is ready to move to ${there}, and something it needs there is missing. What: ${how}`,
    ],
    ["moved", `works ${name === "machine" ? "on" : "in"} ${there} now.`],
  ]).get(detail ?? "");
  const asker = said === undefined ? undefined : await moveAskerOf(database, personId);
  if (said === undefined || asker === undefined) {
    return [];
  }
  const concerned = new Concerned();
  concerned.add([asker], "agent");
  return tellingsOf(
    event,
    await membersToTell(database, event.workspaceId, concerned.ids()),
    concerned,
    new Map(),
    {
      key: `move:${about.as}`,
      words: () => `The agent account @${about.as} ${said}`,
      waits: (kind) => notificationWaits(kind, { asksNothing: detail === "moved" }),
      about,
    },
  );
}

/**
 * What the bounds of a workspace are called where the console tells of one in its own words, and
 * what makes room again where one is full.
 */
const BOUND_SAID: Readonly<Record<string, { readonly what: string; readonly room: string }>> = {
  projects: {
    what: "projects",
    room: "only whoever runs the console can make room, by a wider bound: no project can be deleted, and those put away are counted",
  },
  people: { what: "people", room: "one more is let in once another is deactivated" },
  agentAccounts: { what: "agent accounts", room: "one more is made once another is deactivated" },
  storedBytes: {
    what: "bytes of files",
    room: "only whoever runs the console can make room, by a wider bound: the files of a project cannot be deleted",
  },
  plugins: { what: "plugins on", room: "one more is turned on once another is turned off" },
};

/** That a bound came near, and what makes room where it is full, as an administrator is told. */
export function boundSaid(bound: string): string {
  const said = Object.hasOwn(BOUND_SAID, bound) ? BOUND_SAID[bound] : undefined;
  const full = said === undefined ? "" : ` Where it is full, ${said.room}.`;
  return `The workspace holds four fifths or more of the ${said?.what ?? "things"} it may.${full} What it holds is on the workspace's settings.`;
}

/**
 * What a bound come near tells (ADR-0365): the administrators who are in, an agent account
 * among them, once a crossing, that the workspace holds four fifths or more of what it may of
 * one thing. It is news: where the thing is full the refusal says so to whoever adds.
 */
async function boundTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const { bound } = event.data;
  if (bound === undefined) {
    return [];
  }
  const administrators = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, event.workspaceId),
        eq(people.role, "admin"),
        eq(people.status, "active"),
      ),
    );
  const concerned = new Concerned();
  concerned.add(
    administrators.map((one) => one.id),
    "workspace",
  );
  const text = boundSaid(bound);
  return tellingsOf(
    event,
    await membersToTell(database, event.workspaceId, concerned.ids()),
    concerned,
    new Map(),
    {
      key: `bound:${bound}`,
      words: () => text,
      // News: nothing an agent account that administers must do the moment it happens.
      waits: (kind) => notificationWaits(kind, { asksNothing: true }),
    },
  );
}

/**
 * What a reading of who is in tells (ADR-0242, ADR-0243): the administrators who are in, an
 * agent account among them, that a directory was not read for hours, that the grant of the
 * Workspace's directory was taken back, that the Workspace's directory is not connected or was
 * let go of, and that a directory they were told of is read again. Connecting it tells nobody:
 * the administrator who did it knows, and the settings say so to the others.
 */
async function directoryTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const { host, directory, detail } = event.data;
  if (host === undefined || directory === undefined || directory === "connected") {
    return [];
  }
  const administrators = await drizzleOf(database)
    .select({ id: people.id })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, event.workspaceId),
        eq(people.role, "admin"),
        eq(people.status, "active"),
      ),
    );
  const concerned = new Concerned();
  concerned.add(
    administrators.map((one) => one.id),
    "workspace",
  );
  const which =
    host === "google" ? "The Google Workspace directory" : "The organization at the git host";
  // Why a reading failed is one of the words the console keeps for it, and nothing else is said.
  const why = isDirectoryFailure(detail) ? ` (${detail})` : "";
  const text =
    directory === "read"
      ? `${which} is read again: who is in is checked again.`
      : directory === "unconnected"
        ? event.actor === undefined
          ? "The Google Workspace directory is not connected: the console does not see who leaves the Workspace or is suspended there. An administrator connects it on the workspace's settings."
          : "An administrator disconnected the Google Workspace directory: the console no longer sees who leaves the Workspace. Connect it again on the workspace's settings."
        : detail === "revoked"
          ? "The grant to read the Google Workspace directory was taken back at Google: connect it again on the workspace's settings."
          : `${which} has not been read for hours${why}: who leaves is not seen until it is. See the workspace's settings.`;
  return tellingsOf(
    event,
    await membersToTell(database, event.workspaceId, concerned.ids()),
    concerned,
    new Map(),
    {
      key: `directory:${host}`,
      words: () => text,
      waits: (kind) => notificationWaits(kind, { asksNothing: directory === "read" }),
    },
  );
}

/**
 * What a plugin's notice tells (ADR-0337): whoever this event told, for whom it stands still;
 * whoever it is over for since is told nothing, and was told nothing (`forgetTelling`). An
 * agent account reads the command it is seen to with, and what it says from the plugin, whose
 * words are in none of the console's; one that has no command is only read, and wakes nobody.
 */
async function noticeTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const ref = noticeToldOf(event);
  if (ref === undefined) {
    return [];
  }
  const { plugin, notice } = ref;
  const command = event.data.notice?.command;
  const concerned = new Concerned();
  const { still, over } = await toldBy(database, ref, event, new Date());
  await forgetTelling(database, ref, event, over);
  concerned.add(still, "plugin");
  return tellingsOf(
    event,
    await membersToTell(database, event.workspaceId, concerned.ids()),
    concerned,
    new Map(),
    {
      key: `notice:${plugin}/${notice}`,
      words: () =>
        command === undefined
          ? `The plugin ${plugin} has something to say to you. Read it: console plugin ${plugin}`
          : `The plugin ${plugin} has something for you to see to, with the command below; \`console plugin ${plugin}\` says what: console plugin ${plugin} ${command}`,
      waits: (kind) => notificationWaits(kind, { asksNothing: command === undefined }),
    },
  );
}

/**
 * What being put in a project tells (ADR-0348): the one member who was, while they may work in
 * it still, that there is a project of theirs to look at; whoever put themselves in is told
 * nothing. It asks nothing of them, so it waits for an agent account's next turn (ADR-0214).
 */
async function memberTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const { memberId, key, role } = event.data;
  if (memberId === undefined || key === undefined || event.projectId === undefined) {
    return [];
  }
  const concerned = new Concerned();
  concerned.add([memberId], "added");
  return tellingsOf(
    event,
    await membersToTell(database, event.workspaceId, concerned.ids(), event.projectId),
    concerned,
    new Map(),
    {
      key: `project:${key}`,
      words: () =>
        `You were put in the project ${key}, as ${role === "owner" ? "an owner" : "a member"} of it. Read what it is for: console project ${key}`,
      projectId: event.projectId,
    },
  );
}

/**
 * What the round of a person who keeps the skills tells (ADR-0178): them, and nobody else, that
 * notes wait. Whoever keeps the skills as the feed is read: the event names nobody, since every
 * member reads it. An agent account's round is a wake of the schedule's, and writes no event.
 */
async function roundTellings(database: Database, event: EventRecord): Promise<BoardTelling[]> {
  const [workspace] = await drizzleOf(database)
    .select({ keeperId: workspaces.packKeeperId })
    .from(workspaces)
    .where(eq(workspaces.id, event.workspaceId))
    .limit(1);
  const concerned = new Concerned();
  concerned.add([workspace?.keeperId ?? undefined], "skills");
  return tellingsOf(
    event,
    await membersToTell(database, event.workspaceId, concerned.ids()),
    concerned,
    new Map(),
    {
      key: "pack-notes",
      words: () =>
        "Notes on the organization's skills, which you keep, wait: console skills --notes",
    },
  );
}

/** Whether the project an event happened in is in use still (ADR-0193); an event of no project is of none archived. */
async function inProjectInUse(database: Database, event: EventRecord): Promise<boolean> {
  if (event.projectId === undefined) {
    return true;
  }
  const [project] = await drizzleOf(database)
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, event.projectId), projectInUse()))
    .limit(1);
  return project !== undefined;
}

/**
 * Whom an event of the feed is told to, each under the kind that says why. `today` is the day
 * in the workspace's time zone: a task due later than it is ready to begin for nobody. What
 * happened in a project that is archived by the time the feed is read is told to nobody
 * (ADR-0193): no notification, and so no wake of an agent account. `begun` is whom the pass
 * the event is read in told already that a task is theirs to begin or was given to them, by
 * `begunKey`: nobody where left out.
 */
export async function boardTellingsOf(
  database: Database,
  event: EventRecord,
  today: string,
  begun: ReadonlySet<string> = new Set(),
): Promise<BoardTelling[]> {
  if (!(await inProjectInUse(database, event))) {
    return [];
  }
  switch (event.kind) {
    case "task.created":
    case "task.moved":
    case "task.updated":
    case "task.commented":
    case "task.archived":
      return taskTellings(database, event, today, begun);
    case "run.ended":
      return unheardTellings(database, event);
    case "decision.raised":
    case "decision.addressed":
    case "decision.answered":
      return decisionTellings(database, event);
    case "agent.state_changed":
      return agentTellings(database, event);
    case "agent.sign_in_ending":
      return signInTellings(database, event);
    case "agent.move_changed":
      return moveTellings(database, event);
    case "workspace.directory_changed":
      return directoryTellings(database, event);
    case "workspace.bound_near":
      return boundTellings(database, event);
    case "workspace.notes_waiting":
      return roundTellings(database, event);
    case "plugin.notified":
      return noticeTellings(database, event);
    case "project.member_added":
      return memberTellings(database, event);
    default:
      return [];
  }
}

/** Every agent account of the workspace that is in, and was there when the thing happened. */
async function everyAgent(
  database: Database,
  workspaceId: string,
  since: Date,
): Promise<PersonRecord[]> {
  const rows = await drizzleOf(database)
    .select(personColumns(people))
    .from(people)
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.kind, "agent"),
        eq(people.status, "active"),
        lte(people.createdAt, since),
      ),
    );
  return rows.map(toPerson);
}

/**
 * The wakes the console raises of its own accord for an event, each for one agent account: its
 * housekeeping, which is no notification and which no setting turns off.
 */
export async function boardWakesOf(database: Database, event: EventRecord): Promise<BoardWake[]> {
  if (event.kind !== "workspace.updated") {
    return [];
  }
  // The names an agent is called by elsewhere are put together from these (ADR-0089).
  const fields = event.data.fields ?? [];
  // A service is said by its role, `services.git`: any of them is a change of the services.
  if (
    !fields.some((field) => field === "handle" || field === "domain" || /^services\b/.test(field))
  ) {
    return [];
  }
  return (await everyAgent(database, event.workspaceId, event.createdAt)).map((account) => ({
    account,
    source: "console",
    key: "services",
    text: "The services your workspace names for its agents changed. Run this in your desk, and put your AGENTS.md right where it says otherwise: console agent setup --refresh",
  }));
}

/** An agent account whose runner was heard from, with the hours it keeps and what it was briefed of last. */
export interface BriefedAccount {
  readonly account: PersonRecord;
  readonly dayStart: string | undefined;
  readonly dayEnd: string | undefined;
  readonly briefedOn: string | undefined;
  readonly wrappedOn: string | undefined;
}

/**
 * The agent accounts a briefing is for (ADR-0085): those that are in, and whose runner
 * was ever heard from. An account no machine was set up for is briefed of nothing.
 */
export async function accountsToBrief(
  database: Database,
  workspaceId: string,
): Promise<BriefedAccount[]> {
  const rows = await drizzleOf(database)
    .select({
      account: personColumns(people),
      dayStart: agentRunners.dayStart,
      dayEnd: agentRunners.dayEnd,
      briefedOn: agentRunners.briefedOn,
      wrappedOn: agentRunners.wrappedOn,
    })
    .from(agentRunners)
    .innerJoin(people, eq(people.id, agentRunners.personId))
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.kind, "agent"),
        eq(people.status, "active"),
        isNotNull(agentRunners.heardAt),
      ),
    );
  return rows.map((row) => ({
    account: toPerson(row.account),
    dayStart: row.dayStart ?? undefined,
    dayEnd: row.dayEnd ?? undefined,
    briefedOn: row.briefedOn ?? undefined,
    wrappedOn: row.wrappedOn ?? undefined,
  }));
}

/** Notes the day an account was sent its day's briefing, or its wrap. */
export async function noteBriefed(
  database: Database,
  personId: string,
  noted: { readonly briefedOn?: string | undefined; readonly wrappedOn?: string | undefined },
): Promise<void> {
  await drizzleOf(database)
    .update(agentRunners)
    .set({
      ...(noted.briefedOn === undefined ? {} : { briefedOn: noted.briefedOn }),
      ...(noted.wrappedOn === undefined ? {} : { wrappedOn: noted.wrappedOn }),
    })
    .where(eq(agentRunners.personId, personId));
}

/** How many open tasks and waiting decisions a briefing reads at most: it names a few and counts the rest. */
const BRIEFING_LIMIT = 200;

/** What a briefing is made from: the open tasks the account is at work on, as it may see them, how many decisions wait for it and how many tasks are up for its verdict (ADR-0215). */
export async function plateOf(
  database: Database,
  workspaceId: string,
  account: PersonRecord,
): Promise<{
  readonly tasks: {
    readonly project: string;
    readonly number: number;
    readonly title: string;
    readonly state: string;
    readonly dueOn: string | undefined;
  }[];
  readonly decisions: number;
  readonly reviews: number;
}> {
  // All leave out what is in an archived project (ADR-0193): a briefing names work to do.
  const [open, waiting, reviews, keys] = await Promise.all([
    listTasksOf(database, workspaceId, account, account, BRIEFING_LIMIT),
    listWaitingDecisionsFor(database, workspaceId, account, BRIEFING_LIMIT),
    listReviewsFor(database, workspaceId, account, account, BRIEFING_LIMIT),
    drizzleOf(database)
      .select({ id: projects.id, key: projects.key })
      .from(projects)
      .where(eq(projects.workspaceId, workspaceId)),
  ]);
  const keyOf = new Map(keys.map((project) => [project.id, project.key]));
  return {
    tasks: open.map((task) => ({
      project: keyOf.get(task.projectId) ?? "?",
      number: task.number,
      title: task.title,
      state: task.state,
      dueOn: task.dueOn,
    })),
    decisions: waiting.length,
    reviews: reviews.length,
  };
}

/** The secrets of the workspace's agent accounts whose day comes on or before `by`, and which their account was not told of yet. */
export async function secretsEnding(
  database: Database,
  workspaceId: string,
  by: string,
): Promise<
  { readonly account: PersonRecord; readonly name: string; readonly expiresOn: string }[]
> {
  const rows = await drizzleOf(database)
    .select({
      account: personColumns(people),
      name: agentSecrets.name,
      expiresOn: agentSecrets.expiresOn,
    })
    .from(agentSecrets)
    .innerJoin(people, eq(people.id, agentSecrets.personId))
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.kind, "agent"),
        eq(people.status, "active"),
        isNotNull(agentSecrets.expiresOn),
        lte(agentSecrets.expiresOn, by),
        isNull(agentSecrets.warnedOn),
      ),
    );
  return rows.flatMap((row) =>
    row.expiresOn === null
      ? []
      : [{ account: toPerson(row.account), name: row.name, expiresOn: row.expiresOn }],
  );
}

/** Notes that an account was told of a secret's day. */
export async function noteSecretWarned(
  database: Database,
  personId: string,
  name: string,
  day: string,
): Promise<void> {
  await drizzleOf(database)
    .update(agentSecrets)
    .set({ warnedOn: day })
    .where(and(eq(agentSecrets.personId, personId), eq(agentSecrets.name, name)));
}

/**
 * Takes the place the wake rules have read the feed to, for one pass, inside `tx`: the row is
 * the pass's lock, so that two processes never read the same events at once. Nothing where
 * another pass holds it. A workspace the rules never read begins at the feed's beginning: the
 * migration that brought the rules set the place of a workspace that had a history to its end.
 */
export async function takeWakeCursor(
  tx: Transaction,
  workspaceId: string,
  now: Date,
): Promise<number | undefined> {
  await tx
    .insert(agentWakeCursors)
    .values({ workspaceId, after: 0, updatedAt: now })
    .onConflictDoNothing();
  const [cursor] = await tx
    .select({ after: agentWakeCursors.after })
    .from(agentWakeCursors)
    .where(eq(agentWakeCursors.workspaceId, workspaceId))
    .for("update", { skipLocked: true });
  return cursor?.after;
}

/**
 * How far the board's pass has read the feed, without taking the place: every event up to it
 * has been told to whom it concerns. Nothing read yet is the beginning.
 */
export async function wakeCursorOf(database: Database, workspaceId: string): Promise<number> {
  const [cursor] = await drizzleOf(database)
    .select({ after: agentWakeCursors.after })
    .from(agentWakeCursors)
    .where(eq(agentWakeCursors.workspaceId, workspaceId))
    .limit(1);
  return cursor?.after ?? 0;
}

/** Moves the place on, inside the pass that took it. */
export async function moveWakeCursor(
  tx: Transaction,
  workspaceId: string,
  after: number,
  now: Date,
): Promise<void> {
  await tx
    .update(agentWakeCursors)
    .set({ after, updatedAt: now })
    .where(eq(agentWakeCursors.workspaceId, workspaceId));
}
