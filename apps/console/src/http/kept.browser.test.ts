import process from "node:process";
import { type Browser, chromium, type Page, type Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BROWSER_ADMIN,
  type BrowserConsole,
  startBrowserConsole,
} from "../testing/browser-console.js";

// What the pages show is kept current (ADR-0304), seen where it was found wanting: the number
// beside My decisions and the list on its page, which two reads answer. They agree after the
// person hands their decision on in the window, after the read that follows fails, while an
// older read is still on its way, and after the decision is handed on from somewhere else.
// The network is the browser's own, failed and held by the test as a bad one fails and holds.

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

/**
 * Sends the console something as the person signed in on the page, and answers what it said.
 * Sent beside the console's own client, the page hears nothing of it: to the page it is done
 * elsewhere, as in another window, by the command or in a messenger.
 */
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

/** The number beside My decisions in the navigation; none shown is none waiting. */
const tabCount = async (page: Page): Promise<number> => {
  const count = page.locator('a.sc-tab[href="/decisions"] .sc-nav-count');
  return (await count.count()) === 0 ? 0 : Number(await count.first().textContent());
};
const waiting = (page: Page) => page.locator('section[aria-label="Waiting for you"]');
/** How many decisions the page lists as waiting for the person. */
const listed = async (page: Page): Promise<number> =>
  Number(await waiting(page).locator("h2 .sc-column-count").textContent());

/** Hands a decision that waits for the person on to another, in the form on its card. */
async function handOn(page: Page, question: string, to: string): Promise<void> {
  const card = waiting(page).locator("article", { hasText: question });
  await card.getByRole("button", { name: "Change who decides" }).click();
  await card.getByRole("button", { name: /^Remove: / }).click();
  await card.getByLabel("Add a person").fill(to);
  await card
    .getByRole("option", { name: new RegExp(to, "i") })
    .first()
    .click();
  await card.getByRole("button", { name: "Save" }).click();
}

interface Prepared {
  readonly page: Page;
  /** How many decisions waited for the person before this one was handed on. */
  readonly before: number;
  readonly decision: string;
  readonly bob: string;
}

/** A project of its own with bob in it and one decision that waits for the person, who is on My decisions. */
async function prepared(key: string, question: string): Promise<Prepared> {
  const page = await signedIn(BROWSER_ADMIN);
  await sent(page, "POST", "/api/v1/projects", { key, name: key });
  const people = (await sent(page, "GET", "/api/v1/people")) as {
    readonly items: readonly { readonly id: string; readonly login: string }[];
  };
  const bob = people.items.find((person) => person.login === "bob")?.id ?? "";
  await sent(page, "POST", `/api/v1/projects/${key}/members`, { personId: bob });
  const decision = (await sent(page, "POST", `/api/v1/projects/${key}/decisions`, {
    question,
    options: [{ label: "Yes" }, { label: "No" }],
  })) as { readonly id: string };
  await page.goto(`${console_.origin}/decisions`);
  await waiting(page).locator("article", { hasText: question }).waitFor();
  const before = await listed(page);
  await expect.poll(() => tabCount(page), { timeout: 10_000 }).toBe(before);
  return { page, before, decision: decision.id, bob };
}

/** The tab's number and the page's list, once both say `count`, and still a moment later. */
async function agreeOn(page: Page, count: number): Promise<void> {
  await expect
    .poll(async () => [await tabCount(page), await listed(page)], { timeout: 15_000 })
    .toEqual([count, count]);
  await page.waitForTimeout(1_000);
  expect([await tabCount(page), await listed(page)]).toEqual([count, count]);
}

describe("the number beside My decisions and the list on its page", () => {
  it("agree once the person handed their decision on in the window", async () => {
    const { page, before } = await prepared("handed", "Handed on here?");
    await handOn(page, "Handed on here?", "bob");
    await agreeOn(page, before - 1);
    await page.context().close();
  });

  it("agree where the read of who is signed in failed after it: it is asked again", async () => {
    const { page, before } = await prepared("failed", "Read fails after?");
    let failed = 0;
    await page.route(
      "**/api/v1/me",
      async (route: Route) => {
        failed += 1;
        await route.abort("failed");
      },
      { times: 1 },
    );
    await handOn(page, "Read fails after?", "bob");
    await agreeOn(page, before - 1);
    expect(failed).toBe(1);
    await page.context().close();
  });

  it("agree while an older read of who is signed in is still on its way, and after it arrives", async () => {
    const { page, before } = await prepared("late", "Older read late?");
    // The bell's opening is followed by a read of who is signed in, which the console answers
    // at once, one decision waiting, and which is held on its way back, as a slow network
    // holds it.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let caught = false;
    let arrived = false;
    await page.route(
      "**/api/v1/me",
      async (route: Route) => {
        const response = await route.fetch();
        caught = true;
        await held;
        // Given up by the page meanwhile, it has nobody to arrive at.
        await route.fulfill({ response }).catch(() => undefined);
        arrived = true;
      },
      { times: 1 },
    );
    await page.locator('summary[title="Notifications"]').click();
    await expect.poll(() => caught, { timeout: 10_000 }).toBe(true);
    await page.keyboard.press("Escape");
    await handOn(page, "Older read late?", "bob");
    await agreeOn(page, before - 1);
    release();
    await expect.poll(() => arrived, { timeout: 10_000 }).toBe(true);
    await agreeOn(page, before - 1);
    await page.context().close();
  });

  it("agree when the person comes back to a window whose decision was handed on elsewhere", async () => {
    const { page, before, decision, bob } = await prepared("elsewhere", "Handed on elsewhere?");
    // The window goes out of view, as a tab in the background is.
    // Said to the page as a script: this workspace's types know no document.
    const seen = (state: "hidden" | "visible") =>
      page.evaluate(`(() => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => "${state}",
        });
        document.dispatchEvent(new Event("visibilitychange"));
      })()`);
    await seen("hidden");
    const asked: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (request.method() === "GET" && url.pathname.startsWith("/api/v1/")) {
        asked.push(url.pathname);
      }
    });
    await sent(page, "PUT", `/api/v1/projects/elsewhere/decisions/${decision}/deciders`, {
      deciderIds: [bob],
    });
    // Nothing tells the window, and out of view it asks nothing.
    await page.waitForTimeout(1_500);
    expect(asked).toEqual([]);
    expect([await tabCount(page), await listed(page)]).toEqual([before, before]);
    await seen("visible");
    await agreeOn(page, before - 1);
    expect(asked).toContain("/api/v1/me");
    expect(asked).toContain("/api/v1/decisions");
    await page.context().close();
  });
});
