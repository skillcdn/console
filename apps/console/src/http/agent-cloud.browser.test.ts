import process from "node:process";
import {
  agentPath,
  REST_ROUTES,
  restAgentEnvironmentsSchema,
  restAgentSchema,
  restAgentSessionSchema,
  restAgentSettingsSchema,
  restSignalsSchema,
} from "@skillcdn/console/api";
import type { Page } from "playwright";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { sayRole } from "../db/queries/hosting.js";
import { agentMoves, workspaces } from "../db/schema.js";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// The one page an agent account comes into its product's cloud by (ADR-0393), as a browser meets
// it: made for the cloud with no login, taken through the steps, left at one and come back to,
// with a wrong paste told and never sent, a change refused that loses nothing typed, and a move
// from a machine and back. The provider's own pages are not reached from here: what is brought
// from them is pasted, and its sign-in is brought as a file in another window.

const { console_, signedIn, commandOf } = browserOn(process.env);

let workspaceId: string;

/** The console's own runner role, up for an hour, or gone. */
const role = (up: boolean) =>
  sayRole(console_.harness.database, {
    workspaceId,
    instance: "0190a000-0000-7000-8000-00000000c10d",
    version: "0.9.0",
    now: new Date(),
    until: new Date(Date.now() + (up ? 3_600_000 : -1)),
  });
const settingsOf = async (page: Page, handle: string) =>
  restAgentSettingsSchema.parse(await sent(page, "GET", agentPath(handle, "settings")));
const change = (page: Page, handle: string, settings: unknown) =>
  sent(page, "PATCH", agentPath(handle, "settings"), { settings });
/** Its product's sign-in, brought as a file: what the product's own page would have ended in. */
const linkElsewhere = (page: Page, handle: string) =>
  sent(page, "POST", agentPath(handle, "product-sign-ins"), {
    driver: "codex-cloud",
    text: JSON.stringify({
      tokens: {
        id_token: "c".repeat(32),
        access_token: "a".repeat(32),
        refresh_token: "b".repeat(32),
      },
    }),
  });

/** The steps, by their place: the product, its sign-in, the desk, the place, the first word. */
const [WHERE, SIGN_IN, DESK, PLACE, FIRST] = [0, 1, 2, 3, 4] as const;
const step = (page: Page, at: number) => page.locator(".sc-step").nth(at);
/** The step pointed out as the next, by its place; -1 while there is none. */
const nextOf = (page: Page) =>
  page.evaluate(
    "[...document.querySelectorAll('.sc-step')].findIndex((one) => one.getAttribute('aria-current') === 'step')",
  );
const standsAt = async (page: Page, at: number) => {
  await expect.poll(() => nextOf(page), { timeout: 20_000 }).toBe(at);
};
const pasted = (page: Page, at: number) => step(page, at).locator("form.sc-agent-invitation");
/** Whether the page is as wide as the window and no wider. */
const fits = (page: Page) =>
  page.evaluate("document.documentElement.scrollWidth <= window.innerWidth");

beforeAll(async () => {
  // The workspace is there once somebody signed in.
  await (await signedIn(BROWSER_ADMIN)).context().close();
  const [workspace] = await drizzleOf(console_.harness.database)
    .select({ id: workspaces.id })
    .from(workspaces);
  workspaceId = workspace?.id ?? "";
});
beforeEach(async () => {
  await role(true);
});

describe("an agent account made for its product's cloud", () => {
  it("is offered the cloud only where the console runs accounts, and is made there with no login", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await role(false);
    await page.goto(`${console_.origin}/agents/new/account`);
    await page.locator(".sc-agent-proposal-chosen").waitFor();
    // As it was: a login it signs in with, and no question of where.
    expect(await page.locator('input[type="radio"]').count()).toBe(0);

    await role(true);
    await page.reload();
    const cloud = page.locator('input[type="radio"]').nth(1);
    await cloud.waitFor();
    // A machine stands chosen, and asks for what it always asked for.
    expect(await cloud.isChecked()).toBe(false);
    await page.getByText("GitHub login", { exact: true }).first().waitFor();
    await cloud.check();
    expect(await page.getByText("GitHub login", { exact: true }).count()).toBe(0);
    const add = page.getByRole("button", { name: "Add the agent account" });
    const handle = page.getByLabel("Handle");
    await page.getByLabel("Name", { exact: true }).fill("Mira");
    for (const rubbish of ["-mira", "a", "<b>mira</b>", "mi ra", "me"]) {
      await handle.fill(rubbish);
      await handle.blur();
      expect(await handle.getAttribute("aria-invalid"), rubbish).toBe("true");
      expect(await add.isDisabled(), rubbish).toBe(true);
    }
    await handle.fill("mira");
    await add.click();
    await page.waitForURL(`${console_.origin}/agents/mira/cloud`);
    await standsAt(page, SIGN_IN);
    expect(await step(page, WHERE).textContent()).toContain("It works with Codex");
    const made = restAgentSchema.parse(await sent(page, "GET", agentPath("mira")));
    expect(made.person).toMatchObject({ login: "@mira", kind: "agent" });
    await page.context().close();
  });

  it("goes on by itself as the sign-in is linked in another window, and is where it was after a reload", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/agents/mira/cloud`);
    await standsAt(page, SIGN_IN);
    await linkElsewhere(page, "mira");
    await standsAt(page, DESK);
    // Only the step that is next lies open; what was done can be opened again.
    expect(await page.locator(".sc-step details[open]").count()).toBe(1);
    await page.reload();
    await standsAt(page, DESK);

    // Nothing is taken from the page to be put anywhere: a form that is filled in, and one press.
    const form = step(page, DESK).getByRole("link", { name: "Open the form at GitHub" });
    expect(await form.getAttribute("href")).toBe(
      "https://github.com/new?name=desk-mira&visibility=private",
    );
    // The steps after it are of that repository: it is asked for, and not left for later.
    const made = pasted(page, DESK).getByRole("button", { name: "It is made" });
    expect(await made.isDisabled()).toBe(true);
    await page.context().close();
  });

  it("tells a wrong paste under its field, and takes an address to the steps after it and to another page and back, sending neither", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const changes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH") {
        changes.push(request.postData() ?? "");
      }
    });
    await page.goto(`${console_.origin}/agents/mira/cloud`);
    await standsAt(page, DESK);
    const form = pasted(page, DESK);
    const field = form.locator("input");
    const keep = form.getByRole("button", { name: "It is made" });
    for (const rubbish of [
      "hello there",
      "https://example.com/acme/desk",
      "<b>acme/desk</b>",
      "/",
    ]) {
      await field.fill(rubbish);
      await field.blur();
      await form.getByText("An address as https://github.com/owner/name").waitFor();
      expect(await keep.isDisabled(), rubbish).toBe(true);
      // Sent by the Enter key it goes no further either.
      await field.press("Enter");
    }
    await field.fill("https://github.com/acme/desk-mira/tree/main");
    await keep.click();
    await standsAt(page, PLACE);
    await step(page, PLACE).getByText("acme/desk-mira", { exact: true }).waitFor();
    // Whoever pressed goes on at the step that is next, by the keyboard too.
    expect(
      await page.evaluate(
        "document.activeElement.closest('.sc-step')?.getAttribute('aria-current')",
      ),
    ).toBe("step");
    // Whoever looks at another page of the console and comes back is where they were.
    await page.getByRole("link", { name: "Its settings" }).click();
    await page.waitForURL(/\/agents\/mira\/settings/);
    await page.goBack();
    await standsAt(page, PLACE);
    await step(page, PLACE).getByText("acme/desk-mira", { exact: true }).waitFor();
    await step(page, DESK).locator("summary").first().click();
    expect(await field.inputValue()).toBe("acme/desk-mira");
    await field.fill("https://github.com/acme/desk-mira.git");
    await keep.click();
    await standsAt(page, PLACE);
    // The browser keeps nothing of it: a page that is loaded anew asks for it.
    expect(await page.evaluate("localStorage.length + sessionStorage.length")).toBe(0);
    await page.reload();
    await standsAt(page, DESK);
    expect(await field.inputValue()).toBe("");
    // Which repository its desk is in is the agent's own to say, once the desk is there.
    expect(changes).toEqual([]);
    expect((await settingsOf(page, "mira")).settings.cloud).toBeUndefined();
    await page.context().close();
  });

  it("makes the environment's variables by one press, shown this once, is refused aloud where the line breaks, and has the agent begin", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const place = step(page, PLACE);
    const lines = place.locator("pre", { hasText: "CONSOLE_TOKEN=" });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const environments = async () =>
      restAgentEnvironmentsSchema.parse(await sent(page, "GET", agentPath("mira", "environments")))
        .items;
    const made: string[] = [];
    // Made anew, what was never used is ended, and what is at work somewhere stays good beside it.
    for (const [press, used] of [
      ["Make the variables", false],
      ["Make them anew", false],
      ["Make them anew", true],
    ] as const) {
      if (used) {
        const token = /^CONSOLE_TOKEN=(\S+)$/m.exec(made.at(-1) ?? "")?.[1];
        const headers = { authorization: `Bearer ${token}` };
        expect((await fetch(`${console_.origin}/api/v1/me`, { headers })).status).toBe(200);
        await expect.poll(async () => (await environments())[0]?.lastUsedAt ?? null).not.toBeNull();
      }
      await page.goto(`${console_.origin}/agents/mira/cloud`);
      await step(page, SIGN_IN).waitFor();
      if ((await nextOf(page)) !== PLACE) {
        await pasted(page, DESK).locator("input").fill("acme/desk-mira");
        await pasted(page, DESK).getByRole("button", { name: "It is made" }).click();
      }
      await standsAt(page, PLACE);
      await place.getByRole("button", { name: press }).click();
      await lines.waitFor();
      // The token is covered, which a picture of the page then holds, and copied whole.
      expect(await lines.textContent()).toMatch(/\nCONSOLE_TOKEN=cns_a_•+\n/);
      await place.getByRole("button", { name: "Copy: Environment variables" }).click();
      await place.getByRole("button", { name: "Copied: Environment variables" }).waitFor();
      // Windows gives a line's end back as two characters.
      const copied = String(await page.evaluate("navigator.clipboard.readText()"));
      made.push(copied.replaceAll("\r\n", "\n"));
      expect(made.at(-1)).toMatch(/\nCONSOLE_TOKEN=cns_a_[\w-]{43}\n/);
      await place.getByRole("button", { name: "Show" }).click();
      expect(await lines.textContent()).toBe(made.at(-1));
      await place.getByRole("button", { name: "Hide" }).click();
      expect(await lines.textContent()).toContain("CONSOLE_TOKEN=cns_a_•");
      expect(made.at(-1)).toContain(`CONSOLE_URL=${console_.origin}\n`);
      expect(made.at(-1)).toMatch(/\nNODE_USE_ENV_PROXY=1\nNODE_NO_WARNINGS=1$/);
      expect((await environments()).map(({ name }) => name)).toEqual(
        used ? ["desk-mira", "desk-mira"] : ["desk-mira"],
      );
      expect(await lines.count()).toBe(1);
    }
    expect(made[1]).not.toBe(made[0]);

    const form = pasted(page, PLACE).last();
    const field = form.locator("input");
    const keep = form.getByRole("button", { name: "Keep it and begin" });
    for (const rubbish of [
      "<script>alert(1)</script>",
      "https://chatgpt.com/settings/codex-cloud",
      "https://example.com/codex/settings/environment/68a1b2c3d4e5",
      "two words",
      "e".repeat(400),
    ]) {
      await field.fill(rubbish);
      await field.blur();
      expect(await field.getAttribute("aria-invalid"), rubbish).toBe("true");
      expect(await keep.isDisabled(), rubbish).toBe(true);
    }
    await field.fill("https://chatgpt.com/settings/codex-cloud/environments/68a1b2c3d4e5/edit");
    await page.route("**/api/v1/agents/mira/settings", (route) =>
      route.request().method() === "PATCH" ? route.abort() : route.fallback(),
    );
    const told = async () =>
      restSignalsSchema
        .parse(await sent(page, "GET", agentPath("mira", "signals")))
        .items.filter((signal) => signal.text.includes("console agent setup --cloud"));
    await keep.click();
    await page.locator(".sc-callout-danger").first().waitFor();
    expect(await field.inputValue()).toContain("68a1b2c3d4e5");
    expect(await lines.count()).toBe(1);
    expect(await told()).toHaveLength(0);
    await page.unroute("**/api/v1/agents/mira/settings");
    await keep.click();
    await standsAt(page, FIRST);
    // The agent has its first word already: it sets its desk up, and nobody else does.
    await step(page, FIRST).getByText("It was asked. Its answer comes here.").waitFor();
    expect(await told()).toHaveLength(1);
    // The step is done and folds; what is shown this once is still there to be opened.
    expect(await lines.count()).toBe(1);
    expect((await settingsOf(page, "mira")).settings).toMatchObject({
      runs: "hosted",
      driver: "codex-cloud",
      cloud: { environment: "68a1b2c3d4e5" },
    });
    // Once the agent said where its desk is, the step says so, and there is nothing to ask it.
    await change(page, "mira", {
      cloud: { environment: "68a1b2c3d4e5", repository: "acme/desk-mira" },
    });
    await expect
      .poll(() => step(page, DESK).textContent())
      .toContain("The account has set it up: acme/desk-mira");
    expect(await page.getByRole("button", { name: "Have it set up its desk" }).count()).toBe(0);
    await page.context().close();
  });

  it("loses nothing to a second window: one refused shows what stands, and its words are still typed", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    // What the page is told of a change elsewhere is held off, as a line that is down holds it.
    await page.route(`**${REST_ROUTES.changes}**`, (route) => route.abort());
    await page.goto(`${console_.origin}/agents/mira/cloud`);
    await standsAt(page, FIRST);
    const environment = `0190a000-0000-7000-8000-00000000c0de~asenvcfg_${"0a".repeat(16)}`;
    await change(page, "mira", { cloud: { repository: "acme/elsewhere", environment } });
    await step(page, PLACE).locator("summary").first().click();
    const form = pasted(page, PLACE).last();
    await form.locator("input").fill("mine");
    await form.getByRole("button", { name: "Keep it and begin" }).click();
    await page.locator(".sc-callout-danger").first().waitFor();
    expect((await settingsOf(page, "mira")).settings.cloud).toEqual({
      repository: "acme/elsewhere",
      environment,
    });
    const there = step(page, PLACE).getByRole("link", { name: "Open it at the product's page" });
    await expect
      .poll(() => there.first().getAttribute("href"))
      .toBe(`https://chatgpt.com/settings/codex-cloud?configId=${environment}`);
    expect(await form.locator("input").inputValue()).toBe("mine");
    await form.getByRole("button", { name: "Keep it and begin" }).click();
    await expect
      .poll(async () => (await settingsOf(page, "mira")).settings.cloud, { timeout: 15_000 })
      .toEqual({ repository: "acme/elsewhere", environment: "mine" });
    // Its desk is there, so nothing asks it to set that up a second time.
    const { items } = restSignalsSchema.parse(
      await sent(page, "GET", agentPath("mira", "signals")),
    );
    expect(items.filter((one) => one.text.includes("console agent setup --cloud"))).toHaveLength(1);
    await page.context().close();
  });

  it("says that the console runs nothing now, keeps what is done, and is as wide as a phone in both languages", async () => {
    const page = await signedIn(BROWSER_ADMIN, { viewport: { width: 360, height: 780 } });
    const read: string[] = [];
    try {
      for (const language of ["en", "ko"]) {
        await sent(page, "PATCH", REST_ROUTES.me, { language });
        await role(false);
        await page.goto(`${console_.origin}/agents/mira/cloud`);
        await standsAt(page, FIRST);
        await page.locator(".sc-callout-danger").first().waitFor();
        await page.evaluate(
          "for (const one of document.querySelectorAll('.sc-step details')) one.open = true",
        );
        expect(await fits(page), language).toBe(true);
        read.push((await page.locator(".sc-steps").textContent()) ?? "");
      }
      expect(read[1]).not.toBe(read[0]);
      expect(read.join("\n")).not.toMatch(/undefined|\[object/);
    } finally {
      await sent(page, "PATCH", REST_ROUTES.me, { language: "en" });
    }
    await page.context().close();
  });
});

describe("an account that moves", () => {
  /** What its runner says on its machine, as each half minute. */
  let beats: () => Promise<unknown>;
  beforeAll(async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "dana",
      handle: "nell",
      name: "Nell",
    });
    await change(page, "nell", { driver: "codex" });
    await page.context().close();
    // Heard from a machine: what its runner there says as it starts.
    const headers = await commandOf("dana");
    const says = async (method: string, path: string, body: unknown): Promise<unknown> => {
      const answer = await fetch(`${console_.origin}${path}`, {
        method,
        headers,
        body: JSON.stringify(body),
      });
      expect(answer.ok, `${path}: ${answer.status}`).toBe(true);
      return await answer.json();
    };
    const product = { driver: "codex", name: "Codex", version: "0.140.0", tried: true };
    const machine = { name: "mac-mini", os: "macOS 15.1", user: "nell" };
    const { id } = restAgentSessionSchema.parse(
      await says("POST", agentPath("me", "sessions"), {
        product,
        model: "invented-model",
        effort: null,
        resumed: false,
        machine,
      }),
    );
    beats = () =>
      says("PUT", agentPath("me", "runner"), {
        state: "running",
        reason: "started",
        delivered: 0,
        session: id,
        machine,
        runner: "0.9.0",
        product,
        offers: { models: [], efforts: [], steer: true, images: true, resume: true },
        running: { model: null, effort: null },
        sources: [],
        usage: [],
        reasonAt: new Date().toISOString(),
        signIn: null,
      });
    await beats();
  });

  it("gets ready on its machine while its place is made, and moves by itself once both are there", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const changes: unknown[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH") {
        changes.push(JSON.parse(request.postData() ?? "null"));
      }
    });
    await page.goto(`${console_.origin}/agents/nell/cloud`);
    await standsAt(page, WHERE);
    const where = step(page, WHERE);
    // One that is stopped gets nothing ready, though its machine is on.
    const stopped = "It is stopped, and gets ready once it is restarted.";
    await sent(page, "POST", agentPath("nell", "signals"), { kind: "stop" });
    await page.reload();
    await where.getByText(stopped).waitFor();
    await sent(page, "POST", agentPath("nell", "signals"), { kind: "restart" });
    await beats();
    await page.reload();
    await where.getByRole("button", { name: "Move it to the cloud" }).waitFor();
    expect(await where.getByText(stopped).count()).toBe(0);
    await where.getByRole("button", { name: "Move it to the cloud" }).click();
    await standsAt(page, SIGN_IN);
    await where.getByText("It gathers what goes along.").waitFor();
    // Its sign-in and its place are not there: it is not taken from its machine, now or later.
    expect(await where.getByRole("button", { name: "Move it now" }).isDisabled()).toBe(true);

    // Its place is made with the desk it has: whoever does not wait for it names that here.
    await linkElsewhere(page, "nell");
    await standsAt(page, DESK);
    expect(await pasted(page, PLACE).count()).toBe(0);
    const desk = pasted(page, DESK);
    await desk.locator("input").fill("git@github.com:acme/desk-nell.git");
    await desk.getByRole("button", { name: "Keep it" }).click();
    await standsAt(page, PLACE);
    expect((await settingsOf(page, "nell")).settings).toEqual({ driver: "codex" });

    // It names it itself as it gets ready, and says so by its command: the page goes on by itself.
    const headers = await commandOf("dana");
    for (const [method, path, body] of [
      ["PATCH", "settings", { settings: { cloud: { repository: "acme/desk-nell" } } }],
      [
        "PUT",
        "move/prepared",
        { brought: ["Its notes: notes/ in the desk"], stays: [], needs: [] },
      ],
    ] as const) {
      const said = await fetch(`${console_.origin}${agentPath("me", ...path.split("/"))}`, {
        method,
        headers,
        body: JSON.stringify(body),
      });
      expect(said.ok, path).toBe(true);
    }
    await where.getByText("It moves by itself once this is there.").waitFor();
    await step(page, DESK).getByRole("link", { name: "acme/desk-nell" }).waitFor();
    const form = pasted(page, PLACE).last();
    await form.locator("input").fill("e2e-environment");
    await form.getByRole("button", { name: "Keep it" }).click();
    await standsAt(page, FIRST);
    await expect
      .poll(async () => (await settingsOf(page, "nell")).settings, { timeout: 20_000 })
      .toEqual({
        runs: "hosted",
        driver: "codex-cloud",
        cloud: { repository: "acme/desk-nell", environment: "e2e-environment" },
      });
    // The page named its place, and the console moved it there.
    expect(changes).toHaveLength(1);
    expect(JSON.stringify(changes)).not.toContain('"runs"');
    await page.getByText("What goes along and what stays").click();
    await page.getByText("Its notes: notes/ in the desk").waitFor();
    await page.context().close();
  });

  it("goes back to a machine from the same page, at once where nobody waits for it", async () => {
    // Its runner began there, and told it first what it brought: until then it goes back as it stands.
    await drizzleOf(console_.harness.database).update(agentMoves).set({ owes: null });
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/agents/nell/cloud`);
    await standsAt(page, FIRST);
    await page.getByText("To have it work on a machine").click();
    await page.getByRole("button", { name: "Move it to a machine" }).click();
    await page.getByText("It gathers what goes along.").waitFor();
    expect((await settingsOf(page, "nell")).settings.runs).toBe("hosted");
    await page.getByRole("button", { name: "Move it now" }).click();
    await page.getByText("It works on a machine now. Where none is set up").waitFor();
    const { settings } = await settingsOf(page, "nell");
    expect(settings.runs).not.toBe("hosted");
    expect(settings.driver).toBe("codex");
    // The desk's repository is told of still: it is the account's wherever it works.
    expect(settings.cloud).toMatchObject({ repository: "acme/desk-nell" });
    await page.context().close();
  });

  it("asks for a login where it has none, before it can go to a machine", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/agents/mira/cloud`);
    await standsAt(page, FIRST);
    await page.getByText("To have it work on a machine").click();
    expect(await page.getByRole("button", { name: "Move it to a machine" }).count()).toBe(0);
    const login = page.getByLabel("GitHub login");
    for (const rubbish of ["@mira", "mira bot", "-mira", "m".repeat(40)]) {
      await login.fill(rubbish);
      await login.press("Enter");
      expect(await login.getAttribute("aria-invalid"), rubbish).toBe("true");
    }
    await login.fill("mira-bot");
    await login.press("Enter");
    await page.getByRole("button", { name: "Move it to a machine" }).waitFor();
    const { person } = restAgentSchema.parse(await sent(page, "GET", agentPath("mira")));
    expect(person).toMatchObject({ login: "mira-bot" });
    expect(
      restAgentEnvironmentsSchema.parse(await sent(page, "GET", agentPath("mira", "environments")))
        .items,
    ).toHaveLength(2);
    await page.context().close();
  });
});
