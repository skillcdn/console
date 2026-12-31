import {
  MAX_FILE_BYTES,
  MAX_FILES_PER_COMMENT,
  MAX_FILES_PER_DECISION,
  MAX_TITLE_LENGTH,
  projectPath,
  REST_ROUTES,
  restCategoriesSchema,
  restCategorySchema,
  restCommentSchema,
  restCommentsSchema,
  restDecisionSchema,
  restDecisionsSchema,
  restErrorSchema,
  restEventsSchema,
  restGoalSchema,
  restPeopleSchema,
  restProjectSchema,
  restTaskBriefsSchema,
  restTaskSchema,
  restTasksSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { tasks } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf, formOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, SIGN_IN_URL } from "./testing/harness.js";
import { tinyPng } from "./testing/picture-bytes.js";

// What a project's board holds, over the REST API: tasks, decisions, the discussion on a task and
// the categories, every answer parsed with the package's schemas. The describes share one database
// and run in order. Needs PostgreSQL.

const h = boardOf(process.env.TEST_DATABASE_URL, { providers: [createFixtureProvider()] });
const { get, send, readAs, sendAs, idOf } = apiOf(h);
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

describe("tasks", () => {
  it("are written, numbered per project, listed newest first, and read back as the schema says", async () => {
    const first = await createTask(alice, { title: "  Write the release notes  " });
    expect(first).toMatchObject({
      title: "Write the release notes",
      state: "idea",
      priority: "normal",
      body: "",
      workers: [],
      parentId: null,
      links: [],
      openDecisions: 0,
    });
    expect(first.owner.login).toBe("Alice");
    const second = await createTask(bob, {
      title: "Ship",
      body: "# Plan\n",
      state: "ready",
      priority: "high",
      workerIds: [first.owner.id],
      links: [{ url: "https://github.com/acme/app/pull/1", label: "the pull request" }],
    });
    expect(second.number).toBe(first.number + 1);
    expect(second.workers.map((worker) => worker.login)).toEqual(["Alice"]);
    // Another project numbers its own from one, and does not find this one's.
    const elsewhere = await createTask(
      alice,
      { title: "The first of the docs" },
      projectPath("docs"),
    );
    expect(elsewhere.number).toBe(1);
    expect((await get(alice, `${IN}/tasks/${elsewhere.id}`)).status).toBe(404);
    expect((await get(alice, `${projectPath("docs")}/tasks/${first.id}`)).status).toBe(404);

    const listed = await readAs(restTasksSchema, alice, `${IN}/tasks`);
    expect(listed.items.slice(0, 2).map((task) => task.id)).toEqual([second.id, first.id]);
    expect(listed.items.some((task) => task.id === elsewhere.id)).toBe(false);
    const ready = await readAs(restTasksSchema, alice, `${IN}/tasks?state=ready`);
    expect(ready.items.every((task) => task.state === "ready")).toBe(true);
    expect(ready.items.some((task) => task.id === second.id)).toBe(true);
    // How many the filter keeps, every page of it (ADR-0275).
    expect(listed.total).toBe(listed.items.length);
    expect(ready.total).toBe(ready.items.length);
    expect(ready.total).toBeLessThan(listed.items.length);
    // A page at a time, the newest first, and whether there is more after it.
    const page = await readAs(restTasksSchema, alice, `${IN}/tasks?limit=1`);
    expect(page.items.map((task) => task.id)).toEqual([second.id]);
    expect(page.more).toBe(true);
    expect(page.total).toBe(listed.items.length);
    // The brief form counts as the whole one does.
    expect(
      (await readAs(restTaskBriefsSchema, alice, `${IN}/tasks?state=ready&brief=true&limit=1`))
        .total,
    ).toBe(ready.total);
    const next = await readAs(restTasksSchema, alice, `${IN}/tasks?limit=1&offset=1`);
    expect(next.items.map((task) => task.id)).toEqual([first.id]);
    expect(next.more).toBe(listed.items.length > 2);
    expect(
      await readAs(restTasksSchema, alice, `${IN}/tasks?offset=${listed.items.length}`),
    ).toEqual({ items: [], more: false, total: listed.items.length });
    for (const query of ["limit=0", "limit=501", "limit=x", "offset=-1"]) {
      const refused = await get(alice, `${IN}/tasks?${query}`);
      expect(refused.status, query).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    const one = await get(bob, `${IN}/tasks/${second.id}`);
    expect(one.headers.get("cache-control")).toBe("no-store");
    expect(restTaskSchema.parse(await one.json())).toEqual(second);
    expect(await readAs(restTaskSchema, bob, `${IN}/tasks/${second.number}`)).toEqual(second);
  });

  it("refuse what the schema refuses, and say what is wrong", async () => {
    for (const [body, expected] of [
      [{ title: "" }, /title/],
      [{ title: "t".repeat(MAX_TITLE_LENGTH + 1) }, /title/],
      [{ title: "ok", state: "started" }, /state/],
      [{ title: "ok", links: [{ url: "javascript:alert(1)" }] }, /links/],
      [{ title: "ok", workerIds: ["alice"] }, /workerIds/],
      ["not json", /readable/],
    ] as const) {
      const response = await h.request(`${IN}/tasks`, {
        method: "POST",
        headers: { cookie: alice, origin: SIGN_IN_URL, "content-type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      });
      expect(response.status, JSON.stringify(body)).toBe(400);
      const error = restErrorSchema.parse(await response.json()).error;
      expect(error.code).toBe("request.invalid");
      expect(error.message).toMatch(expected);
    }
    const huge = await send(alice, "POST", `${IN}/tasks`, {
      title: "ok",
      body: "x".repeat(300_000),
    });
    expect(huge.status).toBe(413);
    expect(await errorOf(huge)).toBe("request.too_large");
  });

  it("refuse a worker who may not work in the project, and a parent that is not its task", async () => {
    const stranger = await send(alice, "POST", `${IN}/tasks`, {
      title: "ok",
      workerIds: ["0199c4d8-0000-7000-8000-000000000099"],
    });
    expect(stranger.status).toBe(400);
    expect(await errorOf(stranger)).toBe("task.invalid_worker");
    // Bob is not in the private docs project: not a worker there, though a person of the workspace.
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    const outsider = await send(alice, "POST", `${projectPath("docs")}/tasks`, {
      title: "ok",
      workerIds: [bobId],
    });
    expect(outsider.status).toBe(400);
    expect(await errorOf(outsider)).toBe("task.invalid_worker");
    const orphan = await send(alice, "POST", `${IN}/tasks`, {
      title: "ok",
      parentId: "0199c4d8-0000-7000-8000-000000000099",
    });
    expect(await errorOf(orphan)).toBe("task.invalid_parent");
  });

  it("move along and change, and say so in the project's feed", async () => {
    const task = await createTask(alice, { title: "Review the design" });
    const latest = await latestEventIn(alice);

    expect(
      (
        await sendAs(
          restTaskSchema,
          bob,
          "PATCH",
          `${IN}/tasks/${task.id}`,
          { state: "in_progress" },
          200,
        )
      ).state,
    ).toBe("in_progress");
    expect(
      await sendAs(restTaskSchema, bob, "PATCH", `${IN}/tasks/${task.id}`, {
        title: "Review the design, again",
        priority: "urgent",
      }),
    ).toMatchObject({
      title: "Review the design, again",
      priority: "urgent",
      state: "in_progress",
    });

    const since = await readAs(restEventsSchema, alice, `${IN}/events?after=${latest}`);
    expect(since.items.map((event) => [event.kind, event.actor?.login, event.taskId])).toEqual([
      ["task.moved", "bob", task.id],
      ["task.updated", "bob", task.id],
    ]);
    expect(since.items[0]).toMatchObject({
      agent: null,
      data: { number: task.number, title: "Review the design", from: "idea", to: "in_progress" },
    });
    expect(since.items[0]?.projectId).toBe((await readAs(restProjectSchema, alice, IN)).id);
    expect(since.more).toBe(false);
    // The feed narrowed to the task is everything that happened to it.
    const history = await readAs(restEventsSchema, alice, `${IN}/events?task=${task.id}`);
    expect(history.items.map((event) => event.kind)).toEqual([
      "task.created",
      "task.moved",
      "task.updated",
    ]);
    // Read from its newest, it is counted up to where the page ends (ADR-0275): read after a
    // number, as the stream reads, it is not.
    expect(history.total).toBeUndefined();
    const newest = await readAs(
      restEventsSchema,
      alice,
      `${IN}/events?task=${task.id}&latest=true&limit=1`,
    );
    expect(newest.items.map((event) => event.kind)).toEqual(["task.updated"]);
    expect(newest.total).toBe(3);
    const earlier = await readAs(
      restEventsSchema,
      alice,
      `${IN}/events?task=${task.id}&latest=true&limit=1&before=${newest.items[0]?.id}`,
    );
    expect(earlier.items.map((event) => event.kind)).toEqual(["task.moved"]);
    expect(earlier.total).toBe(2);
  });

  it("are not found by an id that is nothing, and never by a non-id", async () => {
    for (const id of ["0199c4d8-0000-7000-8000-000000000099", "not-an-id", "..%2F"]) {
      const response = await get(alice, `${IN}/tasks/${id}`);
      expect(response.status, id).toBe(404);
      expect(await errorOf(response)).toBe("task.not_found");
      const patched = await send(alice, "PATCH", `${IN}/tasks/${id}`, { state: "done" });
      expect(patched.status, id).toBe(404);
    }
  });
});

describe("decisions", () => {
  it("are raised about a task or not, listed with the waiting first, and answered once", async () => {
    const task = await createTask(alice, { title: "Choose a database" });
    const decision = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${IN}/decisions`,
      {
        question: "Which one?",
        body: "Both work.",
        options: [{ label: "The first" }, { label: "The second" }],
        taskId: task.id,
      },
      201,
    );
    expect(decision).toMatchObject({
      question: "Which one?",
      options: [
        { id: "1", label: "The first" },
        { id: "2", label: "The second" },
      ],
      taskId: task.id,
      answer: null,
    });
    expect(decision.raisedBy.login).toBe("Alice");
    expect((await readAs(restTaskSchema, alice, `${IN}/tasks/${task.id}`)).openDecisions).toBe(1);
    expect((await readAs(restProjectSchema, alice, IN)).openDecisions).toBe(1);

    const open = await readAs(restDecisionsSchema, bob, `${IN}/decisions?open=true`);
    expect(open.items.some((item) => item.id === decision.id)).toBe(true);
    const about = await readAs(restDecisionsSchema, bob, `${IN}/decisions?task=${task.id}`);
    expect(about.items.map((item) => item.id)).toEqual([decision.id]);
    expect(
      await readAs(restDecisionsSchema, bob, `${IN}/decisions?task=${task.id}&limit=1`),
    ).toEqual({ items: about.items, more: false, total: 1 });
    expect(
      await readAs(restDecisionsSchema, bob, `${IN}/decisions?task=${task.id}&offset=1`),
    ).toEqual({ items: [], more: false, total: 1 });
    // Another project does not find it.
    expect((await get(alice, `${projectPath("docs")}/decisions/${decision.id}`)).status).toBe(404);

    const wrong = await send(bob, "POST", `${IN}/decisions/${decision.id}/answer`, { option: "3" });
    expect(wrong.status).toBe(400);
    expect(await errorOf(wrong)).toBe("decision.no_such_option");
    const answer = (
      await sendAs(
        restDecisionSchema,
        bob,
        "POST",
        `${IN}/decisions/${decision.id}/answer`,
        {
          option: "2",
          note: "Shorter.",
        },
        200,
      )
    ).answer;
    expect(answer).toMatchObject({ option: "2", note: "Shorter." });
    expect(answer?.by.login).toBe("bob");
    // Answered on the pages, the record names the person alone (ADR-0056).
    expect(answer?.agent).toBeNull();
    const again = await send(alice, "POST", `${IN}/decisions/${decision.id}/answer`, {
      option: "1",
    });
    expect(again.status).toBe(409);
    expect(await errorOf(again)).toBe("decision.answered");
    expect(
      (await readAs(restDecisionSchema, alice, `${IN}/decisions/${decision.id}`)).answer?.option,
    ).toBe("2");
  });

  it("take an answer to what was read, and refuse one where it asks something else by now (ADR-0055)", async () => {
    const raised = (question: string) =>
      sendAs(
        restDecisionSchema,
        alice,
        "POST",
        `${IN}/decisions`,
        { question, body: "One seat.", options: [{ label: "Yes" }, { label: "No" }] },
        201,
      );
    // Its context is written anew between the reading and the answer: refused at both addresses,
    // with what it asks now, and nothing is kept.
    const changed = await raised("Buy a seat?");
    expect(changed.revision).toBeUndefined();
    const patch = (body: string) =>
      sendAs(restDecisionSchema, bob, "PATCH", `${IN}/decisions/${changed.id}`, { body });
    expect((await patch("Ten seats, for ten years.")).revision).toBe(1);
    // As it was at first, and still not what was read last: a count never comes back.
    const mended = await patch("One seat.");
    expect(mended.revision).toBe(2);
    // Written as it stands, it is not changed.
    expect((await patch("One seat.")).revision).toBe(2);
    for (const at of [`${IN}/decisions/${changed.id}`, `/api/v1/decisions/${changed.id}`]) {
      for (const revision of [0, 1]) {
        const late = await send(alice, "POST", `${at}/answer`, { option: "1", revision });
        expect(late.status, at).toBe(409);
        const { error } = restErrorSchema.parse(await late.json());
        expect(error.code).toBe("decision.changed_meanwhile");
        expect(error.decision).toEqual(mended);
      }
    }
    // The answer to what it asks now is taken, and an answered one carries no count.
    const answered = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${IN}/decisions/${changed.id}/answer`,
      { own: "Two seats", revision: 2 },
    );
    expect(answered.answer).not.toBeNull();
    expect(answered.revision).toBeUndefined();

    // Whom it is for is nothing it asks: the row is written, and the answer is to what was read.
    const handedOn = await raised("Buy a desk?");
    const addressed = await sendAs(
      restDecisionSchema,
      alice,
      "PUT",
      `${IN}/decisions/${handedOn.id}/deciders`,
      { deciderIds: [await idOf(bob)] },
    );
    expect(addressed.decider.login).toBe("bob");
    expect(addressed.revision).toBeUndefined();
    // Nor is what followed, which may be written while it waits.
    const followed = await sendAs(
      restDecisionSchema,
      alice,
      "PATCH",
      `${IN}/decisions/${handedOn.id}`,
      { outcome: "One was lent." },
    );
    expect(followed.outcome).toBe("One was lent.");
    expect(followed.revision).toBeUndefined();
    const taken = await send(bob, "POST", `${IN}/decisions/${handedOn.id}/answer`, {
      option: "2",
      revision: 0,
    });
    expect(taken.status).toBe(200);

    // An answer that names none is to whatever it asks, as from an older client.
    const unnamed = await raised("Buy a lamp?");
    await sendAs(restDecisionSchema, bob, "PATCH", `${IN}/decisions/${unnamed.id}`, {
      body: "Two.",
    });
    expect(
      (await send(alice, "POST", `${IN}/decisions/${unnamed.id}/answer`, { option: "1" })).status,
    ).toBe(200);
  });

  it("count every change of what is asked, those made at once among them (ADR-0055)", async () => {
    const asked = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${IN}/decisions`,
      { question: "How many?", options: [{ label: "Yes" }, { label: "No" }] },
      201,
    );
    const at = `${IN}/decisions/${asked.id}`;
    // Two that counted from one reading would write one number, and an answer to the first text
    // would be taken for the second.
    const written = await Promise.all(
      Array.from({ length: 12 }, (_, seats) =>
        sendAs(restDecisionSchema, bob, "PATCH", at, { body: `${seats} seats.` }),
      ),
    );
    expect(written.map((one) => one.revision ?? 0).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 12 }, (_, before) => before + 1),
    );
    expect((await readAs(restDecisionSchema, alice, at)).revision).toBe(12);
  });

  it("keep what was asked as it was once they are answered, and take what followed (ADR-0055)", async () => {
    const asked = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${IN}/decisions`,
      { question: "Buy a seat?", body: "One seat.", options: [{ label: "Yes" }, { label: "No" }] },
      201,
    );
    const at = `${IN}/decisions/${asked.id}`;
    // While it waits, whoever works in the project writes its context.
    const waiting = await sendAs(restDecisionSchema, bob, "PATCH", at, { body: "One, a month." });
    expect(waiting.body).toBe("One, a month.");
    expect((await send(bob, "POST", `${at}/answer`, { option: "1" })).status).toBe(200);
    // Answered, nobody does, whoever asked and whoever answered among them, and nothing of it is kept.
    for (const cookie of [alice, bob]) {
      const late = await send(cookie, "PATCH", at, { body: "Ten seats.", outcome: "Bought." });
      expect(late.status).toBe(409);
      expect(await late.json()).toMatchObject({
        error: { code: "decision.answered", message: expect.stringContaining("ask a new one") },
      });
    }
    expect(await readAs(restDecisionSchema, alice, at)).toMatchObject({
      body: "One, a month.",
      outcome: null,
    });
    // What followed is written then, beside the context as it stands.
    const grown = await sendAs(restDecisionSchema, bob, "PATCH", at, {
      body: "One, a month.",
      outcome: "Bought.",
    });
    expect(grown).toMatchObject({ body: "One, a month.", outcome: "Bought." });
  });

  it("name the agent an answer, what followed, a task and a goal came through, and nobody when the person did it themselves (ADR-0056)", async () => {
    const { token, secret } = await sendAs(
      restTokenCreatedSchema,
      alice,
      "POST",
      REST_ROUTES.tokens,
      { name: "the deputy" },
    );
    // A task written and a goal set through the agent name it; written on the pages, they name nobody.
    const written = await sendAs(restTaskSchema, bearer(secret), "POST", `${IN}/tasks`, {
      title: "Through the agent",
    });
    expect(written.agent).toBe("the deputy");
    expect(written.owner.login).toBe("Alice");
    expect((await createTask(alice, { title: "By hand" })).agent).toBeNull();
    const set = await sendAs(restGoalSchema, bearer(secret), "POST", `${IN}/goals`, {
      title: "Through the agent",
    });
    expect(set.agent).toBe("the deputy");
    expect(set.createdBy.login).toBe("Alice");
    expect(
      (await sendAs(restGoalSchema, alice, "POST", `${IN}/goals`, { title: "By hand" })).agent,
    ).toBeNull();
    // An answer written in the person's name through the agent names it beside them.
    const raised = await sendAs(restDecisionSchema, alice, "POST", `${IN}/decisions`, {
      question: "Through whom?",
      options: [{ label: "A" }, { label: "B" }],
    });
    const answered = await send(bearer(secret), "POST", `${IN}/decisions/${raised.id}/answer`, {
      option: "1",
    });
    expect(answered.status).toBe(200);
    const answer = restDecisionSchema.parse(await answered.json()).answer;
    expect(answer).toMatchObject({ option: "1", agent: "the deputy" });
    expect(answer?.by.login).toBe("Alice");
    // What followed names who wrote it, through what, and when; rewritten by hand, the person alone; cleared, nobody.
    const grown = await send(bearer(secret), "PATCH", `${IN}/decisions/${raised.id}`, {
      outcome: "It went well.",
    });
    expect(grown.status).toBe(200);
    const record = restDecisionSchema.parse(await grown.json());
    expect(record.outcomeBy?.login).toBe("Alice");
    expect(record.outcomeAgent).toBe("the deputy");
    expect(record.outcomeAt).not.toBeNull();
    const rewritten = await sendAs(
      restDecisionSchema,
      bob,
      "PATCH",
      `${IN}/decisions/${raised.id}`,
      { outcome: "Bob says so." },
    );
    expect(rewritten.outcomeBy?.login).toBe("bob");
    expect(rewritten.outcomeAgent).toBeNull();
    const cleared = await sendAs(restDecisionSchema, bob, "PATCH", `${IN}/decisions/${raised.id}`, {
      outcome: "",
    });
    expect(cleared).toMatchObject({
      outcome: null,
      outcomeBy: null,
      outcomeAgent: null,
      outcomeAt: null,
    });
    // The token goes, so that the tokens' own tests find what they expect.
    const gone = await send(alice, "DELETE", `${REST_ROUTES.tokens}/${token.id}`);
    expect(gone.status).toBe(204);
  });

  it("are answered in the person's own words as one more option marked theirs, with an option or own and never both", async () => {
    const decision = await sendAs(restDecisionSchema, alice, "POST", `${IN}/decisions`, {
      question: "Which colour?",
      options: [{ label: "Red" }, { label: "Blue" }],
    });
    const both = await send(bob, "POST", `${IN}/decisions/${decision.id}/answer`, {
      option: "1",
      own: "Green",
    });
    expect(both.status).toBe(400);
    expect(await errorOf(both)).toBe("request.invalid");
    const neither = await send(bob, "POST", `${IN}/decisions/${decision.id}/answer`, {
      note: "Hm.",
    });
    expect(await errorOf(neither)).toBe("request.invalid");
    const own = await sendAs(
      restDecisionSchema,
      bob,
      "POST",
      `${IN}/decisions/${decision.id}/answer`,
      {
        own: "  Green, as the brand is  ",
        note: "Neither fits.",
      },
      200,
    );
    expect(own.options).toEqual([
      { id: "1", label: "Red" },
      { id: "2", label: "Blue" },
      { id: "3", label: "Green, as the brand is", own: true },
    ]);
    expect(own.answer).toMatchObject({ option: "3", note: "Neither fits." });
    expect(own.answer?.by.login).toBe("bob");
    // The board hears the label, as for an option given; the record reads back the same.
    const events = await readAs(
      restEventsSchema,
      alice,
      `${IN}/events?after=0&decision=${decision.id}`,
    );
    expect(events.items.find((event) => event.kind === "decision.answered")?.data.option).toBe(
      "Green, as the brand is",
    );
    expect(
      (await readAs(restDecisionSchema, alice, `${IN}/decisions/${decision.id}`)).options.at(-1),
    ).toEqual({ id: "3", label: "Green, as the brand is", own: true });
  });

  it("carry the files put on them when raised, as one form, read back at the project's address (ADR-0055)", async () => {
    const png = tinyPng();
    const task = await createTask(alice, { title: "Choose a look" });
    const raise = (decision: unknown, files: Parameters<typeof formOf>[1]) =>
      send(
        alice,
        "POST",
        `${IN}/decisions`,
        formOf(decision === undefined ? {} : { decision }, files),
      );
    const raised = await raise(
      {
        question: "Which look?",
        body: "The first: ![the first](first.png)",
        options: [{ label: "The first" }, { label: "The second" }],
        taskId: task.id,
      },
      [
        { name: "first.png", type: "image/png", bytes: png },
        { name: "notes.txt", type: "text/plain", bytes: "a\n" },
      ],
    );
    expect(raised.status, await raised.clone().text()).toBe(201);
    const decision = restDecisionSchema.parse(await raised.json());
    expect(decision).toMatchObject({ question: "Which look?", taskId: task.id, answer: null });
    expect(decision.files?.map((attached) => attached.file)).toEqual([
      {
        name: "first.png",
        size: png.byteLength,
        contentType: "image/png",
        sha256: expect.any(String),
      },
      { name: "notes.txt", size: 2, contentType: "text/plain", sha256: expect.any(String) },
    ]);
    // Read back whole in the listing, and the bytes at the project's one address for files,
    // by anyone who may see the project; another project's address finds nothing.
    const listed = await readAs(restDecisionsSchema, bob, `${IN}/decisions?task=${task.id}`);
    expect(listed.items.map((item) => item.files)).toEqual([decision.files]);
    const [picture, notes] = decision.files ?? [];
    const bytes = await get(bob, `${IN}/files/${picture?.id}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers.get("content-type")).toBe("image/png");
    expect(bytes.headers.get("content-disposition")).toContain("inline");
    expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(png);
    expect(await (await get(bob, `${IN}/files/${notes?.id}`)).text()).toBe("a\n");
    expect((await get(alice, `${projectPath("docs")}/files/${picture?.id}`)).status).toBe(404);
    // The board is told once, with how many files came; a decision without files says nothing of them.
    const history = await readAs(restEventsSchema, alice, `${IN}/events?task=${task.id}`);
    const told = history.items.filter((event) => event.kind === "decision.raised");
    expect(told).toHaveLength(1);
    expect(told[0]?.data).toMatchObject({ question: "Which look?", files: 2 });
    const plain = await sendAs(restDecisionSchema, alice, "POST", `${IN}/decisions`, {
      question: "Plain?",
      options: [{ label: "a" }, { label: "b" }],
    });
    expect(plain.files).toEqual([]);
    // A form without its decision, an empty file, and too many files are refused whole.
    const options = [{ label: "a" }, { label: "b" }];
    const bare = await raise(undefined, [{ name: "x.png", type: "image/png", bytes: png }]);
    expect(bare.status).toBe(400);
    expect(await errorOf(bare)).toBe("request.invalid");
    const empty = await raise({ question: "Which?", options }, [
      { name: "empty.png", type: "image/png", bytes: new Uint8Array() },
    ]);
    expect(empty.status).toBe(400);
    const many = await raise(
      { question: "Which?", options },
      Array.from({ length: MAX_FILES_PER_DECISION + 1 }, (_, n) => ({
        name: `p${n}.png`,
        type: "image/png",
        bytes: png,
      })),
    );
    expect(many.status).toBe(400);
    expect(
      (await readAs(restDecisionsSchema, bob, `${IN}/decisions?task=${task.id}`)).items,
    ).toHaveLength(1);
  });

  it("carry the keys the raiser gave the options, answered back on the event for a program to read", async () => {
    const decision = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${IN}/decisions`,
      {
        question: "Approve the leave?",
        options: [
          { label: "Approve", key: "approve" },
          { label: "Reject", key: "reject" },
        ],
      },
      201,
    );
    expect(decision.options).toEqual([
      { id: "1", label: "Approve", key: "approve" },
      { id: "2", label: "Reject", key: "reject" },
    ]);
    const answered = await send(alice, "POST", `${IN}/decisions/${decision.id}/answer`, {
      option: "1",
    });
    expect(answered.status).toBe(200);
    const history = await readAs(restEventsSchema, alice, `${IN}/events?decision=${decision.id}`);
    expect(history.items.find((event) => event.kind === "decision.answered")?.data).toMatchObject({
      option: "Approve",
      optionKey: "approve",
    });
    // A key given twice, or a word that is not a key, is refused; an option may go without
    // one, and the person's own answer carries none.
    const twice = await send(alice, "POST", `${IN}/decisions`, {
      question: "Twice?",
      options: [
        { label: "a", key: "same" },
        { label: "b", key: "same" },
      ],
    });
    expect(twice.status).toBe(400);
    const odd = await send(alice, "POST", `${IN}/decisions`, {
      question: "Odd?",
      options: [{ label: "a", key: "Not A Key" }, { label: "b" }],
    });
    expect(odd.status).toBe(400);
    const mixed = await sendAs(restDecisionSchema, alice, "POST", `${IN}/decisions`, {
      question: "Some?",
      options: [{ label: "a", key: "first" }, { label: "b" }],
    });
    expect(mixed.options.map((option) => option.key)).toEqual(["first", undefined]);
    const own = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${IN}/decisions/${mixed.id}/answer`,
      { own: "Neither" },
    );
    expect(own.options.at(-1)).toEqual({ id: "3", label: "Neither", own: true });
    const ownTold = (
      await readAs(restEventsSchema, alice, `${IN}/events?decision=${mixed.id}`)
    ).items.find((event) => event.kind === "decision.answered");
    expect(ownTold?.data.option).toBe("Neither");
    expect(ownTold?.data.optionKey).toBeUndefined();
  });

  it("refuse one about a task that is nothing, too few options, and an id that is nothing", async () => {
    const orphan = await send(alice, "POST", `${IN}/decisions`, {
      question: "About nothing?",
      options: [{ label: "a" }, { label: "b" }],
      taskId: "0199c4d8-0000-7000-8000-000000000099",
    });
    expect(orphan.status).toBe(400);
    expect(await errorOf(orphan)).toBe("decision.invalid_task");
    const few = await send(alice, "POST", `${IN}/decisions`, {
      question: "Alone?",
      options: [{ label: "a" }],
    });
    expect(await errorOf(few)).toBe("request.invalid");
    expect((await get(alice, `${IN}/decisions/not-an-id`)).status).toBe(404);
    expect(
      (
        await send(alice, "POST", `${IN}/decisions/0199c4d8-0000-7000-8000-000000000099/answer`, {
          option: "1",
        })
      ).status,
    ).toBe(404);
  });
});

describe("categories", () => {
  it("are read by anyone, and made, changed and removed by an administrator, themselves or through their agent", async () => {
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
    });
    const on = apiOf(named);
    const admin = await named.signIn("alice");
    const asAdmin = (method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) =>
      on.send(admin, method, path, body);
    const listed = await readAs(restCategoriesSchema, bob, REST_ROUTES.categories);
    expect(listed.items.map((category) => category.key)).toEqual(
      expect.arrayContaining(["engineering", "product", "design"]),
    );
    const latest =
      (await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)).items.at(-1)?.id ??
      0;

    const made = await asAdmin("POST", REST_ROUTES.categories, {
      key: "research",
      name: "Research",
      color: "yellow",
    });
    expect(made.status).toBe(201);
    expect(restCategorySchema.parse(await made.json())).toMatchObject({
      key: "research",
      name: "Research",
      color: "yellow",
    });
    const taken = await asAdmin("POST", REST_ROUTES.categories, { key: "research", name: "x" });
    expect(taken.status).toBe(409);
    expect(await errorOf(taken)).toBe("category.key_taken");
    for (const body of [
      { key: "Research!", name: "x" },
      { key: "research", name: "" },
      { key: "ok", name: "x", color: "#ff0000" },
    ]) {
      const response = await asAdmin("POST", REST_ROUTES.categories, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await errorOf(response)).toBe("request.invalid");
    }
    // A member may not, a token may not, and nobody may from elsewhere.
    const byMember = await send(bob, "POST", REST_ROUTES.categories, { key: "ops", name: "Ops" });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const { secret } = restTokenCreatedSchema.parse(
      await (
        await asAdmin("POST", REST_ROUTES.tokens, { name: "an administrator's agent" })
      ).json(),
    );
    // An administrator's agent keeps them as the administrator does (ADR-0021).
    const byToken = await on.send(bearer(secret), "POST", REST_ROUTES.categories, {
      key: "by-agent",
      name: "By an agent",
    });
    expect(byToken.status).toBe(201);
    const byAgent = (
      await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)
    ).items.at(-1);
    expect(byAgent).toMatchObject({
      kind: "category.created",
      agent: "an administrator's agent",
      data: { key: "by-agent", name: "By an agent" },
    });
    const removedByToken = await on.send(
      bearer(secret),
      "DELETE",
      `${REST_ROUTES.categories}/by-agent`,
    );
    expect(removedByToken.status).toBe(204);
    const bobsSecret = await on.tokenOf(bob, "a member's agent");
    const byMembersToken = await on.send(bearer(bobsSecret), "POST", REST_ROUTES.categories, {
      key: "ops",
      name: "Ops",
    });
    expect(byMembersToken.status).toBe(403);
    expect(await errorOf(byMembersToken)).toBe("auth.forbidden");
    expect(
      (
        await on.send({ cookie: admin }, "POST", REST_ROUTES.categories, {
          key: "ops",
          name: "Ops",
        })
      ).status,
    ).toBe(403);

    const changed = await asAdmin("PATCH", `${REST_ROUTES.categories}/research`, {
      name: "Research and insight",
    });
    expect(changed.status).toBe(200);
    expect(restCategorySchema.parse(await changed.json()).name).toBe("Research and insight");
    // In use, it stays; moved out of, it goes; gone, it is not found.
    const task = await createTask(alice, { title: "Interview users", category: "research" });
    expect(task.category?.name).toBe("Research and insight");
    const inUse = await asAdmin("DELETE", `${REST_ROUTES.categories}/research`);
    expect(inUse.status).toBe(409);
    expect(await errorOf(inUse)).toBe("category.in_use");
    expect((await send(alice, "PATCH", `${IN}/tasks/${task.id}`, { category: null })).status).toBe(
      200,
    );
    // A goal sorted into it keeps it too (ADR-0026), until the goal is moved out.
    const aimed = await sendAs(restGoalSchema, alice, "POST", `${IN}/goals`, {
      title: "Research done",
      category: "research",
    });
    expect(aimed.category?.key).toBe("research");
    const stillInUse = await asAdmin("DELETE", `${REST_ROUTES.categories}/research`);
    expect(stillInUse.status).toBe(409);
    expect(await errorOf(stillInUse)).toBe("category.in_use");
    expect((await send(alice, "PATCH", `${IN}/goals/${aimed.id}`, { category: null })).status).toBe(
      200,
    );
    expect((await asAdmin("DELETE", `${REST_ROUTES.categories}/research`)).status).toBe(204);
    expect(
      (await readAs(restCategoriesSchema, bob, REST_ROUTES.categories)).items.some(
        (category) => category.key === "research",
      ),
    ).toBe(false);
    for (const key of ["research", "Not-A-Key", "nothing"]) {
      const response = await asAdmin("PATCH", `${REST_ROUTES.categories}/${key}`, { name: "x" });
      expect(response.status, key).toBe(404);
      expect(await errorOf(response)).toBe("category.not_found");
    }
    const since = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=${latest}`);
    expect(since.items.map((event) => [event.kind, event.data])).toEqual([
      ["category.created", { key: "research", name: "Research" }],
      ["category.created", { key: "by-agent", name: "By an agent" }],
      ["category.removed", { key: "by-agent", name: "By an agent" }],
      ["category.updated", { key: "research", name: "Research and insight", fields: ["name"] }],
      ["category.removed", { key: "research", name: "Research and insight" }],
    ]);
    await named.close();
  });
});

describe("the discussion on a task", () => {
  const png = tinyPng();
  const form = (body: string, files: Parameters<typeof formOf>[1]) => formOf({ body }, files);

  it("is written by people as JSON and by agents with files as one form, read oldest first, and told to the board", async () => {
    const task = await createTask(alice, { title: "Draw the new board", state: "ready" });
    const at = `${IN}/tasks/${task.id}/comments`;
    // A person says a word, from the pages.
    const first = await sendAs(
      restCommentSchema,
      alice,
      "POST",
      at,
      { body: "Which screen did you mean?" },
      201,
    );
    expect(first).toMatchObject({
      taskId: task.id,
      agent: null,
      body: "Which screen did you mean?",
      files: [],
    });
    expect(first.author.login).toBe("Alice");
    // An agent answers with a picture and a log, in one request; the form may name the task by its number.
    const { secret } = await sendAs(
      restTokenCreatedSchema,
      bob,
      "POST",
      REST_ROUTES.tokens,
      { name: "Codex on the laptop" },
      201,
    );
    const auth = bearer(secret);
    const second = await sendAs(
      restCommentSchema,
      auth,
      "POST",
      `${IN}/tasks/${task.number}/comments`,
      form("This one: ![the board](board.png)", [
        { name: "board.png", type: "image/png", bytes: png },
        { name: "run.log", type: "text/plain", bytes: "ok\n" },
      ]),
      201,
    );
    expect(second.author.login).toBe("bob");
    expect(second.agent).toBe("Codex on the laptop");
    expect(second.files.map((file) => file.file)).toEqual([
      {
        name: "board.png",
        size: png.byteLength,
        contentType: "image/png",
        sha256: expect.any(String),
      },
      { name: "run.log", size: 3, contentType: "text/plain", sha256: expect.any(String) },
    ]);
    // A picture alone says enough; words alone do; neither does not.
    const pictured = await send(
      auth,
      "POST",
      at,
      form("", [{ name: "more.png", type: "image/png", bytes: png }]),
    );
    expect(pictured.status).toBe(201);
    const silent = await send(auth, "POST", at, form("   ", []));
    expect(silent.status).toBe(400);
    expect(await errorOf(silent)).toBe("comment.empty");
    const blank = await send(alice, "POST", at, { body: "" });
    expect(blank.status).toBe(400);
    expect(await errorOf(blank)).toBe("comment.empty");
    // Read back oldest first, whole, by anyone who may see the project; by the task's number too.
    const listed = await readAs(restCommentsSchema, bob, at);
    expect(listed.items.map((comment) => comment.id)).toEqual([
      first.id,
      second.id,
      restCommentSchema.parse(await pictured.json()).id,
    ]);
    expect(
      (await readAs(restCommentsSchema, bob, `${IN}/tasks/${task.number}/comments`)).items,
    ).toHaveLength(3);
    // The files are read at the project's one address for files, as a run's are.
    const [picture, log] = second.files;
    const bytes = await get(alice, `${IN}/files/${picture?.id}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers.get("content-type")).toBe("image/png");
    expect(bytes.headers.get("content-disposition")).toContain("inline");
    expect(bytes.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(png);
    expect(await (await get(alice, `${IN}/files/${log?.id}`)).text()).toBe("ok\n");
    // Another project's file, or nothing, is not found.
    expect((await get(alice, `${projectPath("docs")}/files/${picture?.id}`)).status).toBe(404);
    expect((await get(alice, `${IN}/files/0199c4d8-0000-7000-8000-000000000000`)).status).toBe(404);
    // The board is told once per comment, with the first words and how many files came.
    const history = await readAs(restEventsSchema, alice, `${IN}/events?task=${task.id}`);
    const commented = history.items.filter((event) => event.kind === "task.commented");
    expect(commented).toHaveLength(3);
    expect(commented[1]).toMatchObject({
      agent: "Codex on the laptop",
      data: {
        number: task.number,
        title: "Draw the new board",
        excerpt: "This one: the board",
        files: 2,
      },
    });
    expect(commented[1]?.actor?.login).toBe("bob");
    // A task of another project, or none, has no discussion to read or write.
    expect((await get(alice, `${projectPath("docs")}/tasks/${task.id}/comments`)).status).toBe(404);
    expect(
      (
        await send(alice, "POST", `${IN}/tasks/0199c4d8-0000-7000-8000-000000000000/comments`, {
          body: "x",
        })
      ).status,
    ).toBe(404);
  });

  it("keeps a picture joined from several, and says of a character nobody sees which it is and where (ADR-0358)", async () => {
    const task = await createTask(alice, { title: "Invite the families" });
    const at = `${IN}/tasks/${task.id}/comments`;
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const said = `Bring them all ${family}\nand fly \u{1F3F3}\uFE0F\u200D\u{1F308}`;
    await sendAs(restCommentSchema, alice, "POST", at, { body: said }, 201);
    expect((await readAs(restCommentsSchema, bob, at)).items[0]?.body).toBe(said);
    // Refused by its name and its place, as a reader counts: in words, and as they are.
    const refused = await send(alice, "POST", at, { body: `Hello\n${family} pay\u200Dpal` });
    expect(refused.status).toBe(400);
    expect(restErrorSchema.parse(await refused.json())).toEqual({
      error: {
        code: "request.invalid",
        message: "body: holds a character that does not show, U+200D, at character 5 of line 2",
        character: { codePoint: "U+200D", line: 2, at: 5, field: "body" },
      },
    });
    // A title is compared with others, and takes no joiner.
    const titled = await send(alice, "PATCH", `${IN}/tasks/${task.id}`, { title: `Us ${family}` });
    expect(restErrorSchema.parse(await titled.json()).error).toMatchObject({
      message: "title: holds a character that does not show, U+200D, at character 4",
      character: { codePoint: "U+200D", line: 1, at: 4, field: "title" },
    });
    // A file's name takes none either, and is told from the text beside it.
    const form = new FormData();
    form.append("body", "See the picture.");
    form.append("file", new File(["one"], `${family}.txt`, { type: "text/plain" }));
    const named = await send(alice, "POST", at, form);
    expect(named.status).toBe(400);
    expect(restErrorSchema.parse(await named.json()).error.character).toEqual({
      ...{ codePoint: "U+200D", line: 1, at: 1 },
      field: "file.name",
    });
    // Any other refusal names none.
    const empty = await send(alice, "POST", at, { body: "" });
    expect(restErrorSchema.parse(await empty.json()).error).not.toHaveProperty("character");
  });

  it("keeps a comment whose first words end within a picture where the feed cuts them", async () => {
    const task = await createTask(alice, { title: "Tell the feed" });
    const at = `${IN}/tasks/${task.id}/comments`;
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    for (const before of [138, 137, 136, 135]) {
      const body = `${"x".repeat(before)}${family} and more`;
      await sendAs(restCommentSchema, alice, "POST", at, { body }, 201);
      const history = await readAs(restEventsSchema, alice, `${IN}/events?task=${task.id}`);
      expect(history.items.at(-1)?.data.excerpt, String(before)).toBe(`${"x".repeat(before)}…`);
    }
  });

  it("reads what was written before a rule as it stands, and asks for the character only where it is written again", async () => {
    const task = await createTask(alice, { title: "Written before" });
    const hidden = `Ship it.\u{E0067}\u{E006F}`;
    await drizzleOf(h.database)
      .update(tasks)
      .set({ title: hidden, body: hidden })
      .where(eq(tasks.id, task.id));
    const at = `${IN}/tasks/${task.id}`;
    expect(await readAs(restTaskSchema, bob, at)).toMatchObject({ title: hidden, body: hidden });
    // A change of anything else goes through, and leaves it.
    expect((await send(alice, "PATCH", at, { priority: "high" })).status).toBe(200);
    const again = await send(alice, "PATCH", at, { body: `${hidden} Now.` });
    expect(restErrorSchema.parse(await again.json()).error.character).toEqual({
      codePoint: "U+E0067",
      line: 1,
      at: 8,
      field: "body",
    });
  });

  it("refuses a form with too many files, an empty file, or one over the limit, keeping nothing of it", async () => {
    const task = await createTask(alice, { title: "Hold the line" });
    const at = `${IN}/tasks/${task.id}/comments`;
    const post = (body: FormData) => send(alice, "POST", at, body);
    const many = await post(
      form(
        "all of them",
        Array.from({ length: MAX_FILES_PER_COMMENT + 1 }, (_, n) => ({
          name: `${n}.png`,
          type: "image/png",
          bytes: png,
        })),
      ),
    );
    expect(many.status).toBe(400);
    expect(await errorOf(many)).toBe("comment.too_many_files");
    const empty = await post(
      form("one is empty", [{ name: "nothing.png", type: "image/png", bytes: new Uint8Array() }]),
    );
    expect(empty.status).toBe(400);
    const heavy = await post(
      form("too heavy", [
        {
          name: "big.bin",
          type: "application/octet-stream",
          bytes: new Uint8Array(MAX_FILE_BYTES + 1),
        },
      ]),
    );
    expect(heavy.status).toBe(413);
    expect(await errorOf(heavy)).toBe("request.too_large");
    const named = await post(
      form("a path, not a name", [{ name: "../up.png", type: "image/png", bytes: png }]),
    );
    expect(named.status).toBe(400);
    expect((await readAs(restCommentsSchema, alice, at)).items).toEqual([]);
  });
});
