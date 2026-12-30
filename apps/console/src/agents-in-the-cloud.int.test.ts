import {
  agentPath,
  noLoginOf,
  ONBOARDING_KEY,
  REST_ROUTES,
  restAgentSchema,
  restAgentSettingsSchema,
  restEventsSchema,
  restPeopleSchema,
  restSignalsSchema,
} from "@skillcdn/console/api";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { sayRole } from "./db/queries/hosting.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { listings } from "./db/schema.js";
import { apiOf, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// An agent account made for its product's cloud (ADR-0393): with where it runs said as it is
// made, and with no login, since nothing of it signs in anywhere; and given one later, once, by
// an administrator, for a machine of its own. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
});
const { get, send, readAs, sendAs, personOf } = apiOf(h);

let alice: string;
let bob: string;
let workspaceId: string;

const role = (up: boolean) =>
  sayRole(h.database, {
    workspaceId,
    instance: "0190a000-0000-7000-8000-00000000a001",
    version: "0.9.0",
    now: new Date(),
    until: new Date(Date.now() + (up ? 3_600_000 : -1)),
  });
const CLOUD = { runs: "hosted", driver: "codex-cloud" };
const make = (fields: Record<string, unknown>, as = alice) =>
  send(as, "POST", REST_ROUTES.agents, {
    name: "Mira",
    handle: "mira",
    settings: CLOUD,
    ...fields,
  });
const refused = async (answer: Promise<Response>) => {
  const response = await answer;
  return [response.status, await errorOf(response)];
};
const agentOf = (handle: string) => readAs(restAgentSchema, alice, agentPath(handle));
const listedAs = (login: string) =>
  drizzleOf(h.database)
    .select({ personId: listings.personId })
    .from(listings)
    .where(and(eq(listings.workspaceId, workspaceId), eq(listings.login, login)));

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  workspaceId = (await ensureWorkspace(h.database, { name: "Acme", now: new Date() })).id;
});

describe("an agent account made for its product's cloud", () => {
  it("is refused where the console runs none itself, and nothing is made", async () => {
    expect(await refused(make({}))).toEqual([409, "agent.no_hosting"]);
    expect((await get(alice, agentPath("mira"))).status).toBe(404);
    await role(true);
    expect(await refused(make({}, bob))).toEqual([403, "auth.forbidden"]);
  });

  it("needs a login only where it is to work on a machine, and takes a provider and a login together", async () => {
    for (const wrong of [
      { settings: undefined },
      { settings: { runs: "machine" } },
      { settings: { driver: "codex-cloud" } },
      { host: "gh" },
      { login: "acme-mira" },
      { host: "gh", login: noLoginOf("mira") },
      { settings: { ...CLOUD, conversation: "daily" } },
    ]) {
      const [status] = await refused(make(wrong));
      expect(status, JSON.stringify(wrong)).toBe(400);
    }
    expect((await get(alice, agentPath("mira"))).status).toBe(404);
  });

  it("is a member with no login, which waits for no sign-in and is listed for none", async () => {
    const made = restAgentSchema.parse(await (await make({ title: "Release engineer" })).json());
    expect(made.person).toMatchObject({ login: "@mira", kind: "agent", handle: "mira" });
    expect(made.person).not.toHaveProperty("invited");
    expect(made).not.toHaveProperty("firstSignIn");
    expect(made.place).toMatchObject({ works: "cloud", runner: "console" });
    // Where it runs stands from the start, as said once.
    expect(
      await readAs(restAgentSettingsSchema, alice, agentPath("mira", "settings")),
    ).toMatchObject({ settings: CLOUD, revision: 1, moved: true });
    expect(await listedAs("@mira")).toEqual([]);
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    expect(people.items.filter((one) => one.login === "@mira")).toHaveLength(1);
    expect(people.listed.map((one) => one.login)).not.toContain("@mira");
    // Its first message speaks of no browser, which it has none of there.
    const { items } = await readAs(restSignalsSchema, alice, agentPath("mira", "signals"));
    const first = items.find((one) => JSON.stringify(one).includes(ONBOARDING_KEY));
    expect(first?.text).toContain("You work in your product's cloud");
    expect(first?.text).not.toContain("runner.json");
  });

  it("stays unlisted when it is taken out and let in again", async () => {
    const { id } = (await agentOf("mira")).person;
    for (const status of ["deactivated", "active"]) {
      const changed = await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { status });
      expect(changed.status, status).toBe(200);
    }
    expect(await listedAs("@mira")).toEqual([]);
  });

  it("is invited onto no machine before it has a login", async () => {
    expect(await refused(send(alice, "POST", agentPath("mira", "invitation")))).toEqual([
      409,
      "agent.no_login",
    ]);
  });

  it("is given a login once, by an administrator, that is nobody else's", async () => {
    const give = (login: string, as = alice, host = "gh") =>
      send(as, "PATCH", agentPath("mira"), { host, login });
    // Bob manages it, keeps its persona, and does not say who may sign in as it.
    const bobId = (await personOf(bob)).id;
    const { id } = (await agentOf("mira")).person;
    const managed = await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { managerId: bobId });
    expect(managed.status).toBe(200);
    expect((await send(bob, "PATCH", agentPath("mira"), { title: "Releases" })).status).toBe(200);
    expect(await refused(give("acme-mira", bob))).toEqual([403, "auth.forbidden"]);
    expect(await refused(give("mira@acme.example", alice, "google"))).toEqual([
      400,
      "agent.unknown_host",
    ]);
    expect(await refused(give("Bob"))).toEqual([409, "agent.login_taken"]);
    expect((await agentOf("mira")).person.login).toBe("@mira");

    const given = await sendAs(restAgentSchema, alice, "PATCH", agentPath("mira"), {
      host: "gh",
      login: "acme-mira",
    });
    // From here on it is as one made with that login: let in, and waiting for its first sign-in.
    expect(given.person).toMatchObject({ login: "acme-mira", invited: true, handle: "mira" });
    expect(given.firstSignIn).toBe("login");
    expect(await listedAs("acme-mira")).toEqual([{ personId: id }]);
    expect((await personOf(await h.signIn("acme-mira"))).id).toBe(id);
    expect(await refused(give("mira-other"))).toEqual([409, "agent.has_login"]);
    const events = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?latest=true`);
    expect(
      events.items.find((one) => one.kind === "person.updated" && one.data.handle === "mira"),
    ).toBeDefined();
    expect((await send(alice, "POST", agentPath("mira", "invitation"))).status).toBe(201);
  });

  it("is made with a login all the same where one is said", async () => {
    const answer = await make({ handle: "noor", name: "Noor", host: "gh", login: "noor-bot" });
    const made = restAgentSchema.parse(await answer.json());
    expect(made.person).toMatchObject({ login: "noor-bot", invited: true });
    expect(made.place?.works).toBe("cloud");
    expect(await listedAs("noor-bot")).toEqual([{ personId: made.person.id }]);
  });
});
