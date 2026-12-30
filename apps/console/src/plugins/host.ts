// The parent's side of the plugin hosts (docs/specs/plugins/host-and-lifecycle.md, "The host"):
// spawns a child process for each plugin under Node's permission model with the environment the
// configuration allows it, loads the plugin into it, carries calls to it and their answers back,
// decides every call on `ctx` through the handler it is given, and starts a plugin's host again
// when it dies, failing what was in flight as unavailable. A message is the plugin's whose host it
// came from, whatever it says (ADR-0238): a plugin's thread can write into its host's descriptors.
// One set per api or worker role; where a deployment holds several workspaces, one a workspace,
// each host started by the first call into it and ended for another's under a bound the process
// has for all of them (ADR-0372, host-room.ts).
import { type ChildProcess, spawn } from "node:child_process";
import process from "node:process";
import type { Readable } from "node:stream";
import { isPluginRefusal, PLUGIN_LOG_LINES_PER_MINUTE } from "@skillcdn/console/plugin";
import type { Logger } from "../logger.js";
import { ContextGate, contextCallsAtOnceFor, GateRefusal } from "./context-gate.js";
import {
  encodeFrame,
  FRAME_BYTES_AT_MOST,
  FrameReader,
  frameWithin,
  fromHostOf,
  sizeOfValue,
} from "./frames.js";
import { type HostRoom, type Lodger, NO_PLACE, WORK_ENDED } from "./host-room.js";
import { HostShare } from "./host-share.js";
import type {
  CallResult,
  FromHost,
  HostPlugin,
  LoadReply,
  PluginCall,
  ToHost,
  WireError,
} from "./protocol.js";
import { MESSAGE_BYTES_AT_MOST, UNAVAILABLE } from "./protocol.js";

/** A call on `ctx`, as the handler decides it: which plugin, in which call, asks what. */
export interface ContextCall {
  readonly plugin: string;
  /** The call the plugin was running: its caller, its info, its language. */
  readonly call: PluginCall;
  readonly member: string;
  readonly method: string;
  readonly args: readonly unknown[];
}

/** Decides and performs a call on `ctx`; throws a `PluginRefusal` to refuse. */
export type ContextHandler = (call: ContextCall) => Promise<unknown>;

/** Hosts that are started as they are called and not as they are loaded (ADR-0372). */
export interface HostsOnDemand {
  /** The places the process has for hosts, which every workspace's share. */
  readonly room: HostRoom;
  /** Whose these hosts are, by which the places are shared out. */
  readonly holder: string;
  /** What a plugin's module says of itself, which is the same for every workspace: read once for the process. */
  readonly described: (plugin: HostPlugin) => Promise<LoadReply>;
  /** How long a call waits for a place; `HOST_PLACE_WAIT_MS` unless a test says otherwise. */
  readonly waitMs?: number | undefined;
}

export interface PluginHostOptions {
  /** The compiled host, `dist/plugins/plugin-host.js`. */
  readonly entry: string;
  /** The directories a host may read: the plugins, and the console's own code. */
  readonly allowRead: readonly string[];
  /** The environment a host gets: nothing but what Node needs on this platform. */
  readonly env: Readonly<Record<string, string>>;
  readonly execPath?: string | undefined;
  readonly logger: Logger;
  readonly onContext: ContextHandler;
  /** A plugin's thread ended, or its module loaded again after its host came back. */
  readonly onThreadEnded?: ((plugin: string, reason: string) => void) | undefined;
  readonly onReloaded?: ((plugin: string, reply: LoadReply) => void) | undefined;
  /**
   * How many calls on `ctx` the plugins run at once together (ADR-0239): half the database's
   * pool, `contextCallsAtOnceFor(DATABASE_POOL_MAX)`; the default pool's half when left out.
   */
  readonly contextCallsAtOnce?: number | undefined;
  /** How long a host that ended waits to be started again, the first time; a second unless a test says otherwise. */
  readonly restartMs?: number | undefined;
  /**
   * How long a host gets to be ready, and then its module to load; `READY_MS` and the host's own
   * bound unless a test says otherwise, whose machine may have much else to do.
   */
  readonly startMs?: number | undefined;
  /** How long a plugin's thread may work on with no call running; the host's own bound unless a test says otherwise. */
  readonly strayMs?: number | undefined;
  /** Left out, a plugin's host is started as the plugin is loaded, and kept up. */
  readonly onDemand?: HostsOnDemand | undefined;
}

/** The pool a role has where nothing says otherwise (`DATABASE_POOL_MAX`). */
const DEFAULT_POOL_MAX = 10;

/** How long a host gets to say it is ready. */
const READY_MS = 15_000;
/** How long a load waits for the host's reply, over the host's own bound. */
const LOAD_REPLY_MS = 15_000;
const RESTART_MS_AT_LEAST = 1_000;
const RESTART_MS_AT_MOST = 30_000;

/** How long a host that ended waits to be started again: twice as long after each start that failed in a row. */
export function restartWait(failedStarts: number, atLeast = RESTART_MS_AT_LEAST): number {
  return Math.min(RESTART_MS_AT_MOST, atLeast * 2 ** failedStarts);
}

/**
 * The lines of a host's process, by its number at the machine: that it was started, and that it
 * is gone, whatever ended it. Whose it is the logger says, as in every line of a workspace's.
 */
export const HOST_STARTED = "the plugin's host is started";
export const HOST_GONE = "the plugin's host is gone";

/** How long a host that is asked to end gets before it is killed. */
const STOP_MS = 5_000;
/**
 * How often the time an answer to a call on `ctx` takes to be written is counted: it was read of
 * the database and measured before, which takes twice as long again.
 */
const ANSWER_TIMES = 3;
/** How much of what a host writes to its own output is logged, in characters, per chunk. */
const OUTPUT_CHARS_AT_MOST = 2_000;
/** How much of a line a plugin logs is kept, in characters: its message alike. */
const LOG_MESSAGE_CHARS_AT_MOST = 2_000;
/** What the fields of a line a plugin logs may come to; past it the line is logged without them. */
const LOG_FIELDS_SIZE_AT_MOST = 16 * 1024;

interface Pending<T> {
  readonly resolve: (value: T) => void;
  readonly timer: NodeJS.Timeout | undefined;
}

/** Lines a plugin may log a minute; what is over is dropped, said once a minute. */
class LogGate {
  private readonly minutes = new Map<string, { minute: number; lines: number; warned: boolean }>();

  /** Whether the line may be written; false when the plugin is over its bound this minute. */
  admit(plugin: string, now: number): "write" | "drop" | "warn" {
    const minute = Math.floor(now / 60_000);
    let state = this.minutes.get(plugin);
    if (state === undefined || state.minute !== minute) {
      state = { minute, lines: 0, warned: false };
      this.minutes.set(plugin, state);
    }
    state.lines += 1;
    if (state.lines <= PLUGIN_LOG_LINES_PER_MINUTE) {
      return "write";
    }
    if (!state.warned) {
      state.warned = true;
      return "warn";
    }
    return "drop";
  }
}

/** What a plugin's host needs of the parent: the options, the log, and the handler of `ctx`. */
interface HostSide {
  readonly options: PluginHostOptions;
  /** A line of the plugin's, through the bound of lines a minute. */
  log(plugin: string, write: (logger: Logger) => void): void;
  /**
   * Decides a call on `ctx` the plugin made in `running`, in its turn, and answers through
   * `reply`; `stillRunning` says whether that call is still under way when its turn comes, and
   * `within` when the plugin's host may take more of this process's time, where it took too much.
   */
  context(
    plugin: string,
    running: RunningCall,
    message: Extract<FromHost, { t: "ctx" }>,
    reply: (message: ToHost) => void,
    stillRunning: () => boolean,
    within: () => Promise<void> | undefined,
  ): void;
  /** The plugin's host ended: what of its calls on `ctx` waits for a turn is refused. */
  ended(plugin: string): void;
}

/** A call running in a host: what it is, and when it began, by which its time ends. */
interface RunningCall {
  readonly call: PluginCall;
  readonly startedAt: number;
}

/** One plugin's host: its child process, the calls running in it, and its restarts. */
class HostProcess {
  private child: ChildProcess | undefined;
  private ready: Promise<void> | undefined;
  /** What the child may take of this process's time, and took. */
  private share = new HostShare();
  /** Whether the child said it is ready, and has not ended since. */
  private up = false;
  private stopping = false;
  private restarts = 0;
  private restartTimer: NodeJS.Timeout | undefined;
  private readonly calls = new Map<string, RunningCall & { pending: Pending<CallResult> }>();
  private loading: Pending<LoadReply> | undefined;
  private plugin: HostPlugin;
  private readonly side: HostSide;
  /** The place the host has, where hosts are started on demand; none while it is not up. */
  private lodger: Lodger | undefined;
  /** The start under way for a call, which the calls that come meanwhile wait for as well. */
  private bringing: Promise<WireError | undefined> | undefined;
  /** How many calls run in the host or wait for it to be up. */
  private wanted = 0;
  /** The end of every process of the host's that was told to end: whoever stops it waits for these too. */
  private ended: Promise<unknown> = Promise.resolve();
  /** When the host was last started, and before when it is not started again: its wait after a crash. */
  private broughtAt = 0;
  private notBefore = 0;

  constructor(plugin: HostPlugin, side: HostSide) {
    this.plugin = plugin;
    this.side = side;
  }

  private get key(): string {
    return this.plugin.key;
  }

  private start(): Promise<void> {
    if (this.ready === undefined) {
      this.ready = this.spawn();
    }
    return this.ready;
  }

  private spawn(): Promise<void> {
    const { entry, allowRead, env, logger, execPath, onDemand } = this.side.options;
    const key = this.key;
    const args = [
      "--permission",
      ...allowRead.map((dir) => `--allow-fs-read=${dir}`),
      "--allow-worker",
      "--disable-warning=PERM0006",
      entry,
      // Read by nobody but whoever looks at the machine's processes: whose host this is.
      `--plugin=${key}`,
      ...(onDemand === undefined ? [] : [`--workspace=${onDemand.holder}`]),
    ];
    // No channel of Node's: frames to the host's standard input, frames back on its fourth
    // descriptor, read in frames.ts under a bound.
    const child = spawn(execPath ?? process.execPath, args, {
      env: { ...env },
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    const { pid } = child;
    if (pid !== undefined) {
      logger.debug({ plugin: key, hostPid: pid }, HOST_STARTED);
      child.once("exit", () => logger.debug({ plugin: key, hostPid: pid }, HOST_GONE));
    }
    const output = (stream: "stdout" | "stderr") => (chunk: Buffer) => {
      // Cut before it is read as text: a character is four bytes at most.
      const text = chunk
        .subarray(0, 4 * OUTPUT_CHARS_AT_MOST)
        .toString("utf8")
        .trimEnd()
        .slice(0, OUTPUT_CHARS_AT_MOST);
      this.side.log(key, (log) =>
        stream === "stdout"
          ? log.debug({ plugin: key, host: stream }, text)
          : log.warn({ plugin: key, host: stream }, text),
      );
    };
    const share = new HostShare();
    this.share = share;
    child.once("exit", () => share.end());
    share.read(child.stdout, output("stdout"));
    share.read(child.stderr, output("stderr"));
    // A pipe that breaks is the host's end, which its exit says.
    child.stdin?.on("error", () => undefined);
    const frames = child.stdio[3] as Readable | null | undefined;
    frames?.on("error", () => undefined);
    child.on("error", (error) => {
      logger.error({ err: error, plugin: key }, "the plugin's host could not be started");
    });
    const readyMs = this.side.options.startMs ?? READY_MS;
    const ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`the plugin's host did not become ready within ${readyMs} ms`));
        child.kill("SIGKILL");
      }, readyMs);
      const reader = new FrameReader();
      // Once a host wrote what is no frame, nothing more of it is read: it is being ended.
      let broken = false;
      share.read(frames, (chunk) => {
        if (this.child !== child || broken) {
          return;
        }
        let values: unknown[];
        try {
          values = reader.push(chunk);
        } catch (error) {
          broken = true;
          this.violation(child, error instanceof Error ? error.message : String(error));
          return;
        }
        for (const value of values) {
          const message = fromHostOf(value);
          if (message === undefined) {
            broken = true;
            this.violation(child, "a message that is none of a host's");
            return;
          }
          if (message.t === "ready") {
            clearTimeout(timer);
            this.up = true;
            resolve();
          } else {
            this.receive(message);
          }
        }
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("the plugin's host ended before it was ready"));
      });
    });
    // A rejection nobody awaits yet is the exit's to report.
    ready.catch(() => undefined);
    child.on("exit", (code, signal) => {
      if (this.child !== child) {
        return;
      }
      this.child = undefined;
      this.ready = undefined;
      this.up = false;
      this.failEverything();
      if (this.stopping) {
        return;
      }
      logger.error(
        { plugin: key, code, signal },
        "the plugin's host ended; the plugin is unavailable until it is back",
      );
      if (this.side.options.onDemand !== undefined) {
        // The next call starts it again, once its wait has passed, and nothing before that does.
        this.gone();
        return;
      }
      const wait = restartWait(this.restarts, this.side.options.restartMs);
      this.restarts += 1;
      this.restartTimer = setTimeout(() => {
        this.restartTimer = undefined;
        if (this.stopping) {
          return;
        }
        this.start()
          .then(() => {
            this.restarts = 0;
            this.send({ t: "load", plugin: this.plugin, strayMs: this.side.options.strayMs });
          })
          .catch((error: unknown) => {
            logger.error(
              { err: error, plugin: key },
              "the plugin's host could not be started again",
            );
          });
      }, wait);
    });
    return ready;
  }

  /** The host wrote what is no message: it is ended, and started again as one that died. */
  private violation(child: ChildProcess, reason: string): void {
    this.side.options.logger.error(
      { plugin: this.key, reason },
      "the plugin's host wrote what is no message; it is ended",
    );
    child.kill("SIGKILL");
  }

  /**
   * Writes a message to the host, and none a frame cannot hold (ADR-0266): the host ends on a
   * frame over the bound, and whatever called it would find it dead, again at every retry. An
   * answer to a call on `ctx` is refused in its place, with a code the plugin reads; a call into
   * the plugin is not made. The line says the kind and the size, and nothing of the value.
   */
  private send(message: ToHost): boolean {
    const stdin = this.child?.stdin;
    if (stdin === null || stdin === undefined || !stdin.writable) {
      return false;
    }
    const frame = frameWithin(message);
    if (frame !== undefined) {
      stdin.write(frame);
      return true;
    }
    this.side.options.logger.warn(
      { plugin: this.key, kind: message.t, atMost: FRAME_BYTES_AT_MOST },
      "a message to the plugin's host is over what a frame holds; it is not sent",
    );
    if (message.t !== "ctx-result") {
      return false;
    }
    stdin.write(
      encodeFrame({
        t: "ctx-result",
        id: message.id,
        ok: false,
        error: {
          code: "plugin.too_many",
          message: `the answer is over the ${FRAME_BYTES_AT_MOST} bytes a call on ctx returns`,
        },
      }),
    );
    return true;
  }

  private failEverything(error: WireError = UNAVAILABLE): void {
    this.side.ended(this.key);
    for (const [id, entry] of this.calls) {
      this.calls.delete(id);
      if (entry.pending.timer !== undefined) {
        clearTimeout(entry.pending.timer);
      }
      entry.pending.resolve({ ok: false, error });
    }
    const loading = this.loading;
    this.loading = undefined;
    if (loading !== undefined) {
      if (loading.timer !== undefined) {
        clearTimeout(loading.timer);
      }
      loading.resolve({
        ok: false,
        error: "the plugin's host ended while the module loaded",
        problems: [],
      });
    }
  }

  /** A message from this plugin's host: the plugin's, whatever it says. */
  private receive(message: Exclude<FromHost, { t: "ready" }>): void {
    const key = this.key;
    switch (message.t) {
      case "loaded": {
        const pending = this.loading;
        if (pending !== undefined) {
          this.loading = undefined;
          if (pending.timer !== undefined) {
            clearTimeout(pending.timer);
          }
          pending.resolve(message.reply);
        } else {
          this.side.options.onReloaded?.(key, message.reply);
        }
        return;
      }
      case "result": {
        const entry = this.calls.get(message.id);
        if (entry === undefined) {
          return;
        }
        this.calls.delete(message.id);
        if (entry.pending.timer !== undefined) {
          clearTimeout(entry.pending.timer);
        }
        // Measured here again: the host measures its answers, and a plugin's thread can write a
        // frame past its host.
        const size = message.result.ok ? (sizeOfValue(message.result.value) ?? 0) : 0;
        entry.pending.resolve(
          size > MESSAGE_BYTES_AT_MOST
            ? {
                ok: false,
                error: {
                  code: "plugin.too_many",
                  message: `the answer is over ${MESSAGE_BYTES_AT_MOST} bytes`,
                },
              }
            : message.result,
        );
        return;
      }
      case "ctx": {
        const entry = this.calls.get(message.callId);
        if (entry === undefined) {
          this.send({ t: "ctx-result", id: message.id, ok: false, error: UNAVAILABLE });
          return;
        }
        const { share } = this;
        this.side.context(
          key,
          entry,
          message,
          (reply) => share.spend(() => this.send(reply), ANSWER_TIMES),
          () => this.calls.get(message.callId) === entry,
          () => share.within(),
        );
        return;
      }
      case "log": {
        // A line within bounds whatever the thread wrote past its host: the message cut, and
        // fields that come to more than a line holds left out.
        const own = message.fields ?? {};
        const fields =
          (sizeOfValue(own) ?? Number.POSITIVE_INFINITY) > LOG_FIELDS_SIZE_AT_MOST
            ? { fieldsLeftOut: true, plugin: key }
            : { ...own, plugin: key };
        const text =
          message.message.length > LOG_MESSAGE_CHARS_AT_MOST
            ? `${message.message.slice(0, LOG_MESSAGE_CHARS_AT_MOST)}…`
            : message.message;
        this.side.log(key, (log) => {
          if (message.level === "error") {
            log.error(fields, text);
          } else if (message.level === "warn") {
            log.warn(fields, text);
          } else {
            log.info(fields, text);
          }
        });
        return;
      }
      case "thread":
        // Within the plugin's lines a minute: its thread may write this one too, as often as it likes.
        this.side.log(key, (log) =>
          log.warn(
            { plugin: key, reason: message.reason.slice(0, LOG_MESSAGE_CHARS_AT_MOST) },
            "a plugin's thread ended",
          ),
        );
        this.side.options.onThreadEnded?.(key, message.reason);
        return;
      default:
        return;
    }
  }

  /** Loads the plugin's server module into its host, starting the host where it is not up. */
  async load(plugin: HostPlugin): Promise<LoadReply> {
    this.plugin = plugin;
    // A load while the host waits to be started again starts it now, and loads once.
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer);
      this.restartTimer = undefined;
    }
    try {
      await this.start();
    } catch (error) {
      return {
        ok: false,
        error: `the plugin's host could not be started: ${error instanceof Error ? error.message : String(error)}`,
        problems: [],
      };
    }
    const { startMs, strayMs } = this.side.options;
    return new Promise<LoadReply>((resolve) => {
      this.loading?.resolve({ ok: false, error: "the plugin is loaded again", problems: [] });
      if (this.loading?.timer !== undefined) {
        clearTimeout(this.loading.timer);
      }
      const timer = setTimeout(
        () => {
          if (this.loading?.timer === timer) {
            this.loading = undefined;
          }
          resolve({ ok: false, error: "the plugin's host did not answer the load", problems: [] });
        },
        (startMs ?? 0) + LOAD_REPLY_MS,
      );
      this.loading = { resolve, timer };
      if (!this.send({ t: "load", plugin, withinMs: startMs, strayMs })) {
        clearTimeout(timer);
        this.loading = undefined;
        resolve({ ok: false, error: "the plugin's host is not there", problems: [] });
      }
    });
  }

  /** The host is not up any more, by itself: its place is free, and it is let be for a while. */
  private gone(): void {
    const { lodger } = this;
    if (lodger === undefined) {
      return;
    }
    this.lodger = undefined;
    const now = Date.now();
    if (now - this.broughtAt >= RESTART_MS_AT_MOST) {
      // It was well for longer than the longest wait: what ended it is no failure of its start.
      this.restarts = 0;
    }
    this.notBefore = now + restartWait(this.restarts, this.side.options.restartMs);
    this.restarts += 1;
    this.side.options.onDemand?.room.leave(lodger);
  }

  /** Brings the host up for a call, with its plugin loaded, or says why it is not. */
  private async bringUp(onDemand: HostsOnDemand): Promise<WireError | undefined> {
    if (this.child !== undefined && this.up) {
      return undefined;
    }
    if (this.stopping) {
      return WORK_ENDED;
    }
    if (Date.now() < this.notBefore) {
      return UNAVAILABLE;
    }
    const lodger: Lodger = {
      holder: onDemand.holder,
      idle: () => this.wanted === 0,
      end: async () => {
        this.lodger = undefined;
        await this.endChild();
      },
    };
    if (!(await onDemand.room.enter(lodger, onDemand.waitMs))) {
      return NO_PLACE;
    }
    if (this.stopping) {
      onDemand.room.leave(lodger);
      return WORK_ENDED;
    }
    this.lodger = lodger;
    this.broughtAt = Date.now();
    const reply = await this.load(this.plugin);
    if (reply.ok) {
      return undefined;
    }
    if (this.stopping) {
      return WORK_ENDED;
    }
    this.side.options.logger.error(
      { plugin: this.key, error: reply.error, problems: reply.problems },
      "the plugin's host could not be started for a call",
    );
    await this.endChild();
    this.gone();
    return UNAVAILABLE;
  }

  /** Runs one call in the host as `call` does, the host started for it where it is not up. */
  async callOnDemand(id: string, call: PluginCall, onDemand: HostsOnDemand): Promise<CallResult> {
    this.wanted += 1;
    try {
      this.bringing ??= this.bringUp(onDemand).finally(() => {
        this.bringing = undefined;
      });
      const refused = await this.bringing;
      if (refused !== undefined) {
        return { ok: false, error: refused };
      }
      if (this.stopping) {
        // Its end came between the host being up and the call being made.
        return { ok: false, error: WORK_ENDED };
      }
      if (this.lodger !== undefined) {
        onDemand.room.used(this.lodger);
      }
      return await this.call(id, call);
    } finally {
      this.wanted -= 1;
      if (this.wanted === 0) {
        onDemand.room.rested();
      }
    }
  }

  /** Runs one call in the plugin's thread and answers its result, or the refusal. */
  call(id: string, call: PluginCall): Promise<CallResult> {
    if (this.child === undefined || !this.up) {
      return Promise.resolve({ ok: false, error: UNAVAILABLE });
    }
    return new Promise<CallResult>((resolve) => {
      // The host ends the call at its bound; this is the fence behind it.
      const timer = setTimeout(() => {
        this.calls.delete(id);
        resolve({
          ok: false,
          error: { code: "plugin.timeout", message: "the plugin's code ran past its time" },
        });
      }, call.timeoutMs + 5_000);
      this.calls.set(id, { call, startedAt: Date.now(), pending: { resolve, timer } });
      if (!this.send({ t: "call", id, plugin: this.key, call })) {
        clearTimeout(timer);
        this.calls.delete(id);
        resolve({ ok: false, error: UNAVAILABLE });
      }
    });
  }

  /** Whether a call is still running in this host. */
  running(id: string): boolean {
    return this.calls.has(id);
  }

  /** Ends the host and what runs in it, for good. */
  async stop(): Promise<void> {
    this.stopping = true;
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer);
      this.restartTimer = undefined;
    }
    // Where hosts are started on demand the process may go on without this workspace: what is cut
    // off here did not fail, and whoever made the call knows it by that.
    await this.endChild(this.side.options.onDemand === undefined ? UNAVAILABLE : WORK_ENDED);
    await this.ended;
    const { lodger } = this;
    if (lodger !== undefined) {
      this.lodger = undefined;
      this.side.options.onDemand?.room.leave(lodger);
    }
  }

  /** Ends the child process and what runs in it, and resolves once it is gone. */
  private async endChild(told: WireError = UNAVAILABLE): Promise<void> {
    const child = this.child;
    this.child = undefined;
    this.ready = undefined;
    this.up = false;
    this.failEverything(told);
    if (child === undefined || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    const gone = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
      }, STOP_MS);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      // The host ends when its standard input does.
      if (child.stdin?.writable === true) {
        child.stdin.end();
      } else {
        child.kill();
      }
    });
    this.ended = Promise.all([this.ended, gone]);
    await gone;
  }
}

export class PluginHost {
  private readonly options: PluginHostOptions;
  /** Each plugin's host, by the plugin's key: one process a plugin (ADR-0238). */
  private readonly hosts = new Map<string, HostProcess>();
  /** The ends of those that were taken out and are not gone yet. */
  private readonly leaving = new Set<Promise<void>>();
  private readonly logGate = new LogGate();
  private readonly gate: ContextGate;
  private counter = 0;
  private stopped = false;
  private readonly side: HostSide;

  constructor(options: PluginHostOptions) {
    this.options = options;
    this.gate = new ContextGate({
      atOnce: options.contextCallsAtOnce ?? contextCallsAtOnceFor(DEFAULT_POOL_MAX),
    });
    this.side = {
      options,
      log: (plugin, write) => this.log(plugin, write),
      context: (...asked) => this.context(...asked),
      ended: (plugin) => this.gate.drop(plugin),
    };
  }

  /**
   * Nothing to wait for: a plugin's host is spawned when the plugin is loaded. Kept for whoever
   * starts the hosts before loading into them.
   */
  start(): Promise<void> {
    return Promise.resolve();
  }

  private log(plugin: string, write: (logger: Logger) => void): void {
    const { logger } = this.options;
    const verdict = this.logGate.admit(plugin, Date.now());
    if (verdict === "drop") {
      return;
    }
    if (verdict === "warn") {
      logger.warn(
        { plugin },
        `the plugin logs more than ${PLUGIN_LOG_LINES_PER_MINUTE} lines a minute; the rest of the minute is dropped`,
      );
      return;
    }
    write(logger);
  }

  private context(
    plugin: string,
    running: RunningCall,
    message: Extract<FromHost, { t: "ctx" }>,
    reply: (message: ToHost) => void,
    stillRunning: () => boolean,
    within: () => Promise<void> | undefined,
  ): void {
    const { logger } = this.options;
    const { member, method } = message;
    // The call waits its turn within its own call's time (ADR-0239).
    const deadline = running.startedAt + running.call.timeoutMs;
    // What the call carries counts against what its plugin may keep waiting (ADR-0239).
    const bytes = sizeOfValue(message.args) ?? 0;
    this.gate.enter(plugin, member, deadline, bytes).then(
      (release) => {
        if (!stillRunning()) {
          // The call it was made in ended while it waited: nobody is there for the answer.
          release();
          return;
        }
        this.options
          .onContext({ plugin, call: running.call, member, method, args: message.args })
          .then((value) => {
            reply({ t: "ctx-result", id: message.id, ok: true, value });
          })
          .catch((error: unknown) => {
            const wire: WireError = isPluginRefusal(error)
              ? { code: error.code, message: error.message, data: error.data }
              : { code: "plugin.failed", message: "the console could not perform the call" };
            if (!isPluginRefusal(error)) {
              logger.error({ err: error, plugin, member, method }, "a call on ctx failed");
            }
            reply({ t: "ctx-result", id: message.id, ok: false, error: wire });
          })
          .finally(() => release(within()));
      },
      (error: unknown) => {
        const wire = error instanceof GateRefusal ? error.wire : UNAVAILABLE;
        if (wire.code === "plugin.too_many") {
          this.log(plugin, (log) =>
            log.warn(
              { plugin, member, method },
              "a call on ctx was refused: too many wait for a turn",
            ),
          );
        }
        reply({ t: "ctx-result", id: message.id, ok: false, error: wire });
      },
    );
  }

  /**
   * Loads a plugin's server module into a host of its own and answers its description, or why
   * not. Where hosts are started on demand none is started here: the description is the one the
   * process has read.
   */
  load(plugin: HostPlugin): Promise<LoadReply> {
    let host = this.hosts.get(plugin.key);
    if (host === undefined) {
      host = new HostProcess(plugin, this.side);
      this.hosts.set(plugin.key, host);
    }
    return this.options.onDemand === undefined
      ? host.load(plugin)
      : this.options.onDemand.described(plugin);
  }

  /** Takes a plugin out: its host ends. */
  unload(key: string): void {
    const host = this.hosts.get(key);
    if (host === undefined) {
      return;
    }
    this.hosts.delete(key);
    const gone = host.stop().finally(() => this.leaving.delete(gone));
    this.leaving.add(gone);
  }

  /** Runs one call in the plugin's thread and answers its result, or the refusal. */
  call(plugin: string, call: PluginCall): Promise<CallResult> {
    const host = this.hosts.get(plugin);
    if (host === undefined) {
      return Promise.resolve({
        ok: false,
        error: this.stopped && this.options.onDemand !== undefined ? WORK_ENDED : UNAVAILABLE,
      });
    }
    // One count across the hosts, so that no two calls anywhere have one id.
    this.counter += 1;
    const id = `c${this.counter}`;
    return this.options.onDemand === undefined
      ? host.call(id, call)
      : host.callOnDemand(id, call, this.options.onDemand);
  }

  /** Ends every host and everything in them, and resolves once no process of theirs is left. */
  async stop(): Promise<void> {
    this.stopped = true;
    const hosts = [...this.hosts.values()];
    this.hosts.clear();
    await Promise.all([...hosts.map((host) => host.stop()), ...this.leaving]);
  }
}
