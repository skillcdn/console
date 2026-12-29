import type { Spawn } from "../types.js";
import { type FakeChild, fakeChild } from "./child.js";

// A stand-in for `claude -p --cloud <session>` (docs/specs/runner/the-claude-cloud-driver.md):
// it takes the words the real command takes and refuses what the real command refused when it
// was run (2.1.358, 2026-12-28), in its words, on the stream it used and with its exit code.
// The provider's side is a few sessions the test can look at, each with what it was sent.
// Nothing here speaks to a network.
//
// One answer is INVENTED: that of a message a session took. No session of the product's could
// be made from a script, so the real command was never seen to send one; the shape here is the
// refusals' own with `ok` true.

/** What the real command wrote on its standard error before each refusal it also answered as JSON. */
const FAILED = (session: string, error: string): string =>
  `Error: failed to send message to cloud session ${session}: ${error}`;

/** The refusals, in the product's own words, each as it stood on the stream the real command used. */
export const CLAUDE_CLOUD_REFUSALS = {
  /** Answered as JSON, with the same words on the standard error. */
  invalid: "invalid session ID: must be a cse_… or session_… tagged ID",
  notFound: (session: string): string => `Session not found: ${session}`,
  signedOut:
    "Cloud sessions need a claude.ai sign-in. Run `claude auth login` (or /login in a local session), then try again.",
  /** On the standard error alone, with nothing answered. */
  notTagged: (word: string): string =>
    `Error: --cloud "${word}" is not a cloud session ID or URL.\nWith --print, --cloud sends the prompt to an existing cloud session: pass its ID (session_... or cse_...) or its claude.ai/code URL. To start a new cloud session from a description instead, drop --print.`,
  token:
    "Error: Cloud sessions aren't available: api.anthropic.com didn't accept this session's credentials when Claude Code asked for your organization's policy.",
  noPrompt: "Error: non-interactive --cloud <session_id> requires a prompt (positional or stdin).",
  stream: "Error: --cloud <session_id> does not support --output-format stream-json",
} as const;

/** A session on the provider's side: what it was sent, a message each. */
export interface CloudSession {
  readonly id: string;
  readonly messages: string[];
  /** When it took each. */
  readonly at: number[];
}

/** What the next call the provider is asked by does, in place of taking the message. */
export type CloudAnswer =
  /** Refuses, as JSON with these words and on the standard error, and takes nothing. */
  | { readonly refuses: string }
  /** Ends with these words on its standard error and no answer; `sent` where the session has the message all the same. */
  | { readonly lost: string; readonly sent?: boolean }
  /** Says nothing until the test ends it: by `finish`, or never; `sent` where the session has the message from the start. */
  | { readonly holds: true; readonly sent?: boolean }
  /** Prints these lines as they stand before its answer. */
  | { readonly prints: readonly unknown[] };

/** One call the stand-in was started for. */
export interface CloudCall {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly child: FakeChild;
  /** What it was written on its standard input before that closed. */
  input: string;
  /** Answers the call it holds, as the provider does once it took the message. */
  finish(): void;
  /** Ends the call it holds as any other may end. */
  answer(answer: CloudAnswer): void;
}

export function claudeCloud(
  over: {
    /** `false` for no sign-in at all; `token` for a token of a variable, which the provider's machines take none of. */
    signedIn?: boolean | "token";
    /** When the sign-in ends, as the command says it. */
    loginExpiresAt?: string;
  } = {},
) {
  const sessions = new Map<string, CloudSession>();
  const calls: CloudCall[] = [];
  const scripted: CloudAnswer[] = [];
  const state = { signedIn: over.signedIn ?? true };
  let made = 0;

  const spawn: Spawn = (_command, args, options) => {
    const child = fakeChild({
      written: (line) => {
        call.input = call.input.length === 0 ? line : `${call.input}\n${line}`;
      },
      closed: () => queueMicrotask(run),
      signalled: (signal) => {
        // Ended by whoever started it: what the provider took, it keeps.
        child.exits(null, signal);
      },
    });
    const call: CloudCall = {
      args,
      cwd: options.cwd,
      env: options.env,
      child,
      input: "",
      finish: () => undefined,
      answer: () => undefined,
    };
    calls.push(call);
    /** On the standard error alone: the call was refused before anything was asked of the provider. */
    const refuse = (words: string): void => {
      child.writes(words);
      child.exits(1);
    };
    /** As JSON on the standard output, with the same words on the standard error. */
    const fail = (session: string, error: string): void => {
      child.says({ ok: false, session_id: session, error });
      child.writes(FAILED(session, error));
      child.exits(1);
    };
    const run = (): void => {
      if (args[0] === "--version") {
        child.says("2.1.358 (Claude Code)");
        child.exits(0);
        return;
      }
      if (args[0] === "auth" && args[1] === "status") {
        const signed = state.signedIn === true;
        // Over several lines, a key each: as the real command printed it.
        child.says(
          ...JSON.stringify(
            signed
              ? {
                  loggedIn: true,
                  authMethod: "claude.ai",
                  apiProvider: "firstParty",
                  loginExpiresAt: over.loginExpiresAt ?? "2027-01-26T13:57:21.182Z",
                }
              : {
                  loggedIn: false,
                  authMethod: "none",
                  apiProvider: "firstParty",
                  loginExpiresAt: null,
                },
            null,
            2,
          ).split("\n"),
        );
        child.exits(signed ? 0 : 1);
        return;
      }
      const words = [...args];
      const flag = (name: string): string | undefined => {
        const at = words.indexOf(name);
        if (at === -1) {
          return undefined;
        }
        const [, value] = words.splice(at, 2);
        return value ?? "";
      };
      const print = words.indexOf("-p");
      if (print !== -1) {
        words.splice(print, 1);
      }
      const format = flag("--output-format");
      const named = flag("--cloud");
      const prompt = words.find((word) => !word.startsWith("-")) ?? call.input;
      if (named === undefined || print === -1) {
        child.writes(
          "error: the stand-in sends a message to a cloud session, and does nothing else",
        );
        child.exits(2);
        return;
      }
      // An address is read to the name it ends with, whatever its host: as the real command did.
      const session = /^https?:\/\/[^/]+\/code\/([^/?#]+)/.exec(named)?.[1] ?? named;
      if (!/^(?:cse|session)_/.test(session)) {
        refuse(CLAUDE_CLOUD_REFUSALS.notTagged(named));
        return;
      }
      if (format === "stream-json") {
        refuse(CLAUDE_CLOUD_REFUSALS.stream);
        return;
      }
      if (prompt.trim().length === 0) {
        refuse(CLAUDE_CLOUD_REFUSALS.noPrompt);
        return;
      }
      if (state.signedIn === "token") {
        refuse(CLAUDE_CLOUD_REFUSALS.token);
        return;
      }
      // Asked of the sign-in before the session's name is read: as the real command did.
      if (state.signedIn === false) {
        fail(session, CLAUDE_CLOUD_REFUSALS.signedOut);
        return;
      }
      if (!/^(?:cse|session)_01[A-HJ-NP-Za-km-z1-9]{22}$/.test(session)) {
        fail(session, CLAUDE_CLOUD_REFUSALS.invalid);
        return;
      }
      const there = sessions.get(session);
      if (there === undefined) {
        fail(session, CLAUDE_CLOUD_REFUSALS.notFound(session));
        return;
      }
      let sent = false;
      const reads = (): void => {
        if (!sent) {
          sent = true;
          there.messages.push(prompt);
          there.at.push(Date.now());
        }
      };
      const takes = (): void => {
        reads();
        // INVENTED: never seen, since no session could be made from a script.
        child.says({ ok: true, session_id: session });
        child.exits(0);
      };
      const answers = (does: CloudAnswer | undefined): void => {
        if (does !== undefined && "refuses" in does) {
          fail(session, does.refuses);
          return;
        }
        if (does !== undefined && "lost" in does) {
          if (does.sent === true) {
            reads();
          }
          refuse(does.lost);
          return;
        }
        if (does !== undefined && "holds" in does) {
          if (does.sent === true) {
            reads();
          }
          call.finish = takes;
          call.answer = answers;
          return;
        }
        if (does !== undefined && "prints" in does) {
          child.says(...does.prints);
        }
        takes();
      };
      answers(scripted.shift());
    };
    return child.child;
  };

  return {
    spawn,
    calls,
    sessions,
    state,
    /** What the next calls the provider is asked by do, in order; a call takes its message where none is said. */
    next: (...answers: CloudAnswer[]): void => {
      scripted.push(...answers);
    },
    /** A session there, made by a person at the product's page: the stand-in makes none by a call. */
    session(): CloudSession {
      made += 1;
      const session: CloudSession = {
        id: `cse_01${"ABCDEFGHJKLMNPQRSTUVWX".slice(0, 21)}${"123456789"[made % 9]}`,
        messages: [],
        at: [],
      };
      sessions.set(session.id, session);
      return session;
    },
  };
}
