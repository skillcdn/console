import type { ReactNode } from "react";
import { Badge, cx } from "./ui.js";

// Steps done in order, each said done as the console sees it, the next one pointed out: how an
// agent account comes onto a machine (ADR-0088), and into its product's cloud (ADR-0393).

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
