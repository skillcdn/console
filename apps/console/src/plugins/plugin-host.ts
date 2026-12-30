// The plugin host (docs/specs/plugins/host-and-lifecycle.md, "The host"): the child process the api
// and worker roles spawn for each plugin under Node's permission model with an empty environment
// (ADR-0238), which runs the plugin in a worker thread and carries messages between the thread and
// the parent. It holds no database, no configuration and no secret; it decides nothing: a call on
// `ctx` goes to the parent, which decides and answers. Compiled to dist/plugins/plugin-host.js;
// started by `host.ts` alone, which writes frames to its standard input and reads frames from
// its fourth descriptor (frames.ts).
import { Socket } from "node:net";
import process from "node:process";
import { Worker } from "node:worker_threads";
import { encodeFrame, FRAME_BYTES_AT_MOST, FrameReader, frameWithin } from "./frames.js";
import type {
  CallResult,
  FromHost,
  FromWorker,
  HostPlugin,
  PluginCall,
  ToHost,
  ToWorker,
} from "./protocol.js";
import { TIMEOUT, tooLarge, UNAVAILABLE } from "./protocol.js";

/** How long a server module gets to load and describe itself. */
const LOAD_MS = 10_000;
/** After a call's time is up and its signal fired, how long the thread gets before it is ended. */
const ABORT_GRACE_MS = 500;

/**
 * How long a thread may work on with no call running in it before it is ended: what a plugin
 * begins in a call is over with it, and what goes on takes the machine from everybody else.
 */
const STRAY_MS = 30_000;
/** How often within that time it is looked at, each time to be found at work for most of the time since the last. */
const STRAY_LOOKS = 6;
const STRAY_SHARE = 0.5;
/** How often what the host's process holds is looked at. */
const MEMORY_LOOK_MS = 500;
/**
 * What a plugin's thread may hold beside its memory: its heap has that bound of V8's, and bytes
 * are outside it. Twice what the longest frames, one upon another, were measured to leave with
 * the process, which gives back late what nobody holds any longer.
 */
const MEMORY_BESIDE_BYTES = 256 * 1024 * 1024;

/**
 * What the process holds that is not this thread's, which reads and writes the frames and is slow
 * to let go of them. Read of the process, since a thread's own figures leave out shared memory.
 */
function heldBeside(): number {
  const { rss, heapTotal, external } = process.memoryUsage();
  return rss - heapTotal - external;
}
/** The same before there was a plugin's thread: once, or a thread would begin with what the last one left. */
const HELD_BEFORE = heldBeside();

/** The parent's end of what the host says: the descriptor the parent opened for it. */
const out = new Socket({ fd: 3, readable: false, writable: true });

const send = (message: FromHost) => {
  out.write(encodeFrame(message));
};

/**
 * Writes a message to the parent and answers true, or writes nothing and answers false where no
 * frame holds it: the parent ends a host that writes a longer one (ADR-0238), and what a thread
 * hands its host is the plugin's to make as long as it likes (ADR-0284).
 */
const sendWithin = (message: FromHost): boolean => {
  const frame = frameWithin(message);
  if (frame === undefined) {
    return false;
  }
  out.write(frame);
  return true;
};

interface Running {
  readonly plugin: string;
  readonly timer: NodeJS.Timeout;
  grace?: NodeJS.Timeout;
}

/** One plugin's thread, with what runs in it. */
class PluginThread {
  readonly plugin: HostPlugin;
  private readonly loadMs: number;
  private worker: Worker | undefined;
  private loading: Promise<boolean> | undefined;
  private readonly strayMs: number;
  /** The calls running in this thread, by id. */
  private readonly calls = new Set<string>();
  /** Whether a call was made since the thread was last looked at. */
  private called = false;

  constructor(plugin: HostPlugin, loadMs = LOAD_MS, strayMs = STRAY_MS) {
    this.plugin = plugin;
    this.loadMs = loadMs;
    this.strayMs = strayMs;
  }

  /** Starts the thread and waits for the module to describe itself; answers whether it loaded. */
  load(report: boolean): Promise<boolean> {
    if (this.loading !== undefined) {
      return this.loading;
    }
    this.loading = new Promise<boolean>((resolve) => {
      const worker = new Worker(new URL("./plugin-worker.js", import.meta.url), {
        workerData: { key: this.plugin.key, server: this.plugin.server },
        env: {},
        resourceLimits: { maxOldGenerationSizeMb: this.plugin.memoryMb },
        stdout: true,
        stderr: true,
      });
      // What the plugin prints goes nowhere: it has ctx.log.
      worker.stdout.resume();
      worker.stderr.resume();
      this.worker = worker;
      this.watch(worker);
      let settled = false;
      const settle = (ok: boolean) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(ok);
        }
      };
      const timer = setTimeout(() => {
        if (report) {
          send({
            t: "loaded",
            reply: {
              ok: false,
              error: `the server module did not load within ${this.loadMs} ms`,
              problems: [],
            },
          });
        }
        this.end("the server module did not load in time");
        settle(false);
      }, this.loadMs);
      worker.on("message", (message: FromWorker) => {
        switch (message.t) {
          case "loaded":
            if (report) {
              send({ t: "loaded", reply: message.reply });
            }
            if (!message.reply.ok) {
              this.end("the server module did not load");
            }
            settle(message.reply.ok);
            return;
          case "result":
            // A thread answers its own plugin's calls and no other's.
            finish(message.id, message.result, this.plugin.key);
            return;
          case "ctx":
            if (
              !sendWithin({
                t: "ctx",
                id: message.id,
                callId: message.callId,
                member: message.member,
                method: message.method,
                args: message.args,
              })
            ) {
              // Refused to the plugin, which can make it shorter, and the host stays up.
              this.post({
                t: "ctx-result",
                id: message.id,
                ok: false,
                error: {
                  code: "plugin.too_many",
                  message: `the call on ctx.${message.member}.${message.method} is over the ${FRAME_BYTES_AT_MOST} bytes a frame holds`,
                },
              });
            }
            return;
          case "log":
            send({
              t: "log",
              level: message.level,
              message: message.message,
              fields: message.fields,
            });
            return;
          default:
            return;
        }
      });
      worker.on("error", (error) => {
        const code = (error as { code?: string }).code;
        const reason =
          code === "ERR_WORKER_OUT_OF_MEMORY"
            ? "the thread grew past its memory"
            : `the thread crashed: ${error.message}`;
        if (!settled && report) {
          send({ t: "loaded", reply: { ok: false, error: reason, problems: [] } });
        }
        this.ended(reason);
        settle(false);
      });
      worker.on("exit", (code) => {
        if (this.worker === worker) {
          this.ended(`the thread ended with ${code}`);
        }
        settle(false);
      });
    });
    return this.loading;
  }

  /**
   * Ends the thread where it works on with no call running, and where it holds more than its
   * plugin may: bytes are outside the heap that has its bound of V8's, and as much the machine's.
   */
  private watch(worker: Worker): void {
    const { performance } = worker;
    let last = performance.eventLoopUtilization();
    let strays = 0;
    const work = setInterval(() => {
      const now = performance.eventLoopUtilization();
      const { utilization } = performance.eventLoopUtilization(now, last);
      last = now;
      const stray = this.calls.size === 0 && !this.called && utilization > STRAY_SHARE;
      this.called = false;
      strays = stray ? strays + 1 : 0;
      if (strays >= STRAY_LOOKS && this.worker === worker) {
        this.end("the thread worked on with no call running");
      }
    }, this.strayMs / STRAY_LOOKS);
    const atMost = HELD_BEFORE + this.plugin.memoryMb * 1024 * 1024 + MEMORY_BESIDE_BYTES;
    const memory = setInterval(() => {
      if (heldBeside() > atMost && this.worker === worker) {
        this.end("the thread grew past its memory");
      }
    }, MEMORY_LOOK_MS);
    worker.once("exit", () => {
      clearInterval(work);
      clearInterval(memory);
    });
  }

  /** Whether the thread is there to take a call. */
  get alive(): boolean {
    return this.worker !== undefined;
  }

  post(message: ToWorker): void {
    this.worker?.postMessage(message);
  }

  track(id: string): void {
    this.called = true;
    this.calls.add(id);
  }

  untrack(id: string): void {
    this.calls.delete(id);
  }

  /** Ends the thread: what ran in it fails as unavailable, and the next call starts it afresh. */
  end(reason: string): void {
    const worker = this.worker;
    this.worker = undefined;
    this.loading = undefined;
    void worker?.terminate();
    this.ended(reason);
  }

  private ended(reason: string): void {
    this.worker = undefined;
    this.loading = undefined;
    const failed = [...this.calls];
    this.calls.clear();
    for (const id of failed) {
      finish(id, { ok: false, error: UNAVAILABLE });
    }
    send({ t: "thread", event: "ended", reason });
  }
}

const threads = new Map<string, PluginThread>();
const running = new Map<string, Running>();

/**
 * Ends a call with its result. `from` is the plugin whose thread answered, where one did: a call
 * of another plugin is not its to answer, whatever id it names, and the answer is dropped.
 */
function finish(id: string, result: CallResult, from?: string): void {
  const found = running.get(id);
  if (found === undefined || (from !== undefined && found.plugin !== from)) {
    return;
  }
  running.delete(id);
  clearTimeout(found.timer);
  if (found.grace !== undefined) {
    clearTimeout(found.grace);
  }
  threads.get(found.plugin)?.untrack(id);
  const over = result.ok ? tooLarge(result.value, "the answer") : undefined;
  const answered = sendWithin({
    t: "result",
    id,
    result: over === undefined ? result : { ok: false, error: over },
  });
  if (!answered) {
    send({
      t: "result",
      id,
      result: {
        ok: false,
        error: {
          code: "plugin.too_many",
          message: `the answer is over the ${FRAME_BYTES_AT_MOST} bytes a frame holds`,
        },
      },
    });
  }
}

async function call(id: string, key: string, call: PluginCall): Promise<void> {
  const thread = threads.get(key);
  if (thread === undefined) {
    send({ t: "result", id, result: { ok: false, error: UNAVAILABLE } });
    return;
  }
  if (!thread.alive && !(await thread.load(false))) {
    send({ t: "result", id, result: { ok: false, error: UNAVAILABLE } });
    return;
  }
  const entry: Running = {
    plugin: key,
    timer: setTimeout(() => {
      // The signal fires first; a plugin that does not stop is ended with its thread.
      thread.post({ t: "abort", id });
      entry.grace = setTimeout(() => {
        if (running.has(id)) {
          finish(id, { ok: false, error: TIMEOUT });
          thread.end("a call ran past its time");
        }
      }, ABORT_GRACE_MS);
    }, call.timeoutMs),
  };
  running.set(id, entry);
  thread.track(id);
  thread.post({ t: "call", id, call });
}

function receive(message: ToHost): void {
  switch (message.t) {
    case "load": {
      threads.get(message.plugin.key)?.end("the plugin is loaded again");
      const thread = new PluginThread(message.plugin, message.withinMs, message.strayMs);
      threads.set(message.plugin.key, thread);
      void thread.load(true);
      return;
    }
    case "unload":
      threads.get(message.plugin)?.end("the plugin is unloaded");
      threads.delete(message.plugin);
      return;
    case "call":
      void call(message.id, message.plugin, message.call);
      return;
    case "ctx-result": {
      // The id of a call on ctx begins with the id of the call it was made in.
      const callId = message.id.slice(0, message.id.lastIndexOf(":"));
      const found = running.get(callId);
      if (found === undefined) {
        return;
      }
      threads.get(found.plugin)?.post({
        t: "ctx-result",
        id: message.id,
        ok: message.ok,
        value: message.value,
        error: message.error,
      });
      return;
    }
    default:
      return;
  }
}

/** Ends every thread and the host: the parent is gone, or spoke what is no frame. */
function leave(code: number): never {
  for (const thread of threads.values()) {
    thread.end("the parent is gone");
  }
  process.exit(code);
}

const reader = new FrameReader();
process.stdin.on("data", (chunk: Buffer) => {
  let messages: unknown[];
  try {
    messages = reader.push(chunk);
  } catch {
    // What the parent writes is frames; anything else means the stream is not to be read on.
    leave(1);
  }
  for (const message of messages) {
    receive(message as ToHost);
  }
});
// The parent closes the pipe to end the host, and the pipe closes when the parent is gone.
process.stdin.on("end", () => leave(0));
process.stdin.on("error", () => leave(0));
out.on("error", () => leave(0));

send({ t: "ready" });
