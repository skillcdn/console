import { createHash, randomUUID } from "node:crypto";
import process from "node:process";
import { type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BlobShelf, BlobStore } from "../../ports/blob-store.js";
import { drizzleOf } from "../client.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../testing.js";
import { goOnWithErasure } from "./erasure.js";
import { FILES_NAMED } from "./kept-files.js";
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
    },
  };
}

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
