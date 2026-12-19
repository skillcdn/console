// What a runner measures of its machine (ADR-0293, ADR-0298): its OS account's share, the
// processes of the account with their memory and their work together, and the machine as a
// whole, its cores and the work they did, its load, its memory and what of it is free to use,
// and the swap in use. Measured a few
// minutes apart and never in the way of a turn; said with the heartbeat, so that the account,
// its supervisors and an administrator read it where they read the runner; and where a process
// of the account's has run for more than a day outside the runner's own tree, said once to the
// agent, by the program's name and its size. Nothing is ended by the runner, and the console
// raises nothing for a figure.
//
// What a system prints is read as text someone else wrote: bounded, a line at a time, and a
// line that does not read is let go. A process is known by its program's name alone, never by
// the words it was started with, which hold what nobody else is to read.

import { MAX_RUNNER_LASTING, MAX_RUNNER_PROGRAM_LENGTH } from "../limits.js";

/** How long a runner waits between two looks at its machine. */
export const LOAD_EVERY_MS = 5 * 60_000;
/** How long after it started a runner first looks: once its first heartbeats are out. */
export const LOAD_FIRST_MS = 30_000;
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

/**
 * The processes of a listing as `ps -o pid=,ppid=,rss=,etime=,time=,comm=` prints them: a line
 * each, the program last, since a path holds spaces. A line that does not read is let go.
 */
export function listedProcesses(out: string): ListedProcess[] {
  const listed: ListedProcess[] = [];
  for (const line of out.slice(0, MAX_LISTING_BYTES).split("\n", MAX_LISTING_LINES)) {
    const read =
      /^\s*(\d{1,10})\s+(\d{1,10})\s+(\d{1,12})\s+(\S{1,24})\s+(\S{1,24})\s+(.{1,4096})$/.exec(
        line.trimEnd(),
      );
    if (read === null) {
      continue;
    }
    const [, pid = "", parent = "", kilobytes = "", elapsed = "", worked = "", program = ""] = read;
    listed.push({
      pid: Number(pid),
      parent: Number(parent),
      memory: Number(kilobytes) * 1024,
      elapsed: listedTime(elapsed),
      worked: listedTime(worked),
      program,
    });
  }
  return listed;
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
 * The work the account's processes did between two looks, in hundredths of one core: the
 * processor time each used since, of those that were there at both, over the time between.
 * Nothing where there was no look before, or no time between.
 */
export function workedBetween(
  before: { readonly at: number; readonly listed: readonly ListedProcess[] } | undefined,
  now: { readonly at: number; readonly listed: readonly ListedProcess[] },
): number | null {
  if (before === undefined || now.at - before.at < 1000) {
    return null;
  }
  const was = new Map(before.listed.map((one) => [one.pid, one]));
  let worked = 0;
  for (const one of now.listed) {
    const earlier = was.get(one.pid);
    if (
      earlier?.worked === undefined ||
      one.worked === undefined ||
      // A number given to another process since: it has used less than the one before it.
      one.worked < earlier.worked
    ) {
      continue;
    }
    worked += one.worked - earlier.worked;
  }
  return Math.round((worked / (now.at - before.at)) * 100);
}

/** The time a machine's cores spent since it started, all of them together, in milliseconds: at work, and idle. */
export interface CoreTimes {
  readonly busy: number;
  readonly idle: number;
}

/**
 * The work a machine's cores did between two looks, in hundredths of one core, as an account's
 * is said: the share of their time they were at work, of as many cores as the machine has.
 * Nothing where there was no look before, where no time passed, or where a count ran backwards.
 */
export function busyBetween(
  before: CoreTimes | undefined,
  now: CoreTimes | undefined,
  cores: number | null,
): number | null {
  if (before === undefined || now === undefined || cores === null) {
    return null;
  }
  const busy = now.busy - before.busy;
  const idle = now.idle - before.idle;
  if (!(busy >= 0) || !(idle >= 0) || busy + idle <= 0) {
    return null;
  }
  return Math.round((busy / (busy + idle)) * cores * 100);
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
    ? `A process of your OS account has run for more than a day outside your session: ${list}. End it where you no longer use it; console agent me says what your account holds on this machine.`
    : `${fresh.length} processes of your OS account have run for more than a day outside your session: ${list}${rest}. End those you no longer use; console agent me says what your account holds on this machine.`;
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
