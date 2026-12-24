import {
  agentPath,
  MAX_SECRET_APPROVALS,
  MAX_SECRET_HOST_LENGTH,
  REST_ROUTES,
  type RestAgentSecretApproval,
  restAgentSecretAccessesSchema,
  restAgentSecretApprovalSchema,
  restAgentSecretApprovalsSchema,
  restAgentSecretSchema,
  restEventsSchema,
  restMeSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { asc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { agentSecretApprovals, agentSignals } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { SIGN_IN_URL } from "./testing/harness.js";

// The sign-ins approved for an agent account (ADR-0331): a secret of the account's, typed into a
// frame of one host within a page of another. Its supervisors approve one and take it back; the
// account reads them and approves none for itself. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "eli", "gus"],
});
const { get, send, readAs, sendAs, idOf, commandOf, makeAgent } = apiOf(h);

let alice: string;
let bob: string;
let gus: string;
let mira: string;
let miraId: string;
/** The secret of Mira's command, signed in as the account itself. */
let command: string;

const VALUE = ["not", "a", "real", "password"].join("-");
const SIGN_IN = { name: "site.password", host: "id.example.com", within: "store.example.com" };
const theirs = (id?: string) =>
  id === undefined
    ? agentPath("mira", "secret-approvals")
    : agentPath("mira", "secret-approvals", id);
const own = agentPath("me", "secret-approvals");
const ownSecret = (name: string) => agentPath("me", "secrets", name);

const listed = async (as = bob): Promise<readonly RestAgentSecretApproval[]> =>
  (await readAs(restAgentSecretApprovalsSchema, as, theirs())).items;
const approve = (as: Parameters<typeof send>[0], body: unknown = SIGN_IN) =>
  send(as, "POST", theirs(), body);
const revokeAll = async (): Promise<void> => {
  for (const one of await listed()) {
    expect((await send(bob, "DELETE", theirs(one.id))).status).toBe(204);
  }
};
const signals = () =>
  drizzleOf(h.database)
    .select({
      source: agentSignals.source,
      kind: agentSignals.kind,
      key: agentSignals.key,
      text: agentSignals.text,
      byId: agentSignals.byId,
    })
    .from(agentSignals)
    .where(eq(agentSignals.personId, miraId))
    .orderBy(asc(agentSignals.number));
const record = async () =>
  (await readAs(restAgentSecretAccessesSchema, bob, agentPath("mira", "secret-accesses"))).items;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  gus = await h.signIn("gus");
  miraId = await makeAgent(alice, {
    login: "carol",
    handle: "mira",
    name: "Mira",
    managerId: await idOf(bob),
  });
  mira = await h.signIn("carol");
  command = await commandOf(mira);
  for (const name of ["site.password", "other.password"]) {
    expect((await send(bearer(command), "PUT", ownSecret(name), { value: VALUE })).status).toBe(
      200,
    );
  }
});

describe("a sign-in approved for an agent account (ADR-0331)", () => {
  it("is approved by a supervisor, answered to the account, told to it at once and written on its record", async () => {
    const before = (await signals()).length;
    const made = await approve(bob);
    expect(made.status).toBe(201);
    const approval = restAgentSecretApprovalSchema.parse(await made.json());
    expect(approval).toMatchObject({ ...SIGN_IN, by: { login: "bob" }, agent: null });
    // The same to its supervisors and to the account, its command and its browser's session.
    expect(await listed()).toEqual([approval]);
    for (const as of [bearer(command), mira]) {
      expect((await readAs(restAgentSecretApprovalsSchema, as, own)).items).toEqual([approval]);
    }
    expect((await signals()).slice(before)).toEqual([
      {
        source: "console",
        kind: "wake",
        key: `secret-approved:${approval.id}`,
        byId: null,
        text: "@bob, a supervisor of yours, approved your secret site.password for the sign-in of id.example.com within pages of store.example.com. Open that page again, take a snapshot, and fill the field: fill_secret types it there from now on.",
      },
    ]);
    expect((await record())[0]).toMatchObject({
      name: "site.password",
      action: "approved",
      by: { login: "bob" },
      agent: null,
      seeded: true,
      host: "id.example.com",
      within: "store.example.com",
    });
    // Every other line of the record is of no sign-in.
    expect((await record())[1]).toMatchObject({ action: "set", host: null, within: null });

    // Approved once more, by another supervisor: the one there is, with nothing told or written.
    const [told, lines] = [(await signals()).length, (await record()).length];
    const again = await approve(alice);
    expect(again.status).toBe(200);
    expect(restAgentSecretApprovalSchema.parse(await again.json())).toEqual(approval);
    expect((await signals()).length).toBe(told);
    expect((await record()).length).toBe(lines);
    expect(await listed()).toHaveLength(1);
    // Nothing of it is on the board's feed, and nothing said a value.
    const events = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`);
    expect(JSON.stringify(events)).not.toContain("site.password");
    expect(JSON.stringify([await listed(), await signals(), await record()])).not.toContain(VALUE);
  });

  it("is taken back by a supervisor, once, and the account is told", async () => {
    const [one] = await listed();
    const id = one?.id ?? "";
    const before = (await signals()).length;
    expect((await send(alice, "DELETE", theirs(id))).status).toBe(204);
    expect(await listed()).toEqual([]);
    expect((await readAs(restAgentSecretApprovalsSchema, bearer(command), own)).items).toEqual([]);
    expect((await signals()).slice(before)).toEqual([
      {
        source: "console",
        kind: "wake",
        key: `secret-revoked:${id}`,
        byId: null,
        text: "@Alice, a supervisor of yours, took back the approval of your secret site.password for the sign-in of id.example.com within pages of store.example.com. fill_secret types it there by that approval no more.",
      },
    ]);
    expect((await record())[0]).toMatchObject({
      action: "revoked",
      by: { login: "Alice" },
      host: "id.example.com",
      within: "store.example.com",
    });
    // One that is not there, or never was an id, tells nobody.
    for (const gone of [id, "00000000-0000-4000-8000-000000000000", "x"]) {
      const refused = await send(bob, "DELETE", theirs(gone));
      expect(refused.status, gone).toBe(404);
      expect(await errorOf(refused)).toBe("secret.approval_not_found");
    }
    expect((await signals()).length).toBe(before + 1);
  });

  it("is nobody's to approve, read or take back but a supervisor's, and never the account's for itself", async () => {
    expect((await approve(bob)).status).toBe(201);
    const id = (await listed())[0]?.id ?? "";
    // A report of the account's, whom nobody but its own line supervises.
    const eli = await h.signIn("eli");
    expect(
      (
        await send(alice, "PATCH", `${REST_ROUTES.people}/${await idOf(eli)}`, {
          managerId: miraId,
        })
      ).status,
    ).toBe(200);
    const another = { ...SIGN_IN, within: "shop.example.com" };
    for (const [who, as] of [
      ["a member beside it", gus],
      ["its report", eli],
      ["the account, in its browser", mira],
      ["the account, by its command", bearer(command)],
    ] as const) {
      for (const [method, path, body] of [
        ["POST", theirs(), another],
        ["GET", theirs(), undefined],
        ["DELETE", theirs(id), undefined],
      ] as const) {
        const refused = await send(as, method, path, body);
        expect(refused.status, `${who}: ${method}`).toBe(403);
        expect(await errorOf(refused), `${who}: ${method}`).toBe("auth.forbidden");
      }
    }
    // There is no approving on the account's own route, and a person has none.
    expect((await send(bearer(command), "POST", own, another)).status).toBe(404);
    expect((await get(bob, own)).status).toBe(404);
    // Nor with a token the account made: what it reads of the store it reads as itself.
    const token = (
      await sendAs(restTokenCreatedSchema, mira, "POST", REST_ROUTES.tokens, { name: "a helper" })
    ).secret;
    expect(await errorOf(await get(bearer(token), own))).toBe("secret.own_session");
    // Signed out, and from another site's page in a supervisor's own browser: a link, a form or
    // a script elsewhere approves nothing.
    expect((await approve({ origin: SIGN_IN_URL })).status).toBe(401);
    expect((await approve({ cookie: bob }, another)).status).toBe(403);
    expect((await send({ cookie: bob }, "DELETE", theirs(id))).status).toBe(403);
    expect((await listed()).map((one) => one.within)).toEqual(["store.example.com"]);
    await revokeAll();
  });

  it("is approved by an agent account that supervises, under its own name, and through a supervisor's agent, whose name is kept", async () => {
    await makeAgent(alice, { login: "acme-juno", handle: "juno", name: "Juno" });
    const juno = await h.signIn("acme-juno");
    const junoId = (await readAs(restMeSchema, juno, REST_ROUTES.me)).person?.id ?? "";
    expect((await approve(juno)).status).toBe(403);
    expect(
      (await send(alice, "PATCH", `${REST_ROUTES.people}/${miraId}`, { managerId: junoId })).status,
    ).toBe(200);
    try {
      expect((await approve(juno)).status).toBe(201);
      expect((await signals()).at(-1)?.text).toContain(
        "The agent account @juno, a supervisor of yours, approved",
      );
      const [one] = await listed(alice);
      expect((await send(juno, "DELETE", theirs(one?.id))).status).toBe(204);
    } finally {
      await send(alice, "PATCH", `${REST_ROUTES.people}/${miraId}`, { managerId: await idOf(bob) });
    }
    // Whoever manages it no more approves for it no more.
    expect((await approve(juno)).status).toBe(403);
    const agent = (
      await sendAs(restTokenCreatedSchema, bob, "POST", REST_ROUTES.tokens, { name: "Claude Code" })
    ).secret;
    expect((await approve(bearer(agent))).status).toBe(201);
    const [kept] = await listed();
    expect(kept).toMatchObject({ by: { login: "bob" }, agent: "Claude Code" });
    // Whoever supervises another account takes nothing back of this one's by its id.
    const another = await send(
      alice,
      "DELETE",
      agentPath("juno", "secret-approvals", kept?.id ?? ""),
    );
    expect(another.status).toBe(404);
    expect(await listed()).toHaveLength(1);
    expect((await record())[0]).toMatchObject({ action: "approved", agent: "Claude Code" });
    await revokeAll();
  });

  it("is one account's alone: another that keeps a secret of the same name for the same host has none by it", async () => {
    const secret = agentPath("me", "secrets", SIGN_IN.name);
    const juno = await h.signIn("acme-juno");
    const junos = await commandOf(juno);
    expect((await send(bearer(junos), "PUT", secret, { value: VALUE })).status).toBe(200);
    expect((await approve(bob)).status).toBe(201);
    // Neither to the account itself, whose browser would type by it, nor to who supervises it.
    for (const as of [bearer(junos), juno]) {
      expect((await readAs(restAgentSecretApprovalsSchema, as, own)).items).toEqual([]);
    }
    const listing = agentPath("juno", "secret-approvals");
    expect((await readAs(restAgentSecretApprovalsSchema, alice, listing)).items).toEqual([]);
    expect(await listed()).toHaveLength(1);
    await revokeAll();
  });

  it("is of one secret and two hosts, each as a browser says one: anything else is refused and never said back", async () => {
    const long = `${"a".repeat(MAX_SECRET_HOST_LENGTH)}.example.com`;
    const wrong: readonly unknown[] = [
      {},
      [],
      "site.password",
      { name: SIGN_IN.name, host: SIGN_IN.host },
      { name: SIGN_IN.name, within: SIGN_IN.within },
      { ...SIGN_IN, name: "Site Password" },
      { ...SIGN_IN, name: null },
      { ...SIGN_IN, within: SIGN_IN.host },
      ...[
        "https://store.example.com",
        "store.example.com/sign-in",
        "*.example.com",
        "Store.example.com",
        "store.example.com:443x",
        "bob@store.example.com",
        "store.example.com id.example.com",
        "störe.example.com",
        "<b>store</b>",
        "",
        null,
        long,
      ].flatMap((said) => [
        { ...SIGN_IN, within: said },
        { ...SIGN_IN, host: said },
      ]),
    ];
    for (const body of wrong) {
      const refused = await approve(bob, body);
      expect(refused.status, JSON.stringify(body)).toBe(400);
      const text = await refused.text();
      expect(text).toContain("request.invalid");
      expect(text).not.toContain("<b>");
    }
    expect((await approve(bob, { ...SIGN_IN, within: "x".repeat(70 * 1024) })).status).toBe(413);
    expect(await listed()).toEqual([]);
  });

  it("is for a secret the account keeps, at the host it belongs to", async () => {
    const missing = await approve(bob, { ...SIGN_IN, name: "never.kept" });
    expect(missing.status).toBe(404);
    expect(await errorOf(missing)).toBe("secret.not_found");
    // One that belongs to a host is approved for a sign-in of that host, and of no other.
    await sendAs(
      restAgentSecretSchema,
      bearer(command),
      "PUT",
      `${ownSecret("site.password")}/host`,
      {
        host: "id.example.com",
      },
    );
    const elsewhere = await approve(bob, { ...SIGN_IN, host: "id.example.org" });
    expect(elsewhere.status).toBe(409);
    expect(await errorOf(elsewhere)).toBe("secret.approval_elsewhere");
    expect((await approve(bob)).status).toBe(201);
    // It binds the secret to nothing: the first use does.
    expect((await approve(bob, { ...SIGN_IN, name: "other.password" })).status).toBe(201);
    const secrets = await get(bob, agentPath("mira", "secrets"));
    expect(
      ((await secrets.json()) as { items: { name: string; host: string | null }[] }).items.map(
        ({ name, host }) => [name, host],
      ),
    ).toEqual([
      ["other.password", null],
      ["site.password", "id.example.com"],
    ]);
  });

  it("stays through a new value, and goes with the secret: one kept anew under the name has none", async () => {
    expect((await listed()).map((one) => one.name).sort()).toEqual([
      "other.password",
      "site.password",
    ]);
    const changed = { value: `${VALUE}-2` };
    expect((await send(bearer(command), "PUT", ownSecret("site.password"), changed)).status).toBe(
      200,
    );
    expect(await listed()).toHaveLength(2);
    expect((await send(bearer(command), "DELETE", ownSecret("site.password"))).status).toBe(204);
    expect((await listed()).map((one) => one.name)).toEqual(["other.password"]);
    expect((await send(bearer(command), "PUT", ownSecret("site.password"), changed)).status).toBe(
      200,
    );
    expect((await listed()).map((one) => one.name)).toEqual(["other.password"]);
    await revokeAll();
  });

  it("is bounded in number, and two approvals of one at once make one", async () => {
    const both = await Promise.all([approve(bob), approve(alice)]);
    expect(both.map((one) => one.status).sort()).toEqual([200, 201]);
    expect(await listed()).toHaveLength(1);
    await drizzleOf(h.database)
      .insert(agentSecretApprovals)
      .values(
        Array.from({ length: MAX_SECRET_APPROVALS - 1 }, (_one, nth) => ({
          personId: miraId,
          name: "site.password",
          host: "id.example.com",
          within: `s${nth}.example.com`,
          createdAt: new Date(),
        })),
      );
    const over = await approve(bob, { ...SIGN_IN, within: "over.example.com" });
    expect(over.status).toBe(409);
    expect(await errorOf(over)).toBe("secret.too_many_approvals");
    // One that stands is answered at the bound too.
    expect((await approve(bob)).status).toBe(200);
    expect(await listed()).toHaveLength(MAX_SECRET_APPROVALS);
  });
});
