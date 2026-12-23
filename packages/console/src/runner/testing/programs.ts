import { spawn } from "node:child_process";

/** How a program ended, and what it printed. */
export interface Ran {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs programs of this machine for a file of tests that run side by side, `atOnce` of them at
 * one time and no more: a shell is a process of the machine's, however few tests wait for it.
 */
export function programs(
  atOnce: number,
): (command: string, args: readonly string[]) => Promise<Ran> {
  let free = atOnce;
  const waiting: (() => void)[] = [];
  return async (command, args) => {
    if (free === 0) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      free -= 1;
    }
    try {
      return await new Promise<Ran>((resolve, reject) => {
        const child = spawn(command, args, {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
          stdout += chunk;
        });
        child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
          stderr += chunk;
        });
        child.once("error", reject);
        child.once("close", (status) => resolve({ status, stdout, stderr }));
      });
    } finally {
      const next = waiting.shift();
      if (next === undefined) {
        free += 1;
      } else {
        next();
      }
    }
  };
}
