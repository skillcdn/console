import { REST_ROUTES } from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../config/config.js";
import { apiOf, boardOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { ADMIN_USAGE, type AdminAnswer, runAdmin } from "./admin.js";

// What the operator reads of `admin list`, `admin grant` and `admin revoke` (ADR-0244), run as a
// deployment runs them, by its configuration alone. Who a grant makes what is held in
// admin-grants.int.test.ts. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  listed: ["alice", "bob", "carol"],
});
const { send, idOf } = apiOf(h);

/** The role, on a database by its address. */
const adminOn = (url: string, args: readonly string[]): Promise<AdminAnswer> =>
  runAdmin(
    loadConfig({ DATABASE_URL: url }, () => {
      throw new Error("no file is read");
    }),
    args,
  );
const admin = (...args: string[]) => adminOn(h.testDatabase.connectionString, args);
const said = (text: string) => ({ said: text, refused: false });
const refused = (text: string) => ({ said: text, refused: true });

beforeAll(async () => {
  await h.request(REST_ROUTES.me);
});

describe("the admin role", () => {
  it("says who administers the workspace, who will, and what a grant and a revocation came to", async () => {
    expect(await admin("list")).toEqual(
      said("nobody administers the workspace: make the first with admin grant <login>"),
    );
    // Somebody who has not signed in yet, and is an administrator from the first time on.
    expect(await admin("grant", "alice")).toEqual(
      said("alice is let in, and made an administrator at the first sign-in"),
    );
    expect(await admin("list")).toEqual(
      said(
        "no administrator has signed in yet\nmade administrators at their first sign-in:\n  alice (gh)",
      ),
    );
    const alice = await h.signIn("alice");
    const bob = await idOf(await h.signIn("bob"));
    expect(await admin("list")).toEqual(said("administrators:\n  Alice (gh, person)"));
    expect(await admin("grant", "alice")).toEqual(said("alice administers the workspace already"));
    // The last one stays, until there is another.
    expect(await admin("revoke", "alice")).toEqual(
      refused("alice is the last who administers the workspace: grant another first"),
    );
    expect(await admin("grant", "bob")).toEqual(said("bob administers the workspace now"));
    expect(await admin("revoke", "bob")).toEqual(said("bob is a member now"));
    expect(await admin("revoke", "bob")).toEqual(refused("bob administers nothing here"));
    expect(await admin("grant", "gina@acme.test")).toEqual(
      said("gina@acme.test is let in, and made an administrator at the first sign-in"),
    );
    // Who is only listed is no other administrator, and the refusal names them.
    expect(await admin("revoke", "alice")).toEqual(
      refused(
        "alice is the last who administers the workspace: grant another first, who then signs in (gina@acme.test never did, and does not count)",
      ),
    );
    expect(await admin("revoke", "gina@acme.test")).toEqual(
      said("the grant to gina@acme.test, who never signed in, is taken back"),
    );
    // One an administrator put out is an administrator's to take back in.
    const out = await send(alice, "PATCH", `${REST_ROUTES.people}/${bob}`, {
      status: "deactivated",
    });
    expect(out.status, await out.clone().text()).toBe(200);
    expect(await admin("grant", "bob")).toEqual(
      refused("bob is deactivated: an administrator takes them back in on the People page first"),
    );
  });

  it("asks for the words it knows, and for a database that is there and migrated", async () => {
    const nowhere = "postgres://nobody:nothing@127.0.0.1:1/nowhere";
    expect(await adminOn(nowhere, [])).toEqual({ usage: ADMIN_USAGE });
    expect(await adminOn(nowhere, ["grant", "not a login"])).toEqual({
      usage: "not a login is no login at the git host and no address at Google",
    });
    expect(await adminOn(nowhere, ["list"])).toEqual(
      refused(expect.stringContaining("run migrate first") as unknown as string),
    );
  });
});
