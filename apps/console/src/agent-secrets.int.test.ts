import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  MAX_AGENT_SECRET_BYTES,
  REST_ROUTES,
  restAgentSchema,
  restAgentSecretAccessesSchema,
  restAgentSecretSchema,
  restAgentSecretsSchema,
  restAgentSecretValueSchema,
  restClaimSchema,
  restConnectionSchema,
  restErrorSchema,
  restEventsSchema,
  restMeSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { agentSecrets, agentSignals } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// An agent account's secret store (ADR-0087): the account reads, writes and removes its own, on a
// session of its own; a supervisor seeds one write-only and removes one, and never reads a
// value; every access is on the account's record, by name. On a database of its own.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let bob: string;
let mira: string;
let miraId: string;
let bobId: string;
/** The secret of Mira's command, signed in as the account itself. */
let command: string;

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const get = (headers: Record<string, string>, path: string) => h.request(path, { headers });
const send = (headers: Record<string, string>, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...headers, ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const own = (name?: string) =>
  name === undefined ? agentPath("me", "secrets") : agentPath("me", "secrets", name);
const theirs = (name?: string) =>
  name === undefined ? agentPath("mira", "secrets") : agentPath("mira", "secrets", name);

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice"],
    listed: ["alice", "bob", "dana", "eli", "gus"],
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  bobId =
    restMeSchema.parse(await (await get({ cookie: bob }, REST_ROUTES.me)).json()).person?.id ?? "";
  await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
  const made = await send(fromPages(alice), "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "carol",
    handle: "mira",
    name: "Mira",
  });
  miraId = restAgentSchema.parse(await made.json()).person.id;
  mira = await h.signIn("carol");
  // Its command, signed in as the account itself.
  const begun = await send({}, "POST", REST_ROUTES.connect, { agent: "console", as: "self" });
  const connection = restConnectionSchema.parse(await begun.json());
  await send(fromPages(mira), "POST", connectPath(connection.code, "approve"));
  const claim = restClaimSchema.parse(
    await (await send({}, "POST", CLAIM_PATH, { secret: connection.secret })).json(),
  );
  command = claim.status === "signed_in" ? claim.secret : "";
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("an agent account's secret store (ADR-0087)", () => {
  it("keeps what the account sets, sealed, and answers the value to the account alone", async () => {
    const kept = await send(bearer(command), "PUT", own("git.token"), {
      value: "not-a-real-token-1",
      expiresOn: "2027-11-10",
    });
    expect(kept.status).toBe(200);
    const secret = restAgentSecretSchema.parse(await kept.json());
    expect(secret).toMatchObject({ name: "git.token", seeded: false, expiresOn: "2027-11-10" });
    expect(JSON.stringify(secret)).not.toContain("not-a-real");
    // The names, with no value; and the value on the one route that reads it.
    const listed = restAgentSecretsSchema.parse(await (await get(bearer(command), own())).json());
    expect(listed.items.map((item) => item.name)).toEqual(["git.token"]);
    const read = await get(bearer(command), own("git.token"));
    expect(read.headers.get("cache-control")).toBe("no-store");
    expect(restAgentSecretValueSchema.parse(await read.json())).toMatchObject({
      name: "git.token",
      value: "not-a-real-token-1",
      expiresOn: "2027-11-10",
    });
    // In the account's browser too, which is a session of its own; a change comes from its pages.
    expect((await get({ cookie: mira }, own("git.token"))).status).toBe(200);
    expect((await send({ cookie: mira }, "PUT", own("x"), { value: "y" })).status).toBe(403);
    // What the database holds is sealed: neither the value nor anything that reads as it.
    const [row] = await drizzleOf(testDatabase.database)
      .select({ sealed: agentSecrets.sealed })
      .from(agentSecrets)
      .where(eq(agentSecrets.personId, miraId));
    expect(row?.sealed).toMatch(/^v1\./);
    expect(row?.sealed).not.toContain("not-a-real");
    // Set again, it is the new value, with no day where none is said.
    const again = await send(bearer(command), "PUT", own("git.token"), { value: "second" });
    expect(restAgentSecretSchema.parse(await again.json()).expiresOn).toBeNull();
    expect(
      restAgentSecretValueSchema.parse(await (await get(bearer(command), own("git.token"))).json())
        .value,
    ).toBe("second");
    // Nothing of it is on the board's feed.
    const events = restEventsSchema.parse(
      await (await get({ cookie: alice }, `${REST_ROUTES.events}?after=0`)).json(),
    ).items;
    expect(JSON.stringify(events)).not.toContain("git.token");
  });

  it("is the account's own: not a person's, and not what a token the account made reads", async () => {
    // A person has no store; an agent account's is read on a session of its own.
    const person = await get({ cookie: bob }, own());
    expect(person.status).toBe(404);
    expect(await errorOf(person)).toBe("agent.not_found");
    expect((await get({}, own())).status).toBe(401);
    const made = await send(fromPages(mira), "POST", REST_ROUTES.tokens, { name: "a helper" });
    const token = restTokenCreatedSchema.parse(await made.json()).secret;
    for (const [method, path, body] of [
      ["GET", own(), undefined],
      ["GET", own("git.token"), undefined],
      ["PUT", own("git.token"), { value: "stolen" }],
      ["DELETE", own("git.token"), undefined],
    ] as const) {
      const refused = await send(bearer(token), method, path, body);
      expect(refused.status, `${method} ${path}`).toBe(403);
      expect(await errorOf(refused)).toBe("secret.own_session");
    }
    expect(
      restAgentSecretValueSchema.parse(await (await get(bearer(command), own("git.token"))).json())
        .value,
    ).toBe("second");
  });

  it("is seeded write-only by a supervisor, who removes one and never reads a value", async () => {
    // Bob is no supervisor yet: he reads the account as a member and keeps nothing of its store.
    const beside = await send(fromPages(bob), "PUT", theirs("mail.password"), { value: "x" });
    expect(beside.status).toBe(403);
    expect(await errorOf(beside)).toBe("auth.forbidden");
    expect((await get({ cookie: bob }, theirs())).status).toBe(403);
    await send(fromPages(alice), "PATCH", `${REST_ROUTES.people}/${miraId}`, { managerId: bobId });

    // Its manager seeds one, on the pages or through an agent of their own (ADR-0021).
    const seeded = await send(fromPages(bob), "PUT", theirs("mail.password"), {
      value: "first-password",
    });
    expect(seeded.status).toBe(200);
    expect(restAgentSecretSchema.parse(await seeded.json())).toMatchObject({
      name: "mail.password",
      seeded: true,
    });
    const made = await send(fromPages(bob), "POST", REST_ROUTES.tokens, { name: "Claude Code" });
    const bobsAgent = restTokenCreatedSchema.parse(await made.json()).secret;
    expect(
      (await send(bearer(bobsAgent), "PUT", theirs("os.password"), { value: "pw" })).status,
    ).toBe(200);
    // The names, for a supervisor; no route of theirs answers a value.
    const names = restAgentSecretsSchema.parse(await (await get({ cookie: bob }, theirs())).json());
    expect(names.items.map((item) => [item.name, item.seeded])).toEqual([
      ["git.token", false],
      ["mail.password", true],
      ["os.password", true],
    ]);
    expect(JSON.stringify(names)).not.toContain("first-password");
    const value = await get({ cookie: bob }, theirs("mail.password"));
    expect(value.status).toBe(404);
    // The account reads what was handed to it.
    expect(
      restAgentSecretValueSchema.parse(
        await (await get(bearer(command), own("mail.password"))).json(),
      ),
    ).toMatchObject({ value: "first-password", seeded: true });
    // Removed by a supervisor, or by the account; one that is not there is not found.
    expect((await send(fromPages(alice), "DELETE", theirs("os.password"))).status).toBe(204);
    expect((await send(fromPages(alice), "DELETE", theirs("os.password"))).status).toBe(404);
    expect((await send(bearer(command), "DELETE", own("mail.password"))).status).toBe(204);
    expect((await get(bearer(command), own("mail.password"))).status).toBe(404);
  });

  it("writes every access on the account's record, by name, with who did it and through which agent", async () => {
    const page = restAgentSecretAccessesSchema.parse(
      await (await get({ cookie: bob }, agentPath("mira", "secret-accesses"))).json(),
    );
    expect(page.more).toBe(false);
    // How many, every page of it, for the page to say what is left (ADR-0275).
    expect(page.total).toBe(11);
    // The newest first: what happened above, one line each, and no value anywhere.
    expect(
      page.items.map((line) => [line.name, line.action, line.by?.login, line.agent, line.seeded]),
    ).toEqual([
      ["mail.password", "removed", "carol", null, false],
      ["os.password", "removed", "Alice", null, true],
      ["mail.password", "read", "carol", null, true],
      ["os.password", "set", "bob", "Claude Code", true],
      ["mail.password", "set", "bob", null, true],
      ["git.token", "read", "carol", null, false],
      ["git.token", "read", "carol", null, false],
      ["git.token", "set", "carol", null, false],
      ["git.token", "read", "carol", null, false],
      ["git.token", "read", "carol", null, false],
      ["git.token", "set", "carol", null, false],
    ]);
    expect(JSON.stringify(page)).not.toMatch(/not-a-real|first-password|second/);
    // A page at a time, from before a line on.
    const first = restAgentSecretAccessesSchema.parse(
      await (await get({ cookie: bob }, `${agentPath("mira", "secret-accesses")}?limit=2`)).json(),
    );
    expect(first.items).toHaveLength(2);
    expect(first.more).toBe(true);
    expect(first.total).toBe(11);
    const next = restAgentSecretAccessesSchema.parse(
      await (
        await get(
          { cookie: bob },
          `${agentPath("mira", "secret-accesses")}?limit=2&before=${first.items.at(-1)?.id}`,
        )
      ).json(),
    );
    expect(next.items.map((line) => line.action)).toEqual(["read", "set"]);
    // A page from before a line counts what is from there on: it and every older one.
    expect(next.total).toBe(9);
    // For its supervisors alone; the account does not read its own record here.
    expect((await get({ cookie: mira }, agentPath("mira", "secret-accesses"))).status).toBe(403);
    for (const query of ["?limit=0", "?limit=201", "?before=x"]) {
      expect(
        (await get({ cookie: bob }, `${agentPath("mira", "secret-accesses")}${query}`)).status,
        query,
      ).toBe(400);
    }
  });

  it("bounds a name, a value and how many an account keeps, and never says a value back", async () => {
    for (const name of ["Git.Token", ".hidden", "a b", "x".repeat(65), "trailing."]) {
      const refused = await send(bearer(command), "PUT", own(name), { value: "v" });
      expect(refused.status, name).toBe(400);
    }
    const large = await send(bearer(command), "PUT", own("large"), {
      // Three bytes a character: as many as half the bound is more bytes than the bound.
      value: String.fromCodePoint(0xac00).repeat(MAX_AGENT_SECRET_BYTES / 2),
    });
    expect(large.status).toBe(400);
    expect(await errorOf(large)).toBe("secret.too_large");
    const unsaid = await send(bearer(command), "PUT", own("unsaid"), {
      value: "",
      expiresOn: "soon",
    });
    expect(unsaid.status).toBe(400);
    expect(JSON.stringify(await unsaid.json())).not.toContain("soon");
    // A value that fits to the byte is kept, and comes back whole.
    const fits = "x".repeat(MAX_AGENT_SECRET_BYTES);
    expect((await send(bearer(command), "PUT", own("fits"), { value: fits })).status).toBe(200);
    expect(
      restAgentSecretValueSchema.parse(await (await get(bearer(command), own("fits"))).json())
        .value,
    ).toBe(fits);
  });

  it("opens a value only for the account and the name it was sealed for", async () => {
    await send(bearer(command), "PUT", own("a"), { value: "of a" });
    await send(bearer(command), "PUT", own("b"), { value: "of b" });
    // A row's sealed value written over another's, as only whoever holds the database could:
    // it opens for nobody, and the account is told to set it again.
    const table = drizzleOf(testDatabase.database);
    const rows = await table
      .select({ name: agentSecrets.name, sealed: agentSecrets.sealed })
      .from(agentSecrets)
      .where(eq(agentSecrets.personId, miraId));
    const sealedOfA = rows.find((row) => row.name === "a")?.sealed ?? "";
    await table.update(agentSecrets).set({ sealed: sealedOfA }).where(eq(agentSecrets.name, "b"));
    const moved = await get(bearer(command), own("b"));
    expect(moved.status).toBe(409);
    expect(await errorOf(moved)).toBe("secret.unreadable");
    expect(
      restAgentSecretValueSchema.parse(await (await get(bearer(command), own("a"))).json()).value,
    ).toBe("of a");
  });

  it("is seeded by each of its supervisors and by nobody else, a file's text kept whole with the day it ends on (ADR-0184)", async () => {
    const idOf = async (cookie: string) =>
      restMeSchema.parse(await (await get({ cookie }, REST_ROUTES.me)).json()).person?.id ?? "";
    const reportsTo = (who: string, manager: string) =>
      send(fromPages(alice), "PATCH", `${REST_ROUTES.people}/${who}`, { managerId: manager });
    // Bob is Mira's manager, and Dana is Bob's. Juno, an agent account, reports to Mira, and Eli
    // to Juno; Gus stands nowhere in the line.
    const dana = await h.signIn("dana");
    const eli = await h.signIn("eli");
    const gus = await h.signIn("gus");
    const danaId = await idOf(dana);
    expect((await reportsTo(bobId, danaId)).status).toBe(200);
    const made = await send(fromPages(alice), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-juno",
      handle: "juno",
      name: "Juno",
      project: "ops",
      managerId: miraId,
    });
    const junoId = restAgentSchema.parse(await made.json()).person.id;
    const juno = await h.signIn("acme-juno");
    expect((await reportsTo(await idOf(eli), junoId)).status).toBe(200);

    // What the page sends of a file a person chose: its text whole, every line of it and what
    // stands between them, with the day the value ends on.
    const env = ["API_URL=https://example.test", "API_KEY=not-a-real-key", "", "# kept as it is"]
      .join("\n")
      .concat("\twith a tab");
    const seeds = async (cookie: string, name: string) => {
      const seeded = await send(fromPages(cookie), "PUT", theirs(name), {
        value: env,
        expiresOn: "2027-06-30",
      });
      const body = await seeded.text();
      // Never the value back, to whoever seeded it or was refused.
      expect(body, name).not.toContain("not-a-real-key");
      return { status: seeded.status, body };
    };
    // The manager, the manager's manager, and an administrator outside the line.
    for (const [who, cookie] of [
      ["bob", bob],
      ["dana", dana],
      ["alice", alice],
    ] as const) {
      const seeded = await seeds(cookie, `env.${who}`);
      expect(seeded.status, who).toBe(200);
      expect(restAgentSecretSchema.parse(JSON.parse(seeded.body)), who).toMatchObject({
        name: `env.${who}`,
        seeded: true,
        expiresOn: "2027-06-30",
      });
      expect(
        restAgentSecretValueSchema.parse(
          await (await get(bearer(command), own(`env.${who}`))).json(),
        ),
        who,
      ).toMatchObject({ value: env, seeded: true, expiresOn: "2027-06-30" });
    }
    // An administrator who stands in the line seeds as one outside it does.
    expect((await reportsTo(danaId, await idOf(alice))).status).toBe(200);
    expect((await seeds(alice, "env.inline")).status).toBe(200);
    // Whoever supervises it not is refused, and nothing is kept: a member outside the line, its
    // own report, its report's report, and the account itself by its supervisors' route.
    for (const [who, cookie] of [
      ["gus", gus],
      ["juno", juno],
      ["eli", eli],
      ["mira", mira],
    ] as const) {
      const refused = await seeds(cookie, `not.${who}`);
      expect(refused.status, who).toBe(403);
      expect(restErrorSchema.parse(JSON.parse(refused.body)).error.code, who).toBe(
        "auth.forbidden",
      );
    }
    const kept = restAgentSecretsSchema.parse(await (await get({ cookie: bob }, theirs())).json());
    expect(kept.items.filter((item) => item.name.startsWith("not."))).toEqual([]);
    // A change on a browser's session comes from the console's own pages, a supervisor's too.
    expect(
      (await send({ cookie: bob }, "PUT", theirs("env.elsewhere"), { value: env })).status,
    ).toBe(403);
  });

  it("tells the account of a secret a supervisor put in, changed or took out, by a wake of the console's own: who, the name and the day, never the value (ADR-0196)", async () => {
    const signalsOf = (accountId: string) =>
      drizzleOf(testDatabase.database)
        .select({
          source: agentSignals.source,
          kind: agentSignals.kind,
          key: agentSignals.key,
          text: agentSignals.text,
          byId: agentSignals.byId,
        })
        .from(agentSignals)
        .where(eq(agentSignals.personId, accountId))
        .orderBy(asc(agentSignals.number));
    const told = async () => (await signalsOf(miraId)).length;
    const last = async () => (await signalsOf(miraId)).at(-1);
    const first = ["first", "value", "nobody", "is", "told"].join("-");
    const second = ["second", "value", "nobody", "is", "told"].join("-");

    // Its manager puts one in, with the day the value ends on: one wake, of the console's own.
    const before = await told();
    const put = await send(fromPages(bob), "PUT", theirs("api.key"), {
      value: first,
      expiresOn: "2027-03-31",
    });
    expect(put.status).toBe(200);
    expect(await told()).toBe(before + 1);
    expect(await last()).toEqual({
      source: "console",
      kind: "wake",
      key: "secret-seed:api.key",
      byId: null,
      text: "@bob, a supervisor of yours, put a secret in your store, under the name api.key; its value ends on 2027-03-31. Into a page's field it goes by fill_secret, never by your reading it; anywhere else, read it: console secret api.key",
    });

    // The value of one that is there is changed, through an agent of the administrator's own:
    // told as a change, by the person, and with no day where none was said.
    const made = await send(fromPages(alice), "POST", REST_ROUTES.tokens, { name: "Claude Code" });
    const alicesAgent = restTokenCreatedSchema.parse(await made.json()).secret;
    const changed = await send(bearer(alicesAgent), "PUT", theirs("api.key"), { value: second });
    expect(changed.status).toBe(200);
    expect(await told()).toBe(before + 2);
    expect(await last()).toMatchObject({
      source: "console",
      kind: "wake",
      key: "secret-seed:api.key",
      byId: null,
      text: "@Alice, a supervisor of yours, changed the value of your secret api.key. Into a page's field it goes by fill_secret, never by your reading it; anywhere else, read it again: console secret api.key",
    });
    // What the account reads is the value last set; what it was told names neither.
    expect(
      restAgentSecretValueSchema.parse(await (await get(bearer(command), own("api.key"))).json())
        .value,
    ).toBe(second);

    // An agent account that administers seeds as an administrator does (ADR-0180), and is named
    // as the account it is. Its own store is no supervisor's, its own neither.
    const juno = await h.signIn("acme-juno");
    const junoId =
      restMeSchema.parse(await (await get({ cookie: juno }, REST_ROUTES.me)).json()).person?.id ??
      "";
    expect(
      (await send(fromPages(alice), "PATCH", `${REST_ROUTES.people}/${junoId}`, { role: "admin" }))
        .status,
    ).toBe(200);
    try {
      const byJuno = await send(fromPages(juno), "PUT", theirs("api.other"), { value: first });
      expect(byJuno.status).toBe(200);
      expect((await last())?.text).toBe(
        "The agent account @juno, a supervisor of yours, put a secret in your store, under the name api.other. Into a page's field it goes by fill_secret, never by your reading it; anywhere else, read it: console secret api.other",
      );
      const junoTold = (await signalsOf(junoId)).length;
      const itself = await send(fromPages(juno), "PUT", agentPath("juno", "secrets", "x"), {
        value: first,
      });
      expect(itself.status).toBe(403);
      expect((await signalsOf(junoId)).length).toBe(junoTold);
    } finally {
      await send(fromPages(alice), "PATCH", `${REST_ROUTES.people}/${junoId}`, { role: "member" });
    }

    // Whoever supervises the account not is refused and tells it nothing; what the account sets
    // and removes itself is told to nobody.
    const quiet = await told();
    const gus = await h.signIn("gus");
    expect((await send(fromPages(gus), "PUT", theirs("api.key"), { value: first })).status).toBe(
      403,
    );
    expect((await send(fromPages(gus), "DELETE", theirs("api.key"))).status).toBe(403);
    expect((await send(bearer(command), "PUT", own("its.own"), { value: first })).status).toBe(200);
    expect((await send(bearer(command), "DELETE", own("its.own"))).status).toBe(204);
    expect(await told()).toBe(quiet);

    // One taken out by a supervisor is told, once; one that was not there tells nobody.
    expect((await send(fromPages(bob), "DELETE", theirs("api.key"))).status).toBe(204);
    expect(await told()).toBe(quiet + 1);
    expect(await last()).toEqual({
      source: "console",
      kind: "wake",
      key: "secret-removed:api.key",
      byId: null,
      text: "@bob, a supervisor of yours, took your secret api.key out of your store. console secret api.key answers none from now on.",
    });
    expect((await send(fromPages(bob), "DELETE", theirs("api.key"))).status).toBe(404);
    expect(await told()).toBe(quiet + 1);

    // Nothing the account was ever sent holds a value.
    const everything = JSON.stringify(await signalsOf(miraId));
    for (const value of [first, second, "first-password", "not-a-real-key"]) {
      expect(everything).not.toContain(value);
    }
  });

  it("keeps the host a secret belongs to, said by the account alone, through a new value and until the secret is removed (ADR-0208)", async () => {
    const host = (name: string) => `${own(name)}/host`;
    await send(bearer(command), "PUT", own("site.password"), { value: "a-first-value" });
    const readBack = async () =>
      restAgentSecretValueSchema.parse(
        await (await get(bearer(command), own("site.password"))).json(),
      );
    // None until the account says one.
    expect((await readBack()).host).toBeNull();
    const accesses = async () =>
      restAgentSecretAccessesSchema
        .parse(
          await (await get({ cookie: alice }, `${agentPath("mira", "secret-accesses")}`)).json(),
        )
        .items.filter((item) => item.name === "site.password").length;
    const before = await accesses();
    const bound = await send(bearer(command), "PUT", host("site.password"), {
      host: "accounts.example.com",
    });
    expect(bound.status).toBe(200);
    expect(restAgentSecretSchema.parse(await bound.json())).toMatchObject({
      name: "site.password",
      host: "accounts.example.com",
    });
    // Saying it opens no value, and is no line of the record of values set, read and removed.
    expect(await accesses()).toBe(before);
    // It is said with the value, in the account's listing and in a supervisor's.
    expect((await readBack()).host).toBe("accounts.example.com");
    for (const listed of [
      await get(bearer(command), own()),
      await get({ cookie: alice }, theirs()),
    ]) {
      expect(
        restAgentSecretsSchema
          .parse(await listed.json())
          .items.find((item) => item.name === "site.password")?.host,
      ).toBe("accounts.example.com");
    }
    // A new value is the same secret, at the same host; a port is part of a host.
    await send(bearer(command), "PUT", own("site.password"), { value: "a-second-value" });
    expect((await readBack()).host).toBe("accounts.example.com");
    expect(
      (await send(bearer(command), "PUT", host("site.password"), { host: "localhost:8080" }))
        .status,
    ).toBe(200);
    expect((await readBack()).host).toBe("localhost:8080");

    // What is no host is refused, and what was sent is not said back.
    for (const sent of [
      { host: "https://accounts.example.com/login" },
      { host: "Accounts.Example.com" },
      { host: "two words" },
      { host: "" },
      { host: `${"a".repeat(300)}.example` },
      { host: 5 },
      { host: ["accounts.example.com"] },
      {},
      "accounts.example.com",
    ]) {
      const refused = await send(bearer(command), "PUT", host("site.password"), sent);
      expect(refused.status, JSON.stringify(sent).slice(0, 40)).toBe(400);
      const words = await refused.text();
      expect(words).toContain("request.invalid");
      expect(words).not.toContain("two words");
    }
    expect((await readBack()).host).toBe("localhost:8080");

    // The account alone says it: on a session of its own, never with a token it made, and
    // nobody above it, who has no such route; a secret that is not there has no host.
    const made = await send(fromPages(mira), "POST", REST_ROUTES.tokens, { name: "another" });
    const token = restTokenCreatedSchema.parse(await made.json()).secret;
    const withToken = await send(bearer(token), "PUT", host("site.password"), {
      host: "elsewhere.example",
    });
    expect(withToken.status).toBe(403);
    expect(await errorOf(withToken)).toBe("secret.own_session");
    const person = await send(fromPages(alice), "PUT", host("site.password"), {
      host: "elsewhere.example",
    });
    expect(person.status).toBe(404);
    expect(await errorOf(person)).toBe("agent.not_found");
    expect(
      (
        await send(fromPages(alice), "PUT", `${theirs("site.password")}/host`, {
          host: "elsewhere.example",
        })
      ).status,
    ).toBe(404);
    const missing = await send(bearer(command), "PUT", host("no.such"), { host: "a.example" });
    expect(missing.status).toBe(404);
    expect(await errorOf(missing)).toBe("secret.not_found");
    expect((await readBack()).host).toBe("localhost:8080");

    // None again by the account's word; and a secret removed and set again begins with none.
    await send(bearer(command), "PUT", host("site.password"), { host: null });
    expect((await readBack()).host).toBeNull();
    await send(bearer(command), "PUT", host("site.password"), { host: "accounts.example.com" });
    await send(bearer(command), "DELETE", own("site.password"));
    await send(bearer(command), "PUT", own("site.password"), { value: "a-third-value" });
    expect((await readBack()).host).toBeNull();
  });

  it("takes the host of a first use only where a secret has none yet, and answers where it belongs either way (ADR-0208)", async () => {
    const host = (name: string) => `${own(name)}/host`;
    const belongs = async (said: Response) => {
      expect(said.status).toBe(200);
      return restAgentSecretSchema.parse(await said.json()).host;
    };
    await send(bearer(command), "PUT", own("raced.password"), { value: "a-raced-value" });
    // Two sessions use it for the first time at once, at two hosts: one host is taken, and
    // both are answered with it, so that the other types nothing.
    const [one, two] = await Promise.all(
      ["one.example", "two.example"].map(async (at) =>
        belongs(
          await send(bearer(command), "PUT", host("raced.password"), { host: at, first: true }),
        ),
      ),
    );
    expect(one).toBe(two);
    expect(["one.example", "two.example"]).toContain(one);
    // A first use after it changes nothing; the account's own word, which is none, does.
    expect(
      await belongs(
        await send(bearer(command), "PUT", host("raced.password"), {
          host: "three.example",
          first: true,
        }),
      ),
    ).toBe(one);
    expect(
      await belongs(
        await send(bearer(command), "PUT", host("raced.password"), { host: "three.example" }),
      ),
    ).toBe("three.example");
    // Of a secret that is not there, a first use finds nothing either; one that is no yes or
    // no is refused.
    const missing = await send(bearer(command), "PUT", host("no.such"), {
      host: "a.example",
      first: true,
    });
    expect(missing.status).toBe(404);
    expect(await errorOf(missing)).toBe("secret.not_found");
    const odd = await send(bearer(command), "PUT", host("raced.password"), {
      host: "a.example",
      first: "yes",
    });
    expect(odd.status).toBe(400);
  });
});
