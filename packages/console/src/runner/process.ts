import { spawn } from "node:child_process";
import { linesOf } from "./lines.js";
import type { Spawn } from "./types.js";

// A child process on this machine, as a driver needs one: lines in, lines out, and how it
// ended. The only place the runner starts anything.

/**
 * How much of what a process wrote on its standard error is kept: its end, more than an event
 * shows of it, so that the secrets are taken out of what is shown and of what is just before it.
 */
const MAX_ERRORS_LENGTH = 16_000;

/**
 * What starts child processes with `base` as the environment each begins from, which whoever
 * reads the process's environment hands in: a product reads its own sign-in from there.
 */
export function createSpawn(base: Readonly<Record<string, string | undefined>>): Spawn {
  return (command, args, options) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: { ...base, ...options.env },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let errors = "";
    let cut = false;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      const all = `${errors}${chunk}`;
      cut ||= all.length > MAX_ERRORS_LENGTH;
      errors = all.slice(-MAX_ERRORS_LENGTH);
    });
    const exited = new Promise<{
      code: number | null;
      signal: string | null;
      error?: string | undefined;
    }>((resolve) => {
      // A command that is not there to start says so here, and never closes.
      child.once("error", (error) => resolve({ code: null, signal: null, error: error.message }));
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    // A pipe that broke is how a process that is gone says so; how it ended says the rest.
    child.stdin.on("error", () => undefined);
    return {
      write: (line) =>
        new Promise<void>((resolve, reject) => {
          if (!child.stdin.writable) {
            reject(new Error("the process takes no more input"));
            return;
          }
          child.stdin.write(`${line}\n`, (error) => {
            if (error === null || error === undefined) {
              resolve();
            } else {
              reject(error);
            }
          });
        }),
      end: () => {
        child.stdin.end();
      },
      // What it writes before a driver reads it is kept for the driver.
      lines: linesOf(child.stdout).lines,
      // What it begins with may be the end of a secret where the beginning was let go: said so.
      errors: () => (cut ? `…${errors}` : errors),
      kill: (signal) => {
        child.kill(signal);
      },
      exited,
    };
  };
}
