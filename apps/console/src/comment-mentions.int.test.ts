import {
  agentPath,
  projectPath,
  REST_ROUTES,
  type RestComment,
  restCommentSchema,
  restCommentsSchema,
  restEventsSchema,
  restNotificationsSchema,
  restSignalsSchema,
  restTaskSchema,
  restVerdictSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { signalsRecorded } from "./db/queries/agent-runners.js";
import { people } from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { apiOf, boardOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// Whom a comment names (ADR-0338), on a database of its own: who can be named, what is kept and
// answered of it, and whom the worker's pass tells, a person and an agent account by the same
// rules. How a name is read in a text is the package's, and is tested there (`mentions.test.ts`).

const now = new Date("2026-11-10T09:00:00.000Z");
const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "eli", "gus", "dana"],
  clock: { now: () => now },
});
const { send, readAs, sendAs, idOf, makeAgent } = apiOf(h);

let wakes: BoardWakes;
/** The administrator, who owns the tasks here unless one says another. */
let alice: string;
/** A member of the project, a person. */
let bob: string;
/** Another. */
let eli: string;
/** A member of the workspace who is not one of the project. */
let gus: string;
/** An agent account of the project. */
let mira: string;
let bobId: string;
let eliId: string;
let miraId: string;

const tasksIn = (project: string) => projectPath(project, "tasks");
const task = (cookie: string, body: Record<string, unknown> = {}) =>
  sendAs(restTaskSchema, cookie, "POST", tasksIn("ops"), { title: "Fix the parser", ...body });
const at = (id: string) => projectPath("ops", "tasks", id);
const comment = (cookie: string, id: string, body: string): Promise<RestComment> =>
  sendAs(restCommentSchema, cookie, "POST", `${at(id)}/comments`, { body }, 201);
const choose = (cookie: string, body: unknown) =>
  send(cookie, "PUT", `${REST_ROUTES.notifications}/settings`, body);
const mute = (cookie: string, id: string) => send(cookie, "PUT", `${at(id)}/follow`, { on: false });

/** What a member is told since the last time everything was read, the newest first. */
const told = async (cookie: string) => {
  await wakes.sweep();
  const { items } = await readAs(
    restNotificationsSchema,
    cookie,
    `${REST_ROUTES.notifications}?limit=200`,
  );
  const since = seen.get(cookie) ?? new Set<string>();
  const fresh = items.filter((one) => !since.has(one.id));
  seen.set(cookie, new Set(items.map((one) => one.id)));
  return fresh.map((one) => `${one.kind} of ${one.event.kind}`);
};
const seen = new Map<string, Set<string>>();
const lastSignal = async () =>
  (await readAs(restSignalsSchema, alice, agentPath("mira", "signals"))).items[0]?.text;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  eli = await h.signIn("eli");
  gus = await h.signIn("gus");
  bobId = await idOf(bob);
  eliId = await idOf(eli);
  await h.project(alice, { key: "ops", name: "Operations" });
  miraId = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira Fern" });
  mira = await h.signIn("carol");
  for (const personId of [bobId, eliId, miraId]) {
    await send(alice, "POST", projectPath("ops", "members"), { personId });
  }
  wakes = wakesOf(h, { now: () => now });
});

beforeEach(async () => {
  for (const cookie of [alice, bob, eli, gus, mira]) {
    await choose(cookie, { reset: true });
    await told(cookie);
  }
});

afterAll(async () => {
  await wakes?.close();
});

describe("whom a comment names (ADR-0338)", () => {
  it("is kept and answered with it: each member who may work in the project, by what they are called, and never its writer", async () => {
    const { id } = await task(alice);
    const written = await comment(
      alice,
      id,
      "@mira and @Eli Brandt, see this. @bob @BOB `@eli` @gus @alice @nobody",
    );
    const read = (one: RestComment) => one.mentions?.map(({ login, as }) => [login, as]);
    expect(read(written)).toEqual([
      ["carol", "mira"],
      ["eli", "Eli Brandt"],
      ["bob", "bob"],
    ]);
    expect(written.mentions?.[0]).toEqual({
      id: miraId,
      login: "carol",
      handle: "mira",
      name: "Mira Fern",
      as: "mira",
      at: [0],
    });
    // Where each call stands, both of them where one spelling is there twice.
    expect(written.mentions?.map(({ at: places }) => places)).toEqual([[0], [10], [33, 38]]);
    // The event names them by their ids, each once, for the feed and whatever reads it.
    const events = await readAs(
      restEventsSchema,
      alice,
      `${projectPath("ops")}/events?latest=true&limit=1`,
    );
    expect(events.items[0]?.data.mentioned).toEqual([miraId, eliId, bobId]);
    // Answered as they are called now, by the words they were called then.
    await drizzleOf(h.database).update(people).set({ name: "Eli B." }).where(eq(people.id, eliId));
    const listed = await readAs(restCommentsSchema, bob, `${at(id)}/comments`);
    expect(listed.items[0]?.mentions?.[1]).toMatchObject({ name: "Eli B.", as: "Eli Brandt" });
    await drizzleOf(h.database)
      .update(people)
      .set({ name: "Eli Brandt" })
      .where(eq(people.id, eliId));
    // One that names nobody says so, and its event nothing.
    expect((await comment(alice, id, "Nobody here.")).mentions).toEqual([]);
  });

  it("is told, a person and an agent account alike, though they are nothing to the task and chose nothing", async () => {
    const work = await task(alice);
    await comment(alice, work.id, "@bob can you look? @mira too.");
    expect(await told(bob)).toEqual(["mentioned of task.commented"]);
    expect(await told(mira)).toEqual(["mentioned of task.commented"]);
    // Woken, with the comment in the wake and why it is told.
    expect(await lastSignal()).toBe(
      `# A comment on #${work.number} in ops that names you, by @Alice\n> @bob can you look? @mira too.\n# The task, with the rest of what was said on it: console task ${work.number} --project ops\n# To answer there, naming them with @: console comment ${work.number} --project ops "<words>"`,
    );
    // The record says whose act the wake is of, as a turn it begins is said to be woken by.
    const [last] = (await readAs(restSignalsSchema, alice, agentPath("mira", "signals"))).items;
    const number = last?.number ?? 0;
    expect(
      (await signalsRecorded(drizzleOf(h.database), miraId, [number])).get(number)?.sender,
    ).toEqual({ is: "person", name: "Alice" });
    // Whoever is not named, whoever may not work in the project, and the writer hear nothing.
    await comment(alice, work.id, "@gus and @alice");
    for (const cookie of [alice, eli, gus]) {
      expect(await told(cookie)).toEqual([]);
    }
  });

  it("is told once to whoever is told of the comment anyway, as the one it names", async () => {
    const work = await task(bob, { workerIds: [miraId] });
    await told(mira);
    await choose(bob, { kinds: { commented: true } });
    await comment(alice, work.id, "@bob and @mira, ready?");
    expect(await told(bob)).toEqual(["mentioned of task.commented"]);
    expect(await told(mira)).toEqual(["mentioned of task.commented"]);
    // Where they turned being named off, it is a comment on their task as it was before.
    await choose(bob, { kinds: { commented: true, mentioned: false } });
    await comment(alice, work.id, "@bob?");
    expect(await told(bob)).toEqual(["commented of task.commented"]);
  });

  it("is told of a task they muted, and not where they turned the kind or the project off", async () => {
    const work = await task(alice, { workerIds: [miraId] });
    await told(mira);
    await mute(mira, work.id);
    await comment(alice, work.id, "Any news?");
    expect(await told(mira)).toEqual([]);
    await comment(alice, work.id, "@mira, any news?");
    expect(await told(mira)).toEqual(["mentioned of task.commented"]);
    await choose(mira, { kinds: { mentioned: false } });
    await comment(alice, work.id, "@mira?");
    expect(await told(mira)).toEqual([]);
    await choose(mira, { reset: true });
    await choose(mira, { projectsOff: ["ops"] });
    await comment(alice, work.id, "@mira?");
    expect(await told(mira)).toEqual([]);
  });

  it("is told of a comment on a task that was put away, which tells nobody else", async () => {
    const work = await task(bob);
    await choose(bob, { kinds: { commented: true } });
    await send(alice, "POST", `${at(work.id)}/archive`);
    await told(bob);
    await comment(alice, work.id, "@mira, is this the one you meant?");
    expect(await told(mira)).toEqual(["mentioned of task.commented"]);
    expect(await told(bob)).toEqual([]);
  });

  it("is told of the words of a verdict with the move, once, and whoever judges or did the work as before", async () => {
    const work = await task(alice, { workerIds: [miraId], state: "in_review" });
    await told(mira);
    const { comment: said } = await sendAs(
      restVerdictSchema,
      alice,
      "POST",
      `${at(work.id)}/verdict`,
      {
        verdict: "back",
        words: "@mira the empty case, please. @bob knows it.",
      },
    );
    expect(said?.mentions?.map(({ login }) => login)).toEqual(["carol", "bob"]);
    // Its worker hears of the review, whose wake says the words; bob, who is nothing to it, of
    // being named; and neither of the comment beside.
    expect(await told(mira)).toEqual(["review of task.moved"]);
    expect(await lastSignal()).toContain("the empty case, please.");
    expect(await told(bob)).toEqual(["mentioned of task.moved"]);
    // An agent account named in them, and nothing to the task, is woken with the words.
    const other = await task(alice, { state: "in_review" });
    await sendAs(restVerdictSchema, alice, "POST", `${at(other.id)}/verdict`, {
      verdict: "pass",
      words: "Good. @mira reads this next.",
    });
    expect(await told(mira)).toEqual(["mentioned of task.moved"]);
    expect(await lastSignal()).toBe(
      `# #${other.number} in ops passed review by @Alice, and is done. What was said names you\n> Good. @mira reads this next.\n# The task: console task ${other.number} --project ops\n# To answer there, naming them with @: console comment ${other.number} --project ops "<words>"`,
    );
  });

  it("is told of the words of a verdict on a task they muted, and of no verdict there that says nothing to them", async () => {
    const work = async () => {
      const { id } = await task(alice, { workerIds: [miraId], state: "in_review" });
      await told(mira);
      await mute(mira, id);
      return id;
    };
    const verdict = async (words: string) =>
      sendAs(restVerdictSchema, alice, "POST", `${at(await work())}/verdict`, {
        verdict: "back",
        words,
      });
    await verdict("The empty case, please.");
    expect(await told(mira)).toEqual([]);
    await verdict("@mira, the empty case, please.");
    expect(await told(mira)).toEqual(["mentioned of task.moved"]);
    expect(await lastSignal()).toContain("> @mira, the empty case, please.");
  });

  it("is a member of the project as it stands when it is written: one added after is told nothing of it", async () => {
    const dana = await h.signIn("dana");
    const danaId = await idOf(dana);
    const { id } = await task(alice);
    expect((await comment(alice, id, "@dana?")).mentions).toEqual([]);
    await send(alice, "POST", projectPath("ops", "members"), { personId: danaId });
    // That they were put in the project (ADR-0348), and nothing of the comment written before.
    expect(await told(dana)).toEqual(["added of project.member_added"]);
    expect((await comment(alice, id, "@dana?")).mentions?.map((one) => one.login)).toEqual([
      "dana",
    ]);
    expect(await told(dana)).toEqual(["mentioned of task.commented"]);
    // And one who left the project before the worker's pass is told nothing either.
    await comment(alice, id, "@dana, again?");
    await send(alice, "DELETE", projectPath("ops", "members", danaId));
    expect(await told(dana)).toEqual([]);
  });
});
