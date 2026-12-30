import type { TranscriptKind } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import { readTurns, type TurnEvent, type TurnSession } from "./transcript-turns.js";

// The turns of an agent account, read off its transcript without its content (ADR-0233,
// ADR-0265): kinds, facts and moments in, turns out.

const T0 = Date.parse("2031-03-02T09:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000);

/** An event of the session's own, a minute after the one before. */
function events(...said: (readonly [TranscriptKind, Partial<TurnEvent>?])[]): TurnEvent[] {
  return said.map(([kind, more], index) => ({
    n: index + 1,
    kind,
    at: at(index),
    receivedAt: at(index),
    parent: undefined,
    call: undefined,
    answers: undefined,
    starts: false,
    background: false,
    over: false,
    cut: undefined,
    again: false,
    unread: false,
    completed: false,
    unheard: false,
    read: undefined,
    cached: undefined,
    written: undefined,
    context: undefined,
    signal:
      kind === "wake" || kind === "person"
        ? { number: index + 1, source: "board", kind: "tell", key: `ACME-${index + 1}` }
        : undefined,
    runner: undefined,
    ...more,
  }));
}
const session = (id: string, more: Partial<TurnSession> = {}): TurnSession => ({
  id,
  ended: false,
  ...more,
});
const done = (
  read?: number,
  context?: number,
  more: Pick<Partial<TurnEvent>, "cached" | "written"> = {},
): readonly [TranscriptKind, Partial<TurnEvent>] => [
  "status",
  { completed: true, read, context, ...more },
];

describe("an account's turns", () => {
  it("reads a turn from what it was handed to the status that says it completed, with what it cost", () => {
    const turns = readTurns([
      {
        session: session("s1"),
        events: events(
          ["status"],
          ["wake"],
          ["thinking"],
          ["tool_call", { call: "c1" }],
          ["tool_result"],
          ["tool_call", { call: "c2" }],
          ["tool_call", { parent: "c2", call: "c3" }],
          ["tool_result", { parent: "c2" }],
          ["tool_result"],
          ["assistant"],
          done(86_098, 43_093, { cached: 63_140, written: 53 }),
          ["wake", { unread: true }],
        ),
      },
    ]);
    expect(turns).toEqual([
      {
        session: "s1",
        n: 2,
        begun: at(1),
        last: at(10),
        received: at(1),
        how: "completed",
        woke: [{ number: 2, source: "board", kind: "tell", key: "ACME-2" }],
        tools: 2,
        subagentTools: 1,
        known: { tools: true, subagentTools: true },
        read: 86_098,
        cached: 63_140,
        written: 53,
        context: 43_093,
        subagentsAfter: [],
      },
    ]);
  });

  describe("of a product that works where its runner does not see it (ADR-0391)", () => {
    /** Two turns that completed and one under way, and what is known of the calls of each. */
    const knownOf = (toolCalls: TurnSession["toolCalls"], calls = false) =>
      readTurns([
        {
          session: session("s1", { toolCalls }),
          events: events(
            ["wake"],
            ...(calls
              ? ([
                  ["tool_call", { call: "c1" }],
                  ["tool_call", { call: "c2" }],
                ] as const)
              : []),
            done(),
            ["person"],
            ...(calls ? ([["tool_call", { call: "c3", starts: true }]] as const) : []),
            done(),
            ["wake"],
          ),
        },
      ]).map((turn) => [turn.tools, turn.known.tools, turn.known.subagentTools]);

    it("knows no call of a product that tells none, and never as none called", () => {
      expect(knownOf("unsaid")).toEqual([
        [0, false, false],
        [0, false, false],
        [0, false, false],
      ]);
      // One that says each call as it comes says it of every turn.
      expect(knownOf(undefined)).toEqual([
        [0, true, true],
        [0, true, true],
        [0, true, true],
      ]);
    });

    it("knows the calls of a session that reports them from the end of a turn on, and a sub-agent's where it started none", () => {
      expect(knownOf("reported", true)).toEqual([
        [2, true, true],
        [1, true, false],
        // Under way, with nothing reported: what it called is not known yet.
        [0, false, false],
      ]);
      expect(knownOf("reported")[0]).toEqual([0, true, true]);
    });

    it("ends a turn nobody heard end where it was last heard of, and begins the next with what came after", () => {
      const turns = readTurns([
        {
          session: session("s1", { ended: true }),
          events: events(
            ["wake"],
            ["status"],
            // Written once its runner had waited for hours, which are none of the turn's.
            ["status", { unheard: true, at: at(400), receivedAt: at(400) }],
            ["status"],
            ["person", { at: at(410), receivedAt: at(410) }],
            ["assistant", { at: at(411) }],
            done(),
          ),
        },
      ]);
      expect(
        turns.map((turn) => [
          turn.how,
          turn.begun.getTime(),
          turn.last.getTime(),
          turn.known.tools,
        ]),
      ).toEqual([
        ["unheard", at(0).getTime(), at(1).getTime(), false],
        ["completed", at(410).getTime(), at(6).getTime(), true],
      ]);
    });

    it("knows no end of a turn that goes on at its product's past its session or its runner", () => {
      const of = (more: Partial<TurnSession>, ...last: Parameters<typeof events>) =>
        readTurns([
          { session: session("s1", { ended: true, ...more }), events: events(...last) },
        ]).map((turn) => [turn.how, turn.last.getTime(), turn.known.tools]);
      const under = [["wake"], ["assistant"]] as const;
      const cut = ["status", { cut: { at: at(300) }, at: at(400) }] as const;
      expect(of({}, ...under)).toEqual([["ended", at(1).getTime(), true]]);
      expect(of({ away: true }, ...under)).toEqual([["unheard", at(1).getTime(), false]]);
      // Its runner was cut hours later: that is no word of when the turn ended.
      expect(of({}, ...under, cut)).toEqual([["ended", at(300).getTime(), true]]);
      expect(of({ away: true }, ...under, cut)).toEqual([["unheard", at(1).getTime(), false]]);
      // One that its session still waits for is under way, and one that failed is over.
      expect(of({ away: true, ended: false }, ...under)[0]?.[0]).toBe("under_way");
      expect(of({ away: true }, ...under, ["error"])[0]?.[0]).toBe("failed");
      expect(of({ away: true }, ...under, done())[0]?.[0]).toBe("completed");
    });

    it("takes a word of nobody having heard where no turn is under way for none", () => {
      const turns = readTurns([
        {
          session: session("s1"),
          events: events(["wake"], done(), ["error", { unheard: true }], ["status"]),
        },
      ]);
      expect(turns.map((turn) => [turn.n, turn.how])).toEqual([[1, "completed"]]);
    });
  });

  describe("where sub-agents went on past it (ADR-0332)", () => {
    const starts = (call: string) => ["tool_call", { call, starts: true }] as const;
    const goesOn = (answers: string) => ["tool_result", { answers, background: true }] as const;
    const over = (parent: string) => ["status", { parent, over: true }] as const;
    const stretches = (
      said: readonly (readonly [TranscriptKind, Partial<TurnEvent>?])[],
      more: { beyond?: readonly TurnEvent[]; running?: readonly string[] } = {},
    ) =>
      readTurns(
        [
          {
            session: session("s1"),
            events: events(...said),
            ...(more.beyond === undefined ? {} : { beyond: more.beyond }),
          },
        ],
        more.running === undefined ? undefined : { calls: [], running: more.running },
      ).map((turn) =>
        turn.subagentsAfter.map(({ from, to }) => [
          (from.getTime() - T0) / 60_000,
          (to.getTime() - T0) / 60_000,
        ]),
      );

    it("is one stretch from the turn's end to the last of them, however many overlap", () => {
      expect(
        stretches([
          ["wake"],
          starts("c1"),
          starts("c2"),
          goesOn("c1"),
          goesOn("c2"),
          done(),
          ["assistant", { parent: "c1" }],
          over("c1"),
          ["tool_call", { parent: "c2", call: "c3" }],
          over("c2"),
          ["wake"],
          done(),
        ]),
      ).toEqual([[[5, 9]], []]);
    });

    it("ends where the next turn begins, and goes on after that one where they do", () => {
      expect(
        stretches([["wake"], starts("c1"), goesOn("c1"), done(), ["wake"], done(), over("c1")]),
      ).toEqual([[[3, 4]], [[5, 6]]]);
    });

    it("is another where one that ended is started again, and none where nothing went on", () => {
      expect(
        stretches([
          ["wake"],
          starts("c1"),
          goesOn("c1"),
          done(),
          over("c1"),
          ["status"],
          ["assistant", { parent: "c1" }],
          over("c1"),
        ]),
      ).toEqual([
        [
          [3, 4],
          [6, 7],
        ],
      ]);
      // One the turn waited for ended with it, and so did one that never answered.
      expect(
        stretches([
          ["wake"],
          starts("c1"),
          ["tool_result", { answers: "c1" }],
          starts("c2"),
          done(),
          ["status"],
        ]),
      ).toEqual([[]]);
    });

    it("reads those at work where the read begins, and what they did past the last turn read", () => {
      const said = [["wake"], done()] as const;
      const [later] = events(["assistant", { parent: "c1" }]);
      const beyond = [{ ...(later as TurnEvent), n: 9, at: at(12) }];
      expect(stretches(said, { beyond, running: ["c1"] })).toEqual([[[1, 12]]]);
      expect(stretches(said, { beyond })).toEqual([[]]);
    });

    it("ends with the last that was heard before it was cut, and not when its runner was back to say so", () => {
      const left = [["wake"], starts("c1"), goesOn("c1"), done(), ["assistant", { parent: "c1" }]];
      // With what its runner says of the session's end behind it.
      const ends = (moment?: Date) =>
        [
          ["status", { cut: { at: moment }, at: at(605) }],
          ["status", { at: at(606) }],
        ] as const;
      expect(stretches([...(left as Parameters<typeof events>), ...ends()])).toEqual([[[3, 4]]]);
      // The same past the last turn read.
      const later = events(...(left as Parameters<typeof events>), ...ends()).slice(4);
      expect(stretches([["wake"], done()], { beyond: later, running: ["c1"] })).toEqual([[[1, 4]]]);
      // It went on in silence until its runner says that it was cut.
      const said = [...(left as Parameters<typeof events>), ...ends(at(39))] as const;
      expect(stretches(said)).toEqual([[[3, 39]]]);
    });

    it("is none of a sub-agent whose answer a failed turn did not see", () => {
      const heard = ["assistant", { parent: "c1" }] as const;
      expect(stretches([["wake"], starts("c1"), ["error"], ["wake"], done(), ["status"]])).toEqual([
        [],
        [],
      ]);
      // One in the background goes on past it, as past any other.
      expect(
        stretches([["wake"], starts("c1"), goesOn("c1"), ["error"], ["wake"], done(), heard]),
      ).toEqual([[[3, 4]], [[5, 6]]]);
    });
  });

  it("ends a turn that was cut at the last that was heard before, whenever its runner was back to say so", () => {
    // Woken at 22:00, last heard from at 22:05, and the machine back at 08:05.
    const turnOf = (...said: Parameters<typeof events>) =>
      readTurns([{ session: session("s1", { ended: true }), events: events(...said) }]).map(
        (turn) => [turn.how, (turn.last.getTime() - turn.begun.getTime()) / 60_000],
      );
    const cut = ["status", { cut: { at: undefined }, at: at(605) }] as const;
    const heard = ["tool_call", { call: "c1", at: at(5) }] as const;
    expect(turnOf(["wake"], heard, cut)).toEqual([["ended", 5]]);
    // At the moment its runner says, held between the last that was heard and the line itself.
    const cutAt = (moment: number) =>
      turnOf(["wake"], heard, ["status", { cut: { at: at(moment) }, at: at(605) }]);
    expect([cutAt(39), cutAt(2), cutAt(900)]).toEqual([
      [["ended", 39]],
      [["ended", 5]],
      [["ended", 605]],
    ]);
    // Its product gone while the runner lived, which says that first.
    const cutLater = ["status", { cut: { at: at(39) }, at: at(605) }] as const;
    for (const said of [cut, cutLater]) {
      expect(turnOf(["wake"], ["assistant"], ["error"], said)).toEqual([["failed", 2]]);
    }
    // With no turn under way it begins none, and ends none.
    expect(turnOf(["wake"], done(), cut)).toEqual([["completed", 1]]);
  });

  it("ends a turn an error ended with the last that was heard of it, and not with its session hours after", () => {
    const lengths = (...said: Parameters<typeof events>) =>
      readTurns([{ session: session("s1", { ended: true }), events: events(...said) }]).map(
        (turn) => [turn.how, (turn.last.getTime() - turn.begun.getTime()) / 60_000],
      );
    const over = ["status", { at: at(200) }] as const;
    expect(lengths(["wake"], ["error"], over)).toEqual([["failed", 1]]);
    // The product goes on after an error of its own, and one that did not fail ends with its session.
    expect(lengths(["wake"], ["error"], ["assistant"], over)).toEqual([["failed", 2]]);
    expect(lengths(["wake"], ["assistant"], over)).toEqual([["ended", 200]]);
    const back = ["status", { runner: "back", at: at(200) }] as const;
    expect(lengths(["wake"], ["error"], back, done())[0]).toEqual(["failed", 1]);
  });

  it("reads a turn's counts as data: none where nothing read was counted, and no more from the cache than was read", () => {
    const turns = readTurns([
      {
        session: session("s1"),
        events: events(
          ["wake"],
          // What it wrote, said without what it read: no count of the product's.
          done(undefined, 40, { cached: 7, written: 9 }),
          ["wake"],
          // More from the cache than was read at all: held to what was read.
          done(100, 90, { cached: 5_000, written: 3 }),
          ["wake"],
          // A runner that says what was read alone, as one before this line does.
          done(12),
        ),
      },
    ]);
    expect(
      turns.map(({ read, cached, written, context }) => ({ read, cached, written, context })),
    ).toEqual([
      { read: undefined, cached: undefined, written: undefined, context: undefined },
      { read: 100, cached: 100, written: 3, context: 90 },
      { read: 12, cached: undefined, written: undefined, context: undefined },
    ]);
  });

  it("begins a turn the product began by itself, takes what it was handed meanwhile into it, and counts a sub-agent's calls to the turn that started it", () => {
    const turns = readTurns([
      {
        session: session("s1"),
        events: events(
          ["person"],
          ["tool_call", { call: "bg" }],
          ["tool_result"],
          done(),
          ["tool_call", { parent: "bg" }],
          ["tool_call", { parent: "bg" }],
          ["assistant"],
          ["wake"],
          ["assistant"],
          done(12),
        ),
      },
    ]);
    expect(
      turns.map((turn) => ({
        n: turn.n,
        woke: turn.woke.map((signal) => signal.number),
        tools: turn.tools,
        sub: turn.subagentTools,
        how: turn.how,
        read: turn.read,
      })),
    ).toEqual([
      { n: 1, woke: [1], tools: 1, sub: 2, how: "completed", read: undefined },
      { n: 7, woke: [8], tools: 0, sub: 0, how: "completed", read: 12 },
    ]);
  });

  it("begins a turn its runner began with a word of its own, names that word among what woke it, and ends a failed turn there (ADR-0237)", () => {
    const turns = readTurns([
      {
        session: session("s1"),
        events: events(
          ["status", { runner: "product" }],
          ["assistant"],
          ["tool_call", { call: "c1" }],
          ["tool_result"],
          done(9_000),
          ["status", { runner: "back" }],
          ["wake"],
          ["assistant"],
          ["error"],
          ["status", { runner: "newer" }],
          ["assistant"],
          done(),
        ),
      },
    ]);
    expect(turns.map((turn) => ({ n: turn.n, how: turn.how, woke: turn.woke }))).toEqual([
      {
        n: 1,
        how: "completed",
        woke: [{ number: undefined, source: "runner", kind: "product", key: undefined }],
      },
      {
        n: 6,
        how: "failed",
        woke: [
          { number: undefined, source: "runner", kind: "back", key: undefined },
          { number: 7, source: "board", kind: "tell", key: "ACME-7" },
        ],
      },
      {
        n: 10,
        how: "completed",
        woke: [{ number: undefined, source: "runner", kind: "newer", key: undefined }],
      },
    ]);
    // A status of the runner's that says nothing of the kind begins nothing.
    const plain = readTurns([
      { session: session("s1"), events: events(["status"], ["wake"], ["assistant"], done()) },
    ]).map((turn) => turn.n);
    expect(plain).toEqual([2]);
  });

  it("ends a turn on the product's error where no completion follows, and says how a turn left open stands", () => {
    const failed = readTurns([
      {
        session: session("s1", { ended: true }),
        events: events(
          ["wake"],
          ["assistant"],
          ["error"],
          done(),
          ["wake"],
          ["error"],
          ["wake"],
          ["assistant"],
        ),
      },
    ]).map((turn) => [turn.n, turn.how]);
    expect(failed).toEqual([
      [1, "completed"],
      [5, "failed"],
      [7, "ended"],
    ]);
    const open = readTurns([
      { session: session("s1"), events: events(["wake"], ["tool_call"]) },
    ]).map((turn) => turn.how);
    expect(open).toEqual(["under_way"]);
    const cut = readTurns([{ session: session("s1"), events: events(["wake"], ["error"]) }]).map(
      (turn) => turn.how,
    );
    expect(cut).toEqual(["failed"]);
    // A request the product makes again ends none: what it is handed then joins the turn.
    const again = readTurns([
      {
        session: session("s1"),
        events: events(["wake"], ["error", { again: true }], ["wake"], done()),
      },
    ]).map((turn) => [turn.how, turn.woke.length]);
    expect(again).toEqual([["completed", 2]]);
  });

  it("reads from a turn's boundary inside a session as the whole read does, and past the last turn only what a sub-agent called", () => {
    const all = events(
      ["wake"],
      ["tool_call", { call: "c1" }],
      // A sub-agent at work in the background of the first turn after it completed.
      ["tool_call", { parent: "c1", call: "c2" }],
      done(10),
      ["wake"],
      ["tool_call", { parent: "c1", call: "c3" }],
      ["tool_call", { parent: "c3" }],
      ["tool_call", { call: "c4" }],
      done(20, 9),
      ["wake"],
      ["tool_call", { parent: "c4" }],
      ["tool_call", { parent: "c1" }],
      ["assistant"],
    );
    const whole = readTurns([{ session: session("s1"), events: all }]);
    // From after the first turn's end, with the calls above it that a call below names.
    const midway = readTurns([{ session: session("s1"), events: all.slice(4) }], {
      calls: ["c1"],
      running: [],
    });
    expect(midway).toEqual(whole.slice(1));
    // To the second turn's end, the rest read for a sub-agent's calls alone: those in the
    // background of the turns read count to them, and the turn they were made in is none.
    const upTo = readTurns([
      { session: session("s1"), events: all.slice(0, 9), after: all.slice(9) },
    ]);
    expect(upTo).toEqual(whole.slice(0, 2));
    expect(whole.map((turn) => [turn.tools, turn.subagentTools])).toEqual([
      [1, 4],
      [1, 1],
      [0, 0],
    ]);
  });
});
