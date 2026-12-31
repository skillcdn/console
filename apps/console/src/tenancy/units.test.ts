import { randomBytes } from "node:crypto";
import { connect, type Socket } from "node:net";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { type Config, holdsWorkspaces, loadDeployment } from "../config/config.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { SessionReach } from "../db/queries/separation.js";
import { startServer } from "../http/server.js";
import type { ApiUnit, ApiUnitShared } from "../roles/api.js";
import { createFront } from "./front.js";
import { drawWorkspaceKeys, openWorkspaceKeys } from "./keys.js";
import {
  createUnits,
  type Entered,
  type Units,
  type UnitsOptions,
  unitConfigOf,
  WorkspaceUnserved,
} from "./units.js";
import { reachAmiss } from "./unserved.js";

// The units a process keeps (ADR-0360), over units a test makes: one build however many ask,
// what closes one, and that a request is never handed a unit on its way out. What a unit reads
// of its own database before it serves is tried over real ones (serve.int.test.ts).

const CONTROL_DATABASE_URL = "postgres://control_role:not-a-real-password@db.internal:5432/control";

function configOf(more: Record<string, string> = {}) {
  const loaded = loadDeployment(
    {
      CONTROL_DATABASE_URL,
      PUBLIC_URL: "https://console.example.com",
      AUTH_SECRET: "an-auth-secret-of-at-least-32-characters",
      GITHUB_CLIENT_ID: "client-id-of-the-app",
      GITHUB_CLIENT_SECRET: "client-secret-of-the-app",
      SHUTDOWN_GRACE_SECONDS: "1",
      ...more,
    },
    () => {
      throw new Error("no file expected");
    },
  );
  if (!holdsWorkspaces(loaded)) {
    throw new Error("the test's configuration names no control database");
  }
  return loaded;
}

const config = configOf();

let made = 0;
function rowOf(slug: string, over: Partial<WorkspaceRow> = {}): WorkspaceRow {
  made += 1;
  const keys = drawWorkspaceKeys(config);
  return {
    id: `0193f2a0-0000-7000-8000-${String(made).padStart(12, "0")}`,
    slug,
    name: slug,
    host: `${slug}.console.example.com`,
    databaseName: `cw_${randomBytes(8).toString("hex")}`,
    databasePasswordSealed: keys.databasePasswordSealed,
    databaseUrlSealed: null,
    secretSealed: keys.secretSealed,
    secretPreviousSealed: null,
    blobPrefix: `w/${slug}/`,
    adoptedFrom: null,
    state: "active",
    closedAt: null,
    stillSince: null,
    schemaVersion: null,
    migratedAt: null,
    createdAt: new Date(0),
    lastActiveAt: null,
    limitSet: null,
    limits: null,
    limitsUntil: null,
    makingStep: null,
    makingAt: null,
    makingStoppedAt: null,
    ...over,
  };
}

interface Built {
  readonly config: Config;
  readonly shared: ApiUnitShared;
  readonly unit: ApiUnit;
  /** What happened to it, in order. */
  readonly did: string[];
}

/** Units over a build a test holds: each build waits for `release` where one is given. */
function unitsOf(
  over: Partial<UnitsOptions> & {
    readonly config?: ReturnType<typeof configOf>;
    readonly gate?: () => Promise<void>;
    readonly fails?: () => boolean;
    /** What a unit answers; else its workspace's name. */
    readonly fetch?: ApiUnit["fetch"];
  } = {},
) {
  let at = 1_000_000;
  const builds: Built[] = [];
  const lines: Record<string, unknown>[] = [];
  const logger = pino(
    { level: "info" },
    { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
  );
  const units = createUnits({
    config: over.config ?? config,
    logger,
    clock: { now: () => new Date(at) },
    sweepEveryMs: 0,
    // Longer than any test: a place that is waited for comes, however slow the machine is, and
    // whoever is to be refused for the time it waited says how long that is.
    placeWaitedMs: 600_000,
    build: async (unitConfig, _logger, shared = {}) => {
      await over.gate?.();
      if (over.fails?.() === true) {
        throw new Error("the unit could not be built");
      }
      const did: string[] = [];
      const unit: ApiUnit = {
        fetch: over.fetch ?? (() => new Response(unitConfig.workspace.name)),
        signIn: [],
        drain: () => void did.push("drain"),
        issueSignInTicket: async () => void did.push("issue"),
        close: async () => void did.push("close"),
      };
      builds.push({ config: unitConfig, shared, unit, did });
      return unit;
    },
    ...over,
  });
  return {
    units,
    builds,
    lines,
    pass: (ms: number) => {
      at += ms;
    },
  };
}

/** A gate a test opens. */
function gateOf() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait: () => opened, open };
}

/**
 * Lets a request in where others are refused after a short wait: asked again as it is refused,
 * since a machine that stood still for as long says nothing of who is given the place.
 */
const admitted = (units: Units, row: WorkspaceRow): Promise<Entered> =>
  vi.waitFor(() => units.enter(row), { timeout: 30_000 });

const unserved = async (entering: Promise<unknown>): Promise<WorkspaceUnserved> => {
  try {
    await entering;
  } catch (error) {
    if (error instanceof WorkspaceUnserved) {
      return error;
    }
    throw error;
  }
  throw new Error("expected the workspace not to be served");
};

/** Lets what is under way go on for a moment. */
const rest = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

/** The warnings among the lines a test read. */
const warned = (lines: readonly Record<string, unknown>[]): Record<string, unknown>[] =>
  lines.filter((line) => line.level === 40);

const CROWDED =
  "more workspaces are in use at once than this process keeps (WORKSPACES_AWAKE_AT_MOST): one is closed for another, or waits for a place and may be refused";

/** Waits until a unit has been told to let its streams go, and has closed or not yet. */
const did = (built: Built | undefined, what: readonly string[]): Promise<void> =>
  vi.waitFor(() => expect(built?.did).toEqual(what), { timeout: 20_000 });

describe("the configuration of a workspace's unit", () => {
  it("is the deployment's, with what is the workspace's own in place of it", () => {
    const deployment = configOf({
      WORKSPACE_POOL_MAX: "3",
      S3_ENDPOINT: "https://bucket.internal:9000",
      S3_BUCKET: "console",
      S3_ACCESS_KEY_ID: "an-invented-key-id",
      S3_SECRET_ACCESS_KEY: "not-a-real-bucket-secret",
      S3_KEY_PREFIX: "live/",
    });
    const row = rowOf("acme", { name: "Acme" });
    const keys = openWorkspaceKeys(deployment, row);
    if (keys === undefined) {
      throw new Error("the keys did not open");
    }
    const unit = unitConfigOf(deployment, row);
    if (unit === undefined) {
      throw new Error("the unit's configuration was not made");
    }
    expect(unit).toMatchObject({
      database: { url: keys.databaseUrl, poolMax: 3, ca: undefined },
      workspace: { name: "Acme" },
      auth: {
        publicUrl: "https://acme.console.example.com",
        secret: keys.secret,
        previousSecret: undefined,
        github: undefined,
        google: undefined,
      },
      worker: { inProcess: false },
      plugins: { dir: undefined },
      http: deployment.http,
      skills: deployment.skills,
    });
    // Its own role in its own database, at the control database's server.
    const address = new URL(unit.database.url);
    expect([address.username, address.pathname, address.host]).toEqual([
      row.databaseName,
      `/${row.databaseName}`,
      "db.internal:5432",
    ]);
    // Its secret is its own, never the deployment's.
    expect(unit.auth?.secret).not.toBe(deployment.auth.secret);
    // Nothing of the control database goes into a unit.
    expect(Object.keys(unit)).not.toContain("control");
    expect(JSON.stringify(unit)).not.toContain("control_role");
    expect(unit.blobs.bucket?.keyPrefix).toBe("live/w/acme/");
  });

  it("serves a workspace from the deployment's scheme and port, at the workspace's host", () => {
    for (const [front, host, origin] of [
      [
        "https://console.example.com",
        "acme.console.example.com",
        "https://acme.console.example.com",
      ],
      ["https://console.example.com/", "acme.example.org", "https://acme.example.org"],
      [
        "http://console.localhost:11100",
        "acme.console.localhost",
        "http://acme.console.localhost:11100",
      ],
    ] as const) {
      const unit = unitConfigOf(configOf({ PUBLIC_URL: front }), rowOf("acme", { host }));
      expect(unit?.auth?.publicUrl).toBe(origin);
    }
  });

  it("is none where what the workspace's row keeps sealed does not open", () => {
    const other = configOf({ AUTH_SECRET: "another-secret-of-at-least-32-characters" });
    expect(unitConfigOf(other, rowOf("acme"))).toBeUndefined();
  });
});

describe("what must hold of the session that serves a workspace (ADR-0364)", () => {
  const name = "cw_00000000000000aa";
  const holds: SessionReach = {
    role: name,
    database: name,
    superuser: false,
    createdb: false,
    createrole: false,
    replication: false,
    bypassrls: false,
    owner: "control_role",
    ownRoleGrants: false,
    publicConnects: false,
    grantees: [],
    reachesControl: false,
    letInAt: [],
    reaches: [],
    setBy: [],
  };

  it("is nothing amiss for its own role in its own database, reaching nothing else", () => {
    expect(reachAmiss(holds, name, "control_role")).toEqual([]);
  });

  it("is nothing amiss for what another workspace's database lets in", () => {
    const beside = { ...holds, letInAt: ["cw_00000000000000bb"] };
    expect(reachAmiss(beside, name, "control_role")).toEqual([]);
  });

  it("says each thing that does not hold", () => {
    expect(
      reachAmiss(
        {
          role: "postgres",
          database: "postgres",
          superuser: true,
          createdb: true,
          createrole: true,
          replication: true,
          bypassrls: true,
          owner: "someone",
          ownRoleGrants: true,
          publicConnects: true,
          grantees: ["cw_00000000000000bb", "someone"],
          reachesControl: true,
          letInAt: ["cw_00000000000000bb"],
          reaches: ["pg_read_all_data"],
          setBy: ["someone"],
        },
        name,
        "control_role",
      ),
    ).toEqual([
      "its session is not its own role's",
      "its session is not in its own database",
      "its role is a superuser",
      "its role may make databases",
      "its role may make roles",
      "its role may replicate",
      "its role passes row security",
      "its database belongs to another role than the control database's",
      "its database may be opened to others by its own role",
      "its database is open to every role of the server",
      "2 other roles are let into its database",
      "its role may connect to the control database",
      "its role is a member of 1 roles that hold more than it may",
      "1 other roles may act as its role",
    ]);
    for (const [over, said] of [
      // As its owner it holds every right with what gives it away: said once.
      [
        { owner: name, ownRoleGrants: true },
        "its database belongs to its own role, which may let anyone in",
      ],
      [{ ownRoleGrants: true }, "its database may be opened to others by its own role"],
      [{ reachesControl: true }, "its role may connect to the control database"],
      [{ publicConnects: true }, "its database is open to every role of the server"],
      [{ grantees: ["someone"] }, "1 other roles are let into its database"],
      [{ setBy: ["someone"] }, "1 other roles may act as its role"],
      [{ createrole: true }, "its role may make roles"],
    ] as const) {
      expect(reachAmiss({ ...holds, ...over }, name, "control_role")).toEqual([said]);
    }
  });
});

describe("a workspace's unit", () => {
  it("is built once, however many ask for it at once, and handed what the process shares", async () => {
    const gate = gateOf();
    const web = { files: 0 } as unknown as NonNullable<ApiUnitShared["web"]>;
    const { units, builds } = unitsOf({ gate: gate.wait, shared: { web } });
    const acme = rowOf("acme");
    const asking = Array.from({ length: 8 }, () => units.enter(acme));
    expect(units.awake()).toEqual([acme.id]);
    gate.open();
    const entered = await Promise.all(asking);
    expect(builds).toHaveLength(1);
    expect(new Set(entered.map((one) => one.unit)).size).toBe(1);
    expect(builds[0]?.shared).toMatchObject({
      web,
      signInElsewhere: true,
      pictureCacheBytes: 8 * 1024 * 1024,
    });
    expect(builds[0]?.shared.before).toBeTypeOf("function");
    // And a later request finds it built.
    const later = await units.enter(acme);
    expect(later.unit).toBe(entered[0]?.unit);
    expect(builds).toHaveLength(1);
    await units.close();
  });

  it("has nobody who operates the deployment where it is not told who does, and never its administrators", async () => {
    const { units, builds } = unitsOf();
    await units.enter(rowOf("acme"));
    const account = { provider: "gh", accountId: "1234" } as const;
    // Left out altogether, it would read as the console of one workspace, whose administrators do.
    expect(await builds[0]?.shared.operates?.(account)).toBe(false);
    await units.close();
    const told = unitsOf({ operates: () => Promise.resolve(true) });
    await told.units.enter(rowOf("acme"));
    expect(await told.builds[0]?.shared.operates?.(account)).toBe(true);
    await told.units.close();
  });

  it("is handed the reading of its own workspace's tickets, and asks no provider with a front door or without", async () => {
    const asked: string[] = [];
    const signInFor = (workspace: string): NonNullable<ApiUnitShared["frontDoor"]> => ({
      origin: "https://console.example.com",
      workspace,
      providers: [],
      openTicket: () => undefined,
    });
    const { units, builds } = unitsOf({
      signIn: (workspace) => {
        asked.push(workspace);
        return signInFor(workspace);
      },
    });
    const acme = rowOf("acme");
    const globex = rowOf("globex");
    await units.enter(acme);
    await units.enter(globex);
    expect(asked).toEqual([acme.id, globex.id]);
    expect(builds.map((built) => built.shared.frontDoor?.workspace)).toEqual([acme.id, globex.id]);
    expect(builds.map((built) => built.shared.signInElsewhere)).toEqual([true, true]);
    await units.close();

    // With none handed over, a unit still asks no provider: it is reached with a token alone.
    const without = unitsOf();
    await without.units.enter(acme);
    expect(without.builds[0]?.shared).toMatchObject({ signInElsewhere: true });
    expect(without.builds[0]?.shared.frontDoor).toBeUndefined();
    await without.units.close();
  });

  it("is each workspace's own", async () => {
    const { units, builds } = unitsOf();
    const acme = rowOf("acme");
    const globex = rowOf("globex");
    const [a, g] = await Promise.all([units.enter(acme), units.enter(globex)]);
    expect(await (await a.unit.fetch(new Request("https://x.example/"))).text()).toBe("acme");
    expect(await (await g.unit.fetch(new Request("https://x.example/"))).text()).toBe("globex");
    expect(builds.map((built) => new URL(built.config.database.url).pathname)).toEqual([
      `/${acme.databaseName}`,
      `/${globex.databaseName}`,
    ]);
    expect([...units.awake()].sort()).toEqual([acme.id, globex.id].sort());
    await units.close();
  });

  it("is closed once nobody asked anything of it for long enough, and never under a request", async () => {
    const { units, builds, pass } = unitsOf();
    const acme = rowOf("acme");
    const globex = rowOf("globex");
    (await units.enter(acme)).leave();
    const held = await units.enter(globex);
    pass(config.control.idleMs - 1);
    await units.sweep();
    expect(builds.map((built) => built.did)).toEqual([[], []]);
    pass(1);
    await units.sweep();
    expect(builds[0]?.did).toEqual(["drain", "close"]);
    // A request in flight, a stream that stays open, keeps its workspace awake however long.
    pass(10 * config.control.idleMs);
    await units.sweep();
    expect(builds[1]?.did).toEqual([]);
    expect(units.awake()).toEqual([globex.id]);
    // It counts as used until the request has left.
    held.leave();
    await units.sweep();
    expect(builds[1]?.did).toEqual([]);
    pass(config.control.idleMs);
    await units.sweep();
    expect(builds[1]?.did).toEqual(["drain", "close"]);
    expect(units.awake()).toEqual([]);
    // Whoever asks next has a new one built.
    (await units.enter(acme)).leave();
    expect(builds).toHaveLength(3);
    await units.close();
  });

  it("gives way to another once the process keeps as many as it may: the longest unused goes", async () => {
    const { units, builds, pass, lines } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "2" }),
    });
    const [acme, globex, initech, umbrella] = ["acme", "globex", "initech", "umbrella"].map(
      (slug) => rowOf(slug),
    ) as [WorkspaceRow, WorkspaceRow, WorkspaceRow, WorkspaceRow];
    (await units.enter(globex)).leave();
    pass(10);
    (await units.enter(acme)).leave();
    pass(60_000);
    (await units.enter(initech)).leave();
    expect(builds.map((built) => built.did)).toEqual([["drain", "close"], [], []]);
    expect([...units.awake()].sort()).toEqual([acme.id, initech.id].sort());
    // Unused for a minute, it is no loss to anyone.
    expect(warned(lines)).toEqual([]);

    // Acme is used again: Initech is now the one unused the longest, though asked a moment ago.
    pass(10);
    (await units.enter(acme)).leave();
    pass(10);
    (await units.enter(umbrella)).leave();
    expect([...units.awake()].sort()).toEqual([acme.id, umbrella.id].sort());
    expect(warned(lines)).toMatchObject([{ awakeAtMost: 2, open: 2, waiting: 1, msg: CROWDED }]);
    await units.close();
  });

  it("is never closed for another while a request is its: the other waits, and is let in once one has left", async () => {
    const { units, builds, pass, lines } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "2" }),
    });
    const [acme, globex, initech] = [rowOf("acme"), rowOf("globex"), rowOf("initech")];
    const first = await units.enter(acme);
    const second = await units.enter(globex);
    pass(60_000);
    let letIn = 0;
    const others = [initech, initech].map(async (row) => {
      const entered = await units.enter(row);
      letIn += 1;
      return entered;
    });
    await rest();
    expect({ letIn, awake: [...units.awake()].sort() }).toEqual({
      letIn: 0,
      awake: [acme.id, globex.id].sort(),
    });
    expect(warned(lines)).toMatchObject([{ awakeAtMost: 2, open: 2, waiting: 1, msg: CROWDED }]);
    second.leave();
    for (const entered of await Promise.all(others)) {
      expect(entered.unit).toBe(builds[2]?.unit);
      entered.leave();
    }
    expect(builds.map((built) => built.did)).toEqual([[], ["drain", "close"], []]);
    first.leave();
    await units.close();
  });

  it("is refused a place that does not come free in time, and tried again by the next request", async () => {
    const { units, builds, lines } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }),
      placeWaitedMs: 30,
    });
    const [acme, globex] = [rowOf("acme"), rowOf("globex")];
    const held = await units.enter(acme);
    const refused = await Promise.all([1, 2, 3].map(() => unserved(units.enter(globex))));
    expect(refused.map((one) => [one.reason, one.retryAfterSeconds])).toEqual([
      ["crowded", 1],
      ["crowded", 1],
      ["crowded", 1],
    ]);
    // Said once in a while, however many are refused.
    await unserved(units.enter(globex));
    expect(warned(lines)).toHaveLength(1);
    held.leave();
    (await admitted(units, globex)).leave();
    expect(builds.map((built) => built.did)).toEqual([["drain", "close"], []]);
    await units.close();
  });

  it("is never one of more than the process keeps, with those being built and being closed", async () => {
    let open = 0;
    let most = 0;
    const { units, builds } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "3" }),
      build: async () => {
        open += 1;
        most = Math.max(most, open);
        await rest();
        return {
          fetch: () => new Response("ok"),
          signIn: [],
          drain: () => undefined,
          issueSignInTicket: async () => undefined,
          close: async () => {
            await rest();
            open -= 1;
          },
        };
      },
    });
    const rows = Array.from({ length: 40 }, (_, nth) => rowOf(`team-${nth}`));
    let answered = 0;
    await Promise.all(
      Array.from({ length: 400 }, async (_, nth) => {
        const entered = await units.enter(rows[nth % rows.length] as WorkspaceRow);
        await rest();
        entered.leave();
        answered += 1;
      }),
    );
    expect({ answered, most }).toEqual({ answered: 400, most: 3 });
    expect(builds).toEqual([]);
    await units.close();
    expect(open).toBe(0);
  });

  it("has a place given to those that wait in the order they came", async () => {
    const { units } = unitsOf({ config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }) });
    const held = await units.enter(rowOf("acme"));
    const order: string[] = [];
    const all = ["globex", "initech", "umbrella"].map(async (slug) => {
      const entered = await units.enter(rowOf(slug));
      order.push(slug);
      entered.leave();
    });
    await rest();
    held.leave();
    await Promise.all(all);
    expect(order).toEqual(["globex", "initech", "umbrella"]);
    await units.close();
  });

  it("is closed for one that waits, and no other beside it while it closes", async () => {
    const closing = gateOf();
    const told: string[] = [];
    const { units, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "3" }),
      build: async (config) => ({
        fetch: () => new Response("ok"),
        signIn: [],
        drain: () => void told.push(config.workspace.name),
        issueSignInTicket: async () => undefined,
        close: () => closing.wait(),
      }),
    });
    const [acme, globex, initech] = [rowOf("acme"), rowOf("globex"), rowOf("initech")];
    for (const row of [acme, globex, initech]) {
      (await units.enter(row)).leave();
      pass(10);
    }
    const next = units.enter(rowOf("umbrella"));
    await vi.waitFor(() => expect(told).toEqual(["acme"]));
    // A request that ends meanwhile has the line looked at again.
    (await units.enter(initech)).leave();
    await rest();
    expect(told).toEqual(["acme"]);
    closing.open();
    (await next).leave();
    expect(told).toEqual(["acme"]);
    await units.close();
  });

  it("makes room for one that waits already once its last request turns out to be a stream", async () => {
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }),
    });
    const page = await units.enter(rowOf("acme"));
    pass(60_000);
    const other = units.enter(rowOf("globex"));
    await rest();
    expect(builds[0]?.did).toEqual([]);
    page.streams();
    await did(builds[0], ["drain"]);
    page.leave();
    (await other).leave();
    await units.close();
  });

  it("that streams alone hold is closed for another once it has stood a minute, and not before", async () => {
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }),
      placeWaitedMs: 500,
    });
    const [acme, globex] = [rowOf("acme"), rowOf("globex")];
    const page = await units.enter(acme);
    page.streams();
    page.streams();
    pass(59_999);
    expect((await unserved(units.enter(globex))).reason).toBe("crowded");
    pass(1);
    // A request beside the stream has it in use, however long it stood.
    const asked = await units.enter(acme);
    expect((await unserved(units.enter(globex))).reason).toBe("crowded");
    asked.leave();
    const other = admitted(units, globex);
    await did(builds[0], ["drain"]);
    page.leave();
    (await other).leave();
    expect(builds[0]?.did).toEqual(["drain", "close"]);
    await units.close();
  });

  it("that a request alone holds is closed for another once that stands still, and for none before", async () => {
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }),
      placeWaitedMs: 500,
    });
    const [acme, globex] = [rowOf("acme"), rowOf("globex")];
    const [read, unread] = [await units.enter(acme), await units.enter(acme)];
    pass(3_600_000);
    unread.still();
    unread.still();
    // Beside one that goes on, it says nothing of the unit.
    expect((await unserved(units.enter(globex))).reason).toBe("crowded");
    read.leave();
    const other = admitted(units, globex);
    await did(builds[0], ["drain"]);
    // The request has the grace every one has, and is counted out once.
    unread.leave();
    unread.leave();
    (await other).leave();
    expect(builds.map((built) => built.did)).toEqual([["drain", "close"], []]);
    await units.close();
  });

  it("is in use by the next request, whatever became of one that stood still before it", async () => {
    const { units, builds } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }),
      placeWaitedMs: 100,
    });
    const [acme, globex] = [rowOf("acme"), rowOf("globex")];
    const unread = await units.enter(acme);
    unread.still();
    unread.leave();
    const next = await units.enter(acme);
    expect((await unserved(units.enter(globex))).reason).toBe("crowded");
    expect(builds.map((built) => built.did)).toEqual([[]]);
    next.leave();
    await units.close();
  });

  it("nobody uses goes before one that streams hold, however long ago that was used", async () => {
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "2" }),
    });
    const page = await units.enter(rowOf("acme"));
    page.streams();
    pass(120_000);
    (await units.enter(rowOf("globex"))).leave();
    (await units.enter(rowOf("initech"))).leave();
    expect(builds.map((built) => built.did)).toEqual([[], ["drain", "close"], []]);
    page.leave();
    await units.close();
  });

  it("that could not be built takes no other's place until it is found that it can be", async () => {
    let away = true;
    const looked: string[] = [];
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "2" }),
      failedForMs: 10_000,
      fails: () => away && builds.length === 1,
      look: async (_config, row) => {
        looked.push(row.databaseName);
        return away ? { reason: "unreachable", said: {} } : undefined;
      },
    });
    const [acme, globex, initech] = [rowOf("acme"), rowOf("globex"), rowOf("initech")];
    (await units.enter(acme)).leave();
    expect((await unserved(units.enter(globex))).reason).toBe("failed");
    away = false;
    (await units.enter(initech)).leave();
    away = true;
    // Both places are taken now, by two that nobody uses at the moment.
    for (let round = 0; round < 3; round += 1) {
      pass(10_000);
      expect((await unserved(units.enter(globex))).reason).toBe("unreachable");
    }
    expect(looked).toEqual([globex, globex, globex].map((row) => row.databaseName));
    expect(builds.map((built) => built.did)).toEqual([[], []]);
    away = false;
    pass(10_000);
    (await units.enter(globex)).leave();
    expect(builds.map((built) => built.did)).toEqual([["drain", "close"], [], []]);
    await units.close();
  });

  it("that could not be built is not asked about for longer than a place is waited for, with many of them away", async () => {
    const gate = gateOf();
    const looked: string[] = [];
    let built = false;
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }),
      failedForMs: 10_000,
      placeWaitedMs: 5_000,
      fails: () => !built,
      look: async (_config, row) => {
        looked.push(row.databaseName);
        await gate.wait();
        return { reason: "unreachable", said: {} };
      },
    });
    const away = ["one", "two", "three", "four", "five"].map((slug) => rowOf(slug));
    for (const row of away) {
      expect((await unserved(units.enter(row))).reason).toBe("failed");
    }
    built = true;
    (await units.enter(rowOf("acme"))).leave();
    pass(10_000);
    // Four are asked about at once, and each waits as long as a connection may.
    const asked = away.map((row) => unserved(units.enter(row)));
    await rest();
    expect(looked).toEqual(away.slice(0, 4).map((row) => row.databaseName));
    pass(5_000);
    gate.open();
    expect((await Promise.all(asked)).map((refused) => refused.reason)).toEqual([
      "unreachable",
      "unreachable",
      "unreachable",
      "unreachable",
      "crowded",
    ]);
    expect(looked).toHaveLength(4);
    // Nothing of acme's was given up for any of them.
    expect(builds.map((one) => one.did)).toEqual([[]]);
    await units.close();
  });

  it("is not built for a workspace that changed or went away while it waited for a place", async () => {
    const { units, builds } = unitsOf({ config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }) });
    const [acme, globex, initech] = [rowOf("acme"), rowOf("globex"), rowOf("initech")];
    const held = await units.enter(acme);
    const gone = unserved(units.enter(globex));
    const changed = unserved(units.enter(initech));
    await rest();
    units.changed([{ id: globex.id, before: globex, after: undefined }]);
    const after = { ...initech, name: "Initech again" };
    units.changed([{ id: initech.id, before: initech, after }]);
    expect((await gone).reason).toBe("retired");
    expect((await changed).reason).toBe("retired");
    // Neither is held against it, and neither place stays asked for.
    const next = units.enter(after);
    held.leave();
    (await next).leave();
    expect(builds.map((built) => built.config.workspace.name)).toEqual(["acme", "Initech again"]);
    await units.close();
  });

  it("is refused at once to those that wait for a place when the process ends", async () => {
    const { units, builds } = unitsOf({ config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }) });
    const held = await units.enter(rowOf("acme"));
    const waiting = unserved(units.enter(rowOf("globex")));
    await rest();
    units.drain();
    expect((await waiting).reason).toBe("draining");
    held.leave();
    await units.close();
    expect(builds).toHaveLength(1);
  });

  it("that could not be built is refused for a while without another try, then tried again", async () => {
    let fails = true;
    const { units, builds, pass, lines } = unitsOf({ fails: () => fails, failedForMs: 10_000 });
    const acme = rowOf("acme");
    const first = await unserved(units.enter(acme));
    expect([first.reason, first.retryAfterSeconds, first.code]).toEqual([
      "failed",
      10,
      "workspace.unavailable",
    ]);
    expect(units.awake()).toEqual([]);
    fails = false;
    pass(4_000);
    const second = await unserved(units.enter(acme));
    expect([second.reason, second.retryAfterSeconds]).toEqual(["failed", 6]);
    expect(builds).toHaveLength(0);
    // Said once, by the workspace's id and never its name.
    expect(lines.filter((line) => line.level === 50)).toMatchObject([
      { workspace: acme.id, msg: "a workspace is not served: its unit could not be built" },
    ]);
    pass(6_000);
    (await units.enter(acme)).leave();
    expect(builds).toHaveLength(1);
    await units.close();
  });

  it("is tried again at once where the registry says the workspace changed", async () => {
    let fails = true;
    const { units, builds } = unitsOf({ fails: () => fails });
    const acme = rowOf("acme");
    await unserved(units.enter(acme));
    fails = false;
    units.changed([{ id: acme.id, before: acme, after: { ...acme, lastActiveAt: new Date(5) } }]);
    (await units.enter(acme)).leave();
    expect(builds).toHaveLength(1);
    await units.close();
  });

  it("is not built for a workspace whose sealed values do not open", async () => {
    const { units, builds, lines } = unitsOf();
    const other = drawWorkspaceKeys(
      configOf({ AUTH_SECRET: "another-secret-of-at-least-32-characters" }),
    );
    const acme = rowOf("acme", { secretSealed: other.secretSealed });
    const refused = await unserved(units.enter(acme));
    expect(refused.reason).toBe("keys");
    expect(builds).toHaveLength(0);
    expect(lines.filter((line) => line.level === 50)).toMatchObject([
      {
        workspace: acme.id,
        msg: "a workspace is not served: what the control database keeps sealed of it does not open under the deployment's secret",
      },
    ]);
    await units.close();
  });

  it("is not built for a workspace being made or taken away", async () => {
    const { units, builds } = unitsOf();
    for (const state of ["making", "deleting"] as const) {
      await unserved(units.enter(rowOf("acme", { state })));
    }
    expect(builds).toHaveLength(0);
    await units.close();
  });
});

describe("a workspace whose streams were cut for another", () => {
  it("lets the others go first for three minutes, and takes no place used within the last one", async () => {
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "1" }),
      placeWaitedMs: 300,
    });
    const [acme, globex, initech] = [rowOf("acme"), rowOf("globex"), rowOf("initech")];
    const visit = async (row: WorkspaceRow): Promise<void> => (await admitted(units, row)).leave();
    const page = await units.enter(acme);
    page.streams();
    pass(60_000);
    const other = visit(globex);
    await did(builds[0], ["drain"]);
    page.leave();
    await other;
    // Back at once, it finds the place used a moment ago; one that was not cut is given it.
    expect((await unserved(units.enter(acme))).reason).toBe("crowded");
    await visit(initech);
    // Both wait: the one that was not cut is first, though it came last.
    const held = await units.enter(initech);
    const back = unserved(units.enter(acme));
    const after = visit(globex);
    held.leave();
    await after;
    expect((await back).reason).toBe("crowded");
    // A place nobody used for a minute is anybody's.
    pass(60_000);
    await visit(acme);
    // And past its three minutes it takes its turn as any does.
    await visit(globex);
    expect((await unserved(units.enter(acme))).reason).toBe("crowded");
    pass(119_999);
    await visit(globex);
    expect((await unserved(units.enter(acme))).reason).toBe("crowded");
    pass(1);
    await visit(acme);
    await units.close();
  });

  it("is let in again in the order it came back in, among those that were cut", async () => {
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "2" }),
    });
    // One row each: a workspace is its id, and one drawn again would be a stranger of the same name.
    const rows = {
      acme: rowOf("acme"),
      globex: rowOf("globex"),
      initech: rowOf("initech"),
      umbrella: rowOf("umbrella"),
    };
    const page = async (slug: keyof typeof rows): Promise<Entered> => {
      const entered = await units.enter(rows[slug]);
      entered.streams();
      return entered;
    };
    const cut = [await page("acme"), await page("globex")];
    pass(60_000);
    const others = [];
    for (const [nth, slug] of (["initech", "umbrella"] as const).entries()) {
      const next = page(slug);
      await did(builds[nth], ["drain"]);
      cut[nth]?.leave();
      others.push(await next);
    }
    const order: string[] = [];
    const back = (["acme", "globex"] as const).map(async (slug) => {
      const entered = await page(slug);
      order.push(slug);
      return entered;
    });
    await rest();
    expect(order).toEqual([]);
    pass(60_000);
    // A request that ends has the line looked at again, now that the two have stood their minute.
    (await units.enter(rows.umbrella)).leave();
    await did(builds[2], ["drain"]);
    others[0]?.leave();
    await vi.waitFor(() => expect(order).toHaveLength(1));
    expect(order).toEqual(["acme"]);
    others[1]?.leave();
    for (const entered of await Promise.all(back)) {
      entered.leave();
    }
    await units.close();
  });

  /**
   * Ten minutes of a process of ten places: the share of the time each page had its stream open,
   * and of each agent, that asks something short every so often with no page open, how many of
   * its calls were answered and the longest it was without an answer.
   */
  async function tenMinutes(pages: number, agents: number, everyMs: number) {
    vi.useFakeTimers({ now: 1_000_000_000 });
    try {
      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
      /** What lets the streams of each unit go. */
      const streams = new Map<ApiUnit, Set<() => void>>();
      const units = createUnits({
        config: configOf({ WORKSPACES_AWAKE_AT_MOST: "10" }),
        logger: pino({ level: "silent" }),
        build: async () => {
          await sleep(200);
          const open = new Set<() => void>();
          const unit: ApiUnit = {
            fetch: () => new Response(""),
            signIn: [],
            drain: () => {
              for (const end of open) {
                end();
              }
            },
            issueSignInTicket: async () => undefined,
            close: () => sleep(50),
          };
          streams.set(unit, open);
          return unit;
        },
      });
      const end = Date.now() + 600_000;
      const page = async (row: WorkspaceRow): Promise<number> => {
        let opened = 0;
        while (Date.now() < end) {
          try {
            const entered = await units.enter(row);
            entered.streams();
            const from = Date.now();
            await new Promise<void>((resolve) => {
              streams.get(entered.unit)?.add(resolve);
              setTimeout(resolve, end - from);
            });
            opened += Date.now() - from;
            entered.leave();
            await sleep(1_000);
          } catch (error) {
            await sleep((error as WorkspaceUnserved).retryAfterSeconds * 1_000);
          }
        }
        return opened / 600_000;
      };
      const agent = async (row: WorkspaceRow) => {
        let [answered, refused, longestMs, last] = [0, 0, 0, Date.now()];
        while (Date.now() < end) {
          const began = Date.now();
          try {
            const entered = await units.enter(row);
            await sleep(50);
            entered.leave();
            answered += 1;
            longestMs = Math.max(longestMs, Date.now() - last);
            last = Date.now();
          } catch {
            refused += 1;
          }
          await sleep(Math.max(0, everyMs - (Date.now() - began)));
        }
        return { answered: answered / (answered + refused), longestMs };
      };
      const all = Promise.all([
        Promise.all(
          Array.from({ length: pages }, async (_, nth) => {
            await sleep(100 * nth);
            return page(rowOf(`page-${nth}`));
          }),
        ),
        Promise.all(
          Array.from({ length: agents }, async (_, nth) => {
            await sleep(30_000 + 137 * nth);
            return agent(rowOf(`agents-${nth}`));
          }),
        ),
      ]);
      await vi.advanceTimersByTimeAsync(660_000);
      const [open, told] = await all;
      return {
        leastOpen: Math.min(...open),
        leastAnswered: Math.min(...told.map((one) => one.answered)),
        longestMs: Math.max(...told.map((one) => one.longestMs)),
      };
    } finally {
      vi.useRealTimers();
    }
  }

  it("leaves agents that call now and then their places, where pages want them all", async () => {
    const { leastOpen, leastAnswered } = await tenMinutes(15, 2, 10_000);
    // Three quarters and more, by the moment they begin at; a seventh, where a page that was cut
    // may take their places.
    expect(leastAnswered).toBeGreaterThan(0.6);
    expect(leastOpen).toBeGreaterThan(0.45);
  });

  it("leaves no agent without a place where they are the many, and cuts no page for them", async () => {
    const { leastOpen, leastAnswered, longestMs } = await tenMinutes(5, 30, 20_000);
    expect([leastAnswered, longestMs < 30_000]).toEqual([1, true]);
    expect(leastOpen).toBeGreaterThan(0.95);
  });

  it("cuts no page where agents have places enough to pass on among themselves", async () => {
    const { leastOpen, leastAnswered } = await tenMinutes(8, 8, 10_000);
    expect(leastAnswered).toBe(1);
    expect(leastOpen).toBeGreaterThan(0.99);
  });

  it("waits a little for a place that a request holds before it cuts a page", async () => {
    const { units, builds, pass } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: "2" }),
      placeWaitedMs: 10_000,
    });
    const page = await units.enter(rowOf("acme"));
    page.streams();
    pass(60_000);
    // One that ends in a moment gives its place, and the page keeps its own.
    const short = await units.enter(rowOf("globex"));
    const next = units.enter(rowOf("initech"));
    short.leave();
    const long = await next;
    expect(builds.map((one) => one.did)).toEqual([[], ["drain", "close"], []]);
    // One that goes on does not: after a fifth of the wait the page is cut.
    const last = admitted(units, rowOf("hooli"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(builds[0]?.did).toEqual([]);
    await did(builds[0], ["drain"]);
    page.leave();
    (await last).leave();
    long.leave();
    await units.close();
  });
});

describe("every place of a process, held by what one connection asked and has no answer of yet", () => {
  /** What a unit answers here: a file without end, a stream that says something ten times a second, else a word. */
  const answerOf = (request: Request): Response => {
    const { pathname } = new URL(request.url);
    if (pathname === "/file") {
      return new Response(
        new ReadableStream({
          pull: (controller) => controller.enqueue(new Uint8Array(64 * 1024)),
        }),
        { headers: { "content-type": "application/octet-stream" } },
      );
    }
    if (pathname === "/stream") {
      let beat: NodeJS.Timeout | undefined;
      return new Response(
        new ReadableStream({
          start: (controller) => {
            beat = setInterval(
              () => controller.enqueue(new TextEncoder().encode(": beat\n\n")),
              100,
            );
          },
          cancel: () => clearInterval(beat),
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    }
    return new Response("a word");
  };

  /**
   * Asks everything of `held`, a workspace and a path each, at once over one real connection, and
   * what `reads` does with it; then initech, for a word, in a process that keeps as many as `held`
   * names. What initech was answered, and what became of each unit of the others by then.
   */
  async function asked(
    { stillAfterMs, placeWaitedMs }: { stillAfterMs: number; placeWaitedMs: number },
    reads: (socket: Socket) => void,
    held: readonly (readonly [slug: string, path: string])[] = [["acme", "/file"]],
  ): Promise<{ readonly initech: string } & Readonly<Record<string, unknown>>> {
    const slugs = [...new Set(held.map(([slug]) => slug))];
    const { units, builds } = unitsOf({
      config: configOf({ WORKSPACES_AWAKE_AT_MOST: String(slugs.length) }),
      placeWaitedMs,
      fetch: answerOf,
    });
    const rows = [...slugs, "initech"].map((slug) => rowOf(slug));
    const front = createFront({
      host: "console.example.com",
      workspaceOf: async (host) => rows.find((row) => row.host === host),
      units,
      ready: async () => ({ ready: true }),
      stillAfterMs,
    });
    const server = await startServer({
      fetch: front.fetch,
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 5_000,
      requestTimeoutMs: 60_000,
      logger: pino({ level: "silent" }),
    });
    const ask = (asks: typeof held, last = ""): Socket => {
      const socket = connect({ host: "127.0.0.1", port: server.port });
      socket.on("error", () => undefined);
      socket.write(
        asks
          .map(
            ([slug, path]) =>
              `GET ${path} HTTP/1.1\r\nHost: ${slug}.console.example.com\r\n${last}\r\n`,
          )
          .join(""),
      );
      return socket;
    };
    const holder = ask(held);
    try {
      await new Promise((resolve) => holder.once("readable", resolve));
      await vi.waitFor(() => expect(builds).toHaveLength(slugs.length));
      reads(holder);
      const word = ask([["initech", "/word"]], "Connection: close\r\n");
      let initech = "";
      for await (const chunk of word) {
        initech += String(chunk);
      }
      return {
        initech: initech.slice(0, initech.indexOf("\r\n")),
        ...Object.fromEntries(
          slugs.map((slug) => [
            slug,
            [...(builds.find(({ config: of }) => of.workspace.name === slug)?.did ?? [])],
          ]),
        ),
      };
    } finally {
      holder.destroy();
      units.drain();
      await units.close();
      await server.close(AbortSignal.abort());
    }
  }

  it("is given to another workspace once nobody reads the answer", async () => {
    expect(await asked({ stillAfterMs: 200, placeWaitedMs: 30_000 }, () => undefined)).toEqual({
      initech: "HTTP/1.1 200 OK",
      acme: ["drain", "close"],
    });
  });

  it("is given to another though more was asked on the connection, behind an answer nobody reads", async () => {
    // Node says of a connection that it stands still to the answer it is sending, and to none behind it.
    const held = [
      ["acme", "/file"],
      ["acme", "/word"],
    ] as const;
    expect(
      await asked({ stillAfterMs: 200, placeWaitedMs: 30_000 }, () => undefined, held),
    ).toEqual({ initech: "HTTP/1.1 200 OK", acme: ["drain", "close"] });
  });

  it("is given to another where it waits behind an answer that has no end and is read", async () => {
    // The stream's own bytes keep the connection from ever standing still, and are none of the word's.
    const held = [
      ["acme", "/stream"],
      ["globex", "/word"],
    ] as const;
    expect(
      await asked({ stillAfterMs: 200, placeWaitedMs: 30_000 }, (socket) => socket.resume(), held),
    ).toEqual({ initech: "HTTP/1.1 200 OK", acme: [], globex: ["drain", "close"] });
  });

  it("is kept from another for as long as the answer is read, slowly as it may be", async () => {
    let reading: NodeJS.Timeout | undefined;
    try {
      // The other waits for longer than a connection may stand still, and the grace beside it.
      // Asked again where it was given: a machine that stood still for as long read nothing.
      await vi.waitFor(
        async () => {
          const kept = await asked({ stillAfterMs: 4_000, placeWaitedMs: 7_000 }, (socket) => {
            clearInterval(reading);
            reading = setInterval(() => socket.read(), 50);
          });
          expect(kept).toEqual({ initech: "HTTP/1.1 503 Service Unavailable", acme: [] });
        },
        { timeout: 60_000 },
      );
    } finally {
      clearInterval(reading);
    }
  });
});

describe("a change of the registry", () => {
  it("takes a unit away where the workspace is gone, or is being taken away", async () => {
    for (const after of [undefined, "deleting", "making"] as const) {
      const { units, builds } = unitsOf();
      const acme = rowOf("acme");
      const held = await units.enter(acme);
      units.changed([
        {
          id: acme.id,
          before: acme,
          after: after === undefined ? undefined : { ...acme, state: after },
        },
      ]);
      // No new request finds it, and the one in flight still has it: it lets its streams go, and
      // closes once that request has left.
      expect(units.awake()).toEqual([]);
      await did(builds[0], ["drain"]);
      held.leave();
      await did(builds[0], ["drain", "close"]);
      await units.close();
    }
  });

  it("has the unit built again where what it was built with changed", async () => {
    const rotated = drawWorkspaceKeys(config);
    for (const over of [
      { secretSealed: rotated.secretSealed },
      { secretPreviousSealed: rotated.secretSealed },
      { databasePasswordSealed: rotated.databasePasswordSealed },
      { host: "acme.example.org" },
      { name: "Acme, renamed" },
      { blobPrefix: "w/elsewhere/" },
      { databaseName: `cw_${randomBytes(8).toString("hex")}` },
      { limitSet: "small" },
      { limits: { people: 5 } },
      { limitsUntil: new Date(9) },
    ] satisfies Partial<WorkspaceRow>[]) {
      const { units, builds } = unitsOf();
      const acme = rowOf("acme");
      (await units.enter(acme)).leave();
      const changed = { ...acme, ...over };
      units.changed([{ id: acme.id, before: acme, after: changed }]);
      await did(builds[0], ["drain", "close"]);
      (await units.enter(changed)).leave();
      expect(builds).toHaveLength(2);
      await units.close();
    }
  });

  it("lets go of what is open in a workspace that is suspended, or served again", async () => {
    for (const [from, to] of [
      ["active", "suspended"],
      ["suspended", "active"],
    ] as const) {
      const { units, builds } = unitsOf();
      const before = rowOf("acme", { state: from });
      const held = await units.enter(before);
      const after = { ...before, state: to };
      units.changed([{ id: before.id, before, after }]);
      // A stream opened before is let go, a runner's among them: no new request finds the unit,
      // and it closes once what was in flight has ended.
      expect(units.awake()).toEqual([]);
      await did(builds[0], ["drain"]);
      held.leave();
      await did(builds[0], ["drain", "close"]);
      // Whoever asks next is answered by a unit built for the workspace as it stands.
      (await units.enter(after)).leave();
      expect(builds).toHaveLength(2);
      await units.close();
    }
  });

  it("leaves the unit where nothing it was built with changed", async () => {
    const { units, builds } = unitsOf();
    const acme = rowOf("acme");
    (await units.enter(acme)).leave();
    for (const over of [
      { lastActiveAt: new Date(9) },
      { schemaVersion: "0042_next", migratedAt: new Date(9) },
    ] satisfies Partial<WorkspaceRow>[]) {
      const changed = { ...acme, ...over };
      units.changed([{ id: acme.id, before: acme, after: changed }]);
      (await units.enter(changed)).leave();
    }
    expect(builds).toHaveLength(1);
    expect(builds[0]?.did).toEqual([]);
    await units.close();
  });

  it("is heard by a request that brings the changed row before the registry told it", async () => {
    const { units, builds } = unitsOf();
    const acme = rowOf("acme");
    (await units.enter(acme)).leave();
    const changed = { ...acme, secretSealed: drawWorkspaceKeys(config).secretSealed };
    const entered = await units.enter(changed);
    expect(builds).toHaveLength(2);
    expect(entered.unit).toBe(builds[1]?.unit);
    entered.leave();
    await did(builds[0], ["drain", "close"]);
    await units.close();
  });

  it("refuses a request that waited for a unit taken away meanwhile, and closes what was built", async () => {
    const gate = gateOf();
    const { units, builds } = unitsOf({ gate: gate.wait });
    const acme = rowOf("acme");
    const waiting = unserved(units.enter(acme));
    units.changed([{ id: acme.id, before: acme, after: undefined }]);
    gate.open();
    const refused = await waiting;
    expect([refused.reason, refused.retryAfterSeconds]).toEqual(["retired", 1]);
    await did(builds[0], ["drain", "close"]);
    expect(units.awake()).toEqual([]);
    await units.close();
  });

  it("closes a unit a request never leaves once the grace is over", async () => {
    const { units, builds } = unitsOf();
    const acme = rowOf("acme");
    await units.enter(acme);
    units.changed([{ id: acme.id, before: acme, after: undefined }]);
    await units.close();
    expect(builds[0]?.did).toEqual(["drain", "close"]);
  });
});

describe("the end of the process", () => {
  it("lets the streams of a unit go that was still being built when it began", async () => {
    const gate = gateOf();
    const { units, builds } = unitsOf({ gate: gate.wait });
    const entering = units.enter(rowOf("acme"));
    units.drain();
    gate.open();
    const entered = await entering;
    // A stream opened in it now would hold the process for its whole grace.
    expect(builds[0]?.did).toEqual(["drain"]);
    entered.leave();
    await units.close();
    expect(builds[0]?.did).toEqual(["drain", "close"]);
  });

  it("lets no request in, lets every unit's streams go, and closes all of them", async () => {
    const gate = gateOf();
    let gated = false;
    const { units, builds } = unitsOf({ gate: () => (gated ? gate.wait() : Promise.resolve()) });
    const acme = rowOf("acme");
    const globex = rowOf("globex");
    const held = await units.enter(acme);
    // One still being built as the end begins.
    gated = true;
    const building = unserved(units.enter(globex));
    units.drain();
    expect(builds[0]?.did).toEqual(["drain"]);
    const refused = await unserved(units.enter(acme));
    expect(refused.reason).toBe("draining");
    held.leave();
    const closing = units.close();
    gate.open();
    await closing;
    expect((await building).reason).toBe("retired");
    expect(builds.map((built) => built.did.at(-1))).toEqual(["close", "close"]);
    expect(builds.every((built) => built.did.includes("drain"))).toBe(true);
    expect(units.awake()).toEqual([]);
  });
});

describe("a workspace someone asks something of", () => {
  it("is written down as in use, once a minute at most, and never a suspended one", async () => {
    const noted: [string, number][] = [];
    const { units, pass } = unitsOf({
      noteActive: async (id, now) => void noted.push([id, now.getTime()]),
    });
    const acme = rowOf("acme");
    const globex = rowOf("globex");
    const frozen = rowOf("frozen", { state: "suspended" });
    for (let asked = 0; asked < 5; asked += 1) {
      (await units.enter(acme)).leave();
      (await units.enter(frozen)).leave();
      pass(10_000);
    }
    (await units.enter(globex)).leave();
    pass(10_000);
    (await units.enter(acme)).leave();
    expect(noted).toEqual([
      [acme.id, 1_000_000],
      [globex.id, 1_050_000],
      [acme.id, 1_060_000],
    ]);
    await units.close();
  });

  it("is served all the same where the control database could not be told", async () => {
    const { units, lines, pass } = unitsOf({
      noteActive: async () => {
        throw new Error("the control database is away");
      },
    });
    const acme = rowOf("acme");
    const globex = rowOf("globex");
    (await units.enter(acme)).leave();
    (await units.enter(globex)).leave();
    pass(61_000);
    (await units.enter(acme)).leave();
    // Said once a minute, not once a workspace.
    await vi.waitFor(
      () =>
        expect(
          lines.filter(
            (line) =>
              line.msg ===
              "the control database was not told that a workspace is in use: its work may begin later",
          ),
        ).toHaveLength(2),
      { timeout: 20_000 },
    );
    await units.close();
  });
});
