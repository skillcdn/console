import { MAX_BODY_LENGTH } from "@skillcdn/console/api";
import { eq, sql } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, drizzleOf } from "./client.js";
import { getSchemaStatus, migrateDatabase } from "./migrate.js";
import {
  createCategory,
  findCategory,
  listCategories,
  removeCategory,
  updateCategory,
} from "./queries/categories.js";
import {
  addressDecision,
  answerDecision,
  countWaitingDecisionsFor,
  DecisionError,
  getDecision,
  listDecisions,
  listDecisionsFor,
  listWaitingDecisionsFor,
  raiseDecision,
} from "./queries/decisions.js";
import { EVENTS_CHANNEL, latestEventId, listEventsAfter, type Scope } from "./queries/events.js";
import { createGoal, getGoal, listGoals, updateGoal } from "./queries/goals.js";
import { findPerson, listPeople, type PersonRecord, savePerson } from "./queries/people.js";
import {
  addMember,
  createProject,
  findProjectFor,
  listMembers,
  listProjectsFor,
  ProjectError,
  removeMember,
  updateMember,
  updateProject,
} from "./queries/projects.js";
import {
  endRun,
  endUnheardRuns,
  excerptOf,
  getRun,
  listRuns,
  RunError,
  startRun,
} from "./queries/runs.js";
import {
  createSession,
  deleteSessionsOf,
  endOtherSessionsOf,
  endSession,
  endSessionById,
  endSessionOf,
  findSession,
  listPastSessionsOf,
  listSessionsOf,
  sweepSessions,
  touchSession,
} from "./queries/sessions.js";
import {
  createTask,
  getTask,
  listSubtasks,
  listTasks,
  listTasksUncounted,
  TaskError,
  updateTask,
} from "./queries/tasks.js";
import {
  createToken,
  deleteExpiredTokens,
  deleteToken,
  findToken,
  listTokensOf,
  TokenError,
  touchToken,
} from "./queries/tokens.js";
import { ensureWorkspace, readWorkspaceSettings } from "./queries/workspaces.js";
import { decisions, people, runs, sessions } from "./schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./testing.js";

let testDatabase: TestDatabase;
let database: Database;
let workspaceId: string;
/** The project the board's tests work in. */
let scope: Scope;
let alice: PersonRecord;
let bob: PersonRecord;

const T0 = new Date("2026-01-01T00:00:00Z");
const minutes = (count: number) => new Date(T0.getTime() + count * 60_000);

/** A sign-in that was let in: nobody here is deactivated, and no login is an agent account's. */
function signedIn<T extends object>(result: T | string): T {
  if (typeof result === "string") {
    throw new Error(`the sign-in was refused: ${result}`);
  }
  return result;
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  database = testDatabase.database;
  workspaceId = (await ensureWorkspace(database, { name: "Acme", now: T0 })).id;
  alice = signedIn(
    await savePerson(database, {
      workspaceId,
      host: "gh",
      source: "listed",
      account: {
        hostAccountId: "1001",
        login: "Alice",
        name: "Alice Example",
        avatarUrl: "https://avatars.example/alice.png",
      },
      now: T0,
    }),
  ).person;
  bob = signedIn(
    await savePerson(database, {
      workspaceId,
      host: "gh",
      source: "listed",
      account: { hostAccountId: "1002", login: "bob", name: undefined, avatarUrl: undefined },
      now: T0,
    }),
  ).person;
  const project = await createProject(database, {
    workspaceId,
    actor: { id: alice.id },
    person: alice,
    project: { key: "web", name: "The web app", visibility: "workspace" },
    now: T0,
  });
  scope = { workspaceId, projectId: project.id };
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("migrations", () => {
  it("are applied, idempotently, and readiness sees the schema as current", async () => {
    const empty = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL, {
      empty: true,
    });
    try {
      expect(await getSchemaStatus(empty.database)).toMatchObject({ current: false });
      const first = await migrateDatabase(empty.connectionString);
      const second = await migrateDatabase(empty.connectionString);
      // The latest migration this build ships, whichever it is: the names change with the schema.
      expect(first.latest).toMatch(/^\d{4}_\w+$/);
      expect(second.latest).toBe(first.latest);
      expect(await getSchemaStatus(empty.database)).toEqual({
        current: true,
        expected: first.latest,
      });
      expect(await empty.database.ping()).toBe(true);
    } finally {
      await empty.drop();
    }
  });
});

describe("the workspace", () => {
  it("is one row, renamed by configuration and never duplicated", async () => {
    const again = await ensureWorkspace(database, { name: "Acme Labs", now: minutes(1) });
    expect(again.id).toBe(workspaceId);
    expect((await readWorkspaceSettings(database, workspaceId)).name).toBe("Acme Labs");
  });
});

describe("people", () => {
  it("join once, keyed by the host's id, and keep their id through a rename", async () => {
    const renamed = signedIn(
      await savePerson(database, {
        workspaceId,
        host: "gh",
        source: "listed",
        account: {
          hostAccountId: "1001",
          login: "alice-renamed",
          name: "Alice",
          avatarUrl: undefined,
        },
        now: minutes(2),
      }),
    );
    expect(renamed.joined).toBe(false);
    expect(renamed.person.id).toBe(alice.id);
    expect(renamed.person.login).toBe("alice-renamed");
    expect(renamed.person.avatarUrl).toBeUndefined();
    // Back to how the rest of the file knows her.
    alice = signedIn(
      await savePerson(database, {
        workspaceId,
        host: "gh",
        source: "listed",
        account: {
          hostAccountId: "1001",
          login: "Alice",
          name: "Alice Example",
          avatarUrl: "https://avatars.example/alice.png",
        },
        now: minutes(3),
      }),
    ).person;
    expect(await findPerson(database, workspaceId, alice.id)).toEqual(alice);
    expect(await findPerson(database, workspaceId, "0199c4d8-0000-7000-8000-000000000099")).toBe(
      undefined,
    );
    expect(
      (await listPeople(database, workspaceId, { visible: sql`true` })).map(
        (person) => person.login,
      ),
    ).toEqual(["Alice", "bob"]);
  });

  it("are told to the board when they join, and not again", async () => {
    const { items } = await listEventsAfter(database, { workspaceId, projectId: null }, 0, 100);
    const joined = items.filter((event) => event.kind === "person.joined");
    expect(joined.map((event) => event.actor?.id)).toEqual([alice.id, bob.id]);
  });
});

describe("sessions", () => {
  const nowhere = { address: null, country: null, region: null, city: null };
  const placeAt = (address: string) => ({ ...nowhere, address });

  it("are found by the hash of their token while they last, and touched by use, an address with its place (ADR-0241)", async () => {
    const seoul = { address: "203.0.113.5", country: "KR", region: "Seoul", city: "Seoul" };
    await createSession(database, {
      personId: alice.id,
      tokenHash: "hash-a",
      expiresAt: minutes(60),
      now: T0,
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/144.0",
      from: seoul,
    });
    const found = await findSession(database, "hash-a", minutes(30));
    expect(found?.person.id).toBe(alice.id);
    expect(found?.expiresAt).toEqual(minutes(60));
    expect(found?.address).toBe("203.0.113.5");
    expect(await findSession(database, "hash-a", minutes(60))).toBeUndefined();
    expect(await findSession(database, "hash-b", T0)).toBeUndefined();

    // Seen at another address with no place: the place of the one before goes with it.
    await touchSession(database, found?.id ?? "", {
      now: minutes(30),
      expiresAt: minutes(90),
      from: placeAt("198.51.100.7"),
    });
    const touched = await findSession(database, "hash-a", minutes(61));
    expect(touched?.lastSeenAt).toEqual(minutes(30));
    expect(touched?.expiresAt).toEqual(minutes(90));
    expect(touched?.address).toBe("198.51.100.7");
    // Seen from nowhere the console could tell: where it was seen stays as it was.
    await touchSession(database, found?.id ?? "", {
      now: minutes(40),
      expiresAt: minutes(100),
      from: undefined,
    });
    const [listed] = (await listSessionsOf(database, alice.id, minutes(41))).filter(
      (session) => session.tokenHash === "hash-a",
    );
    expect(listed?.lastSeenAt).toEqual(minutes(40));
    expect(listed?.seen).toEqual(placeAt("198.51.100.7"));
    // Where it signed in from stays whatever it is seen at after.
    expect(listed?.signedIn).toEqual(seoul);
  });

  it("are listed to their person while they last, and ended one by one or all but one (board #309)", async () => {
    await createSession(database, {
      personId: alice.id,
      tokenHash: "hash-list-1",
      expiresAt: minutes(60),
      now: T0,
      userAgent: null,
      from: nowhere,
    });
    await createSession(database, {
      personId: alice.id,
      tokenHash: "hash-list-2",
      expiresAt: minutes(60),
      now: minutes(1),
      userAgent: "a browser",
      from: placeAt("203.0.113.9"),
    });
    await createSession(database, {
      personId: alice.id,
      tokenHash: "hash-list-gone",
      expiresAt: minutes(5),
      now: T0,
      userAgent: null,
      from: nowhere,
    });
    // The last used first, among what this test made; what time has ended is not listed, and
    // goes with the sweep; nobody else's is listed.
    const listed = await listSessionsOf(database, alice.id, minutes(10));
    const hashes = listed.map((session) => session.tokenHash);
    expect(hashes.filter((hash) => hash?.startsWith("hash-list-"))).toEqual([
      "hash-list-2",
      "hash-list-1",
    ]);
    expect(listed.find((session) => session.tokenHash === "hash-list-2")).toMatchObject({
      userAgent: "a browser",
      address: "203.0.113.9",
    });
    // Where no history is kept, what time has ended is removed, and an end removes the row.
    expect(await sweepSessions(database, minutes(10), 0)).toEqual({ expired: 0, removed: 1 });
    expect(await listSessionsOf(database, bob.id, minutes(10))).toHaveLength(0);
    // Ended by id for its person alone, saying whether it was the one the request came on.
    const second = listed.find((session) => session.tokenHash === "hash-list-2");
    const gone = { now: minutes(10), keep: false };
    const one = (personId: string, currentTokenHash: string | undefined, ending = gone) =>
      endSessionOf(
        database,
        { personId, sessionId: second?.id ?? "", currentTokenHash, by: "ended" },
        ending,
      );
    expect(await one(bob.id, undefined)).toBeUndefined();
    // One whose time ended, ended already: as if it were not there.
    expect(
      await one(alice.id, undefined, { now: minutes(24 * 60 * 365), keep: false }),
    ).toBeUndefined();
    expect(await one(alice.id, "hash-list-1")).toEqual({ current: false });
    expect(await one(alice.id, "hash-list-1")).toBeUndefined();
    // Every other but the one kept, by the hash of its token.
    const others = await endOtherSessionsOf(database, alice.id, "hash-list-1", gone);
    expect(others).toBeGreaterThanOrEqual(1);
    expect(
      (await listSessionsOf(database, alice.id, minutes(10))).map((session) => session.tokenHash),
    ).toEqual(["hash-list-1"]);
    expect(await endOtherSessionsOf(database, alice.id, undefined, gone)).toBe(1);
    // Nothing of them is left where no history is kept.
    expect(
      await listPastSessionsOf(database, alice.id, { now: minutes(11), since: T0, limit: 50 }),
    ).toEqual([]);
  });

  it("are kept as past sign-ins when they end, with how and without their hash (ADR-0256)", async () => {
    const DAY = 24 * 60;
    const carol = signedIn(
      await savePerson(database, {
        workspaceId,
        host: "gh",
        source: "listed",
        account: {
          hostAccountId: "1009",
          login: "carol-past",
          name: undefined,
          avatarUrl: undefined,
        },
        now: T0,
      }),
    ).person;
    // An agent account: a command is signed in as nobody else (ADR-0084).
    await drizzleOf(database)
      .update(people)
      .set({
        kind: "agent",
        handle: "carol-past",
        avatarParts: { set: 1, palette: 3, ground: 0, form: 1, material: 0, accent: 0, vein: 7 },
        managerId: alice.id,
      })
      .where(eq(people.id, carol.id));
    const begin = (tokenHash: string, expiresAt: Date, more: object = {}) =>
      createSession(database, {
        personId: carol.id,
        tokenHash,
        expiresAt,
        now: T0,
        userAgent: "a browser",
        from: placeAt("203.0.113.9"),
        signedInWith: "gh",
        ...more,
      });
    const out = await begin("hash-past-out", minutes(DAY));
    const other = await begin("hash-past-other", minutes(DAY));
    const mine = await begin("hash-past-mine", minutes(DAY));
    const watched = await begin("hash-past-watched", minutes(DAY));
    const command = await begin("hash-past-command", minutes(DAY), {
      kind: "command",
      name: "console on a machine",
      signedInWith: null,
    });
    const idle = await begin("hash-past-idle", minutes(5));
    const kept = await begin("hash-past-kept", minutes(DAY));
    expect(kept.signedInWith).toBe("gh");
    expect(command.signedInWith).toBeNull();
    const keep = (at: number) => ({ now: minutes(at), keep: true });
    const end = (
      sessionId: string,
      at: number,
      by: "ended" | "supervisor",
      currentTokenHash?: string,
    ) => endSessionOf(database, { personId: carol.id, sessionId, currentTokenHash, by }, keep(at));

    // Signed out there, by the hash of its token: found by that hash no more, from that moment.
    expect(await findSession(database, "hash-past-out", minutes(9))).toBeDefined();
    expect(await endSession(database, "hash-past-out", keep(10))).toBe(true);
    expect(await findSession(database, "hash-past-out", minutes(10))).toBeUndefined();
    expect(await endSession(database, "hash-past-out", keep(11))).toBe(false);
    // Ended from another session of its member's, by a supervisor, and its own row ended from
    // the session it is: the last signed out.
    expect(await end(other.id, 20, "ended", "hash-past-mine")).toEqual({ current: false });
    expect(await end(watched.id, 30, "supervisor")).toEqual({ current: false });
    expect(await end(mine.id, 40, "ended", "hash-past-mine")).toEqual({ current: true });
    // Ended once: one that ended is not there to end again, nor another person's.
    expect(await end(other.id, 41, "ended")).toBeUndefined();
    expect(
      await endSessionOf(
        database,
        { personId: alice.id, sessionId: kept.id, currentTokenHash: undefined, by: "ended" },
        keep(41),
      ),
    ).toBeUndefined();
    // The command gives its own up.
    expect(await endSessionById(database, command.id, keep(50))).toBe(true);
    expect(await endSessionById(database, command.id, keep(51))).toBe(false);

    // What lives is what did not end, and whose time has not run out.
    const livingAt = async (at: number) =>
      (await listSessionsOf(database, carol.id, minutes(at))).map((session) => session.id);
    expect(await livingAt(60)).toEqual([kept.id]);
    // The past sign-ins, the last ended first: one whose time ran out is among them before any
    // sweep said so, expired when it ran out.
    const pastAt = (at: number, since = T0) =>
      listPastSessionsOf(database, carol.id, { now: minutes(at), since, limit: 50 });
    const past = await pastAt(60);
    expect(past.map((session) => [session.id, session.endedBy, session.endedAt])).toEqual([
      [command.id, "sign_out", minutes(50)],
      [mine.id, "sign_out", minutes(40)],
      [watched.id, "supervisor", minutes(30)],
      [other.id, "ended", minutes(20)],
      [out.id, "sign_out", minutes(10)],
      [idle.id, "expired", minutes(5)],
    ]);
    expect(past[0]).toMatchObject({ kind: "command", name: "console on a machine" });
    expect(past[4]).toMatchObject({
      kind: "browser",
      userAgent: "a browser",
      signedInWith: "gh",
      signedIn: placeAt("203.0.113.9"),
      createdAt: out.createdAt,
    });
    // A row answers no hash, and the table keeps none of one that ended: only what lives, and
    // what ran out and no sweep has marked yet, still holds one.
    expect(Object.keys(past[0] ?? {})).not.toContain("tokenHash");
    const hashesOf = async () =>
      (
        await drizzleOf(database)
          .select({ tokenHash: sessions.tokenHash })
          .from(sessions)
          .where(eq(sessions.personId, carol.id))
          .orderBy(sql`${sessions.tokenHash} asc nulls last`)
      ).map((row) => row.tokenHash);
    expect(await hashesOf()).toEqual([
      "hash-past-idle",
      "hash-past-kept",
      null,
      null,
      null,
      null,
      null,
    ]);
    // Bounded: the newest of them, and none that ended at the window's start or before.
    expect((await pastAt(60, minutes(30))).map((session) => session.id)).toEqual([
      command.id,
      mine.id,
    ]);
    expect(
      (await listPastSessionsOf(database, carol.id, { now: minutes(60), since: T0, limit: 2 })).map(
        (session) => session.id,
      ),
    ).toEqual([command.id, mine.id]);
    expect(await pastAt(60)).toHaveLength(6);
    expect(
      await listPastSessionsOf(database, alice.id, { now: minutes(60), since: T0, limit: 50 }),
    ).not.toContainEqual(expect.objectContaining({ id: out.id }));

    // The sweep says what ran out, at the moment it did, and takes its hash; nothing is old
    // enough to go. A second pass finds nothing to say.
    const history = 30 * DAY * 60_000;
    const mineOf = async (pass: () => Promise<{ expired: number; removed: number }>) => {
      const before = (await pastAt(100 * DAY)).length;
      const swept = await pass();
      return { swept, removed: before - (await pastAt(100 * DAY)).length };
    };
    expect((await sweepSessions(database, minutes(60), history)).expired).toBeGreaterThanOrEqual(1);
    expect(await hashesOf()).toEqual(["hash-past-kept", null, null, null, null, null, null]);
    expect((await pastAt(60)).at(-1)).toMatchObject({
      id: idle.id,
      endedBy: "expired",
      endedAt: minutes(5),
    });
    // Every other but the one kept, each ended from another session; all of them where none is.
    await begin("hash-past-more", minutes(DAY));
    expect(await endOtherSessionsOf(database, carol.id, "hash-past-kept", keep(70))).toBe(1);
    expect(await livingAt(71)).toEqual([kept.id]);
    expect((await pastAt(71))[0]).toMatchObject({ endedBy: "ended", endedAt: minutes(70) });
    expect(await endOtherSessionsOf(database, carol.id, undefined, keep(80))).toBe(1);
    expect(await livingAt(81)).toEqual([]);
    expect(await pastAt(81)).toHaveLength(8);
    // Past the history, a past sign-in is removed: those that ended thirty days before, and
    // not the ones after.
    const later = await mineOf(() => sweepSessions(database, minutes(30 * DAY + 45), history));
    expect(later.removed).toBe(5);
    expect((await pastAt(100 * DAY)).map((session) => session.endedAt)).toEqual([
      minutes(80),
      minutes(70),
      minutes(50),
    ]);
    // With no history, everything past its time goes at once.
    expect((await mineOf(() => sweepSessions(database, minutes(30 * DAY + 45), 0))).removed).toBe(
      3,
    );
    expect(await hashesOf()).toEqual([]);
    // What a row may be is held by the table too: ended with how, and with no hash, or neither.
    const broken = (values: object) =>
      drizzleOf(database)
        .insert(sessions)
        .values({
          personId: carol.id,
          tokenHash: "hash-past-broken",
          createdAt: T0,
          lastSeenAt: T0,
          expiresAt: minutes(5),
          ...values,
        });
    await expect(broken({ endedAt: minutes(5) })).rejects.toThrow();
    await expect(broken({ endedAt: minutes(5), endedBy: "sign_out" })).rejects.toThrow();
    await expect(broken({ tokenHash: null })).rejects.toThrow();
    await expect(
      broken({ tokenHash: null, endedAt: minutes(5), endedBy: "a whim" }),
    ).rejects.toThrow();
    await expect(broken({ signedInWith: "a card" })).rejects.toThrow();
    await broken({ tokenHash: null, endedAt: minutes(5), endedBy: "sign_out" });
    expect(await deleteSessionsOf(database, carol.id)).toBe(1);
  });

  it("stay as they ended when a use of them is noted after the end (ADR-0256)", async () => {
    const DAY = 24 * 60;
    const dana = signedIn(
      await savePerson(database, {
        workspaceId,
        host: "gh",
        source: "listed",
        account: {
          hostAccountId: "1010",
          login: "dana-late",
          name: undefined,
          avatarUrl: undefined,
        },
        now: T0,
      }),
    ).person;
    const begun = await createSession(database, {
      personId: dana.id,
      tokenHash: "hash-late",
      expiresAt: minutes(DAY),
      now: T0,
      userAgent: "a browser",
      from: placeAt("203.0.113.9"),
    });
    // A request found the session at ninety minutes; before the note of that use was written,
    // the session was ended from elsewhere. The note waits for no answer, so it may land last.
    expect(
      await endSessionOf(
        database,
        { personId: dana.id, sessionId: begun.id, currentTokenHash: undefined, by: "ended" },
        { now: minutes(91), keep: true },
      ),
    ).toEqual({ current: false });
    await touchSession(database, begun.id, {
      now: minutes(90),
      expiresAt: minutes(90 + DAY),
      from: placeAt("198.51.100.7"),
    });
    // It is a past sign-in from the moment it ended, at that moment, seen where it was seen
    // while it lived: the late note gives it no time to come.
    const past = await listPastSessionsOf(database, dana.id, {
      now: minutes(92),
      since: T0,
      limit: 50,
    });
    expect(past.map((session) => [session.id, session.endedBy, session.endedAt])).toEqual([
      [begun.id, "ended", minutes(91)],
    ]);
    expect(past[0]).toMatchObject({ lastSeenAt: T0, seen: placeAt("203.0.113.9") });
    const [row] = await drizzleOf(database)
      .select({ expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(eq(sessions.id, begun.id));
    expect(row?.expiresAt).toEqual(minutes(91));
    expect(await listSessionsOf(database, dana.id, minutes(92))).toEqual([]);
    expect(await deleteSessionsOf(database, dana.id)).toBe(1);
  });

  it("end when deleted, when the person signs out of everything, and when time has ended them", async () => {
    await createSession(database, {
      personId: bob.id,
      tokenHash: "hash-bob-1",
      expiresAt: minutes(60),
      now: T0,
      userAgent: null,
      from: nowhere,
    });
    await createSession(database, {
      personId: bob.id,
      tokenHash: "hash-bob-2",
      expiresAt: minutes(5),
      now: T0,
      userAgent: null,
      from: nowhere,
    });
    const gone = { now: minutes(1), keep: false };
    expect(await endSession(database, "hash-bob-1", gone)).toBe(true);
    expect(await endSession(database, "hash-bob-1", gone)).toBe(false);
    expect((await sweepSessions(database, minutes(10), 0)).removed).toBe(1);
    await createSession(database, {
      personId: bob.id,
      tokenHash: "hash-bob-3",
      expiresAt: minutes(60),
      now: T0,
      userAgent: null,
      from: nowhere,
    });
    expect(await deleteSessionsOf(database, bob.id)).toBe(1);
    expect(await findSession(database, "hash-bob-3", T0)).toBeUndefined();
  });
});

describe("tasks", () => {
  it("are numbered in order, with defaults for what was not said", async () => {
    const first = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Write the release notes" },
      now: minutes(10),
    });
    const second = await createTask(database, {
      scope,
      actor: bob,
      task: {
        title: "Ship",
        body: "# Plan",
        state: "ready",
        priority: "high",
        workerIds: [alice.id],
        links: [{ url: "https://github.com/acme/app/pull/1", label: null }],
      },
      now: minutes(11),
    });
    expect([first.number, second.number]).toEqual([1, 2]);
    expect(first).toMatchObject({
      title: "Write the release notes",
      body: "",
      state: "idea",
      priority: "normal",
      owner: alice,
      workers: [],
      parentId: undefined,
      links: [],
      openDecisions: 0,
      createdAt: minutes(10),
    });
    expect(second).toMatchObject({
      state: "ready",
      priority: "high",
      owner: bob,
      workers: [alice],
      links: [{ url: "https://github.com/acme/app/pull/1", label: null }],
    });
    expect(await getTask(database, scope, second.id)).toEqual(second);
    expect((await listTasks(database, scope, { limit: 10 })).items.map((t) => t.number)).toEqual([
      2, 1,
    ]);
    expect(
      (await listTasks(database, scope, { state: "ready", limit: 10 })).items.map((t) => t.number),
    ).toEqual([2]);
    // A page at a time: the next page begins where the last one ended, and says when nothing follows.
    const firstPage = await listTasks(database, scope, { limit: 1 });
    expect(firstPage.items.map((t) => t.number)).toEqual([2]);
    expect(firstPage.more).toBe(true);
    const secondPage = await listTasks(database, scope, { limit: 1, offset: 1 });
    expect(secondPage.items.map((t) => t.number)).toEqual([1]);
    expect(secondPage.more).toBe(false);
    // The same page read with no count, as a plugin reads the board: the rows and whether more follow.
    expect(await listTasksUncounted(database, scope, { limit: 1 })).toEqual({
      items: firstPage.items,
      more: true,
    });
    expect(firstPage.total).toBe(2);
  });

  it("refuse a worker who is not of the workspace, and a parent that is not a task", async () => {
    await expect(
      createTask(database, {
        scope,
        actor: alice,
        task: { title: "x", workerIds: ["0199c4d8-0000-7000-8000-000000000099"] },
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "task.invalid_worker" });
    await expect(
      createTask(database, {
        scope,
        actor: alice,
        task: { title: "x", parentId: "0199c4d8-0000-7000-8000-000000000099" },
        now: T0,
      }),
    ).rejects.toBeInstanceOf(TaskError);
    // In a private project, only those listed may be assigned; and its tasks are numbered on their own.
    const own = await createProject(database, {
      workspaceId,
      actor: { id: alice.id },
      person: alice,
      project: { key: "own", name: "Alice's own" },
      now: T0,
    });
    const inOwn = { workspaceId, projectId: own.id };
    await expect(
      createTask(database, {
        scope: inOwn,
        actor: alice,
        task: { title: "x", workerIds: [bob.id] },
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "task.invalid_worker" });
    const first = await createTask(database, {
      scope: inOwn,
      actor: alice,
      task: { title: "The first of its own", workerIds: [alice.id] },
      now: T0,
    });
    expect(first.number).toBe(1);
    expect(await getTask(database, scope, first.id)).toBeUndefined();
    expect(await getTask(database, inOwn, first.id)).toMatchObject({ number: 1 });
  });

  it("record a move and an edit as the events they are, and nothing for no change", async () => {
    const task = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Review the design" },
      now: minutes(20),
    });
    const before = await latestEventId(database, workspaceId);

    const moved = await updateTask(database, {
      scope,
      actor: bob,
      taskId: task.id,
      patch: { state: "in_progress" },
      now: minutes(21),
    });
    expect(moved.state).toBe("in_progress");
    expect(moved.updatedAt).toEqual(minutes(21));

    const edited = await updateTask(database, {
      scope,
      actor: bob,
      taskId: task.id,
      patch: { title: "Review the design, again", workerIds: [bob.id], priority: "urgent" },
      now: minutes(22),
    });
    expect(edited).toMatchObject({ title: "Review the design, again", workers: [bob] });

    const same = await updateTask(database, {
      scope,
      actor: bob,
      taskId: task.id,
      patch: { priority: "urgent" },
      now: minutes(23),
    });
    expect(same.updatedAt).toEqual(minutes(22));

    const { items } = await listEventsAfter(database, scope, before, 100);
    expect(items.map((event) => [event.kind, event.data])).toEqual([
      [
        "task.moved",
        { number: task.number, title: "Review the design", from: "idea", to: "in_progress" },
      ],
      [
        "task.updated",
        {
          number: task.number,
          title: "Review the design, again",
          fields: ["title", "priority", "workers"],
          // What each was and became, read where the change was made (ADR-0257).
          changes: {
            title: { from: "Review the design", to: "Review the design, again" },
            priority: { from: "normal", to: "urgent" },
            workers: { added: [bob.id], removed: [] },
          },
          // Whom the change put to work on it, which is what wakes an agent made a worker.
          workersAdded: [bob.id],
        },
      ],
    ]);
    expect(items.every((event) => event.actor?.id === bob.id && event.taskId === task.id)).toBe(
      true,
    );
    await expect(
      updateTask(database, {
        scope,
        actor: bob,
        taskId: "0199c4d8-0000-7000-8000-000000000099",
        patch: { state: "done" },
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "task.not_found" });
  });

  it("break down into subtasks, but never into a loop", async () => {
    const parent = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Launch" },
      now: minutes(30),
    });
    const child = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Write the announcement", parentId: parent.id },
      now: minutes(31),
    });
    const grandchild = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Draft it", parentId: child.id },
      now: minutes(32),
    });
    expect((await listSubtasks(database, scope, parent.id, 10)).map((t) => t.id)).toEqual([
      child.id,
    ]);
    for (const parentId of [parent.id, grandchild.id]) {
      await expect(
        updateTask(database, {
          scope,
          actor: alice,
          taskId: parent.id,
          patch: { parentId },
          now: minutes(33),
        }),
      ).rejects.toMatchObject({ code: "task.invalid_parent" });
    }
    const detached = await updateTask(database, {
      scope,
      actor: alice,
      taskId: grandchild.id,
      patch: { parentId: null },
      now: minutes(34),
    });
    expect(detached.parentId).toBeUndefined();
  });
});

describe("decisions", () => {
  it("are addressed to the raiser unless another of the project is named, and listed for whom they are for (ADR-0042)", async () => {
    const own = await raiseDecision(database, {
      scope,
      actor: alice,
      decision: { question: "Mine to answer?", options: ["Yes", "No"] },
      now: minutes(30),
    });
    expect(own.decider.id).toBe(alice.id);
    const forBob = await raiseDecision(database, {
      scope,
      actor: alice,
      decision: { question: "Bob's to answer?", options: ["Yes", "No"], deciderId: bob.id },
      now: minutes(31),
    });
    expect(forBob.decider.id).toBe(bob.id);
    expect(forBob.raisedBy.id).toBe(alice.id);
    await expect(
      raiseDecision(database, {
        scope,
        actor: alice,
        decision: {
          question: "Nobody's?",
          options: ["a", "b"],
          deciderId: "0199c4d8-0000-7000-8000-0000000000de",
        },
        now: minutes(32),
      }),
    ).rejects.toMatchObject({ code: "decision.invalid_decider" });
    const bobs = await listWaitingDecisionsFor(database, workspaceId, bob, 10);
    expect(bobs.map((item) => item.id)).toContain(forBob.id);
    expect(bobs.map((item) => item.id)).not.toContain(own.id);
    const alices = await listDecisionsFor(database, workspaceId, alice, { limit: 10 });
    expect(alices.items.map((item) => item.id)).toContain(own.id);
    expect(alices.items.map((item) => item.id)).not.toContain(forBob.id);
    expect(alices.more).toBe(false);
    // What Alice asked of others is the other list: Bob's, and not her own.
    const asked = await listDecisionsFor(database, workspaceId, alice, { limit: 10, raised: true });
    expect(asked.items.map((item) => item.id)).toContain(forBob.id);
    expect(asked.items.map((item) => item.id)).not.toContain(own.id);
    // Anyone of the project may still answer: the answered one leaves what waits for Bob.
    await answerDecision(database, {
      scope,
      actor: alice,
      decisionId: forBob.id,
      option: "1",
      own: undefined,
      note: undefined,
      now: minutes(33),
    });
    const record = await listDecisionsFor(database, workspaceId, bob, { limit: 10 });
    expect(record.items.find((item) => item.id === forBob.id)?.answer?.by.id).toBe(alice.id);
    const waiting = await listDecisionsFor(database, workspaceId, bob, { limit: 10, open: true });
    expect(waiting.items.map((item) => item.id)).not.toContain(forBob.id);
  });

  it("list a member's answered ones alone, the last answered first, counted apart from what waits", async () => {
    const raise = (question: string, at: number) =>
      raiseDecision(database, {
        scope,
        actor: alice,
        decision: { question, options: ["Yes", "No"], deciderId: bob.id },
        now: minutes(at),
      });
    const first = await raise("Asked first, answered last?", 40);
    const second = await raise("Asked second, answered first?", 41);
    const open = await raise("Still waiting?", 42);
    const answer = (decisionId: string, at: number) =>
      answerDecision(database, {
        scope,
        actor: bob,
        decisionId,
        option: "1",
        own: undefined,
        note: undefined,
        now: minutes(at),
      });
    await answer(second.id, 43);
    await answer(first.id, 44);
    const all = await listDecisionsFor(database, workspaceId, bob, { limit: 50 });
    const waits = await listDecisionsFor(database, workspaceId, bob, { limit: 50, open: true });
    const record = await listDecisionsFor(database, workspaceId, bob, { limit: 50, open: false });
    // The record holds what was answered and nothing that waits, as a project's does.
    expect(record.items.every((item) => item.answer !== undefined)).toBe(true);
    expect(record.items.map((item) => item.id)).not.toContain(open.id);
    expect(waits.items.map((item) => item.id)).toContain(open.id);
    // Each is counted by itself, and the two make the whole.
    expect(record.total).toBe(record.items.length);
    expect(record.total + waits.total).toBe(all.total);
    // By when each was answered, the last first, whenever it was asked.
    const order = record.items.map((item) => item.id);
    expect(order.indexOf(first.id)).toBe(0);
    expect(order.indexOf(second.id)).toBe(1);
    // A page of it says whether there is more, and how many there are over all its pages.
    const page = await listDecisionsFor(database, workspaceId, bob, {
      limit: 1,
      offset: 1,
      open: false,
    });
    expect(page.items.map((item) => item.id)).toEqual([second.id]);
    expect(page.more).toBe(record.total > 2);
    expect(page.total).toBe(record.total);
    // What the member asked of others is held to the same.
    const asked = await listDecisionsFor(database, workspaceId, alice, {
      limit: 50,
      raised: true,
      open: false,
    });
    expect(asked.items.map((item) => item.id).slice(0, 2)).toEqual([first.id, second.id]);
    expect(asked.items.map((item) => item.id)).not.toContain(open.id);
    // With nothing said of it, the one list is as it was: what waits first, then the answered.
    expect(all.items.slice(0, waits.total).every((item) => item.answer === undefined)).toBe(true);
    expect(all.items.slice(waits.total).every((item) => item.answer !== undefined)).toBe(true);
  });

  it("are raised with numbered options, about a task or not, and counted on the task", async () => {
    const task = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Choose a database" },
      now: minutes(40),
    });
    const raised = await raiseDecision(database, {
      scope,
      actor: alice,
      decision: {
        question: "Which one?",
        body: "Both work.",
        options: ["The first", "The second"],
        taskId: task.id,
      },
      now: minutes(41),
    });
    expect(raised).toMatchObject({
      question: "Which one?",
      body: "Both work.",
      options: [
        { id: "1", label: "The first" },
        { id: "2", label: "The second" },
      ],
      taskId: task.id,
      raisedBy: alice,
      answer: undefined,
    });
    expect((await getTask(database, scope, task.id))?.openDecisions).toBe(1);
    const alone = await raiseDecision(database, {
      scope,
      actor: bob,
      decision: { question: "Lunch?", options: ["Now", "Later"] },
      now: minutes(42),
    });
    expect(alone.taskId).toBeUndefined();
    expect(await getDecision(database, scope, alone.id)).toEqual(alone);
    await expect(
      raiseDecision(database, {
        scope,
        actor: bob,
        decision: {
          question: "About nothing?",
          options: ["a", "b"],
          taskId: "0199c4d8-0000-7000-8000-000000000099",
        },
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "decision.invalid_task" });

    const event = (await listEventsAfter(database, scope, 0, 200)).items.find(
      (candidate) => candidate.decisionId === raised.id,
    );
    expect(event).toMatchObject({
      kind: "decision.raised",
      taskId: task.id,
      data: { question: "Which one?", number: task.number, title: "Choose a database" },
    });
  });

  it("are answered once, with one of their options, and the task's count goes down", async () => {
    const task = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Pick a name" },
      now: minutes(50),
    });
    const raised = await raiseDecision(database, {
      scope,
      actor: alice,
      decision: { question: "Name?", options: ["Console", "Board"], taskId: task.id },
      now: minutes(51),
    });
    await expect(
      answerDecision(database, {
        scope,
        actor: bob,
        decisionId: raised.id,
        option: "3",
        own: undefined,
        note: undefined,
        now: minutes(52),
      }),
    ).rejects.toMatchObject({ code: "decision.no_such_option" });
    const answered = await answerDecision(database, {
      scope,
      actor: bob,
      decisionId: raised.id,
      option: "2",
      own: undefined,
      note: "Shorter.",
      now: minutes(52),
    });
    expect(answered.answer).toEqual({ option: "2", note: "Shorter.", by: bob, at: minutes(52) });
    expect(answered.updatedAt).toEqual(minutes(52));
    expect((await getTask(database, scope, task.id))?.openDecisions).toBe(0);
    await expect(
      answerDecision(database, {
        scope,
        actor: alice,
        decisionId: raised.id,
        option: "1",
        own: undefined,
        note: undefined,
        now: minutes(53),
      }),
    ).rejects.toBeInstanceOf(DecisionError);
    await expect(
      answerDecision(database, {
        scope,
        actor: alice,
        decisionId: "0199c4d8-0000-7000-8000-000000000099",
        option: "1",
        own: undefined,
        note: undefined,
        now: minutes(53),
      }),
    ).rejects.toMatchObject({ code: "decision.not_found" });

    const event = (await listEventsAfter(database, scope, 0, 200)).items.find(
      (candidate) => candidate.kind === "decision.answered" && candidate.decisionId === raised.id,
    );
    expect(event?.data).toEqual({ question: "Name?", option: "Board" });
  });

  it("are answered in the person's own words, kept as one more option marked theirs", async () => {
    const raised = await raiseDecision(database, {
      scope,
      actor: alice,
      decision: { question: "Colour?", options: ["Red", "Blue"] },
      now: minutes(60),
    });
    const answered = await answerDecision(database, {
      scope,
      actor: bob,
      decisionId: raised.id,
      option: undefined,
      own: "Green",
      note: undefined,
      now: minutes(61),
    });
    expect(answered.options).toEqual([
      { id: "1", label: "Red" },
      { id: "2", label: "Blue" },
      { id: "3", label: "Green", own: true },
    ]);
    expect(answered.answer).toEqual({ option: "3", note: undefined, by: bob, at: minutes(61) });
    const event = (await listEventsAfter(database, scope, 0, 200)).items.find(
      (candidate) => candidate.kind === "decision.answered" && candidate.decisionId === raised.id,
    );
    expect(event?.data).toEqual({ question: "Colour?", option: "Green" });
  });

  it("list the ones that wait first, newest first within each", async () => {
    const all = (await listDecisions(database, scope, { limit: 100 })).items;
    const waiting = all.filter((decision) => decision.answer === undefined);
    const done = all.filter((decision) => decision.answer !== undefined);
    expect(all.slice(0, waiting.length)).toEqual(waiting);
    expect(all.slice(waiting.length)).toEqual(done);
    for (const group of [waiting, done]) {
      for (let index = 1; index < group.length; index += 1) {
        const previous = group[index - 1];
        const current = group[index];
        expect(previous !== undefined && current !== undefined).toBe(true);
        if (previous !== undefined && current !== undefined) {
          expect(previous.createdAt.getTime()).toBeGreaterThanOrEqual(current.createdAt.getTime());
        }
      }
    }
    expect((await listDecisions(database, scope, { open: true, limit: 100 })).items).toEqual(
      waiting,
    );
    // The record alone, a page at a time, says how many it holds: what a page that turns it
    // says it is a page of, without reading the rest.
    const record = await listDecisions(database, scope, { open: false, limit: 1 });
    expect(record.items).toEqual(done.slice(0, 1));
    expect(record.total).toBe(done.length);
    expect(record.more).toBe(done.length > 1);
    expect((await listDecisions(database, scope, { limit: 1 })).total).toBe(all.length);
    expect((await listDecisions(database, scope, { open: true, limit: 1 })).total).toBe(
      waiting.length,
    );
  });

  it("are addressed anew while they wait, to people of the project, and the board is told who it is for now (ADR-0096)", async () => {
    const raised = await raiseDecision(database, {
      scope,
      actor: alice,
      decision: { question: "Whose is the look of it?", options: ["Keep", "Change"] },
      now: minutes(700),
    });
    expect(raised.deciders.map((person) => person.id)).toEqual([alice.id]);

    // Bob takes her place: it is his from then on, and no longer hers to find among her own.
    const passed = await addressDecision(database, {
      scope,
      actor: alice,
      decisionId: raised.id,
      deciderIds: [bob.id, bob.id],
      now: minutes(701),
    });
    expect(passed.decider.id).toBe(bob.id);
    expect(passed.deciders.map((person) => person.id)).toEqual([bob.id]);
    expect(passed.raisedBy.id).toBe(alice.id);
    const bobs = await listWaitingDecisionsFor(database, workspaceId, bob, 50);
    expect(bobs.map((item) => item.id)).toContain(raised.id);
    const alices = await listWaitingDecisionsFor(database, workspaceId, alice, 50);
    expect(alices.map((item) => item.id)).not.toContain(raised.id);
    const asked = await listDecisionsFor(database, workspaceId, alice, { limit: 50, raised: true });
    expect(asked.items.map((item) => item.id)).toContain(raised.id);
    const told = (await listEventsAfter(database, scope, 0, 500)).items.filter(
      (candidate) => candidate.decisionId === raised.id && candidate.kind === "decision.addressed",
    );
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      actor: { id: alice.id },
      data: {
        question: "Whose is the look of it?",
        deciders: [bob.login],
        decidersAdded: [bob.id],
      },
    });

    // The same people in the same order write nothing; one more named is one more event, which
    // names the one added alone.
    await addressDecision(database, {
      scope,
      actor: bob,
      decisionId: raised.id,
      deciderIds: [bob.id],
      now: minutes(702),
    });
    const both = await addressDecision(database, {
      scope,
      actor: bob,
      decisionId: raised.id,
      deciderIds: [bob.id, alice.id],
      now: minutes(703),
    });
    expect(both.deciders.map((person) => person.id)).toEqual([bob.id, alice.id]);
    const after = (await listEventsAfter(database, scope, 0, 500)).items.filter(
      (candidate) => candidate.decisionId === raised.id && candidate.kind === "decision.addressed",
    );
    expect(after).toHaveLength(2);
    expect(after[1]?.data).toMatchObject({
      deciders: [bob.login, alice.login],
      decidersAdded: [alice.id],
    });

    // Nobody who may not work in the project, nobody at all, and no more than a decision takes.
    await expect(
      addressDecision(database, {
        scope,
        actor: alice,
        decisionId: raised.id,
        deciderIds: [bob.id, "0199c4d8-0000-7000-8000-0000000000de"],
        now: minutes(704),
      }),
    ).rejects.toMatchObject({ code: "decision.invalid_decider" });
    await expect(
      addressDecision(database, {
        scope,
        actor: alice,
        decisionId: raised.id,
        deciderIds: [],
        now: minutes(704),
      }),
    ).rejects.toMatchObject({ code: "decision.invalid_decider" });
    await expect(
      addressDecision(database, {
        scope,
        actor: alice,
        decisionId: raised.id,
        deciderIds: Array.from(
          { length: 11 },
          (_, i) => `0199c4d8-0000-7000-8000-0000000000${(10 + i).toString(16)}`,
        ),
        now: minutes(704),
      }),
    ).rejects.toMatchObject({ code: "decision.too_many_deciders" });
    await expect(
      addressDecision(database, {
        scope,
        actor: alice,
        decisionId: "0199c4d8-0000-7000-8000-000000000099",
        deciderIds: [bob.id],
        now: minutes(704),
      }),
    ).rejects.toMatchObject({ code: "decision.not_found" });
    const unchanged = await getDecision(database, scope, raised.id);
    expect(unchanged?.deciders.map((person) => person.id)).toEqual([bob.id, alice.id]);

    // Once answered it is a record, and stays as it was addressed.
    await answerDecision(database, {
      scope,
      actor: alice,
      decisionId: raised.id,
      option: "1",
      own: undefined,
      note: undefined,
      now: minutes(705),
    });
    await expect(
      addressDecision(database, {
        scope,
        actor: alice,
        decisionId: raised.id,
        deciderIds: [alice.id],
        now: minutes(706),
      }),
    ).rejects.toMatchObject({ code: "decision.answered" });
  });

  it("reach whom they are addressed to when the version before the list raised them", async () => {
    // The migration runs first, and the version before goes on serving until it is replaced: what
    // it raises in that moment comes with no list of those it is addressed to (ADR-0057).
    const raised = await raiseDecision(database, {
      scope,
      actor: alice,
      decision: { question: "Raised in a rollout?", options: ["Yes", "No"], deciderId: bob.id },
      now: minutes(600),
    });
    const before = await countWaitingDecisionsFor(database, workspaceId, bob);
    await drizzleOf(database)
      .update(decisions)
      .set({ deciderIds: [] })
      .where(eq(decisions.id, raised.id));

    const waiting = await listWaitingDecisionsFor(database, workspaceId, bob, 50);
    expect(waiting.map((item) => item.id)).toContain(raised.id);
    expect(await countWaitingDecisionsFor(database, workspaceId, bob)).toBe(before);
    const bobs = await listDecisionsFor(database, workspaceId, bob, { limit: 50 });
    expect(bobs.items.map((item) => item.id)).toContain(raised.id);
    const asked = await listDecisionsFor(database, workspaceId, alice, { limit: 50, raised: true });
    expect(asked.items.map((item) => item.id)).toContain(raised.id);
  });
});

describe("events", () => {
  it("are read from a number on, a page at a time", async () => {
    const latest = await latestEventId(database, workspaceId);
    const first = await listEventsAfter(database, scope, 0, 3);
    expect(first.items).toHaveLength(3);
    expect(first.more).toBe(true);
    expect(first.items.map((event) => event.id)).toEqual(
      [...first.items.map((event) => event.id)].sort((a, b) => a - b),
    );
    const rest = await listEventsAfter(database, scope, first.items[2]?.id ?? 0, 1000);
    expect(rest.more).toBe(false);
    expect(rest.items.at(-1)?.id).toBe(latest);
    expect((await listEventsAfter(database, scope, latest, 10)).items).toEqual([]);
  });

  it("nudge whoever listens on the channel when one is written", async () => {
    const listener = new Client({ connectionString: testDatabase.connectionString });
    await listener.connect();
    try {
      await listener.query(`listen ${EVENTS_CHANNEL}`);
      const nudged = new Promise<string>((resolve) => {
        listener.once("notification", (message) => resolve(message.channel));
      });
      await createTask(database, {
        scope,
        actor: alice,
        task: { title: "Wake the feed" },
        now: minutes(60),
      });
      expect(await nudged).toBe(EVENTS_CHANNEL);
    } finally {
      await listener.end();
    }
  });
});

describe("tokens", () => {
  it("are found by their hash while they last, noted when used, and listed newest first", async () => {
    const first = await createToken(database, {
      personId: alice.id,
      name: "first",
      tokenHash: "tok-a",
      expiresAt: minutes(60),
      now: T0,
      limit: 3,
    });
    expect(first.lastUsedAt).toBeUndefined();
    const second = await createToken(database, {
      personId: alice.id,
      name: "second",
      tokenHash: "tok-b",
      expiresAt: minutes(5),
      now: minutes(1),
      limit: 3,
    });
    // One without an expiry is good whenever.
    const forever = await createToken(database, {
      personId: alice.id,
      name: "forever",
      tokenHash: "tok-c",
      expiresAt: undefined,
      now: minutes(2),
      limit: 3,
    });
    expect(forever.expiresAt).toBeUndefined();
    expect((await findToken(database, "tok-c", minutes(100_000)))?.token.id).toBe(forever.id);
    const found = await findToken(database, "tok-a", minutes(30));
    expect(found?.person.id).toBe(alice.id);
    expect(found?.token.id).toBe(first.id);
    expect(await findToken(database, "tok-a", minutes(60))).toBeUndefined();
    expect(await findToken(database, "tok-nothing", T0)).toBeUndefined();
    await touchToken(database, first.id, minutes(30));
    expect((await findToken(database, "tok-a", minutes(31)))?.token.lastUsedAt).toEqual(
      minutes(30),
    );
    const live = await listTokensOf(database, alice.id, minutes(2));
    expect(live.map((token) => token.id)).toEqual([forever.id, second.id, first.id]);
    const later = await listTokensOf(database, alice.id, minutes(10));
    expect(later.map((token) => token.id)).toEqual([forever.id, first.id]);
  });

  it("are bounded per person, counting only what lasts, and go with time or on request", async () => {
    const token = (name: string, hash: string, expiresAt: Date, now: Date) =>
      createToken(database, { personId: bob.id, name, tokenHash: hash, expiresAt, now, limit: 2 });
    await token("one", "tok-bob-1", minutes(60), T0);
    await token("two", "tok-bob-2", minutes(5), T0);
    await expect(token("three", "tok-bob-3", minutes(60), T0)).rejects.toBeInstanceOf(TokenError);
    // Once the second has ended, there is room again.
    const third = await token("three", "tok-bob-3", minutes(60), minutes(10));
    expect(await deleteToken(database, alice.id, third.id)).toBe(false);
    expect(await deleteToken(database, bob.id, third.id)).toBe(true);
    expect(await deleteToken(database, bob.id, third.id)).toBe(false);
    // Alice's second and Bob's second have ended by now, and are kept three days for their
    // holders to be told; the one without an expiry never does.
    const threeDays = 3 * 24 * 60;
    expect(await deleteExpiredTokens(database, minutes(10))).toBe(0);
    expect(await findToken(database, "tok-bob-2", minutes(10))).toBeUndefined();
    expect(await deleteExpiredTokens(database, minutes(threeDays + 10))).toBe(2);
    expect(await findToken(database, "tok-c", minutes(10))).toBeDefined();
  });
});

describe("projects", () => {
  it("are made with their maker as owner, keyed once per workspace, and seen as each person may", async () => {
    const made = await createProject(database, {
      workspaceId,
      actor: { id: bob.id },
      person: bob,
      project: {
        key: "ops",
        name: "Ops",
        description: "What we run.",
        skillsAddress: "/gh/acme/ops",
      },
      now: minutes(200),
    });
    expect(made).toMatchObject({
      key: "ops",
      name: "Ops",
      description: "What we run.",
      visibility: "private",
      skillsAddress: "/gh/acme/ops",
      role: "owner",
      openDecisions: 0,
      openRuns: 0,
    });
    await expect(
      createProject(database, {
        workspaceId,
        actor: { id: bob.id },
        person: bob,
        project: { key: "ops", name: "Again" },
        now: minutes(201),
      }),
    ).rejects.toMatchObject({ code: "project.key_taken" });
    // Bob is listed; Alice is not, and a private project she is not in is not there for her.
    expect(
      (await listMembers(database, made)).map((member) => [member.person.id, member.role]),
    ).toEqual([[bob.id, "owner"]]);
    expect(await findProjectFor(database, workspaceId, "ops", alice)).toBeUndefined();
    expect((await findProjectFor(database, workspaceId, "ops", bob))?.role).toBe("owner");
    // The open project is everyone's, as a member; an administrator is an owner everywhere.
    expect((await findProjectFor(database, workspaceId, "web", bob))?.role).toBe("member");
    expect((await findProjectFor(database, workspaceId, "web", alice))?.role).toBe("owner");
    const administrator = { ...bob, role: "admin" as const };
    expect((await findProjectFor(database, workspaceId, "own", administrator))?.role).toBe("owner");
    expect(
      (await listProjectsFor(database, workspaceId, bob)).map((project) => project.key),
    ).toEqual(["ops", "web"]);
    expect(
      (await listProjectsFor(database, workspaceId, alice)).map((project) => project.key),
    ).toEqual(["own", "web"]);
    expect(await findProjectFor(database, workspaceId, "nothing", administrator)).toBeUndefined();
  });

  it("list people with a role each, change them, and tell the board of all of it", async () => {
    const ops = await findProjectFor(database, workspaceId, "ops", bob);
    if (ops === undefined) {
      throw new Error("ops is bob's");
    }
    const inOps = { workspaceId, projectId: ops.id };
    const before = await latestEventId(database, workspaceId);
    const added = await addMember(database, {
      ...inOps,
      actor: { id: bob.id },
      personId: alice.id,
      role: "member",
      now: minutes(210),
    });
    expect(added).toMatchObject({ role: "member", addedAt: minutes(210) });
    expect(added.person.id).toBe(alice.id);
    expect((await findProjectFor(database, workspaceId, "ops", alice))?.role).toBe("member");
    await expect(
      addMember(database, {
        ...inOps,
        actor: { id: bob.id },
        personId: alice.id,
        role: "owner",
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "member.exists" });
    await expect(
      addMember(database, {
        ...inOps,
        actor: { id: bob.id },
        personId: "0199c4d8-0000-7000-8000-000000000099",
        role: "member",
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "member.invalid_person" });
    const promoted = await updateMember(database, {
      ...inOps,
      actor: { id: bob.id },
      personId: alice.id,
      role: "owner",
      now: minutes(211),
    });
    expect(promoted.role).toBe("owner");
    // Said again, nothing is written.
    await updateMember(database, {
      ...inOps,
      actor: { id: bob.id },
      personId: alice.id,
      role: "owner",
      now: minutes(212),
    });
    await removeMember(database, {
      ...inOps,
      actor: { id: bob.id },
      personId: alice.id,
      now: minutes(213),
    });
    expect(await findProjectFor(database, workspaceId, "ops", alice)).toBeUndefined();
    await expect(
      removeMember(database, { ...inOps, actor: { id: bob.id }, personId: alice.id, now: T0 }),
    ).rejects.toBeInstanceOf(ProjectError);
    const renamed = await updateProject(database, {
      projectId: ops.id,
      actor: { id: bob.id, agent: "a script" },
      person: bob,
      patch: { name: "Operations", visibility: "workspace", skillsAddress: null },
      now: minutes(214),
    });
    expect(renamed).toMatchObject({
      name: "Operations",
      visibility: "workspace",
      skillsAddress: undefined,
    });
    expect((await findProjectFor(database, workspaceId, "ops", alice))?.role).toBe("member");
    const { items } = await listEventsAfter(database, inOps, before, 100);
    expect(items.map((event) => [event.kind, event.agent, event.data])).toEqual([
      [
        "project.member_added",
        undefined,
        { key: "ops", name: "Ops", login: "Alice", role: "member", memberId: alice.id },
      ],
      [
        "project.member_changed",
        undefined,
        { key: "ops", name: "Ops", login: "Alice", role: "owner", memberId: alice.id },
      ],
      [
        "project.member_removed",
        undefined,
        { key: "ops", name: "Ops", login: "Alice", memberId: alice.id },
      ],
      [
        "project.updated",
        "a script",
        { key: "ops", name: "Operations", fields: ["name", "visibility", "skillsAddress"] },
      ],
    ]);
  });
});

describe("runs", () => {
  it("take a task for a person, taking over a run still open on it, and not a closed one", async () => {
    const task = await createTask(database, {
      scope,
      actor: bob,
      task: { title: "Index the docs", state: "ready" },
      now: minutes(100),
    });
    let run = await startRun(database, {
      scope,
      actor: alice,
      tokenId: undefined,
      taskId: task.id,
      agent: "Codex",
      now: minutes(101),
    });
    expect(run).toMatchObject({ status: "running", agent: "Codex", reports: [], artifacts: [] });
    expect(run.person.id).toBe(alice.id);
    const ofRun = (await listEventsAfter(database, { ...scope, runId: run.id }, 0, 100)).items;
    expect(ofRun.map((event) => [event.kind, event.agent])).toEqual([["run.started", "Codex"]]);
    const ofTask = (await listEventsAfter(database, { ...scope, taskId: task.id }, 0, 100)).items;
    expect(ofTask.map((event) => [event.kind, event.agent])).toEqual([
      ["task.created", undefined],
      ["run.started", "Codex"],
      ["task.moved", "Codex"],
      ["task.updated", "Codex"],
    ]);
    const taken = await getTask(database, scope, task.id);
    expect(taken).toMatchObject({ state: "in_progress", openRuns: 1 });
    expect(taken?.workers.map((worker) => worker.id)).toEqual([alice.id]);
    expect(run.lastHeardAt).toEqual(minutes(101));
    // The board cannot know whether Codex still runs: a second take takes the task over, and
    // the first run ends as abandoned, with a word that says so and an event that says who.
    const second = await startRun(database, {
      scope,
      actor: bob,
      tokenId: undefined,
      taskId: task.id,
      agent: "another",
      now: minutes(102),
    });
    expect(second).toMatchObject({ status: "running", agent: "another" });
    const first = (await listRuns(database, scope, { taskId: task.id, limit: 10 })).items.find(
      (candidate) => candidate.id === run.id,
    );
    expect(first).toMatchObject({
      status: "abandoned",
      summary: "Taken over.",
      endedAt: minutes(102),
    });
    expect((await getTask(database, scope, task.id))?.openRuns).toBe(1);
    const takeover = (await listEventsAfter(database, { ...scope, runId: run.id }, 0, 100)).items;
    expect(takeover.map((event) => [event.kind, event.agent, event.data.agent])).toEqual([
      ["run.started", "Codex", "Codex"],
      ["run.taken_over", "another", "Codex"],
    ]);
    // Alice takes it back for the rest: Bob's run is over in its turn.
    run = await startRun(database, {
      scope,
      actor: alice,
      tokenId: undefined,
      taskId: task.id,
      agent: "Codex",
      now: minutes(102),
    });
    expect(
      (await listRuns(database, scope, { taskId: task.id, open: true, limit: 10 })).items.map(
        (candidate) => candidate.id,
      ),
    ).toEqual([run.id]);
    // Only its person ends it, unless an administrator does; a finished run puts the task up for review.
    await expect(
      endRun(database, {
        scope,
        actor: bob,
        runId: run.id,
        status: "finished",
        summary: undefined,
        now: minutes(103),
      }),
    ).rejects.toBeInstanceOf(RunError);
    const ended = await endRun(database, {
      scope,
      actor: bob,
      runId: run.id,
      status: "abandoned",
      summary: undefined,
      anyone: true,
      now: minutes(103),
    });
    expect(ended).toMatchObject({ status: "abandoned", endedAt: minutes(103) });
    // Given up with no run left on it, the task is back as the first take found it: a run that
    // takes another over keeps the state that one found (ADR-0114).
    expect(await getTask(database, scope, task.id)).toMatchObject({ openRuns: 0, state: "ready" });
    const closed = await createTask(database, {
      scope,
      actor: bob,
      task: { title: "Old", state: "done" },
      now: minutes(104),
    });
    await expect(
      startRun(database, {
        scope,
        actor: alice,
        tokenId: undefined,
        taskId: closed.id,
        agent: "Codex",
        now: minutes(105),
      }),
    ).rejects.toMatchObject({ code: "run.task_closed" });
  });

  it("are ended by the console when not heard from for long enough, unless waiting for an answer (ADR-0041)", async () => {
    const quietTask = await createTask(database, {
      scope,
      actor: bob,
      task: { title: "Quiet work", state: "ready" },
      now: minutes(200),
    });
    const quiet = await startRun(database, {
      scope,
      actor: alice,
      tokenId: undefined,
      taskId: quietTask.id,
      agent: "Codex",
      now: minutes(201),
    });
    const askingTask = await createTask(database, {
      scope,
      actor: bob,
      task: { title: "Asked work", state: "ready" },
      now: minutes(200),
    });
    const asking = await startRun(database, {
      scope,
      actor: alice,
      tokenId: undefined,
      taskId: askingTask.id,
      agent: "Codex",
      now: minutes(202),
    });
    await raiseDecision(database, {
      scope,
      actor: alice,
      decision: { question: "Go on?", options: ["Yes", "No"], runId: asking.id },
      now: minutes(203),
    });
    const recentTask = await createTask(database, {
      scope,
      actor: bob,
      task: { title: "Fresh work", state: "ready" },
      now: minutes(200),
    });
    const recent = await startRun(database, {
      scope,
      actor: alice,
      tokenId: undefined,
      taskId: recentTask.id,
      agent: "Claude Code",
      now: minutes(1700),
    });
    const summary = "Not heard from for 24 hours; the console ended the run.";
    // A day after the quiet run began: it goes; the one waiting for an answer and the fresh one stay.
    const before = minutes(201 + 24 * 60);
    expect(await endUnheardRuns(database, { before, now: minutes(1800), summary })).toBe(1);
    expect(await endUnheardRuns(database, { before, now: minutes(1801), summary })).toBe(0);
    expect(await getRun(database, scope, quiet.id)).toMatchObject({
      status: "abandoned",
      summary,
      endedAt: minutes(1800),
    });
    expect((await getRun(database, scope, asking.id))?.status).toBe("waiting");
    expect((await getRun(database, scope, recent.id))?.status).toBe("running");
    const ofQuiet = (await listEventsAfter(database, { ...scope, runId: quiet.id }, 0, 100)).items;
    expect(ofQuiet.map((event) => [event.kind, event.actor?.id, event.data.reason])).toEqual([
      ["run.started", alice.id, undefined],
      ["run.ended", undefined, "unheard"],
      // The move its end made of the task names the run, so it is among what the run did.
      ["task.moved", undefined, undefined],
    ]);
    // The task is back as the take found it (ADR-0114), moved by the console itself.
    expect((await getTask(database, scope, quietTask.id))?.state).toBe("ready");
    const ofQuietTask = (
      await listEventsAfter(database, { ...scope, taskId: quietTask.id }, 0, 100)
    ).items;
    expect(
      ofQuietTask.map((event) => [event.kind, event.actor?.id, event.data.to]).slice(-2),
    ).toEqual([
      ["run.ended", undefined, undefined],
      ["task.moved", undefined, "ready"],
    ]);
    expect((await getTask(database, scope, askingTask.id))?.state).toBe("in_progress");
  });

  it("leave no task at work behind them: a failed run puts it up for review, one given up puts it back as the take found it (ADR-0114)", async () => {
    const take = (taskId: string, at: number, actor = alice) =>
      startRun(database, {
        scope,
        actor,
        tokenId: undefined,
        taskId,
        agent: "Codex",
        now: minutes(at),
      });
    const end = (runId: string, status: "finished" | "failed" | "abandoned", at: number) =>
      endRun(database, {
        scope,
        actor: alice,
        runId,
        status,
        summary: undefined,
        now: minutes(at),
      });
    const stateOf = async (taskId: string) => (await getTask(database, scope, taskId))?.state;
    const write = (title: string, state: "idea" | "ready" | "in_review", at: number) =>
      createTask(database, { scope, actor: bob, task: { title, state }, now: minutes(at) });

    // Failed: a person looks at what the run ended with, as at a finished one.
    const hard = await write("Cannot be done as written", "ready", 300);
    await end((await take(hard.id, 301)).id, "failed", 302);
    expect(await stateOf(hard.id)).toBe("in_review");
    const moves = (await listEventsAfter(database, { ...scope, taskId: hard.id }, 0, 100)).items
      .filter((event) => event.kind === "task.moved")
      .map((event) => [event.data.from, event.data.to, event.agent]);
    expect(moves).toEqual([
      ["ready", "in_progress", "Codex"],
      ["in_progress", "in_review", "Codex"],
    ]);

    // Given up: back where the take found it, an idea as an idea and a review as a review.
    const idea = await write("Only an idea", "idea", 310);
    await end((await take(idea.id, 311)).id, "abandoned", 312);
    expect(await stateOf(idea.id)).toBe("idea");
    const reviewed = await write("Sent back from review", "in_review", 320);
    await end((await take(reviewed.id, 321)).id, "abandoned", 322);
    expect(await stateOf(reviewed.id)).toBe("in_review");

    // A person moved the task meanwhile: the run's end moves nothing.
    const moved = await write("Moved by hand", "ready", 330);
    const run = await take(moved.id, 331);
    await updateTask(database, {
      scope,
      actor: bob,
      taskId: moved.id,
      patch: { state: "in_review" },
      now: minutes(332),
    });
    await end(run.id, "failed", 333);
    expect(await stateOf(moved.id)).toBe("in_review");
    const again = await take(moved.id, 334);
    await updateTask(database, {
      scope,
      actor: bob,
      taskId: moved.id,
      patch: { state: "idea" },
      now: minutes(335),
    });
    await end(again.id, "abandoned", 336);
    expect(await stateOf(moved.id)).toBe("idea");

    // A task a person put at work by hand is found at work, and is left so.
    const byHand = await write("At work already", "ready", 340);
    await updateTask(database, {
      scope,
      actor: bob,
      taskId: byHand.id,
      patch: { state: "in_progress" },
      now: minutes(341),
    });
    await end((await take(byHand.id, 342)).id, "abandoned", 343);
    expect(await stateOf(byHand.id)).toBe("in_progress");

    // A run from before the state was kept gives the task back as ready.
    const old = await write("Taken before the change", "idea", 350);
    const before = await take(old.id, 351);
    await drizzleOf(database)
      .update(runs)
      .set({ taskStateBefore: null })
      .where(eq(runs.id, before.id));
    await end(before.id, "abandoned", 352);
    expect(await stateOf(old.id)).toBe("ready");
  });

  it("say the first words of a report, in one line, bounded", () => {
    expect(excerptOf("# Found it\n\nThe parser trusts its input.")).toBe("Found it");
    expect(excerptOf("\n\n- first   point\nsecond")).toBe("first point");
    expect(excerptOf("See ![the sketch](shot.png) and **this** too, __then__ `that`")).toBe(
      "See the sketch and this too, then `that`",
    );
    expect(excerptOf("")).toBe("");
    expect(excerptOf("x".repeat(300))).toHaveLength(140);
  });

  it("say a picture by its words on any line, and walk a line of pictures that never end once", () => {
    // What a picture is, said as a pattern: the excerpt says the same by its words on any line.
    const picture = /!\[([^\]]*)\]\([^)]*\)/g;
    const byPattern = (line: string) =>
      line
        .replaceAll(picture, (_, words: string) => words)
        .trim()
        .replaceAll(/\s+/g, " ");
    const pieces = [..."![]()a ", "![", "](", "![a](b)", "![a b]", "(b)", "!![", "]]("];
    // The same lines on every run: a generator with a fixed seed.
    let seed = 20_260_102;
    const next = (below: number) => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return Math.floor((seed / 4_294_967_296) * below);
    };
    let withPictures = 0;
    const saidOtherwise: string[] = [];
    for (let round = 0; round < 20_000; round += 1) {
      // A line that begins with a word and stays within an excerpt's length: all of it is said.
      const line = `a${Array.from({ length: 1 + next(16) }, () => pieces[next(pieces.length)]).join("")}`;
      const expected = byPattern(line);
      withPictures += expected.length < line.trim().replaceAll(/\s+/g, " ").length ? 1 : 0;
      if (line.length >= 140 || excerptOf(line) !== expected) {
        saidOtherwise.push(line);
      }
    }
    expect(saidOtherwise).toEqual([]);
    expect(withPictures).toBeGreaterThan(2_000);

    // A pattern tried from every `![` read on to the line's end from each. These lines are ten
    // times a body's length, where the pattern took most of a minute and the walk takes some
    // milliseconds: the bound stands far from both, so it is not about the machine's pace.
    const length = MAX_BODY_LENGTH * 10;
    const repeated = (piece: string) => piece.repeat(Math.floor(length / piece.length));
    const started = Date.now();
    expect(excerptOf(repeated("!["))).toHaveLength(140);
    expect(excerptOf(`${repeated("![")}]`)).toHaveLength(140);
    expect(excerptOf(repeated("![a]("))).toHaveLength(140);
    expect(excerptOf(`${repeated("![a](")})`)).toBe("a");
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});

describe("the schedule", () => {
  it("keeps the plan in days, and what happened in moments the board sets itself", async () => {
    const task = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Plan the launch", startsOn: "2026-10-20", dueOn: "2026-10-24" },
      now: minutes(40),
    });
    expect(task).toMatchObject({
      startsOn: "2026-10-20",
      dueOn: "2026-10-24",
      startedAt: undefined,
      doneAt: undefined,
    });
    const move = (state: "ready" | "in_progress" | "in_review" | "done", at: number) =>
      updateTask(database, {
        scope,
        actor: bob,
        taskId: task.id,
        patch: { state },
        now: minutes(at),
      });
    // The first move past ready is the start, and it stays.
    const started = await move("in_progress", 41);
    expect(started.startedAt).toEqual(minutes(41));
    expect(started.doneAt).toBeUndefined();
    const reviewed = await move("in_review", 42);
    expect(reviewed.startedAt).toEqual(minutes(41));
    // The move to done is the end; a move back out of done takes it away; done again is now.
    const done = await move("done", 43);
    expect(done.doneAt).toEqual(minutes(43));
    const reopened = await move("ready", 44);
    expect(reopened.doneAt).toBeUndefined();
    expect(reopened.startedAt).toEqual(minutes(41));
    const doneAgain = await move("done", 45);
    expect(doneAgain.doneAt).toEqual(minutes(45));
    // A task written past ready has been started; one written done is done now.
    const written = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Done already", state: "done" },
      now: minutes(46),
    });
    expect(written).toMatchObject({ startedAt: minutes(46), doneAt: minutes(46) });
    // A change of the plan is named on the wire as the API takes it.
    const before = await latestEventId(database, workspaceId);
    const replanned = await updateTask(database, {
      scope,
      actor: alice,
      taskId: task.id,
      patch: { startsOn: null, dueOn: "2026-10-30" },
      now: minutes(47),
    });
    expect(replanned).toMatchObject({ startsOn: undefined, dueOn: "2026-10-30" });
    const { items } = await listEventsAfter(database, scope, before, 10);
    expect(items.map((event) => [event.kind, event.data.fields])).toEqual([
      ["task.updated", ["startsOn", "dueOn"]],
    ]);
  });

  it("says of a task when the last of its runs to end ended, read from the runs (ADR-0159)", async () => {
    const task = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Worked twice" },
      now: minutes(48),
    });
    expect(task.lastRunEndedAt).toBeUndefined();
    const run = async (from: number, to: number | undefined) => {
      const begun = await startRun(database, {
        scope,
        actor: bob,
        tokenId: undefined,
        agent: "Claude Code",
        taskId: task.id,

        now: minutes(from),
      });
      if (to !== undefined) {
        await endRun(database, {
          scope,
          actor: bob,
          runId: begun.id,
          status: "finished",
          summary: undefined,
          now: minutes(to),
        });
      }
    };
    const read = async () =>
      (await listTasks(database, scope, { limit: 200 })).items.find((one) => one.id === task.id);
    await run(49, 50);
    expect((await read())?.lastRunEndedAt).toEqual(minutes(50));
    // A run still open ends nothing; once it ends, it is the last.
    await run(51, undefined);
    expect((await read())?.lastRunEndedAt).toEqual(minutes(50));
    await run(52, 53);
    expect((await read())?.lastRunEndedAt).toEqual(minutes(53));
  });

  it("refuses a due day before the start, a category that is not one, and a goal that is not the project's", async () => {
    const write = (task: Parameters<typeof createTask>[1]["task"]) =>
      createTask(database, { scope, actor: alice, task, now: T0 });
    await expect(
      write({ title: "x", startsOn: "2026-10-24", dueOn: "2026-10-20" }),
    ).rejects.toMatchObject({ code: "task.invalid_dates" });
    await expect(write({ title: "x", category: "nothing" })).rejects.toMatchObject({
      code: "task.invalid_category",
    });
    await expect(
      write({ title: "x", goalId: "0199c4d8-0000-7000-8000-000000000099" }),
    ).rejects.toMatchObject({ code: "task.invalid_goal" });
    const planned = await write({ title: "x", startsOn: "2026-10-20" });
    await expect(
      updateTask(database, {
        scope,
        actor: alice,
        taskId: planned.id,
        patch: { dueOn: "2026-10-01" },
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "task.invalid_dates" });
  });
});

describe("categories", () => {
  it("start as the usual kinds of work, listed by name", async () => {
    const listed = await listCategories(database, workspaceId);
    expect(listed.map((category) => category.key)).toEqual([
      "design",
      "engineering",
      "marketing",
      "operations",
      "product",
    ]);
    expect(listed.find((category) => category.key === "engineering")).toMatchObject({
      name: "Engineering",
      color: "blue",
    });
  });

  it("are made, changed and removed by key, told to the workspace, and kept while tasks use them", async () => {
    const before = await latestEventId(database, workspaceId);
    const actor = { id: alice.id };
    const made = await createCategory(database, {
      workspaceId,
      actor,
      category: { key: "research", name: "Research" },
      now: minutes(50),
    });
    expect(made).toMatchObject({ key: "research", name: "Research", color: "gray" });
    await expect(
      createCategory(database, {
        workspaceId,
        actor,
        category: { key: "research", name: "Again" },
        now: minutes(50),
      }),
    ).rejects.toMatchObject({ code: "category.key_taken" });
    const changed = await updateCategory(database, {
      workspaceId,
      actor,
      key: "research",
      patch: { name: "Research and insight", color: "yellow" },
      now: minutes(51),
    });
    expect(changed).toMatchObject({ name: "Research and insight", color: "yellow" });
    const same = await updateCategory(database, {
      workspaceId,
      actor,
      key: "research",
      patch: { color: "yellow" },
      now: minutes(52),
    });
    expect(same.updatedAt).toEqual(minutes(51));
    // Sorted into it, a task keeps it there; moved out, the category may go.
    const task = await createTask(database, {
      scope,
      actor: alice,
      task: { title: "Interview users", category: "research" },
      now: minutes(53),
    });
    expect(task.category).toEqual({
      key: "research",
      name: "Research and insight",
      color: "yellow",
    });
    await expect(
      removeCategory(database, { workspaceId, actor, key: "research", now: minutes(54) }),
    ).rejects.toMatchObject({ code: "category.in_use" });
    const moved = await updateTask(database, {
      scope,
      actor: alice,
      taskId: task.id,
      patch: { category: null },
      now: minutes(55),
    });
    expect(moved.category).toBeUndefined();
    await removeCategory(database, { workspaceId, actor, key: "research", now: minutes(56) });
    expect(await findCategory(database, workspaceId, "research")).toBeUndefined();
    await expect(
      removeCategory(database, { workspaceId, actor, key: "research", now: minutes(57) }),
    ).rejects.toMatchObject({ code: "category.not_found" });
    const { items } = await listEventsAfter(database, { workspaceId, projectId: null }, before, 10);
    expect(items.map((event) => [event.kind, event.data])).toEqual([
      ["category.created", { key: "research", name: "Research" }],
      [
        "category.updated",
        { key: "research", name: "Research and insight", fields: ["name", "color"] },
      ],
      ["category.removed", { key: "research", name: "Research and insight" }],
    ]);
  });
});

describe("goals", () => {
  it("are set on the roadmap, read in order, counted from their tasks, and changed", async () => {
    const later = await createGoal(database, {
      scope,
      actor: alice,
      goal: { title: "Launch v2", dueOn: "2026-12-31" },
      now: minutes(60),
    });
    expect(later).toMatchObject({
      state: "planned",
      dueOn: "2026-12-31",
      body: "",
      createdBy: alice,
      taskCounts: { idea: 0, ready: 0, in_progress: 0, in_review: 0, done: 0, dropped: 0 },
    });
    const ship = await createGoal(database, {
      scope,
      actor: alice,
      goal: { title: "Ship v1", body: "What it means.", state: "active", dueOn: "2026-11-15" },
      now: minutes(61),
    });
    const hire = await createGoal(database, {
      scope,
      actor: alice,
      goal: { title: "Hire", state: "active" },
      now: minutes(62),
    });
    // The active first, the sooner due first among them, and a goal with no day last.
    expect(
      (await listGoals(database, scope, { limit: 10 })).items.map((goal) => goal.title),
    ).toEqual(["Ship v1", "Hire", "Launch v2"]);
    for (const [title, state] of [
      ["Define it", "done"],
      ["Build it", "in_progress"],
      ["Doubt it", "dropped"],
    ] as const) {
      await createTask(database, {
        scope,
        actor: bob,
        task: { title, state, goalId: ship.id },
        now: minutes(63),
      });
    }
    expect((await getGoal(database, scope, ship.id))?.taskCounts).toEqual({
      idea: 0,
      ready: 0,
      in_progress: 1,
      in_review: 0,
      done: 1,
      dropped: 1,
    });
    const before = await latestEventId(database, workspaceId);
    const reached = await updateGoal(database, {
      scope,
      actor: alice,
      goalId: ship.id,
      patch: { title: "Shipped v1", state: "done" },
      now: minutes(64),
    });
    expect(reached).toMatchObject({ title: "Shipped v1", state: "done" });
    const same = await updateGoal(database, {
      scope,
      actor: alice,
      goalId: ship.id,
      patch: { state: "done" },
      now: minutes(65),
    });
    expect(same.updatedAt).toEqual(minutes(64));
    const { items } = await listEventsAfter(database, { ...scope, goalId: ship.id }, 0, 10);
    expect(items.map((event) => [event.kind, event.data])).toEqual([
      ["goal.created", { title: "Ship v1" }],
      ["goal.updated", { title: "Shipped v1", fields: ["title", "state"] }],
    ]);
    expect((await listEventsAfter(database, scope, before, 10)).items).toHaveLength(1);
    await expect(
      updateGoal(database, {
        scope,
        actor: alice,
        goalId: "0199c4d8-0000-7000-8000-000000000099",
        patch: { state: "done" },
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "goal.not_found" });
    // Another project does not find it, nor may its tasks work towards it.
    const other = await createProject(database, {
      workspaceId,
      actor: { id: alice.id },
      person: alice,
      project: { key: "other", name: "Another" },
      now: T0,
    });
    const elsewhere = { workspaceId, projectId: other.id };
    expect(await getGoal(database, elsewhere, ship.id)).toBeUndefined();
    expect(hire.projectId).toBe(scope.projectId);
    await expect(
      createTask(database, {
        scope: elsewhere,
        actor: alice,
        task: { title: "x", goalId: ship.id },
        now: T0,
      }),
    ).rejects.toMatchObject({ code: "task.invalid_goal" });
  });

  it("are planned in days and sorted into a category, as a task is (ADR-0026)", async () => {
    const planned = await createGoal(database, {
      scope,
      actor: alice,
      goal: {
        title: "Planned",
        category: "engineering",
        startsOn: "2026-10-01",
        dueOn: "2026-12-31",
      },
      now: minutes(70),
    });
    expect(planned).toMatchObject({
      category: { key: "engineering", name: "Engineering", color: "blue" },
      startsOn: "2026-10-01",
      dueOn: "2026-12-31",
    });
    await expect(
      createGoal(database, {
        scope,
        actor: alice,
        goal: { title: "x", category: "nope" },
        now: minutes(70),
      }),
    ).rejects.toMatchObject({ code: "goal.invalid_category" });
    await expect(
      createGoal(database, {
        scope,
        actor: alice,
        goal: { title: "x", startsOn: "2026-12-31", dueOn: "2026-10-01" },
        now: minutes(70),
      }),
    ).rejects.toMatchObject({ code: "goal.invalid_dates" });
    expect(
      (await listGoals(database, scope, { limit: 10, category: "engineering" })).items.map(
        (goal) => goal.id,
      ),
    ).toEqual([planned.id]);
    expect(
      (await listGoals(database, scope, { limit: 10, state: "planned", category: "design" })).items,
    ).toEqual([]);
    const before = await latestEventId(database, workspaceId);
    const moved = await updateGoal(database, {
      scope,
      actor: alice,
      goalId: planned.id,
      patch: { category: null, startsOn: null },
      now: minutes(71),
    });
    expect(moved.category).toBeUndefined();
    expect(moved.startsOn).toBeUndefined();
    await expect(
      updateGoal(database, {
        scope,
        actor: alice,
        goalId: planned.id,
        patch: { startsOn: "2027-01-01" },
        now: minutes(72),
      }),
    ).rejects.toMatchObject({ code: "goal.invalid_dates" });
    const { items } = await listEventsAfter(database, scope, before, 10);
    expect(items.map((event) => event.data)).toEqual([
      { title: "Planned", fields: ["category", "startsOn"] },
    ]);
  });
});
