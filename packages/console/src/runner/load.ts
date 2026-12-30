// What a runner measures of its machine (ADR-0293, ADR-0298): its OS account's share, the
// processes of the account with their memory and their work together, and the machine as a
// whole, its cores and the work they did, its load, its memory and what of it is free to use,
// and the swap in use. Measured a few
// minutes apart and never in the way of a turn, the account's processes listed every few
// seconds between, for their work alone (ADR-0349), since most of what an agent starts begins
// and ends between two looks; said with the heartbeat, so that the account,
// its supervisors and an administrator read it where they read the runner; and where a process
// of the account's has run for more than a day outside the runner's own tree, said once to the
// agent, by the program's name and its size. Nothing is ended by the runner, and the console
// raises nothing for a figure.
//
// What a system prints is read as text someone else wrote: bounded, a line at a time, and a
// line that does not read is let go. A process is known by its program's name alone, never by
// the words it was started with, which hold what nobody else is to read.

import { lineToRun } from "../cli/to-run.js";
import { MAX_RUNNER_LASTING, MAX_RUNNER_PROGRAM_LENGTH } from "../limits.js";

/** How long a runner waits between two looks at its machine. */
export const LOAD_EVERY_MS = 5 * 60_000;
/** How long after it started a runner first looks: once its first heartbeats are out. */
export const LOAD_FIRST_MS = 30_000;
/** How long apart a runner lists its account's processes between two looks, for their work alone (ADR-0349). */
export const WORK_EVERY_MS = 2_000;
/**
 * The work of all the machine's cores together, in cores, under which they are at rest: no
 * listing is taken between two looks for less, since there is no work to find whose it is.
 */
export const WORK_REST_CORES = 0.25;
/**
 * How many processes a listing reads for each turn of its timer, every `WORK_EVERY_MS`, that
 * passes before the next between two looks (ADR-0349). A listing costs its machine about a
 * twentieth of a millisecond of one core for each process the system has to read for it, as
 * measured on Linux, so one of a machine with many is taken less often: the listings of an
 * account take about a hundredth of one core while the cores are at work, however many
 * processes there are, and those of the accounts on a machine never keep its cores from
 * resting.
 */
export const WORK_TURN_PROCESSES = 250;
/**
 * How many turns of the timer there are from one listing to the next on a Mac whose processes
 * say what they were handed by their ended children (ADR-0349): what ended between two listings
 * is in the next then, and one costs about ten times what it does without, some 30 ms of one
 * core for one reading of eighty processes as measured on one, and there are two as a rule.
 */
export const WORK_MAC_TURNS = 5;
/** How many looks go by before a Mac that did not say its processes' times twice in a row is asked again: an hour's. */
export const MAC_TIMES_LOOKS = 12;
/** How far off a listing may say how long a process has run: it says so in whole seconds. */
const ELAPSED_SLACK_MS = 2_000;
/** The clock ticks a second has in what Linux says of a process's time (`USER_HZ`). */
const LINUX_TICK_MS = 10;
/** The most one program of a look is given to answer. */
export const LOAD_LOOK_MS = 5_000;
/** How long a process has run before it is one that lasts. */
export const LASTING_AFTER_MS = 24 * 60 * 60_000;
/** The memory a lasting process holds before it is spoken of: what is smaller is the system's own housekeeping, as a rule. */
export const LASTING_FLOOR_BYTES = 64 * 1024 * 1024;
/** How many lasting processes the heartbeat names, the largest first: what a page lists. */
export const MAX_LASTING_SAID = MAX_RUNNER_LASTING;
/** How many of them a line names, the agent's note and the command's: a line is read whole. */
export const MAX_LASTING_NAMED = 5;
/** How many processes a runner keeps as said to its agent. */
export const MAX_LASTING_TOLD = 64;
/** The most of a listing that is read, and the most lines of it. */
export const MAX_LISTING_BYTES = 1024 * 1024;
export const MAX_LISTING_LINES = 5000;
/** The most a program's name is, as it is said on. */
export const MAX_PROGRAM_NAME = MAX_RUNNER_PROGRAM_LENGTH;

/** A process as a listing says it. */
export interface ListedProcess {
  readonly pid: number;
  readonly parent: number;
  /** The memory it holds, in bytes. */
  readonly memory: number;
  /** How long it has run, in milliseconds; nothing where the listing does not say. */
  readonly elapsed: number | undefined;
  /** The processor time it has used since it started, in milliseconds; nothing where the listing does not say. */
  readonly worked: number | undefined;
  /** Its program as the system names it: a path on a Mac, a short name on Linux. */
  readonly program: string;
  /**
   * The processor time of the children it waited for once they had ended, theirs and what they
   * had waited for in turn, in milliseconds (ADR-0349); nothing where the system does not say.
   */
  readonly ended?: number | undefined;
  /** When it started, in a count of the system's own that stays as it is for the process; nothing where the system does not say. */
  readonly started?: number | undefined;
}

/** The processes of an account as one listing said them, and when it was taken. */
export interface Listing {
  readonly at: number;
  readonly listed: readonly ListedProcess[];
}

/** A process that lasts, as it is said on: its program's name, the memory it holds, and for how many whole days it has run. */
export interface LastingProcess {
  readonly name: string;
  readonly memory: number;
  readonly days: number;
}

/** A lasting process as the runner knows it apart from another: its number and when it started. */
export interface LastingSeen extends LastingProcess {
  readonly pid: number;
  /** When it started, in milliseconds since the epoch, as near as the listing says. */
  readonly started: number;
}

/** What a runner says of its machine with its heartbeat; each figure `null` where the system gives none. */
export interface RunnerLoad {
  /** When it was measured. */
  readonly at: string;
  /** The OS account's share: every process of the account, the runner's own among them. */
  readonly account: {
    readonly processes: number | null;
    /** The memory they hold together, in bytes. */
    readonly memory: number | null;
    /** The work they did since the look before, in hundredths of one core. */
    readonly cpu: number | null;
    /** The processes that last, outside the runner's own tree: how many, their memory together, and the largest by name. */
    readonly lasting: {
      readonly count: number;
      readonly memory: number;
      readonly named: LastingProcess[];
    } | null;
  };
  /** The machine as a whole, every account's work on it. */
  readonly machine: {
    readonly cores: number | null;
    /** The work its cores did since the look before, in hundredths of one core. */
    readonly cpu: number | null;
    /** The load of the last minute, as the system averages it. */
    readonly load: number | null;
    /** The memory there is, and what of it is free to use, in bytes. */
    readonly memory: number | null;
    readonly free: number | null;
    /** The swap in use, in bytes. */
    readonly swap: number | null;
  };
}

/** A length of time as a listing writes it, `[[dd-]hh:]mm:ss` with a fraction of a second or none, in milliseconds. */
export function listedTime(text: string): number | undefined {
  const read = /^(?:(\d{1,5})-)?(?:(\d{1,7}):)?(\d{1,7}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(text);
  if (read === null) {
    return undefined;
  }
  const [, days = "0", hours = "0", minutes = "0", seconds = "0", part = ""] = read;
  const ms =
    ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60_000 +
    Number(seconds) * 1000 +
    Math.round(Number(`0.${part === "" ? "0" : part}`) * 1000);
  return Number.isSafeInteger(ms) ? ms : undefined;
}

/** The number of the system's own account, under whose first process every other's hang. */
const ROOT = 0;
/** The number of a system's first process, which takes over what is left without a parent. */
const FIRST = 1;
/** A Linux kernel's own process, which nobody started and all of its threads hang under. */
const KERNEL = { pid: 2, program: "kthreadd" };

/**
 * The number of the process above one, which what it leaves behind goes on to: its parent, and
 * the system's first process for one whose parent is none there. That is a process let into a
 * container from outside it, as a command run in one that is up: whoever started it is no
 * process of the container's, and its own children are the first process's once it ended.
 * The kernel's own process has no parent either, and is under nothing.
 */
export const aboveOf = (one: Pick<ListedProcess, "pid" | "parent" | "program">): number =>
  one.parent === 0 &&
  one.pid !== FIRST &&
  !(one.pid === KERNEL.pid && one.program === KERNEL.program)
    ? FIRST
    : one.parent;

/** What a listing says of each process, the program last, since a path holds spaces. */
export const LISTED = "pid=,ppid=,rss=,etime=,time=,comm=";

/** A line of a listing, after whatever stands before the process's number. */
const LISTED_LINE =
  /^(\d{1,10})\s+(\d{1,10})\s+(\d{1,12})\s+(\S{1,24})\s+(\S{1,24})\s+(.{1,4096})$/;

function listedLine(line: string): ListedProcess | undefined {
  const read = LISTED_LINE.exec(line);
  if (read === null) {
    return undefined;
  }
  const [, pid = "", parent = "", kilobytes = "", elapsed = "", worked = "", program = ""] = read;
  return {
    pid: Number(pid),
    parent: Number(parent),
    memory: Number(kilobytes) * 1024,
    elapsed: listedTime(elapsed),
    worked: listedTime(worked),
    program,
  };
}

/**
 * The processes of a listing as `ps -o pid=,ppid=,rss=,etime=,time=,comm=` prints them: a line
 * each, the program last, since a path holds spaces. A line that does not read is let go.
 */
export function listedProcesses(out: string): ListedProcess[] {
  const listed: ListedProcess[] = [];
  for (const line of out.slice(0, MAX_LISTING_BYTES).split("\n", MAX_LISTING_LINES)) {
    const one = listedLine(line.trim());
    if (one !== undefined) {
      listed.push(one);
    }
  }
  return listed;
}

/**
 * An account's part of a listing of every process of a machine, as
 * `ps -e -o ruid=,pid=,ppid=,rss=,etime=,time=,comm=` prints it (ADR-0349): the account's own,
 * and those under another account of the system that one of its own started, or that such a
 * one started in turn, as what `sudo` runs. Those are followed for their work alone, which is
 * the account's doing and would otherwise be handed to it whole at their end; nothing else is
 * said of them, and nothing at all of any other process.
 *
 * The system's own account, root, follows nothing: the first process of a machine is root's
 * and every account's processes hang under it, so all of them would read as root's doing.
 * Another account's work is counted at its end where a process of root's waited for it, as
 * for a login, a scheduled job or a service: whole, up to what the machine's cores did then.
 *
 * Nothing where the listing is longer than is read: cut, it would say of processes that are
 * there that they ended. `all` is how many processes the machine had.
 */
export function listedOfAccount(
  out: string,
  uid: number,
):
  | { readonly own: ListedProcess[]; readonly started: ListedProcess[]; readonly all: number }
  | undefined {
  if (out.length > MAX_LISTING_BYTES) {
    return undefined;
  }
  const lines = out.split("\n", MAX_LISTING_LINES + 2);
  if (lines.length > MAX_LISTING_LINES + 1) {
    return undefined;
  }
  const all = new Map<number, { readonly owner: number; readonly one: ListedProcess }>();
  for (const line of lines) {
    const read = /^(\d{1,10})\s+(.+)$/.exec(line.trim());
    const one = read === null ? undefined : listedLine(read[2] ?? "");
    if (read !== null && one !== undefined) {
      all.set(one.pid, { owner: Number(read[1]), one });
    }
  }
  /** Whether one of the account's own is above a process, by its number: found once for each. */
  const under = new Map<number, boolean>();
  const below = (pid: number): boolean => {
    // Up from parent to parent, to one of the account's, to one nothing lists, or to one this
    // walk passed already: parents in a ring, which a listing may say and no system makes.
    const walked = new Set<number>();
    let found = false;
    for (let at = pid; !walked.has(at); ) {
      const known = under.get(at);
      const it = all.get(at);
      if (known !== undefined || it === undefined || it.owner === uid) {
        found = known ?? it !== undefined;
        break;
      }
      walked.add(at);
      at = it.one.parent;
    }
    for (const one of walked) {
      under.set(one, found);
    }
    return found;
  };
  const own: ListedProcess[] = [];
  const started: ListedProcess[] = [];
  for (const { owner, one } of all.values()) {
    if (owner === uid) {
      own.push(one);
    } else if (uid !== ROOT && below(one.pid)) {
      started.push(one);
    }
  }
  return { own, started, all: all.size };
}

/**
 * A program's name as it is said on: the last part of its path, cut, in the letters every line
 * carries. A sign beyond them stands as a question mark: the console refuses a heartbeat whole
 * for one name that holds what hides, and a name is not worth the account's heartbeat.
 */
export function programName(program: string): string {
  const last = program.split("/").at(-1) ?? program;
  const plain = [...last]
    .slice(0, MAX_PROGRAM_NAME)
    .map((sign) => {
      const point = sign.codePointAt(0) ?? 0;
      return point >= 0x20 && point < 0x7f ? sign : "?";
    })
    .join("")
    .trim();
  return plain.length === 0 ? "?" : plain;
}

/** Where a Mac keeps the system's own programs, which run in every account for as long as the machine does. */
const SYSTEM_OWN = ["/System/", "/usr/libexec/", "/usr/sbin/", "/sbin/", "/Library/Apple/"];

/**
 * The processes that last (ADR-0293): those that have run for more than a day, hold more than a
 * floor of memory, are not the runner, nor started by it or by what it started, and are not the
 * system's own. The largest first.
 */
export function lastingOf(
  listed: readonly ListedProcess[],
  runner: number,
  now: number,
): LastingSeen[] {
  const children = new Map<number, number[]>();
  for (const one of listed) {
    children.set(one.parent, [...(children.get(one.parent) ?? []), one.pid]);
  }
  const own = new Set<number>([runner]);
  const walk = [runner];
  for (let next = walk.pop(); next !== undefined; next = walk.pop()) {
    for (const child of children.get(next) ?? []) {
      if (!own.has(child)) {
        own.add(child);
        walk.push(child);
      }
    }
  }
  return listed
    .filter(
      (one) =>
        !own.has(one.pid) &&
        one.elapsed !== undefined &&
        one.elapsed >= LASTING_AFTER_MS &&
        one.memory >= LASTING_FLOOR_BYTES &&
        !SYSTEM_OWN.some((folder) => one.program.startsWith(folder)),
    )
    .map((one) => ({
      pid: one.pid,
      started: now - (one.elapsed ?? 0),
      name: programName(one.program),
      memory: one.memory,
      days: Math.floor((one.elapsed ?? 0) / LASTING_AFTER_MS),
    }))
    .sort((one, other) => other.memory - one.memory || one.pid - other.pid);
}

/**
 * What Linux says of a process in its own file (`/proc/<pid>/stat`): who started it, or took
 * it over since, which is who is handed its time when it ends; and its time in milliseconds,
 * what it used itself, what the children it waited for had used by their end, and when it
 * started, in the system's own ticks since it booted. The program's name stands between
 * brackets and may hold anything, a bracket among it, so the figures are read from after the
 * last one. A file that does not say every one of them is let go whole.
 */
export function linuxTimes(text: string):
  | {
      readonly parent: number;
      readonly worked: number;
      readonly ended: number;
      readonly started: number;
    }
  | undefined {
  const head = text.slice(0, 4096);
  const fields = head.slice(head.lastIndexOf(") ") + 2).split(" ");
  // After the state: the parent, four of its group and its terminal, the flags, four counts of
  // faults, then the times, its own and its children's, in the user's and the system's part each.
  const [user, system, endedUser, endedSystem] = fields
    .slice(11, 15)
    .map((field) => (/^\d{1,15}$/.test(field) ? Number(field) : Number.NaN));
  const started = /^\d{1,15}$/.test(fields[19] ?? "") ? Number(fields[19]) : Number.NaN;
  const parent = /^\d{1,10}$/.test(fields[1] ?? "") ? Number(fields[1]) : Number.NaN;
  const worked = ((user ?? Number.NaN) + (system ?? Number.NaN)) * LINUX_TICK_MS;
  const ended = ((endedUser ?? Number.NaN) + (endedSystem ?? Number.NaN)) * LINUX_TICK_MS;
  return Number.isSafeInteger(worked) &&
    Number.isSafeInteger(ended) &&
    !Number.isNaN(started) &&
    !Number.isNaN(parent)
    ? { parent, worked, ended, started }
    : undefined;
}

/**
 * Whether a process of a later listing is the one that held its number in the listing before.
 * One that has run for longer than the time between was there before, and a number is one
 * process's at a time; one that has run for less began since, under a number given again.
 */
function stayed(earlier: ListedProcess, later: ListedProcess, between: number): boolean {
  if (earlier.started !== undefined && later.started !== undefined) {
    return earlier.started === later.started;
  }
  if (later.elapsed !== undefined && Math.abs(later.elapsed - between) > ELAPSED_SLACK_MS) {
    return later.elapsed > between;
  }
  // Begun about when the listing before was taken, or for a time that did not read: another
  // process has used less than the one before it.
  return (
    earlier.worked === undefined || later.worked === undefined || later.worked >= earlier.worked
  );
}

/**
 * The processor time an account's processes used between two listings, in milliseconds
 * (ADR-0349): what each that is in both used since, all of what one that began since has used,
 * and, where the system says what a process's ended children had used, what ended since used
 * after it was last listed. That last part is what the processes that stayed were handed by
 * children they waited for, less what those children had used at the listing before; one that
 * nothing listed waited for, as one the system's first process took over, hands its time to
 * nobody here, and is left out of both. Where such a one ended in the same stretch as its
 * parent, nothing says that the parent did not wait for it: what it had used before is taken
 * off what the others were handed, and the stretch says less than was done, never more. Where
 * nothing says what ended children used, as on a Mac that does not answer (`mac-times.ts`),
 * the time a process used after it was last listed is not counted: that of its last two
 * seconds as a rule, on every core it worked on, and of more where the listing before was
 * longer ago.
 *
 * What a process was handed is the whole life of each child it waited for, and whatever of
 * that was never listed, of a child under another account or of one before the count began,
 * comes with it: whoever counts bounds a stretch by what the machine's cores did in it.
 *
 * One that is listed for the first time and began before the listing before it is counted
 * from this listing on: what it used before is nobody's to say here, as of a process that
 * came into the account from another.
 */
export function workedBetween(before: Listing, now: Listing): number {
  const between = now.at - before.at;
  if (!(between > 0)) {
    return 0;
  }
  const was = new Map(before.listed.map((one) => [one.pid, one]));
  const there = new Set<number>();
  let own = 0;
  let handed = 0;
  for (const one of now.listed) {
    const earlier = was.get(one.pid);
    if (earlier !== undefined && stayed(earlier, one, between)) {
      there.add(one.pid);
      if (one.worked !== undefined && earlier.worked !== undefined) {
        own += Math.max(0, one.worked - earlier.worked);
      }
      if (one.ended !== undefined && earlier.ended !== undefined) {
        handed += Math.max(0, one.ended - earlier.ended);
      }
    } else if (one.elapsed !== undefined && one.elapsed <= between + ELAPSED_SLACK_MS) {
      own += one.worked ?? 0;
      handed += one.ended ?? 0;
    }
  }
  // What ended since was counted up to the listing before, and is in what was handed on whole.
  let counted = 0;
  for (const one of before.listed) {
    // One let in from outside is waited for there, and hands its time to nobody here.
    if (there.has(one.pid) || one.parent === 0) {
      continue;
    }
    // Handed up from parent to parent, as each ended, to the first that is still there.
    let above = was.get(one.parent);
    for (let steps = 0; above !== undefined && !there.has(above.pid) && steps < 64; steps += 1) {
      above = was.get(aboveOf(above));
    }
    if (above !== undefined && there.has(above.pid)) {
      counted += (one.worked ?? 0) + (one.ended ?? 0);
    }
  }
  return own + Math.max(0, handed - counted);
}

/** The time a machine's cores spent since it started, all of them together, in milliseconds: at work, and idle. */
export interface CoreTimes {
  readonly busy: number;
  readonly idle: number;
}

/**
 * The time the cores of a Linux machine spent, by the system's own count of it: the first line
 * of `/proc/stat`, all of them together. Idle is what they were idle or waited for a disk, and
 * at work is everything else, so that nothing the system names is left out: the runtime does
 * not say what the kernel did for the network, which many a system counts as the work of the
 * process it was done under. Nothing where the file does not say it.
 */
export function linuxCores(text: string): CoreTimes | undefined {
  const line = /^cpu +(\d{1,15}(?: +\d{1,15}){3,9})\s*\n/.exec(text.slice(0, 4096))?.[1];
  if (line === undefined) {
    return undefined;
  }
  // Its programs, those that give way, the kernel, idle, waiting for a disk, and four more; what
  // follows is the time of machines it runs itself, which is in the first two already.
  const spent = line.split(/ +/, 8).map((field) => Number(field) * LINUX_TICK_MS);
  const idle = (spent[3] ?? 0) + (spent[4] ?? 0);
  return { busy: spent.reduce((sum, part) => sum + part, 0) - idle, idle };
}

/**
 * The time a machine's cores spent between two moments, at work and idle. Nothing where either
 * moment gave none, where no time passed, or where a count ran backwards: a count that stands
 * still is of a system that shows none of it.
 */
export function spentBetween(
  before: CoreTimes | undefined,
  now: CoreTimes | undefined,
): CoreTimes | undefined {
  if (before === undefined || now === undefined) {
    return undefined;
  }
  const busy = now.busy - before.busy;
  const idle = now.idle - before.idle;
  return busy >= 0 && idle >= 0 && busy + idle > 0 ? { busy, idle } : undefined;
}

/**
 * The work a machine's cores did between two looks, in hundredths of one core, as an account's
 * is said: the share of their time they were at work, of as many cores as the machine has.
 * Nothing where nothing says what they spent between the two.
 */
export function busyBetween(
  before: CoreTimes | undefined,
  now: CoreTimes | undefined,
  cores: number | null,
): number | null {
  const spent = spentBetween(before, now);
  return spent === undefined || cores === null
    ? null
    : Math.round((spent.busy / (spent.busy + spent.idle)) * cores * 100);
}

/** A count of kilobytes on a line of `/proc/meminfo`, in bytes. */
const meminfo = (text: string, name: string): number | undefined => {
  const read = new RegExp(`^${name}:\\s+(\\d{1,15}) kB$`, "m").exec(
    text.slice(0, MAX_LISTING_BYTES),
  );
  return read?.[1] === undefined ? undefined : Number(read[1]) * 1024;
};

/** What Linux says of its memory (`/proc/meminfo`): what is free to use, and the swap in use. */
export function linuxMemory(text: string): { free: number | null; swap: number | null } {
  const total = meminfo(text, "SwapTotal");
  const left = meminfo(text, "SwapFree");
  return {
    free: meminfo(text, "MemAvailable") ?? null,
    swap: total === undefined || left === undefined ? null : Math.max(0, total - left),
  };
}

/**
 * What of a Mac's memory is free to use, as `vm_stat` counts its pages: those that are free,
 * those that hold what a file holds, which the system lets go of without writing anything, and
 * those a program marked as its to lose. It is what the system's own monitor counts as neither
 * a program's memory, nor wired, nor compressed, and what the system itself goes by when it
 * says how pressed it is. A listing that does not say which pages a file backs is read as
 * before it did: the free, the inactive and the speculative ones.
 */
export function macFree(text: string): number | null {
  const head = text.slice(0, MAX_LISTING_BYTES);
  const size = /page size of (\d{1,9}) bytes/.exec(head)?.[1];
  const pages = (name: string): number | undefined => {
    const read = new RegExp(`^${name}:\\s+(\\d{1,15})\\.?$`, "m").exec(head)?.[1];
    return read === undefined ? undefined : Number(read);
  };
  const free = pages("Pages free");
  if (size === undefined || free === undefined) {
    return null;
  }
  const backed = pages("File-backed pages");
  if (backed !== undefined) {
    return (free + backed + (pages("Pages purgeable") ?? 0)) * Number(size);
  }
  const inactive = pages("Pages inactive");
  return inactive === undefined
    ? null
    : (free + inactive + (pages("Pages speculative") ?? 0)) * Number(size);
}

/** The swap a Mac has in use, as `sysctl -n vm.swapusage` says it (`used = 1024.00M`), in bytes. */
export function macSwap(text: string): number | null {
  const read = /used = (\d{1,12}(?:\.\d{1,3})?)([KMG])/.exec(text.slice(0, 4096));
  if (read?.[1] === undefined || read[2] === undefined) {
    return null;
  }
  const unit = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[read[2]] ?? 1;
  return Math.round(Number(read[1]) * unit);
}

/** A size as a line says it: whole megabytes below a gigabyte, one at the least for what is there at all, and gigabytes with one decimal above. */
export function sizeWords(bytes: number): string {
  const megabytes = bytes / 1024 ** 2;
  return megabytes < 1024
    ? `${bytes > 0 ? Math.max(1, Math.round(megabytes)) : 0} MB`
    : `${(megabytes / 1024).toFixed(1)} GB`;
}

/** For how long a process has run, as a line says it. */
const daysWords = (days: number): string => (days === 1 ? "1 day" : `${days} days`);

/**
 * What the agent is told, once for a process, when one of its account's has run for more than
 * a day outside its runner's own tree (ADR-0293): each by its program's name, its size and for
 * how long, the largest first and a few at the most, with how many more there are; and that
 * what is no longer used is ended. The runner ends nothing.
 */
export function lastingWords(fresh: readonly LastingProcess[]): string {
  const named = fresh.slice(0, MAX_LASTING_NAMED);
  const more = fresh.length - named.length;
  const list = named
    .map((one) => `${one.name} (${sizeWords(one.memory)}, ${daysWords(one.days)})`)
    .join(", ");
  const rest = more === 0 ? "" : `, and ${more} more`;
  return fresh.length === 1
    ? `A process of your OS account has run for more than a day outside your session: ${list}. End it where you no longer use it; ${lineToRun("console agent me")} says what your account holds on this machine.`
    : `${fresh.length} processes of your OS account have run for more than a day outside your session: ${list}${rest}. End those you no longer use; ${lineToRun("console agent me")} says what your account holds on this machine.`;
}

/** Whether a process is one that was said already: its number, started within two minutes of the one kept. */
export function wasTold(told: readonly string[], one: LastingSeen): boolean {
  return told.some((key) => {
    const [pid, started] = key.split(":");
    return Number(pid) === one.pid && Math.abs(Number(started) - one.started) < 2 * 60_000;
  });
}

/** A process as it is kept once it was said. */
export const toldKey = (one: LastingSeen): string => `${one.pid}:${one.started}`;

/** What a look at the machine found: what is said with the heartbeat, and the lasting processes as the runner tells them apart. */
export interface LoadLook {
  readonly load: RunnerLoad;
  readonly lasting: readonly LastingSeen[];
}
