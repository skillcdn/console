import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AUTH_ROUTES,
  CLIENT_POLICY,
  compareVersions,
  parseVersion,
  pluginPath,
} from "@skillcdn/console/api";
import { loadWebRoot } from "@skillcdn/console/web";
import { Hono } from "hono";
import { pino } from "pino";
import * as z from "zod/mini";
import { createPgBlobStore } from "../adapters/pg-blob-store.js";
import { createSecrets } from "../auth/secrets.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { createTestDatabase, DEV_DATABASE_URL } from "../db/testing.js";
import type { AppEnv } from "../http/request-context.js";
import { startServer } from "../http/server.js";
import { BoardWakes } from "../jobs/board-wakes.js";
import { discoverPlugins } from "../plugins/discovery.js";
import { PluginDispatcher } from "../plugins/dispatcher.js";
import { PluginHost } from "../plugins/host.js";
import { PluginNotices } from "../plugins/notices.js";
import { allowedReadRoots } from "../plugins/paths.js";
import { RecordStore } from "../plugins/records.js";
import { Plugins } from "../plugins/registry.js";
import { PluginScheduler } from "../plugins/scheduler.js";
import { APP_VERSION } from "../version.js";
import { createFixtureProvider, type FixtureProvider } from "./fixture-provider.js";
import { createHarness, type Harness } from "./harness.js";
import {
  GATE_PLUGIN_DIR,
  HELLO_PLUGIN_DIR,
  HOST_ENTRY,
  hostEnvironment,
  LEAVE_PLUGIN_DIR,
  writePluginsDir,
} from "./plugins.js";
import { keptSignInFailure, oneOriginRedirect, PREVIEW_DATABASE } from "./preview-plugins.js";

// Test support: the console as a real browser meets it, listening on this machine with the
// default UI, the example plugin enabled, two of the fixtures installed and not enabled, the
// built plugins of other checkouts it was given the same way, the plugins' hooks and jobs
// running in this process as WORKER_IN_PROCESS runs them, and the fixture's people, who
// sign in from the browser. For what only a browser enforces of a plugin's frame
// (docs/specs/plugins/the-frame.md, "The frame"), and for a person to look at the plugins' pages,
// the settings pages included: the fixtures ask capabilities, a board project, secrets and roles,
// which the example does not. Not compiled.

/** The build of the default UI, which `pnpm build` writes. */
const WEB_DIST = fileURLToPath(new URL("../../web/dist/", import.meta.url));

/** The example plugin's package name, as PLUGINS_DIR names it. */
export const HELLO_PLUGIN_NAME = "console-plugin-hello";

/** The administrator among the fixture's people; the git host's other two are members. */
export const BROWSER_ADMIN = "alice";

/**
 * How often the plugins' hooks are dispatched and their jobs looked at here: sooner than a
 * deployment does (roles/api.ts), since nothing else runs on this machine and a plugin's author
 * is waiting to see the round close: the decision answered, the hook run, the record moved.
 */
export const PREVIEW_DISPATCH_INTERVAL_MS = 2_000;
export const PREVIEW_SCHEDULE_INTERVAL_MS = 15_000;
const PREVIEW_NOTICES_INTERVAL_MS = 3_000;

/** The cookie that holds the word a browser signs in by on a preview, and how long the word lasts. */
const SIGN_IN_COOKIE = "console_fixture_sign_in";
const SIGN_IN_WORD_MS = 5 * 60_000;

/** The word a browser was given by the page of a person, from its cookies; nothing without one. */
function wordOf(cookies: string | undefined): string | undefined {
  for (const part of (cookies ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === SIGN_IN_COOKIE) {
      const word = value.join("=");
      return /^[0-9a-f]{32}$/.test(word) ? word : undefined;
    }
  }
  return undefined;
}

/** Where the fixture's sign-in lives on a console nobody reaches from outside. */
export const FIXTURE_PATH = "/__fixture";

/**
 * Where the fixture's sign-in lives: a browser begins signing in as one of the fixture's people
 * under `/sign-in`, and the fixture's host would send it back from `/authorize`, answered here.
 * Reached from outside, through a tunnel, the path carries a secret of the run: whoever reaches
 * the sign-in page signs in as the administrator.
 */
const fixturePrefix = (reachedFromOutside: boolean): string =>
  reachedFromOutside ? `${FIXTURE_PATH}/${randomBytes(12).toString("hex")}` : FIXTURE_PATH;

/** What `GET /api/v1/plugins/<key>` says of a plugin's state, as much as this needs. */
const pluginStateSchema = z.object({ state: z.string() });

export interface BrowserConsoleOptions {
  /** The port to listen on; a free one when left out. */
  readonly port?: number | undefined;
  /** The server that makes this console's database, {@link DEV_DATABASE_URL} when left out. */
  readonly databaseUrl?: string | undefined;
  /** The process's environment, for what the plugin host needs of it on this platform. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /**
   * Built plugins of other checkouts, each laid out as the image lays a plugin out, installed
   * beside the fixtures under their package's name and not enabled: for a plugin's author to
   * look at its pages here, enabled on the settings page as the administrator.
   */
  readonly plugins?: readonly { readonly name: string; readonly dir: string }[] | undefined;
  /**
   * The address the console is reached at from outside, a tunnel's origin, which is then its
   * PUBLIC_URL and the origin its own pages are known by; it listens on the loopback still. Left
   * out, where it listens. For a plugin that receives requests from outside: a webhook, a
   * service sending the browser back.
   */
  readonly publicUrl?: string | undefined;
  /**
   * The address its pages are served at on this machine by a server in front of it, which sends
   * it everything but the pages (`pnpm dev`, live-pages.ts): its PUBLIC_URL then, as a public
   * address is, since signing in, a session's cookie, a write and a plugin's frame all go by the
   * origin the browser is on. Nobody reaches it from outside, so the fixture's paths carry no
   * secret. Not with `publicUrl`.
   */
  readonly pagesAt?: string | undefined;
  /**
   * Keep the database when this ends, and start from it when it is there (the one named
   * {@link PREVIEW_DATABASE}), for what cannot be made twice: a token rotated at first use.
   */
  readonly keep?: boolean | undefined;
}

export interface BrowserConsole {
  /** Where it listens, `http://127.0.0.1:<port>`. */
  readonly origin: string;
  /** Where it is reached: the public address given, else where it listens; its PUBLIC_URL. */
  readonly publicUrl: string;
  readonly harness: Harness;
  readonly plugins: Plugins;
  readonly provider: FixtureProvider;
  /**
   * The address a browser opens to sign in as one of the fixture's people: the round trip runs in
   * the browser, and ends on the front page. Without a person, a page that offers each of them.
   */
  signInUrl(person?: string): string;
  /**
   * Stops listening, stops the plugins and drops the database, or leaves it where it is kept
   * (`keep`); discarded, a kept one is dropped too.
   */
  close(options?: { readonly discard?: boolean | undefined }): Promise<void>;
}

/** A port of this machine that nobody listens on now. */
export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/**
 * Starts the console for a browser: a database of its own, the example plugin in a PLUGINS_DIR
 * of its own with its host, the `api` role with the default UI and the fixture provider, and
 * the two routes the browser's sign-in goes through in place of the fixture's host. The example
 * plugin is enabled for every project by the administrator before this answers.
 */
export async function startBrowserConsole(options: BrowserConsoleOptions): Promise<BrowserConsole> {
  const port = options.port ?? (await freePort());
  const origin = `http://127.0.0.1:${port}`;
  if (options.publicUrl !== undefined && options.pagesAt !== undefined) {
    throw new Error("a console reached from outside serves its own pages: publicUrl or pagesAt");
  }
  const publicUrl = options.publicUrl ?? options.pagesAt ?? origin;
  const fixture = fixturePrefix(options.publicUrl !== undefined);
  const web = await loadWebRoot(WEB_DIST).catch((error: unknown) => {
    throw new Error("the default UI is not built: run `pnpm build` first", { cause: error });
  });
  const testDatabase = await createTestDatabase(
    options.databaseUrl ?? DEV_DATABASE_URL,
    options.keep === true ? { name: PREVIEW_DATABASE, keep: true } : {},
  );
  const root = await writePluginsDir(await mkdtemp(join(tmpdir(), "console-browser-")), [
    { name: HELLO_PLUGIN_NAME, dir: HELLO_PLUGIN_DIR },
    { name: "console-plugin-leave", dir: LEAVE_PLUGIN_DIR },
    { name: "console-plugin-gate", dir: GATE_PLUGIN_DIR },
    ...(options.plugins ?? []),
  ]);
  const logger = pino({ level: "warn" }, { write: () => {} });
  const holder: {
    current: Plugins | undefined;
    streams:
      | {
          dispatcher: PluginDispatcher;
          scheduler: PluginScheduler;
          wakes: BoardWakes;
          notices: PluginNotices;
        }
      | undefined;
  } = { current: undefined, streams: undefined };
  const host = new PluginHost({
    entry: HOST_ENTRY,
    allowRead: await allowedReadRoots(root),
    env: hostEnvironment(options.env),
    logger,
    onThreadEnded: (...end) => holder.current?.threadEnded(...end),
    onContext: (call) =>
      holder.current === undefined
        ? Promise.reject(new Error("not started"))
        : holder.current.contextHandler(call),
  });
  try {
    const workspace = await ensureWorkspace(testDatabase.database, {
      name: "Acme",
      now: new Date(),
    });
    const clock = { now: () => new Date() };
    const plugins = new Plugins({
      database: testDatabase.database,
      workspace: async () => workspace,
      host,
      discovery: await discoverPlugins(root),
      memoryMb: 64,
      secrets: createSecrets("a secret for tests, long enough to be one"),
      records: new RecordStore({
        database: testDatabase.database,
        blobs: createPgBlobStore(testDatabase.database),
        clock,
        fileBytesAtMost: undefined,
      }),
      clock,
      logger,
      timeouts: { command: 5_000, query: 5_000, endpoint: 5_000, lifecycle: 5_000 },
      publicUrl,
      // A plugin looked at here is rebuilt under one version: no browser keeps its bundle.
      previewing: true,
    });
    holder.current = plugins;
    await host.start();
    await plugins.start();
    // The hooks and the jobs, in this process, so that what a plugin does when a decision is
    // answered, or on its schedule, is seen here and not only on a deployment.
    const dispatcher = new PluginDispatcher({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins,
      clock,
      logger,
    });
    const scheduler = new PluginScheduler({
      database: testDatabase.database,
      workspace: async () => workspace,
      plugins,
      clock,
      logger,
    });
    // Whom the board tells of what happens on it (ADR-0157), in this process too: what is done
    // here shows up among the notifications of whoever it concerns a few seconds later.
    const wakes = new BoardWakes({
      database: testDatabase.database,
      workspaceId: async () => workspace.id,
      clock,
      logger,
    });
    dispatcher.start(PREVIEW_DISPATCH_INTERVAL_MS);
    scheduler.start(PREVIEW_SCHEDULE_INTERVAL_MS);
    wakes.start();
    // Who is told of a plugin's notice (ADR-0337), soon after the plugin shows it.
    const notices = new PluginNotices({ plugins, clock, logger });
    notices.start(PREVIEW_NOTICES_INTERVAL_MS, 0);
    holder.streams = { dispatcher, scheduler, wakes, notices };
    const provider = createFixtureProvider("gh", {
      authorize: () => `${publicUrl}${fixture}/authorize`,
    });
    // The package's own version, so that the real `console` command, which is held to the
    // console's line (ADR-0025), signs in here and runs a plugin's commands as an agent would.
    const harness = createHarness(testDatabase, {
      providers: [provider],
      admins: [BROWSER_ADMIN],
      plugins,
      origin: publicUrl,
      web,
      version: APP_VERSION,
      clientPolicy: ownVersionTaken(),
      // The feed is woken as a deployment's is, so that what one browser does shows in another
      // at once, and not at the feed's next look of its own.
      live: true,
    });
    const signIn = async (person: string): Promise<string> => {
      try {
        return await harness.signIn(person);
      } catch (error) {
        throw options.keep === true ? keptSignInFailure(person, error) : error;
      }
    };
    const admin = await signIn(BROWSER_ADMIN);
    // The members too, once each, so that the people the fixture knows are the workspace's
    // people before any of them signs in from the browser: someone to grant a role or to name
    // in a setting.
    await signIn("bob");
    await signIn("carol");
    // Enabled once: a database kept from an earlier run has it enabled already.
    const hello = pluginStateSchema.parse(
      await (await harness.request(pluginPath("hello"), { headers: { cookie: admin } })).json(),
    );
    if (hello.state !== "enabled") {
      const enabled = await harness.request(pluginPath("hello", "enable"), {
        method: "POST",
        headers: { cookie: admin, origin: publicUrl, "content-type": "application/json" },
        body: JSON.stringify({ consent: ["people:read"], board: null, projects: "all" }),
      });
      if (enabled.status !== 200) {
        throw new Error(
          `the example plugin could not be enabled: ${enabled.status} ${await enabled.text()}`,
        );
      }
    }

    // The browser's sign-in: who it is for, then the host's answer, then the console's own routes.
    // The console begins a sign-in from its own pages alone (sec-fetch-site), so the page of the
    // person is a page of this origin that goes on to the console's login itself. Whom the host
    // answers for is the browser's own: the page of the person gives it a word, once, that the
    // answer uses up. Whoever reaches the console's login, as anyone may through a tunnel, is
    // sent to the answer's address, which names the run's secret, and is answered nothing there
    // without the word; and the answer goes back to the console's callback, nowhere else.
    const outer = new Hono<AppEnv>();
    // By whichever of this machine's names a browser came, `localhost` above all, it goes on at
    // the console's one origin, where signing in and a plugin's frame work (oneOriginRedirect).
    outer.use("*", async (c, next) => {
      const url = new URL(c.req.url);
      const there = oneOriginRedirect(
        c.req.header("host"),
        publicUrl,
        `${url.pathname}${url.search}`,
      );
      return there === undefined ? next() : c.redirect(there, 307);
    });
    const begun = new Map<string, { readonly person: string; readonly until: number }>();
    const callback = `${publicUrl}${AUTH_ROUTES.callback(provider.key)}`;
    const wordCookie = (value: string, maxAge: number): string =>
      `${SIGN_IN_COOKIE}=${value}; Path=${fixture}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${publicUrl.startsWith("https:") ? "; Secure" : ""}`;
    const people = Object.keys(provider.people);
    outer.get(`${fixture}/sign-in`, (c) =>
      c.html(
        `<!doctype html><meta charset="utf-8"><title>Sign in</title><h1>Sign in as</h1><ul>${people
          .map(
            (person) =>
              `<li><a href="${fixture}/sign-in/${person}">${person}${person === BROWSER_ADMIN ? " (administrator)" : ""}</a></li>`,
          )
          .join("")}</ul>`,
      ),
    );
    outer.get(`${fixture}/sign-in/:person`, (c) => {
      const person = c.req.param("person");
      if (!people.includes(person)) {
        return c.text(`the fixture knows nobody called ${person}`, 404);
      }
      const now = Date.now();
      for (const [word, sign] of begun) {
        if (sign.until <= now) {
          begun.delete(word);
        }
      }
      const word = randomBytes(16).toString("hex");
      begun.set(word, { person, until: now + SIGN_IN_WORD_MS });
      c.header("set-cookie", wordCookie(word, SIGN_IN_WORD_MS / 1000));
      c.header("cache-control", "no-store");
      return c.html(
        `<!doctype html><meta charset="utf-8"><title>Signing in</title><p>Signing in as ${person}…</p><script>location.replace(${JSON.stringify(AUTH_ROUTES.login(provider.key))})</script>`,
      );
    });
    outer.get(`${fixture}/authorize`, (c) => {
      const state = c.req.query("state");
      const redirect = c.req.query("redirect_uri");
      if (state === undefined || redirect !== callback) {
        return c.text("not a sign-in this console began", 400);
      }
      const word = wordOf(c.req.header("cookie"));
      const sign = word === undefined ? undefined : begun.get(word);
      if (word !== undefined) {
        begun.delete(word);
      }
      c.header("set-cookie", wordCookie("", 0));
      c.header("cache-control", "no-store");
      if (sign === undefined || sign.until <= Date.now()) {
        return c.text("no sign-in was begun in this browser: open the address of a person", 403);
      }
      const query = new URLSearchParams({ code: provider.codeFor(sign.person, state), state });
      return c.redirect(`${callback}?${query}`);
    });
    outer.all("*", (c) => harness.app.fetch(c.req.raw, c.env));

    const server = await startServer({
      fetch: outer.fetch,
      host: "127.0.0.1",
      port,
      keepAliveMs: 5_000,
      requestTimeoutMs: 60_000,
      logger,
    });
    return {
      origin,
      publicUrl,
      harness,
      plugins,
      provider,
      signInUrl: (person) =>
        person === undefined
          ? `${publicUrl}${fixture}/sign-in`
          : `${publicUrl}${fixture}/sign-in/${encodeURIComponent(person)}`,
      async close(closing = {}) {
        await server.close(AbortSignal.timeout(2_000));
        await dispatcher.close();
        await scheduler.close();
        await wakes.close();
        await notices.close();
        await plugins.stop();
        await harness.close();
        await testDatabase.drop(closing);
        await rm(root, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await holder.streams?.dispatcher.close().catch(() => undefined);
    await holder.streams?.scheduler.close().catch(() => undefined);
    await holder.streams?.wakes.close().catch(() => undefined);
    await holder.streams?.notices.close().catch(() => undefined);
    await holder.current?.stop().catch(() => undefined);
    await testDatabase.drop().catch(() => undefined);
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * The package's policy on the command, its floor no higher than the package's own version: the
 * real command spawned here is that version, and a floor raised for the release to come
 * (ADR-0038) stands above it until the release makes the package that version.
 */
function ownVersionTaken(): typeof CLIENT_POLICY {
  const floor = parseVersion(CLIENT_POLICY.atLeast);
  const own = parseVersion(APP_VERSION);
  return floor !== undefined && own !== undefined && compareVersions(floor, own) > 0
    ? { ...CLIENT_POLICY, atLeast: APP_VERSION }
    : CLIENT_POLICY;
}
