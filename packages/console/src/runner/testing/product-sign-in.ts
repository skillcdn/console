import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Spawn } from "../types.js";
import { type FakeChild, fakeChild } from "./child.js";

// Stand-ins for the products' own commands of signing in (docs/specs/runner/at-the-console.md):
// `codex login --device-auth` and `claude auth login --claudeai`, each started in an empty home.
// What they print until a person is to sign in, and what the second answers to a code cut short,
// and to one that is whole and nobody's, was read from the real commands (0.180.0-alpha.5.1 and
// 2.1.358, 2026-12-28, and on Linux 2026-12-30), which nobody signed in with then: colours,
// spaces and streams are theirs. INVENTED is what follows once a person signed in: the last
// line, the files, whose shape is what the products' own word on how one is signed in takes and
// whose words are nobody's. Nothing here speaks to a network.

const BLUE = "\u001b[94m";
const GREY = "\u001b[90m";
const PLAIN = "\u001b[0m";

/** One run of a command of signing in, for the test to end as the product would. */
export interface SigningIn {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly child: FakeChild;
  /** The person signed in: the command writes the sign-in into its home and ends. */
  signs(word: string): void;
}

const homeOf = (env: Readonly<Record<string, string>>, variable: string): string => {
  const home = env[variable];
  if (home === undefined || home === "") {
    throw new Error(`the command was handed no home of its own: ${variable}`);
  }
  return home;
};

/** `codex login --device-auth`: a link and a code to type there; the command waits by itself. */
export function codexSignIn(over: { readonly link?: string; readonly code?: string } = {}) {
  const runs: SigningIn[] = [];
  const spawn: Spawn = (_command, args, options) => {
    const child = fakeChild({ signalled: (signal) => child.exits(null, signal) });
    const home = homeOf(options.env, "CODEX_HOME");
    runs.push({
      args,
      env: options.env,
      cwd: options.cwd,
      child,
      signs: (word) => {
        mkdirSync(home, { recursive: true });
        writeFileSync(
          join(home, "auth.json"),
          JSON.stringify({
            auth_mode: "chatgpt",
            OPENAI_API_KEY: null,
            tokens: {
              id_token: `invented-id-${word}`,
              access_token: `invented-access-${word}`,
              refresh_token: `invented-refresh-${word}`,
              account_id: "00000000-0000-4000-8000-000000000000",
            },
            last_refresh: "2026-12-28T10:00:00.000Z",
          }),
        );
        child.says("Successfully logged in");
        child.exits(0);
      },
    });
    if (args.join(" ") !== "login --device-auth") {
      child.writes(`error: unexpected argument '${args.at(-1) ?? ""}' found`);
      child.exits(2);
      return child.child;
    }
    child.says(
      "",
      `Welcome to Codex [v${GREY}0.180.0-alpha.5.1${PLAIN}]`,
      `${GREY}OpenAI's command-line coding agent${PLAIN}`,
      "",
      "Follow these steps to sign in with ChatGPT using device code authorization:",
      "",
      "1. Open this link in your browser and sign in to your account",
      `   ${BLUE}${over.link ?? "https://auth.openai.com/codex/device"}${PLAIN}`,
      "",
      `2. Enter this one-time code ${GREY}(expires in 15 minutes)${PLAIN}`,
      `   ${BLUE}${over.code ?? "QK7M-2XW9P"}${PLAIN}`,
      "",
      `${GREY}Continue only if you started this login in Codex. If a website or another person gave you this code, cancel.${PLAIN}`,
      "",
    );
    return child.child;
  };
  return { spawn, runs };
}

/** What the real command answers a code cut short with, on its standard error, and goes on waiting. */
export const CLAUDE_HALF_CODE =
  "That doesn't look like the full code. Copy all of it, including the # in the middle.";

/** What it answers one that is whole and that its product does not take, as it ends. */
export const CLAUDE_NO_CODE =
  "Couldn't log in: That code wasn't accepted. It may be incomplete, expired, already used, or from an earlier sign-in attempt. Sign in again to get a new code.";

/** `claude auth login --claudeai`: a link whose page gives a code, which the command is handed on its input. */
export function claudeSignIn(over: { readonly link?: string; readonly takes?: boolean } = {}) {
  const runs: SigningIn[] = [];
  const spawn: Spawn = (_command, args, options) => {
    const home = homeOf(options.env, "CLAUDE_CONFIG_DIR");
    const child = fakeChild({
      signalled: (signal) => child.exits(null, signal),
      written: (line) => {
        // The page gives two words with a `#` between them; what is no such thing it waits past.
        if (/^\S+#\S+$/.test(line) && over.takes === false) {
          child.writes(`${CLAUDE_NO_CODE}\n`);
          child.exits(1);
        } else if (/^\S+#\S+$/.test(line)) {
          run.signs(line);
        } else {
          child.writes(`${CLAUDE_HALF_CODE}\n`);
        }
      },
    });
    const run: SigningIn = {
      args,
      env: options.env,
      cwd: options.cwd,
      child,
      signs: (word) => {
        mkdirSync(home, { recursive: true });
        writeFileSync(
          join(home, ".credentials.json"),
          JSON.stringify({
            claudeAiOauth: {
              accessToken: `invented-access-${word}`,
              refreshToken: `invented-refresh-${word}`,
              expiresAt: 1_798_500_000_000,
              scopes: ["user:inference"],
            },
          }),
        );
        writeFileSync(join(home, ".claude.json"), JSON.stringify({ numStartups: 1 }));
        child.says("Login successful.");
        child.exits(0);
      },
    };
    runs.push(run);
    if (args.join(" ") !== "auth login --claudeai") {
      child.writes(`error: unknown option '${args.at(-1) ?? ""}'`);
      child.exits(1);
      return child.child;
    }
    child.says(
      "Opening browser to sign in…",
      "If the browser didn't open, visit:",
      over.link ?? "https://claude.ai/oauth/authorize?words-that-stand-for-nobody",
      "Paste code here if prompted > ",
    );
    return child.child;
  };
  return { spawn, runs };
}
