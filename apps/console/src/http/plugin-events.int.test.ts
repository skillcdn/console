import process from "node:process";
import {
  pluginPath,
  projectPath,
  REST_ROUTES,
  type RestEvent,
  type RestEvents,
  restEventsSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf, bearer } from "../testing/api.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { GATE_PLUGIN_DIR, HELLO_PLUGIN_DIR } from "../testing/plugins.js";

// Who reads a plugin's events (docs/specs/plugins/rest-and-command.md, "REST", `GET .../events`):
// an administrator every one; anyone else those of a project they may see, as that project's feed
// shows them, and of what belongs to no project their own doing and what the console says of
// the plugin with nobody in it. Two plugins against a real database and a real host: `gate`,
// whose events are its private board project's, and `hello`, which has no board project. Needs
// PostgreSQL, the compiled host and the example plugin built.

const h = pluginsOn(process.env, { hello: HELLO_PLUGIN_DIR, gate: GATE_PLUGIN_DIR });
const { get, readAs, idOf, tokenOf } = apiOf(h);
const { enable, grantTo, invoked, listIn } = pluginApiOf(h);
let alice: string;
let bob: string;
let carol: string;
let carolId: string;

const BOARD = "gate-board";

/** A page of a plugin's events as whoever the headers carry reads it. */
async function page(key: string, headers: Record<string, string>, query = ""): Promise<RestEvents> {
  return await readAs(restEventsSchema, headers, `${pluginPath(key, "events")}${query}`);
}

const events = async (key: string, cookie: string, query = ""): Promise<RestEvent[]> =>
  (await page(key, { cookie }, query)).items;

/** An event in a word: its kind, and who did it. */
const said = (event: RestEvent): string =>
  `${event.kind} ${event.actor?.login.toLowerCase() ?? "console"}`;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  carol = await h.signIn("carol");
  const bobId = await idOf(bob);
  carolId = await idOf(carol);

  // Gate, on a private board project of its own: bob is listed in it, carol is not.
  expect(
    (
      await enable(alice, "gate", {
        consent: ["endpoints", "files"],
        board: {
          create: { key: BOARD, name: "Gate board", description: "Where the gate decides." },
        },
        projects: [BOARD],
      })
    ).board?.key,
  ).toBe(BOARD);
  await listIn(alice, BOARD, bobId);
  await invoked(bob, "gate", ["plan", "Mend the hinge", "--token", "hush"]);
  await invoked(alice, "gate", ["decide"]);
  await grantTo(alice, "gate", {
    role: "boss",
    person: bobId,
  });

  // Hello, with no board project: what it leaves belongs to no project.
  await enable(alice, "hello", { consent: ["people:read"] });
  await invoked(bob, "hello", ["greet", "Dana"]);
  await invoked(carol, "hello", ["greet", "Erin", "--text", "A word between the two of us"]);
  await invoked(alice, "hello", ["greet", "Finn"]);
  await invoked(bob, "hello", ["greet", "Gale"]);
  await invoked(bob, "hello", ["greet", "Hugo"]);
  // The console's own word of the plugin, as a job that failed leaves it: nobody's doing.
  await h.plugins.recordFailure("hello", undefined, "the job tidy failed (plugin.timeout)");
  await grantTo(alice, "hello", {
    role: "greeter",
    person: carolId,
  });
}, 120_000);

describe("a plugin's events", () => {
  it("are all an administrator's to read, whatever their project and whoever did them", async () => {
    expect((await events("gate", alice)).map(said)).toEqual([
      "plugin.granted alice",
      "plugin.command alice",
      "plugin.command bob",
      "plugin.enabled alice",
    ]);
    expect((await events("hello", alice)).map(said)).toEqual([
      "plugin.granted alice",
      "plugin.failed console",
      "plugin.command bob",
      "plugin.command bob",
      "plugin.command alice",
      "plugin.command carol",
      "plugin.command bob",
      "plugin.enabled alice",
    ]);
  });

  it("of a private project are read by its members as its feed shows them, and by nobody outside it", async () => {
    // Bob is in the board project: what the route answers him is what the project's own feed does.
    const feed = await readAs(
      restEventsSchema,
      bob,
      `${projectPath(BOARD, "events")}?after=0&limit=100`,
    );
    const ofGate = feed.items.filter((event) => event.plugin === "gate").map((event) => event.id);
    expect(ofGate).toHaveLength(4);
    const forBob = await events("gate", bob);
    expect(forBob.map((event) => event.id)).toEqual([...ofGate].reverse());
    expect(forBob.map(said)).toContain("plugin.command alice");

    // Carol knows of the plugin, which is enabled, and is in no role of its board project: the
    // project's feed is not hers, and neither are its events here, with no word that there are any.
    expect((await get(carol, pluginPath("gate"))).status).toBe(200);
    expect((await get(carol, projectPath(BOARD, "events"))).status).toBe(404);
    expect(await page("gate", { cookie: carol })).toEqual({ items: [], more: false });
    expect(await page("gate", { cookie: carol }, "?kind=plugin.command&limit=1")).toEqual({
      items: [],
      more: false,
    });
  });

  it("of no project are a member's own, and what the console says of the plugin; never another person's doing", async () => {
    const forBob = await events("hello", bob);
    expect(forBob.map(said)).toEqual([
      "plugin.failed console",
      "plugin.command bob",
      "plugin.command bob",
      "plugin.command bob",
    ]);
    expect(forBob[0]?.data.problem).toBe("the job tidy failed (plugin.timeout)");
    // Carol's command and its words, the administrator's, who enabled the plugin and whom a
    // role went to: none of it is bob's to read.
    const text = JSON.stringify(forBob);
    expect(text).not.toContain("Erin");
    expect(text).not.toContain("A word between the two of us");
    expect(text).not.toContain("Finn");
    expect(text).not.toContain("greeter");

    const forCarol = await events("hello", carol);
    expect(forCarol.map(said)).toEqual(["plugin.failed console", "plugin.command carol"]);
    expect(forCarol[1]?.data.args).toMatchObject({ to: "Erin" });
  });

  it("of no project are read in the workspace's own feed as on the plugin's, never another person's doing", async () => {
    const workspaceFeed = async (cookie: string): Promise<RestEvent[]> => {
      return (
        await readAs(restEventsSchema, cookie, `${REST_ROUTES.events}?after=0&limit=100`)
      ).items
        .filter((event) => event.plugin === "hello")
        .reverse();
    };
    // The workspace's feed holds what the plugin with no board project left, and a member reads
    // of it what the plugin's own events answer them, no more: not carol's command and its words.
    const forBob = await workspaceFeed(bob);
    expect(forBob.map((event) => event.id)).toEqual(
      (await events("hello", bob)).map((event) => event.id),
    );
    const text = JSON.stringify(forBob);
    expect(text).not.toContain("Erin");
    expect(text).not.toContain("A word between the two of us");
    expect(text).not.toContain("greeter");
    // An administrator reads every one there, as on the plugin's.
    expect((await workspaceFeed(alice)).map((event) => event.id)).toEqual(
      (await events("hello", alice)).map((event) => event.id),
    );
  });

  it("keep the kind and the paging under what the reader may see", async () => {
    // Of one kind: bob's three commands and no other person's, two a page.
    const first = await page("hello", { cookie: bob }, "?kind=plugin.command&limit=2");
    expect(first.items.map(said)).toEqual(["plugin.command bob", "plugin.command bob"]);
    expect(first.more).toBe(true);
    const second = await page("hello", { cookie: bob }, "?kind=plugin.command&limit=2&offset=2");
    expect(second.items.map(said)).toEqual(["plugin.command bob"]);
    expect(second.more).toBe(false);
    expect(await page("hello", { cookie: bob }, "?kind=plugin.granted")).toEqual({
      items: [],
      more: false,
    });

    // Read a page of one at a time, the pages are the whole of what bob may see, in order, with
    // no page left empty by an event that is not his and `more` false exactly at the end.
    const whole = await events("hello", bob);
    const walked: number[] = [];
    for (let offset = 0; offset < 10; offset += 1) {
      const one = await page("hello", { cookie: bob }, `?limit=1&offset=${offset}`);
      expect(one.items).toHaveLength(1);
      walked.push(...one.items.map((event) => event.id));
      if (!one.more) {
        break;
      }
    }
    expect(walked).toEqual(whole.map((event) => event.id));
    expect(await page("hello", { cookie: bob }, `?limit=1&offset=${whole.length}`)).toEqual({
      items: [],
      more: false,
    });
  });

  it("are read with a token as by the person who made it", async () => {
    const agentOf = async (cookie: string) => bearer(await tokenOf(cookie, "Claude Code"));
    const bobsAgent = await agentOf(bob);
    for (const key of ["hello", "gate"]) {
      expect(await page(key, bobsAgent)).toEqual(await page(key, { cookie: bob }));
    }
    const carolsAgent = await agentOf(carol);
    expect(await page("gate", carolsAgent)).toEqual({ items: [], more: false });
    expect((await page("hello", carolsAgent)).items.map(said)).toEqual([
      "plugin.failed console",
      "plugin.command carol",
    ]);
    // An administrator's agent reads what the administrator reads.
    const alicesAgent = await agentOf(alice);
    for (const key of ["hello", "gate"]) {
      expect(await page(key, alicesAgent)).toEqual(await page(key, { cookie: alice }));
    }
    expect((await h.request(pluginPath("hello", "events"))).status).toBe(401);
  });

  it("are asked for again at every read: listed in the project, its events are the member's from then on", async () => {
    await listIn(alice, BOARD, carolId);
    expect((await events("gate", carol)).map(said)).toEqual(
      (await events("gate", alice)).map(said),
    );
  });
});
