// Holds the files the guide's backup writes (deploy/upgrading.md, "A backup") out of git and
// out of an image built in the checkout: one is everything on the board, and one a copy of
// every secret. The names are read from the guide's own commands, so a name changed there
// without the two ignore files fails here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder } from "./git-env.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8");

/** The commands of the guide's backup, and the files they write, each named as the last word of its line. */
const commands = /\n## A backup\n[\s\S]*?\n```sh\n([\s\S]*?)```/.exec(
  read("deploy/upgrading.md"),
)[1];
const written = [...commands.matchAll(/(?:>|^cp -p \.env) (\S+)$/gm)].map((found) => found[1]);
// The guide's commands are run in deploy/ of a checkout.
const paths = written.map((name) => `deploy/${name}`);

/** A pattern of .dockerignore as an expression over a path of the build's context. */
function matcher(pattern) {
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("**/", "\u0000")
    .replaceAll("**", "\u0001")
    .replaceAll("*", "[^/]*")
    .replaceAll("?", "[^/]")
    .replaceAll("\u0000", "(?:.*/)?")
    .replaceAll("\u0001", ".*");
  return new RegExp(`^${source}(?:/.*)?$`);
}

/** Whether docker leaves a path out of a build's context: the last line that matches it says. */
function leftOut(path, lines) {
  let out = false;
  for (const line of lines) {
    const pattern = line.trim();
    if (pattern === "" || pattern.startsWith("#")) {
      continue;
    }
    const kept = pattern.startsWith("!");
    if (matcher(kept ? pattern.slice(1) : pattern).test(path)) {
      out = !kept;
    }
  }
  return out;
}

test("the guide's backup writes its three files in a shell whose files their owner alone reads", () => {
  assert.equal(commands.split("\n")[0], "umask 077");
  assert.deepEqual(written, [
    "console-backup.dump",
    "console-backup-roles.sql",
    "console-backup.env",
  ]);
});

test("git ignores each file of a backup where the guide writes it, by the repository's own list", () => {
  for (const path of paths) {
    const asked = spawnSync("git", ["check-ignore", "--no-index", "--verbose", path], {
      cwd: root,
      env: ofAScratchFolder(),
      encoding: "utf8",
    });
    assert.equal(asked.status, 0, `${path} is not ignored: ${asked.stdout}${asked.stderr}`);
    assert.match(asked.stdout, /^\.gitignore:\d+:/, path);
  }
});

test("docker leaves each file of a backup out of the context of an image built in the checkout", () => {
  const lines = read(".dockerignore").split("\n");
  for (const path of paths) {
    assert.equal(leftOut(path, lines), true, path);
  }
  // The reading of the list is itself held: what the image carries is in, and a secret is out.
  assert.equal(leftOut("deploy/Dockerfile", lines), false);
  assert.equal(leftOut("deploy/README.md", lines), false);
  assert.equal(leftOut("docs/roadmap.md", lines), false);
  assert.equal(leftOut("CHANGELOG.md", lines), true);
  assert.equal(leftOut("deploy/.env", lines), true);
  assert.equal(leftOut("deploy/.env.example", lines), false);
  assert.equal(leftOut("apps/console/node_modules/x/index.js", lines), true);
});
