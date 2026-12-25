import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import {
  agentPath,
  pluginPath,
  REST_ROUTES,
  type RestPluginGrant,
  restEventsSchema,
  restNotificationsSchema,
  restPluginDetailSchema,
  restPluginsSchema,
  restSignalsSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf, type Transaction } from "../db/client.js";
import {
  people,
  pluginFirstSteps,
  pluginGrants,
  pluginInstalls,
  workspaces,
} from "../db/schema.js";
import type { BoardWakes } from "../jobs/board-wakes.js";
import { FIRST_STEP_ASKED_AT_ONCE, isForMember, waysOf } from "../plugins/first-steps.js";
import { apiOf, bearer, errorOf, wakesOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { SIGN_IN_URL } from "../testing/harness.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { CLUB_PLUGIN_DIR } from "../testing/plugins.js";

// The first steps of a plugin (ADR-0337, docs/specs/plugins/first-steps.md): what a plugin says of
// its own, whom the console shows one to and asks, once each, and how one is over; and the pages
// and widgets that are there with an optional capability alone. Needs PostgreSQL and the compiled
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
let wakes: BoardWakes;
let alice: string;
let bob: string;
let carol: string;
let mira: string;
let bobId: string;
let miraId: string;
let bobMember: RestPluginGrant;

/** What the plugin says of a step, by a command of its own. */
const say = (word: string, step: string, ...who: readonly string[]) =>
  invoked(carol, "club", ["say", word, step, ...who.flatMap((id) => ["--who", id])]);
/** The first steps a member is shown, by their keys, in the listing the pages read. */
const shown = async (as: string) =>
  (await readAs(restPluginsSchema, as, REST_ROUTES.plugins)).items
    .find((plugin) => plugin.key === "club")
    ?.firstSteps?.map((step) => step.key);
/** One pass that asks, and one that tells what it asked. */
const ask = async (): Promise<number> => {
  const asked = await h.plugins.askForFirstSteps(new Date());
  await wakes.sweep();
  return asked;
};
/** The first steps a member was told of, newest first, and whether each is read. */
const told = async (as: string) =>
  (await readAs(restNotificationsSchema, as, REST_ROUTES.notifications)).items
    .filter((one) => one.kind === "first_step")
    .map((one) => ({ step: one.event.data.step?.key, read: one.readAt !== null }));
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
/** One pass that tells, come to a lock that this holds, and let go on when the rest of this is done. */
const tellingMeanwhile = async (
  hold: (tx: Transaction) => Promise<unknown>,
  then: () => Promise<unknown> = async () => undefined,
) => {
  const { database } = h;
  const { sweeping } = await drizzleOf(database).transaction(async (tx) => {
    await hold(tx);
    const pass = wakes.sweep();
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
const asked = async () =>
  (await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)).items.filter(
    (event) => event.kind === "plugin.asked",
  );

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

describe("whom a first step is for", () => {
  const manifest = {
    roles: { member: { name: { en: "Member" }, description: { en: "In." } } },
    pages: [{ key: "door", name: { en: "Door" }, level: "workspace" as const }],
  };
  const step = { key: "link", name: { en: "Link" }, description: { en: "Once." }, page: "door" };
  const plugin = { manifest, commands: {}, consent: [] };

  it("is whoever holds a role of the plugin's, and nobody by administering alone", () => {
    const held = { kind: "person", held: ["member"], uses: ["member"] } as const;
    expect(isForMember(step, held, plugin)).toBe(true);
    // An administrator may open every page, and has nothing to do in a plugin they do not use.
    expect(isForMember(step, { ...held, held: [] }, plugin)).toBe(false);
  });

  it("is an agent account where a command does it, and a person where a page does", () => {
    const agent = { kind: "agent", held: ["member"], uses: ["member"] } as const;
    expect(isForMember(step, agent, plugin)).toBe(false);
    const command = { kind: "command", about: "Links.", args: {}, roles: null } as const;
    const linked = { ...step, command: "link" };
    expect(isForMember(linked, agent, { ...plugin, commands: { link: command } })).toBe(true);
    // One the module does not define, or that asks a role they do not hold, does it for nobody.
    expect(isForMember(linked, agent, plugin)).toBe(false);
    const closed = { link: { ...command, roles: ["keeper"] } };
    expect(isForMember(linked, agent, { ...plugin, commands: closed })).toBe(false);
  });

  it("has the ways a member may use, and no other", () => {
    const command = { kind: "command", about: "Links.", args: {}, roles: ["keeper"] } as const;
    const both = { ...step, command: "link" };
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

describe("a first step of a plugin", () => {
  it("is nobody's until the plugin says it is there to be done", async () => {
    expect(await shown(bob)).toEqual([]);
    expect(await ask()).toBe(0);
    expect((await invoked(bob, "club", ["steps"])).data).toEqual([
      { key: "link", open: false },
      { key: "keys", open: false },
      { key: "tune", open: false },
    ]);
  });

  it("is shown to whoever has it to do, with the way to do it, once it is", async () => {
    // Who did it already is said first, and is never shown it nor told.
    await say("done", "link", await idOf(carol));
    await say("open", "link");
    // Said again, nothing changes.
    await say("open", "link");
    expect((await invoked(bob, "club", ["steps"])).data).toContainEqual({
      key: "link",
      open: true,
    });
    expect(await shown(bob)).toEqual(["link"]);
    expect(await shown(carol)).toEqual([]);
    // An administrator who holds no role of it has nothing to do in it first.
    expect(await shown(alice)).toEqual([]);
    const detail = await detailOf(bob, "club");
    expect(detail.firstSteps).toEqual([
      {
        key: "link",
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
    const picture = await get({}, detail.firstSteps?.[0]?.image ?? "");
    expect(picture.status).toBe(200);
    expect(picture.headers.get("content-type")).toBe("image/svg+xml");
    expect(picture.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("is told once to each, however many passes look, and names nobody in the feed", async () => {
    // Two passes at once, as two processes make them.
    const both = await Promise.all([
      h.plugins.askForFirstSteps(new Date()),
      h.plugins.askForFirstSteps(new Date()),
    ]);
    expect(both.reduce((all, one) => all + one, 0)).toBe(2);
    await wakes.sweep();
    expect(await ask()).toBe(0);
    expect(await told(bob)).toEqual([{ step: "link", read: false }]);
    // An account is woken with what it is told, which reads it.
    expect(await told(mira)).toEqual([{ step: "link", read: true }]);
    expect(await told(carol)).toEqual([]);
    expect(await told(alice)).toEqual([]);
    const [event, ...others] = await asked();
    expect(others).toEqual([]);
    expect(event).toMatchObject({ actor: null, plugin: "club", data: { key: "club", members: 2 } });
    expect(JSON.stringify(event)).not.toContain(bobId);
    // An agent account is woken with the command that does it.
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
    expect(await told(mira)).toEqual([{ step: "link", read: true }]);
    // Theirs to do again, it is shown again, and nobody is told twice.
    await say("undone", "link", miraId);
    expect(await shown(mira)).toEqual(["link"]);
    expect(await ask()).toBe(0);
    await say("done", "link", miraId);
  });

  it("finds whoever joins later, and tells them", async () => {
    const dana = await h.signIn("dana");
    expect(await shown(dana)).toEqual([]);
    await grantTo(alice, "club", { role: "member", person: await idOf(dana) });
    expect(await shown(dana)).toEqual(["link"]);
    expect(await ask()).toBe(1);
    expect(await told(dana)).toEqual([{ step: "link", read: false }]);
    // Closed, it is gone for good, whatever the plugin says after.
    const path = pluginPath("club", "first-steps", "link", "close");
    expect((await send(dana, "POST", path)).status).toBe(204);
    expect((await send(dana, "POST", path)).status).toBe(204);
    expect(await shown(dana)).toEqual([]);
    expect(await told(dana)).toEqual([{ step: "link", read: true }]);
    await say("undone", "link", await idOf(dana));
    expect(await shown(dana)).toEqual([]);
    // The others still have it.
    expect(await shown(bob)).toEqual(["link"]);
  });

  it("is closed for the asker alone, from the console's own pages, and only one there is", async () => {
    const path = pluginPath("club", "first-steps", "link", "close");
    expect((await send({ cookie: bob }, "POST", path)).status).toBe(403);
    expect((await send({}, "POST", path)).status).toBe(403);
    for (const missing of [
      pluginPath("club", "first-steps", "none", "close"),
      pluginPath("nothing", "first-steps", "link", "close"),
    ]) {
      const answer = await send(bob, "POST", missing);
      expect(answer.status).toBe(404);
      expect(await errorOf(answer)).toBe("plugin.not_found");
    }
    expect(await shown(bob)).toEqual(["link"]);
  });

  it("is for the roles it names, and not for who holds none of the plugin's any more", async () => {
    await say("open", "keys");
    expect(await shown(carol)).toEqual(["keys"]);
    expect(await shown(bob)).toEqual(["link"]);
    // One with no picture, no icon and no command says so.
    expect((await detailOf(carol, "club")).firstSteps).toMatchObject([
      { key: "keys", glyph: null, image: null, page: "door", command: null },
    ]);
    expect(await ask()).toBe(1);
    expect(await told(carol)).toEqual([{ step: "keys", read: false }]);
    // Not there any more: shown to nobody, what told of it is read, and an open window hears so;
    // who was told is not told again when it is back, and has it on the page.
    await toldOpen(carol, ["plugins", "me"], () => say("close", "keys"));
    expect(await shown(carol)).toEqual([]);
    expect(await told(carol)).toEqual([{ step: "keys", read: true }]);
    await toldOpen(carol, ["plugins"], () => say("open", "keys"));
    expect(await shown(carol)).toEqual(["keys"]);
    expect(await ask()).toBe(0);
    const away = await send(alice, "DELETE", pluginPath("club", "grants", bobMember.id));
    expect(away.status).toBe(200);
    expect(await shown(bob)).toEqual([]);
    bobMember = await grantTo(alice, "club", { role: "member", person: bobId });
    expect(await shown(bob)).toEqual(["link"]);
  });

  it("tells nobody of a step that was closed between the asking and the telling", async () => {
    const fayId = await makeAgent(alice, { login: "gus", handle: "fay", name: "Fay" });
    await grantTo(alice, "club", { role: "member", person: fayId });
    const fay = await h.signIn("gus");
    expect(await h.plugins.askForFirstSteps(new Date())).toBe(1);
    await say("close", "link");
    await wakes.sweep();
    expect(await told(fay)).toEqual([]);
    const signals = await readAs(restSignalsSchema, alice, agentPath("fay", "signals"));
    // Woken by nothing of it: what it has is the console's first message to an account.
    expect(signals.items.filter(({ key }) => key?.startsWith("first-step:"))).toEqual([]);
    await say("open", "link");
    expect(await shown(fay)).toEqual(["link"]);
  });

  it("tells nobody of a step they closed while the pass was telling the others", async () => {
    const juno = await makeAgent(alice, { login: "acme-juno", handle: "juno", name: "Juno" });
    await grantTo(alice, "club", { role: "member", person: juno });
    const cookie = await h.signIn("acme-juno");
    await wakes.sweep();
    expect(await h.plugins.askForFirstSteps(new Date())).toBe(1);
    // The pass has read whom to tell, and comes to this one as their closing is under way.
    await tellingMeanwhile((tx) =>
      tx
        .update(pluginFirstSteps)
        .set({ closedAt: new Date() })
        .where(eq(pluginFirstSteps.personId, juno)),
    );
    expect(await told(cookie)).toEqual([]);
    const signals = await readAs(restSignalsSchema, alice, agentPath("juno", "signals"));
    expect(signals.items.filter(({ key }) => key?.startsWith("first-step:"))).toEqual([]);
  });

  it("lets an administrator change the plugin while it tells, and neither is ended", async () => {
    const { database } = h;
    const bobs = eq(pluginFirstSteps.personId, bobId);
    // As one who was never asked.
    await drizzleOf(database).delete(pluginFirstSteps).where(bobs);
    const before = (await told(bob)).length;
    expect(await h.plugins.askForFirstSteps(new Date())).toBe(1);
    // The change begins as the pass comes to this member, and holds the workspace first and the
    // install after it, as every change of an install does. A pass that held the two the other
    // way round would wait for the change, and the change for it.
    let changed: Promise<unknown> = Promise.resolve();
    await tellingMeanwhile(
      (tx) => tx.select().from(pluginFirstSteps).where(bobs).for("update"),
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

  it("asks a crowd in several events, so many in each, and everyone once", async () => {
    const { database } = h;
    const [{ workspaceId } = { workspaceId: "" }] = await drizzleOf(database)
      .select({ workspaceId: people.workspaceId })
      .from(people)
      .where(eq(people.id, bobId));
    const crowd = await drizzleOf(database)
      .insert(people)
      .values(
        Array.from({ length: FIRST_STEP_ASKED_AT_ONCE + 5 }, (_, at) => ({
          workspaceId,
          host: "gh",
          hostAccountId: `crowd-${at}`,
          login: `crowd-${at}`,
          lastLoginAt: new Date(),
        })),
      )
      .returning({ id: people.id });
    await drizzleOf(database)
      .insert(pluginGrants)
      .values(
        crowd.map(({ id }) => ({ workspaceId, pluginKey: "club", role: "member", personId: id })),
      );
    expect(await ask()).toBe(FIRST_STEP_ASKED_AT_ONCE);
    expect(await ask()).toBe(5);
    expect(await ask()).toBe(0);
    await drizzleOf(database)
      .delete(people)
      .where(
        inArray(
          people.id,
          crowd.map(({ id }) => id),
        ),
      );
  });

  it("refuses what the manifest does not declare, and people who are none", async () => {
    for (const argv of [
      ["say", "open", "nothing"],
      ["say", "done", "link", "--who", "bob"],
    ]) {
      const answer = await invoke(carol, "club", argv);
      expect(await errorOf(answer), argv.join(" ")).toBe("plugin.invalid_args");
    }
    // An id of nobody here is passed over: a plugin may know of someone who was never in.
    await say("done", "link", "0190a5c0-0000-7000-8000-000000000000");
  });
});

describe("what a manifest says needs an optional capability", () => {
  const frame = (query: string) =>
    get({ cookie: bob, referer: `${SIGN_IN_URL}/` }, `${pluginPath("club", "frame")}?${query}`);

  it("is not there while the capability is off, and is once it is on", async () => {
    await say("open", "tune");
    const off = await detailOf(bob, "club");
    expect(off.pages.map((page) => page.key)).toEqual(["door"]);
    expect(off.widgets.map((widget) => widget.key)).toEqual(["guests"]);
    expect(off.firstSteps?.map((step) => step.key)).toEqual(["link"]);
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
    expect(on.firstSteps?.map((step) => step.key)).toEqual(["link", "tune"]);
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
  it("shows no first step and no notification of one, asks nobody, and forgets when it is purged", async () => {
    expect((await told(bob)).length).toBe(1);
    expect((await send(alice, "POST", pluginPath("club", "disable"))).status).toBe(200);
    expect(await told(bob)).toEqual([]);
    expect(await ask()).toBe(0);
    const purged = await send(alice, "POST", pluginPath("club", "purge"), { confirm: "club" });
    expect(purged.ok, await purged.clone().text()).toBe(true);
    await enable(alice, "club", { consent: ["people:read"] });
    await grantTo(alice, "club", { role: "member", person: bobId });
    expect(await shown(bob)).toEqual([]);
    await invoked(bob, "club", ["say", "open", "link"]);
    expect(await shown(bob)).toEqual(["link"]);
    expect(await ask()).toBe(1);
    // What a person was told of a step is read once they did it, wherever they did.
    expect(await told(bob)).toEqual([{ step: "link", read: false }]);
    await invoked(bob, "club", ["link"]);
    expect(await told(bob)).toEqual([{ step: "link", read: true }]);
    expect(await shown(bob)).toEqual([]);
  });
});
