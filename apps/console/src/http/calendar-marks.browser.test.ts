import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  Calendar,
  ProjectMark,
  type RestCategory,
  type RestGoal,
  type RestPerson,
  type RestTask,
  shownForReviewOf,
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
  managerId: null,
  language: null,
  kind: "person",
  handle: null,
  title: null,
  avatarParts: null,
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
    plugin: null,
    agent: null,
    lastRunEndedAt: null,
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
  agent: null,
  taskCounts: { idea: 0, ready: 0, in_progress: 0, in_review: 0, done: 0, dropped: 0 },
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};
const reviewOf = (item: RestTask) => shownForReviewOf(item, me.id);
// A member's week, where a task on its day wears its project's mark: at work, late, late and up
// for review, and over.
const plated = [
  task("2026-12-06", "own"),
  task("2026-12-02", "own"),
  task("2026-12-02", "own", "in_review"),
  task("2026-12-03", "own", "done"),
];
const web = { key: "WEB", name: "Web", color: "teal", symbol: "W" } as const;
// A project's own image, of a size of its own, as an uploaded one has: a mark draws it whole.
const picture = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="navy"/></svg>',
)}`;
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
)}</section>
<section id="plate">${renderToStaticMarkup(
  createElement(Week<RestTask>, {
    tasks: plated,
    day: "2026-12-02",
    today: TODAY,
    taskHref: (item) => `#${item.number}`,
    weekHref: (day) => `#${day}`,
    markOf: () => createElement(ProjectMark, { project: web, size: "sm" }),
    reviewOf,
    weekStart: "monday",
  }),
)}</section>
<section id="pictured">${renderToStaticMarkup(
  createElement(Week<RestTask>, {
    tasks: plated,
    day: "2026-12-02",
    today: TODAY,
    taskHref: (item) => `#${item.number}`,
    weekHref: (day) => `#${day}`,
    markOf: () => createElement(ProjectMark, { project: web, size: "sm", iconSrc: picture }),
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
  /** The fill of the inked stamp's body, the stamp's colour, and the fill of a plain one's body. */
  readonly body: readonly [string, string, string];
  readonly bar: readonly [string, string];
  readonly fullBar: string;
  readonly doneBar: string;
  /** What the legend's open line draws, as it stands: its class, its fill, and its ring and line. */
  readonly keys: readonly (readonly [string, string, string])[];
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
    const plain = month.querySelector(
      ".sc-calendar-task.sc-calendar-review:not(.sc-calendar-in-review) .sc-calendar-stamp path",
    );
    const bar = up.find((item) => item.classList.contains("sc-calendar-bar"));
    const full = month.querySelector(
      ".sc-calendar-bar:not(.sc-calendar-in-review):not(.sc-calendar-over):not(.sc-calendar-review)",
    );
    const done = month.querySelector(".sc-calendar-bar.sc-calendar-over");
    const dot = getComputedStyle(worked.querySelector(".sc-calendar-dot"));
    const stamp = judged.querySelector(".sc-calendar-stamp");
    const open = getComputedStyle(bar);
    const keys = [
      ...month.querySelectorAll(
        ".sc-calendar-legend dt.sc-calendar-in-review:not(.sc-calendar-review) > *",
      ),
    ]
      .filter((key) => getComputedStyle(key).display !== "none")
      .map((key) => {
        const style = getComputedStyle(key);
        return [
          key.getAttribute("class"),
          style.backgroundColor,
          style.boxShadow + " " + style.borderTopColor,
        ];
      });
    return {
      dot: [dot.backgroundColor, dot.boxShadow],
      body: [
        getComputedStyle(stamp.querySelector("path")).fill,
        getComputedStyle(stamp).color,
        getComputedStyle(plain).fill,
      ],
      bar: [open.backgroundColor, open.boxShadow],
      fullBar: getComputedStyle(full).backgroundColor,
      doneBar: getComputedStyle(done).textDecorationLine,
      keys,
    };
  })()`)) as Turns;

/** A task on its day as it stands: its class, and its dot's fill and its stamp's colour, where it has them. */
const dayItemsOf = async (page: Page, section: string): Promise<[string, string, string][]> =>
  (await page.evaluate(`(() =>
    [...document.querySelectorAll("#${section} a.sc-calendar-task")].map((item) => {
      const dot = item.querySelector(".sc-calendar-dot");
      const stamp = item.querySelector(".sc-calendar-stamp");
      return [
        item.className,
        dot && getComputedStyle(dot).display !== "none" ? getComputedStyle(dot).backgroundColor : "",
        stamp ? getComputedStyle(stamp).color : "",
      ];
    }))()`)) as [string, string, string][];

/** A project's mark standing for a dot, by its item's tone: its opacity, its fill and its ring, drawn over it. */
const marksOnPlate = async (page: Page): Promise<Map<string, [string, string, string]>> =>
  new Map(
    (await page.evaluate(`(() =>
      [...document.querySelectorAll("#plate a.sc-calendar-task")].map((item) => {
        const mark = item.querySelector(".sc-mark");
        const style = getComputedStyle(mark);
        const tone = item.className.replace("sc-calendar-task", "").trim() || "at work";
        return [tone, [style.opacity, style.backgroundColor, getComputedStyle(mark, "::after").boxShadow]];
      }))()`)) as [string, [string, string, string]][],
  );

describe("a calendar's marks of a task up for review (ADR-0276)", () => {
  for (const width of [1100, 390]) {
    it(`draws the worker's mark open and the judge's stamp inked, at ${width} wide`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      const turns = await turnsOf(page);
      // Off the worker's hands: the dot is a ring, nothing within it.
      expect(turns.dot[0]).toBe("rgba(0, 0, 0, 0)");
      expect(turns.dot[1]).toContain("inset");
      // The judge's turn: the stamp's body filled, grip and plate, in the stamp's colour; a
      // stamp before its review is drawn in lines alone (ADR-0282).
      expect(turns.body[0]).toBe(turns.body[1]);
      expect(turns.body[2]).toBe("none");
      // A bar is open as its dot is: filled as the day is, whatever the day is, and not as a
      // bar at work is.
      expect(turns.bar[0]).toBe("rgba(0, 0, 0, 0)");
      expect(turns.bar[0]).not.toBe(turns.fullBar);
      // The legend draws what is open as the month draws it: a dot, and a bar on a wide month;
      // on a phone, where a bar's day is a dot, the one ring.
      expect(turns.keys.map(([name]) => name.split(" ")[0])).toEqual(
        width > 640 ? ["sc-calendar-dot", "sc-calendar-bar"] : ["sc-calendar-dot"],
      );
      for (const [, fill] of turns.keys) {
        expect(fill).toBe("rgba(0, 0, 0, 0)");
      }
      if (width > 640) {
        // A bar that is over is struck through, as a task on its day is.
        expect(turns.doneBar).toBe("line-through");
      } else {
        // On a phone a bar's day is a dot, and this one a ring.
        expect(turns.bar[1]).toContain("inset");
      }
      await page.close();
    });
  }

  for (const width of [1100, 390, 280]) {
    it(`draws a task shown for its review as its stamp in its dot's place and colour, at ${width} wide (ADR-0282)`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      const items = await dayItemsOf(page, "month");
      const own = items.find(([name]) => name === "sc-calendar-task");
      const judged = items.filter(([name]) => name.includes("sc-calendar-review"));
      expect(judged.length).toBeGreaterThan(0);
      for (const [name, dot, stamp] of judged) {
        // The dot goes, its fill said a turn the stamp says otherwise.
        expect(dot).toBe("");
        // The stamp takes the dot's colour, a late one the danger colour.
        expect(stamp).toBe(name.includes("sc-calendar-late") ? await danger(page) : own?.[1]);
      }
      await page.close();
    });
  }

  for (const width of [1100, 390]) {
    it(`draws a project's mark that stands for a dot as the dot is, at ${width} wide (ADR-0282)`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      const marks = await marksOnPlate(page);
      const atWork = marks.get("at work");
      const late = marks.get("sc-calendar-late");
      const open = marks.get("sc-calendar-late sc-calendar-in-review");
      const over = marks.get("sc-calendar-over");
      expect(atWork?.[0]).toBe("1");
      // Over: paler, the mark whole.
      expect(over?.[0]).toBe("0.45");
      // Up for review, off the worker's hands: a ring with nothing within it.
      expect(open?.[1]).toBe("rgba(0, 0, 0, 0)");
      expect(open?.[2]).toContain("inset");
      const red = await danger(page);
      if (width > 640) {
        // A wide day says late by its title, as a dot's day does.
        expect(late?.[1]).toBe(atWork?.[1]);
        expect(open?.[2]).not.toContain(red);
      } else {
        // A phone's day has no title: the mark in the danger colour, as a dot is, and an open
        // one's ring the same.
        expect(late?.[1]).not.toBe(atWork?.[1]);
        expect(open?.[2]).toContain(red);
      }
      // The legend draws the open mark as the week does: a mark, open.
      const key = (await page.evaluate(`(() => {
        const mark = document.querySelector("#plate .sc-calendar-legend dt.sc-calendar-in-review > .sc-mark");
        return mark ? getComputedStyle(mark, "::after").boxShadow : "";
      })()`)) as string;
      expect(key).toContain("inset");
      await page.close();
    });
  }

  for (const width of [1100, 390]) {
    it(`draws a project's own image whole and as large in an open mark, its ring over the image's edge, at ${width} wide`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      // Each mark by its item's tone: the room left about its image (left, right, top, bottom),
      // and the ring drawn over the mark.
      const marks = new Map(
        (await page.evaluate(`(() =>
          [...document.querySelectorAll("#pictured a.sc-calendar-task")].map((item) => {
            const mark = item.querySelector(".sc-mark");
            const box = mark.getBoundingClientRect();
            const image = item.querySelector(".sc-mark-image").getBoundingClientRect();
            const ring = getComputedStyle(mark, "::after");
            const tone = item.className.replace("sc-calendar-task", "").trim() || "at work";
            return [tone, {
              room: [image.left - box.left, box.right - image.right, image.top - box.top, box.bottom - image.bottom],
              ring: ring.content === "none" ? "" : ring.position + " " + ring.boxShadow,
            }];
          }))()`)) as [string, { room: number[]; ring: string }][],
      );
      const atWork = marks.get("at work");
      const open = marks.get("sc-calendar-late sc-calendar-in-review");
      // The image fills its mark at work and up for review alike: the mark keeps its size and
      // its image, and is not drawn smaller nor stood off a corner.
      for (const mark of [atWork, open]) {
        expect(mark?.room).toHaveLength(4);
        for (const side of mark?.room ?? []) {
          expect(side).toBeCloseTo(0, 1);
        }
      }
      // Its ring lies over it, drawn after the image; a mark at work has none.
      expect(open?.ring).toMatch(/^absolute .*inset/);
      expect(atWork?.ring).toBe("");
      await page.close();
    });
  }

  for (const width of [1100, 390]) {
    it(`draws a late project's own image in the danger colour where its day has no title, at ${width} wide (ADR-0286)`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      // Each mark by its item's tone: what lies over its image, and how it is mixed with it.
      const layers = new Map(
        (await page.evaluate(`(() =>
          [...document.querySelectorAll("#pictured a.sc-calendar-task")].map((item) => {
            const layer = getComputedStyle(item.querySelector(".sc-mark"), "::before");
            const tone = item.className.replace("sc-calendar-task", "").trim() || "at work";
            return [tone, layer.content === "none" ? "" : layer.mixBlendMode + " " + layer.backgroundColor];
          }))()`)) as [string, string][],
      );
      const red = await danger(page);
      expect(layers.get("at work")).toBe("");
      expect(layers.get("sc-calendar-over")).toBe("");
      if (width > 640) {
        // A wide day says late by its title, the image as it is.
        expect(layers.get("sc-calendar-late")).toBe("");
        expect(layers.get("sc-calendar-late sc-calendar-in-review")).toBe("");
      } else {
        // A phone's day has none: the picture takes the danger colour, as a mark of letters does,
        // and an open one's too, under its ring of the same colour.
        expect(layers.get("sc-calendar-late")).toBe(`color ${red}`);
        expect(layers.get("sc-calendar-late sc-calendar-in-review")).toBe(`color ${red}`);
      }
      await page.close();
    });
  }

  for (const width of [1100, 390]) {
    it(`fills an open bar as its day is across the gap to the next day, at ${width} wide (ADR-0286)`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html);
      // The open bar across the seventeenth and the eighteenth, the eighteenth picked.
      const ends = (await page.evaluate(`(() => {
        const cellOf = (day) => [...document.querySelectorAll("#month td.sc-calendar-cell")].find(
          (td) => !td.classList.contains("sc-calendar-cell-outside") &&
            td.querySelector(".sc-calendar-day")?.textContent === String(day),
        );
        cellOf(18).classList.add("sc-calendar-cell-picked");
        return [17, 18].map((day) => {
          const cell = cellOf(day);
          const piece = cell.querySelector(
            ".sc-calendar-bar.sc-calendar-in-review:not(.sc-calendar-review):not(.sc-calendar-over)",
          );
          const box = piece.getBoundingClientRect();
          const edge = cell.getBoundingClientRect();
          const border = Number.parseFloat(getComputedStyle(cell).borderLeftWidth);
          const sides = ["::before", "::after"].map((side) => {
            const layer = getComputedStyle(piece, side);
            if (layer.content === "none") {
              return null;
            }
            const reach = Number.parseFloat(layer.width);
            return {
              // How far it reaches into the day past the day's own edge, the border included.
              into: side === "::before"
                ? box.left + reach - (edge.left + border)
                : edge.right - border - (box.right - reach),
              image: layer.backgroundImage,
            };
          });
          return { fill: getComputedStyle(cell).backgroundColor, sides };
        });
      })()`)) as {
        fill: string;
        sides: [{ into: number; image: string } | null, { into: number; image: string } | null];
      }[];
      const [first, last] = ends as [(typeof ends)[number], (typeof ends)[number]];
      if (width > 640) {
        // The bar begins on the seventeenth and ends on the eighteenth: only the gap between
        // them is crossed, each half in its own day's fill, up to the day's border and no further.
        expect(first.sides[0]).toBeNull();
        expect(last.sides[1]).toBeNull();
        const [, out] = first.sides;
        const [into] = last.sides;
        expect(out?.into).toBeCloseTo(0, 1);
        expect(into?.into).toBeCloseTo(0, 1);
        expect(out?.image).toContain(first.fill);
        expect(into?.image).toContain(last.fill);
        expect(last.fill).not.toBe(first.fill);
      } else {
        // On a phone a bar's day is a ring, and crosses no gap.
        for (const end of ends) {
          expect(end.sides).toEqual([null, null]);
        }
      }
      await page.close();
    });
  }
});
