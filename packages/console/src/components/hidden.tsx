import type { ReactNode } from "react";
import { useWords } from "../i18n/index.js";
import { refusedIn } from "../text.js";
import { Badge } from "./ui.js";

// A session's record is kept and answered exactly as it was written, whatever stands in it, and
// an agent reads all of it. So its page says where a character stands that is not shown and that
// no text a member sends may hold (ADR-0358): in the place of each run of them, the first by its
// code point and how many there are.

/** Characters that are not shown, one directly after another. */
export interface HiddenRun {
  /** Where in the text the run begins. */
  readonly at: number;
  /** The first of them, as Unicode writes a code point: `U+E0041`. */
  readonly codePoint: string;
  readonly count: number;
}

/** How many runs of one text are drawn as marks; those past them are written out among its words. */
export const MAX_MARKS = 200;

const ESCAPE = 0x1b;
/** What follows an escape in a colour or a move of a terminal, and stands on the page for anyone to read: `[32m`. */
const TERMINAL = /^\[[\d;?]*[A-Za-z]/;

const wordsOf = ({ codePoint, count }: Omit<HiddenRun, "at">): string =>
  count === 1 ? codePoint : `${codePoint} ×${count}`;

/** Parts of a text in one string, for where no mark can stand, a title say: each run in brackets. */
const written = (parts: readonly (string | HiddenRun)[]): string =>
  parts.map((part) => (typeof part === "string" ? part : `[${wordsOf(part)}]`)).join("");

/**
 * A text in its parts, in order: words as they are, and the runs in it of what is not shown, `most`
 * of them and the rest written out. What is given is all of a text, or says how many are left of it.
 */
export function hiddenIn(text: string, most = MAX_MARKS): readonly (string | HiddenRun)[] {
  const parts: (string | HiddenRun)[] = [];
  let run: HiddenRun | undefined;
  let runs = 0;
  /** Up to where the text is in the parts, or in the run that is not yet. */
  let from = 0;
  let past = most > 0 ? -1 : 0;
  for (const { at, codePoint } of refusedIn(text, "text")) {
    if (codePoint === ESCAPE && TERMINAL.test(text.slice(at + 1, at + 32))) {
      continue;
    }
    if (run !== undefined && at === from) {
      run = { ...run, count: run.count + 1 };
    } else {
      if (run !== undefined) {
        parts.push(run);
        runs += 1;
        past = runs === most ? parts.length : past;
      }
      if (at > from) {
        parts.push(text.slice(from, at));
      }
      const name = `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
      run = { at, codePoint: name, count: 1 };
    }
    from = at + (codePoint > 0xffff ? 2 : 1);
  }
  if (run !== undefined) {
    parts.push(run);
  }
  if (from < text.length) {
    parts.push(text.slice(from));
  }
  return past < 0 ? parts : [...parts.slice(0, past), written(parts.slice(past))];
}

/** A text with what is not shown in it written out, for where a string alone can stand. */
export const hiddenWritten = (text: string): string => written(hiddenIn(text));

/** One mark: small and quiet, and what it stands for where the pointer rests on it. */
export function HiddenMark(props: Omit<HiddenRun, "at">) {
  const words = useWords().agents.page.live;
  return <Badge title={words.hidden(props.count, props.codePoint)}>{wordsOf(props)}</Badge>;
}

/** A text of the record, with a mark in the place of each run of what is not shown in it. */
export function Shown(props: { readonly text: string }): ReactNode {
  return hiddenIn(props.text).map((part) =>
    typeof part === "string" ? (
      part
    ) : (
      <HiddenMark key={part.at} codePoint={part.codePoint} count={part.count} />
    ),
  );
}
