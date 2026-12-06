import { type FormEvent, useState } from "react";
import { MAX_BODY_LENGTH, type RestVerdictInput, type TaskVerdict } from "../api.js";
import { useWords } from "../i18n/index.js";
import { errorWords } from "../use-action.js";
import { Button } from "./ui.js";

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
  readonly busy?: boolean | undefined;
}

export function VerdictForm(props: VerdictFormProps) {
  const pack = useWords();
  const words = pack.task.verdict;
  const [text, setText] = useState("");
  // Whether a return was pressed with no words: said at the words until some are written.
  const [wanted, setWanted] = useState(false);
  const [refused, setRefused] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const busy = sending || props.busy === true;

  const give = (verdict: TaskVerdict) => {
    const input = verdictToGive(verdict, text);
    setRefused(undefined);
    if (input === undefined) {
      setWanted(true);
      return;
    }
    setWanted(false);
    setSending(true);
    // The words stay where they are until the console took the verdict: the task then leaves
    // review and this form with it. A refusal leaves them to be sent again.
    props
      .onVerdict(input)
      .catch((failure: unknown) =>
        setRefused(errorWords(failure, pack.common.somethingWentWrong, pack)),
      )
      .finally(() => setSending(false));
  };

  return (
    <form
      className="sc-form"
      aria-label={words.title}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        give("pass");
      }}
    >
      <div className="sc-field">
        <textarea
          className="sc-input sc-textarea"
          aria-label={words.words}
          placeholder={words.placeholder}
          maxLength={MAX_BODY_LENGTH}
          rows={3}
          value={text}
          disabled={busy}
          onChange={(event) => {
            setText(event.target.value);
            if (event.target.value.trim() !== "") {
              setWanted(false);
            }
          }}
        />
        {wanted && (
          <p className="sc-form-error" role="alert">
            {words.wordsWanted}
          </p>
        )}
      </div>
      {refused !== undefined && (
        <p className="sc-form-error" role="alert">
          {refused}
        </p>
      )}
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {words.pass}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => give("back")}>
          {words.back}
        </Button>
      </div>
    </form>
  );
}
