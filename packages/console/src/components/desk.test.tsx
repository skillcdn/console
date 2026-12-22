import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RestDecision, RestPerson, RestRunBrief, RestTask } from "../api.js";
import { type DeskProject, type DeskRun, figuresOf } from "../desk.js";
import { DESK_PAGE_KEY, deskHref, deskPage, deskViewOf } from "../desk-page.js";
import { KOREAN, LanguageContext } from "../i18n/index.js";
import { matchRoute } from "../router.js";
import {
  DeskArchive,
  DeskFiguresView,
  DeskStanding,
  DeskViews,
  DeskWords,
  weekLabel,
  weekStartLabel,
} from "./desk.js";

const alice: RestPerson = {
  id: "0199c4d8-0000-7000-8000-000000000001",
  login: "alice",
  name: "Alice Example",
  avatar: null,
  role: "admin",
  status: "active",
  source: "listed",
  deactivatedAt: null,
  managerId: null,
  language: null,
  kind: "person",
  handle: null,
  title: null,
  avatarParts: null,
};

const web: DeskProject = {
  key: "web",
  name: "The web app",
  color: null,
  symbol: null,
  glyph: null,
  icon: null,
};
const docs: DeskProject = {
  key: "docs",
  name: "The docs",
  color: "green",
  symbol: "D",
  glyph: null,
  icon: null,
};

let made = 0;
const id = (): string => {
  made += 1;
  return `0199c4d8-0000-7000-8000-${String(made).padStart(12, "0")}`;
};

const task = (overrides: Partial<RestTask> = {}): RestTask => ({
  id: id(),
  number: 7,
  title: "Ship the release <b>now</b>",
  body: "",
  state: "ready",
  priority: "normal",
  owner: alice,
  workers: [alice],
  parentId: null,
  category: null,
  goalId: null,
  startsOn: null,
  dueOn: null,
  startedAt: null,
  doneAt: null,
  plugin: null,
  agent: null,
  reviewer: null,
  lastRunEndedAt: null,
  archivedAt: null,
  links: [],
  openDecisions: 0,
  openRuns: 0,
  createdAt: "2026-10-01T12:00:00.000Z",
  updatedAt: "2026-10-01T12:00:00.000Z",
  ...overrides,
});

const run = (overrides: Partial<RestRunBrief> = {}): RestRunBrief => ({
  id: id(),
  taskId: id(),
  taskNumber: 7,
  person: alice,
  agent: "Claude Code <on> the laptop",
  status: "running",
  startedAt: "2026-10-13T12:00:00.000Z",
  endedAt: null,
  lastHeardAt: "2026-10-13T12:30:00.000Z",
  summary: null,
  reportCount: 0,
  artifacts: [],
  waitingFor: null,
  sessionId: null,
  ...overrides,
});

const decision: RestDecision = {
  id: "0199c4d8-0000-7000-8000-0000000000d1",
  question: "Which <i>one</i>?",
  body: "",
  options: [
    { id: "1", label: "The first" },
    { id: "2", label: "The second" },
  ],
  taskId: null,
  taskNumber: null,
  raisedBy: alice,
  decider: alice,
  run: null,
  answer: null,
  outcome: null,
  deciders: [alice],
  plugin: null,
  outcomeBy: null,
  outcomeAgent: null,
  outcomeAt: null,
  files: [],
  createdAt: "2026-10-09T10:00:00.000Z",
  updatedAt: "2026-10-09T10:00:00.000Z",
};

const hrefs = {
  taskHref: (key: string, number: number) => `/projects/${key}/tasks/${number}`,
  decisionHref: (key: string, decisionId: string) => `/projects/${key}/decisions/${decisionId}`,
};

const TODAY = "2026-10-14";

describe("a desk's views", () => {
  it("are tabs with an address each, the current one marked", () => {
    const html = renderToStaticMarkup(
      <DeskViews view="figures" viewHref={(view) => deskHref("/pages/desk", view)} />,
    );
    expect(html).toContain('class="sc-subtabs sc-desk-views"');
    // The records the desk keeps first, at the page's own address; then the board's views,
    // each named for the board, so that its figures are not taken for a collection's results.
    expect(
      [...html.matchAll(/<a class="sc-tab[^"]*" href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(
        (match) => [match[1], match[2]],
      ),
    ).toEqual([
      ["/pages/desk", "Records"],
      ["/pages/desk?view=now", "On the board"],
      ["/pages/desk?view=figures", "Board figures"],
      ["/pages/desk?view=archive", "Board archive"],
    ]);
    expect(html).toContain(
      '<a class="sc-tab sc-tab-current" href="/pages/desk?view=figures" aria-current="page">Board figures</a>',
    );
    const korean = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <DeskViews view="records" viewHref={(view) => deskHref("/pages/desk", view)} />
      </LanguageContext.Provider>,
    );
    expect([...korean.matchAll(/>([^<]+)<\/a>/g)].map((match) => match[1])).toEqual([
      "기록",
      "보드 현황",
      "보드 통계",
      "보드 아카이브",
    ]);
  });

  it("are read from the address, and the board's archive's words with them", () => {
    // The page's own address is the records' view, and so is what names a collection of them.
    expect(deskViewOf("")).toEqual({ view: "records", words: "" });
    expect(deskViewOf("?collection=ad-creatives&item=hook-1")).toEqual({
      view: "records",
      words: "",
    });
    expect(deskViewOf("?view=now")).toEqual({ view: "now", words: "" });
    expect(deskViewOf("?view=figures")).toEqual({ view: "figures", words: "" });
    expect(deskViewOf("?view=archive&q=%20the+parser ")).toEqual({
      view: "archive",
      words: "the parser",
    });
    // A view the desk has not is the first; the words are the archive's alone.
    expect(deskViewOf("?view=nonsense")).toEqual({ view: "records", words: "" });
    expect(deskHref("/pages/desk", "records")).toBe("/pages/desk");
    expect(deskHref("/pages/desk", "now")).toBe("/pages/desk?view=now");
    expect(deskHref("/pages/desk", "archive", "the parser")).toBe(
      "/pages/desk?view=archive&q=the+parser",
    );
    expect(deskHref("/pages/desk", "figures", "the parser")).toBe("/pages/desk?view=figures");
    // A view's address is the page's own with a query: a link to it is followed in place.
    expect(matchRoute("/pages/desk", "?view=archive&q=the+parser")).toEqual({
      name: "custom",
      level: "workspace",
      page: "desk",
    });
  });

  it("are one page of a console of one's own, with its tab's word in each language", () => {
    const page = deskPage();
    expect(page.key).toBe(DESK_PAGE_KEY);
    expect(page.level).toBe("workspace");
    expect(page.label).toEqual({ en: "Records and work", ko: "기록과 작업" });
    expect(deskPage({ key: "mine" }).key).toBe("mine");
  });
});

describe("what stands now", () => {
  it("lists the decisions that wait, the open runs and the open tasks by state, in that order", () => {
    const working = task({ state: "in_progress", number: 3, title: "At work", openRuns: 1 });
    const html = renderToStaticMarkup(
      <DeskStanding
        tasks={[
          { project: web, task: working },
          { project: docs, task: task({ state: "ready", number: 9, dueOn: "2026-10-10" }) },
        ]}
        decisions={[{ project: web, decision }]}
        runs={[
          { project: web, run: run({ taskId: working.id, taskNumber: 3 }), title: "At work" },
          { project: docs, run: run({ taskNumber: 12, status: "waiting" }), title: undefined },
        ]}
        today={TODAY}
        {...hrefs}
      />,
    );
    // The states in the desk's order, a state with nothing in it left out, after what waits.
    const sections = [...html.matchAll(/<section class="sc-task-section" aria-label="([^"]+)"/g)];
    // What waits for the person first, then what is under way, then the tasks by state.
    expect(sections.map((match) => match[1])).toEqual([
      "Decisions waiting for you",
      "Open runs",
      "In progress",
      "Ready",
    ]);
    expect(html).toContain('href="/projects/web/tasks/3"');
    expect(html).toContain('href="/projects/docs/tasks/9"');
    expect(html).toContain("sc-mark-sm sc-category-green");
    // What people wrote is text.
    expect(html).toContain("Ship the release &lt;b&gt;now&lt;/b&gt;");
    expect(html).toContain("Which &lt;i&gt;one&lt;/i&gt;?");
    expect(html).toContain(`href="/projects/web/decisions/${decision.id}"`);
    // A run names its task where the plate carries it, and the agent alone where it does not.
    expect(html).toMatch(
      /href="\/projects\/web\/tasks\/3"><span class="sc-card-number">#3<\/span> At work/,
    );
    expect(html).toMatch(
      /href="\/projects\/docs\/tasks\/12"><span class="sc-card-number">#12<\/span> Claude Code &lt;on&gt; the laptop/,
    );
    expect(html).toContain("Waiting for a decision");
    expect(html).toContain("last heard");
  });

  it("says so where no decision waits and no run is open", () => {
    const html = renderToStaticMarkup(
      <DeskStanding
        tasks={[{ project: web, task: task({ state: "idea" }) }]}
        decisions={[]}
        runs={[]}
        today={TODAY}
        {...hrefs}
      />,
    );
    expect(html).toContain("No decision waits for your answer.");
    expect(html).toContain("No run of yours is open.");
    expect(html).not.toContain("sc-desk-empty");
  });
});

describe("the figures", () => {
  const engineering = { key: "engineering", name: "Engineering", color: "blue" } as const;
  const figures = figuresOf({
    today: TODAY,
    weeks: 2,
    tasks: [
      {
        project: web,
        task: task({ state: "done", doneAt: "2026-10-13T12:00:00.000Z", category: engineering }),
      },
      { project: docs, task: task({ state: "done", doneAt: "2026-10-06T12:00:00.000Z" }) },
    ],
    runs: [
      {
        project: web,
        run: run({ status: "finished", endedAt: "2026-10-13T12:00:00.000Z" }),
        title: "a",
      },
      {
        project: web,
        run: run({ status: "failed", endedAt: "2026-10-13T12:00:00.000Z" }),
        title: "b",
      },
    ],
  });

  it("lead with the figures that matter, then by week as one chart, then by project and by category as bars", () => {
    const html = renderToStaticMarkup(<DeskFiguresView figures={figures} />);
    for (const section of ["The last 2 weeks", "Done by week", "By project", "By category"]) {
      expect(html).toContain(`aria-label="${section}"`);
    }
    // First the few numbers: the tasks done and the runs by how they ended, an ending no run
    // had said as none. They are told apart by their names, never by a colour.
    const stat = (label: string, value: string) =>
      `<div class="sc-stat"><dt class="sc-stat-label">${label}</dt><dd class="sc-stat-value">${value}</dd></div>`;
    expect(html).toContain(
      `<dl class="sc-stats" aria-label="The last 2 weeks">${stat("Tasks done", "2")}${stat("Runs finished", "1")}${stat("Runs failed", "1")}${stat("Runs abandoned", "0")}</dl>`,
    );
    // No figure stands twice: a heading carries no count of what a figure under it says.
    expect(html).not.toContain("sc-column-count");
    expect(html.indexOf('class="sc-stats"')).toBeLessThan(html.indexOf('class="sc-chart"'));
    // By week: one chart of one series, each week named by its first day, with its figures
    // under it as a table for a reader who cannot see the columns.
    expect(html.match(/<figure class="sc-chart">/g)).toHaveLength(1);
    expect(html).toContain("<caption>Done by week</caption>");
    expect(html).toContain(
      '<tbody><tr><th scope="row">Oct 5</th><td>1</td></tr><tr><th scope="row">Oct 12</th><td>1</td></tr></tbody>',
    );
    expect(html.match(/class="sc-chart-bar"/g)).toHaveLength(2);
    expect(html).not.toContain('<ul class="sc-legend"');
    // The projects and the categories: a name, its figure in words, and its bar.
    expect(html.match(/<ul class="sc-bars"/g)).toHaveLength(2);
    expect(html).toContain('<span class="sc-bars-value">1 done · 2 runs</span>');
    expect(html).toContain('<span class="sc-bars-value">1 done · 0 runs</span>');
    expect(html).toContain("Engineering");
    expect(html).toContain("No category");
    expect(html).not.toContain("sc-facts");
    // No look of its own: nothing is drawn by a style.
    expect(html).not.toContain("style=");
    expect(html).not.toContain("Counted from");
  });

  it("name a week by its days, without the year, and under a column by its first day", () => {
    expect(weekLabel("2026-10-05", "2026-10-11", "en")).toMatch(/^Oct 5\s.\s11$/);
    expect(weekLabel("2026-09-28", "2026-10-04", "en")).toMatch(/^Sep 28\s.\sOct 4$/);
    expect(weekLabel("nonsense", "2026-10-04", "en")).toBe("nonsense - 2026-10-04");
    expect(weekStartLabel("2026-10-05", "en")).toBe("Oct 5");
    expect(weekStartLabel("2026-10-05", "ko")).toBe("10월 5일");
    expect(weekStartLabel("nonsense", "en")).toBe("nonsense");
  });

  it("say what they were counted from where a project had more", () => {
    const html = renderToStaticMarkup(
      <DeskFiguresView figures={figures} partial={{ tasks: 100, runs: 30 }} />,
    );
    expect(html).toContain("Counted from the latest 100 tasks and 30 runs of each project.");
  });

  it("say what would be counted where nothing was closed in the weeks, and draw no axis", () => {
    const html = renderToStaticMarkup(
      <DeskFiguresView
        figures={figuresOf({ today: TODAY, tasks: [], runs: [] })}
        partial={{ tasks: 100, runs: 30 }}
      />,
    );
    expect(html).toContain("Nothing closed in these weeks");
    expect(html).toContain(
      "A task of yours that was done and a run of yours that ended in the last 8 weeks are counted here.",
    );
    expect(html).not.toContain("sc-chart");
    expect(html).not.toContain("sc-stats");
    expect(html).not.toContain("sc-bars");
    // What it was counted from is still said.
    expect(html).toContain("Counted from the latest 100 tasks and 30 runs of each project.");
  });

  it("say so in a pane with nothing in it, and draw no column of nothing where a run ended and no task was done", () => {
    const html = renderToStaticMarkup(
      <DeskFiguresView
        figures={figuresOf({
          today: TODAY,
          tasks: [],
          runs: [
            {
              project: web,
              run: run({ status: "abandoned", endedAt: "2026-10-13T12:00:00.000Z" }),
              title: "a",
            },
          ],
        })}
      />,
    );
    expect(html).toContain(
      '<dt class="sc-stat-label">Runs abandoned</dt><dd class="sc-stat-value">1</dd>',
    );
    // The weeks and the categories each say there is nothing, in words.
    expect(html.match(/Nothing in these weeks\./g)).toHaveLength(2);
    expect(html).not.toContain("sc-chart-frame");
    expect(html).not.toContain('class="sc-chart-bar"');
    // The project the run was in is there, with no bar for a task done.
    expect(html).toContain('<span class="sc-bars-value">0 done · 1 run</span>');
  });

  it("speak Korean from the pack", () => {
    const html = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <DeskFiguresView figures={figures} />
      </LanguageContext.Provider>,
    );
    expect(html).toContain("주별 완료");
    expect(html).toContain("지난 2주");
    expect(html).toContain('<dt class="sc-stat-label">완료한 작업</dt>');
    expect(html).toContain('<dt class="sc-stat-label">실패한 런</dt>');
    expect(html).toContain("완료 1개 · 런 2개");
  });
});

describe("the archive", () => {
  const closed = task({
    state: "done",
    number: 4,
    title: "Closed <b>work</b>",
    doneAt: "2026-10-13T12:00:00.000Z",
    plugin: null,
    agent: null,
    reviewer: null,
    lastRunEndedAt: null,
  });
  const away = task({
    state: "dropped",
    number: 5,
    title: "Put away",
    archivedAt: "2026-10-14T12:00:00.000Z",
  });
  const ended: DeskRun = {
    project: web,
    run: run({
      taskId: closed.id,
      taskNumber: 4,
      status: "finished",
      endedAt: "2026-10-13T12:00:00.000Z",
    }),
    title: "Closed <b>work</b>",
  };

  it("lists the closed tasks and the ended runs, with the words they are found by", () => {
    const html = renderToStaticMarkup(
      <DeskArchive
        tasks={[
          { project: docs, task: away },
          { project: web, task: closed },
        ]}
        runs={[ended]}
        query="closed"
        onSearch={() => undefined}
        more
        onMore={() => undefined}
        taskHref={hrefs.taskHref}
      />,
    );
    expect(html).toContain('<form class="sc-desk-search" aria-label="Find in the archive"');
    expect(html).toContain('value="closed"');
    expect(html).toContain('href="/projects/docs/tasks/5"');
    expect(html).toContain("Closed &lt;b&gt;work&lt;/b&gt;");
    expect(html).toMatch(/Put away<\/a>[\s\S]*?Dropped[\s\S]*?Put away<\/span>/);
    expect(html).toContain("Finished");
    expect(html).toContain("Read older ones");
  });

  it("says so where nothing is closed yet, and where the words find nothing", () => {
    const empty = renderToStaticMarkup(
      <DeskArchive tasks={[]} runs={[]} onSearch={() => undefined} taskHref={hrefs.taskHref} />,
    );
    expect(empty).toContain("Nothing is closed yet");
    expect(empty).not.toContain("Read older ones");
    const none = renderToStaticMarkup(
      <DeskArchive
        tasks={[]}
        runs={[]}
        query="nothing"
        onSearch={() => undefined}
        taskHref={hrefs.taskHref}
      />,
    );
    expect(none).toContain("Nothing found by these words.");
  });
});

describe("a desk of one's own, on the Agents page", () => {
  const COMMANDS = [
    "npm install -g @skillcdn/console",
    "console login --url https://console.acme.example",
    "console desk",
  ];
  /** The block as it is copied: what stands in the one place a copy is made from. */
  const quoteOf = (html: string): string | undefined =>
    /<div class="sc-copyable"><pre class="sc-code">([^<]*)<\/pre>/.exec(html)?.[1];

  it("is a title, one line and the block to tell an agent, and nothing after it", () => {
    const html = renderToStaticMarkup(<DeskWords origin="https://console.acme.example" />);
    expect(html).toContain(
      '<section class="sc-panel sc-desk-command" aria-label="A desk of your own"><h2 class="sc-section-title">A desk of your own</h2><p>A place of your own to work with your agent, kept at your git account. Tell your agent, in its own chat:</p><div class="sc-copyable">',
    );
    // The block is a sentence for the agent over three commands, in their order: the command's
    // install, the connection to this console, and the desk. Each command says what is next:
    // the connection, to tell the person its code and to run it once more (ADR-0129).
    expect(quoteOf(html)?.split("\n")).toEqual([
      "Run these in order, doing what each one says before the next:",
      ...COMMANDS,
    ]);
    // The pages come when they are asked for, and the command's own last lines say the rest:
    // no flag, nothing of what the agent will do, nothing of a login that is there already.
    expect(html).not.toContain("--web");
    expect(html).not.toContain("whoami");
    // One line over the block, one block to copy, and nothing under it.
    expect(html.match(/<p>/g)).toHaveLength(1);
    expect(html.match(/sc-copyable/g)).toHaveLength(1);
    expect(html.slice(html.indexOf("</pre>"))).toMatch(
      /^<\/pre><button[^>]*>[^<]*<\/button><\/div><\/section>$/,
    );
  });

  it("says the same in Korean, from the pack", () => {
    const html = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <DeskWords origin="https://console.acme.example" />
      </LanguageContext.Provider>,
    );
    expect(html).toContain('aria-label="내 데스크"');
    expect(html).toContain(
      "<p>내 깃 계정에 두는, 에이전트와 일하는 나만의 공간입니다. 에이전트의 대화창에서 이렇게 말하세요:</p>",
    );
    expect(quoteOf(html)?.split("\n")).toEqual([
      "이 명령들을 차례로 실행해 줘. 각 명령이 말하는 대로 한 다음 넘어가 줘:",
      ...COMMANDS,
    ]);
    expect(html.match(/<p>/g)).toHaveLength(1);
    expect(html).not.toContain("--web");
  });
});
