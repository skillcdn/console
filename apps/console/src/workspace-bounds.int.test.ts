import {
  agentPath,
  projectPath,
  REST_ROUTES,
  restAgentSchema,
  restAgentSessionSchema,
  restNotificationsSchema,
  restPersonSchema,
  restRunSchema,
  restTaskSchema,
  restWorkspaceUsageSchema,
  WORKSPACE_BOUNDS,
} from "@skillcdn/console/api";
import { and, eq } from "drizzle-orm";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { boundSaid } from "./db/queries/board-wakes.js";
import { noteBoundsNear, workspaceUsageOf } from "./db/queries/usage.js";
import { artifacts, events, workspaces } from "./db/schema.js";
import { BoundsWatch } from "./jobs/bounds-watch.js";
import { type Quotas, quotasOf } from "./quotas.js";
import { apiOf, bearer, boardOf, errorOf, formOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type HarnessOptions } from "./testing/harness.js";
import { tinyPng } from "./testing/picture-bytes.js";

// What a workspace holds as a whole against what its deployment lets it (ADR-0365): the usage an
// administrator reads, the one request more that is refused at a bound and nothing else, and the
// word the administrators are sent once when a bound comes near. One database, and a console
// over it for each set of bounds, as a process started with another setting is; the describes
// run in order. Needs PostgreSQL.

const OPTIONS: HarnessOptions = {
  providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
  // Whoever signs in with an address of this domain is let in, and those listed by their login.
  domains: ["acme.test"],
  listed: ["alice", "bob", "carol", "erin@mail.test"],
  admins: ["alice"],
};
const h = boardOf(process.env.TEST_DATABASE_URL, OPTIONS);
const { get, send, readAs, sendAs, idOf, commandOf, tokenOf, makeAgent } = apiOf(h);

let alice: string;
let workspaceId: string;

/** A console over the same database, held to other bounds. */
const heldTo = (quotas: Partial<Quotas>, limits?: HarnessOptions["limits"]) =>
  createHarness(h.testDatabase, { ...OPTIONS, quotas, limits });

const usageOf = async (on: Pick<typeof h, "request" | "signIn">, as: string) =>
  Object.fromEntries(
    (await apiOf(on).readAs(restWorkspaceUsageSchema, as, REST_ROUTES.workspaceUsage)).items.map(
      (item) => [item.bound, item],
    ),
  );

const patch = (on: Pick<typeof h, "request" | "signIn">, as: string, id: string, body: unknown) =>
  apiOf(on).send(as, "PATCH", `${REST_ROUTES.people}/${id}`, body);

beforeAll(async () => {
  alice = await h.signIn("alice");
  const [workspace] = await drizzleOf(h.database).select({ id: workspaces.id }).from(workspaces);
  workspaceId = workspace?.id ?? "";
});

describe("what the workspace holds", () => {
  it("is read by an administrator: each thing, how much there is, and no bound where none is set", async () => {
    await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
    const usage = await readAs(restWorkspaceUsageSchema, alice, REST_ROUTES.workspaceUsage);
    expect(usage.items).toEqual([
      // The package's own bound on projects holds on every console.
      { bound: "projects", used: 1, limit: 500, near: false },
      { bound: "people", used: 1, limit: null, near: false },
      { bound: "agentAccounts", used: 0, limit: null, near: false },
      { bound: "storedBytes", used: 0, limit: null, near: false },
      { bound: "plugins", used: 0, limit: null, near: false },
    ]);
  });

  it("is read through an administrator's own command and their agent's token, as they read it", async () => {
    for (const secret of [await commandOf(alice), await tokenOf(alice, "helper")]) {
      const answered = await get(bearer(secret), REST_ROUTES.workspaceUsage);
      expect(answered.status).toBe(200);
      expect(restWorkspaceUsageSchema.parse(await answered.json()).items).toHaveLength(5);
    }
  });

  it("is refused to a member, to an agent account that does not administer, and to nobody", async () => {
    const nobody = await h.request(REST_ROUTES.workspaceUsage);
    expect(nobody.status).toBe(401);
    const bob = await h.signIn("bob");
    const member = await get(bob, REST_ROUTES.workspaceUsage);
    expect(member.status).toBe(403);
    expect(await errorOf(member)).toBe("auth.forbidden");
    expect(
      (await get(bearer(await tokenOf(bob, "helper")), REST_ROUTES.workspaceUsage)).status,
    ).toBe(403);
    // An agent account is a member of its own: refused as a member, read as an administrator.
    const miraId = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
    const mira = await h.signIn("carol");
    expect((await get(mira, REST_ROUTES.workspaceUsage)).status).toBe(403);
    expect((await patch(h, alice, miraId, { role: "admin" })).status).toBe(200);
    expect((await usageOf(h, mira)).agentAccounts).toMatchObject({ used: 1, limit: null });
    expect((await patch(h, alice, miraId, { role: "member" })).status).toBe(200);
    expect((await get(mira, REST_ROUTES.workspaceUsage)).status).toBe(403);
    // Nothing is written by asking, and no other verb is there.
    expect((await send(alice, "POST", REST_ROUTES.workspaceUsage, {})).status).toBe(404);
  });
});

describe("the people a workspace holds at most", () => {
  it("refuses the sign-in of one more, and no sign-in of someone who is in", async () => {
    // Alice and Bob are in: two people. Mira is an agent account, and no person.
    const bounded = heldTo({ people: 2 });
    try {
      expect(await usageOf(bounded, alice)).toMatchObject({
        people: { used: 2, limit: 2, near: true },
        agentAccounts: { used: 1, limit: null, near: false },
      });
      // Dave is let in by the workspace's domain, and would be the third.
      // He is told that it is full, and not that nobody added him: his administrator did.
      await expect(bounded.signIn("dave")).rejects.toThrow("sign_in=full");

      expect(bounded.logs.map((line) => line.msg)).toContain(
        "a sign-in was refused: the workspace holds as many members as it may",
      );
      // Whoever is in signs in as before, and so does an agent account, which is no person.
      await bounded.signIn("alice");
      await bounded.signIn("bob");
      await bounded.signIn("carol");
      expect((await usageOf(bounded, alice)).people?.used).toBe(2);
    } finally {
      await bounded.close();
    }
  });

  it("makes room when someone is taken out, and refuses taking one back in where it is full", async () => {
    const bounded = heldTo({ people: 2 });
    try {
      const bobId = await idOf(await h.signIn("bob"));
      expect((await patch(bounded, alice, bobId, { status: "deactivated" })).status).toBe(200);
      expect((await usageOf(bounded, alice)).people).toMatchObject({ used: 1, near: false });
      const dave = await bounded.signIn("dave");
      expect((await usageOf(bounded, alice)).people).toMatchObject({ used: 2, near: true });
      const back = await patch(bounded, alice, bobId, { status: "active" });
      expect(back.status).toBe(409);
      expect(await errorOf(back)).toBe("workspace.too_many_people");
      // Whatever else is changed of someone who is out is changed: only the one more is refused.
      expect((await patch(bounded, alice, bobId, { title: "Away" })).status).toBe(200);
      // Out again, Dave leaves room for Bob.
      const daveId = await apiOf(bounded).idOf(dave);
      expect((await patch(bounded, alice, daveId, { status: "deactivated" })).status).toBe(200);
      const taken = await patch(bounded, alice, bobId, { status: "active" });
      expect(taken.status).toBe(200);
      expect(restPersonSchema.parse(await taken.json()).status).toBe("active");
    } finally {
      await bounded.close();
    }
  });

  it("holds while a workspace's own bound holds, and the set's again from the moment that ends", async () => {
    // The set says two people; the workspace's own row says three, until a moment.
    let now = new Date("2031-03-31T23:00:00.000Z");
    const bounded = createHarness(h.testDatabase, {
      ...OPTIONS,
      clock: { now: () => now },
      quotas: { people: 2 },
      limits: {
        own: { quotas: { people: 3 }, until: new Date("2031-04-01T00:00:00.000Z") },
        protect: undefined,
      },
    });
    try {
      const admin = await bounded.signIn("alice");
      expect((await usageOf(bounded, admin)).people).toMatchObject({ used: 2, limit: 3 });
      const erin = await bounded.signIn("erin");
      const erinId = await apiOf(bounded).idOf(erin);
      // Past the moment, in the same process: three are in, the set lets two, and nobody is put out.
      now = new Date("2031-04-01T00:00:01.000Z");
      const after = await bounded.signIn("alice");
      expect((await usageOf(bounded, after)).people).toMatchObject({
        used: 3,
        limit: 2,
        near: true,
      });
      expect((await apiOf(bounded).get(erin, REST_ROUTES.me)).status).toBe(200);
      expect((await patch(bounded, after, erinId, { status: "deactivated" })).status).toBe(200);
      const back = await patch(bounded, after, erinId, { status: "active" });
      expect(back.status).toBe(409);
      expect(await errorOf(back)).toBe("workspace.too_many_people");
    } finally {
      await bounded.close();
    }
  });
});

describe("the agent accounts a workspace holds at most", () => {
  const otis = { login: "acme-otis", handle: "otis", name: "Otis" };
  const nell = { login: "acme-nell", handle: "nell", name: "Nell" };

  it("refuses one more made, and one more made of a person, by a code of its own", async () => {
    // Mira is in: one agent account.
    const bounded = heldTo({ agentAccounts: 2 });
    const on = apiOf(bounded);
    try {
      const otisId = await on.makeAgent(alice, otis);
      expect((await usageOf(bounded, alice)).agentAccounts).toMatchObject({
        used: 2,
        limit: 2,
        near: true,
      });
      const more = await on.send(alice, "POST", REST_ROUTES.agents, { host: "gh", ...nell });
      expect(more.status).toBe(409);
      expect(await errorOf(more)).toBe("workspace.too_many_agents");
      // What the request itself has wrong is said first: the bound is the last thing asked.
      const again = await on.send(alice, "POST", REST_ROUTES.agents, {
        host: "gh",
        ...otis,
        handle: "otis-again",
      });
      expect(again.status).toBe(409);
      expect(await errorOf(again)).toBe("agent.exists");
      const converted = await on.send(alice, "POST", REST_ROUTES.agents, {
        host: "gh",
        login: "bob",
        handle: "bobby",
        name: "Bobby",
        convert: true,
      });
      expect(converted.status).toBe(409);
      expect(await errorOf(converted)).toBe("workspace.too_many_agents");
      // An account taken out makes room, and is not taken back in where it is full.
      expect((await patch(bounded, alice, otisId, { status: "deactivated" })).status).toBe(200);
      await on.sendAs(
        restAgentSchema,
        alice,
        "POST",
        REST_ROUTES.agents,
        { host: "gh", ...nell },
        201,
      );
      const back = await patch(bounded, alice, otisId, { status: "active" });
      expect(back.status).toBe(409);
      expect(await errorOf(back)).toBe("workspace.too_many_agents");
      // People are counted apart: the bound on accounts refuses no person.
      await bounded.signIn("bob");
    } finally {
      await bounded.close();
    }
  });
});

describe("the bytes a workspace's files hold together at most", () => {
  it("refuses the file that would pass the bound before any byte is kept, in whichever project", async () => {
    let now = new Date("2031-05-01T09:00:00.000Z");
    const bounded = createHarness(h.testDatabase, {
      ...OPTIONS,
      clock: { now: () => now },
      quotas: { storedBytes: 12 },
    });
    const on = apiOf(bounded);
    try {
      const admin = await bounded.signIn("alice");
      const file = (path: string, bytes: number, body?: string) =>
        on.send(
          admin,
          "POST",
          path,
          formOf(body === undefined ? {} : { body }, [
            { name: "notes.txt", type: "text/plain", bytes: "x".repeat(bytes) },
          ]),
        );
      const project = async (key: string) => {
        await bounded.project(admin, { key, name: key, visibility: "workspace" });
        const at = projectPath(key);
        const task = await on.sendAs(restTaskSchema, admin, "POST", `${at}/tasks`, {
          title: "Draw",
        });
        const run = await on.sendAs(restRunSchema, admin, "POST", `${at}/runs`, {
          taskId: task.id,
        });
        return { at, task, run };
      };
      const one = await project("bytes-one");
      const two = await project("bytes-two");
      // Eight bytes in one project; eight more in another would be sixteen of the workspace's twelve.
      expect((await file(`${one.at}/runs/${one.run.id}/files`, 8)).status).toBe(201);
      const over = await file(`${two.at}/runs/${two.run.id}/files`, 8);
      expect(over.status).toBe(409);
      expect(await errorOf(over)).toBe("workspace.too_many_bytes");
      expect(
        await drizzleOf(bounded.database)
          .select({ id: artifacts.id })
          .from(artifacts)
          .where(and(eq(artifacts.runId, two.run.id), eq(artifacts.kind, "file"))),
      ).toEqual([]);
      // A comment's file counts the same: four fill the bound, one more is over it.
      expect((await file(`${two.at}/tasks/${two.task.id}/comments`, 4, "Here.")).status).toBe(201);
      const commentOver = await file(`${two.at}/tasks/${two.task.id}/comments`, 1, "And here.");
      expect(commentOver.status).toBe(409);
      expect(await errorOf(commentOver)).toBe("workspace.too_many_bytes");
      expect(await usageOf(bounded, admin)).toMatchObject({
        storedBytes: { used: 12, limit: 12, near: true },
      });
      // Everything else goes on at the bound: a read, a task, a comment with no file.
      expect((await on.get(admin, `${one.at}/runs/${one.run.id}`)).status).toBe(200);
      expect((await on.send(admin, "POST", `${two.at}/tasks`, { title: "Another" })).status).toBe(
        201,
      );
      expect(
        (
          await on.send(admin, "POST", `${two.at}/tasks/${two.task.id}/comments`, {
            body: "Words.",
          })
        ).status,
      ).toBe(201);
      // What is removed makes room at once.
      await drizzleOf(bounded.database)
        .delete(artifacts)
        .where(and(eq(artifacts.runId, one.run.id), eq(artifacts.kind, "file")));
      expect((await file(`${one.at}/runs/${one.run.id}/files`, 8)).status).toBe(201);
      // And what was kept a moment ago takes it.
      const within = await file(`${one.at}/runs/${one.run.id}/files`, 1);
      expect(within.status).toBe(409);
      expect(await errorOf(within)).toBe("workspace.too_many_bytes");
      now = new Date(now.getTime() + 61_000);
      expect((await usageOf(bounded, await bounded.signIn("alice"))).storedBytes?.used).toBe(12);
    } finally {
      await bounded.close();
    }
  });

  /** A console with room for so many bytes more than its files hold, and a task with a run and a page in a project of its own. */
  const roomFor = async (bytes: number, key: string) => {
    const held = (await workspaceUsageOf(h.database, workspaceId)).storedBytes;
    const bounded = heldTo({ storedBytes: held + bytes });
    const on = apiOf(bounded);
    await bounded.project(alice, { key, name: key, visibility: "workspace" });
    const at = projectPath(key);
    const task = await on.sendAs(restTaskSchema, alice, "POST", `${at}/tasks`, { title: "Draw" });
    const run = await on.sendAs(restRunSchema, alice, "POST", `${at}/runs`, { taskId: task.id });
    const page = await on.send(alice, "PUT", `${at}/docs/notes`, {
      title: "Notes",
      body: "Words.",
    });
    expect(page.status).toBe(201);
    const hand = (path: string, parts: Record<string, unknown> = {}, size = 400) =>
      on.send(
        alice,
        "POST",
        path,
        formOf(parts, [{ name: "notes.txt", type: "text/plain", bytes: "x".repeat(size) }]),
      );
    return {
      bounded,
      on,
      held,
      ways: {
        run: () => hand(`${at}/runs/${run.id}/files`),
        comment: () => hand(`${at}/tasks/${task.id}/comments`, { body: "Here." }),
        decision: () =>
          hand(`${at}/decisions`, {
            decision: { question: "Which?", options: [{ label: "This" }, { label: "That" }] },
          }),
        page: () => hand(`${at}/docs/notes/files`),
        signal: () =>
          hand(`${REST_ROUTES.agents}/mira/signals`, { signal: { kind: "tell", text: "Look." } }),
      },
    };
  };
  const heldNow = async () => (await workspaceUsageOf(h.database, workspaceId)).storedBytes;

  it("keeps as many as there is room for of those sent at once, whichever way each comes in", async () => {
    const { bounded, held, ways } = await roomFor(1000, "at-once");
    try {
      const senders = Object.values(ways);
      const answered = await Promise.all(
        Array.from({ length: 30 }, (_, n) => (senders[n % senders.length] ?? ways.run)()),
      );
      expect(answered.filter((one) => one.status === 201)).toHaveLength(2);
      const refused = answered.filter((one) => one.status !== 201);
      for (const one of refused) {
        expect([one.status, await errorOf(one)]).toEqual([409, "workspace.too_many_bytes"]);
      }
      expect(await heldNow()).toBe(held + 800);
    } finally {
      await bounded.close();
    }
  });

  it("counts a file whichever way it came in, and has room for none more by any", async () => {
    const { bounded, on, held, ways } = await roomFor(2000, "every-way");
    try {
      let so = held;
      for (const [way, hand] of Object.entries(ways)) {
        expect((await hand()).status, way).toBe(201);
        so += 400;
        expect(await heldNow(), way).toBe(so);
      }
      for (const [way, hand] of Object.entries(ways)) {
        const over = await hand();
        expect([over.status, await errorOf(over)], way).toEqual([409, "workspace.too_many_bytes"]);
      }
      // A picture of an agent account's session too, which its runner hands in.
      const secret = bearer(await commandOf(await h.signIn("carol")));
      const session = await on.sendAs(
        restAgentSessionSchema,
        secret,
        "POST",
        agentPath("me", "sessions"),
        {
          product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
          model: null,
          effort: null,
          resumed: false,
          machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
        },
      );
      const picture = tinyPng();
      const show = (through: Pick<typeof h, "request" | "signIn">) =>
        apiOf(through).send(
          secret,
          "POST",
          agentPath("me", "sessions", session.id, "files"),
          formOf({}, [{ name: "screen.png", type: "image/png", bytes: picture }]),
        );
      const over = await show(bounded);
      expect([over.status, await errorOf(over)]).toEqual([409, "workspace.too_many_bytes"]);
      expect(await heldNow()).toBe(so);
      expect((await show(h)).status).toBe(201);
      expect(await heldNow()).toBe(so + picture.byteLength);
      // Words are no file: a comment and a tell with none are taken where the files are full.
      expect(
        (
          await on.send(alice, "POST", `${REST_ROUTES.agents}/mira/signals`, {
            kind: "tell",
            text: "No file.",
          })
        ).status,
      ).toBe(201);
    } finally {
      await bounded.close();
    }
  });

  it("is each console's own setting: a console with no bound keeps the file", async () => {
    const run = await sendAs(restRunSchema, alice, "POST", `${projectPath("web")}/runs`, {
      taskId: (
        await sendAs(restTaskSchema, alice, "POST", `${projectPath("web")}/tasks`, {
          title: "Draw",
        })
      ).id,
    });
    const kept = await send(
      alice,
      "POST",
      `${projectPath("web")}/runs/${run.id}/files`,
      formOf({}, [{ name: "notes.txt", type: "text/plain", bytes: "x".repeat(64) }]),
    );
    expect(kept.status).toBe(201);
  });
});

describe("a bound come near", () => {
  const near = async () =>
    (
      await drizzleOf(h.database)
        .select({ data: events.data, actorId: events.actorId })
        .from(events)
        .where(eq(events.kind, "workspace.bound_near"))
        .orderBy(events.id)
    ).map((event) => [event.data.bound, event.actorId]);
  const watching = (quotas: Partial<Quotas>, lines: Record<string, unknown>[] = []) =>
    new BoundsWatch({
      database: h.database,
      workspaceId: async () => workspaceId,
      quotas: quotasOf(quotas),
      clock: { now: () => new Date() },
      logger: pino(
        { level: "info" },
        { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
      ),
    });

  it("is written down once a crossing, and again only after it fell back under", async () => {
    const used = await workspaceUsageOf(h.database, workspaceId);
    expect(used.people).toBeGreaterThanOrEqual(2);
    // Far from every bound: nothing is written.
    await watching({ people: used.people * 2 }).sweep();
    expect(await near()).toEqual([]);
    // At four fifths, or over: one event, the console's own, and none for a pass that finds the same.
    const lines: Record<string, unknown>[] = [];
    const full = watching({ people: used.people }, lines);
    await full.sweep();
    await full.sweep();
    expect(await near()).toEqual([["people", null]]);
    expect(lines.map((line) => [line.msg, line.bounds])).toEqual([
      ["the workspace came near what it may hold", ["people"]],
    ]);
    // Another worker's pass at the same moment tells nothing again.
    await Promise.all([
      watching({ people: used.people }).sweep(),
      watching({ people: used.people }).sweep(),
    ]);
    expect(await near()).toEqual([["people", null]]);
    // Fallen back under: nothing is said, and the crossing is forgotten.
    await watching({ people: used.people * 2 }).sweep();
    expect(await near()).toEqual([["people", null]]);
    expect(
      (await drizzleOf(h.database).select({ near: workspaces.boundsNear }).from(workspaces))[0]
        ?.near,
    ).toEqual([]);
    // Near again, and another bound with it: each is a crossing.
    await watching({ people: used.people, agentAccounts: used.agentAccounts }).sweep();
    expect(await near()).toEqual([
      ["people", null],
      ["agentAccounts", null],
      ["people", null],
    ]);
  });

  it("is told to the administrators, each once, and to nobody else", async () => {
    const wakes = wakesOf(h, { now: () => new Date() });
    try {
      await wakes.sweep();
      await wakes.sweep();
    } finally {
      await wakes.close();
    }
    const bellOf = async (cookie: string) =>
      restNotificationsSchema
        .parse(await (await get(cookie, `${REST_ROUTES.notifications}?limit=200`)).json())
        .items.filter((one) => one.event.kind === "workspace.bound_near")
        .map((one) => [one.kind, one.event.data.bound])
        .sort();
    expect(await bellOf(alice)).toEqual([
      ["workspace", "agentAccounts"],
      ["workspace", "people"],
      ["workspace", "people"],
    ]);
    expect(await bellOf(await h.signIn("bob"))).toEqual([]);
    expect(await bellOf(await h.signIn("carol"))).toEqual([]);
  });

  it("names what makes room where it is full, and nothing that cannot be done", () => {
    for (const bound of WORKSPACE_BOUNDS) {
      const said = boundSaid(bound);
      expect(said, bound).not.toContain("things");
      expect(said, bound).toMatch(
        bound === "projects" || bound === "storedBytes"
          ? /only whoever runs the console can make room, by a wider bound: (no project can|the files of a project cannot) be deleted/
          : /one more is .* once another is (deactivated|turned off)/,
      );
    }
    // What a later console counts is told of without a word of what would make room.
    expect(boundSaid("constructor")).toBe(
      "The workspace holds four fifths or more of the things it may. What it holds is on the workspace's settings.",
    );
  });

  it("keeps what was near where it is asked to keep the same, and writes nothing", async () => {
    const before = (await near()).length;
    expect(
      await noteBoundsNear(h.database, {
        workspaceId,
        near: ["people", "agentAccounts", "people"],
        now: new Date(),
      }),
    ).toEqual([]);
    expect(await near()).toHaveLength(before);
    expect(
      await noteBoundsNear(h.database, {
        workspaceId: "0199c4d8-0000-7000-8000-00000000ffff",
        near: ["people"],
        now: new Date(),
      }),
    ).toEqual([]);
  });

  it("writes nothing of a console whose deployment set no bound, far from the package's own", async () => {
    // The package's bound on projects holds everywhere, and is far: a pass forgets what stood
    // near under the bounds of before, and writes nothing.
    const before = (await near()).length;
    await watching({}).sweep();
    expect(await near()).toHaveLength(before);
    expect(
      (await drizzleOf(h.database).select({ near: workspaces.boundsNear }).from(workspaces))[0]
        ?.near,
    ).toEqual([]);
    // Near the package's own bound on projects, a console with no setting is told as any is.
    const { projects } = await workspaceUsageOf(h.database, workspaceId);
    await watching({ projectsPerWorkspace: projects }).sweep();
    expect((await near()).at(-1)).toEqual(["projects", null]);
  });
});
