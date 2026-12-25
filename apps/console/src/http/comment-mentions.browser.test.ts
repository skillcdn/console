import process from "node:process";
import type { Page } from "playwright";
import { beforeAll, describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// Naming a member in a comment on the pages (ADR-0338), as only a browser shows it: the list
// that opens under the words as an `@` is typed, the keys and the press that choose in it, what
// the Enter of an input method composing a word does, and the comment as it stands then.

const { console_, signedIn } = browserOn(process.env);

const KEY = "naming";
let at = "";

beforeAll(async () => {
  const page = await signedIn(BROWSER_ADMIN);
  await sent(page, "POST", "/api/v1/projects", { key: KEY, name: "Naming" });
  const mira = (await sent(page, "POST", "/api/v1/agents", {
    host: "gh",
    login: "acme-mira",
    handle: "mira",
    name: "Mira Fern",
  })) as { readonly person: { readonly id: string } };
  const { items } = (await sent(page, "GET", "/api/v1/people")) as {
    readonly items: readonly { readonly id: string; readonly login: string }[];
  };
  const bob = items.find((person) => person.login === "bob")?.id;
  for (const personId of [mira.person.id, bob]) {
    await sent(page, "POST", `/api/v1/projects/${KEY}/members`, { personId });
  }
  const task = (await sent(page, "POST", `/api/v1/projects/${KEY}/tasks`, {
    title: "Fix the parser",
  })) as { readonly number: number };
  at = `/projects/${KEY}/tasks/${task.number}`;
  await page.context().close();
}, 180_000);

const words = (page: Page) => page.locator('form[aria-label="Write a comment"] textarea');
const list = (page: Page) => page.getByRole("listbox", { name: "Who to name" });

async function writing(): Promise<Page> {
  const page = await signedIn(BROWSER_ADMIN);
  await page.goto(`${console_.origin}${at}`);
  await words(page).click();
  return page;
}

describe("the members offered in a comment as an @ is typed", () => {
  it("are chosen by the keys, written so that the comment names them, and marked in it with the way to an agent account", async () => {
    const page = await writing();
    await page.keyboard.type("Ask @");
    await list(page).waitFor();
    // Whoever may work in the project but the reader, whom their own words tell nothing.
    const offered = await list(page).getByRole("option").allTextContents();
    expect(offered).toHaveLength(2);
    expect(offered.join()).toContain("Mira Fern");
    expect(offered.join()).not.toContain("Alice");
    // The words keep the focus, and say which of the list the keys are on.
    const active = async () => {
      const id = await words(page).getAttribute("aria-activedescendant");
      return await page.locator(`[id="${id}"]`).textContent();
    };
    expect(await active()).toBe(offered[0]);
    await page.keyboard.press("ArrowDown");
    expect(await active()).toBe(offered[1]);
    await page.keyboard.press("ArrowDown");
    expect(await active()).toBe(offered[0]);

    await page.keyboard.type("fer");
    expect(await list(page).getByRole("option").allTextContents()).toHaveLength(1);
    await page.keyboard.press("Enter");
    await expect.poll(() => words(page).inputValue()).toBe("Ask @mira ");
    expect(await list(page).count()).toBe(0);
    await page.keyboard.type("and @bo");
    await list(page).waitFor();
    await page.keyboard.press("Tab");
    await expect.poll(() => words(page).inputValue()).toBe("Ask @mira and @bob ");
    // With the list closed, Enter is a new line as it was.
    await page.keyboard.press("Enter");
    await page.keyboard.type("Thanks.");
    expect(await words(page).inputValue()).toBe("Ask @mira and @bob \nThanks.");
    await page.getByRole("button", { name: "Comment", exact: true }).click();

    const said = page.locator(".sc-comment", { hasText: "Thanks." });
    await said.waitFor();
    const link = said.getByRole("link", { name: "@mira" });
    expect(await link.getAttribute("href")).toBe("/agents/mira");
    expect(await link.getAttribute("title")).toBe("Mira Fern");
    expect(await said.locator("strong", { hasText: "@bob" }).count()).toBe(1);
    await page.context().close();
  });

  it("are chosen by a press, in the middle of what is written, and let go by Escape, by a space and by whoever moves away", async () => {
    const page = await writing();
    await page.keyboard.type("Look here, please");
    for (let step = 0; step < ", please".length; step += 1) {
      await page.keyboard.press("ArrowLeft");
    }
    await page.keyboard.type(" @mi");
    await list(page).getByRole("option", { name: "Mira Fern" }).click();
    await expect.poll(() => words(page).inputValue()).toBe("Look here @mira, please");
    // The caret stands after the name, and the words keep the focus.
    await page.keyboard.type(" now");
    expect(await words(page).inputValue()).toBe("Look here @mira now, please");

    await words(page).fill("");
    await page.keyboard.type("@mi");
    await list(page).waitFor();
    await page.keyboard.press("Escape");
    expect(await list(page).count()).toBe(0);
    // Let go, it stays so for that name, and opens on the next.
    await page.keyboard.type("r");
    expect(await list(page).count()).toBe(0);
    await page.keyboard.press("Enter");
    expect(await words(page).inputValue()).toBe("@mir\n");
    await page.keyboard.type("@");
    await list(page).waitFor();
    await page.keyboard.type(" ");
    expect(await list(page).count()).toBe(0);
    // An address is no call, nor is a name nobody has.
    await page.keyboard.type("me@bo @zzz");
    expect(await list(page).count()).toBe(0);
    await page.keyboard.press("Backspace");
    await words(page).fill("@bo");
    await list(page).waitFor();
    await words(page).blur();
    await expect.poll(() => list(page).count()).toBe(0);
    await page.context().close();
  });

  it("leave the caret after a name that was typed whole before it was chosen", async () => {
    const page = await writing();
    await page.keyboard.type("Look here, please");
    for (let step = 0; step < ", please".length; step += 1) {
      await page.keyboard.press("ArrowLeft");
    }
    await page.keyboard.type(" @mira");
    await list(page).waitFor();
    await page.keyboard.press("Enter");
    await expect.poll(() => list(page).count()).toBe(0);
    await page.keyboard.type(" now");
    expect(await words(page).inputValue()).toBe("Look here @mira now, please");
    await page.context().close();
  });

  it("are offered again at the same place once other words stand there", async () => {
    const page = await writing();
    const chosen = async (typed: string, written: string) => {
      await page.keyboard.type(typed);
      await list(page).waitFor();
      await page.keyboard.press("Enter");
      await expect.poll(() => words(page).inputValue()).toBe(written);
      await expect.poll(() => list(page).count()).toBe(0);
    };
    // In the next comment, once the one before is sent.
    await chosen("@mi", "@mira ");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await expect.poll(() => words(page).inputValue()).toBe("");
    await words(page).click();
    await chosen("@", "@mira ");
    // Over everything that was written.
    await page.keyboard.press("Control+A");
    await chosen("@b", "@bob ");
    // The space after the name taken back, it is chosen still; its letters, and it is not.
    await page.keyboard.press("Backspace");
    expect(await words(page).inputValue()).toBe("@bob");
    expect(await list(page).count()).toBe(0);
    for (let letter = 0; letter < "bob".length; letter += 1) {
      await page.keyboard.press("Backspace");
    }
    await list(page).waitFor();
    // Let go of with nothing typed after it, and written over.
    await page.keyboard.press("Escape");
    await expect.poll(() => list(page).count()).toBe(0);
    await page.keyboard.press("Control+A");
    await page.keyboard.type("@m");
    await list(page).waitFor();
    await page.context().close();
  });

  it("stay while their list is pressed beside them, on its bar say, as a picker's do", async () => {
    const page = await writing();
    const pressed = async (offered: ReturnType<typeof list>) => {
      await offered.waitFor();
      // The list's own edge, which no option covers: a press there is the list's, as on its bar.
      await offered.click({ position: { x: 3, y: 3 } });
      expect(await offered.count()).toBe(1);
    };
    await page.keyboard.type("@");
    await pressed(list(page));
    await page.keyboard.type("mi");
    await expect.poll(() => list(page).getByRole("option").count()).toBe(1);

    await page.goto(`${console_.origin}/projects/${KEY}/tasks/new`);
    await page.getByRole("combobox", { name: "Add a worker" }).click();
    await pressed(page.getByRole("listbox", { name: "Add a worker" }));
    await page.context().close();
  });

  it("leave the keys of an input method composing a word to it", async () => {
    const page = await writing();
    const typing = await page.context().newCDPSession(page);
    await page.keyboard.type("@");
    await list(page).waitFor();
    // A syllable being composed: it finds as it stands, and its Enter ends it and chooses nobody.
    await typing.send("Input.imeSetComposition", {
      text: "mi",
      selectionStart: 2,
      selectionEnd: 2,
    });
    await expect.poll(() => list(page).getByRole("option").count()).toBe(1);
    await words(page).dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
    expect(await words(page).inputValue()).toBe("@mi");
    expect(await list(page).count()).toBe(1);
    await typing.send("Input.insertText", { text: "mi" });
    await page.keyboard.press("Enter");
    await expect.poll(() => words(page).inputValue()).toBe("@mira ");
    // Pressed while a word is composed, the name takes its place and nothing is written again.
    await words(page).fill("");
    await page.keyboard.type("@");
    await typing.send("Input.imeSetComposition", {
      text: "bo",
      selectionStart: 2,
      selectionEnd: 2,
    });
    await list(page).getByRole("option").first().click();
    await expect.poll(() => words(page).inputValue()).toBe("@bob ");
    await page.context().close();
  });
});
