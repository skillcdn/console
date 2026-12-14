import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  Calendar,
  type RestCategory,
  type RestGoal,
  type RestPerson,
  type RestTask,
  Week,
} from "@skillcdn/console";
import { type Browser, chromium, type Page } from "playwright";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// A phone's month and week as a browser lays them out: where a day's dots, stamps and flag stand
// comes of the widths of the day and of every rule on the way, and only a browser works it out.
// The calendar's markup with the package's stylesheet, and no console behind them.

const css = readFileSync(
  createRequire(import.meta.url).resolve("@skillcdn/console/console.css"),
  "utf8",
);

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
});

const person = (n: number, login: string): RestPerson => ({
  id: `0199c4d8-0000-7000-8000-00000000000${n}`,
  login,
  name: null,
  avatar: null,
  role: "member",
  status: "active",
  source: "listed",
  deactivatedAt: null,
});
const me = person(1, "ana");
const other = person(2, "bo");
const blue: RestCategory = {
  key: "build",
  name: "Build",
  color: "blue",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

let number = 0;
/** A task of the member's own (a dot), or one they review (a stamp), on one day or across two. */
const task = (
  days: string | readonly [string, string],
  kind: "own" | "reviewed",
  state: RestTask["state"] = "in_progress",
): RestTask => {
  number += 1;
  const [from, to] = typeof days === "string" ? [days, days] : days;
  return {
    id: `0199c4d8-0000-7000-8000-0000000001${String(number).padStart(2, "0")}`,
    number,
    title: `Task ${number}`,
    body: "",
    state,
    priority: "normal",
    owner: other,
    reviewer: kind === "reviewed" ? me : null,
    workers: kind === "reviewed" ? [other] : [me],
    parentId: null,
    category: blue,
    goalId: null,
    startsOn: from === to ? null : from,
    dueOn: to,
    startedAt: "2026-12-01T09:00:00.000Z",
    doneAt: state === "done" ? "2026-12-02T09:00:00.000Z" : null,
    archivedAt: null,
    links: [],
    openDecisions: 0,
    openRuns: 0,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
  };
};

const TODAY = "2026-12-06";
const tasks = [
  // A day of three on their own: a dot, a stamp, a dot.
  task("2026-12-09", "own"),
  task("2026-12-09", "reviewed"),
  task("2026-12-09", "own"),
  // A day of two bars, a dot and a stamp, and a dot of its own.
  task(["2026-12-10", "2026-12-11"], "own"),
  task(["2026-12-10", "2026-12-11"], "reviewed"),
  task("2026-12-10", "own"),
  // Before today: late, and done.
  task("2026-12-03", "own"),
  task("2026-12-03", "reviewed"),
  task("2026-12-03", "own", "done"),
  // Up for review: a dot and a stamp on their day, a bar across two, and a bar done beside it.
  task("2026-12-16", "own", "in_review"),
  task("2026-12-16", "reviewed", "in_review"),
  task(["2026-12-17", "2026-12-18"], "own", "in_review"),
  task(["2026-12-17", "2026-12-18"], "own", "done"),
];
const goal: RestGoal = {
  id: "0199c4d8-0000-7000-8000-000000000300",
  title: "The month",
  body: "",
  state: "active",
  category: blue,
  startsOn: null,
  dueOn: "2026-12-09",
  createdBy: other,
  taskCounts: { idea: 0, ready: 0, in_progress: 0, in_review: 0, done: 0, dropped: 0 },
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};
const reviewOf = (item: RestTask) => !item.workers.some((worker) => worker.id === me.id);
const html = `<!doctype html><html><head><style>${css}</style></head><body>
<section id="month">${renderToStaticMarkup(
  createElement(Calendar<RestTask>, {
    tasks,
    month: "2026-12",
    today: TODAY,
    goals: [goal],
    goalHref: () => "#goal",
    taskHref: (item) => `#${item.number}`,
    monthHref: (month) => `#${month}`,
    reviewOf,
    weekStart: "monday",
  }),
)}</section>
<section id="week">${renderToStaticMarkup(
  createElement(Week<RestTask>, {
    tasks,
    day: "2026-12-09",
    today: TODAY,
    taskHref: (item) => `#${item.number}`,
    weekHref: (day) => `#${day}`,
    reviewOf,
    weekStart: "monday",
  }),
)}</section></body></html>`;

/** A day's marks as they stand: what each is, its middle across and down, and its colour. */
interface Mark {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly colour: string;
}

/**
 * The marks of a day, in the order they stand. The mark is what is drawn: the flag, the stamp,
 * the dot within the item, or the bar's piece, which is its own dot. Run in the page, as a
 * script: this workspace is typed without the browser's names.
 */
const marksOf = async (page: Page, section: string, day: number): Promise<Mark[]> =>
  (await page.evaluate(`(() => {
    const cell = [...document.querySelectorAll("#${section} td.sc-calendar-cell")].find(
      (td) =>
        !td.classList.contains("sc-calendar-cell-outside") &&
        td.querySelector(".sc-calendar-day")?.textContent === "${day}",
    );
    if (cell === undefined) {
      return [];
    }
    const left = cell.getBoundingClientRect().left;
    const visible = (element) => getComputedStyle(element).display !== "none";
    return [...cell.querySelectorAll(":scope > a")].filter(visible).map((item) => {
      const drawn =
        item.querySelector(".sc-calendar-flag") ??
        [...item.querySelectorAll(".sc-calendar-stamp")].find(visible) ??
        item.querySelector(".sc-calendar-dot") ??
        item;
      const box = drawn.getBoundingClientRect();
      const style = getComputedStyle(drawn);
      const kind = drawn.classList.contains("sc-calendar-flag")
        ? "flag"
        : drawn.classList.contains("sc-calendar-stamp") ? "stamp" : "dot";
      return {
        kind,
        x: box.left - left + box.width / 2,
        y: box.top + box.height / 2,
        colour: kind === "stamp" ? style.color : style.backgroundColor,
      };
    });
  })()`)) as Mark[];

/** The danger colour as the browser computes a colour. */
const danger = async (page: Page): Promise<string> =>
  (await page.evaluate(`(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--sc-color-danger)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  })()`)) as string;

describe("a phone's calendar", () => {
  for (const width of [390, 320, 280]) {
    it(`stands a day's marks at even steps on one line, and a goal's flag over the first, at ${width} wide`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      for (const day of [9, 10]) {
        const marks = (await marksOf(page, "month", day)).filter((mark) => mark.kind !== "flag");
        // The ninth's are its own; the tenth's, a dot and a stamp of bars, and a dot of its own.
        expect(marks.map((mark) => mark.kind)).toEqual(["dot", "stamp", "dot"]);
        const [a, b, c] = marks as [Mark, Mark, Mark];
        // One line: a stamp stands centred where a dot does.
        expect(Math.abs(a.y - b.y)).toBeLessThan(0.1);
        expect(Math.abs(a.y - c.y)).toBeLessThan(0.1);
        // Even steps, whatever stands in the slots: a dot's room after it was a stamp's twice.
        expect(Math.abs(b.x - a.x - (c.x - b.x))).toBeLessThan(0.1);
      }
      const nine = await marksOf(page, "month", 9);
      const flag = nine.find((mark) => mark.kind === "flag");
      const first = nine.find((mark) => mark.kind === "dot");
      expect(flag).toBeDefined();
      expect(Math.abs((flag?.x ?? 0) - (first?.x ?? 0))).toBeLessThan(0.1);
      await page.close();
    });
  }

  it("reads a task on its own day late or done as a bar's day reads it", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    await page.setContent(html);
    const [late, lateStamp, done] = (await marksOf(page, "month", 3)) as [Mark, Mark, Mark];
    expect(late.colour).toBe(await danger(page));
    expect(lateStamp.colour).toBe(await danger(page));
    // Paler in its own colour: the dot's, at less than its whole.
    expect(done.colour).toMatch(/^(rgba|color)\(.*0\.45\)$/);
    await page.close();
  });

  it("stands a week's own number at the top of its day, where nothing lies over it", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    await page.setContent(html);
    const offset = (await page.evaluate(`(() => {
      const cell = document.querySelector("#week td.sc-calendar-cell");
      const number = cell?.querySelector(".sc-calendar-day");
      if (!cell || !number) {
        return Number.NaN;
      }
      return number.getBoundingClientRect().top - cell.getBoundingClientRect().top;
    })()`)) as number;
    // The month's number is a button laid over the day, and the marks keep room under it; a
    // week's is no button, and stood that room lower than it.
    expect(offset).toBeLessThan(6);
    await page.close();
  });
});

/** How the marks of the tasks up for review are drawn, and a bar of one that is over. */
interface Turns {
  readonly dot: readonly [string, string];
  readonly tint: readonly [string, string];
  readonly bar: readonly [string, string];
  readonly fullBar: string;
  readonly doneBar: string;
}

const turnsOf = async (page: Page): Promise<Turns> =>
  (await page.evaluate(`(() => {
    const month = document.querySelector("#month");
    const up = [...month.querySelectorAll(".sc-calendar-in-review")];
    const worked = up.find(
      (item) =>
        item.classList.contains("sc-calendar-task") &&
        !item.classList.contains("sc-calendar-review"),
    );
    const judged = up.find((item) => item.classList.contains("sc-calendar-review"));
    const bar = up.find((item) => item.classList.contains("sc-calendar-bar"));
    const full = month.querySelector(
      ".sc-calendar-bar:not(.sc-calendar-in-review):not(.sc-calendar-over):not(.sc-calendar-review)",
    );
    const done = month.querySelector(".sc-calendar-bar.sc-calendar-over");
    const dot = getComputedStyle(worked.querySelector(".sc-calendar-dot"));
    const tint = getComputedStyle(judged.querySelector(".sc-calendar-stamp .sc-icon-tint"));
    const open = getComputedStyle(bar);
    return {
      dot: [dot.backgroundColor, dot.boxShadow],
      tint: [tint.display, tint.fillOpacity],
      bar: [open.backgroundColor, open.boxShadow],
      fullBar: getComputedStyle(full).backgroundColor,
      doneBar: getComputedStyle(done).textDecorationLine,
    };
  })()`)) as Turns;

describe("a calendar's marks of a task up for review (ADR-0276)", () => {
  for (const width of [1100, 390]) {
    it(`draws the worker's mark open and the judge's stamp inked, at ${width} wide`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      const turns = await turnsOf(page);
      // Off the worker's hands: the dot is a ring, nothing within it.
      expect(turns.dot[0]).toBe("rgba(0, 0, 0, 0)");
      expect(turns.dot[1]).toContain("inset");
      // The judge's turn: the stamp's body filled, whole.
      expect(turns.tint).toEqual(["inline", "1"]);
      if (width > 640) {
        // A bar is open as its dot is: filled as the day is, not as a bar at work is; and one
        // that is over is struck through, as a task on its day is.
        expect(turns.bar[0]).not.toBe(turns.fullBar);
        expect(turns.doneBar).toBe("line-through");
      } else {
        // On a phone a bar's day is a dot, and this one a ring.
        expect(turns.bar[0]).toBe("rgba(0, 0, 0, 0)");
        expect(turns.bar[1]).toContain("inset");
      }
      await page.close();
    });
  }
});
