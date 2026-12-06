import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  MAX_AGENT_FOLLOWED,
  MAX_AGENT_LISTENED,
  REST_ROUTES,
  restClaimSchema,
  restConnectionSchema,
  restErrorSchema,
  restListensSchema,
  restRunnerHeartbeatSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// Where an agent account listens at a messenger by its own word (ADR-0190, ADR-0216): a thread
// it follows or let go, a conversation it left out of what is gathered for it; said by the
// account itself, kept with it, read by its runner and its supervisors, and counted for the
// heartbeat.
// On a database of its own.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let bob: string;
let mira: string;
let otis: string;
/** The secret of Mira's command, signed in as the account itself: her runner's one credential. */
let command: string;

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const get = (headers: Record<string, string>, path: string) => h.request(path, { headers });
const send = (headers: Record<string, string>, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...headers, ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;

const OWN = agentPath("me", "listens");
const RUNNER = agentPath("me", "runner");
const say = (headers: Record<string, string>, body: unknown) => send(headers, "POST", OWN, body);
const said = async (body: unknown) =>
  restListensSchema.parse(await (await say(bearer(command), body)).json());
const kept = async (headers: Record<string, string>, handle = "me") =>
  restListensSchema.parse(await (await get(headers, agentPath(handle, "listens"))).json());
const placesOf = (listens: { items: { source: string; place: string; off: boolean }[] }) =>
  listens.items.map((item) => `${item.source}:${item.place}${item.off ? " off" : ""}`);
const heartbeat = async () =>
  restRunnerHeartbeatSchema.parse(
    await (
      await send(bearer(command), "PUT", RUNNER, {
        state: "running",
        reason: "started",
        delivered: 0,
        session: null,
        machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
        runner: "0.6.5",
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        offers: { models: [], efforts: [], steer: true, images: true, resume: true },
        running: { model: null, effort: null },
      })
    ).json(),
  );

/** A command signed in as whoever the cookie carries: the secret of its session. */
async function commandOf(cookie: string): Promise<string> {
  const begun = await send({}, "POST", REST_ROUTES.connect, { agent: "console", as: "self" });
  const connection = restConnectionSchema.parse(await begun.json());
  await send(fromPages(cookie), "POST", connectPath(connection.code, "approve"));
  const claim = restClaimSchema.parse(
    await (await send({}, "POST", CLAIM_PATH, { secret: connection.secret })).json(),
  );
  if (claim.status !== "signed_in") {
    throw new Error("the command was not signed in");
  }
  return claim.secret;
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice"],
    listed: ["alice", "bob"],
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  // Alice makes the accounts, and is whom they report to: their supervisor. Bob sees them and
  // supervises neither, and neither account supervises the other.
  for (const [login, handle, name] of [
    ["carol", "mira", "Mira"],
    ["acme-otis", "otis", "Otis"],
  ]) {
    await send(fromPages(alice), "POST", REST_ROUTES.agents, { host: "gh", login, handle, name });
  }
  mira = await h.signIn("carol");
  otis = await h.signIn("acme-otis");
  command = await commandOf(mira);
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

describe("where an agent account listens by its own word (ADR-0190, ADR-0216)", () => {
  it("is nowhere until the account says, and the heartbeat counts no saying", async () => {
    expect(await kept(bearer(command))).toEqual({ items: [], revision: 0 });
    expect((await heartbeat()).listens).toBe(0);
  });

  it("keeps a conversation the account leaves out, on its command or from the console's own pages, counts each saying, and keeps none that is said without off", async () => {
    const first = await said({ listens: [{ source: "slack", place: "C0OPS", off: true }] });
    expect(placesOf(first)).toEqual(["slack:C0OPS off"]);
    expect(first.revision).toBe(1);
    expect(first.items[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await heartbeat()).listens).toBe(1);
    // Said again the same, nothing is written and nothing counted.
    expect(
      (await said({ listens: [{ source: "slack", place: "C0OPS", off: true }] })).revision,
    ).toBe(1);
    // From its own pages, signed in as itself: another, of another source.
    const pages = await say(fromPages(mira), {
      listens: [{ source: "chat", place: "room.7", off: true }],
    });
    expect(pages.status).toBe(200);
    expect(placesOf(restListensSchema.parse(await pages.json()))).toEqual([
      "chat:room.7 off",
      "slack:C0OPS off",
    ]);
    expect((await heartbeat()).listens).toBe(2);
    // Said without off, it is put back: kept no more. No conversation is heard whole, so one
    // that was never left out keeps nothing and counts nothing.
    const back = await said({ listens: [{ source: "chat", place: "room.7" }] });
    expect(placesOf(back)).toEqual(["slack:C0OPS off"]);
    expect(back.revision).toBe(3);
    const whole = await said({ listens: [{ source: "chat", place: "room.9" }] });
    expect(placesOf(whole)).toEqual(["slack:C0OPS off"]);
    expect(whole.revision).toBe(3);
  });

  it("keeps a thread as followed or as let go, each word counted from when it was last said", async () => {
    const THREAD = "C0OPS:1762800000.000100";
    const followed = await said({ listens: [{ source: "slack", place: THREAD }] });
    expect(placesOf(followed)).toEqual(["slack:C0OPS off", `slack:${THREAD}`]);
    const at = followed.items[1]?.at ?? "";
    // Let go, the word stays: the account's runner follows a thread by itself too. Of a thread
    // nobody followed by a word as well.
    const gone = await said({
      listens: [
        { source: "slack", place: THREAD, off: true },
        { source: "slack", place: "C0ELSE:1762800001.000200", off: true },
      ],
    });
    expect(placesOf(gone)).toEqual([
      "slack:C0ELSE:1762800001.000200 off",
      "slack:C0OPS off",
      `slack:${THREAD} off`,
    ]);
    // Said again, a thread's word is counted anew, and so is the saying.
    const again = await said({ listens: [{ source: "slack", place: THREAD }] });
    expect(again.revision).toBe(gone.revision + 1);
    expect(Date.parse(again.items[2]?.at ?? "")).toBeGreaterThanOrEqual(Date.parse(at));
    expect(again.items[2]?.off).toBe(false);
  });

  it("is read by the account and by its supervisors, and by nobody else", async () => {
    const own = await kept(bearer(command));
    expect(own.items.length).toBe(3);
    // By its handle too, signed in as itself, and in its browser.
    expect(await kept(bearer(command), "mira")).toEqual(own);
    expect(await kept({ cookie: mira })).toEqual(own);
    // Its supervisor: an administrator, and whom it reports to.
    expect(await kept({ cookie: alice }, "mira")).toEqual(own);
    // Whoever sees the account and does not supervise it, a person or another agent account.
    for (const cookie of [bob, otis]) {
      const refused = await get({ cookie }, agentPath("mira", "listens"));
      expect(refused.status).toBe(403);
      expect(await errorOf(refused)).toBe("auth.forbidden");
    }
    expect((await get({}, agentPath("mira", "listens"))).status).toBe(401);
    expect((await get({ cookie: alice }, agentPath("nobody", "listens"))).status).toBe(404);
    // A person has none of their own.
    const person = await get({ cookie: alice }, OWN);
    expect(person.status).toBe(404);
    expect(await errorOf(person)).toBe("agent.not_found");
    // Another account's own is its own: Otis listens nowhere.
    expect(await kept({ cookie: otis })).toEqual({ items: [], revision: 0 });
  });

  it("is the account's own to say: no supervisor, no other account, no token it made and no other origin", async () => {
    const one = { listens: [{ source: "slack", place: "C0MINE", off: true }] };
    // A supervisor says nothing for it: the route is the account's own, and a person has none.
    const supervisor = await say(fromPages(alice), one);
    expect(supervisor.status).toBe(404);
    expect(await errorOf(supervisor)).toBe("agent.not_found");
    expect((await send(fromPages(alice), "POST", agentPath("mira", "listens"), one)).status).toBe(
      404,
    );
    // A token the account made is not the account.
    const made = await send(fromPages(mira), "POST", REST_ROUTES.tokens, { name: "a helper" });
    const token = restTokenCreatedSchema.parse(await made.json()).secret;
    const helper = await say(bearer(token), one);
    expect(helper.status).toBe(403);
    expect(await errorOf(helper)).toBe("agent.own_command");
    // A browser's session changes something from the console's own pages alone.
    const foreign = await say({ cookie: mira, origin: "https://elsewhere.example" }, one);
    expect(foreign.status).toBe(403);
    expect((await say({ origin: SIGN_IN_URL }, one)).status).toBe(401);
    // Another account says its own, and nothing of Mira's changes.
    const before = await kept(bearer(command));
    const others = await say(fromPages(otis), one);
    expect(placesOf(restListensSchema.parse(await others.json()))).toEqual(["slack:C0MINE off"]);
    expect(await kept(bearer(command))).toEqual(before);
  });

  it("takes nothing a runner of before moves from its runner.json: no conversation is heard whole (ADR-0216)", async () => {
    const late = await say(fromPages(otis), {
      listens: [{ source: "slack", place: "C0OLD" }],
      moved: true,
    });
    expect(late.status).toBe(200);
    expect(placesOf(restListensSchema.parse(await late.json()))).toEqual(["slack:C0MINE off"]);
    // An account that never said anything: nothing is kept and nothing counted, whatever is
    // said as moved.
    await send(fromPages(alice), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-juno",
      handle: "nova",
      name: "Nova",
    });
    const nova = await h.signIn("acme-juno");
    for (const listens of [
      [
        { source: "slack", place: "C0ONE" },
        { source: "slack", place: "C0TWO" },
      ],
      [{ source: "slack", place: "C0ONE", off: true }],
    ]) {
      const answered = await say(fromPages(nova), { listens, moved: true });
      expect(answered.status).toBe(200);
      expect(restListensSchema.parse(await answered.json())).toEqual({ items: [], revision: 0 });
    }
  });

  it("lists a conversation said before one was no longer heard whole as it was kept, takes the word away where it is said without off, and makes it one left out with off (ADR-0216)", async () => {
    // Kept by a console of before, where an account said that it hears a conversation whole:
    // written as that console wrote it, since no saying keeps one any more.
    await drizzleOf(testDatabase.database).execute(sql`
      insert into agent_listens (person_id, source, place, off, set_at)
      select agent_listens.person_id, 'slack', said.place, false, now()
      from agent_listens, (values ('C0WHOLE'), ('C0WAS')) as said(place)
      where agent_listens.source = 'slack' and agent_listens.place = 'C0MINE'`);
    const read = await kept({ cookie: otis });
    expect(placesOf(read)).toEqual(["slack:C0MINE off", "slack:C0WAS", "slack:C0WHOLE"]);
    // Said without off, the word is taken away, as one left out is put back.
    const away = restListensSchema.parse(
      await (await say(fromPages(otis), { listens: [{ source: "slack", place: "C0WAS" }] })).json(),
    );
    expect(placesOf(away)).toEqual(["slack:C0MINE off", "slack:C0WHOLE"]);
    expect(away.revision).toBe(read.revision + 1);
    // Said with off, it is a conversation left out.
    const out = restListensSchema.parse(
      await (
        await say(fromPages(otis), { listens: [{ source: "slack", place: "C0WHOLE", off: true }] })
      ).json(),
    );
    expect(placesOf(out)).toEqual(["slack:C0MINE off", "slack:C0WHOLE off"]);
    expect(out.revision).toBe(read.revision + 2);
  });

  it("refuses one conversation more than an account leaves out, whole, and lets the oldest thread go for one more", async () => {
    const before = await kept(bearer(command));
    const out = before.items.filter((item) => !item.place.includes(":") && item.off).length;
    const room = Array.from({ length: MAX_AGENT_LISTENED - out }, (_, index) => ({
      source: "slack",
      place: `C0ROOM${index}`,
      off: true,
    }));
    expect((await said({ listens: room })).items.length).toBe(before.items.length + room.length);
    // One more, said with one that would fit: nothing of the request is kept.
    const full = await say(bearer(command), {
      listens: [
        { source: "slack", place: "C0OPS:1762800002.000300" },
        { source: "slack", place: "C0MORE", off: true },
      ],
    });
    expect(full.status).toBe(409);
    expect(await errorOf(full)).toBe("agent.too_many_listens");
    const after = await kept(bearer(command));
    expect(placesOf(after)).not.toContain("slack:C0OPS:1762800002.000300");
    expect(after.revision).toBe(before.revision + 1);
    // One put back makes room for one.
    await said({ listens: [{ source: "slack", place: "C0ROOM0" }] });
    expect(
      placesOf(await said({ listens: [{ source: "slack", place: "C0MORE", off: true }] })),
    ).toContain("slack:C0MORE off");
    // Threads: so many words are kept, and one more lets the oldest go.
    const threads = after.items.filter((item) => item.place.includes(":"));
    const oldest = [...threads].sort((one, other) => Date.parse(one.at) - Date.parse(other.at))[0];
    for (let index = threads.length; index < MAX_AGENT_FOLLOWED; index += 50) {
      await said({
        listens: Array.from({ length: Math.min(50, MAX_AGENT_FOLLOWED - index) }, (_, offset) => ({
          source: "slack",
          place: `C0OPS:17628${index + offset}.000100`,
        })),
      });
    }
    const filled = await kept(bearer(command));
    expect(filled.items.filter((item) => item.place.includes(":")).length).toBe(MAX_AGENT_FOLLOWED);
    const more = await said({ listens: [{ source: "slack", place: "C0OPS:1762899999.000100" }] });
    const now = more.items.filter((item) => item.place.includes(":"));
    expect(now.length).toBe(MAX_AGENT_FOLLOWED);
    expect(placesOf(more)).toContain("slack:C0OPS:1762899999.000100");
    expect(now.map((item) => item.place)).not.toContain(oldest?.place);
  });

  it("reads what it is sent as data: a source and a place spelled as one, a few at a time", async () => {
    const before = await kept(bearer(command));
    const long = "C".repeat(65);
    for (const body of [
      {},
      { listens: [] },
      { listens: "slack:C0OPS" },
      { listens: [{ source: "slack" }] },
      { listens: [{ place: "C0OPS" }] },
      { listens: [{ source: "Slack", place: "C0OPS" }] },
      { listens: [{ source: "slack:C0OPS", place: "C0OPS" }] },
      { listens: [{ source: "", place: "C0OPS" }] },
      { listens: [{ source: "slack", place: "" }] },
      { listens: [{ source: "slack", place: "#ops" }] },
      { listens: [{ source: "slack", place: "C0 OPS" }] },
      { listens: [{ source: "slack", place: "C0OPS\nC0ELSE" }] },
      { listens: [{ source: "slack", place: "../C0OPS" }] },
      { listens: [{ source: "slack", place: "C0OPS:1:2" }] },
      { listens: [{ source: "slack", place: "C0OPS:" }] },
      { listens: [{ source: "slack", place: ":1762800000.000100" }] },
      { listens: [{ source: "slack", place: long }] },
      { listens: [{ source: "slack", place: `C0OPS:${long}` }] },
      { listens: [{ source: "slack", place: "C0OPS", off: "yes" }] },
      { listens: [{ source: "slack", place: "C0OPS<script>" }] },
      { listens: [{ source: "slack", place: `C0OPS${String.fromCodePoint(0x202e)}` }] },
      { listens: [{ source: "slack", place: { $ne: "" } }] },
      {
        listens: Array.from({ length: MAX_AGENT_LISTENED + 1 }, (_, index) => ({
          source: "slack",
          place: `C0X${index}`,
        })),
      },
      { listens: [{ source: "slack", place: "C0OPS" }], moved: "true" },
    ]) {
      const refused = await say(bearer(command), body);
      expect(refused.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    const unreadable = await h.request(OWN, {
      method: "POST",
      headers: { ...bearer(command), ...JSON_HEADERS },
      body: "{not json",
    });
    expect(unreadable.status).toBe(400);
    const large = await h.request(OWN, {
      method: "POST",
      headers: { ...bearer(command), ...JSON_HEADERS },
      body: JSON.stringify({
        listens: [{ source: "slack", place: "C0OPS" }],
        pad: "x".repeat(70_000),
      }),
    });
    expect(large.status).toBe(413);
    expect(await kept(bearer(command))).toEqual(before);
  });
});
