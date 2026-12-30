import { useState } from "react";
import { useWords } from "../i18n/index.js";
import { Button } from "./ui.js";

// A long list shown a page at a time: the feed and the tasks with no day grow by a page on a
// click, from what the page already holds; the record of the decisions turns its pages, each with
// an address, and the decisions page reads each from the server as it is turned to (ADR-0271).
// A list that grows by a press says how many are left and how many the press shows, whether it
// holds them or the console counts them, and a press that reads from the console reads one page
// as long as the step it shows (ADR-0275). A list is a page of one of three lengths, by what a
// row of it is: about a screen more of such rows a press.

/** How many lines a list shows at a time, each read at a glance: the feed, a task's history, the tasks with no day, the archive, an account's turns. */
export const PAGE_SIZE = 50;

/** How many rows a list shows at a time, each with something to read: the record of the decisions, one's own decisions, the notifications, an account's sessions and its record of secrets, the notes on the skills. */
export const RECORD_PAGE_SIZE = 20;

/** How many a small place shows at a time, or a list looked at seldom: a picker's choices, the past sign-ins. */
export const SHORT_PAGE_SIZE = 10;

/**
 * How many of a list read from the console a page at a time are not shown yet. Whether there are
 * any is what the console's `more` says; how many is what it counts (`total`) less what the page
 * holds of it. Where that leaves none while there is more, the list grew since it was counted, or
 * the count stopped at a limit; and a list may be one nobody counts. There is more then, and how
 * many is not known (`undefined`).
 */
export function restOf(page: {
  readonly total?: number | undefined;
  readonly more: boolean;
  readonly held: number;
}): number | undefined {
  if (!page.more) {
    return 0;
  }
  if (page.total === undefined) {
    return undefined;
  }
  const left = page.total - page.held;
  return left > 0 ? left : undefined;
}

/** The first `shown` items of a list, and the way to show the next page of it. */
export function usePaged<T>(
  items: readonly T[],
  pageSize = PAGE_SIZE,
): { readonly shown: readonly T[]; readonly rest: number; readonly more: () => void } {
  const [pages, setPages] = useState(1);
  const shown = items.slice(0, pages * pageSize);
  return {
    shown,
    rest: items.length - shown.length,
    more: () => setPages((current) => current + 1),
  };
}

/**
 * What the way to more says: how many a press shows of how many are left, as `rest` and the
 * page's length have it, or of at least how many, where the console counted no further than a
 * limit; that there is more, where how many is not known, or where at least so many is fewer
 * than a press shows and how many it shows is not known either.
 */
export function useMoreWords(): (
  rest: number | undefined,
  pageSize?: number | undefined,
  atLeast?: boolean | undefined,
) => string {
  const words = useWords().common;
  return (rest, pageSize, atLeast) => {
    const page = pageSize ?? PAGE_SIZE;
    if (rest === undefined || (atLeast === true && rest < page)) {
      return words.more;
    }
    const step = Math.min(rest, page);
    return atLeast === true ? words.showMoreOfAtLeast(step, rest) : words.showMore(step, rest);
  };
}

/** The button under a paged list, saying how many more there are; nothing when there are none. */
export function ShowMore(props: {
  /** How many are not shown yet; `undefined` where there is more and how many is not known (`restOf`). */
  readonly rest: number | undefined;
  readonly onMore: () => void;
  /** How many a press shows, as the list's `usePaged` was told or the console is asked for; `PAGE_SIZE` when left out. */
  readonly pageSize?: number | undefined;
  /** Whether what a press read is still on its way: the button waits for it. */
  readonly busy?: boolean | undefined;
}) {
  const said = useMoreWords();
  if (props.rest !== undefined && props.rest <= 0) {
    return null;
  }
  return (
    <div className="sc-show-more">
      <Button variant="secondary" size="sm" disabled={props.busy === true} onClick={props.onMore}>
        {said(props.rest, props.pageSize)}
      </Button>
    </div>
  );
}

/** A page of a list the server gives the newest first, with what it says of the rest beside its items. */
interface PageOf<T> {
  readonly items: readonly T[];
}

/** What is shown of such a list: its newest items without a hole, and the page that says what is left past them. */
export interface Run<T, P extends PageOf<T>> {
  readonly items: readonly T[];
  readonly last: P;
}

/**
 * The run once the list's first page was read again. New items push others off that page, which
 * stand between it and the pages a press read: they are kept from the run as it was. Where the
 * new page touches nothing of the run, what lies between was never read, and the run begins
 * again at the new page: a list with a hole that nothing says is there would be read as whole.
 */
export function runReadAgain<T extends { readonly id: string }, P extends PageOf<T>>(
  held: Run<T, P> | undefined,
  first: P,
): Run<T, P> {
  const read = new Set(first.items.map(({ id }) => id));
  if (held === undefined || !held.items.some(({ id }) => read.has(id))) {
    return { items: first.items, last: first };
  }
  return {
    items: [...first.items, ...held.items.filter(({ id }) => !read.has(id))],
    last: held.last,
  };
}

/** A run kept over the reads of its first page, and the way to put the next page to it. */
export function useRun<T extends { readonly id: string }, P extends PageOf<T>>(
  first: P | undefined,
): { readonly run: Run<T, P> | undefined; readonly more: (page: P) => void } {
  const [held, setHeld] = useState<{
    readonly first: P | undefined;
    readonly run: Run<T, P> | undefined;
  }>({ first: undefined, run: undefined });
  let { run } = held;
  if (first !== undefined && first !== held.first) {
    run = runReadAgain(run, first);
    setHeld({ first, run });
  }
  const behind = run?.last;
  return {
    run,
    more: (page) =>
      setHeld((now) =>
        // Asked for behind a run that began again since: it is not what comes next.
        now.run === undefined || now.run.last !== behind
          ? now
          : { ...now, run: { items: [...now.run.items, ...page.items], last: page } },
      ),
  };
}

/**
 * The page `page` of a list, counted from one and `pageSize` long, and which it is of how many:
 * a page past the end, or no page at all, is the last or the first, and an empty list has one.
 */
export function pageOf<T>(
  items: readonly T[],
  page: number | undefined,
  pageSize = RECORD_PAGE_SIZE,
): { readonly shown: readonly T[]; readonly page: number; readonly pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current =
    page === undefined || !Number.isInteger(page) ? 1 : Math.min(Math.max(page, 1), pages);
  return {
    shown: items.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    pages,
  };
}

/**
 * The way between the pages of a list: the page before, which items of how many are shown, the
 * page after; nothing for a list of one page. Given `pageHref`, each page has an address and the
 * steps lead there; else `onPage` turns the page in place.
 */
export function Pager(props: {
  readonly page: number;
  readonly pages: number;
  readonly total: number;
  readonly pageSize: number;
  readonly pageHref?: ((page: number) => string) | undefined;
  readonly onPage?: ((page: number) => void) | undefined;
}) {
  const words = useWords().common.pager;
  if (props.pages <= 1) {
    return null;
  }
  const from = (props.page - 1) * props.pageSize + 1;
  const to = Math.min(props.page * props.pageSize, props.total);
  const step = (label: string, target: number, there: boolean) => {
    if (!there) {
      return (
        <span className="sc-button sc-button-secondary sc-button-sm" aria-disabled="true">
          {label}
        </span>
      );
    }
    return props.pageHref === undefined ? (
      <Button variant="secondary" size="sm" onClick={() => props.onPage?.(target)}>
        {label}
      </Button>
    ) : (
      <a className="sc-button sc-button-secondary sc-button-sm" href={props.pageHref(target)}>
        {label}
      </a>
    );
  };
  return (
    <nav className="sc-pager" aria-label={words.label}>
      {step(words.previous, props.page - 1, props.page > 1)}
      <span className="sc-pager-range">{words.range(from, to, props.total)}</span>
      {step(words.next, props.page + 1, props.page < props.pages)}
    </nav>
  );
}
