import { dirname } from "node:path";
import type { RestAgentEnvironments } from "../agent-environment.js";
import type { AgentMoveTo, LeftBehind } from "../agent-move.js";
import type { AgentSettings } from "../agent-settings.js";
import { shownState } from "../agent-state.js";
import type { RestAgent } from "../schemas.js";
import type { SetupMachine } from "./setup-machine.js";
import { lineForAnother, lineToRun } from "./to-run.js";

// What `console agent move` says of what stays behind (ADR-0392, docs/specs/cli/agent-accounts.md):
// looked for at the desk of the account that asks, wherever in it the command stands, and said as
// not looked at anywhere else, or where a look did not reach all of it: "none" is said of what
// was looked through alone. Files are counted and named, and none is read.

/** How one thing stands: there is some, there is none, or nobody looked from here. */
export type Looked = "found" | "none" | "not_looked_at";
export interface Left {
  readonly what: LeftBehind;
  readonly looked: Looked;
  /** What was found, in a few words. */
  readonly found?: string | undefined;
}

/** The most names said of one thing. */
const NAMED = 5;
const named = (names: readonly string[]): string =>
  `${names.slice(0, NAMED).join(", ")}${names.length > NAMED ? " and more" : ""}`;

/** Lines a program answered, and whether they are all there are: the command keeps the end of a program's words. */
interface Lines {
  readonly lines: readonly string[];
  readonly whole: boolean;
}
const counted = ({ lines, whole }: Lines, one: string, more: string): string | undefined =>
  lines.length === 0 && whole
    ? undefined
    : `${whole ? "" : "more than "}${lines.length} ${lines.length === 1 && whole ? one : more}`;

/** As much of a program's words as the command keeps, which is their end: the first line of so many is cut. */
const MOST_KEPT = 16 * 1024;

/** The runner's own files under `work/`, which are of its machine and go with nothing. */
const RUNNERS_OWN = /^work\/(?:runner[-.]|inbox\/|downloads\/|update-|logs?\/)/;

/** The most folders under `work/` that are looked into for a checkout. */
const MOST_FOLDERS = 5000;
/** What a program puts there by the thousand, and no checkout of anybody's is in. */
const NOBODYS = new Set(["node_modules", ".git"]);
/** What git leaves out of a checkout and a package manager puts back: nothing is lost with it. */
const PUT_BACK = /(?:^|\/)node_modules\/$/;

type Looks = Pick<SetupMachine, "run" | "read" | "exists" | "holds" | "list" | "path" | "home">;
interface Desk {
  readonly machine: Looks;
  /** The desk's folder, whole (`deskAt`). */
  readonly root: string;
}

/**
 * The desk a folder is in: the nearest folder, itself among them, that a runner is started in,
 * which its `runner.json` or what a runner keeps there says. So a folder of the desk is found
 * to be in it, and so is a checkout under its `work/`. Nothing where there is none.
 */
export async function deskAt(
  machine: Pick<SetupMachine, "exists" | "path">,
  cwd: string,
): Promise<string | undefined> {
  for (let at = cwd; ; at = dirname(at)) {
    for (const mark of ["runner.json", "work/runner-state.json"]) {
      if (await machine.exists(machine.path(at, mark))) {
        return at;
      }
    }
    if (dirname(at) === at) {
      return undefined;
    }
  }
}

/** What stands under the desk's `work/`: the checkouts, however deep, what else is in the folder itself, and whether all of it was looked through. */
async function workOf({ machine: desk, root }: Desk): Promise<{
  readonly checkouts: readonly string[];
  readonly others: readonly string[];
  readonly whole: boolean;
}> {
  const checkouts: string[] = [];
  const others: string[] = [];
  const folders = ["work"];
  let whole = true;
  for (let at = 0; at < folders.length; at += 1) {
    if (at === MOST_FOLDERS) {
      return { checkouts, others, whole: false };
    }
    const folder = folders[at] ?? "";
    const held = await desk.list(desk.path(root, folder));
    if (held === undefined) {
      // No `work/` at all is one that holds nothing.
      whole &&= folder === "work" && !(await desk.exists(desk.path(root, folder)));
      continue;
    }
    for (const { name, is } of held) {
      const path = `${folder}/${name}`;
      const checkout = is !== "file" && (await desk.exists(desk.path(root, path, ".git")));
      if (checkout) {
        checkouts.push(`${path}/`);
      } else if (folder === "work") {
        others.push(is === "folder" ? `${path}/` : path);
      }
      if (!checkout && is === "folder" && !NOBODYS.has(name)) {
        folders.push(path);
      }
    }
  }
  return { checkouts, others, whole };
}

/** A folder a repository's files are in, as git lists its worktrees: the checkout itself is one. */
interface Tree {
  /** The folder, whole, as git spells it. */
  readonly at: string;
  /** The commit it stands at; nothing where it has none yet. */
  head?: string;
  /** Whether it is a repository with no files beside it. */
  bare?: boolean;
  /**
   * Whether git says that its folder is gone for good. It does not of one it was told to wait for,
   * on a drive say; and a git before 2.31 says it of none.
   */
  prunable?: boolean;
}

/** What git is asked for the files that are not committed, new ones too where its configuration hides them. */
const NOT_COMMITTED = ["status", "--porcelain", "--untracked-files=normal"];

/**
 * What git is asked for the files a checkout leaves out: each by itself, or the folder a pattern
 * names, with its slash. Not `git ls-files`: an older one passes over a folder that holds nothing
 * else, and a newer one names such a folder beside what is in it.
 */
const LEFT_OUT = ["-c", "core.quotePath=false", ...NOT_COMMITTED, "--ignored=matching", "--", "."];

/** The paths it answers, from the folder asked: git says them from the top of its checkout. */
const leftOutOf = (lines: readonly string[], within: string): readonly string[] =>
  lines
    .filter((line) => line.startsWith("!! "))
    .map((line) => line.slice("!! ".length).replace(/^"(.*)"$/, "$1"))
    .map((path) => (path.startsWith(within) ? path.slice(within.length) : path));

/** The worktrees `git worktree list --porcelain` names, each by a few lines. */
function treesIn(lines: readonly string[]): readonly Tree[] {
  const trees: Tree[] = [];
  for (const line of lines) {
    const word = line.split(" ", 1)[0] ?? "";
    const said = line.slice(word.length + 1);
    const tree = trees.at(-1);
    if (word === "worktree") {
      trees.push({ at: said });
    } else if (tree !== undefined && word === "HEAD" && !/^0+$/.test(said)) {
      tree.head = said;
    } else if (tree !== undefined && (word === "bare" || word === "prunable")) {
      tree[word] = true;
    }
  }
  return trees;
}

/** What a desk holds that is not at the repository's host. */
async function deskLooks(
  { machine: desk, root }: Desk,
  settings: AgentSettings,
): Promise<ReadonlyMap<LeftBehind, Omit<Left, "what">>> {
  const at = new Map<LeftBehind, Omit<Left, "what">>();
  /** What git answers in a folder: the desk's, that of a checkout in it, or a worktree's. */
  const git = async (folder: string, ...args: readonly string[]): Promise<Lines | undefined> => {
    const ran = await desk
      // No program of a checkout's own configuration is run for a look at it.
      .run("git", ["-c", "core.fsmonitor=false", "-C", folder, ...args], {
        env: { GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
      })
      .catch(() => undefined);
    if (ran === undefined || ran.code !== 0) {
      return undefined;
    }
    const whole = ran.out.length < MOST_KEPT;
    return {
      lines: ran.out
        .split("\n")
        .slice(whole ? 0 : 1)
        .filter((line) => line.trim().length > 0),
      whole,
    };
  };
  const none: Lines = { lines: [], whole: true };
  /** What was found that is at no remote, in a few words; nothing where git did not answer of it. */
  const inWords = (
    changed: Lines | undefined,
    unpushed: Lines | undefined,
    stashes: Lines = none,
  ): string | undefined =>
    changed === undefined || unpushed === undefined
      ? undefined
      : [
          counted(changed, "file not committed", "files not committed"),
          counted(unpushed, "commit not pushed", "commits not pushed"),
          counted(stashes, "stash", "stashes"),
        ]
          .filter((one): one is string => one !== undefined)
          .join(", ");
  /** What a checkout holds that is at no remote of its, with every branch and stash of its repository. */
  const notPushed = async (folder: string): Promise<string | undefined> => {
    // What is checked out counts beside the branches, but in one that has no commit yet.
    const begun = await git(folder, "rev-parse", "--quiet", "--verify", "HEAD");
    return inWords(
      await git(folder, ...NOT_COMMITTED),
      await git(
        folder,
        "log",
        "--branches",
        ...(begun === undefined ? [] : ["HEAD"]),
        "--not",
        "--remotes",
        "--format=%h",
      ),
      await git(folder, "stash", "list", "--format=%h"),
    );
  };
  /**
   * What another worktree of a repository holds that the repository was not asked for: its files,
   * and the commits it stands at that are on no branch.
   */
  const apart = async (folder: string, tree: Tree, here: boolean): Promise<string | undefined> =>
    inWords(
      here ? await git(tree.at, ...NOT_COMMITTED) : none,
      tree.head === undefined
        ? none
        : await git(folder, "log", tree.head, "--not", "--branches", "--remotes", "--format=%h"),
    );
  /** What was found, or that nothing was where all of it was looked at: a look cut short is never said to have found nothing. */
  const look = (found: string, whole: boolean): Omit<Left, "what"> =>
    found !== "" ? { looked: "found", found } : { looked: whole ? "none" : "not_looked_at" };

  // The projects the account works on are checkouts of their own, which git says nothing of at
  // the desk; and a checkout, the desk among them, says nothing of a worktree of its in a folder
  // it leaves out, where a product puts its own. Each is looked for and asked, once.
  const under = await workOf({ machine: desk, root });
  const [top] = (await git(desk.path(root, "."), "rev-parse", "--show-toplevel"))?.lines ?? [];
  let whole = under.whole;
  const found: string[] = [];
  const asked = new Set<string>();
  /** The folders whose files were asked for, each by the name it is said by, none for the desk itself, and where it is in its checkout. */
  const looked: { readonly folder: string; readonly name: string; readonly within: string }[] = [];
  const nameOf = (folder: string): string =>
    folder.startsWith(`${top}/`) ? `${folder.slice(`${top}/`.length)}/` : `${folder}/`;
  const say = (name: string, held: string | undefined): void => {
    if (held === undefined) {
      whole = false;
    } else if (held !== "") {
      found.push(name === "" ? held : `${name}: ${held}`);
    }
  };
  for (const checkout of top === undefined ? [] : [".", ...under.checkouts]) {
    const folder = desk.path(root, checkout);
    const [own, within] =
      (await git(folder, "rev-parse", "--show-toplevel", "--show-prefix"))?.lines ?? [];
    const listed = await git(folder, "worktree", "list", "--porcelain");
    // A folder git reads as one inside another checkout is no checkout it can say anything of.
    if (own === undefined || listed === undefined || (within !== undefined && checkout !== ".")) {
      whole = false;
      continue;
    }
    if (asked.has(own)) {
      continue;
    }
    asked.add(own);
    const name = checkout === "." ? "" : checkout;
    looked.push({ folder, name, within: within ?? "" });
    say(name, await notPushed(folder));
    whole &&= listed.whole;
    for (const tree of treesIn(listed.lines)) {
      if (tree.bare === true || asked.has(tree.at)) {
        continue;
      }
      asked.add(tree.at);
      const here = await desk.exists(tree.at);
      if (here) {
        looked.push({ folder: tree.at, name: nameOf(tree.at), within: "" });
      }
      // One that is not there may hold files yet, unless it is gone for good.
      whole &&= here || tree.prunable === true;
      say(nameOf(tree.at), await apart(folder, tree, here));
    }
  }
  if (top !== undefined) {
    if (!whole && found.length > 0) {
      found.push("and not all of it was looked at");
    }
    at.set("work", look(found.join("; "), whole));
  }
  const files: string[] = [];
  for (const { folder, name, within } of looked) {
    const ignored = await git(folder, ...LEFT_OUT);
    whole &&= ignored?.whole === true;
    for (const file of leftOutOf(ignored?.lines ?? [], within)) {
      // A folder git leaves out whole is one line, the desk's `work/` among them: that one is
      // said by what is in it.
      if (name === "" && file === "work/") {
        files.push(...under.others.filter((other) => !RUNNERS_OWN.test(other)));
      } else if (!PUT_BACK.test(file)) {
        files.push(`${name}${file}`);
      }
    }
  }
  if (looked.length > 0) {
    // A file alone says more than a folder a build may have made: those first.
    const folders = files.filter((file) => file.endsWith("/"));
    at.set(
      "ignored",
      look(named([...files.filter((file) => !file.endsWith("/")), ...folders]), whole),
    );
  }
  // Where the two products keep what they remember by themselves, outside every desk.
  const memories = [
    `.claude/projects/${root.replace(/[^A-Za-z0-9]/g, "-")}/memory`,
    ".codex/memories",
  ];
  const kept: string[] = [];
  for (const folder of memories) {
    if (await desk.holds(desk.path(desk.home, folder)).catch(() => false)) {
      kept.push(`~/${folder}`);
    }
  }
  at.set(
    "memory",
    kept.length === 0 ? { looked: "none" } : { looked: "found", found: kept.join(", ") },
  );
  const jobs = jobsNamed(await desk.read(desk.path(root, "runner.json")).catch(() => undefined));
  if (jobs !== undefined) {
    at.set(
      "jobs",
      jobs.length === 0 ? { looked: "none" } : { looked: "found", found: named(jobs) },
    );
  }
  const handed = [
    ...Object.keys(settings.secrets?.env ?? {}),
    ...Object.keys(settings.secrets?.files ?? {}),
  ];
  at.set(
    "secrets",
    handed.length === 0 ? { looked: "none" } : { looked: "found", found: named(handed) },
  );
  return at;
}

/** The names of the jobs a desk's `runner.json` has its runner run; nothing where it does not read. */
function jobsNamed(text: string | undefined): readonly string[] | undefined {
  if (text === undefined) {
    return [];
  }
  try {
    const said: unknown = JSON.parse(text);
    const jobs = (said as { readonly jobs?: unknown } | null)?.jobs;
    return Array.isArray(jobs)
      ? jobs.flatMap((job: unknown) => {
          const name = (job as { readonly name?: unknown } | null)?.name;
          return typeof name === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(name) ? [name] : [];
        })
      : [];
  } catch {
    return undefined;
  }
}

/**
 * What stays behind as the account moves, a line of facts each: what of it is to be said
 * (`leaves`, by `staysBehind`), and where its product works then (`to`). `desk` is the
 * account's own desk where the command stands in it, and left out anywhere else.
 */
export async function lookBehind(input: {
  readonly to: AgentMoveTo;
  readonly leaves: readonly LeftBehind[];
  readonly settings: AgentSettings;
  readonly agent: Pick<RestAgent, "state" | "work">;
  readonly environments: RestAgentEnvironments | undefined;
  readonly desk?: Desk | undefined;
  /** The other consoles the account's own command is signed in at, by host, where it is known here. */
  readonly consoles?: readonly string[] | undefined;
}): Promise<readonly Left[]> {
  const looks = new Map<LeftBehind, Omit<Left, "what">>();
  // The conversation is the product's own at the place left: there is always one to leave.
  looks.set("conversation", { looked: "found" });
  if (input.to === "cloud") {
    const { secrets } = input.settings;
    const handed = [...Object.keys(secrets?.env ?? {}), ...Object.keys(secrets?.files ?? {})];
    looks.set(
      "secrets",
      handed.length === 0 ? { looked: "none" } : { looked: "found", found: named(handed) },
    );
    if (input.consoles !== undefined) {
      looks.set(
        "consoles",
        input.consoles.length === 0
          ? { looked: "none" }
          : { looked: "found", found: named(input.consoles) },
      );
    }
    if (input.desk !== undefined) {
      for (const [what, look] of await deskLooks(input.desk, input.settings)) {
        looks.set(what, look);
      }
    }
  } else {
    const open = input.environments?.items;
    if (open !== undefined) {
      looks.set(
        "environment",
        open.length === 0
          ? { looked: "none" }
          : { looked: "found", found: named(open.map(({ name }) => name)) },
      );
    }
    // Of one that is not heard of nobody knows it: a turn at the product's goes on by itself.
    const state = shownState(input.agent)?.state;
    if (state === "at_work") {
      looks.set("turn", { looked: "found" });
    } else if (state === "free" || state === "stopped") {
      looks.set("turn", { looked: "none" });
    }
  }
  return input.leaves.map((what) => ({
    what,
    ...(looks.get(what) ?? { looked: "not_looked_at" as const }),
  }));
}

/** What each thing that stays is, and what is done about it, for the command's lines. */
export const leftWords = (): Readonly<
  Record<AgentMoveTo, Partial<Record<LeftBehind, { readonly is: string; readonly do: string }>>>
> => ({
  cloud: {
    work: {
      is: "work that is not at the repository's host",
      do: "Commit and push it, and what is of use of a stash: in the cloud the desk is checked out from there.",
    },
    ignored: {
      is: "files git leaves out",
      do: `Commit what the work needs and is no secret. A secret goes into the account's store: ${lineToRun("console secret <name> --set")}.`,
    },
    memory: {
      is: "what the product remembers outside the desk",
      do: "Write what should last into a file of the desk, and push it.",
    },
    product: {
      is: "what was added to the product on the machine: MCP servers, skills and its settings",
      do: "What the work needs of it goes into the desk's own files, where the product reads such, or is added again where it works in the cloud.",
    },
    jobs: {
      is: "jobs its runner runs by itself",
      do: `No runner runs them at the console: a schedule at the repository's host may, and wake the account with ${lineForAnother("console agent wake")}.`,
    },
    browser: {
      is: "what the browser of the machine is signed in at",
      do: "The account signs in again where its product works, with a service's token from its store where there is one.",
    },
    consoles: {
      is: "other consoles it is signed in at",
      do: "Nothing of them wakes it in the cloud, and its command there is signed in at this console alone. Say so to whoever waits for it there, or keep the account on its machine.",
    },
    secrets: {
      is: "secrets handed to a session as variables or files",
      do: `They stay in the account's store. In the cloud the agent reads each itself: ${lineToRun("console secret <name>")}.`,
    },
    conversation: {
      is: "the conversation",
      do: "It begins anew there, or in the session named. What should last of it is written into the desk before.",
    },
  },
  machine: {
    work: {
      is: "work its product's machine holds and did not push",
      do: `Tell the account to commit and push before it moves: ${lineToRun("console agent tell")}.`,
    },
    environment: {
      is: "the environment at the product's page, and its sign-in as the account",
      do: "End the sign-in on the account's page, under Settings, once nothing works there any more.",
    },
    turn: {
      is: "a turn at work",
      do: "The account moves once it is over. To move at once, stop the account first: the turn itself goes on at the product's.",
    },
    conversation: {
      is: "the conversation",
      do: "It begins anew on the machine. What should last of it is written into the desk before.",
    },
  },
});
