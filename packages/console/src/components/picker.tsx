import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useWords } from "../i18n/index.js";
import { restOf, SHORT_PAGE_SIZE, useMoreWords } from "./paged.js";
import { cx } from "./ui.js";

// Choosing one thing out of a listing too long to offer whole (ADR-0037): the task a new one is
// part of, the goal it works towards. The picker asks for what the words typed find, a page at a
// time, and never holds the listing: the first page as soon as the field is entered, the words'
// page once the typing rests, the next page on a press. What is chosen stands in the field's
// place, and a press clears it; where something must always be chosen, the press opens the
// field over it and what stood stands again unless another is chosen. Takes a search and
// nothing else from the network.

/** How many items one page of a picker holds: enough to find the one meant, few enough to read at a glance. */
export const PICKER_PAGE_LIMIT = SHORT_PAGE_SIZE;
/** How long the typing rests before the words are searched. */
const SEARCH_DELAY_MS = 200;

export interface PickerPage<T> {
  readonly items: readonly T[];
  readonly more: boolean;
  /** How many the words find, every page of them (ADR-0275): the way to more says how many are left; left out, only that there are more. */
  readonly total?: number | undefined;
}

/** What the words find, from `offset` on; the first page of everything while the words are empty. */
export type PickerSearch<T> = (
  query: string,
  page: { readonly limit: number; readonly offset: number },
  signal: AbortSignal,
) => Promise<PickerPage<T>>;

/** How far the list stands from the field, in pixels, as the stylesheet has it. */
const LIST_GAP = 4;

/**
 * Whether the list opens above the field: only where the window has no room for it below the
 * field and more room above than below; else below, as a list does.
 */
export function opensAbove(
  field: { readonly top: number; readonly bottom: number },
  listHeight: number,
  windowHeight: number,
): boolean {
  const below = windowHeight - field.bottom - LIST_GAP;
  const over = field.top - LIST_GAP;
  return listHeight > below && over > below;
}

/**
 * What the press on a chosen value's button does. It clears a value that may be none. One that
 * is required is never cleared, so the press opens the field in its place and saves nothing:
 * another is chosen there, and the one that stood stands again where the field is left with
 * nothing chosen. A press that saved "none" first would be refused by whatever requires the
 * value, and the field to choose another in would never open.
 */
export function pressOnChosen(required: boolean | undefined): "clear" | "replace" {
  return required === true ? "replace" : "clear";
}

/** Whether choosing `next` in the place of `current` is a change to save: what stands already is none. */
export function savesChoice(current: string | undefined, next: string): boolean {
  return current !== next;
}

export interface PickerProps<T> {
  /** What is chosen, if anything. */
  readonly value: T | undefined;
  /**
   * Whether something is always chosen once something is, as an agent account's manager is:
   * the press on it then changes it and never clears it (`pressOnChosen`). A value that is
   * not there yet is chosen as any other.
   */
  readonly required?: boolean | undefined;
  /** What stands for a choice made but not read back yet: shown in the chip's place, and cleared as one. */
  readonly held?: ReactNode | undefined;
  readonly search: PickerSearch<T>;
  readonly keyOf: (item: T) => string;
  /** How an item reads, in the list and once chosen. */
  readonly render: (item: T) => ReactNode;
  /** How an item reads in the list to choose from, where there is room for more than where it is shown chosen; `render` when left out. */
  readonly renderOption?: ((item: T) => ReactNode) | undefined;
  readonly onChange: (item: T | undefined) => void;
  /** The field's name, for the input and the list. */
  readonly label: string;
  /** The input's id, where a label points at it. */
  readonly id?: string | undefined;
  readonly placeholder: string;
  readonly disabled?: boolean | undefined;
  /**
   * The id of what was said wrong of the choice, a refusal of the console's at its field: read
   * with the field and with the chosen one's button, and the field marked as one to put right.
   */
  readonly errorId?: string | undefined;
  /** What the search may answer with but cannot be chosen: a task, as its own parent. */
  readonly exclude?: ((item: T) => boolean) | undefined;
  /**
   * A class of the picker's own beside `sc-picker`: `sc-picker-quiet`, a picker that reads as
   * what it holds until the pointer or the focus is on it, a fact changed in place; or
   * `sc-picker-add`, the way to add one more at the end of a row of chips, as low as a chip.
   */
  readonly className?: string | undefined;
}

/**
 * One of a list to choose from that is read and chosen through a field, which keeps the focus:
 * chosen on the press, before the field loses its focus and the list closes.
 */
export function PickerOption(props: {
  readonly id: string;
  readonly active: boolean;
  readonly onChoose: () => void;
  readonly onActive: () => void;
  readonly children: ReactNode;
}) {
  return (
    <div
      id={props.id}
      role="option"
      tabIndex={-1}
      aria-selected={props.active}
      className={cx("sc-picker-option", props.active && "sc-picker-option-active")}
      onMouseDown={(event) => {
        event.preventDefault();
        props.onChoose();
      }}
      onMouseEnter={props.onActive}
    >
      {props.children}
    </div>
  );
}

export function Picker<T>(props: PickerProps<T>) {
  const words = useWords().common;
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<readonly T[]>([]);
  // How many the search answered, those left out of the list among them, so that the next page
  // is read from where the last ended; and how many it holds past them.
  const [read, setRead] = useState(0);
  const [rest, setRest] = useState<number | undefined>(0);
  const moreWords = useMoreWords();
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const [above, setAbove] = useState(false);
  // Whether the field stands over what is chosen, for another to be chosen in its place.
  const [replacing, setReplacing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const press = useRef<HTMLButtonElement>(null);
  // Whether the chip's button takes the focus back once the chip stands again: after a choice
  // or Escape, which the keyboard goes on from, and not where the focus moved on by itself.
  const back = useRef(false);
  // The search and the exclusion as the page last gave them, read at the moment of a request,
  // so that a page rendering again starts no search over.
  const search = useRef(props.search);
  search.current = props.search;
  const exclude = useRef(props.exclude);
  exclude.current = props.exclude;
  const latest = useRef(query);
  latest.current = query;

  // The list opens below the field, and above it only where the window has no room below and
  // more above: measured before anything is painted, once it is open and again whenever what it
  // holds changes its height, so that it never shows below for a frame on its way up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the items, the loading and the more are what changes the list's height
  useLayoutEffect(() => {
    if (!open || field.current === null || list.current === null) {
      return;
    }
    setAbove(
      opensAbove(
        field.current.getBoundingClientRect(),
        list.current.offsetHeight,
        window.innerHeight,
      ),
    );
  }, [open, items, loading, rest]);

  // The words' page once the typing rests; the first page of everything at once on entering.
  useEffect(() => {
    if (!open) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        setLoading(true);
        search
          .current(query, { limit: PICKER_PAGE_LIMIT, offset: 0 }, controller.signal)
          .then((page) => {
            if (!controller.signal.aborted) {
              setItems(page.items.filter((item) => exclude.current?.(item) !== true));
              setRead(page.items.length);
              setRest(restOf({ total: page.total, more: page.more, held: page.items.length }));
              setActive(-1);
              setLoading(false);
            }
          })
          .catch(() => {
            if (!controller.signal.aborted) {
              setItems([]);
              setRead(0);
              setRest(0);
              setLoading(false);
            }
          });
      },
      query === "" ? 0 : SEARCH_DELAY_MS,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  /** The next page of the same words, put under the ones shown; dropped when the words moved on. */
  const loadMore = () => {
    const wanted = query;
    setLoading(true);
    const offset = read;
    search
      .current(wanted, { limit: PICKER_PAGE_LIMIT, offset }, new AbortController().signal)
      .then((page) => {
        if (wanted !== latest.current) {
          return;
        }
        setItems((current) => [
          ...current,
          ...page.items.filter((item) => exclude.current?.(item) !== true),
        ]);
        setRead(offset + page.items.length);
        setRest(restOf({ total: page.total, more: page.more, held: offset + page.items.length }));
        setLoading(false);
      })
      .catch(() => {
        if (wanted === latest.current) {
          setRest(0);
          setLoading(false);
        }
      });
  };

  // The field takes the focus as it opens over what is chosen; the chip's button takes it back
  // when the chip stands again after a choice or Escape.
  useEffect(() => {
    if (replacing) {
      field.current?.focus();
    } else if (back.current) {
      back.current = false;
      press.current?.focus();
    }
  }, [replacing]);

  /** The field over what is chosen is left: what stood stands again, unless another was chosen. */
  const leave = (toButton: boolean) => {
    back.current = toButton;
    setReplacing(false);
    setQuery("");
    setOpen(false);
    // The field opens again at once on the next press, over the list it last held: no option
    // of that list is the one the keyboard goes on from.
    setActive(-1);
  };

  const choose = (item: T) => {
    if (replacing) {
      const current = props.value === undefined ? undefined : props.keyOf(props.value);
      if (savesChoice(current, props.keyOf(item))) {
        props.onChange(item);
      }
      leave(true);
      return;
    }
    props.onChange(item);
    setQuery("");
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActive((current) => (items.length === 0 ? -1 : (current + 1) % items.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) =>
        items.length === 0 ? -1 : current <= 0 ? items.length - 1 : current - 1,
      );
    } else if (event.key === "Enter") {
      // A choice, or nothing: the form around the field is never sent by this key.
      event.preventDefault();
      const chosen = active >= 0 ? items[active] : undefined;
      if (chosen !== undefined) {
        choose(chosen);
      }
    } else if (event.key === "Escape" && replacing) {
      // Nothing was chosen in the place of what stood: it stands again.
      event.preventDefault();
      leave(true);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  };

  if ((props.value !== undefined || props.held !== undefined) && !replacing) {
    const replaces = pressOnChosen(props.required) === "replace";
    return (
      <div className={cx("sc-picker", "sc-picker-chosen", props.className)}>
        <span className="sc-picker-value">
          {props.value === undefined ? props.held : props.render(props.value)}
        </span>
        <button
          ref={press}
          type="button"
          className="sc-picker-clear"
          aria-label={replaces ? words.change : words.remove}
          aria-describedby={props.errorId}
          disabled={props.disabled}
          onClick={() => (replaces ? setReplacing(true) : props.onChange(undefined))}
        >
          <span aria-hidden="true">&times;</span>
        </button>
      </div>
    );
  }

  return (
    <div className={cx("sc-picker", props.className)}>
      <input
        ref={field}
        id={props.id}
        className="sc-input"
        type="text"
        role="combobox"
        aria-label={props.label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={props.errorId === undefined ? undefined : true}
        aria-describedby={props.errorId}
        autoComplete="off"
        placeholder={props.placeholder}
        value={query}
        disabled={props.disabled}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          // The focus moved on with nothing chosen in the place of what stood: it stands again.
          // Not where a choice or Escape already left the field, which a browser may tell of
          // as the field goes.
          if (replacing && !back.current) {
            leave(false);
          }
        }}
        onKeyDown={onKeyDown}
      />
      {open && (
        // The list of a combobox: read and chosen through the input, which keeps the focus.
        <div
          ref={list}
          className={cx("sc-picker-list", above && "sc-picker-list-above")}
          id={listId}
          role="listbox"
          aria-label={props.label}
          onMouseDown={(event) => event.preventDefault()}
        >
          {items.map((item, index) => (
            <PickerOption
              key={props.keyOf(item)}
              id={`${listId}-${index}`}
              active={index === active}
              onChoose={() => choose(item)}
              onActive={() => setActive(index)}
            >
              {(props.renderOption ?? props.render)(item)}
            </PickerOption>
          ))}
          {!loading && items.length === 0 && (
            <div className="sc-picker-note sc-muted">{words.picker.nothingFound}</div>
          )}
          {loading && <div className="sc-picker-note sc-muted">{words.picker.searching}</div>}
          {(rest === undefined || rest > 0) && !loading && (
            <div className="sc-picker-note">
              <button
                type="button"
                className="sc-button sc-button-ghost sc-button-sm"
                onMouseDown={(event) => {
                  event.preventDefault();
                  loadMore();
                }}
              >
                {moreWords(rest, PICKER_PAGE_LIMIT)}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
