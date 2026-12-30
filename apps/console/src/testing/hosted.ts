import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { HostedDriver } from "@skillcdn/console/api";
import type { Child, Spawn } from "@skillcdn/console/runner";
import {
  type CloudCall as ClaudeCall,
  claudeCloud,
} from "../../../../packages/console/src/runner/testing/claude-cloud.js";
import {
  type CloudCall as CodexCall,
  codexCloud,
} from "../../../../packages/console/src/runner/testing/codex-cloud.js";
import type { OpenedSignIn, SendAccount, SignInKeeper } from "../hosting/sends.js";
import { HOMES } from "../hosting/sign-in-files.js";

// Test support: what an account at the console runs with (ADR-0380, ADR-0386), in place of the
// products and of the table of sign-ins. The products are the package's own stand-ins, which
// refuse what the real commands refuse; in front of them stands one who reads what a call was
// handed, its environment and every file of its home, as a product would. Every sign-in is
// invented. Not compiled.

export { createClaudeCloudDriver } from "../../../../packages/console/src/runner/claude-cloud.js";
export { createCodexCloudDriver } from "../../../../packages/console/src/runner/codex-cloud.js";
export { fakeChild } from "../../../../packages/console/src/runner/testing/child.js";
export { claudeCloud, codexCloud };

/** An invented sign-in of an account: the first file of its product's home, and what tells it from every other. */
export const inventedSignIn = (
  of: Pick<SendAccount, "personId" | "driver">,
  writing = 1,
): Readonly<Record<string, string>> => {
  const word = `invented-${of.personId}-${writing}`;
  return of.driver === "codex-cloud"
    ? {
        "auth.json": JSON.stringify({
          auth_mode: "chatgpt",
          OPENAI_API_KEY: null,
          tokens: { id_token: word, access_token: word, refresh_token: word },
        }),
      }
    : {
        ".credentials.json": JSON.stringify({
          claudeAiOauth: { accessToken: word, refreshToken: word, scopes: ["user:inference"] },
        }),
      };
};

const keyOf = (account: SendAccount): string =>
  `${account.workspace}/${account.personId}/${account.driver}`;

/** The sign-ins of several accounts in memory, each writing over the one it was opened as, as the table keeps them. */
export function signInsInMemory() {
  const rows = new Map<string, OpenedSignIn>();
  const opened: SendAccount[] = [];
  const kept: { readonly account: SendAccount; readonly version: number }[] = [];
  const keeper: SignInKeeper = {
    async open(account) {
      opened.push(account);
      return rows.get(keyOf(account));
    },
    async renewed(account, from) {
      const row = rows.get(keyOf(account));
      if (row === undefined || row.version !== from.version) {
        return undefined;
      }
      const version = row.version + 1;
      rows.set(keyOf(account), { version, files: from.files });
      kept.push({ account, version });
      return version;
    },
  };
  return {
    keeper,
    opened,
    kept,
    link: (account: SendAccount, writing = 1): void => {
      const before = rows.get(keyOf(account))?.version ?? 0;
      rows.set(keyOf(account), { version: before + 1, files: inventedSignIn(account, writing) });
    },
    unlink: (account: SendAccount): void => {
      rows.delete(keyOf(account));
    },
    of: (account: SendAccount): OpenedSignIn | undefined => rows.get(keyOf(account)),
  };
}

/** What one call was handed, read as it was started. */
export interface Handed {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  /** The folder of the call. */
  readonly folder: string;
  /** Its home, as the variable of its product names it. */
  readonly home: string;
  /** Every file under the call's folder, by its path in it. */
  readonly files: Readonly<Record<string, string>>;
}

const filesUnder = (folder: string, under = ""): Record<string, string> =>
  Object.assign(
    {},
    ...readdirSync(join(folder, under), { withFileTypes: true }).map((entry) => {
      const path = under === "" ? entry.name : `${under}/${entry.name}`;
      return entry.isDirectory()
        ? filesUnder(folder, path)
        : { [path]: readFileSync(join(folder, path), "utf8") };
    }),
  );

/** One who starts the products' stand-ins and first reads all that the call was handed. */
export function readingWhatIsHanded(start: (handed: Handed, ...as: Parameters<Spawn>) => Child) {
  const calls: Handed[] = [];
  const spawn: Spawn = (command, args, options) => {
    const home = options.env.CODEX_HOME ?? options.env.CLAUDE_CONFIG_DIR ?? "";
    const folder = join(options.cwd, "..");
    const handed = {
      args,
      cwd: options.cwd,
      env: options.env,
      folder,
      home,
      files: filesUnder(folder),
    };
    calls.push(handed);
    return start(handed, command, args, options);
  };
  return { spawn, calls };
}

/** Whose sign-in a call was handed, by the invented word in it; nothing where it holds none. */
export function whoseSignIn(handed: Handed, driver: HostedDriver): string | undefined {
  const { folder, files } = HOMES[driver];
  const text = handed.files[`home/${folder}/${files[0]}`];
  return text === undefined ? undefined : /invented-([^"]+)-\d+"/.exec(text)?.[1];
}

export type { ClaudeCall, CodexCall };
