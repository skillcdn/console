import { type RefObject, useEffect, useRef } from "react";

// What a page does for whoever does not see it change: a press takes a form away and puts what
// goes on in its place, and that goes on by itself, step after step, to its end. It is said, and
// the focus is taken to it, which stood on the button that went away.

/**
 * What is said as the page changes, and shown to nobody. The region is on the page before it has
 * anything to say: one that comes with its words in it is read out by few screen readers.
 */
export function Said(props: { readonly children: string | undefined }) {
  return (
    <p className="sc-visually-hidden" role="status">
      {props.children}
    </p>
  );
}

/**
 * The heading of what a page shows now, for the page to put on it: once that is another thing
 * than it was (`shown`), the focus goes there where it stood on nothing, as it does when what
 * was pressed went away. Whoever stands elsewhere on the page stays there, and so does everybody
 * as the page opens (`shown` is nothing until there is something), but for one that takes the
 * place of a page whose form was sent, which `from` names.
 */
export function useHeadingOf(
  shown: string | undefined,
  from?: string,
): RefObject<HTMLHeadingElement | null> {
  const heading = useRef<HTMLHeadingElement>(null);
  const before = useRef(from);
  useEffect(() => {
    if (shown === undefined || shown === before.current) {
      return;
    }
    const opens = before.current === undefined;
    before.current = shown;
    const { activeElement } = document;
    if (!opens && (activeElement === null || activeElement === document.body)) {
      heading.current?.focus();
    }
  }, [shown]);
  return heading;
}
