import {
  agentPath,
  ERASED_LOGIN,
  NOTIFICATION_KINDS,
  projectPath,
  REST_ROUTES,
  restAgentSessionSchema,
  restCommentSchema,
  restCommentsSchema,
  restDecisionSchema,
  restErasedSchema,
  restPeopleSchema,
  restTaskSchema,
  restTeamSchema,
  restTranscriptFileSchema,
} from "@skillcdn/console/api";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { handleDigest } from "./db/queries/erasure.js";
import { attachedMonths, putAwayMonths } from "./db/queries/transcript.js";
import { checkTranscript } from "./db/queries/transcript-check.js";
import {
  agentAccounts,
  agentInvitations,
  agentListens,
  agentReports,
  agentSecretAccesses,
  agentSecretApprovals,
  agentSecretOffers,
  agentSecrets,
  agentSettings,
  agentSignalFiles,
  agentSignals,
  agentWakes,
  agentWriters,
  events,
  memberDirectories,
  messengerAccounts,
  notifications,
  packConnects,
  packNotes,
  people,
  pluginGrants,
  pluginNotices,
  pluginUploads,
  taskFollows,
  workspacePackConnects,
  workspaces,
} from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { tinyPng } from "./testing/picture-bytes.js";

// Erasing a member (ADR-0352, ADR-0353), against a real database: a person and an agent account
// are given something in every table that holds anything of a member, erased, and then every
// column of every table is searched for what said who they were. The search is over the
// catalog, so that a table or a column added later is searched too, and one that names a member
// by id fails here until it is said whether what it holds stays or goes. Then who may erase
// whom. On a database of its own.

const DAY = 86_400_000;
/** The day the test calls today: far from the machine's, so that its months are the test's own. */
const TODAY = Date.parse("2031-03-10T12:00:00.000Z");
const begunAt = Date.now();
let offset = 0;
const clock = { now: () => new Date(TODAY + offset * DAY + (Date.now() - begunAt)) };
const on = (days: number) => {
  offset = days;
};

/** What says who the person is, each spelled as nothing else in the database is. */
const ZEPH = {
  login: "Zephyrine-Quill",
  name: "Zephyrine Quillfeather",
  accountId: "acct-zq-77315",
  avatar: "https://avatars.example/zq-portrait-5521.png",
  email: "zq-work-5521@acme.test",
  title: "Keeper of zq-title-5521",
  token: "zq-laptop-token-5521",
  messenger: "UZQ775521",
  directory: "zq-directory-5521@acme.test",
} as const;
/** And the agent account. */
const QUILL = {
  login: "quillbot-acct-8842",
  accountId: "acct-qb-99412",
  handle: "quillbot",
  name: "Quillbot Prime",
  title: "Scribe of qb-title-8842",
  machine: "qb-mac-mini-8842",
  user: "qb-os-user-8842",
  service: "qb-service-name-8842",
  said: "qb-transcript-words-8842",
  told: "qb-signal-words-8842",
  wake: "qb-wake-words-8842",
  report: "qb-report-words-8842",
  secret: "QB_SECRET_8842",
} as const;

const h = boardOf(process.env.TEST_DATABASE_URL, () => ({
  clock,
  providers: [
    createFixtureProvider("gh", {
      changed: {
        carol: {
          accountId: ZEPH.accountId,
          login: ZEPH.login,
          name: ZEPH.name,
          avatarUrl: ZEPH.avatar,
        },
        "acme-mira": { accountId: QUILL.accountId, login: QUILL.login },
      },
    }),
  ],
  admins: ["alice", "dana"],
  listed: [
    "alice",
    "bob",
    "dana",
    "eli",
    "gus",
    ZEPH.login,
    "acme-juno",
    "acme-otis",
    "acme-wren",
    "acme-pax",
    "acme-nell",
  ],
  // The clock moves by months: nobody is signed out by it.
  sessionTtlMs: 400 * DAY,
}));
const { get, send, readAs, sendAs, idOf, commandOf, tokenOf, makeAgent } = apiOf(h);

const IN = projectPath("web");
/** A project of Alice's alone, which lists whoever works in it. */
const DOCS = projectPath("docs");
const db = () => drizzleOf(h.database);
const raw = (statement: string) => db().execute(sql.raw(statement));
const erase = (as: string, id: string) => send(as, "POST", `${REST_ROUTES.people}/${id}/erase`);
const letGo = async (as: string, id: string) => {
  const out = await send(as, "PATCH", `${REST_ROUTES.people}/${id}`, { status: "deactivated" });
  expect(out.status, "let go").toBe(200);
};

// ---- The search --------------------------------------------------------------------------

/** A month's table of the transcript under its parent's name: `events_2031_04` is `events`. */
const tableOf = (name: string): string => name.replace(/_[0-9]{4}_[0-9]{2}$/, "");

/** Every column of the console's own tables, of the board's schema and the transcript's, with its type. */
async function columnsOfEverything(): Promise<
  { schema: string; table: string; column: string; type: string }[]
> {
  const found = await db().execute<{ schema: string; table: string; column: string; type: string }>(
    sql`
    select n.nspname as schema, c.relname as "table", a.attname as "column",
           format_type(a.atttypid, a.atttypmod) as type
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'transcript') and c.relkind = 'r'
      and a.attnum > 0 and not a.attisdropped
    order by 1, 2, a.attnum`,
  );
  return found.rows;
}

/** A test that fills every table, or reads every column of every table, has longer than the others. */
const LONG = 120_000;

/** The same columns, a table at a time: a search asks each table once. */
async function tablesOfEverything(): Promise<
  { schema: string; table: string; columns: { column: string; type: string }[] }[]
> {
  const tables = new Map<
    string,
    { schema: string; table: string; columns: { column: string; type: string }[] }
  >();
  for (const { schema, table, column, type } of await columnsOfEverything()) {
    const key = `${schema}.${table}`;
    const one = tables.get(key) ?? { schema, table, columns: [] };
    one.columns.push({ column, type });
    tables.set(key, one);
  }
  return [...tables.values()];
}

/** How many rows name the id, by the column that names it: `public.comments.author_id`. */
async function rowsNaming(id: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const { schema, table, columns } of await tablesOfEverything()) {
    const ids = columns.filter(({ type }) => type === "uuid");
    if (ids.length === 0) {
      continue;
    }
    const counted = await db().execute<Record<string, number>>(
      sql`select ${sql.join(
        ids.map(
          ({ column }, at) =>
            sql`(count(*) filter (where ${sql.identifier(column)} = ${id}::uuid))::int as ${sql.identifier(`c${at}`)}`,
        ),
        sql`, `,
      )} from ${sql.identifier(schema)}.${sql.identifier(table)}`,
    );
    ids.forEach(({ column }, at) => {
      const rows = counted.rows[0]?.[`c${at}`] ?? 0;
      if (rows > 0) {
        const key = `${schema}.${tableOf(table)}.${column}`;
        counts.set(key, (counts.get(key) ?? 0) + rows);
      }
    });
  }
  return counts;
}

/** The columns that hold any of the words, whatever their case, as `public.events.data: <word>`: text, JSON and lists alike, read as text. */
async function columnsSaying(words: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  for (const { schema, table, columns } of await tablesOfEverything()) {
    const cells = columns
      .filter(({ type }) => type !== "bytea" && type !== "tsvector")
      .flatMap(({ column }, at) =>
        words.map((word, nth) => ({ column, word, as: `c${at}_${nth}` })),
      );
    if (cells.length === 0) {
      continue;
    }
    const said = await db().execute<Record<string, boolean>>(
      sql`select ${sql.join(
        cells.map(
          ({ column, word, as }) =>
            sql`coalesce(bool_or(position(lower(${word}) in lower(${sql.identifier(column)}::text)) > 0), false) as ${sql.identifier(as)}`,
        ),
        sql`, `,
      )} from ${sql.identifier(schema)}.${sql.identifier(table)}`,
    );
    for (const { column, word, as } of cells) {
      if (said.rows[0]?.[as] === true) {
        found.push(`${schema}.${tableOf(table)}.${column}: ${word}`);
      }
    }
  }
  return found;
}

/** The columns that refer to a member by the database's own word, `references people`, and the transcript's, which refers to nothing. */
async function columnsOfMembers(): Promise<string[]> {
  const found = await db().execute<{ key: string }>(sql`
    select n.nspname || '.' || c.relname || '.' || a.attname as key
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.contype = 'f' and k.confrelid = 'public.people'::regclass
      and array_length(k.conkey, 1) = 1
    union
    select 'transcript.' || t || '.person_id' from unnest(array['sessions', 'events', 'files']) as t`);
  return found.rows.map((row) => row.key).sort();
}

/**
 * What stays, attributed to the row that is left: what the member wrote, did, decided or was
 * given to do, and who did something for another.
 */
const STAYS = [
  "public.people.id",
  "public.people.manager_id",
  "public.teams.created_by",
  "public.team_members.added_by",
  "public.listings.listed_by_id",
  "public.agent_signals.by_id",
  "public.agent_invitations.created_by_id",
  "public.agent_accounts.set_by_id",
  "public.agent_secrets.set_by_id",
  "public.agent_secret_accesses.actor_id",
  "public.agent_secret_approvals.approved_by_id",
  "public.agent_secret_offers.offered_by_id",
  "public.goals.created_by_id",
  "public.tasks.owner_id",
  "public.tasks.reviewer_id",
  "public.task_workers.person_id",
  "public.runs.person_id",
  "public.comments.author_id",
  "public.decisions.raised_by_id",
  "public.decisions.decider_id",
  "public.decisions.answered_by_id",
  "public.decisions.outcome_by_id",
  "public.documents.created_by_id",
  "public.documents.updated_by_id",
  "public.document_versions.author_id",
  "public.document_files.added_by_id",
  "public.events.actor_id",
  "public.plugin_installs.enabled_by",
  "public.plugin_grants.created_by",
  "public.plugin_secrets.set_by",
  "public.plugin_keyed_secrets.set_by",
  "public.plugin_records.owner_id",
  "public.plugin_records.created_by_id",
  "public.plugin_records.updated_by_id",
  "public.plugin_record_versions.by_id",
  "public.plugin_record_files.created_by_id",
  "public.pack_notes.author_id",
  "public.pack_notes.closed_by_id",
] as const;

/** What goes: what was kept for the member, and what named them as nothing they wrote does. */
const GOES = [
  "public.team_members.person_id",
  "public.listings.person_id",
  "public.sessions.person_id",
  "public.tokens.person_id",
  "public.agent_runners.person_id",
  "public.agent_wakes.person_id",
  "public.agent_signals.person_id",
  "public.agent_reports.person_id",
  "public.agent_invitations.person_id",
  "public.agent_accounts.person_id",
  "public.agent_listens.person_id",
  "public.agent_writers.person_id",
  "public.agent_settings.person_id",
  "public.agent_secrets.person_id",
  "public.agent_secret_accesses.person_id",
  "public.agent_secret_offers.person_id",
  "public.project_members.person_id",
  "public.task_follows.person_id",
  "public.messenger_accounts.person_id",
  "public.notifications.person_id",
  "public.notifications.about_id",
  "public.connect_requests.approved_by_id",
  "public.pack_connects.started_by_id",
  "public.workspace_pack_connects.started_by_id",
  "public.workspaces.pack_keeper_id",
  "public.member_directories.connected_by_id",
  "public.plugin_grants.person_id",
  "public.plugin_notices.person_id",
  "public.plugin_uploads.person_id",
  "transcript.sessions.person_id",
  "transcript.events.person_id",
  "transcript.files.person_id",
] as const;

/** The columns that name a member without the database's word for it, found by the search alone. */
const UNDECLARED = [
  "public.agent_secret_approvals.person_id",
  "public.agent_signal_files.person_id",
];

let alice: string;
let bob: string;
let aliceId: string;
let bobId: string;
let workspaceId: string;
let projectId: string;
/** What the columns held before each erasure, to say afterwards that the search had something to find. */
const filled = new Set<string>();

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  aliceId = await idOf(alice);
  bobId = await idOf(bob);
  const project = await h.project(alice, {
    key: "web",
    name: "The web app",
    visibility: "workspace",
  });
  projectId = project.id;
  await h.project(alice, { key: "docs", name: "The docs", visibility: "private" });
  const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
  workspaceId = workspace?.id ?? "";
});

describe("what the search goes by", () => {
  it("knows of every column that refers to a member whether what it holds stays or goes", async () => {
    // A new column that refers to a member is named here until the erasure knows it: add it to
    // what stays or to what goes, and where it goes, to `erasePerson` and to what is filled
    // below. One that is no more is taken out of the lists.
    const known = [...STAYS, ...GOES].filter((key) => key !== "public.people.id").sort();
    expect(await columnsOfMembers()).toEqual(known);
  });
});

describe("a person erased", () => {
  let zeph: string;
  let zephId: string;
  let taskId: string;
  let mentioned: string;
  let before: Map<string, number>;

  it(
    "is first given something everywhere a member is kept",
    async () => {
      zeph = await h.signIn("carol");
      zephId = await idOf(zeph);
      // A second sign-in, so that one session is another's past.
      await h.signIn("carol");
      const laptop = await tokenOf(zeph, ZEPH.token);
      // What an administrator says of them, each an event of the feed that names them.
      const patch = (body: unknown) =>
        send(alice, "PATCH", `${REST_ROUTES.people}/${zephId}`, body);
      expect((await patch({ email: ZEPH.email, title: ZEPH.title })).status).toBe(200);
      // An agent account they offer a secret and, while they administer and so supervise it,
      // put one in the store of: the console tells the account of both, by their login.
      await makeAgent(alice, { login: "acme-nell", handle: "nell", name: "Nell" });
      const offered = await send(zeph, "POST", agentPath("nell", "secret-offers"), {
        name: "mail.password",
        value: "a value nobody reads",
        note: "for the mail",
      });
      expect(offered.status).toBe(201);
      expect((await patch({ role: "admin" })).status).toBe(200);
      const seeded = await send(zeph, "PUT", agentPath("nell", "secrets", "api.key"), {
        value: "another value",
      });
      expect(seeded.status).toBe(200);
      expect((await patch({ role: "member" })).status).toBe(200);
      expect((await patch({ managerId: aliceId })).status).toBe(200);
      // Bob reports to them, which the feed says by their login.
      expect(
        (await send(alice, "PATCH", `${REST_ROUTES.people}/${bobId}`, { managerId: zephId }))
          .status,
      ).toBe(200);
      // What they wrote, and what was written to them.
      const task = await sendAs(
        restTaskSchema,
        zeph,
        "POST",
        `${IN}/tasks`,
        { title: "Write the release notes" },
        201,
      );
      taskId = task.id;
      await sendAs(
        restCommentSchema,
        zeph,
        "POST",
        `${IN}/tasks/${task.number}/comments`,
        { body: "I will have a draft by Friday." },
        201,
      );
      // What they did through an agent of theirs, whose name the board keeps beside the act.
      const through = await sendAs(
        restTaskSchema,
        bearer(laptop),
        "POST",
        `${IN}/tasks`,
        { title: "Check the links" },
        201,
      );
      await sendAs(
        restCommentSchema,
        bearer(laptop),
        "POST",
        `${IN}/tasks/${through.number}/comments`,
        { body: "Two of them are broken." },
        201,
      );
      const named = await sendAs(
        restCommentSchema,
        alice,
        "POST",
        `${IN}/tasks/${task.number}/comments`,
        { body: `Thank you.\n\nOne more thing for @${ZEPH.login}: the changelog.` },
        201,
      );
      mentioned = named.id;
      expect(named.mentions?.map((mention) => mention.id)).toEqual([zephId]);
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
            deciderIds: [zephId, aliceId],
          })
        ).status,
      ).toBe(200);
      const team = await sendAs(
        restTeamSchema,
        alice,
        "POST",
        REST_ROUTES.teams,
        { key: "writers", name: "Writers" },
        201,
      );
      expect(
        (
          await send(alice, "POST", `${REST_ROUTES.teams}/${team.key}/members`, {
            personId: zephId,
          })
        ).status,
      ).toBeLessThan(300);
      expect(
        (await send(alice, "POST", `${DOCS}/members`, { personId: zephId })).status,
      ).toBeLessThan(300);
      // An agent asking to connect that they approved, and that nobody claimed.
      const asked = await send({}, "POST", REST_ROUTES.connect, { agent: "claude-code" });
      const { code } = (await asked.json()) as { code: string };
      expect(
        (
          await send(zeph, "POST", `${REST_ROUTES.connect}/${code}/approve`, {
            name: "zq-approved-agent",
            expiresInDays: 7,
          })
        ).status,
      ).toBe(200);

      // What only a job, a plugin or a provider writes: put there as they would.
      const now = clock.now();
      const [event] = await db().select({ id: events.id }).from(events).limit(1);
      await db()
        .insert(notifications)
        .values({
          workspaceId,
          personId: zephId,
          eventId: event?.id ?? 0,
          kind: NOTIFICATION_KINDS[0],
          createdAt: now,
        });
      await db()
        .insert(taskFollows)
        .values({ taskId, personId: zephId, state: "following", updatedAt: now });
      await db().insert(messengerAccounts).values({
        workspaceId,
        messenger: "slack",
        team: "T0001",
        account: ZEPH.messenger,
        personId: zephId,
        plugin: "messenger",
      });
      await db()
        .insert(pluginGrants)
        .values({ workspaceId, pluginKey: "hr", role: "reader", personId: zephId });
      await db()
        .insert(pluginNotices)
        .values({ workspaceId, pluginKey: "hr", notice: "review", personId: zephId, shownAt: now });
      await db()
        .insert(pluginUploads)
        .values({
          workspaceId,
          pluginKey: "hr",
          personId: zephId,
          fileName: "notes.txt",
          fileSize: 3,
          contentType: "text/plain",
          sha256: "0".repeat(64),
          expiresAt: new Date(now.getTime() + DAY),
        });
      const connect = {
        address: "/gh/acme/skills",
        code: "ABCD-1234",
        url: "https://skillcdn.test/connect",
        secret: "sealed",
        intervalSeconds: 5,
        startedById: zephId,
        expiresAt: new Date(now.getTime() + DAY),
      };
      await db()
        .insert(packConnects)
        .values({ projectId, ...connect });
      await db()
        .insert(workspacePackConnects)
        .values({ workspaceId, ...connect });
      await db()
        .update(workspaces)
        .set({ packKeeperId: zephId })
        .where(eq(workspaces.id, workspaceId));
      await db().insert(memberDirectories).values({
        workspaceId,
        host: "google",
        token: "sealed-grant",
        account: ZEPH.directory,
        domain: "acme.test",
        connectedById: zephId,
        connectedAt: now,
        updatedAt: now,
      });
      await db()
        .insert(packNotes)
        .values({ workspaceId, body: "The release skill lacks a step.", authorId: zephId });
      await db()
        .update(people)
        .set({
          language: "ko",
          home: { hidden: [], layouts: {} } as never,
          notifications: { kinds: {} } as never,
        })
        .where(eq(people.id, zephId));

      before = await rowsNaming(zephId);
      for (const key of before.keys()) {
        filled.add(key);
      }
      // Everything found is known to stay or to go.
      const known = new Set<string>([...STAYS, ...GOES, ...UNDECLARED]);
      expect([...before.keys()].filter((key) => !known.has(key))).toEqual([]);
      // And what says who they are is there to be found.
      const said = await columnsSaying(Object.values(ZEPH));
      for (const word of Object.values(ZEPH)) {
        expect(
          said.some((one) => one.endsWith(`: ${word}`)),
          word,
        ).toBe(true);
      }
      // Among it what the console wrote of them to another account, and the name of the agent
      // they acted through beside each act.
      for (const cell of [
        `public.agent_signals.text: ${ZEPH.login}`,
        `public.events.agent: ${ZEPH.token}`,
        `public.tasks.agent: ${ZEPH.token}`,
        `public.comments.agent: ${ZEPH.token}`,
      ]) {
        expect(said, cell).toContain(cell);
      }
    },
    LONG,
  );

  it("is refused while they are in, and done once they are out, by an administrator", async () => {
    expect(await errorOf(await erase(alice, zephId))).toBe("person.still_in");
    await letGo(alice, zephId);
    expect((await erase(bob, zephId)).status).toBe(403);
    const erased = await sendAs(
      restErasedSchema,
      alice,
      "POST",
      `${REST_ROUTES.people}/${zephId}/erase`,
    );
    expect(erased.person).toMatchObject({
      id: zephId,
      login: ERASED_LOGIN,
      name: null,
      avatar: null,
      handle: null,
      title: null,
      language: null,
      managerId: null,
      role: "member",
      status: "deactivated",
      kind: "person",
      erased: true,
    });
    expect(erased.person.invited).toBeUndefined();
    expect(erased.monthsAway).toEqual([]);
    // Asked again, it is answered as it stands, and the feed says it once.
    const again = await sendAs(
      restErasedSchema,
      alice,
      "POST",
      `${REST_ROUTES.people}/${zephId}/erase`,
    );
    expect(again.erasedAt).toBe(erased.erasedAt);
    const told = await db()
      .select({ actorId: events.actorId, data: events.data })
      .from(events)
      .where(eq(events.kind, "person.erased"));
    // Who did it, and of the member their id alone.
    expect(told).toEqual([{ actorId: aliceId, data: { personId: zephId } }]);
  });

  it(
    "leaves nothing that says who they were, in any column of any table",
    async () => {
      const said = await columnsSaying(Object.values(ZEPH));
      // But the words of a comment, which are left as written: the console scans no text.
      expect(said).toEqual([`public.comments.body: ${ZEPH.login}`]);
    },
    LONG,
  );

  it("removes what was kept for them and keeps what they wrote, under the row that is left", async () => {
    const after = await rowsNaming(zephId);
    for (const key of GOES) {
      expect(after.get(key) ?? 0, key).toBe(0);
    }
    for (const key of STAYS) {
      // Whom they reported to goes with them; who reports to them still names the row.
      expect(after.get(key) ?? 0, key).toBe(before.get(key) ?? 0);
    }
    // The comment that named them names nobody now, and says what it said.
    const comments = await readAs(restCommentsSchema, alice, `${IN}/tasks/1/comments`);
    const named = comments.items.find((comment) => comment.id === mentioned);
    expect(named?.mentions ?? []).toEqual([]);
    expect(named?.body).toContain(`@${ZEPH.login}`);
    // The directory they connected is let go, and the board is told by whoever erased them.
    const [directory] = await db().select().from(memberDirectories);
    expect(directory).toMatchObject({ token: null, account: null, connectedById: null });
    const [unconnected] = await db()
      .select({ actorId: events.actorId, data: events.data })
      .from(events)
      .where(eq(events.kind, "workspace.directory_changed"));
    expect(unconnected).toEqual({
      actorId: aliceId,
      data: { host: "google", directory: "unconnected" },
    });
  });

  it("reads as a removed member wherever what they wrote is read, and is on no list", async () => {
    const task = await readAs(restTaskSchema, alice, `${IN}/tasks/1`);
    expect(task.owner).toMatchObject({ id: zephId, login: ERASED_LOGIN, name: null, erased: true });
    const comments = await readAs(restCommentsSchema, bob, `${IN}/tasks/1/comments`);
    expect(comments.items[0]?.author).toMatchObject({ id: zephId, erased: true, name: null });
    const everyone = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    expect(everyone.items.map((person) => person.id)).not.toContain(zephId);
    expect(everyone.listed.map((listing) => listing.login)).not.toContain(ZEPH.login);
    for (const login of [ZEPH.login, ERASED_LOGIN]) {
      const found = await readAs(
        restPeopleSchema,
        alice,
        `${REST_ROUTES.people}?login=${encodeURIComponent(login)}`,
      );
      expect(found.items, login).toEqual([]);
    }
    // The feed's lines about them name nobody: what was said of their role, and of who reports
    // to them.
    const lines = await db()
      .select({ kind: events.kind, data: events.data })
      .from(events)
      .where(
        sql`${events.data} ->> 'login' = ${ERASED_LOGIN} or ${events.data} ->> 'manager' = ${ERASED_LOGIN} or ${events.data} -> 'deciders' @> ${JSON.stringify([ERASED_LOGIN])}::jsonb`,
      );
    expect(new Set(lines.map((line) => line.kind))).toEqual(
      new Set([
        "person.role_changed",
        "person.manager_changed",
        "person.email_changed",
        "person.updated",
        "person.deactivated",
        "decision.addressed",
        "project.member_added",
        "team.member_added",
      ]),
    );
    const addressed = lines.find((line) => line.kind === "decision.addressed");
    expect(addressed?.data.deciders).toEqual([ERASED_LOGIN, "Alice"]);
  });

  it("comes back as a stranger: whoever signs in with the same account is a new member", async () => {
    // Nothing kept lets them in: the login they were listed by went with them.
    await expect(h.signIn("carol")).rejects.toThrow();
    expect(
      (await send(alice, "POST", REST_ROUTES.listings, { host: "gh", login: ZEPH.login })).status,
    ).toBe(201);
    const back = await h.signIn("carol");
    const person = await apiOf(h).personOf(back);
    expect(person.id).not.toBe(zephId);
    expect(person).toMatchObject({ login: ZEPH.login, name: ZEPH.name, status: "active" });
    expect(person.erased).toBeUndefined();
    // And the row that is left is as it was left.
    const [left] = await db().select().from(people).where(eq(people.id, zephId));
    expect(left).toMatchObject({ login: ERASED_LOGIN, hostAccountId: null, name: null });
    expect(left?.erasedAt).not.toBeNull();
    // Their second leaving erases them again, and never the lines of the member before.
    const backId = person.id;
    await letGo(alice, backId);
    expect((await erase(alice, backId)).status).toBe(200);
    expect(await columnsSaying([ZEPH.name, ZEPH.accountId])).toEqual([]);
  });
});

describe("an agent account erased", () => {
  let quill: string;
  let quillId: string;
  let command: string;
  let noorCommand: string;
  let noorId: string;
  /** A long text both accounts said, in the same months: the same bytes under one hash. */
  const shared = `shared words ${"가".repeat(20_000)}`;
  const own = `${QUILL.said} ${"나".repeat(20_000)}`;
  const OWN = agentPath("me", "sessions");
  const sessionsOf = async (id: string) =>
    (
      await raw(
        `select id, month from transcript.sessions where person_id = '${id}' order by started_at`,
      )
    ).rows as { id: string; month: string }[];
  const counted = async (table: string, where = "true") =>
    Number(
      (await raw(`select count(*)::int as rows from transcript."${table}" where ${where}`)).rows[0]
        ?.rows ?? 0,
    );

  /** A session of the month the clock stands in: two events, one of them long, and for Quill a picture. */
  const sessionOf = async (secret: string, text: string, picture: boolean) => {
    const machine = picture
      ? { name: QUILL.machine, os: "macOS 15.1", user: QUILL.user }
      : { name: "noor-box", os: "Ubuntu 24.04", user: "noor" };
    const session = await sendAs(restAgentSessionSchema, bearer(secret), "POST", OWN, {
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      model: "opus",
      effort: null,
      resumed: false,
      machine,
    });
    const at = clock.now().toISOString();
    const batch = [
      { n: 1, kind: "assistant", at, text },
      { n: 2, kind: "thinking", at, text: shared },
    ];
    const path = agentPath("me", "sessions", session.id, "events");
    expect((await send(bearer(secret), "POST", path, { events: batch })).status).toBe(200);
    if (picture) {
      const form = new FormData();
      form.set("file", new File([Uint8Array.from(tinyPng())], "screen.png", { type: "image/png" }));
      const kept = await h.request(agentPath("me", "sessions", session.id, "files"), {
        method: "POST",
        headers: bearer(secret),
        body: form,
      });
      const file = restTranscriptFileSchema.parse(await kept.json());
      const shown = { n: 3, kind: "tool_result", at, text: "", files: [file.id] };
      expect((await send(bearer(secret), "POST", path, { events: [shown] })).status).toBe(200);
    }
    const ended = await send(
      bearer(secret),
      "POST",
      agentPath("me", "sessions", session.id, "end"),
      { how: "stopped" },
    );
    expect(ended.status).toBe(200);
    return session.id;
  };

  it(
    "is first given something everywhere an agent account is kept, over three months",
    async () => {
      // It reports to another account, and an account reports to it.
      noorId = await makeAgent(alice, { login: "acme-juno", handle: "noor", name: "Noor" });
      quillId = await makeAgent(alice, {
        login: QUILL.login,
        handle: QUILL.handle,
        name: QUILL.name,
        title: QUILL.title,
        managerId: noorId,
      });
      const [nell] = await db()
        .select({ id: people.id })
        .from(people)
        .where(eq(people.handle, "nell"));
      expect(
        (
          await send(alice, "PATCH", `${REST_ROUTES.people}/${nell?.id}`, {
            managerId: quillId,
          })
        ).status,
      ).toBe(200);
      quill = await h.signIn("acme-mira");
      command = await commandOf(quill);
      noorCommand = await commandOf(await h.signIn("acme-juno"));
      const nellCommand = await commandOf(await h.signIn("acme-nell"));
      expect(await idOf(quill)).toBe(quillId);
      // Its runner says how it stands, and where it runs; when it fails, the console tells the
      // account it reports to, by its handle, as it tells it when the account under it fails.
      const beatOf = (state: string, reason: string, machine: object) => ({
        state,
        reason,
        delivered: 0,
        session: null,
        machine,
        runner: "0.9.0",
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        offers: { models: ["opus"], efforts: ["low"], steer: true, images: true, resume: true },
        running: { model: null, effort: null },
        sources: [],
        usage: [],
        reasonAt: clock.now().toISOString(),
        signIn: null,
      });
      const mac = { name: QUILL.machine, os: "macOS 15.1", user: QUILL.user };
      const box = { name: "nell-box", os: "Ubuntu 24.04", user: "nell" };
      const wakes = wakesOf(h, clock);
      await wakes.sweep();
      for (const [secret, state, reason, machine] of [
        [command, "running", "started", mac],
        [command, "failed", "crashed", mac],
        [nellCommand, "running", "started", box],
        [nellCommand, "failed", "crashed", box],
        [command, "running", "started", mac],
      ] as const) {
        const beat = await send(
          bearer(secret),
          "PUT",
          agentPath("me", "runner"),
          beatOf(state, reason, machine),
        );
        expect(beat.status, `${state} ${reason}`).toBe(200);
      }
      await wakes.sweep();
      // A supervisor tells it, and a comment names it.
      const told = await send(alice, "POST", agentPath(QUILL.handle, "signals"), {
        kind: "tell",
        text: QUILL.told,
      });
      expect(told.status).toBeLessThan(300);
      expect(
        (await send(alice, "POST", `${DOCS}/members`, { personId: quillId })).status,
      ).toBeLessThan(300);
      // March, April and June: a session of each in each month, with the same long text in both.
      await sessionOf(command, own, true);
      on(31);
      await sessionOf(command, own, true);
      await sessionOf(noorCommand, "Noor in April.", false);
      on(92);
      await sessionOf(command, own, true);
      await sessionOf(noorCommand, "Noor in June.", false);

      // What its store, its wakes and its other accounts hold, as their routes would write them.
      const now = clock.now();
      await db().insert(agentSecrets).values({
        personId: quillId,
        name: QUILL.secret,
        sealed: "sealed",
        setById: aliceId,
        setAt: now,
      });
      await db().insert(agentSecretAccesses).values({
        personId: quillId,
        name: QUILL.secret,
        action: "set",
        actorId: aliceId,
        createdAt: now,
      });
      await db()
        .insert(agentSecretOffers)
        .values({
          personId: quillId,
          name: QUILL.secret,
          sealed: "sealed",
          offeredById: aliceId,
          endsAt: new Date(now.getTime() + DAY),
          createdAt: now,
        });
      await db()
        .insert(agentWakes)
        .values({ personId: quillId, key: "daily", at: now, text: QUILL.wake, createdAt: now });
      await db()
        .insert(agentReports)
        .values({ personId: quillId, key: "a-turn", text: QUILL.report, createdAt: now });
      await db().insert(agentAccounts).values({
        personId: quillId,
        service: "slack",
        name: QUILL.service,
        setById: aliceId,
        setAt: now,
      });
      await db()
        .insert(agentListens)
        .values({ personId: quillId, source: "slack", place: "C0001", setAt: now });
      await db()
        .insert(agentWriters)
        .values({ personId: quillId, source: "slack", writer: "U0GUEST", how: "off", setAt: now });
      await db()
        .insert(agentSettings)
        .values({ personId: quillId, settings: { driver: "codex" }, revision: 1, updatedAt: now })
        .onConflictDoUpdate({
          target: agentSettings.personId,
          set: { settings: { driver: "codex" } },
        });
      await db()
        .insert(agentInvitations)
        .values({
          personId: quillId,
          codeHash: "0".repeat(64),
          createdById: aliceId,
          expiresAt: new Date(now.getTime() + DAY),
        });
      await db().insert(agentSecretApprovals).values({
        personId: quillId,
        name: QUILL.secret,
        host: "accounts.example",
        within: "example.com",
        approvedById: aliceId,
        createdAt: now,
      });
      // A picture a supervisor sent with what they told it.
      await db()
        .insert(agentSignalFiles)
        .values({
          personId: quillId,
          number: 1,
          name: "qb-signal-picture.png",
          size: 3,
          contentType: "image/png",
          sha256: "1".repeat(64),
        });
      await db()
        .insert(notifications)
        .values({
          workspaceId,
          personId: aliceId,
          aboutId: quillId,
          eventId: (await db().select({ id: events.id }).from(events).limit(1))[0]?.id ?? 0,
          kind: NOTIFICATION_KINDS[0],
          createdAt: now,
        });

      // March and April are put away, their tables detached and still there; March's are then
      // moved out of the database, as whoever keeps it may.
      expect(
        await putAwayMonths(h.database, { before: new Date(clock.now().getTime() - 30 * DAY) }),
      ).toEqual(["2031-03", "2031-04"]);
      for (const table of ["events", "files", "blobs"]) {
        await raw(`alter table transcript.${table}_2031_03 set schema public`);
        await raw(`alter table public.${table}_2031_03 rename to moved_${table}_2031_03`);
      }

      const before = await rowsNaming(quillId);
      for (const key of before.keys()) {
        filled.add(key);
      }
      const known = new Set<string>([...STAYS, ...GOES, ...UNDECLARED]);
      const moved = (key: string) => key.startsWith("public.moved_");
      expect([...before.keys()].filter((key) => !known.has(key) && !moved(key))).toEqual([]);
      const said = await columnsSaying(Object.values(QUILL));
      for (const word of Object.values(QUILL)) {
        expect(
          said.some((one) => one.endsWith(`: ${word}`)),
          word,
        ).toBe(true);
      }
      // Among it what the console wrote of it to the account it reports to, in the words and
      // under the key.
      const toNoor = await db()
        .select({ key: agentSignals.key, text: agentSignals.text })
        .from(agentSignals)
        .where(
          and(eq(agentSignals.personId, noorId), eq(agentSignals.key, `agent:${QUILL.handle}`)),
        );
      expect(toNoor.length).toBeGreaterThan(0);
      expect(toNoor[0]?.text).toContain(`@${QUILL.handle}`);
    },
    LONG,
  );

  it(
    "goes with its conversation records, and says which months were not there to reach",
    async () => {
      await letGo(alice, quillId);
      const noorBefore = {
        april: await counted("events_2031_04", `person_id = '${noorId}'`),
        june: await counted("events", `person_id = '${noorId}'`),
      };
      const erased = await sendAs(
        restErasedSchema,
        alice,
        "POST",
        `${REST_ROUTES.people}/${quillId}/erase`,
      );
      expect(erased.person).toMatchObject({
        id: quillId,
        kind: "agent",
        login: ERASED_LOGIN,
        name: null,
        handle: null,
        avatarParts: null,
        title: null,
        managerId: null,
        erased: true,
      });
      expect(erased.person.invited).toBeUndefined();
      expect(erased.monthsAway).toEqual(["2031-03"]);
      // No session is left, of any month; the month put away is reached where it lies, and what
      // another account said there is as it was.
      expect(await sessionsOf(quillId)).toEqual([]);
      expect(await counted("events_2031_04", `person_id = '${quillId}'`)).toBe(0);
      expect(await counted("files_2031_04", `person_id = '${quillId}'`)).toBe(0);
      expect(await counted("events", `person_id = '${quillId}'`)).toBe(0);
      expect(await counted("files", `person_id = '${quillId}'`)).toBe(0);
      expect(await counted("events_2031_04", `person_id = '${noorId}'`)).toBe(noorBefore.april);
      expect(await counted("events", `person_id = '${noorId}'`)).toBe(noorBefore.june);
      // The bytes both said stay, once a month; what Quill alone said, and its picture, are gone.
      expect(await counted("blobs_2031_04")).toBe(1);
      expect(await counted("blobs")).toBe(1);
      expect((await sessionsOf(noorId)).map((session) => session.month)).toEqual([
        "2031-04",
        "2031-06",
      ]);
    },
    LONG,
  );

  it(
    "leaves nothing that says what it was, and every other session holding to its chain",
    async () => {
      // But in the month moved out of the database, which the erasure said it could not reach.
      const said = (await columnsSaying(Object.values(QUILL))).filter(
        (one) => !one.startsWith("public.moved_"),
      );
      expect(said).toEqual([]);
      const after = await rowsNaming(quillId);
      for (const key of GOES) {
        expect(after.get(key) ?? 0, key).toBe(0);
      }
      for (const key of UNDECLARED) {
        expect(after.get(key) ?? 0, key).toBe(0);
      }
      // April is brought back, and `verify` holds both months of the other account.
      for (const table of ["events", "files", "blobs"]) {
        await raw(
          `alter table transcript.${table} attach partition transcript.${table}_2031_04 for values in ('2031-04')`,
        );
      }
      expect([...(await attachedMonths(h.database))].sort()).toEqual(["2031-04", "2031-06"]);
      const check = await checkTranscript(h.database);
      expect(check.broken).toEqual([]);
      expect(check).toMatchObject({ sessions: 2, events: 4, unchained: 0 });
    },
    LONG,
  );

  it("has no page, and keeps its handle from any later account", async () => {
    expect((await get(alice, agentPath(QUILL.handle))).status).toBe(404);
    const [left] = await db().select().from(people).where(eq(people.id, quillId));
    expect(left).toMatchObject({ handle: null, erasedHandle: handleDigest(QUILL.handle) });
    const again = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-wren",
      handle: QUILL.handle,
      name: "Another",
    });
    expect(await errorOf(again)).toBe("agent.handle_taken");
  });
});

describe("what the two erasures covered", () => {
  it("is every column that goes: each held something of one of them before", () => {
    expect([...GOES, ...UNDECLARED].filter((key) => !filled.has(key))).toEqual([]);
  });
});

describe("who erases whom (ADR-0180, ADR-0352)", () => {
  // Otis administers and is an agent account. It reports to Gus, Gus to Eli, who administers
  // too; Dana administers out of the line. Wren reports to Otis, and Pax to Wren.
  let otis: string;
  let ids: Record<"otis" | "gus" | "eli" | "dana" | "wren" | "pax" | "juno", string>;

  beforeAll(async () => {
    const gus = await h.signIn("gus");
    const eli = await h.signIn("eli");
    const dana = await h.signIn("dana");
    const gusId = await idOf(gus);
    const eliId = await idOf(eli);
    const otisId = await makeAgent(alice, {
      login: "acme-otis",
      handle: "otis",
      name: "Otis",
      managerId: gusId,
    });
    const wrenId = await makeAgent(alice, {
      login: "acme-wren",
      handle: "wren",
      name: "Wren",
      managerId: otisId,
    });
    const paxId = await makeAgent(alice, {
      login: "acme-pax",
      handle: "pax",
      name: "Pax",
      managerId: wrenId,
    });
    const [noor] = await db()
      .select({ id: people.id })
      .from(people)
      .where(eq(people.handle, "noor"));
    const patch = (id: string, body: unknown) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, body);
    expect((await patch(gusId, { managerId: eliId })).status).toBe(200);
    expect((await patch(eliId, { role: "admin" })).status).toBe(200);
    expect((await patch(otisId, { role: "admin" })).status).toBe(200);
    otis = await h.signIn("acme-otis");
    ids = {
      otis: otisId,
      gus: gusId,
      eli: eliId,
      dana: await idOf(dana),
      wren: wrenId,
      pax: paxId,
      juno: noor?.id ?? "",
    };
  });

  it("is nobody's to do who administers nothing, and nobody's of themselves", async () => {
    expect((await erase(bob, ids.gus)).status).toBe(403);
    expect((await erase(alice, aliceId)).status).toBe(403);
    expect((await erase(otis, ids.otis)).status).toBe(403);
    expect((await erase("", ids.gus)).status).toBe(401);
    expect(await errorOf(await erase(alice, "0193a2b4-0000-7000-8000-000000000000"))).toBe(
      "person.not_found",
    );
    expect(await errorOf(await erase(alice, "nobody"))).toBe("person.not_found");
  });

  it("never reaches the last person who administers: they cannot be let go, and one who is in is not erased", async () => {
    // Only Alice is left a person who administers once Dana and Eli are members.
    const patch = (id: string, body: unknown) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, body);
    expect((await patch(ids.dana, { role: "member" })).status).toBe(200);
    expect((await patch(ids.eli, { role: "member" })).status).toBe(200);
    expect(await errorOf(await patch(aliceId, { status: "deactivated" }))).toBe(
      "person.last_admin",
    );
    // Otis administers too, and erases no administrator who is in.
    expect(await errorOf(await erase(otis, aliceId))).toBe("auth.forbidden");
    expect((await patch(ids.dana, { role: "admin" })).status).toBe(200);
    expect((await patch(ids.eli, { role: "admin" })).status).toBe(200);
  });

  it("is refused to an account that administers of its manager", async () => {
    await letGo(alice, ids.gus);
    expect(await errorOf(await erase(otis, ids.gus))).toBe("auth.forbidden");
  });

  it("is refused to it of its manager's manager, an administrator in its line", async () => {
    await letGo(alice, ids.eli);
    expect(await errorOf(await erase(otis, ids.eli))).toBe("auth.forbidden");
  });

  it("is refused to it of an administrator out of its line, who supervises it as every administrator does", async () => {
    await letGo(alice, ids.dana);
    expect(await errorOf(await erase(otis, ids.dana))).toBe("auth.forbidden");
  });

  it("is its to do of its report and of its report's report", async () => {
    await letGo(alice, ids.pax);
    await letGo(alice, ids.wren);
    expect((await erase(otis, ids.pax)).status).toBe(200);
    expect((await erase(otis, ids.wren)).status).toBe(200);
  });

  it("is its to do of another account, as any administrator's", async () => {
    await letGo(alice, ids.juno);
    expect((await erase(otis, ids.juno)).status).toBe(200);
  });

  it("is a person's who administers of everyone who is out, whoever they were", async () => {
    for (const id of [ids.gus, ids.eli, ids.dana]) {
      expect((await erase(alice, id)).status, id).toBe(200);
    }
    // Otis reported to Gus, whose row is left and names nobody: its line ends there.
    const [left] = await db()
      .select({ managerId: people.managerId })
      .from(people)
      .where(eq(people.id, ids.otis));
    expect(left?.managerId).toBe(ids.gus);
  });
});
