import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pluginPath, restPluginInvocationSchema } from "@skillcdn/console/api";
import { afterAll, beforeAll, expect, vi } from "vitest";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { HOST_GONE, HOST_STARTED } from "../plugins/host.js";
import type { OutboundSend } from "../plugins/outbound.js";
import { HOST_ENTRY, hostEnvironment, KIOSK_PLUGIN_DIR, writePluginsDir } from "./plugins.js";
import { atWorkspace } from "./workspace-jobs.js";
import { tokenIn } from "./workspace-people.js";
import { type Deployment, workspacesOf } from "./workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "./workspaces-api.js";

// Test support: a deployment whose workspaces each have one plugin on (ADR-0372), the kiosk
// (`fixtures/plugin-kiosk`), which keeps something in every place a plugin may. The `api` serves
// them and does the worker's work, and each has its own database and its own hosts. Whoever
// makes one in a `describe` has it made before that one's tests and taken away after them, so
// that each runs by itself. Needs PostgreSQL and the compiled host.

/** Two workspaces' hosts, jobs and databases on a machine that has other work. */
export const SLOW = { timeout: 300_000 };
export const WAIT = { timeout: 120_000, interval: 200 };
/** Everything the kiosk asks for. */
export const KIOSK_CONSENT = [
  "board:read",
  "endpoints",
  "events:console",
  "files",
  "jobs",
  "outbound:api.example.test",
  "storage:sql",
];
/** How long a host gets to start: it is up in a moment, and in half a minute on a machine that runs forty others' tests. */
export const HOST_START_MS = 60_000;
/** Room for three hosts: two workspaces' of one plugin, in the api and in its jobs. */
export const HOSTS_AT_MOST = 3;

/** How often the plugin's jobs are looked at in a workspace in use, which a process does once a minute. */
const JOBS_EVERY_MS = 2_000;

type ServeOptions = NonNullable<Parameters<typeof serveWorkspaces>[1]>;

/** The times of the jobs where nobody is ever in use as they see it, so that every pass is a quiet workspace's. */
export const ALWAYS_QUIET = { awakeForMs: 0, quietPassEveryMs: 3_000 } satisfies NonNullable<
  ServeOptions["worker"]
>;

/** One workspace with the plugin on, and who asks there. */
export interface Kiosk {
  readonly row: WorkspaceRow;
  /** The token of the workspace's administrator, which is this workspace's alone. */
  readonly bearer: string;
  /** What the plugin's secret is here. */
  readonly secret: string;
  /** What stands over it: a setting, and the first word of every note kept. */
  readonly sign: string;
}

export interface Kiosks {
  readonly deployment: Deployment;
  /** The process that serves them now. */
  readonly serving: Serving;
  /** What the service outside was sent, in order. */
  readonly sent: Parameters<OutboundSend>[0][];
  /** The workspace of a short name. */
  of(slug: string): Kiosk;
  /** What the service outside answers whoever has a workspace's secret. */
  accountOf(kiosk: Kiosk): string;
  /** What a process of this deployment has in its environment beside the databases. */
  environment(): Record<string, string>;
  /** Starts a process that serves them, over the one before it once that is stopped, and waits until it is ready. */
  serve(options?: ServeOptions): Promise<void>;
  /** Asks a workspace's console as its administrator, or with the headers given. */
  ask(
    kiosk: Kiosk,
    method: string,
    path: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
  ): Promise<Answered>;
  /** Runs a command of the plugin's. */
  run(kiosk: Kiosk, argv: readonly string[], more?: Record<string, unknown>): Promise<Answered>;
  /** What a command that went well answered with. */
  dataOf<T>(kiosk: Kiosk, argv: readonly string[], more?: Record<string, unknown>): Promise<T>;
  notesOf(kiosk: Kiosk): Promise<readonly string[]>;
  /** Runs a statement at a workspace's database as the server's superuser. */
  at<T extends Record<string, unknown>>(
    kiosk: Kiosk,
    statement: string,
    values?: readonly unknown[],
  ): Promise<T[]>;
  /**
   * The processes the hosts of a workspace's plugins were started in since the process that serves
   * now began, whether they run still or not, by their numbers at the machine, in order.
   */
  hostsStarted(kiosk: Kiosk): readonly number[];
  /** Those of them that are not gone. */
  hostsOf(kiosk: Kiosk): readonly number[];
}

/**
 * A deployment with a kiosk in each workspace of these short names, served as `options` say. `env`
 * is the test's own environment, which names the server it runs at; `more` what is in the
 * deployment beside the kiosk, for whoever tests a second plugin, and the room there is for hosts.
 */
export function kiosksOf(
  env: Readonly<Record<string, string | undefined>>,
  slugs: readonly string[],
  options: ServeOptions = {},
  more: {
    readonly packages?: Parameters<typeof writePluginsDir>[1];
    readonly hostsAtMost?: number;
    readonly environment?: Readonly<Record<string, string>>;
    /** How long a module that did not load is not asked for again, in place of a minute. */
    readonly failedForMs?: number;
  } = {},
): Kiosks {
  const deployment = workspacesOf(env.TEST_DATABASE_URL, slugs);
  const kiosks = new Map<string, Kiosk>();
  const sent: Parameters<OutboundSend>[0][] = [];
  let root: string | undefined;
  let serving: Serving | undefined;

  const outbound = {
    resolve: async () => ["93.184.216.34"],
    send: (async (input) => {
      sent.push(input);
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        // A service that tells its accounts apart, and names whose the request was.
        bytes: new TextEncoder().encode(
          JSON.stringify({ account: accountOf(input.headers["x-token"] ?? "") }),
        ),
      };
    }) satisfies OutboundSend,
  };
  const accountOf = (secret: string): string =>
    createHmac("sha256", "accounts").update(secret).digest("hex").slice(0, 12);

  const served = (): Serving => {
    if (serving === undefined) {
      throw new Error("no process serves the kiosks yet");
    }
    return serving;
  };
  const environment = (): Record<string, string> => ({
    ...hostEnvironment(env),
    PLUGINS_DIR: root ?? "",
    WORKSPACES_PLUGIN_HOSTS_AT_MOST: String(more.hostsAtMost ?? HOSTS_AT_MOST),
    SHUTDOWN_GRACE_SECONDS: "5",
    ...more.environment,
  });
  const serve: Kiosks["serve"] = async (over = {}) => {
    serving = await serveWorkspaces(
      deployment.configWith({ ...environment(), WORKER_IN_PROCESS: "true" }),
      {
        level: "debug",
        plugins: {
          hostEntry: HOST_ENTRY,
          startMs: HOST_START_MS,
          failedForMs: more.failedForMs,
          outbound,
          scheduleEveryMs: JOBS_EVERY_MS,
        },
        ...over,
      },
    );
    await vi.waitFor(
      async () => expect((await served().ask("probe", "/readyz")).status).toBe(200),
      WAIT,
    );
  };

  const ask: Kiosks["ask"] = (
    kiosk,
    method,
    path,
    body,
    headers = { authorization: `Bearer ${kiosk.bearer}` },
  ) =>
    served().ask(kiosk.row.host, path, {
      method,
      headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const run: Kiosks["run"] = (kiosk, argv, more = {}) =>
    ask(kiosk, "POST", pluginPath("kiosk", "invoke"), { argv, ...more });
  const dataOf = async <T>(
    kiosk: Kiosk,
    argv: readonly string[],
    more?: Record<string, unknown>,
  ): Promise<T> => {
    const answered = await run(kiosk, argv, more);
    expect(answered.status, answered.text).toBe(200);
    return restPluginInvocationSchema.parse(answered.json()).data as T;
  };

  /** The numbers of a workspace's hosts that the log has a line for: the api names it by its id, its jobs by its short name. */
  const told = (kiosk: Kiosk, line: string): number[] =>
    served()
      .lines.filter(
        ({ msg, workspace, slug }) =>
          msg === line && (workspace === kiosk.row.id || slug === kiosk.row.slug),
      )
      .map(({ hostPid }) => Number(hostPid));

  beforeAll(async () => {
    root = await writePluginsDir(await mkdtemp(join(tmpdir(), "console-plugins-")), [
      { name: "console-plugin-kiosk", dir: KIOSK_PLUGIN_DIR },
      ...(more.packages ?? []),
    ]);
    for (const row of deployment.workspaces) {
      kiosks.set(row.slug, {
        row,
        sign: `The ${row.slug}'s kiosk`,
        bearer: await tokenIn(deployment, row),
        secret: randomBytes(18).toString("base64url"),
      });
    }
    await serve(options);
    for (const kiosk of kiosks.values()) {
      const enabled = await ask(kiosk, "POST", pluginPath("kiosk", "enable"), {
        consent: KIOSK_CONSENT,
        board: null,
        projects: "all",
        settings: { sign: kiosk.sign },
      });
      expect(enabled.status, enabled.text).toBe(200);
      const sealed = await ask(kiosk, "PUT", pluginPath("kiosk", "secrets", "token"), {
        value: kiosk.secret,
      });
      expect(sealed.status, sealed.text).toBe(204);
    }
  }, 240_000);

  afterAll(async () => {
    await serving?.stop();
    if (root !== undefined) {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);

  return {
    deployment,
    get serving() {
      return served();
    },
    sent,
    of(slug) {
      const kiosk = kiosks.get(slug);
      if (kiosk === undefined) {
        throw new Error(`no kiosk in a workspace called ${slug}`);
      }
      return kiosk;
    },
    accountOf: (kiosk) => accountOf(kiosk.secret),
    environment,
    serve,
    ask,
    run,
    dataOf,
    notesOf: async (kiosk) => (await dataOf<{ kept: string[] }>(kiosk, ["notes"])).kept,
    at: (kiosk, statement, values = []) =>
      atWorkspace(
        deployment,
        kiosk.row,
        async (session) => (await session.query(statement, [...values])).rows,
      ),
    hostsStarted: (kiosk) => told(kiosk, HOST_STARTED),
    hostsOf(kiosk) {
      const gone = new Set(told(kiosk, HOST_GONE));
      return told(kiosk, HOST_STARTED).filter((pid) => !gone.has(pid));
    },
  };
}
