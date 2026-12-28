import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import {
  MAX_BODY_LENGTH,
  MAX_LINK_LABEL_LENGTH,
  MAX_LINKS,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
  MAX_WORKERS,
  type RestCategory,
  type RestGoal,
  type RestPerson,
  type RestTask,
  type RestTaskInput,
  type RestTaskPatch,
  TASK_PRIORITIES,
  TASK_STATES,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { useChanging } from "./changed.js";
import { Picker, type PickerSearch } from "./picker.js";
import { peopleSearch } from "./searches.js";
import { useRefocus } from "./taken.js";
import {
  Button,
  Chip,
  GoalStateBadge,
  PersonChip,
  PersonOption,
  StateBadge,
  shownName,
} from "./ui.js";

// Writing a task, or changing one. The bounds are the package's, said before a request is made.
// The plan is two days (ADR-0019); what happened to the task is the board's to keep, not a
// field here. The workers are any number of the people (ADR-0037); the task this one is part of
// and the goal it works towards are found by searching, a page at a time, never offered whole.
// Who judges it once it is up for review is one member or nobody (ADR-0215, ADR-0219), chosen
// among those the page says may work in the project, which is whom the console holds it to.

/** What words find among the tasks of the project, a page at a time. */
export type TaskSearch = PickerSearch<RestTask>;
/** What words find among the open goals of the project, a page at a time. */
export type GoalSearch = PickerSearch<RestGoal>;

export interface TaskFormProps {
  readonly people: readonly RestPerson[];
  /**
   * Who may be named to judge the task (ADR-0215): the members who may work in the project.
   * Left out, no reviewer is offered and none is sent, for a console that names none on a task.
   */
  readonly reviewers?: readonly RestPerson[] | undefined;
  /** The task to change; left out, the form writes a new one. */
  readonly task?: RestTask | undefined;
  /** The task this one is part of, as it stands, for the form to show it; the search finds another. */
  readonly parent?: RestTask | undefined;
  /** Left out, a task cannot be made part of one here. */
  readonly findTasks?: TaskSearch | undefined;
  /** The categories of the workspace, to sort the task into one. */
  readonly categories?: readonly RestCategory[] | undefined;
  /** The goal the task works towards, as it stands, for the form to show it; the search finds another. */
  readonly goal?: RestGoal | undefined;
  /** Left out, no goal is offered. */
  readonly findGoals?: GoalSearch | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  /**
   * Given a new task whole, and of one that stands what was changed on it, and nothing else;
   * with it the way to lay the same on the task as it was read since, for a save that reads it
   * first: the people at work on it and its links are lists, sent whole.
   */
  readonly onSubmit: (
    input: RestTaskInput | RestTaskPatch,
    laidOn?: (now: RestTask) => RestTaskPatch,
  ) => void;
  readonly onCancel?: (() => void) | undefined;
}

interface LinkDraft {
  readonly url: string;
  readonly label: string;
}

/** A task as a picker names one: its number and its title, with its state. */
export function taskLabel(task: RestTask): ReactNode {
  return (
    <>
      <span className="sc-card-number">#{task.number}</span> {task.title}{" "}
      <StateBadge state={task.state} />
    </>
  );
}

/** A goal as a picker names one: its title, with its state. */
export function goalLabel(goal: RestGoal): ReactNode {
  return (
    <>
      {goal.title} <GoalStateBadge state={goal.state} />
    </>
  );
}

/**
 * Whether what went wrong is the console's refusal of the reviewer named (`task.invalid_reviewer`):
 * said at the reviewer's field, where it is put right, and not with the rest under the form.
 */
export function refusesReviewer(
  error: string | undefined,
  words: { readonly errors: { readonly "task.invalid_reviewer": string } },
): boolean {
  return error !== undefined && error === words.errors["task.invalid_reviewer"];
}

/** The fields of a task as the form holds them: an empty one where the task has none. */
const taskFields = (task: RestTask | undefined) => ({
  title: task?.title ?? "",
  body: task?.body ?? "",
  state: task?.state ?? ("idea" as RestTask["state"]),
  priority: task?.priority ?? ("normal" as RestTask["priority"]),
  workerIds: (task?.workers.map((worker) => worker.id) ?? []) as readonly string[],
  reviewerId: task?.reviewer?.id ?? null,
  // What is chosen is kept by id, so that a parent or a goal the page has not read back yet is
  // kept as it is rather than dropped.
  parentId: task?.parentId ?? null,
  category: task?.category?.key ?? "",
  goalId: task?.goalId ?? null,
  startsOn: task?.startsOn ?? "",
  dueOn: task?.dueOn ?? "",
  links: (task?.links.map((link) => ({ url: link.url, label: link.label ?? "" })) ??
    []) as readonly LinkDraft[],
});

/** What the form holds as it is sent: a field left empty names none, and a link without an address is none. */
const taskSent = (fields: Partial<ReturnType<typeof taskFields>>): RestTaskPatch => {
  const { title, workerIds, category, startsOn, dueOn, links, ...others } = fields;
  return {
    ...others,
    ...(title === undefined ? {} : { title: title.trim() }),
    ...(workerIds === undefined ? {} : { workerIds: [...workerIds] }),
    ...(category === undefined ? {} : { category: category || null }),
    ...(startsOn === undefined ? {} : { startsOn: startsOn || null }),
    ...(dueOn === undefined ? {} : { dueOn: dueOn || null }),
    ...(links === undefined
      ? {}
      : {
          links: links
            .filter((link) => link.url.trim().length > 0)
            .map((link) => ({ url: link.url.trim(), label: link.label.trim() || null })),
        }),
  };
};

export function TaskForm(props: TaskFormProps) {
  const words = useWords();
  const form = words.task.form;
  const { task } = props;
  const { here, change, laidOn } = useChanging(taskFields(task));
  const { title, body, state, priority, workerIds, reviewerId, parentId } = here;
  const { category, goalId, startsOn, dueOn, links } = here;
  // The parent, the goal and the reviewer chosen here are kept whole, to be shown.
  const [parentChosen, setParentChosen] = useState<RestTask | undefined>(undefined);
  const [goalChosen, setGoalChosen] = useState<RestGoal | undefined>(undefined);
  const [reviewerChosen, setReviewerChosen] = useState<RestPerson | undefined>(undefined);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (task === undefined) {
      const offered = props.reviewers !== undefined;
      props.onSubmit(taskSent(offered ? here : { ...here, reviewerId: undefined }));
    } else {
      const patchOf = (now: RestTask) => taskSent(laidOn(taskFields(now)));
      props.onSubmit(patchOf(task), patchOf);
    }
  };

  // A worker is one of the people, or one the task had who is no longer among them.
  const personOf = (id: string): RestPerson | undefined =>
    props.people.find((person) => person.id === id) ??
    task?.workers.find((worker) => worker.id === id);
  const chosenWorkers = workerIds.flatMap((id) => {
    const person = personOf(id);
    return person === undefined ? [] : [person];
  });
  const otherPeople = props.people.filter((person) => !workerIds.includes(person.id));
  const parent =
    parentId === null
      ? undefined
      : parentChosen?.id === parentId
        ? parentChosen
        : props.parent?.id === parentId
          ? props.parent
          : undefined;
  const goal =
    goalId === null
      ? undefined
      : goalChosen?.id === goalId
        ? goalChosen
        : props.goal?.id === goalId
          ? props.goal
          : undefined;
  // One the task is read with who is not among those offered is shown as they are, and refused
  // by the console only where named anew. One who may no longer work in the project is read as
  // nobody, and stays who they are where nobody else is named.
  const reviewer =
    reviewerId === null
      ? undefined
      : reviewerChosen?.id === reviewerId
        ? reviewerChosen
        : (task?.reviewer ?? undefined);
  const held = <span className="sc-muted">&hellip;</span>;
  const categories = props.categories ?? [];
  const datesInOrder = startsOn === "" || dueOn === "" || startsOn <= dueOn;
  // What the console refused of the reviewer is said at the reviewer's field, where it is
  // put right, and what it refused of anything else under the form as before.
  const reviewerRefused = props.reviewers !== undefined && refusesReviewer(props.error, words);
  const reviewerErrorId = useId();
  // The field takes the focus once its refusal is said: in a long form, on a phone above all,
  // the press on Save at its end would else seem to have done nothing.
  const reviewerField = useRefocus<HTMLDivElement>();
  const refocusReviewer = reviewerField.focus;
  // Each time it is refused anew: the page clears what went wrong before it asks again.
  useEffect(() => {
    if (reviewerRefused) {
      refocusReviewer();
    }
  }, [reviewerRefused, refocusReviewer]);

  return (
    <form className="sc-form" onSubmit={submit}>
      {/* The text first, then a part under its title for each thing the task is set by, as a
          tracker of work has them: how it stands, who, when, and where it belongs; a line each. */}
      <div className="sc-form-part">
        <label className="sc-field">
          <span className="sc-field-label">{form.title}</span>
          <input
            className="sc-input"
            value={title}
            placeholder={form.titlePlaceholder}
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
            rows={6}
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
              onChange={(event) => change({ state: event.target.value as typeof state })}
            >
              {TASK_STATES.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {words.vocabulary.state[candidate]}
                </option>
              ))}
            </select>
          </label>
          <label className="sc-field">
            <span className="sc-field-label">{form.priority}</span>
            <select
              className="sc-input"
              value={priority}
              onChange={(event) => change({ priority: event.target.value as typeof priority })}
            >
              {TASK_PRIORITIES.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {words.vocabulary.priority[candidate]}
                </option>
              ))}
            </select>
          </label>
          {categories.length > 0 && (
            <label className="sc-field">
              <span className="sc-field-label">{form.category}</span>
              <select
                className="sc-input"
                value={category}
                onChange={(event) => change({ category: event.target.value })}
              >
                <option value="">{form.noCategory}</option>
                {categories.map((candidate) => (
                  <option key={candidate.key} value={candidate.key}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </section>
      {/* Who: those at work on it, and who judges it. */}
      <section className="sc-form-part" aria-label={form.parts.people}>
        <h2 className="sc-section-title">{form.parts.people}</h2>
        <div className="sc-field-row">
          <fieldset className="sc-field">
            <legend className="sc-field-label">{form.workers}</legend>
            <div className="sc-chips">
              {chosenWorkers.map((person) => (
                <Chip
                  key={person.id}
                  onRemove={() => change({ workerIds: workerIds.filter((id) => id !== person.id) })}
                  removeLabel={`${words.common.remove}: ${shownName(person, words.people.removed)}`}
                >
                  <PersonChip person={person} />
                </Chip>
              ))}
              {otherPeople.length > 0 && workerIds.length < MAX_WORKERS ? (
                <Picker
                  className="sc-picker-add"
                  value={undefined}
                  search={peopleSearch(otherPeople)}
                  keyOf={(person) => person.id}
                  render={(person) => <PersonChip person={person} size="sm" />}
                  renderOption={(person) => <PersonOption person={person} />}
                  label={form.addWorker}
                  placeholder={form.addWorker}
                  onChange={(person) => {
                    if (person !== undefined) {
                      change({ workerIds: [...workerIds, person.id] });
                    }
                  }}
                />
              ) : (
                chosenWorkers.length === 0 && (
                  <span className="sc-muted">{words.common.nobody}</span>
                )
              )}
            </div>
          </fieldset>
          {props.reviewers !== undefined && (
            <div className="sc-field" ref={reviewerField.ref}>
              <span className="sc-field-label">{form.reviewer}</span>
              <Picker
                value={reviewer}
                search={peopleSearch(props.reviewers)}
                keyOf={(person) => person.id}
                render={(person) => <PersonChip person={person} size="sm" />}
                renderOption={(person) => <PersonOption person={person} />}
                label={form.reviewer}
                placeholder={form.chooseReviewer}
                disabled={props.busy}
                errorId={reviewerRefused ? reviewerErrorId : undefined}
                onChange={(chosen) => {
                  setReviewerChosen(chosen);
                  change({ reviewerId: chosen?.id ?? null });
                }}
              />
              {reviewerRefused ? (
                <p id={reviewerErrorId} className="sc-form-error" role="alert">
                  {props.error}
                </p>
              ) : (
                <p className="sc-field-hint">{form.reviewerHint}</p>
              )}
            </div>
          )}
        </div>
      </section>
      {/* When: the two days of its plan. */}
      <section className="sc-form-part" aria-label={form.parts.dates}>
        <h2 className="sc-section-title">{form.parts.dates}</h2>
        <div className="sc-field-row">
          <label className="sc-field">
            <span className="sc-field-label">{form.startsOn}</span>
            <input
              className="sc-input"
              type="date"
              value={startsOn}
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
      {/* Where it belongs: the goal it works towards, the task it is part of, and its links. */}
      <section className="sc-form-part" aria-label={form.parts.related}>
        <h2 className="sc-section-title">{form.parts.related}</h2>
        {(props.findGoals !== undefined || props.findTasks !== undefined) && (
          <div className="sc-field-row">
            {props.findGoals !== undefined && (
              <div className="sc-field">
                <span className="sc-field-label">{form.goal}</span>
                <Picker
                  value={goal}
                  held={goalId === null ? undefined : held}
                  search={props.findGoals}
                  keyOf={(candidate) => candidate.id}
                  render={goalLabel}
                  label={form.goal}
                  placeholder={form.searchGoals}
                  disabled={props.busy}
                  onChange={(chosen) => {
                    setGoalChosen(chosen);
                    change({ goalId: chosen?.id ?? null });
                  }}
                />
              </div>
            )}
            {props.findTasks !== undefined && (
              <div className="sc-field">
                <span className="sc-field-label">{form.partOf}</span>
                <Picker
                  value={parent}
                  held={parentId === null ? undefined : held}
                  search={props.findTasks}
                  keyOf={(candidate) => candidate.id}
                  render={taskLabel}
                  label={form.partOf}
                  placeholder={form.searchTasks}
                  disabled={props.busy}
                  exclude={(candidate) => candidate.id === task?.id}
                  onChange={(chosen) => {
                    setParentChosen(chosen);
                    change({ parentId: chosen?.id ?? null });
                  }}
                />
              </div>
            )}
          </div>
        )}
        <fieldset className="sc-field sc-links">
          <legend className="sc-field-label">{form.links}</legend>
          {links.map((link, index) => (
            // Drafts have no identity of their own; their position is what tells them apart.
            // biome-ignore lint/suspicious/noArrayIndexKey: ordered drafts without ids
            <div key={index} className="sc-link-row">
              <input
                className="sc-input"
                type="url"
                placeholder="https://"
                pattern="https://.*"
                maxLength={MAX_URL_LENGTH}
                value={link.url}
                onChange={(event) =>
                  change({
                    links: links.map((entry, at) =>
                      at === index ? { ...entry, url: event.target.value } : entry,
                    ),
                  })
                }
              />
              <input
                className="sc-input"
                placeholder={form.label}
                maxLength={MAX_LINK_LABEL_LENGTH}
                value={link.label}
                onChange={(event) =>
                  change({
                    links: links.map((entry, at) =>
                      at === index ? { ...entry, label: event.target.value } : entry,
                    ),
                  })
                }
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => change({ links: links.filter((_, at) => at !== index) })}
              >
                {words.common.remove}
              </Button>
            </div>
          ))}
          {links.length < MAX_LINKS && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => change({ links: [...links, { url: "", label: "" }] })}
            >
              {form.addLink}
            </Button>
          )}
        </fieldset>
      </section>
      {props.error !== undefined && !reviewerRefused && (
        <p className="sc-form-error" role="alert">
          {props.error}
        </p>
      )}
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={props.busy === true || title.trim() === "" || !datesInOrder}
        >
          {task === undefined ? form.write : words.common.save}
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
