import process from "node:process";
import { describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// What someone new meets, where only a browser shows it (ADR-0346, ADR-0347, ADR-0348): the
// workspace's line read by a browser nobody is signed in on, the page of what the console keeps
// opened in place from the sign-in page and by its address, and the view the agents' page opens
// on once the lists it reads are there.

const { console_, newPage, signedIn } = browserOn(process.env);

const JOIN = "https://chat.example/join";

describe("what someone new meets", () => {
  it("shows nobody the workspace's line under the ways in and on a refusal, and what the console keeps with no sign-in", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    expect(
      await sent(admin, "PATCH", "/api/v1/workspace", {
        signInNote: "Not a member yet? Ask to join.",
        signInLink: JOIN,
        contact: "privacy@acme.example",
      }),
    ).toMatchObject({ signInNote: "Not a member yet? Ask to join.", signInLink: JOIN });
    await admin.context().close();

    const page = await newPage();
    await page.goto(console_.origin);
    const line = page.locator(`.sc-sign-in a[href="${JOIN}"]`);
    await line.waitFor();
    expect(await line.count()).toBe(1);
    expect(await line.textContent()).toBe("Not a member yet? Ask to join.");
    // It leads out of the console, in a window of its own that is told nothing of this one.
    expect(await line.getAttribute("target")).toBe("_blank");
    expect(await line.getAttribute("rel")).toBe("noopener noreferrer");

    // An account that was refused reads it where it is told so, and there alone.
    await page.goto(`${console_.origin}/?sign_in=refused`);
    await page.locator(".sc-callout").waitFor();
    expect(await page.locator(`.sc-callout a[href="${JOIN}"]`).count()).toBe(1);
    expect(await page.locator(`a[href="${JOIN}"]`).count()).toBe(1);

    // The way to what the console keeps is followed in place: the same document, another page.
    await page.evaluate(() => {
      (globalThis as unknown as { same?: boolean }).same = true;
    });
    await page.getByRole("link", { name: "What this console keeps" }).click();
    await page.waitForURL((url) => url.pathname === "/kept");
    const title = page.locator("h1.sc-page-title");
    await title.waitFor();
    expect(await title.textContent()).toBe("What this console keeps");
    expect(await page.evaluate(() => (globalThis as unknown as { same?: boolean }).same)).toBe(
      true,
    );
    expect(await page.title()).toContain("What this console keeps");
    // The console's five groups, and the installation's own under them.
    expect(await page.locator("section.sc-panel").count()).toBe(6);
    expect(await page.getByText("privacy@acme.example").count()).toBe(1);
    // Nobody is signed in: no page of the console's is offered beside it.
    expect(await page.locator(".sc-header").count()).toBe(0);

    // Opened by its address, it is read the same, and the way back is the sign-in page.
    await page.goto(`${console_.origin}/kept`);
    await title.waitFor();
    expect(await page.locator("section.sc-panel").count()).toBe(6);
    await page.goto(console_.origin);
    await page.locator(".sc-sign-in").waitFor();
    await page.context().close();
  });

  it("opens the agents' page on the connected agents for whoever has no account to look at, and on the view an address names", async () => {
    const current = (page: Awaited<ReturnType<typeof newPage>>) =>
      page.locator(".sc-subtabs .sc-tab-current").getAttribute("href");
    // A member who manages no agent account: the tab opens where the way to connect one is said.
    const member = await signedIn("bob");
    await member.goto(`${console_.origin}/agents`);
    await member.locator(".sc-subtabs .sc-tab-current").waitFor();
    expect(await current(member)).toBe("/agents?view=connected");
    // The other view is one press away, and its address names it.
    await member.locator('.sc-subtabs a[href="/agents?view=mine"]').click();
    await member.waitForURL((url) => url.search === "?view=mine");
    expect(await current(member)).toBe("/agents?view=mine");
    await member.context().close();
  });
});
