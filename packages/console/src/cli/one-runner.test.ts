import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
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

/** Another process that has the desk, as a runner has it, or one that has it and says nothing. */
async function another(desk: string, says: string | undefined): Promise<ChildProcess> {
  const address = await deskAddress(desk, process.platform);
  const child = spawn(
    process.execPath,
    [
      "-e",
      `require("node:net").createServer((s) => { s.on("error", () => {}); ${says === undefined ? "" : `s.end(${JSON.stringify(says)});`} }).listen(process.argv[1], () => console.log("up"))`,
      address ?? "",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  left.push(async () => child.kill("SIGKILL"));
  await once(child.stdout, "data");
  return child;
}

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
    const desk = await deskOf(true);
    const child = await another(desk, "4711\n");
    expect(await takeDesk(desk, process.platform, 4712)).toEqual({ pid: 4711 });
    child.kill("SIGKILL");
    await once(child, "exit");
    expect(await takeDesk(desk, process.platform, 4712)).toBeUndefined();
    expect(await takeDesk(desk, process.platform, 4713)).toEqual({ pid: 4712 });
  });

  it("is another's where that one says no number, or nothing in time", async () => {
    for (const says of ["a stranger\n", undefined]) {
      const desk = await deskOf(true);
      await another(desk, says);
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
