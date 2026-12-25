import {
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RestPerson } from "../api.js";
import { useWords } from "../i18n/index.js";
import { callBeing, type MentionNames, namesOfMembers, writtenFor } from "../mentions.js";
import { opensAbove, PICKER_PAGE_LIMIT, PickerOption } from "./picker.js";
import { personFound } from "./searches.js";
import { cx, PersonOption, personName } from "./ui.js";

// The field words for a task are written in, a comment's or a verdict's: a textarea that offers
// the members to name as an `@` is typed (ADR-0338), in the list a picker has. The focus and the
// caret never leave the words: the list is read and chosen through them, and what is chosen is
// written where the `@` stands, so that it names that member and nobody else. Takes its data as
// props and nothing from the network.

/**
 * The members what is typed after an `@` may be for: those it finds by name, login or handle,
 * the ones it is the beginning of first, and none whom nothing written there would name. As many
 * as a page of a picker, and never more: one more letter finds the rest.
 */
export function peopleToName(
  people: readonly RestPerson[],
  names: MentionNames<RestPerson>,
  typed: string,
): readonly RestPerson[] {
  const words = typed.toLowerCase();
  if (/^\s/.test(words)) {
    return [];
  }
  const begun = (person: RestPerson): boolean =>
    [person.handle ?? "", personName(person), person.login].some((name) =>
      name.toLowerCase().startsWith(words),
    );
  const found = people.filter((person) => personFound(person, words));
  const offered: RestPerson[] = [];
  for (const person of [...found.filter(begun), ...found.filter((one) => !begun(one))]) {
    if (offered.length === PICKER_PAGE_LIMIT) {
      break;
    }
    if (writtenFor(person, names) !== undefined) {
      offered.push(person);
    }
  }
  return offered;
}

export interface MentionFieldProps
  extends Omit<ComponentPropsWithoutRef<"textarea">, "value" | "onChange"> {
  readonly value: string;
  readonly onValue: (value: string) => void;
  readonly field: RefObject<HTMLTextAreaElement | null>;
  /** Who the words may name; left out, the field offers nobody and is a field like any other. */
  readonly people?: readonly RestPerson[] | undefined;
}

export function MentionField(props: MentionFieldProps) {
  const { value, onValue, field, people, ...rest } = props;
  const words = useWords().comments;
  const listId = useId();
  const [call, setCall] = useState<ReturnType<typeof callBeing>>(undefined);
  const [active, setActive] = useState(0);
  const [above, setAbove] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // The call the list was closed on, by a choice or by Escape, as it was written then: it opens
  // on that one no more, and does again once other words stand there.
  const closed = useRef<ReturnType<typeof callBeing>>(undefined);
  // Where the caret goes once what was chosen is written.
  const caret = useRef<number | undefined>(undefined);
  const composing = useRef(false);
  const names = useMemo(() => namesOfMembers(people ?? []), [people]);
  const found =
    call === undefined || people === undefined || rest.disabled === true
      ? []
      : peopleToName(people, names, call.typed);
  const open = found.length > 0;

  // After every drawing, and not only where the words changed: what is chosen may be what was
  // typed already, and words may be taken away with nothing typed, as they are once sent.
  useLayoutEffect(() => {
    if (caret.current !== undefined) {
      field.current?.setSelectionRange(caret.current, caret.current);
      caret.current = undefined;
    }
    if (closed.current !== undefined && value.charAt(closed.current.start) !== "@") {
      closed.current = undefined;
    }
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: how many are found is what changes the list's height
  useLayoutEffect(() => {
    if (open && field.current !== null && list.current !== null) {
      const at = field.current.getBoundingClientRect();
      setAbove(opensAbove(at, list.current.offsetHeight, window.innerHeight));
    }
  }, [open, found.length]);

  if (people === undefined) {
    return (
      <textarea
        {...rest}
        ref={field}
        value={value}
        onChange={(event) => onValue(event.target.value)}
      />
    );
  }

  /** What is being called where the caret stands now, and whether the list was closed on it. */
  const callAt = (at: HTMLTextAreaElement) => {
    const being =
      at.selectionStart === at.selectionEnd ? callBeing(at.value, at.selectionStart) : undefined;
    const shut = closed.current;
    if (being?.start !== shut?.start || !being?.typed.startsWith(shut?.typed ?? "")) {
      closed.current = undefined;
    }
    return closed.current === undefined ? being : undefined;
  };

  const look = (at: HTMLTextAreaElement) => {
    const being = callAt(at);
    if (being?.start !== call?.start || being?.typed !== call?.typed) {
      setActive(0);
    }
    setCall(being);
  };

  const choose = (person: RestPerson) => {
    const at = field.current;
    const name = writtenFor(person, names);
    if (at === null || call === undefined || name === undefined) {
      return;
    }
    // A syllable still being composed is ended first, or the browser writes it again after.
    if (composing.current) {
      at.blur();
      at.focus();
    }
    // One space after the name, but before a mark that ends a word: none is written there.
    const behind = at.value.slice(at.selectionStart);
    const gap = /^\p{P}/u.test(behind) ? "" : " ";
    const written = `@${name}${gap}`;
    const after = behind.replace(/^ /, "");
    caret.current = call.start + written.length;
    closed.current = { start: call.start, typed: name };
    setCall(undefined);
    onValue(`${at.value.slice(0, call.start)}${written}${after}`);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // A key that belongs to a syllable being composed is the keyboard's, not the list's; 229 is
    // what a browser says of one where it says nothing else.
    if (!open || event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    const plain = !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
    const person = found[active] ?? found[0];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : found.length - 1;
      const next = (active + step) % found.length;
      setActive(next);
      // The list is longer than what is seen of it: what the keys are on is brought into sight.
      list.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if ((event.key === "Enter" || event.key === "Tab") && plain && person !== undefined) {
      event.preventDefault();
      choose(person);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closed.current = call;
      setCall(undefined);
    }
  };

  return (
    <div className="sc-picker">
      <textarea
        {...rest}
        ref={field}
        value={value}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onChange={(event) => {
          onValue(event.target.value);
          look(event.target);
        }}
        onSelect={(event) => {
          // The caret moved while the list is open: off the call, it closes. Where it was closed
          // it stays so, and off the call it is let go of.
          if (call !== undefined) {
            look(event.currentTarget);
          } else {
            callAt(event.currentTarget);
          }
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setCall(undefined)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
      />
      {open && (
        <div
          ref={list}
          className={cx("sc-picker-list", above && "sc-picker-list-above")}
          id={listId}
          role="listbox"
          aria-label={words.people}
          onMouseDown={(event) => event.preventDefault()}
        >
          {found.map((person, index) => (
            <PickerOption
              key={person.id}
              id={`${listId}-${index}`}
              active={index === active}
              onChoose={() => choose(person)}
              onActive={() => setActive(index)}
            >
              <PersonOption person={person} />
            </PickerOption>
          ))}
        </div>
      )}
    </div>
  );
}
