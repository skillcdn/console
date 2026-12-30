// What a git started by a script here is given, and that every script gives it: a scratch
// folder's git nothing of its caller's git and no configuration but the folder's own, a
// checkout's git its caller's environment without what names another repository.
import assert from "node:assert/strict";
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
import { test } from "node:test";
import { fileURLToPath } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { aCaller, BRANCH, IGNORED } from "./a-callers-git.mjs";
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
    HOME: SCRIPTS,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    XDG_CONFIG_HOME: "/dev/null",
  });
  // The folder that stands for a home has nothing in it that git would read of one.
  assert.deepEqual(
    readdirSync(given.HOME).filter((name) => name.startsWith(".")),
    [],
  );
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

test("a caller's home keeps the ignore list of whoever runs the tests, wherever their git finds it", () => {
  // What a person has git leave out of every checkout, the swap file of an editor say, is in no
  // list of the checkout itself. Were it read no longer under the invented home, a file it hides
  // would be one more file there, and a check that lists files would say another thing under a
  // caller than it says to that person: a test that compares the two would fail for them alone.
  const HIDDEN = "scratch.*";
  // Some editors and shells begin a file they write with a byte order mark, which git passes over.
  const MARKED = `${String.fromCodePoint(0xfeff)}${HIDDEN}`;
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "git-env-person-")));
  try {
    // A checkout with two tests of the package not committed yet, one of them hidden by the list.
    const checkout = join(folder, "checkout");
    mkdirSync(join(checkout, "packages/console/src"), { recursive: true });
    execFileSync("git", ["init", "--quiet"], { cwd: checkout, env: ofAScratchFolder() });
    writeFileSync(join(checkout, "packages/console/src/kept.test.ts"), "// a test\n");
    writeFileSync(join(checkout, "packages/console/src/scratch.test.ts"), "// a person's own\n");
    const mocks = (env) =>
      spawnSync(process.execPath, [join(SCRIPTS, "check-test-mocks.mjs")], {
        cwd: checkout,
        env,
        encoding: "utf8",
      });
    /** Each makes the list in a home, and gives what the person's environment holds for it. */
    const places = {
      "by its place in their home": (home) => {
        mkdirSync(join(home, ".config/git"), { recursive: true });
        writeFileSync(join(home, ".config/git/ignore"), `${MARKED}\n`);
        return {};
      },
      "by its place where their configuration is kept": (home) => {
        mkdirSync(join(home, "kept/git"), { recursive: true });
        writeFileSync(join(home, "kept/git/ignore"), `${HIDDEN}\n`);
        return { XDG_CONFIG_HOME: join(home, "kept") };
      },
      "named by their configuration, from their home": (home) => {
        writeFileSync(join(home, "own-list"), `${HIDDEN}\n`);
        writeFileSync(join(home, ".gitconfig"), "[core]\n\texcludesFile = ~/own-list\n");
        return {};
      },
    };
    for (const [found, make] of Object.entries(places)) {
      const home = join(folder, `home-${Object.keys(places).indexOf(found)}`);
      mkdirSync(home);
      // A person: this process's environment with that home, and nothing of git's but the list.
      const person = { THEIRS: "kept" };
      for (const [name, value] of Object.entries(process.env)) {
        const left = name === "NODE_TEST_CONTEXT" || name === "XDG_CONFIG_HOME";
        if (!left && !name.toUpperCase().startsWith("GIT_")) person[name] = value;
      }
      Object.assign(person, { HOME: home, USERPROFILE: home }, make(home));
      const caller = aCaller(person);
      try {
        const alone = mocks(person);
        assert.match(alone.stdout, /^test mocks: 1 files /, `${found}:\n${alone.stderr}`);
        const under = mocks(caller.environment);
        assert.equal(under.stdout, alone.stdout, `${found}, under a caller`);
        // Both lists of the caller's home hold it, before what they name themselves.
        for (const list of [".config/git/ignore", "ignored"]) {
          const lines = readFileSync(join(caller.home, list), "utf8").split("\n").filter(Boolean);
          assert.equal(lines.length, 2, `${found}, ${list}`);
          assert.ok(lines[0].endsWith(HIDDEN), `${found}, ${list}: ${lines[0]}`);
          assert.equal(lines[1], IGNORED, `${found}, ${list}`);
        }
        // And the rest of the caller's environment is that person's.
        assert.equal(caller.environment.THEIRS, "kept");
      } finally {
        caller.remove();
      }
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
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

/**
 * Each call in a source that starts git: a function of node:child_process by its own name, whose
 * program is git by its name in any quotes, or that hands a shell a line that begins with git.
 * The `exec` of a regular expression, which stands behind a dot, starts nothing.
 */
function startsOfGit(source) {
  const programs = /(?:(?<!\.)\bexec|\b(?:execSync|execFileSync|execFile|spawnSync|spawn))\(/g;
  return [...source.matchAll(programs)]
    .map((start) => callAt(source, start.index + start[0].length - 1))
    .filter((call) => /^\(\s*["'`]git\b/.test(call) || /["'`]git\s/.test(call));
}

test("a start of git is told from the exec of a regular expression, and from another program's", () => {
  // The name and its bracket are put together here, so that this file starts none of these.
  const call = (name, given) => `const said = ${name}${"("}${given});\n`;
  for (const start of [
    call("execFileSync", '"git", ["status"]'),
    call("execSync", '"git status"'),
    call("exec", "'git status'"),
    call("spawnSync", '"sh", ["-c", "git status"]'),
    call("child.spawn", '"git", ["status"]'),
  ]) {
    assert.equal(startsOfGit(start).length, 1, start);
  }
  for (const none of [
    'const word = /^git (\\w+)/.exec("git status");\n',
    "const word = /x/.exec(`git status`);\n",
    // A quote in a pattern would have the call run on to a sentence about git further down.
    'const word = /x/.exec(text.replace(/"/g, ""));\nthrow new Error("git is not installed");\n',
    call("execFileSync", '"node", ["scripts/git-env.test.mjs"]'),
  ]) {
    assert.deepEqual(startsOfGit(none), [], none);
  }
});

test("no script here hands a git it starts its own environment", () => {
  // The rule git-env.mjs states, read off every script and every test beside it: each start of
  // git that is seen names its environment by one of the two functions, or by a SCRATCH that
  // its file made with one. This reads the sources and does not run them, so it does not see a
  // line that comes to git later ("cd docs && git ..."), a function of node:child_process under
  // another name or behind a helper, git from a constant, by its whole path or put together as
  // a script runs, and git that another program starts ("pnpm exec git"). No script does so.
  let read = 0;
  for (const file of readdirSync(SCRIPTS).filter((name) => name.endsWith(".mjs"))) {
    const source = readFileSync(join(SCRIPTS, file), "utf8");
    for (const call of startsOfGit(source)) {
      read += 1;
      assert.match(
        call,
        /\benv: (?:ofItsFolder\(|ofAScratchFolder\(|SCRATCH\b)/,
        `${file}: ${call.slice(0, 80)}`,
      );
      if (/\benv: SCRATCH\b/.test(call)) {
        assert.match(
          source,
          /^const SCRATCH = ofAScratchFolder\(/m,
          `${file}: its SCRATCH is not what ofAScratchFolder gives`,
        );
      }
    }
  }
  // The checks that list files, the packer, and the tests' own gits: none is passed over.
  assert.ok(read >= 13, `${read} starts of git were read`);
});
