import { runnerLine } from "../../components/runner-line.js";
import { KOREAN } from "../../i18n/index.js";
import type { Child, DriverEvent } from "../types.js";

type Told = Extract<DriverEvent, { type: "event" }>;
/**
 * An event of the transcript as a driver says one: its kind, its text and its facts, where it has
 * any. A line of the driver's own carries what a page says it with, whatever the test is of.
 */
export const eventOf = (kind: Told["kind"], text: string, data?: Told["data"]): Told => {
  if (data?.line !== undefined && runnerLine({ kind, text, data }, KOREAN) === undefined) {
    throw new Error(`no page says the line ${String(data.line)}: ${JSON.stringify(data)}`);
  }
  return { type: "event", kind, text, ...(data === undefined ? {} : { data }) };
};

/** What a test has its child do beside keeping what it was asked. */
export interface Hears {
  /** A line on its input. */
  written?(line: string): void;
  /** Its input closed. */
  closed?(): void;
  signalled?(signal: string): void;
}

/**
 * A process the test speaks for: what it was sent, the signals it was given and whether its input
 * was closed, with its output and its end for the test to write.
 */
export function fakeChild(hears: Hears = {}) {
  const sent: string[] = [];
  const killed: string[] = [];
  const queue: (string | undefined)[] = [];
  let waiting: (() => void) | undefined;
  let stderr = "";
  let ended = false;
  let gone = false;
  const exited = Promise.withResolvers<{
    code: number | null;
    signal: string | null;
    error?: string;
  }>();
  const push = (line: string | undefined) => {
    queue.push(line);
    waiting?.();
  };
  const child: Child = {
    // As a process does whose input nobody reads any more.
    write: async (line) => {
      if (gone) {
        throw new Error("the process takes no more input");
      }
      sent.push(line);
      hears.written?.(line);
    },
    end: () => {
      ended = true;
      hears.closed?.();
    },
    lines: (async function* () {
      for (;;) {
        while (queue.length === 0) {
          await new Promise<void>((resolve) => {
            waiting = resolve;
          });
        }
        const line = queue.shift();
        if (line === undefined) {
          return;
        }
        yield line;
      }
    })(),
    errors: () => stderr,
    kill: (signal) => {
      killed.push(signal);
      hears.signalled?.(signal);
    },
    exited: exited.promise,
  };
  return {
    child,
    sent,
    killed,
    /** Whether its input was closed. */
    ended: () => ended,
    /** Lines of its output: an object as JSON, a text as it stands. */
    says: (...lines: readonly unknown[]): void => {
      for (const line of lines) {
        push(typeof line === "string" ? line : JSON.stringify(line));
      }
    },
    /** Its output closes and it ends, once. */
    exits: (code: number | null, signal: string | null = null, error?: string): void => {
      if (gone) {
        return;
      }
      gone = true;
      push(undefined);
      exited.resolve({ code, signal, ...(error === undefined ? {} : { error }) });
    },
    /** What stands on its standard error. */
    writes: (text: string): void => {
      stderr = text;
    },
  };
}

export type FakeChild = ReturnType<typeof fakeChild>;
