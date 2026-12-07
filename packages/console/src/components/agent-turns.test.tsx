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
    size: 2_048,
    read: null,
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
      size: 420_000,
      read: 1_250_000,
      how: "under_way",
    }),
    turn({
      begun: at(7, 9),
      woke: [{ number: 11, source: "messenger", kind: "wake", key: null, waited: false }],
      tools: 0,
      size: 300_000,
      read: 90_000,
    }),
    turn({ begun: at(5, 11), tools: 0, size: 12_000, how: "failed" }),
  ],
  since: asked,
  conversation: {
    since: at(5, 10),
    from: "compacted",
    size: 430_000,
    sessions: 2,
    last: null,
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
  it("leads with the figures: the turns, those calling no tool, what they read and the conversation's size", () => {
    const page = html({ read: read() });
    expect(page).toContain('<dl class="sc-stats"');
    expect(page).toMatch(/Turns<\/dt><dd class="sc-stat-value">3</);
    expect(page).toContain('No tool called</dt><dd class="sc-stat-value">2 · 67%');
    expect(page).toContain('Tokens read</dt><dd class="sc-stat-value">1.34M');
    expect(page).toContain('Current conversation size</dt><dd class="sc-stat-value">420 KB');
    // Two of the three turns were counted: the tokens say so.
    expect(page).toContain(
      "Tokens read are summed over the 2 of 3 turns whose count was recorded.",
    );
  });

  it("draws the turns by day, what began them, and the conversation's size turn by turn", () => {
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
    expect(page).toMatch(/<th scope="row">Messenger<\/th><td>1<\/td><td>1<\/td><td>90,000<\/td>/);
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
    expect(page).toContain("1,250,000");
    expect(page).toContain("2:00");
    expect(page).toContain("Total");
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
    expect(page).toContain("Current conversation size");
    expect(page).not.toContain("sc-chart");
  });

  it("is in Korean for a Korean reader", () => {
    const page = html({ read: read(), korean: true });
    expect(page).toContain("도구를 쓰지 않은 턴");
    expect(page).toContain("일별 턴");
    expect(page).toContain("턴 시작 계기");
    expect(page).toContain("현재 대화 크기");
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
