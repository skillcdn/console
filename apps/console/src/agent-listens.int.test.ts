import { readFile } from "node:fs/promises";
import {
  agentPath,
  MAX_AGENT_CONVERSATIONS_FOLLOWED,
  MAX_AGENT_FOLLOWED,
  MAX_AGENT_LISTENED,
  MAX_AGENT_WRITERS,
  REST_ROUTES,
  restListensSchema,
  restRunnerHeartbeatSchema,
  restTokenCreatedSchema,
  UNKNOWN_WRITERS,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { apiOf, bearer, boardOf, errorOf, fromPages, JSON_HEADERS } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { SIGN_IN_URL } from "./testing/harness.js";

// Where an agent account listens at a messenger by its own word (ADR-0190, ADR-0216, ADR-0323):
// a thread it follows or let go, a conversation it follows or left out of what is gathered for
// it; said by the account itself, kept with it, read by its runner and its supervisors, and
// counted for the heartbeat.
// On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
});
const { get, send, readAs, sendAs, commandOf } = apiOf(h);

let alice: string;
let bob: string;
let mira: string;
let otis: string;
/** The secret of Mira's command, signed in as the account itself: her runner's one credential. */
let command: string;

const OWN = agentPath("me", "listens");
const RUNNER = agentPath("me", "runner");
const say = (headers: Record<string, string>, body: unknown) => send(headers, "POST", OWN, body);
const said = async (body: unknown) =>
  restListensSchema.parse(await (await say(bearer(command), body)).json());
const kept = async (headers: Record<string, string>, handle = "me") =>
  await readAs(restListensSchema, headers, agentPath(handle, "listens"));
const placesOf = (listens: { items: { source: string; place: string; off: boolean }[] }) =>
  listens.items.map((item) => `${item.source}:${item.place}${item.off ? " off" : ""}`);
const wordsOf = (listens: { writers?: { source: string; writer: string; how: string }[] }) =>
  (listens.writers ?? []).map((one) => `${one.source}:${one.writer} ${one.how}`);
/** Has a place said a minute earlier than it was: whether a later word counts anew shows then on a clock of any fineness. */
const aMinuteEarlier = async (place: string) => {
  await drizzleOf(h.database).execute(
    sql`update agent_listens set set_at = set_at - interval '1 minute' where place = ${place}`,
  );
};
const heartbeat = async () =>
  await sendAs(restRunnerHeartbeatSchema, bearer(command), "PUT", RUNNER, {
    state: "running",
    reason: "started",
    delivered: 0,
    session: null,
    machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    runner: "0.6.5",
    product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
    offers: { models: [], efforts: [], steer: true, images: true, resume: true },
    running: { model: null, effort: null },
    sources: [],
    usage: [],
    reasonAt: new Date().toISOString(),
    signIn: null,
  });

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  // Alice makes the accounts, and is whom they report to: their supervisor. Bob sees them and
  // supervises neither, and neither account supervises the other.
  for (const [login, handle, name] of [
    ["carol", "mira", "Mira"],
    ["acme-otis", "otis", "Otis"],
  ]) {
    await send(alice, "POST", REST_ROUTES.agents, { host: "gh", login, handle, name });
  }
  mira = await h.signIn("carol");
  otis = await h.signIn("acme-otis");
  command = await commandOf(mira);
});

describe("where an agent account listens by its own word (ADR-0190, ADR-0216, ADR-0323)", () => {
  it("is nowhere until the account says, and the heartbeat counts no saying", async () => {
    expect(await kept(bearer(command))).toEqual({ items: [], revision: 0, writers: [] });
    expect((await heartbeat()).listens).toBe(0);
  });

  it("keeps a conversation the account leaves out or follows, on its command or from the console's own pages, and counts each saying", async () => {
    const first = await said({ listens: [{ source: "slack", place: "C0OPS", off: true }] });
    expect(placesOf(first)).toEqual(["slack:C0OPS off"]);
    expect(first.revision).toBe(1);
    expect(first.items[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await heartbeat()).listens).toBe(1);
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
    // Said without off, it is followed, which puts it back: its row stays, as one followed, from
    // the moment of that word.
    const back = await said({ listens: [{ source: "chat", place: "room.7" }] });
    expect(placesOf(back)).toEqual(["chat:room.7", "slack:C0OPS off"]);
    expect(back.revision).toBe(3);
    expect(back.items[0]?.off).toBe(false);
    // One that was never left out is kept as followed too, for any source alike: what following
    // one means is that source's own, and no row has a conversation heard whole.
    const followed = await said({ listens: [{ source: "chat", place: "room.9" }] });
    expect(placesOf(followed)).toEqual(["chat:room.7", "chat:room.9", "slack:C0OPS off"]);
    expect(followed.revision).toBe(4);
    expect((await heartbeat()).listens).toBe(4);
    // Said again the same, it is the same row and counts from this word, as a thread's does:
    // an account keeps a conversation among those it follows by saying so again.
    await aMinuteEarlier("room.9");
    const again = await said({ listens: [{ source: "chat", place: "room.9" }] });
    expect(placesOf(again)).toEqual(placesOf(followed));
    expect(again.revision).toBe(5);
    expect(Date.parse(again.items[1]?.at ?? "")).toBeGreaterThanOrEqual(
      Date.parse(followed.items[1]?.at ?? ""),
    );
    // Left out after all, it is the same row, now one left out.
    const out = await said({ listens: [{ source: "chat", place: "room.9", off: true }] });
    expect(placesOf(out)).toEqual(["chat:room.7", "chat:room.9 off", "slack:C0OPS off"]);
    expect(out.revision).toBe(6);
    // One left out that is said so again is the same row, and counts from this word as the
    // others do: whoever goes by its moment, a thread let go by its own id say, hears it anew.
    await aMinuteEarlier("room.9");
    const still = await said({ listens: [{ source: "chat", place: "room.9", off: true }] });
    expect(placesOf(still)).toEqual(placesOf(out));
    expect(still.revision).toBe(7);
    expect(Date.parse(still.items[1]?.at ?? "")).toBeGreaterThanOrEqual(
      Date.parse(out.items[1]?.at ?? ""),
    );
    expect((await heartbeat()).listens).toBe(7);
  });

  it("keeps a thread as followed or as let go, each word counted from when it was last said", async () => {
    const THREAD = "C0OPS:1762800000.000100";
    const followed = await said({ listens: [{ source: "slack", place: THREAD }] });
    expect(placesOf(followed)).toEqual([
      "chat:room.7",
      "chat:room.9 off",
      "slack:C0OPS off",
      `slack:${THREAD}`,
    ]);
    const at = followed.items[3]?.at ?? "";
    // Let go, the word stays: the account's runner follows a thread by itself too. Of a thread
    // nobody followed by a word as well.
    const gone = await said({
      listens: [
        { source: "slack", place: THREAD, off: true },
        { source: "slack", place: "C0ELSE:1762800001.000200", off: true },
      ],
    });
    expect(placesOf(gone)).toEqual([
      "chat:room.7",
      "chat:room.9 off",
      "slack:C0ELSE:1762800001.000200 off",
      "slack:C0OPS off",
      `slack:${THREAD} off`,
    ]);
    // Said again, a thread's word is counted anew, and so is the saying.
    const again = await said({ listens: [{ source: "slack", place: THREAD }] });
    expect(again.revision).toBe(gone.revision + 1);
    expect(Date.parse(again.items[4]?.at ?? "")).toBeGreaterThanOrEqual(Date.parse(at));
    expect(again.items[4]?.off).toBe(false);
  });

  it("is read by the account and by its supervisors, and by nobody else", async () => {
    const own = await kept(bearer(command));
    expect(own.items.length).toBe(5);
    // By its handle too, signed in as itself, and in its browser.
    expect(await kept(bearer(command), "mira")).toEqual(own);
    expect(await kept({ cookie: mira })).toEqual(own);
    // Its supervisor: an administrator, and whom it reports to.
    expect(await kept({ cookie: alice }, "mira")).toEqual(own);
    // Whoever sees the account and does not supervise it, a person or another agent account.
    for (const cookie of [bob, otis]) {
      const refused = await get(cookie, agentPath("mira", "listens"));
      expect(refused.status).toBe(403);
      expect(await errorOf(refused)).toBe("auth.forbidden");
    }
    expect((await get({}, agentPath("mira", "listens"))).status).toBe(401);
    expect((await get(alice, agentPath("nobody", "listens"))).status).toBe(404);
    // A person has none of their own.
    const person = await get(alice, OWN);
    expect(person.status).toBe(404);
    expect(await errorOf(person)).toBe("agent.not_found");
    // Another account's own is its own: Otis listens nowhere.
    expect(await kept({ cookie: otis })).toEqual({ items: [], revision: 0, writers: [] });
  });

  it("is the account's own to say: no supervisor, no other account, no token it made and no other origin", async () => {
    const one = { listens: [{ source: "slack", place: "C0MINE", off: true }] };
    // A supervisor says nothing for it: the route is the account's own, and a person has none.
    const supervisor = await say(fromPages(alice), one);
    expect(supervisor.status).toBe(404);
    expect(await errorOf(supervisor)).toBe("agent.not_found");
    expect((await send(alice, "POST", agentPath("mira", "listens"), one)).status).toBe(404);
    // A token the account made is not the account.
    const token = (
      await sendAs(restTokenCreatedSchema, mira, "POST", REST_ROUTES.tokens, { name: "a helper" })
    ).secret;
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

  it("took away with a migration of then every row of a conversation said to be heard whole before it, and nothing else (ADR-0216)", async () => {
    // Kept by a console of before 0.6.6, where an account said that it hears a conversation
    // whole: written as that console wrote it, beside a thread followed, which has no off
    // either. The migration ran once, then: a conversation an account follows today (ADR-0323)
    // is written after it, and no row has one heard whole.
    await drizzleOf(h.database).execute(sql`
      insert into agent_listens (person_id, source, place, off, set_at)
      select agent_listens.person_id, 'slack', said.place, false, now()
      from agent_listens, (values ('C0WHOLE'), ('C0WAS'), ('C0MINE:1762800000.000100')) as said(place)
      where agent_listens.source = 'slack' and agent_listens.place = 'C0MINE'`);
    expect(placesOf(await kept({ cookie: otis }))).toEqual([
      "slack:C0MINE off",
      "slack:C0MINE:1762800000.000100",
      "slack:C0WAS",
      "slack:C0WHOLE",
    ]);
    const migration = await readFile(
      new URL("../migrations/0078_agent_listens_heard_whole.sql", import.meta.url),
      "utf8",
    );
    await drizzleOf(h.database).execute(sql.raw(migration));
    expect(placesOf(await kept({ cookie: otis }))).toEqual([
      "slack:C0MINE off",
      "slack:C0MINE:1762800000.000100",
    ]);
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
    // One left out already takes no place more: said so again where the account leaves out as
    // many as it may, it is taken, and counts from this word; one more is refused still.
    const again = await said({ listens: [{ source: "slack", place: "C0ROOM1", off: true }] });
    expect(placesOf(again)).toEqual(placesOf(after));
    expect(again.revision).toBe(after.revision + 1);
    const momentOf = (listens: typeof again) =>
      Date.parse(listens.items.find((item) => item.place === "C0ROOM1")?.at ?? "");
    expect(momentOf(again)).toBeGreaterThan(momentOf(after));
    expect(
      (await say(bearer(command), { listens: [{ source: "slack", place: "C0MORE", off: true }] }))
        .status,
    ).toBe(409);
    // One put back makes room for one: followed, it is none left out.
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

  it("keeps its word of so many conversations followed, lets the oldest go for one more, and counts them apart from those left out and from the threads", async () => {
    const before = await kept(bearer(command));
    const followedOf = (listens: { items: { place: string; off: boolean; at: string }[] }) =>
      listens.items.filter((item) => !item.place.includes(":") && !item.off);
    const others = before.items.length - followedOf(before).length;
    const oldest = [...followedOf(before)].sort(
      (one, other) => Date.parse(one.at) - Date.parse(other.at),
    )[0];
    expect(oldest).toBeDefined();
    for (
      let index = followedOf(before).length;
      index < MAX_AGENT_CONVERSATIONS_FOLLOWED;
      index += 50
    ) {
      await said({
        listens: Array.from(
          { length: Math.min(50, MAX_AGENT_CONVERSATIONS_FOLLOWED - index) },
          (_, offset) => ({ source: "chat", place: `hall.${index + offset}` }),
        ),
      });
    }
    const filled = await kept(bearer(command));
    expect(followedOf(filled).length).toBe(MAX_AGENT_CONVERSATIONS_FOLLOWED);
    expect(filled.items.map((item) => item.place)).toContain(oldest?.place);
    // One more: the oldest followed is let go, and nothing else is.
    const more = await said({ listens: [{ source: "chat", place: "hall.more" }] });
    expect(followedOf(more).length).toBe(MAX_AGENT_CONVERSATIONS_FOLLOWED);
    expect(placesOf(more)).toContain("chat:hall.more");
    expect(followedOf(more).map((item) => item.place)).not.toContain(oldest?.place);
    expect(more.items.length - followedOf(more).length).toBe(others);
    // The oldest of them now, said again with one more, is kept: its word counts from then,
    // so the next oldest is the one let go of, and a saying of it alone lets go of none.
    const byAge = (listens: {
      items: { source: string; place: string; off: boolean; at: string }[];
    }) =>
      listens.items
        .filter((item) => !item.place.includes(":") && !item.off)
        .sort((one, other) => {
          const age = Date.parse(one.at) - Date.parse(other.at);
          const [a, b] = [`${one.source} ${one.place}`, `${other.source} ${other.place}`];
          return age !== 0 ? age : a < b ? -1 : a > b ? 1 : 0;
        })
        .map((item) => ({ source: item.source, place: item.place }));
    const [first] = byAge(more);
    if (first === undefined) {
      throw new Error("no conversation is followed");
    }
    const alone = await said({ listens: [first] });
    expect(
      followedOf(alone)
        .map((item) => item.place)
        .sort(),
    ).toEqual(
      followedOf(more)
        .map((item) => item.place)
        .sort(),
    );
    const [next] = byAge(alone);
    if (next === undefined) {
      throw new Error("no conversation is followed");
    }
    expect(next).not.toEqual(first);
    const kept2 = await said({ listens: [next, { source: "chat", place: "hall.again" }] });
    expect(followedOf(kept2).length).toBe(MAX_AGENT_CONVERSATIONS_FOLLOWED);
    expect(followedOf(kept2).map((item) => item.place)).toContain(next.place);
    expect(followedOf(kept2).map((item) => item.place)).toContain("hall.again");
    expect(followedOf(kept2).map((item) => item.place)).toContain(first.place);
    expect(kept2.items.length - followedOf(kept2).length).toBe(others);
    // One left out turned into one followed takes a place among them as any other does, and
    // one followed that is left out is refused where the account leaves out as many as it may.
    const left = kept2.items.find((item) => !item.place.includes(":") && item.off);
    expect(left).toBeDefined();
    const turned = await said({
      listens: [{ source: left?.source ?? "", place: left?.place ?? "" }],
    });
    expect(followedOf(turned).length).toBe(MAX_AGENT_CONVERSATIONS_FOLLOWED);
    expect(turned.items.length - followedOf(turned).length).toBe(others - 1);
    await said({ listens: [{ source: "slack", place: "C0FILL", off: true }] });
    const refused = await say(bearer(command), {
      listens: [{ source: "chat", place: "hall.more", off: true }],
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("agent.too_many_listens");
    expect(placesOf(await kept(bearer(command)))).toContain("chat:hall.more");
  });

  it("keeps a Discord thread named by its own id as a conversation, within a conversation's bounds: no kind is read in a name", async () => {
    // At Discord a thread is a channel, and the command takes one named by its own id as it
    // takes a channel. The console keeps the name and cannot tell which it is, so such a row
    // counts as a conversation's, whatever the account's runner finds it to be.
    const THREAD = "1234567890123456789";
    const CHANNEL = "1122334455667788990";
    const before = await kept(bearer(command));
    const count = (listens: { items: { place: string; off: boolean }[] }) => ({
      threads: listens.items.filter((item) => item.place.includes(":")).length,
      followed: listens.items.filter((item) => !item.place.includes(":") && !item.off).length,
      left: listens.items.filter((item) => !item.place.includes(":") && item.off).length,
    });
    // As the tests before left it: as many of each as an account's word is kept of.
    expect(count(before)).toEqual({
      threads: MAX_AGENT_FOLLOWED,
      followed: MAX_AGENT_CONVERSATIONS_FOLLOWED,
      left: MAX_AGENT_LISTENED,
    });
    // Followed, it takes a place among the conversations followed, the oldest of them let go
    // of for it, and none among the threads.
    const followed = await said({ listens: [{ source: "discord", place: THREAD }] });
    expect(placesOf(followed)).toContain(`discord:${THREAD}`);
    expect(count(followed)).toEqual(count(before));
    // With `off` it is one conversation more left out, refused where the account leaves out
    // as many as it may, and the row stays as it was.
    const refused = await say(bearer(command), {
      listens: [{ source: "discord", place: THREAD, off: true }],
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("agent.too_many_listens");
    expect(placesOf(await kept(bearer(command)))).toContain(`discord:${THREAD}`);
    // Named after its channel it is a thread's word, kept among the threads.
    const named = await said({
      listens: [{ source: "discord", place: `${CHANNEL}:${THREAD}`, off: true }],
    });
    expect(placesOf(named)).toContain(`discord:${CHANNEL}:${THREAD} off`);
    expect(count(named)).toEqual(count(before));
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
    const large = await send(bearer(command), "POST", OWN, {
      listens: [{ source: "slack", place: "C0OPS" }],
      pad: "x".repeat(70_000),
    });
    expect(large.status).toBe(413);
    expect(await kept(bearer(command))).toEqual(before);
  });
});

describe("how an agent account takes a writer at a messenger by its own word (ADR-0355)", () => {
  it("keeps its word of a writer, one word a writer, takes it back with default, and counts each saying", async () => {
    const before = await kept(bearer(command));
    expect(wordsOf(before)).toEqual([]);
    const first = await said({
      writers: [
        { source: "slack", writer: "U0GUEST", how: "now" },
        { source: "discord", writer: "600000000000000042", how: "off" },
      ],
    });
    expect(wordsOf(first)).toEqual(["discord:600000000000000042 off", "slack:U0GUEST now"]);
    expect(first.revision).toBe(before.revision + 1);
    // A word of a writer moves no place it listens at.
    expect(first.items).toEqual(before.items);
    // Said another way, the word is replaced: a writer is taken one way.
    const again = await said({
      writers: [{ source: "slack", writer: "U0GUEST", how: "gathered" }],
    });
    expect(wordsOf(again)).toEqual(["discord:600000000000000042 off", "slack:U0GUEST gathered"]);
    expect(again.revision).toBe(first.revision + 1);
    // The same account at another messenger is another writer.
    const other = await said({ writers: [{ source: "discord", writer: "U0GUEST", how: "now" }] });
    expect(wordsOf(other)).toEqual([
      "discord:600000000000000042 off",
      "discord:U0GUEST now",
      "slack:U0GUEST gathered",
    ]);
    // The heartbeat counts it with where it listens: the runner reads the list again once.
    expect((await heartbeat()).listens).toBe(other.revision);
    // Taken back, and one it said nothing of taken back the same: nothing is wrong with either.
    const back = await said({
      writers: [
        { source: "slack", writer: "U0GUEST", how: "default" },
        { source: "slack", writer: "U0NOBODY", how: "default" },
      ],
    });
    expect(wordsOf(back)).toEqual(["discord:600000000000000042 off", "discord:U0GUEST now"]);
    expect(back.revision).toBe(other.revision + 1);
    // A place and a writer in one saying are kept together and counted once.
    const both = await said({
      listens: [{ source: "slack", place: "C0OPS", off: true }],
      writers: [{ source: "discord", writer: "U0GUEST", how: "default" }],
    });
    expect(wordsOf(both)).toEqual(["discord:600000000000000042 off"]);
    expect(placesOf(both)).toEqual(placesOf(before));
    expect(both.revision).toBe(back.revision + 1);
  });

  it("keeps one word a messenger of whoever the console can say nothing of there, and never that they are left", async () => {
    const before = await kept(bearer(command));
    const unknown = (how: string, source = "discord") => ({
      writers: [{ source, writer: UNKNOWN_WRITERS, how }],
    });
    const first = await said(unknown("gathered"));
    expect(wordsOf(first)).toEqual([`discord:${UNKNOWN_WRITERS} gathered`, ...wordsOf(before)]);
    // Each messenger is one of its own, and a second word takes the place of the first.
    const second = await said(unknown("now"));
    expect(wordsOf(second)).toEqual([`discord:${UNKNOWN_WRITERS} now`, ...wordsOf(before)]);
    expect(second.revision).toBe(first.revision + 1);
    // A supervisor nobody named may be among them: none of them is left.
    const refused = await say(bearer(command), unknown("off"));
    expect(refused.status).toBe(400);
    expect(await errorOf(refused)).toBe("request.invalid");
    expect(await kept(bearer(command))).toEqual(second);
    expect(wordsOf(await said(unknown("default")))).toEqual(wordsOf(before));
  });

  it("is read by the account and its supervisors, and said by the account alone", async () => {
    const own = await kept(bearer(command));
    expect(wordsOf(own)).toEqual(["discord:600000000000000042 off"]);
    expect(await kept({ cookie: alice }, "mira")).toEqual(own);
    for (const cookie of [bob, otis]) {
      expect((await get(cookie, agentPath("mira", "listens"))).status).toBe(403);
    }
    const one = { writers: [{ source: "slack", writer: "U0BOSS", how: "off" }] };
    // A supervisor says nothing for it, and a token it made is not the account.
    expect((await say(fromPages(alice), one)).status).toBe(404);
    expect((await send(alice, "POST", agentPath("mira", "listens"), one)).status).toBe(404);
    const token = (
      await sendAs(restTokenCreatedSchema, mira, "POST", REST_ROUTES.tokens, { name: "a hand" })
    ).secret;
    const helper = await say(bearer(token), one);
    expect(helper.status).toBe(403);
    expect(await errorOf(helper)).toBe("agent.own_command");
    expect((await say({ cookie: mira, origin: "https://elsewhere.example" }, one)).status).toBe(
      403,
    );
    expect(await kept(bearer(command))).toEqual(own);
    // Another account's word is its own.
    const others = restListensSchema.parse(await (await say(fromPages(otis), one)).json());
    expect(wordsOf(others)).toEqual(["slack:U0BOSS off"]);
    expect(await kept(bearer(command))).toEqual(own);
  });

  it("reads a writer as data: an account as a messenger spells one, a way of the four, and nothing kept of a saying refused", async () => {
    const before = await kept(bearer(command));
    const writer = (value: unknown, how: unknown = "now", source: unknown = "slack") => ({
      writers: [{ source, writer: value, how }],
    });
    for (const body of [
      { writers: [] },
      { writers: "slack:U0GUEST" },
      { writers: [{ source: "slack", writer: "U0GUEST" }] },
      { writers: [{ source: "slack", how: "now" }] },
      { writers: [{ writer: "U0GUEST", how: "now" }] },
      writer("U0GUEST", "now", "Slack"),
      writer("U0GUEST", "now", "slack:U0GUEST"),
      writer(""),
      writer("U0 GUEST"),
      writer("U0GUEST\nU0ELSE"),
      writer("slack:U0GUEST"),
      writer("@guest"),
      writer("../U0GUEST"),
      writer("U0GUEST<script>"),
      writer(`U0GUEST${String.fromCodePoint(0x202e)}`),
      writer("U".repeat(65)),
      writer({ $ne: "" }),
      writer("U0GUEST", "loud"),
      writer("U0GUEST", ""),
      writer("U0GUEST", "NOW"),
      writer("U0GUEST", true),
      {
        writers: Array.from({ length: MAX_AGENT_WRITERS + 1 }, (_, index) => ({
          source: "slack",
          writer: `U0X${index}`,
          how: "off",
        })),
      },
      // A place that reads well beside a writer that does not: neither is kept.
      {
        listens: [{ source: "slack", place: "C0BESIDE", off: true }],
        writers: [{ source: "slack", writer: "U0 GUEST", how: "now" }],
      },
    ]) {
      const refused = await say(bearer(command), body);
      expect(refused.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    expect(await kept(bearer(command))).toEqual(before);
  });

  it("keeps its word of so many writers, refuses one more whole, and makes room where one is taken back", async () => {
    // Otis said its word of one already.
    const before = await kept({ cookie: otis });
    expect(wordsOf(before)).toEqual(["slack:U0BOSS off"]);
    const sayAs = async (body: unknown) => await say(fromPages(otis), body);
    const many = Array.from({ length: MAX_AGENT_WRITERS - 1 }, (_, index) => ({
      source: "discord",
      writer: String(100000000000000000n + BigInt(index)),
      how: "gathered",
    }));
    const full = restListensSchema.parse(await (await sayAs({ writers: many })).json());
    expect(full.writers?.length).toBe(MAX_AGENT_WRITERS);
    // One more is refused, and with it the place said beside it: a saying is kept whole or not.
    const more = await sayAs({
      listens: [{ source: "slack", place: "C0BESIDE", off: true }],
      writers: [{ source: "slack", writer: "U0MORE", how: "off" }],
    });
    expect(more.status).toBe(409);
    expect(await errorOf(more)).toBe("agent.too_many_writers");
    expect(await kept({ cookie: otis })).toEqual(full);
    // One it said already is said another way, whatever is kept.
    const changed = restListensSchema.parse(
      await (await sayAs({ writers: [{ source: "slack", writer: "U0BOSS", how: "now" }] })).json(),
    );
    expect(wordsOf(changed)).toContain("slack:U0BOSS now");
    expect(changed.writers?.length).toBe(MAX_AGENT_WRITERS);
    // One taken back in the saying makes room for the one after it.
    const swapped = restListensSchema.parse(
      await (
        await sayAs({
          writers: [
            { source: "slack", writer: "U0BOSS", how: "default" },
            { source: "slack", writer: "U0MORE", how: "off" },
          ],
        })
      ).json(),
    );
    expect(swapped.writers?.length).toBe(MAX_AGENT_WRITERS);
    expect(wordsOf(swapped)).toContain("slack:U0MORE off");
    expect(wordsOf(swapped)).not.toContain("slack:U0BOSS now");
    // Nothing of Mira's moved.
    expect(wordsOf(await kept(bearer(command)))).toEqual(["discord:600000000000000042 off"]);
  });
});
