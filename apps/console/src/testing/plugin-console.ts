import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  pluginPath,
  projectPath,
  restPluginDetailSchema,
  restPluginGrantSchema,
  restPluginInvocationSchema,
} from "@skillcdn/console/api";
import { type Logger, pino } from "pino";
import { afterAll, beforeAll, expect } from "vitest";
import { createPgBlobStore } from "../adapters/pg-blob-store.js";
import { createSecrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import { findPerson } from "../db/queries/people.js";
import { ensureWorkspace, type WorkspaceRecord } from "../db/queries/workspaces.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { discoverPlugins } from "../plugins/discovery.js";
import { PluginHost } from "../plugins/host.js";
import { allowedReadRoots } from "../plugins/paths.js";
import { RecordStore } from "../plugins/records.js";
import { type Invoker, Plugins } from "../plugins/registry.js";
import type { Clock } from "../ports/clock.js";
import { type As, apiOf, type Board, lazily } from "./api.js";
import { createFixtureProvider } from "./fixture-provider.js";
import { createHarness, type HarnessOptions } from "./harness.js";
import { HOST_ENTRY, hostEnvironment, writePluginsDir } from "./plugins.js";

// Test support: a test file's board with plugins on it, their code running in the compiled host,
// and what an administrator does with one. Not compiled.

type PluginsOptions = ConstructorParameters<typeof Plugins>[0];

/** A harness on a database of the test file's own, with the plugins it serves. */
export interface PluginConsole extends Board {
  readonly plugins: Plugins;
  readonly host: PluginHost;
  /** The PLUGINS_DIR the plugins were discovered in. */
  readonly root: string;
  readonly workspace: WorkspaceRecord;
}

export interface PluginConsoleOptions {
  /** The time the plugins and the requests are told; the system's when left out. */
  readonly clock?: Clock | undefined;
  /** What the plugins and their host log; nothing is kept when left out. */
  readonly logger?: Logger | undefined;
  /** What the registry is made with beside or in place of the usual, on the file's own database. */
  readonly plugins?:
    | ((made: {
        readonly database: Database;
        readonly testDatabase: TestDatabase;
        readonly clock: Clock;
        readonly logger: Logger;
      }) => Partial<PluginsOptions>)
    | undefined;
  /** The harness's own options; Alice administers when they do not say who does. */
  readonly harness?: HarnessOptions | undefined;
  /** What is done to the directory of the plugins before they are discovered. */
  readonly prepare?: ((root: string) => Promise<void>) | undefined;
}

/**
 * The plugins of a directory in a host of their own, started, as a console that starts has them;
 * whoever calls stops them. `with` is what the registry is made with beside or in place of the
 * usual.
 */
export async function startPlugins(input: {
  readonly database: Database;
  readonly workspace: WorkspaceRecord;
  readonly root: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly with?: Partial<PluginsOptions> | undefined;
}): Promise<{ readonly plugins: Plugins; readonly host: PluginHost }> {
  const { database, workspace, root, env, clock, logger } = input;
  const holder: { current: Plugins | undefined } = { current: undefined };
  const host = new PluginHost({
    entry: HOST_ENTRY,
    allowRead: await allowedReadRoots(root),
    env: hostEnvironment(env),
    logger,
    onThreadEnded: (...end) => holder.current?.threadEnded(...end),
    onContext: (call) =>
      holder.current === undefined
        ? Promise.reject(new Error("not started"))
        : holder.current.contextHandler(call),
  });
  const plugins = new Plugins({
    database,
    workspace: async () => workspace,
    host,
    discovery: await discoverPlugins(root),
    memoryMb: 64,
    secrets: createSecrets("a secret for tests, long enough to be one"),
    records: new RecordStore({
      database,
      blobs: createPgBlobStore(database),
      clock,
      fileBytesAtMost: undefined,
    }),
    clock,
    logger,
    // Longer than a deployment's own bounds need be: on a machine busy with the whole check a
    // host's first answer takes seconds.
    timeouts: {
      command: 10_000,
      query: 10_000,
      endpoint: 10_000,
      hook: 10_000,
      job: 10_000,
      lifecycle: 10_000,
    },
    ...input.with,
  });
  holder.current = plugins;
  await host.start();
  await plugins.start();
  return { plugins, host };
}

/**
 * The board of a test file with plugins: made before the first test on a database of its own,
 * the plugins of `dirs`, each under its key, installed and none enabled, and everything ended and
 * taken away after the last. `env` is the process's, for TEST_DATABASE_URL and what the plugins'
 * host needs of it on this platform.
 */
export function pluginsOn(
  env: Readonly<Record<string, string | undefined>>,
  dirs: Readonly<Record<string, string>>,
  options: PluginConsoleOptions = {},
): PluginConsole {
  let testDatabase: TestDatabase | undefined;
  let root: string | undefined;
  let made: PluginConsole | undefined;
  beforeAll(async () => {
    testDatabase = await createTestDatabase(env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
    const { database } = testDatabase;
    const clock = options.clock ?? { now: () => new Date() };
    const logger = options.logger ?? pino({ level: "silent" });
    root = await writePluginsDir(
      await mkdtemp(join(tmpdir(), "console-plugins-")),
      Object.entries(dirs).map(([key, dir]) => ({ name: `console-plugin-${key}`, dir })),
    );
    await options.prepare?.(root);
    const workspace = await ensureWorkspace(database, { name: "Acme", now: clock.now() });
    const { plugins, host } = await startPlugins({
      database,
      workspace,
      root,
      env,
      clock,
      logger,
      with: options.plugins?.({ database, testDatabase, clock, logger }),
    });
    const harness = createHarness(testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      ...options.harness,
      plugins,
    });
    made = Object.assign(harness, { testDatabase, plugins, host, root, workspace });
  }, 120_000);
  afterAll(async () => {
    await made?.plugins.stop();
    await made?.close();
    await testDatabase?.drop();
    if (root !== undefined) {
      await rm(root, { recursive: true, force: true });
    }
  });
  return lazily(() => made);
}

/** What an administrator does with a plugin, and a member through it, on a test file's board. */
export function pluginApiOf(h: PluginConsole) {
  const { send, readAs, sendAs, idOf } = apiOf(h);
  return {
    /** Enables a plugin; on every project and with no board where `input` does not say. */
    enable: (
      as: As,
      key: string,
      input: {
        readonly consent: readonly string[];
        readonly board?: unknown;
        readonly projects?: unknown;
        readonly settings?: unknown;
      },
    ) =>
      sendAs(
        restPluginDetailSchema,
        as,
        "POST",
        pluginPath(key, "enable"),
        { board: null, projects: "all", ...input },
        200,
      ),
    detailOf: (as: As, key: string) => readAs(restPluginDetailSchema, as, pluginPath(key)),
    grantTo: (as: As, key: string, to: unknown) =>
      sendAs(restPluginGrantSchema, as, "POST", pluginPath(key, "grants"), to, 201),
    /** A command run as a page or an agent runs it, by its words. */
    invoke: (as: As, key: string, argv: readonly string[]) =>
      send(as, "POST", pluginPath(key, "invoke"), { argv }),
    invoked: (as: As, key: string, argv: readonly string[]) =>
      sendAs(restPluginInvocationSchema, as, "POST", pluginPath(key, "invoke"), { argv }, 200),
    /** Lists a person in a project. */
    listIn: async (as: As, project: string, personId: string): Promise<void> => {
      const listed = await send(as, "POST", projectPath(project, "members"), {
        personId,
        role: "member",
      });
      expect(listed.status, await listed.clone().text()).toBe(201);
    },
    /** Whom a request is made as, as the registry is called by them. */
    callerOf: async (
      as: As,
      by: { readonly agent?: string; readonly language?: string } = {},
    ): Promise<Invoker> => {
      const id = await idOf(as);
      const person = await findPerson(h.database, h.workspace.id, id);
      if (person === undefined) {
        throw new Error("the workspace has no such person");
      }
      return {
        person,
        actor: { id },
        agent: by.agent,
        run: undefined,
        project: undefined,
        language: by.language ?? "en",
      };
    },
  };
}
