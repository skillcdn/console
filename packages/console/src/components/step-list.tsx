import { Fragment, type ReactNode } from "react";
import { useWords } from "../i18n/index.js";
import { Badge, CopyButton, cx } from "./ui.js";

// Steps done in order, each said done as the console sees it, the next one pointed out: how an
// agent account comes onto a machine (ADR-0088), and into its product's cloud (ADR-0393). And
// what is done inside a step, for whoever has the page beside another one and looks from the one
// to the other: each thing a numbered row with a few words for its name and where it is done,
// where to press by the labels of that page, and what is filled in as a table in its form's order.

export interface Step {
  readonly key: string;
  readonly title: string;
  readonly body: ReactNode;
  readonly done: boolean;
  /** What is to be seen of a step that is not done, beside its title. */
  readonly mark?: string | undefined;
  readonly more?: ReactNode;
}

export interface StepListProps {
  readonly label: string;
  readonly steps: readonly Step[];
  /** The place of the one that is next; below nought for none. */
  readonly next: number;
  /** What one that is done is marked with. */
  readonly done: string;
}

export function StepList(props: StepListProps) {
  return (
    <ol className="sc-steps" aria-label={props.label}>
      {props.steps.map((step, index) => (
        <li
          key={step.key}
          className={cx(
            "sc-step",
            step.done && "sc-step-done",
            index === props.next && "sc-step-next",
          )}
          aria-current={index === props.next ? "step" : undefined}
        >
          <span className="sc-step-mark" aria-hidden="true">
            {index + 1}
          </span>
          <div className="sc-step-what">
            <span className="sc-step-title">
              {step.title}
              {step.done && <Badge tone="success">{props.done}</Badge>}
              {!step.done && step.mark !== undefined && <Badge tone="warning">{step.mark}</Badge>}
            </span>
            <p className="sc-step-body">{step.body}</p>
            {step.more}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One thing to do inside a step. */
export interface StepPart {
  readonly key: string;
  /** What is reached by it, in two to four words. */
  readonly title: string;
  /** Where it is done: the product's page, by the product's name, or this page. */
  readonly at?: string | undefined;
  readonly body: ReactNode;
}

/** The things to do inside a step, in order. */
export function StepParts(props: { readonly parts: readonly StepPart[] }) {
  return (
    <ol className="sc-step-parts">
      {props.parts.map((part, index) => (
        <li key={part.key} className="sc-step-part">
          <span className="sc-step-part-mark" aria-hidden="true">
            {index + 1}
          </span>
          <div className="sc-step-part-what">
            <span className="sc-step-part-title">
              {part.title}
              {part.at !== undefined && <span className="sc-note">{part.at}</span>}
            </span>
            {part.body}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * What to press on another page, by the labels it has there, from the first to the last: bold
 * words of a sentence, since what looks like a button on this page is one of this page.
 */
export function StepPress(props: { readonly path: readonly string[] }) {
  // A language says the word for it before the labels, or after them.
  const { before, after } = useWords().common.press;
  return (
    <p>
      {before !== "" && `${before} `}
      {props.path.map((label, index) => (
        <Fragment key={label}>
          {index > 0 && <span className="sc-muted"> › </span>}
          <strong>{label}</strong>
        </Fragment>
      ))}
      {after !== "" && ` ${after}`}
    </p>
  );
}

/** A field of a form on another page, and what goes into it. */
export interface StepField {
  /** What the field is called there. */
  readonly name: string;
  /** A text to type or to paste, with a button that copies it. */
  readonly copy?: string | undefined;
  /** A thing to choose or to turn on, by its label there, and which of the field's where it has several. */
  readonly set?: string | undefined;
  readonly which?: string | undefined;
  /** A text that is only looked at. */
  readonly shown?: string | undefined;
  /** What stands under it: where one would go wrong without it, or what is rare, folded. */
  readonly more?: ReactNode;
}

/** What is filled into a form on another page, or is seen there: its fields in its own order. */
export function StepForm(props: {
  readonly fields: readonly StepField[];
  /** Where on that page they are, where it is not plain. */
  readonly at?: string | undefined;
}) {
  return (
    <div className="sc-step-form">
      {props.at !== undefined && <p className="sc-note">{props.at}</p>}
      <dl>
        {props.fields.map(({ name, copy, set, which, shown, more }) => (
          <div key={name} className="sc-step-field">
            <dt>{name}</dt>
            <dd>
              {copy !== undefined && (
                <div className="sc-step-value">
                  <code>{copy}</code>
                  <CopyButton text={copy} of={name} size="sm" />
                </div>
              )}
              {set !== undefined && (
                <span>
                  {which !== undefined && `${which} `}
                  <strong>{set}</strong>
                </span>
              )}
              {shown !== undefined && <code>{shown}</code>}
              {more}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
