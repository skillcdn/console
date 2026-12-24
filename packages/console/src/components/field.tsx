import { type ReactNode, useId } from "react";

/** What a field is given of the words around it: which it is, whether it is wrong, and by which of them it is described. */
export interface FieldTies {
  readonly id: string;
  readonly "aria-invalid": boolean;
  readonly "aria-describedby": string | undefined;
}

/**
 * Whether a value is wrong as it stands in its field: at once where nothing more typed would mend
 * it, and once the field was left where something would, as a name that ends in its hyphen, or
 * has one letter yet, is no mistake while it is typed.
 */
export function wrongSoFar(
  value: string,
  takes: (value: string) => boolean,
  typing: boolean,
): boolean {
  return value !== "" && !takes(value) && !(typing && takes(`${value}0`));
}

/**
 * What is wrong with a value, said to the browser with the field (`ref`): a form that holds it
 * is not sent, and the browser brings the field into view with the focus and says why.
 */
export const unlessTold =
  (problem: string | undefined) =>
  (field: HTMLInputElement | null): void => {
    field?.setCustomValidity(problem ?? "");
  };

/**
 * One value a form asks for: its label, its field, and right under it what is wrong with it,
 * which stands before how the value is found: under that, on a phone with its keyboard up, it
 * was out of the window. Both are told of with the field to whoever hears the page. The words
 * under a field do not begin with its label, which stands over it.
 */
export function Field(props: {
  readonly label: string;
  readonly problem: string | undefined;
  readonly hint?: ReactNode;
  readonly children: (field: FieldTies) => ReactNode;
}) {
  const ids = { field: useId(), problem: useId(), hint: useId() };
  const { problem, hint } = props;
  const told = [
    ...(problem === undefined ? [] : [ids.problem]),
    ...(hint === undefined ? [] : [ids.hint]),
  ].join(" ");
  return (
    <div className="sc-field">
      <label className="sc-field-label" htmlFor={ids.field}>
        {props.label}
      </label>
      {props.children({
        id: ids.field,
        "aria-invalid": problem !== undefined,
        "aria-describedby": told === "" ? undefined : told,
      })}
      {problem !== undefined && (
        <span id={ids.problem} className="sc-form-error" role="alert">
          {problem}
        </span>
      )}
      {hint !== undefined && (
        <span id={ids.hint} className="sc-field-hint">
          {hint}
        </span>
      )}
    </div>
  );
}
