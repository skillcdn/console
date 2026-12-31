import { randomUUID } from "node:crypto";
import { agentPath, REST_ROUTES, restErrorSchema, restPersonSchema } from "@skillcdn/console/api";
import { asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { sayRole } from "./db/queries/hosting.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { agentSignals, comments, events, people, tasks, workspaces } from "./db/schema.js";
import { MemberOutError } from "./errors.js";
import { PluginBoard } from "./plugins/board.js";
import { type As, apiOf, bearer, boardOf, fromPages } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { heldRequest } from "./testing/held-request.js";
import { CONSOLE, callersOf } from "./testing/plugin-callers.js";

// A member who is out does nothing any more (ADR-0352), and what that leaves as it was: an
// administrator who takes themselves out, whoever writes to an account that was erased
// meanwhile, and what a plugin does of its own accord, which is recorded under the
// administrator who enabled it whether they are here or not. On a database of its own.

const LONG = 120_000;
const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice", "carol", "dana", "eli"],
  listed: ["alice", "bob", "carol", "dana", "eli", "acme-mira", "outed"],
});
const { get, send, idOf, commandOf, makeAgent } = apiOf(h);
const db = () => drizzleOf(h.database);
const SETTINGS = `${REST_ROUTES.notifications}/settings`;

let alice: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
});

const personAt = (id: string) => `${REST_ROUTES.people}/${id}`;
const letGo = async (id: string) => {
  const gone = await send(alice, "PATCH", personAt(id), { status: "deactivated" });
  expect(gone.status, await gone.clone().text()).toBe(200);
};
const erase = async (id: string) => {
  const erased = await send(alice, "POST", `${personAt(id)}/erase`, { now: true });
  expect(erased.status, await erased.clone().text()).toBe(200);
};
const statusOf = async (id: string) =>
  (await db().select({ status: people.status }).from(people).where(eq(people.id, id)))[0]?.status;
/** The lines of the feed about one member, by the kind and who did it. */
const linesAbout = async (id: string) =>
  db()
    .select({ kind: events.kind, actorId: events.actorId })
    .from(events)
    .where(sql`${events.data} ->> 'personId' = ${id}`)
    .orderBy(asc(events.id));
const headersOf = (as: As) => (typeof as === "string" ? fromPages(as) : { ...as });
const held = (as: As, method: string, path: string, value: unknown) =>
  heldRequest((at, init) => h.request(at, init), method, path, headersOf(as), value);
/** What a request that was let in is answered once its body is there. */
const answerOf = async (one: ReturnType<typeof held>) => {
  one.release();
  const answer = await one.answered;
  const read = restErrorSchema.safeParse(await answer.clone().json());
  return [answer.status, read.success ? read.data.error.code : undefined];
};

describe("an administrator who takes themselves out", () => {
  it("is out with the answer, whatever else the change says, and the board says who did it", async () => {
    const carol = await h.signIn("carol");
    const carolId = await idOf(carol);
    const out = await send(carol, "PATCH", personAt(carolId), {
      status: "deactivated",
      title: "Left in autumn",
    });
    expect(out.status, await out.clone().text()).toBe(200);
    expect(restPersonSchema.parse(await out.json())).toMatchObject({
      status: "deactivated",
      title: "Left in autumn",
    });
    expect((await linesAbout(carolId)).slice(-2)).toEqual([
      { kind: "person.updated", actorId: carolId },
      { kind: "person.deactivated", actorId: carolId },
    ]);
    expect((await get(carol, REST_ROUTES.people)).status).toBe(401);
  });

  it("does not take themselves back in by a request that was under way when they were let go", async () => {
    const eli = await h.signIn("eli");
    const eliId = await idOf(eli);
    const back = held(eli, "PATCH", personAt(eliId), { status: "active" });
    await back.letIn;
    await letGo(eliId);
    expect(await answerOf(back)).toEqual([403, "auth.deactivated"]);
    expect(await statusOf(eliId)).toBe("deactivated");
    expect((await linesAbout(eliId)).at(-1)?.kind).toBe("person.deactivated");
  });
});

describe("what a member keeps of their own", () => {
  it(
    "is refused as their next request is, where they were let go or erased meanwhile",
    async () => {
      const bob = await h.signIn("bob");
      const bobId = await idOf(bob);
      const changes = () => [
        held(bob, "PATCH", REST_ROUTES.me, { language: "ko" }),
        held(bob, "PATCH", REST_ROUTES.me, { home: null }),
        held(bob, "PUT", SETTINGS, { reset: true }),
      ];
      const kept = async () =>
        db()
          .select({ language: people.language, updatedAt: people.updatedAt })
          .from(people)
          .where(eq(people.id, bobId));
      const first = changes();
      await Promise.all(first.map((one) => one.letIn));
      const second = changes();
      await Promise.all(second.map((one) => one.letIn));
      await letGo(bobId);
      const before = await kept();
      for (const one of first) {
        expect(await answerOf(one)).toEqual([403, "auth.deactivated"]);
      }
      expect(await kept()).toEqual(before);
      await erase(bobId);
      for (const one of second) {
        expect(await answerOf(one)).toEqual([401, "auth.required"]);
      }
    },
    LONG,
  );
});

describe("whoever writes to an account that was erased meanwhile", () => {
  it(
    "is told that there is no such account, and stays signed in; the account itself is not",
    async () => {
      const miraId = await makeAgent(alice, { login: "acme-mira", handle: "mira", name: "Mira" });
      const mira = bearer(await commandOf(await h.signIn("acme-mira")));
      const theirs = [
        held(alice, "POST", agentPath("mira", "signals"), { kind: "tell", text: "Are you there?" }),
        held(alice, "PUT", agentPath("mira", "secrets", "api.key"), { value: "nobody reads it" }),
        held(alice, "POST", agentPath("mira", "secret-offers"), {
          name: "mail.password",
          value: "nobody reads it",
          note: "for the mail",
        }),
        held(alice, "PATCH", agentPath("mira", "settings"), { settings: { driver: "codex" } }),
      ];
      const own = held(mira, "PATCH", REST_ROUTES.me, { language: "ko" });
      await Promise.all([...theirs, own].map((one) => one.letIn));
      await letGo(miraId);
      await erase(miraId);
      for (const one of theirs) {
        expect(await answerOf(one)).toEqual([404, "agent.not_found"]);
      }
      expect(await answerOf(own)).toEqual([401, "auth.required"]);
      expect((await get(alice, REST_ROUTES.people)).status).toBe(200);
      expect(
        await db().select().from(agentSignals).where(eq(agentSignals.personId, miraId)),
      ).toEqual([]);
    },
    LONG,
  );
});

describe("whoever writes to an account that is let go", () => {
  /**
   * What a supervisor may ask of an account by its handle, each with what it is asked with: a
   * route added later fails here until it has its row. `:id` and the like stand for nothing there.
   */
  const ASKED: Readonly<Record<string, unknown>> = {
    "PATCH ": { title: "Writer" },
    "PATCH /settings": { settings: { conversation: "daily" } },
    "POST /invitation": undefined,
    "DELETE /invitation": undefined,
    "POST /signals": { kind: "tell", text: "Are you there?" },
    "DELETE /wakes/:key": undefined,
    "PUT /secrets/:name": { value: "nobody reads it" },
    "POST /secret-offers": { name: "mail.password", value: "nobody reads it", note: "For it." },
    "POST /secret-approvals": { name: "none", host: "one.example", within: "two.example" },
    "DELETE /secret-approvals/:id": undefined,
    "DELETE /secrets/:name": undefined,
    "DELETE /sign-ins/:id": undefined,
    "POST /environments": { name: "Reviews" },
    "DELETE /environments/:id": undefined,
    "POST /product-sign-ins": {
      driver: "codex-cloud",
      text: JSON.stringify({
        tokens: { id_token: "one", access_token: "two", refresh_token: "3" },
      }),
    },
    "POST /product-sign-ins/linking": { driver: "claude-cloud" },
    "POST /product-sign-ins/linking/code": { code: "a-code" },
    "DELETE /product-sign-ins/linking": undefined,
    "DELETE /product-sign-ins/:driver": undefined,
    "POST /sessions/:id/events/:n/seal": { reason: "Asked." },
    "PUT /move": { to: "cloud" },
    "DELETE /move": undefined,
  };

  it(
    "is never told that they are out themselves, whichever way they write",
    async () => {
      const outedId = await makeAgent(alice, { login: "outed", handle: "outed", name: "Outed" });
      await letGo(outedId);
      const under = `${REST_ROUTES.agents}/:handle`;
      const routes = h.app.routes
        .filter(
          ({ method, path }) =>
            ["POST", "PUT", "PATCH", "DELETE"].includes(method) && path.startsWith(under),
        )
        .map(({ method, path }) => `${method} ${path.slice(under.length)}`);
      expect([...new Set(routes)].sort()).toEqual(Object.keys(ASKED).sort());
      // The role that runs accounts is there, without which no sign-in of a product is taken.
      const now = new Date();
      const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
      await sayRole(h.database, {
        workspaceId: workspace?.id ?? "",
        instance: randomUUID(),
        version: "0.9.0",
        now,
        until: new Date(now.getTime() + 3_600_000),
      });
      const answers: Record<string, string> = {};
      for (const [route, body] of Object.entries(ASKED)) {
        const [method = "", rest = ""] = route.split(" ");
        const path = agentPath("outed") + rest.replace(/:n\b/, "1").replace(/:\w+/g, "none");
        const answer = await send(alice, method, path, body);
        const text = await answer.text();
        answers[route] = `${answer.status} ${/"code":"([^"]+)"/.exec(text)?.[1] ?? ""}`.trim();
      }
      // The caller is in, and signed in: nothing says otherwise.
      expect(Object.entries(answers).filter(([, said]) => / auth\./.test(said))).toEqual([]);
      // What others write to an account that is out is theirs to write, and is there when it is back.
      expect(answers).toMatchObject({
        "POST /signals": "201",
        "PUT /secrets/:name": "200",
        "PUT /move": "200",
        "POST /secret-offers": "201",
        "POST /environments": "201",
        "POST /product-sign-ins": "200",
        "POST /product-sign-ins/linking": "200",
      });
      expect((await get(alice, REST_ROUTES.people)).status).toBe(200);
    },
    LONG,
  );
});

describe("what a plugin does of its own accord", () => {
  it(
    "goes on once the administrator who enabled it is let go, and once they are erased",
    async () => {
      const dana = await h.signIn("dana");
      const danaId = await idOf(dana);
      // A project of Alice's alone, which Dana reaches as an administrator and no other way.
      await h.project(alice, { key: "alpha", name: "Alpha", visibility: "private" });
      const workspace = await ensureWorkspace(h.database, { name: "Acme", now: new Date() });
      const board = new PluginBoard({
        database: h.database,
        workspace: async () => workspace,
        clock: { now: () => new Date() },
      });
      const call = (caller: unknown, member: string, method: string, args: readonly unknown[]) =>
        board.call(
          {
            key: "hr",
            manifest: { roles: { member: {}, hr: {} }, defaultRole: "member" },
            install: { projects: "all", boardProjectId: undefined, enabledBy: danaId },
            collections: [],
            caller,
            consent: ["board:tasks", "projects:read", "projects:read:all"],
          } as never,
          member,
          method,
          args,
        );
      const { person, plugin } = callersOf(() => danaId);
      const written = async (when: string) => {
        // A hook or a job, and a call another plugin makes as itself.
        for (const caller of [CONSOLE, plugin(null)]) {
          const title = `Written by a plugin ${when} for ${caller.kind}`;
          const task = (await call(caller, "console.tasks", "create", ["alpha", { title }])) as {
            id: string;
            number: number;
          };
          await call(caller, "console.tasks", "update", ["alpha", task.number, { title }]);
          await call(caller, "console.tasks", "comment", ["alpha", task.number, "Noted."]);
          const [line] = await db()
            .select({ actorId: events.actorId, plugin: events.plugin, via: events.via })
            .from(events)
            .where(eq(events.taskId, task.id))
            .limit(1);
          expect(line).toEqual({ actorId: danaId, plugin: "hr", via: null });
          const said = await db().select().from(comments).where(eq(comments.taskId, task.id));
          expect(said).toHaveLength(1);
          const projects = (await call(caller, "console.projects", "list", [])) as {
            key: string;
          }[];
          expect(projects.map((project) => project.key)).toContain("alpha");
        }
      };
      const refused = async (title: string) => {
        // Their own call through it, decided while they were in; and one a plugin makes for them.
        await expect(
          call(person("dana"), "console.tasks", "create", ["alpha", { title }]),
        ).rejects.toSatisfy(
          (error) =>
            error instanceof MemberOutError ||
            /^plugin\.(?:not_found|forbidden|invalid_args)$/.test((error as { code: string }).code),
        );
        await expect(
          call(plugin("dana"), "console.tasks", "create", ["alpha", { title }]),
        ).rejects.toMatchObject({ code: "plugin.forbidden" });
        expect(await db().select().from(tasks).where(eq(tasks.title, title))).toEqual([]);
      };
      await written("while they are in");
      await letGo(danaId);
      await written("once they are out");
      await refused("Theirs, once they are out");
      await erase(danaId);
      await written("once they are erased");
      await refused("Theirs, once they are erased");
    },
    LONG,
  );
});
