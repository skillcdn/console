import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { HostedDriver } from "@skillcdn/console/api";
import type { SignInFiles } from "../db/queries/product-sign-ins.js";

// The sign-in of a product as the file a machine keeps it in (ADR-0387): what a person pastes
// or chooses, and what a product wrote into the home of a call, read as data by the same rule
// and held to the shape the product writes. Of it only what is the sign-in is kept: such a file
// may hold keys and sign-ins to other services beside it.

/** The home each product reads, by the variable that names it, and the files its sign-in is. */
export const HOMES: Readonly<
  Record<
    HostedDriver,
    {
      readonly variable: string;
      readonly folder: string;
      /** The files of a sign-in: the first is the one without which there is none. */
      readonly files: readonly [string, ...string[]];
      /** What else the home begins with: the product's own settings, and never a secret. */
      readonly begins: Readonly<Record<string, string>>;
    }
  >
> = {
  "codex-cloud": {
    variable: "CODEX_HOME",
    folder: ".codex",
    files: ["auth.json"],
    // In a file of its home and in no keyring of the machine, whatever the product finds there.
    begins: { "config.toml": 'cli_auth_credentials_store = "file"\n' },
  },
  "claude-cloud": {
    variable: "CLAUDE_CONFIG_DIR",
    folder: ".claude",
    files: [".credentials.json", ".claude.json"],
    begins: {},
  },
};

/** The most a file of a sign-in holds. */
export const MAX_SIGN_IN_FILE_BYTES = 64 * 1024;

/** Why a text is not taken as a product's sign-in: no JSON object, another product's or none, or a key where a sign-in is needed. */
export type SignInFileProblem = "unread" | "not_it" | "key";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isWord = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isPlain = (value: unknown): boolean =>
  value === null || ["string", "number", "boolean"].includes(typeof value);

/** Of an object, the words of some names that it holds. */
const wordsNamed = (from: Record<string, unknown>, names: readonly string[]) =>
  Object.fromEntries(names.flatMap((name) => (isWord(from[name]) ? [[name, from[name]]] : [])));

interface Reader {
  /** Where in the file the tokens stand. */
  readonly under: string;
  /** Whether all is there without which the product takes the file for none, or for one it cannot read. */
  readonly whole: (tokens: Record<string, unknown>) => boolean;
  /** Every name a token has there: what a product may print and nobody is to read. */
  readonly tokens: readonly string[];
  /** The sign-in alone, of a file that holds what it needs. */
  readonly kept: (
    json: Record<string, unknown>,
    tokens: Record<string, unknown>,
  ) => Record<string, unknown>;
  /** Whether a file without one holds a key in its place. */
  readonly key: (json: Record<string, unknown>) => boolean;
}

const readers: Readonly<Record<HostedDriver, Reader>> = {
  // `auth.json`: the tokens of a sign-in through the product's page. One that holds a key alone
  // is signed in for the product's API, which has no cloud of the product's behind it; and a key
  // that a machine keeps beside the sign-in is none of it.
  "codex-cloud": {
    under: "tokens",
    whole: (tokens) =>
      ["id_token", "access_token", "refresh_token"].every((name) => isWord(tokens[name])),
    tokens: ["id_token", "access_token", "refresh_token"],
    kept: (json, tokens) => ({
      ...wordsNamed(json, ["auth_mode"]),
      OPENAI_API_KEY: null,
      tokens: wordsNamed(tokens, ["id_token", "access_token", "refresh_token", "account_id"]),
      ...wordsNamed(json, ["last_refresh"]),
    }),
    key: (json) => isWord(json.OPENAI_API_KEY),
  },
  // `.credentials.json`: the product's own part of it, whose names are the product's. What it
  // keeps there for other services' servers is left out.
  "claude-cloud": {
    under: "claudeAiOauth",
    whole: ({ accessToken, refreshToken, scopes }) =>
      isWord(accessToken) && isWord(refreshToken) && Array.isArray(scopes) && scopes.some(isWord),
    tokens: ["accessToken", "refreshToken"],
    kept: (_json, tokens) => ({
      claudeAiOauth: Object.fromEntries(
        Object.entries(tokens).filter(
          ([, value]) => isPlain(value) || (Array.isArray(value) && value.every(isPlain)),
        ),
      ),
    }),
    key: () => false,
  },
};

const objectOf = (text: string): Record<string, unknown> | undefined => {
  try {
    const json: unknown = JSON.parse(text);
    return isObject(json) ? json : undefined;
  } catch {
    return undefined;
  }
};

/** The files of the product's home that a text comes to, a person's or the product's own, or why it is none. */
export function signInOfText(
  driver: HostedDriver,
  text: string,
): { readonly files: SignInFiles } | { readonly problem: SignInFileProblem } {
  const json = objectOf(text);
  if (json === undefined) {
    return { problem: "unread" };
  }
  const { under, whole, kept, key } = readers[driver];
  const tokens = json[under];
  if (!isObject(tokens) || !whole(tokens)) {
    return { problem: key(json) ? "key" : "not_it" };
  }
  return { files: { [HOMES[driver].files[0]]: JSON.stringify(kept(json, tokens)) } };
}

/** The words of a sign-in that nobody is to read, for whoever takes them out of what a product prints. */
export function tokensOf(driver: HostedDriver, files: SignInFiles): readonly string[] {
  const { under, tokens } = readers[driver];
  const held = objectOf(files[HOMES[driver].files[0]] ?? "")?.[under];
  return isObject(held) ? Object.values(wordsNamed(held, tokens)) : [];
}

/** A file a product wrote, within the bound: no link is followed, and nothing larger is read. */
async function textAt(path: string): Promise<string | undefined> {
  try {
    const found = await lstat(path);
    return found.isFile() && found.size <= MAX_SIGN_IN_FILE_BYTES
      ? await readFile(path, "utf8")
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The sign-in as it stands in a home a product wrote to; nothing where the file that is it is
 * not there, is no sign-in of the product, or is not whole yet. A file beside it that cannot be
 * read is left out.
 */
export async function signInAt(
  home: string,
  driver: HostedDriver,
): Promise<SignInFiles | undefined> {
  const [first, ...others] = HOMES[driver].files;
  const text = await textAt(join(home, first));
  const read = text === undefined ? undefined : signInOfText(driver, text);
  if (read === undefined || "problem" in read) {
    return undefined;
  }
  const files: Record<string, string> = { ...read.files };
  for (const name of others) {
    const beside = await textAt(join(home, name));
    if (beside !== undefined && objectOf(beside) !== undefined) {
      files[name] = beside;
    }
  }
  return files;
}
