import { createHash } from "node:crypto";
import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { firstOf, withoutForbiddenCodePoints } from "../text.js";
import { wakeTextOf } from "./message.js";
import { GATHER_MARGIN } from "./messenger-gather.js";
import { GATHER_LEAST_MS } from "./messenger-queue.js";
import { ENDED, unlessEnded } from "./messenger-reads.js";
import { stretchOf } from "./messenger-words.js";
import type {
  WakeAccount,
  WakeHost,
  WakePart,
  WakeWriter,
  WakeWriterRemoved,
  WriterHow,
} from "./types.js";

// Who wrote decides whether what is said to an agent account wakes it at once (ADR-0354),
// whichever messenger a source listens to. A member of the console wakes it as ever; someone
// outside the console is gathered, and handed over at an interval of its own in one wake,
// writer by writer; a conversation the account answered in wakes at once for a while, within a
// bound a writer and a bound a day; and the account says of a writer how it takes them. What an
// outsider is at a messenger, and how a writer and a place are said, is each source's own.
//
// Kept among what a source keeps (`WakeHost.kept`): counts, ids and moments under names that
// begin `out:`, never a word of a message. The beginning of a message a hand-over carries is
// held in memory alone, so a runner started again hands over the counts and where to read.

/** How often what outsiders wrote is handed over where the desk says nothing, and the least it may say. */
export const OUTSIDERS_EVERY_MS = 30 * 60_000;
export const OUTSIDERS_LEAST_MS = GATHER_LEAST_MS;
/** How many wakes at once one outsider causes within an hour, and outsiders altogether within a day, where the desk says nothing. */
export const OUTSIDERS_AN_HOUR = 20;
export const OUTSIDERS_A_DAY = 100;
/** For how long after the account's last word in a place what an outsider writes there wakes at once. */
export const OUTSIDERS_LIVE_MS = 60 * 60_000;
/**
 * How long a wake at once of an outsider's waits for the writer to be done: so long after the
 * latest message, and no longer than the most after the first. While the agent is at work it
 * waits for the turn to end besides, no longer than the last of them.
 */
export const OUTSIDERS_SETTLE_MS = 15_000;
export const OUTSIDERS_SETTLE_MOST_MS = 60_000;
export const OUTSIDERS_AT_WORK_MOST_MS = 10 * 60_000;
const SETTLE_LOOK_MS = 5000;
/** How long after a hand-over went up waiting it is first looked at whether the agent read it. */
const WAITED_LOOK_MS = 60_000;
/** For how long what the console said of a writer is gone by, and for how long that it said nothing. */
const STANDS_FOR_MS = 10 * 60_000;
const UNKNOWN_FOR_MS = 60_000;
/** How many writers, and how many places a writer wrote in, are kept by name: the latest. */
export const OUTSIDERS_WRITERS_MOST = 150;
export const OUTSIDERS_PLACES_MOST = 150;
/** How much of a message a hand-over carries, how many of a place, and how many writers the page is told wrote most. */
const BEGINNING = 300;
const CARRIED_EACH = 3;
/** Of how many messages that wait of one writer in one place a run knows each by its id: past them, how many wait, the first and the latest. */
const WAITING_KNOWN = 100;
export const OUTSIDERS_MOST_NAMED = 3;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Who a writer is to the agent, for whether their word wakes it at once: a supervisor of its
 * own, another member of the console, a full member of the messenger's workspace the console
 * knows nobody for, someone outside, or nobody the console says anything of. That last is two
 * answers: `unknown`, where the console is told nothing of them, which wakes as it always did;
 * and `unanswered`, where the console did not answer, which wakes as well and is never left by
 * the account's word, since a supervisor may be the writer.
 */
export type WriterStands =
  "supervisor" | "member" | "colleague" | "outsider" | "unknown" | "unanswered";

/** What a messenger's own is in how its source keeps and says what outsiders wrote. */
export interface OutsiderShape {
  /** The source's name, as a wake's key begins with it, and its messenger as a line names it. */
  readonly source: string;
  readonly messenger: string;
  /** Whether a text is an account, a place and a message as the source spells them. */
  readonly writer: (text: string) => boolean;
  readonly place: (text: string) => boolean;
  readonly message: (text: string) => boolean;
  /** Whether the one message was written before the other, and when one was, in milliseconds since the epoch. */
  readonly before: (one: string, other: string) => boolean;
  readonly writtenAt: (message: string) => number;
  /** A writer and a place as a line says them where this run heard nothing of them. */
  readonly who: (writer: string) => string;
  readonly where: (place: string) => string;
}

/** A message said to the agent, as its source hands it to be taken. */
export interface OutsiderWritten {
  readonly writer: string;
  readonly place: string;
  readonly message: string;
  readonly stands: WriterStands;
  /** Whether its wake would wait anyway (ADR-0214): said to others in a thread the account follows. */
  readonly waits: boolean;
  /** Whether it was said in a direct conversation, which a hand-over says first. */
  readonly direct: boolean;
  /** The writer and the place as a line of the source's says them. */
  readonly who: string;
  readonly where: string;
  /** The message's words, of which the beginning is held in memory for the hand-over. */
  readonly words: string;
}

/**
 * How a message is taken: it wakes at once; it wakes once its writer is done (`settle`), an
 * outsider's; it is held for the hand-over; or it is left, by the account's word, with a count.
 */
export type OutsiderTaken = "wake" | "settle" | "held" | "left";

/** The day's counts of what outsiders wrote to an account, as its runner says them (ADR-0354). */
export interface OutsideCounts {
  /** When the day began, in milliseconds since the epoch, by the clock every machine agrees on. */
  readonly day: number;
  /** How many messages outsiders said to the account that day, how many wakes those caused, and how many were left by its word. */
  readonly messages: number;
  readonly wakes: number;
  readonly left: number;
  /** How many messages wait to be handed over. */
  readonly waiting: number;
  /** Who wrote most that day, the first few: an account as the messenger spells it, never a name. */
  readonly most: readonly { readonly writer: string; readonly messages: number }[];
}

const HANDED = "out:handed";
const DAY = "out:day";
const REST = "out:rest";
const LEFT = "out:left";
const WAITED = "out:waited";
const WRITER = "out:w:";
const PLACE = "out:p:";
const OWN = "out:o:";
/** Under which a removal the account's runner went by stands, by the first of its digest, with the moment it stands until. */
const GONE = "out:gone:";
const GONE_NAMED = /^[0-9a-f]{16}$/;

/** Whether a name is one of these, which a source keeps apart from its latest names: they bound themselves. */
export const outsidersKept = (name: string): boolean => name.startsWith("out:");

const NUMBER = /^[0-9]{1,16}$/;
const numbers = (value: string, count: number): number[] | undefined => {
  const fields = value.split(" ");
  return fields.length === count && fields.every((one) => NUMBER.test(one))
    ? fields.map(Number)
    : undefined;
};

interface WriterKept {
  day: number;
  messages: number;
  wakes: number;
  /** What the writer caused within the hour, by the minute each was counted in (`Hour`). */
  hour: Hour;
  /** How many of its messages were left by the account's word, since that word. */
  left: number;
  /** The latest message of its own that was left, so that one sent again is counted once. */
  last: string;
}

/**
 * What one writer caused within the hour: wakes at once, and wakes that wait (ADR-0214), each
 * counted in the minute it was raised in, so that the hour slides. The minutes of an hour and
 * the one before them are held, sixty-one, however many a desk lets a writer cause: within any
 * sixty minutes, never more than the desk's bound.
 *
 * Kept as the first of those minutes and two digits for each from there on (`29763123:0100000a`,
 * to the base of thirty-six): the whole hour is within what a runner's file holds under one
 * name, two hundred characters, whichever minutes were counted in.
 */
type Hour = readonly (readonly [minute: number, count: number])[];
const HOUR_MINUTES = 60;
const HOUR_SAID = /^(?:-|[0-9]{1,9}:(?:[0-9a-z]{2}){1,61})$/;
/** As many as two digits say: more than a desk may let a writer cause within the hour. */
const MINUTE_MOST = 36 ** 2 - 1;

const hourOf = (text: string): Hour | undefined => {
  if (!HOUR_SAID.test(text)) {
    return undefined;
  }
  const [first = "", counts = ""] = text.split(":");
  return (counts.match(/../g) ?? []).flatMap((count, at) => {
    const many = Number.parseInt(count, 36);
    return many === 0 ? [] : [[Number(first) + at, many] as const];
  });
};

const hourSaid = (hour: Hour): string => {
  const [first] = hour[0] ?? [];
  const [last] = hour.at(-1) ?? [];
  if (first === undefined || last === undefined) {
    return NONE;
  }
  const counts = new Map(hour);
  return `${first}:${Array.from({ length: last - first + 1 }, (_, at) =>
    (counts.get(first + at) ?? 0).toString(36).padStart(2, "0"),
  ).join("")}`;
};

/** The minutes of it that count still at a minute: that one and the sixty before it. */
const hourWithin = (hour: Hour, minute: number): Hour =>
  hour.filter(([at, count]) => count > 0 && at <= minute && minute - at <= HOUR_MINUTES);

const hourCount = (hour: Hour, minute: number): number =>
  hourWithin(hour, minute).reduce((sum, [, count]) => sum + count, 0);

/** With one more counted at a minute, or the latest one taken back (`by` of -1). */
const hourWith = (hour: Hour, minute: number, by: 1 | -1): Hour => {
  const within = hourWithin(hour, minute).map(([at, count]) => [at, count] as [number, number]);
  const latest = within.at(-1);
  if (by === -1) {
    if (latest !== undefined) {
      latest[1] -= 1;
    }
  } else if (latest !== undefined && latest[0] === minute) {
    latest[1] = Math.min(MINUTE_MOST, latest[1] + 1);
  } else {
    within.push([minute, 1]);
  }
  return within.filter(([, count]) => count > 0);
};

interface PlaceKept {
  /** How many messages wait to be handed over, and the first of them. */
  count: number;
  first: string;
  /** The latest message of the writer's heard there, and the latest that was held for a hand-over. */
  last: string;
  held: string;
}

const NONE = "-";

/** A day's counts: the messages of outsiders, the wakes at once they caused, what was left, and the hand-overs that woke. */
interface Day {
  readonly messages: number;
  readonly wakes: number;
  readonly left: number;
  readonly handed: number;
}

function writerOf(value: string | undefined, shape: OutsiderShape): WriterKept | undefined {
  const fields = (value ?? "").split(" ");
  const [days = "", messages = "", wakes = "", hours = "", lefts = "", last = ""] = fields;
  const counted = numbers([days, messages, wakes, lefts].join(" "), 4);
  const hour = hourOf(hours);
  if (
    counted === undefined ||
    hour === undefined ||
    fields.length !== 6 ||
    !(last === NONE || shape.message(last))
  ) {
    return undefined;
  }
  const [day = 0, said = 0, woke = 0, left = 0] = counted;
  return { day, messages: said, wakes: woke, hour, left, last };
}

function placeOf(value: string | undefined, shape: OutsiderShape): PlaceKept | undefined {
  const [count = "", first = "", last = "", held = "", ...more] = (value ?? "").split(" ");
  if (
    more.length > 0 ||
    !NUMBER.test(count) ||
    !shape.message(last) ||
    !(first === NONE || shape.message(first)) ||
    !(held === NONE || shape.message(held))
  ) {
    return undefined;
  }
  return { count: Number(count), first, last, held };
}

/** The writer and the place a name of a place holds, or nothing where it holds none. */
function namedOf(
  name: string,
  shape: OutsiderShape,
): { readonly writer: string; readonly place: string } | undefined {
  if (!name.startsWith(PLACE)) {
    return undefined;
  }
  const rest = name.slice(PLACE.length);
  const at = rest.indexOf("/");
  const writer = rest.slice(0, Math.max(0, at));
  const place = rest.slice(at + 1);
  return at > 0 && shape.writer(writer) && shape.place(place) ? { writer, place } : undefined;
}

/**
 * Whether what stands under one of these names fits its shape (ADR-0166), or nothing for a name
 * that is none of them: read back from a file of the desk, where anything may stand, each is
 * held to counts, moments and ids before anything goes by it.
 */
export function outsidersKeptFits(
  shape: OutsiderShape,
  name: string,
  value: string,
): boolean | undefined {
  if (!outsidersKept(name)) {
    return undefined;
  }
  if (name === HANDED || name === WAITED || name === REST || name === LEFT) {
    return NUMBER.test(value);
  }
  if (name === DAY) {
    return numbers(value, 5) !== undefined;
  }
  if (name.startsWith(WRITER)) {
    return shape.writer(name.slice(WRITER.length)) && writerOf(value, shape) !== undefined;
  }
  if (name.startsWith(OWN)) {
    return shape.place(name.slice(OWN.length)) && NUMBER.test(value);
  }
  if (name.startsWith(GONE)) {
    return GONE_NAMED.test(name.slice(GONE.length)) && NUMBER.test(value);
  }
  return namedOf(name, shape) !== undefined && placeOf(value, shape) !== undefined;
}

/** What a hand-over carries of a message: its id, when it was written and the beginning of its words. */
interface Begun {
  readonly message: string;
  readonly words: string;
  readonly cut: number;
}

/** What is held in memory beside what is kept, for one runner. */
interface Memory {
  /** The messages a hand-over carries of a place, by the place's name: the first, and the latest. */
  readonly begun: Map<string, { first: Begun | undefined; latest: Begun[] }>;
  /** The messages that wait of a place, by the place's name, in the order they were written: while this run knows every one. */
  readonly ids: Map<string, string[]>;
  /** A writer and a place as a line says them, and whether the place is a direct conversation. */
  readonly who: Map<string, string>;
  readonly where: Map<string, { readonly says: string; readonly direct: boolean }>;
  /** What the console said of a writer, and until when it is gone by. */
  readonly stands: Map<string, { readonly stands: WriterStands; readonly until: number }>;
  /** How a writer's last message was taken: one held or left shows nobody that the agent has it. */
  readonly quiet: Map<string, boolean>;
  /** The wakes that wait for their writer to be done, by place. */
  readonly settling: Map<string, Settling>;
  /** When the source last handed over or first listened, where nothing is kept of outsiders yet. */
  marked: number | undefined;
  /** Whether the console refused a hand-over as it was written: the next goes up without the words. */
  wordless: boolean;
  /** What the console answered of an account a moment ago, for the wake that follows the asking. */
  readonly answered: Map<string, { readonly answer: WakeWriter; readonly until: number }>;
  /** Whose words were removed at the console, as it was last read: the same one is gone through once. */
  removed: readonly WakeWriterRemoved[] | undefined;
}

interface Settling {
  readonly writer: string;
  /** The message the wake is for, the latest there. */
  readonly message: string;
  readonly first: number;
  readonly waiting: AbortController;
  readonly raise: () => void;
  readonly dropped: () => void;
}

const MEMORY = new WeakMap<object, Memory>();
const MAX_REMEMBERED = 2000;

function memoryOf(kept: object): Memory {
  const memory = MEMORY.get(kept) ?? {
    begun: new Map(),
    ids: new Map(),
    who: new Map(),
    where: new Map(),
    stands: new Map(),
    quiet: new Map(),
    settling: new Map(),
    marked: undefined,
    wordless: false,
    answered: new Map(),
    removed: undefined,
  };
  MEMORY.set(kept, memory);
  return memory;
}

/** Remembers one more under a name, the latest so many. */
function remember<Value>(map: Map<string, Value>, name: string, value: Value): void {
  map.delete(name);
  map.set(name, value);
  for (const oldest of map.keys()) {
    if (map.size <= MAX_REMEMBERED) {
      break;
    }
    map.delete(oldest);
  }
}

/**
 * Whether the console refused a wake as it is written, and why by its code: its schema's
 * answer, which the same text meets again however often it is sent. An outage is none, nor a
 * wake that is one too many within the hour.
 */
function refusedAsWritten(error: unknown): string | undefined {
  const { status, code } =
    typeof error === "object" && error !== null
      ? (error as { status?: unknown; code?: unknown })
      : {};
  return status === 400 || status === 413 || status === 422
    ? typeof code === "string"
      ? code
      : String(status)
    : undefined;
}

type OutsiderHost = Pick<WakeHost, "kept"> &
  Partial<
    Pick<
      WakeHost,
      "now" | "outsiders" | "writerWords" | "removedWriters" | "atWork" | "holds" | "log"
    >
  >;

/**
 * What stands for a writer whose words an administrator removed (ADR-0357), as the console
 * makes it: a digest of the wake source and the account, so that nobody's id is said again to
 * say whom to forget.
 */
export const writerDigest = (source: string, writer: string): string =>
  createHash("sha256").update(`${source}\n${writer}`).digest("hex");

/** The bounds the account's settings say (`gather.outsiders`), each the source's own where they say none. */
export function outsiderBounds(host: Pick<OutsiderHost, "outsiders">): {
  readonly every: number;
  readonly hour: number;
  readonly day: number;
} {
  const said = host.outsiders?.();
  return {
    every: Math.max(OUTSIDERS_LEAST_MS, said?.every ?? OUTSIDERS_EVERY_MS),
    hour: Math.max(0, said?.hour ?? OUTSIDERS_AN_HOUR),
    day: Math.max(0, said?.day ?? OUTSIDERS_A_DAY),
  };
}

/** What a source does with what outsiders write, by what it keeps. */
export interface Outsiders {
  /** How the account takes a writer by its own word, or nothing where it said none. */
  word(writer: string): WriterHow | undefined;
  /** What the console said of a writer a while ago, where it is gone by still. */
  stood(writer: string): WriterStands | undefined;
  /** Remembers what was said of a writer, for a while: a short one where it was not said for sure. */
  stands(writer: string, stands: WriterStands, sure?: boolean): void;
  /** Whether nothing shows that the agent has a writer's message: the last one was held or left. */
  quiet(writer: string): boolean;
  /** Takes a message said to the agent: counts it, and says whether it wakes (`OutsiderTaken`). */
  take(written: OutsiderWritten): OutsiderTaken;
  /**
   * A wake at once of a writer's went up as part of a later one, which carries its message
   * among what was said before: its count is taken back, so that several messages one wake
   * brought cost the writer's bound, and the day's, one wake.
   */
  folded(writer: string): void;
  /**
   * The account wrote in a place, at a moment: what is written there wakes at once for a
   * while. With `lets`, in a direct conversation or a thread, what was written there before
   * its word waits no more, and a wake that waits there for such a message goes up no more:
   * the account was there since. In a channel, where its word may answer nobody, everything
   * waits on.
   */
  own(place: string, at: number, lets?: boolean): void;
  /**
   * A wake went up that carried these messages of a place, the one it was raised for among
   * them: each waits no more, and a wake that waits there for one of them goes up no more.
   * What the wake did not carry waits on, however long before it was written.
   */
  brought(place: string, carried: readonly string[]): void;
  /**
   * Has a wake at once of an outsider's wait for its writer to be done (`OUTSIDERS_SETTLE_MS`):
   * `raise` is called once nothing more was written in the place for so long, and the turn
   * under way ended; a later message of the place takes the earlier one's turn, which is
   * `dropped` and counted as no wake, the later wake carrying it among what was said before.
   * The message is counted as waiting until a wake carried it (`brought`).
   */
  settle(
    host: Pick<WakeHost, "wait">,
    said: { readonly place: string; readonly writer: string; readonly message: string },
    raise: () => void,
    dropped: () => void,
  ): void;
  /** Ends the waits: what waited is raised now. */
  end(): void;
  /** When the source last handed over, or first listened, and keeps that moment. */
  handedAt(): number | undefined;
  mark(at: number): void;
  /** Hands over what waits, in one wake, and says a hand-over that waited for the agent's turn. */
  handOver(host: Pick<WakeHost, "raise" | "log">): Promise<void>;
  /** Looks whether a hand-over that waited is read by now, and wakes for it where the agent is free. */
  look(host: Pick<WakeHost, "raise" | "log">): Promise<void>;
  /** The day's counts. */
  counts(): OutsideCounts;
}

/**
 * How a message a read found was taken where it raised no wake (ADR-0354), by a name of the
 * source's own for the message: gathered for the hand-over, or left by the account's word.
 */
export type OutsideQuiet = Map<string, "gathered" | "left">;

/** What a read's line of the runner says after its wakes of the messages it raised none for, by who wrote them. */
export function quietSaid(quiet: ReadonlyMap<string, "gathered" | "left">): string {
  const all = [...quiet.values()];
  const gathered = all.filter((how) => how === "gathered").length;
  const left = all.length - gathered;
  const counted = (count: number): string => `${count} message${count === 1 ? "" : "s"}`;
  return `${gathered === 0 ? "" : `, ${counted(gathered)} gathered by who wrote, for the hand-over`}${left === 0 ? "" : `, ${counted(left)} left by the account's word of who wrote`}`;
}

/** The key a hand-over is raised under: it names no place. */
export const outsidersKey = (source: string): string => `${source}:outside`;

/**
 * What a source does with what outsiders write (`Outsiders`), by what it keeps: one for every
 * run of the source in one runner, since what is held in memory goes by the map of what it
 * keeps, which a runner hands every run as the same.
 */
export function outsidersOf(host: OutsiderHost, shape: OutsiderShape): Outsiders {
  const { kept } = host;
  const memory = memoryOf(kept);
  const now = (): number => host.now?.() ?? Date.now();
  const today = (): number => Math.floor(now() / DAY_MS);
  const set = (name: string, value: string): void => {
    kept.delete(name);
    kept.set(name, value);
  };
  const numberAt = (name: string): number => {
    const value = kept.get(name);
    return value !== undefined && NUMBER.test(value) ? Number(value) : 0;
  };
  const dayOf = (): Day => {
    const [day = -1, messages = 0, wakes = 0, left = 0, handed = 0] =
      numbers(kept.get(DAY) ?? "", 5) ?? [];
    return day === today()
      ? { messages, wakes, left, handed }
      : { messages: 0, wakes: 0, left: 0, handed: 0 };
  };
  const keepDay = (day: Day): void =>
    set(DAY, `${today()} ${day.messages} ${day.wakes} ${day.left} ${day.handed}`);
  const minute = (): number => Math.floor(now() / 60_000);
  const writerAt = (writer: string): WriterKept => {
    const was = writerOf(kept.get(`${WRITER}${writer}`), shape);
    if (was === undefined) {
      return { day: today(), messages: 0, wakes: 0, hour: [], left: 0, last: NONE };
    }
    return was.day === today() ? was : { ...was, day: today(), messages: 0, wakes: 0 };
  };
  const keepWriter = (writer: string, one: WriterKept): void => {
    set(
      `${WRITER}${writer}`,
      `${one.day} ${one.messages} ${one.wakes} ${hourSaid(hourWithin(one.hour, minute()))} ${one.left} ${one.last}`,
    );
    hold(WRITER, OUTSIDERS_WRITERS_MOST);
  };
  const placeAs = (writer: string, place: string): string => `${PLACE}${writer}/${place}`;
  const keepPlace = (name: string, one: PlaceKept): void => {
    set(name, `${one.count} ${one.first} ${one.last} ${one.held}`);
    hold(PLACE, OUTSIDERS_PLACES_MOST);
  };
  /** Takes back the count of a wake that went up as part of a later one. */
  const uncount = (writer: string): void => {
    const day = dayOf();
    keepDay({ ...day, wakes: Math.max(0, day.wakes - 1) });
    const one = writerAt(writer);
    keepWriter(writer, {
      ...one,
      wakes: Math.max(0, one.wakes - 1),
      hour: hourWith(one.hour, minute(), -1),
    });
  };
  /**
   * The messages that wait of a place, one by one, where this run knows each: it noted every
   * one of them, and none was let go of unseen. After a runner was started again, or past what
   * is remembered of a place, one that waits alone is known still, by the place's line; of
   * several only how many wait is known, and nothing is let go of them but whole.
   */
  const waitingOf = (name: string, one: PlaceKept): string[] | undefined => {
    const ids = memory.ids.get(name);
    if (ids !== undefined && ids.length === one.count) {
      return ids;
    }
    return one.count === 1 && one.first !== NONE ? [one.first] : undefined;
  };
  /** Keeps of the beginnings held of a place those of what waits still, the first as the first only where it is (`first`). */
  const keepBegun = (
    name: string,
    still: (message: string) => boolean,
    first: string | undefined,
  ): void => {
    const begun = memory.begun.get(name);
    const all = [
      ...(begun?.first === undefined ? [] : [begun.first]),
      ...(begun?.latest ?? []),
    ].filter((each) => still(each.message));
    if (all.length === 0) {
      memory.begun.delete(name);
      return;
    }
    const leads = all[0]?.message === first ? all[0] : undefined;
    memory.begun.set(name, {
      first: leads,
      latest: (leads === undefined ? all : all.slice(1)).slice(-(CARRIED_EACH - 1)),
    });
  };
  /** Keeps of a place only what waits still: `rest`, in the order it was written. */
  const keepWaiting = (name: string, one: PlaceKept, rest: readonly string[]): void => {
    keepPlace(name, { ...one, count: rest.length, first: rest[0] ?? NONE });
    const still = new Set(rest);
    keepBegun(name, (message) => still.has(message), rest[0]);
    if (rest.length === 0) {
      memory.ids.delete(name);
    } else {
      memory.ids.set(name, [...rest]);
    }
  };
  /** Ends a wake that waits in a place for its writer to be done: it goes up no more, and counts as none. */
  const unsettle = (place: string): void => {
    const one = memory.settling.get(place);
    if (one === undefined) {
      return;
    }
    memory.settling.delete(place);
    one.waiting.abort();
    one.dropped();
    uncount(one.writer);
  };
  /**
   * Lets go of what is held of a writer whose words an administrator removed at the console
   * (ADR-0357): what waits of theirs is handed over no more and wakes no more, and their id
   * goes from what is kept and from memory. Once for each removal, by the moment it stands
   * until, whichever run of the runner reads it first: what they write after is taken as
   * anyone's. The counts of a day name nobody and stay.
   */
  const forget = (): void => {
    const removed = host.removedWriters?.();
    if (removed === undefined || removed === memory.removed) {
      return;
    }
    memory.removed = removed;
    const marks = new Map<string, WakeWriterRemoved>(
      removed.map((one) => [`${GONE}${one.digest.slice(0, 16)}`, one]),
    );
    for (const name of [...kept.keys()]) {
      if (name.startsWith(GONE) && !marks.has(name)) {
        kept.delete(name);
      }
    }
    const untold = [...marks].filter(
      ([name, one]) => kept.get(name) !== String(Date.parse(one.until)),
    );
    if (untold.length === 0) {
      return;
    }
    const digests = new Set(untold.map(([, one]) => one.digest));
    const known = new Set([
      ...[...kept.keys()].flatMap((name) =>
        name.startsWith(WRITER)
          ? [name.slice(WRITER.length)]
          : (namedOf(name, shape)?.writer ?? []),
      ),
      ...memory.who.keys(),
      ...memory.stands.keys(),
      ...memory.quiet.keys(),
      ...[...memory.answered.values()].map((one) => one.answer.account),
    ]);
    for (const writer of known) {
      if (!digests.has(writerDigest(shape.source, writer))) {
        continue;
      }
      for (const [place, one] of [...memory.settling]) {
        if (one.writer === writer) {
          unsettle(place);
        }
      }
      for (const { name, place, writer: whose } of places()) {
        if (whose === writer) {
          kept.delete(name);
          memory.begun.delete(name);
          memory.ids.delete(name);
          // A direct conversation is said by whom it is with.
          if (memory.where.get(place)?.direct === true) {
            memory.where.delete(place);
          }
        }
      }
      kept.delete(`${WRITER}${writer}`);
      memory.who.delete(writer);
      memory.stands.delete(writer);
      memory.quiet.delete(writer);
      for (const [key, { answer }] of [...memory.answered]) {
        if (answer.account === writer) {
          memory.answered.delete(key);
        }
      }
    }
    for (const [name, one] of untold) {
      set(name, String(Date.parse(one.until)));
    }
  };
  /** Lets go of the oldest names of a kind past its bound: what waited under one is counted on, unnamed. */
  const hold = (kind: string, most: number): void => {
    const names = [...kept.keys()].filter((name) => name.startsWith(kind));
    for (const oldest of names.slice(0, Math.max(0, names.length - most))) {
      const waiting = kind === PLACE ? (placeOf(kept.get(oldest), shape)?.count ?? 0) : 0;
      if (waiting > 0) {
        set(REST, String(numberAt(REST) + waiting));
      }
      kept.delete(oldest);
      memory.begun.delete(oldest);
      memory.ids.delete(oldest);
    }
  };
  /** Every place something is kept of, with the writer it is of. */
  const places = (): {
    readonly name: string;
    readonly writer: string;
    readonly place: string;
    readonly one: PlaceKept;
  }[] =>
    [...kept].flatMap(([name, value]) => {
      const named = namedOf(name, shape);
      const one = named === undefined ? undefined : placeOf(value, shape);
      return named === undefined || one === undefined ? [] : [{ name, ...named, one }];
    });
  const word = (writer: string): WriterHow | undefined =>
    host.writerWords?.().find((one) => one.writer === writer)?.how;
  const ago = (at: number): string => `${stretchOf(Math.max(0, (now() - at) / 1000))} ago`;
  const counted = (count: number, what: string): string =>
    `${count} ${what}${count === 1 ? "" : "s"}`;

  const self: Outsiders & {
    /**
     * Hands over what waits, in one wake, once: answers why where the console refused the wake
     * as it is written (`refusedAsWritten`), and nothing where it took it, where nothing
     * waits, or where it was not there, which leaves everything as it waits.
     */
    handOnce(raiser: Pick<WakeHost, "raise" | "log">): Promise<{ readonly refused?: string }>;
  } = {
    word,
    stood: (writer) => {
      const was = memory.stands.get(writer);
      return was !== undefined && now() < was.until ? was.stands : undefined;
    },
    stands: (writer, stands, sure = true) =>
      remember(memory.stands, writer, {
        stands,
        until:
          now() +
          (stands === "unknown" || stands === "unanswered" || !sure
            ? UNKNOWN_FOR_MS
            : STANDS_FOR_MS),
      }),
    quiet: (writer) => memory.quiet.get(writer) === true,
    take(written) {
      forget();
      const { writer, place, message, stands } = written;
      const taken = (how: OutsiderTaken): OutsiderTaken => {
        remember(memory.quiet, writer, how === "held" || how === "left");
        return how;
      };
      // A supervisor's word wakes at once, whatever the account said of them.
      if (stands === "supervisor") {
        return taken("wake");
      }
      const how = word(writer);
      const outsider = stands === "outsider";
      if (how === undefined && !outsider) {
        return taken("wake");
      }
      const one = writerAt(writer);
      const bounds = outsiderBounds(host);
      const name = placeAs(writer, place);
      const was = placeOf(kept.get(name), shape);
      const again = was !== undefined && !shape.before(was.last, message);
      // Said to others in a thread the account follows, its wake waits as it did (ADR-0214),
      // and costs no turn of its own: nothing is gathered of it but by the account's word. An
      // outsider's is one of what that writer causes within the hour all the same: past the
      // bound it raises no more, since each is a signal the console counts and text put
      // before the account.
      if (written.waits && how !== "gathered" && how !== "off") {
        if (!outsider) {
          return taken("wake");
        }
        const within = hourCount(one.hour, minute()) < bounds.hour;
        if (again) {
          return within ? "wake" : "left";
        }
        if (within) {
          keepWriter(writer, { ...one, hour: hourWith(one.hour, minute(), 1) });
        } else {
          // Past the bound it is one of what that writer wrote, and nothing more.
          const day = dayOf();
          keepDay({ ...day, messages: day.messages + 1 });
          keepWriter(writer, { ...one, messages: one.messages + 1 });
        }
        // Kept as heard there, so that the event sent again is counted once.
        keepPlace(name, {
          count: was?.count ?? 0,
          first: was?.first ?? NONE,
          last: message,
          held: was?.held ?? NONE,
        });
        return taken(within ? "wake" : "left");
      }
      // Left by the account's word. While the console did not answer who wrote, nobody is
      // left: a supervisor of the account may be the writer, so the message is gathered.
      if (how === "off" && stands !== "unanswered") {
        // Neither woken nor gathered: a count, and one sent again counted once.
        if (one.last === NONE || shape.before(one.last, message)) {
          keepWriter(writer, { ...one, left: one.left + 1, last: message });
          const day = dayOf();
          keepDay({ ...day, left: day.left + 1, messages: day.messages + (outsider ? 1 : 0) });
          set(LEFT, String(numberAt(LEFT) + 1));
        }
        return taken("left");
      }
      if (was !== undefined && again) {
        // Heard already, the event sent again say, and counted once. What is held, for the
        // hand-over or until its own wake went up, is owed no second wake: an event the
        // messenger sends twice goes up once, when its writer is done. A member's wake that
        // did not go up is owed still.
        return was.held !== NONE && !shape.before(was.held, message) ? "held" : "wake";
      }
      remember(memory.who, writer, written.who);
      remember(memory.where, place, { says: written.where, direct: written.direct });
      if (outsider) {
        const day = dayOf();
        keepDay({ ...day, messages: day.messages + 1 });
        one.messages += 1;
      }
      one.left = 0;
      const answered = numberAt(`${OWN}${place}`);
      const live = answered > 0 && now() - answered < OUTSIDERS_LIVE_MS;
      const wakes =
        how !== "gathered" &&
        how !== "off" &&
        (!outsider ||
          ((how === "now" || live) &&
            hourCount(one.hour, minute()) < bounds.hour &&
            dayOf().wakes < bounds.day));
      if (wakes && !outsider) {
        keepWriter(writer, one);
        // Kept as heard there, so that the event sent again is counted once.
        keepPlace(name, {
          count: was?.count ?? 0,
          first: was?.first ?? NONE,
          last: message,
          held: was?.held ?? NONE,
        });
        return taken("wake");
      }
      if (wakes) {
        const day = dayOf();
        keepDay({ ...day, wakes: day.wakes + 1 });
        one.wakes += 1;
        one.hour = hourWith(one.hour, minute(), 1);
      }
      keepWriter(writer, one);
      if (!kept.has(HANDED) && memory.marked !== undefined) {
        set(HANDED, String(memory.marked));
      }
      // Counted as waiting, whether it is gathered or wakes once its writer is done: a wake
      // that waits, for a quiet or for a turn's end, is in memory alone, so what it is for is
      // kept as held until that wake went up (`brought`), and a runner that is killed
      // meanwhile leaves it to the next one's hand-over.
      const count = (was?.count ?? 0) + 1;
      const known = was === undefined || was.count === 0 ? [] : waitingOf(name, was);
      keepPlace(name, {
        count,
        first: count === 1 ? message : (was?.first ?? message),
        last: message,
        held: message,
      });
      if (known === undefined || known.length >= WAITING_KNOWN) {
        memory.ids.delete(name);
      } else {
        remember(memory.ids, name, [...known, message]);
      }
      // Held without what the console takes in no text, a character that does not show say,
      // whichever source hands the words: one left in would have the console refuse the
      // hand-over whole, and every other writer's message with it.
      const words = withoutForbiddenCodePoints(written.words, true);
      const cut = words.length > BEGINNING ? words.length : 0;
      const begun: Begun = {
        message,
        words: cut === 0 ? words : `${firstOf(words, BEGINNING)}…`,
        cut,
      };
      const held = (count === 1 ? undefined : memory.begun.get(name)) ?? {
        first: undefined,
        latest: [],
      };
      if (count === 1) {
        held.first = begun;
      } else {
        held.latest = [...held.latest, begun].slice(-(CARRIED_EACH - 1));
      }
      remember(memory.begun, name, held);
      return taken(wakes ? "settle" : "held");
    },
    folded: uncount,
    own(place, at, lets = false) {
      if (!shape.place(place)) {
        return;
      }
      const was = numberAt(`${OWN}${place}`);
      const wrote = Math.floor(Math.min(at, now()));
      set(`${OWN}${place}`, String(Math.max(was, wrote)));
      hold(OWN, OUTSIDERS_PLACES_MOST);
      if (!lets) {
        return;
      }
      // Where nobody else answers, or in a thread, the account was there since: what was
      // written before its own word waits no more, and no wake goes up for it.
      const before = (message: string): boolean => shape.writtenAt(message) <= at;
      const settling = memory.settling.get(place);
      if (settling !== undefined && before(settling.message)) {
        unsettle(place);
      }
      for (const { name, one } of places()) {
        if (!name.endsWith(`/${place}`) || one.count === 0) {
          continue;
        }
        const ids = waitingOf(name, one);
        if (ids !== undefined) {
          const rest = ids.filter((id) => !before(id));
          if (rest.length < ids.length) {
            keepWaiting(name, one, rest);
          }
        } else if (before(one.last)) {
          keepWaiting(name, one, []);
        }
      }
    },
    brought(place, carried) {
      const has = new Set(carried);
      // A wake that waits there for a message this one carried goes up no more.
      const settling = memory.settling.get(place);
      if (settling !== undefined && has.has(settling.message)) {
        unsettle(place);
      }
      for (const { name, one } of places()) {
        if (!name.endsWith(`/${place}`) || one.count === 0) {
          continue;
        }
        const ids = waitingOf(name, one);
        if (ids !== undefined) {
          const rest = ids.filter((id) => !has.has(id));
          if (rest.length < ids.length) {
            keepWaiting(name, one, rest);
          }
        }
        // Not known one by one, which of them the wake carried is not known either: they
        // wait on for the hand-over, which says them once more and loses none.
      }
    },
    settle(waiter, { place, writer, message }, raise, dropped) {
      const was = memory.settling.get(place);
      const first = was?.first ?? now();
      if (was !== undefined) {
        // The later wake carries the earlier message among what was said before it, and
        // where its read does not reach it, the message waits on for the hand-over: it is
        // counted as held until a wake carried it.
        was.waiting.abort();
        was.dropped();
        uncount(was.writer);
      }
      const waiting = new AbortController();
      const one: Settling = { writer, message, first, waiting, raise, dropped };
      memory.settling.set(place, one);
      void (async (): Promise<void> => {
        const quiet = Math.max(
          0,
          Math.min(OUTSIDERS_SETTLE_MS, first + OUTSIDERS_SETTLE_MOST_MS - now()),
        );
        await waiter.wait(quiet, waiting.signal).catch(() => undefined);
        // A turn under way is not broken into by an outsider: the wake goes up when it ended.
        while (
          !waiting.signal.aborted &&
          host.atWork?.() === true &&
          now() - first < OUTSIDERS_AT_WORK_MOST_MS
        ) {
          await waiter.wait(SETTLE_LOOK_MS, waiting.signal).catch(() => undefined);
        }
        forget();
        if (memory.settling.get(place) === one) {
          memory.settling.delete(place);
          one.raise();
        }
      })();
    },
    end() {
      for (const [place, one] of [...memory.settling]) {
        memory.settling.delete(place);
        one.waiting.abort();
        one.raise();
      }
    },
    handedAt: () => {
      const at = kept.get(HANDED);
      return at !== undefined && NUMBER.test(at) ? Number(at) : memory.marked;
    },
    // Kept once anything of an outsider is: an account nobody outside writes to keeps nothing.
    mark: (at) => {
      memory.marked = Math.max(0, Math.floor(at));
      if ([...kept.keys()].some((name) => outsidersKept(name))) {
        set(HANDED, String(memory.marked));
      }
    },
    async handOver(raiser) {
      const went = await self.handOnce(raiser);
      if (went.refused === undefined) {
        return;
      }
      // What the console refuses as it is written it refuses again: never tried a second time
      // as it is, it goes up once more as counts and places alone, and is let go whether the
      // console takes that or refuses it too. One message stands in front of no other.
      raiser.log(
        `what ${shape.source} gathered of outsiders was refused by the console as it is written (${went.refused}): it is handed over once more without their words`,
      );
      for (const { name } of places()) {
        memory.begun.delete(name);
      }
      memory.wordless = true;
      const again = await self.handOnce(raiser);
      if (again.refused === undefined) {
        return;
      }
      let gone = numberAt(REST);
      for (const { name, place, one } of places()) {
        // What a wake waits for still was no part of what the console refused.
        if (one.count > 0 && !memory.settling.has(place)) {
          gone += one.count;
          keepPlace(name, { ...one, count: 0, first: NONE });
          memory.ids.delete(name);
        }
      }
      kept.delete(REST);
      kept.delete(LEFT);
      memory.wordless = false;
      raiser.log(
        `what ${shape.source} gathered of outsiders was refused by the console without their words too (${again.refused}): ${counted(gone, "message")} ${gone === 1 ? "is" : "are"} let go, to read at the messenger`,
      );
    },
    async handOnce(raiser) {
      forget();
      // What a wake waits for still, for its writer to be done or a turn to end, goes up
      // with that wake: it is handed over only where that wake did not go up.
      const waiting = places().filter(
        ({ one, place }) => one.count > 0 && !memory.settling.has(place),
      );
      const rest = numberAt(REST);
      if (waiting.length === 0 && rest === 0) {
        return {};
      }
      // A direct conversation first, where nobody else answers; then whoever waited longest.
      const direct = (place: string): boolean => memory.where.get(place)?.direct === true;
      const order = [...waiting].sort(
        (one, other) =>
          Number(direct(other.place)) - Number(direct(one.place)) ||
          shape.writtenAt(one.one.first) - shape.writtenAt(other.one.first),
      );
      const messages = order.reduce((sum, { one }) => sum + one.count, 0) + rest;
      const writers = new Set(order.map(({ writer }) => writer)).size;
      const wordless = memory.wordless
        ? " The console took no wake with their words: they are here without them, to read where each line says."
        : "";
      const first: WakePart = {
        says: `Gathered from ${shape.messenger}: ${counted(messages, "message")} of ${counted(writers, "writer")} said to you since the last time, none of which woke you: people outside the console, and whoever you take so.${wordless} Where you answer, what is written wakes you at once for an hour after. To take a writer otherwise: console agent hear ${shape.source}:<account> --now | --gathered | --off`,
      };
      const lineOf = ({ writer, place, one }: (typeof order)[number], here: string): WakePart => ({
        says: `${memory.who.get(writer) ?? shape.who(writer)}, ${counted(one.count, "message")} in ${memory.where.get(place)?.says ?? shape.where(place)}, ${
          one.count === 1 || one.first === one.last
            ? ago(shape.writtenAt(one.last))
            : `the first ${ago(shape.writtenAt(one.first))} and the latest ${ago(shape.writtenAt(one.last))}`
        }${here}. Read there: console agent messages ${shape.source}:${place}`,
      });
      const said = order.map((entry) => {
        const begun = memory.begun.get(entry.name);
        const carried = [
          ...(begun?.first === undefined ? [] : [begun.first]),
          ...(begun?.latest ?? []),
        ];
        const latest = begun?.latest.length ?? 0;
        const latestSaid = `the latest${latest === 1 ? "" : ` ${latest}`}`;
        const here =
          carried.length === 0
            ? ", none of them here"
            : carried.length === entry.one.count
              ? ""
              : begun?.first === undefined
                ? `, ${latestSaid} of them here`
                : `, the first${latest === 0 ? "" : ` and ${latestSaid}`} of them here`;
        const whole: WakePart[] = [
          lineOf(entry, here),
          ...carried.flatMap((each): WakePart[] => [
            {
              says: `${ago(shape.writtenAt(each.message))}, the message ${each.message}${each.cut === 0 ? "" : `, cut after ${BEGINNING} of its ${each.cut} characters`}`,
            },
            { words: each.words },
          ]),
        ];
        return { entry, whole, brief: lineOf(entry, ", none of them here") };
      });
      const left = numberAt(LEFT);
      const after: WakePart[] = [
        ...(left === 0
          ? []
          : [
              {
                says: `Left by your word meanwhile, neither woken for nor gathered: ${counted(left, "message")}. Whose, and how many of each: console agent hear`,
              },
            ]),
      ];
      const lengthOf = (parts: readonly WakePart[]): number =>
        wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length;
      // Room for the line that counts whoever is not named, which is written last.
      let room = MAX_SIGNAL_LENGTH - GATHER_MARGIN - 200 - lengthOf([first, ...after]);
      const parts: WakePart[] = [first];
      let unnamed = rest;
      const named: typeof said = [];
      for (const one of said) {
        const short = lengthOf([one.brief]) + 1;
        if (short <= room) {
          named.push(one);
          room -= short;
        } else {
          unnamed += one.entry.one.count;
        }
      }
      for (const one of named) {
        const more = lengthOf(one.whole) - lengthOf([one.brief]);
        if (more <= room) {
          parts.push(...one.whole);
          room -= more;
        } else {
          parts.push(one.brief);
        }
      }
      if (unnamed > 0) {
        parts.push({
          says: `And ${counted(unnamed, "message")} more, not named here: read them at the messenger`,
        });
      }
      parts.push(...after);
      // At work, the agent is not woken for it: it reads it in the turn under way where its
      // product takes a message within one, and otherwise with whatever wakes it next.
      const waits = host.atWork?.() === true && host.holds !== undefined;
      const key = outsidersKey(shape.source);
      let refused: string | undefined;
      const took = await raiser
        .raise({ key, parts, ...(waits ? { waits: true } : {}) })
        .catch((error: unknown) => {
          refused = refusedAsWritten(error);
          if (refused === undefined) {
            raiser.log(
              `what ${shape.source} gathered of outsiders was not handed over (${error instanceof Error ? error.name : "error"})`,
            );
          }
          return false;
        });
      if (!took) {
        return refused === undefined ? {} : { refused };
      }
      memory.wordless = false;
      for (const { name, one } of order) {
        const is = placeOf(kept.get(name), shape);
        if (is === undefined) {
          continue;
        }
        // What was noted while the wake went up waits on, from after what was handed over:
        // of the beginnings held, only those of what was written after it.
        const more = Math.max(0, is.count - one.count);
        const after = (message: string): boolean => shape.before(one.last, message);
        const ids = (memory.ids.get(name) ?? []).filter(after);
        if (ids.length === more) {
          keepWaiting(name, is, ids);
        } else {
          // The latest that was counted is one of them, and the one where one alone waits.
          keepPlace(name, { ...is, count: more, first: more === 0 ? NONE : is.held });
          memory.ids.delete(name);
          keepBegun(name, after, undefined);
        }
      }
      kept.delete(REST);
      kept.delete(LEFT);
      if (waits) {
        set(WAITED, String(now()));
      } else {
        kept.delete(WAITED);
        const day = dayOf();
        keepDay({ ...day, handed: day.handed + 1 });
      }
      return {};
    },
    async look(raiser) {
      if (!kept.has(WAITED)) {
        return;
      }
      // The wake comes back on the runner's stream a moment after the console took it:
      // whether the agent has it by now is looked at from the look after.
      if (now() - numberAt(WAITED) < WAITED_LOOK_MS) {
        return;
      }
      const key = outsidersKey(shape.source);
      if (host.holds?.(key) !== true) {
        // Read in the turn it was raised in, or with what woke the agent since.
        kept.delete(WAITED);
        return;
      }
      if (host.atWork?.() === true) {
        return;
      }
      const took = await raiser
        .raise({
          key,
          parts: [
            {
              says: `Gathered from ${shape.messenger} while you were at work: what people outside the console said to you is handed to you with this wake`,
            },
          ],
        })
        .catch(() => false);
      if (took) {
        kept.delete(WAITED);
        const day = dayOf();
        keepDay({ ...day, handed: day.handed + 1 });
      }
    },
    counts() {
      forget();
      const day = dayOf();
      const most = [...kept]
        .flatMap(([name, value]) => {
          const one = name.startsWith(WRITER) ? writerOf(value, shape) : undefined;
          return one === undefined || one.day !== today() || one.messages === 0
            ? []
            : [{ writer: name.slice(WRITER.length), messages: one.messages }];
        })
        .sort((one, other) => other.messages - one.messages)
        .slice(0, OUTSIDERS_MOST_NAMED);
      return {
        day: today() * DAY_MS,
        messages: day.messages,
        wakes: day.wakes + day.handed,
        left: day.left,
        waiting: places().reduce((sum, { one }) => sum + one.count, 0) + numberAt(REST),
        most,
      };
    },
  };
  return self;
}

/**
 * What the console says of who wrote, for whether a message wakes at once (ADR-0164,
 * ADR-0354): a supervisor of the agent's or another member, where the console knows one of the
 * accounts as one's; `stranger` where it is told the accounts of a workspace asked of and
 * these are nobody's; and two answers where it says nothing. `unknown`: it is told nothing of
 * them, no plugin linking any account of those workspaces, or it knows no such question.
 * `unanswered`: it did not answer in time, or not at all, which says nothing of who wrote.
 * `accounts` are the writer's, as the source asks of them, every one the same writer: the best
 * answer of them counts, so that a supervisor is one wherever they write. `beside` are asked
 * for whether the console is told of their workspaces alone, and never for who they are.
 */
export async function consoleStands(
  host: Pick<WakeHost, "writers" | "kept"> & Partial<Pick<WakeHost, "now">>,
  accounts: readonly WakeAccount[],
  beside: readonly WakeAccount[],
  until: AbortSignal,
): Promise<"supervisor" | "member" | "stranger" | "unknown" | "unanswered"> {
  if (host.writers === undefined || accounts.length === 0) {
    return "unknown";
  }
  if (until.aborted) {
    return "unanswered";
  }
  const theirs = new Set(accounts.map(keyOf));
  const asked = new Map([...accounts, ...beside].map((one) => [keyOf(one), one]));
  try {
    const answered = await unlessEnded(until, host.writers([...asked.values()], until));
    if (answered === ENDED) {
      return "unanswered";
    }
    let told = false;
    let member = false;
    let supervisor = false;
    const memory = memoryOf(host.kept);
    const fresh = (host.now?.() ?? Date.now()) + UNKNOWN_FOR_MS;
    // An account the console answered nothing of is one it is told nothing of.
    for (const one of asked.values()) {
      remember(memory.answered, keyOf(one), {
        answer: { ...one, told: false, member: null },
        until: fresh,
      });
    }
    for (const one of answered) {
      if (!asked.has(keyOf(one))) {
        continue;
      }
      remember(memory.answered, keyOf(one), { answer: one, until: fresh });
      if (one.told !== true) {
        continue;
      }
      told = true;
      if (theirs.has(keyOf(one)) && one.member !== null && typeof one.member === "object") {
        member = true;
        supervisor ||= one.member.supervisor === true;
      }
    }
    return supervisor ? "supervisor" : member ? "member" : told ? "stranger" : "unknown";
  } catch {
    return "unanswered";
  }
}

const keyOf = (one: WakeAccount): string => `${one.workspace} ${one.account}`;

/**
 * The host as a wake's own line asks it who wrote (ADR-0164), with what the console answered
 * of the same accounts a moment ago, when the message was taken by who wrote it: the one
 * answer serves both, and the console is asked once a message as it was. Asked of anyone else,
 * or later, it asks the console.
 */
export function askedOnce(
  host: Pick<WakeHost, "writers" | "kept"> & Partial<Pick<WakeHost, "now">>,
): Pick<WakeHost, "writers"> {
  const ask = host.writers;
  if (ask === undefined) {
    return {};
  }
  return {
    writers: async (accounts, signal) => {
      const memory = memoryOf(host.kept);
      const now = host.now?.() ?? Date.now();
      const held = accounts.flatMap((one) => {
        const was = memory.answered.get(keyOf(one));
        return was !== undefined && now < was.until ? [was.answer] : [];
      });
      return accounts.length > 0 && held.length === accounts.length ? held : ask(accounts, signal);
    },
  };
}

/** What a line says after a writer of how they stand to the console, where the source's own words say nothing of it. */
export const standsSaid = (stands: WriterStands): string =>
  stands === "outsider"
    ? ", outside the console"
    : stands === "colleague"
      ? ", a member of your workspace the console knows nobody for"
      : stands === "member"
        ? ", a member of the console"
        : "";
