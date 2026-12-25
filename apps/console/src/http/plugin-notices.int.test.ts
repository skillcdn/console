import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import {
  agentPath,
  pluginPath,
  REST_ROUTES,
  type RestEvent,
  type RestPluginGrant,
  restEventsSchema,
  restNotificationsSchema,
  restPluginDetailSchema,
  restPluginsSchema,
  restSignalsSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import {
  MAX_NOTICE_ITEM_LENGTH,
  MAX_NOTICE_ITEMS,
  MAX_NOTICE_VALUE_LENGTH,
} from "@skillcdn/console/plugin";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf, type Transaction } from "../db/client.js";
import {
  type NoticeRef,
  settleNotice,
  showNoticeTo,
  takeNoticeBack,
  tellOfNotice,
} from "../db/queries/plugin-notices.js";
import { people, pluginGrants, pluginInstalls, pluginNotices, workspaces } from "../db/schema.js";
import type { BoardWakes } from "../jobs/board-wakes.js";
import {
  isForMember,
  NOTICE_EVENTS_A_PASS,
  NOTICE_TOLD_AT_ONCE,
  waysOf,
} from "../plugins/notices.js";
import { apiOf, bearer, errorOf, wakesOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { SIGN_IN_URL } from "../testing/harness.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { CLUB_PLUGIN_DIR } from "../testing/plugins.js";

// The notices of a plugin (ADR-0337, docs/specs/plugins/notices.md): what a plugin says of its
// own, whom the console shows one to and tells, once each, and how one is over; and the pages and
// widgets that are there with an optional capability alone. Needs PostgreSQL and the compiled
// host.

const h = pluginsOn(
  process.env,
  { club: CLUB_PLUGIN_DIR },
  {
    harness: {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      listed: ["alice", "bob", "carol", "dana"],
      live: true,
      feed: { gatherMs: 20, restMs: 50, heartbeatMs: 150, pollMs: 60_000 },
    },
  },
);
const { get, send, readAs, sendAs, idOf, tokenOf, makeAgent } = apiOf(h);
const { enable, detailOf, grantTo, invoke, invoked } = pluginApiOf(h);
const RADIO = "outbound:webrtc";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
let wakes: BoardWakes;
let alice: string;
let bob: string;
let carol: string;
let mira: string;
let bobId: string;
let miraId: string;
let bobMember: RestPluginGrant;

const whom = (who: readonly string[]) => who.flatMap((id) => ["--who", id]);
/** What the plugin says of a notice, by a command of its own. */
const show = (...argv: readonly string[]) => invoked(carol, "club", ["show", ...argv]);
const clear = (...argv: readonly string[]) => invoked(carol, "club", ["clear", ...argv]);
/** Closes a notice, as a member was shown it. */
const close = (as: string | Record<string, string>, notice: string, occasion = "", item = "") =>
  send(as, "POST", pluginPath("club", "notices", notice, "close"), { item, occasion });
/** The notices a member is shown, by their keys, in the listing the pages read. */
const shown = async (as: string) =>
  (await readAs(restPluginsSchema, as, REST_ROUTES.plugins)).items
    .find((plugin) => plugin.key === "club")
    ?.notices?.map((notice) => notice.key);
/** One pass that tells of the notices, and one that makes the notifications; so long from now. */
const tell = async (after = 0): Promise<number> => {
  const told = await h.plugins.tellOfNotices(new Date(Date.now() + after));
  await wakes.sweep();
  return told;
};
/** The notices a member was told of, newest first, and whether each is read. */
const told = async (as: string) =>
  (await readAs(restNotificationsSchema, as, REST_ROUTES.notifications)).items
    .filter((one) => one.kind === "plugin")
    .map((one) => ({ notice: one.event.data.notice?.key, read: one.readAt !== null }));
/** What a member's open window is told of changed, by name, from its greeting to when it was told all that is wanted. */
const toldOpen = async (as: string, wanted: readonly string[], during: () => Promise<unknown>) => {
  const answer = await h.request(REST_ROUTES.changes, { headers: { cookie: as } });
  const reader = answer.body?.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  const until = async (is: () => boolean) => {
    const late = Date.now() + 5_000;
    while (!is()) {
      const next = await reader?.read();
      if (next === undefined || next.done || Date.now() > late) {
        throw new Error(`${wanted.join(", ")} did not come: ${text}`);
      }
      text += next.value;
    }
  };
  // Whatever happened before is told by the second beat, and none of it counts here.
  await until(() => text.split("event: beat").length > 2);
  text = "";
  await during();
  await until(() => wanted.every((name) => text.includes(`"${name}"`)));
  await reader?.cancel();
};
/** One pass, that makes the notifications where it is not another, come to a lock that this holds, and let go on when the rest of this is done. */
const tellingMeanwhile = async (
  hold: (tx: Transaction) => Promise<unknown>,
  then: () => Promise<unknown> = async () => undefined,
  begin: () => Promise<unknown> = () => wakes.sweep(),
) => {
  const { database } = h;
  const { sweeping } = await drizzleOf(database).transaction(async (tx) => {
    await hold(tx);
    const pass = begin();
    await expect
      .poll(
        async () => {
          const { rows } = await drizzleOf(database).execute(
            sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
          );
          return rows.length;
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThan(0);
    await then();
    return { sweeping: pass };
  });
  await sweeping;
};
/** A notice of the plugin's, as the database's own calls name it. */
const refOf = async (notice: string): Promise<NoticeRef> => {
  const [{ workspaceId } = { workspaceId: "" }] = await drizzleOf(h.database)
    .select({ workspaceId: people.workspaceId })
    .from(people)
    .where(eq(people.id, bobId));
  return { workspaceId, plugin: "club", notice };
};
/** So many members more, each in the plugin's role, who are gone once this is done. */
const withCrowd = async (count: number, during: (ids: readonly string[]) => Promise<unknown>) => {
  const { workspaceId } = await refOf("");
  const handle = drizzleOf(h.database);
  const crowd = await handle
    .insert(people)
    .values(
      Array.from({ length: count }, (_, at) => ({
        workspaceId,
        host: "gh",
        hostAccountId: `crowd-${at}`,
        login: `crowd-${at}`,
        lastLoginAt: new Date(),
      })),
    )
    .returning({ id: people.id });
  const ids = crowd.map(({ id }) => id);
  await handle
    .insert(pluginGrants)
    .values(ids.map((personId) => ({ workspaceId, pluginKey: "club", role: "member", personId })));
  await during(ids);
  await handle.delete(people).where(inArray(people.id, ids));
};
/** The events that told of a notice, oldest first, of every page of the feed. */
const notified = async (after = 0): Promise<RestEvent[]> => {
  const { items } = await readAs(
    restEventsSchema,
    alice,
    `${REST_ROUTES.events}?after=${after}&limit=100`,
  );
  const last = items.at(-1);
  return [
    ...items.filter((event) => event.kind === "plugin.notified"),
    ...(last === undefined ? [] : await notified(last.id)),
  ];
};

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  carol = await h.signIn("carol");
  bobId = await idOf(bob);
  miraId = await makeAgent(alice, { login: "eli", handle: "mira", name: "Mira" });
  mira = await h.signIn("eli");
  wakes = wakesOf(h, { now: () => new Date() });
  await enable(alice, "club", { consent: ["people:read"] });
  bobMember = await grantTo(alice, "club", { role: "member", person: bobId });
  await grantTo(alice, "club", { role: "keeper", person: await idOf(carol) });
  await grantTo(alice, "club", { role: "member", person: miraId });
  await wakes.sweep();
}, 120_000);

afterAll(async () => {
  await wakes?.close();
});

describe("whom a notice is for", () => {
  const manifest = {
    roles: {
      member: { name: { en: "Member" }, description: { en: "In." } },
      keeper: { name: { en: "Keeper" }, description: { en: "Keeps." } },
    },
    pages: [{ key: "door", name: { en: "Door" }, level: "workspace" as const }],
  };
  const notice = {
    key: "link",
    to: "everyone",
    tone: "todo",
    tell: true,
    name: { en: "Link" },
    description: { en: "Once." },
    page: "door",
  } as const;
  const plugin = { manifest, commands: {}, consent: [] };
  const person = {
    kind: "person",
    administers: false,
    held: ["member"],
    uses: ["member"],
  } as const;
  const agent = { ...person, kind: "agent" } as const;
  // An administrator may open every page, and here holds no role of the plugin's.
  const admin = { ...person, administers: true, held: [], uses: ["member", "keeper"] } as const;

  it("is whoever holds a role of the plugin's, and nobody by administering alone", () => {
    expect(isForMember(notice, person, plugin)).toBe(true);
    expect(isForMember(notice, admin, plugin)).toBe(false);
    expect(isForMember({ ...notice, roles: ["keeper"] }, person, plugin)).toBe(false);
  });

  it("is the administrators where it says so, whatever role they hold, and nobody else", () => {
    const broken = { ...notice, to: "administrators" } as const;
    expect(isForMember(broken, admin, plugin)).toBe(true);
    expect(isForMember(broken, person, plugin)).toBe(false);
  });

  it("is, of those the plugin names, whoever may use it in such a role, an administrator too", () => {
    const named = { ...notice, to: "named" as const, roles: ["keeper"] };
    expect(isForMember(named, admin, plugin)).toBe(true);
    expect(isForMember(named, person, plugin)).toBe(false);
    expect(isForMember(named, { ...person, uses: ["keeper"] }, plugin)).toBe(true);
    expect(isForMember({ ...notice, to: "named" }, { ...person, uses: [] }, plugin)).toBe(false);
  });

  it("is an agent account where a command sees to it, and a person where a page does", () => {
    expect(isForMember(notice, agent, plugin)).toBe(false);
    const command = { kind: "command", about: "Links.", args: {}, roles: null } as const;
    const linked = { ...notice, command: "link" };
    expect(isForMember(linked, agent, { ...plugin, commands: { link: command } })).toBe(true);
    // One the module does not define, or that asks a role they do not hold, is of use to nobody.
    expect(isForMember(linked, agent, plugin)).toBe(false);
    const closed = { link: { ...command, roles: ["keeper"] } };
    expect(isForMember(linked, agent, { ...plugin, commands: closed })).toBe(false);
  });

  it("is both where it names neither, since there is only something to read", () => {
    const { page: _, ...read } = notice;
    expect(isForMember(read, person, plugin)).toBe(true);
    expect(isForMember(read, agent, plugin)).toBe(true);
    expect(waysOf(read, person, plugin)).toEqual({ page: null, command: null });
  });

  it("has the ways a member may use, and no other", () => {
    const command = { kind: "command", about: "Links.", args: {}, roles: ["keeper"] } as const;
    const both = { ...notice, command: "link" };
    const ways = (uses: readonly string[]) =>
      waysOf(both, { uses }, { ...plugin, commands: { link: command } });
    expect(ways(["keeper"])).toEqual({ page: "door", command: "link" });
    expect(ways(["member"])).toEqual({ page: "door", command: null });
    const kept = {
      ...manifest,
      pages: manifest.pages.map((page) => ({ ...page, roles: ["keeper"] })),
    };
    expect(waysOf(both, { uses: ["member"] }, { ...plugin, manifest: kept })).toEqual({
      page: null,
      command: null,
    });
  });
});

describe("a notice of a plugin for everyone", () => {
  it("is nobody's until the plugin shows it", async () => {
    expect(await shown(bob)).toEqual([]);
    expect(await tell()).toBe(0);
    expect((await invoked(bob, "club", ["notices"])).data).toEqual(
      ["link", "keys", "tune", "door-stuck", "guests", "hours"].map((key) => ({
        key,
        shown: false,
      })),
    );
  });

  it("is shown to whoever it is for, with the way to see to it, once it is", async () => {
    // Who did it already is said first, and is never shown it nor told.
    await clear("link", ...whom([await idOf(carol)]));
    await show("link");
    // Said again, nothing changes.
    await show("link");
    expect((await invoked(bob, "club", ["notices"])).data).toContainEqual({
      key: "link",
      shown: true,
    });
    expect(await shown(bob)).toEqual(["link"]);
    expect(await shown(carol)).toEqual([]);
    // An administrator who holds no role of it has nothing to see to in it.
    expect(await shown(alice)).toEqual([]);
    const detail = await detailOf(bob, "club");
    expect(detail.notices).toEqual([
      {
        key: "link",
        item: "",
        occasion: "",
        tone: "todo",
        name: { en: "Link your account at the club", ko: "클럽 계정 연결하기" },
        description: { en: "The club lets you in by it.", ko: "이 계정으로 들어갑니다." },
        action: { en: "Link", ko: "연결하기" },
        glyph: "link",
        image: pluginPath("club", "web", detail.version ?? "", "pictures", "door.svg"),
        page: "door",
        command: "link",
      },
    ]);
    // The picture is a file of the plugin's bundle, which a page draws and nothing else.
    const picture = await get({}, detail.notices?.[0]?.image ?? "");
    expect(picture.status).toBe(200);
    expect(picture.headers.get("content-type")).toBe("image/svg+xml");
    expect(picture.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("is told once to each, however many passes look, and names nobody in the feed", async () => {
    // Two passes at once, as two processes make them.
    const both = await Promise.all([
      h.plugins.tellOfNotices(new Date()),
      h.plugins.tellOfNotices(new Date()),
    ]);
    expect(both.reduce((all, one) => all + one, 0)).toBe(2);
    await wakes.sweep();
    expect(await tell()).toBe(0);
    expect(await told(bob)).toEqual([{ notice: "link", read: false }]);
    // An account is woken with what it is told, which reads it.
    expect(await told(mira)).toEqual([{ notice: "link", read: true }]);
    expect(await told(carol)).toEqual([]);
    expect(await told(alice)).toEqual([]);
    const [event, ...others] = await notified();
    expect(others).toEqual([]);
    expect(event).toMatchObject({ actor: null, plugin: "club", data: { key: "club", members: 2 } });
    expect(JSON.stringify(event)).not.toContain(bobId);
    // An agent account is woken with the command it is seen to with.
    const signals = await readAs(restSignalsSchema, alice, agentPath("mira", "signals"));
    expect(signals.items.map((signal) => signal.text)).toContainEqual(
      expect.stringContaining("console plugin club link"),
    );
  });

  it("is over once the plugin says a member did it, and what told them of it is read", async () => {
    const token = bearer(await tokenOf(mira, "Claude Code"));
    expect(
      (await send(token, "POST", pluginPath("club", "invoke"), { argv: ["link"] })).status,
    ).toBe(200);
    expect(await shown(mira)).toEqual([]);
    expect(await told(mira)).toEqual([{ notice: "link", read: true }]);
    // Theirs to do again, it is shown again, and nobody is told twice.
    await show("link", ...whom([miraId]));
    expect(await shown(mira)).toEqual(["link"]);
    expect(await tell()).toBe(0);
    await clear("link", ...whom([miraId]));
  });

  it("finds whoever joins later, and tells them", async () => {
    const dana = await h.signIn("dana");
    expect(await shown(dana)).toEqual([]);
    await grantTo(alice, "club", { role: "member", person: await idOf(dana) });
    expect(await shown(dana)).toEqual(["link"]);
    expect(await tell()).toBe(1);
    expect(await told(dana)).toEqual([{ notice: "link", read: false }]);
    // Closed, it is gone for this occasion, whatever the plugin says after of the same.
    expect((await close(dana, "link")).status).toBe(204);
    expect((await close(dana, "link")).status).toBe(204);
    expect(await shown(dana)).toEqual([]);
    expect(await told(dana)).toEqual([{ notice: "link", read: true }]);
    await show("link", ...whom([await idOf(dana)]));
    await show("link");
    expect(await shown(dana)).toEqual([]);
    // The others still have it.
    expect(await shown(bob)).toEqual(["link"]);
  });

  it("is closed for the asker alone, from the console's own pages, and only one there is", async () => {
    const path = pluginPath("club", "notices", "link", "close");
    expect((await close({ cookie: bob }, "link")).status).toBe(403);
    expect((await close({}, "link")).status).toBe(403);
    // Which one was seen is said with it.
    expect((await send(bob, "POST", path)).status).toBe(400);
    for (const half of [{}, { occasion: "" }, { item: "" }]) {
      expect((await send(bob, "POST", path, half)).status).toBe(400);
    }
    for (const missing of [
      pluginPath("club", "notices", "none", "close"),
      pluginPath("nothing", "notices", "link", "close"),
    ]) {
      const answer = await send(bob, "POST", missing, { item: "", occasion: "" });
      expect(answer.status).toBe(404);
      expect(await errorOf(answer)).toBe("plugin.not_found");
    }
    expect(await shown(bob)).toEqual(["link"]);
  });

  it("is for the roles it names, and not for who holds none of the plugin's any more", async () => {
    await show("keys");
    expect(await shown(carol)).toEqual(["keys"]);
    expect(await shown(bob)).toEqual(["link"]);
    // One with no picture, no icon and no command says so.
    expect((await detailOf(carol, "club")).notices).toMatchObject([
      { key: "keys", glyph: null, image: null, page: "door", command: null },
    ]);
    expect(await tell()).toBe(1);
    expect(await told(carol)).toEqual([{ notice: "keys", read: false }]);
    // Not there any more: shown to nobody, what told of it is read, and an open window hears so;
    // who was told is not told again when it is back, and has it on the page.
    await toldOpen(carol, ["plugins", "me"], () => clear("keys"));
    expect(await shown(carol)).toEqual([]);
    expect(await told(carol)).toEqual([{ notice: "keys", read: true }]);
    await toldOpen(carol, ["plugins"], () => show("keys"));
    expect(await shown(carol)).toEqual(["keys"]);
    expect(await tell()).toBe(0);
    const away = await send(alice, "DELETE", pluginPath("club", "grants", bobMember.id));
    expect(away.status).toBe(200);
    expect(await shown(bob)).toEqual([]);
    bobMember = await grantTo(alice, "club", { role: "member", person: bobId });
    expect(await shown(bob)).toEqual(["link"]);
  });

  it("tells nobody of one that was cleared before their notification was made", async () => {
    const fayId = await makeAgent(alice, { login: "gus", handle: "fay", name: "Fay" });
    await grantTo(alice, "club", { role: "member", person: fayId });
    const fay = await h.signIn("gus");
    expect(await h.plugins.tellOfNotices(new Date())).toBe(1);
    await clear("link");
    await wakes.sweep();
    expect(await told(fay)).toEqual([]);
    const signals = await readAs(restSignalsSchema, alice, agentPath("fay", "signals"));
    // Woken by nothing of it: what it has is the console's first message to an account.
    expect(signals.items.filter(({ key }) => key?.startsWith("notice:"))).toEqual([]);
    // Nobody told them, so that it is told once it stands again; whoever was told is not again.
    await show("link");
    expect(await shown(fay)).toEqual(["link"]);
    const before = (await told(bob)).length;
    expect(await tell()).toBe(1);
    expect(await told(fay)).toEqual([{ notice: "link", read: true }]);
    expect(await told(bob)).toHaveLength(before);
    expect(await tell(DAY)).toBe(0);
  });

  it("tells again of what it told while the plugin was off, and nobody who was told before", async () => {
    const ivyId = await makeAgent(alice, { login: "acme-otis", handle: "ivy", name: "Ivy" });
    await grantTo(alice, "club", { role: "member", person: ivyId });
    const ivy = await h.signIn("acme-otis");
    expect(await h.plugins.tellOfNotices(new Date())).toBe(1);
    expect((await send(alice, "POST", pluginPath("club", "disable"))).status).toBe(200);
    await wakes.sweep();
    await enable(alice, "club", { consent: ["people:read"] });
    expect(await told(ivy)).toEqual([]);
    expect(await tell()).toBe(1);
    expect(await told(ivy)).toEqual([{ notice: "link", read: true }]);
    expect(await tell(DAY)).toBe(0);
  });

  it("tells nobody of one they closed while the pass was telling the others", async () => {
    const juno = await makeAgent(alice, { login: "acme-juno", handle: "juno", name: "Juno" });
    await grantTo(alice, "club", { role: "member", person: juno });
    const cookie = await h.signIn("acme-juno");
    await wakes.sweep();
    expect(await h.plugins.tellOfNotices(new Date())).toBe(1);
    // The pass has read whom to tell, and comes to this one as their closing is under way.
    await tellingMeanwhile((tx) =>
      tx
        .update(pluginNotices)
        .set({ closedAt: new Date() })
        .where(eq(pluginNotices.personId, juno)),
    );
    expect(await told(cookie)).toEqual([]);
    const signals = await readAs(restSignalsSchema, alice, agentPath("juno", "signals"));
    expect(signals.items.filter(({ key }) => key?.startsWith("notice:"))).toEqual([]);
    // They closed it, and are told no more of this one than that they did.
    expect(await tell(DAY)).toBe(0);
    const [row] = await drizzleOf(h.database)
      .select({ event: pluginNotices.toldEventId, at: pluginNotices.toldAt })
      .from(pluginNotices)
      .where(eq(pluginNotices.personId, juno));
    expect(row).toEqual({ event: null, at: null });
  });

  it("lets an administrator change the plugin while it tells, and neither is ended", async () => {
    const { database } = h;
    const bobs = eq(pluginNotices.personId, bobId);
    // As one who was never told.
    await drizzleOf(database).delete(pluginNotices).where(bobs);
    const before = (await told(bob)).length;
    expect(await h.plugins.tellOfNotices(new Date())).toBe(1);
    // The change begins as the pass comes to this member, and holds the workspace first and the
    // install after it, as every change of an install does. A pass that held the two the other
    // way round would wait for the change, and the change for it.
    let changed: Promise<unknown> = Promise.resolve();
    await tellingMeanwhile(
      (tx) => tx.select().from(pluginNotices).where(bobs).for("update"),
      async () => {
        changed = drizzleOf(database).transaction(async (tx) => {
          await tx.select({ id: workspaces.id }).from(workspaces).for("update");
          await sleep(300);
          await tx
            .update(pluginInstalls)
            .set({ updatedAt: new Date() })
            .where(eq(pluginInstalls.key, "club"));
        });
        await sleep(100);
      },
    );
    await changed;
    expect(await told(bob)).toHaveLength(before + 1);
  });

  it("tells a crowd in several events, so many in each and so many a pass, and everyone once", async () => {
    await withCrowd(NOTICE_TOLD_AT_ONCE * NOTICE_EVENTS_A_PASS + 5, async () => {
      // Their notifications are not made: that whoever is told gets one is asked of the few above.
      const before = (await notified()).length;
      const pass = () => h.plugins.tellOfNotices(new Date());
      expect(await pass()).toBe(NOTICE_TOLD_AT_ONCE * NOTICE_EVENTS_A_PASS);
      expect(await pass()).toBe(5);
      expect(await pass()).toBe(0);
      const events = (await notified()).slice(before);
      expect(events.map((event) => event.data.members)).toEqual([
        ...Array.from({ length: NOTICE_EVENTS_A_PASS }, () => NOTICE_TOLD_AT_ONCE),
        5,
      ]);
      // Whom each told is found by its moment too, which is no other's.
      expect(new Set(events.map((event) => event.createdAt)).size).toBe(events.length);
    });
  });

  it("is over for a crowd at once, of however many items", async () => {
    await withCrowd(500, async (ids) => {
      const names = Array.from({ length: MAX_NOTICE_ITEMS }, (_, at) => `item-${at}`);
      for (const item of names) {
        await show("hours", "--item", item);
      }
      const ref = await refOf("hours");
      await settleNotice(h.database, ref, ids, "clearedAt", {}, new Date());
      const rows = await drizzleOf(h.database)
        .select({ cleared: pluginNotices.clearedAt })
        .from(pluginNotices)
        .where(and(inArray(pluginNotices.personId, [...ids]), eq(pluginNotices.notice, "hours")));
      expect(rows).toHaveLength(ids.length * names.length);
      expect(rows.every((row) => row.cleared !== null)).toBe(true);
      await clear("hours");
    });
  });

  it("is another notice for another occasion, told again once an hour has passed", async () => {
    expect((await close(carol, "keys")).status).toBe(204);
    // Said again of the same, it stays closed; of something else it is one they never saw.
    await show("keys");
    expect(await shown(carol)).toEqual([]);
    await show("keys", "--occasion", "spring");
    expect(await shown(carol)).toEqual(["keys"]);
    // A page left open on the one before closes that one, and not this unseen.
    expect((await detailOf(carol, "club")).notices?.[0]?.occasion).toBe("spring");
    expect((await close(carol, "keys")).status).toBe(204);
    expect(await shown(carol)).toEqual(["keys"]);
    expect(await tell()).toBe(0);
    const before = (await told(carol)).length;
    expect(await tell(HOUR)).toBe(1);
    expect(await told(carol)).toHaveLength(before + 1);
    expect(await tell(DAY)).toBe(0);
    // What was over for an occasion that is not the one that stands says nothing of this one.
    await clear("keys", ...whom([await idOf(carol)]), "--occasion", "winter");
    await clear("keys", "--occasion", "winter");
    expect(await shown(carol)).toEqual(["keys"]);
    await clear("keys", ...whom([await idOf(carol)]), "--occasion", "spring");
    expect(await shown(carol)).toEqual([]);
    expect((await told(carol)).every((one) => one.read)).toBe(true);
    await clear("keys");
  });

  it("stays closed for its occasion where a plugin says that they did it, with nothing shown", async () => {
    await show("keys", "--occasion", "autumn");
    expect((await close(carol, "keys", "autumn")).status).toBe(204);
    await clear("keys");
    await clear("keys", ...whom([await idOf(carol)]));
    await show("keys", "--occasion", "autumn");
    expect(await shown(carol)).toEqual([]);
    expect(await tell(DAY)).toBe(0);
    await clear("keys");
  });

  /** The time of a notice for everyone is up, with no pass having come by since. */
  const timeIsUp = () =>
    drizzleOf(h.database)
      .update(pluginInstalls)
      .set({
        notices: sql`jsonb_set(${pluginInstalls.notices}, '{keys,"",until}', '"2026-01-01T00:00:00.000Z"')`,
      })
      .where(eq(pluginInstalls.key, "club"));

  it("stands until its time is up, and is over with nobody saying so", async () => {
    await show("keys", "--occasion", "summer", "--until", new Date(Date.now() + DAY).toISOString());
    expect(await shown(carol)).toEqual(["keys"]);
    const late = 3 * DAY;
    expect(await tell(2 * HOUR)).toBe(1);
    expect((await told(carol))[0]).toEqual({ notice: "keys", read: false });
    // An open page shows it no more, and what told of it is read.
    await toldOpen(carol, ["plugins", "me"], () => tell(late));
    expect((await told(carol))[0]).toEqual({ notice: "keys", read: true });
    expect(await tell(late)).toBe(0);
    expect(await shown(carol)).toEqual([]);
    expect((await invoked(bob, "club", ["notices"])).data).toContainEqual({
      key: "keys",
      shown: false,
    });
    // One whose time was up as it was said is shown to nobody.
    await show("keys", "--occasion", "past", "--until", "2026-01-01T00:00:00+09:00");
    expect(await shown(carol)).toEqual([]);
    await clear("keys");
  });

  it("is not in the way of the next one once its time is up, whatever no pass did yet", async () => {
    await show("keys", "--occasion", "may", "--until", new Date(Date.now() + DAY).toISOString());
    await timeIsUp();
    // Who did the next one is said before it is shown, as ever.
    await clear("keys", ...whom([await idOf(carol)]), "--occasion", "june");
    await show("keys", "--occasion", "june");
    expect(await shown(carol)).toEqual([]);
    await clear("keys");
  });

  it("is over for whoever did it once its time was up, shown for longer after", async () => {
    const carolId = await idOf(carol);
    // Nothing is written of them, and then what is written is of the occasion before.
    await drizzleOf(h.database)
      .delete(pluginNotices)
      .where(sql`${pluginNotices.personId} = ${carolId} and ${pluginNotices.notice} = 'keys'`);
    for (const occasion of ["august", "september"]) {
      const tomorrow = new Date(Date.now() + DAY).toISOString();
      await show("keys", "--occasion", occasion, "--until", tomorrow);
      expect(await shown(carol)).toEqual(["keys"]);
      await timeIsUp();
      await clear("keys", ...whom([carolId]));
      await show("keys", "--occasion", occasion);
      expect(await shown(carol)).toEqual([]);
    }
    await clear("keys");
  });

  it("is not taken back by a pass that found its time up, once the plugin showed it anew", async () => {
    await show("keys", "--occasion", "july", "--until", new Date(Date.now() + DAY).toISOString());
    await timeIsUp();
    await tellingMeanwhile(
      async (tx) => {
        await tx.select().from(pluginInstalls).where(eq(pluginInstalls.key, "club")).for("update");
        await tx
          .update(pluginInstalls)
          .set({
            notices: sql`jsonb_set(${pluginInstalls.notices}, '{keys,""}', '{"occasion": "july", "shownAt": "2026-01-01T00:00:00.000Z"}')`,
          })
          .where(eq(pluginInstalls.key, "club"));
      },
      undefined,
      () => h.plugins.tellOfNotices(new Date()),
    );
    expect(await shown(carol)).toEqual(["keys"]);
    await clear("keys");
  });

  it("is shown and told to nobody where it says it is not to be told, but on the front page", async () => {
    const before = (await notified()).length;
    await show("hours");
    expect(await shown(mira)).toEqual(["hours"]);
    expect((await detailOf(bob, "club")).notices).toContainEqual(
      expect.objectContaining({ key: "hours", tone: "info", page: null, command: null }),
    );
    expect(await tell()).toBe(0);
    expect(await notified()).toHaveLength(before);
    await clear("hours");
  });

  it("is read where a version before showed it by name, once it is over for everyone", async () => {
    const ref = await refOf("keys");
    const carolId = await idOf(carol);
    const now = new Date();
    await clear("keys");
    await showNoticeTo(h.database, ref, "", [carolId], { occasion: "named" }, now);
    const notice = { key: "keys", name: { en: "Fetch the keys" } };
    const input = { personIds: [carolId], notice, everyone: false, now: new Date(+now + DAY) };
    expect(await tellOfNotice(h.database, ref, input)).toBe(1);
    await wakes.sweep();
    expect((await told(carol))[0]).toEqual({ notice: "keys", read: false });
    await show("keys", "--occasion", "all");
    await clear("keys");
    expect((await told(carol))[0]).toEqual({ notice: "keys", read: true });
    await drizzleOf(h.database)
      .delete(pluginNotices)
      .where(and(eq(pluginNotices.personId, carolId), eq(pluginNotices.notice, "keys")));
  });

  it("refuses what the manifest does not declare, and what a notice has no room for", async () => {
    for (const argv of [
      ["show", "nothing"],
      ["clear", "link", "--who", "bob"],
      ["show", "link", "--host", "Bob"],
      ["show", "link", "--occasion", "x".repeat(101)],
      ["show", "link", "--item", "x".repeat(MAX_NOTICE_ITEM_LENGTH + 1)],
      ["show", "link", "--item", " "],
      ["clear", "link", "--item", "two\nlines"],
      ["show", "link", "--item", ".."],
      ["show", "link", "--until", "tomorrow"],
      // Moments the database has no room for.
      ["show", "link", "--until", "0000-01-01T00:00:00Z"],
      ["show", "link", "--until", "9999-12-31T23:59:59-10:00"],
      // For everyone it says one thing: to some of them it stands again, and says no other.
      ["show", "link", "--who", bobId, "--occasion", "again"],
      ["show", "guests", "--host", "Bob", "--count", "2"],
      ["show", "guests", "--who", bobId, "--host", "Bob"],
    ]) {
      const answer = await invoke(carol, "club", argv);
      expect(await errorOf(answer), argv.join(" ")).toBe("plugin.invalid_args");
    }
    // An id of nobody here is passed over: a plugin may know of someone who was never in.
    await clear("link", ...whom(["0190a5c0-0000-7000-8000-000000000000"]));
  });
});

describe("a notice of a plugin for the administrators", () => {
  it("is shown to them and told, whatever role they hold, and to nobody else", async () => {
    await show("door-stuck");
    expect(await shown(alice)).toEqual(["door-stuck"]);
    expect((await detailOf(alice, "club")).notices?.[0]?.tone).toBe("warning");
    expect(await shown(carol)).not.toContain("door-stuck");
    expect(await tell()).toBe(1);
    expect(await told(alice)).toEqual([{ notice: "door-stuck", read: false }]);
    await clear("door-stuck");
    expect(await shown(alice)).toEqual([]);
    expect(await told(alice)).toEqual([{ notice: "door-stuck", read: true }]);
  });
});

describe("a notice of a plugin for those it names", () => {
  const guests = (who: readonly string[], host: string, count: number, occasion: string) =>
    show("guests", ...whom(who), "--host", host, "--count", String(count), "--occasion", occasion);
  const said = async (as: string) =>
    (await detailOf(as, "club")).notices?.find((notice) => notice.key === "guests")?.description;

  it("says to each what it was shown to them with, and to nobody else", async () => {
    await guests([bobId, miraId], "Carol", 2, "friday");
    expect(await said(bob)).toEqual({
      en: "Carol asked 2 to come.",
      ko: "Carol 님이 2명을 초대했습니다.",
    });
    expect(await shown(carol)).not.toContain("guests");
    expect((await invoked(bob, "club", ["notices"])).data).toContainEqual({
      key: "guests",
      shown: true,
    });
    expect(await tell()).toBe(2);
    // The feed says which notice it was, and nothing it was shown with.
    const event = (await notified()).at(-1);
    expect(event?.data.notice?.key).toBe("guests");
    expect(JSON.stringify(event)).not.toContain("Carol");
    // An agent account is told where to read it, and is not woken for what asks nothing of it.
    const signals = await readAs(restSignalsSchema, alice, agentPath("mira", "signals"));
    expect(signals.items.find(({ key }) => key === "notice:club/guests")).toMatchObject({
      text: expect.stringContaining("console plugin club"),
      waits: true,
    });
    // Of the same occasion, it says what it says now, and nobody is told again.
    await guests([bobId], "Carol", 3, "friday");
    expect(await said(bob)).toMatchObject({ en: "Carol asked 3 to come." });
    expect(await said(mira)).toMatchObject({ en: "Carol asked 2 to come." });
    expect(await tell(DAY)).toBe(0);
  });

  it("is over for whoever closed it, until it is about something else", async () => {
    expect((await close(bob, "guests", "friday")).status).toBe(204);
    await guests([bobId], "Carol", 4, "friday");
    expect(await said(bob)).toBeUndefined();
    expect(await said(mira)).toBeDefined();
    await guests([bobId], "Dana", 1, "saturday");
    expect(await said(bob)).toMatchObject({ en: "Dana asked 1 to come." });
    // The one before, closed again by a page left open on it, is not this one.
    expect((await close(bob, "guests", "friday")).status).toBe(204);
    expect(await said(bob)).toMatchObject({ en: "Dana asked 1 to come." });
  });

  it("is told of what it is about now, where nobody was told of the one before", async () => {
    const daraId = await makeAgent(alice, { login: "acme-wren", handle: "dara", name: "Dara" });
    await grantTo(alice, "club", { role: "member", person: daraId });
    const dara = await h.signIn("acme-wren");
    const ofGuests = async () => (await told(dara)).filter((one) => one.notice === "guests");
    await guests([daraId], "Carol", 1, "friday");
    expect(await h.plugins.tellOfNotices(new Date())).toBeGreaterThan(0);
    // Before their notification of it is made, it is about something else.
    await guests([daraId], "Carol", 2, "saturday");
    await wakes.sweep();
    expect(await ofGuests()).toEqual([]);
    expect(await tell()).toBe(1);
    expect(await ofGuests()).toHaveLength(1);
    // Told of that one, they are told of the next within the hour no more.
    await guests([daraId], "Carol", 3, "sunday");
    expect(await tell()).toBe(0);
    await clear("guests", ...whom([daraId]));
  });

  it("is over for each once its time is up, unless it was shown to them anew meanwhile", async () => {
    // As a clock of another part of the world writes it, which is no other moment.
    const until = "2026-01-01T00:00:00+23:00";
    const carolId = await idOf(carol);
    const untilAt = (who: readonly string[], count: number, occasion: string, at: string) =>
      show(
        ...["guests", ...whom(who), "--host", "Eve", "--count", String(count)],
        ...["--occasion", occasion, "--until", at],
      );
    const tomorrow = new Date(Date.now() + DAY).toISOString();
    await untilAt([carolId], 1, "monday", until);
    expect(await said(carol)).toBeUndefined();
    // Every notice of the plugin is read still.
    expect((await invoked(bob, "club", ["notices"])).data).toHaveLength(6);
    await tellingMeanwhile(
      async (tx) => {
        await tx
          .select()
          .from(pluginNotices)
          .where(eq(pluginNotices.personId, carolId))
          .for("update");
        await tx
          .update(pluginNotices)
          .set({ said: { values: { host: "Eve", count: 1 }, until: tomorrow } })
          .where(eq(pluginNotices.personId, carolId));
      },
      undefined,
      () => h.plugins.tellOfNotices(new Date()),
    );
    expect(await said(carol)).toMatchObject({ en: "Eve asked 1 to come." });
    await toldOpen(carol, ["plugins"], () => tell(3 * DAY));
    const [row] = await drizzleOf(h.database)
      .select({ cleared: pluginNotices.clearedAt })
      .from(pluginNotices)
      .where(sql`${pluginNotices.personId} = ${carolId} and ${pluginNotices.notice} = 'guests'`);
    expect(row?.cleared).not.toBeNull();
  });

  it("is taken back from some, or from everyone, and what told them of it is read", async () => {
    await clear("guests", ...whom([miraId]), "--occasion", "saturday");
    expect(await said(mira)).toBeDefined();
    await clear("guests", ...whom([miraId]), "--occasion", "friday");
    expect(await said(mira)).toBeUndefined();
    expect(await said(bob)).toBeDefined();
    await clear("guests");
    expect(await said(bob)).toBeUndefined();
    expect((await told(bob)).filter((one) => one.notice === "guests" && !one.read)).toEqual([]);
    expect((await invoked(bob, "club", ["notices"])).data).toContainEqual({
      key: "guests",
      shown: false,
    });
  });
});

describe("a notice of a plugin about several things at once", () => {
  /** What a member is shown of a notice, by its items, the one shown last first. */
  const items = async (as: string, notice: string) =>
    ((await detailOf(as, "club")).notices ?? []).flatMap((one) =>
      one.key === notice ? [[one.item, one.description.en]] : [],
    );
  const invite = (who: readonly string[], item: string, host: string, ...more: string[]) =>
    show("guests", ...whom(who), "--item", item, "--host", host, "--count", "1", ...more);
  const ofGuests = async (as: string) => (await told(as)).filter((one) => one.notice === "guests");
  /** The items of a notice that anything is kept of for one member. */
  const rowsOf = async (ref: NoticeRef) =>
    (
      await drizzleOf(h.database)
        .select({ item: pluginNotices.item })
        .from(pluginNotices)
        .where(and(eq(pluginNotices.personId, bobId), eq(pluginNotices.notice, ref.notice)))
    ).map((row) => row.item);
  /** So long from now that nothing told before is in the way. */
  let later = 10 * DAY;

  it("shows each beside the others, to each member with what it says to them", async () => {
    const before = (await ofGuests(bob)).length;
    await invite([bobId, miraId], "lunch", "Carol");
    await invite([bobId], "dinner", "Dana");
    // As many as there are members may each be told a thing of their own.
    await invite([await idOf(carol)], "lunch", "Eve");
    expect(await items(bob, "guests")).toEqual([
      ["dinner", "Dana asked 1 to come."],
      ["lunch", "Carol asked 1 to come."],
    ]);
    expect(await items(mira, "guests")).toEqual([["lunch", "Carol asked 1 to come."]]);
    expect(await items(carol, "guests")).toEqual([["lunch", "Eve asked 1 to come."]]);
    // Both are new to one of them, who is told once of the two.
    expect(await tell(later)).toBe(3);
    expect(await ofGuests(bob)).toHaveLength(before + 1);
    expect(await tell(later)).toBe(0);
    // Said again of the same, it says what it says now, stands where it stood, and is told no more.
    await invite([bobId], "lunch", "Carol and Eve");
    expect(await items(bob, "guests")).toEqual([
      ["dinner", "Dana asked 1 to come."],
      ["lunch", "Carol and Eve asked 1 to come."],
    ]);
    expect(await tell(later + DAY)).toBe(0);
  });

  it("is closed and is over one by one, and what told of it is read with the last", async () => {
    // One that is not theirs, or that they were not shown so, is none they close.
    expect((await close(bob, "guests", "", "breakfast")).status).toBe(204);
    expect((await close(bob, "guests", "")).status).toBe(204);
    expect(await items(bob, "guests")).toHaveLength(2);
    expect((await close(bob, "guests", "", "dinner")).status).toBe(204);
    expect(await items(bob, "guests")).toHaveLength(1);
    expect((await ofGuests(bob))[0]?.read).toBe(false);
    await clear("guests", ...whom([bobId]), "--item", "lunch");
    expect(await items(bob, "guests")).toEqual([]);
    expect((await ofGuests(bob))[0]?.read).toBe(true);
    // The others have theirs still, and a clear that names no item is of every one.
    await invite([miraId], "tea", "Dana");
    expect(await items(mira, "guests")).toHaveLength(2);
    await clear("guests", ...whom([miraId]));
    expect(await items(mira, "guests")).toEqual([]);
    expect(await items(carol, "guests")).toHaveLength(1);
    // Closed, it stays closed, whatever else is shown to them.
    await invite([bobId], "dinner", "Dana");
    expect(await items(bob, "guests")).toEqual([]);
  });

  it("is told of a next one a few minutes later, and of the same one an hour later at most", async () => {
    later += 2 * DAY;
    await invite([bobId], "picnic", "Carol");
    expect(await tell(later)).toBe(1);
    await invite([bobId], "hike", "Carol");
    await invite([bobId], "swim", "Carol");
    await invite([bobId], "picnic", "Carol", "--occasion", "again");
    expect(await tell(later + 4 * MINUTE)).toBe(0);
    const before = (await ofGuests(bob)).length;
    expect(await tell(later + 5 * MINUTE)).toBe(1);
    expect(await ofGuests(bob)).toHaveLength(before + 1);
    expect(await tell(later + 59 * MINUTE)).toBe(0);
    expect(await tell(later + 60 * MINUTE)).toBe(1);
    expect(await tell(later + DAY)).toBe(0);
  });

  it("stands no more once its time is up, and the others do", async () => {
    await invite([bobId], "hike", "Carol", "--until", new Date(Date.now() + HOUR).toISOString());
    expect(await items(bob, "guests")).toHaveLength(3);
    await tell(later + 2 * HOUR);
    expect((await items(bob, "guests")).map(([item]) => item).toSorted()).toEqual([
      "picnic",
      "swim",
    ]);
    await clear("guests");
    expect(await items(bob, "guests")).toEqual([]);
  });

  it("is for everyone it is for as well, each with who did it already", async () => {
    later += 2 * DAY;
    await grantTo(alice, "club", { role: "keeper", person: await idOf(alice) });
    // Who did one of them is said before it is shown, as of a notice about one thing.
    await clear("keys", ...whom([await idOf(alice)]), "--item", "attic");
    for (const item of ["cellar", "attic", "__proto__", "constructor"]) {
      await show("keys", "--item", item);
    }
    const names = async (as: string) => (await items(as, "keys")).map(([item]) => item);
    expect(await names(carol)).toEqual(["constructor", "__proto__", "attic", "cellar"]);
    expect(await names(alice)).toEqual(["constructor", "__proto__", "cellar"]);
    const ofKeys = async (as: string) => (await told(as)).filter((one) => one.notice === "keys");
    const before = [(await ofKeys(alice)).length, (await ofKeys(carol)).length];
    await tell(later);
    expect(await tell(later + DAY)).toBe(0);
    expect([(await ofKeys(alice)).length, (await ofKeys(carol)).length]).toEqual(
      before.map((some) => some + 1),
    );
    await clear("keys", "--item", "constructor");
    await clear("keys", "--item", "__proto__");
    expect((await close(carol, "keys", "", "cellar")).status).toBe(204);
    expect(await names(carol)).toEqual(["attic"]);
    expect(await names(alice)).toEqual(["cellar"]);
    // Named by nobody, a member did all of them, and may have all of them again but what they closed.
    await clear("keys", ...whom([await idOf(carol), await idOf(alice)]));
    expect([await names(carol), await names(alice)]).toEqual([[], []]);
    await show("keys", ...whom([await idOf(carol), await idOf(alice)]));
    expect([await names(carol), await names(alice)]).toEqual([["attic"], ["attic", "cellar"]]);
    await clear("keys", ...whom([await idOf(alice)]));
    await show("keys", ...whom([await idOf(alice)]), "--item", "attic");
    expect(await names(alice)).toEqual(["attic"]);
    await clear("keys");
    expect([await names(carol), await names(alice)]).toEqual([[], []]);
    expect((await invoked(bob, "club", ["notices"])).data).toContainEqual({
      key: "keys",
      shown: false,
    });
  });

  it("is so many at once and no more, the first giving way to the last", async () => {
    const many = Array.from({ length: MAX_NOTICE_ITEMS + 2 }, (_, at) => `item-${at}`);
    for (const item of many) {
      await invite([bobId], item, "Carol");
      await show("door-stuck", "--item", item);
    }
    const left = many.slice(2).toReversed();
    expect((await items(bob, "guests")).map(([item]) => item)).toEqual(left);
    expect((await items(alice, "door-stuck")).map(([item]) => item)).toEqual(left);
    // One that gave way is shown again as any other is, and the next gives way to it, which the
    // plugin is told.
    expect((await invite([bobId, miraId], "item-0", "Carol")).data).toEqual({ gaveWay: 1 });
    expect((await show("door-stuck", "--item", "item-21")).data).toEqual({ gaveWay: 0 });
    expect((await show("door-stuck", "--item", "item-0")).data).toEqual({ gaveWay: 1 });
    expect((await items(bob, "guests")).map(([item]) => item)).toEqual([
      "item-0",
      ...left.slice(0, -1),
    ]);
    await clear("guests");
    await clear("door-stuck");
  });

  it("gives way to none whose time is up as it is shown", async () => {
    const past = ["--until", "2026-01-01T00:00:00Z"];
    for (const item of ["lunch", "dinner"]) {
      await invite([bobId], item, "Carol", "--occasion", "stays");
      await show("door-stuck", "--item", item);
    }
    for (let at = 0; at < MAX_NOTICE_ITEMS; at += 1) {
      const gone = [
        await invite([bobId], `gone-${at}`, "Carol", ...past),
        await show("door-stuck", "--item", `gone-${at}`, ...past),
      ];
      expect(gone.map(({ data }) => data)).toEqual([{ gaveWay: 0 }, { gaveWay: 0 }]);
    }
    const names = async () => [
      (await items(bob, "guests")).map(([item]) => item),
      (await items(alice, "door-stuck")).map(([item]) => item),
    ];
    expect(await names()).toEqual([
      ["dinner", "lunch"],
      ["dinner", "lunch"],
    ]);
    // One whose time was up, shown for longer, is the last that was shown again.
    await invite([bobId], "gone-0", "Carol");
    await show("door-stuck", "--item", "gone-0");
    expect(await names()).toEqual([
      ["gone-0", "dinner", "lunch"],
      ["gone-0", "dinner", "lunch"],
    ]);
    // Those whose time is up keep nobody from being told of the others.
    later += 2 * DAY;
    const ofDoor = async () => (await told(alice)).filter((one) => one.notice === "door-stuck");
    const before = (await ofDoor()).length;
    await tell(later);
    expect(await ofDoor()).toHaveLength(before + 1);
    await clear("guests");
    await clear("door-stuck");
  });

  it("is read once all it told of is over, where that is said of two at once", async () => {
    const ref = await refOf("guests");
    for (let round = 0; round < 5; round += 1) {
      later += 2 * DAY;
      const two = [`left-${round}`, `right-${round}`];
      for (const item of two) {
        await invite([bobId], item, "Carol");
      }
      expect(await tell(later)).toBe(1);
      expect((await ofGuests(bob))[0]?.read).toBe(false);
      await Promise.all(
        two.map((item) =>
          takeNoticeBack(h.database, ref, [bobId], "clearedAt", { item }, new Date()),
        ),
      );
      expect((await ofGuests(bob))[0]?.read).toBe(true);
    }
  });

  it("is told once of each, however often a plugin shows more than stand at once", async () => {
    later += 2 * DAY;
    const ref = await refOf("guests");
    const said = { occasion: "", values: { host: "Carol", count: 1 } };
    const all = Array.from({ length: 310 }, (_, at) => `every-${at}`);
    for (const told of [1, 0]) {
      for (const item of all) {
        await showNoticeTo(h.database, ref, item, [bobId], said, new Date());
      }
      expect(await tell(later)).toBe(told);
      later += DAY;
    }
    // Those that only gave way are none that is kept.
    const kept = await rowsOf(ref);
    expect(kept.length).toBeLessThan(all.length);
    expect(kept).toEqual(expect.arrayContaining(all.slice(-MAX_NOTICE_ITEMS)));
    await clear("guests");
  });

  it("keeps of what is over the last of it alone, what they closed apart from the rest", async () => {
    const ref = await refOf("guests");
    await drizzleOf(h.database).delete(pluginNotices).where(eq(pluginNotices.personId, bobId));
    const { workspaceId } = ref;
    const at = (minutes: number) => new Date(Date.now() - DAY + minutes * MINUTE);
    const row = { workspaceId, pluginKey: "club", notice: "guests", personId: bobId };
    const said = { values: { host: "Carol", count: 1 } };
    const rows = (name: string, marks: (at: Date) => object) =>
      Array.from({ length: 150 }, (_, one) => ({
        ...{ ...row, item: `${name}-${one}`, said, shownAt: at(one), ...marks(at(one)) },
      }));
    await drizzleOf(h.database)
      .insert(pluginNotices)
      .values([
        ...rows("closed", (closedAt) => ({ closedAt })),
        ...rows("told", (clearedAt) => ({ clearedAt, toldEventId: 1, toldAt: clearedAt })),
        ...rows("gave", (clearedAt) => ({ clearedAt })),
        { ...row, item: "stands", said, shownAt: at(0) },
      ]);
    await tell(later);
    const kept = await rowsOf(ref);
    const last = (name: string) => Array.from({ length: 100 }, (_, one) => `${name}-${one + 50}`);
    expect(kept.toSorted()).toEqual([...last("closed"), ...last("told"), "stands"].toSorted());
    // What was closed lately stays closed.
    await invite([bobId], "closed-140", "Carol");
    expect((await items(bob, "guests")).map(([item]) => item)).toEqual(["stands"]);
    await clear("guests");
  });

  it("puts a value on one line and cuts a long one, so that nobody's words are in its way", async () => {
    await invite([bobId], "long", `Carol   and ${"others ".repeat(40)}`);
    const [[, about = ""] = []] = await items(bob, "guests");
    expect(about).toMatch(/^Carol and others others .*… asked 1 to come\.$/);
    expect(about.length).toBeLessThanOrEqual(MAX_NOTICE_VALUE_LENGTH + " asked 1 to come.".length);
    // One that says nothing, a title left empty say, is in nobody's way either.
    await invite([bobId], "long", " \u200b ");
    expect(await items(bob, "guests")).toEqual([["long", "… asked 1 to come."]]);
    await clear("guests");
  });
});

describe("what a manifest says needs an optional capability", () => {
  const frame = (query: string) =>
    get({ cookie: bob, referer: `${SIGN_IN_URL}/` }, `${pluginPath("club", "frame")}?${query}`);

  it("is not there while the capability is off, and is once it is on", async () => {
    await show("tune");
    const off = await detailOf(bob, "club");
    expect(off.pages.map((page) => page.key)).toEqual(["door"]);
    expect(off.widgets.map((widget) => widget.key)).toEqual(["guests"]);
    expect(off.notices?.map((notice) => notice.key)).toEqual(["link"]);
    expect((await frame("page=door")).status).toBe(200);
    expect((await frame("page=radio")).status).toBe(404);
    expect((await frame("widget=now")).status).toBe(404);
    const turn = (on: boolean) =>
      sendAs(
        restPluginDetailSchema,
        alice,
        "PATCH",
        pluginPath("club", "consent"),
        { optional: { [RADIO]: on } },
        200,
      );
    await turn(true);
    const on = await detailOf(bob, "club");
    expect(on.pages.map((page) => page.key)).toEqual(["door", "radio"]);
    expect(on.widgets.map((widget) => widget.key)).toEqual(["now", "guests"]);
    expect(on.notices?.map((notice) => notice.key)).toEqual(["link", "tune"]);
    expect((await frame("page=radio")).status).toBe(200);
    await turn(false);
    expect((await detailOf(bob, "club")).pages.map((page) => page.key)).toEqual(["door"]);
  });
});

describe("what a plugin reads of the workspace", () => {
  it("has the services an administrator named, as every member reads them", async () => {
    expect((await invoked(bob, "club", ["services"])).data).toEqual([]);
    await sendAs(
      restWorkspaceSchema,
      alice,
      "PATCH",
      REST_ROUTES.workspace,
      { services: { messenger: { kind: "discord", server: "1300000000000000001" } } },
      200,
    );
    expect((await invoked(bob, "club", ["services"])).data).toEqual([
      { role: "messenger", service: { kind: "discord", server: "1300000000000000001" } },
    ]);
  });
});

describe("a plugin that is off", () => {
  it("shows no notice and no notification of one, tells nobody, and forgets when it is purged", async () => {
    expect((await told(bob)).length).toBeGreaterThan(0);
    expect((await send(alice, "POST", pluginPath("club", "disable"))).status).toBe(200);
    expect(await told(bob)).toEqual([]);
    expect(await tell()).toBe(0);
    const purged = await send(alice, "POST", pluginPath("club", "purge"), { confirm: "club" });
    expect(purged.ok, await purged.clone().text()).toBe(true);
    await enable(alice, "club", { consent: ["people:read"] });
    await grantTo(alice, "club", { role: "member", person: bobId });
    expect(await shown(bob)).toEqual([]);
    await invoked(bob, "club", ["show", "link"]);
    expect(await shown(bob)).toEqual(["link"]);
    expect(await tell()).toBe(1);
    // What a person was told of a notice is read once they saw to it, wherever they did.
    expect(await told(bob)).toEqual([{ notice: "link", read: false }]);
    await invoked(bob, "club", ["link"]);
    expect(await told(bob)).toEqual([{ notice: "link", read: true }]);
    expect(await shown(bob)).toEqual([]);
  });
});
