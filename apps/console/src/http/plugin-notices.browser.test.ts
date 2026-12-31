import process from "node:process";
import { pluginPath, REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";
import { CLUB_PLUGIN_DIR } from "../testing/plugins.js";

// The notices of the plugins over the front page (ADR-0337) in a real browser: where the focus of
// whoever works by the keyboard goes as what they pressed goes away, and what an open page does as
// a notice changes elsewhere, which no test of the drawn page can see.

const { signedIn } = browserOn(process.env, {
  plugins: [{ name: "console-plugin-club", dir: CLUB_PLUGIN_DIR }],
});

/** What the plugin says of its notices, by a command of its own, beside the page. */
const says = (page: Page, ...argv: readonly string[]) =>
  sent(page, "POST", pluginPath("club", "invoke"), { argv });
/** What the button in focus is called, or the element that has it. */
const focused = (page: Page) =>
  page.evaluate(
    "document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent.trim() ?? document.activeElement.tagName",
  );
/** An open page hears of what changed by its stream, within seconds. */
const HEARD = { timeout: 15_000 };
const names = (page: Page) => page.locator(".sc-notice strong").allTextContents();

describe("the notices over the front page in a browser", () => {
  it("keep the focus as one is closed and as the rest is shown, and change with the plugin", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const id = restMeSchema.parse(await sent(page, "GET", REST_ROUTES.me)).person?.id ?? "";
    await sent(page, "POST", pluginPath("club", "enable"), {
      consent: ["people:read"],
      board: null,
      projects: "all",
      settings: {},
    });
    for (const role of ["member", "keeper"]) {
      await sent(page, "POST", pluginPath("club", "grants"), { role, person: id });
    }
    for (const notice of ["link", "keys", "door-stuck", "hours"]) {
      await says(page, "show", notice);
    }
    await says(page, "show", "guests", "--who", id, "--host", "Bob", "--count", "2");
    await page.reload();
    await page.waitForSelector(".sc-notice");
    // What is wrong first, then what is to do, and the rest folded away.
    expect(await names(page)).toEqual([
      "The door does not open",
      "Link your account at the club",
      "Fetch the keys",
    ]);

    await page.getByRole("button", { name: "Show 2 more" }).press("Enter");
    await expect.poll(() => names(page), HEARD).toHaveLength(5);
    expect(await focused(page)).toBe("Close: Guests are on the list");

    // The one that goes hands the focus to the one that stands in its place, and the last to the
    // one before it, also where the page hears that it is gone before its close is answered.
    await page.route("**/notices/hours/close", async (route) => {
      const response = await route.fetch();
      await expect.poll(() => names(page), HEARD).toHaveLength(3);
      await route.fulfill({ response });
    });
    await page.getByRole("button", { name: "Close: Fetch the keys" }).press("Enter");
    await expect.poll(() => names(page), HEARD).toHaveLength(4);
    await expect.poll(() => focused(page), HEARD).toBe("Close: Guests are on the list");
    await page.getByRole("button", { name: /closes early today/ }).press("Enter");
    await expect.poll(() => names(page), HEARD).toHaveLength(3);
    await expect.poll(() => focused(page), HEARD).toBe("Close: Guests are on the list");

    // Said for another occasion while the page is open, it is another, and closed as it is shown.
    await says(page, "show", "door-stuck", "--occasion", "again");
    await says(page, "clear", "link");
    await expect
      .poll(() => names(page), HEARD)
      .toEqual(["The door does not open", "Guests are on the list"]);
    await page.getByRole("button", { name: "Close: The door does not open" }).press("Enter");
    await expect.poll(() => names(page), HEARD).toEqual(["Guests are on the list"]);

    // Several of one notice, each about a thing of its own, are told apart by what each says, and
    // one is closed without the others.
    await says(page, "clear", "guests", "--who", id);
    for (const [item, host] of [
      ["friday", "Bob"],
      ["saturday", "Carol"],
      ["sunday", "Dana"],
    ] as const) {
      await says(
        page,
        "show",
        "guests",
        "--who",
        id,
        "--item",
        item,
        "--host",
        host,
        "--count",
        "2",
      );
    }
    const closes = () =>
      page.evaluate<string[]>(
        "[...document.querySelectorAll('[data-close]')].map((one) => one.getAttribute('aria-label'))",
      );
    const closeOf = (host: string) => `Close: Guests are on the list, ${host} asked 2 to come.`;
    await expect.poll(closes, HEARD).toEqual([closeOf("Dana"), closeOf("Carol"), closeOf("Bob")]);
    // The way to one of several is the page with that one after it.
    await says(page, "show", "door-stuck", "--item", "front/door");
    const way = page.locator('.sc-notice a[href="/plugins/club/door/front%2Fdoor"]');
    await expect.poll(() => way.count(), HEARD).toBe(1);
    await says(page, "clear", "door-stuck");
    await expect.poll(() => way.count(), HEARD).toBe(0);
    await page.getByRole("button", { name: closeOf("Carol") }).press("Enter");
    await expect.poll(closes, HEARD).toEqual([closeOf("Dana"), closeOf("Bob")]);
    await expect.poll(() => focused(page), HEARD).toBe(closeOf("Bob"));
    await page.context().close();
  });

  it("are the first alone on a phone, with the page's own title on its first screen", async () => {
    const page = await signedIn(BROWSER_ADMIN, { viewport: { width: 390, height: 844 } });
    await says(page, "show", "link");
    await says(page, "show", "door-stuck", "--occasion", "a third time");
    await page.reload();
    const lines = page.locator(".sc-notice");
    await expect.poll(() => lines.count(), HEARD).toBe(3);
    const seen = async () => {
      const all = await lines.all();
      const which = await Promise.all(all.map((one) => one.isVisible()));
      return which.filter(Boolean).length;
    };
    expect(await seen()).toBe(1);
    const title = await page.getByRole("heading", { level: 1 }).boundingBox();
    expect(title?.y).toBeLessThan(844 / 2);
    // The way to those a wide screen would fold away is not there twice.
    const more = page.getByRole("button", { name: /^Show \d+ more$/ });
    expect(await more.allTextContents()).toHaveLength(1);
    await more.press("Enter");
    await expect.poll(seen, HEARD).toBe(4);
    expect(await more.count()).toBe(0);
    // The first of those that were folded away.
    expect(await focused(page)).toBe(
      await lines.nth(1).getByRole("button").getAttribute("aria-label"),
    );
    await page.context().close();
  });

  it("are asked for as the page opens, which waits for them so that nothing moves, and not for ever", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const title = page.getByRole("heading", { level: 1 });
    /** What was asked for before the first answer came, who is signed in or any of the lists. */
    let early: readonly string[] | undefined;
    const asked: string[] = [];
    const pathOf = (of: { url(): string }) => new URL(of.url()).pathname;
    page.on("request", (request) => asked.push(pathOf(request)));
    page.on("response", (response) => {
      if (pathOf(response).startsWith("/api/v1/")) {
        early ??= [...asked];
      }
    });
    // How many lines stood over the page's title as it was first there.
    await page.addInitScript(`(() => {
      const look = () => {
        if (document.querySelector("main h1") === null) requestAnimationFrame(look);
        else window.linesAtFirst = document.querySelectorAll(".sc-notice").length;
      };
      look();
    })()`);
    let answer: () => void = () => {};
    let held = new Promise<void>((resolve) => setTimeout(resolve, 600));
    await page.route("**/api/v1/notices", async (route) => {
      await held;
      await route.continue();
    });
    await page.reload();
    await expect.poll(() => title.count(), HEARD).toBe(1);
    expect(early).toContain("/api/v1/notices");
    expect(asked.filter((path) => path === "/api/v1/notices")).toHaveLength(1);
    expect(await page.evaluate("window.linesAtFirst")).toBe(3);

    // A console that does not answer them keeps nobody from the page.
    held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.reload();
    await expect.poll(() => title.count(), HEARD).toBe(1);
    answer();
    await page.context().close();
  });

  it("are not kept from before once the console says that they are none of the reader's", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const missed = {
      key: "hosting",
      item: "console",
      state: "stands",
      what: "away",
      tone: "warning",
      occasion: "away",
      account: null,
      closes: true,
    };
    let refused = false;
    await page.route("**/api/v1/notices", (route) =>
      refused
        ? route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "no" } } })
        : route.fulfill({ json: { items: [missed], more: 0 } }),
    );
    await page.reload();
    const line = page.getByText("The console runs no agent accounts now");
    await expect.poll(() => line.count(), HEARD).toBe(1);
    const comesBack = async () => {
      await page.locator('a[href="/people"]:visible').first().click();
      await page.waitForURL((url) => url.pathname === "/people");
      await page.goBack();
      await page.waitForURL((url) => url.pathname === "/");
    };
    // Come back to, the page has it at once, as it was.
    await comesBack();
    expect(await line.count()).toBe(1);
    refused = true;
    await comesBack();
    await expect.poll(() => line.count(), HEARD).toBe(0);
    await page.context().close();
  });
});
