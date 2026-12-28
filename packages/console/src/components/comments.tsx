import {
  type ClipboardEvent,
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  MAX_BODY_LENGTH,
  MAX_FILES_PER_COMMENT,
  type RestComment,
  type RestCommentFile,
  type RestDecision,
  type RestPerson,
  type RestRun,
  type RestTask,
  shownAgent,
  shownAgentName,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { errorWords } from "../use-action.js";
import { DecisionCard, type DecisionCardProps } from "./decision-list.js";
import { isPicture, namedPicture, placing, unusedName } from "./files.js";
import { useMarkdown } from "./markdown.js";
import { MentionField } from "./mention-field.js";
import { Lightbox, PictureThumb, thumbOf, usePicture } from "./pictures.js";
import { RunCard } from "./runs.js";
import { afterSent, afterTold, outcomeOf, takenBy, useRefocus } from "./taken.js";
import { Button, formatBytes, PersonChip, shownName, Time } from "./ui.js";

// The discussion on a task (ADR-0024): what people and agents said about it, each word with
// the files put in it, read in one thread with the runs on the task and the decisions about
// it, in the order they came. A picture is a thumbnail that opens large over the page. Takes
// its data as props and nothing from the network.

export interface CommentCardProps {
  readonly comment: RestComment;
  /** Where a file put in the comment is read: the project's address for it. Left out, a file is named and not linked. */
  readonly fileHref?: ((file: RestCommentFile) => string) | undefined;
  /** Where a document of the project is read, by its path, for the links in what was written. */
  readonly docHref?: ((path: string) => string) | undefined;
  /** Where an agent account's page is, by its handle, for one the comment names (ADR-0338). */
  readonly agentHref?: ((handle: string) => string) | undefined;
}

export function CommentCard(props: CommentCardProps) {
  const words = useWords();
  const { comment } = props;
  const pictures = usePicture();
  const hrefOf = (file: RestCommentFile) => props.fileHref?.(file);
  // A picture the text names by its file name is shown where the text puts it, or led to by a
  // link; the rest of the files follow the text, pictures in place and everything else as a link.
  const named = (source: string): string | undefined => {
    const file = namedPicture(comment.files, source);
    return file === undefined ? undefined : hrefOf(file);
  };
  const { text, shown } = useMarkdown({
    source: comment.body,
    docHref: props.docHref,
    fileSrc: named,
    onOpenPicture: pictures.open,
    mentions: comment.mentions,
    agentHref: props.agentHref,
  });
  const following = comment.files.filter((file) => !shown.has(hrefOf(file) ?? ""));
  return (
    <article
      className="sc-panel sc-panel-small sc-comment"
      aria-label={words.comments.label(shownName(comment.author, words.people.removed))}
      id={comment.id}
    >
      <header className="sc-comment-header">
        <PersonChip person={comment.author} />
        {comment.agent !== null && (
          <span
            className="sc-feed-agent"
            title={shownAgentName(comment.agent, words.people.anAgent)}
          >
            {words.feed.as(shownAgent(comment.agent, words.people.anAgent))}
          </span>
        )}
        <span className="sc-comment-meta sc-note">
          <Time iso={comment.createdAt} />
        </span>
      </header>
      {comment.body.trim().length > 0 && text}
      {following.length > 0 && (
        <ul className="sc-small sc-comment-files" aria-label={words.comments.files}>
          {following.map((attached) => {
            const href = hrefOf(attached);
            const { file } = attached;
            if (href !== undefined && isPicture(file.contentType)) {
              return (
                <li key={attached.id} className="sc-comment-picture">
                  <PictureThumb
                    picture={{
                      src: href,
                      thumb: thumbOf(href),
                      alt: words.comments.picture(file.name),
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
      )}
      <Lightbox picture={pictures.shown} onClose={pictures.close} />
    </article>
  );
}

/** What a comment form hands over: the word, and the files chosen or pasted. */
export interface CommentDraft {
  readonly body: string;
  readonly files: readonly File[];
}

export interface CommentFormProps {
  /**
   * Called with what was written. What it answers says whether the console took it, `false` or
   * a request that failed that it did not: the form then keeps the words and the files, and
   * says the failure at the words, where `false` leaves what went wrong to whoever answered it.
   */
  readonly onSubmit: (draft: CommentDraft) => unknown;
  /** What the form begins with: a comment begun before it was drawn. Nothing, where left out. */
  readonly draft?: CommentDraft | undefined;
  /** Told of what stands in the form whenever that changes, for whoever keeps it. */
  readonly onDraft?: ((draft: CommentDraft) => void) | undefined;
  /**
   * Who the comment may name (ADR-0338), whoever may work in the project but the reader: offered
   * as an `@` is typed. Left out, the form offers nobody.
   */
  readonly people?: readonly RestPerson[] | undefined;
  readonly busy?: boolean | undefined;
}

/**
 * What a form sent that the console has not answered yet, for a form drawn meanwhile with the
 * same words: `taken` says whether the console took them, once it answered.
 */
interface UnderWay {
  readonly sent: CommentDraft;
  readonly taken: Promise<boolean>;
}

export function CommentForm(props: CommentFormProps) {
  return <CommentFormDrawn {...props} />;
}

function CommentFormDrawn(props: CommentFormProps & { readonly underWay?: UnderWay | undefined }) {
  const pack = useWords();
  const words = pack.comments;
  const [body, setBody] = useState(props.draft?.body ?? "");
  const [files, setFiles] = useState<readonly File[]>(props.draft?.files ?? []);
  const { onDraft } = props;
  useEffect(() => onDraft?.({ body, files }), [body, files, onDraft]);
  // Words that were on their way when this form was drawn, sent by a form of the same task
  // drawn before it: once the console took them they are no draft here either. As it was when
  // the form was drawn, and no later: what this form sends itself it answers in `submit`.
  const [begun] = useState(props.underWay);
  useEffect(() => {
    if (begun === undefined) {
      return;
    }
    let drawn = true;
    void begun.taken.then((taken) => {
      if (drawn && taken) {
        setBody((current) => afterTold(current, begun.sent.body));
        setFiles((current) => afterSent(current, begun.sent.files, true));
      }
    });
    return () => {
      drawn = false;
    };
  }, [begun]);
  // What the console refused of the last word sent, said at the words until the next is sent.
  const [refused, setRefused] = useState<string | undefined>(undefined);
  const refusedId = useId();
  const box = useRefocus<HTMLTextAreaElement>();
  const empty = body.trim().length === 0 && files.length === 0;

  const add = (chosen: readonly File[]): File[] => {
    const added: File[] = [];
    let held = files;
    for (const file of chosen) {
      if (held.length >= MAX_FILES_PER_COMMENT) {
        break;
      }
      const name = unusedName(
        file.name,
        held.map((kept) => kept.name),
      );
      const kept = name === file.name ? file : new File([file], name, { type: file.type });
      held = [...held, kept];
      added.push(kept);
    }
    setFiles(held);
    return added;
  };

  // A picture pasted in goes with the comment, placed in the text where pictures are read.
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...event.clipboardData.files].filter((file) => isPicture(file.type));
    if (pasted.length === 0) {
      return;
    }
    event.preventDefault();
    const added = add(pasted);
    if (added.length > 0) {
      setBody((current) =>
        placing(
          current,
          added.map((file) => file.name),
        ),
      );
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (empty || props.busy === true) {
      return;
    }
    const sent = { body, files };
    setRefused(undefined);
    // What was written stays until the console took it: a refusal, or a request that failed,
    // leaves the words and the files where they are, what went wrong said at them, and the
    // focus back in the words.
    void outcomeOf(props.onSubmit(sent)).then((outcome) => {
      const taken = outcome.kind === "taken";
      if (taken) {
        // Said here too, for a form that is drawn no more: whoever keeps it would else hand back
        // a comment that was posted.
        onDraft?.({ body: "", files: [] });
        setBody((current) => afterTold(current, sent.body));
      } else {
        if (outcome.kind === "refused") {
          setRefused(errorWords(outcome.failure, pack.common.somethingWentWrong, pack));
        }
        box.focus();
      }
      setFiles((current) => afterSent(current, sent.files, taken));
    });
  };

  return (
    <form className="sc-comment-form" aria-label={words.write} onSubmit={submit}>
      <MentionField
        field={box.ref}
        people={props.people}
        className="sc-input sc-textarea"
        aria-label={words.write}
        aria-invalid={refused === undefined ? undefined : true}
        aria-describedby={refused === undefined ? undefined : refusedId}
        placeholder={words.placeholder}
        maxLength={MAX_BODY_LENGTH}
        rows={4}
        value={body}
        disabled={props.busy === true}
        onValue={setBody}
        onPaste={paste}
      />
      {refused !== undefined && (
        <p id={refusedId} className="sc-form-error" role="alert">
          {refused}
        </p>
      )}
      {files.length > 0 && (
        <ul className="sc-chosen-files" aria-label={words.files}>
          {files.map((file) => (
            <li key={file.name} className="sc-chosen-file">
              <span>{file.name}</span> <span className="sc-muted">{formatBytes(file.size)}</span>{" "}
              <Button
                variant="ghost"
                size="sm"
                aria-label={words.removeFile(file.name)}
                onClick={() => setFiles((current) => current.filter((held) => held !== file))}
              >
                ×
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="sc-comment-form-actions">
        <label className="sc-button sc-button-ghost sc-button-sm">
          {words.chooseFiles}
          <input
            className="sc-comment-file-input"
            type="file"
            multiple
            onChange={(event) => {
              add([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
        </label>
        <Button type="submit" variant="primary" disabled={empty || props.busy === true}>
          {words.one}
        </Button>
      </div>
      <p className="sc-field-hint">
        {props.people === undefined ? words.hint : `${words.nameHint} ${words.hint}`}
      </p>
    </form>
  );
}

/** One thing said or done about a task, with when, for the thread's order. */
export type ThreadItem =
  | { readonly kind: "comment"; readonly at: string; readonly comment: RestComment }
  | { readonly kind: "run"; readonly at: string; readonly run: RestRun }
  | { readonly kind: "decision"; readonly at: string; readonly decision: RestDecision };

/** The comments, the runs and the decisions of a task as one thread, in the order they came. */
export function threadOf(
  comments: readonly RestComment[],
  runs: readonly RestRun[],
  decisions: readonly RestDecision[],
): ThreadItem[] {
  const items: ThreadItem[] = [
    ...comments.map((comment) => ({ kind: "comment" as const, at: comment.createdAt, comment })),
    ...runs.map((run) => ({ kind: "run" as const, at: run.startedAt, run })),
    ...decisions.map((decision) => ({
      kind: "decision" as const,
      at: decision.createdAt,
      decision,
    })),
  ];
  return items.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

export interface TaskThreadProps {
  readonly task: RestTask;
  readonly comments: readonly RestComment[];
  readonly runs: readonly RestRun[];
  readonly decisions: readonly RestDecision[];
  /** Where a file of the project is read, by its id: a run's as a comment's. */
  readonly fileHref?: ((fileId: string) => string) | undefined;
  /** Where a decision is answered, for a run that waits for one. */
  readonly decisionHref?: ((decisionId: string) => string) | undefined;
  readonly docHref?: ((path: string) => string) | undefined;
  readonly onAnswer?: DecisionCardProps["onAnswer"];
  readonly onUpdateDecision?: DecisionCardProps["onUpdate"];
  /** How a waiting decision is addressed anew (ADR-0096). */
  readonly addressing?: DecisionCardProps["addressing"];
  readonly onAbandonRun?: ((run: RestRun) => void) | undefined;
  /** Called with what was written, and answers whether it was taken; left out, nothing can be said here. */
  readonly onComment?: ((draft: CommentDraft) => unknown) | undefined;
  /** Who a comment written here may name (ADR-0338); left out, the form offers nobody. */
  readonly nameable?: readonly RestPerson[] | undefined;
  /** Where an agent account's page is, by its handle, for one a comment names. */
  readonly agentHref?: ((handle: string) => string) | undefined;
  readonly busy?: boolean | undefined;
  readonly empty?: ReactNode;
}

export function TaskThread(props: TaskThreadProps) {
  // A comment begun on one task is that task's: it stands in no other's form, and is there again
  // when the page comes back to its own.
  const drafts = useRef(new Map<string, CommentDraft>());
  const taskId = props.task.id;
  const keepDraft = useCallback(
    (draft: CommentDraft) => {
      drafts.current.set(taskId, draft);
    },
    [taskId],
  );
  // What a form sent and the console has not answered yet, by task: the page may go on to
  // another task and come back before the answer, and the form drawn then begins with those
  // words. It is told when the console took them, or it would hand back a comment that was posted.
  const underWay = useRef(new Map<string, UnderWay>());
  const { onComment } = props;
  const send =
    onComment === undefined
      ? undefined
      : (draft: CommentDraft): unknown => {
          const answer = onComment(draft);
          const way: UnderWay = { sent: draft, taken: takenBy(answer) };
          underWay.current.set(taskId, way);
          void way.taken.then(() => {
            if (underWay.current.get(taskId) === way) {
              underWay.current.delete(taskId);
            }
          });
          return answer;
        };
  const items = threadOf(props.comments, props.runs, props.decisions);
  const fileHref = props.fileHref;
  const shown = (item: ThreadItem): ReactNode => {
    if (item.kind === "comment") {
      return (
        <CommentCard
          key={item.comment.id}
          comment={item.comment}
          fileHref={fileHref === undefined ? undefined : (file) => fileHref(file.id)}
          docHref={props.docHref}
          agentHref={props.agentHref}
        />
      );
    }
    if (item.kind === "run") {
      return (
        <RunCard
          key={item.run.id}
          run={item.run}
          decisionHref={props.decisionHref}
          fileHref={fileHref === undefined ? undefined : (artifact) => fileHref(artifact.id)}
          docHref={props.docHref}
          onAbandon={props.onAbandonRun}
          busy={props.busy}
        />
      );
    }
    return (
      <DecisionCard
        key={item.decision.id}
        decision={item.decision}
        task={props.task}
        docHref={props.docHref}
        fileHref={fileHref}
        onAnswer={props.onAnswer}
        onUpdate={props.onUpdateDecision}
        addressing={props.addressing}
        busy={props.busy}
      />
    );
  };
  return (
    <div className="sc-thread">
      {items.length === 0 && props.empty}
      {items.map(shown)}
      {send !== undefined && (
        <CommentFormDrawn
          key={taskId}
          onSubmit={send}
          draft={drafts.current.get(taskId)}
          underWay={underWay.current.get(taskId)}
          onDraft={keepDraft}
          people={props.nameable}
          busy={props.busy}
        />
      )}
    </div>
  );
}
