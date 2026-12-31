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
import { EndedWithThread, type PluginEnd, pluginEnd, type Running } from "./ended.js";
import {
  encodeFrame,
  FRAME_BYTES_AT_MOST,
  FrameReader,
  frameWithin,
  fromHostOf,
  LOG_MESSAGE_CHARS_AT_MOST,
  lineKept,
  sizeOfValue,
} from "./frames.js";
import { type HostRoom, type Lodger, NO_PLACE, WORK_ENDED } from "./host-room.js";
import { type Came, HostShare } from "./host-share.js";
import type {
  CallResult,
  FromHost,
  HostPlugin,
  LoadReply,
  PluginCall,
  ThreadEnd,
  ToHost,
  WireError,
} from "./protocol.js";
import {
  MESSAGE_BYTES_AT_MOST,
  STRAY_MS,
  THREAD_ENDED_EXIT,
  THREAD_ENDS,
  TIMEOUT,
  UNAVAILABLE,
} from "./protocol.js";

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
  /** A plugin's thread ended and its host with it, or its module loaded in the next one. */
  readonly onThreadEnded?:
    | ((plugin: string, end: PluginEnd, during: readonly Running[]) => void)
    | undefined;
  readonly onReloaded?: ((plugin: string, reply: LoadReply) => void) | undefined;
  /**
   * How many calls on `ctx` the plugins run at once together (ADR-0239): half the database's
   * pool, `contextCallsAtOnceFor(DATABASE_POOL_MAX)`; the default pool's half when left out.
   */
  readonly contextCallsAtOnce?: number | undefined;
  /** How long a host that ended waits to be started again, the first time; a second unless a test says otherwise. */
  readonly restartMs?: number | undefined;
  /** How long a host is up before its end is taken for the end of one that was well; `WELL_MS` unless a test says otherwise. */
  readonly wellMs?: number | undefined;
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

/**
 * How long a host was up when its end is taken for the end of one that was well, after which the
 * next is started at once. A call that runs past its time takes ten seconds and more, so whoever
 * makes one keeps the plugin from nobody for longer than a start.
 */
const WELL_MS = 10_000;
/** How long a host that said it leaves gets before it is killed. */
const LEAVE_MS = 2_000;

/** How long a host that was over soon waits to be started again: twice as long after each in a row. */
export function restartWait(failedStarts: number, atLeast = RESTART_MS_AT_LEAST): number {
  return Math.min(RESTART_MS_AT_MOST, atLeast * 2 ** failedStarts);
}

/**
 * What a host's C library is told where it is glibc: a piece of 32 KiB or more is mapped by
 * itself, and so given back to the machine as soon as nobody holds it, and what is shorter comes
 * from two arenas. Left to itself it takes pieces of up to 32 MiB from arenas once one as long
 * was let go, and gives back the end of an arena alone: a host then has hundreds of megabytes
 * nobody holds, and they count against its plugin.
 */
const GIVES_BACK: Readonly<Record<string, string>> = {
  MALLOC_MMAP_THRESHOLD_: String(32 * 1024),
  MALLOC_TRIM_THRESHOLD_: String(128 * 1024),
  MALLOC_ARENA_MAX: "2",
};

/**
 * The lines of a host's process, by its number at the machine: that it was started, and that it
 * is gone, whatever ended it. Whose it is the logger says, as in every line of a workspace's.
 */
export const HOST_STARTED = "the plugin's host is started";
export const HOST_GONE = "the plugin's host is gone";

/** How long a host that is asked to end gets before it is killed. */
const STOP_MS = 5_000;
/**
 * The members of `ctx` whose answers are counted by what came as it was read, cut off and refused
 * ones with them (`PluginHost.came`). What any other answers is read whole, and counted by its length.
 */
const COUNTED_AS_READ: ReadonlySet<string> = new Set(["sql", "fetch"]);
/** How much of what a host writes to its own output is logged, in characters, per chunk. */
const OUTPUT_CHARS_AT_MOST = 2_000;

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

/**
 * One plugin's host: its child process, the calls running in it, and the one after it. A process
 * has one thread in its life and ends with it, so there is one way back from whatever ended
 * either: a new process.
 */
class HostProcess {
  private child: ChildProcess | undefined;
  /** What the child may take of this process's time, and took, where the process serves other workspaces too. */
  private share: HostShare | undefined;
  /** Whether the child has its module loaded, and neither ended nor said that it is leaving. */
  private up = false;
  private stopping = false;
  /** Whether the host was ended until it is called again, and by nothing it did. */
  private resting = false;
  /** When its plugin was turned on, as the last call that said a later time had it; none where it was not called yet. */
  since: number | undefined;
  private readonly calls = new Map<string, RunningCall & { pending: Pending<CallResult> }>();
  private loading: Pending<LoadReply> | undefined;
  private plugin: HostPlugin;
  private readonly side: HostSide;
  /** The start under way, the module's load with it, which what is asked meanwhile waits for. */
  private starting: Promise<LoadReply> | undefined;
  /** Whether the child said that it leaves, and the end of its process, which is waited for before the next is started. */
  private told = false;
  private leaving: Promise<void> = Promise.resolve();
  /** Since when the child is up, and how many in a row were over soon after that or never came to it. */
  private upAt: number | undefined;
  private failures = 0;
  /** Before when no host is started after one that was over soon, and the timer that starts one kept up. */
  private notBefore = 0;
  private restartTimer: NodeJS.Timeout | undefined;
  /** The place the host has, where hosts are started on demand; none while it is not up. */
  private lodger: Lodger | undefined;
  /** The start under way for a call, its wait for a place with it. */
  private bringing: Promise<WireError | undefined> | undefined;
  /** How many calls run in the host or wait for it to be up. */
  private wanted = 0;
  /** The end of every process of the host's that was told to end: whoever stops it waits for these too. */
  private ended: Promise<unknown> = Promise.resolve();

  constructor(plugin: HostPlugin, side: HostSide) {
    this.plugin = plugin;
    this.side = side;
  }

  private get key(): string {
    return this.plugin.key;
  }

  private spawn(): Promise<void> {
    const { entry, allowRead, env, logger, execPath, onDemand } = this.side.options;
    const key = this.key;
    const args = [
      "--permission",
      ...allowRead.map((dir) => `--allow-fs-read=${dir}`),
      "--allow-worker",
      "--disable-warning=PERM0006",
      "--expose-gc",
      entry,
      // Read by nobody but whoever looks at the machine's processes: whose host this is.
      `--plugin=${key}`,
      ...(onDemand === undefined ? [] : [`--workspace=${onDemand.holder}`]),
    ];
    // No channel of Node's: frames to the host's standard input, frames back on its fourth
    // descriptor, read in frames.ts under a bound.
    const child = spawn(execPath ?? process.execPath, args, {
      env: { ...GIVES_BACK, ...env },
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    this.told = false;
    this.upAt = undefined;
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
    const share = onDemand === undefined ? undefined : new HostShare();
    this.share = share;
    child.once("exit", () => share?.end());
    const read = (pipe: Readable | null | undefined, take: (chunk: Buffer) => void) => {
      if (share === undefined) {
        pipe?.on("data", take);
      } else {
        share.read(pipe, take);
      }
    };
    read(child.stdout, output("stdout"));
    read(child.stderr, output("stderr"));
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
      read(frames, (chunk) => {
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
            resolve();
          } else if (message.t === "ended") {
            this.over(child, message);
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
    // Once what it wrote last is read, which its exit does not wait for.
    child.on("close", (code, signal) => {
      if (this.child === child) {
        this.died(code, signal);
      }
    });
    return ready;
  }

  /**
   * The host says that its thread is over and that it leaves: what ran in it has failed, and what
   * is asked from now on is asked of the next one. It is ended where it does not leave.
   */
  private over(
    child: ChildProcess,
    { why, reason, late }: Extract<FromHost, { t: "ended" }>,
  ): void {
    if (this.told) {
      return;
    }
    this.told = true;
    this.up = false;
    const end = this.tell(why, reason.slice(0, LOG_MESSAGE_CHARS_AT_MOST), late);
    this.leaving = new Promise((resolve) => {
      const timer = setTimeout(() => child.kill("SIGKILL"), LEAVE_MS);
      child.once("close", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    if (late !== undefined) {
      this.settle(late, { ok: false, error: new EndedWithThread(TIMEOUT.code, end) });
    }
    this.failEverything(new EndedWithThread(UNAVAILABLE.code, end));
  }

  /**
   * Says why the thread is over, before what ran in it is told: the console's own line, once a
   * host, and none of those the plugin may log a minute. The setting is the operator's to know of.
   */
  private tell(why: ThreadEnd, reason: string, late?: string): PluginEnd {
    const { logger, onThreadEnded, strayMs } = this.side.options;
    const end = pluginEnd(why, {
      memoryMb: this.plugin.memoryMb,
      strayMs: strayMs ?? STRAY_MS,
      calledForMs: late === undefined ? undefined : this.calls.get(late)?.call.timeoutMs,
    });
    logger.warn(
      {
        plugin: this.key,
        ...end,
        reason,
        ...(end.why === "memory" ? { setting: "PLUGIN_MEMORY_MB_AT_MOST" } : {}),
      },
      "a plugin's thread ended, and its host with it",
    );
    onThreadEnded?.(
      this.key,
      end,
      [...this.calls.values()].map(({ call: { kind, name } }) => ({ kind, name })),
    );
    return end;
  }

  /** The host's process is gone, and nobody here ended it. */
  private died(code: number | null, signal: NodeJS.Signals | null): void {
    const { logger, onDemand } = this.side.options;
    this.child = undefined;
    this.up = false;
    // What it said last is lost where much was left to read before it; its exit says why too.
    const why = THREAD_ENDS[(code ?? 0) - THREAD_ENDED_EXIT];
    const end = this.told || this.stopping || why === undefined ? undefined : this.tell(why, "");
    this.failEverything(
      end === undefined ? UNAVAILABLE : new EndedWithThread(UNAVAILABLE.code, end),
    );
    if (this.stopping) {
      return;
    }
    if (!this.told && end === undefined) {
      logger.error(
        { plugin: this.key, code, signal },
        "the plugin's host ended; the plugin is unavailable until it is back",
      );
    }
    if (this.starting !== undefined) {
      // It did not come up, which whoever starts it is told, and goes on from.
      return;
    }
    const wait = this.letBe();
    if (onDemand === undefined) {
      this.startAgain(wait);
    } else {
      // The next call starts it again once its wait has passed, and nothing before that does.
      this.giveUpPlace();
    }
  }

  /** Whether the host that is over was well: up for longer than one that fails over and over again. */
  private wasWell(): boolean {
    const { wellMs } = this.side.options;
    const well = this.upAt !== undefined && Date.now() - this.upAt >= (wellMs ?? WELL_MS);
    this.upAt = undefined;
    if (well) {
      this.failures = 0;
    }
    return well;
  }

  /** How long the next host waits to be started after one that ended by itself, or did not start. */
  private letBe(): number {
    let wait = 0;
    if (!this.wasWell()) {
      wait = restartWait(this.failures, this.side.options.restartMs);
      this.failures += 1;
    }
    this.notBefore = Date.now() + wait;
    return wait;
  }

  private giveUpPlace(): void {
    const { lodger } = this;
    if (lodger !== undefined) {
      this.lodger = undefined;
      this.side.options.onDemand?.room.leave(lodger);
    }
  }

  /** Starts a host that is kept up again, and once more, after a longer wait, where it does not start. */
  private startAgain(wait: number): void {
    const start = () => {
      this.restartTimer = undefined;
      if (this.stopping) {
        return;
      }
      void this.start().then((reply) => {
        if (this.stopping || this.resting) {
          return;
        }
        if (reply.ok) {
          this.side.options.onReloaded?.(this.key, reply);
          return;
        }
        this.side.options.logger.error(
          { plugin: this.key, error: reply.error, problems: reply.problems },
          "the plugin's host could not be started again",
        );
        this.startAgain(this.letBe());
      });
    };
    if (wait === 0) {
      start();
    } else {
      this.restartTimer = setTimeout(start, wait);
    }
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
   * Answers how long it was, or came to at the least, and nothing where it is not made.
   */
  private send(message: ToHost): number {
    const stdin = this.child?.stdin;
    if (stdin === null || stdin === undefined || !stdin.writable) {
      return 0;
    }
    const frame = frameWithin(message);
    if (frame !== undefined) {
      stdin.write(frame);
      return frame.length;
    }
    this.side.options.logger.warn(
      { plugin: this.key, kind: message.t, atMost: FRAME_BYTES_AT_MOST },
      "a message to the plugin's host is over what a frame holds; it is not sent",
    );
    if (message.t !== "ctx-result") {
      return 0;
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
    return FRAME_BYTES_AT_MOST;
  }

  /** Answers a call on `ctx`, and counts what that took and what was read for it. */
  private answer(member: string, message: ToHost): void {
    const { share } = this;
    if (share === undefined) {
      this.send(message);
      return;
    }
    const bytes = share.spend(() => this.send(message));
    if (!COUNTED_AS_READ.has(member)) {
      share.came({ bytes });
    }
  }

  /** Counts what was read for the plugin while its host is up. */
  came(what: Came): void {
    this.share?.came(what);
  }

  /** Ends a call with its result; the answer to one that is over is dropped. */
  private settle(id: string, result: CallResult): void {
    const entry = this.calls.get(id);
    if (entry === undefined) {
      return;
    }
    this.calls.delete(id);
    if (entry.pending.timer !== undefined) {
      clearTimeout(entry.pending.timer);
    }
    entry.pending.resolve(result);
  }

  private failEverything(error: WireError = UNAVAILABLE): void {
    this.side.ended(this.key);
    for (const id of this.calls.keys()) {
      this.settle(id, { ok: false, error });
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
        why: "ended",
      });
    }
  }

  /** A message from this plugin's host: the plugin's, whatever it says. */
  private receive(message: Exclude<FromHost, { t: "ready" | "ended" }>): void {
    const key = this.key;
    switch (message.t) {
      case "loaded": {
        const pending = this.loading;
        if (pending !== undefined) {
          this.loading = undefined;
          if (pending.timer !== undefined) {
            clearTimeout(pending.timer);
          }
          this.up = message.reply.ok;
          this.upAt = Date.now();
          pending.resolve(message.reply);
        }
        return;
      }
      case "result": {
        if (!this.calls.has(message.id)) {
          return;
        }
        // Measured here again: the host measures its answers, and a plugin's thread can write a
        // frame past its host.
        const size = message.result.ok ? (sizeOfValue(message.result.value) ?? 0) : 0;
        this.settle(
          message.id,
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
        share?.asked();
        this.side.context(
          key,
          entry,
          message,
          (reply) => this.answer(message.member, reply),
          () => this.calls.get(message.callId) === entry,
          () => share?.within(),
        );
        return;
      }
      case "log": {
        const kept = lineKept(message.message, message.fields);
        const fields = { ...kept.fields, plugin: key };
        const text = kept.message;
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
      default:
        return;
    }
  }

  /** Loads a plugin where hosts are kept up, in a new host where one has it loaded already. */
  async load(plugin: HostPlugin): Promise<LoadReply> {
    this.plugin = plugin;
    await this.starting;
    // A load while the host waits to be started again starts it now, and loads once.
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer);
      this.restartTimer = undefined;
    }
    await this.endChild();
    return this.start();
  }

  /** Starts the host with its module loaded: once for all who ask meanwhile, and nothing is left of one that fails. */
  private start(): Promise<LoadReply> {
    this.starting ??= this.startOnce().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async startOnce(): Promise<LoadReply> {
    if (this.stopping) {
      return { ok: false, error: "the plugin's host was told to end", problems: [], why: "host" };
    }
    this.resting = false;
    let reply: LoadReply;
    try {
      await this.spawn();
      reply = await this.loadModule();
    } catch (error) {
      reply = {
        ok: false,
        error: `the plugin's host could not be started: ${error instanceof Error ? error.message : String(error)}`,
        problems: [],
        why: "host",
      };
    }
    if (!reply.ok) {
      await this.endChild();
    }
    return reply;
  }

  private loadModule(): Promise<LoadReply> {
    const { startMs, strayMs } = this.side.options;
    return new Promise<LoadReply>((resolve) => {
      const timer = setTimeout(
        () => {
          this.loading = undefined;
          resolve({
            ok: false,
            error: "the plugin's host did not answer the load",
            problems: [],
            why: "time",
          });
        },
        (startMs ?? 0) + LOAD_REPLY_MS,
      );
      this.loading = { resolve, timer };
      if (this.send({ t: "load", plugin: this.plugin, withinMs: startMs, strayMs }) === 0) {
        clearTimeout(timer);
        this.loading = undefined;
        resolve({
          ok: false,
          error: "the plugin's host is not there",
          problems: [],
          why: "host",
        });
      }
    });
  }

  /** Brings the host up for a call, with its plugin loaded, or says why it is not. */
  private async bringUp(onDemand: HostsOnDemand): Promise<WireError | undefined> {
    // One that is leaving has its place until it is gone.
    await this.leaving;
    if (this.up) {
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
    const reply = await this.start();
    if (reply.ok) {
      return undefined;
    }
    if (this.stopping || this.resting) {
      return WORK_ENDED;
    }
    this.side.options.logger.error(
      { plugin: this.key, error: reply.error, problems: reply.problems },
      "the plugin's host could not be started for a call",
    );
    this.letBe();
    this.giveUpPlace();
    return UNAVAILABLE;
  }

  /**
   * Runs one call in the host, which is started for it where it is not up. `since` says when the
   * plugin was turned on: a host that was called before that holds what is over, and is ended first.
   */
  async run(id: string, call: PluginCall, since: number | undefined): Promise<CallResult> {
    const before = this.since;
    if (since !== undefined && (before === undefined || since > before)) {
      this.since = since;
      if (before !== undefined) {
        await this.rest();
      }
    }
    const { onDemand } = this.side.options;
    return onDemand === undefined ? this.callKept(id, call) : this.callOnDemand(id, call, onDemand);
  }

  /** Whether the host is up or on its way to be: one that is read for the first time is not to be ended yet, and is not said. */
  get there(): boolean {
    return (
      (this.child !== undefined || this.restartTimer !== undefined) &&
      (this.since !== undefined || this.starting === undefined)
    );
  }

  /** Ends the host and what runs in it until it is called again, and resolves once its process is gone. */
  async rest(): Promise<void> {
    clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    this.resting = true;
    // Whatever kept it from being started was of what is over.
    this.notBefore = 0;
    this.failures = 0;
    const gone = (async () => {
      await this.endChild(WORK_ENDED);
      // One that was on its way up is told so by its end.
      await this.starting;
    })();
    // Who calls it meanwhile waits for that, and brings up the next one.
    this.leaving = gone;
    await gone;
    this.giveUpPlace();
  }

  /** Runs one call in the host as `callKept` does, the host started for it where it is not up. */
  private async callOnDemand(
    id: string,
    call: PluginCall,
    onDemand: HostsOnDemand,
  ): Promise<CallResult> {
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

  /** Runs one call in a host that is kept up, once the next one is where this one is leaving or that one is coming. */
  private async callKept(id: string, call: PluginCall): Promise<CallResult> {
    if (!this.up) {
      await this.leaving;
      if (this.resting) {
        this.startAgain(0);
      }
      await this.starting;
    }
    return this.call(id, call);
  }

  /** Runs one call in the plugin's thread and answers its result, or the refusal. */
  private call(id: string, call: PluginCall): Promise<CallResult> {
    if (!this.up) {
      return Promise.resolve({ ok: false, error: this.resting ? WORK_ENDED : UNAVAILABLE });
    }
    return new Promise<CallResult>((resolve) => {
      // The host ends the call at its bound; this is the fence behind it.
      const timer = setTimeout(() => {
        this.calls.delete(id);
        resolve({ ok: false, error: TIMEOUT });
      }, call.timeoutMs + 5_000);
      this.calls.set(id, { call, startedAt: Date.now(), pending: { resolve, timer } });
      if (this.send({ t: "call", id, call }) === 0) {
        clearTimeout(timer);
        this.calls.delete(id);
        resolve({ ok: false, error: UNAVAILABLE });
      }
    });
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
    this.giveUpPlace();
  }

  /** Ends the child process and what runs in it, and resolves once it is gone. */
  private async endChild(told: WireError = UNAVAILABLE): Promise<void> {
    const child = this.child;
    this.child = undefined;
    this.up = false;
    this.wasWell();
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

  /**
   * Counts what was read for a plugin of its database or of a service, arrived or not, against
   * what its host may take of the thread that serves every workspace.
   */
  came(plugin: string, what: Came): void {
    this.hosts.get(plugin)?.came(what);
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

  /** The plugins whose hosts are up, or are to be, each with when it was turned on as its calls had it. */
  there(): ReadonlyMap<string, number | undefined> {
    return new Map(
      [...this.hosts].flatMap(([key, host]) => (host.there ? [[key, host.since] as const] : [])),
    );
  }

  /**
   * Ends a plugin's host with what runs in it, which is cut off as by the end of the process's
   * work and has failed at nothing; the next call into the plugin starts a new one.
   */
  async rest(key: string): Promise<void> {
    await this.hosts.get(key)?.rest();
  }

  /**
   * Runs one call in the plugin's thread and answers its result, or the refusal. `since` says
   * when the plugin was turned on, by which a host that was up before that is ended first.
   */
  call(plugin: string, call: PluginCall, since?: number): Promise<CallResult> {
    const host = this.hosts.get(plugin);
    if (host === undefined) {
      return Promise.resolve({
        ok: false,
        error: this.stopped && this.options.onDemand !== undefined ? WORK_ENDED : UNAVAILABLE,
      });
    }
    // One count across the hosts, so that no two calls anywhere have one id.
    this.counter += 1;
    return host.run(`c${this.counter}`, call, since);
  }

  /** Ends every host and everything in them, and resolves once no process of theirs is left. */
  async stop(): Promise<void> {
    this.stopped = true;
    const hosts = [...this.hosts.values()];
    this.hosts.clear();
    await Promise.all([...hosts.map((host) => host.stop()), ...this.leaving]);
  }
}
