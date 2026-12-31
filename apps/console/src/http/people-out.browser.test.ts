import process from "node:process";
import { ERASURE_WAIT_DAYS } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// Who was taken out, on the people's page (ADR-0406): the way back stands first, an erasure is
// asked for on their row and waits, one press calls it off, and one that waits begins at once only
// for what the member is called by typed. No question is the browser's own.

const { console_, signedIn } = browserOn(process.env);

describe("whoever was taken out", () => {
  it("is asked to be erased, called back from it, and erased at once only by what they are called typed", async () => {
    const theirs = await signedIn("bob");
    const { person } = (await sent(theirs, "GET", "/api/v1/me")) as {
      readonly person: { readonly id: string; readonly name: string };
    };
    await theirs.context().close();
    const page = await signedIn(BROWSER_ADMIN);
    await sent(page, "PATCH", `/api/v1/people/${person.id}`, { status: "deactivated" });
    const asked: string[] = [];
    page.on("dialog", (dialog) => {
      asked.push(dialog.message());
      void dialog.dismiss();
    });
    await page.goto(`${console_.origin}/people`);
    const out = page.getByRole("region", { name: "Deactivated" });
    const row = out.getByRole("listitem").filter({ hasText: person.name });
    const press = (name: string) => row.getByRole("button", { name, exact: true }).first();
    const question = row.getByRole("form", { name: "Erase", exact: true });
    const erase = async () => {
      await press("Erase").click();
      await question.getByRole("button", { name: "Erase", exact: true }).click();
      await row.getByText("Will be erased on").waitFor();
    };
    await out.getByText("Everything of theirs is kept.").waitFor();

    // Asked first, and left alone nothing happens.
    await press("Erase").click();
    await question.getByText(`Done in ${ERASURE_WAIT_DAYS} days.`).waitFor();
    await question.getByText("What goes").waitFor();
    await question.getByText("What stays").waitFor();
    await question.getByRole("button", { name: "Cancel", exact: true }).click();
    await question.waitFor({ state: "detached" });
    expect(await row.getByText("Will be erased on").count()).toBe(0);
    await erase();
    // Answered, the question is gone, and nothing asks for more in its place.
    expect(await row.getByRole("form").count()).toBe(0);
    // Asked for and not done: nothing says that they were erased, and the way back is there.
    expect(await page.getByText("shown under “Removed member”").count()).toBe(0);
    await press("Reactivate").waitFor();

    await press("Cancel erasure").click();
    await press("Erase").waitFor();
    expect(await row.getByText("Will be erased on").count()).toBe(0);

    // Let in again by their login, they wait no longer either, and the page says so.
    await erase();
    await page.getByRole("link", { name: "Add a person" }).click();
    const letIn = page.getByRole("form", { name: "Add a person" });
    await letIn.getByRole("textbox").fill("bob");
    await letIn.getByRole("button", { name: "Add", exact: true }).click();
    const said = page.getByText("The erasure of bob is canceled.");
    await said.waitFor();
    expect(await row.getByText("Will be erased on").count()).toBe(0);
    // Asked for again, it is not so any more: the page says no two things of one member.
    await erase();
    await said.waitFor({ state: "detached" });
    await press("Cancel erasure").click();
    await said.waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await said.waitFor({ state: "detached" });

    // Called off while what they are called by is asked for, they can be asked for again, and
    // that asks for no more than it does.
    await erase();
    await press("Erase now").click();
    const now = row.getByRole("form", { name: "Erase now" });
    await now.waitFor();
    await press("Cancel erasure").click();
    await erase();
    expect(await now.count()).toBe(0);
    await press("Erase now").click();
    const button = now.getByRole("button", { name: "Erase now" });
    await now.getByRole("textbox").fill("bo");
    expect(await button.isDisabled()).toBe(true);
    await now.getByRole("textbox").fill("bob");
    await button.click();
    await row.waitFor({ state: "detached" });
    await page.getByText("shown under “Removed member”").first().waitFor();
    expect(asked).toEqual([]);
    const left = (await sent(page, "GET", "/api/v1/people")) as {
      readonly items: readonly { readonly login: string }[];
    };
    expect(left.items.map(({ login }) => login)).not.toContain("bob");
    await page.context().close();
  });

  it("is asked of by keys as by hand: Escape is no answer, and the focus comes back to the row, or to the next", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    for (const [handle, name] of [
      ["june", "June"],
      ["kit", "Kit"],
    ]) {
      const { person } = (await sent(page, "POST", "/api/v1/agents", {
        host: "gh",
        login: `acme-${handle}`,
        handle,
        name,
      })) as {
        readonly person: { readonly id: string };
      };
      await sent(page, "PATCH", `/api/v1/people/${person.id}`, { status: "deactivated" });
    }
    await page.goto(`${console_.origin}/people`);
    const out = page.getByRole("region", { name: "Deactivated" });
    const rowOf = (name: string) => out.getByRole("listitem").filter({ hasText: name });
    const june = rowOf("June");
    /** Whether the focus is on the button of a row, waited for: what was asked is answered first. */
    const focused = (row: typeof june, name: string) =>
      row.locator("button:focus", { hasText: new RegExp(`^${name}$`) }).waitFor();
    const erase = june.getByRole("button", { name: "Erase", exact: true }).first();
    const question = june.getByRole("form", { name: "Erase", exact: true });
    const now = june.getByRole("form", { name: "Erase now" });
    await erase.waitFor();

    // From within the question, Escape and Cancel both leave it for the button that asked.
    for (const leave of [() => page.keyboard.press("Escape"), () => page.keyboard.press("Enter")]) {
      await erase.press("Enter");
      await question.getByRole("button", { name: "Cancel", exact: true }).focus();
      await leave();
      await question.waitFor({ state: "detached" });
      await focused(june, "Erase");
    }
    // Escape from the button itself closes it as well, and asks for nothing.
    await erase.press("Enter");
    await question.waitFor();
    await page.keyboard.press("Escape");
    await question.waitFor({ state: "detached" });
    await focused(june, "Erase");
    expect(await june.getByText("Will be erased on").count()).toBe(0);

    // Answered, the row's next way has it: the one that begins at once, for whoever may.
    await erase.press("Enter");
    await question.getByRole("button", { name: "Erase", exact: true }).press("Enter");
    await june.getByText("Will be erased on").waitFor();
    await focused(june, "Erase now");
    await page.keyboard.press("Enter");
    await now.getByRole("textbox").fill("june");
    await page.keyboard.press("Escape");
    await now.waitFor({ state: "detached" });
    await focused(june, "Erase now");
    // Called off, the first press is there again.
    await june.getByRole("button", { name: "Cancel erasure" }).press("Enter");
    await focused(june, "Erase");

    // The row goes with the member: the next one has the focus, and where none is left the page's
    // first control has it.
    const kit = rowOf("Kit");
    for (const [row, called] of [
      [june, "june"],
      [kit, "kit"],
    ] as const) {
      await page.keyboard.press("Enter");
      await row
        .getByRole("form", { name: "Erase", exact: true })
        .getByRole("button", { name: "Erase", exact: true })
        .press("Enter");
      await focused(row, "Erase now");
      await page.keyboard.press("Enter");
      await row.getByRole("textbox").fill(called);
      await page.keyboard.press("Enter");
      await row.waitFor({ state: "detached" });
      if (row === june) {
        await focused(kit, "Erase");
      }
    }
    await page.locator("main :is(button, a):focus").waitFor();
    await page.context().close();
  });

  it("forgets what was asked on a row that somebody else's act changed, and what was asked of whoever is let back", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const { person } = (await sent(page, "POST", "/api/v1/agents", {
      host: "gh",
      login: "acme-lou",
      handle: "lou",
      name: "Lou",
    })) as { readonly person: { readonly id: string } };
    const out = () => sent(page, "PATCH", `/api/v1/people/${person.id}`, { status: "deactivated" });
    await out();
    await page.goto(`${console_.origin}/people`);
    const lou = page
      .getByRole("region", { name: "Deactivated" })
      .getByRole("listitem")
      .filter({ hasText: "Lou" });
    const focused = (name: string) =>
      lou.locator("button:focus", { hasText: new RegExp(`^${name}$`) }).waitFor();
    const erase = lou.getByRole("button", { name: "Erase", exact: true }).first();
    const form = lou.getByRole("form");

    // Another administrator asks for it while it is asked here: the question goes, and with it
    // what it was about, so that it is not there again when they call it off.
    await erase.press("Enter");
    await form.getByRole("button", { name: "Cancel", exact: true }).focus();
    await sent(page, "POST", `/api/v1/people/${person.id}/erase`, {});
    await lou.getByText("Will be erased on").waitFor();
    await form.waitFor({ state: "detached" });
    await focused("Erase now");
    await sent(page, "DELETE", `/api/v1/people/${person.id}/erase`);
    await erase.waitFor();
    expect(await form.count()).toBe(0);

    // Let back with the question open, and out again later: nobody asks it of itself.
    await erase.press("Enter");
    await form.waitFor();
    await lou.getByRole("button", { name: "Reactivate" }).press("Enter");
    await lou.waitFor({ state: "detached" });
    await page.locator("main :is(button, a):focus").waitFor();
    await out();
    await erase.waitFor();
    expect(await form.count()).toBe(0);
    await page.context().close();
  });
});
