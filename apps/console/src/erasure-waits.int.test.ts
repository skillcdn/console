import {
  ERASED_LOGIN,
  ERASURE_WAIT_DAYS,
  REST_ROUTES,
  restErasedSchema,
  restEventsSchema,
  restListingSchema,
  restPeopleSchema,
  restPersonSchema,
} from "@skillcdn/console/api";
import { asc, eq, inArray, sql } from "drizzle-orm";
import pino from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { createDatabase, drizzleOf } from "./db/client.js";
import { anyErasureLeft } from "./db/queries/erasure.js";
import { beginErasureDue } from "./db/queries/erasure-waits.js";
import { syncWorkspaceDirectory } from "./db/queries/member-directories.js";
import { createListing, syncOrganization } from "./db/queries/people.js";
import { erasures, events, people } from "./db/schema.js";
import { Eraser } from "./jobs/eraser.js";
import { apiOf, bearer, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The seven days before an erasure (ADR-0406): asked for, it changes nothing but that the
// member's row says the day; anyone who administers calls it off, whoever takes the member back
// in ends it, and the worker begins it on its day. On a database of its own.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let ahead = 0;
const clock = { now: () => new Date(Date.parse("2033-05-02T09:00:00.000Z") + ahead) };

const h = boardOf(process.env.TEST_DATABASE_URL, {
  clock,
  providers: [createFixtureProvider("gh", { more: ["hana", "ivan"] })],
  admins: ["alice"],
  listed: ["alice", "bob", "carol", "dana", "eli", "gus", "hana", "ivan", "acme-mira", "acme-juno"],
  sessionTtlMs: 400 * DAY,
});
const { get, send, sendAs, readAs, idOf, tokenOf, makeAgent } = apiOf(h);
const db = () => drizzleOf(h.database);

let alice: string;
let bob: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
});

const personAt = (id: string) => `${REST_ROUTES.people}/${id}`;
const stand = (id: string, status: "active" | "deactivated", as = alice) =>
  send(as, "PATCH", personAt(id), { status });
/** A member who signed in and was taken out. */
async function out(login: string): Promise<{ readonly id: string; readonly cookie: string }> {
  const cookie = await h.signIn(login);
  const id = await idOf(cookie);
  expect((await stand(id, "deactivated")).status).toBe(200);
  return { id, cookie };
}
const ask = (id: string, body: object = {}, as = alice) =>
  sendAs(restErasedSchema, as, "POST", `${personAt(id)}/erase`, body);
const callOff = (id: string, as = alice) => send(as, "DELETE", `${personAt(id)}/erase`);
const listed = async (id: string, as = alice) =>
  (await readAs(restPeopleSchema, as, REST_ROUTES.people)).items.find((one) => one.id === id);
const rowOf = async (id: string) =>
  (await db().select().from(people).where(eq(people.id, id)).limit(1))[0];
const saidOf = async (id: string) =>
  (
    await db()
      .select({ kind: events.kind, by: events.actorId, data: events.data })
      .from(events)
      .where(sql`${events.data} ->> 'personId' = ${id} and ${events.kind} like 'person.eras%'`)
      .orderBy(asc(events.id))
  ).map(({ kind, by, data }) => ({ kind, by, data }));
const eraser = () =>
  new Eraser({
    database: h.database,
    clock,
    logger: pino({ level: "silent" }),
    blobs: () => Promise.resolve(createPgBlobStore(h.database)),
  });

describe("an erasure that was asked for", () => {
  it("waits seven days with nothing of the member changed, and says the day to whoever administers", async () => {
    const { id } = await out("carol");
    const before = await rowOf(id);
    const until = new Date(clock.now().getTime() + ERASURE_WAIT_DAYS * DAY).toISOString();
    const asked = await ask(id);
    expect(asked).toEqual({
      person: { ...(await listed(id)), teams: undefined, eraseAt: until },
      erasedAt: null,
      stands: "waiting",
      sessionsLeft: 0,
      monthsAway: [],
      namesLeft: false,
      linesLeft: [],
    });
    const aliceId = await idOf(alice);
    expect(await rowOf(id)).toEqual({
      ...before,
      eraseAt: new Date(until),
      eraseById: aliceId,
      updatedAt: expect.any(Date),
    });
    expect((await listed(id))?.eraseAt).toBe(until);
    // A member who does not administer reads who is out, and nothing of what is to become of them.
    expect(await listed(id, bob)).toMatchObject({ login: "carol", status: "deactivated" });
    expect((await listed(id, bob))?.eraseAt).toBeUndefined();
    // Nor does the workspace's feed say it to them, read from either end; to whoever administers it does.
    const feedOf = async (as: string, page: string) =>
      (await readAs(restEventsSchema, as, `${REST_ROUTES.events}${page}`)).items
        .filter((event) => event.data.personId === id || event.data.login === "carol")
        .map(({ kind }) => kind);
    for (const page of ["?after=0&limit=100", "?latest=true&limit=100"]) {
      expect(await feedOf(alice, page)).toContain("person.erasure_asked");
      const read = await feedOf(bob, page);
      expect(read).toContain("person.deactivated");
      expect(read).not.toContain("person.erasure_asked");
    }
    // Asked once more, it is on the day it was, and the board is told once.
    ahead += 2 * DAY;
    expect((await ask(id)).person.eraseAt).toBe(until);
    expect(await saidOf(id)).toEqual([
      {
        kind: "person.erasure_asked",
        by: aliceId,
        data: { login: "carol", personId: id, until },
      },
    ]);
    // Until its day the job passes it, and says that there is something left to do.
    ahead += 5 * DAY - 1;
    await eraser().sweep();
    expect((await rowOf(id))?.login).toBe("carol");
    expect(await anyErasureLeft(h.database)).toBe(true);
    // On it, the job erases them, as the one who asked.
    ahead += 1;
    await eraser().sweep();
    expect(await rowOf(id)).toMatchObject({
      login: ERASED_LOGIN,
      name: null,
      erasedAt: clock.now(),
      eraseAt: null,
      eraseById: null,
    });
    // Nothing the board said of it names them now.
    expect(await saidOf(id)).toEqual([
      {
        kind: "person.erasure_asked",
        by: aliceId,
        data: { login: ERASED_LOGIN, personId: id, until },
      },
      { kind: "person.erased", by: aliceId, data: { personId: id } },
    ]);
    expect((await ask(id)).stands).toBe("gone");
  });

  it("is an administrator's to ask for and to call off, of a member who is out, by whoever may erase them", async () => {
    const { id } = await out("dana");
    const token = await tokenOf(bob, "bob's agent");
    for (const as of [bob, bearer(token)]) {
      expect((await send(as, "POST", `${personAt(id)}/erase`, {})).status).toBe(403);
      expect((await callOff(id, as as string)).status).toBe(403);
    }
    const bobId = await idOf(bob);
    expect(await (await send(alice, "POST", `${personAt(bobId)}/erase`, {})).json()).toMatchObject({
      error: { code: "person.still_in" },
    });
    // What is sent says when: nothing is taken for a word that was not said.
    expect((await send(alice, "POST", `${personAt(id)}/erase`)).status).toBe(400);
    expect((await send(alice, "POST", `${personAt(id)}/erase`, { now: false })).status).toBe(400);
    expect((await rowOf(id))?.eraseAt).toBeNull();
    const nobody = "0199c4d8-0000-7000-8000-000000000001";
    expect((await callOff(nobody)).status).toBe(404);
    expect((await callOff("dana")).status).toBe(404);
  });

  it("is called off by any administrator, and by whoever takes the member back in", async () => {
    const { id, cookie } = await out("eli");
    await ask(id);
    const kept = restPersonSchema.parse(await (await callOff(id)).json());
    expect(kept).toMatchObject({ id, login: "eli", status: "deactivated" });
    expect(kept.eraseAt).toBeUndefined();
    expect((await rowOf(id))?.eraseById).toBeNull();
    const calledOff = async (as: string) =>
      (
        await readAs(restEventsSchema, as, `${REST_ROUTES.events}?latest=true&limit=100`)
      ).items.some((event) => event.kind === "person.erasure_called_off");
    expect(await calledOff(alice)).toBe(true);
    expect(await calledOff(bob)).toBe(false);
    // Called off where none waits, it stands as it did and nobody is told again.
    expect((await callOff(id)).status).toBe(200);
    await ask(id);
    expect(
      restPersonSchema.parse(await (await stand(id, "active")).json()).eraseAt,
    ).toBeUndefined();
    ahead += (ERASURE_WAIT_DAYS + 1) * DAY;
    await eraser().sweep();
    // In, as they were: by the sign-in they had.
    expect(await idOf(cookie)).toBe(id);
    expect((await saidOf(id)).map(({ kind }) => kind)).toEqual([
      "person.erasure_asked",
      "person.erasure_called_off",
      "person.erasure_asked",
    ]);
  });

  it("ends where the organization, or the Workspace's directory, has the member back in", async () => {
    const workspaceId = (await rowOf(await idOf(alice)))?.workspaceId ?? "";
    // Each let in by the one and taken out by its reading, as the administrator asks for the rest.
    const those = await db()
      .insert(people)
      .values(
        (["organization", "domain"] as const).map((source) => ({
          workspaceId,
          host: source === "domain" ? "google" : "gh",
          hostAccountId: `of-the-${source}`,
          login: source === "domain" ? "ines@example.com" : "ines",
          name: "Ines",
          lastLoginAt: clock.now(),
          source,
        })),
      )
      .returning({ id: people.id, source: people.source });
    const idFrom = (source: string) => those.find((one) => one.source === source)?.id ?? "";
    const reads = {
      organization: (accountId: string) =>
        syncOrganization(h.database, {
          workspaceId,
          host: "gh",
          members: [{ accountId }],
          now: clock.now(),
        }),
      domain: (accountId: string) =>
        syncWorkspaceDirectory(h.database, {
          workspaceId,
          domain: "example.com",
          activeIds: [accountId],
          now: clock.now(),
        }),
    };
    for (const source of ["organization", "domain"] as const) {
      const id = idFrom(source);
      expect((await reads[source]("somebody-else")).deactivated).toHaveLength(1);
      await ask(id);
      // Read again with them still away, they wait on.
      await reads[source]("somebody-else");
      expect((await rowOf(id))?.eraseAt, source).not.toBeNull();
      expect((await reads[source](`of-the-${source}`)).reactivated).toHaveLength(1);
      expect(await rowOf(id), source).toMatchObject({
        status: "active",
        eraseAt: null,
        eraseById: null,
        eraseAgent: null,
      });
    }
    ahead += (ERASURE_WAIT_DAYS + 1) * DAY;
    await eraser().sweep();
    expect((await rowOf(idFrom("organization")))?.name).toBe("Ines");
    expect((await rowOf(idFrom("domain")))?.name).toBe("Ines");
  });

  it("is called off by an administrator's word that lets the same login in again, which says so", async () => {
    const { id } = await out("gus");
    const listing = async (login: string) => {
      const made = await send(alice, "POST", REST_ROUTES.listings, { host: "gh", login });
      expect(made.status).toBe(201);
      return restListingSchema.parse(await made.json());
    };
    // Of a member who does not wait there is nothing to call off.
    const first = await listing("gus");
    expect(first.erasureCalledOff).toBeUndefined();
    expect((await send(alice, "DELETE", `${REST_ROUTES.listings}/${first.id}`)).status).toBe(204);
    await ask(id);
    // Nor by a login that is somebody else's.
    expect((await listing("gustav")).erasureCalledOff).toBeUndefined();
    // Nor by one that reads the same at another provider: that is somebody else too.
    const elsewhere = await createListing(h.database, {
      workspaceId: (await rowOf(id))?.workspaceId ?? "",
      actor: { id: await idOf(alice) },
      host: "google",
      login: "gus",
      now: clock.now(),
    });
    expect(elsewhere.erasureCalledOff).toBe(false);
    expect((await rowOf(id))?.eraseAt).not.toBeNull();
    expect((await listing("GUS")).erasureCalledOff).toBe(true);
    expect(await rowOf(id)).toMatchObject({
      status: "deactivated",
      eraseAt: null,
      eraseById: null,
      eraseAgent: null,
    });
    expect(await saidOf(id)).toMatchObject([
      { kind: "person.erasure_asked" },
      { kind: "person.erasure_called_off", by: await idOf(alice), data: { login: "gus" } },
    ]);
    ahead += (ERASURE_WAIT_DAYS + 1) * DAY;
    await eraser().sweep();
    // In again by that listing, as who they were.
    expect(await idOf(await h.signIn("gus"))).toBe(id);
    // Asked for after a listing that is there, it is the later word, and waits.
    expect((await stand(id, "deactivated")).status).toBe(200);
    await listing("gus");
    await ask(id);
    expect((await rowOf(id))?.eraseAt).not.toBeNull();
    // The list itself says nothing of it.
    const { listed: waiting } = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    expect(waiting.filter((one) => one.erasureCalledOff !== undefined)).toEqual([]);
    expect(waiting.map(({ login }) => login)).toContain("gus");
    // And it ends as they sign in by that listing: who is in is not to be erased.
    expect(await idOf(await h.signIn("gus"))).toBe(id);
    expect(await rowOf(id)).toMatchObject({ status: "active", eraseAt: null, eraseById: null });
  });

  it("waits a day more where it is found late, as on a board that was restored, however little", async () => {
    const id = await makeAgent(alice, { login: "acme-juno", handle: "juno", name: "Juno" });
    expect((await stand(id, "deactivated")).status).toBe(200);
    for (const late of [3 * DAY, DAY - HOUR, 2 * HOUR]) {
      await ask(id);
      ahead += ERASURE_WAIT_DAYS * DAY + late;
      await eraser().sweep();
      expect(await rowOf(id), `${late / HOUR} hours late`).toMatchObject({
        login: "acme-juno",
        eraseAt: new Date(clock.now().getTime() + DAY),
      });
      expect((await callOff(id)).status).toBe(200);
    }
    // Within the hour a worker that runs may take to come by, it is as any other.
    await ask(id);
    ahead += ERASURE_WAIT_DAYS * DAY + HOUR / 2;
    await eraser().sweep();
    expect((await rowOf(id))?.erasedAt).toEqual(clock.now());
  });

  it("is put off once and no more, on a console that is switched on now and then", async () => {
    const { id } = await out("hana");
    await ask(id);
    ahead += ERASURE_WAIT_DAYS * DAY + 3 * HOUR;
    await eraser().sweep();
    const day = new Date(clock.now().getTime() + DAY);
    expect(await rowOf(id)).toMatchObject({ erasedAt: null, eraseAt: day, erasePutOff: true });
    // Found late again the next day, however late: it begins.
    ahead += DAY + 3 * HOUR;
    await eraser().sweep();
    expect((await rowOf(id))?.erasedAt).toEqual(clock.now());
  });

  it("is put off anew where it is asked for anew, once it was called off or the member was back in", async () => {
    const { id } = await out("ivan");
    const putOff = async () => {
      await ask(id);
      expect(await rowOf(id)).toMatchObject({ erasePutOff: false });
      ahead += ERASURE_WAIT_DAYS * DAY + 3 * HOUR;
      await eraser().sweep();
      expect(await rowOf(id)).toMatchObject({ erasedAt: null, erasePutOff: true });
    };
    await putOff();
    expect((await callOff(id)).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({ eraseAt: null, erasePutOff: false });
    await putOff();
    expect((await stand(id, "active")).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({ eraseAt: null, erasePutOff: false });
    expect((await stand(id, "deactivated")).status).toBe(200);
    await putOff();
  });

  it("is asked of a database that went away once a pass, and not for as long as the pass goes on", async () => {
    const id = await makeAgent(alice, { login: "acme-vera", handle: "vera", name: "Vera" });
    expect((await stand(id, "deactivated")).status).toBe(200);
    await ask(id);
    ahead += ERASURE_WAIT_DAYS * DAY;
    const own = createDatabase({ connectionString: h.testDatabase.connectionString });
    let closed: Promise<void> | undefined;
    const said: unknown[] = [];
    await new Eraser({
      database: own,
      // Theirs is begun, and the database is gone as the pass asks who is next.
      clock: {
        now: () => {
          if (said.includes("a member was erased, as was asked for seven days before")) {
            closed ??= own.close();
          }
          return clock.now();
        },
      },
      logger: pino({ level: "info" }, { write: (line) => said.push(JSON.parse(line).msg) }),
      blobs: () => Promise.resolve(createPgBlobStore(own)),
      passMs: 1_000,
    }).sweep();
    await closed;
    expect(said).toEqual([
      "a member was erased, as was asked for seven days before",
      "an erasure whose day has come could not begin; the next pass begins it",
      "what erasures left was not gone on with",
    ]);
    await eraser().sweep();
    expect((await rowOf(id))?.erasedAt).toEqual(clock.now());
  });

  it("begins at once where that is said, whether it waited or not, and is an agent account's as a person's", async () => {
    const id = await makeAgent(alice, { login: "acme-mira", handle: "mira", name: "Mira" });
    expect((await stand(id, "deactivated")).status).toBe(200);
    expect((await ask(id)).stands).toBe("waiting");
    const at = clock.now().toISOString();
    expect(await ask(id, { now: true })).toMatchObject({ erasedAt: at, person: { erased: true } });
    expect(await rowOf(id)).toMatchObject({
      eraseAt: null,
      eraseById: null,
      erasedAt: clock.now(),
    });
    // Erased, there is nothing to call off, and asked for again it says how it stands.
    expect((await callOff(id)).status).toBe(404);
    expect((await ask(id)).erasedAt).toBe(at);
  });

  it("goes on though whoever asked has left, and is called off while it is about to begin", async () => {
    const asks = await h.signIn("gus");
    const askerId = await idOf(asks);
    const role = await send(alice, "PATCH", personAt(askerId), { role: "admin" });
    expect(role.status).toBe(200);
    // Out since before, with nothing asked of them yet.
    const [dana] = await db()
      .select({ id: people.id })
      .from(people)
      .where(eq(people.login, "dana"));
    const first = dana?.id ?? "";
    const other = (await out("eli")).id;
    await ask(first, {}, asks);
    await ask(other, {}, asks);
    expect((await stand(askerId, "deactivated")).status).toBe(200);
    ahead += ERASURE_WAIT_DAYS * DAY;
    // Found due and called off before it is held: it is asked again under the lock.
    const begun = await beginErasureDue(h.database, {
      now: clock.now(),
      passed: [other],
      begins: () => undefined,
    });
    expect(begun).toMatchObject({ now: true, person: { id: first } });
    expect(await saidOf(first)).toContainEqual({
      kind: "person.erased",
      by: askerId,
      data: { personId: first },
    });
    let work: Promise<unknown> | undefined;
    await db().transaction(async (tx) => {
      // An administrator is calling it off as the job finds it.
      await tx.execute(sql`select id from ${people} where id = ${other}::uuid for update`);
      const begins = new Promise<void>((resolve) => {
        work = beginErasureDue(h.database, {
          now: clock.now(),
          passed: [],
          begins: () => resolve(),
        });
      });
      await begins;
      await tx
        .update(people)
        .set({ eraseAt: null, eraseById: null, eraseAgent: null })
        .where(eq(people.id, other));
    });
    expect(await work).toBe("called_off");
    expect((await rowOf(other))?.login).toBe("eli");
    expect(
      await db()
        .select()
        .from(erasures)
        .where(inArray(erasures.personId, [other])),
    ).toEqual([]);
    expect((await get(alice, REST_ROUTES.people)).status).toBe(200);
  });
});
