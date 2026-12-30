import { chmod, open, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import process from "node:process";
import type { Readable } from "node:stream";
import { textOfFile } from "../file-text.js";
import { linesOf } from "../runner/lines.js";
import { secretKeys } from "./keys.js";

// The terminal's side of the command: what is read from it. The command's own tests hand it
// readers of their own.

/** All of standard input, once it ends, as the text of a file is read (`textOfFile`): a shell writes the same mark before what it pipes. */
export function readStdin(): Promise<string> {
  return readWhole(process.stdin);
}

function readWhole(stream: Readable): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    stream.on("data", (chunk: Uint8Array) => {
      chunks.push(chunk);
    });
    stream.on("end", () => resolve(textOfFile(Buffer.concat(chunks))));
    stream.on("error", reject);
  });
}

/**
 * What standard input holds already, without waiting for whoever writes it: nothing at a
 * terminal, where nobody typed for this; of a pipe or a file, all of it where it ends within a
 * moment, and else what came by then. For a form that takes no words there and refuses them
 * all the same: it neither waits at a terminal nor on a pipe that an agent's host left open.
 */
export function readStdinSoFar(waitMs = 200): Promise<string> {
  const { stdin } = process;
  if (stdin.isTTY) {
    return Promise.resolve("");
  }
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    const take = (chunk: Uint8Array): void => {
      chunks.push(chunk);
    };
    const done = (): void => {
      clearTimeout(timer);
      stdin.off("data", take);
      stdin.off("end", done);
      stdin.off("error", done);
      // Left as it is, a pipe nobody closes would keep the command from ending.
      stdin.pause();
      stdin.unref?.();
      resolve(textOfFile(Buffer.concat(chunks)));
    };
    const timer = setTimeout(done, waitMs);
    stdin.on("data", take);
    stdin.on("end", done);
    stdin.on("error", done);
  });
}

/**
 * Standard input a line at a time, for a form of the command that speaks a protocol on it, and
 * the way to let go of it: what reads it holds the process open for as long as more could come.
 * A line that comes before the form reads it is kept for it.
 */
export function stdinLines(): { readonly lines: AsyncIterable<string>; close(): void } {
  const reader = linesOf(process.stdin);
  return {
    lines: reader.lines,
    close: () => {
      reader.close();
      process.stdin.destroy();
    },
  };
}

/** The terminal a secret is typed at: the process's own, and a test's in its place. */
export interface SecretTerminal {
  readonly stdin: Readable & {
    readonly isTTY?: boolean | undefined;
    setRawMode?(raw: boolean): unknown;
  };
  readonly stderr: { write(text: string): unknown };
  /** Ends the command as a Ctrl-C does elsewhere. */
  interrupt(): void;
}

const OWN_TERMINAL: SecretTerminal = {
  get stdin() {
    return process.stdin;
  },
  get stderr() {
    return process.stderr;
  },
  interrupt: () => {
    process.kill(process.pid, "SIGINT");
  },
};

/**
 * A secret typed at the terminal, unseen: the prompt goes to standard error, what is typed is
 * echoed nowhere, Enter ends it, Backspace takes a character back, and Ctrl-C gives the command
 * up as it does elsewhere; what a key that types nothing sends is not taken ({@link secretKeys}). A pipe or a file in place of the terminal is read whole, as
 * {@link readStdin} reads it, so that a script hands the value over as before.
 */
export function readSecret(
  prompt: string,
  terminal: SecretTerminal = OWN_TERMINAL,
): Promise<string> {
  const { stdin, stderr } = terminal;
  if (stdin.isTTY !== true) {
    return readWhole(stdin);
  }
  stderr.write(prompt);
  stdin.setRawMode?.(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    const keys = secretKeys();
    const finish = (interrupted: boolean): void => {
      stdin.off("data", onData);
      stdin.setRawMode?.(false);
      stdin.pause();
      stderr.write("\n");
      if (interrupted) {
        // Raw mode delivers no signal for Ctrl-C: the command ends as any does on one.
        terminal.interrupt();
        return;
      }
      resolve(keys.typed);
    };
    const onData = (chunk: string): void => {
      const state = keys.take(chunk);
      if (state !== "reading") {
        finish(state === "interrupted");
      }
    };
    stdin.on("data", onData);
  });
}

/** A file named on the command line, as text. */
export async function readFileAt(path: string): Promise<string> {
  return textOfFile(await readFile(path));
}

/** A file named on the command line, as bytes: what is handed in. */
export function readBytesAt(path: string): Promise<Uint8Array> {
  return readFile(path);
}

/**
 * The last `most` bytes of a file, and whether it holds more before them: a file that grows
 * for as long as a conversation does is not read whole for its end.
 */
export async function readTailAt(
  path: string,
  most: number,
): Promise<{ readonly bytes: Uint8Array; readonly partial: boolean }> {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const from = Math.max(0, size - most);
    const bytes = new Uint8Array(size - from);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await file.read(bytes, read, bytes.length - read, from + read);
      if (bytesRead === 0) {
        break;
      }
      read += bytesRead;
    }
    return { bytes: bytes.subarray(0, read), partial: from > 0 };
  } finally {
    await file.close();
  }
}

/**
 * A file read from the console, written at the path, or into it under the file's name when
 * the path is a directory; says where it went, in full. With `private`, the file is the OS
 * account's alone to read (mode 600), one that was there before too: what holds a line that is
 * shown once is no other account's of the machine to read. Windows keeps a file to its account's
 * own folders by itself and has no such mode. With `after`, the bytes go after what the file
 * holds and nothing of it is taken away: a path is tried so, with no bytes, before what is to
 * be written there exists. With `keep`, a file written under its own name, the name being the
 * path or the path a directory, takes nothing's place: where a file of that name is there, it is
 * written beside it under a name of its own (`notes-2.md`), since its name is what whoever sent
 * it said and nothing the person asked to write over.
 */
export async function writeBytesAt(
  path: string,
  bytes: Uint8Array,
  name: string,
  options: { readonly private?: boolean; readonly after?: boolean; readonly keep?: boolean } = {},
): Promise<string> {
  const directory = (await stat(path).catch(() => undefined))?.isDirectory() === true;
  const target = directory ? join(path, name) : path;
  if (options.keep === true && (directory || path === name)) {
    return resolve(await writeBeside(target, bytes));
  }
  const flag = options.after === true ? "a" : "w";
  if (options.private === true) {
    await writeFile(target, bytes, { mode: 0o600, flag });
    await chmod(target, 0o600);
  } else {
    await writeFile(target, bytes, { flag });
  }
  return resolve(target);
}

/** Writes a file where none was: at the path, or beside it as `<stem>-2<ending>` and on, the first that is free. */
async function writeBeside(path: string, bytes: Uint8Array): Promise<string> {
  const ending = extname(path);
  const stem = path.slice(0, path.length - ending.length);
  for (let number = 1; number < 1000; number += 1) {
    const candidate = number === 1 ? path : `${stem}-${number}${ending}`;
    try {
      await writeFile(candidate, bytes, { flag: "wx" });
      return candidate;
    } catch (error) {
      if ((error as { readonly code?: unknown }).code !== "EEXIST") {
        throw error;
      }
    }
  }
  throw new Error(`No name is free beside ${path}.`);
}
