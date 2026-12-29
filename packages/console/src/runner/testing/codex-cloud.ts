import type { Spawn } from "../types.js";
import { type FakeChild, fakeChild } from "./child.js";

// A stand-in for `codex exec --cloud` (docs/specs/runner/the-codex-cloud-driver.md): it takes
// the words the real command takes, prints what the real command printed when it was run
// signed in (0.180.0-alpha.5.1, 2026-12-28), and refuses what that one refused, in its words and
// with its exit code. The provider's side is a few threads the test can look at: which holds a
// turn, and what each was sent. Nothing here speaks to a network.

/** The line every turn ends with: the product counts nothing of a turn on its provider's machines. */
export const NO_USAGE = {
  input_tokens: 0,
  cached_input_tokens: 0,
  cache_write_input_tokens: 0,
  output_tokens: 0,
  reasoning_output_tokens: 0,
};

/**
 * The refusals, in the product's own words, each as it stood on its standard error, whole: one
 * line each, but for the usage it prints for an argument it does not know and the causes it
 * lists for a picture it could not decode. What it says of a file that is not there is the
 * system's own, in the system's language, before the code.
 */
export const CLOUD_REFUSALS = {
  active: "Error: remote thread already has an active turn",
  signedOut: "Error: Sign in with ChatGPT and reopen Codex to use Cloud.",
  local: "Error: --cloud cannot apply local provider, profile, permission, or worktree options",
  sandboxOnResume:
    "error: unexpected argument '-s' found\n\n  tip: to pass '-s' as a value, use '-- -s'\n\nUsage: codex exec resume [OPTIONS] [SESSION_ID] [PROMPT]\n\nFor more information, try '--help'.",
  noEnvironment: "Error: --env requires a saved environment ID",
  unknownEnvironment:
    "Error: thread/start failed: gRPC failed; request outcome may be unknown: RpcStatus { code: 3, .. } (code -32000)",
  unknownThread:
    "Error: thread/resume failed: mutation outcome unknown; do not automatically retry: gRPC failed; request outcome may be unknown: RpcStatus { code: 3, .. } (code -32000)",
  notAThread: "Error: remote resume requires a thread UUID",
  kept: "Error: Cloud resume uses the thread's saved environment and model",
  effort: "Error: Unsupported --effort level for --cloud. Try low, medium, or high.",
  noPrompt: "No prompt provided via stdin.",
  noPicture: "Error: No such file or directory (os error 2)",
  notAPicture: "Error: unsupported image `image/png`",
  brokenPicture:
    "Error: failed to decode image at picture-1.png: Format error decoding Png: Corrupt deflate stream. BadZlibHeader\n\nCaused by:\n    0: Format error decoding Png: Corrupt deflate stream. BadZlibHeader\n    1: Corrupt deflate stream. BadZlibHeader",
} as const;

/** The models the stand-in's provider knows. */
const MODELS = ["gpt-6-sol", "gpt-6-luna"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The options that are the local run's alone, which the real command refuses beside `--cloud`. */
const LOCAL = new Set(["-s", "--sandbox", "-p", "--profile", "--oss", "--worktree", "-C", "--cd"]);

/** A thread on the provider's side. */
export interface CloudThread {
  readonly id: string;
  readonly model: string | undefined;
  readonly environment: string | undefined;
  /** The words of each turn it was sent, in order, with how many pictures came with them, and whether it completed. */
  readonly turns: {
    readonly text: string;
    readonly pictures: number;
    /** When it began. */
    readonly at: number;
    readonly effort?: string;
    ended?: "well";
  }[];
  /** Whether a turn runs in it. */
  active: boolean;
}

/** What the next turn the provider takes does, in place of answering and completing. */
export type CloudTurn =
  /** Answers with these messages and completes. */
  | { readonly says: readonly string[] }
  /** Begins, and runs until the test ends it: by `finish`, or never. */
  | { readonly holds: true }
  /** Begins, and fails in the product's words. */
  | { readonly fails: string }
  /** Begins, prints these lines as they stand, and completes with this usage where one is given. */
  | { readonly prints: readonly unknown[]; readonly usage?: Readonly<Record<string, unknown>> }
  /** The call ends with these words before the product says that a turn began, the thread open. */
  | { readonly lost: string }
  /** The thread opens, and the call says no more until it is ended. */
  | { readonly opens: true }
  /** The call says nothing until it ends with these words, by whoever ends it or as the test has it; `sent` where the turn runs all the same, until the test ends it. */
  | { readonly mute: string; readonly sent?: boolean }
  /** Answers and completes, and the call does not end by itself. */
  | { readonly stays: true }
  /** The call ends with these words and prints nothing, no thread among it. */
  | { readonly refuses: string };

/** One call the stand-in was started for. */
export interface CloudCall {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly child: FakeChild;
  /** What it was written on its standard input before that closed. */
  input: string;
  /** Ends the turn it holds, as the provider does: the last message, the completion, and its own end. */
  finish(text?: string): void;
  /** Fails the turn it holds, in these words. */
  fail(words: string): void;
  /** Whether its turn is held: under way until the test ends it. */
  holds: boolean;
}

/**
 * The calls one stand-in answers, far past what a test makes. It keeps every call, so a driver
 * that calls again without end would fill the memory of the tests: it fails to start instead,
 * and the test fails by what it expects.
 */
const MOST_CALLS = 500;

export function codexCloud(
  over: {
    signedIn?: boolean;
    environments?: readonly string[];
    /** Whether a file is there for the command to read as a picture; none is where left out. */
    exists?: (path: string) => boolean;
    /** What the command says of a picture it is named and does not take, by its path; nothing for one it takes. */
    refusesPicture?: (path: string) => string | undefined;
  } = {},
) {
  const threads = new Map<string, CloudThread>();
  const calls: CloudCall[] = [];
  const scripted: CloudTurn[] = [];
  const state = { signedIn: over.signedIn ?? true };
  let made = 0;
  const nextId = (): string => {
    made += 1;
    return `0199c4d8-0000-7000-8000-${String(made).padStart(12, "0")}`;
  };

  /** Reads the words after `exec` as the real command does: options, `resume` with its thread, and the prompt. */
  const parse = (words: readonly string[]) => {
    const options = new Map<string, string>();
    const pictures: string[] = [];
    const positionals: string[] = [];
    const local: string[] = [];
    let cloud = false;
    for (let at = 0; at < words.length; at += 1) {
      const word = words[at] ?? "";
      if (word === "--cloud") {
        cloud = true;
      } else if (word === "--json" || word === "--skip-git-repo-check") {
        // Taken, and nothing to keep.
      } else if (word === "-i" || word === "--image") {
        // Every word up to the next option is a picture's, as the real command reads the flag.
        while (at + 1 < words.length && !/^-./.test(words[at + 1] ?? "")) {
          at += 1;
          pictures.push(words[at] ?? "");
        }
      } else if (word === "-m" || word === "--model" || word === "--env" || word === "--effort") {
        at += 1;
        options.set(word === "--model" ? "-m" : word, words[at] ?? "");
      } else if (LOCAL.has(word)) {
        local.push(word);
        if (word !== "--oss" && word !== "--worktree") {
          at += 1;
        }
      } else {
        positionals.push(word);
      }
    }
    return { options, pictures, positionals, local, cloud };
  };

  const spawn: Spawn = (_command, args, options) => {
    if (calls.length >= MOST_CALLS) {
      throw new Error(`the stand-in was called ${MOST_CALLS} times`);
    }
    const child = fakeChild({
      written: (line) => {
        call.input = call.input.length === 0 ? line : `${call.input}\n${line}`;
      },
      closed: () =>
        queueMicrotask(() => {
          // One that was ended before its words were whole hands nobody any.
          if (!gone) {
            run();
          }
        }),
      signalled: (signal) => {
        gone = true;
        // Ended by whoever started it: the provider's turn, where one runs, goes on.
        if (last === undefined) {
          child.exits(null, signal);
        } else {
          refuse(last);
        }
      },
    });
    const call: CloudCall = {
      args,
      cwd: options.cwd,
      env: options.env,
      child,
      input: "",
      finish: () => undefined,
      fail: () => undefined,
      holds: false,
    };
    calls.push(call);
    /** What it writes as it is ended, where it has words for it. */
    let last: string | undefined;
    let gone = false;
    const refuse = (words: string, code = 1): void => {
      child.writes(words);
      child.exits(code);
    };
    const run = (): void => {
      if (args[0] === "--version") {
        child.says("codex-cli 0.180.0-alpha.5.1");
        child.exits(0);
        return;
      }
      if (args[0] === "debug" && args[1] === "models") {
        child.says({
          models: MODELS.map((slug) => ({
            slug,
            visibility: "list",
            supported_reasoning_levels: ["low", "medium", "high", "xhigh"].map((effort) => ({
              effort,
            })),
          })),
        });
        child.exits(0);
        return;
      }
      if (args[0] !== "exec") {
        refuse(`error: unrecognized subcommand '${args[0] ?? ""}'`, 2);
        return;
      }
      const resumes = args.indexOf("resume");
      const said = parse(args.slice(1).filter((_, index) => index !== resumes - 1));
      if (resumes !== -1 && said.local.includes("-s")) {
        refuse(CLOUD_REFUSALS.sandboxOnResume, 2);
        return;
      }
      if (!said.cloud) {
        refuse("error: the stand-in runs no turn on this machine", 2);
        return;
      }
      if (said.local.length > 0) {
        refuse(CLOUD_REFUSALS.local);
        return;
      }
      const environment = said.options.get("--env");
      if (environment !== undefined && environment.length === 0) {
        refuse(CLOUD_REFUSALS.noEnvironment);
        return;
      }
      const effort = said.options.get("--effort");
      if (effort !== undefined && !["low", "medium", "high"].includes(effort)) {
        refuse(CLOUD_REFUSALS.effort);
        return;
      }
      const [first, second] = said.positionals;
      const id = resumes === -1 ? undefined : first;
      const prompt = resumes === -1 ? first : second;
      if (id !== undefined && (said.options.has("-m") || environment !== undefined)) {
        refuse(CLOUD_REFUSALS.kept);
        return;
      }
      if (id !== undefined && !UUID.test(id)) {
        refuse(CLOUD_REFUSALS.notAThread);
        return;
      }
      if (!state.signedIn) {
        refuse(CLOUD_REFUSALS.signedOut);
        return;
      }
      const text = prompt === "-" || prompt === undefined ? call.input : prompt;
      if (text.trim().length === 0) {
        refuse(CLOUD_REFUSALS.noPrompt);
        return;
      }
      // A picture is named from the folder the call runs in, or by its whole path.
      const whole = (path: string): string =>
        /^(?:\/|[A-Za-z]:[\\/])/.test(path) ? path : `${options.cwd}/${path}`;
      if (said.pictures.some((path) => over.exists?.(whole(path)) !== true)) {
        refuse(CLOUD_REFUSALS.noPicture);
        return;
      }
      const unread = said.pictures.map((path) => over.refusesPicture?.(whole(path))).find(Boolean);
      if (unread !== undefined) {
        refuse(unread);
        return;
      }
      if (
        environment !== undefined &&
        !(over.environments ?? []).includes(environment) &&
        id === undefined
      ) {
        refuse(CLOUD_REFUSALS.unknownEnvironment);
        return;
      }
      let thread = id === undefined ? undefined : threads.get(id);
      if (id !== undefined && thread === undefined) {
        refuse(CLOUD_REFUSALS.unknownThread);
        return;
      }
      if (thread?.active === true) {
        refuse(CLOUD_REFUSALS.active);
        return;
      }
      const does = scripted.shift() ?? { says: ["ready"] };
      if ("refuses" in does) {
        refuse(does.refuses);
        return;
      }
      if (thread === undefined) {
        thread = {
          id: nextId(),
          model: said.options.get("-m"),
          environment,
          turns: [],
          active: false,
        };
        threads.set(thread.id, thread);
      }
      const mine = thread;
      if ("mute" in does) {
        last = does.mute;
        call.holds = true;
        call.finish = () => refuse(does.mute);
        call.fail = call.finish;
        if (does.sent === true) {
          const turn: CloudThread["turns"][number] = {
            text,
            pictures: said.pictures.length,
            at: Date.now(),
          };
          mine.turns.push(turn);
          mine.active = true;
          const over = (): void => {
            mine.active = false;
            refuse(does.mute);
          };
          call.finish = () => {
            turn.ended = "well";
            over();
          };
          call.fail = over;
        }
        return;
      }
      child.says({ type: "thread.started", thread_id: mine.id });
      if ("lost" in does) {
        // The thread is open, and the call is gone before the product says a turn began.
        refuse(does.lost);
        return;
      }
      if ("opens" in does) {
        return;
      }
      const turn: CloudThread["turns"][number] = {
        text,
        pictures: said.pictures.length,
        at: Date.now(),
        ...(effort === undefined ? {} : { effort }),
      };
      mine.turns.push(turn);
      mine.active = true;
      child.says({ type: "turn.started" });
      const completes = (messages: readonly string[]): void => {
        messages.forEach((message, index) => {
          child.says({
            type: "item.completed",
            item: {
              id: `item_${index}`,
              type: "agent_message",
              text: message,
              phase: index === messages.length - 1 ? "final_answer" : "commentary",
            },
          });
        });
        mine.active = false;
        turn.ended = "well";
        child.says({ type: "turn.completed", usage: NO_USAGE });
        child.exits(0);
      };
      if (mine.model !== undefined && !MODELS.includes(mine.model)) {
        mine.active = false;
        child.says({
          type: "turn.failed",
          error: {
            message: `The '${mine.model}' model is not supported when using Codex with a ChatGPT account. (Original Codex error code: modelNotFound)`,
          },
        });
        child.exits(1);
      } else if ("fails" in does) {
        mine.active = false;
        child.says({ type: "turn.failed", error: { message: does.fails } });
        child.exits(1);
      } else if ("prints" in does) {
        child.says(...does.prints);
        mine.active = false;
        turn.ended = "well";
        child.says({ type: "turn.completed", usage: does.usage ?? NO_USAGE });
        child.exits(0);
      } else if ("stays" in does) {
        mine.active = false;
        turn.ended = "well";
        child.says({ type: "turn.completed", usage: NO_USAGE });
      } else if ("holds" in does) {
        // The turn runs on the provider's side until the test ends it, whoever still reads.
        call.holds = true;
        call.finish = (last = "done") => completes([last]);
        call.fail = (words) => {
          mine.active = false;
          child.says({ type: "turn.failed", error: { message: words } });
          child.exits(1);
        };
      } else {
        completes(does.says);
      }
    };
    return child.child;
  };

  return {
    spawn,
    calls,
    threads,
    state,
    scripted,
    /** What the next turns the provider takes do, in order; one that answers `ready` where none is said. */
    next: (...turns: CloudTurn[]): void => {
      scripted.push(...turns);
    },
    /** A thread there from before, with or without a turn under way. */
    thread(over: Partial<CloudThread> = {}): CloudThread {
      const made: CloudThread = {
        id: nextId(),
        model: undefined,
        environment: undefined,
        turns: [],
        active: false,
        ...over,
      };
      threads.set(made.id, made);
      return made;
    },
  };
}
