import type { ReactNode } from "react";
import {
  decisionFilePath,
  type RestAnswerInput,
  type RestDecision,
  type RestMyDecisions,
  type RestReachedDecision,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { type DecisionAddressing, DecisionCard, DecisionLog } from "./decision-list.js";
import { RECORD_PAGE_SIZE, ShowMore } from "./paged.js";
import { ProjectMark } from "./projects.js";

// A person's decisions (ADR-0042), across the projects they may see, laid out as a project's
// decisions page is: in the first column the decisions that wait for their answer, as cards
// answered here, and under them the decisions they asked of someone else, as cards that say
// whom they wait for; in the second the record, the answered ones of both kinds, the last
// answered first. Each of the three is a list of its own (ADR-0291): its number is how many
// there are of it, and the way to more stands under it while it has more and reads on in it.
// Every card and row names the project, and who asked and who answers, as the cards do
// everywhere. Takes its data as props and nothing from the network; the page reads more when
// asked. A decision here may be in a project the person may not see (ADR-0068), so the files
// put on it are read at the decision's own address, which serves them to whoever the decision
// reaches, and not at the project's.

/** One part of a person's decisions, a page at a time. */
export interface DecisionsPage {
  readonly items: RestMyDecisions["items"];
  /** Whether there is more after what is shown; `onMore` reads it. */
  readonly more?: boolean | undefined;
  /**
   * How many there are after what is shown, as the console counts them (ADR-0275): the way to
   * them says it, and how many a press reads. Given, `more` is not looked at.
   */
  readonly rest?: number | undefined;
  /** How many a press reads, where that is not `RECORD_PAGE_SIZE`: the record reads a page of each kind. */
  readonly step?: number | undefined;
  readonly onMore?: (() => void) | undefined;
}

/**
 * A page of one kind of decisions as a console's page holds it: how many are left, `0` for
 * none and `undefined` for more than a console from before counted. Said as `more` too, so that
 * where no count came the press still reads on, as "Show more".
 */
export function decisionsPageOf(read: {
  readonly items: RestMyDecisions["items"];
  readonly rest: number | undefined;
  readonly onMore: () => void;
}): DecisionsPage {
  return { items: read.items, rest: read.rest, more: read.rest !== 0, onMore: read.onMore };
}

/**
 * The record as a console's page holds it (ADR-0291): the answered ones of both kinds, read as
 * the two lists the console keeps, as one. What is left is what both have left, and a press
 * reads a page of each that has more, which is how many the way to more says it shows.
 */
export function recordPageOf(
  reads: readonly {
    readonly items: RestMyDecisions["items"];
    readonly rest: number | undefined;
    readonly onMore: () => void;
  }[],
): DecisionsPage {
  const rests = reads.map((read) => read.rest);
  const counted = rests.every((rest) => rest !== undefined);
  const sum = (numbers: readonly (number | undefined)[]) =>
    numbers.reduce<number>((total, number) => total + (number ?? 0), 0);
  return {
    items: reads.flatMap((read) => read.items),
    rest: counted ? sum(rests) : undefined,
    more: rests.some((rest) => rest !== 0),
    step: counted ? sum(rests.map((rest) => Math.min(rest ?? 0, RECORD_PAGE_SIZE))) : undefined,
    onMore: () => {
      for (const read of reads) {
        if (read.rest !== 0) {
          read.onMore();
        }
      }
    },
  };
}

export interface MyDecisionsProps {
  /** The decisions addressed to the person that wait for their answer. */
  readonly addressed: DecisionsPage;
  /** The decisions the person asked of someone else that still wait. */
  readonly raised: DecisionsPage;
  /**
   * The record: the answered ones of both kinds (ADR-0291). Given, each of the three parts is a
   * list of its own, counted and read on by itself. Left out, as before 0.7.4, `addressed` and
   * `raised` hold the answered ones too: the record is those among them, each number is what
   * is shown, and the two ways to more read on in lists that hold both.
   */
  readonly record?: DecisionsPage | undefined;
  readonly decisionHref: (projectKey: string, decisionId: string) => string;
  /**
   * Where a file put on a decision is read (ADR-0055), by the project's key, the file's id and
   * the decision's; left out, at the decision's own address, `decisionFilePath`, which serves it
   * to whoever the decision reaches, in a project they may see or not (ADR-0068).
   */
  readonly fileHref?:
    | ((projectKey: string, fileId: string, decisionId: string) => string)
    | undefined;
  /** Called with the person's answer on a decision of theirs, in its project. Left out, a waiting decision is answered on its own page. */
  readonly onAnswer?:
    | ((projectKey: string, decision: RestDecision, input: RestAnswerInput) => void)
    | undefined;
  /** How a waiting decision is addressed anew (ADR-0096), by its project's key. Left out, whom one is for is changed on its project's pages. */
  readonly addressing?: ((projectKey: string) => DecisionAddressing) | undefined;
  readonly busy?: boolean | undefined;
}

type Item = RestMyDecisions["items"][number];

/** The project a decision is in, as the plate names one. */
function InProject(props: { readonly project: Item["project"] }) {
  const words = useWords();
  return (
    <span className="sc-task-row-project">
      <ProjectMark project={props.project} size="sm" /> {words.work.inProject(props.project.name)}
    </span>
  );
}

function More(props: { readonly page: DecisionsPage; readonly busy?: boolean | undefined }) {
  const { page } = props;
  if (page.onMore === undefined) {
    return null;
  }
  return (
    <ShowMore
      rest={page.rest ?? (page.more === true ? undefined : 0)}
      onMore={page.onMore}
      pageSize={page.step ?? RECORD_PAGE_SIZE}
      busy={props.busy}
    />
  );
}

export function MyDecisions(props: MyDecisionsProps) {
  const words = useWords();
  const own = words.myDecisions;
  const { onAnswer, fileHref } = props;
  // Each part shows what is its own of what it was handed: a console of before 0.7.4 answers
  // the answered ones with those that wait, whatever it was asked.
  const waiting = props.addressed.items.filter(({ decision }) => decision.answer === null);
  const asked = props.raised.items.filter(({ decision }) => decision.answer === null);
  const answered = new Map(
    (props.record?.items ?? [...props.addressed.items, ...props.raised.items])
      .filter(({ decision }) => decision.answer !== null)
      .map((item) => [item.decision.id, item]),
  );
  const record = [...answered.values()].sort((a, b) =>
    (b.decision.answer?.at ?? "").localeCompare(a.decision.answer?.at ?? ""),
  );
  const projectOf = new Map(record.map((item) => [item.decision.id, item.project]));
  /**
   * A part's number: how many there are of it, what is shown and what the console counts past
   * it; what is shown alone, where the lists are not the parts' own or nothing was counted.
   */
  const numberOf = (shown: number, page: DecisionsPage): number =>
    props.record === undefined ? shown : shown + (page.rest ?? 0);
  const card = (item: Item, answerable: boolean): ReactNode => (
    <DecisionCard
      key={item.decision.id}
      decision={item.decision}
      href={props.decisionHref(item.project.key, item.decision.id)}
      project={<InProject project={item.project} />}
      fileHref={(fileId) =>
        fileHref === undefined
          ? decisionFilePath(item.decision.id, fileId)
          : fileHref(item.project.key, fileId, item.decision.id)
      }
      onAnswer={
        answerable && onAnswer !== undefined
          ? (decision, input) => onAnswer(item.project.key, decision, input)
          : undefined
      }
      addressing={props.addressing?.(item.project.key)}
      busy={props.busy}
    />
  );
  return (
    <div className="sc-decisions">
      <div className="sc-decisions-waiting">
        <section aria-label={own.waiting}>
          <h2 className="sc-section-title">
            {own.waiting}{" "}
            <span className="sc-column-count">{numberOf(waiting.length, props.addressed)}</span>
          </h2>
          {waiting.length === 0 ? (
            <p className="sc-muted">{own.noneWaiting}</p>
          ) : (
            waiting.map((item) => card(item, true))
          )}
          <More page={props.addressed} busy={props.busy} />
        </section>
        <section aria-label={own.raised}>
          <h2 className="sc-section-title">
            {own.raised}{" "}
            <span className="sc-column-count">{numberOf(asked.length, props.raised)}</span>
          </h2>
          {asked.length === 0 ? (
            <p className="sc-muted">{own.noneRaised}</p>
          ) : (
            asked.map((item) => card(item, false))
          )}
          <More page={props.raised} busy={props.busy} />
        </section>
      </div>
      <section aria-label={words.decisions.record}>
        <h2 className="sc-section-title">
          {words.decisions.record}{" "}
          <span className="sc-column-count">
            {numberOf(record.length, props.record ?? { items: [] })}
          </span>
        </h2>
        {record.length === 0 ? (
          <p className="sc-muted">{own.noneAnswered}</p>
        ) : (
          <DecisionLog
            decisions={record.map((item) => item.decision)}
            whole={props.record !== undefined}
            decisionHref={(decision) =>
              props.decisionHref(projectOf.get(decision.id)?.key ?? "", decision.id)
            }
            projectOf={(decision) => {
              const project = projectOf.get(decision.id);
              return project === undefined ? undefined : <InProject project={project} />;
            }}
          />
        )}
        {props.record !== undefined && <More page={props.record} busy={props.busy} />}
      </section>
    </div>
  );
}

export interface ReachedDecisionProps {
  /** The decision as the person reaches it (ADR-0068): its project, the decision, and whether they may answer it. */
  readonly reached: RestReachedDecision;
  /** Called with the person's answer; the decision is answered here only where `mayAnswer` says they may. */
  readonly onAnswer?: ((decision: RestDecision, input: RestAnswerInput) => void) | undefined;
  /** How the decision is addressed anew while it waits (ADR-0096); offered only where `mayAnswer` says the person may answer it. */
  readonly addressing?: DecisionAddressing | undefined;
  readonly busy?: boolean | undefined;
}

/**
 * One decision wherever it is (ADR-0068), on its own page: the card with its project named, the
 * files put on it read at the decision's own address, since the project may be one the person
 * may not see, and the way to answer it where they may.
 */
export function ReachedDecision(props: ReachedDecisionProps) {
  const { reached } = props;
  const { decision } = reached;
  return (
    <DecisionCard
      decision={decision}
      project={<InProject project={reached.project} />}
      fileHref={(fileId) => decisionFilePath(decision.id, fileId)}
      onAnswer={reached.mayAnswer === true ? props.onAnswer : undefined}
      addressing={reached.mayAnswer === true ? props.addressing : undefined}
      busy={props.busy}
    />
  );
}
