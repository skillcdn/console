import {
  agentPath,
  REST_ROUTES,
  type RestOwnWake,
  restAgentSessionSchema,
  restOwnWakeRaisedSchema,
  restOwnWakesSchema,
  restSignalsSchema,
  restTranscriptBatchSchema,
  TURN_UNHEARD_LINES,
} from "@skillcdn/console/api";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzleOf } from "./db/client.js";
import { agentRunners, agentWakes, people } from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { apiOf, bearer, boardOf, errorOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The wakes of an agent account's own that come again (ADR-0397): kept once, raised by the
// worker each time by the workspace's clock, one wake however many times passed, with what the
// console knows of how the last one went; moved and taken away by the account, and taken away by
// a supervisor. On a database of its own, nine hours ahead of the clock everyone shares, with a
// clock the test moves and the pass run by hand.

let now = new Date("2026-11-18T01:00:00.000Z");
const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  clock: { now: () => now },
});
const { get, send, readAs, sendAs, makeAgent, commandOf } = apiOf(h);

const OWN = agentPath("me", "wakes");
const DAILY = { at: "09:00" };
let wakes: BoardWakes;
let alice: string;
let bob: string;
let mira: string;
let miraId: string;
let command: string;

const keep = (body: Record<string, unknown>) => send(mira, "POST", OWN, body);
const kept = async (body: Record<string, unknown>) =>
  await sendAs(restOwnWakeRaisedSchema, mira, "POST", OWN, body, 201);
const list = async () => (await readAs(restOwnWakesSchema, mira, OWN)).items;
const one = async (key: string): Promise<RestOwnWake | undefined> =>
  (await list()).find((wake) => wake.key === key);
/** The wakes on the account's record under a key, the oldest first. */
const raised = async (key: string) =>
  (await readAs(restSignalsSchema, alice, `${agentPath("mira", "signals")}?limit=100`)).items
    .filter((signal) => signal.key === key)
    .reverse();
/** The pass, at a moment. */
const at = async (moment: string) => {
  now = new Date(moment);
  await wakes.sweep();
};
/** What the account's runner says it delivered, up to a number. */
const delivered = (number: number) =>
  drizzleOf(h.database)
    .update(agentRunners)
    .set({ delivered: number })
    .where(eq(agentRunners.personId, miraId));

/** A session of the account's, with its events as its runner reports them. */
const session = async (
  events: readonly (readonly [string, string, Record<string, unknown>?])[],
  resumed = false,
  driver = "claude",
) => {
  // One session begins after another, never at once.
  now = new Date(now.getTime() + 1000);
  const { id } = await sendAs(
    restAgentSessionSchema,
    bearer(command),
    "POST",
    agentPath("me", "sessions"),
    {
      product: { driver, name: "Claude Code", version: "2.1.0", tried: true },
      model: "opus",
      effort: null,
      resumed,
      machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    },
  );
  await sendAs(
    restTranscriptBatchSchema,
    bearer(command),
    "POST",
    agentPath("me", "sessions", id, "events"),
    {
      events: events.map(([kind, text, data], index) => ({
        n: index + 1,
        kind,
        at: now.toISOString(),
        text,
        ...(data === undefined ? {} : { data }),
      })),
    },
  );
  return {
    end: () =>
      send(bearer(command), "POST", agentPath("me", "sessions", id, "end"), { how: "stopped" }),
  };
};
const handed = (number: number) => ({
  signal: number,
  kind: "wake",
  source: "person",
  key: "morning-report",
  by: "carol",
  agent: null,
});

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await send(alice, "PATCH", REST_ROUTES.workspace, { timeZone: "Asia/Seoul" });
  miraId = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
  mira = await h.signIn("carol");
  command = await commandOf(mira);
  wakes = wakesOf(h, { now: () => now });
});

afterAll(async () => {
  await wakes?.close();
});

describe("a wake of an account's own that comes again (ADR-0397)", () => {
  it("is kept under a name of its own, its times counted by the workspace's clock", async () => {
    // Ten in the morning in Seoul: nine has passed today, so the next is tomorrow's.
    expect(await kept({ text: "Write the report.", every: DAILY, key: "morning-report" })).toEqual({
      signal: null,
      kept: {
        key: "morning-report",
        at: "2026-11-19T00:00:00.000Z",
        text: "Write the report.",
        createdAt: "2026-11-18T01:00:00.000Z",
        every: DAILY,
      },
    });
    for (const body of [
      // No name, or the name every wake that is raised once has.
      { text: "Without a name.", every: DAILY },
      { text: "Under the usual one.", every: DAILY, key: "wake" },
      // No rhythm, two at once, oftener than an hour, and a moment beside an hour of the clock.
      { text: "Never.", every: {}, key: "other" },
      { text: "Both.", every: { days: ["monday"], monthDay: 1, at: "09:00" }, key: "other" },
      { text: "Both.", every: { hours: 4, at: "09:00" }, key: "other" },
      { text: "Oftener.", every: { hours: 0 }, key: "other" },
      { text: "A moment.", every: DAILY, at: "2026-11-19T00:00:00.000Z", key: "other" },
      // No words, where none are kept under the name.
      { every: DAILY, key: "other" },
    ]) {
      const refused = await keep(body);
      expect([refused.status, await errorOf(refused)], JSON.stringify(body)).toEqual([
        400,
        "request.invalid",
      ]);
    }
    expect((await list()).map((wake) => wake.key)).toEqual(["morning-report"]);
  });

  it("is raised once at its time, says so in one line, and stays kept for the next", async () => {
    await at("2026-11-18T23:59:00.000Z");
    expect(await raised("morning-report")).toEqual([]);
    await at("2026-11-19T00:00:03.000Z");
    await wakes.sweep();
    const [first, ...more] = await raised("morning-report");
    expect(more).toEqual([]);
    expect(first).toMatchObject({
      kind: "wake",
      source: "person",
      by: { login: "carol" },
      text: "Write the report.\n\n(The console raises this by itself every day at 09:00: keep no wake for the next time. To end it: console agent wake me --cancel --key morning-report)",
    });
    expect(await one("morning-report")).toMatchObject({
      at: "2026-11-20T00:00:00.000Z",
      last: { signal: first?.number, at: "2026-11-19T00:00:03.000Z", how: "waiting" },
    });
  });

  it("is one wake however often it came while its agent did not take it", async () => {
    await at("2026-11-20T00:00:03.000Z");
    expect(
      (await raised("morning-report")).map((signal) => signal.text.split("\n").at(-1)),
    ).toEqual([
      "(It came once more while this waited, 2026-11-20 09:00: this one wake is for that time too.)",
    ]);
    await at("2026-11-21T00:00:03.000Z");
    const waiting = await raised("morning-report");
    expect(waiting).toHaveLength(1);
    expect(waiting[0]?.text.split("\n").slice(2)).toEqual([
      expect.stringMatching(/^\(The console raises this by itself every day at 09:00: /),
      "(It came 2 more times while this waited, from 2026-11-20 09:00 on: this one wake is for them too.)",
    ]);
    // A supervisor reads the same beside the account's record.
    const [seen] = (await readAs(restOwnWakesSchema, alice, agentPath("mira", "wakes"))).items;
    expect(seen).toMatchObject({
      at: "2026-11-22T00:00:00.000Z",
      last: { at: "2026-11-19T00:00:03.000Z", how: "waiting" },
      passed: { times: 2, since: "2026-11-20T00:00:00.000Z" },
    });
  });

  it("says how the turn went that took the last one, and nothing of what the turn did", async () => {
    const [first] = await raised("morning-report");
    const number = first?.number ?? 0;
    await delivered(number);
    // Handed over by the runner's word, and its turn not begun in any transcript yet.
    expect((await one("morning-report"))?.last?.how).toBeNull();
    await session([
      ["status", "The session began."],
      ["wake", "Write the report.", handed(number)],
      ["assistant", "Written."],
    ]);
    expect((await one("morning-report"))?.last?.how).toBe("under_way");
    await session(
      [
        ["wake", "Once more.", handed(number)],
        ["status", "The turn completed.", { turn: "completed" }],
      ],
      true,
    );
    // Taken in the session before, which a newer one ended: gone on with there, and completed.
    expect((await one("morning-report"))?.last?.how).toBe("completed");

    await at("2026-11-22T00:00:03.000Z");
    const second = (await raised("morning-report")).at(-1);
    expect(second?.number).toBeGreaterThan(number);
    expect(second?.text).toContain(
      "next time. Last time: 2026-11-19 09:00, its turn completed. To end it",
    );
    // Its runner had the last one's words before two more came: this one says it, once.
    expect(second?.text.split("\n").at(-1)).toBe(
      "(The last one waited for you, and stood for the 2 times that came meanwhile too, from 2026-11-20 09:00 on.)",
    );
    expect(await one("morning-report")).not.toHaveProperty("passed");

    // This one's turn is cut, and nothing goes on with it: the next says so.
    await delivered(second?.number ?? 0);
    const cut = await session([["wake", "Write the report.", handed(second?.number ?? 0)]]);
    await cut.end();
    expect((await one("morning-report"))?.last?.how).toBe("ended");
    // The next session begins with something else, which is not this work gone on with.
    await session([
      ["wake", "Something else.", { ...handed(9_999), key: "other" }],
      ["status", "The turn completed.", { turn: "completed" }],
    ]);
    expect((await one("morning-report"))?.last?.how).toBe("ended");
    await at("2026-11-23T00:00:03.000Z");
    expect((await raised("morning-report")).at(-1)?.text).toContain(
      "Last time: 2026-11-22 09:00, its turn was cut off: see what of it is still to do. To end it",
    );
    expect((await raised("morning-report")).at(-1)?.text).not.toContain("The last one waited");
  });

  it("follows a turn that was cut into the one its runner went on with it in", async () => {
    const number = (await raised("morning-report")).at(-1)?.number ?? 0;
    await delivered(number);
    const cut = await session([["wake", "Write the report.", handed(number)]]);
    await cut.end();
    expect((await one("morning-report"))?.last?.how).toBe("ended");
    await session(
      [
        ["status", "The agent goes on with what was cut.", { cut: "back" }],
        ["assistant", "Going on."],
        ["status", "The turn completed.", { turn: "completed" }],
      ],
      true,
    );
    expect((await one("morning-report"))?.last?.how).toBe("completed");
  });

  it("is moved and said anew under its name, and never lost to a wake that is raised once", async () => {
    // An account that keeps the next one at each raising, as it did before.
    const chained = await keep({
      text: "Write the report, and keep tomorrow's wake.",
      at: "2026-11-24T00:00:00.000Z",
      key: "morning-report",
    });
    expect(chained.status).toBe(409);
    expect(await chained.json()).toMatchObject({
      error: {
        code: "wake.comes_again",
        message: expect.stringMatching(/^morning-report comes again by itself every day at 09:00/),
      },
    });
    // At ten and on workdays, its words staying: the one whose place it takes is said.
    const every = { days: ["monday", "tuesday", "wednesday", "thursday", "friday"], at: "10:00" };
    const moved = await kept({ every, key: "morning-report" });
    expect(moved.kept).toMatchObject({
      text: "Write the report.",
      every,
      at: "2026-11-23T01:00:00.000Z",
    });
    expect(moved.replaced).toMatchObject({ every: DAILY, text: "Write the report." });
    expect(await list()).toHaveLength(1);
    // A wake that is raised once gives its place to one that comes again, and is said too.
    await keep({ text: "Look once.", at: "2026-11-24T00:00:00.000Z", key: "look" });
    const again = await kept({ text: "Look each time.", every: { hours: 4 }, key: "look" });
    expect(again.replaced).toMatchObject({ key: "look", text: "Look once." });
    expect(again.kept?.at).toBe(new Date(now.getTime() + 4 * 60 * 60_000).toISOString());
    expect((await send(mira, "DELETE", agentPath("me", "wakes", "look"))).status).toBe(200);
  });

  it("goes by the workspace's clock as it is set, whenever it was kept", async () => {
    // Friday the 27th, ten in Seoul, is raised; the workspace moves to Berlin before the next.
    await delivered(9_999);
    await at("2026-11-27T01:00:00.000Z");
    await send(alice, "PATCH", REST_ROUTES.workspace, { timeZone: "Europe/Berlin" });
    await at("2026-11-27T01:00:05.000Z");
    // Ten o'clock of the same Friday in Berlin is still to come.
    expect((await one("morning-report"))?.at).toBe("2026-11-27T09:00:00.000Z");
    await send(alice, "PATCH", REST_ROUTES.workspace, { timeZone: "Asia/Seoul" });
    await at("2026-11-27T01:00:10.000Z");
    expect((await one("morning-report"))?.at).toBe("2026-11-30T01:00:00.000Z");
  });

  it("is raised once for the days nobody raised it: the console down, or the account out", async () => {
    const before = (await raised("morning-report")).length;
    await at("2026-12-03T05:00:00.000Z");
    const late = await raised("morning-report");
    expect(late).toHaveLength(before + 1);
    expect(late.at(-1)?.text.split("\n").at(-1)).toBe(
      "(It came 3 more times before the console raised it, from 2026-12-01 10:00 on: this one wake is for them too.)",
    );
    expect((await one("morning-report"))?.at).toBe("2026-12-04T01:00:00.000Z");
    // Out for a week: nothing is raised for it, and nothing of it is lost.
    const stands = (status: "active" | "deactivated") =>
      drizzleOf(h.database)
        .update(people)
        .set({ status, deactivatedAt: status === "active" ? null : now })
        .where(eq(people.id, miraId));
    await stands("deactivated");
    await at("2026-12-10T05:00:00.000Z");
    await stands("active");
    expect(await raised("morning-report")).toHaveLength(before + 1);
    await at("2026-12-10T05:00:05.000Z");
    expect(await raised("morning-report")).toHaveLength(before + 2);
  });

  it("stays due while the hour is full, and is raised when it has room", async () => {
    const before = (await raised("morning-report")).length;
    const full = wakesOf(h, { now: () => now }, { ownWakesPerHour: 0 });
    now = new Date("2026-12-11T01:00:05.000Z");
    await full.sweep();
    await full.close();
    expect(await raised("morning-report")).toHaveLength(before);
    expect((await one("morning-report"))?.at).toBe("2026-12-11T01:00:00.000Z");
    await at("2026-12-11T01:30:00.000Z");
    expect(await raised("morning-report")).toHaveLength(before + 1);
  });

  it("is taken away by a supervisor, which the account is told, and by nobody else", async () => {
    const path = agentPath("mira", "wakes", "morning-report");
    expect([401, 403, 404]).toContain((await send(bob, "DELETE", path)).status);
    // Nobody supervises themselves: its own are taken away as `me`.
    expect((await send(mira, "DELETE", path)).status).toBe(403);
    expect(await list()).toHaveLength(1);
    expect((await send(alice, "DELETE", path)).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await raised("wake:morning-report")).toEqual([
      expect.objectContaining({
        kind: "wake",
        source: "console",
        waits: true,
        text: "@Alice, a supervisor of yours, took away your wake morning-report, which came again every weekday at 10:00. It is raised no more: do not keep it again by yourself. Its words: Write the report.",
      }),
    ]);
    expect(await errorOf(await send(alice, "DELETE", path))).toBe("wake.not_found");
    expect((await get(alice, agentPath("mira", "wakes"))).status).toBe(200);
  });

  it("is taken away while it is being raised, and neither waits for the other", async () => {
    await kept({ key: "weekly-notes", every: { days: ["monday"], at: "09:00" }, text: "Notes." });
    const db = drizzleOf(h.database);
    const { away } = await db.transaction(async (tx) => {
      // As a raising does: the account's runner is held, and the wake moved behind it.
      await tx
        .select({ delivered: agentRunners.delivered })
        .from(agentRunners)
        .where(eq(agentRunners.personId, miraId))
        .for("update");
      const answer = send(alice, "DELETE", agentPath("mira", "wakes", "weekly-notes"));
      await vi.waitFor(async () => {
        const { rows } = await db.execute(
          sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        expect(rows).not.toHaveLength(0);
      }, 10_000);
      await tx
        .update(agentWakes)
        .set({ at: new Date("2027-01-04T00:00:00.000Z") })
        .where(and(eq(agentWakes.personId, miraId), eq(agentWakes.key, "weekly-notes")));
      return { away: answer };
    });
    expect((await away).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await raised("wake:weekly-notes")).toHaveLength(1);
  });

  it("tells what came before it was raised from what came while it waited for its agent", async () => {
    await delivered(0);
    now = new Date("2026-12-11T02:00:00.000Z");
    await kept({ key: "mail", every: { hours: 1 }, text: "Read the mail." });
    // The console was down for two of its times: said by the one that is raised.
    await at("2026-12-11T05:00:05.000Z");
    const late =
      "(It came 2 more times before the console raised it, from 2026-12-11 13:00 on: this one wake is for them too.)";
    const [first] = await raised("mail");
    expect(first?.text.split("\n").at(-1)).toBe(late);
    expect(await one("mail")).not.toHaveProperty("passed");
    // And then it waits for its agent.
    await at("2026-12-11T06:00:05.000Z");
    expect((await raised("mail"))[0]?.text.split("\n").slice(-2)).toEqual([
      late,
      "(It came once more while this waited, 2026-12-11 15:00: this one wake is for that time too.)",
    ]);
    // The next says of that one what it may not have been handed over with, and no more.
    await delivered(first?.number ?? 0);
    await at("2026-12-11T07:00:05.000Z");
    expect((await raised("mail")).at(-1)?.text.split("\n").at(-1)).toBe(
      "(The last one waited for you, and stood for the time that came meanwhile too, 2026-12-11 15:00.)",
    );
    // Nor does one whose last was raised late and handed over at once.
    await delivered(9_999);
    await at("2026-12-11T10:00:05.000Z");
    await at("2026-12-11T11:00:05.000Z");
    expect((await raised("mail")).at(-1)?.text).not.toContain("The last one waited");
    expect((await send(mira, "DELETE", agentPath("me", "wakes", "mail"))).status).toBe(200);
  });

  it("says of one its agent never read that it was cut off, since nothing of it was done", async () => {
    await kept({ key: "notes", every: { days: ["tuesday"], at: "09:00" }, text: "The notes." });
    await at("2026-12-15T00:00:03.000Z");
    const number = (await raised("notes")).at(-1)?.number ?? 0;
    // Handed into a turn under way, and stopped before the product came to it: on the record as
    // never read, which delivers it.
    await delivered(number);
    const stopped = await session([
      ["wake", "Something else.", { ...handed(9_998), key: "other" }],
      ["person", "The notes.", { ...handed(number), key: "notes", unread: true }],
    ]);
    await stopped.end();
    expect((await one("notes"))?.last?.how).toBe("ended");
    await at("2026-12-22T00:00:03.000Z");
    expect((await raised("notes")).at(-1)?.text).toContain(
      "Last time: 2026-12-15 09:00, its turn was cut off: see what of it is still to do.",
    );
    expect((await send(mira, "DELETE", agentPath("me", "wakes", "notes"))).status).toBe(200);
  });

  it("says of one whose end nobody heard when it was, and nothing of how it went (ADR-0391)", async () => {
    await kept({ key: "drafts", every: { hours: 4 }, text: "The drafts." });
    await at("2026-12-22T04:00:05.000Z");
    const number = (await raised("drafts")).at(-1)?.number ?? 0;
    await delivered(number);
    await session([
      ["wake", "The drafts.", { ...handed(number), key: "drafts" }],
      ["status", "It is waited for no longer.", { line: TURN_UNHEARD_LINES[0] }],
    ]);
    expect((await one("drafts"))?.last).toMatchObject({ signal: number, how: null });
    await at("2026-12-22T08:00:10.000Z");
    expect((await raised("drafts")).at(-1)?.text).toContain(
      "Last time: 2026-12-22 13:00. To end it",
    );
    // Nor of one that went on at its product's as its session ended here.
    const next = (await raised("drafts")).at(-1)?.number ?? 0;
    await delivered(next);
    const away = [["wake", "The drafts.", { ...handed(next), key: "drafts" }]] as const;
    const left = await session(away, false, "codex-cloud");
    expect((await one("drafts"))?.last?.how).toBe("under_way");
    await left.end();
    expect((await one("drafts"))?.last).toMatchObject({ signal: next, how: null });
    expect((await send(mira, "DELETE", agentPath("me", "wakes", "drafts"))).status).toBe(200);
  });

  it("is changed with the last one it raised, where that still waits for its agent", async () => {
    await delivered(0);
    await kept({ key: "inbox", every: { hours: 1 }, text: "Read the mail." });
    const from = now.getTime();
    const hours = (count: number) => at(new Date(from + count * 60 * 60_000 + 5000).toISOString());
    await hours(1);
    const [waits] = await raised("inbox");
    const changed = await kept({ key: "inbox", every: { hours: 2 }, text: "Read Bob's mail." });
    expect(changed).toMatchObject({
      replaced: { text: "Read the mail." },
      waiting: waits?.number,
    });
    // It is for the new words now, and so is what comes while it waits.
    await hours(4);
    const [first, ...more] = await raised("inbox");
    expect(more).toEqual([]);
    expect(first?.text.split("\n")).toEqual([
      "Read Bob's mail.",
      "",
      expect.stringMatching(/^\(The console raises this by itself /),
      expect.stringMatching(/^\(It came once more while this waited, /),
    ]);
    // One that was handed over is what it was, and nothing waits of it.
    await delivered(first?.number ?? 0);
    const again = await kept({ key: "inbox", every: { hours: 2 }, text: "Read all mail." });
    expect(again).not.toHaveProperty("waiting");
    expect((await raised("inbox"))[0]?.text).toBe(first?.text);
    expect((await send(mira, "DELETE", agentPath("me", "wakes", "inbox"))).status).toBe(200);
  });

  it("is taken away with the last one it raised, where that still waits for its agent", async () => {
    await delivered(0);
    const wednesdays = { days: ["wednesday"], at: "09:00" };
    for (const key of ["prices", "stock"]) {
      await kept({ key, every: wednesdays, text: `Look at the ${key}.` });
    }
    await at("2026-12-23T00:00:03.000Z");
    const waits = async (key: string) => {
      const [signal] = await raised(key);
      return { number: signal?.number, last: signal?.text.split("\n").at(-1) };
    };
    // By a supervisor: the answer names it, its own words say so, and so does what the account
    // is told, for a runner that had it already.
    const prices = await waits("prices");
    const away = await sendAs(
      restOwnWakesSchema,
      alice,
      "DELETE",
      agentPath("mira", "wakes", "prices"),
    );
    expect(away.waiting).toBe(prices.number);
    expect((await waits("prices")).last).toBe(
      "(A supervisor of yours took this away since: it is not to be done.)",
    );
    expect((await raised("wake:prices"))[0]?.text).toContain(
      `by yourself. The last one it raised, #${prices.number}, still waits for you: it is not to be done either. Its words: Look at the prices.`,
    );
    // By the account, which is answered.
    const stock = await waits("stock");
    const own = await sendAs(restOwnWakesSchema, mira, "DELETE", agentPath("me", "wakes", "stock"));
    expect(own).toEqual({ items: [], waiting: stock.number });
    expect((await waits("stock")).last).toBe("(You took this away since: it is not to be done.)");
    // One that was handed over is the agent's to finish or to leave, and nothing is said of it.
    await kept({ key: "stock", every: wednesdays, text: "Look at the stock." });
    await at("2026-12-30T00:00:03.000Z");
    const taken = (await raised("stock")).at(-1);
    await delivered(taken?.number ?? 0);
    expect(
      await sendAs(restOwnWakesSchema, mira, "DELETE", agentPath("me", "wakes", "stock")),
    ).toEqual({ items: [] });
    expect((await raised("stock")).at(-1)?.text).toBe(taken?.text);
  });

  it("is counted back where a pass went by a clock that ran ahead", async () => {
    await kept({ key: "lines", every: DAILY, text: "The lines." });
    await kept({ key: "look", every: { hours: 4 }, text: "Look." });
    await at("2027-12-31T00:00:03.000Z");
    // Read where they are kept: no session outlives a year.
    const [lines] = await drizzleOf(h.database)
      .select({ at: agentWakes.at })
      .from(agentWakes)
      .where(and(eq(agentWakes.personId, miraId), eq(agentWakes.key, "lines")));
    expect(lines?.at).toEqual(new Date("2028-01-01T00:00:00.000Z"));
    // The first of one that comes every so many hours is a moment its account said, as far off
    // as it may be, and stays that.
    now = new Date("2026-12-30T01:00:00.000Z");
    const first = "2027-01-20T00:00:00.000Z";
    await kept({ key: "later", every: { hours: 4 }, at: first, text: "Later." });
    await at("2026-12-30T01:00:05.000Z");
    expect((await one("lines"))?.at).toBe("2026-12-31T00:00:00.000Z");
    expect((await one("look"))?.at).toBe("2026-12-30T05:00:05.000Z");
    expect((await one("later"))?.at).toBe(first);
  });
});
