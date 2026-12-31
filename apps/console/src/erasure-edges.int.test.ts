import {
  agentPath,
  ERASED_AGENT,
  ERASED_LOGIN,
  projectPath,
  REST_ROUTES,
  restAgentSessionInputSchema,
  restAgentSessionSchema,
  restCommentSchema,
  restDecisionSchema,
  restErasedSchema,
  restEventsSchema,
  restRunnerHeartbeatInputSchema,
  restTaskSchema,
  restTranscriptFileSchema,
} from "@skillcdn/console/api";
import { and, asc, eq, getTableName, gt, sql } from "drizzle-orm";
import pino from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { createSecrets } from "./auth/secrets.js";
import { drizzleOf } from "./db/client.js";
import { sayListens } from "./db/queries/agent-listens.js";
import { keepReport } from "./db/queries/agent-reports.js";
import { recordHeartbeat, sendSignal } from "./db/queries/agent-runners.js";
import { setSecret } from "./db/queries/agent-secrets.js";
import {
  AGENT_LABELS,
  ERASURE_SETTLES_MS,
  goOnWithErasure,
  nextErasure,
} from "./db/queries/erasure.js";
import { putMessengerAccount } from "./db/queries/messenger-accounts.js";
import { findPerson, lockedPerson, type PersonRecord } from "./db/queries/people.js";
import { recordPluginCommand } from "./db/queries/plugins.js";
import {
  addTranscriptFile,
  appendEvents,
  beginSession,
  endSession,
  putAwayMonths,
} from "./db/queries/transcript.js";
import {
  agentReports,
  agentRunners,
  agentSignals,
  agentWriters,
  comments,
  erasures,
  events,
  listings,
  people,
  tasks,
  transcriptSessions,
  workspaces,
} from "./db/schema.js";
import { MemberOutError } from "./errors.js";
import { Eraser } from "./jobs/eraser.js";
import type { BlobStore } from "./ports/blob-store.js";
import { apiOf, bearer, boardOf, errorOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { heldRequest } from "./testing/held-request.js";
import { tinyPng } from "./testing/picture-bytes.js";

// What an erasure meets at its edges (ADR-0352), each as it was found: two members under one
// login, lines of the feed from before a line said whom it is about, what the console itself
// wrote of a member to other accounts, a store that refuses, a month that is not there, a
// request under way while its member is erased. `erasure.int.test.ts` is the search of the whole
// database; here each rule has a case of its own. On a database of its own.

const DAY = 86_400_000;
const TODAY = Date.parse("2032-05-10T12:00:00.000Z");
const begunAt = Date.now();
let offset = 0;
const clock = { now: () => new Date(TODAY + offset * DAY + (Date.now() - begunAt)) };
const on = (days: number) => {
  offset = days;
};

/** Logins spelled as nothing else here is, so that a search for one finds the member alone. */
const ORRIN = "orrin-vq";
const IVY = "ivy-vq";
const IVY_TOO = "ivy-vq-2";

/** The store of this board: the database's own, which refuses to remove while told to, everything or the bytes named, or never answers. */
let refusing: boolean | ReadonlySet<string> | "in silence" = false;
let store: BlobStore;
const h = boardOf(process.env.TEST_DATABASE_URL, (testDatabase) => {
  const rows = createPgBlobStore(testDatabase.database);
  store = {
    put: (bytes, now, shelf) => rows.put(bytes, now, shelf),
    get: (sha256, shelf) => rows.get(sha256, shelf),
    remove: (sha256, shelf) => {
      if (refusing === "in silence") {
        return new Promise(() => {});
      }
      return refusing === true || (refusing !== false && refusing.has(sha256))
        ? Promise.reject(new Error("the store refuses"))
        : rows.remove(sha256, shelf);
    },
    letGo: (sha256, before) =>
      refusing === false
        ? rows.letGo(sha256, before)
        : Promise.reject(new Error("the store refuses")),
  };
  return {
    clock,
    // As a deployment has it for the case that waits for a store in vain, and past every other's.
    erasingMs: () => (refusing === "in silence" ? undefined : 60_000),
    providers: [
      createFixtureProvider("gh", {
        changed: {
          carol: { login: ORRIN },
          eli: { login: IVY },
          gus: { login: IVY_TOO },
        },
      }),
    ],
    admins: ["alice"],
    listed: [
      "alice",
      "bob",
      "dana",
      ORRIN,
      IVY,
      IVY_TOO,
      "acme-mira",
      "acme-juno",
      "acme-otis",
      "acme-wren",
      "acme-pax",
      "acme-nell",
      "acme-ivo",
      "acme-tess",
    ],
    blobs: store,
    sessionTtlMs: 400 * DAY,
  };
});
const { get, send, readAs, sendAs, idOf, commandOf, tokenOf, makeAgent } = apiOf(h);

const IN = projectPath("web");
const LONG = 120_000;
const db = () => drizzleOf(h.database);
const erasePath = (id: string) => `${REST_ROUTES.people}/${id}/erase`;
const erase = (id: string) => sendAs(restErasedSchema, alice, "POST", erasePath(id), { now: true });
const change = (id: string, body: unknown) =>
  send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, body);
const letGo = async (id: string) => {
  expect((await change(id, { status: "deactivated" })).status, "let go").toBe(200);
};
/** The lines of the feed whose data says the word, whatever its case. */
const linesSaying = async (word: string) =>
  db()
    .select({ id: events.id, kind: events.kind, data: events.data })
    .from(events)
    .where(sql`position(lower(${word}) in lower(${events.data}::text)) > 0`)
    .orderBy(asc(events.id));
const linesOf = async (kind: string) =>
  db()
    .select({ id: events.id, data: events.data, agent: events.agent })
    .from(events)
    .where(eq(events.kind, kind))
    .orderBy(asc(events.id));
const sessionsOf = async (id: string) =>
  db()
    .select({ id: transcriptSessions.id, month: transcriptSessions.month })
    .from(transcriptSessions)
    .where(eq(transcriptSessions.personId, id))
    .orderBy(asc(transcriptSessions.startedAt));
const counted = async (table: string, id: string) =>
  Number(
    (
      await db().execute<{ rows: number }>(
        sql`select count(*)::int as rows from ${sql.raw(`transcript."${table}"`)} where person_id = ${id}::uuid`,
      )
    ).rows[0]?.rows ?? 0,
  );
const signalsTo = async (id: string) =>
  db()
    .select({
      key: agentSignals.key,
      text: agentSignals.text,
      byId: agentSignals.byId,
      source: agentSignals.source,
    })
    .from(agentSignals)
    .where(eq(agentSignals.personId, id))
    .orderBy(asc(agentSignals.number));

const BEAT = {
  state: "running",
  reason: "started",
  delivered: 0,
  session: null,
  machine: { name: "edge-box", os: "Ubuntu 24.04", user: "edge-user" },
  runner: "0.9.0",
  product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
  offers: { models: ["opus"], efforts: ["low"], steer: true, images: true, resume: true },
  running: { model: null, effort: null },
  sources: [],
  usage: [],
  signIn: null,
};
const beatOf = (more: Record<string, unknown> = {}) => ({
  ...BEAT,
  reasonAt: clock.now().toISOString(),
  ...more,
});
const SESSION = {
  product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
  model: "opus",
  effort: null,
  resumed: false,
  machine: BEAT.machine,
};
const OWN = agentPath("me", "sessions");
/** A text too long to be kept in its event's row: its bytes go to the store. */
const long = (word: string) => `${word} ${"x".repeat(40_000)}`;

/** A session of the month the clock stands in, ended: one event for each text, and a picture where asked. */
async function sessionOf(secret: string, texts: readonly string[], picture = false) {
  const session = await sendAs(restAgentSessionSchema, bearer(secret), "POST", OWN, SESSION);
  const at = clock.now().toISOString();
  const path = agentPath("me", "sessions", session.id, "events");
  let n = 0;
  for (const text of texts) {
    n += 1;
    const sent = await send(bearer(secret), "POST", path, {
      events: [{ n, kind: "assistant", at, text }],
    });
    expect(sent.status).toBe(200);
  }
  if (picture) {
    const form = new FormData();
    form.set("file", new File([Uint8Array.from(tinyPng())], "screen.png", { type: "image/png" }));
    const kept = await h.request(agentPath("me", "sessions", session.id, "files"), {
      method: "POST",
      headers: bearer(secret),
      body: form,
    });
    const file = restTranscriptFileSchema.parse(await kept.json());
    const shown = { n: n + 1, kind: "tool_result", at, text: "", files: [file.id] };
    expect((await send(bearer(secret), "POST", path, { events: [shown] })).status).toBe(200);
  }
  const ended = await send(bearer(secret), "POST", agentPath("me", "sessions", session.id, "end"), {
    how: "stopped",
  });
  expect(ended.status).toBe(200);
  return session.id;
}

/** An agent account made, signed in once, with the secret of its own command. */
async function account(login: string, handle: string, managerId?: string) {
  const id = await makeAgent(alice, {
    login,
    handle,
    name: handle,
    ...(managerId === undefined ? {} : { managerId }),
  });
  const cookie = await h.signIn(login);
  return { id, cookie, command: await commandOf(cookie) };
}

let alice: string;
let aliceId: string;
let workspaceId: string;
let eraser: Eraser;

beforeAll(async () => {
  alice = await h.signIn("alice");
  aliceId = await idOf(alice);
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
  workspaceId = workspace?.id ?? "";
  eraser = new Eraser({
    database: h.database,
    clock,
    logger: pino({ level: "silent" }),
    blobs: () => Promise.resolve(store),
  });
});

describe("the feed's lines, by whom they are about", () => {
  it(
    "leaves the lines of another member who carries the same login",
    async () => {
      const bob = await h.signIn("bob");
      const bobId = await idOf(bob);
      const danaId = await idOf(await h.signIn("dana"));
      // Lines about Bob: two that say whom they are about, and two made as lines of before were.
      expect((await change(bobId, { role: "admin" })).status).toBe(200);
      expect((await change(bobId, { role: "member" })).status).toBe(200);
      await db().execute(
        sql`update ${events} set data = data - 'personId' where kind = 'person.role_changed' and data ->> 'personId' = ${bobId}`,
      );
      expect((await change(bobId, { title: "Keeper" })).status).toBe(200);
      // The provider gave Bob's login to Dana's account, and the console has not seen Bob since.
      await db().update(people).set({ login: "Bob" }).where(eq(people.id, danaId));
      expect((await change(danaId, { title: "Guest" })).status).toBe(200);
      expect((await change(danaId, { managerId: bobId })).status).toBe(200);
      expect((await change(aliceId, { managerId: danaId })).status).toBe(200);
      // And her place in a project, given and taken back: a line each, which says whose it is.
      const place = `${REST_ROUTES.projects}/web/members/${danaId}`;
      expect((await send(alice, "PATCH", place, { role: "owner" })).status).toBe(200);
      expect((await send(alice, "PATCH", place, { role: "member" })).status).toBe(200);
      const spelled = async () =>
        (
          await db()
            .select({ kind: events.kind })
            .from(events)
            .where(sql`${events.data} ->> 'login' = 'Bob'`)
            .orderBy(asc(events.id))
        ).map((line) => line.kind);
      expect(await spelled()).toEqual(
        expect.arrayContaining(["project.member_changed", "project.member_changed"]),
      );
      const about = async (id: string) =>
        (await linesSaying("bob")).filter((line) => line.data.personId === id);
      const danas = (await about(danaId)).map((line) => line.id);
      expect(danas.length).toBeGreaterThanOrEqual(2);

      await letGo(danaId);
      const erased = await erase(danaId);
      // Bob's lines of before say `bob` and no id: nothing says whose they are, so they are
      // left, and the answer says so, at every asking.
      expect(erased.namesLeft).toBe(true);
      expect((await erase(danaId)).namesLeft).toBe(true);
      const roles = (await linesOf("person.role_changed")).slice(-2);
      expect(roles.map((line) => line.data.login)).toEqual(["bob", "bob"]);
      // Bob's own line is his by id, whatever Dana was called.
      const bobs = await about(bobId);
      expect(bobs.map((line) => [line.kind, line.data.login])).toEqual([["person.updated", "bob"]]);
      // Alice reported to Dana: that name went, by Dana's id, and hers stayed.
      const [reports] = (await linesOf("person.manager_changed")).filter(
        (line) => line.data.personId === aliceId,
      );
      expect(reports?.data).toMatchObject({ login: "Alice", manager: ERASED_LOGIN });
      // Dana's lines name nobody, and the one that said Bob as a manager still says him.
      const left = await db()
        .select({ id: events.id, kind: events.kind, data: events.data })
        .from(events)
        .where(sql`${events.data} ->> 'personId' = ${danaId} and ${events.data} ? 'login'`);
      expect(left.map((line) => line.data.login)).toEqual(left.map(() => ERASED_LOGIN));
      expect(left.find((line) => line.kind === "person.manager_changed")?.data.manager).toBe("bob");
      expect(left.map((line) => line.id).sort()).toEqual(expect.arrayContaining(danas));
      // No line says the login as her account spelled it: every line about her said whose it was.
      expect(await spelled()).toEqual([]);
      // And Bob is still Bob.
      const [still] = await db()
        .select({ login: people.login })
        .from(people)
        .where(eq(people.id, bobId));
      expect(still?.login).toBe("bob");

      // Changing a member who was erased finds nobody, whatever is changed.
      for (const patch of [
        { status: "active" },
        { role: "admin" },
        { title: "Back" },
        { email: "back@acme.test" },
        { managerId: aliceId },
      ]) {
        const refused = await change(danaId, patch);
        expect(refused.status, JSON.stringify(patch)).toBe(404);
        expect(await errorOf(refused)).toBe("person.not_found");
      }
    },
    LONG,
  );

  it(
    "rewrites the lines of before by the login, whatever its case, where nobody else carries it",
    async () => {
      const orrin = await h.signIn("carol");
      const orrinId = await idOf(orrin);
      const ivyTooId = await idOf(await h.signIn("gus"));
      // What they did through an agent of theirs, whose name they typed.
      const token = await tokenOf(orrin, "claude on orrin-macbook-7731");
      const task = await sendAs(
        restTaskSchema,
        bearer(token),
        "POST",
        `${IN}/tasks`,
        { title: "Draft the notes" },
        201,
      );
      await sendAs(
        restCommentSchema,
        bearer(token),
        "POST",
        `${IN}/tasks/${task.number}/comments`,
        { body: "A first draft is in." },
        201,
      );
      // What the feed says of them.
      expect((await change(orrinId, { role: "admin" })).status).toBe(200);
      expect((await change(orrinId, { role: "member" })).status).toBe(200);
      expect((await change(ivyTooId, { managerId: orrinId })).status).toBe(200);
      const decision = await sendAs(
        restDecisionSchema,
        alice,
        "POST",
        `${IN}/decisions`,
        { question: "Ship on Friday?", options: [{ label: "Yes" }, { label: "No" }] },
        201,
      );
      expect(
        (
          await send(alice, "PUT", `${IN}/decisions/${decision.id}/deciders`, {
            deciderIds: [orrinId, aliceId],
          })
        ).status,
      ).toBe(200);
      await putMessengerAccount(h.database, {
        workspaceId,
        plugin: "messenger",
        messenger: "slack",
        team: "T7731",
        account: "UORRIN7731",
        personId: orrinId,
        actor: undefined,
        loaded: ["messenger"],
        most: 100,
        now: clock.now(),
      });
      await recordPluginCommand(h.database, {
        workspaceId,
        key: "hr",
        projectId: undefined,
        actor: { id: aliceId },
        command: "terminate",
        outcome: "ok",
        durationMs: 3,
        args: {
          person: "ORRIN-VQ",
          at: `@${ORRIN}`,
          many: [ORRIN, "bob"],
          note: `Tell @${ORRIN} by Friday, and not ${ORRIN}-2.`,
          of: { who: [{ login: ORRIN, days: 3 }] },
        },
        now: clock.now(),
      });
      // Made as lines of before were: no id, and the login as another line spelled it.
      await db().execute(sql`
        update ${events} set data = jsonb_set(data - 'personId', '{login}', '"Orrin-VQ"')
        where kind = 'person.role_changed' and data ->> 'personId' = ${orrinId}`);
      await db().execute(sql`
        update ${events} set data = jsonb_set(data - 'managerId', '{manager}', '"ORRIN-vq"')
        where kind = 'person.manager_changed' and data ->> 'managerId' = ${orrinId}`);
      await db().execute(sql`
        update ${events} set data = jsonb_set(data - 'deciderIds', '{deciders,0}', '"Orrin-Vq"')
        where kind = 'decision.addressed'`);
      expect((await linesSaying(ORRIN)).length).toBeGreaterThanOrEqual(6);
      expect((await linesSaying("UORRIN7731")).length).toBe(1);

      await letGo(orrinId);
      // An administrator lists the login again, so that they may come back: that is the
      // administrator's word, said after they left, and the erasure leaves it.
      const listed = await send(alice, "POST", REST_ROUTES.listings, { host: "gh", login: ORRIN });
      expect(listed.status).toBeLessThan(300);
      const erased = await erase(orrinId);
      expect(erased).toMatchObject({ stands: "gone", monthsAway: [], namesLeft: false });

      // Nothing of the feed says the login but the line of the listing made since, and what is
      // another login that begins as theirs does.
      expect((await linesSaying(ORRIN)).map((line) => [line.kind, line.data.login])).toEqual([
        ["plugin.command", undefined],
        ["person.listed", ORRIN],
      ]);
      // The account at a messenger, which names them there, is out of the line that said it.
      expect(await linesSaying("UORRIN7731")).toEqual([]);
      const [said] = (await linesOf("person.updated")).filter(
        (line) => line.data.personId === orrinId && line.data.messenger === "slack",
      );
      expect(said?.data).toMatchObject({ login: ERASED_LOGIN, messenger: "slack" });
      expect(said?.data.account).toBeUndefined();
      expect(
        (await linesOf("person.role_changed")).slice(-2).map((line) => line.data.login),
      ).toEqual([ERASED_LOGIN, ERASED_LOGIN]);
      const [reports] = (await linesOf("person.manager_changed")).filter(
        (line) => line.data.personId === ivyTooId,
      );
      expect(reports?.data).toMatchObject({ login: IVY_TOO, manager: ERASED_LOGIN });
      const [addressed] = await linesOf("decision.addressed");
      expect(addressed?.data.deciders).toEqual([ERASED_LOGIN, "Alice"]);
      // Their login in what a plugin's command was asked with, wherever in it, and nothing else.
      const [ran] = await linesOf("plugin.command");
      expect(ran?.data.args).toEqual({
        person: ERASED_LOGIN,
        at: ERASED_LOGIN,
        many: [ERASED_LOGIN, "bob"],
        note: `Tell ${ERASED_LOGIN} by Friday, and not ${ORRIN}-2.`,
        of: { who: [{ login: ERASED_LOGIN, days: 3 }] },
      });

      // The name of the agent they acted through went with them; that one was is still said.
      const [made] = await db()
        .select({ agent: tasks.agent })
        .from(tasks)
        .where(eq(tasks.id, task.id));
      expect(made?.agent).toBe(ERASED_AGENT);
      const wrote = await db()
        .select({ agent: comments.agent })
        .from(comments)
        .where(eq(comments.authorId, orrinId));
      expect(wrote.map((one) => one.agent)).toEqual([ERASED_AGENT]);
      const acts = await db()
        .select({ agent: events.agent })
        .from(events)
        .where(eq(events.actorId, orrinId));
      expect(acts.length).toBeGreaterThanOrEqual(2);
      expect(acts.filter((one) => one.agent !== null).map((one) => one.agent)).toEqual(
        acts.filter((one) => one.agent !== null).map(() => ERASED_AGENT),
      );
      const feed = await readAs(restEventsSchema, alice, `${IN}/events?latest=true&limit=50`);
      const created = feed.items.find(
        (item) => item.kind === "task.created" && item.taskId === task.id,
      );
      expect(created).toMatchObject({ agent: ERASED_AGENT });

      // The listing made after they left is there still.
      const waits = await db()
        .select({ login: listings.login })
        .from(listings)
        .where(sql`lower(${listings.login}) = ${ORRIN}`);
      expect(waits).toEqual([{ login: ORRIN }]);
    },
    LONG,
  );

  it("knows every column that keeps the name of an agent", async () => {
    // A column added later that keeps one is named here until the erasure knows it: add it to
    // `AGENT_LABELS`, or say below why what it holds goes or is nobody's name.
    const found = await db().execute<{ key: string }>(sql`
      select c.table_name || '.' || c.column_name as key
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
        and (c.column_name = 'agent' or c.column_name like '%\\_agent')
        and c.column_name <> 'user_agent'
      order by 1`);
    const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    const listed = new Set(
      AGENT_LABELS.map(([table, , agent]) => `${getTableName(table)}.${snake(agent.name)}`),
    );
    // Rewritten with the feed's lines.
    listed.add("events.agent");
    // The row goes with the member it is kept for, and with whoever approved it.
    for (const gone of [
      "agent_wakes.agent",
      "agent_listens.agent",
      "agent_writers.agent",
      "connect_requests.agent",
    ]) {
      listed.add(gone);
    }
    expect(found.rows.map((row) => row.key).filter((key) => !listed.has(key))).toEqual([]);
  });
});

describe("what the console wrote of a member to other accounts", () => {
  it(
    "names nobody once they are erased, and leaves every other word as it was",
    async () => {
      const mira = await account("acme-mira", "mira");
      const ivy = await h.signIn("eli");
      const ivyId = await idOf(ivy);
      const ivyToo = await h.signIn("gus");
      // A secret offered, by them and by another whose login begins as theirs does.
      for (const [by, name] of [
        [ivy, "mail.password"],
        [ivyToo, "git.token"],
      ] as const) {
        const offered = await send(by, "POST", agentPath("mira", "secret-offers"), {
          name,
          value: "a value nobody reads",
          note: "for the mail",
        });
        expect(offered.status).toBe(201);
      }
      // A secret put in the account's store by them, as a supervisor of it.
      expect((await change(ivyId, { role: "admin" })).status).toBe(200);
      const seeded = await send(ivy, "PUT", agentPath("mira", "secrets", "api.key"), {
        value: "another value",
      });
      expect(seeded.status).toBe(200);
      expect((await change(ivyId, { role: "member" })).status).toBe(200);
      // And words a member wrote, which name them too.
      const told = await send(alice, "POST", agentPath("mira", "signals"), {
        kind: "tell",
        text: `Ask @${IVY} about the mail.`,
      });
      expect(told.status).toBeLessThan(300);
      const before = await signalsTo(mira.id);
      const consoles = before.filter((signal) => signal.source !== "person");
      expect(
        consoles.filter((signal) => signal.text.includes(`@${IVY}, no supervisor`)).length,
      ).toBe(1);
      expect(
        consoles.filter((signal) => signal.text.includes(`@${IVY}, a supervisor`)).length,
      ).toBe(1);
      expect(
        consoles.filter((signal) => signal.text.includes(`@${IVY_TOO}, no supervisor`)).length,
      ).toBe(1);
      // And how the account takes them as a writer at a messenger, by the id it gives them: its
      // word of them, and one of a writer whose id begins as theirs does.
      await putMessengerAccount(h.database, {
        workspaceId,
        plugin: "messenger",
        messenger: "slack",
        team: "T7731",
        account: "UIVY7731",
        personId: ivyId,
        actor: undefined,
        loaded: ["messenger"],
        most: 100,
        now: clock.now(),
      });
      const wordsOf = async () =>
        (
          await db()
            .select({ writer: agentWriters.writer })
            .from(agentWriters)
            .where(eq(agentWriters.personId, mira.id))
            .orderBy(asc(agentWriters.writer))
        ).map((row) => row.writer);
      await db()
        .insert(agentWriters)
        .values(
          ["UIVY7731", "UIVY77312"].map((writer) => ({
            personId: mira.id,
            source: "slack",
            writer,
            how: "off",
            setAt: clock.now(),
          })),
        );
      expect(await wordsOf()).toEqual(["UIVY7731", "UIVY77312"]);
      // Its runner has the words as it last read them, by a count the console raises.
      expect(
        (await send(bearer(mira.command), "PUT", agentPath("me", "runner"), beatOf())).status,
      ).toBe(200);
      const readingOf = async () =>
        (
          await db()
            .select({ listens: agentRunners.listens })
            .from(agentRunners)
            .where(eq(agentRunners.personId, mira.id))
        )[0]?.listens;
      const reading = (await readingOf()) ?? Number.NaN;

      await letGo(ivyId);
      await erase(ivyId);
      // The id went with the row that said whose it was, out of the account's word too, and
      // the account's runner is to read its words again.
      expect(await wordsOf()).toEqual(["UIVY77312"]);
      expect(await readingOf()).toBe(reading + 1);
      // Erased already, nothing more is raised.
      await erase(ivyId);
      expect(await readingOf()).toBe(reading + 1);
      const after = await signalsTo(mira.id);
      const own = after.filter((signal) => signal.source !== "person");
      expect(own.filter((signal) => /@ivy-vq(?!-2)/.test(signal.text))).toEqual([]);
      expect(
        own.filter((signal) =>
          signal.text.includes(`${ERASED_LOGIN}, no supervisor of yours, offers you a secret`),
        ).length,
      ).toBe(1);
      expect(
        own.filter((signal) => signal.text.includes(`${ERASED_LOGIN}, a supervisor of yours,`))
          .length,
      ).toBe(1);
      // The other member's login, which begins as theirs did, is whole.
      expect(
        own.filter((signal) =>
          signal.text.includes(`@${IVY_TOO}, no supervisor of yours, offers you a secret`),
        ).length,
      ).toBe(1);
      // What a member wrote is theirs, and says what it said.
      expect(after.find((signal) => signal.source === "person")?.text).toBe(
        `Ask @${IVY} about the mail.`,
      );
    },
    LONG,
  );

  it(
    "says no handle of an account that reported to the reader",
    async () => {
      const otis = await account("acme-otis", "otis");
      const juno = await account("acme-juno", "juno", otis.id);
      const wakes = wakesOf(h, clock);
      await wakes.sweep();
      for (const beat of [beatOf(), beatOf({ state: "failed", reason: "crashed" })]) {
        const sent = await send(bearer(juno.command), "PUT", agentPath("me", "runner"), beat);
        expect(sent.status).toBe(200);
      }
      await wakes.sweep();
      const before = (await signalsTo(otis.id)).filter((signal) => signal.key === "agent:juno");
      expect(before.length).toBe(1);
      expect(before[0]?.text).toContain("@juno");
      expect(before[0]?.text).toContain("console agent juno");
      // What a plugin was asked of it, by its handle.
      await recordPluginCommand(h.database, {
        workspaceId,
        key: "hr",
        projectId: undefined,
        actor: { id: aliceId },
        command: "pause",
        outcome: "ok",
        durationMs: 2,
        args: { account: "@JUNO", also: "juno", other: "junot" },
        now: clock.now(),
      });

      await letGo(juno.id);
      await erase(juno.id);
      const after = await signalsTo(otis.id);
      expect(after.filter((signal) => /juno/i.test(`${signal.key} ${signal.text}`))).toEqual([]);
      const about = after.filter((signal) => signal.key === `agent:${ERASED_LOGIN}`);
      expect(about.length).toBe(1);
      expect(about[0]?.text).toContain(`The agent account ${ERASED_LOGIN}, which reports to you,`);
      const ran = (await linesOf("plugin.command")).at(-1);
      expect(ran?.data.args).toEqual({ account: ERASED_LOGIN, also: ERASED_LOGIN, other: "junot" });
      // Its own lines said its handle, and say none.
      expect((await linesSaying("juno")).filter((line) => line.kind !== "plugin.command")).toEqual(
        [],
      );
    },
    LONG,
  );
});

describe("the records of an erased agent account", () => {
  it(
    "are told as still being removed when the store refuses, with the months that were not there, at every asking",
    async () => {
      const [mira] = await db()
        .select({ id: people.id })
        .from(people)
        .where(eq(people.handle, "mira"));
      const miraId = mira?.id ?? "";
      const command = await commandOf(await h.signIn("acme-mira"));
      // May, June and August: a session in each, with a long text of its own.
      await sessionOf(command, [long("may")], true);
      on(31);
      await sessionOf(command, [long("june")]);
      on(92);
      await sessionOf(command, [long("august")]);
      expect(
        await putAwayMonths(h.database, { before: new Date(clock.now().getTime() - 30 * DAY) }),
      ).toEqual(["2032-05", "2032-06"]);
      // May's tables are moved out of the database, as whoever keeps it may.
      for (const table of ["events", "files", "blobs"]) {
        await db().execute(sql.raw(`alter table transcript.${table}_2032_05 set schema public`));
        await db().execute(
          sql.raw(`alter table public.${table}_2032_05 rename to moved_${table}_2032_05`),
        );
      }
      await letGo(miraId);

      refusing = true;
      try {
        const first = await erase(miraId);
        // Erased, and no failure of the request: May's session is gone with its month said,
        // and June's and August's are as they were, rows and bytes alike.
        expect(first.person).toMatchObject({ id: miraId, erased: true, login: ERASED_LOGIN });
        expect(first).toMatchObject({ stands: "going", sessionsLeft: 2, monthsAway: ["2032-05"] });
        expect((await sessionsOf(miraId)).map((session) => session.month)).toEqual([
          "2032-06",
          "2032-08",
        ]);
        expect(await counted("events_2032_06", miraId)).toBe(1);
        const [bytes] = (
          await db().execute<{ rows: number }>(
            sql`select count(*)::int as rows from transcript."blobs_2032_06"`,
          )
        ).rows;
        expect(bytes?.rows).toBe(1);
        // Asked again while the store still refuses: the same answer, May still said.
        const second = await erase(miraId);
        expect(second).toMatchObject({ stands: "going", sessionsLeft: 2, monthsAway: ["2032-05"] });
        expect(second.erasedAt).toBe(first.erasedAt);
      } finally {
        refusing = false;
      }
      // The store answers again: asking again goes on from where it stopped.
      const third = await erase(miraId);
      expect(third).toMatchObject({ stands: "gone", sessionsLeft: 0, monthsAway: ["2032-05"] });
      expect(await sessionsOf(miraId)).toEqual([]);
      expect(await counted("events_2032_06", miraId)).toBe(0);
      expect(await counted("events", miraId)).toBe(0);
      expect((await erase(miraId)).monthsAway).toEqual(["2032-05"]);
      expect(
        (await linesOf("person.erased")).filter((line) => line.data.personId === miraId),
      ).toHaveLength(1);
    },
    LONG,
  );

  it(
    "are removed by the worker, with nobody asking again",
    async () => {
      const pax = await account("acme-pax", "pax");
      const first = await sessionOf(pax.command, [long("pax one")]);
      await sessionOf(pax.command, [long("pax two")]);
      const [said] = (
        await db().execute<{ sha256: string }>(
          sql`select text_sha256 as sha256 from transcript.events where session_id = ${first}::uuid and text_sha256 is not null`,
        )
      ).rows;
      expect(said?.sha256).toMatch(/^[0-9a-f]{64}$/);
      await letGo(pax.id);
      // The store refuses the bytes of the first session alone.
      refusing = new Set([said?.sha256 ?? ""]);
      try {
        // That session is passed over and the other goes: one does not hold back the rest.
        expect(await erase(pax.id)).toMatchObject({ stands: "going", sessionsLeft: 1 });
        expect((await sessionsOf(pax.id)).map((session) => session.id)).toEqual([first]);
        // A pass while the store refuses leaves it, and fails nothing else.
        await eraser.sweep();
        expect((await sessionsOf(pax.id)).map((session) => session.id)).toEqual([first]);
        expect(await counted("events", pax.id)).toBe(1);
        // Others were erased before it within the hour and only settle: a pass takes up this
        // one, whose records wait, and none of theirs.
        const now = clock.now();
        expect(await nextErasure(h.database, { now, passed: [] })).toBe(pax.id);
        expect(await nextErasure(h.database, { now, passed: [pax.id] })).toBeUndefined();
      } finally {
        refusing = false;
      }
      await eraser.sweep();
      expect(await sessionsOf(pax.id)).toEqual([]);
      expect(await counted("events", pax.id)).toBe(0);
      expect((await erase(pax.id)).stands).toBe("gone");
    },
    LONG,
  );

  it(
    "hold the request for its few seconds and no longer, where the store does not answer",
    async () => {
      const nell = await account("acme-nell", "nell");
      await sessionOf(nell.command, [long("nell")]);
      await letGo(nell.id);
      refusing = "in silence";
      const asked = performance.now();
      try {
        expect(await erase(nell.id)).toMatchObject({ stands: "going", sessionsLeft: 1 });
      } finally {
        refusing = false;
      }
      // About three seconds, as it is documented, and what the machine adds under load.
      const waited = performance.now() - asked;
      expect(waited).toBeGreaterThan(2_500);
      expect(waited).toBeLessThan(30_000);
      expect(await erase(nell.id)).toMatchObject({ stands: "gone", sessionsLeft: 0 });
    },
    LONG,
  );

  it(
    "waits for a write of the session that is under way, and takes what it wrote",
    async () => {
      const ivo = await account("acme-ivo", "ivo");
      const sessionId = await sessionOf(ivo.command, [long("ivo")]);
      await letGo(ivo.id);
      refusing = true;
      try {
        expect((await erase(ivo.id)).stands).toBe("going");
      } finally {
        refusing = false;
      }
      let finishing: Promise<string> = Promise.resolve("not begun");
      await db().transaction(async (tx) => {
        // An append under way: the session's row held, and an event written under it.
        await tx.execute(
          sql`select id from ${transcriptSessions} where id = ${sessionId}::uuid for update`,
        );
        await tx.execute(sql`
          insert into transcript.events (month, session_id, n, person_id, kind, at, received_at, text, data, files)
          select month, session_id, n + 100, person_id, kind, at, received_at, 'said meanwhile', data, files
          from transcript.events where session_id = ${sessionId}::uuid order by n limit 1`);
        finishing = goOnWithErasure(h.database, {
          personId: ivo.id,
          now: clock.now(),
          blobs: () => Promise.resolve(store),
          signal: AbortSignal.timeout(60_000),
        }).then(({ refusal }) => (refusal === undefined ? "done" : String(refusal)));
        const waiting = (async () => {
          for (;;) {
            const held = await db().execute<{ waiting: number }>(sql`
              select count(*)::int as waiting from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'`);
            if ((held.rows[0]?.waiting ?? 0) > 0) {
              return "waiting";
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
        })();
        expect(await Promise.race([finishing, waiting])).toBe("waiting");
      });
      expect(await finishing).toBe("done");
      expect(await sessionsOf(ivo.id)).toEqual([]);
      expect(await counted("events", ivo.id)).toBe(0);
    },
    LONG,
  );
});

describe("a request under way while its member is erased", () => {
  /** The account as a request decided it before its body was read. */
  const decided = async (id: string): Promise<PersonRecord> => {
    const found = await findPerson(h.database, workspaceId, id);
    if (found === undefined) {
      throw new Error("the account was not found");
    }
    return found;
  };
  const refusedAs = async (write: Promise<unknown>): Promise<string> => {
    try {
      await write;
      return "written";
    } catch (error) {
      if (error instanceof MemberOutError) {
        return error.code;
      }
      throw error;
    }
  };

  it(
    "is refused by the writer itself, and leaves the erased account no row and no line",
    async () => {
      const wren = await account("acme-wren", "wren");
      const stale = await decided(wren.id);
      const heartbeat = restRunnerHeartbeatInputSchema.parse(beatOf());
      const session = restAgentSessionInputSchema.parse(SESSION);
      const writes = (now: Date) => [
        () => recordHeartbeat(h.database, { account: stale, heartbeat, now }),
        () => beginSession(h.database, { account: stale, session, now }),
        () =>
          sayListens(h.database, {
            account: stale,
            listens: [{ source: "slack", place: "C1" }],
            agent: undefined,
            conversations: 10,
            threads: 10,
            followed: 10,
            now,
          }),
        () =>
          appendEvents(h.database, store, {
            account: stale,
            sessionId: wren.id,
            events: [],
            now,
          }),
        () =>
          addTranscriptFile(h.database, store, {
            account: stale,
            sessionId: wren.id,
            name: "screen.png",
            contentType: "image/png",
            picture: () => {
              throw new Error("no bytes are read for a member who is out");
            },
            now,
          }),
        () => endSession(h.database, { account: stale, sessionId: wren.id, how: "stopped", now }),
        () =>
          keepReport(h.database, {
            account: stale.id,
            key: "turn-of-then",
            text: "{}",
            perHour: 10,
            now,
          }),
      ];
      // Let go: every write its runner or its session makes is refused as its next request is.
      const runnerOf = () =>
        db().select().from(agentRunners).where(eq(agentRunners.personId, wren.id));
      const made = await runnerOf();
      await letGo(wren.id);
      for (const write of writes(clock.now())) {
        expect(await refusedAs(write())).toBe("auth.deactivated");
      }
      // Its row is as the console made it with the account: no machine, no OS user.
      expect(await runnerOf()).toEqual(made);
      expect(made[0]?.machine ?? null).toBeNull();
      // Erased: the same, as one whose token is gone.
      await erase(wren.id);
      const [line] = (await linesOf("person.erased")).filter(
        (one) => one.data.personId === wren.id,
      );
      for (const write of writes(clock.now())) {
        expect(await refusedAs(write())).toBe("auth.required");
      }
      expect(
        await db().select().from(agentRunners).where(eq(agentRunners.personId, wren.id)),
      ).toEqual([]);
      expect(await sessionsOf(wren.id)).toEqual([]);
      expect(
        await db().select().from(agentReports).where(eq(agentReports.personId, wren.id)),
      ).toEqual([]);
      const later = await db()
        .select({ kind: events.kind })
        .from(events)
        .where(
          and(
            gt(events.id, line?.id ?? 0),
            sql`(${events.actorId} = ${wren.id}::uuid or ${events.data} ->> 'personId' = ${wren.id})`,
          ),
        );
      expect(later).toEqual([]);
      // Whoever writes to the account, a supervisor's message or a secret for its store, is
      // refused the same once it is erased, whenever their own request was decided.
      const told = sendSignal(h.database, {
        account: stale,
        kind: "tell",
        by: { id: aliceId },
        source: "person",
        key: undefined,
        text: "Are you there?",
        names: [],
        set: undefined,
        now: clock.now(),
      });
      expect(await refusedAs(told)).toBe("auth.required");
      const kept = setSecret(
        h.database,
        createSecrets("a secret of this test, long enough to be one"),
        {
          accountId: wren.id,
          name: "api.key",
          value: "a value nobody reads",
          expiresOn: null,
          actor: { id: aliceId },
          seeded: true,
          limit: 10,
          now: clock.now(),
        },
      );
      expect(await refusedAs(kept)).toBe("auth.required");
      expect(await signalsTo(wren.id)).toEqual([]);
      expect(
        await db().select().from(agentRunners).where(eq(agentRunners.personId, wren.id)),
      ).toEqual([]);
    },
    LONG,
  );

  it(
    "loses what a write that slipped past it left for the account, once every request of then has ended",
    async () => {
      const tess = await account("acme-tess", "tess");
      await letGo(tess.id);
      await erase(tess.id);
      // As a writer that had not asked again would have left them: the row of a runner with
      // its machine, and a line of the feed after `person.erased` that names the account.
      const now = clock.now();
      await db()
        .insert(agentRunners)
        .values({
          personId: tess.id,
          machine: { name: "tess-box", os: "Ubuntu 24.04", user: "tess" },
          updatedAt: now,
        });
      const said = { personId: tess.id, login: "acme-tess", handle: "tess", state: "running" };
      await db().execute(sql`
        insert into ${events} (workspace_id, kind, actor_id, agent, data, created_at)
        values (${workspaceId}::uuid, 'agent.state_changed', ${tess.id}::uuid, 'tess on a box',
          ${JSON.stringify(said)}::jsonb, ${now.toISOString()}::timestamptz)`);
      const waits = () => db().select().from(erasures).where(eq(erasures.personId, tess.id));
      // Within the hour it settles, with neither name on its row, and no pass takes it up.
      await eraser.sweep();
      expect(await waits()).toMatchObject([{ step: "settling", login: null, handle: null }]);
      expect((await erase(tess.id)).stands).toBe("gone");
      on(offset + ERASURE_SETTLES_MS / DAY);
      await eraser.sweep();
      expect(
        await db().select().from(agentRunners).where(eq(agentRunners.personId, tess.id)),
      ).toEqual([]);
      // And with that its erasure is through: its row went, and no pass is handed it again.
      expect(await waits()).toEqual([]);
      const line = (await linesOf("agent.state_changed"))
        .filter((one) => one.data.personId === tess.id)
        .at(-1);
      expect(line?.data).toEqual({ personId: tess.id, login: ERASED_LOGIN, state: "running" });
      expect(line?.agent).toBe(ERASED_AGENT);
    },
    LONG,
  );

  it(
    "is answered as the next request of the same caller is, with its body sent after the erasure",
    async () => {
      const [otis] = await db()
        .select({ id: people.id })
        .from(people)
        .where(eq(people.handle, "otis"));
      const otisId = otis?.id ?? "";
      const command = await commandOf(await h.signIn("acme-otis"));
      const sending = (method: string, path: string, value: unknown) =>
        heldRequest((at, init) => h.request(at, init), method, path, bearer(command), value);
      const beat = sending("PUT", agentPath("me", "runner"), beatOf());
      const begun = sending("POST", OWN, SESSION);
      await Promise.all([beat.letIn, begun.letIn]);
      await letGo(otisId);
      await erase(otisId);
      beat.release();
      begun.release();
      expect((await beat.answered).status).toBe(401);
      expect((await begun.answered).status).toBe(401);
      expect(
        await db().select().from(agentRunners).where(eq(agentRunners.personId, otisId)),
      ).toEqual([]);
      expect(await sessionsOf(otisId)).toEqual([]);
      expect((await get(alice, agentPath("otis"))).status).toBe(404);
    },
    LONG,
  );
});

describe("what the workspace says to whoever is not in", () => {
  const say = async (lines: Record<string, string | null>) => {
    const said = await send(alice, "PATCH", REST_ROUTES.workspace, lines);
    expect(said.status, JSON.stringify(lines)).toBe(200);
  };

  it("is told to whoever erases where it holds a name of theirs, until an administrator changes it", async () => {
    await say({
      contact: "olive, olive@acme.example",
      signInNote: "Ask olive for an account.",
      policyLink: "https://acme.example/privacy",
    });
    const id = await makeAgent(alice, { login: "acme-olive", handle: "olive", name: "Olive" });
    const other = await makeAgent(alice, { login: "acme-oren", handle: "oren", name: "Oren" });
    await letGo(id);
    await letGo(other);
    expect((await erase(id)).linesLeft).toEqual(["signInNote", "contact"]);
    // The words are an administrator's, and stay as they wrote them.
    const [kept] = await db()
      .select({ contact: workspaces.contact, note: workspaces.signInNote })
      .from(workspaces);
    expect(kept).toEqual({
      contact: "olive, olive@acme.example",
      note: "Ask olive for an account.",
    });
    // Asked again it says the same, though nothing here knows their name any more; a line that
    // was written anew is out of it, and one that was not is still in.
    expect((await erase(id)).linesLeft).toEqual(["signInNote", "contact"]);
    await say({ contact: "The office", policyLink: "https://acme.example/rules" });
    expect((await erase(id)).linesLeft).toEqual(["signInNote"]);
    await say({ contact: null, signInNote: null });
    expect((await erase(id)).linesLeft).toEqual([]);
    expect((await erase(other)).linesLeft).toEqual([]);
    await say({ policyLink: null });
  });

  it("is not told of a name that a member who is in goes by too", async () => {
    await say({
      contact: "Kim Minji, minji-2@acme.example",
      signInNote: "Ask minji, Sol or @pine.",
    });
    const agent = (login: string, handle: string, name: string) =>
      makeAgent(alice, { login, handle, name });
    const minji = await agent("acme-minji", "minji", "Kim Minji");
    const stays = await agent("acme-minji-2", "minji-2", "Kim Minji");
    await letGo(minji);
    // The contact is whoever stays; the note says a handle nobody else has.
    expect((await erase(minji)).linesLeft).toEqual(["signInNote"]);
    // Any name of theirs, against any name of anybody who is in.
    await say({ signInNote: "Ask Sol or @pine." });
    const sol = await agent("acme-sol", "sol", "A robot");
    const pine = await agent("pine", "acme-pine", "Another robot");
    const shown = await agent("acme-sol-2", "sol-2", "Sol");
    const called = await agent("acme-pine-2", "pine", "A third");
    for (const id of [sol, pine]) {
      await letGo(id);
      expect((await erase(id)).linesLeft).toEqual([]);
    }
    // One who is out goes by it no more.
    const minjiToo = await agent("acme-minji-3", "minji-3", "Kim Minji");
    await letGo(stays);
    await letGo(minjiToo);
    expect((await erase(minjiToo)).linesLeft).toEqual(["contact"]);
    await say({ contact: null, signInNote: null });
    await letGo(shown);
    await letGo(called);
    for (const id of [stays, shown, called]) {
      await erase(id);
    }
  });
});

describe("what else an erasure asks of the people's rules", () => {
  it("lets go and erases a member an organization let in that is no longer named", async () => {
    const [ivyToo] = await db()
      .select({ id: people.id })
      .from(people)
      .where(eq(people.login, IVY_TOO));
    const id = ivyToo?.id ?? "";
    // The deployment named an organization once, and names none now: nothing says who of its
    // members is in, and an administrator lets them go as anyone else.
    await db().update(people).set({ source: "organization" }).where(eq(people.id, id));
    await letGo(id);
    expect((await erase(id)).person).toMatchObject({ id, erased: true });
  });

  it("holds no other write of the workspace while a change of its people is under way", async () => {
    await db().transaction(async (tx) => {
      await lockedPerson(tx, workspaceId, aliceId);
      // A task refers to the workspace, as nearly every row does: it is written meanwhile.
      const task = await sendAs(
        restTaskSchema,
        alice,
        "POST",
        `${IN}/tasks`,
        { title: "Written while the people are held" },
        201,
      );
      expect(task.number).toBeGreaterThan(0);
    });
  });
});
