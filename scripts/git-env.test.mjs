// What a git started by a script here is given, and that every script gives it: a scratch
// folder's git nothing of its caller's git and no configuration but the folder's own, a
// checkout's git its caller's environment without what names another repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { aCaller, BRANCH } from "./a-callers-git.mjs";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder, ofItsFolder } from "./git-env.mjs";

test("a scratch folder's git is given nothing of git's from its caller, and no place to read a configuration from", () => {
  const given = ofAScratchFolder({
    PATH: "/bin",
    HOME: "/home/someone",
    GIT_DIR: "/a/.git",
    GIT_WORK_TREE: "/a",
    git_index_file: "/a/.git/index",
    GIT_CONFIG_GLOBAL: "/home/someone/other",
    GIT_CONFIG_SYSTEM: "/etc/other",
    GIT_CONFIG_COUNT: "1",
    GIT_AUTHOR_NAME: "Someone",
    XDG_CONFIG_HOME: "/home/someone/.config",
  });
  assert.deepEqual(given, {
    PATH: "/bin",
    HOME: "/home/someone",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    XDG_CONFIG_HOME: "/dev/null",
  });
});

test("a checkout's git is given its caller's environment without what names another repository", () => {
  const places = {
    GIT_DIR: "/a/.git",
    GIT_WORK_TREE: "/a",
    GIT_INDEX_FILE: "/a/.git/index",
    GIT_COMMON_DIR: "/a/.git",
    GIT_OBJECT_DIRECTORY: "/a/.git/objects",
    GIT_ALTERNATE_OBJECT_DIRECTORIES: "/b/.git/objects",
    GIT_NAMESPACE: "other",
    GIT_PREFIX: "docs/",
  };
  // Who a person is to git, and where their configuration is, stay theirs.
  const kept = { PATH: "/bin", GIT_AUTHOR_NAME: "Someone", GIT_CONFIG_GLOBAL: "/home/someone/own" };
  assert.deepEqual(ofItsFolder({ ...kept, ...places }), kept);
});

test("a scratch folder's git reads neither the configuration nor the ignore list of its caller's home", () => {
  const caller = aCaller();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "git-env-")));
  try {
    const git = (...argv) =>
      execFileSync("git", argv, {
        cwd: root,
        env: ofAScratchFolder(caller.environment),
        encoding: "utf8",
      });
    git("init", "--quiet");
    writeFileSync(join(root, "picture.png"), "no text");
    writeFileSync(join(root, "page.md"), "one line\r\nand another\r\n");
    // Neither list of the home hides a file: the one git finds by its place, nor the one the
    // home's configuration names.
    assert.deepEqual(git("ls-files", "--others", "--exclude-standard").trim().split("\n").sort(), [
      "page.md",
      "picture.png",
    ]);
    // No line of configuration is read but the folder's own: not the home's, not the machine's.
    const scopes = git("config", "--list", "--show-scope")
      .trim()
      .split("\n")
      .map((line) => line.split("\t")[0]);
    assert.deepEqual([...new Set(scopes)], ["local"]);
    // So a line end is stored as it was written, and the first branch is not the home's.
    git("add", "--all");
    assert.match(git("ls-files", "--eol", "page.md"), /^i\/crlf\s+w\/crlf\s/);
    assert.notEqual(git("symbolic-ref", "--short", "HEAD").trim(), BRANCH);
  } finally {
    rmSync(root, { recursive: true, force: true });
    caller.remove();
  }
});
