import {
  agentPath,
  MAX_WORKSPACE_LINE_LENGTH,
  projectPath,
  REST_ROUTES,
  restEventsSchema,
  restMeSchema,
  restNotificationSettingsSchema,
  restNotificationsSchema,
  restSignalsSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { notifications } from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { apiOf, boardOf, errorOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// What someone new meets (ADR-0346, ADR-0347, ADR-0348): what a workspace says to whoever is not
// in, written by an administrator and read by anyone as text and an address over https; and the
// notification a member is given when they are put in a project. On a database of its own, with
// the worker's pass run by hand.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice", "dana"],
  listed: ["alice", "dana", "bob", "eli"],
  clock: { now: () => now },
});
const { send, readAs, idOf, makeAgent } = apiOf(h);

let wakes: BoardWakes;
let alice: string;
let dana: string;
let bob: string;
let eli: string;
let mira: string;
let bobId: string;
let eliId: string;
let danaId: string;
let miraId: string;
const now = new Date("2026-12-28T09:00:00.000Z");

/** Nobody: a request with no session and no token. */
const NOBODY = {};
const patch = (as: string, body: unknown) => send(as, "PATCH", REST_ROUTES.workspace, body);
const workspaceOf = async (as: string | typeof NOBODY) =>
  (await readAs(restMeSchema, as, REST_ROUTES.me)).workspace;
/** What the workspace's feed says changed, oldest first. */
const changes = async () =>
  (await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)).items
    .filter((event) => event.kind === "workspace.updated")
    .map((event) => event.data.fields);
/** What a refusal says, with its code. */
const refusalOf = async (response: Response) => {
  const body = (await response.clone().json()) as { error: { message: string } };
  return { status: response.status, code: await errorOf(response), says: body.error.message };
};
const members = (key: string) => projectPath(key, "members");
const add = (as: string, key: string, personId: string, role?: string) =>
  send(as, "POST", members(key), role === undefined ? { personId } : { personId, role });
/** A member's notifications after the worker's next pass: why each, and what happened where. */
const told = async (cookie: string) => {
  await wakes.sweep();
  const page = await readAs(restNotificationsSchema, cookie, REST_ROUTES.notifications);
  return {
    ...page,
    said: page.items.map((one) => ({
      kind: one.kind,
      event: one.event.kind,
      project: one.project?.key ?? null,
    })),
  };
};
/** How many notifications of being put in a project a member was ever made, whatever they may read now. */
const made = async (personId: string) =>
  (
    await drizzleOf(h.database)
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.personId, personId), eq(notifications.kind, "added")))
  ).length;

beforeAll(async () => {
  alice = await h.signIn("alice");
  dana = await h.signIn("dana");
  bob = await h.signIn("bob");
  eli = await h.signIn("eli");
  bobId = await idOf(bob);
  eliId = await idOf(eli);
  danaId = await idOf(dana);
  await h.project(alice, { key: "vault", name: "Vault", visibility: "private" });
  await h.project(alice, { key: "den", name: "Den", visibility: "private" });
  miraId = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
  mira = await h.signIn("carol");
  wakes = wakesOf(h, { now: () => now });
  // What making the account wrote is read and behind.
  await wakes.sweep();
});

afterAll(async () => {
  await wakes?.close();
});

describe("what a workspace says to whoever is not in (ADR-0346, ADR-0347)", () => {
  const said = {
    signInNote: "Not a member yet? Ask to join.",
    signInLink: "https://chat.example/join",
    contact: "privacy@acme.example",
    policyLink: "https://acme.example/privacy",
  };

  it("is written by an administrator alone, and read by anyone, signed in or not", async () => {
    // Nothing said: nobody is told a line, and of the workspace still only what the sign-in
    // page shows.
    const before = await workspaceOf(NOBODY);
    expect(before).toMatchObject({
      signInNote: null,
      signInLink: null,
      contact: null,
      policyLink: null,
    });
    // A member writes none of it, and nobody at all.
    expect(await refusalOf(await patch(bob, said))).toMatchObject({
      status: 403,
      code: "auth.forbidden",
    });
    expect((await send(NOBODY, "PATCH", REST_ROUTES.workspace, said)).status).not.toBe(200);
    expect(await workspaceOf(NOBODY)).toEqual(before);
    // An administrator's words are kept trimmed, and answered as the workspace is.
    const written = await patch(alice, { ...said, signInNote: `  ${said.signInNote}  ` });
    expect(written.status).toBe(200);
    expect(restWorkspaceSchema.parse(await written.json())).toMatchObject(said);
    // Anyone reads them: nobody signed in, with nothing more of the workspace than before, and
    // a member with the rest of it.
    const nobody = await workspaceOf(NOBODY);
    expect(nobody).toMatchObject(said);
    expect(Object.keys(nobody).sort()).toEqual(Object.keys(before).sort());
    expect(nobody).not.toHaveProperty("handle");
    expect(nobody).not.toHaveProperty("peopleVisibility");
    expect(await workspaceOf(bob)).toMatchObject({ ...said, peopleVisibility: "everyone" });
    // The feed names the settings that changed, and says none of their words.
    expect((await changes()).at(-1)).toEqual(["signInNote", "signInLink", "contact", "policyLink"]);
    const feed = await (await send(alice, "GET", `${REST_ROUTES.events}?after=0`)).text();
    expect(feed).not.toContain("chat.example");
    // null takes one away and leaves the others; what is already so writes nothing.
    const events = (await changes()).length;
    expect((await patch(alice, { signInLink: null })).status).toBe(200);
    expect(await workspaceOf(NOBODY)).toMatchObject({ ...said, signInLink: null });
    expect((await patch(alice, { signInNote: said.signInNote })).status).toBe(200);
    expect(await changes()).toHaveLength(events + 1);
    expect((await changes()).at(-1)).toEqual(["signInLink"]);
  });

  it("takes a line as text and an address over https alone, each bounded", async () => {
    const before = await workspaceOf(NOBODY);
    const refused = async (body: unknown, names: string) => {
      const refusal = await refusalOf(await patch(alice, body));
      expect(refusal, JSON.stringify(body)).toMatchObject({ status: 400, code: "request.invalid" });
      expect(refusal.says, JSON.stringify(body)).toContain(`${names}:`);
    };
    // A line: one line, bounded, with something in it and nothing that hides.
    await refused({ signInNote: "x".repeat(MAX_WORKSPACE_LINE_LENGTH + 1) }, "signInNote");
    await refused({ signInNote: "   " }, "signInNote");
    await refused({ contact: "Ask Dana\nor Eli" }, "contact");
    await refused({ contact: "Ask\u0000Dana" }, "contact");
    await refused({ contact: 7 }, "contact");
    // Nor a line of fillers, soft hyphens or blanks alone, which would be drawn as an empty one.
    for (const unseen of ["\u3164", "\u2800", "\u00ad", "\u3164 \u2800"]) {
      await refused({ signInNote: unseen }, "signInNote");
      await refused({ contact: unseen }, "contact");
    }
    // Nor a line with a character that hides beside what a reader sees: the one that joins an
    // emoji from several, tag characters, which spell words no person sees and an agent reads,
    // a filler, a soft hyphen, a mark that turns the writing. The words say what is wrong.
    for (const hidden of [
      "Ask \u{1F469}\u200D\u{1F4BB}",
      "Ask Dana.\u{E0073}\u{E0061}\u{E0079}",
      "Ask\u3164Dana",
      "Ask Da\u00ADna",
      "Ask \u061CDana",
      "Ask \u202EanaD",
    ]) {
      const refusal = await refusalOf(await patch(alice, { contact: hidden }));
      expect(refusal, JSON.stringify(hidden)).toMatchObject({ status: 400 });
      expect(refusal.says).toContain("contact: one line");
      expect(refusal.says).toContain("no character that hides");
      await refused({ signInNote: hidden }, "signInNote");
    }
    // An address: over https, and nothing that runs.
    for (const address of [
      "http://chat.example/join",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//chat.example/join",
      "chat.example/join",
      `https://chat.example/${"x".repeat(2100)}`,
      // What the pages would not show, and what would show anyone a user or a password.
      "https:chat.example/join",
      "https://chat.example/join us",
      "https://user:pass@chat.example/",
      "https://github.com@evil.example/",
      "https://chat.example\\@evil.example/",
      "https://chat.example/\u3164",
      // A host that is not written plainly: a look-alike of a slash, a third slash, a `%`.
      "https://github.com\u2044login.evil.example/",
      "https:///chat.example/join",
      "https://%67ithub.com/",
    ]) {
      await refused({ signInLink: address }, "signInLink");
      await refused({ policyLink: address }, "policyLink");
    }
    // One that does not read refuses the whole patch: nothing of it is kept.
    await refused({ signInNote: "Ask to join.", signInLink: "http://chat.example" }, "signInLink");
    expect(await workspaceOf(NOBODY)).toEqual(before);
    // What looks like markup is kept as the text it is, at the longest a line may be: the pages
    // draw it as text.
    const marked = `<b>Join</b> ${"x".repeat(MAX_WORKSPACE_LINE_LENGTH - 12)}`;
    expect(marked).toHaveLength(MAX_WORKSPACE_LINE_LENGTH);
    expect((await patch(alice, { signInNote: marked })).status).toBe(200);
    expect((await workspaceOf(NOBODY)).signInNote).toBe(marked);
    // A plain emoji is something a reader sees, with the selector that says how it is drawn.
    const plain = "Ask Dana \u2764\uFE0F \u{1F44B}";
    expect((await patch(alice, { contact: plain })).status).toBe(200);
    expect((await workspaceOf(NOBODY)).contact).toBe(plain);
    expect((await patch(alice, { contact: before.contact ?? null })).status).toBe(200);
  });
});

describe("being put in a project (ADR-0348)", () => {
  it("tells the member who was put in, once, under a kind of its own, and nobody else", async () => {
    // On for a person and for an agent account who chose nothing.
    for (const member of [bob, mira]) {
      const settings = await readAs(
        restNotificationSettingsSchema,
        member,
        `${REST_ROUTES.notifications}/settings`,
      );
      expect(settings.kinds.added).toBe(true);
      expect(settings.defaults.added).toBe(true);
    }
    const unread = (await told(bob)).unread;
    expect((await add(alice, "vault", bobId)).status).toBe(201);
    const page = await told(bob);
    expect(page.said[0]).toEqual({
      kind: "added",
      event: "project.member_added",
      project: "vault",
    });
    expect(page.items[0]?.event.data).toMatchObject({ login: "bob", role: "member", key: "vault" });
    expect(page.unread).toBe(unread + 1);
    // A pass over nothing new tells nobody again.
    await wakes.sweep();
    expect(await made(bobId)).toBe(1);
    // Whoever did it is told nothing of it, and nobody else of the project or out of it.
    expect((await told(alice)).said.some((one) => one.kind === "added")).toBe(false);
    expect((await told(eli)).said.some((one) => one.kind === "added")).toBe(false);
    expect(await made(eliId)).toBe(0);
  });

  it("tells nobody who put themselves in, who turned it off, or who is out again when the board reads it", async () => {
    // An administrator who lists themselves did it themselves.
    expect((await add(dana, "den", danaId, "owner")).status).toBe(201);
    await wakes.sweep();
    expect(await made(danaId)).toBe(0);
    // A member who turned the kind off is told nothing of it.
    expect(
      (
        await send(eli, "PUT", `${REST_ROUTES.notifications}/settings`, {
          kinds: { added: false },
        })
      ).status,
    ).toBe(200);
    expect((await add(alice, "vault", eliId)).status).toBe(201);
    await wakes.sweep();
    expect(await made(eliId)).toBe(0);
    // Put in and taken out before the board read it: there is no project of theirs to look at.
    expect((await add(alice, "den", bobId)).status).toBe(201);
    expect((await send(alice, "DELETE", `${members("den")}/${bobId}`)).status).toBe(204);
    await wakes.sweep();
    expect(await made(bobId)).toBe(1);
    // Put in again, they are told, of this time.
    expect((await add(alice, "den", bobId)).status).toBe(201);
    expect((await told(bob)).said[0]).toEqual({
      kind: "added",
      event: "project.member_added",
      project: "den",
    });
    expect(await made(bobId)).toBe(2);
  });

  it("tells an agent account as it tells a person, in a signal that waits for its next turn (ADR-0214)", async () => {
    expect((await add(alice, "vault", miraId, "owner")).status).toBe(201);
    const page = await told(mira);
    expect(page.said[0]).toEqual({
      kind: "added",
      event: "project.member_added",
      project: "vault",
    });
    const signals = (await readAs(restSignalsSchema, alice, agentPath("mira", "signals"))).items;
    const signal = signals.find((one) => one.key === "project:vault");
    // It asks nothing of the account, so it begins no turn; the console's own words, with the
    // command that reads the project.
    expect(signal).toMatchObject({
      kind: "wake",
      waits: true,
      text: "You were put in the project vault, as an owner of it. Read what it is for: console project vault",
    });
    expect(await made(miraId)).toBe(1);
  });
});
