import {
  CLAIM_PATH,
  connectPath,
  DEFAULT_TOKEN_DAYS,
  MAX_TOKEN_DAYS,
  MAX_TOKEN_NAME_LENGTH,
  MAX_TOKENS_PER_PERSON,
  personTokensPath,
  projectPath,
  REST_ROUTES,
  restClaimSchema,
  restConnectionSchema,
  restConnectRequestSchema,
  restErrorSchema,
  restEventsSchema,
  restMeSchema,
  restProjectsSchema,
  restTaskSchema,
  restTokenCreatedSchema,
  restTokensSchema,
} from "@skillcdn/console/api";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_APPROVED_PER_PERSON, MAX_WAITING } from "./auth/connect.js";
import { drizzleOf } from "./db/client.js";
import { connectRequests } from "./db/schema.js";
import { PROXY_HEADER_PRESETS } from "./http/client-place.js";
import { apiOf, bearer, boardOf, errorOf, fromPages, JSON_HEADERS } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, HARNESS_VERSION, SIGN_IN_URL } from "./testing/harness.js";

// What an agent asks with, over the REST API: a token made on the pages, and one claimed with a
// code a person approves. The describes share one database and run in order. Needs PostgreSQL.

const h = boardOf(process.env.TEST_DATABASE_URL, { providers: [createFixtureProvider()] });
const { get, send, readAs, sendAs, idOf } = apiOf(h);
let alice: string;
let bob: string;

/** The project the board's tests work in, open to the workspace, under its key. */
const IN = projectPath("web");

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  // And one of Alice's alone.
  await h.project(alice, { key: "docs", name: "The docs", visibility: "private" });
});

/** A clock a test can move forward. */
function movableClock() {
  let offset = 0;
  return {
    now: () => new Date(Date.now() + offset),
    advance(milliseconds: number) {
      offset += milliseconds;
    },
  };
}

describe("tokens", () => {
  const DAY_MS = 86_400_000;
  const make = async (cookie: string, body: unknown) => {
    return await sendAs(restTokenCreatedSchema, cookie, "POST", REST_ROUTES.tokens, body, 201);
  };
  const remove = (cookie: string, id: string) =>
    send(cookie, "DELETE", `${REST_ROUTES.tokens}/${id}`);
  const listed = async (cookie: string) =>
    (await readAs(restTokensSchema, cookie, REST_ROUTES.tokens)).items;

  it("are made on the console's own pages, listed newest first, and taken away", async () => {
    const { token, secret } = await make(alice, { name: "  Claude Code on the laptop  " });
    expect(secret).toMatch(/^cns_t_[\w-]{40,}$/);
    expect(token).toMatchObject({ name: "Claude Code on the laptop", lastUsedAt: null });
    const lasts = new Date(token.expiresAt ?? 0).getTime() - new Date(token.createdAt).getTime();
    expect(lasts).toBe(DEFAULT_TOKEN_DAYS * DAY_MS);
    const second = await make(alice, { name: "ci", expiresInDays: 7 });
    expect(
      new Date(second.token.expiresAt ?? 0).getTime() - new Date(second.token.createdAt).getTime(),
    ).toBe(7 * DAY_MS);
    const forever = await make(alice, { name: "forever", expiresInDays: null });
    expect(forever.token.expiresAt).toBeNull();

    const mine = await listed(alice);
    expect(mine.map((item) => item.name)).toEqual(["forever", "ci", "Claude Code on the laptop"]);
    // The page sees names and dates, never a secret.
    expect(JSON.stringify(mine)).not.toContain("cns_t_");
    // Bob sees his own, which are none, and cannot take Alice's away.
    expect(await listed(bob)).toEqual([]);
    expect((await remove(bob, token.id)).status).toBe(404);

    expect((await remove(alice, second.token.id)).status).toBe(204);
    expect((await remove(alice, second.token.id)).status).toBe(404);
    expect((await remove(alice, "not-an-id")).status).toBe(404);
    expect((await listed(alice)).map((item) => item.name)).toEqual([
      "forever",
      "Claude Code on the laptop",
    ]);
    expect(JSON.stringify(h.logs)).not.toContain("cns_t_");
  });

  it("act as their person over the API, with no origin needed, name the agent on what they do, and are noted as used", async () => {
    const { token, secret } = await make(alice, { name: "a script" });
    const auth = bearer(secret);
    const me = await readAs(restMeSchema, auth, REST_ROUTES.me);
    expect(me.person?.login).toBe("Alice");
    // With what: the token's name, so that a console of a person's own knows it holds one.
    expect(me.agent).toBe("a script");
    // The pages of a person's own console keep a language too (ADR-0065), and go on holding the token.
    const patched = await sendAs(restMeSchema, auth, "PATCH", REST_ROUTES.me, { language: "ko" });
    expect(patched.agent).toBe("a script");
    expect(patched.language).toBe("ko");
    expect(patched.person?.language).toBe("ko");
    await send(auth, "PATCH", REST_ROUTES.me, { language: null });
    const task = await sendAs(
      restTaskSchema,
      auth,
      "POST",
      `${IN}/tasks`,
      { title: "Written by a script" },
      201,
    );
    expect(task.owner.login).toBe("Alice");
    const events = await readAs(restEventsSchema, auth, `${IN}/events?task=${task.id}`);
    // Traceability: the person, and the agent they acted through.
    expect(events.items).toHaveLength(1);
    expect(events.items[0]).toMatchObject({ kind: "task.created", agent: "a script" });
    expect(events.items[0]?.actor?.login).toBe("Alice");
    const used = (await listed(alice)).find((item) => item.id === token.id);
    expect(used?.lastUsedAt).not.toBeNull();
    expect(used?.client).toBeNull();
    // The command names its version, and the token keeps it (ADR-0025).
    const named = await get(
      { ...auth, "user-agent": `skillcdn-console/${HARNESS_VERSION} (cli)` },
      REST_ROUTES.projects,
    );
    expect(named.status).toBe(200);
    // The note does not hold the answer up, so the listing is read once it has landed.
    await expect
      .poll(async () => (await listed(alice)).find((item) => item.id === token.id)?.client, {
        timeout: 2000,
      })
      .toBe(HARNESS_VERSION);
    // A token sees the projects its person sees, and no more.
    await h.project(bob, { key: "bobs", name: "Bob's own", visibility: "private" });
    const projects = await readAs(restProjectsSchema, auth, REST_ROUTES.projects);
    expect(projects.items.map((project) => project.key)).toEqual(["docs", "web"]);
  });

  it("give themselves up: DELETE /api/v1/me/token with the token, never with a session", async () => {
    const { token, secret } = await make(alice, { name: "leaving" });
    const auth = bearer(secret);
    const bySession = await send(alice, "DELETE", REST_ROUTES.meToken);
    expect(bySession.status).toBe(400);
    expect(await errorOf(bySession)).toBe("request.invalid");
    expect((await listed(alice)).map((item) => item.id)).toContain(token.id);
    const gone = await send(auth, "DELETE", REST_ROUTES.meToken);
    expect(gone.status).toBe(204);
    expect((await listed(alice)).map((item) => item.id)).not.toContain(token.id);
    const again = await send(auth, "DELETE", REST_ROUTES.meToken);
    expect(again.status).toBe(401);
    expect((await get(auth, `${IN}/tasks`)).status).toBe(401);
  });

  it("are refused when they are nothing, taken away, expired, or no longer a member's", async () => {
    for (const header of [
      "Bearer cns_t_nonsense",
      "Bearer",
      "Basic Y25zX3RfeDp4",
      "Bearer cns_s_not-a-token",
      "Token cns_t_x",
    ]) {
      const response = await get({ authorization: header }, `${IN}/tasks`);
      expect(response.status, header).toBe(401);
      expect(await errorOf(response)).toBe("auth.required");
    }
    // A token that is nothing is refused beside a good session too: the token is the credential.
    const beside = await get(
      { cookie: alice, authorization: "Bearer cns_t_nonsense" },
      `${IN}/tasks`,
    );
    expect(beside.status).toBe(401);
    expect(beside.headers.getSetCookie()).toEqual([]);

    const { token, secret } = await make(alice, { name: "short-lived" });
    expect((await remove(alice, token.id)).status).toBe(204);
    const gone = await get(bearer(secret), `${IN}/tasks`);
    expect(gone.status).toBe(401);

    const clock = movableClock();
    const later = createHarness(h.testDatabase, { providers: [createFixtureProvider()], clock });
    const onLater = apiOf(later);
    const cookie = await later.signIn("alice");
    const aDay = await onLater.sendAs(restTokenCreatedSchema, cookie, "POST", REST_ROUTES.tokens, {
      name: "a day",
      expiresInDays: 1,
    });
    const aDays = bearer(aDay.secret);
    expect((await onLater.get(aDays, `${IN}/tasks`)).status).toBe(200);
    clock.advance(2 * DAY_MS);
    expect((await onLater.get(aDays, `${IN}/tasks`)).status).toBe(401);
    const left = await onLater.readAs(restTokensSchema, cookie, REST_ROUTES.tokens);
    expect(left.items.some((item) => item.id === aDay.token.id)).toBe(false);
    // One made without an expiry is good whenever.
    const forever = await onLater.sendAs(
      restTokenCreatedSchema,
      cookie,
      "POST",
      REST_ROUTES.tokens,
      { name: "forever", expiresInDays: null },
    );
    clock.advance(3650 * DAY_MS);
    expect((await onLater.get(bearer(forever.secret), `${IN}/tasks`)).status).toBe(200);

    // Membership is decided on every request, for a token as for a session (ADR-0022):
    // deactivated, Bob's token is kept and refused with the reason (ADR-0044); back in, it is
    // Bob again, with nothing to connect anew.
    const { secret: whileIn } = await make(bob, { name: "while in" });
    const admins = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
    });
    const onAdmins = apiOf(admins);
    const carol = await admins.signIn("carol");
    const bobId = (await readAs(restMeSchema, bob, REST_ROUTES.me)).person?.id;
    const standing = (status: string) =>
      onAdmins.send(carol, "PATCH", `${REST_ROUTES.people}/${bobId}`, { status });
    expect((await standing("deactivated")).status).toBe(200);
    const out = await get(bearer(whileIn), `${IN}/tasks`);
    expect(out.status).toBe(403);
    expect(await errorOf(out)).toBe("auth.deactivated");
    // `me` says why too, where nobody is otherwise an answer; a token the console does not
    // know is nobody there still.
    const who = await get(bearer(whileIn), REST_ROUTES.me);
    expect(who.status).toBe(403);
    expect(restErrorSchema.parse(await who.json()).error.message).toContain("deactivated");
    expect(
      (
        await readAs(
          restMeSchema,
          { authorization: "Bearer cns_t_not-a-token-the-console-knows-0000000000000000" },
          REST_ROUTES.me,
        )
      ).person,
    ).toBeNull();
    expect((await standing("active")).status).toBe(200);
    const back = await get(bearer(whileIn), `${IN}/tasks`);
    expect(back.status).toBe(200);
  });

  it("cannot be made, listed or taken away with a token, nor from elsewhere", async () => {
    const { token, secret } = await make(alice, { name: "a leak" });
    const auth = bearer(secret);
    const list = await get(auth, REST_ROUTES.tokens);
    expect(list.status).toBe(403);
    expect(await errorOf(list)).toBe("auth.session_required");
    const successor = await send(auth, "POST", REST_ROUTES.tokens, { name: "a successor" });
    expect(successor.status).toBe(403);
    const removal = await send(auth, "DELETE", `${REST_ROUTES.tokens}/${token.id}`);
    expect(removal.status).toBe(403);
    expect((await listed(alice)).some((item) => item.id === token.id)).toBe(true);

    const elsewhere = await send(
      { cookie: alice, origin: "https://evil.test" },
      "POST",
      REST_ROUTES.tokens,
      { name: "planted" },
    );
    expect(elsewhere.status).toBe(403);
    expect(await errorOf(elsewhere)).toBe("auth.forbidden_origin");
    expect((await h.request(REST_ROUTES.tokens)).status).toBe(401);
  });

  it("are bounded in name, in days, and in how many a person holds", async () => {
    for (const body of [
      { name: " " },
      { name: "n".repeat(MAX_TOKEN_NAME_LENGTH + 1) },
      { name: `a${String.fromCodePoint(0x200b)}b` },
      { name: "ok", expiresInDays: 0 },
      { name: "ok", expiresInDays: MAX_TOKEN_DAYS + 1 },
      { name: "ok", expiresInDays: "never" },
      {},
    ]) {
      const response = await send(alice, "POST", REST_ROUTES.tokens, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await errorOf(response)).toBe("request.invalid");
    }
    const carol = await h.signIn("carol");
    for (let n = 0; n < MAX_TOKENS_PER_PERSON; n += 1) {
      await make(carol, { name: `token ${n}` });
    }
    const oneMore = await send(carol, "POST", REST_ROUTES.tokens, { name: "one too many" });
    expect(oneMore.status).toBe(409);
    expect(await errorOf(oneMore)).toBe("token.too_many");
    expect(await listed(carol)).toHaveLength(MAX_TOKENS_PER_PERSON);
  });
});

describe("connecting an agent", () => {
  const begin = (agent: string) =>
    sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, { agent }, 201);
  const claim = (secret: string) => send({}, "POST", CLAIM_PATH, { secret });

  const from = (peer: string) =>
    h.request(
      REST_ROUTES.connect,
      { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ agent: "an agent" }) },
      { peer },
    );

  /** Forgets every request there is: what a test before left is no part of a full room. */
  const nobodyAsks = () => drizzleOf(h.database).delete(connectRequests);
  const begunFrom = async (peer: string) => {
    const begun = await from(peer);
    expect(begun.status).toBe(201);
    return restConnectionSchema.parse(await begun.json());
  };
  /** Claims what is approved, and takes the token away again. */
  const takenUp = async (secret: string): Promise<void> => {
    const kept = await claim(secret);
    expect(kept.status).toBe(200);
    const connected = restClaimSchema.parse(await kept.json());
    if (connected.status !== "connected") {
      throw new Error("expected the token");
    }
    const removed = await send(bob, "DELETE", `${REST_ROUTES.tokens}/${connected.token.id}`);
    expect(removed.status).toBe(204);
  };

  it("holds a hundred requests, all of them one office's where nobody else asks, the oldest not yet approved making way (ADR-0047)", async () => {
    await nobodyAsks();
    const oldest = await begunFrom("203.0.113.7");
    // Approved, it takes nobody's room, and stays whatever comes after it: it is about to be claimed.
    const approved = await begunFrom("203.0.113.7");
    const approve = await send(bob, "POST", connectPath(approved.code, "approve"), {
      name: "kept",
      expiresInDays: 30,
    });
    expect(approve.status).toBe(200);
    for (let made = 1; made < MAX_WAITING; made += 1) {
      await begunFrom("203.0.113.7");
    }
    expect((await claim(oldest.secret)).status).toBe(202);
    await begunFrom("203.0.113.7");
    expect(await errorOf(await claim(oldest.secret))).toBe("connect.not_found");
    await takenUp(approved.secret);
  });

  it("keeps one that is approved at the moment it would make way", async () => {
    await nobodyAsks();
    const oldest = await begunFrom("203.0.113.7");
    for (let made = 1; made < MAX_WAITING; made += 1) {
      await begunFrom("203.0.113.7");
    }
    const bobs = await idOf(bob);
    let begins: Promise<unknown> | undefined;
    await drizzleOf(h.database).transaction(async (tx) => {
      await tx
        .update(connectRequests)
        .set({ approvedAt: new Date(), approvedById: bobs, name: "kept" })
        .where(eq(connectRequests.code, oldest.code));
      // It read the oldest as nobody's yet, and waits for this to end before it takes it away.
      begins = begunFrom("203.0.113.7");
      await expect
        .poll(
          async () =>
            (
              await drizzleOf(h.database).execute<{ waiting: number }>(
                sql`select count(*)::int as waiting from pg_stat_activity
                    where datname = current_database() and wait_event_type = 'Lock'`,
              )
            ).rows[0]?.waiting,
          { timeout: 10_000 },
        )
        .toBe(1);
    });
    await begins;
    await takenUp(oldest.secret);
  });

  it("counts the connections a person approved against them alone", async () => {
    await nobodyAsks();
    const alices = await idOf(alice);
    for (let n = 0; n < MAX_APPROVED_PER_PERSON; n += 1) {
      await begunFrom("203.0.113.7");
    }
    await drizzleOf(h.database)
      .update(connectRequests)
      .set({ approvedAt: new Date(), approvedById: alices, name: "an agent" });
    const { code, secret } = await begunFrom("203.0.113.7");
    expect((await send(alice, "POST", connectPath(code, "approve"), { name: "hers" })).status).toBe(
      429,
    );
    expect((await send(bob, "POST", connectPath(code, "approve"), { name: "his" })).status).toBe(
      200,
    );
    await takenUp(secret);
    await nobodyAsks();
  });

  it("lets a person's connection begin, wait and be claimed however many a stranger begins, from one line or from a network of their own", async () => {
    // Ten addresses of what any line is handed, ten times each: they would be all there are.
    for (let n = 0; n < MAX_WAITING; n += 1) {
      expect((await from(`2001:db8:77:1::${(n % 10) + 1}`)).status).toBe(201);
    }
    const early = await from("203.0.113.200");
    expect(early.status).toBe(201);
    // And as many networks as a hosted machine is handed, each with one.
    const flood = async (first: number) => {
      for (let n = first; n < first + 2 * MAX_WAITING; n += 1) {
        expect((await from(`2001:db8:78:${n.toString(16)}::1`)).status).toBe(201);
      }
    };
    await flood(0);
    const late = await from("203.0.113.201");
    expect(late.status).toBe(201);
    await flood(2 * MAX_WAITING);
    for (const begun of [early, late]) {
      const { code, secret } = restConnectionSchema.parse(await begun.json());
      expect((await claim(secret)).status).toBe(202);
      const approved = await send(bob, "POST", connectPath(code, "approve"), { name: code });
      expect(approved.status).toBe(200);
      const claimed = restClaimSchema.parse(await (await claim(secret)).json());
      if (claimed.status !== "connected") {
        throw new Error("expected the token");
      }
      const removed = await send(bob, "DELETE", `${REST_ROUTES.tokens}/${claimed.token.id}`);
      expect(removed.status).toBe(204);
    }
  });

  it("is begun by nobody, approved by a person signed in, claimed once with the secret, and acts as the approver", async () => {
    const connection = await begin("  Claude Code on the laptop  ");
    expect(connection.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(connection.url).toBe(`${SIGN_IN_URL}/connect/${connection.code}`);
    expect(connection.secret).toMatch(/^cns_c_[\w-]{40,}$/);
    expect(connection.interval).toBeGreaterThan(0);
    expect(new Date(connection.expiresAt).getTime()).toBeGreaterThan(Date.now());
    // Nobody approved yet: the command waits.
    const waiting = await claim(connection.secret);
    expect(waiting.status).toBe(202);
    expect(restClaimSchema.parse(await waiting.json())).toMatchObject({ status: "pending" });
    // The page shows what asks to a person signed in, however they typed the code; nobody else.
    expect((await h.request(connectPath(connection.code))).status).toBe(401);
    expect(
      await readAs(
        restConnectRequestSchema,
        bob,
        connectPath(connection.code.toLowerCase().replace("-", "")),
      ),
    ).toMatchObject({
      code: connection.code,
      agent: "Claude Code on the laptop",
      approved: false,
    });
    expect(
      (
        await sendAs(
          restConnectRequestSchema,
          bob,
          "POST",
          connectPath(connection.code, "approve"),
          {
            name: "Claude Code",
            expiresInDays: 7,
          },
          200,
        )
      ).approved,
    ).toBe(true);
    const again = await send(bob, "POST", connectPath(connection.code, "approve"), {
      name: "Again",
    });
    expect(await errorOf(again)).toBe("connect.approved");
    // The claim gets the token once, made now for Bob; then nothing is left to find.
    const handed = await claim(connection.secret);
    expect(handed.status).toBe(200);
    const result = restClaimSchema.parse(await handed.json());
    if (result.status !== "connected") {
      throw new Error("expected the token");
    }
    expect(result.token.name).toBe("Claude Code");
    expect(result.secret).toMatch(/^cns_t_/);
    expect(
      new Date(result.token.expiresAt ?? 0).getTime() - new Date(result.token.createdAt).getTime(),
    ).toBe(7 * 86_400_000);
    expect((await claim(connection.secret)).status).toBe(404);
    expect((await get(bob, connectPath(connection.code))).status).toBe(404);
    expect(await readAs(restMeSchema, bearer(result.secret), REST_ROUTES.me)).toMatchObject({
      person: { login: "bob" },
      agent: result.token.name,
    });
    // Bob's token goes again, so that the tokens' own tests find what they expect.
    expect((await send(bob, "DELETE", `${REST_ROUTES.tokens}/${result.token.id}`)).status).toBe(
      204,
    );
  });

  it("is denied by the person, refused with a token or from elsewhere, and not found when it is nothing", async () => {
    const denied = await begin("Codex on a server");
    expect((await send(alice, "POST", connectPath(denied.code, "deny"))).status).toBe(204);
    expect(await errorOf(await claim(denied.secret))).toBe("connect.not_found");
    expect(await errorOf(await get(alice, connectPath("ZZZZ-ZZZZ")))).toBe("connect.not_found");
    expect(await errorOf(await get(alice, connectPath("not-a-code")))).toBe("connect.not_found");
    expect(await errorOf(await claim("cns_c_nothing"))).toBe("connect.not_found");
    expect(await errorOf(await claim("cns_t_wrong-kind"))).toBe("connect.not_found");
    const unnamed = await send({}, "POST", REST_ROUTES.connect, { agent: "" });
    expect(unnamed.status).toBe(400);
    // Approving is a person's own doing: never with a token, never from elsewhere.
    const pending = await begin("Claude Code elsewhere");
    const made = await sendAs(restTokenCreatedSchema, alice, "POST", REST_ROUTES.tokens, {
      name: "a connecting agent",
    });
    const byToken = await send(bearer(made.secret), "POST", connectPath(pending.code, "approve"), {
      name: "x",
    });
    expect(await errorOf(byToken)).toBe("auth.session_required");
    const elsewhere = await send(
      { cookie: alice, origin: "https://evil.test" },
      "POST",
      connectPath(pending.code, "approve"),
      { name: "x" },
    );
    expect(await errorOf(elsewhere)).toBe("auth.forbidden_origin");
    expect((await send(alice, "POST", connectPath(pending.code, "deny"))).status).toBe(204);
    expect((await send(alice, "DELETE", `${REST_ROUTES.tokens}/${made.token.id}`)).status).toBe(
      204,
    );
  });

  it("lasts a quarter of an hour, and says when and where it was made, the command that made it, and whether that is the address the person asks from (ADR-0240)", async () => {
    const proxied = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      proxy: {
        trustedProxies: [{ address: "10.0.0.0", prefix: 8, family: "ipv4" }],
        clientIpHeader: PROXY_HEADER_PRESETS.cloudflare.address,
        clientPlaceHeaders: PROXY_HEADER_PRESETS.cloudflare,
      },
    });
    const on = apiOf(proxied);
    const PROXY = { peer: "10.0.0.2" };
    const person = await proxied.signIn("bob");
    const asked = async (headers: Record<string, string>) => {
      const response = await proxied.request(
        REST_ROUTES.connect,
        {
          method: "POST",
          headers: { ...JSON_HEADERS, ...headers },
          body: JSON.stringify({ agent: "Claude Code on a server" }),
        },
        PROXY,
      );
      expect(response.status).toBe(201);
      return restConnectionSchema.parse(await response.json());
    };
    const seen = async (code: string, from: Record<string, string>) => {
      const response = await proxied.request(
        connectPath(code),
        { headers: { cookie: person, ...from } },
        PROXY,
      );
      expect(response.status).toBe(200);
      return restConnectRequestSchema.parse(await response.json());
    };
    const fromSeoul = {
      "cf-connecting-ip": "203.0.113.7",
      "cf-ipcountry": "KR",
      "cf-region": "Seoul",
      "cf-ipcity": "Seoul",
    };
    const connection = await asked({
      ...fromSeoul,
      "user-agent": `skillcdn-console/${HARNESS_VERSION} (cli; node 24.11.0; linux)`,
    });
    const lasts = new Date(connection.expiresAt).getTime() - Date.now();
    expect(lasts).toBeGreaterThan(14 * 60_000);
    expect(lasts).toBeLessThanOrEqual(15 * 60_000);
    // Seen from the same address: it says so; from another, it says that.
    const here = await seen(connection.code, { "cf-connecting-ip": "203.0.113.7" });
    expect(here).toMatchObject({
      from: { address: "203.0.113.7", country: "KR", region: "Seoul", city: "Seoul" },
      command: { version: HARNESS_VERSION, platform: "Linux" },
      sameAddress: true,
    });
    expect(new Date(here.createdAt).getTime()).toBeLessThanOrEqual(Date.now());
    expect((await seen(connection.code, { "cf-connecting-ip": "198.51.100.4" })).sameAddress).toBe(
      false,
    );
    // Anything else that asked names no command; and where a request came from nowhere the
    // console could tell, nothing is said of the address either.
    const other = await asked({ ...fromSeoul, "user-agent": "curl/8.10.1" });
    expect((await seen(other.code, fromSeoul)).command).toBeNull();
    const unplaced = await on.sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "An agent",
    });
    expect(await seen(unplaced.code, fromSeoul)).toMatchObject({
      from: { address: null, country: null, region: null, city: null },
      command: null,
      sameAddress: null,
    });
    // The page's answer to an approval says the same.
    const approved = await proxied.request(
      connectPath(connection.code, "approve"),
      {
        method: "POST",
        headers: { ...fromPages(person), ...JSON_HEADERS, ...fromSeoul },
        body: JSON.stringify({ name: "Claude Code", expiresInDays: 1 }),
      },
      PROXY,
    );
    expect(restConnectRequestSchema.parse(await approved.json())).toMatchObject({
      approved: true,
      sameAddress: true,
    });
    for (const code of [other.code, unplaced.code]) {
      expect((await on.send(person, "POST", connectPath(code, "deny"))).status).toBe(204);
    }
  });

  it("lets an administrator see and disconnect anyone's agents, and nobody else", async () => {
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
    });
    const on = apiOf(named);
    const admin = await named.signIn("alice");
    const member = await named.signIn("bob");
    const bobId = (await on.readAs(restMeSchema, member, REST_ROUTES.me)).person?.id;
    const aliceId = (await on.readAs(restMeSchema, admin, REST_ROUTES.me)).person?.id;
    if (bobId === undefined || aliceId === undefined) {
      throw new Error("expected both people");
    }
    const made = await on.sendAs(restTokenCreatedSchema, member, "POST", REST_ROUTES.tokens, {
      name: "Bob's agent",
    });
    expect(
      (await on.readAs(restTokensSchema, admin, personTokensPath(bobId))).items.map(
        (item) => item.id,
      ),
    ).toContain(made.token.id);
    const byMember = await on.get(member, personTokensPath(aliceId));
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const nobody = await on.get(admin, personTokensPath("0199c4d8-0000-7000-8000-00000000dead"));
    expect(await errorOf(nobody)).toBe("person.not_found");
    const removed = await on.send(admin, "DELETE", personTokensPath(bobId, made.token.id));
    expect(removed.status).toBe(204);
    expect(
      (await on.readAs(restTokensSchema, admin, personTokensPath(bobId))).items.map(
        (item) => item.id,
      ),
    ).not.toContain(made.token.id);
    // Bob's token is gone for Bob too; the agent that held it is nobody.
    expect((await on.readAs(restMeSchema, bearer(made.secret), REST_ROUTES.me)).person).toBeNull();
  });

  it("gives tokens that expire within what the organization requires, wherever one is made", async () => {
    const bounded = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      tokenDaysAtMost: 30,
    });
    const on = apiOf(bounded);
    const cookie = await bounded.signIn("alice");
    const me = await on.readAs(restMeSchema, cookie, REST_ROUTES.me);
    expect(me.workspace.tokenDaysAtMost).toBe(30);
    const make = (body: unknown) => on.send(cookie, "POST", REST_ROUTES.tokens, body);
    expect(await errorOf(await make({ name: "forever", expiresInDays: null }))).toBe(
      "token.expiry_at_most",
    );
    expect(await errorOf(await make({ name: "long", expiresInDays: 60 }))).toBe(
      "token.expiry_at_most",
    );
    expect(await errorOf(await make({ name: "the default" }))).toBe("token.expiry_at_most");
    const made = await make({ name: "fits", expiresInDays: 30 });
    expect(made.status).toBe(201);
    const token = restTokenCreatedSchema.parse(await made.json());
    expect(
      (await on.send(cookie, "DELETE", `${REST_ROUTES.tokens}/${token.token.id}`)).status,
    ).toBe(204);
    // Approving a connection is bounded the same way.
    const begun = await on.sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "an agent",
    });
    const approve = await on.send(cookie, "POST", connectPath(begun.code, "approve"), {
      name: "an agent",
      expiresInDays: null,
    });
    expect(await errorOf(approve)).toBe("token.expiry_at_most");
    expect((await on.send(cookie, "POST", connectPath(begun.code, "deny"))).status).toBe(204);
  });
});
