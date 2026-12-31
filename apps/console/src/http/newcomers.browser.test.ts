import process from "node:process";
import type { Route } from "playwright";
import { describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// What someone new meets, where only a browser shows it (ADR-0346, ADR-0347, ADR-0348): the
// workspace's line read by a browser nobody is signed in on, the page of what the console keeps
// opened in place from the sign-in page, by its address and from the menu of whoever is signed
// in, the view the agents' page opens on once the lists it reads are there, the way from the
// bell to a project someone was put in, and an address or a line the settings' form does not send.

const { console_, newPage, signedIn } = browserOn(process.env);

const JOIN = "https://chat.example/join";

type Page = Awaited<ReturnType<typeof newPage>>;

/** The id of a member of the fixture, as an administrator's page reads the people. */
async function idOf(admin: Page, login: string): Promise<string> {
  const people = (await sent(admin, "GET", "/api/v1/people")) as {
    readonly items: readonly { readonly id: string; readonly login: string }[];
  };
  const id = people.items.find((person) => person.login === login)?.id;
  if (id === undefined) {
    throw new Error(`the fixture has no member ${login}`);
  }
  return id;
}

describe("what someone new meets", () => {
  it("shows nobody the workspace's line under the ways in and on a refusal, and what the console keeps with no sign-in", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const workspace = (await sent(admin, "PATCH", "/api/v1/workspace", {
      signInNote: "Not a member yet? Ask to join.",
      signInLink: JOIN,
      contact: "privacy@acme.example",
    })) as { readonly name: string };
    expect(workspace).toMatchObject({
      signInNote: "Not a member yet? Ask to join.",
      signInLink: JOIN,
    });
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
    // The six groups, the first of them with whom the installation names.
    expect(await page.locator("section.sc-panel").count()).toBe(6);
    expect(await page.getByText("privacy@acme.example").count()).toBe(1);
    // Nobody is signed in: no page of the console's is offered beside it.
    expect(await page.locator(".sc-header").count()).toBe(0);

    // Opened by its address, it is read the same, and the way on is said above its title: the
    // sign-in page, by the workspace's name, followed in place.
    await page.goto(`${console_.origin}/kept`);
    await title.waitFor();
    expect(await page.locator("section.sc-panel").count()).toBe(6);
    const on = page.locator(".sc-doc-crumbs a");
    expect(await on.count()).toBe(1);
    expect(await on.textContent()).toBe(`Sign in to ${workspace.name}`);
    // 4 is DOCUMENT_POSITION_FOLLOWING: the title comes after the link.
    expect(
      await page.evaluate(`(() => {
        const link = document.querySelector(".sc-doc-crumbs a");
        const heading = document.querySelector("h1.sc-page-title");
        return (link.compareDocumentPosition(heading) & 4) !== 0;
      })()`),
    ).toBe(true);
    await on.click();
    await page.waitForURL((url) => url.pathname === "/");
    await page.locator(".sc-sign-in").waitFor();
    await page.context().close();
  });

  it("leads whoever is signed in from their menu to what the console keeps, with the console around it", async () => {
    const member = await signedIn("bob");
    await member.locator('.sc-header summary[aria-label$=": menu"]').click();
    await member.locator('nav.sc-menu-list a.sc-menu-link[href="/kept"]').click();
    await member.waitForURL((url) => url.pathname === "/kept");
    const title = member.locator("h1.sc-page-title");
    await title.waitFor();
    expect(await title.textContent()).toBe("What this console keeps");
    expect(await member.locator("section.sc-panel").count()).toBe(6);
    // Signed in, the page stands in the console: its header over it, and no way to a sign-in.
    expect(await member.locator(".sc-header").count()).toBe(1);
    expect(await member.locator(".sc-doc-crumbs").count()).toBe(0);
    // Read by its address, it is the same page.
    await member.goto(`${console_.origin}/kept`);
    await title.waitFor();
    expect(await member.locator(".sc-header").count()).toBe(1);
    expect(await member.locator(".sc-doc-crumbs").count()).toBe(0);
    await member.context().close();
  });

  it("opens what the console keeps at the group its address names, and reads a row's last column out by its name", async () => {
    const page = await newPage();
    const group = page.locator("#kept-removal");
    /** How far under the window's upper edge the group begins. */
    const top = async () => (await group.boundingBox())?.y;
    // The page is drawn after its document is read, when the browser looked for the group already.
    await page.goto(`${console_.origin}/kept#kept-removal`);
    await group.waitFor();
    await expect.poll(top).toBeLessThan(200);
    expect(await top()).toBeGreaterThanOrEqual(0);
    await page.context().close();

    // From the glance, whoever is no member goes on to what is theirs.
    const wide = await newPage({ viewport: { width: 1280, height: 800 } });
    await wide.goto(`${console_.origin}/kept`);
    await wide.getByRole("link", { name: "Not a member? See below." }).click();
    await wide.waitForURL((url) => url.hash === "#kept-outside");
    await expect
      .poll(async () => (await wide.locator("#kept-outside").boundingBox())?.y)
      .toBeLessThan(200);
    // Under the heads of its columns a row shows no name for the last one, and says it to whoever
    // has the page read out: the heads stand in no row, and are read by nobody.
    const row = wide.locator("#kept-person .sc-kept-row").filter({ hasText: "Your sign-ins" });
    const label = row.locator(".sc-kept-label");
    expect((await label.boundingBox())?.width).toBeLessThan(2);
    expect(await wide.locator("#kept-person").ariaSnapshot()).toMatch(
      /term: Your sign-ins[\s\S]*?definition: For how long Set by whoever runs this console/i,
    );
    await wide.context().close();
  });

  it("leads whoever was put in a project from the bell's row to the project", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    expect(
      await sent(admin, "POST", "/api/v1/projects", {
        key: "den",
        name: "Den",
        visibility: "private",
      }),
    ).toMatchObject({ key: "den" });
    await sent(admin, "POST", "/api/v1/projects/den/members", {
      personId: await idOf(admin, "bob"),
    });
    await admin.context().close();

    const member = await signedIn("bob");
    // The worker's next pass tells them.
    await expect
      .poll(
        async () => {
          const told = (await sent(member, "GET", "/api/v1/notifications")) as {
            readonly items: readonly { readonly event: { readonly kind: string } }[];
          };
          return told.items.some((one) => one.event.kind === "project.member_added");
        },
        { timeout: 60_000, interval: 1_000 },
      )
      .toBe(true);
    await member.goto(console_.origin);
    await member.locator('summary[title="Notifications"]').click();
    const row = member.locator('ul.sc-menu-rows a.sc-menu-row[href="/projects/den"]');
    await row.waitFor();
    expect(await row.count()).toBe(1);
    await row.click();
    await member.waitForURL((url) => url.pathname === "/projects/den");
    await member.locator(".sc-header").waitFor();
    await member.context().close();
  });

  it("leads from the bell's row of an account that needs a hand before it moves to where it says for what", async () => {
    const page = await signedIn("bob");
    // Such a row, in the place of a move: this console runs no accounts, so none can be asked for.
    await page.route("**/api/v1/notifications?**", async (route) => {
      const response = await route.fetch();
      const told = (await response.json()) as {
        readonly items: readonly { readonly event: object }[];
      };
      const [first] = told.items;
      const row = {
        ...first,
        project: null,
        event: {
          ...first?.event,
          kind: "agent.move_changed",
          data: {
            personId: "00000000-0000-4000-8000-000000000001",
            login: "acme-mira",
            handle: "mira",
            name: "cloud",
            detail: "help",
          },
        },
      };
      await route.fulfill({ response, json: { ...told, items: [row] } });
    });
    await page.goto(console_.origin);
    await page.locator('summary[title="Notifications"]').click();
    const row = page.locator("ul.sc-menu-rows a.sc-menu-row");
    await row.waitFor();
    expect(await row.textContent()).toContain("needs a hand before it moves");
    expect(await row.getAttribute("href")).toBe("/agents/mira/cloud");
    await page.context().close();
  });

  it("opens the agents' page on the connected agents for whoever has no account to look at, and on the view an address names", async () => {
    const current = (page: Page) =>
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

    // An administrator who manages none: the connected agents too, until somebody else manages
    // an account, which an administrator is shown under their own. Then the page opens on the
    // accounts, where that one is.
    const admin = await signedIn(BROWSER_ADMIN);
    await admin.goto(`${console_.origin}/agents`);
    await admin.locator(".sc-subtabs .sc-tab-current").waitFor();
    expect(await current(admin)).toBe("/agents?view=connected");
    const carol = await idOf(admin, "carol");
    expect(
      await sent(admin, "POST", "/api/v1/agents", {
        host: "gh",
        login: "acme-nori",
        handle: "nori",
        name: "Nori Vale",
        managerId: carol,
      }),
    ).toMatchObject({ person: { managerId: carol } });
    await admin.goto(`${console_.origin}/agents`);
    await admin.locator('section[aria-label="Other agent accounts"]').waitFor();
    expect(await current(admin)).toBe("/agents?view=mine");
    await admin.context().close();
  });

  it("sends no address the pages would not show and no line that hides a character from the settings' form, and says so at its field", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const before = (await sent(admin, "GET", "/api/v1/workspace")) as {
      readonly signInLink: string | null;
    };
    const patches: string[] = [];
    admin.on("request", (request) => {
      if (request.method() === "PATCH" && new URL(request.url()).pathname === "/api/v1/workspace") {
        patches.push(request.postData() ?? "");
      }
    });
    await admin.goto(`${console_.origin}/settings?workspace`);
    const field = admin.locator('form.sc-settings-form input[id$="-signInLink"]');
    await field.waitFor();
    expect(await field.getAttribute("aria-invalid")).toBe("false");
    // Not over https: the field is told wrong in the pack's words, and the form holds.
    await field.fill("http://chat.example/join");
    expect(await field.getAttribute("aria-invalid")).toBe("true");
    expect(
      await admin.evaluate(
        `document.querySelector('form.sc-settings-form input[id$="-signInLink"]').validationMessage`,
      ),
    ).toBe(
      "An address that begins with https://, its host in letters, digits, hyphens and dots, with no space and no user name or password in it",
    );
    await admin.locator('form.sc-settings-form button[type="submit"]').click();
    await field.press("Enter");
    // A line with an emoji joined from several: the words under the field say what is wrong
    // with it, and the form holds.
    const contact = admin.locator('form.sc-settings-form input[id$="-contact"]');
    const was = await contact.inputValue();
    await contact.fill("Ask \u{1F469}\u200D\u{1F4BB}");
    expect(await contact.getAttribute("aria-invalid")).toBe("true");
    expect(
      await admin.locator('form.sc-settings-form [id$="-contact-problem"]').textContent(),
    ).toBe(
      "Only characters that show. An emoji joined from several holds one that does not: use a plain one",
    );
    await admin.locator('form.sc-settings-form button[type="submit"]').click();
    await contact.press("Enter");
    await contact.fill(was);
    expect(await contact.getAttribute("aria-invalid")).toBe("false");
    // An address the pages show is sent, and only that one: nothing went before it.
    await field.fill("https://chat.example/ask");
    expect(await field.getAttribute("aria-invalid")).toBe("false");
    await admin.locator('form.sc-settings-form button[type="submit"]').click();
    await expect.poll(() => patches.length, { timeout: 10_000 }).toBe(1);
    expect(JSON.parse(patches[0] ?? "{}")).toEqual({ signInLink: "https://chat.example/ask" });
    expect(before.signInLink).not.toBe("https://chat.example/ask");
    await admin.context().close();
  });

  it("closes the line on connecting an agent once, for every board and every browser of whoever closed it", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    for (const key of ["line-one", "line-two"]) {
      await sent(admin, "POST", "/api/v1/projects", { key, name: key, visibility: "workspace" });
    }
    const line = (page: Page) => page.getByText("No agent of yours is connected yet.");
    /** A board, once it stands: what is asked for is there by then, or is not. */
    const board = async (page: Page, key: string) => {
      await page.goto(`${console_.origin}/projects/${key}`);
      await page.getByRole("heading", { level: 1, name: key }).waitFor();
      await page.locator(".sc-board").waitFor();
    };

    const member = await signedIn("bob");
    await board(member, "line-one");
    await line(member).waitFor();
    await member.getByRole("button", { name: "Close, and do not show this again" }).click();
    await line(member).waitFor({ state: "detached" });
    await board(member, "line-two");
    expect(await line(member).count()).toBe(0);
    await member.context().close();

    // Kept with them and not with the browser; and the way to connect an agent stands where it does.
    const elsewhere = await signedIn("bob");
    await board(elsewhere, "line-one");
    expect(await line(elsewhere).count()).toBe(0);
    await elsewhere.goto(`${console_.origin}/agents?view=connected`);
    await elsewhere.getByText("console login").first().waitFor();
    await elsewhere.context().close();

    // Whoever closed nothing reads it still: the administrator, who looks after no agent account
    // whatever the tests before this one gave the others.
    await board(admin, "line-one");
    await line(admin).waitFor();
    await admin.context().close();
  });

  it("leaves whoever closes the line by the keyboard on the page, and nowhere else than they went", async () => {
    // Someone who looks after no agent account, whatever the tests before this one gave the others.
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", {
      key: "line-keys",
      name: "line-keys",
      visibility: "workspace",
    });
    const line = page.getByText("No agent of yours is connected yet.");
    const close = page.getByRole("button", { name: "Close, and do not show this again" });
    /** What the focus stands on in the page: its name or its words, and nothing where it stands on nothing. */
    const focused = () =>
      page.evaluate(`(() => {
        const on = document.activeElement?.closest("main :is(a, button, input)");
        return on?.getAttribute("aria-label") ?? on?.textContent ?? "";
      })()`);
    const open = async () => {
      await sent(page, "PATCH", "/api/v1/me", { agentLineClosed: false });
      await page.goto(`${console_.origin}/projects/line-keys`);
      await line.waitFor();
      await close.focus();
    };
    /** Answers the next close as `answer` does. */
    const onClose = (answer: (route: Route) => Promise<void>) =>
      page.route("**/api/v1/me", async (route) =>
        route.request().method() === "PATCH" ? await answer(route) : await route.fallback(),
      );

    await open();
    // A close that failed is said, and leaves them on the button.
    await onClose((route) => route.abort("failed"));
    await page.keyboard.press("Enter");
    await page.locator(".sc-callout-danger").waitFor();
    expect(await focused()).toBe("Close, and do not show this again");
    await page.unroute("**/api/v1/me");
    // Closed, the line goes with the button they stood on: they are on the page's first control.
    await page.keyboard.press("Enter");
    await line.waitFor({ state: "detached" });
    await expect.poll(focused).toBe("Archived tasks");

    // Whoever went on while the answer was on its way stays where they are.
    await open();
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await onClose(async (route) => {
      await held;
      await route.continue();
    });
    await page.keyboard.press("Enter");
    await page.locator(".sc-page-head").getByRole("link", { name: "Write a task" }).focus();
    answer();
    await line.waitFor({ state: "detached" });
    await page.waitForTimeout(200);
    expect(await focused()).toBe("Write a task");
    await page.context().close();
  });
});
