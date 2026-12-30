import { describe, expect, it } from "vitest";
import {
  agentsBehind,
  calledNoTool,
  contextOf,
  finishedWith,
  newestGoesOn,
  partlySaid,
  periodStart,
  readTurnsSince,
  type TurnWaker,
  turnDays,
  turnFigures,
  turnSteps,
  turnUntil,
  wakerNamed,
  wakerOf,
  wakerShares,
  wakersOf,
  workedTime,
} from "./agent-turns.js";
import type { RestAgentConversation, RestAgentTurn, RestAgentTurns } from "./schemas.js";

// The moments are made on the clock the tests run on, as the page makes its steps on its own.
const at = (day: number, hour: number, minute = 0): string =>
  new Date(2026, 11, day, hour, minute).toISOString();

let made = 0;
const turn = (overrides: Partial<RestAgentTurn> = {}): RestAgentTurn => {
  made += 1;
  const begun = overrides.begun ?? at(7, 9);
  return {
    session: "0199c4d8-0000-7000-8000-000000000001",
    n: made,
    begun,
    last: begun,
    received: begun,
    how: "completed",
    woke: [],
    tools: 1,
    subagentTools: 0,
    read: null,
    cached: null,
    written: null,
    context: null,
    ...overrides,
  };
};

const signal = (source: string | null, waited = false) => ({
  number: 1,
  source,
  kind: "wake",
  key: null,
  waited,
});

describe("the steps of a stretch", () => {
  it("counts a day by its hours and a week and a month by their days, the oldest first", () => {
    const now = new Date(2026, 11, 7, 14, 25);
    const day = turnSteps("day", now);
    expect(day).toHaveLength(24);
    expect(day.at(-1)?.key).toBe("2026-12-07T14");
    expect(day[0]?.key).toBe("2026-12-06T15");
    expect(day[0]?.start).toEqual(new Date(2026, 11, 6, 15));
    const week = turnSteps("week", now);
    expect(week.map((step) => step.key)).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
    ]);
    expect(turnSteps("month", now)).toHaveLength(30);
    expect(turnSteps("month", now)[0]?.key).toBe("2026-11-08");
  });

  it("begins a stretch where its first step does, at the start of an hour or a day", () => {
    const now = new Date(2026, 11, 7, 14, 25);
    expect(periodStart("day", now)).toEqual(new Date(2026, 11, 6, 15));
    expect(periodStart("week", now)).toEqual(new Date(2026, 11, 1));
  });
});

describe("what began a turn", () => {
  it("is the product by itself where it was handed nothing", () => {
    expect(wakerOf(turn())).toBe("itself");
    expect(wakersOf(turn())).toEqual(["itself"]);
  });

  it("is where the first signal that did not wait came from", () => {
    const woke = [signal("messenger", true), signal("board"), signal("person")];
    expect(wakerOf(turn({ woke }))).toBe("board");
    expect(wakersOf(turn({ woke }))).toEqual(["messenger", "board", "person"]);
  });

  it("is the first signal's source where every one waited, and other for a source it does not know", () => {
    expect(wakerOf(turn({ woke: [signal("schedule", true), signal("board", true)] }))).toBe(
      "schedule",
    );
    expect(wakerOf(turn({ woke: [signal(null)] }))).toBe("other");
    expect(wakerOf(turn({ woke: [signal("pager")] }))).toBe("other");
    expect(wakersOf(turn({ woke: [signal("pager"), signal(null)] }))).toEqual(["other"]);
  });

  it("tells a person's word from another agent account's and from the account's own", () => {
    const from = (is: string) => ({ ...signal("person"), sender: { is, name: "@nova" } });
    expect(wakerOf(turn({ woke: [from("person")] }))).toBe("person");
    expect(wakerOf(turn({ woke: [from("agent")] }))).toBe("agent");
    expect(wakerOf(turn({ woke: [from("own")] }))).toBe("own");
    expect(wakersOf(turn({ woke: [from("agent"), from("own"), from("agent")] }))).toEqual([
      "agent",
      "own",
    ]);
    // A word for a sender this page does not know, and who sent what is no member's word.
    expect(wakerOf(turn({ woke: [from("a team")] }))).toBe("person");
    expect(wakerOf(turn({ woke: [{ ...from("agent"), source: "board" }] }))).toBe("board");
    expect(["agent", "own", "person", "itself", "pager"].map(wakerNamed)).toEqual([
      "agent",
      "own",
      "person",
      "itself",
      "other",
    ]);
  });

  it("names the other agent accounts whose words it was handed, each once", () => {
    const from = (is: string, name: string) => ({ ...signal("person"), sender: { is, name } });
    const woke = [from("agent", "@nova"), from("own", "@mira"), from("person", "kim")];
    expect(agentsBehind(turn({ woke: [...woke, from("agent", "@nova")] }))).toEqual(["@nova"]);
    expect(agentsBehind(turn({ woke: [signal("person"), signal("board")] }))).toEqual([]);
  });

  it("is its runner where a word of the runner's own came first (ADR-0237)", () => {
    const runner = { number: null, source: "runner", kind: "back", key: null, waited: false };
    expect(wakerOf(turn({ woke: [{ ...runner, kind: "product" }] }))).toBe("runner");
    expect(wakerOf(turn({ woke: [runner, signal("board")] }))).toBe("runner");
    expect(wakersOf(turn({ woke: [runner, signal("board")] }))).toEqual(["runner", "board"]);
  });
});

describe("how long an account was at work over a stretch (ADR-0332)", () => {
  const now = new Date(2026, 11, 7, 12);
  const MINUTE = 60_000;
  const read = (items: readonly RestAgentTurn[], over: { since?: string; cut?: boolean } = {}) => ({
    items,
    since: at(1, 0),
    cut: false,
    ...over,
  });
  const ran = (begun: string, last: string, subagentsAfter?: { from: string; to: string }[]) =>
    turn({ begun, last, ...(subagentsAfter === undefined ? {} : { subagentsAfter }) });

  it("counts each moment once, however many sub-agents and turns ran in it", () => {
    const worked = workedTime(
      read([
        // The newest first, as the console answers them: a turn within the sub-agents of the
        // one before it, whose stretches overlap one another.
        ran(at(7, 9, 40), at(7, 9, 50)),
        ran(at(7, 9), at(7, 9, 20), [
          { from: at(7, 9, 20), to: at(7, 10) },
          { from: at(7, 9, 30), to: at(7, 9, 45) },
        ]),
      ]),
      "week",
      now,
    );
    expect(worked.worked).toBe(60 * MINUTE);
    expect(worked.steps).toEqual([0, 0, 0, 0, 0, 0, 60 * MINUTE]);
    // Of the six days and a half that passed since the stretch began, nights and all.
    expect(worked.share).toBeCloseTo(60 / (6.5 * 24 * 60), 10);
  });

  it("gives each step its own part of work that ran over midnight, or on through hours", () => {
    const over = read([ran(at(5, 23, 30), at(6, 0, 45))]);
    expect(workedTime(over, "week", now).steps.slice(-3)).toEqual([30 * MINUTE, 45 * MINUTE, 0]);
    const long = workedTime(read([ran(at(7, 8, 30), at(7, 11, 10))]), "day", now);
    expect(long.steps.slice(-5)).toEqual([30 * MINUTE, 60 * MINUTE, 60 * MINUTE, 10 * MINUTE, 0]);
    expect(long.worked).toBe(160 * MINUTE);
  });

  it("is out of the time since the figures begin, where that is later than the stretch", () => {
    // A reader who reads from the fifth on alone, and a stretch of more turns than are read.
    const items = [ran(at(7, 6), at(7, 12)), ran(at(7, 0), at(7, 1))];
    expect(workedTime(read(items, { since: at(5, 0) }), "week", now).share).toBeCloseTo(7 / 60, 10);
    expect(workedTime(read(items, { cut: true }), "week", now).share).toBeCloseTo(7 / 12, 10);
    // What ran before the figures begin, or is said to have ended after now, is not counted.
    const past = workedTime(read([ran(at(6, 23), at(7, 13))], { since: at(7, 0) }), "week", now);
    expect(past).toMatchObject({ worked: 12 * 60 * MINUTE, share: 1 });
  });

  it("counts a turn under way up to the moment it is, on the figure, its share and its own length", () => {
    // One command since the turn began at eleven, of which nothing was heard.
    const under = turn({ begun: at(7, 11), how: "under_way" });
    const before = ran(at(7, 9), at(7, 10));
    const noon = now.getTime();
    expect(turnUntil(under, noon)).toBe(noon);
    expect(workedTime(read([under, before]), "week", now, noon)).toMatchObject({
      worked: 120 * MINUTE,
      share: 120 / (6.5 * 24 * 60),
    });
    // The page stays open ten minutes more, and the stretch it is a share of grows with it.
    const later = workedTime(read([under, before]), "week", now, noon + 10 * MINUTE);
    expect(later.worked).toBe(130 * MINUTE);
    expect(later.share).toBeCloseTo(130 / (6.5 * 24 * 60 + 10), 10);
    // Where it is not known to go on, with the last that was heard.
    expect(turnUntil(under, undefined)).toBe(Date.parse(under.last));
    expect(workedTime(read([under, before]), "week", now).worked).toBe(60 * MINUTE);
    // A turn that is over ends when it did, and a moment before the last that was heard cuts none.
    expect(turnUntil(before, noon)).toBe(Date.parse(before.last));
    expect(turnUntil({ how: "under_way", last: at(7, 12, 1) }, noon)).toBe(noon + MINUTE);
  });

  it("counts sub-agents that go on past the last turn up to the moment it is", () => {
    const noon = now.getTime();
    const goes = ran(at(7, 9), at(7, 10), [{ from: at(7, 10), to: at(7, 10, 5) }]);
    expect(workedTime(read([goes]), "week", now, noon).worked).toBe(180 * MINUTE);
    // Nothing was heard of them yet.
    const silent = [ran(at(7, 11), at(7, 11, 30)), goes];
    expect(workedTime(read(silent), "week", now, noon).worked).toBe((65 + 60) * MINUTE);
    // Of the last turn alone: those of the one before it ended with what was heard.
    expect(workedTime(read(silent), "week", now).worked).toBe((65 + 30) * MINUTE);
  });

  it("knows what goes on by the turn that was read, and by nothing that began after it", () => {
    const since = at(7, 11);
    const under = turn({ begun: since, how: "under_way" });
    const works = { at: "turn", since, by: "board", subagents: 0, quiet: undefined } as const;
    expect(newestGoesOn([under], now, works)).toBe(true);
    // Another turn by now, a turn that is over, and one of an account not shown at work.
    expect(newestGoesOn([under], now, { ...works, since: at(7, 12, 5) })).toBe(false);
    expect(newestGoesOn([ran(at(7, 9), at(7, 10)), under], now, works)).toBe(false);
    expect(newestGoesOn([under], now, undefined)).toBe(false);
    expect(newestGoesOn([], now, works)).toBe(false);
    const past = { at: "subagents", since, subagents: 2, quiet: undefined } as const;
    const over = ran(at(7, 9), at(7, 10));
    expect(newestGoesOn([over], now, { ...past, turnEnded: at(7, 10) })).toBe(true);
    // Of a turn that began and ended since the turns were read, or none that is known.
    expect(newestGoesOn([over], now, { ...past, turnEnded: at(7, 12, 5) })).toBe(false);
    expect(newestGoesOn([over], now, { ...past, turnEnded: undefined })).toBe(false);
    expect(newestGoesOn([under], now, { ...past, turnEnded: at(7, 10) })).toBe(false);
  });

  it("is not known of a turn whose end nobody heard, nor is what its step came to (ADR-0391)", () => {
    const lost = (begun: string) =>
      turn({ begun, last: at(7, 11), how: "ended", unknown: ["end"] });
    const none = workedTime(read([lost(at(7, 10)), lost(at(5, 10))]), "week", now);
    expect(none).toMatchObject({ worked: undefined, share: undefined });
    expect(none.steps).toEqual([0, 0, 0, 0, undefined, 0, undefined]);
    // Beside one that was heard the sum is of that one, and the step of the other alone is not known.
    const some = workedTime(read([ran(at(7, 9), at(7, 9, 30)), lost(at(5, 10))]), "week", now);
    expect(some.worked).toBe(30 * MINUTE);
    expect(some.steps).toEqual([0, 0, 0, 0, undefined, 0, 30 * MINUTE]);
    // What its sub-agents did after it was heard of, and is time.
    const after = { ...lost(at(7, 10)), subagentsAfter: [{ from: at(7, 10), to: at(7, 10, 5) }] };
    expect(workedTime(read([after]), "week", now).worked).toBe(5 * MINUTE);
  });

  it("is none of a stretch in which nothing ran", () => {
    expect(workedTime(read([]), "week", now)).toEqual({
      worked: 0,
      share: 0,
      steps: [0, 0, 0, 0, 0, 0, 0],
    });
    // A turn of one event has no length, and one whose moments are out of order none either.
    const none = read([turn(), ran(at(7, 9), at(7, 8))]);
    expect(workedTime(none, "week", now).worked).toBe(0);
  });
});

describe("what began a stretch's turns, as one bar", () => {
  const wakers = (...names: readonly TurnWaker[]) =>
    turnFigures(
      names.flatMap((waker, index) =>
        Array.from({ length: names.length - index }, () => {
          const is = waker === "agent" || waker === "own" ? waker : undefined;
          const one = signal(is === undefined ? waker : "person");
          return turn({
            woke:
              waker === "itself"
                ? []
                : [is === undefined ? one : { ...one, sender: { is, name: "@nova" } }],
          });
        }),
      ),
      "week",
      new Date(2026, 11, 7, 18),
    ).wakers;
  const parts = (...names: readonly TurnWaker[]) =>
    wakerShares(wakers(...names)).map((one) => [one.waker, one.turns]);

  it("has a part for each, the most first, as long as a bar tells them apart", () => {
    expect(parts("board", "agent", "own", "person", "itself", "other")).toEqual([
      ["board", 6],
      ["agent", 5],
      ["own", 4],
      ["person", 3],
      ["itself", 2],
      ["other", 1],
    ]);
  });

  it("folds the rest into one past that, with what is of no source the page knows", () => {
    expect(
      parts("board", "other", "agent", "own", "person", "itself", "messenger", "runner"),
    ).toEqual([
      ["board", 8],
      ["agent", 6],
      ["own", 5],
      ["person", 4],
      ["itself", 3],
      ["other", 10],
    ]);
  });
});

describe("the products an account finished a turn with", () => {
  const idOf = (n: number): string => `session-${n}`;
  const session = (n: number, driver: string) => ({
    id: idOf(n),
    product: { driver, name: driver, version: null, tried: true },
  });
  const on = (n: number, how: RestAgentTurn["how"]) => ({ session: idOf(n), how });

  it("are known from any session, whatever the newest one does", () => {
    const sessions = [session(3, "codex-cloud"), session(2, "codex-cloud"), session(1, "codex")];
    // The newest just began, or met a usage limit.
    for (const how of ["under_way", "failed", "ended"] as const) {
      expect([...finishedWith(sessions, [on(3, how), on(2, "completed")])]).toEqual([
        "codex-cloud",
      ]);
    }
    expect([...finishedWith(sessions, [on(3, "under_way"), on(1, "completed")])]).toEqual([
      "codex",
    ]);
    expect(finishedWith(sessions, [on(3, "under_way"), on(9, "completed")]).size).toBe(0);
  });
});

describe("the figures of a stretch", () => {
  const now = new Date(2026, 11, 7, 18);
  const turns = [
    turn({
      begun: at(7, 16),
      woke: [signal("board")],
      tools: 4,
      read: 1_200,
      cached: 900,
      written: 60,
    }),
    turn({ begun: at(7, 9), woke: [signal("messenger")], tools: 0, subagentTools: 0 }),
    // Counted by a runner that says what was read alone, as one before this line does.
    turn({ begun: at(6, 23, 30), woke: [signal("board")], tools: 0, subagentTools: 3, read: 800 }),
    turn({ begun: at(3, 10), tools: 0 }),
  ];

  it("counts the turns, those that called no tool, and the tokens of those the product counted", () => {
    const figures = turnFigures(turns, "week", now);
    expect(figures).toMatchObject({
      turns: 4,
      idle: 2,
      tools: 4,
      subagentTools: 3,
      counted: 2,
      read: 2_000,
      // What was written and what came from the cache, over the turns that said so alone.
      written: 60,
      cachedShare: 0.75,
    });
    expect(calledNoTool(turns[2] as RestAgentTurn)).toBe(false);
  });

  it("says nothing written and no share from the cache where no turn said them, and holds the cache to what was read", () => {
    const silent = turnFigures([turns[2] as RestAgentTurn], "week", now);
    expect(silent).toMatchObject({ read: 800, written: undefined, cachedShare: undefined });
    const none = turnFigures([turn({ read: 0, cached: 0, written: 0 })], "week", now);
    expect(none).toMatchObject({ read: 0, written: 0, cachedShare: undefined });
    const over = turnFigures([turn({ read: 10, cached: 5_000, written: 1 })], "week", now);
    expect(over.cachedShare).toBe(1);
  });

  // A stretch a runner was updated in: two turns of one that says what was read alone, then
  // one of a runner that says all four counts.
  const mixed = [
    turn({ begun: at(7, 16), read: 500_000, cached: 450_000, written: 1_200, context: 90_000 }),
    turn({ begun: at(7, 9), read: 600_000 }),
    turn({ begun: at(6, 9), read: 400_000 }),
  ];

  it("says of how many counted turns what was written and what came from the cache are", () => {
    const figures = turnFigures(mixed, "week", now);
    expect(figures).toMatchObject({
      turns: 3,
      counted: 3,
      read: 1_500_000,
      written: 1_200,
      cachedShare: 0.9,
      saidWritten: 1,
      saidCached: 1,
    });
    // Every turn was counted, and two of the three said neither: the two figures are of one.
    expect(partlySaid(figures)).toBe(true);
    // With a turn the product did not count, the same of the three it counted.
    const withUncounted = turnFigures([...mixed, turn({ begun: at(5, 9) })], "week", now);
    expect(withUncounted).toMatchObject({ turns: 4, counted: 3, saidWritten: 1, saidCached: 1 });
    expect(partlySaid(withUncounted)).toBe(true);
    // A day's sums say the same of the day.
    expect(turnDays(mixed).map((day) => [day.counted, day.saidWritten, day.saidCached])).toEqual([
      [2, 1, 1],
      [1, 0, 0],
    ]);
  });

  it("leaves what is not known of a turn out of every sum, and says of how many each is (ADR-0391)", () => {
    // One of a product that tells no tool calls; one whose own are known and its sub-agents'
    // not; one that called none; and one nobody heard end.
    const some = [
      turn({ begun: at(7, 16), tools: 0, unknown: ["tools", "subagentTools"], read: 100 }),
      turn({ begun: at(7, 12), tools: 3, unknown: ["subagentTools"] }),
      turn({ begun: at(7, 9), tools: 0 }),
      turn({
        begun: at(6, 9),
        tools: 0,
        how: "ended",
        unknown: ["tools", "subagentTools", "end", "a word of a later console"],
      }),
    ];
    expect(some.map(calledNoTool)).toEqual([undefined, false, true, undefined]);
    const figures = turnFigures(some, "week", now);
    expect(figures).toMatchObject({
      turns: 4,
      idle: 1,
      toolsKnown: 2,
      callsNotKnown: 3,
      tools: 3,
      subagentTools: 0,
      unheard: 1,
      counted: 1,
      read: 100,
    });
    expect(figures.steps.map((step) => [step.turns, step.idle, step.toolsKnown]).slice(-2)).toEqual(
      [
        [1, 0, 0],
        [3, 1, 2],
      ],
    );
    // Of turns that are all of a product that tells none, there is no sum, and no nought.
    const none = turnFigures([some[0] as RestAgentTurn], "week", now);
    expect(none).toMatchObject({ toolsKnown: 0, tools: undefined, subagentTools: undefined });
    // Of no turn at all there is one: nought, and nothing that is not known.
    expect(turnFigures([], "week", now)).toMatchObject({
      tools: 0,
      subagentTools: 0,
      toolsKnown: 0,
      callsNotKnown: 0,
      unheard: 0,
    });
  });

  it("says no figure is of fewer turns where every counted turn said it, or none did", () => {
    const [whole, older] = mixed as [RestAgentTurn, RestAgentTurn, RestAgentTurn];
    expect(partlySaid(turnFigures([whole, { ...whole, n: whole.n + 100 }], "week", now))).toBe(
      false,
    );
    // No figure of what was written or cached is shown where no turn said them.
    const silent = turnFigures([older], "week", now);
    expect(silent).toMatchObject({ counted: 1, saidWritten: 0, saidCached: 0 });
    expect(partlySaid(silent)).toBe(false);
    // One of the two alone: a turn that says what it wrote and nothing of its cache.
    const half = turnFigures([whole, { ...older, written: 10 }], "week", now);
    expect(half).toMatchObject({ counted: 2, saidWritten: 2, saidCached: 1 });
    expect(partlySaid(half)).toBe(true);
  });

  it("puts each turn in the step it began in, and says no tokens where none were counted", () => {
    const figures = turnFigures(turns, "week", now);
    expect(figures.steps.map((step) => step.turns)).toEqual([0, 0, 1, 0, 0, 1, 2]);
    expect(figures.steps.map((step) => step.idle)).toEqual([0, 0, 1, 0, 0, 0, 1]);
    expect(figures.steps.map((step) => step.read)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      800,
      1_200,
    ]);
    const hours = turnFigures(turns, "day", now);
    expect(hours.steps.filter((step) => step.turns > 0).map((step) => step.key)).toEqual([
      "2026-12-06T23",
      "2026-12-07T09",
      "2026-12-07T16",
    ]);
  });

  it("says what began them, the most first, and what the turns each began came to", () => {
    expect(
      turnFigures(turns, "week", now).wakers.map((one) => [
        one.waker,
        one.turns,
        one.idle,
        one.read,
      ]),
    ).toEqual([
      ["board", 2, 0, 2_000],
      ["messenger", 1, 1, undefined],
      ["itself", 1, 1, undefined],
    ]);
  });

  it("groups the turns by the day they began on, the newest first, each with its sums", () => {
    const days = turnDays(turns);
    expect(days.map((day) => [day.day, day.items.length, day.idle, day.read])).toEqual([
      ["2026-12-07", 2, 1, 1_200],
      ["2026-12-06", 1, 0, 800],
      ["2026-12-03", 1, 1, undefined],
    ]);
  });
});

describe("how large a conversation is now", () => {
  const conversation = (last: RestAgentConversation["last"]): RestAgentConversation => ({
    since: at(7, 12),
    from: "begun",
    sessions: 1,
    last,
  });

  it("is the context the console answers of its last counted turn, whatever the two clocks say", () => {
    // The turn's moment is its runner's and the conversation's the console's: a runner whose
    // clock is ten minutes behind ends a turn of this conversation "before" it began.
    expect(contextOf(conversation({ at: at(7, 11, 55), read: 9_000, context: 4_000 }))).toBe(4_000);
    expect(contextOf(conversation({ at: at(7, 12, 5), read: 9_000, context: 4_000 }))).toBe(4_000);
  });

  it("is nothing where the console answers none: no turn counted, or the last one of a conversation before", () => {
    // A runner ten minutes ahead ended the last turn of the conversation before "after" this
    // one began: the console answers no context for it, and its moment decides nothing.
    expect(contextOf(conversation({ at: at(7, 12, 5), read: 9_000, context: null }))).toBe(
      undefined,
    );
    expect(contextOf(conversation(null))).toBe(undefined);
    expect(contextOf(null)).toBe(undefined);
  });
});

describe("reading a stretch's turns", () => {
  const conversation: RestAgentConversation = {
    since: at(1, 0),
    from: "compacted",
    sessions: 2,
    last: null,
  };
  const pageOf = (
    items: readonly RestAgentTurn[],
    more: boolean,
    sessions = conversation.sessions,
  ): RestAgentTurns => ({
    items: [...items],
    more,
    since: at(1, 0),
    conversation: { ...conversation, sessions },
  });

  it("reads page after page from where the one before ended, and keeps the conversation of the first", async () => {
    const newest = turn({ received: at(7, 10) });
    const older = turn({ received: at(5, 10) });
    const oldest = turn({ received: at(2, 10) });
    const asked: { since: string; before: string | undefined; limit: number }[] = [];
    const pages = [pageOf([newest, older], true), pageOf([oldest], false, 9)];
    const read = await readTurnsSince(
      async (query) => {
        asked.push({ ...query });
        return pages[asked.length - 1] as RestAgentTurns;
      },
      at(1, 0),
      2,
    );
    expect(asked).toEqual([
      { since: at(1, 0), before: undefined, limit: 2 },
      { since: at(1, 0), before: at(5, 10), limit: 2 },
    ]);
    expect(read.items).toEqual([newest, older, oldest]);
    expect(read.cut).toBe(false);
    expect(read.conversation?.sessions).toBe(2);
  });

  it("stops at its bound and says the figures are of the latest", async () => {
    let reads = 0;
    const read = await readTurnsSince(
      async (query) => {
        reads += 1;
        return pageOf(
          Array.from({ length: query.limit }, () => turn({ received: at(7 - reads, 10) })),
          true,
        );
      },
      at(1, 0),
      2,
      5,
    );
    expect(reads).toBe(3);
    expect(read.items).toHaveLength(5);
    expect(read.cut).toBe(true);
  });

  it("answers where the console read from, which is later where its reader reads less far back", async () => {
    const read = await readTurnsSince(
      async () => ({ ...pageOf([], false), since: at(3, 0) }),
      at(1, 0),
      200,
    );
    expect(read).toEqual({ items: [], since: at(3, 0), conversation, cut: false });
  });
});
