import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { firstOf } from "../text.js";
import { wakeTextOf } from "./message.js";
import type { WakePart } from "./types.js";

// What a gathered wake holds (ADR-0216), whichever messenger a source listens to: how many
// conversations one wake reads and names, how many messages it carries of each and which, and
// how the conversations share the text of one signal. What is noted, how it is read and what
// each line says is each source's own; the interval and its clock are in `messenger-queue.ts`.

/** How many conversations one gathered wake reads, the ones noted first; the rest it names. */
export const MAX_GATHER_READ = 12;
/** How many of the rest it names by their ids before it counts them. */
export const MAX_GATHER_NAMED = 20;
/** How many messages it carries of a conversation, the latest, and how much of each. */
export const MAX_GATHER_EACH = 3;
const MAX_GATHER_TEXT = 400;
/** What a gathered wake leaves unused of the text a signal carries. */
export const GATHER_MARGIN = 200;

/**
 * The few messages a gathered wake carries of a conversation, of those new to the agent there:
 * a person's rather than an app's, and of either the latest, in the order `inTime` puts them.
 */
export function fewOf<Message>(
  fresh: readonly Message[],
  byPerson: (message: Message) => boolean,
  inTime: (one: Message, other: Message) => number,
): Message[] {
  const persons = fresh.filter(byPerson).slice(-MAX_GATHER_EACH);
  const left = MAX_GATHER_EACH - persons.length;
  return [
    ...persons,
    ...(left > 0 ? fresh.filter((message) => !byPerson(message)).slice(-left) : []),
  ].sort(inTime);
}

/**
 * So much of a message's words as a gathered wake carries, and what the line of the source's
 * own before them says of a cut: said after the words, it would read as theirs.
 */
export function gatheredWords(words: string): { readonly cut: string; readonly part: WakePart } {
  const cut =
    words.length > MAX_GATHER_TEXT
      ? `, cut after ${MAX_GATHER_TEXT} of its ${words.length} characters`
      : "";
  return { cut, part: { words: cut === "" ? words : `${firstOf(words, MAX_GATHER_TEXT)}…` } };
}

/** A conversation as a gathered wake says it: with its messages, or in the one line that names it where they do not fit. */
export interface GatheredPlace {
  /** Whether a person wrote any of what is new there: a wake that carries such a conversation wakes. */
  readonly person: boolean;
  readonly whole: readonly WakePart[];
  readonly brief: WakePart;
}

/**
 * The parts of a gathered wake within the text a signal carries: its first line, then the
 * conversations, those a person wrote in first, whole for as many as fit in that order and in
 * its one line each of the others, then what the source says after them. With them, the
 * conversations said whole, whose messages the wake carries.
 */
export function gatheredWithin<Place extends GatheredPlace>(
  first: WakePart,
  gathered: readonly Place[],
  rest: readonly WakePart[],
): { readonly parts: WakePart[]; readonly whole: Place[]; readonly places: Place[] } {
  // The conversations a person wrote in first: what an app posted is read after.
  const places = [
    ...gathered.filter((one) => one.person),
    ...gathered.filter((one) => !one.person),
  ];
  const lengthOf = (parts: readonly WakePart[]): number =>
    wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length;
  let room =
    MAX_SIGNAL_LENGTH -
    GATHER_MARGIN -
    lengthOf([first, ...places.map((one) => one.brief), ...rest]);
  const whole: Place[] = [];
  const said = places.map((one) => {
    const takes = lengthOf(one.whole) - lengthOf([one.brief]);
    if (takes > room) {
      return [one.brief];
    }
    room -= takes;
    whole.push(one);
    return one.whole;
  });
  return { parts: [first, ...said.flat(), ...rest], whole, places };
}
