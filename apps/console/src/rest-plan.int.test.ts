import {
  MAX_WORKERS,
  OPEN_TASK_STATES,
  personWorkPath,
  projectPath,
  REST_ROUTES,
  restDecisionSchema,
  restEventsSchema,
  restGoalSchema,
  restGoalsSchema,
  restMeSchema,
  restMyDecisionsSchema,
  restPeopleSchema,
  restPersonWorkBriefSchema,
  restPersonWorkSchema,
  restRunSchema,
  restTaskSchema,
  restTasksSchema,
  restWorkBriefSchema,
  restWorkSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf, boardOf, errorOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, SIGN_IN_URL } from "./testing/harness.js";

// The schedule, the roadmap and a person's plate, over the REST API, every answer parsed with the
// package's schemas. Needs PostgreSQL.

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
  // And one of Alice's alone.
  await h.project(alice, { key: "docs", name: "The docs", visibility: "private" });
});

describe("the schedule and the roadmap", () => {
  const personId = async (login: string) =>
    (await readAs(restPeopleSchema, alice, REST_ROUTES.people)).items.find(
      (person) => person.login === login,
    )?.id ?? "";

  it("keep a task's plan in days and its moments on the board, and narrow the board by them", async () => {
    const planned = await createTask(alice, {
      title: "Plan the launch",
      startsOn: "2026-10-20",
      dueOn: "2026-10-24",
      category: "engineering",
    });
    expect(planned).toMatchObject({
      startsOn: "2026-10-20",
      dueOn: "2026-10-24",
      startedAt: null,
      doneAt: null,
      archivedAt: null,
      goalId: null,
      category: { key: "engineering", name: "Engineering", color: "blue" },
    });
    const bobId = await personId("bob");
    const started = await sendAs(restTaskSchema, bob, "PATCH", `${IN}/tasks/${planned.id}`, {
      state: "in_progress",
      workerIds: [bobId],
    });
    expect(started.startedAt).not.toBeNull();
    expect(started.doneAt).toBeNull();
    const done = await sendAs(restTaskSchema, bob, "PATCH", `${IN}/tasks/${planned.id}`, {
      state: "done",
    });
    expect(done.doneAt).not.toBeNull();
    expect(done.startedAt).toBe(started.startedAt);

    const ids = async (query: string) =>
      (await readAs(restTasksSchema, bob, `${IN}/tasks?${query}`)).items.map((task) => task.id);
    expect(await ids("category=engineering")).toContain(planned.id);
    expect(await ids("category=design")).not.toContain(planned.id);
    expect(await ids("dueBy=2026-10-24")).toContain(planned.id);
    expect(await ids("dueBy=2026-10-23")).not.toContain(planned.id);
    expect(await ids("open=false")).toContain(planned.id);
    expect(await ids("open=true")).not.toContain(planned.id);
    expect(await ids(`worker=${bobId}`)).toContain(planned.id);
    const nobodys = await createTask(alice, { title: "Handed to nobody yet" });
    expect(await ids("unassigned=true")).toContain(nobodys.id);
    expect(await ids("unassigned=true")).not.toContain(planned.id);
    expect(await ids(`unassigned=true&worker=${bobId}`)).toEqual([]);

    for (const [body, code] of [
      [{ title: "x", startsOn: "2026-10-24", dueOn: "2026-10-20" }, "task.invalid_dates"],
      [{ title: "x", dueOn: "next week" }, "request.invalid"],
      [{ title: "x", dueOn: "2026-10-24T10:00:00Z" }, "request.invalid"],
      [{ title: "x", category: "nothing" }, "task.invalid_category"],
      [{ title: "x", category: "Not A Key" }, "request.invalid"],
      [{ title: "x", goalId: "0199c4d8-0000-7000-8000-000000000099" }, "task.invalid_goal"],
    ] as const) {
      const response = await send(alice, "POST", `${IN}/tasks`, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await errorOf(response)).toBe(code);
    }
    for (const query of ["dueBy=soon", "goal=7", "worker=bob", "category=Not%20A%20Key", "q="]) {
      const response = await get(alice, `${IN}/tasks?${query}`);
      expect(response.status, query).toBe(400);
      expect(await errorOf(response)).toBe("request.invalid");
    }
  });

  it("put several people at work on a task, and find a task by the words of its title or its number (ADR-0037)", async () => {
    const aliceId = await personId("Alice");
    const bobId = await personId("bob");
    const crewed = await createTask(alice, {
      title: "Crew the launch tower",
      workerIds: [bobId, aliceId, bobId],
    });
    // Each person once, however often named.
    expect(crewed.workers.map((worker) => worker.id).sort()).toEqual([aliceId, bobId].sort());
    const ids = async (query: string) =>
      (await readAs(restTasksSchema, bob, `${IN}/tasks?${query}`)).items.map((task) => task.id);
    expect(await ids(`worker=${aliceId}`)).toContain(crewed.id);
    expect(await ids(`worker=${bobId}`)).toContain(crewed.id);
    expect(await ids("unassigned=true")).not.toContain(crewed.id);
    // The words of the title, whatever their case and order; a number, with or without its sign;
    // a character `like` would read as a pattern is a character.
    expect(await ids("q=TOWER%20crew")).toContain(crewed.id);
    expect(await ids("q=tower%20moon")).not.toContain(crewed.id);
    expect(await ids(`q=${crewed.number}`)).toContain(crewed.id);
    expect(await ids(`q=%23${crewed.number}`)).toEqual([crewed.id]);
    expect(await ids("q=%25")).not.toContain(crewed.id);
    // The patch names the workers whole: the same people in another order change nothing, and
    // those left out go.
    const latest = await latestEventIn(alice);
    const same = await sendAs(restTaskSchema, alice, "PATCH", `${IN}/tasks/${crewed.id}`, {
      workerIds: [aliceId, bobId].reverse(),
    });
    expect(same.workers).toHaveLength(2);
    expect(await latestEventIn(alice)).toBe(latest);
    const fewer = await sendAs(restTaskSchema, alice, "PATCH", `${IN}/tasks/${crewed.id}`, {
      workerIds: [bobId],
    });
    expect(fewer.workers.map((worker) => worker.id)).toEqual([bobId]);
    const since = await readAs(restEventsSchema, alice, `${IN}/events?after=${latest}`);
    expect(since.items.map((event) => event.data)).toEqual([
      {
        number: crewed.number,
        title: crewed.title,
        fields: ["workers"],
        // Whom the change took off it (ADR-0257).
        changes: { workers: { added: [], removed: [aliceId] } },
      },
    ]);
    expect(await ids(`worker=${aliceId}`)).not.toContain(crewed.id);
    // Nobody at all; and more than a task takes.
    const nobody = await sendAs(restTaskSchema, alice, "PATCH", `${IN}/tasks/${crewed.id}`, {
      workerIds: [],
    });
    expect(nobody.workers).toEqual([]);
    expect(await ids("unassigned=true")).toContain(crewed.id);
    const tooMany = await send(alice, "POST", `${IN}/tasks`, {
      title: "x",
      workerIds: Array(MAX_WORKERS + 1).fill(aliceId),
    });
    expect(tooMany.status).toBe(400);
    expect(await errorOf(tooMany)).toBe("request.invalid");
  });

  it("set goals by an owner, count their tasks live, and refuse a member", async () => {
    const goal = await sendAs(
      restGoalSchema,
      alice,
      "POST",
      `${IN}/goals`,
      {
        title: "Ship v1",
        body: "What it means.",
        state: "active",
        dueOn: "2026-11-15",
      },
      201,
    );
    expect(goal).toMatchObject({
      title: "Ship v1",
      state: "active",
      dueOn: "2026-11-15",
      taskCounts: { done: 0, in_progress: 0 },
    });
    expect(goal.createdBy.login).toBe("Alice");
    // Bob works in the project and may not set its roadmap.
    const byMember = await send(bob, "POST", `${IN}/goals`, { title: "Bob's" });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const part = await createTask(bob, { title: "Part of it", goalId: goal.id, state: "done" });
    expect(part.goalId).toBe(goal.id);
    const listed = await readAs(restGoalsSchema, bob, `${IN}/goals`);
    expect(listed.items.find((item) => item.id === goal.id)?.taskCounts.done).toBe(1);
    expect((await readAs(restGoalSchema, bob, `${IN}/goals/${goal.id}`)).taskCounts.done).toBe(1);
    const latest = await latestEventIn(alice);
    expect(
      (
        await sendAs(
          restGoalSchema,
          alice,
          "PATCH",
          `${IN}/goals/${goal.id}`,
          { state: "done" },
          200,
        )
      ).state,
    ).toBe("done");
    expect((await send(bob, "PATCH", `${IN}/goals/${goal.id}`, { state: "active" })).status).toBe(
      403,
    );
    const since = await readAs(restEventsSchema, alice, `${IN}/events?after=${latest}`);
    expect(since.items.map((event) => [event.kind, event.goalId, event.data])).toEqual([
      ["goal.updated", goal.id, { title: "Ship v1", fields: ["state"] }],
    ]);
    const history = await readAs(restEventsSchema, alice, `${IN}/events?goal=${goal.id}`);
    expect(history.items.map((event) => event.kind)).toEqual(["goal.created", "goal.updated"]);
    for (const id of ["not-an-id", "0199c4d8-0000-7000-8000-000000000099"]) {
      const response = await get(alice, `${IN}/goals/${id}`);
      expect(response.status, id).toBe(404);
      expect(await errorOf(response)).toBe("goal.not_found");
    }
    // A goal of another project is not one of this one.
    const elsewhere = await sendAs(restGoalSchema, alice, "POST", `${projectPath("docs")}/goals`, {
      title: "The docs' own",
    });
    const across = await send(alice, "POST", `${IN}/tasks`, { title: "x", goalId: elsewhere.id });
    expect(across.status).toBe(400);
    expect(await errorOf(across)).toBe("task.invalid_goal");
  });

  it("plan a goal in days and sort it into a category, and narrow the roadmap by them (ADR-0026)", async () => {
    const planned = await sendAs(
      restGoalSchema,
      alice,
      "POST",
      `${IN}/goals`,
      {
        title: "Planned",
        category: "design",
        startsOn: "2026-10-01",
        dueOn: "2026-12-31",
      },
      201,
    );
    expect(planned).toMatchObject({
      category: { key: "design", name: "Design", color: "pink" },
      startsOn: "2026-10-01",
      dueOn: "2026-12-31",
    });
    const byCategory = await readAs(
      restGoalsSchema,
      bob,
      `${IN}/goals?category=design&state=planned`,
    );
    expect(byCategory.items.map((goal) => goal.id)).toEqual([planned.id]);
    expect((await readAs(restGoalsSchema, bob, `${IN}/goals?category=engineering`)).items).toEqual(
      [],
    );
    for (const [body, code] of [
      [{ title: "x", category: "nope" }, "goal.invalid_category"],
      [{ title: "x", startsOn: "2026-12-31", dueOn: "2026-10-01" }, "goal.invalid_dates"],
    ] as const) {
      const refused = await send(alice, "POST", `${IN}/goals`, body);
      expect(refused.status, code).toBe(400);
      expect(await errorOf(refused)).toBe(code);
    }
    for (const query of ["state=open", "category=Not%20A%20Key"]) {
      const response = await get(alice, `${IN}/goals?${query}`);
      expect(response.status, query).toBe(400);
      expect(await errorOf(response)).toBe("request.invalid");
    }
    const latest = await latestEventIn(alice);
    expect(
      await sendAs(
        restGoalSchema,
        alice,
        "PATCH",
        `${IN}/goals/${planned.id}`,
        {
          category: null,
          startsOn: null,
        },
        200,
      ),
    ).toMatchObject({
      category: null,
      startsOn: null,
    });
    const since = await readAs(restEventsSchema, alice, `${IN}/events?after=${latest}`);
    expect(since.items.map((event) => event.data)).toEqual([
      { title: "Planned", fields: ["category", "startsOn"] },
    ]);
  });

  it("page the roadmap, and keep the open goals or those whose title has the words", async () => {
    const page = async (query: string) =>
      await readAs(restGoalsSchema, bob, `${IN}/goals${query === "" ? "" : `?${query}`}`);
    const moon = await sendAs(
      restGoalSchema,
      alice,
      "POST",
      `${IN}/goals`,
      { title: "Reach the Moon Base" },
      201,
    );
    const whole = await page("");
    expect(whole.more).toBe(false);
    expect(whole.items.length).toBeGreaterThan(1);
    // How many the filter keeps, every page of it (ADR-0275).
    expect(whole.total).toBe(whole.items.length);
    const first = await page("limit=1");
    expect(first.items.map((goal) => goal.id)).toEqual([whole.items[0]?.id]);
    expect(first.more).toBe(true);
    expect(first.total).toBe(whole.items.length);
    const second = await page("limit=1&offset=1");
    expect(second.items.map((goal) => goal.id)).toEqual([whole.items[1]?.id]);
    const open = await page("open=true");
    expect(open.items.every((goal) => goal.state === "planned" || goal.state === "active")).toBe(
      true,
    );
    expect(open.items.map((goal) => goal.id)).toContain(moon.id);
    expect(open.total).toBe(open.items.length);
    const closed = await page("open=false");
    expect(closed.items.every((goal) => goal.state === "done" || goal.state === "dropped")).toBe(
      true,
    );
    expect((await page("q=moon%20BASE")).items.map((goal) => goal.id)).toEqual([moon.id]);
    expect((await page("q=mars")).items).toEqual([]);
    for (const query of ["q=", "limit=0", "open=maybe", "offset=-1"]) {
      const response = await get(alice, `${IN}/goals?${query}`);
      expect(response.status, query).toBe(400);
      expect(await errorOf(response)).toBe("request.invalid");
    }
  });

  it("answers the plate brief, without the bodies its page does not show", async () => {
    const aliceId = await personId("Alice");
    const task = await createTask(alice, {
      title: "Brief me",
      body: "A long body the plate's page never shows.",
      workerIds: [aliceId],
    });
    const decision = await sendAs(restDecisionSchema, bob, "POST", `${IN}/decisions`, {
      question: "Brief?",
      body: "Context the plate's page does not show.",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderId: aliceId,
    });
    const brief = await readAs(restWorkBriefSchema, alice, `${REST_ROUTES.work}?brief=true`);
    const mine = brief.tasks.find((item) => item.task.id === task.id);
    expect(mine?.task.title).toBe("Brief me");
    expect(mine?.task).not.toHaveProperty("body");
    const waiting = brief.decisions.find((item) => item.decision.id === decision.id);
    expect(waiting?.decision.question).toBe("Brief?");
    expect(waiting?.decision).not.toHaveProperty("body");
    // The plate as the command reads it keeps the bodies.
    const whole = await readAs(restWorkSchema, alice, REST_ROUTES.work);
    expect(whole.tasks.find((item) => item.task.id === task.id)?.task.body).toBe(
      "A long body the plate's page never shows.",
    );
    // Another person's plate, brief, for whoever oversees them.
    const overseen = await readAs(
      restPersonWorkBriefSchema,
      alice,
      `${personWorkPath(aliceId)}?brief=true`,
    );
    expect(overseen.tasks.find((item) => item.task.id === task.id)?.task).not.toHaveProperty(
      "body",
    );
  });

  it("list what is on a person's plate across the projects they may see", async () => {
    const aliceId = await personId("Alice");
    const bobId = await personId("bob");
    const later = await createTask(alice, {
      title: "Mine, later",
      workerIds: [aliceId],
      dueOn: "2026-12-01",
    });
    const sooner = await createTask(alice, {
      title: "Mine, sooner",
      workerIds: [aliceId],
      dueOn: "2026-10-01",
    });
    const undated = await createTask(alice, { title: "Mine, some day", workerIds: [aliceId] });
    const inDocs = await createTask(
      alice,
      { title: "Mine in the docs", workerIds: [aliceId] },
      projectPath("docs"),
    );
    const bobs = await createTask(alice, { title: "Bob's", workerIds: [bobId] });
    const finished = await createTask(alice, {
      title: "Mine, done",
      workerIds: [aliceId],
      state: "done",
    });
    const dropped = await createTask(alice, {
      title: "Mine, dropped",
      workerIds: [aliceId],
      state: "dropped",
    });
    const putAway = await createTask(alice, {
      title: "Mine, done and put away",
      workerIds: [aliceId],
      state: "done",
    });
    expect((await send(alice, "POST", `${IN}/tasks/${putAway.id}/archive`)).ok).toBe(true);
    const raised = await sendAs(restDecisionSchema, bob, "POST", `${IN}/decisions`, {
      question: "On whose plate?",
      options: [{ label: "Mine" }, { label: "Yours" }],
    });
    const work = await readAs(restWorkSchema, alice, REST_ROUTES.work);
    const titles = work.tasks.map((item) => [item.project.key, item.task.title]);
    expect(titles).toContainEqual(["web", "Mine, sooner"]);
    expect(titles).toContainEqual(["docs", "Mine in the docs"]);
    expect(titles).not.toContainEqual(["web", "Bob's"]);
    expect(titles).not.toContainEqual(["web", "Mine, done"]);
    // What was done or dropped and is not put away yet comes apart, for the week on the plate.
    const closed = (work.closed ?? []).map((item) => item.task.id);
    expect(closed).toContain(finished.id);
    expect(closed).toContain(dropped.id);
    expect(closed).not.toContain(putAway.id);
    expect(closed).not.toContain(sooner.id);
    // The sooner due first, and what has no day after everything that has one.
    const order = work.tasks.map((item) => item.task.id);
    expect(order.indexOf(sooner.id)).toBeLessThan(order.indexOf(later.id));
    expect(order.indexOf(later.id)).toBeLessThan(order.indexOf(undated.id));
    // The decisions on a plate are those addressed to the person (ADR-0042): Bob's own is not Alice's.
    expect(work.decisions.some((item) => item.decision.id === raised.id)).toBe(false);
    expect(work.decisions.every((item) => item.decision.answer === null)).toBe(true);
    const forBob = await sendAs(restDecisionSchema, alice, "POST", `${IN}/decisions`, {
      question: "On Bob's plate?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderId: bobId,
    });
    expect(forBob.decider.id).toBe(bobId);
    expect(raised.decider.id).toBe(bobId);
    const wrong = await send(alice, "POST", `${IN}/decisions`, {
      question: "On nobody's plate?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderId: "0199c4d8-0000-7000-8000-0000000000de",
    });
    expect(wrong.status).toBe(400);
    expect(await errorOf(wrong)).toBe("decision.invalid_decider");
    const bobsOwn = await readAs(restMyDecisionsSchema, bob, REST_ROUTES.decisions);
    expect(bobsOwn.items.map((item) => [item.project.key, item.decision.id])).toEqual(
      expect.arrayContaining([
        ["web", raised.id],
        ["web", forBob.id],
      ]),
    );
    expect(bobsOwn.items.every((item) => item.decision.decider.id === bobId)).toBe(true);
    expect(bobsOwn.more).toBe(false);
    // How many, every page of it, for the page to say what is left (ADR-0275).
    expect(bobsOwn.total).toBe(bobsOwn.items.length);
    expect(
      (await readAs(restMyDecisionsSchema, bob, `${REST_ROUTES.decisions}?limit=1`)).total,
    ).toBe(bobsOwn.items.length);
    const alicesOwn = await readAs(restMyDecisionsSchema, alice, REST_ROUTES.decisions);
    expect(alicesOwn.items.some((item) => item.decision.id === forBob.id)).toBe(false);
    // What Alice asked of others is read with `raised=true`: Bob's, and nothing of Bob's own asking.
    const alicesAsked = await readAs(
      restMyDecisionsSchema,
      alice,
      `${REST_ROUTES.decisions}?raised=true`,
    );
    expect(alicesAsked.items.map((item) => item.decision.id)).toEqual([forBob.id]);
    expect(alicesAsked.total).toBe(1);
    // How many wait for each is said with who is signed in, for the My decisions tab: Bob's
    // unanswered ones, nothing of Bob's for Alice, and one fewer once Bob has answered.
    const bobsMe = await readAs(restMeSchema, bob, REST_ROUTES.me);
    const bobsWaiting = bobsOwn.items.filter((item) => item.decision.answer === null).length;
    expect(bobsWaiting).toBeGreaterThanOrEqual(2);
    expect(bobsMe.decisions).toEqual({ waiting: bobsWaiting });
    const alicesMe = await readAs(restMeSchema, alice, REST_ROUTES.me);
    expect(alicesMe.decisions).toEqual({
      waiting: alicesOwn.items.filter((item) => item.decision.answer === null).length,
    });
    const firstOption = forBob.options[0]?.id;
    expect(firstOption).toBeDefined();
    const answered = await send(bob, "POST", `${IN}/decisions/${forBob.id}/answer`, {
      option: firstOption,
    });
    expect(answered.ok).toBe(true);
    const bobsMeAfter = await readAs(restMeSchema, bob, REST_ROUTES.me);
    expect(bobsMeAfter.decisions).toEqual({ waiting: bobsWaiting - 1 });
    // `open=false` answers the answered ones alone, as a project's list does, and `open=true`
    // those that wait: each counted by itself, for a page that shows them apart.
    const mine = async (cookie: string, query: string) =>
      await readAs(restMyDecisionsSchema, cookie, `${REST_ROUTES.decisions}?${query}`);
    const bobsRecord = await mine(bob, "open=false");
    expect(bobsRecord.items.map((item) => item.decision.id)).toContain(forBob.id);
    expect(bobsRecord.items.map((item) => item.decision.id)).not.toContain(raised.id);
    expect(bobsRecord.items.every((item) => item.decision.answer !== null)).toBe(true);
    expect(bobsRecord.total).toBe(bobsRecord.items.length);
    const bobsOpen = await mine(bob, "open=true");
    expect(bobsOpen.items.every((item) => item.decision.answer === null)).toBe(true);
    expect(bobsOpen.items.map((item) => item.decision.id)).toContain(raised.id);
    expect(bobsOpen.total).toBe(bobsWaiting - 1);
    // What Alice asked of others is held to the same: answered now, it waits no longer.
    const alicesRecord = await mine(alice, "raised=true&open=false");
    expect(alicesRecord.items.map((item) => item.decision.id)).toEqual([forBob.id]);
    expect((await mine(alice, "raised=true&open=true")).total).toBe(0);
    // With no `open`, the one list the command reads: what waits first, then the answered.
    const bobsAll = await mine(bob, "limit=100");
    expect(bobsAll.total).toBe(bobsOpen.items.length + bobsRecord.items.length);
    const waitingFirst = bobsAll.items.map((item) => item.decision.answer === null);
    expect(waitingFirst.lastIndexOf(true)).toBeLessThan(waitingFirst.indexOf(false));
    // Bob sees his own, and nothing of the docs project, which is not his to see.
    const bobWork = await readAs(restWorkSchema, bob, REST_ROUTES.work);
    expect(bobWork.tasks.map((item) => item.task.id)).toEqual([bobs.id]);
    expect(
      (bobWork.closed ?? []).every((item) => item.task.workers.some((w) => w.id === bobId)),
    ).toBe(true);
    expect((bobWork.closed ?? []).some((item) => item.task.id === finished.id)).toBe(false);
    expect(bobWork.tasks.some((item) => item.task.id === inDocs.id)).toBe(false);
    expect(bobWork.decisions.some((item) => item.decision.id === raised.id)).toBe(true);
    expect(finished.state).toBe("done");
  });

  it("show another person's plate to whoever oversees them, within what the asker may see", async () => {
    const aliceId = await personId("Alice");
    const bobId = await personId("bob");
    // Alice owns the web project, open to everyone of the workspace: Bob is in it, so his plate is hers to see.
    const bobsPlate = await readAs(restPersonWorkSchema, alice, personWorkPath(bobId));
    expect(bobsPlate.tasks.map((item) => item.task.title)).toContain("Bob's");
    expect(bobsPlate.tasks.every((item) => item.task.workers.some((w) => w.id === bobId))).toBe(
      true,
    );
    expect(
      (bobsPlate.closed ?? []).every(
        (item) =>
          item.task.workers.some((w) => w.id === bobId) &&
          !OPEN_TASK_STATES.includes(item.task.state),
      ),
    ).toBe(true);
    expect(bobsPlate).not.toHaveProperty("decisions");
    // Bob owns nothing yet: Alice's plate is not his to see; nor is an id that is nobody's anyone's.
    expect(await errorOf(await get(bob, personWorkPath(aliceId)))).toBe("auth.forbidden");
    expect(
      await errorOf(await get(alice, personWorkPath("0199c4d8-0000-7000-8000-00000000dead"))),
    ).toBe("person.not_found");
    // A private project of Bob's own, with Alice listed in it, makes her plate his to see: within
    // what he may see, which the docs project, private and not his, is not.
    await h.project(bob, { key: "bobs", name: "Bob's own", visibility: "private" });
    const listed = await send(bob, "POST", `${projectPath("bobs")}/members`, { personId: aliceId });
    expect(listed.status).toBe(201);
    const alicesPlate = await readAs(restPersonWorkSchema, bob, personWorkPath(aliceId));
    const titles = alicesPlate.tasks.map((item) => [item.project.key, item.task.title]);
    expect(titles).toContainEqual(["web", "Mine, sooner"]);
    expect(titles).not.toContainEqual(["docs", "Mine in the docs"]);
    expect(titles.some(([key]) => key === "docs")).toBe(false);
    // What she closed comes too, within the same sight, for the week on her plate.
    expect((alicesPlate.closed ?? []).map((item) => item.task.title)).toContain("Mine, done");
    // An administrator sees everyone's, through their agent too.
    const admins = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
    });
    const on = apiOf(admins);
    const carol = await admins.signIn("carol");
    expect(
      (await on.readAs(restPersonWorkSchema, carol, personWorkPath(aliceId))).tasks.map((item) => [
        item.project.key,
        item.task.title,
      ]),
    ).toContainEqual(["docs", "Mine in the docs"]);
  });

  it("say the runs open on the tasks a plate shows, and on no task the asker may not see (ADR-0218)", async () => {
    const aliceId = await personId("Alice");
    const tasksOf = async (path: string) =>
      (await readAs(restTasksSchema, alice, path)).items.map((item) => item.id);
    const [sooner] = await tasksOf(`${IN}/tasks?q=${encodeURIComponent("Mine, sooner")}`);
    const docs = projectPath("docs");
    const [hidden] = await tasksOf(`${docs}/tasks?q=${encodeURIComponent("Mine in the docs")}`);
    const begun = async (project: string, taskId: string | undefined) =>
      await sendAs(
        restRunSchema,
        alice,
        "POST",
        `${project}/runs`,
        { taskId, agent: "Codex" },
        201,
      );
    await begun(IN, sooner);
    await begun(docs, hidden);
    const own = await readAs(restWorkSchema, alice, REST_ROUTES.work);
    expect(own.runs).toHaveLength(2);
    expect(own.runs).toContainEqual({
      taskId: sooner,
      person: expect.objectContaining({ id: aliceId }),
      agent: "Codex",
      waitingFor: null,
    });
    expect(own.runs?.map((run) => run.taskId)).toContain(hidden);
    // Bob oversees her by a project of his: the run on what is not his to see is not said either.
    const seen = await readAs(restPersonWorkSchema, bob, personWorkPath(aliceId));
    expect(seen.runs?.map((run) => run.taskId)).toEqual([sooner]);
    // The pages read the plate brief, and ask for the runs themselves.
    for (const path of [REST_ROUTES.work, personWorkPath(aliceId)]) {
      expect(await (await get(alice, `${path}?brief=true`)).json()).not.toHaveProperty("runs");
    }
  });

  it("address a decision to several people, each of whom finds it as their own, the first answer ending it (ADR-0057)", async () => {
    // Carol is in, whatever ran before this, and works in the web project too, so that she may be named.
    const carol = await h.signIn("carol");
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    const carolId = people.items.find((person) => person.login === "carol")?.id ?? "";
    const listed = await send(alice, "POST", `${IN}/members`, {
      personId: carolId,
      role: "member",
    });
    expect([201, 409]).toContain(listed.status);
    const before = (await readAs(restMeSchema, carol, REST_ROUTES.me)).decisions;
    const raised = await sendAs(restDecisionSchema, alice, "POST", `${IN}/decisions`, {
      question: "Either of you?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderIds: [bobId, carolId, bobId],
    });
    expect(raised.decider.id).toBe(bobId);
    expect(raised.deciders?.map((person) => person.id)).toEqual([bobId, carolId]);
    // Each finds it among their own and on their plate, with the count the pages say; the raiser
    // among those asked of others.
    for (const [cookie, id] of [
      [bob, bobId],
      [carol, carolId],
    ] as const) {
      const own = await readAs(restMyDecisionsSchema, cookie, `${REST_ROUTES.decisions}?open=true`);
      expect(own.items.some((item) => item.decision.id === raised.id)).toBe(true);
      expect(
        own.items.every((item) => item.decision.deciders?.some((person) => person.id === id)),
      ).toBe(true);
      const work = await readAs(restWorkSchema, cookie, REST_ROUTES.work);
      expect(work.decisions.some((item) => item.decision.id === raised.id)).toBe(true);
    }
    const after = (await readAs(restMeSchema, carol, REST_ROUTES.me)).decisions;
    expect(after?.waiting).toBe((before?.waiting ?? 0) + 1);
    const asked = await readAs(
      restMyDecisionsSchema,
      alice,
      `${REST_ROUTES.decisions}?raised=true`,
    );
    expect(asked.items.some((item) => item.decision.id === raised.id)).toBe(true);
    // A person who may not work here, or too many, is refused.
    const stranger = await send(alice, "POST", `${IN}/decisions`, {
      question: "Nobody?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderIds: [bobId, "0199c4d8-0000-7000-8000-0000000000de"],
    });
    expect(await errorOf(stranger)).toBe("decision.invalid_decider");
    const crowd = await send(alice, "POST", `${IN}/decisions`, {
      question: "Everyone?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderIds: Array.from(
        { length: 11 },
        (_, i) => `0199c4d8-0000-7000-8000-0000000000${(10 + i).toString(16)}`,
      ),
    });
    expect(crowd.status).toBe(400);
    // Carol answers: the decision is answered for everyone, and off Bob's plate.
    const answered = await send(carol, "POST", `${IN}/decisions/${raised.id}/answer`, {
      option: raised.options[0]?.id,
    });
    expect(answered.status, await answered.clone().text()).toBe(200);
    const bobsWork = await readAs(restWorkSchema, bob, REST_ROUTES.work);
    expect(bobsWork.decisions.some((item) => item.decision.id === raised.id)).toBe(false);
    const again = await send(bob, "POST", `${IN}/decisions/${raised.id}/answer`, {
      option: raised.options[1]?.id,
    });
    expect(await errorOf(again)).toBe("decision.answered");
  });

  it("addresses a waiting decision anew, by anyone who works in the project, for those named and no longer for those left out (ADR-0096)", async () => {
    const carol = await h.signIn("carol");
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    const carolId = people.items.find((person) => person.login === "carol")?.id ?? "";
    const listed = await send(alice, "POST", `${IN}/members`, {
      personId: carolId,
      role: "member",
    });
    expect([201, 409]).toContain(listed.status);
    const raised = await sendAs(restDecisionSchema, alice, "POST", `${IN}/decisions`, {
      question: "Is this the designer's to say?",
      options: [{ label: "Yes" }, { label: "No" }],
    });
    const mine = async (cookie: string) =>
      (
        await readAs(restMyDecisionsSchema, cookie, `${REST_ROUTES.decisions}?open=true`)
      ).items.some((item) => item.decision.id === raised.id);
    expect(await mine(alice)).toBe(true);
    expect(await mine(carol)).toBe(false);
    const before = (await readAs(restMeSchema, carol, REST_ROUTES.me)).decisions;

    // A colleague who works in the project passes it on, as they could have answered it.
    const addressed = await sendAs(
      restDecisionSchema,
      bob,
      "PUT",
      `${IN}/decisions/${raised.id}/deciders`,
      {
        deciderIds: [carolId],
      },
      200,
    );
    expect(addressed.decider.id).toBe(carolId);
    expect(addressed.deciders?.map((person) => person.id)).toEqual([carolId]);
    expect(addressed.raisedBy.id).toBe(raised.raisedBy.id);
    expect(await mine(carol)).toBe(true);
    expect(await mine(alice)).toBe(false);
    const after = (await readAs(restMeSchema, carol, REST_ROUTES.me)).decisions;
    expect(after?.waiting).toBe((before?.waiting ?? 0) + 1);
    const asked = await readAs(
      restMyDecisionsSchema,
      alice,
      `${REST_ROUTES.decisions}?raised=true`,
    );
    expect(asked.items.some((item) => item.decision.id === raised.id)).toBe(true);
    const feed = await readAs(restEventsSchema, alice, `${IN}/events?latest=true&limit=1`);
    expect(feed.items[0]).toMatchObject({
      kind: "decision.addressed",
      decisionId: raised.id,
      actor: { login: "bob" },
      data: { deciders: ["carol"], decidersAdded: [carolId] },
    });

    // Nobody named, a stranger, an id that is none, and a decision that is not there are refused.
    const nobody = await send(bob, "PUT", `${IN}/decisions/${raised.id}/deciders`, {
      deciderIds: [],
    });
    expect(nobody.status).toBe(400);
    const stranger = await send(bob, "PUT", `${IN}/decisions/${raised.id}/deciders`, {
      deciderIds: [bobId, "0199c4d8-0000-7000-8000-0000000000de"],
    });
    expect(await errorOf(stranger)).toBe("decision.invalid_decider");
    const missing = await send(
      bob,
      "PUT",
      `${IN}/decisions/0199c4d8-0000-7000-8000-000000000099/deciders`,
      { deciderIds: [bobId] },
    );
    expect(await errorOf(missing)).toBe("decision.not_found");
    // Whoever is not signed in is told so, and nothing changes.
    const unsigned = await send(
      { origin: SIGN_IN_URL },
      "PUT",
      `${IN}/decisions/${raised.id}/deciders`,
      { deciderIds: [bobId] },
    );
    expect(unsigned.status).toBe(401);

    // Answered, it stays as it was addressed.
    const answered = await send(carol, "POST", `${IN}/decisions/${raised.id}/answer`, {
      option: raised.options[0]?.id,
    });
    expect(answered.status).toBe(200);
    const late = await send(alice, "PUT", `${IN}/decisions/${raised.id}/deciders`, {
      deciderIds: [bobId],
    });
    expect(late.status).toBe(409);
    expect(await errorOf(late)).toBe("decision.answered");
  });
});
