import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as rest } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import {
  agentPath,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restEventsSchema,
  restNoticesSchema,
  restPluginDetailSchema,
  restPluginsSchema,
  restWritersSchema,
} from "@skillcdn/console/api";
import { eq, inArray, sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzleOf } from "../db/client.js";
import { findInstall } from "../db/queries/plugins.js";
import { pluginInstalls } from "../db/schema.js";
import { discoverPlugins } from "../plugins/discovery.js";
import { PluginDispatcher } from "../plugins/dispatcher.js";
import { Plugins } from "../plugins/registry.js";
import { PluginScheduler } from "../plugins/scheduler.js";
import type { PluginSqlService } from "../plugins/sql.js";
import { Told } from "../plugins/told.js";
import { apiOf, bearer, errorOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness, type Harness } from "../testing/harness.js";
import { pluginApiOf, pluginsOn, startPlugins } from "../testing/plugin-console.js";
import { writePluginsDir } from "../testing/plugins.js";

// A plugin's life on a console (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle"): what is
// said of one that does not load, what it runs as it is enabled and disabled and what comes of that
// failing, the plugins it requires, and a new version that asks more than was consented to. Plugins
// of a few lines, written here as they are installed. Needs PostgreSQL and the compiled host.

interface Written {
  readonly version?: string;
  readonly manifest?: object;
  /** What stands in `console-plugin.json` in place of a manifest. */
  readonly unread?: string;
  /** What the server module exports beside the empty parts of a plugin, or the whole of a module that is none. */
  readonly server?: string;
  readonly module?: string;
}

const sources: string[] = [];
/** Writes the plugins, each under its key, into a PLUGINS_DIR as the image lays one out. */
async function install(root: string, plugins: Readonly<Record<string, Written>>): Promise<string> {
  const source = await mkdtemp(join(tmpdir(), "console-plugin-sources-"));
  sources.push(source);
  const dirs = [];
  for (const [key, { version = "1.0.0", manifest, unread, server = "", module }] of Object.entries(
    plugins,
  )) {
    const name = `console-plugin-${key}`;
    const dir = join(source, key);
    await mkdir(join(dir, "server"), { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name, version, type: "module" }));
    await writeFile(
      join(dir, "console-plugin.json"),
      unread ??
        JSON.stringify({
          key,
          name: { en: key },
          description: { en: "A plugin of a test." },
          pluginApi: 1,
          server: "server/index.js",
          roles: { member: { name: { en: "Member" }, description: { en: "Everyone." } } },
          defaultRole: "member",
          board: { needs: "none" },
          ...manifest,
        }),
    );
    await writeFile(
      join(dir, "server", "index.js"),
      module ??
        `export default {
          pluginApi: 1, collections: [], queries: {}, endpoints: {}, on: {}, jobs: {}, upgrades: [],
          api: {}, onEnable: null, onDisable: null,
          commands: { say: { kind: "command", about: "Says it.", args: {}, roles: null,
            run: async () => ({ text: "said" }) } },
          ${server}
        };`,
    );
    dirs.push({ name, dir });
  }
  return writePluginsDir(root, dirs);
}

const LINES = `{ name: "lines",
  schema: { "~standard": { version: 1, vendor: "test", validate: (value) => ({ value }) } },
  indexes: [], search: [], owner: null, project: "none", read: ["member"], readOwn: [], history: false }`;
/** Keeps a line each time it is enabled and disabled, and fails at either where it is set to. */
const HOOKS: Written = {
  manifest: {
    settings: ["failEnable", "failDisable"].map((key) => ({
      key,
      type: "boolean",
      name: { en: key },
    })),
  },
  server: `
    collections: [${LINES}],
    onEnable: async (ctx) => {
      if (ctx.plugin.settings.failEnable === true) throw new Error("its own words, for the log");
      await ctx.records("lines").create({ line: "enabled" });
    },
    onDisable: async (ctx) => {
      if (ctx.plugin.settings.failDisable === true) throw new Error("its own words, for the log");
      await ctx.records("lines").create({ line: "disabled" });
    },`,
};

/** Counts in its module's memory, works on by itself from its first count on, and ends as it is told to. */
const COUNTS: Written = {
  manifest: {
    settings: [{ key: "end", type: "text", name: { en: "How it ends" } }],
  },
  server: `
    commands: { count: { kind: "command", about: "Counts.", args: {}, roles: null,
      run: async () => {
        globalThis.counted = (globalThis.counted ?? 0) + 1;
        globalThis.ticks ??= setInterval(() => {}, 5);
        return { text: String(globalThis.counted), data: { pid: process.pid } };
      } },
      stay: { kind: "command", about: "Stays.", args: {}, roles: null, run: () => new Promise(() => {}) } },
    onDisable: async (ctx) => {
      if (ctx.plugin.settings.end === "fails") throw new Error("it fails");
      if (ctx.plugin.settings.end === "hangs") await new Promise(() => {});
    },`,
};

/** Ends its thread by itself, with words of its own, whoever calls it. */
const FALL = `() => new Promise(() => { setImmediate(() => { throw new Error("words of its own"); }); })`;
const FALLS: Written = {
  manifest: { capabilities: ["endpoints"] },
  server: `
    endpoints: { open: { kind: "endpoint", about: "Open.", auth: "webhook", methods: ["POST"], roles: null, secret: null, headers: [],
      run: ${FALL} } },
    commands: { fall: { kind: "command", about: "Falls.", args: {}, roles: null, run: ${FALL} } },`,
};

/** Ends its thread at the first event it hears, and hears it well at the next try, in a process that remembers nothing. */
const TRIPS: Written = {
  manifest: { capabilities: ["events:console"] },
  server: `
    collections: [${LINES}],
    on: { "console:task.created": async (ctx) => {
      const { items } = await ctx.records("lines").list();
      await ctx.records("lines").create({ line: "try" });
      if (items.length === 0) await (${FALL})();
    } },`,
};

/** Has a job whose first run fails, and each after it ends its thread. */
const OFTEN: Written = {
  manifest: { capabilities: ["jobs"] },
  server: `
    collections: [${LINES}],
    jobs: { sweep: { about: "Sweeps.", every: "PT5M", run: async (ctx) => {
      const { items } = await ctx.records("lines").list();
      await ctx.records("lines").create({ line: "run" });
      if (items.length === 0) throw new Error("words of its own");
      await (${FALL})();
    } } },`,
};

/** Works by itself too, by a hook and a job, says whose an account at a messenger is, and keeps a line as it is disabled. */
const GROWS: Written = {
  manifest: { capabilities: ["events:console", "jobs", "people:accounts"] },
  server: `
    collections: [${LINES}],
    on: { "console:task.created": async () => {} },
    jobs: { sweep: { about: "Sweeps.", every: "PT1H", run: async () => {} } },
    commands: {
      say: { kind: "command", about: "Says it.", args: {}, roles: null,
        run: async () => ({ text: "said" }) },
      vouch: { kind: "command", about: "Says whose an account is.", args: {}, roles: null,
        run: async (ctx) => {
          await ctx.console.accounts.put({ messenger: "slack", workspace: "T0ACME", account: "U0BOB",
            personId: ctx.caller.person.id });
          return { text: "vouched" };
        } },
    },
    onDisable: async (ctx) => {
      await ctx.records("lines").create({ line: "disabled" });
    },`,
};

/** What a call gets on a machine that has much else to do. */
const LONG = { command: 30_000, query: 30_000, endpoint: 30_000, hook: 30_000, job: 30_000 };

const h = pluginsOn(
  process.env,
  {},
  {
    prepare: async (root) => {
      await install(root, {
        base: { version: "1.2.0" },
        needs: { manifest: { requires: { base: "^1.0.0" } } },
        ahead: { manifest: { requires: { base: "^2.0.0" } } },
        broken: { module: "throw new Error('it does not load');" },
        hooks: HOOKS,
        grows: GROWS,
        counts: COUNTS,
        falls: FALLS,
        late: {},
        older: {},
        trips: TRIPS,
        often: OFTEN,
      });
    },
    // Short, for the plugin that hangs as it is turned off.
    plugins: () => ({ timeouts: { ...LONG, lifecycle: 5_000 } }),
  },
);
const { get, send, readAs, makeAgent, commandOf } = apiOf(h);
const { enable, detailOf, invoke, invoked } = pluginApiOf(h);
let admin: string;
let member: string;

beforeAll(async () => {
  admin = await h.signIn("alice");
  member = await h.signIn("bob");
}, 120_000);
afterAll(async () => {
  for (const source of sources) {
    await rm(source, { recursive: true, force: true });
  }
});

const enabling = (key: string, body: object = {}) =>
  send(admin, "POST", pluginPath(key, "enable"), {
    consent: [],
    board: null,
    projects: "all",
    ...body,
  });
const disabling = (key: string) => send(admin, "POST", pluginPath(key, "disable"), {});
const refused = async (answer: Response) => [answer.status, await errorOf(answer)];

describe("a plugin that does not load", () => {
  it("is listed to an administrator with why, is not enabled, and keeps no other from running", async () => {
    const { items } = await readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
    const broken = items.find(({ key }) => key === "broken");
    expect(broken?.problems).toEqual([expect.stringContaining("it does not load")]);
    // In its own words, which the pages mark as such, beside the reason they have words for.
    expect(broken?.reasons).toEqual([
      { why: "load", said: expect.stringContaining("it does not load") },
    ]);
    expect(items.filter(({ problems }) => problems.length > 0).map(({ key }) => key)).toEqual([
      "broken",
    ]);
    expect(await refused(await enabling("broken"))).toEqual([503, "plugin.unavailable"]);
    expect((await detailOf(admin, "broken")).consent ?? []).toEqual([]);
  });

  it("is said to have failed by no process that ended while it was loading it, at its start or later", async () => {
    await enable(admin, "late", { consent: [] });
    const failed = async () => {
      const answer = await get(admin, `${pluginPath("late", "events")}?kind=plugin.failed`);
      return ((await answer.json()) as { items: { data: { problem: string } }[] }).items.map(
        ({ data }) => data.problem,
      );
    };
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    // One that never comes to its end: what loads it is at it until it ends itself.
    const hangs = { late: { module: "await new Promise(() => setInterval(() => {}, 1_000));" } };
    const begun = () =>
      startPlugins({
        database: h.database,
        workspace: h.workspace,
        root,
        env: process.env,
        clock: { now: () => new Date() },
        logger: pino({ level: "silent" }),
        with: { failedForMs: 50 },
      });

    await install(root, hangs);
    const starts = vi.spyOn(Plugins.prototype, "start");
    const first = begun();
    await vi.waitFor(() => expect(starts).toHaveBeenCalled(), { timeout: 10_000 });
    await rest(500);
    const [starting] = starts.mock.contexts as Plugins[];
    await starting?.stop();
    starts.mockRestore();
    await first;
    expect(await failed()).toEqual([]);

    await install(root, { late: { module: "throw new Error('not yet');" } });
    const later = await begun();
    try {
      const told = await failed();
      expect(told).toEqual([expect.stringContaining("not yet")]);
      await install(root, hangs);
      await rest(100);
      // Asked for again by the look for hooks, which waits for nothing.
      await later.plugins.hookTargets();
      await rest(500);
      await later.plugins.stop();
      expect(await failed()).toEqual(told);
    } finally {
      await later.plugins.stop();
    }
    expect((await disabling("late")).status).toBe(200);
  }, 120_000);

  it("is a notice to the administrators once it lasts where it is on, until it loads (ADR-0404)", async () => {
    await enable(admin, "late", { consent: [] });
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    let now = new Date();
    const begun = async (written: Readonly<Record<string, Written>>) =>
      (
        await startPlugins({
          database: h.database,
          workspace: h.workspace,
          root: await install(root, written),
          env: process.env,
          clock: { now: () => now },
          logger: pino({ level: "silent" }),
          with: { failedForMs: 50 },
        })
      ).plugins;
    const plugins = await begun({ late: { module: "throw new Error('not yet');" } });
    try {
      const late = { key: "late", name: { en: "late" }, version: "1.0.0" };
      const problem = {
        words: expect.stringContaining("not yet"),
        reason: expect.objectContaining({ why: "load" }),
      };
      const failed = { ...late, what: "failed", problems: [problem] };
      const since = now;
      const stands = { ...failed, since, settlesMs: 600_000, unsure: false };
      expect(await plugins.standing()).toEqual([stands]);
      expect(await plugins.tellOfNotices(now)).toBe(0);
      now = new Date(now.getTime() + 600_000);
      expect(await plugins.standing()).toEqual([stands]);
      expect(await plugins.tellOfNotices(now)).toBe(1);
      expect(await plugins.tellOfNotices(now)).toBe(0);
      await install(root, { late: {} });
      await vi.waitFor(
        async () => {
          await plugins.hookTargets();
          expect(await plugins.standing()).toEqual([
            { ...late, what: undefined, problems: [], since: undefined, unsure: false },
          ]);
        },
        { timeout: 30_000, interval: 100 },
      );
      expect(await plugins.tellOfNotices(now)).toBe(0);
      now = new Date(now.getTime() + 600_000);
      expect(await plugins.tellOfNotices(now)).toBe(1);
      expect(await plugins.tellOfNotices(now)).toBe(0);
    } finally {
      await plugins.stop();
    }
    // A workspace nobody uses is looked at by a process that has just begun, each time (ADR-0372).
    now = new Date(now.getTime() + 7_200_000);
    const told: number[] = [];
    for (let look = 0; look < 4; look += 1) {
      const anew = await begun({ late: { module: "throw new Error('not again');" } });
      try {
        told.push(await anew.tellOfNotices(now));
      } finally {
        await anew.stop();
      }
      now = new Date(now.getTime() + 300_000);
    }
    expect(told).toEqual([0, 0, 1, 0]);
    // One that is on and is not there any more is said at once: nothing brings it back by itself.
    const without = await begun({ base: {} });
    try {
      expect(await without.standing()).toEqual([
        expect.objectContaining({ key: "late", what: "missing", unsure: false }),
      ]);
    } finally {
      await without.stop();
    }
    expect((await disabling("late")).status).toBe(200);
    expect(await h.plugins.standing()).toEqual([]);
  }, 120_000);
});

describe("a plugin that is on, on a console that does not carry it as it did", () => {
  /** Another console over the same database, whose image carries these plugins; ended by `end`. */
  const consoleWith = async (carried: Readonly<Record<string, Written>>) => {
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    const { plugins } = await startPlugins({
      database: h.database,
      workspace: h.workspace,
      root: await install(root, carried),
      env: process.env,
      clock: { now: () => new Date() },
      logger: pino({ level: "silent" }),
    });
    const there = createHarness(h.testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      plugins,
    });
    const api = apiOf(there);
    return {
      ...api,
      root,
      listed: async (as: string) =>
        (await api.readAs(restPluginsSchema, as, REST_ROUTES.plugins)).items,
      end: async () => {
        await plugins.stop();
        await there.close();
      },
    };
  };

  it("stays on an administrator's list with why where its package is gone, and is turned off there", async () => {
    await enable(admin, "base", { consent: [] });
    const gone = {
      key: "base",
      version: "1.2.0",
      state: "failed",
      problems: ["its package is not in this image"],
      reasons: [{ why: "not_installed" }],
      pages: [],
    };
    // A console with no plugins at all, and one with another.
    const none = createHarness(h.testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
    });
    const there = await consoleWith({ falls: {} });
    try {
      const { items } = await apiOf(none).readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
      expect(items).toEqual([expect.objectContaining(gone)]);
      expect(await there.listed(admin)).toEqual([
        expect.objectContaining(gone),
        expect.objectContaining({ key: "falls", state: "installed", reasons: [] }),
      ]);
      // Nothing of it is a member's to use, and it is none of theirs to know.
      expect(await there.listed(member)).toEqual([]);
      expect((await there.get(member, pluginPath("base"))).status).toBe(404);
      const detail = await there.readAs(restPluginDetailSchema, admin, pluginPath("base"));
      expect(detail).toMatchObject({ ...gone, enabledAt: expect.any(String) });
      // What happened with it is read on its page still, by an administrator alone.
      const { items: happened } = await there.readAs(restEventsSchema, admin, detail.events);
      expect(happened.map(({ kind }) => kind)).toContain("plugin.enabled");
      expect((await there.get(member, detail.events)).status).toBe(404);
      const off = await there.send(admin, "POST", pluginPath("base", "disable"), {});
      expect(off.status, await off.clone().text()).toBe(200);
      expect(restPluginDetailSchema.parse(await off.json())).toMatchObject({
        ...gone,
        enabledAt: null,
      });
      expect((await there.listed(admin)).map(({ key }) => key)).toEqual(["falls"]);
      expect((await detailOf(admin, "base")).state).toBe("disabled");
      expect(
        await refused(await there.send(admin, "POST", pluginPath("lost", "disable"), {})),
      ).toEqual([404, "plugin.not_found"]);
    } finally {
      await there.end();
      await none.close();
    }
  }, 120_000);

  it.each([
    ["is no JSON", "{ not JSON", /^console-plugin\.json could not be read: /],
    ["names no key", '{ "name": { "en": "Older" } }', /^console-plugin\.json: key: /],
    ["has a key that is none", '{ "key": "Older!" }', /^console-plugin\.json: key: /],
  ])(
    "is on the list once, with what is wrong in its package, where its manifest %s",
    async (_how, unread, words) => {
      await enable(admin, "older", { consent: [] });
      const there = await consoleWith({ falls: {}, older: { version: "1.1.0", unread } });
      const unwell = { key: "older", version: "1.1.0", state: "failed" };
      try {
        for (const as of [admin, member]) {
          const [first, ...others] = (await there.listed(as)).filter(({ key }) => key !== "falls");
          expect(others).toEqual([]);
          expect(first).toMatchObject(unwell);
          expect(first?.problems[0]).toMatch(words);
          expect(first?.reasons?.map(({ why }) => why)).toContain("package");
          expect(first?.reasons?.map(({ why }) => why)).not.toContain("not_installed");
        }
        // Its page is its own, the board is told why it stopped, and what it keeps is to be had.
        const page = await there.readAs(restPluginDetailSchema, admin, pluginPath("older"));
        expect(page).toMatchObject({ ...unwell, enabledAt: expect.any(String) });
        const { items } = await there.readAs(
          restEventsSchema,
          admin,
          `${page.events}?kind=plugin.failed`,
        );
        expect(items[0]?.data.problem).toMatch(words);
        const kept = await there.get(admin, pluginPath("older", "export"));
        expect([kept.status, await kept.text()]).toEqual([200, expect.stringContaining('"older"')]);
        const off = await there.send(admin, "POST", pluginPath("older", "disable"), {});
        expect(off.status, await off.clone().text()).toBe(200);
        expect((await there.listed(admin)).map(({ key }) => key)).toEqual(["falls", "older"]);
      } finally {
        await there.end();
      }
    },
    120_000,
  );

  it("says where its files are from the plugins' directory, and nobody where that is on the server", async () => {
    for (const key of ["base", "older"]) {
      await enable(admin, key, { consent: [] });
    }
    const there = await consoleWith({
      base: { module: 'import "./gone.js"; export default {};' },
      older: { manifest: { console: "<0.1.0" } },
      late: {},
    });
    try {
      const unread = join(there.root, "node_modules", "console-plugin-late");
      await rm(join(unread, "console-plugin.json"));
      const again = await discoverPlugins(there.root);
      expect(JSON.stringify(again.failed)).toContain(JSON.stringify(there.root).slice(1, -1));

      const own = await there.listed(member);
      const [base] = own;
      expect(own.map(({ key }) => key)).toEqual(["base", "older"]);
      expect(base?.reasons).toEqual([{ why: "load", said: expect.any(String) }]);
      const where = join("node_modules", "console-plugin-base", "server", "gone.js");
      for (const words of [base?.problems[0], base?.reasons?.[0]?.said]) {
        expect(words?.replaceAll("\\", "/")).toContain(`'${where.replaceAll("\\", "/")}'`);
      }
      // Nor does the board say it, which was told as the console began.
      const events = await get(member, `${pluginPath("base", "events")}?kind=plugin.failed`);
      const told = await events.text();
      expect(told).toContain("gone.js");
      for (const said of [JSON.stringify(own), JSON.stringify(await there.listed(admin)), told]) {
        for (const place of [there.root, tmpdir(), process.cwd()]) {
          expect(said).not.toContain(JSON.stringify(place).slice(1, -1));
          expect(said).not.toContain(pathToFileURL(place).href);
        }
      }
    } finally {
      await there.end();
    }
    for (const key of ["base", "older"]) {
      expect((await disabling(key)).status, key).toBe(200);
    }
  }, 120_000);
});

describe("a plugin that requires another", () => {
  it("is enabled once the other is, in a version it names, and holds it there", async () => {
    expect(await refused(await enabling("needs"))).toEqual([409, "plugin.requires"]);
    await enable(admin, "base", { consent: [] });
    // `base` is 1.2.0: one of the two asks for that, and the other for what is not installed.
    const ahead = await enabling("ahead");
    expect(await ahead.clone().text()).toContain("the plugin requires base ^2.0.0; 1.2.0");
    expect(await refused(ahead)).toEqual([409, "plugin.requires"]);
    await enable(admin, "needs", { consent: [] });
    expect(await refused(await disabling("base"))).toEqual([409, "plugin.required_by"]);
    expect((await invoked(member, "base", ["say"])).text).toBe("said");
    expect((await disabling("needs")).status).toBe(200);
    expect((await disabling("base")).status).toBe(200);
    expect(await refused(await invoke(member, "base", ["say"]))).toEqual([409, "plugin.disabled"]);
  });
});

describe("a plugin that is turned off", () => {
  /** What it counted to, and the process it counts in. */
  const counted = async (by: Pick<ReturnType<typeof apiOf>, "send"> = { send }) => {
    const answer = await by.send(member, "POST", pluginPath("counts", "invoke"), {
      argv: ["count"],
    });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { text, data } = (await answer.json()) as { text: string; data: { pid: number } };
    return { count: Number(text), pid: data.pid };
  };
  const isUp = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };

  it.each(["well", "fails", "hangs"])(
    "leaves no host once its end was run, which goes %s, and begins with nothing as it is turned on again",
    async (end) => {
      await enable(admin, "counts", { consent: [], settings: { end } });
      const { count, pid } = await counted();
      expect(count).toBe(1);
      expect(await counted()).toEqual({ count: 2, pid });
      expect((await disabling("counts")).status).toBe(200);
      expect(isUp(pid)).toBe(false);
      await enable(admin, "counts", { consent: [] });
      const again = await counted();
      expect(again.count).toBe(1);
      expect(again.pid).not.toBe(pid);
      expect((await disabling("counts")).status).toBe(200);
      expect(isUp(again.pid)).toBe(false);
    },
    90_000,
  );

  it("has no host in another process either, a moment later, nor one that remembers where it is on again before that", async () => {
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    const { plugins } = await startPlugins({
      database: h.database,
      workspace: h.workspace,
      root: await install(root, { counts: COUNTS }),
      env: process.env,
      clock: { now: () => new Date() },
      logger: pino({ level: "silent" }),
      with: { offLookMs: 2_000, timeouts: LONG },
    });
    const other = createHarness(h.testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      plugins,
    });
    try {
      const there = apiOf(other);
      await enable(admin, "counts", { consent: [] });
      const first = await counted(there);
      expect(await counted(there)).toEqual({ count: 2, pid: first.pid });
      // Off and on here, faster than the other looks: it is asked by whoever it was turned on for last.
      expect((await disabling("counts")).status).toBe(200);
      await enable(admin, "counts", { consent: [] });
      const second = await counted(there);
      expect(second.count).toBe(1);
      expect(isUp(first.pid)).toBe(false);
      // Off, and nobody calls it there again: what was at work in it is cut off with it.
      const from = performance.now();
      const atWork = there.send(member, "POST", pluginPath("counts", "invoke"), { argv: ["stay"] });
      expect((await disabling("counts")).status).toBe(200);
      expect((await atWork).status).toBe(503);
      expect(performance.now() - from).toBeLessThan(LONG.command);
      await vi.waitFor(() => expect(isUp(second.pid)).toBe(false), {
        timeout: 10_000,
        interval: 50,
      });
    } finally {
      await plugins.stop();
      await other.close();
    }
  }, 120_000);

  it("is purged with no host left of it", async () => {
    await enable(admin, "counts", { consent: [] });
    const { pid } = await counted();
    expect((await disabling("counts")).status).toBe(200);
    expect(
      (await send(admin, "POST", pluginPath("counts", "purge"), { confirm: "counts" })).status,
    ).toBe(204);
    expect(isUp(pid)).toBe(false);
  }, 60_000);
});

describe("a plugin that was ended", () => {
  it("says why to who called it and, once an hour, among its events, and nothing of it to a stranger", async () => {
    await enable(admin, "falls", { consent: ["endpoints"] });
    const ended = { why: "itself" };
    const first = await invoke(member, "falls", ["fall"]);
    expect(first.status).toBe(503);
    expect(await first.json()).toEqual({
      error: {
        code: "plugin.unavailable",
        message:
          "the plugin was ended: it crashed or stopped by itself; if this goes on, tell whoever makes it",
        ended,
      },
    });
    const events = async () => {
      const answer = await get(admin, `${pluginPath("falls", "events")}?kind=plugin.failed`);
      return ((await answer.json()) as { items: { data: unknown }[] }).items.map(
        ({ data }) => data,
      );
    };
    await vi.waitFor(async () => expect(await events()).toHaveLength(1), { timeout: 10_000 });
    // By nobody a member is: asked until its host is back, which ended soon after it began.
    const strangers = await vi.waitFor(
      async () => {
        const answer = await h.app.request(pluginPath("falls", "x", "open"), { method: "POST" });
        const body = (await answer.json()) as { error: { message: string } };
        expect(body.error.message).toBe("The plugin did not answer.");
        return { status: answer.status, body };
      },
      { timeout: 30_000, interval: 250 },
    );
    expect(strangers).toEqual({
      status: 503,
      body: { error: { code: "plugin.unavailable", message: "The plugin did not answer." } },
    });
    expect(await events()).toEqual([
      {
        key: "falls",
        problem: "the plugin was ended: it crashed or stopped by itself",
        ended,
      },
    ]);
    expect((await disabling("falls")).status).toBe(200);
  }, 90_000);
});

describe("a plugin that was ended in a workspace that is used now and then", () => {
  // A deployment of several workspaces makes all of it for one look and lets go of it: what the
  // process keeps of its workspaces is beside them, and the rest stands in the database.
  const told = new Told();
  const looksAt = async (plugins: Readonly<Record<string, Written>>) => {
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    await install(root, plugins);
    return async (now = new Date()) => {
      const clock = { now: () => now };
      const logger = pino({ level: "silent" });
      const made = await startPlugins({
        database: h.database,
        workspace: h.workspace,
        root,
        env: process.env,
        clock,
        logger,
        with: { timeouts: LONG, told: { by: told, as: (key) => `north ${key}` } },
      });
      try {
        const common = {
          database: h.database,
          workspace: async () => h.workspace,
          plugins: made.plugins,
          clock,
          logger,
        };
        await new PluginDispatcher({ ...common, backoffMs: () => 0 }).dispatch();
        await new PluginScheduler(common).tick();
        return await made.plugins.standing();
      } finally {
        await made.plugins.stop();
      }
    };
  };
  const itemsOf = async (as: string, path: string) =>
    ((await (await get(as, path)).json()) as { items: { data: object }[] }).items;
  const failed = async (key: string) =>
    (await itemsOf(admin, `${pluginPath(key, "events")}?kind=plugin.failed`)).map(
      ({ data }) => data,
    );
  const ended = { why: "itself" };
  const end = { problem: "the plugin was ended: it crashed or stopped by itself", ended };

  it("says so among its events once its hook goes well at a later look, and not before", async () => {
    const { key: project } = await h.project(admin, { key: "trips-board", name: "Trips" });
    await enable(admin, "trips", { consent: ["events:console"] });
    const look = await looksAt({ trips: TRIPS });
    await look();
    const task = await send(admin, "POST", projectPath(project, "tasks"), { title: "A page" });
    expect(task.status).toBe(201);
    const tries = async () =>
      (await itemsOf(member, pluginPath("trips", "records", "lines"))).length;
    await look();
    expect([await tries(), await failed("trips")]).toEqual([1, []]);
    await look();
    expect([await tries(), await failed("trips")]).toEqual([2, [{ key: "trips", ...end }]]);
    expect((await disabling("trips")).status).toBe(200);
  }, 120_000);

  it("says so of its job once an hour, by the job's own event or where none is due by another", async () => {
    await enable(admin, "often", { consent: ["jobs"] });
    const look = await looksAt({ often: OFTEN });
    let at = Date.now();
    const after = async (minutes: number) => {
      at += minutes * 60_000;
      await look(new Date(at));
      return failed("often");
    };
    await after(0);
    // Its first run fails by itself, and that is the job's event of this hour.
    const [own, ...none] = await after(6);
    expect([own, none]).toEqual([{ key: "often", problem: expect.any(String) }, []]);
    // Each run after it ends the plugin.
    const both = [{ key: "often", ...end }, own];
    for (const minutes of [6, 6, 6]) {
      expect(await after(minutes)).toEqual(both);
    }
    const during = { kind: "job", name: "sweep" };
    const [again, ...before] = await after(60);
    expect([again, before]).toEqual([expect.objectContaining({ ended, during }), both]);
    expect(await after(6)).toEqual([again, ...both]);
    // It failed for more than an hour by now, which the administrators have a notice of (ADR-0404).
    expect(await look(new Date(at + 60_000))).toContainEqual(
      expect.objectContaining({ key: "often", what: "job", problems: [], unsure: false }),
    );
    expect((await disabling("often")).status).toBe(200);
  }, 120_000);
});

describe("what a plugin does as it is enabled and disabled", () => {
  const lines = async () => {
    const answer = await get(member, pluginPath("hooks", "records", "lines"));
    const { items } = (await answer.json()) as { items: { data: { line: string } }[] };
    return items.map(({ data }) => data.line).toSorted();
  };

  it("keeps it from being enabled where it fails, with none of its words told", async () => {
    const answer = await enabling("hooks", { settings: { failEnable: true } });
    expect(await answer.clone().text()).not.toContain("its own words");
    expect(await refused(answer)).toEqual([500, "plugin.failed"]);
    expect(await refused(await invoke(member, "hooks", ["say"]))).toEqual([409, "plugin.disabled"]);
  });

  it("runs once each time, and one that fails at its end is disabled all the same", async () => {
    await enable(admin, "hooks", { consent: [], settings: { failEnable: false } });
    expect(await lines()).toEqual(["enabled"]);
    expect((await disabling("hooks")).status).toBe(200);
    await enable(admin, "hooks", { consent: [], settings: { failDisable: true } });
    expect(await lines()).toEqual(["disabled", "enabled", "enabled"]);
    expect((await disabling("hooks")).status).toBe(200);
    expect(await refused(await invoke(member, "hooks", ["say"]))).toEqual([409, "plugin.disabled"]);
  });

  it("keeps both of two settings that are saved at once", async () => {
    const save = (values: object) =>
      send(admin, "PATCH", pluginPath("hooks", "settings"), { values });
    const kept = async () =>
      (await detailOf(admin, "hooks")).settings.map(({ key, value }) => [key, value]);
    await enable(admin, "hooks", { consent: [] });
    expect((await disabling("hooks")).status).toBe(200);
    for (let round = 0; round < 5; round += 1) {
      expect((await save({ failEnable: null, failDisable: null })).status).toBe(200);
      const answers = await Promise.all([save({ failEnable: true }), save({ failDisable: true })]);
      expect(answers.map(({ status }) => status)).toEqual([200, 200]);
      expect(await kept()).toEqual([
        ["failEnable", true],
        ["failDisable", true],
      ]);
    }
    expect((await save({ failEnable: null, failDisable: null })).status).toBe(200);
    expect(await kept()).toEqual([
      ["failEnable", null],
      ["failDisable", null],
    ]);
  });
});

describe("a new version of a plugin that asks more than was consented to", () => {
  const before = ["events:console", "jobs", "people:accounts"];
  const more = [...before, "people:read"];
  /** A console that starts with the new version, on the database of the one that runs the version before. */
  let later: Harness;
  let plugins: Plugins;
  let api: ReturnType<typeof apiOf>;
  /** The credential of an agent account's command, which asks who wrote to it. */
  let mira: string;

  beforeAll(async () => {
    await enable(admin, "grows", { consent: before });
    expect((await invoked(member, "grows", ["vouch"])).text).toBe("vouched");
    await makeAgent(admin, { login: "carol", handle: "mira", name: "Mira" });
    mira = await commandOf(await h.signIn("carol"));
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    ({ plugins } = await startPlugins({
      database: h.database,
      workspace: h.workspace,
      root: await install(root, {
        grows: { ...GROWS, version: "1.1.0", manifest: { capabilities: more } },
      }),
      env: process.env,
      clock: { now: () => new Date() },
      logger: pino({ level: "silent" }),
    }));
    later = createHarness(h.testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      plugins,
    });
    api = apiOf(later);
  }, 120_000);
  afterAll(async () => {
    await plugins?.stop();
    await later?.close();
  });

  const say = () => api.send(member, "POST", pluginPath("grows", "invoke"), { argv: ["say"] });
  const states = async (as: string) =>
    (await api.readAs(restPluginsSchema, as, REST_ROUTES.plugins)).items.map(({ key, state }) => [
      key,
      state,
    ]);
  const enabledAt = async () =>
    (await api.readAs(restPluginsSchema, admin, REST_ROUTES.plugins)).items[0]?.enabledAt;
  /** Whether a console was told whose Bob's account at the messenger is. */
  const told = async (on: ReturnType<typeof apiOf>) =>
    (
      await on.sendAs(
        restWritersSchema,
        bearer(mira),
        "POST",
        agentPath("me", "writers"),
        { messenger: "slack", accounts: [{ workspace: "T0ACME", account: "U0BOB" }] },
        200,
      )
    ).items.map((one) => one.told);
  /** What the front page there says of the plugin (ADR-0404). */
  const notices = async (as: string) =>
    (await api.readAs(restNoticesSchema, as, REST_ROUTES.notices)).items
      .filter(({ key, item }) => key === "plugin" && item === "grows")
      .map(({ what }) => what);
  /** What the plugin does with nobody asking: the hooks and the jobs it is run for, and what a run of one answers. */
  const byItself = async (on: Plugins) => ({
    hooks: (await on.hookTargets())
      .filter(({ key }) => key === "grows")
      .flatMap((one) => one.hooks),
    jobs: (await on.jobTargets())
      .filter(({ key }) => key === "grows")
      .flatMap((one) => Object.keys(one.jobs)),
    ran: (await on.runJob("grows", "sweep")).ok,
  });
  const running = { hooks: ["console:task.created"], jobs: ["sweep"], ran: true };
  const still = { hooks: [], jobs: [], ran: false };

  it("does nothing until an administrator consents, on a console that starts with it", async () => {
    expect(await states(admin)).toEqual([["grows", "needs_consent"]]);
    const listed = await api.readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
    expect(listed.items[0]?.reasons).toEqual([
      { why: "consent", capabilities: more.filter((one) => !before.includes(one)) },
    ]);
    expect(await refused(await say())).toEqual([409, "plugin.needs_consent"]);
    expect(await byItself(plugins)).toEqual(still);
    expect(await told(api)).toEqual([false]);
    expect([await notices(admin), await notices(member)]).toEqual([["needs_consent"], []]);
    const consented = await api.send(admin, "POST", pluginPath("grows", "enable"), {
      consent: more,
      board: null,
      projects: "all",
    });
    expect(consented.status, await consented.clone().text()).toBe(200);
    expect((await say()).status).toBe(200);
    expect(await byItself(plugins)).toEqual(running);
    expect(await told(api)).toEqual([true]);
    expect(await notices(admin)).toEqual([]);
  });

  it("waits again, with nothing started anew, where the version before is enabled beside it", async () => {
    // A process of the version before, still up beside this one, enables it with what that
    // version asks, and runs it.
    await enable(admin, "grows", { consent: before });
    expect((await invoked(member, "grows", ["say"])).text).toBe("said");
    expect(await byItself(h.plugins)).toEqual(running);
    expect(await told(apiOf(h))).toEqual([true]);
    // Here nothing of it does anything: no command, no hook, no job, and no word of its counts.
    expect(await refused(await say())).toEqual([409, "plugin.needs_consent"]);
    expect(await states(admin)).toEqual([["grows", "needs_consent"]]);
    // There is something to disable, though not by the state of this console.
    expect(await enabledAt()).toEqual(expect.any(String));
    expect(await byItself(plugins)).toEqual(still);
    expect(await told(api)).toEqual([false]);
    // And a member is told of none, as of any plugin that is not enabled.
    expect(await states(member)).toEqual([]);
  });

  it("is disabled before it is purged where another console still runs it, and runs its end", async () => {
    const at = (route: string) => pluginPath("grows", route);
    const purge = () => api.send(admin, "POST", at("purge"), { confirm: "grows" });
    expect(await refused(await purge())).toEqual([409, "plugin.conflict"]);
    expect((await invoked(member, "grows", ["say"])).text).toBe("said");
    expect((await api.send(admin, "POST", at("disable"), {})).status).toBe(200);
    expect(await enabledAt()).toBeNull();
    expect(await refused(await invoke(member, "grows", ["say"]))).toEqual([409, "plugin.disabled"]);
    await enable(admin, "grows", { consent: before });
    const answer = await get(member, pluginPath("grows", "records", "lines"));
    const { items } = (await answer.json()) as { items: { data: { line: string } }[] };
    expect(items.map(({ data }) => data.line)).toEqual(["disabled"]);
    expect((await disabling("grows")).status).toBe(200);
    expect((await purge()).status).toBe(204);
  });

  /**
   * What is kept of it, and which plugins' schemas were seen to, once another process has
   * started with a version that asks `capabilities`. It has read the installs before
   * `meanwhile`, and comes to this one as that ends or says so: the plugin before it waits for
   * its schema until then.
   */
  const startedAround = async (
    capabilities: readonly string[],
    meanwhile: (comesToIt: () => void) => Promise<unknown>,
  ) => {
    await enable(admin, "counts", { consent: [] });
    await enable(admin, "grows", { consent: before });
    // As in a deployment that gives its plugins a schema, which this one does not.
    await drizzleOf(h.database)
      .update(pluginInstalls)
      .set({ consent: sql`${pluginInstalls.consent} || '["storage:sql"]'` })
      .where(inArray(pluginInstalls.key, ["counts", "grows"]));
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    await install(root, {
      counts: { ...COUNTS, version: "1.1.0" },
      grows: { ...GROWS, version: "1.1.0", manifest: { capabilities } },
    });
    const schemas: string[] = [];
    const waits = Promise.withResolvers<void>();
    const goesOn = Promise.withResolvers<void>();
    const starting = startPlugins({
      database: h.database,
      workspace: h.workspace,
      root,
      env: process.env,
      clock: { now: () => new Date() },
      logger: pino({ level: "silent" }),
      with: {
        sql: {
          available: async () => true,
          provision: (key: string) => {
            schemas.push(key);
            waits.resolve();
            return goesOn.promise;
          },
          stop: async () => {},
        } as unknown as PluginSqlService,
      },
    });
    try {
      await Promise.race([waits.promise, starting]);
      await meanwhile(goesOn.resolve);
    } finally {
      goesOn.resolve();
      await (await starting).plugins.stop();
      expect((await disabling("counts")).status).toBe(200);
    }
    return { schemas, kept: await findInstall(h.database, h.workspace.id, "grows") };
  };

  it("runs on what an administrator consents to while another process starts with it", async () => {
    const { kept } = await startedAround(more, async () => {
      const consented = await api.send(admin, "POST", pluginPath("grows", "enable"), {
        consent: more,
        board: null,
        projects: "all",
      });
      expect(consented.status, await consented.clone().text()).toBe(200);
    });
    expect(kept).toMatchObject({ state: "enabled", consent: more });
    expect((await say()).status).toBe(200);
  });

  it.each([
    ["asks more", more],
    ["asks no more", before],
  ])(
    "stays disabled where an administrator disables it while another process starts, with a version that %s",
    async (_asks, asked) => {
      const { kept, schemas } = await startedAround(asked, async () => {
        expect((await api.send(admin, "POST", pluginPath("grows", "disable"), {})).status).toBe(
          200,
        );
      });
      expect(kept?.state).toBe("disabled");
      // And nothing is made for it, which a purge may have taken away by then.
      expect(schemas).toEqual(["counts"]);
    },
  );

  it.each([
    ["consented to", { state: "enabled", consent: more }],
    ["disabled", { state: "disabled" }],
  ])(
    "is as it was written where it was being %s as another process came to write that it waits",
    async (_how, written) => {
      const { kept, schemas } = await startedAround(more, (comesToIt) =>
        drizzleOf(h.database).transaction(async (tx) => {
          await tx.update(pluginInstalls).set(written).where(eq(pluginInstalls.key, "grows"));
          comesToIt();
          await vi.waitFor(async () => {
            const { rows } = await drizzleOf(h.database).execute(
              sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like 'update "plugin_installs"%'`,
            );
            expect(rows).toHaveLength(1);
          }, 60_000);
        }),
      );
      expect(kept).toMatchObject(written);
      expect(schemas).toEqual(["counts"]);
    },
  );
});
