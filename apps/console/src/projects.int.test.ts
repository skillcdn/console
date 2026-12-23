import {
  GLANCE_ROWS,
  projectPath,
  REST_ROUTES,
  restEventsSchema,
  restMeSchema,
  restProjectGlanceSchema,
  restProjectSchema,
  restProjectsSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { type As, apiOf, bearer, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// Making a project (ADR-0045): an administrator's, on the console's own pages or through their
// agent, and never a member's. On a database of its own, so that the administrator here is a
// member nowhere else.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider()],
  admins: ["carol"],
});
const { get, send, readAs, tokenOf } = apiOf(h);

let admin: string;
let member: string;

beforeAll(async () => {
  admin = await h.signIn("carol");
  member = await h.signIn("alice");
});

const post = (as: As, body: unknown) => send(as, "POST", REST_ROUTES.projects, body);

describe("making a project (ADR-0045)", () => {
  it("is an administrator's, who owns it, on the console's own pages or through their agent, and never a member's", async () => {
    const byMember = await post(member, { key: "docs", name: "The docs" });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const membersAgent = await tokenOf(member, "a member's agent");
    const byMembersAgent = await post(bearer(membersAgent), { key: "docs", name: "The docs" });
    expect(byMembersAgent.status).toBe(403);
    expect(await errorOf(byMembersAgent)).toBe("auth.forbidden");

    const made = await post(admin, {
      key: "docs",
      name: "  The docs  ",
      description: "What we write.",
      skillsAddress: "/gh/Acme/Writing@main",
      color: "teal",
      symbol: "Dx",
    });
    expect(made.status).toBe(201);
    expect(restProjectSchema.parse(await made.json())).toMatchObject({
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

    // Through their agent, as its administrator (ADR-0021), named on what it did.
    const adminsAgent = await tokenOf(admin, "an administrator's agent");
    const byAgent = await post(bearer(adminsAgent), {
      key: "by-agent",
      name: "Made by an agent",
      visibility: "workspace",
    });
    expect(byAgent.status).toBe(201);
    expect(restProjectSchema.parse(await byAgent.json())).toMatchObject({
      key: "by-agent",
      role: "owner",
    });
    const events = (
      await readAs(restEventsSchema, admin, `${projectPath("by-agent")}/events?after=0`)
    ).items;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "project.created",
      agent: "an administrator's agent",
      data: { key: "by-agent", name: "Made by an agent" },
    });
    expect(events[0]?.actor?.login).toBe("carol");

    // The member sees the open one as a member and nothing of the private one.
    const theirs = await readAs(restProjectsSchema, member, REST_ROUTES.projects);
    expect(theirs.items.map((project) => [project.key, project.role])).toEqual([
      ["by-agent", "member"],
    ]);
  });

  it("refuses a key taken, one that is not a key, and an address that is not one, and tells a member nothing of the keys", async () => {
    const taken = await post(admin, { key: "docs", name: "Again" });
    expect(taken.status).toBe(409);
    expect(await errorOf(taken)).toBe("project.key_taken");
    for (const body of [
      { key: "Web", name: "x" },
      { key: "the web", name: "x" },
      { key: "web-", name: "x" },
      { key: "", name: "x" },
      { key: "ok" },
      { key: "ok", name: "x", visibility: "public" },
      { key: "ok", name: "x", color: "red" },
      { key: "ok", name: "x", symbol: "a b" },
      { key: "ok", name: "x", symbol: "123456789" },
    ]) {
      const response = await post(admin, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await errorOf(response)).toBe("request.invalid");
    }
    const address = await post(admin, {
      key: "ok",
      name: "x",
      skillsAddress: "github.com/acme/skills",
    });
    expect(address.status).toBe(400);
    expect(await errorOf(address)).toBe("project.invalid_address");
    // A key in use is not told to a member, whom the refusal reaches first.
    const askedByMember = await post(member, { key: "docs", name: "Again" });
    expect(askedByMember.status).toBe(403);
    expect(await errorOf(askedByMember)).toBe("auth.forbidden");
  });
});

describe("a project's mark with an icon of the pack (ADR-0142)", () => {
  const patch = (key: string, body: unknown) => send(admin, "PATCH", projectPath(key), body);

  it("is made with one by its name, changed to another and left without, each told to the board", async () => {
    const made = await post(admin, { key: "iconed", name: "Iconed", glyph: "calendar" });
    expect(made.status).toBe(201);
    expect(restProjectSchema.parse(await made.json())).toMatchObject({
      key: "iconed",
      glyph: "calendar",
      symbol: null,
    });

    const changed = await patch("iconed", { glyph: "flag" });
    expect(changed.status).toBe(200);
    expect(restProjectSchema.parse(await changed.json()).glyph).toBe("flag");
    // Left out, the icon stays; `null` takes it away, and the mark is its symbol again.
    const renamed = await patch("iconed", { name: "With an icon" });
    expect(restProjectSchema.parse(await renamed.json())).toMatchObject({
      name: "With an icon",
      glyph: "flag",
    });
    const cleared = await patch("iconed", { glyph: null });
    expect(restProjectSchema.parse(await cleared.json()).glyph).toBeNull();

    const events = (
      await readAs(restEventsSchema, admin, `${projectPath("iconed")}/events?after=0`)
    ).items;
    expect(events.map((event) => [event.kind, event.data.fields])).toEqual([
      ["project.created", undefined],
      ["project.updated", ["glyph"]],
      ["project.updated", ["name"]],
      ["project.updated", ["glyph"]],
    ]);

    // A project made without one says none, as every project of before does.
    const listed = await readAs(restProjectsSchema, admin, REST_ROUTES.projects);
    expect(listed.items.find((project) => project.key === "docs")?.glyph).toBeNull();
  });

  it("takes a name of the pack and nothing else, on making and on changing", async () => {
    for (const glyph of ["no-such-icon", "Calendar", "constructor", "__proto__", "", 7, ["flag"]]) {
      const making = await post(admin, { key: "ok", name: "x", glyph });
      expect(making.status, JSON.stringify(glyph)).toBe(400);
      expect(await errorOf(making)).toBe("request.invalid");
      const changing = await patch("iconed", { glyph });
      expect(changing.status, JSON.stringify(glyph)).toBe(400);
      expect(await errorOf(changing)).toBe("request.invalid");
    }
    const kept = await readAs(restProjectSchema, admin, projectPath("iconed"));
    expect(kept.glyph).toBeNull();
  });
});

describe("a project at a glance (ADR-0107)", () => {
  const at = (key: string, path = "") => `${projectPath(key)}${path}`;
  const make = async (key: string, path: string, body: unknown): Promise<string> => {
    const answer = await send(admin, "POST", at(key, path), body);
    expect(answer.status).toBe(201);
    return ((await answer.json()) as { readonly id: string }).id;
  };
  const glanceOf = async (key: string, headers: Record<string, string>) => {
    const answer = await get(headers, at(key, "/glance"));
    expect(answer.status).toBe(200);
    const raw: unknown = await answer.json();
    return { raw, glance: restProjectGlanceSchema.parse(raw) };
  };

  it("is one answer: the board counted by state, and its rows ordered and cut by the console with how many there are", async () => {
    expect((await post(admin, { key: "glanced", name: "Glanced" })).status).toBe(201);
    const me = await readAs(restMeSchema, admin, REST_ROUTES.me);
    const carol = me.person?.id ?? "";
    // The first written is due the soonest: a listing newest first, cut, would never reach it.
    const soonest = await make("glanced", "/tasks", {
      title: "Due the soonest",
      body: "A body a glance never carries.",
      state: "in_progress",
      dueOn: "2030-01-02",
      workerIds: [carol],
    });
    // More in progress than a glance carries rows of, on later days and on none.
    for (let n = 0; n < GLANCE_ROWS; n++) {
      await make("glanced", "/tasks", {
        title: `In progress ${n}`,
        state: "in_progress",
        dueOn: n % 2 === 0 ? `2030-02-${String(n + 1).padStart(2, "0")}` : null,
      });
    }
    await make("glanced", "/tasks", { title: "Read me", state: "in_review", dueOn: "2030-03-01" });
    await make("glanced", "/tasks", {
      title: "Read me first",
      state: "in_review",
      dueOn: "2030-01-15",
    });
    await make("glanced", "/tasks", { title: "An idea", state: "idea" });
    const putAway = await make("glanced", "/tasks", { title: "Done and put away", state: "done" });
    await make("glanced", "/tasks", { title: "Done", state: "done" });
    const archived = await send(admin, "POST", at("glanced", `/tasks/${putAway}/archive`));
    expect(archived.ok).toBe(true);
    // A goal reached is not ahead; of those that are, the active one comes first.
    await make("glanced", "/goals", { title: "Planned", state: "planned", dueOn: "2030-01-01" });
    const active = await make("glanced", "/goals", { title: "Active", state: "active" });
    await make("glanced", "/goals", { title: "Reached", state: "done" });
    await make("glanced", "/tasks", { title: "Towards it", state: "done", goalId: active });
    await make("glanced", "/decisions", {
      question: "Which day?",
      options: [{ label: "Monday" }, { label: "Friday" }],
      taskId: soonest,
    });

    const { raw, glance } = await glanceOf("glanced", { cookie: admin });
    expect(glance.taskCounts).toEqual({
      idea: 1,
      ready: 0,
      in_progress: GLANCE_ROWS + 1,
      in_review: 2,
      done: 2,
      dropped: 0,
    });
    expect(glance.openDecisions).toBe(1);
    // Cut to the rows a glance carries, with the true total beside them.
    expect(glance.inProgress.total).toBe(GLANCE_ROWS + 1);
    expect(glance.inProgress.items).toHaveLength(GLANCE_ROWS);
    // The soonest due first, whenever it was written, with who is at work on it.
    expect(glance.inProgress.items[0]?.title).toBe("Due the soonest");
    expect(glance.inProgress.items[0]?.workers.map((worker) => worker.id)).toEqual([carol]);
    // The days in order, and those due on no day after every one that is.
    const days = glance.inProgress.items.map((task) => task.dueOn);
    const dated = days.filter((day): day is string => day !== null);
    expect(dated).toEqual([...dated].sort());
    expect(days.slice(dated.length).every((day) => day === null)).toBe(true);
    expect(dated.length).toBeGreaterThan(1);
    expect(days.length - dated.length).toBeGreaterThan(1);
    expect(glance.inReview).toMatchObject({ total: 2 });
    expect(glance.inReview.items.map((task) => task.title)).toEqual(["Read me first", "Read me"]);
    expect(glance.goals.total).toBe(2);
    expect(glance.goals.items.map((goal) => goal.title)).toEqual(["Active", "Planned"]);
    expect(glance.goals.items[0]?.taskCounts.done).toBe(1);
    // What a tile does not draw is not sent: no body of a task or of a goal.
    expect(JSON.stringify(raw)).not.toContain("A body a glance never carries.");
    expect(JSON.stringify(raw)).not.toContain('"body"');

    // The project itself carries no counts: they are the glance's.
    const one: unknown = await (await get(admin, at("glanced"))).json();
    expect(one).not.toHaveProperty("taskCounts");
    expect(restProjectSchema.parse(one).openDecisions).toBe(1);
  });

  it("is read by whoever may see the project and by nobody else, one that is not theirs the same as one that is not there", async () => {
    expect((await post(admin, { key: "closed", name: "Closed" })).status).toBe(201);
    // Nobody signed in.
    expect((await h.request(at("closed", "/glance"))).status).toBe(401);
    // A member of the workspace who is not listed in a private project: it is not there, in
    // the words of a project that never was.
    const hidden = await get(member, at("closed", "/glance"));
    const never = await get(member, at("no-such-project", "/glance"));
    expect(hidden.status).toBe(404);
    expect(never.status).toBe(404);
    expect(await hidden.json()).toEqual(await never.json());
    // An agent reads what its person may: the administrator's the project, the member's not.
    const adminsAgent = await tokenOf(admin, "glance-admin");
    const membersAgent = await tokenOf(member, "glance-member");
    const { glance } = await glanceOf("closed", bearer(adminsAgent));
    expect(glance.inProgress).toEqual({ items: [], total: 0 });
    expect(glance.goals).toEqual({ items: [], total: 0 });
    const refused = await get(bearer(membersAgent), at("closed", "/glance"));
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual(
      await (await get(bearer(membersAgent), at("no-such-project", "/glance"))).json(),
    );
    // Listed in it, the member reads it.
    const alice = (await readAs(restMeSchema, member, REST_ROUTES.me)).person?.id;
    const listed = await send(admin, "POST", at("closed", "/members"), {
      personId: alice,
      role: "member",
    });
    expect(listed.ok).toBe(true);
    expect((await glanceOf("closed", { cookie: member })).glance.openDecisions).toBe(0);
    // A key that is no key reaches nothing.
    expect((await get(admin, `${REST_ROUTES.projects}/NOT%20A%20KEY/glance`)).status).toBe(404);
  });
});
