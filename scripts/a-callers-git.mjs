// A caller of the scripts, for their tests. git hands a hook, and a command a rebase runs, its
// repository through the environment, and it reads a person's configuration and ignore list from
// their home. A test that asks what a script does under such a caller makes one here: a
// repository and a home in a folder of their own, and the environment a program that caller's
// git starts is given. What the person who runs the tests has git leave out of a checkout, the
// invented home leaves out too: a test under it reads the checkout that person's own run reads.
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder, ofItsFolder } from "./git-env.mjs";

/** The checkout these scripts are in: where a person's git is asked which list it reads. */
const CHECKOUT = fileURLToPath(new URL("..", import.meta.url));

/** What both ignore lists of the caller's home name: a file no test may lose to either. */
export const IGNORED = "*.png";
/** The first branch the caller's configuration asks for, which a scratch folder's is not. */
export const BRANCH = "elsewhere";

/**
 * A person's own ignore list, as their git finds it: the file their configuration names, or
 * else `git/ignore` in the place of their configuration. Empty where there is none to read.
 */
function ignoredBy(person) {
  const named = spawnSync("git", ["config", "--type=path", "--get", "core.excludesFile"], {
    cwd: CHECKOUT,
    env: ofItsFolder(person),
    encoding: "utf8",
  });
  const home = person.HOME || person.USERPROFILE;
  const place = person.XDG_CONFIG_HOME || (home ? join(home, ".config") : undefined);
  const file =
    named.status === 0 ? named.stdout.replace(/\r?\n$/, "") : place && join(place, "git/ignore");
  try {
    return file ? readFileSync(file, "utf8") : "";
  } catch {
    return "";
  }
}

/**
 * A caller: a repository with one file tracked and one not, and a home whose ignore list git
 * finds by its place (`.config/git/ignore`) and whose configuration names another, turns line
 * ends and names the first branch. Both lists begin with the list of the person whose
 * environment it is given, this process's unless a test names another: under the invented home
 * theirs would be read no longer, and a file it hides would be one more file of the checkout.
 * Theirs is first because git passes over a byte order mark at the head of a list alone.
 * The caller's environment is that person's, with the home and the repository in it and
 * nothing else of git's.
 */
export function aCaller(person = process.env) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "a-callers-git-")));
  const root = join(folder, "repository");
  const home = join(folder, "home");
  const git = (...argv) =>
    execFileSync("git", argv, { cwd: root, env: ofAScratchFolder(), encoding: "utf8" });
  try {
    mkdirSync(root);
    mkdirSync(join(home, ".config/git"), { recursive: true });
    const ignored = `${ignoredBy(person)}\n${IGNORED}\n`;
    writeFileSync(join(home, ".config/git/ignore"), ignored);
    writeFileSync(join(home, "ignored"), ignored);
    writeFileSync(
      join(home, ".gitconfig"),
      [
        "[core]",
        `\texcludesFile = ${join(home, "ignored").replaceAll("\\", "/")}`,
        "\tautocrlf = true",
        "[init]",
        `\tdefaultBranch = ${BRANCH}`,
        // The checkout under test is read under this home too, whoever its folder belongs to.
        "[safe]",
        "\tdirectory = *",
        "",
      ].join("\n"),
    );
    git("init", "--quiet");
    writeFileSync(join(root, "tracked.md"), "a page\n");
    git("add", "tracked.md");
    writeFileSync(join(root, "untracked.md"), "another\n");
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  const environment = {};
  for (const [name, value] of Object.entries(person)) {
    // Neither the run of tests this one is part of, nor a place that would stand in for the home.
    const left = name === "NODE_TEST_CONTEXT" || name === "XDG_CONFIG_HOME";
    if (!left && !name.toUpperCase().startsWith("GIT_")) environment[name] = value;
  }
  return {
    root,
    home,
    environment: {
      ...environment,
      HOME: home,
      USERPROFILE: home,
      GIT_DIR: join(root, ".git"),
      GIT_WORK_TREE: root,
      GIT_INDEX_FILE: join(root, ".git/index"),
    },
    /** What the caller has now: its index, its repository's configuration, its files, its home's. */
    held: () => ({
      index: git("ls-files", "--stage"),
      configuration: readFileSync(join(root, ".git/config"), "utf8"),
      files: readdirSync(root).sort(),
      home: readdirSync(home, { recursive: true }).sort(),
    }),
    remove: () => rmSync(folder, { recursive: true, force: true }),
  };
}
