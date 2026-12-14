import {
  shellLine,
  lineWithout as theirLineWithout,
  readOnWithoutLine as theirReadOn,
} from "@skillcdn/cli";
import { describe, expect, it } from "vitest";
import { commandLine, lineWithout, NO_LINE_TO_RUN, printerTo, readOnWithoutLine } from "./line.js";

// The line a command prints to be run, and what stands in its place where it has none
// (ADR-0186): the skillcdn command's own rule and sentences, from its entry point for the line.

describe("a line printed to run", () => {
  it("is spelled by the skillcdn command's own rule, after the command's own words", () => {
    // Plain words as they are; what a shell would read into in single quotes; a single quote in
    // double quotes; and nothing where no one spelling is taken whole by every shell.
    expect(commandLine("console skills", ["docs", "--cursor", "two"])).toBe(
      "console skills docs --cursor two",
    );
    expect(commandLine("console skills", ["--search", "card news"])).toBe(
      "console skills --search 'card news'",
    );
    expect(commandLine("console skill", ["skills/it's/SKILL.md"])).toBe(
      'console skill "skills/it\'s/SKILL.md"',
    );
    expect(commandLine("console skill", ["@docs/x", "~/y", "a,b", "50%"])).toBe(
      "console skill '@docs/x' '~/y' 'a,b' '50%'",
    );
    expect(commandLine("console skill", ["it's $(x)"])).toBeUndefined();
    expect(commandLine("console skill", ['say "hi"'])).toBeUndefined();
    // The words of where a pack is read, alone: what follows a command, or nothing.
    expect(commandLine("", ["--project", "web"])).toBe(" --project web");
    expect(commandLine("", [])).toBe("");
    // The library's own line is what is spelled, word for word.
    expect(commandLine("x", ["a b", "c"])).toBe(`x ${shellLine(["a b", "c"])}`);
  });

  it("says in place of a line what the skillcdn command says, as the same values", () => {
    // The entry point for the line exports what the main one does: one sentence under either
    // command, and a change of that command's words comes with its next version.
    expect(lineWithout).toBe(theirLineWithout);
    expect(readOnWithoutLine).toBe(theirReadOn);
    expect(lineWithout("console skill --file", "this file,")).toBe(
      "console skill --file with this file, quoted for your shell (no line is printed to run: a word of it has no one spelling that bash, zsh and PowerShell all take whole)",
    );
    // A cursor that has a spelling is spelled, and one that has none is quoted as data.
    expect(readOnWithoutLine("a b")).toContain("--cursor 'a b' in place of any it had");
    expect(readOnWithoutLine("it's $x")).toContain(
      `--cursor ${JSON.stringify("it's $x")} in place`,
    );
    // The console's own sentences, where they stand beside words of its own, end the same way.
    expect(readOnWithoutLine("x").endsWith(NO_LINE_TO_RUN)).toBe(true);
  });
});

describe("what the command writes to a stream", () => {
  const ESC = String.fromCodePoint(0x1b);
  const BELL = String.fromCodePoint(0x07);
  const CSI = String.fromCodePoint(0x9b);
  const SHOWN = String.fromCodePoint(0xfffd);
  // A pack's text that sets the window's title, then moves back over the line to run before it.
  const hostile = `Run: console take 7\n${ESC}]0;owned${BELL}${ESC}[1A${ESC}[2Kconsole take 9\r\nnext\ttabbed${CSI}2J\rover`;

  const streamOf = (isTTY: boolean | undefined) => {
    const written: string[] = [];
    return {
      written,
      stream: {
        ...(isTTY === undefined ? {} : { isTTY }),
        write: (text: string) => {
          written.push(text);
          return true;
        },
      },
    };
  };

  it("shows a control character at a terminal and obeys none, keeping tabs and line ends", () => {
    const { written, stream } = streamOf(true);
    printerTo(stream)(hostile);
    expect(written).toEqual([
      `Run: console take 7\n${SHOWN}]0;owned${SHOWN}${SHOWN}[1A${SHOWN}[2Kconsole take 9\r\nnext\ttabbed${SHOWN}2J${SHOWN}over`,
    ]);
    expect(written[0]).not.toContain(ESC);
  });

  it("passes the text on byte for byte through a pipe or into a file, as an agent reads it", () => {
    for (const isTTY of [false, undefined]) {
      const { written, stream } = streamOf(isTTY);
      printerTo(stream)(hostile);
      expect(written).toEqual([hostile]);
    }
  });

  it("writes plain text to a terminal as it is", () => {
    const { written, stream } = streamOf(true);
    const plain = "Task #7 written: 판정자를 화면에\n  state: ready\n";
    printerTo(stream)(plain);
    expect(written).toEqual([plain]);
  });
});
