import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  REST_ROUTES,
  type RestAgentSession,
  restAgentSchema,
  restAgentSessionSchema,
  restAgentSessionsSchema,
  restClaimSchema,
  restConnectionSchema,
  restErrorSchema,
  restMeSchema,
  restTranscriptBatchSchema,
  restTranscriptEventSchema,
  restTranscriptEventsSchema,
  restTranscriptFileSchema,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { drizzleOf } from "./db/client.js";
import { attachedMonths, putAwayMonths } from "./db/queries/transcript.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { TranscriptArchivist } from "./jobs/transcript-archivist.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";
import { tinyPng } from "./testing/picture-bytes.js";

// How old an event of a transcript is, and who reads it then (ADR-0230): whoever reads the
// account's transcript reads its last week, an administrator its last thirty days, and nobody
// what is older through the console, which answers it as a month put away; and the worker puts
// a month away once every session of it is past thirty days. The console's clock is the test's,
// from a day of its own, and moves: the events are received a month back, a week back and
// today. Each relation between members has its case (docs/agreement/code.md): the manager, the
// manager's manager, an administrator in the line and one out of it, the account itself, and an
// account that administers, reading another's and its own. On a database of its own.

const DAY = 86_400_000;
/** The day the test calls today: far from the machine's, so that its months are the test's own. */
const TODAY = Date.parse("2031-06-15T12:00:00.000Z");
const begunAt = Date.now();
/** How many days from today the console's clock stands. */
let offset = 0;
const clock = { now: () => new Date(TODAY + offset * DAY + (Date.now() - begunAt)) };
const on = (days: number) => {
  offset = days;
};

let testDatabase: TestDatabase;
let h: Harness;
/** The people: Mira reports to Bob, Bob to Eli, Eli to Alice, who administers; Dana administers out of the line. */
const cookies: Record<"alice" | "bob" | "eli" | "dana" | "mira" | "noor", string> = {
  alice: "",
  bob: "",
  eli: "",
  dana: "",
  mira: "",
  noor: "",
};
/** The commands of the two accounts, signed in as themselves: their runners' one credential. */
let miraCommand: string;
let noorCommand: string;
/** Mira's session of April, put away by the worker; of May, past thirty days whole; of May, going on until today. */
let april: string;
let pastMonth: string;
let going: string;
/** Noor's own session, going on as Mira's does. */
let noors: string;
/** The pictures of Mira's session that goes on, received a month back, a week back and today. */
const pictures: string[] = [];

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const send = (headers: Record<string, string>, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...headers, ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const idOf = async (cookie: string) =>
  restMeSchema.parse(await (await h.request(REST_ROUTES.me, { headers: { cookie } })).json()).person
    ?.id ?? "";
const raw = (statement: string) => drizzleOf(testDatabase.database).execute(sql.raw(statement));

/** A whole picture, as a session's pictures are kept without what is beside their image (ADR-0278). */
const PNG = tinyPng();
/** A long text, whose whole is read apart from its event. */
const LONG = "w".repeat(40_000);

const begin = async (command: string) =>
  restAgentSessionSchema.parse(
    await (
      await send(bearer(command), "POST", agentPath("me", "sessions"), {
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        model: "opus",
        effort: null,
        resumed: false,
        machine: { name: "mac-mini", os: "macOS 15.1", user: "agent" },
      })
    ).json(),
  ).id;
const append = async (command: string, session: string, n: number, files: string[] = []) => {
  const answered = await send(
    bearer(command),
    "POST",
    agentPath("me", "sessions", session, "events"),
    {
      events: [
        {
          n,
          kind: "assistant",
          at: "2031-01-01T00:00:00.000Z",
          text: n === 1 ? `Event ${n}.` : LONG,
          ...(files.length === 0 ? {} : { files }),
        },
      ],
    },
  );
  expect(restTranscriptBatchSchema.parse(await answered.json()).last).toBe(n);
};
const upload = async (command: string, session: string, name: string) => {
  const form = new FormData();
  form.set("file", new File([Uint8Array.from(PNG)], name, { type: "image/png" }));
  const answered = await h.request(agentPath("me", "sessions", session, "files"), {
    method: "POST",
    headers: bearer(command),
    body: form,
  });
  expect(answered.status).toBe(201);
  return restTranscriptFileSchema.parse(await answered.json()).id;
};
const end = (command: string, session: string) =>
  send(bearer(command), "POST", agentPath("me", "sessions", session, "end"), { how: "stopped" });

/** A command signed in as whoever the cookie carries: the secret of its session. */
async function commandOf(cookie: string): Promise<string> {
  const begun = await send({}, "POST", REST_ROUTES.connect, { agent: "console", as: "self" });
  const connection = restConnectionSchema.parse(await begun.json());
  await send(fromPages(cookie), "POST", connectPath(connection.code, "approve"));
  const claim = restClaimSchema.parse(
    await (await send({}, "POST", CLAIM_PATH, { secret: connection.secret })).json(),
  );
  if (claim.status !== "signed_in") {
    throw new Error("the command was not signed in");
  }
  return claim.secret;
}

/** What a reader is answered of a session: the session, and the numbers of the events they read of it. */
async function readOf(
  headers: Record<string, string>,
  handle: string,
  session: string,
): Promise<{
  readonly session: RestAgentSession;
  readonly events: number[];
}> {
  const one = await h.request(agentPath(handle, "sessions", session), { headers });
  expect(one.status).toBe(200);
  const events = await h.request(agentPath(handle, "sessions", session, "events"), { headers });
  expect(events.status).toBe(200);
  return {
    session: restAgentSessionSchema.parse(await one.json()),
    events: restTranscriptEventsSchema.parse(await events.json()).items.map((event) => event.n),
  };
}
const textStatus = async (headers: Record<string, string>, session: string, n: number) =>
  (
    await h.request(agentPath("mira", "sessions", session, "events", String(n), "text"), {
      headers,
    })
  ).status;
const pictureStatus = async (headers: Record<string, string>, file: string) =>
  (await h.request(agentPath("mira", "sessions", going, "files", file), { headers })).status;

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice", "dana"],
    listed: ["alice", "bob", "eli", "dana"],
    live: true,
    feed: { heartbeatMs: 300, pollMs: 60_000 },
    clock,
    // Signed in once, a quarter of a year before today, and kept.
    sessionTtlMs: 400 * DAY,
    blobs: createPgBlobStore(testDatabase.database),
  });
  on(-80);
  for (const who of ["alice", "bob", "eli", "dana"] as const) {
    cookies[who] = await h.signIn(who);
  }
  const [aliceId, bobId, eliId] = await Promise.all(
    [cookies.alice, cookies.bob, cookies.eli].map(idOf),
  );
  const admin = fromPages(cookies.alice);
  expect(
    (await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, { managerId: eliId })).status,
  ).toBe(200);
  expect(
    (await send(admin, "PATCH", `${REST_ROUTES.people}/${eliId}`, { managerId: aliceId })).status,
  ).toBe(200);
  const mira = await send(admin, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "acme-mira",
    handle: "mira",
    name: "Mira",
    managerId: bobId,
  });
  expect(mira.status).toBe(201);
  const noor = await send(admin, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "acme-otis",
    handle: "noor",
    name: "Noor",
  });
  const noorId = restAgentSchema.parse(await noor.json()).person.id;
  expect(restAgentSchema.parse(await mira.json()).person.id).not.toBe(noorId);
  // Noor administers: it supervises Mira, as any administrator does, and never itself.
  expect(
    (await send(admin, "PATCH", `${REST_ROUTES.people}/${noorId}`, { role: "admin" })).status,
  ).toBe(200);
  cookies.mira = await h.signIn("acme-mira");
  cookies.noor = await h.signIn("acme-otis");
  miraCommand = await commandOf(cookies.mira);
  noorCommand = await commandOf(cookies.noor);

  // April: a session whose month the worker puts away, a picture and a long text in it.
  on(-75);
  april = await begin(miraCommand);
  await append(miraCommand, april, 1, [await upload(miraCommand, april, "april.png")]);
  await append(miraCommand, april, 2);
  expect((await end(miraCommand, april)).status).toBe(200);
  // May, past thirty days whole.
  on(-40);
  pastMonth = await begin(miraCommand);
  await append(miraCommand, pastMonth, 1);
  await append(miraCommand, pastMonth, 2);
  on(-39);
  expect((await end(miraCommand, pastMonth)).status).toBe(200);
  // May, going on until today: an event a month back, a week back and today, a picture each.
  on(-31);
  going = await begin(miraCommand);
  noors = await begin(noorCommand);
  for (const [n, days] of [
    [1, -31],
    [2, -8],
    [3, 0],
  ] as const) {
    on(days);
    const picture = await upload(miraCommand, going, `${n}.png`);
    pictures.push(picture);
    await append(miraCommand, going, n, [picture]);
    await append(noorCommand, noors, n);
  }
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

describe("who reads an event of a transcript, by its age (ADR-0230)", () => {
  const lastWeek = {
    older: { upTo: 2, kept: "administrators" },
    events: [3],
    text: { 2: 404, 3: 200 },
    picture: [404, 404, 200],
  };
  const lastMonth = {
    older: { upTo: 1, kept: "away" },
    events: [2, 3],
    text: { 1: 404, 2: 200 },
    picture: [404, 200, 200],
  };
  const expectReads = async (
    headers: Record<string, string>,
    reads: typeof lastWeek | typeof lastMonth,
  ) => {
    const read = await readOf(headers, "mira", going);
    expect(read.session).toMatchObject({ events: 3, away: false, older: reads.older });
    expect(read.events).toEqual(reads.events);
    for (const [n, status] of Object.entries(reads.text)) {
      expect(await textStatus(headers, going, Number(n)), `the text of ${n}`).toBe(status);
    }
    const shown = await Promise.all(pictures.map((file) => pictureStatus(headers, file)));
    expect(shown).toEqual(reads.picture);
  };

  it("has the account's manager read its last week alone", async () => {
    await expectReads({ cookie: cookies.bob }, lastWeek);
  });

  it("has whoever is above the manager read its last week alone", async () => {
    await expectReads({ cookie: cookies.eli }, lastWeek);
  });

  it("has an administrator in the line read its last thirty days", async () => {
    await expectReads({ cookie: cookies.alice }, lastMonth);
  });

  it("has an administrator out of the line read its last thirty days", async () => {
    await expectReads({ cookie: cookies.dana }, lastMonth);
  });

  it("has the account read its own last week alone, by its handle and as itself", async () => {
    await expectReads({ cookie: cookies.mira }, lastWeek);
    const own = await h.request(agentPath("me", "sessions", going, "events"), {
      headers: bearer(miraCommand),
    });
    expect(restTranscriptEventsSchema.parse(await own.json()).items.map((one) => one.n)).toEqual([
      3,
    ]);
  });

  it("has an account that administers read another's last thirty days, and its own as far", async () => {
    await expectReads({ cookie: cookies.noor }, lastMonth);
    const own = await readOf({ cookie: cookies.noor }, "noor", noors);
    expect(own.session.older).toEqual({ upTo: 1, kept: "away" });
    expect(own.events).toEqual([2, 3]);
  });

  it("answers a session past thirty days whole as one whose month is put away, to everyone", async () => {
    for (const who of ["alice", "bob"] as const) {
      const read = await readOf({ cookie: cookies[who] }, "mira", pastMonth);
      expect(read.session).toMatchObject({
        events: 2,
        away: true,
        older: { upTo: 2, kept: "away" },
      });
      expect(read.events).toEqual([]);
      expect(await textStatus({ cookie: cookies[who] }, pastMonth, 2)).toBe(404);
    }
    // The list says the same of each session as the session does.
    const listed = restAgentSessionsSchema.parse(
      await (
        await h.request(agentPath("mira", "sessions"), { headers: { cookie: cookies.bob } })
      ).json(),
    );
    expect(listed.items.map((one) => [one.id, one.away, one.older])).toEqual([
      [going, false, { upTo: 2, kept: "administrators" }],
      [pastMonth, true, { upTo: 2, kept: "away" }],
      [april, true, { upTo: 2, kept: "away" }],
    ]);
  });

  it("streams from after what its reader does not read, and seals nothing past thirty days", async () => {
    const stream = await h.request(
      `${agentPath("mira", "sessions", going, "events", "stream")}?after=0`,
      {
        headers: { cookie: cookies.bob, "last-event-id": "1" },
      },
    );
    expect(stream.status).toBe(200);
    const reader = stream.body?.getReader();
    let text = "";
    const decoder = new TextDecoder();
    while (reader !== undefined && !text.includes("id: 3")) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
    await reader?.cancel();
    const sent = [...text.matchAll(/^data: (.*)$/gm)].map(
      (match) => restTranscriptEventSchema.parse(JSON.parse(match[1] ?? "null")).n,
    );
    expect(sent).toEqual([3]);

    // An administrator seals what they read, and finds nothing older.
    const seal = (n: number) =>
      send(
        fromPages(cookies.alice),
        "POST",
        agentPath("mira", "sessions", going, "events", String(n), "seal"),
        {
          reason: "A secret slipped through.",
        },
      );
    const past = await seal(1);
    expect(past.status).toBe(404);
    expect(await errorOf(past)).toBe("transcript.event_not_found");
    expect((await seal(2)).status).toBe(200);

    // The runner's end answers the account what it reads of it.
    const ended = await end(miraCommand, going);
    expect(restAgentSessionSchema.parse(await ended.json()).older).toEqual({
      upTo: 2,
      kept: "administrators",
    });
  });
});

describe("the worker's putting away of a month past (ADR-0230)", () => {
  /** Mira's session of August, begun two months on. */
  let august: string;
  const counted = async (table: string) =>
    Number(
      (await raw(`select count(*)::int as n from transcript.${table}`)).rows[0]?.n ?? Number.NaN,
    );

  it("detaches a month whose every session is past thirty days, not one an open session holds, and deletes nothing", async () => {
    // Noor's session of May, still open, is heard from again; two months on, Mira begins a
    // session of August.
    on(45);
    await append(noorCommand, noors, 4);
    on(60);
    august = await begin(miraCommand);
    await append(miraCommand, august, 1);
    const archivist = new TranscriptArchivist({
      database: testDatabase.database,
      clock,
      logger: pino({ level: "silent" }),
      afterDays: 30,
    });
    await archivist.sweep();
    const attached = await attachedMonths(testDatabase.database);
    expect(attached.has("2031-04")).toBe(false);
    expect(attached.has("2031-05")).toBe(true);
    expect(attached.has("2031-08")).toBe(true);
    // The tables stay in the database, every row of them.
    expect(await counted("events_2031_04")).toBe(2);
    expect(await counted("files_2031_04")).toBe(1);
    expect(await counted("blobs_2031_04")).toBe(2);
    const partitions = await raw(
      `select child.relname from pg_inherits join pg_class child on child.oid = pg_inherits.inhrelid where child.relname like '%_2031_04'`,
    );
    expect(partitions.rows).toEqual([]);
    // The console's reads answer it as put away.
    const read = await readOf({ cookie: cookies.alice }, "mira", april);
    expect(read.session).toMatchObject({ events: 2, away: true });
    expect(read.events).toEqual([]);
    // A second pass changes nothing.
    expect(
      await putAwayMonths(testDatabase.database, {
        before: new Date(clock.now().getTime() - 30 * DAY),
      }),
    ).toEqual([]);
    expect(await attachedMonths(testDatabase.database)).toEqual(attached);
    await archivist.close();
  });

  it("puts away the month of a session left open once it is not heard from for thirty days", async () => {
    const before = () => new Date(clock.now().getTime() - 30 * DAY);
    // Noor's session of May was last heard from on day 45 and is open still: not on day 74.
    on(74);
    expect(await putAwayMonths(testDatabase.database, { before: before() })).toEqual([]);
    on(76);
    expect(await putAwayMonths(testDatabase.database, { before: before() })).toEqual(["2031-05"]);
    expect((await readOf({ cookie: cookies.alice }, "mira", going)).session.away).toBe(true);
    expect(await counted("events_2031_05")).toBe(9);
    // Its runner, come back, is told that the month is put away.
    const late = await send(
      bearer(noorCommand),
      "POST",
      agentPath("me", "sessions", noors, "events"),
      {
        events: [{ n: 5, kind: "assistant", at: "2031-01-01T00:00:00.000Z", text: "Back." }],
      },
    );
    expect(await errorOf(late)).toBe("transcript.away");
  });

  it("puts away the month of a session that ended once that session is past thirty days", async () => {
    const before = () => new Date(clock.now().getTime() - 30 * DAY);
    // Mira's session of August ends now: its month waits thirty days more, and so it waits.
    on(125);
    expect((await end(miraCommand, august)).status).toBe(200);
    expect(await putAwayMonths(testDatabase.database, { before: before() })).toEqual([]);
    on(156);
    expect(await putAwayMonths(testDatabase.database, { before: before() })).toEqual(["2031-08"]);
  });

  it("reads a month brought back by the rules of its age, and puts it away again", async () => {
    await raw(
      "alter table transcript.events attach partition transcript.events_2031_04 for values in ('2031-04')",
    );
    const read = await readOf({ cookie: cookies.alice }, "mira", april);
    expect(read.session).toMatchObject({ away: true, older: { upTo: 2, kept: "away" } });
    expect(read.events).toEqual([]);
    expect(
      await putAwayMonths(testDatabase.database, {
        before: new Date(clock.now().getTime() - 30 * DAY),
      }),
    ).toEqual(["2031-04"]);
  });
});
