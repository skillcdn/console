import {
  agentPath,
  projectPath,
  REST_ROUTES,
  type RestAvatarParts,
  restAgentSchema,
  restAgentsSchema,
  restErrorSchema,
  restManagerSchema,
  restMeSchema,
  restPersonSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { people as peopleTable } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// An agent account that administers the workspace (ADR-0180): made an administrator as a person
// is, under an administrator's rules whole, a supervisor of the other agent accounts and never
// of itself; and the workspace keeps a person who administers, however many accounts do. Each
// relation between members has a case of its own (docs/agreement/code.md, "Relations between
// members"). On a database of its own.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let bob: string;
let dana: string;
let mira: string;
let aliceId: string;
let bobId: string;
let danaId: string;
let miraId: string;
let otisId: string;

const PARTS: RestAvatarParts = {
  set: 1,
  palette: 3,
  ground: 0,
  form: 1,
  material: 0,
  accent: 0,
  vein: 7,
};

const JSON_HEADERS = { "content-type": "application/json" };
/** The headers of a request from the console's own pages, as a signed-in member's browser sends one. */
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const get = (cookie: string, path: string) => h.request(path, { headers: { cookie } });
const send = (cookie: string, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...fromPages(cookie), ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const meOf = async (cookie: string) => {
  const { person } = restMeSchema.parse(await (await get(cookie, REST_ROUTES.me)).json());
  if (person === null) {
    throw new Error("the cookie carries nobody's session");
  }
  return person;
};
const patch = (cookie: string, id: string, body: unknown) =>
  send(cookie, "PATCH", `${REST_ROUTES.people}/${id}`, body);
const account = (fields: Record<string, unknown>) => ({
  host: "gh",
  avatarParts: PARTS,
  ...fields,
});
const agentsOf = async (cookie: string) =>
  restAgentsSchema.parse(await (await get(cookie, REST_ROUTES.agents)).json()).items;
const supervisedBy = async (cookie: string, id: string) =>
  (await agentsOf(cookie)).find((agent) => agent.person.id === id)?.supervised;

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice"],
    listed: ["alice", "bob", "dana"],
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  dana = await h.signIn("dana");
  aliceId = (await meOf(alice)).id;
  bobId = (await meOf(bob)).id;
  danaId = (await meOf(dana)).id;
  await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
  await h.project(alice, { key: "lab", name: "The lab", visibility: "private" });
  // Mira reports to Bob, Otis to Alice: neither is in the other's line.
  const made = await send(
    alice,
    "POST",
    REST_ROUTES.agents,
    account({ login: "carol", handle: "mira", name: "Mira", managerId: bobId }),
  );
  expect(made.status).toBe(201);
  miraId = restAgentSchema.parse(await made.json()).person.id;
  mira = await h.signIn("carol");
  const other = await send(
    alice,
    "POST",
    REST_ROUTES.agents,
    account({ login: "acme-otis", handle: "otis", name: "Otis" }),
  );
  expect(other.status).toBe(201);
  otisId = restAgentSchema.parse(await other.json()).person.id;
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("an agent account that administers (ADR-0180)", () => {
  it("is made an administrator by an administrator, as a person is, and by nobody else", async () => {
    // Not by itself, and not by its manager, who is no administrator.
    expect((await patch(mira, miraId, { role: "admin" })).status).toBe(403);
    expect((await patch(bob, miraId, { role: "admin" })).status).toBe(403);
    const made = await patch(alice, miraId, { role: "admin" });
    expect(made.status).toBe(200);
    expect(restPersonSchema.parse(await made.json())).toMatchObject({
      id: miraId,
      kind: "agent",
      role: "admin",
      managerId: bobId,
    });
    expect(await meOf(mira)).toMatchObject({ kind: "agent", role: "admin" });
  });

  it("is under an administrator's rules whole: it sees every project, configures the workspace and makes an account", async () => {
    // A private project it is listed in nowhere.
    expect((await get(mira, projectPath("lab"))).status).toBe(200);
    const narrowed = await send(mira, "PATCH", REST_ROUTES.workspace, {
      peopleVisibility: "shared_projects",
    });
    expect(narrowed.status).toBe(200);
    const restored = await send(mira, "PATCH", REST_ROUTES.workspace, {
      peopleVisibility: "everyone",
    });
    expect(restored.status).toBe(200);
    // What it says of a member, an administrator says: Dana reports to Bob now.
    const reporting = await patch(mira, danaId, { managerId: bobId });
    expect(restPersonSchema.parse(await reporting.json()).managerId).toBe(bobId);
    // It makes an agent account, which it answers for unless it names another.
    const made = await send(
      mira,
      "POST",
      REST_ROUTES.agents,
      account({ login: "acme-pax", handle: "pax", name: "Pax" }),
    );
    expect(made.status).toBe(201);
    expect(restAgentSchema.parse(await made.json()).person.managerId).toBe(miraId);
  });

  it("supervises another agent account out of its line, as any administrator does", async () => {
    // Otis reports to Alice: nothing of the line says Mira is above it.
    expect(await supervisedBy(mira, otisId)).toBe(true);
    const told = await send(mira, "POST", agentPath("otis", "signals"), {
      kind: "tell",
      text: "The release is on Thursday.",
    });
    expect(told.status).toBe(201);
    expect((await get(mira, agentPath("otis", "signals"))).status).toBe(200);
  });

  it("supervises an account in its line too, its report's", async () => {
    const pax = (await agentsOf(mira)).find((agent) => agent.person.handle === "pax");
    expect(pax).toMatchObject({ supervised: true });
    expect(pax?.manager?.id).toBe(miraId);
  });

  it("does not supervise itself: administering adds nothing over its own setup", async () => {
    expect(await supervisedBy(mira, miraId)).toBe(false);
    // What only a supervisor does, it does not do to itself, by its handle and from its own pages.
    for (const kind of ["tell", "stop", "restart", "reset", "wake"]) {
      const own = await send(mira, "POST", agentPath("mira", "signals"), {
        kind,
        ...(kind === "tell" ? { text: "To myself" } : {}),
      });
      expect(own.status, kind).toBe(403);
      expect(await errorOf(own), kind).toBe("auth.forbidden");
    }
    expect((await get(mira, agentPath("mira", "signals"))).status).toBe(403);
    expect((await send(mira, "POST", agentPath("mira", "invitation"))).status).toBe(403);
    // Its own record it reads as every account reads its own.
    expect((await get(mira, agentPath("mira"))).status).toBe(200);
  });

  it("does not name its own manager: who answers for it is another's to say", async () => {
    const managerOf = async (id: string) =>
      (await agentsOf(alice)).find((agent) => agent.person.id === id)?.manager?.id;
    // Otis is an account it supervises: named its manager, Otis would supervise it in Bob's
    // place, and lift a stop at its word.
    const own = await patch(mira, miraId, { managerId: otisId });
    expect(own.status).toBe(403);
    expect(await errorOf(own)).toBe("auth.forbidden");
    // Beside what it may say of itself the manager is refused still, and nothing is written.
    const among = await patch(mira, miraId, { title: "Keeps the console", managerId: aliceId });
    expect(among.status).toBe(403);
    expect(await managerOf(miraId)).toBe(bobId);
    expect((await meOf(mira)).title ?? null).toBeNull();
    expect(await supervisedBy(bob, miraId)).toBe(true);
    // Another administrator names it, and it names another account's, as any administrator does.
    expect((await patch(alice, miraId, { managerId: aliceId })).status).toBe(200);
    expect(await managerOf(miraId)).toBe(aliceId);
    expect((await patch(alice, miraId, { managerId: bobId })).status).toBe(200);
    expect((await patch(mira, otisId, { managerId: bobId })).status).toBe(200);
    expect(await managerOf(otisId)).toBe(bobId);
    expect((await patch(mira, otisId, { managerId: aliceId })).status).toBe(200);
    // A person who administers says whom they report to themselves, as before: nobody
    // supervises a person.
    expect((await patch(alice, aliceId, { managerId: bobId })).status).toBe(200);
    expect((await patch(alice, aliceId, { managerId: null })).status).toBe(200);
  });

  it("stays under its supervisors, whose stop it does not take away", async () => {
    // Its manager, and an administrator who is a person, supervise it as before.
    expect(await supervisedBy(bob, miraId)).toBe(true);
    expect(await supervisedBy(alice, miraId)).toBe(true);
    const stopped = await send(bob, "POST", agentPath("mira", "signals"), { kind: "stop" });
    expect(stopped.status).toBe(201);
    const own = await send(mira, "POST", agentPath("mira", "signals"), { kind: "restart" });
    expect(own.status).toBe(403);
    const started = await send(alice, "POST", agentPath("mira", "signals"), { kind: "restart" });
    expect(started.status).toBe(201);
  });

  it("is not among the administrators who stand in for its own manager", async () => {
    const ofMira = restManagerSchema.parse(await (await get(mira, REST_ROUTES.meManager)).json());
    expect(ofMira.manager?.id).toBe(bobId);
    expect(ofMira.administrators.map((person) => person.id)).toEqual([aliceId]);
    // Another account is told of it among them, as of any administrator.
    const ofBob = restManagerSchema.parse(await (await get(bob, REST_ROUTES.meManager)).json());
    expect(ofBob.administrators.map((person) => person.id).sort()).toEqual(
      [aliceId, miraId].sort(),
    );
  });
});

describe("the person who administers (ADR-0180)", () => {
  it("is kept: the last one is not unmade, taken out or made an agent account, whoever asks", async () => {
    // Alice is the one person who administers; Mira administers too, and changes nothing of it.
    for (const cookie of [alice, mira]) {
      const unmade = await patch(cookie, aliceId, { role: "member" });
      expect(unmade.status).toBe(409);
      expect(await errorOf(unmade)).toBe("person.last_admin");
      const out = await patch(cookie, aliceId, { status: "deactivated" });
      expect(out.status).toBe(409);
      expect(await errorOf(out)).toBe("person.last_admin");
      const converted = await send(
        cookie,
        "POST",
        REST_ROUTES.agents,
        account({ login: "alice", handle: "ally", name: "Ally", convert: true }),
      );
      expect(converted.status).toBe(409);
      expect(await errorOf(converted)).toBe("person.last_admin");
    }
    expect(await meOf(alice)).toMatchObject({ role: "admin", status: "active" });
    expect((await meOf(alice)).kind ?? "person").toBe("person");
  });

  it("lets an account that administers be unmade while a person administers", async () => {
    const unmade = await patch(alice, miraId, { role: "member" });
    expect(restPersonSchema.parse(await unmade.json())).toMatchObject({ role: "member" });
    expect((await get(mira, projectPath("lab"))).status).toBe(404);
    const again = await patch(alice, miraId, { role: "admin" });
    expect(restPersonSchema.parse(await again.json())).toMatchObject({ role: "admin" });
  });

  it("goes where another person administers, by an account's word as by a person's", async () => {
    expect((await patch(mira, danaId, { role: "admin" })).status).toBe(200);
    const unmade = await patch(mira, aliceId, { role: "member" });
    expect(restPersonSchema.parse(await unmade.json())).toMatchObject({ role: "member" });
    // Dana is the last now, and Alice is made one again.
    const last = await patch(mira, danaId, { role: "member" });
    expect(await errorOf(last)).toBe("person.last_admin");
    expect((await patch(dana, aliceId, { role: "admin" })).status).toBe(200);
  });

  it("keeps the role through a conversion: an administrator made an agent account administers still", async () => {
    const made = await send(
      alice,
      "POST",
      REST_ROUTES.agents,
      account({ login: "dana", handle: "dara", name: "Dara", convert: true }),
    );
    expect(made.status).toBe(201);
    expect(restAgentSchema.parse(await made.json()).person).toMatchObject({
      id: danaId,
      kind: "agent",
      role: "admin",
    });
    // The session it holds is the account's, and an administrator's still.
    expect(await meOf(dana)).toMatchObject({ kind: "agent", role: "admin" });
    expect((await get(dana, projectPath("lab"))).status).toBe(200);
  });

  it("leaves the last administrator of all in, where no person administers any more", async () => {
    // The organization takes its people out without asking the console: said here as it writes it.
    const handle = drizzleOf(testDatabase.database);
    await handle
      .update(peopleTable)
      .set({ status: "deactivated", deactivatedAt: new Date() })
      .where(eq(peopleTable.id, aliceId));
    try {
      // Two accounts administer: one of them is unmade, the last is not.
      const first = await patch(dana, miraId, { role: "member" });
      expect(restPersonSchema.parse(await first.json())).toMatchObject({ role: "member" });
      const last = await patch(dana, danaId, { role: "member" });
      expect(last.status).toBe(409);
      expect(await errorOf(last)).toBe("person.last_admin");
      const out = await patch(dana, danaId, { status: "deactivated" });
      expect(out.status).toBe(409);
      expect(await errorOf(out)).toBe("person.last_admin");
    } finally {
      await handle
        .update(peopleTable)
        .set({ status: "active", deactivatedAt: null })
        .where(eq(peopleTable.id, aliceId));
    }
  });
});
