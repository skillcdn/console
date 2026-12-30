import { and, eq } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { createAgentAccount } from "../db/queries/agents.js";
import { erasePerson } from "../db/queries/erasure.js";
import { savePerson } from "../db/queries/people.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { people } from "../db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { IdentityReport, type MemberAccount } from "./identity-report.js";

// Which accounts are in a workspace, as it says it for the front door's list (ADR-0368): whoever
// signed in and is still in, by the provider's own id, whichever way somebody left.

let testDatabase: TestDatabase;
let workspaceId: string;
const now = () => new Date();

const arrive = (hostAccountId: string, host: "gh" | "google" = "gh") =>
  savePerson(testDatabase.database, {
    workspaceId,
    host,
    account: {
      hostAccountId,
      login: `login-${hostAccountId}`,
      name: undefined,
      avatarUrl: undefined,
    },
    source: "listed",
    now: now(),
  });
const idOf = async (hostAccountId: string): Promise<string> => {
  const [one] = await drizzleOf(testDatabase.database)
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.hostAccountId, hostAccountId)));
  return one?.id ?? "";
};
const change = (hostAccountId: string, set: Partial<typeof people.$inferInsert>) =>
  drizzleOf(testDatabase.database)
    .update(people)
    .set(set)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.hostAccountId, hostAccountId)));

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  workspaceId = (await ensureWorkspace(testDatabase.database, { name: "Acme", now: now() })).id;
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("which accounts are in a workspace", () => {
  it("is said whole: whoever signed in and is in, and nobody who left, was erased or never came", async () => {
    for (const [id, host] of [
      ["1", "gh"],
      ["2", "google"],
      ["3", "gh"],
      ["4", "gh"],
    ] as const) {
      expect(typeof (await arrive(id, host))).toBe("object");
    }
    await change("3", { status: "deactivated", deactivatedAt: now() });
    await change("4", { status: "deactivated", deactivatedAt: now() });
    // By one who is in still: nothing is recorded as done by whoever it erased.
    await erasePerson(testDatabase.database, {
      workspaceId,
      actor: { id: await idOf("1") },
      personId: await idOf("4"),
      now: now(),
    });
    // An agent account that was made, and has signed in nowhere yet.
    // Its account is known from the start all the same, since the host said which it is.
    const nell = {
      workspaceId,
      actor: { id: await idOf("1") },
      at: { host: "gh", login: "acme-nell" },
      settings: {},
      hostAccountId: "5",
      handle: "nell",
      name: "Nell",
      title: undefined,
      avatarSeed: undefined,
      avatarParts: { set: 1, palette: 3, ground: 0, form: 1, material: 0, accent: 0, vein: 7 },
      managerId: await idOf("1"),
      firstMessage: () => ({ key: "onboarding", text: "Welcome." }),
      convert: false,
      now: now(),
    } as const;
    await createAgentAccount(testDatabase.database, nell);
    // One made for its product's cloud has no account anywhere (ADR-0393): it is none of these.
    await createAgentAccount(testDatabase.database, {
      ...nell,
      at: undefined,
      settings: { runs: "hosted", driver: "codex-cloud" },
      hostAccountId: undefined,
      handle: "mira",
      name: "Mira",
    });

    const told: (readonly MemberAccount[])[] = [];
    const report = new IdentityReport({
      database: testDatabase.database,
      workspaceId: async () => workspaceId,
      tell: async (accounts) => void told.push(accounts),
      logger: pino({ level: "silent" }),
    });
    await report.sweep();
    expect(told).toHaveLength(1);
    // The provider's id for each, and no login or name.
    expect([...(told[0] ?? [])].sort((a, b) => a.accountId.localeCompare(b.accountId))).toEqual([
      { provider: "gh", accountId: "1" },
      { provider: "google", accountId: "2" },
    ]);

    await change("1", { status: "deactivated", deactivatedAt: now() });
    await report.sweep();
    expect(told[1]).toEqual([{ provider: "google", accountId: "2" }]);
    await report.close();
  });

  it("is said again at the next pass where it was not heard", async () => {
    const lines: unknown[] = [];
    let heard = 0;
    const report = new IdentityReport({
      database: testDatabase.database,
      workspaceId: async () => workspaceId,
      tell: async () => {
        heard += 1;
        if (heard === 1) {
          throw new Error("the control database is away");
        }
      },
      logger: pino({ level: "info" }, { write: (line: string) => void lines.push(line) }),
    });
    await report.sweep();
    expect(lines).toHaveLength(1);
    await report.sweep();
    expect(heard).toBe(2);
    expect(lines).toHaveLength(1);
    await report.close();
  });
});
