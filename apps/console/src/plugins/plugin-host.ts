// The plugin host (docs/specs/plugins/host-and-lifecycle.md, "The host"): the child process the api
// and worker roles spawn for each plugin under Node's permission model with an empty environment
// (ADR-0238), which runs the plugin in a worker thread and carries messages between the thread and
// the parent. It holds no database, no configuration and no secret; it decides nothing: a call on
// `ctx` goes to the parent, which decides and answers. It has one thread in its life and ends with
// it, whatever ended that: the parent starts it anew. Compiled to dist/plugins/plugin-host.js;
// started by `host.ts` alone, which writes frames to its standard input and reads frames from
// its fourth descriptor (frames.ts).
import { Socket } from "node:net";
import process from "node:process";
import { Worker } from "node:worker_threads";
import {
  encodeFrame,
  FRAME_BYTES_AT_MOST,
  FrameReader,
  frameWithin,
  LOG_MESSAGE_CHARS_AT_MOST,
  lineKept,
} from "./frames.js";
import type {
  CallResult,
  FromHost,
  FromWorker,
  HostPlugin,
  LoadReply,
  PluginCall,
  ThreadEnd,
  ToHost,
  ToWorker,
} from "./protocol.js";
import {
  LOG_LINES_A_MINUTE,
  THREAD_ENDED_EXIT,
  THREAD_ENDS,
  tooLarge,
  UNAVAILABLE,
} from "./protocol.js";

/** How long a server module gets to load and describe itself. */
const LOAD_MS = 10_000;
/** After a call's time is up and its signal fired, how long the thread gets before it is ended. */
const ABORT_GRACE_MS = 500;
/** How long what was written gets to reach the parent before the host is gone. */
const LEAVE_MS = 500;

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
/** How much the host writes to its parent before it looks at what it holds, however soon after the last look. */
const LOOK_BYTES = 64 * 1024 * 1024;

/** The parent's end of what the host says: the descriptor the parent opened for it. */
const out = new Socket({ fd: 3, readable: false, writable: true });
/** Whether the host is on its way out: what it had to say is said. */
let leaving = false;
/** What was written to the parent since what the host holds was looked at, in bytes. */
let written = 0;

/**
 * What the process holds that is not this thread's, which reads and writes the frames and is slow
 * to let go of them; what the parent has not read yet is the plugin's all the same, which can
 * hand over more, and faster, than anybody reads. Read of the process, since a thread's own
 * figures leave out shared memory.
 */
function heldBeside(): number {
  const { rss, heapTotal, external } = process.memoryUsage();
  return rss - heapTotal - external + out.writableLength;
}

function write(frame: Buffer): void {
  if (leaving) {
    return;
  }
  out.write(frame);
  written += frame.length;
  if (written >= LOOK_BYTES) {
    written = 0;
    thread?.look();
  }
}

const send = (message: FromHost) => write(encodeFrame(message));

/**
 * Writes a message to the parent and answers true, or writes nothing and answers false where no
 * frame holds it: the parent ends a host that writes a longer one (ADR-0238), and what a thread
 * hands its host is the plugin's to make as long as it likes (ADR-0284).
 */
const sendWithin = (message: FromHost): boolean => {
  if (leaving) {
    return true;
  }
  const frame = frameWithin(message);
  if (frame === undefined) {
    return false;
  }
  write(frame);
  return true;
};

interface Running {
  readonly timer: NodeJS.Timeout;
  grace?: NodeJS.Timeout;
}

/** The calls running in the thread, by id. */
const running = new Map<string, Running>();
/** The one thread the host has, once it was told what to load. */
let thread: PluginThread | undefined;

/** The plugin's thread. */
class PluginThread {
  private readonly worker: Worker;
  private readonly strayMs: number;
  /** Whether the module said what it is, or did not load, which the parent ends the host for. */
  private state: "loading" | "loaded" | "failed" = "loading";
  /** Whether a call was made since the thread was last looked at. */
  private called = false;
  /** What the process may hold beside this thread's own, once the plugin's is there. */
  private readonly heldAtMost: number;
  /** The minute whose lines are counted, and how many it has. */
  private minute = 0;
  private lines = 0;

  constructor(plugin: HostPlugin, loadMs = LOAD_MS, strayMs = STRAY_MS) {
    this.strayMs = strayMs;
    this.heldAtMost = heldBeside() + plugin.memoryMb * 1024 * 1024 + MEMORY_BESIDE_BYTES;
    this.worker = new Worker(new URL("./plugin-worker.js", import.meta.url), {
      workerData: { key: plugin.key, server: plugin.server },
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: plugin.memoryMb },
      stdout: true,
      stderr: true,
    });
    // What the plugin prints goes nowhere: it has ctx.log.
    this.worker.stdout.resume();
    this.worker.stderr.resume();
    this.watch();
    const timer = setTimeout(() => {
      this.described({
        ok: false,
        error: `the server module did not load within ${loadMs} ms`,
        problems: [],
      });
    }, loadMs);
    this.worker.on("message", (message: FromWorker) => {
      if (message.t === "loaded") {
        clearTimeout(timer);
        this.described(message.reply);
      } else {
        this.receive(message);
      }
    });
    this.worker.on("error", (error) => {
      clearTimeout(timer);
      const outOfMemory = (error as { code?: string }).code === "ERR_WORKER_OUT_OF_MEMORY";
      this.over(
        outOfMemory ? "memory" : "itself",
        outOfMemory
          ? "the thread grew past its memory"
          : `the thread crashed: ${String(error?.message).slice(0, LOG_MESSAGE_CHARS_AT_MOST)}`,
      );
    });
    this.worker.on("exit", (code) => {
      clearTimeout(timer);
      this.over("itself", `the thread ended with ${code}`);
    });
  }

  /** What the module says of itself, once: the parent ends a host whose module does not load. */
  private described(reply: LoadReply): void {
    if (this.state !== "loading") {
      return;
    }
    this.state = reply.ok ? "loaded" : "failed";
    if (!sendWithin({ t: "loaded", reply })) {
      send({
        t: "loaded",
        reply: {
          ok: false,
          error: `what the server module says of itself is over the ${FRAME_BYTES_AT_MOST} bytes a frame holds`,
          problems: [],
        },
      });
    }
    if (!reply.ok) {
      void this.worker.terminate();
    }
  }

  private receive(message: Exclude<FromWorker, { t: "loaded" }>): void {
    switch (message.t) {
      case "result":
        finish(message.id, message.result);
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
      case "log": {
        const minute = Math.floor(Date.now() / 60_000);
        if (minute !== this.minute) {
          this.minute = minute;
          this.lines = 0;
        }
        this.lines += 1;
        // One more than are kept, by which the parent says that the rest of them is not.
        if (this.lines <= LOG_LINES_A_MINUTE + 1) {
          send({
            t: "log",
            level: message.level,
            ...lineKept(String(message.message), message.fields),
          });
        }
        return;
      }
      default:
        return;
    }
  }

  /** The thread is over, or is to be: before its module was described that is a load that failed. */
  private over(why: ThreadEnd, reason: string): void {
    if (this.state === "loaded") {
      leave(why, reason);
    } else {
      this.described({ ok: false, error: reason, problems: [] });
    }
  }

  /**
   * Ends the thread where it works on with no call running, and where it holds more than its
   * plugin may: bytes are outside the heap that has its bound of V8's, and as much the machine's.
   */
  private watch(): void {
    const { performance } = this.worker;
    let last = performance.eventLoopUtilization();
    let strays = 0;
    const work = setInterval(() => {
      const now = performance.eventLoopUtilization();
      const { utilization } = performance.eventLoopUtilization(now, last);
      last = now;
      // The load of its module is work too, and has a time of its own.
      const idle = this.state === "loaded" && running.size === 0 && !this.called;
      const stray = idle && utilization > STRAY_SHARE;
      this.called = false;
      strays = stray ? strays + 1 : 0;
      if (strays >= STRAY_LOOKS) {
        this.over("stray", "the thread worked on with no call running");
      }
    }, this.strayMs / STRAY_LOOKS);
    let asked = false;
    const memory = setInterval(() => {
      const past = this.look(asked ? 0 : MEMORY_BESIDE_BYTES);
      // Much of it may be what nobody holds any more and the engine has not looked for: it is
      // told to, and what is there at the next look is the thread's.
      asked = past > 0;
      if (asked) {
        this.post({ t: "collect" });
      }
    }, MEMORY_LOOK_MS);
    this.worker.once("exit", () => {
      clearInterval(work);
      clearInterval(memory);
    });
  }

  /** Ends the thread where it is over what it may hold by more than `by` bytes, and answers by how many it is. */
  look(by = MEMORY_BESIDE_BYTES): number {
    const past = heldBeside() - this.heldAtMost;
    if (past > by) {
      this.over("memory", "the thread grew past its memory");
    }
    return past;
  }

  post(message: ToWorker): void {
    this.worker.postMessage(message);
  }

  /** Hands the thread a call. */
  call(id: string, call: PluginCall): void {
    this.called = true;
    this.post({ t: "call", id, call });
  }
}

/** Ends a call with its result; the answer to one that is over is dropped. */
function finish(id: string, result: CallResult): void {
  const found = running.get(id);
  if (found === undefined) {
    return;
  }
  running.delete(id);
  clearTimeout(found.timer);
  if (found.grace !== undefined) {
    clearTimeout(found.grace);
  }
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

function call(id: string, call: PluginCall): void {
  const into = thread;
  if (into === undefined) {
    send({ t: "result", id, result: { ok: false, error: UNAVAILABLE } });
    return;
  }
  const entry: Running = {
    timer: setTimeout(() => {
      // The signal fires first; a plugin that does not stop is ended with its thread.
      into.post({ t: "abort", id });
      entry.grace = setTimeout(() => {
        leave("time", "a call ran past its time", id);
      }, ABORT_GRACE_MS);
    }, call.timeoutMs),
  };
  running.set(id, entry);
  into.call(id, call);
}

function receive(message: ToHost): void {
  switch (message.t) {
    case "load":
      thread ??= new PluginThread(message.plugin, message.withinMs, message.strayMs);
      return;
    case "call":
      call(message.id, message.call);
      return;
    case "ctx-result":
      // The id of a call on ctx begins with the id of the call it was made in.
      if (running.has(message.id.slice(0, message.id.lastIndexOf(":")))) {
        thread?.post({
          t: "ctx-result",
          id: message.id,
          ok: message.ok,
          value: message.value,
          error: message.error,
        });
      }
      return;
    default:
      return;
  }
}

/**
 * The thread is over, whatever ended it, and the host goes with it: what the thread held is given
 * back to the machine by the end of the process and by nothing less, since the C library keeps
 * much of what it was handed back, and the next thread would be held to account for that. The
 * parent fails what ran, and starts the host anew.
 */
function leave(why: ThreadEnd, reason: string, late?: string): void {
  if (leaving) {
    return;
  }
  leaving = true;
  const gone = () => process.exit(THREAD_ENDED_EXIT + THREAD_ENDS.indexOf(why));
  const last: FromHost = { t: "ended", why, reason, late };
  out.end(encodeFrame(last), gone);
  setTimeout(gone, LEAVE_MS);
}

const reader = new FrameReader();
process.stdin.on("data", (chunk: Buffer) => {
  let messages: unknown[];
  try {
    messages = reader.push(chunk);
  } catch {
    // What the parent writes is frames; anything else means the stream is not to be read on.
    process.exit(1);
  }
  for (const message of messages) {
    receive(message as ToHost);
  }
});
// The parent closes the pipe to end the host, and the pipe closes when the parent is gone.
process.stdin.on("end", () => process.exit(0));
process.stdin.on("error", () => process.exit(0));
out.on("error", () => process.exit(0));

send({ t: "ready" });
