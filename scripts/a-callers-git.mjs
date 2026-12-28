// A caller of the scripts, for their tests. git hands a hook, and a command a rebase runs, its
// repository through the environment, and it reads a person's configuration and ignore list from
// their home. A test that asks what a script does under such a caller makes one here: a
// repository and a home in a folder of their own, and the environment a program that caller's
// git starts is given.
import { execFileSync } from "node:child_process";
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
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder } from "./git-env.mjs";

/** What both ignore lists of the caller's home name: a file no test may lose to either. */
export const IGNORED = "*.png";
/** The first branch the caller's configuration asks for, which a scratch folder's is not. */
export const BRANCH = "elsewhere";

/**
 * A caller: a repository with one file tracked and one not, and a home whose ignore list git
 * finds by its place (`.config/git/ignore`) and whose configuration names another, turns line
 * ends and names the first branch. Its environment is this process's, with that home and that
 * repository in it and nothing else of git's.
 */
export function aCaller() {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "a-callers-git-")));
  const root = join(folder, "repository");
  const home = join(folder, "home");
  const git = (...argv) =>
    execFileSync("git", argv, { cwd: root, env: ofAScratchFolder(), encoding: "utf8" });
  try {
    mkdirSync(root);
    mkdirSync(join(home, ".config/git"), { recursive: true });
    writeFileSync(join(home, ".config/git/ignore"), `${IGNORED}\n`);
    writeFileSync(join(home, "ignored"), `${IGNORED}\n`);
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
  for (const [name, value] of Object.entries(process.env)) {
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
