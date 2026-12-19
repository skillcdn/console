import {
  busyBetween,
  type CoreTimes,
  type ListedProcess,
  type LoadLook,
  lastingOf,
  linuxMemory,
  listedProcesses,
  MAX_LASTING_SAID,
  macFree,
  macSwap,
  workedBetween,
} from "./load.js";

// A look at the machine (ADR-0293, ADR-0298), by the system the runner is on: the account's
// processes from the system's own listing on a Mac and on Linux, the machine's memory from the
// system's own files and tools, and what the runtime knows everywhere, the work of the cores
// among it. On Windows the listing of one
// account's processes takes the system the better part of a minute, so nothing is said of the
// account there, and of the machine what the runtime knows. Each program is given a few
// seconds and is run with no shell; one that does not answer leaves its figures unsaid.

/** What a look takes of the machine it runs on: played in tests. */
export interface LoadMachine {
  /** The system as the runtime names it (`darwin`, `linux`, `win32`). */
  readonly platform: string;
  /** The OS account by its number, where the system has one. */
  readonly uid: number | undefined;
  /** The runner's own process. */
  readonly pid: number;
  /** A program's output, with no shell and within a few seconds; nothing where it did not end well. */
  run(command: string, args: readonly string[]): Promise<string | undefined>;
  /** A file of the system's, whole; nothing where it cannot be read. */
  read(path: string): Promise<string | undefined>;
  cores(): number;
  /** The time the machine's cores spent since it started, at work and idle; nothing where the runtime says none. */
  times(): CoreTimes | undefined;
  /** The load of the last minute, as the system averages it. */
  load(): number;
  memory(): number;
  free(): number;
  now(): number;
}

/** A count that is said on: a whole number that is not below nought, or nothing. */
const counted = (value: number): number | null =>
  Number.isFinite(value) && value >= 0 ? Math.round(value) : null;

/**
 * What looks at a machine, again and again: each look says the account's share and the
 * machine's room, and holds the listing for the next, which says the work done between the two.
 */
export function createLoadLook(machine: LoadMachine): () => Promise<LoadLook> {
  let before: { readonly at: number; readonly listed: readonly ListedProcess[] } | undefined;
  let spent: CoreTimes | undefined;
  const unix = machine.platform === "darwin" || machine.platform === "linux";
  return async () => {
    const at = machine.now();
    const out =
      unix && machine.uid !== undefined
        ? await machine.run(machine.platform === "darwin" ? "/bin/ps" : "ps", [
            "-U",
            String(machine.uid),
            "-o",
            "pid=,ppid=,rss=,etime=,time=,comm=",
          ])
        : undefined;
    const listed = out === undefined ? undefined : listedProcesses(out);
    // A listing with nothing in it did not read: the runner itself is always there.
    const seen = listed === undefined || listed.length === 0 ? undefined : listed;
    const lasting = seen === undefined ? [] : lastingOf(seen, machine.pid, at);
    const cpu = seen === undefined ? null : workedBetween(before, { at, listed: seen });
    before = seen === undefined ? undefined : { at, listed: seen };
    let free: number | null = null;
    let swap: number | null = null;
    if (machine.platform === "linux") {
      const said = await machine.read("/proc/meminfo");
      ({ free, swap } = said === undefined ? { free: null, swap: null } : linuxMemory(said));
    } else if (machine.platform === "darwin") {
      const pages = await machine.run("/usr/bin/vm_stat", []);
      free = pages === undefined ? null : macFree(pages);
      const used = await machine.run("/usr/sbin/sysctl", ["-n", "vm.swapusage"]);
      swap = used === undefined ? null : macSwap(used);
    } else if (machine.platform === "win32") {
      free = counted(machine.free());
    }
    const has = machine.cores();
    const cores = Number.isSafeInteger(has) && has > 0 ? has : null;
    // The cores' work since the look before, over the same stretch the account's is counted.
    const times = machine.times();
    const busy = busyBetween(spent, times, cores);
    spent = times;
    return {
      load: {
        at: new Date(at).toISOString(),
        account: {
          processes: seen === undefined ? null : seen.length,
          memory: seen === undefined ? null : seen.reduce((sum, one) => sum + one.memory, 0),
          cpu,
          lasting:
            seen === undefined
              ? null
              : {
                  count: lasting.length,
                  memory: lasting.reduce((sum, one) => sum + one.memory, 0),
                  named: lasting
                    .slice(0, MAX_LASTING_SAID)
                    .map((one) => ({ name: one.name, memory: one.memory, days: one.days })),
                },
        },
        machine: {
          cores,
          cpu: busy,
          // The runtime says nought on a system that keeps no such average.
          load: unix
            ? Number.isFinite(machine.load())
              ? Math.round(machine.load() * 100) / 100
              : null
            : null,
          memory: counted(machine.memory()),
          free,
          swap,
        },
      },
      lasting,
    };
  };
}
