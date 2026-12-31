import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import process from "node:process";
import { REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type Config, ConfigError, loadConfig } from "../config/config.js";
import { roleOf } from "../db/queries/hosting.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import type { HostedOverrides } from "../hosting/host.js";
import { shutdownSignal } from "../stop.js";
import { buildApiUnit } from "./api.js";
import { runRunner } from "./runner.js";

// The `runner` role of a console with one workspace (ADR-0380), as the image runs it: over a
// real database, with nothing listening. That it is there is the workspace's to read while it
// is, an account at the console is looked at, and nothing is left at the database after it.

// The console's API as the role builds it for itself, for a test to ask it something.
vi.mock("./api.js", async (original) => {
  const api = await original<typeof import("./api.js")>();
  return { ...api, buildApiUnit: vi.fn(api.buildApiUnit) };
});

let testDatabase: TestDatabase;
let session: Client;
let config: Config;
let workspaceId: string;
let account: string;
let running: { stop(): Promise<void> }[] = [];
const within = { timeout: 60_000, interval: 50 };
const lines: Record<string, unknown>[] = [];
const logger = pino(
  { level: "info" },
  { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
);

const person = async (columns: Readonly<Record<string, string>>): Promise<string> => {
  const places = Object.keys(columns).map((_name, index) => `$${index + 1}`);
  const { rows } = await session.query<{ id: string }>(
    `insert into people (${Object.keys(columns).join(", ")}) values (${places.join(", ")}) returning id`,
    Object.values(columns),
  );
  return rows[0]?.id ?? "";
};
const waits = async (): Promise<string | undefined> => {
  const { rows } = await session.query<{ waits: string | null }>(
    "select waits from agent_hosted where person_id = $1",
    [account],
  );
  return rows[0]?.waits ?? undefined;
};
/** How many sessions the role holds at the database, its lock's among them. */
const atDatabase = async (): Promise<number> => {
  const { rows } = await session.query(
    "select 1 from pg_stat_activity where datname = current_database() and application_name in ('console-runner', 'console-runner-lock', 'console-api', 'console-listener')",
  );
  return rows.length;
};
const up = async (): Promise<boolean> =>
  (await roleOf(testDatabase.database, workspaceId, new Date())).up;
const said = (msg: string): number => lines.filter((line) => line.msg === msg).length;
const BEGUN = "runner running: the accounts at the console";

/** One process of the role, stopped at the test's end where the test does not stop it. */
function begin(over: Config = config, overrides: HostedOverrides = {}) {
  const signals = new EventEmitter();
  const ended = runRunner(over, logger, shutdownSignal(signals), {
    lookEveryMs: 100,
    settleMs: 50,
    startAgainMs: 100,
    lock: { askAgainMs: 50 },
    ...overrides,
  });
  const one = {
    async stop() {
      signals.emit("SIGTERM");
      await ended;
    },
  };
  running.push(one);
  return one;
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  config = loadConfig({
    DATABASE_URL: testDatabase.connectionString,
    WORKSPACE_NAME: "Acme",
    PUBLIC_URL: "https://console.example.com",
    AUTH_SECRET: randomBytes(36).toString("base64url"),
    GITHUB_CLIENT_ID: "fixture-client",
    GITHUB_CLIENT_SECRET: randomBytes(18).toString("base64url"),
  });
  session = new Client({ connectionString: testDatabase.connectionString });
  await session.connect();
  const board = await ensureWorkspace(testDatabase.database, { name: "Acme", now: new Date() });
  workspaceId = board.id;
  const alice = await person({
    workspace_id: workspaceId,
    host: "gh",
    login: "alice",
    host_account_id: "1",
    last_login_at: new Date().toISOString(),
  });
  account = await person({
    workspace_id: workspaceId,
    host: "gh",
    login: "mira-agent",
    name: "Mira",
    handle: "mira",
    kind: "agent",
    manager_id: alice,
    avatar_seed: "1",
    avatar_parts: "{}",
  });
});
afterEach(async () => {
  for (const one of running) {
    await one.stop();
  }
  running = [];
});
afterAll(async () => {
  await session?.end();
  await testDatabase?.drop();
});

describe("the runner role", () => {
  it("says that it is there while it is, looks at who is to run, and leaves nothing behind", async () => {
    expect(await up()).toBe(false);
    const one = begin();
    await vi.waitFor(async () => expect(await up()).toBe(true), within);
    // An account put at the console while the role is there is found by itself.
    await session.query("insert into agent_settings (person_id, settings) values ($1, $2)", [
      account,
      JSON.stringify({ runs: "hosted", driver: "codex-cloud" }),
    ]);
    await vi.waitFor(async () => expect(await waits()).toBe("sign_in"), within);
    await one.stop();
    const after = await roleOf(testDatabase.database, workspaceId, new Date());
    expect(after.up).toBe(false);
    expect(after.heardAt).toBeInstanceOf(Date);
    await vi.waitFor(async () => expect(await atDatabase()).toBe(0), within);
  });

  it("calls the workspace by no name: the contract gives it none, and it has the image's own", async () => {
    const named = async () =>
      (await session.query("select name, configured_name from workspaces")).rows;
    const stands = [{ name: "Acme Harbor", configured_name: "Acme" }];
    await session.query("update workspaces set name = 'Acme Harbor', configured_name = 'Acme'");
    vi.mocked(buildApiUnit).mockClear();
    begin({ ...config, workspace: { name: "Console" } });
    await vi.waitFor(async () => expect(await up()).toBe(true), within);
    expect(await named()).toEqual(stands);
    // What an account of its asks is answered by an API of its own, which finds the workspace too.
    const unit = await vi.mocked(buildApiUnit).mock.results[0]?.value;
    const me = await unit.fetch(new Request(`https://console.example.com${REST_ROUTES.me}`));
    expect(restMeSchema.parse(await me.json()).workspace.name).toBe("Acme Harbor");
    expect(await named()).toEqual(stands);
  });

  it("works in one process at a time, and goes on in one of them where the lock was cut", async () => {
    const before = said(BEGUN);
    begin();
    await vi.waitFor(() => expect(said(BEGUN)).toBe(before + 1), within);
    begin();
    await vi.waitFor(
      () =>
        expect(
          said("another process runs the accounts at the console: this one waits for it"),
        ).toBeGreaterThan(0),
      within,
    );
    expect(said(BEGUN)).toBe(before + 1);
    await session.query(
      "select pg_terminate_backend(l.pid) from pg_locks l join pg_stat_activity a on a.pid = l.pid where l.locktype = 'advisory' and l.granted and a.application_name = 'console-runner-lock' and a.datname = current_database()",
    );
    await vi.waitFor(() => {
      expect(said("the lock of the runner role was lost: every account is let go of")).toBe(1);
      expect(said(BEGUN)).toBe(before + 2);
    }, within);
    // Its word is written with its first look, just after it said that it runs.
    await vi.waitFor(async () => expect(await up()).toBe(true), within);
  });

  it("does not start without signing in, and tries again where the schema is not there yet", async () => {
    await expect(runRunner({ ...config, auth: undefined }, logger)).rejects.toThrow(ConfigError);
    const empty = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL, {
      empty: true,
    });
    try {
      const one = begin({
        ...config,
        database: { ...config.database, url: empty.connectionString },
      });
      await vi.waitFor(
        () =>
          expect(said("the accounts at the console could not be begun with")).toBeGreaterThan(1),
        within,
      );
      await one.stop();
    } finally {
      await empty.drop();
    }
  });
});
