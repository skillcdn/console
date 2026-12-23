import {
  COUNT_LIMIT,
  projectPath,
  REST_ROUTES,
  restNotificationsSchema,
  restTaskSchema,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { events, notifications } from "./db/schema.js";
import { apiOf, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// How many notifications a member's list says it holds (ADR-0275): counted as the list reads
// them, those of what they may no longer see left out, and no further than COUNT_LIMIT, which
// reads as that many or more. A long record is written straight to the tables, as the worker's
// passes would have made it over weeks; no pass runs here, so nothing reads those events again.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "carol"],
});
const { readAs, sendAs, idOf } = apiOf(h);

let alice: string;
let bob: string;
let bobId: string;
let carol: string;
let carolId: string;

const listed = async (query: string, cookie = bob) =>
  await readAs(restNotificationsSchema, cookie, `${REST_ROUTES.notifications}${query}`);
const task = async (key: string) =>
  await sendAs(restTaskSchema, alice, "POST", projectPath(key, "tasks"), {
    title: `A task of ${key}`,
  });

/** Tells Bob, or whoever is named, of `n` more comments on the task, wherever it is. */
async function tellBob(taskId: string, n: number, to = bobId) {
  await drizzleOf(h.database).execute(sql`
    with made as (
      insert into ${events} (workspace_id, project_id, kind, actor_id, task_id, data)
      select e.workspace_id, e.project_id, 'task.commented', e.actor_id, e.task_id, e.data
      from ${events} e cross join generate_series(1, ${n})
      where e.task_id = ${taskId} and e.kind = 'task.created'
      returning id, workspace_id, project_id, task_id
    )
    insert into ${notifications} (workspace_id, person_id, event_id, kind, project_id, task_id, created_at)
    select made.workspace_id, ${to}, made.id, 'commented', made.project_id, made.task_id, now()
    from made`);
}

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  bobId = await idOf(bob);
  carol = await h.signIn("carol");
  carolId = await idOf(carol);
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  await h.project(alice, { key: "vault", name: "Vault", visibility: "private" });
});

describe("the count of a member's notifications (ADR-0275)", () => {
  it("counts what the list holds, and none of what the member may no longer see", async () => {
    const open = await task("ops");
    const shut = await task("vault");
    await tellBob(open.id, 10);
    // Told of a private project he is no member of, as one taken off it was: none of it is his.
    await tellBob(shut.id, 3);
    const page = await listed("?limit=4");
    expect(page.items).toHaveLength(4);
    expect(page.more).toBe(true);
    expect(page.total).toBe(10);
    expect((await listed("?limit=4&offset=8")).total).toBe(10);
    expect((await listed("?unread=true")).total).toBe(10);

    // Past the limit, the count stops there: that many or more.
    await tellBob(open.id, COUNT_LIMIT);
    const long = await listed("?limit=20");
    expect(long.items).toHaveLength(20);
    expect(long.more).toBe(true);
    expect(long.total).toBe(COUNT_LIMIT);
    expect((await listed("?unread=true&limit=20")).total).toBe(COUNT_LIMIT);
  });

  it("counts among those the member may still read, past any number they may not (ADR-0279)", async () => {
    // Told of twelve she may read, then of more than the limit, newer, of a private project she
    // is no member of, as one taken off it would have been.
    await tellBob((await task("ops")).id, 12, carolId);
    await tellBob((await task("vault")).id, COUNT_LIMIT + 50, carolId);
    const page = await listed("?limit=20", carol);
    expect(page.items).toHaveLength(12);
    expect(page.more).toBe(false);
    expect(page.total).toBe(12);
    expect((await listed("?unread=true&limit=20", carol)).total).toBe(12);
  });
});
