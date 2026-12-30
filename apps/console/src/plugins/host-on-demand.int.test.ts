import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import type { PluginInfo } from "@skillcdn/console/plugin";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EVIL_PLUGIN_DIR,
  HELLO_PLUGIN_DIR,
  HOST_ENTRY,
  hostEnvironment,
  hostsUp,
  writePluginsDir,
} from "../testing/plugins.js";
import { hostPluginOf, openPluginCatalogue, type PluginCatalogue } from "./catalogue.js";
import { HOST_GONE, HOST_STARTED, PluginHost } from "./host.js";
import { hadNoTurn, NO_PLACE, WORK_ENDED } from "./host-room.js";
import { HostShare } from "./host-share.js";
import type { HostPlugin, PluginCall } from "./protocol.js";

// The hosts of several workspaces in one process (ADR-0372): the plugins read once, a host
// started by the first call into it and ended for another's, none of it seen by whoever calls.
// Needs the compiled host, as host.int.test.ts does.

const MEMORY_MB = 64;
let root: string;
let lines: Record<string, unknown>[] = [];
const logger = pino(
  { level: "debug" },
  { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
);
const said = (msg: string) => lines.filter((line) => line.msg === msg);

let catalogue: PluginCatalogue;
const hosts: PluginHost[] = [];
/** How many calls on ctx the handlers were asked. */
let asked = 0;

const open = (hostsAtMost: number, failedForMs?: number): Promise<PluginCatalogue> =>
  openPluginCatalogue({
    plugins: { dir: root, hostEnv: hostEnvironment(process.env), memoryMb: MEMORY_MB },
    hostsAtMost,
    logger,
    entry: HOST_ENTRY,
    startMs: 60_000,
    failedForMs,
  });

/** The hosts of one workspace, its plugins loaded. */
async function hostsOf(
  holder: string,
  options: { readonly waitMs?: number; readonly restartMs?: number } = {},
): Promise<PluginHost> {
  const host = new PluginHost({
    entry: catalogue.entry,
    allowRead: catalogue.image.allowRead,
    env: hostEnvironment(process.env),
    logger,
    startMs: catalogue.startMs,
    restartMs: options.restartMs ?? 50,
    // Which workspace's handler answered is what a plugin reads back.
    onContext: () => {
      asked += 1;
      return Promise.resolve(`signed by ${holder}`);
    },
    onDemand: {
      room: catalogue.room,
      holder,
      described: catalogue.described,
      waitMs: options.waitMs ?? 30_000,
    },
  });
  hosts.push(host);
  for (const plugin of catalogue.image.discovery.plugins) {
    expect(await host.load(hostPluginOf(plugin, MEMORY_MB))).toMatchObject({ ok: true });
  }
  return host;
}

const command = (key: string, name: string, timeoutMs = 20_000): PluginCall => ({
  kind: "command",
  name,
  payload: {},
  info: {
    key,
    version: "0.0.1",
    dataVersion: 1,
    settings: { greeting: "Hi" },
    capabilities: [],
    grants: [],
    board: null,
    projects: "all",
  } satisfies PluginInfo,
  caller: {
    kind: "person",
    person: { id: "p1", login: "alice", name: "Alice", language: "en", admin: false },
    agent: null,
    roles: ["greeter"],
    run: null,
    project: null,
  },
  language: "en",
  timeoutMs,
});
const evil = (host: PluginHost, name: string, timeoutMs?: number) =>
  host.call("evil", command("evil", name, timeoutMs));

beforeAll(async () => {
  root = await writePluginsDir(await mkdtemp(join(tmpdir(), "console-plugins-")), [
    { name: "console-plugin-hello", dir: HELLO_PLUGIN_DIR },
    { name: "console-plugin-evil", dir: EVIL_PLUGIN_DIR },
  ]);
});
beforeEach(() => {
  lines = [];
});
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.stop()));
  expect(catalogue.room.taken).toBe(0);
  await catalogue.close();
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the hosts of several workspaces", { timeout: 300_000 }, () => {
  it("reads each plugin once for all of them, and starts a host by the first call into it", async () => {
    catalogue = await open(8);
    await catalogue.warm();
    const north = await hostsOf("north");
    const south = await hostsOf("south");
    expect(said("plugin loaded").map((line) => line.plugin)).toEqual(
      expect.arrayContaining(["hello", "evil"]),
    );
    expect(said("plugin loaded")).toHaveLength(2);
    expect(catalogue.room.taken).toBe(0);

    // Two calls at once start one host, and each workspace has its own, answered by its own.
    const [first, second, other] = await Promise.all([
      evil(north, "ok"),
      evil(north, "secret"),
      evil(south, "secret"),
    ]);
    expect(first).toMatchObject({ ok: true });
    expect(JSON.stringify(second)).toContain("signed by north");
    expect(JSON.stringify(other)).toContain("signed by south");
    expect(catalogue.room.taken).toBe(2);
  });

  it("ends the host unused the longest for the next, and starts it again when it is called", async () => {
    catalogue = await open(2);
    const [one, two, three] = [await hostsOf("1"), await hostsOf("2"), await hostsOf("3")];
    for (const host of [one, two, three, one, two]) {
      expect(await evil(host, "ok")).toMatchObject({ ok: true });
      expect(catalogue.room.taken).toBeLessThanOrEqual(2);
    }
    // Ended for another's, a host failed at nothing.
    expect(lines.filter((line) => Number(line.level) >= 40)).toEqual([]);
  });

  it("never ends one at work: a call that finds no place says so, and the next one has it", async () => {
    catalogue = await open(2);
    const one = await hostsOf("1");
    const two = await hostsOf("2");
    const three = await hostsOf("3", { waitMs: 300 });
    expect(await evil(one, "ok")).toMatchObject({ ok: true });
    expect(await evil(two, "ok")).toMatchObject({ ok: true });
    // Each at work until its time is up.
    const held = [evil(one, "slow", 3_000), evil(two, "slow", 3_000)];
    const refused = await evil(three, "ok");
    expect(refused).toEqual({ ok: false, error: NO_PLACE });
    expect(!refused.ok && hadNoTurn(refused.error)).toBe(true);
    for (const result of await Promise.all(held)) {
      // Whatever its time brought it to, no end of its host's did.
      expect(result).not.toMatchObject({ error: { code: "plugin.unavailable" } });
    }
    await expect
      .poll(async () => (await evil(three, "ok")).ok, { timeout: 60_000, interval: 200 })
      .toBe(true);
  });

  it("starts one that ended by itself with the next call after its wait, and leaves another workspace's alone", async () => {
    catalogue = await open(4);
    const north = await hostsOf("north", { restartMs: 5_000 });
    const south = await hostsOf("south");
    expect(await evil(south, "ok")).toMatchObject({ ok: true });
    // Bytes that are no frame: the console ends the host that wrote them.
    const bytes = Buffer.from([0, 0, 0, 5, 1, 2, 3, 4, 5]).toString("base64");
    const forged = command("evil", "forge");
    await north.call("evil", { ...forged, payload: { frames: bytes } });
    await expect
      .poll(() => said("the plugin's host ended; the plugin is unavailable until it is back"), {
        timeout: 30_000,
      })
      .toHaveLength(1);
    expect(catalogue.room.taken).toBe(1);
    const meanwhile = await evil(north, "ok");
    expect(meanwhile).toMatchObject({ ok: false, error: { code: "plugin.unavailable" } });
    // That is the plugin's own doing, which a hook or a job counts as a try.
    expect(!meanwhile.ok && hadNoTurn(meanwhile.error)).toBe(false);
    expect(await evil(south, "ok")).toMatchObject({ ok: true });
    await expect
      .poll(async () => (await evil(north, "ok")).ok, { timeout: 30_000, interval: 200 })
      .toBe(true);
    expect(catalogue.room.taken).toBe(2);
  });

  it("answers what the end of a workspace's work cut off as no failure of the plugin's", async () => {
    catalogue = await open(4);
    const north = await hostsOf("north");
    const south = await hostsOf("south");
    expect(await evil(north, "ok")).toMatchObject({ ok: true });
    // One at work in the host by the time the other workspace was answered, and one just made.
    const atWork = evil(north, "slow", 60_000);
    expect(await evil(south, "ok")).toMatchObject({ ok: true });
    const justMade = evil(north, "slow", 60_000);
    await north.stop();
    expect(await atWork).toEqual({ ok: false, error: WORK_ENDED });
    expect(await justMade).toEqual({ ok: false, error: WORK_ENDED });
    expect(await evil(north, "ok")).toEqual({ ok: false, error: WORK_ENDED });
    expect(await evil(south, "ok")).toMatchObject({ ok: true });
    expect(catalogue.room.taken).toBe(1);
  });

  it("gives a plugin whose host took more than its share no further turn until that is made up for", async () => {
    catalogue = await open(2);
    const north = await hostsOf("north");
    expect(await evil(north, "ok")).toMatchObject({ ok: true });
    const { promise: within, resolve: pass } = Promise.withResolvers<void>();
    const over = vi.spyOn(HostShare.prototype, "within").mockReturnValue(within);
    const before = asked;
    try {
      const flood = north.call("evil", { ...command("evil", "flood"), payload: { count: 9 } });
      await expect.poll(() => over.mock.calls.length, { timeout: 10_000 }).toBe(4);
      // Answered, and none of the others asked in their place.
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(asked - before).toBe(4);
      over.mockRestore();
      pass();
      expect(await flood).toEqual({ ok: true, value: { text: "flooded", data: { ok: 9 } } });
    } finally {
      over.mockRestore();
      pass();
    }
  });

  it("counts what was read for a plugin against its host, and nothing of it against another's", async () => {
    catalogue = await open(4);
    const north = await hostsOf("north");
    const south = await hostsOf("south");
    expect(await evil(north, "ok")).toMatchObject({ ok: true });
    expect(await evil(south, "ok")).toMatchObject({ ok: true });
    // A second more than it may take at once, of which each is five of waiting.
    north.came("evil", { bytes: 220_000_000 });
    const began = performance.now();
    const took = async (host: PluginHost) => {
      expect(await evil(host, "secret")).toMatchObject({ ok: true });
      return performance.now() - began;
    };
    const [held, free] = await Promise.all([took(north), took(south)]);
    expect(held).toBeGreaterThan(4_500);
    expect(free).toBeLessThan(4_500);
  });

  it("reads what a host said last though it was gone before anybody read it", async () => {
    catalogue = await open(2);
    const north = await hostsOf("north");
    expect(await evil(north, "ok")).toMatchObject({ ok: true });
    const timedOut = evil(north, "loop", 1_000);
    // Nothing of it is read until long after its thread is ended, a second and a half from now.
    north.came("evil", { bytes: 300_000_000 });
    expect(await timedOut).toMatchObject({ ok: false, error: { code: "plugin.timeout" } });
    await expect.poll(() => said("a plugin's thread ended, and its host with it")).toHaveLength(1);
    expect(said("a plugin's thread ended, and its host with it")[0]).toMatchObject({
      why: "time",
      reason: "a call ran past its time",
    });
  });

  it("leaves no process once stopped, of a plugin taken out or a host ended for another's just before either", async () => {
    catalogue = await open(2);
    const one = await hostsOf("1");
    const two = await hostsOf("2");
    const three = await hostsOf("3", { waitMs: 1 });
    expect(await evil(one, "ok")).toMatchObject({ ok: true });
    expect(await evil(two, "ok")).toMatchObject({ ok: true });
    expect(await hostsUp()).toBe(2);
    // The first is told to end for a call that does not wait for it.
    expect(await evil(three, "ok")).toEqual({ ok: false, error: NO_PLACE });
    await one.stop();
    expect(await hostsUp()).toBe(1);
    two.unload("evil");
    await two.stop();
    expect(await hostsUp()).toBe(0);
    // The log told of each, the one that read what the modules declare too, by its own number.
    const numbers = (line: string) =>
      said(line)
        .map(({ hostPid }) => hostPid)
        .sort();
    expect(new Set(numbers(HOST_STARTED)).size).toBeGreaterThanOrEqual(2);
    expect(numbers(HOST_GONE)).toEqual(numbers(HOST_STARTED));
  });

  it("tries a module again that did not load, once a while has passed", async () => {
    catalogue = await open(2, 200);
    const missing: HostPlugin = {
      key: "missing",
      server: join(root, "node_modules", "missing", "index.js"),
      version: "0.0.1",
      memoryMb: MEMORY_MB,
    };
    const first = catalogue.described(missing);
    expect(catalogue.described(missing)).toBe(first);
    expect(await first).toMatchObject({ ok: false });
    await expect.poll(() => catalogue.described(missing) === first, { timeout: 5_000 }).toBe(false);
    expect(await catalogue.described(missing)).toMatchObject({ ok: false });
  });
});
