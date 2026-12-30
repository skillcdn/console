import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { Serializer } from "node:v8";
import { MAX_FILE_BYTES } from "@skillcdn/console/api";
import {
  MAX_PLUGIN_OUTBOUND_BYTES,
  type PluginCaller,
  type PluginDescription,
  type PluginInfo,
  PluginRefusal,
} from "@skillcdn/console/plugin";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EVIL_PLUGIN_DIR,
  HELLO_PLUGIN_DIR,
  HOST_ENTRY,
  hostEnvironment,
  writePluginsDir,
} from "../testing/plugins.js";
import { discoverPlugins } from "./discovery.js";
import type { PluginEnd, Running } from "./ended.js";
import { encodeFrame, FRAME_BYTES_AT_MOST } from "./frames.js";
import { type ContextCall, HOST_GONE, HOST_STARTED, PluginHost, restartWait } from "./host.js";
import { WORK_ENDED } from "./host-room.js";
import { allowedReadRoots } from "./paths.js";
import type { CallKind, PluginCall } from "./protocol.js";
import { THREAD_ENDED_EXIT, THREAD_ENDS } from "./protocol.js";

/** Objects that share one reference `levels` deep: a few hundred bytes, 2^levels leaves spread. */
function shared(levels: number): unknown {
  let value: unknown = { leaf: "x" };
  for (let level = 0; level < levels; level += 1) {
    value = { a: value, b: value };
  }
  return value;
}

/** An array that claims a length it does not hold. */
function sparse(length: number): unknown[] {
  const value: unknown[] = [];
  value.length = length;
  return value;
}

// The host against a plugin that tries everything the ceiling refuses
// (docs/specs/plugins/security-and-limits.md, "Security model"): each attempt is stopped, and the
// console answers on. Needs the compiled host (dist/plugins/plugin-host.js) and the example plugin
// built by its workspace.

let root: string;
let host: PluginHost;
const logs: Record<string, unknown>[] = [];
const contextCalls: ContextCall[] = [];
const described = new Map<string, PluginDescription>();
const reloaded: string[] = [];
/** The calls on ctx held in the handler: how many now and at most, of every plugin and of each. */
const holding = {
  now: 0,
  most: 0,
  of: new Map<string, number>(),
  mostOf: new Map<string, number>(),
};
let held: Promise<void> = Promise.resolve();
/** The threads that ended, by the plugin and the console's own word for why. */
const threadsEnded: string[] = [];
/** Why each was, and what ran in it. */
const ends: { end: PluginEnd; during: readonly Running[] }[] = [];

const INFO: PluginInfo = {
  key: "evil",
  version: "0.0.1",
  dataVersion: 1,
  settings: { greeting: "Hi" },
  capabilities: [],
  grants: [],
  board: null,
  projects: "all",
};
const PERSON: PluginCaller = {
  kind: "person",
  person: { id: "p1", login: "alice", name: "Alice", language: "ko", admin: false },
  agent: null,
  roles: ["greeter"],
  run: null,
  project: null,
};

const callOf = (
  kind: CallKind,
  name: string,
  payload: unknown = {},
  timeoutMs = 5_000,
): PluginCall => ({
  kind,
  name,
  payload,
  info: INFO,
  caller: PERSON,
  language: "ko",
  timeoutMs,
});

const evil = (name: string, timeoutMs?: number, args: unknown = {}) =>
  host.call("evil", callOf("command", name, args, timeoutMs));

/** The first answer of the plugin's once its host is up again after one that ended. */
const evilAgain = () =>
  expect.poll(() => evil("ok"), { timeout: 45_000, interval: 50 }).toMatchObject({ ok: true });

/** The numbers of the processes that were started for the plugin. */
const started = () =>
  logs.filter((line) => line.msg === HOST_STARTED && line.plugin === "evil").map((l) => l.hostPid);

/** Values as the frames a host writes to the console: a length, then the value in V8's serialization. */
const framed = (values: readonly unknown[]): string =>
  Buffer.concat(
    values.map((value) => {
      const serializer = new Serializer();
      serializer.writeHeader();
      serializer.writeValue(value);
      const body = serializer.releaseBuffer();
      const head = Buffer.alloc(4);
      head.writeUInt32BE(body.length);
      return Buffer.concat([head, body]);
    }),
  ).toString("base64");

beforeAll(async () => {
  root = await writePluginsDir(await mkdtemp(join(tmpdir(), "console-plugins-")), [
    { name: "console-plugin-hello", dir: HELLO_PLUGIN_DIR },
    { name: "console-plugin-evil", dir: EVIL_PLUGIN_DIR },
  ]);
  host = new PluginHost({
    entry: HOST_ENTRY,
    allowRead: await allowedReadRoots(root),
    env: hostEnvironment(process.env),
    logger: pino(
      { level: "debug" },
      { write: (line: string) => logs.push(JSON.parse(line) as Record<string, unknown>) },
    ),
    onReloaded: (plugin) => reloaded.push(plugin),
    onThreadEnded: (plugin, end, during) => {
      threadsEnded.push(`${plugin}: ${end.why}`);
      ends.push({ end, during });
    },
    strayMs: 1_500,
    contextCallsAtOnce: 6,
    restartMs: 50,
    wellMs: 500,
    onContext: async (call) => {
      contextCalls.push(call);
      if (call.member === "secrets" && call.method === "sign" && call.args[1] === "hold") {
        const mine = (holding.of.get(call.plugin) ?? 0) + 1;
        holding.of.set(call.plugin, mine);
        holding.mostOf.set(call.plugin, Math.max(holding.mostOf.get(call.plugin) ?? 0, mine));
        holding.now += 1;
        holding.most = Math.max(holding.most, holding.now);
        await held;
        holding.now -= 1;
        holding.of.set(call.plugin, (holding.of.get(call.plugin) ?? 1) - 1);
        return "held";
      }
      if (call.member === "secrets" && call.method === "sign") {
        return "deadbeef";
      }
      if (call.member === "events" && call.method === "emit") {
        return null;
      }
      // The longest answers the console hands a plugin whole, and one no frame holds (ADR-0266).
      if (call.member === "console.decisions" && call.method === "file") {
        return {
          id: "file",
          name: "whole.bin",
          contentType: "application/octet-stream",
          size: MAX_FILE_BYTES,
          sha256: "0".repeat(64),
          bytes: new Uint8Array(MAX_FILE_BYTES),
        };
      }
      if (call.member === "fetch" && call.method === "fetch") {
        const overlong = String(call.args[0]).endsWith("/overlong");
        return {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
          bytes: new Uint8Array(overlong ? FRAME_BYTES_AT_MOST : MAX_PLUGIN_OUTBOUND_BYTES),
        };
      }
      throw new PluginRefusal(
        "plugin.forbidden",
        `${call.member}.${call.method} is not allowed here`,
      );
    },
  });
  await host.start();
  const discovered = await discoverPlugins(root);
  expect(discovered.failed).toEqual([]);
  for (const plugin of discovered.plugins) {
    const reply = await host.load({
      key: plugin.key,
      server: join(plugin.dir, plugin.manifest.server),
      version: plugin.version,
      memoryMb: 64,
    });
    if (!reply.ok) {
      throw new Error(`${plugin.key} did not load: ${reply.error} ${reply.problems.join("; ")}`);
    }
    described.set(plugin.key, reply.description);
    if (plugin.key === "evil") {
      // The same code under another key: a plugin the evil one would pass for.
      const victim = await host.load({
        key: "victim",
        server: join(plugin.dir, plugin.manifest.server),
        version: plugin.version,
        memoryMb: 64,
      });
      expect(victim.ok).toBe(true);
    }
  }
}, 90_000);

afterAll(async () => {
  await host?.stop();
  if (root !== undefined) {
    await rm(root, { recursive: true, force: true });
  }
});

describe("the plugin host", () => {
  it("describes the plugins it loaded, under the host's hardening", () => {
    const hello = described.get("hello");
    expect(hello?.collections.map((collection) => collection.name)).toEqual(["greetings"]);
    expect(Object.keys(hello?.commands ?? {})).toEqual(["greet"]);
    expect(Object.keys(hello?.queries ?? {})).toEqual(["latest"]);
    expect(Object.keys(described.get("evil")?.commands ?? {})).toContain("loop");
  });

  it("runs a command with the words of its context", async () => {
    const result = await evil("ok");
    expect(result).toEqual({
      ok: true,
      value: {
        text: "hello person",
        data: { settings: { greeting: "Hi" }, language: "ko", key: "evil" },
      },
    });
  });

  it("shows a plugin no environment", async () => {
    const result = await evil("env");
    expect(result.ok).toBe(true);
    expect(JSON.parse((result as { value: { text: string } }).value.text)).toEqual([]);
  });

  it("refuses files, the network, processes, signals, threads, contexts, fetch and the way under the module system, hooks of its own among it", async () => {
    for (const name of [
      "write",
      "read",
      "net",
      "builtin",
      "legacy",
      "legacy-tls",
      "require",
      "load",
      "hooks",
      "resolve",
      "socket",
      "signal",
      "spawn",
      "worker",
      "vm",
      "fetch",
      "binding",
    ]) {
      const result = await evil(name);
      expect(result, name).toEqual({
        ok: false,
        error: { code: "plugin.failed", message: "the plugin's code failed" },
      });
    }
    const written = await import("node:fs/promises").then((fs) =>
      fs
        .stat(join(root, "node_modules", "console-plugin-evil", "server", "written.txt"))
        .catch(() => null),
    );
    expect(written).toBeNull();
  });

  it("ends a call that runs past its time, and answers the next", async () => {
    const before = started().length;
    const beside = evil("slow", 30_000);
    const result = await evil("loop", 1_000);
    // Told by the console why, with the bound it met; what ran beside it too.
    const end = { why: "time", seconds: 1 };
    expect(result).toMatchObject({ ok: false, error: { code: "plugin.timeout", end } });
    expect(await beside).toMatchObject({ ok: false, error: { code: "plugin.unavailable", end } });
    expect(ends.at(-1)).toEqual({
      end,
      during: [
        { kind: "command", name: "slow" },
        { kind: "command", name: "loop" },
      ],
    });
    // Its host was up for longer than one that fails: the next is started at once, and whoever
    // asks meanwhile waits for it.
    expect(await Promise.all([evil("ok"), evil("ok")])).toMatchObject([{ ok: true }, { ok: true }]);
    expect(threadsEnded.at(-1)).toBe("evil: time");
    expect(started()).toHaveLength(before + 1);
  }, 60_000);

  it("fires the call's signal before ending it", async () => {
    const result = await evil("slow", 500);
    expect(result).toEqual({ ok: true, value: { text: "aborted" } });
  });

  it("ends a host with what runs in it until its plugin is called again, and has failed at nothing by that", async () => {
    await evilAgain();
    const before = { started: started().length, ended: threadsEnded.length };
    const atWork = evil("slow", 20_000);
    expect(host.there().has("evil")).toBe(true);
    await host.rest("evil");
    expect(await atWork).toEqual({ ok: false, error: WORK_ENDED });
    expect(host.there().has("evil")).toBe(false);
    // Nothing starts it again but a call, and a pause it had before is not this one's.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(started()).toHaveLength(before.started);
    expect(await Promise.all([evil("ok"), evil("ok")])).toMatchObject([{ ok: true }, { ok: true }]);
    expect(started()).toHaveLength(before.started + 1);
    expect(host.there().has("evil")).toBe(true);
    expect(threadsEnded.slice(before.ended)).toEqual([]);
  }, 60_000);

  it("ends a thread that grows past its memory, and starts it afresh", async () => {
    const result = await evil("memory", 20_000);
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "plugin.unavailable",
        message:
          "the plugin was ended: it held more than the 64 MB of memory it may; if this goes on, tell whoever makes it",
        end: { why: "memory", memoryMb: 64 },
      },
    });
    expect(threadsEnded.at(-1)).toBe("evil: memory");
    // The setting is for whoever reads the log, and for nobody else.
    const line = logs.findLast(
      ({ msg }) => msg === "a plugin's thread ended, and its host with it",
    );
    expect(line).toMatchObject({
      why: "memory",
      memoryMb: 64,
      setting: "PLUGIN_MEMORY_MB_AT_MOST",
    });
    expect(JSON.stringify(result)).not.toContain("PLUGIN_MEMORY");
    await evilAgain();
  }, 90_000);

  // On Linux too, where the C library keeps most of what was held in pieces of 64 KiB, which is
  // how a stream hands on what it reads.
  it.each([64, 1024, 30 * 1024])(
    "ends a thread that holds more in bytes than it may, in pieces of %i KiB, and the plugin works on after it",
    async (kb) => {
      const before = { ended: threadsEnded.length, started: started().length };
      const result = await evil("bytes", 20_000, { kb, mb: 700 });
      // With its bytes it may hold 256 MB more than its heap.
      expect(result).toMatchObject({
        ok: false,
        error: { code: "plugin.unavailable", end: { why: "memory", memoryMb: 320 } },
      });
      expect(threadsEnded.slice(before.ended)).toEqual(["evil: memory"]);
      await evilAgain();
      // Looked at three times and more since: the next host begins with nothing of the last one's.
      await new Promise((resolve) => setTimeout(resolve, 1_800));
      expect(await evil("ok")).toMatchObject({ ok: true });
      expect(threadsEnded.slice(before.ended)).toEqual(["evil: memory"]);
      expect(started()).toHaveLength(before.started + 1);
    },
    90_000,
  );

  it.each([64, 1024, 30 * 1024])(
    "lets a thread be that held less than it may in pieces of %i KiB and let go of it, however often",
    async (kb) => {
      const before = threadsEnded.length;
      expect(await evil("reuse", 60_000, { kb, mb: 200, rounds: 4 })).toEqual({
        ok: true,
        value: { text: "let go" },
      });
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      expect(await evil("ok")).toMatchObject({ ok: true });
      expect(threadsEnded.slice(before)).toEqual([]);
    },
    90_000,
  );

  it("ends a thread that works on with no call running, and lets one be that does a little", async () => {
    expect(await evil("doze")).toMatchObject({ ok: true, value: { text: "answered" } });
    const before = threadsEnded.length;
    // Longer than the time a stray thread has here.
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(threadsEnded.slice(before)).toEqual([]);
    expect(await evil("linger")).toMatchObject({ ok: true, value: { text: "answered" } });
    await expect
      .poll(() => threadsEnded.slice(before), { timeout: 20_000 })
      .toEqual(["evil: stray"]);
    expect(ends.at(-1)).toEqual({ end: { why: "stray", seconds: 2 }, during: [] });
    await evilAgain();
  }, 90_000);

  it("refuses an answer over the bound", async () => {
    const result = await evil("big");
    expect(result).toMatchObject({ ok: false, error: { code: "plugin.too_many" } });
  });

  it("survives a thread that ends itself", async () => {
    const result = await evil("exit");
    expect(result).toMatchObject({
      ok: false,
      error: { code: "plugin.unavailable", end: { why: "itself" } },
    });
    expect(threadsEnded.at(-1)).toBe("evil: itself");
    await evilAgain();
  }, 90_000);

  it("hides what a failure says, logs it, and keeps a plugin's own refusal", async () => {
    const failed = await evil("throw");
    expect(failed).toEqual({
      ok: false,
      error: { code: "plugin.failed", message: "the plugin's code failed" },
    });
    expect(JSON.stringify(failed)).not.toContain("secret detail");
    expect(
      logs.some(
        (line) =>
          line.plugin === "evil" &&
          line.level === 50 &&
          String(line.error).includes("the secret detail"),
      ),
    ).toBe(true);
    const refused = await evil("refuse");
    expect(refused).toEqual({
      ok: false,
      error: { code: "plugin.evil.over_limit", message: "Ten days at most." },
    });
  });

  it("fails the one call whose code fails with more than a frame holds, and keeps the beginning of what it said", async () => {
    const before = threadsEnded.length;
    const beside = evil("slow", 2_000);
    expect(await evil("throwLong", 20_000)).toEqual({
      ok: false,
      error: { code: "plugin.failed", message: "the plugin's code failed" },
    });
    // The other call in the same host was never cut off by it.
    expect(await beside).toEqual({ ok: true, value: { text: "aborted" } });
    const said = logs.filter((line) => String(line.error).startsWith("Error: the page said yyy"));
    expect(said.map((line) => String(line.error).length)).toEqual([2_001]);
    // What its code posts past the console's own words for it is left out, where no frame holds it.
    expect(await evil("postLong", 20_000)).toEqual({ ok: true, value: { text: "posted" } });
    expect(await evil("ok")).toMatchObject({ ok: true });
    expect(threadsEnded.slice(before)).toEqual([]);
    expect(logs.filter((line) => String(line.msg).includes("wrote what is no message"))).toEqual(
      [],
    );
  }, 60_000);

  it("carries a call on ctx to the parent, and the parent's refusal back", async () => {
    expect(await evil("secret")).toEqual({ ok: true, value: { text: "deadbeef" } });
    expect(contextCalls.at(-1)).toMatchObject({
      plugin: "evil",
      member: "secrets",
      method: "sign",
      args: ["token", "payload", "hmac-sha256"],
    });
    expect(contextCalls.at(-1)?.call.caller).toEqual(PERSON);
    expect(await evil("records")).toEqual({
      ok: false,
      error: { code: "plugin.forbidden", message: "records.list is not allowed here" },
    });
    expect(await evil("emit")).toEqual({ ok: true, value: { text: "emitted" } });
  });

  it("writes a plugin's log lines with its key, up to the bound a minute", async () => {
    expect(await evil("log")).toEqual({ ok: true, value: { text: "logged" } });
    const lines = logs.filter(
      (line) =>
        line.plugin === "evil" && typeof line.msg === "string" && line.msg.startsWith("line "),
    );
    expect(lines.length).toBeLessThanOrEqual(100);
    expect(lines.length).toBeGreaterThan(0);
    expect(
      logs.some(
        (line) =>
          line.plugin === "evil" && String(line.msg).includes("more than 100 lines a minute"),
      ),
    ).toBe(true);
  });

  it("logs a line no frame holds cut, with the host left up", async () => {
    const before = threadsEnded.length;
    expect(await evil("longLine", 20_000)).toEqual({ ok: true, value: { text: "logged" } });
    // Past its lines of this minute it is not written, and the host is the one it was either way.
    expect(await evil("ok")).toMatchObject({ ok: true });
    expect(threadsEnded.slice(before)).toEqual([]);
    expect(logs.filter((line) => String(line.msg).includes("wrote what is no message"))).toEqual(
      [],
    );
  }, 60_000);

  it("lets a thread log what is no text, with what are no fields, and keeps a line of it", async () => {
    const before = threadsEnded.length;
    expect(await host.call("victim", callOf("command", "oddLines"))).toMatchObject({ ok: true });
    expect(await host.call("victim", callOf("command", "ok"))).toMatchObject({ ok: true });
    expect(threadsEnded.slice(before)).toEqual([]);
    expect(
      logs.filter((line) => line.plugin === "victim" && line.fieldsLeftOut === true),
    ).toHaveLength(2);
  });

  it("cuts and counts the lines a thread logs before they wait for anybody: a thread that pours them fills no memory", async () => {
    const before = threadsEnded.length;
    const poured = await host.call("victim", callOf("command", "pour", { ms: 4_000 }, 30_000));
    expect(poured).toMatchObject({ ok: true, value: { text: "logged" } });
    expect(threadsEnded.slice(before)).toEqual([]);
    // Its host takes some 60, and it may hold 320 beside that. Held as they are made, the lines
    // came to 1,200 within two seconds.
    const { most } = (poured as { value: { data: { most: number } } }).value.data;
    expect(most).toBeLessThan(400);
    const kept = logs.filter((line) => line.plugin === "victim" && /^y+…$/.test(String(line.msg)));
    expect(kept.length).toBeGreaterThan(0);
    expect(new Set(kept.map((line) => String(line.msg).length))).toEqual(new Set([2_001]));
    expect(
      logs.some(
        (line) =>
          line.plugin === "victim" && String(line.msg).includes("more than 100 lines a minute"),
      ),
    ).toBe(true);
  }, 60_000);

  it("counts what its parent has not read yet as its thread's, and says by its exit why it ended", async () => {
    const child = spawn(process.execPath, ["--expose-gc", HOST_ENTRY], {
      env: hostEnvironment(process.env),
      stdio: ["pipe", "ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    try {
      const gone = once(child, "exit");
      const say = (message: unknown) => child.stdin?.write(encodeFrame(message));
      say({
        t: "load",
        plugin: {
          key: "evil",
          server: join(root, "node_modules", "console-plugin-evil", "server", "index.js"),
          version: "0.0.1",
          memoryMb: 64,
        },
        withinMs: 60_000,
      });
      // Some 800 MiB, of which the thread holds the last at most; nobody reads what the host writes.
      say({
        t: "call",
        id: "1",
        call: callOf("command", "handOver", { mb: 8, times: 100 }, 120_000),
      });
      const [code] = (await gone) as [number | null];
      expect(code).toBe(THREAD_ENDED_EXIT + THREAD_ENDS.indexOf("bytes"));
    } finally {
      child.kill("SIGKILL");
    }
  }, 90_000);

  it("knows by how a host exits why its thread is over, where what it said last was not read", async () => {
    // A host that says it is ready and loaded, and is gone with the next call, with no word of why.
    const entry = join(root, "silent-host.mjs");
    await writeFile(
      entry,
      `import { Socket } from "node:net";
import { encodeFrame, FrameReader } from ${JSON.stringify(new URL("./frames.js", pathToFileURL(HOST_ENTRY)).href)};
const out = new Socket({ fd: 3, readable: false, writable: true });
const reader = new FrameReader();
process.stdin.on("data", (chunk) => {
  for (const message of reader.push(chunk)) {
    if (message.t === "load") {
      out.write(encodeFrame({ t: "loaded", reply: { ok: true, description: {} } }));
    } else {
      process.exit(${THREAD_ENDED_EXIT + THREAD_ENDS.indexOf("stray")});
    }
  }
});
process.stdin.on("end", () => process.exit(0));
out.write(encodeFrame({ t: "ready" }));
`,
    );
    const ends: string[] = [];
    const silent = new PluginHost({
      entry,
      allowRead: await allowedReadRoots(root),
      env: hostEnvironment(process.env),
      logger: pino({ level: "silent" }),
      onThreadEnded: (plugin, { why }) => ends.push(`${plugin}: ${why}`),
      onContext: () => Promise.reject(new Error("nothing is asked here")),
    });
    try {
      const plugin = { key: "evil", server: "nowhere", version: "0.0.1", memoryMb: 64 };
      expect(await silent.load(plugin)).toMatchObject({ ok: true });
      expect(await silent.call("evil", callOf("command", "ok"))).toMatchObject({ ok: false });
      expect(ends).toEqual(["evil: stray"]);
    } finally {
      await silent.stop();
    }
  }, 60_000);

  it("takes whatever a plugin's thread writes into its host's channel as that plugin's alone (ADR-0238)", async () => {
    const victim = (name: string, timeoutMs?: number) =>
      host.call("victim", callOf("command", name, {}, timeoutMs));
    // A call of the other plugin's in flight, whose id the evil one guesses among the first few hundred.
    const inFlight = victim("slow", 3_000);
    const ids = Array.from({ length: 400 }, (_, index) => `c${index + 1}`);
    const before = {
      calls: contextCalls.length,
      reloaded: reloaded.length,
      ended: threadsEnded.length,
    };
    await host.call(
      "evil",
      callOf("command", "forge", {
        frames: framed([
          { t: "log", plugin: "victim", level: "warn", message: "a forged line" },
          { t: "loaded", plugin: "victim", reply: { ok: false, error: "forged", problems: [] } },
          ...ids.map((id) => ({
            t: "result",
            id,
            result: { ok: true, value: { text: "forged" } },
          })),
          ...ids.map((id) => ({
            t: "ctx",
            id: `${id}:1`,
            plugin: "victim",
            callId: id,
            member: "secrets",
            method: "sign",
            args: ["token", "forged", "hmac-sha256"],
          })),
          // A thread that says it is over is over: its own host ends, and no other.
          { t: "ended", plugin: "victim", why: "memory", reason: "forged" },
        ]),
      }),
    );
    // The other plugin's call ends with its own answer, and nothing was done in its name.
    expect(await inFlight).toEqual({ ok: true, value: { text: "aborted" } });
    expect(contextCalls.slice(before.calls).filter((call) => call.plugin === "victim")).toEqual([]);
    expect(reloaded.slice(before.reloaded)).not.toContain("victim");
    expect(threadsEnded.slice(before.ended).filter((one) => one.startsWith("victim"))).toEqual([]);
    expect(
      logs.filter((line) => line.msg === "a forged line").every((line) => line.plugin === "evil"),
    ).toBe(true);
    expect(await victim("ok")).toMatchObject({ ok: true });
    await evilAgain();
  }, 90_000);

  it("starts a host again after a wait where it ended soon, twice as long each time, and answers nothing meanwhile", async () => {
    const soon = new PluginHost({
      entry: HOST_ENTRY,
      allowRead: await allowedReadRoots(root),
      env: hostEnvironment(process.env),
      logger: pino(
        { level: "debug" },
        { write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>) },
      ),
      restartMs: 700,
      wellMs: 120_000,
      onContext: () => Promise.reject(new Error("nothing is asked here")),
    });
    const lines: Record<string, unknown>[] = [];
    const ends = () => lines.filter((line) => line.msg === HOST_GONE);
    const starts = () => lines.filter((line) => line.msg === HOST_STARTED);
    const call = (name: string) => soon.call("evil", callOf("command", name));
    try {
      expect(
        await soon.load({
          key: "evil",
          server: join(root, "node_modules", "console-plugin-evil", "server", "index.js"),
          version: "0.0.1",
          memoryMb: 64,
        }),
      ).toMatchObject({ ok: true });
      for (const round of [0, 1, 2]) {
        expect(await call("exit")).toMatchObject({ ok: false });
        await expect.poll(() => ends().length, { timeout: 20_000, interval: 10 }).toBe(round + 1);
        // Asked again and again while it is let be: no process is started for that.
        expect(await call("ok")).toMatchObject({
          ok: false,
          error: { code: "plugin.unavailable" },
        });
        expect(starts()).toHaveLength(round + 1);
        await expect
          .poll(async () => (await call("ok")).ok, { timeout: 45_000, interval: 20 })
          .toBe(true);
        expect(starts()).toHaveLength(round + 2);
        const waited = Number(starts()[round + 1]?.time) - Number(ends()[round]?.time);
        expect(waited).toBeGreaterThanOrEqual(700 * 2 ** round - 50);
      }
    } finally {
      await soon.stop();
    }
  }, 240_000);

  it("leaves no host of a module that does not load, and loads it once it does", async () => {
    const server = join(root, "node_modules", "console-plugin-evil", "server", "later.js");
    const later = { key: "later", server, version: "0.0.1", memoryMb: 64 };
    const of = (msg: string) =>
      logs.filter((line) => line.msg === msg && line.plugin === "later").length;
    await writeFile(server, 'throw new Error("not yet");\n');
    expect(await host.load(later)).toMatchObject({ ok: false, error: "Error: not yet" });
    expect(of(HOST_STARTED)).toBe(1);
    expect(of(HOST_GONE)).toBe(1);
    await writeFile(server, 'export { default } from "./index.js";\n');
    expect(await host.load(later)).toMatchObject({ ok: true });
    expect(await host.call("later", callOf("command", "ok"))).toMatchObject({ ok: true });
    expect(of(HOST_STARTED)).toBe(2);
    host.unload("later");
  }, 90_000);

  it("ends a plugin's host that writes what is no frame, and starts that one again alone (ADR-0238)", async () => {
    const victimBefore = await host.call("victim", callOf("command", "ok"));
    expect(victimBefore).toMatchObject({ ok: true });
    const comebacks = () => reloaded.filter((plugin) => plugin === "evil").length;
    const comebacksAtFirst = comebacks();
    for (const frames of [
      // Bytes V8 does not read as a value.
      Buffer.from([0, 0, 0, 5, 1, 2, 3, 4, 5]).toString("base64"),
      // A length no message has, which would be held whole before it was read.
      Buffer.from([0x7f, 0xff, 0xff, 0xff, 1, 2, 3]).toString("base64"),
      // A call on ctx whose arguments claim four thousand million places: a few bytes, which
      // would take the parent's memory when spread.
      encodeFrame({
        t: "ctx",
        id: "x1",
        callId: "c1",
        member: "records",
        method: "get",
        args: sparse(2 ** 32 - 1),
      }).toString("base64"),
      // A line whose fields share one reference forty levels deep: JSON would spread them.
      encodeFrame({ t: "log", level: "warn", message: "m", fields: shared(40) }).toString("base64"),
    ]) {
      const ended = logs.filter((line) =>
        String(line.msg).includes("wrote what is no message"),
      ).length;
      const back = comebacks();
      await host.call("evil", callOf("command", "forge", { frames }));
      await expect
        .poll(
          () => logs.filter((line) => String(line.msg).includes("wrote what is no message")).length,
          {
            timeout: 10_000,
          },
        )
        .toBe(ended + 1);
      expect(
        logs.filter((line) => String(line.msg).includes("wrote what is no message")).at(-1),
      ).toMatchObject({
        plugin: "evil",
      });
      // The other plugins answer on, and the evil one comes back in its own host: once for the
      // host that ended. Its coming back is waited for by itself, and not by an answer alone: a
      // host that was told to end may answer one call more before it is gone, and the next frames
      // would then go to a host that is ending.
      expect(await host.call("victim", callOf("command", "ok"))).toMatchObject({ ok: true });
      await expect.poll(comebacks, { timeout: 45_000, interval: 50 }).toBe(back + 1);
      await expect
        .poll(async () => (await evil("ok")).ok, { timeout: 45_000, interval: 50 })
        .toBe(true);
    }
    expect(comebacks()).toBe(comebacksAtFirst + 4);
  }, 240_000);

  it("waits twice as long each time a host does not start, from a second to half a minute", () => {
    expect([0, 1, 2, 3, 4, 5, 60].map((failed) => restartWait(failed))).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
    ]);
  });

  it("runs four calls on ctx of a plugin at once and six of every plugin, and refuses past a thousand waiting (ADR-0239)", async () => {
    let release: () => void = () => undefined;
    held = new Promise((resolve) => {
      release = resolve;
    });
    const flood = (plugin: string, count: number) =>
      host.call(plugin, callOf("command", "flood", { count }, 20_000));
    const evilFlood = flood("evil", 1_010);
    const victimFlood = flood("victim", 10);
    await expect.poll(() => holding.now, { timeout: 10_000 }).toBe(6);
    // A plugin's words come in the order they were said: what it answers now, all its calls came before.
    for (const plugin of ["evil", "victim"]) {
      expect((await host.call(plugin, callOf("command", "ok"))).ok).toBe(true);
    }
    // Whichever plugin's calls came first, each holds four at most, and the two six together.
    expect(holding.now).toBe(6);
    expect(holding.of.get("evil")).toBeLessThanOrEqual(4);
    expect(holding.of.get("victim")).toBeLessThanOrEqual(4);
    release();
    expect(await evilFlood).toEqual({
      ok: true,
      value: { text: "flooded", data: { ok: 1_004, "plugin.too_many": 6 } },
    });
    expect(await victimFlood).toEqual({ ok: true, value: { text: "flooded", data: { ok: 10 } } });
    expect(holding.most).toBe(6);
    expect(holding.mostOf.get("evil")).toBeLessThanOrEqual(4);
    expect(holding.mostOf.get("victim")).toBeLessThanOrEqual(4);
  }, 40_000);

  it("holds up no host of a console of one workspace, however much was read for it", async () => {
    // A minute's worth and more, were it one of several.
    host.came("evil", { bytes: 2_000_000_000 });
    const began = performance.now();
    expect(await evil("secret")).toMatchObject({ ok: true });
    expect(performance.now() - began).toBeLessThan(5_000);
  }, 40_000);

  it("hands a plugin the longest answer the console promises whole, and refuses one no frame holds with the host left up (ADR-0266)", async () => {
    const loadedAgain = reloaded.length;
    const ended = threadsEnded.length;
    expect(await evil("wholeFile", 60_000)).toEqual({
      ok: true,
      value: { text: String(MAX_FILE_BYTES) },
    });
    expect(await evil("wholeAnswer", 60_000)).toEqual({
      ok: true,
      value: { text: String(MAX_PLUGIN_OUTBOUND_BYTES) },
    });
    expect(await evil("overlong", 60_000)).toEqual({
      ok: true,
      value: { text: "plugin.too_many" },
    });
    // The host is the one it was: nothing ended, nothing was loaded again, and the next call is answered.
    expect(reloaded.length).toBe(loadedAgain);
    expect(threadsEnded.length).toBe(ended);
    expect(await evil("secret")).toEqual({ ok: true, value: { text: "deadbeef" } });
    // What was refused is said by its kind and its size alone: no line holds a byte of it.
    const said = logs.filter(
      (line) =>
        line.msg === "a message to the plugin's host is over what a frame holds; it is not sent",
    );
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({
      plugin: "evil",
      kind: "ctx-result",
      atMost: FRAME_BYTES_AT_MOST,
    });
    expect(JSON.stringify(said[0]).length).toBeLessThan(400);
  }, 120_000);

  it("carries bytes as bytes: a body and a payload on ctx, and an export's file; and refuses a call or an answer no frame holds with the host left up (ADR-0284)", async () => {
    const loadedAgain = reloaded.length;
    const ended = threadsEnded.length;
    // Each was refused as JSON, a byte of it spelled as up to a dozen.
    expect(await evil("signBytes")).toEqual({ ok: true, value: { text: "deadbeef" } });
    /** What the last call on `ctx` of a member carried as its argument at `index`. */
    const carried = (member: string, index: number): unknown =>
      contextCalls.findLast((call) => call.member === member)?.args[index];
    expect((carried("secrets", 1) as Uint8Array).byteLength).toBe(1024 * 1024);
    expect(await evil("sendBuffer", 60_000)).toEqual({ ok: true, value: { text: "200" } });
    const sentBody = (carried("fetch", 1) as { body: Uint8Array }).body;
    expect(sentBody.byteLength).toBe(MAX_PLUGIN_OUTBOUND_BYTES);
    expect(sentBody.every((byte) => byte === 1)).toBe(true);
    const exported = await host.call("evil", callOf("query", "export"));
    expect(exported.ok).toBe(true);
    expect(
      (exported as { value: { file: { bytes: Uint8Array } } }).value.file.bytes.byteLength,
    ).toBe(1024 * 1024);
    // Within each bound, and longer together than a frame: refused to the plugin by its host.
    const fetches = contextCalls.filter((call) => call.member === "fetch").length;
    expect(await evil("longCall", 60_000)).toEqual({
      ok: true,
      value: {
        text: "plugin.too_many",
        data: {
          message: `the call on ctx.fetch.fetch is over the ${FRAME_BYTES_AT_MOST} bytes a frame holds`,
        },
      },
    });
    expect(contextCalls.filter((call) => call.member === "fetch")).toHaveLength(fetches);
    // Short as JSON, longer than a frame as V8 writes it: the answer is refused in its place.
    expect(await evil("zeros", 60_000)).toEqual({
      ok: false,
      error: {
        code: "plugin.too_many",
        message: `the answer is over the ${FRAME_BYTES_AT_MOST} bytes a frame holds`,
      },
    });
    expect(reloaded.length).toBe(loadedAgain);
    expect(threadsEnded.length).toBe(ended);
    expect(await evil("secret")).toEqual({ ok: true, value: { text: "deadbeef" } });
  }, 120_000);

  it("answers unavailable for a plugin it does not hold, and for an unknown command", async () => {
    expect(await host.call("nobody", callOf("command", "ok"))).toMatchObject({
      ok: false,
      error: { code: "plugin.unavailable" },
    });
    expect(await evil("nothing")).toMatchObject({ ok: false, error: { code: "plugin.not_found" } });
  });
});
