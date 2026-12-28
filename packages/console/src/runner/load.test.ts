import { describe, expect, it } from "vitest";
import {
  busyBetween,
  LASTING_AFTER_MS,
  LASTING_FLOOR_BYTES,
  type LastingSeen,
  type Listing,
  lastingOf,
  lastingWords,
  linuxMemory,
  linuxTimes,
  listedProcesses,
  listedTime,
  MAX_LASTING_NAMED,
  MAX_LASTING_SAID,
  MAX_LISTING_LINES,
  MAX_PROGRAM_NAME,
  macFree,
  macSwap,
  programName,
  sizeWords,
  toldKey,
  WORK_EVERY_MS,
  wasTold,
  workedBetween,
} from "./load.js";
import { createLoadLook, type LoadMachine } from "./load-look.js";

const MB = 1024 * 1024;
const NOW = Date.parse("2026-12-19T09:00:00.000Z");

// A Mac's listing: the runner (700) with its product and what that started, a server left by a
// session that ended, which the launcher adopted, and the system's own in the account.
const MAC = [
  "  700     1  61440    02:10:05   0:12.40 /usr/local/bin/node",
  "  710   700 512000    02:10:00   4:01.07 /Users/mira/.local/bin/claude",
  "  722   710 204800  3-01:00:00  90:00.00 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "  431     1 409600 17-03:20:11 301:15.20 /usr/local/bin/node",
  "  455     1  20480 17-03:20:10   0:00.31 /bin/zsh",
  "  301     1 153600 30-00:00:00  12:00.00 /System/Library/CoreServices/Finder.app/Contents/MacOS/Finder",
  "  312     1  91000  1-00:00:01   0:10.00 /Users/mira/Library/Application Support/tool/bin/sync helper",
  "",
].join("\n");

describe("a listing of processes, read as text someone else wrote", () => {
  it("reads a length of time as a listing writes it, with days, hours and a fraction or none", () => {
    expect(listedTime("00:05")).toBe(5000);
    expect(listedTime("02:10:05")).toBe(7_805_000);
    expect(listedTime("17-03:20:11")).toBe(17 * 86_400_000 + 12_011_000);
    // A Mac writes the processor time in minutes that go past the hour, with hundredths.
    expect(listedTime("301:15.20")).toBe(301 * 60_000 + 15_200);
    expect(listedTime("0:00.31")).toBe(310);
    for (const not of ["", "5", "1:2:3:4", "aa:bb", "1-2", "-1:00", "99999999999999999:00:00"]) {
      expect(listedTime(not), not).toBeUndefined();
    }
  });

  it("reads a line for each process, the program last and whole, and lets go of a line that does not read", () => {
    const listed = listedProcesses(MAC);
    expect(listed).toHaveLength(7);
    expect(listed[0]).toEqual({
      pid: 700,
      parent: 1,
      memory: 61_440 * 1024,
      elapsed: 7_805_000,
      worked: 12_400,
      program: "/usr/local/bin/node",
    });
    // A path holds spaces: everything after the fifth column is the program.
    expect(listed[2]?.program).toBe("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    expect(
      listedProcesses(
        [
          "PID PPID RSS ELAPSED TIME COMM",
          "12 1 100 00:01",
          "x 1 100 00:01 0:00.00 sh",
          " 13 1 100 never 0:00.00 sh",
          "14 1 99999999999999999999 00:01 0:00.00 sh",
        ].join("\n"),
      ),
    ).toEqual([
      // A time that does not read leaves that one figure unsaid, and the line stands.
      { pid: 13, parent: 1, memory: 102_400, elapsed: undefined, worked: 0, program: "sh" },
    ]);
  });

  it("reads no more lines than its bound, however long the listing is", () => {
    const long = Array.from(
      { length: MAX_LISTING_LINES + 500 },
      (_, at) => `${at + 2} 1 10 00:01 0:00.00 sh`,
    );
    expect(listedProcesses(long.join("\n"))).toHaveLength(MAX_LISTING_LINES);
  });

  it("says a program by the last part of its path, on one line and cut, and never by what it holds that hides", () => {
    expect(programName("/usr/local/bin/node")).toBe("node");
    expect(programName("node")).toBe("node");
    expect(programName(`/opt/${"n".repeat(80)}`)).toHaveLength(MAX_PROGRAM_NAME);
    expect(
      programName(`/opt/no${String.fromCodePoint(0x1b)}[31mde${String.fromCodePoint(0x202e)}`),
    ).toBe("no?[31mde?");
    expect(programName("/opt/\uc11c\ubc84 helper")).toBe("?? helper");
    expect(programName("/opt/")).toBe("?");
  });
});

describe("the processes that last (ADR-0293)", () => {
  it("are those that ran for more than a day and hold memory, outside the runner's own tree, and not the system's own", () => {
    const lasting = lastingOf(listedProcesses(MAC), 700, NOW);
    // The server a session left behind, and a helper in the account's own folders; not the
    // runner, its product or the browser under it, however long they ran; not a shell that
    // holds next to nothing; not the system's own program.
    expect(lasting.map((one) => [one.pid, one.name, one.days])).toEqual([
      [431, "node", 17],
      [312, "sync helper", 1],
    ]);
    expect(lasting[0]?.memory).toBe(409_600 * 1024);
    expect(lasting[0]?.started).toBe(NOW - (17 * 86_400_000 + 12_011_000));
  });

  it("leaves out what has not run a day yet, what holds less than the floor, and what does not say how long it ran", () => {
    const one = (over: Partial<Parameters<typeof lastingOf>[0][number]>) => ({
      pid: 50,
      parent: 1,
      memory: LASTING_FLOOR_BYTES,
      elapsed: LASTING_AFTER_MS,
      worked: 0,
      program: "server",
      ...over,
    });
    expect(lastingOf([one({})], 700, NOW)).toHaveLength(1);
    expect(lastingOf([one({ elapsed: LASTING_AFTER_MS - 1 })], 700, NOW)).toEqual([]);
    expect(lastingOf([one({ memory: LASTING_FLOOR_BYTES - 1 })], 700, NOW)).toEqual([]);
    expect(lastingOf([one({ elapsed: undefined })], 700, NOW)).toEqual([]);
    // A listing whose processes name each other as parents ends all the same.
    expect(
      lastingOf([one({ pid: 700, parent: 701 }), one({ pid: 701, parent: 700 })], 700, NOW),
    ).toEqual([]);
  });

  it("is told apart by its number and when it started, so that it is said once", () => {
    const seen: LastingSeen = {
      pid: 431,
      started: NOW - 86_400_000,
      name: "node",
      memory: 1,
      days: 1,
    };
    const told = [toldKey(seen)];
    expect(wasTold(told, seen)).toBe(true);
    // The listing says how long to the second: a look later it started a moment apart.
    expect(wasTold(told, { ...seen, started: seen.started + 1500 })).toBe(true);
    // The same number given to another process since is another process.
    expect(wasTold(told, { ...seen, started: seen.started + 3_600_000 })).toBe(false);
    expect(wasTold(told, { ...seen, pid: 432 })).toBe(false);
    expect(wasTold(["not-a-key", ""], seen)).toBe(false);
  });

  it("is said to the agent by name, size and days, the largest first and a few at the most", () => {
    expect(lastingWords([{ name: "node", memory: 400 * MB, days: 17 }])).toBe(
      "A process of your OS account has run for more than a day outside your session: node (400 MB, 17 days). End it where you no longer use it; console agent me says what your account holds on this machine.",
    );
    const many = Array.from({ length: 7 }, (_, at) => ({
      name: `server-${at}`,
      memory: (1500 - at * 100) * MB,
      days: 1,
    }));
    expect(lastingWords(many)).toBe(
      "7 processes of your OS account have run for more than a day outside your session: server-0 (1.5 GB, 1 day), server-1 (1.4 GB, 1 day), server-2 (1.3 GB, 1 day), server-3 (1.2 GB, 1 day), server-4 (1.1 GB, 1 day), and 2 more. End those you no longer use; console agent me says what your account holds on this machine.",
    );
    expect(sizeWords(1)).toBe("1 MB");
    expect(sizeWords(1023 * MB)).toBe("1023 MB");
    expect(sizeWords(1024 * MB)).toBe("1.0 GB");
  });
});

describe("the work an account's processes did between two listings (ADR-0349)", () => {
  /** A process: its number, its parent's, for how long it has run and the time it has used, in seconds. */
  const one = (
    pid: number,
    parent: number,
    elapsed: number | undefined,
    worked: number | undefined,
    ended?: number,
  ) => ({
    pid,
    parent,
    memory: 0,
    elapsed: elapsed === undefined ? undefined : elapsed * 1000,
    worked: worked === undefined ? undefined : worked * 1000,
    program: "p",
    ...(ended === undefined ? {} : { ended: ended * 1000 }),
  });
  const MINUTE = 60_000;

  it("counts what each process in both used since, and all of what one that began since has used", () => {
    const before = { at: 0, listed: [one(1, 0, 100, 1), one(2, 1, 90, 0), one(3, 1, 80, 0.5)] };
    // A minute on: one worked half of it, one all of it on two cores, one is gone, and one
    // began twenty seconds ago and has used nine: the way before counted nothing of that one.
    const now = {
      at: MINUTE,
      listed: [one(1, 0, 160, 31), one(2, 1, 150, 120), one(4, 1, 20, 9)],
    };
    expect(workedBetween(before, now)).toBe(30_000 + 120_000 + 9000);
  });

  it("takes a number given again for the process that began since, and not for the one before it", () => {
    const before = { at: 0, listed: [one(7, 1, 500, 50), one(8, 1, 500, 2)] };
    // Each has run for less than the minute between: another process under the number.
    const now = { at: MINUTE, listed: [one(7, 1, 10, 3), one(8, 1, 40, 30)] };
    expect(workedBetween(before, now)).toBe(3000 + 30_000);
    // One that says so in the system's own count is told apart by that alone.
    const counted = (started: number, worked: number) => ({ ...one(9, 1, 600, worked), started });
    expect(
      workedBetween(
        { at: 0, listed: [counted(41, 50)] },
        { at: MINUTE, listed: [counted(41, 58)] },
      ),
    ).toBe(8000);
    expect(
      workedBetween(
        { at: 0, listed: [counted(41, 50)] },
        { at: MINUTE, listed: [counted(97, 58)] },
      ),
    ).toBe(0);
  });

  it("counts a process listed for the first time that began before from this listing on", () => {
    // In the account since an hour and in no listing before, as one that came into it from
    // another: what it used before is nobody's to say here.
    const before = { at: 0, listed: [one(1, 0, 100, 1)] };
    const now = { at: MINUTE, listed: [one(1, 0, 160, 1), one(5, 1, 3600, 900)] };
    expect(workedBetween(before, now)).toBe(0);
    const later = { at: 2 * MINUTE, listed: [one(1, 0, 220, 1), one(5, 1, 3660, 912)] };
    expect(workedBetween(now, later)).toBe(12_000);
  });

  it("counts nothing for a time that did not read, a time that ran back, or no time between", () => {
    const before = { at: 0, listed: [one(1, 0, 100, 50), one(2, 1, 100, 1)] };
    const now = { at: MINUTE, listed: [one(1, 0, 160, undefined), one(2, 1, 160, 0.5)] };
    expect(workedBetween(before, now)).toBe(0);
    expect(workedBetween(now, now)).toBe(0);
    expect(workedBetween(now, before)).toBe(0);
    // One that began since and does not say for how long it has run began nobody knows when.
    expect(workedBetween(before, { at: MINUTE, listed: [one(6, 1, undefined, 40)] })).toBe(0);
  });

  it("does not count what a process used after it was last listed, where the system says nothing of ended children", () => {
    // A Mac: the child worked on for some of the minute and ended, and nothing says how long.
    const before = { at: 0, listed: [one(1, 0, 100, 1), one(2, 1, 30, 10)] };
    const now = { at: MINUTE, listed: [one(1, 0, 160, 1)] };
    expect(workedBetween(before, now)).toBe(0);
  });

  describe("where the system says what a process's ended children had used", () => {
    it("counts what ended since through whoever waited for it, less what was counted of it before", () => {
      // A shell that had waited for a hundred seconds of children, and a child of its own
      // that had used forty and been handed five.
      const before = { at: 0, listed: [one(10, 1, 900, 1, 100), one(11, 10, 60, 40, 5)] };
      // The child used twelve more and ended; another began, used seven and ended, all since.
      const now = { at: MINUTE, listed: [one(10, 1, 960, 1.5, 100 + 45 + 12 + 7)] };
      expect(workedBetween(before, now)).toBe(500 + 12_000 + 7000);
    });

    it("follows what ended up from parent to parent, to the first that is still there", () => {
      // A runner, its product, and a tool of the product's: the tool used four more and
      // ended, then the product one more and ended, and the runner was handed all of both.
      const before = {
        at: 0,
        listed: [one(1, 0, 900, 2, 0), one(2, 1, 800, 5, 0), one(3, 2, 100, 20, 0)],
      };
      const now = { at: MINUTE, listed: [one(1, 0, 960, 2, 5 + 1 + 20 + 4)] };
      expect(workedBetween(before, now)).toBe(4000 + 1000);
    });

    it("takes nothing off for one that nothing listed waited for", () => {
      // A server the system's first process had taken over ends: its fifty minutes were
      // handed to nobody here, and are not held against the eight seconds the shell was.
      const before = { at: 0, listed: [one(10, 1, 900, 1, 100), one(50, 1, 86_400, 3000, 0)] };
      const now = { at: MINUTE, listed: [one(10, 1, 960, 1, 108)] };
      expect(workedBetween(before, now)).toBe(8000);
      // Nor does what was handed on ever count for less than nothing.
      const child = { at: 0, listed: [one(10, 1, 900, 1, 100), one(11, 10, 60, 40, 0)] };
      expect(workedBetween(child, { at: MINUTE, listed: [one(10, 1, 960, 1, 100)] })).toBe(0);
    });

    it("counts one that began since with what it was handed, and its ended children once", () => {
      const before = { at: 0, listed: [one(10, 1, 900, 1, 100)] };
      // A build that began since, used two seconds itself and waited for thirty of compilers.
      const now = { at: MINUTE, listed: [one(10, 1, 960, 1, 100), one(20, 10, 45, 2, 30)] };
      expect(workedBetween(before, now)).toBe(2000 + 30_000);
      // It ends, having used one more and waited for six more: the shell is handed all of it.
      const later = { at: 2 * MINUTE, listed: [one(10, 1, 1020, 1, 100 + 3 + 36)] };
      expect(workedBetween(now, later)).toBe(1000 + 6000);
    });
  });

  it("reads a process's times as Linux says them, whatever its program is called", () => {
    // After the name: the state, the parent, nine more, then the time it used in the user's
    // and the system's part, its ended children's in each, and when it started, the twentieth.
    const said =
      "15363 (bash) S 15358 15363 15363 34820 15363 4194560 453 1835 0 32 12 6 3400 512 20 0 1 0 27078405 4866048 864";
    expect(linuxTimes(said)).toEqual({ worked: 180, ended: 39_120, started: 27_078_405 });
    // A name holds anything, a bracket and what looks like the figures among it.
    const named = said.replace("(bash)", "(a) S 1 1 1 1 1 1 1 1 1 1 9 9 9 9 (b)");
    expect(linuxTimes(named)).toEqual({ worked: 180, ended: 39_120, started: 27_078_405 });
    expect(linuxTimes("15363 (bash) S 15358")).toBeUndefined();
    expect(linuxTimes(said.replace(" 3400 ", " -3400 "))).toBeUndefined();
    expect(linuxTimes("")).toBeUndefined();
  });

  it("finds on a recorded run of short-lived children what they used, where the way before found nothing", () => {
    // Recorded on Linux (2026-12-28), the first half minute of it: a shell (16869) lists its
    // account about five seconds apart while a shell it started (16884) keeps four children
    // at a time, each a `timeout` that waits for an `sh` that burns for 0.4 s. No child is
    // ever in two listings. The times are in milliseconds, as each process's own file said.
    const shells = (
      elapsed: number,
      lists: readonly [worked: number, ended: number],
      burns: readonly [worked: number, ended: number],
    ) => [
      { ...one(16_869, 16_864, elapsed, 0), worked: lists[0], ended: lists[1] },
      { ...one(16_884, 16_869, elapsed - 5, 0), worked: burns[0], ended: burns[1] },
    ];
    /** Four of `timeout` from a number on, and the `sh` of each with what it has used. */
    const children = (first: number, worked: readonly number[]) => [
      ...worked.map((_, at) => ({ ...one(first + at, 16_884, 0, 0), ended: 0 })),
      ...worked.map((used, at) => ({ ...one(first + 4 + at, first + at, 0, 0), worked: used })),
    ];
    const run: Listing[] = [
      { at: 0, listed: [{ ...one(16_869, 16_864, 0, 0), ended: 10 }] },
      { at: 5033, listed: [...shells(5, [0, 10], [0, 0]), ...children(16_890, [10, 10, 20, 20])] },
      {
        at: 10_069,
        listed: [...shells(10, [0, 20], [30, 19_200]), ...children(17_020, [160, 160, 160, 160])],
      },
      {
        at: 15_149,
        listed: [...shells(15, [20, 30], [70, 38_410]), ...children(17_152, [300, 300, 300, 300])],
      },
      {
        at: 20_213,
        listed: [...shells(20, [20, 50], [110, 59_180]), ...children(17_299, [30, 40, 40, 50])],
      },
      {
        at: 25_287,
        listed: [...shells(25, [40, 70], [130, 78_380]), ...children(17_426, [190, 190, 190, 190])],
      },
      {
        at: 30_349,
        listed: [...shells(30, [50, 80], [160, 97_590]), ...children(17_558, [340, 340, 340, 340])],
      },
    ];
    const over = (listings: readonly Listing[]): number =>
      listings
        .slice(1)
        .reduce((sum, now, at) => sum + workedBetween(listings[at] as Listing, now), 0);
    // What the two shells used and were handed since the first listing, and what the four
    // children that still run have used: 3.27 cores for the half minute, to the millisecond.
    const all = 50 + (80 - 10) + 160 + 97_590 + 4 * 340;
    expect(over(run)).toBe(all);
    // The first and the last listing alone say as much there: what ended was handed on.
    expect(over([run[0] as Listing, run.at(-1) as Listing])).toBe(all);
    // The same listings with nothing said of ended children, as a Mac gives them: what the
    // shells used themselves, and the little each child had used as it was listed.
    const bare: Listing[] = run.map(({ at, listed }) => ({
      at,
      listed: listed.map((process) => ({ ...process, ended: undefined })),
    }));
    expect(over(bare)).toBe(4390);
    // The way before counted the processes in both of two listings alone: here the listing
    // shell's fifty milliseconds, of the ninety-nine seconds the account's processes used.
    const [first, last] = [bare[0] as Listing, bare.at(-1) as Listing];
    const inBoth = last.listed.filter((now) => first.listed.some((was) => was.pid === now.pid));
    expect(inBoth.map((process) => process.worked)).toEqual([50]);
  });
});

describe("the work a machine's cores did between two looks", () => {
  it("is the share of their time they were at work, of as many cores as there are, in hundredths of one core", () => {
    // Eight cores, five minutes on: a quarter of their time at work is two cores' worth.
    const before = { busy: 1_000_000, idle: 9_000_000 };
    const now = { busy: 1_600_000, idle: 10_800_000 };
    expect(busyBetween(before, now, 8)).toBe(200);
    // Idle throughout, and at work throughout.
    expect(busyBetween(before, { busy: 1_000_000, idle: 9_300_000 }, 8)).toBe(0);
    expect(busyBetween(before, { busy: 1_300_000, idle: 9_000_000 }, 8)).toBe(800);
  });

  it("is nothing with no look before, no time between, a count that ran backwards, or cores nobody counted", () => {
    const now = { busy: 500, idle: 500 };
    expect(busyBetween(undefined, now, 8)).toBeNull();
    expect(busyBetween(now, undefined, 8)).toBeNull();
    expect(busyBetween(now, now, 8)).toBeNull();
    expect(busyBetween({ busy: 900, idle: 100 }, now, 8)).toBeNull();
    expect(busyBetween({ busy: 100, idle: 100 }, now, null)).toBeNull();
    expect(busyBetween({ busy: Number.NaN, idle: 100 }, now, 8)).toBeNull();
  });
});

describe("what a system says of its memory", () => {
  it("reads what Linux has free to use and the swap in use", () => {
    const text = [
      "MemTotal:       16303428 kB",
      "MemFree:          812340 kB",
      "MemAvailable:    9051236 kB",
      "SwapTotal:       2097148 kB",
      "SwapFree:        1048572 kB",
      "",
    ].join("\n");
    expect(linuxMemory(text)).toEqual({ free: 9_051_236 * 1024, swap: 1_048_576 * 1024 });
    expect(linuxMemory("MemAvailable: lots\n")).toEqual({ free: null, swap: null });
    expect(linuxMemory("")).toEqual({ free: null, swap: null });
  });

  it("reads a Mac's pages that are free to use, and its swap in use", () => {
    // As the system's own monitor counts it: what is free, what a file backs and what a program
    // marked as its to lose. What is inactive is a program's memory in part, and is not counted.
    const text = [
      "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
      "Pages free:                               10000.",
      "Pages active:                            400000.",
      "Pages inactive:                          200000.",
      "Pages speculative:                         5000.",
      "Pages wired down:                        100000.",
      "Pages purgeable:                          20000.",
      '"Translation faults":                 123456789.',
      "File-backed pages:                       300000.",
      "Anonymous pages:                         305000.",
      "Pages occupied by compressor:             50000.",
      "",
    ].join("\n");
    expect(macFree(text)).toBe(330_000 * 16_384);
    // A listing that names no file-backed pages is read as before it did.
    const older = [
      "Mach Virtual Memory Statistics: (page size of 4096 bytes)",
      "Pages free:                               10000.",
      "Pages inactive:                          200000.",
      "Pages speculative:                         5000.",
      "",
    ].join("\n");
    expect(macFree(older)).toBe(215_000 * 4096);
    expect(macFree("Pages free: 1.\n")).toBeNull();
    expect(macFree("page size of 4096 bytes\nPages free: 1.\n")).toBeNull();
    expect(macSwap("total = 2048.00M  used = 1024.50M  free = 1023.50M  (encrypted)\n")).toBe(
      Math.round(1024.5 * MB),
    );
    expect(macSwap("total = 0.00M  used = 0.00M  free = 0.00M")).toBe(0);
    expect(macSwap("nothing of the kind")).toBeNull();
  });
});

describe("a look at the machine, by its system", () => {
  function machineOf(
    platform: string,
    said: Readonly<Record<string, string>>,
    files: Readonly<Record<string, string>> = {},
  ): {
    readonly machine: LoadMachine;
    readonly ran: string[];
    /** What the look asked to have run again and again, and how long apart. */
    readonly timers: { readonly ms: number; readonly run: () => void }[];
    /** Moves the clock on, the cores at work for `busy` of every hundred of their time since. */
    tick(ms: number, busy?: number): void;
  } {
    const ran: string[] = [];
    const timers: { readonly ms: number; readonly run: () => void }[] = [];
    let now = NOW;
    let spent = { busy: 4_000_000, idle: 60_000_000 };
    return {
      ran,
      timers,
      tick: (ms, busy = 0) => {
        now += ms;
        spent = {
          busy: spent.busy + (ms * 10 * busy) / 100,
          idle: spent.idle + (ms * 10 * (100 - busy)) / 100,
        };
      },
      machine: {
        platform,
        uid: 502,
        pid: 700,
        run: async (command, args) => {
          ran.push([command, ...args].join(" "));
          return said[command];
        },
        read: async (path) => files[path],
        every: (ms, run) => {
          timers.push({ ms, run });
        },
        cores: () => 10,
        times: () => spent,
        load: () => 2.71659,
        memory: () => 32 * 1024 * MB,
        free: () => 12 * 1024 * MB,
        now: () => now,
      },
    };
  }

  it("says a Mac account's share and the machine's room, from the system's own programs and with no shell", async () => {
    const mac = machineOf("darwin", {
      "/bin/ps": MAC,
      "/usr/bin/vm_stat":
        "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 10000.\nPages inactive: 200000.\n",
      "/usr/sbin/sysctl": "total = 2048.00M  used = 512.00M  free = 1536.00M  (encrypted)\n",
    });
    const look = createLoadLook(mac.machine);
    const first = await look();
    expect(mac.ran).toEqual([
      "/bin/ps -U 502 -o pid=,ppid=,rss=,etime=,time=,comm=",
      "/usr/bin/vm_stat",
      "/usr/sbin/sysctl -n vm.swapusage",
    ]);
    expect(first.load).toEqual({
      at: "2026-12-19T09:00:00.000Z",
      account: {
        processes: 7,
        memory: (61_440 + 512_000 + 204_800 + 409_600 + 20_480 + 153_600 + 91_000) * 1024,
        // No look before this one to count the work from.
        cpu: null,
        lasting: {
          count: 2,
          memory: (409_600 + 91_000) * 1024,
          named: [
            { name: "node", memory: 409_600 * 1024, days: 17 },
            { name: "sync helper", memory: 91_000 * 1024, days: 1 },
          ],
        },
      },
      machine: {
        cores: 10,
        // No look before this one to count the cores' work from.
        cpu: null,
        load: 2.72,
        memory: 32 * 1024 * MB,
        free: 210_000 * 16_384,
        swap: 512 * MB,
      },
    });
    expect(first.lasting.map((one) => one.pid)).toEqual([431, 312]);
    // The same listing five minutes on: nothing of the account worked since, while the
    // machine's ten cores were at work for three tenths of their time, three cores' worth.
    mac.tick(300_000, 30);
    const second = (await look()).load;
    expect(second.account.cpu).toBe(0);
    expect(second.machine.cpu).toBe(300);
  });

  /** Lets a listing between two looks come to its end: it is begun by a timer, and nothing waits for it. */
  const settled = (): Promise<void> => new Promise((done) => setImmediate(done));
  const LISTING = "/bin/ps -U 502 -o pid=,ppid=,rss=,etime=,time=,comm=";

  it("lists a Mac account's processes between two looks while the cores are at work, and counts what began and ended there (ADR-0349)", async () => {
    const said: Record<string, string> = { "/bin/ps": MAC };
    const mac = machineOf("darwin", said);
    const look = createLoadLook(mac.machine);
    await look();
    // A timer of the look's own, begun with its first look.
    expect(mac.timers.map((timer) => timer.ms)).toEqual([WORK_EVERY_MS]);
    const between = mac.timers[0]?.run ?? (() => undefined);
    mac.ran.length = 0;
    // A tool of the product's began a second ago and has used eight seconds, on eight cores.
    mac.tick(WORK_EVERY_MS, 80);
    said["/bin/ps"] = `${MAC}  900   710  10240       00:01   0:08.00 /usr/local/bin/node\n`;
    between();
    await settled();
    // It ended, and another began two seconds ago and has used ten.
    mac.tick(WORK_EVERY_MS, 80);
    said["/bin/ps"] = `${MAC}  901   710  10240       00:02   0:10.00 /usr/local/bin/node\n`;
    between();
    await settled();
    // The listing alone is run for it, and nothing of the machine's memory.
    expect(mac.ran).toEqual([LISTING, LISTING]);
    // The cores rest, all ten together under a quarter of one: there is no work to find.
    mac.tick(WORK_EVERY_MS, 2);
    between();
    await settled();
    expect(mac.ran).toHaveLength(2);
    // Five minutes after the first look, neither is there: eighteen seconds of work were.
    mac.tick(300_000 - 3 * WORK_EVERY_MS, 0);
    said["/bin/ps"] = MAC;
    expect((await look()).load.account.cpu).toBe(6);
    // And none since.
    mac.tick(300_000, 0);
    expect((await look()).load.account.cpu).toBe(0);
    // One timer for as long as the runner lives, however many looks there were.
    expect(mac.timers).toHaveLength(1);
  });

  it("says nothing of the work of a stretch a look could not close, nor of the one after it", async () => {
    const said: Record<string, string> = { "/bin/ps": MAC };
    const mac = machineOf("darwin", said);
    const look = createLoadLook({ ...mac.machine, every: undefined });
    await look();
    // The listing fails: nothing of the account, and no work.
    mac.tick(300_000, 10);
    delete said["/bin/ps"];
    expect((await look()).load.account).toEqual({
      processes: null,
      memory: null,
      cpu: null,
      lasting: null,
    });
    // It reads again, with a process that used a minute since the first look: the count begins
    // with this listing, and is not of the ten minutes since the last one that read.
    mac.tick(300_000, 10);
    said["/bin/ps"] = MAC.replace("4:01.07", "5:01.07");
    expect((await look()).load.account).toMatchObject({ processes: 7, cpu: null });
    mac.tick(300_000, 10);
    said["/bin/ps"] = MAC.replace("4:01.07", "5:31.07");
    expect((await look()).load.account.cpu).toBe(10);
  });

  it("waits with a look for the listing under way, and begins its own after it", async () => {
    let answer: (out: string) => void = () => undefined;
    const mac = machineOf("darwin", { "/bin/ps": MAC });
    const slow = { ...mac.machine };
    const look = createLoadLook(slow);
    await look();
    const between = mac.timers[0]?.run ?? (() => undefined);
    mac.ran.length = 0;
    slow.run = (command, args) => {
      mac.ran.push([command, ...args].join(" "));
      return new Promise((done) => {
        answer = done;
      });
    };
    mac.tick(WORK_EVERY_MS, 50);
    between();
    // The look is due while the timer's listing has not answered: it runs nothing yet.
    const due = look();
    await settled();
    expect(mac.ran).toEqual([LISTING]);
    slow.run = mac.machine.run;
    answer(MAC);
    await due;
    expect(mac.ran.slice(0, 2)).toEqual([LISTING, LISTING]);
  });

  it("counts from look to look alone for a host that runs nothing between, and what began since from nothing", async () => {
    const said: Record<string, string> = { "/bin/ps": MAC };
    const mac = machineOf("darwin", said);
    const look = createLoadLook({ ...mac.machine, every: undefined });
    await look();
    expect(mac.timers).toEqual([]);
    mac.tick(300_000, 10);
    // Began a minute ago and has used half of it: the way before counted nothing of it.
    said["/bin/ps"] = `${MAC}  900   710  10240       01:00   0:30.00 /usr/local/bin/node\n`;
    expect((await look()).load.account.cpu).toBe(10);
  });

  it("begins the count anew where the machine's clock was set back, and says no work of that stretch", async () => {
    const said: Record<string, string> = { "/bin/ps": MAC };
    const mac = machineOf("darwin", said);
    const look = createLoadLook({ ...mac.machine, every: undefined });
    await look();
    mac.tick(300_000, 10);
    expect((await look()).load.account.cpu).toBe(0);
    // An hour back: this listing is of before the one it follows, and nothing is said of it.
    mac.tick(-3_600_000, 10);
    expect((await look()).load.account.cpu).toBeNull();
    // From then on the work is counted again: began a minute ago and has used half of it.
    mac.tick(300_000, 10);
    said["/bin/ps"] = `${MAC}  900   710  10240       01:00   0:30.00 /usr/local/bin/node\n`;
    expect((await look()).load.account.cpu).toBe(10);
  });

  it("takes one listing at a time, and says of no account more work than its machine has cores", async () => {
    let answer: (out: string) => void = () => undefined;
    const said: Record<string, string> = { "/bin/ps": MAC };
    const mac = machineOf("darwin", said);
    const slow = { ...mac.machine };
    const look = createLoadLook(slow);
    await look();
    const between = mac.timers[0]?.run ?? (() => undefined);
    mac.ran.length = 0;
    // A listing that takes its seconds: the timer fires twice more meanwhile.
    slow.run = (command, args) => {
      mac.ran.push([command, ...args].join(" "));
      return new Promise((done) => {
        answer = done;
      });
    };
    mac.tick(WORK_EVERY_MS, 50);
    between();
    mac.tick(WORK_EVERY_MS, 50);
    between();
    mac.tick(WORK_EVERY_MS, 50);
    between();
    expect(mac.ran).toEqual([LISTING]);
    // A count that cannot be: a thousand seconds of work of a process that began a second ago.
    answer(`${MAC}  900   710  10240       00:01  16:40.00 /usr/local/bin/node\n`);
    await settled();
    slow.run = mac.machine.run;
    mac.tick(4000, 50);
    expect((await look()).load.account.cpu).toBe(1000);
  });

  it("reads on Linux each process's own file for its time and its ended children's, and counts what ended between two looks", async () => {
    /** A process's file: the time it used and its ended children's, in hundredths of a second, and when it started. */
    const stat = (pid: number, used: number, ended: number, started: number): string =>
      `${pid} (node) S 1 ${pid} ${pid} 0 -1 4194560 0 0 0 0 ${used} 0 ${ended} 0 20 0 1 0 ${started} 1 1\n`;
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1200, 0, 5000),
    };
    const linux = machineOf(
      "linux",
      { ps: " 700 1 61440 02:10:05 00:00:12 node\n 431 1 409600 17-03:20:11 05:01:15 node\n" },
      files,
    );
    const look = createLoadLook(linux.machine);
    expect((await look()).load.account.cpu).toBeNull();
    // Five minutes on the listing says what it said, to the second; the runner's own file
    // says that it used three seconds more, and was handed forty-five by children that ended.
    linux.tick(300_000, 20);
    files["/proc/700/stat"] = stat(700, 1500, 4500, 5000);
    expect((await look()).load.account.cpu).toBe(16);
    // A process whose file is gone by the time it is read stands as the listing said it.
    linux.tick(300_000, 20);
    delete files["/proc/700/stat"];
    expect((await look()).load.account).toMatchObject({ processes: 2, cpu: 0 });
  });

  it("names the largest that last up to what a page lists, and counts every one", async () => {
    const lines = Array.from(
      { length: MAX_LASTING_SAID + 3 },
      (_, at) => ` ${900 + at} 1 ${409_600 - at * 1024} 2-00:00:00 00:01:00 server-${at}`,
    );
    const linux = machineOf("linux", {
      ps: [" 700 1 61440 02:10:05 00:00:12 node", ...lines].join("\n"),
    });
    const { load } = await createLoadLook(linux.machine)();
    expect(load.account.lasting?.count).toBe(MAX_LASTING_SAID + 3);
    expect(load.account.lasting?.named).toHaveLength(MAX_LASTING_SAID);
    expect(load.account.lasting?.named[0]?.name).toBe("server-0");
    // A line names fewer: it is read whole.
    expect(MAX_LASTING_NAMED).toBeLessThan(MAX_LASTING_SAID);
  });

  it("says a Linux account's share, and the machine's memory from the system's own file", async () => {
    const linux = machineOf(
      "linux",
      { ps: " 700 1 61440 02:10:05 00:00:12 node\n 431 1 409600 17-03:20:11 05:01:15 node\n" },
      { "/proc/meminfo": "MemAvailable: 1024 kB\nSwapTotal: 2048 kB\nSwapFree: 2048 kB\n" },
    );
    const { load } = await createLoadLook(linux.machine)();
    expect(linux.ran).toEqual(["ps -U 502 -o pid=,ppid=,rss=,etime=,time=,comm="]);
    expect(load.account.processes).toBe(2);
    expect(load.account.lasting?.named).toEqual([
      { name: "node", memory: 409_600 * 1024, days: 17 },
    ]);
    expect(load.machine).toEqual({
      cores: 10,
      cpu: null,
      load: 2.72,
      memory: 32 * 1024 * MB,
      free: 1024 * 1024,
      swap: 0,
    });
  });

  it("says nothing of an account on Windows, runs nothing there, and says of the machine what the runtime knows", async () => {
    const windows = machineOf("win32", {});
    const look = createLoadLook(windows.machine);
    const found = await look();
    expect(windows.ran).toEqual([]);
    // No timer either: there is no listing to take between two looks.
    expect(windows.timers).toEqual([]);
    expect(found.load.account).toEqual({ processes: null, memory: null, cpu: null, lasting: null });
    expect(found.load.machine).toEqual({
      cores: 10,
      cpu: null,
      load: null,
      memory: 32 * 1024 * MB,
      free: 12 * 1024 * MB,
      swap: null,
    });
    expect(found.lasting).toEqual([]);
    // The cores' work is the runtime's to say, there as anywhere.
    windows.tick(300_000, 55);
    expect((await look()).load.machine.cpu).toBe(550);
  });

  it("leaves a figure unsaid where its program did not answer, and says the rest", async () => {
    // No listing, and no word of the pages: the swap is said all the same.
    const mac = machineOf("darwin", { "/usr/sbin/sysctl": "used = 1.00G" });
    const { load, lasting } = await createLoadLook(mac.machine)();
    expect(load.account).toEqual({ processes: null, memory: null, cpu: null, lasting: null });
    expect(load.machine.free).toBeNull();
    expect(load.machine.swap).toBe(1024 * MB);
    expect(lasting).toEqual([]);
    // A listing that reads as nothing is no listing: the runner itself is always in one.
    const empty = machineOf("linux", { ps: "ps: unknown option\n" });
    expect((await createLoadLook(empty.machine)()).load.account.processes).toBeNull();
  });
});
