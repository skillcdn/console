import { type FormEvent, useId, useState } from "react";
import {
  MAX_BODY_LENGTH,
  type RestPerson,
  type RestVerdictInput,
  type TaskVerdict,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { errorWords } from "../use-action.js";
import { MentionField } from "./mention-field.js";
import { outcomeOf, useRefocus } from "./taken.js";
import { Button, Callout } from "./ui.js";

// The verdict on a task that is up for review (ADR-0215), given on the task's page in one act
// (ADR-0219): words, and two ways to send them, a pass and a return. The words become a comment
// of the member's and the task moves, both by the one request. Takes nothing from the network:
// the page gives the verdict, and answers with what the console said.

/**
 * What a verdict is sent as: the verdict, with its words where there are any. Nothing where a
 * task would be sent back without a word: the console refuses it, a task sent back says what is
 * wanted, and the page refuses it before the console is asked.
 */
export function verdictToGive(verdict: TaskVerdict, words: string): RestVerdictInput | undefined {
  if (words.trim() === "") {
    return verdict === "back" ? undefined : { verdict };
  }
  return { verdict, words };
}

export interface VerdictFormProps {
  /**
   * Called with the verdict to give. It answers once the console took it, and the page then
   * shows the task as it stands, out of review; where the console refused it, or the request
   * failed, it fails with that, which the form says in its place with the words kept.
   */
  readonly onVerdict: (input: RestVerdictInput) => Promise<unknown>;
  /**
   * Whether the task is up for review; taken to be where left out. Where it is not, nothing is
   * shown, unless the form holds words or a refusal: the task left review by someone else's act
   * while they were written, and the form stays, says so, and keeps them.
   */
  readonly inReview?: boolean | undefined;
  /**
   * Where the task left review under words written for it, called with them to say them in the
   * discussion instead. It answers whether the console took them, as a comment form's handler
   * does, and fails with a refusal, said in the form's place. Left out, the words are kept to be
   * copied, and let go at a press.
   */
  readonly onComment?: ((words: string) => unknown) | undefined;
  /** Who the words may name (ADR-0338), offered as an `@` is typed; left out, the form offers nobody. */
  readonly people?: readonly RestPerson[] | undefined;
  readonly busy?: boolean | undefined;
}

/**
 * The verdict's place on a task's page, its heading and its form: while the task is up for
 * review, and while words written for it, or the console's refusal of them, would be lost.
 */
export function VerdictForm(props: VerdictFormProps) {
  const pack = useWords();
  const words = pack.task.verdict;
  const [text, setText] = useState("");
  const [refused, setRefused] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const box = useRefocus<HTMLTextAreaElement>();
  const boxId = useId();
  const hintId = useId();
  const errorId = useId();
  const busy = sending || props.busy === true;
  const blank = text.trim() === "";
  const inReview = props.inReview !== false;
  // Out of review, and not by this form's own verdict, which is on its way: what the form holds
  // stays, with nothing that would be refused.
  const left = !inReview && !sending;

  if (left && blank && refused === undefined) {
    return null;
  }

  /** Sends what the form holds, and keeps it, said in its place, where the console refused it. */
  const send = (request: () => unknown) => {
    setRefused(undefined);
    setSending(true);
    void outcomeOf(request())
      .then((outcome) => {
        if (outcome.kind === "taken") {
          // Taken: the words are the discussion's now, and the task stands as the console said.
          setText("");
          return;
        }
        if (outcome.kind === "refused") {
          setRefused(errorWords(outcome.failure, pack.common.somethingWentWrong, pack));
        }
        box.focus();
      })
      .finally(() => setSending(false));
  };

  const give = (verdict: TaskVerdict) => {
    const input = verdictToGive(verdict, text);
    // A return without words is not offered: its button waits for them, and says so.
    if (input !== undefined) {
      send(() => props.onVerdict(input));
    }
  };

  const { onComment } = props;
  // What the words are read with: what a verdict asks of them while one is offered, and what the
  // console refused of them.
  const describedBy = [refused === undefined ? undefined : errorId, left ? undefined : hintId]
    .filter((id) => id !== undefined)
    .join(" ");
  return (
    <section className="sc-task-section" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      <form
        className="sc-form"
        aria-label={words.title}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!left) {
            give("pass");
          }
        }}
      >
        {left && <Callout tone="warning">{words.left}</Callout>}
        <div className="sc-field">
          <label className="sc-field-label" htmlFor={boxId}>
            {words.words}
          </label>
          <MentionField
            field={box.ref}
            people={props.people}
            id={boxId}
            className="sc-input sc-textarea"
            aria-invalid={refused === undefined ? undefined : true}
            aria-describedby={describedBy === "" ? undefined : describedBy}
            placeholder={words.placeholder}
            maxLength={MAX_BODY_LENGTH}
            rows={3}
            value={text}
            disabled={busy}
            onValue={setText}
          />
          {refused !== undefined && (
            <p id={errorId} className="sc-form-error" role="alert">
              {refused}
            </p>
          )}
          {!left && (
            <p id={hintId} className="sc-field-hint">
              {words.hint}
            </p>
          )}
        </div>
        {/* At the right, as the discussion's own form has its buttons, the main act last. */}
        {left ? (
          <div className="sc-form-actions sc-verdict-actions">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setText("");
                setRefused(undefined);
              }}
            >
              {words.letGo}
            </Button>
            {onComment !== undefined && !blank && (
              <Button variant="primary" disabled={busy} onClick={() => send(() => onComment(text))}>
                {words.asComment}
              </Button>
            )}
          </div>
        ) : (
          <div className="sc-form-actions sc-verdict-actions">
            <Button
              variant="secondary"
              disabled={busy || blank}
              aria-describedby={hintId}
              onClick={() => give("back")}
            >
              {words.back}
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {words.pass}
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}
