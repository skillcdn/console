import {
  agentPath,
  MAX_COMMENTS_PER_TASK,
  personWorkPath,
  projectPath,
  REST_ROUTES,
  restAgentSchema,
  restCommentsSchema,
  restErrorSchema,
  restEventsSchema,
  restMeSchema,
  restNotificationsSchema,
  restPersonWorkBriefSchema,
  restPersonWorkSchema,
  restRunSchema,
  restSignalsSchema,
  restTaskSchema,
  restVerdictSchema,
  restWorkBriefSchema,
  restWorkSchema,
  wakePartsOf,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { plateOf } from "./db/queries/board-wakes.js";
import { CommentError } from "./db/queries/comments.js";
import { findPerson } from "./db/queries/people.js";
import { giveVerdict } from "./db/queries/verdicts.js";
import { agentRunners, people, projects, workspaces } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// The review of a task (ADR-0215): who judges it, the verdict given in one act, and what the
// board tells of both. On a database of its own, with the worker's pass run by hand.

let testDatabase: TestDatabase;
let h: Harness;
let wakes: BoardWakes;
let alice: string;
let bob: string;
let eli: string;
let mira: string;
let noor: string;
let bobId: string;
let eliId: string;
let miraId: string;
let noorId: string;
const now = new Date("2026-11-10T09:00:00.000Z");
/**
 * The moment the console and the worker read: `now` until a test moves it on, so that two acts
 * a test says are apart are written at two moments, as they are wherever a clock runs.
 */
let moment = now;
const later = () => {
  moment = new Date(moment.getTime() + 1_000);
};

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const get = (cookie: string, path: string) => h.request(path, { headers: { cookie } });
const send = (cookie: string, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...fromPages(cookie), ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const OPS = projectPath("ops");
const TASKS = projectPath("ops", "tasks");
const at = (id: string | number) => projectPath("ops", "tasks", String(id));
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const task = async (cookie: string, body: unknown) =>
  restTaskSchema.parse(await (await send(cookie, "POST", TASKS, body)).json());
const read = async (id: string) => restTaskSchema.parse(await (await get(alice, at(id))).json());
const change = (cookie: string, id: string, body: unknown) => send(cookie, "PATCH", at(id), body);
const verdict = (cookie: string, id: string | number, body: unknown) =>
  send(cookie, "POST", `${at(id)}/verdict`, body);
const commentsOf = async (id: string) =>
  restCommentsSchema.parse(await (await get(alice, `${at(id)}/comments`)).json()).items;
/** What the project's feed says of a task, the oldest first: the kind of each event and what it carries. */
const feedOf = async (id: string) =>
  restEventsSchema
    .parse(await (await get(alice, `${OPS}/events?task=${id}&after=0`)).json())
    .items.sort((a, b) => a.id - b.id)
    .map((event) => ({ kind: event.kind, by: event.actor?.login ?? null, data: event.data }));
/** A run on a task by an account, ended with the words given. */
const ran = async (cookie: string, id: string, status: string, summary?: string) => {
  const RUNS = projectPath("ops", "runs");
  const run = restRunSchema.parse(await (await send(cookie, "POST", RUNS, { taskId: id })).json());
  const ended = await send(cookie, "POST", `${RUNS}/${run.id}/end`, {
    status,
    ...(summary === undefined ? {} : { summary }),
  });
  expect(ended.status).toBe(200);
};
const signalsOf = async (handle: string) =>
  restSignalsSchema.parse(
    await (await get(alice, `${agentPath(handle, "signals")}?limit=200`)).json(),
  ).items;
/** The last signal of each account that a test has read. */
const seen = new Map<string, number>();
/**
 * What an account was sent since the test last asked, the oldest first, after a pass of the
 * worker: what each is about, whether it waits, and its words.
 */
const passed = async (handle: string) => {
  await wakes.sweep();
  const all = await signalsOf(handle);
  const before = seen.get(handle) ?? 0;
  seen.set(handle, all[0]?.number ?? before);
  return all
    .filter((signal) => signal.number > before)
    .reverse()
    .map((signal) => ({ key: signal.key, waits: signal.waits === true, text: signal.text }));
};
/** Lets the worker read what happened so far, and puts it behind both accounts. */
const settled = async () => {
  await passed("mira");
  await passed("noor");
};
/** What a person was told of a task, after the worker's next pass: why, and of which event. */
const toldOf = async (cookie: string, number: number) => {
  await wakes.sweep();
  return restNotificationsSchema
    .parse(await (await get(cookie, `${REST_ROUTES.notifications}?limit=200`)).json())
    .items.filter((one) => one.event.data.number === number)
    .map((one) => [one.kind, one.event.kind])
    .reverse();
};
/** What an account's runner last said its version is, written as its heartbeat writes it. */
const runnerSays = async (personId: string, version: string) => {
  await drizzleOf(testDatabase.database)
    .insert(agentRunners)
    .values({ personId, runner: version })
    .onConflictDoUpdate({ target: agentRunners.personId, set: { runner: version } });
};

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice"],
    listed: ["alice", "bob", "eli"],
    clock: { now: () => moment },
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  eli = await h.signIn("eli");
  const idOf = async (cookie: string) =>
    restMeSchema.parse(await (await get(cookie, REST_ROUTES.me)).json()).person?.id ?? "";
  bobId = await idOf(bob);
  eliId = await idOf(eli);
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  await h.project(alice, { key: "lab", name: "Lab", visibility: "private" });
  const made = async (login: string, handle: string) =>
    restAgentSchema.parse(
      await (
        await send(alice, "POST", REST_ROUTES.agents, { host: "gh", login, handle, name: handle })
      ).json(),
    ).person.id;
  miraId = await made("carol", "mira");
  noorId = await made("dana", "noor");
  mira = await h.signIn("carol");
  noor = await h.signIn("dana");
  // Both accounts' runners read a wake of the board's in parts.
  await runnerSays(miraId, "0.6.3");
  await runnerSays(noorId, "0.6.3");
  const [workspace] = await drizzleOf(testDatabase.database).select().from(workspaces).limit(1);
  wakes = new BoardWakes({
    database: testDatabase.database,
    workspaceId: async () => workspace?.id ?? "",
    clock: { now: () => moment },
    logger: pino({ level: "silent" }),
  });
  await wakes.sweep();
});

afterAll(async () => {
  await wakes?.close();
  await testDatabase?.drop();
});

describe("who judges a task (ADR-0215)", () => {
  it("names a reviewer as a task is written and changed, and nobody again with null", async () => {
    const plain = await task(alice, { title: "Draft the notes" });
    // Nobody is named: its owner judges it, and the task says so by naming nobody.
    expect(plain.reviewer).toBeNull();
    const named = await task(alice, { title: "Check the figures", reviewerId: bobId });
    expect(named.reviewer?.login).toBe("bob");
    expect((await read(named.id)).reviewer?.id).toBe(bobId);
    // An agent account judges as a person does.
    const changed = restTaskSchema.parse(
      await (await change(alice, named.id, { reviewerId: miraId })).json(),
    );
    expect(changed.reviewer?.id).toBe(miraId);
    // The same member named again is no change, and the feed says nothing of it.
    expect((await change(alice, named.id, { reviewerId: miraId })).status).toBe(200);
    const cleared = restTaskSchema.parse(
      await (await change(alice, named.id, { reviewerId: null })).json(),
    );
    expect(cleared.reviewer).toBeNull();
    expect((await feedOf(named.id)).map((event) => [event.kind, event.data.fields])).toEqual([
      ["task.created", undefined],
      ["task.updated", ["reviewer"]],
      ["task.updated", ["reviewer"]],
    ]);
    // The other fields are left as they are by a change that names none of them.
    expect((await read(named.id)).title).toBe("Check the figures");
  });

  it("refuses a reviewer who may not work in the project, written or changed", async () => {
    const stranger = await send(alice, "POST", TASKS, {
      title: "ok",
      reviewerId: "0199c4d8-0000-7000-8000-000000000099",
    });
    expect(stranger.status).toBe(400);
    expect(await errorOf(stranger)).toBe("task.invalid_reviewer");
    // Bob is of the workspace, and no member of the private project.
    const outsider = await send(alice, "POST", projectPath("lab", "tasks"), {
      title: "ok",
      reviewerId: bobId,
    });
    expect(outsider.status).toBe(400);
    expect(await errorOf(outsider)).toBe("task.invalid_reviewer");
    const held = await task(alice, { title: "Hold the reviewer" });
    const refused = await change(alice, held.id, {
      title: "Changed with a stranger",
      reviewerId: "0199c4d8-0000-7000-8000-000000000099",
    });
    expect(refused.status).toBe(400);
    expect(await errorOf(refused)).toBe("task.invalid_reviewer");
    // Nothing of a refused change was written.
    expect((await read(held.id)).title).toBe("Hold the reviewer");
    for (const reviewerId of ["bob", "", 7, [bobId]]) {
      const malformed = await change(alice, held.id, { reviewerId });
      expect(malformed.status, JSON.stringify(reviewerId)).toBe(400);
      expect(await errorOf(malformed)).toBe("request.invalid");
    }
  });
});

describe("a verdict in one act (ADR-0215)", () => {
  it("passes a task that is up for review: its words a comment, the task done, both events naming the verdict", async () => {
    const up = await task(alice, { title: "Review the launch plan", state: "in_review" });
    const answered = await verdict(bob, up.id, {
      verdict: "pass",
      words: "Good work.\n\nShip it.",
    });
    expect(answered.status).toBe(200);
    const given = restVerdictSchema.parse(await answered.json());
    expect(given.task.state).toBe("done");
    expect(given.task.doneAt).not.toBeNull();
    expect(given.comment?.body).toBe("Good work.\n\nShip it.");
    expect(given.comment?.author.login).toBe("bob");
    expect((await commentsOf(up.id)).map((one) => one.body)).toEqual(["Good work.\n\nShip it."]);
    expect(await feedOf(up.id)).toMatchObject([
      { kind: "task.created" },
      {
        kind: "task.commented",
        by: "bob",
        data: { verdict: "pass", excerpt: "Good work.", commentId: given.comment?.id },
      },
      {
        // The move names the comment its words are, for whoever reads past the first of them.
        kind: "task.moved",
        by: "bob",
        data: {
          from: "in_review",
          to: "done",
          verdict: "pass",
          excerpt: "Good work.",
          commentId: given.comment?.id,
        },
      },
    ]);
    // Without words it writes no comment, and the move names the verdict alone.
    const quiet = await task(alice, { title: "Review the rollback", state: "in_review" });
    const bare = restVerdictSchema.parse(
      await (await verdict(bob, quiet.number, { verdict: "pass" })).json(),
    );
    expect(bare.comment).toBeNull();
    expect(bare.task.state).toBe("done");
    expect(await commentsOf(quiet.id)).toEqual([]);
    const [, moved] = await feedOf(quiet.id);
    expect(moved?.data).toMatchObject({ to: "done", verdict: "pass" });
    expect(moved?.data.excerpt).toBeUndefined();
    expect(moved?.data.commentId).toBeUndefined();
  });

  it("sends a task back with what is wanted, and never without it", async () => {
    const up = await task(alice, { title: "Review the migration", state: "in_review" });
    for (const body of [
      { verdict: "back" },
      { verdict: "back", words: "  \n" },
      { verdict: "approve", words: "Fine." },
      { words: "Fine." },
      { verdict: "pass", words: "x".repeat(60_000) },
      [],
    ]) {
      const refused = await verdict(bob, up.id, body);
      expect(refused.status, JSON.stringify(body).slice(0, 60)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    // Nothing of a refused verdict was written.
    expect((await read(up.id)).state).toBe("in_review");
    expect(await commentsOf(up.id)).toEqual([]);
    const sent = restVerdictSchema.parse(
      await (
        await verdict(bob, up.id, { verdict: "back", words: "The rollback is missing." })
      ).json(),
    );
    expect(sent.task.state).toBe("ready");
    expect(sent.comment?.body).toBe("The rollback is missing.");
    expect((await feedOf(up.id)).slice(1)).toMatchObject([
      { kind: "task.commented", data: { verdict: "back" } },
      { kind: "task.moved", data: { from: "in_review", to: "ready", verdict: "back" } },
    ]);
  });

  it("is refused on a task that is not up for review, or not there, and writes nothing", async () => {
    for (const state of ["idea", "ready", "in_progress", "done", "dropped"]) {
      const elsewhere = await task(alice, { title: `A task that is ${state}`, state });
      const refused = await verdict(alice, elsewhere.id, { verdict: "pass", words: "Fine." });
      expect(refused.status, state).toBe(409);
      expect(await errorOf(refused)).toBe("task.not_in_review");
      expect((await read(elsewhere.id)).state).toBe(state);
      expect(await commentsOf(elsewhere.id)).toEqual([]);
    }
    // A verdict given is given once: the second finds the task out of review.
    const up = await task(alice, { title: "Judge it once", state: "in_review" });
    expect((await verdict(alice, up.id, { verdict: "pass" })).status).toBe(200);
    expect(await errorOf(await verdict(alice, up.id, { verdict: "back", words: "Again." }))).toBe(
      "task.not_in_review",
    );
    const missing = await verdict(alice, "0199c4d8-0000-7000-8000-000000000099", {
      verdict: "pass",
    });
    expect(missing.status).toBe(404);
    expect(await errorOf(missing)).toBe("task.not_found");
  });

  it("writes neither the words nor the move where one of them is refused", async () => {
    const up = await task(alice, { title: "Both or neither", state: "in_review" });
    const [project] = await drizzleOf(testDatabase.database)
      .select({ id: projects.id, workspaceId: projects.workspaceId })
      .from(projects)
      .where(eq(projects.key, "ops"));
    // The task carries as many comments as one may: the words cannot be written, and the task
    // is not moved without them.
    await expect(
      giveVerdict(testDatabase.database, {
        scope: { workspaceId: project?.workspaceId ?? "", projectId: project?.id ?? "" },
        actor: { id: bobId },
        taskId: up.id,
        verdict: "back",
        words: "The edge case.",
        commentLimit: 0,
        now,
      }),
    ).rejects.toBeInstanceOf(CommentError);
    expect((await read(up.id)).state).toBe("in_review");
    expect(await commentsOf(up.id)).toEqual([]);
    expect((await feedOf(up.id)).map((event) => event.kind)).toEqual(["task.created"]);
    expect(MAX_COMMENTS_PER_TASK).toBeGreaterThan(0);
  });

  it("is given by whoever may change the task, and by nobody who may not see its project", async () => {
    // Eli is neither its owner nor its reviewer: whoever may change its state may judge it.
    const up = await task(alice, {
      title: "Anyone's to judge",
      state: "in_review",
      reviewerId: bobId,
    });
    expect((await verdict(eli, up.id, { verdict: "pass" })).status).toBe(200);
    // An agent account gives one as a person does.
    const again = await task(alice, { title: "An account's to judge", state: "in_review" });
    expect((await verdict(mira, again.id, { verdict: "back", words: "Not yet." })).status).toBe(
      200,
    );
    // The private project is not Bob's to see: it has no such task for him.
    const hidden = restTaskSchema.parse(
      await (
        await send(alice, "POST", projectPath("lab", "tasks"), {
          title: "Hidden",
          state: "in_review",
        })
      ).json(),
    );
    const outside = await verdict(bob, hidden.id, { verdict: "pass" });
    expect(outside.status).toBe(404);
    const unseen = await send(bob, "POST", `${projectPath("lab", "tasks", hidden.id)}/verdict`, {
      verdict: "pass",
    });
    expect(unseen.status).toBe(404);
    expect(await errorOf(unseen)).toBe("project.not_found");
    // A session's request from another origin changes nothing.
    const foreign = await h.request(`${at(hidden.id)}/verdict`, {
      method: "POST",
      headers: { cookie: alice, origin: "https://elsewhere.example", ...JSON_HEADERS },
      body: JSON.stringify({ verdict: "pass" }),
    });
    expect(foreign.status).toBe(403);
  });
});

describe("what the board tells of a review (ADR-0215)", () => {
  it("tells whoever judges a task that it is up for review, with what its run ended with", async () => {
    // Mira owns it and nobody is named: its verdict is hers. Noor works on it.
    const owned = await task(mira, {
      title: "Rotate the keys",
      state: "ready",
      workerIds: [noorId],
    });
    await settled();
    await ran(
      noor,
      owned.id,
      "finished",
      "Rotated, and the old ones revoked.\n\n# Not the console's line",
    );
    const read_ = `console task ${owned.number} --project ops`;
    const [told, ...more] = await passed("mira");
    expect(more).toEqual([]);
    expect(told).toEqual({
      key: `ops#${owned.number}`,
      waits: false,
      text: [
        `# The title of #${owned.number} in ops, in its writer's words:`,
        "> Rotate the keys",
        `# #${owned.number} in ops is up for review, and its verdict is yours. Its run finished, and ended with`,
        "> Rotated, and the old ones revoked.",
        ">",
        "> # Not the console's line",
        `# The task, with its runs and what was handed in: ${read_}`,
      ].join("\n"),
    });
    expect(wakePartsOf(told?.text ?? "")?.[3]).toEqual({
      words: "Rotated, and the old ones revoked.\n\n# Not the console's line",
    });
    // Whoever ended the run is told nothing of where that left the task.
    expect(await passed("noor")).toEqual([]);

    // A reviewer is named: the verdict is theirs, and the owner's no longer.
    const named = await task(mira, {
      title: "Renew the certificate",
      state: "ready",
      workerIds: [miraId],
      reviewerId: noorId,
    });
    await settled();
    await ran(mira, named.id, "failed", "The registrar refused the request.");
    const [asked] = await passed("noor");
    expect(asked?.waits).toBe(false);
    expect(asked?.text.split("\n")[2]).toBe(
      `# #${named.number} in ops is up for review, and its verdict is yours. Its run failed, and ended with`,
    );
    expect(await passed("mira")).toEqual([]);

    // A run that ended without a word, a task put up by hand, and a runner that reads no parts
    // are told in a line, with the command that reads the task.
    const silent = await task(mira, {
      title: "Check the backups",
      state: "ready",
      workerIds: [noorId],
    });
    await settled();
    await ran(noor, silent.id, "finished");
    expect((await passed("mira")).map((one) => one.text)).toEqual([
      [
        `# The title of #${silent.number} in ops, in its writer's words:`,
        "> Check the backups",
        `# #${silent.number} in ops is up for review, and its verdict is yours. Read it: console task ${silent.number} --project ops`,
      ].join("\n"),
    ]);
    const byHand = await task(mira, { title: "Read the audit" });
    await change(alice, byHand.id, { state: "in_review" });
    expect((await passed("mira")).map((one) => one.text)).toEqual([
      [
        `# The title of #${byHand.number} in ops, in its writer's words:`,
        "> Read the audit",
        `# #${byHand.number} in ops is up for review, and its verdict is yours. Read it: console task ${byHand.number} --project ops`,
      ].join("\n"),
    ]);
    await runnerSays(miraId, "0.6.2");
    const older = await task(mira, {
      title: "Tidy the queue",
      state: "ready",
      workerIds: [noorId],
    });
    await settled();
    await ran(noor, older.id, "finished", "Tidied.");
    expect((await passed("mira")).map((one) => one.text)).toEqual([
      `#${older.number} "Tidy the queue" in ops is up for review, and its verdict is yours. Read it: console task ${older.number} --project ops`,
    ]);
    await runnerSays(miraId, "0.6.3");
  });

  it("tells nobody that a task is up for their verdict where they put it up themselves, or where it is there no more", async () => {
    const own = await task(mira, { title: "Judge my own" });
    await settled();
    await change(mira, own.id, { state: "in_review" });
    expect(await passed("mira")).toEqual([]);
    // Up and out again before the board read either: nothing waits for a verdict.
    const gone = await task(mira, { title: "Up and out at once" });
    await settled();
    await change(alice, gone.id, { state: "in_review" });
    await change(alice, gone.id, { state: "done" });
    expect(await passed("mira")).toEqual([]);
  });

  it("tells whoever works on a task of its verdict once, with the words: a return wakes and a pass waits", async () => {
    const worked = await task(alice, {
      title: "Write the runbook",
      state: "in_review",
      workerIds: [miraId, noorId],
    });
    await settled();
    const read_ = `console task ${worked.number} --project ops`;
    await verdict(alice, worked.id, { verdict: "back", words: "The rollback steps are missing." });
    // One telling for the verdict: the comment its words were written as tells nobody again,
    // and neither does the task being ready, which the same telling says.
    for (const handle of ["mira", "noor"]) {
      expect(await passed(handle), handle).toEqual([
        {
          key: `ops#${worked.number}`,
          waits: false,
          text: [
            `# The title of #${worked.number} in ops, in its writer's words:`,
            "> Write the runbook",
            `# #${worked.number} in ops came back from review, and is ready again. What is wanted`,
            "> The rollback steps are missing.",
            `# The task: ${read_}`,
          ].join("\n"),
        },
      ]);
    }
    await change(mira, worked.id, { state: "in_review" });
    await settled();
    await verdict(alice, worked.id, { verdict: "pass", words: "Good." });
    // Passed: news, read with whatever wakes the account next. Mira too, though she put it up.
    for (const handle of ["mira", "noor"]) {
      expect(await passed(handle), handle).toEqual([
        {
          key: `ops#${worked.number}`,
          waits: true,
          text: [
            `# The title of #${worked.number} in ops, in its writer's words:`,
            "> Write the runbook",
            `# #${worked.number} in ops passed review, and is done. What was said`,
            "> Good.",
            `# The task: ${read_}`,
          ].join("\n"),
        },
      ]);
    }
    // A verdict without words, and a long one cut as a comment is.
    const quiet = await task(alice, {
      title: "Sort the tags",
      state: "in_review",
      workerIds: [miraId],
    });
    await settled();
    await verdict(alice, quiet.id, { verdict: "pass" });
    expect(await passed("mira")).toEqual([
      {
        key: `ops#${quiet.number}`,
        waits: true,
        text: [
          `# The title of #${quiet.number} in ops, in its writer's words:`,
          "> Sort the tags",
          `# #${quiet.number} in ops passed review, and is done. Read it: console task ${quiet.number} --project ops`,
        ].join("\n"),
      },
    ]);
    const long = await task(alice, {
      title: "Trim the logs",
      state: "in_review",
      workerIds: [miraId],
    });
    await settled();
    await verdict(alice, long.id, { verdict: "back", words: `${"more ".repeat(500)}end` });
    const [cut] = await passed("mira");
    expect(cut?.text.split("\n")).toEqual([
      `# The title of #${long.number} in ops, in its writer's words:`,
      "> Trim the logs",
      `# #${long.number} in ops came back from review, and is ready again. What is wanted, cut here after 2000 of its 2503 characters`,
      `> ${"more ".repeat(400)}…`,
      `# The task, with those words whole: console task ${long.number} --project ops`,
    ]);
    // Whoever gave the verdict is told nothing of it, a worker of the task as they may be.
    const mine = await task(alice, {
      title: "Judge and work",
      state: "in_review",
      workerIds: [miraId],
    });
    await settled();
    await verdict(mira, mine.id, { verdict: "back", words: "I will redo it." });
    expect(await passed("mira")).toEqual([]);
  });

  it("tells of a task moved out of review by its state alone, once: back to work wakes, and anywhere else waits", async () => {
    const moved = await task(alice, {
      title: "Plan the cutover",
      state: "in_review",
      workerIds: [miraId],
    });
    await settled();
    const named = `# The title of #${moved.number} in ops, in its writer's words:\n> Plan the cutover\n# #${moved.number} in ops`;
    const read_ = `Read it: console task ${moved.number} --project ops`;
    const stepped = async (from: string, to: string) => {
      await change(alice, moved.id, { state: from });
      await settled();
      await change(alice, moved.id, { state: to });
      return passed("mira");
    };
    expect(await stepped("in_review", "ready")).toEqual([
      {
        key: `ops#${moved.number}`,
        waits: false,
        text: `${named} came back from review, and is ready again. ${read_}`,
      },
    ]);
    expect(await stepped("in_review", "in_progress")).toEqual([
      {
        key: `ops#${moved.number}`,
        waits: false,
        text: `${named} came back from review, and is at work again. ${read_}`,
      },
    ]);
    expect(await stepped("in_review", "done")).toEqual([
      {
        key: `ops#${moved.number}`,
        waits: true,
        text: `${named} passed review, and is done. ${read_}`,
      },
    ]);
    expect(await stepped("in_review", "dropped")).toEqual([
      {
        key: `ops#${moved.number}`,
        waits: true,
        text: `${named} came out of review, and is dropped now. ${read_}`,
      },
    ]);
  });

  it("tells a reviewer named on a task that is up for review already, and once where one act did both", async () => {
    const up = await task(alice, { title: "Weigh the options", state: "in_review" });
    await settled();
    const line = [
      `# The title of #${up.number} in ops, in its writer's words:`,
      "> Weigh the options",
      `# #${up.number} in ops is up for review, and its verdict is yours. Read it: console task ${up.number} --project ops`,
    ].join("\n");
    await change(alice, up.id, { reviewerId: miraId });
    expect(await passed("mira")).toEqual([{ key: `ops#${up.number}`, waits: false, text: line }]);
    // Another is named: theirs now, and the one before is told nothing more.
    await change(alice, up.id, { reviewerId: noorId });
    expect((await passed("noor")).map((one) => one.text)).toEqual([line]);
    expect(await passed("mira")).toEqual([]);
    // Named while the task is anywhere else: nothing is asked yet.
    const later = await task(alice, { title: "Weigh them again", state: "ready" });
    await change(alice, later.id, { reviewerId: miraId });
    expect(await passed("mira")).toEqual([]);
    // Put up and given its reviewer in one change: one telling.
    await change(alice, later.id, { state: "in_review", reviewerId: noorId });
    expect((await passed("noor")).map((one) => one.key)).toEqual([`ops#${later.number}`]);
    // Written up for review with its reviewer: one telling too.
    const written = await task(alice, {
      title: "Born in review",
      state: "in_review",
      reviewerId: miraId,
    });
    expect((await passed("mira")).map((one) => one.key)).toEqual([`ops#${written.number}`]);
  });

  it("tells a reviewer named after a run's end once, with the words the run ended with, whenever the board reads it", async () => {
    // Mira wrote the task for herself and works on it: its verdict is hers until she names
    // another, which her finish tells her to do with a line she runs a moment later.
    const first = `is up for review, and its verdict is yours. Its run finished, and ended with`;
    const together = await task(mira, {
      title: "Mend the export",
      state: "ready",
      workerIds: [miraId],
    });
    await settled();
    await ran(mira, together.id, "finished", "Mended, and the old files kept.");
    later();
    await change(mira, together.id, { reviewerId: noorId });
    // The board reads both at once: one telling, which carries the run's words.
    const told = await passed("noor");
    expect(told).toHaveLength(1);
    expect(told[0]?.waits).toBe(false);
    expect(told[0]?.text.split("\n")[2]).toBe(`# #${together.number} in ops ${first}`);
    expect(wakePartsOf(told[0]?.text ?? "")?.[3]).toEqual({
      words: "Mended, and the old files kept.",
    });
    expect(await passed("mira")).toEqual([]);
    // The board read the run's end before she named Noor: nobody was asked then, and Noor is
    // asked as if the task had just gone up, the run's words with it.
    const apart = await task(mira, {
      title: "Mend the import",
      state: "ready",
      workerIds: [miraId],
    });
    await settled();
    await ran(mira, apart.id, "finished", "Mended too.");
    expect(await passed("noor")).toEqual([]);
    expect(await passed("mira")).toEqual([]);
    later();
    await change(mira, apart.id, { reviewerId: noorId });
    const [named, ...more] = await passed("noor");
    expect(more).toEqual([]);
    expect(named?.text.split("\n")[2]).toBe(`# #${apart.number} in ops ${first}`);
    later();
  });

  it("has the owner judge a task whose reviewer may work in its project no more", async () => {
    // Mira owns it, Bob is named to judge it and Noor works on it; then Bob is taken out.
    const left = await task(mira, {
      title: "Count the licences",
      state: "ready",
      workerIds: [noorId],
      reviewerId: bobId,
    });
    await settled();
    const handle = drizzleOf(testDatabase.database);
    await handle
      .update(people)
      .set({ status: "deactivated", deactivatedAt: moment })
      .where(eq(people.id, bobId));
    try {
      // Read as naming nobody who judges it: its owner does.
      expect((await read(left.id)).reviewer).toBeNull();
      await ran(noor, left.id, "finished", "Counted: 41 in use.");
      const [told, ...more] = await passed("mira");
      expect(more).toEqual([]);
      expect(told?.text.split("\n")[2]).toBe(
        `# #${left.number} in ops is up for review, and its verdict is yours. Its run finished, and ended with`,
      );
      // On her plate, and counted where her briefing counts it.
      const plate = restWorkSchema.parse(await (await get(mira, REST_ROUTES.work)).json());
      expect((plate.reviews ?? []).map((one) => one.task.id)).toContain(left.id);
      const [workspace] = await handle.select().from(workspaces).limit(1);
      const account = await findPerson(testDatabase.database, workspace?.id ?? "", miraId);
      if (account === undefined) {
        throw new Error("the account is not there");
      }
      expect((await plateOf(testDatabase.database, workspace?.id ?? "", account)).reviews).toBe(
        (plate.reviews ?? []).length,
      );
      // A change that names nobody, as the task is read, keeps who was named, as the task's
      // form sends its reviewer with every change; and writes nothing. Named anew, Bob is
      // refused.
      const events = (await feedOf(left.id)).length;
      expect((await change(alice, left.id, { reviewerId: null })).status).toBe(200);
      expect(await feedOf(left.id)).toHaveLength(events);
      const refused = await change(alice, left.id, { reviewerId: bobId });
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toBe("task.invalid_reviewer");
    } finally {
      await handle
        .update(people)
        .set({ status: "active", deactivatedAt: null })
        .where(eq(people.id, bobId));
    }
    // In again, the reviewer named judges it, and the owner no longer.
    expect((await read(left.id)).reviewer?.id).toBe(bobId);
    const plate = restWorkSchema.parse(await (await get(mira, REST_ROUTES.work)).json());
    expect((plate.reviews ?? []).map((one) => one.task.id)).not.toContain(left.id);
  });

  it("wakes whoever is at work on a task sent back, and tells an owner who is not of it as news", async () => {
    // Mira owns it, Bob judges it and Noor works on it.
    const sent = await task(mira, {
      title: "Index the archive",
      state: "in_review",
      workerIds: [noorId],
      reviewerId: bobId,
    });
    await settled();
    await verdict(bob, sent.id, { verdict: "back", words: "The years before 2020 are missing." });
    expect((await passed("noor")).map((one) => one.waits)).toEqual([false]);
    // Its work is Noor's: Mira reads it with whatever wakes her next.
    expect((await passed("mira")).map((one) => one.waits)).toEqual([true]);
    // Sent back, and dropped before the board read either: no work came back with it.
    await change(alice, sent.id, { state: "in_review" });
    await settled();
    await verdict(bob, sent.id, { verdict: "back", words: "Still missing." });
    later();
    await change(alice, sent.id, { state: "dropped" });
    expect(await passed("noor")).toEqual([
      {
        key: `ops#${sent.number}`,
        waits: true,
        text: [
          `# The title of #${sent.number} in ops, in its writer's words:`,
          "> Index the archive",
          `# #${sent.number} in ops came back from review, and is dropped now. What is wanted`,
          "> Still missing.",
          `# The task: console task ${sent.number} --project ops`,
        ].join("\n"),
      },
    ]);
    await settled();
  });

  it("tells a person by the same rules, under the kind they have on", async () => {
    const SETTINGS = `${REST_ROUTES.notifications}/settings`;
    expect((await send(bob, "PUT", SETTINGS, { kinds: { review: true } })).status).toBe(200);
    expect(
      (await send(eli, "PUT", SETTINGS, { kinds: { review: true, moved: true } })).status,
    ).toBe(200);
    // Eli owns it, Bob judges it and works on it.
    const shared = await task(eli, {
      title: "Share the review",
      reviewerId: bobId,
      workerIds: [bobId],
    });
    await change(alice, shared.id, { state: "in_review" });
    // The reviewer is asked; the owner, who does not judge it, hears that it moved.
    expect(await toldOf(bob, shared.number)).toEqual([["review", "task.moved"]]);
    expect(await toldOf(eli, shared.number)).toEqual([["moved", "task.moved"]]);
    await verdict(alice, shared.id, { verdict: "back", words: "Once more." });
    // Out of review: the worker and the owner who did not judge it, each once, of the move.
    expect(await toldOf(bob, shared.number)).toEqual([
      ["review", "task.moved"],
      ["review", "task.moved"],
    ]);
    expect(await toldOf(eli, shared.number)).toEqual([
      ["moved", "task.moved"],
      ["review", "task.moved"],
    ]);
    await send(bob, "PUT", SETTINGS, { reset: true });
    await send(eli, "PUT", SETTINGS, { reset: true });
  });

  it("tells a person who chose nothing of a task up for their verdict, and of one of theirs that came back", async () => {
    // Bob judges it and Eli works on it; neither chose anything of what they are told.
    const asked = await task(alice, {
      title: "Ask a person",
      reviewerId: bobId,
      workerIds: [eliId],
    });
    await change(alice, asked.id, { state: "in_review" });
    expect(await toldOf(bob, asked.number)).toEqual([["review", "task.moved"]]);
    // Its going up asks nothing of whoever worked on it.
    expect(await toldOf(eli, asked.number)).toEqual([]);
    await verdict(bob, asked.id, { verdict: "back", words: "The figures are last year's." });
    expect(await toldOf(eli, asked.number)).toEqual([["review", "task.moved"]]);
    // Nobody is told of what they did themselves.
    expect(await toldOf(bob, asked.number)).toEqual([["review", "task.moved"]]);
  });
});

describe("what is up for a member's verdict, on their plate (ADR-0215)", () => {
  const reviewsOf = async (cookie: string) =>
    restWorkSchema.parse(await (await get(cookie, REST_ROUTES.work)).json()).reviews ?? [];
  const titlesOf = async (cookie: string) =>
    (await reviewsOf(cookie)).map((one) => `${one.project.key} ${one.task.title}`);

  it("lists the tasks in review that the member judges, as their reviewer or as their owner, and no other", async () => {
    const named = await task(alice, {
      title: "Plate: judged by a reviewer",
      body: "The whole of it.",
      reviewerId: miraId,
    });
    const owned = await task(noor, { title: "Plate: judged by its owner" });
    const waiting = await task(alice, { title: "Plate: not up yet", reviewerId: miraId });
    await change(alice, named.id, { state: "in_review" });
    await change(alice, owned.id, { state: "in_review" });
    // Its reviewer is asked, and its owner, who does not judge it, is not.
    expect(await titlesOf(mira)).toContain("ops Plate: judged by a reviewer");
    expect(await titlesOf(alice)).not.toContain("ops Plate: judged by a reviewer");
    // A task that names nobody is its owner's to judge.
    expect(await titlesOf(noor)).toContain("ops Plate: judged by its owner");
    expect(await titlesOf(mira)).not.toContain("ops Plate: judged by its owner");
    // One that is not up for review is on no such list, whoever it names.
    expect(await titlesOf(mira)).not.toContain("ops Plate: not up yet");
    expect(waiting.reviewer?.id).toBe(miraId);
    // The pages read the plate without the bodies, the command with them.
    const whole = (await reviewsOf(mira)).find((one) => one.task.id === named.id);
    expect(whole?.task.body).toBe("The whole of it.");
    const brief = (
      restWorkBriefSchema.parse(await (await get(mira, `${REST_ROUTES.work}?brief=true`)).json())
        .reviews ?? []
    ).find((one) => one.task.id === named.id);
    expect(brief?.task.title).toBe("Plate: judged by a reviewer");
    expect(brief?.task).not.toHaveProperty("body");
    // A briefing counts what the plate lists.
    const [workspace] = await drizzleOf(testDatabase.database).select().from(workspaces).limit(1);
    const account = await findPerson(testDatabase.database, workspace?.id ?? "", miraId);
    if (account === undefined) {
      throw new Error("the account is not there");
    }
    const before = (await plateOf(testDatabase.database, workspace?.id ?? "", account)).reviews;
    expect(before).toBe((await reviewsOf(mira)).length);
    // A verdict takes it off the plate.
    expect((await verdict(mira, named.id, { verdict: "pass" })).status).toBe(200);
    expect(await titlesOf(mira)).not.toContain("ops Plate: judged by a reviewer");
    expect((await plateOf(testDatabase.database, workspace?.id ?? "", account)).reviews).toBe(
      before - 1,
    );
  });

  it("lists the longest in review first, whatever was changed on one while it waited", async () => {
    const first = await task(alice, { title: "Plate: up first", reviewerId: noorId });
    const second = await task(alice, { title: "Plate: up second", reviewerId: noorId });
    await change(alice, first.id, { state: "in_review" });
    later();
    await change(alice, second.id, { state: "in_review" });
    later();
    await change(alice, first.id, { title: "Plate: up first, retitled" });
    later();
    expect((await titlesOf(noor)).filter((one) => one.startsWith("ops Plate: up"))).toEqual([
      "ops Plate: up first, retitled",
      "ops Plate: up second",
    ]);
  });
});

describe("what a member reviews, on their week and for whoever oversees them (ADR-0253)", () => {
  const titled = (
    items: readonly { readonly task: { readonly title: string } }[] | undefined,
    prefix: string,
  ) => (items ?? []).map((one) => one.task.title).filter((title) => title.startsWith(prefix));

  it("answers in the brief plate what names the member its reviewer and is not up for review yet, the sooner due first", async () => {
    await task(alice, { title: "Week: reviewed later", reviewerId: miraId, dueOn: "2026-11-20" });
    await task(alice, { title: "Week: reviewed soon", reviewerId: miraId, dueOn: "2026-11-12" });
    await task(alice, { title: "Week: no day", reviewerId: miraId });
    // A task that names nobody asks nothing of its owner until it is up for review.
    await task(mira, { title: "Week: its owner's alone" });
    const up = await task(alice, { title: "Week: up already", reviewerId: miraId });
    expect((await change(alice, up.id, { state: "in_review" })).status).toBe(200);
    const over = await task(alice, { title: "Week: over", reviewerId: miraId });
    expect((await change(alice, over.id, { state: "done" })).status).toBe(200);
    const brief = restWorkBriefSchema.parse(
      await (await get(mira, `${REST_ROUTES.work}?brief=true`)).json(),
    );
    expect(titled(brief.reviewing, "Week:")).toEqual([
      "Week: reviewed soon",
      "Week: reviewed later",
      "Week: no day",
    ]);
    expect(brief.reviewing?.[0]?.task).not.toHaveProperty("body");
    // Up for review, a task is among what waits, and not among what is reviewed later.
    expect(titled(brief.reviews, "Week:")).toEqual(["Week: up already"]);
    // Nobody else's: its owner, who does not judge it, is answered none of them.
    const owners = restWorkBriefSchema.parse(
      await (await get(alice, `${REST_ROUTES.work}?brief=true`)).json(),
    );
    expect(titled(owners.reviewing, "Week:")).toEqual([]);
    // The command reads the plate whole, and its plate is what waits now: no such list.
    const whole: unknown = await (await get(mira, REST_ROUTES.work)).json();
    expect(whole).not.toHaveProperty("reviewing");
    expect(titled(restWorkSchema.parse(whole).reviews, "Week:")).toEqual(["Week: up already"]);
  });

  it("answers on another member's plate what is up for their verdict, within what the asker may see", async () => {
    const path = personWorkPath(miraId);
    // The lab is private and Alice's: Mira is listed in it, so that a task there may name her.
    const listed = await send(alice, "POST", `${projectPath("lab")}/members`, {
      personId: miraId,
    });
    expect(listed.status).toBe(201);
    const hidden = restTaskSchema.parse(
      await (
        await send(alice, "POST", projectPath("lab", "tasks"), {
          title: "Theirs: in the lab",
          reviewerId: miraId,
        })
      ).json(),
    );
    const moved = await send(alice, "PATCH", projectPath("lab", "tasks", hidden.id), {
      state: "in_review",
    });
    expect(moved.status).toBe(200);
    const open = await task(alice, { title: "Theirs: in the open", reviewerId: miraId });
    expect((await change(alice, open.id, { state: "in_review" })).status).toBe(200);
    await task(alice, { title: "Theirs: later", reviewerId: miraId });
    // An administrator sees everyone's, in every project.
    const whole = restPersonWorkSchema.parse(await (await get(alice, path)).json());
    expect(titled(whole.reviews, "Theirs:").sort()).toEqual([
      "Theirs: in the lab",
      "Theirs: in the open",
    ]);
    expect(whole).not.toHaveProperty("reviewing");
    expect(whole).not.toHaveProperty("decisions");
    const brief = restPersonWorkBriefSchema.parse(
      await (await get(alice, `${path}?brief=true`)).json(),
    );
    expect(titled(brief.reviews, "Theirs:").sort()).toEqual([
      "Theirs: in the lab",
      "Theirs: in the open",
    ]);
    expect(titled(brief.reviewing, "Theirs:")).toEqual(["Theirs: later"]);
    expect(brief.reviews?.[0]?.task).not.toHaveProperty("body");
    // Bob oversees nobody, and is answered nothing of it.
    expect(await errorOf(await get(bob, path))).toBe("auth.forbidden");
    // An owner of a project Mira is in sees her plate within what he may see: the lab is not.
    await h.project(bob, { key: "bobs", name: "Bob's own", visibility: "private" });
    const joined = await send(bob, "POST", `${projectPath("bobs")}/members`, { personId: miraId });
    expect(joined.status).toBe(201);
    const bobs = restPersonWorkBriefSchema.parse(
      await (await get(bob, `${path}?brief=true`)).json(),
    );
    expect(titled(bobs.reviews, "Theirs:")).toEqual(["Theirs: in the open"]);
    expect(titled(bobs.reviewing, "Theirs:")).toEqual(["Theirs: later"]);
  });
});
