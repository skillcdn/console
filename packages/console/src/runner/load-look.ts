import {
  busyBetween,
  type CoreTimes,
  type Listing,
  type LoadLook,
  lastingOf,
  linuxMemory,
  linuxTimes,
  listedProcesses,
  MAX_LASTING_SAID,
  macFree,
  macSwap,
  WORK_EVERY_MS,
  WORK_REST_CORES,
  workedBetween,
} from "./load.js";

// A look at the machine (ADR-0293, ADR-0298), by the system the runner is on: the account's
// processes from the system's own listing on a Mac and on Linux, the machine's memory from the
// system's own files and tools, and what the runtime knows everywhere, the work of the cores
// among it. On Windows the listing of one
// account's processes takes the system the better part of a minute, so nothing is said of the
// account there, and of the machine what the runtime knows. Each program is given a few
// seconds and is run with no shell; one that does not answer leaves its figures unsaid.
//
// The account's work is counted from listing to listing (ADR-0349), and its processes are
// listed every few seconds between two looks for that alone, while the machine's cores are at
// work: what an agent starts mostly begins and ends within minutes, and a process that is in
// neither of two listings was never seen. On Linux each process's own file says its time to
// the hundredth of a second, and what its ended children had used, which a listing does not.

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
  /**
   * Runs something again and again, so long apart, for as long as the process lives and
   * without holding it open. Left out, the account's processes are listed at the looks alone,
   * and what began and ended between two of them is not in its work.
   */
  every?(ms: number, run: () => void): void;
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
 * machine's room, and the work the account's processes did since the look before, which is
 * counted from every listing to the next, those between two looks among them.
 */
export function createLoadLook(machine: LoadMachine): () => Promise<LoadLook> {
  /** The listing the next is counted from, the work counted since the last look, and from when. */
  let before: Listing | undefined;
  let worked = 0;
  let since: number | undefined;
  /** The listing under way: one at a time, so that each is counted from the one before it. */
  let under: Promise<void> | undefined;
  let timed = false;
  let spent: CoreTimes | undefined;
  /** The cores' time when a listing between two looks was last due. */
  let due: CoreTimes | undefined;
  const unix = machine.platform === "darwin" || machine.platform === "linux";
  const linux = machine.platform === "linux";
  const list = async (): Promise<Listing | undefined> => {
    if (!unix || machine.uid === undefined) {
      return undefined;
    }
    const at = machine.now();
    const out = await machine.run(machine.platform === "darwin" ? "/bin/ps" : "ps", [
      "-U",
      String(machine.uid),
      "-o",
      "pid=,ppid=,rss=,etime=,time=,comm=",
    ]);
    const listed = out === undefined ? [] : listedProcesses(out);
    // A listing with nothing in it did not read: the runner itself is always there.
    if (listed.length === 0) {
      return undefined;
    }
    if (!linux) {
      return { at, listed };
    }
    // A process that ended since the listing has no file any more, and stands as it was listed.
    const exact = await Promise.all(
      listed.map(async (one) => {
        const said = await machine.read(`/proc/${one.pid}/stat`);
        return { ...one, ...(said === undefined ? undefined : linuxTimes(said)) };
      }),
    );
    return { at, listed: exact };
  };
  const count = (seen: Listing): void => {
    if (before !== undefined && seen.at === before.at) {
      return;
    }
    // A listing of before the one it follows: the machine's clock was set back. The count
    // begins anew with it, and is not held at none until the clock is where it was.
    if (before === undefined || seen.at < before.at) {
      since = seen.at;
      worked = 0;
    } else {
      worked += workedBetween(before, seen);
    }
    before = seen;
  };
  const alone = (listed: Promise<unknown>): void => {
    under = listed
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        under = undefined;
      });
  };
  /**
   * A listing between two looks, for the work alone: none while another is under way, and none
   * while the cores rest, which the runtime says with no program run.
   */
  const between = (): void => {
    const was = due;
    due = machine.times();
    const busy = was === undefined || due === undefined ? Number.NaN : due.busy - was.busy;
    const idle = was === undefined || due === undefined ? Number.NaN : due.idle - was.idle;
    const cores = machine.cores();
    const rests = busy >= 0 && idle > 0 && (busy / (busy + idle)) * cores < WORK_REST_CORES;
    if (under === undefined && !rests) {
      alone(list().then((seen) => (seen === undefined ? undefined : count(seen))));
    }
  };
  return async () => {
    await under;
    const at = machine.now();
    const listed = list();
    alone(listed);
    const found = await listed;
    const seen = found?.listed;
    const lasting = seen === undefined ? [] : lastingOf(seen, machine.pid, at);
    const has = machine.cores();
    const cores = Number.isSafeInteger(has) && has > 0 ? has : null;
    let cpu: number | null = null;
    if (found === undefined) {
      // Nothing is said of a stretch a look could not close, and the count begins anew.
      before = undefined;
      since = undefined;
    } else {
      count(found);
      if (since !== undefined && found.at - since >= 1000) {
        const said = Math.round((worked / (found.at - since)) * 100);
        // An account's processes work on the machine's cores, and on no more than it has.
        cpu = cores === null ? said : Math.min(said, cores * 100);
      }
      since = found.at;
    }
    worked = 0;
    if (!timed && unix && machine.uid !== undefined) {
      timed = true;
      machine.every?.(WORK_EVERY_MS, between);
    }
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
