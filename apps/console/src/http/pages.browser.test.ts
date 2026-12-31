import { randomBytes } from "node:crypto";
import process from "node:process";
import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  REST_ROUTES,
  restConnectionSchema,
} from "@skillcdn/console/api";
import type { Locator, Page, Route } from "playwright";
import { describe, expect, it } from "vitest";
import { browserOn, holding, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";
import { tinyPng } from "../testing/picture-bytes.js";
import { CHAT_PLUGIN_DIR } from "../testing/plugins.js";

// What a page does once the console answered, which a drawing of its markup cannot show: a read
// that failed is said where what was read would stand, and a form the console refused keeps what
// was typed in it. The package's tests draw each of these states; that a page gets into them is
// seen here, with the console's answer to one request put in its place by the browser.

const { console_, newPage, signedIn, commandOf } = browserOn(process.env, {
  // The fixture whose secret keeps a value per key, for the form of such a secret.
  plugins: [{ name: "console-plugin-chat", dir: CHAT_PLUGIN_DIR }],
});

/** A failure the pages have no words of their own for, so that each says what it could not read. */
const FAILED = {
  status: 500,
  contentType: "application/json",
  body: JSON.stringify({ error: { code: "test.unread", message: "The read failed." } }),
};

/**
 * Has the console's answer to some of the page's requests be another, from now on: `answer`
 * where `asked` says so of a request. Answers the way to take it back.
 */
async function answering(
  page: Page,
  asked: (method: string, url: URL) => boolean,
  answer: { readonly status: number; readonly contentType: string; readonly body: string },
): Promise<() => Promise<void>> {
  const handler = async (route: Route) => {
    const request = route.request();
    if (asked(request.method(), new URL(request.url()))) {
      await route.fulfill(answer);
    } else {
      await route.fallback();
    }
  };
  await page.route("**/api/v1/**", handler);
  return () => page.unroute("**/api/v1/**", handler);
}

/** A read of one path, whatever its query. */
const readOf =
  (path: string, also: (url: URL) => boolean = () => true) =>
  (method: string, url: URL): boolean =>
    method === "GET" && url.pathname === path && also(url);

/** What the page's main part says, as text. */
const mainOf = async (page: Page): Promise<string> => (await page.textContent(".sc-main")) ?? "";

/** Whether the agent account of these tests was made: once, by whichever test asks first. */
let miraMade = false;

/** Makes the agent account `mira`, whose login at the fixture's host is `dana`, as the administrator. */
async function mira(admin: Page): Promise<void> {
  if (!miraMade) {
    await sent(admin, "POST", "/api/v1/agents", {
      host: "gh",
      login: "dana",
      handle: "mira",
      name: "Mira",
      title: "Release engineer",
    });
    miraMade = true;
  }
}

describe("a read of a page's own that failed", () => {
  it("is said where what was read would stand, and never left as a wait or as nothing", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "web", name: "Web" });
    const task = (await sent(page, "POST", "/api/v1/projects/web/tasks", {
      title: "Ship the release",
    })) as { readonly id: string; readonly number: number };
    const me = (await sent(page, "GET", "/api/v1/me")) as {
      readonly person: { readonly id: string };
    };

    // The board's archive: the failure in the list's place, and the list once it is read.
    let back = await answering(
      page,
      readOf("/api/v1/projects/web/tasks", (url) => url.searchParams.get("archived") === "true"),
      FAILED,
    );
    await page.goto(`${console_.origin}/projects/web/archive`);
    await page.waitForSelector("text=The archived tasks could not be read.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    expect(await mainOf(page)).not.toContain("Nothing is put away");
    await back();
    await page.reload();
    await page.waitForSelector("text=Nothing is put away");
    expect(await mainOf(page)).not.toContain("could not be read");

    // A project's settings: its rules and the workspace's under them come in one answer.
    back = await answering(page, readOf("/api/v1/projects/web/rules"), FAILED);
    await page.goto(`${console_.origin}/projects/web/settings`);
    await page.waitForSelector("text=The rules could not be read.");
    await expect.poll(() => page.locator("text=The rules could not be read.").count()).toBe(2);
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.reload();
    await page.waitForSelector("text=This project adds no rules of its own");
    expect(await mainOf(page)).not.toContain("could not be read");

    // The workspace's settings: its rules, and who keeps the skills with the notes that wait.
    back = await answering(
      page,
      (method, url) =>
        method === "GET" &&
        (url.pathname === "/api/v1/rules" || url.pathname === "/api/v1/pack-notes"),
      FAILED,
    );
    await page.goto(`${console_.origin}/settings`);
    await page.waitForSelector("text=The rules could not be read.");
    await page.waitForSelector("text=The notes could not be read.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.reload();
    await page.waitForSelector("text=The console's rules always hold here.");
    expect(await mainOf(page)).not.toContain("could not be read");

    // One person's agents, for an administrator.
    back = await answering(page, readOf(`/api/v1/people/${me.person.id}/tokens`), FAILED);
    await page.goto(`${console_.origin}/people/${me.person.id}/agents`);
    await page.waitForSelector("text=The agents could not be read.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.reload();
    await page.waitForSelector("text=No agent is connected");

    // A task's page: the parts read beside the task, named; the task itself is shown.
    const of = `/api/v1/projects/web/tasks/${task.id}`;
    back = await answering(
      page,
      (method, url) =>
        method === "GET" &&
        (url.pathname === `${of}/follow` ||
          url.pathname === `${of}/comments` ||
          (url.pathname === "/api/v1/projects/web/events" && url.searchParams.has("task"))),
      FAILED,
    );
    await page.goto(`${console_.origin}/projects/web/tasks/${task.number}`);
    await page.waitForSelector(
      "text=Some of this task could not be read: its notifications, the discussion, what happened.",
    );
    expect(await mainOf(page)).toContain("Ship the release");
    await back();
    await page.reload();
    await page.waitForSelector("text=What happened");
    expect(await mainOf(page)).not.toContain("could not be read");

    await page.context().close();
  });
});

describe("a read that failed, and what is not there", () => {
  it("are said apart: a task, a page's versions, an earlier version, the documents", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "reads", name: "Reads" });
    const task = (await sent(page, "POST", "/api/v1/projects/reads/tasks", {
      title: "Put away the notes",
    })) as { readonly id: string; readonly number: number };
    // A task put away is not among the board's: its page asks for it by itself.
    await sent(page, "POST", `/api/v1/projects/reads/tasks/${task.id}/archive`);

    // The task: a read that failed is said as that, and read again at a press.
    let back = await answering(page, readOf(`/api/v1/projects/reads/tasks/${task.number}`), FAILED);
    await page.goto(`${console_.origin}/projects/reads/tasks/${task.number}`);
    await page.waitForSelector("text=The task could not be read.");
    expect(await mainOf(page)).not.toContain("No such task");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.locator(".sc-main button:text-is('Try again')").click();
    await page.waitForSelector(".sc-main >> text=Put away the notes");
    expect(await mainOf(page)).not.toContain("could not be read");
    // A number no task has: the console says so, and so does the page.
    await page.goto(`${console_.origin}/projects/reads/tasks/9999`);
    await page.waitForSelector("text=No such task");
    expect(await mainOf(page)).not.toContain("could not be read");

    // The project itself, one of whose reads failed: said as that, with the way to read it
    // again, and never as a project that is not there. Its goals are among what it holds; its
    // runs are not, read by the page of their task (ADR-0271).
    back = await answering(page, readOf("/api/v1/projects/reads/goals"), FAILED);
    await page.goto(`${console_.origin}/projects/reads/tasks/${task.number}`);
    await page.waitForSelector("text=The project could not be read.");
    expect(await mainOf(page)).not.toContain("No such project");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    await back();
    await page.locator(".sc-main button:text-is('Try again')").click();
    await page.waitForSelector(".sc-main >> text=Put away the notes");
    expect(await mainOf(page)).not.toContain("could not be read");
    // A project there is not: the console says so, and so does the page.
    await page.goto(`${console_.origin}/projects/nowhere/tasks/1`);
    await page.waitForSelector("text=No such project");
    expect(await mainOf(page)).not.toContain("could not be read");

    // A page's versions: said under Versions, where the list left the page without a word.
    const doc = "/api/v1/projects/reads/docs/notes";
    await sent(page, "PUT", doc, { title: "Notes", body: "The first words." });
    await sent(page, "PUT", doc, { title: "Notes", body: "The second words.", baseVersion: 1 });
    const versions = 'section[aria-label="Versions"]';
    back = await answering(page, readOf(`${doc}/versions`), FAILED);
    await page.goto(`${console_.origin}/projects/reads/docs/notes`);
    await page.waitForSelector(`${versions} >> text=The versions could not be read.`);
    expect(await page.locator(`${versions} .sc-versions`).count()).toBe(0);
    expect(await mainOf(page)).toContain("The second words.");
    await back();
    await page.reload();
    await page.waitForSelector(`${versions} .sc-versions`);
    expect(await page.textContent(versions)).not.toContain("could not be read");

    // An earlier version by its address: its read that failed is said over the latest, which
    // is shown in its place and is no longer taken for the one asked for.
    back = await answering(page, readOf(`${doc}/versions/1`), FAILED);
    await page.goto(`${console_.origin}/projects/reads/docs/notes?version=1`);
    await page.waitForSelector("text=Version 1 could not be read. The latest is shown.");
    expect(await mainOf(page)).toContain("The second words.");
    await back();
    await page.reload();
    await page.waitForSelector(".sc-main >> text=The first words.");
    expect(await mainOf(page)).not.toContain("could not be read");
    // A version the page has not: the console says so, and the page says that.
    await page.goto(`${console_.origin}/projects/reads/docs/notes?version=9`);
    await page.waitForSelector("text=This page has no version 9. The latest is shown.");
    expect(await mainOf(page)).toContain("The second words.");
    expect(await mainOf(page)).not.toContain("could not be read");

    // The documents themselves: the failure is said, nothing waits under it, and they are read
    // again at a press.
    back = await answering(page, readOf("/api/v1/projects/reads/docs"), FAILED);
    await page.goto(`${console_.origin}/projects/reads/docs`);
    await page.waitForSelector("text=The documents could not be loaded.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    expect(await mainOf(page)).not.toContain("No pages yet");
    await back();
    await page.locator(".sc-main button:text-is('Try again')").click();
    await page.waitForSelector(".sc-main a:text-is('Notes')");
    expect(await mainOf(page)).not.toContain("could not be loaded");
    expect(await page.locator(".sc-main button:text-is('Try again')").count()).toBe(0);
    // A page by its address, whose read failed: the same, and the page once it is read.
    back = await answering(page, readOf(doc), FAILED);
    await page.goto(`${console_.origin}/projects/reads/docs/notes`);
    await page.waitForSelector("text=The documents could not be loaded.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    expect(await mainOf(page)).not.toContain("No page at this path");
    await back();
    await page.locator(".sc-main button:text-is('Try again')").click();
    await page.waitForSelector(".sc-main >> text=The second words.");
    expect(await mainOf(page)).not.toContain("could not be loaded");
    // A search that failed: said, nothing waits under it, and it is searched again at a press.
    back = await answering(
      page,
      readOf("/api/v1/projects/reads/docs", (url) => url.searchParams.has("q")),
      FAILED,
    );
    await page.goto(`${console_.origin}/projects/reads/docs?q=Notes`);
    await page.waitForSelector("text=The search did not go.");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    expect(await mainOf(page)).not.toContain("No page has these words");
    await back();
    await page.locator(".sc-main button:text-is('Try again')").click();
    await page.waitForSelector(".sc-main a:text-is('Notes')");
    expect(await mainOf(page)).not.toContain("did not go");
    expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);

    await page.context().close();
  });
});

describe("a form the console refused", () => {
  /** The console's refusal of a secret, as it answers one too many. */
  const REFUSED = {
    status: 409,
    contentType: "application/json",
    body: JSON.stringify({
      error: { code: "secret.too_many", message: "The account keeps as many secrets as one may." },
    }),
  };
  const refusal = "The account keeps as many secrets as one may.";

  it("keeps the secret that was typed, a supervisor's and a member's offer, until it is taken", async () => {
    // A value of the moment: nothing shaped like a credential stands in the source.
    const value = randomBytes(12).toString("hex");
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);

    // A supervisor seeds a secret among what is kept of the account.
    await admin.goto(`${console_.origin}/agents/mira/settings`);
    const seed = admin.locator('form[aria-label="Seed a secret"]');
    await seed.waitFor();
    await seed.locator('input[aria-label="Name"]').fill("mail-password");
    await seed.locator('input[aria-label="Value"]').fill(value);
    let back = await answering(
      admin,
      (method, url) => method === "PUT" && url.pathname.startsWith("/api/v1/agents/mira/secrets/"),
      REFUSED,
    );
    await seed.locator('button[type="submit"]').click();
    await admin.waitForSelector(`text=${refusal}`);
    // Refused, the name and the value are there to be sent again.
    expect(await seed.locator('input[aria-label="Name"]').inputValue()).toBe("mail-password");
    expect(await seed.locator('input[aria-label="Value"]').inputValue()).toBe(value);
    await back();
    await seed.locator('button[type="submit"]').click();
    // Taken, the secret is listed by its name and the fields are emptied.
    await admin.waitForSelector(".sc-agent-secret-list code:text-is('mail-password')");
    await expect.poll(() => seed.locator('input[aria-label="Name"]').inputValue()).toBe("");
    expect(await seed.locator('input[aria-label="Value"]').inputValue()).toBe("");
    await admin.context().close();

    // A member who supervises it not offers one, at the same address.
    const member = await signedIn("bob");
    await member.goto(`${console_.origin}/agents/mira/settings`);
    const offer = member.locator('form[aria-label="Offer a secret"]');
    await offer.waitFor();
    const fields = offer.locator("input.sc-input");
    await fields.nth(0).fill("deploy-key");
    await offer.locator('input[type="password"]').fill(value);
    await offer.locator("label:has-text('What it is for') input").fill("The release's key");
    back = await answering(
      member,
      (method, url) => method === "POST" && url.pathname === "/api/v1/agents/mira/secret-offers",
      REFUSED,
    );
    await offer.locator('button[type="submit"]').click();
    await member.waitForSelector(`text=${refusal}`);
    expect(await fields.nth(0).inputValue()).toBe("deploy-key");
    expect(await offer.locator('input[type="password"]').inputValue()).toBe(value);
    expect(await offer.locator("label:has-text('What it is for') input").inputValue()).toBe(
      "The release's key",
    );
    await back();
    await offer.locator('button[type="submit"]').click();
    await member.waitForSelector(".sc-agent-secret-list code:text-is('deploy-key')");
    await expect.poll(() => fields.nth(0).inputValue()).toBe("");
    expect(await offer.locator('input[type="password"]').inputValue()).toBe("");
    expect(await offer.locator("label:has-text('What it is for') input").inputValue()).toBe("");
    await member.context().close();
  });

  it("says right under a name that is none what one may be, and nothing of one on its way", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);
    const member = await signedIn("bob");
    for (const [page, title] of [
      [admin, "Seed a secret"],
      [member, "Offer a secret"],
    ] as const) {
      await page.goto(`${console_.origin}/agents/mira/settings`);
      const form = page.getByRole("form", { name: title });
      const name = form.getByLabel("Name", { exact: true });
      const said = form.getByRole("alert");
      await name.pressSequentially("git.");
      expect(await said.count(), title).toBe(0);
      await name.pressSequentially("to ken");
      expect(await said.textContent()).toBe(
        "Small letters, digits, dots, hyphens and underscores, with a letter or a digit first and last: git.token.",
      );
      expect(await name.getAttribute("aria-invalid")).toBe("true");
      expect(await name.getAttribute("aria-describedby")).toBe(await said.getAttribute("id"));
      // Left as it is on the way to one, it is none.
      await name.fill("git.");
      expect(await said.count(), title).toBe(0);
      await name.blur();
      await expect.poll(() => said.count()).toBe(1);
      await name.fill("git.token");
      expect(await said.count(), title).toBe(0);
      expect(await name.getAttribute("aria-invalid")).toBe("false");
    }
    // The service an account elsewhere is at, before the name there is said.
    const elsewhere = admin.getByRole("form", { name: "Add an account elsewhere" });
    const service = elsewhere.getByLabel("Service");
    await service.fill("git hub");
    const said = elsewhere.getByRole("alert");
    expect(await said.textContent()).toContain("A service is named in small letters");
    expect(await service.getAttribute("aria-describedby")).toBe(await said.getAttribute("id"));
    await service.fill("github");
    expect(await said.count()).toBe(0);
    await member.context().close();
    await admin.context().close();
  });

  /** A refusal of the console's own, by its code, as it answers what is one too many. */
  const refused = (code: string) => ({
    status: 409,
    contentType: "application/json",
    body: JSON.stringify({ error: { code, message: "Refused." } }),
  });

  it("keeps a comment with its files, a new category, a plugin's secret and a file put on a page", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await sent(admin, "POST", "/api/v1/projects", { key: "forms", name: "Forms" });
    const task = (await sent(admin, "POST", "/api/v1/projects/forms/tasks", {
      title: "Write the notes",
    })) as { readonly id: string; readonly number: number };

    // A comment with a file: refused, the words and the file stay in the form.
    await admin.goto(`${console_.origin}/projects/forms/tasks/${task.number}`);
    const comment = admin.locator('form[aria-label="Write a comment"]');
    await comment.waitFor();
    await comment.locator("textarea").fill("The notes are in the file.");
    await comment
      .locator("input.sc-comment-file-input")
      .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
    await comment.locator(".sc-chosen-file >> text=notes.txt").waitFor();
    let back = await answering(
      admin,
      (method, url) =>
        method === "POST" && url.pathname === `/api/v1/projects/forms/tasks/${task.id}/comments`,
      refused("comment.too_many"),
    );
    await comment.locator('button[type="submit"]').click();
    // Said at the words, which are marked and take the focus back, and nowhere else on the page.
    const tooMany = "The task has as many comments as it can hold.";
    await comment.locator(`[role="alert"] >> text=${tooMany}`).waitFor();
    expect(await admin.locator(`text=${tooMany}`).count()).toBe(1);
    await expect
      .poll(() => admin.evaluate("document.activeElement?.getAttribute('aria-label')"))
      .toBe("Write a comment");
    const tied = await comment.locator("textarea").getAttribute("aria-describedby");
    expect(await admin.locator(`[id="${tied}"]`).textContent()).toBe(tooMany);
    expect(await comment.locator("textarea").getAttribute("aria-invalid")).toBe("true");
    expect(await comment.locator("textarea").inputValue()).toBe("The notes are in the file.");
    expect(await comment.locator(".sc-chosen-file").count()).toBe(1);
    expect(await comment.locator(".sc-chosen-file").textContent()).toContain("notes.txt");
    await back();
    await comment.locator('button[type="submit"]').click();
    // Taken, the comment is in the discussion with its file, and the form holds nothing.
    await admin.waitForSelector(".sc-comment >> text=The notes are in the file.");
    await expect.poll(() => comment.locator("textarea").inputValue()).toBe("");
    expect(await comment.locator(".sc-chosen-file").count()).toBe(0);
    expect(await mainOf(admin)).not.toContain("as many comments");
    expect(await comment.locator("textarea").getAttribute("aria-invalid")).toBeNull();

    // A new category: the console's own refusal of a key that is taken leaves the name and the key.
    await sent(admin, "POST", "/api/v1/categories", {
      key: "kept-form",
      name: "Kept before",
      color: "gray",
    });
    await admin.goto(`${console_.origin}/categories`);
    const category = admin.locator('form[aria-label="Add a category"]');
    await category.waitFor();
    const typed = category.locator("input.sc-input");
    await typed.nth(0).fill("Kept form");
    expect(await typed.nth(1).inputValue()).toBe("kept-form");
    await category.locator('button[type="submit"]').click();
    await admin.waitForSelector("text=A category with this key already exists.");
    expect(await typed.nth(0).inputValue()).toBe("Kept form");
    expect(await typed.nth(1).inputValue()).toBe("kept-form");
    await typed.nth(1).fill("kept-form-2");
    await category.locator('button[type="submit"]').click();
    await admin.waitForSelector(".sc-category-list code:text-is('kept-form-2')");
    await expect.poll(() => typed.nth(0).inputValue()).toBe("");
    expect(await typed.nth(1).inputValue()).toBe("");

    // A plugin's secret: the value typed unseen stays in its field until the console took it.
    const value = randomBytes(12).toString("hex");
    await sent(admin, "POST", "/api/v1/plugins/gate/enable", {
      consent: ["endpoints", "files"],
      board: null,
      projects: "all",
    });
    await admin.goto(`${console_.origin}/settings/plugins/gate`);
    const settings = admin.locator('section[aria-label="Settings"]');
    const secret = settings.locator('input[type="password"]');
    await secret.waitFor();
    await secret.fill(value);
    back = await answering(
      admin,
      (method, url) => method === "PUT" && url.pathname === "/api/v1/plugins/gate/secrets/signing",
      refused("plugin.too_many"),
    );
    await settings.locator("button:text-is('Save')").click();
    await admin.waitForSelector("text=The plugin has reached a limit.");
    expect(await secret.inputValue()).toBe(value);
    expect(await settings.textContent()).toContain("Not set");
    await back();
    await settings.locator("button:text-is('Save')").click();
    await expect.poll(() => secret.inputValue()).toBe("");
    await expect.poll(() => settings.textContent()).not.toContain("Not set");

    // A file put on a page, with what to call it.
    await sent(admin, "PUT", "/api/v1/projects/forms/docs/notes", {
      title: "Notes",
      body: "What was noted.",
    });
    await admin.goto(`${console_.origin}/projects/forms/docs/notes`);
    const attach = admin.locator("form.sc-doc-attach");
    await attach.waitFor();
    await attach
      .locator('input[aria-label="A file to attach"]')
      .setInputFiles({ name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("plan") });
    await attach.locator("input.sc-input").fill("The plan");
    back = await answering(
      admin,
      (method, url) =>
        method === "POST" && url.pathname === "/api/v1/projects/forms/docs/notes/files",
      refused("document.too_many_files"),
    );
    await attach.locator('button[type="submit"]').click();
    await admin.waitForSelector("text=The page has as many files as it can hold.");
    expect(await attach.locator(".sc-doc-attach-chosen").textContent()).toBe("plan.txt");
    expect(await attach.locator("input.sc-input").inputValue()).toBe("The plan");
    await back();
    await attach.locator('button[type="submit"]').click();
    await admin.waitForSelector(".sc-link-list a:text-is('The plan')");
    await expect
      .poll(() => attach.locator(".sc-doc-attach-chosen").textContent())
      .toBe("No file chosen");
    expect(await attach.locator("input.sc-input").inputValue()).toBe("");
    await admin.context().close();
  });

  it("keeps a comment begun on a task to that task, and gives back none that was posted", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "drafts", name: "Drafts" });
    const made = async (body: object) =>
      (await sent(page, "POST", "/api/v1/projects/drafts/tasks", body)) as {
        readonly id: string;
        readonly number: number;
      };
    const whole = await made({ title: "The whole" });
    const part = await made({ title: "The part", parentId: whole.id });
    const words = page.locator('form[aria-label="Write a comment"] textarea');
    const at = (task: { readonly number: number }) =>
      page.waitForURL((url) => url.pathname === `/projects/drafts/tasks/${task.number}`);

    await page.goto(`${console_.origin}/projects/drafts/tasks/${part.number}`);
    await words.fill("About the part.");
    await page.locator(".sc-task-parent a").click();
    await at(whole);
    await page.getByRole("heading", { name: "The whole" }).waitFor();
    await expect.poll(() => words.inputValue()).toBe("");
    await words.fill("About the whole.");
    await page.goBack();
    await at(part);
    await expect.poll(() => words.inputValue()).toBe("About the part.");

    // Posted while the page has gone on to the other task: it is not there to be posted again.
    let letGo: () => void = () => undefined;
    let held = Promise.resolve();
    const hold = () => {
      held = new Promise<void>((resolve) => {
        letGo = resolve;
      });
    };
    await page.route(`**/tasks/${part.id}/comments`, async (route) => {
      if (route.request().method() === "POST") {
        await held;
      }
      await route.continue();
    });
    const send = page.locator('form[aria-label="Write a comment"] button[type="submit"]');
    const posted = () =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" && response.url().endsWith("/comments"),
      );
    hold();
    await send.click();
    await page.locator(".sc-task-parent a").click();
    await at(whole);
    await expect.poll(() => words.inputValue()).toBe("About the whole.");
    const first = posted();
    letGo();
    await first;
    await page.goBack();
    await at(part);
    await page.waitForSelector(".sc-comment >> text=About the part.");
    await expect.poll(() => words.inputValue()).toBe("");

    // Still on its way when the page came back to its task: the words stand there until the
    // console took them, and no longer.
    await words.fill("More of the part.");
    hold();
    await send.click();
    await page.locator(".sc-task-parent a").click();
    await at(whole);
    await page.goBack();
    await at(part);
    await expect.poll(() => words.inputValue()).toBe("More of the part.");
    const second = posted();
    letGo();
    await second;
    await page.waitForSelector(".sc-comment >> text=More of the part.");
    await expect.poll(() => words.inputValue()).toBe("");
    await page.context().close();
  });

  it("keeps the key and the value of a secret kept by key until the console took them", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await sent(admin, "POST", "/api/v1/plugins/chat/enable", {
      consent: ["outbound:chat.example.test"],
      board: null,
      projects: "all",
    });
    // The secret keeps two keys at the most, and holds two. Values of the moment: nothing
    // shaped like a credential stands in the source.
    for (const key of ["T-one", "T-two"]) {
      await sent(admin, "PUT", `/api/v1/plugins/chat/secrets/tokens/keys/${key}`, {
        value: randomBytes(12).toString("hex"),
      });
    }
    await admin.goto(`${console_.origin}/settings/plugins/chat`);
    const row = admin.locator('section[aria-label="Settings"] .sc-settings-row', {
      has: admin.locator("label:text-is('Bot tokens')"),
    });
    await row.locator("text=2 of 2 keys hold a value.").waitFor();
    const key = row.locator('input[aria-label="Key"]');
    const value = row.locator('input[aria-label="New value"]');
    const third = randomBytes(12).toString("hex");
    await key.fill("T-three");
    await value.fill(third);

    // A third key is the console's own refusal: the key and the value stay to be sent again.
    await row.locator("button:text-is('Save')").click();
    await admin.waitForSelector("text=The plugin has reached a limit.");
    expect(await key.inputValue()).toBe("T-three");
    expect(await value.inputValue()).toBe(third);
    expect(await row.locator("code:text-is('T-three')").count()).toBe(0);

    // A key let go makes room, and the same press is taken: the key is listed, and the fields
    // hold nothing. The value is gone for good, so it is asked first, and stays where it is not meant.
    const remove = row.locator('button[aria-label="Remove the value under T-one"]');
    const asked: string[] = [];
    admin.once("dialog", (dialog) => {
      asked.push(dialog.message());
      void dialog.dismiss();
    });
    await remove.click();
    expect(asked).toEqual([expect.stringContaining("Remove T-one? The console keeps no copy")]);
    await row.locator("code:text-is('T-one')").waitFor();
    admin.once("dialog", (dialog) => void dialog.accept());
    await remove.click();
    await row.locator("code:text-is('T-one')").waitFor({ state: "detached" });
    expect(await key.inputValue()).toBe("T-three");
    await row.locator("button:text-is('Save')").click();
    await row.locator("code:text-is('T-three')").waitFor();
    await expect.poll(() => key.inputValue()).toBe("");
    expect(await value.inputValue()).toBe("");
    await row.locator("text=2 of 2 keys hold a value.").waitFor();
    await admin.context().close();
  });

  it("is emptied once the console took what was sent, whatever the read after it answers", async () => {
    const admin = await signedIn(BROWSER_ADMIN);

    // A new category, the list not read again: made, listed, the form emptied, nothing failed.
    await admin.goto(`${console_.origin}/categories`);
    const category = admin.locator('form[aria-label="Add a category"]');
    await category.waitFor();
    const typed = category.locator("input.sc-input");
    await typed.nth(0).fill("Read after");
    let back = await answering(admin, readOf("/api/v1/categories"), FAILED);
    await category.locator('button[type="submit"]').click();
    await admin.waitForSelector(".sc-category-list code:text-is('read-after')");
    await expect.poll(() => typed.nth(0).inputValue()).toBe("");
    expect(await typed.nth(1).inputValue()).toBe("");
    expect(await mainOf(admin)).not.toContain("Something went wrong");
    await back();

    // A plugin's secret, the plugin not read again: the value leaves its field and the page, and
    // the read that failed is said as that, never as the secret refused, for as long as it does.
    const value = randomBytes(12).toString("hex");
    await sent(admin, "POST", "/api/v1/plugins/gate/enable", {
      consent: ["endpoints", "files"],
      board: null,
      projects: "all",
    });
    await admin.goto(`${console_.origin}/settings/plugins/gate`);
    const settings = admin.locator('section[aria-label="Settings"]');
    const secret = settings.locator('input[type="password"]');
    await secret.waitFor();
    await secret.fill(value);
    back = await answering(admin, readOf("/api/v1/plugins/gate"), FAILED);
    await settings.locator("button:text-is('Save')").click();
    const unread = admin.getByText(
      "The change was made, and the plugin could not be read again since.",
    );
    await unread.waitFor();
    await expect.poll(() => secret.inputValue()).toBe("");
    expect(await mainOf(admin)).not.toContain("Something went wrong");
    await back();
    await unread.waitFor({ state: "detached" });
    await admin.context().close();
  });
});

describe("the documents of an archived project that has none (ADR-0193)", () => {
  it("say that it has none, and invite nobody to write the first page", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await sent(admin, "POST", "/api/v1/projects", { key: "shelf", name: "Shelf" });
    await admin.goto(`${console_.origin}/projects/shelf/docs`);
    await admin.waitForSelector("text=No pages yet");
    expect(await mainOf(admin)).toContain("Write the first one");
    await sent(admin, "POST", "/api/v1/projects/shelf/archive");
    await admin.goto(`${console_.origin}/projects/shelf/docs`);
    await admin.waitForSelector("text=No page was written in this project before it was archived.");
    const said = await mainOf(admin);
    expect(said).not.toContain("No pages yet");
    expect(said).not.toContain("Write the first one");
    expect(await admin.locator(".sc-main a:text-is('New page')").count()).toBe(0);
    await admin.context().close();
  });
});

describe("a page of the documents that is written again", () => {
  it("is held to the version its writing began from, whatever another wrote meanwhile, and put away and brought back", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "guide", name: "Guide" });
    const doc = "/api/v1/projects/guide/docs/notes";
    await sent(page, "PUT", doc, { title: "Notes", body: "The first words." });
    await page.goto(`${console_.origin}/projects/guide/docs/notes`);
    const press = (what: string) => page.locator(`.sc-doc :text-is("${what}")`).click();
    const body = page.locator("textarea.sc-doc-editor");
    const write = page.locator('button:text-is("Write a new version")');

    // Written elsewhere while the form is open: the page hears of it and reads the documents
    // again, and what was begun from the version before is refused, its words kept.
    await press("Edit");
    await body.fill("The words of the one who began first.");
    /** The page's own read of a path, once it is told of a version: one under way may tell of none yet. */
    const rereads = (path: string, version: string) =>
      page.waitForResponse(
        async (answer) =>
          answer.request().method() === "GET" &&
          new URL(answer.url()).pathname === path &&
          (await answer.text()).includes(version),
      );
    let heard = rereads(`${doc}/versions`, '"number":2');
    await sent(page, "PUT", doc, { title: "Notes", body: "The words of another.", baseVersion: 1 });
    await heard;
    await write.click();
    await page.waitForSelector("text=The page changed while you were writing.");
    expect(await body.inputValue()).toBe("The words of the one who began first.");
    expect(await sent(page, "GET", doc)).toMatchObject({
      version: 2,
      body: "The words of another.",
    });

    // Begun again, it is written, from what the other wrote.
    await page.locator('button:text-is("Cancel")').click();
    await page.waitForSelector(".sc-doc >> text=The words of another.");
    await press("Edit");
    await body.fill("The words of both.");
    await write.click();
    await page.waitForSelector(".sc-doc >> text=The words of both.");
    // A picture refused after the words were taken: they are the page's by now, and the form
    // goes on from them, not against them.
    await press("Edit");
    await body.fill("The words of both, and a picture.");
    await page.locator(".sc-doc-form-pictures input").setInputFiles({
      name: "plan.png",
      mimeType: "image/png",
      buffer: Buffer.from("89504e470d0a1a0a00000000", "hex"),
    });
    heard = rereads(`${doc}/versions`, '"number":4');
    await write.click();
    await page.waitForSelector(".sc-main .sc-callout");
    await heard;
    expect(await sent(page, "GET", doc)).toMatchObject({ version: 4 });
    await page.locator(".sc-chosen-file button").click();
    await body.fill("The words of both, and no picture.");
    await write.click();
    await page.waitForSelector(".sc-doc >> text=The words of both, and no picture.");
    expect(await mainOf(page)).not.toContain("The page changed while you were writing.");
    expect(await sent(page, "GET", doc)).toMatchObject({ version: 5 });

    // The rules of the project are a page too, on a form of their own.
    const rules = "/api/v1/projects/guide/docs/rules";
    await sent(page, "PUT", rules, { title: "Rules", body: "Ask first." });
    await page.goto(`${console_.origin}/projects/guide/settings?rules`);
    await body.fill("Ask last.");
    heard = rereads("/api/v1/projects/guide/rules", "Ask Alice.");
    await sent(page, "PUT", rules, { title: "Rules", body: "Ask Alice.", baseVersion: 1 });
    await heard;
    await page.locator('.sc-main button[type="submit"]').click();
    await page.waitForSelector("text=The page changed while you were writing.");
    expect(await body.inputValue()).toBe("Ask last.");
    expect(await sent(page, "GET", rules)).toMatchObject({ version: 2, body: "Ask Alice." });

    // Put away, it is written by nobody and says so; brought back, it is written again.
    await page.goto(`${console_.origin}/projects/guide/docs/notes`);
    await press("Archive");
    await page.waitForSelector("text=This page is archived");
    expect(await page.locator('.sc-doc :text-is("Edit")').count()).toBe(0);
    expect(await page.locator('.sc-doc :text-is("Archive")').count()).toBe(0);
    expect(await sent(page, "GET", doc)).toMatchObject({ archivedAt: expect.any(String) });
    await press("Restore");
    await page.waitForSelector('.sc-doc :text-is("Edit")');
    expect(await mainOf(page)).not.toContain("This page is archived");
    expect(await sent(page, "GET", doc)).toMatchObject({ archivedAt: null });
    await page.context().close();
  });

  it("stands as a change of it was answered, whatever a read begun before says of it after", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "late-read", name: "Late read" });
    const docs = "/api/v1/projects/late-read/docs";
    await sent(page, "PUT", `${docs}/notes`, { title: "Notes", body: "The first words." });
    await sent(page, "POST", `${docs}/notes/archive`);
    await page.goto(`${console_.origin}/projects/late-read/docs/notes`);
    const notice = page.locator("text=This page is archived");
    await notice.waitFor();
    // Another page of the project is written, so that this one is read again, on a slow line.
    const read = await holding(
      page,
      (method, url) => method === "GET" && url.pathname === `${docs}/notes`,
    );
    await sent(page, "PUT", `${docs}/other`, { title: "Other", body: "Something else." });
    await read.went;
    // Nothing else tells the page of its own press meanwhile.
    const feed = await holding(
      page,
      (method, url) => method === "GET" && url.pathname === "/api/v1/projects/late-read/events",
    );
    await page.locator('.sc-doc :text-is("Restore")').click();
    await page.waitForSelector('.sc-doc :text-is("Edit")');
    await read.letGo();
    expect(await notice.count()).toBe(0);
    await feed.letGo();
    expect(await notice.count()).toBe(0);
    await page.context().close();
  });

  it("is written over by no new page: what stands at the path is said, with the way to it, and the words are kept", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "first", name: "First" });
    const docs = "/api/v1/projects/first/docs";
    const stood = { title: "Notes", body: "What stood here." };
    await sent(page, "PUT", `${docs}/notes`, stood);
    const field = page.locator(".sc-panel input.sc-input");
    const body = page.locator("textarea.sc-doc-editor");
    const write = page.locator('button:text-is("Write the page")');
    const TAKEN = "There is a page at this path already.";
    /** The page the refusal leads to, opened apart. */
    const opened = async () => {
      const apart = page.waitForEvent("popup");
      await page.locator('.sc-callout a:text-is("Open the page")').click();
      return apart;
    };

    await page.goto(`${console_.origin}/projects/first/docs?new`);
    await field.nth(0).fill("notes");
    await field.nth(1).fill("Notes of mine");
    await body.fill("What I wrote.");
    await write.click();
    await page.waitForSelector(`text=${TAKEN}`);
    const there = await opened();
    await there.waitForSelector(".sc-doc >> text=What stood here.");
    await there.close();
    expect(await field.nth(1).inputValue()).toBe("Notes of mine");
    expect(await body.inputValue()).toBe("What I wrote.");
    expect(await sent(page, "GET", `${docs}/notes`)).toMatchObject({ ...stood, version: 1 });

    // At another path it is written. A picture refused after the words were taken leaves the
    // page there, and the form goes on from it: its own page is not in its way.
    await field.nth(0).fill("mine");
    await page.locator(".sc-doc-form-pictures input").setInputFiles({
      name: "plan.png",
      mimeType: "image/png",
      buffer: Buffer.from("89504e470d0a1a0a00000000", "hex"),
    });
    const refused = page.waitForResponse((answer) => answer.url().endsWith("/docs/mine/files"));
    await write.click();
    expect((await refused).ok()).toBe(false);
    await page.waitForSelector(".sc-main .sc-callout");
    await page.locator(".sc-chosen-file button").click();
    await body.fill("What I wrote, and no picture.");
    await write.click();
    await page.waitForSelector(".sc-doc >> text=What I wrote, and no picture.");
    expect(await sent(page, "GET", `${docs}/mine`)).toMatchObject({ version: 2 });

    // Given up, the refusal goes with the form.
    await page.goto(`${console_.origin}/projects/first/docs?new`);
    await field.nth(0).fill("notes");
    await field.nth(1).fill("Notes");
    await write.click();
    await page.waitForSelector(`text=${TAKEN}`);
    await page.locator('button:text-is("Cancel")').click();
    await page.waitForSelector(".sc-docs >> text=Notes of mine");
    expect(await page.locator(".sc-main .sc-callout").count()).toBe(0);

    // The first rules of a project, where another wrote them while the form was open.
    await page.goto(`${console_.origin}/projects/first/settings?rules`);
    await body.fill("Ask me.");
    await sent(page, "PUT", `${docs}/rules`, { title: "Rules", body: "Ask Alice." });
    await page.locator('.sc-main button[type="submit"]').click();
    await page.waitForSelector("text=The page changed while you were writing.");
    const rules = await opened();
    await rules.waitForSelector(".sc-main >> text=Ask Alice.");
    await rules.close();
    expect(await body.inputValue()).toBe("Ask me.");
    expect(await sent(page, "GET", `${docs}/rules`)).toMatchObject({ version: 1 });
    await page.context().close();
  });

  it("goes on from the form's own words, taken before the page was read again or with their answer lost", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "own", name: "Own" });
    const doc = "/api/v1/projects/own/docs/notes";
    await sent(page, "PUT", doc, { title: "Notes", body: "The first words." });
    const body = page.locator("textarea.sc-doc-editor");
    const write = page.locator('button:text-is("Write a new version")');
    const callout = page.locator(".sc-main .sc-callout");
    /** Has the page's reads of the document wait, as on a slow connection; answers the way to let them go. */
    const slow = async () => {
      let letGo: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        letGo = resolve;
      });
      const handler = async (route: Route) => {
        if (route.request().method() === "GET") {
          await gate;
        }
        await route.continue().catch(() => undefined);
      };
      await page.route(`**${doc}`, handler);
      return async () => {
        letGo();
        await page.unroute(`**${doc}`, handler);
      };
    };
    /** Has the next write at the path be taken, and its answer lost on the way. */
    const losing = (path: string) =>
      page.route(
        `**${path}`,
        async (route) => {
          await route.fetch();
          await route.abort("failed");
        },
        { times: 1 },
      );

    // The words were taken and a picture was not: what is written next is written over them.
    await page.goto(`${console_.origin}/projects/own/docs/notes?edit`);
    await body.fill("The words with a picture.");
    await page.locator(".sc-doc-form-pictures input").setInputFiles({
      name: "plan.png",
      mimeType: "image/png",
      buffer: Buffer.from("89504e470d0a1a0a00000000", "hex"),
    });
    let read = await slow();
    await write.click();
    await callout.waitFor();
    await page.locator(".sc-chosen-file button").click();
    await body.fill("The words without one.");
    await write.click();
    await page.waitForSelector(".sc-doc >> text=The words without one.");
    await read();
    expect(await sent(page, "GET", doc)).toMatchObject({ version: 3 });

    // The words were taken and nobody said so. Written again before the page was read, they are
    // refused, and from then on they are known.
    await page.goto(`${console_.origin}/projects/own/docs/notes?edit`);
    await body.fill("The words nobody answered.");
    read = await slow();
    await losing(doc);
    await write.click();
    await callout.waitFor();
    await body.fill("The words said better.");
    await write.click();
    await page.waitForSelector("text=The page changed while you were writing.");
    const reread = page.waitForResponse(
      async (answer) =>
        answer.url().endsWith(`${doc}/versions`) && (await answer.text()).includes('"number":4'),
    );
    await read();
    await reread;
    await write.click();
    await page.waitForSelector(".sc-doc >> text=The words said better.");
    expect(await sent(page, "GET", doc)).toMatchObject({ version: 5 });

    // The rules' form alike: what it sent is what it goes on from. Read again, the rules are
    // the words in the form, which has nothing to save until they change.
    const rules = "/api/v1/projects/own/docs/rules";
    await page.goto(`${console_.origin}/projects/own/settings?rules`);
    await body.fill("Ask first.");
    await losing(rules);
    const save = page.locator('.sc-main button[type="submit"]');
    await save.click();
    await callout.waitFor();
    await page.waitForSelector('.sc-main button[type="submit"]:disabled');
    await body.fill("Ask first, kindly.");
    await save.click();
    await page.waitForURL((url) => url.search === "");
    expect(await sent(page, "GET", rules)).toMatchObject({
      version: 2,
      body: "Ask first, kindly.",
    });
    await page.context().close();
  });
});

describe("the page an agent is connected on (ADR-0011)", () => {
  /** A command that asks to connect, signed in nowhere: its code, and how its claim stands. */
  const asked = async (agent: string) => {
    const post = (path: string, body: unknown) =>
      fetch(`${console_.origin}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const begun = restConnectionSchema.parse(
      await (await post(REST_ROUTES.connect, { agent })).json(),
    );
    return { code: begun.code, claim: () => post(CLAIM_PATH, { secret: begun.secret }) };
  };

  it("says of a code what it is, connects the agent on approval alone, and nothing where the person says it is not theirs", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const typed = page.locator(".sc-code-input");
    const type = async (code: string) => {
      await typed.fill(code);
      await page.locator('button:text-is("Continue")').click();
      await page.waitForURL((url) => url.pathname === `/connect/${code}`);
    };

    // An address that carries no code, and one nothing asks under: each said, the form under it.
    await page.goto(`${console_.origin}/connect/nonsense`);
    await page.waitForSelector("text=That is not a code");
    await type("WXYZ-2345");
    await page.waitForSelector("text=No agent asks to connect with this code.");
    // A read that failed is no code that is not there.
    const stranger = await asked("Another's agent");
    const back = await answering(page, readOf(connectPath(stranger.code)), FAILED);
    await type(stranger.code);
    await page.waitForSelector("text=The console could not be asked.");
    expect(await mainOf(page)).not.toContain("No agent asks to connect");
    await back();

    // Not theirs: nothing is connected, and the code is spent.
    await page.reload();
    await page.waitForSelector("text=An agent asks to connect as you");
    expect(await page.locator(".sc-code-shown").textContent()).toBe(stranger.code);
    expect(await mainOf(page)).toContain("Another's agent");
    expect((await stranger.claim()).status).toBe(202);
    await page.locator('button:text-is("Not mine")').click();
    await page.waitForSelector("text=Nothing was connected");
    expect((await stranger.claim()).status).toBe(404);

    // Theirs: the agent claims its token once the person approved, under the name they gave it.
    const own = await asked("Codex on a laptop");
    await type(own.code);
    await page.waitForSelector("text=An agent asks to connect as you");
    expect(await mainOf(page)).toContain("Codex on a laptop");
    await page.locator(".sc-main form input").first().fill("Laptop");
    expect((await own.claim()).status).toBe(202);
    await page.locator('button:text-is("Approve")').click();
    await page.waitForSelector('text="Codex on a laptop" is connected as you');
    expect(await (await own.claim()).json()).toMatchObject({
      status: "connected",
      token: { name: "Laptop" },
    });
    await page.locator('.sc-main a:text-is("Agents page")').click();
    await page.waitForSelector(".sc-main >> text=Laptop");
    await page.context().close();
  });
});

describe("the People page", () => {
  it("offers an administrator what changes a member, and a member none of it, at any of its addresses", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const member = await signedIn("bob");
    await sent(admin, "POST", REST_ROUTES.teams, { key: "release", name: "Release" });
    const changes = (page: Page) =>
      page.locator(
        [
          ".sc-main button",
          ".sc-main input",
          ".sc-main select",
          ".sc-main form",
          '.sc-main a[href$="/new"]',
        ].join(", "),
      );
    for (const path of ["/people", "/people/new", "/people/teams", "/people/teams/new"]) {
      for (const [page, may] of [
        [admin, true],
        [member, false],
      ] as const) {
        await page.goto(`${console_.origin}${path}`);
        await page.waitForSelector(
          `.sc-main >> text=${path.includes("teams") ? "Release" : "Bob"}`,
        );
        expect((await changes(page).count()) > 0, `${path} of an administrator: ${may}`).toBe(may);
      }
    }
    await member.context().close();
    await admin.context().close();
  });
});

describe("a sign-in an agent account's link asks its supervisor to approve (ADR-0331)", () => {
  const LINK =
    "/agents/mira/settings?approve=shop.password&host=id.example.com&within=store.example.com";
  const approvals = "/api/v1/agents/mira/secret-approvals";
  const kept = async (page: Page): Promise<number> =>
    ((await sent(page, "GET", approvals)) as { readonly items: readonly unknown[] }).items.length;

  it("is approved by a press alone, listed, taken back, and asked again by the same link", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);
    await sent(admin, "PUT", "/api/v1/agents/mira/secrets/shop.password", {
      value: randomBytes(12).toString("hex"),
    });

    // Signed out, the way to sign in leads back to the whole of the link.
    const out = await newPage();
    await out.goto(`${console_.origin}${LINK}`);
    const way = out.locator("a[href^='/auth/gh/login']").first();
    await way.waitFor();
    const back = new URL((await way.getAttribute("href")) ?? "", console_.origin);
    expect(back.searchParams.get("return_to")).toBe(LINK);
    await out.context().close();

    await admin.goto(`${console_.origin}${LINK}`);
    const asked = admin.locator('section[aria-label="Sign-in approval"]');
    const list = admin.locator('section[aria-label="Approved sign-ins"]');
    await asked.locator("text=Approve a sign-in at store.example.com for Mira?").waitFor();
    await list.locator("text=No sign-in has been approved yet.").waitFor();
    // Opened, and nothing is approved by it.
    expect(await kept(admin)).toBe(0);
    await asked.locator("button:text-is('Approve')").click();
    await asked.locator("text=Approved. Mira can now sign in at store.example.com.").waitFor();
    expect(await asked.locator("button").count()).toBe(0);
    await list.locator("text=Sign-in box from id.example.com").waitFor();
    expect(await kept(admin)).toBe(1);
    // The record under it has the line at once.
    await admin
      .locator("ul[aria-label='Secret record'] >> text=Sign-in box from id.example.com")
      .waitFor();

    // The link opened again says that it was, and the list takes it back, which asks anew.
    await admin.reload();
    await asked.locator("text=This sign-in has already been approved.").waitFor();
    await list.locator("button:text-is('Revoke')").click();
    await asked.locator("button:text-is('Approve')").waitFor();
    expect(await kept(admin)).toBe(0);
    await admin.context().close();
  });

  it("has no button where it cannot be approved, or by whom", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);
    const asked = admin.locator('section[aria-label="Sign-in approval"]');
    for (const [query, words] of [
      ["approve=shop.password&host=id.example.com&within=<b>store</b>", "This link is not right."],
      [
        "approve=never.kept&host=id.example.com&within=store.example.com",
        "Mira keeps no secret named never.kept.",
      ],
    ] as const) {
      await admin.goto(`${console_.origin}/agents/mira/settings?${query}`);
      await asked.locator(`text=${words}`).waitFor();
      expect(await asked.locator("button").count(), query).toBe(0);
      expect(await asked.textContent(), query).not.toContain("<b>");
    }
    // Refused by the console all the same where the page's reading was older than the store.
    await sent(admin, "PUT", "/api/v1/agents/mira/secrets/shop.password", {
      value: randomBytes(12).toString("hex"),
    });
    await admin.goto(`${console_.origin}${LINK}`);
    await asked.locator("button:text-is('Approve')").waitFor();
    await sent(admin, "DELETE", "/api/v1/agents/mira/secrets/shop.password");
    await asked.locator("button:text-is('Approve')").click();
    await admin.waitForSelector("text=The account keeps no secret of that name.");
    expect(await kept(admin)).toBe(0);
    await admin.context().close();

    const member = await signedIn("bob");
    await member.goto(`${console_.origin}${LINK}`);
    await member.waitForSelector(
      "text=Only its manager, a manager above them or an administrator can approve this sign-in.",
    );
    expect(await member.locator("button:text-is('Approve')").count()).toBe(0);
    expect(await mainOf(member)).not.toContain("store.example.com");
    await member.context().close();
  });
});

describe("a change of its settings an agent account's link asks its supervisor for (ADR-0418)", () => {
  const SETTINGS = "/api/v1/agents/mira/settings";
  const linkTo = (query: string) => `${console_.origin}/agents/mira/settings?${query}`;
  const settingsOf = async (page: Page) =>
    (
      (await sent(page, "GET", SETTINGS)) as {
        readonly settings: { readonly costs?: unknown; readonly gather?: unknown };
      }
    ).settings;
  const costsOf = async (page: Page) => (await settingsOf(page)).costs;
  const bobOf = async (page: Page): Promise<string> =>
    (
      (await sent(page, "GET", `${REST_ROUTES.people}?login=bob`)) as {
        readonly items: readonly { readonly id: string }[];
      }
    ).items[0]?.id ?? "";

  it("is made by a press alone, stands in the list at once, and is said to be so by the same link", async () => {
    await (await signedIn("bob")).context().close();
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);
    const bob = await bobOf(admin);
    const link = linkTo(`set=costs=%2B${bob}&set=gather.every=60&set=gather.outsiders.hour=5`);

    // Signed out, the way to sign in leads back to the whole of the link.
    const out = await newPage();
    await out.goto(link);
    const way = out.locator("a[href^='/auth/gh/login']").first();
    await way.waitFor();
    const back = new URL((await way.getAttribute("href")) ?? "", console_.origin);
    const led = new URL(back.searchParams.get("return_to") ?? "", console_.origin);
    expect([led.pathname, led.searchParams.getAll("set")]).toEqual([
      "/agents/mira/settings",
      [`costs=+${bob}`, "gather.every=60", "gather.outsiders.hour=5"],
    ]);
    await out.context().close();

    await admin.goto(link);
    const asked = admin.locator('section[aria-label="Change of settings"]');
    await asked.locator("text=Change Mira's settings?").waitFor();
    await asked.locator("text=Not saved yet.").waitFor();
    await asked.locator(".sc-person >> text=Bob").waitFor();
    // Opened, and nothing is changed by it, in what is kept or in the form under it.
    expect(await costsOf(admin)).toBeUndefined();
    const taken = admin.locator(
      'section[aria-label="What costs money"] button[aria-label^="Remove:"]',
    );
    expect(await taken.count()).toBe(0);
    await asked.locator("button:text-is('Save')").click();
    await asked.locator("text=Saved.").waitFor();
    expect(await asked.locator("button").count()).toBe(0);
    expect(await costsOf(admin)).toEqual([bob]);
    // The default the link says beside it was not shown, and is not kept as somebody's word.
    expect((await settingsOf(admin)).gather).toEqual({ outsiders: { hour: 5 } });
    // The list has Bob at once, with the way to take Bob alone off.
    await taken.waitFor();
    expect(await taken.count()).toBe(1);

    await admin.reload();
    await asked.locator("text=The settings say this already.").waitFor();
    // Somebody takes Bob off meanwhile: the page open on the link asks for it again.
    await sent(admin, "PATCH", SETTINGS, { settings: { costs: null } });
    await asked.locator("button:text-is('Save')").waitFor();
    await sent(admin, "PATCH", SETTINGS, { settings: { gather: null } });
    await admin.context().close();
  });

  it("has no button where it is no change to make, or not theirs to make", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);
    const asked = admin.locator('section[aria-label="Change of settings"]');
    for (const [query, words] of [
      ["set=driver=codex", "This link is not right."],
      ["set=costs=%2B<b>bob</b>", "This link names someone who cannot be added"],
      ["set=costs=%2B%40mira", "This link names someone who cannot be added"],
      ["set=gather.every=5", "This change does not fit the settings as they are now."],
    ] as const) {
      await admin.goto(linkTo(query));
      await asked.locator(`text=${words}`).waitFor();
      expect(await asked.locator("button").count(), query).toBe(0);
      expect(await asked.textContent(), query).not.toContain("<b>");
    }
    const bob = await bobOf(admin);
    await admin.context().close();

    // A member, and the account itself, are told whose it is.
    for (const login of ["bob", "dana"]) {
      const other = await signedIn(login);
      await other.goto(linkTo(`set=costs=%2B${bob}`));
      await other.waitForSelector(
        "text=Only its manager, a manager above them or an administrator can make this change.",
      );
      expect(await other.locator("text=Change Mira's settings?").count()).toBe(0);
      await other.context().close();
    }
  });
});

describe("where an agent account listens (ADR-0209)", () => {
  it("is read on its page by a supervisor and by the account, and changed by neither there", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);
    const block = 'section[aria-label="Where it listens"]';

    // An account that never said where it listens: said as that.
    await admin.goto(`${console_.origin}/agents/mira/settings`);
    await admin.waitForSelector(`${block} >> text=Nowhere by its own word.`);

    // The account says where, as its command does, signed in as itself: a conversation left
    // out of what is gathered for it (ADR-0216) and one it follows (ADR-0323), a thread
    // followed and one let go.
    const account = await signedIn("dana");
    await sent(account, "POST", "/api/v1/agents/me/listens", {
      listens: [
        { source: "slack", place: "C0123ABCD", off: true },
        { source: "slack", place: "C0789IJKL" },
        { source: "slack", place: "C0123ABCD:1762800000.000100" },
        { source: "slack", place: "C0456EFGH:1762800111.000200", off: true },
      ],
    });

    // Its supervisor reads it among what is kept of the account, each as the command names it.
    await admin.reload();
    await admin.waitForSelector(`${block} code:text-is('slack:C0123ABCD')`);
    // In two halves: what it follows, and what it left out or let go of.
    const places = (half: string) =>
      admin.locator(`${block} section[aria-label="${half}"] code`).allTextContents();
    expect(await places("Following")).toEqual([
      "slack:C0789IJKL",
      "slack:C0123ABCD:1762800000.000100",
    ]);
    expect(await places("Left out")).toEqual([
      "slack:C0123ABCD",
      "slack:C0456EFGH:1762800111.000200",
    ]);
    const seen = (await admin.textContent(block)) ?? "";
    expect(seen).toContain("Shown here, not changed.");
    expect(seen).not.toContain("console agent");
    // Read, and changed nowhere here.
    expect(await admin.locator(`${block} button, ${block} input, ${block} form`).count()).toBe(0);

    // A read that failed is said in the list's place, and is no account that listens nowhere.
    const back = await answering(admin, readOf("/api/v1/agents/mira/listens"), FAILED);
    await admin.reload();
    await admin.waitForSelector(`${block} >> text=Where it listens could not be read.`);
    expect(await admin.locator(`${block} .sc-spinner`).count()).toBe(0);
    expect(await admin.textContent(block)).not.toContain("Nowhere by its own word.");
    await back();
    await admin.reload();
    await admin.waitForSelector(`${block} code:text-is('slack:C0123ABCD')`);
    expect(await admin.textContent(block)).not.toContain("could not be read");
    await admin.context().close();

    // The account reads its own at the same address, where the rest is its supervisors'.
    await account.goto(`${console_.origin}/agents/mira/settings`);
    await account.waitForSelector(`${block} code:text-is('slack:C0123ABCD')`);
    expect(await mainOf(account)).toContain("For its supervisors");
    expect(await account.locator(`${block} button, ${block} input, ${block} form`).count()).toBe(0);
    await account.context().close();

    // Whoever only sees the account is shown none of it, and the console is not asked.
    const member = await signedIn("bob");
    const asked: string[] = [];
    member.on("request", (request) => {
      if (new URL(request.url()).pathname.endsWith("/listens")) {
        asked.push(request.url());
      }
    });
    await member.goto(`${console_.origin}/agents/mira/settings`);
    await member.waitForSelector("text=For its supervisors");
    await member.waitForSelector('form[aria-label="Offer a secret"]');
    expect(await member.locator(block).count()).toBe(0);
    expect(asked).toEqual([]);
    await member.context().close();
  });
});

describe("how an agent account runs, said on its page (ADR-0385)", () => {
  it("says with a change what it did not read of the settings, where it is older than its console", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);
    const at = "/api/v1/agents/mira/settings";
    const stands = (await sent(admin, "PATCH", at, { settings: { gather: { every: 20 } } })) as {
      readonly revision: number;
    };
    await answering(admin, readOf(at), {
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...stands, settings: { gather: { every: 20, later: 9 } } }),
    });
    await admin.goto(`${console_.origin}/agents/mira/settings`);
    const form = admin.getByRole("region", { name: "How it runs" });
    await form.getByText("kept as it stands: gather.later.").waitFor();
    await form.getByLabel("Handed over, every (minutes)", { exact: true }).fill("");
    const asked = admin.waitForRequest(
      (request) => request.method() === "PATCH" && new URL(request.url()).pathname === at,
    );
    await form.getByRole("button", { name: "Save" }).click();
    expect((await asked).postDataJSON()).toEqual({
      settings: { gather: { outsiders: {} } },
      revision: stands.revision,
      notRead: ["gather.later"],
    });
    await admin.context().close();
  });
});

describe("the workspace's settings, changed on a form (ADR-0089, ADR-0324)", () => {
  type Service = Readonly<Record<string, string>>;
  type Sent = {
    readonly services?: Readonly<Record<string, Service | readonly Service[] | null>>;
  };
  const slack = { kind: "slack", workspace: "acme.slack.com" };
  const server = "112233445566778899";

  it("adds and takes off messengers by press and key, and sends what was changed there alone", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const change = (body: object) => sent(admin, "PATCH", "/api/v1/workspace", body);
    await change({ handle: "acme", services: { messengers: [slack], git: { kind: "github" } } });
    try {
      const page = await admin.context().newPage();
      // Tall enough for the whole form: the list under the button that adds one closes when the
      // page scrolls under it, as it does to a press on something out of view.
      await page.setViewportSize({ width: 1280, height: 2000 });
      await page.goto(`${console_.origin}/settings?services`);
      const save = page.getByRole("button", { name: "Save", exact: true });
      const add = page.getByRole("button", { name: "Add a messenger" });
      const card = (name: string) => page.getByRole("group", { name, exact: true });
      const removing = (name: string) =>
        page.getByRole("button", { name: `Remove ${name}`, exact: true });
      const focused = async (place: Locator) =>
        (await place.and(page.locator(":focus")).count()) === 1;
      await card("Slack").waitFor();
      expect(await save.isDisabled()).toBe(true);

      // One added by the key: its first field is where the typing goes on, and a value that is
      // none of its kind's is said there and keeps the form from being saved.
      await add.press("Enter");
      await page.getByRole("button", { name: "Discord", exact: true }).press("Enter");
      await expect.poll(() => focused(card("Discord").getByLabel("Server ID"))).toBe(true);
      await page.keyboard.type("acme");
      expect(await card("Discord").getByRole("alert").textContent()).toMatch(/^The link of a/);
      expect(await card("Discord").locator('input[aria-invalid="true"]').count()).toBe(1);
      expect(await save.isDisabled()).toBe(true);
      await card("Discord").getByLabel("Server ID").fill("https://discord.gg/acme");
      expect(await card("Discord").getByRole("alert").textContent()).toMatch(/^An invitation/);
      expect(await save.isDisabled()).toBe(true);
      await card("Discord").getByLabel("Server ID").fill(server);
      expect(await card("Discord").getByRole("alert").count()).toBe(0);
      expect(await save.isEnabled()).toBe(true);

      // Another, by its name: the card is called by it as soon as it has one.
      await add.click();
      await expect.poll(() => focused(card("Another messenger").getByLabel("Its name"))).toBe(true);
      await page.keyboard.type("matrix");
      await card("matrix").waitFor();

      // Taken off by the key: the focus goes to the next one's button, else the one's before
      // it, and with none left to the button that adds one.
      await removing("Slack").press("Enter");
      expect(await focused(removing("Discord"))).toBe(true);
      await removing("matrix").press("Enter");
      expect(await focused(removing("Discord"))).toBe(true);
      await removing("Discord").press("Enter");
      expect(await focused(add)).toBe(true);
      await add.press("Enter");
      await page.getByRole("button", { name: "Discord", exact: true }).press("Enter");
      await page.keyboard.type(server);

      // Meanwhile somebody else names another git host and adds a messenger, which this page is
      // told of: what is sent from here is what was done here, laid on the list as it stands,
      // and the git host stays theirs.
      const told = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/v1/me",
      );
      const gitlab = { kind: "gitlab", group: "acme" };
      const zulip = { kind: "zulip", stream: "team" };
      await change({ services: { git: gitlab, messengers: [slack, zulip] } });
      await told;
      const saved = page.waitForRequest((request) => request.method() === "PATCH");
      await save.click();
      const discord = { kind: "discord", server };
      expect((await saved).postDataJSON() as Sent).toEqual({
        services: { messenger: zulip, messengers: [zulip, discord] },
      });
      await page.waitForURL(`${console_.origin}/settings`);
      const { workspace } = (await sent(admin, "GET", "/api/v1/me")) as {
        readonly workspace: Sent;
      };
      expect(workspace.services).toMatchObject({ git: gitlab, messengers: [zulip, discord] });
    } finally {
      await change({ handle: null, services: { git: null, messenger: null } });
      await admin.context().close();
    }
  });

  it("opens the list of messengers at the first press after a link was pasted, and has nothing to send where somebody else did the same", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const change = (body: object) => sent(admin, "PATCH", "/api/v1/workspace", body);
    await change({ services: { messengers: [] } });
    try {
      const page = await admin.context().newPage();
      await page.goto(`${console_.origin}/settings?services`);
      const add = page.getByRole("button", { name: "Add a messenger" });
      // The button in sight and the page at rest before a press: a scroll of the page's own does
      // close the list.
      const inSight = async () => {
        await add.scrollIntoViewIfNeeded();
        await page.evaluate("new Promise((done) => setTimeout(done, 200))");
      };
      await inSight();
      await add.click();
      await page.getByRole("button", { name: "Discord", exact: true }).click();
      const id = page.getByLabel("Server ID");
      await expect.poll(() => id.and(page.locator(":focus")).count()).toBe(1);
      await page.keyboard.insertText(`https://discord.com/channels/${server}/223344556677889900`);

      await inSight();
      // The press takes the focus out of the field, which puts its words back at their start:
      // a scroll that is none of the page's, a moment after the list opened.
      const scrolled = page.evaluate(`new Promise((done) =>
        document.activeElement.addEventListener("scroll", () => requestAnimationFrame(done), {
          once: true,
        }))`);
      await add.click();
      await scrolled;
      expect(await add.getAttribute("aria-expanded")).toBe("true");
      await page.getByRole("button", { name: "Slack", exact: true }).click();
      await expect
        .poll(() => page.getByLabel("Workspace address").and(page.locator(":focus")).count())
        .toBe(1);
      await page.keyboard.insertText("Acme.slack.com");
      expect(await page.locator('input[aria-invalid="true"]').count()).toBe(0);

      // Meanwhile somebody else names the same two: the person is done all the same.
      const told = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/v1/me",
      );
      await change({ services: { messengers: [{ kind: "discord", server }, slack] } });
      await told;
      const asked: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "PATCH") {
          asked.push(request.postData() ?? "");
        }
      });
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForURL(`${console_.origin}/settings`);
      expect(asked).toEqual([]);
    } finally {
      await change({ services: { messenger: null } });
      await admin.context().close();
    }
  });

  it("closes the list of messengers by a scroll, and says that it is open, where it was not there at first", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const change = (body: object) => sent(page, "PATCH", "/api/v1/workspace", body);
    // Both the form knows are named: there is no list until one of them is taken off.
    await change({ services: { messengers: [slack, { kind: "discord", server }] } });
    try {
      await page.goto(`${console_.origin}/settings?services`);
      await page.getByRole("button", { name: "Remove Discord", exact: true }).click();
      const add = page.getByRole("button", { name: "Add a messenger" });
      const listed = page.getByRole("button", { name: "Discord", exact: true });
      const open = async () => {
        // The page stands still first: a scroll closes the list.
        await add.scrollIntoViewIfNeeded();
        await page.evaluate("new Promise((done) => setTimeout(done, 200))");
        await add.click();
        await listed.waitFor();
      };
      await open();
      await expect.poll(() => add.getAttribute("aria-expanded")).toBe("true");
      await page.evaluate("window.scrollBy(0, -100)");
      await listed.waitFor({ state: "hidden" });
      await expect.poll(() => add.getAttribute("aria-expanded")).toBe("false");
      // Open while the one it offers is typed as another's kind, it goes, and is closed when it
      // is back: a browser says nothing of a list that is taken off the page.
      await open();
      await page.getByRole("button", { name: "Another messenger", exact: true }).click();
      await open();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.type("discor");
      await expect.poll(() => add.getAttribute("aria-expanded")).toBe("true");
      await page.keyboard.type("d");
      const opening = page.locator("button[data-add][aria-expanded]");
      await opening.waitFor({ state: "detached" });
      await page.keyboard.type("s");
      await opening.waitFor();
      await expect.poll(() => opening.getAttribute("aria-expanded")).toBe("false");
    } finally {
      await change({ services: { messenger: null } });
      await page.context().close();
    }
  });

  it("says that somebody else added a messenger where there is room for no more, and sends nothing", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const change = (body: object) => sent(admin, "PATCH", "/api/v1/workspace", body);
    const four = [slack, { kind: "discord", server }, { kind: "matrix" }, { kind: "zulip" }];
    await change({ services: { messengers: four } });
    try {
      const page = await admin.context().newPage();
      await page.goto(`${console_.origin}/settings?services`);
      const save = page.getByRole("button", { name: "Save", exact: true });
      await page.getByRole("button", { name: "Add a messenger" }).click();
      await page.keyboard.type("irc");
      await page.getByRole("group", { name: "irc", exact: true }).waitFor();
      await change({ services: { messengers: [...four, { kind: "teams" }] } });
      const asked: unknown[] = [];
      page.on("request", (request) => {
        if (request.method() === "PATCH") {
          asked.push(request.postDataJSON());
        }
      });
      await save.click();
      const said = page.locator(".sc-callout-danger");
      await said.waitFor();
      expect(await said.textContent()).toBe(
        "Somebody else added teams meanwhile, and a workspace has 5 messengers at most. Remove one, then save again.",
      );
      expect(asked).toEqual([]);
      // Done as it says, both are kept.
      await page.getByRole("button", { name: "Remove zulip", exact: true }).click();
      await save.click();
      await page.waitForURL(`${console_.origin}/settings`);
      const { workspace } = (await sent(admin, "GET", "/api/v1/me")) as {
        readonly workspace: { readonly services: { readonly messengers: readonly Service[] } };
      };
      expect(workspace.services.messengers.map((one) => one.kind)).toEqual([
        "slack",
        "discord",
        "matrix",
        "teams",
        "irc",
      ]);
    } finally {
      await change({ services: { messenger: null } });
      await admin.context().close();
    }
  });

  it("sends of the workspace's own settings what was changed there, and nothing back", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const change = (body: object) => sent(admin, "PATCH", "/api/v1/workspace", body);
    try {
      const page = await admin.context().newPage();
      await page.goto(`${console_.origin}/settings?workspace`);
      const week = page.getByLabel("The week begins on");
      await week.waitFor();
      const told = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/v1/me",
      );
      await change({ timeZone: "Asia/Seoul" });
      await told;
      await week.selectOption("monday");
      const saved = page.waitForRequest((request) => request.method() === "PATCH");
      await page.getByRole("button", { name: "Save the settings" }).click();
      expect((await saved).postDataJSON()).toEqual({ weekStart: "monday" });
      await page.waitForURL(`${console_.origin}/settings`);
    } finally {
      await change({ timeZone: null, weekStart: "auto" });
      await admin.context().close();
    }
  });

  it("marks on the form of a new agent account what was typed wrong, and not the login put together from it", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const change = (body: object) => sent(page, "PATCH", "/api/v1/workspace", body);
    await change({ handle: "acme", services: { identity: { kind: "github" } } });
    try {
      await page.goto(`${console_.origin}/agents/new/account`);
      const handle = page.getByLabel("Handle", { exact: true });
      const login = page.getByLabel("GitHub login", { exact: true });
      await expect.poll(() => login.inputValue()).toMatch(/^acme-/);
      await handle.fill("mi ra");
      expect(await login.inputValue()).toBe("acme-mi ra");
      expect(await handle.getAttribute("aria-invalid")).toBe("true");
      expect(await login.getAttribute("aria-invalid")).toBe("false");
      // Why stands under the handle, before what one is, and is told of with it.
      const said = page.getByRole("alert");
      expect(await said.textContent()).toMatch(/^2 to 39 small letters/);
      expect((await handle.getAttribute("aria-describedby"))?.split(" ")[0]).toBe(
        await said.getAttribute("id"),
      );
      // A name on its way is no mistake until its field is left, nor is a word of the console's own.
      for (const [begun, why] of [
        ["m", /^2 to 39 small letters/],
        ["mira-", /^2 to 39 small letters/],
        ["stop", /^The console uses this word itself/],
      ] as const) {
        await handle.fill(begun);
        expect(await said.count(), begun).toBe(0);
        await handle.blur();
        expect(await said.textContent()).toMatch(why);
      }
      // One typed is marked, whatever the handle is.
      await login.fill("acme mira");
      expect(await login.getAttribute("aria-invalid")).toBe("true");
    } finally {
      await change({ handle: null, services: { identity: null } });
      await page.context().close();
    }
  });

  it("says right under a wrong key, login, mark or address of a new thing what one may be, and sends none", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const said = page.getByRole("alert");
    const posted: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") {
        posted.push(new URL(request.url()).pathname);
      }
    });
    /** Writes in a field: nothing is said of what is on its way, and why it will not do once it is left. */
    const left = async (label: string, begun: string, why: RegExp | undefined) => {
      const field = page.getByLabel(label, { exact: true });
      await field.fill(begun);
      expect(await said.count(), begun).toBe(0);
      await field.blur();
      expect(await field.getAttribute("aria-invalid"), begun).toBe(String(why !== undefined));
      if (why === undefined) {
        expect(await said.count(), begun).toBe(0);
      } else {
        expect(await said.textContent()).toMatch(why);
        expect((await field.getAttribute("aria-describedby"))?.split(" ")[0]).toBe(
          await said.getAttribute("id"),
        );
      }
    };
    const noKey = /^Lowercase letters, digits and hyphens, with/;
    const reserved = /^The console uses this word itself/;
    try {
      await page.goto(`${console_.origin}/people/teams/new`);
      // The key goes with the name as it is written, and nothing is said of one on its way with it.
      const name = page.getByLabel("Team name", { exact: true });
      await name.fill("New");
      expect(await page.getByLabel("Key", { exact: true }).inputValue()).toBe("new");
      expect(await said.count()).toBe(0);
      await name.blur();
      expect(await said.textContent()).toMatch(reserved);
      await name.fill("Design");
      await left("Key", "design-", noKey);
      await left("Key", "new", reserved);
      expect(await page.getByRole("button", { name: "Make the team" }).isDisabled()).toBe(true);
      await left("Key", "design", undefined);

      await page.goto(`${console_.origin}/people/new`);
      await left("Login, or address", "octo_cat", /^A GitHub login/);
      await left("Login, or address", "octo-cat", undefined);

      await page.goto(`${console_.origin}/categories`);
      const category = page.getByRole("form", { name: "Add a category" });
      await category.getByLabel("Name", { exact: true }).fill("Research");
      await left("Key", "research-", noKey);
      expect(await category.getByRole("button", { name: "Add" }).isDisabled()).toBe(true);
      // No page of the categories is called by a word, so none is kept from them.
      await left("Key", "new", undefined);

      await page.goto(`${console_.origin}/projects/new`);
      await page.getByLabel("Name", { exact: true }).fill("Web");
      await left("Key", "new", reserved);
      await left("Key", "web-wrong", undefined);
      await page.getByLabel("Mark", { exact: true }).fill("a b");
      expect(await said.textContent()).toBe("A mark has no space in it.");
      await page.getByLabel("Mark", { exact: true }).fill("");
      await left("Skills address", "gh/acme", /^The address begins with a slash/);
      // Pressed all the same, the field is brought into view with the focus, and nothing is sent.
      await page.getByRole("button", { name: "Make the project" }).click();
      await expect
        .poll(() => page.locator("input:focus").getAttribute("placeholder"))
        .toBe("/gh/<owner>/<repo>");
      await left("Skills address", "/gh/acme/skills", undefined);
      expect(posted).toEqual([]);
    } finally {
      await page.context().close();
    }
  });

  it("says a refusal where it is seen, however far under it the button is", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.setViewportSize({ width: 390, height: 700 });
    await answering(
      page,
      (method, url) => method === "PATCH" && url.pathname === "/api/v1/workspace",
      { ...FAILED, status: 400 },
    );
    await page.goto(`${console_.origin}/settings?services`);
    await page.getByLabel("Short name").fill("acme");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const said = page.locator(".sc-callout-danger");
    await said.waitFor();
    await expect
      .poll(async () => {
        const box = await said.boundingBox();
        return box !== null && box.y >= 0 && box.y + box.height <= 700;
      })
      .toBe(true);
    // What was typed is still there, to be mended.
    expect(await page.getByLabel("Short name").inputValue()).toBe("acme");
    await page.context().close();
  });
});

describe("a form two people have open at once", () => {
  type Settings = readonly { readonly key: string; readonly value: unknown }[];

  /** Two people at it, both administrators: the one of these tests, and another made one for as long as it takes. */
  async function two(work: (first: Page, second: Page) => Promise<void>): Promise<void> {
    const first = await signedIn(BROWSER_ADMIN);
    const second = await signedIn("bob");
    const { person } = (await sent(second, "GET", "/api/v1/me")) as {
      readonly person: { readonly id: string };
    };
    await sent(first, "PATCH", `/api/v1/people/${person.id}`, { role: "admin" });
    try {
      await work(first, second);
    } finally {
      await sent(first, "PATCH", `/api/v1/people/${person.id}`, { role: "member" });
      await second.context().close();
      await first.context().close();
    }
  }

  /** The fixture of leave requests enabled, its settings those it comes with. */
  const enableLeave = async (page: Page, board: object): Promise<void> => {
    const enabled = await sent(page, "POST", "/api/v1/plugins/leave/enable", {
      consent: [
        "board:read",
        "board:tasks",
        "board:decisions",
        "board:documents",
        "people:read",
        "people:read:all",
      ],
      board,
      projects: "all",
    });
    expect(enabled).toMatchObject({ state: "enabled" });
  };
  /** The form of a plugin's settings. */
  const form = (page: Page) => page.getByRole("form", { name: "Settings", exact: true });
  /** Adds a day to the list of those that take no leave. */
  const holiday = async (page: Page, day: string) => {
    const field = form(page).getByLabel("Holidays");
    await field.fill(day);
    await field.press("Enter");
  };

  /** What the next press sends as a change of something, as it was sent. */
  const patched = async (page: Page, press: Locator): Promise<unknown> => {
    const request = page.waitForRequest((one) => one.method() === "PATCH");
    await press.click();
    return (await request).postDataJSON();
  };

  it("sends of a project's settings what each changed there, and undoes nothing of the other's", async () => {
    await two(async (first, second) => {
      const path = "/api/v1/projects/shared";
      await sent(first, "POST", "/api/v1/projects", { key: "shared", name: "Shared" });
      const settings = `${console_.origin}/projects/shared/settings`;
      const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true });
      for (const page of [first, second]) {
        await page.goto(`${settings}?edit`);
        await save(page).waitFor();
      }
      await first.getByLabel("Name", { exact: true }).fill("Shared by two");
      await first.getByLabel(/^Colour/).selectOption("teal");
      expect(await patched(first, save(first))).toEqual({ name: "Shared by two", color: "teal" });
      await first.waitForURL(settings);

      // The other's form opened on what stood before it: what it shows of the rest is not sent.
      await second.getByLabel("Description", { exact: true }).fill("Where both work.");
      expect(await patched(second, save(second))).toEqual({ description: "Where both work." });
      await second.waitForURL(settings);
      expect(await sent(first, "GET", path)).toMatchObject({
        name: "Shared by two",
        color: "teal",
        description: "Where both work.",
      });

      // With nothing changed there is nothing to send, and the person is done all the same.
      await second.goto(`${settings}?edit`);
      const asked: string[] = [];
      second.on("request", (request) => {
        if (request.method() !== "GET") {
          asked.push(request.method());
        }
      });
      await save(second).click();
      await second.waitForURL(settings);
      expect(asked).toEqual([]);
    });
  });

  it("sends of a plugin's settings what each changed there, a list with what the other added to it", async () => {
    await two(async (first, second) => {
      await enableLeave(first, { create: { key: "leave-board", name: "Leave", description: "" } });
      const kept = async (key: string): Promise<unknown> =>
        (
          (await sent(first, "GET", "/api/v1/plugins/leave")) as { readonly settings: Settings }
        ).settings.find((setting) => setting.key === key)?.value;
      try {
        const save = (page: Page) => form(page).getByRole("button", { name: "Save", exact: true });
        const days = (page: Page) => form(page).getByLabel("Days a year");
        for (const page of [first, second]) {
          await page.goto(`${console_.origin}/settings/plugins/leave`);
          await save(page).waitFor();
        }
        // Both write before either saves.
        await days(first).fill("20");
        await holiday(first, "2026-12-25");
        await form(second).getByLabel("Notice").fill("Ask a week before.");
        await holiday(second, "2027-01-01");
        expect(await patched(first, save(first))).toEqual({
          values: { daysPerYear: 20, holidays: ["2026-12-25"] },
        });

        // The other's page hears of it: what was left alone there is as it stands now, and the
        // list holds what both added.
        await expect.poll(() => days(second).inputValue(), { timeout: 10_000 }).toBe("20");
        await form(second).getByText("2026-12-25").waitFor();
        expect(await patched(second, save(second))).toEqual({
          values: { notice: "Ask a week before.", holidays: ["2026-12-25", "2027-01-01"] },
        });
        await expect.poll(() => kept("notice")).toBe("Ask a week before.");
        expect(await kept("daysPerYear")).toBe(20);
        expect(await kept("holidays")).toEqual(["2026-12-25", "2027-01-01"]);
        // Saved, nothing is left to send, and a setting nobody touched holds no value of its own.
        await expect.poll(() => save(second).isDisabled()).toBe(true);
        expect(await kept("requestBy")).toBeNull();
      } finally {
        await sent(first, "POST", "/api/v1/plugins/leave/disable");
      }
    });
  });

  // Nothing tells the page: its stream of changes is away, as after a lost line, and what it
  // shows is read again only every half a minute.
  const deaf = (page: Page) => page.route("**/api/v1/changes*", (route) => route.abort());

  it("turns one thing a plugin may do and takes back nothing somebody else turned, though the page heard nothing of it", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const path = "/api/v1/plugins/leave";
    await enableLeave(admin, {
      create: { key: "consent-board", name: "Consent", description: "" },
    });
    const held = async () =>
      ((await sent(admin, "GET", path)) as { readonly consent: readonly string[] }).consent;
    try {
      const page = await admin.context().newPage();
      await deaf(page);
      await page.goto(`${console_.origin}/settings/plugins/leave`);
      const ticks = page.locator(".sc-plugin-optional");
      const projects = ticks.getByRole("checkbox", { name: /^Projects\b.*may see/ }).first();
      await projects.waitFor();
      await sent(admin, "PATCH", `${path}/consent`, { consent: [...(await held()), "jobs"] });
      await patched(page, projects);
      await expect.poll(held).toEqual(expect.arrayContaining(["jobs", "projects:read"]));
      // Taken back again, it goes alone.
      await expect.poll(() => projects.isEnabled()).toBe(true);
      await patched(page, projects);
      await expect.poll(held).not.toContain("projects:read");
      expect(await held()).toContain("jobs");
    } finally {
      await sent(admin, "POST", `${path}/disable`);
      await admin.context().close();
    }
  });

  it("shows a category as somebody else made it meanwhile, and sends what was changed on its row", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const path = "/api/v1/categories/shared-row";
    await sent(page, "POST", "/api/v1/categories", {
      key: "shared-row",
      name: "Shared",
      color: "blue",
    });
    await page.goto(`${console_.origin}/categories`);
    const row = page.locator(".sc-category-row", { hasText: "shared-row" });
    const name = page.getByLabel("Name of shared-row");
    const color = page.getByLabel("Colour of shared-row");
    const save = row.getByRole("button", { name: "Save", exact: true });
    await name.fill("Shared by two");
    await sent(page, "PATCH", path, { color: "teal" });
    await expect.poll(() => color.inputValue(), { timeout: 10_000 }).toBe("teal");
    expect(await patched(page, save)).toEqual({ name: "Shared by two" });
    // Saved and read again, it is nobody's change any more: what is made of it later is shown, not offered to be undone.
    const remove = row.getByRole("button", { name: "Remove", exact: true });
    await expect.poll(() => remove.isEnabled()).toBe(true);
    await sent(page, "PATCH", path, { name: "Renamed" });
    await expect.poll(() => name.inputValue(), { timeout: 10_000 }).toBe("Renamed");
    expect(await save.isDisabled()).toBe(true);
    expect(await color.inputValue()).toBe("teal");
    await sent(page, "DELETE", path);
    await page.context().close();
  });

  it("sends of an agent's name, what it does and its day the one that was changed", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await mira(page);
    const path = "/api/v1/agents/mira";
    const stands = async () => {
      const { person, hours } = (await sent(page, "GET", path)) as {
        readonly person: { readonly name: string; readonly title: string | null };
        readonly hours: { readonly dayStart: string; readonly dayEnd: string | null };
      };
      return { name: person.name, title: person.title, ...hours };
    };
    const before = await stands();
    await page.goto(`${console_.origin}/agents/mira/settings`);
    const form = (title: string) => page.getByRole("region", { name: title, exact: true });
    const persona = form("Persona");
    const day = form("Its day");
    try {
      await persona.getByLabel("Name").fill("Mira Two");
      await day.getByLabel("Starts").fill("08:30");
      await sent(page, "PATCH", path, { title: "Keeps the releases", dayEnd: "17:45" });
      const role = persona.getByLabel("What it does");
      await expect.poll(() => role.inputValue(), { timeout: 10_000 }).toBe("Keeps the releases");
      await expect
        .poll(() => day.getByLabel("Ends").inputValue(), { timeout: 10_000 })
        .toBe("17:45");
      expect(await patched(page, persona.getByRole("button", { name: "Save" }))).toEqual({
        name: "Mira Two",
      });
      const saveDay = day.getByRole("button", { name: "Save" });
      await expect.poll(() => saveDay.isEnabled()).toBe(true);
      expect(await patched(page, saveDay)).toEqual({ dayStart: "08:30" });
      await expect.poll(stands, { timeout: 10_000 }).toMatchObject({
        name: "Mira Two",
        title: "Keeps the releases",
        dayStart: "08:30",
        dayEnd: "17:45",
      });
    } finally {
      await sent(page, "PATCH", path, before);
      await page.context().close();
    }
  });

  it("sends of a task what was changed on its form, a list with what the other added to it", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await sent(admin, "POST", "/api/v1/projects", { key: "both", name: "Both" });
    const tasks = "/api/v1/projects/both/tasks";
    const made = (await sent(admin, "POST", tasks, {
      title: "Write it down",
      links: [{ url: "https://example.com/first", label: "First" }],
    })) as { readonly id: string; readonly number: number };
    const page = await admin.context().newPage();
    await deaf(page);
    await page.goto(`${console_.origin}/projects/both/tasks/${made.number}?edit`);
    await page.getByLabel("Title", { exact: true }).fill("Write it all down");
    await page.getByRole("button", { name: "Add a link" }).click();
    await page.locator('.sc-link-row input[type="url"]').last().fill("https://example.com/mine");
    const theirs = [
      { url: "https://example.com/first", label: "First" },
      { url: "https://example.com/theirs", label: null },
    ];
    await sent(admin, "PATCH", `${tasks}/${made.id}`, {
      body: "Where it is.",
      priority: "high",
      links: theirs,
    });
    const links = [...theirs, { url: "https://example.com/mine", label: null }];
    const save = page.getByRole("button", { name: "Save", exact: true });
    expect(await patched(page, save)).toEqual({ title: "Write it all down", links });
    await page.waitForURL((address) => !address.search.includes("edit"));
    expect(await sent(admin, "GET", `${tasks}/${made.id}`)).toMatchObject({
      title: "Write it all down",
      body: "Where it is.",
      priority: "high",
      links,
    });
    await admin.context().close();
  });

  it("shows a goal as somebody else left it meanwhile, and sends what was changed on its form", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "both-goals", name: "Both goals" });
    const goals = "/api/v1/projects/both-goals/goals";
    const { id } = (await sent(page, "POST", goals, { title: "Ship it" })) as {
      readonly id: string;
    };
    await page.goto(`${console_.origin}/projects/both-goals/roadmap/${id}?edit`);
    await page.getByLabel("Title", { exact: true }).fill("Ship it twice");
    const body = page.getByLabel(/^What reaching it means/);
    await body.fill("x");
    const theirs = { state: "active", dueOn: "2027-02-01", body: "To everyone." };
    await sent(page, "PATCH", `${goals}/${id}`, theirs);
    const state = page.getByLabel(/^State/);
    await expect.poll(() => state.inputValue(), { timeout: 10_000 }).toBe("active");
    // Typed and taken back is no change: what the other wrote there meanwhile is shown.
    expect(await body.inputValue()).toBe("x");
    await body.fill("");
    await expect.poll(() => body.inputValue()).toBe("To everyone.");
    const save = page.getByRole("button", { name: "Save", exact: true });
    expect(await patched(page, save)).toEqual({ title: "Ship it twice" });
    await page.waitForURL((address) => !address.search.includes("edit"));
    expect(await sent(page, "GET", `${goals}/${id}`)).toMatchObject({
      ...theirs,
      title: "Ship it twice",
    });
    await page.context().close();
  });

  it("lays a save on the workspace as it stands though the page heard nothing, and sends nothing where that cannot be read", async () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const admin = await signedIn(BROWSER_ADMIN);
    const change = (body: object) => sent(admin, "PATCH", "/api/v1/workspace", body);
    await change({ services: { messengers: [slack] } });
    try {
      const page = await admin.context().newPage();
      await deaf(page);
      await page.goto(`${console_.origin}/settings?services`);
      const save = page.getByRole("button", { name: "Save", exact: true });
      await page.getByLabel("Workspace address").fill("acme-labs.slack.com");
      await change({ services: { messengers: [slack, { kind: "zulip" }] } });

      const back = await answering(page, readOf("/api/v1/me"), FAILED);
      const asked: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET") {
          asked.push(request.method());
        }
      });
      await save.click();
      await page.locator(".sc-callout-danger").waitFor();
      expect(asked).toEqual([]);
      await back();

      const labs = { ...slack, workspace: "acme-labs.slack.com" };
      expect(await patched(page, save)).toEqual({
        services: { messenger: labs, messengers: [labs, { kind: "zulip" }] },
      });
      await page.waitForURL(`${console_.origin}/settings`);
    } finally {
      await change({ services: { messenger: null } });
      await admin.context().close();
    }
  });

  it("lays a save on the project as it stands though the page heard nothing", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const path = "/api/v1/projects/unheard";
    await sent(admin, "POST", "/api/v1/projects", { key: "unheard", name: "Unheard" });
    const page = await admin.context().newPage();
    await deaf(page);
    await page.goto(`${console_.origin}/projects/unheard/settings?edit`);
    await page.getByLabel("Name", { exact: true }).fill("Heard");
    await page.getByLabel("Description", { exact: true }).fill("Said by both.");
    await sent(admin, "PATCH", path, { description: "Said by both.", color: "teal" });
    const save = page.getByRole("button", { name: "Save", exact: true });
    expect(await patched(page, save)).toEqual({ name: "Heard" });
    await page.waitForURL(`${console_.origin}/projects/unheard/settings`);
    expect(await sent(admin, "GET", path)).toMatchObject({ name: "Heard", color: "teal" });
    // A mark chosen and nothing else changed: the mark alone is written.
    await page.goto(`${console_.origin}/projects/unheard/settings?edit`);
    await page
      .locator('.sc-main form input[type="file"]')
      .setInputFiles({ name: "mark.png", mimeType: "image/png", buffer: Buffer.from(tinyPng()) });
    await sent(admin, "PATCH", path, { name: "Renamed" });
    expect(await patched(page, save)).toEqual({});
    await page.waitForURL(`${console_.origin}/projects/unheard/settings`);
    expect(await sent(admin, "GET", path)).toMatchObject({
      name: "Renamed",
      icon: expect.anything(),
    });
    await admin.context().close();
  });

  it("lays a save on a plugin's settings as they stand though the page heard nothing", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    const path = "/api/v1/plugins/leave";
    await enableLeave(admin, { project: "leave-board" });
    try {
      await sent(admin, "PATCH", `${path}/settings`, { values: { holidays: ["2026-10-09"] } });
      const page = await admin.context().newPage();
      await deaf(page);
      await page.goto(`${console_.origin}/settings/plugins/leave`);
      await form(page).getByText("2026-10-09").waitFor();
      await holiday(page, "2027-01-01");
      await sent(admin, "PATCH", `${path}/settings`, {
        values: { holidays: ["2026-10-09", "2026-12-25"] },
      });
      const save = form(page).getByRole("button", { name: "Save", exact: true });
      expect(await patched(page, save)).toEqual({
        values: { holidays: ["2026-10-09", "2026-12-25", "2027-01-01"] },
      });
    } finally {
      await sent(admin, "POST", `${path}/disable`);
      await admin.context().close();
    }
  });
});

describe("an answer to a decision, on the pages (ADR-0055)", () => {
  it("is to the text it was chosen under: written anew since, the page shows that and asks again", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "seats", name: "Seats" });
    const task = (await sent(page, "POST", "/api/v1/projects/seats/tasks", {
      title: "Buy the seats",
    })) as { readonly id: string; readonly number: number };
    const project = (id: string) => `/projects/seats/decisions/${id}`;
    const discussion = () => `/projects/seats/tasks/${task.number}`;
    const mine = () => "/decisions";
    const ownAddress = (id: string) => `/decisions/${id}`;
    // Somebody writes the context anew while the answer is on its way; or before, and the page,
    // which hears of it, draws it above what was chosen: all but the last, which reads once.
    for (const [at, when] of [
      [project, "on its way"],
      [discussion, "on its way"],
      [mine, "on its way"],
      [ownAddress, "on its way"],
      [project, "before"],
      [discussion, "before"],
      [mine, "before"],
    ] as const) {
      const { id } = (await sent(page, "POST", "/api/v1/projects/seats/decisions", {
        question: "Buy a seat?",
        body: "One seat, for a month.",
        options: [{ label: "Yes, buy" }, { label: "No" }],
        taskId: task.id,
      })) as { readonly id: string };
      const where = `${at(id)}, ${when}`;
      const now = `Ten seats, for ten years (${id}).`;
      const writeAnew = () =>
        sent(page, "PATCH", `/api/v1/projects/seats/decisions/${id}`, { body: now });
      const drawnAnew = page.locator(".sc-main").getByText(now);
      const statuses: number[] = [];
      page.on("response", (response) => {
        if (response.url().endsWith(`/${id}/answer`)) {
          statuses.push(response.status());
        }
      });
      await page.goto(`${console_.origin}${at(id)}`);
      const form = page.locator(".sc-answer-form");
      await form.getByText("Yes, buy").click();
      if (when === "before") {
        await writeAnew();
        await drawnAnew.waitFor();
      } else {
        const answerAt = (url: URL) => url.pathname.endsWith(`/${id}/answer`);
        const meanwhile = async (route: Route) => {
          await writeAnew();
          await route.continue();
        };
        await page.route(answerAt, meanwhile, { times: 1 });
      }
      const press = form.getByRole("button", { name: "Answer" });
      await press.click();
      await page.getByText("The question was changed after you read it.").waitFor();
      await drawnAnew.waitFor();
      expect(statuses, where).toEqual([409]);
      // What was chosen is still chosen, and the answer to what is asked now is taken.
      await press.click();
      await form.waitFor({ state: "detached" });
      expect(statuses, where).toEqual([409, 200]);
    }
    await page.context().close();
  });
});

describe("who judges a task, and its verdict, on the pages (ADR-0215, ADR-0219)", () => {
  /** A refusal of the console's own, by its code and its status. */
  const refused = (status: number, code: string) => ({
    status,
    contentType: "application/json",
    body: JSON.stringify({ error: { code, message: "Refused." } }),
  });
  type Made = { readonly id: string; readonly number: number };

  it("gives a pass and a return in one act each, from the plate, and keeps the words the console refused", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "judge", name: "Judged" });
    const figures = (await sent(page, "POST", "/api/v1/projects/judge/tasks", {
      title: "Check the figures",
      state: "in_review",
    })) as Made;
    const stock = (await sent(page, "POST", "/api/v1/projects/judge/tasks", {
      title: "Count the stock",
      state: "in_review",
    })) as Made;
    const verdictOf = (task: Made) => (method: string, url: URL) =>
      method === "POST" && url.pathname === `/api/v1/projects/judge/tasks/${task.id}/verdict`;
    const asked: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.endsWith("/verdict")) {
        asked.push(request.postData() ?? "");
      }
    });

    // The plate lists what is up for the reader's verdict, between the tasks and the decisions,
    // each leading to its task.
    await page.goto(`${console_.origin}/work`);
    const waiting = page.locator('section[aria-label="Up for your review"]');
    await waiting.waitFor();
    expect(await waiting.locator(".sc-task-row").count()).toBe(2);
    await waiting.locator("a.sc-task-row-title >> text=Check the figures").click();
    await page.waitForURL((url) => url.pathname === `/projects/judge/tasks/${figures.number}`);

    // A request for changes waits for its words, and the form says so before anything is pressed.
    const verdict = page.locator('form[aria-label="Review"]');
    await verdict.waitFor();
    const changes = verdict.locator("button:text-is('Request changes')");
    expect(await changes.isDisabled()).toBe(true);
    await verdict.locator("text=Requesting changes needs a comment").waitFor();
    expect(asked).toEqual([]);
    await verdict.locator("textarea").fill("The totals are off by a row.");
    expect(await changes.isDisabled()).toBe(false);

    // What the console refuses is said in the verdict's place, and the words stay to be sent again.
    const back = await answering(page, verdictOf(figures), refused(409, "task.not_in_review"));
    await changes.click();
    await verdict.locator('[role="alert"] >> text=The task is not up for review.').waitFor();
    expect(await verdict.locator("textarea").inputValue()).toBe("The totals are off by a row.");
    expect(asked).toHaveLength(1);
    await back();

    // Sent back: the task stands ready, its verdict is gone from the page, and the words are a
    // comment in its discussion, by the one request.
    await changes.click();
    await page.waitForSelector(".sc-comment >> text=The totals are off by a row.");
    await expect.poll(() => page.locator('form[aria-label="Review"]').count()).toBe(0);
    expect(await page.locator('select[aria-label="State"]').inputValue()).toBe("ready");
    expect(asked).toHaveLength(2);
    expect(JSON.parse(asked[1] ?? "{}")).toEqual({
      verdict: "back",
      words: "The totals are off by a row.",
    });

    // A pass needs no words: one press, and the task is done.
    await page.goto(`${console_.origin}/projects/judge/tasks/${stock.number}`);
    await verdict.waitFor();
    await verdict.locator("button:text-is('Approve')").click();
    await expect.poll(() => page.locator('form[aria-label="Review"]').count()).toBe(0);
    expect(await page.locator('select[aria-label="State"]').inputValue()).toBe("done");
    expect(JSON.parse(asked[2] ?? "{}")).toEqual({ verdict: "pass" });

    // Nothing waits any more, and the plate says nothing of verdicts: once it is read, whether
    // it lists anything else or nothing at all.
    await page.goto(`${console_.origin}/work`);
    await page
      .locator(".sc-main .sc-work")
      .or(page.getByText("Nothing is on your plate"))
      .first()
      .waitFor();
    expect(await page.locator('section[aria-label="Up for your review"]').count()).toBe(0);

    // A task that is not up for review has no verdict on its page.
    await page.goto(`${console_.origin}/projects/judge/tasks/${figures.number}`);
    await page.waitForSelector('form[aria-label="Write a comment"]');
    expect(await page.locator('form[aria-label="Review"]').count()).toBe(0);
    await page.context().close();
  });

  it("keeps the words written for a verdict where the task leaves review by another act, to be posted as a comment", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "moved", name: "Moved" });
    const task = (await sent(page, "POST", "/api/v1/projects/moved/tasks", {
      title: "Check the rota",
      state: "in_review",
    })) as Made;
    await page.goto(`${console_.origin}/projects/moved/tasks/${task.number}`);
    const verdict = page.locator('form[aria-label="Review"]');
    await verdict.waitFor();
    const box = verdict.locator("textarea");
    const changes = verdict.locator("button:text-is('Request changes')");
    const focused = () => page.evaluate("document.activeElement?.labels?.[0]?.textContent ?? null");
    const said = async (ids: string | null) =>
      Promise.all((ids ?? "").split(" ").map((id) => page.locator(`[id="${id}"]`).textContent()));

    // What a verdict asks of the words is read with them, and with the button that waits for
    // them, before anything is pressed; nothing is marked wrong yet.
    const hint =
      "Requesting changes needs a comment that says what should change. Approving needs none.";
    expect(await said(await box.getAttribute("aria-describedby"))).toEqual([hint]);
    expect(await said(await changes.getAttribute("aria-describedby"))).toEqual([hint]);
    expect(await changes.isDisabled()).toBe(true);
    expect(await box.getAttribute("aria-invalid")).toBeNull();
    await box.fill("The rota misses the weekend.");

    // While the verdict is on its way, nothing else on the page changes the task.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const hold = async (route: Route) => {
      await held;
      await route.fulfill(refused(409, "task.not_in_review"));
    };
    const verdictAt = `**/api/v1/projects/moved/tasks/${task.id}/verdict`;
    await page.route(verdictAt, hold);
    await changes.click();
    await expect.poll(() => page.locator('select[aria-label="State"]').isDisabled()).toBe(true);
    expect(await page.locator(".sc-task-actions button:text-is('Put away')").isDisabled()).toBe(
      true,
    );
    release();
    // Refused: said at the words, which are kept, marked and take the focus back.
    await verdict.locator('[role="alert"] >> text=The task is not up for review.').waitFor();
    await page.unroute(verdictAt, hold);
    await expect.poll(focused).toBe("Comment");
    expect(await box.getAttribute("aria-invalid")).toBe("true");
    expect(await said(await box.getAttribute("aria-describedby"))).toEqual([
      "The task is not up for review.",
      hint,
    ]);
    expect(await page.locator('select[aria-label="State"]').isDisabled()).toBe(false);

    // Someone moves the task out of review meanwhile: the verdict's place stays, with the words
    // and the refusal, says that the task is no longer up for review, and offers no verdict.
    // The board was just read, after the verdict: what others change is read no sooner than
    // three seconds after that (`KEPT_PACE_MS`).
    await sent(page, "PATCH", `/api/v1/projects/moved/tasks/${task.id}`, { state: "ready" });
    await expect
      .poll(() => page.locator('select[aria-label="State"]').inputValue(), { timeout: 10_000 })
      .toBe("ready");
    await verdict.locator("text=The task is no longer up for review").waitFor();
    expect(await box.inputValue()).toBe("The rota misses the weekend.");
    expect(await verdict.locator("text=The task is not up for review.").count()).toBe(1);
    expect(
      await verdict.locator("button:text-is('Request changes'), button:text-is('Approve')").count(),
    ).toBe(0);

    // Posted as a comment: the words are in the discussion, and the verdict's place is gone.
    await verdict.locator("button:text-is('Post as a comment')").click();
    await page.waitForSelector(".sc-comment >> text=The rota misses the weekend.");
    await expect.poll(() => verdict.count()).toBe(0);

    // Words let go are gone with the place that held them.
    await sent(page, "PATCH", `/api/v1/projects/moved/tasks/${task.id}`, { state: "in_review" });
    await verdict.waitFor();
    await box.fill("Never mind.");
    await sent(page, "PATCH", `/api/v1/projects/moved/tasks/${task.id}`, { state: "done" });
    await verdict.locator("text=The task is no longer up for review").waitFor();
    await verdict.locator("button:text-is('Discard')").click();
    await expect.poll(() => verdict.count()).toBe(0);
    await page.context().close();
  });

  it("names a reviewer in the task's form, and says the console's refusal of one at the field with the form kept", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "named", name: "Named" });
    const task = (await sent(page, "POST", "/api/v1/projects/named/tasks", {
      title: "Close the month",
    })) as Made;

    await page.goto(`${console_.origin}/projects/named/tasks/${task.number}?edit`);
    const form = page.locator(".sc-task-editing form.sc-form");
    await form.waitFor();
    const field = form.locator(".sc-field", {
      has: page.locator(".sc-field-label:text-is('Reviewer')"),
    });
    await form.locator("input.sc-input").first().fill("Close the month of May");
    await field.locator('input[aria-label="Reviewer"]').fill(BROWSER_ADMIN);
    await page.locator('[role="option"]').first().click();
    await field.locator(".sc-picker-chosen").waitFor();

    // Refused: the console's words stand in the reviewer's field, once, and nothing typed is lost.
    const back = await answering(
      page,
      (method, url) =>
        method === "PATCH" && url.pathname === `/api/v1/projects/named/tasks/${task.id}`,
      refused(400, "task.invalid_reviewer"),
    );
    await form.locator('button[type="submit"]').click();
    const said = "A reviewer must be someone who can work in the project.";
    await field.locator(`[role="alert"] >> text=${said}`).waitFor();
    expect(await form.locator(`text=${said}`).count()).toBe(1);
    // The focus is on the field to put right, far up a long form, and the refusal is tied to it.
    await expect
      .poll(() =>
        page.evaluate(
          "document.activeElement?.closest('.sc-field')?.querySelector('.sc-field-label')?.textContent",
        ),
      )
      .toBe("Reviewer");
    const tied = await field.locator(".sc-picker-clear").getAttribute("aria-describedby");
    expect(await page.locator(`[id="${tied}"]`).textContent()).toBe(said);
    expect(await form.locator("input.sc-input").first().inputValue()).toBe(
      "Close the month of May",
    );
    expect(await field.locator(".sc-picker-chosen").count()).toBe(1);
    await back();

    // Taken: the task's page names the reviewer, under its new title.
    await form.locator('button[type="submit"]').click();
    await page.waitForSelector(".sc-task-title >> text=Close the month of May");
    await page.waitForSelector(".sc-facts dt:text-is('Reviewer')");
    const read = (await sent(page, "GET", `/api/v1/projects/named/tasks/${task.number}`)) as {
      readonly reviewer: { readonly id: string } | null;
    };
    const me = (await sent(page, "GET", "/api/v1/me")) as {
      readonly person: { readonly id: string };
    };
    expect(read.reviewer?.id).toBe(me.person.id);

    // A new task is written with one too.
    await page.goto(`${console_.origin}/projects/named/tasks/new`);
    const fresh = page.locator('section[aria-label="Write a task"] form.sc-form');
    await fresh.waitFor();
    await fresh.locator("input.sc-input").first().fill("Count the till");
    await fresh.locator('input[aria-label="Reviewer"]').fill(BROWSER_ADMIN);
    await page.locator('[role="option"]').first().click();
    await fresh.locator('button[type="submit"]').click();
    await page.waitForSelector(".sc-task-title >> text=Count the till");
    await page.waitForSelector(".sc-facts dt:text-is('Reviewer')");
    await page.context().close();
  });
});

describe("what a runner said of itself, at a phone's width (ADR-0293, ADR-0295, ADR-0298)", () => {
  it("stays within its sections, the whole machine before the account's share, and lists every process that lasts at a press", async () => {
    const admin = await signedIn(BROWSER_ADMIN);
    await mira(admin);

    // The runner speaks through the command signed in as the account itself.
    const runner = await commandOf("dana");

    const at = new Date().toISOString();
    const GB = 1024 ** 3;
    const MB = 1024 ** 2;
    const heard = await fetch(`${console_.origin}${agentPath("me", "runner")}`, {
      method: "PUT",
      headers: runner,
      body: JSON.stringify({
        state: "running",
        reason: "started",
        delivered: 0,
        session: null,
        machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
        runner: "0.7.4",
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        offers: { models: ["opus"], efforts: ["high"], steer: true, images: true, resume: true },
        running: { model: null, effort: null },
        usage: [],
        reasonAt: at,
        signIn: null,
        sources: [
          {
            name: "pager",
            state: "waiting",
            since: at,
            why: "no-token-under-the-name-pager.token-in-the-store-of-the-account",
          },
        ],
        jobs: [
          {
            name: "probe",
            every: 5,
            command: "curl -fsS https://service.example/health/of/the/whole/service",
            wake: "failure",
            ranAt: at,
            ended: "failed",
            code: 7,
            since: at,
            skipped: 2,
          },
        ],
        load: {
          at,
          account: {
            processes: 41,
            memory: 3 * GB,
            cpu: 134,
            lasting: {
              count: 5,
              memory: 1074 * MB,
              named: [
                { name: "node", memory: 400 * MB, days: 17 },
                { name: "Google Chrome Helper (Renderer)", memory: 310 * MB, days: 3 },
                { name: "python3.12", memory: 180 * MB, days: 2 },
                { name: "esbuild", memory: 96 * MB, days: 9 },
                { name: "node", memory: 88 * MB, days: 1 },
              ],
            },
          },
          machine: { cores: 8, cpu: 232, load: 2.31, memory: 16 * GB, free: 4 * GB, swap: 0 },
        },
      }),
    });
    expect(heard.status).toBe(200);

    await admin.setViewportSize({ width: 390, height: 844 });
    try {
      for (const [language, whole, own] of [
        ["en", "Whole machine", "This account · mira"],
        ["ko", "머신 전체", "이 계정 · mira"],
      ] as const) {
        await sent(admin, "PATCH", "/api/v1/me", { language });
        await admin.goto(`${console_.origin}/agents/mira/settings`);
        await admin.locator(".sc-agent-use").waitFor();
        await admin.locator(".sc-agent-jobs").waitFor();
        // The two parts are told apart by name, the machine first, each its CPU over its memory.
        expect(await admin.locator(".sc-agent-use-part h3").allTextContents(), language).toEqual([
          whole,
          own,
        ]);
        expect(
          await admin.locator(".sc-agent-use-part").first().locator(".sc-progress-label").count(),
        ).toBe(2);
        // Three of the processes that last, and every one the runner named at a press.
        const rows = admin.locator(".sc-agent-use-lasting tbody tr");
        expect(await rows.count(), language).toBe(3);
        await admin.locator(".sc-agent-use-lasting .sc-show-more button").click();
        expect(await rows.count(), language).toBe(5);
        // Nothing the runner said reaches past the section it stands in: not a wake source's
        // reason of one long word, not what is in use of the machine, written as an amount of
        // how much where a meter's figure is a share, not a program's name, and not a line a
        // job runs, which holds an address no narrower than the line.
        const past = await admin.evaluate(`(() => {
          const sections = [".sc-agent-runner-facts", ".sc-agent-use", ".sc-agent-jobs"].flatMap(
            (name) => [...document.querySelectorAll(".sc-agent-settings " + name)],
          );
          if (sections.length < 3) {
            return ["a section is missing: " + sections.length];
          }
          return sections.flatMap((section) => {
            const edge = section.getBoundingClientRect().right;
            return [...section.querySelectorAll("*")]
              .filter((within) => within.getBoundingClientRect().right > edge + 0.5)
              .map((within) => within.className + ": " + (within.textContent ?? "").slice(0, 40));
          });
        })()`);
        expect(past, language).toEqual([]);
      }
    } finally {
      // The language is the person's own from the first look on (ADR-0065): put back.
      await sent(admin, "PATCH", "/api/v1/me", { language: "en" });
    }
    await admin.context().close();
  });
});

describe("what is answered once the person went on", () => {
  it("lays no task's bell on another, takes nobody back to a form they left, and says a refusal at its form alone", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "late", name: "Late" });
    const whole = (await sent(page, "POST", "/api/v1/projects/late/tasks", {
      title: "The whole",
    })) as { readonly id: string };
    await sent(page, "POST", "/api/v1/projects/late/tasks", {
      title: "A part",
      parentId: whole.id,
    });
    const part = `${console_.origin}/projects/late/tasks/2`;
    const wholeAt = `${console_.origin}/projects/late/tasks/1`;
    const bell = page.getByRole("button", { name: /^Turn this task's notifications/ });
    const toWhole = page.locator('.sc-main a[href="/projects/late/tasks/1"]').first();

    // The bell of the part, turned off just before going on to the task it is part of.
    await page.goto(part);
    await bell.waitFor();
    expect(await bell.getAttribute("aria-pressed")).toBe("true");
    const follow = await holding(
      page,
      (method, url) => method === "PUT" && url.pathname.endsWith("/follow"),
    );
    await bell.click();
    await follow.went;
    await toWhole.click();
    await page.waitForURL(wholeAt);
    await page.locator("h1", { hasText: "The whole" }).waitFor();
    await expect.poll(() => bell.getAttribute("aria-pressed")).toBe("true");
    await follow.letGo();
    expect(await bell.getAttribute("aria-pressed")).toBe("true");
    // The press itself is kept: the part's bell is off.
    await page.goBack();
    await page.waitForURL(part);
    await expect.poll(() => bell.getAttribute("aria-pressed")).toBe("false");

    // A form saved, and left before the console said so: the person stays where they went.
    await page.goto(`${part}?edit`);
    const title = page.locator(".sc-main form input").first();
    await title.fill("A part, renamed");
    const save = await holding(page, (method) => method === "PATCH");
    await page.locator('.sc-main form button[type="submit"]').click();
    await save.went;
    await page.locator('a[href="/projects/late"]').first().click();
    await page.waitForURL(`${console_.origin}/projects/late`);
    await save.letGo();
    expect(page.url()).toBe(`${console_.origin}/projects/late`);
    await page.locator("text=A part, renamed").first().waitFor();

    // A form of rules that was refused, cancelled and opened again: it says nothing of before.
    const settings = `${console_.origin}/projects/late/settings`;
    await page.goto(settings);
    const write = page.locator('a[href="/projects/late/settings?rules"]');
    await write.click();
    const back = await answering(page, (method) => method === "PUT", {
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "document.conflict", message: "Refused." } }),
    });
    await page.locator(".sc-main form textarea").fill("Work in small steps.");
    await page.locator('.sc-main form button[type="submit"]').click();
    const refusal = page.locator(".sc-main .sc-callout-danger");
    await refusal.waitFor();
    await back();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.waitForURL(settings);
    expect(await refusal.count()).toBe(0);
    await write.click();
    await page.locator(".sc-main form textarea").waitFor();
    expect(await refusal.count()).toBe(0);
    await page.context().close();
  });

  it("takes nobody back to the settings they saved, nor to the list of a plugin they purged", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    /** Presses what sends something, goes on to the people before it is answered, and says where the page is after. */
    const leaving = async (
      asked: (method: string, url: URL) => boolean,
      press: Locator,
    ): Promise<string> => {
      const answer = await holding(page, asked);
      await press.click();
      await answer.went;
      await page.getByRole("link", { name: "People", exact: true }).first().click();
      await page.waitForURL(`${console_.origin}/people`);
      // What a page does with the answer it does once the lists were read again after it.
      const read = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/v1/plugins",
      );
      await answer.letGo();
      await (await read).finished();
      await page.evaluate("new Promise((done) => setTimeout(done, 200))");
      return page.url();
    };
    try {
      await page.goto(`${console_.origin}/settings?services`);
      await page.getByLabel("Short name").fill("acme");
      expect(
        await leaving(
          (method, url) => method === "PATCH" && url.pathname === "/api/v1/workspace",
          page.getByRole("button", { name: "Save", exact: true }),
        ),
      ).toBe(`${console_.origin}/people`);
      const { workspace } = (await sent(page, "GET", "/api/v1/me")) as {
        readonly workspace: { readonly handle: string | null };
      };
      expect(workspace.handle).toBe("acme");

      await sent(page, "POST", "/api/v1/plugins/chat/enable", {
        consent: ["outbound:chat.example.test"],
        board: null,
        projects: "all",
      });
      await sent(page, "POST", "/api/v1/plugins/chat/disable");
      await page.goto(`${console_.origin}/settings/plugins/chat`);
      await page.getByLabel("Type chat").fill("chat");
      expect(
        await leaving(
          (method, url) => method === "POST" && url.pathname === "/api/v1/plugins/chat/purge",
          page.getByRole("button", { name: "Purge", exact: true }),
        ),
      ).toBe(`${console_.origin}/people`);
    } finally {
      await sent(page, "PATCH", "/api/v1/workspace", { handle: null });
      await page.context().close();
    }
  });

  it("closes no form opened again since, and leaves what is typed in it", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "again", name: "Again" });
    await sent(page, "POST", "/api/v1/projects/again/tasks", { title: "Once" });
    const task = `${console_.origin}/projects/again/tasks/1`;
    await page.goto(task);
    const open = page.locator('a[href="/projects/again/tasks/1?edit"]').first();
    await open.click();
    await page.waitForURL(`${task}?edit`);
    const title = page.locator(".sc-main form input").first();
    await title.fill("Twice");
    const save = await holding(page, (method) => method === "PATCH");
    await page.locator('.sc-main form button[type="submit"]').click();
    await save.went;
    // Left by the browser's own way back, and gone to again, before the console answered.
    await page.goBack();
    await page.waitForURL(task);
    await open.click();
    await page.waitForURL(`${task}?edit`);
    await title.fill("Three times, and more to come");
    await save.letGo();
    await page.waitForTimeout(500);
    expect(page.url()).toBe(`${task}?edit`);
    expect(await title.inputValue()).toBe("Three times, and more to come");
    // Saved where it stands, it leads on as ever.
    await page.locator('.sc-main form button[type="submit"]').click();
    await page.waitForURL(task);
    await page.locator("h1", { hasText: "Three times, and more to come" }).waitFor();
    await page.context().close();
  });

  it("lays no task taken back out of the archive over another the person went on to", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "away", name: "Away" });
    /** Adds a done task and answers its id. */
    const add = async (title: string, parentId?: string) => {
      const task = { title, state: "done", ...(parentId === undefined ? {} : { parentId }) };
      const made = await sent(page, "POST", "/api/v1/projects/away/tasks", task);
      return (made as { readonly id: string }).id;
    };
    const whole = await add("The whole");
    const part = await add("A part", whole);
    for (const id of [part, whole]) {
      await sent(page, "POST", `/api/v1/projects/away/tasks/${id}/archive`);
    }
    // Both are put away, so that each is asked for by itself and held by no board.
    await page.goto(`${console_.origin}/projects/away/tasks/2`);
    const restored = await holding(
      page,
      (method, url) => method === "POST" && url.pathname.endsWith("/restore"),
    );
    await page.getByRole("button", { name: "Bring back" }).click();
    await restored.went;
    await page.locator('.sc-main a[href="/projects/away/tasks/1"]').first().click();
    const heading = page.locator("h1", { hasText: "The whole" });
    await heading.waitFor();
    await restored.letGo();
    await page.waitForTimeout(500);
    expect(await heading.count()).toBe(1);
    // The press itself is kept: the part is back.
    await page.goBack();
    await page.locator("h1", { hasText: "A part" }).waitFor();
    await page.getByRole("button", { name: "Put away" }).waitFor();
    await page.context().close();
  });
});

describe("a column of the board that folds", () => {
  it("opens and folds by a press anywhere on its head, and by a key, and the others have no such head", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "POST", "/api/v1/projects", { key: "folds", name: "Folds" });
    await sent(page, "POST", "/api/v1/projects/folds/tasks", { title: "Shipped", state: "done" });
    await page.goto(`${console_.origin}/projects/folds`);
    const column = page.locator('[data-column="done"]');
    const head = column.getByRole("button", { name: "Done 1" });
    const card = column.getByRole("article", { name: "#1 Shipped" });
    await head.waitFor();
    expect(await card.count()).toBe(0);

    // Its name, its count, and the room between them, which is nobody's but the head's.
    await column.getByText("Done", { exact: true }).click();
    await card.waitFor();
    expect(await head.getAttribute("aria-expanded")).toBe("true");
    await column.locator(".sc-column-count").click();
    await card.waitFor({ state: "detached" });
    await head.click();
    await card.waitFor();
    const [whole, pressed] = [await column.boundingBox(), await head.boundingBox()];
    if (whole === null || pressed === null) {
      throw new Error("the column has no box");
    }
    // From one side of the column to the other, but for its border.
    expect(whole.width - pressed.width).toBeLessThanOrEqual(2);
    await page.mouse.click(pressed.x + pressed.width * 0.6, pressed.y + 3);
    await card.waitFor({ state: "detached" });
    await head.press("Enter");
    await card.waitFor();

    // The work at hand folds nowhere.
    expect(await page.locator('[data-column="ready"] h2').count()).toBe(1);
    expect(await page.locator('[data-column="ready"]').getByRole("button").count()).toBe(0);
    await page.context().close();
  });
});
