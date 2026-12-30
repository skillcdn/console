import process from "node:process";
import {
  projectPath,
  REST_ROUTES,
  restCategoriesSchema,
  restDocumentSchema,
  restSessionsSchema,
  restTeamSchema,
  restTokensSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf, boardOf, errorOf, formOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// Who may not, where the board shows a thing to more people than may change it: the workspace's
// categories, the rules of a project; what an administrator alone does; and what a request for a
// thing that is not there, or is another person's, is told. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider()],
  admins: ["alice"],
});
const { send, readAs, sendAs, idOf, tokenOf, makeAgent } = apiOf(h);
let alice: string;
let bob: string;
let carol: string;
/** An agent account that is a member, signed in on the pages. */
let mira: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  carol = await h.signIn("carol");
  await makeAgent(alice, { login: "dana", handle: "mira", name: "Mira" });
  mira = await h.signIn("dana");
});

/** A write refused to a member, whatever it would have been. */
const forbidden = async (response: Response) =>
  expect([response.status, await errorOf(response)]).toEqual([403, "auth.forbidden"]);

describe("the workspace's categories", () => {
  it("are read by every member, and changed and removed by an administrator alone", async () => {
    const read = async () =>
      (await readAs(restCategoriesSchema, bob, REST_ROUTES.categories)).items;
    const before = await read();
    expect(before.map(({ key }) => key)).toContain("design");
    const design = `${REST_ROUTES.categories}/design`;
    await forbidden(await send(bob, "PATCH", design, { name: "Mine" }));
    await forbidden(await send(bob, "DELETE", design));
    expect(await read()).toEqual(before);
  });
});

describe("what an administrator alone does with the workspace", () => {
  const NOBODY = "00000000-0000-7000-8000-000000000000";
  const page = { title: "Rules", body: "Keep it short." };

  /** A request, and what it carries. */
  type Asked = readonly [method: string, path: () => string | Promise<string>, body: unknown];
  const asked: readonly Asked[] = [
    ["POST", () => REST_ROUTES.listings, { login: "eli" }],
    ["DELETE", () => `${REST_ROUTES.listings}/${NOBODY}`, undefined],
    ["POST", () => REST_ROUTES.teams, { key: "mine", name: "Mine" }],
    ["POST", () => REST_ROUTES.projects, { key: "mine", name: "Mine" }],
    ["GET", () => REST_ROUTES.workspaceUsage, undefined],
    ["POST", () => REST_ROUTES.categories, { key: "mine", name: "Mine" }],
    ["PATCH", () => `${REST_ROUTES.categories}/design`, { name: "Mine" }],
    ["DELETE", () => `${REST_ROUTES.categories}/design`, undefined],
    ["GET", async () => `${REST_ROUTES.people}/${await idOf(alice)}/work`, undefined],
    ["GET", async () => `${REST_ROUTES.people}/${await idOf(alice)}/tokens`, undefined],
    ["PUT", () => REST_ROUTES.rules, page],
    ["POST", () => `${REST_ROUTES.rules}/archive`, undefined],
  ];
  it.each(asked)(
    "is refused to a member, a person or an agent account: %s %s",
    async (method, path, body) => {
      for (const member of [bob, mira]) {
        await forbidden(await send(member, method, await path(), body));
      }
    },
  );
});

describe("a project's rules", () => {
  it("take a file from an owner of the project alone, as they take a word", async () => {
    const at = projectPath("rules");
    await h.project(alice, { key: "rules", name: "Rules", visibility: "workspace" });
    const rules = `${at}/docs/rules`;
    const page = { title: "Rules", body: "Keep it short." };
    expect((await send(alice, "PUT", rules, page)).status).toBe(201);
    const file = () => formOf({}, [{ name: "a.txt", type: "text/plain", bytes: "a line" }]);
    await forbidden(await send(bob, "POST", `${rules}/files`, file()));
    expect((await readAs(restDocumentSchema, bob, rules)).files).toEqual([]);
    expect((await send(alice, "POST", `${rules}/files`, file())).status).toBe(201);
    // Any other page of an open project takes one from every member.
    expect((await send(bob, "PUT", `${at}/docs/guide`, page)).status).toBe(201);
    expect((await send(bob, "POST", `${at}/docs/guide/files`, file())).status).toBe(201);
  });
});

describe("what is not there", () => {
  const NOBODY = "00000000-0000-7000-8000-000000000000";

  it.each([
    [
      "team.not_a_member",
      "DELETE",
      async () => `${REST_ROUTES.teams}/crew/members/${await idOf(bob)}`,
    ],
    [
      "member.not_found",
      "PATCH",
      async () => `${projectPath("closed")}/members/${await idOf(bob)}`,
    ],
    [
      "member.not_found",
      "DELETE",
      async () => `${projectPath("closed")}/members/${await idOf(bob)}`,
    ],
    ["member.not_found", "DELETE", () => `${projectPath("closed")}/members/nobody`],
    ["token.not_found", "DELETE", () => `${REST_ROUTES.tokens}/${NOBODY}`],
    // Bob's own to take away, or an administrator's from his page, and from no other page.
    ["token.not_found", "DELETE", async () => `${REST_ROUTES.tokens}/${await bobsToken()}`],
    [
      "token.not_found",
      "DELETE",
      async () => `${REST_ROUTES.people}/${await idOf(carol)}/tokens/${await bobsToken()}`,
    ],
    ["session.not_found", "DELETE", () => `${REST_ROUTES.sessions}/${NOBODY}`],
    ["session.not_found", "DELETE", async () => `${REST_ROUTES.sessions}/${await bobsSession()}`],
  ])("is said to be missing by its own name: %s, %s", async (code, method, path) => {
    const answer = await send(
      alice,
      method,
      await path(),
      method === "PATCH" ? { role: "owner" } : undefined,
    );
    expect(await errorOf(answer)).toBe(code);
    expect(answer.status).toBe(code === "team.not_a_member" ? 409 : 404);
  });

  it("puts nobody in a team who is not an active person of the workspace, and says so", async () => {
    const refused = await send(alice, "POST", `${REST_ROUTES.teams}/crew/members`, {
      personId: NOBODY,
    });
    expect(await errorOf(refused)).toBe("team.invalid_member");
    expect(refused.status).toBe(400);
  });

  const bobsToken = async () => {
    const { items } = await readAs(restTokensSchema, bob, REST_ROUTES.tokens);
    return items[0]?.id ?? "";
  };
  const bobsSession = async () => {
    const { items } = await readAs(restSessionsSchema, bob, REST_ROUTES.sessions);
    return items[0]?.id ?? "";
  };
  beforeAll(async () => {
    await h.project(alice, { key: "closed", name: "Closed", visibility: "private" });
    await sendAs(restTeamSchema, alice, "POST", REST_ROUTES.teams, { key: "crew", name: "Crew" });
    await tokenOf(bob, "his agent");
  });
});
