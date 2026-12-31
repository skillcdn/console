import {
  agentPath,
  projectPath,
  REST_ROUTES,
  type RestAvatarParts,
  restAgentSchema,
  restAgentsSchema,
  restErrorSchema,
  restManagerSchema,
  restPersonSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { anybodyAdministers } from "./db/queries/administering.js";
import { grantAdministrator, revokeAdministrator } from "./db/queries/admins.js";
import { beginHosted, endHosted } from "./db/queries/hosting.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { agentSettings } from "./db/schema.js";
import { apiOf, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// An agent account that administers the workspace (ADR-0180): made an administrator as a person
// is, under an administrator's rules whole, a supervisor of the other agent accounts and never
// of itself; and the workspace keeps an administrator, whichever of the two it is. Each
// relation between members has a case of its own (docs/agreement/code.md, "Relations between
// members"). On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "dana"],
});
const { get, send, readAs, sendAs, personOf } = apiOf(h);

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

const patch = (cookie: string, id: string, body: unknown) =>
  send(cookie, "PATCH", `${REST_ROUTES.people}/${id}`, body);
const account = (fields: Record<string, unknown>) => ({
  host: "gh",
  avatarParts: PARTS,
  ...fields,
});
const agentsOf = async (cookie: string) =>
  (await readAs(restAgentsSchema, cookie, REST_ROUTES.agents)).items;
const supervisedBy = async (cookie: string, id: string) =>
  (await agentsOf(cookie)).find((agent) => agent.person.id === id)?.supervised;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  dana = await h.signIn("dana");
  aliceId = (await personOf(alice)).id;
  bobId = (await personOf(bob)).id;
  danaId = (await personOf(dana)).id;
  await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
  await h.project(alice, { key: "lab", name: "The lab", visibility: "private" });
  // Mira reports to Bob, Otis to Alice: neither is in the other's line.
  miraId = (
    await sendAs(
      restAgentSchema,
      alice,
      "POST",
      REST_ROUTES.agents,
      account({ login: "carol", handle: "mira", name: "Mira", managerId: bobId }),
      201,
    )
  ).person.id;
  mira = await h.signIn("carol");
  otisId = (
    await sendAs(
      restAgentSchema,
      alice,
      "POST",
      REST_ROUTES.agents,
      account({ login: "acme-otis", handle: "otis", name: "Otis" }),
      201,
    )
  ).person.id;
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
    expect(await personOf(mira)).toMatchObject({ kind: "agent", role: "admin" });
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
    expect(
      (
        await sendAs(
          restAgentSchema,
          mira,
          "POST",
          REST_ROUTES.agents,
          account({ login: "acme-pax", handle: "pax", name: "Pax" }),
          201,
        )
      ).person.managerId,
    ).toBe(miraId);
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
    expect((await personOf(mira)).title ?? null).toBeNull();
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
    const ofMira = await readAs(restManagerSchema, mira, REST_ROUTES.meManager);
    expect(ofMira.manager?.id).toBe(bobId);
    expect(ofMira.administrators.map((person) => person.id)).toEqual([aliceId]);
    // Another account is told of it among them, as of any administrator.
    const ofBob = await readAs(restManagerSchema, bob, REST_ROUTES.meManager);
    expect(ofBob.administrators.map((person) => person.id).sort()).toEqual(
      [aliceId, miraId].sort(),
    );
  });
});

describe("the last administrator (ADR-0180)", () => {
  /** What takes an administrator away: their role, and their being in. */
  const TAKES = [{ role: "member" }, { status: "deactivated" }] as const;
  const kept = async (cookie: string, id: string) => {
    for (const change of TAKES) {
      const refused = await patch(cookie, id, change);
      expect(refused.status, JSON.stringify(change)).toBe(409);
      expect(await errorOf(refused)).toBe("person.last_admin");
    }
  };

  it("may be a person, whom their own word does not take away", async () => {
    const unmade = await patch(alice, miraId, { role: "member" });
    expect(restPersonSchema.parse(await unmade.json())).toMatchObject({ role: "member" });
    expect((await get(mira, projectPath("lab"))).status).toBe(404);
    await kept(alice, aliceId);
    expect(await personOf(alice)).toMatchObject({ role: "admin", status: "active" });
    expect((await patch(alice, miraId, { role: "admin" })).status).toBe(200);
  });

  it("may be an agent account: the only person who administers gives the role up, or is taken out by its word", async () => {
    for (const [cookie, change, back] of [
      [alice, { role: "member" }, { role: "admin" }],
      [mira, { role: "member" }, { role: "admin" }],
      [mira, { status: "deactivated" }, { status: "active" }],
    ] as const) {
      expect((await patch(cookie, aliceId, change)).status, JSON.stringify(change)).toBe(200);
      await kept(mira, miraId);
      expect(await personOf(mira)).toMatchObject({
        kind: "agent",
        role: "admin",
        status: "active",
      });
      // Alone, it does what an administrator does, making another among it.
      expect((await patch(mira, aliceId, back)).status).toBe(200);
    }
    alice = await h.signIn("alice");
    expect(await personOf(alice)).toMatchObject({ role: "admin", status: "active" });
  });

  it("is one of the two who go at once, a person and an agent account", async () => {
    for (const [change, back] of [
      [{ role: "member" }, { role: "admin" }],
      [{ status: "deactivated" }, { status: "active" }],
    ] as const) {
      const [person, agent] = await Promise.all([
        patch(alice, aliceId, change),
        patch(mira, miraId, change),
      ]);
      expect([person.status, agent.status].sort(), JSON.stringify(change)).toEqual([200, 409]);
      expect(await errorOf(person.status === 409 ? person : agent)).toBe("person.last_admin");
      const [left, gone] = person.status === 409 ? [alice, miraId] : [mira, aliceId];
      expect((await patch(left, gone, back)).status).toBe(200);
      alice = await h.signIn("alice");
      mira = await h.signIn("carol");
    }
  });

  it("is whoever has signed in: one who is only named an administrator is no other, and the refusal says who", async () => {
    const operator = {
      workspaceId: (await ensureWorkspace(h.database, { name: "Acme", now: new Date() })).id,
      host: "gh",
      login: "acme-ivy",
      now: new Date(),
    } as const;
    // Otis is an agent account nobody has signed in as; the operator listed another login.
    expect((await patch(alice, otisId, { role: "admin" })).status).toBe(200);
    expect(await grantAdministrator(h.testDatabase.database, operator)).toBe("listed");
    expect((await patch(alice, miraId, { role: "member" })).status).toBe(200);
    for (const change of TAKES) {
      const refused = await patch(alice, aliceId, change);
      expect(refused.status, JSON.stringify(change)).toBe(409);
      expect(restErrorSchema.parse(await refused.json()).error).toEqual({
        code: "person.last_admin",
        message:
          "the board would be left without an administrator who has signed in: acme-ivy, otis never did",
        waiting: ["acme-ivy", "otis"],
      });
    }
    // It is no loss itself: its role is taken back, and so is the operator's grant.
    expect((await patch(alice, otisId, { role: "member" })).status).toBe(200);
    expect((await patch(alice, otisId, { role: "admin" })).status).toBe(200);
    expect(await revokeAdministrator(h.testDatabase.database, operator)).toBe("unlisted");

    expect((await patch(alice, otisId, { role: "member" })).status).toBe(200);
    expect((await patch(alice, miraId, { role: "admin" })).status).toBe(200);
  });

  it("is an account the console runs, from its first run on, at rest as much as at work", async () => {
    const { database } = h.testDatabase;
    const workspaceId = (await ensureWorkspace(database, { name: "Acme", now: new Date() })).id;
    const operator = { workspaceId, host: "gh", now: new Date() } as const;
    const alone = async () => {
      expect((await patch(alice, aliceId, { role: "member" })).status).toBe(200);
      expect(await anybodyAdministers(database, workspaceId)).toBe(true);
      expect(await revokeAdministrator(database, { ...operator, login: "acme-otis" })).toBe("last");
      const back = await grantAdministrator(database, { ...operator, login: "Alice" });
      expect(back).toBe("granted");
    };
    expect((await patch(alice, miraId, { role: "member" })).status).toBe(200);
    expect((await patch(alice, otisId, { role: "admin" })).status).toBe(200);
    expect((await patch(alice, aliceId, { role: "member" })).status).toBe(409);

    // It signs in nowhere itself: a session is made for each run of it, and goes with the run.
    const settings = { runs: "hosted", driver: "codex-cloud" } as const;
    await drizzleOf(database)
      .insert(agentSettings)
      .values({ personId: otisId, settings })
      .onConflictDoUpdate({ target: agentSettings.personId, set: { settings } });
    const run = { personId: otisId, instance: miraId, now: new Date() };
    const begun = await beginHosted(database, {
      ...run,
      tokenHash: "of-its-run",
      expiresAt: new Date(Date.now() + 60_000),
    });
    await alone();
    await endHosted(database, { ...run, sessionId: begun?.sessionId ?? "", rests: true });
    await alone();

    // Of the two who would go at once, one stays, though the other is at rest.
    for (let round = 0; round < 3; round += 1) {
      const [left, taken] = await Promise.all([
        patch(alice, aliceId, { role: "member" }),
        revokeAdministrator(database, { ...operator, login: "acme-otis" }),
      ]);
      expect([
        [200, "last"],
        [409, "revoked"],
      ]).toContainEqual([left.status, taken]);
      expect(await anybodyAdministers(database, workspaceId)).toBe(true);
      for (const login of ["Alice", "acme-otis"]) {
        await grantAdministrator(database, { ...operator, login });
      }
    }
    expect((await patch(alice, otisId, { role: "member" })).status).toBe(200);
    expect((await patch(alice, miraId, { role: "admin" })).status).toBe(200);
  });

  it("is supervised by its manager, a member, and has another named by an administrator it makes", async () => {
    expect((await patch(alice, aliceId, { role: "member" })).status).toBe(200);
    // Bob administers nothing, and is above it in the line: its stop is his to set and to lift.
    expect(await supervisedBy(bob, miraId)).toBe(true);
    for (const kind of ["stop", "restart"]) {
      const said = await send(bob, "POST", agentPath("mira", "signals"), { kind });
      expect(said.status, kind).toBe(201);
    }
    // With him gone nobody stands above it, and nobody but itself administers.
    expect((await patch(mira, bobId, { status: "deactivated" })).status).toBe(200);
    const alone = await readAs(restManagerSchema, mira, REST_ROUTES.meManager);
    expect(alone.manager).toMatchObject({ id: bobId, status: "deactivated" });
    expect(alone.administrators).toEqual([]);
    const own = await patch(mira, miraId, { managerId: danaId });
    expect(own.status).toBe(403);
    // It is told the way: a member made an administrator names its manager, and may be a
    // member again after.
    expect(restErrorSchema.parse(await own.json()).error).toMatchObject({
      code: "auth.forbidden",
      message: expect.stringContaining("Where there is none, a member is made one first."),
    });
    expect((await patch(mira, danaId, { role: "admin" })).status).toBe(200);
    expect((await patch(dana, miraId, { managerId: danaId })).status).toBe(200);
    expect((await patch(mira, danaId, { role: "member" })).status).toBe(200);
    expect(await supervisedBy(dana, miraId)).toBe(true);
    // As it was.
    expect((await patch(mira, bobId, { status: "active" })).status).toBe(200);
    expect((await patch(mira, aliceId, { role: "admin" })).status).toBe(200);
    bob = await h.signIn("bob");
    expect((await patch(alice, miraId, { managerId: bobId })).status).toBe(200);
  });

  it("keeps the role through a conversion: made an agent account, it administers still", async () => {
    expect((await patch(alice, miraId, { role: "member" })).status).toBe(200);
    expect(
      (
        await sendAs(
          restAgentSchema,
          alice,
          "POST",
          REST_ROUTES.agents,
          account({
            login: "alice",
            handle: "ally",
            name: "Ally",
            managerId: danaId,
            convert: true,
          }),
          201,
        )
      ).person,
    ).toMatchObject({ id: aliceId, kind: "agent", role: "admin" });
    // The session it holds is the account's, and an administrator's still.
    expect(await personOf(alice)).toMatchObject({ kind: "agent", role: "admin" });
    expect((await get(alice, projectPath("lab"))).status).toBe(200);
    await kept(alice, aliceId);
  });
});
