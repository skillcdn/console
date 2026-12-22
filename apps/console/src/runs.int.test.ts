import { createHash } from "node:crypto";
import {
  MAX_FILE_BYTES,
  projectPath,
  REST_ROUTES,
  reportCountOf,
  restDecisionSchema,
  restErrorSchema,
  restEventsSchema,
  restRunBriefsSchema,
  restRunSchema,
  restRunsSchema,
  restTaskBriefsSchema,
  restTaskSchema,
  restTasksSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// An agent at work through the REST API, as the command line drives it: with a token and no
// origin, as its person, in a project.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let bob: string;
let aliceToken: string;
/** The project the tests work in, open to the workspace, under its key. */
const IN = projectPath("web");

const JSON_HEADERS = { "content-type": "application/json" };

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider()],
    live: true,
    feed: { heartbeatMs: 200, pollMs: 60_000 },
    // How long a read that waits is held: long enough that the answer written below lands
    // within it on a machine busy with the whole check, where at 400 milliseconds the read came
    // back empty-handed first.
    agents: { waitMs: 1500 },
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  aliceToken = await tokenFor(h, alice, "Claude Code on the laptop");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

async function tokenFor(on: Harness, cookie: string, name: string): Promise<string> {
  const made = await on.request(REST_ROUTES.tokens, {
    method: "POST",
    headers: { cookie, origin: SIGN_IN_URL, ...JSON_HEADERS },
    body: JSON.stringify({ name }),
  });
  expect(made.status).toBe(201);
  return restTokenCreatedSchema.parse(await made.json()).secret;
}

/** A request from a person's browser, on the console's own pages. */
const asPerson = (cookie: string, method: "GET" | "POST", path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { cookie, origin: SIGN_IN_URL, ...(body === undefined ? {} : JSON_HEADERS) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** A request from an agent: its token, no origin, as the command line sends one. */
const asAgent = (token: string, method: "GET" | "POST", path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : JSON_HEADERS) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;

async function writeTask(cookie: string, body: unknown, at = IN) {
  const written = await asPerson(cookie, "POST", `${at}/tasks`, body);
  expect(written.status).toBe(201);
  return restTaskSchema.parse(await written.json());
}

const readTask = async (ref: string) =>
  restTaskSchema.parse(await (await asAgent(aliceToken, "GET", `${IN}/tasks/${ref}`)).json());
const readRun = async (id: string) =>
  restRunSchema.parse(await (await asAgent(aliceToken, "GET", `${IN}/runs/${id}`)).json());
const startRun = async (token: string, taskId: string, at = IN) => {
  const taken = await asAgent(token, "POST", `${at}/runs`, { taskId });
  expect(taken.status).toBe(201);
  return restRunSchema.parse(await taken.json());
};

describe("runs", () => {
  it("begin when an agent takes a task, carry what it reports and hands in, wait for a decision, and end", async () => {
    const nothing = await asAgent(aliceToken, "GET", `${IN}/tasks`);
    expect(restTasksSchema.parse(await nothing.json()).items).toEqual([]);

    // A person writes a task; the agent reads it by its number, as people say it.
    const task = await writeTask(bob, {
      title: "Fix the parser",
      body: "It fails on empty input.",
      state: "ready",
    });
    expect(await readTask(String(task.number))).toMatchObject({
      id: task.id,
      body: "It fails on empty input.",
    });
    expect((await asAgent(aliceToken, "GET", `${IN}/tasks/999999`)).status).toBe(404);

    // The agent takes it, called what Alice called its token: the task is hers and at work.
    const run = await startRun(aliceToken, task.id);
    expect(run).toMatchObject({
      status: "running",
      agent: "Claude Code on the laptop",
      taskId: task.id,
      taskNumber: task.number,
      reports: [],
      artifacts: [],
      waitingFor: null,
    });
    expect(run.person.login).toBe("Alice");
    const atWork = await readTask(task.id);
    expect(atWork).toMatchObject({ state: "in_progress", openRuns: 1 });
    expect(atWork.workers.map((worker) => worker.login)).toEqual(["Alice"]);
    expect(run.lastHeardAt).toBe(run.startedAt);

    // It reports and hands in; a report says something, and only https is handed in.
    const reported = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/reports`, {
      body: "# Found it\n\nThe parser trusts its input.",
    });
    expect(reported.status).toBe(201);
    expect(restRunSchema.parse(await reported.json()).reports).toHaveLength(1);
    const silent = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/reports`, {
      body: "  \n",
    });
    expect(silent.status).toBe(400);
    const handed = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/artifacts`, {
      url: "https://github.com/acme/app/pull/3",
      label: "the fix",
    });
    expect(handed.status).toBe(201);
    expect(restRunSchema.parse(await handed.json()).artifacts[0]).toMatchObject({
      url: "https://github.com/acme/app/pull/3",
      label: "the fix",
    });
    const insecure = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/artifacts`, {
      url: "http://insecure.test/x",
    });
    expect(insecure.status).toBe(400);
    expect(await errorOf(insecure)).toBe("request.invalid");

    // It asks: the decision is about the run's task, and the run waits.
    const asked = await asAgent(aliceToken, "POST", `${IN}/decisions`, {
      question: "Keep the old behaviour?",
      body: "Both are defensible.",
      options: [{ label: "Keep it" }, { label: "Change it" }],
      runId: run.id,
    });
    expect(asked.status).toBe(201);
    const decision = restDecisionSchema.parse(await asked.json());
    expect(decision).toMatchObject({
      taskId: task.id,
      taskNumber: task.number,
      run: { id: run.id, agent: "Claude Code on the laptop" },
      answer: null,
    });
    expect(await readRun(run.id)).toMatchObject({ status: "waiting", waitingFor: decision.id });

    // A read that waits comes back when the server's while is over, the decision still waiting,
    // and at once when a person answers on the board meanwhile.
    const began = Date.now();
    const stillWaiting = await asAgent(aliceToken, "GET", `${IN}/decisions/${decision.id}?wait=30`);
    expect(stillWaiting.status).toBe(200);
    expect(restDecisionSchema.parse(await stillWaiting.json()).answer).toBeNull();
    expect(Date.now() - began).toBeGreaterThanOrEqual(1200);
    const pending = asAgent(aliceToken, "GET", `${IN}/decisions/${decision.id}?wait=30`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const answered = await asPerson(bob, "POST", `${IN}/decisions/${decision.id}/answer`, {
      option: "2",
      note: "Change it, carefully.",
    });
    expect(answered.status).toBe(200);
    const outcome = restDecisionSchema.parse(await (await pending).json());
    expect(outcome.answer).toMatchObject({ option: "2", note: "Change it, carefully." });
    expect(outcome.answer?.by.login).toBe("bob");
    // Answered on the board by the person, not through an agent (ADR-0056).
    expect(outcome.answer?.agent).toBeNull();
    expect(await readRun(run.id)).toMatchObject({ status: "running", waitingFor: null });
    expect((await asAgent(aliceToken, "GET", `${IN}/decisions/${decision.id}?wait=x`)).status).toBe(
      400,
    );

    // It finishes: the task goes up for review, and the run takes nothing more.
    const finished = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/end`, {
      status: "finished",
      summary: "Done: the parser refuses empty input.",
    });
    expect(finished.status).toBe(200);
    expect(restRunSchema.parse(await finished.json())).toMatchObject({
      status: "finished",
      summary: "Done: the parser refuses empty input.",
      endedAt: expect.any(String),
    });
    expect(await readTask(task.id)).toMatchObject({ state: "in_review", openRuns: 0 });
    const late = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/reports`, {
      body: "late",
    });
    expect(late.status).toBe(409);
    expect(await errorOf(late)).toBe("run.over");
    const onTask = restRunsSchema.parse(
      await (await asAgent(aliceToken, "GET", `${IN}/runs?task=${task.id}`)).json(),
    );
    expect(onTask.items.map((item) => item.id)).toEqual([run.id]);

    // The board was told of all of it: as Alice, through the agent, the move its end made of
    // the task among it; and the task's history says so for what the run did to the task itself.
    const events = restEventsSchema.parse(
      await (await asPerson(bob, "GET", `${IN}/events?run=${run.id}`)).json(),
    );
    expect(events.items.map((event) => event.kind)).toEqual([
      "run.started",
      "run.reported",
      "run.handed_in",
      "decision.raised",
      "decision.answered",
      "run.ended",
      "task.moved",
    ]);
    expect(events.items.find((event) => event.kind === "run.reported")?.data).toMatchObject({
      agent: "Claude Code on the laptop",
      excerpt: "Found it",
    });
    expect(
      events.items
        .filter((event) => event.kind !== "decision.answered")
        .every(
          (event) => event.actor?.login === "Alice" && event.agent === "Claude Code on the laptop",
        ),
    ).toBe(true);
    expect(events.items.find((event) => event.kind === "decision.answered")).toMatchObject({
      agent: null,
    });
    const history = restEventsSchema.parse(
      await (await asPerson(bob, "GET", `${IN}/events?task=${task.id}`)).json(),
    );
    expect(history.items.map((event) => [event.kind, event.agent])).toEqual([
      ["task.created", null],
      ["run.started", "Claude Code on the laptop"],
      ["task.moved", "Claude Code on the laptop"],
      ["task.updated", "Claude Code on the laptop"],
      ["run.reported", "Claude Code on the laptop"],
      ["run.handed_in", "Claude Code on the laptop"],
      ["decision.raised", "Claude Code on the laptop"],
      ["decision.answered", null],
      ["run.ended", "Claude Code on the laptop"],
      ["task.moved", "Claude Code on the laptop"],
    ]);
  });

  it("are listed by task, open or over, and as one's own: a person's, or those begun with one token", async () => {
    const task = await writeTask(alice, { title: "Write the docs" });
    const other = await writeTask(alice, { title: "Write the tests" });
    const codex = await tokenFor(h, alice, "Codex");
    const mine = await startRun(aliceToken, task.id);
    const theirs = await startRun(codex, other.id);
    const list = async (token: string, query: string) =>
      restRunsSchema
        .parse(await (await asAgent(token, "GET", `${IN}/runs${query}`)).json())
        .items.map((item) => item.id);
    expect(await list(aliceToken, "?open=true&mine=true")).toEqual([mine.id]);
    expect(await list(codex, "?open=true&mine=true")).toEqual([theirs.id]);
    // On a session, one's own runs are all those for the person.
    const ofAlice = restRunsSchema.parse(
      await (await asPerson(alice, "GET", `${IN}/runs?mine=true&open=true`)).json(),
    );
    expect(ofAlice.items.map((item) => item.id).sort()).toEqual([mine.id, theirs.id].sort());
    expect(
      restRunsSchema.parse(await (await asPerson(bob, "GET", `${IN}/runs?mine=true`)).json()).items,
    ).toEqual([]);
    // By the person they are for, whichever token asks and whichever began them; not with `mine`.
    const forAlice = `person=${mine.person.id}`;
    expect(await list(codex, `?open=true&${forAlice}`)).toEqual([theirs.id, mine.id]);
    expect(await list(codex, `?person=${task.id}`)).toEqual([]);
    for (const refused of [`${forAlice}&mine=true`, "person=alice"]) {
      expect((await asAgent(codex, "GET", `${IN}/runs?${refused}`)).status, refused).toBe(400);
    }
    const failed = await asAgent(codex, "POST", `${IN}/runs/${theirs.id}/end`, {
      status: "failed",
      summary: "Could not.",
    });
    expect(failed.status).toBe(200);
    expect(await list(codex, "?open=true&mine=true")).toEqual([]);
    expect(await list(codex, "?open=false&mine=true")).toEqual([theirs.id]);
    expect((await asAgent(codex, "GET", `${IN}/runs?open=maybe`)).status).toBe(400);
    expect(
      (await asAgent(aliceToken, "POST", `${IN}/runs/${mine.id}/end`, { status: "abandoned" }))
        .status,
    ).toBe(200);
  });

  it("are listed in the brief form without their reports, counted, as the tasks are without their bodies", async () => {
    // A project of its own, so that the lists hold what is written here and nothing else.
    await h.project(alice, { key: "brief", name: "Lists in brief", visibility: "workspace" });
    const AT = projectPath("brief");
    const body = `## What\n\n${"A paragraph of what is to be done, as a task says it. ".repeat(40)}`;
    const said = "What was found and done, as an agent reports it while it works. ".repeat(12);
    const taken: { taskId: string; runId: string }[] = [];
    for (const title of ["One", "Two", "Three"]) {
      const task = await writeTask(alice, { title, body }, AT);
      const run = await startRun(aliceToken, task.id, AT);
      taken.push({ taskId: task.id, runId: run.id });
    }
    // Two reports on the first run, one on the second, none on the third.
    for (const runId of [taken[0]?.runId, taken[0]?.runId, taken[1]?.runId]) {
      const reported = await asAgent(aliceToken, "POST", `${AT}/runs/${runId}/reports`, {
        body: said,
      });
      expect(reported.status).toBe(201);
    }
    const read = async (path: string) => {
      const answered = await asAgent(aliceToken, "GET", path);
      expect(answered.status).toBe(200);
      const text = await answered.text();
      return { json: JSON.parse(text) as unknown, bytes: text.length };
    };

    const whole = await read(`${AT}/runs`);
    const brief = await read(`${AT}/runs?brief=true`);
    const runsWhole = restRunsSchema.parse(whole.json);
    const runsBrief = restRunBriefsSchema.parse(brief.json);
    // The same runs in the same order, each without its reports and with their count.
    expect(runsBrief.more).toBe(runsWhole.more);
    expect(runsBrief.items).toEqual(
      runsWhole.items.map(({ reports, ...run }) => ({ ...run, reportCount: reports.length })),
    );
    expect(Object.fromEntries(runsBrief.items.map((run) => [run.id, reportCountOf(run)]))).toEqual({
      [taken[0]?.runId ?? ""]: 2,
      [taken[1]?.runId ?? ""]: 1,
      [taken[2]?.runId ?? ""]: 0,
    });
    for (const item of (brief.json as { items: object[] }).items) {
      expect(item).not.toHaveProperty("reports");
    }
    expect(brief.bytes).toBeLessThan(whole.bytes);
    // What a console from before the brief form answers, the run whole, reads as the brief
    // form too, its reports counted by whoever reads it.
    expect(restRunBriefsSchema.parse(whole.json).items.map(reportCountOf)).toEqual(
      runsWhole.items.map((run) => run.reports.length),
    );
    // The filters and the pages narrow the brief form as they do the whole.
    const one = restRunBriefsSchema.parse(
      (await read(`${AT}/runs?brief=true&task=${taken[0]?.taskId}&limit=1`)).json,
    );
    expect(one.items.map((run) => run.id)).toEqual([taken[0]?.runId]);
    expect(restRunsSchema.parse((await read(`${AT}/runs?brief=false`)).json).items).toEqual(
      runsWhole.items,
    );
    expect((await asAgent(aliceToken, "GET", `${AT}/runs?brief=yes`)).status).toBe(400);

    const tasksWhole = await read(`${AT}/tasks`);
    const tasksBrief = await read(`${AT}/tasks?brief=true`);
    const full = restTasksSchema.parse(tasksWhole.json);
    expect(restTaskBriefsSchema.parse(tasksBrief.json).items).toEqual(
      full.items.map(({ body: _body, ...task }) => task),
    );
    for (const item of (tasksBrief.json as { items: object[] }).items) {
      expect(item).not.toHaveProperty("body");
    }
    expect(full.items.every((task) => task.body === body)).toBe(true);
    expect(tasksBrief.bytes).toBeLessThan(tasksWhole.bytes);
    // The whole form, read as the brief one: the bodies are let go, and nothing else differs.
    expect(restTaskBriefsSchema.parse(tasksWhole.json)).toEqual(
      restTaskBriefsSchema.parse(tasksBrief.json),
    );
    expect((await asAgent(aliceToken, "GET", `${AT}/tasks?brief=yes`)).status).toBe(400);
  });

  it("keep a run to its agent and its project, refuse a closed task and a decision from another's run, and let a person give up on one", async () => {
    const bobToken = await tokenFor(h, bob, "Bob's agent");
    const task = await writeTask(alice, { title: "Write the changelog" });
    const run = await startRun(aliceToken, task.id);
    const notYours = await asAgent(bobToken, "POST", `${IN}/runs/${run.id}/reports`, {
      body: "mine?",
    });
    expect(notYours.status).toBe(403);
    expect(await errorOf(notYours)).toBe("run.not_yours");
    const notYourAsk = await asAgent(bobToken, "POST", `${IN}/decisions`, {
      question: "May I?",
      options: [{ label: "a" }, { label: "b" }],
      runId: run.id,
    });
    expect(notYourAsk.status).toBe(400);
    expect(await errorOf(notYourAsk)).toBe("decision.invalid_run");
    // Reading is everyone's in the project; another project does not find the run at all.
    expect((await asAgent(bobToken, "GET", `${IN}/runs/${run.id}`)).status).toBe(200);
    await h.project(alice, { key: "docs", name: "The docs", visibility: "workspace" });
    expect((await asAgent(bobToken, "GET", `${projectPath("docs")}/runs/${run.id}`)).status).toBe(
      404,
    );
    const elsewhere = await asAgent(
      aliceToken,
      "POST",
      `${projectPath("docs")}/runs/${run.id}/reports`,
      {
        body: "from the wrong project",
      },
    );
    expect(elsewhere.status).toBe(404);
    expect(await errorOf(elsewhere)).toBe("run.not_found");
    // A task of one project cannot be taken from another.
    const crossed = await asAgent(aliceToken, "POST", `${projectPath("docs")}/runs`, {
      taskId: task.id,
    });
    expect(crossed.status).toBe(404);
    expect(await errorOf(crossed)).toBe("run.task_not_found");

    const closed = await writeTask(alice, { title: "Old news", state: "done" });
    const refused = await asAgent(aliceToken, "POST", `${IN}/runs`, { taskId: closed.id });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("run.task_closed");
    const nowhere = await asAgent(aliceToken, "POST", `${IN}/runs`, {
      taskId: "0199c4d8-0000-7000-8000-000000000099",
    });
    expect(nowhere.status).toBe(404);
    expect(await errorOf(nowhere)).toBe("run.task_not_found");
    const tooLong = await asAgent(aliceToken, "POST", `${IN}/runs`, {
      taskId: task.id,
      agent: "x".repeat(500),
    });
    expect(tooLong.status).toBe(400);
    expect(
      (await asAgent(aliceToken, "POST", `${IN}/runs/not-a-run/reports`, { body: "x" })).status,
    ).toBe(404);

    // A person gives up on a run that will not come back: the one it is for, or anyone's as an
    // owner of the project, signed in or through their agent (ADR-0021); a member never on another's.
    const giveUp = (cookie: string, id: string) =>
      asPerson(cookie, "POST", `${IN}/runs/${id}/end`, { status: "abandoned" });
    const byBob = await giveUp(bob, run.id);
    expect(byBob.status).toBe(403);
    expect(await errorOf(byBob)).toBe("run.not_yours");
    const byAlice = await giveUp(alice, run.id);
    expect(byAlice.status).toBe(200);
    expect(restRunSchema.parse(await byAlice.json())).toMatchObject({
      status: "abandoned",
      endedAt: expect.any(String),
    });
    expect((await giveUp(alice, run.id)).status).toBe(409);
    // Given up, the task is back as the take found it: written with no state, an idea (ADR-0114).
    expect((await readTask(task.id)).state).toBe("idea");
    // Giving up is the person's own doing, not an agent's: the event names no agent.
    const ended = restEventsSchema
      .parse(await (await asPerson(bob, "GET", `${IN}/events?run=${run.id}`)).json())
      .items.find((event) => event.kind === "run.ended");
    expect(ended).toMatchObject({ agent: null, data: { status: "abandoned" } });
    expect(ended?.actor?.login).toBe("Alice");

    // An administrator owns every project, and so may give up on anyone's run there: signed in,
    // or through their agent, which is then named on it.
    const named = createHarness(testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
    });
    const carol = await named.signIn("carol");
    const carolToken = await tokenFor(named, carol, "Carol's agent");
    const second = await startRun(aliceToken, task.id);
    const byAdminToken = await asAgent(carolToken, "POST", `${IN}/runs/${second.id}/end`, {
      status: "abandoned",
    });
    expect(byAdminToken.status).toBe(200);
    expect(restRunSchema.parse(await byAdminToken.json()).status).toBe("abandoned");
    const takenOver = restEventsSchema
      .parse(await (await asPerson(bob, "GET", `${IN}/events?run=${second.id}`)).json())
      .items.find((event) => event.kind === "run.ended");
    expect(takenOver).toMatchObject({ agent: "Carol's agent", data: { status: "abandoned" } });
    const third = await startRun(aliceToken, task.id);
    const byAdmin = await named.request(`${IN}/runs/${third.id}/end`, {
      method: "POST",
      headers: { cookie: carol, origin: SIGN_IN_URL, ...JSON_HEADERS },
      body: JSON.stringify({ status: "abandoned" }),
    });
    expect(byAdmin.status).toBe(200);
    await named.close();
  });

  it("carry files handed in, which the console keeps and whoever may see the project reads back", async () => {
    const task = await writeTask(alice, { title: "Write the report" });
    const run = await startRun(aliceToken, task.id);
    const content = '# The report\n\nAll of it, <with> "quotes".\n';
    const bytes = new TextEncoder().encode(content);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const upload = (
      token: string,
      runId: string,
      file: { name: string; type?: string; bytes?: Uint8Array } | undefined,
      label?: string,
      at = IN,
    ) => {
      const form = new FormData();
      if (file !== undefined) {
        form.set(
          "file",
          new File([new Uint8Array(file.bytes ?? bytes)], file.name, { type: file.type ?? "" }),
          file.name,
        );
      }
      if (label !== undefined) {
        form.set("label", label);
      }
      return h.request(`${at}/runs/${runId}/files`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: form,
      });
    };

    // A file is handed in as the parts of a form: the bytes under their hash, the rest on the run.
    const handed = await upload(
      aliceToken,
      run.id,
      { name: "report <final>.md", type: "text/markdown; charset=utf-8" },
      "the report",
    );
    expect(handed.status).toBe(201);
    const [artifact] = restRunSchema.parse(await handed.json()).artifacts;
    expect(artifact).toMatchObject({
      kind: "file",
      url: null,
      label: "the report",
      file: {
        name: "report <final>.md",
        size: bytes.byteLength,
        contentType: "text/markdown",
        sha256,
      },
    });
    const id = artifact?.id ?? "";

    // Read back by the agent and by any person of the project, as it was, shown in place for a
    // kind a browser may show, and never sniffed; and not through another project.
    const byAgent = await asAgent(aliceToken, "GET", `${IN}/files/${id}`);
    expect(byAgent.status).toBe(200);
    expect(await byAgent.text()).toBe(content);
    expect(byAgent.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(byAgent.headers.get("content-length")).toBe(String(bytes.byteLength));
    expect(byAgent.headers.get("content-disposition")).toBe(
      "inline; filename=\"report <final>.md\"; filename*=UTF-8''report%20%3Cfinal%3E.md",
    );
    expect(byAgent.headers.get("x-content-type-options")).toBe("nosniff");
    expect(byAgent.headers.get("content-security-policy")).toContain("sandbox");
    expect(byAgent.headers.get("cache-control")).toBe("no-store");
    const byPerson = await h.request(`${IN}/files/${id}`, { headers: { cookie: bob } });
    expect(byPerson.status).toBe(200);
    expect(await byPerson.text()).toBe(content);
    expect((await h.request(`${IN}/files/${id}`)).status).toBe(401);
    expect((await asAgent(aliceToken, "GET", `${projectPath("docs")}/files/${id}`)).status).toBe(
      404,
    );

    // A kind a browser might run is handed over as bytes, to be saved; the same bytes handed in
    // again are kept once; a file without a label is called by its name on the board.
    const page = await upload(aliceToken, run.id, { name: "page.html", type: "text/html" });
    expect(page.status).toBe(201);
    const [, html] = restRunSchema.parse(await page.json()).artifacts;
    expect(html?.file).toMatchObject({ contentType: "text/html", sha256 });
    const asBytes = await asAgent(aliceToken, "GET", `${IN}/files/${html?.id ?? ""}`);
    expect(asBytes.headers.get("content-type")).toBe("application/octet-stream");
    expect(asBytes.headers.get("content-disposition")).toMatch(
      /^attachment; filename="page\.html"/,
    );
    expect(await asBytes.text()).toBe(content);
    const untyped = await upload(aliceToken, run.id, {
      name: "data.bin",
      bytes: new Uint8Array([0, 1, 2, 255]),
    });
    expect(restRunSchema.parse(await untyped.json()).artifacts[2]?.file).toMatchObject({
      contentType: "application/octet-stream",
      size: 4,
    });
    const events = restEventsSchema.parse(
      await (await asPerson(bob, "GET", `${IN}/events?run=${run.id}`)).json(),
    );
    expect(
      events.items
        .filter((event) => event.kind === "run.handed_in")
        .map((event) => event.data.label),
    ).toEqual(["the report", "page.html", "data.bin"]);

    // What is refused: no file, an empty one, a name that is a path, one over the limit, a file
    // on another's run, a file on a run of another project, and a read of what is not a file.
    const noFile = await upload(aliceToken, run.id, undefined, "nothing");
    expect(noFile.status).toBe(400);
    expect(await errorOf(noFile)).toBe("request.invalid");
    const empty = await upload(aliceToken, run.id, { name: "empty.txt", bytes: new Uint8Array() });
    expect(empty.status).toBe(400);
    const path = await upload(aliceToken, run.id, { name: "../etc/passwd" });
    expect(path.status).toBe(400);
    expect(restErrorSchema.parse(await path.json()).error.message).toContain("name");
    const huge = await upload(aliceToken, run.id, {
      name: "huge.bin",
      bytes: new Uint8Array(MAX_FILE_BYTES + 1),
    });
    expect(huge.status).toBe(413);
    expect(await errorOf(huge)).toBe("request.too_large");
    const bobToken = await tokenFor(h, bob, "Bob's agent");
    const notYours = await upload(bobToken, run.id, { name: "mine.md" });
    expect(notYours.status).toBe(403);
    expect(await errorOf(notYours)).toBe("run.not_yours");
    const crossed = await upload(
      aliceToken,
      run.id,
      { name: "mine.md" },
      undefined,
      projectPath("docs"),
    );
    expect(crossed.status).toBe(404);
    const link = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/artifacts`, {
      url: "https://github.com/acme/app/pull/4",
    });
    const linkId = restRunSchema.parse(await link.json()).artifacts.at(-1)?.id ?? "";
    expect((await asAgent(aliceToken, "GET", `${IN}/files/${linkId}`)).status).toBe(404);
    expect(
      (await asAgent(aliceToken, "GET", `${IN}/files/0199c4d8-0000-7000-8000-0000000000ff`)).status,
    ).toBe(404);
    expect((await asAgent(aliceToken, "GET", `${IN}/files/not-an-id`)).status).toBe(404);
    const ended = await asAgent(aliceToken, "POST", `${IN}/runs/${run.id}/end`, {
      status: "finished",
    });
    expect(ended.status).toBe(200);
    const late = await upload(aliceToken, run.id, { name: "late.md" });
    expect(late.status).toBe(409);
    expect(await errorOf(late)).toBe("run.over");
    expect(JSON.stringify(h.logs)).not.toContain("All of it");
  });
});

describe("a run open on a task", () => {
  it("is taken over by the next take, since the board cannot know whether its agent still runs", async () => {
    const task = await writeTask(bob, { title: "Index the docs", state: "ready" });
    const first = await startRun(aliceToken, task.id);
    expect(first.lastHeardAt).toBe(first.startedAt);
    const reported = await asAgent(aliceToken, "POST", `${IN}/runs/${first.id}/reports`, {
      body: "Half way.",
    });
    expect(restRunSchema.parse(await reported.json()).lastHeardAt > first.lastHeardAt).toBe(true);
    // Another take, as another agent: the first run ends as abandoned, with a word that says so.
    const again = await asAgent(aliceToken, "POST", `${IN}/runs`, {
      taskId: task.id,
      agent: "another",
    });
    expect(again.status).toBe(201);
    const second = restRunSchema.parse(await again.json());
    expect(second).toMatchObject({ status: "running", agent: "another" });
    expect(await readRun(first.id)).toMatchObject({
      status: "abandoned",
      summary: "Taken over by another.",
    });
    expect(await readTask(task.id)).toMatchObject({ state: "in_progress", openRuns: 1 });
    const history = restEventsSchema.parse(
      await (await asAgent(aliceToken, "GET", `${IN}/events?run=${first.id}`)).json(),
    );
    expect(history.items.map((event) => [event.kind, event.agent, event.data.agent])).toEqual([
      ["run.started", "Claude Code on the laptop", "Claude Code on the laptop"],
      ["run.reported", "Claude Code on the laptop", "Claude Code on the laptop"],
      ["run.taken_over", "another", "Claude Code on the laptop"],
    ]);
    // The first agent learns on its next command that its run is over.
    const late = await asAgent(aliceToken, "POST", `${IN}/runs/${first.id}/reports`, {
      body: "Still here?",
    });
    expect(late.status).toBe(409);
    expect(await errorOf(late)).toBe("run.over");
    // A page of the runs: the newest first, and whether there is more.
    const page = restRunsSchema.parse(
      await (await asAgent(aliceToken, "GET", `${IN}/runs?task=${task.id}&limit=1`)).json(),
    );
    expect(page.items.map((run) => run.id)).toEqual([second.id]);
    expect(page.more).toBe(true);
    const rest = restRunsSchema.parse(
      await (
        await asAgent(aliceToken, "GET", `${IN}/runs?task=${task.id}&limit=1&offset=1`)
      ).json(),
    );
    expect(rest.items.map((run) => run.id)).toEqual([first.id]);
    expect(rest.more).toBe(false);
  });
});

describe("a run that ends without finishing (ADR-0114)", () => {
  it("puts the task up for review when it failed, and back as the take found it when it was given up", async () => {
    const task = await writeTask(bob, { title: "Port the importer", state: "ready" });
    const end = (id: string, body: unknown) =>
      asAgent(aliceToken, "POST", `${IN}/runs/${id}/end`, body);
    // The agent could not do it: the task goes up for review, for a person to look at why.
    const failed = await startRun(aliceToken, task.id);
    const ended = await end(failed.id, { status: "failed", summary: "The importer is gone." });
    expect(ended.status).toBe(200);
    expect(restRunSchema.parse(await ended.json())).toMatchObject({
      status: "failed",
      summary: "The importer is gone.",
    });
    expect(await readTask(task.id)).toMatchObject({ state: "in_review", openRuns: 0 });
    // Taken again from the review and left: up for review again, as the take found it.
    const left = await startRun(aliceToken, task.id);
    expect((await readTask(task.id)).state).toBe("in_progress");
    expect((await end(left.id, { status: "abandoned" })).status).toBe(200);
    expect(await readTask(task.id)).toMatchObject({ state: "in_review", openRuns: 0 });
    // The task's history says who moved it each time: the agent, by the name of its run.
    const history = restEventsSchema.parse(
      await (await asAgent(aliceToken, "GET", `${IN}/events?task=${task.id}`)).json(),
    );
    expect(
      history.items
        .filter((event) => event.kind === "task.moved")
        .map((event) => [event.data.from, event.data.to, event.agent]),
    ).toEqual([
      ["ready", "in_progress", "Claude Code on the laptop"],
      ["in_progress", "in_review", "Claude Code on the laptop"],
      ["in_review", "in_progress", "Claude Code on the laptop"],
      ["in_progress", "in_review", "Claude Code on the laptop"],
    ]);
  });
});

describe("the move a run's end makes of its task", () => {
  it("names the run, with the first words it ended with where it puts the task up for review", async () => {
    const task = await writeTask(bob, { title: "Draw the importer's page", state: "ready" });
    const end = (id: string, body: unknown) =>
      asAgent(aliceToken, "POST", `${IN}/runs/${id}/end`, body);
    const moves = async () =>
      restEventsSchema
        .parse(await (await asAgent(aliceToken, "GET", `${IN}/events?task=${task.id}`)).json())
        .items.filter((event) => event.kind === "task.moved")
        .map((event) => ({
          to: event.data.to,
          run: event.runId,
          excerpt: event.data.excerpt,
        }));
    // Finished with words: whoever is told that it is up for review reads how it ended.
    const finished = await startRun(aliceToken, task.id);
    const summary =
      "## Done\n\nThe page is **drawn**, with its two states.\n\nLeft: the empty state.";
    expect((await end(finished.id, { status: "finished", summary })).status).toBe(200);
    // Given up with words, back to where the take found it, which is the review: the words
    // say why it was left, and go with the move as well.
    const left = await startRun(aliceToken, task.id);
    expect(
      (await end(left.id, { status: "abandoned", summary: "Waiting for the pictures." })).status,
    ).toBe(200);
    // Finished without a word: the run is named, and there is nothing to quote.
    const silent = await startRun(aliceToken, task.id);
    expect((await end(silent.id, { status: "finished" })).status).toBe(200);
    // A person's own move names no run and quotes nothing.
    const byHand = await h.request(`${IN}/tasks/${task.id}`, {
      method: "PATCH",
      headers: { cookie: bob, origin: SIGN_IN_URL, ...JSON_HEADERS },
      body: JSON.stringify({ state: "ready" }),
    });
    expect(byHand.status, await byHand.clone().text()).toBe(200);
    // Given up from ready: back to ready, the run named, nothing quoted, since nothing went up.
    const dropped = await startRun(aliceToken, task.id);
    expect((await end(dropped.id, { status: "abandoned", summary: "Not mine." })).status).toBe(200);
    expect(await moves()).toEqual([
      { to: "in_progress", run: null, excerpt: undefined },
      { to: "in_review", run: finished.id, excerpt: "Done" },
      { to: "in_progress", run: null, excerpt: undefined },
      { to: "in_review", run: left.id, excerpt: "Waiting for the pictures." },
      { to: "in_progress", run: null, excerpt: undefined },
      { to: "in_review", run: silent.id, excerpt: undefined },
      { to: "ready", run: null, excerpt: undefined },
      { to: "in_progress", run: null, excerpt: undefined },
      { to: "ready", run: dropped.id, excerpt: undefined },
    ]);
  });
});

describe("the workers of a task taken (ADR-0037)", () => {
  it("puts the person beside the workers the task had, each once", async () => {
    const bobs = await writeTask(bob, { title: "Whose id this learns" });
    const crewed = await writeTask(bob, { title: "Crewed by Bob", workerIds: [bobs.owner.id] });
    expect(crewed.workers.map((worker) => worker.login)).toEqual(["bob"]);
    const run = await startRun(aliceToken, crewed.id);
    expect(run.taskId).toBe(crewed.id);
    const taken = await readTask(crewed.id);
    expect(taken.state).toBe("in_progress");
    expect(taken.workers.map((worker) => worker.login).sort()).toEqual(["Alice", "bob"]);
    // Taken again by the same person, nobody is put on it twice.
    await startRun(aliceToken, crewed.id);
    expect((await readTask(crewed.id)).workers).toHaveLength(2);
  });

  it("take a link to the console itself over http where the console is served so, and no other link over http", async () => {
    const task = await writeTask(bob, { title: "Write the page" });
    const run = await startRun(aliceToken, task.id);
    const handIn = (on: Harness, url: string) =>
      on.request(`${IN}/runs/${run.id}/artifacts`, {
        method: "POST",
        headers: { authorization: `Bearer ${aliceToken}`, ...JSON_HEADERS },
        body: JSON.stringify({ url }),
      });
    const REFUSED = {
      code: "request.invalid",
      message: "url: a link is over https; over http, only an address of this console is taken",
    };
    // A console on one machine is served over plain http, and a page of its own is handed in
    // by its address, which is what a take and a written page print.
    const local = createHarness(testDatabase, {
      providers: [createFixtureProvider()],
      origin: "http://127.0.0.1:11199",
    });
    try {
      const own = await handIn(local, "http://127.0.0.1:11199/projects/web/docs/notes/page");
      expect(own.status).toBe(201);
      expect(restRunSchema.parse(await own.json()).artifacts.at(-1)).toMatchObject({
        url: "http://127.0.0.1:11199/projects/web/docs/notes/page",
      });
      // Another port, another name for the machine and a host that only begins the same are
      // not this console; nor is anything else over http. Nor is an address that is the
      // console's to a browser and another machine's to another reader: a backslash where the
      // host ends, or a name before an @.
      for (const other of [
        "http://127.0.0.1:8080/x",
        "http://localhost:11199/x",
        "http://127.0.0.1:11199@elsewhere.test/x",
        "http://insecure.test/x",
        `http://127.0.0.1:11199${String.fromCodePoint(0x5c)}@elsewhere.test/x`,
        `http://127.0.0.1:11199/a${String.fromCodePoint(0x5c)}b`,
        "http://elsewhere.test@127.0.0.1:11199/x",
        "http://elsewhere.test:secret@127.0.0.1:11199/x",
      ]) {
        const refused = await handIn(local, other);
        expect(refused.status, other).toBe(400);
        expect(restErrorSchema.parse(await refused.json()).error, other).toEqual(REFUSED);
      }
      // What is no address of the web is refused as before, and so is one with a character
      // in it that a terminal would run.
      for (const none of [
        "javascript:alert(1)",
        "ftp://127.0.0.1:11199/x",
        "//127.0.0.1:11199/x",
        "http://127.0.0.1:11199.elsewhere.test/x",
        `http://127.0.0.1:11199/x${String.fromCodePoint(0x1b)}[2J`,
      ]) {
        const refused = await handIn(local, none);
        expect(refused.status, none).toBe(400);
        expect(await errorOf(refused), none).toBe("request.invalid");
      }
      // A link over https is taken wherever it leads, as it was.
      expect((await handIn(local, "https://github.com/acme/app/pull/3")).status).toBe(201);
    } finally {
      await local.close();
    }
    // A console served over https takes nothing over http, its own host's name among it.
    const downgraded = await handIn(h, "http://console.test/projects/web");
    expect(downgraded.status).toBe(400);
    expect(restErrorSchema.parse(await downgraded.json()).error).toEqual(REFUSED);
  });
});

describe("a read that waits for a decision (ADR-0077)", () => {
  it("tells whoever was taken out of the project meanwhile nothing of the answer", async () => {
    await h.project(alice, { key: "vault", name: "The vault", visibility: "private" });
    const VAULT = projectPath("vault");
    const me = await h.request(REST_ROUTES.me, { headers: { cookie: bob } });
    const bobId = ((await me.json()) as { person: { id: string } }).person.id;
    const listed = await asPerson(alice, "POST", `${VAULT}/members`, {
      personId: bobId,
      role: "member",
    });
    expect(listed.status, await listed.clone().text()).toBe(201);
    const bobToken = await tokenFor(h, bob, "Claude Code on the desktop");
    const asked = await asPerson(alice, "POST", `${VAULT}/decisions`, {
      question: "Open the vault?",
      options: [{ label: "Yes" }, { label: "No" }],
    });
    expect(asked.status, await asked.clone().text()).toBe(201);
    const decision = restDecisionSchema.parse(await asked.json());

    // Bob's agent waits; bob is taken out of the private project, then the answer is given.
    const pending = asAgent(bobToken, "GET", `${VAULT}/decisions/${decision.id}?wait=30`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const removed = await h.request(`${VAULT}/members/${bobId}`, {
      method: "DELETE",
      headers: { cookie: alice, origin: SIGN_IN_URL },
    });
    expect(removed.status).toBe(204);
    const answered = await asPerson(alice, "POST", `${VAULT}/decisions/${decision.id}/answer`, {
      option: "1",
      note: "Only for the auditors.",
    });
    expect(answered.status).toBe(200);
    const outcome = await pending;
    expect(outcome.status).toBe(404);
    expect(await outcome.text()).not.toContain("Only for the auditors.");
  });

  it("tells whoever stopped being an administrator meanwhile nothing of the answer, at the decision's own address", async () => {
    // A console of its own that names alice its administrator, held as this file's console is.
    const on = createHarness(testDatabase, {
      providers: [createFixtureProvider()],
      live: true,
      feed: { heartbeatMs: 200, pollMs: 60_000 },
      agents: { waitMs: 1500 },
      admins: ["alice"],
    });
    try {
      const admin = await on.signIn("alice");
      const member = await on.signIn("bob");
      const send = (cookie: string, method: "POST" | "PATCH", path: string, body: unknown) =>
        on.request(path, {
          method,
          headers: { cookie, origin: SIGN_IN_URL, ...JSON_HEADERS },
          body: JSON.stringify(body),
        });
      await on.project(admin, { key: "safe", name: "The safe", visibility: "private" });
      const SAFE = projectPath("safe");
      const me = await on.request(REST_ROUTES.me, { headers: { cookie: member } });
      const bobId = ((await me.json()) as { person: { id: string } }).person.id;
      const made = await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, { role: "admin" });
      expect(made.status, await made.clone().text()).toBe(200);
      const bobToken = await tokenFor(on, member, "Claude Code on the server");
      const asked = await send(admin, "POST", `${SAFE}/decisions`, {
        question: "Open the safe?",
        options: [{ label: "Yes" }, { label: "No" }],
      });
      expect(asked.status, await asked.clone().text()).toBe(201);
      const decision = restDecisionSchema.parse(await asked.json());
      // An administrator sees every project, the safe too, until he is one no longer.
      const pending = on.request(`${REST_ROUTES.decisions}/${decision.id}?wait=30`, {
        headers: { authorization: `Bearer ${bobToken}` },
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      const unmade = await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
        role: "member",
      });
      expect(unmade.status, await unmade.clone().text()).toBe(200);
      const answered = await send(admin, "POST", `${SAFE}/decisions/${decision.id}/answer`, {
        option: "1",
        note: "The code is in the drawer.",
      });
      expect(answered.status).toBe(200);
      const outcome = await pending;
      expect(outcome.status).toBe(404);
      expect(await outcome.text()).not.toContain("The code is in the drawer.");
    } finally {
      await on.close();
    }
  });
});
