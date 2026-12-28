import {
  agentPath,
  REST_ROUTES,
  restAgentSessionSchema,
  TRANSCRIPT_INLINE_BYTES,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { drizzleOf } from "./db/client.js";
import {
  eraseOutsider,
  namingPattern,
  type OutsiderErased,
  REMOVED_WAKE,
} from "./db/queries/outsiders.js";
import { findPerson } from "./db/queries/people.js";
import { ensureMonths, putAwayMonths } from "./db/queries/transcript.js";
import { workspaces } from "./db/schema.js";
import { apiOf, bearer, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The removal of what someone outside the workspace wrote, by the pieces it goes in
// (ADR-0357): each call does what its time allows and says where the next goes on, whatever
// was removed is removed once, and no piece reaches another workspace's record or the asker's
// own. The whole of it, through the route, is `outsiders.int.test.ts`. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice"],
});
const { send, sendAs, commandOf, idOf } = apiOf(h);

const GUEST = "U0GUEST99";
const raw = (statement: string) => drizzleOf(h.database).execute(sql.raw(statement));
const at = "2026-11-20T08:32:00.000Z";
/** A text kept by its beginning alone in the database, which names somebody past it. */
const long = (who: string) =>
  `${"The thread, read back. ".repeat(1 + TRANSCRIPT_INLINE_BYTES / 20)}${who} wrote: I have it.`;

let home: string;
let elsewhere: string;
let alice: string;
/** An agent account each, with its id and its command's secret. */
const accounts = new Map<string, { readonly id: string; readonly secret: string }>();
const account = (handle: string) => {
  const one = accounts.get(handle);
  if (one === undefined) {
    throw new Error(`no account ${handle}`);
  }
  return one;
};

const raise = async (handle: string, key: string, text: string) => {
  const raised = await send(bearer(account(handle).secret), "POST", agentPath("me", "signals"), {
    kind: "wake",
    source: "messenger",
    key,
    text,
  });
  expect(raised.status).toBe(201);
};
/** A session of an account's with these events, each of something its product read. */
const record = async (handle: string, texts: readonly string[]) => {
  const secret = bearer(account(handle).secret);
  const session = (
    await sendAs(restAgentSessionSchema, secret, "POST", agentPath("me", "sessions"), {
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      model: "opus",
      effort: null,
      resumed: false,
      machine: { name: "mac-mini", os: "macOS 15.1", user: handle },
    })
  ).id;
  const appended = await send(secret, "POST", agentPath("me", "sessions", session, "events"), {
    events: texts.map((text, index) => ({
      n: index + 1,
      kind: "tool_result",
      at,
      text,
      data: {},
    })),
  });
  expect(appended.status, await appended.clone().text()).toBeLessThan(300);
  return session;
};
/** What stands of an account: how many of its wakes were removed, and which of its events are sealed. */
const removedOf = async (handle: string) => {
  const { id } = account(handle);
  const { rows: wakes } = await raw(
    `select count(*)::int as n from agent_signals where person_id = '${id}' and text = '${REMOVED_WAKE.replaceAll("'", "''")}'`,
  );
  const { rows: events } = await raw(
    `select count(*)::int as n from transcript.events where person_id = '${id}' and sealed_at is not null`,
  );
  return { wakes: wakes[0]?.n, events: events[0]?.n };
};

const erase = async (
  bounds: { readonly page?: number; readonly callMs?: number },
  cursor?: string,
  by = alice,
) => {
  const person = await findPerson(h.database, home, by);
  if (person === undefined) {
    throw new Error("whoever asks is no member");
  }
  return eraseOutsider(
    h.database,
    createPgBlobStore(h.database),
    { workspaceId: home, source: "slack", writer: GUEST, by: person, now: new Date(), cursor },
    bounds,
  );
};
/** Asks until nothing is left to read, as the command does: what each call answered, in order. */
const eraseAll = async (
  bounds: { readonly page?: number; readonly callMs?: number },
  from?: string,
  by?: string,
): Promise<OutsiderErased[]> => {
  const answers: OutsiderErased[] = [];
  let cursor = from;
  for (;;) {
    const answer = await erase(bounds, cursor, by);
    if ("refused" in answer) {
      throw new Error(`refused: ${answer.refused}`);
    }
    answers.push(answer);
    if (!answer.more) {
      expect(answer).not.toHaveProperty("cursor");
      return answers;
    }
    expect(answers.length, "it goes on for ever").toBeLessThan(200);
    cursor = answer.cursor;
  }
};
const sumOf = (answers: readonly OutsiderErased[]) =>
  answers.reduce(
    (sum, one) => ({
      words: sum.words + one.words,
      counts: sum.counts + one.counts,
      signals: sum.signals + one.signals,
      events: sum.events + one.events,
    }),
    { words: 0, counts: 0, signals: 0, events: 0 },
  );
const NOTHING = { words: 0, counts: 0, signals: 0, events: 0 };
/** One wake or event a page, and one page a call. */
const LEAST = { page: 1, callMs: 0 };

beforeAll(async () => {
  const cookie = await h.signIn("alice");
  alice = await idOf(cookie);
  for (const [login, handle, name] of [
    ["carol", "mira", "Mira"],
    ["acme-otis", "otis", "Otis"],
  ] as const) {
    await send(cookie, "POST", REST_ROUTES.agents, { host: "gh", login, handle, name });
    const own = await h.signIn(login);
    accounts.set(handle, { id: await idOf(own), secret: await commandOf(own) });
  }
  const db = drizzleOf(h.database);
  home = (await db.select({ id: workspaces.id }).from(workspaces).limit(1))[0]?.id ?? "";
  elsewhere =
    (
      await db
        .insert(workspaces)
        .values({ key: "elsewhere", name: "Elsewhere" })
        .returning({ id: workspaces.id })
    )[0]?.id ?? "";
});

/** What a test begins from, kept beside it: made once as the runners make it, and put back for each test. */
const TABLES = [
  "agent_signals",
  "agent_writers",
  "agent_runners",
  "transcript.events",
  "transcript.blobs",
];
const keptAs = (table: string) => `began_${table.replace(".", "_")}`;

beforeAll(async () => {
  for (const handle of ["mira", "otis"]) {
    await send(bearer(account(handle).secret), "POST", agentPath("me", "listens"), {
      writers: [{ source: "slack", writer: GUEST, how: "off" }],
    });
    for (const n of [1, 2, 3]) {
      await raise(handle, `slack:D0DM${n}:1700000001.00010${n}`, `${GUEST} wrote: hello ${n}`);
      await raise(handle, `slack:C0OPS:1700000002.00010${n}`, `U0VENDOR7 wrote: hello ${n}`);
    }
    await record(handle, [`I read ${GUEST}.`, "Nobody.", `And ${GUEST} again.`, long(GUEST)]);
    // Nothing else in this session names them: found by its whole text alone.
    await record(handle, ["Nobody.", long(GUEST), long("U0VENDOR7")]);
  }
  for (const table of TABLES) {
    await raw(`create table ${keptAs(table)} as table ${table}`);
  }
});

beforeEach(async () => {
  for (const table of TABLES) {
    await raw(`delete from ${table}`);
    await raw(`insert into ${table} select * from ${keptAs(table)}`);
  }
});

describe("the text an id is found in", () => {
  it("names it where it stands whole, by the database's reading and the store's alike", async () => {
    const pattern = namingPattern(GUEST);
    for (const [text, named] of [
      [GUEST, true],
      [`<@${GUEST}> wrote`, true],
      [`from the account ${GUEST}, twice`, true],
      // A mark after it that ends a sentence is none of the id's, nor one that begins a word.
      [`I answered ${GUEST}.`, true],
      [`I answered ${GUEST}...`, true],
      [`It is ${GUEST}_`, true],
      [`__${GUEST}__ wrote`, true],
      [`- ${GUEST}- wrote`, true],
      [`...${GUEST}`, true],
      // In JSON, an escape before it is an edge.
      [JSON.stringify({ output: `from:\n${GUEST} wrote` }), true],
      [JSON.stringify({ output: `from:\t${GUEST}\n` }), true],
      [`{"output":"\\u003c${GUEST}\\u003e"}`, true],
      // A longer id, on either side, and across a mark an id may hold.
      [`${GUEST}X wrote`, false],
      [`XU0GUEST99 wrote`, false],
      [`1${GUEST}`, false],
      [`id_${GUEST}`, false],
      [`id-.${GUEST}`, false],
      [`${GUEST}.X`, false],
      [`${GUEST}-2 wrote`, false],
      [`${GUEST}_old`, false],
      ["U0GUEST9 9", false],
    ] as const) {
      const { rows } = await drizzleOf(h.database).execute(
        sql`select ${text}::text ~ ${pattern}::text as named`,
      );
      expect(rows[0]?.named, `the database, of ${text}`).toBe(named);
      expect(new RegExp(pattern).test(text), `the store's text, ${text}`).toBe(named);
    }
    // A dot of the id is a dot, and nothing else.
    expect(new RegExp(namingPattern("a1.b2.c3")).test("a1xb2xc3")).toBe(false);
    expect(new RegExp(namingPattern("a1.b2.c3")).test("a1.b2.c3")).toBe(true);
  });
});

describe("a removal in pieces (ADR-0357)", () => {
  it("removes the same by the least a call may do as in one call", async () => {
    const answers = await eraseAll(LEAST);
    expect(sumOf(answers)).toEqual({ words: 2, counts: 0, signals: 6, events: 8 });
    // Each call goes on from another place: none does another's again.
    const cursors = answers.flatMap((one) => (one.cursor === undefined ? [] : [one.cursor]));
    expect(new Set(cursors).size).toBe(cursors.length);
    // Two looks at every wake, one at every event, and none does more than a page.
    expect(answers.length).toBeGreaterThan(30);
    expect(Math.max(...answers.map((one) => one.signals + one.events))).toBe(1);
    expect(await removedOf("mira")).toEqual({ wakes: 3, events: 4 });
    expect(await removedOf("otis")).toEqual({ wakes: 3, events: 4 });
    // A whole pass that finds nothing is what says that nothing is left.
    expect(sumOf(await eraseAll({ page: 5, callMs: 0 }))).toEqual(NOTHING);
    const [whole, ...more] = await eraseAll({});
    expect(more).toEqual([]);
    expect(whole).toEqual({ ...NOTHING, monthsAway: [], more: false });
  });

  it("looks at everything that would refuse it before anything is touched", async () => {
    let cursor: string | undefined;
    let looked = 0;
    for (;;) {
      const answer = await erase(LEAST, cursor);
      if ("refused" in answer) {
        throw new Error("refused");
      }
      expect(answer).toMatchObject({ ...NOTHING, monthsAway: [], more: true });
      cursor = answer.cursor;
      if (cursor === "words") {
        break;
      }
      looked += 1;
    }
    // Every wake of the console's was looked at, a page each.
    expect(looked).toBeGreaterThanOrEqual(12);
    expect(await removedOf("mira")).toEqual({ wakes: 0, events: 0 });
  });

  it("is begun again where it was broken off, and finds the rest", async () => {
    let cursor: string | undefined;
    const went = [];
    do {
      const answer = await erase(LEAST, cursor);
      if ("refused" in answer) {
        throw new Error("refused");
      }
      went.push(answer);
      cursor = answer.cursor;
    } while (sumOf(went).events < 3);
    const before = sumOf(went);
    expect(before).toEqual({ words: 2, counts: 0, signals: 6, events: 3 });
    // The answer never came, say: it is asked for from the beginning.
    expect(sumOf(await eraseAll({ page: 2, callMs: 0 }))).toEqual({ ...NOTHING, events: 5 });
    expect(await removedOf("mira")).toEqual({ wakes: 3, events: 4 });
    expect(await removedOf("otis")).toEqual({ wakes: 3, events: 4 });
  });

  it("leaves a page in its middle when its time is up, and goes on from there", async () => {
    await raw("delete from transcript.events");
    const session = await record(
      "mira",
      Array.from({ length: 20 }, (_, index) => `${GUEST} wrote ${index}`),
    );
    const answers = await eraseAll({ page: 1000, callMs: 0 }, "events");
    expect(answers.map((one) => [one.events, one.cursor?.split(".").slice(2).join(".")])).toEqual([
      [8, `${session}.8`],
      [8, `${session}.16`],
      [4, undefined],
    ]);
    expect(await removedOf("mira")).toEqual({ wakes: 0, events: 20 });
  });

  it("goes on where the wake or the event it stood at is gone", async () => {
    // A place late in a month that is no longer there: the next is read from its beginning.
    const past = "events.2026-10.ffffffff-ffff-4fff-bfff-ffffffffffff.7";
    expect(sumOf(await eraseAll(LEAST, past))).toEqual({ ...NOTHING, events: 8 });
    const first = "wakes.00000000-0000-4000-8000-000000000000.1";
    expect(sumOf(await eraseAll(LEAST, first))).toEqual({ ...NOTHING, signals: 6 });
    // And past the last there is nothing.
    const last = "events.9999-12.ffffffff-ffff-4fff-bfff-ffffffffffff.1";
    expect(await eraseAll(LEAST, last)).toEqual([{ ...NOTHING, monthsAway: [], more: false }]);
  });

  it("takes no place to go on from but one it answered", async () => {
    for (const cursor of [
      "",
      "everything",
      "words.1",
      "wakes.1",
      "words.2026-11",
      "events.2026-11.",
      `wakes.${account("mira").id}`,
      `events.${account("mira").id}.1`,
      `events.2026-11.${account("mira").id}.99999999999`,
      `events.2026-11.${account("mira").id}.1 or true`,
      `look-wakes.2026-11.${account("mira").id}.1`,
    ]) {
      expect(await erase({}, cursor), cursor).toEqual({ refused: "cursor" });
    }
    expect(await removedOf("mira")).toEqual({ wakes: 0, events: 0 });
  });

  it("reaches no record of another workspace in the same database", async () => {
    // The boards of a service keep a database each; the queries hold to their workspace all
    // the same. Otis is of another one here, with all that stands of him.
    const { id } = account("otis");
    await raw(
      `update agent_runners set sources = '[{"name":"slack","state":"connected","since":"${at}","outside":{"day":"${at}","messages":1,"wakes":0,"left":0,"waiting":0,"most":[{"writer":"${GUEST}","messages":1}]}}]'`,
    );
    const his = async () =>
      (
        await raw(
          `select (select jsonb_agg(w order by w.writer) from agent_writers w where w.person_id = r.person_id)::text as words, r.listens, r.outside_removed::text as removed, r.sources::text as sources from agent_runners r where r.person_id = '${id}'`,
        )
      ).rows;
    await raw(`update people set workspace_id = '${elsewhere}' where id = '${id}'`);
    try {
      const before = await his();
      expect(before[0]?.words).toContain(GUEST);
      expect(before[0]?.sources).toContain(GUEST);
      expect(sumOf(await eraseAll({}))).toEqual({ words: 1, counts: 1, signals: 3, events: 4 });
      expect(await his()).toEqual(before);
      expect(await removedOf("otis")).toEqual({ wakes: 0, events: 0 });
      expect(await removedOf("mira")).toEqual({ wakes: 3, events: 4 });
      // Nor does a conversation there keep a writer from being removed here.
      await raise("otis", `slack:${GUEST}:1700000004.000100`, "Hello.");
      await raw(
        `insert into agent_listens (person_id, source, place, off, set_at) values ('${id}', 'slack', '${GUEST}', false, now())`,
      );
      expect(sumOf(await eraseAll({}))).toEqual(NOTHING);
    } finally {
      await raw(`update people set workspace_id = '${home}' where id = '${id}'`);
      await raw("delete from agent_listens");
    }
  });

  it("never takes a wake or an event from the asker's own record, whatever it is told to go on from", async () => {
    // Mira asks, an administrator say: refused where her own record names them.
    const { id } = account("mira");
    expect(await erase({}, undefined, id)).toEqual({ refused: "own" });
    expect(await removedOf("otis")).toEqual({ wakes: 0, events: 0 });
    // Where her wakes name nobody, her transcript is looked at too, its long texts whole.
    await raw(`delete from agent_signals where person_id = '${id}'`);
    expect(await erase({}, undefined, id)).toEqual({ refused: "own" });
    await raw(`delete from transcript.events where person_id = '${id}' and text like '%${GUEST}%'`);
    expect(await erase({}, undefined, id)).toEqual({ refused: "own" });
    expect(await removedOf("otis")).toEqual({ wakes: 0, events: 0 });
    // Told to go on past the looking, it leaves hers as it is, and says so by its counts.
    await raise("mira", "slack:D0DM9:1700000009.000100", `${GUEST} wrote: hello`);
    for (const from of ["words", "wakes", "events"]) {
      await eraseAll(LEAST, from, id);
    }
    expect(await removedOf("mira")).toEqual({ wakes: 0, events: 0 });
    expect(await removedOf("otis")).toEqual({ wakes: 3, events: 4 });
  });
});

describe("the months of a transcript (ADR-0357)", () => {
  const PARTS = ["events", "files", "blobs"] as const;
  const PAST = "2026-02";
  const LONG_AFTER = new Date("2100-01-01");
  let now: string;
  const named = (month: string, part = "events") => `${part}_${month.replace("-", "_")}`;
  const sealedIn = async (month: string) =>
    (
      await raw(
        `select count(*)::int as n from transcript.${named(month)} where sealed_at is not null and text = ''`,
      )
    ).rows[0]?.n;
  /** The long texts a month keeps, by whom each names past its beginning. */
  const textsIn = async (month: string) =>
    (
      await raw(
        `select substring(convert_from(bytes, 'UTF8') from '(U0[A-Z0-9]+) wrote') as who from transcript.${named(month, "blobs")} order by 1`,
      )
    ).rows.map((row) => row.who);

  // A second month, long past: what Mira's sessions hold, once more under another month.
  beforeAll(async () => {
    now = String((await raw("select max(month) as month from transcript.sessions")).rows[0]?.month);
    await ensureMonths(h.database, [PAST]);
    // Ended first: an account has one session open at a time, and a month with one open stays.
    await raw(
      "update transcript.sessions set ended_at = now(), ended = 'stopped' where ended_at is null",
    );
    const of = `select column_name as name from information_schema.columns where table_schema = 'transcript' and table_name = 'sessions' and column_name not in ('id', 'month')`;
    const names = (await raw(of)).rows.map((row) => `"${row.name}"`).join(", ");
    await raw(
      `insert into transcript.sessions (id, month, ${names}) select md5(id::text)::uuid, '${PAST}', ${names} from transcript.sessions where person_id = '${account("mira").id}'`,
    );
  });
  beforeEach(async () => {
    const { id } = account("mira");
    await raw(
      `insert into transcript.events (month, session_id, n, person_id, kind, at, received_at, text, text_sha256, text_size, data, files)
       select '${PAST}', md5(session_id::text)::uuid, n, person_id, kind, at, received_at, text, text_sha256, text_size, data, files from transcript.events where person_id = '${id}'`,
    );
    await raw(
      `insert into transcript.blobs (month, sha256, size, bytes, created_at) select '${PAST}', sha256, size, bytes, created_at from transcript.blobs where month = '${now}'`,
    );
  });
  /** Puts a month back with the database as it was, whatever a test did with its tables. */
  const back = async (month: string) => {
    for (const part of PARTS) {
      await raw(`alter table if exists public.moved_${part} set schema transcript`);
      await raw(`alter table if exists transcript.moved_${part} rename to ${named(month, part)}`);
      const { rows } = await raw(
        `select 1 from pg_inherits where inhrelid = 'transcript.${named(month, part)}'::regclass`,
      );
      if (rows.length === 0) {
        await raw(
          `alter table transcript.${part} attach partition transcript.${named(month, part)} for values in ('${month}')`,
        );
      }
    }
  };

  it.each([
    ["in one call", {}],
    ["a page a call", LEAST],
  ])(
    "are read where the console put them away, detached and still in its database, long texts and all, %s",
    async (_, bounds) => {
      try {
        // As the worker does by itself, some weeks after a month's last session.
        expect(await putAwayMonths(h.database, { before: LONG_AFTER })).toEqual([PAST, now]);
        expect((await raw("select 1 from transcript.events limit 1")).rows).toEqual([]);
        const answers = await eraseAll(bounds);
        expect(sumOf(answers)).toEqual({ words: 2, counts: 0, signals: 6, events: 12 });
        expect(answers.flatMap((one) => one.monthsAway)).toEqual([]);
        expect([await sealedIn(PAST), await sealedIn(now)]).toEqual([4, 8]);
        // The bytes went with the seals, and another writer's stay.
        expect(await textsIn(PAST)).toEqual(["U0VENDOR7"]);
        expect(await textsIn(now)).toEqual(["U0VENDOR7"]);
        expect(sumOf(await eraseAll({}))).toEqual(NOTHING);
      } finally {
        await back(PAST);
        await back(now);
      }
    },
  );

  it("are read on where the worker puts one away in the middle of a removal", async () => {
    try {
      const went: OutsiderErased[] = [];
      let cursor: string | undefined;
      do {
        const answer = await erase(LEAST, cursor);
        if ("refused" in answer) {
          throw new Error("refused");
        }
        went.push(answer);
        cursor = answer.cursor;
      } while (cursor !== undefined && sumOf(went).events < 2);
      await putAwayMonths(h.database, { before: LONG_AFTER });
      went.push(...(await eraseAll(LEAST, cursor)));
      expect(sumOf(went).events).toBe(12);
    } finally {
      await back(PAST);
      await back(now);
    }
  });

  it("are read by whatever name their operator gave their tables, while they are attached", async () => {
    try {
      for (const part of PARTS) {
        await raw(`alter table transcript.${named(PAST, part)} rename to moved_${part}`);
      }
      const answers = await eraseAll({});
      expect(sumOf(answers)).toMatchObject({ events: 12 });
      expect(answers.at(-1)?.monthsAway).toEqual([]);
    } finally {
      await back(PAST);
    }
  });

  it("are named where they were moved out of the database, and every other is read", async () => {
    try {
      await putAwayMonths(h.database, { before: LONG_AFTER });
      for (const part of PARTS) {
        await raw(`alter table transcript.${named(PAST, part)} rename to moved_${part}`);
        await raw(`alter table transcript.moved_${part} set schema public`);
      }
      const answers = await eraseAll(LEAST);
      expect(sumOf(answers)).toEqual({ words: 2, counts: 0, signals: 6, events: 8 });
      expect(new Set(answers.map((one) => one.monthsAway.join()))).toEqual(new Set([PAST]));
      // And by a pass that finds nothing too.
      expect(await eraseAll({})).toEqual([{ ...NOTHING, monthsAway: [PAST], more: false }]);
    } finally {
      await back(PAST);
      await back(now);
    }
  });

  it("are looked at for the asker's own record too, wherever they stand", async () => {
    const { id } = account("mira");
    await raw(`delete from agent_signals where person_id = '${id}'`);
    await raw(`delete from transcript.events where person_id = '${id}' and month = '${now}'`);
    try {
      await putAwayMonths(h.database, { before: LONG_AFTER });
      expect(await erase({}, undefined, id)).toEqual({ refused: "own" });
      expect(await sealedIn(now)).toBe(0);
    } finally {
      await back(PAST);
      await back(now);
    }
  });
});
