import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

// The system's clipboard, for the one browser no relay stands before (ADR-0207): the product's
// own tool in the Chrome of the agent's OS account, which pastes what the system's clipboard
// holds. `console secret <name> --copy` puts a value there and has it taken off again, and
// `console secret <name> --set --from-clipboard` keeps what it holds. A value is handed to a
// program on its standard input and never as an argument, which a process list shows; what
// takes it off afterwards is handed what the value hashes to, and never the value.

/** What a program of the system's answered: whether it was there to start, how it ended, and what it wrote. */
export interface ToolAnswer {
  readonly started: boolean;
  readonly code: number | null;
  readonly output: string;
}

/** Runs a program of the system's with a text on its standard input, and reads what it writes where `reads` says so. */
export type RunTool = (
  command: string,
  args: readonly string[],
  options: {
    readonly input?: string | undefined;
    readonly env?: Readonly<Record<string, string>> | undefined;
    readonly reads?: boolean | undefined;
    /** Started and left to itself: the command ends, and the program goes on. */
    readonly detached?: boolean | undefined;
  },
) => Promise<ToolAnswer>;

export interface Clipboard {
  /** Puts a text on the clipboard, marked to stay out of clipboard histories where the system has such a mark. */
  copy(value: string): Promise<void>;
  /** The text the clipboard holds; empty where it holds none. */
  read(): Promise<string>;
  clear(): Promise<void>;
  /**
   * Has the clipboard emptied after so many seconds, if it still holds this text then; nobody
   * waits for it. Where what empties it does not start, it is emptied at once, and an error says so.
   */
  clearLater(value: string, seconds: number): Promise<void>;
}

/** Why the clipboard could not be used, in a sentence that says what to install or to do. */
export class ClipboardError extends Error {}

/** How long a program has to answer, and the most that is read of what it writes. */
const TOOL_MS = 30_000;
const MAX_OUTPUT_LENGTH = 64 * 1024;
/**
 * How often, and how many times more, what empties the clipboard later reads it again where it
 * could not be read, Windows' with the screen locked say: every thirty seconds for an hour.
 */
const LATER_EVERY_SECONDS = 30;
const LATER_TRIES = 120;

/** Programs as this machine starts them, with `base` as the environment each begins from. */
export function createRunTool(base: Readonly<Record<string, string | undefined>>): RunTool {
  return (command, args, options) =>
    new Promise<ToolAnswer>((resolve) => {
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(command, [...args], {
          env: { ...base, ...options.env },
          // A program that keeps the clipboard goes on after it answered, and would hold a
          // pipe open with it: only what is read is given one.
          stdio: ["pipe", options.reads === true ? "pipe" : "ignore", "ignore"],
          windowsHide: true,
          detached: options.detached === true,
        });
      } catch {
        resolve({ started: false, code: null, output: "" });
        return;
      }
      let output = "";
      let settled = false;
      const settle = (answer: ToolAnswer): void => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(answer);
        }
      };
      const timer = setTimeout(() => {
        child.kill();
        settle({ started: true, code: null, output });
      }, TOOL_MS);
      child.once("error", () => settle({ started: false, code: null, output: "" }));
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(options.input ?? "");
      if (options.detached === true) {
        // It answers nothing, and is not waited for.
        child.unref();
        child.once("spawn", () => settle({ started: true, code: null, output: "" }));
        return;
      }
      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => {
        output = `${output}${chunk}`.slice(0, MAX_OUTPUT_LENGTH);
      });
      // What is read is whole once its pipe closed; what is not is done when the program is.
      child.once(options.reads === true ? "close" : "exit", (code) =>
        settle({ started: true, code, output }),
      );
    });
}

/** One way of doing a thing with the clipboard: a program, its words, and what it needs said. */
interface Way {
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** Whether the text goes in, or comes out, as base64 of its UTF-8: where a program's own reading of text is the system's old code page. */
  readonly base64?: boolean;
}

/** The ways of one system, the first that is on the machine being the one used. */
interface Ways {
  readonly copy: readonly Way[];
  readonly read: readonly Way[];
  readonly clear: readonly Way[];
  /** What to say where none of them is on the machine. */
  readonly missing: string;
  /** What to say where one is, and the system let it do nothing. */
  readonly refused: string;
}

const NO_DESKTOP = "The system's clipboard did not take it: a session with no desktop has none.";

const POWERSHELL = ["-NoProfile", "-NonInteractive", "-STA", "-Command"] as const;
const FORMS = "Add-Type -AssemblyName System.Windows.Forms;";
/**
 * Windows: the text, with the three formats that say to the system's clipboard history, to its
 * cloud clipboard and to programs that watch the clipboard that this is not theirs to keep.
 */
const WINDOWS_COPY = [
  FORMS,
  "$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()));",
  "$data = New-Object System.Windows.Forms.DataObject;",
  "$data.SetData([System.Windows.Forms.DataFormats]::UnicodeText, $text);",
  "foreach ($format in 'ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard') {",
  "  $data.SetData($format, (New-Object IO.MemoryStream(, [BitConverter]::GetBytes([int]0))))",
  "};",
  "[System.Windows.Forms.Clipboard]::SetDataObject($data, $true)",
].join(" ");
const WINDOWS_READ = `${FORMS} [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([System.Windows.Forms.Clipboard]::GetText())))`;
const WINDOWS_CLEAR = `${FORMS} [System.Windows.Forms.Clipboard]::Clear()`;

/**
 * A Mac: the text, with the type by which a clipboard history knows what is not to be kept
 * (`org.nspasteboard.ConcealedType`), which `pbcopy` cannot say: where this way is refused, no
 * value goes on the clipboard without it.
 */
const MAC_COPY = [
  'ObjC.import("AppKit");',
  "const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;",
  "const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);",
  "const board = $.NSPasteboard.generalPasteboard;",
  "board.clearContents;",
  'board.setStringForType(text, "public.utf8-plain-text");',
  'board.setStringForType($(""), "org.nspasteboard.ConcealedType");',
].join(" ");
/** Without it, a Mac's own programs read and write text in an old encoding where no login said another. */
const MAC_ENV = { LC_CTYPE: "UTF-8" } as const;

function waysOf(
  platform: string,
  env: Readonly<Record<string, string | undefined>>,
): Ways | undefined {
  if (platform === "win32") {
    const shell = (script: string): Way => ({
      command: "powershell.exe",
      args: [...POWERSHELL, script],
      base64: true,
    });
    return {
      copy: [shell(WINDOWS_COPY)],
      read: [shell(WINDOWS_READ)],
      clear: [shell(WINDOWS_CLEAR)],
      missing: "Windows PowerShell did not start, which the clipboard is reached through.",
      // Seen with the screen locked: the system opens the clipboard to nobody then.
      refused:
        "Windows did not open the clipboard: it is closed while the screen is locked, and to a session with no desktop.",
    };
  }
  if (platform === "darwin") {
    return {
      copy: [{ command: "osascript", args: ["-l", "JavaScript", "-e", MAC_COPY], env: MAC_ENV }],
      read: [{ command: "pbpaste", args: [], env: MAC_ENV }],
      clear: [{ command: "pbcopy", args: [], env: MAC_ENV }],
      missing:
        "The clipboard's programs did not start: a runner in no login has no clipboard, and neither has a session nobody is logged in at.",
      refused: NO_DESKTOP,
    };
  }
  const wayland: Ways = {
    copy: [{ command: "wl-copy", args: [] }],
    read: [{ command: "wl-paste", args: ["--no-newline"] }],
    clear: [{ command: "wl-copy", args: ["--clear"] }],
    missing: "",
    refused: "",
  };
  const x11: Ways = {
    copy: [
      { command: "xclip", args: ["-selection", "clipboard", "-in"] },
      { command: "xsel", args: ["--clipboard", "--input"] },
    ],
    read: [
      { command: "xclip", args: ["-selection", "clipboard", "-out"] },
      { command: "xsel", args: ["--clipboard", "--output"] },
    ],
    clear: [
      { command: "xsel", args: ["--clipboard", "--clear"] },
      { command: "xclip", args: ["-selection", "clipboard", "-in"] },
    ],
    missing: "",
    refused: "",
  };
  // A desktop under Wayland often takes the other programs too, through its bridge.
  const first = env.WAYLAND_DISPLAY === undefined ? [x11, wayland] : [wayland, x11];
  return {
    copy: first.flatMap((ways) => ways.copy),
    read: first.flatMap((ways) => ways.read),
    clear: first.flatMap((ways) => ways.clear),
    missing:
      "No program for the clipboard is on this machine: install wl-clipboard where the desktop is Wayland, or xclip or xsel where it is X11. A session with no desktop has no clipboard.",
    refused: NO_DESKTOP,
  };
}

/**
 * What empties the clipboard later, as a script of the runtime the command runs on: handed what
 * to do on its standard input. A clipboard it could not read, or empty, is tried again `every`
 * so many seconds, `tries` times more; one that holds another text is left as it is.
 */
export const CLEAR_LATER_SCRIPT = [
  'const { spawnSync } = require("node:child_process");',
  'const { createHash } = require("node:crypto");',
  'let given = "";',
  'process.stdin.setEncoding("utf8");',
  'process.stdin.on("data", (chunk) => { given += chunk; });',
  'process.stdin.on("end", () => {',
  "  const plan = JSON.parse(given);",
  "  const look = (left) => {",
  "    for (const way of plan.read) {",
  '      const read = spawnSync(way.command, way.args, { env: { ...process.env, ...way.env }, encoding: "utf8", windowsHide: true, timeout: 30000 });',
  "      if (read.error || read.status !== 0) { continue; }",
  '      const text = way.base64 ? Buffer.from(read.stdout.trim(), "base64").toString("utf8") : read.stdout;',
  '      if (createHash("sha256").update(text.replace(/\\r?\\n$/, "")).digest("hex") !== plan.digest) { return; }',
  "      for (const clear of plan.clear) {",
  '        const done = spawnSync(clear.command, clear.args, { env: { ...process.env, ...clear.env }, input: "", windowsHide: true, timeout: 30000 });',
  "        if (!done.error && done.status === 0) { return; }",
  "      }",
  "      break;",
  "    }",
  "    if (left > 0) { setTimeout(() => look(left - 1), plan.every * 1000); }",
  "  };",
  "  setTimeout(() => look(plan.tries), plan.seconds * 1000);",
  "});",
].join("\n");

/**
 * The clipboard of the system the command runs on, through the programs the system has for it;
 * nothing for a system the command knows no program of. `runtime` is the runtime the command
 * itself runs on, which what empties the clipboard later is started with.
 */
export function createClipboard(
  platform: string,
  env: Readonly<Record<string, string | undefined>>,
  run: RunTool,
  runtime: string,
): Clipboard | undefined {
  const ways = waysOf(platform, env);
  if (ways === undefined) {
    return undefined;
  }
  /** The first way that is on the machine and does it; an error where none is, or none does. */
  const through = async (list: readonly Way[], input: string, reads: boolean): Promise<string> => {
    let started = false;
    for (const way of list) {
      const answer = await run(way.command, way.args, {
        input:
          way.base64 === true && !reads ? Buffer.from(input, "utf8").toString("base64") : input,
        env: way.env,
        reads,
      });
      started ||= answer.started;
      if (answer.started && answer.code === 0) {
        return way.base64 === true && reads
          ? Buffer.from(answer.output.trim(), "base64").toString("utf8")
          : answer.output;
      }
    }
    throw new ClipboardError(started ? ways.refused : ways.missing);
  };
  return {
    async copy(value) {
      await through(ways.copy, value, false);
    },
    read: () => through(ways.read, "", true),
    async clear() {
      await through(ways.clear, "", false);
    },
    async clearLater(value, seconds) {
      const later = await run(runtime, ["-e", CLEAR_LATER_SCRIPT], {
        input: JSON.stringify({
          // What the value hashes to, and never the value: this goes to a process that stays.
          digest: createHash("sha256").update(value).digest("hex"),
          seconds,
          every: LATER_EVERY_SECONDS,
          tries: LATER_TRIES,
          read: ways.read,
          clear: ways.clear,
        }),
        detached: true,
      });
      if (later.started) {
        return;
      }
      // Nothing would take it off: it is taken off now, and the copy has failed.
      const emptied = await through(ways.clear, "", false).then(
        () => true,
        () => false,
      );
      throw new ClipboardError(
        emptied
          ? "What takes the value off the clipboard again did not start, so it was taken off at once: nothing is on the clipboard."
          : "What takes the value off the clipboard again did not start, and the clipboard could not be emptied: copy something else over it.",
      );
    },
  };
}
