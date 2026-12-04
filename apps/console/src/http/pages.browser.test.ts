import process from "node:process";
import { type Browser, chromium, type Page, type Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BROWSER_ADMIN,
  type BrowserConsole,
  startBrowserConsole,
} from "../testing/browser-console.js";

// What a page does once the console answered, which a drawing of its markup cannot show: a read
// that failed is said where what was read would stand. The package's tests draw each of these
// states; that a page gets into them is seen here, with the console's answer to one request put
// in its place by the browser.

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

/** A failure the pages have no words of their own for, so that each says what it could not read. */
const FAILED = {
  status: 500,
  contentType: "application/json",
  body: JSON.stringify({ error: { code: "test.unread", message: "The read failed." } }),
};

/**
 * Has the console's answer to some of the page's requests be another, from now on: `answer`
 * where `asked` says so of a request. Answers the way to take it back.
 */
async function answering(
  page: Page,
  asked: (method: string, url: URL) => boolean,
  answer: { readonly status: number; readonly contentType: string; readonly body: string },
): Promise<() => Promise<void>> {
  const handler = async (route: Route) => {
    const request = route.request();
    if (asked(request.method(), new URL(request.url()))) {
      await route.fulfill(answer);
    } else {
      await route.fallback();
    }
  };
  await page.route("**/api/v1/**", handler);
  return () => page.unroute("**/api/v1/**", handler);
}

/** A read of one path, whatever its query. */
const readOf =
  (path: string, also: (url: URL) => boolean = () => true) =>
  (method: string, url: URL): boolean =>
    method === "GET" && url.pathname === path && also(url);

/** What the page's main part says, as text. */
const mainOf = async (page: Page): Promise<string> => (await page.textContent(".sc-main")) ?? "";

describe("a read of a page's own that failed", () => {
  it("is said where what was read would stand, and never left as a wait or as nothing", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "web", name: "Web" });
    const task = (await sent(page, "POST", "/api/v1/projects/web/tasks", {
      title: "Ship the release",
    })) as { readonly id: string; readonly number: number };
    const me = (await sent(page, "GET", "/api/v1/me")) as {
      readonly person: { readonly id: string };
    };

    // The board's archive: the failure in the list's place, and the list once it is read.
    let back = await answering(
      page,
      readOf("/api/v1/projects/web/tasks", (url) => url.searchParams.get("archived") === "true"),
      FAILED,
    );
    await page.goto(`${console_.origin}/projects/web/archive`);
    await page.waitForSelector("text=The archived tasks could not be read.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    expect(await mainOf(page)).not.toContain("Nothing is put away");
    await back();
    await page.reload();
    await page.waitForSelector("text=Nothing is put away");
    expect(await mainOf(page)).not.toContain("could not be read");

    // A project's settings: its rules and the workspace's under them come in one answer.
    back = await answering(page, readOf("/api/v1/projects/web/rules"), FAILED);
    await page.goto(`${console_.origin}/projects/web/settings`);
    await page.waitForSelector("text=The rules could not be read.");
    await expect.poll(() => page.locator("text=The rules could not be read.").count()).toBe(2);
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.reload();
    await page.waitForSelector("text=This project adds no rules of its own");
    expect(await mainOf(page)).not.toContain("could not be read");

    // The workspace's settings: its rules, and who keeps the skills with the notes that wait.
    back = await answering(
      page,
      (method, url) =>
        method === "GET" &&
        (url.pathname === "/api/v1/rules" || url.pathname === "/api/v1/pack-notes"),
      FAILED,
    );
    await page.goto(`${console_.origin}/settings`);
    await page.waitForSelector("text=The rules could not be read.");
    await page.waitForSelector("text=The notes could not be read.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.reload();
    await page.waitForSelector("text=The console's rules always hold here.");
    expect(await mainOf(page)).not.toContain("could not be read");

    // One person's agents, for an administrator.
    back = await answering(page, readOf(`/api/v1/people/${me.person.id}/tokens`), FAILED);
    await page.goto(`${console_.origin}/people/${me.person.id}/agents`);
    await page.waitForSelector("text=The agents could not be read.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.reload();
    await page.waitForSelector("text=No agent is connected");

    // A task's page: the parts read beside the task, named; the task itself is shown.
    const of = `/api/v1/projects/web/tasks/${task.id}`;
    back = await answering(
      page,
      (method, url) =>
        method === "GET" &&
        (url.pathname === `${of}/follow` ||
          url.pathname === `${of}/comments` ||
          (url.pathname === "/api/v1/projects/web/events" && url.searchParams.has("task"))),
      FAILED,
    );
    await page.goto(`${console_.origin}/projects/web/tasks/${task.number}`);
    await page.waitForSelector(
      "text=Some of this task could not be read: its notifications, the discussion, what happened.",
    );
    expect(await mainOf(page)).toContain("Ship the release");
    await back();
    await page.reload();
    await page.waitForSelector("text=What happened");
    expect(await mainOf(page)).not.toContain("could not be read");

    await page.context().close();
  });
});
