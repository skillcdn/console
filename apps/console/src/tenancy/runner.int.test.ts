import { EventEmitter } from "node:events";
import { chmod, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { rollAvatar } from "@skillcdn/console/api";
import { pino } from "pino";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import { createDatabase, drizzleOf } from "../db/client.js";
import {
  findWorkspaceRow,
  setWorkspaceState,
  WORKSPACE_AWAKE_CHANNEL,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { sendSignal } from "../db/queries/agent-runners.js";
import { toPerson } from "../db/queries/people.js";
import { linkSignIn } from "../db/queries/product-sign-ins.js";
import { people } from "../db/schema.js";
import { createPlaces } from "../hosting/places.js";
import { createSends } from "../hosting/sends.js";
import { shutdownSignal } from "../stop.js";
import { codexCloud, fakeChild, inventedSignIn } from "../testing/hosted.js";
import { atWorkspace } from "../testing/workspace-jobs.js";
import { workspacesOf } from "../testing/workspaces.js";
import { runWorkspacesRole } from "./roles.js";
import { startWorkspacesRunner, type WorkspacesRunnerOverrides } from "./runner.js";
import { workspaceConfigOf } from "./unit-config.js";

// The `runner` role over the workspaces of a deployment (ADR-0380), against real databases:
// each workspace's accounts looked at in its own database, one in use for as long as it is, a
// quiet one at its pass and with no connection kept, one that is suspended not at all, one that
// cannot be served keeping no other waiting, and nothing left once the role is closed.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"]);
const NEVER_MS = 3_600_000;
const within = { timeout: 60_000, interval: 50 };

let acme: WorkspaceRow;
let globex: WorkspaceRow;
let open: { close(): Promise<void> }[] = [];
const lines: Record<string, unknown>[] = [];
const logger = pino(
  { level: "info" },
  { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
);

const query = async <T>(row: WorkspaceRow, text: string, values: unknown[] = []): Promise<T[]> =>
  atWorkspace(deployment, row, async (session) => (await session.query(text, values)).rows as T[]);
const registry = (text: string, values: unknown[] = []) =>
  atWorkspace(deployment, { databaseName: deployment.controlDatabase }, (session) =>
    session.query(text, values),
  );
/** Why the workspace's account at the console does not run, as its page reads it. */
const waits = async (row: WorkspaceRow): Promise<string | undefined> =>
  (await query<{ waits: string | null }>(row, "select waits from agent_hosted"))[0]?.waits ??
  undefined;
/** Whether the role's word that it is there stands in a workspace. */
const up = async (row: WorkspaceRow): Promise<boolean> =>
  (await query<{ up: boolean }>(row, "select until > now() as up from runner_role"))[0]?.up ===
  true;
/** The sessions of the role at a database, by what each called itself. */
const sessionsAt = async (...databases: string[]): Promise<string[]> => {
  const { rows } = await deployment.admin.query<{ name: string }>(
    "select application_name as name from pg_stat_activity where datname = any($1) and application_name like 'console-%' and application_name not in ('console-test', 'console-control') order by 1",
    [databases],
  );
  return rows.map((row) => row.name);
};
const start = async (overrides: WorkspacesRunnerOverrides = {}) => {
  const runner = await startWorkspacesRunner(deployment.config, logger, {
    lookEveryMs: NEVER_MS,
    quietPassEveryMs: NEVER_MS,
    ...overrides,
  });
  open.push(runner);
  return runner;
};
const say = (...words: string[]) =>
  runWorkspacesRole(deployment.config, logger, "admin", ["workspace", ...words]);
const listening = (): Promise<void> =>
  vi.waitFor(async () => {
    const { rows } = await deployment.admin.query(
      "select 1 from pg_stat_activity where datname = $1 and application_name = 'console-runner-awake' and state = 'idle' and query <> ''",
      [deployment.controlDatabase],
    );
    expect(rows).toHaveLength(1);
  }, within);

/** Somebody, and an account of theirs that is to run at the console. */
async function furnish(row: WorkspaceRow): Promise<void> {
  await query(
    row,
    `insert into people (workspace_id, host, login, host_account_id, last_login_at)
     select id, 'gh', 'alice', '1', now() from workspaces limit 1`,
  );
  // An account of the one is called as an account of the other is: neither knows of it.
  await query(
    row,
    `insert into people (workspace_id, manager_id, kind, host, login, name, handle, avatar_seed, avatar_parts)
     select workspace_id, id, 'agent', 'gh', 'mira-agent', 'Mira', 'mira', 1, $1 from people where login = 'alice'`,
    [JSON.stringify(rollAvatar("1"))],
  );
  await query(
    row,
    `insert into agent_settings (person_id, settings)
     select id, '{"runs":"hosted","driver":"codex-cloud","cloud":{"environment":"env_1"}}' from people where handle = 'mira'`,
  );
}

beforeAll(async () => {
  [acme, globex] = deployment.workspaces as [WorkspaceRow, WorkspaceRow];
  for (const row of [acme, globex]) {
    await furnish(row);
  }
});
beforeEach(async () => {
  await registry("update workspaces set state = 'active', last_active_at = null");
  for (const row of [acme, globex]) {
    await query(row, "delete from agent_hosted");
    await query(row, "delete from runner_role");
  }
});
afterEach(async () => {
  for (const one of open) {
    await one.close();
  }
  open = [];
});

describe("the runner role over the workspaces of a deployment", () => {
  it("looks at every workspace once, keeps a quiet one's database closed, and says in each that it is there", async () => {
    const runner = await start();
    for (const row of [acme, globex]) {
      await vi.waitFor(async () => {
        expect(await waits(row)).toBe("sign_in");
        expect(await up(row)).toBe(true);
      }, within);
    }
    await vi.waitFor(
      async () => expect(await sessionsAt(acme.databaseName, globex.databaseName)).toEqual([]),
      within,
    );
    await runner.close();
    open = [];
    await vi.waitFor(
      async () =>
        expect(
          await sessionsAt(deployment.controlDatabase, acme.databaseName, globex.databaseName),
        ).toEqual([]),
      within,
    );
  });

  it("looks after one in use for as long as it is, and hears at once of one that wakes", async () => {
    let now = Date.now();
    await start({ lookEveryMs: 50, awakeForMs: 60_000, clock: { now: () => new Date(now) } });
    await vi.waitFor(async () => {
      expect(await waits(acme)).toBe("sign_in");
      expect(await waits(globex)).toBe("sign_in");
      expect(await sessionsAt(acme.databaseName, globex.databaseName)).toEqual([]);
    }, within);
    await listening();
    await registry("select pg_notify($1, $2)", [WORKSPACE_AWAKE_CHANNEL, acme.id]);
    await vi.waitFor(
      async () => expect(await sessionsAt(acme.databaseName)).toContain("console-runner"),
      within,
    );
    // Changed while it is in use, its account is told of within a look; the quiet one's is not.
    for (const row of [acme, globex]) {
      await query(row, `update agent_settings set settings = '{"runs":"hosted","driver":"acp"}'`);
    }
    await vi.waitFor(async () => expect(await waits(acme)).toBe("driver"), within);
    expect(await waits(globex)).toBe("sign_in");
    expect(await sessionsAt(globex.databaseName)).toEqual([]);
    now += 61_000;
    await vi.waitFor(async () => expect(await sessionsAt(acme.databaseName)).toEqual([]), within);
    for (const row of [acme, globex]) {
      await query(
        row,
        `update agent_settings set settings = '{"runs":"hosted","driver":"codex-cloud","cloud":{"environment":"env_1"}}'`,
      );
    }
  });

  it("has the account of each workspace asked for and answered by its own API, where both are called alike", async () => {
    const heard = async (row: WorkspaceRow): Promise<string | undefined> =>
      (
        await query<{ state: string }>(
          row,
          "select state from agent_runners join people on people.id = person_id where handle = 'mira' and heard_at is not null",
        )
      )[0]?.state;
    // Linked, and never opened: an account that is sent no message asks its product nothing.
    for (const row of [acme, globex]) {
      await query(
        row,
        `insert into agent_product_sign_ins (person_id, driver, version, sealed, form, linked_by_id, linked_at)
         select id, 'codex-cloud', 1, 'v1.invented', 'file', manager_id, now() from people where handle = 'mira'`,
      );
    }
    await registry("update workspaces set last_active_at = now()");
    try {
      expect([await heard(acme), await heard(globex)]).toEqual([undefined, undefined]);
      await start({
        lookEveryMs: 50,
        products: {
          find: async () => ({ ok: true, command: "/products/codex", version: "0.180.0" }),
          still: async () => true,
          close: () => undefined,
        },
      });
      // What a runner says of itself is written by the API it asked, into that one's database. The
      // account's session is of its own workspace: at another's it is nobody, and says nothing.
      for (const row of [acme, globex]) {
        await vi.waitFor(async () => expect(await heard(row), row.slug).toBe("running"), within);
      }
    } finally {
      for (const row of [acme, globex]) {
        await query(row, "delete from agent_product_sign_ins");
      }
    }
  });

  it("does nothing of a workspace that is suspended, and lets go of one that becomes it", async () => {
    await setWorkspaceState(deployment.control, globex.id, "suspended");
    await registry("update workspaces set last_active_at = now() where slug = 'acme'");
    await start({ lookEveryMs: 50 });
    await vi.waitFor(async () => {
      expect(await waits(acme)).toBe("sign_in");
      expect(await sessionsAt(acme.databaseName)).toContain("console-runner");
    }, within);
    expect(await waits(globex)).toBeUndefined();
    expect(await up(globex)).toBe(false);
    await setWorkspaceState(deployment.control, acme.id, "suspended");
    await vi.waitFor(async () => {
      expect(await sessionsAt(acme.databaseName)).toEqual([]);
      expect(await up(acme)).toBe(false);
    }, within);
  });

  it("keeps what a cut call left of a workspace that may be served again, and forgets that of one that is gone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "console-kept-"));
    try {
      const sends = createSends({
        dir,
        places: createPlaces({ atOnce: 4, aWorkspace: 2 }),
        spawn: codexCloud().spawn,
        logger,
      });
      await sends.begin();
      let isHere: ((workspace: string) => boolean) | undefined;
      await start({
        lookEveryMs: 50,
        quietPassEveryMs: 50,
        sends: {
          ...sends,
          forget: async (here) => {
            isHere = here;
          },
        },
      });
      // A sign-in that a product wrote anew and nothing could keep lies in such a folder: it is
      // all there is of it as the workspace is opened again.
      const kept = async (state: WorkspaceRow["state"]): Promise<void> => {
        await setWorkspaceState(deployment.control, globex.id, state);
        await vi.waitFor(async () => {
          expect(isHere?.(globex.id), state).toBe(state !== "deleting");
        }, within);
        // For as long as it stands so, and not only until the role has heard of it.
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(isHere?.(globex.id), state).toBe(state !== "deleting");
      };
      await vi.waitFor(() => expect(isHere).toBeDefined(), within);
      expect(isHere?.(acme.id)).toBe(true);
      expect(isHere?.("0199c4d8-0000-7000-8000-000000000009")).toBe(false);
      await kept("suspended");
      await kept("closed");
      await kept("deleting");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("has one that is deleted taken away whole while its account is at work, and nothing of it comes back", async () => {
    const row = await deployment.make("leaving");
    const config = workspaceConfigOf(deployment.config, row);
    if (config?.auth === undefined) {
      throw new Error("the workspace's keys do not open");
    }
    await furnish(row);
    const database = createDatabase({ connectionString: config.database.url, maxConnections: 1 });
    try {
      const those = (await drizzleOf(database).select().from(people)).map(toPerson);
      const [alice, mira] = [
        those.find((one) => one.login === "alice"),
        those.find((one) => one.handle === "mira"),
      ];
      if (alice === undefined || mira === undefined) {
        throw new Error("nobody is in it");
      }
      await linkSignIn(database, createSecrets(config.auth.secret), {
        account: mira,
        driver: "codex-cloud",
        form: "page",
        files: inventedSignIn({ personId: mira.id, driver: "codex-cloud" }),
        by: alice,
        now: new Date(),
      });
      await sendSignal(database, {
        account: mira,
        kind: "tell",
        by: undefined,
        source: "console",
        key: undefined,
        text: "Hold the release.",
        names: [],
        set: undefined,
        now: new Date(),
      });
    } finally {
      await database.close();
    }

    // A product that is at the account's work until it is ended, over a volume of the role's.
    const product = codexCloud();
    const dir = await mkdtemp(join(tmpdir(), "console-leaving-"));
    // What lies there is listed by nobody, the role's own processes among them, until it is let.
    const calls = async (): Promise<string[]> => {
      await chmod(dir, 0o700);
      return readdir(dir);
    };
    const ended: string[] = [];
    let begun = 0;
    const sends = createSends({
      dir,
      places: createPlaces({ atOnce: 4, aWorkspace: 2 }),
      spawn: (command, args, how) => {
        if (args[0] !== "exec") {
          return product.spawn(command, args, how);
        }
        begun += 1;
        const child = fakeChild({
          signalled: (signal) => {
            ended.push(signal);
            child.exits(null, signal);
          },
        });
        return child.child;
      },
      logger,
      lookEveryMs: 20,
    });
    await sends.begin();
    lines.length = 0;
    try {
      await registry("update workspaces set last_active_at = now() where slug = 'leaving'");
      await start({
        lookEveryMs: 50,
        quietPassEveryMs: 50,
        tryAgainAfterMs: 0,
        sends,
        products: {
          find: async () => ({ ok: true, command: "/products/codex", version: "0.180.0" }),
          still: async () => true,
          close: () => undefined,
        },
        timing: { heartbeatMs: 200, batchMs: 30, groupWindowMs: 30, reconnectMs: 50 },
      });
      await vi.waitFor(async () => {
        expect(begun).toBeGreaterThan(0);
        expect(await calls()).not.toEqual([]);
        expect(await sessionsAt(row.databaseName)).toContain("console-runner");
      }, within);

      expect(await say("close", "leaving")).toMatchObject({ refused: false });
      expect(await say("delete", "leaving", "--confirm", "leaving", "--now")).toMatchObject({
        refused: false,
        said: expect.stringMatching(/^leaving is deleted: its database, its role/),
      });
      const left = async () => ({
        server: (
          await deployment.admin.query(
            "select rolname::text as name from pg_roles where starts_with(rolname, $1) union all select datname::text from pg_database where datname = $1",
            [row.databaseName],
          )
        ).rows,
        row: await findWorkspaceRow(deployment.control, { slug: "leaving" }),
        calls: await calls(),
      });
      const nothing = { server: [], row: undefined, calls: [] };
      await vi.waitFor(async () => expect(await left()).toEqual(nothing), within);
      expect(ended.length).toBeGreaterThan(0);
      // Many looks later as well, with no call begun anew; and the others' accounts are looked after.
      const until = begun;
      await vi.waitFor(async () => expect(await waits(acme)).toBe("sign_in"), within);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(await left()).toEqual(nothing);
      expect(begun).toBe(until);
      const heard = lines.length;
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(lines.slice(heard)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it("goes on with the others where one cannot be served, and says so once", async () => {
    // What the control database keeps sealed of it does not open: a key that is not this one's.
    const { rows } = await registry(
      "select secret_sealed as sealed from workspaces where slug = 'globex'",
    );
    await registry(
      "update workspaces set secret_sealed = 'v1.not-a-sealed-value' where slug = 'globex'",
    );
    try {
      lines.length = 0;
      await start({ quietPassEveryMs: 50, tryAgainAfterMs: 0 });
      await vi.waitFor(async () => expect(await waits(acme)).toBe("sign_in"), within);
      await vi.waitFor(
        () => expect(lines.filter((line) => line.slug === "globex")).toHaveLength(1),
        within,
      );
      expect(await waits(globex)).toBeUndefined();
    } finally {
      await registry("update workspaces set secret_sealed = $1 where slug = 'globex'", [
        rows[0]?.sealed,
      ]);
    }
  });

  it("has what an account asks of its workspace cut off when the time to end is over", async () => {
    await query(
      acme,
      `insert into agent_product_sign_ins (person_id, driver, version, sealed, form, linked_by_id, linked_at)
       select account.id, 'codex-cloud', 1, 'opened by no call here', 'page', alice.id, now()
       from people account, people alice where account.handle = 'mira' and alice.login = 'alice'`,
    );
    try {
      await registry("update workspaces set last_active_at = now() where slug = 'acme'");
      const over = new AbortController();
      const handed: (AbortSignal | undefined)[] = [];
      open.push(
        await startWorkspacesRunner(
          deployment.config,
          logger,
          {
            lookEveryMs: NEVER_MS,
            quietPassEveryMs: NEVER_MS,
            products: {
              find: async () => ({ ok: true, command: "/products/codex", version: "1.0.0" }),
              still: async () => true,
              close: () => undefined,
            },
            units: {
              build: (_config, _logger, shared) => {
                handed.push(shared?.over);
                throw new Error("nothing is served of it here");
              },
            },
          },
          over.signal,
        ),
      );
      await vi.waitFor(() => expect(handed).toContain(over.signal), within);
      expect(new Set(handed).size).toBe(1);
    } finally {
      await query(acme, "delete from agent_product_sign_ins");
    }
  });

  it("is what the image runs for a deployment of workspaces, until it is asked to stop", async () => {
    const signals = new EventEmitter();
    const stopped = shutdownSignal(signals);
    // Where accounts are looked after the role takes its word back as it ends; in a quiet workspace,
    // whose database is closed by then, that stands until its time is over.
    await registry("update workspaces set last_active_at = now() where slug = 'acme'");
    const over = runWorkspacesRole(deployment.config, logger, "runner", [], stopped);
    await vi.waitFor(async () => expect(await up(acme)).toBe(true), within);
    signals.emit("SIGTERM");
    await over;
    expect(await up(acme)).toBe(false);
  });
});
