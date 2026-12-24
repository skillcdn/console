import { posix, win32 } from "node:path";
import type { Service, ServiceInput } from "../runner/types.js";
import { PRODUCTS } from "./machine-check.js";
import { type SetupMachine, within } from "./setup-machine.js";

// The `PATH` a setup writes into the runner's service (ADR-0335). A setup is run from wherever
// it is typed, and a refresh mostly by the agent, within its session: the PATH of that moment
// holds what the product put there for the session, and may lack what a login has. So it goes on
// from the PATH the service has, adds what is new, and leaves out what does not last.

/** A folder within an installed package: put into a PATH by what the package runs, and gone with its version. */
const IN_A_PACKAGE = /[\\/]node_modules[\\/](?!\.bin(?:[\\/]|$))[^\\/]/;

const spellingOf = (machine: SetupMachine): typeof posix =>
  machine.platform === "win32" ? win32 : posix;

/** Whether a folder is where a product's own program is found. */
async function holdsProduct(machine: SetupMachine, folder: string): Promise<boolean> {
  const { join } = spellingOf(machine);
  const ends = machine.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  for (const { command } of PRODUCTS) {
    for (const end of ends) {
      if (await machine.exists(join(folder, `${command}${end}`))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * A folder of a PATH by the name that lasts, or nothing where it does not last: one for
 * temporary files, one a product keeps its own data in, and one within an installed package.
 * A link in a folder for temporary files, as what manages a runtime's versions makes for one
 * shell, stands for the folder it leads to. Where a product's program is found is never left
 * out, wherever that is.
 */
async function lasting(machine: SetupMachine, folder: string): Promise<string | undefined> {
  const spelled = spellingOf(machine);
  const passes = (path: string): boolean =>
    machine.passing.some((gone) => within(spelled, gone, path));
  const real = passes(folder) ? machine.real(folder) : undefined;
  const named = real === undefined || passes(real) ? folder : real;
  const goes =
    passes(named) ||
    IN_A_PACKAGE.test(named) ||
    PRODUCTS.some(({ keeps }) => within(spelled, spelled.join(machine.home, keeps), named));
  return goes && !(await holdsProduct(machine, named)) ? undefined : named;
}

/** The `PATH` in the files a service has in the account's home, the first of `services` that has one. */
export async function keptPath(
  machine: SetupMachine,
  services: readonly Service[],
  input: ServiceInput,
): Promise<string | undefined> {
  for (const service of services) {
    const planned = service.plan({ ...input, path: undefined });
    if ("problem" in planned) {
      continue;
    }
    for (const file of planned.files) {
      const text = await machine.read(file.path);
      const path = text === undefined ? undefined : service.pathIn?.(text);
      if (path !== undefined) {
        return path;
      }
    }
  }
  return undefined;
}

/**
 * The `PATH` to write: the folders `kept` has, in their order, and those of the PATH the command
 * was started with that it lacks, each behind the one before it there, so that a folder put in
 * front, a newer runtime's say, is found first. A folder is written once. `left` is what was
 * left out.
 */
export async function servicePath(
  machine: SetupMachine,
  kept: string | undefined,
): Promise<{ readonly path: string | undefined; readonly left: readonly string[] }> {
  const spelled = spellingOf(machine);
  const folders: string[] = [];
  const left = new Set<string>();
  const add = async (path: string | undefined): Promise<void> => {
    let at = 0;
    for (const folder of path?.split(spelled.delimiter) ?? []) {
      if (folder.length === 0) {
        continue;
      }
      const named = await lasting(machine, folder);
      if (named === undefined) {
        left.add(folder);
        continue;
      }
      const there = folders.findIndex((one) => spelled.relative(one, named).length === 0);
      if (there === -1) {
        folders.splice(at, 0, named);
        at += 1;
      } else {
        at = there + 1;
      }
    }
  };
  await add(kept);
  await add(machine.searchPath);
  return {
    path: folders.length === 0 ? undefined : folders.join(spelled.delimiter),
    left: [...left],
  };
}
