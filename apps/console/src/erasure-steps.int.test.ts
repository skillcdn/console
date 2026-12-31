import {
  ERASED_AGENT,
  ERASED_LOGIN,
  projectPath,
  REST_ROUTES,
  restAgentSessionInputSchema,
  restErasedSchema,
} from "@skillcdn/console/api";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import pino from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { drizzleOf, type Transaction } from "./db/client.js";
import { calledInWords, sendSignal } from "./db/queries/agent-runners.js";
import {
  ERASURE_SETTLES_MS,
  type ErasureSizes,
  erasePerson,
  erasureOf,
  goOnWithErasure,
  nextErasure,
} from "./db/queries/erasure.js";
import { recordEvent } from "./db/queries/events.js";
import { findPerson } from "./db/queries/people.js";
import { appendEvents, beginSession, endSession } from "./db/queries/transcript.js";
import { checkTranscript } from "./db/queries/transcript-check.js";
import {
  agentSignals,
  erasures,
  events,
  notifications,
  packNotes,
  people,
  transcriptEvents,
  transcriptSessions,
  workspaces,
} from "./db/schema.js";
import { Eraser } from "./jobs/eraser.js";
import { type BlobStore, BlobStoreError } from "./ports/blob-store.js";
import { apiOf, bearer, boardOf, wakesOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// An erasure as the job it is (ADR-0352): short steps, each a transaction of its own, that may
// be asked at any time and always get further, while nobody else waits for them. What each step
// takes away is held by `erasure.int.test.ts` and `erasure-edges.int.test.ts`; here is how the
// steps go: in windows made small, under locks others hold, against a store that is slow or
// away, and by the job that goes on with them. On a database of its own.

const HOUR = 3_600_000;
const begunAt = Date.now();
let ahead = 0;
const clock = {
  now: () => new Date(Date.parse("2033-04-10T12:00:00.000Z") + ahead + Date.now() - begunAt),
};

const h = boardOf(process.env.TEST_DATABASE_URL, {
  clock,
  providers: [createFixtureProvider()],
  admins: ["alice"],
  listed: ["alice", "bob", "carol", "dana", "eli", "gus", "acme-mira"],
  sessionTtlMs: 400 * 24 * HOUR,
});
const { send, sendAs, idOf, tokenOf, makeAgent } = apiOf(h);
const IN = projectPath("web");
const { createTask } = workIn(h, IN);
const db = () => drizzleOf(h.database);
const silent = pino({ level: "silent" });
/** A case that makes and erases several members has longer than the others. */
const LONG = 240_000;

let alice: string;
let aliceId: string;
let bobId: string;
let workspaceId: string;
let mira: string;
let store: BlobStore;

beforeAll(async () => {
  alice = await h.signIn("alice");
  aliceId = await idOf(alice);
  bobId = await idOf(await h.signIn("bob"));
  const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
  workspaceId = workspace?.id ?? "";
  mira = await makeAgent(alice, { login: "acme-mira", handle: "mira", name: "Mira" });
  store = createPgBlobStore(h.database);
});

let made = 0;
/** A member who is out already, as a row: what an erasure begins from. */
async function out(login: string): Promise<string> {
  made += 1;
  const now = clock.now();
  const [row] = await db()
    .insert(people)
    .values({
      workspaceId,
      host: "gh",
      hostAccountId: `gone-${made}`,
      login,
      name: `${login} by name`,
      status: "deactivated",
      deactivatedAt: now,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: people.id });
  return row?.id ?? "";
}

/** Lines of the feed about the member, by Alice, as the console writes them. */
const linesAbout = (id: string, login: string, many: number): Promise<number[]> =>
  db().transaction(async (tx) => {
    const numbers: number[] = [];
    for (let at = 0; at < many; at += 1) {
      numbers.push(
        await recordEvent(tx, {
          workspaceId,
          kind: "person.updated",
          actor: { id: aliceId },
          data: { personId: id, login, fields: ["title"] },
          now: clock.now(),
        }),
      );
    }
    return numbers;
  });
const loginsOf = async (numbers: readonly number[]) =>
  (
    await db()
      .select({ data: events.data })
      .from(events)
      .where(inArray(events.id, [...numbers]))
      .orderBy(asc(events.id))
  ).map((line) => line.data.login);
const all = <T>(many: number, one: T): T[] => Array.from({ length: many }, () => one);

const eraseNow = (personId: string) =>
  erasePerson(h.database, {
    workspaceId,
    actor: { id: aliceId },
    personId,
    now: clock.now(),
  });
const goOn = (
  personId: string,
  more: {
    readonly sizes?: Partial<ErasureSizes>;
    readonly blobs?: BlobStore;
    readonly signal?: AbortSignal;
  } = {},
) =>
  goOnWithErasure(h.database, {
    personId,
    now: clock.now(),
    blobs: () => Promise.resolve(more.blobs ?? store),
    signal: more.signal ?? AbortSignal.timeout(60_000),
    sizes: more.sizes,
  });
const rowOf = async (personId: string) =>
  (await db().select().from(erasures).where(eq(erasures.personId, personId)))[0];

/** Resolves when a statement waits for a lock that `holder` has, and not where one waits for another's. */
const somebodyWaits = async (holder: Transaction): Promise<"waits"> => {
  const { rows } = await holder.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
  for (;;) {
    const held = await db().execute<{ waiting: number }>(sql`
      select count(*)::int as waiting from pg_locks
      where not granted and ${rows[0]?.pid}::int = any(pg_blocking_pids(pid))`);
    if ((held.rows[0]?.waiting ?? 0) > 0) {
      return "waits";
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
/** A step begun by `work` while a lock is held, for as long as `meanwhile` takes. */
async function whileHeld<T>(
  lock: ReturnType<typeof sql>,
  work: () => Promise<T>,
  meanwhile: () => Promise<void>,
): Promise<T> {
  let working: Promise<T> | undefined;
  await db().transaction(async (tx) => {
    await tx.execute(lock);
    working = work();
    expect(await Promise.race([working.then(() => "went through"), somebodyWaits(tx)])).toBe(
      "waits",
    );
    await meanwhile();
  });
  return await (working as Promise<T>);
}
/** What anybody else does with the people of the workspace: someone new signs in, and a member is changed. */
const peopleGoOn = async (login: string): Promise<void> => {
  expect(await idOf(await h.signIn(login))).toMatch(/^[0-9a-f-]{36}$/);
  const changed = await send(alice, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
    title: `Changed as ${login} came`,
  });
  expect(changed.status).toBe(200);
};

/** Makes a message one of before the console kept whom a message names beside it. */
const asOfBefore = (personId: string, number: number) =>
  db()
    .update(agentSignals)
    .set({ names: null })
    .where(and(eq(agentSignals.personId, personId), eq(agentSignals.number, number)));

describe("the steps of an erasure", () => {
  it(
    "read the feed and every table a window at a time, each window whole",
    async () => {
      const id = await out("windowed-1");
      const before = await linesAbout(id, "windowed-1", 11);
      const told = (at: number) => ({
        account: mira,
        kind: "tell" as const,
        key: `n:${at}`,
      });
      const account = await findPerson(h.database, workspaceId, mira);
      if (account === undefined) {
        throw new Error("the account was not found");
      }
      // Five that say whom they name, and five of before the console kept it.
      for (let at = 0; at < 10; at += 1) {
        const { number } = await sendSignal(h.database, {
          ...told(at),
          account,
          by: undefined,
          source: "console",
          text: `@windowed-1 offers you a secret, the ${at}th.`,
          names: [calledInWords({ id, login: "windowed-1" })],
          set: undefined,
          now: clock.now(),
        });
        if (at % 2 === 1) {
          await asOfBefore(mira, number);
        }
      }
      await db()
        .insert(packNotes)
        .values(
          Array.from({ length: 5 }, (_, at) => ({
            workspaceId,
            body: `Note ${at}`,
            authorId: id,
            agent: "their laptop",
            createdAt: clock.now(),
          })),
        );
      await db()
        .insert(notifications)
        .values(
          before.slice(0, 5).map((eventId) => ({
            workspaceId,
            personId: id,
            eventId,
            kind: "agent" as const,
            createdAt: clock.now(),
          })),
        );
      await eraseNow(id);
      // From that transaction on they are erased, and the names wait for the steps alone.
      expect(await erasureOf(h.database, id)).toMatchObject({ going: true, namesLeft: false });
      expect(await rowOf(id)).toMatchObject({ step: "feed", login: "windowed-1", handle: null });
      expect(await loginsOf(before)).toEqual(all(11, "windowed-1"));

      const sizes = { lines: 3, rows: 2 };
      const { refusal } = await goOn(id, { sizes });
      expect(refusal).toBeUndefined();
      expect(await loginsOf(before)).toEqual(all(11, ERASED_LOGIN));
      const signals = await db()
        .select({ text: agentSignals.text })
        .from(agentSignals)
        .where(eq(agentSignals.personId, mira))
        .orderBy(asc(agentSignals.number));
      expect(signals.filter((one) => one.text.includes("windowed-1"))).toEqual([]);
      expect(signals.filter((one) => one.text.startsWith(`${ERASED_LOGIN} offers`))).toHaveLength(
        10,
      );
      const notes = await db()
        .select({ agent: packNotes.agent })
        .from(packNotes)
        .where(eq(packNotes.authorId, id));
      expect(notes.map((note) => note.agent)).toEqual(all(5, ERASED_AGENT));
      expect(await db().select().from(notifications).where(eq(notifications.personId, id))).toEqual(
        [],
      );
      expect(await erasureOf(h.database, id)).toMatchObject({ going: false });
      expect(await rowOf(id)).toMatchObject({ step: "settling", login: null, handle: null });

      // Lines written since, by a request that had read the member before: they say the id.
      const since = await linesAbout(id, "windowed-1", 7);
      await goOn(id, { sizes });
      expect(await loginsOf(since)).toEqual(all(7, "windowed-1"));
      ahead += ERASURE_SETTLES_MS;
      await goOn(id, { sizes });
      expect(await loginsOf(since)).toEqual(all(7, ERASED_LOGIN));
      expect(await rowOf(id)).toBeUndefined();
    },
    LONG,
  );

  it(
    "begin once every line numbered before the erasure is there, and find one that came late",
    async () => {
      const id = await out("late-line-1");
      let late: number[] = [];
      let went: Promise<unknown> = Promise.resolve();
      await db().transaction(async (tx) => {
        // A line about them, numbered already, whose transaction has not ended.
        late = [
          await recordEvent(tx, {
            workspaceId,
            kind: "person.updated",
            actor: { id: aliceId },
            data: { personId: id, login: "late-line-1", fields: ["title"] },
            now: clock.now(),
          }),
        ];
        await eraseNow(id);
        went = goOn(id);
        await went;
        expect(await rowOf(id)).toMatchObject({ step: "feed", login: "late-line-1" });
        expect(await erasureOf(h.database, id)).toMatchObject({ going: true });
      });
      await goOn(id);
      expect(await loginsOf(late)).toEqual([ERASED_LOGIN]);
      expect(await erasureOf(h.database, id)).toMatchObject({ going: false });
    },
    LONG,
  );

  it(
    "are safe to ask from several places at once",
    async () => {
      const id = await out("asked-at-once");
      const lines = await linesAbout(id, "asked-at-once", 20);
      await eraseNow(id);
      const asked = await Promise.all(
        Array.from({ length: 4 }, () => goOn(id, { sizes: { lines: 2, rows: 1 } })),
      );
      expect(asked.map((one) => one.refusal)).toEqual(all(4, undefined));
      await goOn(id);
      expect(await loginsOf(lines)).toEqual(all(20, ERASED_LOGIN));
      expect(await rowOf(id)).toMatchObject({ step: "settling" });
    },
    LONG,
  );

  it("stop where they are when the time is up, and go on from there", async () => {
    const id = await out("stopped-short");
    const lines = await linesAbout(id, "stopped-short", 5);
    await eraseNow(id);
    await goOn(id, { signal: AbortSignal.abort() });
    expect(await rowOf(id)).toMatchObject({ step: "feed", login: "stopped-short" });
    expect(await loginsOf(lines)).toEqual(all(5, "stopped-short"));
    await goOn(id);
    expect(await loginsOf(lines)).toEqual(all(5, ERASED_LOGIN));
  });

  it(
    "are said to be under way until the names of the member's agents are out as well",
    async () => {
      const id = await out("going-still");
      const account = await findPerson(h.database, workspaceId, mira);
      if (account === undefined) {
        throw new Error("the account was not found");
      }
      const signal = await sendSignal(h.database, {
        account,
        kind: "tell",
        by: undefined,
        source: "console",
        key: undefined,
        text: "@going-still offers you a secret.",
        names: [],
        set: undefined,
        now: clock.now(),
      });
      await asOfBefore(mira, signal.number);
      await db().insert(packNotes).values({
        workspaceId,
        body: "A note",
        authorId: id,
        agent: "their laptop",
        createdAt: clock.now(),
      });
      const agentSaid = async () =>
        (
          await db()
            .select({ agent: packNotes.agent })
            .from(packNotes)
            .where(eq(packNotes.authorId, id))
        ).map((note) => note.agent);
      await eraseNow(id);
      // Stopped at each of the two steps after the feed: neither is the last that a page waits for.
      const time = new AbortController();
      await whileHeld(
        sql`select number from ${agentSignals}
          where person_id = ${mira}::uuid and number = ${signal.number} for update`,
        () => goOn(id, { signal: time.signal }),
        async () => {
          expect(await rowOf(id)).toMatchObject({ step: "signals" });
          expect(await erasureOf(h.database, id)).toMatchObject({ going: true });
          time.abort();
        },
      );
      expect(await rowOf(id)).toMatchObject({ step: "labels" });
      expect(await agentSaid()).toEqual(["their laptop"]);
      expect(await erasureOf(h.database, id)).toMatchObject({ going: true });
      await goOn(id);
      expect(await agentSaid()).toEqual([ERASED_AGENT]);
      expect(await erasureOf(h.database, id)).toMatchObject({ going: false });
    },
    LONG,
  );

  it("keep no name past the step that reads it, which the database holds too", async () => {
    const id = await out("held-by-a-check");
    await eraseNow(id);
    const refusedBy = async (work: Promise<unknown>): Promise<string> => {
      try {
        await work;
        return "taken";
      } catch (error) {
        const { cause } = error as { cause?: { constraint?: string } };
        return cause?.constraint ?? String(error);
      }
    };
    const past = (set: object) =>
      refusedBy(
        db()
          .update(erasures)
          .set({ step: "settling", ...set })
          .where(eq(erasures.personId, id)),
      );
    expect(await past({ called: null })).toBe("erasures_names_check");
    expect(await past({ login: null, handle: null })).toBe("erasures_called_check");
    // And what an erasure left is said of an erased member alone.
    for (const left of [{ erasedFeedLeft: true }, { erasedMonthsAway: ["2033-01"] }]) {
      expect(await refusedBy(db().update(people).set(left).where(eq(people.id, bobId)))).toBe(
        "people_erased_left_check",
      );
    }
    await goOn(id);
    expect(await rowOf(id)).toMatchObject({ login: null, handle: null });
  });
});

describe("whoever else is at work while a member is erased", () => {
  it(
    "signs in and is changed while a step waits: it holds nothing of the workspace's or of its people",
    async () => {
      const id = await out("held-window");
      const lines = await linesAbout(id, "held-window", 3);
      await eraseNow(id);
      const done = await whileHeld(
        sql`select id from ${events} where id = ${lines[1] ?? 0} for update`,
        () => goOn(id, { sizes: { lines: 3 } }),
        () => peopleGoOn("carol"),
      );
      expect(done.refusal).toBeUndefined();
      expect(await loginsOf(lines)).toEqual(all(3, ERASED_LOGIN));
    },
    LONG,
  );

  it(
    "signs in and is changed while the erasure itself waits for a write that is under way",
    async () => {
      const id = await out("held-member");
      const erased = await whileHeld(
        sql`select id from ${people} where id = ${id}::uuid for key share`,
        () => eraseNow(id),
        () => peopleGoOn("dana"),
      );
      expect(erased.now).toBe(true);
      expect(await erasureOf(h.database, id)).toBeDefined();
    },
    LONG,
  );

  it(
    "is woken by what the board tells, where another it was about to wake is erased first",
    async () => {
      const tilda = await makeAgent(alice, { login: "acme-tilda", handle: "tilda", name: "Tilda" });
      const vera = await makeAgent(alice, { login: "acme-vera", handle: "vera", name: "Vera" });
      await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
      const laptop = bearer(await tokenOf(await h.signIn("bob"), "bob-laptop"));
      const task = await createTask(laptop, { title: "Read the notes" });
      const logged: string[] = [];
      const wakes = wakesOf(h, clock, {
        logger: pino({ level: "warn" }, { write: (line: string) => void logged.push(line) }),
      });
      await wakes.sweep();
      const said = await send(laptop, "POST", `${IN}/tasks/${task.number}/comments`, {
        body: "@tilda and @vera, read this.",
      });
      expect(said.status, await said.clone().text()).toBe(201);
      // The pass has read whom it tells, and waits for the row of whoever spoke.
      await whileHeld(
        sql`select id from ${people} where id = ${bobId}::uuid for update`,
        () => wakes.sweep(),
        async () => {
          const gone = await send(alice, "PATCH", `${REST_ROUTES.people}/${tilda}`, {
            status: "deactivated",
          });
          expect(gone.status, await gone.clone().text()).toBe(200);
          await eraseNow(tilda);
        },
      );
      expect(logged).toEqual([]);
      const heard = async (id: string) =>
        (
          await db()
            .select({ text: agentSignals.text })
            .from(agentSignals)
            .where(eq(agentSignals.personId, id))
        ).filter((one) => one.text.includes("read this"));
      expect(await heard(vera)).toHaveLength(1);
      expect(await heard(tilda)).toEqual([]);
    },
    LONG,
  );

  it(
    "costs a step that met another writer over a lock one more try",
    async () => {
      // The database ends whichever of the two finds the other in its way, which is the step where
      // it waited first; where this machine took too long over the second lock, it is met anew.
      let met = "";
      for (let at = 0; met === "" && at < 5; at += 1) {
        const id = await out(`met-over-a-lock-${at}`);
        await db().insert(packNotes).values({
          workspaceId,
          body: "A note",
          authorId: id,
          agent: "their laptop",
          createdAt: clock.now(),
        });
        await eraseNow(id);
        // Another writer holds the note the step comes to, and then wants the row of the erasure,
        // which the step holds.
        let working: ReturnType<typeof goOn> | undefined;
        try {
          await db().transaction(async (tx) => {
            await tx.execute(
              sql`select id from ${packNotes} where author_id = ${id}::uuid for update`,
            );
            working = goOn(id);
            expect(await somebodyWaits(tx)).toBe("waits");
            await tx.execute(
              sql`select step from ${erasures} where person_id = ${id}::uuid for update`,
            );
          });
          met = id;
        } catch (error) {
          expect(error).toMatchObject({ cause: { code: "40P01" } });
        }
        expect((await working)?.refusal).toBeUndefined();
      }
      // Nobody but another who erases holds that row outside of this test, so the one more try stops
      // where it still finds it held, and what is left is for whoever goes on.
      expect((await goOn(met)).refusal).toBeUndefined();
      const said = await db()
        .select({ agent: packNotes.agent })
        .from(packNotes)
        .where(eq(packNotes.authorId, met));
      expect(said).toEqual([{ agent: ERASED_AGENT }]);
    },
    LONG,
  );
});

const SESSION = restAgentSessionInputSchema.parse({
  product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
  model: "opus",
  effort: null,
  resumed: false,
  machine: { name: "steps-box", os: "Ubuntu 24.04", user: "steps-user" },
});
/** A text too long for its event's row, so that its bytes are the store's. */
const long = (word: string) => `${word} ${"x".repeat(40_000)}`;

/** An erased account with ended sessions, one for each list of texts, none of their records removed yet. */
async function erasedWith(handle: string, sessions: readonly (readonly string[])[]) {
  const id = await makeAgent(alice, { login: `acme-${handle}`, handle, name: handle });
  const account = await findPerson(h.database, workspaceId, id);
  if (account === undefined) {
    throw new Error("the account was not found");
  }
  const ids: string[] = [];
  for (const texts of sessions) {
    const now = clock.now();
    const { session } = await beginSession(h.database, { account, session: SESSION, now });
    await appendEvents(h.database, store, {
      account,
      sessionId: session.id,
      events: texts.map((text, index) => ({
        n: index + 1,
        kind: "assistant" as const,
        at: now.toISOString(),
        text,
      })),
      now,
    });
    await endSession(h.database, { account, sessionId: session.id, how: "stopped", now });
    ids.push(session.id);
  }
  expect(
    (await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { status: "deactivated" })).status,
  ).toBe(200);
  await eraseNow(id);
  return { id, sessions: ids };
}
const eventsOf = async (personId: string) =>
  (
    await db()
      .select({ text: transcriptEvents.text })
      .from(transcriptEvents)
      .where(eq(transcriptEvents.personId, personId))
  ).map((event) => event.text.split(" ")[0]);
const sessionsOf = async (personId: string) =>
  (
    await db()
      .select({ id: transcriptSessions.id })
      .from(transcriptSessions)
      .where(eq(transcriptSessions.personId, personId))
      .orderBy(asc(transcriptSessions.startedAt))
  ).map((session) => session.id);

describe("the records of an erased account", () => {
  it(
    "are asked of the store with no transaction open, and what was removed stays removed",
    async () => {
      const texts = ["r1", "r2", "r3", "r4", "r5", "r6"];
      const { id } = await erasedWith("rhea", [[...texts.map(long), "short"]]);
      const time = new AbortController();
      let asked = 0;
      let open = 0;
      const slow: BlobStore = {
        ...store,
        remove: async (sha256, shelf) => {
          asked += 1;
          const idle = await db().execute<{ open: number }>(sql`
            select count(*)::int as open from pg_stat_activity
            where datname = current_database() and state like 'idle in transaction%'`);
          open += idle.rows[0]?.open ?? 0;
          await store.remove(sha256, shelf);
          if (asked === 3) {
            time.abort();
          }
        },
      };
      const cut = await goOn(id, { blobs: slow, signal: time.signal, sizes: { removed: 1 } });
      expect(cut).toEqual({ sessions: 0, refusal: undefined });
      expect(open).toBe(0);
      // Two went with the rows that named them; the third is asked for again, which costs nothing.
      expect(asked).toBe(3);
      expect(await eventsOf(id)).toHaveLength(5);
      expect(await erasureOf(h.database, id)).toMatchObject({ going: true, sessionsLeft: 1 });
      // A session half removed is held to no chain meanwhile, and every other one is.
      expect((await checkTranscript(h.database)).broken).toEqual([]);

      expect(await goOn(id)).toEqual({ sessions: 1, refusal: undefined });
      expect(await eventsOf(id)).toEqual([]);
      const left = await db().execute<{ rows: number }>(
        sql`select count(*)::int as rows from transcript.blobs`,
      );
      expect(left.rows[0]?.rows).toBe(0);
      expect(await erasureOf(h.database, id)).toMatchObject({ going: false, sessionsLeft: 0 });
    },
    LONG,
  );

  it(
    "are asked for once of a store that is away, and past one text of a store that refuses it",
    async () => {
      const { id, sessions } = await erasedWith("otto", [
        [long("o1"), "between"],
        [long("o2"), long("o3")],
      ]);
      let asked = 0;
      const away = new BlobStoreError("unavailable", "the bucket could not be reached");
      const answer = await goOn(id, {
        sizes: { removed: 1 },
        blobs: {
          ...store,
          remove: () => {
            asked += 1;
            return Promise.reject(away);
          },
        },
      });
      expect(answer).toEqual({ sessions: 0, refusal: away });
      expect(asked).toBe(1);
      expect(await eventsOf(id)).toHaveLength(4);
      // The names do not wait for the store.
      expect(await rowOf(id)).toMatchObject({ step: "settling" });

      // One text is locked in the store: its session keeps that one event, and all else goes.
      const [locked] = await db()
        .select({ sha256: transcriptEvents.textSha256 })
        .from(transcriptEvents)
        .where(
          sql`${transcriptEvents.personId} = ${id}::uuid and ${transcriptEvents.text} like 'o1 %'`,
        );
      const refusal = new BlobStoreError("forbidden", "the object is locked");
      const past = await goOn(id, {
        sizes: { removed: 1 },
        blobs: {
          ...store,
          remove: (sha256, shelf) =>
            sha256 === locked?.sha256 ? Promise.reject(refusal) : store.remove(sha256, shelf),
        },
      });
      expect(past).toEqual({ sessions: 1, refusal });
      expect(await eventsOf(id)).toEqual(["o1"]);
      expect(await sessionsOf(id)).toEqual([sessions[0]]);
      await goOn(id);
      expect(await sessionsOf(id)).toEqual([]);
    },
    LONG,
  );

  it(
    "are removed though a step over the names fails, which is taken again",
    async () => {
      const { id } = await erasedWith("uma", [["one"], ["two"]]);
      // A place no signal has: the database refuses the step, and each that is asked after it.
      await db()
        .update(erasures)
        .set({ step: "signals", called: null, reached: "nowhere/0" })
        .where(eq(erasures.personId, id));
      const answer = await goOn(id);
      expect(answer.refusal).toBeInstanceOf(Error);
      expect(answer.sessions).toBe(2);
      expect(await sessionsOf(id)).toEqual([]);
      expect(await rowOf(id)).toMatchObject({ step: "signals" });
      expect(await erasureOf(h.database, id)).toMatchObject({ going: true, sessionsLeft: 0 });
      await db()
        .update(erasures)
        .set({ step: "feed", reached: null })
        .where(eq(erasures.personId, id));
      expect(await goOn(id)).toEqual({ sessions: 0, refusal: undefined });
      expect(await rowOf(id)).toMatchObject({ step: "settling" });
    },
    LONG,
  );

  it(
    "name every month that is not in the database, each beside the others",
    async () => {
      const { id, sessions } = await erasedWith("tove", [["one"], ["two"], ["three"]]);
      // Two of the sessions are of months whose tables somebody moved away.
      for (const [index, month] of ["2031-02", "2031-01"].entries()) {
        await db().execute(
          sql`delete from ${transcriptEvents} where session_id = ${sessions[index]}::uuid`,
        );
        await db()
          .update(transcriptSessions)
          .set({ month })
          .where(eq(transcriptSessions.id, sessions[index] ?? ""));
      }
      expect(await goOn(id)).toEqual({ sessions: 3, refusal: undefined });
      expect(await erasureOf(h.database, id)).toMatchObject({
        going: false,
        monthsAway: ["2031-01", "2031-02"],
        sessionsLeft: 0,
      });
    },
    LONG,
  );

  it(
    "leave another account's session every text it says too",
    async () => {
      const kept = await makeAgent(alice, { login: "acme-pia", handle: "pia", name: "Pia" });
      const account = await findPerson(h.database, workspaceId, kept);
      if (account === undefined) {
        throw new Error("the account was not found");
      }
      const now = clock.now();
      const { session } = await beginSession(h.database, { account, session: SESSION, now });
      await appendEvents(h.database, store, {
        account,
        sessionId: session.id,
        events: [{ n: 1, kind: "assistant", at: now.toISOString(), text: long("both") }],
        now,
      });
      const { id } = await erasedWith("quin", [[long("both"), long("alone")]]);
      const removed: string[] = [];
      expect(
        await goOn(id, {
          blobs: {
            ...store,
            remove: (sha256, shelf) => {
              removed.push(sha256);
              return store.remove(sha256, shelf);
            },
          },
        }),
      ).toEqual({ sessions: 1, refusal: undefined });
      expect(removed).toHaveLength(1);
      const [said] = await db()
        .select({ sha256: transcriptEvents.textSha256 })
        .from(transcriptEvents)
        .where(eq(transcriptEvents.personId, kept));
      const bytes = await store.get(said?.sha256 ?? "", { transcript: session.month });
      expect(Buffer.from(bytes ?? new Uint8Array()).toString("utf8")).toBe(long("both"));
    },
    LONG,
  );
});

describe("the files sent to an erased agent account", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  /** Files sent to an account with a message, as a supervisor's is kept, and what each is kept under. */
  const sent = async (personId: string, texts: readonly string[]): Promise<string[]> => {
    const account = await findPerson(h.database, workspaceId, personId);
    if (account === undefined) {
      throw new Error("the account was not found");
    }
    const now = clock.now();
    const files = await Promise.all(
      texts.map(async (text, at) => ({
        name: `${at}.txt`,
        contentType: "text/plain",
        ...(await store.put(bytes(text), now)),
      })),
    );
    await sendSignal(h.database, {
      account,
      kind: "tell",
      by: { id: aliceId },
      source: "person",
      key: undefined,
      text: "Look at these.",
      names: [],
      set: undefined,
      files,
      now,
    });
    return files.map((file) => file.sha256);
  };
  const madeOut = async (handle: string, texts: readonly string[]) => {
    const id = await makeAgent(alice, { login: `acme-${handle}`, handle, name: handle });
    const files = await sent(id, texts);
    const taken = await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, {
      status: "deactivated",
    });
    expect(taken.status).toBe(200);
    return { id, files };
  };
  const kept = async (files: readonly string[]) =>
    Promise.all(files.map(async (sha256) => (await store.get(sha256)) !== undefined));

  it(
    "go from the store with it, but for those something else names",
    async () => {
      const task = await createTask(alice, { title: "With a file" });
      const { id, files } = await madeOut("vesna", [
        "alone",
        "alone too",
        "of a comment",
        "of both",
      ]);
      await sent(mira, ["of both"]);
      const form = new FormData();
      form.append("body", "The same file.");
      form.append("file", new File([bytes("of a comment")], "same.txt", { type: "text/plain" }));
      const said = await send(alice, "POST", `${IN}/tasks/${task.id}/comments`, form);
      expect(said.status, await said.clone().text()).toBe(201);
      ahead += ERASURE_SETTLES_MS + 1000;
      await eraseNow(id);
      expect((await rowOf(id))?.files?.toSorted()).toEqual(files.toSorted());
      expect(await goOn(id, { sizes: { removed: 1 } })).toEqual({
        sessions: 0,
        refusal: undefined,
      });
      expect(await kept(files)).toEqual([false, false, true, true]);
      expect((await rowOf(id))?.files).toBeNull();
      // The message they were sent with went too.
      expect(await db().select().from(agentSignals).where(eq(agentSignals.personId, id))).toEqual(
        [],
      );
      expect(await erasureOf(h.database, id)).toMatchObject({ going: false });
      // Whom else a file was sent to has it as before.
      expect(await store.get(files[3] ?? "")).toEqual(Buffer.from("of both"));
    },
    LONG,
  );

  it(
    "wait where the same bytes were just handed in again, and where the store refuses, and hold nothing else back",
    async () => {
      const { id, files } = await madeOut("wanda", ["fresh", "locked", "loose"]);
      ahead += ERASURE_SETTLES_MS + 1000;
      // Somebody hands the first in again, and has not said yet what for.
      await store.put(bytes("fresh"), clock.now());
      await eraseNow(id);
      const refusal = new BlobStoreError("forbidden", "the object is locked");
      const blobs: BlobStore = {
        ...store,
        letGo: (sha256, before) =>
          sha256 === files[1] ? Promise.reject(refusal) : store.letGo(sha256, before),
      };
      expect(await goOn(id, { blobs })).toEqual({ sessions: 0, refusal });
      expect(await kept(files)).toEqual([true, true, false]);
      const waits = await rowOf(id);
      expect(waits?.step).toBe("settling");
      expect(waits?.files?.toSorted()).toEqual(files.slice(0, 2).toSorted());
      // It goes on, and is taken up for them while its own hour is not over.
      expect(await erasureOf(h.database, id)).toMatchObject({ going: true, sessionsLeft: 0 });
      await db().delete(erasures).where(ne(erasures.personId, id));
      expect(await nextErasure(h.database, { now: clock.now(), passed: [] })).toBe(id);
      // A store that is away is asked no more by this pass.
      const away = new BlobStoreError("unavailable", "the bucket could not be reached");
      let asked = 0;
      const gone: BlobStore = {
        ...store,
        letGo: () => {
          asked += 1;
          return Promise.reject(away);
        },
      };
      expect(await goOn(id, { blobs: gone, sizes: { removed: 1 } })).toEqual({
        sessions: 0,
        refusal: away,
      });
      expect(asked).toBe(1);
      ahead += ERASURE_SETTLES_MS + 1000;
      expect(await goOn(id)).toEqual({ sessions: 0, refusal: undefined });
      expect(await kept(files)).toEqual([false, false, false]);
      expect(await rowOf(id)).toBeUndefined();
    },
    LONG,
  );
});

describe("the job that goes on with erasures", () => {
  const eraserOf = (options: { readonly blobs?: BlobStore; readonly passMs?: number } = {}) =>
    new Eraser({
      database: h.database,
      clock,
      logger: silent,
      blobs: () => Promise.resolve(options.blobs ?? store),
      passMs: options.passMs,
    });
  /** A store that never answers. */
  const silentStore = (): BlobStore => ({ ...store, remove: () => new Promise(() => {}) });

  it(
    "ends every one that settles, however many a day has, and is handed none again",
    async () => {
      const ids: string[] = [];
      for (let at = 0; at < 6; at += 1) {
        const id = await out(`many-${at}`);
        await linesAbout(id, `many-${at}`, 1);
        await eraseNow(id);
        ids.push(id);
      }
      const eraser = eraserOf({ passMs: LONG });
      await eraser.sweep();
      expect(
        (await db().select({ step: erasures.step }).from(erasures)).filter(
          (one) => one.step !== "settling",
        ),
      ).toEqual([]);
      // Nothing to do until they settle: none is taken up for it.
      expect(await nextErasure(h.database, { now: clock.now(), passed: [] })).toBeUndefined();
      ahead += ERASURE_SETTLES_MS;
      await eraser.sweep();
      expect(await db().select().from(erasures)).toEqual([]);
      const answered = await sendAs(
        restErasedSchema,
        alice,
        "POST",
        `${REST_ROUTES.people}/${ids[0]}/erase`,
        { now: true },
      );
      expect(answered).toMatchObject({ stands: "gone", sessionsLeft: 0, namesLeft: false });
    },
    LONG,
  );

  it(
    "holds a pass to its time, begins the next with another, and closes at once",
    async () => {
      const one = await erasedWith("rosa", [[long("s1")]]);
      const other = await erasedWith("saul", [[long("s2")]]);
      const passes: string[] = [];
      const tried = async () =>
        (
          await db()
            .select({ id: erasures.personId, triedAt: erasures.triedAt })
            .from(erasures)
            .where(inArray(erasures.personId, [one.id, other.id]))
        ).filter((row) => row.triedAt !== null);
      const held = eraserOf({ blobs: silentStore(), passMs: 300 });
      await held.sweep();
      passes.push(...(await tried()).map((row) => row.id));
      expect(passes).toHaveLength(1);
      // The store holds the first back; the next pass begins with the other.
      await held.sweep();
      expect((await tried()).map((row) => row.id).sort()).toEqual([one.id, other.id].sort());
      // A pass that has all the time there is ends with the job.
      const endless = eraserOf({ blobs: silentStore(), passMs: 3_600_000 });
      const pass = endless.sweep();
      await expect
        .poll(async () => (await rowOf(one.id))?.step, { timeout: 60_000 })
        .toBe("settling");
      await endless.close();
      await pass;
      await endless.sweep();
      // And one with a store that answers removes both.
      await eraserOf({ passMs: LONG }).sweep();
      expect(await sessionsOf(one.id)).toEqual([]);
      expect(await sessionsOf(other.id)).toEqual([]);
    },
    LONG,
  );
});
