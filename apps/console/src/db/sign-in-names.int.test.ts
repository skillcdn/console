import process from "node:process";
import { and, asc, eq, gt } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./client.js";
import { highestCommitted } from "./queries/event-order.js";
import { type HostAccount, savePerson } from "./queries/people.js";
import { ensureWorkspace } from "./queries/workspaces.js";
import { events, people } from "./schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./testing.js";

// What a sign-in says to the board where the provider calls the person something else than
// before: the pages show the name wherever the person stands, and are told of it by this alone.

let testDatabase: TestDatabase;
let workspaceId: string;
const NOW = new Date("2026-11-15T09:00:00.000Z");

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  workspaceId = (await ensureWorkspace(testDatabase.database, { name: "Acme", now: NOW })).id;
});

afterAll(async () => {
  await testDatabase?.drop();
});

const BOB: HostAccount = {
  hostAccountId: "42",
  login: "bob",
  name: "Bob",
  avatarUrl: "https://avatars.example/bob.png",
};

/** Signs in with an account of the provider, and answers what the board was told of it. */
async function signIn(account: HostAccount) {
  const before = await highestCommitted(testDatabase.database, "console");
  const saved = await savePerson(testDatabase.database, {
    workspaceId,
    host: "gh",
    account,
    source: "organization",
    now: NOW,
  });
  if (typeof saved === "string") {
    throw new Error(`not signed in: ${saved}`);
  }
  return drizzleOf(testDatabase.database)
    .select({ kind: events.kind, actorId: events.actorId, data: events.data })
    .from(events)
    .where(and(eq(events.workspaceId, workspaceId), gt(events.id, before)))
    .orderBy(asc(events.id));
}

describe("a person whom the provider calls something else", () => {
  it("is said to have changed, once, with what did and not what to", async () => {
    expect((await signIn(BOB)).map((event) => event.kind)).toEqual(["person.joined"]);
    expect(await signIn(BOB)).toEqual([]);
    const [{ id: personId } = { id: "" }] = await drizzleOf(testDatabase.database)
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.workspaceId, workspaceId), eq(people.login, "bob")));
    const renamed = { ...BOB, name: "Bob Miller" };
    // Each line says whose it is by id: the login beside it is the provider's to give to another.
    expect(await signIn(renamed)).toEqual([
      {
        kind: "person.updated",
        actorId: null,
        data: { login: "bob", personId, fields: ["name"] },
      },
    ]);
    expect(await signIn(renamed)).toEqual([]);
    // Another login is said with the one the member has from now on.
    expect(
      await signIn({ hostAccountId: "42", login: "miller", name: undefined, avatarUrl: undefined }),
    ).toEqual([
      {
        kind: "person.updated",
        actorId: null,
        data: { login: "miller", personId, fields: ["login", "name", "avatar"] },
      },
    ]);
  });
});
