import { createHash } from "node:crypto";
import {
  MAX_PROJECT_ICON_BYTES,
  projectPath,
  REST_ROUTES,
  restDocumentSchema,
  restEventsSchema,
  restGoalSchema,
  restMemberSchema,
  restMembersSchema,
  restPeopleSchema,
  restProjectSchema,
  restProjectsSchema,
  restRunSchema,
  restTaskSchema,
  restTasksSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { archiveStaleTasks } from "./db/queries/tasks.js";
import { tasks } from "./db/schema.js";
import { Archivist } from "./jobs/archivist.js";
import { apiOf, bearer, boardOf, errorOf, formOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness } from "./testing/harness.js";
import { tinyPng } from "./testing/picture-bytes.js";

// The projects of the REST API: who may ask and change, a project made, listed and configured, its
// members, the feeds, how much of each thing there may be, and what is put away. Every answer is
// parsed with the package's schemas. The describes share one database and run in order. Needs PostgreSQL.

const h = boardOf(process.env.TEST_DATABASE_URL, { providers: [createFixtureProvider()] });
const { get, send, readAs, sendAs } = apiOf(h);
let alice: string;
let bob: string;

/** The project the board's tests work in, open to the workspace, under its key. */
const IN = projectPath("web");
const { createTask, latestEventIn } = workIn(h, IN);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
});

describe("who may ask", () => {
  it("reads no more of a patch of the person or the workspace than one can hold", async () => {
    for (const path of [REST_ROUTES.me, REST_ROUTES.workspace]) {
      const huge = await send(alice, "PATCH", path, { language: "x".repeat(300 * 1024) });
      expect(huge.status, path).toBe(413);
      expect(await errorOf(huge)).toBe("request.too_large");
    }
  });

  it("answers nobody with a refusal, on every route", async () => {
    for (const path of [
      REST_ROUTES.people,
      REST_ROUTES.projects,
      REST_ROUTES.events,
      IN,
      `${IN}/members`,
      `${IN}/tasks`,
      `${IN}/tasks/0199c4d8-0000-7000-8000-000000000010`,
      `${IN}/decisions`,
      `${IN}/runs`,
      `${IN}/events`,
      `${IN}/skills`,
      REST_ROUTES.changes,
    ]) {
      const response = await h.request(path);
      expect(response.status, path).toBe(401);
      expect(await errorOf(response)).toBe("auth.required");
    }
    expect((await send({}, "POST", `${IN}/tasks`)).status).toBe(403);
  });

  it("takes a change only from the console's own pages", async () => {
    const elsewhere = await send(
      { cookie: alice, origin: "https://evil.test" },
      "POST",
      `${IN}/tasks`,
      { title: "Planted" },
    );
    expect(elsewhere.status).toBe(403);
    expect(await errorOf(elsewhere)).toBe("auth.forbidden_origin");
    const noOrigin = await send({ cookie: alice }, "POST", `${IN}/tasks`, { title: "Planted" });
    expect(noOrigin.status).toBe(403);
  });
});

describe("projects", () => {
  it("are made for a person as an administrator makes them (ADR-0045), owned by them, and listed as each may see", async () => {
    // A member makes none; the making itself is tested in projects.int.test.ts.
    const byMember = await send(alice, "POST", REST_ROUTES.projects, { key: "docs", name: "x" });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const docs = await h.project(alice, {
      key: "docs",
      name: "The docs",
      description: "What we write.",
      skillsAddress: "/gh/Acme/Writing@main",
      color: "teal",
      symbol: "Dx",
    });
    expect(docs).toMatchObject({
      key: "docs",
      name: "The docs",
      description: "What we write.",
      visibility: "private",
      skillsAddress: "/gh/acme/writing@main",
      color: "teal",
      symbol: "Dx",
      role: "owner",
      openDecisions: 0,
      openRuns: 0,
    });
    // Alice sees both; Bob only the open one, as a member; a private project is nothing to him.
    const mine = await readAs(restProjectsSchema, alice, REST_ROUTES.projects);
    expect(mine.items.map((project) => [project.key, project.role])).toEqual([
      ["docs", "owner"],
      ["web", "owner"],
    ]);
    const his = await readAs(restProjectsSchema, bob, REST_ROUTES.projects);
    expect(his.items.map((project) => [project.key, project.role])).toEqual([["web", "member"]]);
    for (const path of [
      projectPath("docs"),
      `${projectPath("docs")}/tasks`,
      `${projectPath("docs")}/members`,
      `${projectPath("docs")}/events`,
      `${projectPath("docs")}/skills`,
      projectPath("nothing"),
      `${REST_ROUTES.projects}/Not-A-Key`,
      `${REST_ROUTES.projects}/${"k".repeat(41)}`,
    ]) {
      const response = await get(bob, path);
      expect(response.status, path).toBe(404);
      expect(await errorOf(response)).toBe("project.not_found");
    }
    const one = await readAs(restProjectSchema, alice, projectPath("docs"));
    expect(one).toEqual(docs);
    const open = await readAs(restProjectSchema, bob, IN);
    // A project that chose no mark has none: the pages choose one from its key and name.
    expect(open).toMatchObject({
      key: "web",
      role: "member",
      visibility: "workspace",
      color: null,
      symbol: null,
    });
  });

  it("carry an image for their mark: set and taken away by an owner, served to whoever may see the project, and never believed to be what it says", async () => {
    const png = tinyPng();
    const upload = (cookie: string, bytes: Uint8Array, type = "image/png", at = IN) => {
      return send(cookie, "POST", `${at}/icon`, formOf({}, [{ name: "mark.png", type, bytes }]));
    };
    const byMember = await upload(bob, png);
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const svg = await upload(
      alice,
      new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      "image/svg+xml",
    );
    expect(svg.status).toBe(400);
    expect(await errorOf(svg)).toBe("project.invalid_icon");
    const saysPng = await upload(alice, new TextEncoder().encode("not a picture at all"));
    expect(saysPng.status).toBe(400);
    expect(await errorOf(saysPng)).toBe("project.invalid_icon");
    const tooBig = new Uint8Array(MAX_PROJECT_ICON_BYTES + 1);
    tooBig.set(png);
    const large = await upload(alice, tooBig);
    expect(large.status).toBe(413);
    expect(await errorOf(large)).toBe("request.too_large");

    const before = await latestEventIn(alice);
    const set = await upload(alice, png);
    expect(set.status).toBe(200);
    const sha256 = createHash("sha256").update(png).digest("hex");
    expect(restProjectSchema.parse(await set.json()).icon).toEqual({
      sha256,
      contentType: "image/png",
    });
    // The same image again changes nothing and writes nothing.
    expect((await upload(alice, png)).status).toBe(200);
    const since = await readAs(restEventsSchema, alice, `${IN}/events?after=${before}`);
    expect(since.items.map((event) => [event.kind, event.data])).toEqual([
      ["project.updated", { key: "web", name: "The web app", fields: ["icon"] }],
    ]);
    const served = await get(bob, `${IN}/icon`);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("etag")).toBe(`"${sha256}"`);
    expect(served.headers.get("cache-control")).toBe("private, max-age=86400, immutable");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(served.headers.get("content-disposition")).toContain("inline");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(png);
    const cached = await get({ cookie: bob, "if-none-match": `"${sha256}"` }, `${IN}/icon`);
    expect(cached.status).toBe(304);
    // A project one may not see has no image to speak of; one without an image says so.
    expect(await errorOf(await get(bob, `${projectPath("docs")}/icon`))).toBe("project.not_found");
    expect(await errorOf(await get(alice, `${projectPath("docs")}/icon`))).toBe("project.no_icon");

    expect(
      (await sendAs(restProjectSchema, alice, "DELETE", `${IN}/icon`, undefined, 200)).icon,
    ).toBeNull();
    const gone = await get(bob, `${IN}/icon`);
    expect(gone.status).toBe(404);
    expect(await errorOf(gone)).toBe("project.no_icon");
    expect((await send(bob, "DELETE", `${IN}/icon`)).status).toBe(403);
  });

  it("are configured by an owner signed in: never by a member, never with a token", async () => {
    expect(
      await sendAs(
        restProjectSchema,
        alice,
        "PATCH",
        projectPath("docs"),
        {
          name: "Documentation",
          visibility: "workspace",
          skillsAddress: null,
        },
        200,
      ),
    ).toMatchObject({
      name: "Documentation",
      visibility: "workspace",
      skillsAddress: null,
    });
    // The mark is set and given up like the rest, and the board hears which fields changed.
    expect(
      await sendAs(restProjectSchema, alice, "PATCH", projectPath("docs"), {
        color: "pink",
        symbol: "D",
      }),
    ).toMatchObject({
      color: "pink",
      symbol: "D",
    });
    const sinceMarked = await latestEventIn(alice, projectPath("docs"));
    expect(
      await sendAs(restProjectSchema, alice, "PATCH", projectPath("docs"), {
        color: null,
        symbol: null,
      }),
    ).toMatchObject({
      color: null,
      symbol: null,
    });
    expect(
      (
        await readAs(restEventsSchema, alice, `${projectPath("docs")}/events?after=${sinceMarked}`)
      ).items.map((event) => [event.kind, event.data]),
    ).toEqual([
      ["project.updated", { key: "docs", name: "Documentation", fields: ["color", "symbol"] }],
    ]);
    // Open to the workspace now, Bob sees it as a member, and may not change it.
    const byMember = await send(bob, "PATCH", projectPath("docs"), { name: "Mine" });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    // An owner's agent configures as its owner does (ADR-0021), named on what it did; a
    // member's agent is a member.
    const { secret } = await sendAs(restTokenCreatedSchema, alice, "POST", REST_ROUTES.tokens, {
      name: "an owner's agent",
    });
    const byToken = await sendAs(
      restProjectSchema,
      bearer(secret),
      "PATCH",
      projectPath("docs"),
      { name: "Mine" },
      200,
    );
    expect(byToken.name).toBe("Mine");
    const renamed = (
      await readAs(restEventsSchema, alice, `${projectPath("docs")}/events?after=0`)
    ).items.at(-1);
    expect(renamed).toMatchObject({ kind: "project.updated", agent: "an owner's agent" });
    expect(renamed?.actor?.login).toBe("Alice");
    expect(
      (await send(alice, "PATCH", projectPath("docs"), { name: "Documentation" })).status,
    ).toBe(200);
    // A member's agent makes no project, as its member may not (ADR-0045); an administrator's
    // does, as its administrator does (projects.int.test.ts).
    const notByToken = await send(bearer(secret), "POST", REST_ROUTES.projects, {
      key: "by-agent",
      name: "Made by an agent",
    });
    expect(notByToken.status).toBe(403);
    expect(await errorOf(notByToken)).toBe("auth.forbidden");
    expect((await h.project(alice, { key: "by-agent", name: "Made by an agent" })).role).toBe(
      "owner",
    );
    const made = (
      await readAs(restEventsSchema, alice, `${projectPath("by-agent")}/events?after=0`)
    ).items;
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ kind: "project.created", agent: null });
    const bobs = await sendAs(restTokenCreatedSchema, bob, "POST", REST_ROUTES.tokens, {
      name: "a member's agent",
    });
    const byMembersToken = await send(bearer(bobs.secret), "PATCH", projectPath("docs"), {
      name: "Mine",
    });
    expect(byMembersToken.status).toBe(403);
    expect(await errorOf(byMembersToken)).toBe("auth.forbidden");
    expect((await send(bob, "DELETE", `${REST_ROUTES.tokens}/${bobs.token.id}`)).status).toBe(204);
    const badAddress = await send(alice, "PATCH", projectPath("docs"), {
      skillsAddress: "nothing",
    });
    expect(badAddress.status).toBe(400);
    expect(await errorOf(badAddress)).toBe("project.invalid_address");
    // Said again, nothing changes and nothing is written.
    const before = await latestEventIn(alice, projectPath("docs"));
    expect(
      (await send(alice, "PATCH", projectPath("docs"), { name: "Documentation" })).status,
    ).toBe(200);
    expect(await latestEventIn(alice, projectPath("docs"))).toBe(before);
    // Back to private for the tests of its members.
    expect(
      (await send(alice, "PATCH", projectPath("docs"), { visibility: "private" })).status,
    ).toBe(200);
  });

  it("list their members, whom an owner adds, changes and removes, and tell the board", async () => {
    const docs = projectPath("docs");
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    const before = await latestEventIn(alice, docs);
    expect((await get(bob, docs)).status).toBe(404);
    expect(
      await sendAs(restMemberSchema, alice, "POST", `${docs}/members`, { personId: bobId }, 201),
    ).toMatchObject({
      person: { login: "bob" },
      role: "member",
    });
    expect((await readAs(restProjectSchema, bob, docs)).role).toBe("member");
    const listed = await readAs(restMembersSchema, bob, `${docs}/members`);
    expect(listed.items.map((member) => [member.person.login, member.role])).toEqual([
      ["Alice", "owner"],
      ["bob", "member"],
    ]);
    const again = await send(alice, "POST", `${docs}/members`, { personId: bobId, role: "owner" });
    expect(again.status).toBe(409);
    expect(await errorOf(again)).toBe("member.exists");
    const stranger = await send(alice, "POST", `${docs}/members`, {
      personId: "0199c4d8-0000-7000-8000-000000000099",
    });
    expect(stranger.status).toBe(400);
    expect(await errorOf(stranger)).toBe("member.invalid_person");
    // A member may not list others; an owner may make another an owner.
    const byMember = await send(bob, "POST", `${docs}/members`, { personId: bobId });
    expect(byMember.status).toBe(403);
    expect(
      (
        await sendAs(
          restMemberSchema,
          alice,
          "PATCH",
          `${docs}/members/${bobId}`,
          { role: "owner" },
          200,
        )
      ).role,
    ).toBe("owner");
    expect((await readAs(restProjectSchema, bob, docs)).role).toBe("owner");
    const removed = await send(bob, "DELETE", `${docs}/members/${bobId}`);
    expect(removed.status).toBe(204);
    expect((await get(bob, docs)).status).toBe(404);
    expect((await send(alice, "DELETE", `${docs}/members/${bobId}`)).status).toBe(404);
    expect((await send(alice, "DELETE", `${docs}/members/nobody`)).status).toBe(404);
    const since = await readAs(restEventsSchema, alice, `${docs}/events?after=${before}`);
    expect(since.items.map((event) => [event.kind, event.actor?.login, event.data])).toEqual([
      [
        "project.member_added",
        "Alice",
        { key: "docs", name: "Documentation", login: "bob", role: "member", memberId: bobId },
      ],
      [
        "project.member_changed",
        "Alice",
        { key: "docs", name: "Documentation", login: "bob", role: "owner", memberId: bobId },
      ],
      [
        "project.member_removed",
        "bob",
        { key: "docs", name: "Documentation", login: "bob", memberId: bobId },
      ],
    ]);
  });

  it("are every one an administrator's, as owner", async () => {
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
    });
    const on = apiOf(named);
    const carol = await named.signIn("carol");
    const all = await on.readAs(restProjectsSchema, carol, REST_ROUTES.projects);
    expect(all.items.map((project) => [project.key, project.role])).toEqual([
      ["docs", "owner"],
      ["by-agent", "owner"],
      ["web", "owner"],
    ]);
    const renamed = await on.send(carol, "PATCH", projectPath("docs"), {
      description: "Kept by the administrators too.",
    });
    expect(renamed.status).toBe(200);
  });
});

describe("people and the feeds", () => {
  it("list everyone who signed in, by login, each with their standing", async () => {
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    expect(people.items.map((person) => person.login)).toEqual(["Alice", "bob", "carol"]);
    expect(people.items[0]).toMatchObject({
      status: "active",
      source: "listed",
      deactivatedAt: null,
    });
  });

  it("page a project's feed from a number on, keep the workspace's own apart, and refuse a cursor that is not one", async () => {
    const page = await readAs(restEventsSchema, alice, `${IN}/events?after=0&limit=2`);
    expect(page.items).toHaveLength(2);
    expect(page.more).toBe(true);
    expect(page.items[0]?.kind).toBe("project.created");
    expect(page.items[0]?.data).toEqual({ key: "web", name: "The web app" });
    const rest = await readAs(restEventsSchema, alice, `${IN}/events?after=${page.items[1]?.id}`);
    expect(rest.more).toBe(false);
    expect(rest.items.every((event) => event.projectId === page.items[0]?.projectId)).toBe(true);
    // Who joined, and who was made what, is the workspace's own: on no project's feed.
    const own = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`);
    // Carol's listing was given the role by the operator's grant before she signed in (ADR-0244).
    expect(own.items.map((event) => event.kind)).toEqual([
      "person.joined",
      "person.joined",
      "person.role_changed",
      "person.joined",
    ]);
    expect(own.items.every((event) => event.projectId === null)).toBe(true);
    expect((await get(alice, `${IN}/events?after=-1`)).status).toBe(400);
    expect((await get(alice, `${IN}/events?limit=1000`)).status).toBe(400);
    expect((await get(alice, `${IN}/events?task=7`)).status).toBe(400);
  });
});

describe("the quotas", () => {
  it("bound what a workspace, a project, a task and a person hold at once, and say so", async () => {
    // An administrator, so that the workspace's own bound is met by making projects.
    const counting = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
    });
    const onCounting = apiOf(counting);
    const admin = await counting.signIn("carol");
    const seen = (await onCounting.readAs(restProjectsSchema, admin, REST_ROUTES.projects)).items
      .length;
    const bounded = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
      quotas: {
        projectsPerWorkspace: seen + 1,
        tasksPerProject: 2,
        goalsPerProject: 1,
        decisionsPerProject: 1,
        documentsPerProject: 1,
        runsPerTask: 1,
        streamsPerPerson: 1,
        streams: 2,
      },
    });
    const onBounded = apiOf(bounded);
    try {
      // Projects, per workspace.
      const made = await onBounded.send(admin, "POST", REST_ROUTES.projects, {
        key: "bounded",
        name: "Bounded",
        visibility: "workspace",
      });
      expect(made.status).toBe(201);
      const oneMore = await onBounded.send(admin, "POST", REST_ROUTES.projects, {
        key: "bounded-2",
        name: "x",
      });
      expect(oneMore.status).toBe(409);
      expect(await errorOf(oneMore)).toBe("project.too_many");
      const at = projectPath("bounded");
      // Tasks, per project, those put away counted.
      const first = await onBounded.sendAs(restTaskSchema, admin, "POST", `${at}/tasks`, {
        title: "One",
      });
      expect((await onBounded.send(admin, "POST", `${at}/tasks`, { title: "Two" })).status).toBe(
        201,
      );
      const third = await onBounded.send(admin, "POST", `${at}/tasks`, { title: "Three" });
      expect(third.status).toBe(409);
      expect(await errorOf(third)).toBe("task.too_many");
      // Goals and decisions, per project.
      expect((await onBounded.send(admin, "POST", `${at}/goals`, { title: "Ship" })).status).toBe(
        201,
      );
      const goal = await onBounded.send(admin, "POST", `${at}/goals`, { title: "Ship again" });
      expect(goal.status).toBe(409);
      expect(await errorOf(goal)).toBe("goal.too_many");
      const ask = { question: "Which?", options: [{ label: "a" }, { label: "b" }] };
      expect((await onBounded.send(admin, "POST", `${at}/decisions`, ask)).status).toBe(201);
      const decision = await onBounded.send(admin, "POST", `${at}/decisions`, ask);
      expect(decision.status).toBe(409);
      expect(await errorOf(decision)).toBe("decision.too_many");
      // Pages, per project: a new version of a page is not a new page.
      const page = { title: "Guide", body: "First." };
      expect((await onBounded.send(admin, "PUT", `${at}/docs/guide`, page)).status).toBe(201);
      expect(
        (
          await onBounded.send(admin, "PUT", `${at}/docs/guide`, {
            title: "Guide",
            body: "Second.",
          })
        ).status,
      ).toBe(200);
      const another = await onBounded.send(admin, "PUT", `${at}/docs/other`, page);
      expect(another.status).toBe(409);
      expect(await errorOf(another)).toBe("document.too_many");
      // Runs, per task.
      expect((await onBounded.send(admin, "POST", `${at}/runs`, { taskId: first.id })).status).toBe(
        201,
      );
      const run = await onBounded.send(admin, "POST", `${at}/runs`, { taskId: first.id });
      expect(run.status).toBe(409);
      expect(await errorOf(run)).toBe("run.too_many");
      // Streams: per person, and per process for everyone.
      const stream = (cookie: string) =>
        onBounded.get({ cookie, accept: "text/event-stream" }, REST_ROUTES.changes);
      const admins = await stream(admin);
      expect(admins.status).toBe(200);
      const adminsSecond = await stream(admin);
      expect(adminsSecond.status).toBe(429);
      expect(adminsSecond.headers.get("retry-after")).toBe("30");
      expect(await errorOf(adminsSecond)).toBe("feed.too_many");
      const alices = await stream(alice);
      expect(alices.status).toBe(200);
      const bobs = await stream(bob);
      expect(bobs.status).toBe(429);
      expect(await errorOf(bobs)).toBe("feed.too_many");
      expect(bounded.feed.streams).toBe(2);
      await admins.body?.cancel();
      await alices.body?.cancel();
    } finally {
      await bounded.close();
    }
    expect(bounded.feed.streams).toBe(0);
  });

  it("bound the bytes of a project's files together where the deployment says, before any byte is kept", async () => {
    const bounded = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
      quotas: { fileBytesPerProject: 12 },
    });
    const on = apiOf(bounded);
    try {
      const admin = await bounded.signIn("carol");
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
      const { at, task, run } = await project("bounded-bytes");
      // A run hands in eight bytes; eight more would be sixteen.
      expect((await file(`${at}/runs/${run.id}/files`, 8)).status).toBe(201);
      const over = await file(`${at}/runs/${run.id}/files`, 8);
      expect(over.status).toBe(409);
      expect(await errorOf(over)).toBe("project.too_many_bytes");
      // A comment's files count the same: four fill the bound, one more is over it.
      expect((await file(`${at}/tasks/${task.id}/comments`, 4, "Here.")).status).toBe(201);
      const commentOver = await file(`${at}/tasks/${task.id}/comments`, 1, "And here.");
      expect(commentOver.status).toBe(409);
      expect(await errorOf(commentOver)).toBe("project.too_many_bytes");
      // A page's file too, and nothing of it is kept.
      expect(
        (await on.send(admin, "PUT", `${at}/docs/notes`, { title: "Notes", body: "Some." })).status,
      ).toBe(201);
      const attached = await file(`${at}/docs/notes/files`, 1);
      expect(attached.status).toBe(409);
      expect(await errorOf(attached)).toBe("project.too_many_bytes");
      const page = await on.readAs(restDocumentSchema, admin, `${at}/docs/notes`);
      expect(page.files).toHaveLength(0);
      // The bound is each project's own.
      const other = await project("bounded-bytes-2");
      expect((await file(`${other.at}/runs/${other.run.id}/files`, 8)).status).toBe(201);
    } finally {
      await bounded.close();
    }
  });
});

describe("the feed read from the end", () => {
  it("answers the newest events, oldest first, and says whether there are earlier ones", async () => {
    const all: { id: number }[] = [];
    for (let after = 0; ; ) {
      const page = await readAs(restEventsSchema, alice, `${IN}/events?after=${after}&limit=100`);
      all.push(...page.items);
      after = page.items.at(-1)?.id ?? after;
      if (!page.more) {
        break;
      }
    }
    expect(all.length).toBeGreaterThan(2);
    const newest = await readAs(restEventsSchema, alice, `${IN}/events?latest=true&limit=2`);
    expect(newest.items.map((event) => event.id)).toEqual(all.slice(-2).map((event) => event.id));
    expect(newest.more).toBe(true);
    // The project's feed read whole is counted by nobody: no page grows it by a press (ADR-0275).
    expect(newest.total).toBeUndefined();
    const page = await readAs(restEventsSchema, alice, `${IN}/events?latest=true&after=5`);
    expect(page.items.map((event) => event.id)).toEqual(all.slice(-100).map((event) => event.id));
    expect(page.more).toBe(all.length > 100);
    expect((await get(alice, `${IN}/events?latest=maybe`)).status).toBe(400);
    // Read back a page at a time: the newest of those before the first one read, and then none.
    const first = newest.items[0]?.id ?? 0;
    const before = await readAs(
      restEventsSchema,
      alice,
      `${IN}/events?latest=true&limit=2&before=${first}`,
    );
    expect(before.items.map((event) => event.id)).toEqual(
      all.slice(-4, -2).map((event) => event.id),
    );
    expect(before.more).toBe(all.length > 4);
    const start = all[0]?.id ?? 1;
    const none = await readAs(restEventsSchema, alice, `${IN}/events?latest=true&before=${start}`);
    expect(none).toEqual({ items: [], more: false });
    expect((await get(alice, `${IN}/events?latest=true&before=0`)).status).toBe(400);
  });
});

describe("the archive of the board (ADR-0029)", () => {
  const eventsSince = async (after: number) =>
    (await readAs(restEventsSchema, alice, `${IN}/events?after=${after}`)).items;

  it("puts a task away and brings it back: out of the listings, open by its number, whatever its state", async () => {
    // An open task is put away too (ADR-0030): it keeps its state, and is out of the board as well.
    const open = await createTask(alice, { title: "Still open" });
    const stillOpen = await sendAs(restTaskSchema, bob, "POST", `${IN}/tasks/${open.id}/archive`);
    expect(stillOpen.state).toBe(open.state);
    expect(stillOpen.archivedAt).not.toBeNull();
    const done = await createTask(alice, { title: "Over", state: "done" });
    const dropped = await createTask(alice, { title: "Let go", state: "dropped" });
    const before = await latestEventIn(alice);
    // Bob works in the project, and that is enough to put a task away.
    const archived = await sendAs(restTaskSchema, bob, "POST", `${IN}/tasks/${done.id}/archive`);
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.state).toBe("done");
    expect(archived.doneAt).toBe(done.doneAt);
    // Again is nothing: no change, no event.
    expect(await sendAs(restTaskSchema, bob, "POST", `${IN}/tasks/${done.id}/archive`)).toEqual(
      archived,
    );
    const events = await eventsSince(before);
    expect(events.map((event) => event.kind)).toEqual(["task.archived"]);
    expect(events[0]).toMatchObject({
      taskId: done.id,
      data: { number: done.number, title: "Over" },
    });
    expect(events[0]?.actor?.login).toBe("bob");
    // Out of the board and of every listing of it, in the archive alone, and open by id and by number.
    const board = await readAs(restTasksSchema, alice, `${IN}/tasks`);
    expect(board.items.some((task) => task.id === done.id)).toBe(false);
    expect(board.items.some((task) => task.id === open.id)).toBe(false);
    expect(board.items.some((task) => task.id === dropped.id)).toBe(true);
    for (const query of ["archived=false", "state=done", "open=false"]) {
      const listed = await readAs(restTasksSchema, alice, `${IN}/tasks?${query}`);
      expect(
        listed.items.some((task) => task.id === done.id),
        query,
      ).toBe(false);
    }
    const archive = await readAs(restTasksSchema, alice, `${IN}/tasks?archived=true`);
    expect(archive.items.map((task) => task.id)).toContain(done.id);
    expect(archive.items.every((task) => task.archivedAt !== null)).toBe(true);
    expect(archive.items.some((task) => task.id === dropped.id)).toBe(false);
    expect(await readAs(restTaskSchema, bob, `${IN}/tasks/${done.id}`)).toEqual(archived);
    expect(await readAs(restTaskSchema, bob, `${IN}/tasks/${done.number}`)).toEqual(archived);
    // Not a task of the project, or not an id at all.
    for (const ref of ["0199c4d8-0000-7000-8000-00000000dead", "not-an-id", String(done.number)]) {
      const missing = await send(alice, "POST", `${IN}/tasks/${ref}/archive`);
      expect(missing.status, ref).toBe(404);
      expect(await errorOf(missing)).toBe("task.not_found");
    }
    // Back again, and once more is nothing.
    const back = await sendAs(restTaskSchema, alice, "POST", `${IN}/tasks/${done.id}/restore`);
    expect(back.archivedAt).toBeNull();
    expect(back.state).toBe("done");
    expect(await sendAs(restTaskSchema, alice, "POST", `${IN}/tasks/${done.id}/restore`)).toEqual(
      back,
    );
    expect((await eventsSince(before)).map((event) => event.kind)).toEqual([
      "task.archived",
      "task.restored",
    ]);
    const again = await readAs(restTasksSchema, alice, `${IN}/tasks`);
    expect(again.items.some((task) => task.id === done.id)).toBe(true);
  });

  it("puts every done or dropped task of a goal away at once, for an owner, the goal counting them still", async () => {
    const goal = await sendAs(
      restGoalSchema,
      alice,
      "POST",
      `${IN}/goals`,
      { title: "Wrap up", state: "active" },
      201,
    );
    const finished = await createTask(bob, { title: "Finished", goalId: goal.id, state: "done" });
    const letGo = await createTask(bob, { title: "Let go", goalId: goal.id, state: "dropped" });
    const pending = await createTask(bob, { title: "Pending", goalId: goal.id, state: "ready" });
    const elsewhere = await createTask(bob, { title: "Elsewhere", state: "done" });
    const byMember = await send(bob, "POST", `${IN}/tasks/archive`, { goalId: goal.id });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const malformed = await send(alice, "POST", `${IN}/tasks/archive`, { goalId: "nope" });
    expect(malformed.status).toBe(400);
    expect(await errorOf(malformed)).toBe("request.invalid");
    const before = await latestEventIn(alice);
    const response = await send(alice, "POST", `${IN}/tasks/archive`, { goalId: goal.id });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ archived: 2 });
    const events = await eventsSince(before);
    expect(events.map((event) => event.kind)).toEqual(["task.archived", "task.archived"]);
    expect(new Set(events.map((event) => event.taskId))).toEqual(new Set([finished.id, letGo.id]));
    const ofGoal = await readAs(restTasksSchema, alice, `${IN}/tasks?goal=${goal.id}`);
    expect(ofGoal.items.map((task) => task.id)).toEqual([pending.id]);
    const board = await readAs(restTasksSchema, alice, `${IN}/tasks`);
    expect(board.items.some((task) => task.id === elsewhere.id)).toBe(true);
    // The goal's progress is read from its tasks, put away or not.
    const counted = await readAs(restGoalSchema, alice, `${IN}/goals/${goal.id}`);
    expect(counted.taskCounts).toMatchObject({ done: 1, dropped: 1, ready: 1 });
    // Nothing is left to put away; a goal of nobody's is nothing to put away either.
    expect(
      await (await send(alice, "POST", `${IN}/tasks/archive`, { goalId: goal.id })).json(),
    ).toEqual({ archived: 0 });
    expect(
      await (
        await send(alice, "POST", `${IN}/tasks/archive`, {
          goalId: "0199c4d8-0000-7000-8000-00000000dead",
        })
      ).json(),
    ).toEqual({ archived: 0 });
  });

  it("is kept by the console itself: what was done or dropped and not touched for the period goes, with no actor", async () => {
    const DAY_MS = 86_400_000;
    const stale = await createTask(alice, { title: "Long done", state: "done" });
    const fresh = await createTask(alice, { title: "Just done", state: "done" });
    const open = await createTask(alice, { title: "Open for long" });
    const now = new Date();
    const longAgo = new Date(now.getTime() - 40 * DAY_MS);
    const handle = drizzleOf(h.database);
    await handle.update(tasks).set({ updatedAt: longAgo }).where(eq(tasks.id, stale.id));
    await handle.update(tasks).set({ updatedAt: longAgo }).where(eq(tasks.id, open.id));
    const before = await latestEventIn(alice);
    const archivist = new Archivist({
      database: h.database,
      clock: { now: () => now },
      logger: pino({ level: "silent" }),
      afterDays: 30,
    });
    await archivist.sweep();
    await archivist.close();
    const putAway = await readAs(restTaskSchema, alice, `${IN}/tasks/${stale.id}`);
    expect(putAway.archivedAt).toBe(now.toISOString());
    expect((await readAs(restTaskSchema, alice, `${IN}/tasks/${fresh.id}`)).archivedAt).toBeNull();
    expect((await readAs(restTaskSchema, alice, `${IN}/tasks/${open.id}`)).archivedAt).toBeNull();
    const events = await eventsSince(before);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "task.archived",
      taskId: stale.id,
      actor: null,
      agent: null,
      data: { number: stale.number, title: "Long done" },
    });
    // A second pass finds nothing; a task brought back is touched, and stays.
    const cutoff = new Date(now.getTime() - 30 * DAY_MS);
    expect(await archiveStaleTasks(h.database, { before: cutoff, now })).toBe(0);
    await send(alice, "POST", `${IN}/tasks/${stale.id}/restore`);
    expect(await archiveStaleTasks(h.database, { before: cutoff, now })).toBe(0);
  });
});
