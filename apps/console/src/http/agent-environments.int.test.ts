import { randomUUID } from "node:crypto";
import process from "node:process";
import {
  agentPath,
  DEFAULT_ENVIRONMENT_DAYS,
  MAX_ENVIRONMENT_DAYS,
  MAX_ENVIRONMENTS,
  projectPath,
  REST_ROUTES,
  restAgentEnvironmentMadeSchema,
  restAgentEnvironmentsSchema,
  restAgentSignInsSchema,
  restEventsSchema,
  restMeSchema,
  restRunSchema,
  restSessionsSchema,
} from "@skillcdn/console/api";
import { WITHHELD } from "@skillcdn/console/runner";
import { eq, isNotNull } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { hashToken } from "../auth/secrets.js";
import { COMMAND_SESSION_PREFIX } from "../auth/sessions.js";
import { drizzleOf } from "../db/client.js";
import { cameAmong } from "../db/queries/administering.js";
import { findSessionsStanding, sweepSessions } from "../db/queries/sessions.js";
import { agentReports, sessions } from "../db/schema.js";
import { type As, apiOf, bearer, boardOf, errorOf, workIn } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";

// The environments an agent account's command is signed in at (ADR-0390): who makes one, what
// it opens and for how long, that it is ended from the one place that lists it, and that its
// secret is answered once.

const DAY = 86_400_000;
let ahead = 0;
const clock = { now: () => new Date(Date.now() + ahead) };
const h = boardOf(process.env.TEST_DATABASE_URL, {
  clock,
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "dana", "eli", "gus"],
});
const { get, send, readAs, sendAs, makeAgent, idOf, tokenOf, commandOf } = apiOf(h);
const PATH = agentPath("mira", "environments");
const IN = projectPath("ops");

let alice: string;
let bob: string;
let mira: string;

const make = (name: string, days?: number) =>
  sendAs(restAgentEnvironmentMadeSchema, bob, "POST", PATH, { name, days }, 201);
const listed = async () => (await readAs(restAgentEnvironmentsSchema, bob, PATH)).items;
const end = (id: string) => send(bob, "DELETE", `${PATH}/${id}`);
const refusal = async (answer: Response) => [answer.status, await errorOf(answer)];

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  mira = await makeAgent(alice, {
    login: "carol",
    handle: "mira",
    name: "Mira",
    managerId: await idOf(bob),
  });
});

describe("a sign-in of an agent account for an environment", () => {
  it("is the account to the command there, for as long as it was made for and no longer", async () => {
    const made = await make("Reviews", 30);
    expect(made.secret.startsWith(COMMAND_SESSION_PREFIX)).toBe(true);
    expect(made.url).toBe(h.origin);
    expect(await listed()).toEqual([
      expect.objectContaining({ id: made.environment.id, name: "Reviews", lastUsedAt: null }),
    ]);
    const there = bearer(made.secret);
    expect(await readAs(restMeSchema, there, REST_ROUTES.me)).toMatchObject({
      person: { id: mira },
      agent: null,
      session: { kind: "command", name: "Reviews" },
    });
    // What the account's own command alone may ask, and a token it made may not.
    expect((await get(there, agentPath("me", "secrets"))).status).toBe(200);
    // What it begins on the board says where it was begun.
    const task = await workIn(h, IN).createTask(alice, { title: "Look", state: "ready" });
    const run = await sendAs(restRunSchema, there, "POST", `${IN}/runs`, { taskId: task.id }, 201);
    expect(run).toMatchObject({ agent: "Reviews", person: { id: mira } });
    // Its first use is noted at once, and no use moves its end.
    const { expiresAt } = made.environment;
    await expect
      .poll(async () => (await listed())[0]?.lastUsedAt, { timeout: 20_000 })
      .not.toBeNull();
    ahead = 20 * DAY;
    expect((await get(there, REST_ROUTES.me)).status).toBe(200);
    await expect
      .poll(async () => Date.parse((await listed())[0]?.lastUsedAt ?? ""), { timeout: 20_000 })
      .toBeGreaterThan(Date.now() + 19 * DAY);
    expect((await listed())[0]?.expiresAt).toBe(expiresAt);
    ahead = 31 * DAY;
    expect((await get(there, agentPath("me", "secrets"))).status).toBe(401);
    ahead = 0;
    await end(made.environment.id);
  });

  it("has its account here from the first thing asked with it, and not by being made", async () => {
    const id = await makeAgent(alice, { login: "hana", handle: "otis", name: "Otis" });
    const path = agentPath("otis", "environments");
    const makes = () =>
      sendAs(restAgentEnvironmentMadeSchema, alice, "POST", path, { name: "Nightly" }, 201);
    const came = async () => (await cameAmong(h.database, [id])).has(id);
    const [unused, made] = [await makes(), await makes()];
    expect(await came()).toBe(false);
    expect((await get(bearer(made.secret), REST_ROUTES.me)).status).toBe(200);
    await expect.poll(came, { timeout: 20_000 }).toBe(true);
    // What was once so stays so when what it was by is gone.
    for (const { environment } of [unused, made]) {
      expect((await send(alice, "DELETE", `${path}/${environment.id}`)).status).toBe(204);
    }
    expect(await came()).toBe(true);
  });

  it("is answered once, kept as its hash, and told of on the board in no word of its secret", async () => {
    const answer = await send(bob, "POST", PATH, { name: "Docs" });
    expect(answer.headers.get("cache-control")).toBe("no-store");
    const made = restAgentEnvironmentMadeSchema.parse(await answer.json());
    const days = (Date.parse(made.environment.expiresAt) - Date.now()) / DAY;
    expect(Math.round(days)).toBe(DEFAULT_ENVIRONMENT_DAYS);
    expect(await (await get(bob, PATH)).text()).not.toContain(made.secret);
    const [row] = await drizzleOf(h.database)
      .select()
      .from(sessions)
      .where(eq(sessions.id, made.environment.id));
    expect(row).toMatchObject({ personId: mira, kind: "command", madeFor: "environment" });
    expect(JSON.stringify(row)).not.toContain(made.secret);
    const feed = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?latest=true`);
    const said = feed.items.filter((event) => event.data.fields?.includes("environments"));
    expect(said.at(-1)).toMatchObject({ kind: "person.updated", actor: { login: "bob" } });
    expect(JSON.stringify(feed)).not.toContain(made.secret);
    await end(made.environment.id);
  });

  it("is on no record of the work done with it: a report of a turn that shows the environment holds its secret nowhere", async () => {
    const made = await make("Reports");
    const answer = await send(bearer(made.secret), "POST", agentPath("me", "reports"), {
      session: "session-of-reports",
      key: "turn-that-printed-the-environment",
      over: true,
      events: [
        { kind: "tool_call", text: "env" },
        { kind: "tool_result", text: `CONSOLE_URL=${made.url}\nCONSOLE_TOKEN=${made.secret}\n` },
      ],
    });
    expect(answer.status, await answer.clone().text()).toBe(201);
    const [kept] = await drizzleOf(h.database)
      .select()
      .from(agentReports)
      .where(eq(agentReports.key, "turn-that-printed-the-environment"));
    expect(kept?.text).toContain(`CONSOLE_TOKEN=${WITHHELD}`);
    expect(JSON.stringify(kept)).not.toContain(made.secret.slice(COMMAND_SESSION_PREFIX.length));
    await end(made.environment.id);
  });

  it("ends at the hand of whoever supervises the account, and by nothing that ends its sign-ins", async () => {
    const made = await make("Nightly");
    const there = bearer(made.secret);
    const account = await h.signIn("carol");
    // No list of the account's sign-ins holds it, and leaving everywhere else leaves it.
    const own = await readAs(restSessionsSchema, account, REST_ROUTES.sessions);
    const read = await readAs(restAgentSignInsSchema, bob, agentPath("mira", "sign-ins"));
    for (const { id } of [...own.items, ...own.past, ...read.items]) {
      expect(id).not.toBe(made.environment.id);
    }
    expect((await send(account, "DELETE", `${REST_ROUTES.sessions}/others`)).status).toBe(204);
    expect(
      (await send(bob, "DELETE", agentPath("mira", "sign-ins", made.environment.id))).status,
    ).toBe(404);
    expect((await get(there, REST_ROUTES.me)).status).toBe(200);
    expect((await end(made.environment.id)).status).toBe(204);
    expect((await get(there, agentPath("me", "secrets"))).status).toBe(401);
    expect(await listed()).toEqual([]);
    expect(await refusal(await end(made.environment.id))).toEqual([
      404,
      "agent.environment_not_found",
    ]);
    expect((await end("no-id")).status).toBe(404);
    // A sign-in of the account's own is no environment, whatever id is named.
    const command = await commandOf(account);
    const [row] = await drizzleOf(h.database)
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.kind, "command"));
    expect((await end(row?.id ?? "")).status).toBe(404);
    expect((await get(bearer(command), REST_ROUTES.me)).status).toBe(200);
  });

  it("is a supervisor's to make at the console's own pages, a person's or an agent account's, and nobody else's", async () => {
    const made = await make("Kept");
    const each = async (as: As) => [
      await refusal(await send(as, "POST", PATH, { name: "Mine" })),
      await refusal(await send(as, "DELETE", `${PATH}/${made.environment.id}`)),
    ];
    const both = (status: number, code: string) => [
      [status, code],
      [status, code],
    ];
    expect(await each({ origin: h.origin })).toEqual(both(401, "auth.required"));
    expect(await each(await h.signIn("dana"))).toEqual(both(403, "auth.forbidden"));
    // A supervisor's agent, and a page that is not the console's.
    expect(await each(bearer(await tokenOf(bob, "an agent")))).toEqual(
      both(403, "auth.session_required"),
    );
    // Nor where it says that it comes from the console's own pages, which a program may.
    expect(
      await each({ ...bearer(await tokenOf(bob, "another agent")), origin: h.origin }),
    ).toEqual(both(403, "auth.session_required"));
    for (const [status] of await each({ cookie: bob, origin: "https://elsewhere.example" })) {
      expect(status).toBe(403);
    }
    // The account makes none of itself, from its page or where one is signed in already.
    expect(await each(await h.signIn("carol"))).toEqual(both(403, "auth.forbidden"));
    expect(await each(bearer(made.secret))).toEqual(both(403, "auth.forbidden"));
    await makeAgent(alice, { login: "eli", handle: "lead", name: "Lead" });
    const lead = await h.signIn("eli");
    const under = async (managerId: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${mira}`, { managerId });
    expect((await under(await idOf(lead))).status).toBe(200);
    // An agent account that supervises it does as a person does: by its own hand, and by no
    // command or token of its own. What each reads says so before they press anything.
    const changes = async (as: As) => (await readAs(restAgentEnvironmentsSchema, as, PATH)).changes;
    expect(await changes(lead)).toBe(true);
    for (const secret of [await tokenOf(lead, "its agent"), await commandOf(lead)]) {
      expect(await each(bearer(secret))).toEqual(both(403, "auth.session_required"));
      expect(await changes(bearer(secret))).toBe(false);
    }
    const its = await sendAs(
      restAgentEnvironmentMadeSchema,
      lead,
      "POST",
      PATH,
      { name: "By lead" },
      201,
    );
    expect(its.environment).toMatchObject({ madeBy: { login: "eli" }, standing: "good" });
    const opens = async () => (await get(bearer(its.secret), agentPath("me", "secrets"))).status;
    expect(await opens()).toBe(200);
    expect((await under(await idOf(bob))).status).toBe(200);
    // Whoever it was, what they gave ends with their supervision.
    expect(await opens()).toBe(401);
    await end(its.environment.id);
    expect(await changes(bob)).toBe(true);
    for (const as of [await tokenOf(bob, "a third agent"), made.secret]) {
      expect(await changes(bearer(as))).toBe(false);
    }
    // The account reads its own with its own hand, and gives itself nothing.
    expect(await changes(await h.signIn("carol"))).toBe(false);
    expect((await listed()).map((one) => one.name)).toEqual(["Kept"]);
    // Read by the account itself too, there as anywhere.
    const own = await readAs(
      restAgentEnvironmentsSchema,
      bearer(made.secret),
      agentPath("me", "environments"),
    );
    expect(own.items).toHaveLength(1);
    expect((await get(await h.signIn("dana"), PATH)).status).toBe(403);
    await end(made.environment.id);
  });

  it("is good while whoever made it supervises the account, and is said to be left once they do not", async () => {
    const made = await make("Handed on");
    const there = bearer(made.secret);
    expect(made.environment).toMatchObject({ madeBy: { login: "bob" }, standing: "good" });
    const lets = async () => (await get(there, agentPath("me", "secrets"))).status;
    /** How it stands to whoever administers, and whether a page left open with it is told on. */
    const stands = async () => {
      const { items } = await readAs(restAgentEnvironmentsSchema, alice, PATH);
      const open = await findSessionsStanding(h.database, [made.environment.id], new Date());
      return [items.find((one) => one.id === made.environment.id)?.standing, open.length];
    };
    const person = async (id: string, change: Readonly<Record<string, string>>) => {
      const answer = await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, change);
      expect(answer.status).toBe(200);
    };
    const dana = await h.signIn("dana");
    const [bobs, danas] = [await idOf(bob), await idOf(dana)];
    expect([await lets(), await stands()]).toEqual([200, ["good", 1]]);
    // The account is dana's by now: what bob was shown opens nothing of it, and does again once it is his.
    await person(mira, { managerId: danas });
    expect([await lets(), await stands()]).toEqual([401, ["left", 0]]);
    expect((await readAs(restAgentEnvironmentsSchema, dana, PATH)).items).toHaveLength(1);
    await person(mira, { managerId: bobs });
    expect([await lets(), await stands()]).toEqual([200, ["good", 1]]);
    await person(bobs, { status: "deactivated" });
    expect([await lets(), await stands()]).toEqual([401, ["left", 0]]);
    await person(bobs, { status: "active" });
    bob = await h.signIn("bob");
    expect([await lets(), await stands()]).toEqual([200, ["good", 1]]);
    // Whoever supervises the account ends it, whoever made it.
    expect((await send(alice, "DELETE", `${PATH}/${made.environment.id}`)).status).toBe(204);
    expect(await lets()).toBe(401);
  });

  it("asks whether its maker supervises the account and no more, whatever role either is given or loses", async () => {
    const [dana, gus] = [await h.signIn("dana"), await h.signIn("gus")];
    const [danas, gusId] = [await idOf(dana), await idOf(gus)];
    const person = async (id: string, change: Readonly<Record<string, string>>) => {
      const answer = await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, change);
      expect(answer.status, await answer.clone().text()).toBe(200);
    };
    const by = async (as: string, name: string) =>
      sendAs(restAgentEnvironmentMadeSchema, as, "POST", PATH, { name }, 201);
    const lets = async (made: { readonly secret: string }) =>
      (await get(bearer(made.secret), agentPath("me", "secrets"))).status;
    // The manager is a member, the account administers: made before the role was given and after it.
    const before = await by(bob, "Before the role");
    await person(mira, { role: "admin" });
    const after = await by(bob, "After the role");
    expect([await lets(before), await lets(after)]).toEqual([200, 200]);
    // One who supervises as an administrator does while they are one, and again once they are.
    expect(await refusal(await send(dana, "POST", PATH, { name: "Not yet" }))).toEqual([
      403,
      "auth.forbidden",
    ]);
    await person(danas, { role: "admin" });
    const danaMade = await by(dana, "An administrator's");
    expect(await lets(danaMade)).toBe(200);
    await person(danas, { role: "member" });
    expect(await lets(danaMade)).toBe(401);
    await person(danas, { role: "admin" });
    expect(await lets(danaMade)).toBe(200);
    // Two reasons to supervise it: one of them is enough, whichever goes first.
    await person(mira, { managerId: danas });
    await person(danas, { role: "member" });
    expect([await lets(danaMade), await lets(before)]).toEqual([200, 401]);
    // Above it further up: whoever manages its manager supervises it, and not once either is moved.
    await person(danas, { managerId: gusId });
    const above = await by(gus, "From above");
    expect(await lets(above)).toBe(200);
    await person(mira, { managerId: await idOf(bob) });
    expect([await lets(above), await lets(danaMade), await lets(before)]).toEqual([401, 401, 200]);
    await person(mira, { role: "member" });
    expect([await lets(before), await lets(after)]).toEqual([200, 200]);
    for (const { environment } of [before, after, danaMade, above]) {
      expect((await end(environment.id)).status).toBe(204);
    }
  });

  it("has a name in one line and an end, and an account has so many", async () => {
    for (const body of [
      {},
      { name: "" },
      { name: "two\nlines" },
      { name: "hid\u200bden" },
      { name: "x".repeat(500) },
      { name: "Long", days: MAX_ENVIRONMENT_DAYS + 1 },
      { name: "Never", days: 0 },
      { name: "Never", days: null },
      "words",
    ]) {
      expect(await refusal(await send(bob, "POST", PATH, body)), JSON.stringify(body)).toEqual([
        400,
        "request.invalid",
      ]);
    }
    const large = await send(bob, "POST", PATH, { name: "x".repeat(8_000) });
    expect(await refusal(large)).toEqual([413, "request.too_large"]);
    const made = await Promise.all(
      Array.from({ length: MAX_ENVIRONMENTS + 3 }, (_, n) =>
        send(bob, "POST", PATH, { name: `Place ${n}` }),
      ),
    );
    const statuses = made.map((answer) => answer.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(MAX_ENVIRONMENTS);
    expect(statuses.filter((status) => status === 409)).toHaveLength(3);
    expect(await refusal(await send(bob, "POST", PATH, { name: "One more" }))).toEqual([
      409,
      "agent.too_many_environments",
    ]);
    await end((await listed())[0]?.id ?? "");
    expect((await send(bob, "POST", PATH, { name: "One more" })).status).toBe(201);
  });

  it("opens nothing for an account that is let go, and leaves no past sign-in once its day passed", async () => {
    const [first] = await listed();
    await end(first?.id ?? "");
    const made = await make("Last");
    const status = (to: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${mira}`, { status: to });
    expect((await status("deactivated")).status).toBe(200);
    expect(await refusal(await get(bearer(made.secret), agentPath("me", "secrets")))).toEqual([
      403,
      "auth.deactivated",
    ]);
    // A runner's of the console's own as well, which is moved on while its run lasts.
    await drizzleOf(h.database)
      .insert(sessions)
      .values({
        personId: mira,
        kind: "command",
        madeFor: "runner",
        tokenHash: hashToken(randomUUID()),
        expiresAt: new Date(Date.now() + DAY),
        lastSeenAt: new Date(),
      });
    const left = async () =>
      (
        await drizzleOf(h.database)
          .select({ madeFor: sessions.madeFor })
          .from(sessions)
          .where(isNotNull(sessions.madeFor))
      ).map((row) => row.madeFor);
    expect(await left()).toEqual(expect.arrayContaining(["environment", "runner"]));
    // With the history of past sign-ins a deployment keeps unless it says otherwise: neither is one.
    // An environment's stays two weeks more, while its end is on the front page of whoever made it
    // (ADR-0404).
    const swept = (days: number) =>
      sweepSessions(
        h.database,
        new Date(Date.now() + (DEFAULT_ENVIRONMENT_DAYS + days) * DAY),
        90 * DAY,
      );
    for (const days of [1, 13]) {
      await swept(days);
      expect(new Set(await left())).toEqual(new Set(["environment"]));
    }
    await swept(15);
    expect(await left()).toEqual([]);
  });
});
