import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { PassThrough } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileAt, readSecret, writeBytesAt } from "./terminal.js";

// How the command writes a file at a path a person named: whole, or after what is there, and
// for the account alone where it holds what is shown once; and how it reads a secret that is
// typed, which nothing may show.

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "console-terminal-"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("writing a file at a path", () => {
  it("writes the bytes at the path, or under the file's name where the path is a directory", async () => {
    const at = join(dir, "line.md");
    expect(await writeBytesAt(at, bytes("one"), "named.md")).toBe(at);
    expect(await readFile(at, "utf8")).toBe("one");
    // What was there is replaced.
    await writeBytesAt(at, bytes("two"), "named.md");
    expect(await readFile(at, "utf8")).toBe("two");
    expect(await writeBytesAt(dir, bytes("three"), "named.md")).toBe(join(dir, "named.md"));
    expect(await readFile(join(dir, "named.md"), "utf8")).toBe("three");
  });

  it("takes no file's place with a file written under its own name, where it is asked to keep", async () => {
    const here = await mkdtemp(join(tmpdir(), "console-keep-"));
    try {
      await writeFile(join(here, "CLAUDE.md"), "the agent's own");
      // Into a directory, under its name: beside the one that is there, and again beside both.
      expect(await writeBytesAt(here, bytes("sent"), "CLAUDE.md", { keep: true })).toBe(
        join(here, "CLAUDE-2.md"),
      );
      expect(await writeBytesAt(here, bytes("again"), "CLAUDE.md", { keep: true })).toBe(
        join(here, "CLAUDE-3.md"),
      );
      expect(await readFile(join(here, "CLAUDE.md"), "utf8")).toBe("the agent's own");
      expect(await readFile(join(here, "CLAUDE-3.md"), "utf8")).toBe("again");
      // A path a person named is theirs to write over.
      const named = join(here, "seen.png");
      await writeFile(named, "before");
      expect(await writeBytesAt(named, bytes("after"), "CLAUDE.md", { keep: true })).toBe(named);
      expect(await readFile(named, "utf8")).toBe("after");
    } finally {
      await rm(here, { recursive: true, force: true });
    }
  });

  it("tries a path without taking away what is at it, and makes the file where there is none", async () => {
    const kept = join(dir, "kept.md");
    await writeFile(kept, "the line of the invitation before");
    // A try: no bytes, after what the file holds. The line that stands is still there.
    await writeBytesAt(kept, new Uint8Array(), "kept.md", { private: true, after: true });
    expect(await readFile(kept, "utf8")).toBe("the line of the invitation before");
    // The line that takes its place is written whole.
    await writeBytesAt(kept, bytes("the new line"), "kept.md", { private: true });
    expect(await readFile(kept, "utf8")).toBe("the new line");
    const made = join(dir, "made.md");
    await writeBytesAt(made, new Uint8Array(), "made.md", { private: true, after: true });
    expect(await readFile(made, "utf8")).toBe("");
    // A path that cannot be written says so, before anything else is done.
    await expect(
      writeBytesAt(join(dir, "none", "line.md"), new Uint8Array(), "line.md", { after: true }),
    ).rejects.toThrow();
  });

  it("keeps a private file to its account, one that was there before too", async () => {
    // Windows keeps a file to its account's folders by itself and has no such mode.
    if (process.platform === "win32") {
      return;
    }
    const open = join(dir, "open.md");
    await writeFile(open, "x", { mode: 0o644 });
    await writeBytesAt(open, bytes("y"), "open.md", { private: true });
    expect((await stat(open)).mode & 0o777).toBe(0o600);
    await writeBytesAt(open, new Uint8Array(), "open.md", { private: true, after: true });
    expect((await stat(open)).mode & 0o777).toBe(0o600);
  });
});

/** "- one\n- two é" as Windows PowerShell 5.1 writes it: with `-Encoding utf8`, without it, and the other way round. */
const WITH_A_MARK: readonly (readonly [string, Uint8Array])[] = [
  ["UTF-8", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("- one\n- two é")])],
  ["UTF-16", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("- one\n- two é", "utf16le")])],
  [
    "UTF-16, the high byte first",
    Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from("- one\n- two é", "utf16le").swap16()]),
  ],
];

describe("a file a person wrote", () => {
  it.each(WITH_A_MARK)(
    "is read by the mark it begins with, and without it: %s",
    async (name, of) => {
      const at = join(dir, `${name}.md`);
      await writeFile(at, of);
      expect(await readFileAt(at)).toBe("- one\n- two é");
    },
  );

  it("is UTF-8 where it begins with no mark, and keeps one within it", async () => {
    const at = join(dir, "plain.md");
    await writeFile(at, "é\uFEFF");
    expect(await readFileAt(at)).toBe("é\uFEFF");
    await writeFile(at, "");
    expect(await readFileAt(at)).toBe("");
  });
});

describe("a secret typed at the terminal", () => {
  /** A terminal that keeps, in order, what is done to it: a key it echoed would stand there. */
  const terminalOf = (isTTY: boolean) => {
    const done: string[] = [];
    const stdin = Object.assign(new PassThrough(), {
      isTTY,
      setRawMode: (raw: boolean) => done.push(raw ? "raw" : "as it was"),
    });
    return {
      done,
      stdin,
      stderr: { write: (text: string) => done.push(text) },
      interrupt: () => done.push("interrupt"),
    };
  };

  it("is asked for on standard error and shown nowhere, and the terminal is left as it was", async () => {
    const terminal = terminalOf(true);
    const typed = readSecret("Token: ", terminal);
    terminal.stdin.write("ab");
    terminal.stdin.write("\u007fc\r");
    expect(await typed).toBe("ac");
    expect(terminal.done).toEqual(["Token: ", "raw", "as it was", "\n"]);
    // Nothing more is waited for: the command may end.
    expect(terminal.stdin.isPaused()).toBe(true);
    expect(terminal.stdin.listenerCount("data")).toBe(0);
  });

  it("is given up by Ctrl-C, which hands nothing on and leaves the terminal as it was first", async () => {
    const terminal = terminalOf(true);
    const typed = readSecret("Token: ", terminal);
    terminal.stdin.write("half\u0003");
    await expect.poll(() => terminal.done).toContain("interrupt");
    expect(terminal.done).toEqual(["Token: ", "raw", "as it was", "\n", "interrupt"]);
    expect(await Promise.race([typed, Promise.resolve("nothing yet")])).toBe("nothing yet");
  });

  it("is read whole from a pipe in the terminal's place, with nothing asked", async () => {
    const terminal = terminalOf(false);
    const read = readSecret("Token: ", terminal);
    terminal.stdin.write("one\n");
    terminal.stdin.end("two\n");
    expect(await read).toBe("one\ntwo\n");
    expect(terminal.done).toEqual([]);
  });

  it.each(WITH_A_MARK)("is read from a pipe as a file is, without its mark: %s", async (_, of) => {
    const terminal = terminalOf(false);
    const read = readSecret("Token: ", terminal);
    // Cut within the mark, as a pipe may.
    terminal.stdin.write(of.subarray(0, 1));
    terminal.stdin.end(of.subarray(1));
    expect(await read).toBe("- one\n- two é");
  });
});
