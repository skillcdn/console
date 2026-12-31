import { readFile } from "node:fs/promises";
import { REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { anybodyAdministers, cameAmong } from "./db/queries/administering.js";
import { grantAdministrator } from "./db/queries/admins.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { agentRunners, people, sessions } from "./db/schema.js";
import { OrganizationSync } from "./jobs/organization-sync.js";
import { apiOf, boardOf } from "./testing/api.js";
import { createFixtureOrganization } from "./testing/fixture-organization.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The last administrator, where nobody of the workspace asks for their going: a reading of the
// organization that let them in (ADR-0022) takes out whoever is not in it any more, them too,
// since who is in is the organization's word; what is left to say is said to whoever runs the
// console. Those a member or the operator would take away are `agent-admins.int.test.ts`'s and
// `admin-grants.int.test.ts`'s. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  organization: createFixtureOrganization({ Alice: "1001", bob: "1002" }),
  admins: ["alice"],
  listed: [],
});
const { personOf, makeAgent } = apiOf(h);

describe("an agent account that was here before it was kept that it was", () => {
  it("counts after the update as one that comes later does, and no other account does", async () => {
    const alice = await h.signIn("alice");
    const made: Record<string, string> = {};
    const names = ["ran", "running", "at an environment", "never", "never used", "signed in"];
    for (const [index, name] of names.entries()) {
      made[name] = await makeAgent(alice, {
        login: `acme-${index}`,
        handle: `agent-${index}`,
        name,
      });
    }
    const id = (name: string): string => made[name] ?? "";
    const db = drizzleOf(h.database);
    const now = new Date();
    await db
      .insert(agentRunners)
      .values({ personId: id("ran"), heardAt: now })
      .onConflictDoUpdate({
        target: agentRunners.personId,
        set: { heardAt: now },
      });
    const session = (name: string, madeFor: "runner" | "environment", lastSeenAt: Date) => ({
      personId: id(name),
      kind: "command" as const,
      madeFor,
      madeById: madeFor === "environment" ? id("ran") : null,
      name,
      tokenHash: name,
      expiresAt: new Date(now.getTime() + 60_000),
      lastSeenAt,
    });
    await db
      .insert(sessions)
      .values([
        session("running", "runner", now),
        session("at an environment", "environment", now),
        session("never used", "environment", new Date(0)),
      ]);
    await db.execute(sql`update ${people} set last_login_at = now() where id = ${id("signed in")}`);
    const before = await cameAmong(h.database, Object.values(made));
    expect([...before]).toEqual([id("signed in")]);
    const migration = await readFile(
      new URL("../migrations/0114_workspace_configured_name.sql", import.meta.url),
      "utf8",
    );
    const filled = migration.split("--> statement-breakpoint").at(-1) ?? "";
    expect(filled).toContain('UPDATE "people"');
    await db.execute(sql.raw(filled));
    const came = await cameAmong(h.database, Object.values(made));
    expect(names.filter((name) => came.has(id(name)))).toEqual([
      "ran",
      "running",
      "at an environment",
      "signed in",
    ]);
    // What a sign-in says already is written nowhere twice.
    const marked = await db.select({ id: people.id }).from(people).where(sql`came_at is not null`);
    expect(marked).toHaveLength(3);
  });
});

describe("an administrator the organization takes out", () => {
  it("goes though they are the last, and the log says that nobody administers and what to do", async () => {
    const now = () => new Date();
    const workspaceId = (await ensureWorkspace(h.database, { name: "Acme", now: now() })).id;
    const alice = await h.signIn("alice");
    const bob = await h.signIn("bob");
    expect((await personOf(alice)).role).toBe("admin");
    // The operator listed another, who has not come: the workspace is not left with them.
    await grantAdministrator(h.database, {
      workspaceId,
      host: "gh",
      login: "carol",
      now: now(),
    });
    const lines: { level: number; msg: string }[] = [];
    const reads = (members: Record<string, string>) =>
      new OrganizationSync({
        database: h.database,
        organization: createFixtureOrganization(members),
        workspaceId: async () => workspaceId,
        clock: { now },
        logger: pino({}, { write: (line: string) => lines.push(JSON.parse(line)) }),
      }).sync();
    const warned = () => lines.filter(({ level }) => level >= 40).map(({ msg }) => msg);

    // Everybody is in it still: nothing is said.
    await reads({ Alice: "1001", bob: "1002" });
    expect(warned()).toEqual([]);

    await reads({ bob: "1002" });
    const me = await h.request(REST_ROUTES.me, { headers: { cookie: alice } });
    expect(restMeSchema.parse(await me.json()).person).toBeNull();
    expect((await personOf(bob)).role).toBe("member");
    expect(await anybodyAdministers(h.database, workspaceId)).toBe(false);
    expect(warned()).toEqual([expect.stringContaining("admin grant <login>")]);

    // Said as it happens, and not at every reading after.
    await reads({ bob: "1002" });
    expect(warned()).toHaveLength(1);
  });
});
