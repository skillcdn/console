import { spawn } from "node:child_process";
import process from "node:process";
import { linesOf } from "./lines.js";
import type { Child, CommandEnd, RunCommand, Spawn } from "./types.js";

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
      // A command that is not there to start says so here, and never closes. One that is there
      // says here that it could not be ended, say: how it ended is still to come.
      child.on("error", (error) => {
        if (child.pid === undefined) {
          resolve({ code: null, signal: null, error: error.message });
        }
      });
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    // A pipe that broke is how a process that is gone says so; how it ended says the rest.
    child.stdin.on("error", () => undefined);
    return {
      started: Promise.resolve(child.pid !== undefined),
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

/** So much time gone by, for a race against something that may never come: it keeps no process alive. */
export const wait = (ms: number): Promise<"timeout"> =>
  new Promise((resolve) => {
    setTimeout(() => resolve("timeout"), ms).unref?.();
  });

/**
 * So much time gone by of a child's own, from when its process began: the time it waited to be
 * started is none of it. Never over for one that never begins, whose end says so.
 */
export const waitFrom = async (
  child: Pick<Child, "started">,
  ms: number,
  waits: (ms: number) => Promise<"timeout"> = wait,
): Promise<"timeout"> => {
  if (child.started !== undefined && !(await child.started)) {
    return new Promise<never>(() => undefined);
  }
  return waits(ms);
};

/**
 * So much time gone by in which a child's process did not begin, for whoever would not wait for
 * its place any longer. Never over for one that began in it, or that never will, whose end says so.
 */
export const waitTo = async (child: Pick<Child, "started">, ms: number): Promise<"timeout"> =>
  child.started !== undefined && (await Promise.race([child.started, wait(ms)])) === "timeout"
    ? "timeout"
    : new Promise<never>(() => undefined);

/** Whether a child's process ever began, for all that is known as it is asked: one ended before it did never will. */
export const beganOf = (child: Pick<Child, "started">): (() => boolean) => {
  let began = child.started === undefined;
  void child.started?.then((is) => {
    began = is;
  });
  return () => began;
};

/** How long a product whose input was closed is given to end by itself, then after it was asked to. */
const PRODUCT_END_MS = 5000;
const PRODUCT_KILL_MS = 2000;

/** Ends a driver's product: its input closed first, then asked, then made to. */
export async function endOf(child: Child): Promise<void> {
  child.end();
  if ((await Promise.race([child.exited, wait(PRODUCT_END_MS)])) === "timeout") {
    child.kill("SIGTERM");
    if ((await Promise.race([child.exited, wait(PRODUCT_KILL_MS)])) === "timeout") {
      child.kill("SIGKILL");
    }
  }
}

/**
 * How long a command that was told to end is given before it is ended for good, and how long
 * its pipes are waited for once it is gone: something it started may hold them open, and a run
 * is not waited for longer than that.
 */
const END_GRACE_MS = 2000;
const CLOSE_GRACE_MS = 1000;

/**
 * What runs a command to its end for a job of the runner's (ADR-0295), with `base` as the
 * environment it begins from: no shell between, nothing on its standard input, the end of what
 * it writes kept to a bound as it is read, and ended at the time it is given with whatever it
 * started. Where the system groups a process with what it starts, the group is ended, told
 * first and then for good; on Windows the system's own command ends the process and all it
 * started at once. `platform` is the system as the runtime names it, the machine's own where
 * left out.
 *
 * A group is ended for good whichever way the run is over. Something a command started may
 * hold none of its pipes, and then the pipes close the moment the command itself is gone: a
 * run that only waited for them would be over with that process still there, told to end at
 * the most and never ended.
 */
export function createRun(
  base: Readonly<Record<string, string | undefined>>,
  platform: string = process.platform,
): RunCommand {
  return (command, args, options) =>
    new Promise<CommandEnd>((resolve) => {
      let output = "";
      let cut = false;
      let wrote = false;
      let timedOut = false;
      let done = false;
      let ending = false;
      /** Whether the group was ended for good already, and how the command went where it is gone while what it started is still given its time. */
      let ended = false;
      let gone: { code: number | null; signal: string | null } | undefined;
      const timers = new Set<ReturnType<typeof setTimeout>>();
      const later = (ms: number, what: () => void): void => {
        timers.add(setTimeout(what, ms));
      };
      let child: ReturnType<typeof spawn> | undefined;
      /** Ends the process with what it started: told to where the system has a way to tell, and for good. */
      const endTree = (signal: "SIGTERM" | "SIGKILL"): void => {
        const pid = child?.pid;
        if (child === undefined || pid === undefined) {
          return;
        }
        const started = child;
        if (platform === "win32") {
          try {
            const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
              stdio: "ignore",
              windowsHide: true,
            });
            killer.once("error", () => started.kill());
          } catch {
            started.kill();
          }
          return;
        }
        ended ||= signal === "SIGKILL";
        try {
          // Its group, which it leads: itself and whatever it started that did not leave it.
          process.kill(-pid, signal);
        } catch {
          // No group of that number is left; the command itself, where it is.
          if (started.exitCode === null && started.signalCode === null) {
            started.kill(signal);
          }
        }
      };
      /** Whether anything of the command's group is still there, where the system has groups. */
      const groupLives = (): boolean => {
        const pid = child?.pid;
        if (platform === "win32" || pid === undefined) {
          return false;
        }
        try {
          process.kill(-pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      const onAbort = (): void => end();
      const finish = (how: {
        code: number | null;
        signal: string | null;
        error?: string | undefined;
      }): void => {
        if (done) {
          return;
        }
        done = true;
        for (const timer of timers) {
          clearTimeout(timer);
        }
        options.signal?.removeEventListener("abort", onAbort);
        // Whatever of its group is still there is ended with the run: what holds no pipe of the
        // command's is found by no pipe that stays open.
        if (platform !== "win32" && !ended) {
          endTree("SIGKILL");
        }
        // What it left running keeps nothing of the runner's open.
        child?.stdout?.destroy();
        child?.stderr?.destroy();
        resolve({ ...how, timedOut, output, cut, wrote });
      };
      function end(): void {
        if (ending || done) {
          return;
        }
        ending = true;
        endTree("SIGTERM");
        later(END_GRACE_MS, () => {
          endTree("SIGKILL");
          if (gone !== undefined) {
            finish(gone);
            return;
          }
          later(CLOSE_GRACE_MS, () =>
            finish({ code: child?.exitCode ?? null, signal: child?.signalCode ?? null }),
          );
        });
      }
      const take = (chunk: string): void => {
        const all = `${output}${chunk}`;
        cut ||= all.length > options.keep;
        output = options.keep > 0 ? all.slice(-options.keep) : "";
      };
      try {
        child = spawn(command, [...args], {
          cwd: options.cwd,
          env: { ...base, ...options.env },
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
          // A group of its own where the system has groups, so that what it started ends with it.
          detached: platform !== "win32",
        });
      } catch (error) {
        // Words the system does not take as a command's: said as a command that is not there.
        finish({
          code: null,
          signal: null,
          error: error instanceof Error ? error.message : "the command could not be started",
        });
        return;
      }
      const started = child;
      started.stdout?.setEncoding("utf8");
      started.stderr?.setEncoding("utf8");
      started.stdout?.on("data", (chunk: string) => {
        wrote ||= chunk.trim().length > 0;
        take(chunk);
      });
      started.stderr?.on("data", take);
      started.once("error", (error) => {
        // A command that is not there to start says so here, and never closes.
        if (started.pid === undefined) {
          finish({ code: null, signal: null, error: error.message });
        }
      });
      started.once("exit", (code, signal) => {
        // One that was told to end has the time it was given, kept where it was told.
        if (ending) {
          return;
        }
        // Gone by itself, and its pipes are waited for a moment: what it started and left may
        // hold them, and is ended with the run.
        later(CLOSE_GRACE_MS, () => finish({ code, signal }));
      });
      started.once("close", (code, signal) => {
        // Told to end and gone, with something of its group still there: that was told too, and
        // is given the time it was promised before the group is ended for good.
        if (ending && !ended && groupLives()) {
          gone = { code, signal };
          return;
        }
        finish({ code, signal });
      });
      later(options.timeoutMs, () => {
        timedOut = true;
        end();
      });
      if (options.signal?.aborted === true) {
        end();
      } else {
        options.signal?.addEventListener("abort", onAbort, { once: true });
      }
    });
}
