import { describe, expect, it } from "vitest";
import {
  busyBetween,
  LASTING_AFTER_MS,
  LASTING_FLOOR_BYTES,
  type LastingSeen,
  lastingOf,
  lastingWords,
  linuxMemory,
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

describe("the work done between two looks", () => {
  const at = (pid: number, worked: number | undefined) => ({
    pid,
    parent: 1,
    memory: 0,
    elapsed: 1000,
    worked,
    program: "p",
  });

  it("is the processor time used since, over the time between, in hundredths of one core", () => {
    const before = { at: 0, listed: [at(1, 1000), at(2, 0), at(3, 500)] };
    // A minute on: one worked half of it, one all of it on two cores, one is gone, one is new.
    const now = { at: 60_000, listed: [at(1, 31_000), at(2, 120_000), at(4, 9000)] };
    expect(workedBetween(before, now)).toBe(250);
    expect(workedBetween(undefined, now)).toBeNull();
    expect(workedBetween({ at: 59_500, listed: [] }, now)).toBeNull();
  });

  it("counts nothing for a number another process holds since, or a time that did not read", () => {
    const before = { at: 0, listed: [at(1, 50_000), at(2, 100)] };
    const now = { at: 60_000, listed: [at(1, 20), at(2, undefined)] };
    expect(workedBetween(before, now)).toBe(0);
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
    /** Moves the clock on, the cores at work for `busy` of every hundred of their time since. */
    tick(ms: number, busy?: number): void;
  } {
    const ran: string[] = [];
    let now = NOW;
    let spent = { busy: 4_000_000, idle: 60_000_000 };
    return {
      ran,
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
