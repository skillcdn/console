import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { firstOf } from "../text.js";
import { wakeTextOf } from "./message.js";
import type { WakePart } from "./types.js";

// What a gathered wake holds (ADR-0216), whichever messenger a source listens to: how many
// conversations one wake reads and names, how many messages it carries of each and which,
// how the conversations share the text of one signal, what is remembered of what is noted while
// a hand-over reads, how often in a row a read came to an answer that passes and may last, and
// from when on a message it raises a wake for comes late. What is noted, how it is read and what
// each line says is each source's own; the interval and its clock are in `messenger-queue.ts`.

/** How many conversations one gathered wake reads, the ones noted first; the rest it names. */
export const MAX_GATHER_READ = 12;
/** How many of the rest it names by their ids before it counts them. */
export const MAX_GATHER_NAMED = 20;
/** How many messages it carries of a conversation, the latest, and how much of each. */
export const MAX_GATHER_EACH = 3;
const MAX_GATHER_TEXT = 400;
/**
 * From how long after a message was written the wake a gathering raises for it says that it
 * comes late: one younger reaches the agent as soon as a wake of its event might, which a
 * gathering that reads while the event is on its way raises in its place.
 */
export const LATE_FROM_MS = 60_000;
/** What a gathered wake leaves unused of the text a signal carries. */
export const GATHER_MARGIN = 200;
/** How many messages noted in a conversation while a hand-over reads it are remembered: past them, the latest stands in the last one's place. */
const MAX_NOTED_MEANWHILE = 50;

/**
 * What a source notes in a conversation while a hand-over reads it: the messages, by what the
 * source keeps a message under, in the order noted. A conversation has a list from the moment
 * its read is asked until the hand-over is through with it, and at no other time: what is
 * written meanwhile is not let go with what was read, and a note of before the read, which the
 * read answers unless its message was deleted since, holds nothing back.
 */
export type NotedMeanwhile = Map<string, string[]>;

/** Remembers a message noted in a conversation, where a hand-over reads that conversation at this moment. */
export function noteMeanwhile(
  meanwhile: NotedMeanwhile,
  conversation: string,
  message: string,
): void {
  const noted = meanwhile.get(conversation);
  if (noted === undefined) {
    return;
  }
  if (noted.length >= MAX_NOTED_MEANWHILE) {
    noted.pop();
  }
  noted.push(message);
}

/**
 * The first message noted in a conversation while it was read that is after what was read
 * (`upTo`), in the order `inTime` puts two in: what the conversation waits on from. The first
 * of all of them where nothing was read (`undefined`), as of a conversation refused; nothing
 * where all that was noted meanwhile was read, or nothing was noted.
 */
export function firstNotedAfter(
  meanwhile: NotedMeanwhile,
  conversation: string,
  upTo: string | undefined,
  inTime: (one: string, other: string) => number,
): string | undefined {
  return (meanwhile.get(conversation) ?? [])
    .filter((message) => upTo === undefined || inTime(upTo, message) < 0)
    .sort(inTime)[0];
}

/**
 * After how many hand-overs in a row at which a conversation's read came to an answer that
 * passes and may last, a failure of the messenger's own say, the conversation is said as not
 * read, once. In its turn among the others it would take one of the reads of every hand-over
 * for as long as that lasts, and so many such would keep every other conversation back.
 */
export const MAX_GATHER_PASSING = 4;
/** For how many conversations of a source that is remembered, the latest counted. */
const MAX_GATHER_COUNTED = 200;

/** For how many hand-overs in a row the read of a conversation came to such an answer (`MAX_GATHER_PASSING`). */
export interface GatherCount {
  /** Counts one more, and answers whether they are so many now. */
  passing(conversation: string): boolean;
  /** Begins the count anew: the read was answered otherwise, or the conversation was said as not read. */
  anew(conversation: string): void;
}

/** The counts of each source, by the map of what it keeps. */
const COUNTED = new WeakMap<object, Map<string, number>>();

/**
 * The count of a source, by what it keeps, which a runner hands every run of the source as the
 * same map: held in memory beside it, so that a connection that breaks between two hand-overs
 * costs no count, and a runner started again counts anew. A read that came to nothing
 * otherwise, a limit or no answer in time, is told to neither.
 */
export function gatherCount(kept: object): GatherCount {
  const counted = COUNTED.get(kept) ?? new Map<string, number>();
  COUNTED.set(kept, counted);
  return {
    passing(conversation) {
      const times = (counted.get(conversation) ?? 0) + 1;
      counted.delete(conversation);
      counted.set(conversation, times);
      for (const oldest of [...counted.keys()].slice(0, -MAX_GATHER_COUNTED)) {
        counted.delete(oldest);
      }
      return times >= MAX_GATHER_PASSING;
    },
    anew(conversation) {
      counted.delete(conversation);
    },
  };
}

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
 * What a conversation's line says of the messages it carries (`picked`), of those new to the
 * agent there (`fresh`), both in the order written: which they are where not all of them are
 * there, or `more` were written before, and their order where they are several. That a person's
 * were taken before an app's is said only where it left a later message out: of an app's posts
 * alone it would say that a person wrote them.
 */
export function hereSaid<Message>(
  fresh: readonly Message[],
  picked: readonly Message[],
  more: boolean,
): string {
  const order = picked.length === 1 ? "" : ", the oldest first";
  if (picked.length === fresh.length && !more) {
    return order;
  }
  if (fresh.slice(-picked.length).every((message) => picked.includes(message))) {
    return `, the latest ${picked.length === 1 ? "" : `${picked.length} `}of them here${order}`;
  }
  return `, ${picked.length} of them here, a person's taken before an app's${order}`;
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
