import { randomUUID } from "node:crypto";
import process from "node:process";
import { TURN_UNHEARD_LINES } from "@skillcdn/console/api";
import { type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type Database, drizzleOf } from "../client.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../testing.js";
import { ensureMonths, eventsReceivedBefore, firstReceivedFrom } from "./transcript.js";
import {
  type AccountTurns,
  readAccountTurns,
  TURNS_EVENTS_A_PAGE,
  workedOnSince,
} from "./transcript-turns.js";
import { ensureWorkspace } from "./workspaces.js";

// What a page of an agent account's turns costs the database (ADR-0233): what the page holds, and
// neither the weeks after it nor the months its conversation goes back. Counted in blocks, by the
// database's own count of them, on a history with a long session, and never by a clock. And what
// follows of it: a page whose turns hold more than one goes through ends sooner and says so, and
// no turn is on two pages or on none.

const NOW = new Date("2031-03-29T00:00:00.000Z");
const [EARLIER, MONTH] = ["2031-02", "2031-03"] as const;
const SECOND = 1_000;
const DAY = 86_400 * SECOND;
/** The events of a turn: what woke it, calls and their answers, and that it completed. */
const A_TURN = 125;
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY);

let shared: TestDatabase;
/** One connection, whose own count of the blocks it went through is asked for on it. */
let one: Database;
let workspaceId: string;

const run = async (what: SQL) => await drizzleOf(one).execute(what);

async function account(): Promise<string> {
  const id = randomUUID();
  await run(sql`
    insert into people (id, workspace_id, kind, host, login, status, deactivated_at, erased_at)
    values (${id}, ${workspaceId}, 'agent', 'gh', ${id}, 'deactivated', now(), now())`);
  return id;
}

interface Session {
  readonly id: string;
  readonly month: string;
  readonly personId: string;
  readonly startedAt: Date;
  readonly events: number;
}

/** A session of so many events, a second apart, each received as it happened; `kind` and `data` say what the event `n` is, a turn's of `A_TURN` where they are left out. */
async function session(
  personId: string,
  startedAt: Date,
  events: number,
  options: {
    readonly month?: string;
    readonly resumed?: boolean;
    readonly kind?: SQL;
    readonly data?: SQL;
    readonly text?: SQL;
    readonly received?: SQL;
    readonly driver?: string;
  } = {},
): Promise<Session> {
  const id = randomUUID();
  const month = options.month ?? MONTH;
  const place = sql`(n - 1) % ${sql.raw(String(A_TURN))}`;
  const last = sql.raw(String(A_TURN - 1));
  const kind =
    options.kind ??
    sql`case when ${place} = 0 then 'wake' when ${place} = ${last} then 'status' when ${place} % 2 = 1 then 'tool_call' else 'tool_result' end`;
  const data =
    options.data ??
    sql`case when ${place} = 0 then '{}' when ${place} = ${last} then '{"turn":"completed","read":1000,"cached":900,"written":10,"context":500}'
      else json_build_object('id', 'c' || (n - 1 + ${place} % 2), 'tool', 'Read')::text end`;
  const received = options.received ?? sql`0`;
  if (month !== "2031-01") {
    await run(sql`
      insert into transcript.events (month, session_id, n, person_id, kind, at, received_at, text, data, files)
      select ${month}, ${id}, n, ${personId}, ${kind}, ${startedAt}::timestamptz + n * interval '1 second',
        ${startedAt}::timestamptz + n * interval '1 second' + (${received}) * interval '1 second', ${options.text ?? sql`repeat('a', 200)`}, (${data})::jsonb, '[]'
      from generate_series(1, ${sql.raw(String(events))}) as n`);
  }
  const endedAt = new Date(startedAt.getTime() + (events + 1) * SECOND);
  await run(sql`
    insert into transcript.sessions (id, workspace_id, person_id, month, started_at, product, resumed, machine, events, last_event_at, ended_at, ended)
    values (${id}, ${workspaceId}, ${personId}, ${month}, ${startedAt}, ${JSON.stringify(options.driver === undefined ? {} : { driver: options.driver })}::jsonb, ${options.resumed ?? false}, '{}', ${events}, ${endedAt}, ${endedAt}, 'stopped')`);
  return { id, month, personId, startedAt, events };
}

const read = async (
  personId: string,
  page: { readonly since: Date; readonly before?: Date | undefined; readonly limit?: number },
): Promise<AccountTurns> =>
  await readAccountTurns(one, personId, {
    since: page.since,
    before: page.before,
    limit: page.limit ?? 200,
    reach: daysAgo(30),
  });

/** Every page of an account's turns since a moment, the newest first, each turn by its session's own number: read on from the oldest of the page before. */
async function walked(
  of: Session,
  options: { readonly limit?: number; readonly since?: Date } = {},
): Promise<number[][]> {
  const pages: number[][] = [];
  for (let before: Date | undefined, more = true; more; ) {
    const page = await read(of.personId, {
      since: options.since ?? of.startedAt,
      before,
      ...(options.limit === undefined ? {} : { limit: options.limit }),
    });
    pages.push(page.turns.map((turn) => turn.n));
    before = page.turns.at(-1)?.received;
    // A page that holds none has no moment to read on from: none says that there are more.
    more = page.more && before !== undefined;
    expect([page.more, before === undefined]).not.toEqual([true, true]);
  }
  return pages;
}

/** How many blocks of the transcript's tables and indexes the connection went through so far. */
async function blocks(): Promise<number> {
  await run(sql`select pg_stat_force_next_flush()`);
  const { rows } = await run(sql`
    select sum(coalesce(heap_blks_read, 0) + coalesce(heap_blks_hit, 0) + coalesce(idx_blks_read, 0)
      + coalesce(idx_blks_hit, 0))::float8 as blocks
    from pg_statio_all_tables where schemaname = 'transcript'`);
  return Number(rows[0]?.blocks);
}
async function costOf<T>(what: () => Promise<T>): Promise<{ answer: T; cost: number }> {
  const before = await blocks();
  const answer = await what();
  return { answer, cost: (await blocks()) - before };
}

/** The moment the event `n` of a session was received. */
const momentOf = (of: Session, n: number) => new Date(of.startedAt.getTime() + n * SECOND);

beforeAll(async () => {
  shared = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  one = createDatabase({
    connectionString: shared.connectionString,
    maxConnections: 1,
    connectTimeoutMs: 60_000,
  });
  workspaceId = (await ensureWorkspace(one, { name: "Acme", now: NOW })).id;
  await ensureMonths(one, [EARLIER, MONTH]);
  for (const month of [EARLIER, MONTH]) {
    // Cleaned up by the test alone, whose blocks would else be counted with those of a read.
    await run(
      sql.raw(
        `alter table transcript.events_${month.replace("-", "_")} set (autovacuum_enabled = false)`,
      ),
    );
  }
}, 120_000);
afterAll(async () => {
  await one?.close();
  await shared?.drop();
});

describe("what a page of turns costs", () => {
  /** Turns asked for of either account, and how many events they hold. */
  const TURNS = 20;
  let little: Session;
  let long: Session;
  /** The page's turns in the long session: after so many events of it, and before so many. */
  const BEFORE = 160 * A_TURN;
  const AFTER = 400 * A_TURN;

  beforeAll(async () => {
    little = await session(await account(), daysAgo(20), TURNS * A_TURN);
    const noor = await account();
    // The conversation began a month before, was compacted there, and went on for a session as long.
    await session(noor, daysAgo(40), 160 * A_TURN, {
      month: EARLIER,
      kind: sql`case when n = 5000 then 'status' when n % 100 = 1 then 'wake' when n % 100 = 0 then 'status' else 'assistant' end`,
      data: sql`case when n = 5000 then '{"compacted":"true"}' when n % 100 = 0 then '{"turn":"completed","read":"7"}' else '{}' end`,
    });
    long = await session(noor, daysAgo(20), BEFORE + TURNS * A_TURN + AFTER, { resumed: true });
    await run(sql`vacuum analyze transcript.events`);
  }, 120_000);

  const pageOf = (of: Session, after: number) =>
    read(of.personId, {
      since: momentOf(of, after + 1),
      before: momentOf(of, after + TURNS * A_TURN + 1),
    });

  it("is what the page holds, whatever came before it and after it", async () => {
    const alone = await costOf(() => pageOf(little, 0));
    const amid = await costOf(() => pageOf(long, BEFORE));
    expect(alone.answer.turns).toHaveLength(TURNS);
    expect(amid.answer.turns).toHaveLength(TURNS);
    expect(amid.answer.turns[0]).toMatchObject({
      session: long.id,
      n: BEFORE + (TURNS - 1) * A_TURN + 1,
      tools: (A_TURN - 1) / 2,
      read: 1_000,
    });
    // Twenty-five times as many events lie about it: some searches by an index more, and no scan.
    expect(amid.cost).toBeLessThan(alone.cost + 300);
  });

  it("is found by the index of the events that mark a turn, whose words the queries say", async () => {
    const searched = async () =>
      Number(
        (
          await run(sql`
            select sum(idx_scan)::float8 as scans from pg_stat_all_indexes
            join pg_index on pg_index.indexrelid = pg_stat_all_indexes.indexrelid
            where schemaname = 'transcript' and starts_with(relname, 'events_') and indpred is not null and indkey[0] = 1`)
        ).rows[0]?.scans,
      );
    await blocks();
    const before = await searched();
    await pageOf(long, BEFORE);
    await blocks();
    // Where the page begins and ends, the conversation's last compaction and its last count, and more.
    expect((await searched()) - before).toBeGreaterThanOrEqual(5);
  });

  it("is nothing much for a stretch without a turn, however much came after", async () => {
    const quiet = await costOf(() =>
      read(long.personId, { since: daysAgo(30), before: daysAgo(21) }),
    );
    expect(quiet.answer).toMatchObject({ turns: [], more: false });
    expect(quiet.cost).toBeLessThan(60);
  });

  it("says the conversation as it stands, which goes back further than the page", async () => {
    const { conversation } = await pageOf(long, BEFORE);
    expect(conversation).toEqual({
      since: new Date(daysAgo(40).getTime() + 5_000 * SECOND),
      from: "compacted",
      sessions: 2,
      last: {
        at: momentOf(long, long.events),
        received: momentOf(long, long.events),
        read: 1_000,
        cached: 900,
        written: 10,
        context: 500,
      },
    });
  });

  it("holds as many events as a page goes through at the most, and says that there are more", async () => {
    const all: string[] = [];
    let before: Date | undefined;
    let pages = 0;
    for (;;) {
      const { answer, cost } = await costOf(() =>
        read(long.personId, { since: long.startedAt, before }),
      );
      pages += 1;
      all.push(...answer.turns.map((turn) => `${turn.session} ${turn.n}`));
      // Two hundred turns are asked for, and hold more than a page goes through.
      expect(answer.turns.length).toBeLessThanOrEqual(TURNS_EVENTS_A_PAGE / A_TURN);
      expect(cost).toBeLessThan(TURNS_EVENTS_A_PAGE / 4);
      before = answer.turns.at(-1)?.received;
      if (!answer.more) {
        break;
      }
      expect(answer.turns.length).toBeGreaterThan(100);
    }
    expect(pages).toBeGreaterThan(3);
    // Every turn of the session once, the newest first.
    expect(all).toEqual(
      Array.from(
        { length: long.events / A_TURN },
        (_, turn) => `${long.id} ${long.events - (turn + 1) * A_TURN + 1}`,
      ),
    );
  });
});

describe("a page of turns that are not like others", () => {
  it("shows a turn that holds more events than a page goes through, whole", async () => {
    const events = TURNS_EVENTS_A_PAGE + 5_000;
    const [end, second] = [events + 2 * A_TURN, events + A_TURN].map((n) => sql.raw(String(n)));
    const giant = await session(await account(), daysAgo(9), events + 2 * A_TURN, {
      kind: sql`case when n in (1, ${sql.raw(String(events + 1))}, ${second} + 1) then 'wake' when n in (${sql.raw(String(events))}, ${second}, ${end}) then 'status' else 'tool_call' end`,
      data: sql`case when n in (${sql.raw(String(events))}, ${second}, ${end}) then '{"turn":"completed"}' else '{}' end`,
    });
    const pages: (readonly (readonly number[])[])[] = [];
    for (let before: Date | undefined, more = true; more; ) {
      const page = await read(giant.personId, { since: giant.startedAt, before });
      pages.push(page.turns.map((turn) => [turn.n, turn.tools]));
      before = page.turns.at(-1)?.received;
      more = page.more;
    }
    expect(pages).toEqual([
      // The page went through as many events as it may, and says that there is more.
      [[events + A_TURN + 1, A_TURN - 2]],
      [
        [events + 1, A_TURN - 2],
        [1, events - 2],
      ],
    ]);
  });

  describe("whose newest events begin no turn", () => {
    const GIANT = TURNS_EVENTS_A_PAGE + 5_000;
    const at = (n: number) => sql.raw(String(n));

    it("goes back over them to a turn that holds more than a page goes through", async () => {
      // An ordinary turn, the giant one, and a word that begins none.
      const some = await session(await account(), daysAgo(9), A_TURN + GIANT + 1, {
        kind: sql`case when n in (1, ${at(A_TURN + 1)}) then 'wake' when n in (${at(A_TURN)}, ${at(A_TURN + GIANT)}, ${at(A_TURN + GIANT + 1)}) then 'status' else 'tool_call' end`,
        data: sql`case when n in (${at(A_TURN)}, ${at(A_TURN + GIANT)}) then '{"turn":"completed"}' else '{}' end`,
      });
      expect((await walked(some)).flat()).toEqual([A_TURN + 1, 1]);
    });

    it("goes back over them in the middle of a walk, a turn a page", async () => {
      const giant = A_TURN + 1;
      const [third, fourth] = [giant + GIANT + 1, giant + GIANT + 1 + A_TURN];
      const ends = sql`(${at(A_TURN)}, ${at(giant + GIANT - 1)}, ${at(fourth - 1)}, ${at(fourth + A_TURN - 1)})`;
      const some = await session(await account(), daysAgo(9), fourth + A_TURN - 1, {
        kind: sql`case when n in (1, ${at(giant)}, ${at(third)}, ${at(fourth)}) then 'wake' when n in ${ends} or n = ${at(giant + GIANT)} then 'status' else 'tool_call' end`,
        data: sql`case when n in ${ends} then '{"turn":"completed"}' else '{}' end`,
      });
      expect(await walked(some, { limit: 1 })).toEqual([[fourth], [third], [giant], [1]]);
    });

    it("goes back over a session that has only begun to the turn the one before it stopped in", async () => {
      const noor = await account();
      const stopped = await session(noor, daysAgo(9), GIANT, {
        kind: sql`case when n = 1 then 'wake' else 'tool_call' end`,
        data: sql`'{}'`,
      });
      await session(noor, daysAgo(8), 1, { kind: sql`'status'`, data: sql`'{}'` });
      expect(await walked(stopped)).toEqual([[1]]);
    });

    it("goes back over a turn's end said again and again", async () => {
      const again = await session(await account(), daysAgo(8), 3 * 20, {
        kind: sql`case (n - 1) % 20 when 0 then 'wake' when 1 then 'tool_call' when 2 then 'tool_result' else 'status' end`,
        data: sql`case when (n - 1) % 20 > 2 then '{"turn":"completed","read":"5"}' else '{}' end`,
      });
      expect(await walked(again, { limit: 1 })).toEqual([[41], [21], [1]]);
    });

    it("says that there are none where the stretch holds none", async () => {
      const quiet = await session(await account(), daysAgo(8), A_TURN + 50, {
        kind: sql`case when n = 1 then 'wake' when n <= ${at(A_TURN - 1)} then 'tool_call' else 'status' end`,
        data: sql`case when n >= ${at(A_TURN)} then '{"turn":"completed"}' else '{}' end`,
      });
      expect(
        await read(quiet.personId, { since: momentOf(quiet, A_TURN + 10), limit: 1 }),
      ).toMatchObject({ turns: [], more: false });
    });
  });

  it("is full where the product said again and again that a turn completed, and none was under way", async () => {
    // A turn of four events, and then sixteen times that one completed.
    const again = await session(await account(), daysAgo(8), 60 * 20, {
      kind: sql`case (n - 1) % 20 when 0 then 'wake' when 1 then 'tool_call' when 2 then 'tool_result' else 'status' end`,
      data: sql`case when (n - 1) % 20 > 2 then '{"turn":"completed","read":"5"}' else '{}' end`,
    });
    const page = await read(again.personId, { since: again.startedAt, limit: 30 });
    expect(page.turns.map((turn) => turn.n)).toEqual(
      Array.from({ length: 30 }, (_, turn) => (59 - turn) * 20 + 1),
    );
    expect(page.more).toBe(true);
  });

  it("shows each turn once whose end nobody heard, however few of those beside it completed (ADR-0391)", async () => {
    // Every fifth turn of ten events completes, and in another session not one does.
    for (const ends of [5, 1_000]) {
      const lost = await session(await account(), daysAgo(8), 60 * 10, {
        kind: sql`case (n - 1) % 10 when 0 then 'wake' when 9 then 'status' else 'assistant' end`,
        data: sql`case when n % 10 > 0 then '{}' when (n / 10) % ${sql.raw(String(ends))} = 0
          then '{"turn":"completed","read":"5"}' else json_build_object('line', ${TURN_UNHEARD_LINES[0]}::text)::text end`,
      });
      const all: (readonly [number, string])[] = [];
      for (let before: Date | undefined, more = true; more; ) {
        const page = await read(lost.personId, { since: lost.startedAt, before, limit: 7 });
        expect(page.turns.length).toBeLessThanOrEqual(7);
        all.push(...page.turns.map((turn) => [turn.n, turn.how] as const));
        before = page.turns.at(-1)?.received;
        more = page.more;
      }
      expect(all).toEqual(
        Array.from({ length: 60 }, (_, turn) => [
          (59 - turn) * 10 + 1,
          (60 - turn) % ends === 0 ? "completed" : "unheard",
        ]),
      );
    }
  });

  it("knows the end of a turn its session ended in, but where the product went on without it (ADR-0391)", async () => {
    const howOf = async (driver: string) => {
      const of = await session(await account(), daysAgo(6), 3, {
        driver,
        kind: sql`case n when 1 then 'wake' else 'assistant' end`,
        data: sql`'{}'`,
      });
      return (await read(of.personId, { since: of.startedAt })).turns.map((turn) => turn.how);
    };
    expect(await howOf("codex")).toEqual(["ended"]);
    expect(await howOf("codex-cloud")).toEqual(["unheard"]);
  });

  it("counts to a turn what its sub-agents called long after it, and what those they started did", async () => {
    // The first turn starts a sub-agent that goes on in the background, two hundred turns past it.
    const at = (n: number) => sql.raw(String(n));
    const late = 200 * A_TURN + 10;
    const some = await session(await account(), daysAgo(7), 202 * A_TURN, {
      kind: sql`case when n = 3 or n in (${at(late)}, ${at(late + 1)}, ${at(late + 2)}) then 'tool_call' when n = 4 then 'tool_result'
        when (n - 1) % ${at(A_TURN)} = 0 then 'wake' when n % ${at(A_TURN)} = 0 then 'status' else 'assistant' end`,
      data: sql`case when n = 3 then '{"id":"first","starts":"Explore"}' when n = 4 then '{"id":"first","background":"true"}'
        when n = ${at(late)} then '{"id":"second","starts":"Explore","parent":"first"}'
        when n = ${at(late + 1)} then '{"id":"x","parent":"second"}' when n = ${at(late + 2)} then '{"id":"y","parent":"second"}'
        when n % ${at(A_TURN)} = 0 then '{"turn":"completed"}' else '{}' end`,
    });
    const page = await read(some.personId, {
      since: some.startedAt,
      before: momentOf(some, 2 * A_TURN + 1),
    });
    expect(page.turns.map((turn) => [turn.n, turn.tools, turn.subagentTools])).toEqual([
      [A_TURN + 1, 0, 0],
      [1, 1, 3],
    ]);
    // Beside the turn they were called in, they are not that one's.
    const newest = await read(some.personId, {
      since: momentOf(some, 200 * A_TURN + 1),
    });
    expect(newest.turns.map((turn) => turn.subagentTools)).toEqual([0, 0]);
  });

  it("takes a call by a name of any length, which an index would not", async () => {
    // Longer than an entry of an index may be, and nothing that packs smaller.
    const name = Array.from({ length: 120 }, () => randomUUID()).join("");
    const odd = await session(await account(), daysAgo(6), 6, {
      kind: sql`(array['wake', 'tool_call', 'tool_call', 'tool_call', 'status', 'status'])[n]`,
      data: sql`case n when 2 then json_build_object('id', ${name}::text, 'starts', 'Explore')::text
        when 3 then json_build_object('id', 'a', 'parent', ${name}::text)::text when 4 then json_build_object('id', 'b', 'parent', ${name}::text)::text
        when 5 then '{"turn":"completed"}' else '{}' end`,
    });
    const { turns } = await read(odd.personId, { since: odd.startedAt });
    expect(turns.map((turn) => [turn.tools, turn.subagentTools])).toEqual([[1, 2]]);
  });

  it("says that a conversation began before what is kept, where the session it began in is put away", async () => {
    const mira = await account();
    // Its month has no partition here: put away.
    await session(mira, daysAgo(60), 100, { month: "2031-01" });
    const kept = await session(mira, daysAgo(5), A_TURN, { resumed: true });
    expect((await read(mira, { since: daysAgo(30) })).conversation).toMatchObject({
      from: "kept",
      since: kept.startedAt,
      sessions: 1,
    });
  });
});

describe("where a moment lies in a session", () => {
  it("is found where the clocks of the console's processes lie apart, as a look at every event finds it", async () => {
    // A minute apart at the most, and each event by another process than the one before it.
    const some = await session(await account(), daysAgo(4), 700, {
      received: sql`(n * 7919) % 59 - 29`,
    });
    const record = {
      ...some,
      startedAt: some.startedAt,
      lastEventAt: new Date(NOW.getTime()),
    } as unknown as Parameters<typeof eventsReceivedBefore>[1];
    const { rows } = await run(sql`
      select n, extract(epoch from received_at) * 1000 as at from transcript.events
      where session_id = ${some.id} order by n`);
    const received = rows.map((row) => ({ n: Number(row.n), at: Number(row.at) }));
    for (let second = -40; second < 760; second += 23) {
      const moment = momentOf(some, second);
      const first = received.find(({ at }) => at >= moment.getTime())?.n;
      const last = received.findLast(({ at }) => at < moment.getTime())?.n ?? 0;
      expect([second, await firstReceivedFrom(one, some, moment)]).toEqual([second, first]);
      if (second > 0) {
        expect([second, await eventsReceivedBefore(one, record, [moment])]).toEqual([
          second,
          [last],
        ]);
      }
    }
  });

  it("is found in a few blocks of a long session", async () => {
    const some = await session(await account(), daysAgo(3), 40_000, {
      kind: sql`'assistant'`,
      data: sql`'{}'`,
    });
    const record = {
      ...some,
      lastEventAt: momentOf(some, some.events),
    } as unknown as Parameters<typeof eventsReceivedBefore>[1];
    const { answer, cost } = await costOf(() =>
      eventsReceivedBefore(one, record, [momentOf(some, 10_000), momentOf(some, 30_000)]),
    );
    expect(answer).toEqual([9_999, 29_999]);
    expect(cost).toBeLessThan(400);
  });
});

describe("whether an account worked on after it said that it is ready", () => {
  type Said = readonly [kind: string, data?: Readonly<Record<string, unknown>>, text?: string];
  const START = daysAgo(3);
  const at = (seconds: number) => new Date(START.getTime() + seconds * SECOND);
  /** A session of these events, a second apart. */
  const said = (
    id: string,
    events: readonly Said[],
    from = START,
    options: { readonly month?: string; readonly received?: SQL } = {},
  ) =>
    session(id, from, events.length, {
      ...options,
      kind: sql`(${sql.param(events.map(([kind]) => kind))}::text[])[n]`,
      data: sql`(${sql.param(events.map(([, data]) => JSON.stringify(data ?? {})))}::text[])[n]`,
      text: sql`(${sql.param(events.map(([, , text]) => text ?? "a"))}::text[])[n]`,
    });
  const DONE: Said = ["status", { turn: "completed" }];
  const READY: Said = ["tool_call", {}, 'console agent move me --ready --brought "The notes"'];
  /** Its word comes in the third second of a turn, by a call that is answered then, and goes on for one more event. */
  const TURN: readonly Said[] = [["wake"], READY, ["tool_result"], ["assistant"]];
  const WORD = at(2.5);
  const beyond = async (turn: readonly Said[], ...events: readonly Said[]) => {
    const id = await account();
    await said(id, [...turn, ...events]);
    return await workedOnSince(one, id, WORD);
  };
  const after = (...events: readonly Said[]) => beyond(TURN, ...events);

  it("is not, by the end of that turn, however it ended, nor by what is said once it is over", async () => {
    expect(await after()).toBe(false);
    expect(await after(DONE)).toBe(false);
    expect(await after(["status", { line: "turn_stopped" }])).toBe(false);
    expect(await after(["status", { cut: "restart" }])).toBe(false);
    expect(await after(DONE, ["status", { line: "limit_reached" }])).toBe(false);
    // Handed over and not taken: no turn began with it.
    expect(await after(DONE, ["wake", { unread: true }])).toBe(false);
    // A sub-agent it left at work goes on for that turn.
    expect(await after(DONE, ["tool_call", { parent: "c1" }])).toBe(false);
  });

  it("is, by what was handed to it in the rest of that turn, or called beyond the word, over or not", async () => {
    for (const over of [[], [DONE]]) {
      expect(await after(["person"], ...over)).toBe(true);
      expect(await after(["wake"], ["assistant"], ...over)).toBe(true);
      expect(await after(["tool_call"], ["tool_result"], ...over)).toBe(true);
      // What was put by, and what a sub-agent does, is none of it.
      expect(await after(["wake", { unread: true }], ...over)).toBe(false);
      expect(await after(["tool_call", { parent: "c1" }], ...over)).toBe(false);
    }
  });

  it("goes by the call that said so, not by when the console was sent it", async () => {
    // A product in the cloud tells of a turn once it is over: all of it comes after the word.
    const late = async (...events: readonly Said[]) => {
      const id = await account();
      await said(id, events, START, { received: sql`60` });
      return await workedOnSince(one, id, WORD);
    };
    expect(await late(["wake"], ["tool_call"], ["tool_result"], READY, ["tool_result"], DONE)).toBe(
      false,
    );
    expect(await late(["wake"], READY, ["tool_result"], ["tool_call"], DONE)).toBe(true);
    // Its word is its own call of that command alone: not a sub-agent's, nor another's `--ready`.
    const subAgents: Said = ["tool_call", { parent: "c1" }, READY[2]];
    expect(await after(["tool_call"], subAgents)).toBe(true);
    expect(await after(["tool_call"], ["tool_call", {}, "deploy --ready"])).toBe(true);
    // Said by a script of its own: what was called is not known to come after it.
    const some: readonly Said[] = [["wake"], ["tool_call"], ["tool_result"], ["tool_call"]];
    expect(await beyond(some, DONE)).toBe(false);
    expect(await beyond(some, ["person"], DONE)).toBe(true);
    // Said in a turn before, by a word it took back since: that one says nothing of this turn.
    const id = await account();
    await said(id, [["wake"], READY, DONE, ["wake"], ["tool_call"], ["tool_result"], DONE]);
    expect(await workedOnSince(one, id, at(5.5))).toBe(false);
  });

  it("is, by a turn that began since, over or not, and whatever began it", async () => {
    expect(await after(DONE, ["wake"])).toBe(true);
    expect(await after(DONE, ["person"], ["assistant"], DONE)).toBe(true);
    expect(await after(DONE, ["tool_call"])).toBe(true);
    expect(await after(["status", { line: "turn_stopped_for_message" }], ["assistant"])).toBe(true);
    expect(
      await after(["status", { cut: "restart" }], ["status", { cut: "back" }], ["thinking"]),
    ).toBe(true);
  });

  it("goes by every session of the account's since", async () => {
    const id = await account();
    await said(id, [...TURN, DONE]);
    expect(await workedOnSince(one, id, at(60))).toBe(false);
    await said(id, [["wake"], DONE], at(100));
    expect(await workedOnSince(one, id, WORD)).toBe(true);
    // Another that went on beside the one it said so in, from before that.
    const beside = await account();
    await said(beside, [...TURN, DONE]);
    await said(beside, [["tool_call"], ["tool_result"], ["tool_call"], ["tool_result"]], at(1));
    expect(await workedOnSince(one, beside, WORD)).toBe(true);
    // One that ended with its session, with no line that says so, was over with that.
    const cut = await account();
    await said(cut, TURN);
    await said(cut, [["wake"], DONE], at(100));
    expect(await workedOnSince(one, cut, WORD)).toBe(true);
    // Begun anew since, and at it still: with nothing handed to it, where it goes on with its turn.
    const anew = await account();
    await said(anew, TURN);
    await said(anew, [["tool_call"], ["tool_result"]], at(100));
    expect(await workedOnSince(one, anew, at(60))).toBe(true);
    // Its months are put away: that nothing was done is not known.
    const away = await account();
    await said(away, [...TURN, DONE], START, { month: "2031-01" });
    expect(await workedOnSince(one, away, WORD)).toBe(true);
  });
});
