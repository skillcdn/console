import { shownAgent } from "../agent-name.js";
import type {
  RestAnswerInput,
  RestCategory,
  RestComment,
  RestDecision,
  RestDecisionInput,
  RestDecisionPatch,
  RestEvent,
  RestGoal,
  RestPerson,
  RestRun,
  RestTask,
  RestTaskPatch,
  RestVerdictInput,
  TaskState,
} from "../api.js";
import { dateOf, formatDay } from "../dates.js";
import { useLanguage, useWords } from "../i18n/index.js";
import type { TaskFormKind } from "../router.js";
import { TASK_STATES } from "../vocabulary.js";
import { type CommentDraft, TaskThread } from "./comments.js";
import { DecisionForm } from "./decision-form.js";
import type { DecisionAddressing } from "./decision-list.js";
import { EventFeed } from "./event-feed.js";
import { Markdown } from "./markdown.js";
import { TaskBell, type TaskBellProps } from "./notifications.js";
import { type GoalSearch, TaskForm, type TaskSearch } from "./task-form.js";
import {
  Badge,
  Button,
  CategoryBadge,
  DueBadge,
  PersonChip,
  PriorityBadge,
  StateBadge,
  Time,
} from "./ui.js";
import { VerdictForm } from "./verdict.js";

// One task: what it is, who it is on, what it links to, the discussion on it, which is what was
// said about it with the agents at work on it and the decisions about it in the order they
// came (ADR-0024), the tasks that are part of it, everything that happened to it, and the ways
// to change it. Takes its data as props and nothing from the network; which of its forms is
// open is told by the page, since each form has an address of its own (ADR-0010). A task that
// is up for review has its verdict after the discussion, where the page says the reader may give
// it (ADR-0219): the page, by what the console's policy says, never this view. The facts
// beside the text say only what is set: a plan, a category or a goal the task has none of is
// not a row.

export interface TaskViewProps {
  readonly task: RestTask;
  readonly people: readonly RestPerson[];
  /** Who may be named to judge the task, for the form (ADR-0215); left out, the form offers no reviewer. */
  readonly reviewers?: readonly RestPerson[] | undefined;
  /** The current tasks of the board, for the breakdown and for naming what this one is part of. */
  readonly tasks: readonly RestTask[];
  /** The task this one is part of, when the page has it: one put away is not among `tasks`. Left out, it is looked for among them. */
  readonly parent?: RestTask | undefined;
  /** What words find among the tasks and the open goals of the project, for the form (ADR-0037); left out, the form offers neither. */
  readonly findTasks?: TaskSearch | undefined;
  readonly findGoals?: GoalSearch | undefined;
  readonly decisions: readonly RestDecision[];
  /** The runs of the board, or of this task; the ones on this task are shown. */
  readonly runs?: readonly RestRun[] | undefined;
  /** The comments on the task, oldest first, when the page has read them. */
  readonly comments?: readonly RestComment[] | undefined;
  /** What happened to the task, oldest first, when the page has read it: all of it, or the newest of it. */
  readonly history?: readonly RestEvent[] | undefined;
  /** How many events happened to the task before the `history` given, as the console counts them (ADR-0275); `undefined` where some did and the console counted none. */
  readonly earlierHistory?: number | undefined;
  /** Reads what happened to the task before the `history` given, where there is more, done when the read is; left out, the history given is the whole of it. */
  readonly onEarlierHistory?: (() => Promise<void>) | undefined;
  /** The categories of the workspace, for the form. */
  readonly categories?: readonly RestCategory[] | undefined;
  /** The goals of the project, for the form and for naming the one the task works towards. */
  readonly goals?: readonly RestGoal[] | undefined;
  readonly taskHref: (task: RestTask) => string;
  /** Where a decision is answered, for a run that waits for one. */
  readonly decisionHref?: ((decisionId: string) => string) | undefined;
  /** Where a goal of the roadmap is read. */
  readonly goalHref?: ((goalId: string) => string) | undefined;
  /** Where a file of the project is read, by its id: one a run handed in, or one put in a comment. */
  readonly fileHref?: ((fileId: string) => string) | undefined;
  /** Where a document of the project is read, by its path, for the links in what was written. */
  readonly docHref?: ((path: string) => string) | undefined;
  /** The day to count due days from; the browser's today when left out. */
  readonly today?: string | undefined;
  /** The form open on the page, if one: the task edited, or a decision raised about it. */
  readonly form?: TaskFormKind | undefined;
  /** Where each form is opened; left out, the forms cannot be opened from here. */
  readonly formHref?: ((form: TaskFormKind) => string) | undefined;
  /** Called when a form is cancelled. */
  readonly onCancel?: (() => void) | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  /** Called with what was changed of the task on its form, and with the way to lay the same on it as it was read since (`TaskForm`). */
  readonly onChange: (
    task: RestTask,
    patch: RestTaskPatch,
    laidOn?: (now: RestTask) => RestTaskPatch,
  ) => void;
  /** Called with the state the task is moved to; left out, its state is read here and not changed, as in an archived project. */
  readonly onMove?: ((task: RestTask, state: TaskState) => void) | undefined;
  /** Called with a decision raised about the task, and the files put on it (ADR-0055). */
  readonly onRaiseDecision: (input: RestDecisionInput, files: readonly File[]) => void;
  readonly onAnswer: (decision: RestDecision, input: RestAnswerInput) => void;
  /** Called to grow a decision's record with what followed. */
  readonly onUpdateDecision?:
    | ((decision: RestDecision, patch: RestDecisionPatch) => void)
    | undefined;
  /** How a waiting decision about the task is addressed anew (ADR-0096). */
  readonly addressing?: DecisionAddressing | undefined;
  readonly onAbandonRun?: ((run: RestRun) => void) | undefined;
  /** Called to put a done or dropped task away, and to bring one back (ADR-0029); left out, neither is offered. */
  readonly onArchive?: ((task: RestTask) => void) | undefined;
  readonly onRestore?: ((task: RestTask) => void) | undefined;
  /**
   * Called with a word for the discussion, and the files put in it; what it answers says whether
   * the console took it, and the form keeps what was written where it did not, a failure said
   * at the form. Left out, nothing can be said here, as in an archived project.
   */
  readonly onComment?: ((draft: CommentDraft) => unknown) | undefined;
  /**
   * Who the words of a comment or a verdict may name (ADR-0338): whoever may work in the project,
   * but the reader, whom their own words tell nothing. Offered as an `@` is typed; left out, the
   * forms offer nobody.
   */
  readonly nameable?: readonly RestPerson[] | undefined;
  /** Where an agent account's page is, by its handle, for one a comment names. */
  readonly agentHref?: ((handle: string) => string) | undefined;
  /**
   * Called with the verdict on the task (ADR-0215), where it is up for review: it answers once
   * the console took it and fails with what the console refused, which is said at the verdict
   * with its words kept, and kept still where the task leaves review meanwhile, to be posted
   * through `onComment`. Left out, no verdict is given here: the reader may not change the
   * task's state, or the console has no verdict to take.
   */
  readonly onVerdict?: ((input: RestVerdictInput) => Promise<unknown>) | undefined;
  /**
   * What the reader is told of this task (ADR-0157), and the way to change it: everything, as
   * their settings say, or nothing. Left out, it is not offered: a console that keeps none.
   */
  readonly follow?: TaskBellProps | undefined;
}

export function TaskView(props: TaskViewProps) {
  const words = useWords();
  const { tag } = useLanguage();
  const { task, onComment, onMove } = props;
  const parent =
    props.parent ??
    (task.parentId === null
      ? undefined
      : props.tasks.find((candidate) => candidate.id === task.parentId));
  const subtasks = props.tasks.filter((candidate) => candidate.parentId === task.id);
  const about = props.decisions.filter((decision) => decision.taskId === task.id);
  const runs = (props.runs ?? []).filter((run) => run.taskId === task.id);
  const comments = (props.comments ?? []).filter((comment) => comment.taskId === task.id);
  const goal =
    task.goalId === null
      ? undefined
      : props.goals?.find((candidate) => candidate.id === task.goalId);
  // The year is left out by the same today the due days are counted from.
  const now = props.today === undefined ? undefined : dateOf(props.today);
  const day = (value: string) => formatDay(value, tag, now);

  if (props.form === "edit") {
    return (
      // The task's head as its page has it, and the form in a pane, as a new task's is written.
      <div className="sc-task sc-task-editing">
        <header className="sc-task-header">
          <h1 className="sc-task-title">
            <span className="sc-card-number">#{task.number}</span> {task.title}
          </h1>
        </header>
        <div className="sc-panel sc-panel-form">
          <TaskForm
            people={props.people}
            reviewers={props.reviewers}
            task={task}
            parent={parent}
            findTasks={props.findTasks}
            categories={props.categories}
            goal={goal}
            findGoals={props.findGoals}
            busy={props.busy}
            error={props.error}
            onSubmit={(patch, laidOn) => props.onChange(task, patch, laidOn)}
            onCancel={props.onCancel}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="sc-task">
      <header className="sc-task-header">
        <div className="sc-task-heading">
          {parent !== undefined && (
            <p className="sc-task-parent">
              {words.task.partOf}{" "}
              <a href={props.taskHref(parent)}>
                #{parent.number} {parent.title}
              </a>
            </p>
          )}
          <h1 className="sc-task-title">
            <span className="sc-card-number">#{task.number}</span> {task.title}
          </h1>
          <div className="sc-task-badges">
            <StateBadge state={task.state} />
            {task.archivedAt !== null && <Badge tone="neutral">{words.task.archived}</Badge>}
            {task.category !== null && <CategoryBadge category={task.category} />}
            <PriorityBadge priority={task.priority} />
            {task.dueOn !== null && (
              <DueBadge dueOn={task.dueOn} state={task.state} today={props.today} />
            )}
          </div>
        </div>
        {(props.formHref !== undefined || props.follow !== undefined) && (
          <div className="sc-task-actions">
            {props.follow !== undefined && <TaskBell {...props.follow} />}
            {props.formHref !== undefined && (
              <>
                <a className="sc-button sc-button-secondary" href={props.formHref("edit")}>
                  {words.common.edit}
                </a>
                <a className="sc-button sc-button-secondary" href={props.formHref("ask")}>
                  {words.task.raiseDecision}
                </a>
              </>
            )}
            {props.onArchive !== undefined && task.archivedAt === null && (
              <Button
                variant="secondary"
                disabled={props.busy === true}
                onClick={() => props.onArchive?.(task)}
              >
                {words.task.archive}
              </Button>
            )}
            {props.onRestore !== undefined && task.archivedAt !== null && (
              <Button
                variant="secondary"
                disabled={props.busy === true}
                onClick={() => props.onRestore?.(task)}
              >
                {words.task.restore}
              </Button>
            )}
          </div>
        )}
      </header>
      <div className="sc-task-body">
        <div className="sc-task-main">
          {props.error !== undefined && (
            <p className="sc-form-error" role="alert">
              {props.error}
            </p>
          )}
          {task.body.length > 0 ? (
            <Markdown source={task.body} docHref={props.docHref} />
          ) : (
            <p className="sc-muted">{words.task.nothingMore}</p>
          )}
          {task.links.length > 0 && (
            <section className="sc-task-section" aria-label={words.task.links}>
              <h2 className="sc-section-title">{words.task.links}</h2>
              <ul className="sc-link-list">
                {task.links.map((link) => (
                  <li key={link.url}>
                    <a href={link.url} target="_blank" rel="noopener noreferrer nofollow">
                      {link.label ?? link.url}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {props.form === "ask" && (
            <section className="sc-task-section" aria-label={words.task.raiseDecision}>
              <h2 className="sc-section-title">{words.task.raiseDecision}</h2>
              <DecisionForm
                taskId={task.id}
                busy={props.busy}
                onSubmit={props.onRaiseDecision}
                onCancel={props.onCancel}
              />
            </section>
          )}
          {(runs.length > 0 ||
            about.length > 0 ||
            comments.length > 0 ||
            props.onComment !== undefined) && (
            <section className="sc-task-section" aria-label={words.comments.title}>
              <h2 className="sc-section-title">{words.comments.title}</h2>
              <TaskThread
                task={task}
                comments={comments}
                runs={runs}
                decisions={about}
                fileHref={props.fileHref}
                decisionHref={props.decisionHref}
                docHref={props.docHref}
                onAnswer={props.onAnswer}
                onUpdateDecision={props.onUpdateDecision}
                addressing={props.addressing}
                onAbandonRun={props.onAbandonRun}
                onComment={props.onComment}
                nameable={props.nameable}
                agentHref={props.agentHref}
                busy={props.busy}
                empty={<p className="sc-muted">{words.comments.empty}</p>}
              />
            </section>
          )}
          {props.onVerdict !== undefined && (
            // After the discussion, which is read before a review is given. Keyed by the task, so
            // that words written on one are never offered on the next. Out of review it shows
            // nothing, unless the task left review under words written for it.
            <VerdictForm
              key={task.id}
              inReview={task.state === "in_review"}
              onVerdict={props.onVerdict}
              onComment={
                onComment === undefined ? undefined : (body) => onComment({ body, files: [] })
              }
              people={props.nameable}
              busy={props.busy}
            />
          )}
          {props.history !== undefined && props.history.length > 0 && (
            <section className="sc-task-section" aria-label={words.task.history}>
              <h2 className="sc-section-title">{words.task.history}</h2>
              <EventFeed
                events={props.history}
                earlier={props.earlierHistory}
                onEarlier={props.onEarlierHistory}
              />
            </section>
          )}
          {subtasks.length > 0 && (
            <section className="sc-task-section" aria-label={words.task.subtasks}>
              <h2 className="sc-section-title">{words.task.partOfIt}</h2>
              <ul className="sc-subtasks">
                {subtasks.map((subtask) => (
                  <li key={subtask.id}>
                    <a href={props.taskHref(subtask)}>
                      <span className="sc-card-number">#{subtask.number}</span> {subtask.title}
                    </a>{" "}
                    <StateBadge state={subtask.state} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <aside className="sc-task-aside" aria-label={words.task.facts}>
          <dl className="sc-facts">
            <div>
              <dt>{words.task.state}</dt>
              <dd>
                {onMove === undefined ? (
                  words.vocabulary.state[task.state]
                ) : (
                  <select
                    className="sc-input"
                    aria-label={words.task.state}
                    value={task.state}
                    disabled={props.busy === true}
                    onChange={(event) => onMove(task, event.target.value as TaskState)}
                  >
                    {TASK_STATES.map((state) => (
                      <option key={state} value={state}>
                        {words.vocabulary.state[state]}
                      </option>
                    ))}
                  </select>
                )}
              </dd>
            </div>
            <div>
              <dt>{words.task.form.priority}</dt>
              <dd>{words.vocabulary.priority[task.priority]}</dd>
            </div>
            {task.category !== null && (
              <div>
                <dt>{words.task.category}</dt>
                <dd>
                  <CategoryBadge category={task.category} />
                </dd>
              </div>
            )}
            {task.goalId !== null && (
              <div>
                <dt>{words.task.goal}</dt>
                <dd>
                  {props.goalHref === undefined ? (
                    (goal?.title ?? task.goalId)
                  ) : (
                    <a href={props.goalHref(task.goalId)}>{goal?.title ?? task.goalId}</a>
                  )}
                </dd>
              </div>
            )}
            <div>
              <dt>{words.task.owner}</dt>
              <dd>
                <PersonChip person={task.owner} />
              </dd>
            </div>
            <div>
              {/* Who judges it is a fact of every task (ADR-0253): the reviewer it names, and its
                  owner where it names none, said in words since the owner stands a row above. */}
              <dt>{words.task.reviewer}</dt>
              <dd>
                {task.reviewer === null ? (
                  <span className="sc-muted">{words.task.reviewerIsOwner}</span>
                ) : (
                  <PersonChip person={task.reviewer} />
                )}
              </dd>
            </div>
            {task.agent !== null && (
              <div>
                <dt>{words.task.writtenThrough}</dt>
                <dd>{shownAgent(task.agent, words.people.anAgent)}</dd>
              </div>
            )}
            <div>
              <dt>{words.task.workers}</dt>
              <dd>
                {task.workers.length === 0 ? (
                  <span className="sc-muted">{words.common.nobody}</span>
                ) : (
                  <ul className="sc-worker-list">
                    {task.workers.map((worker) => (
                      <li key={worker.id}>
                        <PersonChip person={worker} />
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            {(task.startsOn !== null || task.dueOn !== null) && (
              <div>
                <dt>{words.task.plan}</dt>
                <dd>
                  {words.task.planned(
                    task.startsOn === null ? undefined : day(task.startsOn),
                    task.dueOn === null ? undefined : day(task.dueOn),
                  )}
                </dd>
              </div>
            )}
            {task.startedAt !== null && (
              <div>
                <dt>{words.task.started}</dt>
                <dd>
                  <Time iso={task.startedAt} />
                </dd>
              </div>
            )}
            {task.doneAt !== null && (
              <div>
                <dt>{words.task.done}</dt>
                <dd>
                  <Time iso={task.doneAt} />
                </dd>
              </div>
            )}
            {task.archivedAt !== null && (
              <div>
                <dt>{words.task.archivedAt}</dt>
                <dd>
                  <Time iso={task.archivedAt} />
                </dd>
              </div>
            )}
            <div>
              <dt>{words.task.written}</dt>
              <dd>
                <Time iso={task.createdAt} />
              </dd>
            </div>
            <div>
              <dt>{words.task.changed}</dt>
              <dd>
                <Time iso={task.updatedAt} />
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
