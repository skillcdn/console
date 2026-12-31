import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { REST_ROUTES, restPluginsSchema } from "@skillcdn/console/api";
import { desc, eq } from "drizzle-orm";
import { Client } from "pg";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../config/config.js";
import { drizzleOf } from "../db/client.js";
import { events, pluginInstalls, workspaces } from "../db/schema.js";
import type { Invoker } from "../plugins/registry.js";
import { apiOf } from "../testing/api.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import {
  HOST_ENTRY,
  hostEnvironment,
  LEDGER_PLUGIN_DIR,
  writePluginsDir,
} from "../testing/plugins.js";
import { runMigrate } from "./migrate.js";

// The migrate role with a plugin in the image (docs/specs/plugins/host-and-lifecycle.md,
// "Lifecycle"): the role itself, run against a database whose install is behind the plugin's code,
// as a deployment is after an image with a new version of a plugin. Its upgrades read and write the
// plugin's records through ctx, in a host of the role's own.

const h = pluginsOn(
  process.env,
  { ledger: LEDGER_PLUGIN_DIR },
  { plugins: () => ({ secrets: undefined }) },
);
const { readAs } = apiOf(h);
const { callerOf, enable } = pluginApiOf(h);
let admin: string;
let alice: Invoker;

interface Entry {
  readonly id: string;
  readonly data: { readonly note: string; readonly kind?: string; readonly length?: number };
}

const entries = async (): Promise<Entry[]> =>
  ((await h.plugins.invoke("ledger", "command", "all", {}, alice)).data as { items: Entry[] })
    .items;
const install = async () => {
  const [row] = await drizzleOf(h.database)
    .select({ version: pluginInstalls.version, dataVersion: pluginInstalls.dataVersion })
    .from(pluginInstalls)
    .where(eq(pluginInstalls.key, "ledger"));
  return row;
};
/** The install as an image with another version of the plugin left it. */
const leftAt = (version: string, dataVersion: number) =>
  drizzleOf(h.database)
    .update(pluginInstalls)
    .set({ version, dataVersion })
    .where(eq(pluginInstalls.key, "ledger"));
const behind = () => leftAt("0.1.0", 1);
const listed = async () =>
  (await readAs(restPluginsSchema, admin, REST_ROUTES.plugins)).items.find(
    (plugin) => plugin.key === "ledger",
  );
const kinds = async (): Promise<string[]> =>
  (await drizzleOf(h.database).select({ kind: events.kind }).from(events).orderBy(events.id))
    .map((event) => event.kind)
    .filter((kind) => kind === "plugin.upgraded" || kind === "plugin.failed");
/** The role, as a deployment runs it: configured by the environment, with what it logs kept. */
const migrate = async (
  /** What the environment says beside the database and the plugins: the board's name, where the task is given one. */
  environment: Record<string, string | undefined> = { WORKSPACE_NAME: "Acme" },
  /** How long it waits for the migrations' lock; as a deployment's does where left out. */
  lockWaitMs?: number,
  /** Where its lines are kept, for a test that reads them while the role still runs. */
  lines: Record<string, unknown>[] = [],
): Promise<Record<string, unknown>[]> => {
  const logger = pino(
    { level: "info" },
    { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
  );
  await runMigrate(
    loadConfig(
      {
        ...hostEnvironment(process.env),
        DATABASE_URL: h.testDatabase.connectionString,
        PLUGINS_DIR: h.root,
        ...environment,
      },
      () => {
        throw new Error("no file is read");
      },
    ),
    logger,
    HOST_ENTRY,
    lockWaitMs,
  );
  return lines;
};

beforeAll(async () => {
  admin = await h.signIn("alice");
  alice = await callerOf(admin);
  await enable(admin, "ledger", { consent: [] });
}, 120_000);

describe("the migrate role, with a plugin in the image", () => {
  it("runs a plugin's upgrades over its records through ctx, a version at a time", async () => {
    await h.plugins.invoke("ledger", "command", "note", { words: "first" }, alice);
    await h.plugins.invoke("ledger", "command", "note", { words: "the second" }, alice);
    // Enabled by the code as it is, the install is at the code's version: nothing to run.
    expect(await install()).toEqual({ version: "0.3.0", dataVersion: 3 });
    expect((await listed())?.problems).toEqual([]);
    const idle = await migrate();
    // The indexes built beside a running console are there since the database was made: none to build.
    expect(idle.map((line) => line.msg).slice(0, 2)).toEqual([
      "migrations applied",
      "indexes built",
    ]);
    expect(idle.find((line) => line.msg === "indexes built")).toMatchObject({
      level: 30,
      built: [],
      failed: 0,
    });
    expect(idle.find((line) => line.msg === "plugin upgrades applied")).toMatchObject({
      steps: 0,
      failed: 0,
      plugins: ["ledger"],
    });

    // An install left by the plugin's first version, with records of its shape: whoever lists
    // the plugins is told that the records are behind the code.
    await behind();
    expect((await listed())?.state).toBe("enabled");
    expect((await listed())?.problems).toEqual([
      "its records are at data version 1 and its code at 3: the upgrades did not run, or one failed; the migrate role runs them, and plugin.failed in the feed says why one failed",
    ]);

    const lines = await migrate();
    expect(lines.find((line) => line.msg === "plugin upgrades applied")).toMatchObject({
      level: 30,
      steps: 2,
      failed: 0,
    });
    expect(await install()).toEqual({ version: "0.3.0", dataVersion: 3 });
    expect((await entries()).map((entry) => entry.data)).toEqual([
      { note: "first", kind: "note", length: 5 },
      { note: "the second", kind: "note", length: 10 },
    ]);
    expect(await kinds()).toEqual(["plugin.upgraded", "plugin.upgraded"]);
    expect((await listed())?.problems).toEqual([]);
  }, 120_000);

  it("stops a plugin at the upgrade that failed, says so in its last line, and leaves the plugin said to be behind", async () => {
    await h.plugins.invoke("ledger", "command", "note", { words: "refuse the third" }, alice);
    await behind();
    const lines = await migrate();
    // The first step went through and is kept; the second failed, and the install stays there.
    expect(await install()).toEqual({ version: "0.3.0", dataVersion: 2 });
    expect(lines.find((line) => line.msg === "plugin upgrades applied")).toMatchObject({
      level: 50,
      steps: 1,
      failed: 1,
      behind: ["ledger"],
    });
    expect((await kinds()).slice(2)).toEqual(["plugin.upgraded", "plugin.failed"]);
    expect((await entries()).at(-1)?.data).toEqual({ note: "refuse the third", kind: "note" });
    // Loaded all the same, with what is behind said to whoever lists the plugins.
    const plugin = await listed();
    expect(plugin?.state).toBe("enabled");
    expect(plugin?.problems[0]).toContain("its records are at data version 2 and its code at 3");
    expect(plugin?.reasons).toEqual([{ why: "records_behind" }]);
    expect((await h.plugins.invoke("ledger", "command", "all", {}, alice)).text).toBe("3");
  }, 120_000);

  it("runs nothing over records newer than the code, as an image taken back finds them, and says so", async () => {
    await leftAt("0.4.0", 4);
    const lines = await migrate();
    expect(await install()).toEqual({ version: "0.4.0", dataVersion: 4 });
    expect(lines.map((line) => line.msg)).toContain(
      "the records are at data version 4, newer than the code's 3",
    );
    expect(lines.find((line) => line.msg === "plugin upgrades applied")).toMatchObject({
      level: 50,
      steps: 0,
      failed: 1,
      behind: ["ledger"],
    });
    expect((await kinds()).at(-1)).toBe("plugin.failed");
  }, 120_000);

  it("notes a version of the code that asks no upgrade of the records", async () => {
    await leftAt("0.2.9", 3);
    const lines = await migrate();
    expect(await install()).toEqual({ version: "0.3.0", dataVersion: 3 });
    expect(lines.find((line) => line.msg === "plugin upgrades applied")).toMatchObject({
      steps: 0,
      failed: 0,
    });
  }, 120_000);

  it("warns before its last line of an enabled plugin this image does not take, or does not have, and ends well", async () => {
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    const warned = async (dir: string) => {
      const lines = await migrate({ PLUGINS_DIR: dir });
      const at = lines.findIndex(
        (line) => line.msg === "an enabled plugin will not run after this",
      );
      expect(lines.slice(at).map((line) => line.msg)).toEqual([
        "an enabled plugin will not run after this",
        "plugin upgrades applied",
      ]);
      return lines[at];
    };
    try {
      const other = await writePluginsDir(join(root, "other"), [
        { name: "console-plugin-ledger", dir: LEDGER_PLUGIN_DIR },
      ]);
      const manifest = join(other, "node_modules/console-plugin-ledger/console-plugin.json");
      const read = JSON.parse(await readFile(manifest, "utf8")) as object;
      await writeFile(manifest, JSON.stringify({ ...read, console: "<0.1.0" }));
      expect(await warned(other)).toMatchObject({
        level: 40,
        plugin: "ledger",
        version: "0.3.0",
        problems: [expect.stringMatching(/^the plugin is built for a console <0\.1\.0; /)],
      });
      expect(await warned(await writePluginsDir(join(root, "none"), []))).toMatchObject({
        level: 40,
        plugin: "ledger",
        problems: ["its package is not in this image"],
      });
      // One that is there and cannot be read is said to be that, by what is wrong in it.
      await writeFile(manifest, "{ not JSON");
      expect(await warned(other)).toMatchObject({
        level: 40,
        plugin: "ledger",
        version: "0.3.0",
        problems: [expect.stringMatching(/^console-plugin\.json could not be read: /)],
      });
      // The install is as it was: with an image that takes it, it runs again.
      expect(await install()).toEqual({ version: "0.3.0", dataVersion: 3 });
      expect((await migrate()).map((line) => line.msg)).not.toContain(
        "an enabled plugin will not run after this",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);

  it("tells the board of a plugin left behind with no path of the server, and the log with it", async () => {
    const root = await mkdtemp(join(tmpdir(), "console-plugins-"));
    try {
      const dir = await writePluginsDir(root, [
        { name: "console-plugin-ledger", dir: LEDGER_PLUGIN_DIR },
      ]);
      const its = join(dir, "node_modules/console-plugin-ledger");
      const { server } = JSON.parse(await readFile(join(its, "console-plugin.json"), "utf8")) as {
        server: string;
      };
      await writeFile(join(its, server), 'import "./gone.js";');
      await behind();
      const lines = await migrate({ PLUGINS_DIR: dir });
      const said = "the server module did not load for its upgrades: ";
      const line = lines.find(({ msg }) => String(msg).startsWith(said));
      const place = JSON.stringify(await realpath(its)).slice(1, -1);
      expect(JSON.stringify(line)).toContain(place);
      const [told] = await drizzleOf(h.database)
        .select({ data: events.data })
        .from(events)
        .where(eq(events.kind, "plugin.failed"))
        .orderBy(desc(events.id))
        .limit(1);
      expect(told?.data.problem).toMatch(new RegExp(`^${said}.*gone\\.js`, "s"));
      expect(JSON.stringify(told)).not.toContain(place);
      expect(JSON.stringify(told)).not.toContain(pathToFileURL(await realpath(its)).href);
    } finally {
      await leftAt("0.3.0", 3);
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);

  it("names an enabled plugin where the deployment has no plugins' directory any more", async () => {
    const lines = await migrate({ PLUGINS_DIR: undefined });
    expect(lines.at(-1)).toMatchObject({
      level: 40,
      msg: "an enabled plugin will not run after this",
      plugin: "ledger",
      problems: ["its package is not in this image"],
    });
    expect(lines.map((line) => line.msg)).not.toContain("plugin upgrades applied");
  }, 120_000);

  it("leaves the board's name as it is, the role being configured with none", async () => {
    // The contract gives the name to the api and the worker alone: a migrate task that is not
    // told it must not call the board by the image's default until the api has started.
    await migrate({});
    const [row] = await drizzleOf(h.database).select({ name: workspaces.name }).from(workspaces);
    expect(row?.name).toBe("Acme");
  }, 120_000);

  it("waits while another run holds the migrations' lock, saying whom for, and fails where it does not get it", async () => {
    const other = new Client({
      connectionString: h.testDatabase.connectionString,
      application_name: "console-plugin-migrate",
    });
    await other.connect();
    try {
      await other.query("select pg_advisory_lock(5434002)");
      await expect(migrate({}, 200)).rejects.toThrow(
        /^another run of the migrations held their lock for more than 0\.2 s: console-plugin-migrate, .*; try again once it has ended$/,
      );
      const lines: Record<string, unknown>[] = [];
      const going = migrate({}, undefined, lines);
      // The lock is let go only once the role said that it waits: whom for is asked of the
      // database after the lock was refused, and nobody holds it by then on a machine at work.
      await expect.poll(() => lines.length, { timeout: 30_000 }).toBe(1);
      await other.query("select pg_advisory_unlock(5434002)");
      await going;
      expect(lines[0]).toMatchObject({
        level: 30,
        msg: "waiting for the migrations' lock",
        holder: expect.stringMatching(/^console-plugin-migrate, process \d+ at the database/),
      });
      expect(lines[1]?.msg).toBe("migrations applied");
    } finally {
      await other.end();
    }
  }, 120_000);
});
