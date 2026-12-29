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
import { type BlobStore, BlobStoreError, type BlobStoreErrorKind } from "./ports/blob-store.js";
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
  blobs = createPgBlobStore(h.database),
) => {
  const person = await findPerson(h.database, home, by);
  if (person === undefined) {
    throw new Error("whoever asks is no member");
  }
  return eraseOutsider(
    h.database,
    blobs,
    { workspaceId: home, source: "slack", writer: GUEST, by: person, now: new Date(), cursor },
    bounds,
  );
};
/** Asks until nothing is left to read, as the command does: what each call answered, in order. */
const eraseAll = async (
  bounds: { readonly page?: number; readonly callMs?: number },
  from?: string,
  by?: string,
  blobs?: BlobStore,
): Promise<OutsiderErased[]> => {
  const answers: OutsiderErased[] = [];
  let cursor = from;
  for (;;) {
    const answer = await erase(bounds, cursor, by, blobs);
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
/** The long texts that every call together passed over, by month. */
const leftOf = (answers: readonly OutsiderErased[]) => {
  const left: Record<string, number> = {};
  for (const { month, texts } of answers.flatMap((one) => one.textsLeft)) {
    left[month] = (left[month] ?? 0) + texts;
  }
  return left;
};
const NOTHING = { words: 0, counts: 0, signals: 0, events: 0 };
/** The one answer of a removal that read everything there is and found nothing. */
const ALL_READ = { ...NOTHING, monthsAway: [], textsLeft: [], more: false };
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
    /** Whether the id is found in a text, by the database and by the store's reading, which agree. */
    const found = async (source: string, text: string): Promise<unknown> => {
      const pattern = namingPattern(source, GUEST);
      const { rows } = await drizzleOf(h.database).execute(
        sql`select ${text}::text ~ ${pattern}::text as named`,
      );
      expect(new RegExp(pattern).test(text), `the store's text, ${text}`).toBe(rows[0]?.named);
      return rows[0]?.named;
    };
    // At a messenger whose ids hold a mark or not, and at a source whose may.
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
      // As an address or a form writes the character before it, once or written twice.
      [`https://example.test/team%2F${GUEST}`, true],
      [`text=%3C%40${GUEST}%3E`, true],
      [`next=team%252F${GUEST}`, true],
      // After a terminal's colour, whose first character the record does not keep.
      [`[1m${GUEST}[0m wrote`, true],
      [`[38;5;12m${GUEST}`, true],
      [`[m${GUEST}`, true],
      [`[2K${GUEST}`, true],
      // A longer id, on either side.
      [`${GUEST}X wrote`, false],
      [`XU0GUEST99 wrote`, false],
      [`[XU0GUEST99]`, false],
      [`%2X${GUEST}`, false],
      [`1${GUEST}`, false],
      ["U0GUEST9 9", false],
    ] as const) {
      expect(await found("slack", text), text).toBe(named);
      expect(await found("elsewhere", text), text).toBe(named);
    }
    // Across a mark that an id of the source may hold it is a longer one, and at a messenger
    // whose ids hold none it is theirs, as where a file is named after them.
    for (const text of [
      `id_${GUEST}`,
      `id-.${GUEST}`,
      `${GUEST}.X`,
      `${GUEST}-2 wrote`,
      `${GUEST}_old`,
      `notes/${GUEST}.md`,
    ]) {
      expect(await found("slack", text), text).toBe(true);
      expect(await found("elsewhere", text), text).toBe(false);
    }
    // A dot of the id is a dot, and nothing else.
    const dotted = new RegExp(namingPattern("elsewhere", "a1.b2.c3"));
    expect(dotted.test("a1xb2xc3")).toBe(false);
    expect(dotted.test("a1.b2.c3")).toBe(true);
  });

  it("is an event's text, its facts and the names of its files", async () => {
    await raw("delete from transcript.events");
    const session = await record("mira", ["A picture came.", "Another came.", "It read a file."]);
    const files = (name: string) =>
      `files = '[{"id":"00000000-0000-4000-8000-000000000001","name":"${name}","sha256":"${"a".repeat(64)}"}]'`;
    const set = (n: number, what: string) =>
      raw(`update transcript.events set ${what} where session_id = '${session}' and n = ${n}`);
    await set(1, files(`${GUEST}.png`));
    await set(2, files("U0VENDOR7.png"));
    await set(3, `data = '{"input":{"file_path":"notes/${GUEST}.md"}}'`);
    expect(sumOf(await eraseAll({}, "events"))).toEqual({ ...NOTHING, events: 2 });
    const { rows } = await raw(
      `select n, sealed_at is not null as sealed, files::text as files from transcript.events order by n`,
    );
    expect(rows.map((row) => [row.n, row.sealed])).toEqual([
      [1, true],
      [2, false],
      [3, true],
    ]);
    expect(rows[0]?.files).toBe("[]");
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
    expect(whole).toEqual(ALL_READ);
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
    expect(await eraseAll(LEAST, last)).toEqual([ALL_READ]);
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
    // Each said the writer's id once as a place it listens at.
    const listened = async () =>
      (await raw("select person_id from agent_listens")).rows.map((row) => row.person_id);
    await raw(
      `insert into agent_listens (person_id, source, place, off, set_at) values ('${id}', 'slack', '${GUEST}', false, now()), ('${account("mira").id}', 'slack', '${GUEST}', true, now())`,
    );
    try {
      const before = await his();
      expect(before[0]?.words).toContain(GUEST);
      expect(before[0]?.sources).toContain(GUEST);
      expect(sumOf(await eraseAll({}))).toEqual({ words: 2, counts: 1, signals: 3, events: 4 });
      expect(await his()).toEqual(before);
      expect(await listened()).toEqual([id]);
      expect(await removedOf("otis")).toEqual({ wakes: 0, events: 0 });
      expect(await removedOf("mira")).toEqual({ wakes: 3, events: 4 });
      // Nor does a conversation there keep a writer from being removed here.
      await raise("otis", `slack:${GUEST}:1700000004.000100`, "Hello.");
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
      expect(await eraseAll({})).toEqual([{ ...ALL_READ, monthsAway: [PAST] }]);
    } finally {
      await back(PAST);
      await back(now);
    }
  });

  /**
   * The bytes of every month where a bucket keeps them, in no table: read and let go of by the
   * month, and refused where `answers` says so. What a test begins from is put back after it.
   */
  const inBucket = async () => {
    const objects = new Map<string, Uint8Array>();
    for (const row of (await raw("select month, sha256, bytes from transcript.blobs")).rows) {
      objects.set(`${row.month}/${row.sha256}`, row.bytes as Uint8Array);
    }
    await raw("delete from transcript.blobs");
    const answers: { get?: BlobStoreErrorKind; remove?: BlobStoreErrorKind } = {};
    const refuse = (kind: BlobStoreErrorKind | undefined, month: string | undefined) => {
      if (kind !== undefined && month === PAST) {
        throw new BlobStoreError(kind, "the bucket answered of one object");
      }
    };
    const blobs: BlobStore = {
      ...createPgBlobStore(h.database),
      get: async (sha256, shelf) => {
        refuse(answers.get, shelf?.transcript);
        return objects.get(`${shelf?.transcript}/${sha256}`);
      },
      remove: async (sha256, shelf) => {
        refuse(answers.remove, shelf.transcript);
        objects.delete(`${shelf.transcript}/${sha256}`);
      },
    };
    return { answers, blobs, objects };
  };

  it.each([
    ["the store does not hand out, in one call", {}, "forbidden"],
    ["the store does not hand out, a page a call", LEAST, "forbidden"],
    ["the store holds as other bytes", {}, "corrupt"],
    ["nobody has any more", LEAST, undefined],
  ] as const)(
    "are read past the long texts that %s, which are counted by month, and found once they are back",
    async (_, bounds, kind) => {
      const { answers, blobs, objects } = await inBucket();
      const gone = new Map(kind === undefined ? objects : []);
      if (kind === undefined) {
        for (const key of [...objects.keys()].filter((one) => one.startsWith(PAST))) {
          objects.delete(key);
        }
      } else {
        answers.get = kind;
      }
      // The oldest month is the first read, and the rest is reached all the same.
      const went = await eraseAll(bounds, undefined, undefined, blobs);
      expect(sumOf(went)).toEqual({ words: 2, counts: 0, signals: 6, events: 10 });
      expect(leftOf(went)).toEqual({ [PAST]: 3 });
      expect([await sealedIn(PAST), await sealedIn(now)]).toEqual([2, 8]);
      // A pass that finds nothing says what it did not reach.
      const again = await eraseAll({}, undefined, undefined, blobs);
      expect(again).toEqual([{ ...ALL_READ, textsLeft: [{ month: PAST, texts: 3 }] }]);
      delete answers.get;
      for (const [key, bytes] of gone) {
        objects.set(key, bytes);
      }
      const back = await eraseAll(bounds, undefined, undefined, blobs);
      expect(sumOf(back)).toEqual({ ...NOTHING, events: 2 });
      expect(leftOf(back)).toEqual({});
      expect(await sealedIn(PAST)).toBe(4);
    },
  );

  it("keep an event whose bytes the store does not let go, counted, for the removal to be asked again", async () => {
    const { answers, blobs, objects } = await inBucket();
    answers.remove = "forbidden";
    const went = await eraseAll({}, undefined, undefined, blobs);
    // Two events of the month say the same long text, whose bytes go with the last of them.
    expect(sumOf(went)).toEqual({ words: 2, counts: 0, signals: 6, events: 11 });
    expect(leftOf(went)).toEqual({ [PAST]: 1 });
    const { rows } = await raw(
      `select text from transcript.events where month = '${PAST}' and text_sha256 is not null and sealed_at is null`,
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => String(row.text).startsWith("The thread, read back."))).toBe(true);
    delete answers.remove;
    const again = await eraseAll({}, undefined, undefined, blobs);
    expect(sumOf(again)).toEqual({ ...NOTHING, events: 1 });
    expect(leftOf(again)).toEqual({});
    expect([...objects.keys()].filter((key) => key.startsWith(PAST))).toHaveLength(1);
  });

  it("are read on from where a call ended when the store was out of reach", async () => {
    const { answers, blobs } = await inBucket();
    answers.get = "unavailable";
    const went: OutsiderErased[] = [];
    let cursor: string | undefined;
    const goOn = async () => {
      do {
        const answer = await erase(LEAST, cursor, undefined, blobs);
        if ("refused" in answer) {
          throw new Error("refused");
        }
        went.push(answer);
        cursor = answer.cursor;
      } while (cursor !== undefined);
    };
    await expect(goOn()).rejects.toMatchObject({ code: "blob_store.unavailable" });
    // Asked while it is away, the same call ends the same way, and nothing is said as passed over.
    await expect(goOn()).rejects.toMatchObject({ code: "blob_store.unavailable" });
    expect(cursor).toMatch(new RegExp(`^events\\.${PAST}\\.`));
    delete answers.get;
    await goOn();
    expect(sumOf(went)).toEqual({ words: 2, counts: 0, signals: 6, events: 12 });
    expect(leftOf(went)).toEqual({});
  });

  /**
   * The same bucket, that takes its time to answer that an object is gone, and is out of reach
   * where `away` says so: what a second removal finds meanwhile is half done.
   */
  const slowly = async (ms: number, away: () => boolean = () => false) => {
    const { blobs, objects } = await inBucket();
    const looked = (): void => {
      if (away()) {
        throw new BlobStoreError("unavailable", "the bucket could not be reached");
      }
    };
    const slow: BlobStore = {
      ...blobs,
      get: async (sha256, shelf) => {
        looked();
        return blobs.get(sha256, shelf);
      },
      remove: async (sha256, shelf) => {
        looked();
        await blobs.remove(sha256, shelf);
        await new Promise((done) => setTimeout(done, ms));
      },
    };
    return { slow, objects };
  };
  /** Asks until nothing is left to read, a call that the store ended once more from where it stood. */
  const askedOn = async (
    bounds: { readonly page?: number; readonly callMs?: number },
    blobs: BlobStore,
  ): Promise<{ readonly went: OutsiderErased[]; readonly ended: number }> => {
    const went: OutsiderErased[] = [];
    let cursor: string | undefined;
    let ended = 0;
    do {
      try {
        const answer = await erase(bounds, cursor, undefined, blobs);
        if ("refused" in answer) {
          throw new Error(`refused: ${answer.refused}`);
        }
        went.push(answer);
        cursor = answer.cursor;
      } catch (error) {
        if (!(error instanceof BlobStoreError)) {
          throw error;
        }
        ended += 1;
      }
      expect(went.length + ended, "it goes on for ever").toBeLessThan(400);
    } while (went.at(-1)?.more !== false);
    return { went, ended };
  };

  it.each([
    ["in one call each", {}],
    ["a page a call", LEAST],
  ])(
    "are removed from once by two removals side by side, %s: no event is counted twice, and none as passed over",
    async (_, bounds) => {
      const { slow, objects } = await slowly(60);
      const both = await Promise.all([askedOn(bounds, slow), askedOn(bounds, slow)]);
      const answers = both.flatMap((one) => one.went);
      expect(sumOf(answers)).toEqual({ words: 2, counts: 0, signals: 6, events: 12 });
      expect(leftOf(answers)).toEqual({});
      expect([await sealedIn(PAST), await sealedIn(now)]).toEqual([4, 8]);
      // Of the bytes, another writer's alone are left, a month each.
      expect(objects.size).toBe(2);
    },
  );

  it("are removed by two removals side by side where the store is out of reach now and then", async () => {
    let looks = 0;
    let steady = false;
    const { slow, objects } = await slowly(20, () => {
      looks += 1;
      return !steady && looks % 3 === 0;
    });
    const both = await Promise.all([askedOn(LEAST, slow), askedOn(LEAST, slow)]);
    expect(both.reduce((sum, one) => sum + one.ended, 0)).toBeGreaterThan(0);
    // What a call did that the store ended is in no answer, and what is answered is done.
    const answers = both.flatMap((one) => one.went);
    expect(sumOf(answers).events).toBeLessThanOrEqual(12);
    expect(leftOf(answers)).toEqual({});
    expect([await sealedIn(PAST), await sealedIn(now)]).toEqual([4, 8]);
    expect(objects.size).toBe(2);
    steady = true;
    expect(await eraseAll({}, undefined, undefined, slow)).toEqual([ALL_READ]);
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
