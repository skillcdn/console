import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  MAX_BODY_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_OPTION_LABEL_LENGTH,
  type RestAnswerInput,
  type RestDecision,
  type RestDecisionFile,
  type RestDecisionPatch,
  type RestPerson,
  type RestTask,
  shownAgent,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { DecidersField } from "./decision-form.js";
import { isPicture, namedPicture } from "./files.js";
import { Markdown, useMarkdown } from "./markdown.js";
import { Pager, pageOf, RECORD_PAGE_SIZE } from "./paged.js";
import { Lightbox, PictureThumb, thumbOf, usePicture } from "./pictures.js";
import { Badge, Button, cx, formatBytes, PersonChip, personName, shownName, Time } from "./ui.js";

// The decisions: the ones that wait, each a card with the way to answer it, since they are what
// a person came for; and the ones answered, the record, a row each, since they are read back
// rarely and looked up by what was asked. Each decision is a record (ADR-0009) of its context,
// its answer with the rationale, and what followed, read on its own page. Each component takes
// its data as props and nothing from the network.

/** How a decision that waits is addressed anew (ADR-0096), where a page lets it be. */
export interface DecisionAddressing {
  /** Who may be named: those who may work in the decision's project, given, or read when the form opens. */
  readonly people: readonly RestPerson[] | (() => Promise<readonly RestPerson[]>);
  /** Whoever is looking, marked among them. */
  readonly me?: RestPerson | undefined;
  /** Called with everyone the decision is for from now on, in the order named. */
  readonly onAddress: (decision: RestDecision, deciders: readonly RestPerson[]) => void;
}

export interface DecisionCardProps {
  readonly decision: RestDecision;
  /** The task the decision is about, when it is about one and the page knows it. */
  readonly task?: RestTask | undefined;
  readonly taskHref?: ((task: RestTask) => string) | undefined;
  /** Where a document the decision links to is read, by its path. */
  readonly docHref?: ((path: string) => string) | undefined;
  /** Where the decision's own page is; given, the question leads to it. */
  readonly href?: string | undefined;
  /** The project the decision is in, named where a page shows the decisions of several. */
  readonly project?: React.ReactNode;
  /** Where a file put on the decision is read, by its id (ADR-0055); left out, the files are named and not linked. */
  readonly fileHref?: ((fileId: string) => string) | undefined;
  /** Called with the person's answer. Left out, a waiting decision cannot be answered here. */
  readonly onAnswer?: ((decision: RestDecision, input: RestAnswerInput) => void) | undefined;
  /** Called to grow the record, with what followed. Left out, it cannot be written here. */
  readonly onUpdate?: ((decision: RestDecision, patch: RestDecisionPatch) => void) | undefined;
  /** How the decision is addressed anew while it waits (ADR-0096). Left out, whom it is for cannot be changed here. */
  readonly addressing?: DecisionAddressing | undefined;
  readonly busy?: boolean | undefined;
}

/** The word beside who answered: through their agent, when the answer came that way (ADR-0056). */
function answeredWord(words: ReturnType<typeof useWords>, agent: string | null) {
  return agent === null
    ? words.decisions.answeredBy
    : words.decisions.answeredThrough(shownAgent(agent, words.people.anAgent));
}

/** The names of everyone a decision is addressed to, one after another. */
export function deciderNames(decision: RestDecision, removed?: string): string {
  return decision.deciders
    .map((person) => (removed === undefined ? personName(person) : shownName(person, removed)))
    .join(", ");
}

/**
 * Who asked, and when: the person, through their agent when a run asked; and whom the decision
 * is for, where that is not the asker alone (ADR-0042, ADR-0057).
 */
function Asked(props: { readonly decision: RestDecision; readonly day?: boolean }) {
  const words = useWords();
  const { decision } = props;
  const { deciders } = decision;
  const addressed = deciders.some((person) => person.id !== decision.raisedBy.id);
  return (
    <>
      <PersonChip person={decision.raisedBy} />{" "}
      {decision.run === null
        ? words.decisions.asked
        : words.decisions.askedThrough(shownAgent(decision.run.agent, words.people.anAgent))}{" "}
      <Time iso={decision.createdAt} precision={props.day === true ? "day" : "minute"} />
      {addressed && (
        <span className="sc-decision-for">
          <span className="sc-visually-hidden">
            {words.decisions.peopleLabel(
              shownName(decision.raisedBy, words.people.removed),
              deciderNames(decision, words.people.removed),
            )}
          </span>
          <span className="sc-decision-arrow" aria-hidden="true">
            →
          </span>{" "}
          {deciders.map((person) => (
            <PersonChip key={person.id} person={person} />
          ))}
        </span>
      )}
    </>
  );
}

/** What was chosen: the option's label, marked when it is the person's own answer. */
function Chosen(props: { readonly decision: RestDecision }) {
  const words = useWords();
  const { decision } = props;
  const chosen = decision.options.find((option) => option.id === decision.answer?.option);
  return (
    <>
      <span>{chosen?.label ?? decision.answer?.option ?? ""}</span>
      {chosen?.own === true && <Badge>{words.decisions.ownAnswer}</Badge>}
    </>
  );
}

/**
 * The way to answer: one of the options, or a line of one's own, which is chosen by writing
 * on it; and a word about either.
 */
function AnswerForm(props: {
  readonly decision: RestDecision;
  readonly onAnswer: (decision: RestDecision, input: RestAnswerInput) => void;
  readonly busy: boolean | undefined;
  /** What else may be done with the decision, beside answering it. */
  readonly aside?: ReactNode;
}) {
  const words = useWords();
  const { decision } = props;
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [own, setOwn] = useState(false);
  const [ownText, setOwnText] = useState("");
  const [note, setNote] = useState("");
  // Which text of the question the answer was chosen under: the text above is drawn anew while a
  // note is written, and the answer is to the one it was chosen under.
  const [revision, setRevision] = useState<number | undefined>(undefined);
  const chooseOwn = () => {
    if (!own) {
      setRevision(undefined);
    }
    setOwn(true);
    setChosen(undefined);
  };
  const answer: RestAnswerInput | undefined = own
    ? ownText.trim().length > 0
      ? { own: ownText.trim() }
      : undefined
    : chosen === undefined
      ? undefined
      : { option: chosen };
  // Taken from what is drawn once something is chosen, and again once an answer was refused,
  // which shows what is asked by then.
  if (answer !== undefined && revision === undefined && props.busy !== true) {
    setRevision(decision.revision ?? 0);
  }
  const name = `decision-${decision.id}`;
  return (
    <form
      className="sc-answer-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (answer !== undefined) {
          props.onAnswer(decision, {
            ...answer,
            ...(note.trim() === "" ? {} : { note: note.trim() }),
            // Where something else is asked by now, the console refuses the answer.
            ...(revision === undefined ? {} : { revision }),
          });
          setRevision(undefined);
        }
      }}
    >
      <div className="sc-options-list" role="radiogroup" aria-label={words.decisions.options}>
        {decision.options.map((option) => (
          <label
            key={option.id}
            className={cx("sc-option", chosen === option.id && "sc-option-chosen")}
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={chosen === option.id}
              onChange={() => {
                setChosen(option.id);
                setOwn(false);
                setRevision(undefined);
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
        <label className={cx("sc-option", "sc-option-own", own && "sc-option-chosen")}>
          <input type="radio" name={name} value="own" checked={own} onChange={chooseOwn} />
          <span>{words.decisions.own}</span>
          <input
            className="sc-input"
            aria-label={words.decisions.own}
            placeholder={words.decisions.ownPlaceholder}
            maxLength={MAX_OPTION_LABEL_LENGTH}
            value={ownText}
            onFocus={chooseOwn}
            onChange={(event) => {
              setOwnText(event.target.value);
              chooseOwn();
            }}
          />
        </label>
      </div>
      {/* A word to add is asked for once an answer is chosen: until then a waiting decision is
          its question and its options, and a page of them is short enough to read down. */}
      {(chosen !== undefined || own) && (
        <input
          className="sc-input"
          placeholder={words.decisions.notePlaceholder}
          maxLength={MAX_NOTE_LENGTH}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      )}
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={answer === undefined || props.busy === true}
        >
          {words.decisions.answer}
        </Button>
        {props.aside}
      </div>
    </form>
  );
}

/**
 * Whom a decision that waits is for, said anew (ADR-0096): those it is for now, to take out and
 * to add to, and nothing sent until it is saved, so that one hand-over is one event. The people
 * who may be named are the page's, or read when the form opens.
 */
export function DecisionAddressForm(props: {
  readonly decision: RestDecision;
  readonly addressing: DecisionAddressing;
  readonly busy: boolean | undefined;
  readonly onDone: () => void;
}) {
  const words = useWords();
  const { decision, addressing } = props;
  const before = decision.deciders;
  const [deciders, setDeciders] = useState<readonly RestPerson[]>(before);
  const [read, setRead] = useState<readonly RestPerson[] | undefined>(undefined);
  const [problem, setProblem] = useState(false);
  // Read once, when the form opens: a page may hand a new function with every drawing.
  const source = useRef(addressing.people);
  useEffect(() => {
    const load = source.current;
    if (typeof load !== "function") {
      return;
    }
    let live = true;
    load().then(
      (people) => {
        if (live) {
          setRead(people);
        }
      },
      () => {
        if (live) {
          setProblem(true);
        }
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const people = typeof addressing.people === "function" ? read : addressing.people;
  const changed =
    deciders.length !== before.length ||
    deciders.some((person, index) => person.id !== before[index]?.id);
  return (
    <form
      className="sc-address-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (deciders.length > 0 && changed) {
          addressing.onAddress(decision, deciders);
        }
        props.onDone();
      }}
    >
      <DecidersField
        value={deciders}
        onChange={setDeciders}
        people={people ?? []}
        me={addressing.me}
        placeholder={words.decisions.addressNobody}
        hint={words.decisions.addressHint}
        busy={props.busy === true || people === undefined}
      />
      {problem && (
        <p className="sc-form-error" role="alert">
          {words.decisions.peopleNotLoaded}
        </p>
      )}
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={props.busy === true || deciders.length === 0 || !changed}
        >
          {words.common.save}
        </Button>
        <Button variant="ghost" size="sm" onClick={props.onDone}>
          {words.common.cancel}
        </Button>
      </div>
    </form>
  );
}

/** What followed the decision: shown, and written or changed by whoever may. */
function Outcome(props: {
  readonly decision: RestDecision;
  readonly docHref: ((path: string) => string) | undefined;
  readonly onUpdate: ((decision: RestDecision, patch: RestDecisionPatch) => void) | undefined;
  readonly busy: boolean | undefined;
}) {
  const words = useWords();
  const { decision } = props;
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState(decision.outcome ?? "");
  if (decision.outcome === null && props.onUpdate === undefined) {
    return null;
  }
  return (
    <section className="sc-decision-section" aria-label={words.decisions.whatFollowed}>
      <h4 className="sc-decision-label sc-eyebrow">{words.decisions.whatFollowed}</h4>
      {writing ? (
        <form
          className="sc-outcome-form"
          onSubmit={(event) => {
            event.preventDefault();
            props.onUpdate?.(decision, { outcome: draft });
            setWriting(false);
          }}
        >
          <textarea
            className="sc-input sc-textarea"
            value={draft}
            maxLength={MAX_BODY_LENGTH}
            rows={4}
            placeholder={words.decisions.outcomePlaceholder}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="sc-form-actions">
            <Button type="submit" variant="primary" size="sm" disabled={props.busy === true}>
              {words.common.save}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setWriting(false)}>
              {words.common.cancel}
            </Button>
          </div>
        </form>
      ) : (
        <>
          {decision.outcome === null ? (
            <p className="sc-muted">{words.decisions.nothingWritten}</p>
          ) : (
            <>
              <Markdown source={decision.outcome} docHref={props.docHref} />
              {decision.outcomeBy !== null && decision.outcomeAt !== null && (
                <p className="sc-decision-meta">
                  <PersonChip person={decision.outcomeBy} />{" "}
                  {decision.outcomeAgent === null
                    ? words.decisions.wroteWhatFollowed
                    : words.decisions.wroteWhatFollowedThrough(
                        shownAgent(decision.outcomeAgent, words.people.anAgent),
                      )}{" "}
                  <Time iso={decision.outcomeAt} />
                </p>
              )}
            </>
          )}
          {props.onUpdate !== undefined && (
            <Button
              variant="ghost"
              size="sm"
              disabled={props.busy === true}
              onClick={() => {
                setDraft(decision.outcome ?? "");
                setWriting(true);
              }}
            >
              {decision.outcome === null
                ? words.decisions.writeWhatFollowed
                : words.decisions.changeIt}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

export function DecisionCard(props: DecisionCardProps) {
  const words = useWords();
  const { decision, task } = props;
  const answered = decision.answer !== null;
  // What an agent account asks for a cost is for its supervisors, and whom they named (ADR-0374):
  // whoever may not answer is told whom it waits for, and is offered nothing to press.
  const theirs = decision.cost?.mayAnswer === false;
  const onAnswer = theirs ? undefined : props.onAnswer;
  // A plugin's decision stays as the plugin addressed it (ADR-0096), so the way is not offered.
  const addressing = answered || theirs || decision.plugin !== null ? undefined : props.addressing;
  const [addressingNow, setAddressingNow] = useState(false);
  const handOn = addressing !== undefined && (
    <Button
      variant="ghost"
      size="sm"
      disabled={props.busy === true}
      onClick={() => setAddressingNow(true)}
    >
      {words.decisions.changeDeciders}
    </Button>
  );
  // The files put on the decision (ADR-0055): a picture the context names by its file name is
  // shown where the text puts it, or led to by a link; the rest follow the context, pictures in
  // place and everything else as a link.
  const { files } = decision;
  const pictures = usePicture();
  const hrefOf = (file: RestDecisionFile) => props.fileHref?.(file.id);
  const named = (source: string): string | undefined => {
    const file = namedPicture(files, source);
    return file === undefined ? undefined : hrefOf(file);
  };
  const { text, shown } = useMarkdown({
    source: decision.body,
    docHref: props.docHref,
    fileSrc: named,
    onOpenPicture: pictures.open,
  });
  const following = files.filter((file) => !shown.has(hrefOf(file) ?? ""));

  return (
    <article
      id={decision.id}
      className={cx("sc-panel", "sc-decision", answered && "sc-decision-answered")}
    >
      <header>
        <h3 className="sc-decision-question">
          {props.href === undefined ? (
            decision.question
          ) : (
            <a href={props.href}>{decision.question}</a>
          )}
        </h3>
        <p className="sc-decision-meta">
          <Asked decision={decision} />
          {task !== undefined && (
            <>
              {" "}
              {words.decisions.about}{" "}
              {props.taskHref === undefined ? (
                <span>
                  #{task.number} {task.title}
                </span>
              ) : (
                <a href={props.taskHref(task)}>
                  #{task.number} {task.title}
                </a>
              )}
            </>
          )}
          {props.project}
        </p>
      </header>
      {decision.cost !== undefined && (
        <section className="sc-decision-section" aria-label={words.decisions.cost.title}>
          <h4 className="sc-decision-label sc-eyebrow">{words.decisions.cost.title}</h4>
          <p>{decision.cost.for}</p>
          {!answered && <p className="sc-small sc-muted">{words.decisions.cost.answerers}</p>}
        </section>
      )}
      {decision.body.length > 0 && (
        <section className="sc-decision-section" aria-label={words.decisions.context}>
          <h4 className="sc-decision-label sc-eyebrow">{words.decisions.context}</h4>
          {text}
        </section>
      )}
      {following.length > 0 && (
        <section className="sc-decision-section" aria-label={words.decisions.files}>
          <h4 className="sc-decision-label sc-eyebrow">{words.decisions.files}</h4>
          <ul className="sc-small sc-decision-files">
            {following.map((attached) => {
              const href = hrefOf(attached);
              const { file } = attached;
              if (href !== undefined && isPicture(file.contentType)) {
                return (
                  <li key={attached.id} className="sc-decision-picture">
                    <PictureThumb
                      picture={{
                        src: href,
                        thumb: thumbOf(href),
                        alt: words.decisions.picture(file.name),
                        name: file.name,
                        size: file.size,
                      }}
                      onOpen={pictures.open}
                    />
                    <span className="sc-muted">
                      {file.name}, {formatBytes(file.size)}
                    </span>
                  </li>
                );
              }
              return (
                <li key={attached.id}>
                  {href === undefined ? (
                    <span>{file.name}</span>
                  ) : (
                    <a href={href} rel="nofollow ugc">
                      {file.name}
                    </a>
                  )}{" "}
                  <span className="sc-muted">{formatBytes(file.size)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {decision.answer !== null ? (
        <div className="sc-answer">
          <p className="sc-answer-option">
            <Chosen decision={decision} />
          </p>
          {decision.answer.note !== null && (
            <div className="sc-answer-note sc-note">
              <Markdown source={decision.answer.note} docHref={props.docHref} />
            </div>
          )}
          <p className="sc-decision-meta">
            <PersonChip person={decision.answer.by} /> {answeredWord(words, decision.answer.agent)}{" "}
            <Time iso={decision.answer.at} />
          </p>
        </div>
      ) : addressing !== undefined && addressingNow ? (
        <DecisionAddressForm
          decision={decision}
          addressing={addressing}
          busy={props.busy}
          onDone={() => setAddressingNow(false)}
        />
      ) : onAnswer === undefined ? (
        <>
          <p className="sc-decision-waiting">
            {words.decisions.waitingFor(deciderNames(decision, words.people.removed))}
          </p>
          {handOn !== false && <div className="sc-form-actions">{handOn}</div>}
        </>
      ) : (
        <AnswerForm decision={decision} onAnswer={onAnswer} busy={props.busy} aside={handOn} />
      )}
      {answered && (
        <Outcome
          decision={decision}
          docHref={props.docHref}
          onUpdate={props.onUpdate}
          busy={props.busy}
        />
      )}
      <Lightbox picture={pictures.shown} onClose={pictures.close} />
    </article>
  );
}

export interface DecisionListProps {
  /** The decisions of the page: those that wait, as cards, and, without `record`, the answered too. */
  readonly decisions: readonly RestDecision[];
  /**
   * The record read a page at a time: the page `page` of the answered decisions, and how many
   * they are. Left out, the answered among `decisions` are the record, whose pages turn here.
   */
  readonly record?: { readonly items: readonly RestDecision[]; readonly total: number } | undefined;
  /** The tasks the decisions may be about, by id, for the cards to name them. */
  readonly tasks: ReadonlyMap<string, RestTask>;
  readonly taskHref?: ((task: RestTask) => string) | undefined;
  readonly docHref?: ((path: string) => string) | undefined;
  /** Where a file put on a decision is read, by its id (ADR-0055). */
  readonly fileHref?: ((fileId: string) => string) | undefined;
  /** Where each decision's own page is. */
  readonly decisionHref?: ((decision: RestDecision) => string) | undefined;
  /** The page of the record shown, from 1, and where each page is (ADR-0010); left out, the record turns its pages in place. */
  readonly page?: number | undefined;
  readonly pageHref?: ((page: number) => string) | undefined;
  readonly onAnswer?: ((decision: RestDecision, input: RestAnswerInput) => void) | undefined;
  readonly onUpdate?: ((decision: RestDecision, patch: RestDecisionPatch) => void) | undefined;
  /** How a waiting decision is addressed anew (ADR-0096). */
  readonly addressing?: DecisionAddressing | undefined;
  readonly busy?: boolean | undefined;
  readonly empty?: React.ReactNode;
}

export interface DecisionLogProps {
  /** The decisions answered, newest first. */
  readonly decisions: readonly RestDecision[];
  readonly tasks?: ReadonlyMap<string, RestTask> | undefined;
  readonly taskHref?: ((task: RestTask) => string) | undefined;
  /** Where each decision's own page is, with its context, its rationale and what followed. */
  readonly decisionHref?: ((decision: RestDecision) => string) | undefined;
  /** Where a document the word given with an answer links to is read, by its path. */
  readonly docHref?: ((path: string) => string) | undefined;
  /** The page shown, from 1; the first when left out, the last for one past the end. Read with `pageHref`. */
  readonly page?: number | undefined;
  /**
   * How many the record holds where `decisions` is the page shown, read a page at a time; left
   * out, `decisions` is the whole record, and the pages are turned over it.
   */
  readonly total?: number | undefined;
  /** Where each page of the record is, so that a page has an address; left out, the pages turn in place. */
  readonly pageHref?: ((page: number) => string) | undefined;
  /**
   * Whether `decisions` is shown whole, with no pages to turn: for a record that grows by a
   * press where it is shown, which says there how many are left (ADR-0291).
   */
  readonly whole?: boolean | undefined;
  /** The project a decision is in, named where the record holds the decisions of several. */
  readonly projectOf?: ((decision: RestDecision) => React.ReactNode) | undefined;
}

/** One row of the record: what was asked, by whom and when; what was answered, with the word given, by whom and when. */
function RecordRow(props: {
  readonly decision: RestDecision;
  readonly task: RestTask | undefined;
  readonly taskHref: ((task: RestTask) => string) | undefined;
  readonly href: string | undefined;
  readonly docHref: ((path: string) => string) | undefined;
  readonly project?: React.ReactNode;
}) {
  const words = useWords();
  const { decision, task } = props;
  const { answer } = decision;
  return (
    <li className="sc-sheet sc-small sc-decision-record-row">
      <div className="sc-decision-record-asked">
        <p className="sc-decision-record-question">
          {props.href === undefined ? (
            decision.question
          ) : (
            <a href={props.href}>{decision.question}</a>
          )}
          {task !== undefined &&
            (props.taskHref === undefined ? (
              <span className="sc-card-number">#{task.number}</span>
            ) : (
              <a className="sc-card-number" href={props.taskHref(task)}>
                #{task.number}
              </a>
            ))}
        </p>
        <p className="sc-decision-record-meta sc-fine">
          <Asked decision={decision} day />
          {props.project}
        </p>
      </div>
      {answer !== null && (
        <div className="sc-decision-record-answer">
          <p className="sc-decision-record-chosen">
            <Chosen decision={decision} />
          </p>
          {answer.note !== null && (
            <div className="sc-decision-record-note sc-muted">
              <Markdown source={answer.note} docHref={props.docHref} />
            </div>
          )}
          <p className="sc-decision-record-meta sc-fine">
            <PersonChip person={answer.by} /> {answeredWord(words, answer.agent)}{" "}
            <Time iso={answer.at} precision="day" />
          </p>
        </div>
      )}
    </li>
  );
}

/**
 * The record: one row per decision answered, what was asked and by whom, what was chosen with
 * the word given and by whom; twenty to a page, the page named by the address or turned here,
 * or every row given, where whoever shows it reads on by itself.
 */
export function DecisionLog(props: DecisionLogProps) {
  const words = useWords();
  const [turned, setTurned] = useState(1);
  const asked = props.pageHref === undefined ? turned : props.page;
  const total = props.total ?? props.decisions.length;
  const { shown, page, pages } =
    props.whole === true
      ? { shown: props.decisions, page: 1, pages: 1 }
      : props.total === undefined
        ? pageOf(props.decisions, asked, RECORD_PAGE_SIZE)
        : {
            shown: props.decisions,
            page: asked ?? 1,
            pages: Math.max(1, Math.ceil(props.total / RECORD_PAGE_SIZE)),
          };
  return (
    <>
      <ol className="sc-decision-record" aria-label={words.decisions.record}>
        {shown.map((decision) => (
          <RecordRow
            key={decision.id}
            decision={decision}
            task={decision.taskId === null ? undefined : props.tasks?.get(decision.taskId)}
            taskHref={props.taskHref}
            href={props.decisionHref?.(decision)}
            docHref={props.docHref}
            project={props.projectOf?.(decision)}
          />
        ))}
      </ol>
      <Pager
        page={page}
        pages={pages}
        total={total}
        pageSize={RECORD_PAGE_SIZE}
        pageHref={props.pageHref}
        onPage={setTurned}
      />
    </>
  );
}

export function DecisionList(props: DecisionListProps) {
  const words = useWords();
  const waiting = props.decisions.filter((decision) => decision.answer === null);
  const answered =
    props.record?.items ?? props.decisions.filter((decision) => decision.answer !== null);
  const answeredCount = props.record?.total ?? answered.length;
  const card = (decision: RestDecision) => (
    <DecisionCard
      key={decision.id}
      decision={decision}
      task={decision.taskId === null ? undefined : props.tasks.get(decision.taskId)}
      taskHref={props.taskHref}
      docHref={props.docHref}
      fileHref={props.fileHref}
      href={props.decisionHref?.(decision)}
      onAnswer={props.onAnswer}
      onUpdate={props.onUpdate}
      addressing={props.addressing}
      busy={props.busy}
    />
  );
  return (
    <div className="sc-decisions">
      <section aria-label={words.decisions.waiting}>
        <h2 className="sc-section-title">
          {words.decisions.waiting} <span className="sc-column-count">{waiting.length}</span>
        </h2>
        {waiting.length === 0 ? (props.empty ?? null) : waiting.map(card)}
      </section>
      {answeredCount > 0 && (
        <section aria-label={words.decisions.answered}>
          <h2 className="sc-section-title">
            {words.decisions.record} <span className="sc-column-count">{answeredCount}</span>
          </h2>
          <DecisionLog
            decisions={answered}
            total={props.record?.total}
            tasks={props.tasks}
            taskHref={props.taskHref}
            decisionHref={props.decisionHref}
            docHref={props.docHref}
            page={props.page}
            pageHref={props.pageHref}
          />
        </section>
      )}
    </div>
  );
}
