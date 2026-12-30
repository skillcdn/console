import {
  aboveOf,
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
  MAC_TIMES_LOOKS,
  MAX_LASTING_SAID,
  MAX_LISTING_LINES,
  macFree,
  macSwap,
  spentBetween,
  WORK_EVERY_MS,
  WORK_MAC_TURNS,
  WORK_REST_CORES,
  WORK_TURN_PROCESSES,
  workedBetween,
} from "./load.js";
import { macTimesAsked, withMacTimes } from "./mac-times.js";

// A look at the machine (ADR-0293, ADR-0298), by the system the runner is on: the account's
// processes from the system's own listing on a Mac and on Linux, the machine's memory from the
// system's own files and tools, and what the runtime knows everywhere, the work of the cores
// among it but on Linux, whose own file counts it whole. On Windows the listing of one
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
// they started under another account, whose work is the account's doing. A runner of root's
// follows nothing: every account's processes hang under root's first. On a Mac the system says
// the same of each process to a program of its own (`mac-times.ts`), which costs more than a
// listing and is asked with it; where it does not answer, the listing alone is gone by.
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
  /**
   * The time the machine's cores spent since it started, at work and idle; nothing where
   * nothing says it. At work is all that is not idle, the kernel's own work for the network
   * among it, since each process's own time has that in it: no work is said beyond this.
   */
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
  /** Whether a Mac's processes said what they were handed by their ended children. */
  readonly told: boolean;
  /** The cores' time before the first of it was read, and after the last. */
  readonly from: CoreTimes | undefined;
  readonly till: CoreTimes | undefined;
}

/** How many files a listing reads over one for each process, to know who was handed what and what is still there. */
const SPARE_READS = 64;

/** The listed processes each before those it started, and what each started, by its number. */
function fromTheTop(listed: readonly ListedProcess[]): {
  readonly order: readonly ListedProcess[];
  readonly started: ReadonlyMap<number, readonly ListedProcess[]>;
} {
  const numbers = new Set(listed.map((one) => one.pid));
  const started = new Map<number, ListedProcess[]>();
  const order: ListedProcess[] = [];
  for (const one of listed) {
    const up = aboveOf(one);
    if (numbers.has(up) && up !== one.pid) {
      started.set(up, [...(started.get(up) ?? []), one]);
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
  return { order, started };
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
  let before: Taken | undefined;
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
  /** For how many looks yet a Mac that did not say its processes' times is not asked for them. */
  let untold = 0;
  /** Whether it said them when it was last asked. */
  let answers = false;
  const unix = machine.platform === "darwin" || machine.platform === "linux";
  const linux = machine.platform === "linux";
  /**
   * The listed processes that are still there, each with what its own file says (Linux): its
   * times, and who started it or took it over since, which the listing said of a moment before.
   * The files are read one after another and a process's before those of what it started: a
   * process is handed a child's whole time as it waits for it, and the child's file is gone
   * from then on, so one whose file is read after those of all above it was in nothing they
   * had been handed.
   *
   * One whose file is gone was waited for, and is left out as one that ended since the listing
   * before. Who waited is its parent, or, where that had ended first, a process further up
   * that takes over what is left without one, as an account's own first process does. So once
   * every file was read, each listed process above one that ended is read again, from the top:
   * its file then holds that time. One of those that was handed something since it was last
   * read may hold the time of anything under it that was read as there before, so all of that
   * is looked for again, and so is all under one that is gone itself by then, which may have
   * handed on too little for a file to say. What is found gone is settled the same way, until
   * nothing more is, or `SPARE_READS` files were read over the first of each. One that is there
   * and was handed nothing says what it said, and nothing under it needs a second look: the
   * listing program itself is gone at every listing, and costs the files above it and no more.
   *
   * Read at once, a child that ended as the listing was taken stood in it with its whole life
   * handed on beside it, and so did one whose parent had ended first.
   */
  const exact = async (listed: readonly ListedProcess[]): Promise<ListedProcess[]> => {
    const { order, started } = fromTheTop(listed);
    const there = new Map<number, ListedProcess>();
    /**
     * Who each was under as the listing said it. A process that is handed on goes to one
     * further up the same line, or to the system's first process where the line ends at one
     * let in from outside (`aboveOf`): so whoever waited for what ended is on it, if listed.
     */
    const above = new Map(listed.map((one) => [one.pid, aboveOf(one)]));
    /** Those whose file was gone, which nothing above them has been read after yet. */
    let ended: number[] = [];
    /** A process's file; nothing where it is gone, and the process is then one that ended. */
    const fileOf = async (one: ListedProcess): Promise<string | undefined> => {
      const said = await machine.read(`/proc/${one.pid}/stat`);
      if (said === undefined) {
        there.delete(one.pid);
        ended.push(one.pid);
      }
      return said;
    };
    /** A process as its own file says it now, its parent among it: what the next count goes by. */
    const keep = (one: ListedProcess, said: string): ListedProcess => {
      const now = { ...one, ...linuxTimes(said) };
      there.set(one.pid, now);
      return now;
    };
    for (const one of order) {
      const said = await fileOf(one);
      if (said !== undefined) {
        keep(one, said);
      }
    }
    for (let spare = SPARE_READS; ended.length > 0 && spare > 0; ) {
      // Every listed process above one that ended, up the line the listing said.
      const again = new Set<number>();
      for (const pid of ended) {
        const walked = new Set([pid]);
        for (let at = above.get(pid); at !== undefined && !walked.has(at); at = above.get(at)) {
          walked.add(at);
          again.add(at);
        }
      }
      ended = [];
      // From the top, so that each is read after all above it; and which of them were handed
      // something since their files were last read.
      const handed: number[] = [];
      for (const { pid } of order) {
        const was = there.get(pid);
        if (was === undefined || !again.has(pid) || spare <= 0) {
          continue;
        }
        spare -= 1;
        const said = await fileOf(was);
        const now = said === undefined ? undefined : keep(was, said);
        if (now !== undefined && (was.ended === undefined || (now.ended ?? 0) > was.ended)) {
          handed.push(pid);
        }
      }
      // All that is under one of those, or under one gone by now, the nearest first: looked
      // for, and its times left as they were read, before those of the one above that was
      // handed something. Who it is under is taken as its file says it now, which the next
      // count goes by: its parent may be what ended. What was just read again was read after
      // whatever is above it.
      const under = [...handed, ...ended].flatMap((pid) => started.get(pid) ?? []);
      const seen = new Set<number>();
      for (let at = 0; at < under.length; at += 1) {
        const one = under[at];
        if (one === undefined || seen.has(one.pid)) {
          continue;
        }
        seen.add(one.pid);
        under.push(...(started.get(one.pid) ?? []));
        const was = there.get(one.pid);
        if (was !== undefined && !again.has(one.pid) && spare > 0) {
          spare -= 1;
          const said = await fileOf(was);
          const parent = said === undefined ? undefined : linuxTimes(said)?.parent;
          if (parent !== undefined) {
            there.set(one.pid, { ...was, parent });
          }
        }
      }
    }
    return [...there.values()];
  };
  /**
   * A Mac's listing with what each process says of its own time and of what it was handed;
   * nothing where the system does not say it. One that said it the time before was late, as a
   * machine pressed for memory is, and is asked again at the next look; one that did not then
   * either is not asked for an hour's looks: a program that is refused, or runs to the end of
   * its time, is not begun at every turn.
   */
  const told = async (listed: readonly ListedProcess[]): Promise<ListedProcess[] | undefined> => {
    if (untold > 0) {
      return undefined;
    }
    const pids = fromTheTop(listed).order.map((one) => one.pid);
    const out = await machine.run("/usr/bin/osascript", macTimesAsked(pids));
    const said = out === undefined ? undefined : withMacTimes(listed, out, machine.pid);
    untold = said !== undefined ? 0 : answers ? 1 : MAC_TIMES_LOOKS;
    answers = said !== undefined;
    return said;
  };
  const take = async (
    uid: number,
    at: number,
    from: CoreTimes | undefined,
  ): Promise<Taken | undefined> => {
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
    const mac = linux ? undefined : await told(own);
    const listed = linux ? await exact([...own, ...started]) : (mac ?? own);
    const done = machine.now();
    const till = machine.times();
    return { at, done, listed, said: own, read, told: mac !== undefined, from, till };
  };
  /** A listing, and what the cores' time was when it began, where whoever asks has it already. */
  const list = async (from = machine.times()): Promise<Taken | undefined> => {
    if (!unix || machine.uid === undefined) {
      return undefined;
    }
    const taken = await take(machine.uid, machine.now(), from);
    // One that did not read at all costs what the longest does, and more where its program
    // ran to the end of its time: a system whose `ps` knows neither form, or a machine too
    // pressed to answer, is asked seldom and not at every turn.
    const turns = Math.ceil((taken?.read ?? MAX_LISTING_LINES) / WORK_TURN_PROCESSES);
    pause = Math.max(turns, taken?.told === true ? WORK_MAC_TURNS : 1) - 1;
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
      // listed comes with it: no stretch is said to hold more than the machine's cores did in
      // it, whoever's work that was, nor more than they could, which is all there is to go by
      // where the runtime does not say what they did.
      const cores = machine.cores();
      const could =
        Number.isFinite(cores) && cores > 0
          ? (Math.max(seen.done, seen.at) - before.at) * cores
          : Number.POSITIVE_INFINITY;
      const most = Math.min(could, spentBetween(before.from, seen.till)?.busy ?? could);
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
   * machine of many is listed less often and never kept at work by its listings; and none for
   * four turns after one of a Mac's that said what ended between.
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
      alone(list(due).then((seen) => (seen === undefined ? undefined : count(seen))));
    }
  };
  return async () => {
    await under;
    untold = Math.max(0, untold - 1);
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
