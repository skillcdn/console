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
import { and, asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { createSecrets } from "./auth/secrets.js";
import { drizzleOf } from "./db/client.js";
import { makeInvitation } from "./db/queries/agent-invitations.js";
import { keepReport } from "./db/queries/agent-reports.js";
import { sendSignal } from "./db/queries/agent-runners.js";
import { setSecret } from "./db/queries/agent-secrets.js";
import { changeSettings } from "./db/queries/agent-settings.js";
import { keepOwnWake } from "./db/queries/agent-wakes.js";
import { approveConnectRequest } from "./db/queries/connect.js";
import { erasePerson } from "./db/queries/erasure.js";
import { setFollow } from "./db/queries/notifications.js";
import { startPackConnect } from "./db/queries/pack-connects.js";
import { closePackNote, leavePackNote } from "./db/queries/pack-notes.js";
import { findPerson } from "./db/queries/people.js";
import { recordPluginCommand } from "./db/queries/plugins.js";
import { createSession } from "./db/queries/sessions.js";
import {
  agentSecretOffers,
  agentSignals,
  comments,
  events,
  people,
  runs,
  tasks,
  tokens,
  workspaces,
} from "./db/schema.js";
import { MemberOutError } from "./errors.js";
import { RecordStore } from "./plugins/records.js";
import { apiOf, bearer, boardOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { heldRequest } from "./testing/held-request.js";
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
const accountOf = async (id: string) => {
  const found = await findPerson(h.database, workspaceId, id);
  if (found === undefined) {
    throw new Error("the account was not found");
  }
  return found;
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
      // `@dana` may be Dana's: the words stay, and so do a command's arguments.
      expect(await signalsTo(mira)).toEqual(before);
      expect(await argued()).toEqual({ person: "dana", many: ["@Dana", "bob"] });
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
      const tell = async (key: string, text: string) =>
        sendSignal(h.database, {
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

  it("is whoever's came in under it since, where a message was written after they were erased", async () => {
    const reader = await accountOf(
      await makeAgent(alice, { login: "acme-pia", handle: "reader", name: "Reader" }),
    );
    const ivoId = await idOf(await h.signIn("acme-ivo"));
    const text = "@acme-ivo offers you a secret.";
    const tell = async (names: readonly string[], now: Date) =>
      sendSignal(h.database, {
        account: reader,
        kind: "tell",
        by: undefined,
        source: "console",
        key: undefined,
        text,
        names,
        set: undefined,
        now,
      });
    const now = clock.now();
    await tell([ivoId], now);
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
    await tell([laterId], new Date(now.getTime() + 2 * 60_000));
    expect((await eraseWhole(ivoId)).namesLeft).toBe(false);
    expect((await signalsTo(reader.id)).map((one) => one.text).slice(-2)).toEqual([
      `${ERASED_LOGIN} offers you a secret.`,
      text,
    ]);
  });

  it("is answered as left where a message of the console's alone says it", async () => {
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
      names: [id],
      set: undefined,
      now: clock.now(),
    });
    expect((await erase(id)).namesLeft).toBe(true);
    expect((await signalsTo(readerId)).at(-1)?.text).toBe(text);
    // And of the one who is called so now, nobody else is: what it says goes, and none is left.
    expect((await erase(namesake)).namesLeft).toBe(false);
    expect((await signalsTo(readerId)).at(-1)?.text).toBe(`${ERASED_LOGIN} offers you a secret.`);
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
          setSecret(h.database, createSecrets("a secret of this test, long enough to be one"), {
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
      };
      await erase(id);
      const written: string[] = [];
      for (const [name, write] of Object.entries(writes)) {
        const refusal = await write().then(
          () => undefined,
          (error: unknown) => error,
        );
        if (!(refusal instanceof MemberOutError)) {
          written.push(name);
        }
      }
      expect(written).toEqual([]);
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
        names: [bobId],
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
