import { randomUUID } from "node:crypto";
import {
  agentPath,
  REST_ROUTES,
  type RestAgentPlace,
  restAgentSchema,
  restAgentSettingsSchema,
  restAgentsSchema,
  restHostingSchema,
  restRunnerHeartbeatSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { endRole, sayRole } from "./db/queries/hosting.js";
import { people, runnerRole } from "./db/schema.js";
import { type As, apiOf, bearer, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// Where an agent account works, and whether what runs accounts at the console is there and since
// when (ADR-0391): answered to whoever reads the account's runner and to administrators.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
});
const { readAs, sendAs, makeAgent, commandOf } = apiOf(h);
const SETTINGS = agentPath("mira", "settings");

let alice: string;
let bob: string;
let command: string;
let workspaceId: string;

const beat = async (driver: string, machine = { name: "box", os: "Linux", user: "mira" }) =>
  await sendAs(restRunnerHeartbeatSchema, bearer(command), "PUT", agentPath("me", "runner"), {
    state: "running",
    reason: "started",
    delivered: 0,
    session: null,
    machine,
    runner: "0.9.0",
    product: { driver, name: "Its product", version: null, tried: true },
    offers: { models: [], efforts: [], steer: false, images: false, resume: true },
    running: { model: null, effort: null },
    sources: [],
    usage: [],
    reasonAt: new Date().toISOString(),
    signIn: null,
  });
const settings = async (said: Record<string, unknown>) =>
  await sendAs(restAgentSettingsSchema, alice, "PATCH", SETTINGS, { settings: said });
/** The account's place, the same in the list and read by itself. */
const placeFor = async (as: As): Promise<RestAgentPlace | undefined> => {
  const one = await readAs(restAgentSchema, as, agentPath("mira"));
  const { items } = await readAs(restAgentsSchema, as, REST_ROUTES.agents);
  expect(items.find((item) => item.person.handle === "mira")?.place).toEqual(one.place);
  return one.place;
};

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  const mira = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
  command = await commandOf(await h.signIn("carol"));
  const [row] = await drizzleOf(h.database).select().from(people).where(eq(people.id, mira));
  workspaceId = row?.workspaceId ?? "";
});

const roleAt = (now: Date, instance = randomUUID(), holds = 60_000) =>
  sayRole(h.database, {
    workspaceId,
    instance,
    version: "0.9.0",
    now,
    until: new Date(now.getTime() + holds),
  });

describe("where an agent account works", () => {
  it("is what its runner last said it runs, and nothing while nobody said", async () => {
    expect(await placeFor(alice)).toBeUndefined();
    await beat("claude");
    expect(await placeFor(alice)).toEqual({ works: "machine", runner: "machine", session: null });
    // A runner on a machine whose product works in its cloud, and the way to its conversation
    // there only where the settings tell one.
    await beat("claude-cloud");
    expect(await placeFor(alice)).toEqual({ works: "cloud", runner: "machine", session: null });
    await settings({ cloud: { session: "cse_1" } });
    expect((await placeFor(alice))?.session).toBeNull();
    await settings({ cloud: { session: "https://claude.ai/code/session_1?tab=one" } });
    expect((await placeFor(alice))?.session).toBe("https://claude.ai/code/session_1");
  });

  it("is by its settings where it runs at the console, before a runner of it was heard there", async () => {
    await roleAt(new Date());
    await settings({ runs: "hosted", driver: "codex-cloud" });
    const here = { works: "cloud", runner: "console", session: null };
    expect(await placeFor(alice)).toEqual(here);
    await beat("codex-cloud", { name: "console", os: "hosted", user: "runner" });
    expect(await placeFor(alice)).toEqual(here);
    // Moved off, what the console's runner last said it ran is no word of where it works now.
    await settings({ runs: "machine", driver: "codex" });
    expect(await placeFor(alice)).toEqual({ works: "machine", runner: "machine", session: null });
  });

  it("is answered to its supervisors and to itself, and to no other member", async () => {
    expect(await placeFor(bearer(command))).toBeDefined();
    expect(await placeFor(bob)).toBeUndefined();
  });
});

describe("whether what runs accounts at the console is there", () => {
  const hosting = () => readAs(restHostingSchema, alice, REST_ROUTES.workspaceHosting);
  const minutes = (count: number) => new Date(Date.now() + count * 60_000);

  it("is said with since when, which goes on while its word holds and begins anew past it", async () => {
    // No word of it stands: the first one is where it begins.
    await drizzleOf(h.database).delete(runnerRole);
    const began = minutes(-60);
    const instance = randomUUID();
    await roleAt(began, instance, 7_200_000);
    expect(await hosting()).toMatchObject({ up: true, since: began.toISOString() });
    await roleAt(minutes(-1), instance, 3_600_000);
    expect((await hosting()).since).toBe(began.toISOString());
    // Another process takes the word on before it ran out: there was no gap.
    await roleAt(new Date(), randomUUID(), 3_600_000);
    expect(await hosting()).toMatchObject({ up: true, since: began.toISOString() });
    // It said that it ended: nothing is there, and nothing says since when.
    const last = randomUUID();
    await roleAt(new Date(), last);
    await endRole(h.database, last, new Date(Date.now() - 1));
    expect(await hosting()).toMatchObject({ up: false, since: null });
    const again = new Date();
    await roleAt(again);
    expect(await hosting()).toMatchObject({ up: true, since: again.toISOString() });
  });
});
