import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as after } from "node:timers/promises";
import { describe, expect, it, type TestContext } from "vitest";
import { beganOf, createRun, createSpawn, waitFrom, waitTo } from "./process.js";

// A command run to its end on this machine, as a job of the runner's is (ADR-0295): processes
// of this runtime, small ones, each ended within the second.

/** A folder of the test's own, gone when it is over. */
async function folderOf({ onTestFinished }: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "console-run-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

const run = createRun({});
const node = (
  script: string,
  over: { timeoutMs?: number; keep?: number; env?: Record<string, string> } = {},
) =>
  run(process.execPath, ["-e", script], {
    cwd: process.cwd(),
    env: over.env ?? {},
    timeoutMs: over.timeoutMs ?? 20_000,
    keep: over.keep ?? 1000,
  });

describe.concurrent("a command run to its end", () => {
  it("says how it ended and what it wrote, on both streams, with what it was handed in its environment", async () => {
    const end = await node(
      'process.stdout.write("out " + process.env.PROBE_TOKEN + "\\n");process.stderr.write("err\\n");process.exit(7);',
      { env: { PROBE_TOKEN: "not-a-real-token" } },
    );
    expect(end).toMatchObject({ code: 7, signal: null, timedOut: false, cut: false, wrote: true });
    expect(end.error).toBeUndefined();
    expect(end.output).toContain("out not-a-real-token");
    expect(end.output).toContain("err");
  });

  it("keeps the end of what was written and no more, and says that more came before", async () => {
    const end = await node('process.stdout.write("b".repeat(50000));process.stdout.write("END");', {
      keep: 100,
    });
    expect(end.code).toBe(0);
    expect(end.cut).toBe(true);
    expect(end.output).toHaveLength(100);
    expect(end.output.endsWith("bEND")).toBe(true);
  });

  it("tells what was written on the standard output from what was written on the standard error alone", async () => {
    expect(await node('process.stderr.write("a warning\\n");')).toMatchObject({
      code: 0,
      wrote: false,
      output: "a warning\n",
    });
    expect(await node('process.stdout.write("  \\n");')).toMatchObject({ code: 0, wrote: false });
    expect(await node("")).toMatchObject({ code: 0, wrote: false, output: "", cut: false });
  });

  it("gives the command nothing to read, so that one that waits for input ends", async () => {
    const end = await node(
      'process.stdin.on("data",()=>{});process.stdin.on("end",()=>{process.stdout.write("no input");});',
    );
    expect(end).toMatchObject({ code: 0, output: "no input" });
  });

  it("says that a command is not there to start", async () => {
    const end = await run("no-such-command-of-the-console", ["--once"], {
      cwd: process.cwd(),
      env: {},
      timeoutMs: 20_000,
      keep: 1000,
    });
    expect(end).toMatchObject({ code: null, timedOut: false, output: "", wrote: false });
    expect(end.error).toContain("ENOENT");
  });

  it("says so of words the system takes for no command's", async () => {
    const end = await node("0;\0");
    expect(end).toMatchObject({ code: null, signal: null, timedOut: false, output: "" });
    expect(end.error).toContain("null bytes");
  });

  it("is over a moment after the command is, though what it left holds its pipes", async () => {
    const began = Date.now();
    const left = 'spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], how).unref();';
    const end = await node(
      `const { spawn } = require("node:child_process"); const how = { stdio: "inherit", detached: true, windowsHide: true }; ${left}`,
    );
    expect(end).toMatchObject({ code: 0, timedOut: false });
    expect(Date.now() - began).toBeLessThan(7000);
  }, 15_000);

  it("ends a command at the time it is given, with what it started", async (test) => {
    // A process that starts another and says which it is; both would stay for a minute. Whether
    // the other is gone is asked of the system: a file it would write after a while is written
    // on a busy machine before the end reaches it.
    // On Windows it is detached: Node ends any other with the process that started it.
    const parent = `const child=require("node:child_process").spawn(process.execPath,["-e","setTimeout(()=>{},60000)"],{stdio:"ignore",windowsHide:true,detached:process.platform==="win32"});process.stdout.write("started "+child.pid+"\\n");setTimeout(()=>{},60000);`;
    // The time is one in which it has long started the other: Windows' command ends what it finds
    // as it looks, and one started between its look and the end of the first is found by nobody.
    const began = Date.now();
    const end = await node(parent, { timeoutMs: 6000 });
    expect(end.timedOut).toBe(true);
    expect(end.code === 0).toBe(false);
    expect(Date.now() - began).toBeLessThan(20_000);
    const started = Number(/^started (\d+)$/m.exec(end.output)?.[1]);
    expect(started).toBeGreaterThan(0);
    const stands = (): boolean => {
      try {
        process.kill(started, 0);
        return true;
      } catch {
        return false;
      }
    };
    // On Windows a command of the system's walks down to it, which takes its time on a busy machine.
    await test.expect.poll(stands, { timeout: 20_000 }).toBe(false);
  }, 60_000);

  // What a command starts in its group may hold none of its pipes, and then the pipes close the
  // moment the command itself is gone. Held with a shell where the system has groups; on Windows
  // the system's command walks down from a process that is there, and the package says so.
  const grouped = process.platform === "win32" ? it.skip : it;

  grouped(
    "ends what a command left behind in its group, though that holds none of its pipes",
    async (test) => {
      const folder = await folderOf(test);
      const mark = join(folder, "written-by-what-it-left");
      // A shell that starts another in the background, away from its pipes, and is gone at once.
      const end = await run(
        "/bin/sh",
        ["-c", `(sleep 1; echo x > "$MARK") </dev/null >/dev/null 2>&1 &`],
        { cwd: process.cwd(), env: { MARK: mark }, timeoutMs: 20_000, keep: 1000 },
      );
      expect(end).toMatchObject({ code: 0, timedOut: false });
      await new Promise((resolve) => setTimeout(resolve, 1800));
      await expect(stat(mark)).rejects.toThrow();
    },
    15_000,
  );

  grouped(
    "ends for good, at its time, what does not end when told and holds none of the command's pipes",
    async (test) => {
      const folder = await folderOf(test);
      const mark = join(folder, "written-by-what-would-not-end");
      // The shell ends when told; what it started ignores that and would write after four seconds.
      const began = Date.now();
      const end = await run(
        "/bin/sh",
        ["-c", `(trap '' TERM; sleep 4; echo x > "$MARK") </dev/null >/dev/null 2>&1 & sleep 30`],
        { cwd: process.cwd(), env: { MARK: mark }, timeoutMs: 300, keep: 1000 },
      );
      expect(end.timedOut).toBe(true);
      // Over once what was told to end was given its two seconds, and no later.
      expect(Date.now() - began).toBeGreaterThanOrEqual(2000);
      expect(Date.now() - began).toBeLessThan(4000);
      await new Promise((resolve) => setTimeout(resolve, 2800));
      await expect(stat(mark)).rejects.toThrow();
    },
    15_000,
  );

  it("ends a command before its time when whoever ran it stops", async () => {
    const stop = new AbortController();
    const began = Date.now();
    const running = run(process.execPath, ["-e", "setInterval(()=>{},1000);"], {
      cwd: process.cwd(),
      env: {},
      timeoutMs: 60_000,
      keep: 1000,
      signal: stop.signal,
    });
    setTimeout(() => stop.abort(), 200);
    const end = await running;
    expect(end.timedOut).toBe(false);
    expect(end.code === 0).toBe(false);
    // Well before the minute it had: a full machine takes seconds to begin one and to end it.
    expect(Date.now() - began).toBeLessThan(40_000);
  }, 60_000);
});

describe.concurrent("a child process on this machine", () => {
  // A process of this runtime that answers each line it reads, as a product answers a message.
  const ECHO =
    'process.stdin.setEncoding("utf8");let rest="";process.stdin.on("data",(chunk)=>{rest+=chunk;for(;;){const end=rest.indexOf("\\n");if(end===-1)break;const line=rest.slice(0,end);rest=rest.slice(end+1);process.stdout.write(JSON.stringify({heard:line,token:process.env.GIT_TOKEN??null})+"\\n");}});process.stdin.on("end",()=>{process.stderr.write("input closed\\n");process.exit(3);});';

  it("takes lines and gives lines, with what it was handed in its environment, and says how it ended", async () => {
    const spawn = createSpawn({});
    const child = spawn(process.execPath, ["-e", ECHO], {
      cwd: process.cwd(),
      env: { GIT_TOKEN: "not-a-real-token" },
    });
    const lines: string[] = [];
    const reading = (async () => {
      for await (const line of child.lines) {
        lines.push(line);
        if (lines.length === 2) {
          child.end();
        }
      }
    })();
    await child.write("one");
    await child.write("two");
    await reading;
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { heard: "one", token: "not-a-real-token" },
      { heard: "two", token: "not-a-real-token" },
    ]);
    expect(await child.exited).toEqual({ code: 3, signal: null });
    expect(child.errors()).toContain("input closed");
    await expect(child.write("three")).rejects.toThrow();
  });

  it("keeps the end of what a process wrote on its standard error, and says where its beginning was let go", async () => {
    const spawn = createSpawn({});
    const wrote = (script: string) =>
      spawn(process.execPath, ["-e", script], { cwd: process.cwd(), env: {} });
    const long = wrote(
      'process.stderr.write("b".repeat(20000));process.stderr.write("e".repeat(100)+"END");',
    );
    for await (const _ of long.lines) {
      // Nothing is printed on its standard output.
    }
    await long.exited;
    const kept = long.errors();
    expect(kept.startsWith(`${String.fromCodePoint(0x2026)}b`)).toBe(true);
    expect(kept.endsWith(`${"e".repeat(100)}END`)).toBe(true);
    expect(kept.length).toBe(16_001);
    const short = wrote('process.stderr.write("only this");');
    for await (const _ of short.lines) {
      // Nothing is printed on its standard output.
    }
    await short.exited;
    expect(short.errors()).toBe("only this");
  });

  it("says that a command is not there to start, when asked how it ended", async () => {
    const spawn = createSpawn({});
    const child = spawn("no-such-command-of-the-console", [], { cwd: process.cwd(), env: {} });
    const lines: string[] = [];
    for await (const line of child.lines) {
      lines.push(line);
    }
    expect(lines).toEqual([]);
    expect((await child.exited).error).toContain("ENOENT");
  });
});

describe.concurrent("when a process began", () => {
  const spawn = createSpawn({});
  const at = { cwd: process.cwd(), env: {} };

  it("is said of each: that it did, or that it never will where the command is not there to start", async () => {
    const real = spawn(process.execPath, ["-e", ""], at);
    expect(await real.started).toBe(true);
    expect(await real.exited).toMatchObject({ code: 0 });
    const missing = spawn("no-such-command-anywhere", [], at);
    expect(await missing.started).toBe(false);
    expect((await missing.exited).error).toContain("no-such-command-anywhere");
  });

  it("is when a wait of its own begins: never over for one that did not begin, and at once where nothing says", async ({
    expect,
  }) => {
    const waits = async () => "timeout" as const;
    const begins = Promise.withResolvers<boolean>();
    let over = 0;
    void waitFrom({ started: begins.promise }, 1, waits).then(() => {
      over += 1;
    });
    const none = waitFrom({ started: Promise.resolve(false) }, 1, waits).then(() => "over");
    expect(await waitFrom({}, 1, waits)).toBe("timeout");
    await after(20);
    expect(over).toBe(0);
    begins.resolve(true);
    await expect.poll(() => over).toBe(1);
    expect(await Promise.race([none, after(20, "never")])).toBe("never");
  });

  it("is waited for so long and no longer, where whoever waits says how long", async ({
    expect,
  }) => {
    const never = new Promise<boolean>(() => undefined);
    expect(await waitTo({ started: never }, 10)).toBe("timeout");
    // Nothing is over for one that began in the time, that never will, or that began at once.
    const others = [{ started: Promise.resolve(true) }, { started: Promise.resolve(false) }, {}];
    expect(
      await Promise.race([...others.map((child) => waitTo(child, 10)), after(80, "never")]),
    ).toBe("never");
  });

  it("is known as it is asked: not yet, by now, or not at all", async ({ expect }) => {
    const begins = Promise.withResolvers<boolean>();
    const [began, never, always] = [
      beganOf({ started: begins.promise }),
      beganOf({ started: Promise.resolve(false) }),
      beganOf({}),
    ];
    expect([began(), always()]).toEqual([false, true]);
    begins.resolve(true);
    await expect.poll(began).toBe(true);
    expect(never()).toBe(false);
  });
});
