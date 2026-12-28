import { randomUUID } from "node:crypto";
import process from "node:process";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { hashToken, newToken } from "../../auth/secrets.js";
import { deploymentOf } from "../../testing/workspaces.js";
import { controlDrizzleOf } from "./client.js";
import { listWorkspacesOf, noteIdentity, settleIdentities } from "./identities.js";
import {
  findInvitation,
  listInvitations,
  makeInvitation,
  revokeInvitation,
  sweepInvitations,
} from "./invitations.js";
import { workspaceIdentities, workspaceInvitations } from "./schema.js";
import { findWorkspaceRow, insertWorkspaceRow, setWorkspaceState } from "./workspaces.js";

// What the control database keeps for whoever is signed in to nothing (ADR-0368): which accounts
// sign in to which workspace, and the invitations that make one. By its own functions, on rows
// that no workspace was made for.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const control = () => deployment.control;
const DAY_MS = 24 * 60 * 60_000;
const NOW = new Date("2031-05-01T08:00:00.000Z");
const after = (days: number): Date => new Date(NOW.getTime() + days * DAY_MS);

const bob = { provider: "gh", accountId: "1002", login: "bob" } as const;
const alice = { provider: "gh", accountId: "1001", login: "Alice" } as const;

const rowOf = (slug: string) => {
  const id = randomUUID();
  return {
    id,
    slug,
    name: slug,
    host: `${slug}.console.example.com`,
    databaseName: `cw_${id.replaceAll("-", "").slice(0, 16)}`,
    databasePasswordSealed: "v1.sealed",
    secretSealed: "v1.sealed",
    blobPrefix: `w/${id}/`,
    now: NOW,
  };
};
/** A workspace with a row and nothing else, that is served as far as its row says. */
async function served(slug: string): Promise<string> {
  const row = rowOf(slug);
  expect(await insertWorkspaceRow(control(), row)).toBe("inserted");
  await setWorkspaceState(control(), row.id, "active");
  return row.id;
}
async function invite(over: { login?: string; days?: number } = {}) {
  const code = newToken("cns_w_");
  const row = await makeInvitation(control(), {
    codeHash: hashToken(code),
    limitSet: null,
    meantFor: over.login === undefined ? undefined : { provider: "gh", login: over.login },
    expiresAt: after(over.days ?? 7),
    now: NOW,
  });
  return { id: row.id, hash: hashToken(code) };
}

describe("which accounts sign in to which workspace", () => {
  it("is a list for each account, of the workspaces there are to sign in to", async () => {
    const [zeta, beta, gone] = [await served("zeta"), await served("beta"), await served("gone")];
    for (const id of [zeta, beta, gone, zeta]) {
      await noteIdentity(control(), id, bob);
    }
    await noteIdentity(control(), beta, alice);
    // One taken away in that moment is no error, and leaves no row.
    await noteIdentity(control(), randomUUID(), bob);
    expect((await listWorkspacesOf(control(), bob)).map((one) => one.name)).toEqual([
      "beta",
      "gone",
      "zeta",
    ]);
    // The same id at another provider is somebody else.
    expect(await listWorkspacesOf(control(), { provider: "google", accountId: "1002" })).toEqual(
      [],
    );
    await setWorkspaceState(control(), gone, "deleting");
    await setWorkspaceState(control(), zeta, "suspended");
    expect(await listWorkspacesOf(control(), bob)).toEqual([
      { name: "beta", host: "beta.console.example.com", state: "active" },
      { name: "zeta", host: "zeta.console.example.com", state: "suspended" },
    ]);
  });

  it("is brought to what the workspace says of itself, whole, and no other workspace's rows with it", async () => {
    const [one, two] = [await served("one"), await served("two")];
    const accounts = Array.from({ length: 700 }, (_, n) => ({
      provider: "gh" as const,
      accountId: `many-${n}`,
    }));
    await noteIdentity(control(), one, bob);
    await noteIdentity(control(), two, bob);
    expect(await settleIdentities(control(), one, [alice, ...accounts])).toBe(702);
    expect((await listWorkspacesOf(control(), bob)).map((row) => row.name)).not.toContain("one");
    expect((await listWorkspacesOf(control(), bob)).map((row) => row.name)).toContain("two");
    expect(await settleIdentities(control(), one, [...accounts, alice])).toBe(0);
    expect(await settleIdentities(control(), one, [])).toBe(701);
    // A workspace that is taken away takes its rows along, and is settled no more.
    await controlDrizzleOf(control()).execute(sql`delete from workspaces where id = ${two}`);
    expect(await settleIdentities(control(), two, [bob])).toBe(0);
    const left = await controlDrizzleOf(control())
      .select({ id: workspaceIdentities.workspaceId })
      .from(workspaceIdentities);
    expect(left.map((row) => row.id)).not.toContain(two);
  });
});

describe("an invitation", () => {
  it("makes one workspace, whoever writes two with it at once, and is then theirs who did", async () => {
    const { id, hash } = await invite();
    const [north, south] = [rowOf("north"), rowOf("south")];
    const outcomes = await Promise.all([
      insertWorkspaceRow(control(), north, { id, by: bob }),
      insertWorkspaceRow(control(), south, { id, by: alice }),
    ]);
    expect([...outcomes].sort()).toEqual(["inserted", "invitation_spent"]);
    const [made, by, other] =
      outcomes[0] === "inserted" ? [north, bob, alice] : [south, alice, bob];
    const lost = made === north ? south : north;
    // The row that came second was not written, and neither did its invitation change hands.
    expect(await findWorkspaceRow(control(), { slug: lost.slug })).toBeUndefined();
    expect(await findInvitation(control(), hash, by, NOW)).toMatchObject({ workspaceId: made.id });
    expect(await findInvitation(control(), hash, other, NOW)).toBeUndefined();
    // Whoever used it goes on finding it past its end, for as long as it is kept.
    expect(await findInvitation(control(), hash, by, after(30))).toBeDefined();
    expect(await revokeInvitation(control(), id, NOW)).toBe(false);
  });

  it("is not spent where the row it was to make is another's", async () => {
    const { id, hash } = await invite();
    await served("taken");
    expect(await insertWorkspaceRow(control(), rowOf("taken"), { id, by: bob })).toBe("slug_taken");
    expect(await findInvitation(control(), hash, bob, NOW)).toMatchObject({ workspaceId: null });
  });

  it("opens for whom it is meant, until its end, and not once it was taken back", async () => {
    const meant = await invite({ login: "BOB", days: 2 });
    expect(await findInvitation(control(), meant.hash, bob, NOW)).toBeDefined();
    expect(await findInvitation(control(), meant.hash, alice, NOW)).toBeUndefined();
    expect(
      await findInvitation(control(), meant.hash, { ...bob, provider: "google" }, NOW),
    ).toBeUndefined();
    expect(await findInvitation(control(), meant.hash, bob, after(2))).toBeUndefined();
    expect(
      await insertWorkspaceRow(
        control(),
        { ...rowOf("late"), now: after(2) },
        { id: meant.id, by: bob },
      ),
    ).toBe("invitation_spent");
    const back = await invite();
    expect(await revokeInvitation(control(), back.id, NOW)).toBe(true);
    expect(await findInvitation(control(), back.hash, bob, NOW)).toBeUndefined();
    expect(await insertWorkspaceRow(control(), rowOf("back"), { id: back.id, by: bob })).toBe(
      "invitation_spent",
    );
  });

  it("is kept for a while after its end, and then gone with who used it", async () => {
    const old = await invite({ days: 1 });
    const young = await invite({ days: 60 });
    const before = (await listInvitations(control(), 100)).length;
    expect(await sweepInvitations(control(), after(1))).toBe(0);
    expect(await sweepInvitations(control(), new Date(after(1).getTime() + 1))).toBe(1);
    const left = await listInvitations(control(), 100);
    expect(left).toHaveLength(before - 1);
    expect(left.map((one) => one.invitation.id)).toContain(young.id);
    expect(left.map((one) => one.invitation.id)).not.toContain(old.id);
    const columns = await controlDrizzleOf(control()).select().from(workspaceInvitations);
    // A code is nowhere, and of who used one the provider's own id for them alone.
    expect(JSON.stringify(columns)).not.toMatch(/cns_w_|"bob"|Alice/);
  });
});
