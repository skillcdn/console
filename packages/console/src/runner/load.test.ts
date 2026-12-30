import { describe, expect, it } from "vitest";
import {
  aboveOf,
  busyBetween,
  LASTING_AFTER_MS,
  LASTING_FLOOR_BYTES,
  type LastingSeen,
  type Listing,
  lastingOf,
  lastingWords,
  linuxCores,
  linuxMemory,
  linuxTimes,
  listedOfAccount,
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
  WORK_MAC_TURNS,
  WORK_TURN_PROCESSES,
  wasTold,
  workedBetween,
} from "./load.js";
import { createLoadLook, type LoadMachine } from "./load-look.js";
import { macTimesAsked } from "./mac-times.js";
import { macAnswer } from "./testing/mac-times.js";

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

  it("reads of a whole machine's listing an account's own processes and what they started under another account, and nothing else (ADR-0349)", () => {
    // The system's own, a service of another account, the runner with its product, and what
    // the product ran through `sudo`: the tool, the build under it and a compiler under that.
    const machine = [
      "    0     1     0  12000 10-00:00:00 00:10:00 systemd",
      "    0   300     1  90000 10-00:00:00 05:00:00 dockerd",
      " 1001   400     1  50000  2-00:00:00 00:30:00 postgres",
      "  502   700     1  61440    02:10:05 00:00:12 node",
      "  502   710   700 512000    02:10:00 00:04:01 claude",
      "    0   800   710   8000       00:30 00:00:00 sudo",
      "    0   801   800  40000       00:30 00:01:40 make",
      " 1001   802   801  30000       00:02 00:00:02 cc1",
      "    0   900   300  30000       00:02 00:00:02 containerd-shim",
      "not a line of a listing",
      "",
    ].join("\n");
    const read = listedOfAccount(machine, 502);
    expect(read?.own.map((one) => [one.pid, one.parent, one.program])).toEqual([
      [700, 1, "node"],
      [710, 700, "claude"],
    ]);
    expect(read?.own[1]).toEqual({
      pid: 710,
      parent: 700,
      memory: 512_000 * 1024,
      elapsed: 7_800_000,
      worked: 241_000,
      program: "claude",
    });
    expect(read?.started.map((one) => one.pid)).toEqual([800, 801, 802]);
    // Another account's part of the same listing: its own, and nothing it did not start.
    expect(listedOfAccount(machine, 1001)?.own.map((one) => one.pid)).toEqual([400, 802]);
    expect(listedOfAccount(machine, 1001)?.started).toEqual([]);
    // An account with nothing there, and how many processes the machine had.
    expect(listedOfAccount(machine, 7)).toEqual({ own: [], started: [], all: 9 });
    // The system's own account follows nothing: every process of the machine hangs under its
    // first, which is root's, and none of them is root's doing for that.
    const root = listedOfAccount(machine, 0);
    expect(root?.own.map((one) => one.pid)).toEqual([1, 300, 800, 801, 900]);
    expect(root?.started).toEqual([]);
    // Parents in a ring, which a listing someone else wrote may say, lead to nobody.
    const ring = [
      "0 5 6 1 00:01 00:00:01 a",
      "0 6 5 1 00:01 00:00:01 b",
      "502 7 1 1 00:01 00:00:01 c",
    ];
    expect(listedOfAccount(ring.join("\n"), 502)).toMatchObject({ own: [{ pid: 7 }], started: [] });
    // However many started one another, and in whatever order the listing has them.
    const chain = Array.from(
      { length: 300 },
      (_, at) => `${at === 0 ? 502 : 0} ${100 + at} ${99 + at} 1 00:01 00:00:01 sh`,
    );
    for (const lines of [chain, [...chain].reverse()]) {
      expect(listedOfAccount(lines.join("\n"), 502)?.started).toHaveLength(299);
    }
    // A listing longer than is read says nothing: cut, it would say of processes that they ended.
    const line = "502 700 1 61440 02:10:05 00:00:12 node\n";
    expect(listedOfAccount(line.repeat(MAX_LISTING_LINES), 502)?.own).toHaveLength(1);
    expect(listedOfAccount(line.repeat(MAX_LISTING_LINES + 1), 502)).toBeUndefined();
    expect(
      listedOfAccount(`502 700 1 1 00:01 00:00:01 ${"x".repeat(1024 * 1024)}`, 502),
    ).toBeUndefined();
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

    it("goes on to the system's first process from one let into a container from outside, which has no parent there", () => {
      // A session of a hundred seconds' build in a container, let in from outside: its shell
      // had waited for thirty seconds of others. The shell ends, which nobody here waits for,
      // and then the build, four seconds on, which the container's first process waits for.
      const first = one(1, 0, 9000, 1, 0);
      const runner = one(700, 1, 900, 2, 0);
      const session = [one(900, 0, 600, 1, 30), one(910, 900, 500, 100, 0)];
      const now = { at: MINUTE, listed: [one(1, 0, 9060, 1, 104), one(700, 1, 960, 2, 0)] };
      expect(workedBetween({ at: 0, listed: [first, runner, ...session] }, now)).toBe(4000);
      // Where the first process is another account's, it is not listed, and nobody listed was
      // handed the build: nothing of it is held against what the runner was.
      const alone = { at: MINUTE, listed: [one(700, 1, 960, 2, 8)] };
      expect(workedBetween({ at: 0, listed: [runner, ...session] }, alone)).toBe(8000);
    });

    it("takes the first process for the one above whatever has no parent there, but for itself and the kernel's own", () => {
      const above = (pid: number, parent: number, program: string) =>
        aboveOf({ ...one(pid, parent, 900, 1, 0), program });
      expect(above(900, 0, "bash")).toBe(1);
      expect(above(910, 900, "make")).toBe(900);
      expect(above(1, 0, "systemd")).toBe(0);
      // Every thread of a Linux kernel hangs under its second process, which nobody started; in
      // a container that number is a process like any other.
      expect(above(2, 0, "kthreadd")).toBe(0);
      expect(above(2, 0, "bash")).toBe(1);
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
    const read = { parent: 15_358, worked: 180, ended: 39_120, started: 27_078_405 };
    expect(linuxTimes(said)).toEqual(read);
    // A name holds anything, a bracket and what looks like the figures among it.
    const named = said.replace("(bash)", "(a) S 1 1 1 1 1 1 1 1 1 1 9 9 9 9 (b)");
    expect(linuxTimes(named)).toEqual(read);
    expect(linuxTimes("15363 (bash) S 15358")).toBeUndefined();
    expect(linuxTimes(said.replace(" 3400 ", " -3400 "))).toBeUndefined();
    // Who started it is read as the times are: a file that does not say is let go whole.
    expect(linuxTimes(said.replace(" S 15358 ", " S -1 "))).toBeUndefined();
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
    // Either part by itself, where the other went on for longer.
    expect(busyBetween({ busy: 600, idle: 100 }, now, 8)).toBeNull();
    expect(busyBetween({ busy: 100, idle: 600 }, now, 8)).toBeNull();
    expect(busyBetween({ busy: 100, idle: 100 }, now, null)).toBeNull();
    expect(busyBetween({ busy: Number.NaN, idle: 100 }, now, 8)).toBeNull();
  });
});

describe("what a Linux machine's cores did, by the system's own count (ADR-0349)", () => {
  /** The file as Linux writes it: all cores on its first line, in hundredths of a second, then each. */
  const said = (line: string): string =>
    `${line}\ncpu0 9 9 9 9 9 9 9 9 0 0\nintr 5 0 0\nctxt 7\nbtime 1700000000\n`;

  it("is at work all that was not idle and waited for no disk, the kernel's work for the network among it", () => {
    // Its own programs, those that give way, the kernel, idle, a disk waited for, what the
    // devices asked for, the network and its like, and what another machine on the same
    // hardware took. What it did for machines it runs itself is in the first two already.
    expect(linuxCores(said("cpu  3000 200 1000 50000 700 30 3170 40 900 100"))).toEqual({
      busy: 74_400,
      idle: 507_000,
    });
    // An older system names fewer, and what it names is all there is.
    expect(linuxCores(said("cpu  3000 200 1000 50000"))).toEqual({ busy: 42_000, idle: 500_000 });
  });

  it("is nothing where the file does not say it", () => {
    for (const line of [
      "",
      "cpu",
      "cpu  3000 200 1000",
      "cpu  3000 x 1000 50000 0",
      "cpu0 1 2 3 4 5 6 7 8",
    ]) {
      expect(linuxCores(said(line))).toBeUndefined();
    }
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
    /** The files read, in the order they were. */
    readonly reads: string[];
    /** What the look asked to have run again and again, and how long apart. */
    readonly timers: { readonly ms: number; readonly run: () => void }[];
    /** Moves the clock on, the cores at work for `busy` of every hundred of their time since. */
    tick(ms: number, busy?: number): void;
  } {
    const ran: string[] = [];
    const reads: string[] = [];
    const timers: { readonly ms: number; readonly run: () => void }[] = [];
    let now = NOW;
    let spent = { busy: 4_000_000, idle: 60_000_000 };
    return {
      ran,
      reads,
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
        // What a program says, or what it says to one line of words where a test tells them apart.
        run: async (command, args) => {
          const line = [command, ...args].join(" ");
          ran.push(line);
          return said[line] ?? said[command];
        },
        read: async (path) => {
          reads.push(path);
          return files[path];
        },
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

  /** What a Mac is asked for the times of these processes with, each before those it started. */
  const asked = (...pids: number[]): string =>
    ["/usr/bin/osascript", ...macTimesAsked(pids)].join(" ");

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
      asked(700, 431, 455, 301, 312, 710, 722),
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
  /** Linux lists the whole machine, each process with the account it runs under, and its own alone where that is too long. */
  const WHOLE = "ps -e -o ruid=,pid=,ppid=,rss=,etime=,time=,comm=";
  const OWN = "ps -U 502 -o pid=,ppid=,rss=,etime=,time=,comm=";
  /** A process's file on Linux: who started it, the time it used and its ended children's, in hundredths of a second, and when it started. */
  const stat = (
    pid: number,
    parent: number,
    used: number,
    ended: number,
    started: number,
  ): string =>
    `${pid} (node) S ${parent} ${pid} ${pid} 0 -1 4194560 0 0 0 0 ${used} 0 ${ended} 0 20 0 1 0 ${started} 1 1\n`;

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

  it("counts on a Mac what began and ended between two listings ten seconds apart, where each process says what it was handed (ADR-0349)", async () => {
    // The product is listed before the runner that started it.
    const listing = [
      "  710   700 512000    02:10:00   4:01.07 /Users/mira/.local/bin/claude",
      "  700     1  61440    02:10:05   0:12.40 /usr/local/bin/node",
      "  720   710  10240       00:30   0:09.00 /usr/bin/make",
      "  730   720  10240       00:29   0:20.00 /usr/bin/clang",
      "",
    ].join("\n");
    const said: Record<string, string> = {
      "/bin/ps": listing,
      "/usr/bin/osascript": macAnswer({
        700: [12_410, 500, 5000],
        710: [241_080, 60_000, 6000],
        720: [9000, 40_000, 90_000],
        730: [20_010, 0, 91_000],
      }),
    };
    const mac = machineOf("darwin", said);
    const look = createLoadLook(mac.machine);
    expect((await look()).load.account.processes).toBe(4);
    expect(mac.ran.slice(0, 2)).toEqual([LISTING, asked(700, 710, 720, 730)]);
    mac.ran.length = 0;
    // The compiler used four seconds more, and the build that waited for it one; both ended, and
    // so did a hundred commands of the product's that no listing saw, twenty seconds of work.
    // The build is in the listing still, and gone by the time it is asked.
    said["/bin/ps"] = listing.replace(/.*clang\n/, "");
    said["/usr/bin/osascript"] = macAnswer({
      700: [12_410, 500, 5000],
      710: [243_080, 60_000 + 10_000 + 40_000 + 24_010 + 20_000, 6000],
      720: "gone",
    });
    for (let turn = 1; turn <= WORK_MAC_TURNS; turn += 1) {
      expect(mac.ran).toEqual([]);
      mac.tick(WORK_EVERY_MS, 80);
      mac.timers[0]?.run();
      await settled();
    }
    expect(WORK_MAC_TURNS * WORK_EVERY_MS).toBe(10_000);
    expect(mac.ran).toEqual([LISTING, asked(700, 710, 720)]);
    mac.tick(300_000 - 10_000, 0);
    // Two of the product's own, five of the build and its compiler, and the twenty.
    expect((await look()).load.account).toMatchObject({ processes: 3, cpu: 9 });
  });

  it("goes on with a Mac's listing alone where the system does not say its processes' times, asks it again at the next look, and then an hour later (ADR-0349)", async () => {
    const whole = macAnswer({ 700: [12_400, 0, 5000] });
    for (const answer of [undefined, "execution error: Error: (-1743)\n", whole.slice(0, 40)]) {
      const said: Record<string, string> = { "/bin/ps": MAC, "/usr/bin/osascript": whole };
      const mac = machineOf("darwin", said);
      const times = (): number => mac.ran.filter((line) => line.startsWith("/usr/bin/osa")).length;
      const listings = (): number => mac.ran.filter((line) => line === LISTING).length;
      const look = createLoadLook(mac.machine);
      await look();
      expect(times()).toBe(1);
      // It answered at the look, and does not at the turn it is asked again.
      if (answer === undefined) {
        delete said["/usr/bin/osascript"];
      } else {
        said["/usr/bin/osascript"] = answer;
      }
      for (let turn = 1; turn <= WORK_MAC_TURNS; turn += 1) {
        mac.tick(WORK_EVERY_MS, 80);
        mac.timers[0]?.run();
        await settled();
      }
      expect([times(), listings()]).toEqual([2, 2]);
      // From there on it is the listing alone, at every turn, and what it says is counted.
      said["/bin/ps"] = `${MAC}  900   710  10240       00:01   0:15.00 /usr/local/bin/node\n`;
      mac.tick(WORK_EVERY_MS, 80);
      mac.timers[0]?.run();
      await settled();
      mac.tick(WORK_EVERY_MS, 80);
      mac.timers[0]?.run();
      await settled();
      expect([times(), listings()]).toEqual([2, 4]);
      mac.tick(300_000 - 7 * WORK_EVERY_MS, 0);
      expect((await look()).load.account.cpu).toBe(5);
      // That look asked again, since it had answered before; it did not twice in a row, so
      // eleven looks go by with no more than their listing, and the twelfth asks.
      said["/usr/bin/osascript"] = whole;
      for (let minutes = 10; minutes <= 65; minutes += 5) {
        expect([minutes, times()]).toEqual([minutes, 3]);
        mac.tick(300_000, 0);
        await look();
      }
      expect(times()).toBe(4);
    }
  });

  it("goes by a Mac's times again from the next look on where one answer alone was late (ADR-0349)", async () => {
    const said: Record<string, string> = { "/bin/ps": MAC };
    const mac = machineOf("darwin", said);
    const look = createLoadLook(mac.machine);
    // Short commands on four cores all along, which no listing sees.
    let handed = 0;
    const minutes = async (late?: number): Promise<number | null> => {
      for (let turn = 1; turn <= 150; turn += 1) {
        handed += 4 * WORK_EVERY_MS;
        said["/usr/bin/osascript"] =
          turn === late ? "" : macAnswer({ 700: [12_400, handed, 5000] });
        mac.tick(WORK_EVERY_MS, 40);
        mac.timers[0]?.run();
        await settled();
      }
      return (await look()).load.account.cpu;
    };
    said["/usr/bin/osascript"] = macAnswer({ 700: [12_400, handed, 5000] });
    await look();
    expect(await minutes(5)).toBeLessThan(100);
    await minutes();
    expect(await minutes()).toBe(400);
  });

  it("lists less often the more processes a listing reads, so that its listings cost a machine of many no more (ADR-0349)", async () => {
    /** How many listings were taken at each of seven turns of the timer, the cores at work all along. */
    const turns = async (machine: ReturnType<typeof machineOf>): Promise<number[]> => {
      await createLoadLook(machine.machine)();
      machine.ran.length = 0;
      const listed: number[] = [];
      for (let fired = 1; fired <= 7; fired += 1) {
        machine.tick(WORK_EVERY_MS, 80);
        machine.timers[0]?.run();
        await settled();
        listed.push(machine.ran.length);
      }
      return listed;
    };
    const more = (count: number): string =>
      Array.from({ length: count }, (_, at) => `502 ${2000 + at} 1 1024 00:10 00:00:00 sleep`).join(
        "\n",
      );
    // An account of a few processes: at every turn.
    expect(await turns(machineOf("darwin", { "/bin/ps": MAC }))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // As many as a turn reads, and one more: at every turn, and at every other.
    const full = more(WORK_TURN_PROCESSES);
    expect(await turns(machineOf("darwin", { "/bin/ps": full }))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const over = more(WORK_TURN_PROCESSES + 1);
    expect(await turns(machineOf("darwin", { "/bin/ps": over }))).toEqual([0, 1, 1, 2, 2, 3, 3]);
    // A Mac that says its processes' times is listed at every fifth turn, by two programs each
    // time, and less often once it has more processes than five turns are for.
    const said = macAnswer({ 700: [12_400, 0, 5000] });
    const macs = (count: number): string =>
      `700 1 61440 02:10:05 0:12.40 node\n${more(count - 1).replace(/^502 /gm, "")}\n`;
    for (const [count, expected] of [
      [7, [0, 0, 0, 0, 2, 2, 2]],
      [5 * WORK_TURN_PROCESSES, [0, 0, 0, 0, 2, 2, 2]],
      [5 * WORK_TURN_PROCESSES + 1, [0, 0, 0, 0, 0, 2, 2]],
    ] as const) {
      const mac = machineOf("darwin", { "/bin/ps": macs(count), "/usr/bin/osascript": said });
      expect(await turns(mac), String(count)).toEqual(expected);
    }
    // On Linux the system reads every process of the machine, whoever's: three turns' worth,
    // of which seven are the account's.
    const machine = `502 700 1 61440 02:10:05 00:00:12 node\n${more(6)}\n`;
    const others = machine + more(2 * WORK_TURN_PROCESSES).replaceAll("502 ", "0 1");
    expect(await turns(machineOf("linux", { ps: others }))).toEqual([0, 0, 1, 1, 1, 2, 2]);
    // And where the whole machine's listing is more than is read, as many as that and the account's own.
    const cut = machineOf("linux", {
      [WHOLE]: "0 1 0 12000 10-00:00:00 00:10:00 systemd\n".repeat(MAX_LISTING_LINES + 1),
      [OWN]: " 700 1 61440 02:10:05 00:00:12 node\n",
    });
    expect(Math.ceil((MAX_LISTING_LINES + 1) / WORK_TURN_PROCESSES)).toBe(21);
    expect((await turns(cut)).at(-1)).toBe(0);
    // Twenty turns pass for the two listings together, and the twenty-first takes both again.
    for (let fired = 8; fired <= 21; fired += 1) {
      cut.tick(WORK_EVERY_MS, 80);
      cut.timers[0]?.run();
      await settled();
      expect([fired, cut.ran]).toEqual([fired, fired === 21 ? [WHOLE, OWN] : []]);
    }
    // The turns pass while the cores rest as well: after two at rest, the first at work lists.
    const rested = machineOf("linux", { ps: others });
    await createLoadLook(rested.machine)();
    rested.ran.length = 0;
    for (const busy of [0, 0, 80]) {
      expect(rested.ran).toEqual([]);
      rested.tick(WORK_EVERY_MS, busy);
      rested.timers[0]?.run();
      await settled();
    }
    expect(rested.ran).toEqual([WHOLE]);
  });

  it("lists seldom where no listing reads at all, and runs no program at every turn for it (ADR-0349)", async () => {
    // A `ps` that knows neither form, as a small system's own, or one too slow to answer on
    // a machine that is overloaded already: neither program says anything.
    for (const [platform, programs] of [
      ["linux", [WHOLE, OWN]],
      ["darwin", [LISTING]],
    ] as const) {
      const machine = machineOf(platform, {});
      const look = createLoadLook(machine.machine);
      expect((await look()).load.account.processes).toBeNull();
      const listings = (): string[] => machine.ran.filter((line) => / -o /.test(line));
      expect(listings()).toEqual(programs);
      // As many turns pass as after a listing that is longer than is read, the cores at work
      // all along: nineteen, and the twentieth tries again.
      const turns = Math.ceil(MAX_LISTING_LINES / WORK_TURN_PROCESSES) - 1;
      expect(turns).toBe(19);
      machine.ran.length = 0;
      for (let fired = 1; fired <= turns; fired += 1) {
        machine.tick(WORK_EVERY_MS, 80);
        machine.timers[0]?.run();
        await settled();
        expect([fired, listings()]).toEqual([fired, []]);
      }
      machine.tick(WORK_EVERY_MS, 80);
      machine.timers[0]?.run();
      await settled();
      expect(listings()).toEqual(programs);
    }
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
    // A runtime that says no time of its cores: what they could do is all there is to go by.
    const slow = { ...mac.machine, times: () => undefined };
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
    // The listing was begun four seconds ago and the one before it two seconds earlier: ten
    // cores do sixty seconds of work in six.
    answer(`${MAC}  900   710  10240       00:01  16:40.00 /usr/local/bin/node\n`);
    await settled();
    slow.run = mac.machine.run;
    // A second on it says two thousand: fifty more at the most, in the five since that listing
    // was begun. A hundred and ten seconds of work in seven is more than ten cores do.
    mac.tick(1000, 50);
    said["/bin/ps"] = `${MAC}  900   710  10240       00:02  33:20.00 /usr/local/bin/node\n`;
    expect((await look()).load.account.cpu).toBe(1000);
  });

  it("says of no stretch more work than the machine's cores did in it, whatever a process was handed (ADR-0349)", async () => {
    // A shell of the account's that waits for a build it ran under another account, which this
    // listing does not show: a machine that hides every account's processes from the others.
    const files: Record<string, string> = {
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/710/stat": stat(710, 700, 100, 0, 6000),
    };
    const linux = machineOf(
      "linux",
      { ps: "502 700 1 61440 02:10:05 00:00:12 node\n502 710 700 4096 01:00:00 00:00:01 bash\n" },
      files,
    );
    const look = createLoadLook(linux.machine);
    await look();
    const between = linux.timers[0]?.run ?? (() => undefined);
    linux.tick(WORK_EVERY_MS, 40);
    between();
    await settled();
    // The build ends, half an hour of four cores, and the shell is handed all of it at once.
    linux.tick(WORK_EVERY_MS, 40);
    files["/proc/710/stat"] = stat(710, 700, 100, 720_000, 6000);
    between();
    await settled();
    linux.tick(300_000 - 2 * WORK_EVERY_MS, 0);
    // Ten cores did eight seconds of work in the two since the listing before, of the twenty
    // they could: three hundredths of a core over the five minutes.
    expect((await look()).load.account.cpu).toBe(3);
  });

  it("holds a Mac's stretch to what the cores did in it as well (ADR-0349)", async () => {
    // A process that began since, whose line says more work than all ten cores did.
    const said: Record<string, string> = { "/bin/ps": MAC };
    const mac = machineOf("darwin", said);
    const look = createLoadLook(mac.machine);
    await look();
    mac.tick(300_000, 1);
    said["/bin/ps"] = `${MAC}  900   710  10240       00:01   0:40.00 /usr/local/bin/node\n`;
    // The ten cores did thirty seconds of work in the five minutes.
    expect((await look()).load.account.cpu).toBe(10);
  });

  it("begins a look's own stretch with the look, and not with the timer's last turn (ADR-0349)", async () => {
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
    };
    const linux = machineOf("linux", { ps: "502 700 1 61440 02:10:05 00:00:12 node\n" }, files);
    const look = createLoadLook(linux.machine);
    await look();
    const between = linux.timers[0]?.run ?? (() => undefined);
    // A turn of the timer, and another account's nine seconds of work before the next look.
    linux.tick(WORK_EVERY_MS, 0);
    between();
    await settled();
    linux.tick(900, 100);
    await look();
    // The runner is handed forty seconds that no listing saw. The cores did three since the
    // look, and twelve since the timer's turn: one hundredth of a core over the five minutes.
    linux.tick(300_000, 0.1);
    files["/proc/700/stat"] = stat(700, 1, 1200, 4000, 5000);
    expect((await look()).load.account.cpu).toBe(1);
  });

  it("holds root's figure to what the cores did as well: another account's login is handed to it whole at its end (ADR-0349)", async () => {
    // Root's first process, its runner and what let the login in; the login is of another
    // account, and had a build of an hour behind it.
    const system =
      "0 1 0 12000 10-00:00:00 00:10:00 systemd\n0 700 1 61440 02:10:05 00:00:12 node\n0 400 1 9000 02:00:00 00:00:01 sshd\n";
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/1/stat": stat(1, 0, 60_000, 0, 1),
      "/proc/400/stat": stat(400, 1, 100, 0, 700),
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
    };
    const linux = machineOf(
      "linux",
      { ps: `${system}1000 410 400 9000 02:00:00 00:00:01 bash\n` },
      files,
    );
    const look = createLoadLook({ ...linux.machine, uid: 0 });
    await look();
    linux.tick(300_000, 1);
    files["/proc/400/stat"] = stat(400, 1, 100, 360_100, 700);
    // The ten cores did thirty seconds of work in the five minutes.
    expect((await look()).load.account).toMatchObject({ processes: 3, cpu: 10 });
  });

  it("holds a stretch to what the cores could do in it where the runtime does not say what they did (ADR-0349)", async () => {
    // A runtime that says no time of the cores; one whose count stands still, as of a system
    // that shows none of it to whoever runs in it; and one that counts the twenty cores of a
    // machine of which the runner may use ten.
    let clock = (): number => 0;
    for (const times of [
      () => undefined,
      () => ({ busy: 0, idle: 0 }),
      () => ({ busy: clock() * 15, idle: clock() * 5 }),
    ]) {
      const files: Record<string, string> = {
        "/proc/meminfo": "MemAvailable: 1024 kB\n",
        "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      };
      const linux = machineOf("linux", { ps: "502 700 1 61440 02:10:05 00:00:12 node\n" }, files);
      clock = linux.machine.now;
      const look = createLoadLook({ ...linux.machine, times });
      await look();
      const between = linux.timers[0]?.run ?? (() => undefined);
      // Two hours of ended work, handed on in one stretch of two seconds: ten cores do twenty
      // seconds in it, seven hundredths of a core over the five minutes.
      linux.tick(WORK_EVERY_MS, 40);
      files["/proc/700/stat"] = stat(700, 1, 1200, 720_000, 5000);
      between();
      await settled();
      linux.tick(300_000 - WORK_EVERY_MS, 0);
      expect((await look()).load.account.cpu).toBe(7);
    }
  });

  it("holds a stretch to no bound where the runtime says no cores, and says what was counted (ADR-0349)", async () => {
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
    };
    const linux = machineOf("linux", { ps: "502 700 1 61440 02:10:05 00:00:12 node\n" }, files);
    const look = createLoadLook({ ...linux.machine, cores: () => 0 });
    await look();
    // Forty-eight seconds of work in five minutes, by a runtime that names no core to hold it to.
    linux.tick(300_000, 20);
    files["/proc/700/stat"] = stat(700, 1, 1500, 4500, 5000);
    expect((await look()).load.account.cpu).toBe(16);
  });

  it("counts a stretch to the end of its listing's reading: what was done while the files were read is in what they say (ADR-0349)", async () => {
    // As above, a shell that waits for a build this listing does not show.
    const files: Record<string, string> = {
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/710/stat": stat(710, 700, 100, 0, 6000),
    };
    const linux = machineOf(
      "linux",
      { ps: "502 700 1 61440 02:10:05 00:00:12 node\n502 710 700 4096 01:00:00 00:00:01 bash\n" },
      files,
    );
    let slow = false;
    const look = createLoadLook({
      ...linux.machine,
      read: async (path) => {
        // Every core is at work, and the reading takes its four seconds.
        if (slow && path === "/proc/710/stat") {
          linux.tick(4000, 100);
        }
        return linux.machine.read(path);
      },
    });
    await look();
    const between = linux.timers[0]?.run ?? (() => undefined);
    linux.tick(WORK_EVERY_MS, 100);
    between();
    await settled();
    // The build ends, fifty seconds of work, as the shell's file says once it is read. Ten
    // cores do sixty seconds of work in the six from the listing before to the end of this
    // one, and twenty in the two to its beginning.
    linux.tick(WORK_EVERY_MS, 100);
    files["/proc/710/stat"] = stat(710, 700, 100, 5000, 6000);
    slow = true;
    between();
    await settled();
    slow = false;
    linux.tick(300_000 - 2 * WORK_EVERY_MS - 4000, 0);
    // Fifty seconds over the five minutes, where twenty were said.
    expect((await look()).load.account.cpu).toBe(17);
  });

  it("counts a stretch from the beginning of the listing before: what was done while its files were read is in the next (ADR-0349)", async () => {
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/710/stat": stat(710, 700, 100, 0, 6000),
      "/proc/720/stat": stat(720, 700, 100, 0, 6001),
    };
    const linux = machineOf(
      "linux",
      {
        ps: "502 700 1 61440 02:10:05 00:00:12 node\n502 710 700 4096 01:00:00 00:00:01 make\n502 720 700 4096 01:00:00 00:00:01 bash\n",
      },
      files,
    );
    let first = true;
    const look = createLoadLook({
      ...linux.machine,
      read: async (path) => {
        if (first && path === "/proc/720/stat") {
          // The build's file was read. The reading takes four seconds more, every core at work,
          // and the build does thirty seconds of it.
          first = false;
          linux.tick(4000, 100);
          files["/proc/710/stat"] = stat(710, 700, 3100, 0, 6000);
        }
        return linux.machine.read(path);
      },
    });
    await look();
    linux.tick(296_000, 0);
    expect((await look()).load.account.cpu).toBe(10);
  });

  describe("a child that ends while a listing is taken (ADR-0349)", () => {
    // The runner and a build it waits for, which had used a thousand seconds at the first look
    // and two more when it ended. The listing names the build both times: it ended after.
    const LISTED =
      "502 700 1 61440 02:10:05 00:00:12 node\n502 720 700 4096 00:20:00 00:16:40 make\n";
    const begun = () => ({
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/720/stat": stat(720, 700, 100_000, 0, 7000),
    });
    const WAITED = stat(700, 1, 1200, 100_200, 5000);

    it("is counted once where it ended before its parent's file was read", async () => {
      const files: Record<string, string> = begun();
      const linux = machineOf("linux", { ps: LISTED }, files);
      const look = createLoadLook(linux.machine);
      expect((await look()).load.account.cpu).toBeNull();
      linux.tick(300_000, 20);
      files["/proc/700/stat"] = WAITED;
      delete files["/proc/720/stat"];
      // Two seconds of work in five minutes, where its thousand were said again: 334.
      expect((await look()).load.account).toMatchObject({ processes: 2, cpu: 1 });
      linux.tick(300_000, 20);
      expect((await look()).load.account.cpu).toBe(0);
    });

    it("is counted once where it ended after its parent's file was read: that file is read again", async () => {
      const files: Record<string, string> = begun();
      const linux = machineOf("linux", { ps: LISTED }, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const said = await linux.machine.read(path);
          // It ends as soon as the parent's file is read for the second listing.
          if (second && path === "/proc/700/stat") {
            files["/proc/700/stat"] = WAITED;
            delete files["/proc/720/stat"];
          }
          return said;
        },
      });
      await look();
      // A process's file is read before those of what it started.
      expect(linux.reads).toEqual(["/proc/700/stat", "/proc/720/stat", "/proc/meminfo"]);
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      expect((await look()).load.account.cpu).toBe(1);
      expect(linux.reads).toEqual([
        "/proc/700/stat",
        "/proc/720/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
      // Nothing of it is left for the stretch after: it was handed on in this one.
      linux.tick(300_000, 20);
      expect((await look()).load.account.cpu).toBe(0);
    });

    it("is counted once where it was read as there and ended before its parent's file was read again", async () => {
      // Another child beside the build, which had used five hundred seconds and used fifteen
      // more; the build used thirty more. The other's file is gone when it is read, so the
      // runner's is read again, and by then the build has ended too.
      const files: Record<string, string> = {
        ...begun(),
        "/proc/730/stat": stat(730, 700, 50_000, 0, 7100),
      };
      const linux = machineOf(
        "linux",
        { ps: `${LISTED}502 730 700 4096 00:10:00 00:08:20 cc1\n` },
        files,
      );
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const said = await linux.machine.read(path);
          if (second && linux.reads.length === 1) {
            // The other child ends once the runner's file is read.
            delete files["/proc/730/stat"];
            files["/proc/700/stat"] = stat(700, 1, 1200, 51_500, 5000);
          } else if (second && linux.reads.length === 3) {
            // The build ends once the other's file was found gone.
            delete files["/proc/720/stat"];
            files["/proc/700/stat"] = stat(700, 1, 1200, 51_500 + 103_000, 5000);
          }
          return said;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      // Forty-five seconds of work in five minutes.
      expect((await look()).load.account.cpu).toBe(15);
      expect(linux.reads).toEqual([
        "/proc/700/stat",
        "/proc/720/stat",
        "/proc/730/stat",
        // The runner's again, and the child that was there when its file was first read.
        "/proc/700/stat",
        "/proc/720/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
    });
  });

  describe("a child whose parent ended while a listing was taken (ADR-0349)", () => {
    // The account's own first process, which is handed whatever is left without a parent; the
    // runner under it; a shell the runner ran, and a build under the shell, which had used a
    // thousand seconds at the first look. The command is stopped: its shell ends at once and
    // the runner waits for it, the build a moment later, as the first process's child.
    const FIRST =
      "502 600 1 20480 10-00:00:00 00:00:30 systemd\n502 700 600 61440 02:10:05 00:00:12 node\n";
    const COMMAND =
      "502 710 700 4096 00:20:00 00:00:00 bash\n502 720 710 40000 00:20:00 00:16:40 make\n";
    const begun = (): Record<string, string> => ({
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/600/stat": stat(600, 1, 3000, 0, 100),
      "/proc/700/stat": stat(700, 600, 1200, 0, 5000),
      "/proc/710/stat": stat(710, 700, 10, 0, 7000),
      "/proc/720/stat": stat(720, 710, 100_000, 0, 7001),
    });
    /** The runner once it waited for the shell: a tenth of a second, all the shell ever used. */
    const SHELL_WAITED = stat(700, 600, 1200, 10, 5000);
    /** The first process once it waited for the build, which used two seconds more. */
    const BUILD_WAITED = stat(600, 1, 3000, 100_200, 100);

    it("is counted once where its parent's file was gone and its own still there", async () => {
      const said: Record<string, string> = { ps: FIRST + COMMAND };
      const files = begun();
      const linux = machineOf("linux", said, files);
      const look = createLoadLook(linux.machine);
      await look();
      // The listing names both. By the time the files are read the shell is gone, and the
      // build, two seconds on, says in its own file that the first process is its parent.
      linux.tick(300_000, 20);
      delete files["/proc/710/stat"];
      files["/proc/700/stat"] = SHELL_WAITED;
      files["/proc/720/stat"] = stat(720, 600, 100_200, 0, 7001);
      linux.reads.length = 0;
      expect((await look()).load.account).toMatchObject({ processes: 4, cpu: 1 });
      // Every listed process above the one that ended is read again, from the top.
      expect(linux.reads).toEqual([
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/710/stat",
        "/proc/720/stat",
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
      // The build ends three seconds on and the first process is handed its whole life: what
      // was counted of it while it ran is taken off, by who its own file said had started it.
      linux.tick(300_000, 20);
      said.ps = FIRST;
      delete files["/proc/720/stat"];
      files["/proc/600/stat"] = stat(600, 1, 3000, 100_500, 100);
      expect((await look()).load.account).toMatchObject({ processes: 2, cpu: 1 });
    });

    it("is counted once where both ended after the first process's file was read", async () => {
      const said: Record<string, string> = { ps: FIRST + COMMAND };
      const files = begun();
      const linux = machineOf("linux", said, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 1) {
            // Both end once the first process's file is read.
            delete files["/proc/710/stat"];
            delete files["/proc/720/stat"];
            files["/proc/700/stat"] = SHELL_WAITED;
            files["/proc/600/stat"] = BUILD_WAITED;
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      // Two seconds of work in five minutes: the first process's file is read again, though
      // the build's parent, whose file is gone too, is not there to lead to it.
      expect((await look()).load.account.cpu).toBe(1);
      expect(linux.reads).toEqual([
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/710/stat",
        "/proc/720/stat",
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
      // Nothing of the build is left for the stretch after: it was handed on in this one.
      linux.tick(300_000, 20);
      second = false;
      said.ps = FIRST;
      expect((await look()).load.account.cpu).toBe(0);
    });

    it("is counted once where it ended after its own file was read, far under the process that waited for it", async () => {
      // Another command beside the first, whose child's file is the last one read.
      const OTHER =
        "502 730 700 4096 00:10:00 00:00:00 bash\n502 731 730 4096 00:00:05 00:00:01 git\n";
      const files: Record<string, string> = {
        ...begun(),
        "/proc/730/stat": stat(730, 700, 10, 0, 7100),
        "/proc/731/stat": stat(731, 730, 100, 0, 9000),
      };
      const linux = machineOf("linux", { ps: FIRST + COMMAND + OTHER }, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 5) {
            // The first command is stopped once the build's file was read as there, and the
            // other command's child ends, which used half a second more.
            delete files["/proc/710/stat"];
            delete files["/proc/720/stat"];
            delete files["/proc/731/stat"];
            files["/proc/700/stat"] = SHELL_WAITED;
            files["/proc/600/stat"] = BUILD_WAITED;
            files["/proc/730/stat"] = stat(730, 700, 10, 150, 7100);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      // Two and a half seconds of work in five minutes, where the build's thousand were said
      // again: the runner and its other command stand between the build and who waited for it.
      expect((await look()).load.account.cpu).toBe(1);
      expect(linux.reads).toEqual([
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/710/stat",
        "/proc/730/stat",
        "/proc/720/stat",
        "/proc/731/stat",
        // All above the one whose file was gone, from the top: each was handed something.
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/730/stat",
        // So everything under them that was read as there is looked for again.
        "/proc/710/stat",
        "/proc/720/stat",
        // And all above those two, which were handed nothing more.
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
    });

    it("looks again for all that is under a process that was handed something: a build and its compiler that both ended after they were read are counted once", async () => {
      // The runner; a build with its compiler, which had used a thousand seconds and five
      // hundred; and another command, whose child's file is the last one read.
      const tree = [
        "502 700 1 61440 02:10:05 00:00:12 node",
        "502 720 700 4096 00:20:00 00:16:40 make",
        "502 721 720 30000 00:10:00 00:08:20 cc1",
        "502 730 700 4096 00:10:00 00:00:00 bash",
        "502 731 730 4096 00:00:05 00:00:01 git",
      ];
      const files: Record<string, string> = {
        "/proc/meminfo": "MemAvailable: 1024 kB\n",
        "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
        "/proc/720/stat": stat(720, 700, 100_000, 0, 7000),
        "/proc/721/stat": stat(721, 720, 50_000, 0, 7500),
        "/proc/730/stat": stat(730, 700, 10, 0, 7100),
        "/proc/731/stat": stat(731, 730, 100, 0, 9000),
      };
      const linux = machineOf("linux", { ps: `${tree.join("\n")}\n` }, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 4) {
            // Once the compiler's file was read as there: it ends, fifteen seconds on, then
            // the build, thirty on, and the runner is handed both; the other's child ends too.
            delete files["/proc/720/stat"];
            delete files["/proc/721/stat"];
            delete files["/proc/731/stat"];
            files["/proc/700/stat"] = stat(700, 1, 1200, 103_000 + 51_500, 5000);
            files["/proc/730/stat"] = stat(730, 700, 10, 150, 7100);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      // Forty-five and a half seconds of work in five minutes.
      expect((await look()).load.account.cpu).toBe(15);
      expect(linux.reads).toEqual([
        "/proc/700/stat",
        "/proc/720/stat",
        "/proc/730/stat",
        "/proc/721/stat",
        "/proc/731/stat",
        "/proc/700/stat",
        "/proc/730/stat",
        // The build, and the compiler under it, which no file that was gone led to.
        "/proc/720/stat",
        "/proc/721/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
    });

    it("goes by the parent a second look at a process's file says", async () => {
      const OTHER = "502 730 710 4096 00:20:00 00:00:01 git\n";
      const said: Record<string, string> = { ps: FIRST + COMMAND + OTHER };
      const files: Record<string, string> = {
        ...begun(),
        "/proc/730/stat": stat(730, 710, 100, 0, 7002),
      };
      const linux = machineOf("linux", said, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 4) {
            // The command is stopped once the build's file was read under its shell: the shell
            // and the other child end at once, and the build is the first process's by then.
            delete files["/proc/710/stat"];
            delete files["/proc/730/stat"];
            files["/proc/700/stat"] = SHELL_WAITED;
            files["/proc/600/stat"] = stat(600, 1, 3000, 100, 100);
            files["/proc/720/stat"] = stat(720, 600, 100_200, 0, 7001);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      expect((await look()).load.account.cpu).toBe(0);
      expect(linux.reads.filter((path) => path === "/proc/720/stat")).toHaveLength(2);
      // The build ends, three seconds of work after it was first read: the first process is
      // handed all of it, and the thousand seconds counted of it before are taken off there.
      second = false;
      linux.tick(300_000, 20);
      said.ps = FIRST;
      delete files["/proc/720/stat"];
      files["/proc/600/stat"] = stat(600, 1, 3000, 100 + 100_300, 100);
      expect((await look()).load.account.cpu).toBe(1);
    });

    it("looks under one a second look finds gone as well, which may have handed on too little to be seen", async () => {
      // As above, where the shell and its other child used less than the hundredth of a second
      // a file counts by: nothing above them says that it was handed anything.
      const said: Record<string, string> = {
        ps: `${FIRST}${COMMAND}502 730 710 4096 00:20:00 00:00:00 sleep\n`,
      };
      const files: Record<string, string> = {
        ...begun(),
        "/proc/710/stat": stat(710, 700, 0, 0, 7000),
        "/proc/730/stat": stat(730, 710, 0, 0, 7002),
      };
      const linux = machineOf("linux", said, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 4) {
            delete files["/proc/710/stat"];
            delete files["/proc/730/stat"];
            files["/proc/720/stat"] = stat(720, 600, 100_200, 0, 7001);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      expect((await look()).load.account.cpu).toBe(0);
      expect(linux.reads.slice(5)).toEqual([
        // Above the one whose file was gone, where its shell is gone too; then what was under
        // that, and what is above it.
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/710/stat",
        "/proc/720/stat",
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
      second = false;
      linux.tick(300_000, 20);
      said.ps = FIRST;
      delete files["/proc/720/stat"];
      files["/proc/600/stat"] = stat(600, 1, 3000, 100_300, 100);
      expect((await look()).load.account.cpu).toBe(1);
    });

    it("looks under the first process for what a session let into a container from outside left behind", async () => {
      // The container's first process runs under the account, the runner under it. The session
      // has no parent there: its shell, a build that had used a thousand seconds, and another.
      const ps =
        "502 1 0 4096 03:00:00 00:00:01 tini\n502 700 1 61440 02:10:05 00:00:12 node\n502 900 0 4096 00:20:00 00:00:00 bash\n502 910 900 40000 00:20:00 00:16:40 make\n502 920 900 4096 00:20:00 00:00:01 git\n";
      const files: Record<string, string> = {
        "/proc/meminfo": "MemAvailable: 1024 kB\n",
        "/proc/1/stat": stat(1, 0, 100, 0, 1),
        "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
        "/proc/900/stat": stat(900, 0, 10, 0, 7000),
        "/proc/910/stat": stat(910, 900, 100_000, 0, 7001),
        "/proc/920/stat": stat(920, 900, 100, 0, 7002),
      };
      const linux = machineOf("linux", { ps }, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 4) {
            // The session ends once the build's file was read, and the first process waits
            // for the two its shell left behind: the build had used two seconds more.
            delete files["/proc/900/stat"];
            delete files["/proc/910/stat"];
            delete files["/proc/920/stat"];
            files["/proc/1/stat"] = stat(1, 0, 100, 100_200 + 100, 1);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      expect((await look()).load.account.cpu).toBe(1);
      expect(linux.reads).toEqual([
        "/proc/1/stat",
        "/proc/700/stat",
        "/proc/900/stat",
        "/proc/910/stat",
        "/proc/920/stat",
        // Above what is gone: the first process, and the shell. Then all under the first.
        "/proc/1/stat",
        "/proc/900/stat",
        "/proc/700/stat",
        "/proc/910/stat",
        // The shell and the build are gone too: the first process once more, handed no more.
        "/proc/1/stat",
        "/proc/meminfo",
      ]);
      linux.tick(300_000, 20);
      expect((await look()).load.account.cpu).toBe(0);
    });

    it("leaves one let into a container from outside without a parent when it looks at its file again", async () => {
      // The container's first process runs under the account, and so does a session let in,
      // with a thousand seconds behind it. A child of the first process ends once that one's
      // file was read, so all that is under it is looked for again, the session among it.
      const said = {
        ps: "502 1 0 4096 03:00:00 00:00:01 tini\n502 700 1 61440 02:10:05 00:00:12 node\n502 730 1 4096 00:20:00 00:00:01 git\n502 900 0 4096 00:20:00 00:16:40 bash\n",
      };
      const files: Record<string, string> = {
        "/proc/meminfo": "MemAvailable: 1024 kB\n",
        "/proc/1/stat": stat(1, 0, 100, 0, 1),
        "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
        "/proc/730/stat": stat(730, 1, 100, 0, 7002),
        "/proc/900/stat": stat(900, 0, 100_000, 0, 7000),
      };
      const linux = machineOf("linux", said, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 1) {
            delete files["/proc/730/stat"];
            files["/proc/1/stat"] = stat(1, 0, 100, 100, 1);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      expect((await look()).load.account.cpu).toBe(0);
      expect(linux.reads.filter((path) => path === "/proc/900/stat")).toHaveLength(2);
      // The session ends, which nobody here waits for, and the runner is handed thirty seconds
      // of its own commands: nothing of the session's is held against them.
      linux.tick(300_000, 20);
      delete files["/proc/900/stat"];
      files["/proc/700/stat"] = stat(700, 1, 1200, 3000, 5000);
      expect((await look()).load.account.cpu).toBe(10);
    });

    it("looks for none of the kernel's own threads again under root's first process", async () => {
      // A runner of root's, whose listing holds the kernel's threads: they have no parent there,
      // as one let in from outside has none. A command left to the first process ends once that
      // one's file was read.
      const ps =
        "0 1 0 12000 10-00:00:00 00:10:00 systemd\n0 2 0 0 10-00:00:00 00:00:00 kthreadd\n0 10 2 0 10-00:00:00 00:00:00 kworker/0:0\n0 11 2 0 10-00:00:00 00:00:00 ksoftirqd/0\n0 700 1 61440 02:10:05 00:00:12 node\n0 730 1 4096 00:20:00 00:00:01 git\n";
      const files: Record<string, string> = {
        "/proc/meminfo": "MemAvailable: 1024 kB\n",
        "/proc/1/stat": stat(1, 0, 60_000, 0, 1),
        "/proc/2/stat": stat(2, 0, 0, 0, 1),
        "/proc/10/stat": stat(10, 2, 0, 0, 1),
        "/proc/11/stat": stat(11, 2, 0, 0, 1),
        "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
        "/proc/730/stat": stat(730, 1, 100, 0, 7002),
      };
      const linux = machineOf("linux", { ps }, files);
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        uid: 0,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 1) {
            delete files["/proc/730/stat"];
            files["/proc/1/stat"] = stat(1, 0, 60_000, 100, 1);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      await look();
      expect(linux.reads).toEqual([
        "/proc/1/stat",
        "/proc/2/stat",
        "/proc/700/stat",
        "/proc/730/stat",
        "/proc/10/stat",
        "/proc/11/stat",
        // Above the one that is gone, and what else is under it: no thread of the kernel's.
        "/proc/1/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
    });

    it("looks for nothing again under a process that was handed nothing since it was read", async () => {
      // The runner's own listing program is always gone when the files are read, and was
      // waited for before the first of them: the runner's file says what it said.
      const files: Record<string, string> = {
        ...begun(),
        "/proc/730/stat": stat(730, 700, 10, 0, 7100),
      };
      const linux = machineOf(
        "linux",
        {
          ps: `${FIRST}${COMMAND}502 730 700 4096 00:10:00 00:00:00 bash\n502 740 700 1024 00:00 00:00:00 ps\n`,
        },
        files,
      );
      await createLoadLook(linux.machine)();
      expect(linux.reads).toEqual([
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/710/stat",
        "/proc/730/stat",
        "/proc/740/stat",
        "/proc/720/stat",
        // The two above the listing program, and none of what else they started.
        "/proc/600/stat",
        "/proc/700/stat",
        "/proc/meminfo",
      ]);
    });

    it("reads at most 64 files more in a listing, however many it would look for again", async () => {
      // The runner and a hundred commands; one ends once the runner's file is read, and
      // the runner is handed its four seconds, three more than were counted of it.
      const many = Array.from({ length: 100 }, (_, at) => 1000 + at);
      const files: Record<string, string> = {
        "/proc/meminfo": "MemAvailable: 1024 kB\n",
        "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
        ...Object.fromEntries(
          many.map((pid) => [`/proc/${pid}/stat`, stat(pid, 700, 100, 0, 8000 + pid)]),
        ),
      };
      const listed = many.map((pid) => `502 ${pid} 700 4096 00:10:00 00:00:01 sh`).join("\n");
      const linux = machineOf(
        "linux",
        { ps: `502 700 1 61440 02:10:05 00:00:12 node\n${listed}\n` },
        files,
      );
      let second = false;
      const look = createLoadLook({
        ...linux.machine,
        read: async (path) => {
          const read = await linux.machine.read(path);
          if (second && linux.reads.length === 1) {
            delete files["/proc/1000/stat"];
            files["/proc/700/stat"] = stat(700, 1, 1200, 400, 5000);
          }
          return read;
        },
      });
      await look();
      linux.tick(300_000, 20);
      second = true;
      linux.reads.length = 0;
      expect((await look()).load.account.cpu).toBe(1);
      // Each once; then the runner's again, and of the ninety-nine still there as many as
      // the rest of the sixty-four allows.
      const read = linux.reads.filter((path) => path.endsWith("/stat"));
      expect(read).toHaveLength(101 + 64);
      expect(read.slice(101, 103)).toEqual(["/proc/700/stat", "/proc/1001/stat"]);
    });

    it("reads no more than those 64 of the line above one that ended, however long the line", async () => {
      // The runner, and a hundred processes each started by the one before it, the last gone.
      const line = Array.from({ length: 100 }, (_, at) => 1000 + at);
      const above = (pid: number) => (pid === 1000 ? 700 : pid - 1);
      const files: Record<string, string> = {
        "/proc/meminfo": "MemAvailable: 1024 kB\n",
        "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
        ...Object.fromEntries(
          line.map((pid) => [`/proc/${pid}/stat`, stat(pid, above(pid), 100, 0, 8000 + pid)]),
        ),
      };
      const listed = line.map((pid) => `502 ${pid} ${above(pid)} 4096 00:10:00 00:00:01 sh`);
      const linux = machineOf(
        "linux",
        { ps: `502 700 1 61440 02:10:05 00:00:12 node\n${listed.join("\n")}\n` },
        files,
      );
      delete files["/proc/1099/stat"];
      await createLoadLook(linux.machine)();
      const read = linux.reads.filter((path) => path.endsWith("/stat"));
      expect(read).toHaveLength(101 + 64);
      expect(read.slice(101, 103)).toEqual(["/proc/700/stat", "/proc/1000/stat"]);
    });
  });

  it("reads every listed process's file where a listing names parents in a ring, and ends (ADR-0349)", async () => {
    // No system makes a ring, and a listing is text all the same: two that name each other.
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/710/stat": stat(710, 720, 100, 0, 6000),
      "/proc/720/stat": stat(720, 710, 100, 0, 6001),
    };
    const ring =
      "502 700 1 61440 02:10:05 00:00:12 node\n502 710 720 4096 01:00:00 00:00:01 bash\n502 720 710 4096 01:00:00 00:00:01 bash\n";
    const linux = machineOf("linux", { ps: ring }, files);
    const look = createLoadLook(linux.machine);
    await look();
    expect(linux.reads).toEqual([
      "/proc/700/stat",
      "/proc/710/stat",
      "/proc/720/stat",
      "/proc/meminfo",
    ]);
    // One of the two is gone: the other, above it and under it at once, is read again once.
    linux.tick(300_000, 20);
    delete files["/proc/720/stat"];
    files["/proc/710/stat"] = stat(710, 720, 400, 0, 6000);
    const again = [
      "/proc/700/stat",
      "/proc/710/stat",
      "/proc/720/stat",
      "/proc/710/stat",
      "/proc/meminfo",
    ];
    linux.reads.length = 0;
    expect((await look()).load.account).toMatchObject({ processes: 3, cpu: 1 });
    expect(linux.reads).toEqual(again);
  });

  it("ends its second look in a ring as well, where one of it was handed something (ADR-0349)", async () => {
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/710/stat": stat(710, 720, 100, 0, 6000),
    };
    const ring =
      "502 700 1 61440 02:10:05 00:00:12 node\n502 710 720 4096 01:00:00 00:00:01 bash\n502 720 710 4096 01:00:00 00:00:01 bash\n";
    const linux = machineOf("linux", { ps: ring }, files);
    const look = createLoadLook({
      ...linux.machine,
      read: async (path) => {
        const read = await linux.machine.read(path);
        if (path === "/proc/720/stat") {
          // The other waited for it: all that is under the other is looked for again, itself too.
          files["/proc/710/stat"] = stat(710, 720, 100, 100, 6000);
        }
        return read;
      },
    });
    await look();
    expect(linux.reads).toEqual([
      "/proc/700/stat",
      "/proc/710/stat",
      "/proc/720/stat",
      "/proc/710/stat",
      "/proc/meminfo",
    ]);
  });

  it("follows on Linux what the account's processes started under another account, for its work alone (ADR-0349)", async () => {
    // The system's own, the runner with its product, and a build the product runs through
    // `sudo`, which had used a hundred seconds at the first look.
    const system =
      "0 1 0 12000 10-00:00:00 00:10:00 systemd\n0 300 1 90000 10-00:00:00 05:00:00 dockerd\n";
    const own =
      "502 700 1 61440 02:10:05 00:00:12 node\n502 710 700 512000 02:10:00 00:04:01 claude\n";
    const build = "0 800 710 8000 00:30 00:00:00 sudo\n0 801 800 40000 00:30 00:01:40 make\n";
    const said: Record<string, string> = { ps: system + own + build };
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/710/stat": stat(710, 700, 24_100, 0, 5100),
      "/proc/800/stat": stat(800, 710, 0, 0, 9000),
      "/proc/801/stat": stat(801, 800, 10_000, 0, 9001),
    };
    const linux = machineOf("linux", said, files);
    const look = createLoadLook(linux.machine);
    const first = (await look()).load.account;
    // One listing, of the whole machine; the account's own processes alone are said of it.
    expect(linux.ran).toEqual([WHOLE]);
    expect(first).toMatchObject({ processes: 2, memory: (61_440 + 512_000) * 1024, cpu: null });
    // Five minutes on the build has used ten minutes more, two cores' work, while it runs.
    linux.tick(300_000, 30);
    files["/proc/801/stat"] = stat(801, 800, 70_000, 0, 9001);
    expect((await look()).load.account).toMatchObject({ processes: 2, cpu: 200 });
    // It uses fifty seconds more and ends: the product is handed its whole life through
    // `sudo`, and what was counted of it while it ran is not counted again.
    linux.tick(300_000, 30);
    said.ps = system + own;
    files["/proc/710/stat"] = stat(710, 700, 24_100, 75_000, 5100);
    expect((await look()).load.account).toMatchObject({ processes: 2, cpu: 17 });
    // Nothing is read of a process the account did not start.
    expect(linux.reads.filter((path) => /\/(1|300)\/stat$/.test(path))).toEqual([]);
  });

  it("follows nothing for a runner of root's, under whose first process every account's processes hang (ADR-0349)", async () => {
    // Root's own, the runner among them, and another account's session with a build in it,
    // which had used a thousand seconds at the first look.
    const system =
      "0 1 0 12000 10-00:00:00 00:10:00 systemd\n0 700 1 61440 02:10:05 00:00:12 node\n";
    const other =
      "1000 900 1 9000 02:00:00 00:00:01 systemd\n1000 910 900 40000 00:30:00 00:16:40 make\n";
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/1/stat": stat(1, 0, 60_000, 0, 1),
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
      "/proc/900/stat": stat(900, 1, 100, 0, 8000),
      "/proc/910/stat": stat(910, 900, 100_000, 0, 9000),
    };
    const linux = machineOf("linux", { ps: system + other }, files);
    const look = createLoadLook({ ...linux.machine, uid: 0 });
    expect((await look()).load.account).toMatchObject({ processes: 2, cpu: null });
    // Five minutes on the other account's build has used ten minutes more, two cores' work:
    // none of it is root's, whose own processes did nothing.
    linux.tick(300_000, 30);
    files["/proc/910/stat"] = stat(910, 900, 160_000, 0, 9000);
    expect((await look()).load.account).toMatchObject({ processes: 2, cpu: 0 });
    // Nothing is read or kept of a process of another account's.
    expect(linux.reads.filter((path) => /\/(900|910)\/stat$/.test(path))).toEqual([]);
  });

  it("lists the account's own processes on Linux where the machine's whole listing is longer than is read", async () => {
    const own = " 700 1 61440 02:10:05 00:00:12 node\n 431 1 409600 17-03:20:11 05:01:15 node\n";
    const linux = machineOf("linux", {
      [WHOLE]: "0 1 0 12000 10-00:00:00 00:10:00 systemd\n".repeat(MAX_LISTING_LINES + 1),
      [OWN]: own,
    });
    const { load } = await createLoadLook(linux.machine)();
    expect(linux.ran).toEqual([WHOLE, OWN]);
    expect(load.account.processes).toBe(2);
  });

  it("reads on Linux each process's own file for its time and its ended children's, and counts what ended between two looks", async () => {
    const files: Record<string, string> = {
      "/proc/meminfo": "MemAvailable: 1024 kB\n",
      "/proc/700/stat": stat(700, 1, 1200, 0, 5000),
    };
    const linux = machineOf(
      "linux",
      {
        ps: "502 700 1 61440 02:10:05 00:00:12 node\n502 431 1 409600 17-03:20:11 05:01:15 node\n",
      },
      files,
    );
    const look = createLoadLook(linux.machine);
    expect((await look()).load.account.cpu).toBeNull();
    // Five minutes on the listing says what it said, to the second; the runner's own file
    // says that it used three seconds more, and was handed forty-five by children that ended.
    linux.tick(300_000, 20);
    files["/proc/700/stat"] = stat(700, 1, 1500, 4500, 5000);
    expect((await look()).load.account.cpu).toBe(16);
    // A process whose file is gone by the time it is read is said as the listing had it, and
    // is one that ended for the count.
    linux.tick(300_000, 20);
    delete files["/proc/700/stat"];
    expect((await look()).load.account).toMatchObject({ processes: 2, cpu: 0 });
  });

  it("names the largest that last up to what a page lists, and counts every one", async () => {
    const lines = Array.from(
      { length: MAX_LASTING_SAID + 3 },
      (_, at) => `502 ${900 + at} 1 ${409_600 - at * 1024} 2-00:00:00 00:01:00 server-${at}`,
    );
    const linux = machineOf("linux", {
      ps: ["502 700 1 61440 02:10:05 00:00:12 node", ...lines].join("\n"),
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
      {
        ps: "502 700 1 61440 02:10:05 00:00:12 node\n502 431 1 409600 17-03:20:11 05:01:15 node\n",
      },
      { "/proc/meminfo": "MemAvailable: 1024 kB\nSwapTotal: 2048 kB\nSwapFree: 2048 kB\n" },
    );
    const { load } = await createLoadLook(linux.machine)();
    expect(linux.ran).toEqual([WHOLE]);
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
