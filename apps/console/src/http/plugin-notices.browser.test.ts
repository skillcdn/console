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
const names = (page: Page) => page.locator(".sc-notice-name").allTextContents();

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
});
