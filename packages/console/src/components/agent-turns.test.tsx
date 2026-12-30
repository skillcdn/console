import { describe, expect, it } from "vitest";
import type { ShownWork } from "../agent-state.js";
import type { TurnsRead } from "../agent-turns.js";
import { KOREAN, LanguageContext } from "../i18n/index.js";
import type { RestAgentTurn } from "../schemas.js";
import { count, drawn, nothing } from "../testing/drawing.js";
import { AgentTurnsView, TurnPeriodPicker, turnPeriodsFor } from "./agent-turns.js";

const at = (day: number, hour: number, minute = 0): string =>
  new Date(2026, 11, day, hour, minute).toISOString();

const now = new Date(2026, 11, 7, 18);
const asked = new Date(2026, 11, 1).toISOString();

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

const read = (overrides: Partial<TurnsRead> = {}): TurnsRead => ({
  items: [
    turn({
      begun: at(7, 16, 5),
      last: at(7, 16, 7),
      woke: [{ number: 12, source: "board", kind: "wake", key: "web#4", waited: false }],
      tools: 6,
      subagentTools: 2,
      read: 1_250_000,
      cached: 1_200_000,
      written: 4_200,
      context: 310_000,
      how: "under_way",
    }),
    // Counted by a runner that says what was read alone, as one before this line does.
    turn({
      begun: at(7, 9),
      woke: [{ number: 11, source: "messenger", kind: "wake", key: null, waited: false }],
      tools: 0,
      read: 90_000,
      context: 88_000,
    }),
    turn({ begun: at(5, 11), tools: 0, how: "failed" }),
  ],
  since: asked,
  conversation: {
    since: at(5, 10),
    from: "compacted",
    sessions: 2,
    last: { at: at(7, 16, 7), read: 1_250_000, context: 310_000 },
  },
  cut: false,
  ...overrides,
});

const html = (props: {
  read: TurnsRead;
  korean?: boolean;
  period?: "day" | "week";
  usageShown?: boolean;
  work?: ShownWork;
  at?: number;
}) => {
  const view = (
    <AgentTurnsView
      read={props.read}
      period={props.period ?? "week"}
      now={now}
      asked={asked}
      usageShown={props.usageShown}
      work={props.work}
      at={props.at}
    />
  );
  return drawn(
    props.korean === true ? (
      <LanguageContext.Provider value={KOREAN}>{view}</LanguageContext.Provider>
    ) : (
      view
    ),
  );
};

describe("an account's turns on its page", () => {
  it("names the other agent account whose word began a turn, and says that a wake was its own", () => {
    const from = (is: string, name: string) => ({
      number: 12,
      source: "person",
      kind: "tell",
      key: null,
      waited: false,
      sender: { is, name },
    });
    const items = [
      turn({ begun: at(7, 16), woke: [from("agent", "@nova")] }),
      turn({ begun: at(7, 15), woke: [from("own", "@mira")] }),
      turn({ begun: at(7, 14), woke: [from("person", "kim")] }),
    ];
    const page = html({ read: read({ items }) });
    expect(page).toContain('<span class="sc-fine">Another agent @nova</span>');
    expect(page).toContain('<span class="sc-fine">Its own wake</span>');
    // A person is told of by kind alone, as before.
    expect(page).toContain('<span class="sc-fine">A person</span>');
    expect(html({ read: read({ items }), korean: true })).toContain("@nova");
  });

  it("leads with the figures: the turns, those calling no tool, the tokens they read and wrote and the context now (ADR-0265)", () => {
    const page = html({ read: read() });
    expect(page).toContain('<dl class="sc-stats"');
    expect(page).toMatch(/Turns<\/dt><dd class="sc-stat-value">3</);
    expect(page).toContain('No tool called</dt><dd class="sc-stat-value">2 · 67%');
    expect(page).toContain('Input tokens</dt><dd class="sc-stat-value">1.34M');
    // Of what the turn that said so read: the turn of a runner before says nothing of it.
    expect(page).toContain('Cached input</dt><dd class="sc-stat-value">96%');
    expect(page).toContain('Output tokens</dt><dd class="sc-stat-value">4,200');
    expect(page).toContain('Context now</dt><dd class="sc-stat-value">310K');
    // Two of the three turns were counted: the tokens say so.
    expect(page).toContain("Tokens are summed over the 2 of 3 turns whose count was recorded.");
    // And one of those two said what it wrote and read from the cache: the two figures say so.
    expect(page).toContain(
      "Output tokens were recorded for 1 and cached input for 1 of the 2 turns whose count was recorded.",
    );
    // Nothing on the page is said in bytes.
    expect(page).not.toMatch(/\d\s?(KB|MB|B)\b|bytes|[Cc]onversation size/);
  });

  it("says second how long the account was at work, and of how much of the period (ADR-0332)", () => {
    // Two minutes of a week.
    const short = html({ read: read() });
    expect(short).toMatch(/Turns<\/dt>.*?At work · under 1%<\/dt><dd class="sc-stat-value">2 min</);
    // A turn of two hours whose sub-agents went on for six more, with another turn within them.
    const long = read({
      items: [
        turn({ begun: at(7, 12), last: at(7, 13) }),
        turn({
          begun: at(7, 8),
          last: at(7, 10),
          subagentsAfter: [{ from: at(7, 10), to: at(7, 16) }],
        }),
      ],
    });
    expect(html({ read: long, period: "day" })).toMatch(
      /At work · 35%<\/dt><dd class="sc-stat-value">8 h</,
    );
    const korean = html({ read: long, korean: true, usageShown: true });
    expect(korean).toMatch(/작업 시간 · 5%<\/dt><dd class="sc-stat-value">8시간</);
    expect(korean).toContain(
      "작업 시간은 턴이나 서브 에이전트가 움직인 시간이고, 비율은 고른 기간에서 차지하는 몫입니다. 위의 사용량(구독 한도)과는 다른 값입니다.",
    );
    // Of an account whose product says no allowance the page shows none to tell it apart from.
    expect(short).toContain("with its share of the period.</p>");
    expect(short).not.toContain("usage above");
    // With nothing at work there is nothing to say of it.
    expect(html({ read: read({ items: [] }), usageShown: true })).not.toContain("subscription");
  });

  it("counts a turn under way as the head of the page does: up to now, on the figure and on its row (ADR-0332)", () => {
    // Forty minutes in one command, of which the record says nothing yet.
    const since = at(7, 17, 20);
    const items = [turn({ begun: since, how: "under_way" })];
    const work = { at: "turn", since, by: "board", subagents: 0, quiet: undefined } as const;
    const seen = html({ read: read({ items }), period: "day", work, at: now.getTime() });
    expect(seen).toMatch(/At work · 3%<\/dt><dd class="sc-stat-value">40 min</);
    expect(count(seen, ">40:00<")).toBe(2);
    // Where the head does not say that it is at work, up to the last that was heard.
    const silent = html({ read: read({ items }), period: "day", at: now.getTime() });
    expect(silent).toMatch(/At work · 0%<\/dt><dd class="sc-stat-value">0 min</);
    expect(silent).not.toContain(">40:00<");
  });

  it("says of how many counted turns the output and the cached input are, where a runner of before counted some (ADR-0265)", () => {
    // A stretch a runner was updated in: two turns that say what was read alone, then one
    // that says all four counts.
    const mixed = [
      turn({ begun: at(7, 16), read: 500_000, cached: 450_000, written: 1_200, context: 90_000 }),
      turn({ begun: at(7, 9), read: 600_000 }),
      turn({ begun: at(6, 9), read: 400_000 }),
    ];
    const said =
      "Output tokens were recorded for 1 and cached input for 1 of the 3 turns whose count was recorded.";
    const page = html({ read: read({ items: mixed }) });
    expect(page).toContain('Input tokens</dt><dd class="sc-stat-value">1.5M');
    expect(page).toContain('Cached input</dt><dd class="sc-stat-value">90%');
    expect(page).toContain('Output tokens</dt><dd class="sc-stat-value">1,200');
    // Every turn was counted, so nothing says "of how many turns": the two figures still do.
    expect(page).not.toContain("Tokens are summed over");
    expect(page).toContain(said);
    expect(html({ read: read({ items: mixed }), korean: true })).toContain(
      "토큰 수가 기록된 턴 3개 중 출력 토큰은 1개, 캐시된 입력은 1개 턴에 기록되어 있습니다.",
    );
    // Nothing is said where none said either, whose figures are not shown.
    const silent = html({ read: read({ items: mixed.slice(1) }) });
    expect(silent).not.toContain("were recorded for");
    expect(silent).not.toContain("Output tokens");
  });

  it("says no context where the console answers none of the last counted turn: one of the conversation before, or before a compaction", () => {
    const before = read();
    const last = before.conversation?.last ?? null;
    const page = html({
      read: read({
        conversation: {
          since: at(7, 17),
          from: "compacted",
          sessions: 1,
          last: last === null ? null : { ...last, context: null },
        },
      }),
    });
    expect(page).not.toContain("Context now");
    expect(page).toContain("Last compacted");
    // It says so where the conversation is said, and says nothing of it where one was counted.
    expect(page).toContain("1 session · no token count yet");
    expect(html({ read: before })).not.toContain("no token count yet");
  });

  it("says the context the console answers, whatever the runner's clock says beside the console's", () => {
    // A turn of a conversation that began at 17:00 by the console's clock, ended at 16:07 by
    // its runner's, which is behind: the console says it is of this conversation, by where it
    // lies and not by the two clocks.
    const page = html({
      read: read({
        conversation: {
          since: at(7, 17),
          from: "begun",
          sessions: 1,
          last: read().conversation?.last ?? null,
        },
      }),
    });
    expect(page).toContain('Context now</dt><dd class="sc-stat-value">310K');
    expect(page).not.toContain("no token count yet");
  });

  it("says that no turn was counted in the chart's place, and that what was read is not known (ADR-0391)", () => {
    const page = html({
      read: read({
        items: [turn({ begun: at(7, 9) }), turn({ begun: at(6, 9), tools: 0 })],
        conversation: { since: at(5, 10), from: "begun", sessions: 1, last: null },
      }),
    });
    expect(page).toContain("No turn in this period has a token count recorded.");
    expect(page).toContain('Input tokens</dt><dd class="sc-stat-value">Not known');
    expect(page).toContain("1 session · size not known");
    for (const figure of ["Cached input", "Output tokens", "Context now"]) {
      expect(page).not.toContain(figure);
    }
    expect(page).not.toContain("sc-chart-lines");
  });

  it("says nothing of tokens not known while the one turn there is has not ended", () => {
    const page = html({
      read: read({
        items: [turn({ begun: at(7, 16), how: "under_way" })],
        conversation: { since: at(7, 16), from: "begun", sessions: 1, last: null },
      }),
    });
    expect(page).not.toContain("Not known");
    expect(page).toContain("1 session · no token count yet");
  });

  describe("of a product that tells less of its turns (ADR-0391)", () => {
    const away = { tools: 0, unknown: ["tools", "subagentTools"] };
    const items = [
      turn({ begun: at(7, 16), ...away }),
      turn({
        begun: at(7, 12),
        last: at(7, 14),
        tools: 0,
        how: "ended",
        unknown: [...away.unknown, "end"],
      }),
      turn({ begun: at(6, 9), last: at(6, 9, 3), tools: 4, unknown: ["subagentTools"] }),
    ];

    it("says which calls are not known, and counts such a turn neither as one that called a tool nor as one that did not", () => {
      const page = html({ read: read({ items }) });
      // Of the one turn that is known, none called no tool: a share of that one.
      expect(page).toContain('No tool called</dt><dd class="sc-stat-value">0 · 0%');
      expect(page).toContain("Not every tool call of 3 of 3 turns is known.");
      expect(page).toContain("2 turns, tool calls not known for 2");
      // In the chart they wear the neutral, with their name.
      expect(page).toMatch(/sc-series-rest"[^>]*><\/span><span class="sc-legend-name">Not known/);
      expect(page).toMatch(/<svg class="sc-series-rest"/);
      expect(page).not.toContain("calling no tool");
      const unknown = html({ read: read({ items: items.slice(0, 2) }) });
      expect(unknown).toContain('No tool called</dt><dd class="sc-stat-value">Not known');
    });

    it("says that a turn's end is not known, with no time for it and none in the sums", () => {
      const page = html({ read: read({ items }) });
      expect(page).toContain("end not known");
      expect(page).toContain("When 1 of 3 turns ended is not known");
      // A length, and no moment: one of twelve o'clock holds the same letters.
      expect(page).not.toMatch(/(?<!\d)2:00:00/);
      // Of turns none of which was heard to end, the time at work is not nought.
      const lost = html({ read: read({ items: items.slice(1, 2) }) });
      expect(lost).toContain('At work</dt><dd class="sc-stat-value">Not known');
      expect(lost).not.toContain("0 min");
      expect(lost).not.toMatch(/At work · /);
      const korean = html({ read: read({ items }), korean: true });
      expect(korean).toContain("끝을 알 수 없음");
      expect(korean).toContain("턴 3개 중 1개는 언제 끝났는지 알 수 없어");
      expect(korean).toContain("턴 2개, 도구 호출을 알 수 없는 턴 2개");
      expect(korean).toContain('입력 토큰</dt><dd class="sc-stat-value">알 수 없음');
    });
  });

  it("draws the turns by day, what began them, and the context turn by turn", () => {
    const page = html({ read: read() });
    expect(page).toContain("Turns by day");
    expect(page).toContain("Tool called");
    expect(page).toContain("No tool called");
    // A day's turns are one column, those that called no tool stacked on those that called one.
    expect(page).toContain('class="sc-chart-gap"');
    expect(page).toContain('class="sc-share"');
    for (const waker of ["Board", "Messenger", "By itself"]) {
      expect(page).toContain(waker);
    }
    // What each began came to: the messenger's one turn called no tool.
    expect(page).toContain("Started by");
    expect(page).toContain("Source");
    expect(page).toMatch(/<th scope="row">Messenger<\/th><td>1<\/td><td>1<\/td><td>90K<\/td>/);
    expect(page).toContain("Context over time");
    expect(page).toContain("Last compacted");
    expect(page).toContain("2 sessions");
    expect(page).toContain("sc-chart-lines");
    expect(html({ read: read(), period: "day" })).toContain("Turns by hour");
  });

  it("lists the turns under their days with the day's sums at the foot, and no content", () => {
    const page = html({ read: read() });
    expect(page).toContain("2 turns, 1 calling no tool");
    expect(page).toContain("1 turn, 1 calling no tool");
    expect(page).toContain("under way");
    expect(page).toContain("failed");
    expect(page).toContain("2:00");
    expect(page).toContain("Total");
    // A turn's tokens stand last, its context then what it read and wrote: the two a phone keeps.
    expect(page).toMatch(
      /<th scope="col">Context<\/th><th scope="col">Input<\/th><th scope="col">Output<\/th><\/tr>/,
    );
    expect(page).toMatch(/<td>310K<\/td><td>1\.25M<\/td><td>4,200<\/td><\/tr>/);
    // A turn whose runner said what it read alone: what it wrote is not known, and said so.
    expect(page).toMatch(/<td>88K<\/td><td>90K<\/td><td>Not known<\/td><\/tr>/);
    // The day's sums: what its counted turns read and wrote, and no context, which is no sum.
    expect(page).toMatch(/<td><\/td><td>1\.34M<\/td><td>4,200<\/td><\/tr><\/tfoot>/);
    // The days' tables share their columns: the first day's heads are shown, the next day's said.
    expect(page.match(/sc-figures-head-unshown/g)).toHaveLength(1);
    expect(page).toContain('<span class="sc-visually-hidden">Duration</span>');
    // The key a signal was handed by is no figure of a turn's, and the page says none.
    expect(page).not.toContain("web#4");
  });

  it("says where the reader reads less far back, and where the figures are of the latest turns", () => {
    const page = html({ read: read({ since: at(3, 0), cut: true }) });
    expect(page).toContain("What is older than a week is read by administrators.");
    expect(page).toContain("Counted from the latest 3 turns.");
  });

  it("says there was no turn, and still shows the conversation as it stands", () => {
    const page = html({ read: read({ items: [] }) });
    expect(page).toContain("No turns in this period");
    expect(page).toContain('Context now</dt><dd class="sc-stat-value">310K');
    expect(page).not.toContain("sc-chart");
  });

  it("is in Korean for a Korean reader", () => {
    const page = html({ read: read(), korean: true });
    expect(page).toContain("도구를 쓰지 않은 턴");
    expect(page).toContain("일별 턴");
    expect(page).toContain("턴 시작 계기");
    for (const figure of [
      "입력 토큰",
      "캐시된 입력",
      "출력 토큰",
      "현재 컨텍스트",
      "컨텍스트 추이",
    ]) {
      expect(page).toContain(figure);
    }
    expect(page).not.toContain("대화 크기");
    expect(page).toContain("턴 목록");
    expect(page).toContain("턴 2개, 도구를 쓰지 않은 턴 1개");
    expect(page).toContain("합계");
  });

  it("offers the stretches as chips, the one read chosen", () => {
    const page = drawn(<TurnPeriodPicker period="day" onPeriod={nothing} />);
    expect(page).toContain('class="sc-toggle-chips"');
    expect(page.match(/type="radio"/g)).toHaveLength(3);
    expect(page).toMatch(/checked=""[^>]*\/>24 hours/);
  });

  it("offers the 30 days to an administrator alone, who reads that far back", () => {
    expect(turnPeriodsFor(true)).toEqual(["day", "week", "month"]);
    expect(turnPeriodsFor(false)).toEqual(["day", "week"]);
    const page = drawn(
      <TurnPeriodPicker period="week" periods={turnPeriodsFor(false)} onPeriod={nothing} />,
    );
    expect(page.match(/type="radio"/g)).toHaveLength(2);
    expect(page).not.toContain("30 days");
  });
});
