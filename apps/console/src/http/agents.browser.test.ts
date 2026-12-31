import { randomBytes } from "node:crypto";
import process from "node:process";
import { agentPath, restAgentSessionSchema } from "@skillcdn/console/api";
import type { Page } from "playwright";
import { beforeAll, describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// How an agent account stands on the pages as its work begins and ends (ADR-0332): its badge
// turns by what the console is told, with no reload, and back as the last of its work ends. The
// line beside it says for a minute that it just finished, by the page's own clock and with
// nothing more told or read.

const { console_, signedIn, commandOf } = browserOn(process.env);

let runner: Readonly<Record<string, string>>;
let session: string;
let n = 0;

const says = async (method: string, path: string, body: unknown): Promise<unknown> => {
  const response = await fetch(`${console_.origin}${path}`, {
    method,
    headers: runner,
    body: JSON.stringify(body),
  });
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return await response.json();
};
const events = async (
  ...done: readonly (readonly [string, Readonly<Record<string, unknown>>])[]
): Promise<void> => {
  await says("POST", agentPath("me", "sessions", session, "events"), {
    events: done.map(([kind, data]) => {
      n += 1;
      return { n, kind, at: new Date().toISOString(), text: "x", data };
    }),
  });
};
const product = { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true };
const machine = { name: "mac-mini", os: "macOS 15.1", user: "mira" };
/** The runner says how it stands. */
const beats = (state: string, reason: string) =>
  says("PUT", agentPath("me", "runner"), {
    state,
    reason,
    delivered: 0,
    session,
    machine,
    runner: "0.8.0",
    product,
    offers: { models: [], efforts: [], steer: true, images: true, resume: true },
    running: { model: null, effort: null },
    sources: [],
    usage: [],
    reasonAt: new Date().toISOString(),
    signIn: null,
  });
const WOKEN = ["wake", { signal: null, kind: "wake", source: "board", key: null }] as const;
const DONE = ["status", { turn: "completed" }] as const;

/** The badge at the head of the account's page, or on its card. */
const badge = (page: Page) =>
  page.locator(".sc-agent-state .sc-badge, .sc-agent-card-state .sc-badge").first();
/** How long the list may take to show what a page is told: it is read again half a minute after its last read at the soonest. */
const LIST_READ_AGAIN = { timeout: 40_000 };
const stands = async (page: Page, word: string): Promise<void> => {
  await expect.poll(() => badge(page).textContent(), { timeout: 15_000 }).toBe(word);
};

beforeAll(async () => {
  const admin = await signedIn(BROWSER_ADMIN);
  for (const [login, handle, name] of [
    ["dana", "mira", "Mira"],
    ["erin", "nell", "Nell"],
  ]) {
    await sent(admin, "POST", "/api/v1/agents", { host: "gh", login, handle, name });
  }
  await admin.context().close();
  runner = await commandOf("dana");
  session = restAgentSessionSchema.parse(
    await says("POST", agentPath("me", "sessions"), {
      product,
      model: "opus",
      effort: null,
      resumed: false,
      machine,
    }),
  ).id;
  await beats("running", "started");
}, 180_000);

describe("an agent account at work and free (ADR-0332)", () => {
  it("turns on its page as its work begins and ends, with nothing pressed and nothing loaded again", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/agents/mira`);
    await stands(page, "Free");
    await page.evaluate("window.unloaded = 'never'");

    await events(WOKEN, ["tool_call", { tool: "Agent", id: "c1", starts: "Explore" }]);
    await stands(page, "At work");
    const head = page.locator(".sc-agent-state");
    await expect.poll(() => head.textContent()).toContain("1 sub-agent");
    // The turn ends and what it started goes on: it is at work.
    await events(["tool_result", { id: "c1", background: true }], DONE);
    await expect.poll(() => head.textContent(), { timeout: 15_000 }).toContain("its turn ended at");
    await stands(page, "At work");
    await events(["status", { parent: "c1", over: "completed" }]);
    // The last of it is over: free at once, and the line says for a minute that it just finished.
    await expect.poll(() => head.textContent(), { timeout: 15_000 }).toContain("just finished");
    await stands(page, "Free");
    expect(await page.evaluate("window.unloaded")).toBe("never");
    await page.context().close();
  });

  it("counts a long command under way on its Turns up to now, as the head of the page does", async () => {
    await events(WOKEN, ["tool_call", { tool: "Bash", id: "b1" }]);
    const page = await signedIn(BROWSER_ADMIN);
    await page.clock.install();
    await page.goto(`${console_.origin}/agents/mira/turns`);
    await stands(page, "At work");
    const main = page.locator(".sc-main");
    await expect.poll(() => main.textContent()).toContain("under way");
    // Nothing more is said of it, and the page has the time itself: it reads its turns no more.
    await page.route("**/api/v1/agents/mira/turns**", (route) => route.abort());
    await page.clock.fastForward(40 * 60_000);
    await expect
      .poll(() => page.locator(".sc-agent-state").textContent(), { timeout: 15_000 })
      .toMatch(/for 4[01] min/);
    const figure = page.locator(".sc-stat", { hasText: "At work" }).locator("dd").first();
    await expect.poll(() => figure.textContent(), { timeout: 15_000 }).toMatch(/^4[01] min$/);
    const row = page.locator("tr", { hasText: "under way" }).first();
    expect(await row.textContent()).toMatch(/4[01]:\d\d/);
    // Over, it stays counted as far as it was seen to go on, and falls back to no less.
    await events(DONE);
    await stands(page, "Free");
    expect(await figure.textContent()).toMatch(/^4[01] min$/);
    await page.context().close();
  });

  it("stands first on the list once it needs a look, and moves from under no pointer", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.clock.install();
    await page.goto(`${console_.origin}/agents`);
    const names = () => page.locator(".sc-agent-card-link").allTextContents();
    await expect.poll(names).toEqual(["Mira", "Nell"]);
    await page.locator(".sc-person-card").first().hover();
    // Nell's runner is refused meanwhile, which the page reads with whatever it is told next of an
    // account, half a minute after its last read at the soonest.
    await page.route("**/api/v1/agents", async (route) => {
      const response = await route.fetch();
      const read = (await response.json()) as { items: { person: { handle: string } }[] };
      const since = new Date().toISOString();
      const state = { state: "refused", reason: "model_refused", since, reasonAt: since };
      const items = read.items.map((one) =>
        one.person.handle === "nell"
          ? { ...one, state: { ...state, heardAt: since, until: null } }
          : one,
      );
      await route.fulfill({ response, json: { ...read, items } });
    });
    await events(WOKEN, DONE);
    await page.clock.fastForward(31_000);
    const main = page.locator(".sc-main");
    await expect.poll(() => main.textContent(), LIST_READ_AGAIN).toContain("Needs a look 1");
    expect(await names()).toEqual(["Mira", "Nell"]);
    await page.mouse.move(2, 2);
    await expect.poll(names).toEqual(["Nell", "Mira"]);
    await page.context().close();
  });

  it("is held for no focus that left with its card", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.clock.install();
    const ZED = "0190a000-0000-7000-8000-0000000000ed";
    // Three accounts, the first of which leaves the list while the last comes to need a look.
    let left = false;
    await page.route("**/api/v1/agents", async (route) => {
      const response = await route.fetch();
      const read = (await response.json()) as { items: { person: { handle: string } }[] };
      const since = new Date().toISOString();
      const state = { state: "refused", reason: "model_refused", since, reasonAt: since };
      const [mira, nell] = read.items;
      const zed = {
        ...nell,
        person: { ...nell?.person, id: ZED, handle: "zed", name: "Zed" },
        ...(left ? { state: { ...state, heardAt: since, until: null } } : {}),
      };
      const items = left ? [nell, zed] : [mira, nell, zed];
      await route.fulfill({ response, json: { ...read, items } });
    });
    await page.goto(`${console_.origin}/agents`);
    const cards = page.locator(".sc-agent-card-link");
    await expect.poll(() => cards.allTextContents()).toEqual(["Mira", "Nell", "Zed"]);
    await cards.first().focus();
    left = true;
    await events(WOKEN, DONE);
    await page.clock.fastForward(31_000);
    await expect.poll(() => cards.allTextContents(), LIST_READ_AGAIN).toEqual(["Zed", "Nell"]);
    await page.context().close();
  });

  it("is free on the list as the last of its work ends, its card and the count over it saying one thing", async () => {
    await events(WOKEN, DONE);
    const page = await signedIn(BROWSER_ADMIN);
    await page.clock.install();
    await page.goto(`${console_.origin}/agents`);
    await stands(page, "Free");
    const main = page.locator(".sc-main");
    const line = page.locator(".sc-agent-card-now").first();
    expect(await main.textContent()).toContain("At work 0 · Free 1 · Not set up 1");
    expect(await line.textContent()).toContain("just finished");
    // From here on the console answers nothing of the accounts: the page has the time itself,
    // which changes the line alone.
    await page.route("**/api/v1/agents", (route) => route.abort());
    await page.clock.fastForward(65_000);
    await expect.poll(() => line.textContent(), { timeout: 15_000 }).toContain("nothing to do");
    await stands(page, "Free");
    expect(await main.textContent()).toContain("At work 0 · Free 1 · Not set up 1");
    await page.context().close();
  });
});

describe("the recurring work of an agent account (ADR-0397)", () => {
  it("is on its settings as the account keeps it, and a supervisor takes one away in two presses", async () => {
    for (const [key, text, every] of [
      ["morning-board", "Send Hana three lines on the board.", { at: "09:00" }],
      ["mail", "Read the mail.", { hours: 4 }],
    ] as const) {
      await says("POST", agentPath("me", "wakes"), { key, text, every });
    }
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/agents/mira/settings`);
    const kept = page.getByRole("region", { name: "Recurring work" });
    await expect.poll(() => kept.getByRole("listitem").count(), { timeout: 15_000 }).toBe(2);
    expect(await kept.textContent()).toContain("every day at 09:00");

    await kept.getByRole("button", { name: "Remove mail" }).click();
    // The first press asks, and takes nothing away.
    await kept.getByRole("button", { name: "Cancel" }).click();
    expect(await kept.getByRole("listitem").count()).toBe(2);
    await kept.getByRole("button", { name: "Remove mail" }).click();
    await kept.getByRole("button", { name: "Remove it" }).click();
    await expect.poll(() => kept.getByRole("listitem").count(), { timeout: 15_000 }).toBe(1);
    expect(await kept.textContent()).toContain("morning-board");
    await page.context().close();
  });
});

describe("the secrets of an agent account", () => {
  it("are taken away only once it was asked, since no copy of a value is kept", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const value = randomBytes(12).toString("hex");
    await sent(page, "PUT", "/api/v1/agents/mira/secrets/mail.token", { value });
    await page.goto(`${console_.origin}/agents/mira/settings`);
    // Of the secrets kept, and not of the record of what became of them, which goes on naming it.
    const secret = page
      .getByRole("list", { name: "Secrets", exact: true })
      .getByRole("listitem")
      .filter({ hasText: "mail.token" });
    const remove = secret.getByRole("button", { name: "Remove" });
    const asked: string[] = [];
    page.once("dialog", (dialog) => {
      asked.push(dialog.message());
      void dialog.dismiss();
    });
    await remove.click();
    expect(asked).toEqual([
      expect.stringContaining("Remove mail.token? The console keeps no copy"),
    ]);
    expect(await secret.count()).toBe(1);
    page.once("dialog", (dialog) => void dialog.accept());
    await remove.click();
    await secret.waitFor({ state: "detached" });
    await page.context().close();
  });
});

describe("what broke of an agent account (ADR-0404)", () => {
  it("stands at the top of the open front page, over the bell's word of it, and goes once it is mended", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const names = () => page.locator(".sc-notice strong").allTextContents();
    expect(await names()).toEqual([]);
    await page.evaluate("window.unloaded = 'never'");

    await beats("failed", "model_refused");
    await expect.poll(names, LIST_READ_AGAIN).toEqual(["An agent account cannot use its model"]);
    const notice = page.locator(".sc-notice");
    expect(await notice.textContent()).toContain("@mira: its product refused the model");
    // Before the page's own title, and before anything of the board.
    expect(
      await page.evaluate(
        "document.querySelector('.sc-notice').compareDocumentPosition(document.querySelector('main h1')) & 4",
      ),
    ).toBe(4);
    const way = notice.getByRole("link");
    expect(await way.getAttribute("href")).toBe("/agents/mira");

    await beats("running", "started");
    await expect.poll(names, LIST_READ_AGAIN).toEqual([]);
    expect(await page.evaluate("window.unloaded")).toBe("never");

    // So soon after it is told to nobody again, and is on the page all the same as it is opened.
    // Closed, it stays away while the same goes on.
    await beats("failed", "model_refused");
    await page.reload();
    await expect.poll(names, LIST_READ_AGAIN).toHaveLength(1);
    await notice
      .getByRole("button", { name: /^Close: An agent account cannot use/ })
      .press("Enter");
    await expect.poll(names, LIST_READ_AGAIN).toEqual([]);
    const read = page.waitForResponse((response) => response.url().endsWith("/api/v1/notices"));
    await page.reload();
    expect(await (await read).json()).toEqual({ items: [], more: 0 });
    expect(await names()).toEqual([]);
    await page.context().close();
  });
});
