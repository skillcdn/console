import { readdir, readFile } from "node:fs/promises";
import {
  agentPath,
  REST_ROUTES,
  type RestNotification,
  restAgentEnvironmentMadeSchema,
  restAgentEnvironmentsSchema,
  restEventsSchema,
  restNoticesSchema,
  restNotificationsSchema,
  restRunnerHeartbeatInputSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { and, asc, count, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { Client } from "pg";
import { pino } from "pino";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { recordHeartbeat, sendSignal } from "./db/queries/agent-runners.js";
import { EVENTS_CHANNEL, recordEvent } from "./db/queries/events.js";
import {
  beginHosted,
  endHosted,
  endRole,
  forgetUnhosted,
  sayHosted,
  sayRole,
  takeRunnerLeft,
} from "./db/queries/hosting.js";
import {
  connectMemberDirectory,
  disconnectMemberDirectory,
  noteDirectoryFailed,
  noteDirectoryRead,
  noteDirectoryUnconnected,
} from "./db/queries/member-directories.js";
import { notificationsOfEvents } from "./db/queries/notifications.js";
import { lookForNotices, noteJoined, tellOwnNotices } from "./db/queries/own-notices.js";
import { toPerson } from "./db/queries/people.js";
import { deleteExpiredTokens } from "./db/queries/tokens.js";
import { noteBoundsNear } from "./db/queries/usage.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import {
  agentHosted,
  agentProductSignIns,
  agentRunners,
  agentSettings,
  agentSignals,
  events,
  ownNotices,
  people,
  pluginNotices,
  tokens,
} from "./db/schema.js";
import { RunnerWatch } from "./jobs/runner-watch.js";
import { noticeToCarry } from "./own-notices.js";
import { apiOf, bearer, boardOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The console's own notices (ADR-0404): what broke stands on the front page of whoever can mend
// it and of nobody else, they are told of it once and that it is mended, and nothing of it stays.

const MINUTE = 60_000;
const DAY = 86_400_000;
const NEW_ONES = ["new-1", "new-2", "new-3", "new-4"];

let now = new Date("2026-11-10T01:00:00.000Z");
const later = (ms: number): void => {
  now = new Date(now.getTime() + ms);
};

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh", { more: ["kite-1", "wren-1", ...NEW_ONES] })],
  admins: ["alice"],
  listed: ["alice", "bob", "dana", "eli", "gus", ...NEW_ONES],
  clock: { now: () => now },
});
const { get, send, readAs, sendAs, idOf, makeAgent, commandOf } = apiOf(h);

let workspaceId: string;
/** Administers. */
let alice: string;
/** Manages mira, and reports to dana. */
let bob: string;
let dana: string;
/** An agent account that reports to bob. */
let mira: string;
let miraId: string;
/** An agent account that reports to mira. */
let kiteId: string;
/** An agent account that administers, and reports to alice, who made it. */
let wren: string;
let wrenId: string;
let everyone: Readonly<Record<string, string>>;

const db = () => drizzleOf(h.database);

/** How an account's runner stands, as if it had said so. */
const stands = async (
  personId: string,
  values: Partial<typeof agentRunners.$inferInsert>,
): Promise<void> => {
  const row = {
    state: "running",
    reason: "completed",
    stateAt: now,
    heardAt: now,
    stateUntil: null,
    signIn: null,
    sources: null,
    stopSignal: null,
    ...values,
  } as const;
  await db()
    .insert(agentRunners)
    .values({ personId, ...row })
    .onConflictDoUpdate({ target: agentRunners.personId, set: row });
};
/** Not heard from, as the console found at some moment, five minutes after the last word. */
const silent = (personId: string, found = new Date(now.getTime() - 10 * MINUTE)) =>
  stands(personId, {
    state: "unheard",
    reason: "no_heartbeat",
    stateAt: found,
    heardAt: new Date(found.getTime() - 5 * MINUTE),
  });

/** One look of the console's, by a process that did not look before, which tells who is to be told; one that has run for long, where nothing else is said. */
const pass = async (upForMs = Number.POSITIVE_INFINITY): Promise<void> => {
  const wakes = wakesOf(h, { now: () => now }, { upForMs: () => upForMs });
  await wakes.sweep();
  await wakes.close();
};

/** The same once what is so by now has been so for ten minutes, before which nobody hears that a thing is mended. */
const lasting = async (): Promise<void> => {
  await pass();
  later(10 * MINUTE);
  // What runs is heard of all the while.
  await db().update(agentRunners).set({ heardAt: now }).where(eq(agentRunners.state, "running"));
  await pass();
};

const RUNNER = "0197c1de-0000-7000-8000-00000000000a";
const settle = (personId: string, settings: typeof agentSettings.$inferInsert.settings) =>
  db()
    .insert(agentSettings)
    .values({ personId, settings })
    .onConflictDoUpdate({ target: agentSettings.personId, set: { settings } });
/** Has an account run at the console, whose part that runs accounts is there, and that has not begun it. */
const atConsole = async (personId: string): Promise<void> => {
  await settle(personId, { runs: "hosted", driver: "codex-cloud" });
  await silent(personId, new Date(now.getTime() - DAY));
  await consoleRuns();
};
const consoleRuns = (forMs = 30 * DAY) =>
  sayRole(h.database, {
    workspaceId,
    instance: RUNNER,
    version: "0.9.0",
    now,
    until: new Date(now.getTime() + forMs),
  });
const onMachine = async (personId: string): Promise<void> => {
  await db().delete(agentHosted).where(eq(agentHosted.personId, personId));
  await settle(personId, {});
};
const beginsAtConsole = (personId: string) =>
  beginHosted(h.database, {
    personId,
    instance: RUNNER,
    tokenHash: crypto.randomUUID(),
    expiresAt: new Date(now.getTime() + 15 * MINUTE),
    now,
  });
/** The console begins an account and fails to, as it does again each minute. */
const failsToStart = async (personId: string): Promise<void> => {
  const begun = await beginsAtConsole(personId);
  await pass();
  const of = { personId, instance: RUNNER, rests: false, now };
  await endHosted(h.database, { ...of, sessionId: begun?.sessionId ?? "" });
  await sayHosted(h.database, { ...of, waits: "start" });
  await pass();
};

/** Notes the runners that went silent, as the worker does each minute. */
const watch = async (): Promise<void> => {
  const runners = new RunnerWatch({
    database: h.database,
    clock: { now: () => now },
    logger: pino({ level: "silent" }),
  });
  await runners.sweep();
  await runners.close();
};

const noticesOf = async (as: string) =>
  (await readAs(restNoticesSchema, as, REST_ROUTES.notices)).items;
const shown = async (as: string) =>
  (await noticesOf(as)).map((one) => `${one.key} ${one.what} ${one.account ?? "-"}`);
/** Whose front page shows anything, and what. */
const whoSees = async () =>
  Object.fromEntries(
    (
      await Promise.all(
        Object.entries(everyone).map(async ([who, as]) => [who, await shown(as)] as const),
      )
    ).filter(([, all]) => all.length > 0),
  );

const toldAs = async (as: string): Promise<readonly RestNotification[]> =>
  (
    await readAs(restNotificationsSchema, as, `${REST_ROUTES.notifications}?limit=100`)
  ).items.filter((one) => one.event.kind === "workspace.notified");
const saidOf = ({ kind, readAt, event }: RestNotification) =>
  `${kind} ${event.data.standing?.key} ${event.data.standing?.state} ${event.data.standing?.what}${readAt === null ? "" : " read"}`;
const seen = new Map<string, number>();
/** What each member was told since they were last asked of, those who were told nothing left out. */
const news = async () => {
  const all: Record<string, string[]> = {};
  for (const [who, as] of Object.entries(everyone)) {
    const before = seen.get(who) ?? 0;
    const items = await toldAs(as);
    seen.set(who, Math.max(before, ...items.map((one) => one.event.id)));
    const fresh = items.filter((one) => one.event.id > before).map(saidOf);
    if (fresh.length > 0) {
      all[who] = fresh.reverse();
    }
  }
  return all;
};
/** Whom each notice since the last was handed over as told, by which a carrier sends it, whatever their bell shows by then. */
let handedUpTo = 0;
const handed = async () => {
  const rows = await db()
    .select({ id: events.id, data: events.data })
    .from(events)
    .where(and(eq(events.kind, "workspace.notified"), gt(events.id, handedUpTo)))
    .orderBy(asc(events.id));
  handedUpTo = rows.at(-1)?.id ?? handedUpTo;
  const told = await notificationsOfEvents(
    h.database,
    rows.map((row) => row.id),
  );
  const names = new Map(
    await Promise.all(
      Object.entries(everyone).map(async ([who, as]) => [await idOf(as), who] as const),
    ),
  );
  return rows.map(({ id, data }) => {
    const { standing, handle } = data as {
      standing?: { key: string; what: string };
      handle?: string;
    };
    const to = (told.get(id) ?? []).map((one) => names.get(one.personId) ?? one.personId).sort();
    return `${standing?.key} ${standing?.what} ${handle ?? "-"}: ${to.join(" ")}`;
  });
};
const close = async (as: string, index = 0) => {
  const one = (await noticesOf(as))[index];
  const answer = await send(as, "POST", `${REST_ROUTES.notices}/close`, {
    key: one?.key,
    item: one?.item,
    occasion: one?.occasion,
  });
  expect(answer.status).toBe(204);
};
const manage = async (personId: string, managerId: string) => {
  const answer = await send(alice, "PATCH", `${REST_ROUTES.people}/${personId}`, { managerId });
  expect(answer.status, await answer.clone().text()).toBe(200);
};
/** What an agent account was sent, the last first. */
const signalsTo = (personId: string) =>
  db()
    .select({ text: agentSignals.text, waits: agentSignals.waits })
    .from(agentSignals)
    .where(eq(agentSignals.personId, personId))
    .orderBy(desc(agentSignals.number));
/** Has some of bob and dana out of the workspace while something is looked at, and in again after. */
const without = async (
  names: readonly ("bob" | "dana")[],
  look: () => Promise<void>,
): Promise<void> => {
  const all = everyone;
  const ids = await Promise.all(names.map((name) => idOf(all[name] ?? "")));
  const put = async (status: string) => {
    for (const id of ids) {
      const answer = await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { status });
      expect(answer.status, await answer.clone().text()).toBe(200);
    }
  };
  await put("deactivated");
  everyone = Object.fromEntries(
    Object.entries(all).filter(([who]) => !names.some((name) => name === who)),
  );
  try {
    await look();
  } finally {
    await put("active");
    bob = names.includes("bob") ? await h.signIn("bob") : bob;
    dana = names.includes("dana") ? await h.signIn("dana") : dana;
    everyone = { ...all, bob, dana };
  }
};
const lastSignalTo = async (personId: string) => (await signalsTo(personId))[0];

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  dana = await h.signIn("dana");
  const bobId = await idOf(bob);
  ({ id: workspaceId } = await ensureWorkspace(h.database, { name: "Acme", now, rename: false }));
  await manage(bobId, await idOf(dana));
  miraId = await makeAgent(alice, {
    login: "carol",
    handle: "mira",
    name: "Mira",
    managerId: bobId,
  });
  kiteId = await makeAgent(alice, {
    login: "kite-1",
    handle: "kite",
    name: "Kite",
    managerId: miraId,
  });
  wrenId = await makeAgent(alice, { login: "wren-1", handle: "wren", name: "Wren" });
  const made = await send(alice, "PATCH", `${REST_ROUTES.people}/${wrenId}`, { role: "admin" });
  expect(made.status, await made.clone().text()).toBe(200);
  mira = await h.signIn("carol");
  wren = await h.signIn("wren-1");
  everyone = { alice, bob, dana, mira, kite: await h.signIn("kite-1"), wren };
  await pass();
  later(DAY);
  await pass();
});

beforeEach(async () => {
  // Each begins with everything well, everybody told so and an hour gone by.
  for (const id of [miraId, kiteId, wrenId]) {
    await stands(id, {});
  }
  await lasting();
  later(2 * 60 * MINUTE);
  for (const id of [miraId, kiteId, wrenId]) {
    await stands(id, {});
  }
  await news();
  await handed();
});

describe("what broke of an agent account", () => {
  it("stands for whom it reports to and for nobody else, until it runs again", async () => {
    await silent(miraId, new Date(now.getTime() - 9 * MINUTE));
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await news()).toEqual({});
    later(MINUTE);
    await pass();
    expect(await whoSees()).toEqual({ bob: ["account unheard mira"] });
    expect(await news()).toEqual({ bob: ["agent account stands unheard"] });
    // However often the console looks.
    later(DAY);
    await pass();
    expect(await news()).toEqual({});
    // It goes from the page at once, and is said to run once it has for a while.
    await stands(miraId, {});
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await news()).toEqual({});
    await lasting();
    expect(await news()).toEqual({ bob: ["agent account over over"] });
    expect((await toldAs(bob)).slice(0, 2).map(saidOf)).toEqual([
      "agent account over over",
      "agent account stands unheard read",
    ]);
  });

  it("has the open pages of whoever was told ask again at the first look that does not see it", async () => {
    await stands(miraId, { state: "refused", reason: "model_refused" });
    // Alice is told of another, which goes on.
    await stands(wrenId, { state: "refused", reason: "model_refused" });
    await pass();
    const names = new Map([
      [await idOf(bob), "bob"],
      [await idOf(dana), "dana"],
      [await idOf(alice), "alice"],
    ]);
    const heard: string[] = [];
    const listener = new Client({ connectionString: h.testDatabase.connectionString });
    listener.on("notification", ({ payload = "" }) => {
      const name = names.get(payload.split(" ")[0] ?? "");
      if (name !== undefined) {
        heard.push(name);
      }
    });
    await listener.connect();
    /** Who was told by the looks of so many half minutes, each once: a word of the test's own is heard after all of theirs. */
    const told = async (looks: number) => {
      for (let look = 0; look < looks; look += 1) {
        later(MINUTE / 2);
        await db().update(agentRunners).set({ heardAt: now });
        await pass();
      }
      const last = new Promise<void>((resolve) => {
        listener.on("notification", ({ payload }) => payload === "last" && resolve());
      });
      await db().execute(sql`select pg_notify(${EVENTS_CHANNEL}, 'last')`);
      await last;
      return heard.splice(0);
    };
    try {
      await listener.query(`listen ${EVENTS_CHANNEL}`);
      await stands(miraId, {});
      expect(await told(1)).toEqual(["bob"]);
      expect(await told(18)).toEqual([]);
      // Not known for a while, which is no other matter to a page.
      await stands(miraId, { reason: "was_cut" });
      expect(await told(1)).toEqual([]);
    } finally {
      await listener.end();
    }
  });

  it("is told to an agent account it reports to on its record, in words of the console's alone", async () => {
    await silent(kiteId);
    await pass();
    expect(await whoSees()).toEqual({ mira: ["account unheard kite"] });
    // Since its last word, and not since the console found it silent.
    const since = new Date(now.getTime() - 15 * MINUTE).toISOString();
    expect((await noticesOf(mira))[0]?.since).toBe(since);
    expect(await lastSignalTo(miraId)).toEqual({
      text: `@kite is not heard from. See whether its machine is on and its runner runs there. Since ${since.slice(0, 16)}Z. See how it stands: console agent kite`,
      waits: false,
    });
    await stands(kiteId, {});
    await lasting();
    // That it runs again asks nothing: it is read with what wakes the account next.
    expect(await lastSignalTo(miraId)).toEqual({ text: "@kite runs again.", waits: true });
  });

  it("is told to the next above it who is in, and to the administrators where nobody is", async () => {
    await silent(miraId);
    await without(["bob"], async () => {
      await pass();
      expect(await whoSees()).toEqual({ dana: ["account unheard mira"] });
    });
    await without(["bob", "dana"], async () => {
      await pass();
      expect(await whoSees()).toEqual({
        alice: ["account unheard mira"],
        wren: ["account unheard mira"],
      });
    });
    await pass();
    expect(await whoSees()).toEqual({ bob: ["account unheard mira"] });
    await news();
  });

  it("is told to no account of itself, one that administers among them", async () => {
    await silent(wrenId);
    await pass();
    expect(await whoSees()).toEqual({ alice: ["account unheard wren"] });
    expect(await news()).toEqual({ alice: ["agent account stands unheard"] });
  });

  it("goes over to whoever it reports to by then, and is over for whoever it did", async () => {
    await silent(miraId);
    await pass();
    expect(await news()).toEqual({ bob: ["agent account stands unheard"] });
    await manage(miraId, await idOf(dana));
    await pass();
    expect(await whoSees()).toEqual({ dana: ["account unheard mira"] });
    expect(await news()).toEqual({ dana: ["agent account stands unheard"] });
    await manage(miraId, await idOf(bob));
  });

  it("is over with no word for whoever it is not any more, though it was not to be told at the change", async () => {
    const bobId = await idOf(bob);
    const signedOut = () => stands(miraId, { state: "failed", reason: "sign_in", stateAt: now });
    await signedOut();
    await pass();
    expect(await handed()).toEqual(["sign_in ended mira: bob"]);
    // Not heard from: how its sign-in stands is not known.
    await silent(miraId, now);
    await pass();
    await manage(miraId, await idOf(alice));
    await pass();
    await stands(miraId, {});
    await lasting();
    expect(await handed()).toEqual([]);
    await manage(miraId, bobId);
    // Who stands above its manager answers for it still, and hears that it is mended.
    later(2 * 60 * MINUTE);
    await stands(miraId, {});
    await without(["bob"], async () => {
      await signedOut();
      await pass();
      expect(await handed()).toEqual(["sign_in ended mira: dana"]);
    });
    await stands(miraId, {});
    await lasting();
    expect(await handed()).toEqual(["sign_in over mira: dana"]);
  });

  it("is over with no word for an administrator who is none any more", async () => {
    const role = (value: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${wrenId}`, { role: value });
    const failed = (at: Date) =>
      noteDirectoryFailed(h.database, { workspaceId, host: "gh", failure: "unreachable", now: at });
    await failed(new Date(now.getTime() - 3 * 60 * MINUTE));
    await failed(now);
    await pass();
    expect(await handed()).toEqual(["directory failing -: alice wren"]);
    // Read again, and said to be only once that lasted.
    await noteDirectoryRead(h.database, { workspaceId, host: "gh", members: 9, now });
    await pass();
    await role("member");
    await lasting();
    expect(await handed()).toEqual(["directory over -: alice"]);
    await role("admin");
  });

  it("is told of an account that administers to the others who do, and not to itself, where nobody above it is in", async () => {
    await manage(wrenId, await idOf(bob));
    await silent(wrenId);
    await without(["bob", "dana"], async () => {
      await pass();
      expect(await whoSees()).toEqual({ alice: ["account unheard wren"] });
      expect(await handed()).toEqual(["account unheard wren: alice"]);
    });
    await manage(wrenId, await idOf(alice));
  });

  it("is told once of a sign-in that ended, however often its account falls silent and comes back", async () => {
    for (let hour = 0; hour < 4; hour += 1) {
      await stands(miraId, { state: "failed", reason: "sign_in", stateAt: now });
      await pass();
      later(70 * MINUTE);
      await silent(miraId, now);
      await pass();
      later(5 * MINUTE);
    }
    expect(await handed()).toEqual(["sign_in ended mira: bob"]);
  });

  it("goes past an account that does not run to the next above it who does, and to that one as well", async () => {
    const signedOut = () => stands(kiteId, { state: "failed", reason: "sign_in", stateAt: now });
    // Stopped on purpose: it reads nothing until somebody starts it.
    await stands(miraId, { state: "stopped", reason: "stop", stopSignal: 1 });
    await signedOut();
    await pass();
    expect(await whoSees()).toEqual({
      bob: ["sign_in ended kite"],
      mira: ["sign_in ended kite"],
    });
    expect(await handed()).toEqual(["sign_in ended kite: bob mira"]);
    // It runs again: what is told from here on is its own to see to.
    await stands(miraId, {});
    await lasting();
    expect(await whoSees()).toEqual({ mira: ["sign_in ended kite"] });
    expect(await handed()).toEqual([]);
  });

  it("tells whoever is above both of two accounts of one machine that is off, and once that each runs again", async () => {
    const off = async () => {
      await silent(miraId, now);
      await silent(kiteId, new Date(now.getTime() - 1000));
    };
    await off();
    later(11 * MINUTE);
    await pass();
    expect(await whoSees()).toEqual({
      bob: ["account unheard mira", "account unheard kite"],
      mira: ["account unheard kite"],
    });
    expect((await handed()).sort()).toEqual([
      "account unheard kite: bob mira",
      "account unheard mira: bob",
    ]);
    // A minute an hour of being on changes nothing of who is told.
    for (let hour = 0; hour < 3; hour += 1) {
      later(60 * MINUTE);
      await stands(miraId, {});
      await stands(kiteId, {});
      await pass();
      later(MINUTE);
      await off();
      await pass();
    }
    expect(await handed()).toEqual([]);
    await stands(miraId, {});
    await stands(kiteId, {});
    await lasting();
    expect((await handed()).sort()).toEqual([
      "account over kite: bob mira",
      "account over mira: bob",
    ]);
  });

  it("goes past every account that does not run, to the administrators where nobody above them does", async () => {
    await without(["bob", "dana"], async () => {
      for (const id of [miraId, kiteId]) {
        await stands(id, { state: "refused", reason: "model_refused", stateAt: now });
      }
      await pass();
      expect((await handed()).sort()).toEqual([
        "account model_refused kite: alice mira wren",
        "account model_refused mira: alice wren",
      ]);
    });
  });

  it("is over with no word where the account was stopped on purpose or let go", async () => {
    await silent(miraId);
    await pass();
    await news();
    await stands(miraId, { state: "stopped", reason: "stop", stopSignal: 1 });
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await news()).toEqual({});
    expect(saidOf((await toldAs(bob))[0] as RestNotification)).toBe(
      "agent account stands unheard read",
    );
  });

  it("is told again within the hour of nothing, and stands meanwhile", async () => {
    await silent(miraId);
    await pass();
    await stands(miraId, {});
    await lasting();
    expect(await news()).toEqual({
      bob: ["agent account stands unheard read", "agent account over over"],
    });
    later(20 * MINUTE);
    await silent(miraId);
    await pass();
    expect(await shown(bob)).toEqual(["account unheard mira"]);
    expect(await news()).toEqual({});
    later(35 * MINUTE);
    await pass();
    expect(await news()).toEqual({ bob: ["agent account stands unheard"] });
  });

  it("is told once for a night in which its machine wakes for a minute each hour, and once in the morning", async () => {
    await silent(miraId, now);
    for (let minute = 0; minute < 8 * 60; minute += 1) {
      later(MINUTE);
      if (minute % 62 === 61) {
        await stands(miraId, {});
        await pass();
        expect(await whoSees()).toEqual({});
        await silent(miraId, now);
      } else if (minute % 10 === 0) {
        await pass();
      }
    }
    expect(await whoSees()).toEqual({ bob: ["account unheard mira"] });
    expect(await news()).toEqual({ bob: ["agent account stands unheard"] });
    await stands(miraId, {});
    await lasting();
    expect(await news()).toEqual({ bob: ["agent account over over"] });
  });

  it("is told of no silence of a moment for one that was silent an hour ago", async () => {
    for (let hour = 0; hour < 3; hour += 1) {
      await stands(miraId, { state: "failed", reason: "sign_in", stateAt: now });
      await pass();
      later(70 * MINUTE);
      await silent(miraId, now);
      await pass();
      later(5 * MINUTE);
    }
    // Once of its sign-in, however often it falls silent and comes back, and of nothing else.
    expect(await news()).toEqual({ bob: ["agent sign_in stands ended"] });
  });

  it("is told of one at the console that fails to start each minute, once ten minutes went by", async () => {
    await atConsole(miraId);
    for (let minute = 0; minute < 10; minute += 1) {
      await failsToStart(miraId);
      expect(await whoSees()).toEqual({});
      later(MINUTE);
    }
    expect(await news()).toEqual({});
    await failsToStart(miraId);
    expect(await whoSees()).toEqual({ bob: ["account waits mira"] });
    expect((await noticesOf(bob))[0]?.since).toBe(
      new Date(now.getTime() - 10 * MINUTE).toISOString(),
    );
    for (let minute = 0; minute < 90; minute += 9) {
      later(9 * MINUTE);
      await failsToStart(miraId);
    }
    expect(await news()).toEqual({ bob: ["agent account stands waits"] });
    await stands(miraId, {});
    await onMachine(miraId);
    await lasting();
    expect(await news()).toEqual({ bob: ["agent account over over"] });
  });

  it("is told of one whose starts fail in turn for two reasons, once ten minutes went by", async () => {
    for (let minute = 0; minute <= 55; minute += 5) {
      await stands(miraId, {
        state: "failed",
        reason: minute % 10 === 0 ? "crashed" : "start",
        stateAt: now,
      });
      await pass();
      expect(await shown(bob), String(minute)).toHaveLength(minute < 10 ? 0 : 1);
      later(5 * MINUTE);
    }
    expect(await news()).toEqual({ bob: ["agent account stands crashed"] });
    expect(await shown(bob)).toEqual(["account start mira"]);
  });

  it("is one word to the administrators where nothing runs accounts at the console, and none of each", async () => {
    // One that works there, one that rests, and one that listens at a messenger that refuses it.
    for (const id of [miraId, kiteId]) {
      await atConsole(id);
      await stands(id, {});
    }
    await db()
      .insert(agentHosted)
      .values({ personId: kiteId, updatedAt: now, restingAt: now })
      .onConflictDoUpdate({
        target: agentHosted.personId,
        set: { waits: null, updatedAt: now, restingAt: now },
      });
    await db()
      .insert(agentProductSignIns)
      .values({
        personId: miraId,
        driver: "codex-cloud",
        version: 1,
        sealed: "sealed",
        form: "page",
        linkedById: await idOf(bob),
        linkedAt: new Date(now.getTime() - 20 * DAY),
        endsAt: new Date(now.getTime() + 2 * DAY),
      });
    await pass();
    expect(await handed()).toEqual(["sign_in ending mira: bob"]);
    await consoleRuns(0);
    await silent(miraId, now);
    await pass();
    later(9 * MINUTE);
    await pass();
    expect(await handed()).toEqual([]);
    later(2 * MINUTE);
    await pass();
    await pass();
    // Nobody can link a sign-in there, nor start an account, until it is back.
    expect(await whoSees()).toEqual({ alice: ["hosting away -"], wren: ["hosting away -"] });
    expect(await handed()).toEqual(["hosting away -: alice wren"]);
    expect((await lastSignalTo(wrenId))?.text).toMatch(/See how it stands: console agents$/);
    // What asks something of an account there goes to whoever is above it as well.
    await db().delete(agentHosted).where(eq(agentHosted.personId, kiteId));
    await settle(kiteId, {});
    await stands(kiteId, { state: "refused", reason: "model_refused", stateAt: now });
    await pass();
    expect(await handed()).toEqual(["account model_refused kite: bob mira"]);
    await stands(kiteId, {});
    await consoleRuns();
    await stands(miraId, {});
    await pass();
    expect(await whoSees()).toEqual({ bob: ["sign_in ending mira"] });
    await lasting();
    expect((await handed()).sort()).toEqual([
      "account over kite: bob mira",
      "hosting over -: alice wren",
    ]);
    // Nothing is to run there: that nothing would is nobody's trouble.
    await db().delete(agentProductSignIns).where(eq(agentProductSignIns.personId, miraId));
    await onMachine(miraId);
    await stands(miraId, {});
    await consoleRuns(0);
    await lasting();
    expect(await handed()).toEqual(["sign_in over mira: bob"]);
    expect(await whoSees()).toEqual({});
  });

  it("is closed by whoever it is for, for this time alone", async () => {
    await stands(miraId, { state: "refused", reason: "model_refused" });
    await pass();
    await close(bob);
    expect(await whoSees()).toEqual({});
    expect(await news()).toEqual({ bob: ["agent account stands model_refused read"] });
    later(DAY);
    await pass();
    expect(await news()).toEqual({});
    // Another reason is another time: it is there again, and they are told.
    await stands(miraId, { state: "failed", reason: "cut_again" });
    await pass();
    expect(await whoSees()).toEqual({ bob: ["account cut_again mira"] });
    expect(await news()).toEqual({ bob: ["agent account stands cut_again"] });
  });

  it("is closed for nobody by anybody else, nor as something it is not any more", async () => {
    await stands(miraId, { state: "refused", reason: "model_refused" });
    await pass();
    const [one] = await noticesOf(bob);
    const closing = (as: string, over = {}) =>
      send(as, "POST", `${REST_ROUTES.notices}/close`, {
        key: one?.key,
        item: one?.item,
        occasion: one?.occasion,
        ...over,
      });
    // An administrator, its manager's manager and the account itself: it is not theirs.
    for (const as of [alice, dana, mira]) {
      expect((await closing(as)).status).toBe(204);
    }
    expect((await closing(bob, { occasion: "another" })).status).toBe(204);
    expect((await closing(bob, { key: "constructor" })).status).toBe(204);
    expect((await closing(bob, { item: "x".repeat(300) })).status).toBe(400);
    expect(await shown(bob)).toEqual(["account model_refused mira"]);
    // From another page, and by nobody.
    expect(
      (
        await h.request(`${REST_ROUTES.notices}/close`, {
          method: "POST",
          headers: { cookie: bob, origin: "https://elsewhere.test" },
          body: "{}",
        })
      ).status,
    ).toBe(403);
    expect((await get({}, REST_ROUTES.notices)).status).toBe(401);
  });

  it("is told to nobody who turned the kind off, and stands for them all the same", async () => {
    const settings = `${REST_ROUTES.notifications}/settings`;
    await send(bob, "PUT", settings, { kinds: { agent: false } });
    await silent(miraId);
    await pass();
    expect(await news()).toEqual({});
    expect(await shown(bob)).toEqual(["account unheard mira"]);
    await send(bob, "PUT", settings, { reset: true });
  });

  it("is in no feed, and leaves nothing of an account that was erased", async () => {
    const id = await makeAgent(alice, {
      login: "gus",
      handle: "gone-soon",
      name: "Gone",
      managerId: await idOf(bob),
    });
    await silent(id);
    await pass();
    expect(await shown(bob)).toEqual(["account unheard gone-soon"]);
    const feed = await readAs(
      restEventsSchema,
      alice,
      `${REST_ROUTES.events}?latest=true&limit=100`,
    );
    expect(feed.items.some((event) => event.kind === "workspace.notified")).toBe(false);
    await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { status: "deactivated" });
    await pass();
    expect(await whoSees()).toEqual({});
    const erased = await send(alice, "POST", `${REST_ROUTES.people}/${id}/erase`, { now: true });
    expect(erased.status, await erased.clone().text()).toBeLessThan(300);
    await pass();
    expect((await toldAs(bob)).some((one) => one.event.data.handle === "gone-soon")).toBe(false);
    // A look that read them before they were erased tells nobody of them, who heard nothing yet either.
    const told = await tellOwnNotices(h.database, {
      workspaceId,
      keys: ["account"],
      notices: [
        {
          key: "account",
          item: id,
          state: "stands",
          occasion: "unheard",
          closes: true,
          whom: "answering",
          standing: { what: "unheard", tone: "warning" },
          to: [await idOf(dana)],
          account: { id, login: "gus", handle: "gone-soon" },
        },
      ],
      now,
      failed: (_, error) => {
        throw error;
      },
    });
    expect(told).toBe(0);
    expect(await whoSees()).toEqual({});
  });

  it("is over with no word where the account was erased between the look and its telling", async () => {
    const id = await makeAgent(alice, { login: "eli", handle: "gone-now", name: "Gone" });
    await silent(id);
    await pass();
    expect(await handed()).toEqual(["account unheard gone-now: alice"]);
    await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { status: "deactivated" });
    const erased = await send(alice, "POST", `${REST_ROUTES.people}/${id}/erase`, { now: true });
    expect(erased.status, await erased.clone().text()).toBeLessThan(300);
    // The administrator who was told has their mark still, and the look saw it well before that.
    const written = await tellOwnNotices(h.database, {
      workspaceId,
      keys: ["account"],
      notices: [
        {
          key: "account",
          item: id,
          state: "well",
          occasion: "over",
          closes: true,
          whom: "answering",
          about: id,
          standing: { what: "over", tone: "warning" },
          to: [],
          account: { id, login: "eli", handle: "gone-now" },
        },
      ],
      now,
      failed: (_, error) => {
        throw error;
      },
    });
    expect(written).toBe(0);
    expect(await handed()).toEqual([]);
    const marks = await db()
      .select({ clearedAt: pluginNotices.clearedAt, toldEventId: pluginNotices.toldEventId })
      .from(pluginNotices)
      .where(eq(pluginNotices.item, id));
    expect(marks).toEqual([{ clearedAt: now, toldEventId: null }]);
  });

  it("is something to know once it is over, in the event and to whoever carries it", async () => {
    await stands(miraId, { state: "refused", reason: "model_refused" });
    await pass();
    await stands(miraId, {});
    await lasting();
    const written = await db()
      .select({ data: events.data })
      .from(events)
      .where(eq(events.kind, "workspace.notified"))
      .orderBy(desc(events.id))
      .limit(2);
    expect(
      written.map(({ data }) => {
        const { state, tone } = (data as { standing: { state: string; tone: string } }).standing;
        const event = { kind: "workspace.notified", data } as Parameters<typeof noticeToCarry>[0];
        return [state, tone, noticeToCarry(event, null)?.tone];
      }),
    ).toEqual([
      ["over", "info", "info"],
      ["stands", "warning", "warning"],
    ]);
  });
});

describe("an account that moves (ADR-0412)", () => {
  const MACHINE = { name: "mini", os: "macOS 15.1", user: "mira" };
  const moves = async (to: "cloud" | "machine", driver: string): Promise<void> => {
    const asked = await send(alice, "PUT", agentPath("mira", "move"), { to });
    expect(asked.status, await asked.clone().text()).toBe(200);
    const settings = { runs: to === "cloud" ? "hosted" : "machine", driver };
    const made = await send(alice, "PATCH", agentPath("mira", "settings"), { settings });
    expect(made.status, await made.clone().text()).toBe(200);
  };
  /** So many minutes, in each of which the worker looks for who went silent and for what broke, after `then`. */
  const minutes = async (many: number, then?: () => Promise<unknown>): Promise<void> => {
    for (let minute = 0; minute < many; minute += 1) {
      await then?.();
      await watch();
      await pass();
      later(MINUTE);
      await db()
        .update(agentRunners)
        .set({ heardAt: now })
        .where(ne(agentRunners.personId, miraId));
    }
  };
  const waits = (why: "machine" | "platform") =>
    sayHosted(h.database, { personId: miraId, instance: RUNNER, waits: why, rests: false, now });

  beforeEach(async () => {
    await consoleRuns();
    await settle(miraId, { runs: "machine", driver: "codex" });
    await stands(miraId, { machine: MACHINE });
  });

  it("is missed by nobody between its two runners, and told of where the console cannot run it", async () => {
    await moves("cloud", "codex-cloud");
    // Its machine is at its last turn yet, for longer than a silence takes to be told; then it
    // lets go, and what runs accounts at the console comes to it some minutes later.
    await minutes(12, async () => {
      await stands(miraId, { machine: MACHINE });
      await waits("machine");
    });
    const left = { personId: miraId, machine: MACHINE, state: { delivered: 0 }, kept: {}, now };
    expect(await takeRunnerLeft(h.database, left)).toBe(true);
    await minutes(8);
    await beginsAtConsole(miraId);
    await minutes(3);
    await stands(miraId, {});
    await minutes(12, () => stands(miraId, {}));
    expect(await whoSees()).toEqual({});
    // The move is over: what keeps it from running is as any other's.
    await waits("platform");
    await minutes(9);
    expect(await whoSees()).toEqual({});
    await minutes(2);
    expect(await whoSees()).toEqual({ bob: ["account waits mira"] });
    expect(await handed()).toEqual(["account waits mira: bob"]);
    await onMachine(miraId);
  });

  it("is missed by nobody as it goes from the console to a machine whose runner begins", async () => {
    for (const rests of [false, true]) {
      await settle(miraId, { runs: "hosted", driver: "codex-cloud" });
      await stands(miraId, { heardAt: new Date(now.getTime() - (rests ? 3 * DAY : 0)) });
      await sayHosted(h.database, {
        personId: miraId,
        instance: RUNNER,
        waits: undefined,
        rests,
        now,
      });
      await minutes(1);
      await moves("machine", "codex");
      await forgetUnhosted(h.database, []);
      await minutes(9);
      await minutes(12, () => stands(miraId, { machine: MACHINE }));
      expect(await whoSees(), String(rests)).toEqual({});
    }
    expect(await handed()).toEqual([]);
  });

  it("is told of where nothing runs it once it moved to a machine", async () => {
    await settle(miraId, { runs: "hosted", driver: "codex-cloud" });
    await stands(miraId, {});
    await moves("machine", "codex");
    await forgetUnhosted(h.database, []);
    // Six minutes until it is found silent, and ten that it stays so.
    await minutes(15);
    expect(await whoSees()).toEqual({});
    await minutes(2);
    expect(await whoSees()).toEqual({ bob: ["account unheard mira"] });
    expect(await handed()).toEqual(["account unheard mira: bob"]);
  });

  it("is told of where it was asked to move and fell silent before it was ready, which nobody meant", async () => {
    const asked = await send(alice, "PUT", agentPath("mira", "move"), {
      to: "cloud",
      driver: "codex-cloud",
    });
    expect(asked.status, await asked.clone().text()).toBe(200);
    await silent(miraId);
    await pass();
    expect(await handed()).toEqual(["account unheard mira: bob"]);
    expect((await send(alice, "DELETE", agentPath("mira", "move"))).status).toBe(200);
  });
});

describe("the sign-ins of an account", () => {
  it("tells of the one on its machine 3 and 1 days ahead, once each, and of its end", async () => {
    const signIn = { endsAt: new Date(now.getTime() + 2.5 * DAY).toISOString(), by: "product" };
    const heard = () => stands(miraId, { signIn });
    await heard();
    await pass();
    expect(await news()).toEqual({ bob: ["agent sign_in stands ending"] });
    later(DAY);
    await heard();
    await pass();
    expect(await news()).toEqual({});
    later(DAY);
    await heard();
    await pass();
    expect(await news()).toEqual({ bob: ["agent sign_in stands ending"] });
    later(DAY);
    await stands(miraId, { signIn, state: "failed", reason: "sign_in" });
    await pass();
    // Once, by the one notice that says it: not that it failed as well.
    expect(await news()).toEqual({ bob: ["agent sign_in stands ended"] });
    expect(await whoSees()).toEqual({ bob: ["sign_in ended mira"] });
  });

  it("tells whoever made one for an environment that it ends, and nobody of what they mended themselves", async () => {
    const path = agentPath("mira", "environments");
    const make = (as: string, days: number) =>
      sendAs(restAgentEnvironmentMadeSchema, as, "POST", path, { name: "Reviews", days }, 201);
    // One for a week is not said to end as it is made.
    await make(bob, 7);
    await pass();
    expect(await whoSees()).toEqual({});
    later(4 * DAY + MINUTE);
    await pass();
    expect(await whoSees()).toEqual({ bob: ["environment ending mira"] });
    expect(await news()).toEqual({ bob: ["agent environment stands ending"] });
    const [told] = await toldAs(bob);
    // What a supervisor called it stands on their page, and in no event.
    expect((await noticesOf(bob))[0]?.name).toBe("Reviews");
    expect(told?.event.data.standing?.name).toBeUndefined();
    later(3 * DAY);
    await stands(miraId, {});
    await stands(kiteId, {});
    await stands(wrenId, {});
    await pass();
    expect(await news()).toEqual({ bob: ["agent environment stands ended"] });
    // Made anew by somebody else who supervises the account: whoever was told hears that it is.
    await make(alice, 6);
    await lasting();
    expect(await news()).toEqual({ bob: ["agent environment over over"] });
    later(6 * DAY + MINUTE);
    await pass();
    await news();
    await make(alice, 90);
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await news()).toEqual({});
  });

  it("tells no more of one for an environment that another was made in place of, once that one is ended", async () => {
    const path = agentPath("mira", "environments");
    const make = (name: string, days: number) =>
      sendAs(restAgentEnvironmentMadeSchema, bob, "POST", path, { name, days }, 201);
    const named = async () => (await noticesOf(bob)).map((one) => `${one.key} ${one.name}`).sort();
    await make("Weekly", 1);
    await make("Nightly", 1);
    later(DAY + MINUTE);
    await stands(miraId, {});
    await pass();
    expect(await named()).toEqual(["environment Nightly", "environment Weekly"]);
    await make("Weekly", 90);
    const { environment } = await make("Weekly", 90);
    await pass();
    expect(await named()).toEqual(["environment Nightly"]);
    const ended = await send(bob, "DELETE", `${path}/${environment.id}`);
    expect(ended.status).toBeLessThan(300);
    await pass();
    expect(await named()).toEqual(["environment Nightly"]);
    // And none that is good still, of the same name too.
    const { items } = await readAs(restAgentEnvironmentsSchema, bob, path);
    const good = items.filter((one) => one.name === "Weekly");
    expect(good).toHaveLength(1);
    // The one that ended is not said again either, once nothing of its name is there any more.
    const last = await send(bob, "DELETE", `${path}/${good[0]?.id}`);
    expect(last.status).toBeLessThan(300);
    await pass();
    expect(await named()).toEqual(["environment Nightly"]);
    await make("Nightly", 90);
    await pass();
    expect(await named()).toEqual([]);
  });

  it("tells the account and its manager that a messenger refuses its token, and the account when it is woken next", async () => {
    const since = new Date(now.getTime() - 20 * MINUTE).toISOString();
    await stands(miraId, {
      sources: [
        { name: "slack", state: "waiting", since, reason: "token_refused", why: "<b>no</b>" },
        { name: "consoles", state: "waiting", since, reason: "signed_out" },
      ],
    });
    await pass();
    expect(await whoSees()).toEqual({
      bob: ["console_sign_in signed_out mira", "wake_source token_refused mira"],
      mira: ["wake_source token_refused mira"],
    });
    expect(await signalsTo(miraId)).toContainEqual({
      text: expect.stringContaining("@mira does not listen at Slack, which refuses its token."),
      waits: true,
    });
    const told = await toldAs(bob);
    expect(JSON.stringify(told)).not.toContain("<b>");
    await handed();
    // Whoever was told hears that it listens again, the account itself as well.
    await stands(miraId, { sources: [{ name: "slack", state: "connected", since }] });
    await lasting();
    expect(await handed()).toEqual(["wake_source over mira: bob mira"]);
  });

  it("keeps a messenger that was closed closed where its runner begins anew, and tells of another reason", async () => {
    const slack = (ago: number, reason: string) =>
      stands(miraId, {
        sources: [
          {
            name: "slack",
            state: "waiting",
            since: new Date(now.getTime() - ago * MINUTE).toISOString(),
            reason,
          },
        ],
      });
    await slack(20, "no_token");
    await pass();
    await close(bob);
    await close(mira);
    await news();
    for (const ago of [1, 11, 200]) {
      later(DAY);
      await slack(ago, "no_token");
      await pass();
      expect(await whoSees()).toEqual({});
    }
    expect(await news()).toEqual({});
    await slack(20, "token_refused");
    await pass();
    expect(await shown(bob)).toEqual(["wake_source token_refused mira"]);
    expect(Object.keys(await news())).toEqual(["bob", "mira"]);
  });

  it("tells of a console that refuses it while another comes and goes, whose every turn is said anew", async () => {
    const says = async (why: string) => {
      await stands(miraId, {
        sources: [
          {
            name: "consoles",
            state: "waiting",
            since: now.toISOString(),
            reason: "signed_out",
            why,
          },
        ],
      });
      await pass();
    };
    for (let minute = 0; minute < 10; minute += 1) {
      await says(minute % 2 === 0 ? "one: refused; two: away" : "one: refused; two");
      expect(await whoSees()).toEqual({});
      later(MINUTE);
    }
    await says("one: refused; two: away");
    expect(await whoSees()).toEqual({ bob: ["console_sign_in signed_out mira"] });
  });

  it("tells of each console that refuses it, whatever another does", async () => {
    const says = async (...refusing: string[]) => {
      await stands(miraId, {
        sources: [
          {
            name: "consoles",
            state: refusing.length === 0 ? "connected" : "waiting",
            since: now.toISOString(),
            ...(refusing.length === 0 ? {} : { reason: "signed_out" }),
            places: ["one.example", "two.example"].map((name) =>
              refusing.includes(name)
                ? { name, state: "waiting" as const, reason: "signed_out" }
                : { name, state: "connected" as const },
            ),
          },
        ],
      });
      await pass();
    };
    const named = async () => (await noticesOf(bob)).map((one) => `${one.key} ${one.name}`);
    await says("one.example");
    later(10 * MINUTE);
    await says("one.example");
    expect(await named()).toEqual(["console_sign_in one.example"]);
    expect(await handed()).toEqual(["console_sign_in signed_out mira: bob"]);
    await says("one.example", "two.example");
    later(10 * MINUTE);
    await says("one.example", "two.example");
    expect((await named()).sort()).toEqual([
      "console_sign_in one.example",
      "console_sign_in two.example",
    ]);
    expect(await handed()).toEqual(["console_sign_in signed_out mira: bob"]);
    // No event says which: an address stays there for good, and is a link at a messenger.
    const [last] = await toldAs(bob);
    expect(last?.event.data.standing?.name).toBeUndefined();
    expect(JSON.stringify(last)).not.toContain("two.example");
    await says("two.example");
    later(10 * MINUTE);
    await says("two.example");
    expect(await named()).toEqual(["console_sign_in two.example"]);
    expect(await handed()).toEqual(["console_sign_in over mira: bob"]);
    await stands(miraId, {});
    await pass();
  });
});

describe("a token of a member's own", () => {
  const made = async (
    as: string,
    name: string,
    forDays: number,
    { ago = 60, used = true }: { readonly ago?: number; readonly used?: boolean } = {},
  ): Promise<string> => {
    const [row] = await db()
      .insert(tokens)
      .values({
        personId: await idOf(as),
        name,
        tokenHash: crypto.randomUUID(),
        createdAt: new Date(now.getTime() - ago * DAY),
        expiresAt: new Date(now.getTime() + forDays * DAY),
        lastUsedAt: used ? now : null,
      })
      .returning({ id: tokens.id });
    return row?.id ?? "";
  };
  /** Made by whoever holds it, on their own page. */
  const makes = async (as: string, name: string): Promise<string> =>
    (await sendAs(restTokenCreatedSchema, as, "POST", REST_ROUTES.tokens, { name }, 201)).token.id;
  const takesAway = async (as: string, id: string): Promise<void> => {
    expect((await send(as, "DELETE", `${REST_ROUTES.tokens}/${id}`)).status).toBe(204);
  };
  const isUsed = (id: string) =>
    db().update(tokens).set({ lastUsedAt: now }).where(eq(tokens.id, id));
  /** What the front pages show of tokens, each by its name. */
  const named = async (as: string) =>
    (await noticesOf(as)).map((one) => `${one.key} ${one.what} ${one.name}`);

  it("is said to end days before it does, and that it did, to whoever holds it and nobody else", async () => {
    const id = await made(dana, "The laptop", 8);
    await made(dana, "Never used", 7, { used: false });
    await pass();
    expect(await handed()).toEqual([]);
    later(DAY);
    // Used long ago, and by nothing since: nobody misses it.
    const old = await made(dana, "Tried once", 7);
    await db()
      .update(tokens)
      .set({ lastUsedAt: new Date(now.getTime() - 31 * DAY) })
      .where(eq(tokens.id, old));
    await isUsed(id);
    await pass();
    expect(await whoSees()).toEqual({ dana: ["token ending -"] });
    expect(await named(dana)).toEqual(["token ending The laptop"]);
    expect(await handed()).toEqual(["token ending -: dana"]);
    later(4 * DAY);
    await pass();
    later(2 * DAY);
    await pass();
    later(DAY);
    await pass();
    expect(await handed()).toEqual([
      "token ending -: dana",
      "token ending -: dana",
      "token ended -: dana",
    ]);
    // What they call it stands on their page, and an event stays for good.
    expect(await named(dana)).toEqual(["token ended The laptop"]);
    const written = await db()
      .select({ data: events.data })
      .from(events)
      .where(eq(events.kind, "workspace.notified"));
    expect(written.length).toBeGreaterThan(0);
    expect(JSON.stringify(written)).not.toContain("laptop");
    // It stands under their bell, and under nobody else's.
    expect((await toldAs(dana)).map(saidOf)[0]).toBe("agent token stands ended");
    for (const as of [alice, bob, mira]) {
      expect((await toldAs(as)).map(saidOf).join()).not.toContain(" token ");
    }
    // For three days, a weekend among them: what nobody made another of by then is missed by nobody.
    later(3 * DAY - MINUTE);
    await pass();
    expect(await whoSees()).toEqual({ dana: ["token ended -"] });
    later(MINUTE);
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await handed()).toEqual([]);
    expect(await deleteExpiredTokens(h.database, now)).toBe(3);
  });

  it("is over with no word once it is taken away or another was made in its place", async () => {
    // One for a week is not said to end as it is made.
    const week = await made(bob, "The week", 7, { ago: 0 });
    await pass();
    expect(await handed()).toEqual([]);
    later(4 * DAY + MINUTE);
    await isUsed(week);
    await pass();
    expect(await handed()).toEqual(["token ending -: bob"]);
    await takesAway(bob, week);
    expect(await whoSees()).toEqual({});
    // An agent account's own, though it does not run: it is nobody's else to make another.
    await made(mira, "The desk", 3);
    await stands(miraId, { state: "stopped", reason: "stop", stopSignal: 1 });
    later(3 * DAY);
    await pass();
    expect(await handed()).toEqual(["token ended -: mira"]);
    // No command shows a member's tokens, so none is named.
    expect((await lastSignalTo(miraId))?.text).not.toContain("See how");
    expect((await toldAs(mira)).map(saidOf)[0]).toContain("agent token stands ended");
    await makes(mira, "The desk");
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await handed()).toEqual([]);
  });

  it("is said no more of one that another was made in place of, whatever becomes of that one", async () => {
    await made(bob, "Laptop", 0.5);
    await made(bob, "Desk", 6);
    later(DAY);
    await pass();
    expect((await handed()).sort()).toEqual(["token ended -: bob", "token ending -: bob"]);
    const [laptop, desk] = [await makes(bob, "Laptop"), await makes(bob, "Desk")];
    await pass();
    expect(await whoSees()).toEqual({});
    await takesAway(bob, laptop);
    await takesAway(bob, desk);
    await pass();
    expect(await whoSees()).toEqual({});
    later(5 * DAY);
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await handed()).toEqual([]);
  });

  it("is said of each of two of one name that are used", async () => {
    const older = await made(dana, "Build", 6);
    // One of another name and one of somebody else are nothing to it.
    await made(dana, "Nightly", 6);
    await made(bob, "Build", 6);
    later(MINUTE);
    await makes(dana, "Build");
    await pass();
    expect((await handed()).sort()).toEqual(["token ending -: bob", "token ending -: dana"]);
    later(MINUTE);
    await isUsed(older);
    await pass();
    expect(await handed()).toEqual(["token ending -: dana"]);
    await db().delete(tokens);
  });
});

describe("the workspace's own", () => {
  it("tells the administrators alone what the workspace holds nearly all of, once a crossing", async () => {
    await noteBoundsNear(h.database, { workspaceId, near: ["people"], now });
    await pass();
    expect(await whoSees()).toEqual({ alice: ["bound near -"], wren: ["bound near -"] });
    expect(await news()).toEqual({
      alice: ["workspace bound stands near"],
      wren: ["workspace bound stands near read"],
    });
    await close(alice);
    await noteBoundsNear(h.database, { workspaceId, near: [], now });
    await pass();
    expect(await whoSees()).toEqual({});
    expect(await news()).toEqual({});
    later(2 * 60 * MINUTE);
    await noteBoundsNear(h.database, { workspaceId, near: ["people"], now });
    await pass();
    expect(await shown(alice)).toEqual(["bound near -"]);
    expect(await news()).toMatchObject({ alice: ["workspace bound stands near"] });
    await noteBoundsNear(h.database, { workspaceId, near: [], now });
  });

  it("tells them that who is in is not read, which nobody closes, and that it is again", async () => {
    const failed = () =>
      noteDirectoryFailed(h.database, { workspaceId, host: "gh", failure: "unreachable", now });
    await failed();
    await pass();
    expect(await whoSees()).toEqual({});
    later(3 * 60 * MINUTE);
    await failed();
    await pass();
    expect(await whoSees()).toEqual({
      alice: ["directory failing -"],
      wren: ["directory failing -"],
    });
    expect((await noticesOf(alice))[0]?.closes).toBe(false);
    await close(alice);
    expect(await shown(alice)).toEqual(["directory failing -"]);
    await news();
    await noteDirectoryRead(h.database, { workspaceId, host: "gh", members: 9, now });
    await lasting();
    expect(await whoSees()).toEqual({});
    expect(await news()).toMatchObject({ alice: ["workspace directory over over"] });
  });

  it("tells the others, and not whoever did it, that the Workspace's directory was let go of", async () => {
    const actor = { id: await idOf(alice) };
    await connectMemberDirectory(h.database, {
      workspaceId,
      token: "sealed",
      account: "alice@acme.test",
      domain: "acme.test",
      members: 9,
      actor,
      now,
    });
    await disconnectMemberDirectory(h.database, { workspaceId, actor, now });
    await pass();
    expect(await whoSees()).toEqual({ wren: ["directory unconnected -"] });
    expect(Object.keys(await news())).toEqual(["wren"]);
    // A deployment that asks for it still has it stand; one that does not leaves it.
    later(2 * DAY);
    await noteDirectoryUnconnected(h.database, { workspaceId, domain: "acme.test", now });
    expect(await shown(wren)).toEqual(["directory unconnected -"]);
    later(2 * DAY);
    expect(await shown(wren)).toEqual([]);
  });

  it("tells them who came in, together where more do at once, and nobody of themselves", async () => {
    const [first, second, third, fourth] = NEW_ONES as [string, string, string, string];
    await h.signIn(first);
    await pass();
    await pass();
    expect(await news()).toEqual({
      alice: ["joined joined news joined"],
      wren: ["joined joined news joined read"],
    });
    expect((await toldAs(alice))[0]?.event).toMatchObject({
      actor: { login: first },
      data: { standing: { count: 1 } },
    });
    expect(await lastSignalTo(wrenId)).toEqual({ text: `@${first} came in.`, waits: true });
    // Those who come within minutes are told of at once, and once.
    await h.signIn(second);
    await pass();
    later(2 * MINUTE);
    await h.signIn(third);
    await pass();
    await pass();
    expect(await news()).toEqual({});
    later(3 * MINUTE);
    await pass();
    expect(await news()).toMatchObject({ alice: ["joined joined news joined"] });
    expect((await toldAs(alice))[0]?.event.data.standing?.count).toBe(2);
    // It is news: it stands nowhere, and nothing says that it is over.
    expect(await whoSees()).toEqual({});
    later(6 * MINUTE);
    // One who came in and administers before the others are told is told of the others alone.
    const as = await h.signIn(fourth);
    await send(alice, "PATCH", `${REST_ROUTES.people}/${await idOf(as)}`, { role: "admin" });
    await pass();
    await pass();
    expect(await toldAs(as)).toEqual([]);
    expect(await news()).toMatchObject({ alice: ["joined joined news joined"] });
    later(2 * DAY);
    await pass();
    await pass();
    expect(
      await db()
        .select({ item: pluginNotices.item })
        .from(pluginNotices)
        .where(and(eq(pluginNotices.pluginKey, ""), eq(pluginNotices.notice, "joined"))),
    ).toEqual([]);
  });

  it("tells a member nothing of what was the administrators' once they are none", async () => {
    await noteBoundsNear(h.database, { workspaceId, near: ["plugins"], now });
    await pass();
    const role = (value: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${wrenId}`, { role: value });
    await role("member");
    expect(await shown(wren)).toEqual([]);
    expect(await toldAs(wren)).toEqual([]);
    await role("admin");
    await noteBoundsNear(h.database, { workspaceId, near: [], now });
    await pass();
  });
});

describe("the tokens a release before kept", () => {
  it("are each replaced by the newest of their name and their holder, as the database is taken up", async () => {
    await db().delete(tokens);
    const [one, other] = [await idOf(bob), await idOf(dana)];
    const row = (personId: string, name: string, ago: number) => ({
      personId,
      name,
      tokenHash: crypto.randomUUID(),
      createdAt: new Date(now.getTime() - ago * DAY),
    });
    await db()
      .insert(tokens)
      .values([
        row(one, "Laptop", 3),
        row(one, "Laptop", 2),
        row(one, "Laptop", 1),
        row(one, "Desk", 3),
        row(other, "Laptop", 3),
      ]);
    const folder = new URL("../migrations/", import.meta.url);
    const file = (await readdir(folder)).find((name) => name.endsWith("_own_notices.sql")) ?? "";
    const written = await readFile(new URL(file, folder), "utf8");
    const update = written.split("--> statement-breakpoint").find((one) => /^UPDATE /m.test(one));
    await db().execute(sql.raw(update ?? "select 1"));
    const rows = await db().select().from(tokens).orderBy(asc(tokens.createdAt), asc(tokens.name));
    const newest = new Date(now.getTime() - DAY);
    expect(rows.filter((of) => of.replacedAt !== null).map((of) => of.createdAt)).toEqual(
      [3, 2].map((ago) => new Date(now.getTime() - ago * DAY)),
    );
    expect(rows.filter((of) => of.replacedAt !== null)).toMatchObject(
      [3, 2].map(() => ({ personId: one, name: "Laptop", replacedAt: newest })),
    );
    await db().delete(tokens);
  });
});

describe("a console that was off itself", () => {
  /** Comes up as the worker does: it looks for the runners that went silent, and then at what broke. */
  const boot = async (upForMs?: number): Promise<void> => {
    await watch();
    await pass(upForMs);
  };

  it("tells nobody of the accounts it could not hear meanwhile, nor of what runs them there", async () => {
    await atConsole(kiteId);
    await stands(kiteId, {});
    await consoleRuns(MINUTE);
    await pass();
    later(15 * MINUTE);
    await boot();
    expect(await handed()).toEqual([]);
    expect(await whoSees()).toEqual({});
    // Within the minute each says its word again.
    later(20_000);
    await consoleRuns();
    for (const id of [miraId, kiteId, wrenId]) {
      await stands(id, {});
    }
    await lasting();
    expect(await handed()).toEqual([]);
    await onMachine(kiteId);
  });

  it("tells of one that stays silent, ten minutes after it was found to be", async () => {
    later(15 * MINUTE);
    await boot();
    for (const id of [kiteId, wrenId]) {
      await stands(id, {});
    }
    later(9 * MINUTE);
    await pass();
    expect(await handed()).toEqual([]);
    later(MINUTE);
    await pass();
    expect(await handed()).toEqual(["account unheard mira: bob"]);
  });

  it("tells nobody of a silence it found at a start before, but once it has run for ten minutes", async () => {
    later(15 * MINUTE);
    await boot(1_000);
    // It ended at once, and is begun again.
    later(12 * MINUTE);
    await boot(1_000);
    expect(await handed()).toEqual([]);
    // Whoever opens the console by then reads there how it stands.
    expect((await whoSees()).alice).toEqual(["account unheard wren"]);
    for (const id of [kiteId, wrenId]) {
      await stands(id, {});
    }
    await pass(MINUTE);
    later(9 * MINUTE);
    await pass(10 * MINUTE);
    expect(await handed()).toEqual(["account unheard mira: bob"]);
    // Begun again, it says neither that anew nor that it is mended: it stands, and as told.
    const told = () =>
      db()
        .select()
        .from(pluginNotices)
        .where(and(eq(pluginNotices.item, miraId), isNull(pluginNotices.clearedAt)));
    const before = await told();
    expect(before).toHaveLength(1);
    later(2 * 60 * MINUTE);
    for (const id of [kiteId, wrenId]) {
      await stands(id, {});
    }
    await boot(1_000);
    expect(await whoSees()).toEqual({ bob: ["account unheard mira"] });
    expect(await told()).toEqual(before);
    later(4 * MINUTE);
    await boot(5 * MINUTE);
    later(4 * MINUTE);
    for (const id of [kiteId, wrenId]) {
      await stands(id, {});
    }
    await boot(11 * MINUTE);
    expect(await handed()).toEqual([]);
    expect(await told()).toEqual(before);
  });

  it("misses nothing that runs accounts there where it begins a moment later each time", async () => {
    await atConsole(kiteId);
    await stands(kiteId, {});
    await pass();
    for (let begun = 0; begun < 4; begun += 1) {
      await endRole(h.database, RUNNER, now);
      later(5_000);
      await boot(1_000);
      await consoleRuns();
      later(5 * MINUTE);
      for (const id of [miraId, kiteId, wrenId]) {
        await stands(id, {});
      }
      await pass(5 * MINUTE);
    }
    expect(await handed()).toEqual([]);
    await onMachine(kiteId);
  });
});

describe("a clock that was ahead and is set right", () => {
  it("holds up nothing that is to be told, by the same process or another", async () => {
    const wakes = wakesOf(h, { now: () => now });
    const looks = async () => {
      await wakes.sweep();
      await pass();
    };
    later(9 * 60 * MINUTE);
    await looks();
    await stands(miraId, { state: "failed", reason: "crashed" });
    await stands(wrenId, { state: "refused", reason: "model_refused" });
    await looks();
    expect(await handed()).toEqual(["account model_refused wren: alice"]);
    later(-9 * 60 * MINUTE);
    await stands(miraId, { state: "failed", reason: "crashed" });
    // What was told in what is to come is told no hour ago.
    await stands(wrenId, { state: "refused", reason: "usage_limit" });
    await wakes.sweep();
    expect(await handed()).toEqual(["account usage_limit wren: alice"]);
    later(10 * MINUTE);
    await wakes.sweep();
    expect(await handed()).toEqual(["account crashed mira: bob"]);
    // And that it is mended, seen ahead of time again.
    later(9 * 60 * MINUTE);
    await stands(miraId, {});
    await looks();
    later(-9 * 60 * MINUTE);
    await stands(miraId, {});
    await wakes.sweep();
    later(10 * MINUTE);
    await stands(miraId, {});
    await wakes.sweep();
    expect(await handed()).toEqual(["account over mira: bob"]);
    await wakes.close();
  });
});

describe("the first look of a console at a workspace", () => {
  const crashed = (forMs: number) =>
    ({
      state: "failed",
      reason: "crashed",
      stateAt: new Date(now.getTime() - forMs),
    }) as const;

  it("leaves what was broken for longer than a day on the front pages, and tells nobody of it", async () => {
    await db().delete(ownNotices);
    await silent(miraId, new Date(now.getTime() - 40 * DAY));
    await stands(wrenId, crashed(DAY - MINUTE));
    await pass();
    expect(await whoSees()).toEqual({
      alice: ["account crashed wren"],
      bob: ["account unheard mira"],
    });
    expect(await handed()).toEqual(["account crashed wren: alice"]);
    // Nor at any look after it, nor once it is mended.
    later(3 * 60 * MINUTE);
    await pass();
    await stands(miraId, {});
    await lasting();
    expect(await handed()).toEqual([]);
    await stands(miraId, crashed(20 * MINUTE));
    await pass();
    expect(await handed()).toEqual(["account crashed mira: bob"]);
  });

  it("may be closed as whatever was told, and is told of for another reason", async () => {
    await db().delete(ownNotices);
    await silent(miraId, new Date(now.getTime() - 40 * DAY));
    await pass();
    await close(bob);
    expect(await whoSees()).toEqual({});
    later(2 * 60 * MINUTE);
    await stands(miraId, { state: "refused", reason: "model_refused" });
    await pass();
    expect(await handed()).toEqual(["account model_refused mira: bob"]);
  });

  it("is one alone: what is found later to be broken for days is told", async () => {
    await db()
      .update(ownNotices)
      .set({ brokenAt: new Date(now.getTime() - 9 * DAY) })
      .where(eq(ownNotices.notice, ""));
    // Its product's sign-in ended while its machine was off.
    const endsAt = new Date(now.getTime() - 5 * DAY).toISOString();
    await stands(miraId, { signIn: { endsAt, by: "product" } });
    await pass();
    expect(await handed()).toEqual(["sign_in ended mira: bob"]);
  });

  it("is over within the hour: what is found then to be broken since before it is told", async () => {
    await db().delete(ownNotices);
    await pass();
    const endsAt = new Date(now.getTime() - 5 * DAY).toISOString();
    const ended = { signIn: { endsAt, by: "product" } } as const;
    later(59 * MINUTE);
    await stands(miraId, ended);
    await pass();
    expect(await handed()).toEqual([]);
    later(MINUTE);
    await stands(miraId, ended);
    await stands(wrenId, ended);
    await pass();
    expect(await whoSees()).toEqual({ alice: ["sign_in ended wren"], bob: ["sign_in ended mira"] });
    expect(await handed()).toEqual(["sign_in ended wren: alice"]);
    // What was quiet stays so, that it is mended too.
    later(2 * DAY);
    await stands(wrenId, ended);
    await stands(miraId, {});
    await lasting();
    expect(await whoSees()).toEqual({ alice: ["sign_in ended wren"] });
    expect(await handed()).toEqual([]);
  });

  it("saw every silence from before it, though no process ran for long enough to tell of one", async () => {
    await db().delete(ownNotices);
    await silent(miraId, new Date(now.getTime() - 40 * DAY));
    await pass(1_000);
    later(2 * 60 * MINUTE);
    await silent(kiteId);
    await pass();
    expect((await whoSees()).bob?.sort()).toEqual(["account unheard kite", "account unheard mira"]);
    expect(await handed()).toEqual(["account unheard kite: bob mira"]);
  });
});

describe("what one runner says", () => {
  /** What the command of mira's says, by the route its runner says it by. */
  const says = async (over: object): Promise<number> => {
    const answer = await send(bearer(await commandOf(mira)), "PUT", agentPath("me", "runner"), {
      state: "running",
      reason: "started",
      delivered: 0,
      session: null,
      machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
      runner: "0.9.0",
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      offers: { models: [], efforts: [], steer: true, images: true, resume: true },
      running: { model: null, effort: null },
      sources: [],
      usage: [],
      reasonAt: now.toISOString(),
      signIn: null,
      ...over,
    });
    return answer.status;
  };
  const slack = (since = now.toISOString()) => ({
    name: "slack",
    state: "waiting",
    since,
    reason: "no_token",
  });
  const refuses = (name: string) => ({ name, state: "waiting", reason: "signed_out" });
  const consoles = (...places: object[]) => ({
    name: "consoles",
    state: "waiting",
    since: now.toISOString(),
    reason: "signed_out",
    places,
  });
  const BEFORE_ALL_YEARS = "0000-01-01T00:00:00Z";

  it.each<[string, number, () => object]>([
    ["a console twice", 200, () => ({ sources: [consoles(refuses("a.test"), refuses("a.test"))] })],
    ["a messenger twice", 200, () => ({ sources: [slack(), slack()] })],
    ["a moment no clock says", 400, () => ({ sources: [slack(BEFORE_ALL_YEARS)] })],
    ["an end no clock says", 400, () => ({ signIn: { endsAt: BEFORE_ALL_YEARS, by: "product" } })],
    ["a stop until when no clock says", 400, () => ({ until: BEFORE_ALL_YEARS })],
  ])("keeps nobody from being told of another account: %s", async (_, status, over) => {
    expect(await says(over())).toBe(status);
    await stands(wrenId, { state: "refused", reason: "model_refused" });
    await pass();
    expect(await handed()).toEqual(["account model_refused wren: alice"]);
  });

  it("is taken at the graver of two words for one thing", async () => {
    for (const again of [false, true]) {
      later(again ? 10 * MINUTE : 0);
      expect(
        await says({
          sources: [consoles({ name: "a.test", state: "connected" }, refuses("a.test"))],
        }),
      ).toBe(200);
      await pass();
    }
    expect(await handed()).toEqual(["console_sign_in signed_out mira: bob"]);
  });

  it("is told once of one thing, by the graver of two reasons that both keep it from working", async () => {
    const of = (reason: string) => ({ ...slack(), reason });
    for (const reasons of [
      ["no_token", "token_refused"],
      ["token_refused", "no_token"],
      ["token_refused", "token_refused"],
    ]) {
      await stands(miraId, { sources: reasons.map(of) as never });
      later(10 * MINUTE);
      await pass();
      expect(await shown(bob)).toEqual(["wake_source token_refused mira"]);
      expect(await handed()).toEqual(["wake_source token_refused mira: bob mira"]);
      await stands(miraId, {});
      await lasting();
      later(2 * 60 * MINUTE);
      await handed();
    }
  });

  it("fails alone where the database keeps it not, and so does what is told of one thing", async () => {
    const failed: string[] = [];
    const look = () =>
      lookForNotices(h.database, {
        workspaceId,
        now,
        failed: ({ key, item }) => failed.push(`${key} ${item}`),
      });
    // As a release before this one took it.
    await stands(miraId, { sources: [slack(BEFORE_ALL_YEARS) as never] });
    await stands(wrenId, { state: "refused", reason: "model_refused" });
    await look();
    await pass();
    expect(await handed()).toContain("account model_refused wren: alice");
    expect(failed).toEqual([`wake_source ${miraId}:slack`]);
    // And the same where nobody can be told of one of several.
    failed.length = 0;
    for (const id of [miraId, wrenId]) {
      await stands(id, {});
    }
    await lasting();
    await handed();
    later(2 * 60 * MINUTE);
    for (const id of [miraId, kiteId, wrenId]) {
      await stands(id, { state: "refused", reason: "model_refused" });
    }
    await db().execute(
      sql.raw(
        `alter table plugin_notices add constraint one_fails check (item <> '${miraId}') not valid`,
      ),
    );
    try {
      await look();
      await pass();
      expect((await handed()).sort()).toEqual([
        "account model_refused kite: bob mira",
        "account model_refused wren: alice",
      ]);
      expect(failed).toEqual([`account ${miraId}`]);
    } finally {
      await db().execute(sql.raw("alter table plugin_notices drop constraint one_fails"));
    }
    await pass();
    expect(await handed()).toEqual(["account model_refused mira: bob"]);
  });

  it("keeps no newcomer from being told of, where nothing of what broke can be read", async () => {
    await noteJoined(h.database, { workspaceId, personId: kiteId, at: now });
    await db().execute(sql.raw("alter table own_notices rename to own_notices_away"));
    try {
      await pass();
    } finally {
      await db().execute(sql.raw("alter table own_notices_away rename to own_notices"));
    }
    // By that same look: the next one, for which all is there again, would tell them in any case.
    expect(await news()).toMatchObject({ alice: ["joined joined news joined"] });
  });
});

describe("what is kept of a thing", () => {
  it("goes once it is well for good, or there no more", async () => {
    const kept = async () =>
      (await db().select().from(ownNotices).where(eq(ownNotices.notice, "account"))).map(
        (one) => `${one.notice} ${one.what}`,
      );
    expect(await kept()).toEqual([]);
    await silent(miraId);
    await stands(kiteId, { state: "failed", reason: "crashed", stateAt: now });
    await pass();
    expect((await kept()).sort()).toEqual(["account crashed", "account unheard"]);
    await stands(miraId, {});
    await stands(kiteId, { state: "stopped", reason: "stop", stopSignal: 1 });
    await pass();
    expect(await kept()).toEqual(["account unheard"]);
    await lasting();
    expect(await kept()).toEqual([]);
  });
});

describe("an account that was stopped, or whose work was cut", () => {
  const account = async () => {
    const [row] = await db().select().from(people).where(eq(people.id, miraId));
    return toPerson(row as NonNullable<typeof row>);
  };
  /** A supervisor's word to the account: by one of them, or by nobody who would not be told of it. */
  const signal = async (kind: "stop" | "restart", by?: string) =>
    sendSignal(h.database, {
      account: await account(),
      kind,
      by: by === undefined ? undefined : { id: await idOf(by) },
      source: "person",
      key: undefined,
      text: "",
      names: [],
      set: undefined,
      now,
    });
  /** What its runner says of it, as each half minute. */
  const beats = async (reason: "resumed" | "was_cut" | "completed") =>
    recordHeartbeat(h.database, {
      account: await account(),
      heartbeat: restRunnerHeartbeatInputSchema.parse({
        state: "running",
        reason,
        delivered: 0,
        session: null,
        machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
        runner: "0.9.0",
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        offers: { models: [], efforts: [], steer: true, images: true, resume: true },
        running: { model: null, effort: null },
        sources: [],
        usage: [],
        reasonAt: now.toISOString(),
        signIn: null,
      }),
      now,
    });
  /** What bob is told of how it stands, since he was last asked of: by the feed's event, or by a notice of the console's own. */
  let upTo = 0;
  const heard = async () => {
    await pass();
    const { items } = await readAs(
      restNotificationsSchema,
      bob,
      `${REST_ROUTES.notifications}?limit=100`,
    );
    const fresh = items.filter(({ event }) => event.id > upTo).reverse();
    upTo = Math.max(upTo, ...items.map(({ event }) => event.id));
    // Of her alone: another of his accounts falls silent by the same clock.
    const ofHers = fresh.filter(({ event }) => event.data.personId === miraId);
    return ofHers.flatMap(({ event: { kind, data } }) =>
      kind === "agent.state_changed"
        ? [`${data.state} ${data.detail}`]
        : data.standing?.key === "account"
          ? [`own ${data.standing.what}`]
          : [],
    );
  };
  const stateOf = async () =>
    (
      await db()
        .select({ state: agentRunners.state })
        .from(agentRunners)
        .where(eq(agentRunners.personId, miraId))
    )[0]?.state;

  beforeEach(async () => {
    await heard();
  });

  it("stays stopped while its machine is off, and is said to run again once it does", async () => {
    await signal("stop");
    expect(await heard()).toEqual(["stopped stop"]);
    later(60 * MINUTE);
    await watch();
    expect(await stateOf()).toBe("stopped");
    expect(await heard()).toEqual([]);
    expect(await whoSees()).toEqual({});
    // Started again as its machine is on again.
    await signal("restart");
    await beats("resumed");
    expect(await heard()).toEqual(["running resumed"]);
    await lasting();
    expect(await heard()).toEqual([]);
  });

  it("is said to run again where it was started before its machine was on", async () => {
    await signal("stop");
    expect(await heard()).toEqual(["stopped stop"]);
    later(60 * MINUTE);
    await signal("restart");
    // It is to run now, and nothing runs it: the silence of one that is missed.
    await watch();
    expect(await stateOf()).toBe("unheard");
    later(4 * MINUTE);
    await beats("resumed");
    expect(await heard()).toEqual(["running resumed"]);
    // Silent for a few minutes once more: nobody was told, and nobody hears of the end.
    later(6 * MINUTE);
    await watch();
    later(2 * MINUTE);
    await beats("resumed");
    expect(await heard()).toEqual([]);
  });

  it("is said to run again to whoever stopped it themselves, however it was started", async () => {
    // Its machine on all along: nobody is told of what they did, and that it runs is no doing of theirs.
    await signal("stop", bob);
    expect(await heard()).toEqual([]);
    later(MINUTE);
    await signal("restart", bob);
    await beats("resumed");
    expect(await heard()).toEqual(["running resumed"]);
    // Its machine off, and on again a few minutes after it was started.
    later(60 * MINUTE);
    await signal("stop", bob);
    later(60 * MINUTE);
    await watch();
    await signal("restart", bob);
    await watch();
    expect(await stateOf()).toBe("unheard");
    later(4 * MINUTE);
    await beats("resumed");
    expect(await heard()).toEqual(["running resumed"]);
    // A short silence after that is told to nobody, though he stopped it once.
    later(6 * MINUTE);
    await watch();
    later(2 * MINUTE);
    await beats("resumed");
    expect(await heard()).toEqual([]);
    await lasting();
    expect(await heard()).toEqual([]);
  });

  it("is said to run again of itself alone, whatever was heard of another", async () => {
    await manage(kiteId, await idOf(bob));
    await sendSignal(h.database, {
      account: await (async () => {
        const [row] = await db().select().from(people).where(eq(people.id, kiteId));
        return toPerson(row as NonNullable<typeof row>);
      })(),
      kind: "stop",
      by: undefined,
      source: "person",
      key: undefined,
      text: "",
      names: [],
      set: undefined,
      now,
    });
    await heard();
    later(6 * MINUTE);
    await watch();
    expect(await stateOf()).toBe("unheard");
    later(MINUTE);
    await beats("resumed");
    expect(await heard()).toEqual([]);
    await manage(kiteId, miraId);
  });

  it("is said to run again once, where it was stopped and started while a notice of it stood", async () => {
    later(6 * MINUTE);
    await watch();
    later(11 * MINUTE);
    expect(await heard()).toEqual(["own unheard"]);
    // Between two looks, neither of which finds it stopped.
    await signal("stop", bob);
    await signal("restart", bob);
    await beats("resumed");
    expect(await heard()).toEqual([]);
    await lasting();
    expect(await heard()).toEqual(["own over"]);
  });

  it("is said to run again once, where the console told of its silence meanwhile", async () => {
    await signal("stop");
    later(60 * MINUTE);
    await signal("restart");
    await watch();
    later(11 * MINUTE);
    expect(await heard()).toEqual(["stopped stop", "own unheard"]);
    await beats("resumed");
    expect(await heard()).toEqual([]);
    await lasting();
    expect(await heard()).toEqual(["own over"]);
  });

  it("is said to go on with what was cut to nobody who hears that it runs again", async () => {
    // Cut and back within minutes: that is all there is to say.
    later(6 * MINUTE);
    await watch();
    await beats("was_cut");
    expect(await heard()).toEqual(["running was_cut"]);
    await beats("completed");
    // Gone for long enough to be told of: its end says it, once.
    later(6 * MINUTE);
    await watch();
    later(11 * MINUTE);
    expect(await heard()).toEqual(["own unheard"]);
    await beats("was_cut");
    expect(await heard()).toEqual([]);
    await beats("completed");
    await lasting();
    expect(await heard()).toEqual(["own over"]);
    // Whoever closed that notice hears of no end of it, and so of this.
    later(2 * 60 * MINUTE);
    await watch();
    later(11 * MINUTE);
    expect(await heard()).toEqual(["own unheard"]);
    await close(bob);
    await beats("was_cut");
    expect(await heard()).toEqual(["running was_cut"]);
  });

  it("is said to go on with what was cut to whoever a notice of it was kept quiet for", async () => {
    // As at an update: it was broken long before anybody could be told, and stands on the page alone.
    await db().delete(ownNotices);
    await silent(miraId, new Date(now.getTime() - 40 * DAY));
    expect(await heard()).toEqual([]);
    expect(await shown(bob)).toEqual(["account unheard mira"]);
    await beats("was_cut");
    expect(await heard()).toEqual(["running was_cut"]);
  });
});

describe("two processes that look at once", () => {
  it("tell once", async () => {
    await silent(miraId);
    await Promise.all([pass(), pass(), pass()]);
    await pass();
    expect(await news()).toEqual({ bob: ["agent account stands unheard"] });
    const written = await db()
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.kind, "workspace.notified"), eq(events.createdAt, now)));
    expect(written).toHaveLength(1);
  });

  it("tell of very many some at a time, so that nobody's write waits for all of them", async () => {
    const near = Array.from({ length: 120 }, (_, at) => `bound-${at}`);
    /** How many were told of at once: the events a transaction wrote, by the transaction. */
    const together = async (state: string) =>
      (
        await db()
          .select({ count: count() })
          .from(events)
          .where(
            and(
              eq(events.kind, "workspace.notified"),
              gt(events.id, handedUpTo),
              sql`${events.data} #>> '{standing,state}' = ${state}`,
            ),
          )
          .groupBy(sql`xmin`)
      )
        .map((one) => one.count)
        .sort((one, other) => other - one);
    await noteBoundsNear(h.database, { workspaceId, near, now });
    await pass();
    expect(await together("stands")).toEqual([50, 50, 20]);
    expect(await handed()).toHaveLength(120);
    // As many as anybody reads are answered, and how many more there are.
    const answered = await readAs(restNoticesSchema, alice, REST_ROUTES.notices);
    expect(answered.items).toHaveLength(50);
    expect(answered.more).toBe(70);
    expect(await readAs(restNoticesSchema, bob, REST_ROUTES.notices)).toEqual({
      items: [],
      more: 0,
    });
    await noteBoundsNear(h.database, { workspaceId, near: [], now });
    await pass();
    expect((await noticesOf(alice)).length).toBe(0);
    await pass();
    expect(await handed()).toEqual([]);
  });

  it("pass over an event of the kind that says nothing", async () => {
    await db().transaction((tx) =>
      recordEvent(tx, { workspaceId, kind: "workspace.notified", actor: undefined, data: {}, now }),
    );
    await pass();
    expect(await news()).toEqual({});
    expect((await db().select({ id: people.id }).from(people).limit(1)).length).toBe(1);
  });
});
