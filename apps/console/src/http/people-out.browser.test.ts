import process from "node:process";
import { ERASURE_WAIT_DAYS } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import { browserOn, sent } from "../testing/browser.js";
import { BROWSER_ADMIN } from "../testing/browser-console.js";

// Who was taken out, on the people's page (ADR-0406): the way back stands first, an erasure is
// asked for and waits, one press calls it off, and one that waits begins at once only for what
// the member is called by typed.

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
      void dialog.accept();
    });
    await page.goto(`${console_.origin}/people`);
    const out = page.getByRole("region", { name: "Deactivated" });
    const row = out.getByRole("listitem").filter({ hasText: person.name });
    const press = (name: string) => row.getByRole("button", { name, exact: true });
    await out.getByText("Everything of theirs is kept.").waitFor();

    await press("Erase").click();
    await row.getByText("Will be erased on").waitFor();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`erased in ${ERASURE_WAIT_DAYS} days`);
    // Asked for and not done: nothing says that they were erased, and the way back is there.
    expect(await page.getByText("shown under “Removed member”").count()).toBe(0);
    await press("Reactivate").waitFor();

    await press("Cancel erasure").click();
    await press("Erase").waitFor();
    expect(await row.getByText("Will be erased on").count()).toBe(0);

    // Let in again by their login, they wait no longer either, and the page says so.
    await press("Erase").click();
    await row.getByText("Will be erased on").waitFor();
    await page.getByRole("link", { name: "Add a person" }).click();
    const letIn = page.getByRole("form", { name: "Add a person" });
    await letIn.getByRole("textbox").fill("bob");
    await letIn.getByRole("button", { name: "Add", exact: true }).click();
    const said = page.getByText("The erasure of bob is canceled.");
    await said.waitFor();
    expect(await row.getByText("Will be erased on").count()).toBe(0);
    // Asked for again, it is not so any more: the page says no two things of one member.
    await press("Erase").click();
    await row.getByText("Will be erased on").waitFor();
    await said.waitFor({ state: "detached" });
    await press("Cancel erasure").click();
    await said.waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await said.waitFor({ state: "detached" });

    // Called off while what they are called by is asked for, they can be asked for again, and
    // that asks for no more than it does.
    await press("Erase").click();
    await press("Erase now").click();
    const now = row.getByRole("form", { name: "Erase now" });
    await now.waitFor();
    await press("Cancel erasure").click();
    await press("Erase").click();
    await row.getByText("Will be erased on").waitFor();
    expect(await now.count()).toBe(0);
    await press("Erase now").click();
    const button = now.getByRole("button", { name: "Erase now" });
    await now.getByRole("textbox").fill("bo");
    expect(await button.isDisabled()).toBe(true);
    await now.getByRole("textbox").fill("bob");
    await button.click();
    await row.waitFor({ state: "detached" });
    await page.getByText("shown under “Removed member”").first().waitFor();
    // Typed is asked: no question of the browser's comes on top.
    expect(asked).toHaveLength(5);
    const left = (await sent(page, "GET", "/api/v1/people")) as {
      readonly items: readonly { readonly login: string }[];
    };
    expect(left.items.map(({ login }) => login)).not.toContain("bob");
    await page.context().close();
  });
});
