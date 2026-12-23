import { createHash } from "node:crypto";
import { mkdir, realpath, rm } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { join, relative } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

// One runner works at a desk (ADR-0321). Two at one desk hand the agent everything twice, and
// the second takes the first's work under way for work that was cut. A runner holds a socket of
// the machine's own for as long as it runs: the system lets go of it as the process ends,
// however it ends, so that no file is left that names a process which is gone, or a number that
// another has since the machine started again.

/** The runner that has a desk: its process, where it said the number. */
export interface OtherRunner {
  readonly pid: number | undefined;
}

/** The folder a runner keeps its files in, and the socket in it where the system keeps those as files. */
const FOLDER = "work";
const SOCKET = "runner.sock";
/** The longest path a socket may have, on the system that allows the least of those with paths. */
const MAX_SOCKET_PATH = 100;
/** How long the one that has the desk is given to say its number, and how often the desk is asked for. */
const ASK_MS = 2000;
const TRIES = 3;
/** How long a runner that waits for another to end leaves between two looks. */
const PAUSE_MS = 10_000;

/** Where the runner of a desk listens on this machine; nothing where no socket can stand there. */
export async function deskAddress(desk: string, platform: string): Promise<string | undefined> {
  if (platform === "win32") {
    // A pipe has one namespace for the machine: named by the folder, however it is written.
    const folder = await realpath(desk).catch(() => desk);
    const name = createHash("sha256").update(folder.toLowerCase()).digest("hex").slice(0, 32);
    return `\\\\.\\pipe\\skillcdn-console-runner-${name}`;
  }
  const whole = join(desk, FOLDER, SOCKET);
  return [whole, relative(process.cwd(), whole)].find(
    (path) => Buffer.byteLength(path) <= MAX_SOCKET_PATH,
  );
}

const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;

/** Listens at an address and answers whoever asks with a number: whether it does, or another has the address. */
function listenAt(address: string, pid: number): Promise<"listens" | "had" | "cannot"> {
  return new Promise((done) => {
    const server = createServer((socket) => {
      socket.on("error", () => undefined);
      socket.end(`${pid}\n`);
    });
    server.on("error", (error) => done(codeOf(error) === "EADDRINUSE" ? "had" : "cannot"));
    server.listen(address, () => {
      // It keeps no process running that is done.
      server.unref();
      done("listens");
    });
  });
}

/** Asks whoever listens at an address for its number; nothing where nobody does. */
function askAt(address: string, platform: string, ms: number): Promise<OtherRunner | undefined> {
  return new Promise((done) => {
    let there = false;
    let said = "";
    const socket = connect(address);
    const answer = (): void => {
      const pid = /^([1-9]\d{0,9})\n/.exec(said)?.[1];
      done(there ? { pid: pid === undefined ? undefined : Number(pid) } : undefined);
      socket.destroy();
    };
    socket.setEncoding("utf8");
    socket.setTimeout(ms, answer);
    socket.on("connect", () => {
      there = true;
    });
    socket.on("data", (chunk) => {
      said = `${said}${chunk}`.slice(0, 16);
    });
    socket.on("error", (error) => {
      // A pipe is there for as long as its process alone: one that lets nobody in is had.
      there ||= platform === "win32" && ["EPERM", "EACCES", "EBUSY"].includes(codeOf(error) ?? "");
      answer();
    });
    socket.on("close", answer);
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
  const address = await deskAddress(desk, platform);
  if (address === undefined) {
    return undefined;
  }
  if (platform !== "win32") {
    await mkdir(join(desk, FOLDER), { recursive: true }).catch(() => undefined);
  }
  for (let tries = 1; tries <= TRIES; tries += 1) {
    if ((await listenAt(address, pid)) !== "had") {
      return undefined;
    }
    const other = await askAt(address, platform, options.askMs ?? ASK_MS);
    if (other !== undefined) {
      return other;
    }
    if (platform !== "win32") {
      // The socket of a process that is gone: what is left of it is a file.
      await rm(address, { force: true }).catch(() => undefined);
    }
  }
  return undefined;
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
