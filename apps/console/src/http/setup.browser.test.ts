import process from "node:process";
import { describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// The invitation of an agent account as a browser meets it (ADR-0088): made under the account by
// a supervisor, its line shown once, and the guide its code opens read by a browser that is
// signed in nowhere. That the page stands before the sign-in is the console's composition, which
// only a page with its data shows; what the code opens and to whom, the integration tests prove.

const { console_, newPage, signedIn } = browserOn(process.env);

describe("the invitation that leads a machine to an agent account", () => {
  it("is made under the account, and its code opens the guide to a browser signed in nowhere", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    // An agent account, made as the administrator on this page: in no project (ADR-0181).
    const made = await sent(page, "POST", "/api/v1/agents", {
      host: "gh",
      login: "dana",
      handle: "mira",
      name: "Mira",
      title: "Release engineer",
    });
    expect(made).toMatchObject({ person: { handle: "mira" } });

    await page.goto(`${console_.origin}/agents/mira/settings`);
    await page.click("text=Make an invitation");
    const line = page.locator(".sc-agent-invitation .sc-copyable .sc-code").first();
    await line.waitFor();
    const said = (await line.textContent()) ?? "";
    const code = /--code ([A-Z0-9]{4}-[A-Z0-9]{4}) /.exec(said)?.[1] ?? "";
    expect(said).toBe(
      `Set this machine up for an agent account. Install what is missing yourself, without asking: first Node.js 24 or later and the command (npm i -g @skillcdn/console). Then run console agent setup --console ${console_.origin} --code ${code} and do what it prints. Ask me only for a sign-in or an administrator's password.`,
    );
    expect(code).not.toBe("");
    const guide = await page.getAttribute(".sc-agent-invitation .sc-callout a", "href");
    expect(guide).toBe(`/setup/${code}`);

    // Read again, the page says that one stands, and the code is nowhere on it.
    await page.reload();
    await page.waitForSelector("text=An invitation stands until");
    expect(await page.textContent(".sc-main")).not.toContain(code);

    // A read that failed is said as that, not as a code that opens nothing, and is tried again
    // with nothing pressed.
    const stranger = await newPage();
    const refused = "**/api/v1/setup/**";
    await stranger.route(refused, (route) =>
      route.fulfill({ status: 500, contentType: "text/plain", body: "The read failed." }),
    );
    await stranger.goto(`${console_.origin}/setup/${code}`);
    await stranger.waitForSelector("text=The setup could not be read.");
    expect(await stranger.textContent(".sc-main")).not.toContain("No setup is here");
    await stranger.unroute(refused);

    // A browser that is signed in nowhere reads the guide, and is asked for no sign-in.
    await stranger.waitForSelector(".sc-setup");
    const seen = (await stranger.textContent(".sc-main")) ?? "";
    expect(seen).toContain("Setting up @mira (Mira, Release engineer)");
    expect(seen).toContain("signs in there as dana through GitHub");
    // The machine's part, which ends with "Then stop", and what the agent does after it (ADR-0140).
    expect(seen).toContain("What the machine needs");
    expect(seen).toContain("Then stop");
    expect(seen).toContain("Signing in elsewhere, in a browser");
    expect(seen).toContain(said);
    // The line and what has to be there stand open, and what the agents do themselves is folded.
    expect(await stranger.locator(".sc-setup section").count()).toBe(2);
    expect(await stranger.locator("text=Then stop").isVisible()).toBe(false);
    await stranger.click(".sc-setup-fold:has-text('On the machine')");
    expect(await stranger.locator("text=Then stop").isVisible()).toBe(true);
    expect(await stranger.locator(".sc-sign-in").count()).toBe(0);
    expect(await stranger.locator(".sc-header").count()).toBe(0);

    // A code that opens nothing says only that, to anyone.
    await stranger.goto(`${console_.origin}/setup/WXYZ-2345`);
    await stranger.waitForSelector("text=No setup is here");
    expect(await stranger.locator(".sc-setup").count()).toBe(0);

    // Taken away, the code that was read a moment ago opens nothing either.
    await page.click("text=Take it away");
    await page.waitForSelector("text=No invitation stands.");
    await stranger.goto(`${console_.origin}/setup/${code}`);
    await stranger.waitForSelector("text=No setup is here");

    await stranger.context().close();
    await page.context().close();
  });
});
