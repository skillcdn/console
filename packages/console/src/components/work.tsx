import type { RestTaskBrief, RestWorkBrief, WeekStart } from "../api.js";
import { deviceLanguage, firstDayOfWeek, today as todayOf, weekOf } from "../dates.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { Week } from "./calendar.js";
import { ProjectMark } from "./projects.js";
import { TaskList } from "./task-list.js";
import { PersonChip, Time } from "./ui.js";

// What is on a person's plate (ADR-0019), across the projects they may see: the week at the
// top, with the open tasks they work on on its days, and what of theirs was done or
// dropped on them, as a project's calendar shows it, and beside them the tasks they review, each
// with the pack's stamp before its title since it is theirs to judge and not to work on
// (ADR-0253); below, the open tasks by when they are due, the tasks that are up for the person's
// verdict (ADR-0215), and the decisions that wait for a person. Takes its data as props and
// nothing from the network; the week shown is the address's (ADR-0010).

export interface WorkListProps {
  /** The tasks on the plate; and the decisions waiting on the person's own plate, left out on another's. */
  readonly work: {
    readonly tasks: RestWorkBrief["tasks"];
    /** The person's tasks done or dropped and not yet put away: on the week, not in the lists. */
    readonly closed?: RestWorkBrief["closed"] | undefined;
    /**
     * The tasks in review that the person judges, the longest there first, each leading to its
     * task, where the verdict is given: left out by a console of before. Nothing is shown of
     * them where there is none.
     */
    readonly reviews?: RestWorkBrief["reviews"] | undefined;
    /** The open tasks that name the person their reviewer and are not up for review yet: on the week, not in the lists. */
    readonly reviewing?: RestWorkBrief["reviewing"] | undefined;
    readonly decisions?: RestWorkBrief["decisions"] | undefined;
  };
  /** The day to count from; the browser's today when left out. */
  readonly today?: string | undefined;
  /** A day of the week shown at the top; today's week when left out. */
  readonly week?: string | undefined;
  readonly taskHref: (projectKey: string, task: RestTaskBrief) => string;
  readonly decisionHref: (projectKey: string, decisionId: string) => string;
  /** Where the page is with the week of a day at the top. */
  readonly weekHref: (day: string) => string;
  /** The day the week begins on, as the workspace says (ADR-0035); the language's when left out. */
  readonly weekStart?: WeekStart | undefined;
  /** Whether the plate is another member's, shown to whoever oversees them: what is up for a verdict is headed as theirs. */
  readonly theirs?: boolean | undefined;
}

export function WorkList(props: WorkListProps) {
  const words = useWords();
  const work = words.work;
  const { tag } = useLanguage();
  const now = props.today ?? todayOf();
  // This week ends with the week's last day, as the workspace begins its weeks (ADR-0039).
  const weekEnd = weekOf(now, firstDayOfWeek(deviceLanguage(tag), props.weekStart)).at(-1) ?? now;
  const { tasks, decisions } = props.work;
  const closed = props.work.closed ?? [];
  const reviews = props.work.reviews ?? [];
  // What the person works on, and what they review and do not work on: a task that is both is
  // on the week once, as their work.
  const own = [...tasks, ...closed];
  const worked = new Set(own.map((item) => item.task.id));
  const reviewed = [...reviews, ...(props.work.reviewing ?? [])].filter(
    (item) => !worked.has(item.task.id),
  );
  const reviewedIds = new Set(reviewed.map((item) => item.task.id));
  // A task they work on and judge is their work, and, while its verdict is theirs, that verdict:
  // shown for its review, its stamp inked, where an open dot would say it is off their hands
  // (ADR-0276).
  const judgedNow = new Set(reviews.map((item) => item.task.id));
  const projectOf = new Map(
    [...own, ...reviews, ...reviewed].map((item) => [item.task.id, item.project]),
  );
  const hrefOf = (task: RestTaskBrief) => props.taskHref(projectOf.get(task.id)?.key ?? "", task);
  const markOf = (task: RestTaskBrief) => {
    const project = projectOf.get(task.id);
    return project === undefined ? undefined : <ProjectMark project={project} size="sm" />;
  };
  const nameOf = (task: RestTaskBrief) => {
    const project = projectOf.get(task.id);
    return project === undefined ? undefined : (
      <>
        <ProjectMark project={project} size="sm" /> {project.name}
      </>
    );
  };
  const reviewsTitle = props.theirs === true ? work.reviewsOfTheirs : work.reviews;
  const groups: { readonly title: string; readonly tasks: RestTaskBrief[] }[] = [
    { title: work.overdue, tasks: [] },
    { title: work.thisWeek, tasks: [] },
    { title: work.later, tasks: [] },
    { title: work.noDay, tasks: [] },
  ];
  for (const { task } of tasks) {
    const index = task.dueOn === null ? 3 : task.dueOn < now ? 0 : task.dueOn <= weekEnd ? 1 : 2;
    groups[index]?.tasks.push(task);
  }
  return (
    <div className="sc-work">
      <Week
        tasks={[...own, ...reviewed].map((item) => item.task)}
        reviewOf={(task) => reviewedIds.has(task.id) || judgedNow.has(task.id)}
        day={props.week}
        today={now}
        taskHref={hrefOf}
        weekHref={props.weekHref}
        markOf={markOf}
        weekStart={props.weekStart}
      />
      <div className="sc-work-lists">
        {groups
          .filter((group) => group.tasks.length > 0)
          .map((group) => (
            <section key={group.title} className="sc-task-section" aria-label={group.title}>
              <h2 className="sc-section-title">
                {group.title} <span className="sc-column-count">{group.tasks.length}</span>
              </h2>
              <TaskList
                tasks={group.tasks}
                taskHref={hrefOf}
                projectOf={nameOf}
                showState
                today={now}
              />
            </section>
          ))}
        {reviews.length > 0 && (
          <section className="sc-task-section" aria-label={reviewsTitle}>
            <h2 className="sc-section-title">
              {reviewsTitle} <span className="sc-column-count">{reviews.length}</span>
            </h2>
            <TaskList
              tasks={reviews.map((item) => item.task)}
              taskHref={hrefOf}
              projectOf={nameOf}
              today={now}
              // Every one of them is the person's to judge: a row names who works on it alone.
              judge={false}
            />
          </section>
        )}
        {decisions !== undefined && (
          <section className="sc-task-section" aria-label={work.decisions}>
            <h2 className="sc-section-title">
              {work.decisions} <span className="sc-column-count">{decisions.length}</span>
            </h2>
            {decisions.length === 0 ? (
              <p className="sc-muted">{work.noDecisions}</p>
            ) : (
              <ol className="sc-decision-log">
                {decisions.map(({ project, decision }) => (
                  <li key={decision.id} className="sc-sheet sc-small sc-decision-row">
                    <a
                      className="sc-decision-row-question"
                      href={props.decisionHref(project.key, decision.id)}
                    >
                      {decision.question}
                    </a>
                    <span className="sc-task-row-project">
                      <ProjectMark project={project} size="sm" /> {work.inProject(project.name)}
                    </span>
                    <span className="sc-decision-row-meta sc-muted">
                      <PersonChip person={decision.raisedBy} /> <Time iso={decision.createdAt} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
