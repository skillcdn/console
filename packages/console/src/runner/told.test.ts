import { describe, expect, it } from "vitest";
import type { RestSignal } from "../schemas.js";
import type { CutFacts } from "./cut.js";
import { drawn } from "./testing/drawn.js";
import { createTold, type Doubt, MAX_UNSURE_RANGES, type Refusal, type ToldKept } from "./told.js";

// The record of what the agent was told (ADR-0384), by itself: no runner, no file and no clock.
// What the runner does with it is in `runner-told.test.ts`, over the drivers as they ship.

/** The seeds that are played, for each kind of driver: set wider by hand as the record changes. */
const FROM = 1;
const TO = 400;

const signal = (number: number): RestSignal => ({
  number,
  kind: "tell",
  source: "person",
  key: null,
  by: null,
  agent: null,
  plugin: null,
  text: `said-${number}.`,
  set: null,
  attachments: [],
  at: "2026-12-29T09:00:00.000Z",
});
const numbersOf = (signals: readonly RestSignal[]): number[] => signals.map(({ number }) => number);
const CUT: CutFacts = { since: 0, at: 1, by: "lost", turn: true, times: 1 };

/** How the drivers differ, for all the record is told of them. */
const DRIVERS = {
  "codex-cloud": { holds: true, away: true, joins: false },
  "claude-cloud": { holds: true, away: true, joins: true },
  claude: { holds: true, away: false, joins: true },
  codex: { holds: true, away: false, joins: true },
  acp: { holds: false, away: false, joins: false },
} as const;
type Name = keyof typeof DRIVERS;

/** A record that holds these signals, the first messages of a session handed over with some of them each. */
function told(name: Name, ...messages: readonly (readonly number[])[]) {
  const record = createTold(DRIVERS[name]);
  record.starts({ delivered: 0 }, false);
  record.opens();
  messages.forEach((numbers, at) => {
    for (const number of numbers) {
      expect(record.arrives(signal(number), false)).toBe("acts");
      record.keeps(signal(number));
    }
    record.begins(numbers);
    record.hands({ nth: at + 1, signals: numbers.map(signal) });
  });
  return record;
}
/** What the state file holds of it, as it reads after it was written. */
const kept = (record: ReturnType<typeof told>, working = true): ToldKept => {
  const { ranges, more } = record.unsure();
  const cut = record.cut();
  return JSON.parse(
    JSON.stringify({
      delivered: record.delivered(),
      kept: record.kept(),
      told: record.told(),
      ...(working ? { atWork: record.atWork() } : {}),
      ...(cut === undefined ? {} : { cut: { ...cut, ...record.cutSignals() } }),
      unsure: ranges,
      unsureMore: more,
    }),
  );
};

describe("the record of what the agent was told", () => {
  it("keeps under a turn that runs what it began with, as the call of the message after it is lost", () => {
    const record = told("claude-cloud", [1], [2]);
    record.takes();
    expect(record.loses()?.message.nth).toBe(2);
    expect(record.underWay()).toBe(true);
    expect(record.told()).toEqual({ unanswered: [[1, 1]] });
    record.over(1);
    expect(record.told()).toEqual({});
    expect(record.unsure().ranges).toEqual([[2, 2]]);
    expect(record.delivered()).toBe(2);
  });

  it("is done with what the limit left to a turn that ran on, once that turn's end is known", () => {
    for (const known of [true, false]) {
      const record = told("claude-cloud", [1], [2]);
      record.takes();
      expect(numbersOf(record.refuses({ how: "limit", unread: 1 }, 2, true).again)).toEqual([1, 2]);
      expect(record.mayRun(1)).toBe(true);
      expect(record.mayRun(2)).toBe(false);
      record.over(2, known);
      expect(numbersOf(record.waiting())).toEqual(known ? [2] : [1, 2]);
    }
  });

  it("knows a turn that runs on through what is refused after it, and by its end in a session after", () => {
    const begun = (): ReturnType<typeof told> => {
      const record = told("claude-cloud", [1], [2]);
      record.takes();
      record.refuses({ how: "limit", unread: 1 }, 2, true);
      record.begins([1, 2]);
      record.hands({ nth: 3, signals: [signal(1), signal(2)] });
      record.refuses({ how: "start" }, 3, true);
      expect([1, 2].map(record.mayRun)).toEqual([true, false]);
      record.ends(false);
      record.opens();
      return record;
    };
    const after = begun();
    after.over(0);
    expect(numbersOf(after.waiting())).toEqual([2]);
    // Also where a message that names it is on its way as the end is told.
    const named = begun();
    named.begins([1, 2]);
    named.hands({ nth: 1, signals: [signal(1), signal(2)] });
    named.over(0);
    named.refuses({ how: "start" }, 1);
    expect(numbersOf(named.waiting())).toEqual([2]);
    // And no end is its where the agent goes on in another conversation.
    const elsewhere = begun();
    elsewhere.another();
    elsewhere.over(0);
    expect(numbersOf(elsewhere.waiting())).toEqual([1, 2]);
    expect(elsewhere.isBefore(1)).toBe(true);
    expect(elsewhere.mayRun(1)).toBe(true);
  });

  it("settles by a turn's own end, and by no other, the word of a cut that it began with", () => {
    /** One cut with #1, whose word is in the first message, or in the second beside #2. */
    const cutTold = (inFirst: boolean): ReturnType<typeof told> => {
      const record = told("claude-cloud", [1]);
      record.takes();
      record.cuts(CUT, true);
      record.ends(false);
      record.opens();
      for (const [nth, cuts] of [
        [1, inFirst],
        [2, !inFirst],
      ] as const) {
        record.keeps(signal(nth + 1));
        record.begins([nth + 1]);
        record.hands({ nth, signals: [signal(nth + 1)], ...(cuts ? { cuts } : {}) });
      }
      record.takes();
      // The second meets the limit, and the turn that began with the first goes on.
      record.refuses({ how: "limit", unread: 1 }, 2, true);
      expect(record.owesCut()).toBe(true);
      return record;
    };
    const first = cutTold(true);
    first.over(1, false);
    expect(first.owesCut()).toBe(true);
    first.over(1);
    expect(first.cut()).toBeUndefined();
    // Its end told of in the session after is its end still, and that of no turn elsewhere, nor
    // of the word of a cut that came meanwhile.
    for (const [what, isOver] of [
      [() => {}, true],
      [(record: ReturnType<typeof told>) => record.another(), false],
      [(record: ReturnType<typeof told>) => record.cuts({ ...CUT, times: 2 }, true), false],
    ] as const) {
      const past = cutTold(true);
      what(past);
      past.ends(false);
      past.opens();
      past.over(0);
      expect(past.cut() === undefined, `${what}`).toBe(isOver);
    }
    // One on its way as the runner leaves it is owed by whoever is there after.
    const left = told("claude-cloud", [1]);
    left.takes();
    left.cuts(CUT, true);
    left.ends(false);
    left.opens();
    left.hands({ nth: 1, signals: [], cuts: true });
    expect(left.owesCut()).toBe(false);
    left.leaves("after");
    expect(left.owesCut()).toBe(true);
    // The word that was refused is in no turn, whichever ends after.
    const second = cutTold(false);
    second.ends(false);
    second.opens();
    second.over(0);
    expect(second.owesCut()).toBe(true);
    // What it named is that turn's too, also where a summary took its words meanwhile.
    for (const known of [true, false]) {
      const less = cutTold(true);
      less.summarized();
      expect(numbersOf(less.waiting())).toEqual([1, 2, 3]);
      less.over(1, known);
      expect(numbersOf(less.waiting())).toEqual(known ? [3] : [1, 2, 3]);
    }
  });

  it("settles by a turn's own end, and by no other, the doubt that it was told of", () => {
    /** #1 is in doubt, and the message after says so: read with one before it, or alone. */
    const doubtTold = (...before: readonly number[]): ReturnType<typeof told> => {
      const record = told("claude-cloud", [1]);
      record.loses();
      for (const number of [...before, 3]) {
        record.keeps(signal(number));
        record.begins([number]);
        const doubt = number === 3 ? record.doubted() : undefined;
        record.hands({
          nth: number,
          signals: [signal(number)],
          ...(doubt === undefined ? {} : { doubt }),
        });
        record.takes();
      }
      expect(record.unsure().ranges).toEqual([[1, 1]]);
      return record;
    };
    // The end of a turn before it is not its own.
    const joined = doubtTold(2);
    joined.over(2);
    expect(joined.unsure().ranges).toEqual([[1, 1]]);
    joined.over(3);
    expect(joined.unsure().ranges).toEqual([]);
    // It goes on past a refusal, and past its session, ended or cut: its end is told of after.
    for (const known of [true, false]) {
      const refused = doubtTold();
      refused.keeps(signal(4));
      refused.begins([4]);
      refused.hands({ nth: 4, signals: [signal(4)] });
      refused.refuses({ how: "limit", unread: 1 }, 4, true);
      refused.over(3, known);
      expect(refused.unsure().ranges).toEqual(known ? [] : [[1, 1]]);
    }
    for (const how of ["ended", "cut", "elsewhere"]) {
      const past = doubtTold();
      if (how === "cut") {
        past.cuts(CUT, true);
      }
      past.ends(how !== "cut");
      if (how === "elsewhere") {
        past.another();
      }
      past.opens();
      expect(past.unsure().ranges).toEqual([[1, 1]]);
      past.over(0);
      expect(past.unsure().ranges, how).toEqual(how === "elsewhere" ? [[1, 1]] : []);
    }
  });

  it("takes back a doubt of what a lost message only named, once its own turn is known to be over", () => {
    /** #1 is in a turn that goes on past a limit, and the message that names it again is lost. */
    const named = (): ReturnType<typeof told> => {
      const record = told("claude-cloud", [1], [2]);
      record.takes();
      record.refuses({ how: "limit", unread: 1 }, 2, true);
      record.begins([1]);
      record.hands({ nth: 3, signals: [signal(1)] });
      record.loses();
      expect(record.unsure().ranges).toEqual([[1, 1]]);
      return record;
    };
    for (const known of [true, false]) {
      const record = named();
      record.over(1, known);
      expect(record.unsure().ranges).toEqual(known ? [] : [[1, 1]]);
    }
    for (const isElsewhere of [true, false]) {
      const record = named();
      record.ends(false);
      if (isElsewhere) {
        record.another();
      }
      record.opens();
      record.over(0);
      expect(record.unsure().ranges).toEqual(isElsewhere ? [[1, 1]] : []);
    }
  });

  it("counts off once what two messages tell of, of the doubts it names no more", () => {
    const record = told("claude-cloud");
    let nth = 0;
    const hands = (number: number, tells: boolean): void => {
      nth += 1;
      record.keeps(signal(number));
      record.begins([number]);
      const doubt = tells ? record.doubted() : undefined;
      record.hands({
        nth,
        signals: [signal(number)],
        ...(doubt === undefined ? {} : { doubt }),
      });
    };
    /** Loses as many, each a range of its own, as it names, and `more` than that. */
    const loses = (from: number, more: number): void => {
      for (let at = 0; at < MAX_UNSURE_RANGES + more; at += 1) {
        hands(from + 2 * at, false);
        record.loses();
      }
    };
    loses(1, 3);
    expect(record.unsure().more).toBe(3);
    // One in a turn that goes on past a limit, and one after it: both tell of the same three.
    hands(1000, true);
    record.takes();
    hands(1001, false);
    record.refuses({ how: "limit", unread: 1 }, nth, true);
    hands(1002, true);
    record.takes();
    record.over(nth);
    expect(record.unsure()).toEqual({ ranges: [], more: 0 });
    loses(2001, 2);
    expect(record.unsure().more).toBe(2);
  });

  it("holds no more than a summary of what was put in fewer words as a message that named it was on its way", () => {
    const record = told("codex", [1]);
    record.takes();
    record.refuses({ how: "limit", unread: 1 }, 1);
    record.begins([1]);
    record.hands({ nth: 2, signals: [signal(1)] });
    record.summarized();
    record.takes();
    expect(record.atWork()).toEqual({ signals: [1], summed: [1] });
  });

  it("has the account's own reset, which the runner holds, done with nowhere it writes", () => {
    const record = told("codex-cloud", [1]);
    expect(record.arrives(signal(2), false)).toBe("acts");
    record.acts(2);
    expect(record.told([2])).toEqual({});
    expect(record.told()).toEqual({ done: [[2, 2]] });
  });

  it("puts on the record as never taken nothing that a turn began with", () => {
    const record = told("codex-cloud", [1]);
    record.takes();
    record.refuses({ how: "failed" }, 1);
    for (const number of [2]) {
      record.keeps(signal(number));
    }
    record.begins([1, 2]);
    record.hands({ nth: 2, signals: [signal(1), signal(2)] });
    const { letGo } = record.leaves("record");
    expect([...letGo]).toEqual([2]);
    expect(numbersOf(record.waiting())).toEqual([1]);
    expect(record.isAbove(1)).toBe(true);
  });

  it("says after it whole what a message only named that went to a new conversation", () => {
    const record = told("codex-cloud", [1]);
    record.takes();
    record.refuses({ how: "failed" }, 1);
    record.begins([1]);
    record.hands({ nth: 2, signals: [signal(1)] });
    record.another();
    record.takes();
    record.over(2);
    expect(numbersOf(record.waiting())).toEqual([1]);
    expect(record.isBefore(1)).toBe(true);
  });

  it("says after it whole what a message past its bounds only counted, and names what it said", () => {
    const begun = (): ReturnType<typeof told> => {
      const record = createTold(DRIVERS["codex-cloud"]);
      record.starts({ delivered: 0 }, false);
      record.opens();
      const numbers = [1, 2, 3];
      for (const number of numbers) {
        record.keeps(signal(number));
      }
      record.begins(numbers);
      record.hands({ nth: 1, signals: numbers.map(signal), left: [3] });
      record.takes();
      return record;
    };
    const failed = begun();
    failed.refuses({ how: "failed" }, 1);
    expect(failed.told()).toEqual({ unanswered: [[1, 2]], before: [[3, 3]] });
    const wasCut = begun();
    wasCut.cuts(CUT, true);
    expect(wasCut.cutNames()).toEqual([1, 2]);
    expect(numbersOf(wasCut.waiting())).toEqual([3]);
    const over = begun();
    over.over(1);
    expect(over.told()).toEqual({});
  });

  it("has a runner started after act on nothing a second time that is done with while one before it waits", () => {
    for (const name of Object.keys(DRIVERS) as Name[]) {
      const record = createTold(DRIVERS[name]);
      record.starts({ delivered: 0 }, false);
      expect([1, 2].map((number) => record.arrives(signal(number), false))).toEqual([
        "acts",
        "acts",
      ]);
      record.keeps(signal(1));
      record.acts(2);
      expect(record.delivered(), name).toBe(0);
      const after = createTold(DRIVERS[name]);
      after.starts(kept(record), true);
      expect(
        [1, 2, 3].map((number) => after.arrives(signal(number), false)),
        name,
      ).toEqual(["acts", "passes", "acts"]);
    }
  });

  it("names after a cut every signal of it, and of the cut before it, however many", () => {
    const numbers = (from: number, to: number): number[] =>
      Array.from({ length: to - from + 1 }, (_, at) => from + at);
    const record = createTold(DRIVERS["codex-cloud"]);
    record.starts(
      {
        delivered: 60,
        told: { unanswered: [[1, 60]] },
        atWork: { signals: numbers(31, 60) },
        cut: { ...CUT, signals: numbers(1, 30) },
      },
      true,
    );
    record.cuts({ ...CUT, times: 2 }, true);
    expect(record.cutNames()).toEqual(numbers(1, 60));
  });

  it("has nothing of a turn that is over in the work under way", () => {
    for (const name of Object.keys(DRIVERS) as Name[]) {
      const record = told(name, [1], [2]);
      record.takes();
      record.over(1);
      expect(record.atWork(), name).toEqual({ signals: [2] });
    }
  });

  it("reads the state file of a version that kept what the agent never read, and what it was at work with", () => {
    const file: ToldKept = {
      delivered: 3,
      kept: [1],
      atWork: { signals: [2, 3, 4], summed: [3] },
    };
    for (const [name, goesOn] of [
      ["claude", true],
      ["codex-cloud", true],
      ["claude", false],
      ["acp", false],
    ] as const) {
      const record = createTold(DRIVERS[name]);
      record.starts(file, goesOn);
      record.cuts(CUT, goesOn);
      expect(record.readsAfter(), name).toBe(0);
      const arrived = [1, 2, 3, 4, 5].map((number) => record.arrives(signal(number), false));
      expect(arrived, name).toEqual([
        "waits",
        goesOn ? "passes" : "waits",
        "waits",
        "waits",
        "acts",
      ]);
      expect(record.cutNames(), name).toEqual(goesOn ? [2] : []);
      record.letsCutGo();
      // What was kept, and what the product never took, is the agent's to read all the same.
      expect(numbersOf(record.waiting()), name).toEqual([1, 4]);
    }
  });
});

/** What the world knows of a conversation: what it holds whole, and what it was told in fewer words of. */
interface Conversation {
  readonly whole: Set<number>;
  readonly less: Set<number>;
}
interface Message {
  readonly nth: number;
  readonly whole: readonly number[];
  readonly named: readonly number[];
  /** Of those it named, the ones that the conversation it was read in held, whole or as a summary. */
  readonly above?: readonly number[];
  readonly doubt: Doubt | undefined;
  /** Which cut it carried the word of, counted from 1: 0 for none. */
  readonly cuts: number;
  /** Whether its turn went on where the product works, for all that was refused after it. */
  readonly runs?: boolean;
  /** The conversation it was made for. */
  readonly of: Conversation;
}
/** The numbers of those named in doubt. */
const inDoubt = (doubt: Doubt | undefined): number[] =>
  (doubt?.ranges ?? []).flatMap(([from, to]) =>
    Array.from({ length: to - from + 1 }, (_, at) => from + at),
  );

/**
 * A run nobody wrote: signals, what a product does with them and how sessions and runners end, in
 * an order that a seed decides. The record is told of each as the runner tells it, and the world
 * beside it knows what is so: what each conversation holds, and what came of each signal.
 */
function played(seed: number, name: Name): readonly string[] {
  const driver = DRIVERS[name];
  const remembers = driver.holds && driver.away;
  const random = drawn(seed);
  const chance = (of: number): boolean => random() < of;
  const wrong: string[] = [];
  let record = createTold(driver);
  record.starts({ delivered: 0 }, false);

  let sent = 0;
  const acted = new Set<number>();
  let conversation: Conversation = { whole: new Set(), less: new Set() };
  let begun = false;
  let open: { given: number; took: boolean } | undefined;
  /** What the product was handed and has not begun with, and what the turn there holds. */
  let line: Message[] = [];
  let turn: Message[] = [];
  /** What turns were told is in doubt that went on past their session: the end told of next in their conversation comes after theirs. */
  let past: (Doubt | undefined)[] = [];
  let working = false;
  /** How many of the last messages the agent has said nothing since. */
  let unread = 0;
  /** What became of each: a turn that ended well had it, it was said to be let go, it is in doubt, or a person ended its turn. */
  const well = new Set<number>();
  const said = new Set<number>();
  const doubted = new Set<number>();
  const left = new Set<number>();
  const ever = new Set<number>();
  /** Those a turn that ended well was told are in doubt, the cuts so far, and the last one such a turn was told of. */
  const told = new Set<number>();
  let cuts = 0;
  let cutTold = 0;
  /** Those whose message may have been taken as its runner was gone, which is sent again. */
  const window = new Set<number>();
  let file: ToldKept = { delivered: 0 };

  const save = (): void => {
    if (!working && record.cutTold()) {
      // Nothing is at work any more, and the agent was told of what was cut.
      record.cutOver();
    }
    file = kept(record, working);
    // Nothing is counted that nothing became of: the console sends it again to nobody.
    for (let number = 1; number <= record.delivered(); number += 1) {
      if (![ever, said, doubted, acted, left].some((some) => some.has(number))) {
        wrong.push(`#${number} is counted, and nothing became of it`);
      }
    }
  };
  const goesOn = (): boolean => driver.holds && begun;

  /** The product begins with a message: what it says is in the conversation from then on. `isHeard` is false where no runner is there to hear it. */
  const reads = (message: Message, isHeard = true): Message => {
    for (const number of message.whole) {
      if (remembers && conversation.whole.has(number) && !window.has(number)) {
        wrong.push(`#${number} whole twice in one conversation`);
      }
      conversation.whole.add(number);
      conversation.less.delete(number);
      ever.add(number);
    }
    for (const number of message.named) {
      if (
        message.of === conversation &&
        !conversation.whole.has(number) &&
        !conversation.less.has(number)
      ) {
        wrong.push(`#${number} is named as above, and nothing above holds it`);
      }
    }
    begun = true;
    if (!remembers && isHeard) {
      // The agent reads it in its own conversation, whatever comes of the turn.
      tellsDoubt(message.doubt);
    }
    const above = message.named.filter(
      (number) => conversation.whole.has(number) || conversation.less.has(number),
    );
    return { ...message, above };
  };
  const tellsDoubt = (doubt: Doubt | undefined): void => {
    for (const number of inDoubt(doubt)) {
      doubted.delete(number);
      said.add(number);
      told.add(number);
    }
  };
  const endsWell = (messages: readonly Message[]): void => {
    for (const { whole, above = [], doubt, cuts: ofCut } of messages) {
      cutTold = Math.max(cutTold, ofCut);
      for (const number of [...whole, ...above]) {
        well.add(number);
      }
      tellsDoubt(doubt);
    }
  };

  const arrives = (): void => {
    sent += 1;
    if (record.arrives(signal(sent), false) !== "acts") {
      wrong.push(`#${sent} is new, and is taken for one that is not`);
    }
    if (chance(0.1)) {
      acted.add(sent);
      record.acts(sent);
    } else {
      record.keeps(signal(sent));
    }
    save();
  };

  const hands = (): void => {
    if (!record.waiting().length && !record.owesCut()) {
      return;
    }
    const due = record.waiting();
    const batch = chance(0.15) ? due.slice(-1) : due;
    record.begins(numbersOf(batch));
    if (open === undefined) {
      record.opens();
      open = { given: 0, took: false };
      if (!begun) {
        record.another();
      }
    }
    working = true;
    save();
    if (chance(0.05)) {
      record.beginsNot();
      working = turn.length > 0 || line.length > 0;
      save();
      return;
    }
    const owesCut = record.owesCut();
    const doubt = record.doubted();
    const named = numbersOf(batch).filter((number) => record.isAbove(number));
    const message: Message = {
      nth: open.given + 1,
      whole: numbersOf(batch).filter((number) => !named.includes(number)),
      named: [...named, ...(owesCut ? record.cutNames() : [])],
      doubt,
      cuts: owesCut ? cuts : 0,
      of: conversation,
    };
    for (const number of message.named) {
      if (goesOn() && !conversation.whole.has(number)) {
        wrong.push(`#${number} is named as above, where a summary of it stands at best`);
      }
    }
    for (const number of inDoubt(doubt)) {
      if (well.has(number) && !window.has(number)) {
        wrong.push(`#${number} is said to be in doubt, and the agent is done with it`);
      }
      if (told.has(number)) {
        wrong.push(`#${number} is said to be in doubt again, and a turn told of it ended well`);
      }
    }
    if (owesCut && cutTold === cuts) {
      wrong.push("the agent is told of a cut again, and a turn told of it ended well");
    }
    for (const number of message.whole) {
      if (well.has(number)) {
        wrong.push(`#${number} is handed over again, and the agent is done with it`);
      }
    }
    if (message.whole.some((number) => message.named.includes(number))) {
      wrong.push(`#${message.whole} are said whole and named in one message`);
    }
    open.given += 1;
    record.hands({
      nth: open.given,
      signals: batch,
      ...(owesCut ? { cuts: true } : {}),
      ...(doubt === undefined ? {} : { doubt }),
    });
    line.push(message);
    save();
  };

  const takes = (): void => {
    const [message] = line;
    if (message === undefined || open === undefined || (!driver.joins && turn.length > 0)) {
      return;
    }
    if (driver.holds && turn.length === 0 && begun && chance(0.08)) {
      // The product keeps the conversation no more, and begins another with this message.
      conversation = { whole: new Set(), less: new Set() };
      past = [];
      record.another();
    }
    line = line.slice(1);
    turn.push(reads(message));
    unread += 1;
    open.took = true;
    working = true;
    record.takes();
    save();
  };

  /** The turn ends, and is done with what it had: for a product at hand, of what it had not said it took too. */
  const ends = (): void => {
    if (open === undefined || (turn.length === 0 && (remembers || line.length === 0))) {
      return;
    }
    const behind = remembers || chance(0.3) ? line : [];
    for (const message of line.filter((one) => !behind.includes(one))) {
      turn.push(reads(message));
    }
    line = behind;
    endsWell(turn);
    past.forEach(tellsDoubt);
    past = [];
    open.took = true;
    record.over(turn.at(-1)?.nth ?? 0);
    turn = [];
    unread = 0;
    working = line.length > 0;
    save();
  };

  /** The session is closed: a turn that was said to go on where the product works goes on, and its end is told of in the session after. */
  const closes = (): void => {
    open = undefined;
    // What it began with and was handed again since is of the turn that is over with the session.
    const since = turn
      .filter(({ runs }) => !runs)
      .flatMap(({ whole, named }) => [...whole, ...named]);
    const isOld = (number: number): boolean => !since.includes(number);
    if (remembers) {
      past.push(...turn.filter(({ runs }) => !runs).map(({ doubt }) => doubt));
    }
    turn = turn
      .filter(({ runs }) => runs)
      .map((message) => ({
        ...message,
        nth: 0,
        whole: message.whole.filter(isOld),
        above: message.above?.filter(isOld),
      }));
    line = [];
    unread = 0;
    working = false;
  };
  const leaves = (how: "after" | "next" | "record"): void => {
    const { letGo, again } = record.leaves(how);
    for (const number of letGo) {
      if (remembers && ever.has(number) && !window.has(number)) {
        wrong.push(`#${number} is said to be never taken, and a turn had begun with it`);
      }
      said.add(number);
    }
    for (const number of again) {
      if (well.has(number)) {
        wrong.push(`#${number} is said to be sent again, and the agent is done with it`);
      }
    }
  };

  const refuses = (): void => {
    // Where a message is a call of its own, a call alone is refused, and the turn there goes on.
    const isCall = name === "claude-cloud";
    if (open === undefined || line.length + (isCall ? 0 : turn.length) === 0) {
      return;
    }
    const how = (["limit", "start", "failed"] as const)[Math.floor(random() * 3)] ?? "failed";
    const runs = isCall && turn.length > 0;
    // One handed over since the product said so is another call's.
    const since =
      remembers && how !== "start" && line.length > 1 && chance(0.3) ? line.slice(-1) : [];
    const refusal: Refusal = how === "limit" ? { how, unread } : { how };
    if (!remembers && how !== "start") {
      // Of a product at hand what it answered to is done with, and what a turn it failed had too:
      // but for the word of a cut, which a turn that failed may have done nothing about.
      endsWell(
        how === "limit"
          ? turn.slice(0, turn.length - unread)
          : turn.map((message) => ({ ...message, cuts: 0 })),
      );
    }
    const { gone } = record.refuses(refusal, open.given - since.length, runs);
    for (const { number } of gone) {
      if (remembers && ever.has(number) && !window.has(number)) {
        wrong.push(`#${number} is let go as one no turn began with, and one had`);
      }
      said.add(number);
    }
    turn = runs ? turn.map((message) => ({ ...message, runs })) : turn.filter((one) => one.runs);
    unread = 0;
    line = !remembers && how === "failed" ? line : since;
    working = record.underWay();
    if (how === "start" && since.length === 0) {
      leaves("record");
      record.ends(false);
      closes();
    }
    save();
  };

  const loses = (): void => {
    const [message] = line;
    if (!remembers || message === undefined) {
      return;
    }
    line = line.slice(1);
    if (chance(0.5)) {
      for (const number of message.whole) {
        conversation.whole.add(number);
      }
    }
    for (const number of [...message.whole, ...message.named]) {
      doubted.add(number);
    }
    for (const number of record.loses()?.numbers ?? []) {
      if (well.has(number)) {
        wrong.push(`#${number} is put in doubt, and the agent is done with it`);
      }
    }
    working = record.underWay();
    save();
  };

  /** The product is gone with the agent at work. */
  const isCut = (): void => {
    if (open === undefined || !working) {
      return;
    }
    leaves("next");
    record.cuts(CUT, goesOn());
    cuts += 1;
    record.ends(false);
    closes();
    save();
  };

  /** A person ends the session: what its turn had is theirs to say again. */
  const isEnded = (anew: boolean): void => {
    for (const { whole, named } of turn) {
      for (const number of [...whole, ...named]) {
        left.add(number);
      }
    }
    for (const number of [...record.cutNames(), ...record.cutSignals().signals]) {
      left.add(number);
    }
    record.letsCutGo();
    if (chance(0.3)) {
      // Its last words come as it is stopped.
      (chance(0.5) ? takes : loses)();
      for (const { whole, named } of turn) {
        for (const number of [...whole, ...named]) {
          left.add(number);
        }
      }
    }
    leaves(open?.took === false ? "next" : "record");
    record.ends(false);
    closes();
    if (anew) {
      turn = [];
      past = [];
      conversation = { whole: new Set(), less: new Set() };
      begun = false;
      record.another();
      record.triesLast();
    }
    save();
  };

  /** The runner ends, by a word or with its machine, and another starts from the file. */
  const isStarted = (): void => {
    if (chance(0.5)) {
      leaves("after");
      record.ends(working);
      save();
    } else if (chance(0.3) && line[0] !== undefined && (driver.joins || turn.length === 0)) {
      // The product begins with it, and no runner is there to hear it.
      for (const number of line[0].whole) {
        window.add(number);
      }
      reads(line[0], false);
    }
    if (chance(0.15)) {
      conversation = { whole: new Set(), less: new Set() };
      begun = false;
    }
    closes();
    turn = [];
    past = [];
    const from = file;
    record = createTold(driver);
    record.starts(from, goesOn());
    if (from.atWork !== undefined) {
      record.cuts(CUT, goesOn());
      cuts += 1;
    }
    for (let number = record.readsAfter() + 1; number <= sent; number += 1) {
      if (record.arrives(signal(number), false) === "acts") {
        if (acted.has(number)) {
          wrong.push(`#${number} is acted on again by the runner itself`);
        }
        record.keeps(signal(number));
      }
    }
    save();
  };

  /** As its turn runs, or as one begins, before the product says that it took the message. */
  const summarized = (): void => {
    if (turn.length + line.length > 0) {
      for (const number of conversation.whole) {
        conversation.less.add(number);
      }
      conversation.whole.clear();
      record.summarized();
      save();
    }
  };
  const answers = (): void => {
    if (turn.length > 0) {
      unread = 0;
      record.answers();
    }
  };

  const acts: readonly (readonly [number, () => void])[] = [
    [0.18, arrives],
    [0.2, hands],
    [0.18, takes],
    [0.12, ends],
    [0.09, refuses],
    [0.05, loses],
    [0.04, isCut],
    [0.03, summarized],
    [0.03, answers],
    [0.02, () => isEnded(false)],
    [0.02, () => isEnded(true)],
    [0.04, isStarted],
  ];
  for (let step = 0; step < 60; step += 1) {
    let what = random();
    for (const [share, act] of acts) {
      what -= share;
      if (what < 0) {
        act();
        break;
      }
    }
  }
  // From here on the product answers, and nobody ends anything: a word more has what is in doubt said.
  arrives();
  const rests = (): boolean =>
    turn.length + line.length + record.waiting().length === 0 &&
    record.cut() === undefined &&
    record.doubted() === undefined;
  for (let more = 0; more < 40 && !rests(); more += 1) {
    hands();
    while (line.length > 0) {
      const waited = line.length;
      takes();
      if (line.length === waited) {
        ends();
      }
    }
    ends();
    if (record.doubted() !== undefined && record.waiting().length === 0) {
      arrives();
    }
  }
  const last = kept(record, false);
  if (last.delivered !== sent || JSON.stringify(last.kept) !== "[]" || record.cut() !== undefined) {
    wrong.push(`something is owed still: ${JSON.stringify(last)}`);
  }
  if (JSON.stringify([last.told, last.unsure, record.atWork()]) !== '[{},[],{"signals":[]}]') {
    wrong.push(`something is told of still: ${JSON.stringify([last, record.atWork()])}`);
  }
  for (let number = 1; number <= sent; number += 1) {
    if (![well, said, acted, left].some((some) => some.has(number))) {
      wrong.push(`#${number} is left undone in silence`);
    }
  }
  return wrong;
}

describe("the record of what the agent was told, in runs drawn from a seed", () => {
  for (const name of Object.keys(DRIVERS) as Name[]) {
    it(`loses nothing under ${name}, says nothing twice, and names nothing that is not there`, () => {
      const wrong: string[] = [];
      for (let seed = FROM; seed <= TO; seed += 1) {
        wrong.push(...played(seed, name).map((what) => `seed ${seed}: ${what}`));
      }
      expect(wrong.slice(0, 20), `${wrong.length} in all`).toEqual([]);
    });
  }
});
