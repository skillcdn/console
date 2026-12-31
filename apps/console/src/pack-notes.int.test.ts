import {
  agentPath,
  DEFAULT_PACK_ROUND,
  MAX_NOTIFICATIONS_PAGE,
  MAX_PACK_NOTE_LENGTH,
  MAX_PACK_NOTES_OPEN_BY_ONE,
  MAX_PACK_NOTES_PER_HOUR,
  projectPath,
  REST_ROUTES,
  type RestPackNote,
  restEventsSchema,
  restMeSchema,
  restNotificationsSchema,
  restPackNoteLeftSchema,
  restPackNoteSchema,
  restPackNotesSchema,
  restSignalsSchema,
  restTokenCreatedSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import {
  agentRunners,
  agentSignals,
  events,
  packNotes,
  projectMembers,
  projects,
  workspaces,
} from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { PACK_ROUND_KEY } from "./jobs/briefings.js";
import {
  apiOf,
  bearer,
  boardOf,
  errorOf,
  fromPages,
  JSON_HEADERS,
  wakesOf,
} from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { SIGN_IN_URL } from "./testing/harness.js";

// The notes on the pack, who keeps it, and the keeper's round (ADR-0178): a member leaves a note
// on a skill, or for a job no skill fit; whoever keeps the pack, and an administrator, reads
// everyone's and closes any; anyone else reads and takes back their own; and the worker wakes a
// keeper that is an agent account once a night, within the hours kept for it, while a note is
// open, and no more than three times in a row for notes nobody left or closed since (ADR-0262).
// On a database of its own, in a workspace nine hours ahead of the clock
// everyone shares, with a clock the test moves and the pass run by hand.
//
// Alice is an administrator. Bob and Eli are members; Bob alone works in Lab, a private project.
// Mira is an agent account, and keeps the pack from the second test on. The last group is what
// a keeper who is no administrator reads: Vault is Bob's too, private, with a pack of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh", { more: ["noor"] })],
  admins: ["alice"],
  listed: ["alice", "bob", "eli"],
  clock: { now: () => now },
});
const { get, send, readAs, sendAs, makeAgent } = apiOf(h);

let wakes: BoardWakes;
let now = new Date("2026-11-10T01:00:00.000Z");
const ids = new Map<string, string>();
const cookies = new Map<string, string>();

const as = (who: string) => cookies.get(who) ?? "";
const db = () => drizzleOf(h.database);

/** A note left, as its answer says it, with who keeps the pack. */
async function leave(
  who: string | Record<string, string>,
  input: { path?: string | null; body: string; project?: string },
) {
  return await sendAs(
    restPackNoteLeftSchema,
    typeof who === "string" ? as(who) : who,
    "POST",
    REST_ROUTES.packNotes,
    input,
    201,
  );
}
/** The notes one member reads. */
const notesOf = async (who: string, query = "") =>
  await readAs(restPackNotesSchema, as(who), `${REST_ROUTES.packNotes}${query}`);
const close = (who: string, id: string, input: { state: string; outcome: string }) =>
  send(as(who), "POST", `${REST_ROUTES.packNotes}/${id}/close`, input);
/** What the schedule sent Mira, the oldest first. */
const scheduled = async () =>
  (await readAs(restSignalsSchema, as("alice"), `${agentPath("mira", "signals")}?limit=100`)).items
    .filter((signal) => signal.source === "schedule" && signal.key === "pack-round")
    .map((signal) => signal.text)
    .reverse();
/** What the pass sends for the round at a moment, and nothing of what was sent before. */
const at = async (moment: string) => {
  now = new Date(moment);
  const before = (await scheduled()).length;
  await wakes.sweep();
  return (await scheduled()).slice(before);
};
const patchWorkspace = (who: string, patch: Record<string, unknown>) =>
  send(as(who), "PATCH", REST_ROUTES.workspace, patch);

beforeAll(async () => {
  for (const who of ["alice", "bob", "eli"]) {
    cookies.set(who, await h.signIn(who));
    const me = await readAs(restMeSchema, as(who), REST_ROUTES.me);
    ids.set(who, me.person?.id ?? "");
  }
  await h.project(as("alice"), {
    key: "ops",
    name: "Operations",
    visibility: "workspace",
  });
  await h.project(as("bob"), { key: "lab", name: "Lab", visibility: "private" });
  expect((await patchWorkspace("alice", { timeZone: "Asia/Seoul" })).status).toBe(200);
  ids.set("mira", await makeAgent(as("alice"), { login: "carol", handle: "mira", name: "Mira" }));
  cookies.set("mira", await h.signIn("carol"));
  wakes = wakesOf(h, { now: () => now });
});

afterAll(async () => {
  await wakes?.close();
});

describe("a note on the pack (ADR-0178)", () => {
  let bobs: RestPackNote;
  let elis: RestPackNote;

  it("is left by any member, and waits for the administrators while nobody keeps the pack", async () => {
    const left = await leave("bob", {
      path: "product/skills/web-idea-review/SKILL.md",
      body: "Phase 2 sizes a market from reports alone; a store's own listing was the better source.",
      project: "lab",
    });
    bobs = left.note;
    expect(left).toMatchObject({ kept: false, keeper: null });
    expect(bobs).toMatchObject({
      path: "product/skills/web-idea-review/SKILL.md",
      state: "open",
      by: { login: "bob" },
      agent: null,
      project: "lab",
      outcome: null,
      closedAt: null,
      at: now.toISOString(),
    });
    // Through a member's own agent, which the note names; and for a job no skill fit, with no path.
    const token = (
      await sendAs(restTokenCreatedSchema, as("eli"), "POST", REST_ROUTES.tokens, {
        name: "Claude Code",
      })
    ).secret;
    const gap = await leave(bearer(token), {
      body: 'No skill fit: a press release for a launch; searched "press release launch".',
    });
    elis = gap.note;
    expect(elis).toMatchObject({ path: null, by: { login: "eli" }, agent: "Claude Code" });
    expect(elis.project).toBeNull();
    // It tells nobody: no event of the feed, and no signal to anyone.
    const events = await readAs(restEventsSchema, as("alice"), `${REST_ROUTES.events}?after=0`);
    expect(events.items.filter((event) => event.kind.startsWith("note"))).toEqual([]);
  });

  it("refuses what is no note, a project the asker may not see, and nobody", async () => {
    // What an agent could send on purpose: no object, a text that is none, one nested deep, a
    // character that hides or turns the line, a path of two lines, and a field nobody asked for.
    let deep: unknown = "fine";
    for (let level = 0; level < 500; level += 1) {
      deep = { body: deep };
    }
    for (const body of [
      {},
      [],
      "fine",
      null,
      { body: 7 },
      { body: ["fine"] },
      deep,
      { body: "   " },
      { body: "x".repeat(MAX_PACK_NOTE_LENGTH + 1) },
      { body: `fine${String.fromCodePoint(0x1b)}[2J` },
      { body: `fine${String.fromCodePoint(0x202e)}` },
      { body: "fine", path: "" },
      { body: "fine", path: `a${String.fromCodePoint(0)}b` },
      { body: "fine", path: "a\nb" },
      { body: "fine", path: "x".repeat(301) },
      { body: "fine", project: "x".repeat(200) },
    ]) {
      const refused = await send(as("bob"), "POST", REST_ROUTES.packNotes, body);
      expect(refused.status, JSON.stringify(body).slice(0, 40)).toBe(400);
    }
    // More than a request may carry is refused before it is read; what is no JSON, as that.
    const large = await send(as("bob"), "POST", REST_ROUTES.packNotes, {
      body: "fine",
      more: "x".repeat(70_000),
    });
    expect(large.status).toBe(413);
    const unreadable = await h.request(REST_ROUTES.packNotes, {
      method: "POST",
      headers: { ...fromPages(as("bob")), ...JSON_HEADERS },
      body: "{",
    });
    expect(unreadable.status).toBe(400);
    // A list is asked for within its bounds, and nothing beyond them is read.
    for (const query of ["?limit=0", "?limit=201", "?offset=-1", "?state=closed", "?mine=yes"]) {
      expect((await get(as("bob"), `${REST_ROUTES.packNotes}${query}`)).status, query).toBe(400);
    }
    // Lab is Bob's alone: Eli names it and is told it is not there.
    const hidden = await send(as("eli"), "POST", REST_ROUTES.packNotes, {
      body: "fine",
      project: "lab",
    });
    expect(hidden.status).toBe(404);
    expect(await errorOf(hidden)).toBe("project.not_found");
    expect(
      (await send({ origin: SIGN_IN_URL }, "POST", REST_ROUTES.packNotes, { body: "fine" })).status,
    ).toBe(401);
    expect((await get({}, REST_ROUTES.packNotes)).status).toBe(401);
    // From another site's page, a session is not enough.
    const foreign = await send(
      { cookie: as("bob"), origin: "https://elsewhere.test" },
      "POST",
      REST_ROUTES.packNotes,
      { body: "fine" },
    );
    expect(foreign.status).toBe(403);
  });

  it("is read by an administrator, everyone's, and by anyone else, their own alone", async () => {
    const all = await notesOf("alice");
    expect(all).toMatchObject({
      everyones: true,
      open: 2,
      kept: false,
      keeper: null,
      roundAt: DEFAULT_PACK_ROUND,
    });
    // The oldest first; and a project the reader may not see is not named to them.
    expect(all.items.map((note) => note.id)).toEqual([bobs.id, elis.id]);
    expect(all.items[0]?.project).toBe("lab");
    const own = await notesOf("eli");
    expect(own).toMatchObject({ everyones: false, open: 1 });
    expect(own.items.map((note) => note.id)).toEqual([elis.id]);
    // By a path, or the folder above it.
    expect((await notesOf("alice", "?path=product/skills")).items.map((note) => note.id)).toEqual([
      bobs.id,
    ]);
    expect((await notesOf("alice", "?path=product/sk")).items).toEqual([]);
    expect((await notesOf("alice", "?mine=true")).items).toEqual([]);
  });

  it("is kept by the member an administrator names, a person or an agent account", async () => {
    // Nobody but an administrator names one, and only a member who is in.
    expect((await patchWorkspace("bob", { packKeeperId: ids.get("bob") })).status).toBe(403);
    const nobody = await patchWorkspace("alice", {
      packKeeperId: "00000000-0000-7000-8000-000000000000",
    });
    expect(nobody.status).toBe(400);
    expect(await errorOf(nobody)).toBe("workspace.keeper_not_found");
    const named = await patchWorkspace("alice", { packKeeperId: ids.get("mira") });
    expect(restWorkspaceSchema.parse(await named.json()).skills).toMatchObject({
      keeperId: ids.get("mira"),
      roundAt: DEFAULT_PACK_ROUND,
    });
    // The board is told which setting changed; said again, nothing is written.
    const changes = async () =>
      (await readAs(restEventsSchema, as("alice"), `${REST_ROUTES.events}?after=0`)).items.flatMap(
        (event) => (event.kind === "workspace.updated" ? [event.data.fields ?? []] : []),
      );
    const before = await changes();
    expect(before.at(-1)).toEqual(["packKeeperId"]);
    await patchWorkspace("alice", { packKeeperId: ids.get("mira") });
    expect(await changes()).toEqual(before);
    // The keeper reads everyone's, as an administrator does, and learns of no project by it.
    const kept = await notesOf("mira");
    expect(kept).toMatchObject({
      everyones: true,
      open: 2,
      kept: true,
      keeper: { id: ids.get("mira") },
    });
    expect(kept.items[0]).toMatchObject({ id: bobs.id, project: null });
    // And whoever leaves a note is told whom it waits for.
    const left = await leave("eli", {
      path: "docs/pack/jobs.md",
      body: "The section of the review names no look-alike.",
    });
    expect(left).toMatchObject({ kept: true, keeper: { id: ids.get("mira") } });
  });

  it("is closed by whoever keeps the pack with what became of it, and taken back by its author", async () => {
    // Another member's note is not there for Eli; their own they take back, whatever word they chose.
    const others = await close("eli", bobs.id, { state: "dropped", outcome: "Not mine." });
    expect(others.status).toBe(404);
    expect(await errorOf(others)).toBe("note.not_found");
    const back = await close("eli", elis.id, {
      state: "done",
      outcome: "Found the skill after all.",
    });
    expect(restPackNoteSchema.parse(await back.json())).toMatchObject({
      state: "dropped",
      outcome: "Found the skill after all.",
      closedBy: { login: "eli" },
    });
    // The keeper closes any, as done or as dropped, once.
    const done = await close("mira", bobs.id, {
      state: "done",
      outcome: "Phase 2 names a store's own listing first, version 1.4.",
    });
    expect(restPackNoteSchema.parse(await done.json())).toMatchObject({
      state: "done",
      closedBy: { id: ids.get("mira") },
      closedAt: now.toISOString(),
    });
    const again = await close("alice", bobs.id, { state: "dropped", outcome: "Twice." });
    expect(again.status).toBe(409);
    expect(await errorOf(again)).toBe("note.closed");
    for (const body of [
      { state: "open", outcome: "x" },
      { state: "done" },
      { state: "done", outcome: " " },
    ]) {
      expect((await close("mira", bobs.id, body as never)).status).toBe(400);
    }
    expect((await close("mira", "not-an-id", { state: "done", outcome: "x" })).status).toBe(404);
    // What is closed is read with the rest only when all are asked for.
    expect((await notesOf("mira")).items.map((note) => note.path)).toEqual(["docs/pack/jobs.md"]);
    expect((await notesOf("mira", "?state=all")).items).toHaveLength(3);
    expect((await notesOf("bob", "?state=all")).items.map((note) => note.state)).toEqual(["done"]);
    // How many the listing holds, every page of it, as it is asked for (ADR-0275).
    expect((await notesOf("mira")).total).toBe(1);
    expect((await notesOf("mira", "?state=all&limit=1")).total).toBe(3);
    expect((await notesOf("bob", "?state=all")).total).toBe(1);
  });

  it("is bounded by how many one member has open", async () => {
    const open = await db()
      .select({ id: packNotes.id })
      .from(packNotes)
      .where(eq(packNotes.authorId, ids.get("bob") ?? ""));
    const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
    await db()
      .insert(packNotes)
      .values(
        Array.from({ length: MAX_PACK_NOTES_OPEN_BY_ONE }, (_, index) => ({
          workspaceId: workspace?.id ?? "",
          body: `filler ${index}`,
          authorId: ids.get("bob") ?? "",
          createdAt: now,
        })),
      );
    const refused = await send(as("bob"), "POST", REST_ROUTES.packNotes, {
      body: "one more",
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("note.too_many");
    // Another member's are their own count.
    await leave("eli", { body: "A second of Eli's." });
    await db().delete(packNotes).where(eq(packNotes.body, "A second of Eli's."));
    for (const index of Array.from({ length: MAX_PACK_NOTES_OPEN_BY_ONE }, (_, at) => at)) {
      await db()
        .delete(packNotes)
        .where(eq(packNotes.body, `filler ${index}`));
    }
    expect(open).toHaveLength(1);
  });
});

describe("the round of whoever keeps the pack (ADR-0178)", () => {
  const heard = () =>
    db()
      .update(agentRunners)
      .set({ heardAt: now })
      .where(eq(agentRunners.personId, ids.get("mira") ?? ""));

  it("wakes no keeper whose runner was never heard from, who is told by a notification, and none outside its hours", async () => {
    // Three in the morning on the 11th, where the workspace is: a note waits, and no runner is there.
    expect(await at("2026-11-10T18:00:00.000Z")).toEqual([]);
    await heard();
    // Noon on the 11th: the round's hours are from three to the start of the day, nine.
    expect(await at("2026-11-11T03:00:00.000Z")).toEqual([]);
    expect(await at("2026-11-11T00:00:00.000Z")).toEqual([]);
  });

  it("wakes the keeper once a night, at its hour, while a note is open", async () => {
    // Three on the 12th: the one open note, left on the 10th, which a notification said the night before.
    expect(await at("2026-11-11T18:00:00.000Z")).toEqual([
      "The round of the organization's skills, which you keep: 1 note waits, as your last round left it. Nothing in it is urgent: work that waits for a person comes first. Read the notes, and what a keeper does with them: console skills --notes",
    ]);
    // Once: a note left an hour later is the next night's.
    now = new Date("2026-11-11T19:00:00.000Z");
    await leave("bob", {
      path: "product/skills/web-idea-review",
      body: "Its verdict names no date.",
    });
    expect(await at("2026-11-11T19:30:00.000Z")).toEqual([]);
    expect(await at("2026-11-12T05:00:00.000Z")).toEqual([]);
    const next = await at("2026-11-12T18:00:00.000Z");
    expect(next).toHaveLength(1);
    expect(next[0]).toContain("2 notes wait, 1 of them left since your last round.");
    // A night with nothing new comes for what still waits (ADR-0262), and says that none is new.
    const left = await at("2026-11-13T18:00:00.000Z");
    expect(left).toHaveLength(1);
    expect(left[0]).toContain("2 notes wait, none of them new since your last round.");
  });

  it("waits while a window of the keeper's allowance stands near its limit, and comes when it reset", async () => {
    now = new Date("2026-11-14T10:00:00.000Z");
    await leave("eli", { body: "A third." });
    await db()
      .update(agentRunners)
      .set({
        usage: [
          {
            name: "5-hour",
            used: 0.9,
            resetsAt: "2026-11-14T20:00:00.000Z",
            at: now.toISOString(),
          },
          {
            name: "weekly",
            used: 0.2,
            resetsAt: "2026-11-20T00:00:00.000Z",
            at: now.toISOString(),
          },
        ],
      })
      .where(eq(agentRunners.personId, ids.get("mira") ?? ""));
    // Three on the 15th: the short window is nine tenths used until five.
    expect(await at("2026-11-14T18:00:00.000Z")).toEqual([]);
    // Half past five, still before the day's start: the window is over, and the round comes.
    expect(await at("2026-11-14T20:30:00.000Z")).toHaveLength(1);
  });

  it("keeps the hour an administrator says, past midnight too, and none where none is kept", async () => {
    const set = await patchWorkspace("alice", { packRoundAt: "22:00" });
    expect(restWorkspaceSchema.parse(await set.json()).skills.roundAt).toBe("22:00");
    expect((await patchWorkspace("alice", { packRoundAt: "25:00" })).status).toBe(400);
    now = new Date("2026-11-16T10:00:00.000Z");
    await leave("eli", { body: "A fourth." });
    // Nine in the evening on the 16th is before the hour; one in the morning on the 17th is the 16th's night.
    expect(await at("2026-11-16T12:00:00.000Z")).toEqual([]);
    expect(await at("2026-11-16T16:00:00.000Z")).toHaveLength(1);
    now = new Date("2026-11-16T16:10:00.000Z");
    await leave("eli", { body: "A fifth." });
    // Ten in the evening on the 17th is a new night.
    expect(await at("2026-11-16T23:00:00.000Z")).toEqual([]);
    expect(await at("2026-11-17T13:00:00.000Z")).toHaveLength(1);
    // No round kept: the notes wait, and nothing wakes anyone.
    expect((await patchWorkspace("alice", { packRoundAt: null })).status).toBe(200);
    now = new Date("2026-11-18T10:00:00.000Z");
    await leave("eli", { body: "A sixth." });
    expect(await at("2026-11-18T13:00:00.000Z")).toEqual([]);
    expect((await notesOf("mira")).roundAt).toBeNull();
  });

  it("wakes no person who keeps the pack, and nobody where nobody does", async () => {
    await patchWorkspace("alice", { packRoundAt: "03:00", packKeeperId: ids.get("bob") });
    expect(await at("2026-11-19T18:00:00.000Z")).toEqual([]);
    expect((await notesOf("bob")).everyones).toBe(true);
    await patchWorkspace("alice", { packKeeperId: null });
    expect(await at("2026-11-20T18:00:00.000Z")).toEqual([]);
    expect(await notesOf("bob")).toMatchObject({ everyones: false, kept: false, keeper: null });
    expect(await leave("eli", { body: "A seventh." })).toMatchObject({ kept: false, keeper: null });
  });
});

describe("what a keeper who is no administrator reads (ADR-0178, ADR-0035)", () => {
  let vaults: RestPackNote;

  it("reads no note on a pack a project names for itself unless they may see the project, and is woken for none", async () => {
    await patchWorkspace("alice", { packRoundAt: "03:00", packKeeperId: ids.get("mira") });
    // Three on the 22nd, where the workspace is: the round for what was left before.
    expect(await at("2026-11-21T18:00:00.000Z")).toHaveLength(1);
    const before = await notesOf("mira");
    // Vault is Bob's alone, and reads a pack of its own: a note left from it is on that pack.
    await h.project(as("bob"), {
      key: "vault",
      name: "Vault",
      visibility: "private",
      skillsAddress: "/gh/acme/vault-skills",
    });
    now = new Date("2026-11-22T01:00:00.000Z");
    const left = await leave("bob", {
      path: "negotiation",
      body: "Its opening step assumes one counterparty.",
      project: "vault",
    });
    vaults = left.note;
    expect(vaults).toMatchObject({ pack: "/gh/acme/vault-skills", project: "vault" });
    // The keeper is told nothing of it: not the note, not its pack or its path, not a count.
    for (const query of ["", "?state=all", "?path=negotiation"]) {
      const kept = await notesOf("mira", query);
      expect(
        kept.items.map((note) => note.id),
        query,
      ).not.toContain(vaults.id);
      expect(JSON.stringify(kept), query).not.toContain("vault");
      expect(kept.total, query).toBe(kept.items.length);
    }
    expect((await notesOf("mira")).open).toBe(before.open);
    // Nor is it theirs to close, by an id they were never given.
    const closed = await close("mira", vaults.id, { state: "dropped", outcome: "Not here." });
    expect(closed.status).toBe(404);
    expect(await errorOf(closed)).toBe("note.not_found");
    // Its author reads it, and an administrator, who sees every project.
    expect((await notesOf("bob")).items.map((note) => note.id)).toContain(vaults.id);
    expect((await notesOf("alice")).items.find((note) => note.id === vaults.id)).toMatchObject({
      pack: "/gh/acme/vault-skills",
      path: "negotiation",
      project: "vault",
    });
    // No round is raised for a note its keeper cannot list: the night's comes for what was open
    // before (ADR-0262), counts those alone, and says that none of them is new.
    const unseen = await at("2026-11-22T18:00:00.000Z");
    expect(unseen).toHaveLength(1);
    expect(unseen[0]).toContain(
      `${before.open} notes wait, none of them new since your last round.`,
    );
    // Listed in the project, the keeper reads it as any note, closes it, and is woken for it.
    const [vault] = await db()
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.key, "vault"));
    await db()
      .insert(projectMembers)
      .values({
        projectId: vault?.id ?? "",
        personId: ids.get("mira") ?? "",
        role: "member",
        createdAt: now,
      });
    expect((await notesOf("mira")).items.find((note) => note.id === vaults.id)).toMatchObject({
      pack: "/gh/acme/vault-skills",
      project: "vault",
      by: { login: "bob" },
    });
    const woken = await at("2026-11-23T18:00:00.000Z");
    expect(woken).toHaveLength(1);
    expect(woken[0]).toContain(`${before.open + 1} notes wait`);
    expect(
      (await close("mira", vaults.id, { state: "done", outcome: "Says so, version 2." })).status,
    ).toBe(200);
  });

  it("names a member a note carries only to whoever may see them, and a keeper as a keeper where not", async () => {
    // People see those they share a project with, and no project is open to everyone: Eli is
    // in none, Mira and Bob are in Vault, and Alice, who administers, is seen by all.
    const open = (visibility: "workspace" | "private") =>
      db().update(projects).set({ visibility }).where(eq(projects.key, "ops"));
    await open("private");
    expect((await patchWorkspace("alice", { peopleVisibility: "shared_projects" })).status).toBe(
      200,
    );
    try {
      now = new Date("2026-11-24T01:00:00.000Z");
      const token = (
        await sendAs(restTokenCreatedSchema, as("eli"), "POST", REST_ROUTES.tokens, {
          name: "Codex",
        })
      ).secret;
      // Eli is told that someone keeps the skills, and not who.
      const left = await leave(bearer(token), {
        path: "review",
        body: "Its last check names no file.",
      });
      expect(left).toMatchObject({
        kept: true,
        keeper: null,
        note: { by: { login: "eli" }, agent: "Codex" },
      });
      expect(await notesOf("eli")).toMatchObject({ everyones: false, kept: true, keeper: null });
      // Nor by the workspace it is told of, which names the keeper by id to whoever sees them.
      const skillsOf = async (who: string) =>
        (await readAs(restMeSchema, as(who), REST_ROUTES.me)).workspace.skills;
      expect((await skillsOf("eli")).keeperId).toBeUndefined();
      expect((await skillsOf("eli")).roundAt).toBeDefined();
      expect((await skillsOf("bob")).keeperId).toBe(ids.get("mira"));
      expect((await skillsOf("alice")).keeperId).toBe(ids.get("mira"));
      // The keeper reads what it says, and neither who said it nor through which agent.
      const kept = await notesOf("mira");
      expect(kept.items.find((note) => note.id === left.note.id)).toMatchObject({
        body: "Its last check names no file.",
        by: null,
        agent: null,
      });
      // Someone they share a project with is named as before.
      const bobs = await leave("bob", { path: "review", body: "Its first step names no input." });
      expect((await notesOf("mira")).items.find((note) => note.id === bobs.note.id)).toMatchObject({
        by: { login: "bob" },
      });
      expect(bobs).toMatchObject({ kept: true, keeper: { id: ids.get("mira") } });
      // Closed by the keeper: its author reads what became of it, and not who said so.
      const closed = await close("mira", left.note.id, {
        state: "done",
        outcome: "It names the file now.",
      });
      expect(restPackNoteSchema.parse(await closed.json())).toMatchObject({
        by: null,
        closedBy: { id: ids.get("mira") },
      });
      expect(
        (await notesOf("eli", "?state=all")).items.find((note) => note.id === left.note.id),
      ).toMatchObject({
        state: "done",
        outcome: "It names the file now.",
        closedBy: null,
        closedAgent: null,
      });
      // An administrator sees everyone, whatever the workspace says.
      expect(
        (await notesOf("alice", "?state=all")).items.find((note) => note.id === left.note.id),
      ).toMatchObject({ by: { login: "eli" }, agent: "Codex", closedBy: { id: ids.get("mira") } });
    } finally {
      await patchWorkspace("alice", { peopleVisibility: "everyone" });
      await open("workspace");
    }
  });

  it("is bounded by how many one member leaves within an hour, whatever became of them", async () => {
    now = new Date("2026-11-25T01:00:00.000Z");
    const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
    // A script that leaves a note and takes it back, over and over: none of them is open.
    await db()
      .insert(packNotes)
      .values(
        Array.from({ length: MAX_PACK_NOTES_PER_HOUR }, (_, index) => ({
          workspaceId: workspace?.id ?? "",
          body: `looped ${index}`,
          authorId: ids.get("eli") ?? "",
          state: "dropped" as const,
          outcome: "Taken back.",
          closedById: ids.get("eli") ?? "",
          closedAt: now,
          createdAt: new Date(now.getTime() - 30 * 60_000),
        })),
      );
    const refused = await send(as("eli"), "POST", REST_ROUTES.packNotes, {
      body: "one more",
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("note.too_many");
    // Another member's are their own count; and the hour passes by itself.
    await leave("bob", { body: "Bob's, within the same hour." });
    now = new Date("2026-11-25T01:31:00.000Z");
    await leave("eli", { body: "After the hour." });
  });

  it("waits for a window the product itself calls near its limit, though it says no share of it", async () => {
    now = new Date("2026-11-26T01:00:00.000Z");
    await db()
      .update(agentRunners)
      .set({
        usage: [
          {
            name: "5-hour",
            used: null,
            near: true,
            resetsAt: "2026-11-26T20:00:00.000Z",
            at: now.toISOString(),
          },
        ],
      })
      .where(eq(agentRunners.personId, ids.get("mira") ?? ""));
    // Three on the 27th: notes were left since the last round, and the window stands until five.
    expect(await at("2026-11-26T18:00:00.000Z")).toEqual([]);
    expect(await at("2026-11-26T20:30:00.000Z")).toHaveLength(1);
  });
});

describe("a note left from a project archived since (ADR-0193)", () => {
  it("names the project still, to whoever may see it", async () => {
    // Past the hour's bound of the notes one member leaves.
    now = new Date(now.getTime() + 3 * 60 * 60_000);
    await h.project(as("alice"), {
      key: "shelved",
      name: "Shelved",
      visibility: "workspace",
    });
    const { note } = await leave("eli", {
      body: "A step of the deploy skill names a flag that is gone.",
      project: "shelved",
    });
    expect(note.project).toBe("shelved");
    const archived = await send(as("alice"), "POST", `${projectPath("shelved")}/archive`);
    expect(archived.status).toBe(200);
    // A note is of the workspace's skills, no part of the project's work: it is read as before,
    // and says where it was left from.
    for (const who of ["alice", "eli"]) {
      const read = (await notesOf(who)).items.find((item) => item.id === note.id);
      expect(read?.project).toBe("shelved");
    }
  });
});

describe("a round comes again for what the one before left (ADR-0262)", () => {
  it("is raised night after night while a note is open, rests after three that met no note left or closed, and counts no night the allowance held back", async () => {
    await patchWorkspace("alice", { packRoundAt: "03:00", packKeeperId: ids.get("mira") });
    now = new Date("2026-12-01T01:00:00.000Z");
    const eighth = await leave("alice", { body: "An eighth." });
    await leave("alice", { body: "A ninth." });
    // Three on the 2nd, where the workspace is: the round the new notes raise.
    expect(await at("2026-12-01T18:00:00.000Z")).toHaveLength(1);
    // Nothing is new on the 3rd or the 4th, and the round comes for what is open all the same.
    const second = await at("2026-12-02T18:00:00.000Z");
    expect(second).toHaveLength(1);
    expect(second[0]).toContain("none of them new since your last round");
    expect(await at("2026-12-03T18:00:00.000Z")).toHaveLength(1);
    // Three rounds since a note was last left or closed: no fourth, that night or the next.
    expect(await at("2026-12-04T18:00:00.000Z")).toEqual([]);
    expect(await at("2026-12-05T18:00:00.000Z")).toEqual([]);
    // A note closed is the round moving: the next night's is raised again.
    now = new Date("2026-12-06T01:00:00.000Z");
    expect(
      (await close("mira", eighth.note.id, { state: "done", outcome: "Says so now." })).status,
    ).toBe(200);
    expect(await at("2026-12-06T18:00:00.000Z")).toHaveLength(1);
    // The week's window stands at more than four fifths on the 8th: no wake, and the night is
    // none of the three, so that the 9th and the 10th are raised and the 11th is not.
    now = new Date("2026-12-07T01:00:00.000Z");
    await db()
      .update(agentRunners)
      .set({
        usage: [
          {
            name: "weekly",
            used: 0.85,
            resetsAt: "2026-12-08T00:00:00.000Z",
            at: now.toISOString(),
          },
        ],
      })
      .where(eq(agentRunners.personId, ids.get("mira") ?? ""));
    expect(await at("2026-12-07T18:00:00.000Z")).toEqual([]);
    expect(await at("2026-12-08T18:00:00.000Z")).toHaveLength(1);
    expect(await at("2026-12-09T18:00:00.000Z")).toHaveLength(1);
    expect(await at("2026-12-10T18:00:00.000Z")).toEqual([]);
    // A new note raises it again, as it always did.
    now = new Date("2026-12-11T01:00:00.000Z");
    await leave("alice", { body: "A tenth." });
    const woken = await at("2026-12-11T18:00:00.000Z");
    expect(woken).toHaveLength(1);
    expect(woken[0]).toContain("1 of them left since your last round");
  });

  it("is held back by the week of one model only where the account runs with that model", async () => {
    now = new Date("2026-12-12T01:00:00.000Z");
    const runningWith = (model: string | null) =>
      db()
        .update(agentRunners)
        .set({
          usage: [
            {
              name: "weekly fable",
              used: 0.86,
              resetsAt: "2026-12-20T00:00:00.000Z",
              at: "2026-12-12T01:00:00.000Z",
            },
          ],
          running: model === null ? null : { model, effort: null },
        })
        .where(eq(agentRunners.personId, ids.get("mira") ?? ""));
    // The account runs with the model the window is of: held, as any window near its limit holds.
    await runningWith("claude-fable-5-2");
    expect(await at("2026-12-12T18:00:00.000Z")).toEqual([]);
    // Nobody said what it runs with: every window counts.
    await runningWith(null);
    expect(await at("2026-12-12T18:30:00.000Z")).toEqual([]);
    // It runs with another model, whose requests that window does not count: the round comes.
    await runningWith("claude-opus-5-5");
    expect(await at("2026-12-12T19:00:00.000Z")).toHaveLength(1);
  });

  it("takes a note on a skill the console itself ships, by its name, and lists it for the keeper", async () => {
    const left = await leave("bob", {
      path: "working-the-board",
      body: "Its last report asks for no check of a page.",
    });
    expect(left.note).toMatchObject({ path: "working-the-board" });
    const kept = await notesOf("mira", "?path=working-the-board");
    expect(kept.items.map((note) => note.id)).toEqual([left.note.id]);
  });
});

describe("the round of a person who keeps the pack (ADR-0178)", () => {
  /** What Bob is told, or another, the newest first. */
  const list = async (who = "bob") =>
    (
      await readAs(
        restNotificationsSchema,
        as(who),
        `${REST_ROUTES.notifications}?limit=${MAX_NOTIFICATIONS_PAGE}`,
      )
    ).items;
  /** What the pass tells them at a moment, and nothing of what they were told before. */
  const told = async (moment: string, who = "bob") => {
    now = new Date(moment);
    const before = new Set((await list(who)).map((one) => one.id));
    // The round is written in one pass, and told of by the next, which reads the feed.
    await wakes.sweep();
    await wakes.sweep();
    return (await list(who)).filter((one) => !before.has(one.id));
  };
  const turn = (skills: boolean) =>
    send(as("bob"), "PUT", `${REST_ROUTES.notifications}/settings`, { kinds: { skills } });
  const written = async () =>
    (
      await db()
        .select({ id: events.id })
        .from(events)
        .where(eq(events.kind, "workspace.notes_waiting"))
    ).length;

  it("tells them once a night while a note is open, three nights running at most, and says nothing of the notes", async () => {
    await patchWorkspace("alice", { packRoundAt: "03:00", packKeeperId: ids.get("bob") });
    now = new Date("2026-12-14T01:00:00.000Z");
    await leave("eli", { body: "One for a person." });
    // Noon on the 14th is outside the round's hours; three on the 15th is not.
    expect(await told("2026-12-14T03:00:00.000Z")).toEqual([]);
    const first = await told("2026-12-14T18:00:00.000Z");
    expect(first).toMatchObject([
      { kind: "skills", project: null, event: { kind: "workspace.notes_waiting", actor: null } },
    ]);
    // Every member reads the workspace's feed: no name, no count and no address is in it.
    expect(first[0]?.event.data).toEqual({});
    expect(await told("2026-12-14T19:00:00.000Z")).toEqual([]);
    expect(await told("2026-12-15T18:00:00.000Z")).toHaveLength(1);
    expect(await told("2026-12-16T18:00:00.000Z")).toHaveLength(1);
    // Nothing moved in three nights: no fourth, until a note is left or closed.
    expect(await told("2026-12-17T18:00:00.000Z")).toEqual([]);
    now = new Date("2026-12-18T01:00:00.000Z");
    await leave("eli", { body: "Another for a person." });
    expect(await told("2026-12-18T18:00:00.000Z")).toHaveLength(1);
  });

  it("writes nothing down for one who turned it off, and tells them again once it is on", async () => {
    expect((await turn(false)).status).toBe(200);
    const before = await written();
    expect(await told("2026-12-19T18:00:00.000Z")).toEqual([]);
    expect(await written()).toBe(before);
    expect((await turn(true)).status).toBe(200);
    expect(await told("2026-12-20T18:00:00.000Z")).toHaveLength(1);
  });

  it("is read by nobody who keeps the pack no longer, and wakes no agent account", async () => {
    expect((await list()).some((one) => one.kind === "skills")).toBe(true);
    await patchWorkspace("alice", { packKeeperId: null });
    expect((await list()).some((one) => one.kind === "skills")).toBe(false);
    const before = await written();
    expect(await told("2026-12-21T18:00:00.000Z")).toEqual([]);
    expect(await written()).toBe(before);
    // A keeper that is an agent account is woken, and told of nothing beside.
    await patchWorkspace("alice", { packKeeperId: ids.get("mira") });
    now = new Date("2026-12-22T01:00:00.000Z");
    await db()
      .update(agentRunners)
      .set({ usage: [] })
      .where(eq(agentRunners.personId, ids.get("mira") ?? ""));
    expect(await at("2026-12-22T18:00:00.000Z")).toHaveLength(1);
    expect(await written()).toBe(before);
  });

  it("tells an agent account whose runner this console never heard, one at another console (ADR-0394), and none it wakes", async () => {
    ids.set("noor", await makeAgent(as("alice"), { login: "noor", handle: "noor", name: "Noor" }));
    cookies.set("noor", await h.signIn("noor"));
    await patchWorkspace("alice", { packKeeperId: ids.get("noor") });
    expect(await told("2026-12-23T18:00:00.000Z", "noor")).toMatchObject([
      { kind: "skills", event: { kind: "workspace.notes_waiting" } },
    ]);
    expect(await told("2026-12-23T19:00:00.000Z", "noor")).toEqual([]);
    // Off by its own settings as by anybody's.
    const off = { kinds: { skills: false } };
    await send(as("noor"), "PUT", `${REST_ROUTES.notifications}/settings`, off);
    const before = await written();
    expect(await told("2026-12-24T18:00:00.000Z", "noor")).toEqual([]);
    expect(await written()).toBe(before);
    await send(as("noor"), "PUT", `${REST_ROUTES.notifications}/settings`, {
      kinds: { skills: true },
    });
    // Once its runner is here, its round is a wake.
    await db()
      .update(agentRunners)
      .set({ heardAt: now })
      .where(eq(agentRunners.personId, ids.get("noor") ?? ""));
    expect(await told("2026-12-25T18:00:00.000Z", "noor")).toEqual([]);
    expect(await written()).toBe(before);
  });

  it("tells one whose runner this console heard once and hears no more as well, and leaves its wake for a machine that was off (ADR-0394)", async () => {
    const rounds = async () =>
      (
        await db()
          .select({ key: agentSignals.key })
          .from(agentSignals)
          .where(eq(agentSignals.personId, ids.get("noor") ?? ""))
      ).filter((one) => one.key === PACK_ROUND_KEY).length;
    const before = await rounds();
    now = new Date("2026-12-26T01:00:00.000Z");
    await leave("eli", { body: "Another for the one who moved." });
    await db()
      .update(agentRunners)
      .set({ heardAt: new Date("2026-10-01T08:00:00.000Z"), state: "unheard" })
      .where(eq(agentRunners.personId, ids.get("noor") ?? ""));
    expect(await told("2026-12-26T18:00:00.000Z", "noor")).toMatchObject([
      { kind: "skills", event: { kind: "workspace.notes_waiting" } },
    ]);
    expect(await rounds()).toBe(before + 1);
    expect(await told("2026-12-26T19:00:00.000Z", "noor")).toEqual([]);
    expect(await rounds()).toBe(before + 1);
    // So is one that was stopped here, as where its runner was moved for good.
    await db()
      .update(agentRunners)
      .set({ state: "stopped", stopSignal: 1 })
      .where(eq(agentRunners.personId, ids.get("noor") ?? ""));
    now = new Date("2026-12-27T01:00:00.000Z");
    await leave("eli", { body: "One while it is stopped here." });
    expect(await told("2026-12-27T18:00:00.000Z", "noor")).toMatchObject([
      { kind: "skills", event: { kind: "workspace.notes_waiting" } },
    ]);
    expect(await rounds()).toBe(before + 2);
    // One that turned the kind off has the wake alone.
    await send(as("noor"), "PUT", `${REST_ROUTES.notifications}/settings`, {
      kinds: { skills: false },
    });
    now = new Date("2026-12-28T01:00:00.000Z");
    await leave("eli", { body: "And one more." });
    const raised = await written();
    expect(await told("2026-12-28T18:00:00.000Z", "noor")).toEqual([]);
    expect(await rounds()).toBe(before + 3);
    expect(await written()).toBe(raised);
  });
});
