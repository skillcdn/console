import type { RunnerCloud } from "./config.js";
import type { Boundary, Driver, Service, Spawn, WakeSource } from "./types.js";

// The runner's four registries (ADR-0085): the modules it knows by name, a kind each. What an
// account's settings name is looked up here and nowhere else, so that a name is a module the package
// ships or one a console of one's own registered, never a path to load.

/** The modules of one kind, by name. */
export interface Registry<T> {
  /** Adds a module under its name; a name taken already is an error of whoever registers. */
  register(name: string, module: T): void;
  get(name: string): T | undefined;
  /** The names registered, in order of the alphabet. */
  names(): readonly string[];
}

export function createRegistry<T>(kind: string): Registry<T> {
  const modules = new Map<string, T>();
  return {
    register(name, module) {
      if (!/^[a-z][a-z0-9-]{0,39}$/.test(name)) {
        throw new Error(
          `a ${kind} is registered under a name in small letters, digits and hyphens`,
        );
      }
      if (modules.has(name)) {
        throw new Error(`a ${kind} called ${name} is registered already`);
      }
      modules.set(name, module);
    },
    get: (name) => modules.get(name),
    names: () => [...modules.keys()].sort(),
  };
}

/**
 * A folder of a driver's own on the runner's machine, empty when it is made and outside the
 * desk (ADR-0382): where a driver whose product works elsewhere runs the command that speaks to
 * it, so that nothing of the desk is the command's to read, and where it writes what one call
 * reads as a file.
 */
export interface Scratch {
  /** The folder, as a whole path. */
  readonly path: string;
  /** Writes a file in it for the OS account alone, under a name of the driver's own, and says its whole path. */
  write(name: string, bytes: Uint8Array): Promise<string>;
  /** Takes the folder away with what is in it. Never rejects. */
  remove(): Promise<void>;
}

/** What a driver is made with: how it starts its product's process. */
export interface DriverHost {
  readonly spawn: Spawn;
  /** The desk: where the product is asked what it is, and where it works. */
  readonly cwd: string;
  /** The product's binary, where the desk names another than the driver's own. */
  readonly command?: string | undefined;
  /** The words the product's command is started with, for a driver that has none of its own. */
  readonly args?: readonly string[] | undefined;
  /** The version of the command the runner is, for a driver that says to the product what it is spoken to by. */
  readonly version?: string | undefined;
  /**
   * The system the runner is on, as the runtime names it (`darwin`, `linux`, `win32`), for a
   * driver that names its product a program beside the product's own, which each system starts
   * its own way. Left out, a program is named as it is started everywhere but on Windows.
   */
  readonly platform?: string | undefined;
  /**
   * How the command the runner is was started, the runtime and the file: what a driver names
   * its product a form of that command by, the relay before the agent's browser (ADR-0207).
   * Left out, the product is named the browser's program itself, with no tool for a secret.
   */
  readonly self?: { readonly command: string; readonly args: readonly string[] } | undefined;
  /**
   * The OS account's home, as a whole path, for a driver that names its product the browser's
   * program itself, with no relay before it: on a Mac the program is then started with the
   * browser's own home under it (ADR-0283), which only the command's relay makes ready, with the
   * link that sends downloads to the account's own. Left out, the program is started as before.
   */
  readonly home?: string | undefined;
  /**
   * Where the command keeps its sign-in when that is not in the account's home, as the runner's
   * `XDG_CONFIG_HOME` says: a path, for a driver whose product may start the relay with none of
   * the runner's variables and is told one with its value only.
   */
  readonly configHome?: string | undefined;
  /**
   * What the runner hands every session of its own console and account, by the names of the
   * variables: an address and a login, never a token, for the same drivers.
   */
  readonly handed?: Readonly<Record<string, string>> | undefined;
  /**
   * Makes a folder of the driver's own (`Scratch`), for a driver whose product works on a
   * machine the runner cannot reach. Left out by a host that touches no machine: such a driver
   * then runs its command in the desk, and hands over no picture.
   */
  readonly scratch?: (() => Promise<Scratch>) | undefined;
  /** Where such a product works, as the account's settings name it (ADR-0381); nothing for the product's own. */
  readonly cloud?: RunnerCloud | undefined;
  /** The ids a driver writes its messages under, where a test wants to know them; random otherwise. */
  readonly uuid?: (() => string) | undefined;
  /**
   * The clock a driver waits by, for a test that holds the driver's own durations: the moment
   * in milliseconds, and a wait of so many. Left out, the machine's.
   */
  readonly clock?:
    | { readonly now: () => number; readonly wait: (ms: number) => Promise<"timeout"> }
    | undefined;
  /** The durations a driver waits, for a test to shorten. */
  readonly timing?:
    | {
        readonly setMs?: number | undefined;
        readonly probeMs?: number | undefined;
        /** How long a question to the product waits for its process to begin, where that is not at once. */
        readonly placeMs?: number | undefined;
        readonly inputMs?: number | undefined;
        /** How long a message is held before it is tried again, try by try, the last for every try after. */
        readonly holdMs?: readonly number[] | undefined;
        /** For how long in all a message is held. */
        readonly holdAtMostMs?: number | undefined;
        /** How long a call is given to end by itself once its turn is over. */
        readonly overMs?: number | undefined;
        /** How long a call that hands a message over is given to answer. */
        readonly callMs?: number | undefined;
        /**
         * How long a turn's end is waited for after the last word of it, where the product's own
         * session says it through the console: while no report of the session was heard, then once
         * one was.
         */
        readonly reportMs?: readonly [number, number] | undefined;
        /** How long a call is given to name the conversation it runs in. */
        readonly openMs?: number | undefined;
      }
    | undefined;
}

export interface RunnerModules {
  readonly drivers: Registry<(host: DriverHost) => Driver>;
  readonly wakeSources: Registry<WakeSource>;
  readonly services: Registry<Service>;
  readonly boundaries: Registry<Boundary>;
}

/** Four empty registries, for whoever fills them: the package's own, or a console of one's own. */
export function createRunnerModules(): RunnerModules {
  return {
    drivers: createRegistry("driver"),
    wakeSources: createRegistry("wake source"),
    services: createRegistry("service"),
    boundaries: createRegistry("boundary"),
  };
}
