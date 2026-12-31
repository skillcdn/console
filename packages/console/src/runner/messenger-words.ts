import { lineToRun } from "../cli/to-run.js";
import { MAX_SAID_BEFORE, MAX_SIGNAL_LENGTH } from "../limits.js";
import { firstOf } from "../text.js";
import { wakeTextOf } from "./message.js";
import type { WakePart } from "./types.js";

// What a wake from a messenger carries of a message, and of what was said before it, within
// the text a signal holds: the bounds, and the arithmetic that keeps to them, the same for
// every messenger so that a wake reads alike wherever it came from. What a message shows, and
// every sentence of a wake, is each source's own.

/** A stretch of time as a line says it: whole seconds, minutes, hours or days, one at the least. */
export function stretchOf(seconds: number): string {
  const counted = (count: number, word: string): string =>
    `${count} ${word}${count === 1 ? "" : "s"}`;
  if (seconds < 60) {
    return counted(Math.max(1, Math.floor(seconds)), "second");
  }
  if (seconds < 3600) {
    return counted(Math.floor(seconds / 60), "minute");
  }
  return seconds < 86_400
    ? counted(Math.floor(seconds / 3600), "hour")
    : counted(Math.floor(seconds / 86_400), "day");
}

/** A command a source names, as it is: what stands for `line` where whoever asks the source to read or to send gives none. */
export const asItIs = (command: string): string => command;

/** An interval, in milliseconds, as a line says how often something comes. */
export function everyWords(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes === 60
    ? "once an hour"
    : minutes % 60 === 0
      ? `every ${minutes / 60} hours`
      : `every ${minutes} minutes`;
}

/** Something that hangs under a message: what the source says of it, and what it shows. */
export interface Under {
  readonly says: string;
  readonly words: string;
  /** Whether it is a message someone passed on, or one a link to it brought along. */
  readonly passedOn: boolean;
}

/** A message as a wake carries it: its writer's own words, and what hangs under it, each apart. */
export interface Said {
  readonly words: string;
  readonly under: readonly Under[];
}

/**
 * A message within `most` characters of what it shows, its own words first and what hangs under
 * it after: what is past them ends in `…` or is left out, and `length` says how long the whole
 * was, for the line that says so.
 */
export function carriedOf(said: Said, most: number): Said & { readonly length: number } {
  let room = most;
  const within = (words: string): string => {
    const kept = words.length > room ? `${firstOf(words, room)}…` : words;
    room -= Math.min(words.length, room);
    return kept;
  };
  const words = within(said.words);
  const under: Under[] = [];
  for (const one of said.under) {
    if (room <= 0) {
      break;
    }
    under.push({ ...one, words: within(one.words) });
  }
  return {
    words,
    under,
    length: said.under.reduce((sum, one) => sum + one.words.length, said.words.length),
  };
}

/**
 * What the line that leads a message says where its words were cut: after how many, of how many,
 * and, where the account's own command was not asked for them whole, the flag that does.
 */
export const cutSaid = (most: number, length: number, asked = true): string =>
  ` (cut after ${most} of its ${length} characters${asked ? "" : ": --full"})`;

/**
 * How many messages the line that reads further back asks for, after a read of `limit`: as many
 * as a source reads where nothing is said, then as many as it reads at the most; none past those.
 */
export const furtherThan = (limit: number, usual: number, most: number): number | undefined =>
  limit < usual ? usual : limit < most ? most : undefined;

/** How many messages of a place `console agent messages` reads where nothing says how many. */
export const MESSAGES_UNLESS_SAID = 5;

/**
 * How many messages a line that counted some names to its command, so that who runs it reads
 * what the line counts and does not ask twice: as many, up to what a source reads at the most;
 * none where the command reads as many unasked.
 */
export const asksFor = (count: number, most: number): number | undefined =>
  count <= MESSAGES_UNLESS_SAID ? undefined : Math.min(count, most);

/**
 * How many messages the line of a wake asks for, which counted so many said before the message
 * that woke: those and that one, up to what a source reads at the most, and never as few as the
 * wake carries itself, since what it only counts may lie behind those.
 */
export const furtherBackOf = (said: number, usual: number, most: number): number =>
  Math.min(Math.max(usual, said + 1), most);

/** The command that reads a place, named as a wake's key names it, and how many of its messages where that is said. */
export const readLine = (place: string, limit?: number): string =>
  lineToRun(`console agent messages ${place}${limit === undefined ? "" : ` --limit ${limit}`}`);

/** A message's parts as a wake carries them, after the line of the source's own that leads them. */
export const partsOf = (said: Said): WakePart[] => [
  ...(said.words === "" ? [] : [{ words: said.words }]),
  ...said.under.flatMap((one) => [{ says: one.says }, { words: one.words }]),
];

/** The most of a message a wake carries: the agent reads the rest with the messenger's own tool. */
export const MAX_WAKE_TEXT = 4000;
/**
 * The most the message itself takes of the text a signal carries, its lines begun as that text
 * begins them: what is left is for what was said before it and for who else is there. A message of a
 * great many short lines comes to more than this within `MAX_WAKE_TEXT`, and is cut shorter.
 */
export const MAX_LEAD_LENGTH = MAX_SIGNAL_LENGTH - 2500;

/**
 * The message that wakes, as its wake leads with it: `carried` answers the parts with so much
 * of the message, the source's own line first, and is asked for so much as a wake carries, and
 * for half as much each time its lines are so many that, begun as a signal's text begins them,
 * they would leave no room for anything else.
 */
export function leadOf(carried: (most: number) => WakePart[]): WakePart[] {
  let most = MAX_WAKE_TEXT;
  let parts = carried(most);
  while (most > 250 && wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length > MAX_LEAD_LENGTH) {
    most = Math.floor(most / 2);
    parts = carried(most);
  }
  return parts;
}

/**
 * What a wake carries of what was said before the message that raised it: so many messages at
 * the most, so much of each, and so much of them together as the text a signal carries holds.
 */
export const MAX_BEFORE = MAX_SAID_BEFORE;
export const MAX_BEFORE_TEXT = 500;
export const MAX_BEFORE_LENGTH = 3000;
/**
 * The most of one earlier message where few are carried (ADR-0166): they share what a wake holds
 * of them, so that one long message is read whole in its wake and not fetched again, and each of
 * many is still cut at `MAX_BEFORE_TEXT`.
 */
export const MAX_BEFORE_MOST = 2000;
/** What a line that leads an earlier message takes of that share, about. */
export const BEFORE_LINE = 200;
/**
 * How many earlier messages a wake carries where the agent's conversation holds nothing of the
 * place (ADR-0166): the last few, whoever wrote them, to take up what was being said.
 */
export const MAX_BEFORE_ANEW = 5;

/**
 * What a wake holds of the earlier messages together: so many characters, or less where the
 * message itself and the lines after them, `around`, leave less of a signal's text.
 */
export const roomBefore = (around: readonly WakePart[]): number =>
  Math.min(MAX_BEFORE_LENGTH, MAX_SIGNAL_LENGTH - wakeTextOf(around).length - 200);

/**
 * The earlier messages a wake carries, of `latest`, the latest first, within `together`
 * characters of a signal's text: as many as fit, the latest of them, answered the oldest first.
 * `carry` answers a message's two parts, the line that leads it and its words, with so much of
 * the words.
 *
 * Few share the room among them, so that one long message is read whole where it is the only
 * one: of each, that much divided by how many there are, less the line that leads it, never
 * less than `MAX_BEFORE_TEXT` nor more than `MAX_BEFORE_MOST`. A message takes more of a wake
 * than its characters where its lines are many, each begun as a signal's text begins one: where
 * the latest does not fit at its share and is all there is to carry, it is cut shorter by
 * halves until it fits, down to the least a message is carried of, rather than left out.
 */
export function earlierWithin<Message>(
  latest: readonly Message[],
  together: number,
  carry: (message: Message, most: number) => readonly [WakePart, WakePart],
): { readonly message: Message; readonly parts: readonly [WakePart, WakePart] }[] {
  const room = together - 1;
  const most = Math.max(
    MAX_BEFORE_TEXT,
    Math.min(MAX_BEFORE_MOST, Math.floor(together / Math.max(1, latest.length)) - BEFORE_LINE),
  );
  const carried: {
    readonly message: Message;
    readonly parts: readonly [WakePart, WakePart];
  }[] = [];
  let length = 0;
  for (const message of latest) {
    const parts = carry(message, most);
    const takes = wakeTextOf(parts).length + 1;
    if (length + takes > room) {
      break;
    }
    carried.unshift({ message, parts });
    length += takes;
  }
  const newest = latest[0];
  for (
    let less = Math.floor(most / 2);
    carried.length === 0 && newest !== undefined && most > MAX_BEFORE_TEXT;
    less = Math.floor(less / 2)
  ) {
    const cut = Math.max(MAX_BEFORE_TEXT, less);
    const parts = carry(newest, cut);
    if (wakeTextOf(parts).length + 1 <= room) {
      carried.push({ message: newest, parts });
    }
    if (cut === MAX_BEFORE_TEXT) {
      break;
    }
  }
  return carried;
}
