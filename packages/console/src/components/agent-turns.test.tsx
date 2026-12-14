import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TurnsRead } from "../agent-turns.js";
import { KOREAN, LanguageContext } from "../i18n/index.js";
import type { RestAgentTurn } from "../schemas.js";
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

const html = (props: { read: TurnsRead; korean?: boolean; period?: "day" | "week" }) => {
  const view = (
    <AgentTurnsView read={props.read} period={props.period ?? "week"} now={now} asked={asked} />
  );
  return renderToStaticMarkup(
    props.korean === true ? (
      <LanguageContext.Provider value={KOREAN}>{view}</LanguageContext.Provider>
    ) : (
      view
    ),
  );
};

describe("an account's turns on its page", () => {
  it("leads with the figures: the turns, those calling no tool, the tokens they read and wrote and the context now (ADR-0265)", () => {
    const page = html({ read: read() });
    expect(page).toContain('<dl class="sc-stats"');
    expect(page).toMatch(/Turns<\/dt><dd class="sc-stat-value">3</);
    expect(page).toContain('No tool called</dt><dd class="sc-stat-value">2 · 67%');
    expect(page).toContain('Input tokens</dt><dd class="sc-stat-value">1.34M');
    // Of what the turn that said so read: the turn of a runner before says nothing of it.
    expect(page).toContain('Cached input</dt><dd class="sc-stat-value">96%');
    expect(page).toContain('Output tokens</dt><dd class="sc-stat-value">4,200');
    expect(page).toContain('Current context</dt><dd class="sc-stat-value">310K');
    // Two of the three turns were counted: the tokens say so.
    expect(page).toContain("Tokens are summed over the 2 of 3 turns whose count was recorded.");
    // Nothing on the page is said in bytes.
    expect(page).not.toMatch(/\d\s?(KB|MB|B)\b|bytes|[Cc]onversation size/);
  });

  it("says no context where no turn was counted since the conversation began or was compacted", () => {
    const before = read();
    const page = html({
      read: read({
        conversation: {
          since: at(7, 17),
          from: "compacted",
          sessions: 1,
          last: before.conversation?.last ?? null,
        },
      }),
    });
    expect(page).not.toContain("Current context");
    expect(page).toContain("Last compacted");
    // It says so where the conversation is said, and says nothing of it where one was counted.
    expect(page).toContain("1 session · no token count yet");
    expect(html({ read: before })).not.toContain("no token count yet");
  });

  it("says that no turn was counted in the chart's place, and none of the tokens' figures", () => {
    const page = html({
      read: read({
        items: [turn({ begun: at(7, 9) }), turn({ begun: at(6, 9), tools: 0 })],
        conversation: { since: at(5, 10), from: "begun", sessions: 1, last: null },
      }),
    });
    expect(page).toContain("No turn in this period has a token count recorded.");
    for (const figure of ["Input tokens", "Cached input", "Output tokens", "Current context"]) {
      expect(page).not.toContain(figure);
    }
    expect(page).not.toContain("sc-chart-lines");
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
    // A turn whose runner said what it read alone has no figure written where none was said.
    expect(page).toMatch(/<td>88K<\/td><td>90K<\/td><td><\/td><\/tr>/);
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
    expect(page).toContain('Current context</dt><dd class="sc-stat-value">310K');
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
    const page = renderToStaticMarkup(<TurnPeriodPicker period="day" onPeriod={() => {}} />);
    expect(page).toContain('class="sc-toggle-chips"');
    expect(page.match(/type="radio"/g)).toHaveLength(3);
    expect(page).toMatch(/checked=""[^>]*\/>24 hours/);
  });

  it("offers the 30 days to an administrator alone, who reads that far back", () => {
    expect(turnPeriodsFor(true)).toEqual(["day", "week", "month"]);
    expect(turnPeriodsFor(false)).toEqual(["day", "week"]);
    const page = renderToStaticMarkup(
      <TurnPeriodPicker period="week" periods={turnPeriodsFor(false)} onPeriod={() => {}} />,
    );
    expect(page.match(/type="radio"/g)).toHaveLength(2);
    expect(page).not.toContain("30 days");
  });
});
