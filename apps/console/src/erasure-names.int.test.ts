import {
  agentPath,
  ERASED_AGENT,
  ERASED_LOGIN,
  projectPath,
  REST_ROUTES,
  restErasedSchema,
  restRunSchema,
  restTaskSchema,
} from "@skillcdn/console/api";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { createSecrets } from "./auth/secrets.js";
import { drizzleOf } from "./db/client.js";
import { makeEnvironment } from "./db/queries/agent-environments.js";
import { makeInvitation } from "./db/queries/agent-invitations.js";
import { sayListens } from "./db/queries/agent-listens.js";
import { askMove, sayPrepared } from "./db/queries/agent-moves.js";
import { keepReport } from "./db/queries/agent-reports.js";
import { calledInWords, sendSignal } from "./db/queries/agent-runners.js";
import { offerSecret } from "./db/queries/agent-secret-offers.js";
import { setSecret } from "./db/queries/agent-secrets.js";
import { changeSettings } from "./db/queries/agent-settings.js";
import { keepOwnWake } from "./db/queries/agent-wakes.js";
import { recordAgentAccounts } from "./db/queries/agents.js";
import { approveConnectRequest } from "./db/queries/connect.js";
import { erasePerson } from "./db/queries/erasure.js";
import { beginHosted, sayHosted, takeRunnerLeft } from "./db/queries/hosting.js";
import { putMessengerAccount } from "./db/queries/messenger-accounts.js";
import { makeNotification, setFollow } from "./db/queries/notifications.js";
import {
  closeNoticeFor,
  noteJoined,
  type OwnNotice,
  tellOwnNotices,
} from "./db/queries/own-notices.js";
import { startPackConnect } from "./db/queries/pack-connects.js";
import { closePackNote, leavePackNote } from "./db/queries/pack-notes.js";
import { findPerson, updatePersonStatus } from "./db/queries/people.js";
import { settleNotice, showNoticeTo, tellOfNotice } from "./db/queries/plugin-notices.js";
import { addGrant, recordPluginCommand } from "./db/queries/plugins.js";
import {
  answerLinking,
  beginLinking,
  linkSignIn,
  unlinkSignIn,
} from "./db/queries/product-sign-ins.js";
import { addMember, createProject, updateMember } from "./db/queries/projects.js";
import { createSession } from "./db/queries/sessions.js";
import { addTeamMember, createTeam } from "./db/queries/teams.js";
import { createToken } from "./db/queries/tokens.js";
import {
  agentSecretOffers,
  agentSignals,
  comments,
  events,
  people,
  pluginInstalls,
  projects,
  runs,
  tasks,
  tokens,
  workspaces,
} from "./db/schema.js";
import { DomainError, MemberOutError } from "./errors.js";
import { RecordStore } from "./plugins/records.js";
import { apiOf, bearer, boardOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { heldRequest } from "./testing/held-request.js";
import { HELD, tablesKept } from "./testing/kept-writers.js";
import { tinyPng } from "./testing/picture-bytes.js";

// Whose name it is that an erasure takes out (ADR-0352): a name another member carries too, the
// agents on the two sides of a run that somebody else ended or took over, and what a request
// under way would still have written under a name. On a database of its own.

const LONG = 120_000;
const clock = { now: () => new Date() };
const h = boardOf(process.env.TEST_DATABASE_URL, {
  clock,
  providers: [createFixtureProvider()],
  admins: ["alice"],
  listed: [
    "alice",
    "bob",
    "carol",
    "dana",
    "eli",
    "gus",
    "acme-mira",
    "acme-juno",
    "acme-otis",
    "acme-wren",
    "acme-late",
    "acme-solo",
    "acme-tardy",
    "acme-pia",
    "acme-ivo",
    "acme-tess",
    "acme-kit",
    "acme-lou",
    "solo",
  ],
});
const { send, sendAs, idOf, tokenOf, makeAgent } = apiOf(h);
const IN = projectPath("web");
const { createTask } = workIn(h, IN);
const db = () => drizzleOf(h.database);

let alice: string;
let aliceId: string;
let workspaceId: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
  aliceId = await idOf(alice);
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
  workspaceId = workspace?.id ?? "";
});

const change = async (id: string, body: unknown) => {
  const changed = await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, body);
  expect(changed.status, JSON.stringify(body)).toBe(200);
};
/** Asks for the erasure of a member who is out, for as long as the console answers that it is going. */
const eraseWhole = async (id: string) => {
  for (;;) {
    const answer = await sendAs(
      restErasedSchema,
      alice,
      "POST",
      `${REST_ROUTES.people}/${id}/erase`,
      { now: true },
    );
    if (answer.stands === "gone") {
      return answer;
    }
  }
};
/** Lets a member go and erases them. */
const erase = async (id: string) => {
  await change(id, { status: "deactivated" });
  return eraseWhole(id);
};
const signalsTo = async (id: string) =>
  db()
    .select({ key: agentSignals.key, text: agentSignals.text, agent: agentSignals.agent })
    .from(agentSignals)
    .where(eq(agentSignals.personId, id))
    .orderBy(asc(agentSignals.number));
/** Whom the last message to an account names, as it is kept beside it. */
const namesOfLast = async (id: string) => {
  const [last] = await db()
    .select({ names: agentSignals.names })
    .from(agentSignals)
    .where(eq(agentSignals.personId, id))
    .orderBy(desc(agentSignals.number))
    .limit(1);
  return last?.names;
};
/** Makes the last message to an account one of before the console kept whom a message names, or of a version before that runs beside. */
const asOfBefore = async (id: string) => {
  await db()
    .update(agentSignals)
    .set({ names: null })
    .where(
      sql`${agentSignals.personId} = ${id}::uuid and ${agentSignals.number} = (
        select max(o.number) from ${agentSignals} as o where o.person_id = ${id}::uuid
      )`,
    );
};
const accountOf = async (id: string) => {
  const found = await findPerson(h.database, workspaceId, id);
  if (found === undefined) {
    throw new Error("the account was not found");
  }
  return found;
};
/** Which columns of the tables an erasure empties say the member in some row, as `<table>.<column>`. */
const keptFor = async (id: string): Promise<string[]> => {
  const tables = tablesKept().map((name) =>
    name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
  );
  const columns = await db().execute<{ of: string; at: string }>(sql`
    select c.conrelid::regclass::text as of, a.attname as at
    from pg_constraint as c join pg_attribute as a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.contype = 'f' and c.confrelid = 'people'::regclass
    order by 1, 2`);
  const known = new Set(columns.rows.map((one) => one.of));
  expect(tables.filter((table) => !known.has(table))).toEqual([]);
  const said: string[] = [];
  for (const { of, at } of columns.rows.filter((one) => tables.includes(one.of))) {
    const rows = await db().execute(
      sql`select 1 from ${sql.identifier(of)} where ${sql.identifier(at)} = ${id}::uuid limit 1`,
    );
    said.push(...(rows.rows.length > 0 ? [`${of}.${at}`] : []));
  }
  return said;
};
/** A plugin's command as the feed keeps it, with the arguments it was asked with; answers how to read them again. */
const commandWith = async (args: Record<string, unknown>) => {
  await recordPluginCommand(h.database, {
    workspaceId,
    key: "hr",
    projectId: undefined,
    actor: { id: aliceId },
    command: "pause",
    outcome: "ok",
    durationMs: 2,
    args,
    now: clock.now(),
  });
  const [line] = await db()
    .select({ id: events.id })
    .from(events)
    .where(eq(events.kind, "plugin.command"))
    .orderBy(sql`${events.id} desc`)
    .limit(1);
  return async () => {
    const [now] = await db()
      .select({ data: events.data })
      .from(events)
      .where(eq(events.id, line?.id ?? 0));
    return now?.data.args;
  };
};

describe("a name another member carries too", () => {
  it(
    "is left as written where nothing says whose it is, and the answer says that some was",
    async () => {
      const mira = await makeAgent(alice, { login: "acme-mira", handle: "mira", name: "Mira" });
      await h.signIn("dana");
      const eli = await h.signIn("eli");
      const eliId = await idOf(eli);
      // The provider gave Eli the login Dana had, and the console has not seen Dana since.
      await db().update(people).set({ login: "Dana" }).where(eq(people.id, eliId));
      await change(eliId, { role: "admin" });
      const seeded = await send(eli, "PUT", agentPath("mira", "secrets", "api.key"), {
        value: "a value nobody reads",
      });
      expect(seeded.status).toBe(200);
      const argued = await commandWith({ person: "dana", many: ["@Dana", "bob"] });
      const before = await signalsTo(mira);
      expect(
        before.filter((signal) => /@dana, a supervisor of yours,/i.test(signal.text)),
      ).toHaveLength(1);

      expect((await erase(eliId)).namesLeft).toBe(true);
      // `@dana` may be Dana's in a command's arguments, which say nobody's id: they stay.
      expect(await argued()).toEqual({ person: "dana", many: ["@Dana", "bob"] });
      // The console's own message says by id that it was theirs, whoever else is called so.
      expect(await signalsTo(mira)).toEqual(
        before.map((signal) => ({
          ...signal,
          text: signal.text.replace("@Dana,", `${ERASED_LOGIN},`),
        })),
      );
      expect((await signalsTo(mira)).filter((signal) => /@dana/i.test(signal.text))).toEqual([]);
      // What says whose it is by id was theirs, and says nobody.
      const about = await db()
        .select({ data: events.data })
        .from(events)
        .where(sql`${events.data} ->> 'personId' = ${eliId} and ${events.data} ? 'login'`);
      expect(about.length).toBeGreaterThan(0);
      expect(about.map((line) => line.data.login)).toEqual(about.map(() => ERASED_LOGIN));
    },
    LONG,
  );

  it(
    "is left where it is one's handle and another's login, whichever of them is erased",
    async () => {
      const otis = await makeAgent(alice, { login: "acme-otis", handle: "otis", name: "Otis" });
      const gus = await h.signIn("gus");
      const gusId = await idOf(gus);
      // An account called as a person signs in.
      const account = await makeAgent(alice, { login: "acme-juno", handle: "gus", name: "Juno" });
      const offered = await send(gus, "POST", agentPath("otis", "secret-offers"), {
        name: "mail.password",
        value: "a value nobody reads",
        note: "for the mail",
      });
      expect(offered.status).toBe(201);
      // The console's own words of the account: their key says whose they are.
      const tell = async (key: string, text: string) => {
        await sendSignal(h.database, {
          account: await accountOf(otis),
          kind: "tell",
          by: undefined,
          source: "console",
          key,
          text,
          names: [],
          set: undefined,
          now: clock.now(),
        });
        await asOfBefore(otis);
      };
      await tell(
        "agent:gus",
        "The agent account @gus, which reports to you, failed: read it with `console agent gus`.",
      );
      const argued = await commandWith({ person: "gus", at: "@gus" });
      const lines = async (kind: string) =>
        (
          await db()
            .select({ data: events.data })
            .from(events)
            .where(eq(events.kind, kind))
            .orderBy(asc(events.id))
        ).map((line) => line.data);

      expect((await erase(account)).namesLeft).toBe(true);
      const told = await signalsTo(otis);
      // The offer is the person's, which its message says by id.
      expect(told.filter((one) => /@gus\b.* offers you a secret/.test(one.text))).toHaveLength(1);
      expect(told.at(-1)).toMatchObject({
        key: `agent:${ERASED_LOGIN}`,
        text: `The agent account ${ERASED_LOGIN}, which reports to you, failed: read it with \`console agent ${ERASED_LOGIN}\`.`,
      });
      expect(await argued()).toEqual({ person: "gus", at: "@gus" });
      expect((await lines("agent.created")).filter((data) => data.handle === "gus")).toEqual([]);

      // The other way: an account is called as the person who is erased signs in.
      const next = await makeAgent(alice, { login: "acme-wren", handle: "eli", name: "Wren" });
      await db().update(people).set({ login: "eli" }).where(eq(people.id, gusId));
      await tell("agent:eli", "The agent account @eli, which reports to you, failed.");
      const again = await commandWith({ at: "@eli" });
      expect((await erase(gusId)).namesLeft).toBe(true);
      expect((await signalsTo(otis)).at(-1)).toMatchObject({
        key: "agent:eli",
        text: "The agent account @eli, which reports to you, failed.",
      });
      expect(await again()).toEqual({ at: "@eli" });
      const [still] = await db()
        .select({ handle: people.handle })
        .from(people)
        .where(eq(people.id, next));
      expect(still?.handle).toBe("eli");
    },
    LONG,
  );

  it(
    "is the erased account's in the line of a changed setting, which says by id whose it is",
    async () => {
      const nell = await makeAgent(alice, { login: "nell", handle: "nell", name: "Nell" });
      const other = await makeAgent(alice, { login: "acme-nell", handle: "nelly", name: "Nelly" });
      // The provider gave another account the login, which is this one's handle too: it does so of
      // an account that signed in, whose row is bound to it.
      await db()
        .update(people)
        .set({ login: "Nell", hostAccountId: "4471" })
        .where(eq(people.id, other));
      for (const handle of ["nell", "nelly"]) {
        const set = await send(alice, "PATCH", agentPath(handle, "settings"), {
          settings: { driver: "codex" },
        });
        expect(set.status, await set.clone().text()).toBe(200);
      }
      await erase(nell);
      const lines = await db()
        .select({ data: events.data })
        .from(events)
        .where(
          sql`${events.kind} = 'person.updated' and ${events.data} -> 'fields' = '["settings"]'::jsonb`,
        )
        .orderBy(asc(events.id));
      expect(lines.map((line) => line.data)).toEqual([
        { login: ERASED_LOGIN, personId: nell, fields: ["settings"] },
        { login: "Nell", handle: "nelly", personId: other, fields: ["settings"] },
      ]);
    },
    LONG,
  );

  it("is told apart by the id beside it, whoever has it by then and however soon", async () => {
    const reader = await accountOf(
      await makeAgent(alice, { login: "acme-pia", handle: "reader", name: "Reader" }),
    );
    const ivoId = await idOf(await h.signIn("acme-ivo"));
    const text = "@acme-ivo offers you a secret.";
    const tell = async (personId: string, now: Date) =>
      sendSignal(h.database, {
        account: reader,
        kind: "tell",
        by: undefined,
        source: "console",
        key: undefined,
        text,
        names: [calledInWords(await accountOf(personId))],
        set: undefined,
        now,
      });
    const now = clock.now();
    await tell(ivoId, now);
    // And one an older version wrote, which says of nobody whose name it is.
    await tell(ivoId, now);
    await asOfBefore(reader.id);
    await change(ivoId, { status: "deactivated" });
    // The first step alone, as where the worker takes the rest: they are erased, and whoever has
    // the login next comes in and offers the account a secret before the messages are read.
    await erasePerson(h.database, {
      workspaceId,
      actor: { id: aliceId },
      personId: ivoId,
      now,
    });
    const listed = await send(alice, "POST", REST_ROUTES.listings, {
      host: "gh",
      login: "acme-ivo",
    });
    expect(listed.status, await listed.clone().text()).toBe(201);
    const laterId = await idOf(await h.signIn("acme-ivo"));
    expect(laterId).not.toBe(ivoId);
    // The moment after, by the console's own clock: no time tells the two apart.
    await tell(laterId, new Date(now.getTime() + 1));
    // By an older version that still runs beside: only its time says it is of after.
    await tell(laterId, new Date(now.getTime() + 2 * 60_000));
    await asOfBefore(reader.id);
    expect((await eraseWhole(ivoId)).namesLeft).toBe(false);
    const gone = `${ERASED_LOGIN} offers you a secret.`;
    const texts = async () => (await signalsTo(reader.id)).map((one) => one.text).slice(-4);
    expect(await texts()).toEqual([gone, gone, text, text]);
    // And theirs goes with them; the last says it is of a time that is still to come.
    expect((await erase(laterId)).namesLeft).toBe(false);
    expect(await texts()).toEqual([gone, gone, gone, text]);
  });

  it("goes as it was called in the message, in the console's own lines and in no other", async () => {
    const readerId = await makeAgent(alice, { login: "acme-kit", handle: "kit", name: "Kit" });
    const tess = await h.signIn("acme-tess");
    const tessId = await idOf(tess);
    await change(tessId, { role: "admin" });
    const offered = await send(tess, "POST", agentPath("kit", "secret-offers"), {
      name: "mail.password",
      value: "a value nobody reads",
      note: "Ask @acme-tess where it is from.",
    });
    expect(offered.status, await offered.clone().text()).toBe(201);
    const said = (await signalsTo(readerId)).at(-1)?.text ?? "";
    expect(said).toMatch(/^# @acme-tess offers you a secret/);
    expect(await namesOfLast(readerId)).toEqual([{ id: tessId, as: "acme-tess" }]);
    // Whom the words name is the erasure's to know: no route answers it.
    const listed = await send(alice, "GET", agentPath("kit", "signals"));
    expect(listed.status).toBe(200);
    const { items } = (await listed.json()) as { items: Record<string, unknown>[] };
    expect(items.some((one) => one.text === said)).toBe(true);
    expect(items.filter((one) => "names" in one)).toEqual([]);
    // Their provider renamed them since: what the message calls them is what goes.
    await db().update(people).set({ login: "tess-of-acme" }).where(eq(people.id, tessId));
    expect((await erase(tessId)).namesLeft).toBe(false);
    expect((await signalsTo(readerId)).at(-1)?.text).toBe(
      said.replace("# @acme-tess offers", `# ${ERASED_LOGIN} offers`),
    );
    expect(said).toContain("> Ask @acme-tess where it is from.");
    expect(await namesOfLast(readerId)).toEqual([]);
  });

  it("goes from a message about an account, and from its key, by the id beside it", async () => {
    const readerId = await makeAgent(alice, { login: "acme-lou", handle: "lou", name: "Lou" });
    const about = await accountOf(
      await makeAgent(alice, { login: "acme-moe", handle: "moe-2", name: "Moe" }),
    );
    await sendSignal(h.database, {
      account: await accountOf(readerId),
      kind: "wake",
      by: undefined,
      source: "board",
      key: "agent:moe-2",
      text: "The agent account @moe-2 failed, not @moe-22 nor moe-2b. See: console agent moe-2",
      names: [calledInWords(about), calledInWords(await accountOf(readerId))],
      set: undefined,
      now: clock.now(),
    });
    expect((await erase(about.id)).namesLeft).toBe(false);
    expect((await signalsTo(readerId)).at(-1)).toMatchObject({
      key: `agent:${ERASED_LOGIN}`,
      text: `The agent account ${ERASED_LOGIN} failed, not @moe-22 nor moe-2b. See: console agent ${ERASED_LOGIN}`,
    });
    expect(await namesOfLast(readerId)).toEqual([{ id: readerId, as: "lou" }]);
  });

  it("goes where the console calls them, and not from a word that is spelled the same", async () => {
    const readerId = await makeAgent(alice, { login: "acme-ann", handle: "ann", name: "Ann" });
    const by = await accountOf(
      await makeAgent(alice, { login: "acme-mail", handle: "mail", name: "Mail" }),
    );
    await sendSignal(h.database, {
      account: await accountOf(readerId),
      kind: "tell",
      by: undefined,
      source: "console",
      key: undefined,
      text: "@mail offers you a secret, mail.password. Its note: for mail.",
      names: [calledInWords(by)],
      set: undefined,
      now: clock.now(),
    });
    expect((await erase(by.id)).namesLeft).toBe(false);
    expect((await signalsTo(readerId)).at(-1)?.text).toBe(
      `${ERASED_LOGIN} offers you a secret, mail.password. Its note: for mail.`,
    );
  });

  it("is answered as left where a message of before alone says it", async () => {
    const namesake = await makeAgent(alice, { login: "solo", handle: "namesake", name: "Two" });
    const id = await makeAgent(alice, { login: "acme-solo", handle: "solo", name: "Solo" });
    const readerId = await makeAgent(alice, { login: "acme-late", handle: "late", name: "Late" });
    const text = "@solo offers you a secret.";
    await sendSignal(h.database, {
      account: await accountOf(readerId),
      kind: "tell",
      by: undefined,
      source: "console",
      key: undefined,
      text,
      names: [],
      set: undefined,
      now: clock.now(),
    });
    await asOfBefore(readerId);
    expect((await erase(id)).namesLeft).toBe(true);
    expect((await signalsTo(readerId)).at(-1)?.text).toBe(text);
    // And of the one who is called so now, nobody else is: what it says goes, and none is left.
    expect((await erase(namesake)).namesLeft).toBe(false);
    expect((await signalsTo(readerId)).at(-1)?.text).toBe(`${ERASED_LOGIN} offers you a secret.`);
  });

  it("is not answered as left where a message after the erasure alone says it, which is the other's", async () => {
    const other = await makeAgent(alice, { login: "acme-bea", handle: "acme-cyd", name: "Bea" });
    const id = await makeAgent(alice, { login: "acme-cyd", handle: "cyd", name: "Cyd" });
    const readerId = await makeAgent(alice, { login: "acme-dov", handle: "dov", name: "Dov" });
    const text = "@acme-cyd offers you a secret.";
    await sendSignal(h.database, {
      account: await accountOf(readerId),
      kind: "tell",
      by: undefined,
      source: "console",
      key: undefined,
      text,
      names: [],
      set: undefined,
      now: clock.now(),
    });
    // As a version that kept no names beside a message wrote it, an hour after they were erased.
    await asOfBefore(readerId);
    await db()
      .update(agentSignals)
      .set({ createdAt: new Date(clock.now().getTime() + 3_600_000) })
      .where(eq(agentSignals.personId, readerId));
    expect((await erase(id)).namesLeft).toBe(false);
    expect((await signalsTo(readerId)).at(-1)?.text).toBe(text);
    expect(await accountOf(other)).toMatchObject({ handle: "acme-cyd" });
  });
});

describe("the agents of a run that somebody else ended or took over", () => {
  it(
    "are told by whose run it was: the member's goes, and the other's stays",
    async () => {
      const carol = await h.signIn("carol");
      const carolId = await idOf(carol);
      const hers = bearer(await tokenOf(carol, "carol-laptop-5521"));
      const mine = bearer(await tokenOf(alice, "alice-laptop-8834"));
      const begin = async (as: Record<string, string>, taskId: string) =>
        (await sendAs(restRunSchema, as, "POST", `${IN}/runs`, { taskId }, 201)).id;
      const titled = (title: string) => createTask(alice, { title, state: "ready" });
      // Given up by the project's owner; taken over by another's agent; and one taken over by theirs.
      const ended = await titled("Ended by its project's owner");
      const endedRun = await begin(hers, ended.id);
      expect(
        (await send(alice, "POST", `${IN}/runs/${endedRun}/end`, { status: "abandoned" })).status,
      ).toBe(200);
      const lost = await titled("Taken over from them");
      const lostRun = await begin(hers, lost.id);
      await begin(mine, lost.id);
      const taken = await titled("Taken over by them");
      const takenRun = await begin(mine, taken.id);
      await begin(hers, taken.id);
      const summaryOf = async (id: string) =>
        (await db().select({ summary: runs.summary }).from(runs).where(eq(runs.id, id)))[0]
          ?.summary;
      // A run that is taken over names nobody, which 0.8 wrote who took it into.
      expect([await summaryOf(lostRun), await summaryOf(takenRun)]).toEqual([
        "Taken over.",
        "Taken over.",
      ]);
      await db()
        .update(runs)
        .set({ summary: "Taken over by alice-laptop-8834." })
        .where(eq(runs.id, lostRun));
      await db()
        .update(runs)
        .set({ summary: "Taken over by carol-laptop-5521." })
        .where(eq(runs.id, takenRun));

      expect((await erase(carolId)).namesLeft).toBe(false);
      const said = async (run: string) =>
        (
          await db()
            .select({ kind: events.kind, agent: events.agent, data: events.data })
            .from(events)
            .where(
              and(eq(events.runId, run), sql`${events.kind} in ('run.ended', 'run.taken_over')`),
            )
        ).map((line) => [line.kind, line.agent, line.data.agent]);
      expect(await said(endedRun)).toEqual([["run.ended", null, ERASED_AGENT]]);
      expect(await said(lostRun)).toEqual([["run.taken_over", "alice-laptop-8834", ERASED_AGENT]]);
      expect(await said(takenRun)).toEqual([["run.taken_over", ERASED_AGENT, "alice-laptop-8834"]]);
      expect(await summaryOf(lostRun)).toBe("Taken over by alice-laptop-8834.");
      expect(await summaryOf(takenRun)).toBe("Taken over.");
      // And no line anywhere says the one, while the other's own lines are as they were.
      const saying = async (word: string) =>
        db()
          .select({ id: events.id })
          .from(events)
          .where(sql`strpos(coalesce(${events.agent}, '') || ${events.data}::text, ${word}) > 0`);
      expect(await saying("carol-laptop-5521")).toEqual([]);
      expect((await saying("alice-laptop-8834")).length).toBeGreaterThanOrEqual(5);
    },
    LONG,
  );
});

describe("a request under way while its member is erased", () => {
  const sending = (as: Record<string, string>, path: string, value: unknown) =>
    heldRequest((at, init) => h.request(at, init), "POST", path, as, value);

  it(
    "leaves no comment, task, token or offer of theirs, and no line",
    async () => {
      const bob = await h.signIn("bob");
      const bobId = await idOf(bob);
      const token = bearer(await tokenOf(bob, "bob-laptop-1177"));
      const pages = { cookie: bob, origin: h.origin };
      const task = await createTask(alice, { title: "Written about" });
      const under = [
        sending(token, `${IN}/tasks/${task.number}/comments`, { body: "Too late." }),
        sending(token, `${IN}/tasks`, { title: "Too late as well" }),
        sending(pages, REST_ROUTES.tokens, { name: "bob-other-1178" }),
        sending(token, agentPath("mira", "secret-offers"), {
          name: "late.password",
          value: "a value nobody reads",
          note: "too late",
        }),
      ];
      // Each is let in before they are let go: the refusal is the writer's own.
      await Promise.all(under.map((one) => one.letIn));
      await erase(bobId);
      const [line] = await db()
        .select({ id: events.id })
        .from(events)
        .where(sql`${events.kind} = 'person.erased' and ${events.data} ->> 'personId' = ${bobId}`);
      for (const one of under) {
        one.release();
      }
      expect(await Promise.all(under.map(async (one) => (await one.answered).status))).toEqual([
        401, 401, 401, 401,
      ]);
      const left = await Promise.all([
        db().select().from(comments).where(eq(comments.authorId, bobId)),
        db().select().from(tasks).where(eq(tasks.title, "Too late as well")),
        db().select().from(tokens).where(eq(tokens.personId, bobId)),
        db().select().from(agentSecretOffers).where(eq(agentSecretOffers.offeredById, bobId)),
        db()
          .select()
          .from(events)
          .where(sql`${events.id} > ${line?.id ?? 0} and ${events.actorId} = ${bobId}::uuid`),
      ]);
      expect(left).toEqual([[], [], [], [], []]);
      // The task is what it was, and whoever is in writes there as before.
      const [kept] = await db().select().from(tasks).where(eq(tasks.id, task.id));
      expect(kept?.title).toBe("Written about");
      await sendAs(restTaskSchema, alice, "POST", `${IN}/tasks`, { title: "In time" }, 201);
    },
    LONG,
  );

  it(
    "is refused by each writer of a row that would be theirs, whichever it is",
    async () => {
      // An agent account, which has all of them to write: decided while it was in, written after.
      const id = await makeAgent(alice, { login: "acme-tardy", handle: "tardy", name: "Tardy" });
      const late = await accountOf(id);
      const other = await accountOf(aliceId);
      const task = await createTask(alice, { title: "Followed too late" });
      const now = clock.now();
      const later = new Date(now.getTime() + 60_000);
      const actor = { id, agent: "late-laptop-3301" };
      const mine = { id: aliceId };
      const secrets = createSecrets("a secret of this test, long enough to be one");
      const [project] = await db()
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.key, "web"));
      const projectId = project?.id ?? "";
      await createTeam(h.database, { workspaceId, actor: mine, key: "tardies", name: "Late", now });
      await db()
        .insert(pluginInstalls)
        .values({
          workspaceId,
          key: "late",
          packageName: "console-plugin-late",
          version: "1.0.0",
          state: "enabled",
          notices: { all: { "": { occasion: "", shownAt: now.toISOString() } } },
        });
      const notice = { workspaceId, plugin: "late" };
      const everything = { readable: sql`true`, visible: sql`true` };
      const records = new RecordStore({
        database: h.database,
        blobs: createPgBlobStore(h.database),
        clock,
        fileBytesAtMost: undefined,
      });
      const notes = {
        workspaceId,
        plugin: "late",
        collection: {
          name: "notes",
          indexes: [],
          search: [],
          owner: null,
          project: "none",
          read: [],
          readOwn: [],
          history: true,
          retention: null,
        },
      } as const;
      const writer = { personId: id, agent: actor.agent };
      const kept = await records.create(notes, { said: "In time" }, {}, writer);
      const file = await records.upload(workspaceId, "late", id, tinyPng(), "a.png", "image/png");
      const note = {
        workspaceId,
        actor,
        pack: undefined,
        path: undefined,
        body: "A skill lacks a step.",
        projectId: undefined,
        limit: 10,
        perHour: 10,
        reader: everything,
      };
      const { id: noteId } = await leavePackNote(h.database, { ...note, now });
      const writes: Readonly<Record<string, () => Promise<unknown>>> = {
        invitation: () =>
          makeInvitation(h.database, {
            account: other,
            by: actor,
            codeHash: "late",
            expiresAt: later,
            now,
          }),
        approval: () =>
          approveConnectRequest(h.database, {
            workspaceId,
            code: "LATE-CODE",
            personId: id,
            name: "late",
            tokenDays: undefined,
            now,
            limit: 1,
          }),
        follow: () =>
          setFollow(h.database, { taskId: task.id, personId: id, state: "following", now }),
        pack: () =>
          startPackConnect(h.database, {
            holder: { workspace: workspaceId },
            address: "https://skills.example.test/acme",
            code: "late",
            url: "https://skills.example.test/connect",
            sealedSecret: "sealed",
            intervalSeconds: 5,
            startedById: id,
            expiresAt: later,
            now,
          }),
        note: () => leavePackNote(h.database, { ...note, now }),
        "note closed": () =>
          closePackNote(h.database, {
            workspaceId,
            id: noteId,
            actor,
            reader: everything,
            keeps: true,
            state: "dropped",
            outcome: "",
            now,
          }),
        wake: () =>
          keepOwnWake(h.database, {
            account: late,
            key: "late",
            at: later,
            text: "Look again.",
            agent: actor.agent,
            most: 10,
            now,
          }),
        report: () =>
          keepReport(h.database, {
            account: id,
            key: "late",
            text: "{}",
            perHour: 10,
            now,
          }),
        // By a supervisor who is in: what is refused is the row, whoever asks for it.
        settings: () =>
          changeSettings(h.database, {
            account: late,
            actor: { id: aliceId },
            change: { conversation: "daily" },
            now,
          }),
        session: () =>
          createSession(h.database, {
            personId: id,
            tokenHash: "late",
            expiresAt: later,
            now,
            userAgent: null,
            from: { address: null, country: null, region: null, city: null },
            kind: "command",
          }),
        secret: () =>
          setSecret(h.database, secrets, {
            accountId: other.id,
            name: "late.key",
            value: "a value nobody reads",
            expiresOn: null,
            actor,
            seeded: true,
            limit: 10,
            now,
          }),
        record: () => records.create(notes, { said: "Too late" }, {}, writer),
        "record changed": () => records.update(notes, kept.id, { said: "Too late" }, {}, writer),
        "record's file": () => records.attachFile(notes, kept.id, file, {}, writer),
        upload: () => records.upload(workspaceId, "late", id, tinyPng(), "b.png", "image/png"),
        token: () =>
          createToken(h.database, {
            personId: id,
            name: "late",
            tokenHash: "late-token",
            expiresAt: later,
            now,
            limit: 10,
          }),
        project: () =>
          createProject(h.database, {
            workspaceId,
            actor,
            person: late,
            project: { key: "tardy", name: "Too late" },
            now,
          }),
        listens: () =>
          sayListens(h.database, {
            account: late,
            listens: [{ source: "chat", place: "T1/C1", off: true }],
            writers: [{ source: "chat", writer: "U1", how: "others" }],
            agent: actor.agent,
            conversations: 10,
            threads: 10,
            followed: 10,
            now,
          }),
        "accounts elsewhere": () =>
          recordAgentAccounts(h.database, {
            workspaceId,
            actor,
            account: late,
            accounts: { "mail.example": "tardy@mail.example" },
            limit: 10,
            now,
          }),
        // What another writes for the account, who is in: an environment, a sign-in of a product
        // and what leads to one, a secret, a message.
        environment: () =>
          makeEnvironment(h.database, {
            account: late,
            name: "Too late",
            tokenHash: "late-environment",
            expiresAt: later,
            by: other,
            now,
          }),
        "sign-in linked": () =>
          linkSignIn(h.database, secrets, {
            account: late,
            driver: "codex-cloud",
            form: "file",
            files: { "auth.json": "{}" },
            by: other,
            now,
          }),
        "sign-in unlinked": () =>
          unlinkSignIn(h.database, { account: late, driver: "codex-cloud", by: other, now }),
        "linking begun": () =>
          beginLinking(h.database, { account: late, driver: "claude-cloud", by: other, now }),
        // Kept for whoever begins it too: nothing but their own standing refuses it.
        "linking begun by them": () =>
          beginLinking(h.database, { account: other, driver: "claude-cloud", by: late, now }),
        "linking answered": () =>
          answerLinking(h.database, secrets, { account: late, by: other, code: "late", now }),
        "move asked": () =>
          askMove(h.database, {
            account: late,
            by: other,
            agent: undefined,
            to: "cloud",
            driver: "claude-cloud",
            hosts: true,
            now,
          }),
        // It goes with whoever asked for it: their own standing refuses it as well.
        "move asked by them": () =>
          askMove(h.database, {
            account: other,
            by: late,
            agent: undefined,
            to: "cloud",
            driver: "claude-cloud",
            hosts: true,
            now,
          }),
        "move prepared": () =>
          sayPrepared(h.database, {
            account: late,
            said: { brought: ["late"], stays: [], needs: [] },
            lacks: false,
            now,
          }),
        "secret given": () =>
          setSecret(h.database, secrets, {
            accountId: id,
            name: "late.key",
            value: "a value nobody reads",
            expiresOn: null,
            actor: mine,
            seeded: true,
            limit: 10,
            now,
          }),
        "secret offered": () =>
          offerSecret(h.database, secrets, {
            accountId: id,
            name: "late.key",
            value: "a value nobody reads",
            note: null,
            expiresOn: null,
            actor: mine,
            waiting: 10,
            byOne: 10,
            days: 7,
            kept: 10,
            now,
          }),
        message: () =>
          sendSignal(h.database, {
            account: late,
            kind: "tell",
            by: mine,
            source: "person",
            key: undefined,
            text: "Are you there?",
            names: [],
            set: undefined,
            now,
          }),
      };
      const own: OwnNotice = {
        key: "bound",
        item: "people",
        state: "stands",
        occasion: "near",
        closes: true,
        whom: "administrators",
        standing: { what: "near", tone: "warning" },
        to: [id],
        account: undefined,
      };
      // These find nobody there, and say so in words of their own, or nothing at all.
      const finds: Readonly<Record<string, () => Promise<unknown>>> = {
        "taken back in": () =>
          updatePersonStatus(h.database, {
            workspaceId,
            actor: mine,
            personId: id,
            status: "active",
            now,
          }),
        "hosted, begun": () =>
          beginHosted(h.database, {
            personId: id,
            instance: "late",
            tokenHash: "late-hosted",
            expiresAt: later,
            now,
          }),
        "hosted, said": () =>
          sayHosted(h.database, {
            personId: id,
            instance: "late",
            waits: undefined,
            rests: false,
            now,
          }),
        "hosted, left": () =>
          takeRunnerLeft(h.database, {
            personId: id,
            machine: { name: "a late box", os: "Linux", user: "late" },
            state: null,
            kept: {},
            now,
          }),
        "messenger account": () =>
          putMessengerAccount(h.database, {
            workspaceId,
            plugin: "late",
            messenger: "chat",
            team: "T1",
            account: "U1",
            personId: id,
            actor: undefined,
            loaded: ["late"],
            most: 10,
            now,
          }),
        team: () =>
          addTeamMember(h.database, {
            workspaceId,
            actor: mine,
            key: "tardies",
            personId: id,
            now,
          }),
        "project's member": () =>
          addMember(h.database, {
            workspaceId,
            projectId,
            actor: mine,
            personId: id,
            role: "owner",
            now,
          }),
        "project's owner": () =>
          updateMember(h.database, {
            workspaceId,
            projectId,
            actor: mine,
            personId: id,
            role: "owner",
            now,
          }),
        grant: () =>
          addGrant(h.database, {
            workspaceId,
            key: "late",
            role: "member",
            personId: id,
            everyone: false,
            actor: mine,
            now,
            boardProjectId: undefined,
          }),
        notification: async () => {
          const [event] = await db()
            .select({ id: events.id })
            .from(events)
            .orderBy(desc(events.id))
            .limit(1);
          return db().transaction((tx) =>
            makeNotification(tx, {
              workspaceId,
              personId: id,
              eventId: event?.id ?? 0,
              kind: "assigned",
              followed: false,
              woken: false,
              projectId: undefined,
              taskId: undefined,
              decisionId: undefined,
              aboutId: undefined,
              createdAt: now,
            }),
          );
        },
        "own notice closed": () => closeNoticeFor(h.database, late, [own], own, now),
        "own notice told": () =>
          tellOwnNotices(h.database, {
            workspaceId,
            keys: ["bound"],
            notices: [own],
            now,
            failed: (_, error) => {
              throw error;
            },
          }),
        // Kept for the administrators who are in, whoever came.
        "joining noted": () => noteJoined(h.database, { workspaceId, personId: actor.id, at: now }),
        "notice shown": () =>
          showNoticeTo(h.database, { ...notice, notice: "named" }, "", [id], { occasion: "" }, now),
        "notice settled": () =>
          settleNotice(h.database, { ...notice, notice: "all" }, [id], "closedAt", {}, now),
        "notice told": () =>
          tellOfNotice(
            h.database,
            { ...notice, notice: "all" },
            {
              personIds: [id],
              notice: { key: "all", name: { en: "Late" } },
              everyone: true,
              now,
            },
          ),
      };
      // Each place that writes a row kept for a member is asked here, or says why it needs not be.
      const asked = Object.values(HELD).flatMap((one) => ("asked" in one ? [one.asked] : []));
      expect(asked.filter((name) => !(name in writes) && !(name in finds))).toEqual([]);
      await erase(id);
      expect(await keptFor(id)).toEqual([]);
      const written: string[] = [];
      for (const [name, write] of Object.entries(writes)) {
        const refusal = await write().then(
          () => undefined,
          (error: unknown) => error,
        );
        if (!(refusal instanceof MemberOutError) || refusal.personId !== id || !refusal.erased) {
          written.push(name);
        }
      }
      for (const [name, write] of Object.entries(finds)) {
        await write().catch((error: unknown) => {
          // A refusal of the console's own, never a statement that failed.
          expect(error, name).toBeInstanceOf(DomainError);
        });
        const kept = await keptFor(id);
        if (kept.length > 0) {
          written.push(name);
        }
        // Taken away, so that the next is asked by what it writes itself.
        for (const [table = "", column = ""] of kept.map((one) => one.split("."))) {
          await db().execute(
            sql`delete from ${sql.identifier(table)} where ${sql.identifier(column)} = ${id}::uuid`,
          );
        }
      }
      expect(written).toEqual([]);
      expect(await keptFor(id)).toEqual([]);
      // The record is as it was, by a member nobody is told of and through an agent nobody is.
      expect((await records.get(notes, kept.id))?.data).toEqual({ said: "In time" });
    },
    LONG,
  );

  it("sends no account a word of the console's that calls them by name", async () => {
    const [bob] = await db()
      .select({ id: people.id })
      .from(people)
      .where(sql`${people.erasedAt} is not null and ${people.id} in (
        select (data ->> 'personId')::uuid from ${events} where kind = 'person.erased'
      )`)
      .limit(1);
    const bobId = bob?.id ?? "";
    const [mira] = await db()
      .select({ id: people.id })
      .from(people)
      .where(eq(people.handle, "mira"));
    const account = await accountOf(mira?.id ?? "");
    const before = await signalsTo(account.id);
    const word = {
      account,
      kind: "tell",
      key: undefined,
      set: undefined,
      now: clock.now(),
    } as const;
    // Put together before they were erased, and sent after: refused.
    await expect(
      sendSignal(h.database, {
        ...word,
        by: undefined,
        source: "console",
        text: "@bob put a secret in your store.",
        names: [{ id: bobId, as: "bob" }],
      }),
    ).rejects.toThrow(MemberOutError);
    // As is what they would have said themselves.
    await expect(
      sendSignal(h.database, {
        ...word,
        by: { id: bobId },
        source: "person",
        text: "Are you there?",
        names: [],
      }),
    ).rejects.toThrow(MemberOutError);
    expect(await signalsTo(account.id)).toEqual(before);
    // What the board tells of an act of theirs is told, and says no agent of theirs.
    await sendSignal(h.database, {
      ...word,
      by: { id: bobId, agent: "bob-laptop-1177" },
      source: "board",
      text: "A task was written.",
      names: [],
    });
    expect((await signalsTo(account.id)).at(-1)).toMatchObject({
      text: "A task was written.",
      agent: ERASED_AGENT,
    });
  });
});
