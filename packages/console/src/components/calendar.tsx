import { type CSSProperties, type ReactNode, type SyntheticEvent, useState } from "react";
import {
  OPEN_TASK_STATES,
  type RestCategory,
  type RestGoal,
  type RestPerson,
  type RestTaskBrief,
  type WeekStart,
} from "../api.js";
import {
  addDays,
  addMonths,
  dayOf,
  daysBetween,
  deviceLanguage,
  firstDayOfWeek,
  formatDay,
  formatDays,
  formatMonth,
  formatWeekday,
  type GridDay,
  monthGrid,
  monthOf,
  today as todayOf,
  weekdays,
  weekOf,
} from "../dates.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { judgeOf, judgeShownOf } from "../judge.js";
import { Icon } from "./icon.js";
import { TaskList } from "./task-list.js";
import { CategoryBadge, cx, PersonChip, personName, StateBadge, Time, Workers } from "./ui.js";

// The calendar of a project (ADR-0019): the month as a grid, or one week on its own. A task
// planned from a start to a due day lies across its days as a bar, in a lane of its own within
// each week so that the bars of one week never cross; a task with one day alone, a due day or
// a start, sits on that day as a dot. A task with no day of its plan lies where it was worked,
// by the moments the board keeps, a bar or a dot the same way (ADR-0159). On a project's
// calendar the person who has a task stands before its title, since the days hold several
// people's work. A task shown for its review, on the days of a member who judges it and does
// not work on it, carries the pack's stamp in its dot's place (ADR-0253, ADR-0282). Who has
// what says whether the work is on its days, and what waits for whose verdict. The task under
// the pointer is shown in full within its item, with the facts its own page lists, above or
// below it where there is more room. Takes its data as props and nothing from the network; the
// month or the week shown is the address's (ADR-0010).

const isOpen = (task: RestTaskBrief): boolean => OPEN_TASK_STATES.includes(task.state);

/** The day a moment fell on, by this machine's clock, as the calendar spells a day. */
function dayOfMoment(moment: string | null): string | undefined {
  if (moment === null) {
    return undefined;
  }
  const date = new Date(moment);
  return Number.isNaN(date.getTime()) ? undefined : dayOf(date);
}

/** The days a task lies on, on a calendar: the first and the last, one day where it lies on one. */
export interface TaskDays {
  readonly from: string;
  readonly to: string;
}

/**
 * Where a task lies on a calendar, counted from `today`, or nowhere. A task with a day of its
 * plan lies on its plan (ADR-0019): from its start to its due day, or on the one day it has. A
 * task with none lies where it was worked, by the moments the board keeps (ADR-0159): from the
 * day it was started through today while it is in progress, and else through the day its last
 * run ended, which is where its work ended however long it waits for its review; with no run
 * that ended, through the day it was done, or on the day it was started alone. The plan is read
 * and never written: a task neither planned nor started lies nowhere.
 */
export function daysOf(task: RestTaskBrief, today: string): TaskDays | undefined {
  const planned = task.dueOn ?? task.startsOn;
  if (planned !== null) {
    const begins = task.startsOn !== null && task.startsOn < planned ? task.startsOn : planned;
    return { from: begins, to: planned };
  }
  const done = dayOfMoment(task.doneAt);
  // A task done before the board kept when it was started has the day it was done alone.
  const from = dayOfMoment(task.startedAt) ?? done;
  if (from === undefined) {
    return undefined;
  }
  const ended = dayOfMoment(task.lastRunEndedAt ?? null);
  // A run left open by hand may end after the task was done, which ended the work.
  const over = ended !== undefined && done !== undefined && done < ended ? done : (ended ?? done);
  const to = task.state === "in_progress" ? today : (over ?? from);
  // The reader's clock may be behind the board's: such a task sits on the day it reaches.
  return to < from ? { from: to, to } : { from, to };
}

export interface CalendarProps<T extends RestTaskBrief = RestTaskBrief> {
  readonly tasks: readonly T[];
  /** The month shown: `2026-10`. */
  readonly month: string;
  /** The day to count from; the browser's today when left out. */
  readonly today?: string | undefined;
  /** The workspace's categories, for the legend to say what the colours mean. */
  readonly categories?: readonly RestCategory[] | undefined;
  /** The project's goals, so that the task under the pointer is shown with its goal's title, and, given `goalHref`, so that each goal marks its target day. */
  readonly goals?: readonly RestGoal[] | undefined;
  readonly taskHref: (task: T) => string;
  /** Where a goal's page is: given, the goals mark their target days on the month (ADR-0026). */
  readonly goalHref?: ((goal: RestGoal) => string) | undefined;
  /** Where the calendar is on another month. */
  readonly monthHref: (month: string) => string;
  /** The day the weeks begin on, as the workspace says (ADR-0035); the language's when left out. */
  readonly weekStart?: WeekStart | undefined;
  /**
   * Whether a task is shown for its review and not as someone's own work (ADR-0253): where it
   * is, the task carries the pack's stamp in its dot's place, and the legend says what it means;
   * `shownForReviewOf` says it for a calendar narrowed to a member.
   */
  readonly reviewOf?: ((task: T) => boolean) | undefined;
}

/** One task's stretch across one week: which columns it covers, and in which lane it lies. */
export interface WeekSegment<T extends RestTaskBrief = RestTaskBrief> {
  readonly task: T;
  /** The first and the last column (0 to 6) the task covers in this week. */
  readonly from: number;
  readonly to: number;
  readonly lane: number;
  /** Whether the task begins in this week, and whether it ends in it. */
  readonly begins: boolean;
  readonly ends: boolean;
}

/**
 * The bars of one week: every task lying across days that touches the week, cut to it, each
 * in the first lane where it crosses nothing that was laid before it. The longest and earliest
 * go first, so that the lanes stay few. A task with no day of its plan lies across the days it
 * was worked, through `today` while it is at work ({@link daysOf}); the browser's today when left
 * out.
 */
export function weekSegments<T extends RestTaskBrief>(
  week: readonly GridDay[],
  tasks: readonly T[],
  today: string = todayOf(),
): WeekSegment<T>[] {
  const first = week[0]?.day;
  const last = week[week.length - 1]?.day;
  if (first === undefined || last === undefined) {
    return [];
  }
  const cut = tasks
    .flatMap((task) => {
      const days = daysOf(task, today);
      if (days === undefined || days.from === days.to || days.to < first || days.from > last) {
        return [];
      }
      const from = days.from < first ? 0 : daysBetween(first, days.from);
      const to = days.to > last ? week.length - 1 : daysBetween(first, days.to);
      return [{ task, from, to, begins: days.from >= first, ends: days.to <= last }];
    })
    .sort(
      (a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.task.number - b.task.number,
    );
  const ends: number[] = [];
  return cut.map((segment) => {
    let lane = ends.findIndex((end) => end < segment.from);
    if (lane === -1) {
      lane = ends.length;
      ends.push(segment.to);
    } else {
      ends[lane] = segment.to;
    }
    return { ...segment, lane };
  });
}

function push<T extends RestTaskBrief>(map: Map<string, T[]>, day: string, task: T): void {
  const list = map.get(day);
  if (list === undefined) {
    map.set(day, [task]);
  } else {
    list.push(task);
  }
}

/**
 * The tasks that sit on one day each, by day: due on it, beginning on it with no due day yet,
 * or, with no day of its plan, worked on it alone ({@link daysOf}).
 */
function onDays<T extends RestTaskBrief>(
  tasks: readonly T[],
  today: string,
): ReadonlyMap<string, readonly T[]> {
  const on = new Map<string, T[]>();
  for (const task of tasks) {
    const days = daysOf(task, today);
    if (days !== undefined && days.from === days.to) {
      push(on, days.from, task);
    }
  }
  // Within a day, what is still open comes first; the rest reads as what was.
  for (const list of on.values()) {
    list.sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || a.number - b.number);
  }
  return on;
}

/**
 * The tasks of one day: those on it alone and those lying across it, the open ones first;
 * counted from `today` as {@link daysOf} counts, the browser's today when left out.
 */
export function tasksOn<T extends RestTaskBrief>(
  day: string,
  tasks: readonly T[],
  today: string = todayOf(),
): T[] {
  return tasks
    .filter((task) => {
      const days = daysOf(task, today);
      return days !== undefined && days.from <= day && day <= days.to;
    })
    .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || a.number - b.number);
}

/**
 * How a task reads: struck through once it is over, marked once its due day is past, and marked
 * while it is up for review, whose turn the item's mark then says by its fill (ADR-0276).
 */
const tone = (task: RestTaskBrief, now: string): string =>
  cx(
    !isOpen(task) && "sc-calendar-over",
    isOpen(task) && task.dueOn !== null && task.dueOn < now && "sc-calendar-late",
    task.state === "in_review" && "sc-calendar-in-review",
  );

/** Where the card of the item under the pointer goes: the side with more room, kept within the window. */
export interface TipPlace {
  readonly side: "above" | "below";
  /** How far the card moves from the item's left edge, in pixels, to stay within the window: zero or less. */
  readonly shift: number;
}

/** What the card may grow to, in pixels: 20rem at the usual root size, as the style says. */
const TIP_WIDTH = 320;
/** What stays between the card and the window's edge, in pixels. */
const TIP_MARGIN = 8;

/**
 * Places the card beside an item, from the item's box and the window's size, both in pixels from
 * the window's top left corner: above the item where the room above is at least the room below,
 * else below it, and moved left where it would otherwise leave the window on the right.
 */
export function placeTip(
  item: { readonly top: number; readonly bottom: number; readonly left: number },
  window: { readonly width: number; readonly height: number },
): TipPlace {
  const side = item.top >= window.height - item.bottom ? "above" : "below";
  const left = Math.max(TIP_MARGIN, Math.min(item.left, window.width - TIP_WIDTH - TIP_MARGIN));
  return { side, shift: Math.min(0, left - item.left) };
}

/** The item the pointer is on: a task on a day, since a bar has an item on each of its days, and where its card goes. */
interface Pointed {
  readonly task: RestTaskBrief;
  readonly day: string;
  readonly place: TipPlace;
}

/** The item under the pointer, measured as the pointer arrives, since only the browser knows where it is. */
function usePointed(): [
  Pointed | null,
  (task: RestTaskBrief, day: string, item: HTMLElement) => void,
  () => void,
] {
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const point = (task: RestTaskBrief, day: string, item: HTMLElement): void =>
    setPointed({
      task,
      day,
      place: placeTip(item.getBoundingClientRect(), {
        width: window.innerWidth,
        height: window.innerHeight,
      }),
    });
  const leave = (): void => setPointed(null);
  return [pointed, point, leave];
}

export interface TaskTipProps {
  readonly task: RestTaskBrief;
  /** The project's goals, so that the task's goal is named by its title; without them the row is left out. */
  readonly goals?: readonly RestGoal[] | undefined;
  readonly place: TipPlace;
}

/**
 * The task under the pointer in full: its number and its title, then the facts its own page lists
 * beside the text, those that are set. Lies within the item it belongs to, above or below it, and
 * out of the accessible tree: the item's text is the title, and the facts are on the task's page.
 */
export function TaskTip(props: TaskTipProps) {
  const words = useWords();
  const { tag } = useLanguage();
  const { task, place } = props;
  const goal = props.goals?.find((candidate) => candidate.id === task.goalId);
  const judge = judgeShownOf(task);
  const day = (value: string): string => formatDay(value, tag);
  return (
    <div
      className={cx(
        "sc-task-tip",
        place.side === "above" ? "sc-task-tip-above" : "sc-task-tip-below",
      )}
      style={{ left: place.shift }}
      aria-hidden="true"
    >
      <p className="sc-task-tip-title sc-name">
        #{task.number} {task.title}
      </p>
      <dl className="sc-task-tip-facts">
        <div>
          <dt>{words.task.state}</dt>
          <dd>
            <StateBadge state={task.state} />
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
        {goal !== undefined && (
          <div>
            <dt>{words.task.goal}</dt>
            <dd>{goal.title}</dd>
          </div>
        )}
        <div>
          <dt>{words.task.owner}</dt>
          <dd>
            <PersonChip person={task.owner} />
          </dd>
        </div>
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
        {judge !== undefined && (
          <div>
            <dt>{words.task.reviewer}</dt>
            <dd>
              <PersonChip person={judge} />
            </dd>
          </div>
        )}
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
    </div>
  );
}

interface WeekRowProps<T extends RestTaskBrief> {
  readonly week: readonly GridDay[];
  readonly segments: readonly WeekSegment<T>[];
  /** The tasks on one day each, by day. */
  readonly on: ReadonlyMap<string, readonly T[]>;
  readonly now: string;
  readonly taskHref: (task: T) => string;
  /** What stands before a task's title where the tasks are of several projects: the project's mark. */
  readonly markOf?: ((task: T) => ReactNode) | undefined;
  /** Whether the person who has a task stands before its title, where the days hold several people's work. */
  readonly people?: boolean | undefined;
  /** Whether a task is shown for its review: such a task carries the stamp in its dot's place. */
  readonly reviewOf?: ((task: T) => boolean) | undefined;
  /** The item under the pointer, shown in full within that item, or none. */
  readonly pointed: Pointed | null;
  /** The project's goals, so that the item under the pointer names its goal; none across projects. */
  readonly goals?: readonly RestGoal[] | undefined;
  /** The goals whose target day is each day, where the goals mark the month. */
  readonly goalsOn?: ReadonlyMap<string, readonly RestGoal[]> | undefined;
  readonly goalHref?: ((goal: RestGoal) => string) | undefined;
  /** The pointer, or the focus, arrived on a task's item on a day. */
  readonly onPoint: (task: T, day: string, item: HTMLElement) => void;
  /** It left. */
  readonly onLeave: () => void;
  /** The day whose tasks are listed under the month, where a day can be picked. */
  readonly picked?: string | null | undefined;
  /** A day's number was pressed: given, each number is a button. */
  readonly onPick?: ((day: string) => void) | undefined;
}

/** The goals that aim at each day, by day: those with a target day, still planned or worked towards. */
function goalsOnDays(goals: readonly RestGoal[]): ReadonlyMap<string, readonly RestGoal[]> {
  const on = new Map<string, RestGoal[]>();
  for (const goal of goals) {
    if (goal.dueOn === null || goal.state === "dropped") {
      continue;
    }
    const list = on.get(goal.dueOn);
    if (list === undefined) {
      on.set(goal.dueOn, [goal]);
    } else {
      list.push(goal);
    }
  }
  return on;
}

/** How many days a bar has in the week, for its title to run along: a custom property the stylesheet reads. */
const spanStyle = (span: number): CSSProperties => ({ "--sc-span": span }) as CSSProperties;

/** How many of a day's own tasks a cell shows before the way to the rest. */
export const DAY_SHOWN = 3;

/** One week as a row of cells: the bars across the days in their lanes, then the tasks on each day. */
function WeekRow<T extends RestTaskBrief>(props: WeekRowProps<T>) {
  const { week, segments, now } = props;
  const words = useWords().calendar;
  const { tag } = useLanguage();
  // The days a person opened in this week, each showing all of its tasks.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (day: string) =>
    setOpened((before) => {
      const after = new Set(before);
      if (after.has(day)) {
        after.delete(day);
      } else {
        after.add(day);
      }
      return after;
    });
  const pointing = (task: T, day: string) => ({
    onMouseEnter: (event: SyntheticEvent<HTMLElement>) =>
      props.onPoint(task, day, event.currentTarget),
    onMouseLeave: props.onLeave,
    onFocus: (event: SyntheticEvent<HTMLElement>) => props.onPoint(task, day, event.currentTarget),
    onBlur: props.onLeave,
  });
  const tipIn = (task: RestTaskBrief, day: string): ReactNode =>
    props.pointed !== null && props.pointed.task.id === task.id && props.pointed.day === day ? (
      <TaskTip task={task} goals={props.goals} place={props.pointed.place} />
    ) : null;
  const who = (task: RestTaskBrief): ReactNode =>
    props.people === true ? <Workers workers={task.workers} size="xs" shown={2} /> : null;
  // A task shown for its review wears the pack's stamp in its dot's place, without the tint, in
  // the colour the dot would have, at every width (ADR-0274, ADR-0282); the item says so by a
  // class, and on a phone's month such a task is its stamp on every day it covers. Up for review,
  // the verdict is its judge's now: the stamp is inked, and says so to a reader who does not see
  // it (ADR-0276). Any other task up for review is drawn open, off its workers' hands, and says
  // so in words that are not seen.
  const reviewed = (task: T): boolean => props.reviewOf?.(task) === true;
  const turn = (task: T): ReactNode =>
    reviewed(task) ? (
      <Icon
        name="approval"
        size="sm"
        label={task.state === "in_review" ? words.legend.verdict : words.legend.review}
        className="sc-icon-plain sc-calendar-stamp"
      />
    ) : task.state === "in_review" ? (
      <span className="sc-visually-hidden">{`${words.legend.inReview} `}</span>
    ) : null;
  const lanes = segments.reduce((most, segment) => Math.max(most, segment.lane + 1), 0);
  const goalsOf = (day: string): readonly RestGoal[] =>
    props.goalHref === undefined ? [] : (props.goalsOn?.get(day) ?? []);
  // A goal stands over the bars of its day, and a bar is one line across the days it covers:
  // every day of the week keeps as many rows for goals as the day with the most, so that the
  // pieces of a bar lie level, and a title running along it crosses nothing.
  const goalRows = week.reduce((most, cell) => Math.max(most, goalsOf(cell.day).length), 0);
  return (
    <tr>
      {week.map((cell, column) => {
        const number = Number(cell.day.slice(8));
        const goals = goalsOf(cell.day);
        // Everything on the day: its own tasks and the bars crossing it, for a phone's count.
        const total =
          (props.on.get(cell.day)?.length ?? 0) +
          segments.filter((segment) => segment.from <= column && column <= segment.to).length;
        return (
          <td
            key={cell.day}
            className={cx(
              "sc-calendar-cell",
              !cell.inMonth && "sc-calendar-cell-outside",
              cell.day === now && "sc-calendar-cell-today",
              props.picked === cell.day && "sc-calendar-cell-picked",
            )}
          >
            {props.onPick === undefined ? (
              <span className="sc-calendar-day">{number}</span>
            ) : (
              <button
                type="button"
                className="sc-calendar-day"
                aria-pressed={props.picked === cell.day}
                aria-label={words.onDay(formatDay(cell.day, tag))}
                onClick={() => props.onPick?.(cell.day)}
              >
                {number}
              </button>
            )}
            {goals.map((goal) => (
              <a
                key={goal.id}
                className={cx(
                  "sc-calendar-goal",
                  `sc-category-${goal.category?.color ?? "gray"}`,
                  goal.state === "done" && "sc-calendar-over",
                )}
                href={props.goalHref?.(goal)}
              >
                <Icon name="flag" size="xs" className="sc-calendar-flag" />
                <span className="sc-calendar-task-title">{goal.title}</span>
              </a>
            ))}
            {Array.from({ length: goalRows - goals.length }, (_, row) => (
              // A row kept for a goal another day of the week has: as tall as a goal, and empty.
              // biome-ignore lint/suspicious/noArrayIndexKey: an empty row is nothing but its position
              <span key={row} className="sc-calendar-goal sc-calendar-goal-held" aria-hidden="true">
                <Icon name="flag" size="xs" className="sc-calendar-flag" />
                <span className="sc-calendar-task-title">&nbsp;</span>
              </span>
            ))}
            {Array.from({ length: lanes }, (_, lane) => {
              const segment = segments.find(
                (candidate) =>
                  candidate.lane === lane && candidate.from <= column && column <= candidate.to,
              );
              if (segment === undefined) {
                // The lane is someone else's on this day: the bars below keep their height.
                // biome-ignore lint/suspicious/noArrayIndexKey: an empty lane is nothing but its position, and the lanes of a week never reorder
                return <span key={lane} className="sc-calendar-lane" aria-hidden="true" />;
              }
              const { task } = segment;
              // The first piece carries the title; with more days in the week, the title runs along
              // the bar as far as they reach, over the pieces after it, instead of stopping at the
              // first day's edge.
              const span = segment.to - segment.from + 1;
              const spanning = segment.from === column && span > 1;
              // Every piece of the task under the pointer lights together, in every week it crosses.
              const pointed = props.pointed !== null && props.pointed.task.id === task.id;
              return (
                <a
                  key={task.id}
                  className={cx(
                    "sc-calendar-bar",
                    `sc-category-${task.category?.color ?? "gray"}`,
                    segment.from === column && segment.begins && "sc-calendar-bar-begins",
                    segment.to === column && segment.ends && "sc-calendar-bar-ends",
                    spanning && "sc-calendar-bar-spanning",
                    pointed && "sc-calendar-bar-pointed",
                    reviewed(task) && "sc-calendar-review",
                    tone(task, now),
                  )}
                  style={spanning ? spanStyle(span) : undefined}
                  href={props.taskHref(task)}
                  {...pointing(task, cell.day)}
                >
                  {segment.from === column && (
                    <>
                      {props.markOf?.(task)}
                      {turn(task)}
                      {who(task)}
                      <span
                        className={cx(
                          "sc-calendar-task-title",
                          spanning && "sc-calendar-task-title-spanning",
                        )}
                      >
                        {task.title}
                      </span>
                    </>
                  )}
                  {segment.from !== column && reviewed(task) && (
                    <Icon
                      name="approval"
                      size="sm"
                      className="sc-icon-plain sc-calendar-stamp sc-calendar-stamp-again"
                    />
                  )}
                  {tipIn(task, cell.day)}
                </a>
              );
            })}
            {(() => {
              const all = props.on.get(cell.day) ?? [];
              const open = opened.has(cell.day);
              const shown = open || all.length <= DAY_SHOWN + 1 ? all : all.slice(0, DAY_SHOWN);
              return (
                <>
                  {shown.map((task) => {
                    const mark = props.markOf?.(task);
                    return (
                      <a
                        key={task.id}
                        className={cx(
                          "sc-calendar-task",
                          reviewed(task) && "sc-calendar-review",
                          // Such a task is its stamp, in the colour its dot would have.
                          reviewed(task) &&
                            (mark === undefined || mark === null) &&
                            `sc-category-${task.category?.color ?? "gray"}`,
                          tone(task, now),
                        )}
                        href={props.taskHref(task)}
                        {...pointing(task, cell.day)}
                      >
                        {mark === undefined || mark === null ? (
                          <span
                            className={cx(
                              "sc-calendar-dot",
                              `sc-category-${task.category?.color ?? "gray"}`,
                            )}
                          />
                        ) : (
                          mark
                        )}
                        {turn(task)}
                        {who(task)}
                        <span className="sc-calendar-task-title">{task.title}</span>
                        {tipIn(task, cell.day)}
                      </a>
                    );
                  })}
                  {all.length > DAY_SHOWN + 1 && (
                    <button
                      type="button"
                      className="sc-calendar-more"
                      aria-expanded={open}
                      onClick={() => toggle(cell.day)}
                    >
                      {open ? words.fewer : words.more(all.length - DAY_SHOWN)}
                    </button>
                  )}
                </>
              );
            })()}
            {total > DAY_SHOWN && (
              <span className="sc-calendar-count" aria-hidden="true">
                {total}
              </span>
            )}
          </td>
        );
      })}
    </tr>
  );
}

export function Calendar<T extends RestTaskBrief>(props: CalendarProps<T>) {
  const words = useWords().calendar;
  const { tag } = useLanguage();
  const [pointed, point, leave] = usePointed();
  // The day whose tasks are listed under the month, once its number is pressed.
  const [picked, setPicked] = useState<string | null>(null);
  const now = props.today ?? todayOf();
  const firstDay = firstDayOfWeek(deviceLanguage(tag), props.weekStart);
  const weeks = monthGrid(props.month, firstDay);
  const onPicked = picked === null ? [] : tasksOn(picked, props.tasks, now);
  const on = onDays(props.tasks, now);
  const goalsOn = props.goalHref === undefined ? undefined : goalsOnDays(props.goals ?? []);
  const inMonth = (day: string) => monthOf(day) === props.month;
  const monthWeeks = weeks.map((week) => ({
    week,
    segments: weekSegments(week, props.tasks, now),
  }));
  const turns = turnsShown(monthWeeks, on, props.reviewOf);
  // A goal's mark on a phone is its flag alone, without its title: the legend says what it is
  // where the month shows one.
  const marksGoal =
    goalsOn !== undefined && weeks.some((week) => week.some(({ day }) => goalsOn.has(day)));
  const nothing =
    [...on.keys()].every((day) => !inMonth(day)) &&
    monthWeeks.every(({ week, segments }) =>
      segments.every(
        (segment) => !week.slice(segment.from, segment.to + 1).some((cell) => cell.inMonth),
      ),
    );
  return (
    <div className="sc-calendar">
      <div className="sc-calendar-head">
        <h2 className="sc-calendar-month">{formatMonth(props.month, tag)}</h2>
        <nav className="sc-calendar-nav" aria-label={words.grid}>
          <a
            className="sc-button sc-button-ghost sc-button-sm"
            href={props.monthHref(addMonths(props.month, -1))}
            aria-label={words.previous}
          >
            {"<"}
          </a>
          <a
            className="sc-button sc-button-ghost sc-button-sm"
            href={props.monthHref(monthOf(now))}
          >
            {words.thisMonth}
          </a>
          <a
            className="sc-button sc-button-ghost sc-button-sm"
            href={props.monthHref(addMonths(props.month, 1))}
            aria-label={words.next}
          >
            {">"}
          </a>
        </nav>
      </div>
      <table className="sc-calendar-grid" aria-label={words.grid}>
        <thead>
          <tr>
            {weekdays(firstDay).map((weekday) => (
              <th key={weekday} scope="col">
                {formatWeekday(weekday, tag)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks.map(({ week, segments }) => (
            <WeekRow
              key={week[0]?.day}
              week={week}
              segments={segments}
              on={on}
              now={now}
              taskHref={props.taskHref}
              pointed={pointed}
              goals={props.goals}
              goalsOn={goalsOn}
              goalHref={props.goalHref}
              onPoint={point}
              onLeave={leave}
              people
              reviewOf={props.reviewOf}
              picked={picked}
              onPick={(day) => setPicked((before) => (before === day ? null : day))}
            />
          ))}
        </tbody>
      </table>
      {picked !== null && (
        <section className="sc-calendar-day-list" aria-label={words.onDay(formatDay(picked, tag))}>
          <div className="sc-calendar-day-list-head">
            <h3 className="sc-calendar-day-list-title">
              {formatDay(picked, tag)} <span className="sc-column-count">{onPicked.length}</span>
            </h3>
            <button
              type="button"
              className="sc-button sc-button-ghost sc-button-sm"
              onClick={() => setPicked(null)}
            >
              {words.close}
            </button>
          </div>
          <TaskList
            tasks={onPicked}
            taskHref={props.taskHref}
            today={now}
            showState
            empty={<p className="sc-muted">{words.nothingOnDay}</p>}
          />
        </section>
      )}
      {((props.categories ?? []).length > 0 || turns.any || marksGoal) && (
        <dl className="sc-calendar-legend" aria-label={words.legend.title}>
          {(props.categories ?? []).map((category) => (
            <div key={category.key}>
              <dt>
                <span className={cx("sc-calendar-dot", `sc-category-${category.color}`)} />
              </dt>
              <dd>{category.name}</dd>
            </div>
          ))}
          <TurnKeys turns={turns} words={words.legend} />
          {marksGoal && (
            <div>
              <dt>
                <Icon name="flag" size="xs" className="sc-calendar-flag" />
              </dt>
              <dd>{words.legend.goal}</dd>
            </div>
          )}
        </dl>
      )}
      {nothing && <p className="sc-muted">{words.nothingDue}</p>}
    </div>
  );
}

/** Which marks of a task's turn the weeks shown hold, each a line of the legend where it does. */
interface Turns {
  /** A task shown for its review before its review or once over: the stamp (ADR-0253). */
  readonly stamp: boolean;
  /** Such a task up for review, the verdict now its judge's: the stamp inked (ADR-0276). */
  readonly inked: boolean;
  /**
   * Any other task up for review, off its workers' hands, by what is drawn open (ADR-0276): a
   * dot, a project's mark standing for one, a bar.
   */
  readonly open: { readonly dot: boolean; readonly mark: boolean; readonly bar: boolean };
  readonly any: boolean;
}

/**
 * Which marks of a task's turn the weeks shown hold, as a bar or on one of their days: the
 * legend says what a mark means only where the mark is, so a week or a month that holds none
 * says nothing of it, and an open mark is drawn there as the items that wear it are.
 */
function turnsShown<T extends RestTaskBrief>(
  weeks: readonly {
    readonly week: readonly GridDay[];
    readonly segments: readonly WeekSegment<T>[];
  }[],
  on: ReadonlyMap<string, readonly T[]>,
  reviewOf: ((task: T) => boolean) | undefined,
  markOf?: ((task: T) => ReactNode) | undefined,
): Turns {
  const barred = weeks.flatMap(({ segments }) => segments.map((segment) => segment.task));
  const onDay = weeks.flatMap(({ week }) => week.flatMap(({ day }) => on.get(day) ?? []));
  const tasks = [...barred, ...onDay];
  const reviewed = (task: T): boolean => reviewOf?.(task) === true;
  const up = (task: T): boolean => task.state === "in_review";
  const opened = (task: T): boolean => !reviewed(task) && up(task);
  const marked = (task: T): boolean => {
    const mark = markOf?.(task);
    return mark !== undefined && mark !== null;
  };
  // A task the reader judges that names no reviewer is shown only while it is up for review,
  // its stamp then always inked: the plain stamp is said only where one is drawn.
  const stamp = tasks.some((task) => reviewed(task) && !up(task));
  const inked = tasks.some((task) => reviewed(task) && up(task));
  const open = {
    dot: onDay.some((task) => opened(task) && !marked(task)),
    mark: onDay.some((task) => opened(task) && marked(task)),
    bar: barred.some(opened),
  };
  return { stamp, inked, open, any: stamp || inked || open.dot || open.mark || open.bar };
}

/**
 * The legend's lines for a task's turn: what is drawn open for a task up for review, off its
 * workers' hands, a dot, a project's mark or a bar as the items shown are; the stamp for a task
 * shown for its review (ADR-0253), as the items wear it in their dots' place (ADR-0274,
 * ADR-0282); and the stamp inked for one whose verdict is its judge's now (ADR-0276). Each line
 * is drawn as its items are, by the same rules.
 */
function TurnKeys(props: {
  readonly turns: Turns;
  readonly words: { readonly review: string; readonly inReview: string; readonly verdict: string };
}) {
  const { open } = props.turns;
  return (
    <>
      {(open.dot || open.mark || open.bar) && (
        <div>
          <dt className="sc-calendar-in-review">
            {open.dot && <span className="sc-calendar-dot sc-category-gray" />}
            {open.mark && <span className="sc-mark sc-mark-sm sc-category-gray" />}
            {open.bar && (
              <span className="sc-calendar-bar sc-calendar-bar-begins sc-calendar-bar-ends sc-category-gray sc-calendar-in-review" />
            )}
          </dt>
          <dd>{props.words.inReview}</dd>
        </div>
      )}
      {props.turns.stamp && (
        <div>
          <dt>
            <Icon name="approval" size="sm" className="sc-icon-plain sc-calendar-stamp" />
          </dt>
          <dd>{props.words.review}</dd>
        </div>
      )}
      {props.turns.inked && (
        <div>
          <dt className="sc-calendar-review sc-calendar-in-review">
            <Icon name="approval" size="sm" className="sc-icon-plain sc-calendar-stamp" />
          </dt>
          <dd>{props.words.verdict}</dd>
        </div>
      )}
    </>
  );
}

export interface WeekProps<T extends RestTaskBrief = RestTaskBrief> {
  readonly tasks: readonly T[];
  /** A day of the week shown; today's week when left out. */
  readonly day?: string | undefined;
  /** The day to count from; the browser's today when left out. */
  readonly today?: string | undefined;
  readonly taskHref: (task: T) => string;
  /** Where the week of a day is shown. */
  readonly weekHref: (day: string) => string;
  /** What stands before a task's title where the tasks are of several projects: the project's mark. */
  readonly markOf?: ((task: T) => ReactNode) | undefined;
  /** The day the week begins on, as the workspace says (ADR-0035); the language's when left out. */
  readonly weekStart?: WeekStart | undefined;
  /** Whether a task is shown for its review and not as the member's own work (ADR-0253): such a task carries the pack's stamp in its dot's place. */
  readonly reviewOf?: ((task: T) => boolean) | undefined;
}

/** One week on its own: the days as columns, the tasks on them, and the weeks around a step away. */
export function Week<T extends RestTaskBrief>(props: WeekProps<T>) {
  const calendar = useWords().calendar;
  const words = calendar.week;
  const { tag } = useLanguage();
  const [pointed, point, leave] = usePointed();
  const now = props.today ?? todayOf();
  const firstDay = firstDayOfWeek(deviceLanguage(tag), props.weekStart);
  const days = weekOf(props.day ?? now, firstDay);
  const first = days[0] ?? now;
  const last = days[days.length - 1] ?? now;
  const week: GridDay[] = days.map((day) => ({ day, inMonth: true }));
  const on = onDays(props.tasks, now);
  const segments = weekSegments(week, props.tasks, now);
  const nothing = segments.length === 0 && days.every((day) => !on.has(day));
  const turns = turnsShown([{ week, segments }], on, props.reviewOf, props.markOf);
  return (
    <div className="sc-calendar sc-week">
      <div className="sc-calendar-head">
        <h2 className="sc-calendar-month">{formatDays(first, last, tag)}</h2>
        <nav className="sc-calendar-nav" aria-label={words.title}>
          <a
            className="sc-button sc-button-ghost sc-button-sm"
            href={props.weekHref(addDays(first, -7))}
            aria-label={words.previous}
          >
            {"<"}
          </a>
          <a className="sc-button sc-button-ghost sc-button-sm" href={props.weekHref(now)}>
            {words.thisWeek}
          </a>
          <a
            className="sc-button sc-button-ghost sc-button-sm"
            href={props.weekHref(addDays(first, 7))}
            aria-label={words.next}
          >
            {">"}
          </a>
        </nav>
      </div>
      <table className="sc-calendar-grid" aria-label={words.title}>
        <thead>
          <tr>
            {weekdays(firstDay).map((weekday) => (
              <th key={weekday} scope="col">
                {formatWeekday(weekday, tag)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <WeekRow
            week={week}
            segments={segments}
            on={on}
            now={now}
            taskHref={props.taskHref}
            markOf={props.markOf}
            reviewOf={props.reviewOf}
            pointed={pointed}
            onPoint={point}
            onLeave={leave}
          />
        </tbody>
      </table>
      {turns.any && (
        <dl className="sc-calendar-legend" aria-label={calendar.legend.title}>
          <TurnKeys turns={turns} words={calendar.legend} />
        </dl>
      )}
      {nothing && <p className="sc-muted">{words.nothing}</p>}
    </div>
  );
}

/** One person's share of the open work, as the table of who has what says it. */
export interface WorkloadRow {
  /** The person, or nobody for the tasks with no worker. */
  readonly person: RestPerson | undefined;
  readonly open: number;
  readonly inProgress: number;
  /** Open, and due from today through the last day of this week, as the workspace begins its weeks (ADR-0039). */
  readonly dueThisWeek: number;
  /** Open, and past its day. */
  readonly overdue: number;
  /** Up for review, and theirs to judge (ADR-0253): as the reviewer a task names, or as its owner where it names none. */
  readonly toReview: number;
}

/**
 * Who has what, from the open tasks: a task counted for each of its workers, by name, and the
 * tasks with none last; this week is the days from today through the week's last day, the week
 * beginning on `firstDay` (1 for Monday, 7 for Sunday). A task up for review is counted, apart
 * from its workers' counts, for whoever judges it (`judgeOf`), who has a row for that alone too.
 */
export function workloadOf(
  tasks: readonly RestTaskBrief[],
  today: string,
  firstDay = 1,
): WorkloadRow[] {
  const weekEnd = weekOf(today, firstDay).at(-1) ?? today;
  const rows = new Map<
    string,
    { person: RestPerson | undefined; tasks: RestTaskBrief[]; toReview: number }
  >();
  const rowOf = (person: RestPerson | undefined) => {
    const key = person?.id ?? "";
    const row = rows.get(key) ?? { person, tasks: [], toReview: 0 };
    rows.set(key, row);
    return row;
  };
  for (const task of tasks.filter(isOpen)) {
    const workers: readonly (RestPerson | undefined)[] =
      task.workers.length === 0 ? [undefined] : task.workers;
    for (const worker of workers) {
      rowOf(worker).tasks.push(task);
    }
    if (task.state === "in_review") {
      rowOf(judgeOf(task)).toReview += 1;
    }
  }
  const count = (list: readonly RestTaskBrief[]): Omit<WorkloadRow, "person" | "toReview"> => ({
    open: list.length,
    inProgress: list.filter((task) => task.state === "in_progress" || task.state === "in_review")
      .length,
    dueThisWeek: list.filter(
      (task) => task.dueOn !== null && task.dueOn >= today && task.dueOn <= weekEnd,
    ).length,
    overdue: list.filter((task) => task.dueOn !== null && task.dueOn < today).length,
  });
  return [...rows.values()]
    .map((row) => ({ person: row.person, ...count(row.tasks), toReview: row.toReview }))
    .sort((a, b) => {
      if (a.person === undefined) {
        return 1;
      }
      if (b.person === undefined) {
        return -1;
      }
      return personName(a.person).localeCompare(personName(b.person));
    });
}

export interface WorkloadProps {
  readonly tasks: readonly RestTaskBrief[];
  readonly today?: string | undefined;
  /** The day the week begins on, as the workspace says (ADR-0035); the language's when left out. */
  readonly weekStart?: WeekStart | undefined;
  /** Where the board is, narrowed to one person's tasks, or to those with no worker. */
  readonly personHref?: ((person: RestPerson | undefined) => string) | undefined;
}

/** Who has what: a row per person, what of theirs is late or due this week, and what waits for their verdict. */
export function Workload(props: WorkloadProps) {
  const words = useWords().calendar.workload;
  const { tag } = useLanguage();
  const rows = workloadOf(
    props.tasks,
    props.today ?? todayOf(),
    firstDayOfWeek(deviceLanguage(tag), props.weekStart),
  );
  if (rows.length === 0) {
    return null;
  }
  return (
    <div className="sc-workload">
      <table aria-label={words.title}>
        <thead>
          <tr>
            <th scope="col">{words.person}</th>
            <th scope="col">{words.open}</th>
            <th scope="col">{words.inProgress}</th>
            <th scope="col">{words.dueThisWeek}</th>
            <th scope="col">{words.overdue}</th>
            <th scope="col">{words.toReview}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const href = props.personHref?.(row.person);
            const who =
              row.person === undefined ? (
                <span className="sc-muted">{words.unassigned}</span>
              ) : (
                <PersonChip person={row.person} />
              );
            return (
              <tr key={row.person?.id ?? ""}>
                <th scope="row">{href === undefined ? who : <a href={href}>{who}</a>}</th>
                <td>{row.open}</td>
                <td>{row.inProgress}</td>
                <td className={cx(row.dueThisWeek > 0 && "sc-workload-soon")}>{row.dueThisWeek}</td>
                <td className={cx(row.overdue > 0 && "sc-workload-late")}>{row.overdue}</td>
                <td>{row.toReview}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
