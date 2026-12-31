import { REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { anybodyAdministers } from "./db/queries/administering.js";
import { grantAdministrator } from "./db/queries/admins.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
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
const { personOf } = apiOf(h);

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
