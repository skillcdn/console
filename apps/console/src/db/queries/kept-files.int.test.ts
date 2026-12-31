import { createHash, randomUUID } from "node:crypto";
import process from "node:process";
import { type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BlobShelf, BlobStore, ShelvedFile } from "../../ports/blob-store.js";
import { drizzleOf } from "../client.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../testing.js";
import { goOnWithErasure } from "./erasure.js";
import { FILES_NAMED, filesElsewhere } from "./kept-files.js";
import type { PersonRecord } from "./people.js";
import { ensureMonths, type SessionRecord, sealEvent } from "./transcript.js";
import { ensureWorkspace } from "./workspaces.js";

// What a session of an agent account names goes with it, whatever it is: bytes that an erasure or
// a seal forgot would stay in the bucket with no row that says whose they were (ADR-0086,
// ADR-0352). Every kind the list names under a month is written here, so that a new one is asked
// after by both, or this file does not compile.

const NOW = new Date("2026-11-20T09:00:00.000Z");
const MONTH = "2026-11";

type OfAMonth = Extract<(typeof FILES_NAMED)[number], { readonly month: unknown }>["what"];
interface Of {
  readonly sessionId: string;
  readonly personId: string;
  readonly sha256: string;
}
/** The row that names bytes of each kind, of a session that has one event, its first. */
const NAMING: Readonly<Record<OfAMonth, (of: Of) => SQL>> = {
  "a session's picture": ({ sessionId, personId, sha256 }) => sql`
    with kept as (
      insert into transcript.files (month, id, session_id, person_id, name, size, content_type, sha256, created_at)
      values (${MONTH}, gen_random_uuid(), ${sessionId}, ${personId}, 'a.png', 1, 'image/png', ${sha256}, now())
      returning id, name, size, content_type, sha256)
    update transcript.events set files = files || (
      select jsonb_build_array(jsonb_build_object('id', id, 'name', name, 'size', size, 'contentType', content_type, 'sha256', sha256)) from kept)
    where session_id = ${sessionId}`,
  "a session's long text": ({ sessionId, sha256 }) => sql`
    update transcript.events set text_sha256 = ${sha256}, text_size = 1 where session_id = ${sessionId}`,
};

let shared: TestDatabase;
let workspaceId: string;

beforeAll(async () => {
  shared = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  workspaceId = (await ensureWorkspace(shared.database, { name: "Acme", now: NOW })).id;
  await ensureMonths(shared.database, [MONTH]);
});
afterAll(() => shared?.drop());

/** A session with one event that names a file of every kind a month holds, and the hash of each. */
async function sessionOf(personId: string): Promise<{ id: string; named: string[] }> {
  const db = drizzleOf(shared.database);
  const id = randomUUID();
  await db.execute(sql`
    insert into transcript.sessions (id, workspace_id, person_id, month, started_at, product, resumed, machine, events, ended_at, ended)
    values (${id}, ${workspaceId}, ${personId}, ${MONTH}, now(), '{}', false, '{}', 1, now(), 'stopped')`);
  await db.execute(sql`
    insert into transcript.events (month, session_id, n, person_id, kind, at, received_at, text, data, files)
    values (${MONTH}, ${id}, 1, ${personId}, 'assistant', now(), now(), 'a', '{}', '[]')`);
  const named: string[] = [];
  for (const [what, naming] of Object.entries(NAMING)) {
    const sha256 = createHash("sha256").update(`${id} ${what}`).digest("hex");
    await db.execute(naming({ sessionId: id, personId, sha256 }));
    named.push(`${MONTH}/${sha256}`);
  }
  return { id, named };
}

/** A store that keeps nothing and says what it was asked to let go. */
function asked(): { readonly blobs: BlobStore; readonly removed: string[] } {
  const removed: string[] = [];
  return {
    removed,
    blobs: {
      put: () => Promise.reject(new Error("nothing is written here")),
      get: () => Promise.resolve(undefined),
      remove: async (sha256: string, shelf: BlobShelf) => {
        removed.push(`${shelf.transcript}/${sha256}`);
      },
      letGo: async () => true,
    },
  };
}

describe("the files a store has not", () => {
  let own: TestDatabase;
  beforeAll(async () => {
    own = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  });
  afterAll(() => own?.drop());

  const hashOf = (of: string) => createHash("sha256").update(of).digest("hex");
  /** Rows as they are written, whatever they hang on. */
  const write = (...statements: SQL[]) =>
    drizzleOf(own.database).transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      for (const statement of statements) {
        await tx.execute(statement);
      }
    });
  const commented = (sha256: string) =>
    sql`insert into comment_files (comment_id, file_name, file_size, content_type, sha256) values (gen_random_uuid(), 'a.txt', 1, 'text/plain', ${sha256})`;
  /** A store's listing, `atOnce` files a page, and how many of its pages were read. */
  const listing = (files: readonly ShelvedFile[], atOnce: number) => {
    const read = { pages: 0 };
    async function* pages() {
      for (let from = 0; from < files.length; from += atOnce) {
        read.pages += 1;
        yield files.slice(from, from + atOnce);
      }
    }
    return { read, pages };
  };

  it("are counted over every file the database names, however its listing comes, and once for however many rows name one", async () => {
    const nothing = listing([{ sha256: hashOf("beside"), month: undefined }], 1);
    const none = await filesElsewhere(own.database);
    expect(none.files).toBe(0);
    expect(await none.missingOf(nothing.pages())).toEqual({ files: 0, kinds: new Map() });
    expect(nothing.read.pages).toBe(0);

    const board = Array.from({ length: 9 }, (_, at) => hashOf(`board ${at}`));
    const [first = "", , , , , , , , last = ""] = board;
    const [away, there] = ["2026-09", "2026-10"];
    await ensureMonths(own.database, [away, there]);
    const text = (month: string, sha256: string) =>
      sql`insert into transcript.events (month, session_id, n, person_id, kind, at, received_at, text, text_sha256, text_size, data, files) values (${month}, gen_random_uuid(), 1, gen_random_uuid(), 'assistant', now(), now(), 'a', ${sha256}, 1, '{}', '[]')`;
    await write(
      ...board.map(commented),
      // The same bytes twice, and once as what another kind of row names.
      commented(first),
      sql`insert into plugin_record_files (workspace_id, plugin_key, record_id, file_name, file_size, content_type, sha256) values (gen_random_uuid(), 'notes', gen_random_uuid(), 'a.txt', 1, 'text/plain', ${first})`,
      // Kept in a row, which is where it is looked for last.
      commented(hashOf("in a row")),
      sql`insert into blobs (sha256, size, bytes) values (${hashOf("in a row")}, 1, 'a')`,
      // One hash on two shelves is two files, and none of the board's.
      ...[away, there].map((month) => text(month, first)),
      text(there, hashOf("in a month's row")),
      sql`insert into transcript.blobs (month, sha256, size, bytes, created_at) values (${there}, ${hashOf("in a month's row")}, 1, 'a', now())`,
      sql`insert into transcript.sessions (id, workspace_id, person_id, month, started_at, product, resumed, machine, events) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), ${away}, now(), '{}', false, '{}', 1)`,
      // A month that was put away names its files as it did.
      ...["events", "files", "blobs"].map((table) =>
        sql.raw(`alter table transcript.${table} detach partition transcript.${table}_2026_09`),
      ),
    );
    const named = await filesElsewhere(own.database);
    const kinds = { "a comment's file": 9, "a plugin's file": 1, "a session's long text": 2 };
    expect(named).toMatchObject({ files: 11, kinds: new Map(Object.entries(kinds)) });

    const whole: readonly ShelvedFile[] = [
      { sha256: first, month: away },
      ...board.toReversed().map((sha256) => ({ sha256, month: undefined })),
      { sha256: hashOf("nobody's"), month: undefined },
      { sha256: first, month: there },
    ];
    const asked = vi.spyOn(drizzleOf(own.database), "execute");
    for (const [atOnce, times] of [
      [undefined, 1],
      [1, 4],
      [4, 2],
    ] as const) {
      asked.mockClear();
      const { read, pages } = listing(whole, 3);
      expect(await named.missingOf(pages(), atOnce)).toEqual({ files: 0, kinds: new Map() });
      expect(read.pages).toBe(4);
      // Held against the database as they come, and let go of: never the whole of a large bucket.
      expect(asked).toHaveBeenCalledTimes(times);
      // The board's first is there still on both shelves, and its last is of no other kind.
      const lacking = whole.filter(
        ({ sha256, month }) => month !== undefined || ![first, last].includes(sha256),
      );
      expect(await named.missingOf(listing(lacking, 3).pages(), atOnce)).toEqual({
        files: 2,
        kinds: new Map(Object.entries({ "a comment's file": 2, "a plugin's file": 1 })),
      });
      const without = (gone: string) => whole.filter(({ month }) => month !== gone);
      for (const month of [away, there]) {
        expect(await named.missingOf(listing(without(month), 3).pages(), atOnce), month).toEqual({
          files: 1,
          kinds: new Map([["a session's long text", 1]]),
        });
      }
    }
    asked.mockRestore();
    expect(await named.missingOf(listing([], 1).pages())).toMatchObject({ files: 11 });
  });
});

describe("the bytes a session names, of every kind on the list", () => {
  it("are every kind the list has under a month", () => {
    expect(Object.keys(NAMING).sort()).toEqual(
      FILES_NAMED.filter((one) => "month" in one)
        .map((one) => one.what)
        .sort(),
    );
  });

  it("go with the member who is erased", async () => {
    const personId = randomUUID();
    await drizzleOf(shared.database).execute(sql`
      insert into people (id, workspace_id, kind, host, login, status, deactivated_at, erased_at)
      values (${personId}, ${workspaceId}, 'agent', 'gh', 'removed member', 'deactivated', now(), now())`);
    const { named } = await sessionOf(personId);
    const { blobs, removed } = asked();
    expect(
      await goOnWithErasure(shared.database, {
        personId,
        now: NOW,
        blobs: () => Promise.resolve(blobs),
        signal: AbortSignal.timeout(60_000),
      }),
    ).toEqual({ sessions: 1, refusal: undefined });
    expect(removed.sort()).toEqual(named.sort());
  });

  it("go with the event that is sealed", async () => {
    const personId = randomUUID();
    const { id, named } = await sessionOf(personId);
    const { blobs, removed } = asked();
    await sealEvent(shared.database, blobs, {
      session: { id, month: MONTH } as SessionRecord,
      n: 1,
      by: { id: personId } as PersonRecord,
      reason: "said by mistake",
      now: NOW,
    });
    expect(removed.sort()).toEqual(named.sort());
  });
});
