// Why a plugin's thread was ended, as everybody is told it who is told of that: the calls that ended
// with it, the event it leaves and the log. The words are the console's and a fixed set of them, and
// the numbers are those of the bounds here: nothing a plugin's code said of its end is among them
// (docs/specs/plugins/host-and-lifecycle.md, "The host").
import type { RestPluginEnd } from "@skillcdn/console/api";
import { PluginRefusal } from "@skillcdn/console/plugin";
import type { CallKind, ThreadEnd, WireError } from "./protocol.js";
import { MEMORY_BESIDE_MB } from "./protocol.js";

/** Why it was ended, with the bound it met by its number where there is one. */
export interface PluginEnd extends RestPluginEnd {
  readonly why: "memory" | "time" | "stray" | "itself";
}

/** What ran in a thread as it was ended: a command, a job, a hook, by its name. */
export interface Running {
  readonly kind: CallKind;
  readonly name?: string | undefined;
}

/** What a `plugin.failed` event says besides its problem, where the plugin was ended: why, and in which of its parts. */
export interface EndedDuring {
  readonly ended: PluginEnd;
  readonly during?: { readonly kind: "hook" | "job"; readonly name: string } | undefined;
}

const seconds = (ms: number): number => Math.max(1, Math.round(ms / 1000));

/** The end the host names, with the numbers this side knows: `calledForMs` is the time of the call that ran past it. */
export function pluginEnd(
  why: ThreadEnd,
  by: {
    readonly memoryMb: number;
    readonly strayMs: number;
    readonly calledForMs: number | undefined;
  },
): PluginEnd {
  switch (why) {
    case "memory":
      return { why, memoryMb: by.memoryMb };
    case "bytes":
      return { why: "memory", memoryMb: by.memoryMb + MEMORY_BESIDE_MB };
    case "time":
      return by.calledForMs === undefined ? { why } : { why, seconds: seconds(by.calledForMs) };
    case "stray":
      return { why, seconds: seconds(by.strayMs) };
    case "itself":
      return { why };
  }
}

/** Why, in the English of a message for programs; the pages have words of their own for each. */
export function endInWords({ why, memoryMb, seconds }: PluginEnd): string {
  switch (why) {
    case "memory":
      return `it held more than the ${memoryMb} MB of memory it may`;
    case "time":
      return seconds === undefined
        ? "a call into it ran past its time"
        : `a call into it ran past its ${seconds} seconds`;
    case "stray":
      return `it worked on for ${seconds} seconds with no call to answer`;
    case "itself":
      return "it crashed or stopped by itself";
  }
}

/** What a call is refused with that ended with its plugin's thread: this side's own, which nothing a host sends can be. */
export class EndedWithThread implements WireError {
  readonly code: "plugin.unavailable" | "plugin.timeout";
  readonly message: string;
  readonly end: PluginEnd;

  constructor(code: EndedWithThread["code"], end: PluginEnd) {
    this.code = code;
    this.end = end;
    this.message = `the plugin was ended: ${endInWords(end)}; if this goes on, tell whoever makes it`;
  }
}

/** Such a refusal on its way to whoever made the call. */
export class PluginEndedRefusal extends PluginRefusal {
  readonly end: PluginEnd;

  constructor({ code, message, end }: EndedWithThread) {
    super(code, message);
    this.end = end;
  }
}

/** What whoever called a plugin is refused with, from what its host answered. */
export function refusalOf(error: WireError): PluginRefusal {
  return error instanceof EndedWithThread
    ? new PluginEndedRefusal(error)
    : new PluginRefusal(error.code, error.message, error.data);
}

/** What the event of a hook or a job says of its failure: why in words after `problem`, and by itself, where it ended with its thread. */
export function failureOf(
  error: WireError,
  during: { readonly kind: "hook" | "job"; readonly name: string },
): { readonly words: string; readonly ended?: EndedDuring | undefined } {
  return error instanceof EndedWithThread
    ? {
        words: `: the plugin was ended, ${endInWords(error.end)}`,
        ended: { ended: error.end, during },
      }
    : { words: "" };
}
