import { useState } from "react";
import { useWords } from "../i18n/index.js";
import { Field, unlessTold, wrongSoFar } from "./field.js";

/** Whether a value is a key as the console takes one, a project's, a team's or a category's (ADR-0074): `reserved` are the words the pages keep for themselves. */
export const isKey = (value: string, reserved: readonly string[] = []): boolean =>
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(value) && !reserved.includes(value);

/**
 * The key of a thing that is made: what one is, and that it stays, right under the field, and
 * over that why what is written there is none. Once the thing is made it is shown and not asked.
 */
export function KeyField(props: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  /** How many characters a key has at the most. */
  readonly most: number;
  readonly reserved?: readonly string[] | undefined;
  readonly made?: boolean | undefined;
  /** Whether the name a key is taken from is being written: a key on its way with it is no mistake. */
  readonly naming?: boolean | undefined;
  readonly onChange: (value: string) => void;
}) {
  const words = useWords().common.key;
  const [typing, setTyping] = useState(false);
  const key = props.value.trim();
  const takes = (value: string) => isKey(value, props.reserved);
  const problem =
    props.made === true || key === "" || takes(key)
      ? undefined
      : isKey(key)
        ? words.reserved
        : words.problem;
  return (
    <Field
      label={props.label}
      problem={props.naming !== true && wrongSoFar(key, takes, typing) ? problem : undefined}
      hint={props.made === true ? undefined : props.hint}
    >
      {(field) => (
        <input
          {...field}
          ref={unlessTold(problem)}
          className="sc-input"
          value={props.value}
          maxLength={props.most}
          required
          disabled={props.made === true}
          autoComplete="off"
          spellCheck={false}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          onChange={(event) => props.onChange(event.target.value)}
        />
      )}
    </Field>
  );
}
