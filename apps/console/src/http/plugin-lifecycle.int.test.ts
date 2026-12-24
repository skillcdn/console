import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pluginPath, REST_ROUTES, restPluginsSchema } from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiOf, errorOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness } from "../testing/harness.js";
import { pluginApiOf, pluginsOn, startPlugins } from "../testing/plugin-console.js";
import { writePluginsDir } from "../testing/plugins.js";

// A plugin's life on a console (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle"): what is
// said of one that does not load, what it runs as it is enabled and disabled and what comes of that
// failing, the plugins it requires, and a new version that asks more than was consented to. Plugins
// of a few lines, written here as they are installed. Needs PostgreSQL and the compiled host.

interface Written {
  readonly version?: string;
  readonly manifest?: object;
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
  for (const [key, { version = "1.0.0", manifest, server = "", module }] of Object.entries(
    plugins,
  )) {
    const name = `console-plugin-${key}`;
    const dir = join(source, key);
    await mkdir(join(dir, "server"), { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name, version, type: "module" }));
    await writeFile(
      join(dir, "console-plugin.json"),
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
        grows: {},
      });
    },
  },
);
const { get, send, readAs } = apiOf(h);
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
    expect(items.filter(({ problems }) => problems.length > 0).map(({ key }) => key)).toEqual([
      "broken",
    ]);
    expect(await refused(await enabling("broken"))).toEqual([503, "plugin.unavailable"]);
    expect((await detailOf(admin, "broken")).consent ?? []).toEqual([]);
  });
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
});

describe("a new version of a plugin that asks more than was consented to", () => {
  it("does nothing until an administrator consents, on a console that starts with it", async () => {
    await enable(admin, "grows", { consent: [] });
    expect((await invoked(member, "grows", ["say"])).text).toBe("said");
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    sources.push(root);
    const { plugins } = await startPlugins({
      database: h.database,
      workspace: h.workspace,
      root: await install(root, {
        grows: { version: "1.1.0", manifest: { capabilities: ["people:read"] } },
      }),
      env: process.env,
      clock: { now: () => new Date() },
      logger: pino({ level: "silent" }),
    });
    const later = createHarness(h.testDatabase, {
      providers: [createFixtureProvider("gh")],
      admins: ["alice"],
      plugins,
    });
    try {
      const api = apiOf(later);
      const say = () => api.send(member, "POST", pluginPath("grows", "invoke"), { argv: ["say"] });
      const { items } = await api.readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
      expect(items.map(({ key, state }) => [key, state])).toEqual([["grows", "needs_consent"]]);
      expect(await refused(await say())).toEqual([409, "plugin.needs_consent"]);
      const consented = await api.send(admin, "POST", pluginPath("grows", "enable"), {
        consent: ["people:read"],
        board: null,
        projects: "all",
      });
      expect(consented.status, await consented.clone().text()).toBe(200);
      expect((await say()).status).toBe(200);
      // A process of the version before, still up beside this one, enables it with what that
      // version asks: here it waits again, with nothing started anew.
      await enable(admin, "grows", { consent: [] });
      expect((await invoked(member, "grows", ["say"])).text).toBe("said");
      expect(await refused(await say())).toEqual([409, "plugin.needs_consent"]);
      const after = await api.readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
      expect(after.items.map(({ key, state }) => [key, state])).toEqual([
        ["grows", "needs_consent"],
      ]);
      // And a member is told of none, as of any plugin that is not enabled.
      const theirs = await api.readAs(restPluginsSchema, member, REST_ROUTES.plugins);
      expect(theirs.items).toEqual([]);
    } finally {
      await plugins.stop();
      await later.close();
    }
  });
});
