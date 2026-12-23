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
// older read is still on its way, and after the decision is handed on from somewhere else,
// whether the window was out of view meanwhile, on another page, or behind a proxy that lets
// nothing of its stream of names through (ADR-0316). A read that failed as a page opened is
// tried again with nothing pressed, and a session that ended somewhere else leaves the page,
// and what is being written on it, where it is.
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

/**
 * Takes the window out of view, as a tab in the background is, or brings it back.
 * Said to the page as a script: this workspace's types know no document.
 */
const inView = (page: Page, state: "hidden" | "visible") =>
  page.evaluate(`(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "${state}",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  })()`);

/** What the page asks the console for from here on, by path. */
function reads(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname.startsWith("/api/v1/")) {
      asked.push(url.pathname);
    }
  });
  return asked;
}

/**
 * Fails the first read of each address that `glob` matches, as a network that drops fails it,
 * and holds every later one until it is let go: the page is seen as it stands in between.
 * Answers how many it failed, and the way to let the held ones go.
 */
async function failingOnce(
  page: Page,
  glob: string,
): Promise<{ readonly failed: () => number; readonly letGo: () => void }> {
  const met = new Set<string>();
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(glob, async (route: Route) => {
    const address = route.request().url();
    if (!met.has(address)) {
      met.add(address);
      await route.abort("failed");
      return;
    }
    await held;
    // Given up by the page meanwhile, it has nobody to go on for.
    await route.continue().catch(() => undefined);
  });
  return { failed: () => met.size, letGo };
}

/** The number beside My decisions in the navigation; none shown is none waiting. */
const tabCount = async (page: Page): Promise<number> => {
  // Read in one asking. Counted and then read, a number that went in between is waited for
  // until the test gives up, with the last answer it had: the page right, and the test wrong.
  const [count] = await page.locator('a.sc-tab[href="/decisions"] .sc-nav-count').allTextContents();
  return count === undefined ? 0 : Number(count);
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
    await inView(page, "hidden");
    const asked = reads(page);
    await sent(page, "PUT", `/api/v1/projects/elsewhere/decisions/${decision}/deciders`, {
      deciderIds: [bob],
    });
    // Told or not, a window out of view asks nothing.
    await page.waitForTimeout(1_500);
    expect(asked).toEqual([]);
    expect([await tabCount(page), await listed(page)]).toEqual([before, before]);
    await inView(page, "visible");
    await agreeOn(page, before - 1);
    expect(asked).toContain("/api/v1/me");
    expect(asked).toContain("/api/v1/decisions");
    await page.context().close();
  });

  it("agree on another page and as this one opens, after the decision was handed on elsewhere", async () => {
    const { page, before, decision, bob } = await prepared("opened", "Handed on, then opened?");
    await page.locator('a.sc-tab[href="/"]').click();
    await page.waitForURL((url) => url.pathname === "/");
    await sent(page, "PUT", `/api/v1/projects/opened/decisions/${decision}/deciders`, {
      deciderIds: [bob],
    });
    // The window is told by name, and the number is another long before the beat, half a minute on.
    await expect.poll(() => tabCount(page), { timeout: 10_000 }).toBe(before - 1);
    await page.locator('a.sc-tab[href="/decisions"]').click();
    await page.waitForURL((url) => url.pathname === "/decisions");
    await expect
      .poll(
        async () => [
          await tabCount(page),
          await waiting(page).locator("article", { hasText: "Handed on, then opened?" }).count(),
        ],
        { timeout: 5_000 },
      )
      .toEqual([before - 1, 0]);
    await page.context().close();
  });

  it("agree behind a proxy that never lets the stream of names through, by the beat", async () => {
    const { page, before, decision, bob } = await prepared("buffered", "Handed on, never told?");
    let held = 0;
    await page.route("**/api/v1/changes*", () => {
      held += 1;
    });
    await page.clock.install();
    await page.reload();
    await waiting(page).locator("article", { hasText: "Handed on, never told?" }).waitFor();
    await agreeOn(page, before);
    expect(held).toBeGreaterThan(0);
    await sent(page, "PUT", `/api/v1/projects/buffered/decisions/${decision}/deciders`, {
      deciderIds: [bob],
    });
    await page.waitForTimeout(1_500);
    expect([await tabCount(page), await listed(page)]).toEqual([before, before]);
    await page.clock.fastForward(30_000);
    await agreeOn(page, before - 1);
    await page.context().close();
  });
});

describe("a read that failed as a page opened", () => {
  it("is tried again with nothing pressed: My decisions lists what waits once the console answers", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "first", name: "first" });
    await sent(page, "POST", "/api/v1/projects/first/decisions", {
      question: "Listed after a failure?",
      options: [{ label: "Yes" }, { label: "No" }],
    });
    // Every part of the page fails at its first read, the waiting ones and the record alike.
    // The page is opened from another one: opened with the console, its parts are asked for
    // before the page is there, and asked for once more by the page itself.
    const network = await failingOnce(page, "**/api/v1/decisions?*");
    await page.locator('a.sc-tab[href="/decisions"]').click();
    await page.getByRole("alert").getByText("The console could not be reached.").waitFor();
    await expect.poll(() => network.failed(), { timeout: 5_000 }).toBe(4);
    expect(await waiting(page).count()).toBe(0);
    network.letGo();
    await waiting(page).locator("article", { hasText: "Listed after a failure?" }).waitFor();
    // What the page said of the read that failed is said no more.
    await expect.poll(() => page.getByRole("alert").count(), { timeout: 5_000 }).toBe(0);
    await agreeOn(page, await listed(page));
    await page.context().close();
  });

  it("is tried again with nothing pressed as the console opens: the pages stand once it answers", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    // Once the pages stand: a read still on its way as the window is opened again is given
    // up with the page that asked, which is no failure of the console's.
    await page.locator('a.sc-tab[href="/decisions"]').waitFor();
    const network = await failingOnce(page, "**/api/v1/people");
    await page.reload();
    // The read is said, with the way to try it; the console tries by itself meanwhile.
    const said = page.getByRole("alert");
    await said.getByText("The console could not be reached", { exact: true }).waitFor();
    await said.getByRole("button", { name: "Try again" }).waitFor();
    expect(network.failed()).toBe(1);
    expect(await page.locator('a.sc-tab[href="/decisions"]').count()).toBe(0);
    network.letGo();
    await page.locator('a.sc-tab[href="/decisions"]').waitFor();
    expect(await page.getByRole("alert").count()).toBe(0);
    // No page waits on the workspace for good.
    expect(await page.getByText("Loading the workspace").count()).toBe(0);
    await page.context().close();
  });
});

describe("a window whose session ended somewhere else", () => {
  it("keeps what the person was writing, says so, and leads them to sign in", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "typed", name: "typed" });
    const task = (await sent(page, "POST", "/api/v1/projects/typed/tasks", {
      title: "Talk the plan over",
    })) as { readonly number: number };
    const address = `/projects/typed/tasks/${task.number}`;
    await page.goto(`${console_.origin}${address}`);
    const comment = page.getByRole("textbox", { name: "Write a comment" });
    await comment.fill("Half a thought, not sent yet.");
    // The session ends beside the console's own client, as signing out in another tab ends
    // it; the window learns of it at its next read of who is signed in, here on its return
    // to view.
    await inView(page, "hidden");
    await sent(page, "POST", "/auth/logout");
    await inView(page, "visible");
    const told = page.locator(".sc-signed-out");
    await told.getByText("You are signed out").waitFor();
    await told.getByText("Copy what you were writing, then sign in again.").waitFor();
    // The page is the one it was, with what was typed into it.
    expect(await comment.inputValue()).toBe("Half a thought, not sent yet.");
    expect(await page.getByText("Talk the plan over").count()).toBeGreaterThan(0);
    expect(await page.locator("a.sc-sign-in-button").count()).toBe(0);
    // Nothing is asked behind it: not at its next return to view either.
    const asked = reads(page);
    await inView(page, "hidden");
    await inView(page, "visible");
    await page.waitForTimeout(1_000);
    expect(asked.filter((path) => path === "/api/v1/me")).toEqual([]);
    expect(await comment.inputValue()).toBe("Half a thought, not sent yet.");
    // It stays in reach over a wide page, and on a phone covers nothing of what is written in.
    const place = () =>
      told.evaluate((element) => {
        const { getComputedStyle } = globalThis as unknown as {
          getComputedStyle(of: unknown): { readonly position: string };
        };
        return getComputedStyle(element).position;
      });
    expect(await place()).toBe("sticky");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await place()).toBe("static");
    await page.setViewportSize({ width: 1280, height: 900 });
    // The way on is the sign-in, which leads back to this page.
    await told.getByRole("button", { name: "Sign in" }).click();
    const way = page.locator("a.sc-sign-in-button").first();
    await way.waitFor();
    expect(await way.getAttribute("href")).toContain(encodeURIComponent(address));
    expect(await page.locator(".sc-signed-out").count()).toBe(0);
    await page.context().close();
  });
});
