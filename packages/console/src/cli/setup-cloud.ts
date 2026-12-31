import { posix, win32 } from "node:path";
import type { HostedDriver } from "../agent-hosting.js";
import { cloudDriverOf } from "../agent-move.js";
import {
  cloudSessionAddress,
  cloudSessionOf,
  type RestAgentSettings,
  settingsSaid,
} from "../agent-settings.js";
import { ApiError, type ConsoleClient } from "../client.js";
import { ENVIRONMENT_PAGES, repositoryPasted } from "../cloud-place.js";
import { claudeConversationOf } from "../runner/claude-report.js";
import {
  AWAY_HOOKS_FILE,
  AWAY_PLACES,
  awayDeskFiles,
  awayHookMissing,
  awayWordMissing,
  deskServicesOf,
  withAwayHook,
} from "../runner/desk.js";
import { hasLogin } from "../schemas.js";
import type { Ran, SetupMachine } from "./setup-machine.js";
import { lineToRun } from "./to-run.js";

// `console agent setup --cloud` (ADR-0393): an agent account's desk where its product works on
// its provider's machines, made by the agent there and by nobody else. One line runs it, twice
// as a rule: the script of the place, before the agent is there and with no sign-in, which puts
// the hook that reports a turn into the product's settings on the machine; and the agent's first
// word, signed in by the place's variables, which does that too, writes what the desk lacks,
// commits and pushes it, and says at the console which repository and which session it is. A
// conversation that begins on a machine as old as its environment runs it first of all, to have
// the desk brought up to what was pushed since. Run again it finds nothing to do. It writes over
// nothing of the agent's, and what it could not do it says with the one thing that is a person's.

/** Where a person says which repositories a product's app reaches, at the git host. */
const APPS_AT_THE_HOST = "https://github.com/settings/installations";

/** What a checkout may hold and be no desk yet: what the git host's form puts into a new repository, and what the script of the place did. */
const BARE = new Set([".git", ".gitattributes", ".gitignore", ".claude", "LICENSE", "README.md"]);

/** Where a provider puts the checkout, beside the folder the command is run in and the home directory. */
const CHECKOUTS = ["/home/user", "/workspace"];

export interface CloudSetupInput {
  readonly machine: SetupMachine;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The checkout, where it is named: taken for the desk whatever it holds. */
  readonly named: string | undefined;
}

export interface SignedIn {
  readonly client: Pick<ConsoleClient, "me" | "agentSettings" | "setAgentSettings">;
  readonly url: string;
}

/**
 * Whose desk a checkout is, by its `AGENTS.md`: the template begins it with who the account is.
 * The handle of an account never changes. Nothing where the file is not there, or says it in
 * words of the agent's own.
 */
const whoseDesk = (instructions: string | undefined): string | undefined =>
  /^I am [^\n]*?\(@([a-z0-9-]+)\)/im.exec((instructions ?? "").slice(0, 4000))?.[1]?.toLowerCase();

type Git = (...args: readonly string[]) => Promise<Ran>;

/** How often, and how long apart, git is asked again while another run of it holds the checkout. */
const LOOKS = 10;
const LOOK_MS = 300;
/** What git says where another run of it is at the same thing at that moment, or left its lock there. */
const HELD = /cannot lock ref|could not lock|\.lock['"]?: File exists/i;

/**
 * git in a checkout, in the one language its answers are read in here, and asked again a few times
 * where another run of it holds it: the script of the place and the agent may be at it at once.
 */
const gitIn =
  (machine: SetupMachine, checkout: string): Git =>
  async (...args) => {
    for (let looks = 0; ; looks += 1) {
      const ran = await machine.run("git", ["-C", checkout, ...args], {
        env: { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      });
      if (ran.code === 0 || looks === LOOKS || !HELD.test(ran.err)) {
        return ran;
      }
      await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
    }
  };

/**
 * The address a checkout has for its repository, as it was said and not as the machine's git is
 * told to reach it; nothing where it has none. Throws where git reads nothing of the checkout,
 * with what is to be done: before anything is written into it.
 */
async function originOf(git: Git, checkout: string): Promise<string | undefined> {
  const asked = await git("config", "--get", "remote.origin.url");
  if (asked.code === null) {
    throw new CouldNot(
      `git does not run on this machine (${saidBy(asked)}), and nothing was written: your desk is a repository. Install git and run this again.`,
    );
  }
  const address = asked.out.trim();
  if (address.length > 0) {
    return address;
  }
  // git reads its own settings where it reads none of the checkout's, and says nothing of it.
  const reads = await git("rev-parse", "--git-dir");
  if (reads.code !== 0) {
    throw new CouldNot(
      /dubious ownership/i.test(reads.err)
        ? `git does not read this checkout, since another user of this machine owns it, and nothing was written. Have git read it (git config --global --add safe.directory '${checkout}') and run this again.`
        : `git does not read this checkout, and nothing was written: ${saidBy(reads)}`,
    );
  }
  return undefined;
}

/**
 * The checkout that is the desk of this account: the one the command is run in, or one beside it
 * or in a place a provider keeps them. Of several it is the one of the `repository` the settings
 * name, where they do, then the one that is its desk by what is in it, then the one called as the
 * console has it called. One with nothing in it is a guess, taken only while the settings name no
 * repository. Never a project's checkout nor another account's desk: the desk's files would go
 * into it. One that is named is taken whatever it holds, but for another's.
 */
async function deskHere(
  machine: SetupMachine,
  named: string | undefined,
  handle: string,
  repository: string | undefined,
): Promise<string> {
  const none = (what: string): CouldNot =>
    new CouldNot(
      `${what} Nothing was written. Your desk is a checkout of ${repository === undefined ? "the private repository a person made for it" : `${repository}, as your settings at the console say`}. Where your product lets you add a repository to this session, add ${repository ?? "that one"} and run this again; else ask whoever set you up to choose it at your product's page. Where it is here under another name, name its folder with --desk <dir>.`,
    );
  const isCheckout = (path: string) => machine.exists(machine.path(path, ".git"));
  const ofAnother = async (path: string): Promise<string | undefined> => {
    const whose = whoseDesk(await machine.read(machine.path(path, "AGENTS.md")));
    return whose === undefined || whose === handle.toLowerCase() ? undefined : whose;
  };
  if (named !== undefined) {
    const desk = machine.path(named);
    if (!(await isCheckout(desk))) {
      throw none(`${desk} is no checkout of a repository.`);
    }
    const whose = await ofAnother(desk);
    if (whose !== undefined) {
      throw none(`${desk} is the desk of @${whose}.`);
    }
    return desk;
  }
  const spelled = machine.platform === "win32" ? win32 : posix;
  const here = machine.path(".");
  const found: string[] = [];
  for (let at = here; ; at = spelled.dirname(at)) {
    if (await isCheckout(at)) {
      found.push(at);
      break;
    }
    if (spelled.dirname(at) === at) {
      break;
    }
  }
  const standing = found[0];
  const beside = found.map((path) => spelled.dirname(path));
  for (const folder of new Set([here, ...beside, machine.home, ...CHECKOUTS])) {
    for (const { name } of (await machine.list(folder)) ?? []) {
      const path = machine.path(folder, name);
      if (!found.includes(path) && (await isCheckout(path))) {
        found.push(path);
      }
    }
  }
  const others = new Map<string, string>();
  for (const path of found) {
    const whose = await ofAnother(path);
    if (whose !== undefined) {
      others.set(path, whose);
    }
  }
  const unread: Error[] = [];
  const ofWhich = new Map<string, string>();
  const isOfIt = async (path: string): Promise<boolean> => {
    try {
      const of = repositoryOf((await originOf(gitIn(machine, path), path)) ?? "");
      if (of !== undefined) {
        ofWhich.set(path, of);
      }
      return of !== undefined && of.toLowerCase() === repository?.toLowerCase();
    } catch (error) {
      if (!(error instanceof CouldNot)) {
        throw error;
      }
      unread.push(new CouldNot(`In ${path}: ${error.message}`));
      return false;
    }
  };
  // A project may have the two files, and so may a desk whose account wrote its own words there:
  // where the settings name a repository, the instructions have to say that it is this account's.
  const isDesk = async (path: string) => {
    const instructions = await machine.read(machine.path(path, "AGENTS.md"));
    return (
      instructions !== undefined &&
      (await machine.exists(machine.path(path, "runner.json"))) &&
      (repository === undefined || whoseDesk(instructions) === handle.toLowerCase())
    );
  };
  // By its name alone a checkout is a desk only as the page has it called: a project may be a desk's too.
  const isCalledSo = async (path: string) =>
    spelled.basename(path).toLowerCase() === `desk-${handle}`.toLowerCase();
  const isBare = async (path: string) =>
    ((await machine.list(path)) ?? []).every(({ name }) => BARE.has(name));
  for (const like of repository === undefined
    ? [isDesk, isCalledSo, isBare]
    : [isOfIt, isDesk, isCalledSo]) {
    const those: string[] = [];
    for (const path of found) {
      if (!others.has(path) && (await like(path))) {
        those.push(path);
      }
    }
    const [one, ...more] = those;
    if (one !== undefined && more.length === 0) {
      return one;
    }
    // Two of its own repository, as with a second tree the agent made of its desk: the one it is in.
    if (like === isOfIt && standing !== undefined && those.includes(standing)) {
      return standing;
    }
    if (one !== undefined) {
      throw none(`More than one checkout here could be the desk: ${those.join(", ")}.`);
    }
  }
  // None is it by what could be read: the one that could not be may be.
  if (unread[0] !== undefined) {
    throw unread[0];
  }
  const saidOf = (path: string): string => {
    const whose = others.get(path);
    const is = whose === undefined ? ofWhich.get(path) : `the desk of @${whose}`;
    return is === undefined ? path : `${path} (${is})`;
  };
  throw none(
    found.length === 0
      ? "No checkout of a repository is here."
      : `What is checked out here is ${repository === undefined ? "no desk of yours" : "of another repository"}: ${found.map(saidOf).join(", ")}.`,
  );
}

/** `owner/name` of a remote: from its address at the git host, or from the one a provider's own proxy on the machine has for it. */
export function repositoryOf(remote: string): string | undefined {
  const proxied =
    /^https?:\/\/(?:[^@/\s]*@)?(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/(?:[^/\s]+\/)*?([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(
      remote,
    )?.[1];
  return repositoryPasted(proxied ?? remote.replace(/^(https?:\/\/)[^@/\s]*@/i, "$1"));
}

/** The host of a remote's address, in either of its forms. */
const hostOf = (remote: string): string | undefined =>
  /^(?:\w+:\/\/(?:[^@/\s]*@)?|[^@/\s]+@)([^:/\s]+)/.exec(remote)?.[1];

/** An address without who it is asked as: a token may stand there. */
const unsigned = (text: string): string => text.replace(/\/\/[^/\s]*@/g, "//");

/** What git said of a failure: what the git host answered and the first line that says what failed, where it has such lines, and else its last ones. */
const saidBy = (ran: Ran): string => {
  const lines = `${ran.err}\n${ran.out}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const failed = lines.find((line) => /^(?:fatal|error):/.test(line));
  const telling = lines.filter((line) => /^remote:\s*\S/.test(line) || line === failed);
  const said = unsigned((telling.length > 0 ? telling : lines.slice(-3)).join(" "));
  return said.length === 0 ? "it said nothing" : said.slice(0, 600);
};

/** What the command says it could not do, with what is to be done. */
class CouldNot extends Error {}

/** How a setup ended: whether everything is as it is to be, and what is said of it. */
export interface CloudSetupEnd {
  readonly done: boolean;
  readonly says: string;
}

/**
 * What an agent asks for where the variables of its place let nobody in, and which page they are
 * made at: nothing it does on the machine, which is a provider's, would sign it in.
 */
export const variablesAnew = (
  what: string,
  url: string | undefined,
  env: CloudSetupInput["env"],
): string =>
  `${what} Nothing was done. Ask whoever set you up to make the variables anew on your page at the console${url === undefined ? "" : ` (${url}/agents)`}, and to put all of them into this environment at ${ENVIRONMENT_PAGES[inClaudeCode(env) ? "claude-cloud" : "codex-cloud"]}${inClaudeCode(env) ? ". Then run this again in a session begun since: one keeps what it began with." : `, publish it, and ${ANEW}`}`;

/** How a conversation of Codex's is begun on a machine as its environment is then: the console begins each, and whether one that is open takes up what was published since is not known. */
const ANEW =
  "press “New conversation” on your page at the console: the new one runs this by itself, and this one may go on with what it began with.";

/** Whether it is Claude Code that runs the command, by what it says to every program of its session: a script of its environment is told none of it. */
const inClaudeCode = (env: CloudSetupInput["env"]): boolean =>
  (env.CLAUDE_CODE_REMOTE_SESSION_ID ?? env.CLAUDECODE) !== undefined;

/**
 * The product at work here: by what it says to its own machine, before the settings, since an
 * account that is about to move here has its machine's still.
 */
const productHere = (env: CloudSetupInput["env"], kept: RestAgentSettings): HostedDriver =>
  claudeConversationOf(env.CLAUDE_CODE_REMOTE_SESSION_ID) !== undefined
    ? "claude-cloud"
    : env.CODEX_ENVIRONMENT_ID !== undefined
      ? "codex-cloud"
      : (cloudDriverOf(kept.settings.driver) ?? "claude-cloud");

/**
 * Puts the hook into the product's settings of the OS account, and answers what is to be said of
 * it. The desk carries the hook as well, and is read only by a session that began in it; these
 * are read by every session of the machine, one that is at work already among them. Both run one
 * command, which reports a turn by one name.
 */
async function hookAtHome(machine: SetupMachine): Promise<string | undefined> {
  const file = machine.path(machine.home, AWAY_HOOKS_FILE);
  const there = await machine.read(file);
  const hooked =
    there === undefined && (await machine.exists(file))
      ? { missing: awayHookMissing("") ?? "" }
      : withAwayHook(there);
  if (hooked !== undefined && "text" in hooked) {
    try {
      // What an agent's settings hold is nobody else's to read where they were kept so.
      await machine.write(file, hooked.text, there === undefined ? 0o644 : undefined);
      return undefined;
    } catch (error) {
      return `${file} could not be written (${error instanceof Error ? error.message : "it failed"}), so a turn is reported only where the session began in the desk.`;
    }
  }
  return hooked === undefined
    ? undefined
    : `${file} does not read as settings and is left as it is, so a turn is reported only where the session began in the desk. Add under its "hooks": ${hooked.missing}`;
}

/**
 * Sets the desk up. Without a sign-in only the hook is put in place, and nothing is wrong: it is
 * the script of the place, which has none. An agent that is there without one began in another
 * environment than its own, the one its product has for everybody as a rule, and is told so
 * before anything else.
 */
export async function setUpInCloud(
  input: CloudSetupInput,
  signedIn: SignedIn | undefined,
): Promise<CloudSetupEnd> {
  const { machine } = input;
  if (signedIn === undefined && inClaudeCode(input.env)) {
    return { done: false, says: ELSEWHERE };
  }
  if (signedIn === undefined) {
    const unhooked =
      input.env.CODEX_ENVIRONMENT_ID === undefined ? await hookAtHome(machine) : undefined;
    return {
      done: true,
      says: [
        `The command is installed, and signed in as nobody. For the script of an environment that is as it should be: the agent sets its desk up there with the same line. Are you the agent? Then this environment lacks CONSOLE_URL and CONSOLE_TOKEN: ask whoever set you up to put them in at ${ENVIRONMENT_PAGES["codex-cloud"]}, as your page at the console says.`,
        ...(unhooked === undefined ? [] : [unhooked]),
      ].join("\n"),
    };
  }
  return await setUpSignedIn(input, signedIn);
}

/** To an agent of Claude Code in an environment that was not made for it. */
const ELSEWHERE = [
  "This session began in an environment that is not yours: it has no CONSOLE_URL and no CONSOLE_TOKEN, so the command is signed in as nobody, and nothing was done.",
  "The environment called Default is such a one, and its limited network access does not reach your console either.",
  `Say this to whoever set you up: your own environment, called desk- and your handle, is made and changed at ${ENVIRONMENT_PAGES["claude-cloud"]}, as your page at the console says. A session stays in the environment it began in, so a new one is to be begun there.`,
].join(" ");

async function setUpSignedIn(
  input: CloudSetupInput,
  { client, url }: SignedIn,
): Promise<CloudSetupEnd> {
  const { machine } = input;
  let me: Awaited<ReturnType<typeof client.me>>;
  try {
    me = await client.me();
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error;
    }
    if (error.status === 0) {
      return { done: false, says: notHeard(url, input.env) };
    }
    if (error.code !== "auth.required" || input.env.CONSOLE_TOKEN === undefined) {
      throw error;
    }
    const says =
      "The console does not know this environment's CONSOLE_TOKEN: it ended, or others were made in its place.";
    return { done: false, says: variablesAnew(says, url, input.env) };
  }
  const { person } = me;
  if (person === null || person.kind !== "agent" || me.session?.kind !== "command") {
    return {
      done: false,
      says: "A desk is set up by the agent account it is of, signed in as itself: by CONSOLE_URL and CONSOLE_TOKEN of the place it works at, which whoever supervises it makes on its page at the console.",
    };
  }
  const handle = person.handle ?? person.login;
  const kept = await client.agentSettings("me");
  const conversation = claudeConversationOf(input.env.CLAUDE_CODE_REMOTE_SESSION_ID);
  const session = conversation === undefined ? {} : { session: `session_${conversation}` };
  let desk: string;
  try {
    desk = await deskHere(machine, input.named, handle, kept.settings.cloud?.repository);
  } catch (error) {
    if (!(error instanceof CouldNot)) {
      throw error;
    }
    // The session is named all the same: a word sent there reaches the agent, desk or none.
    const named = await nameThePlace(client, kept, session);
    return { done: false, says: [...named, error.message].join("\n") };
  }
  const git = gitIn(machine, desk);
  const holds = (path: string) => machine.exists(machine.path(desk, path));
  // A product reads the instructions of the folder a session begins in, and of none under it.
  const spelled = machine.platform === "win32" ? win32 : posix;
  const outside = /^\.\.(?:[\\/]|$)/.test(spelled.relative(desk, machine.path(".")));
  const files = awayDeskFiles({
    agent: { name: person.name ?? handle, handle, title: person.title ?? null },
    console: { url, workspace: me.workspace.name },
    services: deskServicesOf(me.workspace, handle),
    place: AWAY_PLACES[productHere(input.env, kept)],
  });

  const write = async (file: string, body: string): Promise<void> => {
    try {
      await machine.write(file, body, (await machine.exists(file)) ? undefined : 0o644);
    } catch (error) {
      throw new CouldNot(
        `${file} could not be written (${error instanceof Error ? error.message : "it failed"}), and nothing was pushed. See to it that you may write in ${desk}, and run this again.`,
      );
    }
  };
  const toAdd = new Map<string, string>();
  const wrote = new Set<string>();
  const writeWhatLacks = async (): Promise<void> => {
    for (const [path, body] of files) {
      const file = machine.path(desk, path);
      const there = await machine.read(file);
      if (there === undefined ? !(await machine.exists(file)) : isTheForms(path, there)) {
        await write(file, body);
        wrote.add(path);
      } else if (path === AWAY_HOOKS_FILE) {
        const missing = awayHookMissing(there ?? "");
        if (missing !== undefined) {
          toAdd.set(
            path,
            `${path} is yours and is left as it is, with no hook that reports your turns, so your record at the console would hold nothing of them. Add under its "hooks": ${missing}`,
          );
        }
      } else if (path === "AGENTS.md") {
        const missing = awayWordMissing(there ?? "");
        if (missing !== undefined) {
          toAdd.set(
            path,
            `${path} is yours and is left as it is. It does not say what holds on this machine. Put this in the place of what it says of the desk: ${missing}`,
          );
        }
      }
    }
  };

  let remote: string | undefined;
  let repository: string | undefined;
  let called = "its repository";
  let unhooked: string | undefined;
  let problem: string | undefined;
  let pushed: Pushed | undefined;
  let brought: Brought = {};
  try {
    remote = await originOf(git, desk);
    repository = remote === undefined ? undefined : repositoryOf(remote);
    called = repository ?? called;
    // A product with no hook in the desk's template reads none from the machine either.
    unhooked = files.has(AWAY_HOOKS_FILE) ? await hookAtHome(machine) : undefined;
    await isOver(git, holds);
    const there = remote === undefined ? undefined : await askTheHost(git);
    if (there?.commit !== undefined) {
      const { branch, commit } = there;
      brought = await bringUp({ git, branch, commit, called, env: input.env, holds });
    }
    if (brought.apart !== undefined) {
      // Files written now would stand in the way of what brings the two together, and may be there.
      const lacks: string[] = [];
      for (const path of files.keys()) {
        if (!(await holds(path))) {
          lacks.push(path);
        }
      }
      if (lacks.length > 0) {
        throw new CouldNot(
          `${brought.apart} Nothing was written, though files of the desk are not here (${lacks.join(", ")}): do that, push, and run this again.`,
        );
      }
    }
    await writeWhatLacks();
    pushed = await push({
      git,
      files,
      read: (path) => machine.read(machine.path(desk, path)),
      who: {
        name: person.name ?? handle,
        email:
          hasLogin(person.login) && person.login.includes("@")
            ? person.login
            : `${handle}@${new URL(url).hostname}`,
      },
      there,
      called,
      host: repository === undefined ? (hostOf(remote ?? "") ?? "that host") : "github.com",
      env: input.env,
    });
  } catch (error) {
    if (!(error instanceof CouldNot)) {
      throw error;
    }
    // Of a session that began elsewhere the folder is the first thing to know.
    problem = `In ${desk}: ${error.message}`;
  }
  // What is named at the console is where the account is found: the session it is in, pushed or
  // not, since a word sent there reaches it; its repository once the desk is there.
  const named = await nameThePlace(client, kept, {
    ...(repository === undefined || pushed === undefined ? {} : { repository }),
    ...session,
  });
  const lines: string[] = [];
  if (pushed !== undefined) {
    const where = `${pushed.branch} of ${called}`;
    const { files: sent, left, ahead, aside } = pushed;
    if (brought.apart !== undefined) {
      lines.push(brought.apart);
    } else {
      lines.push(
        sent.length > 0
          ? `Your desk is set up and pushed to ${where}: ${sent.join(", ")}.`
          : ahead > 0
            ? `${where} has your desk, but not ${commitsOf(ahead)} of yours: git push origin HEAD:${pushed.branch} brings ${ahead === 1 ? "it" : "them"} there.`
            : `Your desk is on ${where}${left.length === 0 ? ", and lacks nothing" : ""}.`,
      );
      if (brought.by !== undefined) {
        lines.push(`It was behind, and is brought up to what is there (${brought.by}).`);
      }
    }
    if (aside > 0) {
      lines.push(
        `The branch ${pushed.branch} of this checkout, which it is not on, has ${commitsOf(aside)} of yours that ${aside === 1 ? "is" : "are"} not there: ${pushed.tree === undefined ? `git checkout ${pushed.branch}` : `in ${pushed.tree}, which is on it`}, git pull --rebase origin ${pushed.branch} and then git push origin HEAD:${pushed.branch}.`,
      );
    }
    const own = left.filter((path) => !toAdd.has(path));
    if (own.length > 0) {
      lines.push(
        `What you wrote yourself and have in no commit is yours to commit and push: ${own.join(", ")}.`,
      );
    }
    if (remote !== undefined && repository === undefined) {
      lines.push(
        `Your settings at the console do not name its repository, since they take one of github.com alone and this is ${unsigned(remote)}. Nothing else of your work needs it there.`,
      );
    }
  }
  lines.push(...named, ...(unhooked === undefined ? [] : [unhooked]));
  if (toAdd.size > 0) {
    lines.push(...toAdd.values(), "Then commit and push it.");
  }
  if (problem !== undefined) {
    lines.push(problem);
  }
  const instructions = machine.path(desk, "AGENTS.md");
  if (
    (outside ||
      brought.by !== undefined ||
      wrote.has("AGENTS.md") ||
      pushed?.files.includes("AGENTS.md") === true) &&
    (await machine.exists(instructions))
  ) {
    // With a problem too: a session that began elsewhere knows nothing of how it works yet.
    lines.push(
      `Read ${instructions} now, which this session did not begin with: it is how you work.${outside ? ` Work in ${desk} from here on.` : ""}`,
    );
  }
  return { done: problem === undefined, says: lines.join("\n") };
}

/** Whether a file is what the git host's form writes into a new repository: a README with its name and nothing else. */
const isTheForms = (path: string, text: string): boolean =>
  path === "README.md" && /^\s*#[^\n]*\s*$/.test(text);

/** A count of commits in words. */
const commitsOf = (count: number | string): string =>
  `${count} ${`${count}` === "1" ? "commit" : "commits"}`;

/** Throws where a rebase, a merge or a commit picked or taken back is not over: git takes nothing else until it is, and nothing is changed under it. */
async function isOver(git: Git, exists: (path: string) => Promise<boolean>): Promise<void> {
  const leaves = [
    ["rebase-merge", "rebase"],
    ["rebase-apply", "rebase"],
    ["MERGE_HEAD", "merge"],
    ["CHERRY_PICK_HEAD", "cherry-pick"],
    ["REVERT_HEAD", "revert"],
  ] as const;
  const at = await git("rev-parse", ...leaves.flatMap(([name]) => ["--git-path", name]));
  const paths = at.out.split(/\r?\n/);
  for (const [index, [, what]] of leaves.entries()) {
    const path = paths[index] ?? "";
    if (at.code === 0 && path.length > 0 && (await exists(path))) {
      throw new CouldNot(
        `A ${what} is not over in this checkout, and nothing was changed in it. Finish it (git ${what} --continue) or take it back (git ${what} --abort), and run this again.`,
      );
    }
  }
}

/**
 * What the desk's git host has of it: its default branch, the one a new machine checks out, and
 * the commit that is on it, nothing where nothing is there; or what git said where it could not
 * be asked. The commit is the one the host named, and is gone by from here on: `FETCH_HEAD` is a
 * file that another run of the line writes too.
 */
interface AtTheHost {
  readonly branch: string;
  readonly commit: string | undefined;
  readonly failed: Ran | undefined;
}

async function askTheHost(git: Git): Promise<AtTheHost> {
  const asked = await git("ls-remote", "--symref", "origin", "HEAD");
  // A repository with nothing in it has no branch yet: the first that is pushed is its own.
  const branch = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(asked.out)?.[1] ?? "main";
  const commit = asked.code === 0 ? /^([0-9a-f]{40,})\s+HEAD$/m.exec(asked.out)?.[1] : undefined;
  const ran =
    commit === undefined ? asked : await git("fetch", "--quiet", "origin", `refs/heads/${branch}`);
  return ran.code === 0
    ? { branch, commit, failed: undefined }
    : { branch, commit: undefined, failed: ran };
}

/** The tree of the repository that has a branch checked out: this one, or another the agent made of its desk. */
const treeOn = async (git: Git, branch: string): Promise<string | undefined> =>
  (await git("for-each-ref", "--format=%(worktreepath)", `refs/heads/${branch}`)).out.trim() ||
  undefined;

/** What became of a checkout that was behind its host: by how much it was brought on, or what keeps the two apart. */
interface Brought {
  readonly by?: string;
  readonly apart?: string;
}

/**
 * Brings the checkout to what its git host has. A machine begins as its environment was made,
 * with the desk of that day: what the account pushed since, its memory among it, is not there.
 * Nothing of the agent's is written over: a checkout with a commit the host lacks stays as it is,
 * and a file with changes in no commit is kept by git, which says so.
 */
async function bringUp(of: {
  readonly git: Git;
  readonly branch: string;
  /** What the host has on it. */
  readonly commit: string;
  readonly called: string;
  readonly env: CloudSetupInput["env"];
  readonly holds: (path: string) => Promise<boolean>;
}): Promise<Brought> {
  const { git, branch, commit, called } = of;
  const commitOf = async (name: string): Promise<string | undefined> => {
    const ran = await git("rev-parse", "--verify", "--quiet", `${name}^{commit}`);
    return ran.code === 0 ? ran.out.trim() : undefined;
  };
  const isIn = async (one: string, other: string): Promise<boolean> =>
    (await git("merge-base", "--is-ancestor", one, other)).code === 0;
  const together = `git pull --rebase origin ${branch}`;
  const here = await commitOf("HEAD");
  if (here !== undefined && !(await isIn(here, commit))) {
    if (await isIn(commit, here)) {
      return {};
    }
    // A rebase writes over a file git was told to ignore, and takes no word against it.
    const added = await git(
      "diff",
      "--name-only",
      "-z",
      "--no-renames",
      "--diff-filter=A",
      here,
      commit,
    );
    const over: string[] = [];
    for (const path of added.out.split("\0")) {
      if (path.length > 0 && (await of.holds(path))) {
        over.push(path);
      }
    }
    const them = over.length === 1 ? "it" : "them";
    const first =
      over.length === 0
        ? ""
        : ` But first move ${firstOf(over, ", ")} out of the desk: ${branch} has ${them} by now and no commit of yours does, so git may write over ${them} without a word.`;
    return {
      apart: `${branch} of ${called} has commits that are not here, and this checkout has some of yours that are not there: ${together} brings them together.${first}`,
    };
  }
  // Claude Code gives each session a branch of its own, and its checkout is as new as the
  // session. Another product's is on whatever branch it was made with, which goes nowhere: a
  // push from it would, and the next machine would not have what was pushed.
  const mine = await commitOf(`refs/heads/${branch}`);
  const on = (await git("symbolic-ref", "--quiet", "--short", "HEAD")).out.trim();
  // One that another tree is on stays: moved under it, its next commit would take back what was brought.
  const moves =
    !inClaudeCode(of.env) &&
    (mine === undefined ||
      ((await isIn(mine, commit)) && (on === branch || (await treeOn(git, branch)) === undefined)));
  if (here === commit && (!moves || on === branch)) {
    return {};
  }
  const since =
    here === undefined ? "" : (await git("rev-list", "--count", `${here}..${commit}`)).out.trim();
  // git writes over a file it was told to ignore, unless it is told not to: that one is the agent's too.
  const ran = moves
    ? await git("checkout", "--quiet", "--no-overwrite-ignore", "-B", branch, commit)
    : await git("merge", "--quiet", "--no-overwrite-ignore", "--ff-only", commit);
  if (ran.code !== 0) {
    // Whole, since the files that stand in the way are named after the line that says so.
    const said = unsigned(ran.err).trim().replace(/\s+/g, " ").replace(/\.$/, "").slice(0, 600);
    throw new CouldNot(
      `Your desk is not as ${branch} of ${called} has it, and could not be brought up to it: ${said}. Nothing was written. ${
        HELD.test(ran.err)
          ? "Once nothing holds it, run this again."
          : `Move what stands in the way out of the desk or take it back, and run this again; or commit it, run ${together}, and then this.`
      }`,
    );
  }
  if (moves) {
    // So that a push goes there without a word more. A checkout may follow no branch of its host.
    await git("branch", "--quiet", `--set-upstream-to=origin/${branch}`);
  }
  return here === commit ? {} : { by: commitsOf(since || "all") };
}

interface Pushed {
  /** The branch the desk is on at its host: the one a new machine checks out. */
  readonly branch: string;
  /** What was pushed now: nothing where all of it was there. */
  readonly files: readonly string[];
  /** What the agent wrote itself and has in no commit: its own to push. */
  readonly left: readonly string[];
  /** How many commits of the agent's the checkout is ahead by, and how many more its own default branch has while it is on another. */
  readonly ahead: number;
  readonly aside: number;
  /** The other tree that has that branch checked out, where one has. */
  readonly tree: string | undefined;
}

/** What a commit of this command's is called, which tells it from the agent's own. */
const SET_UP = "Set the desk up";

/**
 * Commits what of the desk's files is in no commit, and pushes where the host lacks any of them.
 * Only what this command wrote goes there: a file with other words in it is the agent's to
 * commit, and a commit of the agent's is the agent's to push.
 */
async function push(of: {
  readonly git: Git;
  readonly files: ReadonlyMap<string, string>;
  readonly read: (path: string) => Promise<string | undefined>;
  readonly who: { readonly name: string; readonly email: string };
  /** What the git host has of it: nothing where the checkout has no remote. */
  readonly there: AtTheHost | undefined;
  /** The repository in words. */
  readonly called: string;
  /** Its git host, by the name an environment lets it through by. */
  readonly host: string;
  readonly env: CloudSetupInput["env"];
}): Promise<Pushed> {
  const { git, files, called } = of;
  const paths = [...files.keys()];
  const linesOf = (ran: Ran, end: string): string[] =>
    ran.code === 0 ? ran.out.split(end).filter((line) => line.length > 0) : [];
  const heldBy = async (commit: string): Promise<ReadonlySet<string>> =>
    new Set(linesOf(await git("ls-tree", "-r", "-z", "--name-only", commit, "--", ...paths), "\0"));
  const status = await git("status", "--porcelain", "-z", "--untracked-files=no", "--", ...paths);
  if (status.code !== 0) {
    throw new CouldNot(`git does not read this checkout: ${saidBy(status)}`);
  }
  const countOf = async (...range: readonly string[]): Promise<number> =>
    Number((await git("rev-list", "--count", ...range)).out.trim()) || 0;
  const changed = new Set(linesOf(status, "\0").map((line) => line.slice(3)));
  const held = await heldBy("HEAD");
  const commits: string[] = [];
  const left: string[] = [];
  for (const [path, body] of files) {
    if (held.has(path) && !changed.has(path)) {
      continue;
    }
    if ((await of.read(path)) === body) {
      commits.push(path);
    } else if (!held.has(path)) {
      left.push(path);
    }
  }
  const commit = async (): Promise<void> => {
    if (commits.length === 0) {
      return;
    }
    const says = async (key: string) => (await git("config", key)).out.trim().length > 0;
    const who = [
      ...((await says("user.name")) ? [] : ["-c", `user.name=${of.who.name}`]),
      ...((await says("user.email")) ? [] : ["-c", `user.email=${of.who.email}`]),
    ];
    // The desk's own .gitignore leaves the folder of the hook out where it was a machine's desk.
    const added = await git("add", "-f", "--", ...commits);
    const done =
      added.code === 0
        ? await git(...who, "commit", "--quiet", "-m", SET_UP, "--", ...commits)
        : added;
    if (done.code === 0) {
      return;
    }
    // Another run of the line at the same moment may have committed the very same.
    const now = await heldBy("HEAD");
    if (
      !commits.every((path) => now.has(path)) ||
      (await git("diff", "--quiet", "HEAD", "--", ...commits)).code !== 0
    ) {
      throw new CouldNot(
        `The desk's files are written and could not be committed: ${saidBy(done)}\nRun this again, or commit and push them yourself.`,
      );
    }
  };
  if (of.there === undefined) {
    await commit();
    throw new CouldNot(
      `This checkout has no remote called origin, so nothing could be pushed: your desk is ${commits.length > 0 ? "committed" : "kept"} on this machine alone. Push it to its repository as your product does it, a pull request to its default branch where that is the only way.`,
    );
  }
  const { branch, commit: theirs, failed } = of.there;
  const refused = { called, branch, env: of.env, host: of.host };
  if (failed !== undefined) {
    await commit();
    throw new CouldNot(notTaken({ ...refused, ran: failed }));
  }
  const there = theirs === undefined ? new Set<string>() : await heldBy(theirs);
  const sends = paths.filter(
    (path) => commits.includes(path) || (held.has(path) && !there.has(path)),
  );
  const lacks = theirs === undefined ? [] : [`^${theirs}`];
  const aside = await countOf(`refs/heads/${branch}`, "^HEAD", ...lacks);
  const tree = aside > 0 ? await treeOn(git, branch) : undefined;
  if (sends.length === 0) {
    return { branch, files: [], left, ahead: await countOf("HEAD", ...lacks), aside, tree };
  }
  // A commit is this command's by its name and by what it touches: the agent may call one so too.
  const touch = async (...where: readonly string[]): Promise<string[]> =>
    linesOf(await git("log", "--format=%h %s", "HEAD", ...lacks, "--", ...where), "\n");
  const others = new Set(await touch(".", ...paths.map((path) => `:(exclude)${path}`)));
  const own = (await touch()).filter(
    (line) => others.has(line) || line.slice(line.indexOf(" ") + 1) !== SET_UP,
  );
  if (own.length > 0) {
    throw new CouldNot(
      `Nothing was pushed: files of the desk are to go to ${branch} of ${called} (${sends.join(", ")}), and so would these commits of yours, which it does not have: ${firstOf(own, "; ")}. Push them to ${branch} yourself once they are as you want them, or check ${branch} out, and run this again.`,
    );
  }
  await commit();
  const sent = await git("push", "--quiet", "origin", `HEAD:refs/heads/${branch}`);
  if (sent.code !== 0) {
    throw new CouldNot(
      // The last where another push was taken while this one was under way.
      /non-fast-forward|fetch first|stale info|cannot lock ref/i.test(sent.err)
        ? `The desk is committed here, and ${branch} of ${called} holds something this checkout does not. Bring it in (git pull --rebase origin ${branch}) and run this again.`
        : notTaken({ ...refused, ran: sent }),
    );
  }
  return { branch, files: sends, left, ahead: 0, aside, tree };
}

/** The first few of a list in words, and how many more there are. */
const firstOf = (list: readonly string[], between: string): string =>
  [...list.slice(0, 5), ...(list.length > 5 ? [`and ${list.length - 5} more`] : [])].join(between);

/** What says that a repository's own rules keep a branch from a push, at the git host. */
const BY_ITS_RULES = /protected branch|GH006|GH013|rule violations|hook declined|remote rejected/i;
/** What git and its helpers say where the host was never reached. */
const NOT_REACHED =
  /could(?: not|n't) (?:resolve|connect)|failed to connect|connection (?:refused|timed out|reset)|operation timed out|CONNECT tunnel|network is unreachable/i;

/** Of a git host that took nothing: what it said, and the one thing that mends it, which differs by what it was. */
function notTaken(of: {
  readonly called: string;
  readonly branch: string;
  readonly host: string;
  readonly ran: Ran;
  readonly env: CloudSetupInput["env"];
}): string {
  const { called, branch, host, ran, env } = of;
  const all = `${ran.err}\n${ran.out}`;
  const [what, mends] = HELD.test(all)
    ? ["another run of git holds this checkout", "Once nothing holds it, run this again."]
    : BY_ITS_RULES.test(all)
      ? [
          `the rules of ${called} do not let it be pushed to ${branch}`,
          `Push it to a branch of its own and open a pull request to ${branch}; or ask whoever set you up to let you push there, in the repository's settings under “Rules” or “Branches”, and run this again.`,
        ]
      : NOT_REACHED.test(all)
        ? [
            `${called} was not reached from this machine`,
            `As a rule the environment's network access does not let its git host through, which is a person's to change. Say this to whoever set you up: ${opens(host, env)}`,
          ]
        : [
            `${called} did not take it`,
            `As a rule your product's app is not let see it, which is a person's to change. Ask whoever set you up: open ${APPS_AT_THE_HOST}, choose your product's app, “Configure”, and add ${called} under “Repository access”. Then run this again.`,
          ];
  return `The desk is written and committed here, and ${what}: ${saidBy(ran)}\n${mends}`;
}

/** What a person opens at the page of the environment for a host to be reached from there, and what the agent does then. */
const opens = (host: string, env: CloudSetupInput["env"]): string =>
  inClaudeCode(env)
    ? `edit the environment of this session at ${ENVIRONMENT_PAGES["claude-cloud"]}, and under “Network access” choose “Full”, or put ${host} under “Allowed domains”. It holds here a minute later: then run this again.`
    : `edit the environment at ${ENVIRONMENT_PAGES["codex-cloud"]}, and under “Network access” turn on “Allow unrestricted internet access”, or put ${host} under “Additional allowed domains”. Then publish it again and ${ANEW}`;

/** Of a console that does not answer from here: the place's network access as a rule, which is a person's to change. */
function notHeard(url: string, env: CloudSetupInput["env"]): string {
  const proxied = (env.HTTPS_PROXY ?? env.https_proxy) !== undefined;
  const byIt = env.NODE_USE_ENV_PROXY === "1";
  const host = new URL(url).hostname;
  return [
    `${url} does not answer from this machine, and nothing was done.`,
    ...(proxied && !byIt
      ? [
          "This machine reaches the internet through a proxy, and the command takes it only where the environment says NODE_USE_ENV_PROXY=1: try the line with that before it.",
        ]
      : []),
    `As a rule the environment's network access is limited and does not have ${host} on its list, which is a person's to change. Say this to whoever set you up: ${opens(host, env)}`,
  ].join(" ");
}

/** Says at the console what of the account's place is not named so there, and answers what was said. */
async function nameThePlace(
  client: SignedIn["client"],
  read: RestAgentSettings,
  place: { readonly repository?: string; readonly session?: string },
): Promise<string[]> {
  for (let kept = read, tries = 0; ; tries += 1) {
    const cloud = kept.settings.cloud;
    const before = claudeConversationOf(cloudSessionOf(cloud?.session));
    const session =
      place.session !== undefined && claudeConversationOf(place.session) !== before
        ? cloudSessionAddress(place.session)
        : undefined;
    const repository = place.repository === cloud?.repository ? undefined : place.repository;
    if (session === undefined && repository === undefined) {
      return [];
    }
    try {
      await client.setAgentSettings(
        "me",
        settingsSaid(kept, {
          cloud: {
            ...cloud,
            ...(session === undefined ? {} : { session }),
            ...(repository === undefined ? {} : { repository }),
          },
        }),
      );
    } catch (error) {
      if (!(error instanceof ApiError)) {
        throw error;
      }
      // A person at the page may have changed them in between: read once more, and said on that.
      if (error.code === "agent.settings_changed" && tries === 0) {
        kept = await client.agentSettings("me");
        continue;
      }
      return [
        `The console did not take where you work (${error.code}: ${error.message}). Say it yourself: ${lineToRun(`console agent settings --set ${session === undefined ? `cloud.repository=${repository}` : `cloud.session=${session}`}`)}`,
      ];
    }
    return [
      session === undefined
        ? "Your settings at the console name it."
        : `Your settings at the console name this session as yours: what is said to you there reaches you here.${cloud?.session === undefined ? "" : ` It is in the place of ${cloud.session}.`}`,
    ];
  }
}
