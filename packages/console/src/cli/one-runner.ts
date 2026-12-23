import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, realpath, rm } from "node:fs/promises";
import { connect, createServer, type ListenOptions, type Server } from "node:net";
import { join, relative } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

// One runner works at a desk (ADR-0321). Two at one desk hand the agent everything twice, and
// the second takes the first's work under way for work that was cut. A runner holds a socket of
// the machine's own for as long as it runs: the system lets go of it as the process ends,
// however it ends, so that no file is left that names a process which is gone, or a number that
// another has since the machine started again.
//
// Windows has one pipe for a desk, which one process at a time can have. Elsewhere a socket is
// a file, which stays where its process was killed. Were it one name for every runner of a
// desk, whoever clears a file away that nobody answers at could clear away the one another
// runner has put there since: two that start at once after a power cut would both have the
// desk. So each runner listens under a name no other ever has, and looks for the others once it
// listens: of two that start at once one at the least sees the other, and a name nobody answers
// at is nobody's from then on.

/** The runner that has a desk: its process, where it said the number. */
export interface OtherRunner {
  readonly pid: number | undefined;
}

/** The folder a runner keeps its files in, and what its socket in it is called where the system keeps those as files. */
const FOLDER = "work";
const SOCKET = /^runner-[0-9a-f]{8}\.sock$/;
/** The longest path a socket may have, on the system that allows the least of those with paths. */
const MAX_SOCKET_PATH = 100;
/** What a runner answers whoever asks: its number, and whether it only looks yet if the desk is free. */
const LINE = /^([1-9]\d{0,9})( looks)?\n/;
/**
 * What asking fails with where somebody listens all the same: a pipe is there for as long as its
 * process alone, so that one that lets nobody in is had; a socket that has more askers waiting
 * than it holds is had by one that is busy or held.
 */
const THERE = { pipe: ["EPERM", "EACCES", "EBUSY"], socket: ["EAGAIN"] };
/** How long the one that is asked is given to answer, and one that looks or leaves to be done. */
const ASK_MS = 2000;
/** How long a runner leaves such a one before it looks again. */
const LOOK_MS = 20;
/** How long a runner that waits for another to end leaves between two looks. */
const PAUSE_MS = 10_000;

/**
 * Where a runner of a desk listens on this machine: the desk's one pipe, or the socket of the
 * name given; nothing where no socket can stand there.
 */
export async function deskAddress(
  desk: string,
  platform: string,
  name: string,
): Promise<string | undefined> {
  if (platform === "win32") {
    // A pipe has one namespace for the machine: named by the folder, however it is written.
    const folder = await realpath(desk).catch(() => desk);
    const hash = createHash("sha256").update(folder.toLowerCase()).digest("hex").slice(0, 32);
    return `\\\\.\\pipe\\skillcdn-console-runner-${hash}`;
  }
  const whole = join(desk, FOLDER, name);
  return [whole, relative(process.cwd(), whole)].find(
    (path) => Buffer.byteLength(path) <= MAX_SOCKET_PATH,
  );
}

const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;

/** Listens at an address and answers whoever asks with a line: what listens, or that another has the address, or that nothing can. */
function listenAt(at: ListenOptions, line: () => string): Promise<Server | "had" | "cannot"> {
  return new Promise((done) => {
    const server = createServer((socket) => {
      socket.on("error", () => undefined);
      socket.end(`${line()}\n`);
    });
    server.on("error", (error) => done(codeOf(error) === "EADDRINUSE" ? "had" : "cannot"));
    try {
      server.listen(at, () => {
        // It keeps no process running that is done.
        server.unref();
        done(server);
      });
    } catch {
      // Thrown, and no event, where the disk does not let the socket be opened to others.
      done("cannot");
    }
  });
}

/** Who listens at an address: one that has the desk, one that only looks yet, or one that is just leaving. */
interface Asked extends OtherRunner {
  readonly does: "has" | "looks" | "leaves";
}

/** Asks whoever listens at an address who it is; nothing where nobody listens. */
function askAt(address: string, platform: string, ms: number): Promise<Asked | undefined> {
  return new Promise((done) => {
    let there = false;
    let met = false;
    let said = "";
    const socket = connect(address);
    const answer = (does: "has" | "leaves"): void => {
      const [, pid, looks] = LINE.exec(said) ?? [];
      const other = { pid: pid === undefined ? undefined : Number(pid) };
      done(there ? { ...other, does: looks === undefined ? does : "looks" } : undefined);
      socket.destroy();
    };
    // One that let this one in and went without a word had ended its listening by then.
    const ended = (): void => answer(met && said === "" ? "leaves" : "has");
    socket.setEncoding("utf8");
    socket.setTimeout(ms, () => answer("has"));
    socket.on("connect", () => {
      there = true;
      met = true;
    });
    socket.on("data", (chunk) => {
      said = `${said}${chunk}`.slice(0, 32);
    });
    socket.on("error", (error) => {
      there ||= THERE[platform === "win32" ? "pipe" : "socket"].includes(codeOf(error) ?? "");
      ended();
    });
    socket.on("close", ended);
  });
}

/**
 * Takes a desk for this process, for as long as it runs. Answers nothing where it did, and the
 * runner that has it otherwise. A desk nothing can listen at, on a disk that keeps no sockets
 * say, is taken as well: a runner that cannot tell works on, as every one did before.
 */
export async function takeDesk(
  desk: string,
  platform: string,
  pid: number,
  options: { readonly askMs?: number | undefined } = {},
): Promise<OtherRunner | undefined> {
  const own = `runner-${randomBytes(4).toString("hex")}.sock`;
  const address = await deskAddress(desk, platform, own);
  if (address === undefined) {
    return undefined;
  }
  const askMs = options.askMs ?? ASK_MS;
  const until = performance.now() + askMs;
  if (platform === "win32") {
    for (;;) {
      if ((await listenAt({ path: address }, () => String(pid))) !== "had") {
        return undefined;
      }
      const other = await askAt(address, platform, askMs);
      const late = performance.now() >= until;
      if (other !== undefined && (late || other.does === "has")) {
        return { pid: other.pid };
      }
      if (late) {
        return undefined;
      }
      await sleep(LOOK_MS);
    }
  }
  const folder = join(desk, FOLDER);
  await mkdir(folder, { recursive: true }).catch(() => undefined);
  let has = false;
  // Another OS account's runner, root's or a container's at a desk it is handed, asks here too,
  // and one that is kept from asking reads as if nobody were here. So every account that may
  // enter the folder may ask: it is told a process's number, and nothing it sends is read.
  const listening = await listenAt({ path: address, readableAll: true, writableAll: true }, () =>
    has ? String(pid) : `${pid} looks`,
  );
  // One that cannot be seen, in a folder it may not write in say, looks all the same.
  const server = typeof listening === "string" ? undefined : listening;
  for (;;) {
    let again = false;
    const names = await readdir(folder).catch(() => []);
    for (const name of names.filter((one) => one !== own && SOCKET.test(one))) {
      // As long as its own, which fits where a socket's path may stand.
      const at = (await deskAddress(desk, platform, name)) ?? "";
      const other = await askAt(at, platform, askMs);
      if (other === undefined) {
        await rm(join(folder, name), { force: true }).catch(() => undefined);
        continue;
      }
      // Of two that look, the one whose name comes first goes on. The other sees that and
      // leaves, or has the desk already, having looked before this one was there to be seen.
      const first = other.does === "looks" && server !== undefined && own < name;
      if (!(first || other.does === "leaves") || performance.now() >= until) {
        server?.close();
        return { pid: other.pid };
      }
      again = true;
    }
    if (!again) {
      has = true;
      return undefined;
    }
    await sleep(LOOK_MS);
  }
}

/**
 * What a runner does about another at its desk before it does anything else: `alone` once
 * nobody else has the desk, `stopped` where it was asked to end first. Where it `waits`, which
 * a service that would only start it again asks for, it looks until the other is gone; where it
 * does not, the other is the answer.
 */
export async function aloneAtDesk(input: {
  readonly take: (() => Promise<OtherRunner | undefined>) | undefined;
  readonly waits: boolean;
  readonly say: (line: string) => void;
  readonly stopped: Promise<void>;
  readonly pauseMs?: number | undefined;
}): Promise<"alone" | "stopped" | OtherRunner> {
  const asked = new AbortController();
  void input.stopped.then(() => asked.abort());
  for (let looks = 1; ; looks += 1) {
    const other = await input.take?.();
    if (other === undefined) {
      if (looks > 1) {
        input.say("the other runner ended: this one goes on");
      }
      return "alone";
    }
    if (!input.waits) {
      return other;
    }
    if (looks === 1) {
      input.say(
        `another runner works at this desk${processOf(other)}, and one alone works at a desk: this one waits until that one ends`,
      );
    }
    await sleep(input.pauseMs ?? PAUSE_MS, undefined, { signal: asked.signal }).catch(
      () => undefined,
    );
    if (asked.signal.aborted) {
      return "stopped";
    }
  }
}

/** The process of a runner in words, where it is known. */
export const processOf = (other: OtherRunner): string =>
  other.pid === undefined ? "" : ` (process ${other.pid})`;
