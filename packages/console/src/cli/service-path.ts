import { posix, win32 } from "node:path";
import type { Service, ServiceInput } from "../runner/types.js";
import { fetchedForRun } from "./install.js";
import { PRODUCTS } from "./machine-check.js";
import { commandByPath, namedByPath, type SetupMachine, within } from "./setup-machine.js";

// The `PATH` a setup writes into the runner's service (ADR-0335). A setup is run from wherever
// it is typed, and a refresh mostly by the agent, within its session: the PATH of that moment
// holds what the product put there for the session, and may lack what a login has. So it goes on
// from the PATH the service has, adds what is new, and leaves out what does not last.

/**
 * A folder of installed packages, a package's own or that of their commands (`.bin`): npm puts
 * these into the PATH of what it runs, that of every folder above among them, there or not.
 */
const OF_PACKAGES = /[\\/]node_modules[\\/][^\\/]/;

/** One at a drive's root of Windows, which any account of the machine may make and fill. */
const OF_ANYONE = /^[a-z]:[\\/]+node_modules[\\/]/i;

const spellingOf = (machine: SetupMachine): typeof posix =>
  machine.platform === "win32" ? win32 : posix;

/**
 * Whether a path that leads to `real` is there by a link of its own, beyond the way to the home,
 * which on some systems is one itself (`/home` for `/var/home`).
 */
function linked(machine: SetupMachine, path: string, real: string): boolean {
  const { join, relative } = spellingOf(machine);
  const { home } = machine;
  const plain = within(spellingOf(machine), home, path)
    ? join(machine.real(home) ?? home, relative(home, path))
    : path;
  return relative(plain, real).length > 0;
}

/**
 * Whether a folder is where a program the agent works with is found: a product's own, or this
 * command, which may be installed in a project, but not one that was fetched for one run.
 */
async function holdsProgram(machine: SetupMachine, folder: string): Promise<boolean> {
  const { join } = spellingOf(machine);
  const ends = machine.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  const own = fetchedForRun(folder) ? [] : ["console"];
  for (const command of [...PRODUCTS.map((product) => product.command), ...own]) {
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
 * temporary files, one a product keeps its own data in, and one of installed packages. A link in
 * a folder for temporary files, as what manages a runtime's versions makes for one shell, stands
 * for the folder it leads to. Where a product's program or this command is found is not left
 * out, but where anyone may have put it.
 */
async function lasting(machine: SetupMachine, folder: string): Promise<string | undefined> {
  const spelled = spellingOf(machine);
  const passes = (path: string): boolean =>
    machine.passing.some((gone) => within(spelled, gone, path));
  const real = passes(folder) ? machine.real(folder) : undefined;
  const named = real === undefined || passes(real) ? folder : real;
  const goes =
    passes(named) ||
    OF_PACKAGES.test(named) ||
    PRODUCTS.some(({ keeps }) => within(spelled, spelled.join(machine.home, keeps), named));
  const anyones = machine.platform === "win32" && OF_ANYONE.test(named);
  return goes && (anyones || !(await holdsProgram(machine, named))) ? undefined : named;
}

/**
 * The `PATH` in the files a service has in the account's home, the first of `services` that has
 * one; and the file before it that says one nobody here reads, the first of those.
 */
export async function keptPath(
  machine: SetupMachine,
  services: readonly Service[],
  input: ServiceInput,
): Promise<{ readonly path: string | undefined; readonly unread: string | undefined }> {
  let unread: string | undefined;
  for (const service of services) {
    const planned = service.plan({ ...input, path: undefined });
    if ("problem" in planned) {
      continue;
    }
    for (const file of planned.files) {
      const text = await machine.read(file.path);
      const path = text === undefined ? undefined : service.pathIn?.(text, machine.home);
      if (typeof path === "string") {
        return { path, unread };
      }
      if (path === null) {
        unread ??= file.path;
      }
    }
  }
  return { path: undefined, unread };
}

/** The `PATH` to write into a service, and what became of the folders of the one it was asked with. */
export interface ServicePath {
  readonly path: string | undefined;
  /** What came in beside the folders that were kept. */
  readonly added: readonly string[];
  /** What was left out, as what does not last. */
  readonly left: readonly string[];
  /** What was left out, as no whole path: a service finds another folder by it wherever it is started. */
  readonly relative: readonly string[];
  /** What was not added, since it is not there. */
  readonly absent: readonly string[];
  /** What was not added, since it is there by another name, and by which. */
  readonly doubled: readonly { readonly folder: string; readonly as: string }[];
}

/**
 * The `PATH` to write: the folders `kept` has, in their order, and those of the PATH the command
 * was started with that it lacks, each behind the one before it there, so that a folder put in
 * front, a newer runtime's say, is found first. A folder is written once. One comes in beside
 * those that are kept only where it is there now, and where no link among them leads to it: a
 * link made anew for every shell is the same folder by another name. The folder itself is no
 * such name: that of a version goes with the version, and the link to it, which stays, comes in.
 */
export async function servicePath(
  machine: SetupMachine,
  kept: string | undefined,
): Promise<ServicePath> {
  const spelled = spellingOf(machine);
  const folders: string[] = [];
  const added: string[] = [];
  const left = new Set<string>();
  const relative = new Set<string>();
  const absent = new Set<string>();
  const doubled = new Map<string, string>();
  const same = (one: string | undefined, other: string | undefined): boolean =>
    one !== undefined && other !== undefined && spelled.relative(one, other).length === 0;
  const add = async (path: string | undefined, beside: boolean): Promise<void> => {
    let at = 0;
    for (const folder of path?.split(spelled.delimiter) ?? []) {
      if (folder.length === 0) {
        continue;
      }
      if (!spelled.isAbsolute(folder)) {
        relative.add(folder);
        continue;
      }
      const named = await lasting(machine, folder);
      if (named === undefined) {
        left.add(folder);
        continue;
      }
      let there = folders.findIndex((one) => same(one, named));
      if (there === -1 && beside) {
        if (!(await machine.exists(named))) {
          absent.add(folder);
          continue;
        }
        const real = machine.real(named) ?? named;
        there = folders.findIndex(
          (one) => same(machine.real(one), real) && linked(machine, one, real),
        );
        const as = folders[there];
        if (as !== undefined) {
          doubled.set(folder, as);
        }
      }
      if (there === -1) {
        folders.splice(at, 0, named);
        at += 1;
        if (beside) {
          added.push(named);
        }
      } else {
        at = there + 1;
      }
    }
  };
  await add(kept, false);
  await add(machine.searchPath, folders.length > 0);
  return {
    path: folders.length === 0 ? undefined : folders.join(spelled.delimiter),
    added,
    left: [...left],
    relative: [...relative],
    absent: [...absent],
    doubled: [...doubled].map(([folder, as]) => ({ folder, as })),
  };
}

/**
 * A `PATH` that does not fit, without as many of the folders that are not there now as it takes,
 * those behind first: what is new comes in ahead, so that the names of before stand behind it.
 * Nothing where it does not fit without every one of them either.
 */
export async function shortened(
  machine: SetupMachine,
  path: string,
  fits: (path: string) => boolean,
): Promise<{ readonly path: string; readonly gone: readonly string[] } | undefined> {
  const { delimiter } = spellingOf(machine);
  const folders = path.split(delimiter);
  const gone: string[] = [];
  for (const folder of folders.toReversed()) {
    if (await machine.exists(folder)) {
      continue;
    }
    folders.splice(folders.lastIndexOf(folder), 1);
    gone.push(folder);
    const less = folders.join(delimiter);
    if (fits(less)) {
      return { path: less, gone };
    }
  }
  return undefined;
}

/**
 * The runtime by the name a service starts it by: that of the link the `PATH` it is written with
 * has to the very program, so that the link another shell was given is nothing new in it, and
 * else the name it has here. The folder of a version is no such link: it goes with the version.
 */
export function serviceRuntime(
  machine: SetupMachine,
  runtime: string,
  path: string | undefined,
): string {
  const spelled = spellingOf(machine);
  const { real, passing } = machine;
  const named = namedByPath(runtime, { searchPath: path, paths: spelled, real, passing });
  const file = real(named);
  return file === undefined || linked(machine, named, file) ? named : runtime;
}

/**
 * What a service starts, by the names that last under the `PATH` it is written with: the runtime,
 * and the command's own file, which goes with the runtime where it stood in the runtime's folder,
 * itself or, as npm starts a command on Windows, by the package's file under it.
 */
export function serviceProgram(
  machine: SetupMachine,
  program: readonly string[],
  path: string | undefined,
): readonly string[] {
  const [first = "", file, ...words] = program;
  const { real, passing } = machine;
  const spelled = spellingOf(machine);
  const { dirname, join, relative } = spelled;
  const runtime = serviceRuntime(machine, first, path);
  if (file === undefined) {
    return [runtime];
  }
  const leads = real(file);
  const beside = join(dirname(runtime), relative(dirname(first), file));
  const named =
    leads !== undefined && real(beside) === leads
      ? beside
      : commandByPath(file, runtime, { searchPath: path, paths: spelled, real, passing });
  return [runtime, named, ...words];
}
