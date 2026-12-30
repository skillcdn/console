import { readFile } from "node:fs/promises";
import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  projectPath,
  REST_ROUTES,
  restAgentSignInsSchema,
  restClaimSchema,
  restConnectionSchema,
  restConnectRequestSchema,
  restEventsSchema,
  restManagerSchema,
  restPeopleSchema,
  restRunSchema,
  restSessionsSchema,
  restTaskSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { like, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { hashToken, newToken } from "./auth/secrets.js";
import { COMMAND_SESSION_PREFIX } from "./auth/sessions.js";
import { drizzleOf } from "./db/client.js";
import { approveConnectRequest } from "./db/queries/connect.js";
import { createSession } from "./db/queries/sessions.js";
import { sessions, workspaces } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The command signed in as the account itself (ADR-0084): a connection that asks to be the
// account, approved by the account with "this is me", yields a session of the command's, which
// is presented as a token is, held to what a token may ask, kept while it is used, and seen and
// ended by the account and by its supervisors. On a database of its own, with a clock the test
// moves.

const DAY = 86_400_000;

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  clock: { now: () => new Date(now) },
  sessionTtlMs: 30 * DAY,
});
const { get, send, readAs, sendAs, meOf, makeAgent } = apiOf(h);
const START = Date.parse("2026-11-10T09:00:00.000Z");

let now = START;
let alice: string;
let bob: string;
let mira: string;
let aliceId: string;
let bobId: string;
let miraId: string;

/** A connection begun by a command, approved by whoever the cookie signs in, and claimed: what the command then holds. */
async function signInCommand(cookie: string, name: string) {
  const connection = await sendAs(
    restConnectionSchema,
    {},
    "POST",
    REST_ROUTES.connect,
    { agent: name, as: "self" },
    201,
  );
  const approved = await send(cookie, "POST", connectPath(connection.code, "approve"));
  expect(approved.status).toBe(200);
  const claim = await sendAs(
    restClaimSchema,
    {},
    "POST",
    CLAIM_PATH,
    { secret: connection.secret },
    200,
  );
  if (claim.status !== "signed_in") {
    throw new Error(`the claim answered ${claim.status}`);
  }
  return claim;
}

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  aliceId = (await meOf({ cookie: alice })).person?.id ?? "";
  bobId = (await meOf({ cookie: bob })).person?.id ?? "";
  await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
  miraId = await makeAgent(alice, {
    login: "carol",
    handle: "mira",
    name: "Mira",
    managerId: bobId,
  });
  // An account is made in no project (ADR-0181): Operations lists it as it lists any member.
  const listed = await send(alice, "POST", projectPath("ops", "members"), {
    personId: miraId,
  });
  expect(listed.status).toBe(201);
  mira = await h.signIn("carol");
});

describe("the command signed in as the account itself (ADR-0084)", () => {
  let secret: string;
  let sessionId: string;

  it("asks to be the account, is told 'this is me' by the account, and is handed a session once", async () => {
    const connection = await sendAs(
      restConnectionSchema,
      {},
      "POST",
      REST_ROUTES.connect,
      {
        agent: "console on mac-mini",
        as: "self",
      },
      201,
    );
    // The page says what is asked: to be the account, where an agent asks for a token.
    expect(
      await readAs(restConnectRequestSchema, mira, connectPath(connection.code)),
    ).toMatchObject({
      agent: "console on mac-mini",
      as: "self",
      approved: false,
    });
    const waiting = await send({}, "POST", CLAIM_PATH, { secret: connection.secret });
    expect(waiting.status).toBe(202);
    // Said on the console's own pages, by whoever is signed in there; nothing to name or date.
    const foreign = await send({ cookie: mira }, "POST", connectPath(connection.code, "approve"));
    expect(foreign.status).toBe(403);
    expect(
      (
        await sendAs(
          restConnectRequestSchema,
          mira,
          "POST",
          connectPath(connection.code, "approve"),
          undefined,
          200,
        )
      ).approved,
    ).toBe(true);

    const claim = await sendAs(
      restClaimSchema,
      { "user-agent": "skillcdn-console/0.1.18 (cli; node 24.0.0; darwin)" },
      "POST",
      CLAIM_PATH,
      { secret: connection.secret },
      200,
    );
    expect(claim.status).toBe("signed_in");
    if (claim.status !== "signed_in") {
      return;
    }
    expect(claim.secret).toMatch(/^cns_a_/);
    expect(claim.session).toMatchObject({ kind: "command", name: "console on mac-mini" });
    secret = claim.secret;
    sessionId = claim.session.id;
    // Handed over once: the request went with it.
    expect((await send({}, "POST", CLAIM_PATH, { secret: connection.secret })).status).toBe(404);
    // A connection that asks for nothing in particular is an agent's, as it always was.
    const plainCode = (
      await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, { agent: "An agent" })
    ).code;
    expect((await readAs(restConnectRequestSchema, mira, connectPath(plainCode))).as).toBe("agent");
  });

  it("is the account on the board: what it does, the account does, with no agent beside it", async () => {
    const me = await meOf(bearer(secret));
    expect(me.person).toMatchObject({ id: miraId, kind: "agent", handle: "mira" });
    // No token asks, and the session says it is the command's.
    expect(me.agent).toBeNull();
    expect(me.session).toEqual({ kind: "command", name: "console on mac-mini" });
    expect((await meOf({ cookie: mira })).session).toEqual({ kind: "browser", name: null });

    const task = await sendAs(
      restTaskSchema,
      bearer(secret),
      "POST",
      projectPath("ops", "tasks"),
      {
        title: "Cut the release",
      },
      201,
    );
    expect(task.owner.id).toBe(miraId);
    const events = (
      await readAs(restEventsSchema, alice, `${projectPath("ops", "events")}?after=0`)
    ).items;
    // The task before it on the feed is its onboarding, which whoever made the account wrote.
    expect(events.filter((event) => event.kind === "task.created").at(-1)).toMatchObject({
      actor: { id: miraId },
      agent: null,
    });
    // A run it begins is called what the command called itself, where nothing else is said.
    expect(
      await sendAs(
        restRunSchema,
        bearer(secret),
        "POST",
        projectPath("ops", "runs"),
        {
          taskId: task.id,
        },
        201,
      ),
    ).toMatchObject({
      agent: "console on mac-mini",
      person: { id: miraId },
    });
  });

  it("is held to what a token may ask, and is neither a browser's session nor read as one", async () => {
    // The tokens, the sessions and the approval of a connection stay on the console's own pages.
    for (const [method, path] of [
      ["GET", REST_ROUTES.tokens],
      ["POST", REST_ROUTES.tokens],
      ["GET", REST_ROUTES.sessions],
      ["DELETE", `${REST_ROUTES.sessions}/others`],
      ["GET", agentPath("mira", "sign-ins")],
    ] as const) {
      const refused = await send(bearer(secret), method, path, method === "POST" ? {} : undefined);
      expect(refused.status, `${method} ${path}`).toBe(403);
      expect(await errorOf(refused)).toBe("auth.session_required");
    }
    const { code } = await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "Another",
      as: "self",
    });
    const approving = await send(bearer(secret), "POST", connectPath(code, "approve"));
    expect(approving.status).toBe(403);
    expect(await errorOf(approving)).toBe("auth.session_required");

    // Each kind is read only where it is presented: the command's secret in a cookie is nobody,
    // and a browser's token in the authorization header is nobody.
    const asCookie = await meOf({ cookie: `__Host-console_session=${secret}` });
    expect(asCookie.person).toBeNull();
    const browserToken = mira.split("=")[1] ?? "";
    expect(browserToken).toMatch(/^cns_s_/);
    const asBearer = await get(bearer(browserToken), REST_ROUTES.people);
    expect(asBearer.status).toBe(401);
    expect((await get(bearer("cns_a_nothing"), REST_ROUTES.people)).status).toBe(401);
  });

  it("is seen among the account's sessions, and by its supervisors, who end it", async () => {
    const own = await readAs(restSessionsSchema, mira, REST_ROUTES.sessions);
    expect(own.idleDays).toBe(30);
    expect(own.items.map((item) => [item.kind, item.current, item.name])).toEqual([
      ["browser", true, null],
      ["command", false, "console on mac-mini"],
    ]);
    // Its manager and an administrator see where it is signed in, on the console's own pages.
    for (const supervisor of [bob, alice]) {
      const seen = await readAs(restAgentSignInsSchema, supervisor, agentPath("mira", "sign-ins"));
      expect(seen.items.map((item) => item.kind).sort()).toEqual(["browser", "command"]);
      expect(seen.items.every((item) => !item.current)).toBe(true);
    }
    // Nobody else: the account itself reads its own on its Sessions page, not here, and a
    // supervisor's token reaches no session.
    const itself = await get(mira, agentPath("mira", "sign-ins"));
    expect(itself.status).toBe(403);
    expect(await errorOf(itself)).toBe("auth.forbidden");
    const token = (
      await sendAs(restTokenCreatedSchema, bob, "POST", REST_ROUTES.tokens, { name: "bob's agent" })
    ).secret;
    expect((await get(bearer(token), agentPath("mira", "sign-ins"))).status).toBe(403);
    expect((await get(bob, agentPath("nobody", "sign-ins"))).status).toBe(404);

    // A second command signed in, which the manager ends: it is good for nothing at once.
    const second = await signInCommand(mira, "console on a lost machine");
    expect((await get(bearer(second.secret), REST_ROUTES.people)).status).toBe(200);
    const foreign = await send(
      { cookie: bob },
      "DELETE",
      agentPath("mira", "sign-ins", second.session.id),
    );
    expect(foreign.status).toBe(403);
    const ended = await send(bob, "DELETE", agentPath("mira", "sign-ins", second.session.id));
    expect(ended.status).toBe(204);
    expect((await get(bearer(second.secret), REST_ROUTES.people)).status).toBe(401);
    const again = await send(bob, "DELETE", agentPath("mira", "sign-ins", second.session.id));
    expect(again.status).toBe(404);
    // The first is untouched.
    expect((await get(bearer(secret), REST_ROUTES.people)).status).toBe(200);
    // The account reads what was ended for it among its own past sign-ins, ended by a
    // supervisor (ADR-0256); a supervisor reads what is signed in now, and no more.
    const after = await readAs(restSessionsSchema, mira, REST_ROUTES.sessions);
    expect(after.past?.[0]).toMatchObject({
      id: second.session.id,
      kind: "command",
      name: "console on a lost machine",
      endedBy: "supervisor",
      signedInWith: null,
    });
    expect(after.items.find((item) => item.current)?.signedInWith).toBe("gh");
    const watched = (await (await get(bob, agentPath("mira", "sign-ins"))).json()) as Record<
      string,
      unknown
    >;
    expect(Object.keys(watched).sort()).toEqual(["idleDays", "items"]);
    expect(JSON.stringify(watched)).not.toContain(second.session.id);
  });

  it("is kept while it is used, and ends when left unused, as a browser's session is", async () => {
    // Used after twenty-nine days, its end moves; the note is written beside the answer.
    now += 29 * DAY;
    expect((await get(bearer(secret), REST_ROUTES.people)).status).toBe(200);
    await expect
      .poll(async () => {
        const listed = await readAs(
          restSessionsSchema,
          await h.signIn("carol"),
          REST_ROUTES.sessions,
        );
        return listed.items.find((item) => item.id === sessionId)?.lastSeenAt;
      })
      .toBe(new Date(now).toISOString());
    // Twenty-nine more: still the account, past the day it would have ended unused.
    now += 29 * DAY;
    expect((await get(bearer(secret), REST_ROUTES.people)).status).toBe(200);
    await expect
      .poll(async () => {
        const listed = await readAs(
          restSessionsSchema,
          await h.signIn("carol"),
          REST_ROUTES.sessions,
        );
        return listed.items.find((item) => item.id === sessionId)?.lastSeenAt;
      })
      .toBe(new Date(now).toISOString());
    // Left alone for longer than a session lasts unused, it has lapsed by itself.
    now += 31 * DAY;
    expect((await get(bearer(secret), REST_ROUTES.people)).status).toBe(401);
    // So have the browsers nobody used meanwhile: everyone signs in again.
    expect((await get(alice, REST_ROUTES.people)).status).toBe(401);
    alice = await h.signIn("alice");
    bob = await h.signIn("bob");
    mira = await h.signIn("carol");
  });

  it("gives itself up as a token does, and is refused with its account when the account is out", async () => {
    const held = await signInCommand(mira, "console on mac-mini");
    expect((await get(bearer(held.secret), REST_ROUTES.people)).status).toBe(200);
    // What `console logout` asks: the session is good for nothing from then on.
    expect((await send(bearer(held.secret), "DELETE", REST_ROUTES.meToken)).status).toBe(204);
    expect((await get(bearer(held.secret), REST_ROUTES.people)).status).toBe(401);
    // Given up by the command itself: signed out there, as a browser's is (ADR-0256).
    const given = await readAs(restSessionsSchema, mira, REST_ROUTES.sessions);
    expect(given.past?.[0]).toMatchObject({
      id: held.session.id,
      kind: "command",
      endedBy: "sign_out",
    });

    const kept = await signInCommand(mira, "console on mac-mini");
    const out = await send(alice, "PATCH", `${REST_ROUTES.people}/${miraId}`, {
      status: "deactivated",
    });
    expect(out.status).toBe(200);
    // Deactivating the account is how an agent account is stopped for good: every session and
    // token it holds is refused, with the reason (ADR-0044).
    const refused = await get(bearer(kept.secret), REST_ROUTES.people);
    expect(refused.status).toBe(403);
    expect(await errorOf(refused)).toBe("auth.deactivated");
    const back = await send(alice, "PATCH", `${REST_ROUTES.people}/${miraId}`, {
      status: "active",
    });
    expect(back.status).toBe(200);
    expect((await get(bearer(kept.secret), REST_ROUTES.people)).status).toBe(200);
  });

  it("is not kept by being refused: out for longer than a session lasts, the account signs in again", async () => {
    const kept = await signInCommand(mira, "console on mac-mini");
    expect((await get(bearer(kept.secret), REST_ROUTES.people)).status).toBe(200);
    const out = await send(alice, "PATCH", `${REST_ROUTES.people}/${miraId}`, {
      status: "deactivated",
    });
    expect(out.status).toBe(200);
    // Its runner goes on asking, as a runner does, and is refused each time. A refusal is no
    // use of the session: its end stays where the last answer it was given left it.
    for (let asked = 0; asked < 3; asked += 1) {
      now += 9 * DAY;
      const refused = await get(bearer(kept.secret), REST_ROUTES.people);
      expect(refused.status).toBe(403);
      expect(await errorOf(refused)).toBe("auth.deactivated");
    }
    // Let whatever a refusal might have noted be written before the clock moves on.
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Thirty-one days out, and taken back in: the session lapsed while the account was out, and
    // what it reached, the account's secrets among it, waits for a sign-in as the account.
    now += 4 * DAY;
    const back = await send(await h.signIn("alice"), "PATCH", `${REST_ROUTES.people}/${miraId}`, {
      status: "active",
    });
    expect(back.status).toBe(200);
    expect((await get(bearer(kept.secret), REST_ROUTES.people)).status).toBe(401);
    // The browsers nobody used meanwhile lapsed with it.
    alice = await h.signIn("alice");
    bob = await h.signIn("bob");
    mira = await h.signIn("carol");
  });

  it("is an agent account's alone: a person is told who is to open the page, and the account may still say that it is it", async () => {
    const asked = await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "console on mac-mini",
      as: "self",
    });
    // Its supervisor and an administrator among them, whose browser it is opened in by mistake.
    for (const person of [bob, alice]) {
      for (const refused of [
        await get(person, connectPath(asked.code)),
        await send(person, "POST", connectPath(asked.code, "approve")),
      ]) {
        expect(refused.status).toBe(403);
        expect(await errorOf(refused)).toBe("connect.agent_account_only");
      }
    }
    expect((await send({}, "POST", CLAIM_PATH, { secret: asked.secret })).status).toBe(202);
    expect((await send(mira, "POST", connectPath(asked.code, "approve"))).status).toBe(200);
    expect((await send({}, "POST", CLAIM_PATH, { secret: asked.secret })).status).toBe(200);
    // A person's agent connects with a token, which they and the administrators see and end.
    const agent = await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "An agent",
    });
    expect((await get(bob, connectPath(agent.code))).status).toBe(200);
  });

  it("lets nobody in with what a person signed in with before that was so", async () => {
    const [workspace] = await drizzleOf(h.database).select().from(workspaces).limit(1);
    // Approved by a person at the version before, and claimed at this one.
    const asked = await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "console on bob's laptop",
      as: "self",
    });
    await approveConnectRequest(h.database, {
      workspaceId: workspace?.id ?? "",
      code: asked.code,
      personId: bobId,
      name: "console on bob's laptop",
      tokenDays: undefined,
      now: new Date(now),
      limit: 10,
    });
    const claimed = await send({}, "POST", CLAIM_PATH, { secret: asked.secret });
    expect(claimed.status).toBe(404);
    expect(await errorOf(claimed)).toBe("connect.not_found");
    // And one a process of that version still made, of a person and of the account beside it.
    for (const [cookie, personId, status] of [
      [bob, bobId, 401],
      [mira, miraId, 200],
    ] as const) {
      const secret = newToken(COMMAND_SESSION_PREFIX);
      await createSession(h.database, {
        personId,
        tokenHash: hashToken(secret),
        expiresAt: new Date(now + 30 * DAY),
        now: new Date(now),
        userAgent: null,
        from: { address: null, country: null, region: null, city: null },
        kind: "command",
        name: "console of before",
      });
      expect((await get(bearer(secret), REST_ROUTES.people)).status).toBe(status);
      const { items } = await readAs(restSessionsSchema, cookie, REST_ROUTES.sessions);
      expect(items.some((one) => one.name === "console of before")).toBe(status === 200);
    }
  });

  it("ended what a person was signed in with then, once, and left every other row as it was (ADR-0256)", async () => {
    // As the version before kept them; the migration goes by the database's own clock.
    const at = (days: number) => new Date(Date.now() + days * DAY);
    const kept = (name: string, row: Partial<typeof sessions.$inferInsert>) => ({
      personId: bobId,
      kind: "command" as const,
      name: `kept, ${name}`,
      tokenHash: hashToken(newToken(COMMAND_SESSION_PREFIX)),
      lastSeenAt: at(-6),
      expiresAt: at(24),
      ...row,
    });
    const db = drizzleOf(h.database);
    await db.insert(sessions).values([
      kept("living", {}),
      kept("ended", { tokenHash: null, endedAt: at(-5), endedBy: "ended", expiresAt: at(-5) }),
      kept("ended, its time left as it was", {
        tokenHash: null,
        endedAt: at(-5),
        endedBy: "ended",
      }),
      kept("run out", { expiresAt: at(-1) }),
      kept("of a browser", { kind: "browser" }),
      kept("of the account", { personId: miraId }),
    ]);
    const rows = async () =>
      Object.fromEntries(
        (await db.select().from(sessions).where(like(sessions.name, "kept, %"))).map((row) => [
          row.name ?? "",
          row,
        ]),
      );
    const before = await rows();
    const migration = await readFile(
      new URL("../migrations/0111_persons_command_sign_ins.sql", import.meta.url),
      "utf8",
    );
    await db.execute(sql.raw(migration));
    const { "kept, living": living, ...others } = await rows();
    expect({ ...others, "kept, living": before["kept, living"] }).toEqual(before);
    expect(living).toMatchObject({ endedBy: "expired", tokenHash: null });
    expect(living?.lastSeenAt).toEqual(before["kept, living"]?.lastSeenAt);
    expect(living?.endedAt).toEqual(living?.expiresAt);
    expect(Math.abs((living?.endedAt?.getTime() ?? 0) - Date.now())).toBeLessThan(DAY);
    await db.delete(sessions).where(like(sessions.name, "kept, %"));
  });
});

describe("what the command asks of a member's line (ADR-0084)", () => {
  it("finds an agent account by its handle wherever a login is taken", async () => {
    const byHandle = await readAs(
      restPeopleSchema,
      bob,
      `${REST_ROUTES.people}?login=${encodeURIComponent("@mira")}`,
    );
    expect(byHandle.items.map((person) => person.id)).toEqual([miraId]);
    const byLogin = await readAs(restPeopleSchema, bob, `${REST_ROUTES.people}?login=carol`);
    expect(byLogin.items.map((person) => person.id)).toEqual([miraId]);
    const nobody = await readAs(
      restPeopleSchema,
      bob,
      `${REST_ROUTES.people}?login=${encodeURIComponent("@nobody")}`,
    );
    expect(nobody.items).toEqual([]);
  });

  it("says whom a member reports to, and the administrators where there is nobody", async () => {
    const ofMira = await readAs(restManagerSchema, mira, REST_ROUTES.meManager);
    expect(ofMira.manager?.id).toBe(bobId);
    expect(ofMira.administrators.map((person) => person.id)).toEqual([aliceId]);
    // A person with no manager is told the administrators, who stand in.
    const ofBob = await readAs(restManagerSchema, bob, REST_ROUTES.meManager);
    expect(ofBob.manager).toBeNull();
    expect(ofBob.administrators.map((person) => person.login)).toEqual(["Alice"]);
    // Nobody stands in for their own manager: an administrator is told the others (ADR-0180).
    const ofAlice = await readAs(restManagerSchema, alice, REST_ROUTES.meManager);
    expect(ofAlice.administrators).toEqual([]);
    expect((await get({}, REST_ROUTES.meManager)).status).toBe(401);
  });
});
