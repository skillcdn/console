import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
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
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import type { Duplex } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareBrowserHome } from "../runner/browser-home.js";
import { MAX_LISTING_BYTES } from "../runner/load.js";
import { restRunnerHeartbeatInputSchema } from "../schemas.js";
import { coreTimes, createRunnerHost, everyUnheld, lookRun, readNow } from "./runner-host.js";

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
    expect(await within(left.untilStopped(), 15_000)).toBeUndefined();
  });

  it("ends a process that something still holds, some time after its runner, and holds none itself", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    try {
      const timers = (): number =>
        process.getActiveResourcesInfo().filter((one) => one === "Timeout").length;
      const before = timers();
      createRunnerHost(tmpdir(), {}, { leaveMs: 20 }).leave?.();
      expect(timers()).toBe(before);
      expect(exit).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(exit).toHaveBeenCalledTimes(1), { timeout: 15_000 });
      // With the code the command ended with, which the process was told.
      expect(exit).toHaveBeenCalledWith();
    } finally {
      exit.mockRestore();
    }
  });

  it("reads the nearest file of a name, in its folder or one above it, for a command run in a checkout under a desk", async () => {
    const desk = await mkdtemp(join(tmpdir(), "console-runner-host-"));
    try {
      const inside = join(desk, "work", "billing", "src");
      await mkdir(inside, { recursive: true });
      const path = "work/runner-kept-discord.json";
      await writeFile(join(desk, path), "the desk's");
      expect(await createRunnerHost(desk, {}).readNearest?.(path)).toBe("the desk's");
      expect(await createRunnerHost(inside, {}).readNearest?.(path)).toBe("the desk's");
      expect(await createRunnerHost(inside, {}).readText(path)).toBeUndefined();
      // Past what stands in the way under that name, a folder or a file for the folder it is in.
      await writeFile(join(desk, "work", "billing", "work"), "a file");
      await mkdir(join(inside, path), { recursive: true });
      expect(await createRunnerHost(inside, {}).readNearest?.(path)).toBe("the desk's");
      expect(await createRunnerHost(inside, {}).readNearest?.("work/none.json")).toBeUndefined();
      // Never a name that leads out of the folder it is asked in.
      await expect(createRunnerHost(inside, {}).readNearest?.("../other")).rejects.toThrow();
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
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
      // A person's runner.json, saved with the mark Windows PowerShell begins a file with.
      await writeFile(join(desk, "runner.json"), "\uFEFF{}");
      expect(await host.readText("runner.json")).toBe("{}");
      expect(await host.readNearest?.("runner.json")).toBe("{}");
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
      const host = createRunnerHost(desk, { MANAGERPID: "812" });
      const seen = host.keeper;
      expect(seen?.env.MANAGERPID).toBe("812");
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

  it("takes nothing of a program of a look that runs on, says too much, does not end well or is not there, and ends one that runs on (ADR-0293)", async () => {
    // A minute, where a look has seconds: a full machine may take those to begin a program.
    const node = (script: string, ms = 60_000) =>
      lookRun(undefined, ms)(process.execPath, ["-e", script]);
    expect(await node('console.log("said", process.env.LC_ALL)')).toBe("said C\n");
    const desk = await mkdtemp(join(tmpdir(), "runner-look-"));
    try {
      // It says its number, lets the word to end pass, and runs on: a look would wait for it.
      const file = join(desk, "pid");
      const runsOn = `process.on("SIGTERM", () => {}); require("node:fs").writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => {}, 1000);`;
      // Given longer where its time was over before it had begun.
      let pid: number | undefined;
      for (const ms of [2000, 8000, 30_000]) {
        expect(await within(node(runsOn, ms), ms + 20_000)).toBeUndefined();
        pid = await readFile(file, "utf8").then(Number, () => undefined);
        if (pid !== undefined) break;
      }
      expect(pid).toBeGreaterThan(0);
      expect(() => process.kill(pid ?? 0, 0)).toThrow("ESRCH");
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
    expect(
      await node(`process.stdout.write("a".repeat(${MAX_LISTING_BYTES + 1}))`),
    ).toBeUndefined();
    expect(await node('console.log("said"); process.exitCode = 1;')).toBeUndefined();
    expect(await lookRun(undefined)(join(tmpdir(), "no-such-program"), [])).toBeUndefined();
  }, 300_000);

  it("runs what a look asks for again and again, and holds the process open for none of it (ADR-0349)", async () => {
    let ran = 0;
    const timer = everyUnheld(5, () => {
      ran += 1;
    });
    try {
      // A runner told to stop ends with the timer still set: it is not what keeps it.
      expect(timer.hasRef()).toBe(false);
      await vi.waitFor(() => expect(ran).toBeGreaterThan(1), { timeout: 15_000 });
    } finally {
      clearInterval(timer);
    }
  });

  it("reads a file of the system's where a look asks, and answers nothing for one that is gone (ADR-0349)", async () => {
    const desk = await mkdtemp(join(tmpdir(), "console-runner-host-"));
    try {
      await writeFile(join(desk, "stat"), "700 (node) S 1\n");
      expect(readNow(join(desk, "stat"))).toBe("700 (node) S 1\n");
      // A process that ended has no file any more, and one ends at nearly every listing,
      // the listing program itself: that is an answer, and never a failure of the look.
      expect(readNow(join(desk, "gone", "stat"))).toBeUndefined();
      // Nor is what does not read as a file.
      expect(readNow(desk)).toBeUndefined();
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
  });

  it("says what the cores did by Linux's own count, and by the runtime's where there is none (ADR-0349)", () => {
    const asked: string[] = [];
    const file = (path: string): string => {
      asked.push(path);
      return "cpu  3000 200 1000 50000 700 30 3170 40 0 0\n";
    };
    expect(coreTimes("linux", file)).toEqual({ busy: 74_400, idle: 507_000 });
    expect(asked).toEqual(["/proc/stat"]);
    // A system that shows no such file, or one that says nothing of its cores: the runtime's.
    for (const said of [undefined, "intr 5\n"]) {
      const times = coreTimes("linux", () => said);
      expect(times?.busy).toBeGreaterThan(0);
      expect(times?.idle).toBeGreaterThan(0);
    }
    // No other system has the file, and none is asked for it.
    asked.length = 0;
    expect(coreTimes("darwin", file)?.idle).toBeGreaterThan(0);
    expect(asked).toEqual([]);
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

// The one socket the package gives the wake sources, against a server that speaks the protocol by
// its bytes: a messenger closes with a number a source goes by, or is gone without a word.
describe("a folder of a driver's own", () => {
  it("is made empty outside the desk, takes a file under the last part of its name alone, and is taken away", async () => {
    const desk = await mkdtemp(join(tmpdir(), "console-runner-host-"));
    try {
      const folder = await createRunnerHost(desk, {}).scratch?.();
      if (folder === undefined) {
        throw new Error("the host makes no folder");
      }
      expect(folder.path.startsWith(desk)).toBe(false);
      expect(await readdir(folder.path)).toEqual([]);
      expect(await readdir(desk)).toEqual([]);
      const written = await folder.write("../../picture-1.png", new Uint8Array([1, 2, 3]));
      expect(written).toBe(join(folder.path, "picture-1.png"));
      expect([...(await readFile(written))]).toEqual([1, 2, 3]);
      await folder.remove();
      await expect(stat(folder.path)).rejects.toThrow();
      // With nothing there any more, it does not reject.
      await folder.remove();
    } finally {
      await rm(desk, { recursive: true, force: true });
    }
  });
});

describe("the socket of a wake source", () => {
  /** A frame of the server's: words, or the word to close. */
  const frame = (kind: 0x81 | 0x88, body: Buffer): Buffer =>
    Buffer.concat([Buffer.from([kind, body.length]), body]);
  const closing = (code: number, words: string): Buffer => {
    const body = Buffer.alloc(2 + Buffer.byteLength(words));
    body.writeUInt16BE(code);
    body.write(words, 2);
    return frame(0x88, body);
  };
  /** The number in a word to close of the client's, whose bytes it masks; none where it gives none. */
  const numberIn = (chunk: Buffer): number | undefined => {
    const [a = 0, b = 0, , , high = 0, low = 0] = chunk.subarray(2);
    return ((chunk[1] ?? 0) & 127) < 2 ? undefined : ((high ^ a) << 8) | (low ^ b);
  };
  /** What the server does by the address it is asked at, once it said two things. */
  const WAYS: Readonly<Record<string, (socket: Duplex) => void>> = {
    "/closes": (socket) => void socket.write(closing(4004, "w".repeat(123))),
    "/drops": (socket) => void socket.destroy(),
  };
  /** The numbers the server was closed with, in order. */
  let heard: (number | undefined)[];
  const open = new Set<Duplex>();
  const server = createServer().on("upgrade", (request, socket) => {
    open.add(socket);
    socket.on("error", () => undefined);
    const accept = createHash("sha1")
      .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.write(frame(0x81, Buffer.from("one")));
    socket.write(frame(0x81, Buffer.from("two")), () => WAYS[request.url ?? ""]?.(socket));
    socket.on("data", (chunk: Buffer) => {
      if (chunk[0] === 0x88) {
        heard.push(numberIn(chunk));
        if (request.url !== "/silent") {
          socket.end(frame(0x88, Buffer.alloc(0)));
        }
      }
    });
  });
  const at = (way: string): string =>
    `ws://127.0.0.1:${(server.address() as AddressInfo).port}${way}`;
  const host = createRunnerHost("/nowhere", {});
  beforeEach(async () => {
    heard = [];
    await new Promise<void>((done) => void server.listen(0, "127.0.0.1", done));
  });
  afterEach(async () => {
    for (const socket of open) {
      socket.destroy();
    }
    open.clear();
    await new Promise<void>((done) => void server.close(() => done()));
  });
  /** All a socket says, to its end; with `code`, closed by the client once it said two things. */
  const read = async (way: string, close?: { readonly code: number | undefined }) => {
    const socket = host.socket(at(way));
    const said: string[] = [];
    for await (const text of socket.messages) {
      said.push(text);
      if (said.length === 2 && close !== undefined) {
        socket.close(close.code);
      }
    }
    return { said, closed: socket.closed };
  };

  it("says what came, and how the other side closed it: its number and its words, or that it was dropped or never opened", async () => {
    const closed = await read("/closes");
    expect(closed.said).toEqual(["one", "two"]);
    // The most words the protocol lets a side close with.
    expect(await closed.closed).toEqual({ code: 4004, reason: "w".repeat(123) });
    const dropped = await read("/drops");
    expect(dropped.said).toEqual(["one", "two"]);
    expect(await dropped.closed).toMatchObject({ code: 1006 });
    const refused = host.socket("ws://127.0.0.1:1/");
    expect(await refused.messages[Symbol.asyncIterator]().next()).toMatchObject({ done: true });
    expect(await refused.closed).toMatchObject({ code: 1006 });
  });

  it("closes with the number it is given where a client may give it, and with none otherwise", async () => {
    for (const code of [4000, 1000, 1001, 2999, 99_999, undefined]) {
      expect((await read("/", { code })).said).toEqual(["one", "two"]);
    }
    await expect
      .poll(() => heard)
      .toEqual([4000, 1000, undefined, undefined, undefined, undefined]);
  });

  it("is over for whoever reads it once it is closed, also where the other side never answers, or it had not opened", async () => {
    const silent = await within(read("/silent", { code: 4000 }), 1000);
    expect(silent).toMatchObject({ said: ["one", "two"] });
    await expect.poll(() => heard).toEqual([4000]);
    const early = host.socket(at("/"));
    early.close(4000);
    expect(await early.messages[Symbol.asyncIterator]().next()).toMatchObject({ done: true });
  });
});
