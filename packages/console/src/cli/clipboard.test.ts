import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CLEAR_LATER_SCRIPT,
  ClipboardError,
  createClipboard,
  createRunTool,
  type RunTool,
  type ToolAnswer,
} from "./clipboard.js";

// The system's clipboard as the command reaches it (ADR-0207), against programs that are played
// here: which program of each system is asked, with what, and that a value goes to a program on
// its standard input alone, and to what takes it off later never at all.

/** A value made of parts, with what an old code page and a shell would each trip on. */
const VALUE = ["Zx", "9", '"', "&", " ", "é", "%", "tail"].join("");

interface Asked {
  readonly command: string;
  readonly args: readonly string[];
  readonly input: string | undefined;
  readonly env: Readonly<Record<string, string>> | undefined;
  readonly reads: boolean;
  readonly detached: boolean;
}

/** Programs that are played: each answers what the table says of it, and one not in it is not on the machine. */
function programs(table: Record<string, (asked: Asked) => Partial<ToolAnswer>>) {
  const asked: Asked[] = [];
  const run: RunTool = async (command, args, options) => {
    const one: Asked = {
      command,
      args,
      input: options.input,
      env: options.env,
      reads: options.reads === true,
      detached: options.detached === true,
    };
    asked.push(one);
    const played = table[command];
    if (played === undefined) {
      return { started: false, code: null, output: "" };
    }
    return { started: true, code: 0, output: "", ...played(one) };
  };
  return { run, asked };
}

const base64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");
/** Whether the value is in any word a program was started with, where a list of processes shows it. */
const inWords = (asked: readonly Asked[], value: string): boolean =>
  asked.some((one) =>
    [one.command, ...one.args, ...Object.values(one.env ?? {})].some(
      (word) => word.includes(value) || word.includes(base64(value)),
    ),
  );

describe("the system's clipboard", () => {
  it("is reached on Windows through its own shell, with the marks that keep a text out of the history and the cloud", async () => {
    let held = "";
    const { run, asked } = programs({
      "powershell.exe": (one) => {
        const script = one.args.at(-1) ?? "";
        if (script.includes("SetDataObject")) {
          held = Buffer.from(one.input ?? "", "base64").toString("utf8");
          return {};
        }
        if (script.includes("Clear()")) {
          held = "";
          return {};
        }
        // What it writes ends with a line break of the shell's own.
        return { output: `${base64(held)}\r\n` };
      },
    });
    const clipboard = createClipboard("win32", {}, run, "node");
    await clipboard?.copy(VALUE);
    expect(held).toBe(VALUE);
    expect(asked[0]?.args.slice(0, 4)).toEqual([
      "-NoProfile",
      "-NonInteractive",
      "-STA",
      "-Command",
    ]);
    const copying = asked[0]?.args.at(-1) ?? "";
    for (const mark of [
      "ExcludeClipboardContentFromMonitorProcessing",
      "CanIncludeInClipboardHistory",
      "CanUploadToCloudClipboard",
    ]) {
      expect(copying).toContain(mark);
    }
    // The text goes in as base64 of its UTF-8: the shell reads its input in an old code page.
    expect(asked[0]?.input).toBe(base64(VALUE));
    expect(asked[0]?.reads).toBe(false);
    expect(await clipboard?.read()).toBe(VALUE);
    expect(asked[1]?.reads).toBe(true);
    await clipboard?.clear();
    expect(held).toBe("");
    expect(await clipboard?.read()).toBe("");
    expect(inWords(asked, VALUE)).toBe(false);
  });

  it("is reached on a Mac with the type a clipboard history leaves alone, and not at all where that way is refused", async () => {
    let held = "";
    const marked: boolean[] = [];
    const mac = (scripted: boolean) =>
      programs({
        ...(scripted
          ? {
              osascript: (one: Asked) => {
                held = one.input ?? "";
                marked.push(true);
                return {};
              },
            }
          : { osascript: () => ({ code: 1 }) }),
        pbcopy: (one) => {
          held = one.input ?? "";
          marked.push(false);
          return {};
        },
        pbpaste: () => ({ output: held }),
      });
    const first = mac(true);
    const clipboard = createClipboard("darwin", {}, first.run, "node");
    await clipboard?.copy(VALUE);
    expect(held).toBe(VALUE);
    expect(marked).toEqual([true]);
    expect(first.asked[0]).toMatchObject({ command: "osascript", input: VALUE });
    expect(first.asked[0]?.args.slice(0, 3)).toEqual(["-l", "JavaScript", "-e"]);
    expect(first.asked[0]?.args[3]).toContain("org.nspasteboard.ConcealedType");
    // A Mac's own programs take text in an old encoding where no login said another.
    expect(first.asked.every((one) => one.env?.LC_CTYPE === "UTF-8")).toBe(true);
    expect(await clipboard?.read()).toBe(VALUE);
    await clipboard?.clear();
    expect(held).toBe("");
    expect(inWords(first.asked, VALUE)).toBe(false);

    // A value goes on no clipboard without the mark: where it cannot be said, nothing is copied.
    const second = mac(false);
    const refused = await createClipboard("darwin", {}, second.run, "node")
      ?.copy(VALUE)
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(refused).toBeInstanceOf(ClipboardError);
    expect(held).toBe("");
    expect(marked).toEqual([true, false]);
    expect(second.asked.map((one) => one.command)).toEqual(["osascript"]);
    expect(inWords(second.asked, VALUE)).toBe(false);
  });

  it("is reached on Linux through the program the desktop has, the one of the session first", async () => {
    const plays = (names: readonly string[]) => {
      let held = "";
      const made = programs(
        Object.fromEntries(
          names.map((name) => [
            name,
            (one: Asked): Partial<ToolAnswer> => {
              if (one.reads) {
                return { output: held };
              }
              held = one.args.some((word) => word.includes("clear")) ? "" : (one.input ?? "");
              return {};
            },
          ]),
        ),
      );
      return { ...made, held: () => held };
    };
    // Under Wayland its own programs are asked first, and the others where they are not there.
    const wayland = plays(["wl-copy", "wl-paste", "xclip"]);
    const first = createClipboard("linux", { WAYLAND_DISPLAY: "wayland-0" }, wayland.run, "node");
    await first?.copy(VALUE);
    expect(await first?.read()).toBe(VALUE);
    await first?.clear();
    expect(wayland.held()).toBe("");
    expect(wayland.asked.map((one) => [one.command, ...one.args].join(" "))).toEqual([
      "wl-copy",
      "wl-paste --no-newline",
      "wl-copy --clear",
    ]);
    const bridged = plays(["xsel"]);
    const second = createClipboard("linux", { WAYLAND_DISPLAY: "wayland-0" }, bridged.run, "node");
    await second?.copy(VALUE);
    expect(bridged.held()).toBe(VALUE);
    expect(bridged.asked.map((one) => one.command)).toEqual(["wl-copy", "xclip", "xsel"]);
    // Under X11 the order is the other one.
    const x11 = plays(["xclip", "wl-copy"]);
    const third = createClipboard("linux", { DISPLAY: ":0" }, x11.run, "node");
    await third?.copy(VALUE);
    expect(x11.asked.map((one) => [one.command, ...one.args].join(" "))).toEqual([
      "xclip -selection clipboard -in",
    ]);
    expect(await third?.read()).toBe(VALUE);
    for (const made of [wayland, bridged, x11]) {
      expect(inWords(made.asked, VALUE)).toBe(false);
    }
  });

  it("says what to install where no program is on the machine, and that there is no clipboard where one refuses", async () => {
    const none = programs({});
    for (const [platform, word] of [
      ["linux", "install wl-clipboard where the desktop is Wayland, or xclip or xsel"],
      ["darwin", "a runner in no login has no clipboard"],
      ["win32", "Windows PowerShell did not start"],
    ] as const) {
      const clipboard = createClipboard(platform, {}, none.run, "node");
      for (const act of [
        () => clipboard?.copy(VALUE),
        () => clipboard?.read(),
        () => clipboard?.clear(),
      ]) {
        const refused = await act()?.then(
          () => undefined,
          (error: unknown) => error,
        );
        expect(refused, platform).toBeInstanceOf(ClipboardError);
        expect((refused as Error).message).toContain(word);
        expect((refused as Error).message).not.toContain(VALUE);
      }
    }
    // The screen is locked: the shell is there, and the system opens the clipboard to nobody.
    const locked = programs({ "powershell.exe": () => ({ code: 1 }) });
    const closed = await createClipboard("win32", {}, locked.run, "node")
      ?.read()
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(closed).toBeInstanceOf(ClipboardError);
    expect((closed as Error).message).toBe(
      "Windows did not open the clipboard: it is closed while the screen is locked, and to a session with no desktop.",
    );
    // A session with no desktop: the program is there, and has nothing to reach.
    const headless = programs({ xclip: () => ({ code: 1 }), "wl-copy": () => ({ code: 1 }) });
    const refused = await createClipboard("linux", {}, headless.run, "node")
      ?.copy(VALUE)
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(refused).toBeInstanceOf(ClipboardError);
    expect((refused as Error).message).toBe(
      "The system's clipboard did not take it: a session with no desktop has none.",
    );
  });

  it("has a text taken off later by a process that is handed what the text hashes to, and never the text", async () => {
    const { run, asked } = programs({ "/opt/node/bin/node": () => ({}) });
    await createClipboard("linux", { DISPLAY: ":0" }, run, "/opt/node/bin/node")?.clearLater(
      VALUE,
      30,
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      command: "/opt/node/bin/node",
      args: ["-e", CLEAR_LATER_SCRIPT],
      detached: true,
    });
    const plan = JSON.parse(asked[0]?.input ?? "null") as {
      digest: string;
      seconds: number;
      read: { command: string }[];
      clear: { command: string }[];
    };
    expect(plan.digest).toBe(createHash("sha256").update(VALUE).digest("hex"));
    expect(plan.seconds).toBe(30);
    expect(plan.read.map((way) => way.command)).toEqual(["xclip", "xsel", "wl-paste"]);
    expect(plan.clear.map((way) => way.command)).toEqual(["xsel", "xclip", "wl-copy"]);
    expect(asked[0]?.input).not.toContain(VALUE);
    expect(asked[0]?.input).not.toContain(base64(VALUE));
    expect(inWords(asked, VALUE)).toBe(false);

    // Where that process does not start, nothing would take the text off: it is taken off at
    // once, and the copy is said to have failed.
    let held = VALUE;
    const unstarted = programs({
      xsel: () => {
        held = "";
        return {};
      },
    });
    const refused = await createClipboard("linux", { DISPLAY: ":0" }, unstarted.run, "node")
      ?.clearLater(VALUE, 30)
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(refused).toBeInstanceOf(ClipboardError);
    expect((refused as Error).message).toContain("taken off at once");
    expect(held).toBe("");
    const nowhere = await createClipboard("linux", { DISPLAY: ":0" }, programs({}).run, "node")
      ?.clearLater(VALUE, 30)
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect((nowhere as Error).message).toContain("copy something else over it");
  });
});

describe("what takes a text off the clipboard later", () => {
  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  /** A file that stands for the clipboard, and the two programs that read it and empty it: this runtime, each. */
  const standIn = (holds: string) => {
    const folder = mkdtempSync(join(tmpdir(), "console-clipboard-"));
    folders.push(folder);
    const file = join(folder, "clipboard.txt");
    writeFileSync(file, holds, "utf8");
    const read = {
      command: process.execPath,
      args: [
        "-e",
        'process.stdout.write(require("node:fs").readFileSync(process.argv[1], "utf8"))',
        file,
      ],
    };
    const clear = {
      command: process.execPath,
      args: ["-e", 'require("node:fs").writeFileSync(process.argv[1], "")', file],
    };
    return { file, read, clear };
  };
  const later = (plan: object): void => {
    const done = spawnSync(process.execPath, ["-e", CLEAR_LATER_SCRIPT], {
      input: JSON.stringify(plan),
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(done.status, done.stderr).toBe(0);
  };
  const digest = createHash("sha256").update(VALUE).digest("hex");

  it("empties a clipboard that still holds the text, and leaves one that holds something else", () => {
    // With the line break a program adds to what it reads; a program that is not on the
    // machine is passed over for the next way.
    const same = standIn(`${VALUE}${String.fromCodePoint(10)}`);
    const missing = { command: join(same.file, "no-such-program"), args: [] };
    later({ digest, seconds: 0, read: [missing, same.read], clear: [missing, same.clear] });
    expect(readFileSync(same.file, "utf8")).toBe("");
    const other = standIn("something a person copied since");
    later({ digest, seconds: 0, read: [other.read], clear: [other.clear] });
    expect(readFileSync(other.file, "utf8")).toBe("something a person copied since");
  }, 60_000);

  it("reads a clipboard that refused it again a while later, as often as it is told, and then leaves it", () => {
    // The first read is refused, as a locked screen refuses one, and the second taken.
    const locked = standIn(VALUE);
    const opened = join(locked.file, "..", "opened");
    const once = {
      command: process.execPath,
      args: [
        "-e",
        'const fs = require("node:fs"); if (!fs.existsSync(process.argv[2])) { fs.writeFileSync(process.argv[2], ""); process.exit(1); } process.stdout.write(fs.readFileSync(process.argv[1], "utf8"));',
        locked.file,
        opened,
      ],
    };
    later({ digest, seconds: 0, every: 0, tries: 2, read: [once], clear: [locked.clear] });
    expect(readFileSync(locked.file, "utf8")).toBe("");
    // One that never opens is left once the tries are over, and the process ends.
    const closed = standIn(VALUE);
    const never = { command: process.execPath, args: ["-e", "process.exit(1)"] };
    later({ digest, seconds: 0, every: 0, tries: 2, read: [never], clear: [closed.clear] });
    expect(readFileSync(closed.file, "utf8")).toBe(VALUE);
  }, 60_000);

  it("is started as the system starts a program: the text on its standard input, its answer read, and a program that is not there said so", async () => {
    // From an environment that holds nothing: a program named by its whole path needs none.
    const run = createRunTool({});
    const echoed = await run(
      process.execPath,
      [
        "-e",
        'let all = ""; process.stdin.setEncoding("utf8"); process.stdin.on("data", (chunk) => { all += chunk; }); process.stdin.on("end", () => { process.stdout.write(all.toUpperCase()); });',
      ],
      { input: "handed in", reads: true },
    );
    expect(echoed).toEqual({ started: true, code: 0, output: "HANDED IN" });
    const folder = mkdtempSync(join(tmpdir(), "console-clipboard-"));
    folders.push(folder);
    const missing = await run(join(folder, "no-such-program"), [], { input: "x" });
    expect(missing).toEqual({ started: false, code: null, output: "" });
  }, 60_000);
});
