import {
  agentPath,
  HOSTED_MACHINE,
  REST_ROUTES,
  type RestAgentMovePreparedInput,
  restAgentMoveReadSchema,
  restAgentSchema,
  restAgentSessionSchema,
  restAgentSettingsSchema,
  restNotificationsSchema,
  restRunnerHeartbeatSchema,
  restSignalSchema,
  restSignalsSchema,
} from "@skillcdn/console/api";
import { composeSignals } from "@skillcdn/console/runner";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashToken, newToken } from "./auth/secrets.js";
import { COMMAND_SESSION_PREFIX } from "./auth/sessions.js";
import { createDatabase, type Database, drizzleOf } from "./db/client.js";
import { askAgain, movesPending, noteThere, standsStill } from "./db/queries/agent-moves.js";
import { sayRole } from "./db/queries/hosting.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import {
  agentMoves,
  agentProductSignIns,
  agentRunners,
  agentSettings,
  agentSignals,
  people,
  sessions,
} from "./db/schema.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { type As, apiOf, bearer, boardOf, errorOf, tail } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The move of an agent account between a machine and its product's cloud, asked for once
// (ADR-0392): the account gets ready and says so, the worker moves it once its place is there,
// and it is told on the other side what it brought. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "dana"],
  live: true,
  feed: { heartbeatMs: 200, pollMs: 60_000 },
});
const { get, send, readAs, sendAs, commandOf } = apiOf(h);

let alice: string;
let bob: string;
let dana: string;
let command: string;
let miraId: string;
let workspaceId: string;
let worker: BoardWakes;
/** The worker's own, as a process of its own has them: of the four of a test file none is left where three hold or wait. */
let connections: Database;
let clock: Date;

const MOVE = agentPath("mira", "move");
const PREPARED = agentPath("me", "move", "prepared");
const nothing: RestAgentMovePreparedInput = { brought: [], stays: [], needs: [] };
const moveAs = async (as: As, handle = "mira") =>
  (await readAs(restAgentMoveReadSchema, as, agentPath(handle, "move"))).move;
const ask = async (to = "cloud", as: As = alice, driver?: string) =>
  (await sendAs(restAgentMoveReadSchema, as, "PUT", MOVE, { to, driver })).move;
const prepared = async (said: Partial<RestAgentMovePreparedInput>) =>
  (await sendAs(restAgentMoveReadSchema, bearer(command), "PUT", PREPARED, { ...nothing, ...said }))
    .move;
const refused = async (answer: Promise<Response>) => {
  const response = await answer;
  return [response.status, await errorOf(response)];
};
const settings = async () =>
  (await readAs(restAgentSettingsSchema, alice, agentPath("mira", "settings"))).settings;
const patch = async (change: unknown) =>
  expect(
    (await send(alice, "PATCH", agentPath("mira", "settings"), { settings: change })).status,
  ).toBe(200);
/** What the console told the account of its move, the last first. */
const words = async () =>
  (await readAs(restSignalsSchema, alice, agentPath("mira", "signals"))).items
    .filter((one) => one.key === "move" || one.key === "moved")
    .sort((one, other) => other.number - one.number)
    .map((one) => one.text ?? "");
const told = async (as: As) =>
  (await readAs(restNotificationsSchema, as, REST_ROUTES.notifications)).items
    .filter((one) => one.event.kind === "agent.move_changed")
    .map((one) => one.event.data.detail);
const role = (up: boolean) =>
  sayRole(h.database, {
    workspaceId,
    instance: "0190a000-0000-7000-8000-00000000a001",
    version: "0.9.0",
    now: new Date(),
    until: new Date(Date.now() + (up ? 3_600_000 : -1)),
  });
const signedIn = (driver: string, by: string) =>
  drizzleOf(h.database).insert(agentProductSignIns).values({
    personId: miraId,
    driver,
    version: 1,
    sealed: "sealed",
    form: "file",
    linkedById: by,
    linkedAt: new Date(),
  });
/** What its runner says of itself, from a machine or from the console. */
const heard = async (os: string, id = miraId) => {
  clock = new Date(clock.getTime() + 60_000);
  await drizzleOf(h.database)
    .update(agentRunners)
    .set({
      machine: os === HOSTED_MACHINE.os ? HOSTED_MACHINE : { name: "mini", os, user: "mira" },
      heardAt: clock,
    })
    .where(eq(agentRunners.personId, id));
};
/** The account's move as it is kept, and what it is owed of it. */
const kept = async (id = miraId) => {
  const [row] = await drizzleOf(h.database)
    .select()
    .from(agentMoves)
    .where(eq(agentMoves.personId, id));
  return row;
};
const makes = async (login: string, as: "admin" | "member") =>
  drizzleOf(h.database).update(people).set({ role: as }).where(eq(people.login, login));
const calledOff = async () =>
  expect((await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE)).move).toBeNull();
/** Where it works by hand, at once, with nobody asked. */
const goes = async (where: "cloud" | "machine") =>
  await patch(
    where === "cloud"
      ? { runs: "hosted", driver: "claude-cloud" }
      : { runs: "machine", driver: "claude" },
  );
/** The move that waits, as a worker reads it at the head of its pass. */
const pending = async (id = miraId) => {
  const move = (await movesPending(h.database)).find((one) => one.account.id === id);
  if (move === undefined) {
    throw new Error("no move is pending");
  }
  return move;
};
const pass = async () => {
  clock = new Date(clock.getTime() + 1000);
  await worker.sweep();
};
/** Its runner begins at one place, and what the first turn there begins with, as its runner puts it together. */
const begins = async (where: "cloud" | "machine", whoseCommand = command, id = miraId) => {
  const db = drizzleOf(h.database);
  await db.delete(sessions).where(and(eq(sessions.personId, id), eq(sessions.madeFor, "runner")));
  let secret = whoseCommand;
  if (where === "cloud") {
    secret = newToken(COMMAND_SESSION_PREFIX);
    await db.insert(sessions).values({
      personId: id,
      kind: "command",
      madeFor: "runner",
      name: "The console",
      tokenHash: hashToken(secret),
      expiresAt: new Date(Date.now() + 3_600_000),
      lastSeenAt: new Date(),
    });
  }
  await heard(where === "cloud" ? HOSTED_MACHINE.os : "macOS 15.1", id);
  const [row] = await db
    .select({ delivered: agentRunners.delivered })
    .from(agentRunners)
    .where(eq(agentRunners.personId, id));
  const stream = tail(
    await get(
      bearer(secret),
      `${agentPath("me", "signals", "stream")}?after=${row?.delivered ?? 0}`,
    ),
  );
  const carried = await stream.until((text) => text.includes(": ping"));
  await stream.cancel();
  const signals = [...carried.matchAll(/^data: (.*)$/gm)].map(([, data]) =>
    restSignalSchema.parse(JSON.parse(data ?? "")),
  );
  return composeSignals(signals, { mark: "k3f9a2", time: () => "14:02" }).text ?? "";
};
/** It read all it was sent so far. */
const reads = async (id = miraId) => {
  const db = drizzleOf(h.database);
  const [row] = await db
    .select({ next: agentRunners.nextSignal })
    .from(agentRunners)
    .where(eq(agentRunners.personId, id));
  await db
    .update(agentRunners)
    .set({ delivered: (row?.next ?? 1) - 1 })
    .where(eq(agentRunners.personId, id));
};
const tell = (text: string) =>
  sendAs(restSignalSchema, alice, "POST", agentPath("mira", "signals"), { kind: "tell", text });
/** Holds the account's settings while `then` begins, as whoever changes them does, and lets go of them. */
const heldWhile = async (then: () => Promise<void>) =>
  await drizzleOf(h.database).transaction(async (tx) => {
    await tx.select().from(agentSettings).where(eq(agentSettings.personId, miraId)).for("update");
    await then();
  });
/** Until so many wait for what somebody else holds. */
const waiting = (many: number) =>
  vi.waitFor(
    async () => {
      const { rows } = await drizzleOf(h.database).execute<{ waiting: number }>(
        sql`select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
      );
      expect(rows).toEqual([{ waiting: many }]);
    },
    { timeout: 10_000, interval: 25 },
  );

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  dana = await h.signIn("dana");
  await send(alice, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "acme-mira",
    handle: "mira",
    name: "Mira",
  });
  command = await commandOf(await h.signIn("acme-mira"));
  const [row] = await drizzleOf(h.database)
    .select({ id: people.id })
    .from(people)
    .where(eq(people.handle, "mira"));
  miraId = row?.id ?? "";
  workspaceId = (await ensureWorkspace(h.database, { name: "Acme", now: new Date() })).id;
  clock = new Date();
  connections = createDatabase({
    connectionString: h.testDatabase.connectionString,
    maxConnections: 4,
    connectTimeoutMs: 60_000,
  });
  worker = new BoardWakes({
    database: connections,
    workspaceId: async () => workspaceId,
    clock: { now: () => clock },
    logger: pino({ level: "silent" }),
  });
  await sendAs(restRunnerHeartbeatSchema, bearer(command), "PUT", agentPath("me", "runner"), {
    state: "running",
    reason: "started",
    delivered: 0,
    session: null,
    machine: { name: "mini", os: "macOS 15.1", user: "mira" },
    runner: "0.9.0",
    product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
    offers: { models: [], efforts: [], steer: true, images: true, resume: true },
    running: { model: null, effort: null },
    sources: [],
    usage: [],
    reasonAt: new Date().toISOString(),
    signIn: null,
  });
});

afterAll(() => connections?.close());

beforeEach(async () => {
  clock = new Date(Math.max(clock.getTime(), Date.now()));
});

describe("a move somebody asked for (ADR-0392)", () => {
  it("is asked for by a supervisor alone, where the console runs accounts and the product works in a cloud", async () => {
    expect(await moveAs(alice)).toBeNull();
    expect(await refused(send(bearer(command), "PUT", PREPARED, nothing))).toEqual([
      404,
      "agent.no_move",
    ]);
    expect(await refused(send(alice, "PUT", MOVE, { to: "cloud" }))).toEqual([
      409,
      "agent.no_hosting",
    ]);
    await role(true);
    expect(await refused(send(bob, "PUT", MOVE, { to: "cloud" }))).toEqual([403, "auth.forbidden"]);
    expect(await refused(send(bob, "DELETE", MOVE))).toEqual([403, "auth.forbidden"]);
    // Where it runs is no account's own to say, whichever way it asks.
    expect((await send(bearer(command), "PUT", MOVE, { to: "cloud" })).status).toBe(403);
    expect(
      (await send(bearer(command), "PUT", agentPath("me", "move"), { to: "cloud" })).status,
    ).toBe(404);
    for (const wrong of [{}, { to: "mars" }, { to: "cloud", driver: "acp" }]) {
      expect((await send(alice, "PUT", MOVE, wrong)).status, JSON.stringify(wrong)).toBe(400);
    }
    expect(await moveAs(alice)).toBeNull();
    expect(await words()).toEqual([]);
  });

  it("wakes the account to get ready, and says what is missing there", async () => {
    expect(await ask()).toMatchObject({
      to: "cloud",
      driver: "claude-cloud",
      askedBy: { login: "Alice" },
      stands: "preparing",
      saidAt: null,
      waits: ["sign_in", "place"],
      movedAt: null,
    });
    const [said, ...others] = await words();
    expect(others).toEqual([]);
    expect(said).toContain("@Alice asks you to move to your product's cloud");
    expect(said).toContain("console agent move me --prepare");
    // The account reads it as its own, and nobody who does not supervise it.
    expect(await moveAs(bearer(command), "me")).toMatchObject({ stands: "preparing" });
    expect(await refused(get(bob, MOVE))).toEqual([403, "auth.forbidden"]);
    await pass();
    expect(await settings()).toEqual({});
  });

  it("asks a hand for what the account cannot do, in one list, and tells whoever pressed", async () => {
    const needs = ["Make a private repository for my desk", "Open the vault: I have no sign-in"];
    expect(await prepared({ needs, stays: ["The browser's sign-ins"] })).toMatchObject({
      stands: "help",
      needs,
      stays: ["The browser's sign-ins"],
    });
    await pass();
    expect(await told(alice)).toEqual(["help"]);
    expect(await settings()).toEqual({});
    // Seen to, it is asked again, and gets ready anew. What it said beside that stands.
    expect(await ask()).toMatchObject({
      stands: "preparing",
      needs: [],
      stays: ["The browser's sign-ins"],
    });
    expect((await words())[0]).toContain("@Alice saw to what you asked for");
  });

  it("takes no word of it with a value of the account's secret store in it (ADR-0398)", async () => {
    const value = "aB3xY7".repeat(4);
    expect(
      (await send(alice, "PUT", agentPath("mira", "secrets", "site.token"), { value })).status,
    ).toBeLessThan(300);
    const before = await moveAs(alice);
    for (const list of ["brought", "stays", "needs"] as const) {
      const said = { brought: [], stays: [], needs: [], [list]: [`The token ${value}`] };
      const refused = await send(bearer(command), "PUT", agentPath("me", "move", "prepared"), said);
      expect(await errorOf(refused), list).toBe("secret.in_words");
    }
    expect(await moveAs(alice)).toEqual(before);
    // By its name it is said, and where it is.
    const line = "The token of the site: in my store as site.token";
    expect((await prepared({ brought: [line] }))?.brought).toContain(line);
  });

  it("waits, ready, for what a person makes there, and says so once", async () => {
    expect(
      await prepared({ brought: ["The notes: notes.md in the desk"], stays: ["Old logs"] }),
    ).toMatchObject({ stands: "ready", waits: ["sign_in", "place"] });
    await pass();
    expect(await told(alice)).toContain("place");
    expect((await settings()).runs).toBeUndefined();
    const [{ id: aliceId } = { id: "" }] = await drizzleOf(h.database)
      .select({ id: people.id })
      .from(people)
      .where(eq(people.login, "Alice"));
    await signedIn("claude-cloud", aliceId);
    expect((await moveAs(alice))?.waits).toEqual(["place"]);
    await pass();
    expect((await settings()).runs).toBeUndefined();
    await patch({ cloud: { session: "session_01" } });
    expect((await moveAs(alice))?.waits).toEqual([]);
  });

  it("stays as it is where it is ready and is asked to the same place again, whoever asks", async () => {
    const before = await words();
    await makes("dana", "admin");
    expect(await ask("cloud", dana)).toMatchObject({
      stands: "ready",
      askedBy: { login: "dana" },
      brought: ["The notes: notes.md in the desk"],
      stays: ["Old logs"],
    });
    // Nobody is woken for what is done.
    expect(await words()).toEqual(before);
    // Another product named for the same place is the one it is moved to.
    expect(await ask("cloud", alice, "codex-cloud")).toMatchObject({
      stands: "ready",
      driver: "codex-cloud",
      askedBy: { login: "Alice" },
      brought: ["The notes: notes.md in the desk"],
    });
    expect(await ask()).toMatchObject({ driver: "codex-cloud" });
    expect(await ask("cloud", alice, "claude-cloud")).toMatchObject({ stands: "ready" });
    expect(await words()).toEqual(before);
    await makes("dana", "member");
  });

  it("moves nobody who was let go, and goes on once they are in again", async () => {
    const stands = async (status: "active" | "deactivated") =>
      drizzleOf(h.database)
        .update(people)
        .set({ status, deactivatedAt: status === "active" ? null : clock })
        .where(eq(people.id, miraId));
    await stands("deactivated");
    await pass();
    expect((await settings()).runs).toBeUndefined();
    await stands("active");
  });

  it("moves by itself once all is there, and is told where it works then what it brought, ahead of what waits", async () => {
    await reads();
    await tell("Finish the fix in work/app you began this morning.");
    const before = (await words()).length;
    await pass();
    expect(await settings()).toMatchObject({
      runs: "hosted",
      driver: "claude-cloud",
      cloud: { session: "session_01" },
    });
    expect(await moveAs(alice)).toMatchObject({ stands: "moved", waits: [], stays: ["Old logs"] });
    // The runner it left may be at its last turn still, and is not told.
    expect(await begins("machine")).not.toContain("You work in");
    expect(await words()).toHaveLength(before);
    const first = await begins("cloud");
    expect(first.split("\n").slice(1)).toEqual([
      "You work in your product's cloud now.",
      "What you brought:",
      "- The notes: notes.md in the desk",
      "Put it back where it belongs, and clear what was only for the move.",
      "What you said stays where it was:",
      "- Old logs",
      "",
      expect.stringContaining("tell"),
      "Finish the fix in work/app you began this morning.",
    ]);
    // Once: a runner that begins again before it read that is handed the same word.
    expect(await begins("cloud")).toBe(first);
    expect(await words()).toHaveLength(before + 1);
    await pass();
    expect(await told(alice)).toContain("moved");
    // What it said is not said over again once it is there.
    expect(await refused(send(bearer(command), "PUT", PREPARED, nothing))).toEqual([
      404,
      "agent.no_move",
    ]);
  });

  it("keeps what it brought until it read that where it went, whatever it is asked meanwhile", async () => {
    const said = { brought: ["The notes: notes.md in the desk"], stays: ["Old logs"] };
    // Asked back before it read a word there, it gets ready with that at hand.
    expect(await ask("machine")).toMatchObject({ to: "machine", stands: "preparing", ...said });
    // Called off, it is named what it brought by the word that says so, and nobody sees a move.
    expect((await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE)).move).toBeNull();
    expect((await words())[0]).toMatch(
      /^Your move to a machine is called off by @Alice: .*\nWhat you brought:\n- The notes: notes\.md in the desk\n.*\nWhat you said stays where it was:\n- Old logs$/,
    );
    expect(await refused(send(bearer(command), "PUT", PREPARED, nothing))).toEqual([
      404,
      "agent.no_move",
    ]);
    await pass();
    expect(await ask("machine")).toMatchObject(said);
    // The asking is handed over in the place of that word: read, it told nobody those lines.
    await reads();
    expect(await moveAs(alice)).toMatchObject(said);
    // Moved back by hand it is told all the same, and of nothing it did not say.
    await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE);
    await patch({ runs: "machine", driver: "claude" });
    expect(await moveAs(alice)).toMatchObject({
      to: "machine",
      driver: "claude",
      stands: "moved",
      ...said,
    });
    const first = await begins("machine");
    expect(first).toMatch(/You work on a machine now\.\n.* what was not pushed is in the cloud\./);
    expect(first).toContain("What you brought:\n- The notes");
    expect(first).not.toContain("called off");
    // Read, it is of before: the next move begins with nothing.
    await reads();
    expect(await ask()).toMatchObject({ stands: "preparing", brought: [], stays: [] });
    await prepared({});
    await pass();
    expect(await begins("cloud")).toContain("You work in your product's cloud now.");
    await reads();
  });

  it("goes back the same way, once a machine's command stands by", async () => {
    // One that asked nothing for hours is no sign of a runner that stands by there.
    await drizzleOf(h.database)
      .update(sessions)
      .set({ lastSeenAt: new Date(Date.now() - 2 * 3_600_000) })
      .where(eq(sessions.personId, miraId));
    expect((await ask("machine"))?.waits).toEqual(["machine"]);
    await get(bearer(command), agentPath("me", "settings"));
    expect(await ask("machine")).toMatchObject({ to: "machine", driver: "claude", waits: [] });
    expect((await words())[0]).toContain("move to a machine");
    await prepared({});
    await pass();
    expect(await settings()).toMatchObject({ runs: "machine", driver: "claude" });
    expect(await begins("machine")).toContain("You work on a machine now.");
    await reads();
  });

  it("counts as made where a supervisor moves it at once, and says that it was not ready", async () => {
    await ask();
    const before = await told(alice);
    await patch({ runs: "hosted", driver: "claude-cloud" });
    expect(await moveAs(alice)).toMatchObject({ stands: "moved", saidAt: null });
    expect(await begins("cloud")).toContain("before you said that you are ready");
    // They did it themselves, and are told of nothing.
    expect(await told(alice)).toEqual(before);
    await reads();
    // Moved the other way by hand, what was asked for it before is no word of that.
    await patch({ runs: "machine", driver: "claude" });
    expect(await moveAs(alice)).toMatchObject({ to: "cloud", stands: "moved" });
    expect(await begins("machine")).toBe("");
  });

  it("is asked by the settings as they are then, where they change at that moment", async () => {
    // Whoever moves it at once has not let go of the settings yet as another supervisor asks.
    await patch({ runs: "machine", driver: "claude" });
    const { asked } = await drizzleOf(h.database).transaction(async (tx) => {
      await tx
        .update(agentSettings)
        .set({ settings: { runs: "hosted", driver: "claude-cloud" } })
        .where(eq(agentSettings.personId, miraId));
      const asks = refused(send(alice, "PUT", MOVE, { to: "cloud" }));
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { asked: asks };
    });
    expect(await asked).toEqual([400, "request.invalid"]);
    expect(await moveAs(alice)).toMatchObject({ to: "cloud", stands: "moved" });
  });

  it("counts as made where the account is there already, by whatever way it came, and nowhere else", async () => {
    await drizzleOf(h.database)
      .update(agentMoves)
      .set({ saidAt: clock, movedAt: null, told: null })
      .where(eq(agentMoves.personId, miraId));
    expect(await moveAs(alice)).toMatchObject({ stands: "ready" });
    const move = await pending();
    await pass();
    expect(await moveAs(alice)).toMatchObject({ stands: "moved" });
    await noteThere(h.database, move, clock);
    expect(await begins("cloud")).toContain("You work in your product's cloud now.");
    await reads();
  });

  it("says nothing where the account is moved back before it began there, and had said nothing", async () => {
    await ask("machine");
    await patch({ runs: "machine", driver: "claude" });
    expect(await moveAs(alice)).toMatchObject({ to: "machine", stands: "moved" });
    await patch({ runs: "hosted", driver: "claude-cloud" });
    expect(await moveAs(alice)).toMatchObject({ to: "cloud", stands: "moved" });
    const before = await words();
    expect(await begins("cloud")).not.toContain("You work");
    expect(await words()).toEqual(before);
    expect(await kept()).toMatchObject({ told: null, owes: null });
    await patch({ runs: "machine", driver: "claude" });
    expect(await begins("machine")).not.toContain("You work");
  });

  it("is made of what stands as it is made: not once it was called off, or a hand is asked for", async () => {
    // The worker read that it is ready, and waits for whoever has the settings by then.
    let passes: Promise<void> | undefined;
    let gone: Promise<Response> | undefined;
    await patch({ cloud: { session: "session_01" } });
    await ask();
    const ready = { stands: "ready", waits: [] };
    expect(await prepared({ brought: ["The notes: notes.md"] })).toMatchObject(ready);
    await heldWhile(async () => {
      gone = send(alice, "DELETE", MOVE);
      await waiting(1);
      passes = pass();
      await waiting(2);
    });
    await Promise.all([gone, passes]);
    expect(await moveAs(alice)).toBeNull();
    expect((await settings()).runs).toBe("machine");
    expect((await words())[0]).toContain("is called off by @Alice");

    await ask();
    expect(await prepared({})).toMatchObject(ready);
    await heldWhile(async () => {
      passes = pass();
      await waiting(1);
      await prepared({ needs: ["A token for the wiki"] });
    });
    await passes;
    expect(await moveAs(alice)).toMatchObject({ stands: "help" });
    expect((await settings()).runs).toBe("machine");
  });

  it("is not called off, and nobody is asked to look once more, while somebody makes it", async () => {
    const saidAt = (await prepared({}))?.saidAt;
    const move = await pending();
    // Nor does it count as made where its settings do not say so.
    await noteThere(h.database, move, clock);
    expect(await moveAs(alice)).toMatchObject({ stands: "ready" });
    // Asked by a word that was said over since, it is asked nothing.
    const before = await words();
    expect(await askAgain(h.database, { ...move, saidAt: new Date(0) }, clock)).toBe(false);
    let gone: Promise<Response> | undefined;
    let again: Promise<boolean> | undefined;
    await heldWhile(async () => {
      gone = send(alice, "DELETE", MOVE);
      again = askAgain(h.database, move, clock);
      await waiting(2);
      await drizzleOf(h.database)
        .update(agentMoves)
        .set({ movedAt: clock })
        .where(eq(agentMoves.personId, miraId));
    });
    expect([(await gone)?.status, await again]).toEqual([200, false]);
    expect(await moveAs(alice)).toMatchObject({ stands: "moved", saidAt });
    expect(await words()).toEqual(before);
    await drizzleOf(h.database).delete(agentMoves).where(eq(agentMoves.personId, miraId));
    await reads();
  });

  it("is none to where it runs already", async () => {
    expect(await refused(send(alice, "PUT", MOVE, { to: "machine" }))).toEqual([
      400,
      "request.invalid",
    ]);
    expect(await moveAs(alice)).toBeNull();
  });

  it("is ready at once for an account no runner of which was ever heard, and for as long as that is so", async () => {
    await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-nell",
      handle: "nell",
      name: "Nell",
    });
    const its = agentPath("nell", "move");
    const asks = async () =>
      (await sendAs(restAgentMoveReadSchema, alice, "PUT", its, { to: "cloud" })).move;
    const placed = async (...runs: readonly unknown[]) => {
      for (const change of runs) {
        expect(
          (await send(alice, "PATCH", agentPath("nell", "settings"), { settings: change })).status,
        ).toBe(200);
      }
    };
    const [nell] = await drizzleOf(h.database)
      .select({ id: people.id })
      .from(people)
      .where(eq(people.handle, "nell"));
    const id = nell?.id ?? "";
    const nellCommand = await commandOf(await h.signIn("acme-nell"));
    expect(await asks()).toMatchObject({
      stands: "ready",
      saidAt: null,
      waits: ["sign_in", "place"],
    });
    await pass();
    expect(await moveAs(alice, "nell")).toMatchObject({ stands: "ready" });
    // Moved so, it has nothing to be told: its first word is that of any new account.
    await placed({ runs: "hosted", driver: "claude-cloud" });
    expect(await moveAs(alice, "nell")).toMatchObject({ stands: "moved" });
    const [row] = await drizzleOf(h.database)
      .select({ told: agentMoves.told, owes: agentMoves.owes })
      .from(agentMoves)
      .where(eq(agentMoves.personId, id));
    expect(row).toEqual({ told: null, owes: null });
    expect(await begins("cloud", nellCommand, id)).not.toContain("You work");
    await drizzleOf(h.database)
      .update(agentRunners)
      .set({ heardAt: null })
      .where(eq(agentRunners.personId, id));
    await placed({ runs: "machine", driver: "claude" });

    // Asked before it ever ran, and set up on a machine meanwhile, it has what it brings.
    await asks();
    const machine = await begins("machine", nellCommand, id);
    expect(machine).toContain("@Alice asks you to move to your product's cloud");
    expect(await moveAs(alice, "nell")).toMatchObject({ stands: "preparing", saidAt: null });
    await reads(id);
    const brought = ["The notes: notes.md on the branch move/notes"];
    const { move } = await sendAs(restAgentMoveReadSchema, bearer(nellCommand), "PUT", PREPARED, {
      ...nothing,
      brought,
    });
    expect(move).toMatchObject({ stands: "ready" });
    await placed({ runs: "hosted", driver: "claude-cloud" });
    expect(await begins("cloud", nellCommand, id)).toContain(`What you brought:\n- ${brought[0]}`);
    await sendAs(restAgentMoveReadSchema, alice, "DELETE", its);
    await drizzleOf(h.database).delete(agentMoves).where(eq(agentMoves.personId, id));
  });

  it("takes back what it was asked where it is moved before it read that, and leaves what it read", async () => {
    const last = async () => {
      const [row] = await drizzleOf(h.database)
        .select()
        .from(agentSignals)
        .where(and(eq(agentSignals.personId, miraId), inArray(agentSignals.key, ["move", "moved"])))
        .orderBy(desc(agentSignals.number))
        .limit(1);
      return row;
    };
    await ask();
    expect(await last()).toMatchObject({ waits: false });
    await patch({ runs: "hosted", driver: "claude-cloud" });
    expect(await last()).toMatchObject({
      text: "You were asked to move, and were moved before you read it: nothing is left to do about it.",
      waits: true,
      names: [],
    });
    // Whatever it was told of it before, however often: none of that is to be done by then.
    await patch({ runs: "machine", driver: "claude" });
    await ask();
    await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE);
    await ask();
    clock = new Date(clock.getTime() + 1000);
    await ask();
    await patch({ runs: "hosted", driver: "claude-cloud" });
    const first = await begins("cloud");
    expect(first).toContain("You work in your product's cloud now.");
    expect(first).not.toMatch(/--prepare|called off/);
    await reads();
    await patch({ runs: "machine", driver: "claude" });
    await ask();
    const asking = await last();
    await reads();
    await patch({ runs: "hosted", driver: "claude-cloud" });
    expect(await last()).toEqual(asking);
    await patch({ runs: "machine", driver: "claude" });
  });

  it("says what it asked for and nobody saw to, where it is moved all the same, once it is heard there", async () => {
    await ask();
    await prepared({ needs: ["Rights to push work/app"], brought: ["The notes: notes.md"] });
    await patch({ runs: "hosted", driver: "claude-cloud" });
    expect(await moveAs(alice)).toMatchObject({
      stands: "moved",
      needs: ["Rights to push work/app"],
    });
    const first = await begins("cloud");
    expect(first).toContain("before you said that you are ready");
    expect(first).toContain(
      "What you asked for, and nobody saw to before you went:\n- Rights to push work/app",
    );
    expect(first).toContain("- The notes: notes.md");
    await reads();
    await patch({ runs: "machine", driver: "claude" });
  });

  it("looks again where it worked on after it said that it is ready, before it goes", async () => {
    const own = (...of: readonly string[]) => agentPath("me", "sessions", ...of);
    let n = 0;
    const { id } = await sendAs(restAgentSessionSchema, bearer(command), "POST", own(), {
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      model: null,
      effort: null,
      resumed: false,
      machine: { name: "mini", os: "macOS 15.1", user: "mira" },
    });
    const does = async (...kinds: readonly ("wake" | "person" | "assistant" | "done")[]) => {
      const events = kinds.map((kind) => {
        n += 1;
        return {
          n,
          kind: kind === "done" ? "status" : kind,
          at: new Date().toISOString(),
          text: kind,
          ...(kind === "done" ? { data: { turn: "completed" } } : {}),
        };
      });
      expect((await send(bearer(command), "POST", own(id, "events"), { events })).status).toBe(200);
    };
    const taken = async (cloud: unknown) => await patch({ cloud });
    await taken(null);
    await ask();
    await does("wake", "assistant");
    expect(await prepared({ brought: ["The notes: notes.md"], stays: ["Old logs"] })).toMatchObject(
      {
        stands: "ready",
        waits: ["place"],
      },
    );
    const saidAt = (await moveAs(alice))?.saidAt;
    // The end of the turn it said so in is no work since; the next one is.
    await does("done");
    await does("wake", "assistant", "done");
    const before = await words();
    await taken({ session: "session_02" });
    const move = await pending();
    await pass();
    expect((await settings()).runs).toBe("machine");
    const looks = { stands: "preparing", saidAt, waits: [], brought: ["The notes: notes.md"] };
    expect(await moveAs(alice)).toMatchObject(looks);
    const asked = await words();
    expect(asked).toHaveLength(before.length + 1);
    expect(asked[0]).toBe(
      "You can move to your product's cloud now, and you worked on since you said that you are ready. Run console agent move me --prepare in your desk: it says what is left to do, and once you said that you are ready the console moves you.",
    );
    // Asked once by itself, also by a worker that read it before that, and once more by whoever
    // asks again: its turn may have been cut.
    expect(await askAgain(h.database, move, clock)).toBe(false);
    await pass();
    expect(await words()).toEqual(asked);
    await ask();
    await pass();
    expect(await moveAs(alice)).toMatchObject(looks);
    expect(await words()).toEqual([asked[0], ...asked]);
    // It says so again, and goes on that: the turn it does so in is no work since.
    await does("wake");
    expect(await prepared({ brought: ["The notes: notes.md"] })).toMatchObject({ stands: "ready" });
    // But for what it is handed in the rest of it.
    await does("assistant", "person", "assistant", "done");
    await pass();
    expect(await moveAs(alice)).toMatchObject({ stands: "preparing" });
    expect(await words()).toEqual([asked[0], asked[0], ...asked]);
    await does("wake");
    await prepared({ brought: ["The notes: notes.md"] });
    await does("assistant", "done");
    await pass();
    expect(await moveAs(alice)).toMatchObject({ stands: "moved", stays: [] });
    expect((await settings()).runs).toBe("hosted");
    const first = await begins("cloud");
    expect(first).toContain("You work in your product's cloud now.");
    expect(first).not.toContain("worked on");
    await reads();

    // Moved at once in place of that, it reads since when nothing was looked at.
    await patch({ runs: "machine", driver: "claude" });
    await ask();
    await does("wake");
    const last = (await prepared({ brought: ["The notes: notes.md"] }))?.saidAt ?? "";
    await does("done", "wake");
    await patch({ runs: "hosted", driver: "claude-cloud" });
    expect(await begins("cloud")).toContain(
      `You said that you are ready at ${last.slice(0, 16)}Z, and worked on: nothing was looked at since, and what you did not push is on your machine.`,
    );
    // Back before it read that, what it does there is no work it left behind elsewhere.
    await patch({ runs: "machine", driver: "claude" });
    await does("assistant", "done", "wake", "assistant", "done");
    const back = await begins("machine");
    expect(back).toContain("What you brought:\n- The notes: notes.md");
    expect(back).not.toContain("worked on");
    await reads();
  });

  it("is called off by a supervisor, and by itself once whoever asked supervises it no more", async () => {
    await ask();
    const gone = await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE);
    expect(gone.move).toBeNull();
    expect((await words())[0]).toContain("is called off by @Alice");
    // Dana administers for a while, asks, and is no administrator by the time it is ready.
    const role = async (as: string) =>
      drizzleOf(h.database)
        .update(people)
        .set({ role: as as "admin" })
        .where(eq(people.login, "dana"));
    await role("admin");
    await ask("cloud", dana);
    await prepared({});
    await role("member");
    await pass();
    expect(await moveAs(alice)).toBeNull();
    expect((await settings()).runs).toBe("machine");
    expect((await words())[0]).toContain("is called off: go on where you are");
  });

  it("keeps what an account says within its bounds", async () => {
    const things = (many: number) => Array.from({ length: many }, (_, at) => `thing ${at}`);
    await ask();
    for (const wrong of [
      {},
      { ...nothing, needs: [""] },
      { ...nothing, needs: ["two\nlines"] },
      { ...nothing, brought: ["x".repeat(501)] },
      { ...nothing, needs: things(21) },
      { ...nothing, stays: things(25) },
    ]) {
      expect((await send(bearer(command), "PUT", PREPARED, wrong)).status).toBe(400);
    }
    // Its twenty of each, and what its command says beside them.
    const most = { needs: things(20), brought: things(24), stays: things(24) };
    expect((await send(bearer(command), "PUT", PREPARED, most)).status).toBe(200);
    await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE);
    // Called off, what it brought stands until it read so; and nothing else is kept of a move.
    expect(await drizzleOf(h.database).select().from(agentMoves)).toEqual([
      expect.objectContaining({ personId: miraId, to: null, needs: [], saidAt: null }),
    ]);
    await reads();
    await ask();
    await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE);
    expect(await drizzleOf(h.database).select().from(agentMoves)).toEqual([]);
  });

  it("says over nothing it read of a move before since it was asked anew, and lets go of nothing it did not", async () => {
    await patch({ runs: "machine", driver: "claude", cloud: { session: "session_01" } });
    await ask();
    await prepared({ brought: ["The notes: the branch move/notes"], stays: ["Old logs"] });
    await patch({ runs: "hosted", driver: "claude-cloud" });
    expect(await begins("cloud")).toContain("- The notes: the branch move/notes");
    expect(await ask("machine")).toMatchObject({ stays: ["Old logs"] });
    await reads();
    expect(await moveAs(alice)).toMatchObject({ stands: "preparing", brought: [], stays: [] });
    await patch({ runs: "machine", driver: "claude" });
    expect(await begins("machine")).not.toContain("The notes");
    await reads();
    // A line of what stays alone is kept as one of what it brought is.
    await ask();
    await prepared({ stays: ["Old logs"] });
    await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE);
    expect(await ask()).toMatchObject({ stays: ["Old logs"] });
    await patch({ runs: "hosted", driver: "claude-cloud" });
    await patch({ runs: "machine", driver: "claude" });
    expect(await begins("machine")).toContain("What you said stays where it was:\n- Old logs");
    await reads();
  });

  it("tells one no runner of which was ever heard what it said itself, and waits for the hand it asked for", async () => {
    const its = agentPath("nell", "move");
    const id = (await readAs(restAgentSchema, alice, agentPath("nell"))).person.id;
    const nell = await commandOf(await h.signIn("acme-nell"));
    const db = drizzleOf(h.database);
    await send(alice, "PATCH", agentPath("nell", "settings"), {
      settings: { runs: "machine", driver: "claude" },
    });
    await db.update(agentRunners).set({ heardAt: null }).where(eq(agentRunners.personId, id));
    const says = async (said: Partial<RestAgentMovePreparedInput>) =>
      (
        await sendAs(restAgentMoveReadSchema, bearer(nell), "PUT", PREPARED, {
          ...nothing,
          ...said,
        })
      ).move;
    await sendAs(restAgentMoveReadSchema, alice, "PUT", its, { to: "cloud" });
    expect(await says({ needs: ["A token"] })).toMatchObject({ stands: "help" });
    expect(await says({ brought: ["The notes: notes.md"] })).toMatchObject({ stands: "ready" });
    await send(alice, "PATCH", agentPath("nell", "settings"), {
      settings: { runs: "hosted", driver: "claude-cloud" },
    });
    expect(await begins("cloud", nell, id)).toContain("What you brought:\n- The notes: notes.md");
    await db.delete(agentMoves).where(eq(agentMoves.personId, id));
  });

  it("goes on in the name of another supervisor who asked as it was to be called off", async () => {
    await makes("dana", "admin");
    await ask("cloud", dana);
    await prepared({});
    await makes("dana", "member");
    let asks: Promise<unknown> | undefined;
    let passes: Promise<void> | undefined;
    await heldWhile(async () => {
      asks = ask();
      await waiting(1);
      passes = pass();
      await waiting(2);
    });
    await Promise.all([asks, passes]);
    expect(await moveAs(alice)).toMatchObject({ stands: "ready", askedBy: { login: "Alice" } });
    await sendAs(restAgentMoveReadSchema, alice, "DELETE", MOVE);
    await reads();
  });

  it("tells first where it works now, what it left and what it asked for, where it is asked on or called off before it began there", async () => {
    const leaves = async () => {
      await ask();
      await prepared({ brought: ["The notes: notes.md"], needs: ["Rights to push work/app"] });
      await reads();
      await goes("cloud");
      const before = await words();
      // It has nothing where it did not begin, and may go back as it stands.
      expect(await ask("machine")).toMatchObject({ to: "machine", stands: "ready" });
      // The runner it leaves is at its last turn, and would take it.
      expect(await words()).toEqual(before);
      expect(await begins("machine")).toBe("");
      // Nor is it for the agent there to say that it is ready to go where it is.
      expect(await refused(send(bearer(command), "PUT", PREPARED, nothing))).toEqual([
        404,
        "agent.no_move",
      ]);
    };
    const first = [
      "You work in your product's cloud now.",
      "You were moved before you said that you are ready: what was not pushed is on your machine.",
      "What you asked for, and nobody saw to before you went:",
      "- Rights to push work/app",
      "What you brought:",
      "- The notes: notes.md",
      "Put it back where it belongs, and clear what was only for the move.",
    ].join("\n");
    await leaves();
    await tell("Where are the notes?");
    const turn = await begins("cloud");
    expect(turn).toContain(
      `${first}\nYou are asked to move on, to a machine. Run console agent move me --prepare`,
    );
    expect(turn.indexOf(first)).toBeLessThan(turn.indexOf("Where are the notes?"));
    expect(turn).not.toContain("asks you to move");
    expect(await moveAs(alice)).toMatchObject({
      stands: "preparing",
      brought: ["The notes: notes.md"],
      needs: [],
    });
    await reads();
    expect(await moveAs(alice)).toMatchObject({ to: "machine", stands: "preparing", brought: [] });
    // Once: its runner there begins again.
    expect(await begins("cloud")).toBe("");
    await prepared({});
    await goes("machine");
    await begins("machine");
    await reads();

    // Called off before it heard of it, it is told of no asking.
    await leaves();
    const before = await words();
    await calledOff();
    expect(await words()).toEqual(before);
    const called = await begins("cloud");
    expect(called).toContain(first);
    expect(called).not.toMatch(/You are asked to move on|called off/);
    await reads();
    expect(await begins("cloud")).toBe("");
    await goes("machine");
    expect(await begins("machine")).toBe("");
  });

  it("is told that it moved though it is asked on before it took that", async () => {
    await ask();
    await prepared({ brought: ["The notes: notes.md"] });
    await goes("cloud");
    expect(await begins("cloud")).toContain("You work in your product's cloud now.");
    // It was written, and its product is at something still.
    await ask("machine");
    const both = await begins("cloud");
    expect(both).toMatch(
      /^\[.*console: moved.*\]\nYou work in your product's cloud now\.\nWhat you brought:\n- The notes/,
    );
    expect(both).toContain("@Alice asks you to move to a machine.");
    await calledOff();
    const three = await begins("cloud");
    expect(three).toContain("You work in your product's cloud now.");
    expect(three).toContain("Your move to a machine is called off by @Alice");
    expect(three).not.toContain("asks you to move");
    // Asked anew before it took that either, what it brought is not taken for read with it.
    expect(await ask("machine")).toMatchObject({ brought: ["The notes: notes.md"] });
    await calledOff();
    await reads();
    await goes("machine");
    expect(await begins("machine")).toBe("");
  });

  it("says what it brought alone where it is moved back before it began there, and what it left where it is moved on again", async () => {
    await ask();
    await prepared({ brought: ["The notes: notes.md"], needs: ["Rights to push work/app"] });
    await goes("cloud");
    await goes("machine");
    expect(await moveAs(alice)).toMatchObject({ to: "machine", stands: "moved", needs: [] });
    expect(await begins("machine")).toMatch(
      /\]\nYou work on a machine now\.\nWhat you brought:\n- The notes: notes\.md\nPut it back[^\n]*$/,
    );
    await reads();

    // Asked back, and moved so, is the same; and on once more, it left what it left the first time.
    await ask();
    await prepared({ stays: ["Old logs"], needs: ["Rights to push work/app"] });
    await goes("cloud");
    await ask("machine");
    await goes("machine");
    await ask();
    expect(await begins("cloud")).not.toContain("You work");
    await goes("cloud");
    expect((await begins("cloud")).split("\n").slice(1)).toEqual([
      "You work in your product's cloud now.",
      "You were moved before you said that you are ready: what was not pushed is on your machine.",
      "What you asked for, and nobody saw to before you went:",
      "- Rights to push work/app",
      "What you said stays where it was:",
      "- Old logs",
    ]);
    await reads();
    await goes("machine");
    expect(await begins("machine")).toBe("");

    // By hand alone too.
    await ask();
    await prepared({ needs: ["Rights to push work/app"] });
    for (const where of ["cloud", "machine", "cloud"] as const) {
      await goes(where);
    }
    expect(await begins("cloud")).toContain("nobody saw to before you went:\n- Rights to push");
    await reads();
    // Back before it began it is where its agent is, and asked out again it hears of that as ever.
    await ask("machine");
    await reads();
    await goes("machine");
    await goes("cloud");
    await ask("machine");
    expect((await begins("cloud")).split("\n").slice(1)).toEqual([
      expect.stringMatching(/^@Alice asks you to move to a machine\./),
    ]);
    expect(await prepared({ stays: ["A cache"] })).toMatchObject({ stands: "ready" });
    expect(await kept()).toMatchObject({ owes: null, told: null });
    await reads();
    await calledOff();
    await reads();
    await goes("machine");
    expect(await begins("machine")).toBe("");
  });

  it("names no hand it was given before it went, and moves on what it says after that", async () => {
    await ask();
    await prepared({ brought: ["The notes: notes.md"], needs: ["Rights to push work/app"] });
    // Seen to, and moved at once before it said another word.
    await ask();
    await goes("cloud");
    const first = await begins("cloud");
    expect(first).toContain("before you said that you are ready");
    expect(first).not.toContain("nobody saw to");
    // It says of the way back what it needs there, and is given a hand with it once more.
    await ask("machine");
    await prepared({ needs: ["A machine that is on"], stays: ["A cache"] });
    await calledOff();
    expect((await words())[0]).toContain("What you said stays where it was:\n- A cache");
    expect((await words())[0]).not.toContain("The notes");
    await reads();
    await goes("machine");
    expect(await begins("machine")).toBe("");
  });

  it("is given its first word once, by whichever of two that begin at one moment is first", async () => {
    await ask();
    await prepared({ brought: ["The notes: notes.md"] });
    await reads();
    await goes("cloud");
    const before = (await words()).length;
    let first: Promise<string> | undefined;
    await heldWhile(async () => {
      first = begins("cloud");
      await waiting(1);
      // Whoever has the settings gives it that word meanwhile.
      await drizzleOf(h.database)
        .update(agentMoves)
        .set({ owes: null })
        .where(eq(agentMoves.personId, miraId));
    });
    expect(await first).toBe("");
    expect(await words()).toHaveLength(before);
    await goes("machine");
    await begins("machine");
    await reads();
  });

  it("is made for the account, the place, the product and the asking that were read, and for nobody else", async () => {
    const its = agentPath("nell", "move");
    const { id } = (await readAs(restAgentSchema, alice, agentPath("nell"))).person;
    const nell = await commandOf(await h.signIn("acme-nell"));
    await send(alice, "PATCH", agentPath("nell", "settings"), {
      settings: { runs: "machine", driver: "claude" },
    });
    // Another account waits longer than this one, and is not ready.
    await sendAs(restAgentMoveReadSchema, alice, "PUT", its, { to: "cloud" });
    await sendAs(restAgentMoveReadSchema, bearer(nell), "PUT", PREPARED, {
      ...nothing,
      needs: ["A token"],
    });
    await makes("dana", "admin");
    await ask("cloud", dana);
    await prepared({});
    const move = await pending();
    const stands = (read: typeof move) =>
      drizzleOf(h.database).transaction((tx) => standsStill(tx, read));
    expect(await stands(move)).toBe(true);
    expect(await stands({ ...move, to: "machine" })).toBe(false);
    expect(await stands({ ...move, driver: "codex-cloud" })).toBe(false);
    expect(await stands({ ...move, askedBy: move.account })).toBe(false);
    expect(await stands({ ...move, saidAt: new Date(0) })).toBe(false);
    await makes("dana", "member");
    expect(await stands(move)).toBe(false);
    // Called off by the worker, whose asking counts no more: hers alone, and not the other's.
    await pass();
    expect(await moveAs(alice)).toBeNull();
    expect(await moveAs(alice, "nell")).toMatchObject({ stands: "help" });

    // One no runner of which was heard is asked back before it began: it has nothing to bring,
    // and goes back as it stands, with what it had said.
    await drizzleOf(h.database)
      .update(agentRunners)
      .set({ heardAt: null })
      .where(eq(agentRunners.personId, id));
    await sendAs(restAgentMoveReadSchema, bearer(nell), "PUT", PREPARED, {
      ...nothing,
      stays: ["Old logs"],
    });
    const placed = async (settings: unknown) =>
      expect((await send(alice, "PATCH", agentPath("nell", "settings"), { settings })).status).toBe(
        200,
      );
    await placed({ runs: "hosted", driver: "claude-cloud" });
    expect(
      (await sendAs(restAgentMoveReadSchema, alice, "PUT", its, { to: "machine" })).move,
    ).toMatchObject({ stands: "ready", stays: ["Old logs"] });
    await placed({ runs: "machine", driver: "claude" });
    expect((await begins("machine", nell, id)).split("\n\n")[0]?.split("\n").slice(1)).toEqual([
      "You work on a machine now.",
      "What you said stays where it was:",
      "- Old logs",
    ]);
    await drizzleOf(h.database).delete(agentMoves).where(eq(agentMoves.personId, id));
    await reads();
  });

  it("tells what it brought where whoever asked is erased before it read that", async () => {
    const [{ id: danaId } = { id: "" }] = await drizzleOf(h.database)
      .update(people)
      .set({ role: "admin" })
      .where(eq(people.login, "dana"))
      .returning({ id: people.id });
    await ask("cloud", dana);
    await prepared({ brought: ["The notes: notes.md"] });
    await patch({ runs: "hosted", driver: "claude-cloud" });
    await drizzleOf(h.database)
      .update(people)
      .set({ role: "member", status: "deactivated", deactivatedAt: clock })
      .where(eq(people.id, danaId));
    expect(
      (await send(alice, "POST", `${REST_ROUTES.people}/${danaId}/erase`, { now: true })).status,
    ).toBe(200);
    expect(await begins("cloud")).toContain("What you brought:\n- The notes: notes.md");
    await reads();
  });

  it("reads nothing of the place it left before it read that, where it has nothing else to read", async () => {
    await goes("machine");
    await begins("machine");
    await reads();
    await ask();
    await prepared({});
    await goes("cloud");
    expect(await begins("cloud")).toContain("You work in your product's cloud now.");
    await goes("machine");
    expect(await begins("machine")).not.toContain("You work in");
    await reads();
  });

  it("keeps nothing of a move of an account that is erased, told of it or not", async () => {
    await goes("machine");
    await begins("machine");
    await reads();
    await ask();
    await prepared({ brought: ["The notes: notes.md"] });
    await goes("cloud");
    expect((await kept())?.owes).toMatchObject({ to: "cloud", from: "machine" });
    await drizzleOf(h.database)
      .update(people)
      .set({ status: "deactivated", deactivatedAt: clock })
      .where(eq(people.id, miraId));
    expect(
      (await send(alice, "POST", `${REST_ROUTES.people}/${miraId}/erase`, { now: true })).status,
    ).toBe(200);
    expect(await kept()).toBeUndefined();
  });
});
