import { spawn } from "node:child_process";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prepareBrowserHome } from "../runner/browser-home.js";
import { restRunnerHeartbeatInputSchema } from "../schemas.js";
import { createRunnerHost } from "./runner-host.js";

// The word to stop, as the runner's host hears it: a signal, or the end of the process that
// keeps the runner running, where the runner was told which that is.

const SIGNALS = ["SIGINT", "SIGTERM"] as const;
type Listener = (...args: unknown[]) => void;

/** Resolves to what was first: the promise, or so long a wait. */
const within = <T>(promise: Promise<T>, ms: number): Promise<T | "still waiting"> =>
  Promise.race([
    promise,
    new Promise<"still waiting">((done) => setTimeout(() => done("still waiting"), ms)),
  ]);

/** A process that ended: started, and waited for. */
const ended = (): Promise<number> =>
  new Promise<number>((done, failed) => {
    const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
    child.once("error", failed);
    child.once("exit", () => done(child.pid ?? 0));
  });

describe("the runner's host", () => {
  // What a host listens to is taken off again: the test's own process is asked to stop by others.
  let before: Record<(typeof SIGNALS)[number], Listener[]>;
  beforeEach(() => {
    before = {
      SIGINT: process.listeners("SIGINT") as Listener[],
      SIGTERM: process.listeners("SIGTERM") as Listener[],
    };
  });
  afterEach(() => {
    for (const signal of SIGNALS) {
      for (const listener of process.listeners(signal) as Listener[]) {
        if (!before[signal].includes(listener)) {
          process.removeListener(signal, listener);
        }
      }
    }
  });

  it("waits for the word to stop where nothing keeps the runner, or what is named is no process's number", async () => {
    for (const named of [undefined, "", "0", "-4", "12abc", "1e3", " 42", "99999999999"]) {
      const host = createRunnerHost(
        tmpdir(),
        { CONSOLE_RUNNER_KEEPER: named },
        { keeperPauseMs: 5 },
      );
      expect(await within(host.untilStopped(), 40)).toBe("still waiting");
    }
  });

  it("goes on while the process that keeps the runner is there, and stops when it is gone", async () => {
    const kept = createRunnerHost(
      tmpdir(),
      { CONSOLE_RUNNER_KEEPER: String(process.pid) },
      { keeperPauseMs: 5 },
    );
    expect(await within(kept.untilStopped(), 40)).toBe("still waiting");

    const left = createRunnerHost(
      tmpdir(),
      { CONSOLE_RUNNER_KEEPER: String(await ended()) },
      { keeperPauseMs: 5 },
    );
    expect(await within(left.untilStopped(), 2000)).toBeUndefined();
  });

  it("puts a file in place of the one there whole or not at all: written beside it first, and nothing of that left behind", async () => {
    const desk = await mkdtemp(join(tmpdir(), "console-runner-host-"));
    try {
      const host = createRunnerHost(desk, {});
      // The first, its folder made on the way, and the next in its place.
      await host.replacePrivate("work/runner-state.json", '{"delivered":1}\n');
      expect(await readFile(join(desk, "work/runner-state.json"), "utf8")).toBe(
        '{"delivered":1}\n',
      );
      await host.replacePrivate("work/runner-state.json", '{"delivered":2}\n');
      expect(await readFile(join(desk, "work/runner-state.json"), "utf8")).toBe(
        '{"delivered":2}\n',
      );
      // Nothing beside it is left: what was written first was put in its place.
      expect(await readdir(join(desk, "work"))).toEqual(["runner-state.json"]);
      // Its owner's alone to read, where the system says so of a file.
      if (process.platform !== "win32") {
        expect((await stat(join(desk, "work/runner-state.json"))).mode & 0o777).toBe(0o600);
      }
      // Many at once leave one of them whole, and never a mix of two.
      const texts = Array.from({ length: 12 }, (_, index) => `${String(index).repeat(20_000)}\n`);
      await Promise.all(texts.map((text) => host.replacePrivate("work/runner-state.json", text)));
      expect(texts).toContain(await readFile(join(desk, "work/runner-state.json"), "utf8"));
      expect(await readdir(join(desk, "work"))).toEqual(["runner-state.json"]);
      // Where it cannot be put in place, a folder standing there say, the write fails, what
      // stood there stands, and nothing written beside it is left.
      await mkdir(join(desk, "work/runner-kept-slack.json"));
      await writeFile(join(desk, "work/runner-kept-slack.json/inside"), "kept");
      await expect(host.replacePrivate("work/runner-kept-slack.json", "[]\n")).rejects.toThrow();
      expect(await readFile(join(desk, "work/runner-kept-slack.json/inside"), "utf8")).toBe("kept");
      expect((await readdir(join(desk, "work"))).sort()).toEqual([
        "runner-kept-slack.json",
        "runner-state.json",
      ]);
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
  });

  it("reads, writes and removes nothing outside the desk, by a way up from it or a path of the machine's", async () => {
    const root = await mkdtemp(join(tmpdir(), "console-runner-host-"));
    try {
      const desk = join(root, "desk");
      const outside = join(root, "outside.json");
      await mkdir(desk);
      await writeFile(outside, "theirs");
      const host = createRunnerHost(desk, {});
      for (const path of ["../outside.json", "work/../../outside.json", outside, "."]) {
        for (const tried of [
          host.readText(path),
          host.writePrivate(path, "mine"),
          host.replacePrivate(path, "mine"),
          host.remove(path),
        ]) {
          await expect(tried, path).rejects.toThrow("under its desk");
        }
      }
      expect(await readFile(outside, "utf8")).toBe("theirs");
      expect((await readdir(root)).sort()).toEqual(["desk", "outside.json"]);
      expect(await readdir(desk)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps a file for its owner alone, one that stood there open to others too, until it is removed", async () => {
    const desk = await mkdtemp(join(tmpdir(), "console-runner-host-"));
    try {
      const host = createRunnerHost(desk, {});
      expect(await host.readText("work/note.md")).toBeUndefined();
      await mkdir(join(desk, "work"));
      await writeFile(join(desk, "work/note.md"), "before", { mode: 0o644 });
      await host.writePrivate("work/note.md", "after");
      expect(await host.readText("work/note.md")).toBe("after");
      if (process.platform !== "win32") {
        expect((await stat(join(desk, "work/note.md"))).mode & 0o777).toBe(0o600);
      }
      await host.remove("work/note.md");
      expect(await readdir(join(desk, "work"))).toEqual([]);
      // What is gone already is no failure.
      await host.remove("work/note.md");
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
  });

  it("takes away what a write cut short by a crash left beside its file, and nothing else", async () => {
    const desk = await mkdtemp(join(tmpdir(), "runner-host-"));
    try {
      const left = "runner-state.json.0123456789ab.tmp";
      const others = [
        // Of another file, of nobody's naming, and one that may be being written now.
        "runner-kept-slack.json.0123456789ab.tmp",
        "runner-state.json.mine.tmp",
        "runner-state.json.ba9876543210.tmp",
      ];
      await mkdir(join(desk, "work"));
      const before = new Date(Date.now() - 3_600_000);
      for (const name of [left, ...others]) {
        await writeFile(join(desk, "work", name), "{");
        if (name !== others[2]) {
          await utimes(join(desk, "work", name), before, before);
        }
      }
      const host = createRunnerHost(desk, {});
      await host.replacePrivate("work/runner-state.json", "{}\n");
      expect((await readdir(join(desk, "work"))).sort()).toEqual(
        [...others, "runner-state.json"].sort(),
      );
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
  });

  it("knows the OS account's home, and the files its browser's own home is made of (ADR-0283)", async () => {
    const host = createRunnerHost(tmpdir(), {});
    expect(host.home).toBeTruthy();
    expect(host.homeFiles).toBeDefined();
  });

  it("says what the process sees of itself that tells what keeps it (ADR-0292)", async () => {
    const desk = await mkdtemp(join(tmpdir(), "runner-host-"));
    try {
      const host = createRunnerHost(desk, { INVOCATION_ID: "5f0c" });
      const seen = host.keeper;
      expect(seen?.env.INVOCATION_ID).toBe("5f0c");
      expect(seen?.parent).toBe(process.ppid);
      expect(seen?.user).toBe(host.user);
      expect(seen?.home).toBe(host.home);
      // Whether a file is there is asked wherever it is: a service's unit is outside the desk.
      await writeFile(join(desk, "unit"), "");
      expect(await seen?.exists(join(desk, "unit"))).toBe(true);
      expect(await seen?.exists(join(desk, "none"))).toBe(false);
      expect(await seen?.exists(tmpdir())).toBe(true);
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
  });

  it("looks at the machine it is on, twice, and says what the console's schema takes (ADR-0293)", async () => {
    const host = createRunnerHost(tmpdir(), {});
    const first = await host.load?.();
    const second = await host.load?.();
    for (const look of [first, second]) {
      // Whatever the system said, the heartbeat that carries it is taken whole.
      expect(restRunnerHeartbeatInputSchema.shape.load.safeParse(look?.load).success).toBe(true);
      expect(look?.load.machine.memory).toBeGreaterThan(0);
      expect(look?.load.machine.cores).toBeGreaterThan(0);
    }
    if (process.platform === "win32") {
      // Nothing is said of the account there, and of the machine what the runtime knows.
      expect(first?.load.account).toEqual({
        processes: null,
        memory: null,
        cpu: null,
        lasting: null,
      });
      expect(first?.load.machine.free).toBeGreaterThan(0);
      expect(first?.lasting).toEqual([]);
    } else if (first?.load.account.processes !== null) {
      // Where the system's own listing was read (a machine may have no such program): this
      // process is the account's and holds memory, and the work done is said from a look
      // that has one before it, a second or more apart.
      expect(first?.load.account.processes).toBeGreaterThan(0);
      expect(first?.load.account.memory).toBeGreaterThan(0);
      expect(first?.load.account.lasting).not.toBeNull();
      expect(first?.load.account.cpu).toBeNull();
    }
  });

  // A link to a folder takes an administrator, or a mode for developers, on Windows, whose
  // browser is given no home of its own: the files are played there (browser-home.test.ts).
  it.skipIf(process.platform === "win32")(
    "makes the folder for its owner alone and links its downloads to the desk's, then leaves both as they are (ADR-0288)",
    async () => {
      const home = await mkdtemp(join(tmpdir(), "console-browser-home-"));
      try {
        const files = createRunnerHost(home, {}).homeFiles;
        if (files === undefined) {
          throw new Error("a host on a machine has the files of the browser's home");
        }
        const own = join(home, ".cache/chrome-devtools-mcp/home");
        const desk = join(home, "desk");
        const downloads = join(desk, "work/downloads");
        await mkdir(desk);
        // The account's own folder of downloads is never made, looked at or linked to.
        expect(await prepareBrowserHome(home, desk, files)).toEqual({ said: [], downloads });
        expect((await stat(own)).mode & 0o777).toBe(0o700);
        expect((await stat(downloads)).mode & 0o777).toBe(0o700);
        await expect(lstat(join(home, "Downloads"))).rejects.toMatchObject({ code: "ENOENT" });
        expect((await lstat(join(own, "Downloads"))).isSymbolicLink()).toBe(true);
        expect(await readlink(join(own, "Downloads"))).toBe(downloads);
        // What the browser writes there is in the desk's folder of downloads.
        await writeFile(join(own, "Downloads/report.pdf"), "pdf");
        expect(await readdir(downloads)).toEqual(["report.pdf"]);
        // The next start finds it so and changes nothing.
        expect(await prepareBrowserHome(home, desk, files)).toEqual({ said: [], downloads });
        expect(await readlink(join(own, "Downloads"))).toBe(downloads);
        // The link an earlier version made to the account's own folder is pointed at the desk's,
        // and nothing beside it is left over.
        await rm(join(own, "Downloads"));
        await symlink(join(home, "Downloads"), join(own, "Downloads"));
        expect(await prepareBrowserHome(home, desk, files)).toEqual({ said: [], downloads });
        expect(await readlink(join(own, "Downloads"))).toBe(downloads);
        expect(await readdir(own)).toEqual(["Downloads"]);
        // A folder that was downloaded into before the link is left with what it holds.
        await rm(join(own, "Downloads"));
        await mkdir(join(own, "Downloads"));
        await writeFile(join(own, "Downloads/earlier.zip"), "zip");
        expect((await prepareBrowserHome(home, desk, files)).said).toHaveLength(1);
        expect(await readdir(join(own, "Downloads"))).toEqual(["earlier.zip"]);
        // A link is put in the place of no folder: the rename refuses one.
        await expect(files.relink(downloads, join(own, "Downloads"))).rejects.toMatchObject({
          code: expect.stringMatching(/^(EISDIR|ENOTEMPTY|EEXIST)$/),
        });
        expect(await readdir(own)).toEqual(["Downloads"]);
        // An empty one is put in the link's place.
        await rm(join(own, "Downloads/earlier.zip"));
        expect(await prepareBrowserHome(home, desk, files)).toEqual({ said: [], downloads });
        expect((await lstat(join(own, "Downloads"))).isSymbolicLink()).toBe(true);
      } finally {
        await rm(home, { recursive: true, force: true });
      }
    },
  );
});
