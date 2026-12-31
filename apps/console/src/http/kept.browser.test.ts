import process from "node:process";
import type { Page, Route } from "playwright";
import { describe, expect, it } from "vitest";
import { browserOn, holding, reads, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";
import { tinyPng } from "../testing/picture-bytes.js";

// What the pages show is kept current (ADR-0304), seen where it was found wanting: the number
// beside My decisions and the list on its page, which two reads answer. They agree after the
// person hands their decision on in the window, after the read that follows fails, while an
// older read is still on its way, and after the decision is handed on from somewhere else,
// whether the window was out of view meanwhile, on another page, or behind a proxy that lets
// nothing of its stream of names through (ADR-0316). A read that failed as a page opened is
// tried again with nothing pressed, and a session that ended somewhere else leaves the page,
// and what is being written on it, where it is. Another person who signs in at the browser has
// it opened anew for them, and nothing sent from it is done in their name.
// The network is the browser's own, failed and held by the test as a bad one fails and holds.

const { console_, signedIn, signIn } = browserOn(process.env);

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
    const paths = () => asked.map((url) => url.pathname);
    await sent(page, "PUT", `/api/v1/projects/elsewhere/decisions/${decision}/deciders`, {
      deciderIds: [bob],
    });
    // Told or not, a window out of view asks nothing.
    await page.waitForTimeout(1_500);
    expect(paths()).toEqual([]);
    expect([await tabCount(page), await listed(page)]).toEqual([before, before]);
    await inView(page, "visible");
    await agreeOn(page, before - 1);
    expect(paths()).toContain("/api/v1/me");
    expect(paths()).toContain("/api/v1/decisions");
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

describe("the discussion of a task", () => {
  it("stays as the last read of it says, where the answer to an earlier one comes in after", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "talk", name: "talk" });
    const task = (await sent(page, "POST", "/api/v1/projects/talk/tasks", {
      title: "Talk it over",
    })) as { readonly id: string; readonly number: number };
    await page.goto(`${console_.origin}/projects/talk/tasks/${task.number}`);
    const form = page.locator('form[aria-label="Write a comment"]');
    await form.waitFor();
    // What the page read as it opened is behind it.
    await page.waitForTimeout(1_000);
    const comments = `/api/v1/projects/talk/tasks/${task.id}/comments`;
    // The read the page makes after its own comment is answered as things stand then, and that
    // answer is on its way until the test lets it go.
    let letGo: () => void = () => undefined;
    const arrives = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    let held = 0;
    await page.route(`**${comments}`, async (route: Route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      held += 1;
      const first = held === 1;
      const answer = await route.fetch();
      if (first) {
        await arrives;
      }
      await route.fulfill({ response: answer }).catch(() => undefined);
    });
    await form.locator("textarea").fill("Said here.");
    await form.locator('button[type="submit"]').click();
    const said = (words: string) => page.locator(`.sc-comment >> text=${words}`);
    await said("Said here.").waitFor();
    await sent(page, "POST", comments, { body: "Said elsewhere." });
    await said("Said elsewhere.").waitFor();
    letGo();
    await page.waitForTimeout(1_000);
    expect(held).toBeGreaterThan(1);
    expect([await said("Said here.").count(), await said("Said elsewhere.").count()]).toEqual([
      1, 1,
    ]);
    await page.context().close();
  });

  it("is the one of the task the page is on, where a comment on another is taken after the page went on", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "apart", name: "apart" });
    const tasks = "/api/v1/projects/apart/tasks";
    type Made = { readonly id: string; readonly number: number };
    const whole = (await sent(page, "POST", tasks, { title: "The whole" })) as Made;
    const part = (await sent(page, "POST", tasks, {
      title: "A part of it",
      parentId: whole.id,
    })) as Made;
    await sent(page, "POST", `${tasks}/${whole.id}/comments`, { body: "Said of the whole." });
    await sent(page, "POST", `${tasks}/${part.id}/comments`, { body: "Said of the part." });
    const address = (task: Made) => `/projects/apart/tasks/${task.number}`;
    await page.goto(`${console_.origin}${address(whole)}`);
    const said = (words: string) => page.locator(`.sc-comment >> text=${words}`);
    await said("Said of the whole.").waitFor();

    // The comment's own answer, and what the console says of the part, wait for the test.
    const held = async (path: string, method: string) => {
      let letGo: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        letGo = resolve;
      });
      await page.route(`**${path}`, async (route: Route) => {
        if (route.request().method() === method) {
          await gate;
        }
        await route.continue().catch(() => undefined);
      });
      return letGo;
    };
    const taken = await held(`${tasks}/${whole.id}/comments`, "POST");
    const answered = await held(`${tasks}/${part.id}/comments`, "GET");
    const form = page.locator('form[aria-label="Write a comment"]');
    await form.locator("textarea").fill("One more of the whole.");
    await form.locator('button[type="submit"]').click();
    await page
      .locator(`.sc-main a[href="${address(part)}"]`)
      .first()
      .click();
    await page.waitForURL((url) => url.pathname === address(part));
    await page.waitForSelector(".sc-main >> text=A part of it");

    const reply = page.waitForResponse((answer) => answer.request().method() === "POST");
    taken();
    await reply;
    await page.waitForTimeout(300);
    answered();
    await said("Said of the part.").waitFor();
    expect(await said("of the whole.").count()).toBe(0);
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
    const paths = () => asked.map((url) => url.pathname);
    await inView(page, "hidden");
    await inView(page, "visible");
    await page.waitForTimeout(1_000);
    expect(paths()).not.toContain("/api/v1/me");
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

  it("lets them in at the press, where they signed in again in another window by then", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "back", name: "Back again" });
    await page.goto(`${console_.origin}/projects/back/settings`);
    await page.getByRole("heading", { name: "Settings" }).first().waitFor();
    await inView(page, "hidden");
    await sent(page, "POST", "/auth/logout");
    await inView(page, "visible");
    const told = page.locator(".sc-signed-out");
    await told.waitFor();
    const second = await page.context().newPage();
    await signIn(second, BROWSER_ADMIN);
    // The page stays as it is until the person says so, with whatever they were writing.
    expect(await told.count()).toBe(1);
    await told.getByRole("button", { name: "Sign in" }).click();
    await told.waitFor({ state: "detached" });
    await page.locator(".sc-header", { hasText: "Back again" }).waitFor();
    await page.getByRole("heading", { name: "Settings" }).first().waitFor();
    expect(await page.locator("a.sc-sign-in-button").count()).toBe(0);
    await page.context().close();
  });
});

describe("what the head says wherever a page is scrolled to", () => {
  /** A task with a discussion longer than a phone, open halfway down with a comment begun. */
  const halfway = async (page: Page, key: string) => {
    await sent(page, "POST", "/api/v1/projects", { key, name: key });
    await sent(page, "POST", `/api/v1/projects/${key}/tasks`, { title: "A long talk" });
    for (let at = 0; at < 8; at += 1) {
      await sent(page, "POST", `/api/v1/projects/${key}/tasks/1/comments`, {
        body: `Thought ${at}: ${"what was said of it, at some length. ".repeat(8)}`,
      });
    }
    await page.goto(`${console_.origin}/projects/${key}/tasks/1`);
    const comment = page.getByRole("textbox", { name: "Write a comment" });
    await comment.fill("Half a thought, not sent yet.");
    await page.evaluate(`window.scrollTo({ top: 900, behavior: "instant" })`);
    return comment;
  };
  const mark = (page: Page) => page.locator('.sc-header [role="status"] summary');
  /** That the mark is seen where the page stands now, in the head, beside the whole name of the project. */
  const seen = async (page: Page) => {
    await mark(page).waitFor();
    const at = await page.evaluate(`(() => {
      const mark = document.querySelector('.sc-header [role="status"] summary').getBoundingClientRect();
      const head = document.querySelector(".sc-header").getBoundingClientRect();
      const project = document.querySelector(".sc-header .sc-crumb:last-of-type .sc-crumb-link");
      const root = document.documentElement;
      return {
        scrolled: window.scrollY > 0,
        inTheHead: mark.top >= 0 && mark.left >= 0 && mark.right <= root.clientWidth && mark.bottom <= head.bottom,
        named: project.scrollWidth <= project.clientWidth,
        widened: root.scrollWidth > root.clientWidth,
      };
    })()`);
    expect(at).toEqual({ scrolled: true, inTheHead: true, named: true, widened: false });
  };

  it("is that the console moved to a new version, which a press loads and nothing else does", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.setViewportSize({ width: 390, height: 844 });
    // The version the console says it is, its own until it is updated. Its stream ends behind each
    // greeting and is opened again, as one does whose console is started anew: a stream that goes
    // on says nothing of a version.
    let version: string | undefined;
    await page.route("**/api/v1/me", async (route) => {
      const answer = await route.fetch();
      const me = (await answer.json()) as { readonly console: object };
      const later = version === undefined ? {} : { version };
      await route.fulfill({
        response: answer,
        json: { ...me, console: { ...me.console, ...later } },
      });
    });
    await page.route("**/api/v1/changes*", (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        body: `event: hello\ndata: ${JSON.stringify({ names: [], version })}\n\n`,
      }),
    );
    const comment = await halfway(page, "moved");
    expect(await mark(page).count()).toBe(0);
    // The console is updated under the open page: who is signed in and the stream both say so.
    version = "99.0.0";
    await page.evaluate("window.openedBefore = true");
    await comment.focus();
    await page.evaluate(`window.scrollTo({ top: 900, behavior: "instant" })`);
    await inView(page, "hidden");
    await inView(page, "visible");
    await seen(page);
    expect(await mark(page).textContent()).toBe("New version");
    // Whoever is typing types on: neither their words nor their place in them is taken.
    await page.keyboard.type(" Going on.");
    expect(await comment.inputValue()).toBe("Half a thought, not sent yet. Going on.");
    // It is there on another page as well, and still this one, until it is asked for.
    await mark(page).click();
    const open = page.getByRole("button", { name: "Open the new version" });
    await open.waitFor();
    expect(await page.evaluate("window.openedBefore")).toBe(true);
    await open.click();
    await expect.poll(() => page.evaluate("window.openedBefore")).toBeUndefined();
    await page.getByRole("heading", { name: "A long talk" }).waitFor();
    // Opened on that version, the page has nothing to say of it.
    expect(await mark(page).count()).toBe(0);
    await page.context().close();
  });

  it("is said of a later version alone, once and until it is opened, while servers of two versions answer in turn", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    // A stream that never comes: who is signed in says the version by itself.
    await page.route("**/api/v1/changes*", (route) => route.abort());
    let version = "98.0.0";
    await page.route("**/api/v1/me", async (route) => {
      const answer = await route.fetch();
      const me = (await answer.json()) as { readonly console: object };
      const said = { ...me, console: { ...me.console, version } };
      await route.fulfill({ response: answer, json: said });
    });
    const heard = async (next: string) => {
      version = next;
      const read = page.waitForResponse((response) => response.url().endsWith("/api/v1/me"));
      await inView(page, "hidden");
      await inView(page, "visible");
      await (await read).finished();
      await page.waitForTimeout(200);
    };
    await page.goto(`${console_.origin}/decisions`);
    await page.locator(".sc-header").waitFor();
    // An image put back is no new version.
    await heard("97.0.0");
    expect(await mark(page).count()).toBe(0);
    await heard("99.0.0");
    await mark(page).click();
    const open = page.getByRole("button", { name: "Open the new version" });
    await open.waitFor();
    for (const next of ["98.0.0", "99.0.0", "98.0.0"]) {
      await heard(next);
      expect(await open.isVisible(), next).toBe(true);
    }
    await page.context().close();
  });

  it("is on a phone that the person is signed out, whose words stand at the top of the page", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.setViewportSize({ width: 390, height: 844 });
    const comment = await halfway(page, "ended");
    await inView(page, "hidden");
    await sent(page, "POST", "/auth/logout");
    await inView(page, "visible");
    await seen(page);
    expect(await mark(page).textContent()).toBe("Signed out");
    await mark(page).click();
    await page.locator(".sc-header").getByRole("button", { name: "Sign in" }).waitFor();
    // On a wide page the words themselves stay in sight, and are said once.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(`window.scrollTo({ top: 400, behavior: "instant" })`);
    expect(await mark(page).isVisible()).toBe(false);
    expect(await page.locator(".sc-signed-out").isVisible()).toBe(true);
    expect(await comment.inputValue()).toBe("Half a thought, not sent yet.");
    // Back on a phone what was opened there still is, and leads to the sign-in.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".sc-header").getByRole("button", { name: "Sign in" }).click();
    await page.locator("a.sc-sign-in-button").first().waitFor();
    await page.context().close();
  });
});

describe("a browser at whose other window another person signs in (ADR-0334)", () => {
  /** Whose the page is: the person its head names. */
  const whose = (page: Page) =>
    page.locator('.sc-header summary[aria-label$=": menu"]').getAttribute("aria-label");
  /** A task of a project bob is no member of, and one of a project of the whole workspace. */
  const places = async (page: Page) => {
    for (const [key, visibility] of [
      ["hers", "private"],
      ["ours", "workspace"],
    ]) {
      await sent(page, "POST", "/api/v1/projects", { key, name: `Project ${key}`, visibility });
      await sent(page, "POST", `/api/v1/projects/${key}/tasks`, { title: `A task of ${key}` });
    }
  };

  it("opens the first anew for them at once, with nothing on it of the person before", async () => {
    const first = await signedIn(BROWSER_ADMIN);
    await places(first);
    await first.goto(`${console_.origin}/projects/hers/tasks/1`);
    await first.getByRole("heading", { name: "A task of hers" }).waitFor();
    // Out of view, as a window is while somebody signs in at another, it reads nothing of its own
    // accord that would find it out: it is the other's word that does it.
    await inView(first, "hidden");
    const second = await first.context().newPage();
    await signIn(second, "bob");
    await expect.poll(() => whose(first), { timeout: 5_000 }).toBe("bob: menu");
    await expect.poll(() => first.getByText("A task of hers").count()).toBe(0);
    expect(await first.locator("body").textContent()).not.toContain("Project hers");
    // And back: signed out in one, the other says so at once and stays as it is.
    await second.locator('.sc-header summary[aria-label$=": menu"]').click();
    await second.getByRole("button", { name: "Sign out" }).click();
    await first
      .locator(".sc-signed-out", { hasText: "You are signed out" })
      .waitFor({ timeout: 5_000 });
    await first.context().close();
  });

  it("does nothing in their name that is sent from it, where no word came between the windows", async () => {
    const first = await signedIn(BROWSER_ADMIN);
    // That bob came in is told to whoever administers (ADR-0404), and the window that hears of it
    // reads who it is for: here nothing is to have it read.
    await sent(first, "PUT", "/api/v1/notifications/settings", { kinds: { joined: false } });
    // A browser without the channel, as a window put to sleep hears nothing of it.
    await first.addInitScript("delete globalThis.BroadcastChannel");
    await first.goto(`${console_.origin}/projects/ours/tasks/1`);
    const comment = first.getByRole("textbox", { name: "Write a comment" });
    await comment.fill("Alice's own words.");
    const second = await first.context().newPage();
    await signIn(second, "bob");
    await first.waitForTimeout(500);
    expect(await whose(first)).toBe("Alice Example: menu");
    // Bob may comment here: what is refused is that alice's words be his.
    await first.getByRole("button", { name: "Comment", exact: true }).click();
    await expect.poll(() => whose(first), { timeout: 5_000 }).toBe("bob: menu");
    const written = (await sent(second, "GET", "/api/v1/projects/ours/tasks/1/comments")) as {
      readonly items: readonly unknown[];
    };
    expect(written.items).toEqual([]);
    expect(await comment.inputValue()).toBe("");
    // The window goes on as his.
    await comment.fill("Bob's own words.");
    await first.getByRole("button", { name: "Comment", exact: true }).click();
    await first.locator(".sc-comment", { hasText: "Bob's own words." }).waitFor();
    await first.context().close();
  });

  it("saves a project's name and its mark in one go, with nothing read between the two", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "kept-mark", name: "Kept mark" });
    await page.goto(`${console_.origin}/projects/kept-mark/settings?edit`);
    const form = page.locator(".sc-main form");
    await form.locator("input").first().fill("Kept and marked");
    await form
      .locator('input[type="file"]')
      .setInputFiles({ name: "mark.png", mimeType: "image/png", buffer: Buffer.from(tinyPng()) });
    // The lists read after a write are held: somebody else may sign in at another window before
    // they are in, and a mark sent then would be set in their name.
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    await page.route("**/api/v1/people", async (route) => {
      await held;
      await route.continue();
    });
    const marked = page.waitForResponse(
      (answer) =>
        answer.request().method() === "POST" && answer.url().endsWith("/projects/kept-mark/icon"),
      { timeout: 10_000 },
    );
    await form.locator('button[type="submit"]').click();
    expect((await marked).status()).toBe(200);
    letGo();
    await page.waitForURL((address) => !address.search.includes("edit"));
    await page.context().close();
  });

  it("shows them nothing of what the person before saved, where it is answered once they are in", async () => {
    /** Writes down whether the page says `words` at any moment from now on, however short. */
    const watch = (page: Page, words: string) =>
      page.evaluate(`(() => {
        const words = ${JSON.stringify(words)};
        const says = () => document.body.innerHTML.includes(words);
        window.saidSince = says();
        new MutationObserver(() => {
          window.saidSince ||= says();
        }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      })()`);
    const saves: readonly [string, (page: Page) => Promise<void>, string][] = [
      [
        "a project of hers",
        async (page) => {
          await page.goto(`${console_.origin}/projects/kept-hers/settings?edit`);
          await page.locator(".sc-main form input").first().fill("Nobody else's");
          await page.locator('.sc-main form button[type="submit"]').click();
        },
        "Nobody else's",
      ],
      [
        "her language",
        async (page) => {
          await page.locator('.sc-header summary[aria-label$=": menu"]').click();
          await page.locator('.sc-menu-languages button[lang="en"]').click();
        },
        "Alice Example",
      ],
    ];
    const admin = await signedIn(BROWSER_ADMIN);
    await sent(admin, "POST", "/api/v1/projects", {
      key: "kept-hers",
      name: "Kept hers",
      visibility: "private",
    });
    await admin.context().close();
    for (const [what, save, words] of saves) {
      const first = await signedIn(BROWSER_ADMIN);
      const saved = await holding(first, (method) => method === "PATCH");
      await save(first);
      await saved.went;
      const second = await first.context().newPage();
      await signIn(second, "bob");
      await expect.poll(() => whose(first), { timeout: 5_000 }).toBe("bob: menu");
      await expect
        .poll(() => first.evaluate(`document.body.innerHTML.includes(${JSON.stringify(words)})`))
        .toBe(false);
      await watch(first, words);
      await saved.letGo();
      await first.waitForTimeout(1_000);
      expect(await first.evaluate("window.saidSince"), what).toBe(false);
      expect(await first.locator(".sc-callout-danger").count(), what).toBe(0);
      expect(await whose(first), what).toBe("bob: menu");
      await first.context().close();
    }
  });
});
