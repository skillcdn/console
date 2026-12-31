import { createHash } from "node:crypto";
import { lineToRun } from "../cli/to-run.js";
import { MAX_OUTSIDERS_KEPT, MAX_SIGNAL_LENGTH } from "../limits.js";
import { firstOf, withoutForbiddenCodePoints } from "../text.js";
import { UNKNOWN_WRITERS } from "../vocabulary.js";
import { wakeTextOf } from "./message.js";
import { gapReading, gapsHeard } from "./messenger-gap.js";
import { GATHER_MARGIN } from "./messenger-gather.js";
import { GATHER_LEAST_MS } from "./messenger-queue.js";
import { ENDED, unlessEnded, within } from "./messenger-reads.js";
import { asksFor, readLine, stretchOf } from "./messenger-words.js";
import {
  accountKey,
  eachOnce,
  elsewhereOf,
  MAX_WRITERS_ASKED,
  NO_MEMBER,
  UNSAID,
  type Writer,
  type WriterKind,
} from "./messenger-writers.js";
import type {
  RaisedPart,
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
/** The same of an app or a bot, which answers whatever answers it: two that keep each other going cost so much and no more, whatever the account makes of it. */
export const OUTSIDERS_APP_AN_HOUR = 3;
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
/** How many places a writer wrote in are kept by name, the latest, as of the writers (`MAX_OUTSIDERS_KEPT`). */
export const OUTSIDERS_PLACES_MOST = 150;
/** How much of a message a hand-over carries, how many of a place, and how many writers the page is told wrote most. */
const BEGINNING = 300;
const CARRIED_EACH = 3;
/** Of how many messages that wait of one writer in one place a run knows each by its id, as many as a read of a gap reads of one: past them, how many wait, the first and the latest. */
const WAITING_KNOWN = 200;
/** Of how many messages of one writer in one place a run knows by the id that it heard them, those that wait among them: past them, whatever was written before the earliest counts as heard. */
const HEARD_KNOWN = 300;
/** How soon after it was written a message comes that was heard as it was written: one a messenger sends again later says nothing of what was written after it. */
const HEARD_WITHIN_MS = 60_000;
/** How long a line of what is kept is at the most: what a runner reads back of its file under one name. */
const LINE_MOST = 200;
/** Of how many places a hand-over says each that more was written there than was read. */
const MORE_NAMED = 5;
/** How many questions of who wrote are under way at once, and of how many accounts an answer is held for the wakes that follow: of all a read of one place asks of. */
const ASKED_AT_ONCE = 4;
const ANSWERED_MOST = 5000;
export const OUTSIDERS_MOST_NAMED = 3;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
/** For how long a channel is known to be read by people outside, from the last word one of them said to the account there: whoever wrote it may leave it, which nothing tells. */
export const OUTSIDERS_READ_MS = 30 * DAY_MS;

/** Of how many of those who made a channel known so it is held, the latest: as many as the line of what is kept takes. */
const MARKS_MOST = 5;

/** What a hand-over says after one the console can say nothing of, whom the account takes as outside by its word of all of those (ADR-0355). */
const AS_OUTSIDE = ", taken as outside the console";

/**
 * Who a writer is to the agent, for whether their word wakes it at once: a supervisor of its
 * own, another member of the console, a full member of the messenger's workspace the console
 * knows nobody for, someone outside, or nobody the console says anything of. That last is two
 * answers: `unknown`, where the console is told nothing of them, which wakes as it always did;
 * and `unanswered`, where the console did not answer, which wakes as well and is never left by
 * the account's word, since a supervisor may be the writer.
 */
export type WriterStands =
  "supervisor" | "member" | "colleague" | "elsewhere" | "outsider" | "unknown" | "unanswered";

/** What a writer is who is known by now: a member of the agent's own console, or a full member of its own workspace. */
const KNOWN: readonly WriterKind[] = ["supervisor", "member", "colleague"];

/** What a messenger's own is in how its source keeps and says what outsiders wrote. */
export interface OutsiderShape {
  /** The source's name, as a wake's key begins with it, and its messenger as a line names it. */
  readonly source: string;
  readonly messenger: string;
  /** How many messages of a place it reads for the account's own command, where nothing says how many and at the most. */
  readonly reads: { readonly usual: number; readonly most: number };
  /**
   * What a writer is who is outside the agent's organization, as far as the messenger tells
   * (ADR-0373): whoever another console alone knows among them, a member there and a guest of
   * the agent's own organization (ADR-0394).
   */
  readonly outside: readonly WriterKind[];
  /** Whether a text is an account, a place and a message as the source spells them. */
  readonly writer: (text: string) => boolean;
  readonly place: (text: string) => boolean;
  readonly message: (text: string) => boolean;
  /** Whether the one message was written before the other, and when one was, in milliseconds since the epoch. */
  readonly before: (one: string, other: string) => boolean;
  readonly writtenAt: (message: string) => number;
  /** Whether a place is a direct conversation, by its id or by what the source keeps: a runner started again heard nothing there itself. */
  readonly direct: (place: string, kept: ReadonlyMap<string, string>) => boolean;
  /** A writer and a place as a line says them where this run heard nothing of them. */
  readonly who: (writer: string) => string;
  readonly where: (place: string) => string;
}

/** A line of a source's own that names who wrote, with whether that is somebody outside (`OutsiderShape.outside`). */
export const lineBy = (
  shape: Pick<OutsiderShape, "outside">,
  by: Writer,
  says: string,
): RaisedPart => (shape.outside.includes(by.is) ? { says, outside: true } : { says });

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
  /** The channel or the group conversation it was written in, itself or in a thread of it, where its source says who reads one (`outsideReads`); nothing for a direct conversation. */
  readonly channel?: string | undefined;
  /** Whether it was written through an app, or by a bot, as the messenger says it. */
  readonly app?: boolean | undefined;
  /** The writer and the place as a line of the source's says them, and what the writer is. */
  readonly who: Writer;
  readonly where: string;
  /** The message's words, of which the beginning is held in memory for the hand-over; nothing where a read holds the message without them (`saidLatest`). */
  readonly words: string | undefined;
  /** Whether a read found the message: it says nothing of what else was written then, as one heard as it was written does. */
  readonly read?: boolean | undefined;
  /**
   * Whether another message of its place wakes there. One of a writer the console did not
   * answer for is held for the hand-over then, until a wake carried it: a supervisor may have
   * written it, and so may anybody.
   */
  readonly beside?: boolean | undefined;
}

/** How a read hands a message to be taken, beside what its source says of it. */
export type OutsiderRead = Pick<OutsiderWritten, "read" | "beside">;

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
/** Under which a channel stands that people outside read, with the moment one of them last said something to the account there. */
const CHANNEL = "out:c:";
/** Under which a place stands in which more was written than a read reached, with the moment of the first message the read held there. */
const MORE = "out:more:";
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
  /** The latest message of its own that was left while nothing written before it was still to be read: up to there one sent again was counted. */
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

/** From which message to which every one of a writer's in a place was heard, as each was written. */
type Stretch = readonly [from: string, to: string];

interface PlaceKept {
  /** How many messages wait to be handed over, and the first of them. */
  count: number;
  first: string;
  /** The latest message of the writer's heard there, and the latest that was held for a hand-over. */
  last: string;
  held: string;
  /**
   * Up to which message everything of the writer's there was heard: the latest, but while what
   * was written before it is still to be read (`gapReading`). A runner started again goes by it,
   * knowing few of the messages by their ids.
   */
  through: string;
  /**
   * What was heard past that as it was written, while what was written before it is still to be
   * read, the latest stretch first: one more begins wherever nothing listened for a while, a
   * runner started again say. As many are kept as the line holds.
   */
  live: readonly Stretch[];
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
  const [count = "", first = "", last = "", held = "", through = "", ...ends] = (value ?? "").split(
    " ",
  );
  if (
    ends.length % 2 !== 0 ||
    !NUMBER.test(count) ||
    ![last, ...ends].every((one) => shape.message(one)) ||
    ![first, held, through].every((one) => one === NONE || shape.message(one)) ||
    // What waits has a first message, and one that was held.
    (Number(count) > 0 && (first === NONE || held === NONE))
  ) {
    return undefined;
  }
  const live = ends.flatMap((from, at): Stretch[] =>
    at % 2 === 0 ? [[from, ends[at + 1] ?? from]] : [],
  );
  return { count: Number(count), first, last, held, through, live };
}

/** The line of a place, with as many of its stretches as it has room for, the latest. */
const placeSaid = ({ count, first, last, held, through, live }: PlaceKept): string =>
  live.reduce((line, [from, to]) => {
    const longer = `${line} ${from} ${to}`;
    return longer.length > LINE_MOST ? line : longer;
  }, `${count} ${first} ${last} ${held} ${through}`);

/** Who outside said something to the account in a channel, and when, the latest first. */
type Marks = readonly { readonly at: number; readonly writer: string }[];

/** The marks a line of a channel holds, or nothing where it holds none. */
function marksIn(value: string | undefined, shape: OutsiderShape): Marks | undefined {
  const fields = (value ?? "").split(" ");
  const marks = fields.flatMap((at, index) =>
    index % 2 === 0 ? [{ at, writer: fields[index + 1] ?? "" }] : [],
  );
  return marks.length <= MARKS_MOST &&
    marks.every(({ at, writer }) => NUMBER.test(at) && shape.writer(writer))
    ? marks.map(({ at, writer }) => ({ at: Number(at), writer }))
    : undefined;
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
  for (const kind of [OWN, MORE]) {
    if (name.startsWith(kind)) {
      return shape.place(name.slice(kind.length)) && NUMBER.test(value);
    }
  }
  if (name.startsWith(CHANNEL)) {
    return shape.place(name.slice(CHANNEL.length)) && marksIn(value, shape) !== undefined;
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

/**
 * The messages this run knows that it heard, of a writer in a place, or of those a writer's
 * were left by the account's word: each by its id with whether it was held for a hand-over, the
 * one up to which every message counts as heard, whatever its id, and past it the stretches that
 * a runner before this one heard as they were written.
 */
interface HeardThere {
  through: string;
  readonly live: readonly Stretch[];
  readonly ids: Map<string, boolean>;
}

/** What is held in memory beside what is kept, for one runner. */
interface Memory {
  /** The messages a hand-over carries of a place, by the place's name: the first, and the latest. */
  readonly begun: Map<string, { first: Begun | undefined; latest: Begun[] }>;
  /** The messages that wait of a place, by the place's name, in the order they were written: while this run knows every one. */
  readonly ids: Map<string, readonly string[]>;
  /** The messages heard of a writer in a place, and of a writer's that were left, by the name of either. */
  readonly heard: Map<string, HeardThere>;
  /** In which stretch of listening this run last heard a message of a writer in a place as it was written, by the place's name (`gapsHeard`). */
  readonly listened: Map<string, string>;
  /** A writer and a place as a line says them, whether the writer is somebody outside, and whether the place is a direct conversation. */
  readonly who: Map<string, { readonly says: string; readonly outside: boolean }>;
  readonly where: Map<string, { readonly says: string; readonly direct: boolean }>;
  /** What the console said of a writer, by `standsAs`, and until when it is gone by. */
  readonly stands: Map<string, { readonly stands: WriterStands; readonly until: number }>;
  /** What the messenger last said a writer is, and until when a line that names them goes by it. */
  readonly is: Map<string, { readonly is: WriterKind; readonly until: number }>;
  /** How a writer's last message was taken: one held or left shows nobody that the agent has it. */
  readonly quiet: Map<string, boolean>;
  /** The wakes that wait for their writer to be done, by place. */
  readonly settling: Map<string, Settling>;
  /** When the source last handed over or first listened, where nothing is kept of outsiders yet. */
  marked: number | undefined;
  /** Whether the console refused a hand-over as it was written: the next goes up without the words. */
  wordless: boolean;
  /** What the console answered of an account a moment ago, for the wake that follows the asking, and what it was asked of as. */
  readonly answered: Map<
    string,
    { readonly asked: WakeAccount; readonly answer: WakeWriter; readonly until: number }
  >;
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

/** What a writer is by the word of the account's own console, wherever they write. */
const KNOWN_BY_ITS_OWN: ReadonlySet<WriterStands> = new Set(["supervisor", "member"]);
/** The name a writer's standing is kept by: with the workspace it was said for, where it holds there alone. */
const standsAs = (writer: string, at: string | undefined): string =>
  at === undefined ? writer : `${writer} ${at}`;

const MEMORY = new WeakMap<object, Memory>();
const MAX_REMEMBERED = 2000;

function memoryOf(kept: object): Memory {
  const memory = MEMORY.get(kept) ?? {
    begun: new Map(),
    ids: new Map(),
    heard: new Map(),
    listened: new Map(),
    who: new Map(),
    where: new Map(),
    stands: new Map(),
    is: new Map(),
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
function remember<Value>(
  map: Map<string, Value>,
  name: string,
  value: Value,
  most = MAX_REMEMBERED,
): void {
  map.delete(name);
  map.set(name, value);
  for (const oldest of map.keys()) {
    if (map.size <= most) {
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
  /**
   * What the console said of a writer a while ago, where it is gone by still. `at` is the
   * workspace they write in now, where the source tells one from another: a member of the
   * account's own console is one in all of them, and anyone else is what was said of them there.
   */
  stood(writer: string, at?: string): WriterStands | undefined;
  /** What the messenger said a writer is within the day, for the lines that name them, or within the minute that it did not say (`unsaid`). */
  is(writer: string): WriterKind | undefined;
  /** Remembers it. */
  told(writer: string, is: WriterKind): void;
  /** Remembers what was said of a writer, for a while: a short one where it was not said for sure. */
  stands(writer: string, stands: WriterStands, sure?: boolean, at?: string): void;
  /** Whether nothing shows that the agent has a writer's message: the last one was held or left. */
  quiet(writer: string): boolean;
  /**
   * Takes a message said to the agent: counts it, and says whether it wakes (`OutsiderTaken`).
   * One heard before is known by its id and counted once, whichever order the messages come in:
   * a connection brings the newest before a read brings what was written while nothing listened.
   */
  take(written: OutsiderWritten): OutsiderTaken;
  /**
   * Whether people outside read a channel, as far as is known: one of them said something to the
   * account there within the month. `ask` says what those who did are by now, and is asked of
   * nobody where nobody did: one who is known since (`KNOWN`) makes no channel known so.
   */
  outsideReads(
    channel: string,
    ask: (writers: readonly string[]) => Promise<(writer: string) => WriterKind>,
  ): Promise<boolean>;
  /** Whether a message of a writer's in a place waits for the hand-over. */
  waits(writer: string, place: string, message: string): boolean;
  /** Forgets that the console did not answer for a writer: they are asked of again at once. */
  asksAgain(writer: string, at?: string): void;
  /**
   * More was written in a place than the read reached that found what waits there, of which
   * this message is the first: the next hand-over says so, in a line of its own, whatever
   * became of whoever wrote there by then.
   */
  longer(place: string, message: string): void;
  /**
   * A read of what was written while nothing listened took everything of a writer's in a place
   * up to a message: a runner started again before that read is through, which reads it once
   * more, counts none of it twice.
   */
  reached(writer: string, place: string, message: string): void;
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
  /** Whether nobody but the writer and the account is in a place. */
  const direct = (place: string): boolean =>
    memory.where.get(place)?.direct === true || shape.direct(place, kept);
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
    hold(WRITER, MAX_OUTSIDERS_KEPT);
  };
  const placeAs = (writer: string, place: string): string => `${PLACE}${writer}/${place}`;
  const keepPlace = (name: string, one: PlaceKept): void => {
    set(name, placeSaid(one));
    hold(PLACE, OUTSIDERS_PLACES_MOST);
  };
  /** The earlier and the later of two messages, where nothing stands for either (`NONE`) the other. */
  const earlier = (one: string, other: string): string =>
    one === NONE || (other !== NONE && shape.before(other, one)) ? other : one;
  const later = (one: string, other: string): string =>
    one === NONE || (other !== NONE && shape.before(one, other)) ? other : one;
  /** What this run knows that it heard under a name; at first, what the runs before it kept. */
  const heardOf = (
    name: string,
    { through, live }: Pick<PlaceKept, "through" | "live">,
    ids: readonly (readonly [message: string, held: boolean])[],
  ): HeardThere => {
    const was = memory.heard.get(name);
    if (was !== undefined) {
      return was;
    }
    const heard = { through, live, ids: new Map(ids.filter(([message]) => message !== NONE)) };
    remember(memory.heard, name, heard);
    return heard;
  };
  /** Whether a message heard before was held for a hand-over, or nothing where it was not heard. */
  const heardAs = (there: HeardThere, message: string, held: string): boolean | undefined =>
    there.ids.get(message) ??
    ((there.through !== NONE && !shape.before(there.through, message)) ||
    there.live.some(([from, to]) => !shape.before(message, from) && !shape.before(to, message))
      ? held !== NONE && !shape.before(held, message)
      : undefined);
  /**
   * What was heard of a writer in a place as it was written, with one message more: the latest
   * stretch goes up to it where this run listened since without a break, and otherwise another
   * begins. One that came long after it was written says nothing of what came between.
   */
  const heardLive = (name: string, live: readonly Stretch[], message: string): Stretch[] => {
    if (now() - shape.writtenAt(message) >= HEARD_WITHIN_MS) {
      return [...live];
    }
    const listened = gapsHeard(kept);
    const [latest, ...before] = live;
    const goesOn = latest !== undefined && memory.listened.get(name) === listened;
    remember(memory.listened, name, listened);
    return goesOn
      ? [[latest[0], later(latest[1], message)], ...before]
      : [[message, message], ...live];
  };
  const hears = (there: HeardThere, message: string, held: boolean): void => {
    there.ids.set(message, held);
    if (there.ids.size > HEARD_KNOWN) {
      const first = [...there.ids.keys()].reduce(earlier);
      there.ids.delete(first);
      there.through = later(there.through, first);
    }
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
  const waitingOf = (name: string, one: PlaceKept): readonly string[] | undefined => {
    const ids = memory.ids.get(name);
    if (ids !== undefined && ids.length === one.count) {
      return ids;
    }
    return one.count === 1 && one.first !== NONE ? [one.first] : undefined;
  };
  /** The beginnings held of a place, the first and the latest together. */
  const begunOf = (name: string): readonly Begun[] => {
    const begun = memory.begun.get(name);
    return [...(begun?.first === undefined ? [] : [begun.first]), ...(begun?.latest ?? [])];
  };
  /**
   * Keeps of some beginnings what a hand-over carries of a place: the first message's, and those
   * of the latest few, as far back as each is held. `ids` are the messages that wait there,
   * where each is known; otherwise the latest are those held, where the last of them is `held`.
   */
  const keepBegun = (
    name: string,
    all: readonly Begun[],
    { first, held }: Pick<PlaceKept, "first" | "held">,
    ids: readonly string[] | undefined,
  ): void => {
    const ones = new Map(all.map((each) => [each.message, each]));
    const last = (ids ?? [...ones.keys()].sort((one, other) => (shape.before(one, other) ? -1 : 1)))
      .filter((message) => message !== first)
      .slice(-(CARRIED_EACH - 1));
    const latest: Begun[] = [];
    if (ids !== undefined || last.at(-1) === held) {
      for (const message of last.toReversed()) {
        const one = ones.get(message);
        if (one === undefined) {
          break;
        }
        latest.unshift(one);
      }
    }
    const leads = ones.get(first);
    if (leads === undefined && latest.length === 0) {
      memory.begun.delete(name);
    } else {
      remember(memory.begun, name, { first: leads, latest });
    }
  };
  /** Keeps of a place only what waits still: `rest`, in the order it was written. */
  const keepWaiting = (name: string, one: PlaceKept, rest: readonly string[]): void => {
    const is = { ...one, count: rest.length, first: rest[0] ?? NONE };
    keepPlace(name, is);
    keepBegun(name, begunOf(name), is, rest);
    if (rest.length === 0) {
      memory.ids.delete(name);
    } else {
      memory.ids.set(name, rest);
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
      ...channels().flatMap(([, marks]) => marks.map((one) => one.writer)),
      ...[...memory.heard.keys()].map(writerIn),
      ...memory.who.keys(),
      ...memory.stands.keys(),
      ...memory.is.keys(),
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
      for (const name of [...memory.heard.keys()].filter((one) => writerIn(one) === writer)) {
        memory.heard.delete(name);
        memory.listened.delete(name);
      }
      for (const { name, place, writer: whose } of places()) {
        if (whose === writer) {
          kept.delete(name);
          memory.begun.delete(name);
          memory.ids.delete(name);
          // A direct conversation is said by whom it is with.
          if (direct(place)) {
            memory.where.delete(place);
          }
          // Where nobody else wrote, what was not read there is theirs too.
          if (!places().some((one) => one.place === place)) {
            kept.delete(`${MORE}${place}`);
          }
        }
      }
      kept.delete(`${WRITER}${writer}`);
      unmark(writer);
      memory.who.delete(writer);
      memory.stands.delete(writer);
      memory.is.delete(writer);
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
  /** The writer a name is of, whether it stands for the writer or for a place of theirs. */
  const writerIn = (name: string): string =>
    name.startsWith(WRITER) ? name.slice(WRITER.length) : (namedOf(name, shape)?.writer ?? "");
  /**
   * Which place goes where one more is kept than may be: the oldest in which nothing waits, and
   * otherwise the oldest of the writer who holds the most, so that no writer's many places put
   * another's out. A direct conversation, where nobody else answers, goes only where nothing
   * else is kept.
   */
  const crowded = (): string | undefined => {
    const all = places();
    const idle = all.find(({ one }) => one.count === 0);
    if (idle !== undefined) {
      return idle.name;
    }
    const open = all.filter(({ place }) => !direct(place));
    const among = open.length > 0 ? open : all;
    const many = new Map<string, number>();
    for (const { writer } of among) {
      many.set(writer, (many.get(writer) ?? 0) + 1);
    }
    const most = Math.max(...many.values());
    return among.find(({ writer }) => many.get(writer) === most)?.name;
  };
  /** Lets go of the names of a kind past its bound, the oldest or, of the places, whose there are most (`crowded`): what waited under one is counted on, unnamed. */
  const hold = (kind: string, most: number): void => {
    const names = [...kept.keys()].filter((name) => name.startsWith(kind));
    for (const oldest of names.slice(0, Math.max(0, names.length - most))) {
      const name = kind === PLACE ? (crowded() ?? oldest) : oldest;
      const waiting = kind === PLACE ? (placeOf(kept.get(name), shape)?.count ?? 0) : 0;
      if (waiting > 0) {
        set(REST, String(numberAt(REST) + waiting));
      }
      kept.delete(name);
      memory.begun.delete(name);
      memory.ids.delete(name);
    }
  };
  /** Who made a channel known to be read by people outside, within the month. */
  const marksOf = (channel: string): Marks =>
    (marksIn(kept.get(`${CHANNEL}${channel}`), shape) ?? []).filter(
      ({ at }) => now() - at < OUTSIDERS_READ_MS,
    );
  const keepMarks = (channel: string, marks: Marks): void => {
    if (marks.length === 0) {
      kept.delete(`${CHANNEL}${channel}`);
      return;
    }
    set(
      `${CHANNEL}${channel}`,
      marks
        .slice(0, MARKS_MOST)
        .map(({ at, writer }) => `${at} ${writer}`)
        .join(" "),
    );
    hold(CHANNEL, OUTSIDERS_PLACES_MOST);
  };
  /** The channels, each with who made it known so. */
  const channels = (): (readonly [channel: string, marks: Marks])[] =>
    [...kept.keys()]
      .filter((name) => name.startsWith(CHANNEL))
      .map((name) => name.slice(CHANNEL.length))
      .map((channel) => [channel, marksOf(channel)] as const);
  /** Takes a writer out of what every channel is known by: one who is known since, or whose words were removed. */
  const unmark = (writer: string): void => {
    for (const [channel, marks] of channels()) {
      const rest = marks.filter((one) => one.writer !== writer);
      if (rest.length < marks.length) {
        keepMarks(channel, rest);
      }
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
     * waits, or where it was not there, which leaves everything as it waits. With `last`, what
     * a refused wake held is let go of, and `gone` says how many messages those were.
     */
    handOnce(
      raiser: Pick<WakeHost, "raise" | "log">,
      last?: boolean,
    ): Promise<{ readonly refused?: string; readonly gone?: number }>;
  } = {
    word,
    stood: (writer, at) => {
      for (const name of [writer, standsAs(writer, at)]) {
        const was = memory.stands.get(name);
        if (was !== undefined && now() < was.until) {
          return was.stands;
        }
      }
      return undefined;
    },
    is: (writer) => {
      const was = memory.is.get(writer);
      return was !== undefined && now() < was.until ? was.is : undefined;
    },
    told: (writer, is) =>
      remember(memory.is, writer, {
        is,
        until: now() + (is === "unsaid" ? UNKNOWN_FOR_MS : DAY_MS),
      }),
    stands: (writer, stands, sure = true, at = undefined) =>
      remember(memory.stands, standsAs(writer, KNOWN_BY_ITS_OWN.has(stands) ? undefined : at), {
        stands,
        until:
          now() +
          (stands === "unknown" || stands === "unanswered" || !sure
            ? UNKNOWN_FOR_MS
            : STANDS_FOR_MS),
      }),
    asksAgain: (writer, at) => {
      if (memory.stands.get(standsAs(writer, at))?.stands === "unanswered") {
        memory.stands.delete(standsAs(writer, at));
      }
    },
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
      // An app of anybody's makes no channel known so: the team's own is told from no other's.
      if (
        (stands === "outsider" || stands === "elsewhere") &&
        written.app !== true &&
        written.channel !== undefined &&
        shape.place(written.channel)
      ) {
        keepMarks(written.channel, [
          { at: Math.floor(now()), writer },
          ...marksOf(written.channel).filter((one) => one.writer !== writer),
        ]);
      }
      const how = word(writer);
      // Whoever the console can say nothing of is taken as someone outside it where the account
      // said so of its messenger (ADR-0355), and of them by no word of their own.
      // A member of another console the account is a member of (ADR-0394) wakes at once, within
      // the bounds outsiders have: that console's word costs turns, and lifts no bound.
      const elsewhere = stands === "elsewhere";
      const outsider =
        elsewhere ||
        stands === "outsider" ||
        (stands === "unknown" && how === undefined && word(UNKNOWN_WRITERS) === "gathered");
      const beside = written.beside === true && stands === "unanswered";
      if (how === undefined && !outsider && !beside) {
        return taken("wake");
      }
      const one = writerAt(writer);
      const bounds = outsiderBounds(host);
      const name = placeAs(writer, place);
      const was = placeOf(kept.get(name), shape);
      const there = heardOf(name, was ?? { through: NONE, live: [] }, [
        [was?.last ?? NONE, was !== undefined && was.last === was.held],
        [was?.first ?? NONE, true],
        [was?.held ?? NONE, true],
      ]);
      const again = heardAs(there, message, was?.held ?? NONE);
      /** Keeps the place as one the message was heard in, so that one that comes again is counted once, and where it waits for a hand-over as one more that does. */
      const heardHere = (waits: boolean): PlaceKept => {
        hears(there, message, waits);
        const last = later(was?.last ?? NONE, message);
        const waiting = was?.count ?? 0;
        const live = was?.live ?? [];
        const reading = gapReading(kept);
        const is: PlaceKept = {
          count: waiting + (waits ? 1 : 0),
          first: waits
            ? earlier(waiting === 0 ? NONE : (was?.first ?? NONE), message)
            : (was?.first ?? NONE),
          last,
          held: waits ? later(was?.held ?? NONE, message) : (was?.held ?? NONE),
          through: reading ? (was?.through ?? NONE) : last,
          live: !reading ? [] : written.read === true ? live : heardLive(name, live, message),
        };
        keepPlace(name, is);
        return is;
      };
      // Said to others in a thread the account follows, its wake waits as it did (ADR-0214),
      // and costs no turn of its own: nothing is gathered of it but by the account's word. An
      // outsider's is one of what that writer causes within the hour all the same: past the
      // bound it raises no more, since each is a signal the console counts and text put
      // before the account.
      if (written.waits && how !== "gathered" && how !== "off") {
        if (!outsider) {
          return taken("wake");
        }
        const inBound = hourCount(one.hour, minute()) < bounds.hour;
        if (again !== undefined) {
          return inBound ? "wake" : "left";
        }
        if (inBound) {
          keepWriter(writer, { ...one, hour: hourWith(one.hour, minute(), 1) });
        } else {
          // Past the bound it is one of what that writer wrote, and nothing more.
          const day = dayOf();
          keepDay({ ...day, messages: day.messages + 1 });
          keepWriter(writer, { ...one, messages: one.messages + 1 });
        }
        heardHere(false);
        return taken(inBound ? "wake" : "left");
      }
      // Left by the account's word. While the console did not answer who wrote, nobody is
      // left: a supervisor of the account may be the writer, so the message is gathered.
      if (how === "off" && stands !== "unanswered") {
        // Neither woken nor gathered: a count, and one sent again counted once.
        const lefts = heardOf(`${WRITER}${writer}`, { through: one.last, live: [] }, []);
        if (heardAs(lefts, message, NONE) === undefined) {
          hears(lefts, message, false);
          keepWriter(writer, {
            ...one,
            left: one.left + 1,
            last: gapReading(kept) ? one.last : later(one.last, message),
          });
          const day = dayOf();
          keepDay({ ...day, left: day.left + 1, messages: day.messages + (outsider ? 1 : 0) });
          set(LEFT, String(numberAt(LEFT) + 1));
        }
        return taken("left");
      }
      if (again !== undefined && (again || !beside)) {
        // Heard already, the event sent again say, and counted once. What is held, for the
        // hand-over or until its own wake went up, is owed no second wake: an event the
        // messenger sends twice goes up once, when its writer is done. A member's wake that
        // did not go up is owed still.
        return again ? "held" : "wake";
      }
      const asOutside = stands === "unknown" && outsider;
      remember(memory.who, writer, {
        says: `${written.who.says}${asOutside ? AS_OUTSIDE : ""}`,
        outside: asOutside || shape.outside.includes(written.who.is),
      });
      remember(memory.where, place, { says: written.where, direct: written.direct });
      if (outsider) {
        const day = dayOf();
        keepDay({ ...day, messages: day.messages + 1 });
        one.messages += 1;
      }
      one.left = 0;
      const answered = numberAt(`${OWN}${place}`);
      const live = answered > 0 && now() - answered < OUTSIDERS_LIVE_MS;
      // An app the account did not say to take at once has a bound of its own within the hour's,
      // but for a member of another console it is one of, who may be an agent account there.
      const hour =
        written.app === true && how !== "now" && !elsewhere
          ? Math.min(bounds.hour, OUTSIDERS_APP_AN_HOUR)
          : bounds.hour;
      const wakes =
        how !== "gathered" &&
        how !== "off" &&
        !beside &&
        (!outsider ||
          ((how === "now" || elsewhere || live) &&
            hourCount(one.hour, minute()) < hour &&
            dayOf().wakes < bounds.day));
      if (wakes && !outsider) {
        keepWriter(writer, one);
        heardHere(false);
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
      const known = was === undefined || was.count === 0 ? [] : waitingOf(name, was);
      const is = heardHere(true);
      // One written before others that wait, which a read brought after them, stands before them.
      const at = known?.findLastIndex((one) => shape.before(one, message)) ?? -1;
      const ids =
        known === undefined || known.length >= WAITING_KNOWN
          ? undefined
          : known.toSpliced(at + 1, 0, message);
      if (ids === undefined) {
        memory.ids.delete(name);
      } else {
        remember(memory.ids, name, ids);
      }
      const begun = is.count === 1 ? [] : [...begunOf(name)];
      if (written.words !== undefined) {
        // Held without what the console takes in no text, a character that does not show say,
        // whichever source hands the words: one left in would have the console refuse the
        // hand-over whole, and every other writer's message with it.
        const words = withoutForbiddenCodePoints(written.words, "text");
        const cut = words.length > BEGINNING ? words.length : 0;
        begun.push({
          message,
          words: cut === 0 ? words : `${firstOf(words, BEGINNING)}…`,
          cut,
        });
      }
      keepBegun(name, begun, is, ids);
      return taken(wakes ? "settle" : "held");
    },
    async outsideReads(channel, ask) {
      const marks = marksOf(channel);
      if (marks.length === 0) {
        return false;
      }
      const is = await ask(marks.map((one) => one.writer));
      for (const { writer } of marks) {
        if (KNOWN.includes(is(writer))) {
          unmark(writer);
        }
      }
      return marksOf(channel).length > 0;
    },
    waits(writer, place, message) {
      const name = placeAs(writer, place);
      const one = placeOf(kept.get(name), shape);
      if (one === undefined || one.count === 0) {
        return false;
      }
      return waitingOf(name, one)?.includes(message) ?? !shape.before(message, one.first);
    },
    longer(place, message) {
      if (shape.place(place)) {
        set(`${MORE}${place}`, String(Math.max(0, Math.floor(shape.writtenAt(message)))));
        hold(MORE, OUTSIDERS_PLACES_MOST);
      }
    },
    reached(writer, place, message) {
      const name = placeAs(writer, place);
      const one = placeOf(kept.get(name), shape);
      if (one === undefined) {
        return;
      }
      let through = later(one.through, message);
      const live: Stretch[] = [];
      for (const [from, to] of one.live.toReversed()) {
        // The read came to what was heard as it was written: all is heard up to its end.
        if (shape.before(through, from)) {
          live.unshift([from, to]);
        } else {
          through = later(through, to);
        }
      }
      // Where it stands among the places it stays: nothing was written there by this.
      kept.set(name, placeSaid({ ...one, through, live }));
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
      const more = `${MORE}${place}`;
      if (kept.has(more) && numberAt(more) <= at) {
        kept.delete(more);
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
      const { refused, gone = 0 } = await self.handOnce(raiser, true);
      if (refused === undefined) {
        return;
      }
      memory.wordless = false;
      raiser.log(
        `what ${shape.source} gathered of outsiders was refused by the console without their words too (${refused}): ${counted(gone, "message")} ${gone === 1 ? "is" : "are"} let go, to read at the messenger`,
      );
    },
    async handOnce(raiser, last = false) {
      forget();
      // What a wake waits for still, for its writer to be done or a turn to end, goes up
      // with that wake: it is handed over only where that wake did not go up.
      const waiting = places().flatMap((entry) =>
        entry.one.count > 0 && !memory.settling.has(entry.place)
          ? [{ ...entry, ids: waitingOf(entry.name, entry.one) }]
          : [],
      );
      const rest = numberAt(REST);
      if (waiting.length === 0 && rest === 0) {
        return {};
      }
      // A direct conversation first, where nobody else answers; then whoever waited longest.
      const order = [...waiting].sort(
        (one, other) =>
          Number(direct(other.place)) - Number(direct(one.place)) ||
          shape.writtenAt(one.one.first) - shape.writtenAt(other.one.first),
      );
      const messages = order.reduce((sum, { one }) => sum + one.count, 0) + rest;
      const writers = new Set(order.map(({ writer }) => writer)).size;
      // Who wrote what is counted unnamed is not known any more: these, or others beside them.
      const of = `${counted(writers, "writer")}${rest === 0 ? "" : " or more"}`;
      const wordless = memory.wordless
        ? " The console took no wake with their words: they are here without them, to read where each line says."
        : "";
      const first: WakePart = {
        says: `Gathered from ${shape.messenger}: ${counted(messages, "message")}${writers === 0 ? "" : ` of ${of}`} said to you since the last time, none of which woke you: people outside the console, and whoever you take so.${wordless} Where you answer, what is written wakes you at once for an hour after. To take a writer otherwise: ${lineToRun(`console agent hear ${shape.source}:<account> --now | --gathered | --off`)}`,
      };
      const whoOf = (writer: string): string => memory.who.get(writer)?.says ?? shape.who(writer);
      const bySaid = (writer: string, says: string): RaisedPart =>
        memory.who.get(writer)?.outside === true ? { says, outside: true } : { says };
      const whereOf = (place: string): string =>
        memory.where.get(place)?.says ?? shape.where(place);
      // Of a place and of no writer there: a flood puts whoever wrote first out of what is kept
      // by name, and it is then that more was written than a read holds. When that was is said:
      // the line waits for a hand-over that has something else in it, for days where nobody
      // outside writes. The command ends the line, as it ends a writer's, whatever flags it
      // carries: by it the console's removal tells the id of a place from a writer's, where a
      // messenger spells them alike.
      const marked = [...kept].filter(([name]) => name.startsWith(MORE));
      const more: WakePart[] = marked.slice(0, MORE_NAMED).map(([name, at]) => {
        const place = name.slice(MORE.length);
        return {
          says: `More was written than was read in ${whereOf(place)}, ${ago(Number(at))}. Read there: ${readLine(`${shape.source}:${place}`, shape.reads.usual)}`,
        };
      });
      if (marked.length > MORE_NAMED) {
        more.push({
          says: `More was written than was read in ${counted(marked.length - MORE_NAMED, "place")} more, not named here: read them at the messenger`,
        });
      }
      const lineOf = (
        { writer, place, one, ids }: (typeof order)[number],
        here: string,
      ): WakePart => {
        // Of what waits, whatever was heard there after it and handed over since.
        const latest = ids?.at(-1) ?? one.held;
        return bySaid(
          writer,
          `${whoOf(writer)}, ${counted(one.count, "message")} in ${whereOf(place)}, ${
            one.count === 1 || one.first === latest
              ? ago(shape.writtenAt(one.first))
              : `the first ${ago(shape.writtenAt(one.first))} and the latest ${ago(shape.writtenAt(latest))}`
          }${here}. Read there: ${readLine(`${shape.source}:${place}`, asksFor(one.count, shape.reads.most))}`,
        );
      };
      const said = order.map((entry) => {
        const begun = memory.begun.get(entry.name);
        const carried = begunOf(entry.name);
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
                says: `Left by your word meanwhile, neither woken for nor gathered: ${counted(left, "message")}. Whose, and how many of each: ${lineToRun("console agent hear")}`,
              },
            ]),
      ];
      const lengthOf = (parts: readonly WakePart[]): number =>
        wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length;
      // Room for the line that counts whoever is not named, which is written last.
      let room = MAX_SIGNAL_LENGTH - GATHER_MARGIN - 200 - lengthOf([first, ...more, ...after]);
      // By writer, in the order of the first place of each: a line for every writer before the
      // words of any, the words of each one's first place before a second place of any, and
      // then a place more of each in turn. So however many places one writer has, theirs is
      // first what the others leave.
      const groups = [...Map.groupBy(said, ({ entry }) => entry.writer).values()].map((all) => ({
        all,
        parts: [] as readonly (readonly WakePart[])[],
      }));
      type Group = (typeof groups)[number];
      /** A writer's places as the hand-over says them, and in one line how many of theirs it does not name. */
      const saidOf = ({ all }: Group, parts: Group["parts"]): readonly WakePart[] => {
        const past = all.slice(parts.length);
        const messages = past.reduce((sum, { entry }) => sum + entry.one.count, 0);
        return parts.length === 0
          ? []
          : [
              ...parts.flat(),
              ...past
                .slice(0, 1)
                .map(({ entry }) =>
                  bySaid(
                    entry.writer,
                    `${whoOf(entry.writer)}, ${counted(messages, "message")} in ${counted(past.length, "place")} more, not named here: read them at the messenger`,
                  ),
                ),
            ];
      };
      /** Says a writer's places so, where there is room for it. */
      const says = (group: Group, parts: Group["parts"]): boolean => {
        const more = lengthOf(saidOf(group, parts)) - lengthOf(saidOf(group, group.parts));
        const needed = more + (group.parts.length === 0 ? 1 : 0);
        if (needed > room) {
          return false;
        }
        room -= needed;
        group.parts = parts;
        return true;
      };
      for (const group of groups) {
        says(
          group,
          group.all.slice(0, 1).map(({ brief }) => [brief]),
        );
      }
      let going = groups.filter((group) => group.parts.length > 0);
      for (const group of going) {
        says(
          group,
          group.all.slice(0, 1).map(({ whole }) => whole),
        );
      }
      while (going.length > 0) {
        going = going.filter((group) => {
          const next = group.all[group.parts.length];
          return (
            next !== undefined &&
            (says(group, [...group.parts, next.whole]) ||
              says(group, [...group.parts, [next.brief]]))
          );
        });
      }
      const unnamed = groups
        .filter((group) => group.parts.length === 0)
        .flatMap((group) => group.all)
        .reduce((sum, { entry }) => sum + entry.one.count, rest);
      const parts: WakePart[] = [
        first,
        ...more,
        ...groups.flatMap((group) => saidOf(group, group.parts)),
      ];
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
      if (!took && (refused === undefined || !last)) {
        return refused === undefined ? {} : { refused };
      }
      // What the wake held waits no more. What was noted while it went up does.
      for (const { name, one, ids: had } of order) {
        const is = placeOf(kept.get(name), shape);
        if (is === undefined) {
          continue;
        }
        const has = is.count === 0 ? [] : waitingOf(name, is);
        if (had !== undefined && has !== undefined) {
          const rest = has.filter((message) => !had.includes(message));
          keepWaiting(name, is, rest);
          continue;
        }
        // Not known one by one: as many as were counted since, written after the latest handed over.
        const more = Math.max(0, is.count - one.count);
        const after = (message: string): boolean => shape.before(one.last, message);
        const ids = (memory.ids.get(name) ?? []).filter(after);
        if (ids.length === more) {
          keepWaiting(name, is, ids);
        } else {
          // The latest that was counted is one of them, and the one where one alone waits.
          const waiting = { ...is, count: more, first: more === 0 ? NONE : is.held };
          keepPlace(name, waiting);
          memory.ids.delete(name);
          keepBegun(
            name,
            begunOf(name).filter((each) => after(each.message)),
            { first: NONE, held: is.held },
            undefined,
          );
        }
      }
      /** Takes off a count what the wake said of it: what was counted while it went up is the next one's. */
      const less = (name: string, by: number): void => {
        const is = numberAt(name) - by;
        if (is > 0) {
          set(name, String(is));
        } else {
          kept.delete(name);
        }
      };
      less(REST, rest);
      if (refused !== undefined) {
        return { refused, gone: messages };
      }
      memory.wordless = false;
      less(LEFT, left);
      for (const [name, value] of marked) {
        // One a read marked anew while the wake went up is the next one's.
        if (kept.get(name) === value) {
          kept.delete(name);
        }
      }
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

/** What a source says of a message a read found, for the one of a place that wakes to be chosen by who wrote each (`wakesAmong`). */
export interface OutsiderFound {
  /** Whose the message is, as what outsiders wrote is kept by it: nobody's wakes as it did. */
  readonly writer: string | undefined;
  /** The workspace it was written in, as what is said of its writer is kept by it (`Outsiders.stood`). */
  readonly at?: string | undefined;
  readonly place: string;
  /** The place as the read went through it, which holds more than one of these where each message of a conversation is a place of its own. */
  readonly within: string;
  readonly message: string;
  /** Whether its wake would wait anyway (ADR-0214). */
  readonly waits: boolean;
  /** Whether the read holds its words still (`saidLatest`). */
  readonly whole: boolean;
  /** The message by the source's own name of it, which a read's line counts it once by. */
  readonly name: string;
  /** Every account the console is asked of to say who wrote it. */
  readonly accounts: () => readonly WakeAccount[];
}

/** What a read of what was written while nothing listened says of a place: whether more was said to the agent there than it holds. */
export interface OutsideGap {
  readonly more: boolean;
}

/** What of a place's messages wakes (`wakesAmong`). */
export interface OutsideWakes<One> {
  /** The one the place's wake is raised for, or nothing where none of them wakes. */
  readonly wakes: One | undefined;
  /**
   * Where somebody the console did not answer for wrote after it: once that wake went up, the
   * place is looked at once more (`behind`), with whatever is owed a wake there still, and
   * with this of what a read of a gap found.
   */
  readonly again: OutsideGap | undefined;
}

/**
 * Of what a read found said to the agent in a place and a wake is owed still, the one that
 * wakes (ADR-0354): each is taken by who wrote it (`taken`), the oldest first, as an event of
 * it would have been, so that whoever outside wrote last there, and however many, hides
 * nobody's message. What someone outside wrote is held for the hand-over, each one counted, or
 * left by the account's word (`quiet` says which, by the message's name, and of what is held
 * only what waits now, as the hand-over will count it); the latest of the others wakes, and
 * where several of an outsider's would each have woken at once, the one wake carries the
 * earlier ones and counts once. With `gap`, they are all that a read of what was written while
 * nothing listened found there (`Outsiders.reached`), and where the place held `more` than was
 * read, the hand-over says so. Nothing where there is nothing to take by who wrote: the read's
 * own choice wakes as it did, on a host that hands nothing over say.
 *
 * An outsider's never takes the wake of a member's message, in a place the account answers in
 * neither: how much was written between the two nobody counts here, so the wake might not carry
 * the member's words. The member's wakes, and theirs waits for the hand-over.
 *
 * Nor does a message of a writer the console did not answer for, who may be a supervisor and
 * may be anybody. Behind a message that wakes it is left as it is (`again`), and looked at
 * again once the console took that wake, since it answers then (`behind`): everyone it did not
 * answer for is asked of once more. Where nobody's wakes whom it answered for, the latest of
 * these does. Every other of them is held for the hand-over, until a wake carried it. What an
 * outsider wrote that is found by the second look waits for the hand-over, as behind any
 * member's wake.
 *
 * The console is asked of every writer it said nothing of yet at once: a wait of its own for
 * each of two hundred would hold back the wake of whatever is heard meanwhile.
 */
export async function wakesAmong<One>(
  host: Pick<WakeHost, "writers" | "kept" | "wait"> & OutsiderHost,
  shape: OutsiderShape,
  ones: readonly One[],
  of: (one: One) => OutsiderFound,
  taken: (one: One, how: OutsiderRead) => Promise<OutsiderTaken>,
  quiet: OutsideQuiet,
  {
    signal,
    gap,
    behind = false,
  }: {
    readonly signal: AbortSignal;
    readonly gap?: OutsideGap | undefined;
    readonly behind?: boolean | undefined;
  },
): Promise<OutsideWakes<One> | undefined> {
  if (host.now === undefined || ones.length === 0) {
    return undefined;
  }
  const outside = outsidersOf(host, shape);
  const unasked = new Map<string, Pick<OutsiderFound, "at"> & { accounts: WakeAccount[] }>();
  for (const { writer, at, accounts } of ones.map(of)) {
    if (behind && writer !== undefined) {
      outside.asksAgain(writer, at);
    }
    if (writer !== undefined && outside.stood(writer, at) === undefined && !unasked.has(writer)) {
      unasked.set(writer, { at, accounts: [...accounts()] });
    }
  }
  if (host.writers !== undefined && unasked.size > 0) {
    await within(host, patientOf(signal), (until) =>
      askedAhead(
        host,
        [...unasked.values()].map((one) => one.accounts),
        until,
      ),
    );
    for (const [writer, { at, accounts }] of unasked) {
      const said = answeredOf(host, accounts);
      if (said !== "all") {
        // Of whom it did not say everything, nobody is waited for again a moment later: a
        // supervisor is one by whichever account says so, and of the others nothing is known.
        outside.stands(writer, said, true, at);
      }
    }
  }
  const unsaid = new Set(
    ones.filter((one) => {
      const { writer, at } = of(one);
      return writer !== undefined && outside.stood(writer, at) === "unanswered";
    }),
  );
  interface Found {
    readonly one: One;
    /** Where it stands among those found. */
    readonly at: number;
  }
  /** What outsiders wrote that would each have woken at once. */
  const settles: Found[] = [];
  let said = gap?.more !== true;
  /**
   * Takes some of them, the oldest first, and answers the latest whose wake waits for no writer
   * to be done. Of those the console did not answer for, only the one given `alone` may wake.
   */
  const takes = async (some: readonly One[], alone?: One): Promise<Found | undefined> => {
    let wake: Found | undefined;
    for (const one of some) {
      const how = await taken(one, { read: true, beside: one !== alone });
      const { writer, place, message, waits, name } = of(one);
      if (gap !== undefined && writer !== undefined) {
        outside.reached(writer, place, message);
      }
      if (how === "settle") {
        settles.push({ one, at: ones.indexOf(one) });
      } else if (how === "wake") {
        wake = { one, at: ones.indexOf(one) };
      } else {
        const held =
          how === "held" && writer !== undefined && outside.waits(writer, place, message);
        // What was said to others in a thread, past its writer's bound, is neither.
        if (!waits && (held || how === "left")) {
          quiet.set(name, held ? "gathered" : "left");
        }
        if (held && !said) {
          said = true;
          outside.longer(of(one).within, message);
        }
      }
    }
    return wake;
  };
  // Those of whoever the console did not answer for once the others are taken, so that it is
  // known whether another's message wakes, and which of them stand behind it.
  const known = await takes(ones.filter((one) => !unsaid.has(one)));
  const later =
    known === undefined ? [] : [...unsaid].filter((one) => ones.indexOf(one) > known.at);
  const mayWake = (one: One): boolean => {
    const { writer } = of(one);
    const how = writer === undefined ? undefined : outside.word(writer);
    return how === undefined || how === "now";
  };
  const others = await takes(
    [...unsaid].filter((one) => !later.includes(one)),
    known === undefined ? [...unsaid].findLast(mayWake) : undefined,
  );
  const folds = (one: One): void => {
    const { writer } = of(one);
    if (writer !== undefined) {
      outside.folded(writer);
    }
  };
  const wake = known ?? others;
  // An outsider's wakes where nobody else's does, once for all of them.
  const settled = wake === undefined && !behind ? settles.at(-1) : undefined;
  const woken = wake ?? settled;
  let wakes = woken?.one;
  for (const { one, at } of settles) {
    if (one === wakes) {
      continue;
    }
    // It is held until a wake carried it: the hand-over has it where this one does not.
    folds(one);
    if (woken === undefined || at > woken.at) {
      quiet.set(of(one).name, "gathered");
    }
  }
  if (wakes !== undefined && !of(wakes).whole) {
    // Its words are held no more: the wake is for the latest its writer wrote there, which are,
    // and carries it among what was said before. With none, it waits for the hand-over.
    const { writer } = of(wakes);
    const whole = ones.findLast((one) => of(one).whole && of(one).writer === writer);
    if (whole === undefined && woken === settled) {
      folds(wakes);
    }
    wakes = whole;
  }
  return {
    wakes,
    again: wakes !== undefined && later.length > 0 ? { more: !said } : undefined,
  };
}

/** One wait of its own for whoever is asked who wrote, whatever waits behind the message, but where the source ends: a writer nothing is known of would wake at once. */
export const patientOf = (reading: AbortSignal): AbortSignal =>
  reading.aborted && reading.reason !== "stopped" ? new AbortController().signal : reading;

/**
 * Asks the console of the accounts of several writers, for `consoleStands` of each to go by: as
 * many in a question as it takes, and so many questions side by side. Every writer is asked of
 * first by the first of their accounts, the one of the message's own workspace, then by the
 * next of each: where the time runs out, what is not answered is what says least. A question
 * that failed is not asked again, and ends the others that would have followed it alone.
 */
async function askedAhead(
  host: Parameters<typeof consoleStands>[0],
  writers: readonly (readonly WakeAccount[])[],
  until: AbortSignal,
): Promise<void> {
  const most = Math.max(0, ...writers.map((accounts) => accounts.length));
  const inTurn = Array.from({ length: most }, (_, at) =>
    writers.flatMap((accounts) => accounts.slice(at, at + 1)),
  ).flat();
  // What it answered of a moment ago, in a look before this one say, it is not asked again.
  const asked = [...eachOnce(inTurn).values()].filter((one) => heldOf(host, one) === undefined);
  const ask = async (): Promise<void> => {
    let some = asked.splice(0, MAX_WRITERS_ASKED);
    while (some.length > 0 && (await consoleStands(host, some, [], until)) !== "unanswered") {
      some = asked.splice(0, MAX_WRITERS_ASKED);
    }
  };
  await Promise.all(Array.from({ length: ASKED_AT_ONCE }, ask));
}

/** What the console's answers of a moment ago say of a writer by all their accounts: `all`, where it answered of each; that they are a supervisor, by whichever it did answer of; or that it did not answer. */
function answeredOf(
  host: Parameters<typeof consoleStands>[0],
  accounts: readonly WakeAccount[],
): "all" | "supervisor" | "unanswered" {
  const said = accounts.flatMap((one) => heldOf(host, one) ?? []);
  return said.length === accounts.length
    ? "all"
    : said.some((one) => one.told === true && one.member?.supervisor === true)
      ? "supervisor"
      : "unanswered";
}

/**
 * What the console says of who wrote, for whether a message wakes at once (ADR-0164,
 * ADR-0354): a supervisor of the agent's or another member, where the console knows one of the
 * accounts as one's; `stranger` where it is told the accounts of a workspace asked of and
 * these are nobody's; and two answers where it says nothing. `unknown`: it is told nothing of
 * them, no plugin linking any account of those workspaces, or it knows no such question.
 * `unanswered`: it did not answer in time, or not at all, which says nothing of who wrote.
 * Where it knows nobody for them, what the other consoles the account is a member of say counts
 * (ADR-0394, `elsewhereOf`): `elsewhere`, a member of one of them, whatever the others say,
 * since a console knows its own members and nobody else's; `stranger`, of none that is told of
 * the workspace; and `unasked`, none knows them and one that is told of it did not answer.
 * `accounts` are the writer's, as the source asks of them, every one the same writer: the best
 * answer of them counts, so that a supervisor is one wherever they write. `beside` are asked
 * for whether the console is told of their workspaces alone, and never for who they are. What
 * the console answered of all of them a moment ago is gone by (`askedOnce`).
 */
export async function consoleStands(
  host: Pick<WakeHost, "writers" | "kept"> & Partial<Pick<WakeHost, "now">>,
  accounts: readonly WakeAccount[],
  beside: readonly WakeAccount[],
  until: AbortSignal,
): Promise<
  "supervisor" | "member" | "elsewhere" | "stranger" | "unasked" | "unknown" | "unanswered"
> {
  const { writers } = askedOnce(host);
  if (writers === undefined || accounts.length === 0) {
    return "unknown";
  }
  if (until.aborted) {
    return "unanswered";
  }
  const theirs = new Set(accounts.map(accountKey));
  const asked = eachOnce([...accounts, ...beside]);
  try {
    const answered = await unlessEnded(until, writers([...asked.values()], until));
    if (answered === ENDED) {
      return "unanswered";
    }
    let told = false;
    let member = false;
    let supervisor = false;
    let elsewhere = false;
    let unasked = false;
    const memory = memoryOf(host.kept);
    const fresh = (host.now?.() ?? Date.now()) + UNKNOWN_FOR_MS;
    const said = new Map(answered.map((one) => [accountKey(one), one]));
    for (const [name, one] of asked) {
      // An account the console answered nothing of is one it is told nothing of.
      const { workspace, account } = one;
      const answer = said.get(name) ?? { workspace, account, told: false, member: null };
      remember(memory.answered, name, { asked: one, answer, until: fresh }, ANSWERED_MOST);
      told ||= answer.told === true;
      const wrote = theirs.has(name);
      if (wrote && answer.told === true && typeof answer.member === "object" && answer.member) {
        member = true;
        supervisor ||= answer.member.supervisor === true;
      }
      for (const { member: there } of elsewhereOf(one, answer)) {
        told = true;
        unasked ||= there === undefined;
        elsewhere ||= wrote && typeof there === "object" && there !== null;
      }
    }
    return supervisor
      ? "supervisor"
      : member
        ? "member"
        : elsewhere
          ? "elsewhere"
          : unasked
            ? "unasked"
            : told
              ? "stranger"
              : "unknown";
  } catch {
    return "unanswered";
  }
}

/** What the console answered of an account a moment ago, where that is gone by still and it was asked no less: of one beside its message no other console was. */
function heldOf(
  host: Pick<WakeHost, "kept"> & Partial<Pick<WakeHost, "now">>,
  one: WakeAccount,
): WakeWriter | undefined {
  const was = memoryOf(host.kept).answered.get(accountKey(one));
  return was !== undefined &&
    (host.now?.() ?? Date.now()) < was.until &&
    (one.place === "beside" || was.asked.place !== "beside")
    ? was.answer
    : undefined;
}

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
      const held = accounts.flatMap((one) => heldOf(host, one) ?? []);
      return accounts.length > 0 && held.length === accounts.length ? held : ask(accounts, signal);
    },
  };
}

/**
 * What a hand-over says of a writer after the account, by how they stand (`WriterStands`): of
 * whoever the console knows nobody for what a wake's own line says of them, to which a messenger
 * that says more adds it.
 */
export const writerBy = (stands: WriterStands): Writer =>
  stands === "outsider" || stands === "colleague"
    ? NO_MEMBER
    : stands === "member"
      ? { is: "member", says: ", a member of the console" }
      : stands === "elsewhere"
        ? { is: "elsewhere", says: ", a member of another console of yours" }
        : stands === "unanswered"
          ? { is: "unsaid", says: ", of whom the console said nothing in time" }
          : UNSAID;
