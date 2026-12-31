import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  agentPath,
  HOSTED_MACHINE,
  type HostedDriver,
  REST_ROUTES,
  restAgentHostingSchema,
  restAgentMoveReadSchema,
  restAgentSchema,
  restAgentSecretSchema,
  restAgentSettingsSchema,
  restHostingSchema,
  restRunnerHeartbeatSchema,
  restRunnerLeaveSchema,
  restRunnerLeftSchema,
  restSessionsSchema,
  restSignalSchema,
  runnerLeftStateOf,
} from "@skillcdn/console/api";
import { ownRunnerModules } from "@skillcdn/console/runner";
import { and, eq } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import { drizzleOf } from "../db/client.js";
import { hostedAccounts, sayRole, takeRunnerLeft } from "../db/queries/hosting.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { agentHosted, agentRunners, agentSignals, sessions } from "../db/schema.js";
import { apiOf, bearer, boardOf, errorOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import {
  codexCloud,
  readingWhatIsHanded,
  signInsInMemory,
  whoseSignIn,
} from "../testing/hosted.js";
import type { HostedHost } from "./account.js";
import { createHostedAccounts, type HostedAccounts } from "./accounts.js";
import { inProcessFetch } from "./fetch.js";
import { createPlaces, createRoom, type Places } from "./places.js";
import type { ProductFound } from "./products.js";
import { createSends, type SendAccount } from "./sends.js";

// The accounts that run at the console (ADR-0380), over the console's own API and database and
// the package's own runner, with the product a stand-in that refuses what the real one refuses:
// who runs, who does not and what their page says of it; that a conversation goes on over the
// end of a process; and that of two processes one alone writes and hands on.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  live: true,
  feed: { heartbeatMs: 300, pollMs: 60_000 },
});
const { send, readAs, sendAs, makeAgent, commandOf } = apiOf(h);
const within = { timeout: 30_000, interval: 25 };
const root = mkdtempSync(join(tmpdir(), "console-accounts-"));

let alice: string;
let workspaceId: string;
const ids = new Map<string, string>();
const idOf = (handle: string): string => ids.get(handle) ?? "";
let open: { accounts: HostedAccounts; host: HostedHost }[] = [];

const role = (up: boolean) =>
  sayRole(h.database, {
    workspaceId,
    instance: randomUUID(),
    version: "0.9.0",
    now: new Date(),
    until: new Date(Date.now() + (up ? 3_600_000 : -1)),
  });
const set = (handle: string, settings: Record<string, unknown>) =>
  sendAs(restAgentSettingsSchema, alice, "PATCH", agentPath(handle, "settings"), { settings });
const hostingOf = (handle: string) =>
  readAs(restAgentHostingSchema, alice, agentPath(handle, "hosting"));
const agentOf = (handle: string) => readAs(restAgentSchema, alice, agentPath(handle));
const tell = (handle: string, text: string) =>
  sendAs(restSignalSchema, alice, "POST", agentPath(handle, "signals"), { kind: "tell", text });
const runnerSessions = (handle: string) =>
  drizzleOf(h.database)
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.personId, idOf(handle)), eq(sessions.madeFor, "runner")));

/** Where the product works, as an account's settings name it: none begins before they do (ADR-0392). */
const PLACE = { environment: "env-desk" };
const product = codexCloud({ environments: [PLACE.environment] });
const handed = readingWhatIsHanded((_handed, ...as) => product.spawn(...as));
const signIns = signInsInMemory();
const lines: string[] = [];
let volumes = 0;

const accountOf = (handle: string, driver: HostedDriver = "codex-cloud"): SendAccount => ({
  personId: idOf(handle),
  workspace: "console",
  driver,
});
/** Every word the product was handed for an account, by the thread it stands in. */
const threadsOf = (handle: string): string[][] => {
  const its = new Set(
    handed.calls
      .filter((call) => whoseSignIn(call, "codex-cloud") === idOf(handle))
      .map((call) => call.folder),
  );
  const threads = new Map<string, string[]>();
  for (const [index, call] of handed.calls.entries()) {
    if (its.has(call.folder) && call.args[0] === "exec") {
      const input = product.calls[index]?.input ?? "";
      const at = [...product.threads.values()].find((one) =>
        one.turns.some((turn) => turn.text === input),
      );
      if (at !== undefined) {
        threads.set(at.id, [...(threads.get(at.id) ?? []), input]);
      }
    }
  }
  return [...threads.values()];
};

/** A process of the role: its accounts, over a volume of its own. */
async function process_(
  over: Partial<HostedHost> & { found?: ProductFound; places?: Places } = {},
) {
  volumes += 1;
  const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });
  const sends = createSends({
    dir: join(root, `volume-${volumes}`),
    places: over.places ?? createPlaces({ atOnce: 8, aWorkspace: 4 }),
    spawn: handed.spawn,
    logger,
    lookEveryMs: 20,
    waitSaidAfterMs: 50,
  });
  await sends.begin();
  const host: HostedHost = {
    instance: randomUUID(),
    products: {
      find: async () => over.found ?? { ok: true, command: "/products/codex", version: "0.180.0" },
      still: async () => true,
      close: () => undefined,
    },
    sends,
    linkRoom: createRoom({ atOnce: 8, aWorkspace: 4 }),
    modules: ownRunnerModules({ user: "runner" }),
    wakes: {
      fetch: () => Promise.reject(new Error("no messenger here")),
      socket: () => {
        throw new Error("no messenger here");
      },
    },
    elsewhere: () => Promise.reject(new Error("no other console here")),
    clock: { now: () => new Date() },
    random: Math.random,
    timing: { heartbeatMs: 200, batchMs: 30, groupWindowMs: 30, reconnectMs: 50 },
    extendEveryMs: 100,
    ...over,
  };
  const accounts = createHostedAccounts({
    place: {
      key: "console",
      database: h.database,
      origin: h.origin,
      fetch: inProcessFetch(async (request) => h.app.fetch(request)),
      signIns: {
        keeper: signIns.keeper,
        ends: () => Promise.resolve(),
        out: () => Promise.resolve(),
      },
      secrets: createSecrets("a secret for tests, long enough to be one"),
      logger,
    },
    host,
    signedIn: async (rows) =>
      new Set(
        rows
          .filter((row) => signIns.of(accountOf(row.person.handle ?? "")) !== undefined)
          .map((row) => row.person.id),
      ),
    heardForMs: 1000,
    againAfterMs: 50,
  });
  const one = { accounts, host };
  open.push(one);
  return one;
}
const ALL = { all: true, room: true };
const QUIET = { all: false, room: true };
const end = async (one: { accounts: HostedAccounts; host: HostedHost }) => {
  open = open.filter((other) => other !== one);
  await one.accounts.close(false);
  await one.host.sends.close();
};

beforeAll(async () => {
  alice = await h.signIn("alice");
  workspaceId = (await ensureWorkspace(h.database, { name: "Acme", now: new Date() })).id;
  await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
  for (const [handle, name] of [
    ["mira", "Mira"],
    ["noor", "Noor"],
    ["otto", "Otto"],
    ["pia", "Pia"],
    ["quin", "Quin"],
    ["rosa", "Rosa"],
    ["remy", "Remy"],
  ] as const) {
    // Two of them have a sign-in at the git host as well: one looks at its own sessions with it,
    // and one has a machine of its own.
    const login = handle === "mira" ? "carol" : handle === "remy" ? "dana" : `${handle}-agent`;
    ids.set(handle, await makeAgent(alice, { login, handle, name }));
  }
});
afterEach(async () => {
  for (const one of [...open]) {
    await end(one);
  }
  for (const handle of ids.keys()) {
    await set(handle, { runs: null });
  }
});
afterAll(() => {
  for (let index = 1; index <= volumes; index += 1) {
    chmodSync(join(root, `volume-${index}`), 0o700);
  }
  rmSync(root, { recursive: true, force: true });
});

describe("an account whose settings say that it runs at the console", () => {
  it("is not sent there where no role is, and stays there where the role is gone since", async () => {
    await role(false);
    const refused = await send(alice, "PATCH", agentPath("mira", "settings"), {
      settings: { runs: "hosted" },
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("agent.no_hosting");
    await role(true);
    await set("mira", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    await role(false);
    await set("mira", { runs: "hosted", conversation: "continuous" });
    expect(await hostingOf("mira")).toMatchObject({ up: false, hosted: true });
    expect(await readAs(restHostingSchema, alice, REST_ROUTES.workspaceHosting)).toMatchObject({
      up: false,
      version: "0.9.0",
      accounts: 1,
    });
    // How many run there is an administrator's to read, and how one stands its supervisors'.
    const bob = await h.signIn("bob");
    expect(
      (await h.request(REST_ROUTES.workspaceHosting, { headers: { cookie: bob } })).status,
    ).toBe(403);
    expect((await h.request(REST_ROUTES.workspaceHosting)).status).toBe(401);
    expect(
      (await h.request(agentPath("mira", "hosting"), { headers: { cookie: bob } })).status,
    ).toBe(403);
    await role(true);
  });

  it("waits, and its page says why: no sign-in, a product of a machine's, a command that is not there", async () => {
    await set("mira", { runs: "hosted", driver: "codex" });
    const one = await process_();
    expect(await one.accounts.look(ALL)).toEqual({ accounts: 1, listens: false });
    expect((await hostingOf("mira")).waits).toBe("driver");
    await set("mira", { driver: "codex-cloud", cloud: PLACE });
    await one.accounts.look(ALL);
    expect((await hostingOf("mira")).waits).toBe("sign_in");
    expect(one.accounts.running()).toBe(0);
    expect(await runnerSessions("mira")).toEqual([]);

    signIns.link(accountOf("mira"));
    // A product that is not told where begins somewhere by itself, and stays there: none is begun.
    await set("mira", { cloud: null });
    await one.accounts.look(ALL);
    expect((await hostingOf("mira")).waits).toBe("place");
    expect(one.accounts.running()).toBe(0);
    await set("mira", { cloud: PLACE });
    await end(one);
    const missing = await process_({ found: { ok: false, why: "network" } });
    await missing.accounts.look(ALL);
    await expect.poll(() => missing.accounts.running(), within).toBe(0);
    await missing.accounts.look(ALL);
    expect((await hostingOf("mira")).waits).toBe("network");
    // Where the process runs as many as it does, whoever is to begin waits for its turn.
    await missing.accounts.look({ all: true, room: false });
    signIns.unlink(accountOf("mira"));
  });

  it("waits for a session where its product works in one that a person made, and says so again once that is taken out", async () => {
    const quin = accountOf("quin", "claude-cloud");
    signIns.link(quin);
    signIns.link(accountOf("quin"));
    await set("quin", { runs: "hosted", driver: "claude-cloud" });
    const one = await process_();
    await one.accounts.look(ALL);
    expect((await hostingOf("quin")).waits).toBe("place");
    // It never began: it is being set up, and an administrator is told of none that stands still.
    const waiting = async () =>
      (await readAs(restHostingSchema, alice, REST_ROUTES.workspaceHosting)).waiting;
    const others = await waiting();
    expect(one.accounts.running()).toBe(0);
    await set("quin", { cloud: { session: "cse_01ABCDEFGHJKLMNPQRSTUVW2" } });
    await one.accounts.look(ALL);
    expect(one.accounts.running()).toBe(1);
    await expect.poll(async () => (await hostingOf("quin")).waits, within).toBeNull();
    await expect.poll(async () => (await agentOf("quin")).state?.state, within).toBe("running");
    // Taken out while it runs, it is let go of.
    await set("quin", { cloud: null });
    await one.accounts.look(ALL);
    await expect.poll(() => one.accounts.running(), within).toBe(0);
    await one.accounts.look(ALL);
    expect((await hostingOf("quin")).waits).toBe("place");
    expect(await waiting()).toBe(others + 1);
  });

  it("is let go of at the next look once its sign-in is taken back, and waits for one", async () => {
    signIns.link(accountOf("quin"));
    await set("quin", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const one = await process_();
    await one.accounts.look(ALL);
    expect(one.accounts.running()).toBe(1);
    await expect.poll(async () => (await agentOf("quin")).state?.state, within).toBe("running");
    signIns.unlink(accountOf("quin"));
    await one.accounts.look(ALL);
    await expect.poll(() => one.accounts.running(), within).toBe(0);
    await one.accounts.look(ALL);
    expect((await hostingOf("quin")).waits).toBe("sign_in");
  });

  it("runs with its own sign-in, says that it is at the console, and goes on in one conversation over the end of a process", async () => {
    signIns.link(accountOf("mira"));
    await set("mira", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const first = await process_();
    await first.accounts.look(ALL);
    await expect.poll(async () => (await agentOf("mira")).state?.state, within).toBe("running");
    const agent = await agentOf("mira");
    expect(agent.runner?.machine).toEqual(HOSTED_MACHINE);
    expect(agent.runner?.product).toMatchObject({ driver: "codex-cloud", tried: true });
    expect(await hostingOf("mira")).toEqual({
      up: true,
      hosted: true,
      waits: null,
      restingAt: null,
      queuedAt: null,
    });
    // The console's first message to a new account, and what a supervisor tells it.
    await expect.poll(() => threadsOf("mira").flat().length, within).toBe(1);
    await tell("mira", "Hold the release.");
    await expect
      .poll(() => threadsOf("mira").flat().join("\n"), within)
      .toContain("Hold the release.");
    await expect.poll(async () => (await agentOf("mira")).runner?.delivered, within).toBe(2);
    expect(await runnerSessions("mira")).toHaveLength(1);
    await end(first);
    expect(await runnerSessions("mira")).toEqual([]);

    // Told while no process is there; the next one hands it over, and nothing of before twice.
    await tell("mira", "The release may go.");
    const second = await process_();
    await second.accounts.look(QUIET);
    await expect
      .poll(() => threadsOf("mira").flat().join("\n"), within)
      .toContain("The release may go.");
    expect(threadsOf("mira")).toHaveLength(1);
    const words = threadsOf("mira").flat().join("\n");
    expect(words.split("Hold the release.")).toHaveLength(2);
    expect(words.split("The release may go.")).toHaveLength(2);
    // The secret of its session stands in no line of the log, and no word of a sign-in.
    expect(lines.join("\n")).not.toMatch(/cns_a_|invented-/);
  });

  it("is heard from, and let go of at once, while every call of it waits for its place", async () => {
    // Every place is another account's, in a turn that lasts.
    const waiting: AbortSignal[] = [];
    const places: Places = {
      take: ({ signal }) =>
        new Promise((resolve) => {
          waiting.push(signal);
          signal.addEventListener("abort", () => resolve(undefined), { once: true });
        }),
    };
    signIns.link(accountOf("rosa", "claude-cloud"));
    signIns.link(accountOf("rosa"));
    await set("rosa", {
      runs: "hosted",
      driver: "claude-cloud",
      cloud: { session: "cse_01ABCDEFGHJKLMNPQRSTUVW2" },
    });
    const one = await process_({ places });
    await one.accounts.look(ALL);
    await expect.poll(async () => (await agentOf("rosa")).state?.state, within).toBe("running");
    // It asked its product until when the sign-in is good, and waits with nothing for that.
    await expect.poll(() => waiting.length, within).toBeGreaterThan(0);
    const heard = (await agentOf("rosa")).state?.heardAt;
    await expect.poll(async () => (await agentOf("rosa")).state?.heardAt, within).not.toBe(heard);
    await one.accounts.close(false);
    // Nothing of it stands in the line any more, before the calls themselves are ended.
    await expect
      .poll(() => one.host.sends.busy(accountOf("rosa", "claude-cloud")), within)
      .toBe(false);
  });

  it("is let go of in a quiet workspace, and begun again as something waits for it", async () => {
    signIns.link(accountOf("noor"));
    await set("noor", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(async () => (await agentOf("noor")).runner?.delivered, within).toBe(1);
    await expect.poll(() => one.host.sends.busy(accountOf("noor")), within).toBe(false);
    // One whose call is under way still is not let go of, however quiet the workspace is; the
    // call of an account of the same id in another workspace is none of its own.
    const calling = vi.spyOn(one.host.sends, "busy");
    calling.mockImplementation(
      ({ workspace, personId }) => workspace === "console" && personId === idOf("noor"),
    );
    const waitsForNothing = async () => {
      const row = (await hostedAccounts(h.database)).find((of) => of.person.id === idOf("noor"));
      return row !== undefined && !row.waiting && !row.unfinished && row.wake.length === 0;
    };
    await expect.poll(waitsForNothing, within).toBe(true);
    const letGo = () =>
      lines.filter((line) => line.includes("is let go of") && line.includes(idOf("noor"))).length;
    await one.accounts.look(QUIET);
    expect(letGo()).toBe(0);
    calling.mockImplementation(({ workspace }) => workspace !== "console");
    await expect
      .poll(async () => {
        await one.accounts.look(QUIET);
        return one.accounts.running();
      }, within)
      .toBe(0);
    expect((await hostingOf("noor")).restingAt).not.toBeNull();
    expect(await runnerSessions("noor")).toEqual([]);
    // Looked at again it rests on, since the moment it began to.
    const since = (await hostingOf("noor")).restingAt;
    await one.accounts.look(QUIET);
    expect(one.accounts.running()).toBe(0);
    expect((await hostingOf("noor")).restingAt).toBe(since);
    await tell("noor", "Wake up, please.");
    await one.accounts.look(QUIET);
    expect(one.accounts.running()).toBe(1);
    await expect.poll(() => threadsOf("noor").flat().join("\n"), within).toContain("Wake up");
    expect((await hostingOf("noor")).restingAt).toBeNull();
  });

  it("is let go of as its settings say a machine again, and waits while one on a machine is heard", async () => {
    signIns.link(accountOf("otto"));
    await set("otto", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(async () => (await agentOf("otto")).state?.state, within).toBe("running");
    await set("otto", { runs: "machine" });
    await expect.poll(() => one.accounts.running(), within).toBe(0);
    await one.accounts.look(ALL);
    expect(await hostingOf("otto")).toMatchObject({ hosted: false, waits: null });
    expect(await runnerSessions("otto")).toEqual([]);

    await drizzleOf(h.database)
      .update(agentRunners)
      .set({ machine: { name: "mac-mini", os: "Darwin", user: "otto" }, heardAt: new Date() })
      .where(eq(agentRunners.personId, idOf("otto")));
    await set("otto", { runs: "hosted" });
    await one.accounts.look(ALL);
    expect((await hostingOf("otto")).waits).toBe("machine");
    expect(one.accounts.running()).toBe(0);
    // Quiet for as long as one that runs never is: the console takes over.
    await expect
      .poll(async () => {
        await one.accounts.look(ALL);
        return one.accounts.running();
      }, within)
      .toBe(1);
  });

  it("is one process's alone: the one before writes nothing more, opens nothing more and ends", async () => {
    signIns.link(accountOf("pia"));
    await set("pia", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const before = await process_();
    await before.accounts.look(ALL);
    await expect.poll(async () => (await agentOf("pia")).runner?.delivered, within).toBe(1);
    // One that lost the lock and does not know it: another begins beside it.
    const after = await process_();
    await after.accounts.look(ALL);
    await expect.poll(() => before.accounts.running(), within).toBe(0);
    const [row] = await drizzleOf(h.database)
      .select()
      .from(agentHosted)
      .where(eq(agentHosted.personId, idOf("pia")));
    expect(row?.heldBy).toBe(after.host.instance);
    expect(await runnerSessions("pia")).toHaveLength(1);
    await tell("pia", "Only once, please.");
    await expect.poll(() => threadsOf("pia").flat().join("\n"), within).toContain("Only once");
    expect(threadsOf("pia").flat().join("\n").split("Only once, please.")).toHaveLength(2);
  });

  it("is not begun with once its run was asked to end, and ends without waiting, while its product's command is fetched", async () => {
    signIns.link(accountOf("otto"));
    await set("otto", { runs: "hosted", driver: "codex-cloud" });
    const there: ProductFound = { ok: true, command: "/products/codex", version: "0.180.0" };
    // Before the run is signed in, and with its session made: where its settings are read.
    for (const fetchedAt of [1, 2]) {
      let asked = 0;
      let arrives = (_found: ProductFound): void => undefined;
      const one = await process_({
        products: {
          find: () => {
            asked += 1;
            return asked < fetchedAt
              ? Promise.resolve(there)
              : new Promise((resolve) => {
                  arrives = resolve;
                });
          },
          still: async () => true,
          close: () => undefined,
        },
      });
      await one.accounts.look(ALL);
      await expect.poll(() => asked, within).toBe(fetchedAt);
      expect(await runnerSessions("otto")).toHaveLength(fetchedAt - 1);
      const calls = handed.calls.length;
      await one.accounts.close(false);
      expect(one.accounts.running()).toBe(0);
      arrives(there);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await runnerSessions("otto")).toEqual([]);
      expect(handed.calls).toHaveLength(calls);
      const rows = await drizzleOf(h.database)
        .select({ heldBy: agentHosted.heldBy, waits: agentHosted.waits })
        .from(agentHosted)
        .where(eq(agentHosted.personId, idOf("otto")));
      expect(rows.some((row) => row.heldBy === one.host.instance)).toBe(fetchedAt === 2);
      expect(rows.every((row) => row.waits === null)).toBe(true);
    }
  });

  it("runs no command that is not as it was found: it is found again first, and the message goes once it is good", async () => {
    signIns.link(accountOf("noor"));
    await set("noor", { runs: "hosted", driver: "codex-cloud" });
    let still = true;
    let found: ProductFound = { ok: true, command: "/products/codex", version: "0.180.0" };
    let finds = 0;
    const one = await process_({
      products: {
        find: async () => {
          finds += 1;
          still = found.ok;
          return found;
        },
        still: async () => still,
        close: () => undefined,
      },
    });
    const its = () =>
      handed.calls.filter(
        (call) => call.args[0] === "exec" && whoseSignIn(call, "codex-cloud") === idOf("noor"),
      ).length;
    await one.accounts.look(ALL);
    await tell("noor", "Before it was changed.");
    await expect
      .poll(() => threadsOf("noor").flat().join("\n"), within)
      .toContain("Before it was changed.");
    // Fetched again, or found good: the same run goes on, and the message is handed over once.
    const [asked, calls] = [finds, its()];
    still = false;
    await tell("noor", "After it was fetched again.");
    await expect
      .poll(() => threadsOf("noor").flat().join("\n"), within)
      .toContain("After it was fetched again.");
    expect(finds).toBeGreaterThan(asked);
    expect(its()).toBe(calls + 1);
    // Another than was published: nothing is run, and its page says why.
    still = false;
    found = { ok: false, why: "changed" };
    await tell("noor", "Once it is mended.");
    await expect.poll(async () => (await hostingOf("noor")).waits, within).toBe("changed");
    expect(its()).toBe(calls + 1);
    found = { ok: true, command: "/products/codex", version: "0.180.0" };
    await expect
      .poll(async () => {
        await one.accounts.look(ALL);
        return threadsOf("noor").flat().join("\n");
      }, within)
      .toContain("Once it is mended.");
    expect(threadsOf("noor").flat().join("\n").split("Once it is mended.")).toHaveLength(2);
  });

  it("is not begun with once its run was asked to end while what its machine left is looked for", async () => {
    signIns.link(accountOf("mira"));
    await set("mira", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const found: ProductFound = {
      ok: true,
      command: "/products/codex",
      version: "0.180.0",
    };
    let finds = 0;
    let over = false;
    const one = await process_({
      products: {
        find: async () => {
          finds += 1;
          if (finds === 2) {
            // The run goes on from here to the database, and is asked to end before that answers.
            setImmediate(async () => {
              await one.accounts.close(false);
              over = true;
            });
          }
          return found;
        },
        still: async () => true,
        close: () => undefined,
      },
    });
    await one.accounts.look(ALL);
    await expect.poll(() => over, within).toBe(true);
    expect(one.accounts.running()).toBe(0);
    expect(await runnerSessions("mira")).toEqual([]);
  });

  it("is signed in as itself for the run alone: no list of its sessions holds that one", async () => {
    signIns.link(accountOf("mira"));
    const mira = await h.signIn("carol");
    const listed = async () => (await readAs(restSessionsSchema, mira, REST_ROUTES.sessions)).items;
    const before = (await listed()).length;
    await set("mira", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(async () => (await runnerSessions("mira")).length, within).toBe(1);
    expect(await listed()).toHaveLength(before);
    // Ended on every device but this one, the account goes on at the console: that session is no
    // device of its, and ends with its run.
    await send(mira, "DELETE", `${REST_ROUTES.sessions}/others`);
    expect(await runnerSessions("mira")).toHaveLength(1);
  });
});

describe("an account that moves between a machine and the console (ADR-0392)", () => {
  const MACHINE = { name: "mac-mini", os: "Darwin 24.1.0", user: "remy" };
  const LEFT = agentPath("me", "runner", "left");
  let command: string;
  beforeAll(async () => {
    command = await commandOf(await h.signIn("dana"));
  });
  /** What the runner on Remy's machine says of itself, how far its agent is in the signals among it. */
  const beat = (delivered: number) =>
    sendAs(restRunnerHeartbeatSchema, bearer(command), "PUT", agentPath("me", "runner"), {
      state: "running",
      reason: "started",
      delivered,
      session: null,
      machine: MACHINE,
      runner: "0.9.0",
      product: { driver: "codex", name: "Codex", version: "0.180.0", tried: true },
      offers: { models: [], efforts: [], steer: true, images: true, resume: true },
      running: { model: null, effort: null },
      sources: [],
      usage: [],
      reasonAt: new Date().toISOString(),
      signIn: null,
    });
  const leave = async (state: Record<string, unknown> | null, machine = MACHINE) =>
    (
      await sendAs(restRunnerLeaveSchema, bearer(command), "PUT", LEFT, {
        machine,
        state,
        kept: state === null ? {} : { slack: [["carried:C0OPS:1", "said"]] },
      })
    ).taken;
  const left = () => readAs(restRunnerLeftSchema, bearer(command), LEFT);
  const words = () => threadsOf("remy").flat().join("\n");
  const times = (text: string) => words().split(text).length - 1;

  it("goes on at the console from what its machine left, and back on the machine from what the console's own left: every message once", async () => {
    signIns.link(accountOf("remy"));
    // On its machine: it read the console's first message, and was handed one it did not read.
    await tell("remy", "Handed over on the machine, and not read.");
    await beat(2);
    // Nothing stands at the console that a runner on a machine would begin from.
    expect(await left()).toEqual({ held: false, state: null, kept: {}, behind: null });
    expect(await leave({ delivered: 2, driver: "codex" })).toBe(false);

    await set("remy", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    await tell("remy", "Said while it moves.");
    const one = await process_();
    await one.accounts.look(ALL);
    expect((await hostingOf("remy")).waits).toBe("machine");
    // Another machine's word of it is none: that one was not the last to run the account.
    expect(await leave({ delivered: 1 }, { ...MACHINE, name: "old-mini" })).toBe(false);
    expect(await leave({ delivered: 2, driver: "codex", conversation: "local-1", kept: [2] })).toBe(
      true,
    );
    // The machine let go: nobody waits until it is quiet for long enough.
    await one.accounts.look(ALL);
    expect(one.accounts.running()).toBe(1);
    await expect.poll(() => times("Said while it moves."), within).toBe(1);
    await expect.poll(async () => (await agentOf("remy")).runner?.delivered, within).toBe(3);
    expect(times("Handed over on the machine, and not read.")).toBe(1);
    // What it had read is not told to it again, and nothing went to the machine's conversation.
    expect(threadsOf("remy")).toHaveLength(1);
    expect(await left()).toMatchObject({ held: true });
    // Once the console's own has the account, what a machine leaves is of before.
    expect(await leave({ delivered: 2 })).toBe(false);

    await tell("remy", "Said before it moves back.");
    await expect.poll(() => times("Said before it moves back."), within).toBe(1);
    await expect.poll(async () => (await agentOf("remy")).runner?.delivered, within).toBe(4);
    await set("remy", { runs: "machine", driver: "codex" });
    await tell("remy", "Said as it moves back.");
    await expect.poll(async () => (await left()).held, within).toBe(false);
    await one.accounts.look(ALL);
    expect(one.accounts.running()).toBe(0);
    const back = await left();
    // Whoever runs it next hands over the last message exactly where the console's own did not.
    const state = runnerLeftStateOf(back.state);
    expect((state?.delivered ?? 0) - (state?.kept?.length ?? 0)).toBe(
      4 + times("Said as it moves back."),
    );
    expect(state?.driver).toBe("codex-cloud");
    expect(back.kept.slack).toEqual([["carried:C0OPS:1", "said"]]);
    // Heard of again, the machine went on from it, and what stands here is of before.
    await beat(5);
    expect(await left()).toEqual({ held: false, state: null, kept: {}, behind: null });
    expect(times("Handed over on the machine, and not read.")).toBe(1);
  });

  it("begins from the console's record where a machine left nothing, and never from a run of before", async () => {
    await tell("remy", "Read on the machine that went away.");
    await beat(6);
    await drizzleOf(h.database)
      .update(agentRunners)
      .set({ heardAt: new Date(Date.now() - 60_000) })
      .where(eq(agentRunners.personId, idOf("remy")));
    await tell("remy", "Said since.");
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(() => times("Said since."), within).toBe(1);
    await expect.poll(async () => (await agentOf("remy")).runner?.delivered, within).toBe(7);
    expect(times("Read on the machine that went away.")).toBe(0);
    expect(times("Said before it moves back.")).toBe(1);
  });

  /**
   * The machine was last heard so long ago that nothing waits for it any more, and what the
   * console's own left it is of longer ago still.
   */
  const silent = async () => {
    const db = drizzleOf(h.database);
    await db
      .update(agentRunners)
      .set({ heardAt: new Date(Date.now() - 60_000) })
      .where(eq(agentRunners.personId, idOf("remy")));
    await db
      .update(agentHosted)
      .set({ leftAt: new Date(Date.now() - 120_000) })
      .where(eq(agentHosted.personId, idOf("remy")));
  };
  const delivered = async () => (await agentOf("remy")).runner?.delivered;
  const latest = async () =>
    (
      await drizzleOf(h.database)
        .select({ number: agentSignals.number })
        .from(agentSignals)
        .where(eq(agentSignals.personId, idOf("remy")))
    ).length;
  const back = async () => {
    await set("remy", { runs: "machine", driver: "codex" });
    await expect.poll(async () => (await left()).held, within).toBe(false);
  };

  it("is handed what a machine that went away had put by, once that is back, and all of it once", async () => {
    await back();
    const from = await latest();
    await tell("remy", "Put by on the machine, and never read.");
    await tell("remy", "At work with this as the power went.");
    await beat(from + 2);
    await silent();
    await tell("remy", "Said while the machine is off.");
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(() => times("Said while the machine is off."), within).toBe(1);
    await expect.poll(delivered, within).toBe(from + 3);
    expect(times("Put by on the machine, and never read.")).toBe(0);
    // Its own file says more than the console heard of it: what came after is the console's.
    const file = {
      delivered: from + 3,
      driver: "codex",
      conversation: "local-1",
      kept: [from + 1, from + 3],
      atWork: {
        since: Date.now() - 120_000,
        seen: Date.now() - 61_000,
        session: "0194-abc",
        turn: true,
        signals: [from + 2],
      },
    };
    // Another machine's is of before still.
    expect(await leave(file, { ...MACHINE, name: "old-mini" })).toBe(false);
    expect(await leave(file)).toBe(true);
    await expect
      .poll(async () => {
        await one.accounts.look(ALL);
        return [
          times("Put by on the machine, and never read."),
          times("At work with this as the power went."),
        ];
      }, within)
      .toEqual([1, 1]);
    expect(times("Said while the machine is off.")).toBe(1);
    // Left once: a file of it that comes again is of before.
    expect(await leave(file)).toBe(false);
    await end(one);
    const next = await process_();
    await next.accounts.look(ALL);
    await tell("remy", "And on it goes.");
    await expect.poll(() => times("And on it goes."), within).toBe(1);
    expect(times("Put by on the machine, and never read.")).toBe(1);
    expect(times("At work with this as the power went.")).toBe(1);
  });

  it("is the console's own while that one has it: a machine that slept through the move is handed nothing and stops nobody, and what its messenger handed it alone is not lost", async () => {
    await back();
    await beat(await latest());
    await silent();
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const one = await process_();
    await one.accounts.look(ALL);
    await tell("remy", "The console's own answers this.");
    await expect.poll(() => times("The console's own answers this."), within).toBe(1);
    const sent = await latest();
    await expect.poll(delivered, within).toBe(sent);
    const revision = (await readAs(restAgentSettingsSchema, alice, agentPath("remy", "settings")))
      .revision;

    // It wakes: it says that it runs, asks for its signals from where it was, and raises what
    // its messenger hands the first connection it finds.
    expect(await beat(0)).toMatchObject({
      settingsRevision: revision,
      delivered: sent,
      elsewhere: true,
    });
    expect((await agentOf("remy")).runner?.machine).toEqual(HOSTED_MACHINE);
    const stream = await h.request(`${agentPath("me", "signals", "stream")}?after=0`, {
      headers: bearer(command),
    });
    expect(stream.status).toBe(200);
    expect(await stream.text()).not.toContain("The console's own answers this.");
    const wake = await send(bearer(command), "POST", agentPath("me", "signals"), {
      kind: "wake",
      source: "messenger",
      key: "slack:C0OPS:1",
      text: "Handed to the machine alone.",
    });
    expect(wake.status).toBe(201);
    await expect.poll(() => times("Handed to the machine alone."), within).toBe(1);
    expect(await latest()).toBe(sent + 1);

    // It ends for the settings, and leaves a state of before: nothing of it is taken over what
    // the console's own went on to, which was not let go of meanwhile.
    expect(await leave({ delivered: sent - 1, driver: "codex", conversation: "local-1" })).toBe(
      true,
    );
    await one.accounts.look(ALL);
    expect(one.accounts.running()).toBe(1);
    expect((await hostingOf("remy")).waits).toBeNull();
    await tell("remy", "And this one too.");
    await expect.poll(() => times("And this one too."), within).toBe(1);
    expect(times("The console's own answers this.")).toBe(1);
    // In the conversation it was in all along.
    expect(
      threadsOf("remy").filter((thread) => thread.join("\n").includes("The console's own answers"))
        .length,
    ).toBe(1);
    const at = threadsOf("remy").find((thread) =>
      thread.join("\n").includes("The console's own answers"),
    );
    expect(at?.join("\n")).toContain("And this one too.");
  });

  it("takes what a machine left by whichever clock says it, and hears no more of a machine that let go", async () => {
    await back();
    const from = await latest();
    await tell("remy", "Kept, and left by a clock that is behind.");
    await beat(from + 1);
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    // Two processes of the console answer, and the clock of one is behind the other's.
    expect(
      await takeRunnerLeft(h.database, {
        personId: idOf("remy"),
        machine: MACHINE,
        state: { delivered: from + 1, driver: "codex", kept: [from + 1] },
        kept: {},
        now: new Date(Date.now() - 5000),
      }),
    ).toBe(true);
    // A heartbeat that was on its way as the machine let go is no word of one that runs.
    await beat(from + 1);
    const one = await process_();
    await one.accounts.look(ALL);
    expect(one.accounts.running()).toBe(1);
    await expect.poll(() => times("Kept, and left by a clock that is behind."), within).toBe(1);
  });

  it("tells the machine it comes back to what that one alone had put by, where it was never left", async () => {
    await back();
    const from = await latest();
    await tell("remy", "Put by there, before it went away.");
    await beat(from + 1);
    await silent();
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(async () => (await agentOf("remy")).state?.state, within).toBe("running");
    await tell("remy", "The console's own takes this one.");
    await expect.poll(() => times("The console's own takes this one."), within).toBe(1);
    await expect.poll(delivered, within).toBe(from + 2);
    await back();
    expect(await left()).toMatchObject({
      held: false,
      behind: { machine: MACHINE, after: from + 1 },
    });
    expect((await left()).state?.kept ?? []).not.toContain(from + 1);
  });

  it("goes on from what its machine leaves at its next move, whatever the console began without at one before", async () => {
    // As the test before leaves it: back at the machine, which was away at that move.
    await beat(await latest());
    expect(await left()).toEqual({ held: false, state: null, kept: {}, behind: null });
    const from = await latest();
    await tell("remy", "Kept under a usage limit on the machine.");
    await tell("remy", "Answered on the machine.");
    await beat(from + 2);
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const file = { delivered: from + 2, driver: "codex", conversation: "local-2" };
    expect(await leave({ ...file, kept: [from + 1] })).toBe(true);
    const [row] = await drizzleOf(h.database)
      .select({ state: agentHosted.state, kept: agentHosted.kept, behind: agentHosted.behind })
      .from(agentHosted)
      .where(eq(agentHosted.personId, idOf("remy")));
    expect(row).toEqual({
      state: { ...file, kept: [from + 1] },
      kept: { slack: [["carried:C0OPS:1", "said"]] },
      behind: null,
    });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(() => times("Kept under a usage limit on the machine."), within).toBe(1);
    await expect.poll(delivered, within).toBe(from + 2);
    expect(times("Answered on the machine.")).toBe(0);
  });

  it("has a machine that slept through two moves ask for what was left first: nothing it says before is taken, and nothing is sent to it again", async () => {
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const one = await process_();
    await one.accounts.look(ALL);
    await tell("remy", "Answered while the machine slept.");
    await expect.poll(() => times("Answered while the machine slept."), within).toBe(1);
    const sent = await latest();
    await expect.poll(delivered, within).toBe(sent);
    await set("remy", { runs: "machine", driver: "codex" });
    await expect.poll(async () => (await runnerSessions("remy")).length, within).toBe(0);

    // The settings are a machine's as they were, and it goes on from where it was.
    for (let again = 0; again < 2; again += 1) {
      expect(await beat(sent - 1)).toMatchObject({ delivered: sent, elsewhere: true });
      const stream = await h.request(`${agentPath("me", "signals", "stream")}?after=${sent - 1}`, {
        headers: bearer(command),
      });
      expect(await stream.text()).not.toContain("Answered while the machine slept.");
    }
    expect((await agentOf("remy")).runner?.machine).toEqual(HOSTED_MACHINE);

    // It asks, and once more where it was cut before it wrote that down; then it is the one.
    const stood = await left();
    expect(stood).toMatchObject({ held: false, state: { delivered: sent, driver: "codex-cloud" } });
    expect(await left()).toEqual(stood);
    expect(await agentOf("remy")).toMatchObject({
      runner: { machine: null },
      place: { works: "machine", runner: "machine" },
    });
    expect(await beat(sent)).not.toHaveProperty("elsewhere");
    expect((await agentOf("remy")).runner?.machine).toEqual(MACHINE);
    expect(await left()).toEqual({ held: false, state: null, kept: {}, behind: null });
  });

  it("keeps what its machine left where that one leaves again before the console's own began", async () => {
    await beat(await latest());
    const from = await latest();
    await tell("remy", "Put by at the machine, and left.");
    await tell("remy", "Answered before it was left.");
    await beat(from + 2);
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const file = { delivered: from + 2, driver: "codex", conversation: "local-3" };
    expect(await leave({ ...file, kept: [from + 1] })).toBe(true);
    // Its command is started again: its file is without what the console took of it by now.
    expect(await leave(file)).toBe(true);
    expect(await leave(null)).toBe(true);
    expect(await left()).toEqual({
      held: false,
      state: { ...file, kept: [from + 1] },
      kept: { slack: [["carried:C0OPS:1", "said"]] },
      behind: null,
    });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(() => times("Put by at the machine, and left."), within).toBe(1);
    await expect.poll(delivered, within).toBe(from + 2);
    expect(times("Answered before it was left.")).toBe(0);
    await set("remy", { runs: "machine", driver: "codex" });
    await expect.poll(async () => (await left()).held, within).toBe(false);
  });

  it("begins with the word that it moved, ahead of what waited for it as it was moved at once (ADR-0412)", async () => {
    await back();
    await beat(await latest());
    const asked = { to: "cloud", driver: "codex-cloud" };
    await sendAs(restAgentMoveReadSchema, alice, "PUT", agentPath("remy", "move"), asked);
    await silent();
    await tell("remy", "Finish the fix you began this morning.");
    await set("remy", { runs: "hosted", driver: "codex-cloud" });
    const one = await process_();
    await one.accounts.look(ALL);
    await expect.poll(() => times("Finish the fix you began this morning."), within).toBe(1);
    const turn = threadsOf("remy")
      .flat()
      .find((said) => said.includes("Finish the fix you began"));
    expect(turn).toMatch(
      /You work in your product's cloud now\.\nYou were moved before you said that you are ready: what was not pushed is on your machine\.\n\n[^\n]+\nFinish the fix you began this morning\.$/,
    );
    expect(turn).not.toContain("--prepare");
    await expect.poll(delivered, within).toBe(await latest());
    expect(times("You work in your product's cloud now.")).toBe(1);
  });

  it("is left and taken by the account's own command alone, by what reads as one", async () => {
    const body = { machine: MACHINE, state: { delivered: 9 }, kept: {} };
    const browser = await send(await h.signIn("dana"), "PUT", LEFT, body);
    expect(browser.status).toBe(403);
    // A person has no runner, and nothing of one.
    expect((await send(alice, "PUT", LEFT, body)).status).toBe(404);
    expect((await send({}, "PUT", LEFT, body)).status).toBe(401);
    for (const wrong of [
      { ...body, state: { delivered: -1 } },
      { ...body, machine: null },
      { ...body, kept: { slack: [["a", "b", "c"]] } },
      { ...body, kept: { slack: [["a\u0000", "b"]] } },
      "words",
    ]) {
      const refused = await send(bearer(command), "PUT", LEFT, wrong);
      expect(refused.status, JSON.stringify(wrong)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
  });
});

describe("a message at the console whose turn has not come (ADR-0380)", () => {
  it("is said to wait, with since when, until its call begins, and is said so no more by a role that is gone", async () => {
    const places = createPlaces({ atOnce: 1, aWorkspace: 1 });
    const never = new AbortController().signal;
    const takes = () => places.take({ workspace: "another", long: false, signal: never });
    let release = await takes();
    signIns.link(accountOf("quin"));
    await set("quin", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const one = await process_({ places });
    await tell("quin", "Read the release notes.");
    const from = Date.now();
    await one.accounts.look(ALL);
    const queued = async () => (await hostingOf("quin")).queuedAt;
    await expect.poll(queued, within).not.toBeNull();
    expect(Date.parse((await queued()) ?? "")).toBeGreaterThan(from - 1000);
    expect(await hostingOf("quin")).toMatchObject({ waits: null, restingAt: null });
    expect(threadsOf("quin")).toEqual([]);
    await role(false);
    expect(await queued()).toBeNull();
    await role(true);
    release?.();
    await expect.poll(() => threadsOf("quin").flat().length, within).toBeGreaterThan(0);
    await expect.poll(queued, within).toBeNull();

    // One whose process ended while it waited is not said to wait by what that one wrote.
    release = await takes();
    await tell("quin", "And the changelog.");
    await expect.poll(queued, within).not.toBeNull();
    await end(one);
    expect(await queued()).toBeNull();
    release?.();
    signIns.unlink(accountOf("quin"));
  });
});

describe("an account at the console that is a member of another one (ADR-0394)", () => {
  const OTHER = "https://other.example:8443";
  const NAME = "console.other.example_8443";
  const TOKEN = "b".repeat(32);

  it("is there while its workspace is quiet, and asks that console with its own sign-in and nothing of this one's", async () => {
    const itself = await commandOf(await h.signIn("carol"));
    const put = (name: string, body: unknown, ...of: readonly string[]) =>
      h.request(agentPath("me", "secrets", name, ...of), {
        method: "PUT",
        headers: { ...bearer(itself), "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const secret = (body: unknown, ...of: readonly string[]) => put(NAME, body, ...of);
    signIns.link(accountOf("mira"));
    await set("mira", { runs: "hosted", driver: "codex-cloud", cloud: PLACE });
    const asked: { readonly url: string; readonly headers: Headers }[] = [];
    const one = await process_({
      elsewhere: async (url, init) => {
        asked.push({ url, headers: new Headers(init?.headers) });
        return new Response(JSON.stringify({ error: { code: "auth.required", message: "No." } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      },
      timing: {
        heartbeatMs: 200,
        batchMs: 30,
        groupWindowMs: 30,
        reconnectMs: 50,
        consolesMs: 40,
      },
    });
    // Once it was told what waited for it, nothing keeps it there.
    await expect
      .poll(async () => {
        await one.accounts.look(QUIET);
        return one.accounts.running();
      }, within)
      .toBe(0);
    expect(await one.accounts.look(QUIET)).toEqual({ accounts: 1, listens: false });
    // One a supervisor put there is no word of the account's.
    await sendAs(
      restAgentSecretSchema,
      alice,
      "PUT",
      agentPath("mira", "secrets", "console.third.example"),
      { value: TOKEN },
    );
    expect((await one.accounts.look(QUIET)).listens).toBe(false);
    expect((await secret({ value: TOKEN })).status).toBe(200);
    expect((await secret({ host: "other.example:8443" }, "host")).status).toBe(200);
    expect(await one.accounts.look(QUIET)).toEqual({ accounts: 1, listens: true });
    await expect.poll(() => asked.length, within).toBeGreaterThan(0);
    for (const { url, headers } of asked) {
      expect(url.startsWith(`${OTHER}/api/v1/`)).toBe(true);
      expect(headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
      expect(headers.get("cookie")).toBeNull();
    }
    // What it cannot ask is said on its page and to its agent, by the console's name.
    await expect
      .poll(async () => JSON.stringify((await agentOf("mira")).runner?.sources), within)
      .toContain("other.example:8443");

    // Of many it was talked into, ten are asked, one at each host, those it signed in at first.
    const more = ["other.example:9443", ...Array.from({ length: 12 }, (_, at) => `c${at}.example`)];
    for (const host of more) {
      const name = `console.${host.replace(":", "_")}`;
      expect((await put(name, { value: TOKEN })).status).toBe(200);
      expect((await put(name, { host }, "host")).status).toBe(200);
    }
    const hosts = () => new Set(asked.map(({ url }) => new URL(url).host));
    await expect.poll(() => hosts().size, within).toBe(10);
    asked.length = 0;
    await expect.poll(() => hosts().size, within).toBe(10);
    expect(hosts()).toEqual(new Set(["other.example:8443", ...more.slice(1, 10)]));
    await expect
      .poll(async () => JSON.stringify((await agentOf("mira")).runner?.sources), within)
      .toContain(
        "not asked (ten are, one at a host): other.example:9443, c9.example, c10.example, +1",
      );
    signIns.unlink(accountOf("mira"));
  });
});
