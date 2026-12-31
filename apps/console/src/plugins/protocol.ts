// What passes between the console, its plugin host and the threads plugins run in
// (docs/specs/plugins/host-and-lifecycle.md, "The host"): plain messages, JSON-sized with their
// bytes counted as bytes, with files as handles. The parent decides every call on `ctx`; the host
// and the threads carry messages and nothing else.
import type { PluginCaller, PluginDescription, PluginInfo } from "@skillcdn/console/plugin";

/**
 * The bytes one message may hold: `MAX_PLUGIN_MESSAGE_BYTES` of the package, measured as JSON
 * with its binary parts counted by their bytes (ADR-0284).
 */
export const MESSAGE_BYTES_AT_MOST = 4 * 1024 * 1024;

/**
 * The bytes the binary parts of one call on `ctx` may hold together, beside the JSON a message
 * holds (ADR-0284): a request's body is as long as an outbound answer may be,
 * `MAX_PLUGIN_OUTBOUND_BYTES` of the package, which `frames.test.ts` holds it to.
 */
export const CALL_BYTES_AT_MOST = 10 * 1024 * 1024;

/**
 * The bytes the longest answer the console hands a plugin whole may hold (ADR-0266): a file
 * (`MAX_FILE_BYTES` of the package) or an outbound answer (`MAX_PLUGIN_OUTBOUND_BYTES`). A host's
 * own process reads nothing of the package, so the number is written here as a message's is, and
 * `frames.test.ts` holds both to the package's.
 */
export const ANSWER_BYTES_AT_MOST = 10 * 1024 * 1024;

/**
 * The lines a plugin logs a minute: `PLUGIN_LOG_LINES_PER_MINUTE` of the package, written here for
 * the host's own process as the bytes above are, and held to it by `frames.test.ts`.
 */
export const LOG_LINES_A_MINUTE = 100;

/** A refusal or a failure as it crosses: the console's code, a message a person may read. */
export interface WireError {
  readonly code: string;
  readonly message: string;
  readonly data?: unknown;
}

/**
 * The kinds of function a plugin defines that the console calls, and `validate`, which is the
 * console's own: the thread checks a record's data against a collection's schema, for a write the
 * parent merged.
 */
export const CALL_KINDS = [
  "command",
  "query",
  "endpoint",
  "hook",
  "job",
  "upgrade",
  "api",
  "enable",
  "disable",
  "validate",
] as const;

export type CallKind = (typeof CALL_KINDS)[number];

/** One call into a plugin: which function, with what, as whom, and how long it gets. */
export interface PluginCall {
  readonly kind: CallKind;
  /** The command, query, endpoint, hook kind, job or api name; the `to` of an upgrade as text; none for enable and disable. */
  readonly name?: string | undefined;
  /** The arguments: a command's or a query's args, an endpoint's request, a hook's event, an api call's input. */
  readonly payload: unknown;
  readonly info: PluginInfo;
  readonly caller: PluginCaller;
  readonly language: string;
  readonly timeoutMs: number;
}

export type CallResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: WireError };

/** A plugin as the host is told to load it. */
export interface HostPlugin {
  readonly key: string;
  /** The server module, an absolute path. */
  readonly server: string;
  readonly version: string;
  /** The memory the thread may hold, in megabytes. */
  readonly memoryMb: number;
}

export type ToHost =
  | {
      readonly t: "load";
      readonly plugin: HostPlugin;
      /** How long the module gets to load, in place of the host's own bound: a test's. */
      readonly withinMs?: number | undefined;
      /** How long the thread may work on with no call running, in place of the host's own bound: a test's. */
      readonly strayMs?: number | undefined;
    }
  | { readonly t: "call"; readonly id: string; readonly call: PluginCall }
  | {
      readonly t: "ctx-result";
      readonly id: string;
      readonly ok: boolean;
      readonly value?: unknown;
      readonly error?: WireError;
    };

/**
 * Why a module did not load, where it is not the module that says so: not in its time, it held more
 * than it may, its thread ended, what it declares is not a plugin's definition, or the host could
 * not be brought up for it. Left out, `error` is what the module's own code threw.
 */
export const LOAD_FAILURES = ["time", "memory", "ended", "definition", "host"] as const;

export type LoadFailure = (typeof LOAD_FAILURES)[number];

export type LoadReply =
  | { readonly ok: true; readonly description: PluginDescription }
  | {
      readonly ok: false;
      readonly error: string;
      readonly problems: readonly string[];
      readonly why?: LoadFailure | undefined;
    };

/**
 * Why a plugin's thread is over, in the console's own words: it held more in its heap than it may,
 * or more in all with its bytes, it ran past the time of a call, it worked on with no call running,
 * or it stopped by itself. The host names one and the parent takes nothing else: what a thread says
 * of its end is for the log.
 */
export const THREAD_ENDS = ["memory", "bytes", "time", "stray", "itself"] as const;

export type ThreadEnd = (typeof THREAD_ENDS)[number];

/**
 * What a host whose thread is over ends with: this and the place of its reason among
 * {@link THREAD_ENDS}. What it wrote last is lost where its parent had much of it left to read.
 */
export const THREAD_ENDED_EXIT = 64;

/** What a thread may hold in all beyond its heap's bound, its bytes among it, in mebibytes. */
export const MEMORY_BESIDE_MB = 256;

/**
 * How long a thread may work on with no call running in it before it is ended: what a plugin
 * begins in a call is over with it, and what goes on takes the machine from everybody else.
 */
export const STRAY_MS = 30_000;

/**
 * What the host sends the parent. Nothing in it names a plugin: a host holds one plugin, and the
 * parent knows whose a message is by the host it came from (ADR-0238), since a plugin's thread can
 * write into its host's channel whatever it likes.
 */
export type FromHost =
  | { readonly t: "ready" }
  | { readonly t: "loaded"; readonly reply: LoadReply }
  | { readonly t: "result"; readonly id: string; readonly result: CallResult }
  | {
      readonly t: "ctx";
      readonly id: string;
      /** The call the plugin was running when it asked, by which the parent knows the caller. */
      readonly callId: string;
      readonly member: string;
      readonly method: string;
      readonly args: readonly unknown[];
    }
  | {
      readonly t: "log";
      readonly level: "info" | "warn" | "error";
      readonly message: string;
      readonly fields?: Readonly<Record<string, unknown>> | undefined;
    }
  /** The thread is over, and the host is leaving with it: nothing comes after this. */
  | {
      readonly t: "ended";
      readonly why: ThreadEnd;
      readonly reason: string;
      /** The call that ran past its time, where that is why. */
      readonly late?: string | undefined;
    };

/** From the host to a plugin's thread. */
export type ToWorker =
  | { readonly t: "call"; readonly id: string; readonly call: PluginCall }
  | { readonly t: "abort"; readonly id: string }
  /** Lets go of what nobody holds, before the host counts what the thread holds. */
  | { readonly t: "collect" }
  | {
      readonly t: "ctx-result";
      readonly id: string;
      readonly ok: boolean;
      readonly value?: unknown;
      readonly error?: WireError;
    };

/** From a plugin's thread to the host. */
export type FromWorker =
  | { readonly t: "loaded"; readonly reply: LoadReply }
  | { readonly t: "result"; readonly id: string; readonly result: CallResult }
  | {
      readonly t: "ctx";
      readonly id: string;
      readonly callId: string;
      readonly member: string;
      readonly method: string;
      readonly args: readonly unknown[];
    }
  | {
      readonly t: "log";
      readonly level: "info" | "warn" | "error";
      readonly message: string;
      readonly fields?: Readonly<Record<string, unknown>> | undefined;
    };

/** The bytes a value takes as JSON, or `undefined` for what JSON cannot carry. */
export function measure(value: unknown): number | undefined {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? 0 : Buffer.byteLength(text, "utf8");
  } catch {
    return undefined;
  }
}

/** What a value weighs as it crosses: the bytes of its JSON, and those of its binary parts. */
export interface Weight {
  /** The bytes of its JSON with each binary part as a `0` in its place. */
  readonly json: number;
  /** The bytes of its binary parts, each counted where it stands. */
  readonly binary: number;
}

const isBinary = (value: unknown): value is ArrayBufferView | ArrayBuffer =>
  ArrayBuffer.isView(value) || value instanceof ArrayBuffer;

/**
 * What a value weighs, or `undefined` for what JSON cannot carry. A binary part crosses as its
 * bytes, which V8's serialization writes as they are (ADR-0238), so it is counted by them, never
 * as JSON spells it: a `Uint8Array` is an object of a key and a number a byte there, twelve times
 * as long, and a `Buffer` a list of numbers. Each is taken out of what holds it before JSON reaches
 * it, since JSON asks a value for its `toJSON` before a replacer sees it, and a `Buffer`'s makes
 * an array of its bytes, more than a thread's memory holds for ten mebibytes.
 */
export function weigh(value: unknown): Weight | undefined {
  let binary = 0;
  const counted = (part: unknown): unknown => {
    if (isBinary(part)) {
      binary += part.byteLength;
      return 0;
    }
    return part;
  };
  try {
    // In an array of its own, so that the value is met as a part of something too.
    const text = JSON.stringify([value], (_key, found: unknown) => {
      if (Array.isArray(found)) {
        return found.some(isBinary) ? found.map(counted) : found;
      }
      if (typeof found === "object" && found !== null && !isBinary(found)) {
        const entries = Object.entries(found);
        return entries.some(([, part]) => isBinary(part))
          ? Object.fromEntries(entries.map(([name, part]) => [name, counted(part)]))
          : found;
      }
      return found;
    });
    // Less the brackets of the array it was put in.
    return { json: Buffer.byteLength(text, "utf8") - 2, binary };
  } catch {
    return undefined;
  }
}

/**
 * The refusal for a value over the bound, or nothing. An answer's bytes count with its JSON
 * within the bound of a message, as the parent measures an answer; a call on `ctx` names
 * `bytesAtMost`, the bytes its binary parts may hold beside the JSON (ADR-0284).
 */
export function tooLarge(
  value: unknown,
  what: string,
  bytesAtMost?: number,
): WireError | undefined {
  const weight = weigh(value);
  if (weight === undefined) {
    return { code: "plugin.failed", message: `${what} cannot be carried as JSON` };
  }
  if (bytesAtMost === undefined) {
    return weight.json + weight.binary > MESSAGE_BYTES_AT_MOST
      ? { code: "plugin.too_many", message: `${what} is over ${MESSAGE_BYTES_AT_MOST} bytes` }
      : undefined;
  }
  if (weight.binary > bytesAtMost) {
    return {
      code: "plugin.too_many",
      message: `the bytes of ${what} are over ${bytesAtMost}`,
    };
  }
  if (weight.json > MESSAGE_BYTES_AT_MOST) {
    return {
      code: "plugin.too_many",
      message: `${what} is over ${MESSAGE_BYTES_AT_MOST} bytes as JSON, its bytes apart`,
    };
  }
  return undefined;
}

export const UNAVAILABLE: WireError & { readonly code: "plugin.unavailable" } = {
  code: "plugin.unavailable",
  message: "the plugin is not available right now",
};

export const TIMEOUT: WireError & { readonly code: "plugin.timeout" } = {
  code: "plugin.timeout",
  message: "the plugin's code ran past its time",
};
