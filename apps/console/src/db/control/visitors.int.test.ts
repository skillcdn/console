import { randomUUID } from "node:crypto";
import process from "node:process";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { hashToken, newToken } from "../../auth/secrets.js";
import { deploymentOf } from "../../testing/workspaces.js";
import { controlDrizzleOf } from "./client.js";
import { listWorkspacesOf, noteIdentity, settleIdentities } from "./identities.js";
import {
  findInvitation,
  forgetInvitedOver,
  listOpenInvitations,
  listPastInvitations,
  makeInvitation,
  noteInvitationRefused,
  revokeInvitation,
  sweepInvitations,
} from "./invitations.js";
import { workspaceIdentities, workspaceInvitations } from "./schema.js";
import {
  findWorkspaceRow,
  insertWorkspaceRow,
  removeWorkspaceRow,
  setWorkspaceState,
} from "./workspaces.js";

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
async function invite(over: { login?: string; note?: string; days?: number } = {}) {
  const code = newToken("cns_w_");
  const row = await makeInvitation(control(), {
    codeHash: hashToken(code),
    limitSet: null,
    meantFor: over.login === undefined ? undefined : { provider: "gh", login: over.login },
    note: over.note,
    expiresAt: after(over.days ?? 7),
    now: NOW,
  });
  return { id: row.id, hash: hashToken(code) };
}

/** What the row of an invitation keeps of anybody, and of its workspace. */
async function keptOf(id: string) {
  const [row] = await controlDrizzleOf(control())
    .select({
      for: workspaceInvitations.forLogin,
      forAt: workspaceInvitations.forProvider,
      by: workspaceInvitations.usedByAccountId,
      byAt: workspaceInvitations.usedByProvider,
      note: workspaceInvitations.note,
      made: workspaceInvitations.workspaceId,
    })
    .from(workspaceInvitations)
    .where(eq(workspaceInvitations.id, id));
  return row;
}
const NOBODY = { for: null, forAt: null, by: null, byAt: null, note: null };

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
    for (const state of ["suspended", "closed"] as const) {
      await setWorkspaceState(control(), zeta, state);
      expect(await listWorkspacesOf(control(), bob)).toEqual([
        { name: "beta", host: "beta.console.example.com", state: "active" },
        { name: "zeta", host: "zeta.console.example.com", state },
      ]);
    }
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
    expect(await revokeInvitation(control(), id, NOW)).toBe("not_open");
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
    expect(await revokeInvitation(control(), back.id, NOW)).toBe("done");
    expect(await findInvitation(control(), back.hash, bob, NOW)).toBeUndefined();
    expect(await insertWorkspaceRow(control(), rowOf("back"), { id: back.id, by: bob })).toBe(
      "invitation_spent",
    );
  });

  it("is kept for a while after its end, and then gone with who used it", async () => {
    const old = await invite({ days: 1 });
    const young = await invite({ days: 60 });
    const all = async () =>
      (await controlDrizzleOf(control()).select().from(workspaceInvitations)).map(({ id }) => id);
    const before = (await all()).length;
    expect(await sweepInvitations(control(), after(1))).toBe(0);
    expect(await sweepInvitations(control(), new Date(after(1).getTime() + 1))).toBe(1);
    const left = await all();
    expect(left).toHaveLength(before - 1);
    expect(left).toContain(young.id);
    expect(left).not.toContain(old.id);
    const columns = await controlDrizzleOf(control()).select().from(workspaceInvitations);
    // A code is nowhere, and of who used one the provider's own id for them alone.
    expect(JSON.stringify(columns)).not.toMatch(/cns_w_|"bob"|Alice/);
  });

  it("keeps the login it is for while it opens, and not a moment longer than it is used, taken back or over", async () => {
    const [used, back, over, open] = [
      await invite({ login: "Bob" }),
      await invite({ login: "Bob" }),
      await invite({ login: "Bob", days: 1 }),
      await invite({ login: "Bob" }),
    ];
    const row = rowOf("bobs");
    expect(await insertWorkspaceRow(control(), row, { id: used.id, by: bob })).toBe("inserted");
    expect(await keptOf(used.id)).toEqual({
      ...NOBODY,
      forAt: "gh",
      by: "1002",
      byAt: "gh",
      made: row.id,
    });
    expect(await revokeInvitation(control(), back.id, NOW)).toBe("done");
    expect(await keptOf(back.id)).toEqual({ ...NOBODY, forAt: "gh", made: null });
    // Over by the clock alone, which writes nothing: the worker's next look takes it.
    expect(await keptOf(over.id)).toMatchObject({ for: "Bob" });
    expect(await forgetInvitedOver(control(), after(1))).toBe(1);
    expect(await keptOf(over.id)).toEqual({ ...NOBODY, forAt: "gh", made: null });
    // Nor is it anybody's to a process whose clock has not come to its end yet.
    for (const who of [alice, bob]) {
      expect(
        await findInvitation(control(), over.hash, { ...who, login: "anybody" }, NOW),
      ).toBeUndefined();
    }
    expect(await keptOf(open.id)).toMatchObject({ for: "Bob", forAt: "gh" });
    expect(await findInvitation(control(), open.hash, bob, after(1))).toBeDefined();
    expect(await forgetInvitedOver(control(), after(1))).toBe(0);
  });

  it("keeps who made a workspace until they sign in there, and opens for them as long as they do", async () => {
    for (const [slug, arrives] of [
      ["at-once", (id: string) => noteIdentity(control(), id, bob)],
      ["by-the-worker", (id: string) => settleIdentities(control(), id, [alice, bob])],
    ] as const) {
      const { id, hash } = await invite();
      const row = rowOf(slug);
      await insertWorkspaceRow(control(), row, { id, by: bob });
      await setWorkspaceState(control(), row.id, "active");
      // Somebody else who signs in there first is not who made it.
      await noteIdentity(control(), row.id, alice);
      expect(await keptOf(id), slug).toMatchObject({ by: "1002" });
      await arrives(row.id);
      expect(await keptOf(id), slug).toEqual({ ...NOBODY, made: row.id });
      expect(await findInvitation(control(), hash, bob, NOW)).toMatchObject({ id });
      expect(
        await findInvitation(control(), hash, { ...bob, accountId: "1003" }, NOW),
      ).toBeUndefined();
      // Whoever is out of it, erased or not, is out of what the invitation opens.
      await settleIdentities(control(), row.id, [alice]);
      expect(await findInvitation(control(), hash, bob, NOW)).toBeUndefined();
    }
  });

  it("keeps nobody of a workspace that is taken away, and stays used", async () => {
    const { id, hash } = await invite({ login: "bob", note: "Bob's own" });
    const row = rowOf("short-lived");
    await insertWorkspaceRow(control(), row, { id, by: bob });
    expect(await keptOf(id)).toMatchObject({ by: "1002", note: "Bob's own" });
    await setWorkspaceState(control(), row.id, "deleting");
    const act = {
      act: "workspace delete",
      workspaceId: row.id,
      outcome: "done",
      now: NOW,
    } as const;
    expect(await removeWorkspaceRow(control(), row.id, act)).toBe(true);
    expect(await keptOf(id)).toEqual({ ...NOBODY, forAt: "gh", made: row.id });
    expect(await findInvitation(control(), hash, bob, NOW)).toBeUndefined();
    expect(await revokeInvitation(control(), id, NOW)).toBe("not_open");
    expect(await insertWorkspaceRow(control(), rowOf("another"), { id, by: bob })).toBe(
      "invitation_spent",
    );
  });

  it("is listed for as long as it opens, however many were made since, and by pages once it does not", async () => {
    const old = await invite({ days: 80 });
    const past: string[] = [];
    for (let n = 0; n < 5; n += 1) {
      const { id } = await invite();
      await revokeInvitation(control(), id, NOW);
      past.unshift(id);
    }
    const idsOf = (read: { readonly invitation: { readonly id: string } }[]) =>
      read.map(({ invitation }) => invitation.id);
    expect(idsOf(await listOpenInvitations(control(), NOW))).toContain(old.id);
    const first = idsOf(await listPastInvitations(control(), { now: NOW, limit: 3 }));
    expect(first).toEqual(past.slice(0, 3));
    const next = await listPastInvitations(control(), { now: NOW, limit: 2, before: first[2] });
    expect(idsOf(next)).toEqual(past.slice(3));
    // Once it is over it is among the others, by its place: older than all of these.
    expect(idsOf(await listOpenInvitations(control(), after(80)))).not.toContain(old.id);
    const last = await listPastInvitations(control(), {
      now: after(80),
      limit: 1,
      before: past[4],
    });
    expect(idsOf(last)).toEqual([old.id]);
  });

  it("says when somebody was last sent away with it and why, and that it is news once a minute", async () => {
    const { id } = await invite();
    const at = (ms: number) => new Date(NOW.getTime() + ms);
    const noted = (why: "no_room" | "server", ms: number) =>
      noteInvitationRefused(control(), id, why, at(ms));
    expect(await noted("no_room", 0)).toBe(true);
    expect(await noted("no_room", 59_999)).toBe(false);
    expect(await noted("no_room", 60_000)).toBe(true);
    expect(await noted("server", 60_001)).toBe(true);
    const [one] = (await listOpenInvitations(control(), NOW)).filter(
      ({ invitation }) => invitation.id === id,
    );
    expect(one?.invitation).toMatchObject({ lastRefusedAt: at(60_001), lastRefusedWhy: "server" });
  });
});
