import { execFile } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  access,
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  rmdir,
  symlink,
  writeFile,
} from "node:fs/promises";
import {
  availableParallelism,
  cpus,
  freemem,
  homedir,
  loadavg,
  type as osType,
  release,
  tmpdir,
  totalmem,
  uptime,
  userInfo,
} from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import process from "node:process";
import { type Awake, holdAwake } from "../runner/awake.js";
import type { HomeFiles } from "../runner/browser-home.js";
import { type AskFraming, createFramingAsk } from "../runner/framing.js";
import {
  type CoreTimes,
  LOAD_LOOK_MS,
  type LoadLook,
  linuxCores,
  MAX_LISTING_BYTES,
} from "../runner/load.js";
import { createLoadLook } from "../runner/load-look.js";
import { createRun, createSpawn } from "../runner/process.js";
import type { Scratch } from "../runner/registry.js";
import {
  KEEPER_VARIABLE,
  type KeeperLook,
  type RunCommand,
  type Spawn,
  type WakeSocket,
} from "../runner/types.js";
import { type OtherRunner, takeDesk } from "./one-runner.js";

// What `console runner` needs of the machine it runs on (ADR-0085): the desk it was started in,
// processes to start, a few files of its own there, and the word to stop. The command takes it
// as it takes everything else, so that the tests hand it one that touches nothing.

export interface RunnerHost {
  /** The desk: the directory the runner was started in. */
  readonly cwd: string;
  readonly spawn: Spawn;
  /**
   * What runs a command to its end, for the jobs the desk's `runner.json` names (ADR-0295).
   * Left out by a host that touches no machine: no job is run then.
   */
  readonly run?: RunCommand | undefined;
  /** The operating system as it calls itself, and the OS account the runner runs in. */
  readonly os: string;
  readonly user: string;
  /** The system as the runtime names it (`darwin`, `linux`, `win32`); left out by a host that touches no machine. */
  readonly platform?: string | undefined;
  /**
   * How this command was started, the runtime and the file: what a driver names its product a
   * form of this command by (`runner browser`, ADR-0207), so that the product starts the very
   * command the runner is, whatever the desk or the product's own PATH holds under its name.
   * Left out by a host that touches no machine.
   */
  readonly self?: { readonly command: string; readonly args: readonly string[] } | undefined;
  /**
   * The OS account's home, as a whole path, where the browser's program keeps its profile and,
   * on a Mac, the browser its own home (ADR-0283). Left out by a host that touches no machine.
   */
  readonly home?: string | undefined;
  /**
   * The files that the browser's home on a Mac is made of, and nothing else: looked at, a folder
   * made, an empty one removed and a link made or put right, by the relay before it starts the
   * browser (ADR-0283), with the desk's folder of downloads (ADR-0288). Left out by a host that
   * touches no machine.
   */
  readonly homeFiles?: HomeFiles | undefined;
  /**
   * What asks a frame's own service who may hold the frame, for the relay before the browser
   * (ADR-0331). Left out by a host that touches no network: no service is asked then.
   */
  readonly framing?: AskFraming | undefined;
  /**
   * What this process sees of itself that says what keeps it (ADR-0292): asked of the services
   * once, as a runner starts. Left out by a host that touches no machine.
   */
  readonly keeper?: KeeperLook | undefined;
  /**
   * A look at the machine (ADR-0293): the OS account's share and the machine's room, each
   * program of it run with no shell and given a few seconds. Left out by a host that touches
   * no machine.
   */
  readonly load?: (() => Promise<LoadLook>) | undefined;
  /**
   * When the machine started, in milliseconds since the epoch, by its own clock (ADR-0321). Left
   * out by a host that touches no machine.
   */
  readonly booted?: (() => number) | undefined;
  /**
   * Takes the desk for this process, for as long as it runs, and answers the runner that has it
   * where another does (ADR-0321). Left out by a host that touches no machine.
   */
  readonly takeDesk?: (() => Promise<OtherRunner | undefined>) | undefined;
  /** A file under the desk, as text; nothing where there is none. */
  readText(path: string): Promise<string | undefined>;
  /**
   * The same of the nearest folder that has the file, the one the command runs in or one above
   * it, for a command that is no runner: an account's work in a repository happens in a checkout
   * under its desk, and what its runner keeps is the desk's. What stands in the way under the
   * file's name, or does not read, is passed by. Left out by a host that touches no machine.
   */
  readonly readNearest?: ((path: string) => Promise<string | undefined>) | undefined;
  /** Writes a file under the desk for its owner alone, its folders made on the way: a text, or bytes as they are. */
  writePrivate(path: string, value: string | Uint8Array): Promise<void>;
  /**
   * Makes an empty folder outside the desk, the OS account's own, for a driver whose product
   * works on another machine (ADR-0382): where the command that speaks to it runs, and reads
   * nothing of the desk. Left out by a host that touches no machine.
   */
  readonly scratch?: (() => Promise<Scratch>) | undefined;
  /**
   * Puts a text in place of a file under the desk, for its owner alone, whole or not at all:
   * written beside the file first and then given its name, so that a write cut short, by a
   * crash or a machine that went down, leaves the file there was. For what the runner reads
   * back when it starts: its state, and what each wake source keeps (ADR-0166).
   */
  replacePrivate(path: string, text: string): Promise<void>;
  /** Removes a file under the desk; one that is not there is removed already. */
  remove(path: string): Promise<void>;
  /** Opens a socket for a wake source: the messages of text it carries, until it closes. */
  socket(url: string): WakeSocket;
  /**
   * Resolves when the process is asked to stop, or when the process that keeps the runner
   * running is gone, where the runner was told which that is. Asked for by the command that runs
   * a runner, and by no other: listening for the word to stop is what keeps a process from
   * stopping by itself.
   */
  untilStopped(): Promise<void>;
  /**
   * Holds the machine awake for as long as this process runs, where the system has a way that
   * needs no administrator (ADR-0140), and answers what holds it, or why nothing does. Left out
   * by a host that touches no machine.
   */
  keepAwake?(): Promise<Awake>;
  /**
   * Has this process end some seconds from now, where it has not by itself. For the command whose
   * runner ended: whatever goes on in the process all the same, a wake source that did not end
   * say, would have what keeps the runner take it to be there and start no other. Left out by a
   * host that touches no machine.
   */
  leave?(): void;
  readonly random: () => number;
}

/** How long a process whose runner ended is given to end by itself. */
const LEAVE_MS = 3000;

/** How often a runner that was told which process keeps it looks whether that one is still there. */
const KEEPER_PAUSE_MS = 2000;

/** The process a runner was told keeps it, by its number; nothing where none is named, or what is named is no number. */
function keeperOf(named: string | undefined): number | undefined {
  if (named === undefined || !/^[1-9]\d{0,9}$/.test(named)) {
    return undefined;
  }
  return Number(named);
}

/** The files of this machine the browser's home is made of (ADR-0283). */
const HOME_FILES: HomeFiles = {
  async look(path) {
    let found: Awaited<ReturnType<typeof lstat>>;
    try {
      found = await lstat(path);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return { kind: "none" };
      }
      throw error;
    }
    if (found.isSymbolicLink()) {
      return { kind: "link", to: await readlink(path) };
    }
    if (found.isDirectory()) {
      return { kind: "folder", empty: (await readdir(path)).length === 0 };
    }
    return { kind: "other" };
  },
  async makeFolder(path) {
    await mkdir(path, { recursive: true, mode: 0o700 });
  },
  async removeEmptyFolder(path) {
    await rmdir(path);
  },
  async link(to, path) {
    await symlink(to, path);
  },
  async relink(to, path) {
    // Made beside it under a name of its own and then given the link's: a rename puts one link
    // in the place of another at once, and refuses a folder (`EISDIR`).
    const beside = `${path}.${randomBytes(6).toString("hex")}`;
    await symlink(to, beside);
    try {
      await rename(beside, path);
    } catch (error) {
      await rm(beside, { force: true }).catch(() => undefined);
      throw error;
    }
  },
};

/** Whether a process is still there: one that may not be asked about is. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** How many times a file is given its name where the system says the one there is in use, and how long between. */
const RENAME_TRIES = 5;
const RENAME_PAUSE_MS = 20;

/**
 * Gives a file the name of another, in its place. On Windows the system refuses while anything
 * else has the file there open, a scanner or the same write a moment before: tried again a few
 * times, since such a hold lasts a moment.
 */
async function takeName(from: string, to: string): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      if (tries >= RENAME_TRIES || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, RENAME_PAUSE_MS * tries));
    }
  }
}

/** How old a file written beside another is before it is one that a crash left there. */
const LEFT_BESIDE_MS = 60_000;

/** Takes away what a write cut short, by a crash or a machine that went down, left beside a file (`replacePrivate`). */
async function sweepBeside(full: string): Promise<void> {
  const folder = dirname(full);
  const name = `${basename(full)}.`;
  for (const entry of await readdir(folder)) {
    if (entry.startsWith(name) && /^[0-9a-f]{12}\.tmp$/.test(entry.slice(name.length))) {
      const path = join(folder, entry);
      if (Date.now() - (await lstat(path)).mtimeMs > LEFT_BESIDE_MS) {
        await rm(path, { force: true });
      }
    }
  }
}

/**
 * The runner's host on this machine, in `cwd`, with `env` as what a product's process begins
 * from, and where a keeper names itself (`CONSOLE_RUNNER_KEEPER`).
 */
export function createRunnerHost(
  cwd: string,
  env: Readonly<Record<string, string | undefined>>,
  options: {
    readonly keeperPauseMs?: number | undefined;
    readonly leaveMs?: number | undefined;
  } = {},
): RunnerHost {
  /** A path under the desk, or an error: nothing the runner reads or writes is anywhere else. */
  const under = (path: string): string => {
    const full = resolve(cwd, path);
    const away = relative(cwd, full);
    if (away.length === 0 || away.startsWith("..") || isAbsolute(away)) {
      throw new Error("a file of the runner's is under its desk");
    }
    return full;
  };
  /** The files put in place by this process, beside which what a crash left was looked for: once each. */
  const swept = new Set<string>();
  let user = "";
  try {
    user = userInfo().username;
  } catch {
    user = "";
  }
  let home: string | undefined;
  try {
    home = homedir();
  } catch {
    home = undefined;
  }
  let uid: number | undefined;
  try {
    const own = userInfo().uid;
    uid = Number.isSafeInteger(own) && own >= 0 ? own : undefined;
  } catch {
    uid = undefined;
  }
  return {
    cwd,
    spawn: createSpawn(env),
    run: createRun(env),
    os: `${osType()} ${release()}`,
    user: user.length === 0 ? "unknown" : user,
    platform: process.platform,
    self:
      process.argv[1] === undefined
        ? undefined
        : { command: process.execPath, args: [process.argv[1]] },
    home: home === undefined || home.length === 0 ? undefined : home,
    homeFiles: HOME_FILES,
    framing: createFramingAsk(),
    keeper: {
      env,
      parent: process.ppid,
      user: user.length === 0 ? "unknown" : user,
      home: home ?? "",
      // Whether a file is there, wherever it is: a unit of a service is outside the desk.
      exists: (path) =>
        access(path).then(
          () => true,
          () => false,
        ),
    },
    // Read again at every start of a runner: the clock may have been set since.
    booted: () => Math.round(Date.now() - uptime() * 1000),
    takeDesk: () => takeDesk(cwd, process.platform, process.pid),
    load: createLoadLook({
      platform: process.platform,
      uid,
      pid: process.pid,
      // With no shell, the system's own words (`LC_ALL=C`), a few seconds and a bound on what
      // is read: a program that is not there, runs on or says too much says nothing. It is
      // handed where programs are found and nothing else of the runner's environment.
      run: (command, args) =>
        new Promise((done) => {
          execFile(
            command,
            [...args],
            {
              timeout: LOAD_LOOK_MS,
              maxBuffer: MAX_LISTING_BYTES,
              windowsHide: true,
              encoding: "utf8",
              env: { PATH: env.PATH, LC_ALL: "C" },
            },
            (error, out) => done(error === null ? out : undefined),
          );
        }),
      read: async (path) => readNow(path),
      every: (ms, run) => {
        everyUnheld(ms, run);
      },
      cores: () => availableParallelism(),
      times: () => coreTimes(process.platform, readNow),
      load: () => loadavg()[0] ?? Number.NaN,
      memory: () => totalmem(),
      free: () => freemem(),
      now: () => Date.now(),
    }),
    async readText(path) {
      try {
        return await readFile(under(path), "utf8");
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          return undefined;
        }
        throw error;
      }
    },
    async readNearest(path) {
      const away = relative(cwd, under(path));
      for (let folder = resolve(cwd); ; folder = dirname(folder)) {
        const text = await readFile(join(folder, away), "utf8").catch(() => undefined);
        if (text !== undefined || dirname(folder) === folder) {
          return text;
        }
      }
    },
    async writePrivate(path, value) {
      const full = under(path);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, value, { mode: 0o600 });
      // A file that was there keeps the mode it had: say it again.
      await chmod(full, 0o600);
    },
    async scratch() {
      // Under the system's folder for what does not last, by a name nothing else has: made for
      // its owner alone where the system has such a mode.
      const path = await mkdtemp(join(tmpdir(), "console-runner-"));
      return {
        path,
        async write(name, bytes) {
          const full = join(path, basename(name));
          await writeFile(full, bytes, { mode: 0o600 });
          return full;
        },
        remove: () =>
          rm(path, { recursive: true, force: true }).then(
            () => undefined,
            () => undefined,
          ),
      };
    },
    async replacePrivate(path, text) {
      const full = under(path);
      await mkdir(dirname(full), { recursive: true });
      if (!swept.has(full)) {
        swept.add(full);
        await sweepBeside(full).catch(() => undefined);
      }
      // Beside the file, so that giving it the name moves nothing from one volume to another;
      // under a name of its own, so that two writes at once never share one.
      const beside = `${full}.${randomBytes(6).toString("hex")}.tmp`;
      try {
        // On the disk before it has the name: a power cut leaves the file there was or this one.
        await writeFile(beside, text, { mode: 0o600, flag: "wx", flush: true });
        await takeName(beside, full);
      } catch (error) {
        await rm(beside, { force: true }).catch(() => undefined);
        throw error;
      }
    },
    async remove(path) {
      await rm(under(path), { force: true });
    },
    socket(url) {
      const socket = new WebSocket(url);
      const waiting: string[] = [];
      let closed = false;
      let wake: (() => void) | undefined;
      const turn = (): void => {
        wake?.();
        wake = undefined;
      };
      socket.addEventListener("message", (event) => {
        if (typeof event.data === "string") {
          waiting.push(event.data);
          turn();
        }
      });
      const end = (): void => {
        closed = true;
        turn();
      };
      // How it was closed, for a source that goes by the number a messenger gives: the number
      // and the other side's words for it, held to a length.
      const closing = new Promise<{ readonly code: number; readonly reason: string }>((said) => {
        socket.addEventListener("close", (event) => {
          said({
            code: Number.isSafeInteger(event.code) ? event.code : 0,
            reason: typeof event.reason === "string" ? event.reason.slice(0, 200) : "",
          });
        });
      });
      socket.addEventListener("close", end);
      socket.addEventListener("error", end);
      return {
        messages: (async function* () {
          for (;;) {
            const next = waiting.shift();
            if (next !== undefined) {
              yield next;
            } else if (closed) {
              return;
            } else {
              await new Promise<void>((resolve) => {
                wake = resolve;
              });
            }
          }
        })(),
        send(text) {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(text);
          }
        },
        close(code) {
          end();
          try {
            // A number a client may not give is given as none: the socket is closed all the same.
            if (code !== undefined && (code === 1000 || (code >= 3000 && code <= 4999))) {
              socket.close(code);
            } else {
              socket.close();
            }
          } catch {
            // Closed already, or never opened: there is nothing to close.
          }
        },
        closed: closing,
      };
    },
    untilStopped: () =>
      new Promise<void>((done) => {
        process.once("SIGINT", () => done());
        process.once("SIGTERM", () => done());
        // A system that ends what keeps the runner running may leave the runner itself: told
        // which process that is, the runner looks for it, and stops when it is gone.
        const keeper = keeperOf(env[KEEPER_VARIABLE]);
        if (keeper !== undefined) {
          const timer = setInterval(() => {
            if (!alive(keeper)) {
              clearInterval(timer);
              done();
            }
          }, options.keeperPauseMs ?? KEEPER_PAUSE_MS);
          timer.unref();
        }
      }),
    keepAwake: () => holdAwake(process.platform, process.pid, env),
    leave: () => {
      // The wait holds nothing itself: a process with nothing left to do has ended before.
      setTimeout(() => process.exit(), options.leaveMs ?? LEAVE_MS).unref();
    },
    // A session's mark is made of these: not to be guessed from outside the machine.
    random: () => randomInt(0, 2 ** 31) / 2 ** 31,
  };
}

/**
 * A file of the system's own, which it answers from memory, read where it is asked for, one
 * at a time: handed to a thread each, a listing of hundreds of processes held as many files
 * open at once and cost its machine several times the reading (ADR-0349). Nothing where the
 * file is not there, as a process's is once it ended, which is so of one at nearly every
 * listing; and nothing where it does not read.
 */
export function readNow(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Every core's time since the machine started, all of them together: on Linux as the system's
 * own count says it, whole, and elsewhere, or where that file is not there, as the runtime
 * does, which leaves out what a Linux kernel did for the network.
 */
export function coreTimes(
  platform: string,
  read: (path: string) => string | undefined,
): CoreTimes | undefined {
  const said = platform === "linux" ? linuxCores(read("/proc/stat") ?? "") : undefined;
  if (said !== undefined) {
    return said;
  }
  const all = cpus();
  if (all.length === 0) {
    return undefined;
  }
  let busy = 0;
  let idle = 0;
  for (const { times } of all) {
    busy += times.user + times.nice + times.sys + times.irq;
    idle += times.idle;
  }
  return { busy, idle };
}

/**
 * Runs something again and again, so long apart, for as long as the process lives and without
 * holding it open: a timer of the look's own, which no turn waits for, and a runner that is
 * told to stop ends with it still set.
 */
export function everyUnheld(ms: number, run: () => void): NodeJS.Timeout {
  return setInterval(run, ms).unref();
}

/** Where a session's files and the runner's own are kept under the desk: ignored by its repository. */
export const WORK_DIR = "work";
export const workPath = (path: string): string => join(WORK_DIR, path);
