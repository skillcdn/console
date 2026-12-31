import { AsyncLocalStorage } from "node:async_hooks";
import { type Credentials, resolveLogin } from "./credentials.js";
import type { DirectorySettings } from "./directory.js";
import { commandLine } from "./line.js";

// A line the command prints for someone to run is made here and nowhere else. Whoever runs it
// runs it as it is printed, so it reaches the console, the account and the project the command
// at hand was about, whatever is the default on this machine: written by hand, one line after
// another went to the default console, where it signed in, bound a folder or made an account at
// the wrong one. `to-run.test.ts` reads the sources and refuses a command printed without it.
//
// It says no more than it must: a flag is said only where a command typed here without it would
// go elsewhere, since most of these lines are read by agents, which pay for every word.

/** What the command at hand knows of where it goes, and what a command typed here goes by. */
export interface AtHand {
  /** What its flags say: the console's address as an origin, where what was typed reads as one. */
  readonly typed: {
    readonly url?: string | undefined;
    readonly account?: string | undefined;
    readonly project?: string | undefined;
  };
  /** What the environment names: the console's address, a token for it, and a project. */
  readonly env: {
    readonly url?: string | undefined;
    readonly token?: string | undefined;
    readonly project?: string | undefined;
    /** What a runner hands its sessions in the default login's place: a console, and the account there. */
    readonly defaultUrl?: string | undefined;
    readonly defaultAccount?: string | undefined;
  };
  /** What the working directory is bound to, its console as an origin. */
  directory?: DirectorySettings | undefined;
  /** The only project the member may work in, where nothing named one and the command took it. */
  only?: string | undefined;
  /** The logins kept on this machine. */
  credentials?: Credentials | undefined;
  /** The console the command turned out to go to, and the account there, once it knows. */
  going?:
    | {
        readonly url: string;
        readonly account: string | undefined;
        /** Where its token is from, where it is signed in. */
        readonly via?: "environment" | "login" | undefined;
      }
    | undefined;
}

const hand = new AsyncLocalStorage<AtHand | undefined>();

/**
 * Runs a command with what its lines are made from, which it adds to as it learns it; with
 * nothing, for what must read the same wherever it is made.
 */
export function withAtHand<T>(at: AtHand | undefined, work: () => T): T {
  return hand.run(at, work);
}

/** What the command at hand knows of where it goes; nothing outside one. */
export const atHand = (): AtHand | undefined => hand.getStore();

/** Says where the command goes, as soon as it is known: the lines printed after go there too. */
export function goingTo(
  url: string,
  account?: string | undefined,
  via?: "environment" | "login" | undefined,
): void {
  const at = hand.getStore();
  if (at !== undefined) {
    at.going = { url, account, via };
  }
}

/** Says that the command works in the only project there is, which nothing had named (ADR-0112). */
export function workingInOnly(key: string): void {
  const at = hand.getStore();
  if (at !== undefined) {
    at.only = key;
  }
}

/**
 * The commands that do not take the only project there is: without its name they read the
 * organization's, are on no project, or refuse. A line about that project names it for them.
 */
const OF_A_NAMED_PROJECT: ReadonlySet<string> = new Set([
  "skills",
  "skill",
  "rules",
  "plugin",
  "goal new",
  "goal edit",
  "member add",
  "member role",
  "member remove",
]);

/** The commands that ask nothing of a console: what they print holds wherever they are run. */
export const OF_NO_CONSOLE: ReadonlySet<string> = new Set(["help", "version", "logins"]);

/**
 * The commands that work in no project, or name the one they are about as their word: every
 * other takes the project from `--project`, the environment or the directory.
 */
const OF_NO_PROJECT: ReadonlySet<string> = new Set([
  "login",
  "logout",
  "whoami",
  "serve",
  "runner",
  "desk",
  "projects",
  "project",
  "use",
  "work",
  "notifications",
  "notify",
  "categories",
  "category",
  "plugins",
  "people",
  "person",
  "manager",
  "agents",
  "agent",
  "secrets",
  "secret",
  "teams",
  "team",
  "workspace",
]);

/** Where a command typed here with these flags and no others goes, as the command itself resolves it. */
function reached(
  at: AtHand,
  name: string,
  flags: { readonly url?: string | undefined; readonly account?: string | undefined },
): { readonly url: string | undefined; readonly account: string | undefined } {
  if (name === "login") {
    // A sign-in is asked for where the flag, the environment or the default says.
    return {
      url: flags.url ?? at.env.url ?? at.env.defaultUrl ?? at.credentials?.default,
      account: undefined,
    };
  }
  const found = resolveLogin({
    flagUrl: flags.url,
    flagAccount: flags.account,
    // Signing out is of a login kept here, never of what the environment holds.
    ...(name === "logout" ? {} : { envUrl: at.env.url, envToken: at.env.token }),
    directoryUrl: at.directory?.url,
    directoryAccount: at.directory?.account,
    defaultUrl: at.env.defaultUrl,
    defaultAccount: at.env.defaultAccount,
    credentials: at.credentials,
  });
  return {
    url: "url" in found ? found.url : undefined,
    // The environment's token is its account's, whoever is named beside it.
    account: found.ok ? (found.via === "environment" ? at.going?.account : found.account) : "",
  };
}

/** Whether a line says a flag itself: `--account` with a service and a name is another word (`agent <handle>`). */
const says = (command: string, flag: string): boolean =>
  new RegExp(`(?:^|\\s)--${flag}(?=[\\s=]|$)(?! \\S+=)`).test(command);

/**
 * The flags a command needs to reach what the command at hand is about, as words: those a
 * command typed here without them would go elsewhere for, and nothing where it goes there by
 * itself. None that the line says itself.
 */
export function flagsToRun(command: string): readonly string[] {
  const at = hand.getStore();
  const [, name = "", form = ""] = command.split(" ");
  if (at === undefined || OF_NO_CONSOLE.has(name)) {
    return [];
  }
  const wantsItsName = OF_A_NAMED_PROJECT.has(name) || OF_A_NAMED_PROJECT.has(`${name} ${form}`);
  const project = at.typed.project ?? (wantsItsName ? at.only : undefined);
  const flags =
    project === undefined ||
    OF_NO_PROJECT.has(name) ||
    says(command, "project") ||
    project === (at.env.project ?? at.directory?.project)
      ? []
      : ["--project", project];
  const url = at.going?.url ?? at.typed.url;
  const account = at.going === undefined ? at.typed.account : at.going.account;
  // A line that names its console, by its flag or a setup's, names the account too where it has to.
  if (says(command, "url") || says(command, "console")) {
    return flags;
  }
  const named = url !== undefined && reached(at, name, {}).url !== url ? url : undefined;
  if (named !== undefined) {
    flags.push("--url", named);
  }
  return name === "login" ||
    account === undefined ||
    says(command, "account") ||
    reached(at, name, { url: named }).account === account
    ? flags
    : [...flags, "--account", account];
}

/**
 * What a command needs beside it in a folder that is bound to nothing to go where the command at
 * hand does, as it is typed after one: for a sentence about such a folder, whatever this one is
 * bound to. Empty where it needs nothing.
 */
export function flagsWhereUnbound(): string {
  const at = hand.getStore();
  const flags =
    at === undefined
      ? []
      : hand.run({ ...at, directory: undefined }, () => flagsToRun("console tasks"));
  return commandLine("", flags) ?? ` ${flagNamesOf(flags)}`;
}

/** The flags among those words, said in a sentence: `--project and --url`. */
export const flagNamesOf = (flags: readonly string[]): string =>
  flags.filter((word) => word.startsWith("--")).join(" and ");

/**
 * A command to run next, whole: with the flags it needs to reach the console, the account and
 * the project the command at hand is about. Where a word of them has no spelling every shell
 * takes, the command without them, and the flags it wants named.
 */
export function lineToRun(command: string): string {
  const flags = flagsToRun(command);
  return (
    commandLine(command, flags) ??
    `${command} (with ${flagNamesOf(flags)} as this command was given, quoted for your shell)`
  );
}

/**
 * What signs the command in again where the console no longer knows its sign-in. One that was
 * the account itself says both ways: who the member is cannot be asked any more, and
 * `--self` is an agent account's alone (ADR-0084), where a person may have used it before.
 */
export function signInAgain(): string {
  const at = hand.getStore();
  const url = at?.going?.url ?? at?.typed.url;
  const account = at?.going === undefined ? at?.typed.account : at.going.account;
  const self = at?.credentials?.logins.some(
    (login) => login.url === url && login.account === account && login.self === true,
  );
  const line = lineToRun("console login");
  return self === true
    ? `${line}, or for an agent account itself ${lineToRun("console login --self")}`
    : line;
}

/**
 * A command for somebody else to run, on a machine of their own, whose default console is not
 * known here: it names the console, and no account, which is theirs.
 */
export function lineForAnother(command: string): string {
  const at = hand.getStore();
  const url = at?.going?.url ?? at?.typed.url;
  return url === undefined || says(command, "url")
    ? command
    : (commandLine(command, ["--url", url]) ?? command);
}

/**
 * The forms a command has, one after another, for whoever typed none of them: each whole where
 * it needs a flag, and else the first with its first word and the rest without it.
 */
export function formsToRun(...forms: readonly string[]): string {
  return forms
    .map((form, index) =>
      index === 0 || flagsToRun(form).length > 0 ? lineToRun(form) : form.replace(/^console /, ""),
    )
    .join("  |  ");
}

/** How long a word that was typed is said again, and a line of them; whoever typed more has it. */
const WORD_AGAIN_AT_MOST = 200;
const LINE_AGAIN_AT_MOST = 1_000;

/**
 * A command as it was typed, with other words before or beside it: what was typed says its
 * flags itself. For a long word, the text of a comment say, a placeholder stands, as the help
 * writes one. Nothing where a word has no spelling every shell takes, or where the line would be
 * long all the same.
 */
export const typedAgain = (command: string, words: readonly string[]): string | undefined => {
  const line = commandLine(
    command,
    words.map((word) => (word.length > WORD_AGAIN_AT_MOST ? "<as typed>" : word)),
  );
  return line === undefined || line.length > LINE_AGAIN_AT_MOST ? undefined : line;
};
