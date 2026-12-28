import process from "node:process";

/** Where the signals are listened for: the process, or a stand-in in a test. */
export interface SignalSource {
  once(signal: "SIGTERM" | "SIGINT", listener: () => void): unknown;
}

/**
 * Resolves on the first of the signals a platform stops a container with. The entry point asks
 * for it before the modules of a role are loaded, and hands it to the role: the first process of
 * a container ignores a signal nobody listens for, so one that came while a role still loaded
 * was lost, and the container was killed at its stop timeout. This module imports nothing of the
 * console, so that asking costs no time. Being listened for holds nothing: a role that could not
 * start ends as before.
 */
export function shutdownSignal(source: SignalSource = process): Promise<string> {
  return new Promise((resolve) => {
    source.once("SIGTERM", () => resolve("SIGTERM"));
    source.once("SIGINT", () => resolve("SIGINT"));
  });
}

/**
 * Waits for the signal, and holds the process until it comes. Nothing else of a role must: its
 * jobs run by timers that hold nothing, and a database that is away has no connection open, so
 * a worker started before its database ended by itself with nothing said, where its jobs were
 * to try again at their next pass.
 */
export async function untilStopped(stopped: Promise<string>): Promise<string> {
  // A timer that does nothing but be there, as long as a timer may wait: about 24 days.
  const held = setInterval(() => undefined, 2 ** 31 - 1);
  try {
    return await stopped;
  } finally {
    clearInterval(held);
  }
}
