import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { access, chmod, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, isAbsolute, join, type PlatformPath, posix, resolve, win32 } from "node:path";
import process from "node:process";
import { readFileAt } from "./terminal.js";

// What `console agent setup` needs of the machine it makes an agent's (ADR-0088): where the OS
// account's files are, files to write, a few programs to run, and the browser. The command takes
// it as it takes everything else, so that the tests hand it one that touches nothing.

/** How a program ended, with the end of what it said. */
export interface Ran {
  /** Its exit code; `null` where it never started or was ended. */
  readonly code: number | null;
  readonly out: string;
  readonly err: string;
}

/** One thing a directory holds: its name, what it is, and of a link whether it leads to a directory. */
export interface Held {
  readonly name: string;
  readonly is: "folder" | "link" | "file";
  readonly toFolder?: boolean | undefined;
}

export interface SetupMachine {
  /** The operating system, as the runtime names it: `darwin`, `linux`, `win32`. */
  readonly platform: string;
  /** The OS account the command runs in, its home directory, and its number where the system has one. */
  readonly user: string;
  readonly home: string;
  readonly uid: number | undefined;
  /**
   * How this command is started: the runtime, by the name the PATH leads to it through
   * (`namedByPath`), and the command's own file, absolute; nothing when unknown.
   */
  readonly self: readonly string[] | undefined;
  /** Where programs are looked for, as the command was started. */
  readonly searchPath: string | undefined;
  /** The folders whose files do not last, the system's own for temporary ones (`passingFolders`). */
  readonly passing: readonly string[];
  /** The file or folder a path leads to, every link followed; nothing where it leads to none. */
  real(path: string): string | undefined;
  /** A path of this machine put together: absolute as it is, else under the first part. */
  path(...parts: readonly string[]): string;
  exists(path: string): Promise<boolean>;
  /** A file as text; nothing where there is none, or it does not read. */
  read(path: string): Promise<string | undefined>;
  /** Whether a directory holds anything; false for one that is not there. */
  holds(path: string): Promise<boolean>;
  /** What a directory holds; nothing for one that is not there or does not read. */
  list(path: string): Promise<readonly Held[] | undefined>;
  /** Writes a whole file, its folders made on the way: in a mode where one is said, whatever it had; else one that is there keeps its own. */
  write(path: string, text: string, mode?: number): Promise<void>;
  /** Runs a program to its end, with what is added to the environment; never a shell. */
  run(
    command: string,
    args: readonly string[],
    options?: {
      readonly env?: Readonly<Record<string, string>> | undefined;
      /** The most of its words that is kept, their end: `MAX_OUTPUT` where left out. */
      readonly most?: number | undefined;
    },
  ): Promise<Ran>;
  /** Opens an address in the machine's browser; whether it seems to have. */
  open(url: string): Promise<boolean>;
}

/** The most of a program's words that is kept: its end. */
const MAX_OUTPUT = 16 * 1024;
/** How long a program is given before it is ended: a clone over a slow line, not a prompt nobody answers. */
const RUN_TIMEOUT_MS = 180_000;

/** What opens an address in the browser, by platform; never through a shell, which would read the address. */
const OPENERS: Readonly<Record<string, readonly string[]>> = {
  darwin: ["open"],
  linux: ["xdg-open"],
  win32: ["rundll32", "url.dll,FileProtocolHandler"],
};

/** What a look at the machine's screen needs of it: which system, which OS account, a program run. */
export type ScreenLook = Pick<SetupMachine, "platform" | "user" | "run">;

/**
 * Whether the OS account has a session at the machine's screen: `own` where it
 * has, `none` where the screen is nobody's or another account's, `unknown` where nothing says.
 * On macOS the screen belongs to whoever owns `/dev/console`: the account logged in there, and
 * `root` while nobody is. A runner kept as a daemon, a shell of another account's and a machine
 * nobody ever logs in at all read `none`. Nowhere else is a look this cheap known, so the other
 * systems answer `unknown`, and so does a Mac whose look fails.
 */
export async function screenOf(machine: ScreenLook): Promise<"own" | "none" | "unknown"> {
  if (machine.platform !== "darwin" || machine.user === "unknown") {
    return "unknown";
  }
  const looked = await machine.run("stat", ["-f", "%Su", "/dev/console"]);
  const owner = looked.out.trim();
  if (looked.code !== 0 || owner.length === 0) {
    return "unknown";
  }
  return owner === machine.user ? "own" : "none";
}

/**
 * Opens an address in the machine's browser, and answers whether it seems to have. On a Mac
 * where the account has no session at the screen nothing is run and the answer is no: inside a
 * daemon `open` ends with 0 and opens nothing, and setup then told a person to wait for a page
 * that never came. Where the look says nothing, the program's own end is believed
 * as before.
 */
export async function openInBrowser(machine: ScreenLook, url: string): Promise<boolean> {
  const [command, ...before] = OPENERS[machine.platform] ?? [];
  if (command === undefined) {
    return false;
  }
  if ((await screenOf(machine)) === "none") {
    return false;
  }
  return (await machine.run(command, [...before, url])).code === 0;
}

/** How a system spells a path: `posix` or `win32` of `node:path`. */
type Spelling = Pick<
  PlatformPath,
  "basename" | "delimiter" | "dirname" | "isAbsolute" | "join" | "relative"
>;

/** Whether a path is a folder or under it, as the system spells the two. */
export const within = (
  spelled: Pick<Spelling, "isAbsolute" | "relative">,
  folder: string,
  path: string,
): boolean => {
  const away = spelled.relative(folder, path);
  return !away.startsWith("..") && !spelled.isAbsolute(away);
};

/**
 * The folders whose files do not last, each as it is spelled and as the links in it lead: where
 * this process keeps its temporary files, and where the system keeps them for anyone, since a
 * session is given a place of its own that the next one does not have.
 */
export function passingFolders(of: {
  readonly platform: string;
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Where this process keeps its temporary files. */
  readonly temporary: string;
  readonly real: (path: string) => string | undefined;
}): readonly string[] {
  const { platform, home, env, temporary, real } = of;
  const spelled = platform === "win32" ? win32 : posix;
  const folders = [
    temporary,
    env.XDG_RUNTIME_DIR ?? "",
    ...(platform === "win32"
      ? [
          win32.join(home, "AppData", "Local", "Temp"),
          win32.join(env.SystemRoot ?? "C:\\Windows", "Temp"),
        ]
      : ["/tmp", "/var/tmp", ...(platform === "darwin" ? ["/var/folders"] : ["/run/user"])]),
  ].filter((folder) => spelled.isAbsolute(folder));
  return [...new Set(folders.flatMap((folder) => [folder, real(folder) ?? folder]))];
}

/** What of a machine says by which name a program is found. */
export interface NamedLook {
  /** Where programs are looked for, as the command was started. */
  readonly searchPath: string | undefined;
  /** How the system spells a path. */
  readonly paths: Spelling;
  /** The file a path leads to, every link followed; nothing where it leads to none. */
  real(path: string): string | undefined;
  /** Folders that do not last, the system's own for temporary files: a name under one is passed over. */
  readonly passing: readonly string[];
}

/**
 * A program by the name that lasts: its own name in the first folder of the PATH that leads to
 * the very file, every link followed, which is how the account's shell came to it. A runtime
 * says of itself only where its file is (`process.execPath`), and where it is kept in a folder
 * named by its version behind a link that stays, `node` for `node-v24.1.0`, that folder is gone
 * with the next update: what a setup wrote by it, the runner's service and the desk's git, then
 * stops. Named by the link, it goes on with the runtime the link leads to by then. Where no
 * folder of the PATH leads to the file, a command started by a whole path or through a program
 * that stands in for the runtime, the program is named as it is, as before; and so on a system
 * that keeps it behind no link, where both names are one. A folder for temporary files is passed
 * over: a link there is one shell's own, made by what manages the runtime's versions, and is
 * gone before the folder it leads to.
 */
export function namedByPath(program: string, look: NamedLook): string {
  const { paths: spelled } = look;
  const file = look.real(program);
  if (file === undefined || look.searchPath === undefined) {
    return program;
  }
  for (const folder of look.searchPath.split(spelled.delimiter)) {
    // A folder said from wherever the command happens to run names nothing that lasts.
    if (!spelled.isAbsolute(folder) || look.passing.some((gone) => within(spelled, gone, folder))) {
      continue;
    }
    const named = spelled.join(folder, spelled.basename(program));
    if (look.real(named) === file) {
      // The same path spelled another way, a letter's case on Windows, is left as the runtime said it.
      return spelled.relative(named, program).length === 0 ? program : named;
    }
  }
  return program;
}

/**
 * The command's own file by the name that lasts, as `namedByPath` has it: in the folder `runtime`
 * is named in where that holds it too, which is where npm puts a command beside the runtime of a
 * version. The runtime says of itself where its file is, and a script is named by the link it was
 * started by, which may be one shell's own: what a setup wrote by that starts nothing once the
 * shell is gone. A file that stands in no such folder keeps its name.
 */
export const commandByPath = (file: string, runtime: string, look: NamedLook): string => {
  const { delimiter, dirname } = look.paths;
  return namedByPath(file, {
    ...look,
    searchPath: [dirname(runtime), look.searchPath ?? ""].join(delimiter),
  });
};

/** This command as what a setup writes starts it, both by the names that last: the runtime, whose file is known, and the command's own file, as it was started. */
export function startedBy(
  runtime: string,
  file: string,
  look: NamedLook,
): readonly [runtime: string, file: string] {
  const named = namedByPath(runtime, look);
  return [named, commandByPath(file, named, look)];
}

export function createSetupMachine(
  env: Readonly<Record<string, string | undefined>>,
  script: string | undefined,
): SetupMachine {
  let user = "";
  try {
    user = userInfo().username;
  } catch {
    user = "";
  }
  const run: SetupMachine["run"] = (command, args, options) =>
    new Promise<Ran>((done) => {
      let out = "";
      let err = "";
      const keep = (kept: string, chunk: Buffer): string =>
        `${kept}${chunk.toString("utf8")}`.slice(-(options?.most ?? MAX_OUTPUT));
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(command, [...args], {
          env: { ...env, ...options?.env },
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
      } catch (error) {
        done({ code: null, out, err: error instanceof Error ? error.message : "did not start" });
        return;
      }
      const timer = setTimeout(() => child.kill(), RUN_TIMEOUT_MS);
      child.stdout?.on("data", (chunk: Buffer) => {
        out = keep(out, chunk);
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        err = keep(err, chunk);
      });
      child.once("error", (error) => {
        clearTimeout(timer);
        done({ code: null, out, err: error.message });
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        done({ code, out, err });
      });
    });
  const named = user.length === 0 ? "unknown" : user;
  const real: SetupMachine["real"] = (path) => {
    try {
      return realpathSync.native(path);
    } catch {
      return undefined;
    }
  };
  const passing = passingFolders({
    platform: process.platform,
    home: homedir(),
    env,
    temporary: tmpdir(),
    real,
  });
  return {
    platform: process.platform,
    user: named,
    home: homedir(),
    uid: typeof process.getuid === "function" ? process.getuid() : undefined,
    self:
      script === undefined
        ? undefined
        : startedBy(process.execPath, resolve(script), {
            searchPath: env.PATH,
            paths: process.platform === "win32" ? win32 : posix,
            real,
            passing,
          }),
    searchPath: env.PATH,
    passing,
    real,
    path: (...parts) => {
      const [first = "", ...rest] = parts;
      return resolve(isAbsolute(first) ? first : resolve(first), ...rest);
    },
    async exists(path) {
      try {
        await access(path);
        return true;
      } catch {
        return false;
      }
    },
    async read(path) {
      try {
        return await readFileAt(path);
      } catch {
        return undefined;
      }
    },
    async holds(path) {
      try {
        return (await readdir(path)).length > 0;
      } catch {
        return false;
      }
    },
    async list(path) {
      try {
        const held = await readdir(path, { withFileTypes: true });
        return await Promise.all(
          held.map(async (one): Promise<Held> => {
            const { name } = one;
            if (!one.isSymbolicLink()) {
              return { name, is: one.isDirectory() ? "folder" : "file" };
            }
            const to = await stat(join(path, name)).catch(() => undefined);
            return { name, is: "link", toFolder: to?.isDirectory() === true };
          }),
        );
      } catch {
        return undefined;
      }
    },
    async write(path, text, mode) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text, { mode });
      if (mode !== undefined) {
        // A file that was there keeps the mode it had: say it again.
        await chmod(path, mode);
      }
    },
    run,
    open: (url) => openInBrowser({ platform: process.platform, user: named, run }, url),
  };
}
