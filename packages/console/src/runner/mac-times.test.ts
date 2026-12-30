import { execFileSync, spawnSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { type ListedProcess, LOAD_LOOK_MS, MAX_LISTING_BYTES } from "./load.js";
import { MAC_TIMES_SCRIPT, macTimes, macTimesAsked, withMacTimes } from "./mac-times.js";
import {
  APPLE_TICKS,
  INTEL_TICKS,
  macAnswer,
  macBaseBytes,
  macUsageBytes,
} from "./testing/mac-times.js";

// ADR-0349: what a Mac says of a process's own time, its ended children's and its start.

const APPLE = macBaseBytes(125, 3).toString("base64");
/** A process that used 1.5 s itself, was handed 4 s of its ended children, and started 90 s after the machine did. */
const used = (ticks: number): string =>
  macUsageBytes({
    ri_user_time: 1200 * ticks,
    ri_system_time: 300 * ticks,
    ri_proc_start_abstime: 90_000 * ticks,
    ri_child_user_time: 3000 * ticks,
    ri_child_system_time: 1000 * ticks,
  }).toString("base64");

describe("what a Mac says of its processes' times, read as text someone else wrote", () => {
  it("reads the times at their places in the system's layout, by the length of a tick the machine says", () => {
    const apple = macTimes(`${APPLE}\n700 ${used(APPLE_TICKS)}\n`)?.get(700);
    expect(apple).toEqual({ worked: 1500, ended: 4000, started: 90_000 * APPLE_TICKS });
    // On Intel's chips a tick is a nanosecond: the same times, of forty times as many ticks.
    const intel = macBaseBytes(1, 1).toString("base64");
    expect(macTimes(`${intel}\n700 ${used(INTEL_TICKS)}\n`)?.get(700)).toEqual({
      worked: 1500,
      ended: 4000,
      started: 90_000 * INTEL_TICKS,
    });
  });

  it("tells one that is gone from one it says nothing of, and lets go of a line that does not read", () => {
    const read = macTimes(
      [
        APPLE,
        `700 ${used(APPLE_TICKS)}`,
        "710 -",
        "711 AAAA",
        `712 ${used(APPLE_TICKS)}AAAA`,
        `x13 ${used(APPLE_TICKS)}`,
        `714 ${used(APPLE_TICKS).replace(/^.{4}/, "<!>&")}`,
        "",
      ].join("\n"),
    );
    expect([...(read ?? new Map()).keys()]).toEqual([700, 710]);
    expect(read?.get(710)).toBeNull();
  });

  it("reads nothing where the length of a tick does not read, or an answer is longer than is read", () => {
    const line = `700 ${used(APPLE_TICKS)}`;
    for (const base of [
      "",
      "-",
      "AAAA",
      "execution error: Error: ReferenceError",
      macBaseBytes(125, 0).toString("base64"),
      macBaseBytes(0, 3).toString("base64"),
    ]) {
      expect(macTimes(`${base}\n${line}\n`), base).toBeUndefined();
    }
    expect(macTimes("")).toBeUndefined();
    const long = `${APPLE}\n${line}\n`;
    expect(macTimes(long.padEnd(MAX_LISTING_BYTES, "\n"))?.size).toBe(1);
    expect(macTimes(long.padEnd(MAX_LISTING_BYTES + 1, "\n"))).toBeUndefined();
  });
});

describe("a Mac's listing with what each process says of itself", () => {
  const one = (pid: number, parent: number, worked: number): ListedProcess => ({
    pid,
    parent,
    memory: 1024,
    elapsed: 60_000,
    worked,
    program: "/usr/local/bin/node",
  });
  const listed = [one(700, 1, 12_400), one(710, 700, 240_000), one(720, 710, 3000)];

  it("says of each its own time, its ended children's and its start, leaves out what is gone, and keeps one nothing is said of as it was listed", () => {
    const [runner, product, gone] = listed;
    const said = withMacTimes(
      [...listed, one(730, 710, 5)],
      macAnswer({ 700: [12_404, 900, 5000], 710: [240_016, 80_000, 6000], 720: "gone" }),
      700,
    );
    expect(said).toEqual([
      { ...runner, worked: 12_404, ended: 900, started: 5000 * APPLE_TICKS },
      { ...product, worked: 240_016, ended: 80_000, started: 6000 * APPLE_TICKS },
      one(730, 710, 5),
    ]);
    expect(said?.some((there) => there.pid === gone?.pid)).toBe(false);
  });

  it("is none where the answer does not say the runner itself, which is always there", () => {
    // A system that lets the script look at no process, and one that answers of others alone.
    expect(withMacTimes(listed, macAnswer({ 700: "gone", 710: "gone" }), 700)).toBeUndefined();
    expect(withMacTimes(listed, macAnswer({ 710: [240_016, 0, 1] }), 700)).toBeUndefined();
    expect(withMacTimes(listed, "", 700)).toBeUndefined();
  });

  it("is none where the times are in another unit than the machine says", () => {
    // As for a program of Intel's on Apple's chip: it is told that a tick is a nanosecond,
    // and the system hands it the chip's own ticks all the same.
    const translated = macAnswer({ 700: [12_404, 0, 1], 710: [240_016, 0, 1] }).replace(
      APPLE,
      macBaseBytes(1, 1).toString("base64"),
    );
    expect(withMacTimes(listed, translated, 700)).toBeUndefined();
  });
});

describe("the script a Mac runs", () => {
  /** The script as a Mac runs it, with the system played: each time a process is asked for, what `usage` says. */
  function ranWith(
    pids: readonly string[],
    usage: (pid: number, asked: number) => Buffer | undefined,
  ): { readonly out: string; readonly asked: number[] } {
    const asked: number[] = [];
    const bound: string[] = [];
    const bridge = {
      NSMutableData: {
        dataWithLength(length: number) {
          const bytes = Buffer.alloc(length);
          return {
            mutableBytes: bytes,
            base64EncodedStringWithOptions: () => ({ wrapped: bytes.toString("base64") }),
          };
        },
      },
      mach_timebase_info(at: Buffer) {
        macBaseBytes(125, 3).copy(at);
        return 0;
      },
      proc_pid_rusage(pid: unknown, flavor: unknown, at: Buffer) {
        expect([typeof pid, flavor, at.length]).toEqual(["number", 2, 160]);
        const said = usage(Number(pid), asked.filter((one) => one === pid).length);
        asked.push(Number(pid));
        said?.copy(at);
        return said === undefined ? -1 : 0;
      },
    };
    const out = runInNewContext(`${MAC_TIMES_SCRIPT}\nrun(pids);`, {
      pids: [...pids],
      $: bridge,
      ObjC: {
        import: () => undefined,
        bindFunction: (name: string) => bound.push(name),
        unwrap: (one: { readonly wrapped: string }) => one.wrapped,
      },
    }) as string;
    expect(bound).toEqual(["mach_timebase_info", "proc_pid_rusage"]);
    return { out, asked };
  }
  const usage = (worked: number): Buffer =>
    macUsageBytes({
      ri_user_time: worked * APPLE_TICKS,
      ri_system_time: 0,
      ri_child_user_time: 0,
      ri_child_system_time: 0,
    });

  it("is handed to the system's own program as words, each process by its number", () => {
    expect(macTimesAsked([700, 710])).toEqual([
      "-l",
      "JavaScript",
      "-e",
      MAC_TIMES_SCRIPT,
      "700",
      "710",
    ]);
  });

  it("asks once of each where all are there", () => {
    const { out, asked } = ranWith(["700", "710"], (pid) => usage(pid));
    expect(asked).toEqual([700, 710]);
    expect([...(macTimes(out) ?? [])].map(([pid, one]) => [pid, one?.worked])).toEqual([
      [700, 700],
      [710, 710],
    ]);
  });

  it("asks again of those that are there where one was gone, since whoever waited for it was handed its time by then", () => {
    // The third was waited for before it was asked, and the second right after the first pass.
    const { out, asked } = ranWith(["700", "710", "720"], (pid, before) =>
      pid === 720 || (pid === 710 && before === 1) ? undefined : usage(pid + before),
    );
    expect(asked).toEqual([700, 710, 720, 700, 710, 700]);
    expect([...(macTimes(out) ?? [])].map(([pid, one]) => [pid, one?.worked])).toEqual([
      [700, 702],
      [710, undefined],
      [720, undefined],
    ]);
  });

  // The system is played in every other test here: this one is the only that asks a real one.
  it.skipIf(process.platform !== "darwin")(
    "says on a Mac what this process used, what a child it waited for had, and nothing of one of root's",
    () => {
      // As the runner asks: in its time, with no more of the environment, and beside the
      // system's first process, which is root's and is refused.
      const ask = () => {
        const said = macTimes(
          execFileSync("/usr/bin/osascript", macTimesAsked([1, process.pid]), {
            encoding: "utf8",
            env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
            timeout: LOAD_LOOK_MS,
          }),
        );
        expect(process.getuid?.() === 0 || said?.get(1) === null).toBe(true);
        return said?.get(process.pid);
      };
      const before = ask();
      spawnSync(process.execPath, [
        "-e",
        "for (const end = Date.now() + 1000; Date.now() < end; );",
      ]);
      const after = ask();
      const { user, system } = process.cpuUsage();
      // Within a second of what the process says of itself, and the child's one second with
      // what the program that asked used: a wrong length of a tick is off by forty times.
      expect(Math.abs((after?.worked ?? 0) - (user + system) / 1000)).toBeLessThan(1000);
      const handed = (after?.ended ?? 0) - (before?.ended ?? 0);
      expect(handed).toBeGreaterThan(500);
      expect(handed).toBeLessThan(5000);
      expect(after?.started).toBe(before?.started);
    },
  );

  it("ends where one more is gone each time it asks", () => {
    const pids = Array.from({ length: 9 }, (_, at) => String(700 + at));
    const { asked } = ranWith(pids, (pid, before) => (pid >= 708 - before ? undefined : usage(1)));
    expect(asked.filter((pid) => pid === 700)).toHaveLength(4);
  });
});
