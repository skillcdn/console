import process from "node:process";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BROWSER_ADMIN,
  type BrowserConsole,
  startBrowserConsole,
} from "../testing/browser-console.js";

// What the pages read of what grows with time: the runs, the decisions, what happened to a task.
// A project's pages never read all of it at once, and a page reads again what changed for it
// alone. Seen by the requests the browser makes, which a drawing of the markup cannot show.

let console_: BrowserConsole;
let browser: Browser;

beforeAll(async () => {
  console_ = await startBrowserConsole({
    databaseUrl: process.env.TEST_DATABASE_URL,
    env: process.env,
  });
  browser = await chromium.launch();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await console_?.close();
});

async function signedIn(person: string): Promise<Page> {
  const context = await browser.newContext({
    locale: "en-US",
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(console_.signInUrl(person));
  await page.waitForURL((url) => url.origin === console_.origin && url.pathname === "/");
  return page;
}

/** Sends the console something as the person signed in on the page, and answers what it said. */
async function sent(page: Page, method: string, path: string, body?: unknown): Promise<unknown> {
  return await page.evaluate(
    async (request) => {
      const response = await fetch(request.path, {
        method: request.method,
        headers: { "content-type": "application/json" },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      });
      return response.status === 204 ? null : response.json();
    },
    { method, path, body },
  );
}

/** The reads of the API the page makes from now on, each by its path and its query. */
function reads(page: Page): URL[] {
  const seen: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname.startsWith("/api/v1/")) {
      seen.push(url);
    }
  });
  return seen;
}

type Made = { readonly id: string; readonly number: number };

describe("a task's runs and decisions", () => {
  it("are read on its page for it alone, and the project's are never read whole", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "grown", name: "Grown" });
    const task = (await sent(page, "POST", "/api/v1/projects/grown/tasks", {
      title: "Ship the notes",
      state: "ready",
    })) as Made;
    const run = (await sent(page, "POST", "/api/v1/projects/grown/runs", {
      taskId: task.id,
      agent: "the-writer",
    })) as { readonly id: string };
    await sent(page, "POST", `/api/v1/projects/grown/runs/${run.id}/reports`, {
      body: "Half of the notes are written.",
    });
    await sent(page, "POST", "/api/v1/projects/grown/decisions", {
      question: "Which week do the notes go out?",
      options: [{ label: "This week" }, { label: "Next week" }],
      taskId: task.id,
    });
    const seen = reads(page);

    await page.goto(`${console_.origin}/projects/grown`);
    await page.locator(".sc-board").waitFor();
    await page.goto(`${console_.origin}/projects/grown/tasks/${task.number}`);
    // The report in its run on the page, and not only the line of the feed that tells of it.
    await page.getByText("Half of the notes are written.", { exact: true }).waitFor();
    await page.locator("text=Which week do the notes go out?").first().waitFor();

    const runsRead = seen.filter((url) => url.pathname === "/api/v1/projects/grown/runs");
    expect(runsRead.length).toBeGreaterThan(0);
    // Every read of the runs is of this task's: the project's own, every run ever made with its
    // reports, is read by no page.
    expect(runsRead.every((url) => url.searchParams.get("task") === task.id)).toBe(true);
    const aboutIt = seen.filter(
      (url) =>
        url.pathname === "/api/v1/projects/grown/decisions" &&
        url.searchParams.get("task") === task.id,
    );
    expect(aboutIt.length).toBeGreaterThan(0);
    await page.context().close();
  });

  it("keep their page current however much happened in the project, and are read again only for what happened to it", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "busy", name: "Busy" });
    const watched = (await sent(page, "POST", "/api/v1/projects/busy/tasks", {
      title: "Read the proofs",
      state: "ready",
    })) as Made;
    const other = (await sent(page, "POST", "/api/v1/projects/busy/tasks", {
      title: "Count the pages",
      state: "ready",
    })) as Made;
    // A feed of a page's worth and more before the page is opened, and as much while it is:
    // the page holds the newest two hundred of the project's events, and then some.
    const retitle = async (times: number, from: number) => {
      for (let step = 0; step < times; step += 1) {
        await sent(page, "PATCH", `/api/v1/projects/busy/tasks/${other.id}`, {
          title: `Count the pages, ${from + step}`,
        });
      }
    };
    await retitle(110, 0);
    await page.goto(`${console_.origin}/projects/busy/tasks/${watched.number}`);
    await page.locator('form[aria-label="Write a comment"]').waitFor();
    const seen = reads(page);
    // Fewer at a time than one read of the page brings it: further behind than that, it would
    // not know what it missed, and would read what it shows of this task once more.
    for (const from of [110, 165]) {
      await retitle(55, from);
      // The time for the page to be told, and for the reads that follow it, a pace apart.
      await page.waitForTimeout(3_500);
    }
    // What happened to another task read nothing of this one again.
    const commentsOf = `/api/v1/projects/busy/tasks/${watched.id}/comments`;
    expect(seen.filter((url) => url.pathname === commentsOf)).toEqual([]);

    // A word written on it elsewhere shows on its page, with no reload.
    await sent(page, "POST", commentsOf, { body: "The proofs are back from the printer." });
    await page
      .locator(".sc-comment >> text=The proofs are back from the printer.")
      .waitFor({ timeout: 10_000 });
    await page.context().close();
  });
});

describe("a page that reads by itself, as the project's feed goes on", () => {
  it("reads again past the two hundred events the feed keeps: the archive", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "kept", name: "Kept" });
    const busy = (await sent(page, "POST", "/api/v1/projects/kept/tasks", {
      title: "Keep busy",
      state: "ready",
    })) as Made;
    const closed = (await sent(page, "POST", "/api/v1/projects/kept/tasks", {
      title: "Put the old notes away",
      state: "done",
    })) as Made;
    const retitle = async (times: number, from: number) => {
      for (let step = 0; step < times; step += 1) {
        await sent(page, "PATCH", `/api/v1/projects/kept/tasks/${busy.id}`, {
          title: `Keep busy, ${from + step}`,
        });
      }
    };
    // The feed the page opens with is the newest hundred; as many again while it is open fill
    // the two hundred it keeps, and what comes after leaves its length as it was.
    await retitle(110, 0);
    await page.goto(`${console_.origin}/projects/kept/archive`);
    await page.locator("text=Nothing is put away").waitFor();
    await retitle(110, 110);
    await sent(page, "POST", `/api/v1/projects/kept/tasks/${closed.id}/archive`);
    await page.locator("text=Put the old notes away").waitFor({ timeout: 10_000 });
    await page.context().close();
  });
});

describe("the record of a project's decisions", () => {
  it("is read a page at a time, with how many it holds, and a decision answered by itself", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "record", name: "Record" });
    const raised: { readonly id: string }[] = [];
    for (let n = 1; n <= 25; n += 1) {
      raised.push(
        (await sent(page, "POST", "/api/v1/projects/record/decisions", {
          question: `Question ${n}?`,
          options: [{ label: "Yes" }, { label: "No" }],
        })) as { readonly id: string },
      );
    }
    // Twenty-three answered, the first of them first: the record holds them newest first.
    for (const decision of raised.slice(0, 23)) {
      await sent(page, "POST", `/api/v1/projects/record/decisions/${decision.id}/answer`, {
        option: "1",
      });
    }
    const seen = reads(page);

    await page.goto(`${console_.origin}/projects/record/decisions`);
    const record = page.locator("ol.sc-decision-record");
    await record.waitFor();
    expect(await record.locator("li").count()).toBe(20);
    await page.locator(".sc-pager-range >> text=1-20 of 23").waitFor();
    expect(await page.locator("article.sc-decision").count()).toBe(2);
    const listed = seen.filter((url) => url.pathname === "/api/v1/projects/record/decisions");
    // The decisions that wait, whole; the record a page at a time; never every decision at once.
    expect(listed.every((url) => url.searchParams.has("open"))).toBe(true);
    expect(
      listed.some(
        (url) =>
          url.searchParams.get("open") === "false" &&
          url.searchParams.get("limit") === "20" &&
          url.searchParams.get("offset") === "0",
      ),
    ).toBe(true);

    // The next page is the next twenty, read when it is turned to.
    await page.locator("nav.sc-pager >> text=Next page").click();
    await page.waitForURL((url) => url.search === "?page=2");
    await page.locator(".sc-pager-range >> text=21-23 of 23").waitFor();
    expect(await record.locator("li").count()).toBe(3);
    expect(
      seen.some(
        (url) =>
          url.pathname === "/api/v1/projects/record/decisions" &&
          url.searchParams.get("offset") === "20",
      ),
    ).toBe(true);

    // A page past the end is the last.
    await page.goto(`${console_.origin}/projects/record/decisions?page=9`);
    await page.waitForURL((url) => url.search === "?page=2");
    await page.locator(".sc-pager-range >> text=21-23 of 23").waitFor();

    // A decision answered is read on its own page by itself, with its answer.
    const answered = raised[0]?.id ?? "";
    await page.goto(`${console_.origin}/projects/record/decisions/${answered}`);
    await page.locator("article.sc-decision >> text=Question 1?").waitFor();
    expect(
      seen.some((url) => url.pathname === `/api/v1/projects/record/decisions/${answered}`),
    ).toBe(true);
    // And one that is not there is said to be none.
    await page.goto(
      `${console_.origin}/projects/record/decisions/0199c4d8-0000-7000-8000-00000000ffff`,
    );
    await page.locator("text=No such decision").waitFor();
    await page.context().close();
  });
});

describe("a person's own decisions (ADR-0291)", () => {
  it("are read as lists of their own, each counted by itself and read on where it has more", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "own", name: "Own" });
    const raised: { readonly id: string }[] = [];
    for (let n = 1; n <= 23; n += 1) {
      raised.push(
        (await sent(page, "POST", "/api/v1/projects/own/decisions", {
          question: `Mine ${n}?`,
          options: [{ label: "Yes" }, { label: "No" }],
        })) as { readonly id: string },
      );
    }
    // All but the last answered: more than a page of the record, and one that waits.
    for (const decision of raised.slice(0, 22)) {
      await sent(page, "POST", `/api/v1/projects/own/decisions/${decision.id}/answer`, {
        option: "1",
      });
    }
    // How many the console counts of each list, whatever the tests before left.
    const counted = async (query: string) =>
      ((await sent(page, "GET", `/api/v1/decisions?${query}&limit=1`)) as { total: number }).total;
    const waiting = await counted("open=true");
    const asked = await counted("raised=true&open=true");
    const answered = [await counted("open=false"), await counted("raised=true&open=false")];
    const first = answered.map((count) => Math.min(count, 20));
    const step = answered.map((count, at) => Math.min(count - (first[at] ?? 0), 20));
    const sum = (numbers: readonly number[]) => numbers.reduce((total, one) => total + one, 0);
    expect(sum(step)).toBeGreaterThan(0);
    const seen = reads(page);

    await page.goto(`${console_.origin}/decisions`);
    const part = (label: string) => page.locator(`section[aria-label="${label}"]`);
    const rows = part("The record").locator("ol.sc-decision-record > li");
    await rows.first().waitFor();
    // Each part's number is how many there are of it, and the record shows a page of each kind.
    const numberOf = async (label: string) =>
      Number(await part(label).locator("h2 .sc-column-count").textContent());
    expect(await numberOf("Waiting for you")).toBe(waiting);
    expect(await numberOf("Asked of others")).toBe(asked);
    expect(await numberOf("The record")).toBe(sum(answered));
    expect(await rows.count()).toBe(sum(first));
    // Every read says which list it is of: none reads what waits and the answered together.
    const listed = () => seen.filter((url) => url.pathname === "/api/v1/decisions");
    expect(listed().length).toBeGreaterThanOrEqual(4);
    expect(listed().every((url) => url.searchParams.has("open"))).toBe(true);
    // Where no more wait than are shown, the part has no way to more.
    if (waiting <= 20) {
      expect(await part("Waiting for you").locator(".sc-show-more button").count()).toBe(0);
    }
    if (asked <= 20) {
      expect(await part("Asked of others").locator(".sc-show-more button").count()).toBe(0);
    }

    // The record's way to more is under the record, says what a press reads of what is left,
    // and reads on in the answered alone.
    const more = part("The record").locator(".sc-show-more button");
    expect(await more.textContent()).toBe(
      `Show ${sum(step)} more of ${sum(answered) - sum(first)}`,
    );
    await more.click();
    await expect.poll(() => rows.count(), { timeout: 10_000 }).toBe(sum(first) + sum(step));
    const readOn = listed().filter((url) => url.searchParams.get("offset") === "20");
    expect(readOn.length).toBeGreaterThan(0);
    expect(readOn.every((url) => url.searchParams.get("open") === "false")).toBe(true);
    expect(await numberOf("The record")).toBe(sum(answered));
    await page.context().close();
  });
});

describe("what happened to a task", () => {
  it("is read from its newest page, the earlier when asked, and what follows as it is heard of", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "lived", name: "Lived" });
    const task = (await sent(page, "POST", "/api/v1/projects/lived/tasks", {
      title: "Keep the notes",
      state: "ready",
    })) as Made;
    // More than a page of what happened to it: its making and a hundred and twenty changes.
    for (let step = 1; step <= 120; step += 1) {
      await sent(page, "PATCH", `/api/v1/projects/lived/tasks/${task.id}`, {
        title: `Keep the notes, ${step}`,
      });
    }
    const seen = reads(page);
    const historyReads = () =>
      seen.filter(
        (url) =>
          url.pathname === "/api/v1/projects/lived/events" &&
          url.searchParams.get("task") === task.id,
      );

    await page.goto(`${console_.origin}/projects/lived/tasks/${task.number}`);
    const history = page.locator('section.sc-task-section[aria-label="What happened"]');
    await history.waitFor();
    // One read: the newest page, as long as the feed's step, never the whole of it page after page.
    expect(
      historyReads().map((url) => [url.searchParams.get("latest"), url.searchParams.get("limit")]),
    ).toEqual([["true", "50"]]);

    // One way to more, which says how many happened before what is shown, as the console
    // counts them (ADR-0275), and reads the page before it with each press: the button waits
    // while the page is on its way, so that it is read once.
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const before = (url: URL) =>
      url.pathname === "/api/v1/projects/lived/events" && url.searchParams.has("before");
    await page.route(
      before,
      async (route) => {
        await answered;
        await route.continue();
      },
      { times: 1 },
    );
    const press = history.locator("button >> text=Show 50 more of 71");
    await press.click();
    await expect.poll(() => press.isDisabled()).toBe(true);
    expect(historyReads()).toHaveLength(2);
    answer();
    await expect.poll(() => history.locator("li.sc-feed-item").count()).toBe(100);
    expect(historyReads()).toHaveLength(2);
    const back = historyReads()[1];
    expect(back?.searchParams.get("latest")).toBe("true");
    expect(Number(back?.searchParams.get("before"))).toBeGreaterThan(0);
    await history.locator("button >> text=Show 21 more of 21").click();
    await expect.poll(() => historyReads().length).toBe(3);
    // Every one of them now, its making among them, and nothing before it to ask for.
    await expect.poll(() => history.locator("li.sc-feed-item").count()).toBe(121);
    expect(await history.locator(".sc-show-more button").count()).toBe(0);

    // What happens to it now is read after what the page holds, and shown.
    await sent(page, "PATCH", `/api/v1/projects/lived/tasks/${task.id}`, {
      title: "Keep the notes, at last",
    });
    await expect.poll(() => historyReads().length, { timeout: 10_000 }).toBe(4);
    expect(Number(historyReads()[3]?.searchParams.get("after"))).toBeGreaterThan(0);
    await page.context().close();
  });
});

describe("the past sign-ins on the sessions page (ADR-0256)", () => {
  it("are shown ten at a time, the rest when asked", async () => {
    // Twelve browsers signed in as one person, then ended from a thirteenth.
    const browsers: Page[] = [];
    for (let n = 0; n < 12; n += 1) {
      browsers.push(await signedIn("carol"));
    }
    const page = await signedIn("carol");
    await sent(page, "DELETE", "/api/v1/sessions/others");
    for (const one of browsers) {
      await one.context().close();
    }

    await page.goto(`${console_.origin}/settings/sessions`);
    const past = page.locator('ul[aria-label="Your past sign-ins"] > li');
    await past.first().waitFor();
    expect(await past.count()).toBe(10);
    const more = page.locator('section[aria-label="Past sign-ins"] .sc-show-more button');
    // The twelve ended here, and any the fixture's sign-in ended on its way.
    const rest = Number(/^Show (\d+) more of \1$/.exec((await more.textContent()) ?? "")?.[1]);
    expect(rest).toBeGreaterThanOrEqual(2);
    await more.click();
    await expect.poll(() => past.count()).toBe(10 + rest);
    expect(await more.count()).toBe(0);
    await page.context().close();
  });
});
