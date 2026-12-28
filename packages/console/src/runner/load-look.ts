import {
  busyBetween,
  type CoreTimes,
  LISTED,
  type ListedProcess,
  type Listing,
  type LoadLook,
  lastingOf,
  linuxMemory,
  linuxTimes,
  listedOfAccount,
  listedProcesses,
  MAX_LASTING_SAID,
  MAX_LISTING_LINES,
  macFree,
  macSwap,
  WORK_EVERY_MS,
  WORK_REST_CORES,
  WORK_TURN_PROCESSES,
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
// the hundredth of a second, and what its ended children had used, which a listing does not;
// the listing there is of the whole machine, read for the account's own processes and for what
// they started under another account, whose work is the account's doing.
//
// A listing costs its machine more the more processes the system reads for it: its files are
// read one after another, and after a listing of many processes as many turns of the timer
// pass without one.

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

/** A listing as a look took it. */
interface Taken extends Listing {
  /** When the last of it was read: nothing it says is of later. */
  readonly done: number;
  /** The account's own processes as the listing said them: what is said of the account. */
  readonly said: readonly ListedProcess[];
  /** How many processes the system read for it: what it cost. */
  readonly read: number;
}

/** How many files a listing reads again, over one for each process, to know who was handed what. */
const SPARE_READS = 64;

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
  /** How many turns of the timer pass without a listing, after one of many processes. */
  let pause = 0;
  const unix = machine.platform === "darwin" || machine.platform === "linux";
  const linux = machine.platform === "linux";
  /**
   * The listed processes that are still there, each with what its own file says (Linux), read
   * one after another and a process before what it started. A process is handed its child's
   * whole time as it waits for it, and the child's file is gone from then on: so a child whose
   * file is read after its parent's was not in what the parent had been handed. One whose file
   * is gone was waited for, before its parent's file was read or after: the parent's is read
   * again, which then holds it, the parent's other children after that, and the one that ended
   * is left out, as one that ended since the listing before. Read at once, a child that ended
   * as the listing was taken stood in it with its whole life handed on beside it.
   */
  const exact = async (listed: readonly ListedProcess[]): Promise<ListedProcess[]> => {
    const numbers = new Set(listed.map((one) => one.pid));
    const started = new Map<number, ListedProcess[]>();
    const order: ListedProcess[] = [];
    for (const one of listed) {
      if (numbers.has(one.parent) && one.parent !== one.pid) {
        started.set(one.parent, [...(started.get(one.parent) ?? []), one]);
      } else {
        order.push(one);
      }
    }
    for (let at = 0; at < order.length; at += 1) {
      order.push(...(started.get(order[at]?.pid ?? -1) ?? []));
    }
    if (order.length < listed.length) {
      // Parents in a ring, which no system makes and a listing is text all the same.
      const placed = new Set(order);
      order.push(...listed.filter((one) => !placed.has(one)));
    }
    const there = new Map<number, ListedProcess>();
    let spare = SPARE_READS;
    /** One that ended: what it started is looked for again, and what waited for it read again. */
    const settle = async (ended: ListedProcess): Promise<void> => {
      const todo: (readonly [again: boolean, pid: number])[] = [];
      const gone = (one: ListedProcess): void => {
        there.delete(one.pid);
        todo.push(...(started.get(one.pid) ?? []).map((child) => [false, child.pid] as const));
        todo.push([true, one.parent]);
      };
      gone(ended);
      for (let next = todo.shift(); next !== undefined && spare > 0; next = todo.shift()) {
        const [again, pid] = next;
        const one = there.get(pid);
        if (one === undefined) {
          continue;
        }
        spare -= 1;
        const said = await machine.read(`/proc/${pid}/stat`);
        if (said === undefined) {
          gone(one);
        } else if (again) {
          there.set(pid, { ...one, ...linuxTimes(said) });
          todo.push(...(started.get(pid) ?? []).map((child) => [false, child.pid] as const));
        }
      }
    };
    for (const one of order) {
      const said = await machine.read(`/proc/${one.pid}/stat`);
      if (said === undefined) {
        await settle(one);
      } else {
        there.set(one.pid, { ...one, ...linuxTimes(said) });
      }
    }
    return [...there.values()];
  };
  const take = async (uid: number, at: number): Promise<Taken | undefined> => {
    let own: ListedProcess[] = [];
    let started: ListedProcess[] = [];
    let read = 0;
    if (linux) {
      // Every process of the machine with the account it runs under, which costs what the
      // account's own listing does, since that reads every process too: what the account's
      // own started under another account is followed for its work (ADR-0349).
      const out = await machine.run("ps", ["-e", "-o", `ruid=,${LISTED}`]);
      const whole = out === undefined ? undefined : listedOfAccount(out, uid);
      ({ own, started } = whole ?? { own, started });
      read = whole?.all ?? MAX_LISTING_LINES;
    }
    if (own.length === 0) {
      // A Mac, or a machine whose every process is more than is read: the account's own.
      const out = await machine.run(linux ? "ps" : "/bin/ps", ["-U", String(uid), "-o", LISTED]);
      own = out === undefined ? [] : listedProcesses(out);
      started = [];
      read += own.length;
    }
    // A listing with nothing in it did not read: the runner itself is always there.
    if (own.length === 0) {
      return undefined;
    }
    const listed = linux ? await exact([...own, ...started]) : own;
    return { at, done: machine.now(), listed, said: own, read };
  };
  const list = async (): Promise<Taken | undefined> => {
    if (!unix || machine.uid === undefined) {
      return undefined;
    }
    const taken = await take(machine.uid, machine.now());
    if (taken !== undefined) {
      pause = Math.ceil(taken.read / WORK_TURN_PROCESSES) - 1;
    }
    return taken;
  };
  const count = (seen: Taken): void => {
    if (before !== undefined && seen.at === before.at) {
      return;
    }
    // A listing of before the one it follows: the machine's clock was set back. The count
    // begins anew with it, and is not held at none until the clock is where it was.
    if (before === undefined || seen.at < before.at) {
      since = seen.at;
      worked = 0;
    } else {
      // What a process was handed is its children's whole lives, and what of that was never
      // listed comes with it: no stretch is said to hold more than the cores could do in it.
      const cores = machine.cores();
      const most =
        Number.isFinite(cores) && cores > 0
          ? (Math.max(seen.done, seen.at) - before.at) * cores
          : Number.POSITIVE_INFINITY;
      worked += Math.min(workedBetween(before, seen), most);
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
   * A listing between two looks, for the work alone: none while another is under way, none
   * while the cores rest, which the runtime says with no program run, and none for a turn of
   * the timer for every `WORK_TURN_PROCESSES` the last one read beyond as many, so that a
   * machine of many is listed less often and never kept at work by its listings.
   */
  const between = (): void => {
    const was = due;
    due = machine.times();
    const busy = was === undefined || due === undefined ? Number.NaN : due.busy - was.busy;
    const idle = was === undefined || due === undefined ? Number.NaN : due.idle - was.idle;
    const cores = machine.cores();
    const rests = busy >= 0 && idle > 0 && (busy / (busy + idle)) * cores < WORK_REST_CORES;
    const dear = pause > 0;
    pause -= dear ? 1 : 0;
    if (under === undefined && !rests && !dear) {
      alone(list().then((seen) => (seen === undefined ? undefined : count(seen))));
    }
  };
  return async () => {
    await under;
    const at = machine.now();
    const listed = list();
    alone(listed);
    const found = await listed;
    const seen = found?.said;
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
