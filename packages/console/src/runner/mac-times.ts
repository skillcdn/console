// What a Mac says of its processes' times (ADR-0349): each one's own, that of its children that
// ended and were waited for, and when it started, which no listing there says. The system hands
// them out by a function of its own, `proc_pid_rusage`, to whoever runs under the same account,
// and `osascript`, which every Mac has, calls it for a script. The script only copies what the
// system wrote; it is read here, as text someone else wrote.

import { type ListedProcess, MAX_LISTING_BYTES } from "./load.js";

/** The length of `struct rusage_info_v2` in bytes: which program it is in 16, then 18 counts of 8. */
const USAGE_BYTES = 160;
/** Where the counts that are read stand in it (`bsd/sys/resource.h` of the system's kernel). */
const USAGE = { user: 16, system: 24, started: 80, endedUser: 96, endedSystem: 104 };

/**
 * Prints how long a tick of the system's clock is, then a line for each process it is handed:
 * its number and what the system wrote of it, in base64, or `-` where it says nothing, as of one
 * that is gone. Handed each process before those it started, it says the times of one moment:
 * a child that is there was not yet in what its parent was handed, whose times were read before.
 * Where one was gone, its time went to one above it that may have been read already, so those
 * that are there are read again, until none more is gone or for the fourth time.
 */
export const MAC_TIMES_SCRIPT = `
ObjC.import("Foundation");
ObjC.bindFunction("mach_timebase_info", ["int", ["void *"]]);
ObjC.bindFunction("proc_pid_rusage", ["int", ["int", "int", "void *"]]);
function run(pids) {
  const written = (length, ask) => {
    const data = $.NSMutableData.dataWithLength(length);
    return ask(data.mutableBytes) === 0 ? ObjC.unwrap(data.base64EncodedStringWithOptions(0)) : "-";
  };
  const base = written(8, (at) => $.mach_timebase_info(at));
  const said = {};
  let there = pids;
  for (let pass = 0; pass < 4; pass += 1) {
    for (const pid of there) {
      said[pid] = written(${USAGE_BYTES}, (at) => $.proc_pid_rusage(Number(pid), 2, at));
    }
    const left = there.filter((pid) => said[pid] !== "-");
    if (left.length === there.length) break;
    there = left;
  }
  return [base, ...pids.map((pid) => pid + " " + said[pid])].join("\\n");
}`;

/** What `osascript` is run with for the times of these processes, each before those it started. */
export const macTimesAsked = (pids: readonly number[]): string[] => [
  "-l",
  "JavaScript",
  "-e",
  MAC_TIMES_SCRIPT,
  ...pids.map(String),
];

/** A process's own time and its ended children's, in milliseconds, and when it started, in the system's ticks. */
export interface MacTimes {
  readonly worked: number;
  readonly ended: number;
  readonly started: number;
}

/** So many bytes, written in base64; nothing where the text is anything else. */
function bytesOf(text: string, length: number): DataView | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    return undefined;
  }
  const bytes = Uint8Array.from(Buffer.from(text, "base64"));
  return bytes.length === length ? new DataView(bytes.buffer) : undefined;
}

/**
 * What the script's answer says of each process, by its number: its times, or `null` where the
 * system said nothing of it. A line that does not read is let go. Nothing at all where the
 * length of a tick does not read, which is 125/3 ns on Apple's chips and 1 ns on Intel's, or
 * where the answer is longer than is read.
 */
export function macTimes(out: string): ReadonlyMap<number, MacTimes | null> | undefined {
  if (out.length > MAX_LISTING_BYTES) {
    return undefined;
  }
  const [first = "", ...lines] = out.split("\n");
  const base = bytesOf(first, 8);
  const [numer, denom] = [base?.getUint32(0, true) ?? 0, base?.getUint32(4, true) ?? 0];
  if (numer === 0 || denom === 0) {
    return undefined;
  }
  const said = new Map<number, MacTimes | null>();
  for (const line of lines) {
    const [, pid, what = ""] = /^(\d{1,10}) (\S{1,256})$/.exec(line) ?? [];
    const usage = bytesOf(what, USAGE_BYTES);
    const count = (at: number): number => Number(usage?.getBigUint64(at, true));
    const ms = (user: number, system: number): number =>
      ((count(user) + count(system)) * numer) / denom / 1_000_000;
    if (pid !== undefined && usage !== undefined) {
      said.set(Number(pid), {
        worked: ms(USAGE.user, USAGE.system),
        ended: ms(USAGE.endedUser, USAGE.endedSystem),
        started: count(USAGE.started),
      });
    } else if (pid !== undefined && what === "-") {
      said.set(Number(pid), null);
    }
  }
  return said;
}

/**
 * A Mac's listing with the times each process says of itself, less those the system says nothing
 * of: one that is gone was waited for, and one that runs as another account, as `sudo` does, is
 * counted at its end by whoever waits for it. One the answer does not name stays as it was listed.
 *
 * Nothing where the answer is none to go by. The runner itself is always there and its own
 * account's: a system that does not say it says nothing of the others either. And together the
 * processes used no less than the listing said a moment before: a program made for Intel's chips
 * is told on Apple's that a tick is 1 ns, and is handed the chip's own, a fortieth as many.
 */
export function withMacTimes(
  listed: readonly ListedProcess[],
  out: string,
  runner: number,
): ListedProcess[] | undefined {
  const times = macTimes(out);
  if (!times?.get(runner)) {
    return undefined;
  }
  const there: ListedProcess[] = [];
  let before = 0;
  let now = 0;
  for (const one of listed) {
    const said = times.get(one.pid);
    if (said === null) {
      continue;
    }
    there.push({ ...one, ...said });
    before += said === undefined ? 0 : (one.worked ?? 0);
    now += said?.worked ?? 0;
  }
  // Half of it: the listing rounds, and says each time to the hundredth of a second at best.
  return now < before / 2 ? undefined : there;
}
