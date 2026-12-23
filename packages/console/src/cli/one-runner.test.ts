import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setImmediate as turn } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { aloneAtDesk, deskAddress, type OtherRunner, takeDesk } from "./one-runner.js";

// One runner works at a desk (ADR-0321): the second finds the first by what the system lets go
// of as a process ends, whatever ended it.

const left: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const undo of left.splice(0).reverse()) {
    await undo();
  }
});

/** A desk of a test's own, with the folder that a runner keeps its files in, or without. */
async function deskOf(folder = false): Promise<string> {
  const desk = await mkdtemp(join(tmpdir(), "one-runner-"));
  left.push(() => rm(desk, { recursive: true, force: true }));
  if (folder) {
    await mkdir(join(desk, "work"));
  }
  return desk;
}

/** Another process, which runs a line of its own with these words, and is up once it says so. */
async function another(line: string, ...words: readonly string[]): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["-e", line, ...words], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  left.push(async () => child.kill("SIGKILL"));
  await once(child.stdout, "data");
  return child;
}

/** Another process that took the desk as a runner takes it. */
const runnerAt = (desk: string): Promise<ChildProcess> =>
  another(
    "import(process.argv[1]).then((it) => it.takeDesk(process.argv[2], process.platform, process.pid)).then(() => console.log('up')); setInterval(() => {}, 1000)",
    pathToFileURL(fileURLToPath(new URL("./one-runner.ts", import.meta.url))).href,
    desk,
  );

/** Another process that listens where a runner of the desk does, and says something else, or nothing. */
const strangerAt = async (desk: string, says: string | undefined): Promise<ChildProcess> =>
  another(
    `require("node:net").createServer((s) => { s.on("error", () => {}); ${says === undefined ? "" : `s.end(${JSON.stringify(says)});`} }).listen(process.argv[1], () => console.log("up"))`,
    (await deskAddress(desk, process.platform, "runner-00000000.sock")) ?? "",
  );

describe("the desk a runner takes", () => {
  it("is had by one process at a time, which says its number, and is free once that one is gone", async () => {
    const desk = await deskOf();
    // The first makes the folder the runner keeps its files in.
    const first = await takeDesk(desk, process.platform, 4711);
    expect(first).toBeUndefined();
    expect(await takeDesk(desk, process.platform, 4712)).toEqual({ pid: 4711 });
    // Another desk is another's.
    expect(await takeDesk(await deskOf(), process.platform, 4712)).toBeUndefined();
  });

  it("is free where the runner that had it was killed", async () => {
    const desk = await deskOf();
    const child = await runnerAt(desk);
    expect(await takeDesk(desk, process.platform, 4712)).toEqual({ pid: child.pid });
    child.kill("SIGKILL");
    await once(child, "exit");
    expect(await takeDesk(desk, process.platform, 4712)).toBeUndefined();
    expect(await takeDesk(desk, process.platform, 4713)).toEqual({ pid: 4712 });
  });

  it("is had by one alone of those that start at once over what a killed one left", async () => {
    const desk = await deskOf();
    const child = await runnerAt(desk);
    child.kill("SIGKILL");
    await once(child, "exit");
    // Each a turn of the loop behind the one before, so that one takes the desk while others
    // have found it left and have yet to act on it.
    const pids = Array.from({ length: 16 }, (_, at) => 4711 + at);
    const found = await Promise.all(
      pids.map(async (pid, at) => {
        for (let behind = 0; behind < at; behind += 1) {
          await turn();
        }
        return takeDesk(desk, process.platform, pid);
      }),
    );
    const alone = pids.filter((_, at) => found[at] === undefined);
    expect(alone).toHaveLength(1);
    expect(await takeDesk(desk, process.platform, 4700)).toEqual({ pid: alone[0] });
  });

  it("is free where the one that had it ends as it is asked", async () => {
    const desk = await deskOf(true);
    const ends = "require('node:net').createServer((s) => { s.destroy(); process.exit(); })";
    await another(
      `${ends}.listen(process.argv[1], () => console.log("up"))`,
      (await deskAddress(desk, process.platform, "runner-00000000.sock")) ?? "",
    );
    expect(await takeDesk(desk, process.platform, 4712)).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")(
    "is asked for by every OS account that may enter its folder, since another's runner may start there",
    async () => {
      const desk = await deskOf();
      await takeDesk(desk, process.platform, 4711);
      const [socket = ""] = await readdir(join(desk, "work"));
      expect((await stat(join(desk, "work", socket))).mode & 0o222).toBe(0o222);
    },
  );

  it("is another's where that one says no number, or nothing in time", async () => {
    for (const says of ["a stranger\n", "", undefined]) {
      const desk = await deskOf(true);
      await strangerAt(desk, says);
      expect(await takeDesk(desk, process.platform, 4712, { askMs: 60 }), says).toEqual({
        pid: undefined,
      });
    }
  });

  it("keeps nobody from starting where it cannot be told whose it is", async () => {
    // A path no socket of a system that keeps them as files may have, whatever it holds.
    const long = join(await deskOf(), "x".repeat(120));
    expect(await takeDesk(long, "linux", 4711)).toBeUndefined();
    expect(await takeDesk(long, "linux", 4712)).toBeUndefined();
  });
});

describe("a runner that finds another at its desk", () => {
  const OTHER: OtherRunner = { pid: 4711 };
  /** A desk another runner has for so many looks. */
  const had = (looks: number) => {
    let looked = 0;
    return {
      looks: () => looked,
      take: async () => {
        looked += 1;
        return looked > looks ? undefined : OTHER;
      },
    };
  };

  it("goes on where it is alone, or where nobody can say", async () => {
    const said: string[] = [];
    const over = { waits: true, say: (line: string) => said.push(line), stopped: never() };
    expect(await aloneAtDesk({ ...over, take: undefined })).toBe("alone");
    expect(await aloneAtDesk({ ...over, take: had(0).take })).toBe("alone");
    expect(said).toEqual([]);
  });

  it("answers which it is where nothing would start it again", async () => {
    const desk = had(9);
    expect(
      await aloneAtDesk({
        take: desk.take,
        waits: false,
        say: () => undefined,
        stopped: never(),
      }),
    ).toEqual(OTHER);
    expect(desk.looks()).toBe(1);
  });

  it("waits until that one ends where a service keeps it, and says so once", async () => {
    const said: string[] = [];
    const desk = had(3);
    expect(
      await aloneAtDesk({
        take: desk.take,
        waits: true,
        say: (line) => said.push(line),
        stopped: never(),
        pauseMs: 5,
      }),
    ).toBe("alone");
    expect(desk.looks()).toBe(4);
    expect(said).toEqual([
      "another runner works at this desk (process 4711), and one alone works at a desk: this one waits until that one ends",
      "the other runner ended: this one goes on",
    ]);
  });

  it("ends its waiting where it is asked to stop", async () => {
    let stop = (): void => undefined;
    const stopped = new Promise<void>((done) => {
      stop = done;
    });
    const waiting = aloneAtDesk({
      take: had(Number.POSITIVE_INFINITY).take,
      waits: true,
      say: () => stop(),
      stopped,
      pauseMs: 60_000,
    });
    expect(await waiting).toBe("stopped");
  });
});

function never(): Promise<void> {
  return new Promise(() => undefined);
}
