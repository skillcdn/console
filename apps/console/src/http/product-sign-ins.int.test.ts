import { randomUUID } from "node:crypto";
import process from "node:process";
import {
  agentPath,
  MAX_SIGN_IN_TEXT,
  REST_ROUTES,
  restAgentSettingsSchema,
  restEventsSchema,
  restProductSignInsSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { sayRole } from "../db/queries/hosting.js";
import { agentProductSignIns, people } from "../db/schema.js";
import { apiOf, bearer, boardOf, errorOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";

// The routes of a product's sign-in (ADR-0387): who links one, by which file, and what is
// answered of it, which is never the sign-in, to nobody.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "dana"],
});
const { get, send, readAs, sendAs, makeAgent, idOf, tokenOf, commandOf } = apiOf(h);
const PATH = agentPath("mira", "product-sign-ins");

const file = (word: string) =>
  JSON.stringify({
    tokens: {
      id_token: `invented id ${word}`,
      access_token: `invented ${word}`,
      refresh_token: `invented too ${word}`,
    },
  });
let alice: string;
let bob: string;
let workspaceId = "";

const role = (up: boolean) =>
  sayRole(h.database, {
    workspaceId,
    instance: randomUUID(),
    version: "0.9.0",
    now: new Date(),
    until: new Date(Date.now() + (up ? 3_600_000 : -1)),
  });

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  const mira = await makeAgent(alice, {
    login: "carol",
    handle: "mira",
    name: "Mira",
    managerId: await idOf(bob),
  });
  const [row] = await drizzleOf(h.database).select().from(people).where(eq(people.id, mira));
  workspaceId = row?.workspaceId ?? "";
  await role(true);
  await sendAs(restAgentSettingsSchema, alice, "PATCH", agentPath("mira", "settings"), {
    settings: { runs: "hosted", driver: "codex-cloud" },
  });
});

describe("a product's sign-in, brought as a file", () => {
  it("is linked by whoever supervises the account, and is read of by them and the account alone", async () => {
    const linked = await sendAs(restProductSignInsSchema, bob, "POST", PATH, {
      driver: "codex-cloud",
      text: file("bobs"),
    });
    expect(linked).toMatchObject({
      items: [
        { driver: "codex-cloud", form: "file", standing: "good", linkedBy: { login: "bob" } },
      ],
      linking: null,
    });
    const answer = await get(alice, PATH);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.text()).not.toContain("invented");
    // What is kept is sealed, and the feed says that it was linked and by whom, in no other word.
    const [row] = await drizzleOf(h.database).select().from(agentProductSignIns);
    expect(JSON.stringify(row)).not.toContain("invented");
    const { items } = await readAs(restEventsSchema, alice, REST_ROUTES.events);
    const said = items.find((event) => event.data.fields?.includes("sign_in") === true);
    expect(said).toMatchObject({ kind: "person.updated", actor: { login: "bob" } });
    expect(JSON.stringify(items)).not.toContain("invented");
    // The account itself reads that it is there; a member who does not supervise it reads nothing.
    const carol = await h.signIn("carol");
    expect((await readAs(restProductSignInsSchema, carol, PATH)).items).toHaveLength(1);
    const dana = await h.signIn("dana");
    expect((await get(dana, PATH)).status).toBe(403);
    expect((await get({}, PATH)).status).toBe(401);
  });

  it("is a person's to link at the console's own pages, whoever and whatever else may do for them", async () => {
    const body = { driver: "codex-cloud", text: file("theirs") };
    const each = async (as: Parameters<typeof send>[0]): Promise<[number, string][]> => {
      const said: [number, string][] = [];
      for (const [method, path, sent] of [
        ["POST", PATH, body],
        ["DELETE", `${PATH}/codex-cloud`, undefined],
        ["POST", `${PATH}/linking`, { driver: "codex-cloud" }],
        ["POST", `${PATH}/linking/code`, { code: "one#two" }],
        ["DELETE", `${PATH}/linking`, undefined],
      ] as const) {
        const answer = await send(as, method, path, sent);
        said.push([answer.status, await errorOf(answer)]);
      }
      return said;
    };
    const all = (status: number, code: string) => Array.from({ length: 5 }, () => [status, code]);
    expect(await each({ origin: h.origin })).toEqual(all(401, "auth.required"));
    expect(await each(await h.signIn("dana"))).toEqual(all(403, "auth.forbidden"));
    // A token of the supervisor's, their own command, and a page that is not the console's.
    expect(await each(bearer(await tokenOf(bob, "an agent")))).toEqual(
      all(403, "auth.session_required"),
    );
    expect(await each(bearer(await commandOf(bob)))).toEqual(all(403, "auth.session_required"));
    // Nor where it says that it comes from the console's own pages, which a program may.
    for (const secret of [await tokenOf(bob, "another agent"), await commandOf(bob)]) {
      expect(await each({ ...bearer(secret), origin: h.origin })).toEqual(
        all(403, "auth.session_required"),
      );
    }
    expect(
      (await each({ cookie: bob, origin: "https://elsewhere.example" })).map(([s]) => s),
    ).toEqual(all(403, "").map(([s]) => s));
    // The account does not link its own, and an agent account that supervises it links none.
    expect(await each(await h.signIn("carol"))).toEqual(all(403, "auth.forbidden"));
    const [row] = await drizzleOf(h.database).select().from(agentProductSignIns);
    expect(row?.linkedById).toBe(await idOf(bob));
  });

  it("is refused where it is none, in words that say nothing of what it held", async () => {
    const tried = async (body: unknown) => {
      const answer = await send(bob, "POST", PATH, body);
      const text = await answer.text();
      expect(text).not.toContain("invented");
      return [answer.status, (JSON.parse(text) as { error: { code: string } }).error.code];
    };
    const driver = "codex-cloud";
    expect(await tried({ driver, text: "invented and no JSON" })).toEqual([
      400,
      "agent.sign_in_unread",
    ]);
    expect(await tried({ driver, text: '{"OPENAI_API_KEY":"invented"}' })).toEqual([
      400,
      "agent.sign_in_unread",
    ]);
    expect(await tried({ driver: "claude-cloud", text: file("of the other") })).toEqual([
      400,
      "agent.sign_in_unread",
    ]);
    expect(await tried({ driver: "codex", text: file("of a machine's") })).toEqual([
      400,
      "request.invalid",
    ]);
    expect(await tried({ driver, text: "a".repeat(MAX_SIGN_IN_TEXT + 1) })).toEqual([
      400,
      "request.invalid",
    ]);
    expect(await tried({ driver, text: "a".repeat(600_000) })).toEqual([413, "request.too_large"]);
  });

  it("is asked of nobody where nothing runs accounts, and is taken away all the same", async () => {
    await role(false);
    for (const [path, body] of [
      [PATH, { driver: "codex-cloud", text: file("again") }],
      [`${PATH}/linking`, { driver: "codex-cloud" }],
    ] as const) {
      const answer = await send(bob, "POST", path, body);
      expect([answer.status, await errorOf(answer)]).toEqual([409, "agent.no_hosting"]);
    }
    const gone = await sendAs(
      restProductSignInsSchema,
      bob,
      "DELETE",
      `${PATH}/codex-cloud`,
      undefined,
      200,
    );
    expect(gone.items).toEqual([]);
    const again = await send(bob, "DELETE", `${PATH}/codex-cloud`);
    expect([again.status, await errorOf(again)]).toEqual([404, "agent.sign_in_not_linked"]);
    expect((await send(bob, "DELETE", `${PATH}/anything-else`)).status).toBe(404);
    expect(await drizzleOf(h.database).select().from(agentProductSignIns)).toEqual([]);
    await role(true);
  });
});
