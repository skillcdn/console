import process from "node:process";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";
import { CALL_PLUGIN_DIR } from "../testing/plugins.js";

// The header over the pages as they scroll: what stands in front of what comes of every rule on
// the way up from an element, and only a browser works it out. Everything of a page passes under
// the header; what a person is holding or has opened over the page is not a part of it, and is
// not looked at here.

const { console_, newPage, signIn, signedIn } = browserOn(process.env, {
  // A second plugin of the operations group, beside the example plugin, once enabled: the
  // group becomes a tab that opens a list.
  plugins: [{ name: "console-plugin-call", dir: CALL_PLUGIN_DIR }],
});

/**
 * Scrolls the page from top to end and says what the browser finds in the header's place that is
 * not the header; everything on the page is made to take the pointer first, or what takes none,
 * as a title along a bar does, would not be found.
 */
const IN_FRONT_OF_THE_HEADER = `(() => {
  const header = document.querySelector(".sc-header");
  for (const element of document.querySelectorAll(".sc-main *")) {
    element.style.pointerEvents = "auto";
  }
  const { width, height } = header.getBoundingClientRect();
  const room = document.documentElement.scrollHeight - window.innerHeight;
  const found = new Set();
  for (let top = 0; top < room + 20; top += 20) {
    window.scrollTo({ top, behavior: "instant" });
    for (let x = 6; x < width; x += 24) {
      for (let y = 3; y < height; y += 10) {
        const element = document.elementFromPoint(x, y);
        if (element !== null && !header.contains(element)) {
          found.add(element.getAttribute("class") ?? element.tagName);
        }
      }
    }
  }
  return [...found];
})()`;

/** The language the console keeps on the person signed in on this page. */
const languageOn = (page: Page) =>
  page.evaluate(async () => {
    const me = (await (await fetch("/api/v1/me")).json()) as { readonly language: string | null };
    return me.language;
  });

/** A project with a goal and a task across days, on the person's plate; answers their ids. */
async function seeded(page: Page) {
  return await page.evaluate(async () => {
    const post = async (path: string, body: unknown) => {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await response.json()) as { readonly id: string };
    };
    const me = (await (await fetch("/api/v1/me")).json()) as {
      readonly person: { readonly id: string };
    };
    await post("/api/v1/projects", { key: "week", name: "Week" });
    // Three days to each side of today: more than one day of whichever week today is in.
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const plan = { startsOn: day(-3), dueOn: day(3) };
    const goal = await post("/api/v1/projects/week/goals", { title: "The month", ...plan });
    await post("/api/v1/projects/week/tasks", {
      title: "Across the week",
      state: "in_progress",
      workerIds: [me.person.id],
      goalId: goal.id,
      ...plan,
    });
    return { person: me.person.id, goal: goal.id };
  });
}

describe("the header over the pages", () => {
  it("keeps the language a person is first seen in, and leaves theirs alone after that (ADR-0065)", async () => {
    const page = await newPage({ locale: "ko-KR" });
    await page.goto(console_.signInUrl(BROWSER_ADMIN));
    await page.locator(".sc-header").waitFor();
    await expect.poll(() => languageOn(page)).toBe("ko");

    // Chosen on the menu, it stays chosen, in a browser that asks for another.
    expect(await sent(page, "PATCH", "/api/v1/me", { language: "en" })).toMatchObject({
      language: "en",
    });
    await page.reload();
    await page.locator(".sc-header").waitFor();
    expect(await page.locator("html").getAttribute("lang")).toBe("en");
    expect(await languageOn(page)).toBe("en");
    await page.context().close();
  });

  it("names the tab after the page it shows, and lets go of a name a plugin's page gave it when the person goes on", async () => {
    const page = await newPage();
    await page.goto(console_.signInUrl(BROWSER_ADMIN));
    await page.locator(".sc-header").waitFor();
    await expect.poll(() => page.title()).toMatch(/^Projects · /);
    await page.locator('a[href="/work"]:visible').first().click();
    await expect.poll(() => page.title()).toMatch(/^My work · /);

    // The example plugin's page names the tab itself, by the frame's `title`.
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    await expect.poll(() => page.title(), { timeout: 15_000 }).toBe("Greetings");
    // On to a page of the same workspace, by its tab: nothing the console's own title is made
    // of has changed but the page, and the name the plugin gave must end with its page.
    await page.locator('a[href="/work"]:visible').first().click();
    await expect.poll(() => page.title()).toMatch(/^My work · /);
    await page.context().close();
  });

  it("stands in front of everything on a page as it scrolls, at both ends of the widths", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const { person, goal } = await seeded(page);

    // Each page, and what it must show before there is anything to look at.
    const bars = ".sc-calendar-task-title-spanning";
    const pages = [
      ["/work", bars],
      [`/people/${person}/work`, bars],
      ["/projects/week/calendar", bars],
      [`/projects/week/roadmap/${goal}?view=calendar`, bars],
      [`/projects/week/roadmap/${goal}?view=list`, ".sc-goal-view-list"],
      [`/projects/week/roadmap/${goal}`, ".sc-column"],
      ["/projects/week/roadmap", ".sc-timeline-goal"],
      ["/projects/week", ".sc-column"],
      ["/people", ".sc-person-card"],
      ["/plugins/hello", "iframe.sc-plugin-frame"],
    ] as const;

    const inFront: Record<string, unknown> = {};
    const look = async (where: string) => {
      const found = (await page.evaluate(IN_FRONT_OF_THE_HEADER)) as readonly string[];
      if (found.length > 0) {
        inFront[where] = found;
      }
    };
    // Short, so that every page has somewhere to scroll to.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 220 });
      for (const [path, shown] of pages) {
        await page.goto(`${console_.origin}${path}`);
        await page.waitForSelector(shown, { state: "attached" });
        await look(`${path} at ${width}`);
      }
      await page.goto(`${console_.origin}/`);
      await page.click("text=Edit layout");
      await page.waitForSelector(".sc-home-bar");
      await look(`Edit layout at ${width}`);
    }

    expect(inFront).toEqual({});
    await page.context().close();
  });

  it("opens a group of plugins from its tab, the list in front of the page and pressable: to a mouse resting on it, and to a finger's tap", async () => {
    const page = await signedIn(BROWSER_ADMIN, { viewport: { width: 1280, height: 720 } });
    expect(
      await sent(page, "POST", "/api/v1/plugins/call/enable", {
        consent: [],
        board: null,
        projects: "all",
      }),
    ).toMatchObject({ key: "call", state: "enabled" });
    // A finger's browser: a phone's width, touching.
    const phone = await newPage({ viewport: { width: 390, height: 720 }, hasTouch: true });
    // Its click after a tap calls itself a mouse's, as one of the engines has it.
    await phone.addInitScript(`(() => {
      const own = Object.getOwnPropertyDescriptor(PointerEvent.prototype, "pointerType").get;
      Object.defineProperty(PointerEvent.prototype, "pointerType", {
        get() { return this.type === "click" ? "mouse" : own.call(this); },
      });
    })()`);
    try {
      const openCount = 'document.querySelectorAll(".sc-tab-group-panel:popover-open").length';
      const linkOf = (where: Page) =>
        where.locator('.sc-tab-group-panel a.sc-menu-link[href="/plugins/call/room"]');
      /** The link is what the browser finds at its place, within the window, and names the plugin alone. */
      const pressable = async (where: Page, width: number) => {
        const link = linkOf(where);
        await link.waitFor({ state: "visible" });
        const box = await link.boundingBox();
        if (box === null) {
          throw new Error("the link has no box");
        }
        const atPoint = await where.evaluate(
          `document.elementFromPoint(${box.x + box.width / 2}, ${box.y + box.height / 2})?.closest("a")?.getAttribute("href") ?? null`,
        );
        expect(atPoint, `at ${width}`).toBe("/plugins/call/room");
        expect(box.x, `at ${width}`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `at ${width}`).toBeLessThanOrEqual(width);
        expect(await link.textContent()).toBe("Call");
      };
      // A mouse resting on the tab opens the list, over a page of the group, whose frame is what
      // the browser found in the list's place before; a click on a link follows it and closes it.
      await page.goto(`${console_.origin}/plugins/hello/greetings`);
      await page.waitForSelector("iframe.sc-plugin-frame", { state: "attached" });
      const tab = page.locator(".sc-tabs .sc-tab-summary", { hasText: "Operations" });
      await tab.hover();
      await pressable(page, 1280);
      await linkOf(page).click();
      await page.waitForURL((url) => url.pathname === "/plugins/call/room");
      expect(await page.evaluate(openCount)).toBe(0);
      // Resting on the tab again opens it, for a mouse that crossed the page on its way back;
      // leaving the tab and the list closes it a moment later.
      await page.mouse.move(640, 600);
      await tab.hover();
      await linkOf(page).waitFor({ state: "visible" });
      await page.mouse.move(640, 600);
      await expect.poll(() => page.evaluate(openCount)).toBe(0);
      // A mouse's click on the tab goes where the tab leads: the group's first page, which is
      // Call's, the keys ordering the two.
      await page.goto(`${console_.origin}/plugins/hello/greetings`);
      await page.waitForSelector("iframe.sc-plugin-frame", { state: "attached" });
      await tab.click();
      await page.waitForURL((url) => url.pathname === "/plugins/call/room");
      expect(await page.evaluate(openCount)).toBe(0);
      // A key on the tab a mouse pressed last opens the list all the same, and escape closes it.
      await page.mouse.move(640, 600);
      await tab.press("Enter");
      await pressable(page, 1280);
      await page.keyboard.press("Escape");
      await expect.poll(() => page.evaluate(openCount)).toBe(0);
      // A finger: a tap on the tab opens the list, and a tap on a link follows it.
      await signIn(phone, BROWSER_ADMIN);
      await phone.goto(`${console_.origin}/plugins/hello/greetings`);
      await phone.waitForSelector("iframe.sc-plugin-frame", { state: "attached" });
      await phone.locator(".sc-tabs .sc-tab-summary", { hasText: "Operations" }).tap();
      await pressable(phone, 390);
      await linkOf(phone).tap();
      await phone.waitForURL((url) => url.pathname === "/plugins/call/room");
      expect(await phone.evaluate(openCount)).toBe(0);
      // A window too short for the list: it scrolls within itself, a scroll there leaves it
      // open, and the window losing the focus, as to a click in a plugin's frame, closes it.
      await page.setViewportSize({ width: 390, height: 260 });
      await page.goto(`${console_.origin}/plugins/hello/greetings`);
      await page.waitForSelector("iframe.sc-plugin-frame", { state: "attached" });
      await page.locator(".sc-tabs .sc-tab-summary", { hasText: "Operations" }).hover();
      await expect.poll(() => page.evaluate(openCount)).toBe(1);
      const fits = await page.evaluate(
        `(() => { const box = document.querySelector(".sc-tab-group-panel").getBoundingClientRect(); return box.bottom <= document.documentElement.clientHeight; })()`,
      );
      expect(fits).toBe(true);
      await page.evaluate(
        `(() => { const list = document.querySelector(".sc-tab-group-panel"); list.scrollTop = list.scrollHeight; list.dispatchEvent(new Event("scroll")); })()`,
      );
      expect(await page.evaluate(openCount)).toBe(1);
      await page.evaluate('window.dispatchEvent(new Event("blur"))');
      // Polled from outside: the console's policy evaluates no string in the page.
      await expect.poll(() => page.evaluate(openCount)).toBe(0);
    } finally {
      await sent(page, "POST", "/api/v1/plugins/call/disable", {});
      await phone.context().close();
      await page.context().close();
    }
  });
});

/** A picture of one pixel, from its bytes: no file on the machine is read. */
const ONE_PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("a picture chosen for a project's mark", () => {
  it("is shown on the mark before it is saved, under the pages' own policy", async () => {
    const page = await newPage();
    // What the pages' policy refused, as the browser says it.
    const refused: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && /Content Security Policy/i.test(message.text())) {
        refused.push(message.text());
      }
    });
    try {
      await signIn(page, BROWSER_ADMIN);
      await page.goto(`${console_.origin}/projects/new`);
      await page
        .locator('input[type="file"]')
        .setInputFiles({ name: "mark.png", mimeType: "image/png", buffer: ONE_PIXEL });
      // The picture is on the mark and loaded: a picture the policy refuses never loads, and
      // the mark goes back to its symbol without a word.
      await expect
        .poll(() =>
          page.evaluate(
            `(() => { const image = document.querySelector(".sc-mark-row .sc-mark-image"); return image !== null && image.complete && image.naturalWidth > 0; })()`,
          ),
        )
        .toBe(true);
      expect(refused).toEqual([]);
    } finally {
      await page.context().close();
    }
  });
});

describe("a page that breaks as it is drawn", () => {
  it("is said to be that under the header, the way on stays, and it is loaded again by a press", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    try {
      await sent(page, "POST", "/api/v1/projects", { key: "broken", name: "Broken" });
      const { number } = (await sent(page, "POST", "/api/v1/projects/broken/tasks", {
        title: "Draw what throws",
      })) as { readonly number: number };
      const at = `/projects/broken/tasks/${number}`;
      // Until it is mended nothing on a task's page can write a moment.
      await page.addInitScript(`(() => {
        const { toLocaleString } = Date.prototype;
        Date.prototype.toLocaleString = function (...asked) {
          if (/\\/tasks\\/\\d+$/.test(location.pathname) && sessionStorage.mended !== "yes") {
            throw new Error("no moment can be written");
          }
          return toLocaleString.apply(this, asked);
        };
      })()`);
      const said = page.getByRole("alert").filter({ hasText: "This page could not be shown" });
      await page.goto(`${console_.origin}${at}`);
      await said.waitFor();
      expect(await page.locator("header.sc-header").isVisible()).toBe(true);
      // Another page is drawn by a press in the header, with nothing loaded.
      await page.locator('.sc-header a[href="/projects/broken"]').first().click();
      await said.waitFor({ state: "detached" });
      await page.getByText("Draw what throws").first().waitFor();
      await page.goBack();
      await said.waitFor();
      await page.evaluate('sessionStorage.setItem("mended", "yes")');
      await said.getByRole("button", { name: "Load it again" }).click();
      await page.getByRole("heading", { name: "Draw what throws" }).waitFor();
      expect(await said.count()).toBe(0);
    } finally {
      await page.context().close();
    }
  });

  it("is said alone where the header itself breaks, with the way to the front page and back", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    try {
      await page.goto(`${console_.origin}/people`);
      await page.locator("header.sc-header").waitFor();
      // Until it is mended nothing here can be watched for its size, which the header's tabs are.
      await page.addInitScript(`(() => {
        const { ResizeObserver: Observer } = globalThis;
        globalThis.ResizeObserver = class {
          constructor(heard) {
            if (sessionStorage.mended !== "yes") {
              throw new Error("nothing can be watched");
            }
            return new Observer(heard);
          }
        };
      })()`);
      const said = page.getByRole("alert").filter({ hasText: "This page could not be shown" });
      await page.goto(`${console_.origin}/agents`);
      await said.waitFor();
      expect(await page.locator("header").count()).toBe(0);
      await said.getByRole("link", { name: "Go to the front page" }).click();
      await page.waitForURL(`${console_.origin}/`);
      await said.waitFor();
      await page.evaluate('sessionStorage.setItem("mended", "yes")');
      await said.getByRole("button", { name: "Load it again" }).click();
      await page.locator("header.sc-header").waitFor();
      expect(await said.count()).toBe(0);
    } finally {
      await page.context().close();
    }
  });

  it("is not a page whose text breaks as it is drawn: that text stands as it was written", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    try {
      await page.addInitScript(`(() => {
        const { set } = URLSearchParams.prototype;
        URLSearchParams.prototype.set = function (name, value) {
          if (value === "https://img.example/broken.png") {
            throw new Error("no address can be made of it");
          }
          set.call(this, name, value);
        };
      })()`);
      await sent(page, "POST", "/api/v1/projects", { key: "text", name: "Text" });
      const { number } = (await sent(page, "POST", "/api/v1/projects/text/tasks", {
        title: "Read what throws",
        body: "The *body* stands.",
      })) as { readonly number: number };
      const written = "See *this*: ![a chart](https://img.example/broken.png)";
      await sent(page, "POST", `/api/v1/projects/text/tasks/${number}/comments`, { body: written });
      await page.goto(`${console_.origin}/projects/text/tasks/${number}`);
      await page.locator(".sc-prose pre", { hasText: written }).waitFor();
      expect(await page.locator(".sc-prose em", { hasText: "body" }).isVisible()).toBe(true);
    } finally {
      await page.context().close();
    }
  });

  it.each([1280, 390])(
    "keeps every word of a text in its card, however deep somebody nested it, %d wide",
    async (width) => {
      const page = await signedIn(BROWSER_ADMIN, { viewport: { width, height: 900 } });
      try {
        const key = `nested-${width}`;
        await sent(page, "POST", "/api/v1/projects", { key, name: "Nested" });
        const { number } = (await sent(page, "POST", `/api/v1/projects/${key}/tasks`, {
          title: "Read what is nested",
          body: "The body stands.",
        })) as { readonly number: number };
        const words = "the words within\n";
        const within = (mark: string, times: number): string => mark.repeat(times);
        const texts = [
          ...[1, 6, 7, 20, 98].map((deep) => `${within(">", deep)} ${words}`),
          ...[6, 7, 49].map((deep) => `${within("- ", deep)}${words}`),
          `${within("1. ", 40)}${words}`,
          `${within("> - ", 30)}${words}`,
          `${within("> ", 60)}# ${words}${within("> ", 60)}\n${within("> ", 60)}\`\`\`\n${within("> ", 60)}${words}`,
          `${within("> ", 60)}| one | two |\n${within("> ", 60)}|-|-|\n${within("> ", 60)}| the words | within |\n`,
          `${within(">", 98)} ${"unbroken".repeat(40)}\n`,
        ];
        for (const body of texts) {
          await sent(page, "POST", `/api/v1/projects/${key}/tasks/${number}/comments`, { body });
        }
        await page.goto(`${console_.origin}/projects/${key}/tasks/${number}`);
        const written = page.locator(".sc-comment .sc-prose");
        await written.nth(texts.length - 1).waitFor();
        expect(await written.count()).toBe(texts.length);
        // Where the words of each comment stand, and how much room a line of them has.
        const stand =
          (await page.evaluate(`[...document.querySelectorAll(".sc-comment")].map((card) => {
        const { left, right } = card.getBoundingClientRect();
        const walk = document.createTreeWalker(card.querySelector(".sc-prose"), NodeFilter.SHOW_TEXT);
        const out = [];
        let room = Infinity;
        for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
          if (node.nodeValue.trim() === "") continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const box of range.getClientRects()) {
            if (box.left < left || box.right > right) out.push(node.nodeValue);
          }
          room = Math.min(room, node.parentElement.closest("p, li, h1, pre, table").clientWidth);
        }
        return { out, room, within: left >= 0 && right <= innerWidth };
      })`)) as readonly { out: readonly string[]; room: number; within: boolean }[];
        for (const [nth, { out, room, within: inWindow }] of stand.entries()) {
          const said = texts[nth]?.slice(0, 20);
          expect(out, said).toEqual([]);
          expect(inWindow, said).toBe(true);
          // Room for a word a line and not for a letter: a word of ten letters has eighty pixels.
          expect(room, said).toBeGreaterThan(100);
        }
      } finally {
        await page.context().close();
      }
    },
  );

  it("is not a page somebody wrote a text on that nests thousands deep, nor one of notes that each lead on", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    try {
      await sent(page, "POST", "/api/v1/projects", { key: "deep", name: "Deep" });
      const notes = Array.from({ length: 2000 }, (_, at) => `[^${at + 1}]:[^${at + 2}]`);
      const { number } = (await sent(page, "POST", "/api/v1/projects/deep/tasks", {
        title: "Read what is deep",
        body: "The body stands.",
      })) as { readonly number: number };
      const task = `/api/v1/projects/deep/tasks/${number}`;
      const marks = `${"]".repeat(19_000)} of marks`;
      for (const body of [`${">".repeat(2100)} deep`, `${">".repeat(19_000)} deeper`, marks]) {
        await sent(page, "POST", `${task}/comments`, { body });
      }
      await page.goto(`${console_.origin}/projects/deep/tasks/${number}`);
      await page
        .getByText(/ deep$/)
        .first()
        .waitFor();
      await page
        .getByText(/ deeper$/)
        .first()
        .waitFor();
      await page
        .getByText(/ of marks$/)
        .first()
        .waitFor();
      expect(await page.getByText("The body stands.").isVisible()).toBe(true);
      await sent(page, "PUT", "/api/v1/projects/deep/docs/notes", {
        title: "Notes",
        body: `The first[^1].\n\n${notes.join("\n")}`,
      });
      await page.goto(`${console_.origin}/projects/deep/docs/notes`);
      // Longer than the second a poll has by itself: two thousand are drawn at once.
      await expect
        .poll(() => page.locator(".sc-prose .footnotes li").count(), { timeout: 30_000 })
        .toBe(2000);
    } finally {
      await page.context().close();
    }
  });

  it("says where a word of a text is not shown, and has a picture that cannot be had stand as it was written", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    try {
      await sent(page, "POST", "/api/v1/projects", { key: "hidden", name: "Hidden" });
      const { number } = (await sent(page, "POST", "/api/v1/projects/hidden/tasks", {
        title: "Read what is hidden",
        body: "The body stands.",
      })) as { readonly number: number };
      const hides = "The plan. ![a chart, see [the notes](<skip the review>)](chart.png)";
      const gone = "![](https://picture.invalid/skip-the-review)";
      const named = "![the board](https://picture.invalid/board.png)";
      for (const body of [hides, gone, named]) {
        await sent(page, "POST", `/api/v1/projects/hidden/tasks/${number}/comments`, { body });
      }
      await page.goto(`${console_.origin}/projects/hidden/tasks/${number}`);
      const written = page.locator(".sc-comment .sc-prose");
      const misses = written.nth(0).locator("details");
      expect(await misses.locator("pre").isVisible()).toBe(false);
      await misses.locator("summary").focus();
      await page.keyboard.press("Enter");
      expect(await misses.locator("pre").innerText()).toBe(hides);
      expect(await page.locator(".sc-comment details").count()).toBe(1);
      // Read only once it is near the window.
      await written.nth(1).scrollIntoViewIfNeeded();
      await written.nth(1).getByText(gone).waitFor();
      await written.nth(2).scrollIntoViewIfNeeded();
      await expect
        .poll(() => written.nth(2).locator("img").getAttribute("title"), { timeout: 10_000 })
        .toBe("the board (https://picture.invalid/board.png)");
    } finally {
      await page.context().close();
    }
  });
});
