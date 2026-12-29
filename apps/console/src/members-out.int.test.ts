import { REST_ROUTES } from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { comments, events, people, tasks } from "./db/schema.js";
import { MemberOutError } from "./errors.js";
import { PluginBoard } from "./plugins/board.js";
import { apiOf, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { CONSOLE, callersOf } from "./testing/plugin-callers.js";

// A member who is out does nothing any more (ADR-0352), and what that leaves as it was: an
// administrator who takes themselves out, whoever writes to an account that was erased
// meanwhile, and what a plugin does of its own accord, which is recorded under the
// administrator who enabled it whether they are here or not. On a database of its own.

const LONG = 120_000;
const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice", "carol", "dana", "eli"],
  listed: ["alice", "bob", "carol", "dana", "eli", "acme-mira"],
});
const { send, idOf } = apiOf(h);
const db = () => drizzleOf(h.database);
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
  const erased = await send(alice, "POST", `${personAt(id)}/erase`);
  expect(erased.status, await erased.clone().text()).toBe(200);
};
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
