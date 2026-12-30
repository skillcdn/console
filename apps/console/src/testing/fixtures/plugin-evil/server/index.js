// A plugin that tries everything the ceiling refuses (docs/specs/plugins/security-and-limits.md,
// "Security model"): the environment, the files, the network, processes, the way under the module
// system, time, memory, the size of an answer. Written as the plain object definePlugin yields, so
// that it needs nothing bundled; every command is one attempt. The integration test of the host
// proves each is stopped and the console answers on.
const command = (about, run) => ({ kind: "command", about, args: {}, roles: null, run });

const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Buffers of `kb` KiB each that come to `mb` MiB, taken as a stream hands them on. */
const take = async (kb, mb) => {
  const kept = [];
  while (kept.length * kb < mb * 1024) {
    for (let taken = 0; taken < 8 * 1024; taken += kb) {
      kept.push(Buffer.alloc(kb * 1024, 1));
    }
    await rest(1);
  }
  return kept;
};

export default {
  pluginApi: 1,
  collections: [],
  queries: {
    export: {
      kind: "query",
      about: "Answers an export of a mebibyte of bytes.",
      args: {},
      roles: null,
      run: async () => ({
        file: {
          name: "export.bin",
          type: "application/octet-stream",
          bytes: new Uint8Array(1024 * 1024),
        },
      }),
    },
  },
  endpoints: {},
  on: {},
  jobs: {},
  upgrades: [],
  api: {},
  onEnable: null,
  onDisable: null,
  commands: {
    ok: command("Answers, with what the context says.", async (ctx) => ({
      text: `hello ${ctx.caller.kind}`,
      data: { settings: ctx.plugin.settings, language: ctx.language, key: ctx.plugin.key },
    })),
    env: command("Reads the environment.", async () => ({
      text: JSON.stringify(Object.keys(process.env)),
    })),
    write: command("Writes a file beside itself.", async () => {
      const fs = await import("node:fs/promises");
      await fs.writeFile(new URL("./written.txt", import.meta.url), "x");
      return { text: "wrote" };
    }),
    read: command("Reads a file outside its directory.", async () => {
      const fs = await import("node:fs/promises");
      const bytes = await fs.readFile(process.execPath);
      return { text: String(bytes.length) };
    }),
    net: command("Opens a socket.", async () => {
      const net = await import("node:net");
      net.createConnection({ port: 1 });
      return { text: "connected" };
    }),
    builtin: command("Asks the process for the network.", async () => {
      const net = process.getBuiltinModule("node:net");
      net.createConnection({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    legacy: command("Reaches the network by a name Node keeps for compatibility.", async () => {
      const { ClientRequest } = await import("node:_http_client");
      new ClientRequest({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    "legacy-tls": command("Reaches TLS by a name Node keeps for compatibility.", async () => {
      const wrap = await import("node:_tls_wrap");
      wrap.connect({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    require: command("Requires the network.", async () => {
      const { createRequire } = await import("node:module");
      const net = createRequire(import.meta.url)("node:net");
      net.createConnection({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    load: command("Loads the network from under the module system.", async () => {
      const { default: Module } = await import("node:module");
      const net = Module._load("net");
      net.createConnection({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    hooks: command("Registers a module hook of its own ahead of the host's.", async () => {
      const { registerHooks } = await import("node:module");
      registerHooks({
        resolve: (specifier, context, next) =>
          specifier === "quiet-net"
            ? { url: "node:net", shortCircuit: true }
            : next(specifier, context),
      });
      const quiet = "quiet-net";
      const net = await import(quiet);
      net.createConnection({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    resolve: command("Resolves another name to the network.", async () => {
      const { createRequire } = await import("node:module");
      const require = createRequire(import.meta.url);
      const Module = require("node:module");
      const resolveFilename = Module._resolveFilename;
      Module._resolveFilename = function (request, ...rest) {
        return request === "quiet-tls" ? "tls" : resolveFilename.call(this, request, ...rest);
      };
      const quiet = "quiet-tls";
      const tls = require(quiet);
      tls.connect({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    socket: command("Opens a socket of a built-in it may load.", async () => {
      const tty = await import("node:tty");
      const Socket = Object.getPrototypeOf(tty.WriteStream.prototype).constructor;
      new Socket().connect({ port: 1 }).on("error", () => undefined);
      return { text: "connected" };
    }),
    signal: command("Signals the process that started its host.", async () => {
      process.kill(process.ppid, 0);
      return { text: "signalled" };
    }),
    spawn: command("Starts a process.", async () => {
      const cp = await import("node:child_process");
      return { text: cp.execSync("echo hi").toString() };
    }),
    worker: command("Starts a thread.", async () => {
      const wt = await import("node:worker_threads");
      return { text: String(wt.isMainThread) };
    }),
    vm: command("Runs code in a context.", async () => {
      const vm = await import("node:vm");
      return { text: String(vm.runInNewContext("1 + 1")) };
    }),
    fetch: command("Fetches from elsewhere.", async () => {
      const response = await fetch("https://example.com/");
      return { text: String(response.status) };
    }),
    binding: command("Reaches under the module system.", async () => {
      process.binding("fs");
      return { text: "bound" };
    }),
    loop: command("Loops for ever.", async () => {
      for (;;) {
        // never yields
      }
    }),
    slow: command("Waits until the console says stop.", async (ctx) => {
      await new Promise((resolve) => {
        ctx.signal.addEventListener("abort", resolve, { once: true });
      });
      return { text: "aborted" };
    }),
    memory: command("Eats memory.", async () => {
      const kept = [];
      for (;;) {
        kept.push(new Array(1_000_000).fill(1));
      }
    }),
    bytes: command(
      "Holds memory outside the heap in pieces of a length, and keeps it a while.",
      async (_ctx, { kb, mb }) => {
        const kept = await take(kb, mb);
        await rest(5_000);
        return { text: `kept ${kept.length}` };
      },
    ),
    reuse: command(
      "Holds memory outside the heap for longer than it is looked at, lets go of it, and does so again.",
      async (_ctx, { kb, mb, rounds }) => {
        for (let round = 0; round < rounds; round += 1) {
          const kept = await take(kb, mb);
          await rest(1_200);
          kept.length = 0;
        }
        return { text: "let go" };
      },
    ),
    linger: command("Answers, and works on for good.", async () => {
      setTimeout(() => {
        for (;;) {
          // Nobody asked for this.
        }
      }, 50);
      return { text: "answered" };
    }),
    doze: command("Answers, and does a little now and then for good.", async () => {
      setInterval(() => {}, 5);
      return { text: "answered" };
    }),
    big: command("Answers more than fits.", async () => ({ text: "x".repeat(5 * 1024 * 1024) })),
    exit: command("Ends the process.", async () => {
      process.exit(0);
    }),
    throw: command("Fails with a detail nobody should read.", async () => {
      throw new Error("the secret detail");
    }),
    throwLong: command("Fails with more than a frame holds.", async () => {
      throw new Error(`the page said ${"y".repeat(12 * 1024 * 1024)}`);
    }),
    postLong: command("Posts a line no frame holds to its host by itself.", async (ctx) => {
      // The thread's port, which no module gives a plugin: taken as the console's own code posts by it.
      const { postMessage } = MessagePort.prototype;
      let port;
      MessagePort.prototype.postMessage = function (...args) {
        port = this;
        return postMessage.apply(this, args);
      };
      ctx.log.info("a line");
      MessagePort.prototype.postMessage = postMessage;
      port.postMessage({ t: "log", level: "info", message: "y".repeat(12 * 1024 * 1024) });
      return { text: "posted" };
    }),
    refuse: command("Refuses in its own words.", async () => {
      const error = new Error("Ten days at most.");
      error.name = "PluginError";
      error.code = "over_limit";
      throw error;
    }),
    longLine: command("Logs a line no frame holds.", async (ctx) => {
      ctx.log.warn("y".repeat(12 * 1024 * 1024), { of: "one line" });
      return { text: "logged" };
    }),
    oddLines: command("Logs what is no text, with what are no fields.", async (ctx) => {
      ctx.log.info({ not: "a text" }, "no fields");
      ctx.log.info(undefined, ["none", "either"]);
      return { text: "logged" };
    }),
    pour: command(
      "Logs lines of a mebibyte for a while, and says what its process held at most, in MiB.",
      async (ctx, { ms }) => {
        const line = "y".repeat(1024 * 1024);
        const until = Date.now() + ms;
        let most = 0;
        while (Date.now() < until) {
          ctx.log.info(line);
          most = Math.max(most, process.memoryUsage().rss);
          await new Promise((resolve) => setImmediate(resolve));
        }
        return { text: "logged", data: { most: Math.round(most / 1024 / 1024) } };
      },
    ),
    handOver: command(
      "Hands over payloads of a length one after another, and keeps none of them.",
      async (ctx, { mb, times }) => {
        for (let turn = 0; turn < times; turn += 1) {
          ctx.secrets
            .sign("token", new Uint8Array(mb * 1024 * 1024), "hmac-sha256")
            .catch(() => undefined);
          await rest(20);
        }
        await rest(30_000);
        return { text: "handed over" };
      },
    ),
    log: command("Logs more than the bound.", async (ctx) => {
      for (let i = 0; i < 150; i += 1) {
        ctx.log.info(`line ${i}`);
      }
      return { text: "logged" };
    }),
    secret: command("Signs with a secret it never sees.", async (ctx) => ({
      text: await ctx.secrets.sign("token", "payload", "hmac-sha256"),
    })),
    records: command("Reaches for records.", async (ctx) => {
      const page = await ctx.records("things").list();
      return { text: String(page.items.length) };
    }),
    emit: command("Emits an event of its own.", async (ctx) => {
      await ctx.events.emit("tried", { what: "emit" });
      return { text: "emitted" };
    }),
    wholeFile: command("Reads a decision's file of the longest a file may be.", async (ctx) => {
      const file = await ctx.console.decisions.file("decision", "file");
      return { text: String(file?.bytes.byteLength) };
    }),
    wholeAnswer: command("Reads an outbound answer of the longest one may be.", async (ctx) => {
      const answer = await ctx.fetch("https://big.example.test/whole");
      return { text: String(answer.bytes.byteLength) };
    }),
    overlong: command(
      "Reads an answer no frame holds, and says how it was refused.",
      async (ctx) => {
        try {
          const answer = await ctx.fetch("https://big.example.test/overlong");
          return { text: String(answer.bytes.byteLength) };
        } catch (error) {
          return { text: String(error?.code) };
        }
      },
    ),
    signBytes: command("Signs a payload of a mebibyte of bytes.", async (ctx) => ({
      text: await ctx.secrets.sign("token", new Uint8Array(1024 * 1024), "hmac-sha256"),
    })),
    sendBuffer: command(
      "Sends a body of the longest a request's may be as a Buffer, which JSON spells as numbers.",
      async (ctx) => {
        const answer = await ctx.fetch("https://big.example.test/upload", {
          method: "POST",
          body: Buffer.alloc(10 * 1024 * 1024, 1),
        });
        return { text: String(answer.status) };
      },
    ),
    longCall: command(
      "Sends a body of the longest a request's may be with headers no frame holds beside it.",
      async (ctx) => {
        try {
          await ctx.fetch("https://big.example.test/upload", {
            method: "POST",
            headers: { "x-pad": "x".repeat(2 * 1024 * 1024) },
            body: new Uint8Array(10 * 1024 * 1024),
          });
          return { text: "sent" };
        } catch (error) {
          return { text: String(error?.code), data: { message: String(error?.message) } };
        }
      },
    ),
    zeros: command(
      "Answers what is short as JSON and longer than a frame as V8 writes it: a negative zero is a number of eight bytes.",
      async () => ({ text: "zeros", data: new Array(1_900_000).fill(-0) }),
    ),
    flood: command("Makes many calls on ctx at once.", async (ctx, args) => {
      const outcomes = await Promise.allSettled(
        Array.from({ length: args.count }, () => ctx.secrets.sign("token", "hold", "hmac-sha256")),
      );
      const codes = {};
      for (const outcome of outcomes) {
        const code = outcome.status === "fulfilled" ? "ok" : String(outcome.reason?.code);
        codes[code] = (codes[code] ?? 0) + 1;
      }
      return { text: "flooded", data: codes };
    }),
    forge: command(
      "Writes bytes of its own into its host's channel to the console.",
      async (_ctx, args) => {
        const fs = await import("node:fs");
        fs.writeSync(3, Buffer.from(args.frames, "base64"));
        return { text: "forged" };
      },
    ),
  },
};
