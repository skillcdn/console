// What a git started by a script here is given, and that every script gives it: a scratch
// folder's git nothing of its caller's git and no configuration but the folder's own, a
// checkout's git its caller's environment without what names another repository.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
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
import { test } from "node:test";
import { fileURLToPath } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { aCaller, BRANCH } from "./a-callers-git.mjs";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder, ofItsFolder } from "./git-env.mjs";

const SCRIPTS = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(SCRIPTS, "..");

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

test("a check that lists the checkout's files reads the checkout it is in, whatever repository a caller's git names", () => {
  // Each lists what git tracks and would track, and reads those files: under a hook it reads
  // the same ones, and says the same, as when a person runs it. The two that read every page
  // are asked for the part of their work that is quick, which begins with the same list.
  const caller = aCaller();
  try {
    for (const [check, ...asked] of [
      ["check-agent-files.mjs"],
      ["check-decisions.mjs", "--next"],
      ["check-doc-lines.mjs", "docs/agreement/gotchas.md"],
      ["check-test-mocks.mjs"],
    ]) {
      const run = (env) =>
        spawnSync(process.execPath, [join(SCRIPTS, check), ...asked], {
          cwd: ROOT,
          env,
          encoding: "utf8",
        });
      const alone = run(ofItsFolder());
      // One that fails for the checkout's own sake says nothing here: it is mended first.
      assert.equal(alone.status, 0, `${check} fails with no caller:\n${alone.stderr}`);
      const under = run(caller.environment);
      assert.equal(under.status, 0, `${check} under a caller's git:\n${under.stderr}`);
      assert.equal(under.stdout, alone.stdout, check);
    }
  } finally {
    caller.remove();
  }
});

/** A call from its opening bracket to the one that closes it, a bracket in a quoted text not counted. */
function callAt(text, open) {
  let depth = 0;
  let quote = "";
  for (let at = open; at < text.length; at += 1) {
    const character = text[at];
    if (quote !== "") {
      if (character === "\\") at += 1;
      else if (character === quote) quote = "";
    } else if (character === '"' || character === "'" || character === "`") {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(open, at + 1);
    }
  }
  return text.slice(open);
}

test("no script here hands a git it starts its own environment", () => {
  // The rule git-env.mjs states, read off every script and every test beside it: each start of
  // git names its environment by one of the two functions, or by what a test made of one.
  const starts = /\b(?:execFileSync|execFile|spawnSync|spawn)\(\s*"git"/g;
  let read = 0;
  for (const file of readdirSync(SCRIPTS).filter((name) => name.endsWith(".mjs"))) {
    const source = readFileSync(join(SCRIPTS, file), "utf8");
    for (const start of source.matchAll(starts)) {
      read += 1;
      const call = callAt(source, start.index + start[0].indexOf("("));
      assert.match(
        call,
        /\benv: (?:ofItsFolder\(|ofAScratchFolder\(|SCRATCH\b)/,
        `${file}: ${call.slice(0, 80)}`,
      );
    }
  }
  // The checks that list files, the packer, and the tests' own gits: none is passed over.
  assert.ok(read >= 11, `${read} starts of git were read`);
});
