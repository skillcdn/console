import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { REST_ROUTES } from "@skillcdn/console/api";
import { FRONT_PAGES, FRONT_ROUTES, OPERATOR_ROUTES } from "@skillcdn/console/front-door/api";
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listOpenInvitations, revokeInvitation } from "../db/control/invitations.js";
import { findWorkspaceRow, setWorkspaceState } from "../db/control/workspaces.js";
import { freePort } from "../testing/browser-console.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { runWorkspaceAdmin } from "./admin.js";

// The front door's own pages (ADR-0367, ADR-0368) as a browser meets them, over the image's `api`
// role with the pages it is built with: that each way through them ends somewhere with what to do
// next, over several origins, tabs and people. What a request is answered, `front-routes.int.test.ts`
// and `operator.int.test.ts` prove; what a page draws of an answer, the package's own tests.

/** A browser finds every name under `localhost` at this machine by itself, each an origin of its own. */
const port = await freePort();
const ORIGIN = `http://localhost:${port}`;
const at = (label: string): string => `http://${label}.localhost:${port}`;
const WAIT = 90_000;

const deployment = deploymentOf(process.env.TEST_DATABASE_URL, {
  environment: {
    PUBLIC_URL: ORIGIN,
    WEB_ROOT: fileURLToPath(new URL("../../web/dist/", import.meta.url)),
    WORKSPACE_HOST_PATTERN: "{label}.localhost",
  },
});
/** The provider's own site, at another port: who a browser is there, each says in a header of its own. */
const SITE = `http://127.0.0.1:${await freePort()}`;
const PERSON = "x-test-person";
const provider = createFixtureProvider("gh", { authorize: () => `${SITE}/authorize` });
/** Held, by who signs in: for a sign-in that is under way while another is. */
const held = new Map<string, Promise<void>>();
const site = createServer(async (request, response) => {
  const asked = new URL(request.url ?? "/", SITE).searchParams;
  const [state, back] = [asked.get("state"), asked.get("redirect_uri")];
  const person = String(request.headers[PERSON]);
  if (state === null || back === null) {
    response.writeHead(404).end();
    return;
  }
  await held.get(person);
  const query = new URLSearchParams({ code: provider.codeFor(person, state), state });
  response.writeHead(302, { location: `${back}?${query}` }).end();
});
let serving: Serving;
let browser: Browser;

beforeAll(async () => {
  for (const [slug, name] of [
    ["acme", "Acme Orchards"],
    ["birch", "Birch Studio"],
  ] as const) {
    await deployment.make(slug, { name, host: `${slug}.localhost`, administrator: "alice" });
  }
  await runWorkspaceAdmin(deployment.config, ["operator", "grant", "alice"], {});
  serving = await serveWorkspaces(deployment.config, { port, providers: [provider] });
  site.listen(Number(new URL(SITE).port), "127.0.0.1");
  await once(site, "listening");
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => {
  await browser?.close();
  await serving?.stop();
  site.close();
});

/** A browser of somebody's: whichever sign-in of theirs reaches the provider comes back as them. */
async function browserOf(person: string, context: BrowserContextOptions = {}) {
  const own = await browser.newContext({
    locale: "en-US",
    viewport: { width: 1280, height: 900 },
    ...context,
    extraHTTPHeaders: { [PERSON]: person },
  });
  return { own, open: () => own.newPage() };
}

const signIn = (page: Page) => page.getByRole("link", { name: /GitHub/ }).click();
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
/** Where the focus is, by the words of what has it: it goes there a moment after they are drawn. */
const focused = (page: Page): Promise<string> =>
  vi.waitFor(async () => {
    const words: string = await page.evaluate(
      "document.activeElement === document.body ? '' : (document.activeElement?.textContent ?? '')",
    );
    expect(words).not.toBe("");
    return words;
  }, WAIT);
/**
 * What a page says from here on to whoever does not see it change, by the regions that are on it
 * now, one of them the frame's around it: one that comes later, with its words in it, is read out
 * by few screen readers.
 */
async function hearing(page: Page): Promise<() => Promise<readonly string[]>> {
  await page.evaluate(`(() => {
    const heard = [];
    for (const region of document.querySelectorAll("[role=status]")) {
      new MutationObserver(() => {
        // One that is emptied says nothing: that of a link, once its invitation is taken back.
        if (region.isConnected && region.textContent !== "") heard.push(region.textContent);
      }).observe(region, { childList: true, characterData: true, subtree: true });
    }
    window.heard = heard;
  })()`);
  return () => page.evaluate("window.heard");
}
/** Whether the page is wider than the screen it is on, which a phone then pushes about. */
const isWide = (page: Page): Promise<boolean> =>
  page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth");

describe("a browser at the front door", () => {
  it("signs two tabs in to two workspaces at once, and each arrives at its own", async () => {
    const alice = await browserOf("alice");
    const gate = Promise.withResolvers<void>();
    held.set("alice", gate.promise);
    const tabs = [await alice.open(), await alice.open()] as const;
    const clicks: Promise<void>[] = [];
    for (const [tab, label] of [
      [tabs[0], "acme"],
      [tabs[1], "birch"],
    ] as const) {
      await tab.goto(at(label));
      // On its way to the provider, which has not answered: the next tab begins meanwhile.
      const gone = tab.waitForRequest((request) => request.url().startsWith(SITE));
      // A click is over once the page it leads to is there.
      clicks.push(signIn(tab));
      await gone;
    }
    gate.resolve();
    await Promise.all(clicks);
    for (const [tab, label] of [
      [tabs[0], "acme"],
      [tabs[1], "birch"],
    ] as const) {
      await tab.waitForURL((url) => url.origin === at(label) && url.pathname === "/", {
        timeout: WAIT,
      });
      const me = await tab.evaluate("fetch('/api/v1/me').then((answer) => answer.json())");
      expect(me).toMatchObject({ person: { login: "Alice" } });
    }
    // Both are on the list of whoever is in them, each a link to its own address.
    const page = tabs[0];
    await vi.waitFor(
      async () => {
        await page.goto(`${ORIGIN}${FRONT_PAGES.workspaces}`);
        if (await page.getByRole("link", { name: /GitHub/ }).isVisible()) {
          await signIn(page);
        }
        await page.getByRole("link", { name: "Birch Studio" }).waitFor({ timeout: 5_000 });
      },
      { timeout: WAIT, interval: 500 },
    );
    await page.getByRole("link", { name: "Acme Orchards" }).click();
    await page.waitForURL((url) => url.origin === at("acme"));
    await alice.own.close();
  });

  it("is told that no workspace is at an address, in its own language, and is let in once one answers", async () => {
    const bob = await browserOf("bob");
    const page = await bob.open();
    await page.goto(`${at("nobody")}/p/orchard`);
    await heading(page, "There is no workspace at this address").waitFor();
    // One that cannot be reached now says so, asks again by itself, and gives way once it answers.
    let answers = false;
    await bob.own.route(`**${FRONT_ROUTES.me}`, async (route) => {
      if (answers) {
        await route.fallback();
      } else {
        await route.fulfill({
          status: 503,
          json: { error: { code: "workspace.unavailable", message: "Try again in a moment." } },
        });
      }
    });
    await page.goto(at("nobody"));
    await heading(page, "This workspace cannot be reached now").waitFor();
    answers = true;
    await heading(page, "There is no workspace at this address").waitFor({ timeout: WAIT });
    await bob.own.close();

    const korean = await browserOf("bob", {
      locale: "ko-KR",
      viewport: { width: 390, height: 844 },
    });
    const there = await korean.open();
    await there.goto(at("nobody"));
    await heading(there, "이 주소에는 워크스페이스가 없습니다").waitFor();
    expect(await isWide(there)).toBe(false);
    // And has a way on: to the list of their own, at the deployment's address.
    await there.getByRole("link", { name: "내 워크스페이스" }).click();
    await there.waitForURL(`${ORIGIN}${FRONT_PAGES.workspaces}`);
    await heading(there, "내 워크스페이스").waitFor();
    // The same from an address of the deployment's that is no page.
    await there.goto(`${ORIGIN}/nothing`);
    await there.getByRole("link", { name: "내 워크스페이스" }).click();
    await there.waitForURL(`${ORIGIN}${FRONT_PAGES.workspaces}`);
    await korean.own.close();
  });

  it("saves limits over none a colleague gave meanwhile, and follows them where nobody typed", async () => {
    const alice = await browserOf("alice");
    const [mine, theirs] = [await alice.open(), await alice.open()];
    const limits = (page: Page) => page.getByRole("form", { name: "Limits" });
    const field = (page: Page, name: string) => limits(page).getByLabel(name, { exact: true });
    const save = (page: Page) =>
      limits(page).getByRole("button", { name: "Save the limits" }).click();
    await mine.goto(`${ORIGIN}${FRONT_PAGES.operatorWorkspace("acme")}`);
    await signIn(mine);
    await mine.getByRole("link", { name: "Acme Orchards" }).click();
    await limits(mine).waitFor();
    await theirs.goto(`${ORIGIN}${FRONT_PAGES.operatorWorkspace("acme")}`);
    await field(theirs, "People").fill("40");
    await save(theirs);
    await limits(theirs).getByText("Saved.").waitFor();
    expect(await field(theirs, "People").inputValue()).toBe("40");

    // This page was drawn before that: what is typed on it is refused, kept, and said to be of what is over.
    await field(mine, "Files, in GB").fill("5");
    await save(mine);
    const behind = limits(mine).getByText("Somebody changed these limits while you were typing.");
    await behind.waitFor();
    const refusal = limits(mine).getByText("It was changed meanwhile.");
    expect(await refusal.isVisible()).toBe(false);
    expect(await field(mine, "Files, in GB").inputValue()).toBe("5");
    expect(await field(mine, "People").inputValue()).toBe("");
    await limits(mine).getByRole("button", { name: "Show them as they are now" }).click();
    expect(await behind.isVisible()).toBe(false);
    expect(await refusal.isVisible()).toBe(false);
    expect(await field(mine, "Files, in GB").inputValue()).toBe("");
    expect(await field(mine, "People").inputValue()).toBe("40");
    await field(mine, "Files, in GB").fill("5");
    await save(mine);
    await limits(mine).getByText("Saved.").waitFor();

    // Nobody typed in the other: once it reads the workspace again its form is of what holds now.
    expect(await field(theirs, "Files, in GB").inputValue()).toBe("");
    const naming = theirs.getByRole("form", { name: "Name an administrator" });
    await naming.getByRole("textbox").fill("carol");
    await naming.getByRole("button").click();
    await vi.waitFor(async () => {
      expect(await field(theirs, "Files, in GB").inputValue()).toBe("5");
    }, WAIT);
    expect(await field(theirs, "People").inputValue()).toBe("40");
    await alice.own.close();
  }, 180_000);

  it("takes back the invitation that is named and said yes to, and not the next at its place", async () => {
    const alice = await browserOf("alice");
    const page = await alice.open();
    await page.goto(`${ORIGIN}${FRONT_PAGES.operator}`);
    await signIn(page);
    await page.getByRole("link", { name: "Invitations" }).click();
    // The newest stands first: the orchard's, and under it the harbor's.
    for (const note of ["Harbor team", "Orchard team"]) {
      await page.getByLabel("Note", { exact: true }).fill(note);
      await page.getByRole("button", { name: "Make the link" }).click();
      await page.getByRole("listitem").filter({ hasText: note }).waitFor();
      // A press that comes twice makes none for whoever has the link out of the empty form.
      expect(await page.getByRole("button", { name: "Make the link" }).isDisabled()).toBe(true);
    }
    const rowOf = (note: string) => page.getByRole("listitem").filter({ hasText: note });
    // The link of the last one made stands there to be copied.
    const link = page.locator(".sc-copyable pre");
    await link.waitFor();
    const asked: string[] = [];
    const answers = [true, false, true];
    page.on("dialog", async (dialog) => {
      asked.push(dialog.message());
      await (answers.shift() === true ? dialog.accept() : dialog.dismiss());
    });
    await rowOf("Orchard team").getByRole("button").click();
    await rowOf("Orchard team").getByText("Taken back", { exact: true }).waitFor();
    expect(await link.isVisible()).toBe(false);
    // Another stands in its place now: a press there asks by its name, and takes nothing back unasked.
    await rowOf("Harbor team").getByRole("button").click();
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain("Orchard team");
    expect(asked[1]).toContain("Harbor team");
    await rowOf("Harbor team").getByRole("button").waitFor();
    await rowOf("Harbor team").getByText("Open", { exact: true }).waitFor();
    // One that a colleague takes back meanwhile says what became of it, and the list which.
    const open = await listOpenInvitations(deployment.control, new Date());
    const harbor = open.find(({ invitation }) => invitation.note === "Harbor team")?.invitation;
    expect(await revokeInvitation(deployment.control, harbor?.id ?? "", new Date())).toBe("done");
    await rowOf("Harbor team").getByRole("button").click();
    await page
      .getByRole("alert")
      .filter({ hasText: "this invitation was used or taken back already" })
      .waitFor();
    await rowOf("Harbor team").getByText("Taken back", { exact: true }).waitFor();
    await alice.own.close();
  }, 120_000);

  it("leads on from a workspace that is half made no more, to it or to the list", async () => {
    const alice = await browserOf("alice");
    const page = await alice.open();
    await page.goto(`${ORIGIN}${FRONT_PAGES.operator}`);
    await signIn(page);
    await heading(page, "Workspaces").waitFor();
    // Drawn while it was half made: made since, by a colleague, and one that is gone.
    const goOnWith = async (slug: string, id: string) => {
      const from = new URLSearchParams({ workspace: id, slug, name: "Acme Orchards" });
      await page.goto(`${ORIGIN}${FRONT_PAGES.operatorNew}?${from}`);
      const form = page.getByRole("form", { name: "New workspace" });
      await form.getByLabel("First administrator").fill("alice");
      await form.getByRole("button", { name: "Make the workspace" }).click();
      await form.getByRole("alert").filter({ hasText: "It was changed meanwhile." }).waitFor();
      return form;
    };
    const acme = await findWorkspaceRow(deployment.control, { slug: "acme" });
    const made = await goOnWith("acme", acme?.id ?? "");
    await made.getByRole("link", { name: "See the workspace" }).click();
    await heading(page, "Acme Orchards").waitFor();
    const gone = await goOnWith("gone", randomUUID());
    await gone.getByRole("link", { name: "All workspaces" }).click();
    await page.waitForURL(`${ORIGIN}${FRONT_PAGES.operator}`);
    await alice.own.close();
  }, 120_000);

  it("makes a workspace from the link an operator gives, and is let in to it", async () => {
    const alice = await browserOf("alice");
    const operator = await alice.open();
    await operator.goto(`${ORIGIN}${FRONT_PAGES.operatorInvitations}`);
    await signIn(operator);
    await operator.getByRole("link", { name: "Invitations" }).click();
    await operator.getByRole("button", { name: "Make the link" }).click();
    const link = (await operator.locator(".sc-copyable pre").textContent()) ?? "";
    expect(link).toContain(`${ORIGIN}/new?code=`);
    // The link takes the place of the form, and the focus goes to the head of it.
    expect(await focused(operator)).toBe("New invitation");
    // One of several is known by its note, and what took it back is gone from its row.
    await operator.getByLabel("Note").fill("Design team");
    await operator.getByRole("button", { name: "Make the link" }).click();
    await operator.getByRole("listitem").filter({ hasText: "Design team" }).waitFor();
    const taken = await hearing(operator);
    // Behind fifty others that are over its row is on a later page: the page itself says of it.
    await operator.route(`**${OPERATOR_ROUTES.invitations}*`, async (route) => {
      const response = await route.fetch();
      const list = (await response.json()) as { items: readonly { standing: string }[] };
      const items = list.items.filter(({ standing }) => standing === "open");
      await route.fulfill({ response, json: { ...list, items } });
    });
    operator.once("dialog", (dialog) => void dialog.accept());
    await operator.getByRole("button", { name: "Take it back: Design team" }).click();
    await vi.waitFor(async () => {
      expect(await taken()).toEqual([expect.stringMatching(/^Taken back: Design team, made ./)]);
    }, WAIT);
    const rows = operator.getByRole("listitem");
    await rows.filter({ hasText: "Design team" }).waitFor({ state: "detached" });
    expect(await focused(operator)).toBe("Invitations made");
    expect(await operator.getByText("Taken back: Design team").isVisible()).toBe(true);
    // Its link, which was the last one made, is not offered to be copied any more.
    expect(await operator.locator(".sc-copyable pre").isVisible()).toBe(false);

    // On a phone, to be read and made there without pushing the page about.
    const bob = await browserOf("bob", { viewport: { width: 390, height: 844 } });
    const page = await bob.open();
    await page.goto(link);
    await signIn(page);
    await page.waitForURL(link);
    await page.getByLabel("Name").fill("Harbor & Lab");
    await page.getByText("Your workspace is at harbor-lab.localhost").waitFor();
    expect(await isWide(page)).toBe(false);

    // Whoever stayed longer than the front door remembers them signs in again, and is back at
    // their invitation: it was not used.
    await bob.own.clearCookies();
    await page.getByRole("button", { name: "Make the workspace" }).click();
    await signIn(page);
    await page.waitForURL(link);
    await page.getByLabel("Name").fill("Harbor & Lab");
    const heard = await hearing(page);
    await page.getByRole("button", { name: "Make the workspace" }).click();
    // The press takes the form away: whoever does not see the page is taken to what came in its
    // place, and told each step and the end, in words that say nothing of the server.
    await heading(page, "Harbor & Lab").waitFor();
    expect(await focused(page)).toBe("Harbor & Lab");
    await heading(page, "Harbor & Lab is ready").waitFor({ timeout: WAIT });
    expect(await focused(page)).toBe("Harbor & Lab is ready");
    const said = await heard();
    expect(said.at(-1)).toBe("Harbor & Lab is ready");
    expect(said.length).toBeGreaterThan(1);
    for (const step of said.slice(0, -1)) {
      expect(step).toMatch(
        /^Being made: (Getting ready|Room for its data|Its first contents|You, as its administrator|A last check)$/,
      );
    }
    expect(await isWide(page)).toBe(false);
    await page.getByRole("link", { name: "Open the workspace" }).click();
    await page.waitForURL((url) => url.origin === at("harbor-lab"));
    await signIn(page);
    await page.waitForURL((url) => url.origin === at("harbor-lab") && url.pathname === "/");
    const me = await page.evaluate("fetch('/api/v1/me').then((answer) => answer.json())");
    expect(me).toMatchObject({ person: { login: "bob", role: "admin" } });
    // The settings of what is theirs now say of nothing in it that it went wrong.
    const directory = page.waitForResponse((answer) =>
      answer.url().endsWith(REST_ROUTES.workspaceDirectory),
    );
    await page.goto(`${at("harbor-lab")}/settings`);
    expect((await directory).status()).toBe(200);
    await heading(page, "Services").waitFor();
    await page.waitForLoadState("networkidle");
    expect(await page.getByRole("alert").allTextContents()).toEqual([]);
    await bob.own.close();

    // The link is used up, for the next who has it.
    const carol = await browserOf("carol");
    const late = await carol.open();
    await late.goto(link);
    await signIn(late);
    await heading(late, "This invitation cannot be used").waitFor();
    await carol.own.close();

    // The operator reads who made it as an invitation, and goes to it from the record.
    await operator.getByRole("link", { name: "Record" }).click();
    const act = operator.getByRole("listitem").filter({ hasText: "By an invitation" }).first();
    await act.getByRole("link", { name: "harbor-lab" }).click();
    await heading(operator, "Harbor & Lab").waitFor();
    // What a form did is said until something it is asked after that is refused.
    const naming = operator.getByRole("form", { name: "Name an administrator" });
    const named = operator.getByText(
      "carol becomes an administrator when they next sign in there.",
    );
    await naming.getByRole("textbox").fill("carol");
    await naming.getByRole("button").click();
    await named.waitFor();
    await naming.getByRole("textbox").fill("not a login");
    await naming.getByRole("button").click();
    await naming.getByRole("alert").waitFor();
    expect(await named.isVisible()).toBe(false);
    // Suspended, and then closed, by whoever has no more than the keyboard and what is read out.
    const asked: string[] = [];
    const answers = [true, false];
    operator.on("dialog", async (dialog) => {
      asked.push(dialog.message());
      await (answers.shift() === true ? dialog.accept() : dialog.dismiss());
    });
    await operator.getByRole("button", { name: "Suspend the workspace" }).press("Enter");
    await heading(operator, "It is suspended").waitFor();
    expect(await focused(operator)).not.toBe("");
    // The button that undoes it stands in its place: pressed once more, it asks and undoes nothing.
    await operator.getByRole("button", { name: "Open it again" }).click();
    expect(asked).toEqual([
      "Suspend Harbor & Lab?",
      expect.stringMatching(/^Open Harbor & Lab again\?/),
    ]);
    expect((await findWorkspaceRow(deployment.control, { slug: "harbor-lab" }))?.state).toBe(
      "suspended",
    );
    const closing = operator.getByRole("form", { name: "Close it" });
    await closing.getByText("Type harbor-lab to go on").waitFor();
    await closing.getByRole("textbox").fill("harbor-lab");
    await operator.getByRole("button", { name: "Close the workspace" }).press("Enter");
    await heading(operator, "It is closed").waitFor();
    expect(await focused(operator)).not.toBe("");
    // Whoever is in it reads at its address that it is closed, and is shown nothing of it.
    const visitor = await browserOf("bob");
    const shut = await visitor.open();
    expect((await shut.goto(`${at("harbor-lab")}/settings`))?.status()).toBe(403);
    await heading(shut, "This workspace is closed").waitFor();
    // No page deletes it: this one says from when it may be, and with which words, at the server.
    const words = "admin workspace delete harbor-lab --confirm harbor-lab";
    await operator.getByText(words, { exact: true }).waitFor();
    expect(await operator.getByRole("button", { name: /delete/i }).count()).toBe(0);
    answers.push(true);
    await operator.getByRole("button", { name: "Open it again" }).click();
    await operator.getByRole("form", { name: "Close it" }).waitFor();
    await shut.goto(`${at("harbor-lab")}/settings`);
    await shut.getByRole("link", { name: /GitHub/ }).waitFor();
    await visitor.own.close();
    // One that is being deleted there says so, and once it is gone the list says that.
    const row = await findWorkspaceRow(deployment.control, { slug: "harbor-lab" });
    await setWorkspaceState(deployment.control, row?.id ?? "", "deleting");
    await operator.reload();
    await heading(operator, "Being deleted").waitFor();
    await runWorkspaceAdmin(
      deployment.config,
      ["workspace", "delete", "harbor-lab", "--confirm", "harbor-lab"],
      {},
    );
    await operator.waitForURL(`${ORIGIN}${FRONT_PAGES.operator}`, { timeout: WAIT });
    await operator.getByText("harbor-lab was deleted.").waitFor();
    // One whose grant is taken away is asked to sign in, wherever they stand.
    await runWorkspaceAdmin(deployment.config, ["operator", "revoke", "alice"], {});
    await operator.goto(`${ORIGIN}${FRONT_PAGES.operatorInvitations}`);
    await heading(operator, "Operators").waitFor();
    await signIn(operator);
    await operator.getByText("This account is not an operator of this deployment.").waitFor();
    await alice.own.close();
  }, 240_000);
});
