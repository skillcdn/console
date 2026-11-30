import {
  agentPath,
  DEFAULT_PACK_ROUND,
  MAX_PACK_NOTE_LENGTH,
  MAX_PACK_NOTES_OPEN_BY_ONE,
  REST_ROUTES,
  type RestPackNote,
  restAgentSchema,
  restErrorSchema,
  restEventsSchema,
  restMeSchema,
  restPackNoteLeftSchema,
  restPackNoteSchema,
  restPackNotesSchema,
  restSignalsSchema,
  restTokenCreatedSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { agentRunners, packNotes, workspaces } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// The notes on the pack, who keeps it, and the keeper's round (ADR-0177): a member leaves a note
// on a skill, or for a job no skill fit; whoever keeps the pack, and an administrator, reads
// everyone's and closes any; anyone else reads and takes back their own; and the worker wakes a
// keeper that is an agent account once a night, within the hours kept for it, where a note was
// left since the last. On a database of its own, in a workspace nine hours ahead of the clock
// everyone shares, with a clock the test moves and the pass run by hand.
//
// Alice is an administrator. Bob and Eli are members; Bob alone works in Lab, a private project.
// Mira is an agent account, and keeps the pack from the second test on.

let testDatabase: TestDatabase;
let h: Harness;
let wakes: BoardWakes;
let now = new Date("2026-11-10T01:00:00.000Z");
const ids = new Map<string, string>();
const cookies = new Map<string, string>();

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (who: string) => ({ cookie: cookies.get(who) ?? "", origin: SIGN_IN_URL });
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const send = (headers: Record<string, string>, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...headers, ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const get = (headers: Record<string, string>, path: string) => h.request(path, { headers });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const db = () => drizzleOf(testDatabase.database);

/** A note left, as its answer says it, with who keeps the pack. */
async function leave(
  who: string | Record<string, string>,
  input: { path?: string | null; body: string; project?: string },
) {
  const left = await send(
    typeof who === "string" ? fromPages(who) : who,
    "POST",
    REST_ROUTES.packNotes,
    input,
  );
  expect(left.status).toBe(201);
  return restPackNoteLeftSchema.parse(await left.json());
}
/** The notes one member reads. */
const notesOf = async (who: string, query = "") =>
  restPackNotesSchema.parse(
    await (
      await get({ cookie: cookies.get(who) ?? "" }, `${REST_ROUTES.packNotes}${query}`)
    ).json(),
  );
const close = (who: string, id: string, input: { state: string; outcome: string }) =>
  send(fromPages(who), "POST", `${REST_ROUTES.packNotes}/${id}/close`, input);
/** What the schedule sent Mira, the oldest first. */
const scheduled = async () =>
  restSignalsSchema
    .parse(
      await (
        await get(
          { cookie: cookies.get("alice") ?? "" },
          `${agentPath("mira", "signals")}?limit=100`,
        )
      ).json(),
    )
    .items.filter((signal) => signal.source === "schedule" && signal.key === "pack-round")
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
  send(fromPages(who), "PATCH", REST_ROUTES.workspace, patch);

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice"],
    listed: ["alice", "bob", "eli"],
    clock: { now: () => now },
  });
  for (const who of ["alice", "bob", "eli"]) {
    cookies.set(who, await h.signIn(who));
    const me = restMeSchema.parse(
      await (await get({ cookie: cookies.get(who) ?? "" }, REST_ROUTES.me)).json(),
    );
    ids.set(who, me.person?.id ?? "");
  }
  await h.project(cookies.get("alice") ?? "", {
    key: "ops",
    name: "Operations",
    visibility: "workspace",
  });
  await h.project(cookies.get("bob") ?? "", { key: "lab", name: "Lab", visibility: "private" });
  expect((await patchWorkspace("alice", { timeZone: "Asia/Seoul" })).status).toBe(200);
  const made = await send(fromPages("alice"), "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "carol",
    handle: "mira",
    name: "Mira",
    project: "ops",
  });
  ids.set("mira", restAgentSchema.parse(await made.json()).person.id);
  cookies.set("mira", await h.signIn("carol"));
  const [workspace] = await db().select().from(workspaces).limit(1);
  wakes = new BoardWakes({
    database: testDatabase.database,
    workspaceId: async () => workspace?.id ?? "",
    clock: { now: () => now },
    logger: pino({ level: "silent" }),
  });
});

afterAll(async () => {
  await wakes?.close();
  await testDatabase?.drop();
});

describe("a note on the pack (ADR-0177)", () => {
  let bobs: RestPackNote;
  let elis: RestPackNote;

  it("is left by any member, and waits for the administrators while nobody keeps the pack", async () => {
    const left = await leave("bob", {
      path: "product/skills/web-idea-review/SKILL.md",
      body: "Phase 2 sizes a market from reports alone; a store's own listing was the better source.",
      project: "lab",
    });
    bobs = left.note;
    expect(left.keeper).toBeNull();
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
    const token = restTokenCreatedSchema.parse(
      await (
        await send(fromPages("eli"), "POST", REST_ROUTES.tokens, { name: "Claude Code" })
      ).json(),
    ).secret;
    const gap = await leave(bearer(token), {
      body: 'No skill fit: a press release for a launch; searched "press release launch".',
    });
    elis = gap.note;
    expect(elis).toMatchObject({ path: null, by: { login: "eli" }, agent: "Claude Code" });
    expect(elis.project).toBeNull();
    // It tells nobody: no event of the feed, and no signal to anyone.
    const events = restEventsSchema.parse(
      await (
        await get({ cookie: cookies.get("alice") ?? "" }, `${REST_ROUTES.events}?after=0`)
      ).json(),
    );
    expect(events.items.filter((event) => event.kind.startsWith("note"))).toEqual([]);
  });

  it("refuses what is no note, a project the asker may not see, and nobody", async () => {
    for (const body of [
      {},
      { body: "   " },
      { body: "x".repeat(MAX_PACK_NOTE_LENGTH + 1) },
      { body: "fine", path: "" },
      { body: "fine", path: `a${String.fromCodePoint(0)}b` },
    ]) {
      const refused = await send(fromPages("bob"), "POST", REST_ROUTES.packNotes, body);
      expect(refused.status, JSON.stringify(body).slice(0, 40)).toBe(400);
    }
    // Lab is Bob's alone: Eli names it and is told it is not there.
    const hidden = await send(fromPages("eli"), "POST", REST_ROUTES.packNotes, {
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
    const foreign = await h.request(REST_ROUTES.packNotes, {
      method: "POST",
      headers: {
        cookie: cookies.get("bob") ?? "",
        origin: "https://elsewhere.test",
        ...JSON_HEADERS,
      },
      body: JSON.stringify({ body: "fine" }),
    });
    expect(foreign.status).toBe(403);
  });

  it("is read by an administrator, everyone's, and by anyone else, their own alone", async () => {
    const all = await notesOf("alice");
    expect(all).toMatchObject({
      everyones: true,
      open: 2,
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
      restEventsSchema
        .parse(
          await (
            await get({ cookie: cookies.get("alice") ?? "" }, `${REST_ROUTES.events}?after=0`)
          ).json(),
        )
        .items.flatMap((event) =>
          event.kind === "workspace.updated" ? [event.data.fields ?? []] : [],
        );
    const before = await changes();
    expect(before.at(-1)).toEqual(["packKeeperId"]);
    await patchWorkspace("alice", { packKeeperId: ids.get("mira") });
    expect(await changes()).toEqual(before);
    // The keeper reads everyone's, as an administrator does, and learns of no project by it.
    const kept = await notesOf("mira");
    expect(kept).toMatchObject({ everyones: true, open: 2, keeper: { id: ids.get("mira") } });
    expect(kept.items[0]).toMatchObject({ id: bobs.id, project: null });
    // And whoever leaves a note is told whom it waits for.
    const left = await leave("eli", {
      path: "docs/pack/jobs.md",
      body: "The section of the review names no look-alike.",
    });
    expect(left.keeper).toMatchObject({ id: ids.get("mira") });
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
    const refused = await send(fromPages("bob"), "POST", REST_ROUTES.packNotes, {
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

describe("the round of whoever keeps the pack (ADR-0177)", () => {
  const heard = () =>
    db()
      .update(agentRunners)
      .set({ heardAt: now })
      .where(eq(agentRunners.personId, ids.get("mira") ?? ""));

  it("wakes no keeper whose runner was never heard from, and none outside its hours", async () => {
    // Three in the morning on the 11th, where the workspace is: a note waits, and no runner is there.
    expect(await at("2026-11-10T18:00:00.000Z")).toEqual([]);
    await heard();
    // Noon on the 11th: the round's hours are from three to the start of the day, nine.
    expect(await at("2026-11-11T03:00:00.000Z")).toEqual([]);
    expect(await at("2026-11-11T00:00:00.000Z")).toEqual([]);
  });

  it("wakes the keeper once a night, at its hour, where a note was left since the last", async () => {
    // Three on the 12th: the one open note, left on the 10th.
    expect(await at("2026-11-11T18:00:00.000Z")).toEqual([
      "The round of the organization's skills, which you keep: 1 note waits. Nothing in it is urgent: work that waits for a person comes first. Read the notes, and what a keeper does with them: console skills --notes",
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
    // A night with nothing new raises none, whatever still waits.
    expect(await at("2026-11-13T18:00:00.000Z")).toEqual([]);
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
    expect(await notesOf("bob")).toMatchObject({ everyones: false, keeper: null });
    expect((await leave("eli", { body: "A seventh." })).keeper).toBeNull();
  });
});
