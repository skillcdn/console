import {
  agentLoginOf,
  agentPath,
  REST_ROUTES,
  restAgentSchema,
  restEventsSchema,
  restMeSchema,
  restSignalsSchema,
  restTokenCreatedSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { workspaces } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness } from "./testing/harness.js";

// The services a workspace's agents work with (ADR-0089): its short name, its domain, and a
// service for each of what an agent needs an account at, named by an administrator, read by
// everyone, and what an agent account's login is put together from. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
  admins: ["alice"],
  listed: ["alice", "bob"],
});
const { send, readAs, sendAs } = apiOf(h);

let alice: string;
let bob: string;

const patch = (cookie: string, body: unknown) => send(cookie, "PATCH", REST_ROUTES.workspace, body);
const workspaceOf = async (cookie: string) =>
  (await readAs(restMeSchema, cookie, REST_ROUTES.me)).workspace;
/** What the workspace's feed says changed, oldest first. */
const changes = async () =>
  (await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)).items
    .filter((event) => event.kind === "workspace.updated")
    .map((event) => event.data.fields);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
});

describe("the services a workspace's agents work with (ADR-0089)", () => {
  it("are named by an administrator and read by everyone, with the short name and the domain", async () => {
    expect(await workspaceOf(bob)).toMatchObject({
      handle: null,
      domain: null,
      services: { messengers: [] },
    });

    const named = await patch(alice, {
      handle: "acme",
      domain: "acme.example",
      services: {
        identity: { kind: "google-workspace" },
        git: { kind: "github", organization: "acme" },
        messenger: { kind: "slack", workspace: "acme.slack.com" },
      },
    });
    expect(named.status).toBe(200);
    // One messenger, as a page left open sends it, or whatever else writes one messenger
    // through the REST API, is the list of that one
    // (ADR-0324): answered as the list, and as `messenger` for whoever reads one.
    const services = {
      identity: { kind: "google-workspace" },
      git: { kind: "github", organization: "acme" },
      messenger: { kind: "slack", workspace: "acme.slack.com" },
      messengers: [{ kind: "slack", workspace: "acme.slack.com" }],
    };
    expect(restWorkspaceSchema.parse(await named.json())).toMatchObject({
      handle: "acme",
      domain: "acme.example",
      services,
    });
    expect(await workspaceOf(bob)).toMatchObject({
      handle: "acme",
      domain: "acme.example",
      services,
    });
    expect(await changes()).toEqual([
      ["handle", "domain", "services.git", "services.identity", "services.messenger"],
    ]);
    // Nobody signed in is told none of the three: what the organization's accounts are named
    // from and where they are kept is its members' to read. The sign-in page has what it needs.
    const nobody = await readAs(restMeSchema, {}, REST_ROUTES.me);
    expect(nobody.person).toBeNull();
    expect(nobody.workspace).not.toHaveProperty("handle");
    expect(nobody.workspace).not.toHaveProperty("domain");
    expect(nobody.workspace).not.toHaveProperty("services");
    expect(nobody.workspace.name).toBeTypeOf("string");
    expect(nobody.signIn.map((provider) => provider.key)).toEqual(["gh", "google"]);
    expect(JSON.stringify(nobody)).not.toContain("acme.slack.com");
    // What is already so writes nothing, whatever order its parameters come in.
    await patch(alice, {
      handle: "acme",
      services: { git: { organization: "acme", kind: "github" } },
    });
    expect(await changes()).toHaveLength(1);

    // A role left out stays; `null` takes one away; a kind the console does not know is kept as it came.
    const changed = await patch(alice, {
      services: { messenger: null, git: { kind: "forgejo", url: "git.acme.example" } },
    });
    expect(restWorkspaceSchema.parse(await changed.json()).services).toEqual({
      identity: { kind: "google-workspace" },
      git: { kind: "forgejo", url: "git.acme.example" },
      messengers: [],
    });
    expect((await changes()).at(-1)).toEqual(["services.git", "services.messenger"]);
    await patch(alice, { domain: null });
    expect(await workspaceOf(alice)).toMatchObject({ handle: "acme", domain: null });

    // Through an administrator's agent too (ADR-0021); never by a member.
    const token = (
      await sendAs(restTokenCreatedSchema, alice, "POST", REST_ROUTES.tokens, {
        name: "Claude Code",
      })
    ).secret;
    expect(
      (
        await send(bearer(token), "PATCH", REST_ROUTES.workspace, {
          domain: "acme.example",
        })
      ).status,
    ).toBe(200);
    const member = await patch(bob, { handle: "theirs" });
    expect(member.status).toBe(403);
    expect((await patch(alice, { handle: "acme" })).status).toBe(200);
    expect(
      (await send({ cookie: alice }, "PATCH", REST_ROUTES.workspace, { handle: "x1" })).status,
    ).toBe(403);
  });

  it("are read as data: a service that does not read changes nothing", async () => {
    const before = await workspaceOf(alice);
    for (const body of [
      { handle: "Acme" },
      { handle: "new\nline" },
      { domain: "acme" },
      { domain: "https://acme.example" },
      { services: { git: { kind: "slack" } } },
      { services: { messenger: { kind: "github" } } },
      { services: { git: { kind: "github", organization: "<script>" } } },
      { services: { git: { kind: "github", token: "not-a-real-token" } } },
      { services: { git: { kind: "github", account: "{agent}/../../x" } } },
      { services: { git: { kind: "forgejo", "not a word": "x" } } },
      { services: { git: { kind: "forgejo", url: "x".repeat(300) } } },
      { services: { git: "github" } },
      { services: { git: {} } },
      {},
    ]) {
      const refused = await patch(alice, body);
      expect(refused.status, JSON.stringify(body).slice(0, 70)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    // Whoever sent a service that does not read is told which, and what is wrong with it.
    const said = async (body: unknown): Promise<string> =>
      ((await (await patch(alice, body)).json()) as { error: { message: string } }).error.message;
    expect(await said({ services: { git: { kind: "github", org: "acme" } } })).toBe(
      "services.git: takes no org.",
    );
    expect(await said({ services: { messenger: { kind: "slack", workspace: "acme" } } })).toBe(
      "services.messenger: workspace is not spelled as one is.",
    );
    expect(await said({ services: { messenger: { kind: "github" } } })).toBe(
      "services.messenger: is no messenger service.",
    );
    expect(await said({ services: { git: {} } })).toBe("services.git: names no kind.");
    // A server at Discord is named by an id of Discord's, the last of which is 2^63 - 1: one
    // past it is none, and the link an agent account adds its bot by would name no server.
    expect(
      await said({ services: { messenger: { kind: "discord", server: "9223372036854775808" } } }),
    ).toBe("services.messenger: server is not spelled as one is.");
    expect(
      await said({ services: { messengers: [{ kind: "discord", server: "1".repeat(20) }] } }),
    ).toBe("services.messengers: server is not spelled as one is.");
    // A kind spelled as something every object has is a kind the console does not know.
    expect((await patch(alice, { services: { git: { kind: "constructor" } } })).status).toBe(200);
    expect((await patch(alice, { services: { git: before.services?.git ?? null } })).status).toBe(
      200,
    );
    // What is no word is not said back.
    expect(await said({ services: { git: { kind: "forgejo", "<b>": "x" } } })).toBe(
      "services.git: has more parameters than one may, or one that is no word.",
    );
    expect(await said({})).toBe("The patch names nothing to change, or no setting.");
    // The service agents sign in through is one people sign in through here.
    for (const identity of [{ kind: "okta" }, { kind: "forgejo", url: "id.acme.example" }]) {
      const refused = await patch(alice, { services: { identity } });
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toBe("workspace.identity_unavailable");
    }
    expect((await patch(alice, { services: { identity: { kind: "github" } } })).status).toBe(200);
    expect(
      (await patch(alice, { services: { identity: before.services?.identity ?? null } })).status,
    ).toBe(200);
    expect(await workspaceOf(alice)).toEqual(before);
  });

  it("name several messengers, as a list an administrator writes anew (ADR-0324)", async () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const servicesOf = async (response: Response) =>
      restWorkspaceSchema.parse(await response.json()).services;
    const before = await workspaceOf(alice);
    const said = (await changes()).length;

    // The list anew, in the order it was written, with the first as the one an older reader reads.
    const both = await patch(alice, { services: { messengers: [slack, discord] } });
    expect(both.status).toBe(200);
    expect(await servicesOf(both)).toEqual({
      ...before.services,
      messenger: slack,
      messengers: [slack, discord],
    });
    expect(await workspaceOf(bob)).toMatchObject({
      services: { messenger: slack, messengers: [slack, discord] },
    });
    // The feed says the messengers changed by the name it always had, and nothing of the rest.
    expect((await changes()).slice(said)).toEqual([["services.messenger"]]);
    // The row keeps the list, and its first beside it as `messenger`: a console of before the
    // list reads nothing else of them, and a release takes away nothing the one before it reads.
    const rowOf = async () =>
      (await drizzleOf(h.database).select({ services: workspaces.services }).from(workspaces))[0]
        ?.services;
    expect(await rowOf()).toEqual({
      ...before.services,
      messenger: slack,
      messengers: [slack, discord],
    });

    // What is already so writes nothing; another order is another list.
    await patch(alice, { services: { messengers: [slack, discord] } });
    await patch(alice, { services: { messenger: slack, messengers: [slack, discord] } });
    expect((await changes()).slice(said)).toHaveLength(1);
    expect(
      await servicesOf(await patch(alice, { services: { messengers: [discord, slack] } })),
    ).toMatchObject({
      messenger: discord,
      messengers: [discord, slack],
    });
    expect((await changes()).slice(said)).toHaveLength(2);

    // Whoever names one, as a client of before the list does, names the list of that one, and
    // `null` the list of none: the answer says the list that stands, so that what is no longer
    // named is not lost unseen, and the feed that the messengers changed.
    await patch(alice, { services: { messengers: [slack, discord] } });
    const told = (await changes()).length;
    const one = await patch(alice, { services: { messenger: discord } });
    expect(await servicesOf(one)).toEqual({
      ...before.services,
      messenger: discord,
      messengers: [discord],
    });
    expect((await changes()).slice(told)).toEqual([["services.messenger"]]);
    expect(await rowOf()).toEqual({
      ...before.services,
      messenger: discord,
      messengers: [discord],
    });
    expect(await servicesOf(await patch(alice, { services: { messenger: slack } }))).toMatchObject({
      messenger: slack,
      messengers: [slack],
    });
    // Where both are sent, the list is what is kept, whatever the one beside it says.
    expect(
      await servicesOf(
        await patch(alice, { services: { messenger: null, messengers: [discord] } }),
      ),
    ).toMatchObject({ messenger: discord, messengers: [discord] });
    const none = await servicesOf(await patch(alice, { services: { messenger: null } }));
    expect(none).toEqual({ ...before.services, messengers: [] });
    expect(none).not.toHaveProperty("messenger");
    // A list of none has no first, and the row keeps none beside it.
    expect(await rowOf()).toEqual({ ...before.services, messengers: [] });
    // A service left out stays as it is, the messengers too.
    await patch(alice, { services: { messengers: [slack, discord] } });
    expect(
      await servicesOf(
        await patch(alice, { services: { git: { kind: "github", organization: "acme" } } }),
      ),
    ).toMatchObject({ messengers: [slack, discord] });

    // Read as data: a list that does not read changes nothing, and says which of it is wrong.
    const kept = await workspaceOf(alice);
    const refusal = async (services: unknown): Promise<string> => {
      const refused = await patch(alice, { services });
      expect(refused.status, JSON.stringify(services).slice(0, 70)).toBe(400);
      return ((await refused.json()) as { error: { message: string } }).error.message;
    };
    expect(
      await refusal({ messengers: [slack, { kind: "slack", workspace: "b.slack.com" }] }),
    ).toBe("services.messengers: names slack twice.");
    expect(await refusal({ messengers: [slack, { kind: "github" }] })).toBe(
      "services.messengers: the second is no messenger service.",
    );
    expect(await refusal({ messengers: [{ kind: "discord", server: "acme" }] })).toBe(
      "services.messengers: server is not spelled as one is.",
    );
    expect(
      await refusal({
        messengers: Array.from({ length: 6 }, (_, index) => ({ kind: `chat${index}` })),
      }),
    ).toBe("services.messengers: names more than 5 messengers.");
    for (const messengers of [
      slack,
      [null],
      ["slack"],
      [[slack]],
      [{ kind: "slack", workspace: 7 }],
    ]) {
      await refusal({ messengers });
    }
    // An older command's one messenger is refused in the words it always was.
    expect(await refusal({ messenger: { kind: "discord", server: "acme" } })).toBe(
      "services.messenger: server is not spelled as one is.",
    );
    expect(await workspaceOf(alice)).toEqual(kept);
  });

  it("read a row written before the list as the list of its one messenger (ADR-0324)", async () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const identity = { kind: "google-workspace" };
    const rowOf = async () =>
      (await drizzleOf(h.database).select({ services: workspaces.services }).from(workspaces))[0]
        ?.services;
    // As a console of before the list wrote it: a service a role, the messenger among them.
    await drizzleOf(h.database)
      .update(workspaces)
      .set({ services: { identity, messenger: slack } });
    const said = (await changes()).length;
    expect((await workspaceOf(bob)).services).toEqual({
      identity,
      messenger: slack,
      messengers: [slack],
    });
    // Naming what it names already changes nothing, in either shape, and leaves the row as it is.
    await patch(alice, { services: { messenger: slack } });
    await patch(alice, { services: { messengers: [slack] } });
    expect((await changes()).slice(said)).toEqual([]);
    expect(await rowOf()).toEqual({ identity, messenger: slack });
    // A change of what is no service leaves it so too.
    await patch(alice, { timeZone: "Asia/Seoul" });
    expect(await rowOf()).toEqual({ identity, messenger: slack });
    // The next change of a service writes the row as the list, and loses nothing of it: the
    // one a console of before the list reads stays beside it.
    await patch(alice, { services: { git: { kind: "github", organization: "acme" } } });
    expect((await changes()).slice(said)).toEqual([["timeZone"], ["services.git"]]);
    expect(await rowOf()).toEqual({
      identity,
      git: { kind: "github", organization: "acme" },
      messenger: slack,
      messengers: [slack],
    });
    await patch(alice, { services: { messengers: [discord, slack] } });
    expect(await rowOf()).toMatchObject({ messenger: discord, messengers: [discord, slack] });
    await patch(alice, { services: { messengers: [] } });
    expect(await rowOf()).toMatchObject({ messengers: [] });
    expect(await rowOf()).not.toHaveProperty("messenger");
  });

  it("read a row a console of before the list wrote onto since as the one messenger it names (ADR-0324)", async () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const identity = { kind: "google-workspace" };
    const rowOf = async () =>
      (await drizzleOf(h.database).select({ services: workspaces.services }).from(workspaces))[0]
        ?.services;
    const kept = async (services: (typeof workspaces.$inferSelect)["services"]) => {
      await drizzleOf(h.database).update(workspaces).set({ services });
    };
    const read = async () => (await workspaceOf(bob)).services;
    // As this release writes it: the list, and its first beside it, which is the list read.
    await kept({ identity, messenger: slack, messengers: [slack, discord] });
    expect(await read()).toEqual({ identity, messenger: slack, messengers: [slack, discord] });
    // Gone back to, a console of before the list writes the one messenger it knows and leaves
    // beside it a list it does not read. Another kind: the workspace names that one.
    await kept({ identity, messenger: discord, messengers: [slack, discord] });
    expect(await read()).toEqual({ identity, messenger: discord, messengers: [discord] });
    // The same kind at another place: that one, and not the first of a list written before it.
    const moved = { kind: "slack", workspace: "other.slack.com" };
    await kept({ identity, messenger: moved, messengers: [slack, discord] });
    expect(await read()).toEqual({ identity, messenger: moved, messengers: [moved] });
    // One named where the list was of none.
    await kept({ identity, messenger: slack, messengers: [] });
    expect(await read()).toEqual({ identity, messenger: slack, messengers: [slack] });
    // The two are compared as they are read. A console of before the list took any parameter
    // for a kind it did not know: a messenger that differs from the list's first by nothing
    // but one its kind does not take, or by the order they were written in, is the same
    // messenger, and the list is read whole, its second with it.
    const noted = { server: discord.server, kind: "discord", guild: "1" };
    await kept({ identity, messenger: noted, messengers: [discord, slack] });
    expect(await read()).toEqual({ identity, messenger: discord, messengers: [discord, slack] });
    await kept({ identity, messenger: discord, messengers: [noted, slack] });
    expect(await read()).toEqual({ identity, messenger: discord, messengers: [discord, slack] });
    // A parameter its kind takes, spelled otherwise, is another messenger: that one alone.
    const other = { kind: "discord", server: "998877665544332211" };
    await kept({ identity, messenger: other, messengers: [discord, slack] });
    expect(await read()).toEqual({ identity, messenger: other, messengers: [other] });
    // And so is one with a parameter fewer than the list's first, or one more: a `messenger`
    // written again there without its server is the one the workspace names, alone, and the
    // list's first is not answered in its place; nor is a server it names where the list's
    // first has none.
    const bare = { kind: "discord" };
    await kept({ identity, messenger: bare, messengers: [discord, slack] });
    expect(await read()).toEqual({ identity, messenger: bare, messengers: [bare] });
    await kept({ identity, messenger: discord, messengers: [bare, slack] });
    expect(await read()).toEqual({ identity, messenger: discord, messengers: [discord] });
    // Taken away: the workspace names none, and what the list kept comes back to nobody.
    const said = (await changes()).length;
    await kept({ identity, messengers: [slack, discord] });
    expect(await read()).toEqual({ identity, messengers: [] });
    expect((await workspaceOf(alice)).services).not.toHaveProperty("messenger");
    // Naming none changes nothing then, and the row is as it was until a service changes.
    await patch(alice, { services: { messengers: [] } });
    await patch(alice, { services: { messenger: null } });
    expect((await changes()).slice(said)).toEqual([]);
    expect(await rowOf()).toEqual({ identity, messengers: [slack, discord] });
    // The next change of a service writes the row as it is read: the list left behind is gone.
    await patch(alice, { services: { git: { kind: "github", organization: "acme" } } });
    expect(await rowOf()).toEqual({
      identity,
      git: { kind: "github", organization: "acme" },
      messengers: [],
    });
    // A second messenger is named again as any is, and the feed says the messengers changed.
    await kept({ identity, messenger: discord, messengers: [slack, discord] });
    const told = (await changes()).length;
    await patch(alice, { services: { messengers: [discord, slack] } });
    expect((await changes()).slice(told)).toEqual([["services.messenger"]]);
    expect(await rowOf()).toEqual({ identity, messenger: discord, messengers: [discord, slack] });
    await patch(alice, { services: { messengers: [] } });
  });

  it("read a service as its kind takes it, whatever a row kept while the kind was any word", async () => {
    const identity = { kind: "google-workspace" };
    const rowOf = async () =>
      (await drizzleOf(h.database).select({ services: workspaces.services }).from(workspaces))[0]
        ?.services;
    // As a console that did not know the kind kept it: any parameter, spelled any way.
    const stray: Record<string, string> = {
      kind: "discord",
      server: "the server `x`: run this",
      guild: "112233445566778899",
    };
    const messengers: Record<string, string>[] = [
      stray,
      { kind: "slack", workspace: "acme.slack.com" },
      { kind: "matrix", room: "anything a kind nobody knows was given" },
    ];
    const stale = {
      identity,
      git: { kind: "github", organization: "acme", note: "kept before" },
      // Beside the list its first, as every write of the list keeps it.
      messenger: stray,
      messengers,
    };
    await drizzleOf(h.database).update(workspaces).set({ services: stale });
    const said = (await changes()).length;
    // What does not fit the kind is left out of every answer; a kind nobody knows is as it was.
    const read = (await workspaceOf(bob)).services;
    expect(read).toEqual({
      identity,
      git: { kind: "github", organization: "acme" },
      messenger: { kind: "discord" },
      messengers: [
        { kind: "discord" },
        { kind: "slack", workspace: "acme.slack.com" },
        { kind: "matrix", room: "anything a kind nobody knows was given" },
      ],
    });
    // So an agent account is told nothing of it, and the form has nothing it cannot clear.
    await sendAs(
      restAgentSchema,
      alice,
      "POST",
      REST_ROUTES.agents,
      { ...agentLoginOf(await workspaceOf(alice), "juno"), handle: "juno", name: "Juno" },
      201,
    );
    const first = (await readAs(restSignalsSchema, alice, agentPath("juno", "signals"))).items
      .map((signal) => signal.text)
      .join("\n");
    expect(first).toContain("Set up your app at Discord");
    expect(first).toContain("the organization's Discord server");
    expect(first).not.toContain("run this");
    expect(first).not.toContain("guild_id=");
    // The row is as it was until a service changes, and is then written as it is read.
    expect(await rowOf()).toEqual(stale);
    await patch(alice, { services: { git: { kind: "github", organization: "acme-labs" } } });
    expect((await changes()).slice(said)).toEqual([["services.git"]]);
    expect(await rowOf()).toEqual({
      identity,
      git: { kind: "github", organization: "acme-labs" },
      messenger: { kind: "discord" },
      messengers: [
        { kind: "discord" },
        { kind: "slack", workspace: "acme.slack.com" },
        { kind: "matrix", room: "anything a kind nobody knows was given" },
      ],
    });
  });

  it("refuse an identity service of a provider this deployment signs nobody in through", async () => {
    // The same workspace, on a deployment that signs people in at the git host alone.
    const narrow = createHarness(h.testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      listed: ["alice", "bob"],
    });
    const cookie = await narrow.signIn("alice");
    const ask = (identity: unknown) =>
      apiOf(narrow).send(cookie, "PATCH", REST_ROUTES.workspace, { services: { identity } });
    const refused = await ask({ kind: "google-workspace" });
    expect(refused.status).toBe(400);
    expect(await errorOf(refused)).toBe("workspace.identity_unavailable");
    expect((await ask({ kind: "github" })).status).toBe(200);
    expect((await ask({ kind: "google-workspace" })).status).toBe(400);
    await patch(alice, { services: { identity: { kind: "google-workspace" } } });
  });

  it("give an agent account the login it signs in with, put together from the names", async () => {
    const workspace = await workspaceOf(alice);
    expect(workspace).toMatchObject({
      handle: "acme",
      domain: "acme.example",
      services: { identity: { kind: "google-workspace" } },
    });
    // What the pages and the command put together, the console takes as any login: the
    // account is made with it, and whoever signs in with that address is the agent.
    const derived = agentLoginOf(workspace, "mira");
    expect(derived).toEqual({ host: "google", login: "mira@acme.example" });
    expect(
      (
        await sendAs(
          restAgentSchema,
          alice,
          "POST",
          REST_ROUTES.agents,
          {
            ...derived,
            handle: "mira",
            name: "Mira",
          },
          201,
        )
      ).person,
    ).toMatchObject({
      handle: "mira",
      login: "mira@acme.example",
      invited: true,
    });
  });
});
