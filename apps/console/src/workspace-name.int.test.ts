import {
  REST_ROUTES,
  restEventsSchema,
  restMeSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import {
  ensureWorkspace,
  type NameElsewhere,
  updateWorkspaceSettings,
  WorkspaceNamedMeanwhile,
} from "./db/queries/workspaces.js";
import { workspaces } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness } from "./testing/harness.js";

// What the workspace is called (ADR-0035): by the configuration, and by an administrator since,
// whose name stands until whoever runs the console says another. One console, on a database of
// its own; what a deployment of several does with it is `operator/operator.int.test.ts`'s.

const OPTIONS = {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
};
const h = boardOf(process.env.TEST_DATABASE_URL, OPTIONS);
const { send, readAs, tokenOf, idOf } = apiOf(h);

let alice: string;
let bob: string;

const rename = (as: string | Record<string, string>, from: string, to: string) =>
  send(as, "PATCH", REST_ROUTES.workspace, { name: { from, to } });
const nameNow = async (at = h): Promise<string> =>
  restMeSchema.parse(await (await at.request(REST_ROUTES.me)).json()).workspace.name;
/** What the workspace's feed says of its name. */
const said = async () =>
  (await readAs(restEventsSchema, bob, `${REST_ROUTES.events}?after=0`)).items
    .filter(
      (event) => event.kind === "workspace.updated" && event.data.fields?.includes("name") === true,
    )
    .map(({ actor, data, agent }) => ({ by: actor?.login, agent, fields: data.fields }));
/** A process that starts with this name configured, as each does. */
const starts = (name: string) =>
  ensureWorkspace(h.testDatabase.database, { name, now: new Date() });

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
});

describe("the name of the workspace", () => {
  it("is an administrator's to change, for everyone who reads it, and is on the feed", async () => {
    expect(await nameNow()).toBe("Acme");
    // Another process of the same console, which has found the workspace before.
    const beside = createHarness(h.testDatabase, OPTIONS);
    try {
      expect(await nameNow(beside as typeof h)).toBe("Acme");

      const changed = await rename(alice, "Acme", "  Acme Harbor ");
      expect(changed.status).toBe(200);
      expect(restWorkspaceSchema.parse(await changed.json()).name).toBe("Acme Harbor");
      expect(await nameNow()).toBe("Acme Harbor");
      expect(await nameNow(beside as typeof h)).toBe("Acme Harbor");
    } finally {
      await beside.close();
    }
    expect(await said()).toEqual([{ by: "Alice", agent: null, fields: ["name"] }]);

    // What it is called already is no change, and a member who administers nothing makes none.
    expect((await rename(alice, "Acme Harbor", "Acme Harbor")).status).toBe(200);
    const refused = await rename(bob, "Acme Harbor", "Bob's");
    expect([refused.status, await errorOf(refused)]).toEqual([403, "auth.forbidden"]);
    expect(await nameNow()).toBe("Acme Harbor");
    expect(await said()).toHaveLength(1);
  });

  it("is changed by an administrator's agent, who is named with it", async () => {
    const agent = bearer(await tokenOf(alice, "laptop"));
    expect((await rename(agent, "Acme Harbor", "Acme Quay")).status).toBe(200);
    expect((await said()).at(-1)).toEqual({ by: "Alice", agent: "laptop", fields: ["name"] });
  });

  it("is not lost where two change it at once: the second is told, and nothing of theirs is kept", async () => {
    const both = await Promise.all([
      rename(alice, "Acme Quay", "Acme North"),
      rename(alice, "Acme Quay", "Acme South"),
    ]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const won = both[0]?.status === 200 ? "Acme North" : "Acme South";
    expect(await nameNow()).toBe(won);

    const late = await send(alice, "PATCH", REST_ROUTES.workspace, {
      name: { from: "Acme Quay", to: "Acme West" },
      weekStart: "monday",
    });
    expect([late.status, await errorOf(late)]).toEqual([409, "workspace.changed_meanwhile"]);
    const stands = await readAs(restMeSchema, alice, REST_ROUTES.me);
    expect(stands.workspace).toMatchObject({ name: won, weekStart: "auto" });
    // Read again, it is changed.
    expect((await rename(alice, won, "Acme Quay")).status).toBe(200);
  });

  it("is one line with something in it a reader sees, and comes with the one it has", async () => {
    for (const name of [
      { from: "Acme Quay", to: " " },
      { from: "Acme Quay", to: "a".repeat(101) },
      { from: "Acme Quay", to: "Acme\nQuay" },
      { from: "Acme Quay", to: "Acme\u202e Quay" },
      { from: "Acme Quay", to: "\u3164\u2800" },
      { to: "Acme" },
      "Acme",
      null,
    ]) {
      const refused = await send(alice, "PATCH", REST_ROUTES.workspace, { name });
      const body = (await refused.json()) as { error: { code: string; message: string } };
      expect([refused.status, body.error.code], JSON.stringify(name)).toEqual([
        400,
        "request.invalid",
      ]);
      expect(body.error.message).toContain("name: { from, to }");
    }
    expect(await nameNow()).toBe("Acme Quay");
  });

  it("stands as the console starts again, until whoever runs it configures another", async () => {
    await starts("Acme");
    expect(await nameNow()).toBe("Acme Quay");
    // Another name in the configuration is an operator's change: it holds, from there on too.
    await starts("Globex");
    expect(await nameNow()).toBe("Globex");
    await starts("Globex");
    expect(await nameNow()).toBe("Globex");
    // An administrator names it after that too, and theirs stands as before.
    expect((await rename(alice, "Globex", "Globex Works")).status).toBe(200);
    await starts("Globex");
    expect(await nameNow()).toBe("Globex Works");
    // Named so and back again, it is the configuration's once more.
    expect((await rename(alice, "Globex Works", "Globex")).status).toBe(200);
    await starts("Initech");
    expect(await nameNow()).toBe("Initech");
  });
});

describe("the name of a workspace whose deployment keeps it elsewhere", () => {
  const database = () => h.testDatabase.database;
  /** The control database's side of it, as far as a name goes. */
  const kept = { name: "Initech", away: false };
  const elsewhere: NameElsewhere = {
    standing: async () => {
      if (kept.away) {
        throw new Error("the control database is away");
      }
      return kept.name;
    },
    change: async ({ from, to }) => {
      if (kept.name !== from) {
        return false;
      }
      kept.name = to;
      return true;
    },
  };
  /** What a process first does of a workspace whose row it read while it was called `name`. */
  const built = (name: string) =>
    ensureWorkspace(database(), { name, now: new Date(), rename: elsewhere.standing });
  const names = async (from: string, to: string, at = elsewhere) => {
    const { id: workspaceId } = await ensureWorkspace(database(), {
      name: "unused",
      now: new Date(),
      rename: false,
    });
    return updateWorkspaceSettings(database(), {
      workspaceId,
      actor: { id: await idOf(alice) },
      patch: {},
      name: { from, to },
      nameElsewhere: at,
      now: new Date(),
    });
  };

  it("is what it is there as it is written, and not what a process read before", async () => {
    await names("Initech", "Initech Harbor");
    expect(await nameNow()).toBe("Initech Harbor");
    // Built from the row of before an administrator changed it, and then from the one of now.
    await built("Initech");
    expect(await nameNow()).toBe("Initech Harbor");
    await built("Initech Harbor");
    expect(await nameNow()).toBe("Initech Harbor");
    // An operator's change comes with whatever is built next, an older row's too.
    kept.name = "Initech One";
    await built("Initech Harbor");
    await built("Initech");
    expect(await nameNow()).toBe("Initech One");
  });

  it("is the new one where something is built while an administrator changes it", async () => {
    let late: Promise<unknown> | undefined;
    // With something to write beside the name, so that nothing but the wait keeps the old one out.
    await drizzleOf(database()).update(workspaces).set({ configuredName: "Initech" });
    await names("Initech One", "Initech Two", {
      ...elsewhere,
      change: async (name) => {
        // It reads the name of before, and waits for the change to end before it writes.
        late = built("Initech");
        await new Promise((resolve) => setTimeout(resolve, 200));
        return elsewhere.change(name);
      },
    });
    await late;
    expect([kept.name, await nameNow()]).toEqual(["Initech Two", "Initech Two"]);
  });

  it("is left as it is while nobody answers there", async () => {
    kept.away = true;
    await built("Initech");
    kept.away = false;
    expect(await nameNow()).toBe("Initech Two");
  });

  it("is refused to one who read another once, and changed the next time", async () => {
    // The two are not the same, however that came to be: with the name a configuration gave
    // beside it still, which counts for nothing here.
    kept.name = "Initech Three";
    const board = drizzleOf(database());
    await board
      .update(workspaces)
      .set({ configuredName: "Initech Two" })
      .where(eq(workspaces.name, "Initech Two"));
    await expect(names("Initech Two", "Initech Four")).rejects.toThrow(WorkspaceNamedMeanwhile);
    expect(await nameNow()).toBe("Initech Three");
    await names("Initech Three", "Initech Four");
    expect([kept.name, await nameNow()]).toEqual(["Initech Four", "Initech Four"]);
    const [row] = await board
      .select({ configuredName: workspaces.configuredName })
      .from(workspaces);
    expect(row).toEqual({ configuredName: null });
  });
});
