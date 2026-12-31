import { readFileSync } from "node:fs";
import {
  NOTIFICATION_KINDS,
  projectPath,
  REST_ROUTES,
  type RestTask,
  restDecisionSchema,
  restNotificationsSchema,
  restRunSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { recordEvent } from "./db/queries/events.js";
import { noteDirectoryFailed } from "./db/queries/member-directories.js";
import { endUnheardRuns } from "./db/queries/runs.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { agentRunners, runs } from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { apiOf, boardOf, wakesOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// What a member who is a person is told of, against what wakes an agent account (ADR-0394): an
// agent account that is a member of another console is a person there most often, and its runner
// asks for its notifications. The table is the specification's own, made to happen here.

/** Those who come in, after the projects the test made before them. */
const NEW_ONES = ["new-4", "new-5", "new-6"];

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [
    createFixtureProvider("gh", {
      more: ["under-1", "under-2", "under-3", "under-4", "under-5", "under-6", ...NEW_ONES],
    }),
  ],
  admins: ["alice"],
  listed: ["alice", "bob", "eli", ...NEW_ONES],
  clock: { now: () => now },
});
const { send, readAs, sendAs, idOf, makeAgent } = apiOf(h);
const { createTask } = workIn(h, projectPath("ops"));

let now = new Date("2026-11-10T01:00:00.000Z");
let wakes: BoardWakes;
let alice: string;
let workspaceId: string;

/** One the thing happens to: an agent account, a person who chose nothing, and one with every kind on. */
interface Member {
  readonly called: string;
  readonly id: string;
  readonly cookie: string;
}
let members: readonly Member[];
let made = 0;
let under = 0;

const DECISIONS = projectPath("ops", "decisions");
const taskPath = (task: RestTask, more = "") => `${projectPath("ops", "tasks", task.id)}${more}`;
const patched = async (path: string, body: unknown) => {
  const response = await send(alice, "PATCH", path, body);
  expect(response.status, await response.clone().text()).toBe(200);
};
/** A task somebody is at work on, or is to begin. */
const taskOf = (one: Member, more: Record<string, unknown> = {}) =>
  createTask(alice, { title: "The migration", workerIds: [one.id], ...more });
const happened = (kind: Parameters<typeof recordEvent>[1]["kind"], data: Record<string, unknown>) =>
  drizzleOf(h.database).transaction((tx) =>
    recordEvent(tx, { workspaceId, kind, actor: undefined, data, now }),
  );
/** An agent account that reports to somebody: its login, and its own session. */
const accountUnder = async (one: Member) => {
  under += 1;
  const login = `under-${under}`;
  await makeAgent(alice, { login, handle: login, name: "Otto", managerId: one.id });
  return { login, cookie: await h.signIn(login) };
};
const ask = (as: string, more: Record<string, unknown>) =>
  sendAs(restDecisionSchema, as, "POST", DECISIONS, {
    question: "Keep the old mirror a week more?",
    options: [{ label: "Yes" }, { label: "No" }],
    ...more,
  });

/** Every row of the table, in its order: what happens, made to happen to one member. */
const HAPPENS: Readonly<Record<string, (one: Member) => Promise<unknown>>> = {
  "A task is given to it that is its to begin now": (one) => taskOf(one, { state: "ready" }),
  "A task is given to it that is planned for a later day": (one) =>
    taskOf(one, { state: "ready", dueOn: "2026-12-24" }),
  "A task goes up for its review": async (one) => {
    const task = await createTask(alice, { title: "The migration", reviewerId: one.id });
    await patched(taskPath(task), { state: "in_review" });
  },
  "A task it is at work on comes back from review": async (one) => {
    const task = await taskOf(one, { state: "in_review", reviewerId: await idOf(alice) });
    await wakes.sweep();
    await read(one);
    await patched(taskPath(task), { state: "in_progress" });
  },
  "A comment names it": async (one) => {
    const task = await createTask(alice, { title: "The migration" });
    await comment(task, `@${one.called} is this still due?`);
  },
  "A comment is written on a task it is at work on": async (one) => {
    const task = await taskOf(one);
    await wakes.sweep();
    await read(one);
    await comment(task, "Is this still due?");
  },
  "A decision is asked of it": (one) => ask(alice, { deciderIds: [one.id] }),
  "A decision it asked is answered": async (one) => {
    const raised = await ask(one.cookie, { deciderIds: [await idOf(alice)] });
    const answered = await send(alice, "POST", `${DECISIONS}/${raised.id}/answer`, { option: "1" });
    expect(answered.status, await answered.clone().text()).toBe(200);
  },
  "The console ends its run, which it had not heard from": async (one) => {
    const task = await taskOf(one, { state: "ready" });
    await wakes.sweep();
    await read(one);
    const run = await sendAs(restRunSchema, one.cookie, "POST", projectPath("ops", "runs"), {
      taskId: task.id,
      agent: "Claude Code",
    });
    const heard = new Date(now.getTime() - 13 * 3_600_000);
    await drizzleOf(h.database)
      .update(runs)
      .set({ lastHeardAt: heard, updatedAt: heard })
      .where(eq(runs.id, run.id));
    expect(
      await endUnheardRuns(h.database, {
        before: new Date(now.getTime() - 12 * 3_600_000),
        now,
        summary: "Not heard from for 12 hours; the console ended the run.",
      }),
    ).toBe(1);
  },
  "It is put in a project": async (one) => {
    made += 1;
    const key = `lab-${made}`;
    await h.project(alice, { key, name: "Lab", visibility: "private" });
    const put = await send(alice, "POST", projectPath(key, "members"), { personId: one.id });
    expect(put.status, await put.clone().text()).toBe(201);
  },
  "An account that reports to it fails, is refused or falls silent": async (one) => {
    const personId = await idOf((await accountUnder(one)).cookie);
    const stands = {
      state: "refused",
      reason: "model_refused",
      stateAt: now,
      heardAt: now,
    } as const;
    await drizzleOf(h.database)
      .insert(agentRunners)
      .values({ personId, ...stands })
      .onConflictDoUpdate({ target: agentRunners.personId, set: stands });
  },
  "An account that reports to it asks a decision and names nobody for it": async (one) =>
    ask((await accountUnder(one)).cookie, {}),
  "Notes wait on the skills it keeps": async (one) => {
    await patched(REST_ROUTES.workspace, { packKeeperId: one.id });
    await happened("workspace.notes_waiting", {});
  },
  "The directory of members is read no more, and it is an administrator": async (one) => {
    await patched(`${REST_ROUTES.people}/${one.id}`, { role: "admin" });
    const failed = (at: Date) =>
      noteDirectoryFailed(h.database, { workspaceId, host: "gh", failure: "unreachable", now: at });
    await failed(new Date(now.getTime() - 4 * 3_600_000));
    await failed(now);
  },
  "Somebody comes in, and it is an administrator": async (one) => {
    await patched(`${REST_ROUTES.people}/${one.id}`, { role: "admin" });
    made += 1;
    // Those who come within minutes of each other are told of together.
    now = new Date(now.getTime() + 10 * 60_000);
    await h.signIn(`new-${made}`);
    await wakes.sweep();
  },
};

async function comment(task: RestTask, body: string) {
  const said = await send(alice, "POST", taskPath(task, "/comments"), { body });
  expect(said.status, await said.clone().text()).toBe(201);
}

/** What a member was told since they last looked. */
const seen = new Map<string, Set<string>>();
async function read(one: Member): Promise<string[]> {
  const { items } = await readAs(
    restNotificationsSchema,
    one.cookie,
    `${REST_ROUTES.notifications}?limit=50`,
  );
  const before = seen.get(one.id) ?? new Set();
  seen.set(one.id, new Set(items.map((item) => item.id)));
  return items.filter((item) => !before.has(item.id)).map((item) => item.kind);
}

/** The table of the specification, a row by what happens: the three cells after it. */
function tableOfTheSpec(): Map<string, readonly string[]> {
  const page = readFileSync(
    new URL("../../../docs/specs/runner/other-consoles.md", import.meta.url),
    "utf8",
  );
  const part = page.split("## What a member is told of there")[1]?.split("\n## ")[0] ?? "";
  return new Map(
    part
      .split("\n")
      .filter((line) => line.startsWith("| ") && !line.startsWith("| What happens"))
      .map((line) => {
        const [what = "", ...cells] = line
          .slice(1, -1)
          .split("|")
          .map((cell) => cell.trim());
        return [what, cells.map((cell) => cell.replaceAll("`", ""))] as const;
      }),
  );
}

beforeAll(async () => {
  alice = await h.signIn("alice");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  ({ id: workspaceId } = await ensureWorkspace(h.database, { name: "Acme", now, rename: false }));
  const mira = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
  const bob = await h.signIn("bob");
  const eli = await h.signIn("eli");
  members = [
    { called: "mira", id: mira, cookie: await h.signIn("carol") },
    { called: "bob", id: await idOf(bob), cookie: bob },
    { called: "eli", id: await idOf(eli), cookie: eli },
  ];
  const all = await send(eli, "PUT", `${REST_ROUTES.notifications}/settings`, {
    kinds: Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, true])),
  });
  expect(all.status).toBe(200);
  wakes = wakesOf(h, { now: () => now });
  await wakes.sweep();
});

afterAll(async () => {
  await wakes?.close();
});

describe("what a member of another console is told of, beside an agent account at its own (ADR-0394)", () => {
  it("is every row the specification has, and no other", () => {
    expect([...tableOfTheSpec().keys()]).toEqual(Object.keys(HAPPENS));
  });

  it.each(Object.entries(HAPPENS))("%s", async (what, happens) => {
    const told: string[] = [];
    for (const one of members) {
      await wakes.sweep();
      for (const each of members) {
        await read(each);
      }
      await happens(one);
      // The console looks at what stands every half a minute (ADR-0404).
      now = new Date(now.getTime() + 60_000);
      await wakes.sweep();
      told.push((await read(one)).join(", ") || "nothing");
    }
    expect(told).toEqual(tableOfTheSpec().get(what));
  });
});
