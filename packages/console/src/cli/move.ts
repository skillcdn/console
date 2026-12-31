import { dirname } from "node:path";
import { type AgentMoveTo, MAX_MOVE_LINE_LENGTH } from "../agent-move.js";
import { repositoryPasted } from "../cloud-place.js";
import { firstOf, withoutForbiddenCodePoints } from "../text.js";
import type { SetupMachine } from "./setup-machine.js";
import { lineToRun } from "./to-run.js";

// What an account that moves has to get ready, as `console agent move me --prepare` finds it
// (ADR-0392, docs/specs/cli/agent-accounts.md): looked for at its desk, wherever in it the
// command stands, and said as not looked at where a look did not reach all of it: "none" is said
// of what was looked through alone. Files are counted and named, and none is read.

/**
 * What an account gets ready, in the order it is said: a repository its desk is pushed to
 * (`repository`), work that is at no remote (`work`), files git leaves out (`ignored`), the
 * product's memory outside the desk (`memory`), what was added to the product on the machine
 * (`product`), and the jobs its runner runs (`jobs`). In the cloud the last two are the place's
 * and not the account's: its setup script brings them anew, and no job is run there.
 */
const PREPARED = {
  cloud: ["repository", "work", "ignored", "memory", "product", "jobs"],
  machine: ["work", "ignored", "memory"],
} as const satisfies Record<AgentMoveTo, readonly string[]>;
export type Prepared = (typeof PREPARED)[AgentMoveTo][number];

/** How one thing stands: there is some, there is none, or nobody looked from here. */
export type Looked = "found" | "none" | "not_looked_at";
export interface Left {
  readonly what: Prepared;
  readonly looked: Looked;
  /** What was found, in a few words. */
  readonly found?: string | undefined;
  /** What of it was not looked at, by name, where that is known. */
  readonly missed?: string | undefined;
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

/** As much of git's words as is read, which is their end: the first line of so many is cut. */
const MOST_READ = 1024 * 1024;

/** The runner's own files under `work/`, which are of its machine and go with nothing. */
const RUNNERS_OWN = /^work\/(?:runner[-.]|inbox\/|downloads\/|update-|logs?\/)/;

/** The most folders that are looked into for a checkout, those a checkout leaves out among them. */
const MOST_FOLDERS = 5000;
/** How many folders one holds before those are looked into after all others: so many were made by a program. */
const MANY = 100;
/** What a program puts there by the thousand, and no checkout of anybody's is in. */
const NOBODYS = new Set(["node_modules", "site-packages", ".git"]);
/** What a program marks a cache with, all of which it makes again. */
const CACHE = "CACHEDIR.TAG";
/**
 * What tells an environment of Python, which some programs mark as a cache too: a package its
 * account works on is cloned into it, and a project may lie around it.
 */
const ENVIRONMENT = "pyvenv.cfg";
/** What git leaves out of a checkout and a package manager puts back: nothing is lost with it. */
const PUT_BACK = /(?:^|\/)node_modules\/$/;

type Looks = Pick<
  SetupMachine,
  "run" | "read" | "exists" | "holds" | "list" | "real" | "path" | "home"
>;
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

/** A folder to look into: what it is called in the answer, with its slash, and where it is, every link followed. */
interface Folder {
  readonly name: string;
  readonly at: string;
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

/** What git writes for a character in a path it quotes, but for one it writes by its number. */
const QUOTED: Readonly<Record<string, string>> = {
  a: "\u0007",
  b: "\b",
  t: "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
};
/** A path as it is on the disk: git writes one with a quote, a backslash or a control character in quotes. */
const unquoted = (path: string): string =>
  path.startsWith('"') && path.endsWith('"')
    ? path
        .slice(1, -1)
        .replace(/\\([0-7]{3}|.)/g, (_, by: string) =>
          by.length === 3 ? String.fromCharCode(Number.parseInt(by, 8)) : (QUOTED[by] ?? by),
        )
    : path;

/** The paths it answers, from the folder asked: git says them from the top of its checkout. */
const leftOutOf = (lines: readonly string[], within: string): readonly string[] =>
  lines
    .filter((line) => line.startsWith("!! "))
    .map((line) => unquoted(line.slice("!! ".length)))
    .map((path) => (path.startsWith(within) ? path.slice(within.length) : path));

/** The submodules `git submodule status` names, each by its folder from the one asked: a letter, the commit it stands at, the folder, and a name git finds for that commit. */
const submodulesIn = (lines: readonly string[]): readonly string[] =>
  lines.flatMap((line) => /^.?[0-9a-f]{40,64} (.+?)(?: \([^()]*\))?$/.exec(line)?.[1] ?? []);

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

/** Where the two products take what is added to them on a machine, by its names: under the home directory, a folder each. */
const ADDED = [
  ".claude/skills",
  ".claude/agents",
  ".claude/commands",
  ".codex/skills",
  ".codex/prompts",
];

/** The repository at its host a desk is pushed to, as a product checks it out from there; nothing where it has none, or one elsewhere. */
export async function repositoryOfDesk({ machine, root }: Desk): Promise<string | undefined> {
  const ran = await machine
    .run("git", ["-C", root, "config", "--get", "remote.origin.url"])
    .catch(() => undefined);
  // Whatever an address carries of a sign-in is left out of it before anything reads it.
  return repositoryPasted((ran?.out ?? "").trim().replace(/^(https?:\/\/)[^@/\s]*@/i, "$1"));
}

/** What a desk and its machine hold that would not come along. */
async function deskLooks({
  machine: desk,
  root,
}: Desk): Promise<ReadonlyMap<Prepared, Omit<Left, "what">>> {
  const at = new Map<Prepared, Omit<Left, "what">>();
  /** What git answers in a folder: the desk's, that of a checkout in it, or a worktree's. */
  const git = async (folder: string, ...args: readonly string[]): Promise<Lines | undefined> => {
    const ran = await desk
      // No program of a checkout's own configuration is run for a look at it.
      .run("git", ["-c", "core.fsmonitor=false", "-C", folder, ...args], {
        env: { GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
        most: MOST_READ,
      })
      .catch(() => undefined);
    if (ran === undefined || ran.code !== 0) {
      return undefined;
    }
    const whole = ran.out.length < MOST_READ;
    return {
      lines: ran.out
        .split("\n")
        .slice(whole ? 0 : 1)
        .filter((line) => line.trim().length > 0),
      whole,
    };
  };
  const none: Lines = { lines: [], whole: true };
  type Ask = (...args: readonly string[]) => Promise<Lines | undefined>;
  /** What was found that is at no remote, in a few words; nothing where git did not answer of it. */
  const inWords = (
    ...of: readonly (readonly [Lines | undefined, one: string, more: string])[]
  ): string | undefined => {
    const said: string[] = [];
    for (const [lines, one, more] of of) {
      if (lines === undefined) {
        return undefined;
      }
      const some = counted(lines, one, more);
      said.push(...(some === undefined ? [] : [some]));
    }
    return said.join(", ");
  };
  const FILES = ["file not committed", "files not committed"] as const;
  const COMMITS = ["commit not pushed", "commits not pushed"] as const;
  /**
   * What is said beside them of a clone that follows one branch of its remote alone: git notes
   * nothing of another it pushes, until it is told of them all.
   */
  const oneBranch = async (ask: Ask, name: string): Promise<string> => {
    const lines = (await ask("config", "--get-regexp", "^remote\\..*\\.fetch$"))?.lines ?? [];
    const follows = lines.flatMap((line) => {
      const [, remote, what] = /^remote\.(.+)\.fetch (.+)$/.exec(line) ?? [];
      return remote === undefined || what === undefined
        ? []
        : [{ remote, all: what.includes("*") }];
    });
    const one = follows.find(({ remote }) =>
      follows.every((other) => other.remote !== remote || !other.all),
    )?.remote;
    // A line to run is made of plain words alone: what a folder or a remote is called is anybody's.
    const plain = (word: string): boolean => /^[\w./][\w./:+@-]*$/.test(word);
    if (one === undefined || !plain(one)) {
      return "";
    }
    const at = name === "" ? "" : plain(name) ? ` -C ${name}` : undefined;
    return ` (your clone follows one branch: ${at === undefined ? "in that folder, " : ""}git${at ?? ""} fetch ${one} "+refs/heads/*:refs/remotes/${one}/*" tells it of what you pushed)`;
  };
  /** What a repository holds that is at no remote of its: its files here, where it has some, and every branch, stash and tag. */
  const notPushed = async (ask: Ask, name: string, files: boolean): Promise<string | undefined> => {
    // What is checked out counts beside the branches, but in one that has no commit yet.
    const begun = await ask("rev-parse", "--quiet", "--verify", "HEAD");
    const known = ["--branches", ...(begun === undefined ? [] : ["HEAD"])];
    // The end of it says that no word of it is a file: a repository with none beside it has one called HEAD.
    const commits = (...of: readonly string[]) =>
      ask("log", ...of, "--remotes", "--format=%h", "--");
    const under = ["--tags", "--not", ...known];
    let tagged = await commits(...under);
    if (tagged !== undefined && tagged.lines.length > 0) {
      // A tag says nothing of where it came from. What somebody else committed came from a remote.
      const [who = ""] = (await ask("var", "GIT_COMMITTER_IDENT"))?.lines ?? [];
      const [address] = /<[^<>]+>/.exec(who) ?? [];
      const by = address === undefined ? [] : ["--fixed-strings", `--committer=${address}`];
      tagged = await commits(...by, ...under);
    }
    const own = await commits(...known, "--not");
    const how = own === undefined || own.lines.length === 0 ? "" : await oneBranch(ask, name);
    return inWords(
      [files ? await ask(...NOT_COMMITTED) : none, ...FILES],
      [own, `${COMMITS[0]}${how}`, `${COMMITS[1]}${how}`],
      [tagged, "commit under a tag alone", "commits under a tag alone"],
      [await ask("stash", "list", "--format=%h"), "stash", "stashes"],
    );
  };
  /**
   * What another worktree of a repository holds that the repository was not asked for: its files,
   * and the commits it stands at that are on no branch.
   */
  const apart = async (ask: Ask, tree: Tree, here: boolean): Promise<string | undefined> =>
    inWords(
      [here ? await git(tree.at, ...NOT_COMMITTED) : none, ...FILES],
      [
        tree.head === undefined
          ? none
          : await ask("log", tree.head, "--not", "--branches", "--remotes", "--format=%h"),
        ...COMMITS,
      ],
    );
  /** What was not looked at, by name: a look that did not reach all of it is never said to have found nothing. */
  const missed = new Set<string>();
  const look = (found: string): Omit<Left, "what"> => ({
    looked: found !== "" ? "found" : missed.size === 0 ? "none" : "not_looked_at",
    ...(found === "" ? {} : { found }),
    ...(missed.size === 0 ? {} : { missed: named([...missed]) }),
  });
  const miss = (name: string): unknown => missed.add(name === "" ? "the desk itself" : name);

  // The projects the account works on are checkouts of their own, which git says nothing of at
  // the desk; and a checkout, the desk among them, says nothing of a worktree or a clone in a
  // folder it leaves out, of a submodule its commit alone, and of one that was taken out nothing.
  // Each is looked for and asked, once.
  const itself = desk.path(desk.real(root) ?? root, ".");
  const [top] = (await git(itself, "rev-parse", "--show-toplevel"))?.lines ?? [];
  const nameOf = (folder: string): string =>
    folder.startsWith(`${top}/`) ? `${folder.slice(`${top}/`.length)}/` : `${folder}/`;
  /** What git is asked of, the desk first; and the repositories with no files beside them, which come last: a checkout may be of one. */
  const checkouts: Folder[] = [];
  const repositories: Folder[] = [];
  // A desk that is no repository, or that git does not answer of.
  if (top === undefined) {
    miss("");
  } else {
    checkouts.push({ name: "", at: itself });
  }
  const folderAt = (name: string, path: string): Folder => ({ name, at: desk.real(path) ?? path });
  /** Whether git is asked of a folder: what is in it is then git's to say. */
  const isAsked = async (folder: Folder): Promise<boolean> => {
    const has = (name: string) => desk.exists(desk.path(folder.at, name));
    if (await has(".git")) {
      checkouts.push(folder);
      return true;
    }
    if ((await has("HEAD")) && (await has("objects")) && (await has("refs"))) {
      repositories.push(folder);
      return true;
    }
    return false;
  };
  /** What is in the desk's `work/` itself, but for what git is asked of. */
  const inWork: string[] = [];
  /** Folders that are looked into after all others: where links lead to, and what is one of very many. */
  const later: Folder[] = [];
  const walked = new Set<string>();
  /** Looks through folders for checkouts, however deep, each once by where it is; one count for the whole look. */
  const walk = async (folders: Folder[]): Promise<void> => {
    for (const { name, at: folder } of folders) {
      if (walked.has(folder)) {
        continue;
      }
      if (walked.size === MOST_FOLDERS) {
        miss(`${name} and what comes after the first ${MOST_FOLDERS} folders`);
        later.length = 0;
        break;
      }
      walked.add(folder);
      const held = await desk.list(folder);
      if (held === undefined) {
        miss(name);
        continue;
      }
      const has = (mark: string) => held.some((one) => one.name === mark);
      if (has(CACHE) && !has(ENVIRONMENT)) {
        continue;
      }
      const inner: Folder[] = [];
      for (const { name: its, is, toFolder } of held) {
        const path = desk.path(folder, its);
        const one =
          is === "link" ? folderAt(`${name}${its}/`, path) : { name: `${name}${its}/`, at: path };
        const taken = is !== "file" && (await isAsked(one));
        if (name === "work/" && !taken) {
          inWork.push(is === "folder" ? one.name : `${name}${its}`);
        }
        if (!taken && !NOBODYS.has(its) && (is === "folder" || toFolder === true)) {
          (is === "folder" ? inner : later).push(one);
        }
      }
      (inner.length > MANY ? later : folders).push(...inner);
    }
    folders.length = 0;
  };
  const work = folderAt("work/", desk.path(root, "work"));
  if ((await desk.exists(work.at)) && !(await isAsked(work))) {
    await walk([work]);
  }
  const found: string[] = [];
  const files: string[] = [];
  /** What git leaves out of a folder that is asked, named for the answer, and the checkouts in it that git says nothing of. */
  const beside = async (folder: string, name: string, within: string): Promise<void> => {
    const ignored = await git(folder, ...LEFT_OUT);
    const submodules = await git(folder, "submodule", "status");
    if (ignored?.whole !== true || submodules?.whole !== true) {
      miss(name);
    }
    for (const path of submodulesIn(submodules?.lines ?? [])) {
      // One that was never fetched here holds nothing.
      if (await desk.exists(desk.path(folder, path, ".git"))) {
        checkouts.push(folderAt(`${name}${path}/`, desk.path(folder, path)));
      }
    }
    const folders: Folder[] = [];
    for (const file of leftOutOf(ignored?.lines ?? [], within)) {
      // A folder git leaves out whole is one line, the desk's `work/` among them: that one is
      // said by what is in it.
      if (name === "" && file === "work/") {
        files.push(...inWork.filter((other) => !RUNNERS_OWN.test(other)));
      } else if (!PUT_BACK.test(file)) {
        files.push(`${name}${file}`);
        const path = desk.path(folder, file);
        const one = folderAt(`${name}${file.replace(/\/$/, "")}/`, path);
        if (file.endsWith("/")) {
          if (!(await isAsked(one))) {
            folders.push(one);
          }
        } else if (one.at !== path && (await desk.list(one.at)) !== undefined) {
          later.push(one);
        }
      }
    }
    await walk(folders);
  };
  const say = (name: string, held: string | undefined): void => {
    if (held === undefined) {
      miss(name);
    } else if (held !== "") {
      found.push(name === "" ? held : `${name}: ${held}`);
    }
  };
  /** Goes through where git keeps the repositories of a folder's submodules, one that was taken out among them: each worktree has its own. */
  const takenOut = async (kept: string | undefined): Promise<void> => {
    const modules = `${kept}/modules`;
    if (kept !== undefined && (await desk.exists(modules))) {
      await walk([folderAt(nameOf(modules), modules)]);
    }
  };
  const asked = new Set<string>();
  for (;;) {
    const checkout = checkouts.shift();
    const next = checkout ?? repositories.shift();
    if (next === undefined) {
      if (later.length === 0) {
        break;
      }
      await walk(later);
      continue;
    }
    const { name, at: folder } = next;
    // One with no files is asked as what it is: git looks for no checkout around it, nor for the
    // one it was of.
    const alone = checkout === undefined ? ["--git-dir=.", "--work-tree=."] : [];
    const ask: Ask = (...args) => git(folder, ...alone, ...args);
    // A submodule's own folder is listed among its worktrees as where its repository is kept.
    const [own, kept = own, within] =
      (
        await ask(
          "rev-parse",
          ...(checkout === undefined ? [] : ["--show-toplevel"]),
          "--absolute-git-dir",
          "--show-prefix",
        )
      )?.lines ?? [];
    const listed = await ask("worktree", "list", "--porcelain");
    // A folder git reads as one inside another checkout is no checkout it can say anything of.
    if (
      own === undefined ||
      kept === undefined ||
      listed === undefined ||
      (within !== undefined && name !== "")
    ) {
      miss(name);
      continue;
    }
    if (asked.has(own) || asked.has(kept)) {
      continue;
    }
    asked.add(own).add(kept);
    say(name, await notPushed(ask, name, checkout !== undefined));
    if (!listed.whole) {
      miss(name);
    }
    if (checkout !== undefined) {
      await beside(folder, name, within ?? "");
    }
    for (const tree of treesIn(listed.lines)) {
      if (asked.has(tree.at)) {
        continue;
      }
      asked.add(tree.at);
      // Its branches are the checkout's, asked by now.
      if (tree.bare === true) {
        continue;
      }
      const here = await desk.exists(tree.at);
      // One that is not there may hold files yet, unless it is gone for good.
      if (!here && tree.prunable !== true) {
        miss(nameOf(tree.at));
      }
      say(nameOf(tree.at), await apart(ask, tree, here));
      if (here) {
        await beside(tree.at, nameOf(tree.at), "");
        await takenOut((await git(tree.at, "rev-parse", "--absolute-git-dir"))?.lines[0]);
      }
    }
    await takenOut(kept);
  }
  at.set("work", look(found.join("; ")));
  // A file alone says more than a folder a build may have made: those first.
  const folders = files.filter((file) => file.endsWith("/"));
  at.set("ignored", look(named([...files.filter((file) => !file.endsWith("/")), ...folders])));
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
  const added: string[] = [];
  for (const folder of ADDED) {
    for (const { name } of (await desk.list(desk.path(desk.home, folder))) ?? []) {
      // What a product puts there of its own is hidden.
      if (!name.startsWith(".")) {
        added.push(`~/${folder}/${name}`);
      }
    }
  }
  if (added.length > 0) {
    // Its MCP servers and settings stand in files that hold sign-ins too: none is opened, and so
    // that there is nothing is never said.
    at.set("product", { looked: "found", found: named(added) });
  }
  at.set("repository", {
    looked: (await repositoryOfDesk({ machine: desk, root })) === undefined ? "found" : "none",
  });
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

/** What an account that moves there has to see to at its desk, each with what was found of it. */
export async function toPrepare(to: AgentMoveTo, desk: Desk): Promise<readonly Left[]> {
  const looks = await deskLooks(desk);
  // A file may be called what no line of the console's may hold: what does not show is left out.
  const shown = (text: string): string => withoutForbiddenCodePoints(text, "line");
  return PREPARED[to].map((what) => {
    const { looked, found, missed } = looks.get(what) ?? { looked: "not_looked_at" as const };
    return {
      what,
      looked,
      ...(found === undefined ? {} : { found: shown(found) }),
      ...(missed === undefined ? {} : { missed: shown(missed) }),
    };
  });
}

/** What each of them is and what the account does about it, and what is said of it where it lies there still. */
const prepareWords = (): Readonly<
  Record<Prepared, { readonly is: string; readonly do: string; readonly still?: string }>
> => ({
  repository: {
    is: "your desk has no repository at GitHub, and your product checks it out from there",
    do: "Make a private one and push the desk to it, or ask for one.",
  },
  work: {
    is: "work that is at no remote",
    do: "Commit and push it, what is not finished on a branch of its own; what is of use of a stash too.",
  },
  ignored: {
    is: "files git leaves out",
    do: `A secret goes into your store (${lineToRun("console secret <name> --set")}), notes into the desk, what is large or odd to where you judge right. What can be made again stays.`,
    still: "files git leaves out",
  },
  memory: {
    is: "what your product remembers outside the desk",
    do: "Write what should last into a file of the desk, and push it.",
    still: "what its product remembers",
  },
  product: {
    is: "what was added to your product here",
    do: "What your work needs of it goes into the desk's own files, where your product reads such, and is pushed. Its MCP servers and settings nothing looked at: look yourself.",
    still: "what was added to its product",
  },
  jobs: {
    is: "jobs your runner runs",
    do: `None runs there. Have each come again as a wake: ${lineToRun('console agent wake me "<what to do>" --every <rhythm> --at <HH:MM> --key <name>')}.`,
    still: "jobs its runner ran",
  },
});

/** Each of them as a line for the account; nothing of what there is none of. */
export function prepareLines(left: readonly Left[]): readonly string[] {
  const words = prepareWords();
  return left
    .filter(({ looked }) => looked !== "none")
    .map(({ what, looked, found, missed }) => {
      const how = [
        ...(found === undefined ? [] : [found]),
        ...(missed !== undefined
          ? [`not looked at: ${missed}`]
          : looked === "not_looked_at"
            ? ["not looked at"]
            : []),
      ].join("; ");
      return `- ${words[what].is}${how === "" ? "" : ` (${how})`}. ${words[what].do}`;
    });
}

/** A line of the command's own, no longer than the console takes, and never cut within a character. */
export const lineOf = (text: string): string => {
  const more = " and more";
  return text.length <= MAX_MOVE_LINE_LENGTH
    ? text
    : `${firstOf(text, MAX_MOVE_LINE_LENGTH - more.length)}${more}`;
};

/** What those lines begin with: what was found, the work that is at no remote, and what was not looked at. */
export const STILL_THERE = ["Still there: ", "At no remote: ", "Not looked at: "] as const;

/**
 * What lies where it lay as the account says that it is ready, a line for what was found, one for
 * its work that is at no remote and one for what was not looked at, which count as something that
 * stays: `undefined` for a look at nothing, in no desk.
 */
export function stillThere(left: readonly Left[] | undefined): readonly string[] {
  const words = prepareWords();
  const found = (left ?? []).flatMap(({ what, looked, found: some }) => {
    const { still } = words[what];
    return looked === "found" && some !== undefined && still !== undefined
      ? [`${still} (${some})`]
      : [];
  });
  const work = left?.find(({ what }) => what === "work");
  const of = [
    found.length === 0 ? undefined : found.join("; "),
    work?.found,
    left === undefined ? "its whole desk" : work?.missed,
  ];
  return STILL_THERE.flatMap((begins, at) =>
    of[at] === undefined ? [] : [lineOf(`${begins}${of[at]}`)],
  );
}

/** Why an account is not ready yet by a look at its work: some is at no remote, or not all of it was looked at. Nothing where it is. */
export function notReady(left: readonly Left[] | undefined): string | undefined {
  if (left === undefined) {
    return "this folder is in no desk, and nothing was looked at. Run it in the desk, the folder your runner is started in; or say --anyway, and that nobody looked is named among what stays.";
  }
  const work = left.find(({ what }) => what === "work");
  return (
    [
      ...(work?.found === undefined
        ? []
        : [
            `work is at no remote (${work.found}). Push it, or say --anyway, and it stays behind and is named so.`,
          ]),
      ...(work?.missed === undefined
        ? []
        : [
            `not looked at: ${work.missed}. Look there yourself, then say --anyway: that is named among what stays.`,
          ]),
    ].join(" Also ") || undefined
  );
}
