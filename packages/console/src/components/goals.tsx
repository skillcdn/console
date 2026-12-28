import type { FormEvent, ReactNode } from "react";
import {
  GOAL_STATES,
  type GoalState,
  MAX_BODY_LENGTH,
  MAX_TITLE_LENGTH,
  type RestCategory,
  type RestGoal,
  type RestGoalInput,
  type RestGoalPatch,
  type RestTask,
  shownAgent,
  TASK_STATES,
} from "../api.js";
import { formatDays, monthOf } from "../dates.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { GOAL_TASK_VIEWS, type GoalTaskView } from "../router.js";
import { useChanging } from "./changed.js";
import { Markdown } from "./markdown.js";
import { TaskList } from "./task-list.js";
import {
  Button,
  CategoryBadge,
  cx,
  Day,
  DueBadge,
  GoalStateBadge,
  PersonChip,
  ProgressBar,
  Time,
} from "./ui.js";

// The roadmap of a project (ADR-0019): its goals, each planned in days as a task is, a start
// and a target, sorted into a category of the workspace (ADR-0026), with how far its tasks
// are, read from the board as it stands. The list, one goal with its tasks (as the board of
// them, the list by state, or the calendar, the first two given by the composition from the
// board's own parts), and the form an owner sets one with. Each takes its data as props and
// nothing from the network; what people wrote is shown as text, never as HTML.

/** A goal's day on the calendar's terms: reached or let go, it is a plain fact; else it may be late. */
const dueState = (goal: RestGoal) =>
  goal.state === "done" ? "done" : goal.state === "dropped" ? "dropped" : "ready";

export interface GoalListProps {
  readonly goals: readonly RestGoal[];
  readonly goalHref: (goal: RestGoal) => string;
  /** The day to count from; the browser's today when left out. */
  readonly today?: string | undefined;
  readonly empty?: ReactNode;
}

export function GoalList(props: GoalListProps) {
  const words = useWords().roadmap;
  const { tag } = useLanguage();
  if (props.goals.length === 0) {
    return <>{props.empty ?? null}</>;
  }
  return (
    <ul className="sc-goals" aria-label={words.title}>
      {props.goals.map((goal) => (
        <li key={goal.id} className={`sc-goal sc-goal-${goal.state}`}>
          <div className="sc-goal-head">
            <a className="sc-goal-title" href={props.goalHref(goal)}>
              {goal.title}
            </a>
            {goal.category !== null && <CategoryBadge category={goal.category} />}
            <GoalStateBadge state={goal.state} />
            {goal.startsOn !== null && goal.dueOn !== null && goal.startsOn < goal.dueOn && (
              <span className="sc-goal-days sc-fine">
                {formatDays(goal.startsOn, goal.dueOn, tag)}
              </span>
            )}
            {goal.dueOn !== null && (
              <DueBadge dueOn={goal.dueOn} state={dueState(goal)} today={props.today} />
            )}
          </div>
          <ProgressBar counts={goal.taskCounts} />
        </li>
      ))}
    </ul>
  );
}

export interface GoalFormProps {
  /** The goal to change; left out, the form sets a new one. */
  readonly goal?: RestGoal | undefined;
  /** The workspace's categories to sort the goal into; left out, the form offers none. */
  readonly categories?: readonly RestCategory[] | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  /** Given a new goal whole, and of one that stands what was changed on it, and nothing else. */
  readonly onSubmit: (input: RestGoalInput | RestGoalPatch) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** The fields of a goal as the form holds them: an empty one where the goal has none. */
const goalFields = (goal: RestGoal | undefined) => ({
  title: goal?.title ?? "",
  body: goal?.body ?? "",
  state: goal?.state ?? ("planned" as GoalState),
  category: goal?.category?.key ?? "",
  startsOn: goal?.startsOn ?? "",
  dueOn: goal?.dueOn ?? "",
});

/** What the form holds as it is sent: a field left empty names none. */
const goalSent = (fields: Partial<ReturnType<typeof goalFields>>): RestGoalPatch => ({
  ...fields,
  ...(fields.title === undefined ? {} : { title: fields.title.trim() }),
  ...(fields.category === undefined ? {} : { category: fields.category || null }),
  ...(fields.startsOn === undefined ? {} : { startsOn: fields.startsOn || null }),
  ...(fields.dueOn === undefined ? {} : { dueOn: fields.dueOn || null }),
});

export function GoalForm(props: GoalFormProps) {
  const words = useWords();
  const form = words.roadmap.form;
  const { goal } = props;
  const stands = goalFields(goal);
  const { here, change, laidOn } = useChanging(stands);
  const { title, body, state, category, startsOn, dueOn } = here;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    props.onSubmit(goalSent(goal === undefined ? here : laidOn(stands)));
  };

  return (
    <form className="sc-form" onSubmit={submit}>
      {/* The text first, then a part under its title for how the goal stands and for its days,
          as a task's form has them. */}
      <div className="sc-form-part">
        <label className="sc-field">
          <span className="sc-field-label">{form.title}</span>
          <input
            className="sc-input"
            value={title}
            maxLength={MAX_TITLE_LENGTH}
            required
            onChange={(event) => change({ title: event.target.value })}
          />
        </label>
        <label className="sc-field">
          <span className="sc-field-label">{form.body}</span>
          <textarea
            className="sc-input sc-textarea"
            value={body}
            maxLength={MAX_BODY_LENGTH}
            rows={4}
            placeholder={form.bodyPlaceholder}
            onChange={(event) => change({ body: event.target.value })}
          />
        </label>
      </div>
      <section className="sc-form-part" aria-label={form.parts.status}>
        <h2 className="sc-section-title">{form.parts.status}</h2>
        <div className="sc-field-row">
          <label className="sc-field">
            <span className="sc-field-label">{form.state}</span>
            <select
              className="sc-input"
              value={state}
              onChange={(event) => change({ state: event.target.value as GoalState })}
            >
              {GOAL_STATES.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {words.vocabulary.goalState[candidate]}
                </option>
              ))}
            </select>
          </label>
          {props.categories !== undefined && (
            <label className="sc-field">
              <span className="sc-field-label">{form.category}</span>
              <select
                className="sc-input"
                value={category}
                onChange={(event) => change({ category: event.target.value })}
              >
                <option value="">{form.noCategory}</option>
                {props.categories.map((candidate) => (
                  <option key={candidate.key} value={candidate.key}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </section>
      <section className="sc-form-part" aria-label={form.parts.dates}>
        <h2 className="sc-section-title">{form.parts.dates}</h2>
        <div className="sc-field-row">
          <label className="sc-field">
            <span className="sc-field-label">{form.startsOn}</span>
            <input
              className="sc-input"
              type="date"
              value={startsOn}
              max={dueOn === "" ? undefined : dueOn}
              onChange={(event) => change({ startsOn: event.target.value })}
            />
          </label>
          <label className="sc-field">
            <span className="sc-field-label">{form.dueOn}</span>
            <input
              className="sc-input"
              type="date"
              value={dueOn}
              min={startsOn === "" ? undefined : startsOn}
              onChange={(event) => change({ dueOn: event.target.value })}
            />
          </label>
        </div>
      </section>
      {props.error !== undefined && (
        <p className="sc-form-error" role="alert">
          {props.error}
        </p>
      )}
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={props.busy === true || title.trim() === ""}
        >
          {goal === undefined ? form.set : words.common.save}
        </Button>
        {props.onCancel !== undefined && (
          <Button variant="ghost" onClick={props.onCancel}>
            {words.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}

/**
 * The month a goal's calendar opens on: the month it starts while that is still to come, the
 * month it is meant to be reached by once that is past, and this month otherwise.
 */
export function goalMonth(goal: RestGoal, today: string): string {
  if (goal.startsOn !== null && today < goal.startsOn) {
    return monthOf(goal.startsOn);
  }
  if (goal.dueOn !== null && today > goal.dueOn) {
    return monthOf(goal.dueOn);
  }
  return monthOf(today);
}

export interface GoalViewProps {
  readonly goal: RestGoal;
  /** The tasks of the board; those that work towards the goal are shown. */
  readonly tasks: readonly RestTask[];
  readonly taskHref: (task: RestTask) => string;
  /** Where a document of the project is read, by its path, for the links in what was written. */
  readonly docHref?: ((path: string) => string) | undefined;
  readonly today?: string | undefined;
  /** Where every goal of the project is: the way back, over the title. */
  readonly allHref?: string | undefined;
  /** Where the goal is changed; left out, it cannot be changed from here. */
  readonly editHref?: string | undefined;
  /** Called when an owner moves the goal to another state from here. */
  readonly onMove?: ((goal: RestGoal, state: GoalState) => void) | undefined;
  readonly busy?: boolean | undefined;
  /** Which view of the goal's tasks is shown: the list when left out. */
  readonly view?: GoalTaskView | undefined;
  /** Where each view is; left out, the views cannot be switched from here. */
  readonly viewHref?: ((view: GoalTaskView) => string) | undefined;
  /** The board of the goal's tasks, built by the composition from the board's own parts; the list stands in without it. */
  readonly board?: ReactNode;
  /** The calendar of the goal's tasks, the same way. */
  readonly calendar?: ReactNode;
  /** Called to put every done or dropped task of the goal away (ADR-0029); left out, it is not offered. */
  readonly onArchiveTasks?: (() => void) | undefined;
}

export function GoalView(props: GoalViewProps) {
  const words = useWords();
  const roadmap = words.roadmap;
  const { goal } = props;
  const towards = props.tasks.filter((task) => task.goalId === goal.id);
  const view: GoalTaskView = props.view ?? "list";
  const { viewHref } = props;
  const done = goal.taskCounts.done;
  const total = Object.values(goal.taskCounts).reduce((sum, n) => sum + n, 0);
  const list =
    towards.length === 0 ? (
      <p className="sc-muted">{roadmap.noTasks}</p>
    ) : (
      TASK_STATES.map((state) => {
        const inState = towards.filter((task) => task.state === state);
        return inState.length === 0 ? null : (
          <div key={state} className="sc-goal-tasks">
            <h3 className="sc-goal-tasks-state sc-eyebrow">
              {words.vocabulary.state[state]}{" "}
              <span className="sc-column-count">{inState.length}</span>
            </h3>
            <TaskList tasks={inState} taskHref={props.taskHref} today={props.today} />
          </div>
        );
      })
    );
  const shown =
    view === "board" && props.board !== undefined
      ? props.board
      : view === "calendar" && props.calendar !== undefined
        ? props.calendar
        : list;
  return (
    <div className="sc-goal-page">
      <header className="sc-goal-header">
        <div className="sc-task-header">
          <div className="sc-task-heading">
            {props.allHref !== undefined && (
              <p className="sc-task-parent">
                <a href={props.allHref}>{roadmap.all}</a>
              </p>
            )}
            <h1 className="sc-task-title">{goal.title}</h1>
            <div className="sc-task-badges">
              {goal.category !== null && <CategoryBadge category={goal.category} />}
              <GoalStateBadge state={goal.state} />
              {goal.dueOn !== null && (
                <DueBadge dueOn={goal.dueOn} state={dueState(goal)} today={props.today} />
              )}
            </div>
          </div>
          {(props.editHref !== undefined || props.onArchiveTasks !== undefined) && (
            <div className="sc-task-actions">
              {props.editHref !== undefined && (
                <a className="sc-button sc-button-secondary" href={props.editHref}>
                  {words.common.edit}
                </a>
              )}
              {props.onArchiveTasks !== undefined && (
                <Button
                  variant="secondary"
                  disabled={props.busy === true}
                  onClick={props.onArchiveTasks}
                >
                  {roadmap.archiveTasks}
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="sc-small sc-goal-progress">
          <ProgressBar counts={goal.taskCounts} />
          <span className="sc-muted">{roadmap.progress(done, total)}</span>
        </div>
        <dl className="sc-facts-row">
          <div>
            <dt>{roadmap.state}</dt>
            <dd>
              {props.onMove === undefined ? (
                words.vocabulary.goalState[goal.state]
              ) : (
                <select
                  className="sc-input"
                  aria-label={roadmap.state}
                  value={goal.state}
                  disabled={props.busy === true}
                  onChange={(event) => props.onMove?.(goal, event.target.value as GoalState)}
                >
                  {GOAL_STATES.map((state) => (
                    <option key={state} value={state}>
                      {words.vocabulary.goalState[state]}
                    </option>
                  ))}
                </select>
              )}
            </dd>
          </div>
          <div>
            <dt>{roadmap.category}</dt>
            <dd>
              {goal.category === null ? (
                <span className="sc-muted">{roadmap.noCategory}</span>
              ) : (
                <CategoryBadge category={goal.category} />
              )}
            </dd>
          </div>
          <div>
            <dt>{roadmap.starts}</dt>
            <dd>
              {goal.startsOn === null ? (
                <span className="sc-muted">{roadmap.noStart}</span>
              ) : (
                <Day day={goal.startsOn} />
              )}
            </dd>
          </div>
          <div>
            <dt>{roadmap.target}</dt>
            <dd>
              {goal.dueOn === null ? (
                <span className="sc-muted">{roadmap.noTarget}</span>
              ) : (
                <Day day={goal.dueOn} />
              )}
            </dd>
          </div>
          <div>
            <dt>{roadmap.setBy}</dt>
            <dd>
              <PersonChip person={goal.createdBy} />{" "}
              {goal.agent !== null && (
                <>{roadmap.setThrough(shownAgent(goal.agent, words.people.anAgent))} </>
              )}
              <Time iso={goal.createdAt} />
            </dd>
          </div>
        </dl>
        {goal.body.length > 0 && (
          <details className="sc-goal-about">
            <summary className="sc-goal-about-summary sc-note">{roadmap.about}</summary>
            <Markdown source={goal.body} docHref={props.docHref} />
          </details>
        )}
      </header>
      {viewHref !== undefined && (
        <nav className="sc-views" aria-label={roadmap.view}>
          {GOAL_TASK_VIEWS.map((candidate) => (
            <a
              key={candidate}
              className={cx("sc-view", candidate === view && "sc-view-current")}
              href={viewHref(candidate)}
              aria-current={candidate === view ? "page" : undefined}
            >
              {roadmap.views[candidate]}
            </a>
          ))}
        </nav>
      )}
      <section
        className={cx("sc-goal-tasks-view", `sc-goal-view-${view}`)}
        aria-label={roadmap.tasks}
      >
        {shown}
      </section>
    </div>
  );
}
