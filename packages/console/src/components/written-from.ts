import { useRef } from "react";

// Which version of a page a form's words are written from (docs/specs/rest/documents-and-rules.md),
// for the forms that write one: a document's and the rules'.

/** What the page a form is on holds now: its version and its words, as one text. */
export interface HeldWords {
  readonly version: number;
  readonly words: string;
}

/**
 * The version a form's write is held to, answered for the words about to be sent: the one the
 * page had as the writing began, `0` where there was none. The page is read again while the
 * form is open, and what another wrote meanwhile is not what this was written from: such a
 * write is refused. Words the form sent itself are known to it whatever came of the sending,
 * which may have been taken with a picture after them refused, or with the answer lost: where
 * the page holds them, the writing goes on from there.
 */
export function useWrittenFrom(held: HeldWords | undefined): (sending: string) => number {
  const from = useRef(held?.version ?? 0);
  const sent = useRef<Set<string>>(new Set());
  return (sending) => {
    if (held !== undefined && sent.current.has(held.words)) {
      from.current = held.version;
    }
    sent.current.add(sending);
    return from.current;
  };
}
